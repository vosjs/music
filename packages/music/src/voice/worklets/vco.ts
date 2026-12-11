// accord-vco: an analog-style oscillator as an AudioWorklet (accord's own MIT code, written from papers):
// band-limited saw / pulse / triangle by polyBLEP and polyBLAMP residuals (Valimaki & Huovilainen, IEEE SPM 2007;
// the B-spline kernels of Valimaki, Pekonen & Nam, JASA 2012; Esqueda, Valimaki & Bilbao, "Rounding corners with
// BLAMP", DAFx-16) at 2x the sample rate with a half-band decimator; hard sync with the residuals placed at the
// fractional reset time (Brandt, "Hard sync without aliasing", ICMC 2001); a-rate pulse width; a sub-oscillator
// (a square one or two octaves down, a flip-flop on the master's cycle, like the SH-101 / Juno); per-sample pitch
// drift (an Ornstein-Uhlenbeck random walk); a free-running start phase; an AC-coupling high-pass.
//
// Every breakpoint found while advancing to sample n (a step, or a slope change for the triangle) at distance d
// before n adds the residual of the integrated cubic B-spline to samples n-2 .. n+1, so the output runs two 2x
// samples behind (plus the decimator: 15 base samples in all; the engine starts the node that much early).

import { registerOscModel, type OscModelSpec } from '../engine.ts'
import { setParam } from '../fx.ts'

declare const sampleRate: number
declare const currentTime: number
declare function registerProcessor(name: string, ctor: any): void
declare class AudioWorkletProcessor { constructor(options?: any) }

