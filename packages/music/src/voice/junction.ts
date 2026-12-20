// Deterministic rendering for WebAudio graphs in Chrome.
//
// Three things in Chrome make an offline render differ from run to run, and installDeterministicSumming() removes
// them by patching AudioNode.prototype.connect / disconnect and AudioWorklet / AudioWorkletNode (the engine's own code
// is unchanged otherwise):
//
// 1. Summing order. Chrome sums the connections that arrive at one node input (or AudioParam) in an order taken from
//    a hash set of pointers, so it changes from page to page with memory layout. Float addition is commutative but
//    not associative: two connections sum exactly the same either way (a + b == b + a), three or more do not. And an
//    input that mixes down (an AudioParam, a node in 'explicit' or 'clamped-max' mode: mono = 0.5 L + 0.5 R per
//    connection) adds two terms per connection, so there even two connections are order-dependent. The patch keeps
//    every input at two connections at most ('max' inputs) or one (mixing-down inputs): the input takes one connection
//    and a unity GainNode in 'max' mode (a junction), which takes the next connection and the next junction, and so
//    on (a chain that grows on demand, fills freed places first and never shrinks). Every sum then has at most two
//    terms, which is exact, and a connection once made is never moved.
//
// 2. Disabling on the main thread. When a node's inputs stop (a source ends, the last connection is removed), Chrome
//    disables its outputs; a node with a tail (biquad, convolver, delay, wave shaper) is disabled only when its tail
//    has run out, and that last step is posted to the main thread, so it lands on whatever render quantum the render
//    thread has reached. A disabled connection changes the channel count of the input it fed (a stereo input with
//    nothing left becomes mono), which re-initialises the next filter or shaper and clears its state at that random
//    quantum. Its ringing residue (-100 dB and below) differs from run to run, and a bus with upward compression
//    (OTT) and a clipper turned that into differences of -60 to -17 dBFS. The patch keeps inputs from ever running
//    empty while the render runs: every input fed by a node that can stop by itself (a source, an AudioWorkletNode)
//    also gets a connection from a silent mono ConstantSourceNode (an anchor, adding exact zeros), and an input that
//    would lose its last connection through disconnect() gets one first. Nothing is then disabled behind the
//    engine's back; inputs change only when the engine itself connects or disconnects (at a suspend, so on a known
//    quantum). collectAnchors() lets the engine remove a finished voice's anchors together with the voice.
//
// 3. The worklet clock. currentFrame / currentTime in an AudioWorkletProcessor come from the worklet global scope,
//    which the render thread updates at the start of each quantum only if it gets the graph lock without waiting
//    (BaseAudioContext::UpdateWorkletGlobalScopeOnRenderingThread, a try-lock). Whenever the main thread holds that
//    lock (it does to connect or disconnect, and to dispose of nodes the garbage collector frees, which it does at
//    random moments), the processors see the previous quantum's time for one quantum. Every worklet of this engine times its
//    notes, envelopes and end from currentTime, so a processor ran a quantum late now and then: about one full-length
//    render in three differed (from 1 ulp after a window's build, growing to -78 dBFS). The patch gives every
//    processor a k-rate AudioParam 'vosClock' whose automation is the quantum index (AudioParam values are
//    computed from the render thread's own frame count, no lock involved), and currentFrame / currentTime in the
//    worklet scope read that clock. A context's first addModule() first adds the module that does this
//    (CLOCK_MODULE); in a context that is not offline the param is left alone and the scope's own clock is used.
type Dest = AudioNode | AudioParam

interface Leaf { kind: 'leaf'; src: AudioNode; out: number; parent: Slot; key: string; anchor?: boolean }
interface Slot { kind: 'slot'; dest: Dest; input: number; leaves: Leaf[]; leafCap: number; next: Slot | null; count: number; parent: Slot | null; ctx: BaseAudioContext; interp: ChannelInterpretation }

const PATCHED = Symbol.for('vos.deterministicSumming')

