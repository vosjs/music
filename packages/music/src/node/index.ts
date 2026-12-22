// Rendering from Node: the voice engine in a headless browser, and a piece's code to a finished master.
export { cacheDir, voiceBundle } from './bundle.ts'
export { launchBrowser, type LaunchOptions } from './launch.ts'
export { barSpan, excerptEvents, excerptOf, parseBars, renderPiece, type Excerpt, type Provenance, type RenderPieceOptions, type RenderPieceResult } from './piece.ts'
export { peakDb, planStems, renderStems, stemResidualDb, type RenderStemsOptions, type RenderStemsResult, type Stem, type StemBy, type StemPart, type StemProvenance } from './stems.ts'
export { defaultSoundsDir, renderDiff, renderEvents, SoundSetError, type BounceRequest, type PlayedFile, type RenderEventsOptions, type RenderEventsResult, type VoiceEvent } from './render.ts'
export { BUS_SETTINGS, ignoredSettings, lostFiles, MASTER_SETTINGS } from './ignored.ts'
export { loadPacks, readPackFile } from './packs.ts'
export { pieceForm, type PieceForm, type PieceFormOptions } from './form.ts'
