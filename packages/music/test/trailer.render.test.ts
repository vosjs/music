// The trailer-orchestra tools, rendered: the section stacker (section(n)) and recorded IRs for the reverb
// (roomtype("ir")), and the new orchestral sounds held to the cc0 set. Each probe holds what it measures to its
// target (test/helpers/rows.ts).
//
// Needs a browser and the sounds directory ($VOS_MUSIC_SOUNDS); without the sounds the file is skipped.
import { afterAll, describe, test } from 'vitest'
import type { Stereo } from '../src/master/loudness.ts'
import { renderDiff } from '../src/node/index.ts'
import { evaluate } from '../src/pattern/index.ts'
import { closeBrowser, renderCode, renderCodeOnce, renderEvents, SOUNDS } from './helpers/render.ts'
import { printRows, row } from './helpers/rows.ts'

const SR = 48000
const S = (t: number) => Math.round(t * SR)
const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : String(x))
const same = (a: Stereo, b: Stereo) => renderDiff(a, b, SR).peakDb
const said = (d: number) => (d === -Infinity ? 'bit-identical' : `differ by ${f1(d)} dBFS`)
/** level (dB) of the mid or side signal over [t0, t1) */
function msLevel(a: Stereo, t0: number, t1: number, side: boolean): number {
  let e = 0
  for (let i = S(t0); i < Math.min(a[0].length, S(t1)); i++) { const v = side ? (a[0][i] - a[1][i]) / 2 : (a[0][i] + a[1][i]) / 2; e += v * v }
  return 10 * Math.log10(Math.max(1e-24, e / Math.max(1, S(t1) - S(t0))))
}
const level = (a: Stereo, t0: number, t1: number) => 10 * Math.log10(10 ** (msLevel(a, t0, t1, false) / 10) + 10 ** (msLevel(a, t0, t1, true) / 10))

// one browser for the file, closed when its last describe is done
afterAll(closeBrowser)

describe.skipIf(!SOUNDS)('the section stacker', () => {
  afterAll(() => printRows('trailer: section'))

  const HORN = 'setcpm(30)\n$: note("<[c3,e3,g3] [d3,f3,a3]>").s("horn_stac").velocity(0.9).gain(0.8)'
  const SAW = 'setcpm(30)\n$: note("<c3 g2>").s("sawtooth").lpf(1800).release(0.2).gain(0.3)'

  test('section(1) renders bit-identically to no section, on a sampled sound and on a synth', async () => {
    for (const [what, code] of [['horn_stac', HORN], ['sawtooth', SAW]]) {
      const a = await renderCode(code, 4), b = await renderCode(code.replace('.gain(', '.section(1).gain('), 4)
      const d = same(a, b)
      row('section', `${what}: section(1) vs none`, said(d), 'bit-identical', d === -Infinity)
    }
  })

  test('section(4) renders bit-identically twice, sampled and synth', async () => {
    for (const [what, code] of [['horn_stac', HORN], ['sawtooth', SAW]]) {
      const c = code.replace('.gain(', '.section(4).gain(')
      const d = same(await renderCode(c, 4), await renderCode(c, 4))
      row('section', `${what}: section(4) twice`, said(d), 'bit-identical', d === -Infinity)
    }
  })

  test('section(4) is wider and keeps the level near the solo note', async () => {
    const solo = await renderCode(SAW, 4), sec = await renderCode(SAW.replace('.gain(', '.section(4).gain('), 4)
    // a synth note alone sits in the middle (no side signal); four copies spread over half the field
    const sideSolo = msLevel(solo, 0, 4, true) - msLevel(solo, 0, 4, false), sideSec = msLevel(sec, 0, 4, true) - msLevel(sec, 0, 4, false)
    row('section', 'side minus mid, solo -> section(4)', `${f1(sideSolo)} -> ${f1(sideSec)} dB`, 'solo under -100, section above -20', sideSolo < -100 && sideSec > -20)
    const wide = await renderCode(SAW.replace('.gain(', '.section(4).secpan(1).gain('), 4)
    const sideWide = msLevel(wide, 0, 4, true) - msLevel(wide, 0, 4, false)
    row('section', 'side minus mid, secpan 0.5 -> 1', `${f1(sideSec)} -> ${f1(sideWide)} dB`, 'at least 3 dB wider', sideWide - sideSec >= 3)
    const dl = level(sec, 0, 4) - level(solo, 0, 4)
    row('section', 'level, section(4) minus solo', `${f1(dl)} dB`, 'within 1.5 dB', Math.abs(dl) <= 1.5)
  })

  test('the copies of a layered sound take its round robins: section(2) plays both takes of a note', async () => {
    const piece = evaluate('setcpm(30)\n$: note("c3").s("horn_stac").section(2).gain(0.8)')
    const r = await renderEvents(piece.events(2), { seconds: 2, cps: piece.cps })
    const takes = r.played.map((p) => p.file).filter((f) => f.startsWith('library/horn_stac/'))
    const key = new Set(takes.map((f) => f.replace(/_rr\d+\.wav$/, '')))
    row('section', 'files one section(2) note plays', takes.join(', '), 'two takes of one key and layer', takes.length === 2 && key.size === 1)
  })
})

