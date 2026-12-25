// Stems, and the clarity checks read from them, on the four pieces of the goldens.
//
// One piece is rendered to its end and the others part of the way, each until every stem has played enough to
// be judged: a stem render is a render for every stem, and the goldens hold the whole of each piece already.
//
// What is held here: a stem render leaves the full render what it was (on the piece rendered to its end it is
// compared with the golden, which this file only reads); every stem sounds at each of its own onsets and is silent before its first; the
// stems add up to the mix; a stem's provenance names only what is heard in it; and the clarity numbers of
// each piece stay where they were measured.
//
// Needs a browser and the sounds directory ($VOS_MUSIC_SOUNDS); without the sounds the file is skipped.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'
import { checkClarity, eventOnsets, type ClarityReport, type StockGroup } from '../src/checks/index.ts'
import type { Stereo } from '../src/master/loudness.ts'
import { peakDb, planStems, renderStems, type RenderStemsResult } from '../src/node/index.ts'
import { differences, fingerprint, type Fingerprint } from './golden/fingerprint.ts'
import { closeBrowser, sharedBrowser, SOUNDS } from './helpers/render.ts'

const HERE = import.meta.dirname
/** the sum of the stems is held this far under the mix. Measured: -139 to -140 dB, and on x6-nu-disco, whose
 *  reversed swell makes two full renders of it differ, -116 to -125 dB on macOS arm64 and -89.5 dB on Linux
 *  x86 */
const RESIDUAL_DB = -80
/** each piece, how far into it is rendered (x8-disco-funk to its end, as its golden is), the stock it is compared with, and its clarity numbers as measured
 *  over that stretch: reverb return (dB), 200-500 Hz share (%), drum crest (dB), 4-16 kHz floor (dB), and the rows that fail */
const PIECES: [name: string, seconds: number, genre: StockGroup, clarity: [number, number, number, number], fails: string[]][] = [
  ['x8-cinematic-hope', 36, 'cinematic', [-22.6, 25.9, 23.3, -65.4], ['200-500 Hz share of energy']],
  ['x8-disco-funk', 48, 'groove', [-31.2, 20.4, 12.2, -39.2], ['200-500 Hz share of energy', 'drum crest', '4-16 kHz floor between events']],
  ['x6-cinematic-piano', 42, 'cinematic', [-21.9, 25.8, 18.6, -45.3], ['200-500 Hz share of energy']],
  ['x6-nu-disco', 34, 'upbeat', [-29.4, 9.7, 14.4, -48.3], ['drum crest']],
]
/** the piece rendered to its end */
const WHOLE = 'x8-disco-funk'
const codeOf = (name: string) => readFileSync(join(HERE, 'golden/pieces', `${name}.js`), 'utf8')
/** mean power of a stretch of a buffer, in dB (-300: digital silence) */
function levelDb(a: Stereo, sr: number, from: number, to: number): number {
  let s = 0, n = 0
  for (const c of a) for (let i = Math.max(0, Math.round(from * sr)); i < Math.min(c.length, Math.round(to * sr)); i++) { s += c[i] * c[i]; n++ }
  return n ? 10 * Math.log10(s / n + 1e-30) : -300
}

