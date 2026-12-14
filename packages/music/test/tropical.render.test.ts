// The tropical kit, rendered: the pump's shape (duckhold, duckcurve), the tempo-synced delay (delaysync), the
// formant-preserving pitch shift for samples (formantshift), the velocity layers of the sampled racks (vlayers),
// and the new percussion, mallet, steel pan (the Unlicense), wind, key and vocal sounds held to the cc0 set. Each probe holds what it
// measures to its target (test/helpers/rows.ts). A control at its neutral setting renders bit-identically to the
// piece without it.
//
// Needs a browser and the sounds directory ($VOS_MUSIC_SOUNDS); without the sounds the file is skipped.
import { afterAll, describe, expect, test } from 'vitest'
import type { Stereo } from '../src/master/loudness.ts'
import { db, mono, rms } from '../src/node/measure.ts'
import { renderDiff } from '../src/node/index.ts'
import { evaluate } from '../src/pattern/index.ts'
import { pitchTrack } from '../src/voice/psola.ts'
import { BASE_VOICING, closeBrowser, renderCode, renderEvents, SOUNDS } from './helpers/render.ts'
import { printRows, row } from './helpers/rows.ts'

const SR = 48000
const S = (t: number) => Math.round(t * SR)
const f1 = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : String(x))
const same = (a: Stereo, b: Stereo) => renderDiff(a, b, SR).peakDb
const said = (d: number) => (d === -Infinity ? 'bit-identical' : `differ by ${f1(d)} dBFS`)
const render = (code: string, seconds: number) => renderCode(code, seconds, { voicing: BASE_VOICING })
const lvl = (a: Stereo, t0: number, t1: number) => db(rms(mono(a), S(t0), S(t1)) * Math.SQRT2)
/** the median pitch (Hz) of the voiced frames over [t0, t1) */
function f0(a: Stereo, t0: number, t1: number): number {
  const m = mono(a).slice(S(t0), S(t1))
  const v = Array.from(pitchTrack(m, SR).f0).filter((x) => x > 0).sort((p, q) => p - q)
  return v.length ? v[v.length >> 1] : NaN
}

