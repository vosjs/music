// A pass rendered ahead of the clock. The same pass a player plays (its voices, its buses, its master) is made in
// an offline context on a thread of its own, a few seconds before it is heard, and handed over block by block; the
// context that sounds then only plays buffers. Sound made there has no deadline to miss: a piece that needs most
// of a core, on a machine that is doing something else, is heard whole as long as it renders faster than it plays.
import type { LiveRun } from '../voice/engine.ts'

const QUANTUM = 128
/** frames in a block: 96 render quanta, 0.256 s at 48 kHz */
export const BLOCK = 96 * QUANTUM
/** frames rendered before the pass's first moment: what a voice's oversampled stages need to start early */
const PRE = 96 * QUANTUM
/** how often the render stops to build its next voices, frames (a little over LIVE_WINDOW), and how far ahead of
 *  itself it builds them, seconds */
const STEP = 48 * QUANTUM
const BUILD_AHEAD = 0.4
/** How far ahead of the clock the render runs before it waits, seconds. What is in hand is what carries a piece over a
 *  passage that renders slower than it plays, so this is long: a dense piece may render at little more than the
 *  speed it plays at, and builds up what its densest bars will use. (Half a minute is 11 MB.) */
export const RENDERED_MOST = 30
/** how long a pass takes to give way to one that has picked up all that sounded in it, seconds */
export const CROSS = 0.05

const TAP_WORKLET = `registerProcessor('vos-ahead-tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.a = new Float32Array(${BLOCK}); this.b = new Float32Array(${BLOCK}); this.n = 0 }
  process(inputs) {
    const x = inputs[0]
    if (x.length) { this.a.set(x[0], this.n); this.b.set(x[1] ?? x[0], this.n) } else { this.a.fill(0, this.n, this.n + ${QUANTUM}); this.b.fill(0, this.n, this.n + ${QUANTUM}) }
    this.n += ${QUANTUM}
    if (this.n === ${BLOCK}) { this.port.postMessage([this.a, this.b], [this.a.buffer, this.b.buffer]); this.a = new Float32Array(${BLOCK}); this.b = new Float32Array(${BLOCK}); this.n = 0 }
    return true
  }
})`

export interface AheadPass {
  /** what the engine is given to play the pass with */
  run: LiveRun
  /** render, once the engine has set the pass up */
  go(): void
  /** be heard from the context time `t` (until then a pass is silent, whatever of it is in hand): crossed with the pass
   *  before it, or, with `whole`, from its own first moment */
  enter(t: number, whole?: boolean): void
  /** the context time up to which every block is in hand */
  held(): number
  /** how many seconds are rendered in a second */
  rate(): number
  /** stop at a context time: at the clock and `room` seconds, and not before the pass has begun */
  halt(room?: number): number
}

/** a block set to its time; one that came late is taken up where the clock is by now */
const playBlock = (ctx: AudioContext, out: AudioNode, b: AudioBuffer, t: number, now: number) => {
  const skip = Math.max(0, now + 0.005 - t)
  if (skip >= b.duration) return
  const src = ctx.createBufferSource()
  src.buffer = b
  src.connect(out)
  src.onended = () => src.disconnect()
  src.start(t + skip, skip)
}

/** Play a kept render again, its first moment at the context time `at`. `when` calls back once what it is given is
 *  true. The render may still be running: its blocks are played as they come. `before` is how much of the piece before
 *  its first moment it holds, seconds. */
export function replay(ctx: AudioContext, out: GainNode, kept: AudioBuffer[], count: number, at: number, when: (due: () => boolean, fn: () => void) => void, before = 0): (room?: number) => number {
  const sr = ctx.sampleRate, zero = at - before - PRE / sr
  let k = 0, end = Infinity
  const feed = () => {
    const now = ctx.currentTime
    while (k < kept.length && zero + (k * BLOCK) / sr < Math.min(end, now + 1)) { playBlock(ctx, out, kept[k], zero + (k * BLOCK) / sr, now); k++ }
    if (k < count && zero + (k * BLOCK) / sr < end) when(() => k < kept.length && zero + (k * BLOCK) / sr < ctx.currentTime + 1, feed)
  }
  feed()
  return (room = 0) => {
    end = Math.max(at, ctx.currentTime + room)
    return end > at ? giveWay(ctx, out, end) : neverHeard(out, at)
  }
}
/** how many blocks a render of `seconds` hands over, and how many of them hold its first `seconds` */
export const blocksOf = (seconds: number, sr: number) => Math.ceil((PRE + seconds * sr) / BLOCK) + 1

/** a pass that is let go before its first moment: none of it is heard, since what it holds is no longer what is asked */
const neverHeard = (out: GainNode, at: number) => {
  out.gain.cancelScheduledValues(0)
  out.gain.value = 0
  return at
}

