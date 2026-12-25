// A piece built in a page (src/live): planned from its code, its sound files fetched from the published
// set's address, the mix and every row alone handed over stretch by stretch.
//
// What is held here: the mix a page builds is the audio the Node renderer gives for the same piece, handed
// over in order and covering it exactly; more than one row sounds alone; a build that is stopped ends; and a
// piece that does not parse is refused in a sentence. (That each row is what a stem render gives is held by
// split.render.test.ts, on the same pass.)
// The sound host is answered from the sounds directory, so nothing here reaches the network.
//
// Needs a browser and the sounds directory ($VOS_MUSIC_SOUNDS); without the sounds the file is skipped.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, normalize, sep } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import type { Page } from 'playwright'
import { PAGE_BUNDLE } from '../src/node/bundle.ts'
import { renderEvents } from '../src/node/index.ts'
import { planLive } from '../src/live/plan.ts'
import type { Stereo } from '../src/master/loudness.ts'
import { SOUNDS_HOST } from '../src/sounds/hosted.ts'
import { SOUNDS_VERSION } from '../src/sounds/files.ts'
import { closeBrowser, sharedBrowser, SOUNDS } from './helpers/render.ts'

const HERE = import.meta.dirname
const codeOf = (name: string) => readFileSync(join(HERE, 'golden/pieces', `${name}.js`), 'utf8')
function diffDb(a: Stereo, b: Stereo): number {
  let top = 0
  for (let c = 0; c < 2; c++) for (let i = 0; i < Math.max(a[c].length, b[c].length); i++) top = Math.max(top, Math.abs((a[c][i] ?? 0) - (b[c][i] ?? 0)))
  return top > 0 ? 20 * Math.log10(top) : -Infinity
}

/** what the page answers: the plan's facts, and the build's mix and rows as base64 float32 */
interface Built { seconds: number; rows: number; frames: number; chunks: number; mix: [string, string]; rowPeaks: number[]; missing: string[]; failed: string[] }

const f32 = (b64: string) => { const b = Buffer.from(b64, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4) }

