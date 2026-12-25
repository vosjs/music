// Core function unit tests: npx tsx --test src/pattern/*.test.ts
// Expected values come from Strudel's exported events (black-box probes).
import assert from 'node:assert/strict'
import { test } from 'vitest'
import {
  F, Fraction, arrange, cat, evaluate, randAt, perlinAt, saw, sine, stack, transpile, voiceChord,
  scaleNote, controlFunctions, type Pattern,
} from './index.ts'

// Controls are attached to patterns by name at load (controls.ts), so the type does not list them yet:
// the constructors are read loosely here.
const { chord, note, n, s } = controlFunctions as Record<string, (arg: any) => any>


function ev(p: Pattern, cycles = 1): [number, number, any][] {
  return p
    .queryArc(0, cycles)
    .filter((h) => h.hasOnset())
    .map((h) => [h.whole!.begin.valueOf(), h.whole!.end.valueOf(), h.value] as [number, number, any])
    .sort((a, b) => a[0] - b[0])
}
const close = (a: number, b: number) => Math.abs(a - b) < 1e-9

test('fraction: floats become simplest fractions', () => {
  assert.equal(F(0.1).toString(), '1/10')
  assert.equal(F(1 / 96).toString(), '1/96')
  assert.equal(F(0.25).add(F(0.75)).toString(), '1')
  assert.equal(Fraction.of(-7n, 2n).floor().toString(), '-4')
})

test('slowcat: each pattern continues where it left off', () => {
  const p = cat(n('<20 21>'), n('<30 31 32>'))
  assert.deepEqual(ev(p, 6).map((e) => e[2].n), [20, 30, 21, 31, 20, 32])
})

test('arrange: sections loop, each continuing its own cycles', () => {
  const p = arrange([2, n('<0 1 2>')], [1, n('<10 11>')])
  assert.deepEqual(ev(p, 9).map((e) => e[2].n), [0, 1, 10, 2, 0, 11, 1, 2, 10])
})

test('arrange with fractional sections keeps whole events', () => {
  const p = arrange([0.5, s('h')], [1.5, s('i j')])
  assert.deepEqual(ev(p, 2).map((e) => [e[0], e[1], e[2].s]), [[0, 1, 'h'], [0.5, 1, 'i'], [1, 1.5, 'j'], [1.5, 2, 'i']])
})

test('signals are sampled at the event start', () => {
  const p = s('x*4').lpf(saw.range(0, 1000)).gain(sine)
  const e = ev(p)
  assert.deepEqual(e.map((x) => x[2].cutoff), [0, 250, 500, 750])
  assert.ok(close(e[1][2].gain, 1))
})

test('swingBy delays the second half of each slice', () => {
  const e = ev(s('a*8').swingBy(1 / 4, 4))
  assert.deepEqual(e.map((x) => x[0]), [0, 0.15625, 0.25, 0.40625, 0.5, 0.65625, 0.75, 0.90625])
  assert.ok(e.every((x) => close(x[1] - x[0], 0.125)))
})

test('ply, chop, loopAt, segment', () => {
  assert.deepEqual(ev(s('b c').ply(2)).map((x) => x[2].s), ['b', 'b', 'c', 'c'])
  assert.deepEqual(ev(s('d').chop(4)).map((x) => [x[2].begin, x[2].end]), [[0, 0.25], [0.25, 0.5], [0.5, 0.75], [0.75, 1]])
  const l = ev(s('e').loopAt(2), 2)
  assert.deepEqual([l[0][1], l[0][2].unit], [2, 'c'])
  assert.deepEqual(ev(n(saw.segment(4).range(10, 20))).map((x) => x[2].n), [10, 12.5, 15, 17.5])
})

test('jux and juxBy pan around the existing pan (default 0.5)', () => {
  const j = ev(s('c').pan(0.3).jux((x: any) => x.speed(2)))
  assert.ok(close(j[0][2].pan, -0.2) && close(j[1][2].pan, 0.8))
  const k = ev(s('d').juxBy(0.8, (x: any) => x.speed(2)))
  assert.ok(close(k[0][2].pan, 0.1) && close(k[1][2].pan, 0.9))
})

test('struct and mask', () => {
  assert.deepEqual(ev(note('c4').struct('x ~ x x')).map((x) => x[0]), [0, 0.5, 0.75])
  const m = ev(note('c@4 d').mask('1 0 1 1 1'))
  assert.deepEqual(m.map((x) => [x[0], x[1]]), [[0, 0.8], [0.8, 1]])
})

test('arithmetic: notes become numbers, objects add key by key, plain numbers leave objects alone', () => {
  assert.equal(ev(note('c4').add(note(19)))[0][2].note, 79)
  assert.equal(ev(note('a#3').add(note(0.5)))[0][2].note, 58.5)
  assert.deepEqual(ev(n('1').gain(0.5).add(3))[0][2], { n: 1, gain: 0.5 })
  assert.deepEqual(ev(n('0').mul(note(2)))[0][2], { n: 0, note: 2 })
})

