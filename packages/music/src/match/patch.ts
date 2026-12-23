// The patches a match can be: three ways the engine makes a tone, each a list of settings with a range. A
// search sees every setting as a number from 0 to 1; `lanesOf` writes the settings as the engine's own code.
import type { Fingerprint } from './score.ts'

export const KINDS = ['synth', 'fm', 'wavetable'] as const
export type Kind = (typeof KINDS)[number]

/** [from, to], even in steps; with 'log' even in ratios; with 'pick' one of the whole numbers between. A range
 *  that starts under zero is a part that can be left out: at or under zero it is not written. */
type Range = [number, number] | [number, number, 'log' | 'pick']

const ENVELOPE = { attack: [0.001, 0.4, 'log'], decay: [0.03, 4, 'log'], sustain: [0, 1], release: [0.02, 1, 'log'] } satisfies Record<string, Range>
const SPACE = { chorus: [-0.3, 0.8], room: [-0.3, 0.5], roomsize: [0.3, 2.5, 'log'] } satisfies Record<string, Range>
const NOISE = { noise: [-0.3, 0.5], noisedecay: [0.01, 0.6, 'log'] } satisfies Record<string, Range>

const RANGES: Record<Kind, Record<string, Range>> = {
  synth: {
    wave: [0, 3, 'pick'], pw: [0.08, 0.5], detune: [0.02, 0.6, 'log'], spread: [0, 1], sub: [-0.2, 1], octave: [-0.4, 1],
    lpf: [120, 14000, 'log'], lpq: [0, 16], lpenv: [0, 5], lpdecay: [0.02, 2, 'log'], lpsustain: [0, 1], drive: [0, 0.8],
    ...ENVELOPE, ...NOISE, ...SPACE,
  },
  fm: {
    ratio: [0, 8, 'pick'], index: [0.05, 9, 'log'], indexdecay: [0.02, 3, 'log'], indexsustain: [0, 1], detune: [-0.05, 0.12],
    strike: [-0.3, 1], strikeratio: [0, 8, 'pick'], strikeindex: [0.1, 8, 'log'], strikedecay: [0.02, 1.5, 'log'], lpf: [400, 16000, 'log'],
    ...ENVELOPE, ...NOISE, ...SPACE,
  },
  wavetable: { span: [0.1, 2.5, 'log'], lpf: [400, 16000, 'log'], detune: [-0.05, 0.15], spread: [0, 0.5], ...ENVELOPE, ...NOISE, noiselpf: [500, 9000, 'log'], ...SPACE },
}
const WAVES = ['sawtooth', 'pulse', 'triangle', 'supersaw'] as const
const RATIOS = [0.5, 1, 2, 3, 3.5, 4, 5, 7, 14] as const

export const settingsOf = (kind: Kind) => Object.keys(RANGES[kind])
/** the places of a point that are a choice and not an amount, the one that matters most first */
export const choicesOf = (kind: Kind) => settingsOf(kind).flatMap((k, i) => (RANGES[kind][k][2] === 'pick' ? [i] : []))
/** the places of a point that are a part a patch can do without (a second copy, a strike, noise, space): at 0 it does */
export const extrasOf = (kind: Kind) => settingsOf(kind).flatMap((k, i) => (RANGES[kind][k][0] < 0 ? [i] : []))
/** the main choice of a point (its wave, its ratio) as a whole number: 0 where the kind has none */
export function choiceAt(kind: Kind, point: number[]): number {
  const [i] = choicesOf(kind)
  return i === undefined ? 0 : valueAt(RANGES[kind][settingsOf(kind)[i]], point[i])
}
export const choiceCount = (kind: Kind) => { const [i] = choicesOf(kind); return i === undefined ? 1 : RANGES[kind][settingsOf(kind)[i]][1] + 1 }

function valueAt([lo, hi, how]: Range, x: number): number {
  if (how === 'log') return lo * (hi / lo) ** x
  if (how === 'pick') return Math.min(hi, Math.floor(lo + x * (hi - lo + 1)))
  return lo + (hi - lo) * x
}
function placeOf([lo, hi, how]: Range, v: number): number {
  const x = how === 'log' ? Math.log(v / lo) / Math.log(hi / lo) : how === 'pick' ? (v - lo + 0.5) / (hi - lo + 1) : (v - lo) / (hi - lo)
  return Math.min(1, Math.max(0, x))
}

