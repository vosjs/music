// Renders that come out the same run to run. Chrome made the same graph render differently from page to page
// in five ways; src/voice/junction.ts removes them. Each case below is a minimal repro of one, rendered 8 times,
// each in a fresh page, with the patch: every render must be bit-identical to the first. Without the patch the
// worst difference comes and goes, so it is held to nothing: it is rendered and reported only when the table is
// asked for (VOS_MUSIC_ROWS=1), which is how to see that a case still shows what it was written to show.
//
//   sum:   8 oscillators into one GainNode (Chrome sums them in a pointer-hash order)
//   mix:   30 stereo convolvers into a mono destination (the down-mix adds 0.5 L, 0.5 R per input)
//   tail:  short notes, each osc -> gain -> biquad -> panner, into a resonant bus biquad; the voice biquad's end
//          of tail is applied on the main thread at a random quantum and resets the bus filter
//   param: an oscillator's detune with an automation curve and two inputs (vibrato, a step at 0.6 s): Chrome adds
//          the param's own value and each input in hash order (three terms)
//   clock: a worklet tone timed from currentTime while the main thread connects and disconnects nodes during the
//          render: the worklet scope's clock is updated under a try-lock and lags a quantum now and then
//
// Then the engine itself: a piece that uses the dubstep tools (worklets, bus OTT and clipper, bounce) rendered
// twice, each in its own browser launch, must be bit-identical.
//
// Needs a browser; the engine render also needs the sounds directory ($VOS_MUSIC_SOUNDS).
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, test } from 'vitest'
import { cacheDir, launchBrowser, renderDiff, renderEvents } from '../src/node/index.ts'
import { evaluate } from '../src/pattern/index.ts'
import { SOUNDS } from './helpers/render.ts'
import { printRows, row } from './helpers/rows.ts'

const CASES: Record<string, string> = {
  sum: `const ctx = new OfflineAudioContext(1, 48000, 48000), sum = ctx.createGain(); sum.connect(ctx.destination)
    for (let i = 0; i < 8; i++) { const o = ctx.createOscillator(); o.frequency.value = 100 + 37.3 * i; const g = ctx.createGain(); g.gain.value = 0.1 + 0.01 * i; o.connect(g); g.connect(sum); o.start() }`,
  mix: `const sr = 48000, ctx = new OfflineAudioContext(1, sr, sr), ir = ctx.createBuffer(2, 128, sr)
    for (let c = 0; c < 2; c++) { const x = ir.getChannelData(c); for (let i = 0; i < 128; i++) x[i] = Math.sin(i * (c + 1)) * Math.exp(-i / 40) }
    for (let j = 0; j < 30; j++) { const o = ctx.createOscillator(); o.frequency.value = 50 + j; const cv = ctx.createConvolver(); cv.normalize = false; cv.buffer = ir; o.connect(cv); cv.connect(ctx.destination); o.start() }`,
  tail: `const sr = 48000, S = 10, ctx = new OfflineAudioContext(2, sr * S, sr)
    const bus = ctx.createBiquadFilter(); bus.type = 'lowpass'; bus.frequency.value = 120; bus.Q.value = 12; bus.connect(ctx.destination)
    const notes = (t0) => { for (let i = 0; i < 3; i++) { const t = t0 + i * 0.15, o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 90 + 30 * i
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5, t + 0.003); g.gain.setValueAtTime(0.5, t + 0.07); g.gain.linearRampToValueAtTime(0, t + 0.08)
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 150; const pn = ctx.createStereoPanner(); pn.pan.value = -0.5 + 0.5 * i
      o.connect(g); g.connect(f); f.connect(pn); pn.connect(bus); o.start(t); o.stop(t + 0.085) } }
    notes(0.2); for (let s = 1; s < S; s++) ctx.suspend(s - 0.1).then(() => { notes(s + 0.2); ctx.resume() })`,
  param: `const ctx = new OfflineAudioContext(1, 48000, 48000), o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 587.33
    const c = new Float32Array(60); for (let i = 0; i < 60; i++) c[i] = 3 * Math.sin(i / 7); o.detune.setValueCurveAtTime(c, 0, 0.99)
    const lfo = ctx.createOscillator(); lfo.frequency.value = 5.2; const lg = ctx.createGain(); lg.gain.value = 16; lfo.connect(lg); lg.connect(o.detune); lfo.start(0)
    const st = ctx.createConstantSource(); st.offset.setValueAtTime(-200, 0.6); st.connect(o.detune); st.start(0)
    o.connect(ctx.destination); o.start(0)`,
  clock: `const sr = 48000, ctx = new OfflineAudioContext(1, sr * 10, sr)
    const proc = "registerProcessor('tone', class extends AudioWorkletProcessor { process(_, o) { const c = o[0][0]; for (let k = 0; k < c.length; k++) c[k] = 0.5 * Math.sin(2 * Math.PI * 220 * (currentTime + k / sampleRate)); return true } })"
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([proc], { type: 'application/javascript' })))
    new AudioWorkletNode(ctx, 'tone', { numberOfInputs: 0 }).connect(ctx.destination)
    for (let i = 0; i < 300; i++) { const o = ctx.createOscillator(), g = ctx.createGain(); g.gain.value = 0; o.connect(g); g.connect(ctx.destination); o.start() }
    const churn = setInterval(() => { for (let i = 0; i < 50; i++) { const g = ctx.createGain(); g.connect(ctx.destination); g.disconnect() } }, 0)
    ctx.addEventListener('complete', () => clearInterval(churn))`,
}
const RUNS = 8
const ORIGIN = 'https://determinism.local'

