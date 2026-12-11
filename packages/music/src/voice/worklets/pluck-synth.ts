// `pluck`: plucked strings by extended Karplus-Strong (a digital waveguide string), one AudioWorklet processor
// per note. s("pluck") (= pluck:nylon), s("pluck:steel" | "pluck:harp" | "pluck:koto" | "pluck:synth"); ship
// sample set only (in the test set `pluck` stays Strudel's Dirt sample). Controls: docs/engine-extensions.md.
//
// Per note, two string loops (the two polarisations: a cent or so apart, different decays, mixed), each:
//   delay line, read with 4-point Hermite interpolation at fs/f - (loop-filter + allpass phase delay), so the
//   pitch is exact and follows the a-rate `detune` input (bends, vibrato, glides move the string, no retrigger);
//   a one-pole loss filter g(1+a)/(1+a z^-1) fitted to two decay times: T60 at the fundamental and at a high
//   harmonic (Jaffe-Smith / Valimaki loop-filter design; values per preset, measured on CC0 recordings);
//   an optional first-order allpass for stiffness (dispersion: upper partials sharpen).
// The excitation (one period) mixes a triangle displacement peaked at the pick position with seeded noise, then
// a pick-position comb (1 - z^-bN) and a velocity / hardness-dependent one-pole low-pass (louder = brighter); a
// few body resonances (parallel band-passes) colour the output. Pick position, brightness and the polarisation
// detune are jittered per note.
//
// Algorithms after Karplus-Strong 1983, Jaffe-Smith 1983 (extended KS) and J. O. Smith, Physical Audio Signal
// Processing (CCRMA), as summarised in docs/research/synth-engines/acoustic-models-and-alternatives.md section 3.
// Our own code; no GPL/LGPL source was used.

import { registerSourceModel, type SourceModelSpec } from '../engine.ts'

export interface PluckPreset {
  /** fundamental T60 (s) at fRef Hz, scaling as (f0/fRef)^-p */
  t60: number
  fRef: number
  p: number
  /** above `knee` Hz the fundamental T60 falls a further (f0/knee)^-kneeP (thin high strings) */
  knee?: number
  kneeP?: number
  /** T60 at the "high" harmonic (min(8 f0, 4 kHz)) = fundamental T60 x (fh/f0)^-q */
  q: number
  /** excitation low-pass in multiples of f0 at velocity 0 and 1 (hardness 0.5), log-interpolated, at most exMax Hz
   *  (a finger or pick is the same size on every string: low strings get many harmonics, high strings few) */
  ex: [number, number]
  exMax: number
  /** pick position (fraction of the string) */
  pick: number
  /** share of noise in the excitation (0: a clean triangle pluck, 1: noise, the classic KS) */
  noise: number
  /** second polarisation: detune (cents), T60 ratio, mix (0..1) */
  pol: [number, number, number]
  /** stiffness allpass coefficient (0 = none; negative stretches the partials) */
  disp: number
  /** body resonances: [Hz, Q, gain dB] */
  body: [number, number, number][]
  gain: number
  maxRing: number
}

// Values: docs/synth-engine-notes.md, "Acoustic instruments" (fitted to VCSL concert harp and Karoryfer
// Shinyguitar (CC0) per-harmonic decays by scripts/acoustic-check.ts models).
export const PLUCK_PRESETS: Record<string, PluckPreset> = {
  nylon: { t60: 4.5, fRef: 110, p: 0.55, q: 0.9, ex: [3, 14], exMax: 5000, pick: 0.17, noise: 0.4, pol: [0.8, 0.55, 0.3], disp: 0, body: [[98, 9, 7], [205, 7, 5], [400, 4, 2]], gain: 0.18, maxRing: 8 },
  steel: { t60: 7, fRef: 110, p: 0.6, q: 0.65, ex: [5, 30], exMax: 9000, pick: 0.12, noise: 0.45, pol: [1.2, 0.6, 0.35], disp: -0.04, body: [[102, 9, 5], [220, 7, 4], [460, 4, 2]], gain: 0.21, maxRing: 10 },
  harp: { t60: 16, fRef: 130, p: 0.55, knee: 1200, kneeP: 1.5, q: 1.25, ex: [2.5, 9], exMax: 6000, pick: 0.3, noise: 0.45, pol: [0.6, 0.7, 0.3], disp: 0, body: [[170, 4, 4], [340, 3, 2]], gain: 0.21, maxRing: 14 },
  koto: { t60: 3.2, fRef: 220, p: 0.5, q: 0.8, ex: [6, 40], exMax: 11000, pick: 0.08, noise: 0.35, pol: [1.5, 0.5, 0.35], disp: -0.06, body: [[260, 6, 4], [620, 4, 2]], gain: 0.21, maxRing: 6 },
  synth: { t60: 1.2, fRef: 220, p: 0.3, q: 0.55, ex: [10, 70], exMax: 16000, pick: 0.25, noise: 1, pol: [1.5, 0.8, 0.45], disp: 0, body: [], gain: 0.21, maxRing: 3 },
}
export const PLUCK_DEFAULT = 'nylon'

