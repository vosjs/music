// Rhythm and groove of a piece, measured from its exact events: per lane (kick, snare, hat, bass, the
// harmony parts, the lead) where its onsets fall on the 16th grid, how syncopated and how repetitive it
// is, its swing and its dynamics; then how the lanes relate (bass against kick, lead against harmony,
// whether every part changes in the same bars).
//
// A lane is not a `$:` part: every drum hit goes to the lane of its sound, layered hits within 12 ms are
// one hit, and a pitched note doubled in unison within 15 ms is one note. The names of the measures are
// the study's (see arrangement-targets.ts for where each comes from).
//
// Exact events and notes transcribed from audio do not compare: a transcription adds onsets, drops quiet
// ones and jitters time. Lay these numbers beside other exact ones.

import { noteToMidi } from '../pattern/index.ts'
import {
  clusters, corr, corrRunning, groupBy, kahanMean, log10, log2, mean, median, percentile, pmod, rint, roundTo, searchSorted, share, sortBy, sortByQuick, std, stdSample, sum, uniqueSorted,
} from './arrangement-np.ts'
import { r5, type PieceEvents } from './arrangement-load.ts'
import type { Measures } from './arrangement.ts'

export type Lane = 'kick' | 'snare' | 'hat' | 'perc' | 'break' | 'bass' | 'chords' | 'pad' | 'lead' | 'arp' | 'fx' | 'ignore'
/** one event as the rhythm measures read it */
type Ev = { p: number; t: number; d: number; s: string | null; n: number | null; m: number | null; lvl: number; key: string }
/** one note of a lane; `part` may be 'other' (every harmony and lead note again, as one lane) */
export type LaneNote = { part: string; t: number; dur: number; pitch: number; level_db: number }
/** the notes of a piece with the beat grid they are read on */
export type Grid = { notes: LaneNote[]; beats: number[]; downbeat: number; beat: number }

const KICK = new Set(['bd', 'kit_kick'])
const SNARE = new Set(['sd', 'cp', 'rim', 'realclaps', 'kit_snare', 'clap'])
const HAT = new Set(['hh', 'oh', 'sh', 'rd', 'kit_hat', 'kit_ohat', 'ch', 'cr_'])
const PERC = new Set(['perc', 'lt', 'mt', 'ht', 'cb', 'conga', 'click', 'glitch', 'tb', 'bongo', 'shaker', 'ma', 'cl'])
const BREAK = new Set(['amencutup', 'breaks165'])
const GRETSCH: Record<number, Lane> = { 13: 'kick', 20: 'snare', 21: 'snare', 22: 'snare', 17: 'hat', 19: 'hat', 4: 'hat', 5: 'hat', 0: 'kick' }
const DRUM_LANES = new Set<string>(['kick', 'snare', 'hat', 'perc', 'break'])
const CHORD_TOL = 0.04 // onsets within 40 ms are one event

/** the drum lane of a sound name (and, for a kit of numbered hits, its number), or undefined */
export function drumLane(s: string | null, n: number | null): Lane | undefined {
  if (s === null) return undefined
  const base = s.split(':')[0]
  if (KICK.has(base)) return 'kick'
  if (SNARE.has(base)) return 'snare'
  if (HAT.has(base)) return 'hat'
  if (PERC.has(base)) return 'perc'
  if (BREAK.has(base)) return 'break'
  if (base === 'jazz') return (n ?? 0) === 0 ? 'kick' : 'perc'
  if (base === 'gretsch') return GRETSCH[Math.trunc(n ?? 0)] ?? 'perc'
  return undefined
}

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 1)

function rawEvents(piece: PieceEvents): Ev[] {
  const out: Ev[] = []
  for (const part of piece.parts) {
    for (const e of part.events) {
      const v = (e.value ?? {}) as Record<string, any>
      const g = num(v.gain), vel = num(v.velocity), pg = num(v.postgain)
      if (!(g > 0) || !(vel > 0)) continue
      const s = typeof v.s === 'string' ? v.s : null
      const n = typeof v.n === 'number' ? v.n : null
      // a pitch: the note, or `n` on a synth waveform
      const nn = v.note ?? (n !== null && s && /^(sine|saw|sawtooth|square|triangle|pulse|super)/.test(s) ? n : undefined)
      let m: number | null = null
      if (nn !== undefined && nn !== null) {
        try { m = typeof nn === 'number' ? nn : noteToMidi(String(nn)) } catch { m = null }
        if (typeof m !== 'number' || Number.isNaN(m)) m = null
      }
      const t = r5(e.t), d = r5(e.dur)
      out.push({ p: part.k, t, d, s, n, m, lvl: 20 * log10(Math.max(vel * g * pg, 1e-6)), key: JSON.stringify([part.k, t, d, s, v.bank ?? null, n, m, vel, g, pg, v.orbit ?? null]) })
    }
  }
  return out
}

const nearestIn = (b: number[], x: number) => {
  const n = b.length
  const j = Math.min(Math.max(searchSorted(b, x), 1), n - 1)
  return Math.min(Math.abs(b[j] - x), Math.abs(b[(j - 1 + n) % n] - x))
}
const mode = (xs: string[]) => {
  const c = new Map<string, number>()
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1)
  return [...c.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0]
}

/**
 * The lane of each `$:` part: a part with drum sounds goes to its commonest drum lane; an unpitched part
 * is a hat layer (dense and short), an effect, or left out when it only doubles the kick; a pitched part
 * is a bass (low, one note at a time), a pad or chords (stacks), an arpeggio (fast and short) or a lead.
 * `overrides` names a lane for a part number where the rules guess wrong ('ignore' drops the part).
 */
