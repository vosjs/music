// The sound resolver: a sound name (+ bank, n, note, velocity) -> the file that plays it. Node side only.
//
// The manifests live in this package (sounds/*.json); the audio lives in a directory handed in (`dir`:
// the folder that holds `drums/`, `racks/`, `piano/`, ...). What is here:
//  - the racks and kits (racks.json, instruments.json), the named sounds with their licence and source
//    (sounds.json: VCSL, VSCO-2-CE, Sonic Pi, FreePats and sounds made here) and the synthesized drum
//    machines (drum-kits.json: vos808, vos909, vos80s, vosclean).
//  - Drum-machine banks map onto those kits; their lanes and the acoustic kit_* sounds have velocity layers
//    (velocity picks the layer, round robin rotates inside it: layerInfo / pickLayer below).
//
// The names a piece may use follow the Tidal tradition (bank names, gm_* names). Each plays a licensed sound
// of ours; none of the public sample sets those names come from is loaded, bundled or fetched.

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import drumKitsJson from '../../sounds/drum-kits.json' with { type: 'json' }
import instrumentsJson from '../../sounds/instruments.json' with { type: 'json' }
import racksJson from '../../sounds/racks.json' with { type: 'json' }
import soundsJson from '../../sounds/sounds.json' with { type: 'json' }
import { noteToMidi } from '../voice/params.ts'
import type { Pack } from './packs.ts'

export { noteToMidi }

/** the licences a sound in the manifests may carry. 'Unlicense' is the Unlicense (https://unlicense.org), a
 *  public-domain dedication with a fallback licence that, like CC0, asks for nothing */
export const LICENSES = ['CC0 1.0', 'Unlicense', 'CC BY 4.0', 'CC BY 3.0'] as const
export type License = (typeof LICENSES)[number]
/** a sound from outside the engine (a pack loaded with samples()): the engine does not know its terms */
export const UNKNOWN = 'unknown'
export type SoundLicense = License | typeof UNKNOWN
/** the licences that dedicate a sound to the public domain and ask for nothing: CC0 and the Unlicense */
export const PUBLIC_DOMAIN: readonly License[] = ['CC0 1.0', 'Unlicense']
/** true when a sound's licence asks for nothing (no credit, no terms): CC0 1.0 or the Unlicense */
export const isPublicDomain = (license: SoundLicense) => (PUBLIC_DOMAIN as readonly string[]).includes(license)
/** A render may be held to a sound set, named by what its licences allow: `cc0` holds only sounds dedicated to
 *  the public domain (CC0 1.0, or the Unlicense, which asks for as little), so what is rendered with it can be
 *  released as CC0; `cc-by` adds the sounds that need a credit wherever they are heard. Held to none, a render
 *  plays whatever the piece names, packs from outside included. */
export type SoundSet = 'cc0' | 'cc-by'
export const SET_LICENSES: Record<SoundSet, readonly SoundLicense[]> = { cc0: PUBLIC_DOMAIN, 'cc-by': ['CC0 1.0', 'Unlicense', 'CC BY 4.0', 'CC BY 3.0'] }
export const SOUND_SETS = Object.keys(SET_LICENSES) as SoundSet[]
export const inSet = (set: SoundSet | undefined, license: SoundLicense) => !set || SET_LICENSES[set].includes(license)

/** where a sound comes from: the manifest row that plays it */
export interface Origin {
  /** the row's id: a rack or instrument (`keys.rhodes`), a named sound (`timpani`) or a drum kit (`vos909`) */
  sound: string
  license: SoundLicense
  /** who made it and where it was taken from */
  credit: string
}

/** One playable sample: a file plus how to pitch it. */
export interface SampleRef extends Origin {
  /** An explicit file index wrapped around the bank. Playback still uses modulo indexing. */
  wrappedIndex?: { requested: number; index: number; size: number }
  /** URL path under the sounds base (SOUNDS_PATH + the file's path inside the sounds directory) */
  url: string
  /** MIDI note the file sounds at when played at rate 1 (pitched sounds); undefined = unpitched (root 36) */
  root?: number
  /** loop points (seconds) of a sustained sound */
  loop?: [number, number]
  /** sustain-style playback: the gate follows the event, and the sound loops if it has loop points */
  soundfont?: boolean
  /** extra trim in dB (a sound levelled to the name it answers to) */
  trim?: number
}

