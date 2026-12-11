// The render command, end to end: the files it leaves beside the audio.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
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
})
