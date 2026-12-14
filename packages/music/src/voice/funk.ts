// The funk kit's tools for the voice engine (browser side, and pure helpers the node side may share):
//
//  - pitch moves on a note: `scoop` (a bend up into the note), `fall` and `doit` (a drop or a rise off its end, the
//    level fading with it), in semitones, each with its own time; built on the engine's detune path (bend, penv), so
//    they work on samples (varispeed) and on oscillators alike;
//  - an envelope filter / wah: a resonant band-pass (or low-pass) whose centre follows the signal's level
//    (`autowah`, the depth) and/or a pedal position (`wah`, 0 heel .. 1 toe, a pattern or a lane), per note or on a bus;
//  - a rotary speaker: a treble horn and a bass drum rotor behind a crossover, each with its Doppler shift (a moving
//    delay) and its level swing, heard from two mics; slow and fast speeds with the rotors' own inertia;
//  - a channel vocoder: the part is the carrier, a sample (named) or another bus (a number) the modulator;
//  - groove templates: per-step timing and velocity tables applied to the event list (`groove("mpc16:58")`, arrays).
//
// This engine's own MIT code from public DSP knowledge: the trapezoidal state-variable filter (Zavalishin, "The Art
// of VA Filter Design"), RBJ cookbook biquads, Linkwitz-Riley crossovers, the rotating-source Doppler/amplitude model
// of a rotary speaker (Smith, Serafin, Abel and Berners, "Doppler simulation and the Leslie", DAFx 2002), the channel
// vocoder (Dudley; band-pass analysis, envelope followers, band-pass synthesis), and MPC-style swing as a share of
// an eighth note. Deterministic: no random draws but the seeded `groovehuman` scatter.

import { first, isLane, setParam } from './fx.ts'

type Params = Record<string, any>
const has = (P: Params, k: string) => P[k] !== undefined && P[k] !== null
const num = (x: any, d: number) => {
  if (x === undefined || x === null) return d
  const y = Number(first(x))
  return Number.isFinite(y) ? y : d
}

// ------------------------------------------------------------------------------------------- pitch moves

/** default times (s): a scoop is short, a fall longer, a doit in between */
export const MOVE_TIMES = { scoop: 0.07, fall: 0.3, doit: 0.2 }
/** level of a scooped note at its very start (it rises to 1 as the pitch arrives) */
export const SCOOP_DIP = 0.75

export interface PitchMoves {
  /** pitch offset in cents, x seconds after the onset */
  cents(x: number): number
  /** level factor, x seconds after the onset */
  gain(x: number): number
  /** when the moves are over (s after the onset): the voice can stop there if a fall or doit ends the note */
  end: number
  /** a fall or doit ends the note at `end` */
  ends: boolean
  /** the gate (hold) the note should have: through the end of a fall or doit */
  hold: number
}

/**
 * The scoop / fall / doit of one note, or null when none is set (or all are 0). `hold`: the note's gate as the
 * engine computed it; `dur`: the written note length; `oneShot`: a sample that plays to its own end (its hold is
 * the file's length), so a fall must finish inside it.
 *  - scoop A: the pitch starts A semitones under the note and arrives over `scooptime` (a quadratic ease-out); the
 *    level starts at SCOOP_DIP and rises with it.
 *  - fall A: from the note's written end (or, for a one-shot, early enough to finish inside it) the pitch drops by A
 *    semitones over `falltime`, faster and faster (quadratic), while the level fades out (raised cosine).
 *  - doit A: the same upwards (a rise that speeds up, power 1.5).
 */
