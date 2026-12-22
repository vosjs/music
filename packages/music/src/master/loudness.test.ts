import { describe, expect, test } from 'vitest'
import { finishMaster, integratedLufs, LOUDNESS_WITHIN, missedLoudness, type Stereo, truePeakDb } from './index.ts'

const SR = 48000
/** drums over a bed: a hit twice a second, `hit` times as tall as the held tone under it */
function music(hit: number, bed = 0.1, seconds = 6): Stereo {
  const n = seconds * SR, l = new Float32Array(n), r = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const t = i / SR, h = t % 0.5
    const x = bed * Math.sin(2 * Math.PI * 330 * t) + hit * bed * Math.exp(-h * 30) * Math.sin(2 * Math.PI * 180 * h)
    l[i] = x
    r[i] = x * 0.9
  }
  return [l, r]
}
const copy = (a: Stereo): Stereo => [a[0].slice(), a[1].slice()]

describe('master({ loudness }): the level of the finished file', () => {
  test('it is met after the limiter, where `lufs` falls short, and the peaks stay under the ceiling', () => {
    const a = music(8)
    const old = finishMaster(copy(a), SR, { lufs: -13, maxgr: 24 })
    expect(old.lufs).toBeLessThan(-13.5)
    const out = copy(a), m = finishMaster(out, SR, { loudness: -13, maxgr: 24 })
    expect(Math.abs(m.lufs + 13)).toBeLessThanOrEqual(LOUDNESS_WITHIN)
    expect(integratedLufs(out, SR)).toBeCloseTo(m.lufs, 9)
    expect(truePeakDb(out)).toBeLessThanOrEqual(-1)
    expect(m.maxGrDb).toBeGreaterThan(old.maxGrDb)
    expect(missedLoudness(m)).toBeUndefined()
  })

  test('many levels, up and down, dense and spiky', () => {
    for (const hit of [0, 3, 8]) for (const loudness of [-30, -18, -14, -11]) {
      const m = finishMaster(music(hit), SR, { loudness, maxgr: 24, ceiling: -2 })
      expect(Math.abs(m.lufs - loudness), `hit ${hit} at ${loudness}: ${m.lufs}`).toBeLessThanOrEqual(LOUDNESS_WITHIN)
      expect(m.truePeak).toBeLessThanOrEqual(-2)
    }
  })

  test('a level the limiter does not touch is a plain gain', () => {
    const a = music(3), out = copy(a), m = finishMaster(out, SR, { loudness: -30 })
    expect(m.maxGrDb).toBe(0)
    const g = 10 ** (m.trimDb / 20)
    for (let i = 0; i < SR; i += 97) expect(out[0][i]).toBeCloseTo(a[0][i] * g, 6)
  })

  test('`maxgr` still holds: the file goes as loud as it may, and the miss is said', () => {
    const m = finishMaster(music(8), SR, { loudness: -6, maxgr: 3 })
    expect(m.lufs).toBeLessThan(-7)
    expect(m.maxGrDb).toBeGreaterThan(1.5)
    expect(m.maxGrDb).toBeLessThan(3.5)
    expect(missedLoudness(m)).toMatch(/^loudness -6 not reached: the file is at -\d+\.\d LUFS with the limiter taking \d\.\d dB/)
  })

  test('out of reach, it does not squash for nothing', () => {
    const a = music(8), hard = finishMaster(copy(a), SR, { loudness: -2, maxgr: 40 }), at12 = finishMaster(copy(a), SR, { loudness: -2, maxgr: 60 })
    expect(missedLoudness(hard)).toBeDefined()
    // twenty more dB allowed, and none of it taken: it would add nothing
    expect(Math.abs(at12.lufs - hard.lufs)).toBeLessThan(0.3)
    expect(hard.maxGrDb).toBeLessThan(36)
  })

  test('where a little limiting makes a file quieter, it takes the least limiting that reaches the level', () => {
    const a = music(14, 0.05), free = -1 - truePeakDb(a)
    const lufsAt = (gr: number) => finishMaster([a[0].map((x) => x * 10 ** ((free + gr) / 20)), a[1].map((x) => x * 10 ** ((free + gr) / 20))], SR, { maxgr: 99 }).lufs
    const bare = lufsAt(0), loudest = Math.max(...[2, 4, 6].map(lufsAt))
    // the cap leaves only limiting that adds nothing: the file is left as loud as the best of it
    const m = finishMaster(copy(a), SR, { loudness: -1, maxgr: 6 })
    expect(m.lufs).toBeGreaterThan(Math.max(bare, loudest) - 0.3)
    const target = lufsAt(9), got = finishMaster(copy(a), SR, { loudness: target, maxgr: 20 })
    expect(Math.abs(got.lufs - target)).toBeLessThanOrEqual(LOUDNESS_WITHIN)
    expect(got.maxGrDb).toBeLessThan(9.6)
  })

  test('silence stays silence, and a value that is no loudness is refused', () => {
    const quiet: Stereo = [new Float32Array(SR), new Float32Array(SR)]
    const m = finishMaster(quiet, SR, { loudness: -14 })
    expect(quiet[0].every((x) => x === 0)).toBe(true)
    expect(missedLoudness(m)).toMatch(/silent/)
    expect(() => finishMaster(music(3), SR, { loudness: 14 })).toThrow(/below 0/)
    expect(() => finishMaster(music(3), SR, { loudness: '<-14 -12>' as any })).toThrow(/one number/)
  })

  test('without it the report is as it was', () => {
    expect(Object.keys(finishMaster(music(3), SR, { lufs: -14 }))).toEqual(['lufsIn', 'lufs', 'truePeak', 'trimDb', 'maxGrDb'])
  })
})
