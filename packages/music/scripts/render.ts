// A piece's code -> a 24-bit WAV.
//
//   tsx scripts/render.ts <piece.js> <seconds> <out.wav> [--set cc0|cc-by] [--sounds <dir>] [--pinned]
//                         [--stems groups|parts|orbits]
//
// A render plays whatever the piece names, sound packs it loads with samples() included (a relative pack is
// read from the piece's own directory). --set holds it to a sound set instead: cc0 (a render that can be
// released as CC0) or cc-by (adds the sounds that need a credit), and a sound outside the set stops it.
// The sounds directory is --sounds, else $VOS_MUSIC_SOUNDS.
// --pinned renders in the Chromium build this version of Playwright pins (install it once with
// `playwright install chromium`) instead of the installed Chrome: the build a release is made on, since
// it is the same on every machine. The render's provenance is written beside the audio, as <out>.provenance.json.
// --stems also writes the piece as stems, to <out>.stems/<name>.wav: drums, bass and other (groups), one per
// `$:` statement (parts) or one per bus (orbits). A stem is taken before the end of the master chain (no
// limiter), and every stem is written at one common gain, so the files add up to the mix as it stood before
// the limiter. <out>.stems/stems.json says what each stem holds, the gain, how far the sum is from the mix,
// and each stem's own provenance (the sound files heard in it, and their licences).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fromCaller } from './caller.ts'
import { dirname, resolve } from 'node:path'
import { encodeWav24 } from '../src/master/index.ts'
import { launchBrowser, renderPiece, renderStems, SoundSetError, type RenderPieceResult, type RenderStemsResult } from '../src/node/index.ts'
import { SOUND_SETS, type SoundSet } from '../src/sounds/index.ts'

const args = process.argv.slice(2)
const flag = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : undefined }
const soundsDir = flag('--sounds')
const set = flag('--set') as SoundSet | undefined
const by = flag('--stems') as 'groups' | 'parts' | 'orbits' | undefined
const pinned = args.includes('--pinned')
if (pinned) args.splice(args.indexOf('--pinned'), 1)
const [fileArg, secs, outArg] = args
const file = fileArg && fromCaller(fileArg), out = outArg && fromCaller(outArg)
if (!file || !secs || !out || (set && !SOUND_SETS.includes(set)) || (by && !['groups', 'parts', 'orbits'].includes(by))) { console.error('usage: render.ts <piece.js> <seconds> <out.wav> [--set cc0|cc-by] [--sounds <dir>] [--pinned] [--stems groups|parts|orbits]'); process.exit(2) }
const browser = await launchBrowser({ channel: pinned ? 'chromium' : undefined })
const opts = { seconds: Number(secs), sounds: set, soundsDir, browser, packsDir: dirname(resolve(file)) }
const refused = (e: unknown): never => {
  if (!(e instanceof SoundSetError)) throw e
  console.error(e.message)
  process.exit(1)
}
const code = readFileSync(file, 'utf8')
const st: RenderStemsResult | null = by ? await renderStems(code, { ...opts, by }).catch(refused) : null
const r: RenderPieceResult = st ? st.piece : await renderPiece(code, opts).catch(refused)
const p = r.provenance
writeFileSync(`${out}.provenance.json`, JSON.stringify(p, null, 2) + '\n')
writeFileSync(out, encodeWav24(r.audio, r.sampleRate))
const m = r.master
console.log(`${out}: ${r.events.length} events (${r.evaluateMs} ms), rendered ${r.renderMs} ms in ${p.browser}, ${m.lufs.toFixed(1)} LUFS, peak ${m.truePeak.toFixed(1)} dBTP (before master ${r.truePeakIn.toFixed(1)} dBTP, ${m.lufsIn.toFixed(1)} LUFS; trim ${m.trimDb.toFixed(1)} dB, limiter max GR ${m.maxGrDb.toFixed(1)} dB), ${p.files.length} sound files (${p.sounds.set ? `held to ${p.sounds.set}: ` : ''}${p.licenses.join(' + ') || 'synth sources only'})`)
for (const from of p.packs) console.log(`from outside the engine: ${from}`)
for (const c of p.credits) console.log(`credit: ${c.sound} (${c.license}): ${c.credit}`)
if (st) {
  // one gain for every stem: the master's own trim, less whatever keeps the loudest stem under full scale
  const top = Math.max(...st.stems.map((s) => s.peakDb))
  const gainDb = Math.min(r.master.trimDb, -0.1 - top)
  const g = 10 ** (gainDb / 20)
  const dir = `${out}.stems`
  mkdirSync(dir, { recursive: true })
  for (const s of st.stems) writeFileSync(`${dir}/${s.name}.wav`, encodeWav24([s.audio[0].map((x) => x * g), s.audio[1].map((x) => x * g)], r.sampleRate))
  writeFileSync(`${dir}/stems.json`, JSON.stringify({
    piece: file, by, stage: 'before the end of the master chain (no limiter)', gainDb, residualDb: st.residualDb,
    parts: st.parts,
    stems: st.stems.map((s) => ({ name: s.name, file: `${s.name}.wav`, parts: s.parts.map((i) => st.parts[i].name), events: s.events, peakDb: s.peakDb + gainDb, provenance: s.provenance })),
  }, null, 2) + '\n')
  console.log(`${dir}: ${st.stems.length} stems by ${by} (${st.stems.map((s) => `${s.name} ${Number.isFinite(s.peakDb) ? (s.peakDb + gainDb).toFixed(1) + ' dBFS' : 'silent'}`).join(', ')}), written at ${gainDb.toFixed(1)} dB; their sum is ${st.residualDb.toFixed(1)} dB from the mix before the limiter; ${st.ms} ms for every render`)
}
if (r.missing.length) console.log(`missing sounds (silent): ${r.missing.join(', ')}`)
if (r.failedUrls.length) console.log(`failed urls: ${r.failedUrls.length}`)
process.exit(r.missing.length || r.failedUrls.length ? 1 : 0)
