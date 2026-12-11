// The node-side end of the master chain (accord extension, docs/engine-extensions.md): loudness target,
// static trim so the limiter never works harder than `maxgr` dB, and a true-peak limiter (4x
// oversampled peak detection, look-ahead, smooth release). Replaces render-strudel's blind -1 dBFS
// sample-peak limiter. The in-graph part of the master (glue compressor, EQ, bass-mono, wow/flutter,
// tape stop, stutter) runs in src/voice/engine.ts from `master({...})`.

import { integratedLufs, type Stereo, truePeakDb } from './loudness.ts'

export interface MasterOptions {
  /** integrated loudness target in LUFS; null/undefined = keep the piece's level */
  lufs?: number | null
  /** true-peak ceiling, dBTP (default -1) */
  ceiling?: number
  /** most limiter gain reduction allowed, dB (default 3): beyond it the whole piece is turned down */
  maxgr?: number
  /** limiter release, seconds (default 0.15) */
  release?: number
}
export interface MasterReport { lufsIn: number; lufs: number; truePeak: number; trimDb: number; maxGrDb: number }

const gainAll = (ch: Stereo, g: number) => ch.forEach((x) => { for (let i = 0; i < x.length; i++) x[i] *= g })

/** per-sample inter-sample peak (Catmull-Rom at 4x), linked stereo */
function tpEnvelope(ch: Stereo): Float32Array {
  const n = ch[0].length
  const pk = new Float32Array(n)
  for (const x of ch) {
    for (let i = 0; i < n; i++) {
      let a = Math.abs(x[i])
      if (i >= 1 && i < n - 2) {
        const p0 = x[i - 1], p1 = x[i], p2 = x[i + 1], p3 = x[i + 2]
        for (const t of [0.25, 0.5, 0.75]) {
          const v = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t)
          a = Math.max(a, Math.abs(v))
        }
      }
      if (a > pk[i]) pk[i] = a
    }
  }
  return pk
}

/** true-peak limiter; returns the largest gain reduction in dB */
export function truePeakLimit(ch: Stereo, sr: number, ceilingDb = -1, lookMs = 3, releaseS = 0.15): number {
  const ceil = 10 ** (ceilingDb / 20)
  const n = ch[0].length, look = Math.max(1, Math.round((lookMs / 1000) * sr))
  const pk = tpEnvelope(ch)
  const need = new Float32Array(n)
  for (let i = 0; i < n; i++) need[i] = pk[i] > ceil ? ceil / pk[i] : 1
  // forward min-hold over `look` (+1 so the box average below still reaches the hold value at the peak)
  const hold = new Float32Array(n)
  const dq = new Int32Array(n)
  let head = 0, tail = 0
  for (let i = n - 1; i >= 0; i--) {
    while (tail > head && need[dq[tail - 1]] >= need[i]) tail--
    dq[tail++] = i
    while (dq[head] >= i + look) head++
    hold[i] = need[dq[head]]
  }
  // backward min-hold of the same width, then box average: a smooth (linear) attack that is <= need at every peak
  const hold2 = new Float32Array(n)
  head = 0; tail = 0
  for (let i = 0; i < n; i++) {
    while (tail > head && hold[dq[tail - 1]] >= hold[i]) tail--
    dq[tail++] = i
    while (dq[head] <= i - look) head++
    hold2[i] = hold[dq[head]]
  }
  const g = new Float32Array(n)
  let acc = look
  for (let i = 0; i < n; i++) {
    acc += hold2[i] - (i >= look ? hold2[i - look] : 1)
    g[i] = Math.min(hold[i], acc / look)
  }
  // release: exponential towards 1, never above what the peaks need
  const rel = Math.exp(-1 / (releaseS * sr))
  let cur = 1, minG = 1
  for (let i = 0; i < n; i++) {
    cur = g[i] < cur ? g[i] : g[i] + (cur - g[i]) * rel
    g[i] = cur
    if (cur < minG) minG = cur
  }
  for (const x of ch) for (let i = 0; i < n; i++) x[i] *= g[i]
  return -20 * Math.log10(minG)
}

/** loudness target, gentle-limiting trim and true-peak limiting, in place */
export function finishMaster(ch: Stereo, sr: number, o: MasterOptions = {}): MasterReport {
  const ceiling = o.ceiling ?? -1, maxgr = o.maxgr ?? 3
  const lufsIn = integratedLufs(ch, sr)
  let trimDb = 0
  if (o.lufs !== undefined && o.lufs !== null && Number.isFinite(lufsIn)) {
    trimDb = o.lufs - lufsIn
    gainAll(ch, 10 ** (trimDb / 20))
  }
  const over = truePeakDb(ch) - ceiling
  if (over > maxgr) {
    gainAll(ch, 10 ** (-(over - maxgr) / 20))
    trimDb -= over - maxgr
  }
  let maxGrDb = 0
  for (let pass = 0, c = ceiling - 0.05; pass < 4 && truePeakDb(ch) > ceiling; pass++, c -= 0.2) {
    maxGrDb = Math.max(maxGrDb, truePeakLimit(ch, sr, c, 3, o.release ?? 0.15))
  }
  return { lufsIn, lufs: integratedLufs(ch, sr), truePeak: truePeakDb(ch), trimDb, maxGrDb }
}