/** The processor module. Self-contained (no outside references), so its source text is the worklet module. */
export function accordVcoModule() {
  const WAVES: Record<string, number> = { saw: 0, pulse: 1, tri: 2 }
  // output levels matched to Chrome's built-in OscillatorNode types (scripts/vco-check.ts: rms within 0.1 dB)
  const LEVEL = [0.8486, 0.8486, 1.0016]
  // linear-phase half-band FIR (Kaiser), odd taps; centre tap 0.5
  const M = 14
  const halfband = () => {
    const half = 2 * M - 1, A = 80, beta = 0.1102 * (A - 8.7)
    const I0 = (x: number) => { let s = 1, t = 1; for (let k = 1; k < 60; k++) { t *= (x / (2 * k)) ** 2; s += t; if (t < 1e-14 * s) break } return s }
    const c = new Float64Array(2 * M)
    let sum = 0
    for (let r = 0; r < 2 * M; r++) {
      const n = 2 * r - 2 * M + 1
      const w = I0(beta * Math.sqrt(Math.max(0, 1 - (n / (half + 1)) ** 2))) / I0(beta)
      c[r] = (Math.sin((Math.PI * n) / 2) / (Math.PI * n)) * w
      sum += c[r]
    }
    for (let r = 0; r < 2 * M; r++) c[r] *= 0.5 / sum
    return c
  }
  const HB = halfband()

  // ---- 4-point residuals of the integrated cubic B-spline (fourth-order polyBLEP / polyBLAMP). For a breakpoint
  // at distance d (0..1] before sample n: step residuals on samples n-2, n-1, n, n+1 are P0(d), P1(d), -P1(1-d),
  // -P0(1-d); ramp residuals (per unit slope change per sample) Q0(d), Q1(d), Q1(1-d), Q0(1-d).
  const P0 = (u: number) => (u * u * u * u) / 24
  const P1 = (u: number) => { const v = 1 - u, v2 = v * v; return 1 / 24 + (2.75 - 4 * v + 2 * v2 * v - 0.75 * v2 * v2) / 6 }
  const Q0 = (u: number) => (u * u * u * u * u) / 120
  const Q1 = (u: number) => { const v = 1 - u, v2 = v * v; return 1 / 120 + u / 24 + (2.75 * u - 2 * (1 - v2) + 0.5 * (1 - v2 * v2) - 0.15 * (1 - v2 * v2 * v)) / 6 }
  const C = new Float64Array(4)
  const stepRes = (h: number, d: number) => { const e = 1 - d; C[0] += h * P0(d); C[1] += h * P1(d); C[2] -= h * P1(e); C[3] -= h * P0(e) }
  const rampRes = (s: number, d: number) => { const e = 1 - d; C[0] += s * Q0(d); C[1] += s * Q1(d); C[2] += s * Q1(e); C[3] += s * Q0(e) }
  // the B-spline smooths the whole waveform (-2.5 dB at 20 kHz at 2x); a 3-tap high-shelf puts the top back
  const EQ_C = 0.229
  /** advance a phase by len (may be negative: through-zero FM) from time t (fraction of the step); adds the residuals
   *  of the breakpoints crossed (saw: wrap; pulse: wrap and w; triangle: slope changes at 0 and 0.5) */
  const advance = (wave: number, p: number, len: number, t: number, dts: number, w: number): number => {
    let q = p + len
    if (len > 0) {
      if (q < 1 && (wave === 0 || (wave === 1 && (p >= w || q < w)) || (wave === 2 && (p >= 0.5 || q < 0.5)))) return q
      for (;;) {
        if (wave === 1 && p < w && q >= w) stepRes(-2, 1 - t - (w - p) / dts)
        if (wave === 2 && p < 0.5 && q >= 0.5) rampRes(-8 * dts, 1 - t - (0.5 - p) / dts)
        if (q < 1) return q
        const d = 1 - t - (1 - p) / dts
        if (wave === 2) rampRes(8 * dts, d)
        else stepRes(wave === 0 ? -2 : 2, d)
        q -= 1; p -= 1
      }
    } else if (len < 0) {
      if (q >= 0 && (wave === 0 || (wave === 1 && (p < w || q >= w)) || (wave === 2 && (p < 0.5 || q >= 0.5)))) return q
      for (;;) {
        if (wave === 1 && p >= w && q < w) stepRes(2, 1 - t - (p - w) / -dts)
        if (wave === 2 && p >= 0.5 && q < 0.5) rampRes(8 * dts, 1 - t - (p - 0.5) / -dts)
        if (q >= 0) return q
        const d = 1 - t - p / -dts
        if (wave === 2) rampRes(-8 * dts, d)
        else stepRes(wave === 0 ? 2 : -2, d)
        q += 1; p += 1
      }
    }
    return q
  }

  class Vco extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [
        { name: 'frequency', defaultValue: 440, minValue: -100000, maxValue: 100000, automationRate: 'a-rate' },
        { name: 'detune', defaultValue: 0, minValue: -153600, maxValue: 153600, automationRate: 'a-rate' },
        { name: 'pw', defaultValue: 0.5, minValue: 0, maxValue: 1, automationRate: 'a-rate' },
        { name: 'sync', defaultValue: 1, minValue: 0, maxValue: 64, automationRate: 'a-rate' },
        { name: 'sub', defaultValue: 0, minValue: 0, maxValue: 2, automationRate: 'a-rate' },
      ]
    }
    wave: number; t0: number; end: number; synced: boolean; subOct: number; level: number
    ps: number; pm: number // slave (heard) and master phases, 0..1
    sub = 1; subCount = 0 // sub flip-flop state (+1 / -1) and master-cycle counter
    q1 = 0; q2 = 0; q3 = 0 // samples n-2, n-1, n (pending corrections) and the correction for n+1
    e1 = 0; e2 = 0 // equaliser state
    hpX = 0; hpY = 0; hpA: number // coupling high-pass
    drift = 0; driftA: number; driftS: number // OU process (cents)
    seed: number
    h2 = new Float64Array(256) // 2x block
    dO = new Float64Array(4 * M); dE = new Float64Array(M); dPos = 0; ePos = 0
    started = false
    constructor(opts: any) {
      super(opts)
      const o = (opts && opts.processorOptions) || {}
      this.wave = WAVES[o.wave] ?? 0
      this.t0 = o.t0 ?? 0
      this.end = o.end ?? Infinity
      this.synced = !!o.sync
      this.subOct = o.subOct === 2 ? 2 : 1 // toggles every master cycle (one octave down) or every 2nd (two)
      this.level = LEVEL[this.wave]
      this.seed = (o.seed >>> 0) || 1
      this.ps = this.pm = ((o.phase ?? this.rnd()) % 1 + 1) % 1
      // AC coupling: one-pole high-pass at `hp` Hz (default 5; 0 = off)
      const hp = o.hp ?? 5
      this.hpA = hp > 0 ? Math.exp((-2 * Math.PI * hp) / sampleRate) : 1
      // drift: Ornstein-Uhlenbeck, rms `drift` cents, corner `driftRate` Hz, stepped at the base rate
      const fc = o.driftRate ?? 0.5
      this.driftA = Math.exp((-2 * Math.PI * fc) / sampleRate)
      this.driftS = (o.drift ?? 0) * Math.sqrt(1 - this.driftA * this.driftA)
      this.drift = (o.drift ?? 0) * this.gauss()
    }
    rnd() { let s = (this.seed = (this.seed + 0x6d2b79f5) >>> 0); s = Math.imul(s ^ (s >>> 15), s | 1); s ^= s + Math.imul(s ^ (s >>> 7), s | 61); return ((s ^ (s >>> 14)) >>> 0) / 4294967296 }
    // a cheap unit-variance gaussian (sum of 4 uniforms, Irwin-Hall, rescaled)
    gauss() { return (this.rnd() + this.rnd() + this.rnd() + this.rnd() - 2) * 1.7320508 }

    process(_inputs: Float32Array[][], outputs: Float32Array[][], P: Record<string, Float32Array>) {
      const out = outputs[0]
      const n = out[0].length
      const now = currentTime
      if (now + n / sampleRate <= this.t0) return true
      if (now >= this.end) return false
      const fs2 = 2 * sampleRate
      const F = P.frequency, Dt = P.detune, PW = P.pw, SY = P.sync, SB = P.sub
      const wave = this.wave, synced = this.synced, subDiv = this.subOct
      const h2 = this.h2
      let ps = this.ps, pm = this.pm, sub = this.sub, subCount = this.subCount
      let q1 = this.q1, q2 = this.q2, q3 = this.q3, e1 = this.e1, e2 = this.e2
      let drift = this.drift
      const dA = this.driftA, dS = this.driftS, eqc = EQ_C
      const useMaster = synced || SB.length > 1 || SB[0] > 0
      // the first block starts at t0 (sample-accurate): earlier samples stay 0
      const i0 = this.started ? 0 : Math.max(0, Math.min(n, Math.ceil((this.t0 - now) * sampleRate - 1e-9)))
      this.started = true
      for (let i = 0; i < 2 * i0; i++) h2[i] = 0
      for (let i = i0; i < n; i++) {
        if (dS > 0) drift = drift * dA + dS * this.gauss()
        const dt = Dt.length > 1 ? Dt[i] : Dt[0]
        const f = (F.length > 1 ? F[i] : F[0]) * (dt === 0 && drift === 0 ? 1 : 2 ** ((dt + drift) / 1200))
        const dtm = f / fs2
        const pw = PW.length > 1 ? PW[i] : PW[0]
        const w = pw < 0.02 ? 0.02 : pw > 0.98 ? 0.98 : pw
        const dts = synced ? dtm * Math.max(0, SY.length > 1 ? SY[i] : SY[0]) : dtm
        const subL = SB.length > 1 ? SB[i] : SB[0]
        for (let k = 0; k < 2; k++) {
          C[0] = C[1] = C[2] = C[3] = 0
          // master cycle (sync source and sub clock): the time of its wrap within this step (fraction), if any
          let tm = -1
          if (useMaster) {
            const q = pm + dtm
            if (q >= 1) { tm = (1 - pm) / dtm; pm = q - 1 } else if (q < 0) pm = q + 1
            else pm = q
          }
          if (tm >= 0 && subL > 0 && (subCount = (subCount + 1) % subDiv) === 0) {
            stepRes(-2 * sub * subL, 1 - tm)
            sub = -sub
          }
          if (synced && tm >= 0 && dts > 0) {
            // run to the reset, reset to phase 0 (a step and, for the triangle, a slope change), run on
            const p = advance(wave, ps, tm * dts, 0, dts, w)
            const v0 = wave === 0 ? 2 * p - 1 : wave === 1 ? (p < w ? 1 : -1) : 1 - 4 * Math.abs(p - 0.5)
            const d = 1 - tm
            stepRes((wave === 1 ? 1 : -1) - v0, d)
            if (wave === 2 && p > 0.5) rampRes(8 * dts, d)
            ps = advance(wave, 0, (1 - tm) * dts, tm, dts, w)
          } else ps = advance(wave, ps, dts, 0, dts, w)
          const v = wave === 0 ? 2 * ps - 1 : wave === 1 ? (ps < w ? 1 : -1) : 1 - 4 * Math.abs(ps - 0.5)
          // emit sample n-2; corrections land on n-2 .. n+1
          const y = q1 + C[0]
          q1 = q2 + C[1]
          q2 = q3 + C[2] + v + (subL > 0 ? sub * subL : 0)
          q3 = C[3]
          // top-end correction of the B-spline's droop: [-c, 1 + 2c, -c]
          h2[2 * i + k] = (1 + 2 * eqc) * e1 - eqc * (y + e2)
          e2 = e1; e1 = y
        }
      }
      this.ps = ps; this.pm = pm; this.sub = sub; this.subCount = subCount; this.drift = drift
      this.q1 = q1; this.q2 = q2; this.q3 = q3; this.e1 = e1; this.e2 = e2
      // ---- decimate to the base rate, AC-couple, level
      const y = out[0]
      const dO = this.dO, dE = this.dE, M2 = 2 * M, lvl = this.level, hpA = this.hpA
      let dp = this.dPos, ep = this.ePos, hx = this.hpX, hy = this.hpY
      for (let i = 0; i < n; i++) {
        dp = dp + 1 === M2 ? 0 : dp + 1
        const u1 = h2[2 * i + 1]
        dO[dp] = u1; dO[dp + M2] = u1
        const ev = dE[ep]
        dE[ep] = h2[2 * i]
        ep = ep + 1 === M - 1 ? 0 : ep + 1
        let acc = 0.5 * ev
        const o = dp + M2
        for (let r = 0; r < M2; r++) acc += HB[r] * dO[o - r]
        let s = acc * lvl
        if (hpA < 1) { const yy = hpA * (hy + s - hx); hx = s; hy = yy; s = yy }
        y[i] = s
      }
      this.dPos = dp; this.ePos = ep; this.hpX = hx; this.hpY = hy
      for (let c = 1; c < out.length; c++) out[c].set(y)
      return true
    }
  }
  registerProcessor('accord-vco', Vco)
}

