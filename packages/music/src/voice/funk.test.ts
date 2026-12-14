// The funk kit's pure helpers: the pitch moves of a note (scoop, fall, doit), the groove tables and how they move an
// event list, and how a vocoder's modulator is read. The audio side is in test/funk.render.test.ts.
import assert from 'node:assert/strict'
import { describe, test } from 'vitest'
import { evaluate } from '../pattern/index.ts'
import { applyGroove, grooveTime, grooveVel, MOVE_TIMES, pitchMoves, SCOOP_DIP, vocoderSource } from './funk.ts'

const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps

describe('pitch moves', () => {
  test('none set, or all 0: no move', () => {
    assert.equal(pitchMoves({}, 1, 1, false), null)
    assert.equal(pitchMoves({ scoop: 0, fall: 0, doit: 0 }, 1, 1, false), null)
  })

  test('a scoop starts the given semitones under the note at SCOOP_DIP level and arrives after its time', () => {
    const m = pitchMoves({ scoop: 2, scooptime: 0.1 }, 1, 1, false)!
    assert.equal(m.cents(0), -200)
    assert.ok(near(m.cents(0.05), -50))
    assert.equal(m.cents(0.1), 0)
    assert.equal(m.gain(0), SCOOP_DIP)
    assert.equal(m.gain(0.2), 1)
    assert.equal(m.ends, false)
    assert.equal(m.hold, 1)
  })

  test('a fall starts at the written end of a gated note and ends it: pitch down, level to 0', () => {
    const m = pitchMoves({ fall: 5 }, 0.5, 0.5, false)!
    const T = MOVE_TIMES.fall
    assert.equal(m.cents(0.5), 0)
    assert.ok(near(m.cents(0.5 + T), -500))
    assert.ok(near(m.cents(0.5 + T / 2), -125))
    assert.ok(near(m.gain(0.5 + T), 0))
    assert.ok(m.ends)
    assert.ok(near(m.end, 0.5 + T))
    assert.ok(near(m.hold, 0.5 + T))
  })

  test('on a one-shot sample (hold = the file), the fall finishes inside the file', () => {
    // written note 2 s, file 1.2 s: the fall runs from 0.9 to 1.2
    const m = pitchMoves({ fall: 3, falltime: 0.3 }, 1.2, 2, true)!
    assert.ok(near(m.end, 1.2))
    // written note 0.4 s, file 1.2 s: the fall starts at the written end
    const k = pitchMoves({ fall: 3, falltime: 0.3 }, 1.2, 0.4, true)!
    assert.ok(near(k.end, 0.7))
  })

  test('a doit rises; amounts are taken as sizes (the sign does not flip the move)', () => {
    const m = pitchMoves({ doit: -4, doittime: 0.2 }, 1, 1, false)!
    assert.ok(near(m.cents(1.2), 400))
    assert.ok(m.cents(1.1) > 0 && m.cents(1.1) < 200)
  })
})

