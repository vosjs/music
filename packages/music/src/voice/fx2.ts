// The second round of dubstep tools for the voice engine (browser side):
// a tuned comb filter, a flanger and a multi-stage phaser with feedback (AudioWorklets: Web Audio's DelayNode cannot
// sit in a feedback loop shorter than one render quantum), a transient shaper (envelope difference), mid/side
// bass-mono and width-above, a waveshaper menu (foldback, diode, asymmetric, ...) with drive in dB and parallel mix,
// and the auto sub (a clean sine following a part's notes). This engine's own MIT code from public DSP knowledge: feedback
// comb and flanger (Smith, "Physical Audio Signal Processing"), first-order allpass phasers, the SPL-style
// envelope-difference transient designer, Linkwitz-Riley crossovers, Catmull-Rom interpolation.

import { BUTTERWORTH_Q, first, isLane, OS_LATENCY, setParam } from './fx.ts'
import { FORMANTS, noteValueCycles } from './dub.ts'
import { noteToMidi } from './params.ts'

type Params = Record<string, any>
const has = (P: Params, k: string) => P[k] !== undefined && P[k] !== null
const num = (x: any, d: number) => (x === undefined || x === null || !Number.isFinite(first(x)) ? d : first(x))

/** controls that switch the FX2 worklet module on (a voice or a bus that sets one of them) */
export const FX2_KEYS = ['comb', 'flanger', 'phaserstages', 'phaserfb', 'tattack', 'tsustain']
export const usesFx2 = (P: Params | undefined) => !!P && FX2_KEYS.some((k) => has(P, k))
/** the new phaser runs when phaserstages or phaserfb is set (else Strudel's 4-stage phaser, unchanged) */
export const newPhaser = (P: Params) => has(P, 'phaserstages') || has(P, 'phaserfb')