export function classifyLanes(piece: PieceEvents, overrides: Record<number, Lane> = {}): Map<number, Lane> {
  return lanesOf(piece, rawEvents(piece), overrides)
}

function lanesOf(piece: PieceEvents, evs: Ev[], overrides: Record<number, Lane>): Map<number, Lane> {
  const bar = 1 / piece.cps
  const roles = new Map<number, Lane>()
  const kickT = evs.filter((e) => drumLane(e.s, null) === 'kick').map((e) => e.t).sort((a, b) => a - b)
  for (const [p, g] of groupBy(evs, (e) => e.p)) {
    if (overrides[p]) { roles.set(p, overrides[p]); continue }
    const lanes = g.map((e) => drumLane(e.s, e.n)).filter((l): l is Lane => l !== undefined)
    if (lanes.length / g.length > 0.2) { roles.set(p, mode(lanes) as Lane); continue }
    const on = uniqueSorted(g.map((e) => roundTo(e.t, 3)))
    const nb = Math.max(new Set(on.map((t) => Math.floor(t / bar))).size, 1)
    const gm = g.filter((e) => e.m !== null)
    const onKick = (lim: number) => kickT.length > 0 && share(on.map((t) => nearestIn(kickT, t) < 0.012)) > lim
    if (!(gm.length / g.length > 0.5)) {
      // noise parts: on the kick = a layer of it; dense and short = a hat layer; else an effect
      if (on.length > 4 && onKick(0.8)) { roles.set(p, 'ignore'); continue }
      roles.set(p, on.length / nb >= 4 && median(g.map((e) => e.d)) < bar / 8 ? 'hat' : 'fx')
      continue
    }
    const med = median(gm.map((e) => e.m!))
    const dmed = median(gm.map((e) => e.d))
    // distinct pitches per onset
    const poly = mean(groupBy(gm, (e) => roundTo(e.t, 2)).map(([, x]) => new Set(x.map((e) => e.m)).size))
    const label = (piece.parts[p]?.label ?? '').slice(0, 120)
    if (/kick|kpat|KICK|kicks|boom/.test(label) && med < 50 && poly < 1.3 && onKick(0.85) && dmed < (bar / 4) * 1.01 && on.length > 4) {
      roles.set(p, 'ignore') // the pitched body of a kick
      continue
    }
    if (on.length <= 3 && nb <= 2) roles.set(p, 'fx')
    else if (med < 48 && poly < 1.6) roles.set(p, 'bass')
    else if (poly >= 2.4) roles.set(p, dmed >= bar / 2 ? 'pad' : 'chords')
    else roles.set(p, on.length / nb >= 10 && dmed <= bar / 8 ? 'arp' : 'lead')
  }
  return roles
}

/**
 * The notes of a piece by lane, on its beat grid (bar 1 starts at 0 s; the grid runs 8 beats before it so
 * that an early onset has a beat to belong to).
 */
export function laneNotes(piece: PieceEvents, overrides: Record<number, Lane> = {}): { notes: LaneNote[]; lanes: Map<number, Lane>; grid: Omit<Grid, 'notes'> } {
  const evs = rawEvents(piece)
  const lanes = lanesOf(piece, evs, overrides)
  const bar = 1 / piece.cps, beat0 = bar / 4
  const laneOf = (e: Ev): string => {
    const role = lanes.get(e.p)!
    if (!DRUM_LANES.has(role)) return role
    // a drum part that mixes several instruments: the lane of each hit
    const l = drumLane(e.s, e.n)
    if (l) return l
    if (e.s === 'white' || e.s === 'pink' || e.s === 'brown') return e.d < bar / 8 ? 'hat' : 'fx'
    return 'ignore'
  }
  const byLane = new Map<string, Ev[]>()
  for (const e of evs) {
    const l = laneOf(e)
    if (!byLane.has(l)) byLane.set(l, [])
    byLane.get(l)!.push(e)
  }
  const notes: LaneNote[] = []
  for (const lane of [...byLane.keys()].sort()) {
    if (lane === 'fx' || lane === 'ignore') continue
    let g = byLane.get(lane)!
    if (!DRUM_LANES.has(lane)) g = g.filter((e) => e.m !== null)
    // a level is relative to the loud hits (90th percentile) of its own part
    const p90 = new Map(groupBy(g, (e) => e.p).map(([p, x]) => [p, percentile(x.map((e) => e.lvl), 90)]))
    const rel = (e: Ev) => e.lvl - p90.get(e.p)!
    if (DRUM_LANES.has(lane)) {
      // layers: one hit per 12 ms, the loudest
      for (const c of clusters(sortByQuick(g, (e) => e.t), (e) => e.t, 0.012)) {
        const top = c.reduce((best, e) => (e.lvl > best.lvl ? e : best))
        notes.push({ part: lane, t: top.t, dur: 0, pitch: NaN, level_db: rel(top) })
      }
    } else {
      // unison layers: the same pitch within 15 ms is one note, the loudest
      const seen = new Set<string>()
      const loud = sortByQuick(g, (e) => e.lvl, false).filter((e) => (seen.has(e.key) ? false : (seen.add(e.key), true)))
      const ordered = sortBy(sortBy(loud, (e) => e.t), (e) => rint(e.m!))
      ordered.forEach((e, i) => {
        const prev = ordered[i - 1]
        if (i === 0 || rint(e.m!) !== rint(prev.m!) || e.t - prev.t > 0.015) notes.push({ part: lane, t: e.t, dur: e.d, pitch: rint(e.m!), level_db: rel(e) })
      })
    }
  }
  const sortedNotes = byT(notes)
  const T = Math.max(...evs.map((e) => e.t), 0) + bar
  const beats = Array.from({ length: Math.trunc(T / beat0) + 16 }, (_, i) => 0 - 8 * beat0 + beat0 * i)
  const diffs = beats.slice(1).map((b, i) => b - beats[i])
  return { notes: sortedNotes, lanes, grid: { beats, downbeat: 8, beat: median(diffs) } }
}

