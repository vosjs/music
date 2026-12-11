// Measurements for comparing our voice engine with Strudel's renders (node side): WAV reading, level,
// envelopes, band levels, spectral centroid, stereo width. Used by scripts/voice-calibrate.ts and
// scripts/voice-compare.ts.
import { readFileSync } from 'node:fs'
import { kWeight, type Stereo } from '../master/loudness.ts'

export function readWav(path: string): { audio: Stereo; sampleRate: number } {
  const b = readFileSync(path)
  let i = 12, fmt = { tag: 1, ch: 2, sr: 48000, bits: 16 }
  while (i < b.length) {
    const id = b.toString('ascii', i, i + 4), size = b.readUInt32LE(i + 4)
    if (id === 'fmt ') fmt = { tag: b.readUInt16LE(i + 8), ch: b.readUInt16LE(i + 10), sr: b.readUInt32LE(i + 12), bits: b.readUInt16LE(i + 22) }
    if (id === 'data') {
      const n = Math.floor(size / (fmt.bits / 8) / fmt.ch)
      const L = new Float32Array(n), R = new Float32Array(n)
      const bps = fmt.bits / 8
      for (let k = 0; k < n; k++) {
        for (let c = 0; c < Math.min(2, fmt.ch); c++) {
          const o = i + 8 + (k * fmt.ch + c) * bps
          let x: number
          if (fmt.tag === 3) x = b.readFloatLE(o)
          else if (fmt.bits === 16) x = b.readInt16LE(o) / 32768
          else if (fmt.bits === 24) x = b.readIntLE(o, 3) / 8388608
          else x = b.readInt32LE(o) / 2147483648
          ;(c === 0 ? L : R)[k] = x
        }
        if (fmt.ch === 1) R[k] = L[k]
      }
      return { audio: [L, R], sampleRate: fmt.sr }
    }
    i += 8 + size + (size & 1)
  }
  throw new Error(`no data chunk in ${path}`)
}

export const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-10))

export function rms(x: Float32Array, a = 0, b = x.length): number {
  let s = 0
  for (let i = a; i < b; i++) s += x[i] * x[i]
  return Math.sqrt(s / Math.max(1, b - a))
}
export const mono = ([L, R]: Stereo) => { const m = new Float32Array(L.length); for (let i = 0; i < L.length; i++) m[i] = (L[i] + R[i]) / 2; return m }
export const levelDb = (a: Stereo, from = 0, to = a[0].length) => db(Math.sqrt((rms(a[0], from, to) ** 2 + rms(a[1], from, to) ** 2) / 2))
export const peakDb = (a: Stereo) => { let m = 0; for (const c of a) for (let i = 0; i < c.length; i++) m = Math.max(m, Math.abs(c[i])); return db(m) }

/** rms envelope in dB, windows of `win` seconds */
export function envelopeDb(a: Stereo, sr: number, win = 0.01): number[] {
  const m = mono(a), n = Math.round(win * sr), out: number[] = []
  for (let i = 0; i + n <= m.length; i += n) out.push(db(rms(m, i, i + n)))
  return out
}

/** stereo width: side/mid energy ratio in dB (-inf = mono) */
export function widthDb([L, R]: Stereo, from = 0, to = L.length): number {
  let mm = 0, ss = 0
  for (let i = from; i < to; i++) { const m = (L[i] + R[i]) / 2, s = (L[i] - R[i]) / 2; mm += m * m; ss += s * s }
  return 10 * Math.log10(Math.max(ss, 1e-20) / Math.max(mm, 1e-20))
}

// ---- spectra
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]] }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr
      }
    }
  }
}

/** averaged power spectrum (Hann, 4096) of a signal segment; returns power per bin */
export function powerSpectrum(x: Float32Array, from = 0, to = x.length, N = 4096): Float64Array {
  const ps = new Float64Array(N / 2 + 1)
  const w = new Float64Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N))
  let frames = 0
  for (let s = from; s + N <= to || (frames === 0 && s < to); s += N / 2) {
    const re = new Float64Array(N), im = new Float64Array(N)
    for (let i = 0; i < N; i++) re[i] = (x[s + i] ?? 0) * w[i]
    fft(re, im)
    for (let k = 0; k <= N / 2; k++) ps[k] += re[k] * re[k] + im[k] * im[k]
    frames++
  }
  for (let k = 0; k <= N / 2; k++) ps[k] /= Math.max(1, frames)
  return ps
}

