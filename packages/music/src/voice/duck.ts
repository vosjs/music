// The shape of a duck (the pump): how long the gain stays at the bottom (`duckhold`) and the curve it comes back
// up along (`duckcurve`). Pure maths, shared by the engine (which schedules the curve) and the tests.
//
// A duck falls from where the gain stands to its floor along an exponential ramp over `duckonset` (as it always
// has), stays at the floor for `duckhold`, then comes back to 1 over `duckattack` along one of three curves, with
// x the share of the release gone (0..1) and lo the floor (a gain, 0..1):
//   exp  g = lo * (1 / lo)^x           straight in dB: the law every duck had before these controls (the default)
//   lin  g = lo + (1 - lo) * x         straight in gain: most of the way back early, then easing in
//   log  g = lo / (1 - (1 - lo) * x)   the mirror of lin in dB: stays low, then snaps back at the end
// With no hold and the exp curve a duck is scheduled exactly as before (engine.ts keeps that path), so a piece
// that does not use these controls renders as it did.

export type DuckCurve = 'exp' | 'lin' | 'log'
export const DUCK_CURVES: readonly DuckCurve[] = ['exp', 'lin', 'log']

/** the curve named by a value ('exp' when unset or unknown) */
export function duckCurveOf(x: unknown): DuckCurve {
  const s = String(x ?? 'exp').trim().toLowerCase()
  return (DUCK_CURVES as readonly string[]).includes(s) ? (s as DuckCurve) : 'exp'
}

/** gain on the way back up: `x` the share of the release gone (0..1), `lo` the floor */
export function duckRelease(curve: DuckCurve, lo: number, x: number): number {
  const u = Math.min(1, Math.max(0, x))
  if (curve === 'lin') return lo + (1 - lo) * u
  if (curve === 'log') return lo / (1 - (1 - lo) * u)
  return lo * (1 / lo) ** u
}

/** One hold value in seconds. A number is a share of a beat (a beat is a quarter of a cycle, as with
 *  setcpm(bpm / 4)): 0.25 holds a sixteenth. A string ending in `ms` is milliseconds ("30ms"), one ending in `s`
 *  seconds ("0.03s"). Anything else, or a negative value, is no hold. */
export function duckHoldSeconds(x: unknown, cps: number): number {
  if (x === undefined || x === null || x === '') return 0
  if (typeof x === 'number') return Number.isFinite(x) && x > 0 && cps > 0 ? (x * 0.25) / cps : 0
  const m = /^\s*(\d*\.?\d+)\s*(ms|s|b)?\s*$/i.exec(String(x))
  if (!m) return 0
  const n = Number(m[1])
  if (!(n > 0)) return 0
  const unit = (m[2] ?? 'b').toLowerCase()
  if (unit === 'ms') return n / 1000
  if (unit === 's') return n
  return cps > 0 ? (n * 0.25) / cps : 0
}

/** one value per target from a list-valued control ("0.25:30ms" or an array); missing targets take the first */
export function perTarget(x: unknown): unknown[] {
  if (x === undefined || x === null) return []
  if (Array.isArray(x)) return x
  if (typeof x === 'number') return [x]
  return String(x).split(':')
}

/** One duck on a target: when it starts, its floor (gain), fall, hold and release (seconds), and its curve. */
export interface DuckShape { t: number; low: number; onset: number; hold: number; attack: number; curve: DuckCurve }

/** The gain of a target that several ducks pull down, evaluated as the engine schedules it: each duck starts from
 *  where the gain stands at its start (a duck that comes while another is recovering continues from there), falls
 *  to min(that, its floor) exponentially over its onset, holds, and comes back along its curve. `ducks` sorted by
 *  start. Returns the segments the engine turns into automation. */
export function duckSegments(ducks: DuckShape[]): { t: number; end: number; at: (t: number) => number }[] {
  const segs: { t: number; end: number; at: (t: number) => number }[] = []
  for (let i = 0; i < ducks.length; i++) {
    const d = ducks[i]
    const prev = segs[segs.length - 1]
    const v0 = Math.max(0.001, prev && d.t < prev.end ? prev.at(d.t) : 1)
    const lo = Math.min(v0, d.low)
    const a = d.t, b = a + d.onset, c = b + d.hold, e = c + d.attack
    const at = (t: number) => {
      if (t <= a) return v0
      if (t < b) return v0 * (lo / v0) ** ((t - a) / (b - a))
      if (t < c) return lo
      if (t < e) return duckRelease(d.curve, lo, (t - c) / (e - c))
      return 1
    }
    if (prev && prev.end > a) prev.end = a
    segs.push({ t: a, end: e, at })
  }
  return segs
}
