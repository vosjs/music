// Arithmetic for the arrangement measures. The measures were first taken with numpy and pandas, and the
// fixtures hold this code to those numbers, so the few places where the order of a sum or the rule of a
// rounding changes the last digit follow the same public definitions: pairwise summation, round half to
// even, linear interpolation between order statistics, compensated sums for group means.

/** round half to even (IEEE "rint") */
export function rint(x: number): number {
  if (!Number.isFinite(x)) return x
  const r = Math.round(x)
  return Math.abs(x - Math.trunc(x)) === 0.5 && r % 2 !== 0 ? r - 1 : r
}
/** round to `nd` decimals by scaling: rint(x * 10^nd) / 10^nd */
export const roundTo = (x: number, nd: number) => rint(x * 10 ** nd) / 10 ** nd

/** Round to `nd` decimals as a decimal number would be rounded (half to even on the exact binary value). */
export function decimalRound(x: number, nd: number): number {
  if (!Number.isFinite(x)) return x
  const neg = x < 0
  const s = Math.abs(x).toFixed(100)
  const dot = s.indexOf('.')
  const head = s.slice(0, dot) + s.slice(dot + 1, dot + 1 + nd)
  const rest = s.slice(dot + 1 + nd)
  let n = BigInt(head)
  const tie = /^50*$/.test(rest)
  if (tie ? n % 2n === 1n : rest[0] >= '5') n += 1n
  const v = Number(n) / 10 ** nd
  return neg ? -v : v
}

/** floor(a / b) with the remainder taken exactly first, so a value a hair under a multiple of b stays under */
export function floorDiv(a: number, b: number): number {
  let mod = a % b
  let div = (a - mod) / b
  if (mod !== 0 && b < 0 !== mod < 0) {
    mod += b
    div -= 1
  }
  if (div === 0) return 0
  const f = Math.floor(div)
  return div - f > 0.5 ? f + 1 : f
}
export const pmod = (a: number, m: number) => ((a % m) + m) % m

