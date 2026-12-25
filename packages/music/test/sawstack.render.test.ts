// Saw stacks, rendered: the left/right balance of sawpan("even") and the moving detune of detuneamt. The neutral
// settings render bit-identically to a piece without them.
import { afterAll, describe, test } from 'vitest'
import type { Stereo } from '../src/master/loudness.ts'
import { renderDiff } from '../src/node/index.ts'
import { db, rms } from '../src/node/measure.ts'
import { BASE_VOICING, closeBrowser, CORE_VOICING, renderCode, SOUNDS } from './helpers/render.ts'
import { printRows, row } from './helpers/rows.ts'

const SR = 48000
const at = (t: number) => Math.round(t * SR)
const same = (a: Stereo, b: Stereo) => renderDiff(a, b, SR).peakDb
const said = (d: number) => (d === -Infinity ? 'bit-identical' : `differ by ${d.toFixed(1)} dBFS`)
const STACKS = [['jpsaw', ''], ['supersaw', '.unison(5)'], ['supersaw', '.unison(7)'], ['supersaw', '.unison(8)']] as const
// many short notes with a wide detune: the saws start at random phases and beat slowly, so a few long notes would
// measure that chance and not the law
const piece = (s: string, x: string) => `setcpm(60)\n$: note("c3 e3 g3 b3 d4 f4 a4 c5 eb3 gb3 bb3 db4 ab3 b4 e4 g4").fast(0.5).s("${s}").detune(0.6).spread(1).attack(0.01).release(0.02).gain(0.2)${x}`

describe.skipIf(!SOUNDS)('saw stacks', () => {
  afterAll(async () => { await closeBrowser(); printRows('saw stacks') })

  for (const voicing of [BASE_VOICING, CORE_VOICING]) for (const [s, u] of STACKS) {
    test(`${s}${u} (${voicing}): even is balanced, neutral is identical`, async () => {
      const r = (x: string) => renderCode(piece(s, u + x), 16, { voicing })
      const lean = (a: Stereo) => db(rms(a[1], at(0.1), at(15.9))) - db(rms(a[0], at(0.1), at(15.9)))
      const plain = await r(''), even = await r('.sawpan("even")'), d = same(plain, await r('.detuneamt(1)'))
      // (a reference held to nothing: reported only when the table is asked for)
      if (process.env.VOS_MUSIC_ROWS) row('saw', `${s}${u} ${voicing}: right minus left, default`, `${lean(plain).toFixed(2)} dB`, 'the old law', true)
      row('saw', `${s}${u} ${voicing}: right minus left, even`, `${lean(even).toFixed(2)} dB`, 'within 0.5 dB', Math.abs(lean(even)) < 0.5)
      row('saw', `${s}${u} ${voicing}: detuneamt(1) vs none`, said(d), 'bit-identical', d === -Infinity)
    })
  }

  // how fast a partial beats says how far apart the saws are: the width of the A4 partial, as the rms distance from its centre
  for (const s of ['jpsaw', 'supersaw'] as const) {
    test(`${s}: detuneamt(ramp) opens the stack inside the note`, async () => {
      const a = await renderCode(`setcpm(60)\n$: note("a4").slow(8).s("${s}").detune(0.6).spread(0).clip(1).gain(0.3).detuneamt(ramp(0.05, 1, 'lin', 4))`, 8, { voicing: BASE_VOICING })
      const width = (t0: number) => {
        const n = 2 * SR, x = a[0].subarray(at(t0), at(t0) + n)
        let m0 = 0, m1 = 0, m2 = 0
        for (let f = 425; f <= 455; f += 0.25) {
          let re = 0, im = 0
          for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n), p = 2 * Math.PI * f * i / SR; re += w * x[i] * Math.cos(p); im += w * x[i] * Math.sin(p) }
          const e = re * re + im * im
          m0 += e; m1 += e * f; m2 += e * f * f
        }
        return Math.sqrt(Math.max(0, m2 / m0 - (m1 / m0) ** 2))
      }
      const w0 = width(0.02), w1 = width(5)
      row('saw', `${s}: width of A4 at the start and open`, `${w0.toFixed(2)} and ${w1.toFixed(2)} Hz`, 'at least 2.5 times wider', w1 > 2.5 * w0)
    })
  }
})
