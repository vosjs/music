// Every render the tests make goes through this file: one browser for a test file, and one place (COMMON)
// to set an option that every render must carry.
import type { Browser } from 'playwright'
import type { Stereo } from '../../src/master/loudness.ts'
import {
  launchBrowser, renderEvents as engineRenderEvents, renderPiece as engineRenderPiece,
  type RenderEventsOptions, type RenderEventsResult, type RenderPieceOptions, type RenderPieceResult, type VoiceEvent,
} from '../../src/node/index.ts'
import { evaluate } from '../../src/pattern/index.ts'
import type { VoicingName } from '../../src/voice/params.ts'

/** the sounds directory. A test file that renders through the engine is skipped without it */
export const SOUNDS = process.env.VOS_MUSIC_SOUNDS

/** The two synth voicings, named for what they are: the base law (every voice-core default off) and the
 *  engine's default. The option values are being renamed, so the tests spell them here and nowhere else. */
export const BASE_VOICING: VoicingName = 'plain'
export const CORE_VOICING: VoicingName = 'vos'

/** Options every render in the tests carries. An option set here leaves the wrappers' own parameters,
 *  so a test cannot pass another value by accident. */
const COMMON = {}
type Common = 'browser' | keyof typeof COMMON

let browser: Promise<Browser> | null = null
/** the browser this test file renders in, launched on first use */
export const sharedBrowser = (): Promise<Browser> => (browser ??= launchBrowser())
/** call in afterAll */
export async function closeBrowser() {
  const b = browser
  browser = null
  if (b) await (await b).close()
}

/** an event list played by the voice engine */
export async function renderEvents(events: VoiceEvent[], opts: Omit<RenderEventsOptions, Common>): Promise<RenderEventsResult> {
  return engineRenderEvents(events, { ...COMMON, ...opts, browser: await sharedBrowser() })
}

/** a piece's code to a finished master */
export async function renderPiece(code: string, opts: Omit<RenderPieceOptions, Common>): Promise<RenderPieceResult> {
  return engineRenderPiece(code, { ...COMMON, ...opts, browser: await sharedBrowser() })
}

/** a piece's code played at its own tempo with its mix() and master() settings and its bounces, before the end of the
 *  master chain (no loudness target, no limiter): what a probe of one control measures */
export async function renderCode(code: string, seconds: number, opts: Omit<RenderEventsOptions, Common | 'seconds' | 'cps' | 'mix' | 'bounces'> = {}): Promise<Stereo> {
  const piece = evaluate(code)
  const bounces = piece.bounces()
  const r = await renderEvents(piece.events(seconds), { ...opts, seconds, cps: piece.cps, mix: piece.automation(seconds), ...(bounces.length ? { bounces } : {}) })
  return r.audio
}

const remembered = new Map<string, Promise<Stereo>>()
/** renderCode, made once for a test file and handed out again: for the dry or reference render that several
 *  measurements of one file are read against. It is remembered under everything that reaches the engine (the
 *  code, the seconds and every option), and each caller is handed a copy of its own. Never for a test that holds
 *  two renders to each other (the same piece twice, a setting at rest against none): asked twice here, a piece is
 *  rendered once. */
export async function renderCodeOnce(code: string, seconds: number, opts: Omit<RenderEventsOptions, Common | 'seconds' | 'cps' | 'mix' | 'bounces'> = {}): Promise<Stereo> {
  for (const [k, v] of Object.entries(opts)) if (v !== undefined && !['string', 'number', 'boolean'].includes(typeof v)) throw new Error(`renderCodeOnce: the option ${k} is not a plain value, and a render is remembered by its options`)
  const key = JSON.stringify([code, seconds, Object.entries(opts).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))])
  let made = remembered.get(key)
  if (!made) {
    remembered.set(key, (made = renderCode(code, seconds, opts)))
    made.catch(() => remembered.delete(key))
  }
  const audio = await made
  return [audio[0].slice(), audio[1].slice()]
}

export type { VoiceEvent }
