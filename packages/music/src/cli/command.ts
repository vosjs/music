// One command of the command line: the same function runs behind the installed `vos-music <name>` and
// behind this repository's `pnpm --filter @vosjs/music <name>` script, which is a few lines around it.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** how a command was reached */
export interface Where {
  /** the words a person typed to reach it, as its usage line prints them: `vos-music render` */
  prog: string
  /** the directory a path on the command line is read from */
  cwd: string
}

export interface Command {
  name: string
  /** one line for the list of commands */
  summary: string
  /** the arguments, one line per form */
  usage: string[]
  /** what the flags mean, for --help */
  help: string
  /** runs the command and answers its exit code. It never ends the process itself. */
  run(args: string[], at: Where): Promise<number>
}

/** the usage lines of a command as a person reached it */
export const usage = (c: Command, at: Where) => c.usage.map((u, i) => `${i ? '      ' : 'usage:'} ${at.prog} ${u}`).join('\n')

/** --help for one command */
export const helpOf = (c: Command, at: Where) => `${usage(c, at)}\n\n${c.help}`

export const wantsHelp = (args: string[]) => args.includes('--help') || args.includes('-h')

/** the value after a flag, and the arguments that are neither a flag nor a flag's value */
export function read(args: string[], valued: string[]) {
  return {
    opt: (name: string): string | undefined => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined },
    has: (name: string) => args.includes(name),
    positional: args.filter((a, i) => !a.startsWith('--') && !valued.includes(args[i - 1]!)),
  }
}

/** a path a person typed, read from where they typed it */
export const typed = (at: Where, path: string) => resolve(at.cwd, path)

let root: string | undefined
/** A file that ships beside the code (reference/cards, sounds/LICENSES.md). This module is src/cli/ in the
 *  repository and a file of dist/ in a built package, so the package's own folder is found by walking up. */
export function packageFile(...parts: string[]): string {
  if (!root) {
    let dir = dirname(fileURLToPath(import.meta.url))
    for (;;) {
      const manifest = join(dir, 'package.json')
      if (existsSync(manifest) && JSON.parse(readFileSync(manifest, 'utf8')).name === '@vosjs/music') break
      const up = dirname(dir)
      if (up === dir) throw new Error(`the files of @vosjs/music are missing around ${fileURLToPath(import.meta.url)}`)
      dir = up
    }
    root = dir
  }
  return join(root, ...parts)
}
