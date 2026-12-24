// A piece as stems: the same render with only some of its events heard, once per stem.
//
// What a stem is. A stem is the piece played whole with every event outside the stem left unheard, taken
// where the engine hands its audio over: after the buses and the part of the master that runs in the engine
// (master({...}) settings), before the end of the master chain (no loudness trim, no limiter). An unheard
// event is still built and still takes its turn in everything the events share: round robins, the random
// draws behind phases and noise, voice numbers, choke groups, the delay line's settings, and the ducks it
// keys. So a bass stem pumps under the kick exactly as the bass does in the mix, with no kick in it.
//
// What the stems add up to. Their sum is the mix, to the engine's own noise, however the piece is cut,
// with one exception. A bus compressor (`comp`, on a bus or on the master) is HELD in a stem render: the bus
// is built twice, once with every event (unheard, so its compressor works exactly as in the mix) and once
// with the stem's events, whose compressor is replaced by the gain the first one computes. A stem is then
// turned down by the mix's own compression, the way a ducked stem is turned down by the mix's own kick.
// The exception is saturation (`sat` on a bus, `delaysat` on a delay line): a waveshaper has no share to hand
// each stem, so a stem that holds only part of a saturated bus is shaped alone, and the sum differs from the
// mix (measured: about -24 dB on a piece whose drum bus runs tape saturation, cut by part). Cut such a piece
// along its buses (`orbits`), or keep the saturated bus inside one stem, and the sum is exact again.
// `residualDb` says how far the sum is from the mix in every render: about -140 dB (float noise), or -116 to
// -125 dB for a piece with a reversed swell under reverb, where two full renders of the same piece are
// themselves -125 dB apart.
//
// The returns. With `returns`, one more render mutes every reverb and delay return (every bus at wet 0); the
// mix minus that render is the returns alone, the reverb and the echoes with nothing dry in them. (A bus
// compressor hears a little less with its return gone, so on a compressed bus the difference also holds
// the small change in its gain.)
//
// Cost. A stem is one more render of the whole piece, and the renders run side by side (`concurrency`): as
// many at once as the machine has cores to give them (`sideBySide`), since each render is its own thread of
// work. How many run at once changes how long the stems take and nothing in them.
import { availableParallelism } from 'node:os'
import type { Browser } from 'playwright'
import { buildElements, partsOf, type PartRole } from '../checks/notes.ts'
import type { Stereo } from '../master/loudness.ts'
import { evaluate, type PatternEvent } from '../pattern/index.ts'
import type { MixInput } from '../voice/engine.ts'
import { launchBrowser } from './launch.ts'
import { excerptOf, finishPiece, provenanceOf, type Provenance, type RenderPieceOptions, type RenderPieceResult } from './piece.ts'
import { renderEvents, type RenderEventsResult } from './render.ts'
import { planStems, type StemBy, type StemPart } from '../live/plan.ts'

const orbitOf = (e: PatternEvent) => { const o = Number(e.value?.orbit ?? 1); return Number.isFinite(o) ? o : 1 }

export { planStems, type StemBy, type StemPart } from '../live/plan.ts'


export interface RenderStemsOptions extends RenderPieceOptions {
  by?: StemBy
  /** a role for a part where the notes checker guesses wrong, by its name: { pad: 'ignore', hook: 'lead' } */
  roles?: Record<string, PartRole>
  /** also give the reverb and delay returns alone (one more render) */
  returns?: boolean
  /** how many renders run at once (default: `sideBySide()`, from the machine's cores) */
  concurrency?: number
  /** called as each render finishes (the full mix, each stem, the returns): how many are done, of how many */
  onRender?: (done: number, total: number) => void
}

export interface Stem {
  name: string
  /** the parts in it (indexes into `parts`) */
  parts: number[]
  /** how many events are heard in it */
  events: number
  /** the stem, before the end of the master chain */
  audio: Stereo
  /** its sample peak, dBFS (-Infinity: silent) */
  peakDb: number
  /** what made it: the piece's provenance with only the sound files heard in this stem, and no master */
  provenance: StemProvenance
}

/** A stem's provenance: the files, licences and credits are those of the sounds heard in the stem. A stem
 *  has no master of its own; `stem.stage` says where it was taken. */
export type StemProvenance = Omit<Provenance, 'master'> & { stem: { name: string; parts: number[]; stage: 'before the end of the master chain' } }

export interface RenderStemsResult {
  /** the full render, finished: what renderPiece gives */
  piece: RenderPieceResult
  /** the full mix where the stems are taken: before the end of the master chain */
  premaster: Stereo
  parts: StemPart[]
  stems: Stem[]
  /** the reverb and delay returns alone (with `returns`) */
  returns?: Stereo
  /** the sum of the stems minus `premaster`, in dB relative to `premaster` (energy over the whole render) */
  residualDb: number
  /** wall-clock milliseconds for every render together */
  ms: number
}


/** How many renders to run at once on a machine with `cores` cores: two cores are left for the browser and
 *  the rest of the machine, never fewer than 4 at once (what a small machine was always given) and never more
 *  than 16 (each render holds the whole piece in memory). */
export const sideBySide = (cores: number = availableParallelism()): number => Math.max(4, Math.min(16, Math.floor(cores) - 2))

