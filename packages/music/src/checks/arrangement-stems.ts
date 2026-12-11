// The measures the arrangement study takes from AUDIO (three stems split out of a render, and notes
// transcribed from them), taken here from a piece's exact events instead, under the study's own names,
// so a piece can be laid beside a reference card measured from a human track.
//
// These are ANALOGUES, not ports: the study reads onset strength and chroma off a spectrogram, and this
// reads onsets and pitches off the event list. The arithmetic after that first step is the study's.
// They are close where the audio measure is about WHERE things happen (which bar a chord changes in,
// which 16th slots are hit, when a stem enters) and far where the audio measure has a floor that events
// do not have: a stem's slot entropy and its share of odd 16ths are higher from audio, because a
// spectrogram has some onset strength in every slot and an event list has exactly none in an empty one.
// What needs the sound itself (levels in dB, the 4-bar block range, the spectral centroid, the level in
// the last seconds) is not here: it is measured on the render.

import { log2, mean, median, percentile, pmod, rint, searchSorted, share, sortBy, sum, uniqueSorted } from './arrangement-np.ts'
import { drumClass, type PieceEvents } from './arrangement-load.ts'
import { build, type Built, type GridRow, type Measures } from './arrangement.ts'

export type Stem = 'drums' | 'bass' | 'other'
const STEMS: Stem[] = ['drums', 'bass', 'other']
const DRUM_ROLES = new Set(['kick', 'snare', 'hat', 'perc', 'drums'])
/** the stem a part would land in when a render is split in three */
export const stemOf = (r: GridRow): Stem => (DRUM_ROLES.has(r.role) ? 'drums' : r.role === 'bass' ? 'bass' : 'other')

// 24 triads, major then minor on each root, as unit vectors over the 12 pitch classes
const TEMPLATES: { name: string; v: number[] }[] = []
for (let r = 0; r < 12; r++) {
  for (const [q, iv] of [['maj', [0, 4, 7]], ['min', [0, 3, 7]]] as [string, number[]][]) {
    const v = new Array<number>(12).fill(0)
    for (const i of iv) v[(r + i) % 12] = 1 / Math.sqrt(3)
    TEMPLATES.push({ name: `${r}${q}`, v })
  }
}
/** the triad that fits a pitch-class vector best ('N' for silence) */
function chordOf(v: number[]): string {
  const norm = Math.sqrt(sum(v.map((x) => x * x)))
  if (sum(v) < 1e-6) return 'N'
  let best = 0, score = -Infinity
  TEMPLATES.forEach((t, i) => {
    const s = sum(t.v.map((x, k) => (x * v[k]) / (norm + 1e-9)))
    if (s > score) { score = s; best = i }
  })
  return TEMPLATES[best].name
}
/** correlation of two vectors; NaN when either is flat */
function corrFlat(a: number[], b: number[]): number {
  const ma = mean(a), mb = mean(b)
  const x = a.map((v) => v - ma), y = b.map((v) => v - mb)
  const d = Math.sqrt(sum(x.map((v) => v * v)) * sum(y.map((v) => v * v)))
  return d > 0 ? sum(x.map((v, i) => v * y[i])) / d : NaN
}
const finite = (xs: number[]) => xs.filter((x) => !Number.isNaN(x))
const nanMedian = (xs: number[]) => (finite(xs).length ? median(finite(xs)) : NaN)
const nanMean = (xs: number[]) => (finite(xs).length ? mean(finite(xs)) : NaN)
const std0 = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) }

/**
 * Onset strength of a stem on the 16th grid, bars by 16 slots: the loudest onset of the stem in each
 * slot (onsets of several parts at the same instant add up). A slot takes the onsets from 20 ms before
 * it to 20 ms before the next, as the study's audio grid does.
 */
function onsetBars(rows: GridRow[], bar: number, nb: number): number[][] {
  const O = Array.from({ length: nb }, () => new Array<number>(16).fill(0))
  const at = new Map<number, number>()
  for (const r of rows) {
    const t = Math.round(r.t * 1000)
    at.set(t, (at.get(t) ?? 0) + r.g * r.vel)
  }
  const step = bar / 16
  for (const [ms, a] of at) {
    const i = Math.floor((ms / 1000 + 0.02) / step + 1e-9)
    const b = Math.floor(i / 16)
    if (i < 0 || b >= nb) continue
    O[b][i % 16] = Math.max(O[b][i % 16], a)
  }
  return O
}