type Bank = string[] | Record<string, string>
interface SetMap { base: string; banks: Record<string, Bank> }

// ---------------------------------------------------------------------------------------------
// the racks and kits as sounds

/** the URL path the render page fetches a sound file under */
export const SOUNDS_PATH = '/sounds/'
/** URL path the files of packs from outside are served under */
export const PACKS_PATH = '/packs/'
const LIB = SOUNDS_PATH

/** pitched library instruments: Strudel-style name -> rack/sampler id (one velocity layer: the middle one) */
const STUDIO_PITCHED: Record<string, string> = {
  rhodes: 'keys.rhodes', grand: 'piano.grand', grand_pedal: 'piano.grand.sus', salamander: 'piano.salamander',
  guitar_clean: 'guitar.clean', bass_finger: 'bass.finger', bass_upright: 'bass.upright', sax_alto: 'sax.alto',
  organ_drawbar: 'organ.drawbar', organ_perc: 'organ.percussive', strings_ensemble: 'strings.ensemble',
  harp_concert: 'harp', glock_bright: 'glock',
}
/** the racks whose velocity layers `vlayers(1)` opens (name in STUDIO_PITCHED): velocity picks the layer at the
 *  rack's own split points, takes rotate inside it, and the layer is levelled to the middle one on its note (the one
 *  these names play without vlayers), so the layer changes the timbre and gain x velocity still sets the level.
 *  A rack may hold a fuller set for vlayers than it plays by default (racks.json `vlayers` / `vnoteDb`: sax_alto's
 *  every semitone in two layers), and a whole recording for `vlayers(2)` (`vlayers2` / `vnoteDb2`: bass_finger's
 *  four layers x four takes); vlayers(2) on a rack without one plays its vlayers(1) set */
export const RACK_LAYER_NAMES = ['grand', 'grand_pedal', 'guitar_clean', 'bass_finger', 'bass_upright', 'sax_alto'] as const
/** a rack's velocity layers as a pitched layered sound: files[layer][take] = {note: file}; `hivel` the top velocity
 *  of each layer; noteDb[note][layer] the loudest-100 ms level (dB) of the layer's first take on that note */
export interface RackLayers { layers: number; rr: number; refLayer: number; layerDb: number[]; noteDb?: Record<string, number[]>; hivel: number[]; files: Record<string, string>[][] }
/** the key of a rack's vlayers(2) set in the racks table */
const FULL_SET = '@2'
const KIT_LANES: Record<string, string> = { kick: 'bd', snare: 'sd', clap: 'cp', hat: 'hh', ohat: 'oh', perc: 'rim', shaker: 'sh', tom: 'lt', crash: 'cr' }

const originOf = (i: any): Origin => {
  if (!LICENSES.includes(i.license)) throw new Error(`the sound ${i.id} has no known licence (${i.license})`)
  return { sound: i.id, license: i.license, credit: i.credit }
}

function libraryBanks(): { banks: Record<string, Bank>; origins: Record<string, Origin>; racks: Record<string, RackLayers> } {
  const banks: Record<string, Bank> = {}
  const origins: Record<string, Origin> = {}
  const rackLayers: Record<string, RackLayers> = {}
  const racks = (racksJson as any).instruments as any[]
  const insts = (instrumentsJson as any).instruments as any[]
  const byId = new Map<string, any>([...racks, ...insts].map((i) => [i.id, i]))
  for (const [name, id] of Object.entries(STUDIO_PITCHED)) {
    const i = byId.get(id)
    if (!i) continue
    if (i.layers) banks[name] = { ...i.layers[Math.floor(i.layers.length / 2)].rr[0] }
    else if (i.samples) banks[name] = { ...i.samples }
    if (banks[name]) origins[name] = originOf(i)
    if ((RACK_LAYER_NAMES as readonly string[]).includes(name)) {
      const set = (L: { hivel: number; rr: Record<string, string>[] }[], noteDb: Record<string, number[]> | undefined): RackLayers => {
        const rr = Math.min(...L.map((l) => l.rr.length))
        const notes = noteDb ? Object.keys(noteDb) : []
        const layerDb = L.map((_, li) => (notes.length ? notes.reduce((a, k) => a + noteDb![k][li], 0) / notes.length : 0))
        return { layers: L.length, rr, refLayer: Math.floor(L.length / 2), layerDb, noteDb, hivel: L.map((l) => l.hivel), files: L.map((l) => l.rr.slice(0, rr)) }
      }
      if (i.vlayers) rackLayers[name] = set(i.vlayers, i.vnoteDb)
      else if (i.layers && i.layers.length > 1) rackLayers[name] = set(i.layers, i.noteDb)
      if (i.vlayers2) rackLayers[`${name}${FULL_SET}`] = set(i.vlayers2, i.vnoteDb2)
    }
  }
  for (const i of insts) {
    if (i.kind !== 'kit' || !i.samples) continue
    const bank = i.id === 'kit.acoustic' ? 'acoustic' : 'studio'
    for (const [lane, f] of Object.entries(i.samples as Record<string, string>)) if (KIT_LANES[lane]) { banks[`${bank}_${KIT_LANES[lane]}`] = [f]; origins[`${bank}_${KIT_LANES[lane]}`] = originOf(i) }
  }
  banks.vinyl = ['fx/vinyl.wav']
  origins.vinyl = originOf(byId.get('texture.vinyl'))
  return { banks, origins, racks: rackLayers }
}

