// The clarity of a piece, checked (src/checks/clarity.ts), as a report.
import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { checkClarity, formatClarityReport, STOCK_GROUPS, type PartRole, type StockGroup } from '../checks/index.ts'
import { renderStems } from '../node/index.ts'
import { read, typed, usage, type Command } from './command.ts'

export const clarityCheck: Command = {
  name: 'clarity-check',
  summary: 'how clear the mix of a piece is, measured from a render with its stems',
  usage: ['<piece.js> <seconds> [--genre upbeat|chill|groove|cinematic|minimal] [--noise-bed] [--parts role=label,...] [--sounds <dir>] [--md] [--json]'],
  help: `Renders the piece with its stems and its returns (five renders, side by side), then measures the master:
reverb return, 200-500 Hz share, drum crest, 4-16 kHz floor, L/R correlation, loudness and true peak.

--genre      names the stock group the piece is compared with.
--noise-bed  says the genre carries a noise bed on purpose (the floor is then reported, not judged).
--parts      names a role for a part where the grouping into drums, bass and other guesses wrong:
             drums=perc+shaker.
--sounds     the sounds directory. Default: $VOS_MUSIC_SOUNDS.
--md         the report as Markdown tables. --json: the report as data.

Exits 0 whatever the checks say: the report is advice, never a gate.`,
  async run(args, at) {
    const { opt, has, positional: [fileArg, sec] } = read(args, ['--genre', '--parts', '--sounds'])
    const file = fileArg && typed(at, fileArg)
    const genre = opt('--genre') as StockGroup | undefined
    if (!file || !sec || (genre && !STOCK_GROUPS.includes(genre))) { console.error(usage(clarityCheck, at)); return 2 }
    const roles: Record<string, PartRole> = {}
    for (const kv of (opt('--parts') ?? '').split(',').filter(Boolean)) {
      const [role, labels] = kv.split('=')
      for (const label of labels.split('+')) roles[label] = role as PartRole
    }
    const r = await renderStems(readFileSync(file, 'utf8'), { seconds: Number(sec), by: 'groups', roles, returns: true, soundsDir: opt('--sounds'), packsDir: dirname(file) })
    const report = checkClarity({
      sampleRate: r.piece.sampleRate, mix: r.piece.audio, events: r.piece.events, drums: r.stems.find((s) => s.name === 'drums')?.audio,
      returns: r.returns, premaster: r.premaster, genre, noiseBed: has('--noise-bed'),
    })
    console.log(has('--json') ? JSON.stringify(report, null, 1) : formatClarityReport(report, has('--md')))
    if (r.piece.missing.length) console.log(`missing sounds (silent): ${r.piece.missing.join(', ')}`)
    return 0
  },
}
