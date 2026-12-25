// The Pattern core: a pattern is a function from a query span (in cycles) to the events (haps) active
// in it. Everything else (sequences, time transforms, structure, arithmetic, controls) is built from
// a few primitives below. Written from Strudel's/Tidal's public documentation and black-box tests.

import { F, Fraction } from './fraction.ts'
import { perlinAt, randAt } from './random.ts'
import { Hap, TimeSpan } from './span.ts'
import { isNoteName, midiToFlatName, scaleNote, toMidi, unknownChords, voiceChord } from './theory.ts'

export type Time = Fraction | number
type Query<T> = (span: TimeSpan) => Hap<T>[]

/** Sentinel for "drop this hap" in value functions. */
const DROP = Symbol('drop')

export class Pattern<T = any> {
  readonly query: Query<T>
  /** set on a pattern that holds one value for all time (pure, and fmap of it): reads that value */
  readonly constant?: () => T
  constructor(query: Query<T>, constant?: () => T) {
    this.query = query
    this.constant = constant
  }

  queryArc(begin: Time, end: Time): Hap<T>[] {
    return this.query(new TimeSpan(F(begin), F(end)))
  }

  // ------------------------------------------------------------ primitives
  splitQueries(): Pattern<T> {
    return new Pattern((span) => span.cycles().flatMap((s) => this.query(s)))
  }
  withQuerySpan(f: (s: TimeSpan) => TimeSpan): Pattern<T> {
    return new Pattern((span) => this.query(f(span)))
  }
  withQueryTime(f: (t: Fraction) => Fraction): Pattern<T> {
    return new Pattern((span) => this.query(span.withTime(f)))
  }
  withHapSpan(f: (s: TimeSpan) => TimeSpan): Pattern<T> {
    return new Pattern((span) => this.query(span).map((h) => h.withSpan(f)))
  }
  withHapTime(f: (t: Fraction) => Fraction): Pattern<T> {
    return this.withHapSpan((s) => s.withTime(f))
  }
  withHaps(f: (haps: Hap<T>[], span: TimeSpan) => Hap<any>[]): Pattern<any> {
    return new Pattern((span) => f(this.query(span), span))
  }
  fmap<U>(f: (v: T) => U): Pattern<U> {
    const held = this.constant
    return new Pattern((span) => this.query(span).map((h) => h.withValue(f)), held && (() => f(held())))
  }
  withValue<U>(f: (v: T) => U): Pattern<U> {
    return this.fmap(f)
  }
  filterHaps(pred: (h: Hap<T>) => boolean): Pattern<T> {
    return new Pattern((span) => this.query(span).filter(pred))
  }
  filterValues(pred: (v: T) => boolean): Pattern<T> {
    return this.filterHaps((h) => pred(h.value))
  }
  /** Drops haps whose value is the DROP sentinel. */
  private dropped(): Pattern<T> {
    return this.filterHaps((h) => (h.value as unknown) !== DROP)
  }
  onsetsOnly(): Pattern<T> {
    return this.filterHaps((h) => h.hasOnset())
  }