// ------------------------------------------------------------------ the grid

type Pos = { pos: number; slot: number; bar: number; dev: number }
function gridPos(G: Omit<Grid, 'notes'>, t: number): Pos {
  const b = G.beats
  const i = Math.min(Math.max(searchSorted(b, t) - 1, 0), b.length - 2)
  const frac = (t - b[i]) / (b[i + 1] - b[i])
  const pos = i + frac - G.downbeat
  const s16 = rint(pos * 4)
  return { pos, slot: pmod(s16, 16), bar: Math.floor(s16 / 16), dev: ((pos * 4 - s16) / 4) * (b[i + 1] - b[i]) * 1000 }
}
// a table sorted by time keeps the order of its ties that the study's sort gave them
const byT = (df: LaneNote[]) => sortByQuick(df, (n) => n.t)
const chordEvents = (df: LaneNote[]) => clusters(byT(df), (n) => n.t, CHORD_TOL)
/** onset events: time, notes in the event, the longest of them */
const evTable = (df: LaneNote[]) => chordEvents(df).map((c) => ({ t: Math.min(...c.map((n) => n.t)), n: c.length, dur: Math.max(...c.map((n) => n.dur)) }))
const skyline = (df: LaneNote[]) => chordEvents(df).map((c) => c.reduce((best, n) => (n.pitch > best.pitch ? n : best)))
const bassLine = (df: LaneNote[]) => chordEvents(df).map((c) => c.reduce((best, n) => (n.pitch < best.pitch ? n : best)))
const activeBars = (G: Omit<Grid, 'notes'>, df: LaneNote[]) => new Set(df.map((n) => gridPos(G, n.t).bar).filter((b) => b >= 0)).size
const finiteMed = (xs: number[]) => median(xs.filter(Number.isFinite))
const jaccard = (a: Set<number>, b: Set<number>) => [...a].filter((x) => b.has(x)).length / new Set([...a, ...b]).size
const sameSet = (a: Set<number>, b: Set<number>) => a.size === b.size && [...a].every((x) => b.has(x))
const setKey = (a: Set<number>) => [...a].sort((x, y) => x - y).join(',')
const entropy = (pr: number[]) => -sum(pr.map((p) => p * log2(p)))
const STRENGTH = [4, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0]
const arange = (t0: number, t1: number, step: number) => {
  const delta = t0 + step - t0
  return Array.from({ length: Math.max(0, Math.ceil((t1 - t0) / step)) }, (_, i) => t0 + i * delta)
}
/** the slots hit in every bar (from bar 0) */
function barPatterns(G: Omit<Grid, 'notes'>, df: LaneNote[]): Map<number, Set<number>> {
  const pats = new Map<number, Set<number>>()
  for (const e of evTable(df)) {
    const { slot, bar } = gridPos(G, e.t)
    if (bar < 0) continue
    if (!pats.has(bar)) pats.set(bar, new Set())
    pats.get(bar)!.add(slot)
  }
  return pats
}

// ------------------------------------------------------------------ one lane

