// The level of a render over time, as rows of text.
//
//   tsx scripts/levels.ts <out.wav> [--from <seconds>] [--to <seconds>] [--step <seconds>] [--range <dB>] [--marks <seconds>,...] [--no-stems] [--json]
//
// The command itself is src/cli/levels.ts, which the installed `vos-music levels` runs too.
import { levels } from '../src/cli/levels.ts'
import { runScript } from './run.ts'

await runScript(levels, 'tsx scripts/levels.ts')
