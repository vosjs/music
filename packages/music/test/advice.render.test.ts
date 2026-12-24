// A render measures each reverse swell as it makes it, and says when one does not rise.
import { afterAll, describe, expect, test } from 'vitest'
import { renderPiece, renderStems, SWELL_RISE_DB } from '../src/node/index.ts'
import { closeBrowser, sharedBrowser, SOUNDS } from './helpers/render.ts'

// a bar is 2 s; the chord is written on bar 3 (4 s) and swells for 1.5 s
const bed = 'setcps(0.5)\n$: s("bd*4").bank("vosclean")\n'
/** a short stab under a hall: what is reversed is its tail */
const STAB = `${bed}$: note("<~ ~ [c4,e4,g4] ~>").s("sawtooth").clip(0.06).attack(0.003).decay(0.2).sustain(0.5).release(0.3).room(0.9).roomsize(2.4).dry(0.35).swell(1.5).orbit(3)`
/** a held chord that comes up slowly: its first 1.5 s, reversed, start at full level and die away */
const HELD = `${bed}$: note("<~ ~ [c4,e4,g4] ~>").s("sawtooth").attack(0.6).sustain(1).release(0.4).room(0.4).swell(1.5).orbit(3)`

describe.skipIf(!SOUNDS)('a reverse swell, measured as it is rendered', () => {
  afterAll(closeBrowser)
  const render = async (code: string) => renderPiece(code, { seconds: 8, sounds: 'cc0', browser: await sharedBrowser() })

  test('a short note with a tail rises, and nothing is said of it', async () => {
    const r = await render(STAB)
    expect(r.advice).toEqual([])
  })

  test('a held note that comes up slowly falls, and the render names it by where it lands', async () => {
    const r = await render(HELD)
    expect(r.advice).toHaveLength(1)
    expect(r.advice[0]).toMatchObject({ from: 'heard', item: 'swell into 4.00 s', wants: `rises ${SWELL_RISE_DB} dB or more` })
    expect(r.advice[0].found).toMatch(/^falls \d+\.\d dB$/)
    expect(Number(r.advice[0].found.split(' ')[1])).toBeGreaterThan(6)
  })

  test('the advice is the measure of the audio: the swell is louder at its start than where it lands', async () => {
    const r = await render(HELD.replace('$: s("bd*4").bank("vosclean")\n', ''))
    const sr = r.sampleRate, level = (from: number, to: number) => { let s = 0, n = 0; for (const c of r.audio) for (let i = Math.round(from * sr); i < Math.round(to * sr); i++) { s += c[i] * c[i]; n++ } return 10 * Math.log10(s / n + 1e-20) }
    // the swell sounds from 2.5 s to 4 s: its first quarter beside its last
    expect(level(2.5, 2.875)).toBeGreaterThan(level(3.625, 4) + 3)
    const rising = await render(STAB.replace('$: s("bd*4").bank("vosclean")\n', ''))
    const up = (from: number, to: number) => { let s = 0, n = 0; for (const c of rising.audio) for (let i = Math.round(from * sr); i < Math.round(to * sr); i++) { s += c[i] * c[i]; n++ } return 10 * Math.log10(s / n + 1e-20) }
    expect(up(3.625, 4)).toBeGreaterThan(up(2.5, 2.875) + 6)
  })

  test('a render with stems carries the same advice as a plain one', async () => {
    const st = await renderStems(HELD, { seconds: 8, sounds: 'cc0', by: 'parts', browser: await sharedBrowser() })
    expect(st.piece.advice.map((a) => a.item)).toEqual(['swell into 4.00 s'])
  })
})
