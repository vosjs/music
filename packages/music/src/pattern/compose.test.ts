// Variation functions (Strudel's, expected values from Strudel's exported events) and this engine's
// composition helpers (lead, approach, line, parseChord): npx tsx --test src/pattern/*.test.ts
import assert from 'node:assert/strict'
import { test } from 'vitest'
import { approachNotes, evaluate, lead, line, n, note, parseChord, s, unknownChords, type Pattern } from './index.ts'

function ev(p: Pattern, cycles = 1): [number, number, any][] {
  return p
    .queryArc(0, cycles)
    .filter((h) => h.hasOnset())
    .map((h) => [h.whole!.begin.valueOf(), h.whole!.end.valueOf(), h.value] as [number, number, any])
    .sort((a, b) => a[0] - b[0] || String(a[2].note).localeCompare(String(b[2].note)))
}
const notes = (p: Pattern, cycles = 1) => ev(p, cycles).map((e) => e[2].note)

// ---------------------------------------------------------------- Strudel functions (probed)

test('arp: indexes the stacked notes in order, wrapping, with the index pattern structure', () => {
  assert.deepEqual(notes(note('[c,eb,g]').arp('0 [0,2] 1 [0,2]')), ['c', 'c', 'g', 'eb', 'c', 'g'])
  // a 2-note chord in the second half: index 3 wraps to 1
  assert.deepEqual(notes(note('[c,e,g,b] [d,f]').arp('0 2 3 5')), ['c', 'g', 'f', 'f'])
})

test('pick: rounds and clamps the index, keeps the picked structure; pickmod wraps', () => {
  assert.deepEqual(notes(note(n('0 1.7 2.5 9').fmap((v: any) => v.n).pick(['c*4', 'd*4', 'e*4', 'f*4']))), ['c', 'e', 'f', 'f'])
  assert.deepEqual(notes(note(n('5 6').fmap((v: any) => v.n).pickmod(['c*2', 'd*2', 'e*2', 'f*2']))), ['d', 'e'])
})

test('inhabit squeezes a cycle of the picked pattern into each step', () => {
  const p = s(n('0 1').fmap((v: any) => v.n).inhabit(['bd sd', 'hh*3']))
  assert.deepEqual(ev(p).map((e) => [e[0], e[2].s]), [[0, 'bd'], [0.25, 'sd'], [0.5, 'hh'], [2 / 3, 'hh'], [5 / 6, 'hh']])
})

test('chunk: f on part c mod n, the pattern itself advancing like cat (cycle floor(c / n))', () => {
  const p = n('<0 10 20 30>*2').chunk(2, (x: Pattern) => x.add(n(100)))
  assert.deepEqual(ev(p, 4).map((e) => e[2].n), [100, 10, 0, 110, 120, 30, 20, 130])
  const back = n('0 1 2 3').chunkBack(4, (x: Pattern) => x.add(n(10)))
  assert.deepEqual(ev(back, 4).filter((e) => e[2].n >= 10).map((e) => e[2].n), [10, 13, 12, 11])
  const fast = n('<0 10 20 30>*2').fastChunk(2, (x: Pattern) => x.add(n(100)))
  assert.deepEqual(ev(fast, 2).map((e) => e[2].n), [100, 10, 20, 130])
})

test('someCyclesBy reads rand at the cycle start; wchoose uses cumulative weights', () => {
  const p = n('0').someCyclesBy(0.3, (x: Pattern) => x.add(n(10)))
  assert.deepEqual(ev(p, 8).map((e) => e[2].n), [10, 0, 0, 10, 10, 10, 0, 10])
  const piece = evaluate('$: s("x*8").n(wchoose([0,0.25],[2,0.5],[7,0.25]))')
  assert.deepEqual(piece.parts[0].queryArc(0, 1).map((h) => h.value.n), [0, 2, 2, 2, 2, 0, 0, 2])
})

