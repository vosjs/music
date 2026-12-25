// The voice engine: plays a Strudel-style event list ([{t, dur, value}]) in an OfflineAudioContext with
// plain Web Audio nodes. Runs in the browser (headless Chrome via src/voice/node.ts).
//
// Per event (signal chain in Strudel's documented order; this engine's extensions in brackets):
//   source (oscillator / supersaw / additive / noise / sample, + pitch env, vibrato, FM, noise mix)
//   -> amplitude envelope -> gain*velocity -> lpf -> hpf -> bpf -> vowel -> coarse -> crush -> shape
//   -> distort -> tremolo -> compressor -> pan [+autopan] -> phaser [-> chorus] -> postgain
//   -> orbit (dry [x dry] + reverb send + delay send)
// Per orbit: reverb (seeded noise IR, size from roomsize [type, pre-delay, return hp, gate]), feedback
// delay [lines, filters, ping-pong], wet and dry paths [each duckable], [bus chain from mix()], and a duck
// gain on the orbit's output that other orbits' events can pull down; all orbits -> [master chain].
// [Before voices: strum, choke groups, mono-legato chains; rendered reverse swells in sub-passes.]
// Only when their controls are set, the dubstep tools add: the voice and wavetable sources (worklets/voice.ts,
// worklets/wavetable.ts), `syllable` on the formant stage, `wshape` after distort, OTT, the clipper and a transient
// shaper after the shapers, the multi-stage phaser, comb and flanger after the phaser, mid/side (monobelow,
// widthabove) after the chorus, the same on buses, auto-sub events and `stretch` (fx2.ts); the formant morph,
// per-note LFOs and FM moves (dub.ts); and bounce() (resampling). A bus or the master can also run a drum bus after
// its transient shaper (drumbus.ts).
//
// Numbers marked CAL were measured against Strudel's own renders.

import { autopan, BUTTERWORTH_Q, chorus, OS_LATENCY, compressor, edits, energy, eqStages, first, isLane, phaser, saturation, scheduleEnvShaped, setParam, softClip, tremolo, typedIR, width, WORKLETS, wowFlutter } from './fx.ts'
import { clipper, curveOn, DUB_WORKLETS, FORMANT_DB, FORMANT_GAIN, FORMANT_Q, formantAt, formantSeq, makeLfo, ott, valueFn, type Lfo } from './dub.ts'
import { collectAnchors } from './junction.ts'
import { fromMidway } from './late.ts'
import { compilable, groupKey, sawScale, VoiceBatch, type CompiledHost } from './compiled/voice.ts'
import { COMPILED_MODULE } from './compiled/worklet.ts'
import { delaySyncSeconds } from './delaysync.ts'
import { sendsOf } from '../pattern/sends.ts'
import { swellKey, swellOf, swellPlace } from '../pattern/swell.ts'
import { formantShift } from './psola.ts'
import { duckCurveOf, duckHoldSeconds, duckSegments, perTarget, type DuckCurve } from './duck.ts'
import { drumbus, drumbusComp, drumbusLatency, drumbusTransient, usesDrumbus } from './drumbus.ts'
import { applyGroove, FUNK_WORKLETS, pitchMoves, rotary, usesFunk, usesRotary, usesWah, vocoder, vocoderOn, vocoderSource, wah } from './funk.ts'
import { guitaramp, guitarampLatency, usesGuitaramp } from './guitaramp.ts'
import { addAutoSub, comb, combHz, flanger, FX2_WORKLETS, msTools, newPhaser, phaserN, ringTime, syllableAt, transient, usesFx2, wshaper, wsola } from './fx2.ts'
import { ampEnvelope, envAt, midiToHz, normalize, noteToMidi, rcEnvAt, RC_END, RC_XFADE, scheduleEnvRC, subEnvelope, voicing, type Voicing, type VoicingName } from './params.ts'

export interface PlayEvent {
  t: number
  dur: number
  value: Record<string, any>
  /** index into the decoded sample buffers */
  sample?: number
  /** MIDI note of the sample at rate 1 (pitched sounds) */
  root?: number
  loop?: [number, number]
  soundfont?: boolean
  trim?: number
  /** a registered source model plays this event (set by node.ts, ship sample set only: 'modal', 'pluck') */
  model?: string
  /** A stem render: the event is built whole and is not heard. It still takes its turn in everything the
   *  events share (the random draws, voice numbers, choke groups, the ducks it keys, the delay line's
   *  settings), so the events that are heard sound exactly as they do in the full render. Where a bus or the
   *  master has a compressor, it also still drives that compressor: the stem gets the gain the full mix gets. */
  mute?: boolean
  /** A split render (renderEngine's `split`): the stem this event belongs to, 0 to stems - 1. Left out, the
   *  event is in the mix and in no stem. */
  stem?: number
  /** resampling: this event plays the rendered bounce of that name (set by the node side) */
  bounce?: string
  /** the section stacker (section(n), set by the node side): this copy's level factor, 1/sqrt(n) */
  sec?: number
  /** the section stacker: this copy's place, a balance after the note's pan, -1 (left) to 1 (right), power kept */
  secbal?: number
  /** roomtype("ir"): index into the decoded buffers of the recorded IR this event's reverb plays */
  ir?: number
  /** vocoder("name"): index into the decoded buffers of the sample that modulates this note's vocoder */
  voc?: number
}
/** a bounce(): events rendered to a buffer before the piece, played by events whose `bounce` is its name */
export interface BounceInput { name: string; seconds: number; events: PlayEvent[]; fx?: Record<string, any> }

/** A reverse swell as it was rendered: where it lands (seconds), how long it sounds, and how far its level
 *  rises from its first quarter to its last (dB: under 0 it falls). */
export interface SwellHeard { at: number; seconds: number; riseDb: number }

export interface EngineInput {
  seconds: number
  sampleRate: number
  events: PlayEvent[]
  /** cycles per second (Strudel's tempo); needed for unit "c" samples */
  cps: number
  seed: number
  /** calibration overrides (dev only) */
  cal?: Partial<typeof CAL>
  /** bus / master settings (piece.automation(): mix() and master()) */
  mix?: MixInput
  /** the recorded room of a bus that plays one (mix(9, { room, roomtype: 'ir' })): an index into the decoded buffers */
  rooms?: Record<number, number>
  /** 'plain' (default; Strudel's law, the calibration) or 'vos' (ship set: the voice-core defaults:
   *  free-running phase, analog tolerance and drift, RC envelopes, key
   *  tracking and velocity routings, VCA warmth, oversampled shapers, mono voice steal) */
  voicing?: VoicingName
  /** resampling: rendered in order before the piece; a bounce may play earlier bounces */
  bounces?: BounceInput[]
  /** play the notes the voice kernel can play (compiled/voice.ts: the supersaw) as compiled voices, one worklet
   *  node for a window of a bus, in place of a graph of nodes a note. Off by default: the node graph is the
   *  reference the goldens hold. */
  compiled?: boolean
  /** Keep a voice silent until its note starts. As the graph stands, a voice's envelope gain is 1 until the note's
   *  start sets it to 0, and a free-running oscillator (the vos voicing) starts up to a period before that, so every
   *  such note is preceded by up to a period of its oscillators at full level. Off by default: the goldens hold
   *  the graph as it is, and closing this is a change of its own. */
  quietBefore?: boolean
  /** told of each reverse swell as it is rendered. It measures and changes nothing. */
  onSwell?: (swell: SwellHeard) => void
}
export interface MixInput { buses?: Record<number, Record<string, any>>; master?: Record<string, any> }

/** A piece played in a running context instead of rendered (src/live/play.ts). The pass builds its buses and
 *  its master in `ctx`, ends on `out`, and builds its voices a stretch ahead of the context's clock, on a timer.
 *  Piece time is shifted: `begin` says the context time at which a piece time sounds, and nothing before that
 *  piece time is played but the notes that are still sounding there, picked up where they are (`chase`). */
export interface LiveRun {
  /** the running context the pass plays in, or an offline one it is rendered ahead in (src/live/ahead.ts) */
  ctx: BaseAudioContext
  /** where the pass's master ends */
  out: AudioNode
  /** the worklet modules `ctx` already has (one set for the context: a module is added once) */
  modules: Set<string>
  /** called once, when every module is in and with nothing awaited after it: piece time `from` sounds at
   *  context time `at`, and nothing at or after piece time `until` is played (the piece's end when not given).
   *  `chase`: a note that began before `from` and still sounds there is picked up part way through (late.ts), and
   *  it, and any note held past `until`, ends at `until`, where the next round begins. A set of stems in place
   *  of true picks up the held notes of those stems alone (the pass takes them over from one that still rings). */
  begin: () => { at: number; from: number; until?: number; chase?: boolean | Set<number> }
  /** A voice's way into its buses passes through `gate`, a gain of the caller's to hold open or shut: `stem`
   *  is the stem its event belongs to. `ungate` is told the nodes of a voice that is let go. */
  gate?: (stem: number | undefined, gate: GainNode) => void
  ungate?: (nodes: AudioNode[]) => void
  /** Call `tick` again and again while the pass builds, about fifty times a second, and answer the way to stop.
   *  A timer of the page's when not given. A browser runs a hidden page's timers once a second, so a player
   *  gives the audio thread's own clock (src/live/clock.ts). */
  every?: (tick: () => void) => () => void
  /** how far ahead of the clock a stretch is built, seconds (LIVE_AHEAD when not given). It is read at every
   *  tick, so a player builds further ahead once its ticks have come late. */
  ahead?: () => number
  /** set by the pass. Stop building: nothing that starts at or after the context time it answers is played
   *  by this pass (what already sounds rings out). It first builds what is due, and on to `ahead` seconds
   *  past the clock, so the time it answers is at least that far off: the room whoever takes over needs. */
  halt?: (ahead?: number) => number
  /** set by the pass: the context time its voices are built up to */
  built?: () => number
  /** the pass has built its last voice */
  onEnd?: () => void
}
/** how long a stretch of a live pass is, and how far ahead of the clock a stretch is built, seconds */
export const LIVE_WINDOW = 0.125
export const LIVE_AHEAD = 0.2
/** How long a window of an offline render is, and how long after its end a voice is let go, seconds. A voice that is
 *  over is let go when the next window is built, so both say how much finished work the render still carries. */
const RENDER_WINDOW = 0.25
const RENDER_KEEP = 0.1
/** how far ahead of the clock a note of a live pass is set when its own time has passed, seconds */
export const LATE_LEAD = 0.02
/** the oldest note a live pass picks up part way through, seconds, and how long it and a note let go take to open
 *  or shut */
const LATE_MAX = 60, LATE_FADE = 0.012

/** A stretch of a split render, handed over while the render runs: `frames` frames from frame `start`, for
 *  every layer that sounded in it. Layer 0 is the whole mix; layer k is stem k - 1. A layer left out was
 *  silent over the stretch. The arrays are the receiver's to keep. */
export interface SplitChunk { start: number; frames: number; layers: { layer: number; channels: [Float32Array, Float32Array] }[] }
/** A split render: ONE pass that gives the mix and each stem's own sound, a stretch at a time and in order.
 *  A stem is what a stem render gives (events muted but for the stem's): its own twin of every bus it plays
 *  on and of the master chain, with a compressor's gain taken from the full mix's. `onChunk` may answer a
 *  promise, and the render waits for it. The audio the render returns is the mix, as without a split. */
export interface Split { stems: number; onChunk: (chunk: SplitChunk) => void | Promise<void> }
/** the frames between two stretches of a split render: the most an AnalyserNode holds (0.68 s at 48 kHz) */
export const SPLIT_FRAMES = 32768

/** Calibrated constants. */
export const CAL = {
  /** oscillator peak level at gain 1 */
  oscLevel: 0.3,
  /** default gain when none is set */
  gain: 0.8,
  /** pink / brown noise rms relative to white (white is uniform in [-1, 1]) */
  pinkRms: 0.196,
  brownRms: 0.058,
  /** crackle: impulse probability per sample = density * 0.01 (default density measured ~14 clicks/s) */
  crackleDensity: 0.03,
  /** default filter Q values */
  lpq: 1,
  hpq: 1,
  bpq: 1,
  /** filter envelope: default ADSR when only lpenv is set, and the depth law */
  fenv: [0.005, 0.14, 0, 0.1] as [number, number, number, number],
  /** pitch envelope default (when only penv is set): attack 0.2 */
  penv: [0.2, 0.001, 1, 0.01] as [number, number, number, number],
  vibmod: 0.5,
  fmh: 1,
  /** samples: default gain 0.8 like synths, no osc level */
  sampleLevel: 1,
  soundfontLevel: 0.3,
  unitCps: 1,
  /** reverb */
  roomsize: 2,
  roomLevel: 0.013,
  roomFade: 0.1,
  roomLp: 20000,
  roomDim: 2000,
  /** delay */
  delaytime: 0.25,
  delayfeedback: 0.5,
  delayLevel: 1,
  /** ducking */
  duckdepth: 1,
  duckattack: 0.1,
  duckonset: 0.003,
  /** minimum fall time and the latency Strudel's offline render shows before a duck starts */
  duckonsetMin: 0.006,
  duckDelay: 0.004,
  /** reverb on/off. Strudel's offline renderer generates its reverb IR asynchronously: renders with few
   *  events start before it exists and come out dry */
  reverb: true,
  /** shape: pre/post gain law */
  shapePost: 1,
  /** vowel: level trim on top of the fitted formant gains (measured on a sawtooth) */
  vowelGain: 1.147,
  distortPost: 1,
}

// ------------------------------------------------------------------------------------------------
// Hook for worklet filters.
// Every lpf / hpf / bpf stage of a voice is built by buildFilterStage(). With no registered model for the
// event's `ftype` it returns Strudel's biquads ('12db': one, '24db': two in series, Q = the piece's
// resonance). A model registered under an ftype name (e.g. 'ladder') replaces them: it returns its input and
// output nodes and the AudioParam(s) carrying cutoff in Hz. The engine then schedules everything that moves
// the cutoff (static value, lane, filter envelope, and the key tracking / velocity / per-voice offsets of the
// vos voicing) onto those params, exactly as it does for the biquads' `frequency`.

export interface FilterStageSpec {
  type: 'lowpass' | 'highpass' | 'bandpass'
  /** the event's ftype: '12db' (default), '24db', or a registered model name ('bandpass' always gets '12db') */
  ftype: string
  /** resonance as written (lpq / hpq / bpq, or the CAL default): number or lane; biquad Q (dB for LP/HP) */
  q: any
  /** the event's whole (normalized) control set: models read their own controls from it (drive, res, ...) */
  v: Record<string, any>
  /** voice onset and the time the voice is stopped (s, context time) */
  t0: number
  stopAt: number
  sampleRate: number
  /** channels of the voice's signal at the filter (2 for supersaw, jpsaw and stereo samples), so a worklet keeps mono mono */
  channels?: number
}
export interface FilterStage {
  input: AudioNode
  output: AudioNode
  /** cutoff params in Hz; the engine automates every one of them */
  frequency: AudioParam[]
}
export interface FilterModel {
  /** AudioWorklet module source (JS text, registerProcessor(...)); added once per render when an event uses the model */
  module?: string
  /** true: the model applies `drive` itself, so the engine skips its own pre-filter drive stage */
  ownsDrive?: boolean
  build(ctx: BaseAudioContext, spec: FilterStageSpec): FilterStage
}
const FILTER_MODELS = new Map<string, FilterModel>()
/** register a filter model under an ftype name (call at module load, before rendering) */
export function registerFilterModel(name: string, model: FilterModel) { FILTER_MODELS.set(name, model) }
export const filterModel = (ftype: string) => FILTER_MODELS.get(ftype)

/** Hook for worklet oscillators: a registered model that wants an event replaces its OscillatorNode. */
export interface OscModelSpec {
  v: Record<string, any>; s: string; freq: number; t0: number; stopAt: number; seed: number; phase?: number; pwOffset?: number
  /** gate length (s), the note's per-note LFO (null when it has none), tempo */
  hold?: number; lfo?: Lfo | null; cps?: number
}
export interface OscModel {
  /** AudioWorklet module source; added once per render when an event uses the model */
  module?: string
  wants(v: Record<string, any>, s: string): boolean
  /** output plus the params the engine modulates: frequency (Hz: FM) and detune (cents: pitch env, vibrato, bends, drift) */
  build(ctx: BaseAudioContext, spec: OscModelSpec): { output: AudioNode; frequency: AudioParam[]; detune: AudioParam[]; fm?: { index: AudioParam; feedback: AudioParam }
    /** an output that skips the envelope, filters and formant stage and joins after it (voice consonants) */
    bypass?: { node: AudioNode; output: number } }
}
const OSC_MODELS: OscModel[] = []
export function registerOscModel(model: OscModel) { OSC_MODELS.push(model) }
const oscModel = (v: Record<string, any>, s: string) => OSC_MODELS.find((m) => m.wants(v, s))

/** build one filter stage: a registered model for spec.ftype, else Strudel's biquad(s) */
export function buildFilterStage(ctx: BaseAudioContext, spec: FilterStageSpec): FilterStage {
  const model = FILTER_MODELS.get(spec.ftype)
  if (model) return model.build(ctx, spec)
  // Independent biquad slopes override the shared ftype for just that edge.
  const slope = spec.type === 'highpass' ? spec.v.hpslope : spec.v.lpslope
  const steep = slope == null ? spec.ftype === '24db' || spec.ftype === '2' : Number(slope) >= 24
  const n = spec.type !== 'bandpass' && steep ? 2 : 1
  const fs: BiquadFilterNode[] = []
  for (let i = 0; i < n; i++) {
    const f = ctx.createBiquadFilter()
    f.type = spec.type
    setParam(f.Q, spec.q, spec.t0)
    if (i) fs[i - 1].connect(f)
    fs.push(f)
  }
  return { input: fs[0], output: fs[n - 1], frequency: fs.map((f) => f.frequency) }
}

// ------------------------------------------------------------------------------------------------
// Hook for source models (acoustic instruments): a worklet that makes
// the voice's sound (modal bars, plucked strings) in place of a sample or oscillator. It is played like a
// one-shot sample (sustain 1; rings for ring() seconds unless clip / release is set) and returns its detune
// params (cents), which get pitch envelope, vibrato, bend, glide and drift like any oscillator.

