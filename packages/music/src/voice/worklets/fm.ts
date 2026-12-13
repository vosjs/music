// vos-fm: a two-operator FM voice as an AudioWorklet (this engine's own MIT code, from the textbook FM equations:
// Chowning 1973; operator feedback as in the DX7 literature, the modulator's last two outputs averaged into its own
// phase). Carrier sine at the note pitch, phase-modulated by a sine modulator at `fmh` x the pitch with index `fmi`
// (the same index the native FM path uses) and self-feedback `fmfb` 0..1 (pi radians at 1: towards a saw).
// Runs at `fmos` x the sample rate (default 4) and decimates through a linear-phase Kaiser FIR, so high indices and
// feedback alias far less than Chrome's per-sample FM (measured in
// test/dub.render.test.ts). Index and feedback are a-rate params: the engine writes lanes, the FM envelope and the LFO
// onto them.

import { registerOscModel, type OscModelSpec } from '../engine.ts'

declare const sampleRate: number
declare const currentTime: number
declare function registerProcessor(name: string, ctor: any): void
declare class AudioWorkletProcessor { constructor(options?: any) }

/** The processor module. Self-contained, so its source text is the worklet module. */
export function vosFmModule() {
  const I0 = (x: number) => { let s = 1, t = 1; for (let k = 1; k < 80; k++) { t *= (x / (2 * k)) ** 2; s += t; if (t < 1e-15 * s) break } return s }
  /** decimation FIR for factor os: 32 os + 1 taps, cutoff 0.45 of the base rate, Kaiser beta 8.6 (about -86 dB) */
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
  class VosFm extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [
        { name: 'frequency', defaultValue: 440, automationRate: 'a-rate' },
        { name: 'detune', defaultValue: 0, automationRate: 'a-rate' },
        { name: 'index', defaultValue: 0, automationRate: 'a-rate' },
        { name: 'feedback', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'a-rate' },
      ]
    }
    os: number; h: Float64Array | null; buf: Float64Array; w: number; t0: number; end: number; ratio: number
    pc = 0; pm = 0; m1 = 0; m2 = 0
    constructor(o: any) {
      super()
      const p = o.processorOptions || {}
      this.os = Math.max(1, Math.min(8, Math.round(p.os ?? 4)))
      this.h = this.os > 1 ? fir(this.os) : null
      this.buf = new Float64Array(this.h ? this.h.length : 1)
      this.w = 0
      this.t0 = p.t0; this.end = p.end; this.ratio = p.ratio ?? 1
    }
    process(_in: Float32Array[][], outputs: Float32Array[][], P: Record<string, Float32Array>) {
      const out = outputs[0][0], n = out.length, os = this.os, h = this.h, buf = this.buf, L = buf.length
      if (currentTime > this.end) return false
      const at = (a: Float32Array, i: number) => (a.length > 1 ? a[i] : a[0])
      const TAU = 2 * Math.PI
      for (let i = 0; i < n; i++) {
        const t = currentTime + i / sampleRate
        if (t < this.t0) { out[i] = 0; continue }
        const f = at(P.frequency, i) * Math.pow(2, at(P.detune, i) / 1200)
        const inc = f / (sampleRate * os), I = at(P.index, i), fb = Math.max(0, Math.min(1, at(P.feedback, i))) * Math.PI
        for (let k = 0; k < os; k++) {
          // modulator -cos (with feedback): the carrier phase gets I (1 - cos), exactly what the native path's
          // frequency modulation (deviation I fm sin) integrates to, so both paths give the same spectrum
          const m = -Math.cos(TAU * this.pm + fb * 0.5 * (this.m1 + this.m2))
          this.m2 = this.m1; this.m1 = m
          const y = Math.sin(TAU * this.pc + I * (1 + m))
          this.pc += inc; this.pc -= Math.floor(this.pc)
          this.pm += inc * this.ratio; this.pm -= Math.floor(this.pm)
          buf[this.w] = y
          this.w = (this.w + 1) % L
        }
        if (!h) { out[i] = buf[0]; continue }
        // newest sample at w - 1; convolve
        let acc = 0
        for (let j = 0, r = this.w - 1; j < L; j++, r--) { if (r < 0) r += L; acc += h[j] * buf[r] }
        out[i] = acc
      }
      return true
    }
  }
  registerProcessor('vos-fm', VosFm)
}

export const FM_MODULE = `var __name = (f) => f;\n(${vosFmModule.toString()})();\n`

const has = (v: Record<string, any>, k: string) => v[k] !== undefined && v[k] !== null
/** the FM worklet plays a sine voice that sets `fmfb` or `fmos` */
export const wantsFm = (v: Record<string, any>, s: string) => (s === 'sine' || s === 'sin') && (has(v, 'fmfb') || has(v, 'fmos'))

registerOscModel({
  module: FM_MODULE,
  wants: wantsFm,
  build(ctx: BaseAudioContext, spec: OscModelSpec) {
    const { v } = spec
    const os = has(v, 'fmos') ? Math.max(1, Math.min(8, Math.round(Number(v.fmos)))) : 4
    // the FIR delays the output by 16 base samples: start that much early
    const lat = os > 1 ? (32 * os) / 2 / os : 0
    const node = new AudioWorkletNode(ctx, 'vos-fm', {
      numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1],
      processorOptions: { os, t0: spec.t0 - lat / ctx.sampleRate, end: spec.stopAt + 0.01, ratio: Number(v.fmh ?? 1) },
    })
    const P = (n: string) => node.parameters.get(n)!
    P('frequency').value = spec.freq
    return { output: node, frequency: [], detune: [P('detune')], fm: { index: P('index'), feedback: P('feedback') } }
  },
})
