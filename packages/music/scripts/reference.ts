// The reference track itself: download the audio a card was measured from, so it can be read bar by bar.
//
//   tsx scripts/reference.ts fetch <slug> [<slug> ...] [--dir <folder>]
//   tsx scripts/reference.ts where [--dir <folder>]
//
// The command itself is src/cli/reference.ts, which the installed `vos-music reference` runs too. What reads
// a fetched track (stems in, a bar map out) is the producer skill's: skills/vos-compose/tools.
import { reference } from '../src/cli/reference.ts'
import { runScript } from './run.ts'

await runScript(reference, 'tsx scripts/reference.ts')
