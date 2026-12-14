// The section stacker as an event rewrite: what section(n) turns one note into. No render: the audio side is
// test/trailer.render.test.ts.
import { describe, expect, test } from 'vitest'
import { evaluate } from '../pattern/index.ts'
import { SECTION_DEFAULTS, sectionCopies, sectionSize } from './section.ts'

const ev = (value: Record<string, any>, t = 1) => ({ t, dur: 0.5, value })

describe('section(n)', () => {
  test('section(1), or none, is the event itself', () => {
    for (const v of [{ s: 'sawtooth', note: 48 }, { s: 'sawtooth', note: 48, section: 1 }, { s: 'horn', section: 'x' }]) {
      const e = ev(v)
      const out = sectionCopies(e, false, 1)
      expect(out).toHaveLength(1)
      expect(out[0]).toBe(e)
    }
  })

  test('n copies, each a little off in pitch, late and apart, at 1/sqrt(n) the level', () => {
    const out = sectionCopies(ev({ s: 'sawtooth', note: 'c3', section: 4 }), false, 1)
    expect(out).toHaveLength(4)
    for (const c of out) expect(c.sec).toBeCloseTo(0.5, 12)
    // copy 0 on time, the others late by up to sectime
    expect(out[0].t).toBe(1)
    for (const c of out.slice(1)) { expect(c.t).toBeGreaterThan(1); expect(c.t).toBeLessThanOrEqual(1 + SECTION_DEFAULTS.sectime / 1000) }
    // pitch: centred on c3 (48), each within the spread
    const notes = out.map((c) => c.value.note as number)
    expect(notes.reduce((a, b) => a + b, 0) / 4).toBeCloseTo(48, 9)
    for (const m of notes) expect(Math.abs(m - 48)).toBeLessThanOrEqual((2 * SECTION_DEFAULTS.secspread) / 100)
    // place: evenly over the width (secpan 0.5: half the field, -0.5 to 0.5 as a balance); the note's pan untouched
    expect(out.map((c) => c.secbal ?? 0).sort((a, b) => a - b)).toEqual([-0.5, -0.5 / 3, 0.5 / 3, 0.5].map((x) => expect.closeTo(x, 9)))
    expect(out.every((c) => c.value.pan === undefined)).toBe(true)
  })

  test('a sampled sound moves by speed, a synth by note or freq', () => {
    const s = sectionCopies(ev({ s: 'horn_stac', note: 'c3', section: 3, speed: 2 }), true, 1)
    expect(s.map((c) => c.value.note)).toEqual(['c3', 'c3', 'c3'])
    for (const c of s) expect(Math.abs(Math.log2(c.value.speed / 2) * 1200)).toBeLessThanOrEqual(16)
    const f = sectionCopies(ev({ s: 'sine', freq: 440, section: 2 }), false, 1)
    expect(f[0].value.freq * f[1].value.freq).toBeCloseTo(440 * 440, 6)
  })

  test('the same note gets the same copies every time; the seed changes them', () => {
    const a = sectionCopies(ev({ s: 'sawtooth', note: 50, section: 3 }), false, 1)
    const b = sectionCopies(ev({ s: 'sawtooth', note: 50, section: 3 }), false, 1)
    const c = sectionCopies(ev({ s: 'sawtooth', note: 50, section: 3 }), false, 2)
    expect(b).toEqual(a)
    expect(c).not.toEqual(a)
  })

  test('secspread, sectime and secpan set the spread; copies keep their own mono chain and choke group', () => {
    const out = sectionCopies(ev({ s: 'sawtooth', note: 50, section: 2, secspread: 0, sectime: 0, secpan: 0, cut: 1, mono: 1 }), false, 1)
    expect(out.map((c) => [c.t, c.value.note, c.secbal])).toEqual([[1, 50, undefined], [1, 50, undefined]])
    expect(out.map((c) => [c.value.cut, c.value.mono])).toEqual([[1, 1], ['1~1', '1~1']])
  })

  test('the controls are pattern methods; n is held to 1..16', () => {
    const [e] = evaluate('$: note("c3").s("horn_stac").section(6).secspread(10).sectime(20).secpan(0.8)').events(1)
    expect(e.value).toMatchObject({ section: 6, secspread: 10, sectime: 20, secpan: 0.8 })
    expect(sectionSize({ section: 40 })).toBe(16)
    expect(sectionSize({ section: 0 })).toBe(1)
  })
})