  /** Structure from this pattern; `other` is sampled over each hap's whole. */
  appLeft<U, V>(other: Pattern<U>, f: (a: T, b: U) => V): Pattern<V> {
    const held = other.constant
    return new Pattern((span) => {
      const out: Hap<V>[] = []
      for (const h of this.query(span)) {
        // A constant is cut at the cycle lines. Cutting only the part asked for gives the same pieces as cutting
        // the whole note; the whole of a note 96 bars long, scanned again for each of its 96 pieces by every
        // control on it, cost the square of its length.
        if (held && h.part.begin.lt(h.part.end)) {
          const value = held()
          for (const part of h.part.cycles()) out.push(new Hap(h.whole, part, f(h.value, value)))
          continue
        }
        for (const o of other.query(h.wholeOrPart())) {
          const part = h.part.intersection(o.part)
          if (!part) continue
          out.push(new Hap(h.whole, part, f(h.value, o.value)))
        }
      }
      return out
    })
  }
  /** Structure from `other`. */
  appRight<U, V>(other: Pattern<U>, f: (a: T, b: U) => V): Pattern<V> {
    return new Pattern((span) => {
      const out: Hap<V>[] = []
      for (const o of other.query(span)) {
        for (const h of this.query(o.wholeOrPart())) {
          const part = o.part.intersection(h.part)
          if (!part) continue
          out.push(new Hap(o.whole, part, f(h.value, o.value)))
        }
      }
      return out
    })
  }
  /** Structure from both: wholes intersect. */
  appBoth<U, V>(other: Pattern<U>, f: (a: T, b: U) => V): Pattern<V> {
    return new Pattern((span) => {
      const out: Hap<V>[] = []
      const right = other.query(span)
      for (const h of this.query(span)) {
        for (const o of right) {
          const part = h.part.intersection(o.part)
          if (!part) continue
          let whole: TimeSpan | undefined
          if (h.whole && o.whole) {
            whole = h.whole.intersection(o.whole)
            if (!whole) continue
          } else whole = h.whole ?? o.whole
          out.push(new Hap(whole, part, f(h.value, o.value)))
        }
      }
      return out
    })
  }

  /** Pattern of patterns -> pattern: inner structure, limited to the outer haps' parts. */
  innerJoin<U>(this: Pattern<Pattern<U>>): Pattern<U> {
    return new Pattern((span) => {
      const out: Hap<U>[] = []
      for (const outer of this.query(span)) {
        for (const inner of outer.value.query(outer.part)) {
          const part = inner.part.intersection(span)
          if (!part) continue
          out.push(new Hap(inner.whole, part, inner.value))
        }
      }
      return out
    })
  }
  /** Pattern of patterns -> pattern: outer structure (wholes), inner values sampled at the outer onset. */
  outerJoin<U>(this: Pattern<Pattern<U>>): Pattern<U> {
    return new Pattern((span) => {
      const out: Hap<U>[] = []
      for (const outer of this.query(span)) {
        const t = outer.wholeOrPart().begin
        for (const inner of outer.value.query(new TimeSpan(t, t))) {
          out.push(new Hap(outer.whole, outer.part, inner.value))
        }
      }
      return out
    })
  }
  /** Pattern of patterns -> pattern: each inner pattern's cycle is squeezed into the outer hap. */
  squeezeJoin<U>(this: Pattern<Pattern<U>>): Pattern<U> {
    return new Pattern((span) => {
      const out: Hap<U>[] = []
      for (const outer of this.query(span)) {
        const w = outer.wholeOrPart()
        const inner = focusSpan(outer.value, w)
        for (const h of inner.query(outer.part)) {
          const part = h.part.intersection(outer.part)
          if (!part) continue
          const whole = h.whole && outer.whole ? h.whole.intersection(outer.whole) : h.whole
          if (h.whole && outer.whole && !whole) continue
          out.push(new Hap(whole, part, h.value))
        }
      }
      return out
    })
  }

