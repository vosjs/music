// A bench for the engine's AudioWorklet processors (src/voice/worklets/): runs a graph in an
// OfflineAudioContext in the tests' browser and hands the rendered channels back to Node. With it, the
// analysis the worklet tests share: an FFT, windows, a power spectrum, the strongest spectral peak.
import { sharedBrowser } from './render.ts'

const ORIGIN = 'https://lab.local'
const PAGE_FN = `async ({ modules, body, arg }) => {
  const urls = modules.map((m) => URL.createObjectURL(new Blob([m], { type: 'application/javascript' })))
  const addModules = async (ctx) => { for (const u of urls) await ctx.audioWorklet.addModule(u) }
  const run = new Function('arg', 'addModules', 'return (async () => { ' + body + ' })()')
  const res = await run(arg, addModules)
  const enc = (a) => {
    const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
    let bin = ''
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(bin)
  }
  return { out: res.out.map(enc), info: res.info ?? null }
}`

/**
 * Run `body` (the text of an async function body) in a page. It sees `arg`, `addModules(ctx)` (adds the given
 * worklet modules to a context) and must return `{ out: Float32Array[], info?: any }`.
 */
export async function lab(modules: string[], body: string, arg: any = {}): Promise<{ out: Float32Array[]; info: any }> {
  const browser = await sharedBrowser()
  const context = await browser.newContext()
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await page.route(`${ORIGIN}/**`, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8">' }))
  await page.goto(`${ORIGIN}/lab.html`)
  try {
    // (a string, not a function: a transpiler may wrap a function's inner helpers in a helper of its own,
    // which the page does not have)
    const r: any = await page.evaluate(`(${PAGE_FN})(${JSON.stringify({ modules, body, arg })})`)
    const out = r.out.map((b64: string) => { const b = Buffer.from(b64, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4) })
    return { out, info: r.info }
  } catch (e) {
    throw new Error(`lab failed: ${(e as Error).message}${errors.length ? `\n${errors.join('\n')}` : ''}`)
  } finally {
    await context.close()
  }
}

// ------------------------------------------------------------------------------------------ analysis

export const dB = (x: number) => 20 * Math.log10(Math.max(1e-20, x))

/** in-place radix-2 FFT (each twiddle factor is computed, not accumulated from the last) */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]] }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k), wi = Math.sin(ang * k)
        const ar = re[i + k + len / 2], ai = im[i + k + len / 2]
        const tr = ar * wr - ai * wi, ti = ar * wi + ai * wr
        re[i + k + len / 2] = re[i + k] - tr; im[i + k + len / 2] = im[i + k] - ti
        re[i + k] += tr; im[i + k] += ti
      }
    }
  }
}

/** complex spectrum of x (zero-padded to N, optional window) */
export function spectrum(x: ArrayLike<number>, N: number, win?: (i: number, n: number) => number, from = 0, len = Math.min(N, x.length - from)) {
  const re = new Float64Array(N), im = new Float64Array(N)
  for (let i = 0; i < len; i++) re[i] = x[from + i] * (win ? win(i, len) : 1)
  fft(re, im)
  return { re, im }
}
export const hann = (i: number, n: number) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)
/** Blackman-Harris 4-term (sidelobes -92 dB): for alias measurements */
export const bh4 = (i: number, n: number) => {
  const a = (2 * Math.PI * i) / n
  return 0.35875 - 0.48829 * Math.cos(a) + 0.14128 * Math.cos(2 * a) - 0.01168 * Math.cos(3 * a)
}

/** power spectrum (magnitude^2) of a windowed segment */
export function powerSpec(x: ArrayLike<number>, N: number, from = 0, win = bh4): Float64Array {
  const { re, im } = spectrum(x, N, win, from, N)
  const p = new Float64Array(N / 2)
  for (let k = 0; k < N / 2; k++) p[k] = re[k] * re[k] + im[k] * im[k]
  return p
}

/** frequency of the strongest spectral peak between lo and hi Hz (parabolic interpolation on log magnitude) */
export function peakFreq(x: ArrayLike<number>, sr: number, lo: number, hi: number, from = 0, N = 1 << 16): { f: number; amp: number } {
  const p = powerSpec(x, N, from, hann)
  let best = Math.max(1, Math.floor((lo / sr) * N)), bv = -1
  for (let k = best; k < Math.min(N / 2 - 1, Math.ceil((hi / sr) * N)); k++) if (p[k] > bv) { bv = p[k]; best = k }
  const a = Math.log(p[best - 1] + 1e-30), b = Math.log(p[best] + 1e-30), c = Math.log(p[best + 1] + 1e-30)
  const d = (0.5 * (a - c)) / (a - 2 * b + c || 1e-12)
  return { f: ((best + d) * sr) / N, amp: Math.sqrt(bv) }
}

export const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref)
export const rmsOf = (x: ArrayLike<number>, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)) }

// ------------------------------------------------------------------------------------------ what is heard

const bark = (f: number) => 13 * Math.atan(0.00076 * f) + 3.5 * Math.atan((f / 7500) ** 2)
/** threshold in quiet, dB SPL (Terhardt) */
const ath = (f: number) => { const k = f / 1000; return 3.64 * k ** -0.8 - 6.5 * Math.exp(-0.6 * (k - 3.3) ** 2) + 1e-3 * k ** 4 }
/** the masked threshold (dB re the reference line) at fb, given the harmonics as [Hz, dB re the reference]:
 *  each harmonic masks at -14 dB, 27 dB/Bark downward and 12 dB/Bark upward, floored by the threshold in
 *  quiet with the reference line played at 80 dB SPL */
export function maskedThreshold(fb: number, harm: [number, number][]): number {
  let mask = ath(fb) - 80
  for (const [fh, lh] of harm) {
    const dz = bark(fb) - bark(fh)
    mask = Math.max(mask, lh - 14 - (dz < 0 ? 27 * -dz : 12 * dz))
  }
  return mask
}
