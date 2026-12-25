// The funk kit, rendered: scoops, falls and doits on a note; the envelope filter and wah pedal; the rotary speaker;
// the vocoder; groove templates; the alto sax and the finger bass in full through vlayers; and the new saxophone,
// brass, organ, vocal, drum, bass, guitar and break sounds held to the cc0 set. Each probe holds what it measures to its target
// (test/helpers/rows.ts). Each control at its neutral setting renders bit-identically to the piece without it, and a
// render with it set renders the same twice.
//
// Needs a browser and the sounds directory ($VOS_MUSIC_SOUNDS); without the sounds the file is skipped.
import { afterAll, describe, test } from 'vitest'
import type { Stereo } from '../src/master/loudness.ts'
import { db, mono, rms } from '../src/node/measure.ts'
import { renderDiff } from '../src/node/index.ts'
import { evaluate } from '../src/pattern/index.ts'
import { pitchTrack } from '../src/voice/psola.ts'
import { BASE_VOICING, closeBrowser, renderCode, renderCodeOnce, renderEvents, SOUNDS } from './helpers/render.ts'
import { printRows, row } from './helpers/rows.ts'

const SR = 48000
const S = (t: number) => Math.round(t * SR)
const f1 = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : String(x))
const same = (a: Stereo, b: Stereo) => renderDiff(a, b, SR).peakDb
const said = (d: number) => (d === -Infinity ? 'bit-identical' : `differ by ${f1(d)} dBFS`)
const render = (code: string, seconds: number) => renderCode(code, seconds, { voicing: BASE_VOICING })
/** a dry or reference render that several tests are read against: made once (helpers/render.ts) */
const renderOnce = (code: string, seconds: number) => renderCodeOnce(code, seconds, { voicing: BASE_VOICING })
const lvl = (a: Stereo, t0: number, t1: number) => db(rms(mono(a), S(t0), S(t1)) * Math.SQRT2)
/** the loudest 100 ms window over [t0, t1) (dB) */
const top = (a: Stereo, t0: number, t1: number, w = 0.1) => { let m = -200; for (let t = t0; t + w <= t1; t += Math.min(0.02, w)) m = Math.max(m, lvl(a, t, t + w)); return m }
/** the median pitch (Hz) of the voiced frames over [t0, t1) */
function f0(a: Stereo, t0: number, t1: number): number {
  const m = mono(a).slice(S(t0), S(t1))
  const v = Array.from(pitchTrack(m, SR).f0).filter((x) => x > 0).sort((p, q) => p - q)
  return v.length ? v[v.length >> 1] : NaN
}
const st = (f: number, ref: number) => 12 * Math.log2(f / ref)
/** neutral settings and repeat renders: a row each */
async function neutralAndTwice(step: string, base: string, neutral: string, on: string, seconds: number) {
  const d1 = same(await render(base, seconds), await render(base + neutral, seconds))
  row(step, `${neutral} vs none`, said(d1), 'bit-identical', d1 === -Infinity)
  const d2 = same(await render(base + on, seconds), await render(base + on, seconds))
  row(step, `${on} twice`, said(d2), 'bit-identical', d2 === -Infinity)
}

// one browser for the file, closed when its last describe is done
afterAll(closeBrowser)

