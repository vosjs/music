// `formantshift`: a pitch shift for samples that keeps the formants (no "chipmunk" on a raised vocal), by
// time-domain pitch-synchronous overlap-add (TD-PSOLA; Moulines and Charpentier, "Pitch-synchronous waveform
// processing techniques for text-to-speech synthesis using diphones", Speech Communication 9, 1990), with the
// pitch read by the YIN difference function (de Cheveigné and Kawahara, JASA 111, 2002).
//
//  1. Pitch: the channel sum, low-passed and taken down to a quarter of the rate, is read every 5 ms over 40 ms
//     frames: the cumulative-mean-normalised difference, the first dip under 0.15 (else the deepest), refined by
//     a parabola. A frame is voiced when that dip is under 0.3 and the frame is within 50 dB of the loudest one;
//     the track is smoothed by a median of five.
//  2. Marks: through a voiced stretch, one mark per period on the largest peak of the low-passed signal near
//     where the period says the next one falls; elsewhere one every 10 ms.
//  3. Synthesis: output marks laid every period / ratio through voiced stretches (every 10 ms elsewhere), each
//     taking the input grain of the nearest input mark: two of its periods, Hann-windowed. The sum is divided by
//     the window sum where that exceeds 1, and the whole is levelled to the input's RMS (within 6 dB).
// The length stays; the pitch moves by `semitones` (clamped to +-12). Pure and deterministic: the same input
// gives the same output, bit for bit.

const clampSt = (st: number) => Math.max(-12, Math.min(12, st))

/** per-sample period (samples, 0 = unvoiced) of a mono signal */
export function pitchTrack(x: Float32Array, sr: number): { period: Float32Array; hop: number; f0: Float32Array } {
  // 4x decimation after two one-pole low-passes at ~sr/10
  const D = 4
  const a = Math.exp((-2 * Math.PI * (sr / 10)) / sr)
  const n = Math.floor(x.length / D)
  const y = new Float64Array(n)
  let s1 = 0, s2 = 0
  for (let i = 0, j = 0; i < x.length; i++) {
    s1 = (1 - a) * x[i] + a * s1
    s2 = (1 - a) * s1 + a * s2
    if (i % D === 0 && j < n) y[j++] = s2
  }
  const r = sr / D
  const hop = Math.max(1, Math.round(0.005 * r)), W = Math.round(0.04 * r)
  const tMin = Math.max(2, Math.floor(r / 1000)), tMax = Math.min(W - 1, Math.ceil(r / 70))
  const frames = Math.max(1, Math.floor(n / hop))
  const f0 = new Float32Array(frames), conf = new Float32Array(frames), en = new Float32Array(frames)
  const d = new Float64Array(tMax + 2)
  let top = 0
  for (let f = 0; f < frames; f++) {
    const c = f * hop
    let e = 0
    for (let i = 0; i < W && c + i < n; i++) e += y[c + i] * y[c + i]
    en[f] = e
    if (e > top) top = e
  }
  for (let f = 0; f < frames; f++) {
    const c = f * hop
    if (c + W + tMax >= n || en[f] < top * 1e-5) continue
    let run = 0
    d[0] = 1
    let best = -1, bestV = Infinity
    for (let t = 1; t <= tMax; t++) {
      let s = 0
      for (let i = 0; i < W; i++) { const q = y[c + i] - y[c + i + t]; s += q * q }
      run += s
      d[t] = run > 0 ? (s * t) / run : 1
    }
    for (let t = tMin; t < tMax; t++) {
      if (d[t] < 0.15 && d[t] <= d[t + 1]) { best = t; break }
      if (d[t] < bestV) { bestV = d[t]; best = t }
    }
    if (best < tMin) continue
    // parabolic refinement
    const l = d[best - 1], m = d[best], rr = d[best + 1] ?? m
    const den = l - 2 * m + rr
    const off = den !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (l - rr)) / den)) : 0
    conf[f] = d[best]
    if (d[best] < 0.3) f0[f] = r / (best + off)
  }
  // median of five over voiced frames
  const sm = new Float32Array(frames)
  for (let f = 0; f < frames; f++) {
    if (!(f0[f] > 0)) continue
    const w: number[] = []
    for (let k = -2; k <= 2; k++) if (f0[f + k] > 0) w.push(f0[f + k])
    w.sort((p, q) => p - q)
    sm[f] = w[w.length >> 1]
  }
  const period = new Float32Array(x.length)
  const fh = hop * D, mid = (W * D) / 2
  for (let i = 0; i < x.length; i++) {
    const f = Math.max(0, Math.min(frames - 1, Math.round((i - mid) / fh)))
    period[i] = sm[f] > 0 ? sr / sm[f] : 0
  }
  return { period, hop: fh, f0: sm }
}