/** sample peak of a stereo buffer in dBFS */
export function peakDb(a: Stereo): number {
  let m = 0
  for (const c of a) for (let i = 0; i < c.length; i++) { const x = Math.abs(c[i]); if (x > m) m = x }
  return m > 0 ? 20 * Math.log10(m) : -Infinity
}

/** how far the sum of `stems` is from `mix`: the energy of (sum - mix) over the energy of mix, in dB */
export function stemResidualDb(mix: Stereo, stems: Stereo[]): number {
  let diff = 0, ref = 0
  for (let c = 0; c < 2; c++) {
    const m = mix[c]
    for (let i = 0; i < m.length; i++) {
      let s = 0
      for (const st of stems) s += st[c][i]
      diff += (s - m[i]) ** 2
      ref += m[i] * m[i]
    }
  }
  if (ref === 0) return diff === 0 ? -Infinity : Infinity
  return diff === 0 ? -Infinity : 10 * Math.log10(diff / ref)
}

/** A piece's code -> the finished master, the mix before the end of the master chain, and its stems. */
export async function renderStems(code: string, opts: RenderStemsOptions): Promise<RenderStemsResult> {
  const started = Date.now()
  const t0 = Date.now()
  const piece = evaluate(code)
  const { parts, names, stemOf, events } = planStems(code, opts.seconds, opts.by ?? 'groups', opts.roles)
  const partOf = piece.eventParts(opts.seconds)
  const evaluateMs = Date.now() - t0
  const mix = piece.automation(opts.seconds) as MixInput | undefined
  const seed = opts.seed ?? 1
  const browser: Browser = opts.browser ?? (await launchBrowser())
  const base = { seconds: opts.seconds, sounds: opts.sounds, packs: piece.packs, packsDir: opts.packsDir, soundsDir: opts.soundsDir, sampleRate: opts.sampleRate, seed, browser, cps: piece.cps, ...(piece.bounces().length ? { bounces: piece.bounces() } : {}) }
  // every bus the piece uses, with its returns shut
  const dryMix = (): MixInput => {
    const buses: Record<number, Record<string, any>> = {}
    for (const n of new Set([...events.map(orbitOf), ...Object.keys(mix?.buses ?? {}).map(Number)])) buses[n] = { ...(mix?.buses?.[n] ?? {}), wet: 0 }
    return { buses, master: mix?.master }
  }
  const jobs: (() => Promise<RenderEventsResult>)[] = [
    () => renderEvents(events, { ...base, mix }),
    ...names.map((name) => () => renderEvents(events, { ...base, mix, mute: stemOf.map((s) => s !== name) })),
    ...(opts.returns ? [() => renderEvents(events, { ...base, mix: dryMix() })] : []),
  ]
  try {
    const done = await pool(jobs, Math.max(1, Math.floor(opts.concurrency ?? sideBySide())), opts.onRender)
    const full = done[0]
    // a stretch of the piece: every render but the full one is cut here, the full one by finishPiece
    const ex = opts.excerpt
    if (ex) for (const r of done.slice(1)) r.audio = excerptOf(r.audio, r.sampleRate, ex)
    const held = (k: number) => !ex || events[k].t >= ex.from - 1e-9
    const plays = ex ? Math.max(1, Math.floor(ex.times ?? 1)) : 1
    const premaster: Stereo = ex ? excerptOf(full.audio, full.sampleRate, ex) : [full.audio[0].slice(), full.audio[1].slice()]
    const result = finishPiece(code, full, { events, cps: piece.cps, mix, seed, seconds: opts.seconds, evaluateMs, excerpt: ex, bounces: piece.bounces() })
    const stems: Stem[] = names.map((name, i) => {
      const r = done[1 + i]
      const mine = [...new Set(partOf.filter((_, k) => stemOf[k] === name && held(k)))].sort((a, b) => a - b)
      return {
        name, parts: mine, events: stemOf.filter((s, k) => s === name && held(k)).length * plays, audio: r.audio, peakDb: peakDb(r.audio),
        provenance: { ...provenanceOf(code, r, seed, opts.seconds, ex), stem: { name, parts: mine, stage: 'before the end of the master chain' } },
      }
    })
    let returns: Stereo | undefined
    if (opts.returns) {
      const dry = done[1 + names.length].audio
      returns = [new Float32Array(premaster[0].length), new Float32Array(premaster[0].length)]
      for (let c = 0; c < 2; c++) for (let i = 0; i < returns[c].length; i++) returns[c][i] = premaster[c][i] - dry[c][i]
    }
    return { piece: result, premaster, parts, stems, returns, residualDb: stemResidualDb(premaster, stems.map((s) => s.audio)), ms: Date.now() - started }
  } finally {
    if (!opts.browser) await browser.close()
  }
}

/** runs the jobs, at most `n` at a time, and gives their results in order; `each` hears of every job that ends */
export async function pool<T>(jobs: (() => Promise<T>)[], n: number, each?: (done: number, total: number) => void): Promise<T[]> {
  const out = new Array<T>(jobs.length)
  let next = 0, done = 0
  const worker = async () => { while (next < jobs.length) { const i = next++; out[i] = await jobs[i](); each?.(++done, jobs.length) } }
  await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, worker))
  return out
}
