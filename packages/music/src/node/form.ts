// How long a piece is, read from its own events: the number of bars after which it starts again.
//
// A piece is a set of patterns and a pattern has no end, so "the length" is the form: the stretch that
// comes round. Each part is read alone over a long window and its own repeat is found exactly (the smallest
// number of bars after which every bar of the part is the bar it was). Then:
//
//   1. when every part repeats and their common repeat is a short loop (LOOP_BARS or under), that is the form;
//   2. else the repeat the most parts share, when more than half of the parts fit inside it. A part written
//      against the form on purpose (a three-bar cell under a 24-bar form, a mask a bar longer than the form)
//      repeats later than the piece does, and is outvoted;
//   3. else the common repeat of every part, when there is one inside the window;
//   4. else nothing: the piece does not say (a part drawn at random never repeats), and the caller chooses.
//
// It is a reading, not a fact the notation states. It is exact for pieces built bar by bar on one form, and
// it answers null before it guesses.
//
// `pieceForm` RUNS the piece's code (it is JavaScript). Call it only with code you would run yourself.
import { evaluate, queryEvents } from '../pattern/index.ts'

export interface PieceForm {
  /** the form, in bars (a bar is a cycle) */
  bars: number
  /** its length in seconds at the piece's tempo */
  seconds: number
  /** cycles per second, as the piece set it */
  cps: number
  /** the repeat of each part that plays, in bars, in the order of `piece.parts` (null: none found in the window) */
  periods: (number | null)[]
}

export interface PieceFormOptions {
  /** the longest form looked for, in bars (default 96); each part is read over twice this */
  maxBars?: number
}

/** a common repeat this short is a loop, and the loop is the form */
const LOOP_BARS = 32
/** ticks per bar the signature of a bar is rounded to */
const GRID = 1920

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
const lcm = (a: number, b: number) => (a / gcd(a, b)) * b

/** The repeat of one part, from the signature of each of its bars: the smallest lag at which every bar equals
 *  the bar that lag before it. Null when no lag up to `max` does. */
export function repeatOf(bars: string[], max: number): number | null {
  for (let n = 1; n <= max; n++) {
    let same = true
    for (let i = 0; i + n < bars.length && same; i++) if (bars[i] !== bars[i + n]) same = false
    if (same) return n
  }
  return null
}

/** The form from the repeats of the parts (see the top of the file). Pure. */
export function formFromRepeats(periods: (number | null)[], maxBars: number): number | null {
  if (!periods.length) return null
  const known = periods.filter((p): p is number => p !== null)
  const every = known.length === periods.length ? known.reduce(lcm, 1) : null
  if (every !== null && every <= LOOP_BARS) return every
  const count = new Map<number, number>()
  for (const p of known) count.set(p, (count.get(p) ?? 0) + 1)
  const ranked = [...count.entries()].sort((a, b) => b[1] - a[1])
  if (ranked.length && (ranked.length === 1 || ranked[0][1] > ranked[1][1])) {
    const most = ranked[0][0]
    if (known.filter((p) => most % p === 0).length * 2 > periods.length) return most
  }
  return every !== null && every <= maxBars ? every : null
}

/** The form of a piece, or null when its events do not say. */
export function pieceForm(code: string, opts: PieceFormOptions = {}): PieceForm | null {
  const maxBars = Math.max(1, Math.floor(opts.maxBars ?? 96))
  const piece = evaluate(code)
  if (!(piece.cps > 0)) return null
  const bar = 1 / piece.cps
  const window = maxBars * 2
  const periods: (number | null)[] = []
  for (const part of piece.parts) {
    const events = queryEvents([part], piece.cps, window * bar)
    if (!events.length) continue
    const bars: string[][] = Array.from({ length: window }, () => [])
    for (const e of events) {
      const at = e.t / bar
      const b = Math.floor(at + 1e-9)
      if (b >= window) continue
      const v = e.value && typeof e.value === 'object' ? e.value : {}
      bars[b].push([Math.round((at - b) * GRID), Math.round((e.dur / bar) * GRID), v.s ?? '', v.note ?? v.freq ?? '', v.n ?? '', v.velocity ?? '', v.gain ?? ''].join(':'))
    }
    periods.push(repeatOf(bars.map((b) => b.sort().join('|')), maxBars))
  }
  const bars = formFromRepeats(periods, maxBars)
  return bars === null ? null : { bars, seconds: bars * bar, cps: piece.cps, periods }
}
