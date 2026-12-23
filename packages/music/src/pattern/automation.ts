// This engine's own extensions (not Strudel's): continuous automation.
//
// 1. Lanes: a control value that moves while a note sounds.
//    - `sig.cont()`: the value follows `sig` (any pattern or signal) on the pattern's own timeline,
//      sampled at control rate across the note (and its release), not only at the onset.
//    - `ramp(from, to, shape?, seconds?)`: a ramp relative to the note: `from` at the onset, `to` at the
//      end of the note (or after `seconds`), then held.
//    Lanes are plain control values (objects) while they pass through the pattern engine; queryEvents
//    resolves them into `{ lane: number[], dt }` (values every `dt` seconds from the onset).
// 2. Mix automation: `mix(orbit, params)` and `master(params)` declare bus / master processing whose
//    parameters may be numbers, mini-notation strings or patterns; `automation(seconds)` samples them at
//    control rate on the piece's timeline.

import { F } from './fraction.ts'
import { Pattern, isPattern, pure, reify } from './pattern.ts'
import { ONE_FRACTION } from './controls.ts'
import { checkSends, spreadSends } from './sends.ts'
import { Hap, TimeSpan } from './span.ts'

/** control-rate step for lanes and mix automation, in seconds */
export const CONTROL_DT = 0.005

export type Shape = 'lin' | 'exp' | 'log' | 's' | number

/** progress x in [0,1] -> shaped progress in [0,1] */
export function shapeProgress(x: number, shape: Shape | undefined): number {
  x = Math.max(0, Math.min(1, x))
  if (shape === undefined || shape === 'lin' || shape === 0) return x
  if (shape === 's') return x * x * (3 - 2 * x)
  const c = shape === 'exp' ? 4 : shape === 'log' ? -4 : Number(shape)
  if (!Number.isFinite(c) || Math.abs(c) < 1e-6) return x
  return (Math.exp(c * x) - 1) / (Math.exp(c) - 1)
}

/** a value that moves inside one note */
export class Lane {
  constructor(
    readonly kind: 'cont' | 'ramp',
    /** cont: sample the source at a local cycle */
    readonly at?: (cycle: number) => number,
    /** cont: the local span the note covers (cycles) */
    readonly begin?: number,
    readonly end?: number,
    /** ramp */
    readonly from?: number,
    readonly to?: number,
    readonly shape?: Shape,
    readonly seconds?: number,
  ) {}
  toJSON() {
    return { lane: this.kind }
  }
}

export const isLane = (x: any): x is Lane => x instanceof Lane

/** first numeric value of `pat` at local cycle c (NaN if none) */
export function sampleNumber(pat: Pattern, c: number): number {
  const C = F(c)
  for (const h of pat.query(new TimeSpan(C, C))) {
    const v = h.value
    if (typeof v === 'number') return v
    if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  }
  return NaN
}

const P = Pattern.prototype as any
/** `.cont()`: a lane that follows this pattern while the note it is attached to sounds */
P.cont = function (this: Pattern) {
  const src = this
  return new Pattern((span) => [new Hap(undefined, span, new Lane('cont', (c) => sampleNumber(src, c), span.begin.valueOf(), span.end.valueOf()))])
}

/** `ramp(from, to, shape?, seconds?)`: per-note ramp lane (shape 'lin' | 'exp' | 'log' | 's' | curvature) */
export function ramp(from: number, to: number, shape: Shape = 'lin', seconds?: number): Pattern<Lane> {
  return pure(new Lane('ramp', undefined, undefined, undefined, Number(from), Number(to), shape, seconds === undefined ? undefined : Number(seconds)))
}

/** `rangex(min, max)` (Strudel's name): 0..1 -> min..max along an exponential curve */
P.rangex = function (this: Pattern, min: number, max: number) {
  const a = Math.log(min), b = Math.log(max)
  return this.fmap((v: any) => Math.exp(a + (b - a) * Number(v)))
}

/** resolve every lane in an event value; t/dur in seconds, wholeCycles = the hap's whole in global cycles */
export function resolveLanes(value: any, dur: number, cps: number, wholeCycles: number): any {
  if (!value || typeof value !== 'object') return value
  let out: any = value
  for (const [k, x] of Object.entries(value)) {
    if (!isLane(x)) continue
    if (out === value) out = { ...value }
    const rel = Number(value.release ?? 0.01)
    const span = dur + Math.max(0.05, Number.isFinite(rel) ? rel : 0.01) + 0.05
    // 5 ms steps; very long notes get coarser steps (at most 4000 points)
    const dt = Math.max(CONTROL_DT, span / 3999)
    const n = Math.max(2, Math.ceil(span / dt - 1e-9) + 1)
    const v = new Array<number>(n)
    if (x.kind === 'ramp') {
      const len = x.seconds ?? dur
      for (let i = 0; i < n; i++) {
        const p = len > 0 ? shapeProgress((i * dt) / len, x.shape) : 1
        v[i] = x.from! + (x.to! - x.from!) * p
      }
    } else {
      // local cycles per second
      const rate = wholeCycles > 0 ? ((x.end! - x.begin!) / wholeCycles) * cps : 0
      let last = NaN
      for (let i = 0; i < n; i++) {
        // past the note's end (release) the value holds where the note ended
        const y = x.at!(Math.min(x.begin! + i * dt * rate, x.end! - 1e-9))
        v[i] = Number.isFinite(y) ? y : last
        if (Number.isFinite(y)) last = y
      }
      const first = v.find((y) => Number.isFinite(y)) ?? 0
      for (let i = 0; i < n; i++) if (!Number.isFinite(v[i])) v[i] = first
    }
    out[k] = { lane: v.map((y) => Math.round(y * 1e6) / 1e6), dt }
  }
  return out
}

