// Hosts the sound set on R2 and checks what the public address serves. See docs/hosting-sounds.md.
//
//   tsx scripts/host-sounds.ts upload --bucket <name> --sounds <dir> --wrangler-cwd <dir> --log <file> [--jobs 6] [--limit n]
//   tsx scripts/host-sounds.ts verify --base <https://host> --sounds <dir> --log <file> [--jobs 6]
//
// The set is sounds/files.json: every path in it is uploaded to sounds/<version>/<path>, with the records that
// travel with it (LICENSES.md and racks/CREDITS.md from the sounds directory, and the five manifests from this
// package's sounds/). Nothing outside that list is ever read for upload.
//
// upload: each local file is hashed and held to files.json before it is sent; a mismatch is refused and
// reported. A key is written once: the log (JSON lines, one per key that landed) is read first and a key in
// it is skipped, so a rerun resumes. When a put fails, the key is read back before a retry: if it holds the
// expected bytes it is logged as landed, if it is missing the put is retried, and if it holds anything else
// the run reports it and never writes over it. Uploads go through `wrangler r2 object put --remote`, run from
// --wrangler-cwd (a directory with wrangler installed and logged in), several at once.
//
// wrangler's OAuth login lasts about an hour and is refreshed by whichever wrangler runs after it expires.
// Several refreshing at once can race, so when the login is about to expire the run drains, waits for the
// expiry and lets ONE wrangler call refresh it before going on. It reads only the `expiration_time` line of
// wrangler's config to know when; it never reads a token. With CLOUDFLARE_API_TOKEN set there is no login
// to refresh and this is skipped.
//
// verify: GETs every key from --base (full GET, never HEAD), hashes the body and compares it with files.json
// (the records and manifests with the local files). The log holds one line per key checked.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const CACHE_CONTROL = 'public, max-age=31536000, immutable'
const TYPES: Record<string, string> = {
  wav: 'audio/wav',
  flac: 'audio/flac',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  json: 'application/json',
  md: 'text/markdown; charset=utf-8',
}
const RECORDS = ['LICENSES.md', 'racks/CREDITS.md']
const MANIFESTS = ['sounds.json', 'racks.json', 'instruments.json', 'drum-kits.json', 'files.json']

type Item = { path: string; key: string; local: string; sha256: string; size: number; listed: boolean }

const [cmd, ...args] = process.argv.slice(2)
const flag = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined }
const need = (k: string) => { const v = flag(k); if (!v) { console.error(`${cmd}: ${k} is required`); process.exit(2) } return v }
const jobs = Number(flag('--jobs') ?? 6)

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const typeOf = (p: string) => {
  const t = TYPES[p.slice(p.lastIndexOf('.') + 1).toLowerCase()]
  if (!t) throw new Error(`no content type for ${p}`)
  return t
}

// The set: what files.json lists, then the records and manifests (their hashes are the local files').
function items(soundsDir: string): { version: string; list: Item[] } {
  const manifestDir = join(import.meta.dirname, '..', 'sounds')
  const set = JSON.parse(readFileSync(join(manifestDir, 'files.json'), 'utf8')) as { version: string; files: Record<string, [string, number]> }
  if (!/^[0-9a-f]{12}$/.test(set.version)) throw new Error(`files.json version ${set.version} is not a set version`)
  const prefix = `sounds/${set.version}/`
  const safe = (p: string) => /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(p) && !p.split('/').includes('..')
  const list: Item[] = []
  for (const [path, [h, size]] of Object.entries(set.files)) {
    if (!safe(path)) throw new Error(`files.json names a path that is not a plain relative path: ${path}`)
    list.push({ path, key: prefix + path, local: join(soundsDir, path), sha256: h, size, listed: true })
  }
  const extra = (path: string, local: string) => {
    const b = readFileSync(local)
    list.push({ path, key: prefix + path, local, sha256: sha(b), size: b.length, listed: false })
  }
  for (const r of RECORDS) extra(r, join(soundsDir, r))
  for (const m of MANIFESTS) extra(m, join(manifestDir, m))
  const keys = new Set<string>()
  for (const it of list) { if (keys.has(it.key)) throw new Error(`two files would land at ${it.key}`); keys.add(it.key) }
  return { version: set.version, list }
}

