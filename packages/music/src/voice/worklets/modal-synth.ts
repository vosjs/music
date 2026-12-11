// `modal`: struck bars, tines and bells as a bank of damped resonators (modal synthesis), one AudioWorklet
// processor per note. s("modal:marimba") (also vibraphone, xylophone, glockenspiel, kalimba, bell); ship sample
// set only (registered through the engine's source-model hook; see docs/synth-engine-notes.md, "Acoustic
// instruments", and docs/engine-extensions.md for the controls).
//
// Per note: every mode k is a two-pole resonator at ratio_k x f0 with its own T60 (a power law in the mode's
// absolute frequency, fitted per preset to VCSL CC0 recordings by scripts/acoustic-check.ts) and its own gain.
// All modes are driven by one mallet-contact pulse, t/tau^2 e^(-t/tau) (a critically damped contact; its
// spectrum 1/(1+(f/fc)^2) falls 12 dB/octave above fc), whose fc rises with velocity and `hardness`: soft hits
// are nearly the fundamental alone, loud hits bright for their first tens of ms (the upper modes die fast).
// Strike position weights the modes (|sin(pi m x)|); position, contact time and upper-mode gains are jittered
// per note from a seed, so no two notes are identical. The contact itself is heard as a short thump.
//
// Method after the literature cited in docs/research/synth-engines/acoustic-models-and-alternatives.md (sections
// 2 and 14): Chaigne/McAdams frequency-dependent bar damping, STK ModalBar-style strike-position weighting (STK
// is MIT-licensed; nothing was copied, the structure is textbook modal synthesis), Hertz-contact pulse widths.
// Our own code.

import { registerSourceModel, type SourceModelSpec } from '../engine.ts'

/** one mode: frequency ratio r (or a table rt of [f0 Hz, ratio] measured at several bars, interpolated in log
 *  f0: real bars are tuned for their lowest two or three modes only, and the rest drift with the bar's size),
 *  gain g (dB re the fundamental at the hit, at the preset's strike position, with the contact filter of a loud
 *  hit taken out) changing by gs dB per octave of f0 from gRef Hz (default: -hiCut above hiRef), and T60 =
 *  t * (f / fRef)^-p seconds at the mode's frequency f; below `lo` Hz the T60 falls as (f / lo)^loP (a
 *  marimba's lowest bars lose their tube resonance). */
export interface ModeSpec { r: number; g: number; t: number; fRef: number; p: number; lo?: number; loP?: number; rt?: [number, number][]; gs?: number; gRef?: number }
export interface ModalPreset {
  modes: ModeSpec[]
  /** default strike position 0..1 (mode weights are 1 there) */
  strike: number
  /** contact cutoff (Hz) at velocity 0 and at velocity 1, hardness 0.5; log-interpolated */
  fc: [number, number]
  /** upper modes without their own gs lose `hiCut` dB per octave of f0 above `hiRef` Hz */
  hiCut: number
  hiRef: number
  /** mallet thump: the contact pulse's derivative, mixed at this level (dB re the fundamental's amplitude) at
   *  velocity 0 and 1 */
  thump: [number, number]
  /** output gain (linear): level-matched to the sampled instrument (scripts/acoustic-check.ts models) */
  gain: number
  /** longest ring (s) before the gate closes when no clip / release is set */
  maxRing: number
}

type MO = Partial<Pick<ModeSpec, 'lo' | 'loP' | 'rt' | 'gs' | 'gRef'>>
const M = (r: number, g: number, t: number, fRef: number, p: number, o: MO = {}): ModeSpec => ({ r, g, t, fRef, p, ...o })

