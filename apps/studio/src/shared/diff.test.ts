// The line that says what changed between two takes.
import { describe, expect, test } from 'vitest'
import { takeChange } from './diff.ts'

const row = (name: string, notes = 'n', sound = 's') => ({ name, events: 4, notes, sound })
const take = (over: Partial<Parameters<typeof takeChange>[1]> = {}) => ({ bpm: 120, bars: 24, seconds: 48, rows: [row('kick'), row('bass')], mix: 'm', codeSha: 'a', ...over })

describe('what changed', () => {
  test('nothing before it', () => {
    expect(takeChange(undefined, take())).toBe('The first take.')
  })
  test('tempo and bars', () => {
    expect(takeChange(take(), take({ codeSha: 'b', bpm: 124, bars: 32, seconds: 61.9 }))).toBe('Tempo 120 to 124 BPM; 24 to 32 bars.')
  })
  test('a length that changed inside the same bars', () => {
    expect(takeChange(take(), take({ codeSha: 'b', seconds: 47 }))).toBe('48.0 to 47.0 s.')
  })
  test('parts added and removed, by name', () => {
    expect(takeChange(take(), take({ codeSha: 'b', rows: [row('kick'), row('strings'), row('brass')] }))).toBe('Adds strings and brass; drops bass.')
  })
  test('new notes in a part, a new sound on another', () => {
    expect(takeChange(take(), take({ codeSha: 'b', rows: [row('kick', 'n', 's2'), row('bass', 'n2', 's2')] }))).toBe('New notes in bass; new sound on kick.')
  })
  test('many parts are counted, not listed', () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f']
    expect(takeChange(take({ rows: names.map((n) => row(n)) }), take({ codeSha: 'b', rows: names.map((n) => row(n, 'other')) }))).toBe('New notes in a, b, c and 3 more.')
  })
  test('two rows of one name are matched in order', () => {
    const before = take({ rows: [row('key', 'x'), row('key', 'y')] })
    expect(takeChange(before, take({ codeSha: 'b', rows: [row('key', 'x'), row('key', 'z')] }))).toBe('New notes in key.')
    expect(takeChange(before, take({ codeSha: 'b', rows: [row('key', 'x')] }))).toBe('Drops key.')
  })
  test('the mix settings alone', () => {
    expect(takeChange(take(), take({ codeSha: 'b', mix: 'm2' }))).toBe('New mix settings.')
  })
  test('code that changed and events that did not', () => {
    expect(takeChange(take(), take({ codeSha: 'b' }))).toBe('The code changed and the events did not.')
  })
  test('the same code under other settings', () => {
    expect(takeChange(take(), take())).toBe('The same code, rendered again.')
  })
})
