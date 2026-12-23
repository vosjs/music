// Matching a sound, without a browser: what the notes mean, how far two sounds are, and the search.
import { describe, expect, test } from 'vitest'
import { besideEachOther } from '../cli/match.ts'
import { main } from '../cli/main.ts'
import type { Stereo } from '../master/loudness.ts'
import { evaluate } from '../pattern/index.ts'
import { pieceOf, type MatchNote } from './match.ts'
import { choiceAt, choiceCount, extrasOf, hintsOf, KINDS, lanesOf, pointFrom, settingsOf, type Table } from './patch.ts'
import { midiOf, parseNotes, stretchOf } from './recording.ts'
import { distance, fingerprint, harmonicsOf, verdictOf } from './score.ts'
import { eigen, randomFrom, Search } from './search.ts'

const SR = 48000
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12)
/** a note of so many harmonics, falling away, `lead` seconds after silence */
const tone = (midi: number, seconds: number, partials = [1, 0.5, 0.25], fall = 3, lead = 0): Stereo => {
  const x = new Float32Array(Math.round(seconds * SR))
  for (let i = Math.round(lead * SR); i < x.length; i++) { const t = i / SR - lead; x[i] = 0.3 * Math.exp(-fall * t) * partials.reduce((s, a, k) => s + a * Math.sin(2 * Math.PI * hz(midi) * (k + 1) * t), 0) }
  return [x, x.slice()]
}
const turned = (a: Stereo, g: number): Stereo => a.map((c) => c.map((x) => x * g)) as Stereo
const table: Table = { frames: [[1, 0.5], [1, 0.2]], under: false }

describe('the notes', () => {
  test('names and numbers', () => {
    expect(['c4', 'C#4', 'bb2', 'fs3', '60', 'c-1'].map(midiOf)).toEqual([60, 61, 46, 54, 60, 0])
    expect(['h4', 'c', '', '200', 'c4x'].map(midiOf)).toEqual([null, null, null, null, null])
  })
  test('a chord, or a phrase with its times', () => {
    expect(parseNotes('c3 eb3, g3')).toEqual({ chord: [48, 51, 55] })
    expect(parseNotes('[[0, 0.4, "c3 g3", 0.9], [0.5, 0.4, 51]]')).toEqual({ notes: [[0, 0.4, 48, 0.9], [0, 0.4, 55, 0.9], [0.5, 0.4, 51, 1]] })
  })
  test.each([['h9', /"h9" is not a note/], ['  ', /no notes/], ['[]', /no notes/], ['[[0, 0, "c4"]]', /is not a note/], ['[[0, 1, "c4", 7]]', /velocity/], ['[[0, 1, 200]]', /"200" is not a note/]])('%s says what is wrong', (said, why) => {
    expect(() => parseNotes(said)).toThrow(why)
  })
  test('a chord starts where the sound does and is held until it has died away, or as long as is said', () => {
    const rec = tone(60, 3, [1], 6, 0.5), h = stretchOf(rec, { chord: [60] }, 2)
    expect(h.audio[0]).toHaveLength(2 * SR)
    // e^(-6t) is 40 dB down after 0.77 s
    expect(h.notes).toEqual([[0, expect.closeTo(0.77, 1), 60, 1]])
    expect(stretchOf(rec, { chord: [60] }, 2, 0.3).notes[0][1]).toBe(0.3)
  })
  test('a phrase keeps the recording\'s own clock, and only the notes in the stretch', () => {
    const notes: MatchNote[] = [[0.5, 0.2, 60, 1], [2.5, 0.2, 62, 1]]
    expect(stretchOf(tone(60, 3), { notes }, 2).notes).toEqual([notes[0]])
    expect(() => stretchOf(tone(60, 3), { notes: [notes[1]] }, 2)).toThrow(/no note starts/)
  })
  test('silence is refused', () => { expect(() => stretchOf([new Float32Array(SR), new Float32Array(SR)], { chord: [60] }, 1)).toThrow(/silent/) })
})

describe('how far two sounds are', () => {
  const a = fingerprint(tone(57, 1), SR)
  test('nothing for the same sound, and a change of level is no distance', () => {
    expect(distance(a, a).cost).toBe(0)
    const d = distance(a, fingerprint(turned(tone(57, 1), 0.25), SR))
    expect(d.tone).toBeLessThan(0.05)
    expect(d.gainDb).toBeCloseTo(12.04, 1)
  })
  test('grows as the tone moves away, and reads the shape and the width beside it', () => {
    const at = (x: Stereo) => distance(a, fingerprint(x, SR))
    const near = at(tone(57, 1, [1, 0.4, 0.25])), far = at(tone(57, 1, [1, 0.05, 0.9, 0.8, 0.7]))
    expect(near.tone).toBeGreaterThan(0)
    expect(far.tone).toBeGreaterThan(2 * near.tone)
    expect(at(tone(57, 1, undefined, 12)).shape).toBeGreaterThan(5)
    const wide = tone(57, 1); wide[1] = wide[1].map((x) => -x)
    expect(at(wide).width).toBeCloseTo(1, 2)
  })
  test('silence is far from everything', () => { expect(distance(a, fingerprint([new Float32Array(SR), new Float32Array(SR)], SR)).cost).toBe(99) })
  test('the verdict', () => { expect([3, 5.54, 5.56, 8, 8.1].map(verdictOf)).toEqual(['close', 'close', 'near', 'near', 'poor']) })
})

