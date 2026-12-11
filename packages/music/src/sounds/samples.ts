// The sound resolver: a sound name (+ bank, n, note, velocity) -> the file that plays it. Node side only.
//
// The manifests live in this package (sounds/*.json); the audio lives in a directory handed in (`dir`:
// the folder that holds `drums/`, `racks/`, `piano/`, ...). What is here:
//  - the racks and kits (racks.json, instruments.json), the named sounds with their licence and source
//    (sounds.json: VCSL, VSCO-2-CE, Sonic Pi, FreePats and sounds made here) and the synthesized drum
//    machines (drum-kits.json: accord808, accord909, accord80s, accordclean).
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

/** the licences a sound in the manifests may carry */
export const LICENSES = ['CC0 1.0', 'CC BY 4.0', 'CC BY 3.0'] as const
export type License = (typeof LICENSES)[number]
/** a sound from outside the engine (a pack loaded with samples()): the engine does not know its terms */
export const UNKNOWN = 'unknown'
export type SoundLicense = License | typeof UNKNOWN
/** A render may be held to a sound set, named by what its licences allow: `cc0` holds only CC0 sounds, so
 *  what is rendered with it can be released as CC0; `cc-by` adds the sounds that need a credit wherever they
 *  are heard. Held to none, a render plays whatever the piece names, packs from outside included. */
export type SoundSet = 'cc0' | 'cc-by'
export const SET_LICENSES: Record<SoundSet, readonly SoundLicense[]> = { cc0: ['CC0 1.0'], 'cc-by': ['CC0 1.0', 'CC BY 4.0', 'CC BY 3.0'] }
export const SOUND_SETS = Object.keys(SET_LICENSES) as SoundSet[]
export const inSet = (set: SoundSet | undefined, license: SoundLicense) => !set || SET_LICENSES[set].includes(license)

/** where a sound comes from: the manifest row that plays it */
export interface Origin {
  /** the row's id: a rack or instrument (`keys.rhodes`), a named sound (`timpani`) or a drum kit (`accord909`) */
  sound: string
  license: SoundLicense
  /** who made it and where it was taken from */
  credit: string
}

