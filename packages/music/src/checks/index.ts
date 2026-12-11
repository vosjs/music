// Checks of a piece that need no audio: they read the events its code produces.
export { checkNotes, chordPcs, formatNotesReport, type NotesOptions, type NotesReport, type NotesRow, type PartRole } from './notes.ts'
// Checks of a render's audio: how clear the mix is, from the master, its stems and the events.
export {
  bandCorrelation, checkClarity, CLARITY, drumCrest, eventOnsets, formatClarityReport, highFloorDb, lowMidShare, percentile, reverbReturn,
  SOURCES as CLARITY_SOURCES, STEREO_BANDS, STOCK_GROUPS, STOCK_LOWMID, STOCK_STEREO, STOCK_STEREO_ALL, stockWindow,
  type ClarityInput, type ClarityReport, type ClarityRow, type StockGroup,
} from './clarity.ts'