describe.skipIf(!SOUNDS)('recorded IRs', () => {
  afterAll(() => printRows('trailer: ir'))

  const HIT = (fx: string) => `setcpm(30)\n$: s("click").n(0).gain(0.8)${fx}`

  test('roomtype("ir") rings: a tail after the hit that the dry hit does not have', async () => {
    for (const ir of ['karlskirche', 'notredame', 'standrews']) {
      const wet = await renderCode(HIT(`.room(0.5).roomtype("ir").roomir("${ir}")`), 4)
      // (the dry hit is the same for every room: rendered once)
      const dry = await renderCodeOnce(HIT(''), 4)
      const tw = level(wet, 0.5, 1.0), td = level(dry, 0.5, 1.0)
      row('ir', `${ir}: level 0.5-1.0 s after the hit, wet vs dry`, `${f1(tw)} vs ${f1(td)} dB`, 'wet above -90, 30 dB over dry', tw > -90 && tw - td > 30)
      // a mono recording is made two channels that differ
      const side = msLevel(wet, 0.2, 1.0, true) - msLevel(wet, 0.2, 1.0, false)
      row('ir', `${ir}: tail side minus mid`, `${f1(side)} dB`, 'a stereo tail (side within 10 dB of mid)', side > -10)
    }
  })

  test('roomtype("ir") renders bit-identically twice; the IR is a played, credited CC0 file', async () => {
    const code = HIT('.room(0.5).roomtype("ir").roomir("karlskirche").roompre(0.02).roomhp(200)')
    const d = same(await renderCode(code, 4), await renderCode(code, 4))
    row('ir', 'two renders', said(d), 'bit-identical', d === -Infinity)
    const piece = evaluate(code)
    const r = await renderEvents(piece.events(4), { seconds: 4, cps: piece.cps, sounds: 'cc0' })
    const f = r.played.find((p) => p.file === 'library/ir_karlskirche/0.wav')
    row('ir', 'the IR in the played files', f ? `${f.file}: ${f.license}` : 'absent', 'library/ir_karlskirche/0.wav: CC0 1.0', f?.license === 'CC0 1.0' && /freesound/.test(f.credit))
  })

  test('roomsize cuts a recorded IR shorter; an unknown roomir is a missing sound', async () => {
    const long = await renderCode(HIT('.room(0.5).roomtype("ir").roomir("karlskirche")'), 5)
    const short = await renderCode(HIT('.room(0.5).roomtype("ir").roomir("karlskirche").roomsize(1)'), 5)
    const lt = level(long, 1.1, 1.9), st = level(short, 1.1, 1.9)
    row('ir', 'level 1.1-1.9 s (before the next hit), full IR vs roomsize(1)', `${f1(lt)} vs ${f1(st)} dB`, 'cut IR silent there (40 dB under)', lt - st > 40)
    const piece = evaluate(HIT('.room(0.5).roomtype("ir").roomir("nowhere")'))
    const r = await renderEvents(piece.events(2), { seconds: 2, cps: piece.cps })
    row('ir', 'roomir("nowhere")', `missing: ${r.missing.join(', ')}`, 'missing: ir_nowhere', r.missing.includes('ir_nowhere'))
  })
})

