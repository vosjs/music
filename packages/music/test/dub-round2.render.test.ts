// The second round of dubstep tools, measured one probe at a time: a sound set held through bounce(), the
// voice source, comb / flanger / multi-stage phaser, mid/side bass-mono and width-above, the transient
// shaper, the wavetable oscillator, the waveshaper menu, the auto sub and time-stretch. Each probe renders a
// tiny piece through the notation and the voice engine and holds what it measures to its target
// (test/helpers/rows.ts).
//
// The synth voices play the base law, so a probe measures its control on a clean source.
//
// Needs a browser and the sounds directory ($VOS_MUSIC_SOUNDS); without the sounds the file is skipped.
import { afterAll, describe, test } from 'vitest'
import { type Stereo } from '../src/master/loudness.ts'
import { db, mono, powerSpectrum, rms } from '../src/node/measure.ts'
import { SoundSetError } from '../src/node/index.ts'
import { evaluate } from '../src/pattern/index.ts'
import { BASE_VOICING, closeBrowser, renderCode, renderCodeOnce, renderEvents, SOUNDS } from './helpers/render.ts'
import { printRows, row } from './helpers/rows.ts'

const render = (code: string, seconds: number) => renderCode(code, seconds, { voicing: BASE_VOICING })
/** a dry or reference render that several probes are read against: made once (helpers/render.ts) */
const renderOnce = (code: string, seconds: number) => renderCodeOnce(code, seconds, { voicing: BASE_VOICING })
const SR = 48000

const S = (t: number) => Math.round(t * SR)
const lvl = (a: Stereo, t0: number, t1: number) => { const m = mono(a); return db(rms(m, S(t0), S(t1)) * Math.SQRT2) }
const f1 = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : String(x))
/** level (dB) of one frequency via a Hann-windowed Goertzel over a window */
function tone(x: Float32Array, f: number, t0: number, t1: number): number {
  const a = S(t0), b = S(t1), w = (2 * Math.PI * f) / SR, c = 2 * Math.cos(w)
  let s1 = 0, s2 = 0
  for (let i = a; i < b; i++) { const s0 = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * (i - a)) / (b - a))) + c * s1 - s2; s2 = s1; s1 = s0 }
  return db((Math.sqrt(s1 * s1 + s2 * s2 - c * s1 * s2) / (b - a)) * 4)
}
/** smoothed spectrum peak (Hz) within [lo, hi] */
function peakIn(ps: Float64Array, N: number, lo: number, hi: number, half = 3): number {
  const sm = (k: number) => { let s = 0; for (let j = -half; j <= half; j++) s += ps[k + j] ?? 0; return s }
  let best = -1, bk = 0
  for (let k = Math.floor((lo * N) / SR); k <= Math.ceil((hi * N) / SR); k++) { const v = sm(k); if (v > best) { best = v; bk = k } }
  return (bk * SR) / N
}
/** RBJ low-pass, run over a signal */
function lowpass(x: Float32Array, f: number, q = Math.SQRT1_2): Float32Array {
  const w = (2 * Math.PI * f) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al
  const b0 = (1 - c) / 2 / a0, b1 = (1 - c) / a0, b2 = b0, a1 = (-2 * c) / a0, a2 = (1 - al) / a0
  const y = new Float32Array(x.length)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v }
  return y
}
/** upward zero crossings (fractional sample positions) */
function crossings(x: Float32Array, a: number, b: number): number[] {
  const xs: number[] = []
  for (let i = a + 1; i < b; i++) if (x[i - 1] <= 0 && x[i] > 0) xs.push(i - 1 + -x[i - 1] / (x[i] - x[i - 1]))
  return xs
}
/** pitch track in cents re f (one value per period, at the period's middle, s) from a twice-low-passed signal */
function centsTrack(a: Stereo, f: number, t0: number, t1: number): [number, number][] {
  const x = lowpass(lowpass(mono(a), f * 1.3), f * 1.3)
  const xs = crossings(x, S(t0), S(t1))
  const out: [number, number][] = []
  for (let i = 1; i < xs.length; i++) out.push([(xs[i] + xs[i - 1]) / 2 / SR, 1200 * Math.log2(SR / (xs[i] - xs[i - 1]) / f)])
  return out
}
/** rate (Hz) of a periodic track: upward crossings of its mean (with hysteresis), times from the track */
function oscRate(tr: [number, number][]): number {
  const vs = tr.map((x) => x[1]), mean = vs.reduce((a, b) => a + b, 0) / vs.length, hy = (Math.max(...vs) - Math.min(...vs)) * 0.15
  const ts: number[] = []
  let armed = false
  for (let i = 1; i < tr.length; i++) { if (vs[i] < mean - hy) armed = true; if (armed && vs[i - 1] < mean && vs[i] >= mean) { ts.push(tr[i][0]); armed = false } }
  return ts.length < 2 ? NaN : (ts.length - 1) / (ts[ts.length - 1] - ts[0])
}
const trackOf = (a: Stereo, t0: number, t1: number, w = 0.01) => { const out: number[] = []; for (let t = t0; t + w <= t1; t += w) out.push(lvl(a, t, t + w)); return out }
/** period (s) of a level track by autocorrelation (first peak after the first trough) */
function acPeriod(tr: number[], w: number): number {
  const m = tr.reduce((a, b) => a + b, 0) / tr.length, x = tr.map((v) => v - m)
  const ac = (lag: number) => { let s = 0; for (let i = 0; i + lag < x.length; i++) s += x[i] * x[i + lag]; return s }
  let lag = 1
  while (lag < x.length / 2 && ac(lag) > 0) lag++
  let best = lag, bv = -Infinity
  for (; lag < x.length / 2; lag++) { const v = ac(lag); if (v > bv) { bv = v; best = lag } }
  return best * w
}
/** harmonic levels (dB) of a steady tone at f0 */
const harmonics = (a: Stereo, f0: number, hs: number[], t0: number, t1: number) => { const m = mono(a); return hs.map((h) => tone(m, h * f0, t0, t1)) }
/** least-squares slope (dB / octave) of harmonic levels against log2(h) */
function slope(hs: number[], ls: number[]): number {
  const x = hs.map(Math.log2), n = x.length, mx = x.reduce((a, b) => a + b, 0) / n, my = ls.reduce((a, b) => a + b, 0) / n
  let num = 0, den = 0
  for (let i = 0; i < n; i++) { num += (x[i] - mx) * (ls[i] - my); den += (x[i] - mx) ** 2 }
  return num / den
}
/** energy above k f0 re energy below 1.5 f0, dB */
const bright = (a: Stereo, f0: number, t0: number, t1: number, k = 3.5, N = 4096) => {
  const ps = powerSpectrum(mono(a), S(t0), S(t1), N)
  let lo = 0, hi = 0
  for (let i = 1; i < ps.length; i++) { const f = (i * SR) / N; if (f < 1.5 * f0) lo += ps[i]; else if (f > k * f0) hi += ps[i] }
  return 10 * Math.log10(hi / lo)
}
/** inharmonic energy below 20 kHz re harmonic energy, dB (32768-point spectrum, +-40 Hz around each harmonic) */
function inharm(a: Stereo, f0: number): number {
  const NN = 32768, ps = powerSpectrum(mono(a), S(0.3), S(1.3), NN)
  let h = 0, n = 0
  for (let k = 1; k < ps.length; k++) { const f = (k * SR) / NN; if (f > 20000) break; const d = Math.abs(f / f0 - Math.round(f / f0)) * f0; if (d < 40) h += ps[k]; else n += ps[k] }
  return 10 * Math.log10(n / h)
}
/** mid and side signals */
const ms = ([L, R]: Stereo): [Float32Array, Float32Array] => { const m = new Float32Array(L.length), s = new Float32Array(L.length); for (let i = 0; i < L.length; i++) { m[i] = (L[i] + R[i]) / 2; s[i] = (L[i] - R[i]) / 2 } return [m, s] }

