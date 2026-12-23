// A piece built in the page that shows it: one pass of the engine gives the whole mix and every row alone,
// handed over stretch by stretch while it renders, from the sound set as it is published.
//
// The sound is the engine's own: the same events, the same lookup of sound files and the same render the
// command line runs, so what a page builds is what `vos-music render` writes before the end of the master
// chain (finishMaster, which a page runs on the mix when it packages a file).
//
// buildLive() patches AudioNode's connect and disconnect in the document it runs in (the exact summing that
// makes a render come out the same run to run, src/voice/junction.ts). Run it in a document that does nothing
// else with Web Audio.
import { soundFile, SOUNDS_VERSION } from '../sounds/files.ts'
import { hostedSoundUrl, SOUNDS_HOST } from '../sounds/hosted.ts'
import { SampleMap, SOUNDS_PATH } from '../sounds/samples.ts'
import { type EngineInput, renderEngine, SPLIT_FRAMES } from '../voice/engine.ts'
import { installDeterministicSumming } from '../voice/junction.ts'
import { resolveEvents } from '../voice/resolve.ts'
import '../voice/worklets/vcf.ts'
import '../voice/worklets/vco.ts'
import '../voice/worklets/modal-synth.ts'
import '../voice/worklets/pluck-synth.ts'
import '../voice/worklets/fm.ts'
import '../voice/worklets/voice.ts'
import '../voice/worklets/wavetable.ts'
import { type LiveChunk, type LivePlan, PieceError } from './plan.ts'

export interface BuildOptions {
  /** every stretch, in order, as it is rendered. The arrays are the receiver's to keep. A promise is waited
   *  for, so a slow receiver holds the build back and nothing piles up. */
  onChunk: (chunk: LiveChunk) => void | Promise<void>
  /** how many of the piece's sound files have arrived */
  onSounds?: (done: number, total: number) => void
  /** The rows too, each alone (on unless false). Without them the build is the mix alone, the render a file
   *  gets: several times quicker on a piece of many rows, since no row is rendered beside the mix. Its
   *  stretches are handed over once the render is done, in the same order and lengths, with no rows. */
  rows?: boolean
  /** how far a build of the mix alone has got, in seconds of the piece (its stretches come at the end) */
  onProgress?: (seconds: number) => void
  /** where the sound set is published (the set's own host when not given) */
  base?: string
  sampleRate?: number
  seed?: number
  /** stop: no further stretch is handed over, and the build ends with an AbortError */
  signal?: AbortSignal
  fetch?: typeof fetch
}

export interface LiveBuilt {
  seconds: number
  sampleRate: number
  frames: number
  /** the sound set the files came from */
  sounds: string
  /** how long the files took to arrive and the render took, ms */
  loadMs: number
  renderMs: number
  /** sounds the set has no file for (their events are left out), and files that did not arrive */
  missing: string[]
  failed: string[]
}

let hosted: SampleMap | undefined
/** the sound map of the published set: a file is there when the set lists it */
const hostedMap = () => (hosted ??= new SampleMap((path) => !!soundFile(path)).init())

let summing = false
const aborted = () => new DOMException('The build was stopped', 'AbortError')

/** how many sound files are asked for at once */
const FETCHES = 8