export function pitchMoves(v: Params, hold: number, dur: number, oneShot: boolean): PitchMoves | null {
  const sA = Math.abs(num(v.scoop, 0)), fA = Math.abs(num(v.fall, 0)), dA = Math.abs(num(v.doit, 0))
  if (!(sA > 0) && !(fA > 0) && !(dA > 0)) return null
  const sT = Math.max(0.005, num(v.scooptime, MOVE_TIMES.scoop))
  const fT = Math.max(0.01, num(v.falltime, MOVE_TIMES.fall))
  const dT = Math.max(0.01, num(v.doittime, MOVE_TIMES.doit))
  const T = fA > 0 && dA > 0 ? Math.max(fT, dT) : fA > 0 ? fT : dA > 0 ? dT : 0
  const ends = T > 0
  // where the fall / doit starts: at the written end; a one-shot sample must finish inside its file
  const start = !ends ? hold : Math.max(0.005, oneShot ? Math.min(dur, hold - T) : Math.min(dur, hold))
  const end = ends ? start + T : sA > 0 ? sT : 0
  return {
    ends,
    end,
    hold: ends ? end : hold,
    cents: (x) => {
      let c = 0
      if (sA > 0 && x < sT) { const u = 1 - Math.max(0, x) / sT; c -= 100 * sA * u * u }
      if (fA > 0 && x > start) { const u = Math.min(1, (x - start) / fT); c -= 100 * fA * u * u }
      if (dA > 0 && x > start) { const u = Math.min(1, (x - start) / dT); c += 100 * dA * u ** 1.5 }
      return c
    },
    gain: (x) => {
      let g = 1
      if (sA > 0 && x < sT) g *= SCOOP_DIP + (1 - SCOOP_DIP) * (Math.max(0, x) / sT)
      if (ends && x > start) { const u = Math.min(1, (x - start) / T); g *= 0.5 * (1 + Math.cos(Math.PI * u)) }
      return g
    },
  }
}

// ------------------------------------------------------------------------------------------- groove

/** a groove table: timing offsets (share of a step, + late) and velocity factors, one per step, repeating */
export interface GrooveTable { time: number[]; vel: number[] }

/**
 * A preset or a written table -> per-step timing offsets (share of a step; + is late):
 *  - "mpc16:S" (S 50..75, MPC swing percent): every second 16th sits at S% of its eighth instead of 50%:
 *    late by (S/50 - 1) steps. "mpc16" alone is 58.
 *  - "mpc8:S": eighth-note swing: the off eighth (step 2 of 4) late by 2 (S/50 - 1) steps, the 16th after it half
 *    as much. "mpc8" alone is 62.
 *  - a list of numbers ([0, 0.12, 0, 0.08] or "0:0.12:0:0.08"): offsets per step, repeating.
 * Anything else: no table.
 */
export function grooveTime(x: unknown): number[] | null {
  if (x === undefined || x === null) return null
  const list = Array.isArray(x) ? x : typeof x === 'string' ? x.split(':') : [x]
  const name = String(list[0]).trim().toLowerCase()
  const amt = list.length > 1 ? Number(list[1]) : NaN
  if (name === 'mpc16') {
    const s = Number.isFinite(amt) ? Math.min(75, Math.max(50, amt)) : 58
    return [0, s / 50 - 1]
  }
  if (name === 'mpc8') {
    const s = Number.isFinite(amt) ? Math.min(75, Math.max(50, amt)) : 62
    const d = 2 * (s / 50 - 1)
    return [0, 0, d, d / 2]
  }
  const nums = list.map(Number)
  return nums.length && nums.every((y) => Number.isFinite(y)) ? nums : null
}

/** velocity factors per step: a list of numbers (or "1:0.6:0.8:0.6"), else null */
export function grooveVel(x: unknown): number[] | null {
  if (x === undefined || x === null) return null
  const list = (Array.isArray(x) ? x : typeof x === 'string' ? x.split(':') : [x]).map(Number)
  return list.length && list.every((y) => Number.isFinite(y) && y >= 0) ? list : null
}

/** FNV-1a over a string, for the seeded scatter */
function hash(str: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) }
  return h >>> 0
}
/** two uniform draws from a key (mulberry32), turned into one standard normal (Box-Muller) */
function normalFrom(key: number): number {
  let s = key >>> 0
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const a = Math.max(1e-12, next()), b = next()
  return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b)
}

