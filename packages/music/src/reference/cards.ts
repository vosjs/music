// Reference cards: the measured STRUCTURE of a CC0 stock track, as numbers.
//
// A producer who writes a piece "from a reference" picks one human-made track of the same genre, reads how it
// is built (how long each chord is held, which parts play in which bars, where the onsets fall on the 16th
// grid, how loud the parts are against each other) and builds a new piece on that. A card is that reading,
// made once, offline, so nobody needs stem separation or transcription to use it. The cards are the JSON
// files in `reference/cards/`; `reference/cards/README.md` says how they were made.
//
// A card holds numbers and facts. It never holds audio, a transcription, or the notes of a melody, a riff, a
// bass line or a chord voicing: nothing a tune could be rebuilt from.
//
// Naming: a key in snake_case is a measure taken over verbatim from the research this method came from (the
// same name is used when the measure is taken on our own pieces, so the two can be compared by name). A key
// in camelCase is the card's own.
//
// This module is pure: it describes a card and checks one. Reading the files is the caller's.

export const CARD_VERSION = 1

/** A blind test (`test`, as `x8`) and the brief in it (`brief`, as `disco-funk`) a track took part in. */
export type CardTest = { test: string; brief: string }

/** How far to trust one part of the reading. */
export type CardConfidence = 'high' | 'medium' | 'low'

/** A measure that could not be taken is `null`, never a guess. */
export type Measure = number | null

/** One value per 16th of a 4/4 bar: slot 0 is beat 1, slot 4 beat 2, slot 2 the "and" of 1. */
export type Slots16 = Measure[]

export type CardGrid = {
  /** tempo of the grid every bar and slot below is laid on (fitted to the onsets, so more exact than the catalogue's) */
  bpm: number
  /** length of a bar of 4/4 on that grid */
  barSeconds: number
  /** where bar 1 starts in the file */
  firstDownbeatSeconds: number
  /** whole bars in the analysed part */
  bars: number
  /** `1` when the catalogue's tempo fitted; else the ratio the grid's tempo stands at against it (`4/5`), and a caveat says so */
  tempoRatioToCatalogue: string
  /** how much of the onset energy the beat, 8th and 16th of this tempo hold (0..1); under 0.25 the tempo is doubtful */
  combSharpness: number
  /** how tightly the transcribed onsets sit on the 16th grid (0..1); under 0.5 the track is swung, in triplets or loose */
  onsetConcentration16th: number
  /** onsets on the chosen beat phase over the next best phase; near 1 the beat could be an 8th or a 16th off */
  beatPhaseMargin: Measure
  /** how clearly bar 1 beats a bar starting one beat early or late (0 = a tie) */
  downbeatMarginBeat: Measure
  /** how clearly bar 1 beats a bar starting two beats away, which swaps beats 1 and 3 and leaves a backbeat as it is */
  downbeatMarginHalfBar: Measure
  /** beats of the grid that fall before bar 1 (0..3); music there is in no bar */
  beatsBeforeBar1: number
  /** 16ths the grid was moved to put the most onsets on the beat */
  phaseShift16ths: number
  /** which onsets set the grid's phase: the drums, all parts, or the onset envelope */
  phaseFrom: 'drums' | 'all' | 'envelope'
}

export type CardAnalysis = {
  /** seconds of the track that were separated into stems (at most 120); the bar map covers these */
  analysedSeconds: number
  /** the `arrangement`, `rhythm` and `spread` groups of `summary` read the first this-many seconds */
  summaryWindowSeconds: number
  grid: CardGrid
  confidence: {
    tempo: CardConfidence
    /** whether onsets sit on a straight 16th grid at all */
    sixteenthGrid: CardConfidence
    beatPhase: CardConfidence
    /** `medium`: beats 1 and 3 may be swapped; `low`: bars may start a beat early or late */
    downbeat: CardConfidence
    /** `none`: the track has no drums to speak of, so the drum numbers are noise */
    drums: CardConfidence | 'none'
    /** `none`: no bass came out of the separation */
    bass: CardConfidence | 'none'
  }
}

