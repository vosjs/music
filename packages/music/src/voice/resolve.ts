// From a piece's events to what the engine plays: each event with the sound file it plays (which take of a round
// robin, which velocity layer, which recorded hall), and the files to fetch. Pure: it reads the sound map and
// nothing else, so the Node side and a page run the same lookup.
import { inSet, pickLayer, type SampleMap, velocityLayer, velocityLayerAt, type SoundLicense, type SoundSet } from '../sounds/samples.ts'
import { sectionCopies } from '../node/section.ts'
import type { BounceInput, PlayEvent } from './engine.ts'
import { SYNTHS } from './engine.ts'
import { vocoderOn, vocoderSource } from './funk.ts'
import { first, isLane } from './fx.ts'
import { normalize as normValue, noteToMidi } from './params.ts'

/** sounds played by a worklet source model (registered in src/voice/browser.ts) */
const MODEL_SOUNDS = new Set(['modal', 'pluck'])
/** the recorded IR roomtype("ir") plays when the piece names none (roomir) */
export const DEFAULT_IR = 'notredame'

export interface VoiceEvent { t: number; dur: number; value: Record<string, any> }
/** a bounce() as the piece wrote it: `seconds` of `events` rendered to the sound `name`, `root` the note that plays
 *  it at speed 1, `fx` master()-style settings on its sum */
export interface BounceRequest { name: string; seconds: number; root: number | string; events: VoiceEvent[]; fx?: Record<string, any> }

export interface ResolveOptions {
  seed?: number
  /** the sound set the render is held to: a sound outside it is `refused`, and its event left out */
  sounds?: SoundSet
  /** a stem render: `mute[i]` true leaves event i unheard */
  mute?: boolean[]
  /** a split render: the stem event i belongs to */
  split?: (number | null | undefined)[]
  bounces?: BounceRequest[]
  /** the bus settings: a return may play a recorded room (`mix(9, { room: 1, roomtype: 'ir' })`) */
  buses?: Record<number, Record<string, any>>
}
export interface Resolved {
  /** the piece's events as the engine plays them, `sample` an index into `urls` */
  play: PlayEvent[]
  bounces: BounceInput[]
  /** the recorded room of a bus that plays one, an index into `urls` */
  rooms: Record<number, number>
  /** every sound file to fetch, as the sound map addresses it, in the order the events first name them */
  urls: string[]
  /** what each of `urls` is: its sound, licence and credit */
  refs: Map<string, { sound: string; license: SoundLicense; credit: string }>
  /** the files a heard event (or a heard bounce) plays */
  heard: Set<string>
  /** sounds outside the set the render is held to, named by a heard event */
  refused: { name: string; sound: string; license: SoundLicense }[]
  /** sounds no file answers to (those events are left out) */
  missing: Set<string>
  sampleWarnings: Set<string>
}