/** Pitch-class weight of the pitched notes in each beat of each bar (bars by 4 by 12): how long and how loud each class sounds. */
function chromaBars(rows: GridRow[], bar: number, nb: number): number[][][] {
  const C = Array.from({ length: nb }, () => Array.from({ length: 4 }, () => new Array<number>(12).fill(0)))
  const beat = bar / 4
  for (const r of rows) {
    if (Number.isNaN(r.pitch)) continue
    const pc = pmod(rint(r.pitch), 12)
    const end = r.t + r.d
    for (let i = Math.max(0, Math.floor(r.t / beat)); i < nb * 4 && i * beat < end; i++) {
      const overlap = Math.min(end, (i + 1) * beat) - Math.max(r.t, i * beat)
      if (overlap > 0) C[Math.floor(i / 4)][i % 4][pc] += overlap * r.g * r.vel
    }
  }
  // each beat is scaled to its own strongest class, as a chroma frame is
  for (const b of C) for (const v of b) {
    const mx = Math.max(...v)
    if (mx > 0) for (let k = 0; k < 12; k++) v[k] /= mx
  }
  return C
}

/** How bar patterns repeat: `F` is one vector per bar. */
function repetition(F: number[][], name: string): Measures {
  const o: Measures = {}
  const nb = F.length
  for (const lag of [1, 2, 4, 8]) {
    const v: number[] = []
    for (let i = lag; i < nb; i++) v.push(corrFlat(F[i], F[i - lag]))
    o[`${name}_corr_lag${lag}`] = nanMedian(v)
  }
  const v4: number[] = []
  for (let i = 4; i < nb; i++) v4.push(corrFlat(F[i], F[i - 4]))
  // a pair that cannot be compared (a silent bar) counts as neither exact nor varied
  o[`${name}_lag4_exact_share`] = v4.length ? share(v4.map((x) => x >= 0.95)) : NaN
  o[`${name}_lag4_varied_share`] = v4.length ? share(v4.map((x) => x >= 0.75 && x < 0.95)) : NaN
  const novel: boolean[] = []
  for (let i = 1; i < nb; i++) {
    const c = finite(Array.from({ length: i }, (_, j) => corrFlat(F[i], F[j])))
    novel.push(c.length ? Math.max(...c) < 0.8 : false)
  }
  o[`${name}_novel_bar_share`] = share(novel)
  const dif = v4.map((x, i) => (x < 0.9 ? i + 4 : -1)).filter((i) => i >= 0)
  o[`${name}_diff_in_4th_bar_share`] = dif.length ? share(dif.map((i) => i % 4 === 3)) : NaN
  return o
}

export type Ending = {
  /**
   * hard: the parts play up to the end and stop; ring: the last onsets are held notes left to sound;
   * fade: the last bars get quieter or thinner step by step. This rule is this package's own: the
   * study named the three kinds by ear and kept no rule for them.
   */
  type: 'hard' | 'ring' | 'fade'
  /** seconds: the last onset, the end of the last note, and the room left after the last onset */
  last_onset_s: number
  last_end_s: number
  tail_s: number
  /** how long the longest note still sounding after the last onset is, in bars */
  final_hold_bars: number
  /** the mean onset level of the last two bars over the median bar's */
  last2bars_level_rel: number
}

