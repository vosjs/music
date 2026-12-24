// The command line of the installed package: `vos-music <command> [arguments]`.
import pkg from '../../package.json' with { type: 'json' }
import { arrangementCheck } from './arrangement-check.ts'
import { check } from './check.ts'
import { clarityCheck } from './clarity-check.ts'
import { helpOf, wantsHelp, type Command } from './command.ts'
import { levels } from './levels.ts'
import { match } from './match.ts'
import { notesCheck } from './notes-check.ts'
import { render } from './render.ts'
import { sounds } from './sounds.ts'
import { tempo } from './tempo.ts'

export const NAME = 'vos-music'
export const COMMANDS: readonly Command[] = [render, check, levels, sounds, tempo, notesCheck, arrangementCheck, clarityCheck, match]

/** the list of commands, as the program `name` (another command line that hosts these says its own) */
export const overview = (name: string = NAME) => `${name} ${pkg.version}: music written as code, rendered to a mastered WAV

usage: ${name} <command> [arguments]

${COMMANDS.map((c) => `  ${c.name.padEnd(18)} ${c.summary}`).join('\n')}

  ${name} <command> --help   what a command takes
  ${name} --version          the version of the engine

A render needs two things beside this package. The sound files: \`${name} sounds fetch <dir>\` downloads them
once (about 1.1 GB), and VOS_MUSIC_SOUNDS names that folder. A browser, through the playwright package: the
Chromium that \`playwright install chromium\` downloads, or the installed Google Chrome where that is missing
(VOS_MUSIC_BROWSER=chrome asks for it).

A piece is JavaScript and a render runs it: render only code you would run yourself.`

/** what to do about an error a person can fix, when there is something to say */
function hint(e: Error): string | undefined {
  const m = e.message
  if (/Cannot find (package|module) 'playwright'/.test(m)) return 'A render runs in a browser through the playwright package, which is not installed here: npm i playwright'
  if (/Executable doesn't exist|distribution 'chrome' is not found|playwright install/i.test(m)) return 'The browser to render in is not installed here. Run `npx playwright install chromium`, or install Google Chrome and render with VOS_MUSIC_BROWSER=chrome.'
  return undefined
}

/** Runs the command line and answers the exit code: 0, 1 when the command failed, 2 when it was not understood.
 *  `name` is what the person typed to get here: `vos-music`, or the words of a command line that hosts these
 *  commands as its own. */
export async function main(argv: string[], cwd: string = process.cwd(), name: string = NAME): Promise<number> {
  const [first, ...rest] = argv
  if (first === '--version' || first === '-v' || first === '-V') { console.log(pkg.version); return 0 }
  if (first === undefined || first === '--help' || first === '-h' || first === 'help') {
    const asked = first === 'help' ? COMMANDS.find((c) => c.name === rest[0]) : undefined
    if (asked) { console.log(helpOf(asked, { prog: `${name} ${asked.name}`, cwd })); return 0 }
    if (first === undefined) { console.error(overview(name)); return 2 }
    console.log(overview(name))
    return 0
  }
  const command = COMMANDS.find((c) => c.name === first)
  if (!command) {
    console.error(`${name}: no command "${first}". The commands are ${COMMANDS.map((c) => c.name).join(', ')}. Try ${name} --help.`)
    return 2
  }
  const at = { prog: `${name} ${command.name}`, cwd }
  if (wantsHelp(rest)) { console.log(helpOf(command, at)); return 0 }
  try {
    return await command.run(rest, at)
  } catch (e) {
    const err = e instanceof Error ? e : new Error(String(e))
    console.error(`${name} ${command.name}: ${process.env.VOS_MUSIC_DEBUG ? err.stack : err.message}`)
    const say = hint(err)
    if (say) console.error(say)
    return 1
  }
}
