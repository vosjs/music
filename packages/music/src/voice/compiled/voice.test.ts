import { describe, expect, test } from 'vitest'
import { rcEnvAt } from '../params.ts'
import { KERNEL_WASM } from './kernel.wasm.ts'
import { compilable, groupKey, sawScale, V, VoiceBatch, type CompiledHost } from './voice.ts'

const note = (value: Record<string, any>, more: Record<string, any> = {}) => ({ t: 1, dur: 0.5, value: { s: 'supersaw', note: 'a3', ...value }, ...more })
const none = () => false

/** a host with no tolerance, no drift and every saw at phase 0 and full level: the law alone */
const host: CompiledHost = {
  sr: 48000, vname: 'vos', seed: 1, cal: { oscLevel: 0.3, gain: 0.8, lpq: 1, hpq: 1, fenv: [0.005, 0.14, 0, 0.1] },
  downstream: () => 0, saw: () => ({ phase: 0, level: 1 }), phase: () => 0,
  tolerance: () => ({ key: 1, cents: [0, 0, 0, 0, 0, 0, 0, 0], cut: 1, env: 1, lvl: 0 }), drift: () => 0,
  side: (i) => (i % 2 === 0 ? 1 : -1),
  filterCurve: (base) => ({ curve: new Float32Array(16).fill(base), len: 1 }),
}

/** the kernel as the worklet runs it, in this process */
function kernel(batch: VoiceBatch) {
  const o = batch.options(), Q = 128, N = 256, BUS = 64 + N + 4
  const firAt = 0, busAt = firAt + 68 * 4, scratchAt = busAt + 2 * BUS * 4, outAt = scratchAt + 5 * N * 4
  const recAt = outAt + 2 * Q * 4, poolAt = recAt + o.records.length * 4, end = poolAt + Math.max(1, o.pool.length) * 4
  const memory = new WebAssembly.Memory({ initial: Math.ceil(end / 65536) })
  const x = new WebAssembly.Instance(new WebAssembly.Module(Buffer.from(KERNEL_WASM, 'base64')), { env: { __linear_memory: memory } }).exports as any
  // (a single tap of 1 at the newest sample: the bus as it is, every other sample of it)
  new Float32Array(memory.buffer, firAt, 68)[64] = 1
  new Int32Array(memory.buffer, recAt, o.records.length).set(o.records)
  new Float32Array(memory.buffer, poolAt, o.pool.length).set(o.pool)
  const outL = new Float32Array(memory.buffer, outAt, Q), outR = new Float32Array(memory.buffer, outAt + Q * 4, Q)
  return {
    words: x.words() as number,
    run(quanta: number) {
      const L = new Float32Array(quanta * Q), R = new Float32Array(quanta * Q)
      let alive = 0
      for (let q = 0; q < quanta; q++) {
        alive = x.process(recAt, batch.count, poolAt, busAt, scratchAt, firAt, outAt, outAt + Q * 4, q * N, 96000)
        L.set(outL, q * Q); R.set(outR, q * Q)
      }
      return { L, R, alive }
    },
  }
}

