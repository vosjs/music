// The dubstep tools, measured one probe at a time: OTT, the formant morph, the clipper, multi-target and
// low-band ducking, the per-note LFO, FM index and feedback moves (the FM worklet) and resampling (bounce,
// slice). Each probe renders a tiny piece through the notation and the voice engine and holds what it
// measures to its target (test/helpers/rows.ts).
//
// The synth voices play the base law, so a probe measures its control on a clean source.
//
// Needs a browser and the sounds directory ($VOS_MUSIC_SOUNDS); without the sounds the file is skipped.
import { afterAll, describe, test } from 'vitest'
import { type Stereo, integratedLufs, truePeakDb } from '../src/master/loudness.ts'
import { finishMaster } from '../src/master/master.ts'
import { db, mono, powerSpectrum, rms } from '../src/node/measure.ts'
import { BASE_VOICING, closeBrowser, renderCode, renderCodeOnce, SOUNDS } from './helpers/render.ts'
import { printRows, row } from './helpers/rows.ts'

const render = (code: string, seconds: number) => renderCode(code, seconds, { voicing: BASE_VOICING })
/** a dry or reference render that several probes are read against: made once (helpers/render.ts) */
const renderOnce = (code: string, seconds: number) => renderCodeOnce(code, seconds, { voicing: BASE_VOICING })
const SR = 48000

const S = (t: number) => Math.round(t * SR)
const lvl = (a: Stereo, t0: number, t1: number) => { const m = mono(a); return db(rms(m, S(t0), S(t1)) * Math.SQRT2) }
const f1 = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : String(x))
/** short-term level track (dB), window w s */
const track = (a: Stereo, t0: number, t1: number, w = 0.01) => { const out: number[] = []; for (let t = t0; t + w <= t1; t += w) out.push(lvl(a, t, t + w)); return out }
/** rate (Hz) of a periodic level track: upward crossings of its mid level (with hysteresis) */
function trackRate(tr: number[], w: number): number {
  const lo = Math.min(...tr), hi = Math.max(...tr), mid = (lo + hi) / 2, hy = (hi - lo) * 0.15, xs: number[] = []
  let armed = false
  for (let i = 1; i < tr.length; i++) { if (tr[i] < mid - hy) armed = true; if (armed && tr[i - 1] < mid && tr[i] >= mid) { xs.push(i); armed = false } }
  return xs.length < 2 ? NaN : (xs.length - 1) / ((xs[xs.length - 1] - xs[0]) * w)
}
/** level (dB) of one frequency via Goertzel over a window */
function tone(x: Float32Array, f: number, t0: number, t1: number): number {
  const a = S(t0), b = S(t1), w = (2 * Math.PI * f) / SR, c = 2 * Math.cos(w)
  let s1 = 0, s2 = 0
  for (let i = a; i < b; i++) { const s0 = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * (i - a)) / (b - a))) + c * s1 - s2; s2 = s1; s1 = s0 }
  return db((Math.sqrt(s1 * s1 + s2 * s2 - c * s1 * s2) / (b - a)) * 4)
}
/** frequency from upward zero crossings */
function zcFreq(a: Stereo, t0: number, t1: number): number {
  const m = mono(a), xs: number[] = []
  for (let i = S(t0) + 1; i < S(t1); i++) if (m[i - 1] <= 0 && m[i] > 0) xs.push(i - 1 + -m[i - 1] / (m[i] - m[i - 1]))
  return xs.length < 2 ? NaN : ((xs.length - 1) * SR) / (xs[xs.length - 1] - xs[0])
}
/** smoothed spectrum peak (Hz) within [lo, hi] */
function peakIn(ps: Float64Array, N: number, lo: number, hi: number): number {
  const sm = (k: number) => { let s = 0; for (let j = -3; j <= 3; j++) s += ps[k + j] ?? 0; return s }
  let best = -1, bk = 0
  for (let k = Math.floor((lo * N) / SR); k <= Math.ceil((hi * N) / SR); k++) { const v = sm(k); if (v > best) { best = v; bk = k } }
  return (bk * SR) / N
}

/** one probe is one test: it answers [measured, target, ok] */
function probe(feature: string, name: string, fn: () => Promise<[string, string, boolean]>) {
  test(`${feature}: ${name}`, async () => {
    const [m, t, ok] = await fn()
    row(feature, name, m, t, ok)
  })
}

