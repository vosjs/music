// Composition helpers (this engine's own, not Strudel functions,
// "Composition helpers"):
//
//   lead()       voice leading: chord symbols -> voicings with a fixed voice count, common tones held,
//                the other voices moved by the fewest semitones, a top-voice range or target line,
//                optionally rootless and/or with a bass voice. Knows chord types voicing() drops.
//   .approach()  approach notes (chromatic, diatonic, dominant, enclosure, run) or anticipation into the
//                chord changes of a line, chosen per change by a pattern of kinds.
//   line()       a line written as events [bar, 16th, length, notes, velocity]: ties over bar lines,
//                pushed notes and per-note velocity without mini-notation weights.
//   cast()       who holds a seat, a bar at a time: several parts that take turns in one job, each
//                heard only in the bars a plan names it.
//
// Also parseChord(), used by lead() and scripts/notes-check.ts.

import { F, Fraction } from './fraction.ts'
import { Hap, TimeSpan } from './span.ts'
import { Pattern, pure, reify, slowcat } from './pattern.ts'
import { midiToFlatName, noteToMidi, scaleNote, toMidi } from './theory.ts'

// ---------------------------------------------------------------- chord symbols

export type ChordTone = { pc: number; iv: number; role: string; pri: number }
export type ChordInfo = { root: number; bass: number; tones: ChordTone[] }

