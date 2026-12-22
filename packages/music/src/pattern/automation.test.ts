// Engine-extension controls on the pattern side: lanes, ramps, mix/master,
// rendered-edit lists, and the new controls passing through as plain controls.
import assert from 'node:assert/strict'
import { test } from 'vitest'
import { evaluate, shapeProgress } from './index.ts'

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`)

test('new controls pass through as plain controls (with Strudel aliases)', () => {
  const p = evaluate(`$: note("c3").s("sine").trem(4).tremolodepth(0.5).tremoloshape("sine").ph(2).phc(800).chorus(0.5).autopan(1)
    .veltone(0.7).rr(1).glide(0.05).mono(1).strum(0.02).strumdir("down").cut(1).roompre(0.03).roomtype("plate").roomhp(300)
    .delaylp(2000).pingpong(1).dline(1).duckmode("wet").swell(2).swellat(4).peak(1000).peakdb(-3).acurve(4)`)
  const v = p.events(2)[0].value
  assert.equal(v.tremolo, 4)
  assert.equal(v.phaser, 2)
  assert.equal(v.phasercenter, 800)
  for (const [k, x] of Object.entries({ tremolodepth: 0.5, tremoloshape: 'sine', chorus: 0.5, autopan: 1, veltone: 0.7, rr: 1, glide: 0.05, mono: 1, strum: 0.02, strumdir: 'down', cut: 1, roompre: 0.03, roomtype: 'plate', roomhp: 300, delaylp: 2000, pingpong: 1, dline: 1, duckmode: 'wet', swell: 2, swellat: 4, peak: 1000, peakdb: -3, acurve: 4 })) {
    assert.equal(v[k], x, k)
  }
})

test('plain pieces carry no lanes and no automation', () => {
  const p = evaluate(`$: note("c3 e3").s("sine").lpf(800)`)
  for (const e of p.events(2)) for (const x of Object.values(e.value)) assert.notEqual(typeof x, 'object')
  assert.equal(p.automation(2), undefined)
})

test('shapeProgress: lin, exp, log, s, curvature', () => {
  near(shapeProgress(0.5, 'lin'), 0.5)
  near(shapeProgress(0.5, 'exp'), (Math.exp(2) - 1) / (Math.exp(4) - 1))
  near(shapeProgress(0.5, 'log'), 1 - (Math.exp(2) - 1) / (Math.exp(4) - 1))
  near(shapeProgress(0.25, 's'), 0.15625)
  near(shapeProgress(0, 3), 0)
  near(shapeProgress(1, 3), 1)
  near(shapeProgress(2, 'exp'), 1)
})

test('ramp: a lane over the whole note (sampled every 5 ms, held through the release)', () => {
  const p = evaluate(`setcps(1)\n$: note("c3").s("sine").gain(ramp(0, 1)).release(0.2)`)
  const g = p.events(1)[0].value.gain
  assert.equal(g.dt, 0.005)
  near(g.lane[0], 0)
  near(g.lane[100], 0.5)
  near(g.lane[200], 1)
  near(g.lane.at(-1), 1)
  assert.ok(g.lane.length * g.dt >= 1.2)
})

test('ramp with its own length and shape', () => {
  const p = evaluate(`setcps(1)\n$: note("c3").s("sine").bend(ramp(-2, 0, 'exp', 0.2))`)
  const b = p.events(1)[0].value.bend
  near(b.lane[20], -2 + 2 * shapeProgress(0.5, 'exp'))
  near(b.lane[40], 0)
  near(b.lane[150], 0)
})

test('.cont(): a continuous signal sampled inside each note, in cycle time', () => {
  const p = evaluate(`setcps(0.5)\n$: note("c3").s("sine").lpf(saw.range(200, 1200).cont())`)
  const [e] = p.events(2)
  const c = e.value.cutoff
  near(c.lane[0], 200)
  near(c.lane[200], 200 + 1000 * 0.5) // 1 s = half a cycle at cps 0.5
  assert.ok(c.lane.at(-1) > 1199) // held at the note end, not wrapped
})

test('.cont() follows the cycle position of later notes', () => {
  const p = evaluate(`setcps(1)\n$: note("c3 e3").s("sine").pan(saw.cont())`)
  const [a, b] = p.events(1)
  near(a.value.pan.lane[0], 0)
  near(b.value.pan.lane[0], 0.5)
  near(b.value.pan.lane[50], 0.75)
})

test('rangex is exponential', () => {
  const p = evaluate(`setcps(1)\n$: note("c3").s("sine").lpf(saw.rangex(100, 10000).cont())`)
  near(p.events(1)[0].value.cutoff.lane[100], 1000, 1e-6)
})

test('controls of other notes are unaffected by lanes', () => {
  const p = evaluate(`setcps(1)\n$: note("c3 e3").s("sine").lpf("<500 900>")`)
  assert.deepEqual(p.events(2).map((e) => e.value.cutoff), [500, 500, 900, 900])
})

test('mix(): constants, words and patterns become bus settings (lanes at 5 ms)', () => {
  const p = evaluate(`setcps(1)\n$: s("bd").orbit(2)\nmix(2, { comp: -20, ratio: 4, sattype: "tube", gain: "<1 0.5>", lpf: saw.range(200, 2000) })\nbus(3, { wet: 0 })`)
  const a = p.automation(2)!
  const b = a.buses[2]
  assert.equal(b.comp, -20)
  assert.equal(b.ratio, 4)
  assert.equal(b.sattype, 'tube')
  assert.equal(b.gain.dt, 0.005)
  near(b.gain.lane[100], 1)
  near(b.gain.lane[300], 0.5)
  near(b.lpf.lane[100], 1100)
  assert.equal(a.buses[3].wet, 0)
})

test('a pattern that never moves becomes a plain number', () => {
  const a = evaluate(`$: s("bd")\nmix(1, { gain: "0.5" })`).automation(4)!
  assert.equal(a.buses[1].gain, 0.5)
})

test('master(): loudness target and rendered edits in seconds', () => {
  const p = evaluate(`setcps(0.5)\n$: s("bd")\nmaster({ lufs: -14, tapestop: [3, 1], stutter: [[1, 0.25, 4], { at: 2, len: 0.125, count: 2, pitch: 12 }] })`)
  const m = p.automation(8)!.master
  assert.equal(m.lufs, -14)
  assert.deepEqual(m.tapestop, [{ at: 6, len: 2 }])
  assert.equal(m.stutter.length, 2)
  assert.deepEqual([m.stutter[0].at, m.stutter[0].len, m.stutter[0].count], [2, 0.5, 4])
  assert.deepEqual([m.stutter[1].at, m.stutter[1].len, m.stutter[1].count, m.stutter[1].pitch], [4, 0.25, 2, 12])
})

test('dubstep tools: new controls, colon lists, slice() and bounce()', async () => {
  const p = evaluate(`setcpm(150 / 4)