/** The measures of one lane as a stream of onsets. */
function lineMeasures(G: Omit<Grid, 'notes'>, lane: LaneNote[], prefix: string, pitched = true): Measures {
  const o: Measures = {}
  if (lane.length < 8) return o
  const step = G.beat / 4
  const df = byT(lane)
  const nb = activeBars(G, df)
  const ev = evTable(df)
  const on = ev.map((e) => e.t)
  o[`${prefix}_onsets_per_bar`] = on.length / Math.max(nb, 1)
  o[`${prefix}_notes_per_event`] = sum(ev.map((e) => e.n)) / ev.length
  const gp = on.map((t) => gridPos(G, t))
  const slot = gp.map((x) => x.slot), dev = gp.map((x) => x.dev)
  o[`${prefix}_frac_on_beat`] = share(slot.map((s) => s % 4 === 0))
  o[`${prefix}_frac_offbeat8`] = share(slot.map((s) => s % 4 === 2))
  o[`${prefix}_frac_16th`] = share(slot.map((s) => s % 2 === 1))
  const hist = Array.from({ length: 16 }, (_, s) => slot.filter((x) => x === s).length / slot.length)
  o[`${prefix}_slot_entropy_bits`] = entropy(hist.filter((h) => h > 0))
  // syncopation: an onset on a weak slot with nothing on the next stronger slot
  const occ = new Map<string, [number, number]>()
  for (const x of gp) occ.set(`${x.bar}|${x.slot}`, [x.bar, x.slot])
  let sync = 0
  for (const [b, s] of occ.values()) {
    let k = s + 1
    while (k < 16 + s && STRENGTH[k % 16] <= STRENGTH[s]) k++
    if (!occ.has(`${b + Math.floor(k / 16)}|${k % 16}`)) sync += STRENGTH[k % 16] - STRENGTH[s]
  }
  o[`${prefix}_syncopation_per_onset`] = sync / Math.max(occ.size, 1)
  // inter-onset intervals, in 16ths
  const ioi = on.slice(1).map((t, i) => (t - on[i]) / step).filter((x) => x > 0.25 && x < 32)
  if (ioi.length > 4) {
    const q = ioi.map(rint)
    const pr = uniqueSorted(q).map((v) => q.filter((x) => x === v).length / q.length)
    o[`${prefix}_ioi_entropy_bits`] = entropy(pr)
    o[`${prefix}_ioi_top_share`] = Math.max(...pr)
    o[`${prefix}_ioi_cv`] = std(ioi) / mean(ioi)
  }
  // micro-timing
  const mdev = median(dev)
  o[`${prefix}_timing_mad_ms`] = median(dev.map((x) => Math.abs(x - mdev)))
  o[`${prefix}_timing_bias_ms`] = mdev
  const at = (f: (s: number) => boolean) => dev.filter((_, i) => f(slot[i]))
  const off8 = at((s) => s % 4 === 2)
  if (off8.length > 6) o[`${prefix}_swing8_ms`] = median(off8) - median(at((s) => s % 4 === 0))
  const off16 = at((s) => s % 2 === 1)
  if (off16.length > 6) o[`${prefix}_swing16_ms`] = median(off16) - median(at((s) => s % 2 === 0))
  // dynamics
  const lv = df.map((n) => n.level_db)
  if (lv.every(Number.isFinite) && std(lv) > 0) {
    const top = percentile(lv, 90)
    o[`${prefix}_level_sd_db`] = std(lv)
    o[`${prefix}_ghost_frac`] = share(lv.map((x) => x < top - 10))
    const ngp = df.map((n) => gridPos(G, n.t))
    // the accent inside the beat: the level of each 16th of the beat against the level on the beat
    const prof = [0, 1, 2, 3].map((k) => median(lv.filter((_, i) => ngp[i].slot % 4 === k)))
    ;(['e', 'and', 'a'] as const).forEach((name, i) => { o[`${prefix}_accent_${name}_db`] = Number.isFinite(prof[0]) ? prof[i + 1] - prof[0] : NaN })
    // phrase dynamics: how the mean level moves from bar to bar (bars with 2+ notes)
    const bl = groupBy(lv.map((x, i) => ({ x, bar: ngp[i].bar })), (r) => r.bar).filter(([, x]) => x.length >= 2).map(([, x]) => kahanMean(x.map((r) => r.x)))
    if (bl.length > 3) {
      o[`${prefix}_bar_level_sd_db`] = stdSample(bl)
      o[`${prefix}_bar_level_lag1_r`] = stdSample(bl) > 0 ? corr(bl.slice(0, -1), bl.slice(1)) : NaN
    }
  }
  if (pitched) {
    const d = df.map((n) => n.dur / step)
    o[`${prefix}_dur_steps_med`] = finiteMed(d)
    o[`${prefix}_dur_cv`] = std(d) / Math.max(mean(d), 1e-6)
    o[`${prefix}_frac_short`] = share(d.map((x) => x < 1.0))
    o[`${prefix}_frac_long`] = share(d.map((x) => x >= 4.0))
    // legato: how much of the gap to the next onset a note fills
    const lr: number[] = []
    for (let i = 0; i + 1 < on.length; i++) {
      const gap = on[i + 1] - on[i]
      if (gap < 2 * G.beat) lr.push(ev[i].dur / Math.max(gap, 1e-3))
    }
    if (lr.length > 4) {
      o[`${prefix}_legato_ratio_med`] = finiteMed(lr)
      o[`${prefix}_frac_detached`] = share(lr.map((x) => x < 0.7))
      o[`${prefix}_frac_overlap`] = share(lr.map((x) => x > 1.05))
    }
    // how often a note rings over the next onset of the part
    if (df.length > 8) {
      const rings: boolean[] = []
      for (const n of df) {
        const nx = searchSorted(on, n.t + CHORD_TOL)
        if (nx < on.length) rings.push(n.t + n.dur > on[nx] + 0.03)
      }
      o[`${prefix}_ring_over_frac`] = share(rings)
    }
    // coverage: the share of 32nd points inside the part's active bars where it sounds; mean polyphony there
    if (nb) {
      const st = df.map((n) => n.t).sort((a, b) => a - b), en = df.map((n) => n.t + n.dur).sort((a, b) => a - b)
      const bars = new Set(gp.map((x) => x.bar))
      const cnt = arange(st[0], en[en.length - 1], step / 2).filter((g) => bars.has(gridPos(G, g).bar)).map((g) => searchSorted(st, g, true) - searchSorted(en, g, true))
      if (cnt.length) {
        o[`${prefix}_coverage`] = share(cnt.map((c) => c > 0))
        o[`${prefix}_polyphony_mean`] = sum(cnt) / cnt.length
      }
    }
  }
  // repetition of the bar's rhythm
  const pats = new Map<number, Set<number>>()
  for (const [b, s] of occ.values()) {
    if (!pats.has(b)) pats.set(b, new Set())
    pats.get(b)!.add(s)
  }
  const bars = [...pats.keys()].filter((b) => b >= 0).sort((a, b) => a - b)
  for (const L of [1, 2, 4]) {
    const v = bars.filter((b) => pats.has(b - L)).map((b) => jaccard(pats.get(b)!, pats.get(b - L)!))
    if (v.length > 2) o[`${prefix}_rhythm_rep_lag${L}`] = mean(v)
  }
  if (bars.length > 4) {
    let copies = 0
    bars.forEach((b, i) => { if (bars.slice(Math.max(0, i - 16), i).some((q) => sameSet(pats.get(b)!, pats.get(q)!))) copies++ })
    o[`${prefix}_rhythm_copy_frac`] = copies / bars.length
    o[`${prefix}_distinct_bar_rhythms`] = new Set(bars.map((b) => setKey(pats.get(b)!))).size / bars.length
  }
  return o
}

