// renderEvents(events, {seconds, soundsDir}) -> stereo audio: the voice engine run offline in a headless
// browser. The page is served from a made-up origin by request interception, so nothing listens on a port
// and the page reaches no network: it gets the engine bundle and the sound files it was told to fetch.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, normalize, sep } from 'node:path'
import type { Browser } from 'playwright'
import type { Stereo } from '../master/loudness.ts'
import { soundFile, SOUNDS_VERSION } from '../sounds/files.ts'
import type { PackRequest } from '../sounds/packs.ts'
import { filesIn } from '../sounds/dir.ts'
import { PACKS_PATH, SampleMap, SOUNDS_PATH, type SoundLicense, type SoundSet } from '../sounds/samples.ts'
import { loadPacks, readPackFile } from './packs.ts'
import type { CAL, MixInput, SwellHeard } from '../voice/engine.ts'
import type { VoicingName } from '../voice/params.ts'
import { resolveEvents, type BounceRequest, type VoiceEvent } from '../voice/resolve.ts'
import { voiceBundle } from './bundle.ts'
import { keepPage } from './lost.ts'
import { launchBrowser } from './launch.ts'

export { DEFAULT_IR, type BounceRequest, type VoiceEvent } from '../voice/resolve.ts'
export interface RenderEventsOptions {
  seconds: number
  /** Hold the render to a sound set: `cc0` (only CC0 or Unlicense sounds, so the render can be released as CC0) or
   *  `cc-by` (adds the sounds that need a credit). A sound outside the set stops the render. Left out, the
   *  render plays whatever the piece names and records what it played: what a sound may be used for is its
   *  user's to know. */
  sounds?: SoundSet
  /** the sound packs the piece loads with samples() (Piece.packs) */
  packs?: PackRequest[]
  /** the directory a pack named by a relative path is read from (default: the working directory) */
  packsDir?: string
  sampleRate?: number
  /** the sounds directory: the folder that holds the audio the manifests name. Default: $VOS_MUSIC_SOUNDS */
  soundsDir?: string
  /** tempo in cycles per second (unit "c" samples); default 0.5 */
  cps?: number
  seed?: number
  browser?: Browser
  cal?: Partial<typeof CAL>
  /** bus / master processing: piece.automation(seconds) (this engine's extension) */
  mix?: MixInput
  /** synth voicing: 'vos' (default: the voice-core defaults) or 'plain' (every default off: the base law) */
  voicing?: VoicingName
  /** play the notes the voice kernel can play as compiled voices (src/voice/compiled). Off by default; the
   *  environment's VOICE_COMPILED=1 turns it on for a render that does not say. */
  compiled?: boolean
  /** keep a voice silent until its note starts (EngineInput.quietBefore). Off by default; VOICE_QUIET_BEFORE=1 */
  quietBefore?: boolean
  /** A stem render: `mute[i]` true leaves event i unheard. The event is still built and still takes its turn
   *  in everything the events share (round robins, random draws, choke groups, the ducks it keys), so the
   *  events that are heard sound as they do in the full render. `played` then lists the files that were heard. */
  mute?: boolean[]
  /** A split render: `split[i]` is the stem event i belongs to, counted from 0 (null or left out: in no stem).
   *  ONE pass then gives the mix (`audio`, as without a split) and every stem (`stems`), each what a stem render
   *  with the other events muted gives. `layers` is the mix as it was read out beside the stems. */
  split?: (number | null | undefined)[]
  /** resampling: the piece's bounce() patterns (Piece.bounces()), rendered first, in order, and played as sounds by
   *  name. Their sounds are held to the render's sound set like any other. */
  bounces?: BounceRequest[]
}
export interface RenderEventsResult {
  audio: Stereo
  sampleRate: number
  renderMs: number
  /** sounds no file answers to (those events were silent) */
  missing: string[]
  /** Distinct out-of-range sample selections, for review without changing playback. */
  sampleWarnings?: string[]
  /** every reverse swell the render played, measured as it was made: where it lands and how far it rises */
  swells: SwellHeard[]
  /** sound files the page could not fetch or decode */
  failedUrls: string[]
  /** the same files by the names they have in the sounds directory or in their pack */
  failedFiles: string[]
  /** every sound file this render played, sorted by path */
  played: PlayedFile[]
  /** the sound set the render was made with and the version of its files */
  sounds: { set: SoundSet | null; version: string }
  /** the browser that rendered, e.g. "Chrome/142.0.7444.60" */
  browser: string
  /** a split render: each stem's audio, by its number (a stem nothing sounded in is silence) */
  stems?: Stereo[]
  /** a split render: the mix as read out stretch by stretch beside the stems (it is `audio`) */
  mixRead?: Stereo
}

/** a sound file a render played */
export interface PlayedFile {
  /** its path inside the sounds directory, or the address of a file from a pack */
  file: string
  sha256: string
  bytes: number
  /** the sound it belongs to (a manifest row, or a pack's name for it), its licence, and who to credit or
   *  the pack it came from */
  sound: string
  license: SoundLicense
  credit: string
  /** an engine sound whose bytes are not the ones the manifest lists (a file replaced under its name) */
  changed?: true
}

