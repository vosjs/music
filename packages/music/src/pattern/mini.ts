// Mini-notation parser: "bd*2 [sd cp] <a b>@2 ~ hh!3 x(3,8,2) a . b c" -> Pattern.
//
// Supported: sequences, ~ and - rests, [ ] sub-sequences, < > alternation (one step per cycle, with
// weights), { }%n polymeter, * and / (numbers or sub-patterns), @ weights, _ elongation, ! replication
// (a!3, a!, a ! !), ? random removal (?0.3), (k,n,r) euclid, `,` stacks, `|` random choice,
// `.` grouping, `..` numeric ranges, a:b value lists (s("bd:3") -> s bd, n 3), numbers and words.

import { F, Fraction } from './fraction.ts'
import {
  Pattern, euclidPattern, fastcat, isPattern, polymeterSteps, pure, rand, setMiniParser, silence,
  stack, timecat,
} from './pattern.ts'

type Tok = { t: string; v: string; pos: number; spaceBefore: boolean; spaceAfter: boolean }

const WORD_RE = /[A-Za-z0-9#.\-^_:'$&]/
const NUM_RE = /^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/

function tokenize(src: string): Tok[] {
  const toks: Tok[] = []
  let i = 0
  const isSpace = (c: string | undefined) => c === undefined || /\s/.test(c)
  while (i < src.length) {
    const c = src[i]
    if (/\s/.test(c)) {
      i++
      continue
    }
    const spaceBefore = i === 0 || isSpace(src[i - 1])
    if (c === '.' && src[i + 1] === '.') {
      toks.push({ t: '..', v: '..', pos: i, spaceBefore, spaceAfter: isSpace(src[i + 2]) })
      i += 2
      continue
    }
    if (c === '.' && spaceBefore && isSpace(src[i + 1])) {
      toks.push({ t: 'group', v: '.', pos: i, spaceBefore, spaceAfter: true })
      i++
      continue
    }
    if ('[]<>{}(),|*/@!?%~'.includes(c)) {
      toks.push({ t: c, v: c, pos: i, spaceBefore, spaceAfter: isSpace(src[i + 1]) })
      i++
      continue
    }
    if (WORD_RE.test(c)) {
      let j = i
      while (j < src.length && WORD_RE.test(src[j])) j++
      const w = src.slice(i, j)
      const spaceAfter = isSpace(src[j])
      if (w === '_') toks.push({ t: '_', v: w, pos: i, spaceBefore, spaceAfter })
      else if (w === '-') toks.push({ t: '~', v: w, pos: i, spaceBefore, spaceAfter })
      else toks.push({ t: 'word', v: w, pos: i, spaceBefore, spaceAfter })
      i = j
      continue
    }
    throw new Error(`[mini] unexpected character "${c}" at ${i} in "${src}"`)
  }
  return toks
}

/** A literal word: numbers become numbers, a:b becomes a list. */
function parseValue(w: string): any {
  if (w.includes(':')) return w.split(':').map(parseAtom)
  return parseAtom(w)
}
function parseAtom(w: string): any {
  if (NUM_RE.test(w)) return Number(w)
  return w
}

type Step = { pat: Pattern; weight: Fraction; literal?: any }

class Parser {
  private toks: Tok[]
  private i = 0
  private seed = 0
  private src: string
  constructor(src: string) {
    this.src = src
    this.toks = tokenize(src)
  }
  private peek(): Tok | undefined {
    return this.toks[this.i]
  }
  private next(): Tok {
    const t = this.toks[this.i++]
    if (!t) throw new Error(`[mini] unexpected end of "${this.src}"`)
    return t
  }
  private expect(t: string) {
    const tok = this.next()
    if (tok.t !== t) throw new Error(`[mini] expected "${t}" but found "${tok.v}" at ${tok.pos} in "${this.src}"`)
  }

  parse(): Pattern {
    if (this.toks.length === 0) return silence
    const p = this.parseStack(undefined, 'seq')
    if (this.i < this.toks.length) throw new Error(`[mini] unexpected "${this.toks[this.i].v}" at ${this.toks[this.i].pos} in "${this.src}"`)
    return p
  }

  /** Layers separated by , (stack) or | (random choice), each a sequence. */
  private parseStack(close: string | undefined, mode: 'seq' | 'alt'): Pattern {
    const { layers, sep } = this.parseLayers(close)
    const pats = layers.map((steps) => (mode === 'alt' ? alternation(steps) : sequenceOf(steps)))
    if (sep === '|') return randomChoice(pats, this.seed++)
    return pats.length === 1 ? pats[0] : stack(...pats)
  }

  private parseLayers(close: string | undefined): { layers: Step[][]; sep: string | undefined } {
    const layers: Step[][] = [this.parseSteps(close)]
    let sep: string | undefined
    while (this.peek() && (this.peek()!.t === ',' || this.peek()!.t === '|')) {
      sep = this.next().t
      layers.push(this.parseSteps(close))
    }
    return { layers, sep }
  }

  /** Steps up to a closing bracket, a , or a |. Handles _, !, .., and . grouping. */
  private parseSteps(close: string | undefined): Step[] {
    let steps: Step[] = []
    const groups: Step[][] = []
    for (;;) {
      const tok = this.peek()
      if (!tok || tok.t === close || tok.t === ',' || tok.t === '|') break
      if (tok.t === ']' || tok.t === '>' || tok.t === '}' || tok.t === ')') {
        throw new Error(`[mini] unexpected "${tok.v}" at ${tok.pos} in "${this.src}"`)
      }
      if (tok.t === 'group') {
        this.next()
        groups.push(steps)
        steps = []
        continue
      }
      if (tok.t === '_') {
        this.next()
        if (steps.length) steps[steps.length - 1].weight = steps[steps.length - 1].weight.add(F(1))
        continue
      }
      if (tok.t === '!' && tok.spaceBefore) {
        this.next()
        if (steps.length) steps.push({ ...steps[steps.length - 1] })
        continue
      }
      if (tok.t === '..') {
        this.next()
        const prev = steps.pop()
        const nextStep = this.parseStep()
        const a = Number(prev?.literal)
        const b = Number(nextStep[0]?.literal)
        if (!Number.isFinite(a) || !Number.isFinite(b)) throw new Error(`[mini] ".." needs numbers in "${this.src}"`)
        const dir = a <= b ? 1 : -1
        for (let x = a; dir > 0 ? x <= b : x >= b; x += dir) steps.push({ pat: pure(x), weight: F(1), literal: x })
        continue
      }
      steps.push(...this.parseStep())
    }
    if (groups.length) {
      groups.push(steps)
      return groups.filter((g) => g.length).map((g) => ({ pat: sequenceOf(g), weight: F(1) }))
    }
    return steps
  }

  /** One term with its modifiers; replication can return several steps. */
  private parseStep(): Step[] {
    let { pat, literal } = this.parseTerm()
    let weight = F(1)
    let copies = 1
    for (;;) {
      const tok = this.peek()
      if (!tok || tok.spaceBefore) break
      if (tok.t === '*') {
        this.next()
        const f = this.parseTerm()
        pat = typeof f.literal === 'number' ? pat._fast(f.literal) : pat.fast(f.pat)
        literal = undefined
      } else if (tok.t === '/') {
        this.next()
        const f = this.parseTerm()
        pat = typeof f.literal === 'number' ? pat._slow(f.literal) : pat.slow(f.pat)
        literal = undefined
      } else if (tok.t === '@') {
        this.next()
        const w = this.next()
        if (w.t !== 'word' || !NUM_RE.test(w.v)) throw new Error(`[mini] "@" needs a number in "${this.src}"`)
        weight = F(Number(w.v))
      } else if (tok.t === '!') {
        this.next()
        const n = this.peek()
        if (n && n.t === 'word' && !n.spaceBefore && /^\d+$/.test(n.v)) {
          this.next()
          copies = Number(n.v)
        } else copies += 1
      } else if (tok.t === '?') {
        this.next()
        let amount = 0.5
        const n = this.peek()
        if (n && n.t === 'word' && !n.spaceBefore && NUM_RE.test(n.v)) {
          this.next()
          amount = Number(n.v)
        }
        const seed = this.seed++
        pat = pat._degradeByWith(seededRand(seed), amount)
        literal = undefined
      } else if (tok.t === '(') {
        this.next()
        const args: Pattern[] = []
        const lits: any[] = []
        for (;;) {
          const steps = this.parseSteps(')')
          args.push(sequenceOf(steps))
          lits.push(steps.length === 1 ? steps[0].literal : undefined)
          const t = this.next()
          if (t.t === ')') break
          if (t.t !== ',') throw new Error(`[mini] bad euclid arguments in "${this.src}"`)
        }
        const [k, n, r] = [0, 1, 2].map((i) => (typeof lits[i] === 'number' ? lits[i] : args[i] ?? 0))
        pat = pat.struct(euclidPattern(k, n, r))
        literal = undefined
      } else break
    }
    const step: Step = { pat, weight, literal }
    return Array.from({ length: copies }, () => ({ ...step }))
  }

  private parseTerm(): { pat: Pattern; literal?: any } {
    const tok = this.next()
    switch (tok.t) {
      case '[': {
        const p = this.parseStack(']', 'seq')
        this.expect(']')
        return { pat: p }
      }
      case '<': {
        const p = this.parseStack('>', 'alt')
        this.expect('>')
        return { pat: p }
      }
      case '{': {
        const { layers } = this.parseLayers('}')
        this.expect('}')
        let steps: any = layers[0]?.length ?? 1
        const n = this.peek()
        if (n && n.t === '%' && !n.spaceBefore) {
          this.next()
          const f = this.parseTerm()
          steps = typeof f.literal === 'number' ? f.literal : steps
        }
        return { pat: polymeterSteps(steps, layers.map((l) => l.map((s) => s.pat))) }
      }
      case '~':
        return { pat: silence }
      case 'word': {
        const v = parseValue(tok.v)
        return { pat: pure(v), literal: v }
      }
      default:
        throw new Error(`[mini] unexpected "${tok.v}" at ${tok.pos} in "${this.src}"`)
    }
  }
}

function sequenceOf(steps: Step[]): Pattern {
  if (steps.length === 0) return silence
  if (steps.length === 1 && steps[0].weight.eq(F(1))) return steps[0].pat
  return timecat(...steps.map((s) => [s.weight, s.pat] as [Fraction, Pattern]))
}

/** < a b c >: one step per cycle (a step of weight w lasts w cycles). */
function alternation(steps: Step[]): Pattern {
  if (steps.length === 0) return silence
  const total = steps.reduce((s, x) => s.add(x.weight), F(0))
  return timecat(...steps.map((s) => [s.weight, s.pat] as [Fraction, Pattern]))._slow(total)
}

/** a | b | c: one of the layers per cycle, picked at random (seeded by the cycle). */
function randomChoice(pats: Pattern[], seed: number): Pattern {
  const r = seededRand(seed)
  return new Pattern((span) => {
    const c = span.begin.sam()
    const x = r.query(new (span.constructor as any)(c, c))[0].value as number
    return pats[Math.floor(x * pats.length)].query(span)
  }).splitQueries()
}

const cache = new Map<string, Pattern>()

/** Parses mini-notation into a pattern (results are cached per string). */
export function mini(src: string): Pattern {
  let p = cache.get(src)
  if (!p) {
    p = new Parser(src).parse()
    cache.set(src, p)
  }
  return p
}

export const m = mini
setMiniParser(mini)
export { isPattern }

/** The n-th random operator in a mini-notation string reads `rand` 0.0003 cycles later per index
 *  (inferred from Strudel's output: the first ? matches plain rand, the next ones are offset). */
function seededRand(seed: number): Pattern<number> {
  return seed === 0 ? rand : rand._early(seed * 0.0003)
}