/** One playable sample: a file plus how to pitch it. */
export interface SampleRef extends Origin {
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
const KIT_LANES: Record<string, string> = { kick: 'bd', snare: 'sd', clap: 'cp', hat: 'hh', ohat: 'oh', perc: 'rim', shaker: 'sh', tom: 'lt', crash: 'cr' }

const originOf = (i: any): Origin => {
  if (!LICENSES.includes(i.license)) throw new Error(`the sound ${i.id} has no known licence (${i.license})`)
  return { sound: i.id, license: i.license, credit: i.credit }
}

function libraryBanks(): { banks: Record<string, Bank>; origins: Record<string, Origin> } {
  const banks: Record<string, Bank> = {}
  const origins: Record<string, Origin> = {}
  const racks = (racksJson as any).instruments as any[]
  const insts = (instrumentsJson as any).instruments as any[]
  const byId = new Map<string, any>([...racks, ...insts].map((i) => [i.id, i]))
  for (const [name, id] of Object.entries(STUDIO_PITCHED)) {
    const i = byId.get(id)
    if (!i) continue
    if (i.layers) banks[name] = { ...i.layers[Math.floor(i.layers.length / 2)].rr[0] }
    else if (i.samples) banks[name] = { ...i.samples }
    if (banks[name]) origins[name] = originOf(i)
  }
  for (const i of insts) {
    if (i.kind !== 'kit' || !i.samples) continue
    const bank = i.id === 'kit.acoustic' ? 'acoustic' : 'studio'
    for (const [lane, f] of Object.entries(i.samples as Record<string, string>)) if (KIT_LANES[lane]) { banks[`${bank}_${KIT_LANES[lane]}`] = [f]; origins[`${bank}_${KIT_LANES[lane]}`] = originOf(i) }
  }
  banks.vinyl = ['fx/vinyl.wav']
  origins.vinyl = originOf(byId.get('texture.vinyl'))
  return { banks, origins }
}

/** One named sound (sounds/sounds.json): its files, how it plays, and where it came from. */
export interface NamedSound {
  /** pitched: note name -> file; unpitched: list (n picks, wrapping) */
  files: string[] | Record<string, string>
  /** soundfont-style playback (the GM names): the gate follows the event, loops if `loops` has the note */
  sustain?: boolean
  /** loop points (seconds) per note; layered sounds: per file path */
  loops?: Record<string, [number, number]>
  /** pitched velocity layers (accord's mallets and flutes): files[layer][take] = {note: file}; `files` is the
   *  top layer's first take. Velocity picks the layer (even split, as for the drum kits), takes rotate, and
   *  noteDb[note][layer] compensates the chosen layer to refLayer's level on that note (the layer changes the
   *  timbre, not the level curve); layerDb is the mean over notes */
  layered?: { layers: number; rr: number; refLayer: number; layerDb: number[]; noteDb?: Record<string, number[]>; files: Record<string, string>[][] }
  source: string
  license: string
  url: string
  checked: string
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

/** lanes every accord drum machine has (all the lanes Strudel's machines use) */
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
// shipping map: what each Strudel name used in our files plays in accord

/** Strudel drum machine -> accord kit (ship set). accord's own names (`accord909`, ...) play their kit;
 *  `studio` / `acoustic` are the studio's library kits; any other bank plays accordclean. */
export const SHIP_KIT_FOR_BANK: Record<string, string> = {
  RolandTR909: 'accord909', RolandTR808: 'accord808',
  // analog / early machines: the 808-style kit
  RolandTR606: 'accord808', RolandCompurhythm78: 'accord808', RolandCompurhythm1000: 'accord808', RolandCompurhythm8000: 'accord808',
  KorgKR55: 'accord808', KorgKPR77: 'accord808', KorgMinipops: 'accord808', BossDR55: 'accord808', RhythmAce: 'accord808',
  SimmonsSDS400: 'accord808', SimmonsSDS5: 'accord808', UnivoxMicroRhythmer12: 'accord808', SakataDPM48: 'accord808', DoepferMS404: 'accord808',
  // 80s sample machines: the LinnDrum / 80s kit
  LinnDrum: 'accord80s', LinnLM1: 'accord80s', LinnLM2: 'accord80s', Linn9000: 'accord80s', AkaiLinn: 'accord80s', OberheimDMX: 'accord80s',
  EmuDrumulator: 'accord80s', EmuSP12: 'accord80s', SequentialCircuitsDrumtracks: 'accord80s', SequentialCircuitsTom: 'accord80s',
  RolandTR707: 'accord80s', RolandTR727: 'accord80s', RolandTR505: 'accord80s', RolandTR626: 'accord80s', YamahaRX5: 'accord80s', YamahaRX21: 'accord80s',
  KorgDDM110: 'accord80s', CasioRZ1: 'accord80s', BossDR110: 'accord80s', BossDR220: 'accord80s', AlesisHR16: 'accord80s', XdrumLM8953: 'accord80s',
  // the MPC60 bank is acoustic-sounding hits: the studio's acoustic kit, as before
  AkaiMPC60: 'acoustic',
  accord808: 'accord808', accord909: 'accord909', accord80s: 'accord80s', accordclean: 'accordclean',
  studio: 'studio', acoustic: 'acoustic',
}
const DEFAULT_KIT = 'accordclean'
/** lanes some kits lack, mapped to the closest lane they have (accord kits: only Strudel's odd lanes) */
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

/** pitched GM / Strudel names -> accord library sound (name in libraryBanks) */
export const SHIP_PITCHED: Record<string, string> = {
  piano: 'grand', gm_piano: 'grand', gm_epiano1: 'rhodes', rhodes: 'rhodes',
  gm_electric_bass_finger: 'bass_finger', bass_finger: 'bass_finger', gm_acoustic_bass: 'bass_upright', gm_contrabass: 'bass_upright',
  gm_electric_guitar_clean: 'guitar_clean', guitar_clean: 'guitar_clean',
  gm_string_ensemble_1: 'strings_ensemble', gm_string_ensemble_2: 'strings_ensemble', strings_ensemble: 'strings_ensemble',
  gm_glockenspiel: 'glock_bright', glock_bright: 'glock_bright', grand_pedal: 'grand_pedal',
  gm_alto_sax: 'sax_alto', gm_drawbar_organ: 'organ_drawbar', gm_percussive_organ: 'organ_perc', gm_orchestral_harp: 'harp_concert',
}
/** level trims (dB) for shipping substitutes: LUFS of the Strudel sound minus LUFS of ours on the same
 *  hit/note (measured with both sample sets through this engine). The accord drum kits need none for the
 *  machines they stand in for: their lanes are levelled to them when built (scripts/build-drum-kits.ts;
 *  scripts/check-drum-kits.ts measures what is left). */
export const SHIP_TRIM: Record<string, number> = {
  // accord drum kits: what is left after levelling (very short hits), scripts/check-drum-kits.ts 2026-12-09
  RolandTR909_rim: 0.7, RolandTR808_rim: 3, RolandTR808_sh: -2.3, RolandTR808_perc: 0.7, LinnDrum_rim: 0.7, LinnDrum_sh: -0.5,
'AkaiMPC60_bd': 1.2, 'AkaiMPC60_sd': 7.1, 'AkaiMPC60_cp': 3.2, 'AkaiMPC60_hh': 4.2, 'AkaiMPC60_oh': 2.7, 'AkaiMPC60_rim': 12, 'AkaiMPC60_lt': -2.9, 'AkaiMPC60_mt': 0.1, 'AkaiMPC60_ht': 0, 'AkaiMPC60_cr': 9, 'piano': -0.1, 'gm_epiano1': -2.1, 'gm_electric_bass_finger': 3.9, 'gm_acoustic_bass': 0.5, 'gm_contrabass': -2.6, 'gm_string_ensemble_1': 14, 'gm_string_ensemble_2': 14, 'gm_glockenspiel': 9.5,
  // Strudel-name substitutes (library/strudel-sounds.json), measured by scripts/voice-ship-trim.ts
  gm_pad_warm: 7.5, gm_choir_aahs: 2.7, gm_synth_choir: 4.5, gm_vibraphone: 21.8, gm_french_horn: 8.4, gm_muted_trumpet: 14.3,
  gm_taiko_drum: 12.1, gm_clavinet: 21.3, timpani: 0, gong: 0, tambourine: 0, realclaps: 4.4, amencutup: -1.8, breaks165: -1.9,
  glitch: -5.2, glitch2: 18.2, noise2: 3.1, click: 0.8, bleep: 3.1, speakspell: 0.4,
  // mallets and flutes (2026-12-10): what their level match (scripts/fetch-strudel-sounds.ts --stage level, limit 0:
  // vs gm_vibraphone / sax_alto) left short of the files' peaks; played as trim so the attacks are not limited
  marimba: 3.9, xylophone: 9.4, glockenspiel: 14.4, flute: 9.7, flute_nv: 7.8, flute_stac: 3.8 }

/** names our files use that have no licensed equivalent yet (rendered silent with ship samples).
 *  The former gaps (gm_pad_warm, gm_choir_aahs, timpani, amencutup, ...) are filled by
 *  library/strudel-sounds.json (scripts/fetch-strudel-sounds.ts); this lists what a missing fetch means. */
export const SHIP_GAPS: Record<string, string> = {
  x: 'unknown sound',
}

// ---------------------------------------------------------------------------------------------

export class SampleMap {
  private maps: SetMap[] = []
  private subs: Record<string, NamedSound> = {}
  private origins: Record<string, Origin> = {}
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
      // accord kits not built (scripts/build-drum-kits.ts): the studio kit, as before they existed
      if (kit.startsWith('accord') && !this.drums.kits[kit]) kit = 'studio'
      const fb = kit === 'studio' || kit === 'acoustic' ? LANE_FALLBACK_STUDIO : LANE_FALLBACK
      for (const lane of [s, fb[s]]) if (lane && this.find(`${kit}_${lane}`)) return `${kit}_${lane}`
      return null
    }
    if (SHIP_PITCHED[s]) return SHIP_PITCHED[s]
    if (this.find(s)) return s
    return null
  }

