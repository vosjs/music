// accord-vcf: analog-model voice filters in one AudioWorklet processor (accord's own MIT code, written from
// papers and textbooks, no code copied):
//   ladder  transistor ladder (Moog): four one-pole stages with tanh on each stage's input and state, inverted
//           feedback k from the output, self-oscillation at k = 4 (Huovilainen, "Non-linear digital
//           implementation of the Moog ladder filter", DAFx-04; Zavalishin, The Art of VA Filter Design, ch. 5)
//   ota     IR3109-style OTA cascade (Juno-6/60/106, Jupiter): four stages dy/dt = wc tanh(in - out), the
//           resonance feedback soft-clipped (diodes), so the filter stays clean and its resonance stays round
//   diode   diode ladder (TB-303): four coupled stages (each capacitor sees the diode pairs on both sides:
//           dy1/dt = wc [T(u - y1) - T(y1 - y2)], ..., dy4/dt = wc T(y3 - y4)); with equal capacitors the linear
//           part is 1 / (s^4 + 7s^3 + 15s^2 + 10s + 1 + k): peak at 1.195 wc, self-oscillation at k = 18.39
//   svf     state-variable filter (Oberheim SEM): Simper's trapezoidal SVF ("SvfLinearTrapOptimised2"), LP-notch-HP
//           morph, resonance through a saturator so it compresses at high level and self-oscillates boundedly
//   skf     Sallen-Key (Korg MS-20 / Korg35): two one-poles, positive feedback k (y1 - y2) through a diode-like
//           clipper: H = 1 / (s^2 + (2 - k) s + 1), self-oscillation at k = 2, no bass loss
// Each nonlinear loop is solved per sample with the "cheap" zero-delay method (Zavalishin 6.5): every saturator is
// replaced by its secant gain tanh(x)/x at the previous sample's operating point, and the linear zero-delay loop is
// then solved exactly. Everything runs at 2x the sample rate between linear-phase half-band FIRs (Kaiser window),
// so the saturators' products above 24 kHz are filtered instead of folding back.
//
// The cutoff is an a-rate AudioParam in Hz; the engine schedules lanes, filter envelopes and key tracking on it
// (docs/synth-engine-notes.md, "Hook for worklet filters"). res (0..1.5, 1 = onset of self-oscillation), drive
// (0..1, +30 dB into the filter at 1, +15 dB out), rescomp (0..1, makes up the ladder's bass loss) and morph (svf
// LP -> notch -> HP) are AudioParams too.

import { type FilterStage, type FilterStageSpec, registerFilterModel } from '../engine.ts'
import { setParam } from '../fx.ts'

declare const sampleRate: number
declare const currentTime: number
declare function registerProcessor(name: string, ctor: any): void
declare class AudioWorkletProcessor { constructor(options?: any) }

