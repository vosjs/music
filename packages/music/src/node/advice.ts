// What a render can say about a piece beyond what is missing or ignored: something that plays, but probably
// not as it was meant. Each is one row of advice, reported beside a render and by `check`. Nothing here
// changes the audio, stops a render or fails one.

import type { MixInput, SwellHeard } from '../voice/engine.ts'

export interface Advice {
  /** `heard`: measured as the render was made. `setting`: read from the piece's own code, with no render */
  from: 'heard' | 'setting'
  /** what it is about: `swell into 11.21 s`, `mix(1) clipper` */
  item: string
  /** what was found, in a few words: `falls 22.0 dB`, `no clipceil` */
  found: string
  /** what a piece of this kind usually wants there */
  wants: string
  /** why, and what to write */
  why: string
}

/** a swell is said when it rises by less than this from its first quarter to its last (dB) */
export const SWELL_RISE_DB = 3

const one = (x: any): number => (x && typeof x === 'object' && Array.isArray(x.lane) ? Number(x.lane[0]) : Number(x))
const set = (x: unknown) => x !== undefined && x !== null

/** The swells that do not rise. A swell is the first seconds of its note played backwards: on a note that is
 *  still held or still coming up at the end of those seconds, what comes out starts at full level. */
export function swellAdvice(swells: SwellHeard[] | undefined): Advice[] {
  return (swells ?? []).filter((s) => s.riseDb < SWELL_RISE_DB).map((s) => ({
    from: 'heard',
    item: `swell into ${s.at.toFixed(2)} s`,
    found: s.riseDb <= -1 ? `falls ${(-s.riseDb).toFixed(1)} dB` : `rises ${Math.max(0, s.riseDb).toFixed(1)} dB`,
    wants: `rises ${SWELL_RISE_DB} dB or more`,
    why: `a swell is the first ${s.seconds.toFixed(2)} s of its note played backwards, so it rises only where the note dies away inside that time: write a short note with a tail (.clip(0.1) into a reverb), not a held one`,
  }))
}

/** A bus clipper driven by `clipdb` with no ceiling of its own. The ceiling is then 0 dBFS, and a soft clipper
 *  leaves everything under its knee as it is: on a bus that peaks lower than that, `clipdb` clips nothing and
 *  is only gain. (The master is left out: it is where a mix arrives near full scale.) */
export function clipperAdvice(mix: MixInput | undefined): Advice[] {
  const out: Advice[] = []
  for (const [n, P] of Object.entries(mix?.buses ?? {})) {
    if (!P || !set(P.clipper) || !set(P.clipdb) || set(P.clipceil)) continue
    const db = one(P.clipdb)
    if (Number.isFinite(db) && db <= 0) continue
    const knee = String(P.clipper) === 'hard' ? 0 : Math.max(0.1, set(P.clipknee) ? one(P.clipknee) : 6)
    out.push({
      from: 'setting',
      item: `mix(${n}) clipper`,
      found: 'no clipceil',
      wants: "a ceiling near the bus's peaks",
      why: `its ceiling is 0 dBFS and it leaves everything under ${(-knee).toFixed(knee % 1 ? 1 : 0)} dBFS as it is, so on a bus that peaks lower than that, clipdb${Number.isFinite(db) ? ` ${db}` : ''} clips nothing and is only gain: set clipceil where the bus's own peaks are`,
    })
  }
  return out
}

/** every row of advice for a render: the swells it measured, then the settings */
export const adviceOf = (p: { mix?: MixInput; swells?: SwellHeard[] }): Advice[] => [...swellAdvice(p.swells), ...clipperAdvice(p.mix)]

/** one row as a line of text */
export const adviceLine = (a: Advice): string => `${a.item}: ${a.found} (${a.why})`