// Fitted to VCSL (CC0) recordings measured by `scripts/acoustic-check.ts ref`: per-partial ratio, T60 and level at
// 5-11 pitches at the loud layer (docs/synth-engine-notes.md, "Acoustic instruments").
export const MODAL_PRESETS: Record<string, ModalPreset> = {
  // VCSL marimba: f1 T60 8.6 s at 130 Hz falling as 1/f (0.6 s at C7), shorter below C3; 4.0x mode (3.67x at G5)
  // T60 3.6 s at 349 Hz, slope 1.3, rising from -8 to -1 dB re f1 (C3-C5) at the hit; 10.1x mode ~0.5 s, 12 dB
  // above f1 for the first 40 ms of a loud C3 hit (the hard "tock"), fading out of the upper bars; 19x mode
  marimba: {
    modes: [M(1, 0, 8.6, 130, 1.0, { lo: 130, loP: 1.5 }), M(4.01, -7, 3.9, 349, 1.3, { rt: [[87, 4.0], [524, 4.02], [783, 3.67], [988, 3.36]], gs: 6.5, gRef: 130 }),
      M(10.1, 17, 0.45, 1300, 0.5, { rt: [[87, 10.09], [247, 10.11], [349, 9.11]], gs: -12, gRef: 130 }), M(18.74, -4, 0.35, 2400, 0.5, { rt: [[87, 19.41], [130, 18.74]], gs: -12, gRef: 130 }),
      M(3.0, -36, 1.0, 1000, 1), M(11.08, -6, 0.78, 1440, 0.5, { gs: -12, gRef: 130 })],
    strike: 0.22, fc: [70, 6000], hiCut: 18, hiRef: 500, thump: [-18, -14], gain: 0.62, maxRing: 9,
  },
  // VCSL vibraphone (hard mallets, motor off): f1 T60 peaks ~17-21 s at 330-500 Hz, ~11 s at F3, 5-6 s at C6-E6;
  // 4.0x mode 3-4 s at 1-1.3 kHz, ~0.4 s at 4 kHz; third mode 10.96x at F3 falling to 7.3x at C6, 0.4-1 s, far
  // above f1 at the hit on the low bars
  vibraphone: {
    modes: [M(1, 0, 17, 450, 1.25, { lo: 400, loP: 2 }), M(4.0, -14, 3.5, 1200, 1.6, { rt: [[175, 4.0], [880, 4.0], [1046, 3.9], [1318, 3.69]], gs: 6, gRef: 392 }),
      M(10.96, 6, 0.45, 3000, 0.5, { rt: [[174, 10.96], [220, 10.71], [261, 10.41], [330, 9.9], [392, 9.53], [494, 8.82], [587, 8.48], [698, 8.17], [1046, 7.28]], gs: -32, gRef: 392 }),
      M(19, -24, 0.7, 4500, 0.5), M(5.2, -36, 3.4, 2000, 0.8)],
    strike: 0.25, fc: [120, 8000], hiCut: 12, hiRef: 600, thump: [-22, -18], gain: 0.5, maxRing: 14,
  },
  // VCSL xylophone (medium mallets): f1 T60 2.4 s at 500 Hz, slope 0.9; 3.0x (tube-tuned twelfth, 2.72x by C8)
  // ~1 s at 1.2 kHz; 6.94x mode at G4 (5.6x at C6), 11.4x and 12.8x modes, all strong at the hit: a bright attack
  xylophone: {
    modes: [M(1, 0, 2.4, 500, 0.9), M(3.0, -3, 1.02, 1185, 0.8, { rt: [[395, 3.0], [1056, 3.02], [1583, 2.79], [2113, 2.75], [4224, 2.72]] }),
      M(6.94, 15, 0.7, 3000, 0.4, { rt: [[395, 6.94], [527, 6.66], [790, 6.15], [1056, 5.62]], gs: -22, gRef: 395 }),
      M(11.36, 17, 0.41, 4500, 0.4, { rt: [[395, 11.36], [527, 10.51]], gs: -22, gRef: 395 }), M(12.84, -8, 0.4, 5000, 0.4, { gs: -22, gRef: 395 })],
    strike: 0.2, fc: [250, 9000], hiCut: 12, hiRef: 400, thump: [-20, -16], gain: 1.9, maxRing: 4,
  },
  // VCSL glockenspiel: f1 T60 ~11 s at G5, 8.2 s at C6 falling as 1/f; inharmonic modes 2.94x (2.69x by G7),
  // 5.54x (5.29x at C7), 7.6-8.9x, 9.3x, 13x of 0.3-1.8 s, at or above f1 at the hit: the bright, metallic onset
  glockenspiel: {
    modes: [M(1, 0, 8.2, 1054, 1.0), M(2.94, 2, 1.38, 3100, 1.6, { rt: [[788, 3.04], [1054, 2.94], [1579, 2.88], [2111, 2.78], [3164, 2.69]], gs: 4, gRef: 1054 }),
      M(5.54, 11, 0.38, 5840, 0.3, { rt: [[788, 5.69], [1054, 5.54], [1579, 5.41], [2111, 5.29]], gs: 3, gRef: 1054 }),
      M(8.94, -2, 1.4, 8000, 2.5, { rt: [[788, 8.94], [1054, 7.62], [1579, 6.19]], gs: 0, gRef: 1054 }), M(9.29, 2, 0.6, 9800, 0.5, { rt: [[788, 9.64], [1054, 9.29]], gs: 0, gRef: 1054 }),
      M(13.78, -18, 1.3, 10800, 1.4, { rt: [[788, 13.78], [1579, 12.98]], gs: 0, gRef: 1054 })],
    strike: 0.2, fc: [600, 14000], hiCut: 4, hiRef: 1500, thump: [-26, -22], gain: 1.6, maxRing: 10,
  },
  // kalimba tine (VCSL Kenyan kalimba as a guide: f1 T60 1-3 s, a weak 2x / 3x from the box, tine mode ~6.6x at
  // 0.3-0.45 s); the tine is plucked, so a softer contact
  kalimba: {
    modes: [M(1, 0, 2.4, 400, 0.6), M(2.0, -26, 1.0, 800, 0.6), M(3.0, -30, 0.6, 1200, 0.6), M(6.6, -18, 0.4, 2600, 0.5), M(1.5, -34, 0.9, 600, 0.6)],
    strike: 0.3, fc: [150, 5000], hiCut: 8, hiRef: 800, thump: [-24, -30], gain: 1, maxRing: 5,
  },
  // church-style bell: the note is the nominal (ratio 1); hum 0.25, prime 0.5, tierce 0.59 (minor third), quint
  // 0.75, nominal 1, deciem 1.25, undeciem 1.33, twelfth 1.5, upper octave 2.08, triple octave 4.1 (the textbook
  // strike-tone table, halved); near-degenerate pairs (+-0.2-0.4 %) beat; the hum rings longest
  bell: {
    modes: [M(0.25, -10, 12, 200, 0.4), M(0.5, -6, 9, 400, 0.5), M(0.5016, -9, 8, 400, 0.5), M(0.5915, -4, 6, 500, 0.5), M(0.75, -12, 5, 600, 0.6),
      M(1, 0, 4, 800, 0.6), M(1.0035, -4, 3.6, 800, 0.6), M(1.25, -10, 2.5, 1000, 0.6), M(1.333, -12, 2.2, 1000, 0.6), M(1.5, -8, 2, 1200, 0.7),
      M(2.083, -12, 1.2, 1700, 0.7), M(2.09, -16, 1.1, 1700, 0.7), M(2.7, -20, 0.8, 2200, 0.7), M(4.1, -22, 0.5, 3300, 0.7)],
    strike: 0.15, fc: [300, 9000], hiCut: 6, hiRef: 1000, thump: [-30, -26], gain: 1, maxRing: 12,
  },
}
export const MODAL_DEFAULT = 'marimba'

