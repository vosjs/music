// The map from events: rows, bars, how much a row fills a bar, and the lanes.
import { describe, expect, test } from 'vitest'
import { barBeat, barsIn, buildView, clock, covered, rowsOf, type MapEvent, type MapPart } from './map.ts'

const part = (i: number, name: string, label?: string): MapPart => ({ label, name, role: 'other', statement: { part: i, from: i + 1, line: i + 1, to: i + 1 } })
const NOTES: Record<string, number> = { c2: 36, e2: 40, g2: 43, c3: 48 }
const pitchOf = (v: Record<string, unknown>) => (typeof v.note === 'string' ? NOTES[v.note] : typeof v.note === 'number' ? v.note : undefined)

describe('rows', () => {
  test('statements that share a label are one row, in the order they are first written', () => {
    const { rows, rowOfPart } = rowsOf([part(0, 'bd', 'kick'), part(1, 'sn', 'snare'), part(2, 'bd2', 'kick'), part(3, 'bassline')])
    expect(rows.map((r) => [r.id, r.name, r.labelled, r.statements.map((s) => s.part)])).toEqual([
      ['r01', 'kick', true, [0, 2]], ['r02', 'snare', true, [1]], ['r03', 'bassline', false, [3]],
    ])
    expect(rowOfPart).toEqual([0, 1, 0, 2])
  })
  test('two statements with no label and one name stay two rows', () => {
    expect(rowsOf([part(0, 'key'), part(1, 'key')]).rows.map((r) => r.id)).toEqual(['r01', 'r02'])
  })
})

describe('bars', () => {
  test('a render covers every bar it reaches into', () => {
    expect(barsIn(48, 0.5)).toBe(24)
    expect(barsIn(48.2, 0.5)).toBe(25)
    expect(barsIn(50, 82 / 240)).toBe(18)
    expect(barsIn(0.4, 0.5)).toBe(1)
  })
  test('the bar and beat of a moment, both from 1', () => {
    expect(barBeat(0, 2)).toEqual({ bar: 1, beat: 1 })
    expect(barBeat(1.49, 2)).toEqual({ bar: 1, beat: 3 })
    expect(barBeat(2, 2)).toEqual({ bar: 2, beat: 1 })
    expect(barBeat(47.99, 2)).toEqual({ bar: 24, beat: 4 })
  })
  test('the clock', () => {
    expect(clock(0)).toBe('0:00.0')
    expect(clock(7.46)).toBe('0:07.4')
    expect(clock(83.05)).toBe('1:23.0')
  })
})

describe('covered', () => {
  test('spans that overlap are counted once, and only inside the bar', () => {
    expect(covered([[0, 0.5], [0.25, 0.75]])).toBeCloseTo(0.75)
    expect(covered([[-0.5, 0.25], [0.9, 1.4]])).toBeCloseTo(0.35)
    expect(covered([[0, 0.25], [0.5, 0.75]])).toBeCloseTo(0.5)
    expect(covered([])).toBe(0)
  })
})

describe('the view', () => {
  // two bars of 2 s: a kick on every beat (two statements, one label), a bass note held across the bar line
  const events: MapEvent[] = []
  const partOf: number[] = []
  for (let b = 0; b < 2; b++) for (let q = 0; q < 4; q++) {
    events.push({ t: b * 2 + q * 0.5, dur: 0.125, value: { s: 'bd', velocity: q === 0 ? 1 : 0.5 } }); partOf.push(0)
    if (b === 0) { events.push({ t: q * 0.5, dur: 0.125, value: { s: 'kit_kick' } }); partOf.push(2) }
  }
  events.push({ t: 1, dur: 2, value: { note: 'c2', s: 'sawtooth' } }); partOf.push(1)
  events.push({ t: 3.5, dur: 0.5, value: { note: 'g2', s: 'sawtooth', gain: 0.5 } }); partOf.push(1)
  const view = buildView({ events, partOf, parts: [part(0, 'bd', 'kick'), part(1, 'bass', 'bass'), part(2, 'kit_kick', 'kick')], cps: 0.5, seconds: 4, pitchOf })

  test('tempo, bars and rows', () => {
    expect(view).toMatchObject({ cps: 0.5, bpm: 120, bar: 2, bars: 2, seconds: 4 })
    expect(view.rows.map((r) => [r.name, r.kind, r.events])).toEqual([['kick', 'hits', 12], ['bass', 'notes', 2]])
  })
  test('a drum row fills a bar by the sixteenths it hits, a pitched row by the time it sounds', () => {
    expect(view.cells[0]).toEqual([4 / 16, 4 / 16])
    expect(view.cells[1][0]).toBeCloseTo(0.5)
    expect(view.cells[1][1]).toBeCloseTo(0.75)
    expect(view.counts).toEqual([[8, 4], [1, 1]])
  })
  test('the lanes: hits by sound, notes by pitch, levels against the loudest of the row', () => {
    const [kick, bass] = view.lanes
    expect(kick.kind === 'hits' && kick.sounds).toEqual(['bd', 'kit_kick'])
    expect(kick.kind === 'hits' && kick.hits.slice(0, 3)).toEqual([[0, 0.125, 0, 1, 0], [0, 0.125, 1, 1, 2], [0.5, 0.125, 0, 0.5, 0]])
    expect(bass).toEqual({ kind: 'notes', notes: [[1, 2, 36, 1, 1], [3.5, 0.5, 43, 0.5, 1]], low: 36, high: 43 })
  })
  test('every event is in exactly one lane', () => {
    const drawn = view.lanes.reduce((n, l) => n + (l.kind === 'notes' ? l.notes.length : l.hits.length), 0)
    expect(drawn).toBe(events.length)
  })
  test('a start a hair under a bar line belongs to the bar', () => {
    const v = buildView({ events: [{ t: 1.9999999, dur: 0.25, value: { s: 'bd' } }], partOf: [0], parts: [part(0, 'bd')], cps: 0.5, seconds: 4, pitchOf })
    expect(v.counts[0]).toEqual([0, 1])
  })
  test('a part with no events is a row with nothing in it', () => {
    const v = buildView({ events: [], partOf: [], parts: [part(0, 'rest')], cps: 0.5, seconds: 4, pitchOf })
    expect(v.rows[0]).toMatchObject({ kind: 'hits', events: 0 })
    expect(v.cells[0]).toEqual([0, 0])
  })
})