export interface SourceModelSpec { v: Record<string, any>; freq: number; velocity: number; t0: number; stopAt: number; sampleRate: number; seed: number }
export interface SourceModel {
  module: string
  /** natural ring length (s) of a note */
  ring(spec: { v: Record<string, any>; freq: number; velocity: number; sampleRate: number }): number
  build(ctx: BaseAudioContext, spec: SourceModelSpec): { output: AudioNode; detune: AudioParam[] }
}
const SOURCE_MODELS = new Map<string, SourceModel>()
export function registerSourceModel(name: string, model: SourceModel) { SOURCE_MODELS.set(name, model) }

// -------------------------------------------------------------------------------------------------

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---- voice core helpers

/** FNV-1a string hash */
function hash(str: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) }
  return h >>> 0
}
/** a standard normal draw from a uniform source (Box-Muller) */
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(Math.max(1e-12, r()))) * Math.cos(2 * Math.PI * r())
/** smooth value noise in [-1, 1]: uniform knots at integer x, cosine-interpolated; stateless (seeded by key) */
function valueNoise(key: number, x: number): number {
  const j = Math.floor(x), f = (1 - Math.cos(Math.PI * (x - j))) / 2
  const k = (i: number) => rng((key ^ Math.imul(i + 0x9e37, 0x85ebca6b)) >>> 0)() * 2 - 1
  return k(j) * (1 - f) + k(j + 1) * f
}

/** analog tolerance at analog = 1 (dsp-core.md 1.3 / A2 targets; scaled by `analog`) */
export const ANALOG = {
  /** static per-oscillator pitch offset SD, cents */
  cents: 1.5,
  /** slow drift: two value-noise layers (Hz, cents amplitude); within-note wander SD ~1 cent */
  drift: [[0.23, 1.6], [0.71, 0.8]] as [number, number][],
  /** per-voice cutoff SD (fraction), envelope-time SD (fraction), level SD (dB), pulse-width SD */
  cutoff: 0.04,
  env: 0.05,
  level: 0.3,
  pw: 0.015,
  /** voices per part (round robin) */
  voices: 8,
}
interface VoiceTol { key: number; cents: number[]; cut: number; env: number; lvl: number; pw: number }
function voiceTol(seed: number, part: string, voice: number, analog: number): VoiceTol {
  const key = hash(`${seed}|${part}|${voice}`)
  const r = rng(key)
  const cents = Array.from({ length: 8 }, () => gauss(r) * ANALOG.cents * analog)
  return {
    key, cents,
    cut: 2 ** (gauss(r) * Math.log2(1 + ANALOG.cutoff) * analog),
    env: 2 ** (gauss(r) * Math.log2(1 + ANALOG.env) * analog),
    lvl: gauss(r) * ANALOG.level * analog,
    pw: gauss(r) * ANALOG.pw * analog,
  }
}
/** drift of one oscillator of one voice at absolute time t (cents); continuous across that voice's notes */
const driftAt = (key: number, osc: number, t: number, analog: number) =>
  analog * ANALOG.drift.reduce((acc, [hz, c], i) => acc + c * valueNoise((key ^ Math.imul(osc * 4 + i + 1, 0x27d4eb2f)) >>> 0, t * hz), 0)

/** JP-8000 supersaw (Szabo 2010, via the published coefficients): side-saw offsets re f0, detune-knob polynomial,
 *  centre/side mix law. Numbers are facts from the thesis as published; no code was copied. */
const JP_OFFSETS = [-0.11002313, -0.06288439, -0.01952356, 0, 0.01991221, 0.06216538, 0.10745242]
const JP_DETUNE = [10028.7312891634, -50818.8652045924, 111363.4808729368, -138150.6761080548, 106649.6679158292,
  -53046.9642751875, 17019.9518580080, -3425.0836591318, 404.2703938388, -24.1878824391, 0.6717417634, 0.0030115596]
export const jpDetune = (x: number) => JP_DETUNE.reduce((acc, c) => acc * x + c, 0)
/** which side voice i of an n-saw stack sits on: -1 left, 1 right, 0 centre. `sawpan("even")`: the two voices of each
 *  detune pair go to opposite sides, sides alternate from pair to pair and an odd stack's middle voice is centred,
 *  so left and right carry the same level. Without it (the first law): even voices right, odd voices left. */
export const sawSide = (i: number, n: number, even: boolean, centre = -1): number => {
  if (!even) return i === centre ? 0 : i % 2 === 0 ? 1 : -1
  if (2 * i === n - 1) return 0
  const pair = Math.min(i, n - 1 - i), low = pair % 2 === 0 ? -1 : 1
  return 2 * i < n - 1 ? low : -low
}
export const jpMix = (m: number): [number, number] => [-0.55366 * m + 0.99785, -0.73764 * m * m + 1.2841 * m + 0.044372]

/** PWM (saw minus delayed saw) level, matched to the PeriodicWave pulse (measured) */
const PWM_LEVEL = 1

const OSC_TYPES = new Set(['sine', 'sawtooth', 'square', 'triangle', 'sin', 'saw', 'sqr', 'tri', 'pulse'])
const OSC_ALIAS: Record<string, OscillatorType> = { sin: 'sine', saw: 'sawtooth', sqr: 'square', tri: 'triangle' }
const NOISES = new Set(['white', 'pink', 'brown', 'crackle'])
export const SYNTHS = new Set([...OSC_TYPES, ...NOISES, 'supersaw', 'jpsaw', 'user',
  // the glottal voice source and the wavetable oscillator (worklets/voice.ts, worklets/wavetable.ts)
  'voice', 'wt'])

/** vowel formants: centre (Hz), gain (linear), Q, five parallel band-passes (fitted to Strudel's measured
 *  response to white noise, 1.2-1.3 dB rms error, 150 Hz - 8 kHz) */
const VOWELS: Record<string, [number[], number[], number[]]> = {
  a: [[660, 1120, 2750, 3000, 3350], [6.944, 3.242, 0.528, 0.558, 0.11], [70, 72.7, 113.3, 142.9, 121.5]],
  e: [[440, 1800, 2700, 3000, 3300], [6.071, 1.594, 0.903, 1.006, 0.698], [53.5, 80.5, 89.7, 150.8, 105.9]],
  i: [[270, 1850, 2900, 3350, 3590], [8.523, 0.493, 0.486, 0.133, 0.119], [42.8, 88.5, 96.7, 125.9, 117.5]],
  o: [[430, 820, 2700, 3000, 3300], [7.187, 2.725, 0.365, 0.748, 0.15], [35.9, 88, 91.2, 142.3, 101]],
  u: [[370, 630, 2750, 3000, 3400], [8.049, 0.781, 0.517, 0.277, 0.169], [41.2, 50.2, 91.7, 129, 121]],
}

interface DelayLine { inp: GainNode; delays: DelayNode[]; fbs: GainNode[]; filters: BiquadFilterNode[] }
interface Orbit {
  out: GainNode
  sum: GainNode
  dry: GainNode
  dryDuck: GainNode
  wet: GainNode
  wetDuck: GainNode
  reverb: Map<string, GainNode>
  lines: Map<string, DelayLine>
  /** low-band duck gain (duckmode 'low') */
  lowDuck?: GainNode
  /** what leaves the bus, its duck included: what a send takes */
  leaves: AudioNode[]
  /** where other buses' sends come in */
  ret?: GainNode
}

/** controls that may carry a lane (a value moving inside the note); every other lane is read at its start */
const LANE_OK = new Set(['gain', 'postgain', 'cutoff', 'hcutoff', 'bandf', 'resonance', 'hresonance', 'bandq', 'pan', 'room', 'delay',
  'vib', 'vibmod', 'bend', 'speed', 'dry', 'tremolo', 'phaser', 'phaserdepth', 'chorus', 'chorusrate', 'autopan', 'autopandepth',
  'lshelf', 'lshelfdb', 'hshelf', 'hshelfdb', 'peak', 'peakdb', 'peakq', 'peak2', 'peak2db', 'peak2q', 'notch', 'notchq',
  // dubstep tools
  'detuneamt', 'formant', 'formantmix', 'fmi', 'fmfb', 'ott', 'clipdb',
  // dubstep tools, round 2
  'comb', 'combfb', 'combdetune', 'combdamp', 'flanger', 'flangerrate', 'flangerdepth', 'flangerdelay', 'flangerfb', 'phaserfb',
  'tattack', 'tsustain', 'wsdrive', 'wsmix', 'voq', 'vtilt', 'vbreath', 'wtpos'])

type Ev = PlayEvent & {
  chain?: { t: number; midi: number; gain: number }[]
  chainEnd?: number
  slurIn?: number
  slurOut?: { after: number; fade: number }
  cutAt?: number
  /** vos voicing: round-robin voice index within the part (orbit + sound) */
  voice?: number
  /** vos voicing, mono groups: the envelope starts from this level (the stolen voice's level) */
  fromLevel?: number
  /** a live pass: the context time a note already under way is picked up at, and the one a note is let go at */
  lateAt?: number
  endAt?: number
  /** vos voicing, mono groups: the next note steals this voice here (raised-cosine fade over RC_XFADE) */
  stealAt?: number
}

/** an event moved by dt seconds (with its chain, cut and steal times) */
const shiftEv = (e: Ev, dt: number): Ev => ({ ...e, t: e.t + dt, cutAt: e.cutAt !== undefined ? e.cutAt + dt : undefined, stealAt: e.stealAt !== undefined ? e.stealAt + dt : undefined, chainEnd: e.chainEnd !== undefined ? e.chainEnd + dt : undefined, chain: e.chain?.map((c) => ({ ...c, t: c.t + dt })) })
const midiOf = (v: Record<string, any>) => { const m = v.note !== undefined ? noteToMidi(v.note) : 36; return Number.isFinite(m) ? m : 36 }
const num = (x: any, d: number) => (x === undefined || x === null ? d : Number(first(x)))

/** strum, choke groups and mono legato chains: event-list rewrites before any voice is built */
function prepare(evs: Ev[], vname: VoicingName = 'plain'): Ev[] {
  // strum: chord tones that start together are spread by `strum` seconds each, in pitch order
  const groups = new Map<string, Ev[]>()
  for (const e of evs) {
    const st = num(e.value.strum, 0)
    if (!(st > 0)) continue
    const k = `${e.t.toFixed(6)}|${e.value.orbit ?? 1}|${e.value.s}|${st}|${e.value.strumdir ?? 1}`
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k)!.push(e)
  }
  for (const g of groups.values()) {
    const d = g[0].value.strumdir
    const down = d === 'down' || Number(first(d ?? 1)) < 0
    g.sort((a, b) => (midiOf(a.value) - midiOf(b.value)) * (down ? -1 : 1))
    const st = num(g[0].value.strum, 0)
    g.forEach((e, i) => { e.t += i * st; e.dur = Math.max(0.005, e.dur - i * st) })
  }
  // choke groups (`cut`): a new event in the group stops the ones sounding
  const cuts = new Map<string, Ev[]>()
  for (const e of evs) if (e.value.cut !== undefined && e.value.cut !== null) {
    const k = String(e.value.cut)
    if (!cuts.has(k)) cuts.set(k, [])
    cuts.get(k)!.push(e)
  }
  for (const g of cuts.values()) {
    g.sort((a, b) => a.t - b.t)
    for (let i = 0, j = 0; i < g.length; i++) {
      while (j < g.length && g[j].t <= g[i].t + 1e-9) j++
      if (j < g.length) g[i].cutAt = g[j].t
    }
  }
  // mono legato: notes of a mono group that touch or overlap continue the previous voice (no retrigger),
  // gliding to the new pitch over `glide` seconds
  const monos = new Map<string, Ev[]>()
  for (const e of evs) {
    const v = e.value
    if (v.mono === undefined && !(num(v.glide, 0) > 0)) continue
    const k = `${v.mono ?? 'auto'}|${v.orbit ?? 1}|${v.s}`
    if (!monos.has(k)) monos.set(k, [])
    monos.get(k)!.push(e)
  }
  const skip = new Set<Ev>()
  for (const g of monos.values()) {
    g.sort((a, b) => a.t - b.t)
    let head: Ev | null = null, end = -1
    for (const e of g) {
      if (head && e.t > head.t + 1e-9 && e.t <= end + 0.001) {
        // A sampled slur keeps each recording and its own expression controls.
        // Store relative times so latency compensation and bounces move both fades.
        const slur = num(e.value.slur, 0)
        if (slur > 0 && head.sample !== undefined && e.sample !== undefined && !head.chain) {
          const after = e.t - head.t
          const fade = Math.min(slur, 0.12, after / 2, e.dur / 2)
          head.slurOut = { after, fade }
          e.slurIn = fade
          head = e
          end = e.t + e.dur
          continue
        }
        head.chain ??= []
        head.chain.push({ t: e.t, midi: midiOf(e.value), gain: num(e.value.gain, NaN) * num(e.value.velocity, 1) })
        end = Math.max(end, e.t + e.dur)
        head.chainEnd = end
        skip.add(e)
      } else {
        // vos voicing: a new (not legato) note of a mono part steals the sounding voice and its envelope
        // restarts from that voice's current level (a mono synth retriggering), instead of overlapping it
        if (head && vname === 'vos' && e.t > head.t + 1e-9) {
          const hv = head.value, isS = head.sample !== undefined || head.model !== undefined
          const hold = Math.max(head.dur, (head.chainEnd ?? 0) - head.t)
          const env = ampEnvelope(hv, isS)
          const rc = !isS && voicing(hv, vname).rc
          const x = e.t - head.t
          const lvl = rc ? rcEnvAt(x, env, hold, head.fromLevel ?? 0) : envAt(x, env, hold)
          if (lvl > 1e-4) { head.stealAt = e.t; e.fromLevel = lvl }
        }
        head = e; end = e.t + e.dur
      }
    }
  }
  const out = evs.filter((e) => !skip.has(e)).sort((a, b) => a.t - b.t)
  // vos voicing: round-robin voice allocation per part, so each voice keeps its own tolerances and drift
  if (vname === 'vos') {
    const rr = new Map<string, number>()
    for (const e of out) {
      const k = `${e.value.orbit ?? 1}|${e.value.s}`
      const i = rr.get(k) ?? 0
      rr.set(k, i + 1)
      e.voice = i % ANALOG.voices
    }
  }
  return out
}

/** `onProgress` is told how far a render that is not split has got, in seconds of the piece, as it goes (a split
 *  render says it by its stretches). */
