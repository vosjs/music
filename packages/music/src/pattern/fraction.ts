// Exact rational time. Numerator and denominator are BigInts, always reduced, denominator > 0.
// Floats are converted to the simplest fraction that rounds back to the same double (so 0.1 -> 1/10,
// 1/96 -> 1/96), which keeps sums like 0.25 + 0.75 exact.

const big0 = 0n
const big1 = 1n

function gcd(a: bigint, b: bigint): bigint {
  if (a < big0) a = -a
  if (b < big0) b = -b
  while (b !== big0) {
    const t = a % b
    a = b
    b = t
  }
  return a
}

export class Fraction {
  readonly n: bigint
  readonly d: bigint
  private constructor(n: bigint, d: bigint) {
    this.n = n
    this.d = d
  }

  static of(n: bigint, d: bigint = big1): Fraction {
    if (d === big0) throw new Error('fraction: division by zero')
    if (d < big0) {
      n = -n
      d = -d
    }
    if (d === big1) return new Fraction(n, d)
    const g = gcd(n, d)
    return g === big1 ? new Fraction(n, d) : new Fraction(n / g, d / g)
  }

  static int(i: number): Fraction {
    return new Fraction(BigInt(i), big1)
  }

  /** Simplest fraction p/q with p/q === x as a double (continued-fraction convergents). */
  static fromNumber(x: number): Fraction {
    if (!Number.isFinite(x)) throw new Error(`fraction: not a finite number: ${x}`)
    if (Number.isInteger(x)) return new Fraction(BigInt(x), big1)
    const neg = x < 0
    const ax = Math.abs(x)
    // convergents h/k
    let h0 = big0, h1 = big1, k0 = big1, k1 = big0
    let r = ax
    for (let i = 0; i < 64; i++) {
      const a = Math.floor(r)
      const ab = BigInt(a)
      const h2 = ab * h1 + h0
      const k2 = ab * k1 + k0
      h0 = h1; h1 = h2; k0 = k1; k1 = k2
      if (Number(h1) / Number(k1) === ax) break
      const frac = r - a
      if (frac === 0) break
      r = 1 / frac
      if (!Number.isFinite(r)) break
    }
    if (Number(h1) / Number(k1) !== ax) return exactDyadic(x)
    return Fraction.of(neg ? -h1 : h1, k1)
  }

  static from(x: Fraction | number | bigint): Fraction {
    if (x instanceof Fraction) return x
    if (typeof x === 'bigint') return new Fraction(x, big1)
    return Fraction.fromNumber(x)
  }

  add(o: Fraction): Fraction {
    if (this.d === o.d) return Fraction.of(this.n + o.n, this.d)
    return Fraction.of(this.n * o.d + o.n * this.d, this.d * o.d)
  }
  sub(o: Fraction): Fraction {
    if (this.d === o.d) return Fraction.of(this.n - o.n, this.d)
    return Fraction.of(this.n * o.d - o.n * this.d, this.d * o.d)
  }
  mul(o: Fraction): Fraction {
    return Fraction.of(this.n * o.n, this.d * o.d)
  }
  div(o: Fraction): Fraction {
    return Fraction.of(this.n * o.d, this.d * o.n)
  }
  neg(): Fraction {
    return new Fraction(-this.n, this.d)
  }
  cmp(o: Fraction): number {
    const a = this.n * o.d
    const b = o.n * this.d
    return a < b ? -1 : a > b ? 1 : 0
  }
  eq(o: Fraction): boolean {
    return this.n === o.n && this.d === o.d
  }
  lt(o: Fraction): boolean {
    return this.cmp(o) < 0
  }
  lte(o: Fraction): boolean {
    return this.cmp(o) <= 0
  }
  gt(o: Fraction): boolean {
    return this.cmp(o) > 0
  }
  gte(o: Fraction): boolean {
    return this.cmp(o) >= 0
  }
  min(o: Fraction): Fraction {
    return this.lte(o) ? this : o
  }
  max(o: Fraction): Fraction {
    return this.gte(o) ? this : o
  }
  /** Largest integer <= this. */
  floor(): Fraction {
    return new Fraction(floorDiv(this.n, this.d), big1)
  }
  ceil(): Fraction {
    return new Fraction(-floorDiv(-this.n, this.d), big1)
  }
  /** Start of the cycle this time is in. */
  sam(): Fraction {
    return this.floor()
  }
  nextSam(): Fraction {
    return new Fraction(floorDiv(this.n, this.d) + big1, big1)
  }
  /** Position within the cycle, in [0, 1). */
  cyclePos(): Fraction {
    return this.sub(this.floor())
  }
  isZero(): boolean {
    return this.n === big0
  }
  isInteger(): boolean {
    return this.d === big1
  }
  valueOf(): number {
    if (this.d === big1) return Number(this.n)
    // keep precision for huge numerators/denominators
    const q = Number(this.n) / Number(this.d)
    if (Number.isFinite(q)) return q
    return Number((this.n * 10n ** 18n) / this.d) / 1e18
  }
  toNumber(): number {
    return this.valueOf()
  }
  toString(): string {
    return this.d === big1 ? `${this.n}` : `${this.n}/${this.d}`
  }
}

function floorDiv(n: bigint, d: bigint): bigint {
  const q = n / d
  return (n % d !== big0 && (n < big0) !== (d < big0)) ? q - big1 : q
}

function exactDyadic(x: number): Fraction {
  // exact binary value of the double
  const buf = new DataView(new ArrayBuffer(8))
  buf.setFloat64(0, x)
  const hi = buf.getUint32(0)
  const lo = buf.getUint32(4)
  const sign = hi >>> 31 ? -1n : 1n
  const exp = (hi >>> 20) & 0x7ff
  let mant = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo)
  let e: number
  if (exp === 0) e = -1074
  else {
    mant |= 1n << 52n
    e = exp - 1075
  }
  if (e >= 0) return Fraction.of(sign * (mant << BigInt(e)))
  return Fraction.of(sign * mant, 1n << BigInt(-e))
}

export const F = (x: Fraction | number | bigint): Fraction => Fraction.from(x)
export const ZERO = Fraction.int(0)
export const ONE = Fraction.int(1)
