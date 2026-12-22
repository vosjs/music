// The drum bus (browser side): one effect for a group of drums. In order: a compressor laid beside the signal, a
// drive with a crunch of the mid and high band beside it, a low-pass that takes the fizz off both, a transient stage above
// 100 Hz, and a tuned low boom that rings after each hit. This engine's own MIT code from public DSP knowledge:
// static waveshapers (tanh, a 4th-order limiter curve, a clip, a sine fold), parallel compression, the
// envelope-difference transient stage of fx2.ts and a two-pole resonator.
//
// Every band here is split by a first-order high-pass and put back as a difference (x + c (f(high) - high)), so
// the parts meet without a phase turn: nothing dips at a crossover, and `drummix` blends with the dry drums cleanly.

import { BUTTERWORTH_Q, compressor, dbToGain, first, OS_LATENCY, setParam } from './fx.ts'
import { transient } from './fx2.ts'

type Params = Record<string, any>
const has = (P: Params, k: string) => P[k] !== undefined && P[k] !== null
const num = (x: any, d: number) => (x === undefined || x === null || !Number.isFinite(first(x)) ? d : first(x))

/** any stage set switches the whole effect on; the rest (`drumtype`, `drumboomhz`, `drumboomdecay`, `drummix`) shape one */
const STAGES = ['drumbus', 'drumcomp', 'drumcrunch', 'drumdamp', 'drumpunch', 'drumbody', 'drumboom']
export const usesDrumbus = (P: Params | undefined) => !!P && STAGES.some((k) => has(P, k))
/** the worklet modules a bus needs loaded: the compressor's, and the transient stage's */
export const drumbusComp = (P: Params | undefined) => usesDrumbus(P) && has(P!, 'drumcomp')
export const drumbusTransient = (P: Params | undefined) => usesDrumbus(P) && (has(P!, 'drumpunch') || has(P!, 'drumbody'))
/** samples a drum bus delays its input by (the engine starts the voices that feed it that much earlier): one
 *  oversampled stage, since the drive and the crunch run side by side */
export const drumbusLatency = (P: Params | undefined) => (usesDrumbus(P) ? OS_LATENCY['4x'] : 0)

/** where the crunch band and the transient band begin, Hz */
const CRUNCH_HZ = 500, PUNCH_HZ = 100
/** gain into the drive at `drumbus` 1, dB */
const DRIVE_DB = 24
const RANGE = 16
const curves = new Map<string, Float32Array>()

/** the drive's transfer curve before its gains: soft (tanh), medium (a limiter: straight, then flat) or hard (a clip) */
export const drumShape = (type: string, x: number): number =>
  type === 'hard' ? Math.max(-1, Math.min(1, x)) : type === 'medium' ? x / (1 + x ** 4) ** 0.25 : Math.tanh(x)
/** a hit that peaks here keeps its peak at any drive: what is under it comes up, what is over it is held down */
const HELD = 0.5
/** at drive d (0..1): the gain into the curve, the gain out of it, and how much of the signal goes through it. Under
 *  0.1 the drive fades in from the clean signal, so 0 is no drive at all; both gains stay near 1 there, which is
 *  what keeps a drive that moves from jumping */
export function drumDrive(type: string, d: number): [number, number, number] {
  const y = Math.max(0, Math.min(1, d)), into = dbToGain(y * DRIVE_DB)
  return [into, HELD / drumShape(type, HELD * into), Math.min(1, y * 10)]
}
/** the crunch: a sine fold, 6 dB up on quiet material and turning back on itself past 0.4 */
const CRUNCH_K = 4
export const crunchShape = (x: number): number => (2 / CRUNCH_K) * Math.sin(CRUNCH_K * x)

function shaper(ctx: BaseAudioContext, key: string, f: (x: number) => number): WaveShaperNode {
  if (!curves.has(key)) curves.set(key, Float32Array.from({ length: 32769 }, (_, i) => f(((i / 32768) * 2 - 1) * RANGE)))
  const ws = ctx.createWaveShaper()
  ws.curve = curves.get(key)! as Float32Array<ArrayBuffer>
  ws.oversample = '4x'
  return ws
}
/** x minus a first-order low-pass of x: the high band whose sum with that low-pass is x itself */
function highs(ctx: BaseAudioContext, input: AudioNode, hz: number): AudioNode {
  const w = Math.tan((Math.PI * hz) / ctx.sampleRate), n = 1 + w
  const f = ctx.createIIRFilter([1 / n, -1 / n], [1, (w - 1) / n])
  input.connect(f)
  return f
}
/** a clean path beside an oversampled one, as late as it */
const delayed = (ctx: BaseAudioContext, input: AudioNode): AudioNode => {
  const d = ctx.createDelay(0.01)
  d.delayTime.value = OS_LATENCY['4x'] / ctx.sampleRate
  input.connect(d)
  return d
}