/** analysis marks: [sample, period (0 = unvoiced)] */
function marks(x: Float32Array, sr: number, period: Float32Array): [number, number][] {
  // a low-passed copy (~1 kHz) to put marks on the period's main peak
  const a = Math.exp((-2 * Math.PI * 1000) / sr)
  const lp = new Float32Array(x.length)
  let s1 = 0, s2 = 0
  for (let i = 0; i < x.length; i++) { s1 = (1 - a) * x[i] + a * s1; s2 = (1 - a) * s1 + a * s2; lp[i] = s2 }
  const U = Math.round(0.01 * sr)
  const out: [number, number][] = []
  let i = 0
  while (i < x.length) {
    const P = period[i]
    if (P > 0) {
      // first mark of a voiced stretch: the largest peak in the coming period; then one period on, +-20 %
      const prev = out.length && out[out.length - 1][1] > 0 ? out[out.length - 1][0] : -1
      const lo = prev < 0 ? i : Math.round(prev + 0.8 * P), hi = prev < 0 ? Math.round(i + P) : Math.round(prev + 1.2 * P)
      let best = -1, bv = -Infinity
      for (let k = Math.max(0, lo); k <= Math.min(x.length - 1, hi); k++) if (lp[k] > bv) { bv = lp[k]; best = k }
      if (best < 0) break
      if (prev >= 0 && best <= prev) best = Math.round(prev + P)
      out.push([best, P])
      i = best + 1
      if (period[Math.min(x.length - 1, best + Math.round(P))] <= 0) i = best + Math.round(P)
    } else {
      out.push([i, 0])
      i += U
    }
  }
  return out
}

/** the channels shifted by `semitones` (formants kept, length kept) */
export function formantShift(chans: Float32Array[], sr: number, semitones: number): Float32Array[] {
  const st = clampSt(semitones)
  if (!Number.isFinite(st) || Math.abs(st) < 1e-6 || !chans.length) return chans.map((c) => c.slice())
  const ratio = 2 ** (st / 12)
  const len = chans[0].length
  const mono = new Float32Array(len)
  for (const c of chans) for (let i = 0; i < len; i++) mono[i] += c[i] / chans.length
  const { period } = pitchTrack(mono, sr)
  const am = marks(mono, sr, period)
  if (!am.length) return chans.map((c) => c.slice())
  const U = Math.round(0.01 * sr)
  const out = chans.map(() => new Float64Array(len))
  const wsum = new Float64Array(len)
  const winCache = new Map<number, Float64Array>()
  const win = (h: number) => {
    let w = winCache.get(h)
    if (!w) { w = new Float64Array(2 * h + 1); for (let k = 0; k <= 2 * h; k++) w[k] = 0.5 - 0.5 * Math.cos((Math.PI * k) / h); winCache.set(h, w) }
    return w
  }
  let ts = am[0][0], k = 0
  while (ts < len) {
    // the input mark nearest to this output time
    while (k + 1 < am.length && Math.abs(am[k + 1][0] - ts) <= Math.abs(am[k][0] - ts)) k++
    const [m, P] = am[k]
    const h = P > 0 ? Math.max(8, Math.round(P)) : U
    const w = win(h)
    const t = Math.round(ts)
    for (let j = -h; j <= h; j++) {
      const src = m + j, dst = t + j
      if (src < 0 || src >= len || dst < 0 || dst >= len) continue
      const g = w[j + h]
      for (let c = 0; c < chans.length; c++) out[c][dst] += chans[c][src] * g
      wsum[dst] += g
    }
    ts += P > 0 ? Math.max(1, P / ratio) : U
  }
  let ein = 0, eout = 0
  const res = out.map((y, c) => {
    const r = new Float32Array(len)
    for (let i = 0; i < len; i++) { r[i] = wsum[i] > 1 ? y[i] / wsum[i] : y[i]; ein += chans[c][i] * chans[c][i]; eout += r[i] * r[i] }
    return r
  })
  const g = eout > 0 ? Math.min(2, Math.max(0.5, Math.sqrt(ein / eout))) : 1
  if (g !== 1) for (const r of res) for (let i = 0; i < len; i++) r[i] *= g
  return res
}