const num = (x: any, d: number) => { const y = Array.isArray(x) ? x[0] : x && typeof x === 'object' && Array.isArray(x.lane) ? x.lane[0] : x; const n = Number(y); return y === undefined || y === null || !Number.isFinite(n) ? d : n }
function rnd(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }

export function pluckPreset(v: Record<string, any>): PluckPreset {
  return PLUCK_PRESETS[typeof v.n === 'string' && PLUCK_PRESETS[v.n] ? v.n : PLUCK_DEFAULT]
}

/** one note's parameters (main thread; JSON-safe) */
export interface PluckNote {
  f0: number
  loops: { det: number; t60: number; t60hi: number; mix: number }[]
  /** excitation: one period of samples */
  ex: number[]
  disp: number
  body: [number, number, number][]
  gain: number
  ring: number
}
export function pluckNote(v: Record<string, any>, f0: number, velocity: number, sampleRate: number, seed: number): PluckNote {
  const P = pluckPreset(v)
  const R = rnd(seed)
  const jit = (a: number) => (R() * 2 - 1) * a
  const ring = Math.max(0.02, num(v.ring, 1))
  const hard = Math.max(0, Math.min(1, num(v.hardness, 0.5)))
  const vel = Math.max(0, Math.min(1, velocity))
  const t60 = Math.min(P.maxRing * 1.5, P.t60 * (f0 / P.fRef) ** -P.p * (P.knee && f0 > P.knee ? (f0 / P.knee) ** -(P.kneeP ?? 1) : 1)) * ring
  const fh = Math.min(8 * f0, 4000)
  const t60hi = t60 * (fh / f0) ** -P.q
  const [det, tr, mix] = P.pol
  const d2 = det * (1 + jit(0.4))
  // per-note tuning scatter (cents; a re-plucked string never starts at exactly the same tension); the two
  // polarisations sit either side of it so the heard pitch is the note's
  const c0 = jit(1)
  const loops = [{ det: c0 - mix * d2, t60, t60hi, mix: 1 - mix }, { det: c0 + (1 - mix) * d2, t60: t60 * tr, t60hi: t60hi * tr, mix }]
  // excitation: one period
  const N = Math.max(4, Math.round(sampleRate / f0))
  const pick = Math.max(0.02, Math.min(0.5, num(v.strike, P.pick) * (1 + jit(0.25))))
  const m = Math.max(1, Math.round(pick * N))
  const ex = new Float64Array(N)
  for (let i = 0; i < N; i++) {
    const tri = i < m ? i / m : (N - i) / (N - m)
    ex[i] = (1 - P.noise) * tri + P.noise * (R() * 2 - 1)
  }
  // pick-position comb on the noise part (the triangle already has it)
  if (P.noise > 0) { const c = Float64Array.from(ex); for (let i = 0; i < N; i++) ex[i] = c[i] - P.noise * 0.5 * (i >= m ? c[i - m] : 0) }
  // velocity / hardness low-pass (one pole, run twice around the period so it wraps smoothly)
  const fc = Math.min(sampleRate * 0.45, P.exMax, f0 * P.ex[0] * (P.ex[1] / P.ex[0]) ** vel * 2 ** ((hard - 0.5) * 3 + jit(0.4)))
  const k = 1 - Math.exp((-2 * Math.PI * fc) / sampleRate)
  let y = 0
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < N; i++) { y += k * (ex[i] - y); if (pass) ex[i] = y }
  // no DC (it would ring forever in the loop), unit rms
  const mean = ex.reduce((s, x) => s + x, 0) / N
  let e = 0
  for (let i = 0; i < N; i++) { ex[i] -= mean; e += ex[i] * ex[i] }
  const g = 1 / Math.sqrt(e / N || 1)
  const disp = P.disp + num(v.stiff, 0) * -0.5
  return { f0, loops, ex: Array.from(ex, (x) => x * g), disp, body: P.body, gain: P.gain, ring: Math.min(P.maxRing, t60) }
}