/** a pass's level taken to nothing from the context time `t`, which it answers */
export const giveWay = (ctx: BaseAudioContext, out: GainNode, t: number) => {
  out.gain.setValueAtTime(1, t)
  out.gain.linearRampToValueAtTime(0, t + CROSS)
  return t
}

/** Make a pass that renders ahead into `out`. `seconds` is the most it may have to render; `begin` says where the pass
 *  stands, as a live pass's does, in the time of the context that sounds. `wait` calls back once what it is given is
 *  true. The pass is silent until it is told to enter, which its player does only with enough of it in hand (held). */
export async function aheadPass(o: {
  ctx: AudioContext
  out: GainNode
  seconds: number
  begin: LiveRun['begin']
  /** how much of the piece before its first moment is rendered and not heard, seconds, so that its echoes and its
   *  rooms already ring when it takes over from a pass that is playing */
  before: number
  gate: (stem: number | undefined, gate: GainNode) => void
  wait: (due: () => boolean, fn: () => void) => void
  /** take every block in place of its being played, and render without waiting for the clock (a stretch that goes round:
   *  it is rendered once and played at every round, see replay) */
  keep?: (block: AudioBuffer) => void
}): Promise<AheadPass> {
  const { ctx, out } = o
  const sr = ctx.sampleRate
  const blocks = blocksOf(o.before + o.seconds, sr)
  // (one channel: what the render itself answers is never read, and a long pass would hold it all in memory)
  const off = new OfflineAudioContext(1, blocks * BLOCK, sr)
  const url = URL.createObjectURL(new Blob([TAP_WORKLET], { type: 'application/javascript' }))
  try { await off.audioWorklet.addModule(url) } finally { URL.revokeObjectURL(url) }
  const sum = off.createGain()
  const tap = new AudioWorkletNode(off, 'vos-ahead-tap', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 2, channelCountMode: 'explicit' })
  sum.connect(tap)
  tap.connect(off.destination)

  /** the context time the render's first frame stands at */
  let zero = 0
  let at = 0, began = 0, got = 0, end = Infinity, over = false, entered = false
  let tick: (() => void) | undefined
  out.gain.value = 0
  const finish = () => {
    if (over) return
    over = true
    run.halt?.()
    // (a render cannot be stopped: with nothing connected it runs out at once)
    sum.disconnect()
    tap.port.onmessage = null
  }
  tap.port.onmessage = (m: MessageEvent<[Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>]>) => {
    const k = got++
    const t = zero + (k * BLOCK) / sr, now = ctx.currentTime
    if (!o.keep && (t >= end || t + BLOCK / sr <= at)) return
    const b = ctx.createBuffer(2, BLOCK, sr)
    b.copyToChannel(m.data[0], 0)
    b.copyToChannel(m.data[1], 1)
    if (o.keep) o.keep(b)
    else playBlock(ctx, out, b, t, now)
  }
  const run: LiveRun = {
    ctx: off, out: sum, modules: new Set(),
    every: (fn) => { tick = fn; return () => { tick = undefined } },
    ahead: () => BUILD_AHEAD,
    begin: () => {
      const b = o.begin()
      at = b.at
      const before = Math.min(o.before, b.from)
      zero = at - before - PRE / sr
      return { ...b, at: PRE / sr, from: b.from - before }
    },
    gate: o.gate,
  }
  const step = (frame: number) => {
    if (frame >= off.length) return
    void off.suspend(frame / sr).then(() => {
      const heard = zero + frame / sr
      if (heard > end) finish()
      if (!over) { try { tick?.() } catch { /* one stretch of voices lost: the pass goes on */ } }
      step(frame + STEP)
      const early = o.keep ? 0 : heard - ctx.currentTime - RENDERED_MOST
      if (over || early <= 0) void off.resume()
      else { const until = ctx.currentTime + early + 0.1; o.wait(() => over || end < Infinity || ctx.currentTime >= until, () => void off.resume()) }
    }).catch(() => {})
  }
  return {
    run,
    enter(t, whole) {
      entered = true
      if (whole) { out.gain.setValueAtTime(1, t); return }
      out.gain.setValueAtTime(0, t)
      out.gain.linearRampToValueAtTime(1, t + CROSS)
    },
    held: () => zero + (got * BLOCK) / sr,
    rate: () => (got * BLOCK) / sr / Math.max(0.01, performance.now() / 1000 - began),
    go() { began = performance.now() / 1000; step(STEP); off.startRendering().catch(() => {}) },
    halt(room = 0) {
      const t = Math.max(at, ctx.currentTime + room)
      end = t + CROSS
      if (t <= at || !entered) { end = 0; return neverHeard(out, at) }
      return giveWay(ctx, out, t)
    },
  }
}