/** What a recording says of itself before any search: its level over time and how bright it is. */
export interface Hints { attack: number; decay: number; sustain: number; release: number; lpf: number }
export function hintsOf(f: Fingerprint, held: number, step = 0.005): Hints {
  const { level } = f
  let top = -Infinity, at = 0
  level.forEach((x, i) => { if (x > top) { top = x; at = i } })
  const start = level.findIndex((x) => x > top - 30), reach = level.findIndex((x) => x > top - 1.5)
  const end = Math.max(at + 1, Math.min(level.length - 1, Math.round(held / step) - 2))
  const late = level.slice(Math.max(at, end - 10), end + 1).reduce((a, x) => a + x, 0) / Math.max(1, end + 1 - Math.max(at, end - 10))
  let fall = at
  while (fall < end && level[fall] > top - 12) fall++
  let gone = end
  while (gone < level.length - 1 && level[gone] > late - 30) gone++
  // the band above which the loudest third of the sound has next to nothing
  const bands = 80, S = f.spectra[1], frames = S.length / bands, sum = new Float64Array(bands)
  for (let g = 0; g < frames; g++) for (let b = 0; b < bands; b++) sum[b] += 10 ** (S[g * bands + b] / 10)
  const max = sum.reduce((a, x) => Math.max(a, x), 0)
  let edge = bands - 1
  while (edge > 0 && sum[edge] < max * 1e-3) edge--
  const mel = (hz: number) => 2595 * Math.log10(1 + hz / 700)
  const lpf = 700 * (10 ** ((mel(30) + ((mel(17000) - mel(30)) * (edge + 1)) / (bands + 1)) / 2595) - 1)
  return { attack: Math.max(0.001, (reach - start) * step), decay: Math.max(0.03, (fall - at) * step), sustain: Math.min(1, 10 ** ((late - top) / 20)), release: Math.max(0.02, (gone - end) * step), lpf }
}
/** a point that starts from the hints, moved about by up to `loose`; the rest is drawn, and a part that can be left
 *  out is, more often than not: most sounds are plain, and a part added to one only hides what is wrong with it */
export function pointFrom(kind: Kind, hints: Hints, random: () => number, loose = 0.15): number[] {
  return Object.entries(RANGES[kind]).map(([name, range]) => {
    const said = hints[name as keyof Hints] as number | undefined
    if (said === undefined && range[0] < 0 && random() < 0.6) return placeOf(range, range[0] / 2)
    return said === undefined ? random() : Math.min(1, Math.max(0, placeOf(range, said) + (random() - 0.5) * 2 * loose))
  })
}

/** a tone read from the recording: the frames of a wavetable, and whether they are read an octave under the note */
export interface Table { frames: number[][]; under: boolean }

const n3 = (x: number) => String(Number(x.toPrecision(3)))

/** A point as the engine's code: one chain of controls per lane, to stand after a pattern of notes. */
export function lanesOf(kind: Kind, point: number[], table: Table): string[] {
  const p = Object.fromEntries(Object.entries(RANGES[kind]).map(([k, r], i) => [k, valueAt(r, point[i])]))
  const set = (name: string, from = name) => `.${name}(${n3(p[from])})`
  const env = ['attack', 'decay', 'sustain', 'release'].map((k) => set(k)).join('')
  const space = (p.chorus > 0 ? set('chorus') : '') + (p.room > 0 ? set('room') + set('roomsize') : '')
  const lanes: string[] = []
  // two copies, one a little sharp to the left and one as much flat to the right, or one in the middle
  const pair = (chain: string, side: number, gain: number) => {
    for (const s of p.detune > 0 ? [-1, 1] : [0]) lanes.push(`${chain}${s ? `.detune(${n3(-s * p.detune)}).pan(${n3(0.5 + s * side)})` : ''}${env}${space}.gain(${gain})`)
  }
  if (kind === 'synth') {
    const wave = WAVES[p.wave]
    const tone = wave === 'pulse' ? set('pw') : wave === 'supersaw' ? `.unison(5)${set('detune')}${set('spread')}.sawpan("even")` : ''
    const sub = wave !== 'supersaw' && p.sub > 0 ? set('subosc', 'sub') : ''
    lanes.push(`.s("${wave}")${tone}${sub}.ftype("ladder")${set('lpf')}${set('lpq')}${set('lpenv')}.lpattack(0.002)${set('lpdecay')}${set('lpsustain')}${set('drive')}${env}${space}.gain(0.35)`)
    if (p.octave > 0) lanes.push(`.add(note(12)).s("triangle")${env}${space}.gain(${n3(0.35 * p.octave)})`)
  } else if (kind === 'fm') {
    pair(`.s("sine").fmh(${RATIOS[p.ratio]})${set('fmi', 'index')}.fmenv("exp")${set('fmdecay', 'indexdecay')}${set('fmsustain', 'indexsustain')}${set('lpf')}`, 0.3, 0.35)
    if (p.strike > 0) lanes.push(`.s("sine").fmh(${RATIOS[p.strikeratio]})${set('fmi', 'strikeindex')}.fmenv("exp")${set('fmdecay', 'strikedecay')}.fmsustain(0).attack(0.001)${set('decay', 'strikedecay')}.sustain(0).release(0.05)${space}.gain(${n3(0.35 * p.strike)})`)
  } else {
    pair(`${table.under ? '.add(note(-12))' : ''}.s("wt").wtframes(${JSON.stringify(table.frames)}).wtpos(ramp(0, 1, 'lin', ${n3(p.span)}))${set('lpf')}`, p.spread, 0.35)
  }
  if (p.noise > 0) lanes.push(`.s("pink").lpf(${n3(p.noiselpf ?? 9000)}).attack(0.001)${set('decay', 'noisedecay')}.sustain(0).release(0.03)${space}.gain(${n3(0.5 * p.noise)})`)
  return lanes
}
