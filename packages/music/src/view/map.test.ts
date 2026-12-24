// The map of a piece draws an event where it is heard.
import { describe, expect, test } from 'vitest'
import { buildView, type MapPart } from './map.ts'

const part = (name: string, k: number): MapPart => ({ name, role: 'other', statement: { part: k, from: k + 1, line: k + 1, to: k + 1 } })
const pitchOf = (v: Record<string, unknown>) => (typeof v.note === 'number' ? v.note : undefined)

describe('the map of a piece', () => {
  test('a note is drawn from its start for its length, in the bars it covers', () => {
    const view = buildView({ events: [{ t: 2, dur: 3, value: { note: 60 } }], partOf: [0], parts: [part('pad', 0)], cps: 0.5, seconds: 8, pitchOf })
    expect(view.lanes[0]).toMatchObject({ kind: 'notes', notes: [[2, 3, 60, 1, 0]] })
    expect(view.cells[0]).toEqual([0, 1, 0.5, 0])
    expect(view.counts[0]).toEqual([0, 1, 0, 0])
  })

  test('a reverse swell is drawn where it is heard: before the bar line it is written on', () => {
    // a bar is 2 s. The chord is written on bar 3 (4 s) for a bar and swells for 1.5 s: it sounds from 2.5 s
    // to 4 s, in bar 2, and bar 3 holds nothing of it
    const chord = [60, 64, 67].map((note) => ({ t: 4, dur: 2, value: { note, swell: 1.5 } }))
    const view = buildView({ events: chord, partOf: [0, 0, 0], parts: [part('swell', 0)], cps: 0.5, seconds: 8, pitchOf })
    const lane = view.lanes[0]
    expect(lane.kind).toBe('notes')
    if (lane.kind === 'notes') for (const n of lane.notes) { expect(n[0]).toBe(2.5); expect(n[1]).toBe(1.5) }
    expect(view.cells[0]).toEqual([0, 0.75, 0, 0])
    expect(view.counts[0]).toEqual([0, 3, 0, 0])
  })

  test('a reversed hit is a mark where it starts to sound', () => {
    const view = buildView({ events: [{ t: 4, dur: 0.5, value: { s: 'cr', swell: 1.5 } }], partOf: [0], parts: [part('crash', 0)], cps: 0.5, seconds: 8, pitchOf })
    expect(view.lanes[0]).toMatchObject({ kind: 'hits', hits: [[2.5, 1.5, 0, 1, 0]], sounds: ['cr'] })
  })
})
