// The file's limiter for sound that is still being made: truePeakLimit (src/master/master.ts) a sample at a
// time. The same inter-sample peak, the same look-ahead, attack and release, linked over both channels; it
// answers what truePeakLimit answers, late by the look-ahead (limiterDelay). A peak that would pass the
// ceiling is turned down before it arrives, and sound that stays under it passes untouched.
//
// What it cannot do is what a file does with the whole piece in hand: find a level for it, or go over it again
// for the last hundredths of a dB. The level is the caller's (PlayOptions.trim).

import { TAPS } from '../master/loudness.ts'

/** how far the limiter looks ahead, seconds: truePeakLimit's */
const LOOK = 0.003
const lookOf = (sampleRate: number) => Math.max(1, Math.round(LOOK * sampleRate))
/** how late the limiter passes its sound on, samples (the look-ahead, and what the peak between two samples needs) */
export const limiterDelay = (sampleRate: number) => lookOf(sampleRate) + TAPS[0].length / 2 - 1

/** One function, so that its own text is the worklet's module (nothing outside it may be named in it: the
 *  interpolator the file's meter reads peaks with comes in as `taps`). */
export function limiterModule(scope: { sampleRate: number; taps: readonly (readonly number[])[]; AudioWorkletProcessor?: any; registerProcessor?: (name: string, c: any) => void }) {
  const taps = scope.taps.map((row) => Float64Array.from(row)), side = taps[0].length / 2

  /** the least of the last `width` values */
  class Least {
    width: number; at: Float64Array; value: Float32Array; head = 0; size = 0
    constructor(width: number) { this.width = width; this.at = new Float64Array(width + 1); this.value = new Float32Array(width + 1) }
    push(i: number, x: number): number {
      const n = this.at.length
      while (this.size > 0 && this.value[(this.head + this.size - 1) % n] >= x) this.size--
      const k = (this.head + this.size++) % n
      this.at[k] = i
      this.value[k] = x
      while (this.at[this.head] <= i - this.width) { this.head = (this.head + 1) % n; this.size-- }
      return this.value[this.head]
    }
  }

  class LimiterCore {
    look: number; past: Float32Array[]; n = 0
    ahead: Least; behind: Least; held: Float32Array; sum: number; gain = 1
    constructor(look: number) {
      this.look = look
      this.past = [new Float32Array(look + 2 * side), new Float32Array(look + 2 * side)]
      this.ahead = new Least(look)
      this.behind = new Least(look)
      this.held = new Float32Array(look).fill(1)
      this.sum = look
    }

    /** `from` to `to`, sample by sample; the ceiling is a linear level, the release in seconds */
    run(from: ArrayLike<number>[], to: Float32Array[], frames: number, ceiling: number, release: number) {
      const { look, past, held } = this
      const size = past[0].length, rel = Math.exp(-1 / (release * scope.sampleRate))
      for (let k = 0; k < frames; k++, this.n++) {
        const n = this.n
        // the peak at the sample `side` back, and between it and the next (before the first sample there is silence)
        let peak = 0
        for (let c = 0; c < 2; c++) {
          const x = past[c]
          x[n % size] = from[c][k]
          if (n < side) continue
          let a = Math.abs(x[(n - side) % size])
          const first = n - 2 * side + 1 + size
          for (let q = 0; q < 3; q++) {
            const row = taps[q]
            let v = 0
            for (let j = 0; j < 2 * side; j++) v += row[j] * x[(first + j) % size]
            a = Math.max(a, Math.abs(v))
          }
          if (a > peak) peak = a
        }
        // `hold`: the least gain any peak of the next `look` samples needs. `held` averages it: a straight attack
        const hold = this.ahead.push(n, peak > ceiling ? ceiling / peak : 1)
        const low = this.behind.push(n, hold), at = n % look
        this.sum += low - held[at]
        held[at] = low
        const g = Math.min(hold, this.sum / look)
        this.gain = g < this.gain ? g : g + (this.gain - g) * rel
        const d = n - look - side + 1
        for (let c = 0; c < 2; c++) to[c][k] = d < 0 ? 0 : past[c][d % size] * this.gain
      }
    }
  }

  if (scope.registerProcessor && scope.AudioWorkletProcessor) {
    class Limiter extends scope.AudioWorkletProcessor {
      core: LimiterCore; none = new Float32Array(128)
      static get parameterDescriptors() {
        return [
          { name: 'ceiling', defaultValue: 0.89, minValue: 0.001, maxValue: 1, automationRate: 'k-rate' },
          { name: 'release', defaultValue: 0.15, minValue: 0.001, maxValue: 10, automationRate: 'k-rate' },
        ]
      }
      constructor(opts: any) {
        super()
        this.core = new LimiterCore(opts.processorOptions.look)
      }
      process(inputs: Float32Array[][], outputs: Float32Array[][], params: Record<string, Float32Array>) {
        const out = outputs[0], l = inputs[0][0] ?? this.none
        this.core.run([l, inputs[0][1] ?? l], out, out[0].length, params.ceiling[0], params.release[0])
        return true
      }
    }
    scope.registerProcessor('vos-limiter', Limiter)
  }
  return { LimiterCore }
}

const LIMITER_WORKLET = `(${limiterModule.toString()})({ sampleRate, taps: ${JSON.stringify(TAPS)}, AudioWorkletProcessor, registerProcessor: (n, c) => registerProcessor(n, c) });`

/** a processor's name can be taken once in a context, whoever plays in it */
const ready = new WeakMap<BaseAudioContext, Promise<void>>()

/** what a piece's master says of its limiter, as finishMaster reads it: the ceiling as a level, the release in seconds */
export function limiterSettings(master: Record<string, any> | undefined): { ceiling: number; release: number } {
  const of = (x: unknown, otherwise: number) => (typeof x === 'number' && Number.isFinite(x) ? x : otherwise)
  // (0.05 dB under the ceiling, where a file's first pass is set)
  return { ceiling: Math.min(1, 10 ** ((of(master?.ceiling, -1) - 0.05) / 20)), release: Math.max(0.001, of(master?.limitrelease, 0.15)) }
}

export async function limiterNode(ctx: BaseAudioContext): Promise<AudioWorkletNode> {
  let module = ready.get(ctx)
  if (!module) {
    const url = URL.createObjectURL(new Blob([LIMITER_WORKLET], { type: 'application/javascript' }))
    module = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url))
    ready.set(ctx, module)
    module.catch(() => ready.delete(ctx))
  }
  await module
  return new AudioWorkletNode(ctx, 'vos-limiter', {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
    channelCount: 2, channelCountMode: 'explicit', processorOptions: { look: lookOf(ctx.sampleRate) },
  })
}
