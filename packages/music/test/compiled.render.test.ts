import { afterAll, describe, expect, test } from 'vitest'
import { db, rms } from '../src/node/measure.ts'
import { closeBrowser, renderEvents, SOUNDS } from './helpers/render.ts'

// The compiled voice against the node graph it stands in for: the same notes both ways. The graph is rendered
// with its voices silent before their notes (quietBefore), which the compiled voice always is.
describe.skipIf(!SOUNDS)('compiled voices', () => {
  afterAll(async () => { await closeBrowser() })
  const sr = 48000
  const stack = { s: 'supersaw', unison: 7, detune: 0.3, spread: 0.7, sawpan: 'even', attack: 0.01, decay: 0.3, sustain: 0.7, release: 0.3, cutoff: 3000, hcutoff: 120, gain: 0.8 }
  const both = async (events: any[], seconds: number) => {
    const out = []
    for (const compiled of [false, true]) out.push((await renderEvents(events, { seconds, cps: 0.5, seed: 1, compiled, quietBefore: true })).audio)
    return out
  }
  const nullDb = (a: Float32Array, b: Float32Array, from: number, to: number) => {
    const d = new Float32Array(to)
    for (let i = from; i < to; i++) d[i] = a[i] - b[i]
    return db(rms(d, from, to)) - db(rms(a, from, to))
  }

  test('a note is at the graph\'s level on both sides, on time, and close to it sample for sample', async () => {
    for (const value of [{ ...stack, note: 'a3' }, { ...stack, note: 'a2', cutoff: 400, lpenv: 4, lpdecay: 0.25, lpsustain: 0.2, resonance: 8, hcutoff: undefined },
      { s: 'supersaw', note: 'a3', unison: 1, analog: 0, vcasat: 0, attack: 0.005, decay: 0.1, sustain: 1, release: 0.05, gain: 0.8 }]) {
      const [graph, compiled] = await both([{ t: 0.25, dur: 1, value }], 2)
      const a = Math.round(0.4 * sr), b = Math.round(1.2 * sr)
      for (const ch of [0, 1]) expect(Math.abs(db(rms(compiled[ch], a, b)) - db(rms(graph[ch], a, b)))).toBeLessThan(0.05)
      expect(nullDb(graph[0], compiled[0], a, b)).toBeLessThan(-25)
      const onset = (x: Float32Array) => { for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > 1e-4) return i; return -1 }
      expect(Math.abs(onset(compiled[0]) - onset(graph[0]))).toBeLessThan(8)
      expect(rms(compiled[0], 0, Math.round(0.24 * sr))).toBe(0)
    }
  })

  test('chords in a row stay close to the graph, window after window', async () => {
    const events = [0.25, 1.25, 2.25].flatMap((t) => [57, 60, 64].map((m) => ({ t, dur: 0.6, value: { ...stack, note: m } })))
    const [graph, compiled] = await both(events, 3.5)
    for (const t of [0.25, 1.25, 2.25]) expect(nullDb(graph[0], compiled[0], Math.round((t + 0.05) * sr), Math.round((t + 0.35) * sr))).toBeLessThan(-20)
  })

  test('a render with compiled voices is the same render twice', async () => {
    const events = [0.1, 0.6, 1.1].flatMap((t, k) => [45, 52, 57, 60].map((m) => ({ t, dur: 0.4, value: { ...stack, note: m + k, room: 0.2, orbit: 2 } })))
    const run = async () => (await renderEvents(events, { seconds: 2.5, cps: 0.5, seed: 1, compiled: true })).audio
    const a = await run(), b = await run()
    expect(Buffer.from(a[0].buffer).equals(Buffer.from(b[0].buffer))).toBe(true)
    expect(Buffer.from(a[1].buffer).equals(Buffer.from(b[1].buffer))).toBe(true)
  })

  test('a note the kernel does not play is the graph\'s note, and the other voices are untouched', async () => {
    // a triangle and a supersaw with a vibrato: neither is compiled, so the switch changes nothing
    const events = [{ t: 0.1, dur: 0.5, value: { s: 'triangle', note: 'c4' } }, { t: 0.3, dur: 0.5, value: { ...stack, note: 'e3', vib: 5 } }]
    const [graph, compiled] = await both(events, 1.5)
    expect(Buffer.from(graph[0].buffer).equals(Buffer.from(compiled[0].buffer))).toBe(true)
  })
})
