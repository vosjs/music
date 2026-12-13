// The arrangement of a piece (src/checks/arrangement*.ts), as a report: parts and roles, the layer map,
// the chord of every bar, the ending, and the measures beside their targets. Advice only.
import { readFileSync } from 'node:fs'
import { ARRANGEMENT_TARGETS, checkArrangement, formatArrangementReport, type ArrangementLane } from '../checks/index.ts'
import { read, typed, usage, type Command } from './command.ts'

export const arrangementCheck: Command = {
  name: 'arrangement-check',
  summary: 'the arrangement of a piece beside its targets: parts and roles, layers, chords, the ending',
  usage: ['<piece.js> <seconds> [--lanes lane=part+part,...] [--drop id4,...] [--md] [--json]'],
  help: `--lanes  names a rhythm lane for a part number where the rules guess wrong: lead=3,ignore=5+6.
--drop   leaves out the targets measured on the named corpora (stock, id4, ours, gmd, rule).
--md     the report as Markdown tables. --json: the report as data.

No render and no sounds directory are needed. Exits 0 whatever the rows say: the report is for reading.`,
  async run(args, at) {
    const { opt, has, positional: [fileArg, sec] } = read(args, ['--lanes', '--drop'])
    const file = fileArg && typed(at, fileArg)
    if (!file || !sec) { console.error(usage(arrangementCheck, at)); return 2 }
    const lanes: Record<number, ArrangementLane> = {}
    for (const kv of (opt('--lanes') ?? '').split(',').filter(Boolean)) {
      const [lane, parts] = kv.split('=')
      for (const k of parts.split('+')) lanes[Number(k)] = lane as ArrangementLane
    }
    const drop = (opt('--drop') ?? '').split(',').filter(Boolean)
    const r = checkArrangement(file, readFileSync(file, 'utf8'), Number(sec), { lanes, targets: ARRANGEMENT_TARGETS.filter((t) => !drop.includes(t.source)) })
    console.log(has('--json') ? JSON.stringify(r, null, 1) : formatArrangementReport(r, has('--md')))
    return 0
  },
}