/** A render held to a sound set asked for a sound the set does not hold. Nothing was rendered. */
export class SoundSetError extends Error {
  constructor(readonly set: SoundSet, readonly refused: { name: string; sound: string; license: SoundLicense }[], readonly packs: string[] = []) {
    const list = refused.map((r) => `${r.name}${r.name === r.sound ? '' : ` (plays ${r.sound})`}: ${r.license}`).join('; ')
    const sounds = refused.length ? `the ${set} sound set does not hold ${refused.length === 1 ? 'this sound' : 'these sounds'}: ${list}. ` : ''
    const outside = packs.length ? `the ${set} sound set holds no sounds from outside the engine, and the piece loads ${packs.join(', ')}. ` : ''
    super(`${outside}${sounds}Use other sounds, ${set === 'cc0' && !packs.length ? 'render with the cc-by set and credit them, ' : ''}or render without a sound set.`)
    this.name = 'SoundSetError'
  }
}

/** the sounds directory a render uses when none is handed in */
export function defaultSoundsDir(): string {
  const dir = process.env.VOS_MUSIC_SOUNDS
  if (!dir) throw new Error('no sounds directory: pass soundsDir, or set VOS_MUSIC_SOUNDS to the folder that holds the sound files (`vos-music sounds fetch <dir>` downloads them)')
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`the sounds directory is not a folder: ${dir}`)
  return dir
}

const ORIGIN = 'https://voice.local'
const maps = new Map<string, SampleMap>()
const sampleMap = (dir: string) => {
  if (!maps.has(dir)) maps.set(dir, new SampleMap(filesIn(dir)).init())
  return maps.get(dir)!
}

