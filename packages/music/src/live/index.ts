// A piece alive in a page: planned from its code (planLive), then built there, the mix and every row alone
// in one pass, stretch by stretch (buildLive), or played as it is read, against the clock (playLive). For a
// browser; planLive alone also runs in Node.
export { buildLive, type BuildOptions, type LiveBuilt } from './build.ts'
export { playLive, type LiveLoaded, type LiveLoop, type LivePlayer, type LiveStarted, type PlayOptions } from './play.ts'
export { LIVE_DEFAULT_SECONDS, LIVE_FORM_MAX, PieceError, pitchOf, planLive, planStems, statementsOf, type LiveChunk, type LivePlan, type StemBy, type StemPart } from './plan.ts'
export type { Recast } from '../pattern/index.ts'
export { placeOf, placeWords, sectionName, layoutWords, type Layout, type Place, type Section } from '../pattern/layout.ts'
