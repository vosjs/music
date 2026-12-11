// The arrangement measures on a small piece written for them, the arithmetic they stand on, the targets
// table, and a piece laid beside a reference card. (That the measures equal the study's own numbers on
// real pieces is test/arrangement.test.ts.)
import assert from 'node:assert/strict'
import { test } from 'vitest'
import { argsortQuick, decimalRound, fma, log10, log2, median, percentile, quantile, rint, sortByQuick, std, stdSample, sum } from './arrangement-np.ts'
import {
  ARRANGEMENT_TARGETS, arrangementOf, checkArrangement, compareToReference, formatArrangementReport, measureOf, summarizeMeasures, targetsFrom,
} from './index.ts'

test('arithmetic: rounding, sums and quantiles as the study takes them', () => {
  // half to even
  assert.deepEqual([0.5, 1.5, 2.5, -0.5, 2.4, 2.6].map(rint), [0, 2, 2, -0, 2, 3])
  // the decimal value of the double decides, not the digits it prints as
  assert.equal(decimalRound(2.675, 2), 2.67)
  assert.equal(decimalRound(0.125, 2), 0.12)
  assert.equal(decimalRound(1.005, 2), 1.0)
  // ten 0.1s summed in blocks are 1 exactly; summed one after another they are not
  assert.equal(sum(new Array(10).fill(0.1)), 1)
  const a = [3, 1, 2, 1, 5, 2]
  assert.equal(percentile(a, 90), 4)
  assert.equal(quantile(a, 0.25), 1.25)
  assert.equal(median(a), 2)
  assert.equal(std(a), 1.3743685418725535)
  assert.equal(stdSample(a), 1.505545305418162)
})

test('arithmetic: logarithms are the nearest double, whatever engine runs them', () => {
  assert.equal(log10(0.255), -0.5934598195660449) // one bit from what some C libraries answer
  assert.equal(log10(0.34), -0.46852108295774486)
  assert.equal(log10(1e-6), -6)
  assert.equal(log10(100), 2)
  assert.equal(log2(1 / 3), -1.5849625007211563)
  assert.equal(log2(0.3125), -1.6780719051126376)
  assert.equal(log2(8), 3)
})

test('arithmetic: a fused multiply-add rounds once', () => {
  assert.equal(fma(0.1, 10, -1), 5.551115123125783e-17) // 0.1 * 10 - 1 is 0 when the product is rounded first
  assert.equal(0.1 * 10 - 1, 0)
  assert.equal(fma(2, 3, 4), 10)
  assert.equal(fma(1.5, -2, 3), 0)
})

test('arithmetic: an unstable sort keeps the order of ties the study got', () => {
  // 17 rows is the first size that is partitioned, so equal keys come back out of order
  const v = [0, 0.25, 0, 0, 0.75, 0.5, 0.25, 0.5, 0.75, 0.25, 0.5, 0.5, 0.25, 0.5, 0.5, 0.75, 0]
  assert.deepEqual(argsortQuick(v), [0, 3, 16, 2, 1, 6, 9, 12, 5, 7, 10, 11, 13, 14, 4, 15, 8])
  // 16 rows and under are an insertion sort, which is stable
  assert.deepEqual(argsortQuick(v.slice(0, 16)), [0, 2, 3, 1, 6, 9, 12, 5, 7, 10, 11, 13, 14, 4, 8, 15])
  const rows = [{ t: 2, i: 0 }, { t: NaN, i: 1 }, { t: 1, i: 2 }, { t: 2, i: 3 }]
  assert.deepEqual(sortByQuick(rows, (r) => r.t).map((r) => r.i), [2, 0, 3, 1])
  assert.deepEqual(sortByQuick(rows, (r) => r.t, false).map((r) => r.i), [0, 3, 2, 1])
})

// 16 bars at 120 BPM: a chord every two bars (Am F C G, twice), a bass on the root, four on the floor,
// a backbeat, 8th hats, and a tune that plays bars 5 to 8 and 13 to 16
const PIECE = `setcpm(30)
const kick = s("bd*4").gain(0.9)
const bass = note("<a1 a1 f1 f1 c2 c2 g1 g1>").s("sawtooth").lpf(400)
$: kick
$: s("~ sd ~ sd")
$: s("hh*8").gain("0.6 0.4")
$: bass
$: note("<[a3,c4,e4] [a3,c4,e4] [f3,a3,c4] [f3,a3,c4] [c4,e4,g4] [c4,e4,g4] [g3,b3,d4] [g3,b3,d4]>").s("piano")
$: note("<~ ~ ~ ~ [e5 d5 c5 a4] [c5 ~ e5 ~] [g5 e5 d5 c5] [d5 ~ b4 ~]>").s("flute")
`

