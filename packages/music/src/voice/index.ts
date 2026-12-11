// The voice engine: plays an event list ([{t, dur, value}]) in any OfflineAudioContext. Importing this
// registers the four worklet models (filters, oscillators, the modal and plucked-string sources).
import './worklets/vcf.ts'
import './worklets/vco.ts'
import './worklets/modal-synth.ts'
import './worklets/pluck-synth.ts'

export {
  CAL, SYNTHS, registerFilterModel, registerOscModel, registerSourceModel, renderEngine,
  type EngineInput, type FilterModel, type MixInput, type OscModel, type PlayEvent, type SourceModel,
} from './engine.ts'
export { normalize, noteToMidi, type VoicingName } from './params.ts'
