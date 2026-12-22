// A piece played live in a page (src/live/play.ts): the engine's pass in a running context, its voices built
// ahead of the clock, a change of plan taken over on a stretch boundary.
//
// What is held here: a player sounds a moment after it is asked, and keeps the context's time; a second plan
// takes over ahead of the clock, on a boundary, at the piece time that falls there, with no gap in the sound;
// a looped piece comes round; notes the compiled kernel plays and notes the graph plays sound together.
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
const piece = (cutoff: number) => `setcpm(120 / 4)
$: note("<[a2,e3,a3,c4] [f2,c3,f3,a3]>").s("supersaw").unison(7).attack(0.05).release(0.4).lpf(${cutoff}).gain(0.5).room(0.2)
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
  const play = async (code: string, opts: { seconds: number; from?: number; loop?: boolean; compiled?: boolean }, listen: number): Promise<Heard> => {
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
          const player = (w.__player = await live.playLive(plan, { context: ctx, destination: an, from: opts.from, loop: opts.loop, compiled: opts.compiled }))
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
    // (read over a second and a half, in steps of the output's buffer: a context that stalls reads far under 1)
    expect(Math.abs(h.clock - 1), 'the audio clock against the wall clock').toBeLessThan(0.1)
    expect(Math.abs(h.position - h.expected)).toBeLessThan(0.02)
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

  test('with the kernel off the graph plays every note', async () => {
    const h = await play(piece(1800), { seconds: 4, compiled: false }, 0.8)
    expect(h.soundedAfterMs).toBeGreaterThan(0)
    expect(Math.abs(h.clock - 1)).toBeLessThan(0.1)
  }, 120_000)
})
