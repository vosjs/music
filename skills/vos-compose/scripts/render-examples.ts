// Renders every worked example of the skill for a few seconds on this engine and fails when one names a sound
// with no file, a file fails to load, the render is silent, or the licences heard are not the ones the index
// states. With --blocks it also renders every whole-piece `js` block of the skill's pages.
//
//   export VOS_MUSIC_SOUNDS=/path/to/sounds
//   pnpm --filter @vosjs/music exec tsx ../../skills/vos-compose/scripts/render-examples.ts [seconds] [--blocks] [--full]
//
// seconds: how long to render each example (default 12). --full renders each example at its whole length.
// It also checks the claim the skill makes about --set cc0: an example the index marks cc0 renders held to
// CC0, and one it marks cc-by is stopped there, with the sound named.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchBrowser, renderPiece, SoundSetError } from '../../../packages/music/src/node/index.ts'
import { evaluate } from '../../../packages/music/src/pattern/index.ts'

const here = dirname(fileURLToPath(import.meta.url))
const refs = join(here, '../references')
const args = process.argv.slice(2)
const full = args.includes('--full')
const withBlocks = args.includes('--blocks')
const seconds = Number(args.find((a) => /^\d+(\.\d+)?$/.test(a)) ?? 12)

type Example = { file: string; seconds: number; set: 'cc0' | 'cc-by'; credited?: string[] }
const index: Example[] = JSON.parse(readFileSync(join(refs, 'examples/index.json'), 'utf8')).examples

const browser = await launchBrowser({})
const problems: string[] = []
const row = (name: string, text: string) => console.log(`${name.padEnd(46)} ${text}`)

async function render(name: string, code: string, secs: number, packsDir: string) {
  const r = await renderPiece(code, { seconds: secs, browser, packsDir })
  const lic = r.provenance.licenses.join(' + ') || 'synth sources only'
  row(name, `${String(r.events.length).padStart(5)} events  ${r.master.lufsIn.toFixed(1).padStart(6)} LUFS in  ${r.truePeakIn.toFixed(1).padStart(6)} dBTP in  ${lic}`)
  if (r.missing.length) problems.push(`${name}: missing sounds ${r.missing.join(', ')}`)
  if (r.failedUrls.length) problems.push(`${name}: ${r.failedUrls.length} sound files failed to load`)
  if (!(r.master.lufsIn > -60)) problems.push(`${name}: silent (${r.master.lufsIn.toFixed(1)} LUFS before the master)`)
  return r
}

for (const ex of index) {
  const path = join(refs, 'examples', ex.file)
  const code = readFileSync(path, 'utf8')
  const secs = full ? ex.seconds : Math.min(seconds, ex.seconds)
  const r = await render(ex.file, code, secs, dirname(path))
  // the licences of the whole piece are read over its whole length by the fast test; here, what --set cc0 does
  // a credited sound may enter late in a piece, so the held render of a cc-by example runs its whole length
  const held = await renderPiece(code, { seconds: ex.set === 'cc-by' ? ex.seconds : secs, sounds: 'cc0', browser, packsDir: dirname(path) }).then(() => 'renders', (e) => {
    if (e instanceof SoundSetError) return `stops: ${e.message.split('\n')[0]}`
    throw e
  })
  const credited = r.provenance.licenses.some((l) => l !== 'CC0 1.0')
  if (ex.set === 'cc0' && (credited || held !== 'renders')) problems.push(`${ex.file}: the index says cc0, --set cc0 ${held}`)
  if (ex.set === 'cc-by' && held === 'renders') problems.push(`${ex.file}: the index says cc-by, and --set cc0 rendered it whole`)
  if (ex.set === 'cc-by') row('', `--set cc0 ${held}`)
}

if (withBlocks) {
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]))
  for (const file of walk(join(here, '..')).filter((f) => f.endsWith('.md'))) {
    const lines = readFileSync(file, 'utf8').split('\n')
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].trim() !== '```js') continue
      const start = i + 1
      const body: string[] = []
      for (i++; i < lines.length && !/^```\s*$/.test(lines[i]); i++) body.push(lines[i])
      const code = body.join('\n')
      if (!/^\s*\$:/m.test(code)) continue
      // a block may open with rests (a transition shown at its seam): render from 0 s to 8 s past its first event
      const first = evaluate(code).events(64)[0]?.t ?? 0
      await render(`${file.slice(join(here, '..').length + 1)}:${start}`, code, Math.ceil(first) + 8, dirname(file))
    }
  }
}

await browser.close()
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n` + problems.map((p) => '  ' + p).join('\n'))
  process.exit(1)
}
console.log('\nevery example rendered with no missing sound')
