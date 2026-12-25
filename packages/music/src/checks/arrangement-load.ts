// A piece's events, one `$:` part at a time, the role of each part, and which parts are one layered
// instrument. This is the ground the arrangement measures stand on (arrangement.ts).
//
// Times are seconds rounded to 5 decimals, the precision the measures were defined at.

import { evaluate, queryEvents, type Layout, type PatternEvent } from '../pattern/index.ts'
import { median, nearest, rint, roundTo, uniqueSorted } from './arrangement-np.ts'

/** the events of one `$:` part; `label` is the text after its `$:` */
export type PartEvents = { k: number; label: string; events: PatternEvent[] }
/** a piece as the measures read it: tempo (cycles a second; one cycle is one bar), length, parts */
export type PieceEvents = { id: string; cps: number; seconds: number; parts: PartEvents[]; code?: string; layout?: Layout }

export type ArrRole = 'kick' | 'snare' | 'hat' | 'perc' | 'drums' | 'bass' | 'chords' | 'pad' | 'arp' | 'lead' | 'fx'

/** One row per sounding event. `pitch` is NaN for an event that names no note. */
export type Row = { k: number; t: number; d: number; pitch: number; s: string; g: number; vel: number }

/**
 * The events of a piece over its first `seconds`, per `$:` part. This RUNS `code`.
 * A part's label is the text after its `$:` (the k-th `$:` line of the source for the k-th part).
 */
export function pieceEvents(code: string, seconds: number, id = 'piece'): PieceEvents {
  const labels: string[] = []
  const re = /^\s*\$:\s*(.*)$/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(code))) labels.push(m[1])
  const piece = evaluate(code)
  const parts = piece.parts.map((p, k) => ({ k, label: labels[k] ?? `part${k}`, events: queryEvents([p], piece.cps, seconds) }))
  return { id, cps: piece.cps, seconds, parts, code, ...(piece.layout && { layout: piece.layout }) }
}

export const r5 = (x: number) => +x.toFixed(5)