function pairwise(a: ArrayLike<number>, lo: number, n: number): number {
  if (n < 8) {
    let res = 0
    for (let i = 0; i < n; i++) res += a[lo + i]
    return res
  }
  if (n <= 128) {
    const r = [a[lo], a[lo + 1], a[lo + 2], a[lo + 3], a[lo + 4], a[lo + 5], a[lo + 6], a[lo + 7]]
    let i = 8
    for (; i < n - (n % 8); i += 8) for (let j = 0; j < 8; j++) r[j] += a[lo + i + j]
    let res = r[0] + r[1] + (r[2] + r[3]) + (r[4] + r[5] + (r[6] + r[7]))
    for (; i < n; i++) res += a[lo + i]
    return res
  }
  let n2 = Math.floor(n / 2)
  n2 -= n2 % 8
  return pairwise(a, lo, n2) + pairwise(a, lo + n2, n - n2)
}
/** sum by pairwise summation */
export const sum = (a: ArrayLike<number>) => pairwise(a, 0, a.length)
export const mean = (a: ArrayLike<number>) => (a.length ? sum(a) / a.length : NaN)
/** share of true values */
export const share = (a: boolean[]) => (a.length ? a.filter(Boolean).length / a.length : NaN)
/** population standard deviation */
export function std(a: ArrayLike<number>): number {
  if (!a.length) return NaN
  const m = mean(a)
  const sq = Array.from(a, (x) => (x - m) * (x - m))
  return Math.sqrt(sum(sq) / a.length)
}
/** sample standard deviation (n - 1) */
export function stdSample(a: ArrayLike<number>): number {
  if (a.length < 2) return NaN
  const m = mean(a)
  const sq = Array.from(a, (x) => (x - m) * (x - m))
  return Math.sqrt(sum(sq) / (a.length - 1))
}
export const sorted = (a: ArrayLike<number>) => Array.from(a).sort((x, y) => x - y)
export function median(a: ArrayLike<number>): number {
  const n = a.length
  if (!n) return NaN
  for (let i = 0; i < n; i++) if (Number.isNaN(a[i])) return NaN
  const s = sorted(a)
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2
}
/** quantile q (0..1) by linear interpolation between order statistics; `q` as a share */
export function quantile(a: ArrayLike<number>, q: number): number {
  const n = a.length
  if (!n) return NaN
  const s = sorted(a)
  const vi = (n - 1) * q
  const lo = Math.floor(vi)
  const g = vi - lo
  const x = s[Math.min(Math.max(lo, 0), n - 1)], y = s[Math.min(lo + 1, n - 1)]
  const d = y - x
  return g >= 0.5 ? y - d * (1 - g) : x + d * g
}
/** percentile p (0..100) */
export const percentile = (a: ArrayLike<number>, p: number) => quantile(a, p / 100)
/** quantile of a table column, given as a share that is first taken to a percent and back */
export const seriesQuantile = (a: ArrayLike<number>, q: number) => quantile(a, (q * 100) / 100)
/** group quantile: a + (b - a) * frac */
export function groupQuantile(a: ArrayLike<number>, q: number): number {
  const n = a.length
  if (!n) return NaN
  const s = sorted(a)
  const qi = q * (n - 1)
  const frac = qi % 1
  const idx = Math.trunc(qi)
  if (frac === 0) return s[idx]
  return s[idx] + (s[idx + 1] - s[idx]) * frac
}
/** mean by compensated (Kahan) summation, as a group mean is taken */
export function kahanMean(a: ArrayLike<number>): number {
  let s = 0, c = 0
  for (let i = 0; i < a.length; i++) {
    const y = a[i] - c
    const t = s + y
    c = t - s - y
    if (Number.isNaN(c)) c = 0
    s = t
  }
  return a.length ? s / a.length : NaN
}
// a * b + c with one rounding (a fused multiply-add), done in whole numbers
const f64 = new DataView(new ArrayBuffer(8))
function mantissaExponent(x: number): [bigint, number] {
  if (x === 0) return [0n, 0]
  f64.setFloat64(0, x)
  const hi = f64.getUint32(0), lo = f64.getUint32(4)
  const e = (hi >>> 20) & 0x7ff
  let m = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo)
  if (e) m |= 1n << 52n
  return [hi >>> 31 ? -m : m, (e || 1) - 1075]
}
export function fma(a: number, b: number, c: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) return a * b + c
  const [ma, ea] = mantissaExponent(a), [mb, eb] = mantissaExponent(b), [mc, ec] = mantissaExponent(c)
  const ep = ea + eb, e = Math.min(ep, ec)
  const r = ((ma * mb) << BigInt(ep - e)) + (mc << BigInt(ec - e))
  if (r === 0n) return a * b + c
  const h = Math.trunc(e / 2)
  return Number(r) * 2 ** h * 2 ** (e - h)
}
/**
 * Pearson correlation by a running (Welford) update, as a table's correlation matrix is taken. `x` is the
 * later column of the pair. Every "sum += a * b" is one fused operation, which is how the compiled loop
 * runs on the machine the study was measured on (arm64); without it the last bit differs.
 */