/** The processor module. Self-contained (no outside references), so its source text is the worklet module. */
export function accordVcfModule() {
  // tanh(x)/x: [7/6] Pade approximant (max error 1e-4 against tanh), exact 1/|x| beyond the point where the
  // approximant reaches 1 (|x| = 4.97), so x * tr(x) is a smooth saturator bounded at +-1
  const tr = (x: number) => {
    const a = x * x
    if (a > 24.7186) return 1 / Math.abs(x)
    return (135135 + a * (17325 + a * (378 + a))) / (135135 + a * (62370 + a * (3150 + 28 * a)))
  }
  const MODELS: Record<string, number> = { ladder: 0, ota: 1, diode: 2, svf: 3, skf: 4 }
  // self-oscillation thresholds of the feedback gain k, per model (svf: res maps to damping instead)
  const KOSC = [4, 4, 18.388, 2, 2]
  // input scaling into the saturators at drive 0 (sets how "warm" a normal-level note is)
  const BASE = [0.5, 0.35, 0.2, 1, 1]
  // self-oscillation (res > 1) runs flat as the saturators eat the excess loop gain; these offsets (cents at
  // res 1, 1.01, 1.02, 1.05, 1.1, 1.2, 1.3, 1.5, measured by scripts/vcf-check.ts --only tune) are added back
  const TRES = [1, 1.01, 1.02, 1.05, 1.1, 1.2, 1.3, 1.5]
  const TUNE = [
    [0, 4.2, 8.3, 19.6, 35.7, 60.5, 78.2, 101],
    [0, 4.1, 8.2, 20.8, 42.5, 88.4, 136.8, 237.6],
    [0, 19.4, 36.8, 80.7, 136.8, 216.1, 273.3, 354.8],
    [0, 0, 0.2, 1, 3.8, 13.5, 27, 60.3],
    [0, 0, 0.2, 1, 3.8, 13.5, 27, 60.3],
  ]
  const tune = (model: number, r: number) => {
    if (r <= 1) return 1
    const T = TUNE[model]
    let i = 1
    while (i < TRES.length - 1 && TRES[i] < r) i++
    const f = Math.min(1, (r - TRES[i - 1]) / (TRES[i] - TRES[i - 1]))
    return 2 ** ((T[i - 1] + f * (T[i] - T[i - 1])) / 1200)
  }
  // the diode ladder's resonant peak sits at 1.195 x its wc; cutoff names the peak
  const DIODE_W = Math.sqrt(10 / 7)

  // linear-phase half-band FIRs, Kaiser window: odd taps c[r] = h[2r - 2M + 1], r = 0..2M-1; centre tap 0.5.
  // Stage 1 (base <-> 2x): M = 14, flat to 19.5 kHz, 80 dB stopband from 28.5 kHz. Stage 2 (2x <-> 4x, used when
  // the voice is driven): M = 6, flat to 22 kHz, 80 dB stopband from 74 kHz.
  const halfband = (M: number) => {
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

  /** one 2x half-band stage for one channel: up() doubles the rate, down() halves it */
  class Halfband {
    M: number; c: Float64Array
    up = new Float64Array(0); upPos = 0 // low-rate input history (mirrored)
    dOdd = new Float64Array(0); dEven = new Float64Array(0); dPos = 0; ePos = 0 // high-rate histories
    constructor(M: number, c: Float64Array) {
      this.M = M; this.c = c
      this.up = new Float64Array(4 * M); this.dOdd = new Float64Array(4 * M); this.dEven = new Float64Array(M)
    }
    /** n low-rate samples of src -> 2n samples in dst (FIR phase, then the copy phase) */
    upsample(src: Float64Array, n: number, dst: Float64Array) {
      const M = this.M, c = this.c, up = this.up, M2 = 2 * M
      let pos = this.upPos
      for (let i = 0; i < n; i++) {
        const xi = src[i]
        pos = pos + 1 === M2 ? 0 : pos + 1
        up[pos] = xi; up[pos + M2] = xi
        let acc = 0
        const o = pos + M2
        for (let r = 0; r < M2; r++) acc += c[r] * up[o - r]
        dst[2 * i] = 2 * acc
        dst[2 * i + 1] = up[o - (M - 1)]
      }
      this.upPos = pos
    }
    /** 2n high-rate samples of src -> n samples in dst */
    downsample(src: Float64Array, n: number, dst: Float64Array) {
      const M = this.M, c = this.c, dO = this.dOdd, dE = this.dEven, M2 = 2 * M
      let dp = this.dPos, ep = this.ePos
      for (let i = 0; i < n; i++) {
        dp = dp + 1 === M2 ? 0 : dp + 1
        const u1 = src[2 * i + 1]
        dO[dp] = u1; dO[dp + M2] = u1
        // even-phase sample delayed by M - 1
        const ev = dE[ep]
        dE[ep] = src[2 * i]
        ep = ep + 1 === M - 1 ? 0 : ep + 1
        let acc = 0.5 * ev
        const o = dp + M2
        for (let r = 0; r < M2; r++) acc += c[r] * dO[o - r]
        dst[i] = acc
      }
      this.dPos = dp; this.ePos = ep
    }
  }
  const HB1 = halfband(14), HB2 = halfband(6)

  class Chan {
    st = new Float64Array(12) // model state
    s1 = new Halfband(14, HB1)
    s2 = new Halfband(6, HB2)
    px = 0 // pre-saturator: previous input and its antiderivative
    pF = 0
  }

  // pre-saturator L tanh(x / L) with first-order antiderivative antialiasing (Parker, Zavalishin & Le Bivic,
  // DAFx-16): y = (F(x) - F(x')) / (x - x'), F = L^2 log cosh(x / L). Bounds what enters each loop, so a hard-driven
  // input folds far less than the loop's own saturators would on their own.
  // log cosh: Taylor series for |z| < 0.3 (error < 1e-10, and no cancellation), else the stable closed form
  const logcosh = (z: number) => {
    const a = Math.abs(z)
    if (a < 0.3) { const q = z * z; return q * (0.5 + q * (-1 / 12 + q * (1 / 45 + q * (-17 / 2520 + q * (31 / 14175))))) }
    return a + Math.log1p(Math.exp(-2 * a)) - Math.LN2
  }
  const PRE = [2, 2, 2, 1, 1]
  function presat(b: Float64Array, len: number, c: Chan, L: number, adaa: boolean) {
    if (!adaa) {
      // undriven voices (2x): plain memoryless L tanh(x / L); ADAA's half-sample delay and its -1.8 dB at 19 kHz
      // (at 2x) would cost more than the little aliasing it removes at these levels
      for (let j = 0; j < len; j++) { const x = b[j]; b[j] = x * tr(x / L) }
      return
    }
    let px = c.px, pF = c.pF
    const L2 = L * L
    for (let j = 0; j < len; j++) {
      const x = b[j]
      const F = L2 * logcosh(x / L)
      const d = x - px
      b[j] = Math.abs(d) > 1e-6 ? (F - pF) / d : L * Math.tanh((x + px) / (2 * L))
      px = x; pF = F
    }
    c.px = px; c.pF = pF
  }

  class Vcf extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [
        { name: 'cutoff', defaultValue: 1000, minValue: 1, maxValue: 100000, automationRate: 'a-rate' },
        { name: 'res', defaultValue: 0, minValue: 0, maxValue: 1.5, automationRate: 'a-rate' },
        { name: 'drive', defaultValue: 0, minValue: 0, maxValue: 2, automationRate: 'k-rate' },
        { name: 'rescomp', defaultValue: 0.5, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
        { name: 'morph', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'a-rate' },
      ]
    }
    model: number; mode: number; t0: number; end: number; fade: number; sh: number
    chans: Chan[] = []
    G = new Float64Array(128); K = new Float64Array(128); W = new Float64Array(128)
    xin = new Float64Array(128); b2 = new Float64Array(256); b4 = new Float64Array(512)
    res = -1; lastFc = -1; lastG = 0
    seed: number
    floor: number
    constructor(opts: any) {
      super(opts)
      const o = (opts && opts.processorOptions) || {}
      this.model = MODELS[o.model] ?? 0
      this.mode = o.type === 'hp' ? 1 : o.type === 'bp' ? 2 : 0
      // high-pass and band-pass stages use the svf core (12 dB/oct) whatever the model
      if (this.mode !== 0) this.model = 3
      this.t0 = o.t0 ?? 0
      this.end = o.end ?? Infinity
      this.fade = o.fade ?? 0.02
      this.seed = (o.seed >>> 0) || 1
      this.floor = o.noise ?? 1e-6
      // 2x, or 4x for driven voices (decided per voice, so the rate never switches inside a note)
      this.sh = o.os === 4 ? 2 : 1
    }
    noise() { let s = (this.seed = (this.seed + 0x6d2b79f5) >>> 0); s = Math.imul(s ^ (s >>> 15), s | 1); s ^= s + Math.imul(s ^ (s >>> 7), s | 61); return (((s ^ (s >>> 14)) >>> 0) / 4294967296) * 2 - 1 }

    process(inputs: Float32Array[][], outputs: Float32Array[][], P: Record<string, Float32Array>) {
      const out = outputs[0]
      const n = out[0].length
      const now = currentTime
      if (now + n / sampleRate < this.t0) return true // not started yet: silence (outputs are zeroed)
      if (now >= this.end) return false
      const inp = inputs[0]
      const sh = this.sh
      const fs2 = (1 << sh) * sampleRate
      const model = this.model
      // per-sample coefficients for this block (shared by the channels)
      const cut = P.cutoff, resP = P.res, mor = P.morph
      const drive = Math.max(0, P.drive[0]), rescomp = Math.min(1, Math.max(0, P.rescomp[0]))
      const D = 10 ** (1.5 * drive)
      const base = BASE[model]
      const outG = 1 / (base * Math.sqrt(D))
      const G = this.G, K = this.K, W = this.W
      const resA = 1 - Math.exp(-1 / (0.002 * sampleRate)) // 2 ms smoothing of res
      let res = this.res < 0 ? resP[0] : this.res
      let lastFc = this.lastFc, lastG = this.lastG
      const kosc = KOSC[model], piFs = Math.PI / fs2, gScale = model === 2 ? 1 / DIODE_W : 1, wIn = base * D
      const cutA = cut.length > 1, resAr = resP.length > 1, fcMax = 0.46 * sampleRate
      for (let i = 0; i < n; i++) {
        res += ((resAr ? resP[i] : resP[0]) - res) * resA
        const r = res > 0 ? res : 0
        let fc = cutA ? cut[i] : cut[0]
        fc = fc < 5 ? 5 : fc > fcMax ? fcMax : fc
        if (fc !== lastFc) {
          lastFc = fc
          // tan by its [5/4] Pade approximant (relative error < 1e-8 up to 0.72 rad, the highest cutoff here)
          const z = fc * piFs, q = z * z
          lastG = ((z * (945 - q * (105 - q))) / (945 - q * (420 - 15 * q))) * gScale
        }
        // (the tuning offset scales the analog-domain cutoff, i.e. g, so it holds at every cutoff)
        G[i] = r > 1 ? lastG * tune(model, r) : lastG
        const k = model === 3 ? r : r * kosc
        K[i] = k
        // input gain: drive, and (4-pole models) the bass make-up (1 + rescomp k)
        W[i] = model <= 2 ? wIn * (1 + rescomp * k) : wIn
      }
      this.lastFc = lastFc; this.lastG = lastG
      this.res = res
      const nch = out.length
      while (this.chans.length < nch) this.chans.push(new Chan())
      const xin = this.xin, b2 = this.b2, b4 = this.b4
      for (let ch = 0; ch < nch; ch++) {
        const x = inp && inp.length ? (inp[ch] ?? inp[0]) : null
        const c = this.chans[ch]
        // a -120 dB noise floor (internal scale) lets a self-oscillating filter start on its own, as in hardware
        for (let i = 0; i < n; i++) xin[i] = (x ? x[i] * W[i] : 0) + (this.floor ? this.floor * this.noise() : 0)
        c.s1.upsample(xin, n, b2)
        let b = b2
        if (sh === 2) { c.s2.upsample(b2, 2 * n, b4); b = b4 }
        const len = n << sh
        // ---- the model, at 2x / 4x
        presat(b, len, c, PRE[model], sh === 2)
        if (model === 0) ladder(b, len, G, K, c.st, sh)
        else if (model === 1) ota(b, len, G, K, c.st, sh)
        else if (model === 2) diode(b, len, G, K, c.st, sh)
        else if (model === 3) svf(b, len, G, K, c.st, sh, this.mode, mor)
        else skf(b, len, G, K, c.st, sh)
        // ---- back to the base rate
        if (sh === 2) c.s2.downsample(b4, 2 * n, b2)
        c.s1.downsample(b2, n, xin)
        const y = out[ch]
        for (let i = 0; i < n; i++) y[i] = xin[i] * outG
        // a blown-up state (should not happen) is reset rather than poisoning the mix
        let bad = false
        for (let i = 0; i < 12; i++) if (!Number.isFinite(c.st[i])) bad = true
        if (bad) { c.st.fill(0); y.fill(0) }
        // fade out over `fade` s before `end` (a ringing or self-oscillating filter would otherwise click off)
        const fs = this.end - this.fade
        if (now + n / sampleRate > fs) for (let i = 0; i < n; i++) { const t = now + i / sampleRate; if (t > fs) y[i] *= Math.max(0, (this.end - t) / this.fade) }
      }
      return true
    }
  }

  // ---- kernels: b holds n << sh samples at 2x / 4x; G, K hold per-base-sample g and k; st is the channel state

  function ladder(b: Float64Array, len: number, G: Float64Array, K: Float64Array, st: Float64Array, sh: number) {
    let s1 = st[0], s2 = st[1], s3 = st[2], s4 = st[3], z1 = st[4], z2 = st[5], z3 = st[6], z4 = st[7]
    for (let j = 0; j < len; j++) {
      const g = G[j >> sh], k = K[j >> sh], x = b[j]
      // secant gains at the predicted operating point: with a trapezoidal state s = y + g f, 2 s - y(prev) is the
      // linear extrapolation of y to this sample, so the saturators are evaluated without lag
      const q4 = 2 * s4 - z4
      const t0 = tr(x - k * q4), t1 = tr(2 * s1 - z1), t2 = tr(2 * s2 - z2), t3 = tr(2 * s3 - z3), t4 = tr(q4)
      // stage i: y_i = s_i + g (tanh(in_i) - tanh(y_i)), tanh(z) ~ t_z z  ->  y_i = a_i in_i + c_i
      const d1 = 1 / (1 + g * t1), d2 = 1 / (1 + g * t2), d3 = 1 / (1 + g * t3), d4 = 1 / (1 + g * t4)
      const a1 = g * t0 * d1, a2 = g * t1 * d2, a3 = g * t2 * d3, a4 = g * t3 * d4
      const c1 = s1 * d1, c2 = s2 * d2, c3 = s3 * d3, c4 = s4 * d4
      const A = a1 * a2 * a3 * a4, B = ((c1 * a2 + c2) * a3 + c3) * a4 + c4
      const y4 = (A * x + B) / (1 + k * A)
      const u = x - k * y4
      const y1 = a1 * u + c1, y2 = a2 * y1 + c2, y3 = a3 * y2 + c3
      s1 = 2 * y1 - s1; s2 = 2 * y2 - s2; s3 = 2 * y3 - s3; s4 = 2 * y4 - s4
      z1 = y1; z2 = y2; z3 = y3; z4 = y4
      b[j] = y4
    }
    st[0] = s1; st[1] = s2; st[2] = s3; st[3] = s4; st[4] = z1; st[5] = z2; st[6] = z3; st[7] = z4
  }

  // OTA stages: y_i = s_i + g tanh(in_i - y_i); feedback u = x - k clip(y4), clip(y) = tanh(4y)/4
  function ota(b: Float64Array, len: number, G: Float64Array, K: Float64Array, st: Float64Array, sh: number) {
    let s1 = st[0], s2 = st[1], s3 = st[2], s4 = st[3], z1 = st[4], z2 = st[5], z3 = st[6], z4 = st[7]
    for (let j = 0; j < len; j++) {
      const g = G[j >> sh], k = K[j >> sh], x = b[j]
      const q1 = 2 * s1 - z1, q2 = 2 * s2 - z2, q3 = 2 * s3 - z3, q4 = 2 * s4 - z4
      const tc = tr(4 * q4)
      const t1 = tr(x - k * tc * q4 - q1), t2 = tr(q1 - q2), t3 = tr(q2 - q3), t4 = tr(q3 - q4)
      const e1 = g * t1, e2 = g * t2, e3 = g * t3, e4 = g * t4
      const d1 = 1 / (1 + e1), d2 = 1 / (1 + e2), d3 = 1 / (1 + e3), d4 = 1 / (1 + e4)
      const a1 = e1 * d1, a2 = e2 * d2, a3 = e3 * d3, a4 = e4 * d4
      const c1 = s1 * d1, c2 = s2 * d2, c3 = s3 * d3, c4 = s4 * d4
      const A = a1 * a2 * a3 * a4, B = ((c1 * a2 + c2) * a3 + c3) * a4 + c4
      const kk = k * tc
      const y4 = (A * x + B) / (1 + kk * A)
      const u = x - kk * y4
      const y1 = a1 * u + c1, y2 = a2 * y1 + c2, y3 = a3 * y2 + c3
      s1 = 2 * y1 - s1; s2 = 2 * y2 - s2; s3 = 2 * y3 - s3; s4 = 2 * y4 - s4
      z1 = y1; z2 = y2; z3 = y3; z4 = y4
      b[j] = y4
    }
    st[0] = s1; st[1] = s2; st[2] = s3; st[3] = s4; st[4] = z1; st[5] = z2; st[6] = z3; st[7] = z4
  }

  // diode ladder: y1 = s1 + c0 (u - y1) - c1 (y1 - y2), ..., y4 = s4 + c3 (y3 - y4), c_i = g T_i; u = x - k y4.
  // Solved by elimination top-down (each y_i in terms of y_{i+1} and y4), then y4, then back-substitution.
  function diode(b: Float64Array, len: number, G: Float64Array, K: Float64Array, st: Float64Array, sh: number) {
    let s1 = st[0], s2 = st[1], s3 = st[2], s4 = st[3], z1 = st[4], z2 = st[5], z3 = st[6], z4 = st[7]
    for (let j = 0; j < len; j++) {
      const g = G[j >> sh], k = K[j >> sh], x = b[j]
      const q1 = 2 * s1 - z1, q2 = 2 * s2 - z2, q3 = 2 * s3 - z3, q4 = 2 * s4 - z4
      const t0 = tr(x - k * q4 - q1), t1 = tr(q1 - q2), t2 = tr(q2 - q3), t3 = tr(q3 - q4)
      const c0 = g * t0, c1 = g * t1, c2 = g * t2, c3 = g * t3
      const d1 = 1 / (1 + c0 + c1)
      const p1 = (s1 + c0 * x) * d1, e1 = c1 * d1, r1 = -c0 * k * d1
      const d2 = 1 / (1 + c1 + c2 - c1 * e1)
      const p2 = (s2 + c1 * p1) * d2, e2 = c2 * d2, r2 = c1 * r1 * d2
      const d3 = 1 / (1 + c2 + c3 - c2 * e2)
      const p3 = (s3 + c2 * p2) * d3, r3 = (c2 * r2 + c3) * d3
      const y4 = (s4 + c3 * p3) / (1 + c3 - c3 * r3)
      const y3 = p3 + r3 * y4
      const y2 = p2 + e2 * y3 + r2 * y4
      const y1 = p1 + e1 * y2 + r1 * y4
      s1 = 2 * y1 - s1; s2 = 2 * y2 - s2; s3 = 2 * y3 - s3; s4 = 2 * y4 - s4
      z1 = y1; z2 = y2; z3 = y3; z4 = y4
      b[j] = y4
    }
    st[0] = s1; st[1] = s2; st[2] = s3; st[3] = s4; st[4] = z1; st[5] = z2; st[6] = z3; st[7] = z4
  }

  // Simper's trapezoidal SVF; damping 2 - 2 res sat(v1)/v1 (resonance through a saturator); input pre-saturated.
  // mode 0: LP -> notch -> HP morph; 1: HP; 2: BP (unity peak)
  function svf(b: Float64Array, len: number, G: Float64Array, K: Float64Array, st: Float64Array, sh: number, mode: number, mor: Float32Array) {
    let ic1 = st[0], ic2 = st[1], z1 = st[4]
    for (let j = 0; j < len; j++) {
      const g = G[j >> sh], r = K[j >> sh]
      const ts = tr(1.5 * (2 * ic1 - z1))
      const v0 = b[j]
      const k = 2 - 2 * r * ts
      const a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2
      const v3 = v0 - ic2
      const v1 = a1 * ic1 + a2 * v3
      const v2 = ic2 + a2 * ic1 + a3 * v3
      ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2; z1 = v1
      if (mode === 0) {
        const m = mor.length > 1 ? mor[j >> sh] : mor[0]
        const wl = m < 0.5 ? 1 : 2 - 2 * m, wh = m > 0.5 ? 1 : 2 * m
        b[j] = wh > 0 ? wl * v2 + wh * (v0 - k * v1 - v2) : v2
      } else if (mode === 1) b[j] = v0 - k * v1 - v2
      else b[j] = Math.max(0.02, 2 - 2 * r) * v1
    }
    st[0] = ic1; st[1] = ic2; st[4] = z1
  }

  // Sallen-Key: y1 = LP(x + k clip(y1 - y2)), y2 = LP(y1); clip(z) = tanh(2.5 z)/2.5; input pre-saturated
  function skf(b: Float64Array, len: number, G: Float64Array, K: Float64Array, st: Float64Array, sh: number) {
    let s1 = st[0], s2 = st[1], z1 = st[4], z2 = st[5]
    for (let j = 0; j < len; j++) {
      const g = G[j >> sh], k = K[j >> sh]
      const tc = tr(2.5 * (2 * s1 - z1 - 2 * s2 + z2))
      const x = b[j]
      const Gc = g / (1 + g), S1 = s1 / (1 + g), S2 = s2 / (1 + g)
      const kt = k * tc
      const y1 = (Gc * x + S1 - Gc * kt * S2) / (1 - Gc * kt * (1 - Gc))
      const y2 = Gc * y1 + S2
      s1 = 2 * y1 - s1; s2 = 2 * y2 - s2; z1 = y1; z2 = y2
      b[j] = y2
    }
    st[0] = s1; st[1] = s2; st[4] = z1; st[5] = z2
  }

  registerProcessor('accord-vcf', Vcf)
}

