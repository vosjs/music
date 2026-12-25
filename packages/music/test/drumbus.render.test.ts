// The drum bus in a render: what each setting does to the sound, measured on synth sources.
import type { Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { launchBrowser, renderPiece } from '../src/node/index.ts'

const SR = 48000
let browser: Browser
beforeAll(async () => { if (process.env.VOS_MUSIC_SOUNDS) browser = await launchBrowser() })
afterAll(async () => { await browser?.close() })

// a drum-like hit on every beat but the first: a low thump with a noise burst on it
const HITS = `$: note("[~ c2 c2 c2]").s("sine").decay(0.18).sustain(0).gain(0.6).orbit(1)\n$: s("[~ white white white]").decay(0.12).sustain(0).gain(0.25).orbit(1)\n`
const render = async (mix: Record<string, unknown> | null, source = HITS) => {
  const r = await renderPiece(`setcpm(30)\n${source}${mix ? `mix(1, ${JSON.stringify(mix)})` : ''}`, { seconds: 2, sampleRate: SR, browser })
  expect(r.ignored).toEqual([])
  expect(r.missing).toEqual([])
  return r.audio[0]
}
/** the bus switched on with every stage at rest, which the tests of one stage are read against: rendered once, and a
 *  copy for each */
let rest: Promise<Float32Array> | undefined
const atRest = async () => (await (rest ??= render({ drumbus: 0 }))).slice()
const dB = (x: number) => 20 * Math.log10(x + 1e-12)
const rms = (x: Float32Array, a: number, b: number) => { let s = 0; const i = Math.round(a * SR), j = Math.round(b * SR); for (let k = i; k < j; k++) s += x[k] * x[k]; return Math.sqrt(s / (j - i)) }
const peak = (x: Float32Array) => x.reduce((m, y) => Math.max(m, Math.abs(y)), 0)
const apart = (a: Float32Array, b: Float32Array) => dB(a.reduce((m, y, i) => Math.max(m, Math.abs(y - b[i])), 0))
/** level of one frequency in a stretch */
const tone = (x: Float32Array, hz: number, a: number, b: number) => {
  let re = 0, im = 0; const i = Math.round(a * SR), n = Math.round((b - a) * SR)
  for (let k = 0; k < n; k++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / n), p = (2 * Math.PI * hz * k) / SR; re += x[i + k] * w * Math.cos(p); im += x[i + k] * w * Math.sin(p) }
  return dB((4 * Math.hypot(re, im)) / n)
}
/** energy above a corner: the rms of the first difference, enough to compare two renders of one source */
const bright = (x: Float32Array, a: number, b: number) => rms(x.map((y, i) => y - (x[i - 1] ?? 0)), a, b)