/** The intervals of a line's top voice. */
function melodicMeasures(df: LaneNote[], prefix: string): Measures {
  const o: Measures = {}
  if (df.length < 8) return o
  const sl = skyline(df)
  const p = sl.map((n) => n.pitch)
  const iv = p.slice(1).map((x, i) => x - p[i])
  if (iv.length < 6) return o
  const a = iv.map(Math.abs)
  o[`${prefix}_iv_repeat`] = share(a.map((x) => x === 0))
  o[`${prefix}_iv_step`] = share(a.map((x) => x >= 1 && x <= 2))
  o[`${prefix}_iv_third`] = share(a.map((x) => x >= 3 && x <= 4))
  o[`${prefix}_iv_leap`] = share(a.map((x) => x >= 5))
  o[`${prefix}_iv_big_leap`] = share(a.map((x) => x > 12))
  o[`${prefix}_iv_mean_abs`] = mean(a)
  const sg = iv.filter((x) => x !== 0).map(Math.sign)
  o[`${prefix}_contour_turn_rate`] = sg.length > 2 ? share(sg.slice(1).map((x, i) => x !== sg[i])) : NaN
  o[`${prefix}_range_semitones`] = percentile(p, 95) - percentile(p, 5)
  const grams = iv.slice(0, Math.max(0, iv.length - 3)).map((_, i) => iv.slice(i, i + 4).join(','))
  if (grams.length) o[`${prefix}_iv_4gram_recurrence`] = 1 - new Set(grams).size / grams.length
  return o
}

/** The voicings of a chord lane: events of 3 or more different pitches. */
function voicingMeasures(df: LaneNote[], prefix: string): Measures {
  const o: Measures = {}
  const all = chordEvents(df)
  const ev = all.map((c) => uniqueSorted(c.map((n) => n.pitch))).filter((ps) => ps.length >= 3)
  if (ev.length < 4) return o
  const span = ev.map((ps) => ps[ps.length - 1] - ps[0])
  const top = ev.map((ps) => ps[ps.length - 1])
  o[`${prefix}_chord_events_frac`] = ev.length / Math.max(all.length, 1)
  o[`${prefix}_voicing_span_med`] = finiteMed(span)
  o[`${prefix}_voicing_span_gt12`] = share(span.map((x) => x > 12))
  o[`${prefix}_voices_med`] = finiteMed(ev.map((ps) => ps.length))
  o[`${prefix}_octave_doubling_frac`] = share(ev.map((ps) => ps.length - new Set(ps.map((x) => pmod(x, 12))).size > 0))
  o[`${prefix}_lowest_interval_med`] = finiteMed(ev.map((ps) => ps[1] - ps[0]))
  o[`${prefix}_mean_spacing_med`] = finiteMed(ev.map((ps) => mean(ps.slice(1).map((x, i) => x - ps[i]))))
  o[`${prefix}_register_med`] = finiteMed(ev.map((ps) => mean(ps)))
  o[`${prefix}_top_voice_moves`] = share(top.slice(1).map((x, i) => x - top[i] !== 0))
  return o
}

// ------------------------------------------------------------------ lanes against each other

function interactionMeasures(G: Omit<Grid, 'notes'>, part: (name: string) => LaneNote[]): Measures {
  const o: Measures = {}
  const kick = part('kick').map((n) => n.t).sort((a, b) => a - b)
  const snare = part('snare').map((n) => n.t).sort((a, b) => a - b)
  const bass = part('bass'), other = part('other')
  // the share of `a` that has one of `b` within 40 ms
  const coinc = (a: number[], b: number[]) => (a.length && b.length ? share(a.map((x) => nearestIn(b, x) < 0.04)) : NaN)
  if (bass.length > 8) {
    const bon = evTable(bass).map((e) => e.t)
    o.bass_on_kick_frac = coinc(bon, kick)
    o.kick_with_bass_frac = coinc(kick, bon)
    if (kick.length > 8) o.bass_frac_downbeat = share(bon.map((t) => gridPos(G, t).slot === 0))
  }
  if (other.length > 8) {
    const oon = evTable(other).map((e) => e.t)
    o.other_on_kick_frac = coinc(oon, kick)
    o.other_on_snare_frac = coinc(oon, snare)
    if (bass.length > 8) o.other_on_bass_frac = coinc(oon, bass.map((n) => n.t).sort((a, b) => a - b))
  }
  // interlock: of the 16th slots that are hit, the share hit by exactly one lane
  const lanes = ['kick', 'snare', 'hat', 'bass', 'other'].filter((x) => part(x).length > 8)
  if (lanes.length >= 3) {
    const occ = new Map<string, Set<string>>()
    const bars = new Set<number>()
    for (const x of lanes) for (const n of part(x)) {
      const { bar, slot } = gridPos(G, n.t)
      const k = `${bar}|${slot}`
      if (!occ.has(k)) occ.set(k, new Set())
      occ.get(k)!.add(x)
      bars.add(bar)
    }
    const vals = [...occ.values()].map((v) => v.size)
    o.slots_hit_by_one_part = share(vals.map((v) => v === 1))
    o.parts_per_hit_slot = sum(vals) / vals.length
    o.hit_slots_per_bar = occ.size / Math.max(bars.size, 1)
  }
  // layering: at each 8th, does the bass share a pitch class with what sounds above it
  if (bass.length > 8 && other.length > 8) {
    const step = G.beat / 2
    const t0 = Math.max(Math.min(...bass.map((n) => n.t)), Math.min(...other.map((n) => n.t)))
    const t1 = Math.min(Math.max(...bass.map((n) => n.t + n.dur)), Math.max(...other.map((n) => n.t + n.dur)))
    if (t1 > t0 + 4 * step) {
      const shared: boolean[] = []
      for (const g of arange(t0, t1, step)) {
        const b = bass.filter((n) => n.t <= g && n.t + n.dur > g).map((n) => pmod(n.pitch, 12))
        const ot = new Set(other.filter((n) => n.t <= g && n.t + n.dur > g).map((n) => pmod(n.pitch, 12)))
        if (b.length && ot.size) shared.push(b.some((x) => ot.has(x)))
      }
      if (shared.length) o.bass_pc_in_other_frac = share(shared)
    }
  }
  return o
}

