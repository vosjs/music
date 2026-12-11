// A tempo that puts the moments of a clock on bar lines.
//
// Music written for a film has moments it must meet: a cut, the instant the product appears. A piece keeps
// one tempo and starts at zero, so the tempo decides where every bar line falls. `fitTempo` reads the moments
// (cues, in seconds) and answers the tempos inside a range at which they fall on bar lines, best first.
//
// Each cue offers the tempos at which it is itself a bar line (a whole number of bars before it). Every one of
// those is then read against all the cues: a cue on the line after 8, 16, 24 bars is worth most (an arrangement
// turns there), then 4, then 2, then any bar line, then a beat. The main cue counts as much as all the others
// together, and never less than three of them, and a tempo that puts it on a bar line comes before any that
// leaves it on a beat: the biggest entry of a piece starts on a downbeat, however well the small cuts would sit
// at another tempo. Between two tempos that fit alike, the one nearer the tempo asked for wins.
//
// Pure: numbers in, numbers out. It knows nothing of film or of the notation.

export interface TempoCue {
  /** seconds from the start of the piece */
  at: number
  name?: string
  /** the moment that matters most; at most one */
  main?: boolean
}

export interface TempoFitOptions {
  cues: TempoCue[]
  /** the range to look in, beats a minute: [lowest, highest] */
  bpm: [number, number]
  /** beats in a bar (default 4) */
  beatsPerBar?: number
  /** how far a cue may sit from a line and still be on it, seconds (default 0.04, a frame at 25 a second) */
  tolerance?: number
  /** the tempo to lean towards (default: the middle of the range) */
  prefer?: number
  /** how many fits to answer (default 5) */
  top?: number
}

/** where a cue fell: on a bar line after a multiple of 8, 4 or 2 bars, on any bar line, on a beat, or on neither */
export type CueOn = 'seam8' | 'seam4' | 'seam2' | 'bar' | 'beat' | 'off'

export interface CueFit {
  name: string
  at: number
  main: boolean
  on: CueOn
  /** whole bars before the line the cue is read against: the cue is in (or opens) bar `bars + 1` */
  bars: number
  /** the beat of that bar the cue is read against, from 1 (1: the bar line itself) */
  beat: number
  /** seconds from that line to the cue; negative when the cue comes first */
  off: number
}

export interface TempoFit {
  /** beats a minute, to two decimals: the offsets below are true for exactly this number */
  bpm: number
  /** bars a minute, the number a piece gives `setcpm` */
  cpm: number
  /** seconds: one bar, one beat */
  bar: number
  beat: number
  /** 0 to 1 */
  score: number
  cues: CueFit[]
}

const CREDIT: Record<CueOn, number> = { seam8: 1, seam4: 0.9, seam2: 0.8, bar: 0.7, beat: 0.35, off: 0 }
/** the least the main cue counts for, in cues; it counts for all the others together when they are more */
const MAIN_WEIGHT = 3
/** the share of the score that is how near the tempo is to the one asked for */
const TEMPO_SHARE = 0.1

const r2 = (x: number) => Math.round(x * 100) / 100
const r4 = (x: number) => Math.round(x * 1e4) / 1e4

/** One cue at one tempo. */
export function cueAt(cue: TempoCue, bar: number, beatsPerBar: number, tolerance: number): CueFit {
  const beat = bar / beatsPerBar
  const base = { name: cue.name ?? `${cue.at}s`, at: cue.at, main: cue.main === true }
  const n = Math.round(cue.at / bar)
  const offBar = cue.at - n * bar
  if (Math.abs(offBar) <= tolerance) {
    const on: CueOn = n > 0 && n % 8 === 0 ? 'seam8' : n > 0 && n % 4 === 0 ? 'seam4' : n > 0 && n % 2 === 0 ? 'seam2' : 'bar'
    return { ...base, on, bars: n, beat: 1, off: r4(offBar) }
  }
  const m = Math.round(cue.at / beat)
  const offBeat = cue.at - m * beat
  return { ...base, on: Math.abs(offBeat) <= tolerance ? 'beat' : 'off', bars: Math.floor(m / beatsPerBar), beat: (m % beatsPerBar) + 1, off: r4(offBeat) }
}

/** How well a set of cues sits at one tempo, 0 to 1: what each landed on, less a little for landing wide of it. */
function fitOf(cues: CueFit[], tolerance: number): number {
  let got = 0, all = 0
  const main = Math.max(MAIN_WEIGHT, cues.length - 1)
  for (const c of cues) {
    const w = c.main ? main : 1
    all += w
    got += w * CREDIT[c.on] * (c.on === 'off' ? 0 : 1 - 0.5 * (Math.abs(c.off) / tolerance))
  }
  return all ? got / all : 0
}

