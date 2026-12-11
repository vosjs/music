// accord's own effects for the voice engine (browser side): automation helpers, EQ, saturation,
// compressor (AudioWorklet), modulation effects (tremolo, phaser, chorus, auto-pan), stereo width and
// bass-mono, wow/flutter, tape stop / stutter edits, typed reverb IRs. Used per voice and per bus
// (src/voice/engine.ts). Documented in docs/engine-extensions.md.

/** a control value: a number, or a lane of values every `dt` seconds from the voice onset / t = 0 */
export type Lane = { lane: number[]; dt: number }
export const isLane = (x: any): x is Lane => !!x && typeof x === 'object' && Array.isArray(x.lane)
export const first = (x: any): number => (isLane(x) ? x.lane[0] : Number(x))

/** set a param from a number or a lane starting at t0 (map converts units) */
export function setParam(p: AudioParam, x: any, t0: number, map: (y: number) => number = (y) => y) {
  if (isLane(x)) {
    const c = Float32Array.from(x.lane, (y) => map(y))
    p.value = c[0]
    if (c.length > 1) p.setValueCurveAtTime(c, t0, (c.length - 1) * x.dt)
  } else p.value = map(Number(x))
}

export const dbToGain = (d: number) => 10 ** (d / 20)
/** Butterworth Q for Web Audio lowpass/highpass biquads, whose Q is in dB: 20 log10(1/sqrt 2). (Q = SQRT1_2
 *  gives +0.7 dB at the corner instead of -3 dB: dsp-core.md section 9.) */
export const BUTTERWORTH_Q = -3.0103
/** latency of Chrome's WaveShaperNode oversampling, in samples (measured: an impulse comes out 128 samples late
 *  with '2x' and 192 with '4x', at 44.1 and 48 kHz). Parallel clean paths must be delayed by it. */
export const OS_LATENCY: Record<OverSampleType, number> = { none: 0, '2x': 128, '4x': 192 }
const osDelay = (ctx: BaseAudioContext) => { const d = ctx.createDelay(0.01); d.delayTime.value = OS_LATENCY['4x'] / ctx.sampleRate; return d }

// -------------------------------------------------------------------------------- worklets

export const WORKLETS = `
class Coarse extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'coarse', defaultValue: 1, minValue: 1 }] }
  constructor() { super(); this.n = 0; this.h = [0, 0] }
  process(inputs, outputs, params) {
    const inp = inputs[0], out = outputs[0], c = Math.max(1, Math.round(params.coarse[0]))
    if (!inp.length) return false
    for (let i = 0; i < out[0].length; i++) {
      if (this.n % c === 0) for (let ch = 0; ch < out.length; ch++) this.h[ch] = (inp[ch] ?? inp[0])[i]
      for (let ch = 0; ch < out.length; ch++) out[ch][i] = this.h[ch]
      this.n++
    }
    return true
  }
}
registerProcessor('voice-coarse', Coarse)

// feed-forward compressor: peak detector on the key (input 1, or the main input), soft knee,
// attack/release smoothing of the gain reduction in dB, makeup, parallel mix. A node made with a second
// output writes the gain it applies there (a stem render reads it)
class Comp extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'threshold', defaultValue: -18 }, { name: 'ratio', defaultValue: 2, minValue: 1 },
      { name: 'attack', defaultValue: 0.01, minValue: 0.00005 }, { name: 'release', defaultValue: 0.15, minValue: 0.001 },
      { name: 'knee', defaultValue: 6, minValue: 0 }, { name: 'makeup', defaultValue: 0 }, { name: 'mix', defaultValue: 1 },
    ]
  }
  constructor() { super(); this.env = 0 }
  process(inputs, outputs, p) {
    const inp = inputs[0], out = outputs[0]
    const key = inputs[1] && inputs[1].length ? inputs[1] : inp
    const tap = outputs[1] ? outputs[1][0] : null
    const n = out[0].length
    const at = (a, i) => (a.length > 1 ? a[i] : a[0])
    for (let i = 0; i < n; i++) {
      let k = 0
      for (let c = 0; c < key.length; c++) k = Math.max(k, Math.abs(key[c][i]))
      const T = at(p.threshold, i), R = at(p.ratio, i), K = at(p.knee, i)
      const x = 20 * Math.log10(k + 1e-12), over = x - T
      let gr = 0
      if (2 * over <= -K) gr = 0
      else if (K > 0 && 2 * Math.abs(over) <= K) gr = ((1 / R - 1) * (over + K / 2) ** 2) / (2 * K)
      else gr = (1 / R - 1) * over
      const tc = gr < this.env ? at(p.attack, i) : at(p.release, i)
      const coef = Math.exp(-1 / (tc * sampleRate))
      this.env = gr + coef * (this.env - gr)
      const g = Math.pow(10, (this.env + at(p.makeup, i)) / 20)
      const m = at(p.mix, i)
      const gg = m * g + (1 - m)
      for (let c = 0; c < out.length; c++) { const s = inp.length ? (inp[c] ?? inp[0])[i] : 0; out[c][i] = s * gg }
      if (tap) tap[i] = gg
    }
    return true
  }
}
registerProcessor('accord-comp', Comp)
`

