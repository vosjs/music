// The reference cards (reference/cards/): list them, filter them, open one.
//
//   tsx scripts/cards.ts [--mood <word>] [--genre <word>] [--bpm <low>-<high>] [--test <id>] [--json] | <slug>
//
// The command itself is src/cli/cards.ts, which the installed `vos-music cards` runs too.
import { cards } from '../src/cli/cards.ts'
import { runScript } from './run.ts'

await runScript(cards, 'tsx scripts/cards.ts')