export type CardSection = {
  /** first bar of the section, counted from 1 */
  startBar: number
  bars: number
  /** the stems that play through it */
  stems: ('drums' | 'bass' | 'other')[]
  /** mean level of the mix in it, in dB under the loudest bars */
  mixDb: number
}

export type CardMove = {
  /** the bar the change happens on */
  bar: number
  enters: ('drums' | 'bass' | 'other')[]
  leaves: ('drums' | 'bass' | 'other')[]
  /** mix level of the 4 bars from here less the 4 bars before, dB */
  mixStepDb: number
}

export type CardForm = {
  /** whole bars in the analysed part; every per-bar list below has this many entries */
  bars: number
  /** level of the mix and of each stem in each bar, in dB under the loudest bars of the mix (floor -60) */
  levelsDb: { mix: Measure[]; drums: Measure[]; bass: Measure[]; other: Measure[] }
  /** the `other` stem (everything but drums and bass) by band, per bar: 40-250 Hz, 250 Hz-1 kHz, 1-4 kHz, 4-11 kHz */
  otherBandsDb: { low: Measure[]; lowMid: Measure[]; highMid: Measure[]; high: Measure[] }
  /** per bar, 1 where the stem plays (within 20 dB of its own loud bars and 30 dB of the mix) */
  active: { drums: number[]; bass: number[]; other: number[] }
  /** the first bar each stem plays in, or null if it never does */
  entryBar: { drums: number | null; bass: number | null; other: number | null }
  /** runs of bars with the same stems playing: the arrangement map */
  sections: CardSection[]
  /** where a stem enters or leaves, or the mix steps by 3 dB or more: the big moves are the largest of these */
  moves: CardMove[]
  /** mean mix level of each 4-bar block, dB under the loudest bars */
  blockMixDb: number[]
  /** the catalogue's own sections of the whole file (a level change), with the bar each falls in */
  catalogueSections: { atSeconds: number; bar: number; level: number }[]
  intro: {
    /** level of the first 2 s against the track's median, dB */
    first2s_rel: Measure
    firstDownbeatSeconds: number
  }
  ending: {
    /** the catalogue's word for the ending: a hard stop, a fade, or a last hit left to ring */
    type: 'hard' | 'fade' | 'ring' | null
    /** seconds between the last loud moment and the end of the file */
    tail_s: Measure
    /** level of the last 2 s against the track's median, dB */
    last2s_rel: Measure
    /** slope of the level over the last 8 s, dB a second */
    last8s_slope_db_per_s: Measure
    /** false when the track runs past the analysed part, so the bar map does not reach the ending */
    inAnalysedPart: boolean
  }
}

export type CardLevels = {
  /** median level of each stem over the bars it plays in, dB under the loudest bars of the mix */
  drumsDb: Measure
  bassDb: Measure
  otherDb: Measure
  /** median of bass less drums, and of other less drums, over the bars both play in, dB */
  bassMinusDrumsDb: Measure
  otherMinusDrumsDb: Measure
}

export type CardChord = {
  /** the chord's root, in semitones above the root the track holds for the most bars. No key is recorded. */
  rootStep: number
  /** major or minor, by which triad fits the bar's pitch-class energy best. Often wrong on a sus or a bare fifth. */
  quality: 'maj' | 'min'
}

export type CardHarmony = {
  /** the chords found, by letter in order of first appearance */
  chords: Record<string, CardChord>
  /** one letter per bar (null where nothing harmonic plays): the harmonic rhythm and its repeats */
  barChords: (string | null)[]
  /** the same as runs: how many bars each chord is held */
  runs: { chord: string | null; bars: number }[]
  /** the runs again with major and minor of one root counted as one chord, which is steadier on a vamp */
  rootRuns: { rootStep: number | null; bars: number }[]
  /** of the chord changes read beat by beat, the share that fall on beat 1, 2, 3 and 4. Weight on beat 4 means changes pushed a beat early. Null under 4 changes. */
  changeBeatShare: number[] | null
  /** how many beat-level changes that share is taken over */
  changesCounted: number
}

