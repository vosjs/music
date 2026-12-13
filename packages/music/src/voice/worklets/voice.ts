// vos-voice: a glottal-pulse voice source as an AudioWorklet (this engine's own MIT code, from the textbook source-filter
// model of speech: Rosenberg 1971 glottal flow pulse, its derivative as the excitation (lip radiation folded in), the
// LF model's return phase approximated by a one-pole low-pass (spectral tilt), flow-modulated aspiration noise,
// period-to-period jitter and shimmer). `s("voice")` plays it; the engine's formant morph (`formant`, `formantseq`,
// or `syllable`) then shapes vowels.
//
// Per sample (run at 2x and decimated through a Kaiser FIR, with a polyBLEP on the closure step):
//   phase advances by f (1 + jitter draw) per period; flow g = 0.5 (1 - cos(pi p / Tp)) opening, cos(pi (p - Tp) / 2 Tn)
//   closing, 0 closed; Tp = 2/3 OQ, Tn = 1/3 OQ of the period; output = dg/dp normalised to -1 at the closure, x
//   shimmer draw, through the tilt low-pass, plus aspiration noise x (0.25 + 0.75 g) x breath.
// A consonant (`vcons`) is a band-passed noise burst on a second output, which the engine adds after the formant
// stage (so a "t" or "s" keeps its high band); voicing starts after the consonant's voice-onset time.

import { curveOn, valueFn, type Lfo } from '../dub.ts'
import { registerOscModel, type OscModelSpec } from '../engine.ts'
import { first, isLane } from '../fx.ts'

declare const sampleRate: number
declare const currentTime: number
declare function registerProcessor(name: string, ctor: any): void
declare class AudioWorkletProcessor { constructor(options?: any) }