// -------------------------------------------------------------------------------- building blocks

type Params = Record<string, any>
const has = (P: Params, k: string) => P[k] !== undefined && P[k] !== null && !(typeof P[k] === 'number' && Number.isNaN(P[k]))

/** peaking / shelf / notch EQ from the shared control names (per voice and per bus) */
export function eqStages(ctx: BaseAudioContext, P: Params, t0: number): AudioNode[] {
  const out: AudioNode[] = []
  const add = (type: BiquadFilterType, f: any, g: any, q: any) => {
    const b = ctx.createBiquadFilter()
    b.type = type
    setParam(b.frequency, f, t0)
    if (g !== undefined) setParam(b.gain, g, t0)
    if (q !== undefined) setParam(b.Q, q, t0)
    out.push(b)
  }
  if (has(P, 'lshelf')) add('lowshelf', P.lshelf, P.lshelfdb ?? 0, undefined)
  if (has(P, 'peak')) add('peaking', P.peak, P.peakdb ?? 0, P.peakq ?? 1)
  if (has(P, 'peak2')) add('peaking', P.peak2, P.peak2db ?? 0, P.peak2q ?? 1)
  if (has(P, 'hshelf')) add('highshelf', P.hshelf, P.hshelfdb ?? 0, undefined)
  if (has(P, 'notch')) add('notch', P.notch, undefined, P.notchq ?? 2)
  return out
}

/** Linkwitz-Riley 24 dB/oct pair */
function lr4(ctx: BaseAudioContext, type: 'lowpass' | 'highpass', f: any, t0 = 0): [AudioNode, AudioNode] {
  const a = ctx.createBiquadFilter(), b = ctx.createBiquadFilter()
  for (const x of [a, b]) { x.type = type; x.Q.value = BUTTERWORTH_Q; setParam(x.frequency, f, t0) }
  a.connect(b)
  return [a, b]
}

const satCurves = new Map<string, Float32Array>()
const SAT_K = 16
function satCurve(type: string): Float32Array {
  if (!satCurves.has(type)) {
    const n = 16385, c = new Float32Array(n)
    const b = 0.35, slope = 1 - Math.tanh(b) ** 2
    for (let i = 0; i < n; i++) {
      const x = ((i / (n - 1)) * 2 - 1) * SAT_K
      c[i] = type === 'tube' ? (Math.tanh(x + b) - Math.tanh(b)) / slope : type === 'hard' ? Math.max(-1, Math.min(1, x)) : Math.tanh(x)
    }
    satCurves.set(type, c)
  }
  return satCurves.get(type)!
}

/** saturation: drive `sat` 0..1 (= 0..24 dB into a soft clipper, level-compensated for small signals),
 *  `satmix` dry/wet, `sattype` tape | tube | hard, `satsub` Hz below which the signal stays clean (0 = off) */