  /** velocity layers of this event's sound (ship set only): accord drum-kit lanes and the acoustic kit_*
   *  sounds; null for everything else (and for the whole test set) */
  layerInfo(v: Record<string, any>): LayerInfo | null {
    const s = String(v.s)
    const key = this.keyFor(s, v.bank)
    if (!key) return null
    const m = /^(accord[a-z0-9]+)_([a-z]+)$/.exec(key)
    if (m && v.bank) {
      const l = this.drums.kits[m[1]]?.lanes[m[2]]
      if (l) return { key, groups: 1, layers: l.layers, rr: l.rr, refLayer: l.layers - 1, layerDb: [l.layerDb], nMode: 'take' }
    }
    const a = !v.bank ? this.drums.acoustic[key] : undefined
    if (a && this.subs[key]) return { key, ...a, nMode: 'file' }
    return null
  }

  /** velocity layers of a pitched sound (ship set: the `layered` sounds of library/strudel-sounds.json), else null */
  pitchedLayers(v: Record<string, any>): { key: string; layers: number; rr: number; refLayer: number; layerDb: number[] } | null {
    if (v.bank) return null
    const key = this.keyFor(String(v.s), v.bank)
    const L = key ? this.subs[key]?.layered : undefined
    return L ? { key: key!, layers: L.layers, rr: L.rr, refLayer: L.refLayer, layerDb: L.layerDb } : null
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
    // accord drum kits: the files carry headroom (gainDb gives it back)
    const kitGain = v.bank ? this.drums.kits[key.replace(/_[a-z]+$/, '')]?.gainDb : undefined
    if (kitGain) trim = (trim ?? 0) + kitGain
    const sub = !v.bank ? this.subs[key] : undefined
    if (Array.isArray(bank)) {
      const n = Math.floor(Number(v.n ?? 0))
      const f = bank[((n % bank.length) + bank.length) % bank.length]
      return { ...origin, url: base + f, trim, soundfont: sub?.sustain }
    }
    // pitched map: the closest recorded note
    const midi = noteToMidi(v.note ?? (v.n !== undefined ? Number(v.n) + 60 : 60))
    let best = '', bd = Infinity
    for (const k of Object.keys(bank)) {
      const d = Math.abs(noteToMidi(k) - midi)
      if (d < bd) { bd = d; best = k }
    }
    const lay = pick && sub?.layered
    if (lay) {
      const layer = Math.min(lay.layers - 1, pick.layer)
      const f = lay.files[layer][pick.take % lay.rr][best]
      const db = lay.noteDb?.[best] ?? lay.layerDb
      return { ...origin, url: base + f, root: noteToMidi(best), trim: (trim ?? 0) + db[lay.refLayer] - db[layer], soundfont: sub?.sustain, loop: sub?.loops?.[f] }
    }
    return { ...origin, url: base + bank[best], root: noteToMidi(best), trim, soundfont: sub?.sustain, loop: sub?.loops?.[best] ?? sub?.loops?.[bank[best]] }
  }