export async function renderEngine(input: EngineInput, buffers: (AudioBuffer | null)[], splitInto?: Split, run?: LiveRun, onProgress?: (seconds: number) => void): Promise<AudioBuffer> {
  const split = splitInto && splitInto.stems > 0 ? splitInto : undefined
  const cal = { ...CAL, ...(input.cal ?? {}) }
  const sr = input.sampleRate
  const flat = (v: Record<string, any>) => {
    let out = v
    for (const [k, x] of Object.entries(v)) if (isLane(x) && !LANE_OK.has(k)) { if (out === v) out = { ...v }; out[k] = x.lane[0] }
    return out
  }
  // groove templates (funk.ts) move onsets and scale velocities before anything else reads the list
  let evs: Ev[] = applyGroove(input.events, input.cps, input.seed).map((e) => ({ ...e, value: flat(normalize(e.value)) })).filter((e) => e.t < input.seconds && e.t >= 0)
  const vname: VoicingName = input.voicing ?? 'plain'
  evs = prepare(addAutoSub(evs), vname)

  // resampling: each bounce renders on its own (its voices and sends, then its `fx` as a master chain), in
  // order, and becomes a sample that later bounces and the piece play by name
  if (input.bounces?.length) {
    buffers = [...buffers]
    const bounceIdx = new Map<string, number>()
    const bind = (list: Ev[]) => { for (const e of list) if (e.bounce !== undefined && bounceIdx.has(e.bounce)) e.sample = bounceIdx.get(e.bounce) }
    for (const b of input.bounces) {
      const bevs = prepare(addAutoSub(applyGroove(b.events, input.cps, input.seed).map((e) => ({ ...e, value: flat(normalize(e.value)) })).filter((e) => e.t < b.seconds && e.t >= 0)), vname)
      bind(bevs)
      const fx = b.fx && Object.keys(b.fx).length ? { master: b.fx } : undefined
      // rendered with a 50 ms pre-roll, cut off afterwards, so voices with oversampled stages at t = 0 still land on time
      const pre = 0.05, len = Math.max(0.01, b.seconds)
      const raw = await renderPass(len + pre, bevs.map((e) => shiftEv(e, pre)), { windows: false, seed: input.seed ^ 0xb0c5, mix: fx })
      const off = Math.round(pre * sr), buf = new AudioBuffer({ numberOfChannels: 2, length: Math.max(1, raw.length - off), sampleRate: sr })
      for (let c = 0; c < 2; c++) buf.getChannelData(c).set(raw.getChannelData(c).subarray(off))
      bounceIdx.set(b.name, buffers.length)
      buffers.push(buf)
    }
    bind(evs)
  }

  // A stem render (some events muted) of a piece with a compressor on a bus or on the master is "held": the
  // buses are built twice, layer 0 with every event (it is not heard; its compressors work as in the full
  // render) and layer 1 with the heard events, whose compressors take their gain from layer 0's.
  const held = evs.some((e) => e.mute) && [...Object.values(input.mix?.buses ?? {}), input.mix?.master ?? {}].some((P) => P && P.comp !== undefined && P.comp !== null)

  // rendered reverse swells: each group renders on its own (with its sends), reversed, ending on its target
  // (`buf`: what is heard of it; `whole`: all of it, for layer 0 of a held stem render)
  const placed: { buf?: AudioBuffer; whole?: AudioBuffer; stems?: Map<number, AudioBuffer>; at: number; orbit: number; stem?: number }[] = []
  const swellGroups = new Map<string, Ev[]>()
  evs = evs.filter((e) => {
    if (!(swellOf(e) > 0)) return true
    const k = swellKey(e)
    if (!swellGroups.has(k)) swellGroups.set(k, [])
    swellGroups.get(k)!.push(e)
    return false
  })
  for (const g of swellGroups.values()) {
    const { t0, len, target } = swellPlace(g, input.cps)
    // a stem render: a swell nobody hears is not rendered (a sub-pass has its own random streams), unless a
    // compressor has to hear it
    const silent = !split && g.every((e) => e.mute)
    if (silent && !held) continue
    // a swell heard in part is placed where the whole swell is: its start is read from all of its events
    const whole = await renderPass(len, g.map((e) => ({ ...e, t: e.t - t0, mute: undefined, stem: undefined })), { windows: false, seed: input.seed ^ 0x5e11 })
    const sub = split || !g.some((e) => e.mute) ? whole : silent ? null : await renderPass(len, g.map((e) => ({ ...e, t: e.t - t0 })), { windows: false, seed: input.seed ^ 0x5e11 })
    // the swell ends where the sub-render becomes audible (-80 dB re its peak): a wet-only send starts
    // a millisecond or so after its note, and the reversed swell should still land on the beat
    let pk = 0, lead = 0
    for (let c = 0; c < 2; c++) { const x = whole.getChannelData(c); for (let i = 0; i < x.length; i++) pk = Math.max(pk, Math.abs(x[i])) }
    lead = whole.length
    for (let c = 0; c < 2; c++) { const x = whole.getChannelData(c); for (let i = 0; i < lead; i++) if (Math.abs(x[i]) > pk * 1e-4) { lead = i; break } }
    if (lead >= whole.length) lead = 0
    if (input.onSwell && pk > 0) {
      // how far the swell rises: it is `whole` from `lead` on, played backwards, so its last quarter is the
      // first of `whole` and its first quarter the last
      const n = whole.length - lead, q = Math.max(1, Math.floor(n / 4))
      const power = (from: number) => { let s = 0; for (let c = 0; c < 2; c++) { const x = whole.getChannelData(c); for (let i = from; i < from + q; i++) s += x[i] * x[i] } return s / (2 * q) + 1e-20 }
      input.onSwell({ at: target, seconds: n / sr, riseDb: Math.max(-120, Math.min(120, 10 * Math.log10(power(lead) / power(whole.length - q)))) })
    }
    const reversed = (sub: AudioBuffer) => {
      const rb = new AudioBuffer({ numberOfChannels: 2, length: sub.length, sampleRate: sr })
      const fade = Math.min(sub.length, Math.round(0.05 * sr))
      for (let c = 0; c < 2; c++) {
        const x = sub.getChannelData(c), y = rb.getChannelData(c)
        for (let i = 0; i < x.length; i++) y[i] = x[x.length - 1 - i]
        for (let i = 0; i < fade; i++) y[i] *= (1 - Math.cos((Math.PI * i) / fade)) / 2
      }
      return rb
    }
    const buf = sub ? reversed(sub) : undefined
    // a split render: each stem's share of the swell is the swell rendered with the other stems' notes muted
    let stems: Map<number, AudioBuffer> | undefined
    if (split) {
      stems = new Map()
      for (const k of new Set(g.map((e) => e.stem))) {
        if (k === undefined) continue
        const own = g.every((e) => e.stem === k) ? buf! : reversed(await renderPass(len, g.map((e) => ({ ...e, t: e.t - t0, stem: undefined, mute: e.stem === k ? undefined : true })), { windows: false, seed: input.seed ^ 0x5e11 }))
        stems.set(k, own)
      }
    }
    placed.push({ buf, whole: !held ? undefined : sub === whole ? buf : reversed(whole), stems, at: target - (whole.length - lead) / sr, orbit: Number(first(g[0].value.orbit ?? 1)),
      // (the stem a swell belongs to, when it is one stem's: a live pass gates it with that stem's voices)
      stem: g.every((e) => e.stem === g[0].stem) ? g[0].stem : undefined })
  }
  return renderPass(input.seconds, evs, { windows: true, seed: input.seed, mix: input.mix, placed, held, split, compiled: input.compiled, run, progress: onProgress })

  // ------------------------------------------------------------------------------------------------
  async function renderPass(seconds: number, evs: Ev[], opts: { windows: boolean; seed: number; mix?: MixInput; placed?: typeof placed; held?: boolean; split?: Split; compiled?: boolean; run?: LiveRun; progress?: (seconds: number) => void }): Promise<AudioBuffer> {
    const length = Math.max(1, Math.ceil(seconds * sr))
    // A split render is read out every SPLIT_FRAMES while it is stopped, so it runs on to the first such
    // frame at or past its end (and a quantum more: a render cannot stop on its last frame), and is cut back.
    const SPLIT = opts.split?.stems ?? 0
    const reads = SPLIT ? Math.ceil(length / SPLIT_FRAMES) : 0
    // (a live pass plays in the caller's running context; every other pass renders in one of its own)
    const run = opts.run
    const off = run ? null : new OfflineAudioContext(2, SPLIT ? reads * SPLIT_FRAMES + 128 : length, sr)
    const ctx: BaseAudioContext = run ? run.ctx : off!
    const addModule = async (src: string) => {
      if (run?.modules.has(src)) return
      const url = URL.createObjectURL(new Blob([src], { type: 'application/javascript' }))
      await ctx.audioWorklet.addModule(url)
      run?.modules.add(src)
    }
    const rand = rng(opts.seed)
    const rand2 = rng(opts.seed ^ 0x51ed27)
    const rand3 = rng(opts.seed ^ 0xa11a06) // voice core: oscillator phases (keeps rand/rand2 streams as they were)
    let mixP = opts.mix
    const busP = (n: number) => mixP?.buses?.[n]
    const needComp = !!mixP && [...Object.values(mixP.buses ?? {}), mixP.master ?? {}].some((P) => P && ((P.comp !== undefined && P.comp !== null) || drumbusComp(P)))
    if (evs.some((e) => Number(e.value.coarse) > 1) || needComp) {
      await addModule(WORKLETS)
    }
    // dubstep tools: the OTT worklet, when a voice or a bus uses it
    const dubBus = (k: string) => !!mixP && [...Object.values(mixP.buses ?? {}), mixP.master ?? {}].some((P) => P && P[k] !== undefined && P[k] !== null)
    if (evs.some((e) => e.value.ott !== undefined) || dubBus('ott')) {
      await addModule(DUB_WORKLETS)
    }
    // comb, flanger, multi-stage phaser, transient shaper
    if (evs.some((e) => usesFx2(e.value)) || (!!mixP && [...Object.values(mixP.buses ?? {}), mixP.master ?? {}].some((P) => usesFx2(P) || drumbusTransient(P)))) {
      await addModule(FX2_WORKLETS)
    }
    // the funk kit's wah, rotary speaker and vocoder
    if (evs.some((e) => usesFunk(e.value)) || (!!mixP && [...Object.values(mixP.buses ?? {}), mixP.master ?? {}].some((P) => usesFunk(P)))) {
      await addModule(FUNK_WORKLETS)
    }
    // an oversampled clipper on a bus or the master delays it by OS_LATENCY: the voices feeding it start that much
    // earlier, so the bus still lands on time
    const clipLat = (P?: Record<string, any>) => (P && P.clipper !== undefined && P.clipper !== null ? OS_LATENCY['4x'] / sr : 0) +
      (P && P.wshape !== undefined && P.wshape !== null ? OS_LATENCY['4x'] / sr : 0) + (drumbusLatency(P) + guitarampLatency(P)) / sr
    const masterLat = clipLat(mixP?.master)
    const busLat = (n: number) => clipLat(busP(n))
    // ducking lists (`duck("2:3")`, one depth / onset / release / dB per target) and low-band-only ducking
    // (`duckmode("low")`: the target orbit is split at `duckfreq` Hz, LR4, and only its low band ducks)
    const duckList = (x: any, d: any) => (Array.isArray(x) ? x : String(x ?? d).split(':')).map(Number)
    const lowDuck = new Map<number, number>()
    for (const e of evs) if (e.value.duckorbit !== undefined && String(e.value.duckmode) === 'low') {
      for (const tg of duckList(e.value.duckorbit, '')) if (!lowDuck.has(tg)) lowDuck.set(tg, num(e.value.duckfreq, 150))
    }
    // worklet filter models used by this pass (the hook above)
    const modules = new Set<string>()
    for (const e of evs) { const m = e.value.ftype !== undefined ? FILTER_MODELS.get(String(e.value.ftype)) : undefined; if (m?.module) modules.add(m.module) }
    for (const e of evs) { const m = OSC_MODELS.length ? oscModel(e.value, String(e.value.s ?? 'triangle')) : undefined; if (m?.module) modules.add(m.module) }
    for (const e of evs) { const m = e.model !== undefined ? SOURCE_MODELS.get(e.model) : undefined; if (m) modules.add(m.module) }
    // compiled voices (compiled/voice.ts): the piece's own pass only, and only the notes the kernel plays whole
    const compiles = (e: Ev) => e.endAt === undefined && !!opts.compiled && opts.windows && compilable(e, vname, (f) => FILTER_MODELS.has(f))
    if (evs.some(compiles)) modules.add(COMPILED_MODULE)
    for (const src of modules) await addModule(src)

    // ---- a live pass: from here on (nothing below is awaited) piece time P sounds at context time P + shift.
    // The events, the swells and the mix's automation are moved there, and what lies before `from` is left out.
    let placedAt = opts.placed ?? []
    let liveAt = 0
    let late: Ev[] = []
    if (run) {
      const { at, from, until, chase } = run.begin()
      const shift = at - from
      liveAt = at
      if (chase) {
        const endAt = until === undefined ? undefined : until + shift
        // (which of these still sound is known where a voice's own end is: playEvent leaves the others out. A struck or
        // plucked model starts its string from rest, so it is not picked up.)
        const picked = (e: Ev) => chase === true || (e.stem !== undefined && chase.has(e.stem))
        late = evs.filter((e) => e.t < from - 1e-9 && e.t > from - LATE_MAX && e.model === undefined && picked(e)).map((e) => ({ ...shiftEv(e, shift), lateAt: at, endAt }))
        if (chase === true && until !== undefined) evs = evs.map((e) => (Math.max(e.t + e.dur, e.chainEnd ?? 0) > until + 0.1 ? { ...e, endAt } : e))
      }
      evs = evs.filter((e) => e.t >= from - 1e-9 && (until === undefined || e.t < until - 1e-9)).map((e) => shiftEv(e, shift))
      placedAt = placedAt.map((p) => ({ ...p, at: p.at + shift }))
      // (a lane set at a time already past starts now, so each lane is cut to start at the piece time that
      // sounds now: `from` less the lead to `at`)
      const cut = (P?: Record<string, any>) => {
        if (!P) return P
        const out: Record<string, any> = {}
        for (const [k, x] of Object.entries(P)) {
          if (!isLane(x)) { out[k] = x; continue }
          const i0 = Math.round((ctx.currentTime - shift) / x.dt)
          const lane = i0 <= 0 ? [...new Array(-i0).fill(x.lane[0]), ...x.lane] : x.lane.slice(Math.min(i0, x.lane.length - 1))
          out[k] = { lane, dt: x.dt }
        }
        return out
      }
      if (mixP) mixP = { buses: mixP.buses ? Object.fromEntries(Object.entries(mixP.buses).map(([k, P]) => [k, cut(P)!])) : undefined, master: cut(mixP.master) }
    }

    // ---- shared noise buffers (seeded), 4 s, looped from random offsets
    const noiseBuf = new Map<string, AudioBuffer>()
    const noise = (type: string): AudioBuffer => {
      if (noiseBuf.has(type)) return noiseBuf.get(type)!
      const n = 4 * sr
      const buf = ctx.createBuffer(1, n, sr)
      const x = buf.getChannelData(0)
      const r = rng(opts.seed ^ (type.length * 7919))
      if (type === 'white') for (let i = 0; i < n; i++) x[i] = r() * 2 - 1
      else if (type === 'pink') {
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0
        for (let i = 0; i < n; i++) {
          const w = r() * 2 - 1
          b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852
          b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898
          x[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362
          b6 = w * 0.115926
        }
      } else if (type === 'brown') {
        let last = 0
        for (let i = 0; i < n; i++) { last = (last + 0.02 * (r() * 2 - 1)) / 1.02; x[i] = last }
      } else if (type === 'crackle') {
        for (let i = 0; i < n; i++) x[i] = r() < cal.crackleDensity * 0.01 ? r() * 2 - 1 : 0
      }
      if (type === 'pink' || type === 'brown') {
        let ss = 0
        for (let i = 0; i < n; i++) ss += x[i] * x[i]
        const g = (type === 'pink' ? cal.pinkRms : cal.brownRms) / Math.sqrt(ss / n)
        for (let i = 0; i < n; i++) x[i] *= g
      }
      noiseBuf.set(type, buf)
      return buf
    }
    const noiseSource = (type: string, t: number, end: number) => {
      const src = ctx.createBufferSource()
      src.buffer = noise(type)
      src.loop = true
      src.start(t, rand() * 3.9)
      src.stop(end)
      return src
    }

    // ---- saw PeriodicWaves with random start phases (supersaw voices)
    const sawWaves: PeriodicWave[] = [], sawPhases: number[] = [], sawLevels: number[] = []
    const sawPick = () => {
      if (sawWaves.length < 16) {
        const N = 2048, ph = rand() * 2 * Math.PI
        const re = new Float32Array(N), im = new Float32Array(N)
        for (let k = 1; k < N; k++) {
          const b = (2 / (Math.PI * k)) * (k % 2 ? 1 : -1)
          re[k] = b * Math.sin(k * ph)
          im[k] = b * Math.cos(k * ph)
        }
        sawWaves.push(ctx.createPeriodicWave(re, im))
        sawPhases.push(ph)
      }
      return Math.floor(rand() * sawWaves.length)
    }
    const sawWave = () => sawWaves[sawPick()]
    const partialWaves = new Map<string, PeriodicWave>()
    const reversed = new Map<AudioBuffer, AudioBuffer>()
    const stretched = new Map<string, AudioBuffer>()

    // ---- master and bus chains
    // Layers: a render has one set of buses, layer 0, which is heard. A held stem render has two: layer 0
    // gets every event and is not heard, layer 1 gets the heard events and is. `Hold` carries, from a layer-0
    // chain to its layer-1 twin, the compressor whose gain the twin applies and the random draws the chain
    // made (so the twin makes the same ones and the streams stay where a full render leaves them).
    // A split render has a layer for the mix, layer 0, which is heard (it is the render's audio), and one for
    // each stem, layer k for stem k - 1: twins as a held render's layer 1 is, each read out at its master's end.
    type Hold = { comp?: AudioNode; draws: number[] }
    const LAYERS = SPLIT ? Array.from({ length: SPLIT + 1 }, (_, i) => i) : opts.held ? [0, 1] : [0]
    const HEARD = SPLIT ? 0 : LAYERS.length - 1
    const twinned = !!opts.held || SPLIT > 0
    const masterIn = LAYERS.map(() => ctx.createGain())
    const masterOut: AudioNode[] = []
    {
      const P = mixP?.master && Object.keys(mixP.master).length ? mixP.master : null
      const hold: Hold = { draws: [] }
      for (const L of LAYERS) {
        const out = P ? busChain(masterIn[L], P, undefined, twinned ? hold : undefined, L) : masterIn[L]
        if (L === HEARD) out.connect(run ? run.out : ctx.destination)
        masterOut.push(out)
      }
    }

    function busChain(inp: AudioNode, P: Record<string, any>, key?: () => AudioNode | undefined, hold?: Hold, layer = 0, modBus?: (x: any) => AudioNode | null): AudioNode {
      let h: AudioNode = inp
      // layer 0 of a held render records its draws, its twins replay them (each from the first)
      let drawn = 0
      const rnd = !hold ? rand2 : layer === 0 ? () => { const x = rand2(); hold.draws.push(x); return x } : () => hold.draws[drawn++] ?? 0
      const link = (n: AudioNode) => { h.connect(n); h = n }
      const has = (k: string) => P[k] !== undefined && P[k] !== null
      // a vocoded bus: this bus the carrier, the bus `vocoder` names the modulator (its sum, before its own chain)
      if (vocoderOn(P) && modBus) { const m = modBus(P.vocoder); if (m) h = vocoder(ctx, h, m, P, 0, Infinity, 2) }
      for (const st of eqStages(ctx, P, 0)) link(st)
      const filt = (type: BiquadFilterType, f: string, q: string, slope: string) => {
        if (!has(f)) return
        const n = type !== 'bandpass' && num(P[slope], 12) >= 24 ? 2 : 1
        for (let i = 0; i < n; i++) {
          const b = ctx.createBiquadFilter()
          b.type = type
          setParam(b.frequency, P[f], 0, (y) => Math.min(sr / 2, Math.max(10, y)))
          setParam(b.Q, has(q) ? P[q] : type === 'bandpass' ? 1 : BUTTERWORTH_Q, 0)
          link(b)
        }
      }
      filt('highpass', 'hpf', 'hpq', 'hpslope')
      filt('lowpass', 'lpf', 'lpq', 'lpslope')
      filt('bandpass', 'bpf', 'bpq', 'bpslope')
      if (usesWah(P)) h = wah(ctx, h, P, 0, Infinity, 2)
      if (has('sat')) h = saturation(ctx, h, P)
      if (has('wshape')) h = wshaper(ctx, h, P, 0)
      if (usesGuitaramp(P)) h = guitaramp(ctx, h, P)
      if (has('ott')) h = ott(ctx, h, P, 0, 2)
      if (has('tattack') || has('tsustain')) h = transient(ctx, h, P, 0, Infinity)
      if (usesDrumbus(P)) h = drumbus(ctx, h, P, 0, Infinity)
      if (has('comp') && hold && layer >= 1) {
        // the twin of a layer-0 compressor: the gain that one computes from the full mix, applied to the stem
        const g = ctx.createGain()
        g.gain.value = 0
        hold.comp!.connect(g.gain, 1)
        link(g)
      } else if (has('comp')) {
        h = compressor(ctx, h, { ...P, compattack: P.compattack ?? P.attack, comprelease: P.comprelease ?? P.release }, key?.(), 0, !!hold)
        if (hold) hold.comp = h
      }
      if (has('tremolo') || has('tremolosync')) h = tremolo(ctx, h, P, 0, seconds, input.cps)
      if (has('autopan')) { const pn = ctx.createStereoPanner(); autopan(ctx, pn, P, 0, seconds); link(pn) }
      if (has('phaser') || newPhaser(P)) h = newPhaser(P) ? phaserN(ctx, h, P, 0, Infinity) : phaser(ctx, h, P, 0, seconds)
      if (has('comb')) h = comb(ctx, h, P, 0, Infinity, 48)
      if (has('flanger')) h = flanger(ctx, h, P, 0, Infinity, input.cps)
      if (has('chorus')) h = chorus(ctx, h, P, 0, seconds)
      // (with widthabove, `width` applies above that frequency only: msTools below, not width())
      if ((has('width') && !has('widthabove')) || has('monobass')) h = width(ctx, h, has('widthabove') ? { ...P, width: undefined } : P)
      if (has('monobelow') || has('widthabove')) h = msTools(ctx, h, P, 0)
      if (usesRotary(P)) h = rotary(ctx, h, P, 0, Infinity)
      if (num(P.wow, 0) > 0 || num(P.flutter, 0) > 0) h = wowFlutter(ctx, h, P, seconds, rnd)
      if (has('tapestop') || has('stutter')) h = edits(ctx, h, P.tapestop ?? [], P.stutter ?? [])
      if (has('clipper')) h = clipper(ctx, h, P, 0)
      if (has('gain')) { const g = ctx.createGain(); setParam(g.gain, P.gain, 0); link(g) }
      return h
    }

    // ---- orbits
    const orbits = new Map<string, Orbit>()
    const building = new Set<string>()
    const holds = new Map<number, Hold>()
    const orbit = (n: number, layer = 0): Orbit => {
      const id = `${layer}|${n}`
      if (orbits.has(id)) return orbits.get(id)!
      // a twin is the twin of a layer-0 bus that already exists
      if (layer >= 1) orbit(n, 0)
      const hold = twinned ? (holds.get(n) ?? holds.set(n, { draws: [] }).get(n)!) : undefined
      const out = ctx.createGain()
      let lowG: GainNode | undefined
      let leaves: AudioNode[] = [out]
      if (lowDuck.has(n)) {
        // low-band ducking: out -> LR4 low-pass -> duck gain, + LR4 high-pass, both into the master
        const xf = lowDuck.get(n)!
        const lr = (type: BiquadFilterType) => { const a = ctx.createBiquadFilter(), b = ctx.createBiquadFilter(); for (const f of [a, b]) { f.type = type; f.frequency.value = xf; f.Q.value = BUTTERWORTH_Q } a.connect(b); return [a, b] }
        const [la, lb] = lr('lowpass'), [ha, hb] = lr('highpass')
        lowG = ctx.createGain()
        out.connect(la); lb.connect(lowG); lowG.connect(masterIn[layer])
        out.connect(ha); hb.connect(masterIn[layer])
        leaves = [lowG, hb]
      } else out.connect(masterIn[layer])
      const sum = ctx.createGain()
      const dry = ctx.createGain(), dryDuck = ctx.createGain(), wet = ctx.createGain(), wetDuck = ctx.createGain()
      dry.connect(dryDuck); dryDuck.connect(sum)
      wet.connect(wetDuck); wetDuck.connect(sum)
      const o: Orbit = { out, sum, dry, dryDuck, wet, wetDuck, reverb: new Map(), lines: new Map(), lowDuck: lowG, leaves }
      orbits.set(id, o)
      const P = busP(n)
      if (P && Object.keys(P).length) {
        // (Chrome does not run the automation of a gain nothing is connected to: a return or a dry path whose first
        // sound comes later is fed silence until then, or a level that moves there would not move)
        for (const [g, x] of [[wet, P.wet], [dry, P.dry]] as const) {
          if (x === undefined) continue
          setParam(g.gain, x, 0)
          if (!isLane(x)) continue
          const quiet = ctx.createConstantSource()
          quiet.offset.value = 0
          quiet.connect(g)
          quiet.start()
        }
        const sc = P.sidechain !== undefined && P.sidechain !== null ? Number(P.sidechain) : undefined
        // the vocoder's modulator: another bus's sum on the same layer (not this bus, not one that is being built)
        const modBus = (x: any) => { const src = vocoderSource(x); return src && 'orbit' in src && src.orbit !== n && !building.has(`${layer}|${src.orbit}`) ? orbit(src.orbit, layer).sum : null }
        building.add(id)
        busChain(sum, P, sc !== undefined && sc !== n ? () => orbit(sc).sum : undefined, hold, layer, modBus).connect(out)
        building.delete(id)
      } else sum.connect(out)
      return o
    }
    // a split render builds a stem's twin of a bus only where the stem plays (a note, or its share of a swell)
    const stemBuses = new Map<number, Set<number>>()
    if (SPLIT) {
      const plays = (n: number, stem: number) => { if (stem >= 0 && stem < SPLIT) (stemBuses.get(n) ?? stemBuses.set(n, new Set()).get(n)!).add(stem + 1) }
      for (const e of evs) if (e.stem !== undefined) plays(Number(e.value.orbit ?? 1), e.stem)
      for (const p of placedAt) for (const k of p.stems?.keys() ?? []) plays(p.orbit, k)
      // a stem plays on every bus its own are sent to, however far on
      for (let grew = true; grew;) {
        grew = false
        for (const [n, P] of Object.entries(mixP?.buses ?? {})) for (const [to] of sendsOf(P)) for (const L of [...(stemBuses.get(Number(n)) ?? [])]) {
          if (!stemBuses.get(to)?.has(L)) { plays(to, L - 1); grew = true }
        }
      }
    }
    const layersOf = (n: number): number[] => (SPLIT ? [0, ...[...(stemBuses.get(n) ?? [])].sort((a, b) => a - b)] : LAYERS)
    /** the buses a voice of orbit `n` can reach, each with its layer: every layer (a split render: the mix's
     *  and the twins of the stems that play on this orbit) */
    const orbitLayers = (n: number): [number, Orbit][] => layersOf(n).map((L) => [L, orbit(n, L)])
    if (mixP) for (const k of Object.keys(mixP.buses ?? {})) orbitLayers(Number(k))

    const irCache = new Map<string, AudioBuffer>()
    const defaultIR = (size: number, fade: number, lp: number, dim: number) => {
      const key = `${size}|${fade}|${lp}|${dim}`
      if (!irCache.has(key)) irCache.set(key, makeIR(ctx, size, fade, lp, dim, rng(opts.seed ^ 0x9e37 ^ Math.round(size * 1000))))
      return irCache.get(key)!
    }
    // recorded IRs (roomtype("ir")): one buffer per file and length, stereo, energy-matched to the generated IR of
    // the same decay time
    const recordedIR = (idx: number, len: number | undefined): AudioBuffer | null => {
      const k = `rec|${idx}|${len ?? ''}`
      if (irCache.has(k)) return irCache.get(k)!
      const src = buffers[idx]
      if (!src) return null
      const ir = stereoIR(ctx, src, len)
      const t60 = Math.max(0.1, Math.min(12, decayTime(ir)))
      const g = Math.sqrt(energy(defaultIR(t60 / CAL_T60, cal.roomFade, cal.roomLp, cal.roomDim)) / Math.max(1e-12, energy(ir)))
      for (let c = 0; c < 2; c++) { const x = ir.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] *= g }
      irCache.set(k, ir)
      return ir
    }
    const reverbIn = (o: Orbit, v: Record<string, any>, irIdx?: number): GainNode => {
      const size = Number(v.roomsize ?? cal.roomsize), fade = Number(v.roomfade ?? cal.roomFade)
      const lp = Number(v.roomlp ?? cal.roomLp), dim = Number(v.roomdim ?? cal.roomDim)
      const type = v.roomtype !== undefined ? String(v.roomtype) : '', gate = num(v.roomgate, 0)
      const pre = num(v.roompre, 0), hp = num(v.roomhp, 0)
      const rec = type === 'ir' && irIdx !== undefined ? recordedIR(irIdx, v.roomsize !== undefined ? size : undefined) : null
      const key = `${size}|${fade}|${lp}|${dim}` + (type || gate || pre || hp ? `|${type}|${gate}|${pre}|${hp}` : '') + (rec ? `|ir${irIdx}` : '')
      if (o.reverb.has(key)) return o.reverb.get(key)!
      let ir: AudioBuffer
      if (rec) ir = rec
      else if (!type && !gate) ir = defaultIR(size, fade, lp, dim)
      else {
        const k2 = `typed|${size}|${type}|${gate}|${v.roomfade ?? ''}|${v.roomlp ?? ''}|${v.roomdim ?? ''}`
        if (!irCache.has(k2)) {
          const e = energy(defaultIR(size, cal.roomFade, cal.roomLp, cal.roomDim))
          irCache.set(k2, typedIR(ctx, { size, type, gate, fade: v.roomfade !== undefined ? fade : undefined, lp: v.roomlp !== undefined ? lp : undefined, dim: v.roomdim !== undefined ? dim : undefined }, rng(opts.seed ^ 0x7a11 ^ Math.round(size * 1000)), e))
        }
        ir = irCache.get(k2)!
      }
      const conv = ctx.createConvolver()
      conv.normalize = false
      conv.buffer = ir
      const send = ctx.createGain()
      send.gain.value = cal.roomLevel
      let h: AudioNode = send
      if (pre > 0) { const d = ctx.createDelay(Math.max(1, pre + 0.01)); d.delayTime.value = pre; h.connect(d); h = d }
      h.connect(conv); h = conv
      if (hp > 0) for (let i = 0; i < 2; i++) { const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp; f.Q.value = BUTTERWORTH_Q; h.connect(f); h = f }
      h.connect(o.wet)
      o.reverb.set(key, send)
      return send
    }
    // which delay lines need filters / ping-pong / saturation (decided once per line)
    const lineFeat = new Map<string, { lp: boolean; hp: boolean; sat: number; pp: boolean }>()
    for (const e of evs) {
      const v = e.value
      if (!(Number(first(v.delay ?? 0)) > 0)) continue
      const k = `${v.orbit ?? 1}|${v.dline ?? 0}`
      const f = lineFeat.get(k) ?? { lp: false, hp: false, sat: 0, pp: false }
      f.lp ||= v.delaylp !== undefined; f.hp ||= v.delayhp !== undefined; f.sat = Math.max(f.sat, num(v.delaysat, 0)); f.pp ||= num(v.pingpong, 0) > 0
      lineFeat.set(k, f)
    }
    const delayIn = (o: Orbit, on: number, line: string): DelayLine => {
      if (o.lines.has(line)) return o.lines.get(line)!
      const feat = lineFeat.get(`${on}|${line}`) ?? { lp: false, hp: false, sat: 0, pp: false }
      const inp = ctx.createGain()
      const lvl = ctx.createGain()
      lvl.gain.value = cal.delayLevel
      lvl.connect(o.wet)
      const loop = (d: DelayNode): [AudioNode, BiquadFilterNode[]] => {
        let h: AudioNode = d
        const fs: BiquadFilterNode[] = []
        if (feat.hp) { const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.Q.value = BUTTERWORTH_Q; f.frequency.value = 10; h.connect(f); h = f; fs.push(f) }
        if (feat.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = BUTTERWORTH_Q; f.frequency.value = 20000; h.connect(f); h = f; fs.push(f) }
        if (feat.sat > 0) h = softClip(ctx, h, feat.sat)
        return [h, fs]
      }
      let line_: DelayLine
      if (!feat.pp) {
        const d = ctx.createDelay(10)
        const fb = ctx.createGain()
        inp.connect(d)
        const [h, fs] = loop(d)
        h.connect(fb)
        fb.connect(d)
        h.connect(lvl)
        d.delayTime.value = cal.delaytime
        fb.gain.value = cal.delayfeedback
        line_ = { inp, delays: [d], fbs: [fb], filters: fs }
      } else {
        // ping-pong: input -> left; left repeats into right, right into left
        const merger = ctx.createChannelMerger(2)
        merger.connect(lvl)
        const mono = ctx.createGain(); mono.channelCount = 1; mono.channelCountMode = 'explicit'
        inp.connect(mono)
        const dL = ctx.createDelay(10), dR = ctx.createDelay(10)
        const fbL = ctx.createGain(), fbR = ctx.createGain()
        mono.connect(dL)
        const [hL, fsL] = loop(dL), [hR, fsR] = loop(dR)
        hL.connect(merger, 0, 0); hR.connect(merger, 0, 1)
        hL.connect(fbL); fbL.connect(dR)
        hR.connect(fbR); fbR.connect(dL)
        for (const d of [dL, dR]) d.delayTime.value = cal.delaytime
        for (const f of [fbL, fbR]) f.gain.value = cal.delayfeedback
        line_ = { inp, delays: [dL, dR], fbs: [fbL, fbR], filters: [...fsL, ...fsR] }
      }
      o.lines.set(line, line_)
      return line_
    }

    // ---- sends (pattern/sends.ts): what leaves a bus goes to another one too, through that bus's one reverb and
    // echo when its settings name them, and as it is when they do not
    const returnIn = (o: Orbit, n: number): GainNode => {
      if (o.ret) return o.ret
      const ret = (o.ret = ctx.createGain()), P = busP(n) ?? {}
      const on = (x: any) => isLane(x) || Number(x ?? 0) > 0
      if (on(P.room) && cal.reverb) {
        const g = ctx.createGain()
        setParam(g.gain, P.room, 0)
        ret.connect(g)
        g.connect(reverbIn(o, P, input.rooms?.[n]))
      }
      if (on(P.delay)) {
        lineFeat.set(`${n}|return`, { lp: P.delaylp !== undefined && P.delaylp !== null, hp: P.delayhp !== undefined && P.delayhp !== null, sat: num(P.delaysat, 0), pp: num(P.pingpong, 0) > 0 })
        const line = delayIn(o, n, 'return'), g = ctx.createGain()
        setParam(g.gain, P.delay, 0)
        ret.connect(g)
        g.connect(line.inp)
        const synced = P.delaysync !== undefined && P.delaysync !== null ? delaySyncSeconds(P.delaysync, input.cps) : NaN
        for (const d of line.delays) setParam(d.delayTime, Number.isFinite(synced) ? synced : P.delaytime ?? cal.delaytime, 0, (x) => Math.min(9.99, Math.max(0, x)))
        for (const fb of line.fbs) setParam(fb.gain, P.delayfeedback ?? cal.delayfeedback, 0, (x) => Math.min(0.995, x))
        for (const f of line.filters) setParam(f.frequency, f.type === 'lowpass' ? P.delaylp : P.delayhp, 0, (x) => Math.min(sr / 2, Math.max(10, x)))
      }
      if (!on(P.room) && !on(P.delay)) ret.connect(o.dry)
      return ret
    }
    for (const [k, P] of Object.entries(mixP?.buses ?? {})) for (const [to, amount] of sendsOf(P)) for (const [L, o] of orbitLayers(Number(k))) {
      const g = ctx.createGain()
      setParam(g.gain, amount, 0)
      for (const x of o.leaves) x.connect(g)
      g.connect(returnIn(orbit(to, L), to))
    }

    // ---- ducking: collect per target orbit and mode (all | wet | dry)
    const ducks: { orbit: number; mode: string; t: number; depth: number; onset: number; attack: number; db?: number; hold: number; curve: DuckCurve }[] = []

    const curveCache = new Map<string, Float32Array>()
    const shaper = (kind: string, amt: number, make: (x: number) => number) => {
      const key = `${kind}${amt}`
      if (!curveCache.has(key)) {
        const n = 8193
        const c = new Float32Array(n)
        for (let i = 0; i < n; i++) c[i] = make((i / (n - 1)) * 2 - 1)
        curveCache.set(key, c)
      }
      const ws = ctx.createWaveShaper()
      ws.curve = curveCache.get(key)! as Float32Array<ArrayBuffer>
      ws.oversample = 'none'
      return ws
    }

    // ducking is scheduled up front from every event (voices themselves are built lazily, below)
    for (const e of evs) {
      const v = e.value
      if (v.duckorbit === undefined) continue
      const targets = duckList(v.duckorbit, '')
      const depths = duckList(v.duckdepth, cal.duckdepth)
      const onsets = duckList(v.duckonset, cal.duckonset), attacks = duckList(v.duckattack, cal.duckattack)
      const dbs = v.duckdb !== undefined ? duckList(v.duckdb, 0) : null
      const mode = String(v.duckmode ?? 'all')
      // the pump's shape (duck.ts): a hold at the bottom and the release curve, one per target
      const holds = perTarget(v.duckhold).map((x) => duckHoldSeconds(x, input.cps)), curves = perTarget(v.duckcurve).map(duckCurveOf)
      targets.forEach((tg, i) => ducks.push({ orbit: tg, mode, t: e.t, depth: depths[i] ?? depths[0], onset: onsets[i] ?? onsets[0], attack: attacks[i] ?? attacks[0], db: dbs ? dbs[i] ?? dbs[0] : undefined,
        hold: holds[i] ?? holds[0] ?? 0, curve: curves[i] ?? curves[0] ?? 'exp' }))
    }

    /** a voice's way into its orbit: the dry path and the reverb and delay sends, and what the note sets on its
     *  delay line. Without a head (a note whose voice already has its sends: compiled voices share them) only the
     *  delay line is set. `outs` takes every node made here that feeds a shared node. */
    const toOrbit = (head: AudioNode | null, e: Ev, t0: number, outs: AudioNode[]) => {
      const v = e.value, on = Number(v.orbit ?? 1)
      // (a live pass: a gain between the voice and everything it feeds, the caller's to open and shut)
      if (head && (e.lateAt !== undefined || e.endAt !== undefined)) {
        const g = ctx.createGain()
        if (e.lateAt !== undefined) { g.gain.setValueAtTime(0, e.lateAt); g.gain.linearRampToValueAtTime(1, e.lateAt + LATE_FADE) }
        if (e.endAt !== undefined) { g.gain.setValueAtTime(1, Math.max(e.endAt, (e.lateAt ?? 0) + LATE_FADE)); g.gain.linearRampToValueAtTime(0, Math.max(e.endAt, (e.lateAt ?? 0) + LATE_FADE) + LATE_FADE) }
        head.connect(g)
        outs.push(g)
        head = g
      }
      if (head && run?.gate) {
        const g = ctx.createGain()
        run.gate(e.stem, g)
        head.connect(g)
        outs.push(g)
        head = g
      }
      // A muted event (a stem render) reaches no bus that is heard: there it only sets what a heard event
      // would set on the delay line. In a held render it still reaches layer 0, where the compressors listen.
      // (outs: every node of this voice that feeds a shared node, disconnected when the voice is done; head last)
      for (const [L, o] of orbitLayers(on)) {
        const sent = !!head && (SPLIT ? L === 0 || e.stem === L - 1 : !e.mute || L !== HEARD)
        if (!sent) { /* not connected */ }
        else if (v.dry !== undefined) { const dg = ctx.createGain(); setParam(dg.gain, v.dry, t0); head!.connect(dg); dg.connect(o.dry); outs.push(dg) }
        else head!.connect(o.dry)
        const room = Number(first(v.room ?? 0))
        if (sent && (room > 0 || isLane(v.room)) && cal.reverb) {
          const send = ctx.createGain()
          setParam(send.gain, v.room, t0)
          head!.connect(send)
          send.connect(reverbIn(o, v, e.ir))
          outs.push(send)
        }
        const dl = Number(first(v.delay ?? 0))
        if (dl > 0 || isLane(v.delay)) {
          const line = delayIn(o, on, String(v.dline ?? 0))
          if (sent) {
            const send = ctx.createGain()
            setParam(send.gain, v.delay, t0)
            head!.connect(send)
            send.connect(line.inp)
            outs.push(send)
          }
          // delaysync (a note value at the tempo) wins over delaytime when it is set
          const synced = v.delaysync !== undefined ? delaySyncSeconds(v.delaysync, input.cps) : NaN
          const dtime = Number.isFinite(synced) ? Math.min(9.99, synced) : Number(v.delaytime ?? cal.delaytime)
          for (const d of line.delays) d.delayTime.setValueAtTime(dtime, t0)
          for (const fb of line.fbs) fb.gain.setValueAtTime(Math.min(0.995, Number(v.delayfeedback ?? cal.delayfeedback)), t0)
          for (const f of line.filters) {
            const x = f.type === 'lowpass' ? v.delaylp : v.delayhp
            if (x !== undefined) f.frequency.setValueAtTime(Math.min(sr / 2, Math.max(10, Number(first(x)))), t0)
          }
        }
      }
    }

    /** build one event's voice; returns when it ends and the node(s) to disconnect afterwards */
    /** samples of latency the voice's oversampled shapers add (drive, VCA saturation, ship-set shape/distort) */
    const voiceLatency = (e: Ev): number => {
      const v = e.value, s = String(v.s ?? 'triangle')
      let n = 0
      if (num(v.drive, 0) > 0 && !(v.ftype !== undefined && filterModel(String(v.ftype))?.ownsDrive)) n++
      if (e.sample === undefined && SYNTHS.has(s) && !NOISES.has(s) && voicing(v, vname).vcasat > 0) n++
      if (vname === 'vos' && num(v.shape, 0) > 0) n++
      if (vname === 'vos' && num(v.distort, 0) > 0) n++
      if (v.clipper !== undefined) n++
      if (v.wshape !== undefined) n++
      return (n * OS_LATENCY['4x']) / sr + busLat(Number(v.orbit ?? 1)) + masterLat
    }
    const playEvent = (e0: Ev, now = 0): { stopAt: number; outs: AudioNode[] } | null => {
      // a voice with oversampled shapers is scheduled that much earlier, so it still sounds on time
      // (by at most the time left before the note: a note at the very start of a render comes out late instead)
      const lat = Math.min(voiceLatency(e0), Math.max(0, e0.t - now))
      const e: Ev = lat > 0 ? { ...e0, t: e0.t - lat, cutAt: e0.cutAt !== undefined ? e0.cutAt - lat : undefined, stealAt: e0.stealAt !== undefined ? e0.stealAt - lat : undefined, chainEnd: e0.chainEnd !== undefined ? e0.chainEnd - lat : undefined, chain: e0.chain?.map((c) => ({ ...c, t: c.t - lat })) } : e0
      const v = e.value
      const s = String(v.s ?? (v.note !== undefined || v.freq !== undefined ? 'triangle' : 'triangle'))
      const t0 = e.t
      const clipSet = v.clip !== undefined
      const isSample = e.sample !== undefined
      const model = e.model !== undefined ? SOURCE_MODELS.get(e.model) : undefined
      if (!isSample && !model && !SYNTHS.has(s)) return null
      let env = ampEnvelope(v, isSample || !!model)
      const vel = Number(v.velocity ?? 1)
      const vt = num(v.veltone, 0)
      // Keep veltone's original timing unless the player sets velocity-to-length separately.
      // velgate(0) preserves written holds and decays while retaining the softer timbre.
      const vg = num(v.velgate, vt)
      const short = vg > 0 ? 1 - 0.6 * Math.min(1, vg) * Math.max(0, 1 - vel) : 1
      if (short < 1) env = [env[0], env[1] * short, env[2], Math.max(env[3], 0.03)]

      // pitch
      let midi = v.note !== undefined ? noteToMidi(v.note) : 36 // synths ignore n (measured); default C2
      if (!Number.isFinite(midi)) midi = 36
      const freq = v.freq !== undefined ? Number(v.freq) : midiToHz(midi)

      // voice core (synth oscillators): voicing, per-voice tolerance, envelope scaling
      const synth = !isSample && !model && !NOISES.has(s) // (source models: played like one-shot samples)
      const vc: Voicing | null = synth ? voicing(v, vname) : null
      const tol = vc && vc.analog > 0 ? voiceTol(opts.seed, `${v.orbit ?? 1}|${v.s}`, e.voice ?? 0, vc.analog) : null
      if (vc) {
        let k = tol ? tol.env : 1
        if (vc.envkey) k *= 2 ** ((-vc.envkey * (midi - 60)) / 24)
        const ka = 1 + 2 * vc.attvel * Math.max(0, 1 - vel)
        if (k !== 1 || ka !== 1) env = [env[0] * k * ka, env[1] * k, env[2], env[3] * k]
      }
      if (e.slurIn) env = [0, env[1], env[2], env[3]]
      const rel = env[3]
      // per-note LFO (dubstep tools): null unless one of its targets is set
      const lfo = makeLfo(v, t0, input.cps, opts.seed)
      const lfoDepth = (k: string) => (lfo && v[k] !== undefined ? num(v[k], 0) : 0)
      const curves: [number, number, number] = [num(v.acurve, 0), num(v.dcurve, 0), num(v.rcurve, 0)]
      const rcEnv = !!vc?.rc && !curves.some((c) => c !== 0)

      // how long the gate is open (the exported event duration already includes clip/legato)
      let hold = e.dur
      let rate = 1
      let buf: AudioBuffer | null = null
      const speedLane = isLane(v.speed) ? (v.speed as { lane: number[]; dt: number }) : null
      if (isSample) {
        buf = buffers[e.sample!]
        if (!buf) return null
        // time-stretch without a pitch change (WSOLA), one buffer per sound and factor
        const sf = v.stretch !== undefined ? num(v.stretch, 1) : 1
        if (sf > 0 && Math.abs(sf - 1) > 1e-6) {
          const k = `${e.sample}|${sf}`
          if (!stretched.has(k)) {
            const ch = Array.from({ length: buf.numberOfChannels }, (_, c) => buf!.getChannelData(c))
            const ys = wsola(ch, buf.sampleRate, sf), nb = ctx.createBuffer(ys.length, ys[0].length, buf.sampleRate)
            ys.forEach((y, c) => nb.getChannelData(c).set(y))
            stretched.set(k, nb)
          }
          buf = stretched.get(k)!
        }
        // a pitch shift that keeps the formants (TD-PSOLA, psola.ts), semitones, one buffer per sound, stretch and shift
        const fsh = v.formantshift !== undefined ? num(v.formantshift, 0) : 0
        if (Number.isFinite(fsh) && Math.abs(fsh) > 1e-6) {
          const k = `${e.sample}|${sf}|fs${fsh}`
          if (!stretched.has(k)) {
            const src = buf
            const ch = Array.from({ length: src.numberOfChannels }, (_, c) => src.getChannelData(c))
            const ys = formantShift(ch, src.sampleRate, fsh), nb = ctx.createBuffer(ys.length, ys[0].length, src.sampleRate)
            ys.forEach((y, c) => nb.getChannelData(c).set(y))
            stretched.set(k, nb)
          }
          buf = stretched.get(k)!
        }
        const speed = Number(first(v.speed ?? 1))
        // unit "c": measured rate = speed * sample duration (Strudel's offline render behaves as if cps = 1)
        if (v.unit === 'c') rate = speed * buf.duration * cal.unitCps
        else rate = speed
        if (e.root !== undefined || v.note !== undefined) rate *= 2 ** ((midi - (e.root ?? 36)) / 12)
        // samples play to their end unless clip or release is set (then the gate closes at the event end)
        if (!e.soundfont && !clipSet && v.release === undefined) {
          const begin = Number(v.begin ?? 0), end = Number(v.end ?? 1)
          const need = Math.max(0, end - begin) * buf.duration
          if (!speedLane) hold = need / Math.abs(rate || 1)
          else {
            // integrate the moving rate until the sample is used up
            const k = Math.abs(rate / (speed || 1))
            let used = 0, t = 0
            const L = speedLane.lane
            for (let i = 0; used < need && t < 600; i++) { const r = Math.abs(L[Math.min(i, L.length - 1)]) * k; if (i >= L.length && r < 1e-4) break; used += r * speedLane.dt; t += speedLane.dt }
            hold = t
          }
        }
      }
      if (model && !clipSet && v.release === undefined) hold = Math.max(hold, model.ring({ v, freq, velocity: vel, sampleRate: sr }))
      if (e.chainEnd !== undefined) hold = Math.max(hold, e.chainEnd - t0)
      if (short < 1) hold *= short
      // scoop / fall / doit (funk.ts): a fall or doit ends the note (its gate runs to the end of the move)
      const moves = pitchMoves(v, hold, e.dur, isSample && !e.soundfont && !clipSet && v.release === undefined)
      if (moves) hold = moves.hold
      if (e.slurOut) hold = e.slurOut.after + e.slurOut.fade
      let stopAt = t0 + hold + (rcEnv ? RC_END * Math.max(rel, 1e-4) + 0.005 : rel) + 0.01
      if (e.slurOut) stopAt = t0 + hold + 0.002
      if (moves?.ends) stopAt = Math.min(stopAt, t0 + moves.end + 0.01)
      if (e.cutAt !== undefined) stopAt = Math.min(stopAt, e.cutAt + 0.006)
      if (e.stealAt !== undefined) stopAt = Math.min(stopAt, e.stealAt + RC_XFADE + 0.002)

      // (a note from before a live pass's start that no longer sounds there)
      if (e.lateAt !== undefined && stopAt < e.lateAt + 0.03) return null

      // ---- amplitude envelope (peak 1) on a gain node
      const envG = ctx.createGain()
      if (input.quietBefore) envG.gain.value = 0
      if (curves.some((c) => c !== 0)) scheduleEnvShaped(envG.gain, t0, hold, env, 1, curves)
      else if (rcEnv) scheduleEnvRC(envG.gain, t0, hold, env, 1, e.fromLevel ?? 0)
      else scheduleEnv(envG.gain, t0, hold, env, 1)

      // ---- source(s)
      const freqTargets: AudioParam[] = [] // detune params (cents) for pitch env / vibrato
      const freqHz: AudioParam[] = [] // frequency params for FM
      let fmParams: { index: AudioParam; feedback: AudioParam } | undefined // the FM worklet's (worklets/fm.ts)
      let bypass: { node: AudioNode; output: number } | undefined // a model output joining after the formant stage
      let tailEnd = 0 // when a ringing comb / flanger tail has died away
      // (a bounce plays back at the level it was rendered at under the default gain: x 1 / cal.gain)
      const level = (isSample ? (e.soundfont ? cal.soundfontLevel : cal.sampleLevel) * 10 ** ((e.trim ?? 0) / 20) * (e.bounce !== undefined ? 1 / cal.gain : 1) : cal.oscLevel) * (e.sec ?? 1)
      const srcOut = ctx.createGain()
      srcOut.gain.value = level
      // pre-filter drive (this engine's own): the oscillator mix into a tanh, peak-normalised to the source level, 4x
      // oversampled; skipped when a worklet filter model applies drive itself (FilterModel.ownsDrive)
      const drive = num(v.drive, 0)
      if (drive > 0 && !(v.ftype !== undefined && filterModel(String(v.ftype))?.ownsDrive)) {
        const gd = 6 * drive
        const pre = ctx.createGain(), post = ctx.createGain()
        pre.gain.value = 1 / (2 * level)
        post.gain.value = level
        const ws = shaper('drive', gd, (u) => Math.tanh(2 * gd * u) / Math.tanh(gd))
        ws.oversample = '4x'
        srcOut.connect(pre); pre.connect(ws); ws.connect(post); post.connect(envG)
      } else srcOut.connect(envG)

      // oscillator start: free-running (random phase at t0, by starting up to a period early while the envelope
      // is still 0), pinned (`oscphase`), or Strudel's phase 0; plus per-voice static offset and drift (cents)
      // written on the oscillator's own detune timeline (connections such as vibrato and bends add to it)
      const startOsc = (o: OscillatorNode, f: number, idx: number, opt: { free?: boolean; at?: number; detune?: (t: number) => number; rate?: number } = {}): number => {
        let at = t0
        const ph = vc?.phase ?? (opt.free || (vc && vc.analog > 0) ? rand3() : undefined)
        if (opt.at !== undefined) at = opt.at
        else if (ph !== undefined) at = Math.max(now, t0 - ph / Math.max(1, f))
        o.start(at); o.stop(stopAt)
        if ((tol && vc) || opt.detune) {
          const base = o.detune.value, len = stopAt - at, n = Math.max(2, Math.ceil(len * (opt.rate ?? 50)) + 1)
          const c = new Float32Array(n)
          for (let i = 0; i < n; i++) {
            const t = at + (i / (n - 1)) * len
            c[i] = base + (tol && vc ? tol.cents[idx % 8] + driftAt(tol.key, idx, t, vc.analog) : 0) + (opt.detune ? opt.detune(t) : 0)
          }
          o.detune.setValueCurveAtTime(c, at, len)
        }
        return at
      }
      const nz = Number(v.noise ?? 0)
      const oscDest: AudioNode = srcOut
      let oscIn: AudioNode = oscDest
      if (nz > 0 && !NOISES.has(s)) {
        const dryG = ctx.createGain()
        dryG.gain.value = Math.min(1, 2 - 2 * nz)
        dryG.connect(srcOut)
        oscIn = dryG
        const nG = ctx.createGain()
        nG.gain.value = Math.min(1, 2 * nz)
        nG.connect(srcOut)
        noiseSource('pink', t0, stopAt).connect(nG)
      }

      if (model) {
        const m = model.build(ctx, { v, freq, velocity: vel, t0, stopAt, sampleRate: sr, seed: Math.floor(rand() * 2 ** 31) })
        m.output.connect(oscIn)
        freqTargets.push(...m.detune)
      } else if (isSample) {
        const src = ctx.createBufferSource()
        const speed = rate
        const reverse = speed < 0
        if (reverse) {
          if (!reversed.has(buf!)) {
            const rb = ctx.createBuffer(buf!.numberOfChannels, buf!.length, buf!.sampleRate)
            for (let c = 0; c < buf!.numberOfChannels; c++) rb.getChannelData(c).set(buf!.getChannelData(c).slice().reverse())
            reversed.set(buf!, rb)
          }
          src.buffer = reversed.get(buf!)!
        } else src.buffer = buf
        if (speedLane) { const k = Math.abs(rate / (Number(first(v.speed)) || 1)); setParam(src.playbackRate, speedLane, t0, (y) => Math.abs(y * k)) }
        else src.playbackRate.value = Math.abs(speed) || 1
        freqTargets.push(src.detune)
        if (e.loop) { src.loop = true; src.loopStart = e.loop[0]; src.loopEnd = e.loop[1] }
        const begin = Number(v.begin ?? 0)
        const off = (reverse ? 1 - Number(v.end ?? 1) : begin) * buf!.duration
        src.connect(oscIn)
        src.start(t0, Math.max(0, off))
        src.stop(stopAt)
      } else if (NOISES.has(s)) {
        noiseSource(s, t0, stopAt).connect(oscIn)
      } else if (OSC_MODELS.length && oscModel(v, s)) {
        // a worklet oscillator (registerOscModel); per-voice tolerance and drift go on its detune timeline
        const o = oscModel(v, s)!.build(ctx, { v, s, freq, t0, stopAt, seed: (rand3() * 4294967296) >>> 0, phase: vc?.phase ?? rand3(), pwOffset: tol ? tol.pw : 0, hold, lfo, cps: input.cps })
        o.output.connect(oscIn)
        if (o.bypass) bypass = o.bypass
        freqTargets.push(...o.detune)
        freqHz.push(...o.frequency)
        if (o.fm) fmParams = o.fm
        if (tol && vc) {
          const len = stopAt - t0, n = Math.max(2, Math.ceil(len * 50) + 1), c = new Float32Array(n)
          for (let i = 0; i < n; i++) c[i] = tol.cents[0] + driftAt(tol.key, 0, t0 + (i / (n - 1)) * len, vc.analog)
          o.detune[0].setValueCurveAtTime(c, t0, len)
        }
      } else if (s === 'supersaw') {
        const n = Math.max(1, Math.round(Number(v.unison ?? 5)))
        const det = Number(v.detune ?? 0.18)
        const spread = n > 1 ? Number(v.spread ?? 0.6) : 0
        const even = String(v.sawpan) === 'even', open = valueFn(v.detuneamt, 1), opens = isLane(v.detuneamt)
        const merger = ctx.createChannelMerger(2)
        merger.connect(oscIn)
        for (let i = 0; i < n; i++) {
          const o = ctx.createOscillator()
          o.setPeriodicWave(sawWave())
          o.frequency.value = freq
          const cents = n > 1 ? (i / (n - 1) - 0.5) * det * 100 : 0
          o.detune.value = opens ? 0 : cents * open(0)
          freqTargets.push(o.detune)
          freqHz.push(o.frequency)
          const side = sawSide(i, n, even)
          const gL = ctx.createGain(), gR = ctx.createGain()
          const g = 1 / Math.sqrt(n)
          gL.gain.value = g * Math.sqrt((1 - side * spread) / 2) * (n === 1 ? 1 : 1)
          gR.gain.value = g * Math.sqrt((1 + side * spread) / 2)
          o.connect(gL); o.connect(gR)
          gL.connect(merger, 0, 0); gR.connect(merger, 0, 1)
          if (opens) startOsc(o, freq, i, { rate: 200, detune: (t) => cents * open(t - t0) })
          else if (vc && (vc.analog > 0 || vc.phase !== undefined)) startOsc(o, freq, i)
          else { o.start(t0); o.stop(stopAt) }
        }
      } else if (s === 'jpsaw') {
        // JP-8000 supersaw (this engine's own): 7 saws at Szabo's offsets x the detune-knob polynomial, centre/side mix
        // law, free-running random phases, a key-following 2nd-order high-pass at f0; voices alternate L/R
        const knob = Math.min(1, Math.max(0, num(v.detune, 0.5)))
        const D = jpDetune(knob)
        const [cg, sg] = jpMix(Math.min(1, Math.max(0, num(v.ssmix, 0.5))))
        const norm = 1 / Math.sqrt(cg * cg + 6 * sg * sg)
        const spread = num(v.spread, 0.6)
        const even = String(v.sawpan) === 'even', open = valueFn(v.detuneamt, 1), opens = isLane(v.detuneamt)
        const merger = ctx.createChannelMerger(2)
        const hp = ctx.createBiquadFilter()
        hp.type = 'highpass'
        hp.Q.value = BUTTERWORTH_Q
        hp.frequency.value = freq
        if (e.chain) { const tau = num(v.glide, 0) / 3; for (const c of e.chain) { const f1 = midiToHz(c.midi) * freq / midiToHz(midi); if (tau > 0) hp.frequency.setTargetAtTime(f1, c.t, tau); else hp.frequency.setValueAtTime(f1, c.t) } }
        merger.connect(hp); hp.connect(oscIn)
        JP_OFFSETS.forEach((off, i) => {
          const o = ctx.createOscillator()
          o.type = 'sawtooth'
          o.frequency.value = freq
          const cents = (k: number) => 1200 * Math.log2(1 + off * D * k)
          o.detune.value = opens ? 0 : cents(open(0))
          freqTargets.push(o.detune)
          freqHz.push(o.frequency)
          const side = sawSide(i, 7, even, 3)
          const g = (i === 3 ? cg : sg) * norm
          const gL = ctx.createGain(), gR = ctx.createGain()
          gL.gain.value = g * Math.sqrt((1 - side * spread) / 2) * Math.SQRT2
          gR.gain.value = g * Math.sqrt((1 + side * spread) / 2) * Math.SQRT2
          o.connect(gL); o.connect(gR)
          gL.connect(merger, 0, 0); gR.connect(merger, 0, 1)
          startOsc(o, freq, i, opens ? { free: true, rate: 200, detune: (t) => cents(open(t - t0)) } : { free: true })
        })
      } else if (s === 'pulse' && num(v.pwm, 0) > 0) {
        // PWM (this engine's own): pulse(t) = saw(t) - saw(t - pw/f): two of Chrome's band-limited saws, the second lagging the
        // first by pw cycles. The lag follows a triangle LFO (`pwmrate` Hz, random start phase) by detuning the
        // second saw by -pw'(t) Hz (its phase lag is the integral). Both saws get every pitch modulation, so the
        // width holds through glides and bends. (A modulated DelayNode was tried first: its linear interpolation
        // left sidebands at -51 dB.)
        const pw0 = Math.min(0.9, Math.max(0.1, num(v.pw, 0.5) + (tol ? tol.pw : 0)))
        const depth = Math.min(num(v.pwm, 0), pw0 - 0.02, 0.98 - pw0), lrate = Math.max(0, num(v.pwmrate, 0.5))
        const lph = rand3()
        const tri = (t: number) => { const x = (((lrate * (t - t0) + lph) % 1) + 1) % 1; return 1 - 4 * Math.abs(((x + 0.75) % 1) - 0.5) }
        const dtri = (t: number) => { const x = (((lrate * (t - t0) + lph) % 1) + 1) % 1; return x < 0.25 || x >= 0.75 ? -4 * lrate : 4 * lrate }
        const pitchAt = (t: number) => {
          let m = midi
          if (e.chain) { const tau = num(v.glide, 0) / 3; for (const c of e.chain) if (t >= c.t) m = tau > 0 ? c.midi + (m - c.midi) * Math.exp(-(t - c.t) / tau) : c.midi }
          return freq * 2 ** ((m - midi) / 12)
        }
        const pos = ctx.createGain(), neg = ctx.createGain()
        pos.gain.value = PWM_LEVEL
        neg.gain.value = -PWM_LEVEL
        pos.connect(oscIn); neg.connect(oscIn)
        const o1 = ctx.createOscillator(), o2 = ctx.createOscillator()
        for (const o of [o1, o2]) { o.type = 'sawtooth'; o.frequency.value = freq; freqTargets.push(o.detune); freqHz.push(o.frequency) }
        o1.connect(pos); o2.connect(neg)
        const at1 = startOsc(o1, freq, 0, { free: true })
        const at2 = at1 + (pw0 + depth * tri(at1)) / freq
        // the second saw's frequency is f - pw'(t) f / f_inst ... in cents of f_inst: 1200 log2(1 - pw'(t) / f_inst(t))
        startOsc(o2, freq, 0, { at: at2, rate: 400, detune: (t) => 1200 * Math.log2(1 - (depth * dtri(t)) / pitchAt(t)) })
      } else {
        const o = ctx.createOscillator()
        if (s === 'user' && Array.isArray(v.partials)) {
          const key = JSON.stringify([v.partials, v.phases ?? null])
          if (!partialWaves.has(key)) {
            const ps: number[] = v.partials, phs: number[] = v.phases ?? []
            const re = new Float32Array(ps.length + 1), im = new Float32Array(ps.length + 1)
            ps.forEach((a, i) => { const ph = phs[i] ?? 0; re[i + 1] = a * Math.sin(ph); im[i + 1] = a * Math.cos(ph) })
            partialWaves.set(key, ctx.createPeriodicWave(re, im))
          }
          o.setPeriodicWave(partialWaves.get(key)!)
        } else if (s === 'pulse') {
          const pw = Number(v.pw ?? 0.5) + (tol ? tol.pw : 0)
          const N = 512, re = new Float32Array(N), im = new Float32Array(N)
          for (let k = 1; k < N; k++) { re[k] = (2 / (Math.PI * k)) * Math.sin(Math.PI * k * pw) }
          o.setPeriodicWave(ctx.createPeriodicWave(re, im))
        } else o.type = OSC_ALIAS[s] ?? (s as OscillatorType)
        o.frequency.value = freq
        freqTargets.push(o.detune)
        freqHz.push(o.frequency)
        o.connect(oscIn)
        if (vc && (vc.analog > 0 || vc.phase !== undefined)) startOsc(o, freq, 0)
        else { o.start(t0); o.stop(stopAt) }
      }

      // ---- FM: a sine modulator at freq*fmh, deviation = fmi * modulator frequency
      const fmi = Number(v.fmi ?? 0)
      // the FM index as a moving target (a lane on fmi, the per-note LFO's lfofm, and the FM envelope), and
      // the FM worklet (fmfb / fmos) with operator feedback (lfofb, a lane on fmfb)
      const fmMoves = isLane(v.fmi) || lfoDepth('lfofm') !== 0
      const fmEnvSet = ['fmattack', 'fmdecay', 'fmsustain', 'fmrelease'].some((k) => v[k] !== undefined)
      const fmIndexAt = (() => {
        const base = valueFn(v.fmi, 0), d = lfoDepth('lfofm')
        const fe = subEnvelope(v, 'fm', [0.001, 0.001, 1, 0.01])
        return (x: number) => Math.max(0, (base(x) + (lfo && d ? d * lfo.at(x) : 0)) * (fmEnvSet ? envAt(x, fe, hold) : 1))
      })()
      if (fmParams) {
        if (!fmMoves && !fmEnvSet) fmParams.index.value = Math.max(0, first(v.fmi ?? 0) || 0)
        else curveOn(fmParams.index, t0, stopAt - t0, fmIndexAt)
        const fbBase = valueFn(v.fmfb, 0), fbd = lfoDepth('lfofb')
        if (!isLane(v.fmfb) && !fbd) fmParams.feedback.value = Math.min(1, Math.max(0, first(v.fmfb ?? 0) || 0))
        else curveOn(fmParams.feedback, t0, stopAt - t0, (x) => Math.min(1, Math.max(0, fbBase(x) + (lfo && fbd ? fbd * lfo.at(x) : 0))))
      } else if (fmMoves && freqHz.length) {
        const fmh = Number(v.fmh ?? cal.fmh)
        const m = ctx.createOscillator()
        m.frequency.value = freq * fmh
        const mg = ctx.createGain()
        curveOn(mg.gain, t0, stopAt - t0, (x) => fmIndexAt(x) * freq * fmh)
        m.connect(mg)
        for (const f of freqHz) mg.connect(f)
        m.start(t0); m.stop(stopAt)
      } else if (fmi > 0 && freqHz.length) {
        const fmh = Number(v.fmh ?? cal.fmh)
        const m = ctx.createOscillator()
        m.frequency.value = freq * fmh
        const mg = ctx.createGain()
        const fEnv = subEnvelope(v, 'fm', [0.001, 0.001, 1, 0.01].map((x) => x) as [number, number, number, number])
        const hasFmEnv = ['fmattack', 'fmdecay', 'fmsustain', 'fmrelease'].some((k) => v[k] !== undefined)
        const depth = fmi * freq * fmh
        if (hasFmEnv) scheduleEnv(mg.gain, t0, hold, fEnv, depth)
        else mg.gain.value = depth
        m.connect(mg)
        for (const f of freqHz) mg.connect(f)
        m.start(t0); m.stop(stopAt)
      }

      // ---- pitch envelope (semitones -> cents on detune)
      const penv = Number(v.penv ?? 0)
      if (penv !== 0 && freqTargets.length) {
        const pe = subEnvelope(v, 'p', cal.penv)
        const anchor = Number(v.panchor ?? pe[2])
        const src = ctx.createConstantSource()
        const pg = ctx.createGain()
        // offset(t) = penv * (env(t) - anchor), in cents
        src.offset.value = 0
        scheduleEnv(src.offset, t0, hold, pe, 1)
        src.connect(pg)
        pg.gain.value = penv * 100
        const off = ctx.createConstantSource()
        off.offset.value = -anchor * penv * 100
        for (const d of freqTargets) { pg.connect(d); off.connect(d) }
        src.start(t0); src.stop(stopAt); off.start(t0); off.stop(stopAt)
      }
      // ---- vibrato (optionally delayed and faded in)
      const vib = Number(first(v.vib ?? 0))
      if ((vib > 0 || isLane(v.vib)) && freqTargets.length) {
        const lfo = ctx.createOscillator()
        setParam(lfo.frequency, v.vib, t0, (y) => Math.max(0, y))
        const lg = ctx.createGain()
        const vd = num(v.vibdelay, 0), vr = num(v.vibrise, 0)
        if (isLane(v.vibmod)) setParam(lg.gain, v.vibmod, t0, (y) => y * 100)
        else if (vd > 0 || vr > 0) {
          const depth = Number(v.vibmod ?? cal.vibmod) * 100
          lg.gain.value = 0
          lg.gain.setValueAtTime(0, t0 + vd)
          lg.gain.linearRampToValueAtTime(depth, t0 + vd + Math.max(0.001, vr))
        } else lg.gain.value = Number(v.vibmod ?? cal.vibmod) * 100
        lfo.connect(lg)
        for (const d of freqTargets) lg.connect(d)
        lfo.start(t0); lfo.stop(stopAt)
      }
      // ---- bends (semitones, number or lane), mono-legato glides, analog drift (cents)
      const cents: ConstantSourceNode[] = []
      if (v.bend !== undefined && freqTargets.length) {
        const b = ctx.createConstantSource()
        setParam(b.offset, v.bend, t0, (y) => y * 100)
        cents.push(b)
      }
      if (e.chain && freqTargets.length) {
        const b = ctx.createConstantSource()
        b.offset.value = 0
        const tau = num(v.glide, 0) / 3
        for (const c of e.chain) {
          const target = (c.midi - midi) * 100
          if (tau > 0) b.offset.setTargetAtTime(target, c.t, tau)
          else b.offset.setValueAtTime(target, c.t)
        }
        cents.push(b)
      }
      const drift = num(v.drift, 0)
      if (drift > 0 && freqTargets.length) {
        const b = ctx.createConstantSource()
        const rateD = num(v.driftrate, 0.3), len = stopAt - t0, k = 100
        const n = Math.max(2, Math.ceil(len * k) + 1), c = new Float32Array(n)
        const knots = Array.from({ length: Math.ceil(len * rateD) + 3 }, () => rand2() * 2 - 1)
        for (let i = 0; i < n; i++) {
          const x = (i / k) * rateD, j = Math.floor(x), f = (1 - Math.cos(Math.PI * (x - j))) / 2
          c[i] = drift * (knots[j] * (1 - f) + knots[j + 1] * f)
        }
        b.offset.value = c[0]
        b.offset.setValueCurveAtTime(c, t0, (n - 1) / k)
        cents.push(b)
      }
      // per-note LFO on pitch: semitones x the LFO (0..1)
      const lpd = lfoDepth('lfopitch')
      if (lpd && freqTargets.length) {
        const b = ctx.createConstantSource()
        curveOn(b.offset, t0, stopAt - t0, (x) => lpd * 100 * lfo!.at(x))
        cents.push(b)
      }
      // scoop / fall / doit: the pitch move on the detune path (with bends and glides)
      if (moves && freqTargets.length) {
        const b = ctx.createConstantSource()
        curveOn(b.offset, t0, stopAt - t0, moves.cents)
        cents.push(b)
      }
      for (const b of cents) { for (const d of freqTargets) b.connect(d); b.start(t0); b.stop(stopAt) }

      // ---- chain
      let head: AudioNode = envG
      const link = (n: AudioNode) => { head.connect(n); head = n; return n }
      const g = ctx.createGain()
      const lvlK = tol ? 10 ** (tol.lvl / 20) : 1
      setParam(g.gain, v.gain ?? cal.gain, t0, (y) => y * vel * lvlK)
      if (e.chain && !isLane(v.gain)) for (const c of e.chain) if (Number.isFinite(c.gain)) g.gain.setTargetAtTime(c.gain * lvlK, c.t, 0.004)
      link(g)
      if (e.slurIn || e.slurOut) {
        const xf = ctx.createGain()
        const incoming = e.slurIn, outgoing = e.slurOut
        curveOn(xf.gain, t0, stopAt - t0, (t) => {
          const up = incoming ? Math.sin(Math.PI / 2 * Math.min(1, t / incoming)) : 1
          const down = outgoing ? Math.cos(Math.PI / 2 * Math.min(1, Math.max(0, t - outgoing.after) / outgoing.fade)) : 1
          return up * down
        })
        link(xf)
      }
      // the level of a scoop (a dip that rises with the pitch) and of a fall / doit (fading out with the move)
      if (moves) {
        const mg = ctx.createGain()
        curveOn(mg.gain, t0, stopAt - t0, moves.gain)
        link(mg)
      }
      // per-note LFO on gain: depth d closes the gain to 1 - d at the LFO's 0 (the delay leaves it open)
      const lgd = lfoDepth('lfogain')
      if (lgd) {
        const gg = ctx.createGain()
        curveOn(gg.gain, t0, stopAt - t0, (x) => Math.max(0, 1 - lgd * (lfo!.amp(x) - lfo!.at(x))))
        link(gg)
      }
      // slice fades: bounce() sounds fade in and out over `slicefade` s (default 3 ms), other samples only
      // when it is set, so slices of a loop start and end without clicks
      const sfade = isSample ? num(v.slicefade, e.bounce !== undefined ? 0.003 : 0) : 0
      if (sfade > 0) {
        const fg = ctx.createGain(), f = Math.min(sfade, hold / 2)
        fg.gain.setValueAtTime(0, t0)
        fg.gain.linearRampToValueAtTime(1, t0 + f)
        fg.gain.setValueAtTime(1, t0 + hold - f)
        fg.gain.linearRampToValueAtTime(0, t0 + hold)
        link(fg)
      }
      // VCA saturation (this engine's own): y = tanh(k x) / k after the envelope and gain, so louder notes are slightly
      // thicker and softer peaks; 4x oversampled
      if (vc && vc.vcasat > 0) {
        const kk = 1 + 5 * vc.vcasat
        const pre = ctx.createGain()
        pre.gain.value = 0.5
        link(pre)
        const ws = shaper('vcasat', kk, (u) => Math.tanh(2 * kk * u) / kk)
        ws.oversample = '4x'
        link(ws)
      }
      if (vt > 0 && vel < 1) {
        const f = ctx.createBiquadFilter()
        f.type = 'lowpass'
        f.Q.value = BUTTERWORTH_Q
        f.frequency.value = Math.min(sr / 2, 20000 * 2 ** (-5.5 * Math.min(1, vt) * Math.max(0, 1 - vel)))
        link(f)
      }
      // ---- filters, each through the filter-stage hook (biquads, or a registered worklet model)
      const ftype = String(v.ftype ?? '12db')
      const fclamp = (y: number) => Math.min(sr / 2, Math.max(1, y))
      const filterStage = (type: 'lowpass' | 'bandpass' | 'highpass', fk: string, qv: any, pre: string, envOn: boolean) => {
        const st = buildFilterStage(ctx, { type, ftype: type === 'bandpass' ? '12db' : ftype, q: qv, v, t0, stopAt, sampleRate: sr, channels: isSample ? buf!.numberOfChannels : s === 'supersaw' || s === 'jpsaw' ? 2 : 1 })
        let fe = Number(v[`${pre}env`] ?? 0)
        // voice core: key tracking (around C4), velocity -> cutoff and -> envelope depth, per-voice offset
        let mult = 1
        if (vc && type !== 'bandpass') {
          mult = tol ? tol.cut : 1
          const kt = type === 'lowpass' ? vc.lpkey : vc.hpkey
          if (kt) mult *= 2 ** ((kt * (midi - 60)) / 12)
          if (type === 'lowpass') { mult *= 2 ** (vc.lpvel * (Math.min(1, vel) - 1)); fe *= 1 - vc.lpenvvel * Math.max(0, 1 - vel) }
        }
        // per-note LFO on the cutoff: lfolpf / lfobpf octaves x the LFO, on top of the lane, envelope or value
        const lfd = type === 'lowpass' ? lfoDepth('lfolpf') : type === 'bandpass' ? lfoDepth('lfobpf') : 0
        if (lfd) {
          let baseAt: (x: number) => number
          if (isLane(v[fk])) { const f = valueFn(v[fk], 1000); baseAt = (x) => f(x) * mult }
          else {
            const base = Math.min(sr / 2, Math.max(1, Number(v[fk]) * mult))
            if (envOn) {
              let fenv = subEnvelope(v, pre, cal.fenv)
              if (tol) fenv = [fenv[0] * tol.env, fenv[1] * tol.env, fenv[2], fenv[3] * tol.env]
              baseAt = filterEnvAt(base, fe, fenv, hold, !!vc?.rc)
            } else baseAt = () => base
          }
          for (const fp of st.frequency) curveOn(fp, t0, stopAt - t0, (x) => Math.min(sr / 2, Math.max(10, baseAt(x) * 2 ** (lfd * lfo!.at(x)))))
          head.connect(st.input); head = st.output
          return
        }
        for (const fp of st.frequency) {
          if (isLane(v[fk])) setParam(fp, v[fk], t0, (y) => fclamp(y * mult))
          else {
            const base = Math.min(sr / 2, Math.max(1, Number(v[fk]) * mult))
            if (envOn) {
              let fenv = subEnvelope(v, pre, cal.fenv)
              if (tol) fenv = [fenv[0] * tol.env, fenv[1] * tol.env, fenv[2], fenv[3] * tol.env]
              filterEnv(fp, base, fe, fenv, t0, hold, !!vc?.rc)
            } else fp.value = base
          }
        }
        head.connect(st.input); head = st.output
      }
      if (v.cutoff !== undefined) filterStage('lowpass', 'cutoff', v.resonance ?? cal.lpq, 'lp',
        Number(v.lpenv ?? 0) !== 0 || ['lpattack', 'lpdecay', 'lpsustain', 'lprelease'].some((k) => v[k] !== undefined))
      if (v.hcutoff !== undefined) filterStage('highpass', 'hcutoff', v.hresonance ?? cal.hpq, 'hp', Number(v.hpenv ?? 0) !== 0)
      if (v.bandf !== undefined) filterStage('bandpass', 'bandf', v.bandq ?? cal.bpq, 'bp', Number(v.bpenv ?? 0) !== 0)
      for (const st of eqStages(ctx, v, t0)) link(st)
      if (v.vowel !== undefined && VOWELS[String(v.vowel)]) {
        const [fs, gs, bws] = VOWELS[String(v.vowel)]
        const sum = ctx.createGain()
        fs.forEach((fr, i) => {
          const bp = ctx.createBiquadFilter()
          bp.type = 'bandpass'
          bp.frequency.value = fr
          bp.Q.value = bws[i]
          const gg = ctx.createGain()
          gg.gain.value = gs[i] * cal.vowelGain
          head.connect(bp); bp.connect(gg); gg.connect(sum)
        })
        head = sum
      }
      // formant morph: three band-passes (F1-F3, levels 0 / -4 / -10 dB, Q `formantq`) moving along the vowel
      // sequence `formantseq` with `formant` 0..1 (lanes and the LFO's lfoformant move it), interpolated in log
      // frequency; `formantmix` dry/wet
      const lfod = lfoDepth('lfoformant')
      // `syllable` (or the voice source's default "ah") drives the formants by keyframes when neither
      // `formant` nor `formantseq` is set
      const syl = v.formant === undefined && v.formantseq === undefined && !lfod
        ? (v.syllable !== undefined ? String(v.syllable) : s === 'voice' && !isSample && !model ? 'ah' : undefined) : undefined
      const sylF = syl !== undefined ? syllableAt(syl, hold) : null
      if (v.formant !== undefined || v.formantseq !== undefined || lfod || sylF) {
        const seq = formantSeq(v), posAt = valueFn(v.formant, 0), q = num(v.formantq, FORMANT_Q)
        const moving = sylF ? sylF.moving : isLane(v.formant) || lfod !== 0
        const sum = ctx.createGain(), wet = ctx.createGain(), dry = ctx.createGain(), out = ctx.createGain()
        const at = (x: number) => posAt(x) + (lfod ? lfod * lfo!.at(x) : 0)
        const fAt = sylF ? sylF.at : (x: number) => formantAt(seq, at(x))
        for (let k = 0; k < 3; k++) {
          const bp = ctx.createBiquadFilter()
          bp.type = 'bandpass'
          bp.Q.value = q
          if (moving) curveOn(bp.frequency, t0, stopAt - t0, (x) => fAt(x)[k])
          else bp.frequency.value = fAt(0)[k]
          const gg = ctx.createGain()
          gg.gain.value = 10 ** (FORMANT_DB[k] / 20) * FORMANT_GAIN
          head.connect(bp); bp.connect(gg); gg.connect(sum)
        }
        const mix = v.formantmix ?? 1
        setParam(wet.gain, mix, t0, (m) => Math.min(1, Math.max(0, m)))
        setParam(dry.gain, mix, t0, (m) => 1 - Math.min(1, Math.max(0, m)))
        sum.connect(wet); wet.connect(out)
        head.connect(dry); dry.connect(out)
        head = out
      }
      if (bypass) { const j = ctx.createGain(); head.connect(j); bypass.node.connect(j, bypass.output); head = j }
      // the vocoder (funk.ts): this note the carrier, a sample (vocoder("name:n"), played from the onset) the modulator
      const vch = isSample ? buf!.numberOfChannels : s === 'supersaw' || s === 'jpsaw' ? 2 : 1
      if (e.voc !== undefined && buffers[e.voc] && vocoderOn(v)) {
        const m = ctx.createBufferSource()
        m.buffer = buffers[e.voc]
        m.start(t0)
        m.stop(stopAt)
        head = vocoder(ctx, head, m, v, t0, stopAt + 0.05, 2)
      }
      // the envelope filter / wah pedal
      if (usesWah(v)) head = wah(ctx, head, v, t0, stopAt + 0.05, e.voc !== undefined && vocoderOn(v) ? 2 : vch)
      if (Number(v.coarse) > 1) {
        const w = new AudioWorkletNode(ctx, 'voice-coarse', { outputChannelCount: [2] })
        w.parameters.get('coarse')!.value = Number(v.coarse)
        link(w)
      }
      if (v.crush !== undefined) {
        const bits = Math.max(1, Number(v.crush))
        const q = 2 ** (bits - 1)
        link(shaper('crush', bits, (x) => Math.round(x * q) / q))
      }
      if (v.shape !== undefined && Number(v.shape) > 0) {
        const amt = Math.min(0.99, Number(v.shape))
        const k = (2 * amt) / (1 - amt)
        const ws = link(shaper('shape', amt, (x) => ((1 + k) * x) / (1 + k * Math.abs(x)))) as WaveShaperNode
        if (vname === 'vos') ws.oversample = '4x'
        if (cal.shapePost !== 1) { const pg = ctx.createGain(); pg.gain.value = cal.shapePost; link(pg) }
      }
      if (v.distort !== undefined && Number(v.distort) > 0) {
        const amt = Number(v.distort)
        const k = Math.exp(amt) - 1
        const ws = link(shaper('distort', amt, (x) => ((1 + k) * x) / (1 + k * Math.abs(x)))) as WaveShaperNode
        if (vname === 'vos') ws.oversample = '4x'
      }
      // the waveshaper menu, after shape / distort
      if (v.wshape !== undefined) head = wshaper(ctx, head, v, t0)
      // OTT and clipper per voice, after the shapers
      if (v.ott !== undefined) head = ott(ctx, head, v, t0, isSample ? buf!.numberOfChannels : s === 'supersaw' || s === 'jpsaw' ? 2 : 1)
      if (v.clipper !== undefined) head = clipper(ctx, head, v, t0)
      if (v.tattack !== undefined || v.tsustain !== undefined) head = transient(ctx, head, v, t0, stopAt + 0.05, 2)
      if (v.tremolo !== undefined || v.tremolosync !== undefined) head = tremolo(ctx, head, v, t0, stopAt, input.cps)
      if (v.compressor !== undefined) {
        const [th, ra, kn, at, re] = String(v.compressor).split(':').map(Number)
        const c = ctx.createDynamicsCompressor()
        if (Number.isFinite(th)) c.threshold.value = th
        if (Number.isFinite(ra)) c.ratio.value = ra
        if (Number.isFinite(kn)) c.knee.value = kn
        if (Number.isFinite(at)) c.attack.value = at
        if (Number.isFinite(re)) c.release.value = re
        link(c)
      }
      if (v.pan !== undefined || v.autopan !== undefined) {
        const pn = ctx.createStereoPanner()
        if (v.pan !== undefined) setParam(pn.pan, v.pan, t0, (y) => Math.max(-1, Math.min(1, y * 2 - 1)))
        if (v.autopan !== undefined) autopan(ctx, pn, v, t0, stopAt)
        link(pn)
      }
      if (e.secbal !== undefined && e.secbal !== 0) {
        // a section copy's place: the voice made two channels (a mono voice as two equal ones, as it is heard
        // unpanned), then each side scaled by sqrt(1 -/+ b), which keeps the power of anything it is given
        const b = Math.max(-1, Math.min(1, e.secbal))
        const up = ctx.createGain()
        up.channelCount = 2; up.channelCountMode = 'explicit'; up.channelInterpretation = 'speakers'
        const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2)
        const gl = ctx.createGain(), gr = ctx.createGain()
        gl.gain.value = Math.sqrt(1 - b); gr.gain.value = Math.sqrt(1 + b)
        link(up); up.connect(split)
        split.connect(gl, 0); split.connect(gr, 1)
        gl.connect(merge, 0, 0); gr.connect(merge, 0, 1)
        head = merge
      }
      if (v.phaser !== undefined || newPhaser(v)) head = newPhaser(v) ? phaserN(ctx, head, v, t0, stopAt + 0.05) : phaser(ctx, head, v, t0, stopAt)
      // (a comb or flanger with feedback rings on after the voice stops: its node lives until the ring is 80 dB down)
      if (v.comb !== undefined) { const ring = ringTime(1 / combHz(v, midi), num(v.combfb, 0.7)); tailEnd = Math.max(tailEnd, stopAt + ring); head = comb(ctx, head, v, t0, stopAt + ring, midi) }
      if (v.flanger !== undefined) { const ring = ringTime(num(v.flangerdelay, 2) / 1000 * 2, num(v.flangerfb, 0.5)); tailEnd = Math.max(tailEnd, stopAt + ring); head = flanger(ctx, head, v, t0, stopAt + ring, input.cps) }
      if (v.chorus !== undefined) head = chorus(ctx, head, v, t0, stopAt)
      if (v.monobelow !== undefined || v.widthabove !== undefined) head = msTools(ctx, head, v, t0)
      // the rotary speaker, last before postgain (a cabinet the voice plays through)
      if (usesRotary(v)) head = rotary(ctx, head, v, t0, stopAt + 0.05)
      if (v.postgain !== undefined) {
        const pg = ctx.createGain()
        setParam(pg.gain, v.postgain, t0)
        link(pg)
      }
      if (e.cutAt !== undefined && e.cutAt < t0 + hold + rel) {
        const cg = ctx.createGain()
        cg.gain.setValueAtTime(1, e.cutAt)
        cg.gain.linearRampToValueAtTime(0, e.cutAt + 0.004)
        link(cg)
      }
      if (e.stealAt !== undefined) {
        const sg = ctx.createGain(), n = 64, c = new Float32Array(n)
        for (let i = 0; i < n; i++) c[i] = (1 + Math.cos((Math.PI * i) / (n - 1))) / 2
        sg.gain.setValueCurveAtTime(c, e.stealAt, RC_XFADE)
        link(sg)
      }

      // ---- orbit
      const outs: AudioNode[] = []
      toOrbit(head, e, t0, outs)
      return { stopAt: Math.max(stopAt, tailEnd), outs: [...outs, head] }
    }

    // swells rendered in sub-passes go straight into their orbit's sum
    // (a live pass starts a swell that is under way where it is, leaves out one that is over, and keeps the
    // ones to come so that a halt takes them back)
    const swellsToCome: { src: AudioBufferSourceNode; at: number }[] = []
    const started = run ? ctx.currentTime : 0
    for (const p of placedAt) {
      const at = p.at - busLat(p.orbit) - masterLat
      for (const [L, o] of orbitLayers(p.orbit)) {
        const buf = SPLIT ? (L === 0 ? p.buf : p.stems?.get(L - 1)) : L === HEARD ? p.buf : p.whole
        if (!buf) continue
        if (run && at + buf.duration <= started) continue
        const src = ctx.createBufferSource()
        src.buffer = buf
        if (run?.gate) { const g = ctx.createGain(); run.gate(p.stem, g); src.connect(g); g.connect(o.sum) }
        else src.connect(o.sum)
        if (at >= started) src.start(at)
        else src.start(0, started - at)
        if (run && at >= started) swellsToCome.push({ src, at })
      }
    }

    // ---- a split render's taps: each layer's master end, made stereo as the destination makes it, a channel
    // to an AnalyserNode. Stopped on a multiple of SPLIT_FRAMES, an analyser holds exactly the frames rendered
    // since the last such stop.
    let splitFailed: unknown
    type Tap = { layer: number; ch: [AnalyserNode, AnalyserNode] }
    function tapLayers(): Tap[] {
      const pull = ctx.createGain()
      pull.gain.value = 0
      pull.connect(ctx.destination)
      return LAYERS.map((L) => {
        const stereo = ctx.createGain()
        stereo.channelCount = 2
        stereo.channelCountMode = 'explicit'
        stereo.channelInterpretation = 'speakers'
        masterOut[L].connect(stereo)
        const sp = ctx.createChannelSplitter(2)
        stereo.connect(sp)
        const ch = [0, 1].map((c) => {
          const a = ctx.createAnalyser()
          a.fftSize = SPLIT_FRAMES
          // one channel, said before the render starts: an analyser that finds out on the first quantum that
          // its input is mono sets itself up again there and loses that quantum (measured: in about half of
          // the renders, on layers that changed from run to run)
          a.channelCount = 1
          a.channelCountMode = 'explicit'
          a.channelInterpretation = 'discrete'
          sp.connect(a, c)
          // (pulled by the destination through a gain of zero: a node nothing listens to may not run)
          a.connect(pull)
          return a
        }) as [AnalyserNode, AnalyserNode]
        return { layer: L, ch }
      })
    }
    /** read number `r` (from 1) of a split render, taken with the render stopped on frame `frame`: the frames
     *  since the read before it, of every layer that sounded in them (the last read is cut at the render's end) */
    function readTaps(taps: Tap[], r: number, frame: number): SplitChunk {
      const at = Math.round(ctx.currentTime * sr)
      if (at !== frame) throw new Error(`a split render stopped on frame ${at}, not ${frame}`)
      const start = (r - 1) * SPLIT_FRAMES
      const frames = Math.min(SPLIT_FRAMES, length - start)
      const layers: SplitChunk['layers'] = []
      for (const t of taps) {
        const channels = t.ch.map((a) => { const x = new Float32Array(SPLIT_FRAMES); a.getFloatTimeDomainData(x); return x.subarray(0, frames) }) as [Float32Array, Float32Array]
        let sounds = false
        for (const x of channels) { for (let i = 0; i < x.length; i++) if (x[i] !== 0) { sounds = true; break } if (sounds) break }
        if (sounds) layers.push({ layer: t.layer, channels })
      }
      return { start, frames, layers }
    }
    // ---- compiled voices (compiled/voice.ts): the notes of a window that share what comes after the voice are one
    // record each in one batch, played by one worklet node, which then goes the way a voice's last node goes
    const compiledHost: CompiledHost = {
      sr, vname, seed: opts.seed, cal,
      downstream: (orbit) => busLat(orbit) + masterLat,
      saw: () => { const i = sawPick(); return { phase: sawPhases[i], level: (sawLevels[i] ??= sawScale(sawPhases[i])) } },
      phase: rand3,
      tolerance: (part, voice, analog) => voiceTol(opts.seed, part, voice, analog),
      drift: driftAt,
      side: (i, n, even) => sawSide(i, n, even),
      filterCurve: (base, depth, env, hold, rc) => filterEnvCurve(base, depth, env, hold, rc, sr / 2),
    }
    const compile = (e: Ev, now: number, batches: Map<string, { batch: VoiceBatch; first: Ev; t0: number }>) => {
      const key = groupKey(e)
      const t0 = e.t - Math.min(busLat(Number(e.value.orbit ?? 1)) + masterLat, Math.max(0, e.t - now))
      let b = batches.get(key)
      if (!b) batches.set(key, (b = { batch: new VoiceBatch(), first: e, t0 }))
      // (every note sets what it sets on its delay line, at its own time, as a voice of the graph does)
      else toOrbit(null, e, t0, [])
      b.batch.add(e, now, compiledHost)
    }
    const playBatch = (b: { batch: VoiceBatch; first: Ev; t0: number }): { stopAt: number; outs: AudioNode[] } => {
      const e = b.first, v = e.value
      let head: AudioNode = new AudioWorkletNode(ctx, 'vos-compiled', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: b.batch.options() })
      if (v.pan !== undefined) {
        const pn = ctx.createStereoPanner()
        pn.pan.value = Math.max(-1, Math.min(1, Number(v.pan) * 2 - 1))
        head.connect(pn); head = pn
      }
      if (v.postgain !== undefined) {
        const pg = ctx.createGain()
        pg.gain.value = Number(v.postgain)
        head.connect(pg); head = pg
      }
      const outs: AudioNode[] = []
      toOrbit(head, e, b.t0, outs)
      return { stopAt: b.batch.stopAt, outs: [...outs, head] }
    }

    // Voices are built window by window while the offline render runs (ctx.suspend), and finished voices
    // are disconnected: a graph holding every voice of a long piece made Chrome's render cost grow with
    // the whole piece instead of with what is sounding.
    if (!opts.windows) for (const e of evs) playEvent(e)
    else {
      // (a pass rendered ahead has to be quicker than the clock: a voice that is over is let go as a render's is)
      const WIN = run ? LIVE_WINDOW : RENDER_WINDOW, keep = run && !(run.ctx instanceof OfflineAudioContext) ? 0.5 : RENDER_KEEP
      const windows = new Map<number, Ev[]>()
      for (const e of evs) { const k = Math.floor(e.t / WIN); if (!windows.has(k)) windows.set(k, []); windows.get(k)!.push(e) }
      const live: { stopAt: number; outs: AudioNode[]; release: () => void }[] = []
      const build = (k: number, now: number) => {
        for (let i = live.length - 1; i >= 0; i--) {
          // (outs from the shared nodes first, so the voice is detached before its anchors go: src/voice/junction.ts)
          if (live[i].stopAt + keep < now) { for (const n of live[i].outs) n.disconnect(); run?.ungate?.(live[i].outs); live[i].release(); live.splice(i, 1) }
        }
        const batches = new Map<string, { batch: VoiceBatch; first: Ev; t0: number }>()
        for (const e of late.splice(0)) {
          try { const [r, release] = collectAnchors(() => fromMidway(e.lateAt!, () => playEvent(e, now))); if (r) live.push({ ...r, release }) } catch (err) { if (!run) throw err }
        }
        for (const e0 of windows.get(k) ?? []) {
          let e = e0
          if (run) {
            // A stretch built late (the page's thread was held past LIVE_AHEAD) holds notes whose time has
            // passed. A browser moves every step set in the past to the present, so the steps of such a note's
            // envelope would land on one instant, and two of them there are refused: the note is moved whole
            // to just ahead of the clock, its own steps as far apart as they were. One that would be over by
            // now is not played at all, so what was missed does not sound in a heap when the thread is back.
            const at = ctx.currentTime + LATE_LEAD
            if (e.t < at) {
              if (e.t + e.dur <= at) continue
              e = shiftEv(e, at - e.t)
            }
          }
          // (a voice that cannot be built is one voice lost, in a live pass: the pass goes on to the next)
          try {
            // a compiled voice takes its turn in the window's order (its random draws are the ones its graph would take)
            if (compiles(e)) { compile(e, now, batches); continue }
            const [r, release] = collectAnchors(() => playEvent(e, now)); if (r) live.push({ ...r, release })
          } catch (err) { if (!run) throw err }
        }
        for (const b of batches.values()) {
          try { const [r, release] = collectAnchors(() => playBatch(b)); live.push({ ...r, release }) } catch (err) { if (!run) throw err }
        }
      }
      if (run) {
        // A live pass: a stretch is built once the clock is within its lead of it (LIVE_AHEAD, or what the
        // player says), at every tick. A tick that comes late builds every stretch that is due; a halt ends
        // the building where it stands.
        const last = Math.floor((liveAt + Math.max(0, ...evs.map((e) => e.t - liveAt))) / WIN)
        let next = Math.floor(liveAt / WIN), stop: (() => void) | undefined
        const lead = () => run.ahead?.() ?? LIVE_AHEAD
        const done = () => { stop?.(); stop = undefined }
        const tick = () => {
          const now = ctx.currentTime, far = lead()
          while (next <= last && next * WIN - far <= now) { build(next, now); next++ }
          if (next > last && stop) { done(); run.onEnd?.() }
        }
        stop = run.every ? run.every(tick) : ((timer) => () => clearInterval(timer))(setInterval(tick, 20))
        tick()
        run.built = () => next * WIN
        run.halt = (ahead = 0) => {
          done()
          // (a page's thread that was held has stretches due: they are this pass's to build, late or not)
          const now = ctx.currentTime, far = lead()
          while (next <= last && (next * WIN - far <= now || next * WIN < now + ahead)) { build(next, now); next++ }
          const at = Math.max(next * WIN, Math.ceil((now + ahead) / WIN) * WIN)
          next = last + 1
          for (const s of swellsToCome) if (s.at >= at) s.src.stop()
          return at
        }
      } else build(0, 0)
      const q = 128 / sr
      if (run) { /* built on its timer */ }
      else if (!SPLIT) {
        for (let k = 1; k * WIN < seconds; k++) {
          const at = Math.floor((k * WIN - (vname === 'vos' ? 0.1 : 0.02)) / q) * q
          // (what the listener throws is its own: the render goes on)
          off!.suspend(at).then(() => { build(k, at); try { opts.progress?.(at) } catch { /* the listener's */ } off!.resume() })
        }
      } else {
        // A split render stops for two things, a window's build and a read of what was rendered since the last
        // read, and a render can be stopped once on a quantum: what falls on one quantum is done in one stop,
        // the read first (it reads up to this quantum, before anything is connected on it).
        const stops = new Map<number, { read?: number; build?: [number, number] }>()
        const stop = (quantum: number) => stops.get(quantum) ?? stops.set(quantum, {}).get(quantum)!
        for (let k = 1; k * WIN < seconds; k++) {
          const quantum = Math.floor((k * WIN - (vname === 'vos' ? 0.1 : 0.02)) / q)
          stop(quantum).build = [k, quantum * q]
        }
        for (let r = 1; r <= reads; r++) stop((r * SPLIT_FRAMES) / 128).read = r
        const taps = tapLayers()
        for (const [quantum, todo] of stops) {
          off!.suspend(quantum * q).then(async () => {
            try {
              if (todo.read !== undefined && !splitFailed) await opts.split!.onChunk(readTaps(taps, todo.read, quantum * 128))
              // once the receiver has thrown nothing more is built: what is left of the render is near silence, and quick
              if (todo.build && !splitFailed) build(todo.build[0], todo.build[1])
            } catch (e) { splitFailed ??= e }
            off!.resume()
          })
        }
      }
    }

    // ---- duck automation on each target (orbit output, or only its wet / dry path), measured: the gain
    // falls to max(0.01, 1 - sqrt(depth)) along an exponential ramp over `duckonset`, then recovers to 1
    // along an exponential ramp over `duckattack`
    const byTarget = new Map<string, typeof ducks>()
    for (const d of ducks) { const k = `${d.orbit}|${d.mode}`; if (!byTarget.has(k)) byTarget.set(k, []); byTarget.get(k)!.push(d) }
    for (const [k, ds] of byTarget) for (const [, o] of orbitLayers(Number(k.split('|')[0]))) {
      const mode = k.split('|')[1]
      ds.sort((a, b) => a.t - b.t)
      const p = mode === 'wet' ? o.wetDuck.gain : mode === 'dry' ? o.dryDuck.gain : mode === 'low' && o.lowDuck ? o.lowDuck.gain : o.out.gain
      // a clipper on the master (or, for wet / dry, on this bus) runs its input early: so does the duck
      const shift = masterLat + (mode === 'wet' || mode === 'dry' ? busLat(Number(k.split('|')[0])) : 0)
      p.setValueAtTime(1, 0)
      const floor = (d: (typeof ds)[number]) => d.db !== undefined && Number.isFinite(d.db) ? Math.max(0.001, 10 ** (-Math.abs(d.db) / 20)) : Math.max(0.01, 1 - Math.sqrt(Math.min(1, Math.max(0, d.depth))))
      if (ds.some((d) => d.hold > 0 || d.curve !== 'exp')) {
        // a shaped pump (duckhold / duckcurve): the whole gain of this target computed here (duck.ts) and played as
        // one value curve per duck, each ending where the next duck starts, sampled every half millisecond
        let lastS = -1
        const shapes = ds.map((d) => {
          const t = Math.max(0, d.t + cal.duckDelay - shift, lastS + 1e-4)
          lastS = t
          return { t, low: floor(d), onset: Math.max(cal.duckonsetMin, d.onset), hold: Math.max(0, d.hold), attack: Math.max(0.001, d.attack), curve: d.curve }
        })
        for (const sg of duckSegments(shapes)) {
          const len = sg.end - sg.t - 1e-6
          if (!(len > 0)) continue
          const n = Math.max(2, Math.ceil(len / 0.0005) + 1)
          const c = new Float32Array(n)
          for (let i = 0; i < n; i++) c[i] = sg.at(sg.t + ((sg.end - sg.t) * i) / (n - 1))
          p.setValueCurveAtTime(c, sg.t, len)
        }
        continue
      }
      // piecewise curve, evaluated so overlapping ducks continue from the current value
      const cur = { t: 0, v: 1, segs: [] as [number, number, number, number][] } // [t0, v0, t1, v1] exponential segments
      const valueAt = (t: number) => {
        for (const [a, va, b, vb] of cur.segs) if (t >= a && t < b) return va * (vb / va) ** ((t - a) / (b - a))
        return 1
      }
      let lastT = -1
      for (const d of ds) {
        const t = Math.max(0, d.t + cal.duckDelay - shift, lastT + 1e-4)
        const low = d.db !== undefined && Number.isFinite(d.db) ? Math.max(0.001, 10 ** (-Math.abs(d.db) / 20)) : Math.max(0.01, 1 - Math.sqrt(Math.min(1, Math.max(0, d.depth))))
        const v0 = Math.max(0.01, valueAt(t))
        const on = Math.max(cal.duckonsetMin, d.onset), at = Math.max(0.001, d.attack)
        cur.segs = cur.segs.filter((sg) => sg[2] <= t)
        cur.segs.push([t, v0, t + on, Math.min(v0, low)], [t + on, Math.min(v0, low), t + on + at, 1])
        p.setValueAtTime(v0, t)
        p.exponentialRampToValueAtTime(Math.min(v0, low), t + on)
        p.exponentialRampToValueAtTime(1, t + on + at)
        lastT = t
      }
    }

    if (SPLIT) {
      // (the render ran on past its end to its last read: the audio is cut back to the length asked for)
      const whole = await off!.startRendering()
      if (splitFailed) throw splitFailed
      const cut = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: sr })
      for (let c = 0; c < 2; c++) cut.getChannelData(c).set(whole.getChannelData(c).subarray(0, length))
      return cut
    }
    // (a live pass has nothing to hand back: it sounds)
    if (run) return new AudioBuffer({ numberOfChannels: 2, length: 1, sampleRate: sr })
    return await off!.startRendering()
  }
}

