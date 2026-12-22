// vos-wt: a minimal wavetable oscillator as an AudioWorklet (this engine's own MIT code; the textbook technique:
// single-cycle frames stored as harmonic spectra, rendered per octave into band-limited "mipmap" tables by inverse FFT,
// read with cubic interpolation, adjacent frames crossfaded by the position). `s("wt")` plays it.
//
// Frames come from a small spec (so each note sends a few numbers, not tables): `wtsrc` "fm" (a sine carrier phase-
// modulated by a sine at `wtratio` x, the index rising from 0 to `wtindex` across the frames), "saw2sq" (saw -> square ->
// a saw shaped by moving formants aw -> ah -> ee), "basic" (sine -> triangle -> saw -> square), or frames given in code:
// `wtframes` (a list of frames, each a list of harmonic amplitudes) or `wtwaves` (a list of single cycles, any length).
// The worklet builds and caches the tables (per spec, per frame, per octave) in its global scope, once per render.
// Every frame is normalised to the rms of a full-band saw (amplitude 1), so position changes the timbre, not the level.

import { curveOn, valueFn, type Lfo } from '../dub.ts'
import { registerOscModel, type OscModelSpec } from '../engine.ts'
import { first, isLane } from '../fx.ts'
import { envAt, subEnvelope } from '../params.ts'

declare const sampleRate: number
declare const currentTime: number
declare function registerProcessor(name: string, ctor: any): void
declare class AudioWorkletProcessor { constructor(options?: any) }