  // ------------------------------------------------------------ time
  _fast(factor: Time): Pattern<T> {
    const f = F(factor)
    if (f.isZero()) return silence
    if (f.lt(F(0))) return this._fast(f.neg()).rev()
    return this.withQueryTime((t) => t.mul(f)).withHapTime((t) => t.div(f))
  }
  _slow(factor: Time): Pattern<T> {
    const f = F(factor)
    if (f.isZero()) return silence
    return this._fast(F(1).div(f))
  }
  _early(offset: Time): Pattern<T> {
    const o = F(offset)
    if (o.isZero()) return this
    return this.withQueryTime((t) => t.add(o)).withHapTime((t) => t.sub(o))
  }
  _late(offset: Time): Pattern<T> {
    return this._early(F(offset).neg())
  }
  /** Squeezes each cycle into [b, e) of the same cycle (0 <= b <= e <= 1), leaving the rest silent. */
  _compress(b: Time, e: Time): Pattern<T> {
    const B = F(b)
    const E = F(e)
    if (B.gt(E) || B.lt(F(0)) || E.gt(F(1)) || B.eq(E)) return silence
    const d = E.sub(B)
    return new Pattern<T>((span) => {
      const c = span.begin.sam()
      const lo = c.add(B)
      const hi = c.add(E)
      const qb = span.begin.max(lo)
      const qe = span.end.min(hi)
      if (qb.gt(qe)) return []
      if (qb.eq(qe) && !(span.begin.eq(span.end) && qb.lt(hi))) return []
      const toInner = (t: Fraction) => c.add(t.sub(lo).div(d))
      const toOuter = (t: Fraction) => lo.add(t.sub(c).mul(d))
      return this.query(new TimeSpan(toInner(qb), toInner(qe))).map((h) => h.withSpan((s) => s.withTime(toOuter)))
    }).splitQueries()
  }
  rev(): Pattern<T> {
    return new Pattern<T>((span) => {
      const c = span.begin.sam()
      const next = c.add(F(1))
      const reflect = (t: Fraction) => c.add(next.sub(t))
      const q = new TimeSpan(reflect(span.end), reflect(span.begin))
      return this.query(q).map((h) => h.withSpan((s) => new TimeSpan(reflect(s.end), reflect(s.begin))))
    }).splitQueries()
  }
  _ply(n: Time): Pattern<T> {
    return this.fmap((v) => pure(v)._fast(n)).squeezeJoin()
  }
  _segment(n: Time): Pattern<T> {
    return this.struct(pure(true)._fast(n))
  }
  _chop(n: number): Pattern<T> {
    const k = Number(n)
    return this.fmap((v: any) => {
      const b0 = typeof v === 'object' && v && typeof v.begin === 'number' ? v.begin : 0
      const e0 = typeof v === 'object' && v && typeof v.end === 'number' ? v.end : 1
      const w = e0 - b0
      const parts: Pattern[] = []
      for (let i = 0; i < k; i++) parts.push(pure({ ...v, begin: b0 + (i / k) * w, end: b0 + ((i + 1) / k) * w }))
      return fastcat(...parts)
    }).squeezeJoin()
  }
  inside(n: Time, f: (p: Pattern<T>) => Pattern<T>): Pattern<T> {
    return f(this._slow(n))._fast(n)
  }
  outside(n: Time, f: (p: Pattern<T>) => Pattern<T>): Pattern<T> {
    return this.inside(F(1).div(F(n)), f)
  }

