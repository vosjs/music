// The voice core, measured: free-running phase, part tolerance and drift, RC envelopes and mono retrigger,
// key tracking and velocity, the seven-saw supersaw, pulse-width modulation, drive, VCA saturation and
// oversampled shapers, the crossover's Butterworth Q, and the bucket-brigade chorus.
//
// Each measurement is a row held to its target (test/helpers/rows.ts). Rows whose target reads as a note in
// brackets are references: they show the base law beside the default voicing and are held to nothing, so they are
// rendered and reported only when the table is asked for (VOS_MUSIC_ROWS=1).
//
// Needs a browser and the sounds directory ($VOS_MUSIC_SOUNDS); without the sounds the file is skipped.
import { afterAll, describe, test } from 'vitest'
import type { Stereo } from '../src/master/loudness.ts'
import { jpDetune, jpMix, type MixInput } from '../src/voice/engine.ts'
import type { VoicingName } from '../src/voice/params.ts'
import { aliasDb, centroid, dB, env1ms, f2, fft, hfClickDb, linfit, mean, monoOf, peakNear, rmsOf, S, sd, spectrum, SR, thd, zcFreq } from './helpers/analysis.ts'
import { BASE_VOICING, closeBrowser, CORE_VOICING, renderEvents, SOUNDS, type VoiceEvent } from './helpers/render.ts'
import { printRows, row } from './helpers/rows.ts'

async function render(events: VoiceEvent[], seconds: number, voicing: VoicingName, mix?: MixInput): Promise<Stereo> {
  const r = await renderEvents(events, { seconds, voicing, mix, sampleRate: SR })
  return r.audio
}
const ev = (t: number, dur: number, value: Record<string, any>): VoiceEvent => ({ t, dur, value: { orbit: 1, ...value } })
/** the two voicings with the name a row gives them */
const VOICINGS = [[BASE_VOICING, 'base voicing'], [CORE_VOICING, 'default voicing']] as const
/** the table is asked for: the references are rendered beside the rows that are held */
const TABLE = !!process.env.VOS_MUSIC_ROWS
/** the default voicing, and the base voicing beside it as a reference when the table is asked for */
const WITH_REFERENCE = TABLE ? VOICINGS : VOICINGS.filter(([vn]) => vn === CORE_VOICING)

