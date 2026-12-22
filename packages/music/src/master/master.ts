// The node-side end of the master chain (this engine's extension): loudness target,
// static trim so the limiter never works harder than `maxgr` dB, and a true-peak limiter (4x
// oversampled peak detection, look-ahead, smooth release). Replaces render-strudel's blind -1 dBFS
// sample-peak limiter. The in-graph part of the master (glue compressor, EQ, bass-mono, wow/flutter,
// tape stop, stutter) runs in src/voice/engine.ts from `master({...})`.

import { integratedLufs, type Stereo, truePeakDb } from './loudness.ts'

export interface MasterOptions {
  /** integrated loudness target in LUFS, met BEFORE the limiter; null/undefined = keep the piece's level */
  lufs?: number | null
  /** integrated loudness of the finished file in LUFS, after the limiter. It decides the level alone: `lufs` is not read */
  loudness?: number | null
  /** true-peak ceiling, dBTP (default -1) */
  ceiling?: number
  /** most limiter gain reduction allowed, dB (default 3, with `loudness` 12): beyond it the whole piece is turned down */
  maxgr?: number
  /** limiter release, seconds (default 0.15) */
  release?: number
}
export interface MasterReport { lufsIn: number; lufs: number; truePeak: number; trimDb: number; maxGrDb: number; /** the `loudness` asked for, when one was */ target?: number }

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

/** true-peak limiting to a ceiling, in place; returns the largest gain reduction in dB */
function limitTo(ch: Stereo, sr: number, ceiling: number, release: number): number {
  let maxGrDb = 0
  for (let pass = 0, c = ceiling - 0.05; pass < 4 && truePeakDb(ch) > ceiling; pass++, c -= 0.2) {
    maxGrDb = Math.max(maxGrDb, truePeakLimit(ch, sr, c, 3, release))
  }
  return maxGrDb
}

/** how close to `loudness` the finished file lands, LU */
export const LOUDNESS_WITHIN = 0.05
/** the most limiting a `loudness` may cost when the piece does not say, dB */
const LOUDNESS_MAXGR = 12
/** loudness not worth more limiting, LU */
const GIVES_UP = 0.2
/** the step the gain is walked up by, dB */
const WALK_DB = 2

/** The end of the master for `loudness`: the gain into the limiter is found by finishing the piece at one gain
 *  after another and reading what came out, since what a limiter takes off depends on the music. A little limiting
 *  can leave a file quieter than none (the limiter lets go slowly), so the gains are walked up from no limiting,
 *  and the first stretch that crosses the target is closed in on: the least limiting that gets there. */
function finishAt(ch: Stereo, sr: number, target: number, ceiling: number, maxgr: number, release: number): MasterReport {
  const lufsIn = integratedLufs(ch, sr)
  const at = (gainDb: number) => {
    const out: Stereo = [ch[0].slice(), ch[1].slice()]
    gainAll(out, 10 ** (gainDb / 20))
    const maxGrDb = limitTo(out, sr, ceiling, release)
    return { out, gainDb, maxGrDb, lufs: integratedLufs(out, sr) }
  }
  const near = (lufs: number) => Math.abs(target - lufs) <= LOUDNESS_WITHIN / 2
  const free = ceiling - truePeakDb(ch) // the gain that takes the tallest peak to the ceiling
  // a silent piece has no loudness to move
  let r = at(Number.isFinite(lufsIn) ? Math.min(target - lufsIn, free) : 0)
  if (Number.isFinite(r.lufs) && !near(r.lufs) && r.lufs < target) {
    const walked = [r]
    for (let gr = Math.min(WALK_DB, maxgr); r.lufs < target; gr = Math.min(gr + WALK_DB, maxgr)) {
      r = at(free + gr)
      walked.push(r)
      if (gr >= maxgr) break
    }
    if (r.lufs >= target) {
      let lo = walked[walked.length - 2], hi = r
      for (let pass = 0; pass < 12 && !near(r.lufs); pass++) {
        const p = (target - lo.lufs) / (hi.lufs - lo.lufs)
        r = at(lo.gainDb + (hi.gainDb - lo.gainDb) * Math.min(0.9, Math.max(0.1, p)))
        if (r.lufs < target) lo = r
        else hi = r
      }
    } else if (!near(r.lufs)) {
      // out of reach: past some gain a limiter only squashes, so the least gain that is about as loud as any
      const top = Math.max(...walked.map((w) => w.lufs))
      r = walked.find((w) => w.lufs >= top - GIVES_UP)!
    }
  }
  ch[0].set(r.out[0])
  ch[1].set(r.out[1])
  return { lufsIn, lufs: r.lufs, truePeak: truePeakDb(ch), trimDb: r.gainDb, maxGrDb: r.maxGrDb, target }
}

/** loudness target, gentle-limiting trim and true-peak limiting, in place */
export function finishMaster(ch: Stereo, sr: number, o: MasterOptions = {}): MasterReport {
  const ceiling = o.ceiling ?? -1, release = o.release ?? 0.15
  if (o.loudness !== undefined && o.loudness !== null) {
    if (!(Number.isFinite(o.loudness) && o.loudness < 0)) throw new Error('master({ loudness }) is one number in LUFS, below 0: for example -14')
    return finishAt(ch, sr, o.loudness, ceiling, o.maxgr ?? LOUDNESS_MAXGR, release)
  }
  const maxgr = o.maxgr ?? 3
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
  const maxGrDb = limitTo(ch, sr, ceiling, release)
  return { lufsIn, lufs: integratedLufs(ch, sr), truePeak: truePeakDb(ch), trimDb, maxGrDb }
}

/** what to say about a `loudness` the file did not reach, or undefined when it did (or none was asked) */
export function missedLoudness(m: MasterReport): string | undefined {
  if (m.target === undefined || Math.abs(m.lufs - m.target) <= LOUDNESS_WITHIN) return undefined
  if (!Number.isFinite(m.lufs)) return `loudness ${m.target} not reached: the piece is silent, or shorter than the 0.4 s a loudness is read over`
  return `loudness ${m.target} not reached: the file is at ${m.lufs.toFixed(1)} LUFS with the limiter taking ${m.maxGrDb.toFixed(1)} dB, and more of it is not louder or is over \`maxgr\`. Lower the tallest peaks in the mix, or put a clipper on the master (clipper: 'soft', clipdb: 4)`
}