const num = (x: any, d: number) => { const y = Array.isArray(x) ? x[0] : x && typeof x === 'object' && Array.isArray(x.lane) ? x.lane[0] : x; const n = Number(y); return y === undefined || y === null || !Number.isFinite(n) ? d : n }
const T60K = 6.907755 // ln(1000)

/** per-note random numbers from a seed (mulberry32) */
function rnd(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }

export function modalPreset(v: Record<string, any>): ModalPreset {
  const name = typeof v.n === 'string' && MODAL_PRESETS[v.n] ? v.n : MODAL_DEFAULT
  return MODAL_PRESETS[name]
}

/** the decay of each mode (T60 s) and its frequency for this note, before per-note jitter */
/** a measured table [f0, y][] read at f0 (linear in log f0, clamped at the ends) */
function table(t: [number, number][], f0: number) {
  if (f0 <= t[0][0]) return t[0][1]
  for (let i = 1; i < t.length; i++) if (f0 <= t[i][0]) { const u = Math.log(f0 / t[i - 1][0]) / Math.log(t[i][0] / t[i - 1][0]); return t[i - 1][1] + u * (t[i][1] - t[i - 1][1]) }
  return t[t.length - 1][1]
}

export function modalModes(P: ModalPreset, f0: number, ring = 1, stiff = 0) {
  return P.modes.map((m, k) => {
    let r = m.rt ? table(m.rt, f0) : m.r
    if (k > 0 && stiff) r = r ** (1 + stiff * 0.15)
    const f = r * f0
    let t = m.t * (f / m.fRef) ** -m.p
    if (m.lo && f < m.lo) t *= (f / m.lo) ** (m.loP ?? 1)
    const g = k === 0 ? m.g : m.gs !== undefined ? m.g + m.gs * Math.log2(f0 / (m.gRef ?? P.hiRef)) : m.g - P.hiCut * Math.max(0, Math.log2(f0 / P.hiRef))
    return { f, t60: t * ring, g, k }
  })
}

