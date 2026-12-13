// The render page's script: the voice engine with its worklets, bundled for a headless browser
// (src/node/bundle.ts). It decodes the sound files it is handed, renders, and gives the audio back in chunks.
import { type EngineInput, renderEngine } from './engine.ts'
import { installDeterministicSumming } from './junction.ts'
import './worklets/vcf.ts'
import './worklets/vco.ts'
import './worklets/modal-synth.ts'
import './worklets/pluck-synth.ts'
import './worklets/fm.ts'
import './worklets/voice.ts'
import './worklets/wavetable.ts'

// renders bit-identical run to run: exact sums and no Chrome-side disabling mid-render (src/voice/junction.ts)
// (VOICE_FLAT_SUM=1 in the environment turns it off, to reproduce the old run-to-run differences)
if (!(globalThis as any).__voiceFlatSum) installDeterministicSumming()

async function render(input: EngineInput & { urls: string[] }) {
  const started = performance.now()
  const dec = new OfflineAudioContext(2, 1, input.sampleRate)
  const buffers = await Promise.all(input.urls.map(async (u) => {
    try {
      const r = await fetch(u)
      if (!r.ok) return null
      return await dec.decodeAudioData(await r.arrayBuffer())
    } catch { return null }
  }))
  const failed = input.urls.filter((_, i) => !buffers[i])
  const out = await renderEngine(input, buffers)
  ;(window as any).__voiceOut = [out.getChannelData(0), out.getChannelData(1)]
  return { frames: out.length, sampleRate: out.sampleRate, renderMs: Math.round(performance.now() - started), failed }
}

function readChunk(ch: number, start: number, len: number): string {
  const data: Float32Array = (window as any).__voiceOut[ch]
  const slice = data.subarray(start, Math.min(data.length, start + len))
  const bytes = new Uint8Array(slice.buffer, slice.byteOffset, slice.byteLength)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

;(window as any).__voice = { render, readChunk }
