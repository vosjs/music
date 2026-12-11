// The map and the lanes, painted on canvas from a take's view. Time runs left to right on one scale for both,
// so the playhead that crosses them is one straight line. Painted once per change, never per frame: the
// playhead is an element of its own that moves over the canvas.
import type { Lane, View } from '../shared/types.ts'

export interface Ink {
  /** the ink colour as "r g b", and the ground's */
  ink: string
  ground: string
  sans: string
  mono: string
}

/** where things are, in CSS pixels */
export interface Scale {
  /** the width of the plot, and of one bar */
  width: number
  bar: number
  /** pixels per second */
  second: number
}

export const RULER = 26
export const ROW = 26
export const LANES = 196
/** the gutter at the left of the lanes canvas, under the column of row names */
export const GUTTER = 208

export function scaleOf(view: View, width: number): Scale {
  const bar = width / view.bars
  return { width, bar, second: bar / view.bar }
}

export const xOfTime = (t: number, s: Scale) => t * s.second
export const timeOfX = (x: number, s: Scale, seconds: number) => Math.max(0, Math.min(seconds, x / s.second))
export const barOfX = (x: number, s: Scale, bars: number) => Math.max(0, Math.min(bars - 1, Math.floor(x / s.bar)))

/** every how many bars a number is written, so the numbers do not touch */
export function rulerStep(barWidth: number): number {
  for (const step of [1, 2, 4, 8, 16, 32]) if (barWidth * step >= 26) return step
  return 64
}

const rgba = (triplet: string, a: number) => `rgba(${triplet.trim().split(/\s+/).join(',')},${a})`