export function vosWtModule() {
  const T = 2048, HMAX = 512, LEVELS = 10
  // in-place iterative radix-2 complex FFT (sign -1 forward, +1 inverse; no scaling)
  const fft = (re: Float64Array, im: Float64Array, sign: number) => {
    const n = re.length
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1
      for (; j & bit; bit >>= 1) j ^= bit
      j ^= bit
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (sign * 2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang)
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = a + len / 2
          const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t
        }
      }
    }
  }
  /** a frame as complex harmonics 1..HMAX ([re, im] of the DFT bins, scaled so x = sum re cos + ... ) from one cycle */
  const fromCycle = (x: ArrayLike<number>) => {
    // resample the cycle to 4096 points (linear), then DFT
    const N = 4096, re = new Float64Array(N), im = new Float64Array(N)
    for (let i = 0; i < N; i++) { const p = (i / N) * x.length, j = Math.floor(p), f = p - j; re[i] = x[j % x.length] * (1 - f) + x[(j + 1) % x.length] * f }
    fft(re, im, -1)
    const H = { re: new Float64Array(HMAX + 1), im: new Float64Array(HMAX + 1) }
    for (let h = 1; h <= HMAX; h++) { H.re[h] = re[h] / N; H.im[h] = im[h] / N }
    return H
  }
  /** a frame from sine-phase harmonic amplitudes a[0] = fundamental */
  const fromAmps = (a: ArrayLike<number>) => {
    const H = { re: new Float64Array(HMAX + 1), im: new Float64Array(HMAX + 1) }
    // x = sum a_h sin(h theta): bin X[h] = -i a_h / 2
    for (let h = 1; h <= Math.min(HMAX, a.length); h++) H.im[h] = -Number(a[h - 1]) / 2
    return H
  }
  const sawAmps = (k: number) => (2 / Math.PI) * (k % 2 ? 1 : -1) / k
  const sqAmps = (k: number) => (k % 2 ? 4 / (Math.PI * k) : 0)
  const triAmps = (k: number) => (k % 2 ? (8 / (Math.PI * Math.PI * k * k)) * (((k - 1) / 2) % 2 ? -1 : 1) : 0)
  const FORM: Record<string, number[]> = { aw: [570, 840, 2410], ah: [730, 1090, 2440], ee: [270, 2290, 3010] }
  const formGain = (f: number, F: number[]) => {
    // three 2-pole resonances (bandwidths 80 / 100 / 150 Hz, levels 0 / -4 / -10 dB) plus a small floor
    const bw = [80, 100, 150], lv = [1, 0.63, 0.32]
    let g = 0.03
    for (let i = 0; i < 3; i++) { const d = (f - F[i]) / (bw[i] / 2); g += lv[i] / Math.sqrt(1 + d * d) }
    return g
  }
  const lerpF = (A: number[], B: number[], t: number) => A.map((a, i) => Math.exp(Math.log(a) * (1 - t) + Math.log(B[i]) * t))
  /** the frames of a spec, as complex harmonic arrays */
  const buildFrames = (spec: any) => {
    const out: { re: Float64Array; im: Float64Array }[] = []
    const n = Math.max(2, Math.min(256, Math.round(spec.n || 32)))
    if (spec.kind === 'harm') for (const f of spec.frames) out.push(fromAmps(f))
    else if (spec.kind === 'wave') for (const f of spec.frames) out.push(fromCycle(f))
    else if (spec.kind === 'fm') {
      const r = Math.max(1, Math.round(spec.ratio || 1)), I = spec.index ?? 6
      const cyc = new Float64Array(4096)
      for (let j = 0; j < n; j++) {
        const k = (I * j) / (n - 1)
        for (let i = 0; i < 4096; i++) { const th = (2 * Math.PI * i) / 4096; cyc[i] = Math.sin(th + k * Math.sin(r * th)) }
        out.push(fromCycle(cyc))
      }
    } else if (spec.kind === 'basic') {
      const shapes = [(h: number) => (h === 1 ? 1 : 0), triAmps, sawAmps, sqAmps]
      for (let j = 0; j < n; j++) {
        const x = (j / (n - 1)) * 3, i = Math.min(2, Math.floor(x)), t = x - i
        const a = new Float64Array(HMAX)
        for (let h = 1; h <= HMAX; h++) a[h - 1] = shapes[i](h) * (1 - t) + shapes[i + 1](h) * t
        out.push(fromAmps(a))
      }
    } else {
      // saw2sq: saw -> square over the first third, then square -> a saw through formants moving aw -> ah -> ee
      // (formants placed for a C2 fundamental, 65.4 Hz: like any wavetable, they move with the pitch)
      for (let j = 0; j < n; j++) {
        const x = j / (n - 1), a = new Float64Array(HMAX)
        if (x <= 1 / 3) { const t = x * 3; for (let h = 1; h <= HMAX; h++) a[h - 1] = sawAmps(h) * (1 - t) + sqAmps(h) * t }
        else {
          const y = (x - 1 / 3) * 1.5, F = y < 0.5 ? lerpF(FORM.aw, FORM.ah, y * 2) : lerpF(FORM.ah, FORM.ee, y * 2 - 1)
          const mix = Math.min(1, y * 4)
          for (let h = 1; h <= HMAX; h++) a[h - 1] = sqAmps(h) * (1 - mix) + sawAmps(h) * formGain(h * 65.4, F) * mix
        }
        out.push(fromAmps(a))
      }
    }
    // normalise every frame to the rms of a unit saw (sum of |X|^2 x 2 = mean square)
    const target = 1 / 3
    for (const H of out) {
      let ms = 0
      for (let h = 1; h <= HMAX; h++) ms += 2 * (H.re[h] ** 2 + H.im[h] ** 2)
      const g = ms > 0 ? Math.sqrt(target / ms) : 0
      for (let h = 1; h <= HMAX; h++) { H.re[h] *= g; H.im[h] *= g }
    }
    return out
  }
  const G = globalThis as any
  const cache: Map<string, any> = (G.__vosWt ??= new Map())
  /** one frame's table at one octave level (harmonics 1..HMAX >> level), T + 3 points (wrap padding for the cubic) */
  const table = (W: any, j: number, lv: number): Float32Array => {
    const key = j * LEVELS + lv
    let t = W.tables.get(key)
    if (t) return t
    const H = W.frames[j], hm = HMAX >> lv
    const re = new Float64Array(T), im = new Float64Array(T)
    for (let h = 1; h <= hm; h++) { re[h] = H.re[h]; im[h] = H.im[h]; re[T - h] = H.re[h]; im[T - h] = -H.im[h] }
    fft(re, im, 1)
    t = new Float32Array(T + 3)
    for (let i = 0; i < T; i++) t[i + 1] = re[i]
    t[0] = re[T - 1]; t[T + 1] = re[0]; t[T + 2] = re[1]
    W.tables.set(key, t)
    return t
  }
  const cubic = (t: Float32Array, p: number) => {
    const x = p * T, i = Math.floor(x), f = x - i
    const y0 = t[i], y1 = t[i + 1], y2 = t[i + 2], y3 = t[i + 3]
    return y1 + 0.5 * f * (y2 - y0 + f * (2 * y0 - 5 * y1 + 4 * y2 - y3 + f * (3 * (y1 - y2) + y3 - y0)))
  }
  class VosWt extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [
        { name: 'frequency', defaultValue: 220, automationRate: 'a-rate' },
        { name: 'detune', defaultValue: 0, automationRate: 'a-rate' },
        { name: 'pos', defaultValue: 0, automationRate: 'a-rate' },
      ]
    }
    W: any; t0: number; end: number; ph: number
    constructor(o: any) {
      super()
      const p = o.processorOptions || {}
      let W = cache.get(p.key)
      if (!W) { W = { frames: buildFrames(p.spec), tables: new Map() }; cache.set(p.key, W) }
      this.W = W
      this.t0 = p.t0; this.end = p.end; this.ph = p.phase || 0
    }
    process(_in: Float32Array[][], outputs: Float32Array[][], P: Record<string, Float32Array>) {
      const out = outputs[0][0], n = out.length, W = this.W, nf = W.frames.length
      if (currentTime > this.end) return false
      const at = (a: Float32Array, i: number) => (a.length > 1 ? a[i] : a[0])
      for (let i = 0; i < n; i++) {
        const t = currentTime + i / sampleRate
        if (t < this.t0) { out[i] = 0; continue }
        const f = Math.abs(at(P.frequency, i) * Math.pow(2, at(P.detune, i) / 1200))
        // the octave level whose top harmonic stays below Nyquist
        const hAllowed = (0.5 * sampleRate) / Math.max(1, f)
        const lv = Math.max(0, Math.min(LEVELS - 1, Math.ceil(Math.log2(HMAX / Math.max(1, hAllowed)))))
        const x = Math.min(1, Math.max(0, at(P.pos, i))) * (nf - 1), j = Math.min(nf - 2, Math.floor(x)), fr = x - j
        let y = cubic(table(W, j, lv), this.ph)
        if (fr > 0) y += fr * (cubic(table(W, j + 1, lv), this.ph) - y)
        out[i] = y
        this.ph += f / sampleRate
        this.ph -= Math.floor(this.ph)
      }
      return true
    }
  }
  registerProcessor('vos-wt', VosWt)
}

