// A piece's code -> a finished master: evaluate, play, then the end of the master chain. Whatever the piece
// sets with master({...}) runs in the engine; after it come a loudness target (master({lufs}); default: keep
// the level), a trim that keeps limiting under master({maxgr}) dB (default 3) and a true-peak limiter at
// master({ceiling}) dBTP (default -1).
//
// `evaluate` RUNS the piece's code (it is JavaScript). Call this only with code you would run yourself.
import { createHash } from 'node:crypto'
import type { Browser } from 'playwright'
import pkg from '../../package.json' with { type: 'json' }
import { truePeakDb, type Stereo } from '../master/loudness.ts'
import { finishMaster, type MasterReport } from '../master/master.ts'
import { evaluate, type PatternEvent } from '../pattern/index.ts'
import { UNKNOWN, type SoundLicense, type SoundSet } from '../sounds/samples.ts'
import type { MixInput } from '../voice/engine.ts'
import { renderEvents, type PlayedFile, type RenderEventsResult } from './render.ts'

export interface RenderPieceOptions {
  /** length of the render in seconds */
  seconds: number
  /** hold the render to a sound set, `cc0` or `cc-by` (see RenderEventsOptions); left out, anything plays */
  sounds?: SoundSet
  /** the directory a pack named by a relative path is read from (default: the working directory) */
  packsDir?: string
  soundsDir?: string
  sampleRate?: number
  seed?: number
  browser?: Browser
}
export interface RenderPieceResult {
  audio: Stereo
  sampleRate: number
  /** the events the piece produced over `seconds` */
  events: PatternEvent[]
  /** cycles per second, as the piece set it */
  cps: number
  master: MasterReport
  /** true peak before the end of the master chain, dBTP */
  truePeakIn: number
  missing: string[]
  failedUrls: string[]
  /** what made this render, to keep beside the audio */
  provenance: Provenance
  /** milliseconds: evaluating the code, and rendering in the page */
  evaluateMs: number
  renderMs: number
}

/** What a render was made from. The same engine, browser build, sounds, code and seed give the same audio
 *  to within float noise; anything else is another render. */
export interface Provenance {
  engine: { name: string; version: string }
  /** the browser build that rendered, e.g. "142.0.7444.60" */
  browser: string
  /** the sound set the render was held to (null: none) and the version of the engine's sound files */
  sounds: { set: SoundSet | null; version: string }
  code: { sha256: string }
  seconds: number
  sampleRate: number
  seed: number
  /** the licences of every sound file heard, sorted. Synthesized sources are the engine's own and add none.
   *  'unknown' is a sound from a pack: its terms are its user's to know. */
  licenses: SoundLicense[]
  /** the credits owed: one line per engine sound that is not CC0 */
  credits: { sound: string; license: SoundLicense; credit: string }[]
  /** the packs from outside the engine that were heard */
  packs: string[]
  /** every sound file played */
  files: PlayedFile[]
  master: MasterReport
}

export async function renderPiece(code: string, opts: RenderPieceOptions): Promise<RenderPieceResult> {
  const t0 = Date.now()
  const piece = evaluate(code)
  const events = piece.events(opts.seconds)
  const evaluateMs = Date.now() - t0
  const mix = piece.automation(opts.seconds)
  const seed = opts.seed ?? 1
  const r = await renderEvents(events, { seconds: opts.seconds, sounds: opts.sounds, packs: piece.packs, packsDir: opts.packsDir, soundsDir: opts.soundsDir, sampleRate: opts.sampleRate, seed, browser: opts.browser, cps: piece.cps, mix })
  return finishPiece(code, r, { events, cps: piece.cps, mix, seed, seconds: opts.seconds, evaluateMs })
}

/** The end of a piece's render: the end of the master chain on the engine's output (in place), and what made it. */
export function finishPiece(code: string, r: RenderEventsResult, p: { events: PatternEvent[]; cps: number; mix: MixInput | undefined; seed: number; seconds: number; evaluateMs: number }): RenderPieceResult {
  const truePeakIn = truePeakDb(r.audio)
  const m = p.mix?.master ?? {}
  const master = finishMaster(r.audio, r.sampleRate, { lufs: m.lufs, ceiling: m.ceiling, maxgr: m.maxgr, release: m.limitrelease })
  const provenance: Provenance = { ...provenanceOf(code, r, p.seed, p.seconds), master }
  return { audio: r.audio, sampleRate: r.sampleRate, events: p.events, cps: p.cps, master, truePeakIn, missing: r.missing, failedUrls: r.failedUrls, provenance, evaluateMs: p.evaluateMs, renderMs: r.renderMs }
}

/** what a render of the engine was made from: everything in a Provenance but the master */
export function provenanceOf(code: string, r: RenderEventsResult, seed: number, seconds: number): Omit<Provenance, 'master'> {
  const credits = new Map<string, { sound: string; license: SoundLicense; credit: string }>()
  for (const f of r.played) if (f.license !== 'CC0 1.0' && f.license !== UNKNOWN) credits.set(f.sound, { sound: f.sound, license: f.license, credit: f.credit })
  return {
    engine: { name: pkg.name, version: pkg.version },
    browser: r.browser,
    sounds: r.sounds,
    code: { sha256: createHash('sha256').update(code).digest('hex') },
    seconds,
    sampleRate: r.sampleRate,
    seed,
    licenses: [...new Set(r.played.map((f) => f.license))].sort(),
    credits: [...credits.values()].sort((a, b) => (a.sound < b.sound ? -1 : 1)),
    packs: [...new Set(r.played.filter((f) => f.license === UNKNOWN).map((f) => f.credit))].sort(),
    files: r.played,
  }
}