test('roles, the layer map and the chord of every bar', () => {
  const a = arrangementOf(PIECE, 32)
  assert.equal(a.bpm, 120)
  assert.equal(a.bars, 16)
  assert.deepEqual(a.parts.map((p) => p.role), ['kick', 'snare', 'hat', 'bass', 'chords', 'lead'])
  assert.deepEqual(a.parts.map((p) => p.lane), ['kick', 'snare', 'hat', 'bass', 'pad', 'lead'])
  assert.deepEqual(a.parts.map((p) => [p.firstBar, p.lastBar]).at(-1), [5, 16])
  assert.equal(a.layerMap, [
    '  kick    0 ################',
    '  snare   1 ################',
    '  hat     2 ################',
    '  bass    3 ################',
    '  chords  4 ################',
    '  lead    5 ....####....####',
  ].join('\n'))
  assert.equal(a.barChords.join(' '), '9min 9min 5maj 5maj 0maj 0maj 7maj 7maj 9min 9min 5maj 5maj 0maj 0maj 7maj 7maj')
  assert.equal(a.ending.type, 'hard')
})

test('the measures of the written piece', () => {
  const a = arrangementOf(PIECE, 32)
  // exact events: the tune comes in twice and leaves once inside the piece
  assert.equal(a.exact.n_musical_parts, 6)
  assert.equal(a.exact.entries, 2)
  assert.equal(a.exact.exits, 1)
  assert.equal(a.exact.toggles_per_part, 0.5)
  assert.equal(a.exact.reentries_per_8bars, 0.5)
  assert.equal(a.exact.largest_entry_bar_share, 5 / 7) // five parts start the piece together, of seven entries
  assert.equal(a.exact.distinct_layer_sets, 2)
  assert.equal(a.exact.layer_run_len_med, 4)
  assert.equal(a.exact.harm_distinct_roots, 4)
  assert.equal(a.exact.harm_loop_bars, 8)
  assert.equal(a.exact.bass_on_kick_share, 1)
  assert.equal(a.exact.lead_bar_cover, 0.5)
  // the audio study's names, from events
  assert.equal(a.stems.harm_bar_run_mean, 2)
  assert.equal(a.stems.harm_bar_changes_per_8bars, 3.5)
  assert.equal(a.stems.harm_bar_distinct, 4)
  assert.equal(a.stems.stems_active_min, 3)
  assert.equal(a.stems.drums_entry_bar, 1)
  assert.equal(a.stems.composite_slots_used, 4)
  // the lanes
  assert.equal(a.rhythm.kick_hits_per_bar, 4)
  assert.equal(a.rhythm.kick_frac_on_beat, 1)
  assert.equal(a.rhythm.hat_frac_offbeat8, 0.5)
  assert.equal(a.rhythm.kick_with_bass_frac, 0.25)
  assert.equal(a.rhythm.hr_on_downbeat, 1)
  assert.equal(a.rhythm.hr_changes_per_bar, 7 / 16)
  assert.equal(a.code.code_per_bar_conditionals, 0)
})

test('a name is looked up as the producers write it', () => {
  const a = arrangementOf(PIECE, 32)
  // two different measures share a name: the bare one is the audio study's, x_ the exact one
  assert.deepEqual(measureOf(a, 'harm_changes_per_bar'), { value: a.stems.harm_changes_per_bar, set: 'stems' })
  assert.deepEqual(measureOf(a, 'x_harm_changes_per_bar'), { value: 7 / 16, set: 'exact' })
  assert.deepEqual(measureOf(a, 'harm_changes_per_bar', ['exact', 'stems']), { value: 7 / 16, set: 'exact' })
  assert.deepEqual(measureOf(a, 'kick_with_bass_frac'), { value: 0.25, set: 'rhythm' })
  assert.deepEqual(measureOf(a, 'g_kick_with_bass_frac'), { value: 0.25, set: 'rhythm' })
  assert.deepEqual(measureOf(a, 'r_drums_beat_share'), { value: a.stems.drums_beat_share, set: 'stems' })
  assert.equal(measureOf(a, 'a_bass_odd16_share')?.set, 'stems')
  assert.equal(measureOf(a, 'mix_block_range'), undefined)
})

