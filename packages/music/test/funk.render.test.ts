// The funk kit's engine tools, rendered: scoops, falls and doits on a note; the envelope filter and wah pedal; the
// rotary speaker; the vocoder; groove templates. Each probe holds what it measures to its target
// (test/helpers/rows.ts). Each control at its neutral setting renders bit-identically to the piece without it, and a
// render with it set renders the same twice.
//
// Needs a browser and the sounds directory ($VOS_MUSIC_SOUNDS); without the sounds the file is skipped.
import { afterAll, describe, test } from 'vitest'
import type { Stereo } from '../src/master/loudness.ts'
import { db, mono, rms } from '../src/node/measure.ts'
import { renderDiff } from '../src/node/index.ts'
import { pitchTrack } from '../src/voice/psola.ts'
import { BASE_VOICING, closeBrowser, renderCode, SOUNDS } from './helpers/render.ts'
import { printRows, row } from './helpers/rows.ts'

const SR = 48000
const S = (t: number) => Math.round(t * SR)
const f1 = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : String(x))
const same = (a: Stereo, b: Stereo) => renderDiff(a, b, SR).peakDb
const said = (d: number) => (d === -Infinity ? 'bit-identical' : `differ by ${f1(d)} dBFS`)
const render = (code: string, seconds: number) => renderCode(code, seconds, { voicing: BASE_VOICING })
const lvl = (a: Stereo, t0: number, t1: number) => db(rms(mono(a), S(t0), S(t1)) * Math.SQRT2)
/** the loudest 100 ms window over [t0, t1) (dB) */
const top = (a: Stereo, t0: number, t1: number) => { let m = -200; for (let t = t0; t + 0.1 <= t1; t += 0.02) m = Math.max(m, lvl(a, t, t + 0.1)); return m }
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

describe.skipIf(!SOUNDS)('scoop, fall and doit', () => {
  afterAll(async () => { await closeBrowser(); printRows('funk: pitch moves') })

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
  afterAll(async () => { await closeBrowser(); printRows('funk: wah') })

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
  afterAll(async () => { await closeBrowser(); printRows('funk: rotary') })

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
  afterAll(async () => { await closeBrowser(); printRows('funk: vocoder') })

  const CHORD = `$: note("c3,g3,bb3,eb4").s("sawtooth").clip(1).release(0.05)`

  test('vocmix(0) renders bit-identically to none; a vocoded chord twice too', async () => {
    await neutralAndTwice('vocoder', CHORD, '.vocoder("vox_cc0_m:10").vocmix(0)', '.vocoder("vox_cc0_m:10")', 2)
  })

  test('the chord takes the phrase\'s shape: its level follows the modulator\'s, at about the chord\'s own level', async () => {
    const dry = await render(CHORD, 2), voc = await render(CHORD + '.vocoder("vox_cc0_m:10")', 2)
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
  afterAll(async () => { await closeBrowser(); printRows('funk: groove') })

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
