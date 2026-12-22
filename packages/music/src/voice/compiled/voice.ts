// Compiled voices: a note the kernel can play (worklets: compiled/worklet.ts, compiled/kernel.c) is written as a
// record here, by the same law the node graph follows in engine.ts, and every such note a window of a bus starts
// is played by one AudioWorklet node in place of a graph of nodes a note.
//
// What the kernel plays today is the supersaw: its stack of saws with their detune, pan law, start phases, analog
// tolerance and drift, a bend, the RC amplitude envelope, gain and velocity, the VCA warmth, velocity tone, and the
// low-pass and high-pass with their envelopes, key tracking and velocity routings. A note that asks for anything
// else is left to the node graph (compilable() says which), so a piece sounds whole either way.

import { first, isLane } from '../fx.ts'
import { ampEnvelope, midiToHz, noteToMidi, rcEnvAt, RC_END, RC_OVERSHOOT, RC_TAU, subEnvelope, voicing, type VoicingName } from '../params.ts'
import { COMPILED_LATENCY } from './worklet.ts'

/** the record's layout, in 32-bit words (kernel.c's enum) */
export const V = {
  STATE: 0, START: 1, END: 2, NSAW: 3, GAIN: 4, SATK: 5, ENVLVL: 6, ENVSEG: 7, SEG: 8, LP: 33, HP: 40, VTHZ: 47, BEND: 48, F0: 52,
  FSTATE: 53, G: 73, PHASE: 77, INC: 93, GL: 109, GR: 125, CENTS: 141, COFF: 157, CN: 173, CS0: 189, CRATE: 205, WORDS: 221,
}
const MAXSAW = 16, N = 256

/**
 * The level of one of the node graph's saws against a saw of full swing. The graph's saw is a PeriodicWave of 2048
 * partials with a random start phase, and the browser scales a PeriodicWave so that the peak of its table (4096
 * points at these sample rates, partials 1 to 2047) is 1. That peak is the overshoot beside the step, and how much of
 * it the table's points catch depends on where the step falls between two of them, so the scale runs from 0.85 to
 * 0.97 with the phase. The kernel's saws are given the same scale, saw by saw, so a compiled voice is at the graph's
 * level. (Checked: one saw of each, unfiltered, RMS against RMS, within 0.2%.)
 */
export function sawScale(phase: number): number {
  const N = 4096, K = 2047, n0 = Math.floor(((Math.PI - phase) / (2 * Math.PI)) * N)
  let peak = 0
  for (let n = n0 - 6; n <= n0 + 7; n++) {
    let x = 0
    for (let k = 1; k <= K; k++) x += (2 / (Math.PI * k)) * (k % 2 ? 1 : -1) * Math.sin(k * ((2 * Math.PI * n) / N + phase))
    peak = Math.max(peak, Math.abs(x))
  }
  return 1 / peak
}

/** what the kernel reads of a note */
const VOICE = new Set(['s', 'note', 'freq', 'n', 'velocity', 'gain', 'attack', 'decay', 'sustain', 'release', 'unison', 'detune', 'spread', 'sawpan',
  'cutoff', 'resonance', 'lpenv', 'lpattack', 'lpdecay', 'lpsustain', 'lprelease', 'hcutoff', 'hresonance', 'hpenv', 'hpattack', 'hpdecay',
  'hpsustain', 'hprelease', 'ftype', 'lpslope', 'hpslope', 'bend', 'veltone', 'velgate', 'analog', 'oscphase', 'envcurve', 'lpkey', 'hpkey',
  'envkey', 'lpvel', 'lpenvvel', 'attvel', 'vcasat', 'clip'])
/** what the engine's own nodes do after the voice, once for every voice that shares them (group() below) */
const AFTER = ['orbit', 'pan', 'postgain', 'dry', 'room', 'roomsize', 'roomfade', 'roomlp', 'roomdim', 'roomtype', 'roomgate', 'roompre', 'roomhp', 'delay', 'dline']
/** what is read from the event list before any voice is built, or set on the delay line a note at a time */
const ELSEWHERE = new Set(['groove', 'groovevel', 'groovehuman', 'duckorbit', 'duckdepth', 'duckonset', 'duckattack', 'duckdb', 'duckmode', 'duckhold',
  'duckcurve', 'duckfreq', 'delaytime', 'delayfeedback', 'delaysync', 'delaylp', 'delayhp', 'pingpong', 'delaysat'])
const AFTER_SET = new Set(AFTER)

export interface CompilableEvent {
  t: number; dur: number; value: Record<string, any>
  sample?: number; model?: string; bounce?: string; mute?: boolean; stem?: number; sec?: number; secbal?: number; ir?: number
  chain?: unknown; chainEnd?: number; slurIn?: number; slurOut?: unknown; cutAt?: number; voice?: number; fromLevel?: number; stealAt?: number
}