/** schedule a linear ADSR (peak `peak`) with the gate closing at t0+hold */
export function scheduleEnv(p: AudioParam, t0: number, hold: number, [a, d, s, r]: [number, number, number, number], peak: number) {
  a = Math.max(a, 0.0005)
  d = Math.max(d, 0.0005)
  r = Math.max(r, 0.0005)
  p.setValueAtTime(0, t0)
  if (hold <= a) {
    const v = (hold / a) * peak
    p.linearRampToValueAtTime(v, t0 + hold)
    p.linearRampToValueAtTime(0, t0 + hold + r)
    return
  }
  p.linearRampToValueAtTime(peak, t0 + a)
  if (hold <= a + d) {
    const v = peak * (1 - (1 - s) * ((hold - a) / d))
    p.linearRampToValueAtTime(v, t0 + hold)
    p.linearRampToValueAtTime(0, t0 + hold + r)
    return
  }
  p.linearRampToValueAtTime(peak * s, t0 + a + d)
  p.setValueAtTime(peak * s, t0 + hold)
  p.linearRampToValueAtTime(0, t0 + hold + r)
}

/**
 * Filter envelope (measured): the cutoff moves between f0 (envelope at 0) and f1 (envelope at 1) along
 * exponential ramps; depth > 0: f0 = cutoff, f1 = cutoff * 2^depth; depth < 0: f0 = cutoff * 2^|depth|,
 * f1 = cutoff. The sustain level is linear in Hz between them: fs = f0 + (f1 - f0) * sustain.
 */
