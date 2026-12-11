// Strudel functions for variation and selection: arp/arpWith, pick/pickmod/pickOut/inhabit/squeeze,
// chunk/chunkBack/fastChunk, when, someCyclesBy, wchoose, chooseCycles/randcat, wchooseCycles,
// linger, zoom, ribbon, brak. Written from strudel.cc's documentation and black-box probes
// (src/pattern/probes/variation.js, matched by scripts/pattern-oracle.ts --probes); no Strudel source
// was read. What each probe showed is noted at the function.

import { F, Fraction } from './fraction.ts'
import { randAt } from './random.ts'
import { Hap, TimeSpan } from './span.ts'
import { Pattern, fastcat, patternified, rand, reify, silence, slowcat, stack, type Time } from './pattern.ts'

const truthy = (b: any) => !(b === undefined || b === null || b === false || b === 0 || b === '0' || b === 'false' || b === '~')
const isPlain = (x: any) => typeof x === 'number' || x instanceof Fraction

function patternified2<R>(a: any, b: any, fn: (x: any, y: any) => Pattern<R>): Pattern<R> {
  if (isPlain(a) && isPlain(b)) return fn(a, b)
  return reify(a).appLeft(reify(b), (x: any, y: any) => [x, y]).fmap(([x, y]: any) => fn(x, y)).innerJoin()
}

/** Applies f to the events whose onset lies in [s, e) of their cycle, the rest stay as they are
 *  (Tidal's `within`; events are kept whole, filtered by where they start). */
function within<T>(pat: Pattern<T>, s: Fraction, e: Fraction, f: (p: Pattern<T>) => Pattern<any>): Pattern<any> {
  const inside = (h: Hap) => {
    const p = h.wholeOrPart().begin.cyclePos()
    return p.gte(s) && p.lt(e)
  }
  return stack(f(pat).filterHaps(inside), pat.filterHaps((h) => !inside(h)))
}

/** Haps with the same whole and part, grouped into one hap whose value is the list of the haps. */
function collect<T>(pat: Pattern<T>): Pattern<Hap<T>[]> {
  return new Pattern((span) => {
    const groups: { whole: TimeSpan | undefined; part: TimeSpan; haps: Hap<T>[] }[] = []
    for (const h of pat.query(span)) {
      const g = groups.find((x) => x.part.equals(h.part) && (x.whole === h.whole || (!!x.whole && !!h.whole && x.whole.equals(h.whole))))
      if (g) g.haps.push(h)
      else groups.push({ whole: h.whole, part: h.part, haps: [h] })
    }
    return groups.map((g) => new Hap(g.whole, g.part, g.haps))
  })
}

/** Index into a lookup (array: rounded, clamped or wrapped; object: by key). */
function lookupPattern(lookup: any, i: any, wrap: boolean): Pattern | undefined {
  if (Array.isArray(lookup)) {
    if (lookup.length === 0) return undefined
    const k = Math.round(Number(i))
    const idx = wrap ? ((k % lookup.length) + lookup.length) % lookup.length : Math.max(0, Math.min(lookup.length - 1, k))
    return reify(lookup[idx])
  }
  if (lookup && typeof lookup === 'object') {
    const v = lookup[String(i)]
    return v === undefined ? undefined : reify(v)
  }
  return undefined
}
function picked(indexPat: Pattern, lookup: any, wrap: boolean): Pattern<Pattern> {
  return indexPat.fmap((i: any) => lookupPattern(lookup, i, wrap) ?? silence)
}

/** Weighted choice: index of the first cumulative weight above r * total. */
function weightedIndex(weights: number[], r: number): number {
  const total = weights.reduce((a, b) => a + b, 0)
  let acc = 0
  for (let i = 0; i < weights.length; i++) {
    acc += weights[i]
    if (r * total < acc) return i
  }
  return weights.length - 1
}

declare module './pattern.ts' {
  interface Pattern<T> {
    arpWith(f: (haps: Hap<T>[]) => any): Pattern<any>
    arp(indices: any): Pattern<any>
    pick(lookup: any): Pattern<any>
    pickmod(lookup: any): Pattern<any>
    pickOut(lookup: any): Pattern<any>
    pickmodOut(lookup: any): Pattern<any>
    inhabit(lookup: any): Pattern<any>
    inhabitmod(lookup: any): Pattern<any>
    squeeze(lookup: any): Pattern<any>
    chunk(n: any, f: (p: Pattern<T>) => Pattern<any>): Pattern<any>
    chunkBack(n: any, f: (p: Pattern<T>) => Pattern<any>): Pattern<any>
    fastChunk(n: any, f: (p: Pattern<T>) => Pattern<any>): Pattern<any>
    when(bools: any, f: (p: Pattern<T>) => Pattern<any>): Pattern<any>
    someCyclesBy(amount: any, f: (p: Pattern<T>) => Pattern<any>): Pattern<any>
    someCycles(f: (p: Pattern<T>) => Pattern<any>): Pattern<any>
    linger(fraction: any): Pattern<T>
    zoom(begin: any, end: any): Pattern<T>
    ribbon(offset: any, cycles: any): Pattern<T>
    rib(offset: any, cycles: any): Pattern<T>
    brak(): Pattern<T>
    _zoom(begin: Time, end: Time): Pattern<T>
    _ribbon(offset: Time, cycles: Time): Pattern<T>
  }
}
const P = Pattern.prototype as any

