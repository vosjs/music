import { describe, expect, test } from 'vitest'
import { ignoredSettings } from '../node/ignored.ts'
import { SampleMap } from '../sounds/samples.ts'
import { SYNTHS, type MixInput } from '../voice/engine.ts'
import { evaluate } from './evaluate.ts'
import { echoOf, HALL, INSTRUMENT_NAMES, PLATE } from './instruments.ts'

const piece = (code: string) => evaluate(`setcpm(120 / 4)\n${code}`)
const buses = (code: string) => piece(code).automation(2)!.buses as Record<number, Record<string, any>>

describe('instrument()', () => {
  test.each(INSTRUMENT_NAMES)("%s: its layers on its own bus, CC0 sounds, and nothing the engine does not read", (name) => {
    const p = piece(`$: instrument('${name}', note('c3 e3'), { orbit: 5 })`), events = p.events(2), mix = p.automation(2) as MixInput
    // the pad is one voice: a listener left the layered one out
    expect(new Set(events.map((e) => e.value.s)).size).toBeGreaterThan(name === 'wide-pad' ? 0 : 1)
    expect(new Set(events.map((e) => e.value.orbit))).toEqual(new Set([5]))
    const map = new SampleMap(() => true).init()
    for (const e of events) if (!SYNTHS.has(e.value.s)) expect(map.resolve(e.value)?.license, e.value.s).toBe('CC0 1.0')
    expect(ignoredSettings({ mix, events })).toEqual([])
  })

  test('what the piece says of the bus wins, whichever is written first, and the rest stays', () => {
    const play = `$: instrument('pluck', note('c4'), { orbit: 5 })`, own = `mix(5, { peakdb: -6, send: { ${HALL}: 0 } })`
    const plain = buses(play)[5]
    for (const code of [`${play}\n${own}`, `${own}\n${play}`]) {
      const b = buses(code)[5]
      expect(b).toEqual({ ...plain, peakdb: -6, [`send:${HALL}`]: 0 })
    }
  })

  test('instruments share the reverbs, and each has an echo that its own bus holds down', () => {
    const b = buses(`$: instrument('pluck', note('c4'), { orbit: 5 })\n$: instrument('lead', note('c4'), { orbit: 6 })`)
    expect(Object.keys(b).map(Number).sort((x, y) => x - y)).toEqual([5, 6, PLATE, HALL, echoOf(5), echoOf(6)])
    expect([b[echoOf(5)].sidechain, b[echoOf(6)].sidechain]).toEqual([5, 6])
  })

  test('space scales what it sends, and 0 leaves the reverbs out', () => {
    const at = (space: number) => buses(`$: instrument('chord-stab', note('c4'), { orbit: 5, space: ${space} })`)
    expect(at(0.5)[5][`send:${PLATE}`]).toBeCloseTo(0.15)
    expect(Object.keys(at(0))).toEqual(['5'])
  })

  test('takes notes as a word, a line or a pattern, and may be played in two places', () => {
    const notes = (n: string) => new Set(piece(`$: instrument('round-bass', ${n}, { orbit: 2 })`).events(2).map((e) => String(e.value.note)))
    expect(notes('"a1 e2"')).toEqual(notes(`note('a1 e2')`))
    expect(() => piece(`$: instrument('lead', "a4", { orbit: 2 })\n$: instrument('lead', "c5", { orbit: 2 })`)).not.toThrow()
  })

  test.each([
    [`instrument('glas-keys', "c4", { orbit: 5 })`, /the instruments are round-bass/],
    [`instrument('toString', "c4", { orbit: 5 })`, /the instruments are/],
    [`instrument('pluck', "c4")`, /needs a bus of its own/],
    [`instrument('pluck', "c4", { orbit: 901 })`, /needs a bus of its own/],
    [`instrument('pluck', "c4", { orbit: 5, gain: 2 })`, /has no gain.*mix\(5/],
    [`instrument('pluck', undefined, { orbit: 5 })`, /needs the notes/],
    [`instrument('pluck', "c4", { orbit: 5, space: -1 })`, /space is a number/],
    [`stack(instrument('pluck', "c4", { orbit: 5 }), instrument('lead', "c4", { orbit: 5 }))`, /both on orbit 5/],
  ])('%s says what is wrong', (code, words) => {
    expect(() => piece(`$: ${code}`)).toThrow(words)
  })
})