describe('compiled voices', () => {
  test('the record the engine writes is the record the kernel reads', () => {
    const b = new VoiceBatch()
    b.add(note({}), 0, host)
    expect(kernel(b).words).toBe(V.WORDS)
  })

  test('the kernel plays the supersaw as pieces write it, and leaves the rest to the graph', () => {
    expect(compilable(note({ unison: 7, detune: 0.3, spread: 0.8, sawpan: 'even', attack: 0.01, decay: 0.3, sustain: 0.7, release: 0.2, cutoff: 900, lpenv: 3,
      lpdecay: 0.2, lpsustain: 0.2, resonance: 4, hcutoff: 160, gain: 0.6, velocity: 0.7, veltone: 0.4, clip: 1, room: 0.2, roomtype: 'plate', orbit: 2,
      bend: { lane: [0, 1, 2], dt: 0.01 } }), 'vos', none)).toBe(true)
    // another sound, a control the kernel does not read, a lane where it reads a value
    expect(compilable(note({ s: 'sawtooth' }), 'vos', none)).toBe(false)
    expect(compilable(note({ vib: 5 }), 'vos', none)).toBe(false)
    expect(compilable(note({ cutoff: { lane: [400, 800], dt: 0.1 } }), 'vos', none)).toBe(false)
    // straight-line envelopes, a warmth past the kernel's range, a filter model, a note tied into a mono line
    expect(compilable(note({}), 'plain', none)).toBe(false)
    expect(compilable(note({ vcasat: 0.5 }), 'vos', none)).toBe(false)
    expect(compilable(note({ ftype: 'ladder' }), 'vos', (f) => f === 'ladder')).toBe(false)
    expect(compilable(note({}, { stealAt: 1.2 }), 'vos', none)).toBe(false)
    // a control read from the event list before any voice is built does not keep a note from the kernel
    expect(compilable(note({ groove: [0, 0.1], duckorbit: 2 }), 'vos', none)).toBe(true)
  })

  test('notes share the nodes after the voice only when everything after the voice agrees', () => {
    expect(groupKey(note({ room: 0.2, cutoff: 500 }))).toBe(groupKey(note({ room: 0.2, cutoff: 900, note: 'c4' })))
    expect(groupKey(note({ room: 0.2 }))).not.toBe(groupKey(note({ room: 0.3 })))
    expect(groupKey(note({ orbit: 2 }))).not.toBe(groupKey(note({ orbit: 3 })))
    expect(groupKey(note({}))).not.toBe(groupKey(note({}, { mute: true })))
    expect(groupKey(note({}, { stem: 0 }))).not.toBe(groupKey(note({}, { stem: 1 })))
  })

  test('the level the browser gives a saw of the graph runs from 0.85 to 0.97 with its phase', () => {
    // (phases a golden-ratio step apart, so the step falls everywhere between two points of the table)
    const scales = Array.from({ length: 64 }, (_, i) => sawScale((i * 0.6180339887 * 2 * Math.PI) % (2 * Math.PI)))
    expect(Math.min(...scales)).toBeGreaterThan(0.84)
    expect(Math.max(...scales)).toBeLessThan(0.98)
    expect(Math.max(...scales) - Math.min(...scales)).toBeGreaterThan(0.08)
  })

  test('a voice is silent before its note, follows the RC envelope, and ends', () => {
    const b = new VoiceBatch()
    // one saw, no warmth, no filter: its level is the envelope times the saw's
    const value = { unison: 1, vcasat: 0, analog: 0, attack: 0.02, decay: 0.1, sustain: 0.5, release: 0.05, gain: 1, velocity: 1 }
    b.add({ t: 0.1, dur: 0.4, value: { s: 'supersaw', note: 'a4', ...value } }, 0, host)
    const { L, alive } = kernel(b).run(Math.ceil((0.1 + 0.4 + 0.3) * 48000 / 128))
    // (the engine starts the voice early by the decimator's delay, 16 frames, which this test's single tap does not have)
    const start = Math.round(0.1 * 48000) - 16
    let before = 0
    for (let i = 0; i < start - 1; i++) before = Math.max(before, Math.abs(L[i]))
    expect(before).toBe(0)
    // the peak of each 5 ms stretch against the envelope's value there (a saw of one side at 0.3 / sqrt 2)
    const peak = (from: number) => { let m = 0; for (let i = from; i < from + 240; i++) m = Math.max(m, Math.abs(L[i])); return m }
    const env: [number, number, number, number] = [0.02, 0.1, 0.5, 0.05]
    for (const x of [0.05, 0.15, 0.3, 0.42]) {
      const want = rcEnvAt(x + 0.0025, env, 0.4) * 0.3 * Math.SQRT1_2
      expect(peak(start + Math.round(x * 48000)) / want).toBeGreaterThan(0.9)
      expect(peak(start + Math.round(x * 48000)) / want).toBeLessThan(1.12)
    }
    expect(alive).toBe(0)
    expect(peak(L.length - 240)).toBe(0)
  })

  test('the same records give the same samples', () => {
    const make = () => {
      const b = new VoiceBatch()
      for (const [i, n] of ['a2', 'e3', 'c4'].entries()) b.add({ t: 0.02 * i, dur: 0.3, value: { s: 'supersaw', note: n, unison: 7, cutoff: 1200, lpenv: 2, hcutoff: 100 } }, 0, host)
      return kernel(b).run(200)
    }
    const a = make(), c = make()
    expect(Buffer.from(a.L.buffer).equals(Buffer.from(c.L.buffer))).toBe(true)
    expect(Buffer.from(a.R.buffer).equals(Buffer.from(c.R.buffer))).toBe(true)
    expect(a.L.some((x) => x !== 0)).toBe(true)
    let peak = 0, bad = 0
    for (const x of a.L) { if (!Number.isFinite(x)) bad++; else peak = Math.max(peak, Math.abs(x)) }
    expect(bad).toBe(0)
    // (this host starts every saw of every note in phase, the loudest a stack can be)
    expect(peak).toBeLessThan(2)
  })
})
