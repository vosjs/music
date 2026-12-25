// The notes of a piece, checked: a list of composition checks (melody, harmony, how the parts fit, form)
// measured on the events a piece's code produces, each reported as pass or fail with its numbers.
//
// 1 cycle = 1 bar of 4/4; beats are quarters of a cycle. Parts are the `$:` statements, labelled by a
// `// part: name` comment (on the `$:` line or the comment lines just above it), else by their sound.
// The checker works out each part's role (drums, bass, chords, lead, counter-line, arpeggio) from its notes;
// `overrides` names a role for a label where it guesses wrong.
//
// `checkNotes` RUNS the piece's code (it is JavaScript). Call it only with code you would run yourself.

import * as acorn from 'acorn'
import { evaluate, layoutWords, library, noteToMidi, placeOf, queryEvents, sectionName, unknownChords, type Pattern, type PatternEvent, type Seat } from '../pattern/index.ts'

const TOL = 1 / 32 // grid tolerance in bars (swing, humanised timing)
const E8 = 1 / 8 // an 8th, in bars
const BEAT = 1 / 4

export type Note = { t: number; d: number; m: number; s: string; v: number }
export type PartRole = 'drums' | 'bass' | 'chords' | 'lead' | 'counter' | 'arp' | 'other' | 'ignore'
export type Element = { label: string; parts: number[]; role: PartRole; notes: Note[]; hits: Note[]; doubles: string[]; seat?: string }
/** one check: what was measured, what it is held to, and `source`, the heading of the composition notes the check comes from (melody, harmony, parts, genres) */
export type NotesRow = { item: string; measured: string; target: string; source: string; result: 'PASS' | 'FAIL' | 'n/a' }
export type NotesReport = { file: string; seconds: number; bars: number; cps: number; style: string; elements: { label: string; role: PartRole; notes: number; median: number; poly: number; firstBar: number; doubles: string[] }[]; rows: NotesRow[] }

// ------------------------------------------------------------------ parts and labels

/** Evaluates the piece and returns, per `$:` statement, its pattern(s) and a label.
 *  `read`, when the caller has already read the piece over these seconds, is each part's events in the piece's
 *  order (the events of `eventsByPart` split by part): the parts are then not read a second time. */
export function partsOf(code: string, seconds: number, read?: PatternEvent[][]) {
  const comments: acorn.Comment[] = []
  const ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, locations: true, onComment: comments }) as any
  const stmts: any[] = []
  const visit = (n: any) => {
    if (!n || typeof n.type !== 'string') return
    if (n.type === 'LabeledStatement' && n.label.name === '$') stmts.push(n)
    for (const k of Object.keys(n)) {
      if (k === 'loc') continue
      const v = n[k]
      if (Array.isArray(v)) v.forEach(visit)
      else if (v && typeof v === 'object' && typeof v.type === 'string') visit(v)
    }
  }
  visit(ast)
  // each `$:` expression is wrapped in a fresh pattern remembered with its statement number
  const edits: [number, number, string][] = []
  stmts.forEach((st, i) => {
    if (st.body.type !== 'ExpressionStatement') return
    edits.push([st.body.expression.start, st.body.expression.start, `__ncWrap(${i}, `], [st.body.expression.end, st.body.expression.end, ')'])
  })
  edits.sort((x, y) => y[0] - x[0])
  let out = code
  for (const [s0, s1, text] of edits) out = out.slice(0, s0) + text + out.slice(s1)
  const owner = new WeakMap<Pattern, number>()
  const lib = library as any
  lib.__ncWrap = (i: number, x: any) => {
    const p = lib.reify(x)
    const q = new lib.Pattern(p.query)
    owner.set(q, i)
    return q
  }
  let piece: ReturnType<typeof evaluate>
  unknownChords.clear()
  try {
    piece = evaluate(out)
  } finally {
    delete lib.__ncWrap
  }
  const seats = piece.seats(seconds)
  /** the seat a part takes turns in (the first, for a part made of two) and its members there */
  const seatOf = (part: number): { name: string; members: string[] } | undefined => {
    for (const s of seats) {
      const members = s.members.filter((m) => m.parts.includes(part)).map((m) => m.name)
      if (members.length) return { name: s.name, members }
    }
    return undefined
  }
  const lines = code.split('\n')
  const labelOf = (st: any): string | undefined => {
    const L = st.loc.start.line
    const own = comments.find((c) => c.loc!.start.line === L && /part:\s*\S/.test(c.value))
    if (own) return /part:\s*(.+)$/.exec(own.value)![1].trim()
    for (let l = L - 1; l >= 1; l--) {
      if (!/^\s*\/\//.test(lines[l - 1])) break
      const m = /\/\/\s*part:\s*(.+)$/.exec(lines[l - 1])
      if (m) return m[1].trim()
    }
    return undefined
  }
  return piece.parts.map((p, i) => {
    const stmt = stmts[owner.get(p) ?? -1]
    return { label: stmt ? labelOf(stmt) : undefined, ident: stmt ? identOf(stmt.body.expression) : undefined, seat: seatOf(i), seats, layout: piece.layout, events: read ? (read[i] ?? []) : queryEvents([p], piece.cps, seconds), cps: piece.cps }
  })
}

const GENERIC = new Set(['S', 'B', 'O', 'line', 'seq', 'bars', 'perBar', 'on', 'sec', 'per', 'lane', 'stack', 'arrange'])
/** The name a `$:` expression is built on: `kick`, `glock.room(...)` -> glock, `pluck(hook)` -> pluck(hook). */
function identOf(e: any): string | undefined {
  while (e) {
    if (e.type === 'CallExpression' && e.callee.type === 'MemberExpression') e = e.callee.object
    else if (e.type === 'MemberExpression') e = e.object
    else break
  }
  if (!e) return undefined
  const ok = (name: string) => !(name in library) && !GENERIC.has(name) && name.length > 1
  if (e.type === 'Identifier') return ok(e.name) ? e.name : undefined
  if (e.type === 'CallExpression' && e.callee.type === 'Identifier') {
    if (ok(e.callee.name)) {
      const a = e.arguments[0]
      // (`undefined` is an identifier too, and names nothing)
      return a?.type === 'Identifier' && a.name !== 'undefined' && ok(a.name) ? `${e.callee.name}(${a.name})` : e.callee.name
    }
    // a library or generic call (note(HOOK), B(FILL), S(O, str(...))): the first argument that names something
    for (const a of e.arguments) {
      const id = identOf(a)
      if (id) return id
    }
  }
  return undefined
}

const midiOf = (v: any): number | undefined => {
  if (v.note !== undefined) {
    if (typeof v.note === 'number') return v.note
    // a note may be a number written as text, fractions included ("34.80": a sample pitched between two
    // semitones), which the engine plays as that number
    const text = String(v.note).trim(), n = Number(text)
    return text !== '' && Number.isFinite(n) ? n : noteToMidi(text)
  }
  if (typeof v.freq === 'number') return 69 + 12 * Math.log2(v.freq / 440)
  return undefined
}
const soundOf = (v: any) => (v.s ?? 'synth') + (v.bank ? '/' + v.bank : '')
const mostCommon = (xs: string[]) => {
  const c = new Map<string, number>()
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1)
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '?'
}
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : NaN)

// ------------------------------------------------------------------ elements and roles

const pc = (m: number) => ((Math.round(m) % 12) + 12) % 12
/** onset groups: notes starting together (within TOL) */
export function groups(notes: Note[]): Note[][] {
  const out: Note[][] = []
  for (const n of [...notes].sort((a, b) => a.t - b.t || a.m - b.m)) {
    const g = out[out.length - 1]
    if (g && n.t - g[0].t <= TOL / 2) g.push(n)
    else out.push([n])
  }
  return out
}
const poly = (notes: Note[]) => {
  const g = groups(notes)
  // octave doublings inside a part (a lead stacked with itself an octave up) are not chords
  return g.length ? g.filter((x) => new Set(x.map((n) => pc(n.m))).size >= 2).length / g.length : 0
}
const onsetKey = (notes: Note[]) => [...new Set(notes.map((n) => Math.round(n.t * 32)))]

