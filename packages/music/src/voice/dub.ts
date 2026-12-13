// The dubstep tools for the voice engine (browser side): an OTT-style
// 3-band upward/downward compressor (AudioWorklet), an oversampled soft/hard clipper, a 3-formant morphing vowel
// filter, and a per-note tempo-synced LFO evaluated into control curves. This engine's own MIT code, written from public
// DSP knowledge (RBJ cookbook biquads, Linkwitz-Riley crossovers, the Peterson & Barney vowel table, published OTT
// preset values).

import { BUTTERWORTH_Q, first, isLane, setParam } from './fx.ts'

type Params = Record<string, any>
const has = (P: Params, k: string) => P[k] !== undefined && P[k] !== null

// ------------------------------------------------------------------------------------------ OTT

/** Ableton's OTT preset as published (fixed crossovers 88.3 Hz / 2.5 kHz; per band low, mid, high): downward
 *  threshold dB and ratio, upward threshold dB and ratio, attack / release s, output makeup dB; input +5.2 dB. */
export const OTT = {
  xlow: 88.3, xhigh: 2500, input: 5.2,
  down: [-33.8, -30.2, -35.5], downRatio: [66.7, 66.7, Infinity],
  up: [-41.8, -40.8, -35.5], upRatio: [4, 4, 4],
  attack: [0.0478, 0.0224, 0.0135], release: [0.282, 0.282, 0.132],
  makeup: [10.3, 5.7, 10.3],
  /** RMS detector time constants per band, s (long enough to hold a cycle of the band's lowest frequency) */
  rms: [0.01, 0.003, 0.001],
  /** most upward gain, dB; below -100 dBFS the upward gain fades out (silence is not lifted) */
  maxUp: 30,
  /** calibration: wet trim so a saw at -12 dBFS rms comes out at about its own level with ott(1) */
  wetTrim: 7.5,
}

export const DUB_WORKLETS = `
const OTT = ${JSON.stringify({ ...OTT, downRatio: OTT.downRatio.map((r) => (Number.isFinite(r) ? r : 1e9)) })};
// RBJ cookbook biquad, transposed direct form II
function biq(type, f, q, sr) {
  const w = 2 * Math.PI * Math.min(f, sr * 0.49) / sr, c = Math.cos(w), a = Math.sin(w) / (2 * q)
  let b0, b1, b2
  if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2 }
  else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2 }
  else { b0 = 1 - a; b1 = -2 * c; b2 = 1 + a } // allpass
  const a0 = 1 + a
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: -2 * c / a0, a2: (1 - a) / a0, z1: 0, z2: 0 }
}
function run(s, x) { const y = s.b0 * x + s.z1; s.z1 = s.b1 * x - s.a1 * y + s.z2; s.z2 = s.b2 * x - s.a2 * y; return y }
const Q = Math.SQRT1_2
class Ott extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'amount', defaultValue: 1 }, { name: 'time', defaultValue: 1, minValue: 0.01 },
      { name: 'up', defaultValue: 1 }, { name: 'down', defaultValue: 1 },
      { name: 'low', defaultValue: 1 }, { name: 'mid', defaultValue: 1 }, { name: 'high', defaultValue: 1 },
      { name: 'gain', defaultValue: 0 },
    ]
  }
  constructor(o) {
    super()
    const p = (o && o.processorOptions) || {}
    const f1 = p.xlow || OTT.xlow, f2 = p.xhigh || OTT.xhigh, ch = p.channels || 2
    // per channel: low = LR4 lp(f1) then the LR4 allpass at f2 (2nd order, Q 0.707), rest = LR4 hp(f1),
    // mid = LR4 lp(f2) of rest, high = LR4 hp(f2) of rest: the three bands sum to an allpass of the input
    this.f = []
    for (let c = 0; c < ch; c++) this.f.push({
      l1: biq('lp', f1, Q, sampleRate), l2: biq('lp', f1, Q, sampleRate), ap: biq('ap', f2, Q, sampleRate),
      h1: biq('hp', f1, Q, sampleRate), h2: biq('hp', f1, Q, sampleRate),
      m1: biq('lp', f2, Q, sampleRate), m2: biq('lp', f2, Q, sampleRate),
      t1: biq('hp', f2, Q, sampleRate), t2: biq('hp', f2, Q, sampleRate),
    })
    this.ch = ch
    this.pow = [0, 0, 0]
    this.g = [0, 0, 0]
    this.rc = OTT.rms.map((t) => 1 - Math.exp(-1 / (t * sampleRate)))
    this.inG = Math.pow(10, OTT.input / 20)
    this.band = new Float64Array(3 * ch)
  }
  process(inputs, outputs, P) {
    const inp = inputs[0], out = outputs[0], n = out[0].length, ch = this.ch
    const at = (a, i) => (a.length > 1 ? a[i] : a[0])
    const B = this.band
    const ok = inp && inp.length
    for (let i = 0; i < n; i++) {
      const time = at(P.time, i), up = at(P.up, i), down = at(P.down, i), amt = at(P.amount, i)
      const bandAmt = [at(P.low, i), at(P.mid, i), at(P.high, i)]
      const pw = [0, 0, 0]
      for (let c = 0; c < ch; c++) {
        const x = ok ? (inp[c] || inp[0])[i] : 0, f = this.f[c]
        const lo = run(f.ap, run(f.l2, run(f.l1, x)))
        const rest = run(f.h2, run(f.h1, x))
        const mi = run(f.m2, run(f.m1, rest)), hi = run(f.t2, run(f.t1, rest))
        B[3 * c] = lo; B[3 * c + 1] = mi; B[3 * c + 2] = hi
        pw[0] = Math.max(pw[0], lo * lo); pw[1] = Math.max(pw[1], mi * mi); pw[2] = Math.max(pw[2], hi * hi)
      }
      const gl = [0, 0, 0]
      for (let b = 0; b < 3; b++) {
        this.pow[b] += this.rc[b] * (pw[b] * this.inG * this.inG - this.pow[b])
        const L = 10 * Math.log10(this.pow[b] + 1e-30) + 3
        let gd = 0, gu = 0
        if (L > OTT.down[b]) gd = (OTT.down[b] - L) * (1 - 1 / OTT.downRatio[b])
        if (L < OTT.up[b]) gu = Math.min(OTT.maxUp, (OTT.up[b] - L) * (1 - 1 / OTT.upRatio[b])) * Math.min(1, Math.max(0, (L + 100) / 20))
        const target = down * gd + up * gu
        const tc = target < this.g[b] ? OTT.attack[b] * time : OTT.release[b] * time
        this.g[b] = target + Math.exp(-1 / (tc * sampleRate)) * (this.g[b] - target)
        gl[b] = Math.pow(10, (this.g[b] + OTT.makeup[b] + OTT.wetTrim) / 20) * this.inG
      }
      const go = Math.pow(10, at(P.gain, i) / 20)
      for (let c = 0; c < out.length; c++) {
        const k = Math.min(c, ch - 1)
        let dry = 0, wet = 0
        for (let b = 0; b < 3; b++) {
          const s = B[3 * k + b]
          dry += s
          wet += s + bandAmt[b] * (s * gl[b] - s)
        }
        out[c][i] = (dry + amt * (wet - dry)) * go
      }
    }
    return true
  }
}
registerProcessor('vos-ott', Ott)
`

