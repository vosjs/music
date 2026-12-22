// The sound resolver and its manifests (Node side: it checks which files are present).
export {
  DRUM_LANES, LICENSES, PACKS_PATH, PUBLIC_DOMAIN, isPublicDomain, SET_LICENSES, SOUND_SETS, UNKNOWN, SHIP_GAPS, SHIP_KIT_FOR_BANK, SHIP_PITCHED, SHIP_TRIM, SOUNDS_PATH, SampleMap, drumManifest, inSet, namedSounds,
  pickLayer, shippingTable, velocityLayer,
  type AcousticLayers, type HasFile, type License, type Origin, type SoundLicense, type SoundSet, type DrumKit, type DrumKitLane, type LayerInfo, type NamedSound, type SampleRef,
} from './samples.ts'
export { filesIn } from './dir.ts'
export { SOUNDS_VERSION, namedFiles, soundFile, soundFileCount, type SoundFile } from './files.ts'
export { SOUNDS_HOST, SOUND_RECORDS, hostedSoundUrl, isSoundPath } from './hosted.ts'
export { githubBases, isRemote, readPackMap, type Pack, type PackBank, type PackRequest } from './packs.ts'
