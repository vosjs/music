// The map of a take, from its exact events: rows (the parts), bars, how much each row fills each bar, and a
// lane of notes or hits per row. Pure: events in, a picture's numbers out. Nothing here is estimated from audio.
import { heardSpans } from '../pattern/swell.ts'
import type { Layout } from '../pattern/layout.ts'
import type { HitMark, Lane, NoteMark, Row, Statement, View } from './types.ts'

export interface MapEvent { t: number; dur: number; value: Record<string, unknown> | null | undefined }

/** a part of the piece (a `$:` statement) as the map needs it */
export interface MapPart {
  /** the `// part:` label, if the statement has one */
  label?: string
  /** the name to show when it has none: what the statement is built on, or its sound */
  name: string
  role: string
  /** the seat the part is cast in, and the members it plays */
  seat?: { name: string; members: string[] }
  statement: Statement
}

export interface MapInput {
  events: MapEvent[]
  /** for each event, the index of its part */
  partOf: number[]
  parts: MapPart[]
  cps: number
  seconds: number
  /** the MIDI pitch of an event's value, or undefined when it has none (a drum hit) */
  pitchOf: (value: Record<string, unknown>) => number | undefined
  /** the sections the piece names, when it names any */
  layout?: Layout
}

/** sixteenths: the grid a drum row's fill is counted on */
const SLOTS = 16
/** a start this close under a bar line belongs to the bar (float error of a time in seconds) */
const EPS = 1e-6

const num = (x: unknown, otherwise: number) => (typeof x === 'number' && Number.isFinite(x) ? x : otherwise)

/** The rows of a piece: statements that share a label are one row, in the order they are first written. */
export function rowsOf(parts: MapPart[]): { rows: Omit<Row, 'kind' | 'events' | 'stem' | 'peakDb'>[]; rowOfPart: number[] } {
  const rows: Omit<Row, 'kind' | 'events' | 'stem' | 'peakDb'>[] = []
  const byLabel = new Map<string, number>()
  const rowOfPart: number[] = []
  for (const part of parts) {
    let at = part.label !== undefined ? byLabel.get(part.label) : undefined
    if (at === undefined) {
      at = rows.length
      rows.push({ id: `r${String(at + 1).padStart(2, '0')}`, name: part.label ?? part.name, labelled: part.label !== undefined, role: part.role, statements: [] })
      if (part.label !== undefined) byLabel.set(part.label, at)
    }
    rows[at].statements.push(part.statement)
    if (part.seat) {
      const seat = (rows[at].seat ??= { name: part.seat.name, members: [] })
      // a label that covers two seats keeps the first one written
      if (seat.name === part.seat.name) for (const m of part.seat.members) if (!seat.members.includes(m)) seat.members.push(m)
    }
    rowOfPart.push(at)
  }
  return { rows, rowOfPart }
}

/** how many bars a render of `seconds` covers at `cps` (the last may be cut short) */
export const barsIn = (seconds: number, cps: number) => Math.max(1, Math.ceil(seconds * cps - 1e-6))

/** the share of [0, 1) covered by the spans, which may overlap */
export function covered(spans: [number, number][]): number {
  const sorted = spans.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])
  let total = 0, end = 0
  for (const [a, b] of sorted) {
    const from = Math.max(a, end, 0), to = Math.min(b, 1)
    if (to > from) { total += to - from; end = to }
  }
  return Math.min(1, total)
}

export function buildView(input: MapInput): View {
  const { events, partOf, parts, cps, seconds, pitchOf } = input
  const bar = 1 / cps
  const bars = barsIn(seconds, cps)
  const { rows: bare, rowOfPart } = rowsOf(parts)
  const n = bare.length
  const mine: number[][] = Array.from({ length: n }, () => [])
  // where each event is heard: its own start and length, except a reverse swell, which ends where it is written
  const heard = heardSpans(events, cps)
  events.forEach((_, k) => { const r = rowOfPart[partOf[k]]; if (r !== undefined) mine[r].push(k) })

  const rows: Row[] = []
  const cells: number[][] = []
  const counts: number[][] = []
  const lanes: Lane[] = []
  for (let r = 0; r < n; r++) {
    const ks = mine[r]
    const pitches = ks.map((k) => pitchOf(events[k].value ?? {}))
    const pitched = pitches.filter((p) => p !== undefined).length
    const kind: Row['kind'] = ks.length > 0 && pitched * 2 >= ks.length ? 'notes' : 'hits'
    const raw = ks.map((k) => { const v = events[k].value ?? {}; return Math.max(0, num(v.velocity, 1) * num(v.gain, 1)) })
    const top = Math.max(0, ...raw)
    const level = (i: number) => (top > 0 ? raw[i] / top : 0)

    // the cells: time covered for a pitched row, sixteenths with a hit for a drum row
    const spans: [number, number][][] = Array.from({ length: bars }, () => [])
    const slots: Set<number>[] = Array.from({ length: bars }, () => new Set())
    const count = new Array<number>(bars).fill(0)
    ks.forEach((k) => {
      const e = heard[k]
      const at = e.t / bar
      const b = Math.min(bars - 1, Math.floor(at + EPS))
      count[b]++
      slots[b].add(Math.min(SLOTS - 1, Math.max(0, Math.floor((at - b) * SLOTS + EPS))))
      const end = Math.min((e.t + Math.max(0, e.dur)) / bar, seconds / bar)
      for (let c = b; c < bars && c < end; c++) spans[c].push([at - c, end - c])
    })
    cells.push(spans.map((s, b) => (kind === 'notes' ? covered(s) : slots[b].size / SLOTS)))
    counts.push(count)

    if (kind === 'notes') {
      const notes: NoteMark[] = []
      ks.forEach((k, i) => { const p = pitches[i]; if (p !== undefined) notes.push([heard[k].t, heard[k].dur, p, level(i), partOf[k]]) })
      const ps = notes.map((x) => x[2])
      lanes.push({ kind, notes, low: Math.floor(Math.min(...ps)), high: Math.ceil(Math.max(...ps)) })
    } else {
      const sounds: string[] = []
      const hits: HitMark[] = ks.map((k, i) => {
        const v = events[k].value ?? {}
        const name = String(v.s ?? 'synth')
        let lane = sounds.indexOf(name)
        if (lane < 0) { lane = sounds.length; sounds.push(name) }
        return [heard[k].t, heard[k].dur, lane, level(i), partOf[k]]
      })
      lanes.push({ kind, hits, sounds })
    }
    rows.push({ ...bare[r], kind, events: ks.length, stem: null, peakDb: null })
  }
  return { cps, bpm: cps * 240, bar, seconds, bars, rows, cells, counts, lanes, ...(input.layout && { layout: input.layout }) }
}

/** the bar and the beat of a moment, both counted from 1 (a bar is four beats) */
export function barBeat(t: number, bar: number): { bar: number; beat: number } {
  const at = Math.max(0, t) / bar + EPS
  const b = Math.floor(at)
  return { bar: b + 1, beat: Math.min(4, Math.floor((at - b) * 4) + 1) }
}

/** minutes, seconds and tenths: 0:07.4 */
export function clock(t: number): string {
  const tenths = Math.max(0, Math.floor(t * 10 + EPS))
  const m = Math.floor(tenths / 600), s = Math.floor((tenths % 600) / 10)
  return `${m}:${String(s).padStart(2, '0')}.${tenths % 10}`
}