export const FX2_WORKLETS = `
// 4-point Catmull-Rom read of a circular buffer at fractional delay d (samples) behind write index w
function readFrac(buf, w, d) {
  const L = buf.length, p = w - d, i = Math.floor(p), f = p - i
  const at = (k) => buf[((k % L) + L) % L]
  const y0 = at(i - 1), y1 = at(i), y2 = at(i + 1), y3 = at(i + 2)
  return y1 + 0.5 * f * (y2 - y0 + f * (2 * y0 - 5 * y1 + 4 * y2 - y3 + f * (3 * (y1 - y2) + y3 - y0)))
}
const pick = (a, i) => (a.length > 1 ? a[i] : a[0])

// feedback comb: y[n] = x[n] + fb * lp(y[n - D]); a detuned pair runs two lines at D * 2^(-+detune/2400) and
// averages them. The fractional part of D is a first-order (Thiran) allpass, so the loop stays tuned without losing
// highs. Wet is scaled by sqrt(1 - fb^2) (noise power kept); out = dry (1 - mix) + wet mix.
class Comb extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'hz', defaultValue: 130.81, minValue: 1 }, { name: 'fb', defaultValue: 0.7 },
      { name: 'mix', defaultValue: 1 }, { name: 'detune', defaultValue: 0 }, { name: 'damp', defaultValue: 0 },
    ]
  }
  constructor(o) {
    super()
    const p = (o && o.processorOptions) || {}
    this.ch = p.channels || 2
    const L = Math.ceil(sampleRate / 10) + 8 // down to 10 Hz
    this.lines = []
    for (let c = 0; c < this.ch; c++) this.lines.push([new Float32Array(L), new Float32Array(L)])
    this.lp = new Float64Array(this.ch * 2)
    this.apx = new Float64Array(this.ch * 2)
    this.apy = new Float64Array(this.ch * 2)
    this.w = 0
    this.end = p.end ?? Infinity
  }
  process(inputs, outputs, P) {
    const inp = inputs[0], out = outputs[0], n = out[0].length
    if (currentTime > this.end) return false
    const ok = inp && inp.length
    for (let i = 0; i < n; i++) {
      const hz = pick(P.hz, i), fb = Math.max(-0.97, Math.min(0.97, pick(P.fb, i))), mix = pick(P.mix, i)
      const det = pick(P.detune, i), damp = Math.max(0, Math.min(0.99, pick(P.damp, i)))
      const D = sampleRate / hz
      const pair = det !== 0
      const Lm = this.lines[0][0].length - 4
      const d1 = Math.min(Lm, Math.max(3, pair ? D * Math.pow(2, -det / 2400) : D)), d2 = Math.min(Lm, Math.max(3, D * Math.pow(2, det / 2400)))
      const norm = Math.sqrt(1 - fb * fb)
      const L = this.lines[0][0].length
      // integer part N and allpass fraction d in [0.5, 1.5): delay N + d, coefficient (1 - d) / (1 + d)
      const n1 = Math.floor(d1 - 0.5), a1 = (1 - (d1 - n1)) / (1 + (d1 - n1)), n2 = Math.floor(d2 - 0.5), a2 = (1 - (d2 - n2)) / (1 + (d2 - n2))
      const ap = (j, buf, nn, aa) => { const xin = buf[(this.w - nn + L) % L], y = aa * xin + this.apx[j] - aa * this.apy[j]; this.apx[j] = xin; this.apy[j] = y; return y }
      for (let c = 0; c < out.length; c++) {
        const k = Math.min(c, this.ch - 1)
        const x = ok ? (inp[c] || inp[0])[i] : 0
        const [a, b] = this.lines[k]
        let r1 = ap(2 * k, a, n1, a1)
        this.lp[2 * k] += (1 - damp) * (r1 - this.lp[2 * k]); r1 = this.lp[2 * k]
        const y1 = x + fb * r1
        a[this.w] = y1
        let wet = y1
        if (pair) {
          let r2 = ap(2 * k + 1, b, n2, a2)
          this.lp[2 * k + 1] += (1 - damp) * (r2 - this.lp[2 * k + 1]); r2 = this.lp[2 * k + 1]
          const y2 = x + fb * r2
          b[this.w] = y2
          wet = 0.5 * (y1 + y2)
        }
        out[c][i] = x * (1 - mix) + wet * norm * mix
      }
      this.w = (this.w + 1) % this.lines[0][0].length
    }
    return true
  }
}
registerProcessor('vos-comb', Comb)

// flanger: v[n] = x[n] + fb * v[n - d(t)], wet = v[n - d(t)], d(t) = delay * (1 + depth * sin(phase)), phase from the
// LFO (Hz, a-rate) started at t0 with phase0; the right channel's LFO is ahead by 'spread' of a period.
// out = x (1 - mix / 2) + wet sqrt(1 - fb^2) mix / 2 (mix 1: equal dry and wet, the deepest notches)
class Flanger extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rate', defaultValue: 0.25, minValue: 0 }, { name: 'depth', defaultValue: 0.9 }, { name: 'delay', defaultValue: 0.002 },
      { name: 'fb', defaultValue: 0.5 }, { name: 'mix', defaultValue: 1 },
    ]
  }
  constructor(o) {
    super()
    const p = (o && o.processorOptions) || {}
    this.ch = p.channels || 2
    this.buf = []
    for (let c = 0; c < this.ch; c++) this.buf.push(new Float32Array(Math.ceil(sampleRate * 0.05) + 8))
    this.w = 0
    this.t0 = p.t0 || 0
    this.ph = p.phase || 0
    this.spread = p.spread || 0
    this.end = p.end ?? Infinity
    this.started = false
  }
  process(inputs, outputs, P) {
    const inp = inputs[0], out = outputs[0], n = out[0].length
    if (currentTime > this.end) return false
    const ok = inp && inp.length
    for (let i = 0; i < n; i++) {
      const t = currentTime + i / sampleRate
      const rate = pick(P.rate, i), depth = Math.max(0, Math.min(0.99, pick(P.depth, i))), dl = Math.max(0.00005, Math.min(0.02, pick(P.delay, i)))
      const fb = Math.max(-0.97, Math.min(0.97, pick(P.fb, i))), mix = pick(P.mix, i), norm = Math.sqrt(1 - fb * fb)
      if (t >= this.t0) this.ph += rate / sampleRate
      for (let c = 0; c < out.length; c++) {
        const k = Math.min(c, this.ch - 1)
        const x = ok ? (inp[c] || inp[0])[i] : 0
        const b = this.buf[k]
        const d = Math.max(3, dl * (1 + depth * Math.sin(2 * Math.PI * (this.ph + (c ? this.spread : 0)))) * sampleRate)
        const r = readFrac(b, this.w, d)
        b[this.w] = x + fb * r
        out[c][i] = x * (1 - mix / 2) + r * norm * mix / 2
      }
      this.w = (this.w + 1) % this.buf[0].length
    }
    return true
  }
}
registerProcessor('vos-flanger', Flanger)

// multi-stage phaser: 'stages' first-order allpasses (each a(f) = (tan(pi f / sr) - 1) / (tan(pi f / sr) + 1)) whose
// break frequency sweeps exponentially between lo and hi along a raised-cosine LFO; feedback from the last stage to
// the input (one sample); out = x (1 - depth / 2) + wet depth / 2
class Phaser extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rate', defaultValue: 0.5, minValue: 0 }, { name: 'depth', defaultValue: 0.75 },
      { name: 'lo', defaultValue: 200 }, { name: 'hi', defaultValue: 2000 }, { name: 'fb', defaultValue: 0 },
    ]
  }
  constructor(o) {
    super()
    const p = (o && o.processorOptions) || {}
    this.ch = p.channels || 2
    this.N = Math.max(1, Math.min(24, Math.round(p.stages || 4)))
    this.z = new Float64Array(this.ch * this.N)
    this.last = new Float64Array(this.ch)
    this.t0 = p.t0 || 0
    this.ph = 0
    this.end = p.end ?? Infinity
  }
  process(inputs, outputs, P) {
    const inp = inputs[0], out = outputs[0], n = out[0].length, N = this.N
    if (currentTime > this.end) return false
    const ok = inp && inp.length
    for (let i = 0; i < n; i++) {
      const t = currentTime + i / sampleRate
      if (t >= this.t0) this.ph += pick(P.rate, i) / sampleRate
      const lo = Math.max(10, pick(P.lo, i)), hi = Math.min(sampleRate * 0.45, Math.max(lo, pick(P.hi, i)))
      const u = 0.5 - 0.5 * Math.cos(2 * Math.PI * this.ph)
      const f = lo * Math.pow(hi / lo, u)
      const tn = Math.tan(Math.PI * f / sampleRate), a = (tn - 1) / (tn + 1)
      const depth = pick(P.depth, i), fb = Math.max(-0.95, Math.min(0.95, pick(P.fb, i)))
      for (let c = 0; c < out.length; c++) {
        const k = Math.min(c, this.ch - 1)
        const x = ok ? (inp[c] || inp[0])[i] : 0
        let s = x + fb * this.last[k]
        for (let j = 0; j < N; j++) {
          // y = a s + z; z = s - a y (transposed direct form of (a + z^-1) / (1 + a z^-1))
          const zi = k * N + j, y = a * s + this.z[zi]
          this.z[zi] = s - a * y
          s = y
        }
        this.last[k] = s
        out[c][i] = x * (1 - depth / 2) + s * depth / 2
      }
    }
    return true
  }
}
registerProcessor('vos-phaser', Phaser)

// transient shaper (envelope difference): peak followers on the louder channel. Attack: a peak follower (1 ms attack,
// 120 ms release) against itself smoothed by a 25 ms one-pole (so it lags on the way up, and while the sound decays
// it sits above the follower and the difference is 0); their difference in dB (capped at 6 dB, then scaled to 0..1)
// marks the onset. Sustain: a slow-release follower (250 ms) against a fast-release one (30 ms), both
// attacking in 1 ms; their difference marks the tail. Gain dB = attack * onset + sustain * tail, faded out below
// -70 dBFS so silence is not lifted.
class Transient extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'attack', defaultValue: 0 }, { name: 'sustain', defaultValue: 0 }]
  }
  constructor(o) {
    super()
    const c = (s) => 1 - Math.exp(-1 / (s * sampleRate))
    this.k = { fa: c(0.001), sa: c(0.025), rA: c(0.12), sr: c(0.25), fr: c(0.03) }
    this.e = [0, 0, 0, 0]
    this.end = ((o && o.processorOptions) || {}).end ?? Infinity
  }
  process(inputs, outputs, P) {
    const inp = inputs[0], out = outputs[0], n = out[0].length, K = this.k, e = this.e
    if (currentTime > this.end) return false
    const ok = inp && inp.length
    const fol = (j, x, a, r) => { e[j] += (x > e[j] ? a : r) * (x - e[j]) }
    for (let i = 0; i < n; i++) {
      let x = 0
      if (ok) for (let c = 0; c < inp.length; c++) x = Math.max(x, Math.abs(inp[c][i]))
      fol(0, x, K.fa, K.rA); e[1] += K.sa * (e[0] - e[1]); fol(2, x, K.fa, K.sr); fol(3, x, K.fa, K.fr)
      const dB = (v) => 20 * Math.log10(v + 1e-9)
      const on = Math.min(1, Math.max(0, (dB(e[0]) - dB(e[1])) / 6))
      const tail = Math.min(1, Math.max(0, (dB(e[2]) - dB(e[3])) / 6))
      const gate = Math.min(1, Math.max(0, (dB(e[2]) + 70) / 10))
      const g = Math.pow(10, gate * (pick(P.attack, i) * on + pick(P.sustain, i) * tail) / 20)
      for (let c = 0; c < out.length; c++) out[c][i] = ok ? (inp[c] || inp[0])[i] * g : 0
    }
    return true
  }
}
registerProcessor('vos-transient', Transient)
`