/** More of one lane: exact repeats, change at phrase ends, the commonest pattern, anticipations. */
function laneExtra(G: Omit<Grid, 'notes'>, df: LaneNote[], pre: string): Measures {
  const o: Measures = {}
  const pats = barPatterns(G, df)
  const bars = [...pats.keys()].sort((a, b) => a - b)
  if (bars.length < 4) return o
  const differs = (b: number, L: number) => !sameSet(pats.get(b)!, pats.get(b - L)!)
  for (const L of [1, 2, 4, 8]) {
    const v = bars.filter((b) => pats.has(b - L)).map((b) => !differs(b, L))
    if (v.length >= 3) o[`${pre}_exact_lag${L}`] = share(v)
  }
  // is a bar different from the bar 4 earlier: at the 4th bar of a phrase, and elsewhere
  const end: boolean[] = [], inner: boolean[] = []
  for (const b of bars) if (pats.has(b - 4)) (b % 4 === 3 ? end : inner).push(differs(b, 4))
  if (end.length >= 2 && inner.length >= 4) {
    o[`${pre}_chg_end`] = share(end)
    o[`${pre}_chg_inner`] = share(inner)
  }
  const keys = bars.map((b) => setKey(pats.get(b)!))
  o[`${pre}_distinct_per8`] = (new Set(keys).size / bars.length) * 8
  o[`${pre}_top_pattern_share`] = Math.max(...[...new Set(keys)].map((k) => keys.filter((x) => x === k).length)) / bars.length
  const n = bars.map((b) => pats.get(b)!.size)
  o[`${pre}_density_cv`] = std(n) / Math.max(mean(n), 1e-6)
  const all = bars.flatMap((b) => [...pats.get(b)!])
  o[`${pre}_antic_frac`] = share(all.map((s) => s === 3 || s === 7 || s === 11 || s === 15))
  o[`${pre}_push1_frac`] = share(all.map((s) => s === 14 || s === 15))
  return o
}

/** Where the chord changes fall: a change is a chord event (3+ pitch classes) whose pitch classes differ from the last one's. */
function harmonicRhythm(G: Omit<Grid, 'notes'>, harm: LaneNote[]): Measures {
  const o: Measures = {}
  if (harm.length < 8) return o
  let prev: string | undefined
  const changes: number[] = []
  for (const g of chordEvents(harm)) {
    const pcs = uniqueSorted(g.map((n) => Math.trunc(pmod(n.pitch, 12))))
    if (pcs.length < 3) continue
    const key = pcs.join(',')
    if (prev !== undefined && key !== prev) changes.push(Math.min(...g.map((n) => n.t)))
    prev = key
  }
  if (changes.length < 3) return o
  const slot = changes.map((t) => gridPos(G, t).slot)
  o.hr_changes_per_bar = changes.length / Math.max(activeBars(G, harm), 1)
  o.hr_on_downbeat = share(slot.map((s) => s === 0))
  o.hr_on_other_beat = share(slot.map((s) => s % 4 === 0 && s !== 0))
  o.hr_anticipated = share(slot.map((s) => [14, 15, 6, 7, 10, 11, 2, 3].includes(s)))
  const d = changes.slice(1).map((t, i) => (t - changes[i]) / (G.beat * 4))
  o.hr_one_bar_gap_share = share(d.map((x) => Math.abs(x - 1) < 0.1))
  const q = d.map((x) => rint(x * 4) / 4)
  o.hr_gap_entropy = entropy(uniqueSorted(q).map((v) => q.filter((x) => x === v).length / q.length))
  return o
}

