// The licence of every sound, and the gate that keeps a credit-bearing sound out of a CC0 render.
import { expect, test } from 'vitest'
import drumKitsJson from '../../sounds/drum-kits.json' with { type: 'json' }
import instrumentsJson from '../../sounds/instruments.json' with { type: 'json' }
import racksJson from '../../sounds/racks.json' with { type: 'json' }
import soundsJson from '../../sounds/sounds.json' with { type: 'json' }
import { namedFiles, soundFile, soundFileCount, SOUNDS_VERSION } from './files.ts'
import { inSet, isPublicDomain, LICENSES, SampleMap, type License } from './samples.ts'

const known = (l: unknown) => LICENSES.includes(l as License)

test('every row that plays a file names a known licence and a credit', () => {
  const rows: [string, any][] = [
    ...(racksJson as any).instruments.map((i: any) => [i.id, i]),
    ...(instrumentsJson as any).instruments.filter((i: any) => i.samples).map((i: any) => [i.id, i]),
    ...Object.entries((drumKitsJson as any).kits),
  ]
  for (const [id, row] of rows) {
    expect(known(row.license), `${id}: ${row.license}`).toBe(true)
    expect(typeof row.credit === 'string' && row.credit.length > 10, `${id} has a credit`).toBe(true)
  }
  for (const [name, row] of Object.entries((soundsJson as any).sounds as Record<string, any>)) {
    expect(known(row.license), `${name}: ${row.license}`).toBe(true)
    expect(Boolean(row.source && row.url), `${name} names its source`).toBe(true)
  }
})

test('the list of sound files covers exactly the files the manifests name', () => {
  const names = namedFiles()
  expect(names.length).toBeGreaterThan(2000)
  expect(soundFileCount()).toBe(names.length)
  for (const f of names) expect(soundFile(f)?.sha256, f).toMatch(/^[0-9a-f]{64}$/)
  expect(SOUNDS_VERSION).toMatch(/^[0-9a-f]{12}$/)
})

// every file "present", so the map holds every sound the manifests describe
const map = new SampleMap(() => true).init()
const licenseOf = (value: Record<string, any>) => map.resolve(value)?.license

test('a name answers with the licence of the sound that plays it', () => {
  expect(licenseOf({ s: 'bd', bank: 'RolandTR909' })).toBe('CC0 1.0')
  expect(map.resolve({ s: 'bd', bank: 'RolandTR909' })?.sound).toBe('vos909')
  expect(licenseOf({ s: 'piano', note: 'c4' })).toBe('CC0 1.0')
  expect(licenseOf({ s: 'timpani' })).toBe('CC0 1.0')
  expect(licenseOf({ s: 'rhodes', note: 'c4' })).toBe('CC BY 4.0')
  expect(licenseOf({ s: 'salamander', note: 'c4' })).toBe('CC BY 3.0')
  expect(licenseOf({ s: 'choir_aah', note: 'c4' })).toBe('CC BY 4.0')
  expect(licenseOf({ s: 'steelpan', note: 'c5' })).toBe('Unlicense')
})

test('the steel pan is the only Unlicense sound, and every one of its files carries its own credit', () => {
  const rows = Object.entries((soundsJson as any).sounds as Record<string, any>)
  expect(rows.filter(([, r]) => r.license === 'Unlicense').map(([n]) => n)).toEqual(['steelpan'])
  const sp = (soundsJson as any).sounds.steelpan
  const files = new Set<string>(sp.layered.files.flat().flatMap((t: Record<string, string>) => Object.values(t)))
  for (const f of files) expect(sp.credits[f], f).toMatch(/Unlicense/)
  expect(inSet('cc0', map.resolve({ s: 'steelpan', note: 'c5' })!.license)).toBe(true)
})

test('an alias carries the licence of what it plays: gm_epiano1 is the credited electric piano', () => {
  const ref = map.resolve({ s: 'gm_epiano1', note: 'c4' })
  expect(ref?.sound).toBe('keys.rhodes')
  expect(ref?.license).toBe('CC BY 4.0')
  expect(inSet('cc0', ref!.license)).toBe(false)
  expect(inSet('cc-by', ref!.license)).toBe(true)
})

test('the cc0 set holds CC0 and the Unlicense (both public domain) and nothing else', () => {
  expect(LICENSES.filter((l) => inSet('cc0', l))).toEqual(['CC0 1.0', 'Unlicense'])
  expect(inSet('cc0', 'CC BY 4.0')).toBe(false)
  expect(inSet('cc0', 'CC BY 3.0')).toBe(false)
  expect(inSet('cc0', 'unknown')).toBe(false)
  expect(LICENSES.filter(isPublicDomain)).toEqual(['CC0 1.0', 'Unlicense'])
  expect(LICENSES.every((l) => inSet('cc-by', l))).toBe(true)
  // held to no set, everything plays
  expect(LICENSES.every((l) => inSet(undefined, l))).toBe(true)
})

test('every sound resolves to one of its own files, with an origin', () => {
  const sounds = Object.keys((soundsJson as any).sounds)
  for (const s of sounds) {
    const ref = map.resolve({ s, note: 'c4' })
    expect(ref, s).toBeTruthy()
    expect(known(ref!.license), s).toBe(true)
    expect(ref!.sound.length, s).toBeGreaterThan(0)
  }
})

test('a sound whose files are missing is unknown, not silent under another name', () => {
  const none = new SampleMap(() => false).init()
  expect(none.resolve({ s: 'timpani' })).toBeNull()
})

test('file selection reports wraps without changing the sound (house vocal bank)', () => {
  const voice = (n: number) => map.resolve({ s: 'vox_house_fsm', n })!
  expect(voice(35).url).toMatch(/fsm_uh_huh_1.wav$/)
  expect(voice(35).wrappedIndex).toEqual({ requested: 35, index: 17, size: 18 })
  expect(voice(15).url).toMatch(/fsm_yeah_1.wav$/)
  expect(voice(15).wrappedIndex).toBeUndefined()
  expect(voice(-3).url).toBe(voice(15).url)
})