/** a frequency control given as Hz or a note: `combhz` (Hz) wins, else `combnote` (note name or MIDI), else `dflt` (MIDI) */
function tunedHz(P: Params, hzKey: string, noteKey: string, dfltMidi: number): number {
  if (has(P, hzKey)) return Math.max(1, num(P[hzKey], 130.81))
  if (has(P, noteKey)) { const m = noteToMidi(typeof P[noteKey] === 'number' ? P[noteKey] : String(first(P[noteKey]) || P[noteKey])); if (Number.isFinite(m)) return 440 * 2 ** ((m - 69) / 12) }
  return 440 * 2 ** ((dfltMidi - 69) / 12)
}

/** a comb's frequency in Hz (per voice the note's MIDI is the default) */
export const combHz = (P: Params, noteMidi: number) => tunedHz(P, 'combhz', 'combnote', noteMidi)
/** seconds until a feedback loop of `delay` s at gain fb is 80 dB down (at least 50 ms) */
export const ringTime = (delay: number, fb: number) => Math.max(0.05, Math.min(10, (delay * Math.log(1e-4)) / Math.log(Math.max(1e-3, Math.min(0.97, Math.abs(fb))))))

/** comb filter: `comb` mix 0..1 (switches it on), tuned by `combnote` (note or MIDI; per voice default the note
 *  itself, on a bus C3) or `combhz`; `combfb` feedback -0.95..0.95 (default 0.7; negative: peaks at odd multiples
 *  of half the frequency), `combdetune` cents between a detuned pair (0 = one comb), `combdamp` 0..1 (low-pass in
 *  the loop). Lanes move mix, feedback, detune and damping. */