export type CardStemRhythm = {
  /** share of the stem's onset strength in each 16th slot, summing to 1 */
  slotShare: Slots16
  /** share of bars in which the slot holds a strong onset (over half the bar's strongest) */
  strongShare: Slots16
}

export type CardLaneRhythm = {
  /** onsets per bar, over the bars the lane plays in */
  hitsPerBar: number
  activeBars: number
  /** per 16th slot, the share of those bars with an onset there. Rhythm only: no pitch is read. */
  slotRate: Slots16
  /** drum lanes only: the same over two bars (32 slots; odd bars then even), for a two-bar loop */
  twoBarSlotRate?: Measure[]
  /** drum lanes only: median level of the hits in the slot, dB under the lane's loud hits. A low value is a ghost note or another drum bleeding in. Null under 3 hits. */
  slotLevelDb?: Slots16
}

export type CardRhythm = {
  /** read from each stem's onset strength */
  stems: { drums: CardStemRhythm; bass: CardStemRhythm; other: CardStemRhythm }
  /** read from the transcribed onsets; null where a lane has too few */
  lanes: { kick: CardLaneRhythm | null; snare: CardLaneRhythm | null; hat: CardLaneRhythm | null; bass: CardLaneRhythm | null; other: CardLaneRhythm | null }
}

/** The summary numbers, in the research's own names, grouped by the script that defines each. See `PRODUCER_LABELS` for the handful producers quote. */
export type CardSummary = {
  /** form, repetition and harmony from the stems' audio (first 60 s): `harm_bar_run_mean`, `harm_bar_changes_per_8bars`, `mix_block_range`, `drum_lag4_exact_share`, `drums_entry_bar`, `top_pc_per_4bars` and others */
  arrangement: Record<string, Measure>
  /** where onset strength falls on the 16th grid, per stem (first 60 s): `composite_slots_used`, `drums_beat_share`, `bass_slot_entropy`, `other_odd16_share` and others */
  rhythm: Record<string, Measure>
  /** register: `other_p90_p10`, `bass_p90_p10`, `other_simul_span_med`, `other_simul_n_med` (semitones and counts, first 60 s) */
  spread: Record<string, Measure>
  /** note-level statistics of each lane from the transcription: `hat_swing16_ms`, `kick_with_bass_frac`, `snare_frac_offbeat8`, `snare_ghost_frac`, `hat_rhythm_rep_lag4` and others */
  taste: Record<string, Measure>
  /** more of the same: exact repeats, anticipation, fills, bass against kick (`bass_slots_with_kick`) */
  custom: Record<string, Measure>
  /** `sw_<lane>`: how late the off-16ths of a lane fall against its on-16ths, ms; `spread`: the gap between the most and least swung lane */
  swing: Record<string, Measure>
  /** `covar`: how much the lanes change their bar pattern together (high reads as "everything varies at once") */
  covar: Record<string, Measure>
}

export type ReferenceCard = {
  /** the version of this shape; a reader refuses a version it does not know */
  cardVersion: typeof CARD_VERSION
  /** the track's name in the catalogue and the card's file name */
  slug: string
  title: string
  artist: string
  /** always CC0: a card is made for no other licence */
  licence: 'CC0'
  /** the catalogue's address of the audio file */
  sourceUrl: string
  /** the page the track was published on, where the record holds one */
  sourcePage?: string
  /** the catalogue's mood group: upbeat, minimal, chill, groove or cinematic */
  mood: string
  /** the catalogue's own tags (empty where it has none) */
  tags: string[]
  /** genre and instrument words a tagging model heard, with its probability. A hint for picking, not a fact. */
  machineTags: { label: string; p: number }[]
  /** the catalogue's tempo. Prefer `analysis.grid.bpm` where a caveat says the two differ. */
  bpm: number
  durationSeconds: number
  /** the blind tests this track was played in as an opponent. Never use it as a reference for one of those tests. */
  opponentIn: CardTest[]
  /** the blind tests a piece was already built on this track for */
  referenceIn: CardTest[]
  /** true for the two tracks that were once reproduced note for note in the research */
  reproduced: boolean
  analysis: CardAnalysis
  /** in words, everything that can make a number in this card misleading. Read these first. */
  caveats: string[]
  form: CardForm
  levels: CardLevels
  harmony: CardHarmony
  rhythm: CardRhythm
  summary: CardSummary
}

