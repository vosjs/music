// The gate: everything that can be measured about a piece without ears, in one report.
//
//   tsx scripts/check.ts <piece.js> <seconds> [--card <slug>] [--all] [--genre <group>] [--noise-bed] [--set cc0|cc-by] [--no-render] [--drop id4,...] [--md] [--json]
//
// The command itself is src/cli/check.ts, which the installed `vos-music check` runs too.
import { check } from '../src/cli/check.ts'
import { runScript } from './run.ts'

await runScript(check, 'tsx scripts/check.ts')