export const BANDS: [number, number][] = [[20, 150], [150, 500], [500, 2000], [2000, 6000], [6000, 20000]]
export const BAND_NAMES = ['sub/bass', 'low-mid', 'mid', 'presence', 'air']

/** band levels in dB (energy per band) of a segment, mono */
export function bandLevels(a: Stereo, sr: number, from = 0, to = a[0].length, bands = BANDS): number[] {
  const m = mono(a)
  const N = 4096
  const ps = powerSpectrum(m, from, to, N)
  return bands.map(([lo, hi]) => {
    let s = 0
    for (let k = Math.ceil((lo * N) / sr); k <= Math.min(N / 2, Math.floor((hi * N) / sr)); k++) s += ps[k]
    return 10 * Math.log10(Math.max(s, 1e-20))
  })
}

/** spectral centroid (Hz) per window of `win` seconds (frames below -60 dB rel max are NaN) */
export function centroidTrack(a: Stereo, sr: number, win = 0.02): number[] {
  const m = mono(a), N = 2048, hop = Math.round(win * sr), out: number[] = []
  const env = envelopeDb(a, sr, win)
  const mx = Math.max(...env)
  for (let i = 0, f = 0; i + N <= m.length; i += hop, f++) {
    if ((env[f] ?? -200) < mx - 50) { out.push(NaN); continue }
    const ps = powerSpectrum(m, i, i + N, N)
    let s = 0, w = 0
    for (let k = 1; k <= N / 2; k++) { s += ps[k] * ((k * sr) / N); w += ps[k] }
    out.push(w > 0 ? s / w : NaN)
  }
  return out
}

/** dominant frequency (Hz) per window via spectral peak with parabolic interpolation */
export function pitchTrack(a: Stereo, sr: number, win = 0.01, N = 4096): number[] {
  const m = mono(a), hop = Math.round(win * sr), out: number[] = []
  const env = envelopeDb(a, sr, win)
  const mx = Math.max(...env)
  for (let i = 0, f = 0; i + N <= m.length; i += hop, f++) {
    if ((env[f] ?? -200) < mx - 40) { out.push(NaN); continue }
    const ps = powerSpectrum(m, i, i + N, N)
    let k = 2
    for (let j = 2; j < N / 2; j++) if (ps[j] > ps[k]) k = j
    const [y0, y1, y2] = [Math.log(ps[k - 1] + 1e-30), Math.log(ps[k] + 1e-30), Math.log(ps[k + 1] + 1e-30)]
    const d = (0.5 * (y0 - y2)) / (y0 - 2 * y1 + y2 || 1e-12)
    out.push(((k + d) * sr) / N)
  }
  return out
}

/** time (s) from the envelope's peak until it falls `drop` dB below it */
export function decayTime(env: number[], win: number, drop = 30, from = 0): number {
  let pk = from
  for (let i = from; i < env.length; i++) if (env[i] > env[pk]) pk = i
  for (let i = pk; i < env.length; i++) if (env[i] < env[pk] - drop) return (i - pk) * win
  return (env.length - pk) * win
}

/** K-weighted level (dB) of the loudest `win` seconds of a mono signal: the level measure for one-shot drum
 *  hits (scripts/build-drum-kits.ts levels layers with it, win 0.1; 0.4 = momentary-max loudness) */
export function shortLoud(x: Float32Array | Float64Array, sr: number, win = 0.1): number {
  const k = kWeight(Float32Array.from(x), sr)
  const w = Math.round(win * sr)
  let s = 0, best = 0
  for (let i = 0; i < k.length; i++) { s += k[i] * k[i]; if (i >= w) s -= k[i - w] * k[i - w]; if (s > best) best = s }
  return 10 * Math.log10(Math.max(best / Math.min(w, k.length), 1e-20))
}