describe.skipIf(!SOUNDS)('scoop, fall and doit', () => {
  afterAll(() => printRows('funk: pitch moves'))

  // a 1 s saw C4 (261.6 Hz) then a rest, at 60 BPM a bar (one note a cycle of 2 s)
  const NOTE = `setcpm(30)\n$: note("c4 ~").s("sawtooth")`

  test('scoop(0).fall(0).doit(0) render bit-identically to none; scoop + fall twice too', async () => {
    await neutralAndTwice('moves', NOTE, '.scoop(0).fall(0).doit(0)', '.scoop(2).fall(4)', 2)
  })

  test('a scoop starts under the note and arrives; its level starts lower', async () => {
    const a = await render(NOTE + '.scoop(2).scooptime(0.2)', 2), b = await render(NOTE, 2)
    const at0 = st(f0(a, 0, 0.06), 261.63), later = st(f0(a, 0.4, 0.8), 261.63)
    row('moves', 'scoop(2) over 0.2 s: pitch in the first 60 ms / after 0.4 s', `${f1(at0, 2)} / ${f1(later, 2)} st`, 'under -1 / 0 (±0.1)', at0 < -1 && Math.abs(later) < 0.1)
    const dip = lvl(a, 0, 0.04) - lvl(b, 0, 0.04)
    row('moves', 'scoop level in the first 40 ms re no scoop', `${f1(dip)} dB`, '-1.5 to -3', dip < -1.5 && dip > -3)
  })

  test('a fall drops from the written end and ends the note; a doit rises', async () => {
    const a = await render(NOTE + '.fall(5).falltime(0.4)', 2), b = await render(NOTE + '.doit(5).doittime(0.4)', 2)
    const before = st(f0(a, 0.5, 0.95), 261.63), mid = st(f0(a, 1.2, 1.3), 261.63)
    row('moves', 'fall(5) over 0.4 s: pitch before the end / 0.2-0.3 s into the fall', `${f1(before, 2)} / ${f1(mid, 2)} st`, '0 (±0.1) / -1 to -3.2', Math.abs(before) < 0.1 && mid < -1 && mid > -3.2)
    const after = lvl(a, 1.42, 1.9)
    row('moves', 'level after the fall is over', `${f1(after)} dB`, 'silent (under -90)', after < -90)
    const up = st(f0(b, 1.2, 1.3), 261.63)
    row('moves', 'doit(5) over 0.4 s: pitch 0.2-0.3 s into the rise', `${f1(up, 2)} st`, '+1.5 to +4', up > 1.5 && up < 4)
  })

  test('on a sample: a held tenor sax note falls off the end of the written note', async () => {
    const a = await render(`setcpm(30)\n$: note("eb4 ~").s("sax_tenor").clip(1).fall(3).falltime(0.3)`, 2)
    const p0 = st(f0(a, 0.3, 0.9), 311.13), p1 = st(f0(a, 1.15, 1.25), 311.13)
    row('moves', 'sax_tenor fall(3): pitch before / 0.15-0.25 s into the fall', `${f1(p0, 2)} / ${f1(p1, 2)} st`, '0 (±0.3) / under -0.7', Math.abs(p0) < 0.3 && p1 < -0.7)
    row('moves', 'sax_tenor after the fall', `${f1(lvl(a, 1.32, 1.9))} dB`, 'silent (under -90)', lvl(a, 1.32, 1.9) < -90)
  })
})

