// A stretch of a piece: bars as seconds, the cut of the audio, and the events the cut holds. No render: the
// audio side is test/excerpt.render.test.ts.
import { describe, expect, test } from 'vitest'
import type { Stereo } from '../master/loudness.ts'
import { barSpan, excerptEvents, excerptOf, parseBars } from './piece.ts'

describe('a bar range', () => {
  test('is a..b or one bar, counted from 1', () => {
    expect(parseBars('9..12')).toEqual([9, 12])
    expect(parseBars('9')).toEqual([9, 9])
    expect(parseBars('1..1')).toEqual([1, 1])
    for (const bad of ['0..3', '5..4', '9..', '..4', 'a..b', '1.5', '9-12', '', undefined]) expect(parseBars(bad)).toBeNull()
  })

  test('is seconds by the piece\'s own tempo: a bar is a cycle', () => {
    const at120 = barSpan('setcpm(120/4)\n$: s("bd*4")', 9, 12)
    expect(at120.bar).toBeCloseTo(2, 9)
    expect(at120.from).toBeCloseTo(16, 9)
    expect(at120.to).toBeCloseTo(24, 9)
    // one bar, and a tempo whose bar is not a round number of seconds
    const odd = barSpan('setcpm(122.67/4)\n$: s("bd*4")', 9)
    expect(odd.from).toBeCloseTo((8 * 240) / 122.67, 9)
    expect(odd.to - odd.from).toBeCloseTo(240 / 122.67, 9)
    expect(() => barSpan('setcpm(120/4)\n$: s("bd")', 0, 2)).toThrow(/whole bars counted from 1/)
    expect(() => barSpan('setcpm(120/4)\n$: s("bd")', 4, 3)).toThrow(/whole bars counted from 1/)
  })
})

describe('the cut of a render', () => {
  const ramp = (n: number): Stereo => [Float32Array.from({ length: n }, (_, i) => i), Float32Array.from({ length: n }, (_, i) => -i)]

  test('keeps what sounds from the start of the stretch to the end', () => {
    const cut = excerptOf(ramp(1000), 100, { from: 6 })
    expect(cut[0]).toHaveLength(400)
    expect([cut[0][0], cut[0][399], cut[1][0]]).toEqual([600, 999, -600])
  })

  test('plays it again end to end, the same samples', () => {
    const cut = excerptOf(ramp(1000), 100, { from: 6, times: 3 })
    expect(cut[0]).toHaveLength(1200)
    expect([cut[0][0], cut[0][399], cut[0][400], cut[0][800], cut[0][1199]]).toEqual([600, 999, 600, 600, 999])
  })

  test('a start outside the render is held to it, and times under one is once', () => {
    expect(excerptOf(ramp(100), 100, { from: 5 })[0]).toHaveLength(0)
    expect(excerptOf(ramp(100), 100, { from: -1 })[0]).toHaveLength(100)
    expect(excerptOf(ramp(100), 100, { from: 0.5, times: 0 })[0]).toHaveLength(50)
  })
})

describe('the events of a stretch', () => {
  const events = [0, 1, 2, 2.5, 3, 3.5].map((t) => ({ t, dur: 0.5, value: { s: 'bd' } }))

  test('are those that start in it, on its own clock', () => {
    expect(excerptEvents(events, 4, { from: 2 }).map((e) => e.t)).toEqual([0, 0.5, 1, 1.5])
  })

  test('once for each time it plays', () => {
    const twice = excerptEvents(events, 4, { from: 2, times: 2 })
    expect(twice.map((e) => e.t)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5])
    expect(twice[4].value).toEqual({ s: 'bd' })
    // the piece's own events are left as they were
    expect(events[2].t).toBe(2)
  })
})
