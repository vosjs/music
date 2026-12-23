// A patch matched to a sound the engine made itself, so the answer is known. No sound file is played, so the
// match itself is run without the sounds directory.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { main } from '../src/cli/main.ts'
import { encodeWav24 } from '../src/master/index.ts'
import type { Stereo } from '../src/master/loudness.ts'
import { distance, fingerprint, matchSound, pieceOf, type Heard, type MatchNote } from '../src/match/index.ts'
import { closeBrowser, renderPiece, SOUNDS } from './helpers/render.ts'

const SR = 48000, SECONDS = 1.5
const PLUCK = '.s("sawtooth").ftype("ladder").lpf(700).lpenv(2.5).lpd(0.2).lpq(4).attack(0.002).decay(0.5).sustain(0.2).release(0.15).gain(0.4)'
const phrase = (m: number): MatchNote[] => [[0, 0.6, m, 1], [0.75, 0.3, m + 7, 1]]
const play = async (lanes: string[], notes: MatchNote[]): Promise<Stereo> => (await renderPiece(pieceOf(lanes, notes, SECONDS), { seconds: SECONDS })).audio

describe.skipIf(!SOUNDS)('a matched patch', () => {
  let heard: Heard, check: Heard, dir: string
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'match-test-'))
    heard = { audio: await play([PLUCK], phrase(45)), notes: phrase(45) }
    check = { audio: await play([PLUCK], phrase(52)), notes: phrase(52) }
  })
  afterAll(async () => { rmSync(dir, { recursive: true, force: true }); await closeBrowser() })

  test('is close on notes the search never heard, and the piece it is written as is what was measured', async () => {
    const m = await matchSound(heard, { kinds: ['synth'], effort: 'quick', check, browsers: 2 })
    expect(m.checked!.tone).toBeLessThan(5.5)
    expect(m.verdict).toBe('close')
    // the code, rendered as anyone would, stands at the recording's level and at the distance that was said
    const d = distance(fingerprint(heard.audio, SR), fingerprint(await play(m.lanes, heard.notes), SR))
    expect(Math.abs(d.gainDb)).toBeLessThan(0.7)
    expect(Math.abs(d.tone - m.fitted.tone)).toBeLessThan(1.5)
  })

  test('is the same patch for the same seed, however many browsers rendered it', async () => {
    const short: Heard = { audio: heard.audio.map((c) => c.slice(0, SR / 2)) as Stereo, notes: [heard.notes[0]] }
    const [a, b] = await Promise.all([1, 3].map((browsers) => matchSound(short, { kinds: ['wavetable'], effort: 'quick', browsers })))
    expect(a.lanes).toEqual(b.lanes)
    expect(a.fitted).toEqual(b.fitted)
  })

  test('the command writes the piece and the comparison, needs no sounds, and exits 1 for a sound no patch reaches', async () => {
    const say: string[] = [], log = vi.spyOn(console, 'log').mockImplementation((m) => { say.push(String(m)) }), err = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubEnv('VOS_MUSIC_SOUNDS', '')
    try {
      writeFileSync(join(dir, 'a.wav'), encodeWav24(heard.audio, SR))
      writeFileSync(join(dir, 'notes.json'), JSON.stringify(heard.notes))
      expect(await main(['match', 'a.wav', 'a.js', '--notes', 'notes.json', '--kind', 'synth', '--effort', 'quick', '--seconds', '1', '--compare', 'both.wav'], dir)).toBe(0)
      expect(readFileSync(join(dir, 'a.js'), 'utf8')).toMatch(/^\/\/ A synth patch matched to a\.wav: \d/)
      expect(readFileSync(join(dir, 'both.wav')).length).toBeGreaterThan(2.5 * SR * 6)
      expect(say.join('\n')).toContain('--check with the same sound on other notes')
      // clicks at random places: no note's sound
      const noise = [0, 1].map((c) => Float32Array.from({ length: SR / 2 }, (_, i) => ((i * 7919 + c * 31) % 4801 < 3 ? 0.8 : 0))) as Stereo
      writeFileSync(join(dir, 'b.wav'), encodeWav24(noise, SR))
      say.length = 0
      expect(await main(['match', 'b.wav', 'b.js', '--notes', 'c4', '--kind', 'fm', '--effort', 'quick', '--seconds', '0.5'], dir)).toBe(1)
      expect(say.join('\n')).toContain('not a match')
      writeFileSync(join(dir, 'c.wav'), 'not sound')
      expect(await main(['match', 'c.wav', 'c.js', '--notes', 'c4'], dir)).toBe(1)
      expect(err.mock.calls.flat().join('\n')).toContain('is not a sound file the browser can read')
    } finally { vi.unstubAllEnvs(); log.mockRestore(); err.mockRestore() }
  })
})
