// 24-bit PCM WAV, stereo: bytes out, no file access (the caller writes them).
import type { Stereo } from './loudness.ts'

export function encodeWav24([l, r]: Stereo, sr: number): Uint8Array {
  const n = l.length, bytes = n * 2 * 3
  const buf = new Uint8Array(44 + bytes)
  const view = new DataView(buf.buffer)
  const text = (s: string, at: number) => { for (let i = 0; i < s.length; i++) buf[at + i] = s.charCodeAt(i) }
  text('RIFF', 0); view.setUint32(4, 36 + bytes, true); text('WAVE', 8)
  text('fmt ', 12); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true)
  view.setUint32(24, sr, true); view.setUint32(28, sr * 6, true); view.setUint16(32, 6, true); view.setUint16(34, 24, true)
  text('data', 36); view.setUint32(40, bytes, true)
  let o = 44
  for (let i = 0; i < n; i++) {
    for (const x of [l[i], r[i]]) {
      const v = Math.max(-8388608, Math.min(8388607, Math.round(Math.max(-1, Math.min(1, x)) * 8388607)))
      buf[o] = v & 0xff; buf[o + 1] = (v >> 8) & 0xff; buf[o + 2] = (v >> 16) & 0xff
      o += 3
    }
  }
  return buf
}