/** velocity (0..1) -> layer index at the layers' own top velocities (a rack's split points) */
export function velocityLayerAt(velocity: unknown, hivel: number[]): number {
  let v = velocity as any
  if (v && typeof v === 'object' && Array.isArray(v.lane)) v = v.lane[0]
  const x = v === undefined || v === null ? 1 : Number(v)
  if (!Number.isFinite(x)) return hivel.length - 1
  for (let i = 0; i < hivel.length; i++) if (x <= hivel[i] + 1e-9) return i
  return hivel.length - 1
}

/** One named sound (sounds/sounds.json): its files, how it plays, and where it came from. */
export interface NamedSound {
  /** pitched: note name -> file; unpitched: list (n picks, wrapping) */
  files: string[] | Record<string, string>
  /** soundfont-style playback (the GM names): the gate follows the event, loops if `loops` has the note */
  sustain?: boolean
  /** loop points (seconds) per note; layered sounds: per file path */
  loops?: Record<string, [number, number]>
  /** pitched velocity layers (the mallets and flutes): files[layer][take] = {note: file}; `files` is the
   *  top layer's first take. Velocity picks the layer (even split, as for the drum kits), takes rotate, and
   *  noteDb[note][layer] compensates the chosen layer to refLayer's level on that note (the layer changes the
   *  timbre, not the level curve); layerDb is the mean over notes */
  layered?: { layers: number; rr: number; refLayer: number; layerDb: number[]; noteDb?: Record<string, number[]>; files: Record<string, string>[][] }
  source: string
  license: string
  url: string
  checked: string
  /** a credit per file (file path -> who made it and where it came from), where the sound gathers files from
   *  several sources; a render lists the file's own credit in place of the sound's */
  credits?: Record<string, string>
}
/** is this file (a path inside the sounds directory) there? */
export type HasFile = (path: string) => boolean
export const filesIn = (dir: string): HasFile => (path) => existsSync(join(dir, path))

export function namedSounds(has: HasFile): Record<string, NamedSound> {
  const all = (soundsJson as any).sounds as Record<string, NamedSound>
  // only sounds whose files exist (the audio is not in git)
  const paths = (s: NamedSound) => [...(Array.isArray(s.files) ? s.files : Object.values(s.files)), ...(s.layered?.files.flat().flatMap((x) => Object.values(x)) ?? [])]
  return Object.fromEntries(Object.entries(all).filter(([, s]) => paths(s).every((x) => has(x))))
}

// ---------------------------------------------------------------------------------------------
// the synthesized drum machines (sounds/drum-kits.json)

