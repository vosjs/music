import { afterAll, describe, expect, test } from 'vitest'
import { renderDiff } from '../src/node/index.ts'
import { mono, rms } from '../src/node/measure.ts'
import { BASE_VOICING, closeBrowser, renderCode, SOUNDS } from './helpers/render.ts'

describe.skipIf(!SOUNDS)('sample slurs', () => {
  afterAll(async () => { await closeBrowser() })
  const play = (controls = '', sound = 'sax_tenor', notes = 'gs3 ds4 b3') =>
    renderCode(`setcps(1)\n$: note("${notes}").s('${sound}').clip(1).release(.02).gain(.55)${controls}`, 1, { voicing: BASE_VOICING })
  const m = '.mono(2)'
  const on = m + '.slur(.035)'
  test('neutral, gaps and synth glides are unchanged', async () => {
    for (const [sound, notes, control] of [['sax_tenor','gs3 ds4','.slur(0)'],['sax_tenor','gs3 ~ ds4','.slur(.03)'],['sine','gs3 ds4','.slur(.03)']]) {
      expect(renderDiff(await play(m, sound, notes), await play(m + control, sound, notes), 48000).peakDb).toBe(-Infinity)
    }
  })
  test('each destination matches its own sample after the fade and repeats exactly', async () => {
    const a = await play(on)
    expect(renderDiff(a, await play(on), 48000).peakDb).toBe(-Infinity)
    const x = mono(a), y = mono(await play()), old = mono(await play(m))
    for (const i of [16000,32000]) {
      expect(rms(x,i,i+1600)).toBeGreaterThan(.0001)
      expect(rms(x.map((v,k)=>v-y[k]),i+4800,i+10000)).toBeLessThan(.00001)
      expect(rms(x.map((v,k)=>v-old[k]),i+4800,i+10000)).toBeGreaterThan(.0001)
    }
  })
})