/** How a piece ends, read from its events. */
export function endingOf(built: Built, seconds: number): Ending {
  const rows = built.rows.filter((r) => r.t < seconds)
  const bar = built.bar
  if (!rows.length) return { type: 'hard', last_onset_s: 0, last_end_s: 0, tail_s: seconds, final_hold_bars: 0, last2bars_level_rel: NaN }
  const last = Math.max(...rows.map((r) => r.t))
  const end = Math.max(...rows.map((r) => r.t + r.d))
  const lastBar = Math.floor(last / bar + 1e-6)
  const hold = Math.max(...rows.filter((r) => r.t + r.d > last + 1e-3 && r.t >= last - bar).map((r) => r.t + r.d - Math.max(r.t, last))) / bar
  const level = (b: number) => sum(rows.filter((r) => r.bar === b).map((r) => r.g * r.vel))
  const bars = Array.from({ length: lastBar + 1 }, (_, b) => level(b))
  const med = median(bars.filter((x) => x > 0))
  const rel = bars.length >= 2 ? mean(bars.slice(-2)) / med : NaN
  // the onsets of the last two bars against the two before: a fade falls away, bar by bar
  const falls = bars.length >= 4 && bars.at(-1)! < bars.at(-2)! && bars.at(-2)! < bars.at(-3)! && bars.at(-1)! < 0.5 * med
  const onsetsLastBar = new Set(rows.filter((r) => r.bar === lastBar).map((r) => Math.round(r.t * 1000))).size
  const type = falls ? 'fade' : hold >= 0.5 && onsetsLastBar <= 2 ? 'ring' : 'hard'
  return { type, last_onset_s: last, last_end_s: end, tail_s: seconds - last, final_hold_bars: hold, last2bars_level_rel: rel }
}

export type StemAnalogues = {
  /** the audio study's names, measured on events (see the head of this file for how far to trust each) */
  measures: Measures
  /** the triad of each bar, as the study labels it from chroma */
  barChords: string[]
  /** per stem, the bars it plays in */
  active: Record<Stem, boolean[]>
  ending: Ending
}

/**
 * The audio study's measures from a piece's events: the first `win` seconds (60, the study's window),
 * whole bars only. Pure.
 */
