// What a person hands a match: a recording in any format the browser reads, and the notes that are played in it.
import { readFileSync } from 'node:fs'
import type { Stereo } from '../master/loudness.ts'
import { launchBrowser } from '../node/launch.ts'
import type { Heard, MatchNote } from './match.ts'

const RATE = 48000
const STEPS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }

/** a note's name (c4 is 60) or its MIDI number; null when it is neither */
export function midiOf(word: string): number | null {
  const m = /^([a-g])(#|s|b|f)?(-?\d)$/i.exec(word)
  if (m) return STEPS[m[1].toLowerCase()] + (m[2] ? (/[#s]/i.test(m[2]) ? 1 : -1) : 0) + 12 * (Number(m[3]) + 1)
  const n = Number(word)
  return /^\d+(\.\d+)?$/.test(word) && n <= 127 ? n : null
}

/** Notes as they are typed: names held together ('c3 eb3 g3'), or a list of [start, length, note, velocity] in
 *  seconds where each note is a name, a number, or several names. `chord` is what is held when no times are said. */
export function parseNotes(said: string): { chord: number[] } | { notes: MatchNote[] } {
  const midi = (w: unknown) => {
    const n = typeof w === 'number' && w >= 0 && w <= 127 ? w : typeof w === 'string' ? midiOf(w) : null
    if (n === null) throw new Error(`"${String(w)}" is not a note: write a name with its octave (c4, f#3, bb2) or a MIDI number`)
    return n
  }
  if (!said.trim().startsWith('[')) {
    const chord = said.trim().split(/[\s,]+/).filter(Boolean).map(midi)
    if (!chord.length) throw new Error('no notes: say what is played, e.g. "c3 eb3 g3"')
    return { chord }
  }
  const rows: unknown = JSON.parse(said)
  if (!Array.isArray(rows)) throw new Error('the notes are not a list')
  const notes = rows.flatMap((r): MatchNote[] => {
    if (!Array.isArray(r) || !(r[0] >= 0) || !(r[1] > 0)) throw new Error(`${JSON.stringify(r)} is not a note: each is [start, length, note, velocity], in seconds`)
    const v = r[3] === undefined ? 1 : Number(r[3])
    if (!(v > 0 && v <= 1)) throw new Error(`${JSON.stringify(r)}: a velocity is over 0 and at most 1`)
    return (typeof r[2] === 'string' ? r[2].trim().split(/\s+/) : [r[2]]).map((n): MatchNote => [r[0], r[1], midi(n), v])
  })
  if (!notes.length) throw new Error('the list holds no notes')
  return { notes }
}

/** A recording as sound at 48 kHz: any file the browser decodes (WAV, AIFF is not one, FLAC, MP3, Ogg). */
export async function decodeRecording(path: string): Promise<Stereo> {
  const bytes = readFileSync(path).toString('base64')
  const browser = await launchBrowser()
  try {
    const page = await browser.newPage()
    const out = await page.evaluate(async ([b64, rate]) => {
      const raw = atob(b64 as string), buf = new Uint8Array(raw.length)
      for (let i = 0; i < raw.length; i++) buf[i] = raw.charCodeAt(i)
      const a = await new OfflineAudioContext(2, 1, rate as number).decodeAudioData(buf.buffer).catch(() => null)
      if (!a) return null
      return [0, Math.min(1, a.numberOfChannels - 1)].map((c) => {
        const x = new Uint8Array(a.getChannelData(c).buffer)
        let s = ''
        for (let i = 0; i < x.length; i += 32768) s += String.fromCharCode(...x.subarray(i, i + 32768))
        return btoa(s)
      })
    }, [bytes, RATE] as const)
    if (!out) throw new Error(`${path} is not a sound file the browser can read: hand in a WAV, FLAC, MP3 or Ogg file`)
    return out.map((b) => { const x = Buffer.from(b, 'base64'); return new Float32Array(x.buffer.slice(x.byteOffset, x.byteOffset + x.length)) }) as Stereo
  } finally {
    await browser.close()
  }
}

/** The stretch of a recording that is matched, `seconds` long at most. Notes with no times of their own start where
 *  the sound does and are held `held` seconds: until it has died away, where that is not said. */
export function stretchOf(audio: Stereo, said: ReturnType<typeof parseNotes>, seconds: number, held?: number): Heard {
  const cut = (from: number, n: number) => audio.map((ch) => { const x = new Float32Array(n); x.set(ch.subarray(from, from + n)); return x }) as Stereo
  const len = audio[0].length
  if ('notes' in said) {
    const n = Math.min(len, Math.round(seconds * RATE)), notes = said.notes.filter((x) => x[0] * RATE < n)
    if (!notes.length) throw new Error(`no note starts in the first ${seconds} s of the recording`)
    return { audio: cut(0, n), notes }
  }
  let top = 0
  for (const ch of audio) for (const x of ch) top = Math.max(top, Math.abs(x))
  if (top < 1e-4) throw new Error('the recording is silent')
  let on = 0
  while (on < len && Math.max(Math.abs(audio[0][on]), Math.abs(audio[1][on])) < top * 0.02) on++
  const from = Math.max(0, on - 48), n = Math.min(len - from, Math.round(seconds * RATE)), w = Math.round(RATE * 0.02)
  let last = n, peak = 0
  const level: number[] = []
  for (let i = 0; i + w <= n; i += w) { let s = 0; for (let k = 0; k < w; k++) s += audio[0][from + i + k] ** 2 + audio[1][from + i + k] ** 2; level.push(s); peak = Math.max(peak, s) }
  for (let i = level.length - 1; i >= 0; i--) if (level[i] > peak * 1e-4) { last = (i + 1) * w; break }
  const hold = held ?? last / RATE
  return { audio: cut(from, n), notes: said.chord.map((m): MatchNote => [0, Math.round(hold * 1000) / 1000, m, 1]) }
}

export async function readRecording(path: string, notes: string, opts: { seconds?: number; held?: number } = {}): Promise<Heard> {
  const said = parseNotes(notes)
  return stretchOf(await decodeRecording(path), said, opts.seconds ?? 3, opts.held)
}
