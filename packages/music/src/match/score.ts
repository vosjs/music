// How far apart two sounds are, as a number a search can walk down: the mean difference in dB between their
// spectra over time, taken at three window lengths (an attack is read in the short one, a chord in the long
// one) after their levels are matched, with the shape of the level and the width beside it.
import type { Stereo } from '../master/loudness.ts'

const WINDOWS = [{ n: 1024, bands: 48 }, { n: 2048, bands: 80 }, { n: 8192, bands: 160 }] as const
/** the level envelope is read in steps of this many seconds */
const STEP = 0.005

export interface Fingerprint {
  /** per window length: bands x frames, dB */
  spectra: Float32Array[]
  level: Float32Array
  /** the side's share of the sound, 0 (mono) to 1 */
  width: number
  rmsDb: number
}
export interface Distance {
  /** what the search lowers */
  cost: number
  /** mean difference of the spectra, dB */
  tone: number
  /** mean difference of the level over time, dB */
  shape: number
  width: number
  /** what the second sound is turned by to stand at the first one's level, dB */
  gainDb: number
}

interface Plan { n: number; hann: Float64Array; cos: Float64Array; sin: Float64Array; rev: Uint32Array; bands: { from: number; weights: Float64Array }[] }
const plans = new Map<string, Plan>()
function planOf(n: number, bands: number, sampleRate: number): Plan {
  const key = `${n}/${bands}/${sampleRate}`
  const had = plans.get(key)
  if (had) return had
  const bits = Math.log2(n)
  const mel = (hz: number) => 2595 * Math.log10(1 + hz / 700), hz = (m: number) => 700 * (10 ** (m / 2595) - 1)
  const lo = mel(30), hi = mel(Math.min(17000, sampleRate / 2 - 100))
  const edge = Array.from({ length: bands + 2 }, (_, i) => (hz(lo + ((hi - lo) * i) / (bands + 1)) * n) / sampleRate)
  const plan: Plan = {
    n,
    hann: Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)),
    cos: Float64Array.from({ length: n / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / n)),
    sin: Float64Array.from({ length: n / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / n)),
    rev: Uint32Array.from({ length: n }, (_, i) => { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); return r }),
    bands: Array.from({ length: bands }, (_, b) => {
      const [a, c, d] = [edge[b], edge[b + 1], edge[b + 2]]
      const from = Math.ceil(a), w: number[] = []
      for (let k = from; k < d; k++) w.push(Math.max(0, Math.min((k - a) / (c - a), (d - k) / (d - c))))
      const sum = w.reduce((x, y) => x + y, 0)
      // a band narrower than a bin reads the bin nearest its middle
      return sum > 0 ? { from, weights: Float64Array.from(w, (x) => x / sum) } : { from: Math.round(c), weights: Float64Array.of(1) }
    }),
  }
  plans.set(key, plan)
  return plan
}

function fft(p: Plan, re: Float64Array, im: Float64Array) {
  const { n, cos, sin, rev } = p
  for (let i = 0; i < n; i++) {
    const j = rev[i]
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t }
  }
  for (let half = 1, step = n >> 1; half < n; half <<= 1, step >>= 1) {
    for (let k = 0; k < half; k++) {
      const wr = cos[k * step], wi = sin[k * step]
      for (let a = k; a < n; a += half << 1) {
        const b = a + half
        const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti
      }
    }
  }
}

/** the power spectra (n/2 + 1 bins) of two frames of real sound, from one transform */
function powers(p: Plan, x: Float32Array, a: number, b: number, re: Float64Array, im: Float64Array, A: Float64Array, B: Float64Array) {
  const { n, hann } = p
  for (let i = 0; i < n; i++) { re[i] = (x[a + i] ?? 0) * hann[i]; im[i] = (x[b + i] ?? 0) * hann[i] }
  fft(p, re, im)
  for (let k = 0; k <= n / 2; k++) {
    const m = (n - k) % n
    const ar = (re[k] + re[m]) / 2, ai = (im[k] - im[m]) / 2, br = (im[k] + im[m]) / 2, bi = (re[m] - re[k]) / 2
    A[k] = ar * ar + ai * ai; B[k] = br * br + bi * bi
  }
}

const dB = (power: number) => 10 * Math.log10(power + 1e-12)

