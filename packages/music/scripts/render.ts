// A piece's code -> a 24-bit WAV.
//
//   tsx scripts/render.ts <piece.js> <seconds> <out.wav> [--sounds <dir>]
//
// The sounds directory is --sounds, else $VOS_MUSIC_SOUNDS.
import { readFileSync, writeFileSync } from 'node:fs'
import { encodeWav24 } from '../src/master/index.ts'
import { renderPiece } from '../src/node/index.ts'

const args = process.argv.slice(2)
const flag = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : undefined }
const soundsDir = flag('--sounds')
const [file, secs, out] = args
if (!file || !secs || !out) { console.error('usage: render.ts <piece.js> <seconds> <out.wav> [--sounds <dir>]'); process.exit(2) }
const r = await renderPiece(readFileSync(file, 'utf8'), { seconds: Number(secs), soundsDir })
writeFileSync(out, encodeWav24(r.audio, r.sampleRate))
const m = r.master
console.log(`${out}: ${r.events.length} events (${r.evaluateMs} ms), rendered ${r.renderMs} ms in ${r.browser}, ${m.lufs.toFixed(1)} LUFS, peak ${m.truePeak.toFixed(1)} dBTP (before master ${r.truePeakIn.toFixed(1)} dBTP, ${m.lufsIn.toFixed(1)} LUFS; trim ${m.trimDb.toFixed(1)} dB, limiter max GR ${m.maxGrDb.toFixed(1)} dB), ${r.played.length} sound files`)
if (r.missing.length) console.log(`missing sounds (silent): ${r.missing.join(', ')}`)
if (r.failedUrls.length) console.log(`failed urls: ${r.failedUrls.length}`)
process.exit(r.missing.length || r.failedUrls.length ? 1 : 0)
