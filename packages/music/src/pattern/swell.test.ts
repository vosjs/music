// Where a reverse swell is heard, as the engine places it and as a picture draws it.
import { describe, expect, test } from 'vitest'
import { heardSpans, swellKey, swellOf, swellPlace } from './swell.ts'

describe('a reverse swell', () => {
  test('a note that plays forward is heard where it is written', () => {
    const e = { t: 2, dur: 0.5, value: { s: 'bd' } }
    expect(swellOf(e)).toBe(0)
    expect(heardSpans([e], 0.5)).toEqual([{ t: 2, dur: 0.5 }])
  })

  test('a swell is heard for its length, ending where its note starts', () => {
    // a one-bar note on bar 5 at 2 s a bar, swelling for 1.5 s: heard from 6.5 s to 8 s, and not from 8 s on
    const e = { t: 8, dur: 2, value: { s: 'strings', swell: 1.5 } }
    expect(heardSpans([e], 0.5)).toEqual([{ t: 6.5, dur: 1.5 }])
  })

  test('the notes of a chord swell together, and a chord on another bus on its own', () => {
    const chord = [0, 1, 2].map(() => ({ t: 8, dur: 2, value: { swell: 1.5, orbit: 7 } }))
    const other = { t: 8, dur: 2, value: { swell: 3, orbit: 2 } }
    expect(new Set(chord.map(swellKey)).size).toBe(1)
    expect(swellKey(other)).not.toBe(swellKey(chord[0]))
    expect(heardSpans([...chord, other], 0.5)).toEqual([...chord.map(() => ({ t: 6.5, dur: 1.5 })), { t: 5, dur: 3 }])
  })

  test('notes with one target end on it together, for as long as the longest of them', () => {
    // swellat is in cycles: cycle 2 at one cycle a second is 2 s
    const g = [{ t: 0, dur: 0.5, value: { swell: 1, swellat: 2 } }, { t: 0.5, dur: 0.5, value: { swell: 1.5, swellat: 2 } }]
    expect(swellPlace(g, 1)).toEqual({ t0: 0, len: 1.5, target: 2 })
    expect(heardSpans(g, 1)).toEqual([{ t: 0.5, dur: 1.5 }, { t: 0.5, dur: 1.5 }])
  })

  test('a swell longer than the time before its target starts with the piece', () => {
    expect(heardSpans([{ t: 1, dur: 1, value: { swell: 4 } }], 1)).toEqual([{ t: 0, dur: 1 }])
  })
})