export function comb(ctx: BaseAudioContext, input: AudioNode, P: Params, t0: number, end: number, noteMidi: number): AudioNode {
  const w = new AudioWorkletNode(ctx, 'vos-comb', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { channels: 2, end } })
  const prm = (n: string) => w.parameters.get(n)!
  prm('hz').value = tunedHz(P, 'combhz', 'combnote', noteMidi)
  setParam(prm('mix'), P.comb, t0, (y) => Math.min(1, Math.max(0, y)))
  if (has(P, 'combfb')) setParam(prm('fb'), P.combfb, t0)
  if (has(P, 'combdetune')) setParam(prm('detune'), P.combdetune, t0)
  if (has(P, 'combdamp')) setParam(prm('damp'), P.combdamp, t0)
  input.connect(w)
  return w
}

/** flanger: `flanger` mix 0..1 (switches it on; 1 = dry and wet equal), `flangerrate` Hz (0.25) or `flangersync`
 *  note value (tempo-synced, as lfosync), `flangerdepth` 0..1 (0.9), `flangerdelay` centre delay ms (2; the sweep is
 *  delay x (1 +- depth)), `flangerfb` -0.95..0.95 (0.5), `flangerphase` start phase 0..1, `flangerspread` 0..1 (the
 *  right channel's LFO ahead by that much of a period). Per voice the LFO restarts at the note; on a bus it runs from 0. */
export function flanger(ctx: BaseAudioContext, input: AudioNode, P: Params, t0: number, end: number, cps: number): AudioNode {
  const per = has(P, 'flangersync') ? noteValueCycles(isLane(P.flangersync) ? P.flangersync.lane[0] : P.flangersync) : NaN
  const w = new AudioWorkletNode(ctx, 'vos-flanger', {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
    processorOptions: { channels: 2, t0, phase: num(P.flangerphase, 0), spread: num(P.flangerspread, 0), end },
  })
  const prm = (n: string) => w.parameters.get(n)!
  if (Number.isFinite(per)) prm('rate').value = cps / per
  else if (has(P, 'flangerrate')) setParam(prm('rate'), P.flangerrate, t0, (y) => Math.max(0, y))
  setParam(prm('mix'), P.flanger, t0, (y) => Math.min(1, Math.max(0, y)))
  if (has(P, 'flangerdepth')) setParam(prm('depth'), P.flangerdepth, t0)
  if (has(P, 'flangerdelay')) setParam(prm('delay'), P.flangerdelay, t0, (y) => y / 1000)
  if (has(P, 'flangerfb')) setParam(prm('fb'), P.flangerfb, t0)
  input.connect(w)
  return w
}

