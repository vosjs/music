// Pure loudness math (ITU-R BS.1770-4), usable in Node and in the browser.

export type Stereo = [Float32Array, Float32Array]

function biquad(x: Float32Array, b: number[], a: number[]): Float32Array {
  const y = new Float32Array(x.length)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) {
    const v = (b[0] * x[i] + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2) / a[0]
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v
  }
  return y
}

export function kWeight(x: Float32Array, sr: number): Float32Array {
  // Stage 1: high shelf (+4 dB above ~1.7 kHz). Stage 2: RLB high-pass (~38 Hz).
  {
    const G = 3.999843853973347, f0 = 1681.974450955533, Q = 0.7071752369554196
    const A = 10 ** (G / 40), w0 = (2 * Math.PI * f0) / sr, al = Math.sin(w0) / (2 * Q), c = Math.cos(w0), sA = Math.sqrt(A)
    x = biquad(
      x,
      [A * (A + 1 + (A - 1) * c + 2 * sA * al), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - 2 * sA * al)],
      [A + 1 - (A - 1) * c + 2 * sA * al, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - 2 * sA * al],
    )
  }
  const f0 = 38.13547087602444, Q = 0.5003270373238773
  const w0 = (2 * Math.PI * f0) / sr, al = Math.sin(w0) / (2 * Q), c = Math.cos(w0)
  return biquad(x, [(1 + c) / 2, -(1 + c), (1 + c) / 2], [1 + al, -2 * c, 1 - al])
}

export function integratedLufs([l, r]: Stereo, sr: number): number {
  const kl = kWeight(l, sr), kr = kWeight(r, sr)
  const block = Math.round(0.4 * sr), hop = Math.round(0.1 * sr)
  const z: number[] = []
  for (let s = 0; s + block <= kl.length; s += hop) {
    let a = 0, b = 0
    for (let i = s; i < s + block; i++) { a += kl[i] * kl[i]; b += kr[i] * kr[i] }
    z.push((a + b) / block)
  }
  const lk = (p: number) => -0.691 + 10 * Math.log10(p)
  const abs = z.filter((p) => lk(p) > -70)
  if (abs.length === 0) return -Infinity
  const rel = lk(abs.reduce((s, p) => s + p, 0) / abs.length) - 10
  const gated = abs.filter((p) => lk(p) > rel)
  return lk(gated.reduce((s, p) => s + p, 0) / gated.length)
}

/** samples the 4x interpolator reads on each side of the gap it fills */
export const TAPS_SIDE = 12

/** The 4x interpolator (a Kaiser-windowed sinc, as BS.1770-4 Annex 2 asks for): what to multiply the 2 * TAPS_SIDE
 *  samples round a gap by for the sound a quarter, a half and three quarters of the way through it. Four points and
 *  a cubic, which stood here before, read a bright master 0.7 dB under what it plays at. */
export const TAPS: readonly (readonly number[])[] = [0.25, 0.5, 0.75].map((t) => {
  const bessel = (x: number) => { let sum = 1, term = 1; for (let k = 1; k < 30; k++) { term *= (x / (2 * k)) ** 2; sum += term } return sum }
  const row = Array.from({ length: 2 * TAPS_SIDE }, (_, k) => {
    const d = k - (TAPS_SIDE - 1) - t // from the point between the samples to sample k
    return (Math.sin(Math.PI * d) / (Math.PI * d)) * (bessel(5 * Math.sqrt(1 - (d / TAPS_SIDE) ** 2)) / bessel(5))
  })
  const sum = row.reduce((x, y) => x + y, 0)
  return row.map((x) => x / sum)
})
/** no point between samples can stand higher than this times the tallest sample it is made from */
const REACH = Math.max(...TAPS.map((row) => row.reduce((x, y) => x + Math.abs(y), 0)))
const BLOCK = 32

/** The level each sample reaches, or the gap after it, where that may be over `floor`; elsewhere the sample's own.
 *  `floor` is read again for every block, so a search for the tallest peak can raise it as it goes. */
export function eachPeak(x: Float32Array, floor: () => number, take: (i: number, level: number) => void) {
  const n = x.length, blocks = Math.ceil(n / BLOCK), tallest = new Float32Array(blocks + 2) // a silent block at each end
  for (let i = 0; i < n; i++) { const a = Math.abs(x[i]), b = ((i / BLOCK) | 0) + 1; if (a > tallest[b]) tallest[b] = a }
  for (let b = 0; b < blocks; b++) {
    const near = Math.max(tallest[b], tallest[b + 1], tallest[b + 2]) * REACH > floor()
    for (let i = b * BLOCK, end = Math.min(n, i + BLOCK); i < end; i++) {
      let a = Math.abs(x[i])
      if (near) {
        const first = i - TAPS_SIDE + 1, inside = first >= 0 && i + TAPS_SIDE < n
        for (const row of TAPS) {
          let v = 0
          if (inside) for (let k = 0; k < 2 * TAPS_SIDE; k++) v += row[k] * x[first + k]
          else for (let k = 0; k < 2 * TAPS_SIDE; k++) v += row[k] * (x[first + k] ?? 0)
          if (v > a) a = v
          else if (-v > a) a = -v
        }
      }
      take(i, a)
    }
  }
}

/** true peak, dBTP: the tallest point of the sound the samples describe, read at 4x (BS.1770-4 Annex 2) */
export function truePeakDb(ch: Stereo): number {
  let peak = 0
  for (const x of ch) eachPeak(x, () => peak, (_, a) => { if (a > peak) peak = a })
  return 20 * Math.log10(peak || 1e-9)
}