export function corrRunning(x: ArrayLike<number>, y: ArrayLike<number>): number {
  let nobs = 0, ssx = 0, ssy = 0, cov = 0, mx = 0, my = 0
  for (let i = 0; i < x.length; i++) {
    const vx = x[i], vy = y[i]
    if (Number.isNaN(vx) || Number.isNaN(vy)) continue
    nobs += 1
    const dx = vx - mx, dy = vy - my
    mx = fma(1 / nobs, dx, mx)
    my = fma(1 / nobs, dy, my)
    ssx = fma(vx - mx, dx, ssx)
    ssy = fma(vy - my, dy, ssy)
    cov = fma(vx - mx, dy, cov)
  }
  if (nobs < 1) return NaN
  const div = Math.sqrt(ssx * ssy)
  return div !== 0 ? cov / div : NaN
}
/** Pearson correlation from centred vectors (covariance over the root of the variances), kept inside [-1, 1] */
export function corr(x: ArrayLike<number>, y: ArrayLike<number>): number {
  const n = x.length
  if (n < 2) return NaN
  const mx = mean(x), my = mean(y)
  let sxy = 0, sxx = 0, syy = 0
  for (let i = 0; i < n; i++) {
    const a = x[i] - mx, b = y[i] - my
    sxy += a * b
    sxx += a * a
    syy += b * b
  }
  const f = 1 / (n - 1)
  const c = (sxy * f) / Math.sqrt(sxx * f) / Math.sqrt(syy * f)
  return Math.min(1, Math.max(-1, c))
}
/** index of the first position in sorted `a` whose value is >= x (side left) or > x (side right) */
export function searchSorted(a: ArrayLike<number>, x: number, right = false): number {
  let lo = 0, hi = a.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (right ? a[mid] <= x : a[mid] < x) lo = mid + 1
    else hi = mid
  }
  return lo
}
/** distance from each of `a` to its nearest neighbour in sorted `b` (the two candidates around its place) */
export function nearest(b: ArrayLike<number>, x: number): number {
  const n = b.length
  const i = Math.min(Math.max(searchSorted(b, x), 1), n - 1)
  const j = Math.min(Math.max(i, 0), n - 1)
  return Math.min(Math.abs(x - b[(i - 1 + n) % n]), Math.abs(x - b[j]))
}
export const uniqueSorted = (a: ArrayLike<number>) => [...new Set(Array.from(a))].sort((x, y) => x - y)
/** stable sort by a key */
export function sortBy<T>(a: T[], key: (x: T) => number): T[] {
  return a.map((x, i) => [x, i] as const).sort((p, q) => key(p[0]) - key(q[0]) || p[1] - q[1]).map((p) => p[0])
}
/** rows grouped by a key, groups in ascending key order, rows in their own order */
export function groupBy<T>(a: T[], key: (x: T) => number): [number, T[]][] {
  const m = new Map<number, T[]>()
  for (const x of a) {
    const k = key(x)
    const g = m.get(k)
    if (g) g.push(x)
    else m.set(k, [x])
  }
  return [...m.entries()].sort((p, q) => p[0] - q[0])
}
/** chained clusters of a sorted time list: a new cluster wherever the gap to the row before exceeds `tol` */
export function clusters<T>(rows: T[], t: (x: T) => number, tol: number): T[][] {
  const out: T[][] = []
  rows.forEach((r, i) => {
    if (i > 0 && t(r) - t(rows[i - 1]) > tol) out.push([r])
    else if (i === 0) out.push([r])
    else out[out.length - 1].push(r)
  })
  return out
}

// ---- log2 and log10, correctly rounded
// Math.log10 and Math.log2 are not the same numbers in every JavaScript engine or C library (log10
// differs in the last bit for about one input in eight), so a level in dB or an entropy would not be
// reproducible. These are the nearest double to the true value, whatever runs them: the logarithm is
// computed in 192-bit fixed point.
const LOG_BITS = 192n
const LOG_ONE = 1n << LOG_BITS
/** 2 * atanh(num / den) in fixed point, for num / den well under 1 */
function atanh2(num: bigint, den: bigint): bigint {
  const z = (num << LOG_BITS) / den
  const z2 = (z * z) >> LOG_BITS
  let term = z, total = 0n
  for (let k = 1n; term !== 0n; k += 2n) {
    total += term / k
    term = (term * z2) >> LOG_BITS
  }
  return 2n * total
}
const LN2 = atanh2(1n, 3n)
const LN10 = atanh2(1n, 9n) + 3n * LN2 // ln(5/4) + 3 ln 2
const logCache = [new Map<number, number>(), new Map<number, number>()]
function logOf(x: number, base: 0 | 1): number {
  const cache = logCache[base]
  const hit = cache.get(x)
  if (hit !== undefined) return hit
  // x = m * 2^e with m an integer
  let e = 0, m = x
  while (!Number.isInteger(m)) { m *= 2; e -= 1 }
  const mi = BigInt(m)
  const k = BigInt(mi.toString(2).length - 1) // mi / 2^k is in [1, 2)
  const ln = atanh2(mi - (1n << k), mi + (1n << k)) + (BigInt(e) + k) * LN2
  const q = (ln << LOG_BITS) / (base ? LN10 : LN2) // the logarithm * 2^192, to about 2^-185
  const out = Number(q) / 2 ** 192
  if (cache.size < 8192) cache.set(x, out)
  return out
}
/** log2 of a positive finite number, rounded to the nearest double */
export const log2 = (x: number) => (!(x > 0) || !Number.isFinite(x) ? Math.log2(x) : logOf(x, 0))
/** log10 of a positive finite number, rounded to the nearest double */
export const log10 = (x: number) => (!(x > 0) || !Number.isFinite(x) ? Math.log10(x) : logOf(x, 1))