/** lanes every vos drum machine has (all the lanes Strudel's machines use) */
export const DRUM_LANES = ['bd', 'sd', 'hh', 'oh', 'cp', 'rim', 'lt', 'mt', 'ht', 'cr', 'rd', 'cb', 'sh', 'perc'] as const
export interface DrumKitLane { what: string; tune?: string; pitchHz?: number; files: string[]; layers: number; rr: number; layerDb: number[]; targetDb: number }
export interface DrumKit { license: License; credit: string; title: string; stands_for: string; gainDb: number; lanes: Record<string, DrumKitLane> }
/** velocity-layer layout of an n-indexed sound: n = (group x layers + layer) x rr + take */
export interface AcousticLayers { groups: number; layers: number; rr: number; refLayer: number; layerDb: number[][] }
interface DrumManifest { kits: Record<string, DrumKit>; acoustic: Record<string, AcousticLayers> }
export function drumManifest(has: HasFile): DrumManifest {
  const m = drumKitsJson as unknown as DrumManifest
  // only kits whose audio is present
  const kits = Object.fromEntries(Object.entries(m.kits).filter(([, k]) => Object.values(k.lanes).every((l) => l.files.every((x) => has(x)))))
  return { kits, acoustic: m.acoustic ?? {} }
}

// ---------------------------------------------------------------------------------------------
// shipping map: what each Strudel name used in our files plays here

/** Strudel drum machine -> vos kit (ship set). The kits' own names (`vos909`, ...) play their kit;
 *  `studio` / `acoustic` are the studio's library kits; any other bank plays vosclean. */
export const SHIP_KIT_FOR_BANK: Record<string, string> = {
  RolandTR909: 'vos909', RolandTR808: 'vos808',
  // analog / early machines: the 808-style kit
  RolandTR606: 'vos808', RolandCompurhythm78: 'vos808', RolandCompurhythm1000: 'vos808', RolandCompurhythm8000: 'vos808',
  KorgKR55: 'vos808', KorgKPR77: 'vos808', KorgMinipops: 'vos808', BossDR55: 'vos808', RhythmAce: 'vos808',
  SimmonsSDS400: 'vos808', SimmonsSDS5: 'vos808', UnivoxMicroRhythmer12: 'vos808', SakataDPM48: 'vos808', DoepferMS404: 'vos808',
  // 80s sample machines: the LinnDrum / 80s kit
  LinnDrum: 'vos80s', LinnLM1: 'vos80s', LinnLM2: 'vos80s', Linn9000: 'vos80s', AkaiLinn: 'vos80s', OberheimDMX: 'vos80s',
  EmuDrumulator: 'vos80s', EmuSP12: 'vos80s', SequentialCircuitsDrumtracks: 'vos80s', SequentialCircuitsTom: 'vos80s',
  RolandTR707: 'vos80s', RolandTR727: 'vos80s', RolandTR505: 'vos80s', RolandTR626: 'vos80s', YamahaRX5: 'vos80s', YamahaRX21: 'vos80s',
  KorgDDM110: 'vos80s', CasioRZ1: 'vos80s', BossDR110: 'vos80s', BossDR220: 'vos80s', AlesisHR16: 'vos80s', XdrumLM8953: 'vos80s',
  // the MPC60 bank is acoustic-sounding hits: the studio's acoustic kit, as before
  AkaiMPC60: 'acoustic',
  vos808: 'vos808', vos909: 'vos909', vos80s: 'vos80s', vosclean: 'vosclean',
  studio: 'studio', acoustic: 'acoustic',
}
const DEFAULT_KIT = 'vosclean'
/** lanes some kits lack, mapped to the closest lane they have (vos kits: only Strudel's odd lanes) */
const LANE_FALLBACK: Record<string, string> = { mt: 'lt', ht: 'lt', cr: 'cr', rd: 'oh', cb: 'rim', perc: 'rim', misc: 'perc', fx: 'cr', tb: 'sh' }
const LANE_FALLBACK_STUDIO: Record<string, string> = { ...LANE_FALLBACK, misc: 'rim' }

/** what a layered sound is (ship set): the bank key, its layout and per-layer loudness */
export interface LayerInfo extends AcousticLayers {
  key: string
  /** 'take': n picks the round-robin take inside the velocity layer (drum-machine banks, Strudel's `bd:3`);
   *  'file': n is the file index itself and overrides the velocity layer (kit_* sounds, as documented) */
  nMode: 'take' | 'file'
}
/** velocity (0..1) -> layer index; the layers split the range evenly (4 layers: <0.25, <0.5, <0.75, rest) */
export function velocityLayer(velocity: unknown, layers: number): number {
  let v = velocity as any
  if (v && typeof v === 'object' && Array.isArray(v.lane)) v = v.lane[0]
  const x = v === undefined || v === null ? 1 : Number(v)
  if (!Number.isFinite(x)) return layers - 1
  return Math.max(0, Math.min(layers - 1, Math.floor(x * layers)))
}
/** one layered hit: the file (n) and the level compensation (dB) that keeps the played level = gain x
 *  velocity as in Strudel (the layer changes the timbre, not the level curve). `take(count)` returns the
 *  round-robin take for this hit, or null for "no rotation". Explicit n in 'file' mode: that file, natural
 *  level (exactly what it played before layering existed). */
