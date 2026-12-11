// 16-bit PCM WAV, stereo: what a stem is kept as. A stem is for listening to a part alone and for muting
// one; the finished mix is kept at 24 bits, and a stem at full depth is one `render --stems` away.
export function encodeWav16([l, r]: [Float32Array, Float32Array], sampleRate: number, gain = 1): Uint8Array {
  const n = l.length, bytes = n * 4
  const buf = new Uint8Array(44 + bytes)
  const view = new DataView(buf.buffer)
  const text = (s: string, at: number) => { for (let i = 0; i < s.length; i++) buf[at + i] = s.charCodeAt(i) }
  text('RIFF', 0); view.setUint32(4, 36 + bytes, true); text('WAVE', 8)
  text('fmt ', 12); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true)
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 4, true); view.setUint16(32, 4, true); view.setUint16(34, 16, true)
  text('data', 36); view.setUint32(40, bytes, true)
  const q = (x: number) => Math.max(-32768, Math.min(32767, Math.round(x * gain * 32767)))
  let o = 44
  for (let i = 0; i < n; i++) { view.setInt16(o, q(l[i]), true); view.setInt16(o + 2, q(r[i]), true); o += 4 }
  return buf
}
