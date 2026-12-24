// What a render says about a piece that plays, but probably not as it was meant. No render: the measuring
// side is test/advice.render.test.ts.
import { describe, expect, test } from 'vitest'
import { evaluate } from '../pattern/index.ts'
import type { MixInput } from '../voice/engine.ts'
import { adviceLine, adviceOf, clipperAdvice, swellAdvice, SWELL_RISE_DB } from './advice.ts'

const mixOf = (code: string) => evaluate(code).automation(2) as MixInput | undefined
const part = `$: s("bd*4").bank("vosclean")\n`

describe('a swell that does not rise', () => {
  test('a swell that rises is not spoken of', () => {
    expect(swellAdvice([{ at: 8, seconds: 1.5, riseDb: 35 }, { at: 16, seconds: 1, riseDb: SWELL_RISE_DB }])).toEqual([])
    expect(swellAdvice(undefined)).toEqual([])
  })
  test('one that falls is named by where it lands and by how far it falls', () => {
    const [a] = swellAdvice([{ at: 11.208, seconds: 1.4, riseDb: -22.04 }])
    expect(a).toMatchObject({ from: 'heard', item: 'swell into 11.21 s', found: 'falls 22.0 dB', wants: 'rises 3 dB or more' })
    expect(a.why).toContain('the first 1.40 s of its note played backwards')
  })
  test('one that stays level is said to rise by what it rises', () => {
    expect(swellAdvice([{ at: 4, seconds: 2, riseDb: 2.5 }])[0].found).toBe('rises 2.5 dB')
    expect(swellAdvice([{ at: 4, seconds: 2, riseDb: -0.4 }])[0].found).toBe('rises 0.0 dB')
  })
})

describe('a bus clipper with no ceiling of its own', () => {
  test('clipdb with no clipceil is named, with what the clipper leaves alone', () => {
    const [a, ...rest] = clipperAdvice(mixOf(`${part}mix(1, { clipper: 'soft', clipdb: 3.5 })`))
    expect(rest).toEqual([])
    expect(a).toMatchObject({ from: 'setting', item: 'mix(1) clipper', found: 'no clipceil' })
    expect(a.why).toContain('under -6 dBFS')
    expect(a.why).toContain('clipdb 3.5 clips nothing')
  })
  test('the knee it was given, or none for a hard clipper, is the level it names', () => {
    expect(clipperAdvice(mixOf(`${part}mix(1, { clipper: 'soft', clipdb: 3, clipknee: 2.5 })`))[0].why).toContain('under -2.5 dBFS')
    expect(clipperAdvice(mixOf(`${part}mix(1, { clipper: 'hard', clipdb: 3 })`))[0].why).toContain('under 0 dBFS')
  })
  test('a ceiling, no drive, no clipper or the master: nothing is said', () => {
    for (const mix of ["mix(1, { clipper: 'soft', clipdb: 3.5, clipceil: -9.5 })", "mix(1, { clipper: 'soft' })", "mix(1, { clipper: 'soft', clipdb: 0 })", 'mix(1, { comp: -18 })', "master({ clipper: 'soft', clipdb: 4 })"]) {
      expect(clipperAdvice(mixOf(part + mix)), mix).toEqual([])
    }
    expect(clipperAdvice(undefined)).toEqual([])
  })
})

test('the rows of a render are its swells, then its settings, and each reads as one line', () => {
  const rows = adviceOf({ mix: mixOf(`${part}mix(2, { clipper: 'soft', clipdb: 6 })`), swells: [{ at: 8, seconds: 1.5, riseDb: -3 }] })
  expect(rows.map((a) => a.item)).toEqual(['swell into 8.00 s', 'mix(2) clipper'])
  expect(adviceLine(rows[0])).toMatch(/^swell into 8\.00 s: falls 3\.0 dB \(a swell is the first 1\.50 s/)
})