describe.skipIf(!process.env.VOS_MUSIC_SOUNDS)('drum bus', () => {
  test('with everything at rest it is not there: on time, and the same sound', async () => {
    const dry = await render(null)
    expect(apart(dry, await render({ drumbus: 0 }))).toBeLessThan(-70)
    expect(apart(dry, await render({ drumbus: 0, drumcrunch: 0, drumpunch: 0, drumbody: 0, drumcomp: 0, drumboom: 0 }))).toBeLessThan(-70)
    // no dry drums lost to a phase turn on the way
    expect(apart(dry, await render({ drumbus: 1, drumcrunch: 1, drumboom: 1, drummix: 0 }))).toBeLessThan(-70)
  }, 60_000)

  test('drive: denser at the same peak, and harder types more so', async () => {
    const dry = await render(null), soft = await render({ drumbus: 0.7 }), again = await render({ drumbus: 0.7 })
    expect(dB(rms(soft, 0.5, 2) / peak(soft)) - dB(rms(dry, 0.5, 2) / peak(dry))).toBeGreaterThan(2)
    expect(apart(soft, again)).toBeLessThan(-200)
    const types = await Promise.all(['medium', 'hard'].map((drumtype) => render({ drumbus: 0.7, drumtype })))
    for (const t of types) expect(apart(soft, t)).toBeGreaterThan(-40)
  }, 60_000)

  test('punch lifts the onset, body what follows it, and neither moves the low end', async () => {
    const at = 0.5, dry = await atRest()
    const change = (x: Float32Array, a: number, b: number) => dB(bright(x, at + a, at + b) / bright(dry, at + a, at + b))
    const punch = await render({ drumbus: 0, drumpunch: 6 }), body = await render({ drumbus: 0, drumbody: 6 }), tight = await render({ drumbus: 0, drumbody: -6 })
    expect(change(punch, 0, 0.01)).toBeGreaterThan(3)
    expect(change(punch, 0, 0.01)).toBeGreaterThan(change(punch, 0.06, 0.1) + 2)
    expect(change(body, 0.05, 0.1)).toBeGreaterThan(2)
    expect(change(body, 0.05, 0.1)).toBeGreaterThan(change(body, 0, 0.01) + 1)
    expect(change(tight, 0.05, 0.1)).toBeLessThan(-2)
    const low = `$: note("[~ 24 24 24]").s("sine").decay(0.3).sustain(0).orbit(1)\n`
    const a = await render({ drumbus: 0 }, low), b = await render({ drumbus: 0, drumpunch: 6, drumbody: 6 }, low)
    expect(Math.abs(dB(rms(b, 0.5, 2) / rms(a, 0.5, 2)))).toBeLessThan(1.5)
  }, 60_000)

  test('any one stage switches it on, with no drive', async () => {
    expect(apart(await render({ drumpunch: 6 }), await render({ drumbus: 0, drumpunch: 6 }))).toBeLessThan(-200)
  }, 60_000)

  test('on the master it is the same effect, still on the grid', async () => {
    const m = { drumbus: 0.4, drumcrunch: 0.3, drumpunch: 4 }
    const r = await renderPiece(`setcpm(30)\n${HITS}master(${JSON.stringify(m)})`, { seconds: 2, sampleRate: SR, browser })
    expect(r.ignored).toEqual([])
    expect(apart(await render(m), r.audio[0])).toBeLessThan(-60)
  }, 60_000)

  test('crunch adds highs, damp takes them off', async () => {
    const dry = await atRest(), crunch = await render({ drumbus: 0, drumcrunch: 0.6 }), damp = await render({ drumbus: 0, drumcrunch: 0.6, drumdamp: 4000 })
    expect(dB(bright(crunch, 0.5, 2) / bright(dry, 0.5, 2))).toBeGreaterThan(2)
    expect(dB(bright(damp, 0.5, 2) / bright(crunch, 0.5, 2))).toBeLessThan(-6)
  }, 60_000)

  test('the boom rings at its own pitch, and longer when asked', async () => {
    const b = (drumboomdecay: number) => render({ drumbus: 0, drumboom: 1, drumboomhz: 55, drumboomdecay })
    const dry = await atRest(), short = await b(0.2), long = await b(1.2)
    const tail = (x: Float32Array, hz: number) => tone(x, hz, 0.8, 1)
    expect(tail(long, 55)).toBeGreaterThan(tail(dry, 55) + 20)
    expect(tail(long, 55)).toBeGreaterThan(tail(short, 55) + 10)
    expect(tail(long, 55)).toBeGreaterThan(tail(long, 110) + 15)
    expect(peak(long)).toBeLessThan(2 * peak(dry))
  }, 60_000)

  test('comp raises the quiet part more than the hit, and a setting can move', async () => {
    const dry = await render({ drumbus: 0 }), comp = await render({ drumbus: 0, drumcomp: 1 })
    const up = (a: number, b: number) => dB(rms(comp, 0.5 + a, 0.5 + b) / rms(dry, 0.5 + a, 0.5 + b))
    expect(up(0.12, 0.17)).toBeGreaterThan(up(0, 0.03) + 2)
    const r = await renderPiece(`setcpm(30)\n${HITS}mix(1, { drumbus: "<0 0.8>".fast(2), drumcrunch: "<0 0.8>".fast(2) })`, { seconds: 2, sampleRate: SR, browser })
    expect(r.ignored).toEqual([])
    // (the hit on the third beat starts as the setting moves)
    expect(apart(dry.slice(0, 0.99 * SR), r.audio[0].slice(0, 0.99 * SR))).toBeLessThan(-40)
    // it moves without a burst
    expect(peak(r.audio[0])).toBeLessThan(0.6)
    expect(apart(dry.slice(1.2 * SR), r.audio[0].slice(1.2 * SR))).toBeGreaterThan(-30)
  }, 60_000)
})