  // ------------------------------------------------------------ structure
  /** Structure from a boolean-ish pattern; keeps this pattern's values where it is truthy. */
  struct(bools: any): Pattern<T> {
    return (reify(bools) as Pattern<any>).appLeft(this, (b, v) => (truthy(b) ? v : DROP) as any).dropped() as Pattern<T>
  }
  /** Keeps this pattern's structure where the boolean-ish pattern is truthy. */
  mask(bools: any): Pattern<T> {
    return this.appLeft(reify(bools), (v, b) => (truthy(b) ? v : DROP) as any).dropped()
  }
  superimpose(...fs: ((p: Pattern<T>) => Pattern<any>)[]): Pattern<any> {
    return stack(this, ...fs.map((f) => f(this)))
  }
  layer(...fs: ((p: Pattern<T>) => Pattern<any>)[]): Pattern<any> {
    return stack(...fs.map((f) => f(this)))
  }
  off(t: any, f: (p: Pattern<T>) => Pattern<any>): Pattern<any> {
    return stack(this, f(this.late(t)))
  }
  juxBy(by: any, f: (p: Pattern<T>) => Pattern<any>): Pattern<any> {
    const b = typeof by === 'number' ? by : Number(by)
    const left = this.fmap((v: any) => ({ ...v, pan: (v.pan ?? 0.5) - b / 2 }))
    const right = f(this).fmap((v: any) => ({ ...v, pan: (v.pan ?? 0.5) + b / 2 }))
    return stack(left, right)
  }
  jux(f: (p: Pattern<T>) => Pattern<any>): Pattern<any> {
    return this.juxBy(1, f)
  }
  firstOf(n: any, f: (p: Pattern<T>) => Pattern<T>): Pattern<T> {
    return patternified(n, (k: number) => {
      const applied = f(this)
      return new Pattern<T>((span) => {
        const c = Number(span.begin.sam().valueOf())
        return (((c % k) + k) % k === 0 ? applied : this).query(span)
      }).splitQueries()
    })
  }
  every(n: any, f: (p: Pattern<T>) => Pattern<T>): Pattern<T> {
    return this.firstOf(n, f)
  }
  lastOf(n: any, f: (p: Pattern<T>) => Pattern<T>): Pattern<T> {
    return patternified(n, (k: number) => {
      const applied = f(this)
      return new Pattern<T>((span) => {
        const c = Number(span.begin.sam().valueOf())
        return (((c % k) + k) % k === k - 1 ? applied : this).query(span)
      }).splitQueries()
    })
  }

  // ------------------------------------------------------------ randomness
  /** Keeps haps whose random value (at the hap's start) is >= amount. */
  _degradeByWith(r: Pattern<number>, amount: number): Pattern<T> {
    return this.appLeft(r, (v, x) => (x >= amount ? v : DROP) as any).dropped()
  }
  _undegradeByWith(r: Pattern<number>, amount: number): Pattern<T> {
    return this.appLeft(r, (v, x) => (x < amount ? v : DROP) as any).dropped()
  }
  degradeBy(amount: any): Pattern<T> {
    return patternified(amount, (a: number) => this._degradeByWith(rand, a))
  }
  undegradeBy(amount: any): Pattern<T> {
    return patternified(amount, (a: number) => this._undegradeByWith(rand, a))
  }
  degrade(): Pattern<T> {
    return this.degradeBy(0.5)
  }
  sometimesBy(amount: any, f: (p: Pattern<T>) => Pattern<any>): Pattern<any> {
    return patternified(amount, (a: number) => stack(this._degradeByWith(rand, a), f(this._undegradeByWith(rand, a))))
  }
  sometimes(f: (p: Pattern<T>) => Pattern<any>) {
    return this.sometimesBy(0.5, f)
  }
  often(f: (p: Pattern<T>) => Pattern<any>) {
    return this.sometimesBy(0.75, f)
  }
  rarely(f: (p: Pattern<T>) => Pattern<any>) {
    return this.sometimesBy(0.25, f)
  }

  // ------------------------------------------------------------ values
  /** Sets controls: structure from this pattern, values merged (right wins). */
  set(other: any): Pattern<any> {
    return this.appLeft(reify(other), (a: any, b: any) => mergeValues(a, b))
  }
  add(other: any): Pattern<any> {
    return this.appLeft(reify(other), (a, b) => numOp(a, b, (x, y) => (typeof x === 'string' && typeof y === 'string' ? x + y : toMidi(x) + toMidi(y))))
  }
  sub(other: any): Pattern<any> {
    return this.appLeft(reify(other), (a, b) => numOp(a, b, (x, y) => toMidi(x) - toMidi(y)))
  }
  mul(other: any): Pattern<any> {
    return this.appLeft(reify(other), (a, b) => numOp(a, b, (x, y) => toMidi(x) * toMidi(y)))
  }
  div(other: any): Pattern<any> {
    return this.appLeft(reify(other), (a, b) => numOp(a, b, (x, y) => toMidi(x) / toMidi(y)))
  }
  range(min: any, max: any): Pattern<any> {
    if (typeof min === 'number' && typeof max === 'number') return this.fmap((v: any) => v * (max - min) + min)
    return this.mul(reify(max).sub(min)).add(min)
  }
  /** Bipolar (-1..1) to unipolar and the other way. */
  toBipolar(): Pattern<any> {
    return this.fmap((v: any) => v * 2 - 1)
  }
  fromBipolar(): Pattern<any> {
    return this.fmap((v: any) => (v + 1) / 2)
  }