test('linger, zoom, ribbon, brak', () => {
  assert.deepEqual(ev(n('0 1 2 3 4 5 6 7').linger(0.25)).map((e) => e[2].n), [0, 1, 0, 1, 0, 1, 0, 1])
  assert.deepEqual(ev(n('0 1 2 3 4 5 6 7').zoom(0.25, 0.75)).map((e) => e[2].n), [2, 3, 4, 5])
  assert.deepEqual(ev(n('<0 1 2 3 4 5 6 7>').ribbon(2, 3), 6).map((e) => e[2].n), [2, 3, 4, 2, 3, 4])
  assert.deepEqual(ev(n('0 1').brak(), 2).map((e) => [e[0], e[2].n]), [[0, 0], [0.5, 1], [1.25, 0], [1.5, 1]])
})

// ---------------------------------------------------------------- composition helpers

test('parseChord reads the symbols voicing() drops', () => {
  const pcs = (sym: string) => parseChord(sym)!.tones.map((t) => t.pc).sort((a, b) => a - b)
  assert.deepEqual(pcs('Cmaj7'), [0, 4, 7, 11])
  assert.deepEqual(pcs('Bdim7'), [2, 5, 8, 11])
  assert.deepEqual(pcs('Gsus4'), [0, 2, 7])
  assert.deepEqual(pcs('E7#9'), [2, 4, 7, 8, 11])
  assert.deepEqual(pcs('Fm7b5'), [3, 5, 8, 11])
  assert.equal(parseChord('Am7/G')!.bass, 7)
  assert.equal(parseChord('Xyz'), undefined)
  // the 3rd (or sus tone) is the most important tone, the 5th the least
  assert.equal(parseChord('G13')!.tones[0].role, '3')
  assert.equal(parseChord('G13')!.tones.at(-1)!.role, '5')
})

test('lead: fixed voice count, common tones held, upper voices move by small steps', () => {
  const vs = lead(['Dm9', 'G13', 'Cmaj9', 'A7b13', 'Bdim7', 'Gsus4'], { voices: 4, range: 'f3:c5', rootless: true, format: 'midi' }) as number[][]
  for (const v of vs) assert.equal(v.length, 4)
  for (let i = 1; i < vs.length; i++) {
    for (let k = 0; k < 4; k++) assert.ok(Math.abs(vs[i][k] - vs[i - 1][k]) <= 4, `voice ${k} leaps at chord ${i}: ${vs[i - 1]} -> ${vs[i]}`)
    const common = vs[i - 1].filter((m) => vs[i].some((x) => x % 12 === m % 12))
    for (const m of common) assert.ok(vs[i].includes(m) || vs[i].some((x) => x % 12 === m % 12), 'common tone kept')
  }
  // rootless: no D in the Dm9 voicing
  assert.ok(!vs[0].some((m) => m % 12 === 2))
  assert.deepEqual(lead(['C', 'G', 'Am', 'F'], { voices: 3, range: [55, 76] }), ['[E4,G4,C5]', '[D4,G4,B4]', '[E4,A4,C5]', '[F4,A4,C5]'])
})

test('lead: a top line that is a chord tone is followed, and a bass voice is added', () => {
  const vs = lead(['Fm9', 'Db9', 'Bbm9', 'Eb9'], { voices: 4, range: 'f3:c5', top: ['c5', 'ab4', 'ab4', 'g4'], bass: 'e1:e2', format: 'midi' }) as number[][]
  assert.deepEqual(vs.map((v) => v.at(-1)), [72, 68, 68, 67])
  assert.deepEqual(vs.map((v) => v[0]), [29, 37, 34, 39]) // F1 Db2 Bb1 Eb2, each nearest the one before
})

