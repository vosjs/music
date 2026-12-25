import { expect, test } from 'vitest'
import { finishMaster, truePeakDb, type Stereo } from './index.ts'

test('true peak includes samples outside complete interpolation windows', () => {
  for (const length of [1, 2, 3, 4, 480]) {
    for (const i of new Set([0, Math.max(0, length - 2), length - 1])) {
      const audio: Stereo = [new Float32Array(length), new Float32Array(length)]
      audio[1][i] = -2
      expect(truePeakDb(audio)).toBeCloseTo(6.0206, 4)
      expect(finishMaster(audio, 48000, { ceiling: -1 }).truePeak).toBeLessThanOrEqual(-1)
    }
  }
})
