// What a piece knows about itself without being heard: its tempo, where its bars and beats fall, how long
// it sounds, the stretch that comes round, where the arrangement changes and how it ends. All of it is read
// from the events, so it is exact where a measurement of the audio would be an estimate.
//
// `pieceFacts` RUNS the piece's code (it is JavaScript). Call it only with code you would run yourself.
import { pieceForm } from '../node/form.ts'
import type { Layout } from '../pattern/index.ts'
import { build, type Built } from './arrangement.ts'
import { pieceEvents } from './arrangement-load.ts'
import { endingOf } from './arrangement-stems.ts'

export interface PieceSection {
  /** the bar the change falls on, from 1 */
  bar: number
  /** seconds from the start of the piece */
  at: number
  /** how many parts play from here (a layered instrument is one part; effects are left out) */
  parts: number
  /** how many came in and went out at this bar line */
  enters: number
  leaves: number
}

export interface PieceFacts {
  /** beats a minute, at `beatsPerBar` beats in a bar. The notation has bars (a bar is one cycle), not beats:
   *  the beat is the reading the caller asks for, four by default. */
  bpm: number
  beatsPerBar: number
  /** bars a second, as the piece set it */
  cps: number
  /** seconds: one bar, one beat. Bar lines are at k x bar from zero; beats at k x beat. */
  bar: number
  beat: number
  /** the length read, seconds */
  seconds: number
  /** the bars that sound: from the first bar a part plays (`firstBar`, from 1) to the bar of the last onset */
  firstBar: number
  bars: number
  /** the stretch that comes round, when the events say one */
  form: { bars: number; seconds: number } | null
  /** every bar line at which a part comes in or goes out, the opening included */
  sections: PieceSection[]
  /** the sections the piece names itself with sections(), where it names any: a name and a length in bars each,
   *  with the blocks and phrases they are read in. `sections` above is read from the events; this is declared. */
  layout?: Layout
  ending: {
    /** hard: the parts stop; ring: held notes are left to sound; fade: the last bars thin out */
    type: 'hard' | 'ring' | 'fade'
    /** seconds: the last onset, and the end of the last note as written (a tail rings after it) */
    lastOnset: number
    lastEnd: number
  }
}

const r5 = (x: number) => Math.round(x * 1e5) / 1e5

/** Per part, the bars it plays in: an onset in the bar, or a note still sounding a quarter of the way into it.
 *  The bar of an onset is the one `build` gave it, which takes an onset on a bar line as that bar's own at any
 *  tempo. A part heard in fewer than two bars, or an effect, is left out. */
function playing(built: Built): boolean[][] {
  const { rows, bar, nb, roles } = built
  const by = new Map<number, boolean[]>()
  for (const r of rows) {
    let a = by.get(r.mp)
    if (!a) by.set(r.mp, (a = new Array<boolean>(nb).fill(false)))
    if (r.bar < nb) a[r.bar] = true
    for (let b = r.bar + 1; b < nb && r.t + r.d > b * bar + bar / 4; b++) a[b] = true
  }
  return [...by.entries()].filter(([mp, a]) => roles.get(mp) !== 'fx' && a.filter(Boolean).length >= 2).map(([, a]) => a)
}

/** The facts of a piece over its first `seconds`. */
export function pieceFacts(code: string, seconds: number, opts: { beatsPerBar?: number } = {}): PieceFacts {
  const beatsPerBar = opts.beatsPerBar ?? 4
  const piece = pieceEvents(code, seconds)
  if (!(piece.cps > 0)) throw new Error('pieceFacts: the piece sets no tempo')
  const bar = 1 / piece.cps
  const built = build(piece)
  const parts = playing(built)
  const count = (b: number) => parts.filter((a) => a[b]).length
  const sounding = Array.from({ length: built.nb }, (_, b) => b).filter((b) => count(b) > 0)
  const first = sounding.length ? sounding[0] : 0
  const end = sounding.length ? sounding[sounding.length - 1] + 1 : 0
  const sections: PieceSection[] = []
  for (let b = first; b < end; b++) {
    const enters = parts.filter((a) => a[b] && (b === first || !a[b - 1])).length
    const leaves = b === first ? 0 : parts.filter((a) => !a[b] && a[b - 1]).length
    if (enters || leaves) sections.push({ bar: b + 1, at: r5(b * bar), parts: count(b), enters, leaves })
  }
  const ending = endingOf(built, seconds)
  const form = pieceForm(code)
  return {
    bpm: r5(piece.cps * 60 * beatsPerBar),
    beatsPerBar,
    cps: piece.cps,
    bar: r5(bar),
    beat: r5(bar / beatsPerBar),
    seconds,
    firstBar: first + 1,
    bars: end - first,
    form: form ? { bars: form.bars, seconds: r5(form.seconds) } : null,
    sections,
    ...(piece.layout && { layout: piece.layout }),
    ending: { type: ending.type, lastOnset: r5(ending.last_onset_s), lastEnd: r5(ending.last_end_s) },
  }
}