export async function renderEvents(events: VoiceEvent[], opts: RenderEventsOptions): Promise<RenderEventsResult> {
  const T0 = Date.now()
  const dbg = (m: string) => process.env.VOICE_DEBUG && console.error(`[voice ${Date.now() - T0} ms] ${m}`)
  const sr = opts.sampleRate ?? 48000
  const dir = normalize(opts.soundsDir ?? defaultSoundsDir())
  // a render held to a set loads nothing from outside: the packs are refused before anything is fetched
  const asked = (opts.packs ?? []).map((p) => ('from' in p ? p.from : p.base ?? 'a map in the piece'))
  if (opts.sounds && asked.length) throw new SoundSetError(opts.sounds, [], asked)
  const map = sampleMap(dir).withPacks(await loadPacks(opts.packs ?? [], opts.packsDir))
  const { play, bounces, rooms, urls, refs, heard, refused, missing, sampleWarnings } = resolveEvents(events, map, { seed: opts.seed, sounds: opts.sounds, mute: opts.mute, split: opts.split, bounces: opts.bounces, buses: opts.mix?.buses })
  const urlIndex = new Map(urls.map((u, i) => [u, i]))
  if (refused.length) throw new SoundSetError(opts.sounds!, refused)
  const packBytes = new Map<string, Buffer>()
  const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
  const played: PlayedFile[] = []
  for (const u of urls) {
    const ref = refs.get(u)!
    const fromPack = map.packFile(u)
    if (fromPack) {
      const { address, bytes } = await readPackFile(fromPack.pack, fromPack.file)
      packBytes.set(u, bytes)
      if (heard.has(u)) played.push({ file: address, sha256: sha(bytes), bytes: bytes.length, ...ref })
      continue
    }
    // an engine sound: is the file the one the manifest lists? A render held to a set plays no other.
    const file = u.slice(SOUNDS_PATH.length)
    const bytes = readFileSync(join(dir, file))
    const sha256 = sha(bytes)
    const listed = soundFile(file)?.sha256 === sha256
    if (!listed && opts.sounds) throw new Error(`the sound file ${file} in ${dir} is not the one the manifest lists (its bytes differ), so this render cannot be held to the ${opts.sounds} set`)
    if (heard.has(u)) played.push({ file, sha256, bytes: bytes.length, ...ref, ...(listed ? {} : { changed: true as const }) })
  }
  played.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
  dbg(`resolved ${play.length} events, ${urls.length} samples`)
  const bundle = await voiceBundle()
  dbg('bundled')
  const browser = opts.browser ?? (await launchBrowser())
  // (the browser may drop a page: the render is run again in a new one)
  const inPage = async (): Promise<RenderEventsResult> => {
    const context = await browser.newContext()
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    // VOICE_FLAT_SUM=1 renders without the deterministic summing (src/voice/junction.ts), to reproduce Chrome's
    // run-to-run differences
    if (process.env.VOICE_FLAT_SUM) await page.addInitScript('globalThis.__voiceFlatSum = true')
    await page.route(`${ORIGIN}/**`, async (route) => {
      const url = new URL(route.request().url())
      if (url.pathname === '/voice.html') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><script src="/voice.js"></script>' })
      if (url.pathname === '/voice.js') return route.fulfill({ path: bundle, contentType: 'text/javascript' })
      // a sound file: only a path inside the sounds directory, only a file this render asked for
      const path = decodeURIComponent(url.pathname)
      if (path.startsWith(PACKS_PATH) && packBytes.has(path)) return route.fulfill({ body: packBytes.get(path) })
      if (!path.startsWith(SOUNDS_PATH) || !urlIndex.has(path)) return route.fulfill({ status: 404, body: 'not found' })
      const file = normalize(join(dir, path.slice(SOUNDS_PATH.length)))
      if (!file.startsWith(dir + sep) || !existsSync(file) || !statSync(file).isFile()) return route.fulfill({ status: 404, body: 'not found' })
      return route.fulfill({ path: file })
    })
    const fileName = (address: string) => {
      const path = decodeURIComponent(new URL(address, ORIGIN).pathname)
      return map.packFile(path)?.file ?? (path.startsWith(SOUNDS_PATH) ? path.slice(SOUNDS_PATH.length) : address)
    }
    try {
      await page.goto(`${ORIGIN}/voice.html`)
      const stemCount = opts.split ? Math.max(0, ...opts.split.map((x) => (typeof x === 'number' ? x + 1 : 0))) : 0
      const input = { seconds: opts.seconds, sampleRate: sr, events: play, bounces: bounces.length ? bounces : undefined, cps: opts.cps ?? 0.5, seed: opts.seed ?? 1, cal: opts.cal, mix: opts.mix, rooms, voicing: opts.voicing ?? 'vos', compiled: opts.compiled ?? !!process.env.VOICE_COMPILED, quietBefore: opts.quietBefore ?? !!process.env.VOICE_QUIET_BEFORE, urls: urls.map((u) => ORIGIN + u), split: stemCount || undefined }
      dbg('page ready')
      const info = await page.evaluate((inp) => (window as any).__voice.render(inp), input as any)
      dbg(`rendered (${info.renderMs} ms in page)`)
      const chunk = 1 << 20
      const audio = [new Float32Array(info.frames), new Float32Array(info.frames)] as Stereo
      for (let ch = 0; ch < 2; ch++) {
        for (let start = 0; start < info.frames; start += chunk) {
          const b64: string = await page.evaluate(([c, s, l]) => (window as any).__voice.readChunk(c, s, l), [ch, start, chunk])
          const bytes = Buffer.from(b64, 'base64')
          audio[ch].set(new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4), start)
        }
      }
      dbg('read back')
      // a split render: every stem (silence where nothing sounded), and the mix as it was read out beside them
      let stems: Stereo[] | undefined, mixRead: Stereo | undefined
      if (stemCount) {
        const layer = async (L: number): Promise<Stereo> => {
          const a = [new Float32Array(info.frames), new Float32Array(info.frames)] as Stereo
          if (!(info.layers as number[] | undefined)?.includes(L)) return a
          for (let ch = 0; ch < 2; ch++) for (let start = 0; start < info.frames; start += chunk) {
            const b64: string = await page.evaluate(([c, s, l, y]) => (window as any).__voice.readChunk(c, s, l, y), [ch, start, chunk, L])
            const bytes = Buffer.from(b64, 'base64')
            a[ch].set(new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4), start)
          }
          return a
        }
        mixRead = await layer(0)
        stems = []
        for (let k = 0; k < stemCount; k++) stems.push(await layer(k + 1))
      }
      return { stems, mixRead, audio, sampleRate: sr, renderMs: info.renderMs, missing: [...missing], sampleWarnings: [...sampleWarnings], swells: (info.swells as SwellHeard[] | undefined) ?? [], failedUrls: info.failed, failedFiles: (info.failed as string[]).map(fileName), played, sounds: { set: opts.sounds ?? null, version: SOUNDS_VERSION }, browser: browser.version() }
    } catch (e) {
      throw new Error(`voice render failed: ${(e as Error).message}${errors.length ? `\npage errors:\n${errors.join('\n')}` : ''}`)
    } finally {
      // (a page that is gone cannot be closed, and its error must not take the place of the render's own)
      await context.close().catch(() => {})
    }
  }
  try {
    return await keepPage(inPage, () => browser.isConnected())
  } finally {
    if (!opts.browser) await browser.close()
  }
}

/** How far two renders are apart: the peak difference in dBFS (-Infinity when they are bit-identical, Infinity
 *  when their lengths differ) and the 100 ms windows that differ by more than -120 dBFS, as [seconds, dBFS]. */
export function renderDiff(a: Stereo, b: Stereo, sampleRate: number): { peakDb: number; spots: [number, number][] } {
  if (a[0].length !== b[0].length) return { peakDb: Infinity, spots: [[0, Infinity]] }
  const W = Math.round(sampleRate / 10), spots: [number, number][] = []
  let peak = 0
  for (let w = 0; w < a[0].length; w += W) {
    let d = 0
    for (let c = 0; c < 2; c++) for (let i = w; i < Math.min(a[0].length, w + W); i++) d = Math.max(d, Math.abs(a[c][i] - b[c][i]))
    peak = Math.max(peak, d)
    if (d > 0 && 20 * Math.log10(d) > -120) spots.push([w / sampleRate, 20 * Math.log10(d)])
  }
  return { peakDb: peak > 0 ? 20 * Math.log10(peak) : -Infinity, spots }
}
