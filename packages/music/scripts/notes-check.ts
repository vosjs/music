// The notes of a piece, checked (src/checks/notes.ts), as a report.
//
//   tsx scripts/notes-check.ts <piece.js> <seconds> [--parts role=label,...] [--chords "Am F C G"]
//                              [--style groove|ambient] [--md] [--json]
//
// --parts names a role for a part where the checker guesses wrong: lead=pluck,ignore=pad+riser.
// Exits 0 whatever the checks say: the report is for reading.
import { readFileSync } from 'node:fs'
import { fromCaller } from './caller.ts'
import { checkNotes, formatNotesReport, type PartRole } from '../src/checks/index.ts'

const args = process.argv.slice(2)
const opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined }
const [fileArg, sec] = args.filter((a, i) => !a.startsWith('--') && !['--parts', '--chords', '--style'].includes(args[i - 1]))
const file = fileArg && fromCaller(fileArg)
if (!file || !sec) {
  console.error('usage: tsx scripts/notes-check.ts <piece.js> <seconds> [--parts role=label,...] [--chords "Am F C G"] [--style groove|ambient] [--md] [--json]')
  process.exit(2)
}
const overrides: Record<string, PartRole> = {}
for (const kv of (opt('--parts') ?? '').split(',').filter(Boolean)) {
  const [role, labels] = kv.split('=')
  for (const label of labels.split('+')) overrides[label] = role as PartRole
}
const r = checkNotes(file, readFileSync(file, 'utf8'), Number(sec), { overrides, chords: opt('--chords'), style: opt('--style') })
console.log(args.includes('--json') ? JSON.stringify(r, null, 1) : formatNotesReport(r, args.includes('--md')))
