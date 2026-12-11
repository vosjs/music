// The sound files a render plays: fetch them, or check an address that serves them.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { hostedSoundUrl, namedFiles, SOUND_RECORDS, SOUNDS_HOST, SOUNDS_VERSION, soundFile } from '../sounds/index.ts'
import { packageFile, read, typed, usage, type Command, type Where } from './command.ts'

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const mb = (n: number) => `${(n / 1e6).toFixed(0)} MB`

export const sounds: Command = {
  name: 'sounds',
  summary: 'download the sound files a render plays (fetch), or check an address that serves them (verify)',
  usage: ['fetch <dir> [--base <address>] [--only <prefix>] [--jobs 8]', 'verify [--base <address>] [--only <prefix>] [--jobs 8]'],
  help: `fetch downloads the set this version of the engine names into <dir>, with the licence and credit lists
that travel with it (LICENSES.md, CREDITS.md). Every file is held to its SHA-256 before it is kept: one
that does not match is reported and not written. A file already there with the right bytes is left alone,
so a stopped run resumes. Afterwards point VOS_MUSIC_SOUNDS at <dir>. The whole set is about 1.1 GB.

verify downloads every file and compares it with the list, keeping nothing: a check that an address (the
public one, or a mirror named with --base) serves exactly the sounds this engine was tested on.

--base  the address to download from. Default: ${SOUNDS_HOST}.
--only  narrows either to the paths under a prefix (drums/, racks/piano.salamander/).
--jobs  how many files are downloaded at once (default 8).

Exits 1 when any file failed.`,
  run: runSounds,
}

async function runSounds(args: string[], at: Where): Promise<number> {
  const { opt, positional: [cmd, dirArg] } = read(args, ['--base', '--only', '--jobs'])
  if ((cmd !== 'fetch' && cmd !== 'verify') || (cmd === 'fetch' && !dirArg)) { console.error(usage(sounds, at)); return 2 }
  const base = opt('--base') ?? SOUNDS_HOST
  const only = opt('--only') ?? ''
  const jobs = Math.max(1, Number(opt('--jobs') ?? 8))
  const dir = dirArg ? typed(at, dirArg) : undefined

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

  // the licence and credit lists: held to the copies that ship with this package (sounds/LICENSES.md, sounds/CREDITS.md)
  if (!only) {
    for (const path of SOUND_RECORDS) {
      const r = await get(hostedSoundUrl(path, base))
      if (!r.body) { bad.push(`${path}: ${r.error ?? `status ${r.status}`}`); continue }
      if (sha(r.body) !== sha(readFileSync(packageFile('sounds', path)))) { bad.push(`${path}: the list served is not the one this version of the engine holds`); continue }
      if (dir) keep(path, r.body)
    }
  }

  if (cmd === 'fetch') console.log(`${got} files downloaded (${mb(bytes)}), ${had} already there${bad.length ? '' : `. Now: export VOS_MUSIC_SOUNDS=${dir}`}`)
  else console.log(`${got} of ${paths.length} files match the list`)
  if (bad.length) {
    console.error(`${bad.length} file(s) failed:\n  ${bad.slice(0, 40).join('\n  ')}${bad.length > 40 ? `\n  and ${bad.length - 40} more` : ''}`)
    return 1
  }
  return 0
}