  // ------------------------------------------------------------ harmony
  /** chord symbols -> notes: all voicing notes as names, or with `n` the n-th note as a MIDI number. */
  voicing(): Pattern<any> {
    return new Pattern((span) => {
      const out: Hap[] = []
      for (const h of this.query(span)) {
        const v: any = h.value
        const sym = typeof v === 'object' && v ? v.chord : v
        if (typeof sym !== 'string') continue
        const notes = voiceChord(sym, v.anchor !== undefined ? toMidi(v.anchor) : 72, v.mode ?? 'below')
        if (!notes) {
          unknownChords.add(sym)
          continue
        }
        const { chord: _c, n, anchor: _a, mode: _m, dict: _d, ...rest } = typeof v === 'object' ? v : ({} as any)
        if (typeof n === 'number') {
          const len = notes.length
          const oct = Math.floor(n / len)
          const idx = Math.round(n) - oct * len
          out.push(h.setValue({ ...rest, note: notes[((idx % len) + len) % len] + 12 * oct }))
        } else {
          for (const m of notes) out.push(h.setValue({ ...rest, note: midiToFlatName(m) }))
        }
      }
      return out
    })
  }
  /** Scale degrees (n) -> note names in the given scale, e.g. "A3:minor". */
  scale(name: any): Pattern<any> {
    return this.appLeft(reify(name), (v: any, sc: any) => {
      const scs = Array.isArray(sc) ? sc.join(':') : String(sc)
      if (typeof v === 'object' && v) {
        const { n, ...rest } = v
        if (n === undefined) return v
        const note = scaleNote(Number(n), scs)
        return note === undefined ? DROP : { ...rest, note }
      }
      return scaleNote(Number(v), scs) ?? DROP
    }).dropped()
  }

  // ------------------------------------------------------------ misc
  log(): Pattern<T> {
    return this
  }
}

// ---------------------------------------------------------------- helpers

function truthy(b: any): boolean {
  if (b === undefined || b === null || b === false || b === 0 || b === '0' || b === 'false' || b === '~') return false
  return true
}

function isPlainObject(x: any): x is Record<string, any> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

function mergeValues(a: any, b: any): any {
  if (isPlainObject(a) && isPlainObject(b)) return { ...a, ...b }
  return b
}

/** Arithmetic on values: objects combine key by key (union for keys on one side only); an object
 *  combined with a plain number stays unchanged (as Strudel does); plain values use `op`. */
function numOp(a: any, b: any, op: (x: any, y: any) => any): any {
  if (isPlainObject(a)) {
    if (!isPlainObject(b)) return a
    const out: Record<string, any> = { ...a }
    for (const k of Object.keys(b)) out[k] = k in a ? op(a[k], b[k]) : b[k]
    return out
  }
  if (isPlainObject(b)) return b
  if (Array.isArray(a) || Array.isArray(b)) return a
  return op(a, b)
}

/** Maps the inner pattern's cycle (the one the span starts in) onto `span`. */
function focusSpan<T>(pat: Pattern<T>, span: TimeSpan): Pattern<T> {
  const b = span.begin
  const d = span.end.sub(span.begin)
  if (d.isZero()) return silence
  const c = b.sam()
  const toInner = (t: Fraction) => c.add(t.sub(b).div(d))
  const toOuter = (t: Fraction) => b.add(t.sub(c).mul(d))
  return new Pattern((q) => pat.query(q.withTime(toInner)).map((h) => h.withSpan((s) => s.withTime(toOuter))))
}

