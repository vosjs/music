// The notes checker on small pieces written for it: chord symbols, the roles it gives the parts, and the
// checks that depend on them.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'vitest'
import { checkNotes, chordPcs, formatNotesReport } from './notes.ts'

test('chord symbols to pitch classes', () => {
  assert.deepEqual(chordPcs('Am7'), [9, 0, 4, 7])
  assert.deepEqual(chordPcs('Cmaj7'), [0, 4, 7, 11])
  assert.deepEqual(chordPcs('G7#9'), [7, 11, 2, 5, 10])
  assert.deepEqual(chordPcs('Bbsus4'), [10, 3, 5])
  assert.deepEqual(chordPcs('F#m7b5'), [6, 9, 0, 4])
  assert.deepEqual(chordPcs('Eb13'), [3, 7, 10, 1, 0, 5])
  assert.deepEqual(chordPcs('C/E'), [0, 4, 7])
})

// 4 bars: C (G pushed an 8th early) | G | Am | F; bass with chromatic approaches into G and F
const PIECE = `setcpm(30)
// part: keys
$: note("<[[c4,e4,g4]@7 [b3,d4,g4]] [b3,d4,g4] [c4,e4,a4] [c4,f4,a4]>").s("piano")
$: note("<[c2@6 ~ f#1] g1 [a1@7 e1] f1>").s("bass_upright") // part: low
// part: tune
$: note("<[~ e5 d5 c5] [d5@2 b4 g4] [~ e5 d5 e5] [c5@3 ~]>").s("flute")
$: s("bd*4")
`

test('roles, labels, pushed changes and bass approaches', () => {
  const r = checkNotes('synthetic', PIECE, 8)
  const role = Object.fromEntries(r.elements.map((e) => [e.label, e.role]))
  assert.deepEqual(role, { drums: 'drums', keys: 'chords', low: 'bass', tune: 'lead' })
  const row = (item: string) => r.rows.find((x) => x.item === item)!
  assert.match(row('pushed changes').measured, /^1\/3 /)
  assert.match(row('bass approach/anticipation').measured, /^2\/3 .*chromatic 2/)
  assert.equal(row('voice leading: keys').result, 'PASS')
  assert.match(row('lead bars repeated').measured, /^0 /)
})

test('doubles are merged: a detuned copy and a quieter echo count as one part', () => {
  const code = PIECE + `$: note("<[~ e5 d5 c5] [d5@2 b4 g4] [~ e5 d5 e5] [c5@3 ~]>").add(note(0.03)).s("flute").late(3/16).gain(0.4)\n`
  const r = checkNotes('synthetic', code, 8)
  const tune = r.elements.find((e) => e.label === 'tune')!
  assert.equal(tune.role, 'lead')
  assert.deepEqual(tune.doubles, ['flute'])
  assert.equal(r.elements.length, 4)
})

// a whole piece (one the notation tests already hold): every check reports, and the report reads as text
test('a whole piece: every check answers, and the report is text', () => {
  const file = 'x3-social-groove-take-2.js'
  const r = checkNotes(file, readFileSync(join(import.meta.dirname, '../../test/oracle', file), 'utf8'), 40)
  assert.deepEqual(r.elements.map((e) => [e.role, e.label]), [['drums', 'drums'], ['bass', 'gm_electric_bass_finger'], ['chords', 'gm_clavinet'], ['lead', 'square']])
  assert.deepEqual(r.rows.map((x) => x.item), [
    'hook variation', 'phrase starts', 'breaths', 'climax placement', 'step/leap balance', 'leaps and gap-fill', 'lead range',
    'duration variety', 'phrase ends long', 'lead bars repeated', 'chord tones on beats 1 and 3 (lead)',
    'voice leading: gm_clavinet', 'parallel 5ths/8ves bass-lead', 'contrary/oblique motion bass-lead', 'pushed changes',
    'bass approach/anticipation', 'bass chord tones on beats 1 and 3', 'counter-line complementarity', 'register + rhythm overlap',
    'simultaneous elements', 'parts in blocks', 'unchanged repeats', '4 bars repeated in all parts',
    'something held back for the end', 'ending / button', 'chord symbols voicing() dropped',
  ])
  const text = formatNotesReport(r)
  assert.equal(text.split('\n')[0], `${file}: 20 bars at 115.0 BPM, 40 s, style groove. 14 pass, 10 fail, 2 n/a`)
  assert.match(text, /^PASS  breaths: longest stretch without a 1-beat rest: 1\.7 bars$/m)
  assert.match(formatNotesReport(r, true), /^\| breaths \| longest stretch without a 1-beat rest: 1\.7 bars \| <= 4 bars \| melody \(b\) Phrase \| PASS \|$/m)
})
