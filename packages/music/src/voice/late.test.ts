// Automation carried on from part way through: the value it has reached, and what is left of it.
import { describe, expect, test } from 'vitest'
import { restOf, valueAt } from './late.ts'

type Asks = Parameters<typeof valueAt>[0]
const cases: Record<string, Asks> = {
  'a linear envelope': [{ kind: 'set', t: 1, v: 0 }, { kind: 'linear', t: 2, v: 1 }, { kind: 'linear', t: 4, v: 0.4 }, { kind: 'set', t: 6, v: 0.4 }, { kind: 'linear', t: 7, v: 0 }],
  'an exponential envelope': [{ kind: 'set', t: 1, v: 0 }, { kind: 'target', t: 1, v: 1.3, tau: 0.4 }, { kind: 'set', t: 2, v: 1 }, { kind: 'target', t: 2, v: 0.3, tau: 0.8 }, { kind: 'target', t: 6, v: 0, tau: 0.2 }],
  'exponential ramps': [{ kind: 'set', t: 1, v: 100 }, { kind: 'exp', t: 5, v: 6400 }, { kind: 'exp', t: 8, v: 50 }],
  'a curve, then its last value': [{ kind: 'set', t: 1, v: 3 }, { kind: 'curve', t: 1, len: 4, c: Float32Array.from([3, 9, 1, 4, 7]) }],
}
describe('a note picked up part way through', () => {
  for (const [name, asks] of Object.entries(cases)) test(`${name} goes on as it would have`, () => {
    for (const at of [0.5, 1, 1.4, 2, 3.3, 4.6, 5.5, 6.5, 9]) for (const t of [0, 0.01, 0.6, 1.9, 4]) {
      expect(valueAt(restOf(asks, 0, at), 0, at + t), `from ${at}, ${t} s on`).toBeCloseTo(valueAt(asks, 0, at + t), name.includes('curve') ? 0 : 5)
    }
  })
  test('nothing asked before the start is changed', () => {
    const asks = cases['exponential ramps']
    expect(restOf(asks, 0, 0.5)).toEqual(asks)
  })
})
