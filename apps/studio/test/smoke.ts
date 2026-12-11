// The studio, end to end: a real folder, real renders, a real browser.
//
//   VOS_MUSIC_SOUNDS=<dir> pnpm --filter @vosjs/music-studio smoke
//
// It copies two of the engine's example pieces into a fresh project folder, starts the studio on it through
// the package's own bin, waits for the takes, and then walks the page in a headless browser: the map against
// numbers worked out here from the events, the transport, a part's lane and its statement, a second take from
// an edit on disk, a comparison, a blind pick, a piece that does not parse, and what the server refuses.
// STUDIO_SMOKE_DIR names the folder to work in (default: a new one in the system's temporary directory);
// STUDIO_SHOTS names a folder to leave screenshots in.
import { spawn, type ChildProcess } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pieceForm } from '@vosjs/music/node'
import { evaluate } from '@vosjs/music/pattern'
import { chromium, type Page } from 'playwright'
import type { BlindPick, Project } from '../src/shared/types.ts'

const ROOT = join(import.meta.dirname, '..')
const PIECES = join(ROOT, '..', '..', 'packages', 'music', 'test', 'golden', 'pieces')
if (!process.env.VOS_MUSIC_SOUNDS) { console.error('the smoke test renders, so it needs the sound files: set VOS_MUSIC_SOUNDS'); process.exit(2) }

const base = process.env.STUDIO_SMOKE_DIR ?? mkdtempSync(join(tmpdir(), 'vos-music-studio-'))
const project = join(base, 'project'), bare = join(base, 'empty')
for (const dir of [project, bare]) { rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }) }
copyFileSync(join(PIECES, 'x8-disco-funk.js'), join(project, 'disco-funk.js'))
copyFileSync(join(PIECES, 'x8-cinematic-hope.js'), join(project, 'cinematic-hope.js'))
const shots = process.env.STUDIO_SHOTS
if (shots) mkdirSync(shots, { recursive: true })