/** the worklet module source (what the engine passes to audioWorklet.addModule) */
// (`__name`: some transpilers, e.g. tsx, wrap named functions in a helper that the worklet scope lacks)
export const VCF_MODULE = `var __name = (f) => f;\n(${accordVcfModule.toString()})();\n`

// ------------------------------------------------------------------------------------------ main thread

/** ftype names -> model */
export const VCF_NAMES: Record<string, string> = { ladder: 'ladder', ota: 'ota', juno: 'ota', diode: 'diode', '303': 'diode', svf: 'svf', sem: 'svf', skf: 'skf', ms20: 'skf' }

/** linear magnitude response |H(jw)| (w in units of the cutoff = the resonant peak), at feedback k */
export function vcfLinearGain(model: string, w: number, k: number): number {
  const c = (re: number, im: number) => [re, im] as [number, number]
  const mul = (a: [number, number], b: [number, number]) => c(a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0])
  if (model === 'ladder' || model === 'ota') {
    const p = c(1, w)
    const p4 = mul(mul(p, p), mul(p, p))
    return 1 / Math.hypot(p4[0] + k, p4[1])
  }
  if (model === 'diode') {
    const s = w * Math.sqrt(10 / 7)
    // s^4 + 7 s^3 + 15 s^2 + 10 s + 1 at s = j w: re = w^4 - 15 w^2 + 1, im = -7 w^3 + 10 w
    return 1 / Math.hypot(s ** 4 - 15 * s * s + 1 + k, -7 * s ** 3 + 10 * s)
  }
  // svf (k = damping 2 - 2 res) and skf (damping 2 - k): 1 / (1 - w^2 + j d w)
  const d = model === 'svf' ? 2 - 2 * k : 2 - k
  return 1 / Math.hypot(1 - w * w, d * w)
}