describe('the harmonics of a recording', () => {
  test('are the ones it was made of', () => {
    const { frames, under } = harmonicsOf(tone(57, 1, [1, 0.5, 0, 0.25], 0), SR, () => [57], 0.8, 3)
    expect(under).toBe(false)
    expect(frames).toHaveLength(3)
    for (const f of frames) { expect(f).toHaveLength(48); [1, 0.5, 0, 0.25].forEach((x, i) => expect(f[i]).toBeCloseTo(x, 1)) }
  })
  test('are read from an octave under the note when the sound has one there', () => {
    const { frames, under } = harmonicsOf(tone(45, 1, [0.6, 1, 0.3], 0), SR, () => [57], 0.8, 3)
    expect(under).toBe(true)
    expect(frames[1][0]).toBeCloseTo(0.6, 1)
  })
})

describe('a patch', () => {
  const hints = hintsOf(fingerprint(tone(57, 2, undefined, 3), SR), 1.5)
  test('what the recording says of itself: no slow attack, a fall of 12 dB in about half a second', () => {
    expect(hints.attack).toBeLessThan(0.02)
    expect(hints.decay).toBeCloseTo(0.46, 1)
    expect(hints.sustain).toBeLessThan(0.05)
  })
  test.each(KINDS)('any point of a %s is code the engine has every setting of', (kind) => {
    const random = randomFrom(3), notes: MatchNote[] = [[0, 0.5, 48, 1], [1.25, 0.5, 55, 0.5]]
    for (let i = 0; i < 40; i++) {
      const point = i % 2 ? pointFrom(kind, hints, random) : settingsOf(kind).map(() => (i === 0 ? 0 : i === 2 ? 1 : random()))
      expect(choiceAt(kind, point)).toBeLessThan(choiceCount(kind))
      const lanes = lanesOf(kind, point, table), code = pieceOf(lanes, notes, 2), events = evaluate(code).events(3)
      expect(code).not.toMatch(/NaN|undefined|Infinity/)
      expect(events).toHaveLength(lanes.length * 2)
      expect([...new Set(events.map((e) => e.t))]).toEqual([0, 1.25])
    }
  })
})

describe('the parts a patch can do without', () => {
  test.each([['synth', 1], ['fm', 1], ['wavetable', 1]] as const)('left out, a %s is %i lane with no noise and no space', (kind, count) => {
    const point = settingsOf(kind).map(() => 0.9)
    expect(lanesOf(kind, point, table).join()).toMatch(/pink.*room|room.*pink/)
    for (const e of extrasOf(kind)) point[e] = 0
    const lanes = lanesOf(kind, point, table)
    expect(lanes).toHaveLength(count)
    expect(lanes[0]).not.toMatch(/pink|room|chorus|\.pan\(/)
  })
})

describe('the search', () => {
  test('eigenvectors rebuild the matrix', () => {
    const M = [[4, 1, 0.5], [1, 3, 0.2], [0.5, 0.2, 2]], { values, vectors: V } = eigen(M)
    M.forEach((r, i) => r.forEach((x, j) => expect(values.reduce((s, v, k) => s + V[i][k] * v * V[j][k], 0)).toBeCloseTo(x, 9)))
  })
  test('walks down a narrow valley, and leaves a held choice where it was', async () => {
    const want = [0.7, 0.2, 0.55, 0.4], seen: number[] = []
    const cost = (x: number[]) => 100 * (x[0] - want[0] + x[1] - want[1]) ** 2 + 5 * want.reduce((s, w, i) => s + (x[i] - w) ** 2, 0)
    const at = [0.1, 0.9, 0.1, 0.9, 0.35], s = new Search({ cost: cost(at), at }, [4], randomFrom(1))
    for (let k = 0; k < 60; k++) await s.round(async (ps) => { for (const p of ps) { seen.push(p[4]); for (const x of p) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(1) } } return ps.map(cost) })
    expect(s.best.cost).toBeLessThan(1e-3)
    expect(new Set(seen)).toEqual(new Set([0.35]))
  })
  test('the same seed walks the same way', async () => {
    const run = async () => { const s = new Search({ cost: 9, at: [0.5, 0.5] }, [], randomFrom(7)); for (let k = 0; k < 5; k++) await s.round(async (ps) => ps.map((p) => p[0] + p[1])); return s.best }
    expect(await run()).toEqual(await run())
  })
})

describe('the command', () => {
  test.each([[[]], [['a.wav', 'b.js']], [['a.wav', 'b.js', '--notes', 'c4', '--check', 'c.wav']], [['a.wav', 'b.js', '--notes', 'c4', '--kind', 'drum']], [['a.wav', 'b.js', '--notes', 'c4', '--seconds', '60']], [['a.wav', 'b.js', '--notes', 'c4', '--loud']]])('%j is not understood', async (args) => {
    const err: string[] = [], was = console.error
    console.error = (m) => { err.push(String(m)) }
    try { expect(await main(['match', ...args])).toBe(2) } finally { console.error = was }
    expect(err.join('\n')).toContain('usage: vos-music match')
  })
  test('the comparison is the recording, a breath, the match, and never over full scale', () => {
    const a = turned(tone(57, 0.5), 5), out = besideEachOther([[a, a], [a, a]], SR)
    expect(out[0].length / SR).toBeCloseTo(4 * 0.5 + 2 * 0.5 + 1.1, 3)
    expect(Math.max(...out.map((c) => c.reduce((m, x) => Math.max(m, Math.abs(x)), 0)))).toBeCloseTo(0.89, 3)
  })
})
