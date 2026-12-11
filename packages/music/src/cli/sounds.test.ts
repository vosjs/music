// `sounds fetch` and `sounds verify` against a stub host on this machine: a refusal is waited out, and what
// arrives afterwards is still held to its hash. (The fetch of real files is in test/sounds.render.test.ts,
// which has the sounds directory to serve them from.)
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { SOUNDS_VERSION, soundFile } from '../sounds/index.ts'
import { runSounds } from './sounds.ts'

const FILE = 'kit/perc.wav'
const at = { prog: 'vos-music sounds', cwd: process.cwd() }
const hooks = { sleep: async () => {}, random: () => 0 }

let server: Server, base: string, dir: string, asked: string[], refuse: number
let body: Buffer
let out: string[], err: string[]
beforeEach(async () => {
  asked = []; refuse = 0; out = []; err = []
  body = Buffer.alloc(soundFile(FILE)!.bytes) // the right length, the wrong bytes
  server = createServer((req, res) => {
    asked.push(req.url!)
    if (refuse-- > 0) { res.writeHead(429, { 'retry-after': '1' }); res.end(); return }
    res.writeHead(200); res.end(body)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  dir = mkdtempSync(join(tmpdir(), 'vos-music-sounds-test-'))
  vi.spyOn(console, 'log').mockImplementation((m) => { out.push(String(m)) })
  vi.spyOn(console, 'error').mockImplementation((m) => { err.push(String(m)) })
})
afterEach(async () => {
  vi.restoreAllMocks()
  await new Promise((r) => server.close(r))
  rmSync(dir, { recursive: true, force: true })
})

describe('sounds fetch, refused', () => {
  test('a file is asked for at its versioned address, again after a 429, and wrong bytes are not kept', async () => {
    refuse = 2
    const code = await runSounds(['fetch', dir, '--base', base, '--only', FILE, '--jobs', '1'], at, hooks)
    expect(asked).toEqual(Array(3).fill(`/sounds/${SOUNDS_VERSION}/${FILE}`))
    expect(code).toBe(1)
    expect(err.join('\n')).toContain(`${FILE}: the bytes served are not the file the list names`)
    expect(out.join('\n')).toContain('the host answered status 429; asking again in')
    expect(existsSync(join(dir, FILE))).toBe(false)
    expect(readdirSync(dir)).toEqual([])
  })

  test('a host that never lets up: the file is named with how often it was tried, and the run fails', async () => {
    refuse = Infinity
    const code = await runSounds(['fetch', dir, '--base', base, '--only', FILE], at, hooks)
    expect(asked).toHaveLength(6)
    expect(code).toBe(1)
    expect(err.join('\n')).toContain(`${FILE}: gave up after 6 tries: status 429`)
    expect(existsSync(join(dir, FILE))).toBe(false)
  })

  test('verify waits a refusal out the same way and keeps nothing', async () => {
    refuse = 1
    const code = await runSounds(['verify', '--base', base, '--only', FILE], at, hooks)
    expect(asked).toHaveLength(2)
    expect(code).toBe(1)
    expect(out.join('\n')).toContain('0 of 1 files match the list')
  })

  test('without a folder to fetch into, the usage and exit code 2', async () => {
    expect(await runSounds(['fetch'], at, hooks)).toBe(2)
    expect(err.join('\n')).toBe('usage: vos-music sounds fetch <dir> [--base <address>] [--only <prefix>] [--jobs 8]\n       vos-music sounds verify [--base <address>] [--only <prefix>] [--jobs 8]')
    expect(asked).toEqual([])
  })
})
