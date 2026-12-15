import { expect, test } from 'vitest'
import { buildFilterStage, type FilterStageSpec } from './engine.ts'
import { evaluate } from '../pattern/index.ts'

test('independent voice slopes preserve shared defaults, BP and cutoff modulation', () => {
  const ctx = { createBiquadFilter: () => ({ frequency: {}, Q: { setValueAtTime() {} }, connect() {} }) } as unknown as BaseAudioContext
  const stages = (type: FilterStageSpec['type'], v: Record<string, number>, ftype = '12db') =>
    buildFilterStage(ctx, { type, ftype, v, q: 0, t0: 0, stopAt: 1, sampleRate: 48000 }).frequency.length
  const v = evaluate("$: s('sine').hpslope(24).lpslope(12)").events(1)[0].value
  expect(stages('highpass', v)).toBe(2)
  expect(stages('lowpass', v, '24db')).toBe(1)
  expect(stages('lowpass', { lpslope: 24 })).toBe(2)
  expect(stages('bandpass', { lpslope: 24 })).toBe(1)
  expect(stages('lowpass', {})).toBe(1)
  expect(stages('highpass', {}, '24db')).toBe(2)
})
