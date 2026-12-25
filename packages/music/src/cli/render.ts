// A piece's code -> a 24-bit WAV.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { pieceFacts } from '../checks/facts.ts'
import { soundingEvents } from '../checks/sounding.ts'
import { encodeWav24, missedLoudness } from '../master/index.ts'
import { adviceLine, barSpan, launchBrowser, lostFiles, parseBars, renderDiff, renderPiece, renderStems, SoundSetError, type RenderPieceResult, type RenderStemsResult } from '../node/index.ts'
import { pcmWarning } from './pcmWarning.ts'
import { SOUND_SETS, type SoundSet } from '../sounds/index.ts'
import { typed, usage, type Command } from './command.ts'

export const render: Command = {
  name: 'render',
  summary: 'a piece to a mastered 24-bit WAV, with what made it and what it is written beside it',
  usage: [
    '<piece.js> <seconds> <out.wav> [--set cc0|cc-by] [--sounds <dir>] [--pinned] [--stems groups|parts|orbits] [--jobs <n>] [--determinism]',
    '<piece.js> <out.wav> --bars <a>..<b> [--times <n>] [the same flags]',
  ],
  help: `A render plays whatever the piece names, sound packs it loads with samples() included (a relative pack is
read from the piece's own directory). Three files are written beside the audio: <out.wav>.provenance.json,
what made the render; <out.wav>.facts.json, what the piece is as its own events say it: its tempo, where
its bars and beats fall, where parts come in and go out, and how it ends; and <out.wav>.events.json, every
note and hit as data (its start and length in seconds, its layer, its pitch and its level), which is what
a picture of the piece is drawn from.

--bars    renders only those bars of the piece, counted from 1 and both included: --bars 9..12, or --bars 9
          for one. The length is then the bars' own, so <seconds> is left out. The piece is still played
          from its start, so the bars hold what they hold in the piece: what rings into them from the bars
          before, and the mix as it stands there. The loudness, the trim and the limiter are the excerpt's
          own. No facts or events file is written for an excerpt: they are the piece's, from a whole render.
--times   plays the bars that many times end to end (a loop to listen to or to measure): the same audio
          again, so what rings past the last bar is cut at each seam.
--set     holds the render to a sound set: cc0 (CC0 or Unlicense sounds: a render that can be released as CC0) or cc-by (adds the
          sounds that need a credit). A sound outside the set stops it.
--sounds  the sounds directory. Default: $VOS_MUSIC_SOUNDS.
--pinned  renders in the Chromium build this version of Playwright pins (install it once with
          \`playwright install chromium\`) or not at all: the build a release is made on, since it is the
          same on every machine. Without it a render uses that build too, and the installed Chrome where it
          is missing. VOS_MUSIC_BROWSER=chrome asks for Chrome.
--stems   also writes the piece as stems, to <out.wav>.stems/<name>.wav: drums, bass and other (groups), one
          per \`$:\` statement (parts) or one per bus (orbits). A stem is taken before the end of the master
          chain (no limiter), and every stem is written at one common gain, so the files add up to the mix
          as it stood before the limiter. <out.wav>.stems/stems.json says what each stem holds, the gain,
          how far the sum is from the mix, and each stem's own provenance.
--jobs    how many of the stems' renders run at once. A stem is one more render of the whole piece. Left out,
          it follows the machine: its cores less two, at least 4 and at most 16. It changes how long the
          stems take and nothing in them.
--determinism renders the piece a second time in its own browser launch and refuses (exits 3, writes
          nothing) when the two renders differ by more than -120 dBFS anywhere; the 100 ms windows that
          differ are listed. The engine renders bit-identically run to run, so any difference is a bug.

A line that starts \`advice:\` names something that plays, but probably not as it was meant: a reverse swell
that does not rise (measured as it is rendered), or a bus clipper driven by clipdb with no clipceil. It is
advice: the audio is written as the piece says and the exit code is not changed.

Exits 1 when a sound the piece names is missing, when a setting of mix() or master() changes nothing (a
misspelt name, or one this engine does not have: the audio is written and the setting is named) or when a held
render is refused, 3 when --determinism finds two renders that differ.`,
  async run(argv, at) {
    const args = [...argv]
    const flag = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : undefined }
    const soundsDir = flag('--sounds')
    const set = flag('--set') as SoundSet | undefined
    const by = flag('--stems') as 'groups' | 'parts' | 'orbits' | undefined
    const barsArg = flag('--bars'), timesArg = flag('--times'), jobsArg = flag('--jobs')
    const jobs = jobsArg === undefined ? undefined : Number(jobsArg)
    const pinned = args.includes('--pinned')
    if (pinned) args.splice(args.indexOf('--pinned'), 1)
    const determinism = args.includes('--determinism')
    if (determinism) args.splice(args.indexOf('--determinism'), 1)
    const bars = parseBars(barsArg)
    const times = timesArg === undefined ? 1 : Number(timesArg)
    // with --bars the length is the bars' own: <piece.js> <out.wav>
    const [fileArg, secs, outArg] = bars && args.length === 2 ? [args[0], undefined, args[1]] : args
    const file = fileArg && typed(at, fileArg), out = outArg && typed(at, outArg)
    const badBars = (barsArg !== undefined && !bars) || (timesArg !== undefined && (!bars || !(Number.isInteger(times) && times >= 1)))
    if (!file || (!secs && !bars) || !out || badBars || (jobs !== undefined && !(Number.isInteger(jobs) && jobs >= 1)) || (set && !SOUND_SETS.includes(set)) || (by && !['groups', 'parts', 'orbits'].includes(by))) { console.error(usage(render, at)); return 2 }
    const code = readFileSync(file, 'utf8')
    const span = bars ? barSpan(code, bars[0], bars[1]) : null
    if (span && secs && span.to > Number(secs) + 1e-6) {
      console.error(`bars ${bars![0]}..${bars![1]} end at ${span.to.toFixed(2)} s of the piece, past the ${secs} s asked for. Leave <seconds> out, or ask for bars inside it.`)
      return 2
    }
    const seconds = span ? span.to : Number(secs)
    const browser = await launchBrowser({ channel: pinned ? 'chromium' : undefined })
    let st: RenderStemsResult | null = null
    let r: RenderPieceResult
    try {
      const opts = { seconds, sounds: set, soundsDir, browser, packsDir: dirname(file), ...(span ? { excerpt: { from: span.from, times } } : {}) }
      st = by ? await renderStems(code, { ...opts, by, concurrency: jobs }) : null
      r = st ? st.piece : await renderPiece(code, opts)
    } catch (e) {
      if (!(e instanceof SoundSetError)) throw e
      console.error(e.message)
      return 1
    } finally {
      await browser.close()
    }
    if (determinism) {
      // the second render in a browser of its own: what one launch's memory layout or timing did must not show
      const again = await launchBrowser({ channel: pinned ? 'chromium' : undefined })
      let r2: RenderPieceResult
      try {
        r2 = await renderPiece(code, { seconds, sounds: set, soundsDir, browser: again, packsDir: dirname(file), ...(span ? { excerpt: { from: span.from, times } } : {}) })
      } finally {
        await again.close()
      }
      const d = renderDiff(r.audio, r2.audio, r.sampleRate)
      if (d.peakDb > -120) {
        console.error(`refused: two renders of ${file} differ (peak ${d.peakDb.toFixed(1)} dBFS) at ${d.spots.slice(0, 20).map(([t, db]) => `${t.toFixed(1)} s (${db.toFixed(1)} dBFS)`).join(', ')}${d.spots.length > 20 ? ` and ${d.spots.length - 20} more windows` : ''}`)
        return 3
      }
      console.log(`determinism: two renders in separate browser launches ${Number.isFinite(d.peakDb) ? `differ by ${d.peakDb.toFixed(1)} dBFS at most` : 'are bit-identical'}`)
    }
    const p = r.provenance
    writeFileSync(`${out}.provenance.json`, JSON.stringify(p, null, 2) + '\n')
    // an excerpt has no facts or events of its own, and ones left beside this file by a whole render would now be wrong
    if (span) {
      rmSync(`${out}.facts.json`, { force: true })
      rmSync(`${out}.events.json`, { force: true })
    } else {
      writeFileSync(`${out}.facts.json`, JSON.stringify(pieceFacts(code, seconds), null, 2) + '\n')
      // one event a line would be a long file and one line an unreadable one: the head indented, the events packed
      const { events, ...head } = soundingEvents(code, seconds, p.seed)
      writeFileSync(`${out}.events.json`, JSON.stringify(head, null, 2).replace(/\n}$/, `,\n  "events": [\n${events.map((e) => `    ${JSON.stringify(e)}`).join(',\n')}\n  ]\n}\n`))
    }
    writeFileSync(out, encodeWav24(r.audio, r.sampleRate))
    const clipping = pcmWarning(r.audio, r.sampleRate)
    if (clipping) console.warn(clipping)
    const m = r.master
    console.log(`${out}: ${r.events.length} events (${r.evaluateMs} ms), rendered ${r.renderMs} ms in ${p.browser}, ${m.lufs.toFixed(1)} LUFS, peak ${m.truePeak.toFixed(1)} dBTP (before master ${r.truePeakIn.toFixed(1)} dBTP, ${m.lufsIn.toFixed(1)} LUFS; trim ${m.trimDb.toFixed(1)} dB, limiter max GR ${m.maxGrDb.toFixed(1)} dB), ${p.files.length} sound files (${p.sounds.set ? `held to ${p.sounds.set}: ` : ''}${p.licenses.join(' + ') || 'synth sources only'})`)
    const missed = missedLoudness(m)
    if (missed) console.log(missed)
    if (span) console.log(`bars ${bars![0]}${bars![1] > bars![0] ? `..${bars![1]}` : ''}: ${span.from.toFixed(2)} to ${span.to.toFixed(2)} s of the piece (a bar is ${span.bar.toFixed(3)} s)${times > 1 ? `, played ${times} times` : ''}, ${(r.audio[0].length / r.sampleRate).toFixed(2)} s of audio`)
    for (const from of p.packs) console.log(`from outside the engine: ${from}`)
    for (const c of p.credits) console.log(`credit: ${c.sound} (${c.license}): ${c.credit}`)
    if (st) {
      // one gain for every stem: the master's own trim, less whatever keeps the loudest stem under full scale
      const top = Math.max(...st.stems.map((s) => s.peakDb))
      const gainDb = Math.min(r.master.trimDb, -0.1 - top)
      const g = 10 ** (gainDb / 20)
      const dir = `${out}.stems`
      const parts = st.parts
      mkdirSync(dir, { recursive: true })
      for (const s of st.stems) writeFileSync(`${dir}/${s.name}.wav`, encodeWav24([s.audio[0].map((x) => x * g), s.audio[1].map((x) => x * g)], r.sampleRate))
      writeFileSync(`${dir}/stems.json`, JSON.stringify({
        piece: file, by, stage: 'before the end of the master chain (no limiter)', gainDb, residualDb: st.residualDb,
        parts,
        stems: st.stems.map((s) => ({ name: s.name, file: `${s.name}.wav`, parts: s.parts.map((i) => parts[i].name), events: s.events, peakDb: s.peakDb + gainDb, provenance: s.provenance })),
      }, null, 2) + '\n')
      console.log(`${dir}: ${st.stems.length} stems by ${by} (${st.stems.map((s) => `${s.name} ${Number.isFinite(s.peakDb) ? (s.peakDb + gainDb).toFixed(1) + ' dBFS' : 'silent'}`).join(', ')}), written at ${gainDb.toFixed(1)} dB; their sum is ${st.residualDb.toFixed(1)} dB from the mix before the limiter; ${st.ms} ms for every render`)
    }
    for (const warning of r.sampleWarnings ?? []) console.warn('sample index:', warning)
    if (r.missing.length) console.log(`missing sounds (silent): ${r.missing.join(', ')}`)
    if (r.failedUrls.length) console.log(`sound files that did not load (silent): ${lostFiles(r.failedFiles)}`)
    if (r.ignored.length) console.log(`settings with no effect: ${r.ignored.join(', ')}`)
    for (const a of r.advice) console.log(`advice: ${adviceLine(a)}`)
    return r.missing.length || r.failedUrls.length || r.ignored.length ? 1 : 0
  },
}
