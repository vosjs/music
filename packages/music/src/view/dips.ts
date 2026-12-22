// Which rows are turned down in time with others, and by what: a duck (`duckorbit`) is written on the note that
// triggers it, which is often a silent copy of the drums, while what a person hears is the bass giving way to the kick.
// So it is told on the row that dips, and in the names of rows that sound.
import type { MapEvent } from './map.ts'
import type { Row } from './types.ts'

const num = (x: unknown, or: number): number => { const n = Number(x); return x === undefined || x === null || x === '' || !Number.isFinite(n) ? or : n }
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : typeof x === 'string' ? x.split(':') : [x])
/** hits this close are the same hit, seconds (a trigger is often set a few milliseconds early) */
const SAME = 0.025

/** how far a duck turns down its i-th target, dB */
function depthOf(v: Record<string, unknown>, i: number): number {
  const at = (x: unknown) => { const l = list(x); return l[i] ?? l[0] }
  if (v.duckdb !== undefined) return Math.abs(num(at(v.duckdb), 0))
  const depth = Math.min(1, Math.max(0, num(at(v.duckdepth), 1)))
  return Math.min(40, -20 * Math.log10(Math.max(0.01, 1 - Math.sqrt(depth))))
}

/** the rows' dips, by row: null where a row is not turned down by anything */
export function dipsOf(rows: Pick<Row, 'id' | 'role'>[], events: MapEvent[], rowOf: (number | null)[]): ({ with: string[]; db: number } | null)[] {
  const orbits: Map<number, number>[] = rows.map(() => new Map())
  const starts: number[][] = rows.map(() => [])
  const sounds = rows.map(() => false)
  // the bus turned down -> the rows that trigger it, with their hits and the deepest dip asked for
  const triggers = new Map<number, { rows: Map<number, number[]>; db: number }>()
  events.forEach((e, k) => {
    const r = rowOf[k]
    if (r === null || r === undefined) return
    const v = e.value ?? {}
    if (num(v.gain, 1) * num(v.velocity, 1) > 0) sounds[r] = true
    starts[r].push(e.t)
    const orbit = num(v.orbit, 1)
    orbits[r].set(orbit, (orbits[r].get(orbit) ?? 0) + 1)
    if (v.duckorbit === undefined) return
    list(v.duckorbit).forEach((o, i) => {
      const bus = num(o, NaN)
      if (!Number.isFinite(bus)) return
      const t = triggers.get(bus) ?? { rows: new Map<number, number[]>(), db: 0 }
      t.rows.set(r, [...(t.rows.get(r) ?? []), e.t]); t.db = Math.max(t.db, depthOf(v, i))
      triggers.set(bus, t)
    })
  })
  /** the rows that sound with a silent trigger: nearly all their hits are its hits, and they are a fair part of them */
  const heard = (hits: number[]): number[] => {
    const at = [...hits].sort((a, b) => a - b)
    const has = (t: number) => { let lo = 0, hi = at.length; while (lo < hi) { const m = (lo + hi) >> 1; if (at[m] < t - SAME) lo = m + 1; else hi = m } return lo < at.length && at[lo] <= t + SAME }
    return rows.flatMap((row, r) => {
      if (!sounds[r] || row.role !== 'drums' || !starts[r].length) return []
      const same = starts[r].filter(has).length
      return same >= 0.8 * starts[r].length && same >= 0.15 * at.length ? [r] : []
    })
  }
  const named = new Map<number, number[]>()
  for (const [bus, t] of triggers) named.set(bus, [...new Set([...t.rows].flatMap(([r, hits]) => (sounds[r] ? [r] : heard(hits))))].sort((a, b) => a - b))
  return rows.map((_, r) => {
    if (!sounds[r]) return null
    let by: number[] = [], db = 0
    for (const [orbit, count] of orbits[r]) {
      const t = triggers.get(orbit)
      if (!t || count * 2 < starts[r].length) continue
      by = [...by, ...named.get(orbit)!]; db = Math.max(db, t.db)
    }
    return db >= 0.5 ? { with: [...new Set(by)].filter((x) => x !== r).map((x) => rows[x].id), db: Math.round(db * 10) / 10 } : null
  })
}