/** The boom's pitch in Hz, its ring as a filter Q (decay = seconds to fall by 60 dB), and the gain that keeps a long
 *  ring as loud as a short one after a hit. */
export function boomOf(P: Params): { f: number; q: number; gain: number } {
  const f = Math.max(20, Math.min(200, num(P.drumboomhz, 50)))
  const t60 = Math.max(0.05, Math.min(4, num(P.drumboomdecay, 0.4)))
  const q = (Math.PI * f * t60) / Math.log(1000)
  return { f, q, gain: Math.max(1, q / 4) }
}

/** drum bus: `drumbus` drive 0..1, `drumtype` soft | medium | hard, `drumcomp` 0..1 of a fast compressor beside the
 *  signal, `drumcrunch` 0..1 of a sine fold above 500 Hz, `drumdamp` a low-pass in Hz after both, `drumpunch` and
 *  `drumbody` dB more (+) or less (-) of each onset and of what follows it, above 100 Hz, `drumboom` 0..1 of a low
 *  ring at `drumboomhz` that lasts `drumboomdecay` s, `drummix` 0..1 against the dry drums. */
export function drumbus(ctx: BaseAudioContext, input: AudioNode, P: Params, t0: number, end: number): AudioNode {
  let h: AudioNode = input
  if (has(P, 'drumcomp')) h = compressor(ctx, h, { comp: -24, ratio: 4, knee: 6, compattack: 0.003, comprelease: 0.12, makeup: 10, compmix: P.drumcomp }, undefined, t0)

  const drive = P.drumbus ?? 0
  const type = ['medium', 'hard'].includes(String(P.drumtype)) ? String(P.drumtype) : 'soft'
  // what is set after an oversampled stage moves that much later, with the sound that comes out of it
  const t1 = t0 + OS_LATENCY['4x'] / ctx.sampleRate
  const pre = ctx.createGain(), post = ctx.createGain(), clean = ctx.createGain(), driven = ctx.createGain()
  setParam(pre.gain, drive, t0, (d) => drumDrive(type, d)[0] / RANGE)
  setParam(post.gain, drive, t1, (d) => drumDrive(type, d)[1] * drumDrive(type, d)[2])
  setParam(clean.gain, drive, t1, (d) => 1 - drumDrive(type, d)[2])
  const ws = shaper(ctx, type, (x) => drumShape(type, x))
  h.connect(pre); pre.connect(ws); ws.connect(post); post.connect(driven)
  delayed(ctx, h).connect(clean); clean.connect(driven)
  if (has(P, 'drumcrunch')) {
    const hi = highs(ctx, h, CRUNCH_HZ), sum = ctx.createGain()
    const into = ctx.createGain(), wet = ctx.createGain(), less = ctx.createGain(), fold = shaper(ctx, 'crunch', crunchShape)
    into.gain.value = 1 / RANGE
    setParam(wet.gain, P.drumcrunch, t1)
    setParam(less.gain, P.drumcrunch, t1, (c) => -c)
    hi.connect(into); into.connect(fold); fold.connect(wet); wet.connect(sum)
    delayed(ctx, hi).connect(less); less.connect(sum)
    driven.connect(sum)
    h = sum
  } else h = driven
  if (has(P, 'drumdamp')) {
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.Q.value = BUTTERWORTH_Q
    setParam(lp.frequency, P.drumdamp, t0, (f) => Math.min(ctx.sampleRate / 2, Math.max(200, f)))
    h.connect(lp)
    h = lp
  }
  if (has(P, 'drumpunch') || has(P, 'drumbody')) {
    const hi = highs(ctx, h, PUNCH_HZ), sum = ctx.createGain(), less = ctx.createGain()
    less.gain.value = -1
    transient(ctx, hi, { tattack: P.drumpunch, tsustain: P.drumbody }, t0, end).connect(sum)
    hi.connect(less); less.connect(sum)
    h.connect(sum)
    h = sum
  }
  if (has(P, 'drumboom')) {
    const { f, q, gain } = boomOf(P)
    const ring = ctx.createBiquadFilter(), g = ctx.createGain(), sum = ctx.createGain()
    ring.type = 'bandpass'
    ring.frequency.value = f
    ring.Q.value = q
    setParam(g.gain, P.drumboom, t0, (x) => x * gain)
    h.connect(ring); ring.connect(g); g.connect(sum)
    h.connect(sum)
    h = sum
  }
  if (!has(P, 'drummix')) return h
  const out = ctx.createGain(), wet = ctx.createGain(), dry = ctx.createGain()
  setParam(wet.gain, P.drummix, t0)
  setParam(dry.gain, P.drummix, t0, (m) => 1 - m)
  h.connect(wet); wet.connect(out)
  delayed(ctx, input).connect(dry); dry.connect(out)
  return out
}
