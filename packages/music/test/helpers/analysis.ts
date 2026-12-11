// Signal measurements for the voice-core tests, all at 48 kHz: pitch from zero crossings, spectra and their
// peaks, spectral centroid, alias power, harmonic distortion, a 1 ms envelope, click energy, a line fit.
import type { Stereo } from '../../src/master/loudness.ts'

export const SR = 48000

/** seconds -> samples */
export const S = (t: number) => Math.round(t * SR)
export const monoOf = (a: Stereo) => { const m = new Float32Array(a[0].length); for (let i = 0; i < m.length; i++) m[i] = (a[0][i] + a[1][i]) / 2; return m }
export const rmsOf = (x: Float32Array, a: number, b: number) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)) }
export const dB = (x: number) => 20 * Math.log10(Math.max(1e-12, x))
export const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
export const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1)) }
export const f2 = (x: number, d = 2) => x.toFixed(d)

/** frequency from rising zero crossings with linear interpolation (pure tones) */
export function zcFreq(x: Float32Array, a: number, b: number): number {
  const cr: number[] = []
  for (let i = a + 1; i < b; i++) if (x[i - 1] < 0 && x[i] >= 0) cr.push(i - 1 + x[i - 1] / (x[i - 1] - x[i]))
  return cr.length < 2 ? NaN : ((cr.length - 1) * SR) / (cr[cr.length - 1] - cr[0])
}
/** in-place radix-2 FFT */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]] }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a)
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k]
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t
      }
    }
  }
}
/** Hann-windowed magnitude spectrum (power) of x[a .. a+N) */
export function spectrum(x: Float32Array, a: number, N: number): Float64Array {
  const re = new Float64Array(N), im = new Float64Array(N)
  for (let i = 0; i < N; i++) re[i] = (x[a + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N))
  fft(re, im)
  const p = new Float64Array(N / 2)
  for (let i = 0; i < N / 2; i++) p[i] = re[i] * re[i] + im[i] * im[i]
  return p
}
/** interpolated peak (Hz, power) of a spectrum near f within +-w Hz */
export function peakNear(p: Float64Array, N: number, f: number, w: number): [number, number] {
  const df = SR / N
  let best = Math.max(1, Math.round((f - w) / df))
  for (let k = best; k <= Math.min(p.length - 2, Math.round((f + w) / df)); k++) if (p[k] > p[best]) best = k
  const [l, c, r] = [Math.log(p[best - 1] + 1e-30), Math.log(p[best] + 1e-30), Math.log(p[best + 1] + 1e-30)]
  const d = (0.5 * (l - r)) / (l - 2 * c + r)
  return [(best + d) * df, Math.exp(c - 0.25 * (l - r) * d)]
}
/** spectral centroid (Hz) of x[a .. b) */
export const centroid = (x: Float32Array, a: number, b: number) => {
  const N = 4096, p = spectrum(x, a, Math.min(N, b - a) >= N ? N : 2048)
  let s = 0, w = 0
  for (let k = 1; k < p.length; k++) { s += p[k]; w += p[k] * k }
  return (w / s) * (SR / (p.length * 2))
}
/** power not within +-8 bins of a harmonic, re the fundamental, dB (4-term Blackman-Harris window, -92 dB sidelobes) */
export function aliasDb(x: Float32Array, a: number, f0: number) {
  const N = 16384, df = SR / N
  const re = new Float64Array(N), im = new Float64Array(N)
  for (let i = 0; i < N; i++) { const u = (2 * Math.PI * i) / N; re[i] = (x[a + i] ?? 0) * (0.35875 - 0.48829 * Math.cos(u) + 0.14128 * Math.cos(2 * u) - 0.01168 * Math.cos(3 * u)) }
  fft(re, im)
  const p = Array.from({ length: N / 2 }, (_, k) => re[k] * re[k] + im[k] * im[k])
  let fund = 0, alias = 0
  for (let k = 2; k < p.length; k++) {
    const h = (k * df) / f0, near = Math.abs(h - Math.round(h)) * f0 < 8 * df && Math.round(h) >= 1
    if (near && Math.round(h) === 1) fund += p[k]
    else if (!near) alias += p[k]
  }
  return dB(Math.sqrt(alias / fund))
}
/** total harmonic distortion (harmonics 2 to 10), per cent */
export function thd(x: Float32Array, a: number, f0: number) {
  const N = 16384, p = spectrum(x, a, N)
  const band = (f: number) => { let s = 0; const k0 = Math.round(f / (SR / N)); for (let k = k0 - 3; k <= k0 + 3; k++) s += p[k] ?? 0; return s }
  let h = 0
  for (let n = 2; n <= 10 && n * f0 < SR / 2; n++) h += band(n * f0)
  return 100 * Math.sqrt(h / band(f0))
}
/** envelope: rms in 1 ms windows x sqrt 2 (exact for a 1 kHz sine) */
export const env1ms = (x: Float32Array) => { const w = S(0.001), out: number[] = []; for (let i = 0; i + w <= x.length; i += w) out.push(rmsOf(x, i, i + w) * Math.SQRT2); return out }
/** energy above 6 kHz in [t0, t1] re the rms of the whole signal's loudest 100 ms (a 1 kHz sine has none: clicks) */
export function hfClickDb(x: Float32Array, t0: number, t1: number) {
  // 8th-order high-pass by four RBJ biquads at 6 kHz (the 1 kHz tone itself is < -120 dB)
  const y = Float64Array.from(x)
  for (let pass = 0; pass < 4; pass++) {
    const w = (2 * Math.PI * 6000) / SR, al = Math.sin(w) / (2 * Math.SQRT1_2), c = Math.cos(w)
    const b0 = (1 + c) / 2, b1 = -(1 + c), b2 = (1 + c) / 2, a0 = 1 + al, a1 = -2 * c, a2 = 1 - al
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0
    for (let i = 0; i < y.length; i++) { const xi = y[i], yi = (b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = xi; y2 = y1; y1 = yi; y[i] = yi }
  }
  let hf = 0
  for (let i = S(t0); i < S(t1); i++) hf += y[i] * y[i]
  let ref = 0
  for (let i = 0; i + S(0.1) < x.length; i += S(0.05)) ref = Math.max(ref, rmsOf(x, i, i + S(0.1)))
  return dB(Math.sqrt(hf / (S(t1) - S(t0))) / ref)
}
/** least squares slope and r^2 of y on x */
export function linfit(xs: number[], ys: number[]) {
  const mx = mean(xs), my = mean(ys)
  let sxy = 0, sxx = 0, syy = 0
  for (let i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2 }
  return { slope: sxy / sxx, r2: (sxy * sxy) / (sxx * syy) }
}
