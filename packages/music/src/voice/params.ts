// Control-name normalisation and envelope defaults for the voice engine. Pure functions, shared by the
// browser engine and the node-side tools. Behaviour was matched to Strudel by black-box measurement
// (scripts/voice-calibrate.ts); see docs/engine-voice-notes.md.

/** aliases Strudel accepts for the same control (the exported event list mostly uses the right-hand names) */
const ALIASES: Record<string, string> = {
  lpf: 'cutoff', ctf: 'cutoff', lp: 'cutoff', hpf: 'hcutoff', hp: 'hcutoff', bpf: 'bandf', bp: 'bandf',
  lpq: 'resonance', hpq: 'hresonance', bpq: 'bandq', fm: 'fmi', lpe: 'lpenv', lpa: 'lpattack', lpd: 'lpdecay',
  lps: 'lpsustain', lpr: 'lprelease', att: 'attack', dec: 'decay', sus: 'sustain', rel: 'release', vel: 'velocity',
  dt: 'delaytime', delayt: 'delaytime', dfb: 'delayfeedback', delayfb: 'delayfeedback', sz: 'roomsize', size: 'roomsize',
  rsize: 'roomsize', duck: 'duckorbit', o: 'orbit', patt: 'pattack', pdec: 'pdecay', prel: 'prelease', dist: 'distort',
  legato: 'clip', vibrato: 'vib', v: 'vib', vmod: 'vibmod',
  // accord voice core (docs/engine-extensions.md section 9): names proposed by the research notes
  lpkt: 'lpkey', keytrack: 'lpkey', hpkt: 'hpkey', dkt: 'envkey', velcutoff: 'lpvel',
}

export function normalize(v: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {}
  for (const [k, x] of Object.entries(v)) out[ALIASES[k] ?? k] = x
  // "freq:q" style compound values
  for (const [f, q] of [['cutoff', 'resonance'], ['hcutoff', 'hresonance'], ['bandf', 'bandq']] as const) {
    if (typeof out[f] === 'string' && out[f].includes(':')) { const [a, b] = out[f].split(':').map(Number); out[f] = a; out[q] ??= b }
  }
  if (typeof out.room === 'string' && out.room.includes(':')) { const [a, b] = out.room.split(':').map(Number); out.room = a; out.roomsize ??= b }
  if (typeof out.delay === 'string' && out.delay.includes(':')) { const [a, b, c] = out.delay.split(':').map(Number); out.delay = a; out.delaytime ??= b; out.delayfeedback ??= c }
  if (typeof out.vib === 'string' && out.vib.includes(':')) { const [a, b] = out.vib.split(':').map(Number); out.vib = a; out.vibmod ??= b }
  if (typeof out.adsr === 'string') { const [a, d, s, r] = out.adsr.split(':').map(Number); out.attack ??= a; out.decay ??= d; out.sustain ??= s; out.release ??= r }
  return out
}

const has = (v: Record<string, any>, k: string) => v[k] !== undefined && v[k] !== null

/**
 * Amplitude ADSR as Strudel resolves it (measured):
 * - nothing set: attack 0.001, decay 0.05, sustain 0.6, release 0.01 (samples: sustain 1)
 * - anything set: missing attack 0.001, decay 0.001, release 0.01; missing sustain is 0.001 (-60 dB,
 *   not 0: an audible floor under long notes) when decay is set, else 1
 */
export function ampEnvelope(v: Record<string, any>, sample = false): [number, number, number, number] {
  const keys = ['attack', 'decay', 'sustain', 'release']
  // samples and soundfonts: no decay by default (sustain 1)
  if (!keys.some((k) => has(v, k))) return sample ? [0.001, 0.001, 1, 0.01] : [0.001, 0.05, 0.6, 0.01]
  const s = has(v, 'sustain') ? Number(v.sustain) : has(v, 'decay') ? 0.001 : 1
  return [Number(v.attack ?? 0.001), Number(v.decay ?? 0.001), s, Number(v.release ?? 0.01)]
}

