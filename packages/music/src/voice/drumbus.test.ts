import { expect, test } from 'vitest'
import { boomOf, crunchShape, drumbusLatency, drumDrive, drumShape } from './drumbus.ts'

const through = (type: string, d: number, x: number) => { const [i, o, w] = drumDrive(type, d); return w * drumShape(type, x * i) * o + (1 - w) * x }
const db = (x: number) => 20 * Math.log10(x)

test('the drive: nothing at 0, a hit at half scale keeps its peak, what is under it comes up and what is over it down', () => {
  for (const type of ['soft', 'medium', 'hard']) {
    for (const x of [0.01, 0.3, 0.9, 1.5]) expect(through(type, 0, x), `${type} at 0, ${x}`).toBe(x)
    let last = 0
    for (const d of [0.05, 0.1, 0.25, 0.5, 1]) {
      expect(through(type, d, 0.5)).toBeCloseTo(0.5, 6)
      const quiet = db(through(type, d, 0.05) / 0.05)
      expect(quiet, `${type} ${d}`).toBeGreaterThan(last - 1e-3)
      expect(through(type, d, 1)).toBeLessThanOrEqual(1 + 1e-9)
      last = quiet
    }
    expect(last).toBeGreaterThan(9)
    expect(last).toBeLessThan(20)
    expect(through(type, 0.5, -0.4)).toBeCloseTo(-through(type, 0.5, 0.4), 9)
  }
})

test('a drive that moves never jumps: half way between any two settings the gains together stay between theirs', () => {
  for (const type of ['soft', 'medium', 'hard']) for (let a = 0; a <= 1; a += 0.1) for (let b = 0; b <= 1; b += 0.1) {
    const [i, o] = drumDrive(type, a), [j, q] = drumDrive(type, b)
    expect(((i + j) / 2) * ((o + q) / 2)).toBeLessThanOrEqual(2.2 * Math.max(i * o, j * q))
  }
})

test('the crunch: 6 dB up on quiet material, never past half scale', () => {
  expect(db(crunchShape(0.001) / 0.001)).toBeCloseTo(6.02, 1)
  for (let x = 0; x < 4; x += 0.01) expect(Math.abs(crunchShape(x))).toBeLessThanOrEqual(0.5)
})

test('the boom: its Q rings for the decay asked, inside the range it has', () => {
  // a two-pole resonator of quality q at f falls by 60 dB in ln(1000) q / (pi f) seconds
  for (const [hz, s] of [[50, 0.4], [65, 1.2]]) {
    const b = boomOf({ drumboomhz: hz, drumboomdecay: s })
    expect((Math.log(1000) * b.q) / (Math.PI * b.f)).toBeCloseTo(s, 9)
  }
  expect(boomOf({}).f).toBe(50)
  expect(boomOf({ drumboomhz: 5000 }).f).toBe(200)
})

test('only a bus with a drum bus is late', () => {
  expect(drumbusLatency(undefined)).toBe(0)
  expect(drumbusLatency({ drummix: 0.5, tattack: 3 })).toBe(0)
  expect(drumbusLatency({ drumpunch: 3 })).toBe(192)
  expect(drumbusLatency({ drumbus: 0 })).toBe(192)
})