  /** how many takes (files) a sampled sound has in this set (round robin); 1 for pitched maps */
  takes(v: Record<string, any>): number {
    const key = this.keyFor(String(v.s), v.bank)
    if (!key) return 1
    const { bank } = this.find(key)!
    return Array.isArray(bank) ? bank.length : 1
  }

}

/** The shipping map as a table, for docs: Strudel name -> accord source (or gap). */
export function shippingTable(has: HasFile, names: string[], banks: string[]): { name: string; source: string }[] {
  const lib = libraryBanks().banks
  const rows: { name: string; source: string }[] = []
  for (const b of banks) {
    const kit = SHIP_KIT_FOR_BANK[b] ?? DEFAULT_KIT
    rows.push({ name: `bank ${b}`, source: kit.startsWith('accord')
      ? `${kit} (accord-synthesized, library/drum-kits.json): ${DRUM_LANES.join(' ')}; 4 velocity layers x 4 round robins`
      : `kit.${kit === 'studio' ? 'electronic' : 'acoustic'} lanes (bd sd cp hh oh rim sh lt cr; mt/ht -> lt)` })
  }
  const subs = namedSounds(has)
  for (const n of names) {
    if (subs[n]) { rows.push({ name: n, source: `${subs[n].source} (${subs[n].license})` }); continue }
    const k = SHIP_PITCHED[n] ?? (lib[n] ? n : undefined)
    if (k) {
      const id = STUDIO_PITCHED[k] ?? (k === 'vinyl' ? 'fx/vinyl.wav' : k)
      rows.push({ name: n, source: id })
    } else rows.push({ name: n, source: `GAP: ${SHIP_GAPS[n] ?? 'no licensed source (run scripts/fetch-strudel-sounds.ts?)'}` })
  }
  return rows
}