export const WT_MODULE = `var __name = (f) => f;\n(${vosWtModule.toString()})();\n`

const has = (v: Record<string, any>, k: string) => v[k] !== undefined && v[k] !== null
const num = (x: any, d: number) => (x === undefined || x === null || !Number.isFinite(first(x)) ? d : first(x))
function fnv(str: string): string { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) } return (h >>> 0).toString(36) }

/** the event's frame spec (sent to the worklet) */
export function wtSpec(v: Record<string, any>): any {
  // one frame is a table that stands still: the oscillator reads between two, so it gets the frame twice
  const still = (list: any[]) => (list.length === 1 ? [list[0], list[0]] : list)
  if (Array.isArray(v.wtframes) && v.wtframes.length) return { kind: 'harm', frames: still(v.wtframes).map((f: any) => (Array.isArray(f) ? f.map(Number) : [1])) }
  if (Array.isArray(v.wtwaves) && v.wtwaves.length) return { kind: 'wave', frames: still(v.wtwaves).map((f: any) => (Array.isArray(f) ? f.map(Number) : [0, 1, 0, -1])) }
  const src = String(v.wtsrc ?? 'fm')
  const n = Math.round(num(v.wtn, 32))
  if (src === 'basic' || src === 'saw2sq') return { kind: src, n }
  return { kind: 'fm', n, ratio: num(v.wtratio, 1), index: num(v.wtindex, 6) }
}

registerOscModel({
  module: WT_MODULE,
  wants: (_v, s) => s === 'wt',
  build(ctx: BaseAudioContext, spec: OscModelSpec) {
    const { v, t0, stopAt } = spec
    const hold = spec.hold ?? stopAt - t0
    const lfo: Lfo | null | undefined = spec.lfo
    const ws = wtSpec(v)
    const node = new AudioWorkletNode(ctx, 'vos-wt', {
      numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1],
      processorOptions: { key: fnv(JSON.stringify(ws)), spec: ws, t0, end: stopAt + 0.01, phase: spec.phase ?? 0 },
    })
    const P = (n: string) => node.parameters.get(n)!
    P('frequency').value = spec.freq
    // position: wtpos (number or lane) + wtenv x its envelope (wtattack / wtdecay / wtsustain / wtrelease) + lfowt x
    // the per-note LFO, clamped to 0..1
    const base = valueFn(v.wtpos, 0)
    const ed = num(v.wtenv, 0), env = subEnvelope(v, 'wt', [0.001, 0.25, 0, 0.1])
    const ld = lfo && has(v, 'lfowt') ? num(v.lfowt, 0) : 0
    if (!isLane(v.wtpos) && !ed && !ld) P('pos').value = Math.min(1, Math.max(0, base(0)))
    else curveOn(P('pos'), t0, stopAt - t0, (x) => Math.min(1, Math.max(0, base(x) + (ed ? ed * envAt(x, env, hold) : 0) + (ld ? ld * lfo!.at(x) : 0))))
    return { output: node, frequency: [P('frequency')], detune: [P('detune')] }
  },
})
