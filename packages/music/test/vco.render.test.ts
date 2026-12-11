// The analog-style oscillator (src/voice/worklets/vco.ts), measured on the real worklet in a browser:
//
// level      rms against the browser's own oscillator of the same type, and the saw's top harmonics
// alias      strongest inharmonic power and a masked noise-to-mask ratio, f0 from 55 Hz to 5 kHz
// sync       inharmonic lines in hard sync, at static ratios and in a slow sweep
// tzfm       through-zero FM stays finite and periodic
// drift      the statistics of the pitch drift
//
// Each measurement is a row held to its target (test/helpers/rows.ts). Level, alias and static sync have a
// stated target. The others were recorded as results with no pass line, and a row holds the engine to the
// result: the saw's harmonics within 0.2 dB of 1/k as printed, the slow sync sweep and through-zero FM
// under the -60 dB line of static sync, drift rms within 10 % of what is set and its correlation time
// within 20 % of 1/(2 pi rate).
//
// Not here: the references the bench printed beside its rows (a trivial oscillator, the browser's saw, a
// 4 s sync sweep that is not periodic within a frame) and the render cost per voice-second (a timing).
//
// Needs a browser. No sounds: the bench runs the worklet alone.
import { afterAll, describe, test } from 'vitest'
import { VCO_MODULE } from '../src/voice/worklets/vco.ts'
import { closeBrowser } from './helpers/render.ts'
import { printRows, row } from './helpers/rows.ts'
import { bh4, dB, lab, maskedThreshold, powerSpec, rmsOf } from './helpers/worklet-lab.ts'

/** the name the engine registers the oscillator processor under */
const PROCESSOR = 'accord-vco'
const SR = 48000

interface Run {
  wave?: string; ref?: OscillatorType; f: number; seconds: number; phase?: number; pw?: number
  ratio?: number; ratioTo?: number; sub?: number; drift?: number; driftRate?: number
  fm?: { rate: number; depth: number }; voices?: number; hp?: number
}
const BODY = `
  const r = arg
  const len = Math.round(r.seconds * ${SR})
  const ctx = new OfflineAudioContext(1, len, ${SR})
  await addModules(ctx)
  for (let v = 0; v < (r.voices || 1); v++) {
    let node, freq
    if (r.ref) {
      node = ctx.createOscillator(); node.type = r.ref; freq = node.frequency
      node.start(0)
    } else {
      node = new AudioWorkletNode(ctx, '${PROCESSOR}', { numberOfInputs: 0, outputChannelCount: [1], processorOptions: {
        wave: r.wave, t0: 0, end: 1e9, seed: 7 + v, phase: r.phase ?? 0, sync: r.ratio !== undefined,
        drift: r.drift || 0, driftRate: r.driftRate ?? 0.5, hp: r.hp ?? 5 } })
      freq = node.parameters.get('frequency')
      if (r.pw !== undefined) node.parameters.get('pw').value = r.pw
      if (r.sub) node.parameters.get('sub').value = r.sub
      if (r.ratio !== undefined) {
        const p = node.parameters.get('sync'); p.value = r.ratio
        if (r.ratioTo !== undefined) { p.setValueAtTime(r.ratio, 0); p.linearRampToValueAtTime(r.ratioTo, r.seconds) }
      }
    }
    freq.value = r.f * (1 + v * 0.0013)
    if (r.fm) {
      const m = ctx.createOscillator(); m.frequency.value = r.fm.rate
      const g = ctx.createGain(); g.gain.value = r.fm.depth; m.connect(g); g.connect(freq); m.start(0)
    }
    node.connect(ctx.destination)
  }
  const t = performance.now()
  const buf = await ctx.startRendering()
  return { out: [buf.getChannelData(0)], info: { ms: performance.now() - t } }
`
async function run(r: Run) { const { out, info } = await lab([VCO_MODULE], BODY, r); return { y: out[0], ms: info.ms as number } }

const fmt = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : String(x))