export function fingerprint([L, R]: Stereo, sampleRate: number): Fingerprint {
  const len = L.length, mid = new Float32Array(len)
  let ss = 0, mm = 0
  for (let i = 0; i < len; i++) {
    mid[i] = (L[i] + R[i]) / 2
    ss += (L[i] - R[i]) ** 2; mm += (L[i] + R[i]) ** 2
  }
  const spectra = WINDOWS.map(({ n, bands }) => {
    const p = planOf(n, bands, sampleRate), hop = n / 2, frames = Math.ceil(len / hop) + 1
    const out = new Float32Array(bands * frames)
    const re = new Float64Array(n), im = new Float64Array(n), A = new Float64Array(n / 2 + 1), B = new Float64Array(n / 2 + 1)
    for (let f = 0; f < frames; f += 2) {
      powers(p, mid, f * hop - n / 2, (f + 1) * hop - n / 2, re, im, A, B)
      for (const [g, P] of [[f, A], [f + 1, B]] as const) {
        if (g >= frames) break
        p.bands.forEach((band, i) => {
          let s = 0
          for (let k = 0; k < band.weights.length; k++) s += band.weights[k] * P[band.from + k]
          out[g * bands + i] = dB(s)
        })
      }
    }
    return out
  })
  const w = Math.round(STEP * sampleRate), level = new Float32Array(Math.floor(len / w))
  for (let i = 0; i < level.length; i++) {
    let s = 0
    for (let k = i * w; k < (i + 1) * w; k++) s += L[k] * L[k] + R[k] * R[k]
    level[i] = dB(s / w / 2)
  }
  return { spectra, level, width: Math.sqrt(ss / (ss + mm + 1e-12)), rmsDb: dB((ss + mm) / 4 / Math.max(1, len)) }
}

/** the mean difference of two dB curves, over the places where either is within `heard` dB of the first's top */
function apart(a: Float32Array, b: Float32Array, gain: number, heard: number, floor: number): number {
  let top = -Infinity, sum = 0, n = 0
  for (const x of a) if (x > top) top = x
  for (let i = 0; i < a.length; i++) {
    const y = b[i] + gain
    if (Math.max(a[i], y) <= top - heard) continue
    sum += Math.abs(Math.max(a[i], top - floor) - Math.max(y, top - floor)); n++
  }
  return n ? sum / n : 0
}

/** a distance no sound is at: silence, or a patch that failed */
const FAR: Distance = { cost: 99, tone: 99, shape: 99, width: 1, gainDb: 0 }

/** How far `b` is from `a` (the sound wanted). Both are of the same length. */
export function distance(a: Fingerprint, b: Fingerprint): Distance {
  if (b.rmsDb < -90) return FAR
  const gainDb = a.rmsDb - b.rmsDb
  const tone = a.spectra.reduce((s, x, i) => s + apart(x, b.spectra[i], gainDb, 50, 60), 0) / a.spectra.length
  const shape = apart(a.level, b.level, gainDb, 45, 45)
  const width = Math.abs(a.width - b.width)
  const cost = tone + 0.4 * shape + 4 * width
  return Number.isFinite(cost) ? { cost, tone, shape, width, gainDb } : FAR
}

/** Where a tone distance stands. The same electric piano struck harder is about 4 dB away, two different
 *  instruments 15 to 19. Read to the tenth it is printed at. */
export function verdictOf(tone: number): 'close' | 'near' | 'poor' {
  const said = Math.round(tone * 10) / 10
  return said <= 5.5 ? 'close' : said <= 8 ? 'near' : 'poor'
}

/** The harmonics of a sound at `count` moments of it: per moment, the strength of each multiple of the notes
 *  sounding then, 0 to 1. `under` reads (and so plays) from an octave below, for a sound that has one there. */
export function harmonicsOf([L, R]: Stereo, sampleRate: number, notesAt: (t: number) => number[], end: number, count = 10, partials = 48): { frames: number[][]; under: boolean } {
  const n = 32768, read = 8192
  const p = planOf(n, 1, sampleRate), re = new Float64Array(n), im = new Float64Array(n), A = new Float64Array(n / 2 + 1), B = new Float64Array(n / 2 + 1)
  const mid = L.map((x, i) => (x + R[i]) / 2), hz = (m: number) => 440 * 2 ** ((m - 69) / 12), bin = sampleRate / n
  const spectrum = (from: number) => {
    const x = new Float32Array(n)
    for (let i = 0; i < read; i++) x[i + (n - read) / 2] = (mid[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / read))
    powers(p, x, 0, n, re, im, A, B)
    return A.map(Math.sqrt)
  }
  const near = (S: Float64Array, f: number) => {
    const c = Math.round(f / bin), w = Math.max(2, Math.round(0.02 * c))
    let m = 0
    for (let k = Math.max(0, c - w); k <= Math.min(S.length - 1, c + w); k++) m = Math.max(m, S[k])
    return m
  }
  const moments = Array.from({ length: count }, (_, i) => 0.02 + (i * Math.max(0, end - 0.02)) / Math.max(1, count - 1))
  const all = moments.map((t) => ({ notes: notesAt(t), S: spectrum(Math.max(0, Math.round(t * sampleRate) - read / 4)) }))
  // only a single note can be read for an octave under it: in a chord another note may be what is down there
  const single = all.every((m) => m.notes.length === 1)
  const under = single && all.filter((m) => near(m.S, hz(m.notes[0]) / 2) > 0.06 * m.S.reduce((x, y) => Math.max(x, y), 0)).length > count / 2
  const frames = all.map(({ notes, S }) => {
    const h = Array.from({ length: partials }, (_, k) => Math.max(...notes.map((m) => { const f = hz(under ? m - 12 : m) * (k + 1); return f < 17000 ? near(S, f) : 0 })))
    const top = Math.max(...h, 1e-9)
    return h.map((x) => Math.round((x / top) * 1000) / 1000)
  })
  return { frames, under }
}