/** multi-stage phaser (when `phaserstages` or `phaserfb` is set): `phaserstages` first-order allpass stages (4-12,
 *  default 8: four notches), `phaserfb` feedback -0.95..0.95 (0), and Strudel's names for the rest: `phaser` rate Hz,
 *  `phaserdepth` mix (0.75), `phasercenter` (1000) and `phasersweep` (2000) Hz: the notch frequency sweeps
 *  exponentially between max(30, center - sweep / 2) and center + sweep / 2. */
export function phaserN(ctx: BaseAudioContext, input: AudioNode, P: Params, t0: number, end: number): AudioNode {
  const stages = Math.max(2, Math.min(24, Math.round(num(P.phaserstages, 8))))
  const w = new AudioWorkletNode(ctx, 'vos-phaser', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { channels: 2, stages, t0, end } })
  const prm = (n: string) => w.parameters.get(n)!
  const c = num(P.phasercenter, 1000), sw = num(P.phasersweep, 2000)
  prm('lo').value = Math.max(30, c - sw / 2)
  prm('hi').value = c + sw / 2
  if (has(P, 'phaser')) setParam(prm('rate'), P.phaser, t0, (y) => Math.max(0, y))
  if (has(P, 'phaserdepth')) setParam(prm('depth'), P.phaserdepth, t0)
  if (has(P, 'phaserfb')) setParam(prm('fb'), P.phaserfb, t0)
  input.connect(w)
  return w
}

/** transient shaper: `tattack` and `tsustain` in dB (+ boosts the onset / the tail, - softens it); lanes move them */
export function transient(ctx: BaseAudioContext, input: AudioNode, P: Params, t0: number, end: number, channels = 2): AudioNode {
  const w = new AudioWorkletNode(ctx, 'vos-transient', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [channels], processorOptions: { end } })
  if (has(P, 'tattack')) setParam(w.parameters.get('attack')!, P.tattack, t0)
  if (has(P, 'tsustain')) setParam(w.parameters.get('sustain')!, P.tsustain, t0)
  input.connect(w)
  return w
}

// ------------------------------------------------------------------------------------------ mid / side

/** `widthabove` (Hz) with `width` as the amount */
export function widthAbove(P: Params): { f: number; w: any } | null {
  if (!has(P, 'widthabove')) return null
  const f = num(P.widthabove, 0)
  return f > 0 ? { f, w: has(P, 'width') ? P.width : 1 } : null
}

/** mid/side bass-mono and width above a frequency, phase-matched: the side is cut below `monobelow` Hz (LR4 high-pass)
 *  and split at `widthabove` Hz (LR4) with `width` applied to its upper band; the mid passes the matching 2nd-order
 *  allpasses (an LR4 pair sums to one), so mid and side stay in phase and a mono signal comes out unchanged. */
export function msTools(ctx: BaseAudioContext, input: AudioNode, P: Params, t0 = 0): AudioNode {
  const lr4 = (type: BiquadFilterType, f: number) => {
    const a = ctx.createBiquadFilter(), b = ctx.createBiquadFilter()
    for (const x of [a, b]) { x.type = type; x.Q.value = BUTTERWORTH_Q; x.frequency.value = f }
    a.connect(b)
    return [a, b] as const
  }
  const ap = (f: number) => { const x = ctx.createBiquadFilter(); x.type = 'allpass'; x.frequency.value = f; x.Q.value = Math.SQRT1_2; return x }
  const pre = ctx.createGain()
  pre.channelCount = 2; pre.channelCountMode = 'explicit'
  input.connect(pre)
  const sp = ctx.createChannelSplitter(2)
  pre.connect(sp)
  const mid = ctx.createGain(), side = ctx.createGain()
  for (const n of [mid, side]) { n.channelCount = 1; n.channelCountMode = 'explicit' }
  const g = (v: number) => { const x = ctx.createGain(); x.gain.value = v; return x }
  const l2m = g(0.5), r2m = g(0.5), l2s = g(0.5), r2s = g(-0.5)
  sp.connect(l2m, 0); sp.connect(r2m, 1); sp.connect(l2s, 0); sp.connect(r2s, 1)
  l2m.connect(mid); r2m.connect(mid); l2s.connect(side); r2s.connect(side)
  let m: AudioNode = mid, s: AudioNode = side
  const mb = num(P.monobelow, 0)
  if (mb > 0) {
    const [a, b] = lr4('highpass', mb)
    s.connect(a); s = b
    const x = ap(mb); m.connect(x); m = x
  }
  const wa = widthAbove(P)
  if (wa) {
    const [la, lb] = lr4('lowpass', wa.f), [ha, hb] = lr4('highpass', wa.f)
    const sum = ctx.createGain(), wg = ctx.createGain()
    setParam(wg.gain, wa.w, t0, (y) => Math.max(0, y))
    s.connect(la); lb.connect(sum)
    s.connect(ha); hb.connect(wg); wg.connect(sum)
    s = sum
    const x = ap(wa.f); m.connect(x); m = x
  }
  const merger = ctx.createChannelMerger(2), neg = g(-1)
  s.connect(neg)
  m.connect(merger, 0, 0); s.connect(merger, 0, 0)
  m.connect(merger, 0, 1); neg.connect(merger, 0, 1)
  return merger
}