function prepare(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D {
  const ratio = Math.max(1, window.devicePixelRatio || 1)
  const w = Math.round(width * ratio), h = Math.round(height * ratio)
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
  canvas.style.width = `${width}px`
  canvas.style.height = `${height}px`
  const g = canvas.getContext('2d')!
  g.setTransform(ratio, 0, 0, ratio, 0, 0)
  g.clearRect(0, 0, width, height)
  return g
}

function block(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  g.beginPath()
  g.roundRect(x, y, w, h, rr)
  g.fill()
}

export interface MapLook {
  selected: number | null
  /** the looped bars, as seconds, or null */
  range: { from: number; to: number } | null
  looping: boolean
  /** rows that are not heard now (muted, or not soloed while others are) */
  quiet: boolean[]
}

/** The arrangement: a ruler of bar numbers, then a row per part with a cell per bar, darker the more the part
 *  fills the bar. */
export function paintMap(canvas: HTMLCanvasElement, view: View, width: number, ink: Ink, look: MapLook) {
  const rows = view.rows.length
  const height = RULER + rows * ROW
  const g = prepare(canvas, width, height)
  const s = scaleOf(view, width)
  const end = xOfTime(view.seconds, s)

  // the looped bars: a band the height of the whole map, stronger in the ruler
  if (look.range) {
    const x = xOfTime(look.range.from, s), w = xOfTime(look.range.to, s) - x
    g.fillStyle = rgba(ink.ink, look.looping ? 0.055 : 0.03)
    block(g, x, 0, w, height, 6)
    g.fillStyle = rgba(ink.ink, look.looping ? 0.2 : 0.1)
    block(g, x + 1, 4, w - 2, RULER - 9, 5)
  }

  // bar numbers: the first of every four in fuller ink
  const step = rulerStep(s.bar)
  g.font = `500 10.5px ${ink.mono}`
  g.textBaseline = 'middle'
  g.textAlign = 'left'
  for (let b = 0; b < view.bars; b += step) {
    g.fillStyle = rgba(ink.ink, b % 4 === 0 ? 0.62 : 0.34)
    g.fillText(String(b + 1), b * s.bar + 3, RULER / 2 - 0.5)
  }

  const gap = s.bar >= 14 ? 1.5 : s.bar >= 7 ? 1 : 0.5
  for (let r = 0; r < rows; r++) {
    const y = RULER + r * ROW
    if (look.selected === r) {
      g.fillStyle = rgba(ink.ink, 0.05)
      block(g, 0, y + 1, width, ROW - 2, 6)
    }
    const silent = view.rows[r].stem === null
    const dim = look.quiet[r] ? 0.32 : 1
    for (let b = 0; b < view.bars; b++) {
      const x = b * s.bar + gap
      const w = Math.min((b + 1) * s.bar, end) - gap - x
      if (w <= 0.2) continue
      const v = view.cells[r][b]
      // an empty bar is still a place: the faintest step, so the grid reads without a line drawn
      const a = v <= 0 ? 0.035 : silent ? 0.1 + 0.12 * v : 0.16 + 0.7 * Math.pow(v, 0.8)
      g.fillStyle = rgba(ink.ink, a * (v <= 0 ? 1 : dim))
      block(g, x, y + 5, w, ROW - 10, 3)
    }
  }
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export const noteName = (midi: number) => `${NOTE_NAMES[((Math.round(midi) % 12) + 12) % 12]}${Math.floor(Math.round(midi) / 12) - 1}`

/** The selected part: a piano roll (a note's start and length, its level as tone) or a lane of hits per sound.
 *  The canvas is the gutter and the plot together, so the names at the left sit exactly beside their lanes. */
export function paintLanes(canvas: HTMLCanvasElement, view: View, lane: Lane | null, plotWidth: number, ink: Ink, look: Pick<MapLook, 'range' | 'looping'>) {
  const width = GUTTER + plotWidth
  const g = prepare(canvas, width, LANES)
  if (!lane) return
  const s = scaleOf(view, plotWidth)
  const top = 8, bottom = LANES - 8, room = bottom - top
  const end = xOfTime(view.seconds, s)

  g.save()
  g.translate(GUTTER, 0)
  // every other bar a shade apart: the bars read without a line between them
  for (let b = 1; b < view.bars; b += 2) {
    const x = b * s.bar, w = Math.min((b + 1) * s.bar, end) - x
    if (w <= 0) continue
    g.fillStyle = rgba(ink.ink, 0.022)
    g.fillRect(x, 0, w, LANES)
  }
  if (look.range) {
    const x = xOfTime(look.range.from, s), w = xOfTime(look.range.to, s) - x
    g.fillStyle = rgba(ink.ink, look.looping ? 0.055 : 0.03)
    block(g, x, 0, w, LANES, 6)
  }
  g.restore()

  g.textBaseline = 'middle'
  g.textAlign = 'right'
  if (lane.kind === 'notes') {
    const low = lane.low - 2, high = lane.high + 2
    const span = high - low + 1
    const h = room / span
    const yOf = (midi: number) => bottom - (midi - low + 1) * h
    // each C names its octave in the gutter
    g.font = `500 10px ${ink.mono}`
    g.fillStyle = rgba(ink.ink, 0.46)
    let named = 0
    for (let m = Math.ceil(low / 12) * 12; m <= high; m += 12) { g.fillText(noteName(m), GUTTER - 12, yOf(m) + h / 2); named++ }
    if (!named) g.fillText(noteName(lane.low), GUTTER - 12, yOf(lane.low) + h / 2)
    g.save()
    g.translate(GUTTER, 0)
    for (let m = Math.ceil(low / 12) * 12; m <= high; m += 12) {
      g.fillStyle = rgba(ink.ink, 0.05)
      g.fillRect(0, yOf(m), Math.min(plotWidth, end), Math.max(1, h))
    }
    const tall = Math.max(2, Math.min(9, h - (h > 4 ? 1 : 0)))
    for (const [t, dur, midi, level] of lane.notes) {
      const x = xOfTime(t, s)
      const w = Math.max(2, Math.min(xOfTime(t + dur, s), end) - x - 1)
      g.fillStyle = rgba(ink.ink, 0.28 + 0.66 * level)
      block(g, x, yOf(midi) + (h - tall) / 2, w, tall, 2)
    }
    g.restore()
  } else {
    const n = Math.max(1, lane.sounds.length)
    const h = Math.min(34, room / n)
    const y0 = top + (room - h * n) / 2
    g.font = `500 11px ${ink.mono}`
    lane.sounds.forEach((name, i) => {
      g.fillStyle = rgba(ink.ink, 0.6)
      g.fillText(name.length > 22 ? `${name.slice(0, 21)}…` : name, GUTTER - 12, y0 + i * h + h / 2)
    })
    g.save()
    g.translate(GUTTER, 0)
    // each sound's lane is a band a shade off the ground, with air between: no line is drawn
    for (let i = 0; i < n; i++) {
      g.fillStyle = rgba(ink.ink, 0.03)
      block(g, 0, y0 + i * h + 2, Math.min(plotWidth, end), h - 4, 5)
    }
    const wide = Math.max(2, Math.min(5, s.bar / 16 - 1))
    for (const [t, , at, level] of lane.hits) {
      const x = xOfTime(t, s)
      const tall = Math.max(3, (h - 6) * (0.3 + 0.7 * level))
      g.fillStyle = rgba(ink.ink, 0.3 + 0.64 * level)
      block(g, x, y0 + at * h + (h - tall) / 2, wide, tall, 1.5)
    }
    g.restore()
  }
}
