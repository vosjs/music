// The arrangement of a piece as a report: its parts and their roles, the bar-by-bar layer map, the chord
// of every bar, how it ends, and its measures laid beside their targets.
//
// Every row is advice. A row says PASS or FAIL only where the target was measured the way the piece is
// measured here (from exact events, or a measure that survives the move from audio to events); every
// other row says "advice" and gives the two numbers and why they are not the same measurement.
//
// Three sets of measures, each under the arrangement study's own names:
//   exact   the study's exact-event measures (the producers write them with an `x_` prefix)
//   rhythm  the groove study's measures of each lane, with co-variation and swing
//   stems   the measures the study takes from audio, taken from events instead (analogues)
// A bare name is looked up as the producers' merged table reads it: stems, then rhythm, then code, then
// exact. `x_`, `a_`, `r_`, `s_` and `g_` name a set outright.
//
// `arrangementOf` and `checkArrangement` RUN the piece's code (it is JavaScript). Call them only with
// code you would run yourself. `arrangementOfEvents` and everything after it are pure.

import { pieceEvents, type ArrRole, type PieceEvents } from './arrangement-load.ts'
import { exactArrangement, perBarConditionals, type Layer, type Measures } from './arrangement.ts'
import { rhythmArrangement, type Lane } from './arrangement-rhythm.ts'
import { stemAnalogues, type Ending } from './arrangement-stems.ts'
import { ARRANGEMENT_TARGETS, type ArrangementTarget, type MeasureSet } from './arrangement-targets.ts'

/** one `$:` part: what it was read as, and where it plays */
export type ArrangementPart = {
  k: number
  label: string
  /** its role in the layer map */
  role: ArrRole
  /** its lane in the rhythm measures ('ignore': a layer of the kick, left out) */
  lane: Lane | undefined
  /** the part that stands for its layer (parts that double each other are one layer) */
  layer: number
  events: number
  /** first and last bar with an onset, counted from 1 */
  firstBar: number
  lastBar: number
  pitchMin: number
  pitchMax: number
  sound: string
}

export type Arrangement = {
  id: string
  seconds: number
  cps: number
  bpm: number
  /** bars from the first that any musical part plays to the last */
  bars: number
  parts: ArrangementPart[]
  layers: Layer[]
  /** the layer map as text, one line per layer: `role part ##..##` */
  layerMap: string
  /** the triad of each bar of the first 60 s, read from the pitch classes that sound in it */
  barChords: string[]
  ending: Ending
  exact: Measures
  rhythm: Measures
  stems: Measures
  code: Measures
}

export type ArrangementOptions = {
  id?: string
  /** a lane for a part number where the rhythm measures guess wrong: { 3: 'lead', 5: 'ignore' } */
  lanes?: Record<number, Lane>
}

/** The arrangement of a piece from its events. Pure. */
export function arrangementOfEvents(piece: PieceEvents, opts: ArrangementOptions = {}): Arrangement {
  const x = exactArrangement(piece)
  const rh = rhythmArrangement(piece, opts.lanes)
  const st = stemAnalogues(piece, x.built)
  const { rows, bar, roles, rep } = x.built
  const parts: ArrangementPart[] = piece.parts.map((p) => {
    const g = rows.filter((r) => r.k === p.k)
    const pitches = g.map((r) => r.pitch).filter((v) => !Number.isNaN(v))
    return {
      k: p.k, label: p.label, role: roles.get(p.k) ?? 'fx', lane: rh.lanes.get(p.k), layer: rep.get(p.k) ?? p.k, events: g.length,
      firstBar: g.length ? Math.floor(Math.min(...g.map((r) => r.t)) / bar) + 1 : 0,
      lastBar: g.length ? Math.floor(Math.max(...g.map((r) => r.t)) / bar) + 1 : 0,
      pitchMin: pitches.length ? Math.min(...pitches) : NaN, pitchMax: pitches.length ? Math.max(...pitches) : NaN,
      sound: g[0]?.s ?? '',
    }
  })
  return {
    id: opts.id ?? piece.id, seconds: piece.seconds, cps: piece.cps, bpm: piece.cps * 240, bars: x.measures.bars,
    parts, layers: x.layers, layerMap: x.layerMap, barChords: st.barChords, ending: st.ending,
    exact: x.measures, rhythm: rh.measures, stems: st.measures,
    code: piece.code === undefined ? {} : { code_per_bar_conditionals: perBarConditionals(piece.code) },
  }
}