/** Calls fn with plain argument values; patterned arguments are joined (inner join). */
export function patternified<R>(arg: any, fn: (v: any) => Pattern<R>): Pattern<R> {
  if (typeof arg === 'number' || arg instanceof Fraction || typeof arg === 'boolean') return fn(arg)
  if (Array.isArray(arg) && arg.every((x) => typeof x === 'number')) return fn(arg)
  const p = reify(arg)
  return p.fmap((v: any) => fn(v)).innerJoin()
}
function patternified2<R>(a: any, b: any, fn: (x: any, y: any) => Pattern<R>): Pattern<R> {
  const plain = (x: any) => typeof x === 'number' || x instanceof Fraction
  if (plain(a) && plain(b)) return fn(a, b)
  return reify(a).appLeft(reify(b), (x: any, y: any) => [x, y]).fmap(([x, y]: any) => fn(x, y)).innerJoin()
}

// patterned versions of the time methods (declared here, attached to the prototype below)
export interface Pattern<T> {
    fast(f: any): Pattern<T>
    slow(f: any): Pattern<T>
    early(t: any): Pattern<T>
    late(t: any): Pattern<T>
    ply(n: any): Pattern<T>
    segment(n: any): Pattern<T>
    seg(n: any): Pattern<T>
    chop(n: any): Pattern<T>
    striate(n: any): Pattern<T>
    slice(n: any, idx: any): Pattern<any>
    loopAt(n: any): Pattern<any>
    compress(b: any, e: any): Pattern<T>
    swingBy(x: any, n: any): Pattern<T>
    swing(n: any): Pattern<T>
    hurry(f: any): Pattern<any>
    euclid(k: any, n: any): Pattern<T>
    euclidRot(k: any, n: any, r: any): Pattern<T>
    iter(n: any): Pattern<T>
    palindrome(): Pattern<T>
}
const P = Pattern.prototype as any
P.fast = function (f: any) { return patternified(f, (v: any) => this._fast(v)) }
P.slow = function (f: any) { return patternified(f, (v: any) => this._slow(v)) }
P.early = function (t: any) { return patternified(t, (v: any) => this._early(v)) }
P.late = function (t: any) { return patternified(t, (v: any) => this._late(v)) }
P.ply = function (n: any) { return patternified(n, (v: any) => this._ply(v)) }
P.segment = function (n: any) { return patternified(n, (v: any) => this._segment(v)) }
P.seg = P.segment
P.chop = function (n: any) { return patternified(n, (v: any) => this._chop(v)) }
P.striate = function (n: any) {
  return patternified(n, (k: number) => {
    const slices: Pattern[] = []
    for (let i = 0; i < k; i++) slices.push(this.fmap((v: any) => ({ ...v, begin: i / k, end: (i + 1) / k })))
    return fastcat(...slices)
  })
}
/** `slice(n, indices)`: cuts the sample into n equal slices and plays slice i at each event of the index pattern
 *  (the structure comes from the index pattern; a rest is silence). Meaning from strudel.cc's docs. */
P.slice = function (n: any, idx: any) {
  return patternified(n, (k: number) => {
    const K = Math.max(1, Number(k))
    return (reify(idx) as Pattern<any>).appLeft(this, (i: any, v: any) => {
      const j = ((Math.floor(Number(i)) % K) + K) % K
      return { ...(typeof v === 'object' && v ? v : { s: v }), begin: j / K, end: (j + 1) / K }
    })
  })
}
/** Tempo in cycles per second, read at query time by functions that depend on it (loopAt). The
 *  evaluator sets it from setcpm/setcps. */
