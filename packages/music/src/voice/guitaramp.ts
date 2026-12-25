// A guitar amplifier and its speaker, for a bus: `mix(2, { guitaramp: 'lead', cab: 'closed' })`.
//
// An electric guitar is recorded as the signal of its pickup, and what a listener knows as its sound is that signal
// through an amplifier and a loudspeaker. The amplifier works on the sum of the strings, so it belongs on a bus.
//
//   input -> tight high-pass, mid push -> [ asymmetric gain stage -> coupling high-pass ] x 1..2
//         -> tone stack (bass, mid, treble) -> cabinet -> level
//
// Each stage is 4x oversampled; `guitarampLatency` tells the engine how much earlier the bus's voices start.
import { BUTTERWORTH_Q, dbToGain, OS_LATENCY, setParam } from './fx.ts'

type Params = Record<string, any>
interface Model {
  /** dB into each gain stage at ampgain 0, and the bias of the first (its asymmetry gives the even harmonics) */
  stages: number[]; bias: number
  /** Hz: the bass kept out of the first stage, so low notes stay firm when driven */
  tight: number
  /** dB of the push around 800 Hz before the stages */
  push: number
  /** dB that bring the model back to about the level it was fed (measured on a guitar line at -20 dBFS) */
  out: number
}
export const GUITAR_AMPS: Record<string, Model> = {
  clean: { stages: [4], bias: 0.15, tight: 60, push: 0, out: -2 },
  crunch: { stages: [20], bias: 0.3, tight: 110, push: 4, out: -11 },
  lead: { stages: [22, 12], bias: 0.3, tight: 140, push: 6, out: -17 },
}
/** speaker cabinets: [type, Hz, dB or Q, Q] in series. `open` a bright combo, `closed` a 4x12 miked close, `vintage`
 *  fitted (1.4 dB rms, 70 Hz to 8 kHz) to CC0 responses of a real 4x12 with two Vintage 30s: far less above 6 kHz */
const CABS: Record<string, [BiquadFilterType, number, number, number][]> = {
  open: [['highpass', 80, 0, 0.8], ['peaking', 650, -5, 0.6], ['peaking', 3800, 7, 0.6], ['lowpass', 9500, 0, 0.8]],
  closed: [['highpass', 75, 0, 0.9], ['peaking', 115, 3, 1.1], ['peaking', 450, -2, 0.9], ['peaking', 2400, 3, 1], ['peaking', 3600, 4, 2], ['lowpass', 5600, 0, 1.1], ['lowpass', 6500, 0, 0.7]],
  vintage: [['highpass', 110, 0, 0.5], ['peaking', 141, 8.1, 1.12], ['peaking', 1530, -5, 3], ['peaking', 2570, 4.8, 0.83], ['peaking', 4990, 10.9, 2], ['lowpass', 4960, 0, 0.5], ['lowpass', 5430, 0, 0.5]],
  none: [],
}
const RANGE = 8, N = 8193
const curves = new Map<number, Float32Array>()
/** one gain stage: tanh about a bias, unit slope at rest, for inputs of +-RANGE */
function stageCurve(bias: number): Float32Array {
  let c = curves.get(bias)
  if (!c) {
    c = new Float32Array(N)
    const o = Math.tanh(bias), sl = 1 - o * o
    for (let i = 0; i < N; i++) c[i] = (Math.tanh(((i / (N - 1)) * 2 - 1) * RANGE + bias) - o) / sl
    curves.set(bias, c)
  }
  return c
}

export const usesGuitaramp = (P?: Params) => !!P && P.guitaramp !== undefined && P.guitaramp !== null
export const guitarampModel = (P: Params): Model => GUITAR_AMPS[String(P.guitaramp)] ?? GUITAR_AMPS.clean
/** samples the amp delays its bus by */
export const guitarampLatency = (P?: Params) => (usesGuitaramp(P) ? guitarampModel(P!).stages.length * OS_LATENCY['4x'] : 0)

/** `guitaramp` clean | crunch | lead; `ampgain` dB more (or less) into it; `ampbass`, `ampmid`, `amptreble` dB of its
 *  tone controls; `ampout` dB of output; `cab` open | closed | vintage | none (default open for clean, closed for the others) */
export function guitaramp(ctx: BaseAudioContext, input: AudioNode, P: Params, t0 = 0): AudioNode {
  const m = GUITAR_AMPS[String(P.guitaramp)] ?? GUITAR_AMPS.clean
  let h = input
  const link = (n: AudioNode) => { h.connect(n); h = n }
  const eq = (type: BiquadFilterType, hz: number, db: unknown, q = BUTTERWORTH_Q) => {
    const b = ctx.createBiquadFilter()
    b.type = type; b.frequency.value = hz; b.Q.value = q
    setParam(b.gain, db, t0)
    link(b)
  }
  const gain = (x: unknown, f: (db: number) => number) => { const g = ctx.createGain(); setParam(g.gain, x, t0, f); link(g) }
  eq('highpass', m.tight, 0)
  if (m.push) eq('peaking', 800, m.push, 0.6)
  m.stages.forEach((drive, i) => {
    gain(i === 0 ? P.ampgain ?? 0 : 0, (db) => dbToGain(drive + db) / RANGE)
    const ws = ctx.createWaveShaper()
    ws.curve = stageCurve(i === 0 ? m.bias : 0) as Float32Array<ArrayBuffer>
    ws.oversample = '4x'
    link(ws)
    eq('highpass', 25, 0) // the coupling capacitor: a biased stage leaves an offset
  })
  if (P.ampbass !== undefined) eq('lowshelf', 180, P.ampbass)
  if (P.ampmid !== undefined) eq('peaking', 700, P.ampmid, 0.7)
  if (P.amptreble !== undefined) eq('highshelf', 2200, P.amptreble)
  const cab = CABS[String(P.cab ?? '')] ?? CABS[m === GUITAR_AMPS.clean ? 'open' : 'closed']
  for (const [type, hz, db, q] of cab) eq(type, hz, db, type === 'highpass' || type === 'lowpass' ? 20 * Math.log10(q) : q)
  gain(P.ampout ?? 0, (db) => dbToGain(m.out + db))
  return h
}