/** strongest and total inharmonic power (dB re the strongest harmonic) between 20 Hz and 20 kHz, and the masked
 *  NMR: max over inharmonic peaks of level minus the masked threshold (helpers/worklet-lab.ts) with the
 *  strongest harmonic at 80 dB SPL */
function inharmonic(p: Float64Array, f: number, N: number, guard = 8) {
  let ref = 0
  const harm: [number, number][] = []
  for (let h = 1; h * f < SR / 2; h++) ref = Math.max(ref, p[Math.round(((h * f) / SR) * N)])
  for (let h = 1; h * f < SR / 2; h++) harm.push([h * f, 10 * Math.log10(p[Math.round(((h * f) / SR) * N)] / ref + 1e-30)])
  let strongest = -300, total = 0, nmr = -300
  for (let b = Math.ceil((20 / SR) * N); b < (20000 / SR) * N; b++) {
    const fb = (b * SR) / N
    if (Math.abs(fb - Math.round(fb / f) * f) < guard * (SR / N)) continue
    if (!(p[b] >= p[b - 1] && p[b] >= p[b + 1])) continue
    const l = 10 * Math.log10(p[b] / ref + 1e-30)
    if (l < -160) continue
    strongest = Math.max(strongest, l)
    total += p[b] / ref
    nmr = Math.max(nmr, l - maskedThreshold(fb, harm))
  }
  return { strongest, total: 10 * Math.log10(total + 1e-30), nmr }
}