export type CardIndexEntry = {
  slug: string
  title: string
  artist: string
  mood: string
  tags: string[]
  /** the labels of the card's `machineTags`, likeliest first */
  machineTags: string[]
  bpm: number
  /** the tempo the card's grid is on */
  gridBpm: number
  /** bars in the analysed part */
  bars: number
  durationSeconds: number
  ending: string | null
  opponentIn: CardTest[]
  referenceIn: CardTest[]
  /** how many caveats the card carries */
  caveats: number
}

/** `reference/cards/index.json`: enough of every card to pick one by mood, genre and tempo without opening it. */
export type CardIndex = { cardVersion: typeof CARD_VERSION; count: number; made: { by: string; tools: Record<string, string> }; cards: CardIndexEntry[] }

/** The numbers producers quote in their notes, by the label they use, as [group of `summary`, name]. */
export const PRODUCER_LABELS: Record<string, readonly [keyof CardSummary, string]> = {
  'bars per chord': ['arrangement', 'harm_bar_run_mean'],
  'chord changes / 8 bars': ['arrangement', 'harm_bar_changes_per_8bars'],
  'distinct bar-chords': ['arrangement', 'harm_bar_distinct'],
  'chroma corr lag 1': ['arrangement', 'harm_corr_lag1'],
  'chroma corr lag 8': ['arrangement', 'harm_corr_lag8'],
  'harmonically new bars': ['arrangement', 'harm_novel_bar_share'],
  'drum lag-4 exact': ['arrangement', 'drum_lag4_exact_share'],
  'drum lag-4 varied': ['arrangement', 'drum_lag4_varied_share'],
  '4-bar block range dB': ['arrangement', 'mix_block_range'],
  'fewest stems in a bar': ['arrangement', 'stems_active_min'],
  'drums enter (bar)': ['arrangement', 'drums_entry_bar'],
  'bass enters (bar)': ['arrangement', 'bass_entry_bar'],
  'bass-off share after entry': ['arrangement', 'bass_off_share_after_entry'],
  'composite 16th slots': ['rhythm', 'composite_slots_used'],
  'drum onset energy on beat': ['rhythm', 'drums_beat_share'],
  'bass slot entropy': ['rhythm', 'bass_slot_entropy'],
  'other off-16th share': ['rhythm', 'other_odd16_share'],
  'top-line pcs / 4 bars': ['arrangement', 'top_pc_per_4bars'],
  'top-line leap share': ['arrangement', 'top_leap_share'],
  'top-line repeat share': ['arrangement', 'top_repeat_share'],
  'bass notes on kick': ['arrangement', 'bass_on_kick_share'],
  'other p90-p10 (st)': ['spread', 'other_p90_p10'],
  'kicks that start a bass note': ['taste', 'kick_with_bass_frac'],
  'hat rhythm vs 4 back (Jaccard)': ['taste', 'hat_rhythm_rep_lag4'],
  'hat density CV': ['custom', 'hat_density_cv'],
  'hat 16th swing ms': ['taste', 'hat_swing16_ms'],
  'snare off-beat 8th share': ['taste', 'snare_frac_offbeat8'],
  'bass syncopation per onset': ['taste', 'bass_syncopation_per_onset'],
  'co-variation across parts': ['covar', 'covar'],
}

