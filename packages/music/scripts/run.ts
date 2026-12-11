// How this repository's `pnpm --filter @vosjs/music <command>` scripts reach a command of the command line
// (src/cli): a path a person typed is read from where they typed it, and the command's exit code is the
// script's.
import type { Command } from '../src/cli/command.ts'
import { wantsHelp, helpOf } from '../src/cli/command.ts'
import { fromCaller } from './caller.ts'

export async function runScript(command: Command, prog: string): Promise<void> {
  const args = process.argv.slice(2)
  const at = { prog, cwd: fromCaller('.') }
  if (wantsHelp(args)) { console.log(helpOf(command, at)); return }
  process.exitCode = await command.run(args, at)
}