function filterEnv(p: AudioParam, base: number, depth: number, env: [number, number, number, number], t0: number, hold: number, rc = false) {
  const { curve, len } = filterEnvCurve(base, depth, env, hold, rc, p.maxValue || 22050)
  p.setValueAtTime(curve[0], t0)
  p.setValueCurveAtTime(curve, t0, len)
}

/** the cutoff a filter envelope writes, 500 points a second (16 to 4000 of them), and the seconds it lasts */
function filterEnvCurve(base: number, depth: number, env: [number, number, number, number], hold: number, rc: boolean, nyq: number): { curve: Float32Array<ArrayBuffer>; len: number } {
  const [a, d, s, r] = env
  const f0 = depth >= 0 ? base : base * 2 ** -depth
  const ratio = 2 ** depth
  // sustain in log-fraction units
  const ls = depth !== 0 ? Math.log2(Math.max(1e-6, 1 + (ratio - 1) * s)) / depth : s
  const len = hold + r + 0.001
  const n = Math.max(16, Math.min(4000, Math.ceil(len * 500)))
  const curve = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * len
    const e = rc ? rcEnvAt(x, [a, d, ls, r], hold) : envVal(x, [a, d, ls, r], hold)
    curve[i] = Math.min(nyq, Math.max(10, f0 * ratio ** e))
  }
  return { curve, len }
}