// -------------------------------------------------------------------------------------------------
// the processor (runnable in Node for tests: pluckModule({ sampleRate }).PluckCore)

export function pluckModule(scope: { sampleRate: number; AudioWorkletProcessor?: any; registerProcessor?: (n: string, c: any) => void }) {
  const SIZE = 8192, MASK = SIZE - 1
  /** one-pole loop filter coefficient a (lowpass, -1 < a <= 0) with |H(w)|/|H(0)| = r */
  const solveA = (r: number, w: number) => {
    if (r >= 0.9999) return 0
    const c = Math.cos(w), A = 1 - r * r, B = 2 - 2 * r * r * c
    const disc = B * B - 4 * A * A
    if (disc < 0) return -0.99
    const a1 = (-B + Math.sqrt(disc)) / (2 * A), a2 = (-B - Math.sqrt(disc)) / (2 * A)
    const a = a1 > -1 && a1 <= 0 ? a1 : a2
    return Math.max(-0.99, Math.min(0, a))
  }
  class Loop {
    buf: Float64Array; w: number; det: number; k: number; t60: number; t60hi: number; mix: number
    g: number; a: number; lp: number; c: number; ap1: number; apy1: number; pd: number; f: number
    constructor(spec: { det: number; t60: number; t60hi: number; mix: number }, disp: number) {
      this.buf = new Float64Array(SIZE); this.w = 0
      this.det = spec.det; this.k = 2 ** (spec.det / 1200); this.t60 = spec.t60; this.t60hi = spec.t60hi; this.mix = spec.mix
      this.g = 1; this.a = 0; this.lp = 0; this.c = disp; this.ap1 = 0; this.apy1 = 0; this.pd = 0; this.f = 0
    }
    /** loss filter and delay compensation for frequency f */
    tune(f: number) {
      if (Math.abs(f - this.f) < this.f * 1e-5) return
      this.f = f
      const sr = scope.sampleRate, w0 = (2 * Math.PI * f) / sr
      const fh = Math.min(8 * f, 4000), wh = (2 * Math.PI * fh) / sr
      const G = 10 ** (-3 / (this.t60 * f)), Gh = 10 ** (-3 / (this.t60hi * f))
      this.a = solveA(Gh / G, wh)
      this.g = G
      // phase delays (samples) at the fundamental: one-pole and allpass
      const a = this.a, c = this.c
      const pdLp = -Math.atan2(a * Math.sin(w0), 1 + a * Math.cos(w0)) / w0
      const pdAp = c !== 0 ? 1 - (2 * Math.atan2(c * Math.sin(w0), 1 + c * Math.cos(w0))) / w0 : 0
      this.pd = pdLp + pdAp
    }
    step(f: number, input: number): number {
      const sr = scope.sampleRate
      const D = Math.max(2.5, Math.min(SIZE - 4, sr / f - this.pd))
      const pos = this.w - D
      const ip = Math.floor(pos), fr = pos - ip
      const b = this.buf
      const xm1 = b[(ip - 1) & MASK], x0 = b[ip & MASK], x1 = b[(ip + 1) & MASK], x2 = b[(ip + 2) & MASK]
      // 4-point Hermite (Catmull-Rom)
      const c1 = 0.5 * (x1 - xm1), c2 = xm1 - 2.5 * x0 + 2 * x1 - 0.5 * x2, c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1)
      const r = ((c3 * fr + c2) * fr + c1) * fr + x0
      // loss filter g(1+a)/(1+a z^-1)
      this.lp = this.g * (1 + this.a) * r - this.a * this.lp
      let y = this.lp
      if (this.c !== 0) { const z = this.c * y + this.ap1 - this.c * this.apy1; this.ap1 = y; this.apy1 = z; y = z }
      b[this.w & MASK] = y + input
      this.w++
      return y + input
    }
  }
  class PluckCore {
    f0: number; loops: Loop[]; ex: Float64Array; i: number; gain: number; body: { b0: number; a1: number; a2: number; g: number; x1: number; x2: number; y1: number; y2: number }[]
    dc: number; dcx: number; quiet: number
    constructor(note: PluckNote) {
      const sr = scope.sampleRate
      this.f0 = note.f0
      this.loops = note.loops.map((l) => new Loop(l, note.disp))
      this.ex = Float64Array.from(note.ex)
      this.i = 0
      this.gain = note.gain
      // body: RBJ band-passes (0 dB peak), added to the direct sound with their gains
      this.body = note.body.map(([f, q, db]) => {
        const w = (2 * Math.PI * f) / sr, al = Math.sin(w) / (2 * q), a0 = 1 + al
        return { b0: al / a0, a1: (-2 * Math.cos(w)) / a0, a2: (1 - al) / a0, g: 10 ** (db / 20) - 1, x1: 0, x2: 0, y1: 0, y2: 0 }
      })
      this.dc = 0; this.dcx = 0; this.quiet = 0
    }
    run(out: Float32Array, off: number, len: number, detune: Float32Array): boolean {
      const sr = scope.sampleRate
      const varying = detune.length > 1
      const fBlock = this.f0 * 2 ** (detune[0] / 1200)
      for (const l of this.loops) l.tune(fBlock * l.k)
      let peak = 0
      const dcK = 1 - Math.exp((-2 * Math.PI * 20) / sr)
      for (let j = 0; j < len; j++) {
        const f = varying ? this.f0 * 2 ** (detune[off + j] / 1200) : fBlock
        const e = this.i < this.ex.length ? this.ex[this.i] : 0
        this.i++
        let s = 0
        for (const l of this.loops) s += l.mix * l.step(f * l.k, e)
        let o = s
        for (const bq of this.body) {
          const y = bq.b0 * s - bq.b0 * bq.x2 - bq.a1 * bq.y1 - bq.a2 * bq.y2
          bq.x2 = bq.x1; bq.x1 = s; bq.y2 = bq.y1; bq.y1 = y
          o += bq.g * y
        }
        // DC blocker (20 Hz)
        this.dc += dcK * (o - this.dc)
        o = (o - this.dc) * this.gain
        out[off + j] = o
        const a = o < 0 ? -o : o
        if (a > peak) peak = a
      }
      if (this.i > this.ex.length && peak < 1e-6) this.quiet += len
      else this.quiet = 0
      return this.quiet < sr * 0.05
    }
  }
  if (scope.registerProcessor && scope.AudioWorkletProcessor) {
    class PluckProcessor extends scope.AudioWorkletProcessor {
      core: PluckCore; start: number; stop: number; done: boolean
      static get parameterDescriptors() { return [{ name: 'detune', defaultValue: 0, automationRate: 'a-rate' }] }
      constructor(opts: any) {
        super()
        const o = opts.processorOptions
        this.core = new PluckCore(o.note)
        this.start = Math.round(o.t0 * scope.sampleRate)
        this.stop = Math.round(o.stopAt * scope.sampleRate)
        this.done = false
      }
      process(_in: any, outputs: Float32Array[][], params: Record<string, Float32Array>) {
        const out = outputs[0][0]
        const now = (globalThis as any).currentFrame as number
        const len = out.length
        if (this.done || now >= this.stop) return false
        if (now + len <= this.start) return true
        const off = Math.max(0, this.start - now)
        if (!this.core.run(out, off, len - off, params.detune)) this.done = true
        return !this.done
      }
    }
    scope.registerProcessor('accord-pluck', PluckProcessor)
  }
  return { PluckCore }
}

export const PLUCK_WORKLET = `(${pluckModule.toString()})({ sampleRate, AudioWorkletProcessor, registerProcessor: (n, c) => registerProcessor(n, c) });`

registerSourceModel('pluck', {
  module: PLUCK_WORKLET,
  ring: (spec) => pluckNote(spec.v, spec.freq, spec.velocity, spec.sampleRate, 1).ring,
  build(ctx, spec: SourceModelSpec) {
    const note = pluckNote(spec.v, spec.freq, spec.velocity, spec.sampleRate, spec.seed)
    const node = new AudioWorkletNode(ctx, 'accord-pluck', {
      numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1],
      processorOptions: { note, t0: spec.t0, stopAt: spec.stopAt },
    })
    return { output: node, detune: [node.parameters.get('detune')!] }
  },
})
