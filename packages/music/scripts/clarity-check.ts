// The clarity of a piece, checked (src/checks/clarity.ts), as a report.
//
//   tsx scripts/clarity-check.ts <piece.js> <seconds> [--genre upbeat|chill|groove|cinematic|minimal]
//                                [--noise-bed] [--parts role=label,...] [--sounds <dir>] [--md] [--json]
//
// Renders the piece with its stems and its returns (five renders, side by side), then measures the master:
// reverb return, 200-500 Hz share, drum crest, 4-16 kHz floor, L/R correlation, loudness and true peak.
// --genre names the stock group the piece is compared with. --noise-bed says the genre carries a noise bed
// on purpose (the floor is then reported, not judged). --parts names a role for a part where the grouping
// into drums, bass and other guesses wrong: drums=perc+shaker.
// Exits 0 whatever the checks say: the report is advice, never a gate.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { checkClarity, formatClarityReport, STOCK_GROUPS, type PartRole, type StockGroup } from '../src/checks/index.ts'
import { renderStems } from '../src/node/index.ts'
import { fromCaller } from './caller.ts'

const args = process.argv.slice(2)
const VALUED = ['--genre', '--parts', '--sounds']
const opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined }
const [fileArg, sec] = args.filter((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]))
const file = fileArg && fromCaller(fileArg)
const genre = opt('--genre') as StockGroup | undefined
if (!file || !sec || (genre && !STOCK_GROUPS.includes(genre))) {
  console.error('usage: tsx scripts/clarity-check.ts <piece.js> <seconds> [--genre upbeat|chill|groove|cinematic|minimal] [--noise-bed] [--parts role=label,...] [--sounds <dir>] [--md] [--json]')
  process.exit(2)
}
const roles: Record<string, PartRole> = {}
for (const kv of (opt('--parts') ?? '').split(',').filter(Boolean)) {
  const [role, labels] = kv.split('=')
  for (const label of labels.split('+')) roles[label] = role as PartRole
}
const r = await renderStems(readFileSync(file, 'utf8'), { seconds: Number(sec), by: 'groups', roles, returns: true, soundsDir: opt('--sounds'), packsDir: dirname(resolve(file)) })
const report = checkClarity({
  sampleRate: r.piece.sampleRate, mix: r.piece.audio, events: r.piece.events, drums: r.stems.find((s) => s.name === 'drums')?.audio,
  returns: r.returns, premaster: r.premaster, genre, noiseBed: args.includes('--noise-bed'),
})
console.log(args.includes('--json') ? JSON.stringify(report, null, 1) : formatClarityReport(report, args.includes('--md')))
if (r.piece.missing.length) console.log(`missing sounds (silent): ${r.piece.missing.join(', ')}`)