/** does any event set a groove control? */
export const usesGroove = (evs: { value: Params }[]) => evs.some((e) => e.value && (has(e.value, 'groove') || has(e.value, 'groovevel') || has(e.value, 'groovehuman')))

/**
 * Groove templates on an event list (seconds), at `cps` cycles a second. Each event that sets `groove`, `groovevel`
 * or `groovehuman` is placed by its nearest step (`groovesteps` a cycle, 16 by default: 16ths in a 4/4 bar):
 *  - its onset moves by the table's offset for that step x `grooveamt` (1) x the step length;
 *  - its velocity is multiplied by the velocity table's factor for that step;
 *  - `groovehuman` (ms): a further scatter, normally distributed with that standard deviation, the same every render
 *    (drawn from the seed and the event: its time, sound, note and n).
 * Events that set none of them are returned untouched, and a list where none does is returned as it is.
 */
export function applyGroove<E extends { t: number; value: Params }>(evs: E[], cps: number, seed: number): E[] {
  if (!usesGroove(evs) || !(cps > 0)) return evs
  return evs.map((e) => {
    const v = e.value
    if (!v || !(has(v, 'groove') || has(v, 'groovevel') || has(v, 'groovehuman'))) return e
    const steps = Math.max(1, Math.round(num(v.groovesteps, 16)))
    const stepLen = 1 / (cps * steps)
    const pos = e.t / stepLen
    const i = Math.round(pos)
    const at = <T>(a: T[]) => a[((i % a.length) + a.length) % a.length]
    const time = grooveTime(v.groove), vel = grooveVel(v.groovevel)
    let dt = time ? at(time) * num(v.grooveamt, 1) * stepLen : 0
    const hm = num(v.groovehuman, 0)
    if (hm > 0) dt += (normalFrom(hash(`${seed}|${e.t.toFixed(6)}|${v.s ?? ''}|${v.note ?? ''}|${v.n ?? ''}|${v.orbit ?? ''}`)) * hm) / 1000
    const out: Params = { ...v }
    if (vel) out.velocity = (v.velocity === undefined || v.velocity === null ? 1 : Number(first(v.velocity))) * at(vel)
    return { ...e, t: Math.max(0, e.t + dt), value: out }
  })
}

// ------------------------------------------------------------------------------------------- worklets

/** controls that switch the funk worklet module on (a voice or a bus that sets one of them) */
export const FUNK_KEYS = ['autowah', 'wah', 'rotary', 'vocoder']
export const usesFunk = (P: Params | undefined) => !!P && FUNK_KEYS.some((k) => has(P, k))
const on = (P: Params, k: string) => has(P, k) && (isLane(P[k]) || num(P[k], 0) !== 0)
/** the wah runs when `wah` (the pedal) is set or `autowah` (the follower's depth) is set and not 0, unless `wahmix`
 *  is 0: those settings render as if it were not there */
export const usesWah = (P: Params) => (has(P, 'wah') || on(P, 'autowah')) && !(has(P, 'wahmix') && !isLane(P.wahmix) && num(P.wahmix, 1) === 0)
/** the rotary speaker runs when `rotary` (its mix) is set above 0 or moves */
export const usesRotary = (P: Params) => has(P, 'rotary') && (isLane(P.rotary) || num(P.rotary, 0) > 0)
/** a voice's vocoder runs when it names a modulator and `vocmix` is not 0 */
export const vocoderOn = (P: Params) => has(P, 'vocoder') && !(has(P, 'vocmix') && !isLane(P.vocmix) && num(P.vocmix, 1) === 0)

/** wah defaults: the sweep range (Hz), resonance, follower times (s), and the level window the follower maps onto the
 *  range (dBFS: a signal at FLOOR or under leaves the filter at the pedal; at FLOOR + SPAN it adds the whole depth) */
