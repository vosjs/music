import { expect, test } from 'vitest'
import { pcmWarning } from './pcmWarning.ts'

const channel = (...samples: number[]) => Float32Array.from(samples)

test('full scale and quiet samples are representable', () => {
  expect(pcmWarning([channel(1, -1), channel(0, 0.5)], 48000)).toBeUndefined()
})

test('count either polarity and both channels once per affected frame', () => {
  expect(pcmWarning([channel(0, 0, 1.1), channel(0, -1.2, 1.2)], 1000)).toContain('2 stereo frames (first at 0.001 s)')
  expect(pcmWarning([channel(-1.1), channel(0)], 48000)).toContain('1 stereo frame (first at 0.000 s)')
})
