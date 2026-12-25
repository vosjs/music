// The picture of a piece made from its exact events: rows (the parts), and a lane of notes or hits a row.
// Shapes only.
import type { Layout } from '../pattern/layout.ts'

/** where a `$:` statement stands in the code: its part number and its lines, counted from 1 */
export interface Statement {
  /** its index in the piece's parts */
  part: number
  /** the first line shown as the statement: the `// part:` comment above it when it has one, else its own */
  from: number
  /** the line of its `$:` */
  line: number
  /** the last line of the statement */
  to: number
}

/** one row of the map: a part of the piece. Statements that share a `// part:` label are one row. */
export interface Row {
  /** stable inside a take: r01, r02, ... in the order the parts are written */
  id: string
  name: string
  /** the name is a `// part:` label (else it is the name the statement is built on, or its sound) */
  labelled: boolean
  /** what its lane draws: notes on a piano roll, or hits by sound */
  kind: 'notes' | 'hits'
  /** what the engine's notes check takes the part for */
  role: string
  /** the seat the row takes turns in, and which of its members the row is, where the piece declares one with cast() */
  seat?: { name: string; members: string[] }
  statements: Statement[]
  events: number
  /** the stem's file inside the take, or null when the row is silent in the render */
  stem: string | null
  /** the stem's sample peak before the limiter, dBFS; null: silent */
  peakDb: number | null
  /** the row is turned down in time with others (a duck): the ids of the rows it gives way to (none when nothing that
   *  sounds plays that rhythm) and by how much at the most, dB */
  dips?: { with: string[]; db: number }
}

/** a note of a pitched row: start and length in seconds, MIDI pitch, level 0..1, statement (part number) */
export type NoteMark = [t: number, dur: number, midi: number, level: number, part: number]
/** a hit of a drum row: start and length in seconds, lane (index into `sounds`), level 0..1, statement */
export type HitMark = [t: number, dur: number, lane: number, level: number, part: number]

export type Lane =
  | { kind: 'notes'; notes: NoteMark[]; low: number; high: number }
  | { kind: 'hits'; hits: HitMark[]; sounds: string[] }

/** The page's picture of a take, made from its exact events. */
export interface View {
  /** cycles per second, beats per minute (a bar is a cycle of four beats), and a bar in seconds */
  cps: number
  bpm: number
  bar: number
  /** the length of the render, and the bars it covers (the last may be cut short) */
  seconds: number
  bars: number
  rows: Row[]
  /** rows x bars: how much of the bar the row fills, 0..1 */
  cells: number[][]
  /** rows x bars: how many events start in the bar */
  counts: number[][]
  /** one lane per row */
  lanes: Lane[]
  /** the sections the piece names with sections(), where it names any: their bars count from 1 as the map's do */
  layout?: Layout
}
