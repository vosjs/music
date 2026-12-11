// A piece's code -> a 24-bit WAV.
//
//   tsx scripts/render.ts <piece.js> <seconds> <out.wav> [--set cc0|cc-by] [--sounds <dir>] [--pinned] [--stems groups|parts|orbits]
//
// The command itself is src/cli/render.ts, which the installed `vos-music render` runs too.
import { render } from '../src/cli/render.ts'
import { runScript } from './run.ts'

await runScript(render, 'render.ts')