/** the same filter envelope as a function of x seconds after the onset (for the LFO's combined curve) */
function filterEnvAt(base: number, depth: number, env: [number, number, number, number], hold: number, rc = false): (x: number) => number {
  const [a, d, s, r] = env
  const f0 = depth >= 0 ? base : base * 2 ** -depth
  const ratio = 2 ** depth
  const ls = depth !== 0 ? Math.log2(Math.max(1e-6, 1 + (ratio - 1) * s)) / depth : s
  return (x) => f0 * ratio ** (rc ? rcEnvAt(x, [a, d, ls, r], hold) : envVal(x, [a, d, ls, r], hold))
}

function envVal(x: number, [a, d, s, r]: [number, number, number, number], hold: number) {
  const gate = (y: number) => (y < a ? y / Math.max(a, 1e-9) : y < a + d ? 1 - (1 - s) * (y - a) / Math.max(d, 1e-9) : s)
  if (x <= hold) return gate(x)
  const v0 = gate(hold)
  return x >= hold + r ? 0 : v0 * (1 - (x - hold) / Math.max(r, 1e-9))
}

/** A recorded IR made ready for the convolver: two channels (a mono recording is decorrelated into two by a
 *  different chain of four Schroeder allpasses per side, fixed delays, so the result is the same every render), cut
 *  to `len` seconds with a fade over its last third when a length is given. */