describe.skipIf(!SOUNDS)('the pump shape: duckhold and duckcurve', () => {
  afterAll(async () => { await closeBrowser(); printRows('tropical: duck') })

  // a kick (silent) on beat 1 at 120 BPM ducks a 2 kHz tone on bus 3 by 10 dB
  const PUMP = (d: string) => `setcpm(120 / 4)\n$: s("bd ~").bank("RolandTR909").gain(0).orbit(5).duck(3).duckdb(10).duckonset(0.006).duckattack(0.2)${d}\n$: s("sine").freq(2000).gain(0.2).sustain(1).release(0.01).orbit(3)`
  /** the duck's gain (dB) at t: the tone's level in a 1 ms window against the same window unducked */
  const gainAt = (a: Stereo, b: Stereo, t: number) => db(rms(mono(a), S(t), S(t + 0.001))) - db(rms(mono(b), S(t), S(t + 0.001)))
  const T0 = 2 + 0.004 + 0.006 // the second kick, the duck's latency and its fall

  test('duckhold(0) and duckcurve("exp") render bit-identically to no setting; a shaped pump twice too', async () => {
    const none = await render(PUMP(''), 3)
    const d1 = same(none, await render(PUMP('.duckhold(0).duckcurve("exp")'), 3))
    row('duck', 'duckhold(0).duckcurve("exp") vs none', said(d1), 'bit-identical', d1 === -Infinity)
    const code = PUMP('.duckhold(0.25).duckcurve("log")')
    const d2 = same(await render(code, 3), await render(code, 3))
    row('duck', 'duckhold(0.25).duckcurve("log") twice', said(d2), 'bit-identical', d2 === -Infinity)
  })

  test('duckhold holds the floor: a quarter beat at 120 BPM is 125 ms, and "125ms" says the same', async () => {
    const off = await render(PUMP('.gain(0)').replace('.duck(3)', ''), 3)
    const held = await render(PUMP('.duckhold(0.25)'), 3), ms = await render(PUMP('.duckhold("125ms")'), 3), plain = await render(PUMP(''), 3)
    const atEnd = gainAt(held, off, T0 + 0.115), plainThere = gainAt(plain, off, T0 + 0.115), back = gainAt(held, off, T0 + 0.125 + 0.21)
    row('duck', 'gain 115 ms after the fall: held vs no hold', `${f1(atEnd)} vs ${f1(plainThere)} dB`, 'held -10 (±0.6); no hold already 4 dB back', Math.abs(atEnd + 10) < 0.6 && plainThere > -6)
    row('duck', 'gain once hold and release are over', `${f1(back, 2)} dB`, '0 (±0.3)', Math.abs(back) < 0.3)
    const d = same(held, ms)
    row('duck', 'duckhold(0.25) vs duckhold("125ms") at 120 BPM', said(d), 'bit-identical', d === -Infinity)
  })

  test('duckcurve: halfway through the release, exp is half the depth in dB, lin higher, log lower', async () => {
    const off = await render(PUMP('.gain(0)').replace('.duck(3)', ''), 3)
    const mid = T0 + 0.1 - 0.0005
    const g: Record<string, number> = {}
    for (const c of ['exp', 'lin', 'log']) g[c] = gainAt(await render(PUMP(`.duckcurve("${c}")`), 3), off, mid)
    // floor 10 dB down (0.316): exp -5, lin 20 log10(0.658) = -3.6, log 20 log10(0.316 / 0.658) = -6.4
    row('duck', 'gain at half release: exp / lin / log', `${f1(g.exp)} / ${f1(g.lin)} / ${f1(g.log)} dB`, '-5.0 / -3.6 / -6.4 (±0.5)',
      Math.abs(g.exp + 5) < 0.5 && Math.abs(g.lin + 3.6) < 0.5 && Math.abs(g.log + 6.4) < 0.5)
  })

  test('a duck that lands while another recovers continues from where the gain stands (no jump)', async () => {
    const code = `setcpm(120 / 4)\n$: s("bd*8").bank("RolandTR909").gain(0).orbit(5).duck(3).duckdb(10).duckattack(0.4).duckhold(0.1).duckcurve("lin")\n$: s("sine").freq(2000).gain(0.2).sustain(1).release(0.01).orbit(3)`
    const off = await render(PUMP('.gain(0)').replace('.duck(3)', ''), 2), a = await render(code, 2)
    let jump = 0
    for (let t = 0.3; t < 1.9; t += 0.001) jump = Math.max(jump, Math.abs(gainAt(a, off, t + 0.001) - gainAt(a, off, t)))
    row('duck', 'largest step of the gain between 1 ms windows (overlapping ducks)', `${f1(jump, 2)} dB`, 'under 1.5 dB (falls take 6 ms)', jump < 1.5)
  })
})

describe.skipIf(!SOUNDS)('delaysync', () => {
  afterAll(async () => { await closeBrowser(); printRows('tropical: delaysync') })

  const ECHO = (d: string) => `setcpm(120 / 4)\n$: s("click").n(0).gain(0.8).delay(0.5).delayfeedback(0.3)${d}`

  test('note values give the delay time at the tempo: "1/4", "3/16", "8d", "8t", 16 equal their delaytime', async () => {
    // 120 BPM: a cycle 2 s, a beat 0.5 s
    for (const [sync, secs] of [['"1/4"', 0.5], ['"3/16"', 0.375], ['"8d"', 0.375], ['"8t"', 1 / 6], ['16', 0.125]] as [string, number][]) {
      const d = same(await render(ECHO(`.delaysync(${sync})`), 2), await render(ECHO(`.delaytime(${secs})`), 2))
      row('delaysync', `delaysync(${sync}) vs delaytime(${f1(secs, 3)})`, said(d), 'bit-identical', d === -Infinity)
    }
  })

  test('the echo lands a dotted eighth after the click at 100 BPM; delaysync wins over delaytime', async () => {
    const a = await render(`setcpm(100 / 4)\n$: s("click").n(0).gain(0.8).delay(0.5).delayfeedback(0).delaytime(0.1).delaysync("3/16")`, 2)
    const m = mono(a)
    const peakAt = (t0: number, t1: number) => { let best = 0, bi = 0; for (let i = S(t0); i < S(t1); i++) if (Math.abs(m[i]) > best) { best = Math.abs(m[i]); bi = i } return bi / SR }
    const at = peakAt(0.2, 1) - peakAt(0, 0.05)
    row('delaysync', 'echo after the click (peak to peak)', `${f1(at * 1000, 1)} ms`, '450 ms (±1)', Math.abs(at - 0.45) < 0.001)
    const d = same(await render(ECHO('.delaysync("bogus")'), 2), await render(ECHO(''), 2))
    row('delaysync', 'an unreadable delaysync vs none', said(d), 'bit-identical (delaytime stays)', d === -Infinity)
  })
})

