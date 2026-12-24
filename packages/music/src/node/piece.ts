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
import { evaluate, type Bounce, type PatternEvent } from '../pattern/index.ts'
import { isPublicDomain, UNKNOWN, type SoundLicense, type SoundSet } from '../sounds/samples.ts'
import type { MixInput } from '../voice/engine.ts'
import { adviceOf, type Advice } from './advice.ts'
import { ignoredSettings } from './ignored.ts'
import { renderEvents, type PlayedFile, type RenderEventsResult } from './render.ts'

/** A stretch of a render kept as its result: what sounds from `from` seconds to the render's end, played
 *  `times` times end to end (default once). The engine still plays the piece from its start, so the stretch
 *  holds what it holds in the piece: what rings into it from the bars before, and the mix as it stands there. */
export interface Excerpt { from: number; times?: number }

/** Bars `first` to `last` of a piece (counted from 1, both included) in seconds. A bar is a cycle. */
export function barSpan(code: string, first: number, last: number = first): { from: number; to: number; bar: number } {
  if (!(Number.isInteger(first) && Number.isInteger(last) && first >= 1 && last >= first)) throw new Error(`barSpan: bars ${first}..${last} is not a range of whole bars counted from 1`)
  const { cps } = evaluate(code)
  if (!(cps > 0)) throw new Error('barSpan: the piece sets no tempo')
  const bar = 1 / cps
  return { from: (first - 1) * bar, to: last * bar, bar }
}

/** `a..b` or `a` as bars counted from 1: [first, last], or null when it is not that. */
export function parseBars(s: string | undefined): [number, number] | null {
  const m = /^(\d+)(?:\.\.(\d+))?$/.exec(s ?? '')
  if (!m) return null
  const first = Number(m[1]), last = Number(m[2] ?? m[1])
  return first >= 1 && last >= first ? [first, last] : null
}

/** The excerpt of a render's audio: the samples from `from` on, `times` times. */
export function excerptOf(audio: Stereo, sampleRate: number, ex: Excerpt): Stereo {
  const start = Math.min(audio[0].length, Math.max(0, Math.round(ex.from * sampleRate)))
  const n = audio[0].length - start
  const times = Math.max(1, Math.floor(ex.times ?? 1))
  return audio.map((ch) => {
    const out = new Float32Array(n * times)
    const cut = ch.subarray(start)
    for (let k = 0; k < times; k++) out.set(cut, k * n)
    return out
  }) as Stereo
}

/** The events an excerpt holds: those that start in it, on the excerpt's own clock, once for each time it plays. */
export function excerptEvents<E extends { t: number }>(events: E[], seconds: number, ex: Excerpt): E[] {
  const times = Math.max(1, Math.floor(ex.times ?? 1))
  const len = seconds - ex.from
  const inside = events.filter((e) => e.t >= ex.from - 1e-9)
  return Array.from({ length: times }, (_, k) => inside.map((e) => ({ ...e, t: e.t - ex.from + k * len }))).flat()
}

export interface RenderPieceOptions {
  /** how far into the piece the render plays, in seconds: its length, unless `excerpt` keeps less */
  seconds: number
  /** keep a stretch of the render and not the whole of it (see Excerpt) */
  excerpt?: Excerpt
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
  /** Distinct out-of-range sample selections, for review without changing playback. */
  sampleWarnings?: string[]
  failedUrls: string[]
  /** the same files by the names they have in the sounds directory or in their pack */
  failedFiles: string[]
  /** the settings that changed nothing: a key mix() or master() does not have, a slope the filters do not have */
  ignored: string[]
  /** what plays, but probably not as it was meant: a swell that does not rise, a clipper with no ceiling of its own */
  advice: Advice[]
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
  /** how far into the piece the render played */
  seconds: number
  /** when the render is a stretch of the piece: where it starts, seconds, and how many times it plays */
  excerpt?: { from: number; times: number }
  sampleRate: number
  seed: number
  /** the licences of every sound file heard, sorted. Synthesized sources are the engine's own and add none.
   *  'unknown' is a sound from a pack: its terms are its user's to know. */
  licenses: SoundLicense[]
  /** the credits owed: one line per engine sound whose licence asks for one (not CC0, not the Unlicense) */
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
  const bounces = piece.bounces()
  const r = await renderEvents(events, { seconds: opts.seconds, sounds: opts.sounds, packs: piece.packs, packsDir: opts.packsDir, soundsDir: opts.soundsDir, sampleRate: opts.sampleRate, seed, browser: opts.browser, cps: piece.cps, mix, ...(bounces.length ? { bounces } : {}) })
  return finishPiece(code, r, { events, cps: piece.cps, mix, seed, seconds: opts.seconds, evaluateMs, excerpt: opts.excerpt, bounces })
}

/** The end of a piece's render: the end of the master chain on the engine's output (in place), and what made it. */
export function finishPiece(code: string, r: RenderEventsResult, p: { events: PatternEvent[]; cps: number; mix: MixInput | undefined; seed: number; seconds: number; evaluateMs: number; excerpt?: Excerpt; bounces?: Bounce[] }): RenderPieceResult {
  // a stretch is cut out before the end of the master chain, so the loudness, trim and limiter are its own
  if (p.excerpt) r.audio = excerptOf(r.audio, r.sampleRate, p.excerpt)
  const events = p.excerpt ? excerptEvents(p.events, p.seconds, p.excerpt) : p.events
  const truePeakIn = truePeakDb(r.audio)
  const m = p.mix?.master ?? {}
  const master = finishMaster(r.audio, r.sampleRate, { lufs: m.lufs, loudness: m.loudness, ceiling: m.ceiling, maxgr: m.maxgr, release: m.limitrelease })
  const provenance: Provenance = { ...provenanceOf(code, r, p.seed, p.seconds, p.excerpt), master }
  return { audio: r.audio, sampleRate: r.sampleRate, events, cps: p.cps, master, truePeakIn, missing: r.missing, sampleWarnings: r.sampleWarnings, failedUrls: r.failedUrls, failedFiles: r.failedFiles, ignored: ignoredSettings(p), advice: adviceOf({ mix: p.mix, swells: r.swells }), provenance, evaluateMs: p.evaluateMs, renderMs: r.renderMs }
}

/** what a render of the engine was made from: everything in a Provenance but the master */
export function provenanceOf(code: string, r: RenderEventsResult, seed: number, seconds: number, excerpt?: Excerpt): Omit<Provenance, 'master'> {
  const credits = new Map<string, { sound: string; license: SoundLicense; credit: string }>()
  for (const f of r.played) if (!isPublicDomain(f.license) && f.license !== UNKNOWN) credits.set(f.sound, { sound: f.sound, license: f.license, credit: f.credit })
  return {
    engine: { name: pkg.name, version: pkg.version },
    browser: r.browser,
    sounds: r.sounds,
    code: { sha256: createHash('sha256').update(code).digest('hex') },
    // Match the facts and events sidecars exactly, including fractional bar lengths.
    seconds,
    ...(excerpt ? { excerpt: { from: Math.round(excerpt.from * 1e5) / 1e5, times: Math.max(1, Math.floor(excerpt.times ?? 1)) } } : {}),
    sampleRate: r.sampleRate,
    seed,
    licenses: [...new Set(r.played.map((f) => f.license))].sort(),
    credits: [...credits.values()].sort((a, b) => (a.sound < b.sound ? -1 : 1)),
    packs: [...new Set(r.played.filter((f) => f.license === UNKNOWN).map((f) => f.credit))].sort(),
    files: r.played,
  }
}