let currentCps = 0.5
export function setCps(cps: number) {
  currentCps = cps
}
export function getCps() {
  return currentCps
}
P.loopAt = function (n: any) {
  // speed is relative to the cycle length (unit "c"): 1/n of a sample per cycle at the current tempo
  return patternified(n, (v: any) => {
    const slowed = this._slow(v)
    return new Pattern((span) => slowed.set({ speed: (1 / Number(v)) * currentCps, unit: 'c' }).query(span))
  })
}
P.compress = function (b: any, e: any) { return patternified2(b, e, (x, y) => this._compress(x, y)) }
P.swingBy = function (x: any, n: any) {
  return patternified2(x, n, (a, b) => this.inside(b, (p: Pattern) => p.late(fastcat(0, Number(a) / 2))))
}
P.swing = function (n: any) { return this.swingBy(1 / 3, n) }
P.hurry = function (f: any) {
  return patternified(f, (v: any) => this._fast(v).set({ speed: v }))
}
P.euclid = function (k: any, n: any) { return this.struct(euclidPattern(k, n, 0)) }
P.euclidRot = function (k: any, n: any, r: any) { return this.struct(euclidPattern(k, n, r)) }
P.iter = function (n: any) {
  return patternified(n, (k: number) => slowcat(...Array.from({ length: k }, (_, i) => this._early(F(i).div(F(k))))))
}
P.palindrome = function () {
  return slowcat(this, this.rev())
}

// ---------------------------------------------------------------- constructors

export const silence: Pattern<any> = new Pattern(() => [])

export function pure<T>(value: T): Pattern<T> {
  return new Pattern((span) => span.cycles().map((s) => new Hap(s.wholeCycle(), s, value)), () => value)
}

export function isPattern(x: any): x is Pattern {
  return x instanceof Pattern
}

// set by mini.ts (avoids a circular import)
let miniParser: ((s: string) => Pattern) | undefined
export function setMiniParser(f: (s: string) => Pattern) {
  miniParser = f
}

/** Anything to a pattern: strings are mini-notation, arrays sequences, other values constant. */
export function reify(x: any): Pattern<any> {
  if (x instanceof Pattern) return x
  if (typeof x === 'string') {
    if (!miniParser) throw new Error('mini-notation parser not loaded')
    return miniParser(x)
  }
  if (Array.isArray(x)) return fastcat(...x)
  return pure(x)
}

export function stack(...pats: any[]): Pattern<any> {
  const ps = pats.map(reify)
  return new Pattern((span) => ps.flatMap((p) => p.query(span)))
}

/** One pattern per cycle, each continuing where it left off (pattern i plays its own cycle c / n). */
export function slowcat(...pats: any[]): Pattern<any> {
  const ps = pats.map(reify)
  if (ps.length === 0) return silence
  const n = ps.length
  return new Pattern((span) => {
    const c = Number(span.begin.sam().valueOf())
    const i = ((c % n) + n) % n
    const offset = F(c - Math.floor(c / n))
    return ps[i]._late(offset).query(span)
  }).splitQueries()
}
export const cat = slowcat

/** Each pattern gets a share of the cycle proportional to its weight. */
export function timecat(...pairs: [Time, any][]): Pattern<any> {
  const total = pairs.reduce((s, [w]) => s.add(F(w)), F(0))
  if (total.isZero()) return silence
  let acc = F(0)
  const parts: Pattern[] = []
  for (const [w, p] of pairs) {
    const wf = F(w)
    if (wf.isZero()) continue
    parts.push(reify(p)._compress(acc.div(total), acc.add(wf).div(total)))
    acc = acc.add(wf)
  }
  return stack(...parts)
}

export function fastcat(...pats: any[]): Pattern<any> {
  return timecat(...pats.map((p) => [1, p] as [number, any]))
}
export const seq = fastcat
export const sequence = fastcat

/** Sections played one after another for the given number of cycles each; the whole loops. */
export function arrange(...sections: [Time, any][]): Pattern<any> {
  const total = sections.reduce((s, [n]) => s.add(F(n)), F(0))
  return timecat(...sections.map(([n, p]) => [n, reify(p)._fast(n)] as [Time, any]))._slow(total)
}