export const WAH = { lo: 350, hi: 2200, q: 5, attack: 0.004, release: 0.12, floor: -42, span: 36 }
/** rotary speaker: rotor speeds (Hz) slow and fast, rise and fall time constants (s), crossover (Hz), Doppler
 *  excursion (s, radius / speed of sound) and level swing of each rotor, the mics' angles (radians) */
export const ROTARY = {
  horn: { slow: 0.8, fast: 6.6, up: 0.32, down: 0.55, doppler: 0.00045, am: 0.55 },
  drum: { slow: 0.68, fast: 5.8, up: 1.6, down: 2.1, doppler: 0.00018, am: 0.3 },
  crossover: 800, mics: [0, 2.3], base: 0.002,
}
/** vocoder: bands, their range (Hz), follower times (s), the sibilance band (Hz), output gain (fitted so a saw chord
 *  vocoded by a spoken phrase comes out near the chord's own level) */
export const VOCODER = { bands: 20, lo: 110, hi: 7600, attack: 0.003, release: 0.035, sib: 0.25, sibHz: 5500, gain: 3.2 }

export const FUNK_WORKLETS = `
// RBJ cookbook biquad (direct form II transposed), coefficients normalised by a0
function biquad(type, f, q, sr) {
  const w = 2 * Math.PI * Math.min(f, sr * 0.45) / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * q)
  let b0, b1, b2
  if (type === 'lp') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = (1 - cs) / 2 }
  else if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = (1 + cs) / 2 }
  else { b0 = al; b1 = 0; b2 = -al } // band-pass, 0 dB peak
  const a0 = 1 + al
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: (-2 * cs) / a0, a2: (1 - al) / a0, z1: 0, z2: 0 }
}
function bq(s, x) { const y = s.b0 * x + s.z1; s.z1 = s.b1 * x - s.a1 * y + s.z2; s.z2 = s.b2 * x - s.a2 * y; return y }
// 4-point Catmull-Rom read of a circular buffer d samples behind the write index w
function readFrac(buf, w, d) {
  const L = buf.length, p = w - d, i = Math.floor(p), f = p - i
  const at = (k) => buf[((k % L) + L) % L]
  const y0 = at(i - 1), y1 = at(i), y2 = at(i + 1), y3 = at(i + 2)
  return y1 + 0.5 * f * (y2 - y0 + f * (2 * y0 - 5 * y1 + 4 * y2 - y3 + f * (3 * (y1 - y2) + y3 - y0)))
}
const pv = (a, i) => (a.length > 1 ? a[i] : a[0])

// Envelope filter / wah: a trapezoidal state-variable filter (Zavalishin) per channel. Its centre is
// lo * (hi / lo)^pos, pos = pedal + depth * (the follower's level mapped from [floor, floor + span] dBFS onto 0..1),
// clamped to 0..1. The follower: the channels' mean absolute value through a one-pole attack / release, plus sens dB.
// Band-pass mode outputs the band at 0.7 x its resonant peak gain (q): a wah's boosted peak, near the dry level on a
// guitar (measured: -2 to +5 dB with the pedal or the follower in mid range); low-pass mode the resonant low-pass.
// mix: dry (1 - mix) + filtered mix.
class Wah extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'pedal', defaultValue: 0 }, { name: 'depth', defaultValue: 0 }, { name: 'q', defaultValue: 5, minValue: 0.3 },
      { name: 'lo', defaultValue: 350, minValue: 20 }, { name: 'hi', defaultValue: 2200, minValue: 20 },
      { name: 'sens', defaultValue: 0 }, { name: 'mix', defaultValue: 1 },
    ]
  }
  constructor(o) {
    super()
    const p = (o && o.processorOptions) || {}
    this.ch = p.channels || 2
    this.lp = p.mode === 'lp'
    this.end = p.end ?? Infinity
    this.ka = Math.exp(-1 / (Math.max(1e-4, p.attack ?? 0.004) * sampleRate))
    this.kr = Math.exp(-1 / (Math.max(1e-4, p.release ?? 0.12) * sampleRate))
    this.floor = p.floor ?? -42
    this.span = p.span ?? 36
    this.env = 0
    this.s1 = new Float64Array(this.ch)
    this.s2 = new Float64Array(this.ch)
  }
  process(inputs, outputs, P) {
    const inp = inputs[0], out = outputs[0], n = out[0].length
    if (currentTime > this.end) return false
    const ok = inp && inp.length
    for (let i = 0; i < n; i++) {
      let a = 0
      if (ok) { for (let c = 0; c < this.ch; c++) a += Math.abs((inp[c] ?? inp[0])[i]); a /= this.ch }
      this.env = a > this.env ? this.ka * this.env + (1 - this.ka) * a : this.kr * this.env + (1 - this.kr) * a
      const depth = pv(P.depth, i)
      let pos = pv(P.pedal, i)
      if (depth !== 0) {
        const d = 20 * Math.log10(Math.max(1e-9, this.env)) + pv(P.sens, i)
        pos += depth * Math.min(1, Math.max(0, (d - this.floor) / this.span))
      }
      pos = Math.min(1, Math.max(0, pos))
      const lo = pv(P.lo, i), hi = Math.max(lo, pv(P.hi, i)), q = pv(P.q, i), mix = pv(P.mix, i)
      const fc = Math.min(sampleRate * 0.45, lo * Math.pow(hi / lo, pos))
      const g = Math.tan(Math.PI * fc / sampleRate), k = 1 / q
      const a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2
      const norm = this.lp ? 1 : 0.7
      for (let c = 0; c < this.ch; c++) {
        const x = ok ? (inp[c] ?? inp[0])[i] : 0
        const v3 = x - this.s2[c]
        const v1 = a1 * this.s1[c] + a2 * v3
        const v2 = this.s2[c] + a2 * this.s1[c] + a3 * v3
        this.s1[c] = 2 * v1 - this.s1[c]
        this.s2[c] = 2 * v2 - this.s2[c]
        const y = (this.lp ? v2 : v1) * norm
        out[c][i] = x * (1 - mix) + y * mix
      }
    }
    for (let c = this.ch; c < out.length; c++) out[c].set(out[0])
    return true
  }
}
registerProcessor('vos-wah', Wah)

// Rotary speaker. The input (summed to mono, as a rotary cabinet takes it) splits at the crossover (Linkwitz-Riley,
// two Butterworth sections each side). Each rotor turns at a speed that follows its target (slow + (fast - slow) x
// speed) with its own time constant (rising and falling differ; ramp scales them). A rotor heard by a mic at angle a:
// delay = base - doppler x cos(phase - a) (the source nearing the mic: shorter path), level = 1 + am x cos(phase - a).
// Horn: two mics; drum: the same two mics with half the angle between them. The rotor phases start from the time
// the node starts (phase = 2 pi f t), so voices that each run their own speaker still turn together.
class Rotary extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'speed', defaultValue: 0 }, { name: 'mix', defaultValue: 1 }, { name: 'ramp', defaultValue: 1, minValue: 0.01 }] }
  constructor(o) {
    super()
    const p = (o && o.processorOptions) || {}
    this.R = p.R
    this.end = p.end ?? Infinity
    const sr = sampleRate, X = this.R.crossover
    this.lo = [biquad('lp', X, Math.SQRT1_2, sr), biquad('lp', X, Math.SQRT1_2, sr)]
    this.hi = [biquad('hp', X, Math.SQRT1_2, sr), biquad('hp', X, Math.SQRT1_2, sr)]
    this.L = 2048
    this.hb = new Float32Array(this.L)
    this.db = new Float32Array(this.L)
    this.w = 0
    this.started = false
  }
  process(inputs, outputs, P) {
    const inp = inputs[0], out = outputs[0], n = out[0].length, R = this.R, sr = sampleRate
    if (currentTime > this.end) return false
    const ok = inp && inp.length
    if (!this.started) {
      const s = P.speed[0]
      this.fh = R.horn.slow + (R.horn.fast - R.horn.slow) * s
      this.fd = R.drum.slow + (R.drum.fast - R.drum.slow) * s
      this.ph = 2 * Math.PI * this.fh * currentTime
      this.pd = 2 * Math.PI * this.fd * currentTime + 1.3
      this.started = true
    }
    const L = this.L
    for (let i = 0; i < n; i++) {
      const s = Math.min(1, Math.max(0, pv(P.speed, i))), ramp = pv(P.ramp, i), mix = pv(P.mix, i)
      const th = R.horn.slow + (R.horn.fast - R.horn.slow) * s, td = R.drum.slow + (R.drum.fast - R.drum.slow) * s
      const kh = 1 - Math.exp(-1 / (Math.max(1e-3, (th > this.fh ? R.horn.up : R.horn.down) * ramp) * sr))
      const kd = 1 - Math.exp(-1 / (Math.max(1e-3, (td > this.fd ? R.drum.up : R.drum.down) * ramp) * sr))
      this.fh += (th - this.fh) * kh
      this.fd += (td - this.fd) * kd
      this.ph += 2 * Math.PI * this.fh / sr
      this.pd += 2 * Math.PI * this.fd / sr
      if (this.ph > 1e4) this.ph -= 2 * Math.PI * Math.floor(this.ph / (2 * Math.PI))
      if (this.pd > 1e4) this.pd -= 2 * Math.PI * Math.floor(this.pd / (2 * Math.PI))
      let x = 0, dry0 = 0, dry1 = 0
      if (ok) {
        const l = inp[0][i], r = (inp[1] ?? inp[0])[i]
        dry0 = l; dry1 = r; x = 0.5 * (l + r)
      }
      this.hb[this.w] = bq(this.hi[1], bq(this.hi[0], x))
      this.db[this.w] = bq(this.lo[1], bq(this.lo[0], x))
      for (let c = 0; c < 2; c++) {
        const ah = this.ph - R.mics[c], ad = this.pd - R.mics[c] / 2
        const ch = Math.cos(ah), cd = Math.cos(ad)
        const yh = readFrac(this.hb, this.w, (R.base - R.horn.doppler * ch) * sr) * (1 + R.horn.am * ch)
        const yd = readFrac(this.db, this.w, (R.base - R.drum.doppler * cd) * sr) * (1 + R.drum.am * cd)
        const wet = yh + yd
        out[c][i] = (c ? dry1 : dry0) * (1 - mix) + wet * mix
      }
      this.w = (this.w + 1) % L
    }
    return true
  }
}
registerProcessor('vos-rotary', Rotary)

// Channel vocoder. Input 0 the carrier (its channels kept), input 1 the modulator (summed to mono). The modulator is
// levelled by a slow peak follower (10 ms up, 1 s down), split into log-spaced bands (two band-pass sections each),
// and each band's level (rectified, one-pole attack / release) scales the same band of the carrier. Sibilance: the
// modulator above sibHz (two high-pass sections) is added straight through, x sib. mix: dry (1 - mix) + vocoded mix.
class Vocoder extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'mix', defaultValue: 1 }, { name: 'sib', defaultValue: 0.25 }] }
  constructor(o) {
    super()
    const p = (o && o.processorOptions) || {}
    const V = p.V, sr = sampleRate
    this.ch = p.channels || 2
    this.end = p.end ?? Infinity
    this.gain = V.gain
    const N = Math.max(4, Math.min(40, Math.round(p.bands || V.bands)))
    const r = Math.pow(V.hi / V.lo, 1 / (N - 1)), q = Math.sqrt(r) / (r - 1)
    this.N = N
    this.fm = []; this.fc = []
    for (let k = 0; k < N; k++) {
      const f = V.lo * Math.pow(r, k)
      this.fm.push([biquad('bp', f, q, sr), biquad('bp', f, q, sr)])
      const row = []
      for (let c = 0; c < this.ch; c++) row.push([biquad('bp', f, q, sr), biquad('bp', f, q, sr)])
      this.fc.push(row)
    }
    this.acc = new Float64Array(this.ch)
    this.env = new Float64Array(N)
    this.ka = Math.exp(-1 / (V.attack * sr)); this.kr = Math.exp(-1 / (V.release * sr))
    this.pk = 0; this.pka = Math.exp(-1 / (0.01 * sr)); this.pkr = Math.exp(-1 / (1 * sr))
    this.sh = [biquad('hp', V.sibHz, Math.SQRT1_2, sr), biquad('hp', V.sibHz, Math.SQRT1_2, sr)]
  }
  process(inputs, outputs, P) {
    const car = inputs[0], mod = inputs[1], out = outputs[0], n = out[0].length
    if (currentTime > this.end) return false
    const okc = car && car.length, okm = mod && mod.length
    for (let i = 0; i < n; i++) {
      let m = 0
      if (okm) { for (let c = 0; c < mod.length; c++) m += mod[c][i]; m /= mod.length }
      const a = Math.abs(m)
      this.pk = a > this.pk ? this.pka * this.pk + (1 - this.pka) * a : this.pkr * this.pk + (1 - this.pkr) * a
      const mn = m / Math.max(this.pk, 1e-3)
      const mix = pv(P.mix, i), sib = pv(P.sib, i) * bq(this.sh[1], bq(this.sh[0], mn)) * 0.5
      const acc = this.acc
      acc.fill(0)
      for (let k = 0; k < this.N; k++) {
        const b = Math.abs(bq(this.fm[k][1], bq(this.fm[k][0], mn)))
        this.env[k] = b > this.env[k] ? this.ka * this.env[k] + (1 - this.ka) * b : this.kr * this.env[k] + (1 - this.kr) * b
        const e = this.env[k]
        for (let c = 0; c < this.ch; c++) {
          const x = okc ? (car[c] ?? car[0])[i] : 0
          acc[c] += bq(this.fc[k][c][1], bq(this.fc[k][c][0], x)) * e
        }
      }
      for (let c = 0; c < out.length; c++) {
        const cc = Math.min(c, this.ch - 1)
        const x = okc ? (car[cc] ?? car[0])[i] : 0
        out[c][i] = x * (1 - mix) + (acc[cc] * this.gain + sib) * mix
      }
    }
    return true
  }
}
registerProcessor('vos-vocoder', Vocoder)
`