describe.skipIf(!SOUNDS)('dubstep tools', () => {
  afterAll(async () => {
    await closeBrowser()
    printRows('dubstep tools')
  })

  // ------------------------------------------------------------------ OTT
  // a saw at C2 gated by a quarter-note sine LFO (20 dB of swing), 140 BPM
  const GATED = (fx: string, bus = '') => `setcpm(140 / 4)\n$: note("c2").s("sawtooth").gain(0.6).sustain(1).release(0.01).lfosync(4).lfogain(0.9)${fx}.orbit(2)\n${bus}`
  probe('ott', 'level swing of an LFO-gated saw: dry vs bus ott(1)', async () => {
    const a = await renderOnce(GATED(''), 2), b = await render(GATED('', 'mix(2, {ott: 1})'), 2)
    const sw = (x: Stereo) => { const t = track(x, 0.5, 1.7, 0.02); return Math.max(...t) - Math.min(...t) }
    const d = sw(a), w = sw(b)
    return [`swing ${f1(d)} -> ${f1(w)} dB`, 'reduced by >= 3 dB (preset times: 22 / 282 ms on the mid band)', d - w >= 3]
  })
  probe('ott', 'level swing with otttime(0.2) (faster attack and release)', async () => {
    const a = await renderOnce(GATED(''), 2), b = await render(GATED('', 'mix(2, {ott: 1, otttime: 0.2})'), 2)
    const sw = (x: Stereo) => { const t = track(x, 0.5, 1.7, 0.02); return Math.max(...t) - Math.min(...t) }
    const d = sw(a), w = sw(b)
    return [`swing ${f1(d)} -> ${f1(w)} dB`, 'reduced by >= 8 dB', d - w >= 8]
  })
  probe('ott', 'upward: a -50 dBFS saw comes up, a -6 dBFS saw comes down (ott 1)', async () => {
    const code = (g: number, fx: string) => `setcpm(140 / 4)\n$: note("c3").s("sawtooth").gain(${g}).sustain(1).release(0.01).orbit(2)\n${fx}`
    // a saw's peak-equivalent rms level is 0.245 x gain (Strudel-law voice)
    const q = 10 ** (-50 / 20) / 0.245, l = 10 ** (0 / 20) / 0.245
    const qa = await render(code(q, ''), 2), qb = await render(code(q, 'mix(2, {ott: 1})'), 2), la = await render(code(l, ''), 2), lb = await render(code(l, 'mix(2, {ott: 1})'), 2)
    const up = lvl(qb, 1, 1.8) - lvl(qa, 1, 1.8), dn = lvl(lb, 1, 1.8) - lvl(la, 1, 1.8)
    return [`quiet ${f1(up)} dB, loud ${f1(dn)} dB`, 'quiet > +10, loud < -6', up > 10 && dn < -6]
  })
  probe('ott', 'per voice ott(1) and ott(0.3) reduce the swing in step', async () => {
    const a = await renderOnce(GATED(''), 2), b = await render(GATED('.ott(1)'), 2), c = await render(GATED('.ott(0.3)'), 2)
    const sw = (x: Stereo) => { const t = track(x, 0.5, 1.7, 0.02); return Math.max(...t) - Math.min(...t) }
    return [`dry ${f1(sw(a))}, 0.3: ${f1(sw(c))}, 1: ${f1(sw(b))} dB`, 'dry > 0.3 > 1', sw(a) > sw(c) && sw(c) > sw(b)]
  })
  probe('ott', 'level match: steady saw at -12 dBFS rms, ott(1) vs dry', async () => {
    const code = (fx: string) => `setcpm(140 / 4)\n$: note("c3").s("sawtooth").gain(${(10 ** (-12 / 20) * Math.SQRT2 / 0.3 / Math.sqrt(2 / 3)).toFixed(4)}).sustain(1).release(0.01).orbit(2)\n${fx}`
    const a = await render(code(''), 2), b = await render(code('mix(2, {ott: 1})'), 2)
    const d = lvl(b, 0.8, 1.7) - lvl(a, 0.8, 1.7)
    return [`dry ${f1(lvl(a, 0.8, 1.7))} dB, ott ${f1(d, 2)} dB re dry`, 'abs diff < 1.5 dB', Math.abs(d) < 1.5]
  })
  probe('ott', 'ottlow(0) leaves the band below 88 Hz untouched', async () => {
    const code = (fx: string) => `setcpm(140 / 4)\n$: note("a0").s("sine").gain(0.3).sustain(1).release(0.01).orbit(2)\n$: note("a5").s("sine").gain(0.05).sustain(1).release(0.01).orbit(2)\n${fx}`
    const a = await render(code(''), 2), b = await render(code('mix(2, {ott: 1, ottlow: 0})'), 2)
    const m = mono(a), n = mono(b)
    const lo = tone(n, 27.5, 0.8, 1.7) - tone(m, 27.5, 0.8, 1.7), hi = tone(n, 880, 0.8, 1.7) - tone(m, 880, 0.8, 1.7)
    // (the 880 Hz tone is lifted ~20 dB; the LR4 crossover lets 27.5 Hz leak -40 dB into the mid band, so +-1 dB)
    return [`27.5 Hz ${f1(lo, 2)} dB, 880 Hz ${f1(hi)} dB`, 'low abs < 1 dB, high changed > 3 dB', Math.abs(lo) < 1 && Math.abs(hi) > 3]
  })

  // ------------------------------------------------------------------ formant
  const NOISEF = (fx: string) => `setcpm(120 / 4)\n$: s("white").gain(0.5).sustain(1).release(0.01)${fx}`
  const N = 16384
  for (const [pos, seq, want] of [
    [0, '', [300, 870]], [0.5, '', [730, 1090]], [1, '', [270, 2290]], [0.5, '"aw:ah"', [Math.sqrt(570 * 730), Math.sqrt(840 * 1090)]], [0, '"eh"', [530, 1840]],
  ] as [number, string, number[]][]) {
    probe('formant', `peaks at formant(${pos})${seq ? `.formantseq(${seq})` : ''}: F1 ${want[0].toFixed(0)}, F2 ${want[1].toFixed(0)}`, async () => {
      const a = await render(NOISEF(`.formant(${pos})${seq ? `.formantseq(${seq})` : ''}`).replace('setcpm(120 / 4)', 'setcpm(30 / 4)'), 8)
      const ps = powerSpectrum(mono(a), S(0.2), S(7.8), N)
      const p1 = peakIn(ps, N, want[0] * 0.8, want[0] * 1.2), p2 = peakIn(ps, N, want[1] * 0.85, want[1] * 1.15)
      const e1 = (p1 / want[0] - 1) * 100, e2 = (p2 / want[1] - 1) * 100
      return [`F1 ${f1(p1, 0)} (${f1(e1)} %), F2 ${f1(p2, 0)} (${f1(e2)} %)`, 'within 5 %', Math.abs(e1) < 5 && Math.abs(e2) < 5]
    })
  }
  probe('formant', 'morph by ramp: F2 moves from ee (2290) to oo (870) over the note', async () => {
    const a = await render(NOISEF('.formant(ramp(1, 0))'), 2)
    const m = mono(a)
    const pa = powerSpectrum(m, S(0.05), S(0.3), 4096), pb = powerSpectrum(m, S(1.6), S(1.9), 4096)
    const f2a = peakIn(pa, 4096, 1700, 2900), f2b = peakIn(pb, 4096, 700, 1100)
    return [`start ${f1(f2a, 0)} Hz, end ${f1(f2b, 0)} Hz`, '> 2000 at start, < 1000 at the end', f2a > 2000 && f2b < 1000]
  })
  probe('formant', 'wet level on a saw at C2 (formant 0.5 = ah) vs dry', async () => {
    const code = (fx: string) => `setcpm(120 / 4)\n$: note("c2").s("sawtooth").gain(0.5).sustain(1).release(0.01)${fx}`
    const a = await render(code(''), 2), b = await render(code('.formant(0.5)'), 2)
    const d = lvl(b, 0.5, 1.8) - lvl(a, 0.5, 1.8)
    return [`${f1(d, 2)} dB`, 'abs diff < 1.5 dB', Math.abs(d) < 1.5]
  })
  probe('formant', 'formantmix(0.4): level between dry and wet, formant peak still shows', async () => {
    const a = await render(NOISEF(''), 2), b = await render(NOISEF('.formant(0.5).formantmix(0.4)'), 2)
    const ps = powerSpectrum(mono(b), S(0.2), S(1.8), N), pa = powerSpectrum(mono(a), S(0.2), S(1.8), N)
    const k = Math.round((730 * N) / SR), k2 = Math.round((5000 * N) / SR)
    const boost = 10 * Math.log10(ps[k] / pa[k]), off = 10 * Math.log10(ps[k2] / pa[k2])
    return [`730 Hz ${f1(boost)} dB, 5 kHz ${f1(off)} dB re dry`, '730 Hz > +3, 5 kHz about 20 log 0.6 = -4.4 (±1.5)', boost > 3 && Math.abs(off + 4.4) < 1.5]
  })

  // ------------------------------------------------------------------ clipper
  const LOUD = (fx: string, m = '') => `setcpm(120 / 4)\n$: s("bd*4").bank("RolandTR909").gain(0.6)${fx}\n$: note("c2 eb2 g1 bb1").s("sawtooth").gain(0.3).lpf(900)${fx}\n${m}`
  probe('clipper', 'soft clipper on the master, clipdb 6: true peak and LUFS', async () => {
    const a = await render(LOUD(''), 4), b = await render(LOUD('', 'master({clipper: "soft", clipdb: 6})'), 4)
    return [`peak ${f1(truePeakDb(a))} -> ${f1(truePeakDb(b))} dBTP, ${f1(integratedLufs(a, SR))} -> ${f1(integratedLufs(b, SR))} LUFS`, 'peak <= +0.5 dBTP, LUFS up >= 3 dB',
      truePeakDb(b) <= 0.5 && integratedLufs(b, SR) - integratedLufs(a, SR) >= 3]
  })
  probe('clipper', 'hard clipper per voice: sample peak at the ceiling (-3 dBFS)', async () => {
    const b = await render(`setcpm(120 / 4)\n$: note("c3").s("sine").gain(1).sustain(1).clipper("hard").clipdb(12).clipceil(-3)`, 1.5)
    let pk = 0; const m = mono(b); for (let i = S(0.2); i < S(1.3); i++) pk = Math.max(pk, Math.abs(m[i]))
    return [`${f1(db(pk), 2)} dBFS`, '-3 ±0.3', Math.abs(db(pk) + 3) < 0.3]
  })
  probe('clipper', 'soft vs hard: 3rd harmonic of a clipped sine is lower for soft', async () => {
    const c = (t: string) => `setcpm(120 / 4)\n$: note("a2").s("sine").gain(1).sustain(1).clipper("${t}").clipdb(16)`
    const a = mono(await render(c('soft'), 1.5)), b = mono(await render(c('hard'), 1.5))
    const hs = tone(a, 330, 0.3, 1.3) - tone(a, 110, 0.3, 1.3), hh = tone(b, 330, 0.3, 1.3) - tone(b, 110, 0.3, 1.3)
    return [`H3 soft ${f1(hs)}, hard ${f1(hh)} dB`, 'soft < hard', hs < hh]
  })
  probe('clipper', 'master clip -> limiter chain (clipdb 4, then finishMaster maxgr 2)', async () => {
    const b = await render(LOUD('', 'master({clipper: "soft", clipdb: 4})'), 4)
    const rep = finishMaster(b, SR, { maxgr: 2, ceiling: -1 })
    return [`${f1(rep.lufs)} LUFS, ${f1(rep.truePeak)} dBTP, limiter GR ${f1(rep.maxGrDb)} dB`, 'peak <= -1 dBTP, GR <= 2', rep.truePeak <= -0.95 && rep.maxGrDb <= 2.05]
  })
  probe('clipper', 'latency compensated: a bus clipper keeps the kick on time', async () => {
    const c = (m: string) => `setcpm(120 / 4)\n$: s("~ bd").bank("RolandTR909").orbit(2)\n${m}`
    const on = (a: Stereo) => { const m = mono(a); let pk = 0; for (const x of m) pk = Math.max(pk, Math.abs(x)); for (let i = 0; i < m.length; i++) if (Math.abs(m[i]) > pk * 0.05) return i / SR; return NaN }
    const a = await render(c(''), 2), b = await render(c('mix(2, {clipper: "hard", clipdb: 3})'), 2), d = await render(c('master({clipper: "soft"})'), 2)
    const e1 = (on(b) - on(a)) * 1000, e2 = (on(d) - on(a)) * 1000
    return [`bus ${f1(e1, 2)} ms, master ${f1(e2, 2)} ms`, 'abs offset < 0.2 ms', Math.abs(e1) < 0.2 && Math.abs(e2) < 0.2]
  })

  // ------------------------------------------------------------------ ducking
  // kick on beat 1 and snare on beat 3 (150 BPM bar 1.6 s), both ducking a sub sine (orbit 2, full) and a mid tone
  // (orbit 3, -3 dB) with their own releases
  const DUCK = (kick: string, snare: string) => `setcpm(150 / 4)
  $: s("bd ~").bank("RolandTR909").gain(0).orbit(5)${kick}
  $: s("~ sd").bank("RolandTR909").gain(0).orbit(5)${snare}
  $: note("g1").s("sine").gain(0.5).sustain(1).release(0.01).orbit(2)
  $: note("g3").s("sine").gain(0.2).sustain(1).release(0.01).orbit(3)`
  const env = (a: Stereo, f: number, t0: number, t1: number, w = 0.004) => { const m = mono(a); const out: number[] = []; for (let t = t0; t + 0.03 <= t1; t += w) out.push(tone(m, f, t, t + 0.03)); return out }
  probe('duck', 'kick + snare duck sub (24 dB, 120 / 60 ms) and mid (3 dB): depths', async () => {
    const a = await render(DUCK('.duck("2:3").duckdb("24:3").duckattack("0.12:0.12")', '.duck("2:3").duckdb("24:3").duckattack("0.06:0.06")'), 3.2)
    const b = await render(DUCK('', ''), 3.2)
    const sub = (x: Stereo, t: number) => tone(mono(x), 49, t, t + 0.03), mid = (x: Stereo, t: number) => tone(mono(x), 196, t, t + 0.03)
    // the 30 ms window right after the kick (1.6 s) / the snare (2.4 s) sits on the ducked level
    const dk = sub(b, 1.62) - sub(a, 1.6), dm = mid(b, 1.62) - mid(a, 1.6), ds = sub(b, 2.42) - sub(a, 2.4)
    return [`sub -${f1(dk)} dB (kick), -${f1(ds)} dB (snare); mid -${f1(dm)} dB`, 'sub >= 12, mid 3 ±1', dk >= 12 && ds >= 12 && Math.abs(dm - 3) < 1]
  })
  probe('duck', 'release: halfway through duckattack the duck is half its depth in dB (mid, 6 dB, 150 ms)', async () => {
    const one = (k: string) => `setcpm(150 / 4)\n$: s("bd ~").bank("RolandTR909").gain(0).orbit(5)${k}\n$: s("sine").freq(2000).gain(0.2).sustain(1).release(0.01).orbit(3)`
    const a = await render(one('.duck(3).duckdb(6).duckattack(0.15).duckonset(0.006)'), 2.4)
    const b = await render(one(''), 2.4)
    const m = mono(a), n = mono(b)
    // level of the 196 Hz tone in 10 ms windows: sample-exact gain ratio
    const g = (t: number) => db(rms(m, S(t), S(t + 0.001))) - db(rms(n, S(t), S(t + 0.001)))
    const t0 = 1.6 + 0.004 + 0.006
    const atMin = g(t0 - 0.0005), half = g(t0 + 0.075 - 0.0005), end = g(t0 + 0.152)
    return [`at onset end ${f1(atMin)}, +75 ms ${f1(half)}, +152 ms ${f1(end)} dB`, '-6 / -3 / 0 (±0.6)', Math.abs(atMin + 6) < 0.6 && Math.abs(half + 3) < 0.6 && Math.abs(end) < 0.6]
  })
  probe('duck', 'duckmode("low"): only the band below duckfreq ducks', async () => {
    const code = (d: string) => `setcpm(150 / 4)\n$: s("bd").bank("RolandTR909").gain(0).orbit(5)${d}\n$: note("g1").s("sine").gain(0.4).sustain(1).orbit(3)\n$: note("g6").s("sine").gain(0.1).sustain(1).orbit(3)`
    const a = await render(code('.duck(3).duckdb(12).duckmode("low").duckfreq(150).duckattack(0.2)'), 1.6), b = await render(code(''), 1.6)
    const lo = tone(mono(b), 49, 0.02, 0.05) - tone(mono(a), 0, 0, 0)
    const L = tone(mono(b), 49, 0.012, 0.042) - tone(mono(a), 49, 0.012, 0.042), H = tone(mono(b), 1568, 0.012, 0.042) - tone(mono(a), 1568, 0.012, 0.042)
    void lo
    return [`49 Hz -${f1(L)} dB, 1568 Hz -${f1(H, 2)} dB`, 'low >= 8, high < 0.5', L >= 8 && Math.abs(H) < 0.5]
  })

  // ------------------------------------------------------------------ LFO
  for (const [bpm, sync, hz] of [[140, '4', 140 / 60], [140, '8', 140 / 30], [150, '"8t"', 7.5], [150, '16', 10], [140, '"16t"', 14], [150, '1', 0.625]] as [number, string, number][]) {
    probe('lfo', `lfosync(${sync}) at ${bpm} BPM on gain: ${hz.toFixed(3)} Hz`, async () => {
      const secs = hz < 1 ? 6.5 : 3
      const a = await render(`setcpm(${bpm} / 4)\n$: s("sine").freq(1000).gain(0.5).sustain(1).release(0.01).lfosync(${sync}).lfogain(0.8).slow(${hz < 1 ? 4 : 1})`, secs)
      const w = 0.004, r = trackRate(track(a, 0.05, secs - 0.1, w), w)
      return [`${f1(r, 3)} Hz`, `${hz.toFixed(3)} ±1 %`, Math.abs(r / hz - 1) < 0.01]
    })
  }
  probe('lfo', 'rate per note: "<4 8>" gives 2.333 then 4.667 Hz (140 BPM), retriggered at each note', async () => {
    const a = await render(`setcpm(140 / 4)\n$: s("sine").freq(1000).gain(0.5).sustain(1).release(0.01).lfosync("<4 8>").lfogain(1)`, 3.43)
    const w = 0.004, r1 = trackRate(track(a, 0.02, 1.7, w), w), r2 = trackRate(track(a, 1.74, 3.4, w), w)
    // retrigger: sine starts at 0, so the gain is closed at each onset
    const g0 = lvl(a, 1.716, 1.722) - lvl(a, 1.716 + 0.107, 1.716 + 0.113)
    return [`${f1(r1, 3)} / ${f1(r2, 3)} Hz, onset ${f1(g0)} dB re crest`, '2.333 / 4.667 ±1 %, onset < -15 dB', Math.abs(r1 / 2.3333 - 1) < 0.01 && Math.abs(r2 / 4.6667 - 1) < 0.01 && g0 < -15]
  })
  probe('lfo', 'delay and fade-in (lfodelay 4, lfofade 4 at 120 BPM): no wobble for 0.5 s', async () => {
    const a = await render(`setcpm(120 / 4)\n$: note("a5").s("sine").gain(0.5).sustain(1).release(0.01).lfosync(16).lfogain(1).lfodelay(4).lfofade(4)`, 2)
    const sw = (t0: number, t1: number) => { const t = track(a, t0, t1, 0.005); return Math.max(...t) - Math.min(...t) }
    return [`swing 0.05-0.45 s ${f1(sw(0.05, 0.45))} dB, 1.2-1.8 s ${f1(sw(1.2, 1.8))} dB`, '< 0.5 then > 20', sw(0.05, 0.45) < 0.5 && sw(1.2, 1.8) > 20]
  })
  probe('lfo', 'wobble on the cutoff (lfolpf 4 octaves, 1/8 at 140): centroid oscillates at 4.667 Hz', async () => {
    const a = await render(`setcpm(140 / 4)\n$: note("c2").s("sawtooth").gain(0.5).sustain(1).release(0.01).lpf(150).ftype("24db").lfosync(8).lfolpf(4.5)`, 3)
    const m = mono(a), tr: number[] = [], w = 0.004
    for (let t = 0.05; t + 0.02 < 2.9; t += w) tr.push(tone(m, 1000, t, t + 0.02))
    const r = trackRate(tr, w)
    return [`${f1(r, 3)} Hz, 1 kHz swing ${f1(Math.max(...tr) - Math.min(...tr))} dB`, '4.667 ±2 %, swing > 20 dB', Math.abs(r / 4.6667 - 1) < 0.02 && Math.max(...tr) - Math.min(...tr) > 20]
  })
  probe('lfo', 'pitch target: lfopitch 12 with a square LFO jumps an octave', async () => {
    const a = await render(`setcpm(120 / 4)\n$: note("a2").s("sine").gain(0.5).sustain(1).release(0.01).lfosync(2).lfoshape("square").lfopitch(12)`, 2)
    const hi = zcFreq(a, 0.05, 0.45), lo = zcFreq(a, 0.55, 0.95)
    return [`${f1(hi)} / ${f1(lo)} Hz`, '220 / 110 ±1 %', Math.abs(hi / 220 - 1) < 0.01 && Math.abs(lo / 110 - 1) < 0.01]
  })
  probe('lfo', 'formant target: lfoformant moves F2 at the LFO rate', async () => {
    const a = await render(NOISEF('.formant(0).lfosync(4).lfoformant(1)'), 2.5)
    const m = mono(a)
    // ee (F2 2290) at the LFO crest (1/8 note in at 120 BPM = 0.25 s), oo (F2 870) at its trough (0.5 s)
    const pc = powerSpectrum(m, S(0.21), S(0.29), 2048), pt = powerSpectrum(m, S(0.46), S(0.54), 2048)
    const c = peakIn(pc, 2048, 1500, 3000), t = peakIn(pt, 2048, 600, 1200)
    return [`crest F2 ${f1(c, 0)} Hz, trough F2 ${f1(t, 0)} Hz`, 'crest > 1900, trough < 1100', c > 1900 && t < 1100]
  })

  // ------------------------------------------------------------------ FM
  const bw = (a: Stereo, f0: number, t0: number, t1: number) => {
    const ps = powerSpectrum(mono(a), S(t0), S(t1), 4096)
    let lo = 0, hi = 0
    for (let k = 1; k < ps.length; k++) { const f = (k * SR) / 4096; if (f < 1.5 * f0) lo += ps[k]; else if (f > 3.5 * f0) hi += ps[k] }
    return 10 * Math.log10(hi / lo)
  }
  probe('fm', 'lfofm 6 on a sine (1/2 note at 140): energy above 3.5 f0 at LFO crest vs trough', async () => {
    // 1/2 note = 0.857 s; trough at onset, crest at 0.43 s
    const a = await render(`setcpm(140 / 4)\n$: note("a2").s("sine").gain(0.5).sustain(1).release(0.01).fmh(1).lfosync(2).lfofm(6)`, 1.8)
    const tr = bw(a, 110, 0.0, 0.085), cr = bw(a, 110, 0.385, 0.47)
    return [`trough ${f1(tr)} dB, crest ${f1(cr)} dB`, 'crest - trough > 20 dB', cr - tr > 20]
  })
  probe('fm', 'lane on fmi (ramp 0 -> 8): sidebands appear across the note', async () => {
    const a = await render(`setcpm(120 / 4)\n$: note("a2").s("sine").gain(0.5).sustain(1).release(0.01).fmi(ramp(0, 8))`, 2)
    const s0 = bw(a, 110, 0.0, 0.085), s1 = bw(a, 110, 1.8, 1.885)
    return [`start ${f1(s0)} dB, end ${f1(s1)} dB`, 'end - start > 20 dB', s1 - s0 > 20]
  })
  probe('fm', 'FM worklet (fmos 4) matches the native FM spectrum at a low index', async () => {
    const c = (x: string) => `setcpm(120 / 4)\n$: note("a2").s("sine").gain(0.5).sustain(1).release(0.01).fmi(2).fmh(2)${x}`
    const a = mono(await render(c(''), 1.5)), b = mono(await render(c('.fmos(4)'), 1.5))
    const d = [1, 3, 5, 7].map((k) => Math.abs((tone(b, 110 * k, 0.3, 1.3) - tone(b, 110, 0.3, 1.3)) - (tone(a, 110 * k, 0.3, 1.3) - tone(a, 110, 0.3, 1.3))))
    return [`harmonic diff max ${f1(Math.max(...d), 2)} dB`, '< 0.5 dB', Math.max(...d) < 0.5]
  })
  probe('fm', 'feedback: fmfb 0 -> 0.8 adds harmonics (modulator self-feedback)', async () => {
    const c = (fb: number) => `setcpm(120 / 4)\n$: note("a2").s("sine").gain(0.5).sustain(1).release(0.01).fmi(1).fmfb(${fb})`
    const a = await render(c(0), 1.5), b = await render(c(0.8), 1.5)
    const x = bw(a, 110, 0.3, 1.3), y = bw(b, 110, 0.3, 1.3)
    return [`${f1(x)} -> ${f1(y)} dB above 3.5 f0`, 'up > 6 dB', y - x > 6]
  })
  probe('fm', 'aliasing at a high index (C6, fmh 3, fmi 10): inharmonic energy native vs fmos 4', async () => {
    const c = (x: string) => `setcpm(120 / 4)\n$: note("c6").s("sine").gain(0.5).sustain(1).release(0.01).fmi(10).fmh(3)${x}`
    const inh = (a: Stereo) => {
      const NN = 16384, ps = powerSpectrum(mono(a), S(0.3), S(1.3), NN), f0 = 1046.5
      let h = 0, n = 0
      for (let k = 1; k < ps.length; k++) { const f = (k * SR) / NN; if (f > 20000) break; const r = f / f0, d = Math.abs(r - Math.round(r)) * f0; if (d < 15) h += ps[k]; else n += ps[k] }
      return 10 * Math.log10(n / h)
    }
    const a = inh(await render(c(''), 1.5)), b = inh(await render(c('.fmos(4)'), 1.5))
    return [`native ${f1(a)} dB, fmos 4 ${f1(b)} dB (inharmonic re harmonic, < 20 kHz)`, 'fmos 4 lower by > 10 dB', a - b > 10]
  })
  probe('fm', 'lfofb moves the feedback per note (FM worklet): brightness swings at the LFO rate', async () => {
    const a = await render(`setcpm(140 / 4)\n$: note("a2").s("sine").gain(0.5).sustain(1).release(0.01).fmi(1).fmfb(0).lfosync(4).lfofb(0.9)`, 1.8)
    const tr: number[] = [], w = 0.01
    for (let t = 0; t + 0.043 < 1.7; t += w) tr.push(bw(a, 110, t, t + 0.0427))
    const r = trackRate(tr, w)
    return [`brightness swing ${f1(Math.max(...tr) - Math.min(...tr))} dB at ${f1(r, 2)} Hz`, '> 10 dB at 2.33 Hz ±5 %', Math.max(...tr) - Math.min(...tr) > 10 && Math.abs(r / 2.333 - 1) < 0.05]
  })

  // ------------------------------------------------------------------ resampling
  const BOUNCE = `setcpm(120 / 4)
  const src = note("a2 c3 e3 g3").s("sawtooth").gain(0.6).lpf(2000).decay(0.3).sustain(0.2)
  bounce("loop", src, { bars: 1, root: "a2" })`
  probe('resample', 'bounce played back at speed 1 equals the direct render', async () => {
    const a = await render(`${BOUNCE}\n$: s("loop").slicefade(0)`, 2), b = await render(`setcpm(120 / 4)\n$: note("a2 c3 e3 g3").s("sawtooth").gain(0.6).lpf(2000).decay(0.3).sustain(0.2)`, 2)
    const m = mono(a), n = mono(b)
    let d = 0, p = 0
    for (let i = S(0.01); i < S(1.9); i++) { d = Math.max(d, Math.abs(m[i] - n[i])); p = Math.max(p, Math.abs(n[i])) }
    return [`residual ${f1(db(d / p))} dB re peak`, '< -60 dB', db(d / p) < -60]
  })
  probe('resample', 'varispeed: speed 0.5 and note a1 (root a2) play an octave down', async () => {
    const a = await render(`${BOUNCE.replace('note("a2 c3 e3 g3")', 'note("a2")')}\n$: s("loop").speed(0.5)`, 2.2)
    const b = await render(`${BOUNCE.replace('note("a2 c3 e3 g3")', 'note("a2")')}\n$: s("loop").note("a1")`, 2.2)
    const fa = zcFreq(a, 0.2, 1.6), fb = zcFreq(b, 0.2, 1.6)
    return [`${f1(fa, 2)} / ${f1(fb, 2)} Hz`, '55 ±1 %', Math.abs(fa / 55 - 1) < 0.01 && Math.abs(fb / 55 - 1) < 0.01]
  })
  probe('resample', 'slice(8, ...) re-sequences 1/8 slices, 3 ms fades: slice 2 content at step 0, no clicks', async () => {
    const a = await render(`${BOUNCE}\n$: s("loop").slice(8, "2 0 2 0 5 5 1 7")`, 2)
    const b = await render(`${BOUNCE}\n$: s("loop").slicefade(0)`, 2)
    // step 0 (0-0.25 s) plays the bounce's 0.5-0.75 s, faded 3 ms at both ends
    const m = mono(a), n = mono(b)
    let d = 0, p = 0
    for (let i = S(0.01); i < S(0.24); i++) { d = Math.max(d, Math.abs(m[i] - n[i + S(0.5)])); p = Math.max(p, Math.abs(n[i + S(0.5)])) }
    // clicks: the largest sample step around every slice boundary vs the largest inside slices
    let jb = 0, ji = 0
    for (let i = 1; i < S(2); i++) { const j = Math.abs(m[i] - m[i - 1]); const ph = (i / SR) % 0.25; if (ph < 0.004 || ph > 0.246) jb = Math.max(jb, j); else ji = Math.max(ji, j) }
    return [`slice match ${f1(db(d / p))} dB, boundary step ${f1(db(jb))} vs inside ${f1(db(ji))} dBFS`, 'match < -40 dB, boundary step <= inside', db(d / p) < -40 && jb <= ji * 1.01]
  })
  probe('resample', 're-processing: a bounce of a bounce, re-filtered and clipped, renders', async () => {
    const a = await render(`${BOUNCE}\nbounce("loop2", s("loop").speed(0.5).clipper("soft").clipdb(9), { bars: 1 })\n$: s("loop2").slice(4, "0 3 1 2").lpf(800).ott(0.5)`, 2)
    return [`level ${f1(lvl(a, 0.05, 1.95))} dB`, 'audible (> -40 dB)', lvl(a, 0.05, 1.95) > -40]
  })
})
