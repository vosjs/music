// vos-music-studio <folder> [--port <n>] [--seconds <n>] [--set cc0|cc-by] [--sounds <dir>]
//
// Opens a folder of pieces as a project and serves the studio for it on this machine. Every `*.js` file at
// the top of the folder is a piece; each save of one is rendered and kept as a take in `<folder>/.vos-music/`.
//
// The length of a render is --seconds when it is given; else the piece's own form, the bars after which it
// comes round, read from its events; else 60 seconds cut to whole bars.
// --set holds every render to a sound set: cc0 (takes that can be released as CC0) or cc-by.
// The sound files are read from --sounds, else from $VOS_MUSIC_SOUNDS.
//
// The studio RUNS each piece's code on this machine, as the engine's own commands do: a piece is JavaScript.
// Open only a folder whose pieces you would run yourself.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DEFAULT_SECONDS, Room } from './project.ts'
import { serve } from './server.ts'

const ROOT = resolve(import.meta.dirname, '..', '..')
const USAGE = 'usage: vos-music-studio <folder> [--port <n>] [--seconds <n>] [--set cc0|cc-by] [--sounds <dir>]'

const args = process.argv.slice(2)
const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : undefined }
const stop = (words: string): never => { console.error(words); process.exit(2) }

const portArg = flag('--port'), secondsArg = flag('--seconds'), setArg = flag('--set'), soundsArg = flag('--sounds')
if (args.length !== 1 || args[0].startsWith('--')) stop(USAGE)
// a path a person typed is read from where they typed it (pnpm runs a script inside its package)
const from = process.env.INIT_CWD ?? process.cwd()
const folder = resolve(from, args[0])
if (!existsSync(folder) || !statSync(folder).isDirectory()) stop(`not a folder: ${folder}`)
const seconds = secondsArg === undefined ? null : Number(secondsArg)
if (seconds !== null && !(seconds > 0 && seconds <= 1800)) stop('--seconds is a length in seconds, up to 1800')
if (setArg !== undefined && setArg !== 'cc0' && setArg !== 'cc-by') stop('--set is cc0 or cc-by')
const port = portArg === undefined ? 4750 : Number(portArg)
if (!Number.isInteger(port) || port < 1 || port > 65535) stop('--port is a port number')
const soundsDir = soundsArg ? resolve(from, soundsArg) : null
if (soundsDir && !existsSync(soundsDir)) stop(`not a folder: ${soundsDir}`)

/** the built page, built now when it is missing or older than its sources */
async function page(): Promise<string> {
  const out = join(ROOT, 'dist', 'page')
  const newest = (dir: string): number => readdirSync(dir, { withFileTypes: true }).reduce((t, d) => Math.max(t, d.isDirectory() ? newest(join(dir, d.name)) : statSync(join(dir, d.name)).mtimeMs), 0)
  const built = existsSync(join(out, 'index.html')) ? statSync(join(out, 'index.html')).mtimeMs : 0
  const sources = Math.max(newest(join(ROOT, 'src', 'page')), newest(join(ROOT, 'src', 'shared')), statSync(join(ROOT, 'index.html')).mtimeMs)
  if (built < sources) {
    console.log('Building the page.')
    const { build } = await import('vite')
    await build({ root: ROOT, logLevel: 'warn' })
  }
  return out
}

const engine = JSON.parse(readFileSync(join(ROOT, 'node_modules', '@vosjs', 'music', 'package.json'), 'utf8')) as { name: string; version: string }
const room = new Room(folder, args[0], { seconds, defaultSeconds: DEFAULT_SECONDS, set: (setArg as 'cc0' | 'cc-by' | undefined) ?? null, soundsDir, engine: `${engine.name} ${engine.version}` })
const studio = await serve(room, await page(), port)
room.start()
console.log(`The studio is open at ${studio.url}`)
console.log(`Project: ${folder}`)
if (!soundsDir && !process.env.VOS_MUSIC_SOUNDS) console.log('No sound files: set VOS_MUSIC_SOUNDS, or pass --sounds <dir>. A render that plays a sampled sound will say so.')

let closing = false
const close = () => {
  if (closing) return
  closing = true
  room.close()
  void studio.close().then(() => process.exit(0))
  setTimeout(() => process.exit(0), 1500).unref()
}
process.on('SIGINT', close)
process.on('SIGTERM', close)
