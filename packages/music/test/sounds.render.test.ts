// `sounds fetch` end to end, with real files: a stub host on this machine serves the sounds directory and
// refuses every address the first time it is asked. The fetch waits each refusal out and ends with the same
// bytes, each held to its hash. Needs the sounds directory ($VOS_MUSIC_SOUNDS) and no browser.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { runSounds } from '../src/cli/sounds.ts'
import { namedFiles, SOUNDS_VERSION } from '../src/sounds/index.ts'

const sounds = process.env.VOS_MUSIC_SOUNDS
const PREFIX = `/sounds/${SOUNDS_VERSION}/`

describe.skipIf(!sounds)('sounds fetch from a host that refuses', () => {
  let server: Server, base: string, dir: string
  const seen = new Map<string, number>()
  beforeAll(async () => {
    server = createServer((req, res) => {
      const n = (seen.get(req.url!) ?? 0) + 1
      seen.set(req.url!, n)
      if (n === 1) { res.writeHead(429, { 'retry-after': '1' }); res.end(); return }
      if (!req.url!.startsWith(PREFIX)) { res.writeHead(404); res.end(); return }
      res.writeHead(200); res.end(readFileSync(join(sounds!, req.url!.slice(PREFIX.length))))
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    dir = mkdtempSync(join(tmpdir(), 'vos-music-fetch-test-'))
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterAll(async () => {
    vi.restoreAllMocks()
    await new Promise((r) => server.close(r))
    rmSync(dir, { recursive: true, force: true })
  })
  const at = { prog: 'vos-music sounds', cwd: process.cwd() }
  const hooks = { sleep: async () => {}, random: () => 0 }

  test('every file of a folder arrives after its refusal, byte for byte, and a second run downloads nothing', async () => {
    const paths = namedFiles().filter((p) => p.startsWith('kit/'))
    expect(paths.length).toBeGreaterThan(3)
    expect(await runSounds(['fetch', dir, '--base', base, '--only', 'kit/'], at, hooks)).toBe(0)
    for (const p of paths) {
      expect(seen.get(PREFIX + p)).toBe(2)
      expect(readFileSync(join(dir, p)).equals(readFileSync(join(sounds!, p)))).toBe(true)
    }
    const asked = [...seen.values()].reduce((a, b) => a + b, 0)
    expect(await runSounds(['fetch', dir, '--base', base, '--only', 'kit/'], at, hooks)).toBe(0)
    expect([...seen.values()].reduce((a, b) => a + b, 0)).toBe(asked)
  })

  test('verify passes on the same host, refused once per file, and keeps nothing', async () => {
    const paths = namedFiles().filter((p) => p.startsWith('kit-acoustic/'))
    expect(await runSounds(['verify', '--base', base, '--only', 'kit-acoustic/'], at, hooks)).toBe(0)
    for (const p of paths) expect(seen.get(PREFIX + p)).toBe(2)
    expect(existsSync(join(dir, 'kit-acoustic'))).toBe(false)
  })
})