/** OTT on a node (a voice or a bus): `ott` amount (dry/wet, the whole stage), `otttime` (multiplies attack and
 *  release), `ottlow`/`ottmid`/`otthigh` (each band's own amount: 0 leaves that band unprocessed), `ottup`/`ottdown`
 *  (scale the upward / downward compression), `ottgain` (output dB), `ottxlow`/`ottxhigh` (crossovers, Hz) */
export function ott(ctx: BaseAudioContext, input: AudioNode, P: Params, t0: number, channels = 2): AudioNode {
  const w = new AudioWorkletNode(ctx, 'vos-ott', {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [channels],
    processorOptions: { channels, xlow: has(P, 'ottxlow') ? Number(first(P.ottxlow)) : undefined, xhigh: has(P, 'ottxhigh') ? Number(first(P.ottxhigh)) : undefined },
  })
  const prm = (n: string) => w.parameters.get(n)!
  setParam(prm('amount'), P.ott, t0, (y) => Math.max(0, y))
  for (const [k, n] of [['otttime', 'time'], ['ottup', 'up'], ['ottdown', 'down'], ['ottlow', 'low'], ['ottmid', 'mid'], ['otthigh', 'high'], ['ottgain', 'gain']]) {
    if (has(P, k)) setParam(prm(n), P[k], t0)
  }
  input.connect(w)
  return w
}

// ------------------------------------------------------------------------------------------ clipper

/** the WaveShaper's input range covers +-CLIP_RANGE (so +18 dB over the ceiling still lands on the curve) */
const CLIP_RANGE = 8
const clipCurves = new Map<string, Float32Array>()
/** clipper transfer curve: hard = flat at the ceiling c; soft = linear up to c - knee dB, then
 *  y = T + (c - T) tanh((x - T) / (c - T)), which meets the line with slope 1 and approaches c */
