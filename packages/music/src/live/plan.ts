// What a piece is made of before any sound: its parts, and for a grouping the stem each event belongs to. Pure
// (it reads the code and its events, and renders nothing), so a page plans a piece as the command line does.
//
// It RUNS the piece's code (a piece is JavaScript). Call it only where you would run that code.
import * as acorn from 'acorn'
import { buildElements, partsOf, type PartRole } from '../checks/notes.ts'
import type { Stereo } from '../master/loudness.ts'
import { pieceForm } from '../node/form.ts'
import { evaluate, recasting, type PatternEvent, type Recast } from '../pattern/index.ts'
import type { MixInput } from '../voice/engine.ts'
import { noteToMidi } from '../voice/params.ts'
import type { BounceRequest } from '../voice/resolve.ts'
import { dipsOf } from '../view/dips.ts'
import { buildView, type MapPart } from '../view/map.ts'
import type { Statement, View } from '../view/types.ts'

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
  /** the seat the part is cast in and the members it plays, where the piece declares one with cast() */
  seat?: { name: string; members: string[] }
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

const slug = (s: string) => s.replace(/[^A-Za-z0-9._+-]+/g, '-').replace(/^-+|-+$/g, '') || 'part'
const orbitOf = (e: PatternEvent) => { const o = Number(e.value?.orbit ?? 1); return Number.isFinite(o) ? o : 1 }

/** The parts of a piece and, for a grouping, the stem each event belongs to (null: none). Pure: no render. */
export function planStems(code: string, seconds: number, by: StemBy = 'groups', roles: Record<string, PartRole> = {}): { parts: StemPart[]; names: string[]; stemOf: (string | null)[]; events: PatternEvent[]; partOf: number[] } {
  const piece = evaluate(code)
  // one reading for the events and the part of each: a long piece takes seconds to read
  const { events, parts: partOf } = piece.eventsByPart(seconds)
  const read: PatternEvent[][] = piece.parts.map(() => [])
  events.forEach((e, k) => read[partOf[k]]?.push(e))
  const written = partsOf(code, seconds, read)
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
    return { index, line: info.line, name, role: named ?? role.get(index) ?? 'other', sound, orbits: [...new Set(mine.map(orbitOf))].sort((a, b) => a - b), events: mine.length, ...(written[index]?.seat && { seat: written[index].seat }) }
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
  return { parts, names, stemOf, events, partOf }
}

// ---- a piece as a page opens it: its length, its rows and lanes, and the row each event plays in

/** A piece that cannot be opened, said as a sentence a person can act on. */
export class PieceError extends Error {}

/** the longest form a piece is opened at without being asked, seconds */
export const LIVE_FORM_MAX = 600
/** the length a piece is opened at when it states no form and none is asked for, seconds (cut to whole bars) */
export const LIVE_DEFAULT_SECONDS = 96

export interface LivePlan {
  /** the length the piece is built at, and where it comes from: asked for, the piece's own form, or the default */
  seconds: number
  length: 'asked' | 'form' | 'default'
  cps: number
  /** the rows (statements that share a `// part:` label are one row) and a lane of notes or hits a row */
  view: View
  events: { t: number; dur: number; value: Record<string, any> }[]
  /** for each event, the index of its row in `view.rows` */
  rowOf: (number | null)[]
  mix: MixInput | undefined
  bounces: BounceRequest[]
  /** sound packs the piece asks for from outside the set, as it names them */
  packs: string[]
}

/** The `$:` statements of a piece in the order they are written: the line each starts and ends on. */
export function statementsOf(code: string): { line: number; to: number }[] {
  let ast: acorn.Program
  try {
    ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, locations: true })
  } catch (e) {
    const at = (e as { loc?: { line: number; column: number } }).loc
    const what = String((e as Error).message).replace(/\s*\(\d+:\d+\)$/, '')
    throw new PieceError(at ? `The piece does not parse. Line ${at.line}, column ${at.column + 1}: ${what}.` : `The piece does not parse: ${what}.`)
  }
  const out: { line: number; to: number }[] = []
  const visit = (node: unknown) => {
    if (!node || typeof node !== 'object') return
    const n = node as { type?: string; label?: { name: string }; loc?: acorn.SourceLocation; [k: string]: unknown }
    if (typeof n.type !== 'string') return
    if (n.type === 'LabeledStatement' && n.label?.name === '$' && n.loc) out.push({ line: n.loc.start.line, to: n.loc.end.line })
    for (const k of Object.keys(n)) {
      if (k === 'loc') continue
      const v = n[k]
      if (Array.isArray(v)) v.forEach(visit)
      else if (v && typeof v === 'object') visit(v)
    }
  }
  visit(ast)
  return out
}