/** Build a planned piece. Resolves when the last stretch has been handed to `onChunk`. */
export async function buildLive(plan: LivePlan, opts: BuildOptions): Promise<LiveBuilt> {
  if (plan.packs.length) throw new PieceError(`The piece loads sounds from outside the sound set (${plan.packs.join(', ')}), which a page does not fetch.`)
  if (!summing) { installDeterministicSumming(); summing = true }
  const sampleRate = opts.sampleRate ?? 48000
  const seed = opts.seed ?? 1
  const get = opts.fetch ?? fetch
  const { signal } = opts
  const rows = plan.view.rows.length
  const { play, bounces, rooms, urls, missing } = resolveEvents(plan.events, hostedMap(), { seed, split: opts.rows === false ? undefined : plan.rowOf, bounces: plan.bounces, buses: plan.mix?.buses })

  // ---- the sound files, a few at a time
  const t0 = performance.now()
  const dec = new OfflineAudioContext(2, 1, sampleRate)
  const buffers: (AudioBuffer | null)[] = new Array(urls.length).fill(null)
  let next = 0, done = 0
  opts.onSounds?.(0, urls.length)
  const worker = async () => {
    for (;;) {
      const i = next++
      if (i >= urls.length) return
      if (signal?.aborted) throw aborted()
      try {
        const path = urls[i].startsWith(SOUNDS_PATH) ? urls[i].slice(SOUNDS_PATH.length) : null
        if (path !== null) {
          const r = await get(hostedSoundUrl(path, opts.base ?? SOUNDS_HOST), { signal })
          if (r.ok) buffers[i] = await dec.decodeAudioData(await r.arrayBuffer())
        }
      } catch (e) {
        if (signal?.aborted) throw aborted()
        buffers[i] = null
      }
      opts.onSounds?.(++done, urls.length)
    }
  }
  await Promise.all(Array.from({ length: Math.min(FETCHES, Math.max(1, urls.length)) }, worker))
  const failed = urls.filter((_, i) => !buffers[i])
  const loadMs = Math.round(performance.now() - t0)

  // ---- the render: layer 0 is the mix, layer r + 1 is row r
  const t1 = performance.now()
  const input: EngineInput = { seconds: plan.seconds, sampleRate, events: play, bounces: bounces.length ? bounces : undefined, cps: plan.cps, seed, mix: plan.mix, rooms, voicing: 'vos' }
  const frames = Math.max(1, Math.ceil(plan.seconds * sampleRate))
  if (opts.rows === false) {
    // The mix alone: the engine's plain render, whole, then handed over in the stretches a split render reads.
    // (A render cannot be stopped part-way: a build that is stopped ends here, and its render is let run out.)
    const stopped = new Promise<never>((_, rej) => signal?.addEventListener('abort', () => rej(aborted()), { once: true }))
    const audio = await Promise.race([renderEngine(input, buffers, undefined, undefined, opts.onProgress), stopped])
    const left = audio.getChannelData(0), right = audio.getChannelData(1)
    for (let start = 0; start < frames; start += SPLIT_FRAMES) {
      if (signal?.aborted) throw aborted()
      const end = Math.min(frames, start + SPLIT_FRAMES, left.length)
      if (end <= start) break
      await opts.onChunk({ start, frames: end - start, mix: [left.slice(start, end), right.slice(start, end)], rows: [] })
    }
    return { seconds: plan.seconds, sampleRate, frames, sounds: SOUNDS_VERSION, loadMs, renderMs: Math.round(performance.now() - t1), missing: [...missing], failed }
  }
  await renderEngine(input, buffers, {
    stems: rows,
    onChunk: async (c) => {
      if (signal?.aborted) throw aborted()
      // the render runs on past the piece's end to its last read: nothing past the end is handed over
      const n = Math.min(c.frames, frames - c.start)
      if (n <= 0) return
      const cut = (a: [Float32Array, Float32Array]): [Float32Array, Float32Array] => (n === c.frames ? a : [a[0].slice(0, n), a[1].slice(0, n)])
      const chunk: LiveChunk = { start: c.start, frames: n, mix: null, rows: [] }
      for (const l of c.layers) {
        if (l.layer === 0) chunk.mix = cut(l.channels)
        else chunk.rows.push({ row: l.layer - 1, channels: cut(l.channels) })
      }
      await opts.onChunk(chunk)
    },
  })
  if (signal?.aborted) throw aborted()
  return { seconds: plan.seconds, sampleRate, frames, sounds: SOUNDS_VERSION, loadMs, renderMs: Math.round(performance.now() - t1), missing: [...missing], failed }
}