const KMAX: Record<string, number> = { ladder: 4, ota: 4, diode: 18.388, svf: 1, skf: 2 }

/** resonant peak above DC (dB) of the linear model at res r (0..1) */
export function vcfPeakDb(model: string, r: number): number {
  const k = model === 'svf' ? r : r * KMAX[model]
  const dc = vcfLinearGain(model, 0, k)
  let pk = dc
  for (let i = 1; i <= 400; i++) pk = Math.max(pk, vcfLinearGain(model, (i / 400) * 1.6, k))
  return 20 * Math.log10(pk / dc)
}

/** biquad-style resonance (lpq: peak height in dB, Strudel's Q in Web Audio's units) -> res, per model */
const qTables = new Map<string, Float64Array>()
export function qToRes(model: string, q: number): number {
  if (!(q > 0)) return 0
  let t = qTables.get(model)
  if (!t) {
    t = new Float64Array(201)
    for (let i = 0; i <= 200; i++) t[i] = vcfPeakDb(model, Math.min(0.999, i / 200))
    qTables.set(model, t)
  }
  for (let i = 1; i <= 200; i++) if (t[i] >= q) { const f = (q - t[i - 1]) / Math.max(1e-9, t[i] - t[i - 1]); return Math.min(0.995, (i - 1 + f) / 200) }
  return 0.995
}