/** everything the processor needs for one note (computed on the main thread; plain numbers, JSON-safe) */
export interface ModalNote { modes: { f: number; amp: number; R: number }[]; tau: number; thump: number; seed: number; ring: number }
export function modalNote(v: Record<string, any>, f0: number, velocity: number, sampleRate: number, seed: number): ModalNote {
  const P = modalPreset(v)
  const R = rnd(seed)
  const jit = (a: number) => (R() * 2 - 1) * a
  const hard = Math.max(0, Math.min(1, num(v.hardness, 0.5)))
  const ring = Math.max(0.02, num(v.ring, 1))
  const x = Math.max(0.01, Math.min(0.99, num(v.strike, P.strike) + jit(0.05)))
  const vel = Math.max(0, Math.min(1, velocity))
  // contact cutoff: velocity^0.7 log-interpolates fc[0]..fc[1]; hardness +-2 octaves around 0.5; +-0.45 octave jitter
  const fc = P.fc[0] * (P.fc[1] / P.fc[0]) ** (vel ** 0.7) * 2 ** ((hard - 0.5) * 4 + jit(0.45))
  // the contact pulse t/tau^2 e^(-t/tau) has |X(f)| = 1 / (1 + (f/fc)^2): it filters the modes itself; dividing by
  // its value at f0 keeps the fundamental's level independent of velocity (velocity is applied by the engine)
  const H0 = 1 / (1 + (f0 / fc) ** 2)
  const detune = 2 ** (jit(4) / 1200) // a struck bar is not retuned between hits, but where and how it is hit is never the same
  const modes = modalModes(P, f0 * detune, ring, num(v.stiff, 0))
  const w = (k: number, pos: number) => Math.abs(Math.sin(Math.PI * (k + 1) * pos))
  const out: ModalNote['modes'] = []
  for (const m of modes) {
    if (m.f >= sampleRate * 0.45) continue
    // strike position: the mode's shape at x re at the preset's position (sin(pi (k+1) x), a free bar's shape
    // only roughly; kept within -6..+6 dB)
    const pos = m.k ? Math.max(0.5, Math.min(2, w(m.k, x) / Math.max(0.05, w(m.k, P.strike)))) : 1
    const gDb = m.g + (m.k > 0 ? jit(3) : 0)
    const amp = (10 ** (gDb / 20) * pos) / H0
    if (amp * (1 / (1 + (m.f / fc) ** 2)) < 3e-4) continue
    out.push({ f: m.f * (1 + jit(0.0004)), amp, R: Math.exp(-T60K / (Math.max(0.005, m.t60) * sampleRate)) })
  }
  const ringS = Math.min(P.maxRing * ring, Math.max(0.05, ...modes.map((m) => m.t60)))
  const thumpDb = P.thump[0] + (P.thump[1] - P.thump[0]) * vel + jit(1.5)
  return { modes: out, tau: 1 / (2 * Math.PI * fc), thump: 10 ** (thumpDb / 20), seed, ring: ringS }
}

// -------------------------------------------------------------------------------------------------
// the processor (also runnable in Node for tests: modalModule({ sampleRate }).ModalCore)

