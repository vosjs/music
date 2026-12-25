// The guitar amplifier in a render: on time, near the level it was fed, and distorting as each model should.
import type { Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { launchBrowser, renderPiece } from '../src/node/index.ts'

const SR = 48000
let browser: Browser
beforeAll(async () => { if (process.env.VOS_MUSIC_SOUNDS) browser = await launchBrowser() })
afterAll(async () => { await browser?.close() })

const TONE = `$: note("[~ a3 a3 a3]").s("sine").attack(0.002).decay(0.01).sustain(1).release(0.02).gain(0.3).orbit(1)\n`
const render = async (mix: Record<string, unknown> | null, source = TONE) => {
  const r = await renderPiece(`setcpm(30)\n${source}${mix ? `mix(1, ${JSON.stringify(mix)})` : ''}`, { seconds: 2, sampleRate: SR, browser })
  expect([r.ignored, r.missing]).toEqual([[], []])
  return r.audio[0]
}
const dB = (x: number) => 20 * Math.log10(x + 1e-12)
const rms = (x: Float32Array, a: number, b: number) => { let s = 0; const i = Math.round(a * SR), j = Math.round(b * SR); for (let k = i; k < j; k++) s += x[k] * x[k]; return Math.sqrt(s / (j - i)) }
const tone = (x: Float32Array, hz: number, a = 0.6, b = 0.9) => {
  let re = 0, im = 0; const i = Math.round(a * SR), n = Math.round((b - a) * SR)
  for (let k = 0; k < n; k++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / n), p = (2 * Math.PI * hz * k) / SR; re += x[i + k] * w * Math.cos(p); im += x[i + k] * w * Math.sin(p) }
  return dB((4 * Math.hypot(re, im)) / n)
}
const start = (x: Float32Array) => { const m = x.reduce((q, y) => Math.max(q, Math.abs(y)), 0); return x.findIndex((y) => Math.abs(y) > m * 0.2) / SR }

describe.skipIf(!process.env.VOS_MUSIC_SOUNDS)('guitar amplifier', () => {
  test('its latency is made up: each model starts when the dry bus does', async () => {
    const at = start(await render(null))
    for (const guitaramp of ['clean', 'crunch', 'lead']) expect(Math.abs(start(await render({ guitaramp, cab: 'none' })) - at), guitaramp).toBeLessThan(0.0015)
  }, 60_000)
  test('harmonics rise from clean to crunch to lead, even ones included', async () => {
    const rel = async (guitaramp: string, h: number) => { const x = await render({ guitaramp, cab: 'none' }); return tone(x, 220 * h) - tone(x, 220) }
    const third = [await rel('clean', 3), await rel('crunch', 3), await rel('lead', 3)]
    expect(third[1]).toBeGreaterThan(third[0] + 6)
    expect(third[2]).toBeGreaterThan(third[0] + 6)
    expect(await rel('crunch', 2)).toBeGreaterThan(-45)
  }, 60_000)
  test('a soft note comes up through lead: 12 dB less in is under 6 dB less out', async () => {
    const soft = TONE.replace('gain(0.3)', 'gain(0.075)')
    const loud = rms(await render({ guitaramp: 'lead' }), 0.6, 0.9), quiet = rms(await render({ guitaramp: 'lead' }, soft), 0.6, 0.9)
    expect(dB(loud) - dB(quiet)).toBeLessThan(6)
  }, 60_000)
  test('the speaker takes the top off, closed more than open', async () => {
    const hiss = `$: s("white").attack(0.002).sustain(1).gain(0.05).orbit(1)\n`
    const top = async (cab: string) => { const x = await render({ guitaramp: 'clean', cab }, hiss); let n = 0; for (const f of [9000, 9700, 10400, 11100, 11900]) n += 10 ** (tone(x, f, 0.2, 1.8) / 10); return 10 * Math.log10(n) }
    const none = await top('none'), open = await top('open'), closed = await top('closed'), vintage = await top('vintage')
    expect(open).toBeLessThan(none - 2)
    expect(closed).toBeLessThan(open - 8)
    expect(vintage).toBeLessThan(closed - 3)
  }, 60_000)
  test('the electric guitar plays every touch, and each repeat is another take', async () => {
    for (const s of ['guitar_electric', 'guitar_palm', 'guitar_nylon', 'guitar_harmonic']) {
      const x = await render(null, `$: note("e3*4").s("${s}").clip(0.9).release(0.01).orbit(1)\n`)
      const a = x.slice(0, SR / 4), b = x.slice(SR / 2, SR / 2 + SR / 4)
      expect(rms(a, 0, 0.2), s).toBeGreaterThan(0.005)
      expect(rms(a.map((y, i) => y - b[i]), 0, 0.2), s).toBeGreaterThan(rms(a, 0, 0.2) * 0.05)
    }
  }, 60_000)
  test('each multisampled guitar and bass sounds at the pitch written, over its range', async () => {
    const at: Record<string, [string, number][]> = {
      guitar_steel: [['e2', 82.41], ['d5', 587.33]], guitar_twang: [['f3', 174.61], ['d6', 1174.66]], guitar_legato: [['e2', 82.41], ['a#5', 932.33]],
      guitar_banjo: [['a2', 110], ['b4', 493.88]], bass_electric: [['e1', 41.2], ['f#3', 185]], bass_pick: [['a1', 55], ['e3', 164.81]], bass_vintage: [['a1', 55], ['e3', 164.81]],
    }
    for (const [s, notes] of Object.entries(at)) for (const [n, hz] of notes) {
      const x = await render(null, `$: note("${n}").s("${s}").clip(1).orbit(1)\n`)
      // the note's harmonics hold more than those of the notes a semitone either side
      const comb = (f: number) => { let e = 0; for (const h of [1, 2, 3, 4]) e += 10 ** (tone(x, f * h, 0.05, 0.55) / 10); return 10 * Math.log10(e) }
      expect(comb(hz), `${s} ${n}`).toBeGreaterThan(Math.max(comb(hz * 2 ** (1 / 12)), comb(hz / 2 ** (1 / 12))) + 3)
    }
  }, 60_000)
  test('every guitar_slide plays', async () => {
    for (let n = 0; n < 9; n++) expect(rms(await render(null, `$: n("${n}").s("guitar_slide").orbit(1)\n`), 0, 1), String(n)).toBeGreaterThan(0.003)
  }, 60_000)
})
