// The command line as a person meets it: the list of commands, a command's own help, the version, and a
// word it does not know.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import pkg from '../../package.json' with { type: 'json' }
import type { Stereo } from '../master/loudness.ts'
import { encodeWav24 } from '../master/wav.ts'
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
    expect(COMMANDS.map((c) => c.name)).toEqual(['render', 'check', 'levels', 'sounds', 'tempo', 'notes-check', 'arrangement-check', 'clarity-check', 'match'])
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
    expect(err).toEqual([
      'usage: vos-music render <piece.js> <seconds> <out.wav> [--set cc0|cc-by] [--sounds <dir>] [--pinned] [--stems groups|parts|orbits] [--jobs <n>] [--determinism]\n' +
      '       vos-music render <piece.js> <out.wav> --bars <a>..<b> [--times <n>] [the same flags]',
    ])
  })

  test('--jobs that is not a whole number of renders is a usage error, before anything is read', async () => {
    for (const n of ['0', '2.5', 'many']) expect(await main(['render', 'piece.js', '8', 'out.wav', '--stems', 'parts', '--jobs', n])).toBe(2)
  })

  test('a command that fails says why in one line and exits 1', async () => {
    expect(await main(['notes-check', 'no-such-piece.js', '8'], '/')).toBe(1)
    expect(err).toHaveLength(1)
    expect(err[0]).toMatch(/^vos-music notes-check: ENOENT/)
  })

  test('a path is read from the directory handed in', async () => {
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

describe('vos-music render --bars', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vos-music-bars-'))
  const piece = join(dir, 'piece.js')
  writeFileSync(piece, 'setcpm(120/4)\n$: s("sine").note("c3 e3 g3 c4")\n')
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  test.each([
    ['bars counted from 0', ['--bars', '0..3']],
    ['a range that runs backwards', ['--bars', '5..4']],
    ['a range that is not bars', ['--bars', '9-12']],
    ['--times under one', ['--bars', '1..4', '--times', '0']],
    ['--times that is not whole', ['--bars', '1..4', '--times', '1.5']],
  ])('%s is the usage on the error stream, and nothing is rendered', async (_, flags) => {
    expect(await main(['render', piece, join(dir, 'out.wav'), ...flags])).toBe(2)
    expect(err[0]).toContain('<piece.js> <out.wav> --bars <a>..<b> [--times <n>]')
    expect(existsSync(join(dir, 'out.wav'))).toBe(false)
  })

  test('--times without --bars is the usage', async () => {
    expect(await main(['render', piece, '8', join(dir, 'out.wav'), '--times', '2'])).toBe(2)
    expect(err[0]).toMatch(/^usage: vos-music render /)
  })

  test('bars past the seconds asked for are said, in seconds, and nothing is rendered', async () => {
    expect(await main(['render', piece, '10', join(dir, 'out.wav'), '--bars', '9..12'])).toBe(2)
    expect(err).toEqual(['bars 9..12 end at 24.00 s of the piece, past the 10 s asked for. Leave <seconds> out, or ask for bars inside it.'])
    expect(existsSync(join(dir, 'out.wav'))).toBe(false)
  })
})

describe('the commands under a host', () => {
  test('a host that names itself gets its own words in the list, in a command\'s usage and in what went wrong', async () => {
    expect(await main(['--help'], process.cwd(), 'vos music')).toBe(0)
    expect(out[0]).toContain('usage: vos music <command> [arguments]')
    expect(out[0]).toContain('`vos music sounds fetch <dir>`')
    expect(out[0]).not.toContain('vos-music')
    out.length = 0
    expect(await main(['tempo', '--help'], process.cwd(), 'vos music')).toBe(0)
    expect(out[0]).toContain('usage: vos music tempo <cue>')
    expect(await main(['nope'], process.cwd(), 'vos music')).toBe(2)
    expect(err[0]).toContain('vos music: no command "nope"')
  })
})

describe('vos-music tempo', () => {
  test('the tempos that put a cue on a bar line, as words and as data', async () => {
    expect(await main(['tempo', '31:payoff!,12.5:cut', '--bpm', '100-124'])).toBe(0)
    expect(out[0].split('\n')[0]).toMatch(/^123\.87 bpm \(setcpm\(123\.87 \/ 4\); a bar is 1\.938 s\), fit 0\.\d\d$/)
    expect(out[0]).toContain('payoff (main) at 31.00 s: a bar line, after a whole number of 8-bar blocks (the downbeat of bar 17, ')
    out.length = 0
    expect(await main(['tempo', '31:payoff!', '--bpm', '100-124', '--top', '2', '--json'])).toBe(0)
    const fits = JSON.parse(out[0])
    expect(fits).toHaveLength(2)
    expect(fits[0]).toMatchObject({ bpm: 123.87, cues: [{ name: 'payoff', main: true, on: 'seam8', bars: 16 }] })
  })

  test('what it cannot read is exit code 2 and the usage line', async () => {
    expect(await main(['tempo', '31'])).toBe(2)
    expect(await main(['tempo', 'soon', '--bpm', '100-124'])).toBe(2)
    expect(await main(['tempo', '31', '--bpm', '124-100'])).toBe(2)
    expect(err[0]).toContain('usage: vos-music tempo <cue>')
    expect(err.at(-1)).toContain('lowest, highest')
  })
})

describe('levels', () => {
  const tone = (seconds: number, at: (t: number) => number): Stereo => {
    const x = new Float32Array(Math.round(seconds * 8000))
    for (let i = 0; i < x.length; i++) x[i] = Math.sin((2 * Math.PI * 220 * i) / 8000) * at(i / 8000)
    return [x, x.slice()]
  }
  const withRender = async (run: (dir: string) => Promise<void>) => {
    const dir = mkdtempSync(join(tmpdir(), 'vos-music-levels-'))
    try {
      writeFileSync(join(dir, 'out.wav'), encodeWav24(tone(8, () => 0.5), 8000))
      mkdirSync(join(dir, 'out.wav.stems'))
      writeFileSync(join(dir, 'out.wav.stems', '02-swell.wav'), encodeWav24(tone(8, (t) => (t >= 2 && t < 4 ? (t - 2) / 4 : 0)), 8000))
      writeFileSync(join(dir, 'out.wav.stems', '01-drums.wav'), encodeWav24(tone(8, (t) => (t >= 4 ? 0.5 : 0)), 8000))
      writeFileSync(join(dir, 'out.wav.facts.json'), JSON.stringify({ bar: 2, firstBar: 1 }))
      await run(dir)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  test('a render on disk is read as the mix and its stems, with the bars of its facts', () => withRender(async (dir) => {
    expect(await main(['levels', 'out.wav', '--step', '0.5', '--marks', '4'], dir)).toBe(0)
    const rows = out[0].split('\n')
    expect(rows[0]).toBe('     bar 1   2   |3  4')
    expect(rows[1]).toMatch(/^     mix █{16}  peak -6\.0 dBFS, loudest at /)
    expect(rows[2]).toMatch(/^01-drums {9}█{8}  peak -6\.0 dBFS/)
    expect(rows[3]).toMatch(/^02-swell {5}▆▇██ {8}  peak -6\.0 dBFS, loudest at 3\.5 s$/)
    expect(rows.at(-1)).toContain('| marks 4 s')
  }))

  test('--no-stems is the mix alone, and --json the numbers', () => withRender(async (dir) => {
    expect(await main(['levels', 'out.wav', '--no-stems', '--from', '2', '--to', '4', '--step', '1', '--json'], dir)).toBe(0)
    const l = JSON.parse(out[0])
    expect(l.rows.map((r: { name: string }) => r.name)).toEqual(['mix'])
    expect(l).toMatchObject({ from: 2, to: 4, step: 1, bar: 2 })
    expect(l.rows[0].db).toEqual([-9, -9])
  }))

  test('what cannot be read exits 2 with a reason', () => withRender(async (dir) => {
    expect(await main(['levels', 'none.wav'], dir)).toBe(2)
    expect(err[0]).toMatch(/none\.wav: ENOENT/)
    expect(await main(['levels', 'out.wav', '--from', '20'], dir)).toBe(2)
    expect(err[1]).toBe('nothing to show between 20 and 8 s (the audio is 8.00 s long)')
    for (const bad of [['--step', '0'], ['--range', '-3'], ['--marks', '1,x'], ['extra.wav']]) expect(await main(['levels', 'out.wav', ...bad], dir), bad.join(' ')).toBe(2)
  }))
})
