// The tempo fit: cues in seconds, tempos that put them on bar lines.
import { describe, expect, test } from 'vitest'
import { cueAt, cueWords, fitTempo, formatTempoFit } from './tempo.ts'

describe('fitTempo', () => {
  test('the main cue is a bar line at every tempo it offers, and 16 bars before it beats 14', () => {
    const fits = fitTempo({ cues: [{ at: 31, name: 'payoff', main: true }], bpm: [100, 124] })
    // 13 to 16 whole bars fit before 31 s in this range
    expect(fits.map((f) => f.cues[0].bars).sort((a, b) => a - b)).toEqual([13, 14, 15, 16])
    for (const f of fits) {
      expect(f.cues[0].on).not.toBe('off')
      expect(f.cues[0].beat).toBe(1)
      // two decimals of tempo move a line 31 s in by under 2 ms
      expect(Math.abs(f.cues[0].off)).toBeLessThan(0.002)
    }
    expect(fits[0].bpm).toBe(123.87)
    expect(fits[0].cues[0]).toMatchObject({ on: 'seam8', bars: 16 })
    expect(fits[0].cpm).toBeCloseTo(123.87 / 4, 4)
  })

  test('the offsets are true for the rounded tempo, not for the exact one', () => {
    const [f] = fitTempo({ cues: [{ at: 31, main: true }], bpm: [100, 124] })
    expect(f.cues[0].off).toBeCloseTo(31 - 16 * ((60 * 4) / f.bpm), 4)
  })

  test('other cues decide between tempos that hold the main cue alike', () => {
    // 20 s is a bar line after 8 bars at 96 and after 10 at 120; the cut at 12.5 s is a bar line only at 96
    const fits = fitTempo({ cues: [{ at: 20, name: 'payoff', main: true }, { at: 12.5, name: 'cut' }], bpm: [90, 125] })
    expect(fits[0].bpm).toBe(96)
    expect(fits[0].cues.map((c) => c.on)).toEqual(['seam8', 'bar'])
    expect(fits[0].cues[1]).toMatchObject({ bars: 5, beat: 1, off: 0 })
    const at120 = fits.find((f) => f.bpm === 120)!
    expect(at120.cues[1].on).toBe('beat')
    expect(at120.score).toBeLessThan(fits[0].score)
  })

  test('the main cue counts as much as all the others together', () => {
    // twelve cuts every 2 s are bar lines at 120; the payoff at 31 s is one at 123.87 and at 116.13
    const cuts = Array.from({ length: 12 }, (_, i) => ({ at: 2 * (i + 1), name: `cut${i + 1}` }))
    const fits = fitTempo({ cues: [{ at: 31, name: 'payoff', main: true }, ...cuts], bpm: [100, 124], top: 9 })
    const at120 = fits.find((f) => f.bpm === 120)!
    // at 120 every cut is a line and the payoff is half a bar off one: it still does not win
    expect(at120.cues[0].on).toBe('beat')
    expect(fits[0].cues[0].on).not.toBe('beat')
    expect(fits[0].cues[0].beat).toBe(1)
  })

  test('a cue with no main one still draws a tempo', () => {
    const fits = fitTempo({ cues: [{ at: 8 }, { at: 16 }, { at: 24 }], bpm: [110, 130] })
    expect(fits[0].bpm).toBe(120)
    expect(fits[0].cues.map((c) => c.on)).toEqual(['seam4', 'seam8', 'seam4'])
  })

  test('between tempos that fit alike, the one nearer the tempo asked for wins', () => {
    const cues = [{ at: 30, main: true }]
    // 15 bars at 120 and 13 at 104 are both an odd bar line
    expect(fitTempo({ cues, bpm: [100, 124], prefer: 118 })[0].bpm).not.toBe(104)
    const low = fitTempo({ cues, bpm: [100, 124], prefer: 104, top: 9 })
    const bar = low.filter((f) => f.cues[0].on === 'bar')
    expect(bar[0].bpm).toBe(104)
  })

  test('a main cue too early for a bar line in the range gets a beat', () => {
    const fits = fitTempo({ cues: [{ at: 1.5, main: true }], bpm: [100, 130] })
    // a bar is 1.85 to 2.4 s here, so 1.5 s is no bar line; three beats at 120 is
    expect(fits[0].bpm).toBe(120)
    expect(fits[0].cues[0]).toMatchObject({ on: 'beat', bars: 0, beat: 4 })
  })

  test('with no cue, the tempo asked for; and a cue at zero is a bar line that draws nothing', () => {
    expect(fitTempo({ cues: [], bpm: [100, 120] })[0]).toMatchObject({ bpm: 110, cues: [] })
    expect(fitTempo({ cues: [], bpm: [100, 120], prefer: 104 })[0].bpm).toBe(104)
    const [f] = fitTempo({ cues: [{ at: 0 }], bpm: [100, 120] })
    expect(f.bpm).toBe(110)
    expect(f.cues[0]).toMatchObject({ on: 'bar', bars: 0, off: 0 })
  })

  test('three beats in a bar', () => {
    const [f] = fitTempo({ cues: [{ at: 12, main: true }], bpm: [110, 130], beatsPerBar: 3 })
    // 8 bars of three at 120
    expect(f.bpm).toBe(120)
    expect(f.cues[0]).toMatchObject({ on: 'seam8', bars: 8 })
    expect(f.cpm).toBe(40)
  })

  test('what it refuses', () => {
    expect(() => fitTempo({ cues: [], bpm: [120, 100] })).toThrow(/lowest, highest/)
    expect(() => fitTempo({ cues: [], bpm: [0, 100] })).toThrow(/above zero/)
    expect(() => fitTempo({ cues: [{ at: 1, main: true }, { at: 2, main: true }], bpm: [100, 120] })).toThrow(/one cue at most/)
    expect(() => fitTempo({ cues: [], bpm: [100, 120], beatsPerBar: 3.5 })).toThrow(/whole number/)
  })

  test('the tolerance is the width of a line', () => {
    // at 120 a bar is 2 s: 4.03 s is 30 ms after a line
    expect(cueAt({ at: 4.03 }, 2, 4, 0.04)).toMatchObject({ on: 'seam2', bars: 2, off: 0.03 })
    expect(cueAt({ at: 4.03 }, 2, 4, 0.02)).toMatchObject({ on: 'off', bars: 2, beat: 1 })
    expect(cueAt({ at: 4.53 }, 2, 4, 0.04)).toMatchObject({ on: 'beat', bars: 2, beat: 2, off: 0.03 })
  })

  test('as words', () => {
    const [f] = fitTempo({ cues: [{ at: 20, name: 'payoff', main: true }, { at: 12.5, name: 'cut' }], bpm: [90, 125] })
    expect(cueWords(f.cues[0])).toBe('payoff (main) at 20.00 s: a bar line, after a whole number of 8-bar blocks (the downbeat of bar 9, +0 ms)')
    expect(formatTempoFit(f).split('\n')[0]).toBe('96 bpm (setcpm(96 / 4); a bar is 2.500 s), fit 0.87')
  })
})