describe.skipIf(!SOUNDS)('voice core', () => {
  afterAll(async () => {
    await closeBrowser()
    printRows('voice core')
  })

  // ------------------------------------------------------------------------------------------ A1
  test('A1 free phase: repeated notes do not start on the same phase', async () => {
    const notes = Array.from({ length: 16 }, (_, i) => ev(0.25 + i * 0.5, 0.3, { s: 'sawtooth', note: 57, release: 0.05 }))
    for (const [vn, name] of VOICINGS) {
      const x = monoOf(await render(notes, 8.5, vn))
      const seg = (i: number) => x.subarray(S(0.25 + i * 0.5), S(0.25 + i * 0.5) + S(0.02))
      const cs: number[] = []
      for (let i = 1; i < 16; i++) {
        const a = seg(i - 1), b = seg(i)
        let ab = 0, aa = 0, bb = 0
        for (let k = 0; k < a.length; k++) { ab += a[k] * b[k]; aa += a[k] * a[k]; bb += b[k] * b[k] }
        cs.push(ab / Math.sqrt(aa * bb))
      }
      row('A1 free phase', `onset (20 ms) correlation, 16 repeated saw notes, ${name}`, `mean ${f2(mean(cs))}, max ${f2(Math.max(...cs))}`, vn === CORE_VOICING ? 'mean < 0.3' : '1.00 (base law: every note starts on the same phase)', vn === CORE_VOICING ? mean(cs) < 0.3 : mean(cs) > 0.999)
    }
  })

  test('A1 free phase: a phase-shifted oscillator keeps its level', async () => {
    for (const s of ['sine', 'sawtooth', 'square', 'triangle']) {
      const ref = monoOf(await render([ev(0.1, 1, { s, note: 57 })], 1.3, BASE_VOICING))
      const pin = monoOf(await render([ev(0.1, 1, { s, note: 57, analog: 0, vcasat: 0, oscphase: 0.37 })], 1.3, CORE_VOICING))
      const d = dB(rmsOf(pin, S(0.3), S(1)) / rmsOf(ref, S(0.3), S(1)))
      row('A1 free phase', `level, phase-shifted ${s} vs the base voicing`, `${f2(d)} dB`, 'abs Δ < 0.1 dB', Math.abs(d) < 0.1)
    }
  })

  // ------------------------------------------------------------------------------------------ A2
  test('A2 tolerance: pitch differs from note to note and moves inside a note', async () => {
    const n = 64
    const x = monoOf(await render(Array.from({ length: n }, (_, i) => ev(0.1 + i * 1.25, 1, { s: 'sine', note: 57, attack: 0.01, release: 0.05 })), n * 1.25 + 0.5, CORE_VOICING))
    const per: number[] = [], within: number[] = []
    for (let i = 0; i < n; i++) {
      const t = 0.1 + i * 1.25
      per.push(1200 * Math.log2(zcFreq(x, S(t + 0.1), S(t + 0.9)) / 220))
      const w = [0, 1, 2, 3].map((k) => 1200 * Math.log2(zcFreq(x, S(t + 0.1 + k * 0.2), S(t + 0.3 + k * 0.2)) / 220))
      within.push(sd(w))
    }
    row('A2 tolerance', 'per-note f0 SD, 64 sine notes (8 voices), analog 1', `${f2(sd(per))} cents (range ${f2(Math.min(...per))}..${f2(Math.max(...per))})`, '1.2-2.8 cents', sd(per) >= 1.2 && sd(per) <= 2.8)
    row('A2 tolerance', 'within-note f0 SD (4 x 0.2 s windows in a 1 s note)', `${f2(mean(within), 3)} cents`, '> 0 (drift moves inside the note), < 1', mean(within) > 0.02 && mean(within) < 1)
  })

  test('A2 drift: a held note wanders slowly', async () => {
    // drift over a long note: SD, and the share of its variance below 0.5 Hz
    const L = 40
    const y = monoOf(await render([ev(0.1, L, { s: 'sine', note: 57, attack: 0.01 })], L + 0.5, CORE_VOICING))
    const tr: number[] = []
    for (let k = 0; k < L / 0.1 - 2; k++) tr.push(1200 * Math.log2(zcFreq(y, S(0.2 + k * 0.1), S(0.3 + k * 0.1)) / 220))
    const m = mean(tr), N = 512, re = new Float64Array(N), im = new Float64Array(N)
    tr.forEach((c, i) => { re[i] = c - m })
    fft(re, im)
    let lo = 0, all = 0
    for (let k = 1; k < N / 2; k++) { const pw = re[k] ** 2 + im[k] ** 2; all += pw; if ((k * 10) / N < 0.5) lo += pw }
    row('A2 drift', '40 s held sine: wander SD (re its mean)', `${f2(sd(tr))} cents`, '0.7-2 cents', sd(tr) >= 0.7 && sd(tr) <= 2)
    row('A2 drift', '40 s held sine: variance share below 0.5 Hz', `${f2((100 * lo) / all, 0)} %`, '> 80 %', lo / all > 0.8)
  })

  test('A2 tolerance: brightness and envelope times differ from note to note', async () => {
    // brightness and envelope-time spread across notes (filtered saw; sine pluck)
    const z = monoOf(await render(Array.from({ length: 32 }, (_, i) => ev(0.1 + i * 0.6, 0.5, { s: 'sawtooth', note: 57, lpf: 1500, lpkey: 0 })), 32 * 0.6 + 0.5, CORE_VOICING))
    const cents = Array.from({ length: 32 }, (_, i) => centroid(z, S(0.2 + i * 0.6), S(0.55 + i * 0.6)))
    row('A2 tolerance', 'per-note spectral centroid SD, 32 saw notes lpf 1500', `${f2((100 * sd(cents)) / mean(cents))} %`, '1-4 %', sd(cents) / mean(cents) > 0.01 && sd(cents) / mean(cents) < 0.04)
    const w = monoOf(await render(Array.from({ length: 32 }, (_, i) => ev(0.1 + i * 1, 0.8, { s: 'sine', freq: 1000, decay: 0.3, sustain: 0, release: 0.05 })), 33, CORE_VOICING))
    const e = env1ms(w)
    const times = Array.from({ length: 32 }, (_, i) => {
      const a = Math.round((0.1 + i) * 1000), pk = Math.max(...e.slice(a, a + 30))
      let k = a; while (k < a + 700 && !(e[k] < pk * 0.1 && k > a + 5)) k++
      return (k - a) / 1000
    })
    row('A2 tolerance', 'per-note decay time (to -20 dB) SD, 32 sine plucks', `${f2((100 * sd(times)) / mean(times), 1)} %`, '3-7 % (target 5 %)', sd(times) / mean(times) > 0.03 && sd(times) / mean(times) < 0.07)
  })

  // ------------------------------------------------------------------------------------------ A3
  test('A3 RC envelope: attack, decay and release are exponentials with no corners', async () => {
    const [a, d, s, r, hold] = [0.1, 0.3, 0.3, 0.3, 1]
    const x = monoOf(await render([ev(0.1, hold, { s: 'sine', freq: 1000, attack: a, decay: d, sustain: s, release: r, analog: 0 })], 2.5, CORE_VOICING))
    const e = env1ms(x), o = 100
    const pk = Math.max(...e)
    const tauA = a / Math.log(1.3 / 0.3)
    let res = 0
    for (let k = 2; k < 95; k++) res = Math.max(res, Math.abs(e[o + k] / pk - 1.3 * (1 - Math.exp(-(k + 0.5) / 1000 / tauA))))
    row('A3 RC envelope', 'attack vs 1.3 (1 - e^(-t/τ)) truncated at the peak', `max residual ${f2(100 * res)} % FS`, '< 1 % FS', res < 0.01)
    const dx: number[] = [], dy: number[] = []
    for (let k = 110; k < 350; k++) { dx.push(k / 1000); dy.push(Math.log(e[o + k] / pk - s)) }
    const fd = linfit(dx, dy), tauD = -1 / fd.slope
    row('A3 RC envelope', `decay time constant (requested d/3 = ${f2(d / 3, 3)} s)`, `${f2(tauD, 4)} s (${f2((100 * (tauD - d / 3)) / (d / 3), 1)} %), r² ${f2(fd.r2, 4)}`, 'within 5 %, linear in dB (r² > 0.99)', Math.abs(tauD / (d / 3) - 1) < 0.05 && fd.r2 > 0.99)
    const rx: number[] = [], ry: number[] = []
    for (let k = 1010; k < 1400; k++) { rx.push(k / 1000); ry.push(Math.log(e[o + k])) }
    const fr = linfit(rx, ry), tauR = -1 / fr.slope
    row('A3 RC envelope', `release time constant (requested r/3 = ${f2(r / 3, 3)} s)`, `${f2(tauR, 4)} s (${f2((100 * (tauR - r / 3)) / (r / 3), 1)} %), r² ${f2(fr.r2, 4)}`, 'within 5 %, r² > 0.99', Math.abs(tauR / (r / 3) - 1) < 0.05 && fr.r2 > 0.99)
    // click check: largest step between 1 ms envelope windows (dB re peak) over the whole note
    let step = 0
    for (let k = o + 30; k < o + 1700; k++) if (e[k] > pk * 1e-2) step = Math.max(step, Math.abs(dB(e[k]) - dB(e[k - 1])))
    row('A3 RC envelope', 'largest 1 ms envelope step from 30 ms to -40 dB (no corners)', `${f2(step)} dB`, '< 3 dB', step < 3)
    const hf = hfClickDb(x, 0.1 + hold + 0.3, 0.1 + hold + 1)
    row('A3 RC envelope', 'broadband (> 6 kHz) energy in the release tail and its final ramp, re the note', `${f2(hf, 1)} dB`, '< -60 dB (no click)', hf < -60)
  })

  test('A3 mono retrigger: a second note starts from the level the first has reached', async () => {
    // mono retrigger: a second note while the first is releasing starts from its level
    const mono = [ev(0.1, 0.3, { s: 'sine', freq: 1000, attack: 0.01, decay: 0.2, sustain: 0.5, release: 0.5, mono: 1, analog: 0 }), ev(0.5, 0.3, { s: 'sine', freq: 1000, attack: 0.05, decay: 0.2, sustain: 0.5, release: 0.5, mono: 1, analog: 0 })]
    for (const [vn, name] of WITH_REFERENCE) {
      const x2 = monoOf(await render(mono, 1.5, vn))
      const m = env1ms(x2)
      const before = m[497], dip = Math.min(...m.slice(498, 510)), after = m[503]
      const hf = hfClickDb(x2, 0.49, 0.51)
      row('A3 mono retrigger', `level before / min after / 3 ms after the 2nd note; > 6 kHz click energy, ${name}`, `${f2(dB(before))} / ${f2(dB(dip))} / ${f2(dB(after))} dB; ${f2(hf, 1)} dB`, vn === CORE_VOICING ? 'starts from the current level (no dip > 3 dB), click < -60 dB' : '(base law: the two voices overlap)', vn === CORE_VOICING ? dB(dip) > dB(before) - 3 && hf < -60 : true)
    }
  })

  // ------------------------------------------------------------------------------------------ A4
  test('A4 key tracking: with lpkey 1 the cutoff follows the note', async () => {
    const keys = [36, 48, 60, 72, 84]
    for (const kt of TABLE ? [0, 1] : [1]) {
      const x = monoOf(await render(keys.map((k, i) => ev(0.1 + i * 0.6, 0.5, { s: 'sawtooth', note: k, lpf: 1000, lpkey: kt, analog: 0, vcasat: 0 })), 3.2, CORE_VOICING))
      const ratios = keys.map((k, i) => centroid(x, S(0.2 + i * 0.6), S(0.55 + i * 0.6)) / (440 * 2 ** ((k - 69) / 12)))
      const spread = Math.max(...ratios) / Math.min(...ratios) - 1
      row('A4 key tracking', `centroid / f0 across C2-C6, saw lpf 1000, lpkey ${kt}`, `${ratios.map((q) => f2(q, 1)).join(' / ')} (spread ${f2(100 * spread, 0)} %)`, kt ? 'constant within ±10 %' : '(fixed cutoff: falls with pitch)', kt ? Math.max(...ratios) / mean(ratios) < 1.1 && Math.min(...ratios) / mean(ratios) > 0.9 : true)
    }
  })

  test('A4 velocity: a harder note is brighter', async () => {
    const vels = [0.25, 0.5, 0.75, 1]
    const x = monoOf(await render(vels.map((v, i) => ev(0.1 + i * 0.6, 0.5, { s: 'sawtooth', note: 48, lpf: 600, lpenv: 3, lpdecay: 0.3, velocity: v, analog: 0 })), 2.6, CORE_VOICING))
    const c = vels.map((_, i) => centroid(x, S(0.1 + i * 0.6), S(0.25 + i * 0.6)))
    row('A4 velocity', 'centroid (first 150 ms) at velocity .25/.5/.75/1, defaults (lpvel .5, lpenvvel .5)', c.map((q) => f2(q, 0)).join(' / ') + ' Hz', 'rises monotonically', c.every((q, i) => i === 0 || q > c[i - 1]))
  })

  // ------------------------------------------------------------------------------------------ A5
  test('A5 supersaw: seven saws at the detune law, sides and centre at the mix law', async () => {
    const OFF = [-0.11002313, -0.06288439, -0.01952356, 0, 0.01991221, 0.06216538, 0.10745242]
    for (const knob of [0.5, 1]) {
      const f0 = 1000
      const x = await render([ev(0.05, 12, { s: 'jpsaw', freq: f0, detune: knob, ssmix: 0.5, spread: 0, analog: 0, vcasat: 0 })], 12.2, CORE_VOICING)
      const m = monoOf(x), N = 1 << 19
      const p = spectrum(m, S(0.5), N)
      const D = jpDetune(knob)
      // harmonic 3 (the key-following high-pass at f0 leaves it untouched)
      const errs: number[] = [], amps: number[] = []
      for (const off of OFF) {
        const want = 3 * f0 * (1 + off * D)
        const sep = 3 * f0 * 0.004 * Math.max(D, 0.05)
        const [fq, pw] = peakNear(p, N, want, Math.min(sep, 3))
        errs.push(Math.abs(1200 * Math.log2(fq / want)))
        amps.push(Math.sqrt(pw))
      }
      const [cg, sg] = jpMix(0.5)
      const sideDb = dB(mean(amps.filter((_, i) => i !== 3)) / amps[3]), wantDb = dB(sg / cg)
      row('A5 supersaw', `7 voice frequencies at detune ${knob} (harmonic 3 peaks)`, `max error ${f2(Math.max(...errs), 3)} cents`, '< 0.1 cent', Math.max(...errs) < 0.1)
      row('A5 supersaw', `side / centre level at mix 0.5, detune ${knob}`, `${f2(sideDb)} dB (law ${f2(wantDb)} dB)`, 'within 0.5 dB', Math.abs(sideDb - wantDb) < 0.5)
    }
  })

  // ------------------------------------------------------------------------------------------ A6
  test('A6 PWM: the pulse width follows a triangle LFO', async () => {
    const f0 = 100, depth = 0.3, rate = 0.5
    const x = monoOf(await render([ev(0.1, 5, { s: 'pulse', freq: f0, pw: 0.5, pwm: depth, pwmrate: rate, analog: 0, vcasat: 0 })], 5.3, CORE_VOICING))
    const P = SR / f0, duty: number[] = [], tms: number[] = []
    for (let k = 0; k < 440; k++) {
      const a = S(0.2) + k * P
      let mx = -9, mn = 9
      for (let i = a; i < a + P; i++) { mx = Math.max(mx, x[i]); mn = Math.min(mn, x[i]) }
      const th = (mx + mn) / 2
      let lo = 0
      for (let i = a; i < a + P; i++) if (x[i] < th) lo++
      duty.push(lo / P); tms.push((a + P / 2) / SR - 0.1)
    }
    let best = Infinity, bestPh = 0
    const tri = (u: number) => 1 - 4 * Math.abs(((u + 0.75) % 1) - 0.5)
    for (let j = 0; j < 2000; j++) {
      const ph = j / 2000
      let e = 0
      for (let i = 0; i < duty.length; i++) e += (duty[i] - (0.5 + depth * tri(rate * tms[i] + ph))) ** 2
      if (e < best) { best = e; bestPh = ph }
    }
    const maxErr = Math.max(...duty.map((d, i) => Math.abs(d - (0.5 + depth * tri(rate * tms[i] + bestPh)))))
    row('A6 PWM', `pulse width per period vs the triangle LFO (pw .5 ± .3, ${rate} Hz, 100 Hz)`, `max error ${f2(maxErr, 4)} (range ${f2(Math.min(...duty))}..${f2(Math.max(...duty))})`, 'within 0.01', maxErr < 0.01)
  })

  test('A6 PWM: no aliasing beyond a plain saw, and the level of a plain pulse', async () => {
    const hi = 2093
    const saw = monoOf(await render([ev(0.1, 1, { s: 'sawtooth', freq: hi })], 1.3, BASE_VOICING))
    // a slow LFO keeps the width near-stationary over the 0.34 s analysis window (at 0.5 Hz the width moves 0.14
    // inside the window and the moving harmonic amplitudes spread energy between the bins: shown for reference)
    const a1 = aliasDb(saw, S(0.4), hi)
    for (const rt of TABLE ? [0.05, 0.5] : [0.05]) {
      const pwm = monoOf(await render([ev(0.1, 1, { s: 'pulse', freq: hi, pw: 0.5, pwm: 0.2, pwmrate: rt, analog: 0, vcasat: 0 })], 1.3, CORE_VOICING))
      const a2 = aliasDb(pwm, S(0.4), hi)
      row('A6 PWM', `non-harmonic power re fundamental at 2093 Hz: plain saw / PWM ±0.2 at ${rt} Hz`, `${f2(a1, 1)} / ${f2(a2, 1)} dB`, rt < 0.1 ? '< -70 dB' : '(non-stationary: reference)', rt < 0.1 ? a2 < -70 : true)
    }
    const pw0 = monoOf(await render([ev(0.1, 1, { s: 'pulse', note: 57, pw: 0.5 })], 1.3, BASE_VOICING))
    const pw1 = monoOf(await render([ev(0.1, 1, { s: 'pulse', note: 57, pw: 0.5, pwm: 1e-4, analog: 0, vcasat: 0 })], 1.3, CORE_VOICING))
    const lv = dB(rmsOf(pw1, S(0.3), S(1)) / rmsOf(pw0, S(0.3), S(1)))
    row('A6 PWM', 'level of the PWM pulse vs the PeriodicWave pulse (pw .5)', `${f2(lv)} dB`, 'abs Δ < 0.5 dB', Math.abs(lv) < 0.5)
  })

  // ------------------------------------------------------------------------------------------ A7
  test('A7 drive and VCA saturation: distortion rises with drive and with level', async () => {
    const ds = [0, 0.1, 0.2, 0.4, 0.8]
    const t1 = await Promise.all(ds.map(async (d) => thd(monoOf(await render([ev(0.1, 1, { s: 'sine', freq: 375, drive: d, analog: 0, vcasat: 0 })], 1.3, CORE_VOICING)), S(0.3), 375)))
    row('A7 drive', `THD vs drive ${ds.join('/')}, sine 375 Hz`, t1.map((q) => f2(q, 1)).join(' / ') + ' %', 'monotonic, smooth', t1.every((q, i) => i === 0 || q > t1[i - 1]))
    const gs = [0.1, 0.25, 0.5, 1, 1.5]
    const t2 = await Promise.all(gs.map(async (g) => thd(monoOf(await render([ev(0.1, 1, { s: 'sine', freq: 375, gain: g, vcasat: 1, analog: 0 })], 1.3, CORE_VOICING)), S(0.3), 375)))
    row('A7 VCA saturation', `THD vs gain ${gs.join('/')} at vcasat 1`, t2.map((q) => f2(q, 2)).join(' / ') + ' %', 'monotonic: louder notes thicker', t2.every((q, i) => i === 0 || q > t2[i - 1]))
    const t3 = thd(monoOf(await render([ev(0.1, 1, { s: 'sine', freq: 375, analog: 1 })], 1.3, CORE_VOICING)), S(0.3), 375)
    row('A7 VCA saturation', 'THD of a default sine (analog 1 -> vcasat 0.15)', `${f2(t3, 2)} %`, '0.3-3 % (subtle)', t3 > 0.3 && t3 < 3)
  })

  test('A7 oversampled shapers: shape and drive fold little back into the band', async () => {
    const hi = 2093
    for (const [vn, name] of WITH_REFERENCE) {
      const x = monoOf(await render([ev(0.1, 1, { s: 'sawtooth', freq: hi, shape: 0.8, analog: 0, vcasat: 0 })], 1.3, vn))
      const a = aliasDb(x, S(0.4), hi)
      row('A7 oversampled shape', `alias power, saw 2093 Hz -> shape(0.8), ${name}`, `${f2(a, 1)} dB`, vn === CORE_VOICING ? '< -55 dB' : '(base law: no oversampling)', vn === CORE_VOICING ? a < -55 : true)
    }
    const x = monoOf(await render([ev(0.1, 1, { s: 'sawtooth', freq: hi, drive: 0.8, analog: 0, vcasat: 0 })], 1.3, CORE_VOICING))
    const a = aliasDb(x, S(0.4), hi)
    row('A7 drive', 'alias power, saw 2093 Hz -> drive(0.8)', `${f2(a, 1)} dB`, '< -55 dB', a < -55)
  })

  // ------------------------------------------------------------------------------------------ A8
  test('A8 Butterworth Q: the saturation crossover sums flat', async () => {
    const fs = [50, 71, 100, 141, 200]
    const out: number[] = []
    for (const f of fs) {
      const e = [ev(0.1, 1, { s: 'sine', freq: f, gain: 0.3 })]
      const a = monoOf(await render(e, 1.3, BASE_VOICING))
      const b = monoOf(await render(e, 1.3, BASE_VOICING, { buses: { 1: { sat: 0.001 } } }))
      out.push(dB(rmsOf(b, S(0.4), S(1)) / rmsOf(a, S(0.4), S(1))))
    }
    row('A8 Butterworth Q', `satsub crossover sum at ${fs.join('/')} Hz (bus sat ~0)`, out.map((q) => f2(q)).join(' / ') + ' dB', 'flat within 0.1 dB', out.every((q) => Math.abs(q) < 0.1))
  })

  // ------------------------------------------------------------------------------------------ chorus
  for (const [type, want] of [['juno1', { rate: 0.513, min: 1.66, max: 5.35, stereo: true }], ['juno2', { rate: 0.863, min: 1.66, max: 5.35, stereo: true }], ['juno12', { rate: 9.75, min: 3.3, max: 3.7, stereo: false }]] as const) {
    test(`chorus (BBD) ${type}: delay range, LFO rate and the phase between left and right`, async () => {
      const secs = type === 'juno12' ? 2 : 5
      const base = { s: 'white', gain: 0.5, attack: 0.001, release: 0.01 }
      const dry = await render([ev(0, secs, base)], secs, BASE_VOICING)
      const wet = await render([ev(0, secs, { ...base, chorus: 1, chorustype: type })], secs, BASE_VOICING)
      const w = 10 ** (-1.6 / 20), dg = 1 / Math.sqrt(1 + w * w)
      const tracks: number[][] = [[], []]
      const hop = type === 'juno12' ? S(0.002) : S(0.01), win = S(0.006)
      const inp = monoOf(dry)
      for (let ch = 0; ch < 2; ch++) {
        const y = new Float32Array(wet[ch].length)
        for (let i = 0; i < y.length; i++) y[i] = wet[ch][i] - dg * dry[ch][i]
        for (let a = S(0.05); a + win + S(0.01) < y.length; a += hop) {
          let bestL = 0, best = -Infinity
          const cc = (L: number) => { let s = 0; for (let i = a; i < a + win; i++) s += y[i] * inp[i - L]; return s }
          const vals: number[] = []
          for (let L = S(0.001); L <= S(0.007); L++) { const c = cc(L); vals.push(c); if (c > best) { best = c; bestL = L } }
          const j = bestL - S(0.001), l = vals[j - 1] ?? best, r = vals[j + 1] ?? best
          const dlt = (0.5 * (l - r)) / (l - 2 * best + r || 1)
          tracks[ch].push(((bestL + dlt) / SR) * 1000)
        }
      }
      const tL = tracks[0]
      const lo = Math.min(...tL), hi = Math.max(...tL)
      const m = (lo + hi) / 2
      let crosses = 0, first = -1, last = -1
      for (let i = 1; i < tL.length; i++) if (tL[i - 1] < m && tL[i] >= m) { crosses++; if (first < 0) first = i; last = i }
      const rate = crosses > 1 ? ((crosses - 1) * SR) / ((last - first) * hop) : NaN
      const corrLR = (() => { const a = tracks[0], b = tracks[1], ma = mean(a), mb = mean(b); let ab = 0, aa = 0, bb = 0; for (let i = 0; i < a.length; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2 } return ab / Math.sqrt(aa * bb) })()
      row('chorus (BBD)', `${type}: delay range, LFO rate, L/R correlation`, `${f2(lo)}-${f2(hi)} ms, ${f2(rate, 3)} Hz, ${f2(corrLR)}`, `${want.min}-${want.max} ms ±0.1, ${want.rate} Hz ±1 %, ${want.stereo ? '-1 (antiphase)' : '+1 (mono)'}`,
        Math.abs(lo - want.min) < 0.1 && Math.abs(hi - want.max) < 0.1 && Math.abs(rate / want.rate - 1) < 0.01 && (want.stereo ? corrLR < -0.95 : corrLR > 0.95))
    })
  }
})
