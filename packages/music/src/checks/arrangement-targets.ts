// The arrangement targets, as data: each a measure's name, the bound or the reference value a piece is
// laid beside, the corpus it was measured on, and where it was written down.
//
// `source` is the corpus:
//   stock  licensed library tracks (the 60-track set, or the 12 matched references, "ref12")
//   id4    reproductions of other people's pieces, transcribed by ear (exact events, but not ours)
//   ours   our own pieces (a bound drawn from where our flagged pieces sat, with no human range)
//   gmd    the Groove MIDI Dataset drummers
//   rule   no corpus: a rule of the method
// To drop a corpus: `targetsFrom('stock', 'ours', 'gmd', 'rule')`, or filter ARRANGEMENT_TARGETS on
// `source`.
//
// `basis` is what the corpus number was measured from. A piece is measured here from its exact events,
// and a number from audio or from a transcription is not the same measurement: `transfers` says whether
// an events value can be held to it anyway. Where it cannot, the row is shown as advice, never as a
// pass or a fail.
//
// Every target is advice. Nothing here blocks a piece.

export type TargetSource = 'stock' | 'id4' | 'ours' | 'gmd' | 'rule'
export type TargetBasis = 'exact' | 'audio' | 'transcribed' | 'code' | 'form'
/** which measure set of this package holds the metric; 'none' needs the render, or a reading by hand */
export type MeasureSet = 'exact' | 'rhythm' | 'stems' | 'code' | 'none'

export type ArrangementTarget = {
  /** the study's name for the measure, without a prefix */
  metric: string
  set: MeasureSet
  /** the producers' words for it */
  label: string
  unit: string
  min?: number
  max?: number
  /** a value to be near, with no bound */
  about?: number
  /** what the corpus measured: one value, or a range */
  ref?: number | [number, number]
  /** which statistic `ref` is */
  refNote?: string
  source: TargetSource
  basis: TargetBasis
  /** true when a value taken from events can be held to this number */
  transfers: boolean
  /** the target holds only for some pieces */
  when?: string
  /** where the target is written */
  where: string
}

const FORM = 'arrangement-form.md (c)'
const GROOVE = 'rhythm-groove.md 5'
const CMP = "producers' compare table (takes x8)"