export function modalModule(scope: { sampleRate: number; AudioWorkletProcessor?: any; registerProcessor?: (n: string, c: any) => void }) {
  class ModalCore {
    n: number; f: Float64Array; b: Float64Array; c1: Float64Array; c2: Float64Array; th: Float64Array; R: Float64Array; y1: Float64Array; y2: Float64Array
    i: number; tau: number; exLen: number; thump: number; seed: number; ratio: number; gain: number; quiet: number
    constructor(note: ModalNote, gain: number) {
      const sr = scope.sampleRate
      const ms = note.modes
      this.n = ms.length
      this.f = new Float64Array(ms.map((m) => m.f))
      this.R = new Float64Array(ms.map((m) => m.R))
      this.th = new Float64Array(ms.map((m) => (2 * Math.PI * m.f) / sr))
      // impulse-invariant two-pole: input gain sin(theta) * amp gives a unit-amplitude-per-amp decaying sine
      this.b = new Float64Array(ms.map((m, k) => Math.sin(this.th[k]) * m.amp))
      this.c1 = new Float64Array(ms.map((m, k) => 2 * m.R * Math.cos(this.th[k])))
      this.c2 = new Float64Array(ms.map((m) => -m.R * m.R))
      this.y1 = new Float64Array(this.n); this.y2 = new Float64Array(this.n)
      this.i = 0
      this.tau = note.tau * sr
      this.exLen = Math.ceil(this.tau * 24)
      this.thump = note.thump
      this.seed = note.seed >>> 0
      this.ratio = 1
      this.gain = gain
      this.quiet = 0
    }
    /** pitch ratio (from detune cents), applied by retuning every resonator */
    setRatio(r: number) {
      if (Math.abs(r - this.ratio) < 1e-7) return
      this.ratio = r
      for (let k = 0; k < this.n; k++) {
        const th = Math.min(Math.PI * 0.98, this.th[k] * r)
        this.c1[k] = 2 * this.R[k] * Math.cos(th)
      }
    }
    /** render `len` samples into out[off..]; returns false once silent */
    run(out: Float32Array, off: number, len: number): boolean {
      const n = this.n, b = this.b, c1 = this.c1, c2 = this.c2, y1 = this.y1, y2 = this.y2
      let peak = 0
      for (let j = 0; j < len; j++) {
        const i = this.i++
        // contact pulse t/tau^2 e^(-t/tau) (unit area) drives the modes; the thump, its derivative scaled to
        // peak `thump` ((1 - t/tau) e^(-t/tau), a biphasic blip around fc), with 30 % seeded noise, is heard directly
        let ex = 0, th = 0
        if (i < this.exLen) {
          const e = Math.exp(-i / this.tau)
          ex = (i / (this.tau * this.tau)) * e
          this.seed = (this.seed * 1664525 + 1013904223) >>> 0
          th = this.thump * (1 - i / this.tau) * e * (1 + 0.6 * ((this.seed / 4294967296) - 0.5))
        }
        let s = th
        for (let k = 0; k < n; k++) {
          const y = c1[k] * y1[k] + c2[k] * y2[k] + b[k] * ex
          y2[k] = y1[k]; y1[k] = y
          s += y
        }
        const o = s * this.gain
        out[off + j] = o
        const a = o < 0 ? -o : o
        if (a > peak) peak = a
      }
      if (this.i > this.exLen && peak < 1e-6) this.quiet += len
      else this.quiet = 0
      return this.quiet < scope.sampleRate * 0.05
    }
  }
  if (scope.registerProcessor && scope.AudioWorkletProcessor) {
    class ModalProcessor extends scope.AudioWorkletProcessor {
      core: ModalCore; start: number; stop: number; done: boolean
      static get parameterDescriptors() { return [{ name: 'detune', defaultValue: 0, automationRate: 'k-rate' }] }
      constructor(opts: any) {
        super()
        const o = opts.processorOptions
        this.core = new ModalCore(o.note, o.gain)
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
        this.core.setRatio(2 ** (params.detune[0] / 1200))
        if (!this.core.run(out, off, len - off)) this.done = true
        return !this.done
      }
    }
    scope.registerProcessor('accord-modal', ModalProcessor)
  }
  return { ModalCore }
}

export const MODAL_WORKLET = `(${modalModule.toString()})({ sampleRate, AudioWorkletProcessor, registerProcessor: (n, c) => registerProcessor(n, c) });`

registerSourceModel('modal', {
  module: MODAL_WORKLET,
  ring: (spec) => modalNote(spec.v, spec.freq, spec.velocity, spec.sampleRate, 1).ring,
  build(ctx, spec: SourceModelSpec) {
    const note = modalNote(spec.v, spec.freq, spec.velocity, spec.sampleRate, spec.seed)
    const node = new AudioWorkletNode(ctx, 'accord-modal', {
      numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1],
      processorOptions: { note, gain: modalPreset(spec.v).gain, t0: spec.t0, stopAt: spec.stopAt },
    })
    return { output: node, detune: [node.parameters.get('detune')!] }
  },
})