/** the wah / envelope filter on a voice (t0 its onset, end when it stops) or a bus (t0 0, end Infinity) */
export function wah(ctx: BaseAudioContext, input: AudioNode, P: Params, t0: number, end: number, channels = 2): AudioNode {
  const mode = String(P.wahtype ?? 'bp').toLowerCase() === 'lp' ? 'lp' : 'bp'
  const w = new AudioWorkletNode(ctx, 'vos-wah', {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [Math.max(1, Math.min(2, channels))],
    processorOptions: { channels: Math.max(1, Math.min(2, channels)), mode, end, attack: num(P.wahattack, WAH.attack), release: num(P.wahrelease, WAH.release), floor: WAH.floor, span: WAH.span },
  })
  const prm = (n: string) => w.parameters.get(n)!
  if (has(P, 'wah')) setParam(prm('pedal'), P.wah, t0, (y) => Math.min(1, Math.max(0, y)))
  if (has(P, 'autowah')) setParam(prm('depth'), P.autowah, t0, (y) => Math.min(2, Math.max(-2, y)))
  setParam(prm('q'), has(P, 'wahq') ? P.wahq : mode === 'lp' ? 2.5 : WAH.q, t0, (y) => Math.max(0.3, y))
  setParam(prm('lo'), has(P, 'wahlo') ? P.wahlo : WAH.lo, t0, (y) => Math.max(20, y))
  setParam(prm('hi'), has(P, 'wahhi') ? P.wahhi : WAH.hi, t0, (y) => Math.max(20, y))
  if (has(P, 'wahsens')) setParam(prm('sens'), P.wahsens, t0)
  if (has(P, 'wahmix')) setParam(prm('mix'), P.wahmix, t0, (y) => Math.min(1, Math.max(0, y)))
  input.connect(w)
  return w
}

