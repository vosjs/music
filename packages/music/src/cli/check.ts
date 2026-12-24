// The gate: everything that can be measured about a piece without ears, in one report. Loudness and true
// peak and what the render played, how clear the mix is (from the render's stems and returns), the notes,
// the arrangement beside its targets. Every row is advice with its number: nothing blocks, and a clean
// report does not mean the piece sounds good.
import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { ARRANGEMENT_TARGETS, checkArrangement, checkClarity, checkNotes, formatArrangementReport, formatClarityReport, formatNotesReport, STOCK_GROUPS, type StockGroup } from '../checks/index.ts'
import { clipperAdvice, lostFiles, renderStems, SoundSetError, type Advice } from '../node/index.ts'
import { evaluate } from '../pattern/index.ts'
import type { MixInput } from '../voice/engine.ts'
import { SOUND_SETS, type SoundSet } from '../sounds/index.ts'
import { read, typed, usage, type Command } from './command.ts'

type Row = { item: string; measured: string; target: string; result: string; reason: string }

export const check: Command = {
  name: 'check',
  summary: 'everything that can be measured about a piece without ears, in one report',
  usage: ['<piece.js> <seconds> [--genre upbeat|chill|groove|cinematic|minimal] [--noise-bed] [--set cc0|cc-by] [--no-render] [--drop id4,...] [--md] [--json]'],
  help: `Loudness, true peak and what the render played; how clear the mix is; the notes; the arrangement beside
its targets. Every row is advice with its number: nothing blocks, and a clean report does not mean the
piece sounds good.

--genre      names the stock group the clarity rows compare with. --noise-bed says the genre carries a
             noise bed on purpose.
--set        holds the render to a sound set (a piece for a CC0 release is checked with --set cc0).
--no-render  skips the audio rows (no sounds directory needed). The settings, the notes and the arrangement
             are still read, in well under a second.
--drop       leaves out the targets measured on the named corpora (stock, id4, ours, gmd, rule).
--md         the report as Markdown tables. --json: the report as data.

Exits 0 whatever the rows say.`,
  async run(args, at) {
    const { opt, has, positional: [fileArg, sec] } = read(args, ['--set', '--drop', '--genre'])
    const set = opt('--set') as SoundSet | undefined
    if (!fileArg || !sec || (set && !SOUND_SETS.includes(set))) { console.error(usage(check, at)); return 2 }
    const file = typed(at, fileArg), seconds = Number(sec), md = has('--md')
    const code = readFileSync(file, 'utf8')
    const drop = (opt('--drop') ?? '').split(',').filter(Boolean)

    const asked = opt('--genre')
    const genre = STOCK_GROUPS.includes(asked as StockGroup) ? (asked as StockGroup) : undefined
    if (opt('--genre') && !genre) { console.error(`--genre is one of ${STOCK_GROUPS.join(', ')}`); return 2 }

    const audio: Row[] = []
    const row = (a: Advice): Row => ({ item: a.item, measured: a.found, target: a.wants, result: 'advice', reason: a.why })
    // what the settings say with no render: read from the piece's own mix()
    const settings: Row[] = clipperAdvice(evaluate(code).automation(seconds) as MixInput | undefined).map(row)
    let clarity = ''
    let clarityJson: unknown
    if (!has('--no-render')) {
      // one full render and four more beside it: drums, bass, other, and the piece with every return shut
      const st = await renderStems(code, { seconds, sounds: set, by: 'groups', returns: true, packsDir: dirname(file) }).catch((e) => {
        if (!(e instanceof SoundSetError)) throw e
        audio.push({ item: 'sound set', measured: 'stopped', target: `only ${set} sounds`, result: 'FAIL', reason: e.message })
        return null
      })
      if (st) {
        const r = st.piece
        const p = r.provenance, m = r.master
        const say = (item: string, measured: string, target: string, ok: boolean | null, reason: string) => audio.push({ item, measured, target, result: ok === null ? 'advice' : ok ? 'PASS' : 'FAIL', reason })
        for (const warning of r.sampleWarnings ?? []) say('sample index', warning, 'verify intentional wrap', null, '')
        say('sounds found', r.missing.length ? r.missing.join(', ') : 'all', 'every sound the piece names', !r.missing.length && !r.failedUrls.length, r.missing.length ? 'these names play nothing: a misspelt name or a sound this engine does not have' : r.failedUrls.length ? `did not load: ${lostFiles(r.failedFiles)}` : '')
        say('settings heard', r.ignored.length ? r.ignored.join(', ') : 'all', 'every setting of mix() and master() does something', !r.ignored.length, r.ignored.length ? 'these change nothing: a misspelt name or a setting this engine does not have' : '')
        say('loudness before the master', `${m.lufsIn.toFixed(1)} LUFS`, '-20 to -12 LUFS', m.lufsIn >= -20 && m.lufsIn <= -12, m.lufsIn > -12 ? 'the mix arrives hot: the limiter will work on every hit' : m.lufsIn < -20 ? 'the mix arrives quiet' : '')
        say('loudness', `${m.lufs.toFixed(1)} LUFS`, 'the piece\'s own master() target, if it sets one', null, `trim ${m.trimDb.toFixed(1)} dB`)
        say('true peak', `${m.truePeak.toFixed(1)} dBTP`, '-1 dBTP or under', m.truePeak <= -0.95, '')
        audio.push(...r.advice.filter((a) => a.from === 'heard').map(row))
        say('limiting', `${m.maxGrDb.toFixed(1)} dB at most`, '3 dB or less', m.maxGrDb <= 3.05, m.maxGrDb > 3.05 ? 'the limiter is doing the mix\'s work: lower the loud parts instead' : '')
        say('licences heard', p.licenses.join(' + ') || 'synth sources only', set ? `only ${set} sounds` : 'whatever the piece names', null,
          [...p.credits.map((c) => `credit owed: ${c.sound} (${c.license})`), ...p.packs.map((x) => `from outside the engine: ${x}`)].join('; '))
        const report = checkClarity({ sampleRate: r.sampleRate, mix: r.audio, events: r.events, drums: st.stems.find((x) => x.name === 'drums')?.audio, returns: st.returns, premaster: st.premaster, genre, noiseBed: has('--noise-bed') })
        clarity = formatClarityReport(report, md)
        clarityJson = report
      }
    }

    const notes = checkNotes(file, code, seconds)
    const arr = checkArrangement(file, code, seconds, { targets: ARRANGEMENT_TARGETS.filter((t) => !drop.includes(t.source)) })
    const targetsReport = formatArrangementReport(arr, md)

    if (has('--json')) {
      console.log(JSON.stringify({ file, seconds, audio, settings, clarity: clarityJson, notes, arrangement: arr }, null, 1))
      return 0
    }
    const table = (rows: Row[]) => rows.map((r) => `${r.result.padEnd(6)}  ${r.item.padEnd(28)}  ${r.measured.padEnd(22)}  ${r.target.padEnd(30)}  ${r.reason}`).join('\n')
    console.log(`# ${file} (${seconds} s)\n`)
    console.log('Every row is advice. A piece can pass every row and still sound wrong, and nobody has listened.\n')
    if (audio.length) console.log(`## The render\n\n${table(audio)}\n`)
    if (clarity) console.log(`## Clarity${genre ? `, beside the ${genre} stock group` : ' (no stock group named: --genre)'}\n\n${clarity}\n`)
    if (settings.length) console.log(`## Settings\n\n${table(settings)}\n`)
    console.log(`## Notes\n\n${formatNotesReport(notes, md)}\n`)
    console.log(`## Arrangement, beside the targets\n\n${targetsReport}\n`)
    return 0
  },
}