export function pickLayer(info: LayerInfo, v: Record<string, any>, take: (group: number, layer: number) => number | null): { n: number; trimDb: number; layer: number } {
  const per = info.layers * info.rr
  const total = info.groups * per
  if (v.n !== undefined && info.nMode === 'file') {
    const n = ((Math.floor(Number(v.n)) % total) + total) % total
    const group = Math.floor(n / per), layer = Math.floor((n % per) / info.rr)
    const k = take(group, layer)
    const t = k === null ? n % info.rr : (n % info.rr + k) % info.rr
    return { n: (group * info.layers + layer) * info.rr + t, trimDb: 0, layer }
  }
  const layer = velocityLayer(v.velocity, info.layers)
  const base = v.n !== undefined ? ((Math.floor(Number(v.n)) % info.rr) + info.rr) % info.rr : 0
  // 'file' mode without n plays group 0 (kit_tom: the high tom); 'take' mode has one group
  const group = 0
  const k = take(group, layer)
  const t = k === null ? base : (base + k) % info.rr
  const row = info.layerDb[group]
  return { n: (group * info.layers + layer) * info.rr + t, trimDb: row[info.refLayer] - row[layer], layer }
}

/** pitched GM / Strudel names -> library sound (name in libraryBanks) */
export const SHIP_PITCHED: Record<string, string> = {
  piano: 'grand', gm_piano: 'grand', gm_epiano1: 'rhodes', rhodes: 'rhodes',
  gm_electric_bass_finger: 'bass_finger', bass_finger: 'bass_finger', gm_acoustic_bass: 'bass_upright', gm_contrabass: 'bass_upright',
  gm_electric_guitar_clean: 'guitar_clean', guitar_clean: 'guitar_clean',
  gm_string_ensemble_1: 'strings_ensemble', gm_string_ensemble_2: 'strings_ensemble', strings_ensemble: 'strings_ensemble',
  gm_glockenspiel: 'glock_bright', glock_bright: 'glock_bright', grand_pedal: 'grand_pedal',
  gm_alto_sax: 'sax_alto', gm_drawbar_organ: 'organ_drawbar', gm_percussive_organ: 'organ_perc', gm_orchestral_harp: 'harp_concert',
}
/** level trims (dB) for shipping substitutes: LUFS of the Strudel sound minus LUFS of ours on the same
 *  hit/note (measured with both sample sets through this engine). The vos drum kits need none for the
 *  machines they stand in for: their lanes are levelled to them when built. */
export const SHIP_TRIM: Record<string, number> = {
  // vos drum kits: what is left after levelling (very short hits), measured 2026-12-09
  RolandTR909_rim: 0.7, RolandTR808_rim: 3, RolandTR808_sh: -2.3, RolandTR808_perc: 0.7, LinnDrum_rim: 0.7, LinnDrum_sh: -0.5,
'AkaiMPC60_bd': 1.2, 'AkaiMPC60_sd': 7.1, 'AkaiMPC60_cp': 3.2, 'AkaiMPC60_hh': 4.2, 'AkaiMPC60_oh': 2.7, 'AkaiMPC60_rim': 12, 'AkaiMPC60_lt': -2.9, 'AkaiMPC60_mt': 0.1, 'AkaiMPC60_ht': 0, 'AkaiMPC60_cr': 9, 'piano': -0.1, 'gm_epiano1': -2.1, 'gm_electric_bass_finger': 3.9, 'gm_acoustic_bass': 0.5, 'gm_contrabass': -2.6, 'gm_string_ensemble_1': 14, 'gm_string_ensemble_2': 14, 'gm_glockenspiel': 9.5,
  // Strudel-name substitutes
  gm_pad_warm: 7.5, gm_choir_aahs: 2.7, gm_synth_choir: 4.5, gm_vibraphone: 21.8, gm_french_horn: 8.4, gm_muted_trumpet: 14.3,
  gm_taiko_drum: 12.1, gm_clavinet: 21.3, timpani: 0, gong: 0, tambourine: 0, realclaps: 4.4, amencutup: -1.8, breaks165: -1.9,
  glitch: -5.2, glitch2: 18.2, noise2: 3.1, click: 0.8, bleep: 3.1, speakspell: 0.4,
  // mallets and flutes (2026-12-10): what their level match (limit 0:
  // vs gm_vibraphone / sax_alto) left short of the files' peaks; played as trim so the attacks are not limited
  marimba: 3.9, xylophone: 9.4, glockenspiel: 14.4, flute: 9.7, flute_nv: 7.8, flute_stac: 3.8 }

