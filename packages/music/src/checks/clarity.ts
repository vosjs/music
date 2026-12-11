// The clarity of a render, checked: five measures of how clear a mix is (how wet, how thick in the low mids,
// how crisp the drums, how clean between the hits, how wide), then its loudness and its true peak, each
// reported as a row with its number, what it is held to, and a reason in words.
//
// The measures and their thresholds come from the research this engine was built in: the producers' rule
// was "clarity over murk", and these are the numbers of the takes their listener called clear. SOURCES names
// where each one comes from. They are advice: a row that fails is something to look at, never a reason to
// stop a render, and a piece dried out just to pass them reads as dead.
//
// Pure: audio buffers and events in, rows out. No file access, no audio context.
//
// What each measure needs:
//   the mix (the finished master)                 200-500 Hz share, 4-16 kHz floor, L/R correlation,
//                                                  loudness, true peak
//   the drums stem                                 drum crest
//   the returns and the mix they were taken from   reverb return (with the events, for the onsets)
// renderStems (src/node/stems.ts) gives all of them. A measure with nothing to read is a row marked n/a.

import { integratedLufs, truePeakDb, type Stereo } from '../master/loudness.ts'

export type ClarityRow = {
  item: string
  /** the number the row is judged by (null: not measured) */
  value: number | null
  measured: string
  target: string
  /** where the measure and its threshold come from */
  source: string
  result: 'PASS' | 'FAIL' | 'n/a'
  /** why, in words: what the number says and, on a fail, where to look */
  reason: string
}
export type ClarityReport = { seconds: number; sampleRate: number; genre: StockGroup | null; rows: ClarityRow[] }

// ------------------------------------------------------------------ reference numbers

/** the mood groups of the stock library the thresholds were measured on */
export type StockGroup = 'upbeat' | 'chill' | 'groove' | 'cinematic' | 'minimal'
export const STOCK_GROUPS: StockGroup[] = ['upbeat', 'chill', 'groove', 'cinematic', 'minimal']

/** Where each definition and threshold comes from: the documents and measurement scripts of the research
 *  this engine was built in. */
export const SOURCES = {
  playbook: 'producer playbook, clarity checks (set on the takes called clear)',
  brief: 'the take-3 brief of the clarity round: the five measures',
  returns: "producers' revdiff.py: the mix minus a render with every return shut, 500 Hz to 8 kHz, stronger half of the onsets",
  frames: "producers' clarity.py: 2048-point Hann frames, hop 512",
  crest: "producers' clarity.py: peak over RMS of the 100 ms after each drum hit (their stem was separated from the master by a model; the true stem reads within about 1.2 dB of it)",
  lowmid: "the 60 stock tracks measured with the producers' script, first 48 s of each, mono",
  targets: 'targets.json of the stock analysis (60 tracks at -16 LUFS): one-sided at the stock P95',
  loudness: 'handover notes, formats: -16 LUFS (range -18 to -15) and -1 dBTP for a library aimed at video',
} as const

/** The 200-500 Hz share of energy of the stock tracks of each group, in percent: the median over every
 *  track of the group (what a piece is held to), how many tracks, and their range. `producers` is the median
 *  the producers were held to, as their notes record it, taken over the tracks they were allowed to open
 *  (measured again here on those tracks: 9.5, 16.2 and 14.9). Numbers only: no audio is carried. */
export const STOCK_LOWMID: Record<StockGroup, { median: number; tracks: number; range: [number, number]; producers?: { median: number; tracks: number } }> = {
  upbeat: { median: 14.5, tracks: 16, range: [3.0, 39.0], producers: { median: 9.5, tracks: 8 } },
  chill: { median: 16.2, tracks: 14, range: [1.7, 38.0], producers: { median: 16.2, tracks: 10 } },
  groove: { median: 14.9, tracks: 14, range: [4.0, 47.9], producers: { median: 16, tracks: 12 } },
  cinematic: { median: 9.6, tracks: 9, range: [5.4, 30.6] },
  minimal: { median: 13.4, tracks: 7, range: [5.3, 21.3] },
}

/** L/R correlation of the stock tracks, per group and length of the piece (windows of 30, 45 and 60 s): the
 *  most a piece may correlate in the mids (0.5-2 kHz) and the highs (2-8 kHz) before it reads as mono (the
 *  stock P95), and the stock medians of the five bands (under 120 Hz, 120-500 Hz, 0.5-2 kHz, 2-8 kHz, over
 *  8 kHz). From targets.json. */
