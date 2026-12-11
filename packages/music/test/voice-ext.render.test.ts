// The engine's own controls, measured one probe at a time: buses and the master, automation inside a
// note and on a bus, sends, performance controls, modulation, and the rendered edits. Each probe renders a
// tiny piece through the notation and the voice engine, measures the effect the control is meant to have
// and holds it to its target (test/helpers/rows.ts).
//
// The synth voices play the base law (no part tolerance, VCA warmth or RC envelopes), so a probe measures
// its control on a clean source; the voice core has its own test (voice-core.render.test.ts).
//
// Needs a browser and the sounds directory ($VOS_MUSIC_SOUNDS); without the sounds the file is skipped.
import { afterAll, describe, test } from 'vitest'
import { type Stereo, truePeakDb } from '../src/master/loudness.ts'
import { finishMaster } from '../src/master/master.ts'
import { centroidTrack, db, levelDb, mono, powerSpectrum, rms, widthDb } from '../src/node/measure.ts'
import { BASE_VOICING, closeBrowser, renderCode, SOUNDS } from './helpers/render.ts'
import { printRows, row } from './helpers/rows.ts'

const SR = 48000

const render = (code: string, seconds: number) => renderCode(code, seconds, { voicing: BASE_VOICING })
const S = (t: number) => Math.round(t * SR)
const lvl = (a: Stereo, t0: number, t1: number) => levelDb(a, S(t0), S(t1))
const chLvl = (x: Float32Array, t0: number, t1: number) => db(rms(x, S(t0), S(t1)) * Math.SQRT2)
/** frequency from upward zero crossings (pure tones) */
function zcFreq(a: Stereo, t0: number, t1: number): number {
  const m = mono(a), xs: number[] = []
  for (let i = S(t0) + 1; i < S(t1); i++) if (m[i - 1] <= 0 && m[i] > 0) xs.push(i - 1 + -m[i - 1] / (m[i] - m[i - 1]))
  return xs.length < 2 ? NaN : ((xs.length - 1) * SR) / (xs[xs.length - 1] - xs[0])
}
/** level (dB) of one frequency via Goertzel over a window */
function tone(x: Float32Array, f: number, t0: number, t1: number): number {
  const a = S(t0), b = S(t1), w = (2 * Math.PI * f) / SR, c = 2 * Math.cos(w)
  let s1 = 0, s2 = 0
  for (let i = a; i < b; i++) { const s0 = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * (i - a)) / (b - a))) + c * s1 - s2; s2 = s1; s1 = s0 }
  return db((Math.sqrt(s1 * s1 + s2 * s2 - c * s1 * s2) / (b - a)) * 4)
}
/** band power ratio (dB) of b over a around f (+-1/6 octave), whole signal */
function bandRatio(a: Stereo, b: Stereo, f: number): number {
  const N = 8192, pa = powerSpectrum(mono(a), 0, a[0].length, N), pb = powerSpectrum(mono(b), 0, b[0].length, N)
  let sa = 0, sb = 0
  for (let k = Math.floor((f * 2 ** (-1 / 6) * N) / SR); k <= Math.ceil((f * 2 ** (1 / 6) * N) / SR); k++) { sa += pa[k]; sb += pb[k] }
  return 10 * Math.log10(sb / sa)
}
/** side/mid in a frequency band (dB) */
function bandWidth([L, R]: Stereo, lo: number, hi: number): number {
  const M = new Float32Array(L.length), Sd = new Float32Array(L.length)
  for (let i = 0; i < L.length; i++) { M[i] = (L[i] + R[i]) / 2; Sd[i] = (L[i] - R[i]) / 2 }
  const N = 8192, pm = powerSpectrum(M, 0, M.length, N), ps = powerSpectrum(Sd, 0, Sd.length, N)
  let m = 0, s = 0
  for (let k = Math.ceil((lo * N) / SR); k <= Math.floor((hi * N) / SR); k++) { m += pm[k]; s += ps[k] }
  return 10 * Math.log10(Math.max(s, 1e-30) / Math.max(m, 1e-30))
}
const firstAbove = (a: Stereo, relDb: number, from = 0) => {
  const m = mono(a); let pk = 0
  for (let i = S(from); i < m.length; i++) pk = Math.max(pk, Math.abs(m[i]))
  const th = pk * 10 ** (relDb / 20)
  for (let i = S(from); i < m.length; i++) if (Math.abs(m[i]) > th) return i / SR
  return NaN
}
const argmaxT = (a: Stereo) => { const m = mono(a); let k = 0; for (let i = 0; i < m.length; i++) if (Math.abs(m[i]) > Math.abs(m[k])) k = i; return k / SR }
const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref)
const f1 = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : String(x))

/** one probe is one test: it answers [measured, target, ok] */
function probe(feature: string, name: string, fn: () => Promise<[string, string, boolean]>, known?: { miss: string }) {
  test(`${feature}: ${name}`, async () => {
    const [m, t, ok] = await fn()
    row(feature, name, m, t, ok, known)
  })
}