/** names our files use that have no licensed equivalent yet (rendered silent with ship samples).
 *  The former gaps (gm_pad_warm, gm_choir_aahs, timpani, amencutup, ...) are filled by
 *  sounds/sounds.json; this lists what a missing fetch means. */
export const SHIP_GAPS: Record<string, string> = {
  x: 'unknown sound',
}

// ---------------------------------------------------------------------------------------------

export class SampleMap {
  private maps: SetMap[] = []
  private subs: Record<string, NamedSound> = {}
  private origins: Record<string, Origin> = {}
  private racks: Record<string, RackLayers> = {}
  /** `has`: which sound files are there (filesIn(dir) for a directory). A sound whose files are missing is
   *  treated as unknown. */
  constructor(readonly has: HasFile) {}

  private drums: DrumManifest = { kits: {}, acoustic: {} }

  init() {
    // the first map that knows a name plays it, so the first origin recorded for a name is the one that holds
    const add = (banks: Record<string, Bank>, origin: (key: string) => Origin) => {
      this.maps.push({ base: LIB, banks })
      for (const key of Object.keys(banks)) this.origins[key] ??= origin(key)
    }
    const lib = libraryBanks()
    add(lib.banks, (k) => lib.origins[k])
    this.racks = Object.fromEntries(Object.entries(lib.racks).filter(([, r]) => r.files.flat().every((g) => Object.values(g).every((f) => this.has(f)))))
    this.subs = namedSounds(this.has)
    add(Object.fromEntries(Object.entries(this.subs).map(([k, v]) => [k, v.files])), (k) => {
      const v = this.subs[k]
      if (!LICENSES.includes(v.license as License)) throw new Error(`the sound ${k} has no known licence (${v.license})`)
      return { sound: k, license: v.license as License, credit: `${v.source} — ${v.url}` }
    })
    this.drums = drumManifest(this.has)
    const banks: Record<string, Bank> = {}
    const kitOf: Record<string, string> = {}
    for (const [kit, k] of Object.entries(this.drums.kits)) for (const [lane, l] of Object.entries(k.lanes)) { banks[`${kit}_${lane}`] = l.files; kitOf[`${kit}_${lane}`] = kit }
    add(banks, (k) => ({ sound: kitOf[k], license: this.drums.kits[kitOf[k]].license, credit: this.drums.kits[kitOf[k]].credit }))
    return this
  }

  private find(key: string): { base: string; bank: Bank } | null {
    for (const m of this.maps) if (m.banks[key]) return { base: m.base, bank: m.banks[key] }
    return null
  }

  private packKeys = new Set<string>()
  private packFiles = new Map<string, { pack: Pack; file: string }>()

  /** This map with packs from outside added. The engine's own sounds keep their names: a pack adds the names
   *  the engine does not have (a `Bank_lane` name answers to .bank() where the engine has no kit for the
   *  bank). Each pack file is served under a path of its own (packFile reads it back), since a file name from
   *  outside can hold anything. */
  withPacks(packs: Pack[]): SampleMap {
    if (!packs.length) return this
    const m = new SampleMap(this.has)
    m.maps = [...this.maps]
    m.origins = { ...this.origins }
    m.subs = this.subs
    m.racks = this.racks
    m.drums = this.drums
    packs.forEach((pack, i) => {
      const base = `${PACKS_PATH}${i}/`
      const banks: Record<string, Bank> = {}
      let k = 0
      const serve = (file: string) => {
        const name = `${k++}${/\.[A-Za-z0-9]+$/.exec(file)?.[0] ?? ''}`
        m.packFiles.set(base + name, { pack, file })
        return name
      }
      for (const [key, bank] of Object.entries(pack.banks)) {
        if (m.origins[key]) continue
        banks[key] = Array.isArray(bank) ? bank.map(serve) : Object.fromEntries(Object.entries(bank).map(([note, f]) => [note, serve(f)]))
        m.origins[key] = { sound: key, license: UNKNOWN, credit: pack.from }
        m.packKeys.add(key)
      }
      m.maps.push({ base, banks })
    })
    return m
  }

