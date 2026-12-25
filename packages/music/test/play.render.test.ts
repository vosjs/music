// A piece played live in a page (src/live/play.ts): the engine's pass in a running context, its voices built
// ahead of the clock, a change of plan taken over on a stretch boundary.
//
// What is held here: a player sounds a moment after it is asked, and keeps the context's time; a second plan
// takes over ahead of the clock, on a boundary, at the piece time that falls there, with no gap in the sound;
// a looped piece comes round; notes the compiled kernel plays and notes the graph plays sound together; a row
// is given a level on what already sounds; a row that is cut is heard changed where the new plan takes over;
// a page whose timers are slowed plays on; a round that is over is let go once silent and heard out until then;
// a pass rendered ahead takes over with no hole and no seam, and gives way when it does not keep up.
// The sound host is answered from the sounds directory, so nothing here reaches the network.
//
// Needs a browser and the sounds directory ($VOS_MUSIC_SOUNDS); without the sounds the file is skipped.
import { existsSync, statSync } from 'node:fs'
import { join, normalize, sep } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import type { Page } from 'playwright'
import { PAGE_BUNDLE } from '../src/node/bundle.ts'
import { SOUNDS_HOST } from '../src/sounds/hosted.ts'
import { SOUNDS_VERSION } from '../src/sounds/files.ts'
import { LIVE_WINDOW } from '../src/voice/engine.ts'
import { closeBrowser, sharedBrowser, SOUNDS } from './helpers/render.ts'

const HERE = import.meta.dirname
// two bars at 120: a held supersaw chord (the kernel's), a triangle bass and a kick (the graph's)
const piece = (cutoff: number, room = '.room(0.2)') => `setcpm(120 / 4)
$: note("<[a2,e3,a3,c4] [f2,c3,f3,a3]>").s("supersaw").unison(7).attack(0.05).release(0.4).lpf(${cutoff}).gain(0.5)${room}
$: note("a1*4").s("triangle").decay(0.2).sustain(0).gain(0.6)
$: s("bd*4").bank("vosclean").gain(0.8)`

interface Heard { started: { from: number; at: number; missing: string[]; failed: string[] }; soundedAfterMs: number; clock: number; position: number; expected: number }