/** Keys a card may never hold, at any depth: each would be audio, or the notes of something. */
export const FORBIDDEN_KEYS: readonly string[] = [
  'audio', 'samples', 'pcm', 'waveform', 'spectrogram', 'stems_audio',
  'notes', 'note', 'events', 'transcription', 'midi', 'pitch', 'pitches', 'pitchclasses', 'pcs',
  'melody', 'tune', 'topline', 'contour', 'intervals', 'riff', 'hook', 'bassline', 'voicing', 'voicings',
  'key', 'tonic', 'root', 'roots', 'chordnames', 'progression', 'lyrics',
]

const SUMMARY_GROUPS = ['arrangement', 'rhythm', 'spread', 'taste', 'custom', 'swing', 'covar'] as const
const STEMS = ['drums', 'bass', 'other'] as const
const LANES = ['kick', 'snare', 'hat', 'bass', 'other'] as const
const LEVELS = ['high', 'medium', 'low']
/** the longest list a card can need is one value per bar; anything longer is a signal, not a measure */
const MAX_LIST = 256
const NOTE_NAME = /^[A-Ga-g][#b♯♭]?-?\d$/

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isMeasure = (v: unknown) => v === null || isNum(v)
const isTests = (v: unknown) => Array.isArray(v) && v.every((t) => isObj(t) && typeof t.test === 'string' && /^x\d+$/.test(t.test) && typeof t.brief === 'string' && t.brief.length > 0)

/** What a card must never hold, wherever it is: a forbidden key, a list long enough to be a signal, a note name. */
function forbidden(v: unknown, path: string, out: string[]) {
  if (Array.isArray(v)) {
    if (v.length > MAX_LIST) out.push(`${path}: a list of ${v.length} values is too long to be a measure`)
    v.forEach((x, i) => forbidden(x, `${path}[${i}]`, out))
  } else if (isObj(v)) {
    for (const [k, x] of Object.entries(v)) {
      if (FORBIDDEN_KEYS.includes(k.toLowerCase())) out.push(`${path}.${k}: a card may not hold "${k}"`)
      forbidden(x, `${path}.${k}`, out)
    }
  } else if (typeof v === 'string' && NOTE_NAME.test(v)) out.push(`${path}: "${v}" reads as a note name`)
}

/** Every reason `value` is not a reference card; empty when it is one. */
export function cardProblems(value: unknown): string[] {
  const out: string[] = []
  if (!isObj(value)) return ['not an object']
  const c = value
  const need = (ok: boolean, what: string) => {
    if (!ok) out.push(what)
  }
  need(c.cardVersion === CARD_VERSION, `cardVersion must be ${CARD_VERSION}`)
  for (const k of ['slug', 'title', 'artist', 'sourceUrl', 'mood']) need(typeof c[k] === 'string' && (c[k] as string).length > 0, `${k} must be a string`)
  need(c.licence === 'CC0', `licence must be CC0, got ${JSON.stringify(c.licence)}`)
  need(c.sourcePage === undefined || typeof c.sourcePage === 'string', 'sourcePage must be a string')
  need(Array.isArray(c.tags) && c.tags.every((t) => typeof t === 'string'), 'tags must be a list of strings')
  need(Array.isArray(c.machineTags) && c.machineTags.every((t) => isObj(t) && typeof t.label === 'string' && isNum(t.p)), 'machineTags must be a list of { label, p }')
  need(isNum(c.bpm) && c.bpm > 0, 'bpm must be a number')
  need(isNum(c.durationSeconds) && c.durationSeconds > 0, 'durationSeconds must be a number')
  need(isTests(c.opponentIn), 'opponentIn must be a list of { test, brief }')
  need(isTests(c.referenceIn), 'referenceIn must be a list of { test, brief }')
  need(typeof c.reproduced === 'boolean', 'reproduced must be true or false')
  need(Array.isArray(c.caveats) && c.caveats.every((s) => typeof s === 'string'), 'caveats must be a list of strings')

  const an = c.analysis
  if (!isObj(an) || !isObj(an.grid) || !isObj(an.confidence)) out.push('analysis must hold grid and confidence')
  else {
    need(isNum(an.analysedSeconds) && isNum(an.summaryWindowSeconds), 'analysis seconds must be numbers')
    for (const k of ['bpm', 'barSeconds', 'firstDownbeatSeconds', 'bars', 'combSharpness', 'onsetConcentration16th', 'beatsBeforeBar1', 'phaseShift16ths']) need(isNum(an.grid[k]), `analysis.grid.${k} must be a number`)
    need(typeof an.grid.tempoRatioToCatalogue === 'string', 'analysis.grid.tempoRatioToCatalogue must be a string')
    for (const k of ['tempo', 'sixteenthGrid', 'beatPhase', 'downbeat']) need(LEVELS.includes(an.confidence[k] as string), `analysis.confidence.${k} must be high, medium or low`)
    for (const k of ['drums', 'bass']) need([...LEVELS, 'none'].includes(an.confidence[k] as string), `analysis.confidence.${k} must be high, medium, low or none`)
  }

  const f = c.form
  if (!isObj(f) || !isNum(f.bars) || !isObj(f.levelsDb) || !isObj(f.otherBandsDb) || !isObj(f.active) || !isObj(f.entryBar) || !isObj(f.intro) || !isObj(f.ending)) out.push('form is incomplete')
  else {
    const perBar = (v: unknown, what: string) => need(Array.isArray(v) && v.length === f.bars && v.every(isMeasure), `${what} must hold one number per bar`)
    for (const k of ['mix', ...STEMS]) perBar(f.levelsDb[k], `form.levelsDb.${k}`)
    for (const k of ['low', 'lowMid', 'highMid', 'high']) perBar(f.otherBandsDb[k], `form.otherBandsDb.${k}`)
    for (const k of STEMS) perBar(f.active[k], `form.active.${k}`)
    need(Array.isArray(f.sections) && f.sections.every((s) => isObj(s) && isNum(s.startBar) && isNum(s.bars) && Array.isArray(s.stems)), 'form.sections must be a list of sections')
    if (Array.isArray(f.sections)) need(f.sections.reduce((n, s) => n + (isObj(s) && isNum(s.bars) ? s.bars : 0), 0) === f.bars, 'form.sections must cover every bar once')
    need(Array.isArray(f.moves) && f.moves.every((m) => isObj(m) && isNum(m.bar) && Array.isArray(m.enters) && Array.isArray(m.leaves) && isNum(m.mixStepDb)), 'form.moves must be a list of moves')
    need(Array.isArray(f.blockMixDb) && f.blockMixDb.every(isNum), 'form.blockMixDb must be a list of numbers')
    need(Array.isArray(f.catalogueSections), 'form.catalogueSections must be a list')
    need(f.ending.type === null || ['hard', 'fade', 'ring'].includes(f.ending.type as string), 'form.ending.type must be hard, fade, ring or null')
    need(typeof f.ending.inAnalysedPart === 'boolean', 'form.ending.inAnalysedPart must be true or false')
  }

  need(isObj(c.levels) && ['drumsDb', 'bassDb', 'otherDb', 'bassMinusDrumsDb', 'otherMinusDrumsDb'].every((k) => isMeasure((c.levels as Record<string, unknown>)[k])), 'levels must hold five numbers or nulls')

  const h = c.harmony
  if (!isObj(h) || !isObj(h.chords) || !Array.isArray(h.barChords) || !Array.isArray(h.runs) || !Array.isArray(h.rootRuns)) out.push('harmony is incomplete')
  else {
    const chords = h.chords
    need(Object.values(chords).every((ch) => isObj(ch) && Number.isInteger(ch.rootStep) && (ch.rootStep as number) >= 0 && (ch.rootStep as number) < 12 && (ch.quality === 'maj' || ch.quality === 'min')), 'harmony.chords must be { rootStep 0..11, quality }')
    need(isObj(f) && h.barChords.length === f.bars && h.barChords.every((s) => s === null || (typeof s === 'string' && s in chords)), 'harmony.barChords must name one known chord (or null) per bar')
    for (const k of ['runs', 'rootRuns'] as const) need(isObj(f) && (h[k] as unknown[]).reduce<number>((n, r) => n + (isObj(r) && isNum(r.bars) ? r.bars : 0), 0) === f.bars, `harmony.${k} must cover every bar once`)
    need(h.changeBeatShare === null || (Array.isArray(h.changeBeatShare) && h.changeBeatShare.length === 4 && h.changeBeatShare.every(isNum)), 'harmony.changeBeatShare must be four numbers or null')
  }

  const r = c.rhythm
  if (!isObj(r) || !isObj(r.stems) || !isObj(r.lanes)) out.push('rhythm is incomplete')
  else {
    const slots = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every(isMeasure)
    for (const k of STEMS) {
      const s = r.stems[k]
      need(isObj(s) && slots(s.slotShare, 16) && slots(s.strongShare, 16), `rhythm.stems.${k} must hold two lists of 16`)
    }
    for (const k of LANES) {
      const l = r.lanes[k]
      need(l === null || (isObj(l) && isNum(l.hitsPerBar) && isNum(l.activeBars) && slots(l.slotRate, 16) && (l.twoBarSlotRate === undefined || slots(l.twoBarSlotRate, 32)) && (l.slotLevelDb === undefined || slots(l.slotLevelDb, 16))), `rhythm.lanes.${k} must be null or a lane`)
    }
  }

  const s = c.summary
  if (!isObj(s)) out.push('summary is missing')
  else
    for (const g of SUMMARY_GROUPS) {
      const group = s[g]
      if (!isObj(group)) out.push(`summary.${g} is missing`)
      else for (const [k, v] of Object.entries(group)) if (!isMeasure(v)) out.push(`summary.${g}.${k} must be a number or null`)
    }

  forbidden(c, 'card', out)
  return out
}

/** `value` as a reference card, or an error that lists what is wrong with it. */
export function parseReferenceCard(value: unknown): ReferenceCard {
  const problems = cardProblems(value)
  if (problems.length) throw new Error(`not a reference card:\n  ${problems.join('\n  ')}`)
  return value as ReferenceCard
}

/** `value` as the cards' index, or an error. */
export function parseCardIndex(value: unknown): CardIndex {
  const bad = (why: string): never => {
    throw new Error(`not a card index: ${why}`)
  }
  if (!isObj(value) || value.cardVersion !== CARD_VERSION || !Array.isArray(value.cards)) return bad(`cardVersion must be ${CARD_VERSION} and cards a list`)
  if (value.count !== value.cards.length) bad('count does not match the list')
  for (const e of value.cards) {
    if (!isObj(e) || typeof e.slug !== 'string' || typeof e.mood !== 'string' || !isNum(e.bpm) || !isNum(e.bars)) bad(`an entry is incomplete: ${JSON.stringify(e).slice(0, 80)}`)
    if (!isTests((e as Record<string, unknown>).opponentIn) || !isTests((e as Record<string, unknown>).referenceIn)) bad(`${(e as Record<string, unknown>).slug}: opponentIn and referenceIn must be lists of { test, brief }`)
  }
  return value as CardIndex
}

/** False when the track was played as an opponent in `test` (as `x8`): such a track is never that test's reference. */
export function mayReference(card: { opponentIn: CardTest[] }, test: string): boolean {
  return !card.opponentIn.some((o) => o.test === test)
}

/** One of the producers' quoted numbers from a card, by its label in `PRODUCER_LABELS`. */
export function quoted(card: ReferenceCard, label: keyof typeof PRODUCER_LABELS): Measure {
  const [group, name] = PRODUCER_LABELS[label]!
  return card.summary[group][name] ?? null
}