/** one probe is one test: it answers [measured, target, ok] */
function probe(feature: string, name: string, fn: () => Promise<[string, string, boolean]>) {
  test(`${feature}: ${name}`, async () => {
    const [m, t, ok] = await fn()
    row(feature, name, m, t, ok)
  })
}

describe.skipIf(!SOUNDS)('dubstep tools, round 2', () => {
  afterAll(async () => {
    await closeBrowser()
    printRows('dubstep tools, round 2')
  })

  // ------------------------------------------------------------------ a sound set held through bounce()
  /** a piece rendered held to the cc0 set: the error it stops with, or the sounds it played */
  const heldCc0 = async (code: string) => {
    const piece = evaluate(code)
    try {
      const r = await renderEvents(piece.events(4), { seconds: 4, cps: piece.cps, sounds: 'cc0', voicing: BASE_VOICING, bounces: piece.bounces() })
      return { refused: null, sounds: [...new Set(r.played.map((f) => f.sound))] }
    } catch (e) {
      if (!(e instanceof SoundSetError)) throw e
      return { refused: e, sounds: [] as string[] }
    }
  }
  probe('cc0', 'a slice of a bounce of a CC BY sample (vox_ooh, nested twice) is refused', async () => {
    const r = await heldCc0(`setcpm(140 / 4)\nbounce("inner", s("vox_ooh"), { bars: 1 })\nbounce("outer", s("inner").speed(0.5), { bars: 1 })\n$: s("outer").slice(4, "0 1 2 3")`)
    const named = !!r.refused?.refused.some((x) => x.name === 'vox_ooh')
    return [`${r.refused ? 'refused' : 'rendered'}, vox_ooh ${named ? 'named' : 'not named'}`, 'refused, named', named]
  })
  probe('cc0', 'a bounce of CC0 sounds passes and lists the sounds inside it; a bounce nobody plays is not held to the set', async () => {
    const r = await heldCc0(`setcpm(140 / 4)\nbounce("chop", s("bd*4").bank("RolandTR909"), { bars: 1 })\nbounce("spare", s("vox_ooh"), { bars: 1 })\n$: s("chop").slice(4, "0 1 2 3")`)
    const listed = r.sounds.includes('vos909') && !r.sounds.includes('vox_ooh')
    return [`${r.refused ? `refused: ${r.refused.message}` : 'rendered'}, played ${r.sounds.join(', ') || 'nothing'}`, 'rendered, vos909 listed, vox_ooh not', !r.refused && listed]
  })

  // ------------------------------------------------------------------ voice
  // the dry source: formantmix(0) keeps the default "ah" stage but passes it dry
  const VOICE = (x: string, note = 'a2') => `setcpm(30 / 4)\n$: note("${note}").s("voice").gain(0.6).sustain(1).release(0.01).formantmix(0).vvib(0).vjitter(0).vshimmer(0).vscoop(0).vbreath(0)${x}`
  const HS = [2, 3, 4, 6, 8, 12, 16, 24, 32]
  probe('voice', 'harmonic tilt: vtilt 0 -> 1 steepens the source slope (harmonics 2-32 of A2)', async () => {
    const a = await render(VOICE('.vtilt(0)'), 2), b = await render(VOICE('.vtilt(1)'), 2)
    const s0 = slope(HS, harmonics(a, 110, HS, 0.5, 1.8)), s1 = slope(HS, harmonics(b, 110, HS, 0.5, 1.8))
    return [`${f1(s0)} -> ${f1(s1)} dB/oct`, 'steeper by >= 4 dB/oct', s0 - s1 >= 4]
  })
  probe('voice', 'open quotient: voq 0.4 (pressed) is brighter than voq 0.8 (breathy)', async () => {
    const a = await render(VOICE('.vtilt(0).voq(0.4)'), 2), b = await render(VOICE('.vtilt(0).voq(0.8)'), 2)
    const x = bright(a, 110, 0.5, 1.8), y = bright(b, 110, 0.5, 1.8)
    const h1 = harmonics(a, 110, [1], 0.5, 1.8)[0] - harmonics(b, 110, [1], 0.5, 1.8)[0]
    return [`energy above 3.5 f0: ${f1(x)} vs ${f1(y)} dB (H1 diff ${f1(h1)} dB)`, 'voq 0.4 brighter by > 3 dB', x - y > 3]
  })
  probe('voice', 'band-limited: inharmonic energy of A5 (880 Hz, vtilt 0, voq 0.4) below 20 kHz', async () => {
    const a = await render(VOICE('.vtilt(0).voq(0.4)', 'a5'), 1.5)
    const r = inharm(a, 880)
    return [`${f1(r)} dB re harmonic`, '< -60 dB', r < -60]
  })
  probe('voice', 'vibrato: rate and depth (vvib 30 c, vvibrate 5.5, delay 0.25 s), none before the delay', async () => {
    const a = await render(VOICE('.vvib(30).vvibrate(5.5).vvibdelay(0.25).vvibrise(0.2)', 'a3'), 3)
    const tr = centsTrack(a, 220, 0.6, 2.9), pre = centsTrack(a, 220, 0.05, 0.24)
    const r = oscRate(tr), vs = tr.map((x) => x[1]), depth = (Math.max(...vs) - Math.min(...vs)) / 2, early = Math.max(...pre.map((x) => Math.abs(x[1])))
    return [`${f1(r, 2)} Hz, depth ±${f1(depth)} c, before delay ±${f1(early)} c`, 'rate 5.5 ±10 %, depth 30 ±30 % (it wanders ±20 %), before < 3 c', Math.abs(r / 5.5 - 1) < 0.1 && Math.abs(depth / 30 - 1) < 0.3 && early < 3]
  })
  probe('voice', 'jitter: period-to-period variation (vjitter 1 vs 0)', async () => {
    const pj = (a: Stereo) => { const tr = centsTrack(a, 220, 0.3, 1.8); let s = 0; for (let i = 1; i < tr.length; i++) s += Math.abs(2 ** ((tr[i][1] - tr[i - 1][1]) / 1200) - 1); return (100 * s) / (tr.length - 1) }
    const a = await render(VOICE('.vjitter(1)', 'a3'), 2), b = await render(VOICE('.vjitter(0)', 'a3'), 2)
    const x = pj(a), y = pj(b)
    return [`local jitter ${f1(x, 2)} % vs ${f1(y, 3)} %`, 'vjitter 1: 0.4-2 % (speech-like); 0: < 0.1 %', x > 0.4 && x < 2 && y < 0.1]
  })
  probe('voice', 'scoop: vscoop 2 st over 0.2 s starts low and lands on the note', async () => {
    const a = await render(VOICE('.vscoop(2).vscooptime(0.2)', 'a3'), 1)
    // (the first two periods are skipped: the low-pass that the pitch tracker uses is still settling)
    const tr = centsTrack(a, 220, 0.0, 0.9).slice(2)
    const start = tr.slice(0, 3).reduce((s, x) => s + x[1], 0) / 3, end = tr.filter((x) => x[0] > 0.4).reduce((s, x, _, l) => s + x[1] / l.length, 0)
    return [`first periods ${f1(start)} c, after 0.4 s ${f1(end)} c`, 'start < -120 c, end within ±5 c', start < -120 && Math.abs(end) < 5]
  })
  probe('voice', 'fall: vfall 3 st over 0.15 s drops the pitch at the note end', async () => {
    const a = await render(`setcpm(120 / 4)\n$: note("a3 ~").s("voice").gain(0.6).release(0.01).formantmix(0).vvib(0).vjitter(0).vshimmer(0).vscoop(0).vbreath(0).vfall(3)`, 1)
    // the note's gate closes at 1.0 s: the fall runs over 0.85-1.0 s, reaching -300 c at the end
    const tr = centsTrack(a, 220, 0.0, 1.0)
    const mid = tr.filter((x) => x[0] > 0.3 && x[0] < 0.7).reduce((s, x, _, l) => s + x[1] / l.length, 0), last = tr.filter((x) => x[0] > 0.95).reduce((s, x, _, l) => s + x[1] / l.length, 0)
    return [`mid ${f1(mid)} c, last 50 ms ${f1(last)} c`, 'mid ±5 c, last 50 ms < -100 c', Math.abs(mid) < 5 && last < -100]
  })
  const N = 16384
  for (const [syl, want] of [['ah', [730, 1090]], ['ee', [270, 2290]], ['oo', [300, 870]]] as [string, number[]][]) {
    probe('voice', `formant peaks on the voice source, syllable("${syl}"): F1 ${want[0]}, F2 ${want[1]}`, async () => {
      // breath 1 fills the spectrum between harmonics (aspiration through the formants), at a low pitch
      const a = await render(`setcpm(15 / 4)\n$: note("a1").s("voice").gain(0.6).sustain(1).release(0.01).syllable("${syl}").vbreath(1).vtilt(0)`, 8)
      const ps = powerSpectrum(mono(a), S(0.3), S(7.8), N)
      const p1 = peakIn(ps, N, want[0] * 0.8, want[0] * 1.2, 12), p2 = peakIn(ps, N, want[1] * 0.85, want[1] * 1.15, 12)
      const e1 = (p1 / want[0] - 1) * 100, e2 = (p2 / want[1] - 1) * 100
      return [`F1 ${f1(p1, 0)} (${f1(e1)} %), F2 ${f1(p2, 0)} (${f1(e2)} %)`, 'within 8 %', Math.abs(e1) < 8 && Math.abs(e2) < 8]
    })
  }
  probe('voice', 'syllable("yeah"): F2 starts near ee (2290) and ends near ah (1090)', async () => {
    const a = await render(`setcpm(30 / 4)\n$: note("a1").s("voice").gain(0.6).sustain(1).release(0.01).syllable("yeah").vbreath(1).vtilt(0)`, 2)
    const m = mono(a)
    const pa = powerSpectrum(m, S(0.0), S(0.04), 2048), pb = powerSpectrum(m, S(0.6), S(1.8), 8192)
    const f2a = peakIn(pa, 2048, 1700, 2700, 1), f2b = peakIn(pb, 8192, 900, 1400, 6)
    return [`onset F2 ${f1(f2a, 0)} Hz, later ${f1(f2b, 0)} Hz`, 'onset > 1800, later 1000-1200', f2a > 1800 && f2b > 1000 && f2b < 1200]
  })
  probe('voice', 'consonant "t": a burst above 3 kHz first, voicing after its 30 ms onset time', async () => {
    const a = await render(`setcpm(60 / 4)\n$: note("a2").s("voice").gain(0.6).sustain(1).release(0.01).vcons("t")`, 1)
    const b = await render(`setcpm(60 / 4)\n$: note("a2").s("voice").gain(0.6).sustain(1).release(0.01)`, 1)
    const hi = (x: Stereo, t0: number, t1: number) => { const ps = powerSpectrum(mono(x), S(t0), S(t1), 512); let e = 0; for (let k = 1; k < ps.length; k++) if ((k * SR) / 512 > 3000) e += ps[k]; return 10 * Math.log10(e + 1e-20) }
    const burst = hi(a, 0.0, 0.012) - hi(b, 0.0, 0.012)
    const lowEarly = lvl(a, 0.005, 0.025), steady = lvl(a, 0.3, 0.6)
    return [`burst +${f1(burst)} dB above 3 kHz (re no consonant), 5-25 ms ${f1(lowEarly - steady)} dB re steady`, 'burst > +10 dB, the voicing not yet on (< -6 dB)', burst > 10 && lowEarly - steady < -6]
  })

  // ------------------------------------------------------------------ comb
  const NOISE = (fx: string, cpm = 30) => `setcpm(${cpm} / 4)\n$: s("white").gain(0.3).sustain(1).release(0.01)${fx}`
  const combContrast = (a: Stereo, f: number, half = false) => {
    const NN = 32768, ps = powerSpectrum(mono(a), S(0.3), S(3.8), NN)
    const at = (hz: number) => { const k = Math.round((hz * NN) / SR); let s = 0; for (let j = -2; j <= 2; j++) s += ps[k + j]; return s }
    let pk = 0, tr = 0
    for (let k = 2; k <= 12; k++) { const c = half ? (k - 0.5) * f : k * f; pk += at(c); tr += at(c + f / 2) }
    return 10 * Math.log10(pk / tr)
  }
  probe('comb', 'comb tuned to A2 (combfb 0.9): white noise gets peaks at 110 Hz x k', async () => {
    const a = await renderOnce(NOISE('.comb(1).combnote("a2").combfb(0.9)'), 4)
    const c = combContrast(a, 110)
    return [`peaks ${f1(c)} dB over the midpoints`, '> 15 dB', c > 15]
  })
  probe('comb', 'negative feedback (-0.9): peaks move to odd multiples of 55 Hz', async () => {
    const a = await render(NOISE('.comb(1).combnote("a2").combfb(-0.9)'), 4)
    const odd = combContrast(a, 110, true), even = combContrast(a, 110)
    return [`odd-half peaks ${f1(odd)} dB, k x 110 ${f1(even)} dB`, 'odd > 15, k x 110 < -15', odd > 15 && even < -15]
  })
  probe('comb', 'per voice the comb follows the note (no combnote): white noise at E2 gets peaks at 82.4 Hz x k', async () => {
    const a = await render(`setcpm(30 / 4)\n$: note("e2").s("white").gain(0.3).sustain(1).release(0.01).comb(1).combfb(0.9)`, 4)
    const c = combContrast(a, 82.41)
    return [`peaks at 82.4 Hz x k: ${f1(c)} dB`, '> 15 dB', c > 15]
  })
  probe('comb', 'detuned pair (combdetune 100 c): each peak splits in two', async () => {
    const a = await render(NOISE('.comb(1).combnote("a3").combfb(0.95).combdetune(100)'), 4)
    const NN = 65536, ps = powerSpectrum(mono(a), S(0.3), S(3.8), NN)
    // around the 10th harmonic of 220 Hz: peaks at 2200 x 2^(+-1/24) = 2137 / 2265, a dip at 2200
    const at = (hz: number) => { const k = Math.round((hz * NN) / SR); let s = 0; for (let j = -3; j <= 3; j++) s += ps[k + j]; return s }
    const d = 10 * Math.log10(Math.sqrt(at(2200 * 2 ** (-1 / 24)) * at(2200 * 2 ** (1 / 24))) / at(2200))
    return [`side peaks ${f1(d)} dB over the centre`, '> 6 dB', d > 6]
  })
  probe('comb', 'level: noise through comb(1) fb 0.9 vs dry', async () => {
    const a = await renderOnce(NOISE(''), 4), b = await renderOnce(NOISE('.comb(1).combnote("a2").combfb(0.9)'), 4)
    const d = lvl(b, 0.5, 3.5) - lvl(a, 0.5, 3.5)
    return [`${f1(d, 2)} dB`, 'abs < 1.5 dB', Math.abs(d) < 1.5]
  })
  probe('comb', 'on a bus: mix(2, {comb: 1, combnote: "a2"})', async () => {
    const a = await render(NOISE('.orbit(2)') + '\nmix(2, {comb: 1, combnote: "a2", combfb: 0.9})', 4)
    const c = combContrast(a, 110)
    return [`peaks ${f1(c)} dB`, '> 15 dB', c > 15]
  })

  // ------------------------------------------------------------------ flanger
  // a 300 Hz sine through a flanger with fb 0 and mix 1: out = (x(t) + x(t - d(t))) / 2, so its level follows
  // |cos(pi f d(t))|: the level track repeats at the LFO period
  const FL = (fx: string, cpm = 120) => `setcpm(${cpm} / 4)\n$: s("sine").freq(300).gain(0.5).sustain(1).release(0.01).flanger(1).flangerfb(0).flangerdelay(1)${fx}`
  probe('flanger', 'flangersync(4) at 120 BPM: the sweep repeats at 2 Hz', async () => {
    const a = await render(FL('.flangersync(4)').replace('.sustain(1)', '.sustain(1).slow(4)'), 8)
    const per = acPeriod(trackOf(a, 0.1, 7.9, 0.005), 0.005)
    return [`${f1(1 / per, 3)} Hz`, '2.000 ±2 %', Math.abs(1 / per / 2 - 1) < 0.02]
  })
  probe('flanger', 'flangerrate(0.5): the sweep repeats at 0.5 Hz', async () => {
    const a = await render(FL('.flangerrate(0.5)').replace('.sustain(1)', '.sustain(1).slow(4)'), 8)
    const per = acPeriod(trackOf(a, 0.1, 7.9, 0.005), 0.005)
    return [`${f1(1 / per, 3)} Hz`, '0.500 ±3 %', Math.abs(1 / per / 0.5 - 1) < 0.03]
  })
  probe('flanger', 'feedback 0.8 sharpens the comb (static delay 2 ms, white noise): peak over mean', async () => {
    const pk = (a: Stereo) => { const NN = 16384, ps = powerSpectrum(mono(a), S(0.3), S(3.8), NN); let mx = 0, s = 0, n = 0; for (let k = Math.round((200 * NN) / SR); k < Math.round((8000 * NN) / SR); k++) { mx = Math.max(mx, ps[k]); s += ps[k]; n++ } return 10 * Math.log10(mx / (s / n)) }
    const a = await render(NOISE('.flanger(1).flangerdepth(0).flangerdelay(2).flangerfb(0)'), 4), b = await render(NOISE('.flanger(1).flangerdepth(0).flangerdelay(2).flangerfb(0.8)'), 4)
    return [`fb 0: ${f1(pk(a))} dB, fb 0.8: ${f1(pk(b))} dB`, 'fb 0.8 higher by > 3 dB', pk(b) - pk(a) > 3]
  })

  // ------------------------------------------------------------------ multi-stage phaser
  // a static phaser (rate 0, sweep 0, depth 1) on white noise: N first-order stages give N / 2 notches
  const smoothDb = (a: Stereo, NN: number) => {
    const ps = powerSpectrum(mono(a), S(0.3), S(3.8), NN), sm: number[] = []
    for (let k = 0; k < ps.length; k++) { let s = 0, c = 0; for (let j = -2; j <= 2; j++) if (ps[k + j] !== undefined) { s += ps[k + j]; c++ } sm.push(10 * Math.log10(s / c + 1e-30)) }
    return sm
  }
  /** runs of bins more than 15 dB under the dry noise (the same noise without the phaser), 20 Hz - 20 kHz */
  const notches = (a: Stereo, dry: Stereo) => {
    const NN = 16384, wet = smoothDb(a, NN), ref = smoothDb(dry, NN)
    const lo = Math.round((20 * NN) / SR), hi = Math.round((20000 * NN) / SR)
    let n = 0, inside = false
    for (let k = lo; k < hi; k++) { const low = wet[k] < ref[k] - 15; if (low && !inside) n++; inside = low }
    return n
  }
  for (const st of [4, 8, 12]) {
    probe('phaser', `phaserstages(${st}), static: ${st / 2} notches`, async () => {
      const a = await render(NOISE(`.phaser(0).phaserstages(${st}).phaserdepth(1).phasercenter(800).phasersweep(0)`), 4)
      const n = notches(a, await renderOnce(NOISE(''), 4))
      return [`${n} notches`, `${st / 2}`, n === st / 2]
    })
  }
  probe('phaser', 'phaserfb(0.8) adds resonant peaks between the notches (8 stages)', async () => {
    const mx = (a: Stereo) => { const NN = 8192, ps = powerSpectrum(mono(a), S(0.3), S(3.8), NN); let m = 0, s = 0; for (let k = 10; k < ps.length * 0.8; k++) { m = Math.max(m, ps[k]); s += ps[k] } return 10 * Math.log10(m / (s / (ps.length * 0.8 - 10))) }
    const a = await render(NOISE('.phaser(0).phaserstages(8).phaserdepth(1).phasercenter(800).phasersweep(0)'), 4)
    const b = await render(NOISE('.phaser(0).phaserstages(8).phaserdepth(1).phasercenter(800).phasersweep(0).phaserfb(0.8)'), 4)
    return [`peak over mean: ${f1(mx(a))} -> ${f1(mx(b))} dB`, 'up by > 3 dB', mx(b) - mx(a) > 3]
  })
  probe('phaser', 'sweep at phaser(2) Hz (8 stages): the notch moves at 2 Hz', async () => {
    const a = await render(`setcpm(30 / 4)\n$: s("sine").freq(700).gain(0.5).sustain(1).release(0.01).phaser(2).phaserstages(8).phaserdepth(1).phasercenter(800).phasersweep(1400)`, 4)
    const per = acPeriod(trackOf(a, 0.1, 3.9, 0.005), 0.005)
    return [`${f1(1 / per, 3)} Hz`, '2.000 ±2 %', Math.abs(1 / per / 2 - 1) < 0.02]
  })

  // ------------------------------------------------------------------ mid / side
  // left: A1 (55 Hz) + A5 (880 Hz); right: the same an octave apart in level, so the side has both bands
  const STEREO = (fx: string, bus = '') => `setcpm(30 / 4)
  $: note("a1").s("sine").gain(0.5).sustain(1).release(0.01).pan(0)${fx}.orbit(2)
  $: note("a5").s("sine").gain(0.2).sustain(1).release(0.01).pan(0)${fx}.orbit(2)
  $: note("a1").s("sine").gain(0.2).sustain(1).release(0.01).pan(1)${fx}.orbit(2)
  $: note("a5").s("sine").gain(0.5).sustain(1).release(0.01).pan(1)${fx}.orbit(2)
  ${bus}`
  const msLv = (a: Stereo) => { const [m, s] = ms(a); return { m55: tone(m, 55, 0.5, 3.5), s55: tone(s, 55, 0.5, 3.5), m880: tone(m, 880, 0.5, 3.5), s880: tone(s, 880, 0.5, 3.5) } }
  for (const [where, fx, bus] of [['part', '.monobelow(150)', ''], ['bus', '', 'mix(2, {monobelow: 150})'], ['master', '', 'master({monobelow: 150})']]) {
    probe('ms', `monobelow(150) on a ${where}: side at 55 Hz removed, 880 Hz side and the mid unchanged`, async () => {
      const a = msLv(await renderOnce(STEREO(''), 4)), b = msLv(await render(STEREO(fx, bus), 4))
      const ds = b.s55 - a.s55, dh = b.s880 - a.s880, dm = Math.max(Math.abs(b.m55 - a.m55), Math.abs(b.m880 - a.m880))
      return [`side 55 Hz ${f1(ds)} dB, side 880 Hz ${f1(dh, 2)} dB, mid max ${f1(dm, 2)} dB`, 'side 55 < -30, side 880 abs < 0.3, mid abs < 0.3', ds < -30 && Math.abs(dh) < 0.3 && dm < 0.3]
    })
  }
  probe('ms', 'widthabove(300) width(2) on a bus: side above 300 Hz +6 dB, side at 55 Hz and the mid unchanged', async () => {
    const a = msLv(await renderOnce(STEREO(''), 4)), b = msLv(await render(STEREO('', 'mix(2, {widthabove: 300, width: 2})'), 4))
    const ds = b.s55 - a.s55, dh = b.s880 - a.s880, dm = Math.max(Math.abs(b.m55 - a.m55), Math.abs(b.m880 - a.m880))
    return [`side 880 Hz ${f1(dh, 2)} dB, side 55 Hz ${f1(ds, 2)} dB, mid max ${f1(dm, 2)} dB`, 'side 880 +6 ±0.3, others abs < 0.3', Math.abs(dh - 6.02) < 0.3 && Math.abs(ds) < 0.3 && dm < 0.3]
  })
  probe('ms', 'a centred (mono) signal through monobelow + widthabove stays mono and unchanged in level', async () => {
    const c = (fx: string) => `setcpm(30 / 4)\n$: note("a1 a3 a5 a2").s("sawtooth").gain(0.5)${fx}`
    const a = await render(c(''), 4), b = await render(c('.monobelow(150).widthabove(300).width(1.8)'), 4)
    const [, s] = ms(b)
    const side = db(rms(s, S(0.1), S(3.9))) - db(rms(mono(b), S(0.1), S(3.9))), d = lvl(b, 0.1, 3.9) - lvl(a, 0.1, 3.9)
    return [`side ${f1(side)} dB re mid, level ${f1(d, 2)} dB`, 'side < -100 dB, level abs < 0.1', side < -100 && Math.abs(d) < 0.1]
  })

  // ------------------------------------------------------------------ transient shaper
  const KICK = (fx: string, bus = '') => `setcpm(60 / 4)\n$: s("bd").bank("RolandTR909").gain(0.7)${fx}.orbit(2)\n${bus}`
  const kickParts = (a: Stereo) => ({ on: lvl(a, 0.0, 0.008), tail: lvl(a, 0.15, 0.3) })
  probe('transient', 'tattack(6) on a 909 kick: the first 8 ms up, the tail unchanged', async () => {
    const a = kickParts(await renderOnce(KICK(''), 1)), b = kickParts(await render(KICK('.tattack(6)'), 1))
    return [`onset ${f1(b.on - a.on, 2)} dB, tail ${f1(b.tail - a.tail, 2)} dB`, 'onset +3 to +6.5, tail abs < 1', b.on - a.on > 3 && b.on - a.on < 6.5 && Math.abs(b.tail - a.tail) < 1]
  })
  probe('transient', 'tattack(-6) softens the onset', async () => {
    const a = kickParts(await renderOnce(KICK(''), 1)), b = kickParts(await render(KICK('.tattack(-6)'), 1))
    return [`onset ${f1(b.on - a.on, 2)} dB, tail ${f1(b.tail - a.tail, 2)} dB`, 'onset -3 to -6.5, tail abs < 1', b.on - a.on < -3 && b.on - a.on > -6.5 && Math.abs(b.tail - a.tail) < 1]
  })
  probe('transient', 'tsustain(6) on a bus: the tail up, the onset nearly unchanged', async () => {
    const a = kickParts(await renderOnce(KICK(''), 1)), b = kickParts(await render(KICK('', 'mix(2, {tsustain: 6})'), 1))
    return [`onset ${f1(b.on - a.on, 2)} dB, tail ${f1(b.tail - a.tail, 2)} dB`, 'tail > +3, onset abs < 1.5', b.tail - a.tail > 3 && Math.abs(b.on - a.on) < 1.5]
  })

  // ------------------------------------------------------------------ wavetable
  const WT = (x: string, note = 'a2', cpm = 30) => `setcpm(${cpm} / 4)\n$: note("${note}").s("wt").gain(0.6).sustain(1).release(0.01)${x}`
  probe('wt', 'wtsrc("fm"): position 0 is a sine, position 1 is bright (index 6)', async () => {
    const a = await render(WT('.wtsrc("fm").wtpos(0)'), 2), b = await render(WT('.wtsrc("fm").wtpos(1)'), 2)
    const h = harmonics(a, 110, [1, 2, 3, 4, 5], 0.3, 1.8), x = Math.max(...h.slice(1)) - h[0], y = bright(b, 110, 0.3, 1.8)
    return [`H2-H5 re H1 at 0: ${f1(x)} dB; above 3.5 f0 at 1: ${f1(y)} dB`, 'pos 0 < -60, pos 1 > -5', x < -60 && y > -5]
  })
  probe('wt', 'frames from code: wtframes([[1], [1, 0, 0.333]]) at position 1: H3 / H1 = 0.333', async () => {
    const a = await render(WT('.wtframes([[1], [1, 0, 0.333]]).wtpos(1)'), 2)
    const [h1, h3] = harmonics(a, 110, [1, 3], 0.3, 1.8)
    return [`H3 - H1 ${f1(h3 - h1, 2)} dB`, `${f1(20 * Math.log10(0.333), 2)} ±0.2`, Math.abs(h3 - h1 - 20 * Math.log10(0.333)) < 0.2]
  })
  probe('wt', 'level holds across positions (saw2sq at 0, 0.33, 1): rms spread', async () => {
    const ls: number[] = []
    for (const pos of [0, 0.33, 1]) ls.push(lvl(await render(WT(`.wtsrc("saw2sq").wtpos(${pos})`), 1.5), 0.3, 1.3))
    const spread = Math.max(...ls) - Math.min(...ls)
    return [`${ls.map((l) => f1(l)).join(' / ')} dB (spread ${f1(spread, 2)})`, 'spread < 1 dB', spread < 1]
  })
  probe('wt', 'band-limited: a square frame at C7 (2093 Hz): inharmonic energy below 20 kHz', async () => {
    const a = await render(WT('.wtsrc("basic").wtpos(1)', 'c7'), 1.5)
    const r = inharm(a, 2093.0)
    // (the browser's own square beside it is a reference held to nothing: rendered only when the table is asked for)
    const ref = process.env.VOS_MUSIC_ROWS ? ` (Chrome's band-limited square: ${f1(inharm(await render(`setcpm(30 / 4)\n$: note("c7").s("square").gain(0.6).sustain(1).release(0.01)`, 1.5), 2093.0))} dB)` : ''
    return [`${f1(r)} dB re harmonic${ref}`, '< -60 dB', r < -60]
  })
  probe('wt', 'wtpos by the per-note LFO (lfosync 4, lfowt 1 at 120 BPM): brightness swings at 2 Hz', async () => {
    const a = await render(WT('.wtsrc("fm").wtpos(0).lfosync(4).lfowt(1)', 'a2', 120).replace('.sustain(1)', '.sustain(1).slow(2)'), 3.5)
    const tr: [number, number][] = []
    for (let t = 0.02; t + 0.043 < 3.4; t += 0.01) tr.push([t, bright(a, 110, t, t + 0.0427, 3.5, 2048)])
    const r = oscRate(tr), vs = tr.map((x) => x[1])
    return [`${f1(r, 3)} Hz, swing ${f1(Math.max(...vs) - Math.min(...vs))} dB`, '2.000 ±5 %, swing > 20 dB', Math.abs(r / 2 - 1) < 0.05 && Math.max(...vs) - Math.min(...vs) > 20]
  })
  probe('wt', 'wtpos by an envelope (wtenv 1, wtdecay 0.5, wtsustain 0): bright at the onset, dark later', async () => {
    const a = await render(WT('.wtsrc("fm").wtpos(0).wtenv(1).wtdecay(0.5).wtsustain(0)'), 2)
    const x = bright(a, 110, 0.0, 0.085), y = bright(a, 110, 1.2, 1.285)
    return [`onset ${f1(x)} dB, 1.2 s ${f1(y)} dB`, 'onset - later > 30 dB', x - y > 30]
  })

  // ------------------------------------------------------------------ waveshapers
  const WS = (x: string, note = 'a2') => `setcpm(30 / 4)\n$: note("${note}").s("sine").gain(0.8).sustain(1).release(0.01)${x}`
  probe('ws', 'diode (asymmetric) makes even harmonics, tanh does not (wsdrive 12)', async () => {
    const a = await render(WS('.wshape("diode").wsdrive(12)'), 1.5), b = await render(WS('.wshape("tanh").wsdrive(12)'), 1.5)
    const [d1, d2] = harmonics(a, 110, [1, 2], 0.3, 1.3), [t1, t2] = harmonics(b, 110, [1, 2], 0.3, 1.3)
    return [`H2 re H1: diode ${f1(d2 - d1)} dB, tanh ${f1(t2 - t1)} dB`, 'diode > -30, tanh < -60', d2 - d1 > -30 && t2 - t1 < -60]
  })
  probe('ws', 'fold: a sine driven 12 dB over the fold point folds (H3 and H5 strong), hard clip stays lower at H5', async () => {
    const a = await render(WS('.wshape("fold").wsdrive(18)'), 1.5), b = await render(WS('.wshape("hard").wsdrive(18)'), 1.5)
    const fa = harmonics(a, 110, [1, 3, 5, 7, 9], 0.3, 1.3), fb = harmonics(b, 110, [1, 3, 5, 7, 9], 0.3, 1.3)
    const hiF = Math.max(fa[3], fa[4]) - fa[0], hiH = Math.max(fb[3], fb[4]) - fb[0]
    return [`H7/H9 re H1: fold ${f1(hiF)} dB, hard ${f1(hiH)} dB`, 'fold > hard', hiF > hiH]
  })
  probe('ws', 'wsmix(0.5) with a clean drive: the parallel dry path is time-aligned (sum = dry within 0.5 dB, no comb)', async () => {
    const c = (x: string) => `setcpm(30 / 4)\n$: s("white").gain(0.02).sustain(1).release(0.01)${x}`
    const a = await render(c(''), 2), b = await render(c('.wshape("tanh").wsdrive(0).wsmix(0.5).wsout(0)'), 2)
    // drive 0 dB at -40 dBFS: the curve is linear, wet = input / sqrt(1) = input: the sum must be the input
    const NN = 4096, pa = powerSpectrum(mono(a), S(0.2), S(1.8), NN), pb = powerSpectrum(mono(b), S(0.2), S(1.8), NN)
    let worst = 0
    for (let k = Math.round((100 * NN) / SR); k < Math.round((16000 * NN) / SR); k += 8) { let x = 0, y = 0; for (let j = 0; j < 8; j++) { x += pa[k + j]; y += pb[k + j] } worst = Math.max(worst, Math.abs(10 * Math.log10(y / x))) }
    return [`worst band ${f1(worst, 2)} dB`, '< 0.5 dB', worst < 0.5]
  })
  probe('ws', 'latency compensated: a wshape voice stays on time', async () => {
    const c = (x: string) => `setcpm(120 / 4)\n$: s("~ bd").bank("RolandTR909")${x}`
    const on = (a: Stereo) => { const m = mono(a); let pk = 0; for (const x of m) pk = Math.max(pk, Math.abs(x)); for (let i = 0; i < m.length; i++) if (Math.abs(m[i]) > pk * 0.05) return i / SR; return NaN }
    // (a clean drive, so the waveform and the onset detector see the same shape)
    const a = await render(c(''), 2), b = await render(c('.wshape("tanh").wsdrive(0)'), 2), d = await render(c('.orbit(2)') + '\nmix(2, {wshape: "tanh", wsdrive: 0})', 2)
    const e1 = (on(b) - on(a)) * 1000, e2 = (on(d) - on(a)) * 1000
    return [`voice ${f1(e1, 2)} ms, bus ${f1(e2, 2)} ms`, 'abs < 0.2 ms', Math.abs(e1) < 0.2 && Math.abs(e2) < 0.2]
  })

  // ------------------------------------------------------------------ auto sub
  probe('autosub', 'autosub(0.5).autosuboct(-1) under a G2 saw: a G1 sine, mono, on its own orbit, gated', async () => {
    const c = (x: string) => `setcpm(120 / 4)\n$: note("g2 ~ g2 ~").s("sawtooth").gain(0.4).hpf(150)${x}.orbit(2)`
    const a = await render(c(''), 2), b = await render(c('.autosub(0.5).autosuboct(-1).autosuborbit(3)'), 2)
    const m = mono(b), [, s] = ms(b)
    // the notes sound 0-0.5 s and 1-1.5 s; 0.6-0.9 s is a rest
    const subOn = tone(m, 49, 0.05, 0.2) - tone(mono(a), 49, 0.05, 0.2), gap = tone(m, 49, 0.6, 0.9), on = tone(m, 49, 0.05, 0.2)
    const side = db(rms(s, S(0.05), S(0.2)) + 1e-12)
    return [`49 Hz +${f1(subOn)} dB with autosub, rest ${f1(gap - on)} dB re note, side ${f1(side)} dBFS`, '> +20, rest < -40, side < -100', subOn > 20 && gap - on < -40 && side < -100]
  })
  probe('autosub', 'a chord [G2, D3] gets one sub at the root only', async () => {
    const b = await render(`setcpm(120 / 4)\n$: note("[g2,d3]").s("sawtooth").gain(0.3).hpf(200).autosub(0.5).autosuboct(-1)`, 1)
    const m = mono(b), root = tone(m, 49, 0.2, 0.8), fifth = tone(m, 73.4, 0.2, 0.8)
    return [`G1 ${f1(root)} dB, D2 ${f1(fifth)} dB`, 'D2 at least 40 dB under G1', root - fifth > 40]
  })
  probe('autosub', 'touching notes continue one sub voice (no dip at the note change)', async () => {
    const b = await render(`setcpm(120 / 4)\n$: note("g1 a1 bb1 c2").s("sawtooth").gain(0.0001).autosub(0.5)`, 2)
    // the peak of every half cycle (between zero crossings): a retrigger (4 ms attack) would pull one down by > 6 dB
    const m = mono(b), pk: number[] = []
    let cur = 0
    for (let i = S(0.05); i < S(1.95); i++) { if ((m[i - 1] <= 0) !== (m[i] <= 0)) { if (cur > 0) pk.push(cur); cur = 0 } cur = Math.max(cur, Math.abs(m[i])) }
    const dip = db(Math.max(...pk.slice(1))) - db(Math.min(...pk.slice(1)))
    return [`half-cycle peaks within ${f1(dip, 2)} dB across the four notes`, '< 1 dB', dip < 1]
  })
  probe('autosub', 'the sub on its own orbit ducks to the kick (30 dB) while the part does not', async () => {
    const b = await render(`setcpm(120 / 4)\n$: note("g2").s("sawtooth").gain(0.3).hpf(200).sustain(1).autosub(0.5).autosuboct(-1).autosuborbit(3).orbit(2)\n$: s("~ bd").bank("RolandTR909").gain(0).orbit(5).duck(3).duckdb(30).duckattack(0.1)`, 2)
    const m = mono(b), before = tone(m, 49, 0.3, 0.45), after = tone(m, 49, 1.0 + 0.012, 1.0 + 0.042), part = tone(m, 196, 1.012, 1.042) - tone(m, 196, 0.3, 0.33)
    return [`sub ${f1(after - before)} dB at the kick, part ${f1(part, 2)} dB`, 'sub < -15, part abs < 1', after - before < -15 && Math.abs(part) < 1]
  })

  // ------------------------------------------------------------------ time-stretch
  probe('stretch', 'stretch(2) on a 1-bar bounce of an A3 saw: twice as long, pitch unchanged', async () => {
    const code = (x: string) => `setcpm(120 / 4)\nbounce("loop", note("a3").s("sawtooth").gain(0.5).sustain(1).release(0.005).lpf(3000), { bars: 1, root: "a3" })\n$: s("loop")${x}.slow(4)`
    const a = await render(code(''), 5), b = await render(code('.stretch(2)'), 5)
    const len = (x: Stereo) => { const tr = trackOf(x, 0, 5, 0.01); const pk = Math.max(...tr); let last = 0; tr.forEach((v, i) => { if (v > pk - 20) last = i }); return (last + 1) * 0.01 }
    const zc = (x: Stereo, t0: number, t1: number) => { const xs = crossings(lowpass(lowpass(mono(x), 300), 300), S(t0), S(t1)); return ((xs.length - 1) * SR) / (xs[xs.length - 1] - xs[0]) }
    const fa = zc(a, 0.2, 1.8), fb = zc(b, 0.5, 3.5)
    return [`length ${f1(len(a), 2)} -> ${f1(len(b), 2)} s, pitch ${f1(fa, 2)} -> ${f1(fb, 2)} Hz`, 'length x2 ±3 %, pitch ±0.5 %', Math.abs(len(b) / len(a) / 2 - 1) < 0.03 && Math.abs(fb / fa - 1) < 0.005]
  })
})
