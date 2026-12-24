// A piece's sounding events as plain data: every note and hit with its time, its length, the layer that
// plays it, its pitch and its level. It is what a picture of the piece is drawn from (a piano roll, a
// visualiser that follows the playhead), and it comes from the events, so it is exact.
//
// `soundingEvents` RUNS the piece's code (it is JavaScript). Call it only with code you would run yourself.
import { heardSpans } from '../pattern/swell.ts'
import { applyGroove } from '../voice/funk.ts'
import { build, ROLE_ORDER } from './arrangement.ts'
import { pieceEvents, type ArrRole } from './arrangement-load.ts'

export interface SoundingLayer {
  /** what the layer does in the arrangement */
  role: ArrRole
  /** the sounds it plays, as the piece names them, most used first */
  sounds: string[]
  /** true for a layer that plays pitches (a bass, chords, a pad, an arpeggio, a lead); false for drums
   *  and effects, whose events carry no pitch here (a number on a drum picks a sample, not a note) */
  pitched: boolean
}

/** One event: [start in seconds, length in seconds, index into `layers`, MIDI pitch or null, level].
 *  The start and the length are when the event is heard: a reverse swell (`swell`) is the seconds that end
 *  where its note is written. The level is the event's gain times its velocity after groove scaling: it
 *  compares events within a piece and is not a loudness. */
export type SoundingEvent = [number, number, number, number | null, number]

export interface SoundingEvents {
  version: 1
  /** the length read, seconds */
  seconds: number
  /** seconds in a bar; bar lines are at k x bar from zero */
  bar: number
  /** the layers, drums first and the lead last; a part doubled by another is one layer */
  layers: SoundingLayer[]
  /** every event that starts inside `seconds`, in order of start */
  events: SoundingEvent[]
}

const PITCHED = new Set<ArrRole>(['bass', 'chords', 'pad', 'arp', 'lead'])
const r3 = (x: number) => Math.round(x * 1e3) / 1e3
const r5 = (x: number) => Math.round(x * 1e5) / 1e5

/** The sounding events of a piece over its first `seconds`. */
export function soundingEvents(code: string, seconds: number, seed = 1): SoundingEvents {
  const piece = pieceEvents(code, seconds)
  if (!(piece.cps > 0)) throw new Error('soundingEvents: the piece sets no tempo')
  // Match the voice scheduler before grouping layered parts. Keep the score grid intact.
  for (const part of piece.parts) part.events = applyGroove(part.events, piece.cps, seed)
  // an event stands where it is heard: a reverse swell ends where its note is written, and its group is read
  // across the parts, as the engine reads it
  const all = piece.parts.flatMap((part) => part.events)
  const heard = heardSpans(all, piece.cps)
  all.forEach((e, k) => { e.t = heard[k].t; e.dur = heard[k].dur })
  for (const part of piece.parts) part.events = part.events.filter(e => e.t >= 0 && e.t < seconds)
  const { rows, roles } = build(piece)
  const order = (mp: number) => {
    const i = ROLE_ORDER.indexOf(roles.get(mp)!)
    return i >= 0 ? i : ROLE_ORDER.length
  }
  const kept = rows.filter((r) => r.t < seconds)
  const ids = [...new Set(kept.map((r) => r.mp))].sort((a, b) => order(a) - order(b) || a - b)
  const index = new Map(ids.map((mp, i) => [mp, i]))
  const layers: SoundingLayer[] = ids.map((mp) => {
    const mine = kept.filter((r) => r.mp === mp)
    const uses = new Map<string, number>()
    for (const r of mine) if (r.s) uses.set(r.s, (uses.get(r.s) ?? 0) + 1)
    return {
      role: roles.get(mp)!,
      sounds: [...uses.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([s]) => s),
      pitched: PITCHED.has(roles.get(mp)!),
    }
  })
  const events: SoundingEvent[] = kept
    .map((r): SoundingEvent => {
      const i = index.get(r.mp)!
      return [r5(r.t), r5(r.d), i, layers[i].pitched && Number.isFinite(r.pitch) ? r3(r.pitch) : null, r3(r.g * r.vel)]
    })
    .sort((a, b) => a[0] - b[0] || a[2] - b[2] || (a[3] ?? -1) - (b[3] ?? -1))
  return { version: 1, seconds, bar: r5(1 / piece.cps), layers, events }
}
