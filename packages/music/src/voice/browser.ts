// The render page's script: the voice engine with its worklets, bundled for a headless browser
// (src/node/bundle.ts). It decodes the sound files it is handed, renders, and gives the audio back in chunks.
import { type EngineInput, renderEngine, type Split, type SwellHeard } from './engine.ts'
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

/** `split`: how many stems the events are split into (their `stem`): one pass, and every layer kept for readChunk */
async function render(input: EngineInput & { urls: string[]; split?: number }) {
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
  // a split render: each layer that sounded, whole, as the stretches arrive (layer 0 is the mix, k is stem k - 1)
  const frames = Math.max(1, Math.ceil(input.seconds * input.sampleRate))
  const layers = new Map<number, [Float32Array, Float32Array]>()
  const split: Split | undefined = input.split ? {
    stems: input.split,
    onChunk: (c) => {
      for (const l of c.layers) {
        const a = layers.get(l.layer) ?? layers.set(l.layer, [new Float32Array(frames), new Float32Array(frames)]).get(l.layer)!
        a[0].set(l.channels[0], c.start)
        a[1].set(l.channels[1], c.start)
      }
    },
  } : undefined
  const swells: SwellHeard[] = []
  const out = await renderEngine({ ...input, onSwell: (s) => swells.push(s) }, buffers, split)
  ;(window as any).__voiceOut = [out.getChannelData(0), out.getChannelData(1)]
  ;(window as any).__voiceLayers = layers
  return { frames: out.length, sampleRate: out.sampleRate, renderMs: Math.round(performance.now() - started), failed, swells, layers: split ? [...layers.keys()].sort((a, b) => a - b) : undefined }
}

/** a stretch of the render's audio (base64 float32), or with `layer` of that layer of a split render */
function readChunk(ch: number, start: number, len: number, layer?: number): string {
  const data: Float32Array = layer === undefined ? (window as any).__voiceOut[ch] : (window as any).__voiceLayers.get(layer)[ch]
  const slice = data.subarray(start, Math.min(data.length, start + len))
  const bytes = new Uint8Array(slice.buffer, slice.byteOffset, slice.byteLength)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

;(window as any).__voice = { render, readChunk }
