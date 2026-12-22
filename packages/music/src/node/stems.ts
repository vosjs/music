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
// Cost. A stem is one more render of the whole piece, and the renders run side by side (`concurrency`).
import type { Browser } from 'playwright'
import { buildElements, partsOf, type PartRole } from '../checks/notes.ts'
import type { Stereo } from '../master/loudness.ts'
import { evaluate, type PatternEvent } from '../pattern/index.ts'
import type { MixInput } from '../voice/engine.ts'
import { launchBrowser } from './launch.ts'
import { excerptOf, finishPiece, provenanceOf, type Provenance, type RenderPieceOptions, type RenderPieceResult } from './piece.ts'
import { renderEvents, type RenderEventsResult } from './render.ts'

/** one part of the piece (a `$:` statement), as the stems see it */
export interface StemPart {
  /** its place in piece.parts */
  index: number
  /** the line of its `$:` */
  line: number
  /** the name of a `// part: name` comment, or else the name its expression is built on, or else its sound */
  name: string
  /** what the notes checker takes the part for */
  role: PartRole
  /** the sound most of its events play */
  sound: string
  /** the orbits (buses) its events go to */
  orbits: number[]
  /** how many events it has in the render */
  events: number
}

/** How parts are grouped into stems: `groups` (drums, bass, other: every part by its role), `parts` (one
 *  stem per `$:` statement), `orbits` (one per bus, which is the cut that adds up exactly whatever the buses
 *  do), or a function that names the stem of a part (no name: the part is in no stem). */
export type StemBy = 'groups' | 'parts' | 'orbits' | ((part: StemPart) => string | null | undefined)

export interface RenderStemsOptions extends RenderPieceOptions {
  by?: StemBy
  /** a role for a part where the notes checker guesses wrong, by its name: { pad: 'ignore', hook: 'lead' } */
  roles?: Record<string, PartRole>
  /** also give the reverb and delay returns alone (one more render) */
  returns?: boolean
  /** how many renders run at once (default 4) */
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

const slug = (s: string) => s.replace(/[^A-Za-z0-9._+-]+/g, '-').replace(/^-+|-+$/g, '') || 'part'
const orbitOf = (e: PatternEvent) => { const o = Number(e.value?.orbit ?? 1); return Number.isFinite(o) ? o : 1 }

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

/** The parts of a piece and, for a grouping, the stem each event belongs to (null: none). Pure: no render. */
export function planStems(code: string, seconds: number, by: StemBy = 'groups', roles: Record<string, PartRole> = {}): { parts: StemPart[]; names: string[]; stemOf: (string | null)[]; events: PatternEvent[] } {
  const piece = evaluate(code)
  const events = piece.events(seconds)
  const partOf = piece.eventParts(seconds)
  const written = partsOf(code, seconds)
  const role = new Map<number, PartRole>()
  for (const el of buildElements(written, roles)) for (const i of el.parts) role.set(i, el.role)
  const parts: StemPart[] = piece.partInfo.map((info, index) => {
    const mine = events.filter((_, k) => partOf[k] === index)
    const count = new Map<string, number>()
    for (const e of mine) { const s = String(e.value?.s ?? 'synth'); count.set(s, (count.get(s) ?? 0) + 1) }
    const sound = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'silent'
    const name = info.label ?? written[index]?.ident ?? sound
    // a role the caller names for the part wins over the checker's reading, whatever the part plays
    const named = roles[name] ?? roles[sound]
    return { index, line: info.line, name, role: named ?? role.get(index) ?? 'other', sound, orbits: [...new Set(mine.map(orbitOf))].sort((a, b) => a - b), events: mine.length }
  })
  const width = String(parts.length).length
  const nameOf = (p: StemPart): string | null => {
    if (by === 'groups') return p.role === 'drums' || p.role === 'bass' ? p.role : 'other'
    if (by === 'parts') return `${String(p.index + 1).padStart(width, '0')}-${slug(p.name)}`
    if (typeof by === 'function') { const n = by(p); return n === null || n === undefined || n === '' ? null : slug(String(n)) }
    return null
  }
  const stemOf = events.map((e, k) => (by === 'orbits' ? `orbit-${orbitOf(e)}` : nameOf(parts[partOf[k]])))
  const names: string[] = []
  const order = by === 'groups' ? ['drums', 'bass', 'other'] : []
  for (const n of [...order.filter((o) => stemOf.includes(o)), ...stemOf]) if (n !== null && !names.includes(n)) names.push(n)
  if (by === 'orbits') names.sort((a, b) => Number(a.slice(6)) - Number(b.slice(6)))
  if (by === 'parts') names.sort()
  return { parts, names, stemOf, events }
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
    const done = await pool(jobs, Math.max(1, opts.concurrency ?? 4), opts.onRender)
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
