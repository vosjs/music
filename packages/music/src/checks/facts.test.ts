// What a piece knows about itself, read from its events.
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { pieceFacts } from './facts.ts'

const piece = (name: string) => readFileSync(new URL(`../../test/golden/pieces/${name}.js`, import.meta.url), 'utf8')

describe('pieceFacts', () => {
  test('the tempo and the lines of a piece at 120', () => {
    const f = pieceFacts(piece('x8-disco-funk'), 48)
    expect(f).toMatchObject({ bpm: 120, beatsPerBar: 4, cps: 0.5, bar: 2, beat: 0.5, seconds: 48, firstBar: 1, bars: 24 })
    expect(f.form).toEqual({ bars: 24, seconds: 48 })
    expect(f.ending.type).toBe('hard')
    expect(f.ending.lastOnset).toBeGreaterThan(44)
    expect(f.ending.lastOnset).toBeLessThan(48)
  })

  test('a section is a bar line where a part comes in or goes out, in seconds on the bar grid', () => {
    const f = pieceFacts(piece('x8-disco-funk'), 48)
    expect(f.sections[0]).toEqual({ bar: 1, at: 0, parts: 6, enters: 6, leaves: 0 })
    expect(f.sections[1]).toEqual({ bar: 5, at: 8, parts: 9, enters: 3, leaves: 0 })
    for (const s of f.sections) {
      expect(s.at).toBeCloseTo((s.bar - 1) * f.bar, 4)
      expect(s.enters + s.leaves).toBeGreaterThan(0)
    }
    // the count after a line is the count before it, plus who came and less who went
    for (let i = 1; i < f.sections.length; i++) expect(f.sections[i].parts).toBe(f.sections[i - 1].parts + f.sections[i].enters - f.sections[i].leaves)
  })

  test('a tempo that is no whole number, and beats read three to the bar', () => {
    const f = pieceFacts(piece('x8-cinematic-hope'), 50)
    expect(f.bpm).toBe(102)
    expect(f.bar).toBeCloseTo(240 / 102, 4)
    const three = pieceFacts(piece('x8-cinematic-hope'), 50, { beatsPerBar: 3 })
    expect(three.bpm).toBeCloseTo(76.5, 4)
    expect(three.bar).toBe(f.bar)
    expect(three.beat).toBeCloseTo(f.bar / 3, 4)
  })

  test('a piece that sets a tempo to fit a clock keeps it to the hundredth', () => {
    const f = pieceFacts('setcpm(123.87 / 4)\n$: s("bd*4")\n$: note("c2 ~ c2 ~").s("sawtooth")', 31)
    expect(f.bpm).toBe(123.87)
    expect(f.bar).toBeCloseTo(240 / 123.87, 4)
    expect(f.bars).toBe(16)
  })
})

describe('the sections a piece names', () => {
  test('are in its facts as it names them, beside the changes read from its events', () => {
    const f = pieceFacts(`setcps(0.5)\nsections('intro 4 | drop 8')\n$: s("bd*4")\n`, 24)
    expect(f.layout).toMatchObject({ block: 16, phrase: 4, bars: 12 })
    expect(f.layout!.sections.map((s) => [s.name, s.bar, s.bars])).toEqual([['intro', 1, 4], ['drop', 5, 8]])
    expect(f.sections[0]).toMatchObject({ bar: 1, enters: 1 })
  })

  test('a piece that names none has no layout in its facts', () => {
    expect('layout' in pieceFacts(piece('x8-disco-funk'), 48)).toBe(false)
  })
})

describe('pieceFacts at a tempo whose bar is no round number of seconds', () => {
  test('an onset on a bar line belongs to that bar', () => {
    // 123.87 bpm: a bar is 1.93751... s, and the piano plays bars 5 to 8
    const f = pieceFacts('setcpm(123.87 / 4)\n$: s("bd*4")\n$: note("<c3 eb3>").s("piano").mask("<0!4 1!4>")', 16)
    expect(f.sections.map((s) => [s.bar, s.enters, s.leaves])).toEqual([[1, 1, 0], [5, 1, 0], [9, 0, 1]])
    expect(f.sections[1].at).toBeCloseTo(4 * (240 / 123.87), 4)
  })
})
