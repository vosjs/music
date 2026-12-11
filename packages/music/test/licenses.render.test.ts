// The licence gate, through a real render: a CC0 render refuses a credited sound in words, and what it
// does render says what it was made from.
import type { Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { launchBrowser, renderPiece, SoundSetError } from '../src/node/index.ts'

const sounds = process.env.VOS_MUSIC_SOUNDS
const PIECE = `setcpm(120 / 4)
$: s("bd*4").bank("RolandTR909")
$: note("<c3 eb3>").s("piano")
$: note("c4 e4 g4 b4").s("gm_epiano1")`

describe.skipIf(!sounds)('the licence gate', () => {
  let browser: Browser
  beforeAll(async () => { browser = await launchBrowser() })
  afterAll(async () => { await browser?.close() })

  test('a cc0 render refuses a sound that needs a credit, and names it', async () => {
    const err = await renderPiece(PIECE, { seconds: 4, sounds: 'cc0', browser }).then(() => null, (e) => e)
    expect(err).toBeInstanceOf(SoundSetError)
    expect(err.refused).toEqual([{ name: 'gm_epiano1', sound: 'keys.rhodes', license: 'CC BY 4.0' }])
    expect(err.message).toBe('the cc0 sound set does not hold this sound: gm_epiano1 (plays keys.rhodes): CC BY 4.0. Use other sounds, or render with the cc-by set and credit them.')
  })

  test('the same piece renders with the cc-by set and lists the credit it owes', async () => {
    const r = await renderPiece(PIECE, { seconds: 4, sounds: 'cc-by', browser })
    const p = r.provenance
    expect(r.missing).toEqual([])
    expect(p.sounds.set).toBe('cc-by')
    expect(p.licenses).toEqual(['CC BY 4.0', 'CC0 1.0'])
    expect(p.credits.map((c) => [c.sound, c.license])).toEqual([['keys.rhodes', 'CC BY 4.0']])
    expect(p.credits[0].credit).toContain('jRhodes3d by Jeff Learman')
    expect(new Set(p.files.map((f) => f.sound))).toEqual(new Set(['accord909', 'piano.grand', 'keys.rhodes']))
    for (const f of p.files) expect(f.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(p.code.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(p.engine.name).toBe('@vosjs/music')
  })

  test('without the credited part, the cc0 render is CC0 through and through', async () => {
    const r = await renderPiece(PIECE.split('\n').slice(0, 3).join('\n'), { seconds: 4, sounds: 'cc0', browser })
    expect(r.provenance.licenses).toEqual(['CC0 1.0'])
    expect(r.provenance.credits).toEqual([])
  })
})