/** the first line shown as a statement: the `// part:` comment above it when it has one, else its own */
function labelLine(lines: string[], line: number): number {
  for (let l = line - 1; l >= 1; l--) {
    if (!/^\s*\/\//.test(lines[l - 1])) break
    if (/\/\/\s*part:\s*\S/.test(lines[l - 1])) return l
  }
  return line
}

/** the MIDI pitch of an event's value, or undefined when it has none (a drum hit) */
export const pitchOf = (v: Record<string, unknown>): number | undefined => {
  if (typeof v.note === 'number') return Number.isFinite(v.note) ? v.note : undefined
  if (typeof v.note === 'string') { const m = noteToMidi(v.note); return Number.isFinite(m) ? m : undefined }
  if (typeof v.freq === 'number' && v.freq > 0) return 69 + 12 * Math.log2(v.freq / 440)
  return undefined
}

const short = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 240)

/** A piece's code -> what a page needs to open it: its length, rows, lanes and events. No sound is made.
 *  `recast` gives single bars of the piece's seats to other members than its cast() plans name (see Recast): the
 *  plan is the one the piece would have with those bars written into it, its rows the same rows, and the code
 *  is not changed. A player takes it over with swap(). */
export function planLive(code: string, opts: { seconds?: number | null; defaultSeconds?: number; recast?: Recast[] } = {}): LivePlan {
  if (!opts.recast?.length) return planAsWritten(code, opts)
  try { return recasting(opts.recast, () => planAsWritten(code, opts)) } catch (e) {
    if (e instanceof PieceError) throw e
    throw new PieceError(short(String((e as Error).message)))
  }
}

function planAsWritten(code: string, opts: { seconds?: number | null; defaultSeconds?: number }): LivePlan {
  const written = statementsOf(code)
  let piece: ReturnType<typeof evaluate>
  try { piece = evaluate(code) } catch (e) { throw new PieceError(`The piece stopped while it was read: ${short(String((e as Error).message))}`) }
  if (!piece.parts.length) throw new PieceError('The piece has no parts. A part is a statement that starts with $: and plays a pattern.')
  if (!(piece.cps > 0)) throw new PieceError('The piece sets a tempo of zero, so it has no bars to play.')

  // the length: what was asked for, else the piece's own form, else the default cut to whole bars
  const bar = 1 / piece.cps
  const asked = opts.seconds
  let seconds: number, length: LivePlan['length']
  if (typeof asked === 'number' && asked > 0) { seconds = asked; length = 'asked' }
  else {
    const form = pieceForm(code)
    if (form && form.seconds <= LIVE_FORM_MAX) { seconds = form.seconds; length = 'form' }
    else { seconds = Math.max(1, Math.floor((opts.defaultSeconds ?? LIVE_DEFAULT_SECONDS) / bar + 1e-9)) * bar; length = 'default' }
  }

  let plan: ReturnType<typeof planStems>
  try { plan = planStems(code, seconds, 'parts') } catch (e) { throw new PieceError(`The piece stopped while its parts were read: ${short(String((e as Error).message))}`) }
  const lines = code.split('\n')
  const byLine = new Map(written.map((w) => [w.line, w]))
  const parts: MapPart[] = plan.parts.map((p) => {
    const info = piece.partInfo[p.index]
    const statement: Statement = { part: p.index, from: labelLine(lines, p.line), line: p.line, to: byLine.get(p.line)?.to ?? p.line }
    return { label: info?.label, name: p.name, role: p.role, ...(p.seat && { seat: p.seat }), statement }
  })
  const { partOf } = plan
  const view = buildView({ events: plan.events, partOf, parts, cps: piece.cps, seconds, pitchOf, layout: piece.layout })
  const rowOfPart = new Map<number, number>()
  view.rows.forEach((row, r) => row.statements.forEach((s) => rowOfPart.set(s.part, r)))
  const rowOf = partOf.map((p) => rowOfPart.get(p) ?? null)
  dipsOf(view.rows, plan.events, rowOf).forEach((d, r) => { if (d) view.rows[r].dips = d })
  return {
    seconds, length, cps: piece.cps, view,
    events: plan.events as LivePlan['events'],
    rowOf,
    mix: piece.automation(seconds) as MixInput | undefined,
    bounces: piece.bounces() as BounceRequest[],
    packs: piece.packs.map((p) => ('from' in p ? String(p.from) : String(p.base ?? 'a map in the piece'))),
  }
}

/** a stretch of a live build: `frames` frames from frame `start`; `mix` is the whole piece over it (null:
 *  silent), and `rows` the rows that sounded in it, each alone */
export interface LiveChunk { start: number; frames: number; mix: Stereo | null; rows: { row: number; channels: Stereo }[] }