export function stemAnalogues(piece: PieceEvents, built: Built = build(piece), win = 60): StemAnalogues {
  const bar = built.bar, beat = bar / 4
  const tEnd = Math.min(piece.seconds, win)
  const nb = Math.max(0, Math.min(Math.floor(tEnd / bar + 1e-6), built.nb))
  const rows = built.rows.filter((r) => r.bar < nb)
  const byStem = (k: Stem) => rows.filter((r) => stemOf(r) === k)
  const o: Measures = { bars: nb, bpm: 60 / beat }
  const ending = endingOf(built, piece.seconds)
  const active = { drums: [], bass: [], other: [] } as Record<Stem, boolean[]>
  if (!nb) return { measures: o, barChords: [], active, ending }

  // ---- the rhythm profile of each stem (the study's rhythm.py)
  const composite = new Array<number>(16).fill(0)
  for (const k of STEMS) {
    const O = onsetBars(byStem(k), bar, nb).map((row) => { const mx = Math.max(...row); return row.map((x) => x / (mx + 1e-9)) })
    const m = Array.from({ length: 16 }, (_, s) => mean(O.map((row) => row[s])))
    const tot = sum(m)
    const p = m.map((x) => x / tot)
    o[`${k}_q8_share`] = sum(p.filter((_, s) => s % 2 === 0))
    o[`${k}_odd16_share`] = sum(p.filter((_, s) => s % 2 === 1))
    o[`${k}_beat_share`] = sum(p.filter((_, s) => s % 4 === 0))
    o[`${k}_slot_entropy`] = tot > 0 ? -sum(p.map((x) => x * log2(x + 1e-12))) : NaN
    o[`${k}_pattern_consistency`] = nanMean(O.filter((row) => std0(row) > 0).map((row) => corrFlat(row, m)))
    for (let s = 0; s < 16; s++) composite[s] += mean(O.map((row) => (row[s] > 0.5 ? 1 : 0)))
  }
  // slots where some stem has a strong onset (over half its bar's loudest) in about a third of the bars
  o.composite_slots_used = composite.filter((c) => c > 0.3).length

  // ---- how wide the harmony is (the study's spread.py)
  // the notes of a stem: parts that double each other (the same pitch at the same instant) are one note
  const pitched = (k: Stem) => {
    const seen = new Map<string, GridRow>()
    for (const r of byStem(k)) {
      if (Number.isNaN(r.pitch)) continue
      const key = `${Math.round(r.t * 1000)}|${rint(r.pitch)}`
      const had = seen.get(key)
      if (!had || r.d > had.d) seen.set(key, r)
    }
    return sortBy([...seen.values()], (r) => r.t)
  }
  const oth = pitched('other'), bs = pitched('bass')
  if (oth.length >= 20) {
    const spans: number[] = [], counts: number[] = []
    const last = Math.min(win, Math.max(...oth.map((r) => r.t)))
    for (let i = 0; i * 0.1 < last; i++) {
      const t = i * 0.1
      const ps = oth.filter((r) => r.t <= t && r.t + r.d > t).map((r) => r.pitch)
      if (ps.length >= 2) { spans.push(Math.max(...ps) - Math.min(...ps)); counts.push(ps.length) }
    }
    o.other_simul_span_med = spans.length ? median(spans) : NaN
    o.other_simul_n_med = counts.length ? median(counts) : NaN
    o.other_p90_p10 = percentile(oth.map((r) => r.pitch), 90) - percentile(oth.map((r) => r.pitch), 10)
    o.bass_p90_p10 = bs.length > 10 ? percentile(bs.map((r) => r.pitch), 90) - percentile(bs.map((r) => r.pitch), 10) : NaN
  }

  // ---- stems on and off (a stem plays in a bar when it has an onset there or a note held a quarter into it)
  for (const k of STEMS) {
    const a = new Array<boolean>(nb).fill(false)
    for (const r of byStem(k)) {
      a[r.bar] = true
      for (let b = r.bar + 1; b < nb && r.t + r.d > b * bar + bar / 4; b++) a[b] = true
    }
    active[k] = a
  }
  const perBar = Array.from({ length: nb }, (_, b) => STEMS.filter((k) => active[k][b]).length)
  o.stems_active_mean = mean(perBar)
  o.stems_active_min = Math.min(...perBar)
  for (const k of ['drums', 'bass'] as Stem[]) {
    const first = active[k].indexOf(true)
    o[`${k}_entry_bar`] = first < 0 ? NaN : first + 1
    if (first >= 0) {
      const inner = active[k].slice(first)
      o[`${k}_dropouts_per_16bars`] = (inner.filter((x, i) => i > 0 && !x && inner[i - 1]).length / Math.max(1, inner.length)) * 16
      o[`${k}_off_share_after_entry`] = 1 - inner.filter(Boolean).length / inner.length
    }
  }

  // ---- repetition of the drum pattern and of the harmony, bar against bar
  const harm = rows.filter((r) => stemOf(r) !== 'drums')
  const C = chromaBars(harm, bar, nb)
  Object.assign(o, repetition(C.map((b) => b.flat()), 'harm'), repetition(onsetBars(byStem('drums'), bar, nb), 'drum'))

  // ---- harmony beat by beat: a chord per beat, a lone beat between two equal neighbours smoothed away
  const labs = C.flat().map(chordOf)
  const sm = [...labs]
  for (let i = 1; i < labs.length - 1; i++) if (labs[i] !== labs[i - 1] && labs[i] !== labs[i + 1] && labs[i - 1] === labs[i + 1]) sm[i] = labs[i - 1]
  o.harm_changes_per_bar = sm.filter((l, i) => i > 0 && l !== sm[i - 1]).length / nb
  o.harm_distinct_chords = new Set(sm.filter((l) => l !== 'N')).size
  const hb = Array.from({ length: Math.floor(sm.length / 4) }, (_, i) => sm.slice(i * 4, i * 4 + 4).join('|'))
  o.harm_loop_bars = NaN
  for (const L of [1, 2, 4, 8, 16]) {
    if (hb.length <= L + 2) break
    if (share(hb.slice(L).map((x, i) => x === hb[i])) >= 0.6) { o.harm_loop_bars = L; break }
  }
  // ---- harmony bar by bar: the triad of each bar, and how long a chord stays
  const barChords = C.map((b) => chordOf(Array.from({ length: 12 }, (_, k) => mean(b.map((v) => v[k])))))
  const runs: number[] = []
  let cur = 1
  for (let i = 1; i < nb; i++) {
    if (barChords[i] === barChords[i - 1]) cur++
    else { runs.push(cur); cur = 1 }
  }
  runs.push(cur)
  o.harm_bar_run_mean = mean(runs)
  o.harm_bar_changes_per_8bars = ((runs.length - 1) / nb) * 8
  o.harm_bar_distinct = new Set(barChords).size

  // ---- the bass notes against the bar, the beat and the kick
  const slotOf = (r: GridRow) => pmod(rint(((r.t - r.bar * bar) / bar) * 16), 16)
  if (bs.length >= 8) {
    const sig = Array.from({ length: nb }, (_, b) => {
      const x = bs.filter((r) => r.t >= b * bar - 0.03 && r.t < (b + 1) * bar - 0.03)
      return x.map((r) => `${pmod(rint(((r.t - b * bar) / bar) * 16), 16)}:${pmod(Math.trunc(r.pitch), 12)}`).sort()
    })
    const on = sig.map((s, b) => (s.length ? b : -1)).filter((b) => b >= 0)
    const pairs = on.filter((b) => b >= 4 && sig[b - 4].length)
    o.bass_notes_per_bar = bs.length / Math.max(1, on.length)
    o.bass_bar_eq_4back = on.length > 4 && pairs.length ? share(pairs.map((b) => sig[b].join() === sig[b - 4].join())) : NaN
    o.bass_bar_jacc_4back = on.length > 4 && pairs.length
      ? mean(pairs.map((b) => { const A = new Set(sig[b]), B = new Set(sig[b - 4]); return [...A].filter((x) => B.has(x)).length / new Set([...A, ...B]).size }))
      : NaN
    o.bass_bar_vocab = new Set(on.map((b) => sig[b].join())).size / Math.max(1, on.length)
    const s4 = bs.map((r) => slotOf(r) % 4)
    // the study has two measures called bass_odd16_share; in the producers' merged table the stem profile's
    // wins, so the one from the bass notes keeps its set's prefix
    o.a_bass_odd16_share = share(s4.map((s) => s % 2 === 1))
    o.bass_offbeat8_share = share(s4.map((s) => s === 2))
    const kt = sortBy(rows.filter((r) => r.role === 'kick' || drumClass(r.s) === 'kick'), (r) => r.t).map((r) => r.t)
    if (kt.length) {
      o.bass_on_kick_share = share(bs.map((r) => {
        const j = Math.min(Math.max(searchSorted(kt, r.t), 1), kt.length - 1)
        return Math.min(Math.abs(r.t - kt[(j - 1 + kt.length) % kt.length]), Math.abs(r.t - kt[j])) < 0.04
      }))
    }
    o.bass_pc_per_bar = mean(on.map((b) => new Set(sig[b].map((x) => x.split(':')[1])).size))
  }

  // ---- the top line: the highest note at or above middle C in each 16th
  const high = oth.filter((r) => r.pitch >= 60)
  if (high.length >= 16) {
    const top = new Map<number, number>()
    for (const r of high) {
      const s = rint((r.t / beat) * 4)
      top.set(s, Math.max(top.get(s) ?? -Infinity, r.pitch))
    }
    const s16 = uniqueSorted([...top.keys()])
    const p = s16.map((s) => top.get(s)!)
    const iv = p.slice(1).map((x, i) => Math.abs(x - p[i]))
    o.top_notes_per_bar = p.length / nb
    o.top_repeat_share = share(iv.map((x) => x === 0))
    o.top_step_share = share(iv.map((x) => x >= 1 && x <= 2))
    o.top_leap_share = share(iv.map((x) => x >= 5))
    o.top_odd16_share = share(s16.map((s) => pmod(s, 2) === 1))
    const blocks = Array.from({ length: Math.floor(nb / 4) }, (_, i) => new Set(s16.filter((s) => Math.floor(s / 64) === i).map((s) => pmod(top.get(s)!, 12))).size)
    o.top_pc_per_4bars = blocks.length ? mean(blocks) : NaN
  }
  return { measures: o, barChords, active, ending }
}
