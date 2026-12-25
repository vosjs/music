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

/** 4x oversampled peak via Catmull-Rom interpolation: a cheap true-peak estimate (dBTP). */
export function truePeakDb(ch: Stereo): number {
  let peak = 0
  for (const x of ch) {
    // Cubic windows leave out the first sample and the last two, including
    // every sample of a very short render. The limiter needs those peaks too.
    if (x.length) peak = Math.max(peak, Math.abs(x[0]), Math.abs(x[x.length - 1]))
    if (x.length > 1) peak = Math.max(peak, Math.abs(x[x.length - 2]))
    for (let i = 1; i < x.length - 2; i++) {
      const p0 = x[i - 1], p1 = x[i], p2 = x[i + 1], p3 = x[i + 2]
      for (const t of [0, 0.25, 0.5, 0.75]) {
        const v = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t)
        const a = Math.abs(v)
        if (a > peak) peak = a
      }
    }
  }
  return 20 * Math.log10(peak || 1e-9)
}

