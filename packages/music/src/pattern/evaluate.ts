// Evaluates a Strudel-style piece: `setcpm(...)`, `$:` parts, `_$:` muted parts, plain JS helpers.
// The source is rewritten with acorn: labelled `$:` statements become part registrations, and
// double-quoted strings and plain template strings become mini-notation patterns (single-quoted
// strings stay JS strings), as in Strudel.

import * as acorn from 'acorn'
import { F, Fraction } from './fraction.ts'
import { Pattern, reify, setCps } from './pattern.ts'
import { TimeSpan } from './span.ts'
import { library } from './library.ts'
import { instrumentsOf } from './instruments.ts'
import { type Automation, Mixer, resolveLanes } from './automation.ts'
import { type Cast, cast, hearingCasts } from './compose.ts'
import { type Layout, type SectionOptions, readSections } from './layout.ts'

export type PatternEvent = { t: number; dur: number; value: any }
export type Piece = {
  cps: number
  parts: Pattern[]
  /** Events with onsets in [0, seconds), sorted by time. */
  events(seconds: number): PatternEvent[]
  /** bus / master settings from mix() and master(), sampled at control rate (this engine's extension) */
  automation(seconds: number): Automation | undefined
  /** the sound packs the piece loads with samples(), in order */
  packs: PackRequest[]
  /** what each of `parts` was written as: its line, and the name a `// part: name` comment gives it */
  partInfo: PartInfo[]
  /** for each event of `events(seconds)`, in the same order, the index of the part it came from */
  eventParts(seconds: number): number[]
  /** `events(seconds)` and `eventParts(seconds)` from one reading of the piece (each alone reads it again) */
  eventsByPart(seconds: number): { events: PatternEvent[]; parts: number[] }
  /** the seats the piece declares with cast(), read over its first `seconds`: the parts each member is, and who is
   *  heard in each bar. Empty, and read at no cost, for a piece that calls no cast(). */
  seats(seconds: number): Seat[]
  /** the sections the piece names with sections(), and the blocks and phrases they are read in; undefined for a
   *  piece that names none. A label: it changes nothing the piece plays. */
  layout?: Layout
  /** resampling: patterns rendered to a buffer before the piece and played as sounds by name, in order */
  bounces(): Bounce[]
}
/** `bounce(name, pattern, {bars, at, root, tail, fx})`: `bars` cycles of `pattern` from cycle `at`, rendered to the
 *  sound `name` (events in seconds from the bounce's start; `root` is the note that plays it at speed 1; `fx` are
 *  master()-style parameters applied to the bounce's sum) */
export interface Bounce { name: string; seconds: number; root: number | string; events: PatternEvent[]; fx?: Record<string, any> }

/** where a part (a `$:` statement) is in the code. `label` is the name a `// part: name` comment gives it, on
 *  the `$:` line or in the comment lines just above it; the same label on several parts makes them one element. */
export type PartInfo = { line: number; label?: string }

/** a job several parts take turns in, as cast() declares it */
export interface Seat {
  name: string
  /** in the order the piece names them; `parts` are the indexes of the parts made of the member (none: no `$:` plays it) */
  members: { name: string; parts: number[] }[]
  /** for each bar of the piece, the members with a note that starts in it */
  bars: string[][]
}

/** what samples() was called with: a pack by address, or a map of sound names written in the piece */
export type PackRequest = { from: string } | { map: Record<string, unknown>; base?: string }

type Edit = { start: number; end: number; text: string }

/** controls whose argument may be one fraction, read whole ("3/16" is a dotted eighth, not 3 slowed by 16) */
const WHOLE_FRACTION = new Set(['delaysync'])
const ONE_FRACTION = /^\s*\d*\.?\d+\s*\/\s*\d*\.?\d+\s*[tTdD.]?\s*$/

/** Rewrites the source; exported for tests. */
export function transpile(code: string): string {
  return rewrite(code, false).code
}

/** The rewrite, and the `$:` statements in the order they are written. With `tag`, a part registers with the
 *  number of its statement, so the piece can say which statement a part came from. */
