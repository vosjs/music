// vos-compiled: the AudioWorklet that hosts the voice kernel (kernel.c). One node plays every compiled voice a
// window of a bus starts: the engine hands it their records and curves when it makes the node, and the node
// ends itself when the last of them is done.

import { KERNEL_WASM } from './kernel.wasm.ts'

declare const sampleRate: number
declare const currentFrame: number
declare function registerProcessor(name: string, ctor: any): void
declare class AudioWorkletProcessor { constructor(options?: any) }
declare const KERNEL: string

/** output frames the kernel's decimator delays its voices by (its 65 taps at twice the rate) */
export const COMPILED_LATENCY = 16

/** The processor module. Self-contained, so its source text is the worklet module (KERNEL is set before it). */
export function vosCompiledModule() {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const decode = (s: string) => {
    const n = Math.floor((s.length * 3) / 4) - (s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0), out = new Uint8Array(n)
    for (let i = 0, o = 0; i < s.length; i += 4) {
      const x = (A.indexOf(s[i]) << 18) | (A.indexOf(s[i + 1]) << 12) | ((A.indexOf(s[i + 2]) & 63) << 6) | (A.indexOf(s[i + 3]) & 63)
      if (o < n) out[o++] = x >> 16
      if (o < n) out[o++] = (x >> 8) & 255
      if (o < n) out[o++] = x & 255
    }
    return out
  }
  const kernel = new WebAssembly.Module(decode(KERNEL))
  const I0 = (x: number) => { let s = 1, t = 1; for (let k = 1; k < 80; k++) { t *= (x / (2 * k)) ** 2; s += t; if (t < 1e-15 * s) break } return s }
  /** the decimator: 65 taps, cutoff 0.45 of the sample rate, Kaiser beta 8.6 (the FM worklet's design at factor 2) */
  const fir = () => {
    const N = 65, mid = (N - 1) / 2, fc = 0.45 / 2, beta = 8.6, h = new Float32Array(68)
    let sum = 0
    const w = new Float64Array(N)
    for (let i = 0; i < N; i++) {
      const n = i - mid
      const s = n === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * n) / (Math.PI * n)
      w[i] = s * I0(beta * Math.sqrt(Math.max(0, 1 - (n / mid) ** 2))) / I0(beta)
      sum += w[i]
    }
    for (let i = 0; i < N; i++) h[i] = w[i] / sum
    return h
  }
  const Q = 128, N = 256, BUS = 64 + N + 4
  class VosCompiled extends AudioWorkletProcessor {
    run: (...a: number[]) => number
    n: number; at: number[]; outL: Float32Array; outR: Float32Array; tail = 2
    constructor(o: any) {
      super()
      const p = o.processorOptions as { records: Int32Array; pool: Float32Array; words: number }
      const n = p.records.length / p.words
      // memory: the FIR, the two bus channels, the scratch, the two outputs, the records, the curve pool
      const firAt = 0, busAt = firAt + 68 * 4, scratchAt = busAt + 2 * BUS * 4, outAt = scratchAt + 5 * N * 4
      const recAt = outAt + 2 * Q * 4, poolAt = recAt + p.records.length * 4, end = poolAt + Math.max(1, p.pool.length) * 4
      const memory = new WebAssembly.Memory({ initial: Math.ceil(end / 65536) })
      const x = new WebAssembly.Instance(kernel, { env: { __linear_memory: memory } }).exports as any
      if (x.words() !== p.words) throw new Error('vos-compiled: the records are not this kernel\'s')
      new Float32Array(memory.buffer, firAt, 68).set(fir())
      new Int32Array(memory.buffer, recAt, p.records.length).set(p.records)
      new Float32Array(memory.buffer, poolAt, p.pool.length).set(p.pool)
      this.outL = new Float32Array(memory.buffer, outAt, Q)
      this.outR = new Float32Array(memory.buffer, outAt + Q * 4, Q)
      this.run = x.process
      this.n = n
      this.at = [recAt, n, poolAt, busAt, scratchAt, firAt, outAt, outAt + Q * 4]
    }
    process(_in: Float32Array[][], outputs: Float32Array[][]) {
      const alive = this.run(...this.at, currentFrame * 2, sampleRate * 2)
      const out = outputs[0]
      out[0].set(this.outL)
      if (out[1]) out[1].set(this.outR)
      // (two more quanta after the last voice: what is left in the decimator)
      if (alive === 0 && --this.tail < 0) return false
      return true
    }
  }
  registerProcessor('vos-compiled', VosCompiled)
}

export const COMPILED_MODULE = `var __name = (f) => f;\nconst KERNEL = '${KERNEL_WASM}';\n(${vosCompiledModule.toString()})();\n`
