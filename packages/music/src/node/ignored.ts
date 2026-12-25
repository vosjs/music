// The settings of a piece that change nothing: a key of mix() or master() the chain does not read, and a slope the
// filters do not have. They are reported beside a render and never change it.

import { CONTROL_NAMES } from '../pattern/controls.ts'
import { DELAY_KEYS, isSendKey, RETURN_KEYS, ROOM_KEYS, sendsOf } from '../pattern/sends.ts'
import type { MixInput } from '../voice/engine.ts'

/** every key a bus's chain reads (busChain in src/voice/engine.ts and the stages it calls; ignored.test.ts holds the
 *  list to their code) */
export const BUS_SETTINGS: ReadonlySet<string> = new Set([
  'wet', 'dry', 'gain',
  'vocoder', 'vocbands', 'vocmix', 'vocsib',
  'lshelf', 'lshelfdb', 'peak', 'peakdb', 'peakq', 'peak2', 'peak2db', 'peak2q', 'hshelf', 'hshelfdb', 'notch', 'notchq',
  'hpf', 'hpq', 'hpslope', 'lpf', 'lpq', 'lpslope', 'bpf', 'bpq',
  'autowah', 'wah', 'wahq', 'wahlo', 'wahhi', 'wahattack', 'wahrelease', 'wahtype', 'wahsens', 'wahmix',
  'sat', 'sattype', 'satmix', 'satsub',
  'wshape', 'wsdrive', 'wsmix', 'wsbias', 'wsout',
  'guitaramp', 'ampgain', 'ampbass', 'ampmid', 'amptreble', 'ampout', 'cab',
  'ott', 'ottxlow', 'ottxhigh', 'otttime', 'ottup', 'ottdown', 'ottlow', 'ottmid', 'otthigh', 'ottgain',
  'tattack', 'tsustain',
  'drumbus', 'drumtype', 'drumcomp', 'drumcrunch', 'drumdamp', 'drumpunch', 'drumbody', 'drumboom', 'drumboomhz', 'drumboomdecay', 'drummix',
  'comp', 'ratio', 'compattack', 'attack', 'comprelease', 'release', 'knee', 'makeup', 'compmix', 'sidechain', 'schpf',
  'tremolo', 'tremolosync', 'tremolodepth', 'tremoloskew', 'tremolophase', 'tremoloshape',
  'autopan', 'autopandepth',
  'phaser', 'phaserdepth', 'phasercenter', 'phasersweep', 'phaserstages', 'phaserfb',
  'comb', 'combnote', 'combhz', 'combfb', 'combdetune', 'combdamp',
  'flanger', 'flangerrate', 'flangersync', 'flangerdepth', 'flangerdelay', 'flangerfb', 'flangerphase', 'flangerspread',
  'chorus', 'chorusrate', 'chorusdepth', 'chorusdelay', 'chorustype',
  'width', 'monobass', 'monobelow', 'widthabove',
  'rotary', 'rotaryspeed', 'rotaryramp',
  'wow', 'wowrate', 'flutter', 'flutterrate',
  'tapestop', 'stutter',
  'clipper', 'clipdb', 'clipceil', 'clipknee',
])
/** the master runs the same chain without the keys that name another bus or the sends, and adds the file's level */
const BUS_ONLY = new Set(['wet', 'dry', 'sidechain', 'vocoder', 'vocbands', 'vocmix', 'vocsib'])
const BOUNCE_SETTINGS: ReadonlySet<string> = new Set([...BUS_SETTINGS].filter((k) => !BUS_ONLY.has(k)))
export const MASTER_SETTINGS: ReadonlySet<string> = new Set([...BOUNCE_SETTINGS, 'lufs', 'loudness', 'ceiling', 'maxgr', 'limitrelease'])

const SLOPES = ['hpslope', 'lpslope']
/** what a slope that is not 12 or 24 plays as (24 and over is two stages), or undefined when it is one of them */
function slopeNote(x: unknown): string | undefined {
  if (x === undefined || x === null || typeof x === 'object') return undefined
  const y = Number(x)
  return y === 12 || y === 24 ? undefined : `${x} (a slope is 12 or 24, this plays as ${y >= 24 ? 24 : 12})`
}

/** The settings of a piece with no effect, one line each and each once: `mix(3) drumbuss`, `master sidechain`,
 *  `mix(1) hpslope 48 (a slope is 12 or 24, this plays as 24)`. */
export function ignoredSettings(p: { mix?: MixInput; events?: { value: any }[]; bounces?: { name: string; events?: { value: any }[]; fx?: Record<string, any> }[] }): string[] {
  const out = new Set<string>()
  const chain = (where: string, params: Record<string, any> | undefined, known: ReadonlySet<string>, fed = false) => {
    for (const [k, x] of Object.entries(params ?? {})) {
      if (x === undefined || x === null || isSendKey(k) || (fed && RETURN_KEYS.has(k))) continue
      if (known.has(k)) {
        const s = SLOPES.includes(k) ? slopeNote(x) : undefined
        if (s) out.add(`${where} ${k} ${s}`)
      } else out.add(`${where} ${k}${!BUS_SETTINGS.has(k) && k in CONTROL_NAMES ? ` (${RETURN_KEYS.has(k) && where.startsWith('mix') ? `nothing sends to this bus; on a note it is .${k}()` : `a control of a note: write .${k}() on the part`})` : ''}`)
    }
  }
  const notes = (events: { value: any }[] | undefined) => {
    for (const e of events ?? []) for (const k of SLOPES) {
      const s = slopeNote(e.value?.[k])
      if (s) out.add(`.${k}() ${s}`)
    }
  }
  const buses = p.mix?.buses ?? {}
  const fed = new Set(Object.values(buses).flatMap((P) => sendsOf(P).map(([to]) => to)))
  const played = new Set((p.events ?? []).map((e) => Number(e.value?.orbit ?? 1)))
  for (const [n, params] of Object.entries(buses)) {
    chain(`mix(${n})`, params, BUS_SETTINGS, fed.has(Number(n)))
    for (const [to] of sendsOf(params)) if (!buses[to] && !played.has(to)) out.add(`mix(${n}) send ${to} (bus ${to} has no settings: write mix(${to}, { room: 1 }) for a reverb, { delay: 1 } for an echo)`)
    if (fed.has(Number(n))) for (const [on, keys] of [['room', ROOM_KEYS], ['delay', DELAY_KEYS]] as const) {
      if (params[on] === undefined || params[on] === null) for (const k of keys) if (params[k] !== undefined && params[k] !== null) out.add(`mix(${n}) ${k} (the bus has no ${on}: add ${on}: 1)`)
    }
  }
  chain('master', p.mix?.master, MASTER_SETTINGS)
  const m = p.mix?.master as Record<string, any> | undefined
  if (m && (m.loudness ?? null) !== null && (m.lufs ?? null) !== null) out.add('master lufs (`loudness` sets the level)')
  notes(p.events)
  for (const b of p.bounces ?? []) { chain(`bounce('${b.name}') fx`, b.fx, BOUNCE_SETTINGS); notes(b.events) }
  return [...out]
}

/** The sound files that did not load as one line, with the reason when a file's name says it. */
export function lostFiles(files: string[]): string {
  return `${files.join(', ')}${files.some((f) => /\.aiff?$/i.test(f)) ? ' (a browser does not read AIFF: convert it to WAV or FLAC)' : ''}`
}
