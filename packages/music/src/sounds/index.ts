// The sound resolver and its manifests (Node side: it checks which files are present).
export {
  DRUM_LANES, LICENSES, SET_LICENSES, SOUND_SETS, SHIP_GAPS, SHIP_KIT_FOR_BANK, SHIP_PITCHED, SHIP_TRIM, SOUNDS_PATH, SampleMap, drumManifest, filesIn, inSet, namedSounds,
  pickLayer, shippingTable, velocityLayer,
  type AcousticLayers, type HasFile, type License, type Origin, type SoundSet, type DrumKit, type DrumKitLane, type LayerInfo, type NamedSound, type SampleRef,
} from './samples.ts'
export { SOUNDS_VERSION, namedFiles, soundFile, soundFileCount, type SoundFile } from './files.ts'
