// What a render is held to: numbers measured from the audio, coarse enough to survive the noise between
// two runs of the same render (about 150 dB under the signal) and fine enough to catch a changed law.
import { integratedLufs, truePeakDb, type Stereo } from '../../src/master/index.ts'
import { BANDS, bandLevels, levelDb } from '../../src/node/measure.ts'

export interface Fingerprint {
  seconds: number
  sampleRate: number
  /** how many events the code produced */
  events: number
  /** the sound files played, sorted */
  played: string[]
  lufs: number
  truePeak: number
  /** level in dB of every 100 ms */
  level: number[]
  /** level in dB of every second, per band (BANDS: sub/bass, low-mid, mid, presence, air) */
  bands: number[][]
}

const r3 = (x: number) => Math.round(x * 1000) / 1000

export function fingerprint(audio: Stereo, sampleRate: number, events: number, played: string[]): Fingerprint {
  const n = audio[0].length
  const level: number[] = []
  const step = Math.round(sampleRate / 10)
  for (let a = 0; a + step <= n; a += step) level.push(r3(levelDb(audio, a, a + step)))
  const bands: number[][] = []
  for (let a = 0; a + sampleRate <= n; a += sampleRate) bands.push(bandLevels(audio, sampleRate, a, a + sampleRate, BANDS).map(r3))
  return { seconds: n / sampleRate, sampleRate, events, played, lufs: r3(integratedLufs(audio, sampleRate)), truePeak: r3(truePeakDb(audio)), level, bands }
}

/** dB under which a window is treated as silence (its own noise is then a large share of it) */
const FLOOR = -70
export const TOLERANCE = { lufs: 0.01, truePeak: 0.02, level: 0.02, bands: 0.05 }

/** every way `got` differs from `want`, in words; empty when the render is the same */
export function differences(got: Fingerprint, want: Fingerprint): string[] {
  const out: string[] = []
  const num = (name: string, a: number, b: number, tol: number) => { if (Math.abs(a - b) > tol) out.push(`${name}: ${a} (was ${b})`) }
  if (got.seconds !== want.seconds || got.sampleRate !== want.sampleRate) out.push(`length: ${got.seconds} s at ${got.sampleRate} (was ${want.seconds} s at ${want.sampleRate})`)
  if (got.events !== want.events) out.push(`events: ${got.events} (was ${want.events})`)
  const gone = want.played.filter((f) => !got.played.includes(f)), added = got.played.filter((f) => !want.played.includes(f))
  if (gone.length || added.length) out.push(`sound files: no longer played [${gone.join(', ')}], newly played [${added.join(', ')}]`)
  num('LUFS', got.lufs, want.lufs, TOLERANCE.lufs)
  num('true peak', got.truePeak, want.truePeak, TOLERANCE.truePeak)
  let worst = 0, at = -1, count = 0
  want.level.forEach((w, i) => { const g = got.level[i] ?? -Infinity; if (Math.max(w, g) > FLOOR && Math.abs(g - w) > TOLERANCE.level) { count++; if (Math.abs(g - w) > worst) { worst = Math.abs(g - w); at = i } } })
  if (count) out.push(`level: ${count} of ${want.level.length} windows differ, most at ${(at / 10).toFixed(1)} s by ${worst.toFixed(3)} dB`)
  worst = 0; at = -1; count = 0; let band = 0
  want.bands.forEach((row, i) => row.forEach((w, b) => { const g = got.bands[i]?.[b] ?? -Infinity; if (Math.max(w, g) > FLOOR && Math.abs(g - w) > TOLERANCE.bands) { count++; if (Math.abs(g - w) > worst) { worst = Math.abs(g - w); at = i; band = b } } }))
  if (count) out.push(`bands: ${count} cells differ, most at ${at} s in band ${band} by ${worst.toFixed(3)} dB`)
  return out
}
