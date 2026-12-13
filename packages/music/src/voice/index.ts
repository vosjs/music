// The voice engine: plays an event list ([{t, dur, value}]) in any OfflineAudioContext. Importing this
// registers the seven worklet models (filters, oscillators, the modal and plucked-string sources, the FM
// operator pair, the voice source and the wavetable oscillator). For renders that come out bit-identical run
// to run in Chrome, call installDeterministicSumming() once before building any graph.
import './worklets/vcf.ts'
import './worklets/vco.ts'
import './worklets/modal-synth.ts'
import './worklets/pluck-synth.ts'
import './worklets/fm.ts'
import './worklets/voice.ts'
import './worklets/wavetable.ts'

export {
  CAL, SYNTHS, registerFilterModel, registerOscModel, registerSourceModel, renderEngine,
  type BounceInput, type EngineInput, type FilterModel, type MixInput, type OscModel, type PlayEvent, type SourceModel,
} from './engine.ts'
export { collectAnchors, installDeterministicSumming } from './junction.ts'
export { normalize, noteToMidi, type VoicingName } from './params.ts'