$: s("bd").duck("2:3").duckdb("24:3").duckattack("0.12:0.06").formantseq("aw:ah:ee").formant(0.5).lfosync("8t").lfolpf(3).ott(0.4).clipper("soft").clipdb(4)
$: s("loop").slice(8, "0 3 ~ 7")
bounce("loop", note("g1*4").s("sine").fmi(2).lfofm(4), { bars: 2, root: "g1", fx: { ott: 0.5, clipper: "hard" } })`)
  const ev = p.events(1.6)
  const v = ev.find((e) => e.value.s === 'bd')!.value
  assert.deepEqual(v.duckorbit, [2, 3])
  assert.deepEqual(v.duckdb, [24, 3])
  assert.deepEqual(v.duckattack, [0.12, 0.06])
  assert.deepEqual(v.formantseq, ['aw', 'ah', 'ee'])
  for (const [k, x] of Object.entries({ formant: 0.5, lfosync: '8t', lfolpf: 3, ott: 0.4, clipper: 'soft', clipdb: 4 })) assert.equal(v[k], x, k)
  const sl = ev.filter((e) => e.value.s === 'loop').map((e) => [e.value.begin, e.value.end])
  assert.deepEqual(sl, [[0, 0.125], [0.375, 0.5], [0.875, 1]])
  const [b] = p.bounces()
  assert.equal(b.name, 'loop')
  assert.equal(b.root, 'g1')
  near(b.seconds, 2 / (150 / 240))
  assert.equal(b.events.length, 8)
  assert.equal(b.fx?.ott, 0.5)
  assert.equal(b.fx?.clipper, 'hard')
  // a plain piece has no bounces
  assert.deepEqual(evaluate(`$: s("bd")`).bounces(), [])
})

test('dubstep tools: note values, formant interpolation, LFO shapes', async () => {
  const { noteValueCycles, formantAt, formantSeq, makeLfo } = await import('../voice/dub.ts')
  near(noteValueCycles(8), 1 / 8)
  near(noteValueCycles('8t'), 1 / 12)
  near(noteValueCycles('8d'), 3 / 16)
  near(noteValueCycles('1/16t'), 1 / 24)
  near(noteValueCycles(0.5), 2)
  assert.ok(Number.isNaN(noteValueCycles('x')))
  const seq = formantSeq({ formantseq: ['aw', 'ah'] })
  const [f1, f2] = formantAt(seq, 0.5)
  near(f1, Math.sqrt(570 * 730), 1e-6)
  near(f2, Math.sqrt(840 * 1090), 1e-6)
  assert.deepEqual(formantAt(formantSeq({}), 1), [270, 2290, 3010])
  // 1/8 at 150 BPM (cps 0.625): 5 Hz; sine starts at 0, peaks half a period in
  const lfo = makeLfo({ lfosync: 8, lfogain: 1 }, 0, 150 / 240, 1)!
  near(lfo.at(0), 0)
  near(lfo.at(0.1), 1)
  near(lfo.at(0.2), 0, 1e-9)
  const del = makeLfo({ lfosync: 8, lfolpf: 1, lfodelay: 4, lfofade: 4 }, 0, 0.5, 1)!
  near(del.at(0.4), 0)
  near(del.amp(0.75), 0.5)
  assert.equal(makeLfo({ lfosync: 8 }, 0, 0.5, 1), null)
})

test('master({ loudness }) is one number below 0, refused as the piece is read', () => {
  const m = (x: string) => evaluate(`$: s("bd")\nmaster({ loudness: ${x} })`).automation(1)!.master
  assert.equal(m('-12.5').loudness, -12.5)
  assert.equal(m('null').loudness, null)
  for (const bad of ['14', '0', '"-9"', '"<-14 -12>"', '"loud"', 'sine', 'NaN']) assert.throws(() => m(bad), /one number in LUFS, below 0/, bad)
})