/** a generic secondary envelope (filter / pitch / fm): same resolution with a prefix; `dflt` when nothing is set */
export function subEnvelope(v: Record<string, any>, pre: string, dflt: [number, number, number, number]): [number, number, number, number] {
  const k = (x: string) => `${pre}${x}`
  if (!['attack', 'decay', 'sustain', 'release'].some((x) => has(v, k(x)))) return dflt
  const s = has(v, k('sustain')) ? Number(v[k('sustain')]) : has(v, k('decay')) ? 0 : 1
  return [Number(v[k('attack')] ?? 0.001), Number(v[k('decay')] ?? 0.001), s, Number(v[k('release')] ?? 0.01)]
}

/** value of a linear ADSR (peak 1) at time x after onset when the gate closes at `hold` */
export function envAt(x: number, [a, d, s, r]: [number, number, number, number], hold: number): number {
  const gate = (y: number) => (y < a ? y / Math.max(a, 1e-9) : y < a + d ? 1 - (1 - s) * (y - a) / Math.max(d, 1e-9) : s)
  if (x <= hold) return gate(Math.max(0, x))
  const v0 = gate(hold)
  return x >= hold + r ? 0 : v0 * (1 - (x - hold) / Math.max(r, 1e-9))
}

const noteNames: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
/** 'C4', 'Fs2', 'A#1', 'eb3' -> MIDI (c4 = 60) */
export function noteToMidi(n: string | number): number {
  if (typeof n === 'number') return n
  const m = /^([a-gA-G])((?:#|s|b|f)*)(-?\d+)?$/.exec(n.trim())
  if (!m) { const x = Number(n); return Number.isFinite(x) ? x : NaN }
  let v = noteNames[m[1].toLowerCase()]
  for (const a of m[2]) v += a === '#' || a === 's' ? 1 : -1
  return v + 12 * (Number(m[3] ?? 3) + 1)
}

export const midiToHz = (m: number) => 440 * 2 ** ((m - 69) / 12)

// ------------------------------------------------------------------------------------------------
// accord voice core (synth oscillators only): how a voice behaves beyond Strudel's law. With the Strudel
// voicing (test sample sets, calibration) every default is off and only controls the piece sets apply; with
// the accord voicing (ship set) the defaults below apply unless the piece sets the control.

export type VoicingName = 'accord' | 'strudel'
export interface Voicing {
  /** analog tolerance + drift + free-running phase, 0 = off, 1 = the dsp-core.md A2 targets */
  analog: number
  /** pinned oscillator start phase 0..1 (undefined: free-running when analog > 0, else 0 as Strudel) */
  phase: number | undefined
  /** RC (setTargetAtTime) amplitude and filter envelopes instead of Strudel's linear segments */
  rc: boolean
  /** key tracking 0..1 (1 = cutoff follows pitch 1:1), around C4 */
  lpkey: number
  hpkey: number
  /** envelope time key scaling: times x 2^(-envkey (midi - 60) / 24) */
  envkey: number
  /** velocity -> cutoff, octaves at velocity 0 (cutoff x 2^(lpvel (vel - 1))) */
  lpvel: number
  /** velocity -> filter envelope depth, 0..1 (depth x (1 - lpenvvel (1 - vel))) */
  lpenvvel: number
  /** velocity -> attack time, 0..1 (attack x (1 + 2 attvel (1 - vel))) */
  attvel: number
  /** VCA saturation after the amplitude stage, 0..1 */
  vcasat: number
}
/** ship-set (accord voicing) defaults for synth oscillators */
export const ACCORD_VOICING = { analog: 1, lpkey: 0.3, hpkey: 0, envkey: 0, lpvel: 0.5, lpenvvel: 0.5, attvel: 0, vcasat: 0.15 }

export function voicing(v: Record<string, any>, name: VoicingName): Voicing {
  const acc = name === 'accord'
  const n = (k: keyof typeof ACCORD_VOICING) => (has(v, k) ? Number(v[k]) : acc ? ACCORD_VOICING[k] : 0)
  const analog = Math.max(0, n('analog'))
  const ec = has(v, 'envcurve') ? String(v.envcurve) : acc ? 'rc' : 'linear'
  return {
    analog, phase: has(v, 'oscphase') ? ((Number(v.oscphase) % 1) + 1) % 1 : undefined, rc: ec === 'rc',
    lpkey: n('lpkey'), hpkey: n('hpkey'), envkey: n('envkey'), lpvel: n('lpvel'), lpenvvel: n('lpenvvel'), attvel: n('attvel'),
    // the VCA warmth of the accord voicing is part of `analog` unless set
    vcasat: has(v, 'vcasat') ? Number(v.vcasat) : acc ? ACCORD_VOICING.vcasat * Math.min(1, analog) : 0,
  }
}

/** RC envelope shape (analog: Redmon's EarLevel formulation): the attack charges toward 1 + RC_OVERSHOOT and is
 *  cut at the peak, so it takes exactly `attack` from 0; decay and release approach their targets with time
 *  constants attack-free tau = time / RC_TAU (decay is a rate: sustain does not change it); the release ends with
 *  a 5 ms ramp to 0 at RC_END x release (-60 dB). */
export const RC_OVERSHOOT = 0.3
export const RC_TAU = 3
export const RC_END = 2.3
export const RC_XFADE = 0.006
const rcTauA = (a: number) => Math.max(a, 1e-4) / Math.log((1 + RC_OVERSHOOT) / RC_OVERSHOOT)

/** value of the RC envelope (peak 1) at x seconds after onset, gate closing at hold, starting from level l0 */
export function rcEnvAt(x: number, [a, d, s, r]: [number, number, number, number], hold: number, l0 = 0): number {
  const T = 1 + RC_OVERSHOOT, tauA = rcTauA(a), tauD = Math.max(d, 1e-4) / RC_TAU, tauR = Math.max(r, 1e-4) / RC_TAU
  const tA = l0 >= 1 ? 0 : tauA * Math.log((T - l0) / (T - 1))
  const gate = (y: number) => (y < tA ? T - (T - l0) * Math.exp(-y / tauA) : s + (1 - s) * Math.exp(-(y - tA) / tauD))
  if (x <= hold) return gate(Math.max(0, x))
  const end = RC_END * Math.max(r, 1e-4)
  if (x >= hold + end) return 0
  return gate(hold) * Math.exp(-(x - hold) / tauR)
}

/** schedule the RC envelope on an AudioParam (peak `peak`); returns the time after the gate closes at which it is 0 */
export function scheduleEnvRC(p: AudioParam, t0: number, hold: number, env: [number, number, number, number], peak: number, l0 = 0): number {
  const [a, d, s, r] = env
  const T = 1 + RC_OVERSHOOT, tauA = rcTauA(a), tauD = Math.max(d, 1e-4) / RC_TAU, tauR = Math.max(r, 1e-4) / RC_TAU
  const tA = l0 >= 1 ? 0 : tauA * Math.log((T - l0) / (T - 1))
  // retrigger from a stolen voice's level: the new oscillator fades in over RC_XFADE while the old voice fades
  // out (its cut), so neither starts or stops on a step
  const xf = l0 > 0 ? Math.min(RC_XFADE, hold) : 0
  p.setValueAtTime(0, t0)
  if (xf > 0) {
    const n = 64, c = new Float32Array(n)
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * xf; c[i] = peak * rcEnvAt(x, env, hold, l0) * (1 - Math.cos((Math.PI * x) / xf)) / 2 }
    p.setValueCurveAtTime(c, t0, xf)
  }
  if (tA > xf) p.setTargetAtTime(peak * T, t0 + xf, tauA)
  if (hold > Math.max(tA, xf)) {
    const tP = Math.max(tA, xf)
    p.setValueAtTime(peak * rcEnvAt(tP, env, hold, l0), t0 + tP)
    p.setTargetAtTime(peak * s, t0 + tP, tauD)
  }
  const vh = rcEnvAt(hold, env, hold, l0)
  const end = RC_END * Math.max(r, 1e-4)
  p.setValueAtTime(peak * vh, t0 + hold)
  p.setTargetAtTime(0, t0 + hold, tauR)
  p.setValueAtTime(peak * vh * Math.exp(-end / tauR), t0 + hold + end)
  p.linearRampToValueAtTime(0, t0 + hold + end + 0.005)
  return end + 0.005
}