let failed = 0
const check = (ok: boolean, what: string, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}${detail ? `  (${detail})` : ''}`); if (!ok) failed++ }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** what the map should show, worked out here from the piece's own events */
function expected(code: string) {
  const piece = evaluate(code)
  const form = pieceForm(code)!
  const seconds = form.seconds
  const events = piece.events(seconds), partOf = piece.eventParts(seconds)
  const rows: { name: string | null; parts: number[]; events: number; lines: number[] }[] = []
  piece.partInfo.forEach((info, i) => {
    let row = info.label === undefined ? undefined : rows.find((r) => r.name === info.label)
    if (!row) { row = { name: info.label ?? null, parts: [], events: 0, lines: [] }; rows.push(row) }
    row.parts.push(i)
    row.lines.push(info.line)
  })
  for (const p of partOf) rows.find((r) => r.parts.includes(p))!.events++
  return { bars: Math.ceil(seconds * piece.cps - 1e-6), seconds, bpm: piece.cps * 240, rows, events: events.length }
}

const children: ChildProcess[] = []
function studio(folder: string, port: number): Promise<{ url: string; port: number }> {
  const child = spawn(process.execPath, [join(ROOT, 'bin', 'vos-music-studio.mjs'), folder, '--port', String(port)], { stdio: ['ignore', 'pipe', 'inherit'] })
  children.push(child)
  return new Promise((ok, no) => {
    let out = ''
    child.stdout!.on('data', (d: Buffer) => {
      out += d.toString()
      const m = /open at (http:\/\/127\.0\.0\.1:(\d+))/.exec(out)
      if (m) ok({ url: m[1], port: Number(m[2]) })
    })
    child.on('exit', (code) => no(new Error(`the studio ended (exit ${code}) before it opened: ${out}`)))
  })
}
const stopAll = () => { for (const c of children) if (c.exitCode === null) c.kill('SIGTERM') }
process.on('exit', stopAll)

/** a bare request, with whatever Host is asked for: the status it gets */
const status = (port: number, path: string, headers: Record<string, string> = {}, method = 'GET', body?: string) => new Promise<number>((ok, no) => {
  const req = request({ host: '127.0.0.1', port, path, method, headers }, (res) => { res.resume(); ok(res.statusCode ?? 0) })
  req.on('error', no)
  req.end(body)
})

async function until<T>(what: string, read: () => Promise<T | null | undefined | false>, ms = 300_000): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const v = await read()
    if (v) return v
    if (Date.now() > end) throw new Error(`waited ${ms / 1000} s for ${what}`)
    await sleep(250)
  }
}
const seconds = (clock: string) => { const [m, s] = clock.split(':'); return Number(m) * 60 + Number(s) }
/** the clock is written once a frame, so a reading waits for the frames after the last key or click */
const clockOf = async (page: Page) => {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  return seconds((await page.textContent('[data-testid=clock]')) ?? '0:0')
}
const playheadX = (page: Page) => page.$eval('[data-testid=playhead]', (el) => new DOMMatrix(getComputedStyle(el).transform).m41)

async function main() {
  const disco = expected(readFileSync(join(project, 'disco-funk.js'), 'utf8'))
  const hope = expected(readFileSync(join(project, 'cinematic-hope.js'), 'utf8'))
  const { url, port } = await studio(project, 4790)
  console.log(`studio at ${url}, project ${project}`)
  const projectNow = async () => (await (await fetch(`${url}/api/project`)).json()) as Project
  const t0 = Date.now()
  const first = await until('the first take of both pieces', async () => { const p = await projectNow(); return p.pieces.length === 2 && p.pieces.every((x) => x.takes.length === 1 && x.status.state === 'idle') && p })
  console.log(`both pieces rendered in ${((Date.now() - t0) / 1000).toFixed(1)} s`)

  const browser = await chromium.launch({ channel: process.env.VOS_MUSIC_BROWSER === 'chromium' ? undefined : 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  const trouble: string[] = []
  page.on('pageerror', (e) => trouble.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') trouble.push(m.text()) })
  const shot = async (name: string) => { if (shots) { await page.waitForTimeout(250); await page.screenshot({ path: join(shots, `${name}.png`) }) } }
  const theme = async (t: 'light' | 'dark') => { if ((await page.getAttribute('html', 'data-theme')) !== t) await page.click('[data-testid=theme]') }
  await page.goto(`${url}/?theme=light`)
  await page.evaluate(() => { (window as unknown as { smoke: number }).smoke = 1 })

  // ---- the map, against the numbers worked out here
  for (const [file, want] of [['cinematic-hope.js', hope], ['disco-funk.js', disco]] as const) {
    await page.click(`[data-testid=piece]:has-text("${file}")`)
    await page.waitForFunction((bars) => document.querySelector('[data-testid=plot]')?.getAttribute('data-bars') === String(bars), want.bars)
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid=row]').length === n, want.rows.length)
    const rows = await page.$$eval('[data-testid=row] .pick', (els) => els.map((el) => el.getAttribute('title') ?? ''))
    const counts = rows.map((t) => Number(/(\d+) events$/.exec(t)?.[1]))
    check((await page.getAttribute('[data-testid=plot]', 'data-bars')) === String(want.bars), `${file}: the map has ${want.bars} bars`)
    check(rows.length === want.rows.length, `${file}: the map has ${want.rows.length} part rows`, `page ${rows.length}`)
    check(JSON.stringify(counts) === JSON.stringify(want.rows.map((r) => r.events)), `${file}: each row holds the events of its statements (${want.events} in all)`, `page ${counts.join(' ')}`)
    const take = first.pieces.find((p) => p.file === file)!.takes[0]
    check(Math.abs(take.seconds - want.seconds) < 1e-6 && take.events === want.events && take.length === 'form', `${file}: the take is the piece's own form, ${want.seconds.toFixed(2)} s`)
  }

  await page.keyboard.press(String(disco.rows.findIndex((r) => r.name === 'guitar') + 1))
  await shot('open-light')
  await theme('dark')
  await shot('open-dark')
  await theme('light')

  // ---- the transport
  await page.waitForSelector('[data-testid=play]:not([disabled])')
  const headAtRest = await playheadX(page)
  await page.keyboard.press('Space')
  await page.waitForTimeout(1600)
  const t1 = await clockOf(page), headNow = await playheadX(page)
  check(t1 > 1 && t1 < 2.5, 'Space plays: the clock runs', `${t1.toFixed(1)} s after 1.6 s`)
  check(headNow > headAtRest + 5, 'the playhead moves across the map', `${headAtRest.toFixed(1)} to ${headNow.toFixed(1)} px`)
  await page.keyboard.press('Space')
  const held = await clockOf(page)
  await page.waitForTimeout(400)
  check((await clockOf(page)) === held, 'Space again pauses')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  const beat = await page.waitForFunction(() => document.querySelector('[data-testid=barbeat]')?.textContent === '3.1', undefined, { timeout: 2000 }).then(() => '3.1', () => page.textContent('[data-testid=barbeat]'))
  check(beat === '3.1', 'the right arrow goes on by a bar: two presses from bar 1 reach bar 3', `bar.beat ${beat}`)
  const box = (await page.$('[data-testid=plot]'))!
  const b = (await box.boundingBox())!
  await page.mouse.click(b.x + b.width * 0.5, b.y + 26 + 26 * 6.5)
  const mid = await clockOf(page)
  check(Math.abs(mid - disco.seconds / 2) < 0.2, 'a click on the map seeks there', `${mid.toFixed(1)} s of ${disco.seconds}`)

  // ---- a loop: the bar under the playhead, grown by one, played round
  await page.keyboard.press('l')
  await page.keyboard.press('Shift+ArrowRight')
  const loopWords = await page.textContent('[data-testid=loop]')
  check(loopWords === 'Loop bars 13 to 14' && (await page.getAttribute('[data-testid=loop]', 'aria-pressed')) === 'true', 'L loops the bar under the playhead and Shift with an arrow grows it', loopWords ?? '')
  await page.keyboard.press('Space')
  await page.waitForTimeout(4700)
  const round = await clockOf(page)
  check(round >= 24 && round < 26, 'the looped bars play round: 4.7 s on from 24.0 s, the clock is back inside them', `${round.toFixed(1)} s`)
  await page.keyboard.press('Space')
  await page.keyboard.press('Escape')
  check((await page.$('[data-testid=loop]')) === null, 'Escape lets the loop go')
  const rest = await clockOf(page)

  // ---- a part, its lane and its statement
  const bass = disco.rows.findIndex((r) => r.name === 'bass'), kick = disco.rows.findIndex((r) => r.name === 'kick'), brass = disco.rows.findIndex((r) => r.name === 'brass')
  await page.keyboard.press(String(bass + 1))
  check((await page.textContent('[data-testid=lane-title]')) === 'bass' && (await page.getAttribute('[data-testid=lanes]', 'data-kind')) === 'notes', 'a number selects a part: bass shows a piano roll')
  const lit = await page.$$eval('[data-testid=code] .line.sel', (els) => els.map((el) => Number(el.getAttribute('data-line'))))
  const others = disco.rows.filter((_, i) => i !== bass).flatMap((r) => r.lines)
  check(disco.rows[bass].lines.every((l) => lit.includes(l)) && !others.some((l) => lit.includes(l)), 'its statements are highlighted in the code, and no other part\'s', `lines ${lit.join(' ')}`)
  await page.keyboard.press(String(kick + 1))
  check((await page.getAttribute('[data-testid=lanes]', 'data-kind')) === 'hits', 'a drum part shows hit lanes')
  await page.click(`[data-testid=code] [data-line="${disco.rows[brass].lines[0]}"]`)
  check((await page.locator('[data-testid=row]').nth(brass).getAttribute('data-selected')) === 'true' && (await page.textContent('[data-testid=lane-title]')) === 'brass', 'a click on a statement selects its row')
  await page.locator('[data-testid=row] .pick').nth(bass).click()
  check((await page.$$eval('[data-testid=code] .line.sel', (els) => els.length)) === lit.length, 'a click on a row selects its statement')

  // ---- solo: the stems
  await page.keyboard.press('s')
  await page.waitForFunction(() => /play this take's stems/.test(document.querySelector('[data-testid=stemnote]')?.textContent ?? ''), undefined, { timeout: 60_000 })
  check(true, 'S solos the selected part from its stem, and the page says what stems are', (await page.textContent('[data-testid=stemnote]'))!.slice(0, 60))
  await page.keyboard.press('Space')
  await page.waitForTimeout(1200)
  await shot('playing-light')
  await theme('dark')
  await shot('playing-dark')
  await theme('light')
  check((await clockOf(page)) > rest + 0.8, 'the soloed part plays')
  await page.keyboard.press('s')
  await page.keyboard.press('m')
  check((await page.locator('[data-testid=row]').nth(bass).getAttribute('data-quiet')) === 'true', 'M mutes the selected part')
  await page.keyboard.press('m')

  // ---- a save on disk becomes a second take, with no reload
  const file = join(project, 'disco-funk.js')
  const code = readFileSync(file, 'utf8')
  writeFileSync(file, `${code}\n// part: bell\n$: note("<c6 e6 g6 e6>").s("triangle").release(0.4).gain(0.12).orbit(7)\n`)
  const said = await until('the page to say a render is under way', () => page.textContent('[data-testid=rendering]').catch(() => null), 30_000)
  check(/Reading the piece|Rendering: \d+ of \d+ done|Running the checks|Writing the take/.test(said), 'the page says the new save is rendering, by count', said.slice(0, 40))
  const counted = await until('a count of renders', async () => /Rendering: (\d+) of (\d+) done/.exec((await page.textContent('[data-testid=rendering]').catch(() => '')) ?? ''), 120_000)
  check(Number(counted[2]) === disco.rows.filter((r) => r.events > 0).length + 3, 'the count is of real renders: the mix, a stem for each part and the returns', counted[0])
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=take]').length === 2, undefined, { timeout: 300_000 })
  const change = await page.locator('[data-testid=take] [data-testid=change]').first().textContent()
  check(change === 'Adds bell.', 'the new take says what changed', change ?? '')
  check((await page.evaluate(() => (window as unknown as { smoke: number }).smoke)) === 1, 'the page was not reloaded')
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid=row]').length === n, disco.rows.length + 1)
  check(true, 'the page follows the new take: one more row on the map')
  const again = await status(port, '/api/project')
  const after = await projectNow()
  check(again === 200 && after.pieces.find((p) => p.file === 'disco-funk.js')!.takes.length === 2, 'both takes are kept')

  // ---- a comparison: both takes at the same place, switched on a key
  await page.waitForSelector('[data-testid=play]:not([disabled])')
  if ((await page.getAttribute('[data-testid=play]', 'aria-pressed')) !== 'true') await page.keyboard.press('Space')
  await page.keyboard.press('c')
  await page.waitForSelector('[data-testid=compare]')
  await page.waitForSelector('[data-testid=play]:not([disabled])')
  await page.waitForTimeout(700)
  const rowsA = await page.$$eval('[data-testid=row]', (els) => els.length)
  const before = await clockOf(page)
  await page.keyboard.press('b')
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid=row]').length !== n, rowsA)
  const afterSwitch = await clockOf(page)
  check((await page.getAttribute('[data-testid=hear-b]', 'aria-pressed')) === 'true', 'B switches to the other take', `the map goes from ${rowsA} rows to ${await page.$$eval('[data-testid=row]', (els) => els.length)}`)
  check(afterSwitch >= before && afterSwitch - before < 0.5 && (await page.getAttribute('[data-testid=play]', 'aria-pressed')) === 'true', 'the switch keeps the place and keeps playing', `${before.toFixed(1)} s then ${afterSwitch.toFixed(1)} s`)
  await page.keyboard.press('a')
  check((await page.getAttribute('[data-testid=hear-a]', 'aria-pressed')) === 'true', 'A switches back')
  await shot('compare')

  // ---- blind: A and B in a random order, a pick, the reveal, the line in picks.jsonl
  await page.click('[data-testid=blind]')
  await page.waitForSelector('[data-testid=hidden-map]')
  check((await page.$('[data-testid=stage]')) === null && (await page.$('[data-testid=code]')) === null, 'blind puts the map and the code away')
  check(!/\d\d:\d\d/.test((await page.textContent('[data-testid=hear-a]')) ?? ''), 'and does not say which take is A')
  await page.keyboard.press('b')
  await page.waitForTimeout(300)
  await page.click('[data-testid=pick-b]')
  await page.waitForFunction(() => /kept in/.test(document.querySelector('[data-testid=compare-said]')?.textContent ?? ''))
  const reveal = (await page.textContent('[data-testid=compare-said]')) ?? ''
  check(/^You preferred B, the take from /.test(reveal), 'a pick is taken and then revealed', reveal.slice(0, 70))
  const picksFile = join(project, '.vos-music', 'picks.jsonl')
  const picks = existsSync(picksFile) ? readFileSync(picksFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as BlindPick) : []
  const ids = after.pieces.find((p) => p.file === 'disco-funk.js')!.takes.map((t) => t.id).sort()
  check(picks.length === 1 && picks[0].piece === 'disco-funk.js' && picks[0].picked === picks[0].b && JSON.stringify([picks[0].a, picks[0].b].sort()) === JSON.stringify(ids) && picks[0].switches === 1, 'the pick is appended to picks.jsonl', JSON.stringify(picks[0] ?? null))
  await page.click('[data-testid=compare-done]')
  await page.keyboard.press('Space')

  // ---- a piece that does not parse: the error in words, and the last good take still plays
  writeFileSync(file, `${code}\n$: note("c3 e3"\n`)
  await page.waitForSelector('[data-testid=failed]', { timeout: 60_000 })
  const words = (await page.textContent('[data-testid=error-words]')) ?? ''
  check(/^The piece does not parse\. Line \d+, column \d+: /.test(words), 'a piece with a syntax error shows the error in words', words)
  check((await page.$$eval('[data-testid=take]', (els) => els.length)) === 2, 'no take is made of it, and the two takes stay')
  await page.waitForSelector('[data-testid=play]:not([disabled])')
  await page.keyboard.press('Home')
  await page.keyboard.press('Space')
  await page.waitForTimeout(1500)
  const still = await clockOf(page)
  check(still > 0.9, 'the last good take still plays', `${still.toFixed(1)} s`)
  await page.keyboard.press('Space')
  await shot('error')
  check((await page.$('[data-testid=keys]')) === null, 'the keys are out of the way until asked for')
  await page.keyboard.press('?')
  check((await page.$('[data-testid=keys]')) !== null, '? shows the keys')
  await page.keyboard.press('Escape')

  // ---- the same code again is not rendered again
  writeFileSync(file, code)
  await until('the first take to be the file again', async () => { const p = (await projectNow()).pieces.find((x) => x.file === 'disco-funk.js')!; return p.status.state === 'idle' && p.current === first.pieces.find((x) => x.file === 'disco-funk.js')!.takes[0].id && p.takes.length === 2 }, 30_000)
  check(true, 'saving code that already has a take renders nothing: the take is found by its key')

  // ---- what the server refuses
  const take = after.pieces[0].takes[0], where = `/api/take/${encodeURIComponent(take.piece)}/${take.id}`
  const refusals: [string, number, number][] = [
    ['its own address', await status(port, '/api/project'), 200],
    ['a foreign Host', await status(port, '/api/project', { Host: 'evil.example' }), 403],
    ['a foreign Host with the right port', await status(port, '/', { Host: `evil.example:${port}` }), 403],
    ['a take file', await status(port, `${where}/take.json`), 200],
    ['a path that climbs out of the take', await status(port, `${where}/..%2F..%2F..%2F..%2Fdisco-funk.js`), 400],
    ['a path with .. in it', await status(port, `${where}/../../../../disco-funk.js`), 400],
    ['the project folder itself', await status(port, '/disco-funk.js'), 404],
    ['a file outside the project', await status(port, '/..%2F..%2F..%2Fetc%2Fpasswd'), 400],
    ['a file in a take\'s folder that is not one of a take\'s files', await status(port, `${where}/notes.txt`), 404],
    ['a stem name with a slash hidden in it', await status(port, `${where}/stems/..%2Ftake.json`), 400],
    ['a pick from another site', await status(port, '/api/picks', { 'Content-Type': 'application/json', Origin: 'http://evil.example' }, 'POST', '{}'), 403],
    ['a pick that is not JSON', await status(port, '/api/picks', { 'Content-Type': 'text/plain' }, 'POST', '{}'), 403],
  ]
  for (const [what, got, want] of refusals) check(got === want, `${what}: ${got}`, got === want ? '' : `wanted ${want}`)

  // ---- an empty folder says what to put in it
  const none = await studio(bare, port + 1)
  const page2 = await context.newPage()
  await page2.goto(`${none.url}/?theme=light`)
  await page2.waitForSelector('[data-testid=empty]')
  const emptyWords = (await page2.textContent('[data-testid=empty]')) ?? ''
  check(/No pieces yet/.test(emptyWords) && /\$:/.test(emptyWords), 'an empty folder says what to put in it')
  if (shots) await page2.screenshot({ path: join(shots, 'empty.png') })

  check(trouble.length === 0, 'the page logged no errors', trouble.join(' | ').slice(0, 300))
  await browser.close()
}

main().then(
  () => { stopAll(); console.log(failed ? `\n${failed} check(s) failed` : '\nevery check passed'); process.exit(failed ? 1 : 0) },
  (e) => { stopAll(); console.error(e); process.exit(1) },
)