  /** the pack and file behind a served pack path, if it is one */
  packFile(url: string): { pack: Pack; file: string } | undefined {
    return this.packFiles.get(url)
  }

  /** the bank key a sound plays from in this set, or null */
  private keyFor(s: string, bank?: string): string | null {
    if (bank) {
      if (!SHIP_KIT_FOR_BANK[bank] && this.packKeys.has(`${bank}_${s}`)) return `${bank}_${s}`
      let kit = SHIP_KIT_FOR_BANK[bank] ?? DEFAULT_KIT
      // vos kits not built: the studio kit, as before they existed
      if (kit.startsWith('vos') && !this.drums.kits[kit]) kit = 'studio'
      const fb = kit === 'studio' || kit === 'acoustic' ? LANE_FALLBACK_STUDIO : LANE_FALLBACK
      for (const lane of [s, fb[s]]) if (lane && this.find(`${kit}_${lane}`)) return `${kit}_${lane}`
      return null
    }
    if (SHIP_PITCHED[s]) return SHIP_PITCHED[s]
    if (this.find(s)) return s
    return null
  }

  /** velocity layers of this event's sound (ship set only): vos drum-kit lanes and the acoustic kit_*
   *  sounds; null for everything else (and for the whole test set) */
  layerInfo(v: Record<string, any>): LayerInfo | null {
    const s = String(v.s)
    const key = this.keyFor(s, v.bank)
    if (!key) return null
    const m = /^(vos[a-z0-9]+)_([a-z]+)$/.exec(key)
    if (m && v.bank) {
      const l = this.drums.kits[m[1]]?.lanes[m[2]]
      if (l) return { key, groups: 1, layers: l.layers, rr: l.rr, refLayer: l.layers - 1, layerDb: [l.layerDb], nMode: 'take' }
    }
    const a = !v.bank ? this.drums.acoustic[key] : undefined
    if (a && this.subs[key]) return { key, ...a, nMode: 'file' }
    return null
  }

  /** velocity layers of a pitched sound (ship set: the `layered` sounds of sounds/sounds.json, and with `vlayers` set
   *  the racks of RACK_LAYER_NAMES), else null. `hivel`: the layers' own split points (racks), else an even split */
  pitchedLayers(v: Record<string, any>): { key: string; layers: number; rr: number; refLayer: number; layerDb: number[]; hivel?: number[] } | null {
    if (v.bank) return null
    const key = this.keyFor(String(v.s), v.bank)
    const L = key ? this.subs[key]?.layered : undefined
    if (L) return { key: key!, layers: L.layers, rr: L.rr, refLayer: L.refLayer, layerDb: L.layerDb }
    const R = key ? this.rackFor(key, v) : undefined
    return R ? { key: key!, layers: R.layers, rr: R.rr, refLayer: R.refLayer, layerDb: R.layerDb, hivel: R.hivel } : null
  }

  /** the rack layers vlayers opens for this event: vlayers(2) the whole recording where the rack has one */
  private rackFor(key: string, v: Record<string, any>): RackLayers | undefined {
    if (!rackLayersOn(v)) return undefined
    return (Number(v.vlayers) >= 2 ? this.racks[`${key}${FULL_SET}`] : undefined) ?? this.racks[key]
  }