export function clipCurve(type: string, ceilDb: number, kneeDb: number): Float32Array {
  const key = `${type}|${ceilDb}|${kneeDb}`
  if (!clipCurves.has(key)) {
    const n = 32769, c = new Float32Array(n), C = 10 ** (ceilDb / 20), T = type === 'hard' ? C : C * 10 ** (-Math.max(0.1, kneeDb) / 20)
    for (let i = 0; i < n; i++) {
      const x = ((i / (n - 1)) * 2 - 1) * CLIP_RANGE, a = Math.abs(x)
      const y = a <= T ? a : type === 'hard' ? C : T + (C - T) * Math.tanh((a - T) / (C - T))
      c[i] = Math.sign(x) * y
    }
    clipCurves.set(key, c)
  }
  return clipCurves.get(key)!
}

/** clipper: `clipper` 'soft' | 'hard' (any other value: soft), `clipdb` input gain dB (a lane moves it), `clipceil`
 *  ceiling dBFS (0), `clipknee` soft knee dB (6). 4x oversampled (Chrome's WaveShaper: 192 samples of latency,
 *  which the engine compensates by scheduling the voices that feed it earlier). */
export function clipper(ctx: BaseAudioContext, input: AudioNode, P: Params, t0: number): AudioNode {
  const type = String(P.clipper) === 'hard' ? 'hard' : 'soft'
  const pre = ctx.createGain()
  setParam(pre.gain, has(P, 'clipdb') ? P.clipdb : 0, t0, (d) => 10 ** (d / 20) / CLIP_RANGE)
  const ws = ctx.createWaveShaper()
  ws.curve = clipCurve(type, has(P, 'clipceil') ? Number(first(P.clipceil)) : 0, has(P, 'clipknee') ? Number(first(P.clipknee)) : 6) as Float32Array<ArrayBuffer>
  ws.oversample = '4x'
  input.connect(pre); pre.connect(ws)
  return ws
}

// ------------------------------------------------------------------------------------------ formant morph

/** vowel formants F1-F3 in Hz (Peterson & Barney 1952, adult male means, as tabled in the report) */
export const FORMANTS: Record<string, [number, number, number]> = {
  oo: [300, 870, 2240], u: [300, 870, 2240],
  aw: [570, 840, 2410], o: [570, 840, 2410],
  ah: [730, 1090, 2440], a: [730, 1090, 2440],
  uh: [640, 1190, 2390],
  ae: [660, 1720, 2410],
  eh: [530, 1840, 2480], e: [530, 1840, 2480],
  ih: [390, 1990, 2550],
  er: [490, 1350, 1690],
  ee: [270, 2290, 3010], i: [270, 2290, 3010],
}
export const FORMANT_SEQ = ['oo', 'aw', 'ah', 'eh', 'ee']
/** formant levels re F1 (dB) and the default Q; FORMANT_GAIN matches the wet level to the dry on a saw at C2 ('ah') */
export const FORMANT_DB = [0, -4, -10]
export const FORMANT_Q = 8
export const FORMANT_GAIN = 7.9

/** the vowel sequence of an event: `formantseq` as a list ("aw:ah:ee" or ['aw', 'ah', 'ee']) or a word of letters */
export function formantSeq(v: Params): [number, number, number][] {
  let seq: any = v.formantseq
  if (typeof seq === 'string') seq = seq.includes(':') ? seq.split(':') : seq.includes(' ') ? seq.trim().split(/\s+/) : FORMANTS[seq] ? [seq] : seq.split('')
  if (!Array.isArray(seq) || !seq.length) seq = FORMANT_SEQ
  const out = seq.map((x: any) => FORMANTS[String(x).toLowerCase()]).filter(Boolean)
  return out.length ? out : FORMANT_SEQ.map((k) => FORMANTS[k])
}
/** F1-F3 at morph position p (0..1 along the sequence), interpolated in log frequency */
export function formantAt(seq: [number, number, number][], p: number): [number, number, number] {
  if (seq.length === 1) return seq[0]
  const x = Math.min(1, Math.max(0, p)) * (seq.length - 1), i = Math.min(seq.length - 2, Math.floor(x)), f = x - i
  if (f <= 0) return seq[i]
  if (f >= 1) return seq[i + 1]
  return [0, 1, 2].map((k) => Math.exp(Math.log(seq[i][k]) * (1 - f) + Math.log(seq[i + 1][k]) * f)) as [number, number, number]
}

// ------------------------------------------------------------------------------------------ per-note LFO

/** a note value -> cycles (a cycle is a 4/4 bar): 8 = an 8th (1/8 cycle), '8t' a triplet 8th, '8d' a dotted 8th,
 *  1 a bar, 0.5 two bars; '1/8', '1/8t' (single-quoted) also work */
