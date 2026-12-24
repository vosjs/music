// A piece's sounding events as data, read from its events.
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { pieceFacts } from './facts.ts'
import { soundingEvents } from './sounding.ts'

const piece = (name: string) => readFileSync(new URL(`../../test/golden/pieces/${name}.js`, import.meta.url), 'utf8')

describe('soundingEvents', () => {
  const s = soundingEvents(piece('x8-disco-funk'), 48)

  test('the length and the bar are the piece’s own', () => {
    expect(s).toMatchObject({ version: 1, seconds: 48, bar: 2 })
    expect(s.bar).toBe(pieceFacts(piece('x8-disco-funk'), 48).bar)
  })

  test('the layers run from the drums to the lead, each with the sounds it plays', () => {
    const roles = s.layers.map((l) => l.role)
    expect(roles[0]).toBe('kick')
    expect(roles).toContain('bass')
    const order = ['kick', 'snare', 'hat', 'perc', 'drums', 'bass', 'chords', 'pad', 'arp', 'lead', 'fx']
    expect([...roles].sort((a, b) => order.indexOf(a) - order.indexOf(b))).toEqual(roles)
    for (const l of s.layers) expect(l.sounds.length).toBeGreaterThan(0)
    expect(s.layers.find((l) => l.role === 'bass')!.pitched).toBe(true)
    expect(s.layers.find((l) => l.role === 'kick')!.pitched).toBe(false)
  })

  test('every event starts inside the length, in order, on a layer that exists', () => {
    expect(s.events.length).toBeGreaterThan(1000)
    let last = 0
    for (const [t, d, layer, pitch, level] of s.events) {
      expect(t).toBeGreaterThanOrEqual(last)
      expect(t).toBeLessThan(48)
      expect(d).toBeGreaterThan(0)
      expect(s.layers[layer]).toBeDefined()
      expect(level).toBeGreaterThan(0)
      if (!s.layers[layer].pitched) expect(pitch).toBeNull()
      last = t
    }
  })

  test('a pitched layer’s events carry MIDI pitches, and the bass sits under the rest', () => {
    const of = (role: string) => s.events.filter((e) => s.layers[e[2]].role === role).map((e) => e[3]!)
    const bass = of('bass')
    expect(bass.every((p) => Number.isFinite(p) && p > 20 && p < 70)).toBe(true)
    const top = s.events.filter((e) => s.layers[e[2]].pitched && s.layers[e[2]].role !== 'bass').map((e) => e[3]!)
    expect(Math.min(...bass)).toBeLessThan(Math.min(...top))
  })

  test('a shorter read holds the same events up to its end', () => {
    const half = soundingEvents(piece('x8-disco-funk'), 24)
    expect(half.events.length).toBeLessThan(s.events.length)
    expect(half.events.every((e) => e[0] < 24)).toBe(true)
  })
})

describe('sounding groove', () => {
  const score = 'setcpm(30)\n$: s("hh*16").velocity(.8).groove("mpc16:58").groovevel([1,.5])'
  test('reports audible onsets and dynamics and omits events pushed past the end', () => {
    const events = soundingEvents(score, 1).events
    expect(events[1][0]).toBeCloseTo(.145, 5)
    expect(events[1][4]).toBeCloseTo(.4)
    expect(soundingEvents(score, .135).events).toHaveLength(1)
    expect(events[2][0]).toBe(.25)
  })
  test('seeded offsets are repeatable and follow the render seed', () => {
    const code = score + '.groovehuman(4)'
    expect(soundingEvents(code, 1)).toEqual(soundingEvents(code, 1, 1))
    expect(soundingEvents(code, 1)).not.toEqual(soundingEvents(code, 1, 2))
  })
})

describe('a reverse swell', () => {
  // a bar is 2 s; the chord is written on bar 3 (4 s) and swells for 1.5 s, so it is heard from 2.5 s to 4 s
  const code = 'setcps(0.5)\n$: s("bd*4").bank("vosclean")\n$: note("<~ ~ [c4,e4,g4] ~>").s("sawtooth").room(0.8).dry(0).swell(1.5)'
  test('stands where it is heard: the seconds that end where its note is written', () => {
    const s = soundingEvents(code, 8)
    const layer = s.layers.findIndex((l) => l.sounds.includes('sawtooth'))
    const chord = s.events.filter((e) => e[2] === layer)
    expect(chord).toHaveLength(3)
    for (const e of chord) { expect(e[0]).toBe(2.5); expect(e[1]).toBe(1.5) }
  })
  test('the notes that play forward are where they were', () => {
    const plain = soundingEvents(code.replace('.swell(1.5)', ''), 8)
    const s = soundingEvents(code, 8)
    const kicks = (x: typeof s) => x.events.filter((e) => x.layers[e[2]].sounds.includes('bd')).map((e) => [e[0], e[1]])
    expect(kicks(s)).toEqual(kicks(plain))
  })
})
