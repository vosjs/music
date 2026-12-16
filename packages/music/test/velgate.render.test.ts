import { afterAll, describe, expect, test } from 'vitest'
import { renderDiff } from '../src/node/index.ts'
import { mono, rms } from '../src/node/measure.ts'
import { BASE_VOICING, closeBrowser, renderCode, SOUNDS } from './helpers/render.ts'

describe.skipIf(!SOUNDS)('velocity and sustain', () => {
  afterAll(async () => { await closeBrowser() })
  for (const sound of ['grand', 'sax_tenor', 'sawtooth']) {
    test(sound + ' preserves soft tone through the written hold', async () => {
      const play = (suffix: string) => renderCode(
        `setcps(1)\n$: note('c4').s('${sound}').clip(.85).release(.015).velocity(.3).gain(.5)${suffix}`,
        1, { voicing: BASE_VOICING })
      const old = await play('.veltone(1)')
      const same = await play('.veltone(1).velgate(1)')
      expect(renderDiff(old, same, 48000).peakDb).toBe(-Infinity)
      const long = mono(await play('.veltone(1).velgate(0)'))
      const short = mono(old)
      expect(rms(short,30000,34000)).toBeLessThan(1e-6)
      expect(rms(long,30000,34000)).toBeGreaterThan(.00001)
      expect(rms(long,43500,47000)).toBeLessThan(1e-6)
      expect(rms(long,9000,14000)).toBeCloseTo(rms(short,9000,14000), 6)
      const bright = mono(await play('.velgate(0)'))
      expect(rms(long.map((v,i)=>v-bright[i]),9000,14000)).toBeGreaterThan(.00001)
    })
  }
})