const LETTER: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
const pcOfName = (s: string) => {
  const m = /^([a-gA-G])([#b]*)$/.exec(s)
  if (!m) return undefined
  return (((LETTER[m[1].toLowerCase()] + [...m[2]].reduce((a, c) => a + (c === '#' ? 1 : -1), 0)) % 12) + 12) % 12
}

/**
 * Chord symbol -> root, bass and tones with a priority (1 = keep first when there are fewer voices than
 * tones: 3rd or sus tone; 2 = 7th/6th and altered 5ths; 3 = extensions; 4 = root; 5 = perfect 5th).
 * Accepts Strudel's spellings (^7, -7, o, h, sus, 69, 7alt) and the common ones voicing() does not know
 * (maj7, maj9, M7, m13, sus2, sus4, 7sus4, dim, dim7, mM7, m7b5, add9, add11, 7#9, 7b9#11, 13, aug7, 5,
 * slash chords like C/E and Am7/G). Undefined if the symbol cannot be read.
 */
export function parseChord(symbol: string): ChordInfo | undefined {
  let s = String(symbol).trim().replace('6/9', '69')
  let bass: number | undefined
  const slash = /\/([A-Ga-g][#b]?)$/.exec(s)
  if (slash) {
    bass = pcOfName(slash[1])
    s = s.slice(0, slash.index)
  }
  const m = /^([A-Ga-g])([#b]?)(.*)$/.exec(s)
  if (!m) return undefined
  const root = pcOfName(m[1] + m[2])!
  let rest = m[3]
  const take = (re: RegExp) => {
    const r = re.exec(rest)
    if (!r) return undefined
    rest = rest.slice(r[0].length)
    return r
  }
  let third: number | undefined = 4
  let thirdRole = '3'
  let fifth: number | undefined = 7
  let seventh: number | undefined
  let maj = false
  let dim = false
  let minor = false
  const ext = new Map<string, number>()
  if (take(/^(maj|Maj|MA|M|\^|Δ)/)) maj = true
  else if (take(/^(min|mi|m|-)/)) {
    third = 3
    minor = true
    if (take(/^(maj|Maj|M|\^|Δ)/)) maj = true
  } else if (take(/^(dim|o|°)/)) {
    third = 3
    fifth = 6
    dim = true
  } else if (take(/^(h|ø|Ø)/)) {
    third = 3
    fifth = 6
    seventh = 10
  } else if (take(/^(aug|\+)/)) fifth = 8
  const sev = () => (dim ? 9 : maj ? 11 : 10)
  const num = take(/^(13|11|9|7|69|6|5|4|2)/)?.[1]
  if (num === '7') seventh ??= sev()
  else if (num === '9') {
    seventh ??= sev()
    ext.set('9', 14)
  } else if (num === '11') {
    seventh ??= sev()
    ext.set('9', 14)
    ext.set('11', 17)
    if (!minor) third = undefined // C11 = C9sus4: the natural 11 replaces the major 3rd
  } else if (num === '13') {
    seventh ??= sev()
    ext.set('9', 14)
    ext.set('13', 21)
    if (minor) ext.set('11', 17)
  } else if (num === '6') seventh = 9
  else if (num === '69') {
    seventh = 9
    ext.set('9', 14)
  } else if (num === '5') third = undefined
  else if (num === '4') {
    third = 5
    thirdRole = 'sus4'
  } else if (num === '2') {
    third = 2
    thirdRole = 'sus2'
  }
  while (rest.length) {
    if (take(/^[(),\s]+/)) continue
    if (take(/^sus2/)) {
      third = 2
      thirdRole = 'sus2'
    } else if (take(/^sus4?/)) {
      third = 5
      thirdRole = 'sus4'
    } else if (take(/^add(9|2)/)) ext.set('9', 14)
    else if (take(/^add(11|4)/)) ext.set('11', 17)
    else if (take(/^add(13|6)/)) ext.set('13', 21)
    else if (take(/^alt/)) {
      fifth = undefined
      ext.set('b9', 13).set('#9', 15).set('#11', 18).set('b13', 20)
    } else if (take(/^(b5|-5)/)) fifth = 6
    else if (take(/^(#5|\+5)/)) fifth = 8
    else if (take(/^b9/)) ext.set('b9', 13)
    else if (take(/^#9/)) ext.set('#9', 15)
    else if (take(/^#11/)) ext.set('#11', 18)
    else if (take(/^b13/)) ext.set('b13', 20)
    else if (take(/^9/)) ext.set('9', 14)
    else if (take(/^11/)) ext.set('11', 17)
    else if (take(/^13/)) ext.set('13', 21)
    else if (take(/^no3/)) third = undefined
    else if (take(/^no5/)) fifth = undefined
    else return undefined
  }
  if (ext.has('b9') || ext.has('#9')) ext.delete('9')
  const tones: ChordTone[] = []
  const add = (iv: number, role: string, pri: number) => {
    const pc = (root + iv) % 12
    if (!tones.some((t) => t.pc === pc)) tones.push({ pc, iv, role, pri })
  }
  if (third !== undefined) add(third, thirdRole, 1)
  if (seventh !== undefined) add(seventh, seventh === 9 && !dim ? '6' : '7', 2)
  if (fifth !== undefined && fifth !== 7) add(fifth, fifth === 6 ? 'b5' : '#5', 2)
  for (const [role, iv] of ext) add(iv, role, role === '9' || role === '11' ? 3.5 : 3)
  add(0, 'root', 4)
  if (fifth === 7) add(7, '5', 5)
  tones.sort((a, b) => a.pri - b.pri)
  return { root, bass: bass ?? root, tones }
}

/** Explicit tones ('f a c e', most important first) or a chord symbol. */
function chordTones(x: string): ChordInfo | undefined {
  const words = String(x).trim().split(/[\s,]+/)
  if (words.length > 1 && words.every((w) => pcOfName(w) !== undefined)) {
    const pcs = [...new Set(words.map((w) => pcOfName(w)!))]
    return { root: pcs[0], bass: pcs[0], tones: pcs.map((pc, i) => ({ pc, iv: (pc - pcs[0] + 12) % 12, role: i === 0 ? 'root' : String(i), pri: i + 1 })) }
  }
  return parseChord(x)
}

// ---------------------------------------------------------------- voice leading

export type LeadOptions = {
  /** number of upper voices (default 4) */
  voices?: number
  /** range of the upper voices: 'f3:d5', [53, 74] or ['f3', 'd5'] (default f3:d5) */
  range?: string | [number | string, number | string]
  /** leave the root to the bass (default false) */
  rootless?: boolean
  /** target top notes: a note, a list, or a pattern / mini-notation string sampled at each chord */
  top?: any
  /** add a bass voice (the chord's root, or the slash bass) in this range, e.g. 'e1:e2' */
  bass?: string | [number | string, number | string]
  /** the voicing before the first chord (MIDI numbers or note names) */
  start?: (number | string)[]
}

const midiOf = (x: number | string) => (typeof x === 'number' ? x : noteToMidi(String(x), 3))
/** An option written in a piece as "f3:c5" arrives as a mini-notation pattern: its value at cycle 0. */
function plain(x: any): any {
  if (!(x instanceof Pattern)) return x
  const h = x.query(new TimeSpan(F(0), F(0)))[0]
  return h?.value
}
function parseRange(r: any, def: [number, number]): [number, number] {
  r = plain(r)
  if (r === undefined) return def
  const [a, b] = Array.isArray(r) ? r : String(r).split(':')
  return [midiOf(a), midiOf(b)]
}

/** One voicing: the n notes in [lo, hi] that hold common tones and move least from `prev`. */
export function voiceLead(info: ChordInfo, prev: number[] | undefined, o: { n: number; lo: number; hi: number; rootless?: boolean; top?: number }): number[] | undefined {
  // rootless only where enough other tones are left for every voice (Dm9 in 4 voices; a triad, a sus
  // chord or a dim7 keeps its root)
  const others = info.tones.filter((t) => t.role !== 'root')
  const tones = o.rootless && others.length >= o.n ? others : info.tones
  const n = o.n
  // a target top note that is a chord tone is required (it takes the place of the least important tone)
  const topPc = o.top === undefined ? undefined : ((Math.round(o.top) % 12) + 12) % 12
  const ordered = topPc !== undefined && tones.some((t) => t.pc === topPc) ? [...tones.filter((t) => t.pc === topPc), ...tones.filter((t) => t.pc !== topPc)] : tones
  const need = ordered.slice(0, Math.min(n, ordered.length)).map((t) => t.pc)
  const priOf = new Map(tones.map((t) => [t.pc, t.pri]))
  const pool: number[] = []
  for (let m = o.lo; m <= o.hi; m++) if (priOf.has(((m % 12) + 12) % 12)) pool.push(m)
  const hasB9 = info.tones.some((t) => t.role === 'b9')
  const p = prev && prev.length === n ? prev : undefined
  let best: number[] | undefined
  let bestCost = Infinity
  const acc: number[] = []
  const score = () => {
    const pcs = acc.map((m) => ((m % 12) + 12) % 12)
    for (const pc of need) if (!pcs.includes(pc)) return
    let cost = 0
    const count = new Map<number, number>()
    for (const pc of pcs) count.set(pc, (count.get(pc) ?? 0) + 1)
    for (const [pc, k] of count) if (k > 1) cost += (k - 1) * ((priOf.get(pc) ?? 5) >= 4 ? 3 : 10)
    for (let k = 1; k < n; k++) {
      const gap = acc[k] - acc[k - 1]
      if (k > 1 && gap > 12) cost += 20 // no hole over an octave above the lowest pair
      if (gap <= 4 && acc[k - 1] < 53) cost += 20 // no 2nds or 3rds below F3
      if (gap <= 2 && acc[k - 1] < 57) cost += 6
    }
    if (!hasB9) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (acc[j] - acc[i] === 13) cost += 8 // no minor 9ths
    if (p) for (let k = 0; k < n; k++) cost += Math.abs(acc[k] - p[k]) * (k === n - 1 ? 1.5 : 1)
    else cost += o.top === undefined ? Math.abs(acc[n - 1] - (o.hi - 4)) + 0.25 * (acc[n - 1] - acc[0]) : 0.25 * (acc[n - 1] - acc[0])
    if (o.top !== undefined) cost += 10 * Math.abs(acc[n - 1] - o.top)
    if (cost < bestCost) {
      bestCost = cost
      best = [...acc]
    }
  }
  const pick = (i: number) => {
    if (acc.length === n) return score()
    for (let j = i; j <= pool.length - (n - acc.length); j++) {
      acc.push(pool[j])
      pick(j + 1)
      acc.pop()
    }
  }
  pick(0)
  return best
}

/** The bass voice: the chord's bass note in [lo, hi], nearest the previous one. */
function bassNote(info: ChordInfo, prev: number | undefined, lo: number, hi: number): number {
  let best = lo
  let cost = Infinity
  for (let m = lo; m <= hi; m++) {
    if (((m % 12) + 12) % 12 !== info.bass) continue
    const c = prev === undefined ? -m : Math.abs(m - prev)
    if (c < cost) {
      cost = c
      best = m
    }
  }
  return best
}

type LeadState = { prev?: number[]; prevBass?: number }
function leadOne(sym: string, st: LeadState, opts: LeadOptions, top?: number): number[] | undefined {
  const info = chordTones(sym)
  if (!info) return undefined
  const [lo, hi] = parseRange(opts.range, [53, 74])
  const n = opts.voices ?? 4
  const v = voiceLead(info, st.prev, { n, lo, hi, rootless: opts.rootless, top })
  if (!v) return undefined
  st.prev = v
  if (opts.bass === undefined) return v
  const [blo, bhi] = parseRange(opts.bass, [28, 40])
  st.prevBass = bassNote(info, st.prevBass, blo, bhi)
  return [st.prevBass, ...v]
}
const topAt = (opts: LeadOptions, i: number, t?: Fraction): number | undefined => {
  const tp = opts.top
  if (tp === undefined || tp === null) return undefined
  if (Array.isArray(tp)) return tp.length ? midiOf(tp[i % tp.length]) : undefined
  if (typeof tp === 'number') return tp
  if (t === undefined && typeof tp === 'string' && !/[\s<\[]/.test(tp)) return midiOf(tp)
  const pat = reify(tp)
  const at = t ?? F(i)
  const h = pat.query(new TimeSpan(at, at))[0]
  return h ? toMidi(typeof h.value === 'object' ? (h.value.note ?? h.value.n) : h.value) : undefined
}

/**
 * lead(chords, opts): voice-leads a list of chords (symbols like 'Dm9', or tones like 'f a c e') and
 * returns one voicing per chord. format: 'stack' (default, '[F3,C4,E4,A4]' for mini-notation),
 * 'notes' ('F3 C4 E4 A4', for line()), 'midi' (number arrays).
 */
export function lead(chords: string[] | string, opts: LeadOptions & { format?: 'stack' | 'notes' | 'midi' } = {}): any[] {
  const list = Array.isArray(chords) ? chords : String(chords).trim().split(/\s+/)
  const st: LeadState = { prev: opts.start?.map(midiOf) }
  return list.map((c, i) => {
    const v = leadOne(c, st, opts, topAt(opts, i))
    if (!v) throw new Error(`lead(): cannot read chord "${c}"`)
    if (opts.format === 'midi') return v
    const names = v.map(midiToFlatName)
    return opts.format === 'notes' ? names.join(' ') : `[${names.join(',')}]`
  })
}

/** pat.lead(opts): chord symbols (chord("<Dm9 G13>") or plain strings) -> voice-led notes. Like
 *  voicing(): every note as a name, or with n the n-th note as a MIDI number. Successive chords are led
 *  from cycle 0 on, so the result is the same however the pattern is queried. */
function leadPattern(src: Pattern, opts: LeadOptions = {}): Pattern {
  const cache = new Map<string, number[] | undefined>()
  const st: LeadState = { prev: opts.start?.map(midiOf) }
  let horizon = F(0)
  let index = 0
  const symOf = (v: any) => (typeof v === 'string' ? v : v && typeof v === 'object' && typeof v.chord === 'string' ? v.chord : undefined)
  const keyOf = (h: Hap) => `${h.wholeOrPart().begin.toString()}|${symOf(h.value)}`
  const extend = (to: Fraction) => {
    while (horizon.lte(to)) {
      const next = horizon.add(F(8))
      const haps = src
        .queryArc(horizon, next)
        .filter((h) => h.hasOnset() && symOf(h.value) !== undefined)
        .sort((a, b) => a.whole!.begin.cmp(b.whole!.begin))
      for (const h of haps) {
        const k = keyOf(h)
        if (cache.has(k)) continue
        cache.set(k, leadOne(symOf(h.value)!, st, opts, topAt(opts, index++, h.whole!.begin)))
      }
      horizon = next
    }
  }
  return new Pattern((span) => {
    const out: Hap[] = []
    for (const h of src.query(span)) {
      const sym = symOf(h.value)
      if (sym === undefined) continue
      const begin = h.wholeOrPart().begin
      let notes: number[] | undefined
      if (begin.lt(F(0))) notes = leadOne(sym, {}, opts, topAt(opts, 0, begin))
      else {
        extend(begin)
        notes = cache.get(keyOf(h))
      }
      if (!notes) continue
      const v: any = h.value
      const { chord: _c, n, anchor: _a, mode: _m, dict: _d, ...rest } = typeof v === 'object' ? v : ({} as any)
      if (typeof n === 'number') {
        const len = notes.length
        const oct = Math.floor(n / len)
        const idx = Math.round(n) - oct * len
        out.push(h.setValue({ ...rest, note: notes[((idx % len) + len) % len] + 12 * oct }))
      } else for (const m of notes) out.push(h.setValue({ ...rest, note: midiToFlatName(m) }))
    }
    return out
  })
}

// ---------------------------------------------------------------- approach notes

export type ApproachOptions = {
  /** length of the approach in cycles (default 1/8 = an 8th in a 4/4 bar) */
  len?: number
  /** changes are looked for on this grid, in cycles (default 1 = bar lines) */
  grid?: number
  /** scale for diatonic steps and enclosures, e.g. 'Eb:major' (default: whole steps) */
  scale?: string
  /** velocity factor for approach notes (default 0.8) */
  velocity?: number
  /** also approach a repeated note (default false) */
  same?: boolean
}

function scalePcs(scale?: any): number[] | undefined {
  scale = plain(scale)
  if (Array.isArray(scale)) scale = scale.join(':')
  if (!scale) return undefined
  const pcs: number[] = []
  for (let i = 0; i < 12; i++) {
    const nm = scaleNote(i, scale)
    if (nm === undefined) break
    pcs.push(((toMidi(nm) % 12) + 12) % 12)
  }
  return pcs.length ? [...new Set(pcs)] : undefined
}
function scaleStep(m: number, dir: 1 | -1, pcs?: number[]): number {
  if (!pcs) return m + 2 * dir
  for (let k = 1; k <= 3; k++) if (pcs.includes((((m + dir * k) % 12) + 12) % 12)) return m + dir * k
  return m + 2 * dir
}

/**
 * Approach notes into `target` (MIDI or a name) for one kind; `from` is the note before (for the
 * direction and the octave of a dominant). Returns MIDI numbers, played in order before the target.
 * Kinds: below, above, chromatic (from the side of `from`), diatonic (a scale step from that side),
 * dominant (the 5th above the target, in the octave nearest `from`; if that is `from` itself, a half
 * step from its side), enclosure (scale step above, then a half step below), run (two chromatic steps
 * from the side of `from`).
 */
export function approachNotes(target: number | string, kind: string, opts: { from?: number | string; scale?: any } = {}): number[] {
  const m = toMidi(target)
  const from = opts.from === undefined ? undefined : toMidi(opts.from)
  const dir: 1 | -1 = from !== undefined && from > m ? 1 : -1
  const pcs = scalePcs(opts.scale)
  switch (kind) {
    case 'below':
      return [m - 1]
    case 'above':
      return [m + 1]
    case 'chromatic':
      return [m + dir]
    case 'diatonic':
    case 'step':
      return [scaleStep(m, dir, pcs)]
    case 'dominant':
    case 'fifth': {
      // the 5th above the target, in the octave nearest the note before; when that is the note before
      // (a V-I bass), a half step from its side instead
      const up = m + 7
      const down = m - 5
      if (from === undefined) return [down]
      const near = Math.abs(up - from) < Math.abs(down - from) ? up : down
      return [Math.round(near) === Math.round(from) ? m + dir : near]
    }
    case 'enclosure':
      return [scaleStep(m, 1, pcs), m - 1]
    case 'run':
      return [m + 2 * dir, m + dir]
    default:
      throw new Error(`approach(): unknown kind "${kind}"`)
  }
}

const noteOf = (v: any): number | undefined => {
  const x = v && typeof v === 'object' ? v.note : v
  if (x === undefined || x === null) return undefined
  const m = toMidi(x)
  return Number.isFinite(m) ? m : undefined
}

/** pat.approach(kinds, opts): see approachNotes(); `kinds` is a pattern (or mini-notation) of kinds read
 *  at each change ("~" = leave this change alone), plus "push": the target starts `len` early. */
function approachPattern(src: Pattern, kinds: any, o: ApproachOptions = {}): Pattern {
  const L = F(o.len ?? 1 / 8)
  const G = F(o.grid ?? 1)
  const kindPat = reify(kinds)
  const velF = o.velocity ?? 0.8
  type Change = { t: Fraction; kind: string; target: Hap; notes: number[] }
  const changesIn = (b: Fraction, e: Fraction): Change[] => {
    const ctx = src.query(new TimeSpan(b.sub(F(2)), e)).filter((h) => h.hasOnset() && noteOf(h.value) !== undefined)
    const out: Change[] = []
    for (const h of ctx) {
      const t = h.whole!.begin
      if (t.lt(b) || !t.div(G).isInteger()) continue
      const k = kindPat.query(new TimeSpan(t, t))[0]?.value
      const kind = k && typeof k === 'object' ? k.kind ?? k.s : k
      if (!kind || kind === '~' || kind === 'none') continue
      let prev: Hap | undefined
      for (const p of ctx) if (p.whole!.begin.lt(t) && (!prev || p.whole!.begin.gt(prev.whole!.begin))) prev = p
      if (prev && prev.whole!.begin.gte(t.sub(L))) continue // something already sits in the approach window
      const m = noteOf(h.value)!
      const pm = prev ? noteOf(prev.value) : undefined
      if (!o.same && pm !== undefined && Math.round(pm) === Math.round(m)) continue
      if (out.some((c) => c.t.eq(t))) continue // one change per time (the first note of a chord)
      out.push({ t, kind: String(kind), target: h, notes: kind === 'push' ? [] : approachNotes(m, String(kind), { from: pm, scale: o.scale }) })
    }
    return out
  }
  return new Pattern((span) => {
    const haps = src.query(span)
    // changes that can shorten these notes (or a note pushed into this span), or whose approach falls in it
    const endOf = (a: Fraction, h: Hap) => (h.whole && h.whole.end.gt(a) ? h.whole.end : a)
    const reach = haps.reduce(endOf, span.end)
    let changes = changesIn(span.begin, reach.add(L))
    const reach2 = changes.filter((c) => c.kind === 'push').map((c) => c.target).reduce(endOf, reach)
    if (reach2.gt(reach)) changes = changesIn(span.begin, reach2.add(L))
    if (!changes.length) return haps
    const out: Hap[] = []
    const clip = (whole: TimeSpan, part: TimeSpan) => part.intersection(whole)
    /** a note's new extent: shortened before each approach window it reaches, moved early if pushed */
    const adjust = (w: TimeSpan): TimeSpan => {
      for (const c of changes) {
        const cut = c.t.sub(L)
        if (w.begin.lt(cut) && w.end.gt(cut)) w = new TimeSpan(w.begin, cut)
        if (c.kind === 'push' && w.begin.eq(c.t)) w = new TimeSpan(cut, w.end)
      }
      return w
    }
    for (const h of haps) {
      let whole = h.whole
      let part: TimeSpan | undefined = h.part
      if (whole) {
        const moved = changes.some((c) => c.kind === 'push' && whole!.begin.eq(c.t))
        whole = adjust(whole)
        if (moved) part = new TimeSpan(whole.begin.max(span.begin), h.part.end)
        part = part && clip(whole, part)
        if (!part || part.begin.eq(part.end) && !span.begin.eq(span.end)) continue
        // a note that started inside an approach window (other than the target) is replaced
        if (changes.some((c) => c.kind !== 'push' && whole!.begin.gte(c.t.sub(L)) && whole!.begin.lt(c.t))) continue
      }
      out.push(new Hap(whole, part!, h.value))
    }
    for (const c of changes) {
      const cut = c.t.sub(L)
      if (c.kind === 'push') {
        // the target is moved early; its onset may fall in this span although its old start does not
        if (c.t.gte(span.end) && cut.lt(span.end)) {
          const whole = adjust(c.target.whole!)
          const part = new TimeSpan(cut.max(span.begin), span.end)
          out.push(new Hap(whole, part, c.target.value))
        }
        continue
      }
      const step = L.div(F(c.notes.length))
      c.notes.forEach((m, i) => {
        const whole = new TimeSpan(cut.add(step.mul(F(i))), cut.add(step.mul(F(i + 1))))
        const part = whole.intersection(span)
        if (!part || (part.begin.eq(part.end) && !span.begin.eq(span.end))) return
        const v: any = c.target.value
        const value = v && typeof v === 'object' ? { ...v, note: m, velocity: (v.velocity ?? 1) * velF } : m
        out.push(new Hap(whole, part, value))
      })
    }
    return out
  })
}

// ---------------------------------------------------------------- line

export type LineEvent = [bar: number, step: number, len: number, notes: string | number | (string | number)[], velocity?: number]

/** a note as the engine reads it: a MIDI number, or a letter with its accidentals and octave */
const LINE_NOTE = /^(?:[a-g](?:#|s|b|f)*(?:-?\d+)?|-?\d+(?:\.\d+)?)$/i

/**
 * line(events, { bars, grid }): a part written as events [bar (from 1), step, length in steps, notes,
 * velocity]. grid = steps per bar (default 16); bars = loop length (default: up to the last event's
 * bar). Notes: 'g3 c4 eb4' (a chord), a MIDI number, or a list. Events may tie over bar lines and
 * overlap. Every event gets a velocity (default 1).
 */
export function line(events: LineEvent[], opts: { bars?: number; grid?: number } = {}): Pattern {
  const grid = F(opts.grid ?? 16)
  const evs = events.map(([bar, step, len, notes, vel], i) => {
    const b = F(bar - 1).add(F(step).div(grid))
    const list = Array.isArray(notes) ? notes : typeof notes === 'number' ? [notes] : String(notes).trim().split(/[\s,]+/)
    for (const n of Array.isArray(notes) ? notes : [notes]) {
      if ((n as unknown) instanceof Pattern) throw new Error(`line(): event ${i + 1} (bar ${bar}, step ${step}) has its notes in double quotes, which make a pattern. Write them in single quotes: 'c4 e4'`)
    }
    const odd = list.find((n) => (typeof n === 'number' ? !Number.isFinite(n) : !LINE_NOTE.test(String(n).trim())))
    if (odd !== undefined) throw new Error(`line(): event ${i + 1} (bar ${bar}, step ${step}) has "${String(odd)}" where a note belongs: a name like c4 or eb3, or a MIDI number`)
    return { b, e: b.add(F(len).div(grid)), notes: list, vel: vel ?? 1 }
  })
  const lastEnd = evs.reduce((a, e) => (e.e.gt(a) ? e.e : a), F(0))
  const period = F(opts.bars ?? Math.max(1, Math.ceil(lastEnd.valueOf() - 1e-9)))
  return new Pattern((span) => {
    const out: Hap[] = []
    let k = span.begin.div(period).floor().sub(F(1))
    for (; ; k = k.add(F(1))) {
      const off = k.mul(period)
      if (off.gte(span.end) && !(span.begin.eq(span.end) && off.eq(span.end))) break
      for (const e of evs) {
        const whole = new TimeSpan(off.add(e.b), off.add(e.e))
        const part = whole.intersection(span)
        if (!part) continue
        for (const n of e.notes) out.push(new Hap(whole, part, { note: n, velocity: e.vel }))
      }
      if (off.gt(span.end)) break
    }
    return out
  })
}

// ---------------------------------------------------------------- methods

declare module './pattern.ts' {
  interface Pattern<T> {
    lead(opts?: LeadOptions): Pattern<any>
    approach(kinds?: any, opts?: ApproachOptions): Pattern<any>
  }
}
;(Pattern.prototype as any).lead = function (this: Pattern, opts?: LeadOptions) {
  return leadPattern(this, opts)
}
;(Pattern.prototype as any).approach = function (this: Pattern, kinds: any = 'chromatic', opts?: ApproachOptions) {
  return approachPattern(this, kinds, opts)
}

// ---------------------------------------------------------------- cast

const CAST_NAME = /^[A-Za-z_][\w-]*$/
const CAST_OWN = ['seat', 'bars']

/** what cast() returns: each member, heard only in its bars, and the plan as it was read */
export type Cast = Record<string, Pattern> & { readonly seat: string; readonly bars: readonly (readonly string[])[] }

/** told of a member that has a note starting in the stretch being read, or (`sounds` false) that was read and has none */
type CastListener = (cast: Cast, member: string, sounds: boolean) => void
let castListener: CastListener | undefined

/** Runs `read`, which queries patterns, and tells `listener` which members of which casts they are made of. It
 *  watches the reading and changes nothing in it: the events are the ones the patterns give without it. */
export function hearingCasts<T>(listener: CastListener, read: () => T): T {
  const before = castListener
  castListener = listener
  try { return read() } finally { castListener = before }
}

/** One bar of a seat given to other holders than its plan names. `bar` counts from 1 and is that one bar of the
 *  piece, not every round of the plan; `who` names the members that hold it, and may be nobody. */
export interface Recast { seat: string; bar: number; who: string[] }
let recasts: { list: Recast[]; seen: Set<string> } | undefined

/**
 * Runs `read`, which runs a piece's code, with the bars in `list` held by the members it names: what the piece
 * would play had its plan named them there. The code is not changed, so a host can let a person try another
 * holder in a bar and hear it before anyone writes it into the plan. Of two entries for one bar the later
 * holds. A seat no cast() in the piece names is an error, as is a member its seat does not have.
 */
export function recasting<T>(list: Recast[] | undefined, read: () => T): T {
  if (!list?.length) return read()
  for (const r of list) {
    if (!r || typeof r.seat !== 'string' || !Number.isInteger(r.bar) || r.bar < 1 || !Array.isArray(r.who) || r.who.some((w) => typeof w !== 'string')) {
      throw new Error('recast: each entry is { seat, bar, who }: the seat\'s name, a bar counted from 1, and the names of the members that hold it')
    }
  }
  const before = recasts
  const mine = (recasts = { list, seen: new Set() })
  let out: T
  try { out = read() } finally { recasts = before }
  const lost = list.find((r) => !mine.seen.has(r.seat))
  if (lost) throw new Error(`recast: the piece casts no seat named "${lost.seat}", so bar ${lost.bar} of it has nobody to give it to`)
  return out
}

/**
 * cast(seat, members, plan): who holds a seat, a bar at a time. A seat is one job in the piece (the bass,
 * the tops) that several parts hold in turn. `members` names them: { call, growl, turn }. `plan` names who
 * plays each bar, in single quotes: 'call growl call turn'. `name*3` holds three bars, `~` is a bar nobody
 * holds, `a+b` is a bar two members share, and `|` between phrases is for the eye. The plan loops over its
 * own length.
 * Returns each member under its own name, heard only in its bars: a note that starts in one of them plays to
 * its end. `seat` and `bars` (the names of each bar) come back with them.
 */
export function cast(seat: string, members: Record<string, any>, plan: string): Cast {
  const quoted = (what: string) => `cast(): ${what} is in double quotes, which make a pattern. Write it in single quotes`
  if ((seat as unknown) instanceof Pattern) throw new Error(quoted("the seat's name"))
  if ((plan as unknown) instanceof Pattern) throw new Error(quoted('the plan'))
  if (typeof seat !== 'string' || !seat.trim()) throw new Error("cast(): the first argument is the seat's name, such as 'bass'")
  const at = `cast('${seat}')`
  if (!members || typeof members !== 'object' || members instanceof Pattern || Array.isArray(members)) {
    throw new Error(`${at}: the second argument names the members: { call, answer, turn }`)
  }
  const names = Object.keys(members)
  if (names.length === 0) throw new Error(`${at}: it has no members`)
  for (const n of names) {
    if (!CAST_NAME.test(n)) throw new Error(`${at}: "${n}" cannot name a member. A name is letters, digits, _ and -, and starts with a letter`)
    if (CAST_OWN.includes(n)) throw new Error(`${at}: a member cannot be named "${n}": that is where the cast keeps its own ${n}`)
  }
  if (typeof plan !== 'string' || !plan.replace(/\|/g, ' ').trim()) throw new Error(`${at}: the third argument is the plan: who plays each bar, such as 'call answer call turn'`)

  const bars: string[][] = []
  for (const token of plan.replace(/\|/g, ' ').trim().split(/\s+/)) {
    const m = /^([^*]+)(?:\*(\d+))?$/.exec(token)
    const count = m ? Number(m[2] ?? 1) : 0
    if (!m || count < 1) throw new Error(`${at}: "${token}" in the plan is not a bar. Write a member's name, name*3 for three bars, a+b for two members, or ~ for nobody`)
    const who = m[1] === '~' ? [] : m[1].split('+')
    for (const w of who) {
      if (!names.includes(w)) throw new Error(`${at}: bar ${bars.length + 1} of the plan names "${w}", which is not a member. The members are ${names.join(', ')}`)
    }
    for (let k = 0; k < count; k++) bars.push(who)
  }

  // bars a host gave to other holders (recasting): each is one bar of the piece, over the plan as it loops
  const moved = new Map<number, string[]>()
  for (const r of recasts?.list ?? []) {
    if (r.seat !== seat) continue
    for (const w of r.who) {
      if (!names.includes(w)) throw new Error(`${at}: bar ${r.bar} was given to "${w}", which is not a member. The members are ${names.join(', ')}`)
    }
    moved.set(r.bar - 1, r.who)
  }
  recasts?.seen.add(seat)
  const holds = (n: string): Pattern => {
    if (!moved.size) return slowcat(...bars.map((who) => who.includes(n)))
    return new Pattern((span) => {
      const c = Number(span.begin.sam().valueOf())
      const who = moved.get(c) ?? bars[((c % bars.length) + bars.length) % bars.length]
      return pure(who.includes(n)).query(span)
    }).splitQueries()
  }

  const out: Record<string, Pattern> = {}
  for (const n of names) {
    const mine = reify(members[n]).mask(holds(n))
    out[n] = new Pattern((span) => {
      const haps = mine.query(span)
      castListener?.(out as Cast, n, haps.some((h) => h.hasOnset()))
      return haps
    })
  }
  Object.defineProperty(out, 'seat', { value: seat })
  Object.defineProperty(out, 'bars', { value: bars.map((who) => Object.freeze([...who])) })
  return out as Cast
}
