// The pattern language: Strudel's notation (mini-notation, pattern functions, controls) on an
// MIT implementation. `evaluate(code).events(seconds)` gives the event list the voice engine plays.
export { Fraction, F } from './fraction.ts'
export { TimeSpan, Hap } from './span.ts'
export * from './pattern.ts'
export { mini } from './mini.ts'
export { CONTROL_NAMES, controlFn, controlFunctions } from './controls.ts'
export { library } from './library.ts'
export { lead, line, cast, recasting, approachNotes, parseChord, voiceLead, type LeadOptions, type ApproachOptions, type ChordInfo, type Cast, type Recast } from './compose.ts'
export { readSections, placeOf, placeWords, sectionName, layoutWords, type Layout, type Section, type Place, type SectionOptions } from './layout.ts'
export { wchoose, chooseCycles, randcat, wchooseCycles, wrandcat, squeeze } from './variation.ts'
export { Lane, Mixer, ramp, resolveLanes, sampleNumber, shapeProgress, CONTROL_DT, type Automation } from './automation.ts'
export { INSTRUMENT_NAMES, type InstrumentOptions } from './instruments.ts'
export { evaluate, queryEvents, transpile, type Bounce, type PartInfo, type Piece, type PatternEvent, type Seat } from './evaluate.ts'
export { randAt, perlinAt, setRandomShift } from './random.ts'
export { noteToMidi, midiToFlatName, scaleNote, voiceChord, unknownChords } from './theory.ts'

import { controlFunctions as cf } from './controls.ts'
/** The common constructors as named exports. */
export const s = cf.s
export const sound = cf.sound
export const n = cf.n
export const note = cf.note
export const chord = cf.chord
export const freq = cf.freq