describe.skipIf(!SOUNDS)('the envelope filter and the wah pedal', () => {
  afterAll(() => printRows('funk: wah'))

  const GTR = `setcpm(25)\n$: note("<[e3,b3,e4] [a3,c#4,e4]>*8").s("guitar_clean").clip(0.5)`

  test('autowah(0) and wahmix(0) render bit-identically to none; autowah(1) twice too', async () => {
    await neutralAndTwice('wah', GTR, '.autowah(0)', '.autowah(1)', 2)
    const d = same(await render(GTR, 2), await render(GTR + '.wah(0.5).wahmix(0)', 2))
    row('wah', 'wah(0.5).wahmix(0) vs none', said(d), 'bit-identical', d === -Infinity)
  })

  test('the pedal sweeps the band: toe brighter than heel; level near the dry guitar', async () => {
    const cen = (a: Stereo) => {
      // spectral centroid of 0.2-6 kHz over 0.2-0.9 s, by a 4096-point DFT every 100 ms
      let num = 0, den = 0
      const m = mono(a), N = 4096
      for (let t = 0.2; t < 0.9; t += 0.1) {
        const a0 = S(t)
        for (let k = Math.round((200 * N) / SR); k < Math.round((6000 * N) / SR); k += 2) {
          let re = 0, im = 0
          for (let i = 0; i < N; i += 2) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N); const x = m[a0 + i] * w; re += x * Math.cos((2 * Math.PI * k * i) / N); im -= x * Math.sin((2 * Math.PI * k * i) / N) }
          const p = re * re + im * im
          num += k * p; den += p
        }
      }
      return ((num / den) * SR) / N
    }
    const heel = await render(GTR + '.wah(0)', 1), toe = await render(GTR + '.wah(1)', 1), dry = await render(GTR, 1)
    const ch = cen(heel), ct = cen(toe)
    row('wah', 'centroid 0.2-6 kHz: heel / toe', `${ch.toFixed(0)} / ${ct.toFixed(0)} Hz`, 'toe over 1.8 x heel', ct > 1.8 * ch)
    const mid = await render(GTR + '.wah(0.5)', 1)
    const dl = lvl(mid, 0, 1) - lvl(dry, 0, 1)
    row('wah', 'level, pedal half-way, re dry', `${f1(dl)} dB`, '-3 to +6', dl > -3 && dl < 6)
  })

  test('the follower opens the filter on each pluck and closes it as the note decays', async () => {
    // one pluck a second: the band is brighter just after the attack than late in the note
    const a = await render(`setcpm(15)\n$: note("e3").s("guitar_clean").autowah(1).wahrelease(0.05)`, 2)
    const hi = (t0: number, t1: number) => {
      // share of energy above 1 kHz, by a one-pole split
      const m = mono(a)
      let lo = 0, eh = 0, ea = 0
      const k = 1 - Math.exp((-2 * Math.PI * 1000) / SR)
      for (let i = Math.max(0, S(t0) - 2000); i < S(t1); i++) { lo += k * (m[i] - lo); if (i >= S(t0)) { eh += (m[i] - lo) ** 2; ea += m[i] ** 2 } }
      return eh / ea
    }
    const early = hi(0.02, 0.12), late = hi(1.5, 1.9)
    row('wah', 'energy above 1 kHz: just after the pluck / late in the note', `${f1(early * 100)} / ${f1(late * 100)} %`, 'early over 2 x late', early > 2 * late)
  })

  test('on a bus: mix(2, {autowah}) runs, and renders the same twice', async () => {
    const code = GTR + '.orbit(2)\nmix(2, {autowah: 1, wahq: 6})'
    const a = await render(code, 2), b = await render(code, 2), dry = await render(GTR + '.orbit(2)', 2)
    const d = same(a, b), diff = same(a, dry)
    row('wah', 'bus wah twice / vs dry', `${said(d)} / ${said(diff)}`, 'bit-identical / differs', d === -Infinity && diff > -40)
  })
})

