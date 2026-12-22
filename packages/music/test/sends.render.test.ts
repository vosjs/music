// Shared returns in a render: buses that send to one reverb and one echo (pattern/sends.ts, voice/engine.ts).
import { afterAll, describe, expect, test } from 'vitest'
import { evaluate } from '../src/pattern/index.ts'
import { renderStems } from '../src/node/stems.ts'
import { closeBrowser, renderCode, renderEvents, sharedBrowser, SOUNDS } from './helpers/render.ts'

const SR = 48000
const dB = (x: number) => 20 * Math.log10(x + 1e-12)
const rms = (x: Float32Array, a: number, b: number) => { let s = 0; const i = Math.round(a * SR), j = Math.round(b * SR); for (let k = i; k < j; k++) s += x[k] * x[k]; return dB(Math.sqrt(s / (j - i))) }
const apart = (a: Float32Array, b: Float32Array) => dB(a.reduce((m, y, i) => Math.max(m, Math.abs(y - b[i])), 0))
// one hit at the start of each of two parts, on their own buses, at 1 cycle in 2 s
const A = `$: note("c4 ~ ~ ~").s("triangle").decay(0.1).sustain(0).gain(0.5).orbit(1)\n`
const B = `$: note("~ g4 ~ ~").s("square").decay(0.1).sustain(0).gain(0.3).orbit(2)\n`
const go = (code: string, seconds = 2) => renderCode(`setcpm(30)\n${code}`, seconds)

describe.skipIf(!SOUNDS)('shared returns', () => {
  afterAll(closeBrowser)

  test('a bus that sends everything to a reverb is the note that sends everything to its own', async () => {
    const own = await go(A.replace('.orbit(1)', '.orbit(1).room(0.6).roomsize(1.5).roomtype("plate").roompre(0.02).roomhp(200)'))
    const shared = await go(`${A}mix(1, { send: { 9: 0.6 } })\nmix(9, { room: 1, roomsize: 1.5, roomtype: "plate", roompre: 0.02, roomhp: 200 })`)
    expect(rms(own[0], 0.5, 1.5)).toBeGreaterThan(-80)
    expect(apart(own[0], shared[0])).toBeLessThan(-110)
  }, 60_000)

  test('the same for an echo, plain and ping-pong', async () => {
    for (const pp of [0, 1]) {
      const own = await go(A.replace('.orbit(1)', `.orbit(1).delay(0.5).delaysync("3/16").delayfeedback(0.4).delaylp(2500).delayhp(200).pingpong(${pp})`))
      const shared = await go(`${A}mix(1, { send: { 8: 0.5 } })\nmix(8, { delay: 1, delaysync: "3/16", delayfeedback: 0.4, delaylp: 2500, delayhp: 200, pingpong: ${pp} })`)
      expect(rms(own[0], 0.36, 0.5)).toBeGreaterThan(-60)
      for (const c of [0, 1]) expect(apart(own[c], shared[c]), `ping-pong ${pp}`).toBeLessThan(-110)
    }
  }, 60_000)

  test('a part that is ducked keeps its tail, and the return can be ducked itself', async () => {
    const kick = '$: s("~ white ~ ~").gain(0).decay(0.01).sustain(0).orbit(3)'
    const own = `${A.replace('.orbit(1)', '.orbit(1).room(0.6).roomsize(3)')}`
    const shared = `${A}mix(1, { send: { 9: 0.6 } })\nmix(9, { room: 1, roomsize: 3 })\n`
    const duck = (n: number) => `${kick}.duck(${n}).duckdb(40).duckhold("300ms").duckattack(0.1)\n`
    const tail = (x: Float32Array[]) => rms(x[0], 0.55, 0.78)
    const free = tail(await go(shared))
    expect(tail(await go(own + duck(1)))).toBeLessThan(free - 25)
    expect(Math.abs(tail(await go(shared + duck(1))) - free)).toBeLessThan(0.1)
    expect(tail(await go(shared + duck(9)))).toBeLessThan(free - 25)
  }, 90_000)

  test('a send moves: one hit in four is thrown into the echo', async () => {
    const hits = A.replace('c4 ~ ~ ~', 'c4 c4 c4 c4')
    const wet = async (send: string) => { const x = await go(`${hits}mix(1, { send: { 8: ${send} } })\nmix(8, { delay: 1, delaytime: 0.25, delayfeedback: 0 })`), dry = await go(hits); return x[0].map((y, i) => y - dry[0][i]) }
    const thrown = await wet('"0 0 1 0"')
    expect(rms(thrown, 0, 1)).toBeLessThan(-100)
    expect(rms(thrown, 1.25, 1.35)).toBeGreaterThan(-40)
    expect(rms(thrown, 1.76, 2)).toBeLessThan(-80)
  }, 60_000)

  test('a send to a bus with neither plays there as it is: a parallel chain, on time', async () => {
    const dry = await go(A), twice = await go(`${A}mix(1, { send: { 7: 1 } })\nmix(7, { gain: 1 })`)
    expect(apart(twice[0], dry[0].map((x) => 2 * x))).toBeLessThan(-110)
    // through a chain, and on into a reverb
    const on = await go(`${A}mix(1, { send: { 7: 1 } })\nmix(7, { gain: 0.5, send: { 9: 0.5 } })\nmix(9, { room: 1 })`)
    expect(rms(on[0], 0.5, 1)).toBeGreaterThan(-75)
  }, 60_000)

  test('a recorded room on a return is fetched and credited', async () => {
    const p = evaluate(`setcpm(30)\n${A}mix(1, { send: { 9: 0.6 } })\nmix(9, { room: 1, roomtype: "ir", roomir: "standrews" })`)
    const r = await renderEvents(p.events(2), { seconds: 2, cps: p.cps, mix: p.automation(2) })
    expect(r.missing).toEqual([])
    expect(JSON.stringify(r.played)).toMatch(/standrews/i)
    expect(rms(r.audio[0], 0.5, 1)).toBeGreaterThan(-75)
  }, 60_000)

  test('stems add up to the mix, one pass a stem and all from one pass, a compressed return included', async () => {
    const code = `setcpm(30)\n${A}${B}mix(1, { send: { 8: 0.4 } })\nmix(2, { send: { 9: 0.4 } })\nmix(8, { delay: 1, delaytime: 0.2, send: { 9: 0.5 } })\nmix(9, { room: 1, comp: -40, ratio: 4 })`
    const s = await renderStems(code, { seconds: 2, by: 'orbits', browser: await sharedBrowser() })
    expect(s.stems.map((x) => x.name)).toEqual(['orbit-1', 'orbit-2'])
    expect(s.residualDb).toBeLessThan(-90)
    const p = evaluate(code), events = p.events(2)
    const r = await renderEvents(events, { seconds: 2, cps: p.cps, mix: p.automation(2), split: events.map((e) => Number(e.value.orbit) - 1) })
    s.stems.forEach((x, i) => expect(apart(x.audio[0], r.stems![i][0]), x.name).toBeLessThan(-90))
  }, 120_000)
})