describe.skipIf(!SOUNDS)('formantshift', () => {
  afterAll(async () => { await closeBrowser(); printRows('tropical: formantshift') })

  // a held female "ah" (D4)
  const AH = (d: string) => `setcpm(30)\n$: s("vox_cc0_f").n(0).gain(0.8)${d}`

  test('formantshift(0) renders bit-identically to none; formantshift(4) twice too', async () => {
    const d1 = same(await render(AH(''), 2), await render(AH('.formantshift(0)'), 2))
    row('formantshift', 'formantshift(0) vs none', said(d1), 'bit-identical', d1 === -Infinity)
    const d2 = same(await render(AH('.formantshift(4)'), 2), await render(AH('.formantshift(4)'), 2))
    row('formantshift', 'formantshift(4) twice', said(d2), 'bit-identical', d2 === -Infinity)
  })

  test('the pitch moves by the semitones asked, the length stays, the formants stay nearer than with speed', async () => {
    const dry = await render(AH(''), 2), up = await render(AH('.formantshift(5)'), 2), down = await render(AH('.formantshift(-4)'), 2)
    const p0 = f0(dry, 0.05, 0.4), pu = f0(up, 0.05, 0.4), pd = f0(down, 0.05, 0.4)
    const su = 12 * Math.log2(pu / p0), sd = 12 * Math.log2(pd / p0)
    row('formantshift', 'pitch change, +5 / -4 asked', `${f1(su, 2)} / ${f1(sd, 2)} st`, '+5 / -4 (±0.35)', Math.abs(su - 5) < 0.35 && Math.abs(sd + 4) < 0.35)
    // where the sound ends (last window within 40 dB of the peak window)
    const end = (a: Stereo) => { let top = -200, last = 0; for (let t = 0; t < 1.95; t += 0.01) top = Math.max(top, lvl(a, t, t + 0.01)); for (let t = 0; t < 1.95; t += 0.01) if (lvl(a, t, t + 0.01) > top - 40) last = t; return last }
    const e0 = end(dry), e1 = end(up)
    row('formantshift', 'length, dry vs +5', `${f1(e0, 2)} vs ${f1(e1, 2)} s`, 'within 30 ms', Math.abs(e0 - e1) <= 0.03)
    // the spectral centroid of 200 Hz-4 kHz: a varispeed moves it up by about the pitch ratio; the shift keeps it
    const sp = await render(AH(`.speed(${2 ** (5 / 12)})`), 2)
    const cen = (a: Stereo) => {
      const m = mono(a), N = 8192, a0 = S(0.1)
      let num = 0, den = 0
      for (let k = Math.round((200 * N) / SR); k < Math.round((4000 * N) / SR); k++) {
        let re = 0, im = 0
        for (let i = 0; i < N; i += 2) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N); const x = m[a0 + i] * w; re += x * Math.cos((2 * Math.PI * k * i) / N); im -= x * Math.sin((2 * Math.PI * k * i) / N) }
        const p = re * re + im * im
        num += k * p; den += p
      }
      return ((num / den) * SR) / N
    }
    const c0 = cen(dry), c1 = cen(up), c2 = cen(sp)
    const moved = (c: number) => Math.abs(12 * Math.log2(c / c0))
    row('formantshift', 'centroid 0.2-4 kHz: dry / +5 shifted / +5 varispeed', `${c0.toFixed(0)} / ${c1.toFixed(0)} / ${c2.toFixed(0)} Hz`, 'the shift moves it under half as far as the varispeed', moved(c1) < 0.5 * moved(c2))
  })
})