describe.skipIf(!SOUNDS)('the rotary speaker', () => {
  afterAll(() => printRows('funk: rotary'))

  /** the level's swing rate (Hz) over [t0, t1): crossings of its mean by the 10 ms level curve, halved */
  function swing(a: Stereo, t0: number, t1: number, ch = 0): { hz: number; sd: number } {
    const x = a[ch], w = 480, e: number[] = []
    for (let i = S(t0); i + w < S(t1); i += w) { let s = 0; for (let j = 0; j < w; j++) s += x[i + j] ** 2; e.push(10 * Math.log10(s / w + 1e-20)) }
    const m = e.reduce((p, q) => p + q, 0) / e.length
    let z = 0
    for (let i = 1; i < e.length; i++) if ((e[i - 1] - m) * (e[i] - m) < 0) z++
    return { hz: z / 2 / (t1 - t0), sd: Math.sqrt(e.reduce((p, q) => p + (q - m) ** 2, 0) / e.length) }
  }
  // a held C6 sine: the horn's band
  const TONE = `$: note("c6").s("sine").clip(1).orbit(3)`

  test('rotary(0) renders bit-identically to none; rotary(1) twice too', async () => {
    await neutralAndTwice('rotary', `$: note("c4,e4,g4").s("organ_drawbar").clip(1)`, '.rotary(0)', '.rotary(1).rotaryspeed(1)', 2)
  })

  test('slow and fast: the level swings at the rotor speeds; a switch on a bus ramps', async () => {
    const a = await render(TONE + `\nmix(3, {rotary: 1, rotaryspeed: "<0 1 1 0>"})`, 8)
    const slow = swing(a, 0.5, 2), fast = swing(a, 3, 4), back = swing(a, 7, 8)
    row('rotary', 'swing of a C6 tone: slow (0.5-2 s) / fast (3-4 s) / slowing (7-8 s)', `${f1(slow.hz)} / ${f1(fast.hz)} / ${f1(back.hz)} Hz`, '0.5-1.2 / 5.5-7.5 / between', slow.hz >= 0.5 && slow.hz <= 1.2 && fast.hz >= 5.5 && fast.hz <= 7.5 && back.hz < fast.hz && back.hz > slow.hz)
    row('rotary', 'depth of the swing (SD of the 10 ms level)', `${f1(slow.sd)} / ${f1(fast.sd)} dB`, '2 to 9 dB', [slow.sd, fast.sd].every((x) => x > 2 && x < 9))
    const lr = same([a[0], a[0]], [a[1], a[1]])
    row('rotary', 'left vs right mic', said(lr), 'differ (two mics)', lr > -40)
  })

  test('the level through the speaker stays near the dry level', async () => {
    const c = `$: note("c4,e4,g4").s("organ_drawbar").clip(1)`
    const dry = await render(c, 3), wet = await render(c + '.rotary(1)', 3)
    const d = lvl(wet, 0.5, 2.5) - lvl(dry, 0.5, 2.5)
    row('rotary', 'organ chord through the slow speaker re dry', `${f1(d)} dB`, '±2 dB', Math.abs(d) < 2)
  })
})

describe.skipIf(!SOUNDS)('the vocoder', () => {
  afterAll(() => printRows('funk: vocoder'))

  const CHORD = `$: note("c3,g3,bb3,eb4").s("sawtooth").clip(1).release(0.05)`

  test('vocmix(0) renders bit-identically to none; a vocoded chord twice too', async () => {
    await neutralAndTwice('vocoder', CHORD, '.vocoder("vox_cc0_m:10").vocmix(0)', '.vocoder("vox_cc0_m:10")', 2)
  })

  test('the chord takes the phrase\'s shape: its level follows the modulator\'s, at about the chord\'s own level', async () => {
    const dry = await renderOnce(CHORD, 2), voc = await render(CHORD + '.vocoder("vox_cc0_m:10")', 2)
    const mod = await render(`$: s("vox_cc0_m").n(10)`, 2)
    const env = (a: Stereo) => Array.from({ length: 70 }, (_, i) => lvl(a, i * 0.02, i * 0.02 + 0.02))
    const corr = (x: number[], y: number[]) => {
      const mx = x.reduce((p, q) => p + q, 0) / x.length, my = y.reduce((p, q) => p + q, 0) / y.length
      let n = 0, dx = 0, dy = 0
      x.forEach((_, i) => { n += (x[i] - mx) * (y[i] - my); dx += (x[i] - mx) ** 2; dy += (y[i] - my) ** 2 })
      return n / Math.sqrt(dx * dy + 1e-20)
    }
    const r = corr(env(voc), env(mod).map((x) => Math.max(x, -80)))
    row('vocoder', 'correlation of the 20 ms level curves, vocoded chord vs the phrase', f1(r, 2), 'over 0.7', r > 0.7)
    const d = top(voc, 0, 1.4) - top(dry, 0, 1.4)
    row('vocoder', 'loudest 100 ms, vocoded re the dry chord', `${f1(d)} dB`, '±6 dB', Math.abs(d) < 6)
  })

  test('a modulator that starts at full level is not boosted at its onset: no burst over the dry chord', async () => {
    // (the trimmed shouts start at their loudest; the modulator's levelling must not divide by a level still rising)
    const dry = await renderOnce(CHORD, 2)
    for (const m of ['vox_funk:39', 'vox_funk:6']) {
      const voc = await render(CHORD + `.vocoder("${m}")`, 2)
      const d = top(voc, 0, 0.05, 0.005) - top(dry, 0, 1.4)
      row('vocoder', `${m}: loudest 5 ms of the first 50 ms re the dry chord`, `${f1(d)} dB`, 'under +6 dB', d < 6)
    }
  })

  test('on a bus: a voice part on another bus modulates the chord bus; the modulator bus can be silent', async () => {
    const code = CHORD + `.orbit(2)\n$: s("voice").note("c3").syllable("yeah").orbit(3).clip(1)\nmix(2, {vocoder: 3})\nmix(3, {gain: 0})`
    const a = await render(code, 2), b = await render(code, 2), dry = await render(CHORD + '.orbit(2)', 2)
    const d = same(a, b)
    row('vocoder', 'bus vocoder twice', said(d), 'bit-identical', d === -Infinity)
    const diff = top(a, 0, 1.4) - top(dry, 0, 1.4)
    row('vocoder', 'loudest 100 ms, vocoded bus re dry', `${f1(diff)} dB`, '±8 dB', Math.abs(diff) < 8)
  })
})