// ------------------------------------------------------------------------------------------ waveshapers

const WS_RANGE = 16
const wsCurves = new Map<string, Float32Array>()
/** waveshaper transfer curves on [-WS_RANGE, WS_RANGE] (input already multiplied by the drive): tanh, hard, fold
 *  (triangle foldback: x up to 1, then reflected), sinefold (sin(pi x / 2)), diode (tanh above 0, a 0.35 threshold
 *  below: asymmetric), asym (tanh(x + b) - tanh(b), slope 1 at 0; b = `wsbias`) */
export const WS_TYPES = ['tanh', 'hard', 'fold', 'sinefold', 'diode', 'asym']
export function wsCurve(type: string, bias: number): Float32Array {
  const key = `${type}|${bias}`
  if (!wsCurves.has(key)) {
    const n = 32769, c = new Float32Array(n), tb = Math.tanh(bias), sl = 1 - tb * tb
    for (let i = 0; i < n; i++) {
      const x = ((i / (n - 1)) * 2 - 1) * WS_RANGE
      c[i] = type === 'hard' ? Math.max(-1, Math.min(1, x))
        : type === 'fold' ? (2 / Math.PI) * Math.asin(Math.sin((Math.PI * x) / 2))
        : type === 'sinefold' ? Math.sin((Math.PI * x) / 2)
        : type === 'diode' ? (x >= 0 ? Math.tanh(x) : 0.35 * Math.tanh(x / 0.35))
        : type === 'asym' ? (Math.tanh(x + bias) - tb) / sl
        : Math.tanh(x)
    }
    wsCurves.set(key, c)
  }
  return wsCurves.get(key)!
}

/** waveshaper menu: `wshape` tanh | hard | fold | sinefold | diode | asym (switches it on), `wsdrive` dB into the curve
 *  (default 12; a lane moves it), `wsmix` dry/wet 0..1 (parallel; the dry path is delayed to match), `wsbias` (asym:
 *  0.4), `wsout` output trim dB. Output = curve(drive x) / sqrt(drive) (half the drive comes back as level), 4x
 *  oversampled (192 samples of latency, compensated by the engine); diode and asym get a 10 Hz DC blocker. */
export function wshaper(ctx: BaseAudioContext, input: AudioNode, P: Params, t0: number): AudioNode {
  const type = WS_TYPES.includes(String(P.wshape)) ? String(P.wshape) : 'tanh'
  const pre = ctx.createGain(), post = ctx.createGain()
  const drive = has(P, 'wsdrive') ? P.wsdrive : 12
  setParam(pre.gain, drive, t0, (d) => 10 ** (d / 20) / WS_RANGE)
  setParam(post.gain, drive, t0, (d) => 10 ** ((num(P.wsout, 0) - d / 2) / 20))
  const ws = ctx.createWaveShaper()
  ws.curve = wsCurve(type, num(P.wsbias, 0.4)) as Float32Array<ArrayBuffer>
  ws.oversample = '4x'
  input.connect(pre); pre.connect(ws)
  let wet: AudioNode = ws
  if (type === 'diode' || type === 'asym') {
    const dc = ctx.createBiquadFilter(); dc.type = 'highpass'; dc.frequency.value = 10; dc.Q.value = BUTTERWORTH_Q
    wet.connect(dc); wet = dc
  }
  wet.connect(post)
  if (!has(P, 'wsmix')) return post
  const sum = ctx.createGain(), wg = ctx.createGain(), dg = ctx.createGain()
  setParam(wg.gain, P.wsmix, t0, (m) => Math.min(1, Math.max(0, m)))
  setParam(dg.gain, P.wsmix, t0, (m) => 1 - Math.min(1, Math.max(0, m)))
  const dl = ctx.createDelay(0.01)
  dl.delayTime.value = OS_LATENCY['4x'] / ctx.sampleRate
  post.connect(wg); wg.connect(sum)
  input.connect(dl); dl.connect(dg); dg.connect(sum)
  return sum
}

