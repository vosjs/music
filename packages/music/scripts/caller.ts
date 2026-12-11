// A path a person typed, read from where they typed it: `pnpm --filter` runs a script inside the package,
// and pnpm keeps the directory the command was given in as INIT_CWD.
import { resolve } from 'node:path'

export const fromCaller = (path: string) => resolve(process.env.INIT_CWD ?? process.cwd(), path)