/** oversampling for a voice: 2x, or 4x when it is driven (drive above 0.25 anywhere in the note) */
export const vcfOversample = (drive: any) => {
  const d = drive && typeof drive === 'object' && Array.isArray(drive.lane) ? Math.max(...drive.lane) : Number(drive ?? 0)
  return d > 0.25 ? 4 : 2
}

let seedCounter = 0
function buildVcf(ctx: BaseAudioContext, spec: FilterStageSpec, model: string): FilterStage {
  const v = spec.v
  const channels = (spec as { channels?: number }).channels ?? (String(v.s) === 'supersaw' ? 2 : 1)
  const type = spec.type === 'lowpass' ? 'lp' : spec.type === 'highpass' ? 'hp' : 'bp'
  const node = new AudioWorkletNode(ctx, 'accord-vcf', {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [channels], channelCount: channels, channelCountMode: 'explicit',
    processorOptions: { model, type, t0: spec.t0 - 0.005, end: spec.stopAt + 0.03, os: vcfOversample(v.drive), seed: (Math.round(spec.t0 * 1000) * 2654435761 + ++seedCounter) >>> 0 },
  })
  const P = (n: string) => node.parameters.get(n)!
  const coreModel = type === 'lp' ? model : 'svf'
  // resonance: `res` (0..1.5; 1 = self-oscillation onset) on the low-pass, else the stage's q read as a biquad's
  // (the peak height in dB) and mapped to the model's feedback for the same peak
  if (type === 'lp' && v.res !== undefined && v.res !== null) setParam(P('res'), v.res, spec.t0, (y) => Math.min(1.5, Math.max(0, y)))
  else setParam(P('res'), spec.q, spec.t0, (q) => qToRes(coreModel, q))
  if (v.drive !== undefined && v.drive !== null) setParam(P('drive'), v.drive, spec.t0, (y) => Math.min(2, Math.max(0, y)))
  if (v.rescomp !== undefined && v.rescomp !== null) setParam(P('rescomp'), v.rescomp, spec.t0, (y) => Math.min(1, Math.max(0, y)))
  if (v.fmorph !== undefined && v.fmorph !== null) setParam(P('morph'), v.fmorph, spec.t0, (y) => Math.min(1, Math.max(0, y)))
  return { input: node, output: node, frequency: [P('cutoff')] }
}

for (const [name, model] of Object.entries(VCF_NAMES)) {
  registerFilterModel(name, { module: VCF_MODULE, ownsDrive: true, build: (ctx, spec) => buildVcf(ctx, spec, model) })
}
