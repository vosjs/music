// The tempos that put moments in seconds on bar lines.
//
//   tsx scripts/tempo.ts <cue>[,<cue>...] --bpm <lowest>-<highest> [--prefer <bpm>] [--beats <n>] [--json]
//
// The command itself is src/cli/tempo.ts, which the installed `vos-music tempo` runs too.
import { tempo } from '../src/cli/tempo.ts'
import { runScript } from './run.ts'

await runScript(tempo, 'tsx scripts/tempo.ts')
