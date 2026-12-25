// What a render plays and what it says it played: anything by default, with a record; held to a sound
// set, it stops in words at the first thing outside the set.
import { createServer, type Server } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { encodeWav24 } from '../src/master/index.ts'
import { launchBrowser, renderPiece, SoundSetError } from '../src/node/index.ts'
import { levelDb } from '../src/node/measure.ts'

const sounds = process.env.VOS_MUSIC_SOUNDS
const PIECE = `setcpm(120 / 4)
$: s("bd*4").bank("RolandTR909")
$: note("<c3 eb3>").s("piano")
$: note("c4 e4 g4 b4").s("gm_epiano1")`
const CC0_PIECE = PIECE.split('\n').slice(0, 3).join('\n')

describe.skipIf(!sounds)('sound sets', () => {
  let browser: Browser
  let server: Server
  let address = ''
  const dir = mkdtempSync(join(tmpdir(), 'vos-music-pack-'))
  beforeAll(async () => {
    browser = await launchBrowser()
    // a pack of our own making: one 0.3 s tone, in a file whose name is awkward on purpose
    const sr = 48000
    const tone = Float32Array.from({ length: sr * 0.3 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 330 * i) / sr) * Math.exp(-i / (sr * 0.08)))
    mkdirSync(join(dir, 'hits'))
    writeFileSync(join(dir, 'hits', 'tone #1.wav'), encodeWav24([tone, tone], sr))
    writeFileSync(join(dir, 'strudel.json'), JSON.stringify({ tone: ['hits/tone #1.wav'] }))
    server = createServer((req, res) => {
      try { res.end(readFileSync(join(dir, decodeURIComponent(new URL(req.url!, 'http://x').pathname)))) } catch { res.statusCode = 404; res.end() }
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    address = `http://127.0.0.1:${(server.address() as { port: number }).port}/`
  })
  afterAll(async () => { await browser?.close(); server?.close() })
  // the piece with no pack, which a pack's tone is heard against: rendered once for both ways of loading the pack
  let withoutPack: ReturnType<typeof renderPiece> | undefined

  test('held to no set, a piece plays whatever it names and the render lists the credit it owes', async () => {
    const r = await renderPiece(PIECE, { seconds: 4, browser })
    const p = r.provenance
    expect(r.missing).toEqual([])
    expect(p.sounds.set).toBeNull()
    expect(p.licenses).toEqual(['CC BY 4.0', 'CC0 1.0'])
    expect(p.credits.map((c) => [c.sound, c.license])).toEqual([['keys.rhodes', 'CC BY 4.0']])
    expect(p.credits[0].credit).toContain('jRhodes3d by Jeff Learman')
    expect(new Set(p.files.map((f) => f.sound))).toEqual(new Set(['vos909', 'piano.grand', 'keys.rhodes']))
    for (const f of p.files) { expect(f.sha256).toMatch(/^[0-9a-f]{64}$/); expect(f.changed).toBeUndefined() }
    expect(p.code.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(p.engine.name).toBe('@vosjs/music')
  })

  test('held to cc0, a sound that needs a credit stops the render, by name', async () => {
    const err = await renderPiece(PIECE, { seconds: 4, sounds: 'cc0', browser }).then(() => null, (e) => e)
    expect(err).toBeInstanceOf(SoundSetError)
    expect(err.refused).toEqual([{ name: 'gm_epiano1', sound: 'keys.rhodes', license: 'CC BY 4.0' }])
    expect(err.message).toBe('the cc0 sound set does not hold this sound: gm_epiano1 (plays keys.rhodes): CC BY 4.0. Use other sounds, render with the cc-by set and credit them, or render without a sound set.')
  })

  test('held to cc-by, the same piece renders', async () => {
    const r = await renderPiece(PIECE, { seconds: 4, sounds: 'cc-by', browser })
    expect(r.provenance.sounds.set).toBe('cc-by')
    expect(r.provenance.credits).toHaveLength(1)
  })

  test('held to cc0, a piece of CC0 sounds is CC0 through and through', async () => {
    const r = await renderPiece(CC0_PIECE, { seconds: 4, sounds: 'cc0', browser })
    expect(r.provenance.licenses).toEqual(['CC0 1.0'])
    expect(r.provenance.credits).toEqual([])
    expect(r.provenance.packs).toEqual([])
  })

  for (const [how, from] of [['a directory', () => '.'], ['an address', () => address]] as const) {
    test(`a pack loaded from ${how} is heard, and the render says where each file came from`, async () => {
      const code = `samples('${from()}')\n${CC0_PIECE}\n$: s("~ tone ~ tone").gain(1.2)`
      const quiet = await (withoutPack ??= renderPiece(CC0_PIECE, { seconds: 4, browser }))
      const r = await renderPiece(code, { seconds: 4, browser, packsDir: dir })
      const p = r.provenance
      expect(r.missing).toEqual([])
      expect(r.failedUrls).toEqual([])
      expect(p.licenses).toEqual(['CC0 1.0', 'unknown'])
      expect(p.packs).toEqual([from()])
      expect(p.credits).toEqual([])
      const file = p.files.find((f) => f.license === 'unknown')!
      expect(file.sound).toBe('tone')
      expect(file.file.replaceAll('%20', ' ').replaceAll('%23', '#')).toContain('hits/tone #1.wav')
      expect(file.bytes).toBeGreaterThan(40000)
      // the tone is in the audio. Adding a sound moves the master's trim, so the two renders differ a
      // little everywhere; where the tone plays they differ by far more.
      const diff = r.audio[0].map((x, i) => x - quiet.audio[0][i])
      const before = levelDb([diff, diff], 0, 0.4 * 48000)
      const during = levelDb([diff, diff], 0.5 * 48000, 0.7 * 48000)
      expect(during).toBeGreaterThan(-30)
      expect(during - before).toBeGreaterThan(15)
    })
  }

  test('held to a set, a piece that loads a pack is stopped before anything is fetched', async () => {
    const code = `samples('http://127.0.0.1:9/never-asked/')\n${CC0_PIECE}`
    const err = await renderPiece(code, { seconds: 4, sounds: 'cc0', browser }).then(() => null, (e) => e)
    expect(err).toBeInstanceOf(SoundSetError)
    expect(err.message).toBe('the cc0 sound set holds no sounds from outside the engine, and the piece loads http://127.0.0.1:9/never-asked/. Use other sounds, or render without a sound set.')
  })

  test('a pack that is not there says so', async () => {
    const err = await renderPiece(`samples('./nothing-here')\n${CC0_PIECE}`, { seconds: 4, browser, packsDir: dir }).then(() => null, (e) => e)
    expect(err.message).toContain('the sound pack ./nothing-here has no sound map')
  })
})