// ---- the order of a sort that is not stable
// A table sorted by one column, with the default sort, comes back with its ties in an order that is
// fixed but not the order they went in: a median-of-three quicksort above 16 rows, an insertion sort
// below, a heapsort if the recursion runs deep. Sums taken over the sorted rows depend on that order in
// their last bit, and "the first of the loudest" depends on it outright, so the same order is kept here.
const lt = (a: number, b: number) => a < b || (b !== b && a === a)
function heapArgsort(v: ArrayLike<number>, ix: number[], lo: number, count: number) {
  const a = (i: number) => ix[lo + i - 1] // 1-based, as a heap is indexed
  const set = (i: number, x: number) => { ix[lo + i - 1] = x }
  let n = count
  const sift = (start: number, tmp: number) => {
    let i = start, j = start * 2
    while (j <= n) {
      if (j < n && lt(v[a(j)], v[a(j + 1)])) j += 1
      if (lt(v[tmp], v[a(j)])) { set(i, a(j)); i = j; j += j } else break
    }
    set(i, tmp)
  }
  for (let l = n >> 1; l > 0; l--) sift(l, a(l))
  while (n > 1) {
    const tmp = a(n)
    set(n, a(1))
    n -= 1
    sift(1, tmp)
  }
}
/** the row order of an unstable (quick) sort of `v`, ascending */
export function argsortQuick(v: ArrayLike<number>): number[] {
  const num = v.length
  const ix = Array.from({ length: num }, (_, i) => i)
  const swap = (i: number, j: number) => { const t = ix[i]; ix[i] = ix[j]; ix[j] = t }
  const stack: number[] = [], depths: number[] = []
  let pl = 0, pr = num - 1
  let cdepth = num > 0 ? (31 - Math.clz32(num)) * 2 : 0
  for (;;) {
    let popOnly = false
    if (cdepth < 0) { heapArgsort(v, ix, pl, pr - pl + 1); popOnly = true }
    if (!popOnly) {
      while (pr - pl > 15) {
        const pm = pl + ((pr - pl) >> 1)
        if (lt(v[ix[pm]], v[ix[pl]])) swap(pm, pl)
        if (lt(v[ix[pr]], v[ix[pm]])) swap(pr, pm)
        if (lt(v[ix[pm]], v[ix[pl]])) swap(pm, pl)
        const vp = v[ix[pm]]
        let pi = pl, pj = pr - 1
        swap(pm, pj)
        for (;;) {
          do pi++; while (lt(v[ix[pi]], vp))
          do pj--; while (lt(vp, v[ix[pj]]))
          if (pi >= pj) break
          swap(pi, pj)
        }
        swap(pi, pr - 1)
        // the larger side waits on the stack
        if (pi - pl < pr - pi) { stack.push(pi + 1, pr); pr = pi - 1 } else { stack.push(pl, pi - 1); pl = pi + 1 }
        depths.push(--cdepth)
      }
      for (let pi = pl + 1; pi <= pr; pi++) {
        const vi = ix[pi], vp = v[vi]
        let pj = pi
        while (pj > pl && lt(vp, v[ix[pj - 1]])) { ix[pj] = ix[pj - 1]; pj-- }
        ix[pj] = vi
      }
    }
    if (!stack.length) break
    pr = stack.pop()!
    pl = stack.pop()!
    cdepth = depths.pop()!
  }
  return ix
}
/** rows sorted by one numeric key with the unstable sort (rows whose key is NaN go last, in order) */
export function sortByQuick<T>(rows: readonly T[], key: (r: T) => number, ascending = true): T[] {
  const ok = rows.filter((r) => !Number.isNaN(key(r)))
  const nan = rows.filter((r) => Number.isNaN(key(r)))
  const src = ascending ? ok : [...ok].reverse()
  const out = argsortQuick(src.map(key)).map((i) => src[i])
  if (!ascending) out.reverse()
  return [...out, ...nan]
}