const SINE = `setcps(1)\n$: note("a3").s("sine").gain(1).attack(0.005).release(0.01).sustain(1).orbit(2)`
const NOISE = `setcps(1)\n$: s("white").gain(0.5).sustain(1).orbit(2)`
const WIDE = `setcps(1)\n$: note("[a2,e3,a3]").s("supersaw").spread(0.9).gain(0.6).sustain(1).orbit(2)`
const CLICK = `note("a5").s("sine").attack(0.0005).decay(0.003).sustain(0).release(0.001).gain(2)`

describe.skipIf(!SOUNDS)('engine controls', () => {
  afterAll(async () => {
    await closeBrowser()
    printRows('engine controls')
  })

  // ------------------------------------------------------------------ 1. buses and master
  probe('bus', 'compressor gain reduction (sine -10.5 dBFS pk, thr -20, 4:1, hard knee)', async () => {
    const a = await render(SINE, 2), b = await render(SINE + `\nmix(2, {comp: -20, ratio: 4, knee: 0, compattack: 0.005, comprelease: 0.2})`, 2)
    const gr = lvl(a, 1, 1.9) - lvl(b, 1, 1.9), want = (20 * Math.log10(0.3) + 20) * 0.75
    return [`GR ${f1(gr, 2)} dB`, `${f1(want, 2)} dB ±0.5`, Math.abs(gr - want) < 0.5]
  })
  probe('bus', 'compressor makeup + parallel mix 0.5', async () => {
    const a = await render(SINE, 2), b = await render(SINE + `\nmix(2, {comp: -20, ratio: 4, knee: 0, makeup: 3, compmix: 0.5, comprelease: 0.2})`, 2)
    const g = 10 ** ((-7.15 + 3) / 20), want = 20 * Math.log10(0.5 + 0.5 * g)
    const d = lvl(b, 1, 1.9) - lvl(a, 1, 1.9)
    return [`${f1(d, 2)} dB`, `${f1(want, 2)} dB ±0.5`, Math.abs(d - want) < 0.5]
  })
  probe('bus', 'sidechain: pad on orbit 2 keyed by a muted kick on orbit 1', async () => {
    const code = `setcps(0.5)\n$: s("bd*4").bank("RolandTR909").orbit(1)\n$: note("a3").s("sawtooth").attack(0.01).sustain(1).release(0.01).orbit(2)\nmix(1, {gain: 0})\nmix(2, {comp: -40, ratio: 10, sidechain: 1, compattack: 0.002, comprelease: 0.15})`
    const a = await render(code, 2)
    const env: number[] = []
    for (let t = 0.6; t < 1.95; t += 0.01) env.push(lvl(a, t, t + 0.01))
    const dip = Math.max(...env) - Math.min(...env)
    return [`pad dips ${f1(dip)} dB at each kick`, '>= 6 dB', dip >= 6]
  })
  probe('bus', 'saturation tape: 3rd harmonic of 110 Hz (sat 0.5, satsub 0)', async () => {
    const a = await render(`setcps(1)\n$: note("a2").s("sine").gain(1).sustain(1).orbit(2)\nmix(2, {sat: 0.5, satsub: 0})`, 1.5)
    const m = mono(a), h3 = tone(m, 330, 0.5, 1.4) - tone(m, 110, 0.5, 1.4), h2 = tone(m, 220, 0.5, 1.4) - tone(m, 110, 0.5, 1.4)
    return [`H3 ${f1(h3)} dB, H2 ${f1(h2)} dB`, 'H3 > -40, H2 < -60 (odd only)', h3 > -40 && h2 < -60]
  })
  probe('bus', 'saturation tube: 2nd harmonic (sat 0.5, satsub 0)', async () => {
    const a = await render(`setcps(1)\n$: note("a2").s("sine").gain(1).sustain(1).orbit(2)\nmix(2, {sat: 0.5, sattype: "tube", satsub: 0})`, 1.5)
    const m = mono(a), h2 = tone(m, 220, 0.5, 1.4) - tone(m, 110, 0.5, 1.4)
    return [`H2 ${f1(h2)} dB`, '> -40 dB (even harmonics)', h2 > -40]
  })
  probe('bus', 'saturation sub-safe: 55 Hz below satsub 150 stays clean', async () => {
    const a = await render(`setcps(1)\n$: note("a1").s("sine").gain(1).sustain(1).orbit(2)\nmix(2, {sat: 0.8, satsub: 150})`, 1.5)
    const m = mono(a), h3 = tone(m, 165, 0.5, 1.4) - tone(m, 55, 0.5, 1.4)
    return [`H3 ${f1(h3)} dB`, '< -40 dB', h3 < -40]
  })
  probe('bus', 'EQ from a noise render: peak 1 kHz +6 / lshelf 200 -6 / hshelf 8k +4', async () => {
    const a = await render(NOISE, 2), b = await render(NOISE + `\nmix(2, {peak: 1000, peakdb: 6, peakq: 1, lshelf: 200, lshelfdb: -6, hshelf: 8000, hshelfdb: 4})`, 2)
    const p = bandRatio(a, b, 1000), l = bandRatio(a, b, 50), h = bandRatio(a, b, 16000)
    return [`1k ${f1(p)}, 50 Hz ${f1(l)}, 16k ${f1(h)} dB`, '+6 / -6 / +4 (±1)', Math.abs(p - 6) < 1 && Math.abs(l + 6) < 1 && Math.abs(h - 4) < 1]
  })
  probe('bus', 'HPF 24 dB/oct at 500 Hz: level at 250 / 125 Hz', async () => {
    const a = await render(NOISE, 2), b = await render(NOISE + `\nmix(2, {hpf: 500, hpslope: 24})`, 2)
    const x = bandRatio(a, b, 250), y = bandRatio(a, b, 125)
    return [`250 Hz ${f1(x)}, 125 Hz ${f1(y)} dB`, '~-24 per octave (-24, -48 ±4)', Math.abs(x + 24) < 4 && Math.abs(y + 48) < 4]
  })
  probe('bus', 'width 0 / 1 / 2 (side/mid)', async () => {
    const a = await render(WIDE, 1.5), b = await render(WIDE + `\nmix(2, {width: 0})`, 1.5), c = await render(WIDE + `\nmix(2, {width: 2})`, 1.5)
    const w1 = widthDb(a), w0 = widthDb(b), w2 = widthDb(c)
    return [`${f1(w0)} / ${f1(w1)} / ${f1(w2)} dB`, 'w0 < -60, w2 = w1 + 6 ±0.5', w0 < -60 && Math.abs(w2 - w1 - 6.02) < 0.5]
  })
  probe('bus', 'bass-mono below 200 Hz (monobass)', async () => {
    const a = await render(WIDE, 1.5), b = await render(WIDE + `\nmix(2, {monobass: 200})`, 1.5)
    const lo0 = bandWidth(a, 20, 70), lo1 = bandWidth(b, 20, 70), hi0 = bandWidth(a, 1000, 4000), hi1 = bandWidth(b, 1000, 4000)
    return [`side/mid <70 Hz ${f1(lo0)} -> ${f1(lo1)}; 1-4k ${f1(hi0)} -> ${f1(hi1)} dB`, 'lows drop >= 20 dB, highs within 0.5', lo0 - lo1 >= 20 && Math.abs(hi0 - hi1) < 0.5]
  })
  probe('master', 'loudness target -16 LUFS + true-peak ceiling -1 dBTP', async () => {
    const a = await render(SINE.replace('gain(1)', 'gain(3)'), 2)
    const r = finishMaster(a, SR, { lufs: -16 })
    return [`${f1(r.lufs, 2)} LUFS, ${f1(r.truePeak, 2)} dBTP`, '-16 ±0.3, <= -1', Math.abs(r.lufs + 16) < 0.3 && r.truePeak <= -0.95]
  })
  probe('master', 'default (no target): hot piece (+6 dBTP) gets <= 3 dB limiting', async () => {
    const a = await render(`setcps(2)\n$: s("bd*4, ~ sd").bank("RolandTR909").gain(3)`, 2)
    const pre = truePeakDb(a), r = finishMaster(a, SR)
    return [`pre ${f1(pre)} dBTP -> ${f1(r.truePeak, 2)} dBTP, limiter GR ${f1(r.maxGrDb, 2)} dB, trim ${f1(r.trimDb)} dB`, 'GR <= 3.1, peak <= -1', r.maxGrDb <= 3.1 && r.truePeak <= -0.95]
  })
  probe('master', 'glue compressor on the master (master({comp}))', async () => {
    const a = await render(SINE, 2), b = await render(SINE + `\nmaster({comp: -20, ratio: 2, knee: 0, comprelease: 0.2})`, 2)
    const gr = lvl(a, 1, 1.9) - lvl(b, 1, 1.9), want = (20 * Math.log10(0.3) + 20) * 0.5
    return [`GR ${f1(gr, 2)} dB`, `${f1(want, 2)} ±0.5`, Math.abs(gr - want) < 0.5]
  })
  probe('master', 'wow/flutter: flutter 10 cents at 6 Hz on a 440 Hz sine', async () => {
    const a = await render(`setcps(0.5)\n$: note("a4").s("sine").gain(1).sustain(1)\nmaster({flutter: 10, flutterrate: 6})`, 2)
    const dev: number[] = []
    for (let t = 0.3; t < 1.8; t += 0.01) dev.push(cents(zcFreq(a, t, t + 0.02), 440))
    const pk = (Math.max(...dev) - Math.min(...dev)) / 2
    return [`±${f1(pk)} cents`, '±10 (±3; 20 ms windows smooth it)', Math.abs(pk - 10) < 3]
  })

  // ------------------------------------------------------------------ 2. automation
  probe('automation', 'per-note gain ramp(0, 1) over a held 1 s note', async () => {
    const a = await render(`setcps(1)\n$: note("a3").s("sine").gain(ramp(0, 1)).attack(0.001).sustain(1).release(0.01)`, 1.2)
    const top = lvl(a, 0.95, 0.99)
    const m = [0.25, 0.5, 0.75].map((x) => lvl(a, x - 0.01, x + 0.01) - top)
    const want = [0.25, 0.5, 0.75].map((x) => 20 * Math.log10(x / 0.97))
    return [m.map((x) => f1(x)).join(' / ') + ' dB', want.map((x) => f1(x)).join(' / ') + ' ±0.5', m.every((x, i) => Math.abs(x - want[i]) < 0.5)]
  })
  probe('automation', "per-note cutoff ramp(200, 6400, 'exp') on a held saw: centroid rises", async () => {
    const a = await render(`setcps(1)\n$: note("a2").s("sawtooth").lpf(ramp(200, 6400, 'exp')).sustain(1).release(0.01)`, 1.1)
    const c = centroidTrack(a, SR, 0.05)
    const at = (t: number) => c[Math.round(t / 0.05)]
    return [`${f1(at(0.1), 0)} -> ${f1(at(0.5), 0)} -> ${f1(at(0.9), 0)} Hz`, 'monotonic rise', at(0.1) < at(0.5) && at(0.5) < at(0.9)]
  })
  probe('automation', 'pan(sine.cont()) moves inside one held note', async () => {
    const a = await render(`setcps(1)\n$: note("a3").s("sine").pan(sine.cont()).sustain(1).release(0.01)`, 1.1)
    const bal = (t: number) => chLvl(a[1], t - 0.02, t + 0.02) - chLvl(a[0], t - 0.02, t + 0.02)
    return [`R-L at 0.25 s ${f1(bal(0.25))}, 0.75 s ${f1(bal(0.75))} dB`, '> +20 then < -20', bal(0.25) > 20 && bal(0.75) < -20]
  })
  probe('automation', 'bus gain lane "<1 0.5>" on a held 2 s note', async () => {
    const a = await render(SINE + `\nmix(2, {gain: "<1 0.5>"})`, 2)
    const d = lvl(a, 1.1, 1.9) - lvl(a, 0.3, 0.9)
    return [`step ${f1(d, 2)} dB`, '-6.02 ±0.2', Math.abs(d + 6.02) < 0.2]
  })
  probe('automation', 'bus lpf saw.range(200, 8000).slow(2) sweeps one held noise event', async () => {
    const a = await render(`setcps(1)\n$: s("white").slow(2).gain(0.5).sustain(1).orbit(2)\nmix(2, {lpf: saw.range(200, 8000).slow(2)})`, 2)
    const c = centroidTrack(a, SR, 0.1)
    return [`centroid ${f1(c[2], 0)} -> ${f1(c[10], 0)} -> ${f1(c[18], 0)} Hz`, 'rising', c[2] < c[10] && c[10] < c[18]]
  })
  probe('automation', 'acurve(4): exponential 1 s attack, level at 0.5 s', async () => {
    const a = await render(`setcps(1)\n$: note("a3").s("sine").attack(1).acurve(4).sustain(1).release(0.01)`, 1.2)
    const b = await render(`setcps(1)\n$: note("a3").s("sine").attack(1).sustain(1).release(0.01)`, 1.2)
    const m = lvl(a, 0.49, 0.51) - lvl(b, 0.49, 0.51)
    const want = 20 * Math.log10((Math.exp(2) - 1) / (Math.exp(4) - 1) / 0.5)
    return [`${f1(m)} dB re a linear attack`, `${f1(want)} ±1`, Math.abs(m - want) < 1]
  })

  // ------------------------------------------------------------------ 3. sends
  probe('sends', 'reverb pre-delay roompre(0.05): gap before the wet onset', async () => {
    const a = await render(`setcps(1)\n$: ${CLICK}.dry(0).room(1).roomtype("plate").roompre(0.05)`, 1)
    const b = await render(`setcps(1)\n$: ${CLICK}.dry(0).room(1).roomtype("plate")`, 1)
    const g = firstAbove(a, -40) - firstAbove(b, -40)
    return [`${f1(g * 1000, 2)} ms`, '50 ±1 ms', Math.abs(g * 1000 - 50) < 1]
  })
  probe('sends', 'reverb return high-pass roomhp(500): lows in the tail', async () => {
    const code = `setcps(1)\n$: s("white").decay(0.05).sustain(0).dry(0).room(1).roomsize(2)`
    const a = await render(code, 2), b = await render(code + '.roomhp(500)', 2)
    const d = bandRatio(a, b, 100), h = bandRatio(a, b, 4000)
    return [`100 Hz ${f1(d)} dB, 4 kHz ${f1(h)} dB`, '100 Hz <= -20, 4k within 1', d <= -20 && Math.abs(h) < 1]
  })
  probe('sends', 'reverb types: build-up (first 30 ms share) room / plate / hall', async () => {
    const share = async (ty: string) => {
      const a = await render(`setcps(1)\n$: ${CLICK}.dry(0).room(1).roomsize(2).roomtype("${ty}")`, 2.5)
      const e = (t0: number, t1: number) => rms(mono(a), S(t0), S(t1)) ** 2 * (t1 - t0)
      return 10 * Math.log10(e(0, 0.03) / e(0, 2.5))
    }
    const r = await share('room'), p = await share('plate'), h = await share('hall')
    return [`${f1(r)} / ${f1(p)} / ${f1(h)} dB`, 'hall builds slowest (lowest share)', h < r && h < p]
  })
  probe('sends', 'gated reverb roomgate(0.25): tail 40 ms after the gate', async () => {
    const a = await render(`setcps(1)\n$: ${CLICK}.dry(0).room(1).roomsize(4).roomgate(0.25)`, 1)
    const d = lvl(a, 0.29, 0.33) - lvl(a, 0.1, 0.2)
    return [`${f1(d)} dB`, '<= -60 dB', d <= -60]
  })
  probe('sends', 'wet-only duck: duckmode("wet") dips the return, not the dry', async () => {
    const code = `setcps(1)
$: note("a3").s("sine").gain(1).sustain(1).orbit(2)
$: s("white").hpf(4000).gain(0.3).sustain(1).dry(0).room(1).orbit(2)
$: note("~ c4").s("sine").gain(0).duck(2).duckmode("wet").duckdepth(0.75).duckonset(0.003).duckattack(0.4)`
    const a = await render(code, 1.5), m = mono(a)
    const dry = tone(m, 220, 0.52, 0.6) - tone(m, 220, 0.3, 0.45)
    const hi = (t0: number, t1: number) => { const ps = powerSpectrum(m, S(t0), S(t1), 2048); let s = 0; for (let k = 200; k < 800; k++) s += ps[k]; return 10 * Math.log10(s) }
    const wet = hi(0.505, 0.55) - hi(0.3, 0.45)
    return [`dry ${f1(dry, 2)} dB, wet ${f1(wet)} dB`, 'dry within 0.3, wet <= -10', Math.abs(dry) < 0.3 && wet <= -10]
  })
  probe('sends', 'dry downbeat: mix wet "<1 0>" cuts the reverb tail at bar 2', async () => {
    const code = `setcps(1)\n$: ${CLICK}.slow(2).dry(0).room(1).roomsize(4).orbit(3).late(0.7)`
    const a = await render(code, 1.6), b = await render(code + `\nmix(3, {wet: "<1 0>"})`, 1.6)
    return [`tail 1.05-1.5 s: ${f1(lvl(a, 1.05, 1.5))} -> ${f1(lvl(b, 1.05, 1.5))} dBFS`, 'cut <= -100', lvl(b, 1.05, 1.5) <= -100]
  })
  probe('sends', 'delay feedback low-pass delaylp(1500): repeats get darker', async () => {
    const a = await render(`setcps(1)\n$: s("white").decay(0.004).sustain(0).dry(0).delay(1).delaytime(0.2).delayfeedback(0.7).delaylp(1500)`, 1)
    const c = centroidTrack(a, SR, 0.2) // windows start at 0, 0.2, ...: repeat k lands in window k
    const r = [1, 2, 3].map((k) => c[k])
    return [r.map((x) => f1(x, 0)).join(' > ') + ' Hz', 'decreasing', r[0] > r[1] && r[1] > r[2]]
  })
  probe('sends', 'ping-pong: repeats alternate L / R', async () => {
    const a = await render(`setcps(1)\n$: ${CLICK}.dry(0).delay(1).delaytime(0.2).delayfeedback(0.6).pingpong(1)`, 1)
    const bal = [1, 2, 3, 4].map((k) => chLvl(a[0], 0.2 * k, 0.2 * k + 0.05) - chLvl(a[1], 0.2 * k, 0.2 * k + 0.05))
    return [bal.map((x) => f1(x, 0)).join(' / ') + ' dB (L-R)', '+ - + -, |x| > 30', bal[0] > 30 && bal[1] < -30 && bal[2] > 30 && bal[3] < -30]
  })
  probe('sends', 'two delay times on one orbit (dline)', async () => {
    const a = await render(`setcps(1)\n$: ${CLICK}.dry(0).delay(1).delaytime(0.25).delayfeedback(0)\n$: ${CLICK}.dry(0).delay(1).delaytime(0.4).delayfeedback(0).dline(1)`, 0.6)
    const e1 = lvl(a, 0.245, 0.26), e2 = lvl(a, 0.395, 0.41), gap = lvl(a, 0.3, 0.38)
    return [`echo 0.25 s ${f1(e1)}, 0.4 s ${f1(e2)}, between ${f1(gap)} dBFS`, 'both echoes > between + 40', e1 > gap + 40 && e2 > gap + 40]
  })

  // ------------------------------------------------------------------ 4. performance
  probe('performance', 'veltone(1): velocity 0.3 vs 1 (decaying saw c3)', async () => {
    const code = (v: number) => `setcps(0.5)\n$: note("c3").s("sawtooth").decay(1).sustain(0).velocity(${v}).veltone(1)`
    const a = await render(code(1), 2), b = await render(code(0.3), 2)
    const ca = centroidTrack(a, SR, 0.1)[1], cb = centroidTrack(b, SR, 0.1)[1]
    const tail = (x: Stereo) => { const pk = lvl(x, 0, 0.05); let t = 0.05; while (t < 1.9 && lvl(x, t, t + 0.02) > pk - 30) t += 0.01; return t }
    return [`centroid ${f1(ca, 0)} -> ${f1(cb, 0)} Hz; -30 dB at ${f1(tail(a), 2)} -> ${f1(tail(b), 2)} s`, 'darker and shorter', cb < ca * 0.7 && tail(b) < tail(a)]
  })
  // Stale: the probe was written when this hat was one recording, the same on every hit until rr(1) varied
  // it. The hat is now a kit sound with four takes that rotate by default, so it measures 4 -> 4.
  probe('performance', 'round robin rr(1): 8 hits of a one-take hat all differ', async () => {
    const hits = async (rr: string) => {
      const a = await render(`setcps(4)\n$: s("hh").bank("RolandTR909")${rr}`, 2)
      const h = Array.from({ length: 8 }, (_, i) => a[0].subarray(S(i / 4), S(i / 4) + 2000))
      let distinct = 1
      for (let i = 1; i < 8; i++) if (h.slice(0, i).every((p) => p.some((x, j) => Math.abs(x - h[i][j]) > 1e-4))) distinct++
      return distinct
    }
    const off = await hits(''), on = await hits('.rr(1)')
    return [`distinct hits ${off} -> ${on}`, '1 -> 8', off === 1 && on === 8]
  }, { miss: 'stale probe: the hat has four takes that rotate by default' })
  probe('performance', 'round robin rr(1) through the takes of glitch (8 takes)', async () => {
    const a = await render(`setcps(1)\n$: s("glitch*4").rr(1)`, 1), b = await render(`setcps(1)\n$: s("glitch").n("<0 1 2 3>").fast(4)`, 1)
    let d = 0
    for (let i = 0; i < a[0].length; i++) d = Math.max(d, Math.abs(a[0][i] - b[0][i]))
    return [`max |rr - n(0..3)| ${d.toExponential(1)}`, '0 (takes in order)', d < 1e-6]
  })
  probe('performance', 'mono legato glide(0.1): a3 -> e4, 95 % of the slide', async () => {
    const a = await render(`setcps(1)\n$: note("a3 e4").s("sine").mono(1).glide(0.1)`, 1)
    const target = 700, f = (t: number) => cents(zcFreq(a, t, t + 0.006), 220)
    let t95 = NaN
    for (let t = 0.5; t < 0.8; t += 0.002) if (f(t) >= 0.95 * target) { t95 = t + 0.003 - 0.5; break }
    const jump = lvl(a, 0.5, 0.52) - lvl(a, 0.46, 0.48)
    return [`95 % at ${f1(t95 * 1000, 0)} ms; level step at the 2nd note ${f1(jump, 2)} dB`, '~100 ms (±20); no retrigger (|step| < 1)', Math.abs(t95 - 0.1) < 0.02 && Math.abs(jump) < 1]
  })
  probe('performance', 'shaped vibrato vibdelay(0.3) vibrise(0.2)', async () => {
    const a = await render(`setcps(1)\n$: note("a4").s("sine").vib(6).vibmod(0.5).vibdelay(0.3).vibrise(0.2).sustain(1)`, 1)
    const dev = (t0: number, t1: number) => { const d: number[] = []; for (let t = t0; t < t1; t += 0.005) d.push(Math.abs(cents(zcFreq(a, t, t + 0.01), 440))); return Math.max(...d) }
    const early = dev(0.05, 0.28), late = dev(0.55, 0.95)
    return [`before ${f1(early)} cents, after ${f1(late)} cents`, '< 5, then ~50', early < 5 && late > 35 && late < 60]
  })
  probe('performance', "bend(ramp(-2, 0, 'exp', 0.2)): scoop at 0.1 s", async () => {
    const a = await render(`setcps(1)\n$: note("a4").s("sine").bend(ramp(-2, 0, 'exp', 0.2)).sustain(1)`, 0.6)
    const m = cents(zcFreq(a, 0.095, 0.105), 440) / 100, want = -2 + 2 * ((Math.exp(2) - 1) / (Math.exp(4) - 1))
    const end = cents(zcFreq(a, 0.3, 0.4), 440)
    return [`${f1(m, 2)} st at 0.1 s, ${f1(end, 1)} cents at 0.35 s`, `${f1(want, 2)} st ±0.1, 0 ±2`, Math.abs(m - want) < 0.1 && Math.abs(end) < 2]
  })
  probe('performance', 'strum(0.02): chord-tone onsets', async () => {
    const a = await render(`setcps(1)\n$: note("[a3,a5,a7]").late(0.1).s("sine").attack(0.0005).strum(0.02)`, 0.5)
    const b = await render(`setcps(1)\n$: note("[a3,a5,a7]").late(0.1).s("sine").attack(0.0005).strum(0.02).strumdir("down")`, 0.5)
    const on = (x: Stereo, f: number) => { const m = mono(x), ref = tone(m, f, 0.25, 0.26); for (let t = 0; t < 0.3; t += 0.0005) if (tone(m, f, t, t + 0.01) > ref - 12) return t * 1000; return NaN }
    const c = await render(`setcps(1)\n$: note("[a3,a5,a7]").late(0.1).s("sine").attack(0.0005)`, 0.5)
    const fs = [220, 880, 3520], base = fs.map((f) => on(c, f)) // same detector on the unstrummed chord cancels its bias
    const up = fs.map((f, i) => on(a, f) - base[i]), dn = fs.map((f, i) => on(b, f) - base[i])
    const ok = Math.abs(up[1] - up[0] - 20) < 2 && Math.abs(up[2] - up[1] - 20) < 2 && Math.abs(dn[0] - dn[1] - 20) < 2 && Math.abs(dn[1] - dn[2] - 20) < 2
    return [`up ${up.map((x) => f1(x, 1)).join('/')} ms, down ${dn.map((x) => f1(x, 1)).join('/')} ms`, 'steps of 20 ±2 ms', ok]
  })
  probe('performance', 'choke group cut(1): open hat stopped by a silent closed hat at 0.5 s', async () => {
    const code = (c: string) => `setcps(1)\n$: s("oh ~ ~ ~").bank("RolandTR909")${c}\n$: s("~ ~ hh ~").bank("RolandTR909").gain(0)${c}`
    const a = await render(code(''), 1), b = await render(code('.cut(1)'), 1)
    return [`0.51-0.6 s: ${f1(lvl(a, 0.51, 0.6))} -> ${f1(lvl(b, 0.51, 0.6))} dBFS`, 'choked <= -100', lvl(a, 0.51, 0.6) > -60 && lvl(b, 0.51, 0.6) <= -100]
  })
  probe('performance', 'drift(8): slow random pitch wander on a held sine', async () => {
    const a = await render(`setcps(0.25)\n$: note("a4").s("sine").drift(8).driftrate(1).sustain(1)`, 3)
    const d: number[] = []
    for (let t = 0.1; t < 2.9; t += 0.02) d.push(cents(zcFreq(a, t, t + 0.02), 440))
    const mx = Math.max(...d.map(Math.abs))
    return [`max |dev| ${f1(mx)} cents`, '2..9 cents', mx > 2 && mx < 9]
  })

  // ------------------------------------------------------------------ 5. modulation
  probe('modulation', 'tremolo(4) shape sine depth 1: dips and rate', async () => {
    const a = await render(`setcps(1)\n$: note("a4").s("sine").tremolo(4).tremoloshape("sine").sustain(1)`, 1.1)
    const env: number[] = []
    for (let t = 0; t < 1; t += 0.005) env.push(lvl(a, t, t + 0.005))
    const mins: number[] = []
    for (let i = 1; i < env.length - 1; i++) if (env[i] < env[i - 1] && env[i] <= env[i + 1] && env[i] < Math.max(...env) - 20) mins.push(i * 0.005)
    const rate = (mins.length - 1) / (mins[mins.length - 1] - mins[0])
    return [`${f1(rate, 2)} Hz, depth ${f1(Math.max(...env) - Math.min(...env))} dB`, '4 ±0.2 Hz, depth > 30 dB', Math.abs(rate - 4) < 0.2 && Math.max(...env) - Math.min(...env) > 30]
  })
  // the 6 dB swing was measured against a reference render
  probe('modulation', 'tremolo default (measured law): depth 0.5 floor', async () => {
    const a = await render(`setcps(1)\n$: note("a3").s("sine").tremolo(2).tremolodepth(0.5).sustain(1)`, 1.1)
    const env: number[] = []
    for (let t = 0.02; t < 1; t += 0.01) env.push(lvl(a, t, t + 0.01))
    const d = Math.max(...env) - Math.min(...env)
    return [`swing ${f1(d, 2)} dB`, '6.0 ±0.6 (gain 0.5..1)', Math.abs(d - 6.02) < 0.6]
  })
  probe('modulation', 'autopan(2): L/R swing on a held mono note', async () => {
    const a = await render(`setcps(1)\n$: note("a3").s("sine").autopan(2).sustain(1)`, 1.1)
    const b = (t: number) => chLvl(a[1], t, t + 0.02) - chLvl(a[0], t, t + 0.02)
    const xs = [0.115, 0.365, 0.615, 0.865].map(b)
    return [xs.map((x) => f1(x, 0)).join(' / ') + ' dB (R-L)', 'alternating, |x| > 20', xs[0] > 20 && xs[1] < -20 && xs[2] > 20 && xs[3] < -20]
  })
  probe('modulation', 'chorus(1) widens a mono note', async () => {
    const a = await render(`setcps(1)\n$: note("a3").s("sawtooth").sustain(1)`, 1.5), b = await render(`setcps(1)\n$: note("a3").s("sawtooth").chorus(1).sustain(1)`, 1.5)
    return [`side/mid ${f1(widthDb(a, S(0.3), S(1.4)))} -> ${f1(widthDb(b, S(0.3), S(1.4)))} dB`, '-inf -> > -20', widthDb(a, S(0.3), S(1.4)) < -100 && widthDb(b, S(0.3), S(1.4)) > -20]
  })
  probe('modulation', 'phaser(1) on noise: notch moves (spectra 0.25 s apart)', async () => {
    const a = await render(`setcps(1)\n$: s("white").gain(0.5).phaser(1).phaserdepth(1).sustain(1)`, 1.2)
    const m = mono(a)
    const sp = (t: number) => powerSpectrum(m, S(t), S(t) + 2048, 2048)
    const p = sp(0.3), q = sp(0.55)
    let mx = 0
    for (let k = 10; k < 200; k++) mx = Math.max(mx, Math.abs(10 * Math.log10(p[k] / q[k])))
    return [`max band change ${f1(mx)} dB`, '> 10 dB', mx > 10]
  })
  probe('modulation', 'bus chorus + tremolo on orbit 2 (mix)', async () => {
    const a = await render(SINE + `\nmix(2, {chorus: 1, tremolo: 4, tremoloshape: "sine"})`, 2)
    const env: number[] = []
    for (let t = 0.5; t < 1.5; t += 0.005) env.push(lvl(a, t, t + 0.005))
    return [`width ${f1(widthDb(a, S(0.3), S(1.9)))} dB, swing ${f1(Math.max(...env) - Math.min(...env))} dB`, 'width > -20, swing > 20', widthDb(a, S(0.3), S(1.9)) > -20 && Math.max(...env) - Math.min(...env) > 20]
  })

  // ------------------------------------------------------------------ 6. rendered edits
  probe('edits', 'reverse swell(1.5): reversed note + reverb ends on its own onset (0.5 s)', async () => {
    const a = await render(`setcps(1)\n$: note("~ a4").s("sine").attack(0.0005).decay(0.1).sustain(0).room(0.8).roomsize(2).swell(1.5)`, 1)
    const t = argmaxT(a), after = lvl(a, 0.501, 0.6)
    return [`peak at ${f1((t - 0.5) * 1000, 3)} ms from target; after target ${f1(after)} dBFS`, '|Δ| <= 1 ms, silent after', Math.abs(t - 0.5) <= 0.001 && after < -100]
  })
  probe('edits', 'reverse swell with swellat(2): a group ends on bar 3', async () => {
    const a = await render(`setcps(1)\n$: note("a4 e5").s("sine").attack(0.0005).decay(0.1).sustain(0).dry(0).room(1).roomsize(1.5).swell(2).swellat(2)`, 2.5)
    const m = mono(a); let last = 0
    for (let i = 0; i < m.length; i++) if (Math.abs(m[i]) > 1e-5) last = i
    return [`last sound at ${f1((last / SR - 2) * 1000, 3)} ms from 2.0 s`, '|Δ| <= 1 ms', Math.abs(last / SR - 2) <= 0.001]
  })
  probe('edits', 'tape stop [1, 0.5] on a bus: pitch falls 1 -> 0, resumes at 1.5 s', async () => {
    const a = await render(`setcps(1)\n$: note("a4").s("sine").gain(1).sustain(1).slow(2).orbit(2)\nmix(2, {tapestop: [1, 0.5]})`, 2)
    const r = [0.25, 0.5, 0.75].map((x) => zcFreq(a, 1 + 0.5 * x - 0.01, 1 + 0.5 * x + 0.01) / 440)
    const back = zcFreq(a, 1.55, 1.7) / 440
    const ok = r.every((y, i) => Math.abs(y - (1 - [0.25, 0.5, 0.75][i])) < 0.05) && Math.abs(back - 1) < 0.01
    return [`rate ${r.map((x) => f1(x, 2)).join(' / ')}, after ${f1(back, 3)}`, '0.75 / 0.50 / 0.25 (±0.05), 1', ok]
  })
  probe('edits', 'stutter [0, 0.25, 4, 1, 12] on a bus: slice 1 repeated, each an octave lower', async () => {
    const a = await render(`setcps(1)\n$: note("a3 e4 a4 e5").s("sine").gain(1).orbit(2)\nmix(2, {stutter: [0, 0.25, 4, 1, 12]})`, 1.2)
    const f = [0, 1, 2].map((i) => zcFreq(a, i * 0.25 + 0.05, i * 0.25 + 0.2))
    const want = [220, 110, 55]
    return [f.map((x) => f1(x, 1)).join(' / ') + ' Hz', '220 / 110 / 55 (±2 %)', f.every((x, i) => Math.abs(x / want[i] - 1) < 0.02)]
  })
  probe('edits', 'master stutter: 4 x 1/8 repeats of the first 8th', async () => {
    const a = await render(`setcps(1)\n$: note("a3 c4 e4 a4 c5 e5 a5 c6").s("sine").gain(1)\nmaster({stutter: {at: 0, len: 0.125, count: 4}})`, 1)
    const f = [0, 1, 2, 3, 4].map((i) => zcFreq(a, i * 0.125 + 0.02, i * 0.125 + 0.1))
    return [f.map((x) => f1(x, 0)).join(' / ') + ' Hz', '220 x4, then 523 (live c5)', f.slice(0, 4).every((x) => Math.abs(x / 220 - 1) < 0.02) && Math.abs(f[4] / 523.25 - 1) < 0.02]
  })
})
