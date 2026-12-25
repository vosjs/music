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

// a bass seat with a sub under it, an answer of pure noise, and tops that take turns
const CAST = `setcpm(43)
const bass = cast('bass', { call: note("e1 ~ e1 g1"), dirt: s("pink*2"), turn: note("<e1 d1>") }, 'call dirt call dirt | call dirt turn turn')
const tops = cast('tops', { hats: s("hh*8"), ride: s("rd*8") }, 'hats*6 ride*2 | hats*6 ~*2')
// part: Low
$: bass.call.s("sine")
// part: Noise bass
$: bass.dirt.hpf(200)
// part: Reese
$: stack(bass.turn.s("sine"), bass.turn.add(note(12)).s("supersaw"))
// part: Hats
$: tops.hats
// part: Ride
$: tops.ride
$: s("bd*4")
`

test('the members of a bass seat are one bass, and the seat is read as its plan is written', () => {
  const r = checkNotes('synthetic', CAST, 32 / (43 / 60))
  assert.deepEqual(r.elements.map((e) => [e.role, e.label, e.poly]), [['drums', 'drums', 0], ['bass', 'Low', 0]])
  assert.deepEqual(r.elements[1].doubles, ['Noise bass', 'Reese'])
  const row = (item: string) => r.rows.find((x) => x.item === item)!
  assert.equal(row('who plays: bass').measured, '(call dirt call dirt call dirt turn*2) x4; the same holder for 2 bars at most')
  assert.equal(row('who plays: tops').measured, 'hats*6 ride*2 | hats*6 ~*2 | hats*6 ride*2 | hats*6 ~*2; the same holder for 6 bars at most')
  assert.equal(row('parts in blocks').result, 'PASS')
  assert.doesNotMatch(row('unchanged repeats').measured, /Low|Reese/)
})

test('a member no bar gives a note, and a seat one member keeps too long, are said', () => {
  const r = checkNotes('synthetic', `setcpm(30)\nconst b = cast('bass', { a: note("c2"), z: note("g2") }, 'a')\n$: b.a.s("sine")\n$: b.z.s("sine")\n`, 48)
  const seat = r.rows.find((x) => x.item === 'who plays: bass')!
  assert.equal(seat.result, 'FAIL')
  assert.equal(seat.measured, '(a*8) x3; the same holder for 24 bars at most; never heard: z')
})

test('a piece that names its sections is asked whether each block turns and closes', () => {
  const r = checkNotes('synthetic', `sections('drop 32')\n${CAST}`, 32 / (43 / 60))
  const row = (item: string) => r.rows.find((x) => x.item === item)!
  assert.equal(row('sections').measured, 'drop 32; 32 bars named')
  assert.equal(row('sections').result, 'PASS')
  // the tops leave for the last two bars of sixteen and the bass seat turns there: both blocks close
  assert.equal(row('blocks that close').result, 'PASS')
  assert.match(row('blocks that close').measured, /^2 of 2 blocks; changed by /)
  assert.equal(row('blocks that turn').result, 'PASS')
})

test('a block that ends as its phrase before ended is said, and a bar outside every section', () => {
  const loop = `setcpm(30)\nsections('intro 4 | drop 16')\n$: s("bd*4")\n$: note("c2 eb2 g2 c2").s("sine")\n`
  const r = checkNotes('synthetic', loop, 48)
  const row = (item: string) => r.rows.find((x) => x.item === item)!
  assert.equal(row('sections').result, 'FAIL')
  assert.equal(row('sections').measured, 'intro 4 | drop 16; 20 bars named; 4 bars that sound have no section, from bar 21')
  assert.equal(row('blocks that close').result, 'FAIL')
  assert.equal(row('blocks that close').measured, '0 of 1 blocks; the same as the phrase before in drop block 1')
  assert.equal(row('blocks that turn').result, 'FAIL')
})

test('a piece that names no sections has no section rows', () => {
  const r = checkNotes('synthetic', CAST, 32 / (43 / 60))
  assert.equal(r.rows.some((x) => /^sections$|^blocks that/.test(x.item)), false)
})

