import type { Stereo } from '../master/index.ts'

// True peaks can lie between samples. Only count frames the integer WAV writer actually clamps.
export function pcmWarning([left, right]: Stereo, sampleRate: number): string | undefined {
  let count = 0, first = -1
  for (let i = 0; i < left.length; i++) {
    if (Math.abs(left[i]) > 1 || Math.abs(right[i]) > 1) {
      if (first < 0) first = i
      count++
    }
  }
  if (!count) return
  return `24-bit WAV clipped ${count} stereo frame${count === 1 ? '' : 's'} (first at ${(first / sampleRate).toFixed(3)} s). The reported master levels are before PCM encoding. Try master({ ceiling: -1 }) and check the encoded file.`
}