/** B doubles A: same number of notes, a constant time offset (<= half a bar) and a constant octave offset. */
function doubles(a: Note[], b: Note[]): boolean {
  if (a.length !== b.length || a.length === 0) return false
  const ord = (x: Note, y: Note) => Math.round(x.t * 48) - Math.round(y.t * 48) || x.m - y.m
  const A = [...a].sort(ord), B = [...b].sort(ord)
  const dt = B[0].t - A[0].t, dm = Math.round(B[0].m - A[0].m)
  if (Math.abs(dt) > 0.5 || dm % 12 !== 0) return false
  // a constant offset (echo, layer, octave doubling); 1/24 bar leaves room for swing applied after a shift
  return A.every((n, i) => Math.abs(B[i].t - n.t - dt) < 0.042 && Math.round(B[i].m - n.m) === dm)
}

/** B is a voice of chord part A: (nearly) the same onsets, not below it. */
function voiceOf(chord: Note[], b: Note[]): boolean {
  const ka = new Set(onsetKey(chord)), kb = onsetKey(b)
  if (kb.length < 2) return false
  const shared = kb.filter((k) => ka.has(k)).length
  return shared / kb.length >= 0.9 && shared / ka.size >= 0.5 && median(b.map((n) => n.m)) >= Math.min(48, ...chord.map((n) => n.m))
}

const words = (label: string) => label.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
const hint = (re: string) => (label: string) => new RegExp(`(^|[^a-z])(${re})`).test(words(label))
/** A line stacked with itself at octaves or 12ths (one part, e.g. a pluck = sine + twelfth): its lowest notes, else undefined. */
function layered(notes: Note[]): Note[] | undefined {
  const g = groups(notes)
  const multi = g.filter((x) => x.length >= 2)
  if (multi.length < 0.9 * g.length) return undefined
  const sig = (x: Note[]) => x.slice(1).map((n) => Math.round(n.m - x[0].m))
  if (!multi.every((x) => sig(x).every((iv) => [0, 12, 19, 24, 31, 36].includes(iv)))) return undefined
  return g.map((x) => x[0])
}
/** A line with its own echo in the same part (copies dt later, quieter): the line without the echo, else undefined. */
function deEcho(notes: Note[]): Note[] | undefined {
  let best: Set<Note> | undefined
  for (let k = 1; k <= 8; k++) {
    const dt = k / 16
    const echo = new Set(notes.filter((n) => notes.some((p) => p !== n && Math.round(p.m) === Math.round(n.m) && Math.abs(n.t - p.t - dt) < 0.02 && p.v > n.v)))
    if (!best || echo.size > best.size) best = echo
  }
  if (!best || best.size < 0.3 * notes.length) return undefined
  // echoes whose source fell outside the query (a section start) remain: drop notes much quieter than their group
  return groups(notes.filter((n) => !best!.has(n))).flatMap((g) => g.filter((n) => n.v >= 0.5 * Math.max(...g.map((x) => x.v))))
}
const LEAD_HINT = hint('lead|hook|melod|vocal|vox|voice|guitar|gtr|flute|whistle|sax|trumpet|horn|violin|mel')
const DRUM_HINT = hint('kick|kpat|bd|drum|taiko|perc|o?hat|hh|oh|snare|spat|sd|clap|cp|rim|conga|shaker|crash|cr|ride|rd|tom|lt|fill|swell|riser|whoosh|impact|boom|white|noise|duck|side|vinyl|tape|crackle|hiss|breaks')
const BASS_HINT = hint('bass|sub')
/** what a seat's own name says its parts are: a role the piece states, where the notes would only be guessed at */
const seatRole = (seat: string | undefined): PartRole | undefined => {
  if (!seat) return undefined
  if (BASS_HINT(seat)) return 'bass'
  if (LEAD_HINT(seat)) return 'lead'
  return DRUM_HINT(seat) || hint('top|cymbal')(seat) ? 'drums' : undefined
}
/** The members of a seat as one line: where two parts strike together an octave apart (a sub under the seat), the lower note is the line. */
function oneLine(notes: Note[]): Note[] {
  return groups(notes).flatMap((g) => (new Set(g.map((n) => pc(n.m))).size === 1 ? [g[0]] : g))
}
function isArp(notes: Note[]): boolean {
  const ds = notes.map((n) => Math.round(n.d * 64))
  const top = mostCommon(ds.map(String))
  const bars = new Set(notes.map((n) => Math.floor(n.t))).size
  return ds.filter((d) => String(d) === top).length / ds.length >= 0.75 && notes.length / bars >= 4
}

export function buildElements(parts: { label?: string; ident?: string; seat?: { name: string }; events: { t: number; dur: number; value: any }[]; cps: number }[], overrides: Record<string, PartRole>): Element[] {
  const raw: Element[] = []
  const used = new Map<string, number>()
  for (const [i, p] of parts.entries()) {
    const notes: Note[] = [], hits: Note[] = []
    for (const e of p.events) {
      const v = e.value ?? {}
      if (v.gain === 0 || v.velocity === 0 || v.swell !== undefined) continue
      // noise sources ignore `note`: they are hits
      const m = /^(white|pink|brown|crackle)$/.test(v.s) ? undefined : midiOf(v)
      const n = { t: e.t * p.cps, d: e.dur * p.cps, m: m ?? 0, s: soundOf(v), v: (v.gain ?? 1) * (v.velocity ?? 1) * (v.postgain ?? 1) }
      if (m === undefined) hits.push(n)
      else notes.push(n)
    }
    if (!notes.length && !hits.length) continue
    // a line doubled at octaves/12ths, or with its echo, inside one part is still one line
    if (poly(notes) >= 0.4) {
      const dry = deEcho(notes) ?? notes
      const line = layered(dry) ?? (dry !== notes && poly(dry) < 0.2 ? dry : undefined)
      if (line) notes.splice(0, notes.length, ...line)
    }
    const snd = mostCommon((notes.length ? notes : hits).map((n) => n.s))
    let label = p.label ?? (p.ident ? `${p.ident}:${snd}` : snd)
    const k = (used.get(label) ?? 0) + 1
    used.set(label, k)
    if (k > 1) label += '#' + k
    raw.push({ label, parts: [i], role: 'other', notes, hits, doubles: [], ...(p.seat && { seat: p.seat.name }) })
  }
  // a role the caller names, else the one the part's seat states
  const override = (el: Element): PartRole | undefined => {
    // a label matches itself, itself without the #n suffix, or its name before ':' (all `HOOK:...` parts)
    const base = el.label.split('#')[0]
    for (const [lab, role] of Object.entries(overrides)) if (el.label === lab || base === lab || base.split(':')[0] === lab) return role
    return seatRole(el.seat)
  }
  // drums: every part without pitches is one element
  const drums: Element = { label: 'drums', parts: [], role: 'drums', notes: [], hits: [], doubles: [] }
  const pitched: Element[] = []
  for (const el of raw) {
    if (override(el) === 'ignore') continue
    // a member of a bass or lead seat that is all noise is still the seat's, not a drum
    const seated = el.seat !== undefined && (override(el) === 'bass' || override(el) === 'lead') && raw.some((x) => x.seat === el.seat && x.notes.length > 0)
    if ((!el.notes.length && !seated) || override(el) === 'drums' || (!override(el) && DRUM_HINT(el.label))) {
      drums.parts.push(...el.parts)
      drums.hits.push(...el.hits, ...el.notes)
      drums.doubles.push(el.label)
    } else pitched.push(el)
  }
  // merge doubles (detuned pairs, octave doublings, echoes), then voices of chord parts
  const merged: Element[] = []
  for (const el of pitched) {
    const host = merged.find((h) => !override(el) && doubles(h.notes, el.notes))
    if (host) host.doubles.push(el.label), host.parts.push(...el.parts)
    else merged.push(el)
  }
  for (const el of [...merged]) {
    if (override(el)) continue
    const host = merged.find((h) => h !== el && poly(h.notes) >= 0.4 && poly(el.notes) < 0.4 && !BASS_HINT(el.label) && voiceOf(h.notes, el.notes))
    if (host) {
      host.notes.push(...el.notes)
      host.doubles.push(el.label + ' (voice)', ...el.doubles)
      host.parts.push(...el.parts)
      merged.splice(merged.indexOf(el), 1)
    }
  }
  // roles; several parts given the same --parts role lead or bass become one line
  for (const el of merged) el.role = override(el) ?? 'other'
  for (const r of ['lead', 'bass'] as PartRole[]) {
    const same = merged.filter((e) => e.role === r)
    for (const e of same.slice(1)) {
      same[0].notes.push(...e.notes)
      same[0].hits.push(...e.hits)
      same[0].doubles.push(e.label, ...e.doubles)
      same[0].parts.push(...e.parts)
      merged.splice(merged.indexOf(e), 1)
    }
    if (same.length > 1 && same.some((e) => e.seat)) same[0].notes = oneLine(same[0].notes)
  }
  const free = () => merged.filter((e) => !override(e))
  const med = (e: Element) => median(e.notes.map((n) => n.m))
  if (!merged.some((e) => e.role === 'bass')) {
    const cands = free().filter((e) => poly(e.notes) < 0.3 && (med(e) < 52 || (BASS_HINT(e.label) && med(e) < 60)))
    cands.sort((a, b) => b.notes.length - a.notes.length)
    if (cands[0]) cands[0].role = 'bass'
  }
  for (const e of free()) if (e.role === 'other' && poly(e.notes) >= 0.4) e.role = 'chords'
  const melodic = free().filter((e) => e.role === 'other' && med(e) >= 55 && e.notes.length >= 6)
  if (!merged.some((e) => e.role === 'lead')) {
    const score = (e: Element) => (LEAD_HINT(e.label) ? 100 : 0) + (isArp(e.notes) ? -50 : 0) + new Set(e.notes.map((n) => Math.round(n.d * 32))).size + new Set(e.notes.map((n) => Math.round(n.m))).size / 2
    const best = [...melodic].sort((a, b) => score(b) - score(a))[0]
    if (best) best.role = 'lead'
  }
  for (const e of melodic) if (e.role === 'other') e.role = isArp(e.notes) ? 'arp' : 'counter'
  // a line that only doubles the lead (octaves, 12ths, unison) in another part is part of the lead's sound
  const lead = merged.find((e) => e.role === 'lead')
  if (lead) for (const e of merged) {
    if ((e.role !== 'counter' && e.role !== 'arp') || override(e)) continue
    const dbl = e.notes.filter((n) => lead.notes.some((l) => Math.abs(l.t - n.t) <= TOL && [0, 12, 19, 24].includes(Math.abs(Math.round(n.m - l.m))))).length
    if (dbl >= 0.9 * e.notes.length) {
      e.role = 'other'
      lead.doubles.push(e.label + ' (doubling)')
    }
  }
  for (const e of merged) e.notes.sort((a, b) => a.t - b.t || a.m - b.m)
  drums.hits.sort((a, b) => a.t - b.t)
  return drums.parts.length ? [drums, ...merged] : merged
}

