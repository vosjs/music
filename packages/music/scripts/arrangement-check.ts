// The arrangement of a piece (src/checks/arrangement*.ts), as a report.
//
//   tsx scripts/arrangement-check.ts <piece.js> <seconds> [--lanes lane=part+part,...] [--card card.json] [--exact-card] [--drop id4,...] [--md] [--json]
//
// The command itself is src/cli/arrangement-check.ts, which the installed `vos-music arrangement-check` runs too.
import { arrangementCheck } from '../src/cli/arrangement-check.ts'
import { runScript } from './run.ts'

await runScript(arrangementCheck, 'tsx scripts/arrangement-check.ts')
