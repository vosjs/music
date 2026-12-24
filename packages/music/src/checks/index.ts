// Checks of a piece that need no audio: they read the events its code produces.
export { checkNotes, chordPcs, formatNotesReport, type NotesOptions, type NotesReport, type NotesRow, type PartRole } from './notes.ts'
// The arrangement of a piece (layer map, harmonic rhythm, rhythm profiles, co-variation, ending) and its targets. Advice only.
export {
  arrangementOf, arrangementOfEvents, arrangementRows, checkArrangement, formatArrangementReport, measureOf,
  type Arrangement, type ArrangementOptions, type ArrangementPart, type ArrangementReport, type ArrangementRow,
} from './arrangement-report.ts'
export { ARRANGEMENT_TARGETS, targetsFrom, type ArrangementTarget, type MeasureSet, type TargetBasis, type TargetSource } from './arrangement-targets.ts'
export { exactArrangement, perBarConditionals, type ExactArrangement, type Layer as ArrangementLayer, type Measures as ArrangementMeasures } from './arrangement.ts'
export { classifyLanes, rhythmArrangement, type Lane as ArrangementLane, type RhythmArrangement } from './arrangement-rhythm.ts'
export { endingOf, stemAnalogues, type Ending as ArrangementEnding, type StemAnalogues } from './arrangement-stems.ts'
export { pieceEvents, type ArrRole as ArrangementRole, type PieceEvents } from './arrangement-load.ts'
// Checks of a render's audio: how clear the mix is, from the master, its stems and the events.
export {
  bandCorrelation, checkClarity, CLARITY, drumCrest, eventOnsets, formatClarityReport, highFloorDb, lowMidShare, percentile, reverbReturn,
  SOURCES as CLARITY_SOURCES, STEREO_BANDS, STOCK_GROUPS, STOCK_LOWMID, STOCK_STEREO, STOCK_STEREO_ALL, stockWindow,
  type ClarityInput, type ClarityReport, type ClarityRow, type StockGroup,
} from './clarity.ts'
export { pieceFacts, type PieceFacts, type PieceSection } from './facts.ts'
export { formatLevels, LEVEL_BLOCKS, levelsOf, type LevelOptions, type LevelRow, type Levels, type LevelTrack } from './levels.ts'
export { soundingEvents, type SoundingEvents, type SoundingEvent, type SoundingLayer } from './sounding.ts'