const has = (v: Record<string, any>, k: string) => v[k] !== undefined && v[k] !== null

/** can the kernel play this note whole? `models` is the ftype names a worklet filter model answers to */
export function compilable(e: CompilableEvent, vname: VoicingName, models: (ftype: string) => boolean): boolean {
  const v = e.value
  if (v.s !== 'supersaw') return false
  if (e.sample !== undefined || e.model !== undefined || e.bounce !== undefined || e.chain || e.chainEnd !== undefined || e.slurIn !== undefined ||
    e.slurOut || e.cutAt !== undefined || e.stealAt !== undefined || e.fromLevel !== undefined || (e.secbal !== undefined && e.secbal !== 0)) return false
  for (const k of Object.keys(v)) {
    if (!has(v, k) || ELSEWHERE.has(k)) continue
    if (!VOICE.has(k) && !AFTER_SET.has(k)) return false
    if (isLane(v[k]) && k !== 'bend') return false
  }
  const vc = voicing(v, vname)
  if (!vc.rc) return false
  // the warmth's tanh is held to the range its approximant is good for
  if (vc.vcasat > 0.2) return false
  if (Math.round(Number(v.unison ?? 5)) > MAXSAW) return false
  if (has(v, 'ftype') && (models(String(v.ftype)) || !['12db', '24db', '2'].includes(String(v.ftype)))) return false
  return true
}

/** the nodes after the voice are shared by the notes that agree on all of this */
export const groupKey = (e: CompilableEvent) => JSON.stringify([AFTER.map((k) => (has(e.value, k) ? e.value[k] : null)), e.ir ?? null, !!e.mute, e.stem ?? null])

export interface CompiledHost {
  sr: number
  vname: VoicingName
  seed: number
  cal: { oscLevel: number; gain: number; lpq: number; hpq: number; fenv: [number, number, number, number] }
  /** seconds a voice of this orbit is delayed after it leaves the voice (its bus and the master) */
  downstream(orbit: number): number
  /** the draw a supersaw's oscillator takes for its wave: that wave's start phase (radians) and its level (sawScale) */
  saw(): { phase: number; level: number }
  /** the draw a free-running oscillator takes for its phase, 0..1 */
  phase(): number
  tolerance(part: string, voice: number, analog: number): { key: number; cents: number[]; cut: number; env: number; lvl: number }
  drift(key: number, osc: number, t: number, analog: number): number
  /** which side saw i of n sits on: -1 left, 1 right, 0 centre */
  side(i: number, n: number, even: boolean): number
  /** the cutoff curve of a filter envelope and the seconds it lasts (engine.ts filterEnvCurve) */
  filterCurve(base: number, depth: number, env: [number, number, number, number], hold: number, rc: boolean): { curve: Float32Array; len: number }
}

/** the records and curves of the compiled voices one node plays */
export class VoiceBatch {
  words: number[] = []
  floats = new Map<number, number>()
  pool: number[] = []
  count = 0
  stopAt = 0
  private at = 0
  private int(i: number, x: number) { this.words[this.at + i] = x | 0 }
  private float(i: number, x: number) { this.floats.set(this.at + i, x); this.words[this.at + i] = 0 }
  private curve(c: ArrayLike<number>): number { const off = this.pool.length; for (let i = 0; i < c.length; i++) this.pool.push(c[i]); return off }

