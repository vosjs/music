// The arrangement of a piece, measured from its exact events: which parts play in which bars (the layer
// map), how often the layers change, how much each part repeats itself, the harmony's pace, the rhythm
// and register of each role, the voicings and the lead line.
//
// 1 cycle = 1 bar of 4/4, and a bar has 16 slots. A "musical part" is a `$:` part, or several that are
// one layered instrument (arrangement-load.ts), that is not an effect and plays in at least two bars.
// Every number keeps the name it has in the study it comes from, so that a piece can be laid beside a
// reference measured the same way. These are advice: nothing here passes or fails a piece.

import {
  clusters, decimalRound, floorDiv, groupBy, groupQuantile, kahanMean, mean, median, pmod, rint, roundTo, seriesQuantile, share, sortBy, sortByQuick, std, sum, uniqueSorted,
} from './arrangement-np.ts'
import { classify, mergeParts, partTable, type ArrRole, type PieceEvents, type Row } from './arrangement-load.ts'

const PITCHED = new Set<ArrRole>(['bass', 'chords', 'pad', 'lead', 'arp'])
/** the order a layer map lists roles in: drums first, the lead last */
export const ROLE_ORDER: ArrRole[] = ['kick', 'snare', 'hat', 'perc', 'drums', 'bass', 'chords', 'pad', 'arp', 'lead', 'fx']

/** a row with its place on the grid */
export type GridRow = Row & { role: ArrRole; mp: number; bar: number; pos16: number; slot: number; dev_ms: number }
/** the events of a piece on the bar grid, with the role and the layer of every part */
export type Built = {
  rows: GridRow[]
  /** seconds in a bar */
  bar: number
  /** bars in the piece */
  nb: number
  roles: Map<number, ArrRole>
  /** part -> the part standing for its layer */
  rep: Map<number, number>
}
/** one line of the layer map */
export type Layer = { part: number; role: ArrRole; musical: boolean; parts: number[]; active: boolean[] }
/** the measures of one piece; a measure that could not be taken is NaN or absent */
export type Measures = Record<string, number>
export type ExactArrangement = {
  measures: Measures
  /** the layer map: one line per layer, first bar to last bar that any musical part plays */
  layers: Layer[]
  /** the layer map as text: `role part ##..##` */
  layerMap: string
  /** the first bar counted (0-based) and the bar after the last */
  firstBar: number
  endBar: number
  built: Built
}

/** The events of a piece put on the bar grid, each part given its role and its layer. */
export function build(piece: PieceEvents): Built {
  const bar = 1 / piece.cps
  const table = partTable(piece).filter((r) => r.t > -bar / 32)
  for (const r of table) if (r.t < 0) r.t = 0
  const roles = classify(piece, table, bar)
  const rep = mergeParts(table, roles)
  const rows: GridRow[] = table.map((r) => {
    const b = Math.floor(r.t / bar + 1e-6)
    const pos16 = (r.t / bar - b) * 16
    return { ...r, role: roles.get(r.k)!, mp: rep.get(r.k)!, bar: b, pos16, slot: Math.min(15, Math.max(0, rint(pos16))), dev_ms: ((pos16 - rint(pos16)) / 16) * bar * 1000 }
  })
  const nb = rows.length ? Math.min(Math.max(...rows.map((r) => r.bar)) + 1, Math.ceil(piece.seconds / bar)) : 0
  return { rows, bar, nb, roles, rep }
}

/** Per layer, the bars it is active in: an onset in the bar, or a note still sounding a quarter of the way into it. */
export function activity(rows: GridRow[], bar: number, nb: number): Map<number, boolean[]> {
  const act = new Map<number, boolean[]>()
  for (const [mp, g] of groupBy(rows, (r) => r.mp)) {
    const a = new Array<boolean>(nb).fill(false)
    for (const r of g) {
      const b0 = floorDiv(r.t, bar)
      if (b0 < nb) a[b0] = true
      const e = r.t + r.d
      for (let b = b0 + 1; b < nb && e > b * bar + bar / 4; b++) a[b] = true
    }
    act.set(mp, a)
  }
  return act
}