// ------------------------------------------------------------------------------------------ auto sub

type Ev = { t: number; dur: number; value: Record<string, any>; [k: string]: any }
/** auto sub: every event that sets `autosub` (gain, e.g. 0.5) adds a clean mono sine at its note (+ `autosuboct`
 *  octaves, default 0; -1 an octave below) for the event's duration, on `autosuborbit` (default the part's orbit, so
 *  give it its own orbit to duck it harder), low-passed at `autosublpf` Hz (120, 12 dB Butterworth), 4 ms attack,
 *  `autosubrel` release (0.03 s). Chords: only the lowest note of notes that start together. Touching notes continue
 *  one voice (a mono-legato chain, the part's `glide` if any), so the sub does not dip between them. No analog drift,
 *  no VCA warmth, no pan, no effects: the part's own fx are not copied. */
export function addAutoSub<E extends Ev>(evs: E[]): E[] {
  if (!evs.some((e) => has(e.value, 'autosub'))) return evs
  const low = new Map<string, E>()
  for (const e of evs) {
    const v = e.value
    if (!has(v, 'autosub') || !(num(v.autosub, 0) > 0)) continue
    const m = v.note !== undefined ? noteToMidi(v.note) : NaN
    if (!Number.isFinite(m)) continue
    const k = `${e.t.toFixed(6)}|${v.orbit ?? 1}|${v.s}`
    const cur = low.get(k)
    if (!cur || m < noteToMidi(cur.value.note)) low.set(k, e)
  }
  const subs: E[] = []
  for (const e of low.values()) {
    const v = e.value
    const orbit = has(v, 'autosuborbit') ? num(v.autosuborbit, 1) : v.orbit ?? 1
    const value: Record<string, any> = {
      s: 'sine', note: noteToMidi(v.note) + 12 * Math.round(num(v.autosuboct, 0)), gain: num(v.autosub, 0.5), velocity: 1,
      attack: 0.004, decay: 0.001, sustain: 1, release: num(v.autosubrel, 0.03),
      cutoff: num(v.autosublpf, 120), resonance: BUTTERWORTH_Q, orbit, mono: `autosub|${v.orbit ?? 1}|${orbit}`,
      analog: 0, vcasat: 0, envcurve: 'linear', lpkey: 0, lpvel: 0, lpenvvel: 0,
    }
    if (has(v, 'glide')) value.glide = v.glide
    // (a stem render: the sub of a muted note is muted too)
    // (and in a split render it is in its note's stem)
    subs.push({ t: e.t, dur: e.dur, value, ...((e as { mute?: boolean }).mute ? { mute: true } : {}), ...((e as { stem?: number }).stem !== undefined ? { stem: (e as { stem?: number }).stem } : {}) } as E)
  }
  return [...evs, ...subs].sort((a, b) => a.t - b.t)
}

// ------------------------------------------------------------------------------------------ syllables

/** syllables for the formant stage: keyframes [time, vowel]; a time >= 0 is seconds after the onset, a time < 0 is a
 *  fraction of the gate (-0.5 = half way through the note). Onset glides (y-, w-) take about 70-80 ms; diphthongs
 *  glide over the second half of the note. */