  /** add one note (compilable() said yes). `now` is the context time the voice is built at. */
  add(e0: CompilableEvent, now: number, host: CompiledHost) {
    const { sr, cal } = host, SR2 = sr * 2
    const v = e0.value
    const lat = Math.min(COMPILED_LATENCY / sr + host.downstream(Number(v.orbit ?? 1)), Math.max(0, e0.t - now))
    const t0 = e0.t - lat
    this.at = this.count * V.WORDS
    for (let i = 0; i < V.WORDS; i++) this.words[this.at + i] = 0

    // ---- the law, as engine.ts playEvent has it
    let env = ampEnvelope(v, false)
    const vel = Number(v.velocity ?? 1)
    const vt = has(v, 'veltone') ? Number(first(v.veltone)) : 0
    const vg = has(v, 'velgate') ? Number(first(v.velgate)) : vt
    const short = vg > 0 ? 1 - 0.6 * Math.min(1, vg) * Math.max(0, 1 - vel) : 1
    if (short < 1) env = [env[0], env[1] * short, env[2], Math.max(env[3], 0.03)]
    let midi = v.note !== undefined ? noteToMidi(v.note) : 36
    if (!Number.isFinite(midi)) midi = 36
    const freq = v.freq !== undefined ? Number(v.freq) : midiToHz(midi)
    const vc = voicing(v, host.vname)
    const tol = vc.analog > 0 ? host.tolerance(`${v.orbit ?? 1}|${v.s}`, e0.voice ?? 0, vc.analog) : null
    {
      let k = tol ? tol.env : 1
      if (vc.envkey) k *= 2 ** ((-vc.envkey * (midi - 60)) / 24)
      const ka = 1 + 2 * vc.attvel * Math.max(0, 1 - vel)
      if (k !== 1 || ka !== 1) env = [env[0] * k * ka, env[1] * k, env[2], env[3] * k]
    }
    const [a, d, s, r] = env
    let hold = e0.dur
    if (short < 1) hold *= short
    const end = RC_END * Math.max(r, 1e-4)
    const stopAt = t0 + hold + end + 0.005 + 0.01
    const start = Math.ceil(t0 * SR2 - 1e-9)
    this.int(V.START, start)
    this.int(V.END, Math.ceil((stopAt + 0.1) * SR2))
    this.stopAt = Math.max(this.stopAt, stopAt + 0.1 + (2 * 128) / sr)

    // ---- the amplitude envelope (params.ts scheduleEnvRC), a segment a stage, each from its exact level
    const T = 1 + RC_OVERSHOOT, tauA = Math.max(a, 1e-4) / Math.log(T / RC_OVERSHOOT), tauD = Math.max(d, 1e-4) / RC_TAU, tauR = Math.max(r, 1e-4) / RC_TAU
    const tA = tauA * Math.log(T / (T - 1))
    const c = (tau: number) => 1 - Math.exp(-1 / (SR2 * tau))
    const seg = (i: number, at: number, v0: number, target: number, cc: number, dd: number) => {
      const o = V.SEG + i * 5
      this.int(o, at); this.float(o + 1, v0); this.float(o + 2, target); this.float(o + 3, cc); this.float(o + 4, dd)
    }
    const sampleAt = (t: number) => Math.ceil(t * SR2 - 1e-9)
    const vh = rcEnvAt(hold, env, hold)
    seg(0, start, T - T * Math.exp(-(start / SR2 - t0) / tauA), T, c(tauA), 0)
    const sR = sampleAt(t0 + hold)
    if (hold > tA) {
      const sD = sampleAt(t0 + tA)
      seg(1, sD, s + (1 - s) * Math.exp(-(sD / SR2 - (t0 + tA)) / tauD), s, c(tauD), 0)
    } else seg(1, sR, NaN, T, c(tauA), 0)
    seg(2, sR, vh * Math.exp(-(sR / SR2 - (t0 + hold)) / tauR), 0, c(tauR), 0)
    const tE = t0 + hold + end, sE = sampleAt(tE), vE = vh * Math.exp(-end / tauR)
    seg(3, sE, vE * (1 - (sE / SR2 - tE) / 0.005), 0, 0, -vE / (0.005 * SR2))
    seg(4, sampleAt(tE + 0.005), 0, 0, 1, 0)

    const lvlK = tol ? 10 ** (tol.lvl / 20) : 1
    this.float(V.GAIN, Number(v.gain ?? cal.gain) * vel * lvlK)
    this.float(V.SATK, vc.vcasat > 0 ? 1 + 5 * vc.vcasat : 0)
    if (vt > 0 && vel < 1) this.float(V.VTHZ, Math.min(sr / 2, 20000 * 2 ** (-5.5 * Math.min(1, vt) * Math.max(0, 1 - vel))))

    // ---- the filters (engine.ts filterStage): sections, damping, and the cutoff as a value or a curve
    const ftype = String(v.ftype ?? '12db')
    const filter = (o: number, type: 'lowpass' | 'highpass', fk: string, q: number, pre: string, envOn: boolean) => {
      const slope = type === 'highpass' ? v.hpslope : v.lpslope
      const steep = slope == null ? ftype === '24db' || ftype === '2' : Number(slope) >= 24
      let fe = Number(v[`${pre}env`] ?? 0)
      let mult = tol ? tol.cut : 1
      const kt = type === 'lowpass' ? vc.lpkey : vc.hpkey
      if (kt) mult *= 2 ** ((kt * (midi - 60)) / 12)
      if (type === 'lowpass') { mult *= 2 ** (vc.lpvel * (Math.min(1, vel) - 1)); fe *= 1 - vc.lpenvvel * Math.max(0, 1 - vel) }
      const base = Math.min(sr / 2, Math.max(1, Number(v[fk]) * mult))
      this.int(o, steep ? 2 : 1)
      // (the biquad's Q is in dB for these two types: 1 / the linear Q is the filter's damping)
      this.float(o + 1, 10 ** (-q / 20))
      this.float(o + 2, base)
      if (envOn) {
        let fenv = subEnvelope(v, pre, cal.fenv)
        if (tol) fenv = [fenv[0] * tol.env, fenv[1] * tol.env, fenv[2], fenv[3] * tol.env]
        const { curve, len } = host.filterCurve(base, fe, fenv, hold, vc.rc)
        this.int(o + 3, this.curve(curve)); this.int(o + 4, curve.length); this.int(o + 5, Math.round(t0 * SR2)); this.float(o + 6, (curve.length - 1) / (len * SR2))
      }
    }
    if (has(v, 'cutoff')) filter(V.LP, 'lowpass', 'cutoff', Number(v.resonance ?? cal.lpq), 'lp',
      Number(v.lpenv ?? 0) !== 0 || ['lpattack', 'lpdecay', 'lpsustain', 'lprelease'].some((k) => v[k] !== undefined))
    if (has(v, 'hcutoff')) filter(V.HP, 'highpass', 'hcutoff', Number(v.hresonance ?? cal.hpq), 'hp', Number(v.hpenv ?? 0) !== 0)

    // ---- a bend: cents on every saw, a value or a lane from the note's start
    let bend0 = 0
    if (has(v, 'bend')) {
      const lane = isLane(v.bend) ? v.bend.lane.map((y: number) => y * 100) : [Number(v.bend) * 100]
      bend0 = lane[0]
      this.int(V.BEND, this.curve(lane)); this.int(V.BEND + 1, lane.length); this.int(V.BEND + 2, Math.round(t0 * SR2))
      this.float(V.BEND + 3, isLane(v.bend) ? 1 / (v.bend.dt * SR2) : 0)
    }

    // ---- the saws (engine.ts, the supersaw source): detune, sides, start phases, tolerance and drift
    const n = Math.max(1, Math.round(Number(v.unison ?? 5)))
    const det = Number(v.detune ?? 0.18)
    const spread = n > 1 ? Number(v.spread ?? 0.6) : 0
    const even = String(v.sawpan) === 'even'
    const level = cal.oscLevel * (e0.sec ?? 1)
    const q0 = Math.floor(start / N) * N
    this.int(V.NSAW, n)
    this.float(V.F0, freq / SR2)
    for (let i = 0; i < n; i++) {
      const cents = n > 1 ? (i / (n - 1) - 0.5) * det * 100 : 0
      const side = host.side(i, n, even)
      const saw = host.saw(), wave = saw.phase
      const g = (1 / Math.sqrt(n)) * level * saw.level
      this.float(V.GL + i, g * Math.sqrt((1 - side * spread) / 2))
      this.float(V.GR + i, g * Math.sqrt((1 + side * spread) / 2))
      let at = t0, cents0 = cents
      if (vc.analog > 0 || vc.phase !== undefined) {
        const ph = vc.phase ?? host.phase()
        at = Math.max(now, t0 - ph / Math.max(1, freq))
        if (tol) {
          // the oscillator's own detune timeline: 50 points a second from its start to its stop, as the graph writes it
          const len = stopAt - at, m = Math.max(2, Math.ceil(len * 50) + 1), cv = new Float32Array(m)
          for (let j = 0; j < m; j++) cv[j] = cents + tol.cents[i % 8] + host.drift(tol.key, i, at + (j / (m - 1)) * len, vc.analog)
          cents0 = cv[0]
          this.int(V.COFF + i, this.curve(cv)); this.int(V.CN + i, m); this.int(V.CS0 + i, Math.round(at * SR2)); this.float(V.CRATE + i, (m - 1) / (len * SR2))
        }
      }
      this.float(V.CENTS + i, cents)
      // the phase the graph's oscillator has reached at the envelope's first sample, then walked back to the
      // start of the quantum the kernel takes the voice up in
      const cycles = (start / SR2 - at) * freq * 2 ** (cents0 / 1200) + wave / (2 * Math.PI) + 0.5
      const back = (start - q0) * (freq / SR2) * 2 ** ((cents0 + bend0) / 1200)
      const p = cycles - back
      this.float(V.PHASE + i, p - Math.floor(p))
    }
    this.count++
  }

  /** what the node is made with */
  options(): { records: Int32Array; pool: Float32Array; words: number } {
    const records = new Int32Array(this.count * V.WORDS), f = new Float32Array(records.buffer)
    records.set(this.words.slice(0, records.length))
    for (const [i, x] of this.floats) f[i] = x
    return { records, pool: Float32Array.from(this.pool), words: V.WORDS }
  }
}