  /** resolve one event's sample; null = unknown / no source in this set. `pick`: the velocity layer and take of
   *  a layered pitched sound (pitchedLayers) */
  resolve(v: Record<string, any>, pick?: { layer: number; take: number }): SampleRef | null {
    const s = String(v.s)
    const key = this.keyFor(s, v.bank)
    if (!key) return null
    const { base, bank } = this.find(key)!
    const origin = this.origins[key]
    let trim: number | undefined = SHIP_TRIM[v.bank ? `${v.bank}_${s}` : s]
    // vos drum kits: the files carry headroom (gainDb gives it back)
    const kitGain = v.bank ? this.drums.kits[key.replace(/_[a-z]+$/, '')]?.gainDb : undefined
    if (kitGain) trim = (trim ?? 0) + kitGain
    const sub = !v.bank ? this.subs[key] : undefined
    if (Array.isArray(bank)) {
      const n = Math.floor(Number(v.n ?? 0))
      const index = ((n % bank.length) + bank.length) % bank.length
      const f = bank[index]
      const wrap = n === index ? {} : { wrappedIndex: { requested: n, index, size: bank.length } }
      return { ...origin, ...wrap, ...(sub?.credits?.[f] ? { credit: sub.credits[f] } : {}), url: base + f, trim, soundfont: sub?.sustain }
    }
    // pitched map: the closest recorded note
    const midi = noteToMidi(v.note ?? (v.n !== undefined ? Number(v.n) + 60 : 60))
    let best = '', bd = Infinity
    for (const k of Object.keys(bank)) {
      const d = Math.abs(noteToMidi(k) - midi)
      if (d < bd) { bd = d; best = k }
    }
    const lay = pick && (sub?.layered ?? (!v.bank ? this.rackFor(key, v) : undefined))
    if (lay) {
      const layer = Math.min(lay.layers - 1, pick.layer)
      const map = lay.files[layer][pick.take % lay.rr]
      // (a rack layer may hold other notes than the middle one, and a rack's vlayers set more notes than it plays by
      // default: the closest of its own)
      if (!map[best] || Object.keys(map).length !== Object.keys(bank).length) {
        let bd2 = Infinity
        for (const k of Object.keys(map)) { const d = Math.abs(noteToMidi(k) - midi); if (d < bd2) { bd2 = d; best = k } }
      }
      const f = map[best]
      const db = lay.noteDb?.[best] ?? lay.layerDb
      return { ...origin, ...(sub?.credits?.[f] ? { credit: sub.credits[f] } : {}), url: base + f, root: noteToMidi(best), trim: (trim ?? 0) + db[lay.refLayer] - db[layer], soundfont: sub?.sustain, loop: sub?.loops?.[f] }
    }
    // a sound that credits each file (a pack of one-shots) credits the one played
    const cr = sub?.credits?.[bank[best]]
    return { ...origin, ...(cr ? { credit: cr } : {}), url: base + bank[best], root: noteToMidi(best), trim, soundfont: sub?.sustain, loop: sub?.loops?.[best] ?? sub?.loops?.[bank[best]] }
  }

  /** how many takes (files) a sampled sound has in this set (round robin); 1 for pitched maps */
  takes(v: Record<string, any>): number {
    const key = this.keyFor(String(v.s), v.bank)
    if (!key) return 1
    const { bank } = this.find(key)!
    return Array.isArray(bank) ? bank.length : 1
  }

}

/** is `vlayers` on for this event (a number above 0)? */
export const rackLayersOn = (v: Record<string, any>): boolean => v.vlayers !== undefined && v.vlayers !== null && Number(v.vlayers) > 0

/** The shipping map as a table, for docs: Strudel name -> source (or gap). */
export function shippingTable(has: HasFile, names: string[], banks: string[]): { name: string; source: string }[] {
  const lib = libraryBanks().banks
  const rows: { name: string; source: string }[] = []
  for (const b of banks) {
    const kit = SHIP_KIT_FOR_BANK[b] ?? DEFAULT_KIT
    rows.push({ name: `bank ${b}`, source: kit.startsWith('vos')
      ? `${kit} (synthesized here, sounds/drum-kits.json): ${DRUM_LANES.join(' ')}; 4 velocity layers x 4 round robins`
      : `kit.${kit === 'studio' ? 'electronic' : 'acoustic'} lanes (bd sd cp hh oh rim sh lt cr; mt/ht -> lt)` })
  }
  const subs = namedSounds(has)
  for (const n of names) {
    if (subs[n]) { rows.push({ name: n, source: `${subs[n].source} (${subs[n].license})` }); continue }
    const k = SHIP_PITCHED[n] ?? (lib[n] ? n : undefined)
    if (k) {
      const id = STUDIO_PITCHED[k] ?? (k === 'vinyl' ? 'fx/vinyl.wav' : k)
      rows.push({ name: n, source: id })
    } else rows.push({ name: n, source: `GAP: ${SHIP_GAPS[n] ?? 'no licensed source'}` })
  }
  return rows
}