test('the report: rows beside the targets, advice only', () => {
  const r = checkArrangement('synthetic', PIECE, 32)
  assert.equal(r.rows.length, ARRANGEMENT_TARGETS.length)
  const row = (item: string) => r.rows.find((x) => x.item === item)!
  assert.equal(row('harm_bar_run_mean').result, 'PASS')
  assert.equal(row('harm_bar_run_mean').measured, '2 bars')
  assert.match(row('harm_bar_run_mean').source, /^stock, audio: /)
  assert.equal(row('x_toggles_per_part').result, 'PASS')
  assert.equal(row('x_bass_on_kick_share').result, 'FAIL')
  assert.match(row('x_bass_on_kick_share').reason, /over the bound by 0.50/)
  // a target measured from audio that does not carry over to events is never a pass or a fail
  assert.equal(row('drums_beat_share').result, 'advice')
  assert.match(row('drums_beat_share').reason, /measured from audio/)
  // a target that holds for some pieces only is advice
  assert.equal(row('bass_off_share_after_entry').result, 'advice')
  // what needs the render says so
  assert.equal(row('mix_block_range').result, 'n/a')
  assert.match(row('mix_block_range').reason, /needs the render/)
  for (const x of r.rows) assert.ok(['PASS', 'FAIL', 'advice', 'n/a'].includes(x.result) && x.reason.length > 0, x.item)
  const text = formatArrangementReport(r)
  assert.match(text, /^synthetic: 16 bars at 120.0 BPM, 32 s. Advice only: /)
  assert.match(text, /lead {4}5 \.\.\.\.####\.\.\.\.####/)
  assert.match(formatArrangementReport(r, true), /\| measure \| name \| value \| target \| source \| result \| reason \|/)
  // dropping a corpus drops its rows
  const noId4 = checkArrangement('synthetic', PIECE, 32, { targets: targetsFrom('stock', 'ours', 'gmd', 'rule') })
  assert.ok(noId4.rows.length < r.rows.length && !noId4.rows.some((x) => x.source.startsWith('id4')))
})

test('a piece beside a reference card', () => {
  const a = arrangementOf(PIECE, 32)
  const rows = compareToReference(a, {
    title: 'a human track', genre: null, // not measures: skipped
    harm_bar_run_mean: 1.8, bars: 16, mix_block_range: 8.4,
    drums_beat_share: { median: 0.44, p25: 0.39, p75: 0.52 },
    x_harm_distinct_roots: [2, 4], ending_type: 'ring',
  })
  assert.deepEqual(rows.map((x) => x.item), ['harm_bar_run_mean', 'bars', 'mix_block_range', 'drums_beat_share', 'x_harm_distinct_roots', 'ending_type'])
  const row = (item: string) => rows.find((x) => x.item === item)!
  assert.equal(row('harm_bar_run_mean').result, 'advice')
  assert.match(row('harm_bar_run_mean').reason, /above the reference by 0.20 \(11 %\)/)
  assert.match(row('bars').reason, /^equal/)
  assert.equal(row('mix_block_range').result, 'n/a')
  assert.equal(row('drums_beat_share').target, '0.39 to 0.52 (median 0.44)')
  assert.match(row('drums_beat_share').reason, /over the range by 0.27/)
  assert.equal(row('ending_type').measured, 'hard')
  // a card of exact-event numbers is held to: inside a range passes, and a bare name reads the exact measure
  const exact = compareToReference(a, { harm_distinct_roots: [2, 4], toggles_per_part: 0.5, lead_bar_cover: [0, 0.4] }, { basis: 'exact', within: 0.1 })
  assert.deepEqual(exact.map((x) => x.result), ['PASS', 'PASS', 'FAIL'])
  // several pieces as one card
  const card = summarizeMeasures([a.exact, { ...a.exact, toggles_per_part: 1.5 }, { toggles_per_part: 2.5 }])
  assert.deepEqual(card.toggles_per_part, { n: 3, median: 1.5, p25: 1, p75: 2 })
  assert.equal(compareToReference(a, card, { basis: 'exact' }).find((x) => x.item === 'toggles_per_part')!.result, 'FAIL')
})

test('the targets table: every target names its corpus and where it is written', () => {
  const sources = new Set(['stock', 'id4', 'ours', 'gmd', 'rule'])
  for (const t of ARRANGEMENT_TARGETS) {
    assert.ok(sources.has(t.source), t.metric)
    assert.ok(t.where.length > 0 && t.label.length > 0 && t.unit.length > 0, t.metric)
    assert.ok(t.min !== undefined || t.max !== undefined || t.about !== undefined || t.ref !== undefined, t.metric)
    // a number from audio or a transcription is held to events only where it is said to carry over
    if (t.basis === 'exact' || t.basis === 'code') assert.ok(t.transfers, t.metric)
  }
  const count = (s: string) => ARRANGEMENT_TARGETS.filter((t) => t.source === s).length
  assert.deepEqual([count('stock'), count('id4'), count('ours'), count('gmd'), count('rule')], [28, 17, 2, 5, 1])
  assert.equal(targetsFrom('stock', 'ours', 'gmd', 'rule').length, ARRANGEMENT_TARGETS.length - count('id4'))
  // one target per measure and basis
  const keys = ARRANGEMENT_TARGETS.map((t) => `${t.set}:${t.metric}:${t.basis}`)
  assert.equal(new Set(keys).size, keys.length)
})