test('controls store Strudel names', () => {
  const v = ev(s('x').lpf(1).hpf(2).bpf(3).bpq(4).lpq(5).fm(6).duck(7).legato(8).size(9).dt(10).dfb(11))[0][2]
  assert.deepEqual(v, { s: 'x', cutoff: 1, hcutoff: 2, bandf: 3, bandq: 4, resonance: 5, fmi: 6, duckorbit: 7, clip: 8, roomsize: 9, delaytime: 10, delayfeedback: 11 })
  assert.deepEqual(ev(s('a:1:0.5'))[0][2], { s: 'a', n: 1, gain: 0.5 })
  assert.deepEqual(ev(s('p').distort('2:0.5'))[0][2], { s: 'p', distort: 2, distortvol: 0.5 })
  assert.deepEqual(ev(s('p').partials([1, 0.5]))[0][2], { s: 'p', partials: [1, 0.5] })
  // a duck names one bus per target, and the engine takes the list whole
  assert.deepEqual(ev(s('k').duck('2:3').duckdepth('0.8:0.4'))[0][2], { s: 'k', duckorbit: [2, 3], duckdepth: [0.8, 0.4] })
  assert.deepEqual(ev(s('k').duck(3).duckdepth(0.5))[0][2], { s: 'k', duckorbit: 3, duckdepth: 0.5 })
})

test('random values are a function of time (matched to Strudel)', () => {
  assert.equal(randAt(0), 0)
  assert.equal(randAt(1 / 16), 0.8426077850162983)
  assert.equal(randAt(0.25), 0.36975969187915325)
  assert.equal(randAt(1), 0.5195421651005745)
  assert.equal(randAt(-0.25), 0.3492536060512066)
  assert.ok(close(perlinAt(0.5), 0.25977108255028725))
})

test('degradeBy keeps rand >= amount; sometimesBy applies f where rand < amount', () => {
  const kept = ev(s('x*16').degradeBy(0.5), 1).map((x) => x[0] * 16)
  assert.deepEqual(kept, [1, 2, 5, 13, 15])
  const some = ev(s('y*8').sometimesBy(0.5, (x: any) => x.speed(2)))
  assert.deepEqual(some.map((x) => x[2].speed ?? 1), [2, 1, 2, 2, 2, 2, 2, 2])
})

test('voicings and scales', () => {
  assert.deepEqual(voiceChord('D'), [50, 57, 62, 66, 69])
  assert.deepEqual(voiceChord('A'), [49, 57, 61, 64, 69])
  assert.equal(voiceChord('Gmaj7'), undefined)
  assert.deepEqual(ev(chord('Bm7').voicing()).map((x) => x[2].note), ['A3', 'D4', 'Gb4', 'A4', 'B4'])
  assert.deepEqual(ev(n('0 5').chord('D').voicing()).map((x) => x[2].note), [50, 62])
  assert.equal(scaleNote(-8, 'A3:minor'), 'G2')
  assert.equal(scaleNote(2, 'A3:minor'), 'C4')
  assert.equal(scaleNote(4, 'F#2:pentatonic'), 'D#3')
  assert.equal(scaleNote(3, 'G:blues'), 'Db4')
  assert.equal(scaleNote(0, 'C:nonsense'), undefined)
})

test('transpile: $ parts, muted parts, double-quoted and template strings become mini-notation', () => {
  const out = transpile('const a = \'x y\'\n$: s("bd").gain(`0.5`)\n_$: s("hh")')
  assert.match(out, /__part\(s\(__mini\("bd"\)\)\.gain\(__mini\("0\.5"\)\)\)/)
  assert.match(out, /__mute\(s\(__mini\("hh"\)\)\)/)
  assert.match(out, /const a = 'x y'/)
})

test('evaluate: tempo, parts, events in seconds with clip in the duration', () => {
  const piece = evaluate('setcpm(30)\n$: s("e*2").clip("<1 2>")\n_$: s("muted")\nconst k = (p) => p.gain(0.5)\n$: k(note("c3"))')
  assert.equal(piece.cps, 0.5)
  const e = piece.events(4)
  assert.deepEqual(e.map((x) => [x.t, x.dur, x.value.s ?? x.value.note]), [
    [0, 1, 'e'], [0, 2, 'c3'], [1, 1, 'e'], [2, 2, 'e'], [2, 2, 'c3'], [3, 2, 'e'],
  ])
})

test('events start at 0: earlier onsets are dropped', () => {
  const piece = evaluate('setcpm(60)\n$: s("a").late(0.5)\n$: s("b").early(0.25)')
  assert.deepEqual(piece.events(2).map((x) => [x.t, x.value.s]), [[0.5, 'a'], [0.75, 'b'], [1.5, 'a'], [1.75, 'b']])
})

test('stack of strings', () => {
  assert.equal(ev(stack('a b', 'c')).length, 3)
})

test('a control on a long note gives the same pieces as scanning the whole note, without its square in work', () => {
  const show = (p: Pattern, b: number, e: number) => p.queryArc(b, e).map((h) => `${h.whole} ${h.part} ${JSON.stringify(h.value)}`)
  // slow(1) leaves the value as it is and is not known to be constant, so it takes the general path
  const held = (p: Pattern) => p.set(controlFunctions.gain(0.5)).set(controlFunctions.pan(0.2))
  const scanned = (p: Pattern) => p.set((controlFunctions.gain(0.5) as any).slow(1)).set((controlFunctions.pan(0.2) as any).slow(1))
  const notes = [note('c2').slow(12), note('c2').slow(12).late(2.3), note('c2 e2').slow(5), note('c2*3'), saw.fmap((x: number) => ({ x }))]
  for (const [i, p] of notes.entries()) {
    for (const [b, e] of [[0, 1], [0, 12], [1.5, 7.25], [-3, 2], [2.3, 2.3], [4, 4]]) {
      assert.deepEqual(show(held(p), b, e), show(scanned(p), b, e), `note ${i}, ${b}..${e}`)
    }
  }
  let reads = 0
  const long = 200
  let p: Pattern = note('c2').slow(long)
  for (let i = 0; i < 4; i++) p = p.set(controlFunctions.gain(0.5)).fmap((v: any) => { reads++; return v })
  assert.equal(p.queryArc(0, long).length, long)
  assert.equal(reads, 4 * long)
})
