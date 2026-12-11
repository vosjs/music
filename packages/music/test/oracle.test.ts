// The notation against expected events (test/oracle/README.md): for each fixture, the events we produce over
// 40 s must pair off one to one with the expected ones, same t and dur within 1e-6 s and the same value
// fields (numbers within 1e-9 relative).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { expect, test } from 'vitest'
import { evaluate, setRandomShift, type PatternEvent } from '../src/pattern/index.ts'

const DIR = join(import.meta.dirname, 'oracle')
const SECONDS = 40

function sameValue(a: any, b: any): boolean {
  if (typeof a === 'number' && typeof b === 'number') return a === b || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => sameValue(x, b[i]))
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a).filter((k) => a[k] !== undefined)
    const kb = Object.keys(b).filter((k) => b[k] !== undefined)
    return ka.length === kb.length && ka.every((k) => k in b && sameValue(a[k], b[k]))
  }
  return a === b
}
const sameEvent = (a: PatternEvent, b: PatternEvent) => Math.abs(a.t - b.t) <= 1e-6 && Math.abs(a.dur - b.dur) <= 1e-6 && sameValue(a.value, b.value)

/** greedy one-to-one matching: for each event of `a`, the index of its partner in `b`, or -1 */
function match(a: PatternEvent[], b: PatternEvent[]): number[] {
  const byT = new Map<number, number[]>()
  const key = (t: number) => Math.round(t * 1e4)
  b.forEach((e, i) => { const k = key(e.t); if (!byT.has(k)) byT.set(k, []); byT.get(k)!.push(i) })
  const used = new Uint8Array(b.length)
  return a.map((e) => {
    const k = key(e.t)
    for (const kk of [k, k - 1, k + 1]) for (const i of byT.get(kk) ?? []) if (!used[i] && sameEvent(e, b[i])) { used[i] = 1; return i }
    return -1
  })
}
const fmt = (e: PatternEvent) => `${e.t.toFixed(4)} ${e.dur.toFixed(4)} ${JSON.stringify(e.value)}`

const names = readdirSync(DIR).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3)).sort()

test('there are fixtures', () => expect(names.length).toBe(28))

for (const name of names) {
  test(`events: ${name}`, () => {
    const expected: PatternEvent[] = JSON.parse(gunzipSync(readFileSync(join(DIR, `${name}.events.json.gz`))).toString('utf8'))
    setRandomShift(0)
    const ours = evaluate(readFileSync(join(DIR, `${name}.js`), 'utf8')).events(SECONDS)
    const m = match(ours, expected)
    const paired = new Uint8Array(expected.length)
    for (const i of m) if (i >= 0) paired[i] = 1
    const onlyOurs = ours.filter((_, k) => m[k] < 0).slice(0, 4).map(fmt)
    const onlyExpected = expected.filter((_, i) => !paired[i]).slice(0, 4).map(fmt)
    expect({ count: ours.length, onlyOurs, onlyExpected }).toEqual({ count: expected.length, onlyOurs: [], onlyExpected: [] })
  })
}
