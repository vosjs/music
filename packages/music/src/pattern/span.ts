import { Fraction } from './fraction.ts'

/** A half-open span of time [begin, end), in cycles. Zero-width spans are allowed (point queries). */
export class TimeSpan {
  readonly begin: Fraction
  readonly end: Fraction
  constructor(begin: Fraction, end: Fraction) {
    this.begin = begin
    this.end = end
  }

  /** Splits the span at cycle boundaries. A zero-width span is returned as is. */
  cycles(): TimeSpan[] {
    if (this.begin.eq(this.end)) return [this]
    const out: TimeSpan[] = []
    let b = this.begin
    while (b.lt(this.end)) {
      const next = b.sam().add(Fraction.int(1))
      const e = next.min(this.end)
      out.push(new TimeSpan(b, e))
      b = e
    }
    return out
  }

  withTime(f: (t: Fraction) => Fraction): TimeSpan {
    return new TimeSpan(f(this.begin), f(this.end))
  }

  /** Intersection, or undefined when the spans do not overlap (touching at a point does not count,
   *  except for zero-width spans that sit inside the other span). */
  intersection(o: TimeSpan): TimeSpan | undefined {
    const b = this.begin.max(o.begin)
    const e = this.end.min(o.end)
    if (b.gt(e)) return undefined
    if (b.eq(e)) {
      // zero-width result: only valid when one of the inputs is itself zero-width and lies inside the other
      if (b.eq(this.end) && this.begin.lt(this.end)) return undefined
      if (b.eq(o.end) && o.begin.lt(o.end)) return undefined
    }
    return new TimeSpan(b, e)
  }

  equals(o: TimeSpan): boolean {
    return this.begin.eq(o.begin) && this.end.eq(o.end)
  }

  duration(): Fraction {
    return this.end.sub(this.begin)
  }

  /** The cycle-long span containing the start of this span. */
  wholeCycle(): TimeSpan {
    const s = this.begin.sam()
    return new TimeSpan(s, s.add(Fraction.int(1)))
  }

  toString(): string {
    return `${this.begin.toString()}-${this.end.toString()}`
  }
}

/** An event: `whole` is the event's full extent (undefined for continuous signals), `part` the
 *  fragment that falls inside the query. */
export class Hap<T = any> {
  readonly whole: TimeSpan | undefined
  readonly part: TimeSpan
  readonly value: T
  constructor(whole: TimeSpan | undefined, part: TimeSpan, value: T) {
    this.whole = whole
    this.part = part
    this.value = value
  }
  wholeOrPart(): TimeSpan {
    return this.whole ?? this.part
  }
  hasOnset(): boolean {
    return this.whole !== undefined && this.whole.begin.eq(this.part.begin)
  }
  withSpan(f: (s: TimeSpan) => TimeSpan): Hap<T> {
    return new Hap(this.whole ? f(this.whole) : undefined, f(this.part), this.value)
  }
  withValue<U>(f: (v: T) => U): Hap<U> {
    return new Hap(this.whole, this.part, f(this.value))
  }
  setValue<U>(v: U): Hap<U> {
    return new Hap(this.whole, this.part, v)
  }
}
