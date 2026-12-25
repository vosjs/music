// A split render: one pass that gives the mix and every stem.
//
// What is held here, on two pieces of the goldens (one with a compressor on a bus, one with a reversed swell):
// the mix of a split render is the audio of a plain render; the mix read out stretch by stretch is that same
// audio, sample for sample; and each stem is what a stem render gives (the other events muted).
//
// Needs a browser and the sounds directory ($VOS_MUSIC_SOUNDS); without the sounds the file is skipped.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'
import type { Stereo } from '../src/master/loudness.ts'
import { planStems, renderEvents, type RenderEventsResult } from '../src/node/index.ts'
import { evaluate } from '../src/pattern/index.ts'
import type { MixInput } from '../src/voice/engine.ts'
import { closeBrowser, sharedBrowser, SOUNDS } from './helpers/render.ts'

const HERE = import.meta.dirname
const codeOf = (name: string) => readFileSync(join(HERE, 'golden/pieces', `${name}.js`), 'utf8')
/** the largest difference between two buffers, dB re full scale (-Infinity: identical) */
function diffDb(a: Stereo, b: Stereo): number {
  let top = 0
  for (let c = 0; c < 2; c++) for (let i = 0; i < Math.max(a[c].length, b[c].length); i++) top = Math.max(top, Math.abs((a[c][i] ?? 0) - (b[c][i] ?? 0)))
  return top > 0 ? 20 * Math.log10(top) : -Infinity
}
const peak = (a: Stereo) => diffDb(a, [new Float32Array(0), new Float32Array(0)])

describe.skipIf(!SOUNDS)('a split render', () => {
  afterAll(closeBrowser)
  // (the reversed swell of x6-nu-disco plays from 30.5 s to 32.5 s)
  for (const [name, seconds] of [['x8-disco-funk', 24], ['x6-nu-disco', 34]] as const) {
    describe(name, () => {
      const code = codeOf(name)
      const piece = evaluate(code)
      const plan = planStems(code, seconds, 'groups')
      const mix = piece.automation(seconds) as MixInput | undefined
      const base = async () => ({ seconds, sounds: 'cc0' as const, packs: piece.packs, cps: piece.cps, seed: 1, mix, browser: await sharedBrowser(), ...(piece.bounces().length ? { bounces: piece.bounces() } : {}) })
      let split: Promise<RenderEventsResult> | undefined
      const once = () => (split ??= base().then((b) => renderEvents(plan.events, { ...b, split: plan.stemOf.map((s) => (s === null ? null : plan.names.indexOf(s))) })))

      test('its mix is the plain render, and the mix read out beside the stems is that audio', async () => {
        const [plain, s] = [await renderEvents(plan.events, await base()), await once()]
        expect(s.stems?.length).toBe(plan.names.length)
        expect(peak(s.audio)).toBeGreaterThan(-20)
        expect(diffDb(s.mixRead!, s.audio), 'the mix as read out, against the audio returned').toBe(-Infinity)
        // (two plain renders of a piece with a reversed swell differ by float noise: the same is allowed here)
        expect(diffDb(s.audio, plain.audio), 'the split mix against a plain render').toBeLessThan(-100)
      }, 600_000)

      test('each stem is what a stem render gives', async () => {
        const s = await once()
        for (const [k, stem] of plan.names.entries()) {
          const alone = await renderEvents(plan.events, { ...(await base()), mute: plan.stemOf.map((x) => x !== stem) })
          expect(peak(alone.audio), `${stem} sounds`).toBeGreaterThan(-60)
          expect(diffDb(s.stems![k], alone.audio), stem).toBeLessThan(-100)
        }
      }, 600_000)
    })
  }
})
