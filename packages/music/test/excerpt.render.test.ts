// A bar range of a piece, rendered. What is held here: the bars cut out of a render are the same audio as
// those bars of a whole render before the end of the master chain; played more than once they are the same
// samples again; the stems of the stretch add up to it; and the end of the master chain is the stretch's own.
//
// Needs a browser and the sounds directory ($VOS_MUSIC_SOUNDS); without the sounds the file is skipped.
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { truePeakDb, type Stereo } from '../src/master/loudness.ts'
import { barSpan, renderPiece, renderStems, type RenderStemsResult } from '../src/node/index.ts'
import { closeBrowser, sharedBrowser, SOUNDS } from './helpers/render.ts'

// six bars of 2 s: drums throughout, a bass that comes in at bar 3 and a held chord with a long room from bar 2,
// so the stretch (bars 3 and 4) begins with something ringing into it
const CODE = `setcpm(120/4)
// part: kick
$: s("bd*4").bank("tr909")
// part: snare
$: s("~ sd ~ sd")
// part: bass
$: note("<~ ~ c2 eb2 g2 c2>*1").s("sawtooth").lpf(500).orbit(2)
// part: chord
$: note("<~ [c4,eb4,g4] ~ [bb3,d4,f4] ~ ~>").s("triangle").room(0.6).roomsize(4).orbit(3)
`
const [FIRST, LAST] = [3, 4]
/** the two renders of the same bars are held this far apart at most, re the stretch's own level. Measured:
 *  -147.6 dB */
const SAME_DB = -80

function rmsDb(a: Stereo): number {
  let s = 0
  for (const ch of a) for (let i = 0; i < ch.length; i++) s += ch[i] * ch[i]
  return 10 * Math.log10(s / (2 * a[0].length) + 1e-30)
}
function diffDb(a: Stereo, b: Stereo): number {
  const n = Math.min(a[0].length, b[0].length)
  const d: Stereo = [new Float32Array(n), new Float32Array(n)]
  for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) d[c][i] = a[c][i] - b[c][i]
  return rmsDb(d) - rmsDb([a[0].subarray(0, n), a[1].subarray(0, n)])
}

describe.skipIf(!SOUNDS)('a bar range of a piece', () => {
  afterAll(closeBrowser)
  const span = barSpan(CODE, FIRST, LAST)
  let whole: RenderStemsResult, cut: RenderStemsResult, twice: RenderStemsResult

  // the three renders every test below reads: the whole piece to the end of the stretch, the stretch, the stretch twice
  beforeAll(async () => {
    const browser = await sharedBrowser()
    const opts = { seconds: span.to, soundsDir: SOUNDS!, browser, by: 'groups' as const }
    whole = await renderStems(CODE, opts)
    cut = await renderStems(CODE, { ...opts, excerpt: { from: span.from } })
    twice = await renderStems(CODE, { ...opts, excerpt: { from: span.from, times: 2 } })
  }, 240_000)

  test('is as long as its bars', () => {
    const sr = cut.piece.sampleRate
    expect(Math.abs(cut.premaster[0].length - (span.to - span.from) * sr)).toBeLessThanOrEqual(1)
    expect(cut.piece.audio[0].length).toBe(cut.premaster[0].length)
    expect(twice.piece.audio[0].length).toBe(2 * cut.premaster[0].length)
  })

  test('is those bars of the whole render, before the end of the master chain', () => {
    const start = whole.premaster[0].length - cut.premaster[0].length
    const same: Stereo = [whole.premaster[0].subarray(start), whole.premaster[1].subarray(start)]
    expect(diffDb(same, cut.premaster)).toBeLessThan(SAME_DB)
    // what rang into it from the bar before is in it: nothing in the 'other' stem starts in bar 3 (the chord
    // plays in bars 2 and 4), and its first half second still sounds with the room of bar 2's chord
    const other = cut.stems.find((s) => s.name === 'other')!
    const head = Math.round(0.5 * cut.piece.sampleRate)
    expect(cut.piece.events.filter((e) => e.t < 0.5 && e.value.s === 'triangle')).toHaveLength(0)
    expect(rmsDb([other.audio[0].subarray(0, head), other.audio[1].subarray(0, head)])).toBeGreaterThan(-50) // measured: -26.9 dB
  })

  test('played twice is the same samples again', () => {
    const n = twice.premaster[0].length / 2
    for (const ch of twice.premaster) expect(Array.from(ch.subarray(n, n + 2000))).toEqual(Array.from(ch.subarray(0, 2000)))
    expect(diffDb([twice.premaster[0].subarray(0, n), twice.premaster[1].subarray(0, n)], [twice.premaster[0].subarray(n), twice.premaster[1].subarray(n)])).toBeLessThan(-250)
  })

  test('its stems are cut with it and add up to it', () => {
    for (const s of cut.stems) expect(s.audio[0].length).toBe(cut.premaster[0].length)
    expect(cut.residualDb).toBeLessThan(SAME_DB)
    expect(twice.residualDb).toBeLessThan(SAME_DB)
  })

  test('holds the events that start in it, on its own clock, once for each time it plays', () => {
    const inside = whole.piece.events.filter((e) => e.t >= span.from - 1e-9)
    expect(cut.piece.events).toHaveLength(inside.length)
    expect(Math.min(...cut.piece.events.map((e) => e.t))).toBeCloseTo(0, 6)
    expect(Math.max(...cut.piece.events.map((e) => e.t))).toBeLessThan(span.to - span.from)
    expect(twice.piece.events).toHaveLength(2 * inside.length)
    expect(cut.stems.reduce((n, s) => n + s.events, 0)).toBe(inside.length)
  })

  test('is mastered as its own audio, and says in its provenance what it is', async () => {
    expect(truePeakDb(cut.piece.audio)).toBeLessThanOrEqual(-0.99)
    expect(cut.piece.provenance.seconds).toBeCloseTo(span.to, 4)
    expect(cut.piece.provenance.excerpt).toEqual({ from: span.from, times: 1 })
    expect(twice.piece.provenance.excerpt).toEqual({ from: span.from, times: 2 })
    expect(whole.piece.provenance.excerpt).toBeUndefined()
    // renderPiece cuts the same way
    const one = await renderPiece(CODE, { seconds: span.to, soundsDir: SOUNDS!, browser: await sharedBrowser(), excerpt: { from: span.from } })
    expect(one.audio[0].length).toBe(cut.piece.audio[0].length)
    expect(diffDb(one.audio, cut.piece.audio)).toBeLessThan(SAME_DB)
  }, 120_000)
})