/** The lead's phrases, its note lengths, and whether it moves with the harmony. */
function melodyExtra(G: Omit<Grid, 'notes'>, lead: LaneNote[], harm: LaneNote[]): Measures {
  const o: Measures = {}
  if (lead.length < 12) return o
  const sl = skyline(lead)
  const on = sl.map((n) => n.t), end = sl.map((n) => n.t + n.dur)
  const gp = on.map((t) => gridPos(G, t))
  // a silence of a beat or more starts a new phrase
  const starts = [0]
  for (let i = 1; i < on.length; i++) if (on[i] - end[i - 1] >= G.beat * 0.95) starts.push(i)
  const lens = starts.map((s, i) => (starts[i + 1] ?? on.length) - s)
  o.mel_notes_per_phrase = median(lens)
  o.mel_phrase_beats_med = median(starts.map((s, i) => (end[Math.min(s + lens[i] - 1, end.length - 1)] - on[s]) / G.beat))
  const st = starts.map((s) => gp[s].slot)
  o.mel_phrase_start_on_downbeat = share(st.map((s) => s === 0))
  o.mel_phrase_start_onbeat = share(st.map((s) => s % 4 === 0))
  o.mel_n_phrases_per8 = (starts.length / Math.max(activeBars(G, lead), 1)) * 8
  o.mel_phrase_start_pickup = share(st.map((s) => s >= 12))
  o.mel_onbeat_frac = share(gp.map((x) => x.slot % 4 === 0))
  const d = sl.map((n) => n.dur / (G.beat / 4))
  o.mel_dur_cv = std(d) / mean(d)
  o.mel_long_note_frac = share(d.map((x) => x >= 4))
  o.mel_dur_distinct = new Set(d.map((x) => Math.min(16, Math.max(0, rint(x))))).size
  if (harm.length) {
    const ht = evTable(harm).map((e) => e.t).sort((a, b) => a - b)
    o.mel_with_harm_onset = share(on.map((t) => nearestIn(ht, t) < 0.04))
  }
  // 2-bar rhythm cells: an exact repeat of an earlier one, a variant of one, or new
  const cells = new Map<number, Set<number>>()
  for (const x of gp) {
    if (x.bar < 0) continue
    const k = Math.floor(x.bar / 2)
    if (!cells.has(k)) cells.set(k, new Set())
    cells.get(k)!.add(x.slot + 16 * (x.bar % 2))
  }
  const ks = [...cells.keys()].sort((a, b) => a - b)
  let ex = 0, vr = 0, nw = 0
  ks.forEach((k, i) => {
    if (i === 0) return
    const best = Math.max(...ks.slice(0, i).map((q) => jaccard(cells.get(k)!, cells.get(q)!)))
    if (best === 1) ex++
    else if (best >= 0.5) vr++
    else nw++
  })
  const tot = Math.max(ex + vr + nw, 1)
  o.mel_cell_exact = ex / tot
  o.mel_cell_variant = vr / tot
  o.mel_cell_new = nw / tot
  return o
}

function interplay(G: Omit<Grid, 'notes'>, part: (...names: string[]) => LaneNote[]): Measures {
  const o: Measures = {}
  // the 8ths in which a lane starts a note
  const eighths = (df: LaneNote[]) => (df.length ? new Set(evTable(df).map((e) => Math.floor(gridPos(G, e.t).pos * 2))) : undefined)
  const a = eighths(part('lead')), b = eighths(part('chords', 'pad', 'arp'))
  if (a && b && a.size > 16) {
    const lo = Math.min(...a), hi = Math.max(...a)
    const withLead: boolean[] = [], inRests: boolean[] = []
    for (let i = lo; i <= hi; i++) (a.has(i) ? withLead : inRests).push(b.has(i))
    o.lead_harm_8th_overlap = share(withLead)
    o.harm_in_lead_rests = share(inRests)
  }
  // bass against kick, slot by slot, in the bars where both play
  const k = part('kick'), bs = part('bass')
  if (k.length > 8 && bs.length > 8) {
    const cellsOf = (df: LaneNote[]) => evTable(df).map((e) => gridPos(G, e.t))
    const K = cellsOf(k), B = cellsOf(bs)
    const kb = new Set(K.map((x) => x.bar)), bb = new Set(B.map((x) => x.bar))
    const Kb = new Set(K.filter((x) => bb.has(x.bar)).map((x) => `${x.bar}|${x.slot}`))
    const Bb = new Set(B.filter((x) => kb.has(x.bar)).map((x) => `${x.bar}|${x.slot}`))
    if (Kb.size && Bb.size) {
      const both = [...Bb].filter((x) => Kb.has(x)).length
      o.bass_slots_with_kick = both / Bb.size
      o.bass_slots_between_kicks = (Bb.size - both) / Bb.size
    }
  }
  return o
}

// ------------------------------------------------------------------ all lanes changing together, and swing

const COVAR_LANES = ['kick', 'snare', 'hat', 'bass', 'other']
/**
 * Co-variation: do all lanes change in the same bars. A lane "changes" in a bar when its rhythm shares
 * less than 75 % of its slots with the bar 2 earlier (so a 2-bar loop is no change). `covar` is the mean
 * correlation of those change flags between lanes; `dev_rate` the share of flags set; `all_change_share`
 * the share of bars with a change where all lanes (or all but one) change.
 */
function covariation(G: Omit<Grid, 'notes'>, part: (name: string) => LaneNote[]): Measures {
  const none = { covar: NaN, dev_rate: NaN, all_change_share: NaN }
  const pats = COVAR_LANES.map((l) => barPatterns(G, part(l))).filter((p) => p.size >= 8)
  if (pats.length < 3) return none
  const bars = [...pats[0].keys()].filter((b) => pats.every((p) => p.has(b)) && pats.every((p) => p.has(b - 2))).sort((a, b) => a - b)
  if ([...pats[0].keys()].filter((b) => pats.every((p) => p.has(b))).length < 8 || bars.length < 6) return none
  const D = pats.map((p) => bars.map((b) => (jaccard(p.get(b)!, p.get(b - 2)!) < 0.75 ? 1 : 0)))
  const C: number[] = []
  for (let i = 0; i < D.length; i++) for (let j = i + 1; j < D.length; j++) C.push(corrRunning(D[j], D[i]))
  const ok = C.filter((x) => !Number.isNaN(x))
  const rowSum = bars.map((_, r) => D.reduce((s, d) => s + d[r], 0))
  const any = rowSum.filter((x) => x > 0).length
  return {
    covar: ok.length ? sum(C.map((x) => (Number.isNaN(x) ? 0 : x))) / ok.length : NaN,
    dev_rate: sum(D.flat()) / (D.length * bars.length),
    all_change_share: rowSum.filter((x) => x >= D.length - 1 && x > 0).length / Math.max(any, 1),
  }
}

