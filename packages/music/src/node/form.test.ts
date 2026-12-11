// The form of a piece, read from its events. No render.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { formFromRepeats, pieceForm, repeatOf } from './form.ts'

const golden = (name: string) => readFileSync(join(import.meta.dirname, '../../test/golden/pieces', `${name}.js`), 'utf8')

describe('the repeat of a part', () => {
  test('the smallest lag at which every bar is the bar that lag before', () => {
    expect(repeatOf(['a', 'a', 'a', 'a'], 2)).toBe(1)
    expect(repeatOf(['a', 'b', 'a', 'b', 'a', 'b'], 3)).toBe(2)
    expect(repeatOf(['a', 'b', 'c', 'a', 'b', 'c', 'a', 'b'], 4)).toBe(3)
  })
  test('none inside the window is null', () => {
    expect(repeatOf(['a', 'b', 'c', 'd', 'e', 'f'], 3)).toBeNull()
  })
})

describe('the form from the repeats of the parts', () => {
  test('short loops: the common repeat of every part', () => {
    expect(formFromRepeats([1, 4, 2], 96)).toBe(4)
    expect(formFromRepeats([1, 1, 1, 4, 8], 96)).toBe(8)
    expect(formFromRepeats([4, 4, 8], 96)).toBe(8)
    expect(formFromRepeats([3, 4], 96)).toBe(12)
  })
  test('a long form: the repeat most parts share, and a part written against it is outvoted', () => {
    expect(formFromRepeats([18, 18, 18, 18, 54], 96)).toBe(18)
    expect(formFromRepeats([24, 24, 24, 24, 24, 96, 96, null], 96)).toBe(24)
  })
  test('no shared repeat, but a common one inside the window', () => {
    expect(formFromRepeats([1, 4, 8, 16, 64], 96)).toBe(64)
  })
  test('nothing to go on is null', () => {
    expect(formFromRepeats([], 96)).toBeNull()
    expect(formFromRepeats([null, null], 96)).toBeNull()
    expect(formFromRepeats([1, 1, null, 4, 8], 96)).toBeNull()
    expect(formFromRepeats([40, 56], 96)).toBeNull()
  })
})

describe('the form of a piece', () => {
  test('a loop of patterns is as long as their common repeat', () => {
    const form = pieceForm(`setcpm(120 / 4)
$: s("bd*4")
$: note("<c2 c2 eb2 f2>").s("sawtooth")
$: note("<[c4,eb4,g4] [f4,ab4,c5]>").s("triangle")`)
    expect(form).toMatchObject({ bars: 4, seconds: 8, cps: 0.5, periods: [1, 4, 2] })
  })
  test('a part that does not play is not counted', () => {
    expect(pieceForm(`setcpm(60)\n$: s("bd")\n$: silence`)?.periods).toEqual([1])
  })
  test('a piece with a part drawn at random does not say', () => {
    expect(pieceForm(`setcpm(120 / 4)\n$: s("bd*4")\n$: s("hh*16").degradeBy(0.5)`)).toBeNull()
  })
  test('a piece with no parts does not say', () => {
    expect(pieceForm('setcpm(30)')).toBeNull()
  })
  test('the four example pieces: the bars their own headers count', () => {
    expect(pieceForm(golden('x8-disco-funk'))).toMatchObject({ bars: 24, seconds: 48 })
    expect(pieceForm(golden('x8-cinematic-hope'))?.bars).toBe(21)
    expect(pieceForm(golden('x6-cinematic-piano'))?.bars).toBe(18)
    expect(pieceForm(golden('x6-nu-disco'))?.bars).toBe(26)
  })
})