// 16 bars at 30 cycles a minute: an intro of eight bars and a drop of eight, read in blocks of eight and phrases of four
const WAYS = (extra: string) => `setcpm(30)\nsections('intro 8 | drop 8', { block: 8, phrase: 4 })\n$: s("bd*4")\n$: note("c2 eb2 g2 c2").s("sine")\n${extra}`
const way = (code: string) => checkNotes('synthetic', code, 32).rows.find((x) => x.item === 'ways into a block')!

test('a block that nothing leads into is said by name', () => {
  const r = way(WAYS(''))
  assert.equal(r.result, 'FAIL')
  assert.equal(r.measured, '0 of 1 marked; nothing marks the way into drop')
})

test('a part heard only in the bars before a block marks the way in', () => {
  const r = way(WAYS('$: s("white").mask("<0 0 0 0 0 0 1 1>")\n'))
  assert.equal(r.result, 'PASS')
  assert.match(r.measured, /^1 of 1 marked; by .+ \(only there\)$/)
})

test('a hit on the line alone marks the way in, and a part that comes in on the line and plays on does not', () => {
  const crash = way(WAYS('$: s("cr").mask("<0 0 0 0 0 0 0 0 1 0 0 0 0 0 0 0>")\n'))
  assert.equal(crash.result, 'PASS')
  assert.match(crash.measured, /\(on the line alone\)$/)
  const enters = way(WAYS('$: s("hh*8").mask("<0 0 0 0 0 0 0 0 1 1 1 1 1 1 1 1>")\n'))
  assert.equal(enters.result, 'FAIL')
})

test('a part that rests before the line, and a fill, mark the way in', () => {
  // the kick leaves the last beat of bar 8
  const rest = way(`setcpm(30)\nsections('intro 8 | drop 8', { block: 8, phrase: 4 })\n$: s("<[bd*4]!7 [bd bd bd ~]>")\n$: note("c2 eb2 g2 c2").s("sine")\n`)
  assert.equal(rest.result, 'PASS')
  assert.match(rest.measured, /\(rests\)$/)
  // the snare plays a run in bar 8
  const fill = way(WAYS('$: s("<[~ sd ~ sd]!7 [~ sd sd*2 sd*4]>")\n'))
  assert.equal(fill.result, 'PASS')
  assert.match(fill.measured, /\(a fill\)$/)
})

test('a seat whose members take turns is one voice: its turn is not a way in, its silence is', () => {
  const seat = (plan: string) => `setcpm(30)\nsections('intro 8 | drop 8', { block: 8, phrase: 4 })\n$: s("bd*4")\nconst b = cast('bass', { a: note("c2 c2"), z: note("g2 g2") }, '${plan}')\n$: b.a.s("sine")\n$: b.z.s("sine")\n`
  assert.equal(way(seat('a a a z')).result, 'FAIL')
  const quiet = way(seat('a a a z a a a ~'))
  assert.equal(quiet.result, 'PASS')
  assert.match(quiet.measured, /bass \(rests\)/)
})

test('a part that comes in before the line and plays on is a pickup, and a last bar alone is not asked', () => {
  const pickup = way(WAYS('$: s("hh*8").mask("<0 0 0 0 0 0 0 1 1 1 1 1 1 1 1 1>")\n'))
  assert.equal(pickup.result, 'PASS')
  assert.match(pickup.measured, /\(a pickup\)$/)
  // a one-bar hit after the drop is an ending: one way in is asked, the drop's
  const hit = way(`setcpm(30)\nsections('intro 8 | drop 8 | hit 1', { block: 8, phrase: 4 })\n$: s("bd*4")\n$: note("c2 eb2 g2 c2").s("sine")\n`)
  assert.equal(hit.measured, '0 of 1 marked; nothing marks the way into drop')
})

test('a piece of one block is not asked what leads into its second', () => {
  const r = way(`setcpm(30)\nsections('drop 16')\n$: s("bd*4")\n$: note("c2 eb2 g2 c2").s("sine")\n`)
  assert.equal(r.result, 'n/a')
})
