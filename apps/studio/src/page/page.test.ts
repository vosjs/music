// The page's pure parts: where time is on the canvas, which statements sound when, and how a line of code is read.
import { describe, expect, test } from 'vitest'
import type { View } from '../shared/types.ts'
import { barOfX, noteName, rulerStep, scaleOf, timeOfX, xOfTime } from './draw.ts'
import { madeAt, rowKeys, soundingOf, sounds, splitComment } from './rows.ts'

const view = { cps: 0.5, bpm: 120, bar: 2, seconds: 48, bars: 24, rows: [], cells: [], counts: [], lanes: [] } as View

describe('time on the canvas', () => {
  const s = scaleOf(view, 720)
  test('one scale for the map and the lanes', () => {
    expect(s).toEqual({ width: 720, bar: 30, second: 15 })
    expect(xOfTime(24, s)).toBe(360)
    expect(timeOfX(360, s, 48)).toBe(24)
    expect(timeOfX(-5, s, 48)).toBe(0)
    expect(timeOfX(9999, s, 48)).toBe(48)
    expect([barOfX(0, s, 24), barOfX(29.9, s, 24), barOfX(30, s, 24), barOfX(719, s, 24), barOfX(800, s, 24)]).toEqual([0, 0, 1, 23, 23])
  })
  test('bar numbers are written only as often as they fit', () => {
    expect([rulerStep(40), rulerStep(26), rulerStep(14), rulerStep(8), rulerStep(3)]).toEqual([1, 1, 2, 4, 16])
  })
  test('note names', () => {
    expect([noteName(60), noteName(36), noteName(69), noteName(22)]).toEqual(['C4', 'C2', 'A4', 'A#0'])
  })
})

describe('which statements sound', () => {
  const lanes = { ...view, rows: [{ name: 'kick' }, { name: 'key' }, { name: 'key' }], lanes: [
    { kind: 'hits', sounds: ['bd'], hits: [[0, 0.05, 0, 1, 0], [1, 0.05, 0, 1, 0]] },
    { kind: 'notes', low: 36, high: 40, notes: [[0.5, 1, 36, 1, 1], [1.2, 1, 40, 1, 1], [4, 0.5, 36, 1, 2]] },
  ] } as unknown as View
  const spans = soundingOf(lanes)
  test('stretches of one statement are merged, and a hit is held long enough to be seen', () => {
    expect([...spans.get(1)!]).toEqual([0.5, 2.2])
    expect([...spans.get(0)!].map((x) => Math.round(x * 100) / 100)).toEqual([0, 0.11, 1, 1.11])
  })
  test('sounding at a moment', () => {
    expect([0, 0.1, 0.2, 1.05].map((t) => sounds(spans.get(0), t))).toEqual([true, true, false, true])
    expect([0.49, 0.5, 2.19, 2.2].map((t) => sounds(spans.get(1), t))).toEqual([false, true, true, false])
    expect(sounds(spans.get(9), 1)).toBe(false)
  })
  test('rows keep a name across takes: the name and which of that name it is', () => {
    expect(rowKeys(lanes)).toEqual(['kick\n0', 'key\n0', 'key\n1'])
  })
})

describe('reading a line of code', () => {
  test('the comment is split off, and a // inside a string is not one', () => {
    expect(splitComment('$: s("bd") // part: kick')).toEqual(['$: s("bd") ', '// part: kick'])
    expect(splitComment("samples('https://example.com/x') // a pack")).toEqual(["samples('https://example.com/x') ", '// a pack'])
    expect(splitComment('const a = "\\"//" + 1')).toEqual(['const a = "\\"//" + 1', ''])
    expect(splitComment('// all of it')).toEqual(['', '// all of it'])
  })
})

describe('when a take was made', () => {
  test('the time, and the day when it is not today', () => {
    const now = new Date(2030, 4, 6, 15, 0)
    expect(madeAt(new Date(2030, 4, 6, 9, 5).toISOString(), now)).toEqual({ time: '09:05', day: '' })
    expect(madeAt(new Date(2030, 4, 5, 23, 59).toISOString(), now)).toEqual({ time: '23:59', day: '2030-05-05' })
  })
})