// ------------------------------------------------------------ arp
// Probed: notes that share a whole (a chord, a voicing) are indexed in the order the stack lists them
// (voicing(): low to high); the index wraps (mod the chord size); the structure is the index pattern's,
// clipped to each chord (an index step starting inside a chord plays, with its own length). Negative
// indices make Strudel throw; here they wrap from the top.
P.arpWith = function (this: Pattern, f: (haps: Hap[]) => any) {
  return collect(this)
    .fmap((haps) => reify(f(haps)))
    .innerJoin()
    .fmap((h: any) => (h instanceof Hap ? h.value : h))
}
P.arp = function (this: Pattern, indices: any) {
  const idx = reify(indices)
  return this.arpWith((haps) => idx.fmap((i: any) => haps[((Math.floor(Number(i)) % haps.length) + haps.length) % haps.length]))
}

// ------------------------------------------------------------ pick family (called on the index pattern)
// Probed: `pick` keeps the picked pattern's structure inside each index step (inner join); indices
// round to the nearest integer and clamp to the list (`pickmod` wraps); a lookup object is keyed by
// name; `pickOut` takes the index pattern's structure (outer join); `inhabit`/`squeeze` squeeze one
// cycle of the picked pattern into each index step.
P.pick = function (this: Pattern, lookup: any) { return picked(this, lookup, false).innerJoin() }
P.pickmod = function (this: Pattern, lookup: any) { return picked(this, lookup, true).innerJoin() }
P.pickOut = function (this: Pattern, lookup: any) { return picked(this, lookup, false).outerJoin() }
P.pickmodOut = function (this: Pattern, lookup: any) { return picked(this, lookup, true).outerJoin() }
P.inhabit = function (this: Pattern, lookup: any) { return picked(this, lookup, false).squeezeJoin() }
P.inhabitmod = function (this: Pattern, lookup: any) { return picked(this, lookup, true).squeezeJoin() }
P.squeeze = P.inhabit

// ------------------------------------------------------------ chunk
// Probed: chunk(n, f) cycles through n parts, one per cycle, applying f to part (c mod n), and like
// `cat` of n variants it plays the pattern's own cycle floor(c / n) (a pattern that changes every cycle
// advances n times slower). chunkBack visits the parts 0, n-1, n-2, ..., 1. fastChunk applies f to
// part (c mod n) of the pattern's cycle c (no slowing). A patterned n is read per cycle.
function chunkWith(pat: Pattern, n: any, f: (p: Pattern) => Pattern, back: boolean): Pattern {
  return patternified(n, (k: number) => {
    const m = Math.round(Number(k))
    if (m <= 0) return pat
    const order = Array.from({ length: m }, (_, i) => (back ? (m - i) % m : i))
    return slowcat(...order.map((i) => within(pat, F(i).div(F(m)), F(i + 1).div(F(m)), f)))
  })
}
P.chunk = function (this: Pattern, n: any, f: (p: Pattern) => Pattern) { return chunkWith(this, n, f, false) }
P.chunkBack = function (this: Pattern, n: any, f: (p: Pattern) => Pattern) { return chunkWith(this, n, f, true) }
P.fastChunk = function (this: Pattern, n: any, f: (p: Pattern) => Pattern) {
  return patternified(n, (k: number) => {
    const m = Math.round(Number(k))
    if (m <= 0) return this
    const parts = Array.from({ length: m }, (_, i) => within(this, F(i).div(F(m)), F(i + 1).div(F(m)), f))
    return new Pattern((span) => {
      const c = Number(span.begin.sam().valueOf())
      return parts[((c % m) + m) % m].query(span)
    }).splitQueries()
  })
}

// ------------------------------------------------------------ conditional
/** f applied where the boolean pattern is true (its structure decides where; events keep their wholes). */
P.when = function (this: Pattern, bools: any, f: (p: Pattern) => Pattern) {
  const applied = f(this)
  return reify(bools).fmap((b: any) => (truthy(b) ? applied : this)).innerJoin()
}
// Probed: f applies to a whole cycle c when rand(c) < amount (rand read at the cycle start).
P.someCyclesBy = function (this: Pattern, amount: any, f: (p: Pattern) => Pattern) {
  const applied = f(this)
  return patternified(amount, (a: number) =>
    new Pattern((span) => (randAt(Number(span.begin.sam().valueOf())) < Number(a) ? applied : this).query(span)).splitQueries(),
  )
}
P.someCycles = function (this: Pattern, f: (p: Pattern) => Pattern) { return this.someCyclesBy(0.5, f) }