/** The arrangement of a piece from its code. RUNS the code. */
export function arrangementOf(code: string, seconds: number, opts: ArrangementOptions = {}): Arrangement {
  return arrangementOfEvents({ ...pieceEvents(code, seconds, opts.id), code }, opts)
}

const PREFIX: Record<string, MeasureSet[]> = { x_: ['exact'], a_: ['stems'], r_: ['stems'], s_: ['stems'], g_: ['rhythm'] }
/**
 * A measure by the study's name. `x_name` is the exact set, `a_`, `r_` and `s_` the stems set, `g_` the
 * rhythm set; a bare name is looked up in `order` (by default as the producers' merged table reads it).
 */
export function measureOf(a: Arrangement, name: string, order: MeasureSet[] = ['stems', 'rhythm', 'code', 'exact']): { value: number; set: MeasureSet } | undefined {
  const sets = a as unknown as Record<string, Measures>
  // the one name the stems set keeps under its prefix (see arrangement-stems.ts)
  const pre = name.slice(0, 2)
  if (PREFIX[pre]?.[0] === 'stems' && name in a.stems) return { value: a.stems[name], set: 'stems' }
  const [bare, where] = PREFIX[pre] ? [name.slice(2), PREFIX[pre]] : [name, order]
  for (const set of where) if (set !== 'none' && bare in sets[set]) return { value: sets[set][bare], set }
  return undefined
}

/** one row: a measure, what it is laid beside, and what to make of it */
export type ArrangementRow = {
  /** the study's name for the measure (`x_` marks the exact set, as the producers write it) */
  item: string
  /** the producers' words for it */
  label: string
  measured: string
  /** the bound, or the reference value */
  target: string
  /** the corpus the target was measured on, what it was measured from, and where it is written */
  source: string
  result: 'PASS' | 'FAIL' | 'advice' | 'n/a'
  /** why, in words */
  reason: string
  /** the number behind `measured` (NaN when the measure could not be taken) */
  value: number
}

const fmt = (v: number) => (Number.isNaN(v) ? '-' : Number.isInteger(v) ? String(v) : Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2))
const refText = (t: ArrangementTarget) => (t.ref === undefined ? '' : `${Array.isArray(t.ref) ? `${fmt(t.ref[0])} to ${fmt(t.ref[1])}` : fmt(t.ref)}${t.refNote ? ` (${t.refNote})` : ''}`)
function targetText(t: ArrangementTarget): string {
  const bound = t.min !== undefined && t.max !== undefined ? `${fmt(t.min)} to ${fmt(t.max)}` : t.min !== undefined ? `>= ${fmt(t.min)}` : t.max !== undefined ? `<= ${fmt(t.max)}` : t.about !== undefined ? `about ${fmt(t.about)}` : ''
  const ref = refText(t)
  return [bound, ref && bound ? `ref ${ref}` : ref, t.when].filter(Boolean).join('; ')
}
const BASIS_WORDS: Record<string, string> = {
  audio: 'the target was measured from audio (onset strength and chroma of split stems), and this value from events',
  transcribed: 'the target was measured on notes transcribed from audio, which adds and drops notes; this value is from exact events',
  form: 'the target is read from the form by hand',
}