describe.skipIf(!SOUNDS)('stems', () => {
  afterAll(closeBrowser)
  const renders = new Map<string, Promise<RenderStemsResult>>()
  const stemsOf = (name: string, seconds: number) => {
    if (!renders.has(name)) renders.set(name, sharedBrowser().then((browser) => renderStems(codeOf(name), { seconds, sounds: 'cc0', by: 'groups', returns: true, browser })))
    return renders.get(name)!
  }

  for (const [name, seconds, genre, [ret, share, crest, floor], fails] of PIECES) {
    describe(name, () => {
      test(name === WHOLE ? 'the full render beside the stems is the golden' : 'every sound of the full render beside the stems is found', async () => {
        const r = (await stemsOf(name, seconds)).piece
        expect(r.missing).toEqual([])
        if (name !== WHOLE) return
        const got = fingerprint(r.audio, r.sampleRate, r.events.length, r.provenance.files.map((f) => f.file))
        const want = JSON.parse(readFileSync(join(HERE, 'golden', `${name}.json`), 'utf8')) as Fingerprint
        expect(differences(got, want)).toEqual([])
      }, 180_000)

      test('drums, bass and other: each sounds at its own onsets and is silent before its first', async () => {
        const r = await stemsOf(name, seconds)
        const plan = planStems(codeOf(name), seconds, 'groups')
        expect(r.stems.map((s) => s.name)).toEqual(['drums', 'bass', 'other'])
        expect(r.stems.reduce((n, s) => n + s.events, 0)).toBe(r.piece.events.length)
        for (const s of r.stems) {
          expect(s.audio[0].length, s.name).toBe(r.premaster[0].length)
          expect(Number.isFinite(s.peakDb), `${s.name} is not silent`).toBe(true)
          const onsets = eventOnsets(plan.events.filter((_, k) => plan.stemOf[k] === s.name)).filter((t) => t < seconds - 0.3)
          expect(onsets.length, s.name).toBeGreaterThan(10)
          // measured: the quietest quarter second after an onset of any stem is -51 dB
          const quiet = onsets.filter((t) => levelDb(s.audio, r.piece.sampleRate, t, t + 0.25) < -70)
          expect(quiet, `${s.name}: onsets with nothing heard after them`).toEqual([])
          if (onsets[0] > 0.5) expect(levelDb(s.audio, r.piece.sampleRate, 0, onsets[0] - 0.1), `${s.name} before its first event`).toBe(-300)
        }
      }, 180_000)

      test('the stems add up to the mix before the end of the master chain', async () => {
        const r = await stemsOf(name, seconds)
        expect(r.residualDb).toBeLessThan(RESIDUAL_DB)
        // the mix the stems are held to is the engine's, not the finished master
        expect(r.premaster).not.toBe(r.piece.audio)
        expect(Math.abs(peakDb(r.premaster) - r.piece.truePeakIn)).toBeLessThan(1.5)
      }, 180_000)

      test("a stem's provenance names the sounds heard in it, and no master", async () => {
        const r = await stemsOf(name, seconds)
        const all = r.piece.provenance.files.map((f) => f.file)
        const heard = new Set<string>()
        for (const s of r.stems) {
          const files = s.provenance.files.map((f) => f.file)
          for (const f of files) { expect(all, `${s.name}: ${f}`).toContain(f); heard.add(f) }
          expect(files.length, s.name).toBeLessThan(all.length)
          expect(s.provenance.stem).toEqual({ name: s.name, parts: s.parts, stage: 'before the end of the master chain' })
          expect('master' in s.provenance).toBe(false)
          // a stem of synth voices alone plays no file, and so carries no licence
          expect(s.provenance.licenses, s.name).toEqual(files.length ? ['CC0 1.0'] : [])
          expect(s.provenance.code).toEqual(r.piece.provenance.code)
          expect(s.provenance.seed).toBe(r.piece.provenance.seed)
        }
        expect([...heard].sort()).toEqual([...all].sort())
      }, 180_000)

      test('the returns alone are there and well under the mix', async () => {
        const r = await stemsOf(name, seconds)
        expect(Number.isFinite(peakDb(r.returns!))).toBe(true)
        const under = levelDb(r.returns!, r.piece.sampleRate, 1, seconds - 2) - levelDb(r.premaster, r.piece.sampleRate, 1, seconds - 2)
        expect(under).toBeLessThan(-15)
        expect(under).toBeGreaterThan(-45)
      }, 180_000)

      test('clarity: the numbers of this piece, and a row for every check', async () => {
        const r = await stemsOf(name, seconds)
        const report: ClarityReport = checkClarity({
          sampleRate: r.piece.sampleRate, mix: r.piece.audio, events: r.piece.events, drums: r.stems.find((s) => s.name === 'drums')!.audio,
          returns: r.returns, premaster: r.premaster, genre,
        })
        const value = (item: string) => report.rows.find((x) => x.item.startsWith(item))!.value!
        expect(report.rows).toHaveLength(7)
        expect(report.rows.filter((x) => x.result === 'n/a')).toEqual([])
        expect(Math.abs(value('reverb return') - ret), `reverb return ${value('reverb return')}`).toBeLessThan(0.5)
        expect(Math.abs(value('200-500 Hz') - share), `200-500 Hz share ${value('200-500 Hz')}`).toBeLessThan(0.3)
        expect(Math.abs(value('drum crest') - crest), `drum crest ${value('drum crest')}`).toBeLessThan(0.5)
        expect(Math.abs(value('4-16 kHz') - floor), `4-16 kHz floor ${value('4-16 kHz')}`).toBeLessThan(0.5)
        expect(report.rows.filter((x) => x.result === 'FAIL').map((x) => x.item)).toEqual(fails)
        // every one of them is a finished master
        expect(value('integrated loudness')).toBeGreaterThan(-18)
        expect(value('integrated loudness')).toBeLessThan(-15)
        expect(value('true peak')).toBeLessThan(-0.9)
      }, 180_000)
    })
  }

  // x8-disco-funk glues its drums with a bus compressor and ducks two buses under the kick: cut by part, each
  // drum stem is turned down by the compression of the whole kit, so the parts still add up (measured: -132 dB)
  test('cut by part across a compressed bus, the stems still add up', async () => {
    const code = codeOf('x8-disco-funk')
    const r = await renderStems(code, { seconds: 26, sounds: 'cc0', by: 'parts', browser: await sharedBrowser() })
    // every part but the two that enter after 26 s, the crash and the last strings, has a stem of its own
    const late = r.parts.filter((p) => !r.stems.some((s) => s.parts.includes(p.index)))
    expect(late.map((p) => p.name)).toEqual(['crash', 'strings'])
    expect(r.stems.map((s) => s.parts)).toEqual(r.parts.filter((p) => !late.includes(p)).map((p) => [p.index]))
    expect(r.residualDb).toBeLessThan(RESIDUAL_DB)
    // a part that only keys the ducking is heard in no stem, its own included
    for (const s of r.stems) expect(Number.isFinite(s.peakDb), s.name).toBe(!s.name.endsWith('duckTrig'))
    expect(r.stems.filter((s) => s.name.endsWith('duckTrig'))).toHaveLength(2)
  }, 240_000)

  // how many renders run side by side is how long the stems take, and nothing else: one at a time and eight
  // at once give the same samples
  test('the stems are the same samples however many render at once', async () => {
    const code = 'setcps(0.5)\n$: s("bd*4").bank("vosclean")\n$: s("hh*8").bank("vosclean").gain(0.5)\n$: note("c2 c2 eb2 g2").s("sawtooth").lpf(400).orbit(2)\n$: note("<[c4,eb4,g4] [bb3,d4,f4]>").s("triangle").orbit(3).room(0.4)'
    const browser = await sharedBrowser()
    const [one, eight] = [await renderStems(code, { seconds: 4, sounds: 'cc0', by: 'parts', browser, concurrency: 1 }), await renderStems(code, { seconds: 4, sounds: 'cc0', by: 'parts', browser, concurrency: 8 })]
    expect(eight.stems.map((s) => s.name)).toEqual(one.stems.map((s) => s.name))
    expect(one.stems).toHaveLength(4)
    const same = (a: Stereo, b: Stereo) => a.every((c, k) => c.length === b[k].length && c.every((x, i) => x === b[k][i]))
    expect(same(one.piece.audio as Stereo, eight.piece.audio as Stereo), 'the mix').toBe(true)
    one.stems.forEach((s, i) => expect(same(s.audio, eight.stems[i].audio), s.name).toBe(true))
  }, 120_000)

  // x8-cinematic-hope compresses one bus: cut along the buses, every compressor hears all it ever hears
  test('cut by bus, the stems add up', async () => {
    const r = await renderStems(codeOf('x8-cinematic-hope'), { seconds: 30, sounds: 'cc0', by: 'orbits', browser: await sharedBrowser() })
    expect(r.stems.length).toBeGreaterThan(3)
    for (const s of r.stems) expect(s.name).toMatch(/^orbit-\d+$/)
    expect(r.residualDb).toBeLessThan(RESIDUAL_DB)
  }, 240_000)
})
