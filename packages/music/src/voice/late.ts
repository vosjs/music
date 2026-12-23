// A voice picked up part way through: what a live pass does with a note that began before the place it starts
// from (a held chord, a sweep into a drop), as a sequencer chases the notes that are already down.
//
// The voice is built by the code that builds every voice, with the times it would have had. Web Audio clamps a time
// that is past to now, which would play the note's beginning again, so for the length of the build what is asked of a
// parameter or a source is written down instead, and then set from `at` on: a parameter gets the value its automation
// has reached there and the rest of what was asked, and a recording starts as far in as it would have played.
//
// Not carried: the phase of an oscillator (it starts at its own zero, a low-frequency one too) and the state of a
// filter, so the caller opens the voice over a few milliseconds.

type Ask =
  | { kind: 'set' | 'linear' | 'exp'; t: number; v: number }
  | { kind: 'target'; t: number; v: number; tau: number }
  | { kind: 'curve'; t: number; c: Float32Array; len: number }

const curveAt = (c: ArrayLike<number>, len: number, x: number) => {
  const p = Math.min(1, Math.max(0, x / len)) * (c.length - 1), i = Math.min(c.length - 2, Math.floor(p))
  return c.length < 2 ? c[0] : c[i] + (c[i + 1] - c[i]) * (p - i)
}

/** the value automation has at time t, by the Web Audio rules, from the value the parameter stood at before it */
export function valueAt(asks: Ask[], before: number, t: number): number {
  let v = before, from = -Infinity
  // the ask that is running: a target or a curve goes on until the next one starts
  let run: Ask | null = null
  const runs = (x: number) => (!run ? v
    : run.kind === 'target' ? run.v + (v - run.v) * Math.exp(-(x - run.t) / Math.max(run.tau, 1e-9))
      : run.kind === 'curve' ? curveAt(run.c, run.len, x - run.t) : v)
  for (const a of asks) {
    if (a.t > t) {
      // a ramp starts where the ask before it stood
      if (a.kind === 'linear' || a.kind === 'exp') {
        const t0 = run?.kind === 'curve' ? run.t + run.len : from
        const v0 = run?.kind === 'curve' ? curveAt(run.c, run.len, run.len) : v
        if (!(t0 < t) || run?.kind === 'target') return runs(t)
        const x = (t - t0) / (a.t - t0)
        return a.kind === 'linear' ? v0 + (a.v - v0) * x : v0 * a.v > 0 ? v0 * (a.v / v0) ** x : v0
      }
      return runs(t)
    }
    if (a.kind === 'target') { v = runs(a.t); run = a } else if (a.kind === 'curve') { v = curveAt(a.c, a.len, a.len); run = a } else { v = a.v; run = null }
    from = a.t
  }
  return runs(t)
}

/** what is left to ask of a parameter at `at`, so that it goes on as the whole of `asks` would */
export function restOf(asks: Ask[], before: number, at: number): Ask[] {
  const sorted = asks.map((a, i) => ({ a, i })).sort((x, y) => x.a.t - y.a.t || x.i - y.i).map((x) => x.a)
  const past = sorted.filter((a) => a.t <= at), rest = sorted.filter((a) => a.t > at)
  if (!past.length) return rest
  const last = past[past.length - 1]
  const out: Ask[] = [{ kind: 'set', t: at, v: valueAt(sorted, before, at) }]
  if (last.kind === 'target') out.push({ ...last, t: at })
  else if (last.kind === 'curve' && last.t + last.len > at + 1e-3) {
    // (a curve of a few points is read finer: its corners do not fall on the new steps)
    const { c, len, t } = last, left = t + len - at, n = Math.max(2, Math.ceil((left / len) * (c.length - 1) * (c.length < 64 ? 16 : 1)) + 1)
    out.push({ kind: 'curve', t: at, len: left, c: Float32Array.from({ length: n }, (_, i) => curveAt(c, len, at - t + (i / (n - 1)) * left)) })
  }
  return [...out, ...rest]
}

