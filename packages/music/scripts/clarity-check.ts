// The clarity of a piece, checked (src/checks/clarity.ts), as a report.
//
//   tsx scripts/clarity-check.ts <piece.js> <seconds> [--genre upbeat|chill|groove|cinematic|minimal] [--noise-bed] [--parts role=label,...] [--sounds <dir>] [--md] [--json]
//
// The command itself is src/cli/clarity-check.ts, which the installed `vos-music clarity-check` runs too.
import { clarityCheck } from '../src/cli/clarity-check.ts'
import { runScript } from './run.ts'

await runScript(clarityCheck, 'tsx scripts/clarity-check.ts')