export const STOCK_STEREO: Record<StockGroup, Record<'w30' | 'w45' | 'w60', { mid: number; himid: number; medians: [number, number, number, number, number] }>> = {
  upbeat: {
    w30: { mid: 0.912, himid: 0.922, medians: [0.984, 0.712, 0.576, 0.57, 0.502] },
    w45: { mid: 0.776, himid: 0.924, medians: [0.988, 0.701, 0.555, 0.502, 0.506] },
    w60: { mid: 0.77, himid: 0.929, medians: [0.991, 0.743, 0.587, 0.486, 0.503] },
  },
  minimal: {
    w30: { mid: 0.878, himid: 0.85, medians: [0.996, 0.693, 0.355, 0.511, 0.227] },
    w45: { mid: 0.876, himid: 0.854, medians: [0.999, 0.719, 0.381, 0.54, 0.193] },
    w60: { mid: 0.875, himid: 0.861, medians: [0.999, 0.719, 0.361, 0.574, 0.193] },
  },
  chill: {
    w30: { mid: 0.886, himid: 0.915, medians: [0.989, 0.63, 0.413, 0.544, 0.537] },
    w45: { mid: 0.885, himid: 0.907, medians: [0.991, 0.62, 0.389, 0.557, 0.369] },
    w60: { mid: 0.885, himid: 0.911, medians: [0.991, 0.634, 0.418, 0.6, 0.369] },
  },
  groove: {
    w30: { mid: 0.924, himid: 0.954, medians: [0.996, 0.828, 0.595, 0.705, 0.659] },
    w45: { mid: 0.922, himid: 0.937, medians: [0.996, 0.821, 0.599, 0.697, 0.668] },
    w60: { mid: 0.928, himid: 0.912, medians: [0.996, 0.821, 0.611, 0.7, 0.664] },
  },
  cinematic: {
    w30: { mid: 0.847, himid: 0.839, medians: [0.969, 0.689, 0.413, 0.546, 0.545] },
    w45: { mid: 0.851, himid: 0.837, medians: [0.975, 0.605, 0.485, 0.59, 0.437] },
    w60: { mid: 0.848, himid: 0.837, medians: [0.987, 0.608, 0.509, 0.586, 0.437] },
  },
}
/** every group together (60 tracks): what a piece is held to when no genre is named */
export const STOCK_STEREO_ALL: Record<'w30' | 'w45' | 'w60', { mid: number; himid: number }> = {
  w30: { mid: 0.939, himid: 0.945 },
  w45: { mid: 0.929, himid: 0.927 },
  w60: { mid: 0.929, himid: 0.938 },
}
/** which window of the stock a piece of `seconds` is compared with (targets.json, scope_rule) */
export const stockWindow = (seconds: number): 'w30' | 'w45' | 'w60' => (seconds < 37.5 ? 'w30' : seconds < 52.5 ? 'w45' : 'w60')

/** the thresholds, in one place */
export const CLARITY = {
  /** reverb return: the returns 50-300 ms after an onset, at most this many dB re the onset */
  returnDb: -20,
  /** under this the returns are all but gone: the takes dried out to pass read as dead (x5 take 3: -31 and -57) */
  returnDeadDb: -30,
  /** drum crest: at least this many dB */
  crestDb: 15,
  /** 4-16 kHz floor between events: under this many dB re the mix (genres without a noise bed) */
  floorDb: -40,
  /** loudness of a library master, LUFS, and its true-peak ceiling, dBTP (with what a measurement may read over it) */
  lufs: [-18, -15] as [number, number],
  ceilingDb: -1,
  ceilingSlackDb: 0.1,
}

// ------------------------------------------------------------------ small maths

const mono = ([l, r]: Stereo): Float64Array => { const m = new Float64Array(l.length); for (let i = 0; i < m.length; i++) m[i] = (l[i] + r[i]) / 2; return m }
const dbPow = (p: number) => 10 * Math.log10(Math.max(p, 1e-20))
const median = (xs: number[]) => percentile(xs, 50)
/** the q-th percentile with linear interpolation between the sorted values */
export function percentile(xs: ArrayLike<number>, q: number): number {
  const s = Float64Array.from(xs).sort()
  if (!s.length) return NaN
  const pos = (q / 100) * (s.length - 1), i = Math.floor(pos), f = pos - i
  return i + 1 < s.length ? s[i] + (s[i + 1] - s[i]) * f : s[i]
}