/**
 * The tempos inside `bpm` at which the cues fall on bar lines, best first. With no cue it answers the tempo
 * asked for. It always answers at least one tempo: when no cue can be a bar line inside the range, the best
 * of the range's own tempos is read as it is, and its cues say `off`.
 */
export function fitTempo(opts: TempoFitOptions): TempoFit[] {
  const [lo, hi] = opts.bpm
  if (!(lo > 0) || !(hi >= lo)) throw new Error(`fitTempo: bpm expects [lowest, highest] above zero, got [${lo}, ${hi}]`)
  const bpb = opts.beatsPerBar ?? 4
  if (!Number.isInteger(bpb) || bpb < 1) throw new Error(`fitTempo: beatsPerBar expects a whole number of beats, got ${bpb}`)
  const tolerance = opts.tolerance ?? 0.04
  const prefer = Math.min(hi, Math.max(lo, opts.prefer ?? (lo + hi) / 2))
  const top = Math.max(1, Math.floor(opts.top ?? 5))
  const cues = opts.cues.filter((c) => Number.isFinite(c.at) && c.at >= 0)
  if (cues.filter((c) => c.main).length > 1) throw new Error('fitTempo: one cue at most is the main one')

  const tried = new Set<number>()
  const add = (bpm: number) => { const b = r2(bpm); if (b >= lo - 1e-9 && b <= hi + 1e-9) tried.add(b) }
  for (const c of cues) {
    if (!(c.at > tolerance)) continue
    // a whole number of bars before the cue. A main cue too early, or in a range too narrow, for any bar
    // line gets a whole number of beats instead.
    for (const beats of c.main ? [bpb, 1] : [bpb]) {
      const before = tried.size
      const from = Math.max(1, Math.ceil((c.at * lo) / (60 * beats) - 1e-9)), to = Math.floor((c.at * hi) / (60 * beats) + 1e-9)
      for (let n = from; n <= to; n++) add((n * beats * 60) / c.at)
      if (tried.size > before) break
    }
  }
  if (!tried.size) add(prefer)
  if (!tried.size) tried.add(r2(prefer))

  const span = Math.max(prefer - lo, hi - prefer) || 1
  const fits: TempoFit[] = [...tried].map((bpm) => {
    const bar = (60 * bpb) / bpm
    const read = cues.map((c) => cueAt(c, bar, bpb, tolerance))
    const near = 1 - Math.min(1, Math.abs(bpm - prefer) / span)
    const score = cues.length ? (1 - TEMPO_SHARE) * fitOf(read, tolerance) + TEMPO_SHARE * near : near
    return { bpm, cpm: r4(bpm / bpb), bar: r4(bar), beat: r4(bar / bpb), score: r4(score), cues: read }
  })
  // the main cue on a bar line first, whatever the rest scores
  const held = (f: TempoFit) => (f.cues.some((c) => c.main && c.beat === 1 && c.on !== 'off' && c.on !== 'beat') ? 1 : 0)
  fits.sort((a, b) => held(b) - held(a) || b.score - a.score || Math.abs(a.bpm - prefer) - Math.abs(b.bpm - prefer) || a.bpm - b.bpm)
  return fits.slice(0, top)
}

const ON_WORDS: Record<CueOn, string> = {
  seam8: 'a bar line, after a whole number of 8-bar blocks',
  seam4: 'a bar line, after a whole number of 4-bar blocks',
  seam2: 'a bar line, after an even number of bars',
  bar: 'a bar line',
  beat: 'a beat',
  off: 'no line',
}

const ms = (s: number) => { const n = Math.round(s * 1000); return `${n < 0 ? '-' : '+'}${Math.abs(n)} ms` }

/** One cue of a fit as a sentence: where it fell and by how much. */
export function cueWords(c: CueFit): string {
  const where = c.on === 'off' ? `nearest beat: bar ${c.bars + 1}, beat ${c.beat}` : c.beat === 1 ? `the downbeat of bar ${c.bars + 1}` : `bar ${c.bars + 1}, beat ${c.beat}`
  return `${c.name}${c.main ? ' (main)' : ''} at ${c.at.toFixed(2)} s: ${ON_WORDS[c.on]} (${where}, ${ms(c.off)})`
}

/** A fit as lines a person reads. */
export function formatTempoFit(f: TempoFit): string {
  return [`${f.bpm} bpm (setcpm(${f.bpm} / ${Math.round(f.bar / f.beat)}); a bar is ${f.bar.toFixed(3)} s), fit ${f.score.toFixed(2)}`, ...f.cues.map((c) => `  ${cueWords(c)}`)].join('\n')
}