const SWING_LANES = ['kick', 'snare', 'hat', 'perc', 'bass', 'chords', 'arp', 'lead']
/**
 * Swing per lane: how late its odd 16ths sit against its even ones, in ms (`sw_<lane>`, taken when the
 * lane has 10 odd and 5 even onsets), and `spread`, the gap between the most and the least swung lane.
 * A wide spread means one lane swings and another plays straight.
 */
function swing(G: Omit<Grid, 'notes'>, part: (name: string) => LaneNote[]): Measures {
  const o: Measures = {}
  const found: number[] = []
  for (const l of SWING_LANES) {
    const df = part(l)
    if (df.length < 8) continue
    const gp = evTable(df).map((e) => gridPos(G, e.t))
    const odd = gp.filter((x) => x.slot % 2 === 1).map((x) => x.dev), even = gp.filter((x) => x.slot % 2 === 0).map((x) => x.dev)
    if (odd.length < 10 || even.length < 5) continue
    const v = median(odd) - median(even)
    // `sw_` is the study's column, `swing_` what the producers' groove table prints: the same number
    if (Number.isFinite(v)) { o[`sw_${l}`] = v; o[`swing_${l}`] = v; found.push(v) }
  }
  o.spread = found.length < 2 ? NaN : Math.max(...found) - Math.min(...found)
  return o
}

// ------------------------------------------------------------------ the piece

export type RhythmArrangement = { measures: Measures; lanes: Map<number, Lane>; notes: LaneNote[]; grid: Omit<Grid, 'notes'> }

/**
 * The rhythm measures of a piece from its exact events. Pure: it reads `piece` and nothing else.
 * `overrides` names a lane for a part number where the rules guess wrong.
 */
export function rhythmArrangement(piece: PieceEvents, overrides: Record<number, Lane> = {}): RhythmArrangement {
  const { notes, lanes, grid: G } = laneNotes(piece, overrides)
  const raw = (...names: string[]) => notes.filter((n) => names.includes(n.part))
  // the harmony and lead notes again as one lane, 'other', beside the kit and the bass
  const base = raw('kick', 'snare', 'hat', 'bass')
  const sub = raw('chords', 'pad', 'arp', 'lead')
  const table = [...base, ...sub.map((n) => ({ ...n, part: 'other' })), ...sub]
  const part = (name: string) => table.filter((n) => n.part === name)
  const o: Measures = { bpm: 60 / G.beat, bars: Math.max(1, (G.beats.length - G.downbeat) / 4) }
  for (const lane of ['kick', 'snare', 'hat']) {
    const d = part(lane)
    if (d.length < 4) { o[`${lane}_hits_per_bar`] = 0; continue }
    o[`${lane}_hits_per_bar`] = d.length / Math.max(activeBars(G, d), 1)
    Object.assign(o, lineMeasures(G, d, lane, false))
  }
  Object.assign(o, lineMeasures(G, part('bass'), 'bass'), melodicMeasures(bassLine(part('bass')), 'bassmel'))
  Object.assign(o, lineMeasures(G, part('other'), 'other'), melodicMeasures(part('other'), 'othermel'), voicingMeasures(part('other'), 'other'))
  for (const s of ['chords', 'pad', 'arp', 'lead']) {
    const d = part(s)
    if (d.length > 8) Object.assign(o, lineMeasures(G, d, s), melodicMeasures(d, `${s}mel`), voicingMeasures(d, s))
  }
  Object.assign(o, interactionMeasures(G, part))
  // the lanes as they are (percussion and breaks too, no 'other')
  for (const [k, names] of Object.entries({ kick: ['kick'], snare: ['snare'], hat: ['hat'], bass: ['bass'], harm: ['chords', 'pad', 'arp'], lead: ['lead'] }))
    Object.assign(o, laneExtra(G, raw(...names), k))
  Object.assign(o, harmonicRhythm(G, raw('chords', 'pad')), melodyExtra(G, raw('lead'), raw('chords', 'pad', 'arp')), interplay(G, raw))
  const drums = raw('kick', 'snare', 'hat', 'perc', 'break')
  if (drums.length > 16) {
    const pats = barPatterns(G, drums)
    o.drum_slots_per_bar = sum([...pats.values()].map((v) => v.size)) / pats.size
    const sn = barPatterns(G, raw('snare', 'perc'))
    if (sn.size) {
      const c = [...pats.keys()].map((b) => sn.get(b)?.size ?? 0)
      o.fill_bar_frac = share(c.map((x) => x >= median(c) + 3))
    }
  }
  const withOther = (name: string) => (name === 'other' ? sub : raw(name))
  Object.assign(o, covariation(G, withOther), swing(G, (name) => raw(name)))
  return { measures: o, lanes, notes, grid: G }
}