export function saturation(ctx: BaseAudioContext, input: AudioNode, P: Params, t0 = 0): AudioNode {
  const sum = ctx.createGain()
  const sub = has(P, 'satsub') ? Number(first(P.satsub)) : 100
  let hi: AudioNode = input
  if (sub > 0) {
    const [la, lb] = lr4(ctx, 'lowpass', sub)
    const [ha, hb] = lr4(ctx, 'highpass', sub)
    // the clean band waits for the oversampled shaper (else the bands comb at the crossover: -10 dB at satsub)
    const dl = osDelay(ctx)
    input.connect(la); lb.connect(dl); dl.connect(sum)
    input.connect(ha); hi = hb
  }
  const drive = (y: number) => dbToGain(Math.max(0, y) * 24)
  const pre = ctx.createGain(), post = ctx.createGain()
  setParam(pre.gain, P.sat, t0, (y) => drive(y) / SAT_K)
  setParam(post.gain, P.sat, t0, (y) => 1 / drive(y))
  const ws = ctx.createWaveShaper()
  ws.curve = satCurve(String(P.sattype ?? 'tape')) as Float32Array<ArrayBuffer>
  ws.oversample = '4x'
  hi.connect(pre); pre.connect(ws); ws.connect(post)
  let wetOut: AudioNode = post
  if (String(P.sattype) === 'tube') {
    const dc = ctx.createBiquadFilter(); dc.type = 'highpass'; dc.frequency.value = 8; dc.Q.value = BUTTERWORTH_Q
    post.connect(dc); wetOut = dc
  }
  const mix = has(P, 'satmix') ? P.satmix : 1
  const wetG = ctx.createGain(), dryG = ctx.createGain()
  setParam(wetG.gain, mix, t0, (m) => m)
  setParam(dryG.gain, mix, t0, (m) => 1 - m)
  wetOut.connect(wetG); wetG.connect(sum)
  const dd = osDelay(ctx)
  hi.connect(dd); dd.connect(dryG); dryG.connect(sum)
  return sum
}

/** compressor worklet: comp = threshold dB; ratio, attack, release (s), knee (dB), makeup (dB), compmix;
 *  key = a node feeding the detector (sidechain), optionally high-passed at schpf Hz;
 *  tap = the node gets a second output, mono, that carries the gain it applies (a held stem render) */
export function compressor(ctx: BaseAudioContext, input: AudioNode, P: Params, key?: AudioNode, t0 = 0, tap = false): AudioNode {
  const w = new AudioWorkletNode(ctx, 'accord-comp', tap ? { numberOfInputs: 2, numberOfOutputs: 2, outputChannelCount: [2, 1] } : { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [2] })
  const prm = (n: string) => w.parameters.get(n)!
  setParam(prm('threshold'), P.comp, t0)
  if (has(P, 'ratio')) setParam(prm('ratio'), P.ratio, t0)
  if (has(P, 'compattack')) setParam(prm('attack'), P.compattack, t0)
  if (has(P, 'comprelease')) setParam(prm('release'), P.comprelease, t0)
  if (has(P, 'knee')) setParam(prm('knee'), P.knee, t0)
  if (has(P, 'makeup')) setParam(prm('makeup'), P.makeup, t0)
  if (has(P, 'compmix')) setParam(prm('mix'), P.compmix, t0)
  input.connect(w, 0, 0)
  let k: AudioNode | undefined = key
  if (has(P, 'schpf')) {
    const [a, b] = lr4(ctx, 'highpass', P.schpf)
    ;(key ?? input).connect(a)
    k = b
  }
  if (k) k.connect(w, 0, 1)
  return w
}

// -------------------------------------------------------------------------------- modulation

const tremBufs = new Map<string, AudioBuffer>()
/** one period of the tremolo gain curve (1 s long; play at playbackRate = rate Hz). Measured law
 *  (Strudel, black box): gain = (1 - min(d,1)) + min(d,1) * min(1, max(d,1) * u)^1.5, u = the shape (0..1). */
function tremBuffer(ctx: BaseAudioContext, shape: string, skew: number, depth: number): AudioBuffer {
  const key = `${shape}|${skew}|${depth}|${ctx.sampleRate}`
  if (!tremBufs.has(key)) {
    const n = ctx.sampleRate, buf = ctx.createBuffer(1, n, ctx.sampleRate), x = buf.getChannelData(0)
    const d1 = Math.min(depth, 1), d2 = Math.max(depth, 1)
    for (let i = 0; i < n; i++) {
      const ph = i / n
      let u: number
      if (shape === 'sine') u = (1 - Math.cos(2 * Math.PI * ph)) / 2
      else if (shape === 'saw') u = 1 - ph
      else if (shape === 'tri') u = ph < skew ? ph / Math.max(1e-6, skew) : (1 - ph) / Math.max(1e-6, 1 - skew)
      else if (shape === 'square') u = ph < skew ? 1 : 0
      else u = ph // 'ramp' (measured default: rises over the period, then drops)
      x[i] = 1 - d1 + d1 * Math.min(1, d2 * u) ** 1.5
    }
    tremBufs.set(key, buf)
  }
  return tremBufs.get(key)!
}