/** the patch as a page script: globalThis.J.installDeterministicSumming() */
async function junctionBundle(): Promise<string> {
  const out = join(cacheDir(), `junction.${process.pid}.js`)
  mkdirSync(cacheDir(), { recursive: true })
  const { build } = await import('esbuild')
  await build({ entryPoints: [join(import.meta.dirname, '..', 'src', 'voice', 'junction.ts')], bundle: true, format: 'iife', globalName: 'J', outfile: out, logLevel: 'error' })
  return out
}

const dbfs = (x: number) => (x ? `${(20 * Math.log10(x)).toFixed(1)} dBFS` : 'bit-identical')

describe('deterministic summing', () => {
  afterAll(() => printRows('determinism'))
  for (const [name, body] of Object.entries(CASES)) {
    test(`${name}: ${RUNS} renders in fresh pages are bit-identical with the patch`, async () => {
      const bundle = await junctionBundle()
      const browser = await launchBrowser()
      const worst: Record<string, number> = {}
      try {
        for (const patched of process.env.VOS_MUSIC_ROWS ? [false, true] : [true]) {
          const outs: Float32Array[] = []
          for (let k = 0; k < RUNS; k++) {
            const context = await browser.newContext()
            const page = await context.newPage()
            // (an https origin: AudioWorklet needs a secure context)
            await page.route(`${ORIGIN}/**`, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><p>repro' }))
            await page.goto(`${ORIGIN}/repro.html`)
            if (patched) { await page.addScriptTag({ path: bundle }); await page.evaluate('J.installDeterministicSumming()') }
            const data: number[] = await page.evaluate(`(async () => { ${body}; const b = await ctx.startRendering(); return [].concat(...Array.from({ length: b.numberOfChannels }, (_, c) => Array.from(b.getChannelData(c)))) })()`)
            outs.push(Float32Array.from(data))
            await context.close()
          }
          let w = 0
          for (const o of outs.slice(1)) for (let i = 0; i < o.length; i++) w = Math.max(w, Math.abs(o[i] - outs[0][i]))
          worst[patched ? 'patched' : 'unpatched'] = w
        }
      } finally {
        await browser.close()
      }
      row('junction', name, `patched ${dbfs(worst.patched)}${'unpatched' in worst ? ` (unpatched ${dbfs(worst.unpatched)})` : ''}`, `patched bit-identical in ${RUNS} renders`, worst.patched === 0)
    })
  }
})

// bus OTT and clipper, the FM, voice and wavetable worklets, a comb, ducking and a bounce sliced back
const PIECE = `setcpm(150 / 4)
bounce("loop", note("g1 g1 bb1 c2").s("sawtooth").gain(0.5).lpf(800).fmi(2).fmos(4).lfosync(8).lfofm(3), { bars: 1, root: "g1", fx: { ott: 0.6, clipper: "soft" } })
$: s("bd*4").bank("RolandTR909").gain(0.9).orbit(5).duck("2:3").duckdb("12:4").duckattack("0.12:0.08")
$: s("loop").slice(8, "0 3 1 7 2 5 4 6").ott(0.4).orbit(2)
$: note("<g3 bb3>").s("voice").syllable("yeah").gain(0.4).orbit(3)
$: note("g2").s("wt").wtpos(saw.slow(2)).comb(0.5).gain(0.3).orbit(3)
mix(2, { ott: 0.5, clipper: "soft", clipdb: 3 })
master({ clipper: "soft", clipdb: 2 })`

describe.skipIf(!SOUNDS)('the engine', () => {
  test('a piece with the dubstep tools renders bit-identically in two browser launches', async () => {
    const piece = evaluate(PIECE), seconds = 6.4
    const once = async () => {
      const browser = await launchBrowser()
      try {
        return (await renderEvents(piece.events(seconds), { seconds, cps: piece.cps, mix: piece.automation(seconds), bounces: piece.bounces(), browser })).audio
      } finally {
        await browser.close()
      }
    }
    const a = await once(), b = await once()
    const d = renderDiff(a, b, 48000)
    row('engine', 'two launches', Number.isFinite(d.peakDb) ? `differ by ${d.peakDb.toFixed(1)} dBFS at ${d.spots.length} windows` : 'bit-identical', 'bit-identical', d.peakDb === -Infinity)
  })
})