test('pat.lead: chord patterns voice-led from cycle 0, n picks one note', () => {
  const piece = evaluate('$: chord("<Dm9 G13 C^9>").lead({ rootless: true, range: "f3:c5" })\n$: n("0 3").chord("<Dm9 G13>").lead({ rootless: true, range: "f3:c5" })')
  const ch = piece.parts[0].queryArc(1, 2).map((h) => h.value.note)
  assert.deepEqual(ch, ['B3', 'E4', 'F4', 'A4'])
  // querying cycle 1 alone gives the same voicing as querying from 0
  assert.deepEqual(piece.parts[0].queryArc(0, 2).filter((h) => h.whole!.begin.valueOf() === 1).map((h) => h.value.note), ch)
  const arp = piece.parts[1].queryArc(0, 2).sort((a, b) => a.whole!.begin.cmp(b.whole!.begin))
  assert.deepEqual(arp.map((h) => h.value.note), [60, 69, 59, 69])
})

test('approachNotes: kinds', () => {
  const at = (k: string) => approachNotes('c3', k, { from: 'g2', scale: 'C:major' })
  assert.deepEqual(at('below'), [47])
  assert.deepEqual(at('above'), [49])
  assert.deepEqual(at('chromatic'), [47]) // from below
  assert.deepEqual(at('diatonic'), [47]) // B is the scale step below C
  assert.deepEqual(at('dominant'), [47]) // G2 would repeat the note before: a half step from below
  assert.deepEqual(approachNotes('c3', 'dominant', { from: 'f3' }), [55]) // G3, nearest F3
  assert.deepEqual(at('enclosure'), [50, 47])
  assert.deepEqual(at('run'), [46, 47])
})

test('approach: notes into the changes chosen by a kind pattern, previous note shortened; push anticipates', () => {
  const p = note('<c2 f2 g2 c2>').approach('<~ below push enclosure>', { len: 1 / 8, scale: 'C:major' })
  const e = ev(p, 4).map(([b, end, v]) => [b, end, v.note])
  // bar 2: a half step below F; bar 3: G pushed an 8th early; bar 4: enclosure D-B into C (G shortened)
  assert.deepEqual(e, [[0, 0.875, 'c2'], [0.875, 1, 40], [1, 1.875, 'f2'], [1.875, 2.875, 'g2'], [2.875, 2.9375, 38], [2.9375, 3, 35], [3, 4, 'c2']])
  // the same events when queried cycle by cycle
  const frag = [0, 1, 2, 3].flatMap((c) => p.queryArc(c, c + 1).filter((h) => h.hasOnset()).map((h) => [h.whole!.begin.valueOf(), h.whole!.end.valueOf(), h.value.note]))
  assert.deepEqual(frag.sort((a: any, b: any) => a[0] - b[0]), e)
})

test('line: events with ties over the bar line and velocities, looping', () => {
  const p = line([[1, 0, 8, 'c3 e3', 0.8], [1, 14, 18, 'd3']])
  const e = ev(p, 4).map(([b, end, v]) => [b, end, v.note, v.velocity])
  assert.deepEqual(e, [
    [0, 0.5, 'c3', 0.8], [0, 0.5, 'e3', 0.8], [0.875, 2, 'd3', 1],
    [2, 2.5, 'c3', 0.8], [2, 2.5, 'e3', 0.8], [2.875, 4, 'd3', 1],
  ])
})

test('voicing() records the chord symbols it drops', () => {
  evaluate('$: chord("<Cmaj7 Dm7>").voicing()').events(4)
  assert.ok(unknownChords.has('Cmaj7'))
  assert.ok(!unknownChords.has('Dm7'))
})

test('line stops on a note it cannot read, a double-quoted one included', () => {
  const run = (notes: string) => () => evaluate(`$: line([[1, 0, 4, 'c2'], [2, 8, 4, ${notes}]], { bars: 2 }).s('sine')`).events(4)
  assert.throws(run('"c2"'), /line\(\): event 2 \(bar 2, step 8\) has its notes in double quotes/)
  assert.throws(run(`['c2', "e2"]`), /double quotes/)
  assert.throws(run(`'c2 x9'`), /has "x9" where a note belongs/)
  assert.throws(run('NaN'), /where a note belongs/)
  for (const ok of [`'c2'`, `'c2 eb3, f#4'`, `['Gs3', 60]`, '61.5', `'60'`, `'a'`]) assert.doesNotThrow(run(ok), ok)
})