export function resolveEvents(events: VoiceEvent[], map: SampleMap, opts: ResolveOptions = {}): Resolved {
  const urls: string[] = []
  const refs = new Map<string, { sound: string; license: SoundLicense; credit: string }>()
  const refused = new Map<string, { name: string; sound: string; license: SoundLicense }>()
  const urlIndex = new Map<string, number>()
  const missing = new Set<string>()
  const sampleWarnings = new Set<string>()
  const play: PlayEvent[] = []
  // round robin (`rr`): successive hits of the same sound rotate through its takes (rr 1: in order,
  // rr 2: random, never the same take twice in a row); a sound with one take gets small per-hit
  // variation instead (pitch +-8 cents, level +-0.8 dB).
  // Velocity layers (the synthesized drum kits, kit_* sounds): velocity picks the layer, round robin rotates
  // the takes inside it, on by default (rr 1) unless the event sets rr or (kit_*) an explicit n.
  const rrCount = new Map<string, number>()
  const rrLast = new Map<string, number>()
  const rrRand = (() => { let x = (opts.seed ?? 1) * 2654435761 >>> 0; return () => { x = (x + 0x6d2b79f5) >>> 0; let t = Math.imul(x ^ (x >>> 15), x | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } })()
  const heard = new Set<string>()
  // resampling: sounds rendered from the piece's own bounce() patterns, before the piece. A bounce's files are
  // heard when a heard event (or a heard bounce) plays it.
  const bounceRoot = new Map<string, number>()
  for (const b of opts.bounces ?? []) { const m = noteToMidi(b.root); bounceRoot.set(b.name, Number.isFinite(m) ? m : 48) }
  const bounceUrls = new Map<string, Set<string>>(), bounceUses = new Map<string, Set<string>>(), bounceRefused = new Map<string, typeof refused>(), bouncesHeard = new Set<string>()
  type Used = { urls: Set<string>; bounces: Set<string>; refused: typeof refused }
  /** the buffer index of the recorded IR an event's reverb plays (roomtype("ir")), undefined when it plays none, or
   *  null when the IR is unknown or outside the sound set (the event is then left out, as a missing sound is) */
  const irFor = (v: Record<string, any>, muted: boolean, used?: Used): number | null | undefined => {
    if (String(v.roomtype ?? '') !== 'ir') return undefined
    const sends = Number(first(v.room ?? 0)) > 0 || isLane(v.room)
    if (!sends) return undefined
    const name = String(v.roomir ?? DEFAULT_IR)
    const key = name.startsWith('ir_') ? name : `ir_${name}`
    const ref = map.resolve({ s: key })
    if (!ref) { missing.add(key); return null }
    if (!inSet(opts.sounds, ref.license)) { (used?.refused ?? refused).set(key, { name: key, sound: ref.sound, license: ref.license }); return null }
    refs.set(ref.url, { sound: ref.sound, license: ref.license, credit: ref.credit })
    if (!urlIndex.has(ref.url)) { urlIndex.set(ref.url, urls.length); urls.push(ref.url) }
    if (used) used.urls.add(ref.url)
    else if (!muted) heard.add(ref.url)
    return urlIndex.get(ref.url)!
  }
  /** the buffer index of the sample that modulates an event's vocoder (vocoder("name:n")), undefined when it names
   *  none (or names a bus), or null when the sound is unknown or outside the sound set (the event is then left out) */
  const vocFor = (v: Record<string, any>, muted: boolean, used?: Used): number | null | undefined => {
    const src = vocoderSource(v.vocoder)
    if (!src || !('s' in src) || !vocoderOn(v)) return undefined
    const ref = map.resolve({ s: src.s, ...(src.n !== undefined ? { n: src.n } : {}) })
    if (!ref) { missing.add(src.s); return null }
    if (!inSet(opts.sounds, ref.license)) { (used?.refused ?? refused).set(src.s, { name: src.s, sound: ref.sound, license: ref.license }); return null }
    refs.set(ref.url, { sound: ref.sound, license: ref.license, credit: ref.credit })
    if (!urlIndex.has(ref.url)) { urlIndex.set(ref.url, urls.length); urls.push(ref.url) }
    if (used) used.urls.add(ref.url)
    else if (!muted) heard.add(ref.url)
    return urlIndex.get(ref.url)!
  }
  const resolveList = (events: VoiceEvent[], play: PlayEvent[], muted: (i: number) => boolean, used?: Used, stemOf?: (i: number) => number | null | undefined) => {
  for (const [i, ev] of events.entries()) {
  // the section stacker: a note with section(n) plays as n copies, one after another through everything below
  // (each copy takes the next round-robin take of its sound); section(1) or none is the event itself
  const s0 = String(normValue(ev.value).s ?? 'triangle')
  const sampled = bounceRoot.has(s0) || !(SYNTHS.has(s0) || ev.value.s === undefined || MODEL_SOUNDS.has(s0))
  for (const e0 of sectionCopies(ev, sampled, opts.seed ?? 1)) {
    let e: VoiceEvent = e0
    let v = normValue(e.value)
    const s = String(v.s ?? 'triangle')
    const stem = stemOf?.(i)
    const mute = { ...(muted(i) ? { mute: true } : {}), ...(typeof stem === 'number' ? { stem } : {}), ...(e0.sec !== undefined ? { sec: e0.sec } : {}), ...(e0.secbal !== undefined ? { secbal: e0.secbal } : {}) }
    // a recorded hall for the reverb (roomtype("ir"), roomir(name)): its file is fetched and credited like a sound
    const ir = irFor(v, muted(i), used)
    if (ir === null) continue
    if (ir !== undefined) Object.assign(mute, { ir })
    const voc = vocFor(v, muted(i), used)
    if (voc === null) continue
    if (voc !== undefined) Object.assign(mute, { voc })
    if (bounceRoot.has(s)) {
      if (used) used.bounces.add(s)
      else if (!muted(i)) bouncesHeard.add(s)
      play.push({ t: e.t, dur: e.dur, value: e.value, bounce: s, root: v.note !== undefined ? bounceRoot.get(s) : undefined, ...mute })
      continue
    }
    if (SYNTHS.has(s) || v.s === undefined) { play.push({ t: e.t, dur: e.dur, value: e.value, ...mute }); continue }
    // source models (src/voice/worklets/modal-synth.ts, pluck-synth.ts)
    if (MODEL_SOUNDS.has(s)) { play.push({ t: e.t, dur: e.dur, value: e.value, model: s, ...mute }); continue }
    const lay = map.layerInfo(v)
    let layerTrim = 0
    if (lay) {
      const explicitN = v.n !== undefined
      const rr = v.rr !== undefined ? Number(v.rr) : explicitN ? 0 : 1
      const pick = pickLayer(lay, v, (group, layer) => {
        if (!(rr > 0) || lay.rr < 2) return null
        const key = `${lay.key}:${group}:${layer}`
        const i = rrCount.get(key) ?? 0
        rrCount.set(key, i + 1)
        if (rr < 2) return i % lay.rr
        let k = Math.floor(rrRand() * lay.rr)
        if (k === rrLast.get(key)) k = (k + 1 + Math.floor(rrRand() * (lay.rr - 1))) % lay.rr
        rrLast.set(key, k)
        return k
      })
      layerTrim = pick.trimDb
      e = { ...e, value: { ...e.value, n: pick.n } }
      v = normValue(e.value)
    }
    const rr = lay || map.pitchedLayers(v) ? 0 : Number(v.rr ?? 0)
    if (rr > 0) {
      const key = `${v.bank ?? ''}_${s}`
      const takes = map.takes(v)
      const i = rrCount.get(key) ?? 0
      rrCount.set(key, i + 1)
      if (takes > 1) {
        let k = i % takes
        if (rr >= 2) { k = Math.floor(rrRand() * takes); if (k === rrLast.get(key)) k = (k + 1 + Math.floor(rrRand() * (takes - 1))) % takes }
        rrLast.set(key, k)
        const n = Math.floor(Number(v.n ?? 0)) + k
        e = { ...e, value: { ...e.value, n } }
      } else {
        const cents = (rrRand() * 2 - 1) * 8, db = (rrRand() * 2 - 1) * 0.8
        const sp = e.value.speed
        e = { ...e, value: { ...e.value, speed: typeof sp === 'object' ? sp : Number(sp ?? 1) * 2 ** (cents / 1200), velocity: Number(e.value.velocity ?? 1) * 10 ** (db / 20) } }
      }
      v = normValue(e.value)
    }
    // pitched velocity layers (marimba, flutes, ...): velocity picks the layer, takes rotate inside it
    // (on by default, as for the drum layers; rr 2 random)
    const pl = lay ? null : map.pitchedLayers(v)
    let pick: { layer: number; take: number } | undefined
    if (pl) {
      const layer = pl.hivel ? velocityLayerAt(v.velocity, pl.hivel) : velocityLayer(v.velocity, pl.layers)
      const rrMode = v.rr !== undefined ? Number(v.rr) : 1
      let take = 0
      if (rrMode > 0 && pl.rr > 1) {
        const key = `${pl.key}:${layer}`
        const i = rrCount.get(key) ?? 0
        rrCount.set(key, i + 1)
        take = i % pl.rr
        if (rrMode >= 2) { take = Math.floor(rrRand() * pl.rr); if (take === rrLast.get(key)) take = (take + 1 + Math.floor(rrRand() * (pl.rr - 1))) % pl.rr; rrLast.set(key, take) }
      }
      pick = { layer, take } // resolve() adds the layer's level compensation on its note
    }
    const ref = map.resolve(v, pick)
    const name = v.bank ? `${v.bank}_${s}` : s
    if (!ref) { missing.add(name); continue }
    if (!inSet(opts.sounds, ref.license)) { (used?.refused ?? refused).set(name, { name, sound: ref.sound, license: ref.license }); continue }
    // A layer or round robin may deliberately rotate past the end of a bank.
    if (ref.wrappedIndex && !lay && !(rr > 0) && !muted(i)) {
      const { requested, index, size } = ref.wrappedIndex
      sampleWarnings.add(`${name}: n=${requested} wraps to ${index} of ${size} files (${ref.url.split('/').pop()})`)
    }
    const url = ref.url
    refs.set(url, { sound: ref.sound, license: ref.license, credit: ref.credit })
    if (!urlIndex.has(url)) { urlIndex.set(url, urls.length); urls.push(url) }
    const trim = layerTrim ? (ref.trim ?? 0) + layerTrim : ref.trim
    if (used) used.urls.add(url)
    else if (!muted(i)) heard.add(url)
    play.push({ t: e.t, dur: e.dur, value: e.value, sample: urlIndex.get(url), root: ref.root, loop: ref.loop, soundfont: ref.soundfont, trim, ...mute })
  }
  }
  }
  // (the piece's events first, then the bounces': the round robins advance in that order)
  resolveList(events, play, (i) => !!opts.mute?.[i], undefined, opts.split ? (i) => opts.split![i] : undefined)
  const rooms: Record<number, number> = {}
  for (const [n, P] of Object.entries(opts.buses ?? {})) {
    const ir = irFor(P, false)
    if (typeof ir === 'number') rooms[Number(n)] = ir
  }
  const bounces: BounceInput[] = (opts.bounces ?? []).map((b) => {
    const pl: PlayEvent[] = [], used: Used = { urls: new Set(), bounces: new Set(), refused: new Map() }
    resolveList(b.events, pl, () => false, used)
    bounceUrls.set(b.name, used.urls)
    bounceUses.set(b.name, used.bounces)
    bounceRefused.set(b.name, used.refused)
    return { name: b.name, seconds: b.seconds, events: pl, fx: b.fx }
  })
  // a heard bounce makes the files it plays heard, and the bounces it plays (written before it) heard too; a
  // sound outside the set stops the render only from a bounce that is heard (one nobody plays plays without it)
  for (const b of [...(opts.bounces ?? [])].reverse()) {
    if (!bouncesHeard.has(b.name)) continue
    for (const u of bounceUrls.get(b.name)!) heard.add(u)
    for (const [k, r] of bounceRefused.get(b.name)!) refused.set(k, r)
    for (const n of bounceUses.get(b.name)!) bouncesHeard.add(n)
  }
  return { play, bounces, rooms, urls, refs, heard, refused: [...refused.values()], missing, sampleWarnings }
}