/** the worklet module source (`__name`: some transpilers wrap named functions in a helper the worklet lacks) */
export const VCO_MODULE = `var __name = (f) => f;\n(${accordVcoModule.toString()})();\n`

// ------------------------------------------------------------------------------------------ main thread

const WAVE_OF: Record<string, string> = { sawtooth: 'saw', saw: 'saw', square: 'pulse', sqr: 'pulse', pulse: 'pulse', triangle: 'tri', tri: 'tri' }
const has = (v: Record<string, any>, k: string) => v[k] !== undefined && v[k] !== null

/** the worklet oscillator plays an oscillator sound when the event uses one of its controls (or vco(1)) */
export const wantsVco = (v: Record<string, any>, s: string) =>
  WAVE_OF[s] !== undefined && (Number(v.vco) > 0 || has(v, 'sync') || has(v, 'subosc') || Number(v.vcodrift) > 0)

registerOscModel({
  module: VCO_MODULE,
  wants: wantsVco,
  build(ctx: BaseAudioContext, spec: OscModelSpec) {
    const { v, s } = spec
    const wave = WAVE_OF[s]
    const sync = has(v, 'sync')
    const node = new AudioWorkletNode(ctx, 'accord-vco', {
      numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1],
      processorOptions: {
        // started 16 samples early: the decimator and look-ahead delay the output by 15
        wave, sync, t0: spec.t0 - 16 / ctx.sampleRate, end: spec.stopAt + 0.01, seed: spec.seed, phase: spec.phase,
        subOct: Number(v.suboct) === 2 ? 2 : 1, drift: Number(v.vcodrift ?? 0), driftRate: Number(v.vcodriftrate ?? 0.5),
      },
    })
    const P = (n: string) => node.parameters.get(n)!
    P('frequency').value = spec.freq
    // pulse width: `pw` (lanes move it inside the note) plus the voice core's per-voice offset and its `pwm` /
    // `pwmrate` triangle LFO; square is a pulse at 0.5
    if (wave === 'pulse') {
      const sq = s === 'square' || s === 'sqr'
      const off = spec.pwOffset ?? 0
      if (!sq && typeof v.pw === 'object') setParam(P('pw'), v.pw, spec.t0, (y) => y + off)
      else P('pw').value = sq ? 0.5 : Number(v.pw ?? 0.5) + off
      const pw0 = P('pw').value
      const depth = Math.min(Number(v.pwm ?? 0), pw0 - 0.02, 0.98 - pw0)
      if (depth > 0) {
        const lfo = ctx.createOscillator()
        lfo.type = 'triangle'
        lfo.frequency.value = Math.max(0, Number(v.pwmrate ?? 0.5))
        const g = ctx.createGain()
        g.gain.value = depth
        lfo.connect(g); g.connect(P('pw'))
        // random LFO phase: start up to one LFO period early
        lfo.start(Math.max(0, spec.t0 - (spec.seed % 1000) / 1000 / Math.max(0.01, lfo.frequency.value)))
        lfo.stop(spec.stopAt)
      }
    }
    if (sync) setParam(P('sync'), v.sync, spec.t0, (y) => Math.max(0, y))
    if (has(v, 'subosc')) setParam(P('sub'), v.subosc, spec.t0, (y) => Math.max(0, y))
    return { output: node, frequency: [P('frequency')], detune: [P('detune')] }
  },
})