/** worklet-scope module, added before any other: every processor registered after it gets the 'vosClock' param,
 *  and currentFrame / currentTime read it (the quantum index x 128) while it is set (>= 0) */
export const CLOCK_MODULE = `(() => {
  const g = globalThis, own = (k) => Object.getOwnPropertyDescriptor(g, k) || Object.getOwnPropertyDescriptor(Object.getPrototypeOf(g), k)
  const frame0 = own('currentFrame').get
  let frame = -1
  const now = () => (frame >= 0 ? frame : frame0.call(g))
  Object.defineProperty(g, 'currentFrame', { configurable: true, get: now })
  Object.defineProperty(g, 'currentTime', { configurable: true, get: () => now() / sampleRate })
  const register = g.registerProcessor
  g.registerProcessor = (name, P) => {
    const desc = [...(P.parameterDescriptors || []), { name: 'vosClock', defaultValue: -1, minValue: -1, automationRate: 'k-rate' }]
    class Clocked extends P {
      static get parameterDescriptors() { return desc }
      process(inputs, outputs, params) { const q = params.vosClock[0]; frame = q >= 0 ? Math.round(q) * 128 : -1; return super.process(inputs, outputs, params) }
    }
    return register(name, Clocked)
  }
})()`
let collecting: Leaf[] | null = null
let releaseLeaf: ((l: Leaf) => void) | null = null
let worklets: AudioNode[] | null = null
let unplug: ((n: AudioNode) => void) | null = null

/** run fn and return its result with a function that removes the anchors fn's connections added (a voice's) and
 *  unplugs the worklet nodes it made. Call it once the voice is detached from everything that sounds. */
export function collectAnchors<T>(fn: () => T): [T, () => void] {
  const prev = collecting, prevW = worklets, mine: Leaf[] = [], nodes: AudioNode[] = []
  collecting = mine
  worklets = nodes
  try {
    return [fn(), () => {
      for (const l of mine) releaseLeaf?.(l)
      for (const n of nodes) unplug?.(n)
      mine.length = nodes.length = 0
    }]
  } finally { collecting = prev; worklets = prevW }
}