function fft(re: Float64Array, im: Float64Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t }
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
/** the frame length that is 2048 points at 44.1 and 48 kHz, for any rate (a power of two) */
const frameSize = (sr: number, at48k = 2048) => 2 ** Math.round(Math.log2((at48k * sr) / 48000))
/** a Hann window: symmetric (numpy.hanning) or periodic (scipy's stft default), as the measure it serves was taken */
const hann = (n: number, periodic = false) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (periodic ? n : n - 1)))

/** RBJ biquads of a 4th-order Butterworth high-pass or low-pass, run forwards then backwards (zero phase) */
function butter4(x: Float64Array, sr: number, type: 'highpass' | 'lowpass', f: number): Float64Array {
  let y = x
  for (const dir of [1, -1]) {
    for (const q of [0.54119610, 1.30656296]) {
      const w0 = (2 * Math.PI * Math.min(f, sr * 0.49)) / sr, c = Math.cos(w0), al = Math.sin(w0) / (2 * q)
      const b = type === 'lowpass' ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : [(1 + c) / 2, -(1 + c), (1 + c) / 2]
      const a0 = 1 + al, a1 = -2 * c, a2 = 1 - al
      const out = new Float64Array(y.length)
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0
      for (let k = 0; k < y.length; k++) {
        const i = dir > 0 ? k : y.length - 1 - k
        const v = (b[0] * y[i] + b[1] * x1 + b[2] * x2 - a1 * y1 - a2 * y2) / a0
        x2 = x1; x1 = y[i]; y2 = y1; y1 = v; out[i] = v
      }
      y = out
    }
  }
  return y
}
const bandpass = (x: Float64Array, sr: number, lo: number, hi: number) => butter4(butter4(x, sr, 'highpass', lo), sr, 'lowpass', hi)

// ------------------------------------------------------------------ the measures

/** Band energies of a mix, frame by frame: 2048-point Hann frames (at 48 kHz), hop a quarter of a frame, mono. */
function bandFrames(audio: Stereo, sr: number): { total: Float64Array; lowmid: Float64Array; high: Float64Array } {
  const m = mono(audio), n = frameSize(sr), hop = n / 4, w = hann(n)
  const count = Math.max(0, Math.ceil((m.length - n) / hop))
  const total = new Float64Array(count), lowmid = new Float64Array(count), high = new Float64Array(count)
  const re = new Float64Array(n), im = new Float64Array(n)
  for (let f = 0; f < count; f++) {
    for (let i = 0; i < n; i++) { re[i] = m[f * hop + i] * w[i]; im[i] = 0 }
    fft(re, im)
    for (let k = 0; k <= n / 2; k++) {
      const p = re[k] * re[k] + im[k] * im[k], hz = (k * sr) / n
      total[f] += p
      if (hz >= 200 && hz < 500) lowmid[f] += p
      if (hz >= 4000 && hz < 16000) high[f] += p
    }
  }
  return { total, lowmid, high }
}
const sum = (x: Float64Array) => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i]; return s }

/** The 200-500 Hz share of a mix's energy, in percent. */
export function lowMidShare(audio: Stereo, sr: number): number {
  const f = bandFrames(audio, sr)
  const t = sum(f.total)
  return t > 0 ? (100 * sum(f.lowmid)) / t : NaN
}

/** The 4-16 kHz floor between events: the 10th percentile of the band's energy per frame, in dB relative to
 *  the mean energy of a frame of the whole mix. A mix with nothing in the band between its hits reads very
 *  low; hiss, a noise bed or a wash of reverb holds it up. */
export function highFloorDb(audio: Stereo, sr: number): number {
  const f = bandFrames(audio, sr)
  if (!f.total.length) return NaN
  const mean = sum(f.total) / f.total.length
  if (!(mean > 0)) return NaN
  return percentile(Array.from(f.high, (h) => dbPow(h / mean)), 10)
}

