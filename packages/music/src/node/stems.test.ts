// Which part an event comes from, and how parts are grouped into stems. No render: the audio side is
// test/stems.render.test.ts.
import { describe, expect, test } from 'vitest'
import { evaluate } from '../pattern/index.ts'
import { peakDb, planStems, pool, sideBySide, stemResidualDb, type StemPart } from './stems.ts'

const CODE = `setcpm(120/4)
// part: kick
$: s("bd*4").bank("tr909")
$: s("~ sd ~ sd")   // part: snare
const bassline = note("c2 c2 eb2 g2").s("sawtooth").lpf(400).orbit(2)
$: bassline
// some words about the chords

$: note("<[c4,eb4,g4] [bb3,d4,f4]>").s("triangle").orbit(3).room(0.4)
$: note("c5 eb5 g5 bb5").s("sine").orbit(3)
`
const SOUND_OF_PART = ['bd', 'sd', 'sawtooth', 'triangle', 'sine']

describe('the part of an event', () => {
  test('eventParts runs beside events: one part for every event, in the same order', () => {
    const piece = evaluate(CODE)
    for (const seconds of [2, 8, 13.3]) {
      const events = piece.events(seconds), parts = piece.eventParts(seconds)
      expect(parts).toHaveLength(events.length)
      events.forEach((e, i) => expect(e.value.s, `event ${i} at ${e.t}`).toBe(SOUND_OF_PART[parts[i]]))
    }
  })
  test('events stay what they were: nothing about the part is written into them', () => {
    const piece = evaluate(CODE)
    for (const e of piece.events(8)) {
      expect(Object.keys(e).sort()).toEqual(['dur', 't', 'value'])
      expect(Object.keys(e.value).some((k) => /part/i.test(k))).toBe(false)
    }
  })
  test('partInfo names the line of every `$:` and the name of a `// part:` comment on it or just above', () => {
    expect(evaluate(CODE).partInfo).toEqual([
      { line: 3, label: 'kick' }, { line: 4, label: 'snare' }, { line: 6, label: undefined }, { line: 9, label: undefined }, { line: 10, label: undefined },
    ])
  })
  test('hush() drops the parts before it, and the parts that are left keep their own lines', () => {
    const piece = evaluate(`$: s("bd*2")\nhush()\n$: s("hh*4")\n// part: tail\n$: s("cp")`)
    expect(piece.partInfo).toEqual([{ line: 3, label: undefined }, { line: 5, label: 'tail' }])
    const events = piece.events(2), parts = piece.eventParts(2)
    expect(events.map((e) => e.value.s)).toEqual(parts.map((p) => ['hh', 'cp'][p]))
  })
})