export function installDeterministicSumming(): void {
  const proto = AudioNode.prototype as any
  if (proto[PATCHED]) return
  const connect0 = proto.connect as (...a: any[]) => any
  const disconnect0 = proto.disconnect as (...a: any[]) => any
  /** root slot per destination input: dest -> input index -> slot */
  const roots = new WeakMap<Dest, Map<number, Slot>>()
  /** every leaf a source owns (for disconnect) */
  const owned = new WeakMap<AudioNode, Map<string, Leaf>>()
  /** one running silent ConstantSourceNode per context */
  const anchors = new WeakMap<BaseAudioContext, ConstantSourceNode>()
  let ids = 0
  const idOf = new WeakMap<Dest, number>()
  const id = (d: Dest) => { let i = idOf.get(d); if (i === undefined) idOf.set(d, (i = ++ids)); return i }

  const wire = (src: AudioNode, out: number, s: Slot) =>
    s.dest instanceof AudioParam ? connect0.call(src, s.dest, out) : connect0.call(src, s.dest, out, s.input)
  const unwire = (src: AudioNode, out: number, s: Slot) =>
    s.dest instanceof AudioParam ? disconnect0.call(src, s.dest, out) : disconnect0.call(src, s.dest, out, s.input)
  const bump = (s: Slot | null, d: number) => { for (; s; s = s.parent) s.count += d }
  const rootOf = (s: Slot) => { while (s.parent) s = s.parent; return s }

  /** a unity gain in 'max' mode: it sums one connection and the next junction, exactly (up-mixing as the
   *  destination would: 'speakers' or 'discrete'); wired into its parent when made, and never moved */
  const junction = (parent: Slot): Slot => {
    const g = parent.ctx.createGain()
    g.channelInterpretation = parent.interp
    const j: Slot = { kind: 'slot', dest: g, input: 0, leaves: [], leafCap: 1, next: null, count: 0, parent, ctx: parent.ctx, interp: parent.interp }
    parent.next = j
    wire(g, 0, parent)
    return j
  }
  // A chain, not a tree: each slot takes one connection (a 'max' root: one; a mixing-down root: none) plus the next
  // junction. A connection, once made, is never moved to another node: moving one would hand its input to a junction
  // made in the same quantum, whose output Chrome may still count as mono for a quantum (it updates channel counts
  // in hash order), and a stateful node below would be re-initialised by that glitch.
  const place = (s: Slot, leaf: Leaf) => {
    for (;;) {
      if (s.leaves.length < s.leafCap) { leaf.parent = s; s.leaves.push(leaf); wire(leaf.src, leaf.out, s); bump(s, 1); return }
      s = s.next ?? junction(s)
    }
  }
  const rootSlot = (ctx: BaseAudioContext, dest: Dest, input: number): Slot => {
    let byIn = roots.get(dest)
    if (!byIn) roots.set(dest, (byIn = new Map()))
    let root = byIn.get(input)
    if (!root) {
      // a mixing-down input only ever sees the first junction
      const mixesDown = dest instanceof AudioParam || dest.channelCountMode !== 'max'
      byIn.set(input, (root = { kind: 'slot', dest, input, leaves: [], leafCap: mixesDown ? 0 : 1, next: null, count: 0, parent: null, ctx, interp: dest instanceof AudioParam ? 'speakers' : dest.channelInterpretation }))
    }
    return root
  }
  const add = (src: AudioNode, dest: Dest, output: number, input: number, anchor = false): Leaf | null => {
    const key = `${id(dest)}:${output}:${input}`
    let mine = owned.get(src)
    if (mine?.has(key)) return null
    const leaf: Leaf = { kind: 'leaf', src, out: output, parent: null as any, key, anchor }
    place(rootSlot(src.context, dest, input), leaf)
    if (!mine) owned.set(src, (mine = new Map()))
    mine.set(key, leaf)
    return leaf
  }
  /** the silent anchor into an input (once) */
  const anchorInto = (ctx: BaseAudioContext, dest: AudioNode, input: number): Leaf | null => {
    let a = anchors.get(ctx)
    if (!a) {
      a = ctx.createConstantSource()
      a.offset.value = 0
      a.start(0)
      anchors.set(ctx, a)
    }
    return add(a, dest, 0, input, true)
  }
  const remove = (l: Leaf) => {
    const s = l.parent
    if (!s.leaves.includes(l)) return
    // an input about to lose its last connection, while its node still feeds something: anchor it first
    const root = rootOf(s)
    if (!l.anchor && root.count === 1 && root.dest instanceof AudioNode && owned.get(root.dest)?.size) anchorInto(root.ctx, root.dest, root.input)
    unwire(l.src, l.out, s)
    s.leaves.splice(s.leaves.indexOf(l), 1)
    bump(s, -1)
    owned.get(l.src)?.delete(l.key)
  }
  releaseLeaf = remove
  // Chrome keeps an AudioWorkletNode, and all that is wired to it, for as long as its context lives, and goes on
  // visiting it: left in their finished voices, the filters of a long piece made its render time grow with the square
  // of its length. The voice is silent and detached here, so its connections go without an anchor in their place.
  unplug = (n) => {
    for (const root of roots.get(n)?.values() ?? []) for (let s: Slot | null = root; s; s = s.next) {
      for (const l of s.leaves) { unwire(l.src, l.out, s); owned.get(l.src)?.delete(l.key); bump(s, -1) }
      s.leaves.length = 0
      if (s.parent) disconnect0.call(s.dest)
    }
    for (const l of owned.get(n)?.values() ?? []) { const s = l.parent; s.leaves.splice(s.leaves.indexOf(l), 1); bump(s, -1) }
    owned.delete(n)
    disconnect0.call(n)
  }

  proto.connect = function (this: AudioNode, dest: Dest, output = 0, input = 0) {
    if (!(dest instanceof AudioNode) && !(dest instanceof AudioParam)) return connect0.apply(this, arguments as any)
    if (dest instanceof AudioParam) input = 0
    // let Chrome validate the arguments (index ranges, contexts) before anything is rewired
    if (output < 0 || output >= this.numberOfOutputs || (dest instanceof AudioNode && (input < 0 || input >= dest.numberOfInputs || dest.context !== this.context))) return connect0.apply(this, arguments as any)
    // (an AudioParam has no .context: the first connection to it is made once directly, so Chrome throws for a param
    // of another context, and taken back; later ones compare with the context its junctions were made in)
    if (dest instanceof AudioParam) {
      const known = roots.get(dest)?.get(0)
      if (known) { if (known.ctx !== this.context) return connect0.apply(this, arguments as any) }
      else { connect0.call(this, dest, output); disconnect0.call(this, dest, output) }
    }
    add(this, dest, output, input)
    // a node that stops by itself (a source, a worklet whose process() returns false): its destination keeps an anchor
    if (dest instanceof AudioNode && (this.numberOfInputs === 0 || this instanceof AudioWorkletNode)) {
      const l = anchorInto(this.context, dest, input)
      if (l && collecting) collecting.push(l)
    }
    return dest instanceof AudioNode ? dest : undefined
  }

  proto.disconnect = function (this: AudioNode, ...args: any[]) {
    const mine = owned.get(this)
    if (!mine || !mine.size) return disconnect0.apply(this, args)
    // which of this node's tracked connections the call names (Web Audio's overloads)
    const [a, b, c] = args
    const match = (l: Leaf) => {
      const [destId, out, inp] = l.key.split(':').map(Number)
      if (args.length === 0) return true
      if (typeof a === 'number') return out === a
      if (id(a) !== destId) return false
      if (b !== undefined && out !== b) return false
      if (c !== undefined && inp !== c) return false
      return true
    }
    const hit = [...mine.values()].filter(match)
    if (args.length > 0 && typeof a !== 'number' && !hit.length) return disconnect0.apply(this, args) // not connected: Chrome throws
    for (const l of hit) remove(l)
    if (args.length === 0) disconnect0.call(this)
  }
  proto[PATCHED] = true

  // ---- the worklet clock (section 3)
  if (typeof AudioWorkletNode === 'undefined') return
  const clocked = new WeakMap<AudioWorklet, Promise<void>>()
  const addModule0 = AudioWorklet.prototype.addModule
  AudioWorklet.prototype.addModule = function (this: AudioWorklet, url: string | URL, options?: WorkletOptions) {
    let first = clocked.get(this)
    if (!first) {
      const u = URL.createObjectURL(new Blob([CLOCK_MODULE], { type: 'application/javascript' }))
      clocked.set(this, (first = addModule0.call(this, u)))
    }
    return first.then(() => addModule0.call(this, url, options))
  }
  const Node0 = AudioWorkletNode
  class ClockedNode extends Node0 {
    constructor(ctx: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
      super(ctx, name, options)
      worklets?.push(this)
      const p = this.parameters.get('vosClock')
      if (p && ctx instanceof OfflineAudioContext) {
        // the quantum index, rising by 1 per 128 frames (k-rate: read at each quantum's first frame). Chrome starts a
        // param's automation where the node starts, so the ramp starts now (the engine makes nodes in a suspend()
        // handler, where currentTime is the exact suspend frame), at the index of now.
        const q = 128 / ctx.sampleRate, q0 = Math.round(ctx.currentTime / q), n = Math.ceil(ctx.length / 128) + 1
        p.setValueAtTime(q0, q0 * q)
        p.linearRampToValueAtTime(n, n * q)
      }
    }
  }
  ;(globalThis as any).AudioWorkletNode = ClockedNode
}
