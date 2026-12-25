// The arrangement measures against the study they were ported from.
//
// test/arrangement/expected.json.gz holds what the study's own Python (numpy and pandas) measured on the
// 24 pieces of this repository that the study also has (the 20 takes under test/oracle and the 4 under
// test/golden/pieces), from the events of each piece over the seconds named there: the exact-event
// measures with the layer map, the role and the layer of every part, and the rhythm measures with the
// lane of every part. This test takes the same measures here and holds them to those numbers.
//
// Equal means the same double. The measures that may differ in the last bits, and why:
//   *_bar_level_lag1_r   the study takes this correlation through a matrix product whose order of
//                        summation belongs to the linear algebra library it ran on
//   *_level_sd_db, *_bar_level_sd_db, *_accent_*_db
//                        a level is 20 log10 of a gain, and the C library the study ran on is one bit off
//                        the nearest double for some gains (0.255 is one); here log10 is the nearest
//   *_entropy_bits       the same, for log2
// Everything else, 10,900 numbers and more, is bit for bit.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { describe, test } from 'vitest'
import { pieceEvents } from '../src/checks/arrangement-load.ts'
import { exactArrangement, perBarConditionals } from '../src/checks/arrangement.ts'
import { rhythmArrangement } from '../src/checks/arrangement-rhythm.ts'

type Expected = {
  file: string; seconds: number
  exact: Record<string, number | null>; layermap: string; roles: Record<string, string>; rep: Record<string, number>; nb: number
  rhythm: Record<string, number | null>; lanes: Record<string, string>; n_notes: number
}
const DIR = import.meta.dirname
const doc = JSON.parse(gunzipSync(readFileSync(join(DIR, 'arrangement/expected.json.gz'))).toString()) as { pieces: Record<string, Expected> }
const LAST_BITS = /_bar_level_lag1_r$|_level_sd_db$|_accent_(e|and|a)_db$|_entropy_bits$/
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(a), Math.abs(b))
/** a value worked out the first time it is asked for */
const once = <T>(make: () => T) => { let made: { value: T } | undefined; return () => (made ??= { value: make() }).value }

/** every expected number is there and equal; `loose` names the measures held to 12 digits instead. Answers how
 *  many numbers it held and how many of them are the same double. */
function sameMeasures(ours: Record<string, number>, want: Record<string, number | null>, loose?: RegExp) {
  const held = { numbers: 0, identical: 0 }
  for (const [k, w] of Object.entries(want)) {
    assert.ok(k in ours, `${k} is missing`)
    const v = ours[k]
    held.numbers++
    if (w === null) { assert.ok(!Number.isFinite(v), `${k}: ${v}, expected no value`); held.identical++; continue }
    if (v === w) { held.identical++; continue }
    assert.ok(loose?.test(k) && near(v, w), `${k}: ${v}, expected ${w}`)
  }
  return held
}

describe('the measures equal the study\'s on the pieces both have', () => {
  // every piece's measures held to the study's, counted: asked by the last test, whichever tests ran before it
  const held: (() => { numbers: number; identical: number })[] = []
  for (const [id, want] of Object.entries(doc.pieces)) {
    const code = readFileSync(join(DIR, want.file), 'utf8')
    const piece = pieceEvents(code, want.seconds, id)
    const exact = once(() => exactArrangement(piece)), rhythm = once(() => rhythmArrangement(piece))
    const exactMeasures = () => ({ ...exact().measures, code_per_bar_conditionals: perBarConditionals(code) })
    held.push(() => sameMeasures(exactMeasures(), want.exact), () => sameMeasures(rhythm().measures, want.rhythm, LAST_BITS))

    test(`${id}: exact-event measures, roles, layers and the layer map`, () => {
      const x = exact()
      const ours = exactMeasures()
      sameMeasures(ours, want.exact)
      assert.deepEqual(Object.keys(ours).sort(), Object.keys(want.exact).sort())
      assert.equal(x.layerMap, want.layermap)
      assert.deepEqual(Object.fromEntries([...x.built.roles].map(([k, v]) => [String(k), v])), want.roles)
      assert.deepEqual(Object.fromEntries([...x.built.rep].map(([k, v]) => [String(k), v])), want.rep)
      assert.equal(x.built.nb, want.nb)
    })

    test(`${id}: rhythm measures and lanes`, () => {
      const r = rhythm()
      sameMeasures(r.measures, want.rhythm, LAST_BITS)
      // `swing_<lane>` is a second name for `sw_<lane>` (the producers' groove table prints it); nothing else is extra
      assert.deepEqual(Object.keys(r.measures).filter((k) => !k.startsWith('swing_')).sort(), Object.keys(want.rhythm).sort())
      for (const k of Object.keys(r.measures).filter((k) => k.startsWith('swing_'))) assert.equal(r.measures[k], r.measures[k.replace('swing_', 'sw_')])
      assert.deepEqual(Object.fromEntries([...r.lanes].map(([k, v]) => [String(k), v])), want.lanes)
      assert.equal(r.notes.length, want.n_notes)
    })
  }

  test('all but a few last bits are the same double', () => {
    assert.equal(Object.keys(doc.pieces).length, 24)
    const totals = { numbers: 0, identical: 0 }
    for (const count of held) { const h = count(); totals.numbers += h.numbers; totals.identical += h.identical }
    assert.equal(totals.numbers, 10959)
    assert.ok(totals.numbers - totals.identical <= 85, `${totals.numbers - totals.identical} numbers differ in their last bits`)
  })
})
