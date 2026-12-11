// Sound packs from outside the engine: what samples() records, how a pack's map is read, and how its
// names sit beside the engine's own.
import { expect, test } from 'vitest'
import { evaluate } from '../pattern/index.ts'
import { githubBases, readPackMap, type Pack } from './packs.ts'
import { inSet, SampleMap, UNKNOWN } from './samples.ts'

test('samples() is recorded on the piece and loads nothing by itself', () => {
  const piece = evaluate(`samples('github:someone/pack')
samples({ thud: 'thud.wav' }, './mine/')
$: s("thud")`)
  expect(piece.packs).toEqual([{ from: 'github:someone/pack' }, { map: { thud: 'thud.wav' }, base: './mine/' }])
  expect(evaluate(`$: s("bd")`).packs).toEqual([])
  // double quotes make patterns everywhere else in a piece; inside samples() a string is an address
  expect(evaluate(`samples("github:someone/pack")\nsamples({ thud: ["a.wav", \`b.wav\`] }, "https://example.test/")`).packs).toEqual([
    { from: 'github:someone/pack' },
    { map: { thud: ['a.wav', 'b.wav'] }, base: 'https://example.test/' },
  ])
})

test('a repository is read from its main branch, then master, unless a branch is named', () => {
  expect(githubBases('github:someone/pack')).toEqual([
    'https://raw.githubusercontent.com/someone/pack/main/',
    'https://raw.githubusercontent.com/someone/pack/master/',
  ])
  expect(githubBases('github:someone/pack/v2/drums')).toEqual(['https://raw.githubusercontent.com/someone/pack/v2/drums/'])
  expect(() => githubBases('github:someone')).toThrow('github:user/repo')
})

test('a pack map: one file, files by n, files by note, and where they are', () => {
  const { base, banks } = readPackMap({ _base: 'https://example.test/p/', one: 'a.wav', many: ['a.wav', 'b.wav'], keys: { c3: 'c3.wav', g3: ['g3.wav', 'g3b.wav'] }, _note: 'x', bad: 4 })
  expect(base).toBe('https://example.test/p/')
  expect(banks).toEqual({ one: ['a.wav'], many: ['a.wav', 'b.wav'], keys: { c3: 'c3.wav', g3: 'g3.wav' } })
})

const pack: Pack = { from: 'github:someone/pack', base: 'https://example.test/p/', banks: { thud: ['odd name #1.wav', 'b.wav'], timpani: ['theirs.wav'], keys: { c3: 'c3.wav' }, Odd808_bd: ['kick.wav'], RolandTR909_bd: ['theirs-909.wav'] } }
const own = new SampleMap(() => true).init()
const map = own.withPacks([pack])

test('a pack adds its names, with an unknown licence and the pack as their origin', () => {
  const ref = map.resolve({ s: 'thud', n: 1 })!
  expect(ref.license).toBe(UNKNOWN)
  expect(ref.credit).toBe('github:someone/pack')
  expect(map.packFile(ref.url)).toEqual({ pack, file: 'b.wav' })
  // a file name from outside never reaches a URL
  expect(map.resolve({ s: 'thud' })!.url).toMatch(/^\/packs\/0\/\d+\.wav$/)
  expect(map.packFile(map.resolve({ s: 'keys', note: 'c3' })!.url)?.file).toBe('c3.wav')
  expect(own.resolve({ s: 'thud' })).toBeNull()
})

test('the engine keeps its own names: a pack cannot replace a sound', () => {
  expect(map.resolve({ s: 'timpani' })).toEqual(own.resolve({ s: 'timpani' }))
  expect(map.resolve({ s: 'bd', bank: 'RolandTR909' })).toEqual(own.resolve({ s: 'bd', bank: 'RolandTR909' }))
})

test('a bank the engine has no kit for plays from the pack', () => {
  const ref = map.resolve({ s: 'bd', bank: 'Odd808' })!
  expect(map.packFile(ref.url)?.file).toBe('kick.wav')
  expect(ref.license).toBe(UNKNOWN)
})

test('a sound from a pack is in no sound set, and in every render held to none', () => {
  expect(inSet('cc0', UNKNOWN)).toBe(false)
  expect(inSet('cc-by', UNKNOWN)).toBe(false)
  expect(inSet(undefined, UNKNOWN)).toBe(true)
  expect(inSet(undefined, 'CC BY 4.0')).toBe(true)
})