/** The crest of a drums stem: for every hit (a peak of the 10 ms level that stands 6 dB over the median of
 *  the 110 ms around it), the peak over the RMS of the 100 ms that follow, in dB; the median over the hits.
 *  Crisp drums read high; a room, a long tail or a compressor pulls the number down. */
export function drumCrest(drums: Stereo, sr: number): { db: number; hits: number } {
  const m = mono(drums), h = Math.floor(0.01 * sr), nb = Math.floor(m.length / h)
  const e = new Float64Array(nb)
  for (let f = 0; f < nb; f++) { let s = 0; for (let i = f * h; i < (f + 1) * h; i++) s += m[i] * m[i]; e[f] = 20 * Math.log10(Math.sqrt(s / h) + 1e-9) }
  // the median of the 11 frames around each (the ends are padded with their own edge value)
  const at = (i: number) => e[Math.min(nb - 1, Math.max(0, i))]
  const crests: number[] = []
  const w = Math.floor(0.1 * sr)
  for (let i = 1; i < nb - 1; i++) {
    if (!(e[i] >= e[i - 1] && e[i] > e[i + 1])) continue
    const around: number[] = []
    for (let k = -5; k <= 5; k++) around.push(at(i + k))
    if (e[i] - median(around) <= 6) continue
    let pk = 0, sq = 0, len = 0
    for (let k = i * h; k < Math.min(m.length, i * h + w); k++) { const a = Math.abs(m[k]); if (a > pk) pk = a; sq += m[k] * m[k]; len++ }
    if (len > 10 && sq > 0) crests.push(20 * Math.log10(pk / Math.sqrt(sq / len)))
  }
  return { db: crests.length ? median(crests) : NaN, hits: crests.length }
}

/** The onsets of a piece from its events: the times something audible starts, those within `merge` seconds
 *  of each other counted once. */
export function eventOnsets(events: { t: number; value?: any }[], merge = 0.02): number[] {
  const ts = events
    .filter((e) => { const v = e.value ?? {}; return v.gain !== 0 && v.velocity !== 0 && v.swell === undefined })
    .map((e) => e.t).sort((a, b) => a - b)
  const out: number[] = []
  for (const t of ts) if (!out.length || t - out[out.length - 1] > merge) out.push(t)
  return out
}

/** The reverb return: how loud the returns (reverb and delay, with nothing dry) are 50 to 300 ms after an
 *  onset, relative to the mix in the 50 ms from the onset, 500 Hz to 8 kHz, in dB: the median over the
 *  stronger half of the onsets. `mix` is the mix the returns were taken from (before the end of the master
 *  chain), and `from`/`to` bound the onsets read (default: from 1 s to 2 s before the end). */
export function reverbReturn(mix: Stereo, returns: Stereo, sr: number, onsets: number[], from = 1, to = mix[0].length / sr - 2): { db: number; onsets: number; shareDb: number } {
  const mw = bandpass(mono(mix), sr, 500, 8000), mr = bandpass(mono(returns), sr, 500, 8000)
  const pow = (x: Float64Array, a: number, b: number) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return s / Math.max(1, b - a) }
  const rows: [number, number][] = []
  for (const t of onsets) {
    if (t < from || t + 0.3 > to) continue
    const i = Math.round(t * sr), a = i + Math.round(0.05 * sr), b = i + Math.round(0.3 * sr)
    if (b > mw.length) continue
    rows.push([pow(mw, i, a), pow(mr, a, b)])
  }
  let all = 0, ret = 0
  const i0 = Math.max(0, Math.round(from * sr)), i1 = Math.min(mw.length, Math.round(to * sr))
  for (let c = 0; c < 2; c++) for (let i = i0; i < i1; i++) { all += mix[c][i] * mix[c][i]; ret += returns[c][i] * returns[c][i] }
  const shareDb = all > 0 ? dbPow(ret / all) : NaN
  if (!rows.length) return { db: NaN, onsets: 0, shareDb }
  const cut = percentile(rows.map((r) => r[0]), 50)
  const strong = rows.filter((r) => r[0] >= cut && r[0] > 0)
  return { db: median(strong.map(([head, tail]) => dbPow(tail / head))), onsets: strong.length, shareDb }
}

/** the bands L/R correlation is read in, Hz */
export const STEREO_BANDS: [number, number][] = [[20, 120], [120, 500], [500, 2000], [2000, 8000], [8000, 20000]]

