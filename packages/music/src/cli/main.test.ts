// The command line as a person meets it: the list of commands, a command's own help, the version, and a
// word it does not know.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import pkg from '../../package.json' with { type: 'json' }
import { COMMANDS, main } from './main.ts'

let out: string[], err: string[]
beforeEach(() => {
  out = []; err = []
  vi.spyOn(console, 'log').mockImplementation((m) => { out.push(String(m)) })
  vi.spyOn(console, 'error').mockImplementation((m) => { err.push(String(m)) })
})
afterEach(() => { vi.restoreAllMocks() })

describe('vos-music', () => {
  test('the commands are the ones the repository scripts run', () => {
    const scripts = Object.keys(pkg.scripts)
    for (const c of COMMANDS) expect(scripts).toContain(c.name)
    expect(COMMANDS.map((c) => c.name)).toEqual(['render', 'check', 'cards', 'reference', 'sounds', 'notes-check', 'arrangement-check', 'clarity-check'])
  })

  test('--help lists every command and exits 0', async () => {
    expect(await main(['--help'])).toBe(0)
    for (const c of COMMANDS) expect(out[0]).toContain(`  ${c.name.padEnd(18)} ${c.summary}`)
    expect(out[0]).toContain('usage: vos-music <command> [arguments]')
    expect(err).toEqual([])
  })

  test('with nothing typed, the same list on the error stream and exit code 2', async () => {
    expect(await main([])).toBe(2)
    expect(err[0]).toContain('usage: vos-music <command> [arguments]')
    expect(out).toEqual([])
  })

  test('--version prints the version of the package', async () => {
    expect(await main(['--version'])).toBe(0)
    expect(out).toEqual([pkg.version])
  })

  test.each(COMMANDS.map((c) => c.name))('%s --help says what it takes and runs nothing', async (name) => {
    expect(await main([name, '--help'])).toBe(0)
    expect(out).toHaveLength(1)
    expect(out[0]).toMatch(new RegExp(`^usage: vos-music ${name} `))
    expect(out[0]!.split('\n').length).toBeGreaterThan(3)
    expect(err).toEqual([])
    out = []
    expect(await main(['help', name])).toBe(0)
    expect(out[0]).toMatch(new RegExp(`^usage: vos-music ${name} `))
  })

  test('a command it does not know: one line and exit code 2', async () => {
    expect(await main(['play', 'piece.js'])).toBe(2)
    expect(err).toHaveLength(1)
    expect(err[0]).toContain('no command "play"')
    expect(out).toEqual([])
  })

  test('a command without its arguments prints its usage as vos-music and exits 2', async () => {
    expect(await main(['render', 'piece.js'])).toBe(2)
    expect(err).toEqual(['usage: vos-music render <piece.js> <seconds> <out.wav> [--set cc0|cc-by] [--sounds <dir>] [--pinned] [--stems groups|parts|orbits]'])
  })

  test('a command that fails says why in one line and exits 1', async () => {
    expect(await main(['notes-check', 'no-such-piece.js', '8'], '/')).toBe(1)
    expect(err).toHaveLength(1)
    expect(err[0]).toMatch(/^vos-music notes-check: ENOENT/)
  })

  test('cards lists the cards that ship with the package, and a path is read from the directory handed in', async () => {
    expect(await main(['cards', '--mood', 'chill'])).toBe(0)
    expect(out[0]).toMatch(/^\d+ of \d+ cards\./)
    out = []
    const dir = mkdtempSync(join(tmpdir(), 'vos-music-cli-test-'))
    try {
      writeFileSync(join(dir, 'piece.js'), 'setcpm(120 / 4)\n$: note("c3 e3 g3 e3").s("triangle")\n')
      expect(await main(['notes-check', 'piece.js', '8', '--json'], dir)).toBe(0)
      expect(JSON.parse(out[0]!)).toMatchObject({ file: join(dir, 'piece.js'), seconds: 8 })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