export const SYLLABLES: Record<string, [number, string][]> = {
  ah: [[0, 'ah']], ee: [[0, 'ee']], oo: [[0, 'oo']], eh: [[0, 'eh']], ih: [[0, 'ih']], uh: [[0, 'uh']], aw: [[0, 'aw']], ae: [[0, 'ae']], er: [[0, 'er']],
  oh: [[0, 'aw'], [-0.5, 'aw'], [-1, 'oo']],
  ay: [[0, 'eh'], [-0.5, 'eh'], [-1, 'ee']],
  eye: [[0, 'ah'], [-0.4, 'ah'], [-1, 'ee']], ai: [[0, 'ah'], [-0.4, 'ah'], [-1, 'ee']],
  ow: [[0, 'ah'], [-0.4, 'ah'], [-1, 'oo']],
  oy: [[0, 'aw'], [-0.5, 'aw'], [-1, 'ee']],
  yeah: [[0, 'ee'], [0.07, 'eh'], [0.25, 'ah']],
  ya: [[0, 'ee'], [0.07, 'ah']], yo: [[0, 'ee'], [0.08, 'aw']], you: [[0, 'ee'], [0.08, 'oo']],
  wo: [[0, 'oo'], [0.07, 'aw']], wa: [[0, 'oo'], [0.08, 'ah']], we: [[0, 'oo'], [0.08, 'ee']], whoa: [[0, 'oo'], [0.07, 'aw'], [-0.6, 'aw'], [-1, 'oo']],
}

/** F1-F3 over time for a syllable (keyframes interpolated in log frequency), or null for an unknown name */
export function syllableAt(name: string, hold: number): { moving: boolean; at: (x: number) => [number, number, number] } | null {
  const kf = SYLLABLES[name.toLowerCase()] ?? (FORMANTS[name.toLowerCase()] ? [[0, name.toLowerCase()]] as [number, string][] : null)
  if (!kf) return null
  const pts = kf.map(([t, vw]) => [t < 0 ? -t * Math.max(0.01, hold) : t, FORMANTS[vw]] as [number, [number, number, number]]).sort((a, b) => a[0] - b[0])
  if (pts.length === 1) return { moving: false, at: () => pts[0][1] }
  return {
    moving: true,
    at(x) {
      if (x <= pts[0][0]) return pts[0][1]
      for (let i = 1; i < pts.length; i++) {
        if (x <= pts[i][0]) {
          const [ta, A] = pts[i - 1], [tb, B] = pts[i], f = tb > ta ? (x - ta) / (tb - ta) : 1
          return [0, 1, 2].map((k) => Math.exp(Math.log(A[k]) * (1 - f) + Math.log(B[k]) * f)) as [number, number, number]
        }
      }
      return pts[pts.length - 1][1]
    },
  }
}

// ------------------------------------------------------------------------------------------ time-stretch

/** WSOLA time-stretch (waveform-similarity overlap-add; Verhelst & Roelands 1993): the output is built from 40 ms
 *  Hann-windowed grains laid every 20 ms; each grain is read from the input near position t / factor, shifted by up
 *  to +-10 ms to the offset whose start best matches (cross-correlation on the channel sum, every 2nd sample) the
 *  natural continuation of the previous grain. Pitch and formants stay; the length becomes `factor` x. */
export function wsola(chans: Float32Array[], sr: number, factor: number): Float32Array[] {
  const f = Math.max(0.25, Math.min(8, factor))
  if (Math.abs(f - 1) < 1e-6) return chans.map((c) => c.slice())
  const N = Math.round(0.04 * sr), hs = N >> 1, tol = Math.round(0.01 * sr)
  const len = chans[0].length, outLen = Math.max(1, Math.round(len * f))
  const out = chans.map(() => new Float32Array(outLen + N))
  const norm = new Float32Array(outLen + N)
  const win = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N))
  const mono = new Float32Array(len)
  for (const c of chans) for (let i = 0; i < len; i++) mono[i] += c[i] / chans.length
  let prev = 0 // input position of the previous grain
  for (let k = 0, o = 0; o < outLen; k++, o += hs) {
    const nominal = Math.round(o / f)
    let best = Math.max(0, Math.min(len - 1, nominal))
    if (k > 0) {
      // match against the continuation of the previous grain (prev + hs), over the grain's first half
      const ref = prev + hs
      let bv = -Infinity
      for (let d = -tol; d <= tol; d++) {
        const p = nominal + d
        if (p < 0 || p + hs >= len || ref + hs >= len) continue
        let s = 0
        for (let i = 0; i < hs; i += 2) s += mono[p + i] * mono[ref + i]
        if (s > bv) { bv = s; best = p }
      }
    }
    for (let c = 0; c < chans.length; c++) { const x = chans[c], y = out[c]; for (let i = 0; i < N && best + i < len; i++) y[o + i] += x[best + i] * win[i] }
    for (let i = 0; i < N; i++) norm[o + i] += win[i]
    prev = best
  }
  return out.map((y) => { const r = new Float32Array(outLen); for (let i = 0; i < outLen; i++) r[i] = norm[i] > 0.1 ? y[i] / norm[i] : y[i]; return r })
}
