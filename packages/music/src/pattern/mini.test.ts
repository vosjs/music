// Mini-notation unit tests: npx tsx --test src/pattern/*.test.ts
import assert from 'node:assert/strict'
import { test } from 'vitest'
import { Fraction, mini, type Pattern } from './index.ts'

/** Onsets in [0, cycles) as [begin, end, value] with times as numbers. */
function ev(p: Pattern, cycles = 1): [number, number, any][] {
  return p
    .queryArc(0, cycles)
    .filter((h) => h.hasOnset())
    .map((h) => [h.whole!.begin.valueOf(), h.whole!.end.valueOf(), h.value] as [number, number, any])
    .sort((a, b) => a[0] - b[0] || String(a[2]).localeCompare(String(b[2])))
}
const vals = (p: Pattern, cycles = 1) => ev(p, cycles).map((e) => e[2])

test('sequence divides the cycle', () => {
  assert.deepEqual(ev(mini('a b c d')), [[0, 0.25, 'a'], [0.25, 0.5, 'b'], [0.5, 0.75, 'c'], [0.75, 1, 'd']])
})

test('numbers and words', () => {
  assert.deepEqual(vals(mini('1 .7 -2 0.5e1 c4 a#3 Gb2 24db')), [1, 0.7, -2, 5, 'c4', 'a#3', 'Gb2', '24db'])
})

test('rests: ~ and -', () => {
  assert.deepEqual(ev(mini('a ~ - b')), [[0, 0.25, 'a'], [0.75, 1, 'b']])
})

test('sub-sequences and nesting', () => {
  assert.deepEqual(ev(mini('a [b c]')), [[0, 0.5, 'a'], [0.5, 0.75, 'b'], [0.75, 1, 'c']])
  assert.deepEqual(vals(mini('a [b [c d]]')), ['a', 'b', 'c', 'd'])
})

test('alternation picks one step per cycle, nested alternations advance per visit', () => {
  assert.deepEqual(vals(mini('<a b c>'), 4), ['a', 'b', 'c', 'a'])
  assert.deepEqual(vals(mini('<a <b c>>'), 4), ['a', 'b', 'a', 'c'])
})

test('alternation weights: a step of weight w lasts w cycles', () => {
  assert.deepEqual(ev(mini('<a@3 b>'), 5), [[0, 3, 'a'], [3, 4, 'b'], [4, 7, 'a']])
})

test('* and / with numbers and patterns', () => {
  assert.deepEqual(ev(mini('a*2')), [[0, 0.5, 'a'], [0.5, 1, 'a']])
  assert.deepEqual(ev(mini('a/2'), 2), [[0, 2, 'a']])
  assert.equal(ev(mini('a*<2 3>'), 2).length, 5)
})

test('@ weights and _ elongation', () => {
  assert.deepEqual(ev(mini('a@3 b')), [[0, 0.75, 'a'], [0.75, 1, 'b']])
  assert.deepEqual(ev(mini('a _ _ b')), [[0, 0.75, 'a'], [0.75, 1, 'b']])
  assert.deepEqual(ev(mini('a@1.5 b@0.5')), [[0, 0.75, 'a'], [0.75, 1, 'b']])
})

test('! replication: a!3, a!, a ! !', () => {
  assert.deepEqual(vals(mini('a!3 b')), ['a', 'a', 'a', 'b'])
  assert.deepEqual(vals(mini('a b!')), ['a', 'b', 'b'])
  assert.deepEqual(vals(mini('a ! ! b')), ['a', 'a', 'a', 'b'])
  assert.equal(ev(mini('<x ~!3>'), 4).length, 1)
})

test(', stacks layers', () => {
  assert.deepEqual(ev(mini('[a, b c]')), [[0, 1, 'a'], [0, 0.5, 'b'], [0.5, 1, 'c']])
})

test('. groups steps', () => {
  assert.deepEqual(ev(mini('a . b c')), [[0, 0.5, 'a'], [0.5, 0.75, 'b'], [0.75, 1, 'c']])
})

test('.. ranges', () => {
  assert.deepEqual(vals(mini('0 .. 3')), [0, 1, 2, 3])
})

test('a:b value lists', () => {
  assert.deepEqual(vals(mini('bd:3 x:0.5')), [['bd', 3], ['x', 0.5]])
})

test('euclid (k,n,r): rotation moves onsets later', () => {
  const on = (s: string) => ev(mini(s)).map((e) => e[0] * 8)
  assert.deepEqual(on('x(3,8)'), [0, 3, 6])
  assert.deepEqual(on('x(3,8,2)'), [0, 2, 5])
  assert.deepEqual(on('x(5,8)'), [0, 2, 3, 5, 6])
  assert.deepEqual(ev(mini('x(7,16,3)')).map((e) => e[0] * 16), [1, 3, 6, 8, 10, 13, 15])
})

test('polymeter', () => {
  assert.deepEqual(vals(mini('{a b c}%4'), 1), ['a', 'b', 'c', 'a'])
  assert.deepEqual(vals(mini('{a b, c d e}'), 1).sort(), ['a', 'b', 'c', 'd'])
})

test('? removes about half, deterministically', () => {
  const a = ev(mini('x*16?'), 4).length
  const b = ev(mini('x*16?'), 4).length
  assert.equal(a, b)
  assert.ok(a > 16 && a < 48)
  assert.equal(ev(mini('x*16?0'), 1).length, 16)
})

test('| picks one layer per cycle', () => {
  const v = vals(mini('[a|b|c]'), 30)
  assert.equal(v.length, 30)
  assert.ok(new Set(v).size === 3)
})

test('exact rational time: thirds stay exact', () => {
  const h = mini('a b c').queryArc(0, 1)
  assert.ok(h[1].whole!.begin.eq(Fraction.of(1n, 3n)))
  assert.ok(h[2].whole!.end.eq(Fraction.int(1)))
})

test('parse errors are reported', () => {
  assert.throws(() => mini('a [b'), /mini/)
  assert.throws(() => mini('a + b'), /mini/)
})
