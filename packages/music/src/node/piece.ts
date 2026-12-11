// A piece's code -> a finished master: evaluate, play, then the end of the master chain. Whatever the piece
// sets with master({...}) runs in the engine; after it come a loudness target (master({lufs}); default: keep
// the level), a trim that keeps limiting under master({maxgr}) dB (default 3) and a true-peak limiter at
// master({ceiling}) dBTP (default -1).
//
// `evaluate` RUNS the piece's code (it is JavaScript). Call this only with code you would run yourself.
import type { Browser } from 'playwright'
import { truePeakDb, type Stereo } from '../master/loudness.ts'
import { finishMaster, type MasterReport } from '../master/master.ts'
import { evaluate, type PatternEvent } from '../pattern/index.ts'
import { renderEvents } from './render.ts'

export interface RenderPieceOptions {
  /** length of the render in seconds */
  seconds: number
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
  played: string[]
  browser: string
  /** milliseconds: evaluating the code, and rendering in the page */
  evaluateMs: number
  renderMs: number
}

export async function renderPiece(code: string, opts: RenderPieceOptions): Promise<RenderPieceResult> {
  const t0 = Date.now()
  const piece = evaluate(code)
  const events = piece.events(opts.seconds)
  const evaluateMs = Date.now() - t0
  const mix = piece.automation(opts.seconds)
  const r = await renderEvents(events, { seconds: opts.seconds, soundsDir: opts.soundsDir, sampleRate: opts.sampleRate, seed: opts.seed, browser: opts.browser, cps: piece.cps, mix })
  const truePeakIn = truePeakDb(r.audio)
  const m = mix?.master ?? {}
  const master = finishMaster(r.audio, r.sampleRate, { lufs: m.lufs, ceiling: m.ceiling, maxgr: m.maxgr, release: m.limitrelease })
  return { audio: r.audio, sampleRate: r.sampleRate, events, cps: piece.cps, master, truePeakIn, missing: r.missing, failedUrls: r.failedUrls, played: r.played, browser: r.browser, evaluateMs, renderMs: r.renderMs }
}