/** a rotor speed control: 0 slow (chorale) .. 1 fast (tremolo); "slow" / "fast" by name */
export const rotarySpeedOf = (x: any): any => {
  if (isLane(x)) return x
  const s = String(x ?? '').trim().toLowerCase()
  if (s === 'fast' || s === 'tremolo') return 1
  if (s === 'slow' || s === 'chorale') return 0
  const y = Number(x)
  return Number.isFinite(y) ? Math.min(1, Math.max(0, y)) : 0
}

/** the rotary speaker on a voice or a bus (stereo out) */
export function rotary(ctx: BaseAudioContext, input: AudioNode, P: Params, t0: number, end: number): AudioNode {
  const w = new AudioWorkletNode(ctx, 'vos-rotary', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { R: ROTARY, end } })
  const prm = (n: string) => w.parameters.get(n)!
  setParam(prm('speed'), rotarySpeedOf(P.rotaryspeed ?? 0), t0, (y) => Math.min(1, Math.max(0, y)))
  setParam(prm('mix'), P.rotary, t0, (y) => Math.min(1, Math.max(0, y)))
  if (has(P, 'rotaryramp')) setParam(prm('ramp'), P.rotaryramp, t0, (y) => Math.max(0.01, y))
  input.connect(w)
  return w
}