describe('analog-style oscillator', () => {
  afterAll(async () => {
    await closeBrowser()
    printRows('analog-style oscillator')
  })

  // ------------------------------------------------------------------------------------------ level
  test('level: as loud as the browser oscillator of the same type', async () => {
    for (const [wave, ref] of [['saw', 'sawtooth'], ['pulse', 'square'], ['tri', 'triangle']] as const) {
      const a = await run({ wave, f: 220, seconds: 2 }), b = await run({ ref, f: 220, seconds: 2 })
      const ra = rmsOf(a.y, SR / 2), rb = rmsOf(b.y, SR / 2)
      row('level', `${wave} re the browser's ${ref}, 220 Hz, 0.5-2 s`, `${fmt(dB(ra) - dB(rb))} dB (${fmt(dB(ra))} dBFS)`, '0 ±0.1 dB', Math.abs(dB(ra) - dB(rb)) < 0.1)
    }
  })

  test('level: the saw keeps its harmonics to 20 kHz', async () => {
    // saw harmonics re the ideal 1/k (f0 1 kHz)
    const N = 1 << 16, f = Math.round((1000 / SR) * N) * (SR / N)
    const hs = [1, 5, 10, 15, 18, 19, 20]
    const { y } = await run({ wave: 'saw', f, seconds: 2 })
    const p = powerSpec(y, N, y.length - N, bh4)
    const a1 = Math.sqrt(p[Math.round((f / SR) * N)])
    const dev = hs.map((h) => fmt(dB(Math.sqrt(p[Math.round(((h * f) / SR) * N)]) / a1) + dB(h), 2))
    row('level', `saw harmonics re 1/k at ${hs.map((h) => Math.round((h * f) / 100) / 10).join('/')} kHz`, dev.join(' / ') + ' dB', 'within 0.2 dB', dev.every((d) => Math.abs(Number(d)) <= 0.2))
  })

  // ------------------------------------------------------------------------------------------ alias
  // Lehtonen et al. (2012): aliases above f0 are inaudible if below 0/-19/-26/-27/-32/-41 dB at 415..3951 Hz
  const AUDIBLE: Record<number, number> = { 415: 0, 932: -19, 1480: -26, 2093: -27, 3136: -32, 3951: -41 }
  const SOURCES: [string, Run][] = [
    ['saw', { wave: 'saw', f: 0, seconds: 0 }], ['pulse .5', { wave: 'pulse', f: 0, seconds: 0 }],
    ['pulse .2', { wave: 'pulse', pw: 0.2, f: 0, seconds: 0 }], ['tri', { wave: 'tri', f: 0, seconds: 0 }],
    ['saw+sub', { wave: 'saw', sub: 0.7, f: 0, seconds: 0 }],
  ]
  for (const [name, base] of SOURCES) {
    test(`alias: ${name} stays under the masked threshold and the audibility thresholds`, async () => {
      const f0s = [55, 220, 415, 932, 1480, 2093, 3136, 3951, 4978]
      const N = 1 << 16
      const cells: string[] = [], over: string[] = []
      let mx = -300
      for (const f0 of f0s) {
        // f0 on an exact bin (the sub's f0/2 too) so harmonics are clean
        const f = 2 * Math.round((f0 / SR) * (N / 2)) * (SR / N)
        const y = (await run({ ...base, f, seconds: 1.6 })).y
        const p = powerSpec(y, N, y.length - N, bh4)
        const r = inharmonic(p, base.sub ? f / 2 : f, N)
        mx = Math.max(mx, r.nmr)
        cells.push(`${fmt(r.strongest, 0)}/${fmt(r.total, 0)}`)
        if (f0 in AUDIBLE && !(r.strongest < AUDIBLE[f0])) over.push(`${f0} Hz`)
      }
      row('alias', `${name}: max masked NMR over f0 ${f0s.join('/')} Hz`, `${fmt(mx, 1)} dB`, '< 0 dB (inaudible)', mx < 0)
      row('alias', `${name}: strongest/total inharmonic power re the strongest harmonic at those f0`, cells.join(' ') + ' dB', `strongest below ${Object.values(AUDIBLE).join('/')} dB at ${Object.keys(AUDIBLE).join('/')} Hz`, over.length === 0)
    })
  }

  // ------------------------------------------------------------------------------------------ sync
  // inharmonic lines (dB re the strongest harmonic of the master f0), static ratios
  for (const wave of ['saw', 'pulse', 'tri']) {
    test(`sync: hard sync at static ratios leaves no inharmonic line, ${wave}`, async () => {
      const N = 1 << 15
      for (const f0 of [110, 440, 1000]) {
        const f = Math.round((f0 / SR) * N) * (SR / N)
        const lines: number[] = []
        const ratios = [1.5, 2.37, 3.1, 4.73, 6.6, 8.9]
        for (const ratio of ratios) {
          const { y } = await run({ wave, f, seconds: 1, ratio })
          lines.push(inharmonic(powerSpec(y, N, y.length - N, bh4), f, N).strongest)
        }
        row('sync', `${wave}, master ${f0} Hz, ratios ${ratios.join('/')}: strongest inharmonic line`, lines.map((x) => fmt(x, 0)).join(' / ') + ' dB', '< -60 dB', lines.every((x) => x < -60))
      }
    })
  }

  // swept sync, ratio 1 -> 8 over 16 s, master 220 Hz, frames of 4096 (85 ms), hop 2048, from ratio 1.5: worst
  // inharmonic line outside +-4.5 bins of each harmonic. The sweep is slow because a fast one is not periodic
  // within a frame: its harmonics change level fast and spread.
  test('sync: a slow sweep of the ratio leaves no inharmonic line', async () => {
    const N2 = 4096, T = 16
    for (const wave of ['saw', 'pulse', 'tri']) {
      const f = Math.round((220 / SR) * N2) * (SR / N2)
      const { y } = await run({ wave, f, seconds: T, ratio: 1, ratioTo: 8 })
      const vals: [number, number][] = []
      for (let s0 = 4800; s0 + N2 < y.length; s0 += 2048) {
        const ratio = 1 + (7 * s0) / SR / T
        if (ratio >= 1.5) vals.push([inharmonic(powerSpec(y, N2, s0, bh4), f, N2, 4.5).strongest, ratio])
      }
      const worst = vals.reduce((m, v) => (v[0] > m[0] ? v : m), [-300, 0])
      const med = vals.map((v) => v[0]).sort((p, q) => p - q)[vals.length >> 1]
      row('sync', `${wave}, ratio 1 -> 8 over ${T} s, master 220 Hz: worst inharmonic line in a frame`, `${fmt(worst[0], 0)} dB at ratio ${fmt(worst[1], 2)} (median frame ${fmt(med, 0)} dB)`, '< -60 dB', worst[0] < -60)
    }
  })

  // ------------------------------------------------------------------------------------------ through-zero FM
  // 220 Hz, sine FM at 220 Hz with peak deviation 1.5 x f0 (the frequency goes negative): must stay finite and
  // periodic in 220 Hz (inharmonic lines re the strongest harmonic)
  test('tzfm: through-zero FM stays finite and periodic', async () => {
    const N = 1 << 15
    const f = Math.round((220 / SR) * N) * (SR / N)
    for (const wave of ['saw', 'pulse', 'tri']) {
      const { y } = await run({ wave, f, seconds: 2, fm: { rate: f, depth: 1.5 * f } })
      let nan = 0, pk = 0
      for (const v of y) { if (!Number.isFinite(v)) nan++; else pk = Math.max(pk, Math.abs(v)) }
      const r = inharmonic(powerSpec(y, N, y.length - N, bh4), f, N)
      row('tzfm', `${wave}, FM at f0 with peak deviation 1.5 f0`, `${nan} samples not finite, peak ${fmt(dB(pk), 1)} dBFS, strongest inharmonic ${fmt(r.strongest, 0)} dB (total ${fmt(r.total, 0)} dB)`, 'every sample finite, inharmonic lines < -60 dB', nan === 0 && r.strongest < -60)
    }
  })

  // ------------------------------------------------------------------------------------------ drift
  // tri 440 Hz, 20 s; pitch from interpolated upward zero crossings (cents)
  test('drift: rms as set, correlation time 1/(2 pi rate)', async () => {
    for (const [d, rate] of [[0, 0.5], [1, 0.5], [3, 0.5], [3, 5]]) {
      const { y } = await run({ wave: 'tri', f: 440, seconds: 20, drift: d, driftRate: rate, phase: 0.3 })
      const zc: number[] = []
      for (let i = SR / 10; i < y.length; i++) if (y[i - 1] < 0 && y[i] >= 0) zc.push(i - 1 + y[i - 1] / (y[i - 1] - y[i]))
      const c: number[] = []
      for (let i = 1; i < zc.length; i++) c.push(1200 * Math.log2(SR / (zc[i] - zc[i - 1]) / 440))
      const m = c.reduce((a, b) => a + b, 0) / c.length
      const sd = Math.sqrt(c.reduce((a, b) => a + (b - m) ** 2, 0) / c.length)
      // correlation time: first lag where the autocorrelation falls below 1/e
      let tau = NaN
      const v0 = c.reduce((a, b) => a + (b - m) ** 2, 0)
      for (let L = 1; L < c.length / 4; L++) {
        let s = 0
        for (let i = 0; i + L < c.length; i++) s += (c[i] - m) * (c[i + L] - m)
        if (s / v0 < 1 / Math.E) { tau = L / 440; break }
      }
      let j = 0
      for (let i = 1; i < c.length; i++) j += (c[i] - c[i - 1]) ** 2
      const jitter = Math.sqrt(j / (c.length - 1) / 2), wantTau = 1 / (2 * Math.PI * rate)
      const measured = `rms ${fmt(sd)} cents, correlation time ${fmt(tau, 3)} s, 1-cycle jitter ${fmt(jitter, 3)} cents`
      if (d === 0) row('drift', `vcodrift 0: no drift`, measured, 'rms 0.00 cents', sd < 0.005)
      else row('drift', `vcodrift ${d} cents at ${rate} Hz`, measured, `rms ${d} cents ±10 %, correlation time ${fmt(wantTau, 3)} s ±20 %`, Math.abs(sd / d - 1) < 0.1 && Math.abs(tau / wantTau - 1) < 0.2)
    }
  })
})
