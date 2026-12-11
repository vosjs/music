// The sound files a render plays: fetch them, or check an address that serves them.
//
//   tsx scripts/sounds.ts fetch <dir> | verify [--base <address>] [--only <prefix>] [--jobs 8]
//
// The command itself is src/cli/sounds.ts, which the installed `vos-music sounds` runs too.
import { sounds } from '../src/cli/sounds.ts'
import { runScript } from './run.ts'

await runScript(sounds, 'tsx scripts/sounds.ts')
