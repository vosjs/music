// The named instruments in a render (pattern/instruments.ts): at one level, and dry when asked.
import { afterAll, describe, expect, test } from 'vitest'
import { integratedLufs } from '../src/master/loudness.ts'
import { INSTRUMENT_NAMES } from '../src/pattern/index.ts'
import { closeBrowser, renderCode, SOUNDS } from './helpers/render.ts'

const SR = 48000
/** a phrase in the range each was made for */
const PHRASE: Record<string, string> = {
  'round-bass': `note("a1 ~ a1 a2 f1 ~ c2 g1")`, 'warm-strings': `note("<[d3,a3,c4,f4] [b2,a3,d4,f4]>")`, 'glass-keys': `note("[c4,e4,b4] g4 [a3,c4,g4] e5")`,
  'brass-stab': `note("[g3,b3,d4,f#4] ~ [g3,c4,e4,b4] [a3,c4,e4,g4]")`,
  'wide-pad': `note("<[eb3,bb3,d4,g4] [eb3,g3,c4,bb4]>")`,
  'chord-stab': `note("~ [c4,e4,g4,b4] ~ [a3,c4,f4,g4]")`, pluck: `note("e4 c5 b4 g4 a4 e5 d5 c5")`, lead: `note("a4 c5 e5 d5")`,
}
const rms = (x: Float32Array, a: number, b: number) => { let s = 0; for (let i = a * SR; i < b * SR; i++) s += x[i] * x[i]; return 10 * Math.log10(s / ((b - a) * SR) + 1e-14) }

describe.skipIf(!SOUNDS)('named instruments', () => {
  afterAll(closeBrowser)

  test.each(INSTRUMENT_NAMES)('%s plays near the level they share', async (name) => {
    const out = await renderCode(`setcpm(30)\n$: instrument('${name}', ${PHRASE[name]}, { orbit: 5 })`, 4)
    expect(Math.abs(integratedLufs([out[0], out[1]], SR) + 21)).toBeLessThan(3.5)
  }, 60_000)

  test('space 0 has no tail', async () => {
    const tail = async (space: number) => rms((await renderCode(`setcpm(15)\n$: instrument('chord-stab', note("[c4,e4,g4] ~ ~ ~"), { orbit: 5, space: ${space} })`, 4))[0], 2, 3)
    const [wet, dry] = [await tail(1), await tail(0)]
    expect(wet).toBeGreaterThan(-75)
    expect(dry).toBeLessThan(wet - 25)
  }, 60_000)
})