describe.skipIf(!SOUNDS)('the trailer orchestra sounds', () => {
  afterAll(() => printRows('trailer: sounds'))

  test('every new sound plays under the cc0 set, each note or hit audible', async () => {
    const pitched = ['strings_spic', 'violins_spic', 'violas_spic', 'celli_spic', 'basses_spic', 'strings_pizz', 'violins_pizz', 'violas_pizz', 'celli_pizz', 'basses_pizz',
      'strings_trem', 'violins_trem', 'violas_trem', 'celli_trem', 'basses_trem', 'strings_sus', 'violins_sus', 'violas_sus', 'celli_sus',
      'trombone', 'trombone_short', 'brass_fall', 'tuba', 'tuba_stac', 'trumpet', 'horn_stac']
    const NOTE: Record<string, string> = { basses_spic: 'e2', basses_pizz: 'e2', basses_trem: 'e2', tuba: 'f2', tuba_stac: 'f2', trombone: 'f3', trombone_short: 'f3', brass_fall: 'a2', trumpet: 'g4', horn_stac: 'f3' }
    const parts = pitched.map((s, i) => `$: note("${NOTE[s] ?? 'c4'}").s("${s}").clip(1).release(0.1).gain(0.8).late(${i})`)
    const hits = ['timpani_roll', 'cymbal_roll', 'bassdrum_cresc'].map((s, i) => `$: s("${s}").clip(1).release(0.1).gain(0.8).late(${pitched.length + i})`)
    const code = `setcpm(60)\n${[...parts, ...hits].join('\n')}`
    const all = [...pitched, 'timpani_roll', 'cymbal_roll', 'bassdrum_cresc']
    const piece = evaluate(code)
    const r = await renderEvents(piece.events(all.length + 1), { seconds: all.length + 1, cps: piece.cps, sounds: 'cc0' })
    row('sounds', 'missing under cc0', r.missing.join(', ') || 'none', 'none', r.missing.length === 0)
    const quiet = all.filter((_, i) => level(r.audio, i, i + 0.6) < -50)
    row('sounds', 'notes under -50 dB', quiet.join(', ') || 'none', 'none', quiet.length === 0)
  })

  test('impact, taiko_ens and gong keep their first files; the added hits play from n 4, 8 and 7', async () => {
    const piece = evaluate('setcpm(60)\n$: s("impact taiko_ens gong impact").n("<[3 7 6 29]>").gain(0.5)')
    const r = await renderEvents(piece.events(1), { seconds: 4, cps: piece.cps, sounds: 'cc0' })
    const files = r.played.map((p) => p.file).sort()
    row('sounds', 'files', files.join(', '), 'impact/3.wav, impact/29_*, taiko_ens/7.wav, gong/6_*', files.includes('library/impact/3.wav') && files.includes('library/taiko_ens/7.wav')
      && files.includes('library/gong/6_gong_scrape_mf.wav') && files.some((f) => f.startsWith('library/impact/29_')))
    const qv = r.played.find((p) => p.file.startsWith('library/impact/29_'))
    row('sounds', 'credit of a pack hit', qv?.credit.slice(0, 60) ?? 'none', 'its own file credit (Qvantor, Freesound)', !!qv && /Qvantor/.test(qv.credit) && /freesound\.org/.test(qv.credit))
  })
})
