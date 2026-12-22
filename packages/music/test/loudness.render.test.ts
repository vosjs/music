// `master({ loudness })` through a whole render: the file is at the level the piece asks for, and a piece that
// asks for none is untouched. The search itself is held by src/master/loudness.test.ts.
import { afterAll, describe, expect, test } from 'vitest'
import { missedLoudness } from '../src/master/index.ts'
import { renderPiece } from '../src/node/index.ts'
import { closeBrowser, sharedBrowser, SOUNDS } from './helpers/render.ts'

const PIECE = `setcpm(30)
$: note("c2*4").s("sine").decay(0.12).sustain(0).gain(0.9)
$: note("<[c3,g3] [a2,e3]>").s("sawtooth").lpf(900).gain(0.12)
`
const render = async (master = '') => renderPiece(PIECE + master, { seconds: 4, browser: await sharedBrowser() })

describe.skipIf(!SOUNDS)('the loudness of the finished file', () => {
  afterAll(closeBrowser)

  test('it is met where `lufs` lands under, twice the same, and it is in the provenance', async () => {
    const old = await render('master({ lufs: -14, maxgr: 12 })')
    expect(old.master.lufs).toBeLessThan(-14.1)
    const a = await render('master({ loudness: -14 })'), b = await render('master({ loudness: -14 })')
    expect(a.ignored).toEqual([])
    expect(Math.abs(a.master.lufs + 14), missedLoudness(a.master)).toBeLessThanOrEqual(0.05)
    expect(a.master.truePeak).toBeLessThanOrEqual(-1)
    expect(a.provenance.master.target).toBe(-14)
    expect(b.audio[0]).toEqual(a.audio[0])
  }, 120_000)
})