describe.skipIf(!SOUNDS)('groove templates', () => {
  afterAll(() => printRows('funk: groove'))

  // 16th clicks at 120 BPM (a 16th is 125 ms)
  const HATS = `setcpm(30)\n$: s("click*16").n(0)`
  const onsets = (a: Stereo, n: number) => {
    const m = mono(a), out: number[] = []
    let last = -1
    for (let i = 0; i < m.length && out.length < n; i++) if (Math.abs(m[i]) > 0.05 && (last < 0 || i - last > S(0.05))) { out.push(i / SR); last = i }
    return out
  }

  test('groove("0"), grooveamt(0) and groovevel("1") render bit-identically to none; a groove with groovehuman twice too', async () => {
    await neutralAndTwice('groove', HATS, '.groove("0").groovevel("1")', '.groove("mpc16:62").groovehuman(10)', 2)
    const d = same(await render(HATS, 2), await render(HATS + '.groove("mpc16:66").grooveamt(0)', 2))
    row('groove', 'groove("mpc16:66").grooveamt(0) vs none', said(d), 'bit-identical', d === -Infinity)
  })

  test('mpc16:66 moves every second 16th 32% of a step late; the others stay', async () => {
    const plain = onsets(await render(HATS, 2), 4), g = onsets(await render(HATS + '.groove("mpc16:66")', 2), 4)
    const late = (g[1] - plain[1]) * 1000, stay = (g[2] - plain[2]) * 1000
    row('groove', 'second 16th late / third 16th', `${f1(late, 2)} / ${f1(stay, 2)} ms`, '40 (±0.1) / 0', Math.abs(late - 40) < 0.1 && Math.abs(stay) < 0.05)
  })

  test('groovevel scales the steps: [1, 0.5] halves every second click', async () => {
    const a = await render(HATS + '.groovevel([1, 0.5])', 1)
    const d = lvl(a, 0.125, 0.135) - lvl(a, 0, 0.01)
    row('groove', 'second click re first', `${f1(d, 2)} dB`, '-6.02 (±0.1)', Math.abs(d + 6.02) < 0.1)
  })
})