// ------------------------------------------------------------------------------------------ mixer

/** bus parameter: number, string (mini-notation) or pattern; edit lists stay as given */
export type MixParams = Record<string, any>
const EDIT_KEYS = new Set(['tapestop', 'stutter'])

export class Mixer {
  buses = new Map<number, MixParams>()
  /** what an instrument sets on a bus: read below what the piece says of the same bus, whichever is written first */
  under = new Map<number, MixParams>()
  master: MixParams = {}
  mix(orbit: number, params: MixParams) {
    const o = Number(orbit)
    this.buses.set(o, { ...(this.buses.get(o) ?? {}), ...spreadSends(o, params) })
  }
  setUnder(orbit: number, params: MixParams) {
    this.under.set(orbit, spreadSends(orbit, params))
  }
  setMaster(params: MixParams) {
    // the file's level is one number, and a render is long: said before it, not after
    const x = params?.loudness
    if (x !== undefined && x !== null && !(typeof x === 'number' && Number.isFinite(x) && x < 0)) {
      throw new Error('master({ loudness }) is one number in LUFS, below 0: for example -14')
    }
    this.master = { ...this.master, ...params }
  }
  get empty() {
    return this.buses.size === 0 && this.under.size === 0 && Object.keys(this.master).length === 0
  }
  /** sample every parameter: numbers stay numbers, patterns become `{ lane, dt }` from t = 0 */
  automation(seconds: number, cps: number, mini: (s: string) => Pattern): Automation {
    const conv = (params: MixParams) => {
      const out: Record<string, any> = {}
      for (const [k, x] of Object.entries(params)) {
        if (EDIT_KEYS.has(k)) { out[k] = editList(k, x, cps); continue }
        if (typeof x === 'number' || typeof x === 'boolean' || x === null) { out[k] = x; continue }
        // (a note value written as a fraction is not a slowed-down number)
        if (k === 'delaysync' && typeof x === 'string' && ONE_FRACTION.test(x)) { out[k] = x; continue }
        if (typeof x === 'string' && !/^[-\d.e]+$/.test(x.trim()) && !isMiniish(x)) { out[k] = x; continue }
        const pat = typeof x === 'string' ? (/^[-\d.e]+$/.test(x.trim()) ? pure(Number(x)) : mini(x)) : isPattern(x) ? x : reify(x)
        const n = Math.max(2, Math.ceil(seconds / CONTROL_DT) + 1)
        const v = new Array<number>(n)
        let constant = true
        for (let i = 0; i < n; i++) {
          const y = sampleNumber(pat, i * CONTROL_DT * cps)
          v[i] = Number.isFinite(y) ? y : i ? v[i - 1] : NaN
          if (i && v[i] !== v[0]) constant = false
        }
        const first = v.find((y) => Number.isFinite(y))
        if (first === undefined) {
          const h = pat.query(new TimeSpan(F(0), F(0)))[0]
          out[k] = typeof x === 'string' ? x : h && typeof h.value === 'string' ? h.value : null
          continue
        }
        for (let i = 0; i < n; i++) if (!Number.isFinite(v[i])) v[i] = first
        out[k] = constant ? v[0] : { lane: v.map((y) => Math.round(y * 1e6) / 1e6), dt: CONTROL_DT }
      }
      return out
    }
    const buses: Record<number, any> = {}
    for (const o of new Set([...this.buses.keys(), ...this.under.keys()])) buses[o] = conv({ ...this.under.get(o), ...this.buses.get(o) })
    checkSends(buses)
    return { buses, master: conv(this.master) }
  }
}
export interface Automation { buses: Record<number, Record<string, any>>; master: Record<string, any> }

/** mini-notation strings contain pattern syntax; plain words ('tape', 'wet') stay strings */
function isMiniish(s: string) {
  return /[<>\[\]*/!@~ ,:]/.test(s.trim())
}

/** edit lists (cycles) -> seconds. tapestop: [at, len, curve] | {at, len, curve};
 *  stutter: [at, len, count, gate, pitch, decay] | {at, len, count, gate, pitch, decay}; or arrays of those */
function editList(kind: string, x: any, cps: number): any[] {
  const one = (e: any) => {
    if (Array.isArray(e)) {
      const [at, len, a, b, c, d] = e
      e = kind === 'tapestop' ? { at, len, curve: a } : { at, len, count: a, gate: b, pitch: c, decay: d }
    }
    const o: any = { ...e, at: Number(e.at) / cps, len: Number(e.len) / cps }
    for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]
    return o
  }
  if (Array.isArray(x) && x.length && (Array.isArray(x[0]) || (typeof x[0] === 'object' && x[0] !== null))) return x.map(one)
  return [one(x)]
}
