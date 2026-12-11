// The analog-model filters (src/voice/worklets/vcf.ts), measured on the real worklet in a browser:
//
// (a) small-signal magnitude against the analog H(s)
// (b) self-oscillation: pitch against the cutoff, and the resonance where it starts
// (c) passband loss against the feedback k, with rescomp 0 and 1
// (d) distortion and resonance against input level
// (e) stability under audio-rate cutoff modulation at full resonance and drive, 60 s
// (f) aliasing at full drive, as a masked noise-to-mask ratio
//
// Each measurement is a row held to its target (test/helpers/rows.ts). (a), (b) pitch and (f) have a
// stated target. The others were recorded as results with no pass line, and a row holds the engine to the
// result: (b) onset within 0.001 of res 1, (c) within 0.02 dB, (d) distortion rising and the resonant peak
// falling with level, (e) no sample that is not finite and no peak above full scale.
//
// Rows in MISSES miss their target and are known to: the same numbers were measured when the filters were
// written. They are asserted the other way round, so a change that moves one is seen.
//
// Not here: the render cost per voice-second (a timing, with no target) and the table that tunes
// self-oscillation above res 1 (a generator, not a check).
//
// Needs a browser. No sounds: the bench runs the worklet alone.
import { afterAll, describe, test } from 'vitest'
import { VCF_MODULE, vcfOversample } from '../src/voice/worklets/vcf.ts'
import { closeBrowser } from './helpers/render.ts'
import { printRows, row } from './helpers/rows.ts'
import { bh4, cents, dB, lab, maskedThreshold, peakFreq, powerSpec, rmsOf, spectrum } from './helpers/worklet-lab.ts'

/** the name the engine registers the filter processor under */
const PROCESSOR = 'accord-vcf'
const MODELS = ['ladder', 'ota', 'diode', 'svf', 'skf']
const SR = 48000
const LAT = 27 // half-band latency in base samples (2M - 1, M = 14)
const KMAX: Record<string, number> = { ladder: 4, ota: 4, diode: 18.388, svf: 1, skf: 2 }

/** rows known to miss their target, with what was measured when the filters were written */
const WARP = 'the 2x bilinear transform warps the response above a 5 kHz cutoff'
const MISSES: Record<string, string> = {
  'a ladder 5000 0': `${WARP}: 0.96 dB`, 'a ladder 5000 0.5': `${WARP}: 1.17 dB`,
  'a ota 5000 0': `${WARP}: 0.96 dB`, 'a ota 5000 0.5': `${WARP}: 1.17 dB`,
  'a diode 5000 0.5': `${WARP}: 1.07 dB`,
  'a svf 5000 0': `${WARP}: 2.23 dB`, 'a svf 5000 0.5': `${WARP}: 2.43 dB`, 'a svf 5000 0.9': `${WARP}: 1.17 dB`,
  'a skf 5000 0': `${WARP}: 2.23 dB`, 'a skf 5000 0.5': `${WARP}: 2.43 dB`, 'a skf 5000 0.9': `${WARP}: 1.17 dB`,
  'a svf-bp 2000': 'the same warp on the band-pass skirt at 2 kHz: 1.26 dB',
  'b diode 8000': 'the diode model self-oscillates 13.1 cents sharp at 8 kHz',
  'c diode 0 comp0': 'the diode model sits 0.26 dB under unity at k = 0', 'c diode 0 comp1': 'the diode model sits 0.26 dB under unity at k = 0',
  'f ladder 0': 'square-wave clipping at 0 dBFS and full drive: NMR +9.9 dB', 'f svf 0': 'square-wave clipping at 0 dBFS and full drive: NMR +12.7 dB', 'f skf 0': 'square-wave clipping at 0 dBFS and full drive: NMR +15.0 dB',
}
const known = (key: string) => (key in MISSES ? { miss: MISSES[key] } : undefined)