describe.skipIf(!SOUNDS)('vlayers: the alto sax in full, the finger bass\'s whole recording', () => {
  afterAll(() => printRows('funk: vlayers'))
  const files = async (code: string, secs: number) => {
    const piece = evaluate(code)
    const r = await renderEvents(piece.events(secs), { seconds: secs, cps: piece.cps, sounds: 'cc0' })
    return r.played.map((p) => p.file)
  }

  test('sax_alto: without vlayers the rack plays as before; with it every semitone, velocity picks piano or forte, the takes rotate', async () => {
    const off = await files('setcpm(60)\n$: note("d4 d4").s("sax_alto").velocity("0.3 0.9").gain(0.8)', 1)
    row('vlayers', 'sax_alto d4 twice, none', off.join(', '), 'the rack\'s C#4 file only', off.length === 1 && off[0] === 'racks/sax.alto/Cs4_v1_r1.flac')
    const on = (await files('setcpm(60)\n$: note("d4 d4 d4 d4").s("sax_alto").velocity("0.3 0.3 0.9 0.9").gain(0.8).vlayers(1)', 1)).sort()
    const want = ['library/sax_alto/D4_f_rr0.wav', 'library/sax_alto/D4_f_rr1.wav', 'library/sax_alto/D4_p_rr0.wav', 'library/sax_alto/D4_p_rr1.wav']
    row('vlayers', 'sax_alto d4 x4 at velocity 0.3 0.3 0.9 0.9, vlayers(1)', on.join(', '), want.join(', '), JSON.stringify(on) === JSON.stringify(want))
  })

  test('sax_alto: the forte layer sounds as loud as the rack note it replaces; the piano layer is levelled to it', async () => {
    const P = (d: string) => `setcpm(30)\n$: note("c#4").s("sax_alto").gain(0.8).clip(1)${d}`
    const rack = await render(P(''), 2), f = await render(P('.velocity(0.9).vlayers(1)'), 2), pp = await render(P('.velocity(0.4).vlayers(1)'), 2)
    const df = lvl(f, 0.1, 1.5) - lvl(rack, 0.1, 1.5) - 20 * Math.log10(0.9), dp = lvl(pp, 0.1, 1.5) - lvl(rack, 0.1, 1.5) - 20 * Math.log10(0.4)
    row('vlayers', 'sax_alto c#4 forte (vlayers) re the rack note, velocity taken out', `${f1(df)} dB`, 'within 1 dB', Math.abs(df) <= 1)
    row('vlayers', 'sax_alto c#4 piano layer re the rack note, velocity taken out', `${f1(dp)} dB`, 'within 3 dB', Math.abs(dp) <= 3)
  })

  test('bass_finger: vlayers(1) as before (3 layers x 2 takes); vlayers(2) the whole recording (4 layers x 4 takes)', async () => {
    const one = await files('setcpm(60)\n$: note("a1 a1").s("bass_finger").velocity(0.8).gain(0.8).vlayers(1)', 1)
    row('vlayers', 'bass_finger a1 x2, vlayers(1)', one.join(', '), 'the rack\'s two takes', one.length === 2 && one.every((f) => f.startsWith('racks/bass.finger/A1_v2_r')))
    const vel = (await files('setcpm(60)\n$: note("a1 a1 a1 a1").s("bass_finger").velocity("0.3 0.6 0.9 1").gain(0.8).vlayers(2)', 1)).sort()
    row('vlayers', 'bass_finger a1 at velocity 0.3 0.6 0.9 1, vlayers(2)', vel.join(', '), 'layers v1 v2 v3 v4', [1, 2, 3, 4].every((l) => vel.some((f) => f.startsWith(`library/bass_finger/A1_v${l}_rr`))))
    const takes = new Set(await files('setcpm(60)\n$: note("a1*4").s("bass_finger").velocity(0.8).gain(0.8).vlayers(2)', 1))
    row('vlayers', 'bass_finger a1 x4 at one velocity, vlayers(2)', [...takes].join(', '), 'four takes', takes.size === 4)
    const d = same(await render('setcpm(60)\n$: note("a1 c2").s("sax_alto").vlayers(2)', 1), await render('setcpm(60)\n$: note("a1 c2").s("sax_alto").vlayers(1)', 1))
    row('vlayers', 'sax_alto (no whole-recording set): vlayers(2) vs vlayers(1)', said(d), 'bit-identical', d === -Infinity)
  })
})

