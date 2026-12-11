// The notes of a piece, checked (src/checks/notes.ts), as a report.
//
//   tsx scripts/notes-check.ts <piece.js> <seconds> [--parts role=label,...] [--chords "Am F C G"] [--style groove|ambient] [--md] [--json]
//
// The command itself is src/cli/notes-check.ts, which the installed `vos-music notes-check` runs too.
import { notesCheck } from '../src/cli/notes-check.ts'
import { runScript } from './run.ts'

await runScript(notesCheck, 'tsx scripts/notes-check.ts')
