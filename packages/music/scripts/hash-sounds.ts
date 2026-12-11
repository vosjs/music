// Writes sounds/files.json: the SHA-256 and size of every sound file the manifests name, read from the
// sounds directory, and the version of the set (a hash over all of them).
//
//   tsx scripts/hash-sounds.ts [--sounds <dir>]
//
// Run it when a sound file is added or replaced. A file the manifests name that is not in the directory is
// an error: the list must describe the whole set.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defaultSoundsDir } from '../src/node/index.ts'
import { namedFiles } from '../src/sounds/files.ts'

const i = process.argv.indexOf('--sounds')
const dir = i >= 0 ? process.argv[i + 1] : defaultSoundsDir()
const names = namedFiles()
const missing = names.filter((f) => !existsSync(join(dir, f)))
if (missing.length) { console.error(`${missing.length} named files are not in ${dir}, for example ${missing.slice(0, 3).join(', ')}`); process.exit(1) }
const files: Record<string, [string, number]> = {}
const all = createHash('sha256')
let bytes = 0
for (const f of names) {
  const b = readFileSync(join(dir, f))
  const sha = createHash('sha256').update(b).digest('hex')
  files[f] = [sha, b.length]
  all.update(`${f}\0${sha}\n`)
  bytes += b.length
}
const version = all.digest('hex').slice(0, 12)
const out = join(import.meta.dirname, '..', 'sounds', 'files.json')
writeFileSync(out, `{\n"version": ${JSON.stringify(version)},\n"files": {\n${names.map((f) => `${JSON.stringify(f)}: ${JSON.stringify(files[f])}`).join(',\n')}\n}\n}\n`)
console.log(`${names.length} files, ${(bytes / 1e6).toFixed(0)} MB, version ${version} -> ${out}`)