// ------------------------------------------------------------------ harmony

const PC: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
/** Chord symbol -> pitch classes (root first). Knows triads, sus, dim, aug, 6, 7, maj7, 9, 11, 13, add, alterations, slash bass. */
export function chordPcs(sym: string): number[] {
  const m = /^([A-Ga-g])([#b]*)([^/]*)(?:\/([A-Ga-g][#b]*))?$/.exec(sym.trim())
  if (!m) throw new Error(`unknown chord "${sym}"`)
  const r = (PC[m[1].toLowerCase()] + [...m[2]].reduce((a, c) => a + (c === '#' ? 1 : -1), 0) + 12) % 12
  const q = m[3]
  const minor = /^(m(?!aj)|-|min)/.test(q)
  let iv: number[]
  if (/^(dim|o)/.test(q)) iv = [3, 6]
  else if (/^(h|ø)|m7b5/.test(q)) iv = [3, 6, 10]
  else if (/^(aug|\+)/.test(q)) iv = [4, 8]
  else if (/sus2/.test(q)) iv = [2, 7]
  else if (/sus/.test(q)) iv = [5, 7]
  else if (q === '5') iv = [7]
  else iv = [minor ? 3 : 4, 7]
  if (/(maj|\^|M)(7|9|11|13)?/.test(q) && /maj|\^|M7|M9/.test(q)) iv.push(11)
  else if (/^(dim7|o7)/.test(q)) iv.push(9)
  else if (/(^|[^d])(7|9|11|13)/.test(q.replace(/add\d+|b\d+|#\d+/g, ''))) iv.push(10)
  if (/6/.test(q)) iv.push(9)
  if (/(^|[^b#])9|69|add9|add2|^2$/.test(q.replace(/b9|#9/g, ''))) iv.push(2)
  if (/(^|[^b#])11/.test(q)) iv.push(5)
  if (/(^|[^b#])13/.test(q)) iv.push(9, 2)
  if (/b9/.test(q)) iv.push(1)
  if (/#9/.test(q)) iv.push(3)
  if (/#11/.test(q)) iv.push(6)
  if (/b13/.test(q)) iv.push(8)
  if (/alt/.test(q)) iv.push(10, 1, 3, 6, 8)
  const out = [r, ...iv.map((x) => (r + x) % 12)]
  if (m[4]) out.push((PC[m[4][0].toLowerCase()] + [...m[4].slice(1)].reduce((a, c) => a + (c === '#' ? 1 : -1), 0) + 12) % 12)
  return [...new Set(out)]
}

type Group = { t: number; end: number; pcs: Set<number>; pitches: number[] }
function chordGroups(el: Element): Group[] {
  return groups(el.notes).filter((g) => g.length >= 2).map((g) => ({ t: g[0].t, end: Math.max(...g.map((n) => n.t + n.d)), pcs: new Set(g.map((n) => pc(n.m))), pitches: [...new Set(g.map((n) => Math.round(n.m)))].sort((a, b) => a - b) }))
}
/** a chord tone of the sounding set, or a root the (rootless) voicing implies: its 3rd and 7th or 5th are there */
export function fitsChord(set: Set<number> | undefined, p: number): boolean {
  if (!set) return false
  if (set.has(p)) return true
  const has = (x: number) => set.has((p + x) % 12)
  return (has(3) || has(4)) && (has(7) || has(10) || has(11))
}
/** latest note of a monophonic line at time x (onset within the last `within` bars) */
function noteAt(notes: Note[], x: number, within = 0.5): Note | undefined {
  let best: Note | undefined
  for (const n of notes) {
    if (n.t > x + TOL) break
    if (x - n.t <= within || n.t + n.d > x) best = best && best.t === n.t ? (n.m > best.m ? n : best) : n
  }
  return best && (x - best.t <= within || best.t + best.d > x) ? best : undefined
}

function harmony(els: Element[], chordArg: string | undefined) {
  const cg = els.filter((e) => e.role === 'chords').map(chordGroups).filter((g) => g.length)
  // changes are read from one reference part: the chord part covering the most bars (then the fewest strikes)
  const barsOf = (g: Group[]) => new Set(g.map((x) => Math.floor(x.t + TOL))).size
  const ref = [...cg].sort((a, b) => barsOf(b) - barsOf(a) || a.length - b.length)[0]
  const bars = chordArg?.trim().split(/[\s|]+/).filter(Boolean).map((b) => b.split(',').map(chordPcs))
  const fromArg = (x: number): number[] | undefined => {
    if (!bars?.length) return undefined
    const b = bars[((Math.floor(x + 1e-9) % bars.length) + bars.length) % bars.length]
    return b[Math.min(b.length - 1, Math.floor((x - Math.floor(x + 1e-9)) * b.length + 1e-9))]
  }
  // arpeggios spell the chord too: their notes of the last half bar count
  const arps = els.filter((e) => e.role === 'arp').flatMap((e) => e.notes)
  const fromParts = (x: number): Set<number> | undefined => {
    const s = new Set<number>()
    for (const n of arps) if (n.t > x - 0.5 && n.t <= x + TOL) s.add(pc(n.m))
    for (const list of cg) {
      let g: Group | undefined
      for (const h of list) if (h.t <= x + TOL) g = h
      if (g && (g.end > x - TOL || x - g.t <= 1)) g.pcs.forEach((p) => s.add(p))
    }
    return s.size ? s : undefined
  }
  const known = cg.length > 0 || !!bars
  const chordAt = (x: number): Set<number> | undefined => {
    const a = fromArg(x)
    return a ? new Set(a) : fromParts(x)
  }
  // chord changes: where the sounding set changes by 2+ pitch classes (earliest of changes < 1 beat apart)
  const changes: number[] = []
  if (cg.length) {
    let prev: Set<number> | undefined
    for (const g of ref) {
      const t = g.t, s = g.pcs
      if (prev) {
        const diff = [...s].filter((p) => !prev!.has(p)).length + [...prev].filter((p) => !s.has(p)).length
        if (diff >= 2 && !(changes.length && t - changes[changes.length - 1] < BEAT - TOL)) changes.push(t)
      }
      prev = s
    }
  } else if (bars) {
    let prev = ''
    for (let x = 0; x < 4096 && x < 1e4; x += 1 / 8) {
      const a = fromArg(x)!.join()
      if (prev && a !== prev) changes.push(x)
      prev = a
    }
  }
  return { known, chordAt, changes, fromParts: cg.length > 0 }
}

/** A change at c is pushed when it lands up to an 8th before a downbeat or beat 3; returns the nominal time. */
function nominal(c: number): { T: number; pushed: boolean } {
  const next = Math.ceil((c + TOL) * 2) / 2
  const early = next - c
  return early >= TOL && early <= E8 + TOL ? { T: next, pushed: true } : { T: c, pushed: false }
}

// ------------------------------------------------------------------ checks

const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)} %` : '-')
const fr = (x: number) => x - Math.floor(x + 1e-9)
const nearGrid = (x: number, step: number) => Math.abs(x / step - Math.round(x / step)) * step <= TOL
const isStrong = (x: number) => nearGrid(x, 0.5)

function phrasesOf(lead: Note[]): Note[][] {
  const out: Note[][] = []
  for (const n of lead) {
    const cur = out[out.length - 1]
    const last = cur?.[cur.length - 1]
    if (!last || n.t - (last.t + last.d) >= BEAT - TOL) out.push([n])
    else cur.push(n)
  }
  return out
}
/** long phrases (over 4 bars without a breath) are cut into 2-bar pieces at bar lines */
function chopPhrases(ph: Note[][]): Note[][] {
  return ph.flatMap((p) => {
    if (p[p.length - 1].t - p[0].t <= 4) return [p]
    const m = new Map<number, Note[]>()
    for (const n of p) {
      const k = Math.floor((n.t - Math.floor(p[0].t)) / 2)
      m.set(k, [...(m.get(k) ?? []), n])
    }
    return [...m.values()]
  })
}
const q16 = (x: number) => Math.round(x * 16)
const barFp = (notes: Note[], b: number) =>
  notes.filter((n) => n.t >= b - TOL && n.t < b + 1 - TOL).map((n) => `${q16(n.t - b)}:${Math.round(n.m)}:${n.s}:${q16(n.d)}`).join(' ')

/** A seat read as its plan is written (`name*3`, `~`, `a+b`, a `|` every eight bars; a phrase that comes round again is
 *  counted), the most bars one holder keeps it, and the members no bar has. Bars before the seat is first held, and
 *  after the phrase it is last held in, are left out. */
function readSeat(seat: Seat): { plan: string; longest: number; unheard: string[] } {
  const unheard = seat.members.map((m) => m.name).filter((n) => !seat.bars.some((who) => who.includes(n)))
  const first = seat.bars.findIndex((who) => who.length)
  if (first < 0) return { plan: 'nobody plays it', longest: 0, unheard }
  // to the end of the phrase the seat is last held in, so a phrase that closes on nobody is read as written
  const last = seat.bars.findLastIndex((who) => who.length)
  const bars = seat.bars.slice(first, first + Math.ceil((last + 1 - first) / 8) * 8).map((who) => who.join('+') || '~')
  let longest = 0
  for (let k = 0, run = 0; k < bars.length; k++) {
    run = bars[k] !== '~' && bars[k] === bars[k - 1] ? run + 1 : bars[k] === '~' ? 0 : 1
    longest = Math.max(longest, run)
  }
  const phrases: { text: string; times: number }[] = []
  for (let k = 0; k < bars.length; k += 8) {
    const runs: { who: string; n: number }[] = []
    for (const who of bars.slice(k, k + 8)) {
      const at = runs[runs.length - 1]
      if (at?.who === who) at.n++
      else runs.push({ who, n: 1 })
    }
    const text = runs.map((r) => (r.n > 1 ? `${r.who}*${r.n}` : r.who)).join(' ')
    const at = phrases[phrases.length - 1]
    if (at?.text === text) at.times++
    else phrases.push({ text, times: 1 })
  }
  const from = first > 0 ? `from bar ${first + 1}: ` : ''
  return { plan: from + phrases.map((p) => (p.times > 1 ? `(${p.text}) x${p.times}` : p.text)).join(' | '), longest, unheard }
}

export interface NotesOptions {
  /** a role for a part, by its label (the script's --parts): `{ pluck: 'lead', pad: 'ignore' }` */
  overrides?: Record<string, PartRole>
  /** the chords, one bar each, when no part plays them (the script's --chords): `"Am F C G"`, two in a bar as `"Am,F"` */
  chords?: string
  /** 'groove' or 'ambient': which targets apply. Default: read from the piece's first three lines */
  style?: string
}

/**
 * Check the notes of a piece over its first `seconds`. `file` only names the piece in the report.
 * This runs `code`.
 */
export function checkNotes(file: string, code: string, seconds: number, opts: NotesOptions = {}): NotesReport {
  const parts = partsOf(code, seconds)
  const cps = parts[0]?.cps ?? 0.5
  const nBars = Math.ceil(seconds * cps - 0.02)
  const style = opts.style ?? (/ambient|cinematic|orchestral|underscore/i.test(code.split('\n').slice(0, 3).join(' ')) ? 'ambient' : 'groove')
  const seats = parts[0]?.seats ?? []
  const layout = parts[0]?.layout
  const els = buildElements(parts, opts.overrides ?? {})
  const byRole = (r: PartRole) => els.filter((e) => e.role === r)
  const bass = byRole('bass')[0]
  const leadEl = byRole('lead')[0]
  const lead = leadEl ? groups(leadEl.notes).map((g) => g[g.length - 1]) : []
  const H = harmony(els, opts.chords)
  const rows: NotesRow[] = []
  const row = (item: string, measured: string, target: string, source: string, ok: boolean | undefined) =>
    rows.push({ item, measured, target, source, result: ok === undefined ? 'n/a' : ok ? 'PASS' : 'FAIL' })
  const na = (item: string, why: string, target: string, source: string) => row(item, why, target, source, undefined)

  // ---- melody (lead)
  const rawPh = phrasesOf(lead)
  const ph = chopPhrases(rawPh)
  if (!lead.length) {
    for (const it of ['hook variation', 'phrase starts', 'breaths', 'climax placement', 'step/leap balance', 'leaps and gap-fill', 'lead range', 'duration variety', 'phrase ends long', 'lead bars repeated', 'chord tones on beats 1 and 3 (lead)'])
      na(it, 'no lead found (use --parts lead=<label>)', '', 'melody')
  } else {
    // hook statements: phrases sharing their first 3 notes (pitch and rhythm)
    const head = (p: Note[]) => p.slice(0, 3).map((n) => `${Math.round(n.m)}@${q16(n.t - p[0].t)}`).join(' ')
    const whole = (p: Note[]) => p.map((n) => `${Math.round(n.m)}@${q16(n.t - p[0].t)}:${q16(n.d)}`).join(' ')
    const seen = new Map<string, string[]>()
    let repeats = 0, varied = 0
    for (const p of ph.filter((p) => p.length >= 4)) {
      const h = head(p), prev = seen.get(h)
      if (prev) {
        repeats++
        if (!prev.includes(whole(p))) varied++
        prev.push(whole(p))
      } else seen.set(h, [whole(p)])
    }
    if (repeats) row('hook variation', `${repeats} restatements (same first 3 notes), ${varied} with a changed ending`, '>= 1 in 2 restatements varied', 'melody A2, genres (b)', varied / repeats >= 0.5)
    else na('hook variation', `no phrase restates another's first 3 notes (${ph.length} phrases)`, '>= 1 in 2 restatements varied', 'melody A2')
    const offStart = ph.filter((p) => !nearGrid(p[0].t, 1)).length
    const barsActive = [...new Set(lead.map((n) => Math.floor(n.t + TOL)))]
    const barsOn1 = barsActive.filter((b) => lead.some((n) => Math.abs(n.t - b) <= TOL)).length
    row('phrase starts', `${offStart}/${ph.length} phrases start off beat 1; bars with a note on beat 1: ${barsOn1}/${barsActive.length}`, '>= 25 % of phrases off beat 1 (pickup or late start)', 'melody B4, D3', offStart / ph.length >= 0.25)
    const longest = Math.max(...rawPh.map((p) => p[p.length - 1].t + p[p.length - 1].d - p[0].t))
    row('breaths', `longest stretch without a 1-beat rest: ${longest.toFixed(1)} bars`, '<= 4 bars', 'melody (b) Phrase', longest <= 4 + TOL)
    // climax per 8-bar window from the lead's first bar
    const first = Math.floor(lead[0].t + TOL), endL = lead[lead.length - 1].t + lead[lead.length - 1].d
    const wins: string[] = []
    let winOk = 0
    for (let w = first; w < endL - 1; w += 8) {
      const ns = lead.filter((n) => n.t >= w - TOL && n.t < w + 8 - TOL)
      if (ns.length < 4 || Math.min(w + 8, endL) - w < 4) continue
      const hi = Math.max(...ns.map((n) => Math.round(n.m)))
      const peaks = ns.filter((n, i) => Math.round(n.m) === hi && !(i > 0 && Math.round(ns[i - 1].m) === hi))
      const span = Math.min(w + 8, endL) - w
      const pos = (peaks[0].t - w) / span
      const ok = peaks.length === 1 && pos >= 0.55 && pos <= 0.8
      if (ok) winOk++
      wins.push(`bars ${w + 1}-${w + Math.round(span)}: top ${peaks.length}x, at ${Math.round(pos * 100)} %${isStrong(peaks[0].t) ? ' (beat 1/3)' : ''}`)
    }
    row('climax placement', wins.join('; ') || 'lead too short', 'top note once per 8 bars, at 55-80 %, on beat 1 or 3', 'melody C1', wins.length ? winOk / wins.length >= 0.5 : undefined)
    const ivs = ph.flatMap((p) => p.slice(1).map((n, i) => Math.round(n.m) - Math.round(p[i].m)))
    const moves = ivs.filter((x) => x !== 0)
    const steps = moves.filter((x) => Math.abs(x) <= 2).length
    row('step/leap balance', `steps ${pct(steps, moves.length)} of ${moves.length} moves; repeated notes ${pct(ivs.length - moves.length, ivs.length)}`, '60-80 % steps (hooks and plucks exempt)', 'melody C2', moves.length ? steps / moves.length >= 0.6 && steps / moves.length <= 0.8 : undefined)
    let leaps = 0, filled = 0, octaves = 0
    for (const p of ph) {
      for (let i = 1; i < p.length; i++) {
        const x = Math.round(p[i].m) - Math.round(p[i - 1].m)
        if (Math.abs(x) < 7) continue
        if (Math.abs(x) === 12) { octaves++; continue }
        leaps++
        const nx = p[i + 1] ? Math.round(p[i + 1].m) - Math.round(p[i].m) : undefined
        if (nx === undefined || (Math.sign(nx) === -Math.sign(x) && Math.abs(nx) <= 2)) filled++
      }
    }
    const largest = Math.max(0, ...ivs.map(Math.abs))
    row('leaps and gap-fill', `leaps >= 5th: ${leaps} (${filled} followed by a step back or a phrase end); octave jumps ${octaves}; largest move ${largest}`, 'every leap of a 5th+ filled by a step back; no move > 12', 'melody C2', (leaps === 0 || filled / leaps >= 0.75) && largest <= 12)
    const lo = Math.min(...lead.map((n) => Math.round(n.m))), hi = Math.max(...lead.map((n) => Math.round(n.m)))
    const phr = ph.filter((p) => p.length >= 3).map((p) => Math.max(...p.map((n) => Math.round(n.m))) - Math.min(...p.map((n) => Math.round(n.m))))
    row('lead range', `whole part ${hi - lo} st; phrases ${Math.min(...phr)}-${Math.max(...phr)} st`, 'part 12-19, phrases 5-12', 'melody C4', hi - lo >= 12 && hi - lo <= 19)
    const dwin: number[] = []
    for (let w = first; w < endL - 1; w += 4) {
      const ns = lead.filter((n) => n.t >= w - TOL && n.t < w + 4 - TOL)
      if (ns.length >= 3) dwin.push(new Set(ns.map((n) => Math.max(1, Math.round(n.d * 32)))).size)
    }
    row('duration variety', `distinct note lengths per 4 bars: ${dwin.join(', ')}`, '>= 3 in every 4 bars', 'melody D1', dwin.length ? dwin.every((x) => x >= 3) : undefined)
    const ends = rawPh.filter((p) => p.length >= 3)
    const longEnd = ends.filter((p) => { const ds = p.map((n) => n.d).sort((a, b) => b - a); return p[p.length - 1].d >= ds[Math.min(1, ds.length - 1)] - 1e-6 }).length
    row('phrase ends long', `${longEnd}/${ends.length} phrases end on one of their 2 longest notes`, '>= 75 %', 'melody D1', ends.length ? longEnd / ends.length >= 0.75 : undefined)
    const same = barsActive.filter((b) => b > 0 && barFp(lead, b) !== '' && barFp(lead, b) === barFp(lead, b - 1)).length
    row('lead bars repeated', `${same} bars identical to the bar before`, '0', 'melody (b) Motif', same === 0)
    if (!H.known) na('chord tones on beats 1 and 3 (lead)', 'no chord part found; pass --chords', '>= 75 %', 'melody E1')
    else {
      let n = 0, ct = 0, unres = 0
      for (const [i, x] of lead.entries()) {
        const at = isStrong(x.t) ? Math.round(x.t * 2) / 2 : nominal(x.t).pushed && x.t + x.d > nominal(x.t).T ? nominal(x.t).T : undefined
        if (at === undefined) continue
        const s = H.chordAt(at + TOL / 2)
        if (bass) { const b = noteAt(bass.notes, at); if (b) s?.add(pc(b.m)) }
        if (!s) continue
        n++
        if (s.has(pc(x.m))) ct++
        else if (!lead.slice(i + 1, i + 3).some((y) => Math.abs(Math.round(y.m) - Math.round(x.m)) <= 2 && Math.round(y.m) !== Math.round(x.m))) unres++
      }
      row('chord tones on beats 1 and 3 (lead)', `${ct}/${n} (${pct(ct, n)}); unresolved non-chord tones ${unres}`, '>= 75 %, non-chord tones resolve by step', 'melody E1', n ? ct / n >= 0.75 && unres === 0 : undefined)
    }
  }

  // ---- chord parts: voice leading
  for (const el of byRole('chords')) {
    const gs = chordGroups(el)
    let ch = 0, sameCount = 0, moveSum = 0, moveN = 0, maxLeap = 0, topOk = 0, ctN = 0, ctHeld = 0
    for (let i = 1; i < gs.length; i++) {
      const a = gs[i - 1], b = gs[i]
      if ([...b.pcs].every((p) => a.pcs.has(p)) && [...a.pcs].every((p) => b.pcs.has(p))) continue
      ch++
      const A = a.pitches, B = b.pitches
      if (A.length === B.length) sameCount++
      const moves = A.length === B.length ? B.map((m, k) => Math.abs(m - A[k])) : B.map((m) => Math.min(...A.map((x) => Math.abs(x - m))))
      const upper = moves.slice(B.length >= 3 ? 1 : 0)
      moveSum += upper.reduce((s, x) => s + x, 0)
      moveN += upper.length
      maxLeap = Math.max(maxLeap, ...upper)
      if (Math.abs(B[B.length - 1] - A[A.length - 1]) <= 2) topOk++
      const common = [...b.pcs].filter((p) => a.pcs.has(p))
      if (common.length) { ctN++; if (common.every((p) => A.some((x) => B.includes(x) && pc(x) === p))) ctHeld++ }
    }
    const mean = moveN ? moveSum / moveN : 0
    row(`voice leading: ${el.label}`, ch ? `${ch} changes; same voice count ${pct(sameCount, ch)}; upper voices move ${mean.toFixed(1)} st avg, max ${maxLeap}; top voice step/hold ${pct(topOk, ch)}; common tones held ${pct(ctHeld, ctN)}` : 'no chord changes', 'avg <= 2 st, max <= 9, top step/hold >= 75 %, common tones held >= 75 %', 'harmony D1, (b) Voicing; parts (b)', ch ? mean <= 2 && maxLeap <= 9 && topOk / ch >= 0.75 && (ctN === 0 || ctHeld / ctN >= 0.75) : undefined)
  }
  if (!byRole('chords').length) na('voice leading', 'no chord part found', '', 'harmony D1')

  // ---- bass against lead: parallels and contrary motion on beats 1 and 3
  if (bass && lead.length) {
    let par = 0, pairs = 0, contra = 0
    let prev: [number, number] | undefined
    for (let x = 0; x < nBars; x += 0.5) {
      const b = noteAt(bass.notes, x), l = noteAt(lead, x)
      if (!b || !l) { prev = undefined; continue }
      const cur: [number, number] = [Math.round(b.m), Math.round(l.m)]
      if (prev) {
        const db = cur[0] - prev[0], dl = cur[1] - prev[1]
        if (db || dl) {
          pairs++
          if (Math.sign(db) !== Math.sign(dl)) contra++
          const iv0 = ((prev[1] - prev[0]) % 12 + 12) % 12, iv1 = ((cur[1] - cur[0]) % 12 + 12) % 12
          if (db && dl && Math.sign(db) === Math.sign(dl) && iv0 === iv1 && (iv1 === 0 || iv1 === 7)) par++
        }
      }
      prev = cur
    }
    row('parallel 5ths/8ves bass-lead', `${par} on consecutive strong beats (${pairs} moves compared)`, '0', 'parts (b) Lines; harmony D3', par === 0)
    row('contrary/oblique motion bass-lead', `${pct(contra, pairs)} of ${pairs} moves`, '>= 33 %', 'parts B2, genres (b) Bass', pairs ? contra / pairs >= 1 / 3 : undefined)
  } else na('parallel 5ths/8ves bass-lead', `no ${bass ? 'lead' : 'bass'} part`, '0', 'parts (b)')

  // ---- chord changes: pushed, and how the bass gets there
  const ch = H.changes.filter((c) => c < nBars - TOL)
  const pushTarget = style === 'ambient' ? [0, 0.2] : [0.25, 0.6]
  if (!H.fromParts || !ch.length) na('pushed changes', H.fromParts ? 'no chord changes' : 'needs a chord part (changes from --chords are on the grid)', `${pushTarget[0] * 100}-${pushTarget[1] * 100} %`, 'harmony B2, genres 0.2')
  else {
    const pushed = ch.filter((c) => nominal(c).pushed).length
    row('pushed changes', `${pushed}/${ch.length} (${pct(pushed, ch.length)}) chord changes arrive an 8th or 16th early`, `${pushTarget[0] * 100}-${pushTarget[1] * 100} % (${style})`, 'harmony B2, genres 0.2 / (b)', pushed / ch.length >= pushTarget[0] - 1e-9 && pushed / ch.length <= pushTarget[1] + 1e-9)
  }
  if (!bass || !ch.length) na('bass approach/anticipation', !bass ? 'no bass part' : 'no chord changes', '>= 30 % of changes', 'parts A2, A3')
  else {
    const kinds: string[] = []
    for (const c of ch) {
      const { T } = nominal(c)
      // the arrival note: the first bass note around the change that fits the new chord (else the first on or after it)
      const next = H.chordAt(T + TOL / 2)
      const near = bass.notes.filter((n) => n.t >= T - E8 - TOL && n.t <= T + E8)
      // prefer the note on the change; an early one counts when it is held over the change
      const arr = near.find((n) => n.t >= T - TOL / 2 && fitsChord(next, pc(n.m))) ??
        near.find((n) => n.t < T - TOL / 2 && n.t + n.d >= T - TOL && fitsChord(next, pc(n.m))) ?? near.find((n) => n.t >= T - TOL / 2)
      if (!arr) { kinds.push('-'); continue }
      const before = [...bass.notes].reverse().find((n) => n.t < arr.t - TOL / 2)
      const k: string[] = []
      if (arr.t < T - TOL / 2) k.push('anticipated')
      if (before && arr.t - before.t <= BEAT + TOL) {
        const d = Math.abs(Math.round(arr.m) - Math.round(before.m))
        if (d === 1) k.push('chromatic')
        else if (d === 2) k.push('diatonic')
        else if (d === 5 || d === 7) k.push('5th')
      }
      kinds.push(k.join('+') || '-')
    }
    const hit = kinds.filter((k) => k !== '-').length
    let run = 0, maxRun = 0
    kinds.forEach((k, i) => { run = k !== '-' && k === kinds[i - 1] ? run + 1 : 1; if (k !== '-') maxRun = Math.max(maxRun, run) })
    const counts = Object.entries(kinds.reduce((m: Record<string, number>, k) => ((m[k] = (m[k] ?? 0) + 1), m), {})).map(([k, v]) => `${k} ${v}`).join(', ')
    const off = bass.notes.filter((n) => !nearGrid(n.t, BEAT)).length
    row('bass approach/anticipation', `${hit}/${ch.length} (${pct(hit, ch.length)}) changes [${counts}]; same kind max ${maxRun} in a row; off-beat bass onsets ${pct(off, bass.notes.length)}`, `>= 30 %, <= 2 of a kind in a row${style === 'groove' ? ', >= 25 % off-beat' : ''}`, 'parts A2, A3, (b) Bass; genres (b)', hit / ch.length >= 0.3 && maxRun <= 2 && (style !== 'groove' || off / bass.notes.length >= 0.25))
  }
  if (bass && H.known) {
    const strong = bass.notes.filter((n) => isStrong(n.t))
    const ok = strong.filter((n) => fitsChord(H.chordAt(n.t + TOL / 2), pc(n.m))).length
    row('bass chord tones on beats 1 and 3', `${ok}/${strong.length} (${pct(ok, strong.length)})`, '>= 90 %', 'parts A1', strong.length ? ok / strong.length >= 0.9 : undefined)
  }

  // ---- interplay
  const counters = byRole('counter')
  if (!counters.length || !lead.length) na('counter-line complementarity', !lead.length ? 'no lead' : 'no counter-line', '>= 50 % of onsets while the lead holds or rests', 'parts B1, F3')
  else for (const c of counters) {
    const on = groups(c.notes).map((g) => g[0].t)
    const free = on.filter((t) => !lead.some((n) => Math.abs(n.t - t) <= TOL)).length
    row(`counter-line complementarity: ${c.label}`, `${free}/${on.length} (${pct(free, on.length)}) onsets while the lead holds or rests`, '>= 50 %', 'parts B1, F3', free / on.length >= 0.5)
  }
  const pitchedEls = els.filter((e) => e.role !== 'drums' && e.notes.length)
  const clashes: string[] = []
  for (let i = 0; i < pitchedEls.length; i++) for (let j = i + 1; j < pitchedEls.length; j++) {
    const a = pitchedEls[i], b = pitchedEls[j]
    if (Math.abs(median(a.notes.map((n) => n.m)) - median(b.notes.map((n) => n.m))) > 12) continue
    const ka = new Set(onsetKey(a.notes)), kb = onsetKey(b.notes)
    const ks = ka.size <= kb.length ? [...ka] : kb, other = ka.size <= kb.length ? new Set(kb) : ka
    if (ks.length >= 8 && ks.filter((k) => other.has(k)).length / ks.length >= 0.7) clashes.push(`${a.label}/${b.label}`)
  }
  row('register + rhythm overlap', clashes.length ? clashes.join(', ') : 'none', 'no two pitched parts within an octave sharing >= 70 % of onsets', 'parts (b) Lines', clashes.length === 0)
  const activeIn = (e: Element, b: number) => [...e.notes, ...e.hits].some((n) => n.t < b + 1 - TOL && n.t + Math.max(n.d, 1 / 16) > b + TOL)
  const perBar = Array.from({ length: nBars }, (_, b) => els.filter((e) => activeIn(e, b)).length)
  const over = perBar.filter((x) => x > 5).length
  row('simultaneous elements', `max ${Math.max(...perBar)} per bar (drums = 1); bars over 5: ${over}/${nBars}; per bar: ${perBar.join(' ')}`, '<= 5', 'parts F1', over === 0)
  const blockWins: string[] = []
  for (let w = 0; w < nBars; w += 16) {
    const end = Math.min(nBars, w + 16)
    const restsIn = (active: (b: number) => boolean) => { let r = 0, best = 0; for (let b = w; b < end; b++) { r = active(b) ? 0 : r + 1; best = Math.max(best, r) } return best >= 2 && best < end - w }
    // the members of a seat are one line here, and each of them is a part that rests while another plays
    const rests = els.some((e) => restsIn((b) => activeIn(e, b))) || seats.some((s) => s.members.some((m) => restsIn((b) => !!s.bars[b]?.includes(m.name))))
    blockWins.push(rests ? 'yes' : 'no')
  }
  row('parts in blocks', `16-bar windows where some part rests 2+ bars: ${blockWins.join(', ')}`, 'every window', 'parts F6', blockWins.every((x) => x === 'yes'))

  // ---- seats: who holds each, bar by bar, as the piece casts it
  for (const seat of seats) {
    const { plan, longest: held, unheard } = readSeat(seat)
    const says = [plan, `the same holder for ${held} bar${held === 1 ? '' : 's'} at most`]
    if (unheard.length) says.push(`never heard: ${unheard.join(', ')}`)
    row(`who plays: ${seat.name}`, says.join('; '), 'every member heard, and who plays changes within 8 bars', 'parts F6, G1', unheard.length === 0 && held <= 8)
  }

  // ---- repeats
  const fpOf = (e: Element) => Array.from({ length: nBars }, (_, b) => barFp(e.role === 'drums' ? e.hits : e.notes, b))
  const longest: string[] = []
  let worst = 0
  for (const e of els) {
    // a cast line is asked who plays it, above: its members come round by design
    if (e.seat && e.role !== 'drums') continue
    const fp = fpOf(e)
    let best = 0
    for (const p of [1, 2, 4, 8]) {
      let r = 0
      for (let k = p; k < nBars; k++) { r = fp[k] !== '' && fp[k] === fp[k - p] ? r + 1 : 0; if (r) best = Math.max(best, r + p) }
    }
    worst = Math.max(worst, best)
    if (best > 8) longest.push(`${e.label} ${best}`)
  }
  row('unchanged repeats', longest.length ? `parts repeating unchanged > 8 bars: ${longest.join(', ')}` : `longest unchanged run ${worst} bars`, 'no part > 8 bars without a change', 'parts G1, (b) Repeats', longest.length === 0)
  const all = Array.from({ length: nBars }, (_, b) => els.map((e) => fpOf(e)[b]).join('|'))

  // ---- sections, where the piece names them with sections(): what it names, and whether each block turns and closes
  if (layout) {
    const fps = els.map(fpOf)
    // whole bars only: a reading that ends a moment into a bar has not read that bar
    const whole = Math.min(nBars, Math.floor(seconds * cps + 0.02))
    const outside = all.map((x, b) => (b < whole && x.replace(/\|/g, '') && !placeOf(layout, b + 1) ? b : -1)).filter((b) => b >= 0)
    const read = layout.bars > whole ? `; ${whole} of them read` : ''
    const beyond = outside.length === 1 ? `; bar ${outside[0] + 1} sounds and has no section` : outside.length ? `; ${outside.length} bars that sound have no section, from bar ${outside[0] + 1}` : ''
    row('sections', `${layoutWords(layout)}; ${layout.bars} bars named${read}${beyond}`, 'every bar that sounds is in a section', 'genres (b) Form', outside.length === 0)
    // a block's edge (its last half phrase, or its first half's) differs when its bars are not the bars a phrase before
    type Edge = { section: string; block: number; marked: boolean; by: string[] }
    const turns: Edge[] = [], closes: Edge[] = []
    for (const s of layout.sections) {
      for (let at = 0, k = 1; at < s.bars; at += layout.block, k++) {
        const first = s.bar - 1 + at
        const size = Math.min(layout.block, s.bars - at)
        if (first + size > whole) continue
        const edge = (which: 'turn' | 'close'): Edge | undefined => {
          const bars = Array.from({ length: size }, (_, i) => first + i).filter((b) => placeOf(layout, b + 1)?.[which])
          if (!bars.length || bars[0] - layout.phrase < first) return undefined
          const by = els.filter((_, e) => bars.some((b) => fps[e][b] !== fps[e][b - layout.phrase])).map((e) => e.label)
          return { section: sectionName(s), block: k, marked: by.length > 0, by }
        }
        const t = edge('turn'), c = edge('close')
        if (t) turns.push(t)
        if (c) closes.push(c)
      }
    }
    const say = (edges: Edge[]) => {
      const flat = edges.filter((e) => !e.marked).map((e) => `${e.section} block ${e.block}`)
      const by = [...new Set(edges.flatMap((e) => e.by))]
      return `${edges.length - flat.length} of ${edges.length} blocks${flat.length ? `; the same as the phrase before in ${flat.join(', ')}` : ''}${by.length ? `; changed by ${by.slice(0, 6).join(', ')}${by.length > 6 ? ` and ${by.length - 6} more` : ''}` : ''}`
    }
    const half = Math.max(1, Math.floor(layout.phrase / 2))
    const reads = `the last ${half} bar${half === 1 ? '' : 's'}`
    if (closes.length) row('blocks that close', say(closes), `${reads} of every ${layout.block}-bar block differ in their notes from the phrase before (a change of level or filter alone is not read)`, 'parts F6, G1', closes.every((e) => e.marked))
    else na('blocks that close', `no block of two ${layout.phrase}-bar phrases was read`, `${reads} of every block differ from the phrase before`, 'parts F6, G1')
    if (turns.length) row('blocks that turn', say(turns), `${reads} of each block's first half differ in their notes from the phrase before`, 'parts F6, G1', turns.every((e) => e.marked))

    // the way into each block: what is heard only before its line, on its downbeat alone, or rests before it.
    // A seat is one voice here: its members taking turns is the close, asked above.
    type Voice = { label: string; on: number[] }
    const voices: Voice[] = []
    const seated = new Map<string, Voice>()
    for (const [i, p] of parts.entries()) {
      const on = p.events.filter((e) => e.value?.gain !== 0 && e.value?.velocity !== 0).map((e) => e.t * p.cps)
      if (!on.length) continue
      const seat = p.seat?.name
      if (seat === undefined) voices.push({ label: p.label ?? p.ident ?? `part ${i + 1}`, on })
      else if (seated.has(seat)) seated.get(seat)!.on.push(...on)
      else { const v = { label: seat, on }; seated.set(seat, v); voices.push(v) }
    }
    const count = (v: Voice, from: number, to: number) => v.on.filter((t) => t >= from - TOL && t < to - TOL).length
    type Way = { into: string; by: string[] }
    const ways: Way[] = []
    for (const s of layout.sections) {
      const blocks = Math.ceil(s.bars / layout.block)
      for (let at = 0, k = 1; at < s.bars; at += layout.block, k++) {
        const line = s.bar - 1 + at
        // the first bar of the piece is led into by nothing, and a line past what was read is not asked; nor is
        // a section shorter than a phrase (a last hit, a button, a tag), which is an ending and not a block
        if (line === 0 || line >= whole || s.bars < layout.phrase) continue
        const before = placeOf(layout, line)
        const first = before ? before.blockBar - 1 : Math.max(0, line - layout.block)
        const by: string[] = []
        for (const v of voices) {
          const lead = count(v, line - half, line), down = count(v, line, line + 2 * TOL)
          const earlier = line - half > first ? count(v, first, line - half) : -1
          const after = count(v, line + 2 * TOL, line + 1)
          // heard in the block only in its last bars (a pickup, when it then plays on); or on the line alone,
          // and not as a part that comes in there and plays on
          if (earlier === 0 && lead > 0) by.push(`${v.label} (${after > 0 ? 'a pickup' : 'only there'})`)
          else if (earlier === 0 && down > 0 && after === 0) by.push(`${v.label} (on the line alone)`)
          else if (line - layout.phrase - 0.5 >= first && [0.5, 0.25].some((g) => count(v, line - g, line) === 0 && count(v, line - layout.phrase - g, line - layout.phrase) > 0)) by.push(`${v.label} (rests)`)
          else if (line - layout.phrase - 1 >= first && count(v, line - 1, line) >= count(v, line - layout.phrase - 1, line - layout.phrase) + 2) by.push(`${v.label} (a fill)`)
        }
        ways.push({ into: blocks > 1 ? `${sectionName(s)} block ${k}` : sectionName(s), by })
      }
    }
    const wayTarget = `something marks the way into every block: a part heard only in the last ${half} bar${half === 1 ? '' : 's'} before it or on its line alone, a part that rests before it, or a fill (a sweep of level or filter alone is not read, and a section shorter than a phrase is not asked)`
    if (ways.length) {
      const bare = ways.filter((w) => !w.by.length).map((w) => w.into)
      const by = [...new Set(ways.flatMap((w) => w.by))]
      row('ways into a block', `${ways.length - bare.length} of ${ways.length} marked${bare.length ? `; nothing marks the way into ${bare.join(', ')}` : ''}${by.length ? `; by ${by.slice(0, 6).join(', ')}${by.length > 6 ? ` and ${by.length - 6} more` : ''}` : ''}`, wayTarget, 'parts F6, G1', bare.length === 0)
    } else na('ways into a block', 'no second block was read', wayTarget, 'parts F6, G1')
  }
  let texRep = 0
  for (let k = 0; k + 8 <= nBars; k++) if (all.slice(k, k + 4).join('#') === all.slice(k + 4, k + 8).join('#') && all.slice(k, k + 4).some((x) => x.replace(/\|/g, ''))) texRep++
  row('4 bars repeated in all parts', `${texRep} places`, '0', 'genres (b) Motif', texRep === 0)

  // ---- held back for the end
  const firstBar = (e: Element) => Math.floor(Math.min(...[...e.notes, ...e.hits].map((n) => n.t)) + TOL)
  const lastBar = (e: Element) => Math.floor(Math.max(...[...e.notes, ...e.hits].map((n) => n.t)) + TOL)
  const late = els.filter((e) => firstBar(e) >= Math.floor(nBars / 2) && lastBar(e) > firstBar(e) && firstBar(e) < nBars - 1)
  let lift = ''
  if (lead.length) {
    const cut = lead[0].t + (lead[lead.length - 1].t - lead[0].t) * 0.6
    const before = lead.filter((n) => n.t < cut), after = lead.filter((n) => n.t >= cut)
    if (before.length && after.length && Math.max(...after.map((n) => n.m)) > Math.max(...before.map((n) => n.m)) + 0.5) lift = 'lead top note rises in its last 40 %'
  }
  row('something held back for the end', [late.length ? `enter in the 2nd half: ${late.map((e) => `${e.label} (bar ${firstBar(e) + 1})`).join(', ')}` : 'no part enters in the 2nd half', lift].filter(Boolean).join('; '), 'a part (counter-line, doubling, high string) or a higher ceiling saved for the last section', 'parts G3, genres (a) 7', late.length > 0 || !!lift)

  // ---- ending
  const allN = els.flatMap((e) => [...e.notes, ...e.hits])
  const lastB = Math.floor(Math.max(...allN.map((n) => n.t)) + TOL)
  const hit = allN.filter((n) => Math.abs(n.t - lastB) <= TOL)
  if (!hit.length) na('ending / button', `no downbeat hit in the last bar (${lastB + 1})`, 'downbeat hit, ring 1-4 s', 'genres 9.3, (b) Form')
  else {
    const t0 = lastB / cps
    // a rolled or strummed final chord (onsets within a beat) still counts as the hit
    const after = allN.filter((n) => n.t > lastB + BEAT)
    const pitchedAfter = els.filter((e) => e.role !== 'drums').flatMap((e) => e.notes).filter((n) => n.t > lastB + BEAT).length
    const ring = Math.max(...hit.map((n) => n.t + n.d)) / cps - t0
    row('ending / button', `final hit at ${t0.toFixed(1)} s (bar ${lastB + 1}), written length ${ring.toFixed(1)} s (+ release); ${after.length} onsets more than a beat after it (${pitchedAfter} pitched)`, 'downbeat hit, 1-4 s ring, no pitched onsets after', 'genres 9.3, (b) Form', ring >= 1 - 0.05 && ring <= 4.5 && pitchedAfter === 0)
  }

  // the voicing() trap: chord symbols it does not know (maj7, sus4, dim, ...) are silently dropped
  row('chord symbols voicing() dropped', unknownChords.size ? [...unknownChords].join(' ') + ' (silent; use ^7, sus, o, or .lead())' : 'none', 'none', 'harmony (b) Progression', unknownChords.size === 0)

  const elements = els.map((e) => ({ label: e.label, role: e.role, notes: e.notes.length + e.hits.length, median: e.notes.length ? Math.round(median(e.notes.map((n) => n.m))) : NaN, poly: Math.round(poly(e.notes) * 100) / 100, firstBar: firstBar(e) + 1, doubles: e.doubles }))
  return { file, seconds, bars: nBars, cps, style, elements, rows }
}

// ------------------------------------------------------------------ report

/** A report as text: the parts and their roles, then one line (or one table row, with `md`) for each check. */
export function formatNotesReport(r: NotesReport, md = false): string {
  const out: string[] = []
  const pass = r.rows.filter((x) => x.result === 'PASS').length, fail = r.rows.filter((x) => x.result === 'FAIL').length
  out.push(`${r.file}: ${r.bars} bars at ${(r.cps * 240).toFixed(1)} BPM, ${r.seconds} s, style ${r.style}. ${pass} pass, ${fail} fail, ${r.rows.length - pass - fail} n/a`)
  out.push('')
  if (md) {
    out.push('| element | role | events | median | poly | from bar | merged |', '|---|---|---:|---:|---:|---:|---|')
    for (const e of r.elements) out.push(`| ${e.label} | ${e.role} | ${e.notes} | ${Number.isNaN(e.median) ? '' : e.median} | ${e.poly} | ${e.firstBar} | ${e.doubles.join(', ')} |`)
    out.push('', '| check | measured | target | source | result |', '|---|---|---|---|---|')
    for (const x of r.rows) out.push(`| ${x.item} | ${x.measured} | ${x.target} | ${x.source} | ${x.result} |`)
  } else {
    for (const e of r.elements) out.push(`  ${e.role.padEnd(8)} ${e.label.padEnd(24)} ${String(e.notes).padStart(5)} ev  median ${Number.isNaN(e.median) ? '-' : e.median}  poly ${e.poly}  from bar ${e.firstBar}${e.doubles.length ? '  + ' + e.doubles.join(', ') : ''}`)
    out.push('')
    for (const x of r.rows) out.push(`${x.result.padEnd(5)} ${x.item}: ${x.measured}\n      target: ${x.target}  [${x.source}]`)
  }
  return out.join('\n')
}
