import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { evaluate } from '../pattern/index.ts'
import type { MixInput } from '../voice/engine.ts'
import { BUS_SETTINGS, ignoredSettings, lostFiles, MASTER_SETTINGS } from './ignored.ts'

const of = (code: string) => {
  const p = evaluate(code)
  return ignoredSettings({ mix: p.automation(1) as MixInput | undefined, events: p.events(1), bounces: p.bounces() })
}
const part = `$: note('c2').s('sawtooth')\n`

/** the body of a function in a source file, from its name to the brace that closes it at the same indent */
function body(file: string, name: string): string {
  const lines = readFileSync(new URL(`../voice/${file}`, import.meta.url), 'utf8').split('\n')
  const from = lines.findIndex((l) => new RegExp(`function ${name}\\(`).test(l))
  expect(from, `${file} has ${name}()`).toBeGreaterThan(-1)
  const indent = /^\s*/.exec(lines[from])![0]
  const to = lines.findIndex((l, i) => i > from && l === `${indent}}`)
  return lines.slice(from, to + 1).join('\n')
}

test('the list of bus settings is the one the chain reads', () => {
  const code = [
    body('engine.ts', 'busChain'),
    ...['eqStages', 'saturation', 'compressor', 'tremolo', 'phaser', 'chorus', 'bbdChorus', 'autopan', 'width', 'wowFlutter'].map((f) => body('fx.ts', f)),
    ...['ott', 'clipper'].map((f) => body('dub.ts', f)),
    ...['comb', 'flanger', 'phaserN', 'transient', 'widthAbove', 'msTools', 'wshaper'].map((f) => body('fx2.ts', f)),
    ...['drumbus', 'boomOf'].map((f) => body('drumbus.ts', f)),
    ...['wah', 'rotary', 'vocoder'].map((f) => body('funk.ts', f)),
    ...['guitaramp'].map((f) => body('guitaramp.ts', f)),
  ].join('\n')
  const read = new Set([...code.matchAll(/\bP\.([a-z][a-z0-9]*)/g)].map((m) => m[1]))
  for (const m of code.matchAll(/'([a-z][a-z0-9]*)'/g)) if (BUS_SETTINGS.has(m[1])) read.add(m[1])
  for (const m of code.matchAll(/has\((?:P, )?'([a-z0-9]*)'\)/g)) read.add(m[1])
  // read on the bus, outside its chain
  for (const k of ['wet', 'dry', 'sidechain']) read.add(k)
  expect([...read].filter((k) => !BUS_SETTINGS.has(k)), 'read by the chain, missing from the list').toEqual([])
  expect([...BUS_SETTINGS].filter((k) => !read.has(k)), 'in the list, read by nothing').toEqual([])
})

test('a setting the chain does not have is named, and one it has is not', () => {
  expect(of(`${part}mix(1, { drumbuss: 3, hpf: 72 })`)).toEqual(['mix(1) drumbuss'])
  expect(of(`${part}mix(2, { room: 0.3 })`)).toEqual(['mix(2) room (nothing sends to this bus; on a note it is .room())'])
  expect(of(`${part}mix(1, { lufs: -14 })\nmaster({ lufs: -14, sidechain: 1, ceiling: -1 })`)).toEqual(['mix(1) lufs', 'master sidechain'])
  expect(of(`${part}mix(1, { drumbuss: null })`)).toEqual([])
  expect(of(`${part}mix(1, { lpf: "<200 400>", stutter: [0, 0.1, 2], sattype: 'tube', sat: 0.2 })`)).toEqual([])
  expect(of(`bounce('x', note('c2').s('sine'), { bars: 1, fx: { clipper: 'hard', glue: 1 } })\n${part}`)).toEqual([`bounce('x') fx glue`])
  expect(of(part)).toEqual([])
})

test('with `loudness` the older target is not read, and that is said', () => {
  expect(of(`${part}master({ loudness: -12, maxgr: 6 })`)).toEqual([])
  expect(of(`${part}master({ loudness: -12, lufs: -14 })`)).toEqual(['master lufs (`loudness` sets the level)'])
})

test('a slope the filters do not have says what it plays as, on a bus and on a note', () => {
  expect(of(`${part}mix(1, { hpf: 72, hpslope: 48 })`)).toEqual(['mix(1) hpslope 48 (a slope is 12 or 24, this plays as 24)'])
  expect(of(`${part}mix(1, { lpf: 900, lpslope: 18 })`)).toEqual(['mix(1) lpslope 18 (a slope is 12 or 24, this plays as 12)'])
  expect(of(`$: note('c2 c3').s('sawtooth').hpf(72).hpslope(36)`)).toEqual(['.hpslope() 36 (a slope is 12 or 24, this plays as 24)'])
  expect(of(`${part}mix(1, { hpf: 72, hpslope: 24, lpf: 900, lpslope: 12 })\nmaster({ hpf: 30, hpslope: 12 })`)).toEqual([])
})

test('a file that did not load is named, and an AIFF says why', () => {
  expect(lostFiles(['my kick.aif'])).toBe('my kick.aif (a browser does not read AIFF: convert it to WAV or FLAC)')
  expect(lostFiles(['kit/bd.wav', 'a/b.wav'])).toBe('kit/bd.wav, a/b.wav')
})

test('the master takes every bus setting but the ones that name a bus or its sends', () => {
  expect([...BUS_SETTINGS].filter((k) => !MASTER_SETTINGS.has(k)).sort()).toEqual(['dry', 'sidechain', 'vocbands', 'vocmix', 'vocoder', 'vocsib', 'wet'])
})
