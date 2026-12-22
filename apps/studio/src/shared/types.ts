// What the server and the page say to each other, and what a take holds on disk. No code here: shapes only.

export type { HitMark, Lane, NoteMark, Row, Statement, View } from '@vosjs/music/view'
import type { Row, View } from '@vosjs/music/view'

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
