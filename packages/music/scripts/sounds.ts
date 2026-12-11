// The sound files a render plays: fetch them, or check an address that serves them.
//
//   tsx scripts/sounds.ts fetch <dir> [--base <address>] [--only <prefix>] [--jobs 8]
//   tsx scripts/sounds.ts verify [--base <address>] [--only <prefix>] [--jobs 8]
//
// fetch downloads the set this version of the engine names (sounds/files.json) into <dir>, with the licence
// and credit lists that travel with it (LICENSES.md, CREDITS.md). Every file is held to its SHA-256 before it is kept: one that does
// not match is reported and not written. A file already there with the right bytes is left alone, so a
// stopped run resumes. Afterwards point VOS_MUSIC_SOUNDS at <dir>. The whole set is about 1.1 GB.
//
// verify downloads every file and compares it with the list, keeping nothing: a check that an address (the
// public one, or a mirror named with --base) serves exactly the sounds this engine was tested on.
//
// --only narrows either to the paths under a prefix (drums/, racks/piano.salamander/).
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { hostedSoundUrl, namedFiles, SOUND_RECORDS, SOUNDS_HOST, SOUNDS_VERSION, soundFile } from '../src/sounds/index.ts'
import { fromCaller } from './caller.ts'

const args = process.argv.slice(2)
const VALUED = ['--base', '--only', '--jobs']
const opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined }
const [cmd, dirArg] = args.filter((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]!))
if ((cmd !== 'fetch' && cmd !== 'verify') || (cmd === 'fetch' && !dirArg)) {
  console.error('usage: tsx scripts/sounds.ts fetch <dir> [--base <address>] [--only <prefix>] [--jobs 8]\n       tsx scripts/sounds.ts verify [--base <address>] [--only <prefix>] [--jobs 8]')
  process.exit(2)
}
const base = opt('--base') ?? SOUNDS_HOST
const only = opt('--only') ?? ''
const jobs = Math.max(1, Number(opt('--jobs') ?? 8))
const dir = dirArg ? fromCaller(dirArg) : undefined

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const mb = (n: number) => `${(n / 1e6).toFixed(0)} MB`

/** the body of an address, tried three times; a 4xx is an answer and is not retried */
async function get(url: string): Promise<{ status: number; body?: Buffer; error?: string }> {
  let last: { status: number; body?: Buffer; error?: string } = { status: 0 }
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'vos-music-sounds' } })
      last = { status: res.status, body: res.ok ? Buffer.from(await res.arrayBuffer()) : undefined }
      if (res.status < 500) return last
    } catch (e) {
      last = { status: 0, error: String((e as Error).cause ?? e) }
    }
    await sleep(1_000 * attempt)
  }
  return last
}

const paths = namedFiles().filter((p) => p.startsWith(only))
const total = paths.reduce((n, p) => n + soundFile(p)!.bytes, 0)
console.log(`sound set ${SOUNDS_VERSION}: ${paths.length} files, ${mb(total)}, from ${base}`)

const bad: string[] = []
let had = 0, got = 0, bytes = 0, next = 0, lastSaid = Date.now()
const keep = (path: string, body: Buffer) => {
  const out = join(dir!, path)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(`${out}.part`, body)
  renameSync(`${out}.part`, out)
}
await Promise.all(Array.from({ length: jobs }, async () => {
  while (next < paths.length) {
    const path = paths[next++]!
    const want = soundFile(path)!
    if (dir) {
      const out = join(dir, path)
      if (existsSync(out) && statSync(out).size === want.bytes && sha(readFileSync(out)) === want.sha256) { had++; continue }
    }
    const r = await get(hostedSoundUrl(path, base))
    if (!r.body) { bad.push(`${path}: ${r.error ?? `status ${r.status}`}`); continue }
    if (r.body.length !== want.bytes || sha(r.body) !== want.sha256) { bad.push(`${path}: the bytes served are not the file the list names`); continue }
    if (dir) keep(path, r.body)
    got++; bytes += r.body.length
    if (Date.now() - lastSaid > 5_000) { lastSaid = Date.now(); console.log(`  ${had + got} of ${paths.length} files, ${mb(bytes)} downloaded`) }
  }
}))

// the licence and credit lists: held to the copies in this repository (sounds/LICENSES.md, sounds/CREDITS.md)
if (!only) {
  for (const path of SOUND_RECORDS) {
    const r = await get(hostedSoundUrl(path, base))
    if (!r.body) { bad.push(`${path}: ${r.error ?? `status ${r.status}`}`); continue }
    if (sha(r.body) !== sha(readFileSync(join(import.meta.dirname, '..', 'sounds', path)))) { bad.push(`${path}: the list served is not the one in this repository`); continue }
    if (dir) keep(path, r.body)
  }
}

if (cmd === 'fetch') console.log(`${got} files downloaded (${mb(bytes)}), ${had} already there${bad.length ? '' : `. Now: export VOS_MUSIC_SOUNDS=${dir}`}`)
else console.log(`${got} of ${paths.length} files match the list`)
if (bad.length) {
  console.error(`${bad.length} file(s) failed:\n  ${bad.slice(0, 40).join('\n  ')}${bad.length > 40 ? `\n  and ${bad.length - 40} more` : ''}`)
  process.exit(1)
}