/** the vocoder: `carrier` through it, `modulator` (any node) as its input 1; null modulator = silence in */
export function vocoder(ctx: BaseAudioContext, carrier: AudioNode, modulator: AudioNode | null, P: Params, t0: number, end: number, channels = 2): AudioNode {
  const ch = Math.max(1, Math.min(2, channels))
  const w = new AudioWorkletNode(ctx, 'vos-vocoder', {
    numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [ch],
    processorOptions: { V: VOCODER, channels: ch, end, bands: has(P, 'vocbands') ? num(P.vocbands, VOCODER.bands) : VOCODER.bands },
  })
  const prm = (n: string) => w.parameters.get(n)!
  if (has(P, 'vocmix')) setParam(prm('mix'), P.vocmix, t0, (y) => Math.min(1, Math.max(0, y)))
  if (has(P, 'vocsib')) setParam(prm('sib'), P.vocsib, t0, (y) => Math.max(0, y))
  carrier.connect(w, 0, 0)
  if (modulator) modulator.connect(w, 0, 1)
  return w
}

/** the vocoder's modulator as written: a bus number, or a sound name with an optional n ("vox_funk:3", ["vox_funk", 3]) */
export function vocoderSource(x: any): { orbit: number } | { s: string; n?: number } | null {
  if (x === undefined || x === null) return null
  const list = Array.isArray(x) ? x : [x]
  if (list.length === 1 && typeof list[0] === 'number') return Number.isFinite(list[0]) ? { orbit: list[0] } : null
  const head = String(list[0]).trim()
  if (/^-?\d+(\.\d+)?$/.test(head) && list.length === 1) return { orbit: Number(head) }
  const [name, nn] = list.length > 1 ? [head, Number(list[1])] : head.split(':').length > 1 ? [head.split(':')[0], Number(head.split(':')[1])] : [head, undefined]
  if (!name) return null
  return Number.isFinite(nn as number) ? { s: name, n: nn as number } : { s: name }
}