// ------------------------------------------------------------ time windows
// Probed: zoom maps each query cycle onto [begin, end) cycle by cycle (positions are taken from each
// span's own cycle, so with end > 1 some events repeat, as in Strudel).
P._zoom = function (this: Pattern, b: Time, e: Time) {
  const B = F(b)
  const D = F(e).sub(B)
  if (D.lte(F(0))) return silence
  const withCycle = (s: TimeSpan, f: (t: Fraction) => Fraction) => {
    const sam = s.begin.sam()
    return new TimeSpan(sam.add(f(s.begin.sub(sam))), sam.add(f(s.end.sub(sam))))
  }
  return this.withQuerySpan((s) => withCycle(s, (t) => t.mul(D).add(B)))
    .withHapSpan((s) => withCycle(s, (t) => t.sub(B).div(D)))
    .splitQueries()
}
P.zoom = function (this: Pattern, b: any, e: any) { return patternified2(b, e, (x, y) => this._zoom(x, y)) }
// Probed: linger(x) = zoom(0, x) played 1/x times faster, so the repeats of the fragment come from
// successive cycles of the source (no restart). Negative x (the end of the cycle) makes Strudel throw;
// here it takes the last |x| of the cycle.
P.linger = function (this: Pattern, x: any) {
  return patternified(x, (v: any) => {
    const f = Number(v)
    if (f === 0) return silence
    return f > 0 ? this._zoom(0, f)._fast(F(1).div(F(f))) : this._zoom(1 + f, 1)._fast(F(1).div(F(-f)))
  })
}
// Probed: ribbon(o, c) loops the stretch [o, o + c) of the timeline: time t plays the source at
// o + (t mod c), also for fractional c.
P._ribbon = function (this: Pattern, o: Time, c: Time) {
  const O = F(o)
  const C = F(c)
  if (C.lte(F(0))) return silence
  return new Pattern((span) => {
    const out: Hap[] = []
    let b = span.begin
    const piece = (b: Fraction, e: Fraction) => {
      const start = b.div(C).sam().mul(C)
      const shift = O.sub(start)
      for (const h of this.query(new TimeSpan(b.add(shift), e.add(shift)))) out.push(h.withSpan((s) => s.withTime((t) => t.sub(shift))))
    }
    if (span.begin.eq(span.end)) {
      piece(span.begin, span.end)
      return out
    }
    while (b.lt(span.end)) {
      const next = b.div(C).sam().add(F(1)).mul(C)
      const e = next.min(span.end)
      piece(b, e)
      b = e
    }
    return out
  })
}
P.ribbon = function (this: Pattern, o: any, c: any) { return patternified2(o, c, (x, y) => this._ribbon(x, y)) }
P.rib = P.ribbon
// Probed: every other cycle the cycle is squeezed into half a cycle and moved a quarter later.
P.brak = function (this: Pattern) {
  return this.when(slowcat(false, true), (x: Pattern) => fastcat(x, silence)._late(F(1).div(F(4))))
}

// ---------------------------------------------------------------- constructors

/** wchoose([value, weight], ...): a weighted random choice per event (rand at the event's start). */
export function wchoose(...pairs: [any, number][]): Pattern<any> {
  return wchooseWith(rand, pairs)
}
export function wchooseWith(r: Pattern<number>, pairs: [any, number][]): Pattern<any> {
  if (pairs.length === 0) return silence
  const values = pairs.map((p) => p[0])
  const weights = pairs.map((p) => Number(p[1]))
  const chosen = r.fmap((x: number) => values[weightedIndex(weights, x)])
  return values.some((v) => v instanceof Pattern) ? chosen.fmap(reify).innerJoin() : chosen
}

/** One of the patterns per cycle, chosen at random (rand at the cycle start); the chosen pattern plays
 *  that cycle. Probed: also called randcat. */
export function chooseCycles(...pats: any[]): Pattern<any> {
  const ps = pats.map(reify)
  if (ps.length === 0) return silence
  return new Pattern((span) => ps[Math.floor(randAt(Number(span.begin.sam().valueOf())) * ps.length)].query(span)).splitQueries()
}
export const randcat = chooseCycles

/** wchooseCycles([pat, weight], ...): weighted choice of a pattern per cycle. Also wrandcat. */
export function wchooseCycles(...pairs: [any, number][]): Pattern<any> {
  if (pairs.length === 0) return silence
  const ps = pairs.map((p) => reify(p[0]))
  const weights = pairs.map((p) => Number(p[1]))
  return new Pattern((span) => ps[weightedIndex(weights, randAt(Number(span.begin.sam().valueOf())))].query(span)).splitQueries()
}
export const wrandcat = wchooseCycles

/** squeeze(indexPattern, lookup): function form with the index pattern first, as in Strudel. */
export function squeeze(indexPat: any, lookup: any): Pattern<any> {
  return reify(indexPat).inhabit(lookup)
}