function rewrite(code: string, tag: boolean): { code: string; statements: PartInfo[] } {
  const comments: acorn.Comment[] = []
  const ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, locations: true, onComment: comments }) as any
  const edits: Edit[] = []
  const statements: PartInfo[] = []
  const lines = code.split('\n')
  const labelOf = (line: number): string | undefined => {
    const own = comments.find((c) => c.loc!.start.line === line && /part:\s*\S/.test(c.value))
    if (own) return /part:\s*(.+)$/.exec(own.value)![1].trim()
    for (let l = line - 1; l >= 1; l--) {
      if (!/^\s*\/\//.test(lines[l - 1])) break
      const m = /\/\/\s*part:\s*(.+)$/.exec(lines[l - 1])
      if (m) return m[1].trim()
    }
    return undefined
  }
  // `plain`: inside samples(...), where a string is an address or a file name and never a pattern
  // `whole`: the argument of a note-value control written as one fraction, `.delaysync("3/16")`: the notation would
  // read "/" as a slow-down, so the string stays a string
  const whole = new Set<any>()
  const visit = (node: any, parent: any, key: string, plain = false) => {
    if (!node || typeof node.type !== 'string') return
    // `sections('intro 16 | drop 32')`: the plan is text in either kind of quotes, never a pattern
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && (node.callee.name === 'samples' || node.callee.name === 'sections')) plain = true
    if (node.type === 'CallExpression' && node.arguments.length === 1 && node.arguments[0].type === 'Literal' && typeof node.arguments[0].value === 'string') {
      const name = node.callee.type === 'Identifier' ? node.callee.name : node.callee.type === 'MemberExpression' && !node.callee.computed ? node.callee.property.name : ''
      if (WHOLE_FRACTION.has(name) && ONE_FRACTION.test(node.arguments[0].value)) whole.add(node.arguments[0])
    }
    // the same as a bus setting: mix(8, { delaysync: "3/16" })
    if (node.type === 'Property' && node.value?.type === 'Literal' && typeof node.value.value === 'string' && WHOLE_FRACTION.has(node.key.name ?? node.key.value) && ONE_FRACTION.test(node.value.value)) whole.add(node.value)
    if (node.type === 'LabeledStatement' && (node.label.name === '$' || node.label.name === '_$') && node.body.type === 'ExpressionStatement') {
      const fn = node.label.name === '$' ? '__part' : '__mute'
      edits.push({ start: node.start, end: node.body.expression.start, text: `${fn}(` })
      let close = ')'
      if (node.label.name === '$') {
        if (tag) close = `, ${statements.length})`
        const line = node.loc.start.line
        statements.push({ line, label: labelOf(line) })
      }
      edits.push({ start: node.body.expression.end, end: node.body.expression.end, text: close })
    }
    if (node.type === 'Literal' && typeof node.value === 'string' && node.raw?.startsWith('"')) {
      const isKey = parent?.type === 'Property' && key === 'key' && !parent.computed
      const isImport = parent?.type === 'ImportDeclaration' || parent?.type === 'ExportNamedDeclaration'
      if (!isKey && !isImport && !plain && !whole.has(node)) edits.push({ start: node.start, end: node.end, text: `__mini(${node.raw})` })
    }
    if (node.type === 'TemplateLiteral' && node.expressions.length === 0 && parent?.type !== 'TaggedTemplateExpression' && !plain) {
      edits.push({ start: node.start, end: node.end, text: `__mini(${JSON.stringify(node.quasis[0].value.cooked)})` })
    }
    for (const k of Object.keys(node)) {
      if (k === 'type' || k === 'start' || k === 'end' || k === 'loc') continue
      const v = node[k]
      if (Array.isArray(v)) v.forEach((c) => visit(c, node, k, plain))
      else if (v && typeof v === 'object' && typeof v.type === 'string') visit(v, node, k, plain)
    }
  }
  visit(ast, undefined, '')
  edits.sort((a, b) => b.start - a.start || b.end - a.end)
  let out = code
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end)
  return { code: out, statements }
}