/** Polymeter: each layer's steps are spread so that `steps` of them fill a cycle. */
export function polymeterSteps(steps: Time, layers: Pattern[][]): Pattern<any> {
  return stack(...layers.map((l) => (l.length === 0 ? silence : fastcat(...l)._fast(F(steps).div(F(l.length))))))
}

export function run(n: number): Pattern<number> {
  return fastcat(...Array.from({ length: n }, (_, i) => i))
}

// ---------------------------------------------------------------- signals

export function signal<T>(f: (t: number) => T): Pattern<T> {
  return new Pattern((span) => [new Hap(undefined, span, f(span.begin.valueOf()))])
}
const frac = (t: number) => t - Math.floor(t)
export const saw = signal((t) => frac(t))
export const isaw = signal((t) => 1 - frac(t))
export const sine = signal((t) => (Math.sin(Math.PI * 2 * t) + 1) / 2)
export const cosine = sine._early(0.25)
export const tri = signal((t) => {
  const x = frac(t)
  return x < 0.5 ? 2 * x : 2 - 2 * x
})
export const square = signal((t) => Math.floor(frac(t) * 2))
export const rand = signal(randAt)
export const perlin = signal(perlinAt)
export const saw2 = saw.toBipolar()
export const sine2 = sine.toBipolar()
export const cosine2 = cosine.toBipolar()
export const tri2 = tri.toBipolar()
export const square2 = square.toBipolar()
export const isaw2 = isaw.toBipolar()
export const rand2 = rand.toBipolar()

export function irand(n: any): Pattern<number> {
  return patternified(n, (k: number) => rand.fmap((r: number) => Math.floor(r * k)))
}
export function choose(...xs: any[]): Pattern<any> {
  return chooseWith(rand, xs)
}
export function chooseWith(r: Pattern<number>, xs: any[]): Pattern<any> {
  if (xs.length === 0) return silence
  const picked = r.fmap((x: number) => xs[Math.floor(x * xs.length)])
  return xs.some((x) => x instanceof Pattern) ? picked.fmap(reify).innerJoin() : picked
}

// ---------------------------------------------------------------- euclid

/** Bjorklund's algorithm: k onsets spread as evenly as possible over n steps. */
export function bjorklund(k: number, n: number): boolean[] {
  if (k <= 0) return Array(Math.max(n, 0)).fill(false)
  if (k >= n) return Array(n).fill(true)
  let a: boolean[][] = Array.from({ length: k }, () => [true])
  let b: boolean[][] = Array.from({ length: n - k }, () => [false])
  while (b.length > 1) {
    const m = Math.min(a.length, b.length)
    const na: boolean[][] = []
    for (let i = 0; i < m; i++) na.push([...a[i], ...b[i]])
    const rest = a.length > m ? a.slice(m) : b.slice(m)
    a = na
    b = rest
  }
  return [...a.flat(), ...b.flat()]
}

/** Boolean pattern for (k, n, r); the rotation r moves the pattern r steps later in the cycle. */
export function euclidPattern(k: any, n: any, r: any = 0): Pattern<boolean> {
  const make = (kk: number, nn: number, rr: number): Pattern<boolean> => {
    const bits = bjorklund(Math.round(kk), Math.round(nn))
    const len = bits.length
    if (len === 0) return silence
    const rot = ((Math.round(rr) % len) + len) % len
    const rotated = bits.map((_, i) => bits[(i - rot + len) % len])
    return fastcat(...rotated.map((b) => (b ? true : silence)))
  }
  const plain = [k, n, r].every((x) => typeof x === 'number')
  if (plain) return make(k, n, r)
  return reify(k)
    .appLeft(reify(n), (a: any, b: any) => [a, b])
    .appLeft(reify(r), (ab: any, c: any) => [...ab, c])
    .fmap(([a, b, c]: any) => make(a, b, c))
    .innerJoin()
}

export { DROP, isNoteName }
