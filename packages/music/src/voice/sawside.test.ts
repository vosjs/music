import { describe, expect, test } from 'vitest'
import { sawSide } from './engine.ts'

describe('where the voices of a saw stack sit', () => {
  test('even: each detune pair is split, the sides carry the same number of voices, an odd middle voice is centred', () => {
    for (let n = 2; n <= 16; n++) {
      const s = Array.from({ length: n }, (_, i) => sawSide(i, n, true))
      expect(s.reduce((a, b) => a + b, 0)).toBe(0)
      for (let i = 0; i < n; i++) expect(s[i] + s[n - 1 - i]).toBe(0)
      expect(s.filter((x) => x === 0).length).toBe(n % 2)
    }
    expect(sawSide(0, 1, true)).toBe(0)
  })
  test('without it the first law holds: even voices right, odd voices left, the centre saw of jpsaw centred', () => {
    expect(Array.from({ length: 5 }, (_, i) => sawSide(i, 5, false))).toEqual([1, -1, 1, -1, 1])
    expect(Array.from({ length: 7 }, (_, i) => sawSide(i, 7, false, 3))).toEqual([1, -1, 1, 0, 1, -1, 1])
  })
})