/** modulation effects in Strudel's order around pan: tremolo, (pan / autopan), phaser, chorus.
 *  Returns the new head. `prePan` runs before pan, `postPan` after. */
export function tremolo(ctx: BaseAudioContext, head: AudioNode, P: Params, t0: number, stop: number, cps: number): AudioNode {
  const rateLane = has(P, 'tremolo') ? P.tremolo : undefined
  const rate = rateLane !== undefined ? rateLane : cps / Math.max(1e-6, Number(first(P.tremolosync)))
  const g = ctx.createGain()
  g.gain.value = 0
  const src = ctx.createBufferSource()
  src.buffer = tremBuffer(ctx, String(P.tremoloshape ?? 'ramp'), Number(first(P.tremoloskew ?? 0.5)), Number(first(P.tremolodepth ?? 1)))
  src.loop = true
  setParam(src.playbackRate, rate, t0, (y) => Math.max(0, y))
  const ph = Number(first(P.tremolophase ?? 0))
  src.connect(g.gain)
  src.start(t0, ((ph % 1) + 1) % 1)
  src.stop(stop)
  head.connect(g)
  return g
}

export function phaser(ctx: BaseAudioContext, head: AudioNode, P: Params, t0: number, stop: number): AudioNode {
  const center = Number(first(P.phasercenter ?? 1000))
  const sweep = Number(first(P.phasersweep ?? 2000))
  const depth = has(P, 'phaserdepth') ? P.phaserdepth : 0.75
  const lfo = ctx.createOscillator()
  setParam(lfo.frequency, P.phaser, t0, (y) => Math.max(0, y))
  const amt = ctx.createGain()
  amt.gain.value = Math.min(sweep / 2, center - 20)
  lfo.connect(amt)
  let x: AudioNode = head
  for (let i = 0; i < 4; i++) {
    const ap = ctx.createBiquadFilter()
    ap.type = 'allpass'
    ap.frequency.value = center
    ap.Q.value = 0.5
    amt.connect(ap.frequency)
    x.connect(ap)
    x = ap
  }
  const out = ctx.createGain(), wet = ctx.createGain(), dry = ctx.createGain()
  setParam(wet.gain, depth, t0, (d) => d / 2)
  setParam(dry.gain, depth, t0, (d) => 1 - d / 2)
  x.connect(wet); wet.connect(out)
  head.connect(dry); dry.connect(out)
  lfo.start(t0); lfo.stop(stop)
  return out
}

/** Juno-60 chorus modes (`chorustype`), measured values from docs/research/synth-engines/sound-design-practice.md
 *  2.2: LFO rate (Hz), delay range (ms), LFO shape, whether R's modulation is inverted (stereo) */
export const JUNO_CHORUS: Record<string, { rate: number; min: number; max: number; shape: OscillatorType; stereo: boolean }> = {
  juno1: { rate: 0.513, min: 1.66, max: 5.35, shape: 'triangle', stereo: true },
  juno2: { rate: 0.863, min: 1.66, max: 5.35, shape: 'triangle', stereo: true },
  juno12: { rate: 9.75, min: 3.3, max: 3.7, shape: 'sine', stereo: false },
}
/** BBD path: wet level re dry (Tylman: -1.6 dB), anti-alias / reconstruction low-pass (2-pole each, Hz), and the
 *  drive of the mild tanh at the BBD input (no compander in the Juno) */
export const BBD = { wetDb: -1.6, lp: 9000, drive: 0.15 }

/** Juno-60 style BBD chorus (accord, `chorustype("juno1" | "juno2" | "juno12")`): mono sum -> 12 dB low-pass ->
 *  mild saturation -> two modulated delays (one per channel) -> 12 dB low-pass; out = dry + wet per channel,
 *  wet -1.6 dB re dry at chorus 1, dry and wet trimmed together by 1/sqrt(1 + wet^2). `chorusrate` overrides the
 *  mode's rate. */