const pInt = (p: number) => (Number.isNaN(p) ? -1 : rint(p))
const sortKeys = (xs: string[]) => [...xs].sort()
/** what a part plays in a bar: its (slot, pitch) pairs */
const barSig = (g: GridRow[], b: number) => g.filter((r) => r.bar === b).map((r) => `${String(r.slot).padStart(2, '0')}:${pInt(r.pitch)}`).sort()
const jacc = (a: string[], b: string[]) => {
  const A = new Set(a), B = new Set(b)
  return [...A].filter((x) => B.has(x)).length / Math.max(1, new Set([...A, ...B]).size)
}
const dropDup = <T,>(rows: T[], key: (r: T) => string): T[] => {
  const seen = new Set<string>()
  return rows.filter((r) => (seen.has(key(r)) ? false : (seen.add(key(r)), true)))
}
const firstTrue = (xs: boolean[]) => Math.max(0, xs.indexOf(true))

/** The chord in every half bar: the pitch classes sounding in the chord and pad parts, and the root the bass plays. */
function chordSeq(rows: GridRow[], bar: number, nb: number): { pcs: number[]; root: number }[] {
  const h = rows.filter((r) => r.role === 'chords' || r.role === 'pad')
  const bs = rows.filter((r) => r.role === 'bass')
  const span = bar / 2
  const seq: { pcs: number[]; root: number }[] = []
  for (let i = 0; i < nb * 2; i++) {
    const t0 = i * span, t1 = (i + 1) * span
    const x = h.filter((r) => r.t < t1 - 1e-3 && r.t + r.d > t0 + span * 0.3 && !Number.isNaN(r.pitch))
    const pcs = uniqueSorted(x.map((r) => pmod(rint(r.pitch), 12)))
    const y = sortByQuick(bs.filter((r) => r.t < t1 - 1e-3 && r.t + r.d > t0 + 1e-3), (r) => r.t).filter((r) => !Number.isNaN(r.pitch))
    seq.push({ pcs, root: y.length ? pmod(rint(y[0].pitch), 12) : -1 })
  }
  return seq
}

/** The lead line as one voice (the top note of every onset), and what it does. */
function melodyMeasures(lead: GridRow[], bar: number): Measures {
  const all = sortByQuick(lead.filter((r) => !Number.isNaN(r.pitch)), (r) => r.t)
  if (all.length < 8) return {}
  // the top note of each onset (onsets chained within 30 ms)
  const g = clusters(all, (r) => r.t, 0.03).map((c) => c.reduce((best, r) => (r.pitch > best.pitch ? r : best)))
  const p = g.map((r) => r.pitch), t = g.map((r) => r.t), d = g.map((r) => r.d)
  const n = g.length
  const iv = p.slice(1).map((x, i) => x - p[i])
  const dt = t.slice(1).map((x, i) => x - t[i])
  const beat = bar / 4
  // phrases end at a silence of a beat or more
  const ends = dt.map((x, i) => (x - d[i] >= beat * 0.99 ? i : -1)).filter((i) => i >= 0)
  const starts = [0, ...ends.map((i) => i + 1)], stops = [...ends, n - 1]
  const plen = starts.map((s0, i) => (t[stops[i]] + d[stops[i]] - t[s0]) / beat)
  const pnotes = starts.map((s0, i) => stops[i] - s0 + 1)
  const bars = uniqueSorted(g.map((r) => r.bar))
  // 2-bar cells from every bar the lead plays in: repeated exactly, transposed, or in rhythm only
  const sigs = bars.map((b) => {
    const x = g.filter((r) => r.bar >= b && r.bar < b + 2)
    return { sl: x.map((r) => rint((r.t / bar - b) * 16)), pp: x.map((r) => rint(r.pitch)) }
  })
  let ex = 0, tr = 0, rh = 0
  const seen: { sl: number[]; pp: number[] }[] = []
  const same = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i])
  for (const { sl, pp } of sigs) {
    if (!sl.length) continue
    const e = seen.some((s) => same(s.sl, sl) && same(s.pp, pp))
    const tt = seen.some((s) => same(s.sl, sl) && s.pp.length === pp.length && pp.length > 0 && new Set(pp.map((x, i) => x - s.pp[i])).size === 1)
    const r = seen.some((s) => same(s.sl, sl))
    if (e) ex++
    if (tt && !e) tr++
    if (r) rh++
    seen.push({ sl, pp })
  }
  const n2 = Math.max(1, sigs.filter((s) => s.sl.length).length)
  const slots = t.map((x) => pmod(rint((x / bar - Math.floor(x / bar + 1e-6)) * 16), 16))
  const sounding = d.map((x, i) => Math.min(x, i < n - 1 ? dt[i] : d[n - 1]))
  return {
    mel_notes_per_bar: n / Math.max(1, bars.length),
    mel_range: Math.max(...p) - Math.min(...p),
    mel_distinct_pitches: new Set(p.map(rint)).size,
    mel_step_share: share(iv.map((x) => Math.abs(x) <= 2)),
    mel_leap_share: share(iv.map((x) => Math.abs(x) >= 5)),
    mel_repeat_share: share(iv.map((x) => x === 0)),
    mel_phrase_beats_med: median(plen),
    mel_phrase_notes_med: median(pnotes),
    mel_n_phrases: plen.length,
    mel_rest_share: 1 - sum(sounding) / (t[n - 1] + d[n - 1] - t[0]),
    mel_2bar_exact_repeat: ex / n2,
    mel_2bar_transposed_repeat: tr / n2,
    mel_2bar_rhythm_repeat: rh / n2,
    mel_odd16_share: share(slots.map((s) => s % 2 === 1)),
    mel_offbeat8_share: share(slots.map((s) => s % 4 === 2)),
    mel_dur_cv: std(d) / mean(d),
  }
}

