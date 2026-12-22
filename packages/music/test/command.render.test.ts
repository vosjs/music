// The render command, end to end: the files it leaves beside the audio.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { main } from '../src/cli/main.ts'

const sounds = process.env.VOS_MUSIC_SOUNDS

describe.skipIf(!sounds)('vos-music render', () => {
  test('writes the WAV, what made it and what the piece is', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vos-music-render-'))
    // a tempo fitted to a moment 15.5 s in: eight bars before it
    writeFileSync(join(dir, 'piece.js'), 'setcpm(123.87 / 4)\n$: s("bd*4").bank("RolandTR909")\n$: note("<c3 eb3>").s("piano").mask("<0!4 1!4>")\n')
    expect(await main(['render', 'piece.js', '16', 'out.wav', '--set', 'cc0'], dir)).toBe(0)
    expect(existsSync(join(dir, 'out.wav'))).toBe(true)
    const provenance = JSON.parse(readFileSync(join(dir, 'out.wav.provenance.json'), 'utf8'))
    expect(provenance.sounds.set).toBe('cc0')
    const facts = JSON.parse(readFileSync(join(dir, 'out.wav.facts.json'), 'utf8'))
    expect(facts).toMatchObject({ bpm: 123.87, beatsPerBar: 4, seconds: 16, firstBar: 1 })
    expect(facts.bar).toBeCloseTo(240 / 123.87, 4)
    // the piano plays bars 5 to 8: it comes in and goes out on bar lines, in seconds
    const line = (bars: number) => Math.round(bars * (240 / 123.87) * 1e5) / 1e5
    expect(facts.sections).toEqual([
      { bar: 1, at: 0, parts: 1, enters: 1, leaves: 0 },
      { bar: 5, at: line(4), parts: 2, enters: 1, leaves: 0 },
      { bar: 9, at: line(8), parts: 1, enters: 0, leaves: 1 },
    ])
    expect(facts.sections[2].at).toBeCloseTo(15.5, 2)
  }, 120_000)

  test('names what does nothing, exits 1, and writes the same audio', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vos-music-render-'))
    const said: string[] = []
    const log = vi.spyOn(console, 'log').mockImplementation((x) => void said.push(String(x)))
    const render = async (name: string, code: string) => {
      writeFileSync(join(dir, `${name}.js`), `setcpm(30)\n${code}\n`)
      return main(['render', `${name}.js`, '1', `${name}.wav`], dir)
    }
    const wav = (name: string) => readFileSync(join(dir, `${name}.wav`))
    try {
      const saw = `$: note('c2').s('sawtooth')\n`
      expect(await render('plain', `${saw}mix(1, { hpf: 72, hpslope: 24 })`)).toBe(0)
      expect(said.join('\n')).not.toContain('no effect')
      expect(await render('odd', `${saw}mix(1, { hpf: 72, hpslope: 48, drumbuss: 3 })`)).toBe(1)
      expect(said).toContain('settings with no effect: mix(1) hpslope 48 (a slope is 12 or 24, this plays as 24), mix(1) drumbuss')
      expect(wav('odd').equals(wav('plain'))).toBe(true)
      // one frame of a wavetable is that wave, standing still, and not the default one
      const wt = (frames: string) => `$: note('c3').s('wt')${frames}`
      expect(await render('one', wt('.wtframes([[1, 0.5]])'))).toBe(0)
      expect(await render('two', wt('.wtframes([[1, 0.5], [1, 0.5]])'))).toBe(0)
      expect(await render('none', wt(''))).toBe(0)
      expect(wav('one').equals(wav('two'))).toBe(true)
      expect(wav('one').equals(wav('none'))).toBe(false)
      // a pack's file is named as the pack names it
      mkdirSync(join(dir, 'pack'))
      writeFileSync(join(dir, 'pack/strudel.json'), '{ "kick": "my kick.aif" }')
      writeFileSync(join(dir, 'pack/my kick.aif'), 'FORM')
      expect(await render('aiff', `samples('./pack')\n$: note('c2').s('kick')`)).toBe(1)
      expect(said).toContain('sound files that did not load (silent): my kick.aif (a browser does not read AIFF: convert it to WAV or FLAC)')
    } finally {
      log.mockRestore()
    }
  }, 120_000)
})