export function noteValueCycles(x: any): number {
  if (x === undefined || x === null) return NaN
  if (typeof x === 'number') return x > 0 ? 1 / x : NaN
  const m = /^\s*(?:1\s*\/\s*)?(\d*\.?\d+)\s*(t|d|\.)?\s*$/i.exec(String(x))
  if (!m) return NaN
  const n = Number(m[1])
  if (!(n > 0)) return NaN
  const k = m[2] ? (m[2].toLowerCase() === 't' ? 2 / 3 : 1.5) : 1
  return k / n
}

export interface Lfo {
  /** modulation (0..1, already scaled by the delay / fade-in) at x seconds after the voice onset */
  at(x: number): number
  /** the delay / fade-in envelope alone (0 during the delay, then up to 1) */
  amp(x: number): number
}
/** the event's LFO, or null when none of its targets is set. Rate: `lfosync` note value (tempo-synced) or `lfohz`;
 *  `lfoshape` sine | tri | ramp (rises) | saw (falls) | square | sh (sample and hold); `lfophase` start phase 0..1;
 *  `lforetrig` 1 (default: restarts at every note) or 0 (runs on the piece's timeline); `lfodelay` / `lfofade`
 *  note values (silent for the delay, then fades in) */
export function makeLfo(v: Params, t0: number, cps: number, seed: number): Lfo | null {
  const targets = ['lfolpf', 'lfobpf', 'lfofm', 'lfofb', 'lfoformant', 'lfogain', 'lfopitch',
    // wavetable position, voice open quotient / tilt / breath
    'lfowt', 'lfooq', 'lfotilt', 'lfobreath']
  if (!targets.some((k) => has(v, k) && Number(first(v[k])) !== 0)) return null
  const raw = (k: string) => (isLane(v[k]) ? v[k].lane[0] : v[k])
  const per = noteValueCycles(raw('lfosync'))
  const hz = has(v, 'lfohz') ? Math.max(0, Number(first(v.lfohz))) : Number.isFinite(per) ? cps / per : cps * 8
  const nv = (k: string) => { const c = noteValueCycles(raw(k)); return Number.isFinite(c) ? c / cps : 0 }
  const delay = nv('lfodelay'), fade = nv('lfofade')
  const retrig = !has(v, 'lforetrig') || Number(first(v.lforetrig)) !== 0
  const ph0 = has(v, 'lfophase') ? Number(first(v.lfophase)) : 0
  const shape = String(v.lfoshape ?? 'sine')
  const key = (Math.round(t0 * 1e4) ^ Math.imul(seed | 0, 0x9e3779b1)) >>> 0
  const rnd = (j: number) => { let t = (key + Math.imul(j + 1, 0x6d2b79f5)) >>> 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const wave = (ph: number) => {
    const f = ph - Math.floor(ph)
    switch (shape) {
      case 'tri': return f < 0.5 ? 2 * f : 2 - 2 * f
      case 'ramp': return f
      case 'saw': return 1 - f
      case 'square': return f < 0.5 ? 1 : 0
      case 'sh': return rnd(Math.floor(ph))
      default: return (1 - Math.cos(2 * Math.PI * f)) / 2
    }
  }
  const amp = (x: number) => (x < delay ? 0 : fade > 0 ? Math.min(1, (x - delay) / fade) : 1)
  return {
    amp,
    at(x: number) {
      if (x < delay) return 0
      const ph = retrig ? ph0 + hz * (x - delay) : ph0 + hz * (t0 + x)
      return amp(x) * wave(ph)
    },
  }
}

/** a control as a function of x seconds after the onset: lanes interpolate (holding their last value), numbers hold */
export function valueFn(x: any, dflt: number): (t: number) => number {
  if (isLane(x)) {
    const L = x.lane, dt = x.dt
    return (t) => { const k = t / dt, j = Math.floor(k); if (j < 0) return L[0]; if (j >= L.length - 1) return L[L.length - 1]; return L[j] + (L[j + 1] - L[j]) * (k - j) }
  }
  const c = x === undefined || x === null || !Number.isFinite(Number(x)) ? dflt : Number(x)
  return () => c
}

/** sample f over [t0, t0 + len] onto a param as a curve (2 kHz, at most 40000 points) */
export function curveOn(p: AudioParam, t0: number, len: number, f: (x: number) => number) {
  len = Math.max(0.002, len)
  const n = Math.max(2, Math.min(40000, Math.ceil(len * 2000) + 1))
  const c = new Float32Array(n)
  for (let i = 0; i < n; i++) c[i] = f((i / (n - 1)) * len)
  p.value = c[0]
  p.setValueCurveAtTime(c, t0, len)
}

export { BUTTERWORTH_Q }
