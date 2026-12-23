// The search: covariance matrix adaptation (CMA-ES), as published by Hansen, over numbers from 0 to 1. It draws
// a handful of points round where it stands, moves toward the better half, and learns from the moves that
// worked which way and how far to draw next.

/** a repeatable source of numbers from 0 to 1 */
export function randomFrom(seed: number): () => number {
  let s = seed >>> 0 || 1
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

/** the eigenvectors (columns) and eigenvalues of a symmetric matrix, by Jacobi rotations */
export function eigen(M: number[][]): { values: number[]; vectors: number[][] } {
  const n = M.length, A = M.map((r) => [...r]), V: number[][] = M.map((_, i) => M.map((__, j) => (i === j ? 1 : 0)))
  for (let sweep = 0; sweep < 30; sweep++) {
    let off = 0
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) off += A[i][j] ** 2
    if (off < 1e-18) break
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(A[p][q]) < 1e-15) continue
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c
      for (let k = 0; k < n; k++) { const x = A[k][p], y = A[k][q]; A[k][p] = c * x - s * y; A[k][q] = s * x + c * y }
      for (let k = 0; k < n; k++) { const x = A[p][k], y = A[q][k]; A[p][k] = c * x - s * y; A[q][k] = s * x + c * y }
      for (let k = 0; k < n; k++) { const x = V[k][p], y = V[k][q]; V[k][p] = c * x - s * y; V[k][q] = s * x + c * y }
    }
  }
  return { values: A.map((r, i) => r[i]), vectors: V }
}

const fold = (x: number) => { const y = Math.abs(x) % 2; return y > 1 ? 2 - y : y }

export class Search {
  best: { cost: number; at: number[] }
  /** how many rounds have passed since the best one moved by a tenth */
  still = 0
  private readonly free: number[]
  private readonly n: number
  private readonly mu: number
  private readonly w: number[]
  private readonly k: { eff: number; cs: number; ds: number; cc: number; c1: number; cmu: number; chi: number }
  private C: number[][]
  private mean: number[]
  private ps: number[]
  private pc: number[]
  private rounds = 0
  private mark: number

  /** `held`: the places that keep the value they start with (a choice, not an amount) */
  constructor(start: { cost: number; at: number[] }, held: number[], private readonly random: () => number, private sigma = 0.2, readonly size = 24) {
    this.best = { cost: start.cost, at: [...start.at] }
    this.mark = start.cost
    this.free = start.at.map((_, i) => i).filter((i) => !held.includes(i))
    const n = (this.n = this.free.length), mu = (this.mu = size >> 1)
    const raw = Array.from({ length: mu }, (_, i) => Math.log(mu + 0.5) - Math.log(i + 1)), sum = raw.reduce((a, b) => a + b, 0)
    this.w = raw.map((x) => x / sum)
    const eff = 1 / this.w.reduce((a, x) => a + x * x, 0), cs = (eff + 2) / (n + eff + 5), c1 = 2 / ((n + 1.3) ** 2 + eff)
    this.k = { eff, cs, c1, ds: 1 + 2 * Math.max(0, Math.sqrt((eff - 1) / (n + 1)) - 1) + cs, cc: (4 + eff / n) / (n + 4 + (2 * eff) / n), cmu: Math.min(1 - c1, (2 * (eff - 2 + 1 / eff)) / ((n + 2) ** 2 + eff)), chi: Math.sqrt(n) * (1 - 1 / (4 * n) + 1 / (21 * n * n)) }
    this.mean = this.free.map((i) => start.at[i])
    this.C = this.free.map((_, i) => this.free.map((__, j) => (i === j ? 1 : 0)))
    this.ps = this.free.map(() => 0)
    this.pc = this.free.map(() => 0)
  }

  private normal() { return Math.sqrt(-2 * Math.log(1 - this.random())) * Math.cos(2 * Math.PI * this.random()) }

  /** One round: `score` answers the cost of every point it is handed. */
  async round(score: (points: number[][]) => Promise<number[]>): Promise<void> {
    const { n, mu, w, k } = this
    const { values, vectors: B } = eigen(this.C), D = values.map((x) => Math.sqrt(Math.max(x, 1e-12)))
    const drawn = Array.from({ length: this.size }, () => {
      const z = D.map((d) => d * this.normal())
      const x = this.mean.map((m, i) => fold(m + this.sigma * z.reduce((s, zj, j) => s + B[i][j] * zj, 0)))
      const at = [...this.best.at]
      this.free.forEach((g, i) => { at[g] = x[i] })
      return { at, y: x.map((v, i) => (v - this.mean[i]) / this.sigma) }
    })
    const costs = await score(drawn.map((d) => d.at))
    const order = costs.map((_, i) => i).sort((a, b) => costs[a] - costs[b])
    if (costs[order[0]] < this.best.cost) this.best = { cost: costs[order[0]], at: drawn[order[0]].at }
    if (this.best.cost < this.mark - 0.1) { this.mark = this.best.cost; this.still = 0 } else this.still++
    const top = order.slice(0, mu).map((i) => drawn[i].y)
    const step = this.mean.map((_, i) => top.reduce((s, y, r) => s + w[r] * y[i], 0))
    this.mean = this.mean.map((m, i) => Math.min(1, Math.max(0, m + this.sigma * step[i])))
    this.rounds++
    // the step with the shape of the cloud taken out of it
    const inB = D.map((d, j) => step.reduce((s, y, i) => s + B[i][j] * y, 0) / d)
    const white = step.map((_, i) => inB.reduce((s, x, j) => s + B[i][j] * x, 0))
    this.ps = this.ps.map((p, i) => (1 - k.cs) * p + Math.sqrt(k.cs * (2 - k.cs) * k.eff) * white[i])
    const len = Math.hypot(...this.ps), on = len / Math.sqrt(1 - (1 - k.cs) ** (2 * this.rounds)) < (1.4 + 2 / (n + 1)) * k.chi ? 1 : 0
    this.pc = this.pc.map((p, i) => (1 - k.cc) * p + on * Math.sqrt(k.cc * (2 - k.cc) * k.eff) * step[i])
    this.C = this.C.map((r, i) => r.map((c, j) => (1 - k.c1 - k.cmu) * c + k.c1 * this.pc[i] * this.pc[j] + k.cmu * top.reduce((s, y, q) => s + w[q] * y[i] * y[j], 0)))
    this.sigma = Math.min(0.4, this.sigma * Math.exp((k.cs / k.ds) * (len / k.chi - 1)))
  }
}