export function vosVoiceModule() {
  const I0 = (x: number) => { let s = 1, t = 1; for (let k = 1; k < 80; k++) { t *= (x / (2 * k)) ** 2; s += t; if (t < 1e-15 * s) break } return s }
  const fir = (os: number) => {
    const N = 32 * os + 1, mid = (N - 1) / 2, fc = 0.45 / os, beta = 8.6
    const h = new Float64Array(N)
    let sum = 0
    for (let i = 0; i < N; i++) {
      const n = i - mid
      const s = n === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * n) / (Math.PI * n)
      h[i] = s * I0(beta * Math.sqrt(Math.max(0, 1 - (n / mid) ** 2))) / I0(beta)
      sum += h[i]
    }
    for (let i = 0; i < N; i++) h[i] /= sum
    return h
  }
  class VosVoice extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [
        { name: 'frequency', defaultValue: 220, automationRate: 'a-rate' },
        { name: 'detune', defaultValue: 0, automationRate: 'a-rate' },
        { name: 'contour', defaultValue: 0, automationRate: 'a-rate' },
        { name: 'oq', defaultValue: 0.6, automationRate: 'a-rate' },
        { name: 'tilt', defaultValue: 0.3, automationRate: 'a-rate' },
        { name: 'breath', defaultValue: 0.12, automationRate: 'a-rate' },
        { name: 'jitter', defaultValue: 0.3, automationRate: 'k-rate' },
        { name: 'shimmer', defaultValue: 0.3, automationRate: 'k-rate' },
      ]
    }
    os: number; h: Float64Array; buf: Float64Array; w = 0; t0: number; end: number; von: number
    ph = 0; jit = 1; shim = 1; lp = 0; seed: number; cons: any; cz1 = 0; cz2 = 0; cb: any
    constructor(o: any) {
      super()
      const p = o.processorOptions || {}
      this.os = 2
      this.h = fir(this.os)
      this.buf = new Float64Array(this.h.length)
      this.t0 = p.t0; this.end = p.end; this.von = p.t0 + (p.vot || 0)
      this.ph = p.phase || 0
      this.seed = (p.seed >>> 0) || 1
      this.cons = p.cons || null
      if (this.cons) {
        // RBJ band-pass (constant 0 dB peak) for the burst, at the base rate; noise normalised to its band
        const w0 = 2 * Math.PI * Math.min(this.cons.f, sampleRate * 0.45) / sampleRate, al = Math.sin(w0) / (2 * this.cons.q), a0 = 1 + al
        this.cb = { b0: al / a0, b2: -al / a0, a1: -2 * Math.cos(w0) / a0, a2: (1 - al) / a0, k: 1 / Math.sqrt(Math.max(1e-4, (2 * this.cons.f / this.cons.q) / sampleRate)) }
      }
    }
    rnd() { let t = (this.seed = (this.seed + 0x6d2b79f5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
    gauss() { return Math.sqrt(-2 * Math.log(Math.max(1e-12, this.rnd()))) * Math.cos(2 * Math.PI * this.rnd()) }
    process(_in: Float32Array[][], outputs: Float32Array[][], P: Record<string, Float32Array>) {
      const out = outputs[0][0], cout = outputs[1] ? outputs[1][0] : null, n = out.length, os = this.os, h = this.h, buf = this.buf, L = buf.length
      if (currentTime > this.end) return false
      const at = (a: Float32Array, i: number) => (a.length > 1 ? a[i] : a[0])
      const jitter = Math.max(0, P.jitter[0]), shimmer = Math.max(0, P.shimmer[0])
      const srO = sampleRate * os
      for (let i = 0; i < n; i++) {
        const t = currentTime + i / sampleRate
        if (cout) {
          // consonant burst: 1 ms rise, held for half its length, then a linear fall to 0 at its end
          const c = this.cons, x = t - this.t0
          let y = 0
          if (x >= 0 && x < c.len) {
            const e = Math.min(1, x / 0.001) * (x < c.len * 0.5 ? 1 : 1 - (x - c.len * 0.5) / (c.len * 0.5))
            const nz = (this.rnd() * 2 - 1) * this.cb.k
            const B = this.cb, v = B.b0 * nz + this.cz1
            this.cz1 = -B.a1 * v + this.cz2
            this.cz2 = B.b2 * nz - B.a2 * v
            y = v * e * c.level
          }
          cout[i] = y
        }
        if (t < this.t0) { out[i] = 0; continue }
        const f = at(P.frequency, i) * Math.pow(2, (at(P.detune, i) + at(P.contour, i)) / 1200)
        const oq = Math.min(0.95, Math.max(0.2, at(P.oq, i))), tp = oq * 2 / 3, tn = oq / 3
        const tilt = Math.min(1, Math.max(0, at(P.tilt, i)))
        const fc = 16000 * Math.pow(250 / 16000, tilt), a = 1 - Math.exp(-2 * Math.PI * fc / srO)
        // keep the fundamental's level: undo the one-pole's loss at f
        const comp = Math.sqrt(1 + (f / fc) ** 2)
        const breath = Math.min(1, Math.max(0, at(P.breath, i)))
        const voiced = t < this.von ? 0 : Math.min(1, (t - this.von) / 0.005)
        for (let k = 0; k < os; k++) {
          const inc = (f * this.jit) / srO
          let p = this.ph
          let g: number, d: number
          if (p < tp) { g = 0.5 * (1 - Math.cos(Math.PI * p / tp)); d = (tn / tp) * Math.sin(Math.PI * p / tp) }
          else if (p < tp + tn) { g = Math.cos(Math.PI * (p - tp) / (2 * tn)); d = -Math.sin(Math.PI * (p - tp) / (2 * tn)) }
          else { g = 0; d = 0 }
          // polyBLEP on the +1 step at the closure (phase tp + tn)
          let u = p - (tp + tn)
          if (u < -0.5) u += 1; else if (u >= 0.5) u -= 1
          if (u >= 0 && u < inc) { const x = u / inc; d += 0.5 * (2 * x - x * x - 1) }
          else if (u < 0 && u > -inc) { const x = u / inc; d += 0.5 * (x * x + 2 * x + 1) }
          let y = d * this.shim * voiced
          // aspiration: flow-modulated while voiced, steady before the voicing ('h', the aspiration of p / t / k)
          y += breath * (this.rnd() * 2 - 1) * (voiced > 0 ? 0.25 + 0.75 * g : 0.6) * 0.9
          this.lp += a * (y - this.lp)
          buf[this.w] = this.lp * comp * (1 - 0.4 * breath)
          this.w = (this.w + 1) % L
          p += inc
          if (p >= 1) {
            p -= Math.floor(p)
            // a new period: fresh jitter (frequency, SD 1 % at jitter 1) and shimmer (amplitude, SD 10 % at 1)
            this.jit = Math.max(0.9, Math.min(1.1, 1 + 0.01 * jitter * this.gauss()))
            this.shim = Math.max(0.5, Math.min(1.5, 1 + 0.1 * shimmer * this.gauss()))
          }
          this.ph = p
        }
        let acc = 0
        for (let j = 0, r = this.w - 1; j < L; j++, r--) { if (r < 0) r += L; acc += h[j] * buf[r] }
        out[i] = acc
      }
      return true
    }
  }
  registerProcessor('vos-voice', VosVoice)
}

export const VOICE_MODULE = `var __name = (f) => f;\n(${vosVoiceModule.toString()})();\n`

const has = (v: Record<string, any>, k: string) => v[k] !== undefined && v[k] !== null
const num = (x: any, d: number) => (x === undefined || x === null || !Number.isFinite(first(x)) ? d : first(x))

/** consonants: band-pass centre Hz, Q, burst length s, voice-onset time s (voicing starts after it); 'h' is breath
 *  through the formants instead (it rides on the main output) */
export const CONSONANTS: Record<string, { f: number; q: number; len: number; vot: number }> = {
  p: { f: 900, q: 1, len: 0.012, vot: 0.02 }, b: { f: 600, q: 1, len: 0.008, vot: 0 },
  t: { f: 4000, q: 1.2, len: 0.015, vot: 0.03 }, d: { f: 3000, q: 1.2, len: 0.01, vot: 0 },
  k: { f: 2200, q: 2, len: 0.02, vot: 0.035 }, g: { f: 1800, q: 2, len: 0.015, vot: 0 },
  s: { f: 6500, q: 2.5, len: 0.09, vot: 0.09 }, sh: { f: 3200, q: 2, len: 0.1, vot: 0.1 }, f: { f: 5000, q: 0.7, len: 0.07, vot: 0.07 },
  ch: { f: 3500, q: 1.5, len: 0.06, vot: 0.06 }, h: { f: 0, q: 1, len: 0.06, vot: 0.06 },
}
/** voice defaults */
export const VOICE = { oq: 0.6, tilt: 0.3, breath: 0.12, jitter: 0.3, shimmer: 0.3, vib: 30, vibrate: 5.5, vibdelay: 0.25, vibrise: 0.3, scoop: 0.3, scooptime: 0.05, fall: 0, falltime: 0.15 }

/** cheap smooth noise in [-1, 1] (cosine-interpolated hashed knots), seeded */
function vnoise(seed: number, x: number) {
  const k = (i: number) => { let t = (seed + Math.imul(i + 1, 0x6d2b79f5)) >>> 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1 }
  const j = Math.floor(x), f = (1 - Math.cos(Math.PI * (x - j))) / 2
  return k(j) * (1 - f) + k(j + 1) * f
}

registerOscModel({
  module: VOICE_MODULE,
  wants: (_v, s) => s === 'voice',
  build(ctx: BaseAudioContext, spec: OscModelSpec) {
    const { v, t0, stopAt } = spec
    const hold = spec.hold ?? stopAt - t0
    const lfo: Lfo | null | undefined = spec.lfo
    const cname = has(v, 'vcons') ? String(v.vcons).toLowerCase() : ''
    const C = CONSONANTS[cname]
    const len = C ? num(v.vconslen, C.len) : 0
    const vot = C ? num(v.vvot, C.vot) : 0
    const level = num(v.gain, 0.8) * num(v.velocity, 1) * 0.3 * 10 ** (num(v.vconsdb, 0) / 20)
    const cons = C && C.f > 0 ? { f: C.f, q: C.q, len, level: level * 0.5 } : null
    const node = new AudioWorkletNode(ctx, 'vos-voice', {
      numberOfInputs: 0, numberOfOutputs: cons ? 2 : 1, outputChannelCount: cons ? [1, 1] : [1],
      // the decimation FIR delays by 16 base samples: start that much early
      processorOptions: { t0: t0 - 16 / ctx.sampleRate, end: stopAt + 0.01, vot, phase: spec.phase ?? 0, seed: spec.seed, cons },
    })
    const P = (n: string) => node.parameters.get(n)!
    P('frequency').value = spec.freq
    P('jitter').value = Math.max(0, num(v.vjitter, VOICE.jitter))
    P('shimmer').value = Math.max(0, num(v.vshimmer, VOICE.shimmer))
    // open quotient, tilt and breath: number, lane, plus the per-note LFO (lfooq, lfotilt, lfobreath); 'h' adds a
    // breath burst before the voicing
    const hBurst = cname === 'h' ? len : 0
    for (const [k, prm, lk, d] of [['voq', 'oq', 'lfooq', VOICE.oq], ['vtilt', 'tilt', 'lfotilt', VOICE.tilt], ['vbreath', 'breath', 'lfobreath', VOICE.breath]] as const) {
      const base = valueFn(v[k], d), depth = lfo && has(v, lk) ? num(v[lk], 0) : 0
      const moving = isLane(v[k]) || depth !== 0 || (prm === 'breath' && hBurst > 0)
      if (!moving) P(prm).value = base(0)
      else curveOn(P(prm), t0, stopAt - t0, (x) => (prm === 'breath' && x < hBurst ? 1 : base(x) + (depth ? depth * lfo!.at(x) : 0)))
    }
    // the model's own pitch contour (cents): scoop up into the note, fall off at its end, natural vibrato (delayed,
    // faded in, rate and depth wandering a little), slow wander from the jitter amount
    const scoop = num(v.vscoop, VOICE.scoop), sct = Math.max(0.005, num(v.vscooptime, VOICE.scooptime))
    const fall = num(v.vfall, VOICE.fall), ft = Math.max(0.01, num(v.vfalltime, VOICE.falltime))
    const vib = num(v.vvib, VOICE.vib), vr = num(v.vvibrate, VOICE.vibrate), vd = num(v.vvibdelay, VOICE.vibdelay), vrise = Math.max(0.001, num(v.vvibrise, VOICE.vibrise))
    const jit = Math.max(0, num(v.vjitter, VOICE.jitter)), seed = spec.seed >>> 0
    let vph = 0, lastX = 0
    const contour = (x: number) => {
      let c = 0
      if (scoop) c -= scoop * 100 * Math.exp((-3 * Math.max(0, x - vot)) / sct)
      if (fall && x > hold - ft) c -= fall * 100 * Math.min(1, (x - (hold - ft)) / ft) ** 2 * (x > hold ? 1 + (x - hold) / ft : 1)
      if (vib && x > vd) {
        const rate = vr * (1 + 0.08 * vnoise(seed ^ 0x51, x * 1.3))
        vph += rate * (x - lastX)
        const depth = vib * Math.min(1, (x - vd) / vrise) * (1 + 0.2 * vnoise(seed ^ 0xa7, x * 0.9))
        c += depth * Math.sin(2 * Math.PI * vph)
      }
      lastX = x
      if (jit) c += jit * 4 * vnoise(seed ^ 0x3c, x * 3)
      return c
    }
    if (scoop || fall || vib || jit) curveOn(P('contour'), t0, stopAt - t0, contour)
    return { output: node, frequency: [P('frequency')], detune: [P('detune')], bypass: cons ? { node, output: 1 } : undefined }
  },
})