/**
 * The arrangement measures of a piece from its exact events. Pure: it reads `piece` and nothing else.
 * A piece with no musical part gives `{ bars: 0 }` and an empty map.
 */
export function exactArrangement(piece: PieceEvents): ExactArrangement {
  const built = build(piece)
  const { rows, bar, nb, roles } = built
  const actAll = activity(rows, bar, nb)
  const layerKeys = [...actAll.keys()]
  const count = (a: boolean[]) => a.filter(Boolean).length
  const mps = layerKeys.filter((mp) => roles.get(mp) !== 'fx' && count(actAll.get(mp)!) >= 2).sort((a, b) => a - b)
  const isMp = new Set(mps)
  const fxp = layerKeys.filter((mp) => !isMp.has(mp))
  const full = mps.map((mp) => actAll.get(mp)!)
  const partsAll = Array.from({ length: nb }, (_, b) => full.filter((a) => a[b]).length)
  const nz = partsAll.map((x, b) => (x > 0 ? b : -1)).filter((b) => b >= 0)
  const out: Measures = {}
  if (!nz.length) return { measures: { bpm: piece.cps * 240, bars: 0, seconds: 0, n_musical_parts: 0, n_fx_parts: fxp.length }, layers: [], layerMap: '', firstBar: 0, endBar: 0, built }
  // count from the first bar any musical part plays to the last (a count-in or a tail is left out)
  const b0 = nz[0], b1 = nz[nz.length - 1] + 1
  const M = full.map((a) => a.slice(b0, b1))
  const nparts = partsAll.slice(b0, b1)
  const NB = b1 - b0
  const maxParts = Math.max(...nparts)
  out.bpm = piece.cps * 240
  out.bars = NB
  out.seconds = NB * bar
  out.n_musical_parts = mps.length
  out.n_fx_parts = fxp.length
  out.parts_per_bar_mean = sum(nparts) / NB
  out.parts_per_bar_max = maxParts
  out.parts_per_bar_min = Math.min(...nparts)

  // layer changes: parts entering and leaving at each bar line
  const ent: number[] = [], ext: number[] = []
  for (let i = 1; i < NB; i++) {
    ent.push(M.filter((a) => a[i] && !a[i - 1]).length)
    ext.push(M.filter((a) => !a[i] && a[i - 1]).length)
  }
  const chgAt = ent.map((e, i) => (e + ext[i] > 0 ? i + 1 : -1)).filter((i) => i >= 0)
  const nEnt = sum(ent), nExt = sum(ext)
  out.layer_change_bars = chgAt.length
  out.layer_changes_per_8bars = (chgAt.length / NB) * 8
  out.entries = nEnt
  out.exits = nExt
  out.exit_share = nExt / Math.max(1, nEnt + nExt)
  out.change_on_4bar_share = chgAt.length ? share(chgAt.map((i) => i % 4 === 0)) : NaN
  out.change_on_8bar_share = chgAt.length ? share(chgAt.map((i) => i % 8 === 0)) : NaN
  out.mean_parts_changed_per_change = chgAt.length ? mean(chgAt.map((i) => ent[i - 1] + ext[i - 1])) : 0
  const col = (i: number) => M.map((a) => (a[i] ? '#' : '.')).join('')
  out.distinct_layer_sets = new Set(Array.from({ length: NB }, (_, i) => col(i))).size
  const cover = M.map((a) => count(a) / NB)
  out.share_parts_always_on = share(cover.map((c) => c >= 0.9))
  out.part_coverage_med = median(cover)
  // runs of bars with the same set of layers
  const runs: number[] = []
  let cur = 1
  for (let i = 1; i < NB; i++) {
    if (col(i) === col(i - 1)) cur++
    else { runs.push(cur); cur = 1 }
  }
  runs.push(cur)
  out.n_layer_runs = runs.length
  out.layer_run_len_med = median(runs)
  out.first_bar_parts = nparts[0]
  out.bars_to_max_parts = firstTrue(nparts.map((x) => x >= maxParts))
  out.bars_to_full_share = firstTrue(nparts.map((x) => x >= 0.75 * maxParts)) / NB
  out.last_bar_parts_rel = nparts[NB - 1] / maxParts
  const isFx = new Set(fxp)
  out.fx_events_per_8bars = (new Set(rows.filter((r) => isFx.has(r.mp)).map((r) => `${r.mp}|${r.bar}`)).size / NB) * 8

  // how much each part repeats itself, bar against bar
  const rep1: boolean[] = [], rep4: boolean[] = [], nearVar: boolean[] = [], varEnd: boolean[] = []
  const vocab: number[] = []
  for (const mp of mps) {
    const g = rows.filter((r) => r.mp === mp)
    const a = actAll.get(mp)!
    const barsOn: number[] = []
    for (let b = b0; b < b1; b++) if (a[b] && g.some((r) => r.bar === b)) barsOn.push(b)
    if (barsOn.length < 4) continue
    const sig = new Map(barsOn.map((b) => [b, barSig(g, b)]))
    const key = (b: number) => sig.get(b)!.join(' ')
    for (const b of barsOn) {
      if (sig.has(b - 1)) rep1.push(key(b) === key(b - 1))
      if (sig.has(b - 4)) {
        rep4.push(key(b) === key(b - 4))
        const j = jacc(sig.get(b)!, sig.get(b - 4)!)
        nearVar.push(j >= 0.6 && j < 1)
        // where a bar differs from the bar 4 earlier: is it the 4th bar of its phrase
        if (key(b) !== key(b - 4)) varEnd.push((b - b0) % 4 === 3)
      }
    }
    vocab.push(new Set(barsOn.map(key)).size / barsOn.length)
  }
  out.part_bar_eq_prev = share(rep1)
  out.part_bar_eq_4back = share(rep4)
  out.part_bar_near_var_4back = share(nearVar)
  out.part_bar_vocab = median(vocab)
  out.var_in_4th_bar_share = share(varEnd)
  // the whole texture, bar against bar
  const musical = rows.filter((r) => isMp.has(r.mp))
  const tex = new Map<number, string>()
  for (let b = b0; b < b1; b++) tex.set(b, sortKeys(musical.filter((r) => r.bar === b).map((r) => `${String(r.mp).padStart(4, '0')}:${String(r.slot).padStart(2, '0')}:${pInt(r.pitch)}`)).join(' '))
  const tx4: boolean[] = []
  for (let b = b0 + 4; b < b1; b++) tx4.push(tex.get(b) === tex.get(b - 4))
  out.texture_eq_4back = share(tx4)
  out.texture_novel_bar_share = new Set(tex.values()).size / NB

  // rhythm by role
  for (const role of ['kick', 'snare', 'bass', 'chords', 'lead'] as ArrRole[]) {
    const g = dropDup(musical.filter((r) => r.role === role), (r) => `${r.mp}|${r.t}`)
    if (g.length < 8) continue
    const cells = new Map<string, Set<number>>()
    for (const r of g) {
      const k = `${r.mp}|${r.bar}`
      if (!cells.has(k)) cells.set(k, new Set())
      cells.get(k)!.add(r.slot)
    }
    out[`${role}_odd16_share`] = share(g.map((r) => r.slot % 2 === 1))
    out[`${role}_onbeat_share`] = share(g.map((r) => r.slot % 4 === 0))
    out[`${role}_onsets_per_bar`] = g.length / Math.max(1, new Set(g.map((r) => r.bar)).size) / Math.max(1, new Set(g.map((r) => r.mp)).size)
    out[`${role}_distinct_slotsets_per_bar`] = new Set([...cells.values()].map((s) => [...s].sort((a, b) => a - b).join(','))).size / Math.max(1, cells.size)
    const v = g.map((r) => r.vel * r.g)
    out[`${role}_vel_cv`] = mean(v) > 0 ? std(v) / mean(v) : NaN
    out[`${role}_vel_levels`] = new Set(g.map((r) => rint(r.vel * 100))).size
    // timing spread: each onset's distance from its slot, less the usual distance of that slot (swing is not jitter)
    const slotMean = new Map(groupBy(g, (r) => r.slot).map(([s, x]) => [s, kahanMean(x.map((r) => r.dev_ms))]))
    out[`${role}_timing_jitter_ms`] = std(g.map((r) => r.dev_ms - slotMean.get(r.slot)!))
  }
  // interlock: bass onsets that fall on a kick, chord onsets that fall on a bass note (times to 10 ms)
  const kick = new Set(rows.filter((r) => r.role === 'kick').map((r) => roundTo(r.t, 2)))
  const bs = dropDup(rows.filter((r) => r.role === 'bass'), (r) => String(r.t))
  if (bs.length && kick.size) out.bass_on_kick_share = share(bs.map((r) => kick.has(decimalRound(r.t, 2))))
  const ch = dropDup(rows.filter((r) => r.role === 'chords'), (r) => String(r.t))
  if (ch.length && bs.length) {
    const bset = new Set(bs.map((r) => roundTo(r.t, 2)))
    out.chord_on_bass_share = share(ch.map((r) => bset.has(decimalRound(r.t, 2))))
  }
  const pit = musical.filter((r) => PITCHED.has(r.role))
  const slotsUsed = groupBy(pit, (r) => r.bar).map(([, x]) => new Set(x.map((r) => r.slot)).size)
  out.pitched_slots_per_bar = slotsUsed.length ? sum(slotsUsed) / slotsUsed.length : NaN

  // register
  for (const role of ['bass', 'chords', 'pad', 'lead', 'arp'] as ArrRole[]) {
    let g = sortByQuick(musical.filter((r) => r.role === role && !Number.isNaN(r.pitch)), (r) => r.t)
    // the bass is its lowest note at every onset
    if (g.length && role === 'bass') g = clusters(g, (r) => r.t, 0.03).map((c) => c.reduce((best, r) => (r.pitch < best.pitch ? r : best)))
    if (!g.length) continue
    const p = g.map((r) => r.pitch)
    out[`${role}_pitch_med`] = median(p)
    out[`${role}_pitch_span`] = seriesQuantile(p, 0.95) - seriesQuantile(p, 0.05)
  }
  const allp = pit.filter((r) => !Number.isNaN(r.pitch))
  if (allp.length) out.texture_span = seriesQuantile(allp.map((r) => r.pitch), 0.98) - seriesQuantile(allp.map((r) => r.pitch), 0.02)
  // does the register move between 4-bar blocks (parts above the bass)
  const blocks = groupBy(allp.filter((r) => r.role !== 'bass'), (r) => Math.floor(r.bar / 4)).map(([, x]) => x.map((r) => r.pitch))
  const blk = blocks.map((x) => median(x)), top = blocks.map((x) => groupQuantile(x, 0.95))
  out.register_block_range = blk.length > 1 ? Math.max(...blk) - Math.min(...blk) : NaN
  out.top_register_block_range = top.length > 1 ? Math.max(...top) - Math.min(...top) : NaN
  // density: onsets per bar
  const perBar = new Map(groupBy(dropDup(musical, (r) => `${r.mp}|${r.t}`), (r) => r.bar).map(([b, x]) => [b, x.length]))
  const dens = Array.from({ length: NB }, (_, i) => perBar.get(b0 + i) ?? 0)
  out.density_cv_bars = std(dens) / Math.max(1e-9, mean(dens))
  out.density_max_over_med = Math.max(...dens) / Math.max(1, median(dens))

  // harmony, at half-bar resolution
  const seq = chordSeq(rows, bar, nb).slice(b0 * 2, b1 * 2)
  const lab = seq.filter((x) => x.pcs.length || x.root >= 0).map((x) => `${x.pcs.join(',')}/${x.root}`)
  if (lab.length >= 4) {
    let changes = 0
    for (let i = 1; i < lab.length; i++) if (lab[i] !== lab[i - 1]) changes++
    out.harm_changes_per_bar = changes / (lab.length / 2)
    out.harm_distinct_roots = new Set(seq.filter((x) => x.pcs.length || x.root >= 0).map((x) => x.root).filter((r) => r >= 0)).size
    out.harm_distinct_sets = new Set(lab).size
    // the loop: the shortest length at which 80 % of half bars equal the one that far back
    let L = NaN
    for (const Lb of [1, 2, 4, 8, 16]) {
      const k = 2 * Lb
      if (lab.length <= k + 2) break
      const eq: boolean[] = []
      for (let i = k; i < lab.length; i++) eq.push(lab[i] === lab[i - k])
      if (share(eq) >= 0.8) { L = Lb; break }
    }
    out.harm_loop_bars = L
    const sizes = seq.filter((x) => x.pcs.length).map((x) => x.pcs.length)
    out.harm_pcs_mean = sizes.length ? mean(sizes) : NaN
  }
  // voicing movement in the largest chord or pad part
  const chp = musical.filter((r) => (r.role === 'chords' || r.role === 'pad') && !Number.isNaN(r.pitch))
  if (chp.length) {
    const main = largest(chp)
    const evs = groupBy(chp.filter((r) => r.mp === main), (r) => roundTo(r.t, 2)).filter(([, x]) => x.length >= 3).map(([, x]) => x.map((r) => r.pitch).sort((a, b) => a - b))
    const mv: number[] = [], topMv: number[] = []
    let same = 0, nchg = 0
    let prev: number[] | undefined
    for (const v of evs) {
      if (prev && (v.length !== prev.length || v.some((x, i) => x !== prev![i]))) {
        nchg++
        if (v.length === prev.length) mv.push(mean(v.map((x, i) => Math.abs(x - prev![i]))))
        topMv.push(Math.abs(v[v.length - 1] - prev[prev.length - 1]))
        const P = new Set(prev), V = new Set(v)
        same += [...V].filter((x) => P.has(x)).length / V.size
      }
      prev = v
    }
    out.voicing_move_mean = mv.length ? mean(mv) : NaN
    out.voicing_top_move_mean = topMv.length ? mean(topMv) : NaN
    out.voicing_common_tone_share = same / Math.max(1, nchg)
    out.voicing_size_med = evs.length ? median(evs.map((v) => v.length)) : NaN
    out.voicing_distinct = new Set(evs.map((v) => v.join(','))).size
  }
  // the lead: the lead part with the most events
  const leads = musical.filter((r) => r.role === 'lead')
  if (leads.length) {
    const main = largest(leads)
    out.lead_bar_cover = count(actAll.get(main)!.slice(b0, b1)) / NB
    Object.assign(out, melodyMeasures(leads.filter((r) => r.mp === main), bar))
  }
  // the three numbers the producers take off the layer map
  const flips = M.map((a) => a.slice(1).filter((x, i) => x !== a[i]).length)
  out.toggles_per_part = mps.length ? sum(flips) / mps.length : NaN
  let reent = 0
  for (const a of M) for (let i = 1; i < NB; i++) if (a[i] && !a[i - 1] && a.slice(0, i).some(Boolean)) reent++
  out.reentries_per_8bars = (reent / NB) * 8
  out.largest_entry_bar_share = Math.max(Math.max(0, ...ent), nparts[0]) / Math.max(1, nEnt + nparts[0])

  const order = (mp: number) => (ROLE_ORDER.indexOf(roles.get(mp)!) >= 0 ? ROLE_ORDER.indexOf(roles.get(mp)!) : 99)
  const layers: Layer[] = [...layerKeys].sort((a, b) => order(a) - order(b) || a - b).map((mp) => ({
    part: mp, role: roles.get(mp)!, musical: isMp.has(mp), parts: [...built.rep.entries()].filter(([, r]) => r === mp).map(([k]) => k), active: actAll.get(mp)!.slice(b0, b1),
  }))
  const layerMap = layers.map((l) => `  ${l.role.padEnd(6)} ${String(l.part).padStart(2)} ${l.active.map((a) => (a ? '#' : '.')).join('')}`).join('\n')
  return { measures: out, layers, layerMap, firstBar: b0, endBar: b1, built }
}

/** the layer with the most rows (the lowest part number on a tie) */
function largest(rows: GridRow[]): number {
  const g = groupBy(rows, (r) => r.mp)
  let best = g[0]
  for (const x of g) if (x[1].length > best[1].length) best = x
  return best[0]
}

/**
 * Bar conditionals in a piece's code (`b === 18`, `b % 2`, `bar === 3`, `b >= 12`): a count of per-bar
 * exceptions written into part definitions. A piece arranged in blocks has about none.
 */
export function perBarConditionals(code: string): number {
  return (code.match(/\bb\s*===|\bb\s*%|\bbar\s*===|\bb\s*[<>]=?\s*\d/g) ?? []).length
}
