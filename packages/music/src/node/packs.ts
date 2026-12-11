// Loads the sound packs a piece names with samples(): the pack's map, then the files a render plays, from
// an address or from a directory. Nothing is kept on disk.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { githubBases, isRemote, readPackMap, type Pack, type PackRequest } from '../sounds/packs.ts'

const MAP_FILE = 'strudel.json'
const dirBase = (address: string) => (isRemote(address) ? (address.endsWith('/') ? address : address + '/') : address)

async function fetchOk(url: string): Promise<Response | null> {
  const r = await fetch(url).catch((e) => { throw new Error(`could not reach ${url}: ${e.message}`) })
  return r.ok ? r : null
}

/** where a base written in a piece or a map points: an address, a repository, or a directory under `cwd` */
async function baseOf(base: string, cwd: string): Promise<string> {
  if (base.startsWith('github:')) return githubBases(base)[0]
  if (isRemote(base)) return dirBase(base)
  return isAbsolute(base) ? base : resolve(cwd, base)
}

/** the packs a piece asked for. `cwd`: the directory a relative path is read from. */
export async function loadPacks(requests: PackRequest[], cwd = process.cwd()): Promise<Pack[]> {
  const packs: Pack[] = []
  for (const req of requests) {
    if ('map' in req) {
      const { base, banks } = readPackMap(req.map)
      const at = req.base ?? base
      if (!at) throw new Error('a map of sounds written in the piece needs a base: samples({ ... }, "https://..." or a directory)')
      packs.push({ from: at, base: await baseOf(at, cwd), banks })
      continue
    }
    const { from } = req
    if (from.startsWith('github:') || isRemote(from)) {
      // a repository publishes its map at its root; an address is the map itself, or the folder holding it
      const tries = from.startsWith('github:') ? githubBases(from).map((b) => b + MAP_FILE) : [from.endsWith('.json') ? from : dirBase(from) + MAP_FILE]
      let found: { url: string; json: unknown } | undefined
      for (const url of tries) {
        const r = await fetchOk(url)
        if (r) { found = { url, json: await r.json() }; break }
      }
      if (!found) throw new Error(`the sound pack ${from} has no sound map (looked for ${tries.join(' and ')})`)
      const { base, banks } = readPackMap(found.json)
      packs.push({ from, base: base ? await baseOf(base, cwd) : found.url.slice(0, found.url.lastIndexOf('/') + 1), banks })
      continue
    }
    const path = isAbsolute(from) ? from : resolve(cwd, from)
    const file = existsSync(path) && statSync(path).isDirectory() ? join(path, MAP_FILE) : path
    if (!existsSync(file)) throw new Error(`the sound pack ${from} has no sound map (looked for ${file})`)
    const { base, banks } = readPackMap(JSON.parse(readFileSync(file, 'utf8')))
    packs.push({ from, base: base ? await baseOf(base, dirname(file)) : dirname(file), banks })
  }
  return packs
}

/** one file of a pack: its bytes and the address they came from */
export async function readPackFile(pack: Pack, file: string): Promise<{ address: string; bytes: Buffer }> {
  if (isRemote(pack.base) || isRemote(file)) {
    const address = isRemote(file) ? file : pack.base + file.split('/').map(encodeURIComponent).join('/')
    const r = await fetchOk(address)
    if (!r) throw new Error(`the sound pack ${pack.from} names a file that is not there: ${address}`)
    return { address, bytes: Buffer.from(await r.arrayBuffer()) }
  }
  const address = join(pack.base, file)
  if (!existsSync(address)) throw new Error(`the sound pack ${pack.from} names a file that is not there: ${address}`)
  return { address, bytes: readFileSync(address) }
}
