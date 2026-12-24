// Level over time as rows of text.
import { describe, expect, test } from 'vitest'
import type { Stereo } from '../master/loudness.ts'
import { formatLevels, LEVEL_BLOCKS, levelsOf } from './levels.ts'

const SR = 1000
/** a stereo track from a level (linear amplitude of a square wave) a second */
const track = (name: string, perSecond: number[]) => {
  const x = new Float32Array(perSecond.length * SR)
  perSecond.forEach((a, s) => { for (let i = 0; i < SR; i++) x[s * SR + i] = i % 2 ? a : -a })
  return { name, audio: [x, x.slice()] as Stereo, sampleRate: SR }
}
const lin = (db: number) => 10 ** (db / 20)

describe('levelsOf', () => {
  test('a column is the RMS of its stretch in dBFS, and silence is null', () => {
    const l = levelsOf([track('a', [1, lin(-20), 0, lin(-6)])], { step: 1 })
    expect(l.rows[0].db).toEqual([0, -20, null, -6])
    expect(l).toMatchObject({ from: 0, to: 4, step: 1, topDb: 0, range: 60 })
    expect(l.rows[0]).toMatchObject({ top: 0, topAt: 0, peakDb: 0 })
  })
  test('every row is on one scale: the top is the loudest column of any row', () => {
    const l = levelsOf([track('quiet', [lin(-30), lin(-30)]), track('loud', [0, lin(-12)])], { step: 1 })
    expect(l.topDb).toBe(-12)
    expect(l.rows.map((r) => r.top)).toEqual([-30, -12])
    expect(l.rows[1]).toMatchObject({ topAt: 1, peakDb: -12 })
  })
  test('a stretch is cut out, and the step left to itself is the finest that fits the width', () => {
    const t = track('a', new Array(30).fill(0.5))
    expect(levelsOf([t]).step).toBe(0.25)
    expect(levelsOf([t], { width: 40 }).step).toBe(1)
    const cut = levelsOf([t], { from: 9, to: 12.5 })
    expect(cut).toMatchObject({ from: 9, to: 12.5, step: 0.05 })
    expect(cut.rows[0].db).toHaveLength(70)
  })
  test('a track shorter than the others is silent past its end', () => {
    const l = levelsOf([track('long', [1, 1, 1]), track('short', [1])], { step: 1 })
    expect(l.rows[1].db).toEqual([0, null, null])
  })
  test('a stretch that holds nothing is an error that says how long the audio is', () => {
    expect(() => levelsOf([track('a', [1, 1])], { from: 5 })).toThrow('nothing to show between 5 and 2 s (the audio is 2.00 s long)')
    expect(() => levelsOf([])).toThrow('the audio is 0.00 s long')
  })
  test('a silent track has no top and no peak', () => {
    expect(levelsOf([track('a', [0, 0])], { step: 1 }).rows[0]).toMatchObject({ db: [null, null], top: null, topAt: null, peakDb: null })
  })
})

describe('formatLevels', () => {
  const rise = [-56, -48, -40, -32, -24, -16, -8, 0].map(lin)
  test('eight heights of block over the range, a space under it, names right-aligned', () => {
    const text = formatLevels(levelsOf([track('rise', rise), track('gone', [lin(-70), 1, 1, 1, 1, 1, 1, 1])], { step: 1 })).split('\n')
    expect(text[1]).toBe('rise ▁▂▃▄▅▆▇█  peak 0.0 dBFS, loudest at 7 s')
    // -70 dBFS is under the 60 dB range: a space, as silence is
    expect(text[2]).toBe('gone  ███████  peak 0.0 dBFS, loudest at 1 s')
    expect([...text[1].slice(5, 13)].every((c) => LEVEL_BLOCKS.includes(c))).toBe(true)
  })
  test('the ruler numbers each bar where it starts and marks a moment with a |', () => {
    const text = formatLevels(levelsOf([track('a', new Array(8).fill(1))], { step: 1, bar: 2, firstBar: 1, marks: [5] })).split('\n')
    expect(text[0]).toBe('bar 1 2 3|4')
    expect(text.at(-1)).toBe('0 to 8 s; a column is 1 s; the tallest block is 0.0 dBFS and each block under it 7.5 dB less (a space: more than 60 dB under); | marks 5 s')
  })
  test('a bar that starts on a mark is numbered right after it, and a number with no room is left out', () => {
    expect(formatLevels(levelsOf([track('a', new Array(8).fill(1))], { step: 1, bar: 4, marks: [4] })).split('\n')[0]).toBe('bar 1   |2')
    // bars of one column: 10, 11, 12 would run into each other
    expect(formatLevels(levelsOf([track('a', new Array(6).fill(1))], { step: 1, bar: 1, firstBar: 9 })).split('\n')[0]).toBe('bar 9 11')
  })
  test('no bar length: no ruler but the marks; a silent row says so; a long name is cut', () => {
    const text = formatLevels(levelsOf([track('a-very-long-name-of-a-stem-file', [1, 1]), track('b', [0, 0])], { step: 1, marks: [1] })).split('\n')
    expect(text[0]).toBe(`${' '.repeat(24)}  |`)
    expect(text[1].startsWith('a-very-long-name-of-a-s… ██')).toBe(true)
    expect(text[2]).toBe(`${' '.repeat(23)}b     silent`)
  })
  test('a finer column prints its times finer', () => {
    const text = formatLevels(levelsOf([track('a', [1, 0.5])], { step: 0.05, from: 0.9, to: 1.2 }))
    expect(text).toContain('loudest at 0.90 s')
    expect(text).toContain('0.90 to 1.20 s; a column is 0.05 s')
  })
})