function bbdChorus(ctx: BaseAudioContext, head: AudioNode, P: Params, t0: number, stop: number): AudioNode {
  const m = JUNO_CHORUS[String(P.chorustype)]
  const out = ctx.createGain()
  const merger = ctx.createChannelMerger(2)
  const mono = ctx.createGain()
  mono.channelCount = 1; mono.channelCountMode = 'explicit'
  head.connect(mono)
  let h: AudioNode = mono
  const lp = () => { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = BBD.lp; f.Q.value = BUTTERWORTH_Q; return f }
  const pre = lp(); h.connect(pre); h = pre
  h = softClip(ctx, h, BBD.drive)
  const lfo = ctx.createOscillator()
  lfo.type = m.shape
  lfo.frequency.value = has(P, 'chorusrate') ? Number(first(P.chorusrate)) : m.rate
  // the two 2-pole low-passes delay the wet path by sqrt 2 / (2 pi fc) each: subtracted so the sweep is the measured one
  const centre = (m.min + m.max) / 2000 - (2 * Math.SQRT2) / (2 * Math.PI * BBD.lp), depth = (m.max - m.min) / 2000
  for (const [ch, sign] of [[0, 1], [1, m.stereo ? -1 : 1]] as const) {
    const d = ctx.createDelay(0.05)
    d.delayTime.value = centre
    const g = ctx.createGain()
    g.gain.value = sign * depth
    lfo.connect(g); g.connect(d.delayTime)
    h.connect(d)
    const post = lp()
    d.connect(post); post.connect(merger, 0, ch)
  }
  const wet = ctx.createGain(), dry = ctx.createGain()
  const w = dbToGain(BBD.wetDb)
  setParam(wet.gain, P.chorus, t0, (x) => (x * w) / Math.sqrt(1 + (x * w) ** 2))
  setParam(dry.gain, P.chorus, t0, (x) => 1 / Math.sqrt(1 + (x * w) ** 2))
  merger.connect(wet); wet.connect(out)
  head.connect(dry); dry.connect(out)
  lfo.start(t0); lfo.stop(stop)
  return out
}

/** Juno-style stereo chorus: two modulated delays (L/R LFOs in antiphase); chorus = mix 0..1 */
export function chorus(ctx: BaseAudioContext, head: AudioNode, P: Params, t0: number, stop: number): AudioNode {
  if (has(P, 'chorustype') && JUNO_CHORUS[String(P.chorustype)]) return bbdChorus(ctx, head, P, t0, stop)
  const rate = has(P, 'chorusrate') ? P.chorusrate : 0.6
  const depth = Number(first(P.chorusdepth ?? 2)) / 1000
  const base = Number(first(P.chorusdelay ?? 8)) / 1000
  const out = ctx.createGain()
  const merger = ctx.createChannelMerger(2)
  const mono = ctx.createGain()
  mono.channelCount = 1; mono.channelCountMode = 'explicit'
  head.connect(mono)
  const lfo = ctx.createOscillator()
  lfo.type = 'triangle'
  setParam(lfo.frequency, rate, t0)
  for (const [ch, sign] of [[0, 1], [1, -1]] as const) {
    const d = ctx.createDelay(0.1)
    d.delayTime.value = base
    const g = ctx.createGain()
    g.gain.value = sign * depth
    lfo.connect(g); g.connect(d.delayTime)
    mono.connect(d)
    d.connect(merger, 0, ch)
  }
  const wet = ctx.createGain(), dry = ctx.createGain()
  setParam(wet.gain, P.chorus, t0, (m) => m / 2)
  setParam(dry.gain, P.chorus, t0, (m) => 1 - m / 2)
  merger.connect(wet); wet.connect(out)
  head.connect(dry); dry.connect(out)
  lfo.start(t0); lfo.stop(stop)
  return out
}

/** auto-pan on a StereoPannerNode (sine, `autopan` Hz, `autopandepth` 0..1 of a full L-R swing) */
export function autopan(ctx: BaseAudioContext, pn: StereoPannerNode, P: Params, t0: number, stop: number) {
  const lfo = ctx.createOscillator()
  setParam(lfo.frequency, P.autopan, t0, (y) => Math.max(0, y))
  const g = ctx.createGain()
  setParam(g.gain, P.autopandepth ?? 1, t0)
  lfo.connect(g); g.connect(pn.pan)
  lfo.start(t0); lfo.stop(stop)
}

// -------------------------------------------------------------------------------- stereo