function stereoIR(ctx: BaseAudioContext, src: AudioBuffer, len?: number): AudioBuffer {
  const sr = ctx.sampleRate
  const n = Math.max(1, Math.min(src.length, len !== undefined && len > 0 ? Math.round(len * sr) : src.length))
  const out = ctx.createBuffer(2, n, sr)
  const allpass = (x: Float32Array, msList: number[]): Float32Array => {
    let y = x
    for (const ms of msList) {
      const d = Math.max(1, Math.round((ms / 1000) * sr)), g = 0.6, z = new Float32Array(y.length)
      for (let i = 0; i < y.length; i++) z[i] = -g * y[i] + (i >= d ? y[i - d] + g * z[i - d] : 0)
      y = z
    }
    return y
  }
  for (let c = 0; c < 2; c++) {
    const x = src.getChannelData(Math.min(c, src.numberOfChannels - 1)).subarray(0, n)
    out.getChannelData(c).set(src.numberOfChannels > 1 ? x : allpass(Float32Array.from(x), c === 0 ? [3.1, 5.3, 8.9, 13.7] : [3.7, 6.1, 9.7, 15.1]))
  }
  if (len !== undefined && n < src.length) {
    const f = Math.max(1, Math.floor(n / 3))
    for (let c = 0; c < 2; c++) { const x = out.getChannelData(c); for (let i = 0; i < f; i++) x[n - f + i] *= 0.5 * (1 + Math.cos((Math.PI * (i + 1)) / f)) }
  }
  return out
}