describe.skipIf(!SOUNDS)('vlayers: the velocity layers of the racks', () => {
  afterAll(async () => { await closeBrowser(); printRows('tropical: vlayers') })

  const files = async (code: string, secs: number) => {
    const piece = evaluate(code)
    const r = await renderEvents(piece.events(secs), { seconds: secs, cps: piece.cps, sounds: 'cc0' })
    return r.played.map((p) => p.file)
  }

  test('vlayers(0) renders bit-identically to none; vlayers(1) twice too', async () => {
    const P = (d: string) => `setcpm(30)\n$: note("c4 [e4,g4] c3 a4").s("piano").velocity("0.2 0.5 0.9 0.6").gain(0.8)${d}`
    const d1 = same(await render(P(''), 4), await render(P('.vlayers(0)'), 4))
    row('vlayers', 'piano: vlayers(0) vs none', said(d1), 'bit-identical', d1 === -Infinity)
    const d2 = same(await render(P('.vlayers(1)'), 4), await render(P('.vlayers(1)'), 4))
    row('vlayers', 'piano: vlayers(1) twice', said(d2), 'bit-identical', d2 === -Infinity)
  })

  test('velocity picks the piano layer with vlayers; without it every note plays the middle layer', async () => {
    const P = (d: string) => `setcpm(60)\n$: note("d4 d4 d4").s("piano").velocity("0.2 0.5 0.9").gain(0.8)${d}`
    const on = await files(P('.vlayers(1)'), 1), off = await files(P(''), 1)
    row('vlayers', 'piano files, vlayers(1)', on.join(', '), 'D4_v1, D4_v2, D4_v3', ['v1', 'v2', 'v3'].every((l) => on.includes(`racks/piano.grand/D4_${l}_r1.flac`)))
    row('vlayers', 'piano files, none', off.join(', '), 'D4_v2 only', off.length === 1 && off[0] === 'racks/piano.grand/D4_v2_r1.flac')
  })

  test('each layer is levelled to the middle one: the soft guitar layer sounds within 2 dB of the plain note', async () => {
    const G = (d: string) => `setcpm(30)\n$: note("a3").s("guitar_clean").velocity(0.4).gain(0.8)${d}`
    const a = await render(G('.vlayers(1)'), 2), b = await render(G(''), 2)
    const d = lvl(a, 0, 1) - lvl(b, 0, 1)
    row('vlayers', 'guitar_clean a3 at velocity 0.4: soft layer minus middle layer', `${f1(d)} dB`, 'within 2 dB', Math.abs(d) <= 2)
  })

  test('the takes of a layer rotate: guitar_clean and bass_finger play both round robins', async () => {
    for (const [s, n] of [['guitar_clean', 'a3'], ['bass_finger', 'a1'], ['bass_upright', 'a1']]) {
      const f = await files(`setcpm(60)\n$: note("${n} ${n}").s("${s}").velocity(0.8).gain(0.8).vlayers(1)`, 1)
      row('vlayers', `${s}: two equal notes`, f.join(', '), 'two takes (_r1, _r2)', f.length === 2 && f.some((x) => x.includes('_r1')) && f.some((x) => x.includes('_r2')))
    }
  })
})