/** one page run: `voices` filters, each fed by `input`, with constant or modulated cutoff; returns channel 0 */
interface Run {
  model: string; type?: string; fc: number; res: number; drive?: number; rescomp?: number; morph?: number
  input: 'impulse' | 'sine' | 'saw' | 'silence' | 'kick'; amp: number; freq?: number; seconds: number
  fm?: { rate: number; depth: number }; voices?: number; biquad?: boolean; os?: number
}
const BODY = `
  const r = arg
  const len = Math.round(r.seconds * ${SR})
  const ctx = new OfflineAudioContext(1, len, ${SR})
  await addModules(ctx)
  const voices = r.voices || 1
  for (let v = 0; v < voices; v++) {
    let src
    if (r.input === 'impulse' || r.input === 'kick') {
      const b = ctx.createBuffer(1, len, ${SR}); b.getChannelData(0)[r.input === 'kick' ? 100 : 0] = r.amp
      src = ctx.createBufferSource(); src.buffer = b
    } else if (r.input === 'silence') {
      src = ctx.createConstantSource(); src.offset.value = 0
    } else {
      const o = ctx.createOscillator(); o.type = r.input === 'saw' ? 'sawtooth' : 'sine'; o.frequency.value = r.freq * (1 + v * 0.0013)
      const g = ctx.createGain(); g.gain.value = r.amp; o.connect(g); src = { connect: (n) => g.connect(n), start: (t) => o.start(t) }
    }
    let node, cutoff
    if (r.biquad) {
      const a = ctx.createBiquadFilter(), b = ctx.createBiquadFilter(); a.type = b.type = 'lowpass'; a.Q.value = b.Q.value = 6
      a.connect(b); node = { input: a, output: b }; cutoff = [a.frequency, b.frequency]
      for (const c of cutoff) c.value = r.fc
    } else {
      const w = new AudioWorkletNode(ctx, '${PROCESSOR}', { outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit',
        processorOptions: { model: r.model, type: r.type || 'lp', t0: 0, end: 1e9, seed: 1 + v, noise: r.input === 'impulse' ? 0 : 1e-6, os: r.os } })
      w.parameters.get('cutoff').value = r.fc
      w.parameters.get('res').value = r.res
      w.parameters.get('drive').value = r.drive || 0
      w.parameters.get('rescomp').value = r.rescomp ?? 0
      w.parameters.get('morph').value = r.morph || 0
      node = { input: w, output: w }; cutoff = [w.parameters.get('cutoff')]
    }
    if (r.fm) {
      const m = ctx.createOscillator(); m.frequency.value = r.fm.rate
      const mg = ctx.createGain(); mg.gain.value = r.fm.depth; m.connect(mg); for (const c of cutoff) mg.connect(c); m.start(0)
    }
    src.connect(node.input); node.output.connect(ctx.destination)
    src.start(0)
  }
  const t = performance.now()
  const out = await ctx.startRendering()
  return { out: [out.getChannelData(0)], info: { ms: performance.now() - t } }
`
async function run(r: Run) {
  r = { ...r, os: vcfOversample(r.drive ?? 0) }
  const res = await lab([VCF_MODULE], BODY, r)
  return { y: res.out[0], ms: res.info.ms as number }
}

type C = [number, number]
const cmul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]
const cinv = (a: C): C => { const d = a[0] * a[0] + a[1] * a[1]; return [a[0] / d, -a[1] / d] }
/** analog H(j w), w = f / fc; k = model feedback (svf: res) */
function analogH(model: string, w: number, k: number, type = 'lp'): C {
  if (model === 'ladder' || model === 'ota') { const p: C = [1, w]; const p4 = cmul(cmul(p, p), cmul(p, p)); return cinv([p4[0] + k, p4[1]]) }
  if (model === 'diode') { const s = w * Math.sqrt(10 / 7); return cinv([s ** 4 - 15 * s * s + 1 + k, -7 * s ** 3 + 10 * s]) }
  const d = model === 'svf' ? 2 - 2 * k : 2 - k
  const den = cinv([1 - w * w, d * w])
  if (type === 'hp') return cmul([-w * w, 0], den)
  if (type === 'bp') return cmul([0, d * w], den)
  if (type === 'notch') return cmul([1 - w * w, 0], den)
  return den
}
const kOf = (model: string, res: number) => (model === 'svf' ? res : res * KMAX[model])
const fmt = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : String(x))

