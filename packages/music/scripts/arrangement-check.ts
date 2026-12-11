// The arrangement of a piece (src/checks/arrangement*.ts), as a report: parts and roles, the layer map,
// the chord of every bar, the ending, and the measures beside their targets. Advice only.
//
//   tsx scripts/arrangement-check.ts <piece.js> <seconds> [--lanes lane=part+part,...] [--card card.json]
//                                    [--exact-card] [--drop id4,...] [--md] [--json]
//
// --lanes names a rhythm lane for a part number where the rules guess wrong: lead=3,ignore=5+6.
// --card lays the piece beside a reference card (a JSON object of the study's measure names) instead of
//   the targets table; --exact-card says the card was measured from exact events, not from audio.
// --drop leaves out the targets measured on the named corpora (stock, id4, ours, gmd, rule).
// Exits 0 whatever the rows say: the report is for reading.
import { readFileSync } from 'node:fs'
import { fromCaller } from './caller.ts'
import { ARRANGEMENT_TARGETS, checkArrangement, compareToReference, formatArrangementReport, type ArrangementLane } from '../src/checks/index.ts'

const args = process.argv.slice(2)
const VALUED = ['--lanes', '--card', '--drop']
const opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined }
const [fileArg, sec] = args.filter((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]))
const file = fileArg && fromCaller(fileArg)
if (!file || !sec) {
  console.error('usage: tsx scripts/arrangement-check.ts <piece.js> <seconds> [--lanes lane=part+part,...] [--card card.json] [--exact-card] [--drop id4,...] [--md] [--json]')
  process.exit(2)
}
const lanes: Record<number, ArrangementLane> = {}
for (const kv of (opt('--lanes') ?? '').split(',').filter(Boolean)) {
  const [lane, parts] = kv.split('=')
  for (const k of parts.split('+')) lanes[Number(k)] = lane as ArrangementLane
}
const drop = (opt('--drop') ?? '').split(',').filter(Boolean)
const r = checkArrangement(file, readFileSync(file, 'utf8'), Number(sec), { lanes, targets: ARRANGEMENT_TARGETS.filter((t) => !drop.includes(t.source)) })
const card = opt('--card')
if (card) r.rows = compareToReference(r, JSON.parse(readFileSync(card, 'utf8')), { basis: args.includes('--exact-card') ? 'exact' : 'audio' })
console.log(args.includes('--json') ? JSON.stringify(r, null, 1) : formatArrangementReport(r, args.includes('--md')))