/** mid/side width (0 = mono, 1 = unchanged, 2 = twice the side) and bass-mono below `monobass` Hz */
export function width(ctx: BaseAudioContext, input: AudioNode, P: Params): AudioNode {
  const sp = ctx.createChannelSplitter(2)
  const pre = ctx.createGain()
  pre.channelCount = 2; pre.channelCountMode = 'explicit'
  input.connect(pre); pre.connect(sp)
  const mid = ctx.createGain(), side = ctx.createGain()
  const l2m = ctx.createGain(), r2m = ctx.createGain(), l2s = ctx.createGain(), r2s = ctx.createGain()
  l2m.gain.value = 0.5; r2m.gain.value = 0.5; l2s.gain.value = 0.5; r2s.gain.value = -0.5
  sp.connect(l2m, 0); sp.connect(r2m, 1); sp.connect(l2s, 0); sp.connect(r2s, 1)
  l2m.connect(mid); r2m.connect(mid); l2s.connect(side); r2s.connect(side)
  for (const n of [mid, side]) { n.channelCount = 1; n.channelCountMode = 'explicit' }
  const sw = ctx.createGain()
  setParam(sw.gain, has(P, 'width') ? P.width : 1, 0, (y) => Math.max(0, y))
  let s: AudioNode = side
  if (has(P, 'monobass') && Number(first(P.monobass)) > 0) {
    const [a, b] = lr4(ctx, 'highpass', P.monobass)
    side.connect(a); s = b
  }
  s.connect(sw)
  const merger = ctx.createChannelMerger(2)
  const sneg = ctx.createGain()
  sneg.gain.value = -1
  sw.connect(sneg)
  mid.connect(merger, 0, 0); sw.connect(merger, 0, 0)
  mid.connect(merger, 0, 1); sneg.connect(merger, 0, 1)
  return merger
}

// -------------------------------------------------------------------------------- tape

/** wow (slow, sine + smooth random) and flutter (fast) as pitch depth in cents, on a modulated delay */
export function wowFlutter(ctx: BaseAudioContext, input: AudioNode, P: Params, seconds: number, rnd: () => number): AudioNode {
  const wow = Number(first(P.wow ?? 0)), wr = Number(first(P.wowrate ?? 0.5))
  const fl = Number(first(P.flutter ?? 0)), fr = Number(first(P.flutterrate ?? 6))
  // pitch ratio deviation = -d'(t); for d = A sin(2 pi f t): peak cents ~ 1731 * 2 pi f A
  const amp = (c: number, f: number) => c / 1731 / (2 * Math.PI * Math.max(0.01, f))
  const Aw = amp(wow, wr), Af = amp(fl, fr)
  const base = Aw * 1.6 + Af + 0.002
  const d = ctx.createDelay(Math.max(0.05, base * 2 + 0.01))
  const rate = 500, n = Math.max(2, Math.ceil(seconds * rate) + 1)
  const curve = new Float32Array(n)
  // smooth random: cosine-interpolated values every 1/wr s
  const knots = Array.from({ length: Math.ceil(seconds * wr) + 3 }, () => rnd() * 2 - 1)
  const p1 = rnd() * 2 * Math.PI, p2 = rnd() * 2 * Math.PI
  for (let i = 0; i < n; i++) {
    const t = i / rate
    const k = t * wr, j = Math.floor(k), fr2 = (1 - Math.cos(Math.PI * (k - j))) / 2
    const noise = knots[j] * (1 - fr2) + knots[j + 1] * fr2
    curve[i] = base + Aw * (0.6 * Math.sin(2 * Math.PI * wr * t + p1) + 0.4 * noise) + Af * Math.sin(2 * Math.PI * fr * t + p2)
  }
  d.delayTime.value = curve[0]
  d.delayTime.setValueCurveAtTime(curve, 0, (n - 1) / rate)
  input.connect(d)
  return d
}

export interface TapeStop { at: number; len: number; curve?: number }
export interface Stutter { at: number; len: number; count?: number; gate?: number; pitch?: number; decay?: number }