describe.skipIf(!SOUNDS)('the funk kit sounds', () => {
  afterAll(() => printRows('funk: sounds'))
  const play = async (code: string, secs: number) => {
    const piece = evaluate(code)
    return renderEvents(piece.events(secs), { seconds: secs, cps: piece.cps, sounds: 'cc0' })
  }

  test('every new sound plays under the cc0 set, each note or hit audible, each credited', async () => {
    const hits = ['snare_vd', 'snare_vd_rim', 'snare_vd_rimshot', 'snare_vd_flam', 'snare_vd_buzz', 'snare_vd_drag', 'hat_vd', 'hat_vd_half', 'hat_vd_34', 'hat_vd_open',
      'bass_scrape', 'guitar_scratch', 'break_funk', 'break_funk_cut', 'vox_funk', 'brass_fall_pop']
    const pitched = ['trumpet_stac', 'trombone_buzz', 'brass_fall_section', 'sax_bari_stac', 'sax_bari_sub', 'sax_bari_growl', 'organ_rock', 'bass_finger_stac', 'bass_stac', 'bass_ghost', 'guitar_mute_strat']
    const NOTE: Record<string, string> = { trumpet_stac: 'a4', trombone_buzz: 'a2', brass_fall_section: 'a2', sax_bari_stac: 'c3', sax_bari_sub: 'a2', sax_bari_growl: 'a2', organ_rock: 'c4', bass_finger_stac: 'a1', bass_stac: 'a1', bass_ghost: 'a1', guitar_mute_strat: 'c4' }
    const parts = [...hits.map((s, i) => `$: s("${s}").velocity(0.9).gain(0.8).late(${i})`),
      ...pitched.map((s, i) => `$: note("${NOTE[s]}").s("${s}").velocity(0.9).clip(1).release(0.1).gain(0.8).late(${hits.length + i})`)]
    const all = [...hits, ...pitched]
    const r = await play(`setcpm(60)\n${parts.join('\n')}`, all.length + 1)
    row('sounds', 'missing under cc0', r.missing.join(', ') || 'none', 'none', r.missing.length === 0)
    const quiet = all.filter((_, i) => lvl(r.audio, i, i + 0.5) < -45)
    row('sounds', 'sounds under -45 dB', quiet.join(', ') || 'none', 'none', quiet.length === 0)
    const notCc0 = r.played.filter((p) => p.license !== 'CC0 1.0').map((p) => p.file)
    row('sounds', 'played files not CC0', notCc0.join(', ') || 'none', 'none', notCc0.length === 0)
    const by = (dir: string) => r.played.find((p) => p.file.startsWith(dir))?.credit ?? ''
    row('sounds', 'credit of a shout', by('library/vox_funk/').slice(0, 50), 'its own file (Producer Space, archive.org)', /Producer Space/.test(by('library/vox_funk/')) && /archive\.org/.test(by('library/vox_funk/')))
    row('sounds', 'credit of a pop horn fall', by('library/brass_fall_pop/').slice(0, 50), 'its own Freesound page', /freesound\.org\/people\/flakdemier\/sounds\/\d+/.test(by('library/brass_fall_pop/')))
    row('sounds', 'credit of a muted Strat note', by('library/guitar_mute_strat/').slice(0, 50), 'its own Freesound page', /freesound\.org\/people\/guitarmaster\/sounds\/\d+/.test(by('library/guitar_mute_strat/')))
  })

  test('velocity reaches the ghost notes: the snare\'s softest layer at a low velocity, its hardest at full; each hat opening its own files', async () => {
    const r = await play('setcpm(60)\n$: s("snare_vd*4").velocity("0.05 0.05 0.99 0.99").gain(0.8)', 1)
    const f = r.played.map((p) => p.file).sort()
    row('sounds', 'snare_vd at velocity 0.05 0.05 0.99 0.99', f.join(', '), 'two takes of the softest layer (n 0-2), two of the hardest (n 24-26)', f.filter((x) => /\/0[0-2]\.wav$/.test(x)).length === 2 && f.filter((x) => /\/2[4-6]\.wav$/.test(x)).length === 2)
    for (const [s, lo] of [['hat_vd', 0], ['hat_vd_half', 12], ['hat_vd_34', 24], ['hat_vd_open', 36]] as const) {
      const h = (await play(`setcpm(60)\n$: s("${s}*2").velocity("0.1 0.95").gain(0.8)`, 1)).played.map((p) => Number(p.file.match(/(\d+)\.wav$/)![1]))
      row('sounds', `${s} at velocity 0.1 0.95`, h.join(', '), `n ${lo}-${lo + 2} and ${lo + 9}-${lo + 11}`, h.length === 2 && h.some((n) => n >= lo && n <= lo + 2) && h.some((n) => n >= lo + 9 && n <= lo + 11))
    }
    // the ghost note keeps the soft hit's sound at the level gain x velocity asks (the layer is levelled to the top)
    const a = await render('setcpm(60)\n$: s("snare_vd ~ snare_vd ~").velocity("0.99 ~ 0.2 ~").gain(0.8)', 1)
    const d = top(a, 0.5, 0.75) - top(a, 0, 0.25)
    row('sounds', 'snare_vd ghost (velocity 0.2) re full hit', `${f1(d)} dB`, '-14 (±3): 20 log10(0.2 / 0.99)', Math.abs(d + 13.9) < 3)
  })

  test('the pitched sounds play in tune', async () => {
    const cases: [string, string, number][] = [['trumpet_stac', 'a4', 69], ['trumpet_stac', 'c6', 84], ['sax_bari_stac', 'c3', 48], ['sax_bari_sub', 'a2', 45],
      ['organ_rock', 'a3', 57], ['bass_finger_stac', 'a2', 45], ['bass_stac', 'a2', 45], ['guitar_mute_strat', 'c4', 60], ['brass_fall_section', 'a3', 57]]
    for (const [s, n, midi] of cases) {
      const a = await render(`setcpm(60)\n$: note("${n}").s("${s}").gain(0.8).clip(1)`, 1.5)
      // (the section fall scoops into its note: read it once it has arrived; the organ's 16' drawbar sounds an octave
      // under the note, as on organ_drawbar, and may be what the pitch track hears)
      const hz = f0(a, s === 'brass_fall_section' ? 0.05 : 0.02, s === 'brass_fall_section' ? 0.12 : 0.25), got = 69 + 12 * Math.log2(hz / 440)
      const off = s === 'organ_rock' && Math.abs(got + 12 - midi) < Math.abs(got - midi) ? got + 12 - midi : got - midi
      row('sounds', `${s} ${n}: pitch`, `${f1(hz)} Hz (${f1(off * 100, 0)} cents${off !== got - midi ? ', the 16\' octave' : ''})`, 'within 35 cents', Math.abs(off) * 100 < 35)
    }
  })

  test('the break slices line up with the break: break_funk_cut n 0-31 in order is break_funk n 0 at 100 BPM', async () => {
    // (the break is two bars: one onset every two cycles; the slices start 4 ms before their 16ths, so they play that early)
    const whole = await render('setcpm(25)\n$: s("break_funk").n(0).gain(0.8).slow(2)', 4.8)
    const cut = await render('setcpm(25)\n$: s("break_funk_cut*16").n("<[0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15] [16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31]>").gain(0.8).early(0.004 * 25 / 60)', 4.8)
    const lw = lvl(whole, 0.05, 4.7), lc = lvl(cut, 0.05, 4.7)
    const env = (a: Stereo) => Array.from({ length: 150 }, (_, i) => Math.max(-60, lvl(a, 0.05 + i * 0.03, 0.08 + i * 0.03)))
    const ew = env(whole), ec = env(cut)
    const mx = ew.reduce((p, q) => p + q, 0) / ew.length, my = ec.reduce((p, q) => p + q, 0) / ec.length
    let n = 0, dx = 0, dy = 0
    ew.forEach((_, i) => { n += (ew[i] - mx) * (ec[i] - my); dx += (ew[i] - mx) ** 2; dy += (ec[i] - my) ** 2 })
    const r = n / Math.sqrt(dx * dy)
    row('sounds', 'break re-sequenced from its slices: level / 30 ms envelope correlation', `${f1(lc - lw)} dB / ${f1(r, 2)}`, 'within 0.5 dB / over 0.9 (each slice fades in 1 ms and out 2 ms)', Math.abs(lc - lw) < 0.5 && r > 0.9)
  })
})