/** L/R correlation by band. `median`: the correlation of each half second (11 frames of 4096 points, hop
 *  2048), the median over the half seconds that are not silent, which is how the stock was measured;
 *  `whole`: the correlation of the band over the whole mix. 1 is mono, 0 is unrelated sides. */
export function bandCorrelation(audio: Stereo, sr: number, bands: [number, number][] = STEREO_BANDS): { median: number[]; whole: number[] } {
  const n = frameSize(sr, 4096), hop = n / 2, w = hann(n, true)
  const frames = Math.max(0, Math.floor((audio[0].length - n) / hop) + 1)
  const PL = bands.map(() => new Float64Array(frames)), PR = bands.map(() => new Float64Array(frames)), X = bands.map(() => new Float64Array(frames))
  const lr = new Float64Array(n), li = new Float64Array(n), rr = new Float64Array(n), ri = new Float64Array(n)
  const edges = bands.map(([lo, hi]) => [Math.ceil((lo * n) / sr), Math.min(n / 2 + 1, Math.ceil((hi * n) / sr))])
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < n; i++) { lr[i] = audio[0][f * hop + i] * w[i]; li[i] = 0; rr[i] = audio[1][f * hop + i] * w[i]; ri[i] = 0 }
    fft(lr, li); fft(rr, ri)
    edges.forEach(([a, b], k) => {
      for (let i = a; i < b; i++) { PL[k][f] += lr[i] * lr[i] + li[i] * li[i]; PR[k][f] += rr[i] * rr[i] + ri[i] * ri[i]; X[k][f] += lr[i] * rr[i] + li[i] * ri[i] }
    })
  }
  const med: number[] = [], whole: number[] = []
  bands.forEach((_, k) => {
    const pl = sum(PL[k]), pr = sum(PR[k])
    whole.push(pl > 0 && pr > 0 ? sum(X[k]) / Math.sqrt(pl * pr) : NaN)
    const groups = Math.floor(frames / 11)
    const r: number[] = [], e: number[] = []
    for (let g = 0; g < groups; g++) {
      let a = 0, b = 0, x = 0
      for (let f = g * 11; f < (g + 1) * 11; f++) { a += PL[k][f]; b += PR[k][f]; x += X[k][f] }
      r.push(x / Math.sqrt(Math.max(a * b, 1e-12))); e.push(a + b)
    }
    const top = Math.max(0, ...e)
    const loud = r.filter((_, g) => e[g] > top * 1e-4)
    med.push(loud.length ? median(loud) : NaN)
  })
  return { median: med, whole }
}

// ------------------------------------------------------------------ the report

export interface ClarityInput {
  sampleRate: number
  /** the mix as it is heard: the finished master */
  mix: Stereo
  /** the events of the piece (piece.events(seconds)): the onsets the reverb return is read at */
  events?: { t: number; dur?: number; value?: any }[]
  /** the drums stem (renderStems, by 'groups') */
  drums?: Stereo
  /** the reverb and delay returns alone, and the mix they were taken from (renderStems with `returns`: its
   *  `returns` and `premaster`) */
  returns?: Stereo
  premaster?: Stereo
  /** the mood group whose stock the piece is compared with; left out, the genre rows compare with every group */
  genre?: StockGroup
  /** the genre carries a noise bed on purpose (lo-fi crackle, tape): the floor is reported, not judged */
  noiseBed?: boolean
  /** the loudness range a master should sit in, LUFS, and its true-peak ceiling, dBTP (default: CLARITY) */
  lufs?: [number, number]
  ceilingDb?: number
}

const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : 'none')
const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : 'none')
const silent = (a: Stereo | undefined) => { if (!a) return true; for (const c of a) for (let i = 0; i < c.length; i++) if (c[i] !== 0) return false; return true }