/** decay time of an IR in seconds: the Schroeder integral's fall from -5 to -25 dB, times 3 */
function decayTime(ir: AudioBuffer): number {
  const n = ir.length, edc = new Float64Array(n)
  let acc = 0
  for (let i = n - 1; i >= 0; i--) { for (let c = 0; c < ir.numberOfChannels; c++) { const y = ir.getChannelData(c)[i]; acc += y * y } edc[i] = acc }
  if (!(acc > 0)) return 1
  const at = (db: number) => { const lim = edc[0] * 10 ** (db / 10); for (let i = 0; i < n; i++) if (edc[i] <= lim) return i / ir.sampleRate; return n / ir.sampleRate }
  return 3 * (at(-25) - at(-5))
}

/** Stereo reverb IR (our own design, fitted to Strudel's measured tails): independent noise per channel,
 *  a linear fade-in over `fade` s, an exponential decay reaching -100 dB at 1.5 * size s (-60 dB at
 *  0.9 * size), and a two-pole low-pass that closes from `lp` towards `dim` (reached at the -60 dB point). */
const CAL_T60 = 1.0
function makeIR(ctx: BaseAudioContext, size: number, fade: number, lp: number, dim: number, r: () => number): AudioBuffer {
  const sr = ctx.sampleRate
  const total = 1.5 * Math.max(0.05, size)
  const t60 = CAL_T60 * size
  const len = Math.max(1, Math.floor(total * sr))
  const buf = ctx.createBuffer(2, len, sr)
  for (let c = 0; c < 2; c++) {
    const x = buf.getChannelData(c)
    let y1 = 0, y2 = 0
    for (let i = 0; i < len; i++) {
      const t = i / sr
      const env = 10 ** ((-60 / 20) * (t / t60)) * Math.min(1, t / Math.max(1e-4, fade))
      const fc = lp * Math.pow(dim / lp, t / t60)
      const k = 1 - Math.exp((-2 * Math.PI * Math.min(fc, sr * 0.45)) / sr)
      y1 += k * (r() * 2 - 1 - y1)
      y2 += k * (y1 - y2)
      x[i] = y2 * env
    }
  }
  return buf
}
