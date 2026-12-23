// A recording of a sound -> the nearest patch (src/match).
//
//   tsx scripts/match.ts <recording> <out.js> --notes "<notes>" [flags]
//
// The command itself is src/cli/match.ts, which the installed `vos-music match` runs too.
import { match } from '../src/cli/match.ts'
import { runScript } from './run.ts'

await runScript(match, 'tsx scripts/match.ts')