/** Run `build` (synchronous: one voice), with everything it asks of a time before `at` carried on from `at`. */
export function fromMidway<T>(at: number, build: () => T): T {
  const P = AudioParam.prototype, S = AudioScheduledSourceNode.prototype, B = AudioBufferSourceNode.prototype
  const was = {
    set: P.setValueAtTime, linear: P.linearRampToValueAtTime, exp: P.exponentialRampToValueAtTime, target: P.setTargetAtTime, curve: P.setValueCurveAtTime,
    start: S.start, stop: S.stop, play: B.start,
  }
  const asks = new Map<AudioParam, Ask[]>()
  const starts = new Map<AudioScheduledSourceNode, { t: number; offset?: number; length?: number }>(), stops = new Map<AudioScheduledSourceNode, number>()
  const ask = (p: AudioParam, a: Ask) => { const l = asks.get(p); if (l) l.push(a); else asks.set(p, [a]); return p }
  P.setValueAtTime = function (v, t) { return ask(this, { kind: 'set', t, v }) }
  P.linearRampToValueAtTime = function (v, t) { return ask(this, { kind: 'linear', t, v }) }
  P.exponentialRampToValueAtTime = function (v, t) { return ask(this, { kind: 'exp', t, v }) }
  P.setTargetAtTime = function (v, t, tau) { return ask(this, { kind: 'target', t, v, tau }) }
  P.setValueCurveAtTime = function (c, t, len) { return ask(this, { kind: 'curve', t, c: Float32Array.from(c), len }) }
  S.start = function (t = 0) { starts.set(this, { t }) }
  S.stop = function (t = 0) { stops.set(this, t) }
  B.start = function (t = 0, offset = 0, length?: number) { starts.set(this, { t, offset, length }) }
  let made: T
  try { made = build() } finally {
    P.setValueAtTime = was.set; P.linearRampToValueAtTime = was.linear; P.exponentialRampToValueAtTime = was.exp; P.setTargetAtTime = was.target; P.setValueCurveAtTime = was.curve
    S.start = was.start; S.stop = was.stop; B.start = was.play
  }
  // how far a recording has played: its rate and its detune, summed over the time that is past
  const played = (src: AudioBufferSourceNode, t: number): number => {
    const sorted = (p: AudioParam) => [...(asks.get(p) ?? [])].sort((a, b) => a.t - b.t)
    const rate = sorted(src.playbackRate), cents = sorted(src.detune), r0 = src.playbackRate.value, c0 = src.detune.value
    const speed = (x: number) => valueAt(rate, r0, x) * 2 ** (valueAt(cents, c0, x) / 1200)
    if (!rate.length && !cents.length) return (at - t) * speed(at)
    const n = Math.max(1, Math.ceil((at - t) / 0.01)), step = (at - t) / n
    let sum = 0
    for (let i = 0; i < n; i++) sum += speed(t + (i + 0.5) * step) * step
    return sum
  }
  // (set by the methods as they were found, never by a node's own: a page that wraps a node's `start` as the node is
  // made has wrapped the one that writes down)
  for (const [node, s] of starts) {
    const stop = stops.get(node)
    if (stop !== undefined && stop <= at) continue
    if (!(node instanceof AudioBufferSourceNode)) was.start.call(node, Math.max(at, s.t))
    else if (s.t >= at) was.play.call(node, s.t, s.offset, ...(s.length === undefined ? [] : [s.length]))
    else {
      const gone = played(node, s.t), size = node.buffer?.duration ?? 0
      let from = (s.offset ?? 0) + gone
      if (node.loop) {
        const a = node.loopEnd > node.loopStart ? node.loopStart : 0, b = node.loopEnd > node.loopStart ? node.loopEnd : size
        if (from >= b && b > a) from = a + ((from - a) % (b - a))
      } else if (from >= size) continue
      const left = s.length === undefined ? undefined : s.length - gone
      if (left !== undefined && left <= 0) continue
      was.play.call(node, at, from, ...(left === undefined ? [] : [left]))
    }
    if (stop !== undefined) was.stop.call(node, stop)
  }
  // (a stop with no start here is a source started elsewhere)
  for (const [node, t] of stops) if (!starts.has(node)) was.stop.call(node, Math.max(at, t))
  for (const [p, l] of asks) for (const a of restOf(l, p.value, at)) {
    if (a.kind === 'set') was.set.call(p, a.v, a.t)
    else if (a.kind === 'linear') was.linear.call(p, a.v, a.t)
    else if (a.kind === 'exp') was.exp.call(p, a.v, a.t)
    else if (a.kind === 'target') was.target.call(p, a.v, a.t, a.tau)
    else if (a.kind === 'curve') was.curve.call(p, a.c as Float32Array<ArrayBuffer>, a.t, a.len)
  }
  return made
}