describe('groove tables', () => {
  test('mpc16:S puts every second 16th at S% of its eighth', () => {
    assert.deepEqual(grooveTime('mpc16:58'), [0, 58 / 50 - 1])
    assert.deepEqual(grooveTime(['mpc16', 66]), [0, 66 / 50 - 1])
    assert.deepEqual(grooveTime('mpc16'), [0, 58 / 50 - 1])
    // clamped to 50..75
    assert.deepEqual(grooveTime('mpc16:90'), [0, 0.5])
  })

  test('mpc8:S swings eighths: the off eighth late by 2 (S/50 - 1) steps, the 16th after it half as much', () => {
    const t = grooveTime('mpc8:60')!
    assert.ok(near(t[2], 0.4) && near(t[3], 0.2) && t[0] === 0 && t[1] === 0)
  })

  test('written tables: arrays or colon lists; anything else is no table', () => {
    assert.deepEqual(grooveTime([0, 0.1, 0, -0.05]), [0, 0.1, 0, -0.05])
    assert.deepEqual(grooveTime('0:0.12'), [0, 0.12])
    assert.equal(grooveTime('swingy'), null)
    assert.deepEqual(grooveVel('1:0.6'), [1, 0.6])
    assert.equal(grooveVel([1, -1]), null)
  })

  test('an event list with no groove control is returned as it is', () => {
    const evs = [{ t: 0.1, dur: 0.1, value: { s: 'hh' } }]
    assert.equal(applyGroove(evs, 0.5, 1), evs)
  })

  test('groove moves the second 16th late and scales velocities by step; the first stays', () => {
    // 120 BPM: a cycle 2 s, a 16th 0.125 s
    const evs = [0, 1, 2, 3].map((i) => ({ t: i * 0.125, dur: 0.1, value: { s: 'hh', groove: 'mpc16:62', groovevel: [1, 0.5] } }))
    const out = applyGroove(evs, 0.5, 1)
    assert.ok(near(out[0].t, 0) && near(out[2].t, 0.25))
    assert.ok(near(out[1].t, 0.125 + 0.24 * 0.125) && near(out[3].t, 0.375 + 0.24 * 0.125))
    assert.deepEqual(out.map((e) => (e.value as any).velocity), [1, 0.5, 1, 0.5])
    // grooveamt scales the timing, groovesteps sets the grid (8 a cycle: eighths)
    const half = applyGroove([{ t: 0.125, dur: 0.1, value: { groove: 'mpc16:62', grooveamt: 0.5 } }], 0.5, 1)
    assert.ok(near(half[0].t, 0.125 + 0.12 * 0.125))
    const eighths = applyGroove([{ t: 0.25, dur: 0.1, value: { groove: [0, 0.2], groovesteps: 8 } }], 0.5, 1)
    assert.ok(near(eighths[0].t, 0.25 + 0.2 * 0.25))
  })

  test('groovehuman scatters by the seed and the event: the same twice, another seed another scatter, about the SD asked', () => {
    const evs = Array.from({ length: 400 }, (_, i) => ({ t: i * 0.125, dur: 0.1, value: { s: 'hh', groovehuman: 12 } }))
    const a = applyGroove(evs, 0.5, 7), b = applyGroove(evs, 0.5, 7), c = applyGroove(evs, 0.5, 8)
    assert.deepEqual(a.map((e) => e.t), b.map((e) => e.t))
    assert.notDeepEqual(a.map((e) => e.t), c.map((e) => e.t))
    const d = a.slice(1).map((e, i) => (e.t - evs[i + 1].t) * 1000)
    const sd = Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length)
    assert.ok(sd > 10 && sd < 14, `sd ${sd}`)
  })

  test('the notation passes a groove whole: "mpc16:58" and arrays reach the event as lists', () => {
    const v = evaluate('$: s("hh*4").groove("mpc16:58").groovevel([1, 0.7])').events(1)[0].value
    assert.deepEqual(v.groove, ['mpc16', 58])
    assert.deepEqual(v.groovevel, [1, 0.7])
  })
})

describe('vocoder source', () => {
  test('a number is a bus, a name (with :n) a sound', () => {
    assert.deepEqual(vocoderSource(3), { orbit: 3 })
    assert.deepEqual(vocoderSource('vox_funk'), { s: 'vox_funk' })
    assert.deepEqual(vocoderSource('vox_funk:4'), { s: 'vox_funk', n: 4 })
    assert.deepEqual(vocoderSource(['vox_funk', 4]), { s: 'vox_funk', n: 4 })
    assert.equal(vocoderSource(undefined), null)
    const v = evaluate('$: note("c3").s("sawtooth").vocoder("vox_cc0_m:4")').events(1)[0].value
    assert.deepEqual(vocoderSource(v.vocoder), { s: 'vox_cc0_m', n: 4 })
  })
})
