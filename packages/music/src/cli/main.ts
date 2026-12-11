// The command line of the installed package: `vos-music <command> [arguments]`.
import pkg from '../../package.json' with { type: 'json' }
import { arrangementCheck } from './arrangement-check.ts'
import { cards } from './cards.ts'
import { check } from './check.ts'
import { clarityCheck } from './clarity-check.ts'
import { helpOf, wantsHelp, type Command } from './command.ts'
import { notesCheck } from './notes-check.ts'
import { reference } from './reference.ts'
import { render } from './render.ts'
import { sounds } from './sounds.ts'

export const NAME = 'vos-music'
export const COMMANDS: readonly Command[] = [render, check, cards, reference, sounds, notesCheck, arrangementCheck, clarityCheck]

export const overview = () => `${NAME} ${pkg.version}: music written as code, rendered to a mastered WAV

usage: ${NAME} <command> [arguments]

${COMMANDS.map((c) => `  ${c.name.padEnd(18)} ${c.summary}`).join('\n')}

  ${NAME} <command> --help   what a command takes
  ${NAME} --version          the version of the engine

A render needs two things beside this package. The sound files: \`${NAME} sounds fetch <dir>\` downloads them
once (about 1.1 GB), and VOS_MUSIC_SOUNDS names that folder. A browser, through the playwright package: the
installed Google Chrome, or with --pinned (or VOS_MUSIC_BROWSER=chromium) the Chromium that
\`playwright install chromium\` downloads.

A piece is JavaScript and a render runs it: render only code you would run yourself.`

/** what to do about an error a person can fix, when there is something to say */
function hint(e: Error): string | undefined {
  const m = e.message
  if (/Cannot find (package|module) 'playwright'/.test(m)) return 'A render runs in a browser through the playwright package, which is not installed here: npm i playwright'
  if (/Executable doesn't exist|distribution 'chrome' is not found|playwright install/i.test(m)) return 'No browser to render in. Install Google Chrome, or run `npx playwright install chromium` and render with --pinned or VOS_MUSIC_BROWSER=chromium.'
  return undefined
}

/** runs the command line and answers the exit code: 0, 1 when the command failed, 2 when it was not understood */
export async function main(argv: string[], cwd: string = process.cwd()): Promise<number> {
  const [name, ...rest] = argv
  if (name === '--version' || name === '-v' || name === '-V') { console.log(pkg.version); return 0 }
  if (name === undefined || name === '--help' || name === '-h' || name === 'help') {
    const asked = name === 'help' ? COMMANDS.find((c) => c.name === rest[0]) : undefined
    if (asked) { console.log(helpOf(asked, { prog: `${NAME} ${asked.name}`, cwd })); return 0 }
    if (name === undefined) { console.error(overview()); return 2 }
    console.log(overview())
    return 0
  }
  const command = COMMANDS.find((c) => c.name === name)
  if (!command) {
    console.error(`${NAME}: no command "${name}". The commands are ${COMMANDS.map((c) => c.name).join(', ')}. Try ${NAME} --help.`)
    return 2
  }
  const at = { prog: `${NAME} ${command.name}`, cwd }
  if (wantsHelp(rest)) { console.log(helpOf(command, at)); return 0 }
  try {
    return await command.run(rest, at)
  } catch (e) {
    const err = e instanceof Error ? e : new Error(String(e))
    console.error(`${NAME} ${command.name}: ${process.env.VOS_MUSIC_DEBUG ? err.stack : err.message}`)
    const say = hint(err)
    if (say) console.error(say)
    return 1
  }
}
