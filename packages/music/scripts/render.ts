// A piece's code -> a 24-bit WAV.
//
//   tsx scripts/render.ts <piece.js> <seconds> <out.wav> [--set cc0|cc-by] [--sounds <dir>] [--pinned]
//
// A render plays whatever the piece names, sound packs it loads with samples() included (a relative pack is
// read from the piece's own directory). --set holds it to a sound set instead: cc0 (a render that can be
// released as CC0) or cc-by (adds the sounds that need a credit), and a sound outside the set stops it.
// The sounds directory is --sounds, else $VOS_MUSIC_SOUNDS.
// --pinned renders in the Chromium build this version of Playwright pins (install it once with
// `playwright install chromium`) instead of the installed Chrome: the build a release is made on, since
// it is the same on every machine. The render's provenance is written beside the audio, as <out>.provenance.json.
import { readFileSync, writeFileSync } from 'node:fs'
import { fromCaller } from './caller.ts'
import { dirname, resolve } from 'node:path'
import { encodeWav24 } from '../src/master/index.ts'
import { launchBrowser, renderPiece, SoundSetError } from '../src/node/index.ts'
import { SOUND_SETS, type SoundSet } from '../src/sounds/index.ts'

const args = process.argv.slice(2)
const flag = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : undefined }
const soundsDir = flag('--sounds')
const set = flag('--set') as SoundSet | undefined
const pinned = args.includes('--pinned')
if (pinned) args.splice(args.indexOf('--pinned'), 1)
const [fileArg, secs, outArg] = args
const file = fileArg && fromCaller(fileArg), out = outArg && fromCaller(outArg)
if (!file || !secs || !out || (set && !SOUND_SETS.includes(set))) { console.error('usage: render.ts <piece.js> <seconds> <out.wav> [--set cc0|cc-by] [--sounds <dir>] [--pinned]'); process.exit(2) }
const browser = await launchBrowser({ channel: pinned ? 'chromium' : undefined })
const r = await renderPiece(readFileSync(file, 'utf8'), { seconds: Number(secs), sounds: set, soundsDir, browser, packsDir: dirname(resolve(file)) }).catch((e) => {
  if (!(e instanceof SoundSetError)) throw e
  console.error(e.message)
  process.exit(1)
})
const p = r.provenance
writeFileSync(`${out}.provenance.json`, JSON.stringify(p, null, 2) + '\n')
writeFileSync(out, encodeWav24(r.audio, r.sampleRate))
const m = r.master
console.log(`${out}: ${r.events.length} events (${r.evaluateMs} ms), rendered ${r.renderMs} ms in ${p.browser}, ${m.lufs.toFixed(1)} LUFS, peak ${m.truePeak.toFixed(1)} dBTP (before master ${r.truePeakIn.toFixed(1)} dBTP, ${m.lufsIn.toFixed(1)} LUFS; trim ${m.trimDb.toFixed(1)} dB, limiter max GR ${m.maxGrDb.toFixed(1)} dB), ${p.files.length} sound files (${p.sounds.set ? `held to ${p.sounds.set}: ` : ''}${p.licenses.join(' + ') || 'synth sources only'})`)
for (const from of p.packs) console.log(`from outside the engine: ${from}`)
for (const c of p.credits) console.log(`credit: ${c.sound} (${c.license}): ${c.credit}`)
if (r.missing.length) console.log(`missing sounds (silent): ${r.missing.join(', ')}`)
if (r.failedUrls.length) console.log(`failed urls: ${r.failedUrls.length}`)
process.exit(r.missing.length || r.failedUrls.length ? 1 : 0)