export const ARRANGEMENT_TARGETS: ArrangementTarget[] = [
  // ---- harmony (gap 1)
  { metric: 'harm_bar_run_mean', set: 'stems', label: 'bars per chord', unit: 'bars', min: 1.5, ref: [1.48, 2.34], refNote: 'ref12 interquartile range', source: 'stock', basis: 'audio', transfers: true, where: `${FORM} gap 1` },
  { metric: 'harm_bar_changes_per_8bars', set: 'stems', label: 'chord changes / 8 bars', unit: 'changes per 8 bars', max: 5, ref: [3.1, 5.2], refNote: 'ref12 interquartile range', source: 'stock', basis: 'audio', transfers: true, where: `${FORM} gap 1` },
  { metric: 'harm_bar_distinct', set: 'stems', label: 'distinct bar-chords', unit: 'chords in 60 s', max: 5, ref: [4, 5], refNote: 'the target is written "4 to 5"', source: 'stock', basis: 'audio', transfers: false, where: `${FORM} gap 1` },
  { metric: 'harm_corr_lag1', set: 'stems', label: 'chroma corr lag 1', unit: 'correlation', min: 0.15, ref: 0.6, refNote: 'ref12 median', source: 'stock', basis: 'audio', transfers: false, where: `${FORM} gap 1` },
  { metric: 'harm_distinct_roots', set: 'exact', label: 'exact: chord roots', unit: 'roots per cue', min: 2, max: 4, source: 'id4', basis: 'exact', transfers: true, where: `${FORM} gap 1` },
  { metric: 'chord_changes_per_bar', set: 'none', label: 'chord changes per bar (from the render)', unit: 'changes per bar', ref: [0.17, 0.41], refNote: 'the synth-funk references', source: 'stock', basis: 'audio', transfers: false, when: 'inside the range of the piece\'s own references', where: `${GROOVE} rank 1` },
  { metric: 'chord_len_med_beats', set: 'none', label: 'median chord length (from the render)', unit: 'beats', ref: [7, 19], refNote: 'the synth-funk references', source: 'stock', basis: 'audio', transfers: false, when: 'inside the range of the piece\'s own references', where: `${GROOVE} rank 1` },
  // ---- repetition (gap 2)
  { metric: 'harm_corr_lag8', set: 'stems', label: 'chroma corr lag 8', unit: 'correlation', min: 0.75, ref: [0.74, 0.97], refNote: 'stock range', source: 'stock', basis: 'audio', transfers: false, where: `${FORM} gap 2` },
  { metric: 'drum_lag4_exact_share', set: 'stems', label: 'drum lag-4 exact', unit: 'share of bars', min: 0.4, source: 'stock', basis: 'audio', transfers: false, where: `${FORM} gap 2` },
  { metric: 'drum_lag4_varied_share', set: 'stems', label: 'drum lag-4 varied', unit: 'share of bars', max: 0.2, source: 'stock', basis: 'audio', transfers: false, where: `${FORM} gap 2` },
  { metric: 'harm_novel_bar_share', set: 'stems', label: 'harmonically new bars', unit: 'share of bars', max: 0.25, source: 'stock', basis: 'audio', transfers: false, where: `${FORM} gap 2` },
  { metric: 'part_bar_eq_prev', set: 'exact', label: 'exact: part bar = prev', unit: 'share of part-bars', min: 0.3, ref: 0.32, refNote: 'id4 median', source: 'id4', basis: 'exact', transfers: true, where: `${FORM} gap 2` },
  { metric: 'code_per_bar_conditionals', set: 'code', label: 'code: per-bar conditionals in part definitions', unit: 'count', about: 0, ref: 0, refNote: 'the reproductions carry none; our flagged pieces 27 to 83', source: 'id4', basis: 'code', transfers: true, where: `${FORM} gap 2` },
  // ---- form and contrast (gap 3)
  { metric: 'sections_per_minute', set: 'none', label: 'sections per minute (from the form)', unit: 'sections per minute', max: 4, ref: 3.6, refNote: 'stock short cues', source: 'stock', basis: 'form', transfers: false, where: `${FORM} gap 3` },
  { metric: 'toggles_per_part', set: 'exact', label: 'exact: toggles / part', unit: 'on-off flips per part', max: 2, ref: 1.6, refNote: 'id4', source: 'id4', basis: 'exact', transfers: true, where: `${FORM} gap 3` },
  { metric: 'reentries_per_8bars', set: 'exact', label: 'exact: re-entries / 8 bars', unit: 're-entries per 8 bars', max: 1.5, ref: 1.0, refNote: 'id4', source: 'id4', basis: 'exact', transfers: true, where: `${FORM} gap 3` },
  { metric: 'largest_entry_bar_share', set: 'exact', label: 'exact: largest entry-bar share', unit: 'share of entries', min: 0.4, ref: 0.5, refNote: 'id4', source: 'id4', basis: 'exact', transfers: true, where: `${FORM} gap 3` },
  { metric: 'layer_run_len_med', set: 'exact', label: 'exact: median layer run (bars)', unit: 'bars', min: 2, ref: 2, refNote: 'id4', source: 'id4', basis: 'exact', transfers: true, where: CMP },
  { metric: 'distinct_layer_sets', set: 'exact', label: 'exact: distinct layer sets', unit: 'sets', ref: 6, refNote: 'id4', source: 'id4', basis: 'exact', transfers: true, where: CMP },
  { metric: 'mix_block_range', set: 'none', label: '4-bar block range dB', unit: 'dB', ref: [2.3, 13.1], refNote: 'ref12 interquartile range; the upbeat references 9 or more', source: 'stock', basis: 'audio', transfers: false, when: 'within the matched references', where: `${FORM} gap 3` },
  { metric: 'stems_active_min', set: 'stems', label: 'fewest stems in a bar', unit: 'stems', max: 1, ref: 1, refNote: 'the matched references', source: 'stock', basis: 'audio', transfers: true, when: 'as the matched references', where: `${FORM} gap 3` },
  { metric: 'bass_off_share_after_entry', set: 'stems', label: 'bass-off share after entry', unit: 'share of bars', min: 0.04, max: 0.35, source: 'stock', basis: 'audio', transfers: true, when: 'upbeat genres', where: `${FORM} gap 3` },
  // ---- rhythm (gap 4)
  { metric: 'composite_slots_used', set: 'stems', label: 'composite 16th slots', unit: 'slots of 16', min: 11, ref: [11, 15], refNote: 'the references', source: 'stock', basis: 'audio', transfers: false, where: `${FORM} gap 4` },
  { metric: 'drums_beat_share', set: 'stems', label: 'drum onset energy on beat', unit: 'share', max: 0.5, source: 'stock', basis: 'audio', transfers: false, where: `${FORM} gap 4` },
  { metric: 'bass_slot_entropy', set: 'stems', label: 'bass slot entropy', unit: 'bits', min: 3.6, source: 'stock', basis: 'audio', transfers: false, where: `${FORM} gap 4` },
  { metric: 'other_odd16_share', set: 'stems', label: 'other off-16th share', unit: 'share', ref: [0.36, 0.5], refNote: 'the references', source: 'stock', basis: 'audio', transfers: false, where: CMP },
  { metric: 'lead_odd16_share', set: 'exact', label: 'exact: lead notes off 8th grid', unit: 'share of onsets', min: 0.35, ref: 0.47, refNote: 'id4 leads', source: 'id4', basis: 'exact', transfers: true, when: 'where the genre syncopates', where: `${FORM} gap 4` },
  { metric: 'chords_odd16_share', set: 'exact', label: 'exact: chord notes off 8th grid', unit: 'share of onsets', min: 0.35, source: 'id4', basis: 'exact', transfers: true, when: 'where the genre syncopates', where: `${FORM} gap 4` },
  // ---- melody (gap 5)
  { metric: 'lead_bar_cover', set: 'exact', label: 'exact: lead bar cover', unit: 'share of bars', max: 0.4, source: 'id4', basis: 'exact', transfers: true, when: 'or as in the reference', where: `${FORM} gap 5` },
  { metric: 'top_pc_per_4bars', set: 'stems', label: 'top-line pcs / 4 bars', unit: 'pitch classes', max: 5.5, ref: [4.4, 6.2], refNote: 'stock', source: 'stock', basis: 'transcribed', transfers: false, where: `${FORM} gap 5` },
  { metric: 'top_repeat_share', set: 'stems', label: 'top-line repeat share', unit: 'share of intervals', ref: 0.24, refNote: 'stock', source: 'stock', basis: 'transcribed', transfers: false, where: CMP },
  { metric: 'mel_repeat_share', set: 'exact', label: 'exact: repeated-note share', unit: 'share of intervals', min: 0.15, ref: 0.26, refNote: 'id4', source: 'id4', basis: 'exact', transfers: true, where: `${FORM} gap 5` },
  { metric: 'mel_leap_share', set: 'exact', label: 'exact: leap share', unit: 'share of intervals', min: 0.15, source: 'id4', basis: 'exact', transfers: true, where: `${FORM} gap 5` },
  // ---- register (gap 7)
  { metric: 'other_p90_p10', set: 'stems', label: 'other p90-p10 (st)', unit: 'semitones', about: 27, ref: 27, refNote: 'stock', source: 'stock', basis: 'transcribed', transfers: false, where: `${FORM} gap 7` },
  { metric: 'pad_pitch_span', set: 'exact', label: 'exact: pad span (st)', unit: 'semitones', about: 20, ref: 22.5, refNote: 'id4 pads', source: 'id4', basis: 'exact', transfers: true, where: `${FORM} gap 7` },
  // ---- groove
  { metric: 'bass_on_kick_share', set: 'exact', label: 'exact: bass on kick', unit: 'share of bass onsets', max: 0.5, source: 'ours', basis: 'exact', transfers: true, where: CMP },
  { metric: 'kick_with_bass_frac', set: 'rhythm', label: 'exact: kicks that start a bass note', unit: 'share of kicks', max: 0.5, ref: [0.65, 0.84], refNote: 'our flagged pieces, which the bound is set against', source: 'ours', basis: 'exact', transfers: true, where: `${GROOVE} rank 3` },
  { metric: 'kick_with_bass_frac', set: 'rhythm', label: 'transcribed: kicks that start a bass note', unit: 'share of kicks', min: 0.1, max: 0.35, ref: [0.12, 0.34], refNote: 'stock interquartile range', source: 'stock', basis: 'transcribed', transfers: false, where: `${GROOVE} rank 3` },
  { metric: 'bass_syncopation_per_onset', set: 'rhythm', label: 'bass syncopation per onset', unit: 'weight per onset', min: 0.73, max: 1.12, refNote: 'stock interquartile range', source: 'stock', basis: 'transcribed', transfers: false, where: `${GROOVE} rank 3` },
  { metric: 'hat_rhythm_rep_lag4', set: 'rhythm', label: 'hat rhythm vs 4 bars back', unit: 'Jaccard', min: 0.75, ref: [0.72, 0.92], refNote: 'stock interquartile range', source: 'stock', basis: 'transcribed', transfers: false, where: `${GROOVE} rank 2` },
  { metric: 'hat_density_cv', set: 'rhythm', label: 'hat hits per bar, CV across bars', unit: 'ratio', max: 0.3, ref: [0.12, 0.33], refNote: 'stock interquartile range', source: 'stock', basis: 'transcribed', transfers: false, where: `${GROOVE} rank 2` },
  { metric: 'hat_swing16_ms', set: 'rhythm', label: 'hat 16th swing', unit: 'ms', ref: 9.9, refNote: 'stock 75th percentile; the median is 3.9', source: 'stock', basis: 'transcribed', transfers: false, where: 'rhythm-groove.md G2' },
  { metric: 'spread', set: 'rhythm', label: 'exact: swing gap between parts', unit: 'ms', max: 6, refNote: 'every part within 3 ms either side of one swing offset', source: 'rule', basis: 'exact', transfers: true, where: `${GROOVE} rank 2` },
  { metric: 'snare_ghost_frac', set: 'rhythm', label: 'exact: snare ghost share', unit: 'share of hits', min: 0.1, max: 0.25, ref: 0.15, refNote: 'GMD drummers', source: 'gmd', basis: 'exact', transfers: true, where: `${GROOVE} rank 4` },
  { metric: 'snare_frac_offbeat8', set: 'rhythm', label: 'exact: off-beat snare share', unit: 'share of hits', min: 0.1, ref: 0.17, refNote: 'GMD drummers', source: 'gmd', basis: 'exact', transfers: true, where: `${GROOVE} rank 4` },
  { metric: 'snare_frac_offbeat8', set: 'rhythm', label: 'transcribed: off-beat snare share', unit: 'share of hits', min: 0.1, max: 0.32, refNote: 'stock interquartile range', source: 'stock', basis: 'transcribed', transfers: false, where: `${GROOVE} rank 4` },
  { metric: 'covar', set: 'rhythm', label: 'co-variation across parts', unit: 'correlation', max: 0.3, ref: 0.3, refNote: 'stock 75th percentile', source: 'stock', basis: 'transcribed', transfers: false, where: `${GROOVE} rank 5` },
  { metric: 'mel_with_harm_onset', set: 'rhythm', label: 'exact: lead onsets with a harmony onset', unit: 'share of lead onsets', max: 0.35, ref: 0.24, refNote: 'id4', source: 'id4', basis: 'exact', transfers: true, where: `${GROOVE} rank 6` },
  { metric: 'mel_phrase_beats_med', set: 'rhythm', label: 'exact: median phrase length', unit: 'beats', min: 8, ref: 9.4, refNote: 'id4', source: 'id4', basis: 'exact', transfers: true, where: `${GROOVE} rank 6` },
  { metric: 'lead_rhythm_rep_lag4', set: 'rhythm', label: 'exact: lead rhythm vs 4 bars back', unit: 'Jaccard', max: 0.6, ref: [0.3, 0.44], refNote: 'id4 hooks', source: 'id4', basis: 'exact', transfers: true, where: `${GROOVE} rank 6` },
  { metric: 'snare_level_sd_db', set: 'rhythm', label: 'exact: snare level SD', unit: 'dB', min: 4, ref: 4.8, refNote: 'GMD median', source: 'gmd', basis: 'exact', transfers: true, where: `${GROOVE} rank 7` },
  { metric: 'kick_level_sd_db', set: 'rhythm', label: 'exact: kick level SD', unit: 'dB', min: 2.5, ref: 2.8, refNote: 'GMD median', source: 'gmd', basis: 'exact', transfers: true, where: `${GROOVE} rank 7` },
  { metric: 'hat_bar_level_sd_db', set: 'rhythm', label: 'exact: hat bar-to-bar level SD', unit: 'dB', min: 1.3, ref: 1.55, refNote: 'GMD median', source: 'gmd', basis: 'exact', transfers: true, where: `${GROOVE} rank 7` },
]

/** the targets measured on the named corpora only */
export const targetsFrom = (...sources: TargetSource[]) => ARRANGEMENT_TARGETS.filter((t) => sources.includes(t.source))
