import { expect, test } from 'vitest'
import { wtSpec } from './wavetable.ts'

test('one frame is a table that stands still, and two or more are read as before', () => {
  expect(wtSpec({ wtframes: [[1, 0.5]] })).toEqual({ kind: 'harm', frames: [[1, 0.5], [1, 0.5]] })
  expect(wtSpec({ wtwaves: [[0, 1, 0, -1]] })).toEqual({ kind: 'wave', frames: [[0, 1, 0, -1], [0, 1, 0, -1]] })
  expect(wtSpec({ wtframes: [[1], [1, 0.5]] })).toEqual({ kind: 'harm', frames: [[1], [1, 0.5]] })
  expect(wtSpec({ wtframes: [] })).toEqual({ kind: 'fm', n: 32, ratio: 1, index: 6 })
})