describe('analog-model filters', () => {
  afterAll(async () => {
    await closeBrowser()
    printRows('analog-model filters')
  })

  // ------------------------------------------------------------------------------------------ (a)
  // max |error| in dB (and phase, degrees) where |H| >= -30 dB re peak, and max dB error over f <= 0.4 fs
  // where |H| >= -60 dB; impulse at -60 dBFS, rescomp 0, drive 0
  for (const model of MODELS) {
    test(`(a) small-signal response against the analog H(s): ${model}`, async () => {
      const N = 1 << 16
      for (const fc of [100, 1000, 5000]) for (const res of [0, 0.5, 0.9]) {
        const amp = 1e-3
        const { y } = await run({ model, fc, res, input: 'impulse', amp, seconds: N / SR })
        const { re, im } = spectrum(y, N)
        const k = kOf(model, res)
        let peak = 0
        for (let b = 1; b < N / 2; b++) { const f = (b * SR) / N; const h = analogH(model, f / fc, k); peak = Math.max(peak, Math.hypot(h[0], h[1])) }
        let e30 = 0, e60 = 0, p30 = 0
        for (let b = 1; b < N / 2; b++) {
          const f = (b * SR) / N
          if (f > 0.4 * SR) break
          const h = analogH(model, f / fc, k)
          const ha = Math.hypot(h[0], h[1])
          // measured, latency removed
          const ph = (-2 * Math.PI * b * LAT) / N
          const m = cmul([re[b] / amp, im[b] / amp], [Math.cos(-ph), Math.sin(-ph)])
          const hm = Math.hypot(m[0], m[1])
          const err = Math.abs(dB(hm) - dB(ha))
          if (ha >= peak * 10 ** (-30 / 20)) {
            e30 = Math.max(e30, err)
            let dp = (Math.atan2(m[1], m[0]) - Math.atan2(h[1], h[0])) * (180 / Math.PI)
            dp = ((dp + 540) % 360) - 180
            p30 = Math.max(p30, Math.abs(dp))
          }
          if (ha >= peak * 1e-3) e60 = Math.max(e60, err)
        }
        row('(a) response', `${model}, fc ${fc} Hz, res ${res}: max |error| where |H| >= -30 dB re peak`, `${fmt(e30)} dB (phase ${fmt(p30, 1)} deg; ${fmt(e60)} dB down to -60 dB)`, '0.5 dB', e30 <= 0.5, known(`a ${model} ${fc} ${res}`))
      }
    })
  }

  test('(a) small-signal response against the analog H(s): the high-pass and band-pass stages and the notch', async () => {
    // high-pass / band-pass stages (svf core) and the svf morph at its notch
    const N = 1 << 16
    for (const [type, morph] of [['hp', 0], ['bp', 0], ['notch', 0.5]] as [string, number][]) for (const fc of [200, 2000]) {
      const amp = 1e-3, res = 0.5
      const { y } = await run({ model: 'svf', type: type === 'notch' ? 'lp' : type, morph, fc, res, input: 'impulse', amp, seconds: N / SR })
      const { re, im } = spectrum(y, N)
      let e30 = 0, peak = 0
      for (let b = 1; b < N / 2; b++) { const h = analogH('svf', (b * SR) / N / fc, res, type); peak = Math.max(peak, Math.hypot(h[0], h[1])) }
      for (let b = 1; (b * SR) / N <= 0.4 * SR; b++) {
        const h = analogH('svf', (b * SR) / N / fc, res, type), ha = Math.hypot(h[0], h[1])
        const ph = (-2 * Math.PI * b * LAT) / N
        const m = cmul([re[b] / amp, im[b] / amp], [Math.cos(-ph), Math.sin(-ph)])
        if (ha >= peak * 10 ** (-30 / 20)) e30 = Math.max(e30, Math.abs(dB(Math.hypot(m[0], m[1])) - dB(ha)))
      }
      row('(a) response', `svf-${type}, fc ${fc} Hz, res ${res}: max |error| where |H| >= -30 dB re peak`, `${fmt(e30)} dB`, '0.5 dB', e30 <= 0.5, known(`a svf-${type} ${fc}`))
    }
  })

  // ------------------------------------------------------------------------------------------ (b)
  // pitch error (cents) against the cutoff at res 1.05 (a small kick starts it)
  for (const model of MODELS) {
    test(`(b) self-oscillation is in tune with the cutoff: ${model}`, async () => {
      for (const fc of [100, 250, 500, 1000, 2000, 4000, 8000]) {
        const { y } = await run({ model, fc, res: 1.05, input: 'kick', amp: 0.05, seconds: 3 })
        const from = y.length - (1 << 16)
        const { f } = peakFreq(y, SR, fc * 0.7, fc * 1.4, from)
        const c = cents(f, fc)
        row('(b) self-oscillation', `${model}: pitch at res 1.05, cutoff ${fc} Hz`, `${fmt(c, 1)} cents (level ${fmt(dB(rmsOf(y, from, y.length) * Math.SQRT2), 1)} dBFS)`, 'within 5 cents', Math.abs(c) <= 5, known(`b ${model} ${fc}`))
      }
    })
  }

  // onset res: where the decay rate of a kicked ringing crosses 0 dB/s (1.00 = k 4 ladder/ota, 2 skf, 18.39 diode)
  test('(b) self-oscillation starts at res 1', async () => {
    for (const model of MODELS) {
      // decay rate (dB/s) of the ringing after a small kick, fit between 50 and 250 ms
      const rate = async (res: number) => {
        const { y } = await run({ model, fc: 1000, res, input: 'kick', amp: 1e-3, seconds: 0.3 })
        const seg = (a: number, b: number) => dB(rmsOf(y, Math.round(a * SR), Math.round(b * SR)))
        return (seg(0.23, 0.25) - seg(0.05, 0.07)) / 0.18
      }
      let lo = 0.9, hi = 1.1, rlo = await rate(lo), rhi = await rate(hi)
      for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2, rm = await rate(m); if (rm < 0) { lo = m; rlo = rm } else { hi = m; rhi = rm } }
      const on = lo + ((hi - lo) * -rlo) / (rhi - rlo)
      row('(b) self-oscillation', `${model}: onset res`, `${fmt(on, 4)}${model === 'svf' ? '' : ` (k ${fmt(on * KMAX[model], 3)})`}`, `1 ±0.001${model === 'svf' ? '' : ` (k ${KMAX[model]})`}`, Math.abs(on - 1) < 0.001)
    }
  })

  // ------------------------------------------------------------------------------------------ (c)
  // passband (50 Hz sine, fc 2 kHz, -40 dBFS) gain against k: rescomp 0 against 20 log 1/(1+k); rescomp 1 against 0 dB
  for (const model of MODELS.filter((m) => m !== 'svf' && m !== 'skf')) {
    test(`(c) resonance costs the passband 1/(1+k), and rescomp gives it back: ${model}`, async () => {
      for (const res of [0, 0.25, 0.5, 0.75, 0.95]) {
        const k = kOf(model, res)
        const g = async (rescomp: number) => {
          const { y } = await run({ model, fc: 2000, res, rescomp, input: 'sine', amp: 0.01, freq: 50, seconds: 1 })
          return dB(rmsOf(y, SR / 2, SR) / (0.01 / Math.SQRT2))
        }
        const want = dB(1 / (1 + k)), g0 = await g(0), g1 = await g(1)
        row('(c) passband', `${model}, res ${res} (k ${fmt(k, 2)}), rescomp 0: gain at 50 Hz`, `${fmt(g0)} dB`, `${fmt(want)} dB ±0.02`, Math.abs(g0 - want) < 0.02, known(`c ${model} ${res} comp0`))
        row('(c) passband', `${model}, res ${res} (k ${fmt(k, 2)}), rescomp 1: gain at 50 Hz`, `${fmt(g1)} dB`, '0 dB ±0.02', Math.abs(g1) < 0.02, known(`c ${model} ${res} comp1`))
      }
    })
  }

  // ------------------------------------------------------------------------------------------ (d)
  // fc 1 kHz, res 0.7, drive 0, rescomp 0.5: THD of a 110 Hz sine (harmonics 2-10, %), and resonance gain at fc
  // (sine at fc, output re input, dB) as the input rises from -30 to +6 dBFS
  for (const model of MODELS) {
    test(`(d) a louder input distorts more and resonates less: ${model}`, async () => {
      const lv = [-30, -18, -12, -6, 0, 6]
      const thd: number[] = [], rg: number[] = []
      for (const l of lv) {
        const amp = 10 ** (l / 20)
        const a = await run({ model, fc: 1000, res: 0.7, rescomp: 0.5, input: 'sine', amp, freq: 109.375, seconds: 1.5 })
        const N = 1 << 15, p = powerSpec(a.y, N, a.y.length - N)
        const bin = (f: number) => { const b = Math.round((f / SR) * N); let s = 0; for (let k = b - 3; k <= b + 3; k++) s += p[k]; return s }
        let h = 0
        for (let n = 2; n <= 10; n++) h += bin(109.375 * n)
        thd.push(100 * Math.sqrt(h / bin(109.375)))
        const b = await run({ model, fc: 1000, res: 0.7, rescomp: 0.5, input: 'sine', amp, freq: 1000, seconds: 0.6 })
        rg.push(dB(rmsOf(b.y, SR * 0.4, SR * 0.6) / (amp / Math.SQRT2)))
      }
      row('(d) level', `${model}: THD of a 110 Hz sine at ${lv.join('/')} dBFS`, thd.map((x) => fmt(x, 2)).join(' / ') + ' %', 'rises with level', thd.every((x, i) => i === 0 || x > thd[i - 1]))
      row('(d) level', `${model}: resonance gain at fc at ${lv.join('/')} dBFS`, rg.map((x) => fmt(x, 1)).join(' / ') + ' dB', 'falls with level (the peak compresses)', rg.every((x, i) => i === 0 || x < rg[i - 1]))
    })
  }

  // ------------------------------------------------------------------------------------------ (e)
  // 0 dBFS 110 Hz saw, res 1.5, drive 1, cutoff 2 kHz +- 1.9 kHz modulated at 1.5 kHz, 60 s
  for (const model of MODELS) {
    test(`(e) stays finite and bounded under audio-rate cutoff modulation: ${model}`, async () => {
      const { y } = await run({ model, fc: 2000, res: 1.5, drive: 1, input: 'saw', amp: 1, freq: 110, seconds: 60, fm: { rate: 1500, depth: 1900 } })
      let nan = 0, pk = 0
      for (let i = 0; i < y.length; i++) { if (!Number.isFinite(y[i])) nan++; else pk = Math.max(pk, Math.abs(y[i])) }
      row('(e) stability', `${model}: 60 s, res 1.5, drive 1, cutoff modulated at 1.5 kHz`, `${nan} samples not finite, peak ${fmt(dB(pk), 1)} dBFS, rms ${fmt(dB(rmsOf(y)), 1)} dBFS`, 'every sample finite, peak under 0 dBFS', nan === 0 && pk < 1)
    })
  }

  // ------------------------------------------------------------------------------------------ (f)
  // full drive (drive 1 = +30 dB in), res 0.5, fc 12 kHz, sine at f0. NMR (dB) = max over aliases of alias
  // level minus the masked threshold (helpers/worklet-lab.ts) with the fundamental played at 80 dB SPL;
  // NMR < 0 = inaudible
  for (const model of MODELS) {
    test(`(f) aliasing at full drive stays under the masked threshold: ${model}`, async () => {
      const f0s = [415, 932, 1480, 2093, 3136, 3951]
      for (const inDb of [0, -12]) {
        const cells: string[] = []
        let nmrMax = -Infinity
        for (const f0 of f0s) {
          // f0 on an exact bin so harmonics are clean
          const N = 1 << 16
          const f = Math.round((f0 / SR) * N) * (SR / N)
          const { y } = await run({ model, fc: 12000, res: 0.5, drive: 1, input: 'sine', amp: 10 ** (inDb / 20), freq: f, seconds: 2.5 })
          const p = powerSpec(y, N, y.length - N, bh4)
          const fund = p[Math.round((f / SR) * N)]
          const harm: [number, number][] = []
          for (let h = 1; h * f < SR / 2; h++) harm.push([h * f, 10 * Math.log10(p[Math.round((h * f / SR) * N)] / fund + 1e-30)])
          let strongest = -300, total = 0, nmr = -300
          for (let b = Math.ceil((20 / SR) * N); b < (20000 / SR) * N; b++) {
            const fb = (b * SR) / N
            const nearest = Math.round(fb / f)
            if (Math.abs(fb - nearest * f) < 8 * (SR / N)) continue // harmonic (+ window main lobe)
            // local peak only
            if (!(p[b] >= p[b - 1] && p[b] >= p[b + 1])) continue
            const l = 10 * Math.log10(p[b] / fund + 1e-30)
            if (l < -140) continue
            strongest = Math.max(strongest, l)
            total += p[b] / fund
            nmr = Math.max(nmr, l - maskedThreshold(fb, harm))
          }
          nmrMax = Math.max(nmrMax, nmr)
          cells.push(`${fmt(strongest, 0)}/${fmt(10 * Math.log10(total + 1e-30), 0)}`)
        }
        row('(f) aliasing', `${model}, sine at ${inDb} dBFS: max NMR over f0 ${f0s.join('/')} Hz`, `${fmt(nmrMax, 1)} dB (strongest/total alias, dBc: ${cells.join(' ')})`, '< 0 dB (inaudible)', nmrMax < 0, known(`f ${model} ${inDb}`))
      }
    })
  }
})