const PC: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
/** a note name or number as a MIDI pitch; a name with no octave sits in octave 3 */
export function midi(n: unknown): number {
  if (n === null || n === undefined) return NaN
  if (typeof n === 'number') return n
  if (typeof n === 'boolean') return n ? 1 : 0
  const s = String(n).trim().toLowerCase()
  const m = /^([a-g])([#sbf]*)(-?\d+)?$/.exec(s)
  if (!m) return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/.test(s) ? Number(s) : NaN
  const count = (c: string) => m[2].split(c).length - 1
  const p = PC[m[1]] + count('#') + count('s') - count('b') - count('f')
  const o = m[3] !== undefined ? parseInt(m[3], 10) : 3
  return 12 * (o + 1) + p
}

const DRUM_S: Record<string, ArrRole> = {
  bd: 'kick', kick: 'kick', sd: 'snare', cp: 'snare', rim: 'perc', rs: 'perc', hh: 'hat', oh: 'hat',
  ch: 'hat', lt: 'perc', mt: 'perc', ht: 'perc', cr: 'fx', rd: 'hat', cb: 'perc', sh: 'hat',
  shaker: 'hat', tb: 'perc', perc: 'perc', realclaps: 'snare', amencutup: 'drums', breaks165: 'drums',
  click: 'perc', glitch: 'fx', glitch2: 'fx', noise2: 'fx', conga: 'perc', bongo: 'perc',
  tambourine: 'hat', clap: 'snare', snare: 'snare', hat: 'hat', cowbell: 'perc', clave: 'perc',
  tom: 'perc', crash: 'fx', ride: 'hat', misc: 'perc', fx: 'fx',
}
const NOISE = new Set(['white', 'pink', 'brown', 'crackle'])

/** the drum lane a sound name belongs to, or undefined for a pitched sound */
export function drumClass(s: string | undefined): ArrRole | undefined {
  if (!s) return undefined
  let base = s.split(':')[0].toLowerCase()
  if (base.startsWith('kit_') || base.startsWith('gm_')) base = base.slice(base.indexOf('_') + 1)
  if (base.startsWith('taiko') || base.startsWith('timpani') || base.startsWith('guitar_chuck')) return 'perc'
  if (Object.hasOwn(DRUM_S, base)) return DRUM_S[base]
  const m = /^([a-z]+?)\d*$/.exec(base)
  if (m && Object.hasOwn(DRUM_S, m[1])) return DRUM_S[m[1]]
  for (const k of ['kick', 'snare', 'clap', 'hihat', 'hat', 'crash', 'tom', 'conga', 'shaker'])
    if (base.startsWith(k)) return DRUM_S[k] ?? (k.includes('hat') ? 'hat' : 'perc')
  return undefined
}

/** the sounding events of every part as rows (a key with gain <= 0.001 is a silent trigger and is left out) */
export function partTable(piece: PieceEvents): Row[] {
  const rows: Row[] = []
  for (const p of piece.parts) {
    for (const e of p.events) {
      const v = (e.value ?? {}) as Record<string, any>
      // a gain that is not a plain number is read as 1; one that is a number at or under 0.001 is silence
      const g = typeof v.gain === 'number' && Number.isFinite(v.gain) ? v.gain : 1
      if (g <= 1e-3) continue
      rows.push({ k: p.k, t: r5(e.t), d: r5(e.dur), pitch: midi(v.note ?? v.n), s: typeof v.s === 'string' ? v.s : '', g, vel: typeof v.velocity === 'number' ? v.velocity : 1 })
    }
  }
  return rows
}

// a part's code names its drum: the variable or helper the `$:` line starts with
const DRUM_KW: [ArrRole, RegExp][] = [
  ['kick', /^\s*(E\(|L\(|X\(|dbus\(drum\(D\.)?\s*(kick|kicks|KICK|kickL|kickPat|kpat|s\(kbody|K\b|velocity\(kick|velocity\(K\)|drumBus\(s\(B\(KICK)/],
  ['snare', /^\s*(E\(|L\(|X\(|dbus\(drum\(D\.)?\s*(clap|snare|SN\b|S\b|snarePat|GH\b|G\b|ghost|backbeat|snareRoll|cpat|spat|velocity\(snare|velocity\((SN|GH)\))/],
  ['hat', /^\s*(E\(|L\(|X\(|dbus\(drum\(D\.)?\s*(hats|HH\b|H\b|OH\b|ohat|chat|shaker|ticks|velocity\(hats|velocity\(ohat|velocity\((HH|OH|RD)\))/],
  ['perc', /^\s*(E\(|L\(|X\(|dbus\(drum\(D\.)?\s*(perc|rim|toms|congas|bongo|taiko|timp|sticks|drums\b|velocity\(toms|velocity\(TOM\))/],
]
const KW: [ArrRole, RegExp][] = [
  ['fx', /riser|swell|\brev|revcrash|revstab|crash|impact|boom|whoosh|sweep|downlift|uplift|\bwash\b|breath|\bair\b|noise|vinyl|crackle|\btape\b|hiss|\bfx|sfx|\bhit\b|reverse|ambience|\brain\b/i],
  ['bass', /bass|\bsub\b|\bsub[A-Z(.]|808b|reese/i],
  ['pad', /pad|string|choir|drone|\bbed\b|swellpad|ensemble|strings/i],
  ['arp', /\barp|arpeg|seq\b/i],
  ['chords', /chord|stab|keys|rhodes|\bep\b|wurli|piano|comp\b|comp[A-Z(]|organ|strum|skank|guitar|gtr|harmon/i],
  ['lead', /lead|hook|melod|\bvox|vocal|whistle|sax|flute|horn|brass|bell|glock|pluck|answer|call|counter|motif|tune|line\b|mallet|marimba|kalimba|synthlead/i],
]

const nanMedian = (xs: number[]) => median(xs.filter((x) => !Number.isNaN(x)))
const rowsOf = (rows: Row[], k: number) => rows.filter((r) => r.k === k)
export const partKeys = (rows: Row[]) => uniqueSorted(rows.map((r) => r.k))

/**
 * The role of each `$:` part: drum sounds by their sample name, then the names in the part's code, then
 * its notes (a low single line is a bass, wide long stacks a pad, stacks chords, a fast short line an
 * arpeggio, anything else a lead; a part with one or two onsets inside a bar is an effect).
 * `bar` is the length of a bar in seconds.
 */
export function classify(piece: PieceEvents, rows: Row[], bar: number): Map<number, ArrRole> {
  const roles = new Map<number, ArrRole>()
  for (const k of partKeys(rows)) {
    const g = rowsOf(rows, k)
    const ss = g.map((r) => r.s.split(':')[0].toLowerCase())
    const dc = ss.map((s) => drumClass(s))
    const drumShare = dc.filter((x) => x !== undefined).length / g.length
    const unpitched = g.filter((r) => Number.isNaN(r.pitch)).length / g.length
    const label = (piece.parts[k]?.label ?? '').slice(0, 160).replace(/\/\/.*$/, '')
    let dl: ArrRole | undefined
    for (const [role, rx] of DRUM_KW) if (rx.test(label)) { dl = role; break }
    if (dl === undefined && drumShare > 0.5) {
      // the most common lane; a tie goes to the first name in alphabetical order
      const c = new Map<string, number>()
      for (const x of dc) if (x !== undefined) c.set(x, (c.get(x) ?? 0) + 1)
      dl = [...c.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0] as ArrRole
    }
    if (dl !== undefined && (drumShare > 0 || unpitched > 0.3 || dl === 'kick')) {
      roles.set(k, dl)
      continue
    }
    if (ss.filter((s) => NOISE.has(s)).length / g.length > 0.5 || unpitched > 0.5) {
      roles.set(k, 'fx')
      continue
    }
    let hit: ArrRole | undefined
    for (const [role, rx] of KW) if (rx.test(label)) { hit = role; break }
    const nOn = new Set(g.map((r) => rint(r.t * 1000))).size
    const ts = g.map((r) => r.t)
    const span = Math.max(...ts) - Math.min(...ts) + 1e-9
    if (hit === undefined) {
      const poly = g.length / Math.max(1, nOn)
      const dur = median(g.map((r) => r.d))
      if (nanMedian(g.map((r) => r.pitch)) < 50 && poly < 1.6) hit = 'bass'
      else if (nOn <= 3 && span < 2 * bar) hit = 'fx'
      else if (poly >= 2.5 && dur >= 1.5 * bar) hit = 'pad'
      else if (poly >= 2.0) hit = 'chords'
      else if (dur < bar / 6 && nOn / Math.max(span / bar, 1) > 8) hit = 'arp'
      else hit = 'lead'
    }
    if (hit !== 'fx' && nOn <= 2 && span < bar) hit = 'fx'
    roles.set(k, hit)
  }
  return roles
}

const MEL = new Set<ArrRole>(['chords', 'pad', 'lead', 'arp'])

/**
 * Layered doublings become one musical part: two parts whose onsets coincide within 35 ms (at least
 * 70 % of them, counted against both) and whose roles go together (the same role, or both melodic).
 * Returns, for each part, the part that stands for it (the earliest of its layer).
 */
export function mergeParts(rows: Row[], roles: Map<number, ArrRole>): Map<number, number> {
  const keys = [...roles.keys()].sort((a, b) => a - b)
  const on = new Map(keys.map((k) => [k, uniqueSorted(rowsOf(rows, k).map((r) => roundTo(r.t, 3)))]))
  const match = (A: number[], B: number[]) => {
    if (!A.length || !B.length) return 0
    const hit = A.filter((a) => nearest(B, a) < 0.035).length
    return hit / (A.length + B.length - hit)
  }
  const rep = new Map(keys.map((k) => [k, k]))
  keys.forEach((a, i) => {
    for (const b of keys.slice(0, i)) {
      if (rep.get(b) !== b) continue
      const ra = roles.get(a)!, rb = roles.get(b)!
      if (ra !== rb && !(MEL.has(ra) && MEL.has(rb))) continue
      if (ra === 'fx') continue
      if (match(on.get(a)!, on.get(b)!) >= 0.7) {
        rep.set(a, b)
        break
      }
    }
  })
  return rep
}