function readLog(file: string): Map<string, Record<string, unknown>> {
  const done = new Map<string, Record<string, unknown>>()
  if (!existsSync(file)) return done
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue
    const r = JSON.parse(line) as Record<string, unknown>
    done.set(String(r.key), r)
  }
  return done
}

async function pool<T>(list: T[], n: number, work: (t: T) => Promise<void>, gate?: () => Promise<void>) {
  let next = 0
  const workers = Array.from({ length: n }, async () => {
    while (next < list.length) {
      if (gate) await gate()
      const t = list[next++]
      if (t === undefined) break
      await work(t)
    }
  })
  await Promise.all(workers)
}

function run(bin: string, argv: string[], cwd: string): Promise<{ code: number; out: Buffer; err: string }> {
  return new Promise((ok) => {
    const p = spawn(bin, argv, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    const out: Buffer[] = []
    let err = ''
    p.stdout.on('data', (b: Buffer) => out.push(b))
    p.stderr.on('data', (b: Buffer) => { err += b.toString() })
    p.on('close', (code) => ok({ code: code ?? 1, out: Buffer.concat(out), err }))
  })
}

// When wrangler's OAuth login expires (null when there is none to refresh).
function loginExpiry(): number | null {
  if (process.env.CLOUDFLARE_API_TOKEN) return null
  const home = homedir()
  const files = [
    join(home, 'Library/Preferences/.wrangler/config/default.toml'),
    join(process.env.XDG_CONFIG_HOME ?? join(home, '.config'), '.wrangler/config/default.toml'),
    join(home, '.wrangler/config/default.toml'),
  ]
  for (const f of files) {
    if (!existsSync(f)) continue
    const line = readFileSync(f, 'utf8').split('\n').find((l) => l.startsWith('expiration_time'))
    const m = line?.match(/"([^"]+)"/)
    if (m) return Date.parse(m[1]!)
  }
  return null
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function upload() {
  const bucket = need('--bucket')
  const soundsDir = resolve(need('--sounds'))
  const cwd = resolve(need('--wrangler-cwd'))
  const logFile = resolve(need('--log'))
  const local = join(cwd, 'node_modules/.bin/wrangler')
  const bin = existsSync(local) ? local : 'npx'
  const pre = existsSync(local) ? [] : ['wrangler']
  const wrangler = (argv: string[]) => run(bin, [...pre, ...argv], cwd)

  const { version, list } = items(soundsDir)
  const done = readLog(logFile)
  const limit = flag('--limit')
  const todo = list.filter((it) => !done.has(it.key)).slice(0, limit ? Number(limit) : undefined)
  console.log(`set ${version}: ${list.length} keys, ${done.size} already landed, ${todo.length} to upload to ${bucket}`)

  const refused: string[] = []
  const held: string[] = []
  const failed: string[] = []
  let landed = 0
  let inFlight = 0
  let refreshing: Promise<void> | null = null

  // Drain, wait for the login to expire, then refresh it with one call.
  const gate = async () => {
    while (refreshing) await refreshing
    const exp = loginExpiry()
    if (exp === null || Date.now() < exp - 90_000) return
    refreshing = (async () => {
      console.log('login expires soon: draining, then one call refreshes it')
      while (inFlight > 0) await sleep(250)
      while (Date.now() < exp + 5_000) await sleep(1_000)
      const r = await wrangler(['r2', 'bucket', 'info', bucket])
      const after = loginExpiry()
      if (r.code !== 0 || after === null || after <= exp) {
        console.error(`the login did not refresh (exit ${r.code}); run \`wrangler login\` and rerun to resume`)
        process.exit(1)
      }
      console.log(`login refreshed, now valid until ${new Date(after).toISOString()}`)
    })()
    await refreshing
    refreshing = null
  }

  const readBack = async (it: Item): Promise<'same' | 'missing' | 'other' | 'unknown'> => {
    const r = await wrangler(['r2', 'object', 'get', `${bucket}/${it.key}`, '--remote', '--pipe'])
    if (r.code === 0) return sha(r.out) === it.sha256 ? 'same' : 'other'
    return /does not exist/i.test(r.err) ? 'missing' : 'unknown'
  }

  await pool(todo, jobs, async (it) => {
    inFlight++
    try {
      if (!existsSync(it.local)) { refused.push(`${it.path}: no local file`); return }
      const b = readFileSync(it.local)
      if (sha(b) !== it.sha256 || b.length !== it.size) { refused.push(`${it.path}: local file does not match files.json`); return }
      const put = ['r2', 'object', 'put', `${bucket}/${it.key}`, '--remote', '--file', it.local, '--content-type', typeOf(it.path), '--cache-control', CACHE_CONTROL]
      let ok = false
      for (let attempt = 1; attempt <= 4 && !ok; attempt++) {
        if (attempt > 1) {
          // Never write over a key that may already hold something: read it back first.
          const state = await readBack(it)
          if (state === 'same') { ok = true; break }
          if (state === 'other') { held.push(`${it.key}: holds other bytes, left as it is`); return }
          if (state === 'unknown') { await sleep(2_000 * attempt); continue }
        }
        const r = await wrangler(put)
        if (r.code === 0) { ok = true; break }
        console.error(`put ${it.key} failed (attempt ${attempt}): ${r.err.split('\n').find((l) => /ERROR|error/.test(l))?.trim() ?? r.err.trim().slice(0, 200)}`)
        await sleep(1_000 * attempt)
      }
      if (!ok) {
        const state = await readBack(it)
        if (state === 'other') { held.push(`${it.key}: holds other bytes, left as it is`); return }
        if (state !== 'same') { failed.push(it.key); return }
      }
      appendFileSync(logFile, JSON.stringify({ key: it.key, sha256: it.sha256, size: it.size, at: new Date().toISOString() }) + '\n')
      landed++
      if (landed % 100 === 0) console.log(`${landed + done.size} / ${list.length}`)
    } finally {
      inFlight--
    }
  }, gate)

  console.log(`landed this run: ${landed}; total in log: ${readLog(logFile).size} of ${list.length}`)
  if (refused.length) console.log(`refused (${refused.length}):\n  ${refused.join('\n  ')}`)
  if (held.length) console.log(`left alone (${held.length}):\n  ${held.join('\n  ')}`)
  if (failed.length) console.log(`failed, rerun to resume (${failed.length}):\n  ${failed.join('\n  ')}`)
  if (refused.length || held.length || failed.length) process.exit(1)
}

async function verify() {
  const base = need('--base').replace(/\/$/, '')
  const soundsDir = resolve(need('--sounds'))
  const logFile = resolve(need('--log'))
  const { version, list } = items(soundsDir)
  const done = readLog(logFile)
  const todo = list.filter((it) => done.get(it.key)?.ok !== true)
  console.log(`set ${version}: checking ${todo.length} of ${list.length} keys at ${base} (${list.length - todo.length} already matched)`)
  const bad: string[] = []
  const statuses: Record<string, number> = {}
  let n = 0
  await pool(todo, jobs, async (it) => {
    let line: Record<string, unknown> = { key: it.key }
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetch(`${base}/${it.key}`, { headers: { 'user-agent': 'vos-music-sounds-verify' } })
        const body = Buffer.from(await res.arrayBuffer())
        const got = sha(body)
        const cache = res.headers.get('cf-cache-status') ?? 'none'
        line = { key: it.key, status: res.status, ok: res.status === 200 && got === it.sha256, sha256: got, size: body.length, type: res.headers.get('content-type'), cache, at: new Date().toISOString() }
        if (res.status < 500) break
      } catch (e) {
        line = { key: it.key, error: String(e) }
      }
      await sleep(1_000 * attempt)
    }
    appendFileSync(logFile, JSON.stringify(line) + '\n')
    const s = String(line.cache ?? 'error')
    statuses[s] = (statuses[s] ?? 0) + 1
    if (line.ok !== true) bad.push(`${it.key}: ${line.error ?? `status ${line.status}, sha ${line.sha256}`}`)
    if (++n % 200 === 0) console.log(`${n} / ${todo.length}`)
  })
  const all = readLog(logFile)
  const matched = list.filter((it) => all.get(it.key)?.ok === true).length
  console.log(`matched by hash: ${matched} of ${list.length}; cf-cache-status this run: ${JSON.stringify(statuses)}`)
  if (bad.length) { console.log(`did not match (${bad.length}):\n  ${bad.join('\n  ')}`); process.exit(1) }
}

if (cmd === 'upload') await upload()
else if (cmd === 'verify') await verify()
else { console.error('usage: host-sounds.ts upload|verify ... (see the header)'); process.exit(2) }