describe.skipIf(!SOUNDS)('a piece built in a page', () => {
  let page: Page
  const asked: string[] = []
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
        return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><script src="/live.js"></script>' })
      }
      // the sound host: only a file of this set's version
      if (url.origin !== SOUNDS_HOST || !url.pathname.startsWith(prefix)) return route.fulfill({ status: 404, body: 'not found' })
      asked.push(url.pathname)
      const file = normalize(join(dir, decodeURIComponent(url.pathname.slice(prefix.length))))
      if (!file.startsWith(dir + sep) || !existsSync(file) || !statSync(file).isFile()) return route.fulfill({ status: 404, body: 'not found' })
      return route.fulfill({ path: file, headers: { 'access-control-allow-origin': '*' } })
    })
    await page.goto('https://live.local/')
  }, 120_000)
  afterAll(closeBrowser)

  const buildIn = (code: string, seconds: number, stopAfter = 0, mixAlone = false) => page.evaluate(async ([code, seconds, stopAfter, mixAlone]) => {
    const live = (window as any).__live
    const plan = live.planLive(code, { seconds })
    const frames = Math.ceil(plan.seconds * 48000)
    const mix = [new Float32Array(frames), new Float32Array(frames)]
    const rowPeaks: number[] = new Array(plan.view.rows.length).fill(0)
    const b64 = (a: Float32Array) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s) }
    const stop = new AbortController()
    let chunks = 0, expected = 0
    const progress: number[] = []
    const began = performance.now()
    let built: any
    try {
      built = await live.buildLive(plan, {
        signal: stop.signal,
        ...(mixAlone ? { rows: false, onProgress: (s: number) => { progress.push(s) } } : {}),
        onChunk: (c: any) => {
          if (c.start !== expected) throw new Error(`a stretch out of order: ${c.start}, expected ${expected}`)
          expected = c.start + c.frames
          chunks++
          if (c.mix) { mix[0].set(c.mix[0], c.start); mix[1].set(c.mix[1], c.start) }
          for (const r of c.rows) for (let ch = 0; ch < 2; ch++) {
            const a = r.channels[ch]
            for (let i = 0; i < a.length; i++) { const x = Math.abs(a[i]); if (x > rowPeaks[r.row]) rowPeaks[r.row] = x }
          }
          if (stopAfter && chunks >= stopAfter) stop.abort()
        },
      })
    } catch (e) {
      return { error: (e as Error).name, chunks, expected }
    }
    return { seconds: plan.seconds, rows: plan.view.rows.length, frames: built.frames, covered: expected, chunks, mix: [b64(mix[0]), b64(mix[1])], rowPeaks, missing: built.missing, failed: built.failed, progress, ms: Math.round(performance.now() - began) }
  }, [code, seconds, stopAfter, mixAlone] as const) as unknown as Promise<Built & { error?: string; covered: number; progress: number[]; ms: number }>

  // the Node render of the first 24 s of x8-disco-funk, which both builds of it are held to: made once
  let disco: ReturnType<typeof renderEvents> | undefined
  const discoInNode = () => (disco ??= (async () => {
    const plan = planLive(codeOf('x8-disco-funk'), { seconds: 24 })
    return renderEvents(plan.events, { seconds: 24, cps: plan.cps, seed: 1, mix: plan.mix, browser: await sharedBrowser(), ...(plan.bounces.length ? { bounces: plan.bounces } : {}) })
  })())

  test('its mix is the audio the Node renderer gives, in order and whole', async () => {
    const code = codeOf('x8-disco-funk'), seconds = 24
    const plan = planLive(code, { seconds })
    const node = await discoInNode()
    const b = await buildIn(code, seconds)
    expect(b.error).toBeUndefined()
    expect(b.failed, 'every sound file arrived from the set\'s address').toEqual([])
    expect(asked.length).toBeGreaterThan(0)
    expect(b.rows).toBe(plan.view.rows.length)
    expect(b.covered, 'the stretches cover the piece exactly').toBe(b.frames)
    const mix: Stereo = [f32(b.mix[0]), f32(b.mix[1])]
    expect(diffDb(mix, [new Float32Array(0), new Float32Array(0)]), 'the mix sounds').toBeGreaterThan(-20)
    expect(diffDb(mix, node.audio), 'the page\'s mix against the Node render').toBeLessThan(-100)
    expect(b.rowPeaks.filter((p) => p > 0).length, 'rows that sound').toBeGreaterThan(1)
  }, 600_000)

  test('the mix alone is the same mix, with no rows, and says how far it has got', async () => {
    const code = codeOf('x8-disco-funk'), seconds = 24
    const node = await discoInNode()
    const b = await buildIn(code, seconds, 0, true)
    expect(b.error).toBeUndefined()
    expect(b.failed).toEqual([])
    expect(b.covered, 'the stretches cover the piece exactly').toBe(b.frames)
    expect(b.rowPeaks.every((p) => p === 0), 'no row is handed over').toBe(true)
    expect(diffDb([f32(b.mix[0]), f32(b.mix[1])], node.audio), 'the mix alone against the Node render').toBeLessThan(-100)
    // (told as the render goes, in order, and never past the piece)
    expect(b.progress.length).toBeGreaterThan(10)
    expect(b.progress.every((s, i) => s > 0 && s <= seconds && (i === 0 || s > b.progress[i - 1]))).toBe(true)
  }, 600_000)

  test('the mix alone, stopped, ends at once', async () => {
    const r = await page.evaluate(async (code) => {
      const live = (window as any).__live
      const plan = live.planLive(code, { seconds: 24 })
      const stop = new AbortController()
      const began = performance.now()
      let chunks = 0, reached = 0
      try {
        await live.buildLive(plan, { rows: false, signal: stop.signal, onChunk: () => { chunks++ }, onProgress: (s: number) => { reached = s; if (s > 2) stop.abort() } })
        return { error: 'none', chunks, reached, ms: 0 }
      } catch (e) { return { error: (e as Error).name, chunks, reached, ms: Math.round(performance.now() - began) } }
    }, codeOf('x8-disco-funk'))
    expect(r.error).toBe('AbortError')
    expect(r.chunks).toBe(0)
    // (the render cannot be stopped part-way and is let run out: the build ends without waiting for it)
    expect(r.reached, 'seconds of the 24 the render had got to when the build ended').toBeLessThan(12)
  }, 600_000)

  test('shared returns are the render\'s too, a recorded room among them', async () => {
    const code = `setcpm(30)
$: note("c4 ~ e4 ~").s("triangle").decay(0.1).sustain(0).orbit(1)
$: s("~ cp").bank("RolandTR909").orbit(2)
mix(1, { send: { 8: "<0.2 0.6>", 9: 0.3 } })
mix(2, { send: { 9: 0.4 } })
mix(8, { delay: 1, delaysync: "3/16", pingpong: 1, send: { 9: 0.4 } })
mix(9, { room: 1, roomtype: "ir", roomir: "standrews", comp: -30, ratio: 3 })`
    const plan = planLive(code, { seconds: 6 })
    const node = await renderEvents(plan.events, { seconds: 6, cps: plan.cps, seed: 1, mix: plan.mix, browser: await sharedBrowser() })
    const b = await buildIn(code, 6)
    expect([b.error, b.failed, b.missing]).toEqual([undefined, [], []])
    expect(asked.some((x) => /standrews/i.test(x)), 'the room is fetched').toBe(true)
    expect(diffDb([f32(b.mix[0]), f32(b.mix[1])], node.audio)).toBeLessThan(-100)
  }, 600_000)

  test('a build that is stopped ends, and hands over nothing more', async () => {
    const b = await buildIn(codeOf('x8-disco-funk'), 24, 3)
    expect(b.error).toBe('AbortError')
    expect(b.chunks).toBe(3)
  }, 600_000)

  test('a piece that does not parse is refused in a sentence', async () => {
    const said = await page.evaluate(() => { try { (window as any).__live.planLive('$: s("bd*4"'); return '' } catch (e) { return `${(e as Error).name}: ${(e as Error).message}` } })
    expect(said).toMatch(/The piece does not parse\. Line 1/)
  })
})
