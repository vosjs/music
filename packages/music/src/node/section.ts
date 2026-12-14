// The section stacker: one note of a part played by n players. `section(n)` turns an event into n copies, each a
// little off in pitch (`secspread`, cents), late (`sectime`, ms) and placed apart across the stereo field (`secpan`,
// 0..1 of the whole width), at 1/sqrt(n) of the level each so the section is wider, not louder. The placement is a
// balance after the note's own pan (`secbal`, -1 left to 1 right, power kept), so a copy left in the middle sounds as
// the note does without section. A sampled sound with
// round robins plays each copy on its next take (the render's round robin does that, copy by copy); a synth plays
// each copy as a voice of its own.
//
// Every offset is drawn from a hash of the note (its time, sound, pitch and copy number) and the render's seed, so a
// piece renders the same every time and a copy keeps its offsets when the events around it change. section(1), or
// none, leaves the event as it is.
import { first, isLane } from '../voice/fx.ts'
import { noteToMidi } from '../voice/params.ts'

/** the controls the stacker reads, and their defaults */
export const SECTION_DEFAULTS = { secspread: 8, sectime: 15, secpan: 0.5 }
/** the most copies one note becomes */
export const SECTION_MAX = 16

export interface SectionEvent { t: number; dur: number; value: Record<string, any> }

/** 32-bit FNV-1a of a string, then a mix step: a uniform number in [0, 1) */
function hash01(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

const scalar = (x: any): number | undefined => (x === undefined || x === null || isLane(x) ? undefined : Number(first(x)))

/** how many players the event asks for (1 when section is unset or not a number) */
export function sectionSize(value: Record<string, any>): number {
  const n = scalar(value.section)
  if (n === undefined || !Number.isFinite(n)) return 1
  return Math.max(1, Math.min(SECTION_MAX, Math.round(n)))
}

/** The copies one event plays as, in order (copy 0 first). `sampled`: the event plays a sample or a bounce (pitch
 *  moves by speed) rather than a synth (pitch moves by note or freq). Returns [event] unchanged for section(1). */
export function sectionCopies<E extends SectionEvent>(e: E, sampled: boolean, seed: number): (E & { sec?: number; secbal?: number })[] {
  const v = e.value
  const n = sectionSize(v)
  if (n < 2) return [e]
  const spread = scalar(v.secspread) ?? SECTION_DEFAULTS.secspread
  const time = Math.max(0, scalar(v.sectime) ?? SECTION_DEFAULTS.sectime)
  const width = Math.max(0, Math.min(1, scalar(v.secpan) ?? SECTION_DEFAULTS.secpan))
  const key = `${seed}|${e.t.toFixed(6)}|${v.s ?? ''}|${typeof v.note === 'object' ? '' : (v.note ?? '')}|${v.n ?? ''}`
  const draw = (j: number, what: string) => hash01(`${key}|${j}|${what}`)
  // pitch offsets centred on the written note; copy 0 on time, the others late by up to `sectime`
  const raw = Array.from({ length: n }, (_, j) => (draw(j, 'cents') * 2 - 1) * spread)
  const mean = raw.reduce((a, b) => a + b, 0) / n
  const cents = raw.map((c) => c - mean)
  // pan places spread evenly across the width, dealt to the copies in a hashed order
  const order = Array.from({ length: n }, (_, j) => j).sort((a, b) => draw(a, 'pan') - draw(b, 'pan'))
  const balOf = new Array<number>(n)
  order.forEach((j, k) => { balOf[j] = width * (2 * k / (n - 1) - 1) })
  const level = 1 / Math.sqrt(n)
  const out: (E & { sec?: number; secbal?: number })[] = []
  for (let j = 0; j < n; j++) {
    const value: Record<string, any> = { ...v }
    const ratio = 2 ** (cents[j] / 1200)
    if (sampled) {
      const sp = value.speed
      if (sp === undefined || sp === null) value.speed = ratio
      else if (!isLane(sp) && Number.isFinite(Number(sp))) value.speed = Number(sp) * ratio
    } else if (value.freq !== undefined && !isLane(value.freq)) value.freq = Number(value.freq) * ratio
    else {
      const m = value.note === undefined ? 36 : isLane(value.note) ? NaN : noteToMidi(value.note)
      if (Number.isFinite(m)) value.note = m + cents[j] / 100
    }
    // each copy keeps its own mono chain and choke group: copies of one note must not legato into or cut each other
    if (j > 0) {
      if (value.mono !== undefined || Number(first(value.glide ?? 0)) > 0) value.mono = `${value.mono ?? 'auto'}~${j}`
      if (value.cut !== undefined && value.cut !== null) value.cut = `${value.cut}~${j}`
    }
    const dt = j === 0 ? 0 : (time / 1000) * (0.25 + 0.75 * draw(j, 'time'))
    out.push({ ...e, t: e.t + dt, value, sec: level, ...(balOf[j] !== 0 ? { secbal: balOf[j] } : {}) })
  }
  return out
}