describe.skipIf(!SOUNDS)('a piece played live in a page', () => {
  let page: Page
  beforeAll(async () => {
    const { build } = await import('esbuild')
    const out = await build({ ...PAGE_BUNDLE, entryPoints: [join(HERE, '../src/live/index.ts')], globalName: '__live', write: false })
    const script = out.outputFiles[0].text
    const browser = await sharedBrowser()
    page = await (await browser.newContext()).newPage()
    const dir = normalize(SOUNDS!)
    const prefix = `/sounds/${SOUNDS_VERSION}/`
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.origin === 'https://live.local') {
        if (url.pathname === '/live.js') return route.fulfill({ contentType: 'text/javascript', body: script })
        return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><button id="go">go</button><script src="/live.js"></script>' })
      }
      if (url.origin !== SOUNDS_HOST || !url.pathname.startsWith(prefix)) return route.fulfill({ status: 404, body: 'not found' })
      const file = normalize(join(dir, decodeURIComponent(url.pathname.slice(prefix.length))))
      if (!file.startsWith(dir + sep) || !existsSync(file) || !statSync(file).isFile()) return route.fulfill({ status: 404, body: 'not found' })
      return route.fulfill({ path: file, headers: { 'access-control-allow-origin': '*' } })
    })
    await page.goto('https://live.local/')
  }, 120_000)
  afterAll(async () => { await page.evaluate(() => (window as any).__player?.stop()).catch(() => {}); await closeBrowser() })

  /** start a player from a press (a context made without one does not run), and listen to it for `listen` seconds */
  const play = async (code: string, opts: { seconds: number; from?: number; loop?: boolean; compiled?: boolean; ahead?: boolean }, listen: number): Promise<Heard> => {
    await page.evaluate(([code, opts, listen]) => {
      const w = window as any
      document.getElementById('go')!.onclick = () => {
        w.__heard = (async () => {
          await w.__player?.stop()
          const live = w.__live
          const plan = live.planLive(code, { seconds: opts.seconds })
          const ctx: AudioContext = (w.__ctx = new AudioContext({ sampleRate: 48000 }))
          const an: AnalyserNode = (w.__an = ctx.createAnalyser())
          an.fftSize = 2048
          an.connect(ctx.destination)
          const asked = performance.now()
          const player = (w.__player = await live.playLive(plan, { context: ctx, destination: an, from: opts.from, loop: opts.loop, compiled: opts.compiled, ahead: opts.ahead }))
          w.__plan = plan
          const x = new Float32Array(2048)
          const peak = () => { an.getFloatTimeDomainData(x); let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); return m }
          w.__peak = peak
          let soundedAfterMs = -1
          const a0 = ctx.currentTime, w0 = performance.now()
          while (performance.now() - w0 < listen * 1000) {
            await new Promise((r) => setTimeout(r, 20))
            if (soundedAfterMs < 0 && peak() > 1e-3) soundedAfterMs = Math.round(performance.now() - asked)
          }
          const elapsed = ctx.currentTime - player.started.at - (ctx.outputLatency || 0)
          return { started: player.started, soundedAfterMs, clock: (ctx.currentTime - a0) / ((performance.now() - w0) / 1000), position: player.position(), expected: (opts.from ?? 0) + elapsed }
        })()
      }
    }, [code, opts, listen] as const)
    await page.click('#go')
    return page.evaluate(() => (window as any).__heard) as Promise<Heard>
  }

  test('it sounds a moment after it is asked, and keeps the context\'s time', async () => {
    const h = await play(piece(1800), { seconds: 4, from: 1 }, 1.5)
    expect(h.started.failed).toEqual([])
    expect(h.started.missing).toEqual([])
    expect(h.started.from).toBe(1)
    expect(h.soundedAfterMs, 'ms from the call to the first sound').toBeGreaterThan(0)
    expect(h.soundedAfterMs).toBeLessThan(1500)
    // (read over a second and a half, in steps of the output's buffer, by a timer a busy machine holds up: a
    // context that stalls reads far under 1, and that is all this holds)
    expect(Math.abs(h.clock - 1), 'the audio clock against the wall clock').toBeLessThan(0.25)
    expect(Math.abs(h.position - h.expected)).toBeLessThan(0.02)
  }, 120_000)

  test('a shared echo sounds, its send moving', async () => {
    // one short hit at the start: a second on, only the return is left
    const code = `setcpm(15)\n$: note("c4 ~ ~ ~ ~ ~ ~ ~").s("triangle").decay(0.05).sustain(0).orbit(1)\n`
    const after = async (more: string) => {
      const h = await play(code + more, { seconds: 4 }, 1.2)
      expect([h.started.failed, h.started.missing]).toEqual([[], []])
      return page.evaluate(async () => { const w = window as any; let m = 0; for (let i = 0; i < 25; i++) { await new Promise((r) => setTimeout(r, 12)); m = Math.max(m, w.__peak()) } return m }) as Promise<number>
    }
    expect(await after('')).toBeLessThan(1e-4)
    expect(await after('mix(1, { send: { 8: "0.8 0" } })\nmix(8, { delay: 1, delaytime: 0.15, delayfeedback: 0.9 })')).toBeGreaterThan(1e-2)
  }, 120_000)

  test('a loud piece is held under its ceiling, at the level it is given', async () => {
    const loud = (more = '') => `setcpm(30)\n$: note("a1*4").s("sawtooth").gain(2.5).sustain(1).release(0.05)\n$: s("bd*4").bank("vosclean").gain(2.5)\n${more}`
    const peaks = (code: string, o: { limit?: boolean; trim?: number; setTrim?: number; twice?: boolean }) => page.evaluate(async ([code, o]) => {
      const w = window as any
      await w.__player?.stop()
      const ctx: AudioContext = w.__ctx
      // every sample is read, not a peek at some: a recorder that keeps the tallest
      if (!w.__top) await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([`registerProcessor('top', class extends AudioWorkletProcessor { constructor() { super(); this.m = 0; this.port.onmessage = () => { this.port.postMessage(this.m); this.m = 0 } } process(i) { for (const c of i[0]) for (const x of c) this.m = Math.max(this.m, Math.abs(x)); return true } })`], { type: 'application/javascript' })))
      w.__top = true
      const top = new AudioWorkletNode(ctx, 'top')
      top.connect(ctx.destination)
      w.__player = await w.__live.playLive(w.__live.planLive(code, { seconds: 4 }), { context: ctx, destination: top, limit: o.limit, trim: o.trim })
      if (o.setTrim !== undefined) { w.__player.setTrim(o.setTrim); await new Promise((r) => setTimeout(r, 200)) }
      const read = () => new Promise<number>((r) => { top.port.onmessage = (e) => r(e.data); top.port.postMessage(0) })
      await read()
      await new Promise((r) => setTimeout(r, 1200))
      const m = await read()
      await w.__player.stop()
      return 20 * Math.log10(m)
    }, [code, o] as const) as Promise<number>
    await play(piece(1800), { seconds: 4 }, 0.1)
    const raw = await peaks(loud(), { limit: false })
    expect(raw, 'the piece itself is over full scale').toBeGreaterThan(3)
    const held = await peaks(loud(), {})
    expect(held).toBeLessThanOrEqual(-1)
    expect(held, 'and it is played up to the ceiling').toBeGreaterThan(-2.5)
    expect(await peaks(loud('master({ ceiling: -6 })'), {})).toBeLessThanOrEqual(-6)
    expect(await peaks(loud(), { trim: -30 })).toBeCloseTo(raw - 30, 0)
    expect(await peaks(loud(), { setTrim: -30 })).toBeCloseTo(raw - 30, 0)
  }, 120_000)

  test('a second plan takes over ahead of the clock, on a boundary, with no gap', async () => {
    await play(piece(1800), { seconds: 4 }, 0.6)
    const s = await page.evaluate(async (code) => {
      const w = window as any
      const ctx: AudioContext = w.__ctx
      const before = w.__player.position()
      const now = ctx.currentTime
      const s = await w.__player.swap(w.__live.planLive(code, { seconds: 4 }))
      // listen across the takeover: the chord that was sounding rings on, so there is never silence
      let quiet = 0, reads = 0
      while (ctx.currentTime < s.at + 0.4) { await new Promise((r) => setTimeout(r, 15)); reads++; if (w.__peak() < 1e-4) quiet++ }
      return { ...s, now, before, after: w.__player.position(), quiet, reads, latency: ctx.outputLatency || 0 }
    }, piece(500))
    expect(s.at, 'the takeover is ahead of the clock').toBeGreaterThan(s.now)
    expect(s.at - s.now).toBeLessThan(1)
    expect(Math.abs(s.at / LIVE_WINDOW - Math.round(s.at / LIVE_WINDOW)), 'on a stretch boundary').toBeLessThan(1e-9)
    // the piece time that falls there: where the first pass would have been
    expect(Math.abs(s.from - (s.before + (s.at - s.now) + s.latency))).toBeLessThan(0.05)
    expect(s.after).toBeGreaterThan(s.before)
    expect(s.reads).toBeGreaterThan(10)
    expect(s.quiet, 'reads that found silence across the takeover').toBe(0)
  }, 120_000)

  test('a looped piece comes round', async () => {
    const h = await play(piece(1800), { seconds: 2, from: 1.2, loop: true }, 1.6)
    // 1.2 s in, 1.6 s on: past the end of two seconds and round again
    expect(h.position).toBeGreaterThan(0.4)
    expect(h.position).toBeLessThan(1.2)
    const sounding = await page.evaluate(async () => { const w = window as any; let m = 0; for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 15)); m = Math.max(m, w.__peak()) } return m })
    expect(sounding).toBeGreaterThan(1e-3)
  }, 120_000)

  test('a pause holds the place, and a play from another place moves there', async () => {
    await play(piece(1800), { seconds: 4 }, 0.5)
    const r = await page.evaluate(async () => {
      const w = window as any
      await w.__player.pause()
      const rest = w.__player.position()
      await new Promise((res) => setTimeout(res, 300))
      let quiet = 0
      for (let i = 0; i < 10; i++) { await new Promise((res) => setTimeout(res, 15)); if (w.__peak() < 1e-4) quiet++ }
      const still = w.__player.position()
      const s = await w.__player.play(2.5)
      await new Promise((res) => setTimeout(res, 500))
      return { rest, still, quiet, playing: w.__player.playing, from: s.from, moved: w.__player.position(), sounding: w.__peak() }
    })
    expect(r.rest).toBeGreaterThan(0.2)
    expect(r.still, 'at rest the place does not move').toBe(r.rest)
    expect(r.quiet, 'silent reads at rest, of 10').toBe(10)
    expect(r.playing).toBe(true)
    expect(r.from).toBe(2.5)
    expect(r.moved).toBeGreaterThan(2.7)
    expect(r.moved).toBeLessThan(3.4)
  }, 120_000)

  test('a row is heard or not without the music stopping, and comes back mid-note', async () => {
    // (no reverb: what a row has already sent to one rings out there, heard or not)
    await play(piece(1800, ''), { seconds: 4 }, 0.5)
    const r = await page.evaluate(async () => {
      const w = window as any
      const listen = async (ms: number) => { let m = 0; const end = performance.now() + ms; while (performance.now() < end) { await new Promise((res) => setTimeout(res, 12)); m = Math.max(m, w.__peak()) } return m }
      const all = await listen(500)
      const before = w.__player.position()
      w.__player.hear([])
      await new Promise((res) => setTimeout(res, 120))
      const none = await listen(400)
      // the chord alone (row 0): it has been sounding all along, so it is there at once
      w.__player.hear([0])
      await new Promise((res) => setTimeout(res, 80))
      const chord = await listen(150)
      w.__player.hear(null)
      await new Promise((res) => setTimeout(res, 80))
      const back = await listen(500)
      return { all, none, chord, back, moved: w.__player.position() - before, rows: w.__plan.view.rows.length }
    })
    expect(r.rows).toBe(3)
    expect(r.all).toBeGreaterThan(0.01)
    expect(r.none, 'with no row heard').toBeLessThan(1e-4)
    expect(r.chord, 'the chord alone, within a tenth of a second of asking').toBeGreaterThan(1e-3)
    expect(r.chord).toBeLessThan(r.all)
    expect(r.back).toBeGreaterThan(r.chord)
    expect(r.moved, 'the music went on meanwhile').toBeGreaterThan(1)
  }, 120_000)

  test('a row is given a level on what already sounds', async () => {
    await play(piece(1800, ''), { seconds: 4 }, 0.5)
    const r = await page.evaluate(async () => {
      const w = window as any
      const listen = async (ms: number) => { let m = 0; const end = performance.now() + ms; while (performance.now() < end) { await new Promise((res) => setTimeout(res, 12)); m = Math.max(m, w.__peak()) } return m }
      // the chord alone (row 0), so that its level is what is read
      w.__player.hear([0])
      await new Promise((res) => setTimeout(res, 100))
      const written = await listen(250)
      const before = w.__player.position()
      w.__player.setLevels({ 0: 0.1 })
      await new Promise((res) => setTimeout(res, 150))
      const lowered = await listen(250)
      w.__player.setLevels(null)
      await new Promise((res) => setTimeout(res, 150))
      const back = await listen(250)
      return { written, lowered, back, moved: w.__player.position() - before }
    })
    expect(r.written).toBeGreaterThan(0.005)
    expect(r.lowered, 'a tenth of the level, within a sixth of a second of asking').toBeLessThan(r.written * 0.3)
    expect(r.lowered).toBeGreaterThan(r.written * 0.02)
    expect(r.back).toBeGreaterThan(r.written * 0.5)
    expect(r.moved, 'the music went on meanwhile').toBeGreaterThan(0.5)
  }, 120_000)

  test('a row that is cut is heard changed where the new plan takes over, and one that is not rings out', async () => {
    // one chord held for a whole four-second bar, and the same chord far quieter
    const held = (gain: number) => `setcpm(60 / 4)
$: note("[a2,e3,a3,c4]").s("supersaw").unison(7).attack(0.05).release(0.3).lpf(1800).gain(${gain})
$: s("bd*4").bank("vosclean").gain(0.8)`
    const over = async (cut: boolean) => {
      await play(held(0.5), { seconds: 8 }, 0.5)
      return page.evaluate(async ([code, cut]) => {
        const w = window as any
        const ctx: AudioContext = w.__ctx
        const listen = async (ms: number) => { let m = 0; const end = performance.now() + ms; while (performance.now() < end) { await new Promise((res) => setTimeout(res, 12)); m = Math.max(m, w.__peak()) } return m }
        w.__player.hear([0])
        await new Promise((res) => setTimeout(res, 100))
        const before = await listen(200)
        const s = await w.__player.swap(w.__live.planLive(code, { seconds: 8 }), cut ? { cut: [0] } : undefined)
        while (ctx.currentTime < s.at + 0.3) await new Promise((res) => setTimeout(res, 15))
        const after = await listen(200)
        return { before, after, from: s.from, position: w.__player.position() }
      }, [held(0.005), cut] as const)
    }
    const rung = await over(false)
    expect(rung.position, 'still inside the held chord').toBeLessThan(3.5)
    expect(rung.after, 'the chord that was sounding rings on at its old level').toBeGreaterThan(rung.before * 0.4)
    const cutOver = await over(true)
    expect(cutOver.position).toBeLessThan(3.5)
    expect(cutOver.after, 'the old chord is shut').toBeLessThan(cutOver.before * 0.1)
    expect(cutOver.after, 'and the new one is picked up part way through its note').toBeGreaterThan(cutOver.before * 0.001)
  }, 120_000)

  test('a stretch goes round', async () => {
    await play(piece(1800), { seconds: 4 }, 0.3)
    const r = await page.evaluate(async () => {
      const w = window as any
      await w.__player.play(0.6, [0.5, 1.5])
      const seen: number[] = []
      const end = performance.now() + 2600
      while (performance.now() < end) { await new Promise((res) => setTimeout(res, 40)); seen.push(w.__player.position()) }
      // the loop let go: the piece runs on past the stretch
      await w.__player.setLoop(null)
      await new Promise((res) => setTimeout(res, 1300))
      return { low: Math.min(...seen), high: Math.max(...seen), wraps: seen.filter((p, i) => i > 0 && p < seen[i - 1] - 0.3).length, after: w.__player.position() }
    })
    expect(r.low).toBeGreaterThanOrEqual(0.45)
    expect(r.high).toBeLessThanOrEqual(1.5)
    expect(r.wraps, 'times it came round in 2.6 s').toBeGreaterThanOrEqual(2)
    expect(r.after, 'with the loop let go it runs past the stretch').toBeGreaterThan(1.5)
  }, 120_000)

  test('a note that is held where the player starts is heard from there, and does not pile up in a loop', async () => {
    // one long note of each kind: noise under a swelling gain, the kernel's supersaw, a recording; and nothing else
    const held = (s: string) => `setcpm(15)\n$: ${s}\n`
    const level = (from: number, loop: [number, number] | null, wait: number) => page.evaluate(async ([from, loop, wait]) => {
      const w = window as any
      await w.__player.play(from, loop)
      await new Promise((r) => setTimeout(r, (wait as number) * 1000))
      const x = new Float32Array(2048)
      let e = 0, n = 0
      for (let i = 0; i < 12; i++) { await new Promise((r) => setTimeout(r, 40)); w.__an.getFloatTimeDomainData(x); for (const v of x) { e += v * v; n++ } }
      return 10 * Math.log10(e / n + 1e-10)
    }, [from, loop, wait] as const)
    for (const code of [held('s("white").attack(0.2).sustain(1).release(0.05).gain(0.3)'), held('note("a2").s("supersaw").attack(0.05).release(0.05).gain(0.4)')]) {
      const h = await play(code, { seconds: 4 }, 0.2)
      expect(h.started.failed).toEqual([])
      const whole = await level(0, null, 2), midway = await level(2, null, 0.3)
      expect(whole).toBeGreaterThan(-50)
      expect(Math.abs(midway - whole), 'the held note from half way, against the note played through').toBeLessThan(2)
      // five rounds of a loop inside the note: as loud as one note (a stack of saws beats, so its level moves by a
      // couple of decibels from moment to moment; five notes on top of each other are 7 dB up)
      expect(Math.abs((await level(2, [2, 2.6], 3)) - whole), 'a loop inside the note').toBeLessThan(4)
    }
    // its sweep goes on from where it is, and a note that is over stays over
    await play(held('s("white").attack(0.01).sustain(1).release(0.02).gain(0.4).bpf(saw.range(300, 9000).segment(64))'), { seconds: 4 }, 0.2)
    await play(`setcpm(15)\n$: note("a2 ~ ~ ~").s("triangle").release(0.05)\n`, { seconds: 4 }, 0.2)
    expect(await level(2, null, 0.3)).toBeLessThan(-90)
  }, 120_000)

  test('a page that wraps what a source is started with hears a held note too, and a start that fails leaves nothing sounding', async () => {
    const code = `setcpm(15)\n$: s("white").attack(0.01).sustain(1).release(0.05).gain(0.4)\n$: s("bd*4").bank("vosclean")\n`
    await play(code, { seconds: 4 }, 0.2)
    const said = await page.evaluate(async () => {
      const w = window as any, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
      const level = async () => { const x = new Float32Array(2048); let top = 0; for (let i = 0; i < 10; i++) { await wait(25); w.__an.getFloatTimeDomainData(x); for (const v of x) top = Math.max(top, Math.abs(v)) } return top }
      const make = AudioContext.prototype.createBufferSource
      AudioContext.prototype.createBufferSource = function () {
        const n = make.call(this), start = n.start.bind(n)
        n.start = (...a: any[]) => start(...a)
        return n
      }
      await w.__player.play(2, null); await wait(200)
      const wrapped = await level()
      AudioContext.prototype.createBufferSource = make
      // (the pass being started cannot build its notes' gains: the start is refused whole)
      const gain = AudioContext.prototype.createGain
      let left = 1
      AudioContext.prototype.createGain = function () { if (left-- <= 0) throw new Error('no gain'); return gain.call(this) }
      const threw = await w.__player.play(0, null).then(() => false, () => true)
      await wait(500)
      const after = await level()
      AudioContext.prototype.createGain = gain
      return { wrapped, threw, after, playing: w.__player.playing }
    })
    expect(said.wrapped).toBeGreaterThan(0.02)
    expect(said).toMatchObject({ threw: true, playing: false })
    expect(said.after).toBeLessThan(1e-4)
  }, 60_000)

  test('with the kernel off the graph plays every note', async () => {
    const h = await play(piece(1800), { seconds: 4, compiled: false }, 0.8)
    expect(h.soundedAfterMs).toBeGreaterThan(0)
    expect(Math.abs(h.clock - 1)).toBeLessThan(0.1)
  }, 120_000)

  test('a page whose thread was held plays on', async () => {
    // A mono line of short notes with a long release: every note takes over a voice that still sounds, so its
    // envelope opens with a short curve. Built late, with its time already past, such a note used to have two
    // steps of that envelope land on one instant, which a browser refuses, and the pass built nothing after it.
    const code = `setcpm(120 / 4)
$: note("a2 c3 e3 a3 c3 e3 a3 c4").fast(2).s("sawtooth").mono(1).clip(0.4).attack(0.005).decay(0.1).sustain(0.6).release(0.5).lpf(2000).gain(0.5)
$: s("hh*16").bank("vosclean").gain(0.3)`
    const errors: string[] = []
    const onError = (e: Error) => errors.push(String(e))
    page.on('pageerror', onError)
    try {
      for (const compiled of [true, false]) {
        await play(code, { seconds: 4, loop: true, compiled }, 0.5)
        const after = await page.evaluate(async () => {
          const w = window as any
          const ctx: AudioContext = w.__ctx
          // hold the thread for longer than a stretch is built ahead, twice, at two places in the bar
          const hold = (ms: number) => { const end = performance.now() + ms; while (performance.now() < end); }
          hold(450)
          await new Promise((r) => setTimeout(r, 330))
          hold(450)
          // what was sounding has rung out a second on: anything heard then was built after the holds
          await new Promise((r) => setTimeout(r, 1000))
          const at = w.__player.position()
          let quiet = 0, reads = 0
          const t0 = ctx.currentTime
          while (ctx.currentTime < t0 + 1) { await new Promise((r) => setTimeout(r, 15)); reads++; if (w.__peak() < 1e-4) quiet++ }
          return { quiet, reads, moved: w.__player.position() !== at, playing: w.__player.playing }
        })
        expect(errors, compiled ? 'with the kernel' : 'with the graph alone').toEqual([])
        expect(after.playing).toBe(true)
        expect(after.reads).toBeGreaterThan(20)
        // (a line of notes with a hat on every sixteenth is never silent for long)
        expect(after.quiet / after.reads, 'the share of the next second that was silent').toBeLessThan(0.2)
      }
    } finally { page.off('pageerror', onError) }
  }, 120_000)

  test('a page whose timers come once a second plays on', async () => {
    // What a browser does to a page nobody is looking at (a tab behind another, a window covered or put away):
    // its timers run once a second, sound or no sound. The audio thread's clock is not a timer.
    const code = `setcpm(120 / 4)
$: s("hh*16").bank("vosclean").gain(0.5)
$: note("a2*8").s("triangle").decay(0.08).sustain(0).gain(0.5)`
    await page.evaluate(() => {
      const w = window as any
      w.__interval = window.setInterval
      window.setInterval = ((fn: TimerHandler, ms?: number, ...rest: unknown[]) => w.__interval.call(window, fn, Math.max(1000, ms ?? 0), ...rest)) as typeof window.setInterval
    })
    try {
      await play(code, { seconds: 8 }, 0.6)
      const r = await page.evaluate(async () => {
        const w = window as any
        const ctx: AudioContext = w.__ctx
        let quiet = 0, reads = 0
        const t0 = ctx.currentTime
        while (ctx.currentTime < t0 + 3) { await new Promise((res) => setTimeout(res, 15)); reads++; if (w.__peak() < 1e-4) quiet++ }
        return { quiet, reads, playing: w.__player.playing }
      })
      expect(r.playing).toBe(true)
      expect(r.reads).toBeGreaterThan(60)
      // (a hat on every sixteenth: played where it belongs it is never silent for long, and built once a second
      // most of its notes are over before they are set)
      expect(r.quiet / r.reads, 'the share of three seconds that was silent').toBeLessThan(0.1)
    } finally {
      await page.evaluate(() => { const w = window as any; window.setInterval = w.__interval })
    }
  }, 120_000)

  test('a round that is over is let go once it is silent, and not while it rings', async () => {
    // Every round is a pass of its own with its buses and its master. One that still rings must be heard out;
    // one that has gone silent is only work for the audio thread. A pass is listened to through an analyser
    // that is taken off when the pass is let go: those are counted.
    const rounds = async (code: string) => {
      await page.evaluate(async () => {
        const w = window as any
        // (whatever the test before left ringing is let go first, so that it is not counted here)
        await w.__player?.stop()
        await new Promise((res) => setTimeout(res, 1200))
        w.__gone = 0
        w.__off ??= AnalyserNode.prototype.disconnect
        AnalyserNode.prototype.disconnect = function (this: AnalyserNode, ...a: unknown[]) { w.__gone++; return w.__off.apply(this, a) } as typeof AnalyserNode.prototype.disconnect
      })
      await play(code, { seconds: 4 }, 0.3)
      return page.evaluate(async () => {
        const w = window as any
        await w.__player.play(0, [0, 1])
        await new Promise((res) => setTimeout(res, 5200))
        const gone = w.__gone
        AnalyserNode.prototype.disconnect = w.__off
        return gone as number
      })
    }
    // short dry notes: a round is silent a moment after it ends
    expect(await rounds('setcpm(120 / 4)\n$: note("a2*8").s("triangle").decay(0.05).sustain(0).gain(0.5)'), 'rounds let go in five seconds').toBeGreaterThanOrEqual(2)
    // an echo that takes ten seconds to die away: every round still rings
    expect(await rounds('setcpm(120 / 4)\n$: note("a2*8").s("triangle").decay(0.05).sustain(0).gain(0.5).orbit(1)\nmix(1, { send: { 8: 0.8 } })\nmix(8, { delay: 1, delaytime: 0.15, delayfeedback: 0.9 })'), 'rounds let go while they ring').toBe(0)
  }, 120_000)

  describe('rendered ahead of the clock', () => {
    // a held sine, the same in every bar: a hole is a silence in it, and a seam that does not fit a corner in its curve
    const held = 'setcpm(120 / 4)\n$: note("a3").s("sine").attack(0.02).release(0.02).sustain(1).clip(1).gain(0.5)\n$: note("e4*2").s("sine").attack(0.02).release(0.02).sustain(1).clip(1).gain(0.2)'
    /** play it with a render ahead, and read what is heard: every sample of the time from its first sound */
    const listen = (code: string, o: { seconds: number; loop?: [number, number]; from?: number; listen: number; hear?: number; slow?: [number, number, number]; ahead?: boolean }) => page.evaluate(async (o) => {
      const w = window as any
      await w.__player?.stop()
      const resume = OfflineAudioContext.prototype.resume
      // (each step of a render, 128 ms of the piece, is held so many ms, and so many more from a second on)
      const slowFrom = performance.now()
      if (o.slow) OfflineAudioContext.prototype.resume = function (this: OfflineAudioContext) { const [ms, after, then] = o.slow!; return new Promise((r) => setTimeout(() => r(resume.call(this)), performance.now() - slowFrom > after * 1000 ? then : ms)) }
      await w.__ctx?.close().catch(() => {})
      const ctx: AudioContext = (w.__ctx = new AudioContext({ sampleRate: 48000 }))
      await ctx.resume()
      const src = `registerProcessor('t-rec', class extends AudioWorkletProcessor { process(i) { const x = i[0][0]; this.port.postMessage(x ? x.slice() : new Float32Array(128)); return true } })`
      await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([src], { type: 'application/javascript' })))
      const rec = new AudioWorkletNode(ctx, 't-rec', { numberOfOutputs: 1 })
      const got: Float32Array[] = []
      rec.port.onmessage = (m) => got.push(m.data)
      rec.connect(ctx.destination)
      const player = (w.__player = await w.__live.playLive(w.__live.planLive(o.code, { seconds: o.seconds }), { context: ctx, destination: rec, from: o.from, loop: o.loop ?? null, ahead: o.ahead ?? true }))
      const trail: boolean[] = []
      const t0 = performance.now()
      let heard = false, off = 0
      while (performance.now() - t0 < o.listen * 1000) {
        await new Promise((r) => setTimeout(r, 50))
        trail.push(player.ahead)
        if (o.hear && !heard && performance.now() - t0 > o.hear * 1000) { heard = true; player.setLevels({ 1: 0.9 }) }
        const p = player.position(), want = player.started.from + ctx.currentTime - player.started.at - (ctx.outputLatency || 0) - 145 / 48000
        // (before the first sound it rests at the start)
        if (!o.loop && want > 0) off = Math.max(off, Math.abs(p - want))
      }
      OfflineAudioContext.prototype.resume = resume
      const x = new Float32Array(got.length * 128)
      got.forEach((g, i) => x.set(g, i * 128))
      await player.stop()
      // (the first note's rise is left out)
      let i = x.findIndex((v) => Math.abs(v) > 0.05) + 9600
      // (a note here begins and ends on the second, with a corner of its own: every corner falls at one place of the
      // second, and a block that is missing, out of place or at another level makes one that does not. The place is
      // read off the sound: currentFrame is a block behind now and then while another context renders)
      let quiet = 0, place = -1, ends = 0, seam = 0
      for (let run = 0; i < x.length - 1; i++) {
        run = Math.abs(x[i]) < 1e-4 ? run + 1 : 0
        if (run > quiet) quiet = run
        const bend = Math.abs(x[i + 1] - 2 * x[i] + x[i - 1])
        if (bend < 0.005) continue
        if (place < 0) place = i
        const off = (i - place) % 48000
        if (Math.min(off, 48000 - off) <= 4) ends++
        else seam = Math.max(seam, bend)
      }
      return { trail, quietMs: quiet / 48, ends, seam, off }
    }, { code, ...o })

    test('a render takes over with no hole and no seam, at the piece\'s own time', async () => {
      const r = await listen(held, { seconds: 20, listen: 7 })
      expect(r.trail.at(-1), 'a render is heard').toBe(true)
      expect(r.trail[0], 'voices in the context are heard first').toBe(false)
      expect(r.quietMs).toBeLessThan(25)
      expect(r.ends, 'corners where the notes end').toBeGreaterThan(3)
      expect(r.seam, 'the largest corner anywhere else').toBe(0)
      expect(r.off, 'how far the position left the clock, seconds').toBeLessThan(0.06)
    }, 60_000)

    test('a short stretch goes round from one render, and a change by hand is taken by voices again', async () => {
      const r = await listen(held, { seconds: 8, loop: [2, 4], listen: 15, hear: 9 })
      const first = r.trail.indexOf(true)
      expect(first).toBeGreaterThan(0)
      const back = r.trail.indexOf(false, first)
      expect(back, 'the change goes back to voices').toBeGreaterThan(first)
      expect(r.trail.indexOf(true, back), 'and a render takes over again').toBeGreaterThan(back)
      expect(r.quietMs).toBeLessThan(25)
      expect(r.ends, 'corners where the notes end').toBeGreaterThan(3)
      expect(r.seam, 'the largest corner anywhere else').toBe(0)
    }, 60_000)

    test('a row silenced while a render waits to take over is not heard from it', async () => {
      await play(held, { seconds: 60, ahead: true }, 0.3)
      const heard = await page.evaluate(async () => {
        const w = window as any, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
        const heard: number[] = []
        // (a change sends the player to its voices; a render is asked for a second later, and takes over when it is ready)
        for (let after = 1000; after <= 1400; after += 50) {
          w.__player.hear(null)
          await wait(after)
          w.__player.hear([])
          await wait(170)
          let top = 0
          for (const end = performance.now() + 700; performance.now() < end; await wait(10)) top = Math.max(top, w.__peak())
          heard.push(top)
        }
        return heard
      })
      for (const top of heard) expect(top, `heard after it: ${heard.map((v) => v.toFixed(3))}`).toBeLessThan(1e-3)
    }, 60_000)

    test('a render that does not keep up is never heard, and nothing stops for it', async () => {
      const r = await listen(held, { seconds: 90, listen: 14, slow: [160, 0, 160] })
      expect(r.trail.includes(true), 'a render is heard').toBe(false)
      expect(r.quietMs, 'the longest silence').toBeLessThan(25)
      expect(r.seam, 'the largest corner anywhere but where a note ends').toBe(0)
      expect(r.off, 'how far the position left the clock, seconds').toBeLessThan(0.06)
    }, 60_000)

    test('a render that comes to a stand while it is heard gives way to voices before it runs out', async () => {
      const r = await listen(held, { seconds: 90, listen: 16, slow: [50, 5, 3000] })
      const first = r.trail.indexOf(true)
      expect(first, 'a render is heard').toBeGreaterThan(0)
      expect(r.trail.at(-1), 'voices in the context at the end').toBe(false)
      expect(r.quietMs, 'the longest silence').toBeLessThan(25)
      expect(r.seam, 'the largest corner anywhere but where a note ends').toBe(0)
      expect(r.off, 'how far the position left the clock, seconds').toBeLessThan(0.06)
    }, 60_000)

    test('a long stretch goes round with no hole, its next round rendered in time or not', async () => {
      for (const slow of [undefined, [50, 7, 3000]] as const) {
        const r = await listen(held, { seconds: 60, loop: [2, 34], from: 22, listen: 18, slow: slow && [...slow] })
        expect(r.trail.includes(true), 'a render is heard').toBe(true)
        expect(r.quietMs, 'the longest silence').toBeLessThan(25)
        expect(r.seam, 'the largest corner anywhere but where a note ends').toBe(0)
      }
    }, 90_000)

    test('a piece that voices cannot play in time holds its place, and goes on from there once it is rendered', async () => {
      const r = await page.evaluate(async (code) => {
        const w = window as any, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
        await w.__player?.stop()
        await w.__ctx?.close().catch(() => {})
        const ctx: AudioContext = (w.__ctx = new AudioContext({ sampleRate: 48000 }))
        await ctx.resume()
        const an = ctx.createAnalyser(), x = new Float32Array(2048)
        an.fftSize = 2048
        an.connect(ctx.destination)
        const peak = () => { an.getFloatTimeDomainData(x); return x.reduce((m, v) => Math.max(m, Math.abs(v)), 0) }
        // (a render held 40 ms at each 128 ms of the piece, so a place is held for about a second)
        const resume = OfflineAudioContext.prototype.resume
        OfflineAudioContext.prototype.resume = function (this: OfflineAudioContext) { return new Promise((r) => setTimeout(() => r(resume.call(this)), 40)) }
        // (a browser that says every buffer was missed, from 1.5 s on)
        const t0 = ctx.currentTime
        Object.defineProperty(ctx, 'playbackStats', { get: () => ({ underrunEvents: Math.max(0, Math.floor((ctx.currentTime - t0 - 1.5) * 47)) }) })
        const player = (w.__player = await w.__live.playLive(w.__live.planLive(code, { seconds: 60 }), { context: ctx, destination: an }))
        const watch = async (seconds: number) => {
          const line: { at: number; wall: number; clock: number; peak: number; ahead: boolean }[] = []
          for (const end = performance.now() + seconds * 1000; performance.now() < end; await wait(40)) line.push({ at: player.position(), wall: performance.now() / 1000, clock: ctx.currentTime, peak: peak(), ahead: player.ahead })
          return line
        }
        /** how far the place moved while nothing was heard, the longest silence, and what the end is */
        const read = (line: Awaited<ReturnType<typeof watch>>) => {
          let moved = 0, silent = 0, back = 0
          for (let i = 1; i < line.length; i++) {
            if (line[i].at < line[i - 1].at) back = Math.max(back, line[i - 1].at - line[i].at)
            if (line[i].peak < 1e-3 && line[i - 1].peak < 1e-3) { silent += line[i].wall - line[i - 1].wall; moved += Math.max(0, line[i].at - line[i - 1].at) }
          }
          return { moved, silent, back, clock: line.at(-1)!.clock - line[0].clock, end: line.at(-1)!, from: line[0].at }
        }
        const first = read(await watch(8))
        // a change by hand goes to voices, which break again: held again, and on again
        player.setLevels({ 1: 0.5 })
        const second = read(await watch(6))
        // a pause and a play while the place is held
        player.setLevels({ 1: 0.7 })
        for (let i = 0, was = -1; i < 100 && was !== player.position(); i++) { was = player.position(); await wait(60) }
        const held = player.position()
        await player.pause()
        const paused = player.position()
        await wait(300)
        const quiet = peak()
        await player.play()
        const third = read(await watch(6))
        OfflineAudioContext.prototype.resume = resume
        return { first, second, third, held, paused, quiet }
      }, held)
      for (const k of ['first', 'second', 'third'] as const) {
        expect(r[k].clock, `${k}: the context's own clock ran`).toBeGreaterThan(5)
        expect(r[k].end.ahead, `${k}: a render is heard at the end`).toBe(true)
        expect(r[k].end.peak, `${k}: sound at the end`).toBeGreaterThan(0.1)
        expect(r[k].moved, `${k}: how far the place moved in silence, seconds`).toBeLessThan(0.15)
        expect(r[k].back, `${k}: how far the place went back, seconds`).toBeLessThan(0.1)
        expect(r[k].silent, `${k}: seconds of silence`).toBeLessThan(3)
        expect(r[k].end.at - r[k].from, `${k}: the piece went on`).toBeGreaterThan(2)
      }
      expect(r.paused).toBeCloseTo(r.held, 1)
      expect(r.quiet, 'silent at rest').toBeLessThan(1e-3)
    }, 60_000)
  })
})