/** Runs a piece and returns its tempo, parts and an event query. */
export function evaluate(code: string): Piece {
  const parts: Pattern[] = []
  /** per part, the number of the `$:` statement that registered it */
  const written: number[] = []
  let cps = 0.5
  const mixer = new Mixer()
  const packs: PackRequest[] = []
  const bounceDefs: { name: string; pat: Pattern; bars: number; at: number; root: number | string; tail: number; fx?: Record<string, any> }[] = []
  const casts: Cast[] = []
  let layout: Layout | undefined
  const scope: Record<string, any> = {
    ...library,
    cast: (seat: string, members: Record<string, any>, plan: string) => {
      const c = cast(seat, members, plan)
      casts.push(c)
      return c
    },
    sections: (plan: string, opts?: SectionOptions) => {
      if (layout) throw new Error('sections(): the piece names its sections twice. Name them once, in one plan')
      layout = readSections(plan, opts)
    },
    mix: (orbit: number, params: Record<string, any>) => mixer.mix(orbit, params ?? {}),
    bus: (orbit: number, params: Record<string, any>) => mixer.mix(orbit, params ?? {}),
    master: (params: Record<string, any>) => mixer.setMaster(params ?? {}),
    instrument: instrumentsOf((orbit, params) => mixer.setUnder(orbit, params), () => cps),
    bounce: (name: string, pat: any, o: Record<string, any> = {}) => {
      // option values written in double quotes arrive as patterns: take their first value
      const val = (x: any) => (x instanceof Pattern ? x.query(new TimeSpan(F(0), F(1)))[0]?.value : x)
      bounceDefs.push({ name: String(val(name)), pat: reify(pat), bars: Number(val(o.bars) ?? 1), at: Number(val(o.at) ?? 0), root: val(o.root) ?? 'c3', tail: Number(val(o.tail) ?? 0), fx: o.fx })
      return name
    },
    setcpm: (cpm: number) => {
      cps = Number(cpm) / 60
      setCps(cps)
    },
    setcps: (c: number) => {
      cps = Number(c)
      setCps(cps)
    },
    setCps: (c: number) => {
      cps = Number(c)
      setCps(cps)
    },
    samples: (source: unknown, base?: unknown) => {
      if (typeof source === 'string') packs.push({ from: source })
      else if (source && typeof source === 'object') packs.push({ map: source as Record<string, unknown>, base: typeof base === 'string' ? base : undefined })
    },
    hush: () => {
      parts.length = 0
      written.length = 0
      layout = undefined
    },
    __part: (p: any, statement: number) => {
      const pat = reify(p)
      parts.push(pat)
      written.push(statement)
      return pat
    },
    __mute: (p: any) => p,
    __mini: (s: string) => library.mini(s),
  }
  const names = Object.keys(scope).filter((k) => /^[A-Za-z_$][\w$]*$/.test(k))
  const { code: body, statements } = rewrite(code, true)
  // library names are parameters of the outer function, the piece runs in an inner function so its
  // own top-level consts may shadow them
  const factory = new Function(...names, `return function () {\n${body}\n}`)
  factory(...names.map((k) => scope[k]))()
  return {
    cps,
    parts,
    packs,
    events: (seconds: number) => queryEvents(parts, cps, seconds),
    partInfo: written.map((i) => ({ ...statements[i] })),
    eventParts: (seconds: number) => queryTagged(parts, cps, seconds).map((e) => e.part),
    eventsByPart: (seconds: number) => {
      const tagged = queryTagged(parts, cps, seconds)
      return { events: tagged.map(({ t, dur, value }) => ({ t, dur, value })), parts: tagged.map((e) => e.part) }
    },
    seats: (seconds: number) => seatsOf(casts, parts, cps, seconds),
    ...(layout && { layout }),
    automation: (seconds: number) => (mixer.empty ? undefined : mixer.automation(seconds, cps, library.mini)),
    bounces: () => bounceDefs.map((b) => {
      const seconds = b.bars / cps + b.tail
      const pat = b.at ? b.pat.early(b.at) : b.pat
      let fx: Record<string, any> | undefined
      if (b.fx) { const m = new Mixer(); m.setMaster(b.fx); fx = m.automation(seconds, cps, library.mini).master }
      // events whose onset lies in the bounced bars (the tail only lets them ring)
      const events = queryEvents([pat], cps, b.bars / cps)
      return { name: b.name, seconds, root: b.root, events, fx }
    }),
  }
}

/** The seats of a piece. Casts that name the same seat are one: a piece may cast its bass again for each section. */
function seatsOf(casts: Cast[], parts: Pattern[], cps: number, seconds: number): Seat[] {
  if (!casts.length) return []
  setCps(cps)
  const nBars = Math.max(1, Math.ceil(seconds * cps - 1e-6))
  const byName = new Map<string, Seat>()
  for (const c of casts) {
    let seat = byName.get(c.seat)
    if (!seat) byName.set(c.seat, (seat = { name: c.seat, members: [], bars: Array.from({ length: nBars }, () => []) }))
    for (const name of Object.keys(c)) if (!seat.members.some((m) => m.name === name)) seat.members.push({ name, parts: [] })
  }
  for (const [part, p] of parts.entries()) for (let bar = 0; bar < nBars; bar++) {
    hearingCasts((c, name, sounds) => {
      const seat = byName.get(c.seat)
      const member = seat?.members.find((m) => m.name === name)
      if (!seat || !member) return
      if (!member.parts.includes(part)) member.parts.push(part)
      if (sounds && !seat.bars[bar].includes(name)) seat.bars[bar].push(name)
    }, () => p.queryArc(bar, bar + 1))
  }
  for (const seat of byName.values()) seat.bars = seat.bars.map((who) => seat.members.map((m) => m.name).filter((n) => who.includes(n)))
  return [...byName.values()]
}

/** Events with onsets in [0, seconds): t and dur in seconds; dur includes `clip` (legato). */
export function queryEvents(parts: Pattern[], cps: number, seconds: number): PatternEvent[] {
  return queryTagged(parts, cps, seconds).map(({ t, dur, value }) => ({ t, dur, value }))
}

/** queryEvents, each event with the index of the part it came from */
function queryTagged(parts: Pattern[], cps: number, seconds: number): (PatternEvent & { part: number })[] {
  setCps(cps)
  const end: Fraction = F(seconds).mul(F(cps))
  const out: (PatternEvent & { k: number; part: number })[] = []
  let k = 0
  for (const [part, p] of parts.entries()) {
    for (const h of p.queryArc(0, end)) {
      if (!h.whole || !h.hasOnset()) continue
      if (h.whole.begin.lt(F(0)) || h.whole.begin.gte(end)) continue
      const v = h.value
      const clip = v && typeof v === 'object' && typeof v.clip === 'number' ? v.clip : 1
      const t = h.whole.begin.valueOf() / cps
      const whole = h.whole.end.sub(h.whole.begin).valueOf()
      const dur = (whole / cps) * clip
      out.push({ t, dur, value: resolveLanes(v, dur, cps, whole), k: k++, part })
    }
  }
  out.sort((a, b) => a.t - b.t || a.k - b.k)
  return out
}
