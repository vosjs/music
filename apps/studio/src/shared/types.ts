// What the server and the page say to each other, and what a take holds on disk. No code here: shapes only.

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
  statements: Statement[]
  events: number
  /** the stem's file inside the take, or null when the row is silent in the render */
  stem: string | null
  /** the stem's sample peak before the limiter, dBFS; null: silent */
  peakDb: number | null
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
}

export type CheckResult = 'outside' | 'inside' | 'advice' | 'unmeasured'

/** one finding of a check, as a sentence and what it is held to */
export interface Finding {
  result: CheckResult
  /** what was measured, in words */
  sentence: string
  /** the target, and why or where it comes from */
  target: string
  note: string
}
export interface CheckGroup {
  name: string
  /** one line about the group: what it reads */
  about: string
  findings: Finding[]
  /** in words, when the check could not run */
  problem?: string
}

/** a sound file a take played */
export interface PlayedSound {
  sound: string
  license: string
  credit: string
  files: number
  /** the files are not the ones the engine lists under this name */
  changed: boolean
}
export interface Sounds {
  /** every file heard is CC0 or Unlicense (public domain), nothing from outside the engine, nothing replaced */
  cc0: boolean
  /** the sound set the render was held to, if any */
  set: string | null
  played: PlayedSound[]
  /** packs from outside the engine that were heard */
  packs: string[]
  /** names in the piece that no sound answers to: those events were silent */
  missing: string[]
  /** the take plays only the engine's own synths: no sound file at all */
  synthOnly: boolean
}

/** where the length of a render came from */
export type LengthFrom = 'form' | 'flag' | 'default'

/** what a row was in a take, kept small for telling two takes apart */
export interface RowFacts {
  name: string
  events: number
  /** a hash of where in the bars its events start, how long they are and what they play (tempo left out) */
  notes: string
  /** a hash of everything its events carry: the notes and every setting of the sound */
  sound: string
}

/** A take: one rendered version of a piece. `take.json` in its folder. */
export interface TakeMeta {
  id: string
  /** the piece's file name in the project folder */
  piece: string
  /** the cache key: the code and everything else that decides the render */
  key: string
  codeSha: string
  /** when it was made, ISO 8601 */
  madeAt: string
  seconds: number
  bars: number
  bpm: number
  length: LengthFrom
  events: number
  rows: RowFacts[]
  /** a hash of the piece's mix() and master() settings over the render */
  mix: string
  lines: number
  loudness: { lufs: number; truePeak: number; limiterDb: number }
  /** The stems. They are taken before the limiter and stored at `fileDb` re the engine's output; `playDb` is
   *  the gain that puts them back at the mix's level, less whatever the limiter was holding down, so their sum
   *  cannot clip. `residualDb` is how far their sum is from the mix before the limiter (null: not measured). */
  stems: { fileDb: number; playDb: number; residualDb: number | null }
  cc0: boolean
  engine: string
  renderMs: number
}

/** a take in the list, with what changed against the take before it */
export interface TakeSummary extends TakeMeta {
  change: string
}

export type PieceState =
  | { state: 'idle' }
  | { state: 'empty'; words: string }
  | { state: 'waiting' }
  | { state: 'rendering'; stage: 'reading' | 'rendering' | 'checking' | 'writing'; done?: number; total?: number }
  | { state: 'failed'; words: string }

export interface PieceSummary {
  file: string
  status: PieceState
  /** the take that holds the code on disk now, if it has been rendered */
  current: string | null
  /** newest first */
  takes: TakeSummary[]
}

export interface Project {
  /** the folder's own name, and its path as the person gave it */
  name: string
  folder: string
  pieces: PieceSummary[]
  /** what the server was started with */
  settings: { seconds: number | null; defaultSeconds: number; set: string | null; sounds: boolean }
}

/** one line of picks.jsonl: a blind comparison and what the person chose */
export interface BlindPick {
  at: string
  piece: string
  /** the takes as they were presented */
  a: string
  b: string
  picked: string
  /** where the playhead was, seconds */
  position: number
  /** how many times the person switched before choosing */
  switches: number
}