describe.skipIf(!SOUNDS)('the tropical kit sounds', () => {
  afterAll(async () => { await closeBrowser(); printRows('tropical: sounds') })
  const play = async (code: string, secs: number) => {
    const piece = evaluate(code)
    return renderEvents(piece.events(secs), { seconds: secs, cps: piece.cps, sounds: 'cc0' })
  }

  test('every new sound plays under the cc0 set, each note or hit audible', async () => {
    const hits = ['conga', 'conga_mute', 'tumba', 'bongo_hi', 'bongo_lo', 'agogo', 'agogo_lo', 'claves', 'cowbell', 'guiro', 'triangle', 'cajon', 'woodblock', 'shaker_small',
      'vox_house', 'vox_house_e', 'vox_house_fsm', 'vox_house_abm', 'vox_house_fm', 'vox_house_em', 'vox_house_cm', 'vox_house_es', 'vox_house_perc']
    const pitched = ['kalimba', 'ukulele', 'sax_tenor', 'sax_tenor_stac', 'sax_tenor_vib', 'recorder_alto', 'recorder_alto_vib', 'recorder_alto_stac', 'ocarina', 'ocarina_stac', 'epiano_fm']
    const NOTE: Record<string, string> = { sax_tenor: 'f3', sax_tenor_stac: 'f3', sax_tenor_vib: 'f3', recorder_alto: 'a4', recorder_alto_vib: 'a4', recorder_alto_stac: 'a4', ocarina: 'c5', ocarina_stac: 'c6' }
    const parts = [...hits.map((s, i) => `$: s("${s}").velocity(0.9).gain(0.8).late(${i})`),
      ...pitched.map((s, i) => `$: note("${NOTE[s] ?? 'c4'}").s("${s}").clip(1).release(0.1).gain(0.8).late(${hits.length + i})`)]
    const all = [...hits, ...pitched]
    const r = await play(`setcpm(60)\n${parts.join('\n')}`, all.length + 1)
    row('sounds', 'missing under cc0', r.missing.join(', ') || 'none', 'none', r.missing.length === 0)
    const quiet = all.filter((_, i) => lvl(r.audio, i, i + 0.5) < -45)
    row('sounds', 'sounds under -45 dB', quiet.join(', ') || 'none', 'none', quiet.length === 0)
    const notCc0 = r.played.filter((p) => p.license !== 'CC0 1.0').map((p) => p.file)
    row('sounds', 'played files not CC0', notCc0.join(', ') || 'none', 'none', notCc0.length === 0)
    const uke = r.played.find((p) => p.file.startsWith('library/ukulele/')), vox = r.played.find((p) => p.file.startsWith('library/vox_house/'))
    row('sounds', 'credit of a ukulele file', uke?.credit.slice(0, 50) ?? 'none', 'its own file credit (Sadiquecat, its Freesound page)', !!uke && /Sadiquecat/.test(uke.credit) && /freesound\.org\/people\/Sadiquecat\/sounds\/\d+/.test(uke.credit))
    row('sounds', 'credit of a vocal file', vox?.credit.slice(0, 50) ?? 'none', 'its own file credit (Producer Space)', !!vox && /Producer Space/.test(vox.credit) && /archive\.org/.test(vox.credit))
  })

  test('tambourine keeps n 0-6; the added shakes play from n 7', async () => {
    const r = await play('setcpm(60)\n$: s("tambourine*4").n("0 3 6 7").gain(0.5)', 1)
    const files = r.played.map((p) => p.file).sort()
    const want = ['library/tambourine/0_Hit_v1_rr1.wav', 'library/tambourine/3_Roll_v2_rr1.wav', 'library/tambourine/6_Shake_rr2.wav', 'library/tambourine/7_Shake_vd_rr1.wav']
    row('sounds', 'tambourine n 0 3 6 7', files.join(', '), want.join(', '), want.every((f) => files.includes(f)))
  })

  test('velocity picks the layer of a hand drum and the takes rotate; n picks a group', async () => {
    const r = await play('setcpm(60)\n$: s("conga*4").velocity("0.1 0.5 0.95 0.95").gain(0.8)', 1)
    const f = r.played.map((p) => p.file).sort()
    row('sounds', 'conga at velocity 0.1 0.5 0.95 0.95', f.join(', '), 'one file of each layer, two takes of the loud one', f.length === 4 && f.some((x) => /\/0[0-3]\.wav$/.test(x)) && f.some((x) => /\/0[4-7]\.wav$/.test(x)) && f.filter((x) => /\/(08|09|10|11)\.wav$/.test(x)).length === 2)
    const g = (await play('setcpm(60)\n$: s("guiro guiro").n(4).rr(1).gain(0.8)', 1)).played.map((p) => p.file).sort()
    row('sounds', 'guiro n 4 twice with rr(1)', g.join(', '), 'two takes of the slower scrape (n 4-7)', g.length === 2 && g.every((x) => /\/0[4-7]\.wav$/.test(x)))
  })

  test('the steel pan (the Unlicense) plays under the cc0 set: in tune, velocity picks its layers, each file credited', async () => {
    const r = await play('setcpm(60)\n$: note("c5 c5 c5 c5").s("steelpan").velocity("0.15 0.5 0.95 0.95").clip(1).gain(0.8)', 1.5)
    row('steelpan', 'missing under cc0', r.missing.join(', ') || 'none', 'none', r.missing.length === 0)
    const f = r.played.map((p) => p.file).sort()
    row('steelpan', 'files at velocity 0.15 0.5 0.95 0.95', f.join(', '), 'C5 v0, v1 and both takes of v2', ['C5_v0_rr', 'C5_v1_rr'].every((k) => f.some((x) => x.includes(k))) && f.filter((x) => x.includes('C5_v2_rr')).length === 2)
    const lic = [...new Set(r.played.map((p) => p.license))]
    row('steelpan', 'licences of the played files', lic.join(', '), 'Unlicense', lic.length === 1 && lic[0] === 'Unlicense')
    const cr = r.played[0]?.credit ?? ''
    row('steelpan', 'credit of a played file', cr.slice(0, 50), 'its own file, the Unlicense, the repository', /Unlicense/.test(cr) && /jlearman\.SteelDrum/.test(cr) && cr.includes('.flac'))
    const piece = evaluate('setcpm(60)\n$: note("c5").s("steelpan").gain(0.8)')
    const prov = (await renderEvents(piece.events(1), { seconds: 1, cps: piece.cps, sounds: 'cc-by' })).played
    row('steelpan', 'the cc-by set holds it too', prov.map((p) => p.license).join(', '), 'Unlicense', prov.length === 1 && prov[0].license === 'Unlicense')
    for (const [n, midi] of [['c4', 60], ['a4', 69], ['g5', 79]] as const) {
      const a = await render(`setcpm(60)\n$: note("${n}").s("steelpan").gain(0.8).clip(1)`, 1.5)
      const hz = f0(a, 0.05, 0.8), got = 69 + 12 * Math.log2(hz / 440)
      row('steelpan', `steelpan ${n}: pitch`, `${f1(hz)} Hz (${f1((got - midi) * 100, 0)} cents)`, 'within 35 cents', Math.abs(got - midi) * 100 < 35)
    }
  })

  test('the pitched sounds play in tune: kalimba, ukulele, sax, recorder, ocarina and FM piano', async () => {
    const cases: [string, string, number][] = [['kalimba', 'a4', 69], ['ukulele', 'e4', 64], ['ukulele', 'b5', 83], ['sax_tenor', 'f3', 53], ['recorder_alto', 'g5', 79], ['ocarina', 'd5', 74], ['epiano_fm', 'a3', 57]]
    for (const [s, n, midi] of cases) {
      const a = await render(`setcpm(60)\n$: note("${n}").s("${s}").gain(0.8).clip(1)`, 1.5)
      const hz = f0(a, 0.1, 0.9), got = 69 + 12 * Math.log2(hz / 440)
      row('sounds', `${s} ${n}: pitch`, `${f1(hz)} Hz (${f1((got - midi) * 100, 0)} cents)`, 'within 35 cents', Math.abs(got - midi) * 100 < 35)
    }
  })
})

describe.skipIf(!SOUNDS)('vocal bank selection', () => {
  afterAll(closeBrowser)

  test('a repeated wrapped index warns once and plays the same audio as the local index', async () => {
    const take = (n: number) => {
      const piece = evaluate(`setcpm(30)\n$: s("vox_house_fsm*2").n(${n})`)
      return renderEvents(piece.events(2), { seconds: 2, cps: piece.cps, sounds: 'cc0' })
    }
    const wrapped = await take(35), local = await take(17)
    expect(wrapped.sampleWarnings).toEqual(['vox_house_fsm: n=35 wraps to 17 of 18 files (fsm_uh_huh_1.wav)'])
    expect(local.sampleWarnings).toEqual([])
    expect(same(wrapped.audio, local.audio)).toBe(-Infinity)
  })
})