/** tape stops (rate 1 -> 0 over len, pitch following) and beat-repeat stutters, on a delay line + gate */
export function edits(ctx: BaseAudioContext, input: AudioNode, stops: TapeStop[], stutters: Stutter[]): AudioNode {
  type Seg = { a: number; b: number; d: (t: number) => number; steps: number; gate: [number, number][] }
  const segs: Seg[] = []
  for (const s of stops) {
    const p = Math.max(0.05, Number(s.curve ?? 1))
    const len = s.len
    segs.push({
      a: s.at, b: s.at + len, steps: Math.max(2, Math.ceil(len / 0.002)),
      d: (t) => { const x = Math.min(1, (t - s.at) / len); return (t - s.at) - (len * (1 - (1 - x) ** (p + 1))) / (p + 1) },
      gate: [[s.at + len - 0.004, 1], [s.at + len - 0.0005, 0], [s.at + len + 0.0005, 0], [s.at + len + 0.003, 1]],
    })
  }
  for (const s of stutters) {
    const count = Math.max(1, Math.round(Number(s.count ?? 4)))
    const gate = Math.max(0.05, Math.min(1, Number(s.gate ?? 1)))
    const pitch = Number(s.pitch ?? 0), decay = Number(s.decay ?? 1)
    for (let i = 0; i < count; i++) {
      const a = s.at + i * s.len, r = 2 ** (-(i * pitch) / 12), lvl = decay ** i
      const g: [number, number][] = []
      if (i > 0) g.push([a, 0], [a + 0.002, lvl])
      const off = a + gate * s.len
      g.push([off - 0.003, i > 0 ? lvl : 1], [off, 0])
      if (i === count - 1 || gate < 1) g.push([a + s.len, 0])
      if (i === count - 1) g.push([a + s.len + 0.002, 1])
      segs.push({ a, b: a + s.len, steps: i === 0 && pitch === 0 ? 1 : 2, d: (t) => i * s.len + (t - a) * (1 - r), gate: g })
    }
  }
  segs.sort((x, y) => x.a - y.a)
  const maxD = Math.max(0.01, ...segs.map((s) => Math.max(s.d(s.a), s.d(s.b - 1e-6))))
  const dl = ctx.createDelay(Math.min(179, maxD + 0.05))
  const gt = ctx.createGain()
  dl.delayTime.value = 0
  let last = -1
  for (const s of segs) {
    const a = Math.max(s.a, last + 1e-5)
    dl.delayTime.setValueAtTime(s.d(s.a), a)
    for (let k = 1; k <= s.steps; k++) {
      const t = s.a + ((s.b - s.a) * k) / s.steps
      dl.delayTime.linearRampToValueAtTime(s.d(Math.min(t, s.b - 1e-6)), t - (k === s.steps ? 1e-5 : 0))
    }
    dl.delayTime.setValueAtTime(0, s.b)
    last = s.b
  }
  const gpts = segs.flatMap((s) => s.gate).sort((x, y) => x[0] - y[0])
  let gl = -1
  for (const [t, v] of gpts) {
    const tt = Math.max(t, gl + 1e-5)
    gt.gain.linearRampToValueAtTime(v, tt)
    gl = tt
  }
  input.connect(dl); dl.connect(gt)
  return gt
}

// -------------------------------------------------------------------------------- reverb types

export interface ReverbSpec { size: number; fade?: number; lp?: number; dim?: number; type?: string; gate?: number }

const TYPES: Record<string, { fade: number; lp: number; dim: number; er: [number, number, number] }> = {
  // early reflections: [count, first ms, last ms]
  room: { fade: 0.004, lp: 12000, dim: 3000, er: [10, 2, 24] },
  plate: { fade: 0.0015, lp: 16000, dim: 6000, er: [0, 0, 0] },
  hall: { fade: 0.035, lp: 9000, dim: 1500, er: [12, 9, 75] },
  chamber: { fade: 0.012, lp: 11000, dim: 2500, er: [8, 5, 40] },
}