/** The clarity rows of a render. Advice: nothing here stops a render. */
export function checkClarity(input: ClarityInput): ClarityReport {
  const sr = input.sampleRate, seconds = input.mix[0].length / sr
  const rows: ClarityRow[] = []
  const row = (item: string, value: number, measured: string, target: string, source: string, pass: boolean | null, reason: string) =>
    rows.push({ item, value: Number.isFinite(value) ? value : null, measured, target, source, result: pass === null || !Number.isFinite(value) ? 'n/a' : pass ? 'PASS' : 'FAIL', reason })
  const none = (item: string, target: string, source: string, reason: string) => rows.push({ item, value: null, measured: 'not measured', target, source, result: 'n/a', reason })

  // (a) reverb return
  {
    const item = 'reverb return, 50-300 ms after onsets', target = `at most ${CLARITY.returnDb} dB re the onset`, source = `${SOURCES.playbook}; ${SOURCES.returns}`
    if (!input.returns || !input.premaster || !input.events) none(item, target, source, 'needs the returns, the mix they were taken from and the events (renderStems with returns)')
    else if (silent(input.returns)) row(item, -Infinity, 'no returns', target, source, null, 'the piece has no reverb or delay return at all: nothing can be murky, and nothing gives it a room either')
    else {
      const r = reverbReturn(input.premaster, input.returns, sr, eventOnsets(input.events))
      const reason = !Number.isFinite(r.db) ? 'no onsets to read'
        : r.db > CLARITY.returnDb ? `the returns are ${f1(r.db - CLARITY.returnDb)} dB wetter than the clear takes: shorten or lower the rooms on the parts that play most (pads and keys first), or high-pass the returns`
        : r.db < CLARITY.returnDeadDb ? `passes, and is drier than the clear takes by ${f1(CLARITY.returnDb - r.db)} dB: under about ${CLARITY.returnDeadDb} dB a piece read as dead, so this is not a number to push further`
        : 'the returns sit where the clear takes had them'
      row(item, r.db, `${f1(r.db)} dB (${r.onsets} onsets; the returns are ${f1(r.shareDb)} dB re the mix)`, target, source, r.db <= CLARITY.returnDb, reason)
    }
  }
  const frames = bandFrames(input.mix, sr)
  const total = sum(frames.total)
  // (b) 200-500 Hz share
  {
    const ref = input.genre ? STOCK_LOWMID[input.genre] : null
    const medians = STOCK_GROUPS.map((g) => STOCK_LOWMID[g].median)
    const limit = ref ? ref.median : Math.max(...medians)
    const share = total > 0 ? (100 * sum(frames.lowmid)) / total : NaN
    const target = ref ? `at most ${f1(ref.median)} % (the ${input.genre} stock median, ${ref.tracks} tracks, range ${f1(ref.range[0])} to ${f1(ref.range[1])} %)` : `at most ${f1(limit)} % (the highest stock median of any group; name a genre for its own)`
    const reason = !(share > limit) ? 'the low mids are no thicker than the stock'
      : `${f1(share - limit)} points over: find the part that owns 200-500 Hz (solo the stems) and thin it there, with a high-pass, a dip, or a voicing a third higher; cutting what is the melody's own register hollows it`
    row('200-500 Hz share of energy', share, `${f1(share)} %`, target, `${SOURCES.playbook}; ${SOURCES.frames}; ${SOURCES.lowmid}`, share <= limit, reason)
  }
  // (c) drum crest
  {
    const item = 'drum crest', target = `at least ${CLARITY.crestDb} dB`, source = `${SOURCES.playbook}; ${SOURCES.crest}`
    if (!input.drums) none(item, target, source, 'needs the drums stem (renderStems by groups)')
    else {
      const c = drumCrest(input.drums, sr)
      if (!c.hits) row(item, NaN, 'no drum hits', target, source, null, 'the drums stem has no hits to read')
      else row(item, c.db, `${f1(c.db)} dB (${c.hits} hits)`, target, source, c.db >= CLARITY.crestDb,
        c.db >= CLARITY.crestDb ? 'the hits are crisp' : `${f1(CLARITY.crestDb - c.db)} dB short: look for a room or a long decay on the drums, a compressor on their bus, or layered hits that smear each other; a kit whose own sound is soft reads low without being wrong`)
    }
  }
  // (d) 4-16 kHz floor
  {
    const mean = frames.total.length ? total / frames.total.length : 0
    const floor = mean > 0 ? percentile(Array.from(frames.high, (h) => dbPow(h / mean)), 10) : NaN
    const target = `under ${CLARITY.floorDb} dB re the mix${input.noiseBed ? ' (not judged: the genre carries a noise bed)' : ''}`
    const reason = input.noiseBed ? 'reported only: a noise bed is part of this genre, kept to a trace'
      : floor < CLARITY.floorDb ? 'it is quiet between the hits'
      : `${f1(floor - CLARITY.floorDb)} dB over: something fills 4-16 kHz between the hits. A noise layer, hiss or a bright reverb is murk; sustained bright instruments (strings, saws, ringing hats) read the same and are not`
    row('4-16 kHz floor between events', floor, `${f1(floor)} dB`, target, `${SOURCES.playbook}; ${SOURCES.frames}`, input.noiseBed ? null : floor < CLARITY.floorDb, reason)
  }
  // (e) L/R correlation by band
  {
    const win = stockWindow(seconds)
    const gate = input.genre ? STOCK_STEREO[input.genre][win] : STOCK_STEREO_ALL[win]
    const c = bandCorrelation(input.mix, sr)
    const [, , mid, himid] = c.median
    const worst = Math.max(mid - gate.mid, himid - gate.himid)
    const target = `0.5-2 kHz at most ${f2(gate.mid)}, 2-8 kHz at most ${f2(gate.himid)} (the ${input.genre ?? 'whole'} stock at ${win.slice(1)} s, P95)${input.genre ? `; stock medians ${STOCK_STEREO[input.genre][win].medians.map(f2).join(' / ')}` : ''}`
    const reason = !Number.isFinite(mid) || !Number.isFinite(himid) ? 'a band is silent'
      : worst <= 0 ? 'the mids and highs are as wide as stock; width from L/R pairs of parts keeps a mix clear, width from chorus and reverb costs it'
      : `${mid > gate.mid ? 'the mids' : 'the highs'} are close to mono: give the wide sources (pads, keys, doubled guitars) an L/R pair or their own places; do not reach for chorus or more reverb`
    row('L/R correlation by band', Math.max(mid, himid), `${c.median.map(f2).join(' / ')} (under 120 Hz, 120-500 Hz, 0.5-2 kHz, 2-8 kHz, over 8 kHz)`, target, `${SOURCES.brief}; ${SOURCES.targets}`, Number.isFinite(mid) && Number.isFinite(himid) ? worst <= 0 : null, reason)
  }
  // loudness and true peak
  {
    const [lo, hi] = input.lufs ?? CLARITY.lufs
    const lufs = integratedLufs(input.mix, sr)
    row('integrated loudness', lufs, `${f1(lufs)} LUFS`, `${lo} to ${hi} LUFS`, SOURCES.loudness, lufs >= lo && lufs <= hi,
      lufs < lo ? `${f1(lo - lufs)} LU under: set master({ lufs }) to a level in the range` : lufs > hi ? `${f1(lufs - hi)} LU over: set master({ lufs }) to a level in the range` : 'in the range of a library master')
    const ceiling = input.ceilingDb ?? CLARITY.ceilingDb
    const tp = truePeakDb(input.mix)
    row('true peak', tp, `${f1(tp)} dBTP`, `at most ${ceiling} dBTP`, SOURCES.loudness, tp <= ceiling + CLARITY.ceilingSlackDb,
      tp <= ceiling + CLARITY.ceilingSlackDb ? 'under the ceiling' : `${f1(tp - ceiling)} dB over the ceiling: this is not a finished master`)
  }
  return { seconds, sampleRate: sr, genre: input.genre ?? null, rows }
}

/** The report as text (or a markdown table). */
export function formatClarityReport(r: ClarityReport, md = false): string {
  const fails = r.rows.filter((x) => x.result === 'FAIL').length, na = r.rows.filter((x) => x.result === 'n/a').length
  const head = `clarity: ${r.rows.length - fails - na} pass, ${fails} fail, ${na} n/a (${r.seconds.toFixed(1)} s${r.genre ? `, against the ${r.genre} stock` : ''}). Advice, not a gate.`
  if (md) return [head, '', '| check | measured | target | result | why |', '|---|---|---|---|---|', ...r.rows.map((x) => `| ${x.item} | ${x.measured} | ${x.target} | ${x.result} | ${x.reason} |`)].join('\n')
  return [head, ...r.rows.map((x) => `${x.result.padEnd(4)}  ${x.item}: ${x.measured} (target: ${x.target})\n      ${x.reason}`)].join('\n')
}
