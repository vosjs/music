import { describe, expect, test } from 'vitest'
import { truePeakLimit } from '../master/index.ts'
import { type Stereo, TAPS, TAPS_SIDE } from '../master/loudness.ts'
import { limiterDelay, limiterModule, limiterSettings } from './limiter.ts'

const SR = 48000
/** hits and noise over a tone, the two sides different, up to about `level` */
function loud(level: number, seconds = 2): Stereo {
  const n = seconds * SR, l = new Float32Array(n), r = new Float32Array(n)
  let s = 1
  for (let i = 0; i < n; i++) {
    const t = i / SR, h = t % 0.31
    s = (s * 16807) % 2147483647
    const hit = Math.exp(-h * 25) * Math.sin(2 * Math.PI * (60 + 900 * Math.exp(-h * 60)) * h)
    l[i] = level * (0.6 * hit + 0.3 * Math.sin(2 * Math.PI * 7001 * t) + 0.1 * (s / 2147483647 - 0.5))
    r[i] = level * (0.4 * hit - 0.4 * Math.sin(2 * Math.PI * 311 * t))
  }
  return [l, r]
}
/** through the live limiter in blocks, with its delay taken off */
function live(a: Stereo, ceiling: number, release: number, block = 128): Stereo {
  const { LimiterCore } = limiterModule({ sampleRate: SR, taps: TAPS })
  const late = limiterDelay(SR), core = new LimiterCore(late - TAPS_SIDE + 1), n = a[0].length
  const x = a.map((c) => { const p = new Float32Array(n + late); p.set(c); return p }), y = [new Float32Array(n + late), new Float32Array(n + late)]
  for (let i = 0; i < n + late; i += block) core.run(x.map((c) => c.subarray(i, i + block)), y.map((c) => c.subarray(i, i + block)), Math.min(block, n + late - i), ceiling, release)
  return [y[0].slice(late), y[1].slice(late)]
}
const apart = (a: Stereo, b: Stereo) => Math.max(...[0, 1].map((c) => a[c].reduce((m, x, i) => Math.max(m, Math.abs(x - b[c][i])), 0)))

describe('the live limiter', () => {
  // (but for the first 3 ms: a file has nothing before its first sample, and a player has silence, where a peak that
  // stands at the very start is already seen coming)
  test('it is the file\'s limiter, sample for sample', () => {
    const first = limiterDelay(SR), body = (a: Stereo): Stereo => [a[0].subarray(first), a[1].subarray(first)]
    for (const level of [1, 2, 6]) for (const [db, release] of [[-1, 0.15], [-3, 0.02], [-0.3, 0.6]]) {
      const a = loud(level), file: Stereo = [a[0].slice(), a[1].slice()]
      expect(truePeakLimit(file, SR, db, 3, release), 'the piece is limited').toBeGreaterThan(level > 1 ? 1 : -1)
      expect(apart(body(live(a, 10 ** (db / 20), release)), body(file)), `${level} at ${db} dB, ${release} s`).toBeLessThan(1e-6)
    }
  })

  test('sound under the ceiling passes untouched, and the size of a block is nothing to it', () => {
    const a = loud(0.4)
    expect(apart(live(a, 0.89, 0.15), a)).toBe(0)
    const b = loud(3)
    expect(apart(live(b, 0.89, 0.15), live(b, 0.89, 0.15, 77))).toBe(0)
  })

  test('its settings are the piece\'s, with the file\'s defaults', () => {
    expect(limiterSettings(undefined)).toEqual({ ceiling: 10 ** (-1.05 / 20), release: 0.15 })
    expect(limiterSettings({ ceiling: -2, limitrelease: 0.3 })).toEqual({ ceiling: 10 ** (-2.05 / 20), release: 0.3 })
  })
})