/** typed IR (room / plate / hall / chamber, optional gate), energy-matched to the default IR of the same size */
export function typedIR(ctx: BaseAudioContext, spec: ReverbSpec, r: () => number, defaultEnergy: number): AudioBuffer {
  const sr = ctx.sampleRate
  const ty = TYPES[spec.type ?? ''] ?? { fade: 0.1, lp: 20000, dim: 2000, er: [0, 0, 0] as [number, number, number] }
  const size = Math.max(0.05, spec.size)
  const fade = spec.fade ?? ty.fade, lp = spec.lp ?? ty.lp, dim = spec.dim ?? ty.dim
  const gate = spec.gate && spec.gate > 0 ? spec.gate : 0
  const total = gate ? gate + 0.015 : 1.5 * size
  const t60 = size
  const len = Math.max(1, Math.floor(total * sr))
  const buf = ctx.createBuffer(2, len, sr)
  for (let c = 0; c < 2; c++) {
    const x = buf.getChannelData(c)
    let y1 = 0, y2 = 0
    for (let i = 0; i < len; i++) {
      const t = i / sr
      let env = (gate ? 10 ** ((-60 / 20) * (t / Math.max(t60, gate * 3))) : 10 ** ((-60 / 20) * (t / t60))) * Math.min(1, t / Math.max(1e-4, fade))
      if (gate && t > gate) env *= Math.max(0, 1 - (t - gate) / 0.01)
      const fc = lp * Math.pow(dim / lp, Math.min(1, t / t60))
      const k = 1 - Math.exp((-2 * Math.PI * Math.min(fc, sr * 0.45)) / sr)
      y1 += k * (r() * 2 - 1 - y1)
      y2 += k * (y1 - y2)
      x[i] = y2 * env
    }
    const [n, a, b] = ty.er
    for (let j = 0; j < n; j++) {
      const ms = a + (b - a) * (j / Math.max(1, n - 1)) * (0.85 + 0.3 * r())
      const i = Math.floor((ms / 1000) * sr)
      if (i < len) x[i] += (r() < 0.5 ? -1 : 1) * 0.25 * 10 ** ((-60 / 20) * ((ms / 1000) / t60)) * (1 - 0.5 * (j / n))
    }
  }
  let e = 0
  for (let c = 0; c < 2; c++) { const x = buf.getChannelData(c); for (let i = 0; i < len; i++) e += x[i] * x[i] }
  const g = Math.sqrt(defaultEnergy / Math.max(1e-12, e))
  for (let c = 0; c < 2; c++) { const x = buf.getChannelData(c); for (let i = 0; i < len; i++) x[i] *= g }
  return buf
}

export function energy(buf: AudioBuffer): number {
  let e = 0
  for (let c = 0; c < buf.numberOfChannels; c++) { const x = buf.getChannelData(c); for (let i = 0; i < x.length; i++) e += x[i] * x[i] }
  return e
}

/** shaped ADSR: like the linear one, but each segment may be curved (curve > 0: attack slow-then-fast,
 *  decay/release fast-then-slow, i.e. "exponential"; < 0 the opposite) */
export function scheduleEnvShaped(p: AudioParam, t0: number, hold: number, [a, d, s, r]: [number, number, number, number], peak: number, curves: [number, number, number]) {
  a = Math.max(a, 0.0005); d = Math.max(d, 0.0005); r = Math.max(r, 0.0005)
  const [ca, cd, cr] = curves
  const sh = (x: number, c: number) => (Math.abs(c) < 1e-6 ? x : (Math.exp(c * x) - 1) / (Math.exp(c) - 1))
  const fall = (x: number, c: number) => 1 - sh(1 - x, c) // fast-then-slow for c > 0
  const gate = (y: number) => (y < a ? sh(y / a, ca) : y < a + d ? 1 - (1 - s) * fall((y - a) / d, cd) : s)
  const end = hold + r
  const rate = 1000
  const n = Math.max(4, Math.ceil(end * rate) + 1)
  const c = new Float32Array(n)
  const v0 = gate(Math.min(hold, hold))
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * end
    c[i] = peak * (t <= hold ? gate(t) : v0 * (1 - fall(Math.min(1, (t - hold) / r), cr)))
  }
  c[n - 1] = 0
  p.value = 0
  p.setValueCurveAtTime(c, t0, end)
}

/** soft clipper with drive 0..1 (= 0..24 dB in, compensated out); used in delay feedback loops */
export function softClip(ctx: BaseAudioContext, input: AudioNode, drive: number): AudioNode {
  const g = dbToGain(Math.max(0, drive) * 24)
  const pre = ctx.createGain(), post = ctx.createGain()
  pre.gain.value = g / SAT_K
  post.gain.value = 1 / g
  const ws = ctx.createWaveShaper()
  ws.curve = satCurve('tape') as Float32Array<ArrayBuffer>
  input.connect(pre); pre.connect(ws); ws.connect(post)
  return post
}
