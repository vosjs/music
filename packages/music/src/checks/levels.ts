// Level over time, as text: one row a track (the mix, each stem), one character a stretch of time. It is a
// picture for a reader that cannot hear: when each part sounds, how loud it is beside the others, and the
// shape of a moment (a swell that rises or falls, a tail that rings past the end). It shows level and
// nothing else: not pitch, not tone, not whether anything sounds good.

import type { Stereo } from '../master/loudness.ts'

/** the eight heights a column can have; a space is under the range */
export const LEVEL_BLOCKS = ' ▁▂▃▄▅▆▇█'
/** a column's width is the first of these that keeps a row to `width` characters (seconds) */
const STEPS = [0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60]

export interface LevelTrack { name: string; audio: Stereo; sampleRate: number }
export interface LevelOptions {
  /** the stretch to show, seconds (default: all of the longest track) */
  from?: number
  to?: number
  /** seconds a column (default: the finest that fits `width`) */
  step?: number
  /** the most characters in a row when `step` is left out (default 120) */
  width?: number
  /** how far under the loudest column a level still shows, dB (default 60) */
  range?: number
  /** a bar's length in seconds and the number of the first bar, for the ruler */
  bar?: number
  firstBar?: number
  /** moments to mark on the ruler, seconds */
  marks?: number[]
}
export interface LevelRow {
  name: string
  /** RMS of each column, both channels, dBFS (null: digital silence) */
  db: (number | null)[]
  /** the loudest column and the second it starts at (null: silent throughout) */
  top: number | null
  topAt: number | null
  /** sample peak inside the stretch, dBFS (null: silent) */
  peakDb: number | null
}
export interface Levels {
  from: number
  to: number
  step: number
  /** the loudest column of any row: the top of the scale, dBFS */
  topDb: number
  range: number
  bar?: number
  firstBar?: number
  marks: number[]
  rows: LevelRow[]
}

const dB = (power: number) => (power > 0 ? 10 * Math.log10(power) : null)
const round1 = (x: number | null) => (x === null ? null : Math.round(x * 10) / 10)

/** The level of every track over one stretch of time, on one scale. */
export function levelsOf(tracks: LevelTrack[], opts: LevelOptions = {}): Levels {
  const length = Math.max(0, ...tracks.map((t) => t.audio[0].length / t.sampleRate))
  const from = Math.max(0, opts.from ?? 0), to = Math.min(length, opts.to ?? length)
  if (!(to > from)) throw new Error(`nothing to show between ${from} and ${opts.to ?? length} s (the audio is ${length.toFixed(2)} s long)`)
  const width = Math.max(10, Math.floor(opts.width ?? 120))
  const step = opts.step && opts.step > 0 ? opts.step : STEPS.find((s) => (to - from) / s <= width) ?? STEPS[STEPS.length - 1]
  const columns = Math.ceil((to - from) / step - 1e-9)
  const rows: LevelRow[] = tracks.map((t) => {
    const sr = t.sampleRate, db: (number | null)[] = []
    let peak = 0
    for (let k = 0; k < columns; k++) {
      const a = Math.round((from + k * step) * sr), b = Math.min(t.audio[0].length, Math.round(Math.min(to, from + (k + 1) * step) * sr))
      let s = 0
      for (const c of t.audio) for (let i = a; i < b; i++) { const x = c[i]; s += x * x; if (x > peak) peak = x; else if (-x > peak) peak = -x }
      db.push(b > a ? round1(dB(s / (2 * (b - a)))) : null)
    }
    let top: number | null = null, topAt: number | null = null
    db.forEach((x, k) => { if (x !== null && (top === null || x > top)) { top = x; topAt = Math.round((from + k * step) * 1000) / 1000 } })
    return { name: t.name, db, top, topAt, peakDb: round1(peak > 0 ? 20 * Math.log10(peak) : null) }
  })
  const tops = rows.map((r) => r.top).filter((x): x is number => x !== null)
  return { from, to, step, topDb: tops.length ? Math.max(...tops) : 0, range: opts.range && opts.range > 0 ? opts.range : 60, bar: opts.bar, firstBar: opts.firstBar, marks: (opts.marks ?? []).filter((m) => m >= from && m < to), rows }
}

/** the ruler over the rows: each bar's number where the bar starts (as far as there is room for it), and a
 *  `|` at every mark */
function ruler(l: Levels, columns: number): string {
  const line: string[] = new Array(columns).fill(' ')
  const marked = new Set(l.marks.map((m) => Math.floor((m - l.from) / l.step + 1e-9)).filter((c) => c >= 0 && c < columns))
  if (l.bar && l.bar > 0) {
    const first = l.firstBar ?? 1
    let free = 0
    for (let n = Math.ceil(l.from / l.bar - 1e-9); n * l.bar < l.to; n++) {
      // a bar that starts on a mark is numbered right after it
      let col = Math.round((n * l.bar - l.from) / l.step)
      while (marked.has(col)) col++
      const label = String(n + first)
      if (col < free || col + label.length > columns) continue
      for (let i = 0; i < label.length; i++) line[col + i] = label[i]
      free = col + label.length + 1
    }
  }
  for (const col of marked) line[col] = '|'
  return line.join('')
}

/** The levels as text: a ruler of bars and marks, then a row a track, then one line that says how to read it. */
export function formatLevels(l: Levels): string {
  const columns = Math.max(0, ...l.rows.map((r) => r.db.length))
  const pad = Math.min(24, Math.max(3, ...l.rows.map((r) => r.name.length)))
  const name = (s: string) => (s.length > pad ? s.slice(0, pad - 1) + '…' : s).padStart(pad)
  // eight blocks share the range evenly; under it, and in silence, a space
  const block = (x: number | null) => (x === null || x < l.topDb - l.range ? ' ' : LEVEL_BLOCKS[Math.min(8, 1 + Math.floor(((x - (l.topDb - l.range)) / l.range) * 8 + 1e-9))])
  const time = (s: number) => (l.step < 0.1 ? s.toFixed(2) : l.step < 1 ? s.toFixed(1) : s.toFixed(0))
  const out = [`${name(l.bar ? 'bar' : '')} ${ruler(l, columns)}`.trimEnd()]
  for (const r of l.rows) out.push(`${name(r.name)} ${r.db.map(block).join('')}  ${r.peakDb === null ? 'silent' : `peak ${r.peakDb.toFixed(1)} dBFS, loudest at ${time(r.topAt!)} s`}`)
  out.push('', `${time(l.from)} to ${time(l.to)} s; a column is ${l.step} s; the tallest block is ${l.topDb.toFixed(1)} dBFS and each block under it ${(l.range / 8).toFixed(1)} dB less (a space: more than ${l.range} dB under)${l.marks.length ? `; | marks ${l.marks.map((m) => `${m} s`).join(', ')}` : ''}`)
  return out.join('\n')
}