describe('stems from parts', () => {
  const names = (p: StemPart[]) => p.map((x) => x.name)
  test('a part is named by its comment, else the name it is built on, else its sound', () => {
    const { parts } = planStems(CODE, 8)
    expect(names(parts)).toEqual(['kick', 'snare', 'bassline', 'triangle', 'sine'])
    expect(parts.map((p) => p.line)).toEqual([3, 4, 6, 9, 10])
    expect(parts.map((p) => p.orbits)).toEqual([[1], [1], [2], [3], [3]])
    expect(parts.reduce((n, p) => n + p.events, 0)).toBe(evaluate(CODE).events(8).length)
  })
  test('groups: drums, bass and everything else, in that order', () => {
    const plan = planStems(CODE, 8, 'groups')
    expect(plan.names).toEqual(['drums', 'bass', 'other'])
    expect(plan.parts.map((p) => p.role)).toEqual(['drums', 'drums', 'bass', 'chords', 'lead'])
    plan.events.forEach((e, i) => expect(plan.stemOf[i]).toBe({ bd: 'drums', sd: 'drums', sawtooth: 'bass' }[e.value.s as string] ?? 'other'))
  })
  test('a note written as a number in text, fractions included, is planned like any other', () => {
    // a sample pitched between two semitones is written this way (line() takes its notes as text); the
    // engine plays the number
    const code = `setcpm(120/4)
$: s("bd*4")
$: line([[1, 0, 4, (36).toFixed(2), 0.9], [1, 4, 4, (34.8).toFixed(2), 0.9], [1, 8, 8, '31.25', 0.9]], { bars: 1 }).s("sawtooth").lpf(400)   // part: bass
$: note("<[c4,eb4,g4] [bb3,d4,f4]>").s("triangle")
`
    const plan = planStems(code, 8, 'groups')
    expect(plan.names).toEqual(['drums', 'bass', 'other'])
    expect(names(plan.parts)).toEqual(['bd', 'bass', 'triangle'])
    expect(plan.parts.map((p) => p.role)).toEqual(['drums', 'bass', 'chords'])
  })
  test('a role named for a part moves it to that stem', () => {
    const plan = planStems(CODE, 8, 'groups', { sine: 'drums', snare: 'lead' })
    plan.events.forEach((e, i) => expect(plan.stemOf[i], e.value.s).toBe({ bd: 'drums', sine: 'drums', sawtooth: 'bass' }[e.value.s as string] ?? 'other'))
  })
  test('parts: one stem per `$:`, numbered in the order they are written', () => {
    const plan = planStems(CODE, 8, 'parts')
    expect(plan.names).toEqual(['1-kick', '2-snare', '3-bassline', '4-triangle', '5-sine'])
    plan.events.forEach((e, i) => expect(plan.stemOf[i]).toBe(plan.names[SOUND_OF_PART.indexOf(e.value.s)]))
  })
  test('orbits: one stem per bus, by the bus each event goes to', () => {
    const plan = planStems(CODE, 8, 'orbits')
    expect(plan.names).toEqual(['orbit-1', 'orbit-2', 'orbit-3'])
    plan.events.forEach((e, i) => expect(plan.stemOf[i]).toBe(`orbit-${e.value.orbit ?? 1}`))
  })
  test('a function names the stem of a part, and a part it does not name is in none', () => {
    const plan = planStems(CODE, 8, (p) => (p.role === 'drums' ? null : p.orbits.includes(3) ? 'keys and lead' : 'low'))
    expect(plan.names).toEqual(['low', 'keys-and-lead'])
    plan.events.forEach((e, i) => expect(plan.stemOf[i]).toBe({ bd: null, sd: null, sawtooth: 'low' }[e.value.s as string] === undefined ? 'keys-and-lead' : { bd: null, sd: null, sawtooth: 'low' }[e.value.s as string]))
  })
  test('every stem of a grouping together holds every event once', () => {
    for (const by of ['groups', 'parts', 'orbits'] as const) {
      const plan = planStems(CODE, 8, by)
      expect(plan.stemOf.every((s) => s !== null && plan.names.includes(s)), by).toBe(true)
    }
  })
})

describe('adding stems up', () => {
  const buf = (f: (i: number) => number) => Float32Array.from({ length: 1000 }, (_, i) => f(i))
  test('stems that sum to the mix leave nothing; a missing share is measured against the mix', () => {
    const a = buf((i) => Math.sin(i / 7)), b = buf((i) => 0.1 * Math.sin(i / 3))
    const mix = a.map((v, i) => v + b[i])
    expect(stemResidualDb([mix, mix], [[a, a], [b, b]])).toBeLessThan(-130)
    // with the second stem at half level, half of it is missing: its level re the mix, less 6 dB
    const half = b.map((v) => v / 2)
    const energy = (x: Float32Array) => x.reduce((s, v) => s + v * v, 0)
    const want = 10 * Math.log10(energy(half) / energy(mix))
    expect(stemResidualDb([mix, mix], [[a, a], [half, half]])).toBeCloseTo(want, 3)
  })
  test('peakDb', () => {
    expect(peakDb([buf(() => 0), buf(() => 0)])).toBe(-Infinity)
    expect(peakDb([buf((i) => (i === 5 ? -0.5 : 0.1)), buf(() => 0)])).toBeCloseTo(-6.02, 2)
  })
})

describe('the renders of a stem run', () => {
  test('run side by side, give their results in order, and say how many are done as each ends', async () => {
    const said: [number, number][] = []
    let running = 0, most = 0
    const job = (value: number, ms: number) => async () => {
      most = Math.max(most, ++running)
      await new Promise((r) => setTimeout(r, ms))
      running--
      return value
    }
    const out = await pool([job(1, 30), job(2, 5), job(3, 5), job(4, 5), job(5, 5)], 2, (done, total) => said.push([done, total]))
    expect(out).toEqual([1, 2, 3, 4, 5])
    expect(most).toBe(2)
    expect(said).toEqual([[1, 5], [2, 5], [3, 5], [4, 5], [5, 5]])
  })
})

describe('how many renders run at once', () => {
  test('follows the cores: two left over, never fewer than 4 at once, never more than 16', () => {
    expect([1, 4, 6, 8, 12, 18, 64].map((cores) => sideBySide(cores))).toEqual([4, 4, 4, 6, 10, 16, 16])
  })
  test('is a whole number on this machine', () => {
    expect(Number.isInteger(sideBySide())).toBe(true)
    expect(sideBySide()).toBeGreaterThanOrEqual(4)
  })
})