/** The rows of a piece against the targets table (all of it, or the targets handed in). */
export function arrangementRows(a: Arrangement, targets: ArrangementTarget[] = ARRANGEMENT_TARGETS): ArrangementRow[] {
  return targets.map((t) => {
    const item = t.set === 'exact' ? `x_${t.metric}` : t.metric
    const source = `${t.source}, ${t.basis}: ${t.where}`
    const base = { item, label: t.label, target: targetText(t), source }
    if (t.set === 'none') return { ...base, measured: '-', result: 'n/a' as const, reason: t.basis === 'form' ? 'read from the form by hand: not measured here' : 'needs the render: not measured from events', value: NaN }
    const v = (a as unknown as Record<string, Measures>)[t.set][t.metric]
    if (v === undefined || Number.isNaN(v)) return { ...base, measured: '-', result: 'n/a' as const, reason: 'the piece has no part this is measured on, or too few notes', value: NaN }
    const low = t.min !== undefined && v < t.min, high = t.max !== undefined && v > t.max
    const bounded = t.min !== undefined || t.max !== undefined
    const side = low ? `under the bound by ${fmt(t.min! - v)}` : high ? `over the bound by ${fmt(v - t.max!)}` : bounded ? 'inside the bound' : t.about !== undefined ? `${fmt(Math.abs(v - t.about))} from ${fmt(t.about)}` : 'a reference value, no bound'
    const held = bounded && t.transfers && !t.when
    const why = !t.transfers ? BASIS_WORDS[t.basis] ?? '' : t.when ? `the target holds ${t.when}` : ''
    return { ...base, measured: `${fmt(v)} ${t.unit}`, result: held ? (low || high ? ('FAIL' as const) : ('PASS' as const)) : ('advice' as const), reason: [side, why].filter(Boolean).join('; '), value: v }
  })
}

export type ArrangementReport = Arrangement & { file: string; rows: ArrangementRow[] }

/** The arrangement report of a piece. RUNS the code. Advice only: nothing here blocks a piece. */
export function checkArrangement(file: string, code: string, seconds: number, opts: ArrangementOptions & { targets?: ArrangementTarget[] } = {}): ArrangementReport {
  const a = arrangementOf(code, seconds, { ...opts, id: opts.id ?? file })
  return { ...a, file, rows: arrangementRows(a, opts.targets) }
}

/** The report as text, or as markdown tables. */
export function formatArrangementReport(r: ArrangementReport, md = false): string {
  const out: string[] = []
  const n = (k: ArrangementRow['result']) => r.rows.filter((x) => x.result === k).length
  out.push(`${r.file}: ${r.bars} bars at ${r.bpm.toFixed(1)} BPM, ${r.seconds} s. Advice only: ${n('PASS')} pass, ${n('FAIL')} fail, ${n('advice')} advice, ${n('n/a')} n/a`)
  out.push(`ending: ${r.ending.type} (last onset ${r.ending.last_onset_s.toFixed(2)} s, ${r.ending.tail_s.toFixed(2)} s before the end; final hold ${r.ending.final_hold_bars.toFixed(2)} bars)`)
  out.push('')
  const pitch = (p: ArrangementPart) => (Number.isNaN(p.pitchMin) ? '' : `${p.pitchMin} to ${p.pitchMax}`)
  if (md) {
    out.push('| part | role | lane | layer | events | bars | pitch | sound | code |', '|---:|---|---|---:|---:|---|---|---|---|')
    for (const p of r.parts) out.push(`| ${p.k} | ${p.role} | ${p.lane ?? ''} | ${p.layer} | ${p.events} | ${p.firstBar} to ${p.lastBar} | ${pitch(p)} | ${p.sound} | \`${p.label.slice(0, 60).replaceAll('|', '\\|')}\` |`)
    out.push('', '```', r.layerMap, `  chord     ${r.barChords.join(' ')}`, '```', '')
    out.push('| measure | name | value | target | source | result | reason |', '|---|---|---|---|---|---|---|')
    for (const x of r.rows) out.push(`| ${x.label} | ${x.item} | ${x.measured} | ${x.target} | ${x.source} | ${x.result} | ${x.reason} |`)
  } else {
    for (const p of r.parts) out.push(`  ${String(p.k).padStart(2)} ${p.role.padEnd(6)} ${(p.lane ?? '').padEnd(6)} ->${String(p.layer).padStart(2)} n=${String(p.events).padStart(4)} bars ${String(p.firstBar).padStart(2)}-${String(p.lastBar).padStart(2)} pitch ${pitch(p).padEnd(9)} ${p.sound.slice(0, 12).padEnd(12)} | ${p.label.slice(0, 70)}`)
    out.push('', r.layerMap, `  chord     ${r.barChords.join(' ')}`, '')
    for (const x of r.rows) out.push(`${x.result.padEnd(6)} ${x.item} (${x.label}): ${x.measured}\n       target: ${x.target}  [${x.source}]\n       ${x.reason}`)
  }
  return out.join('\n')
}
