// The clarity measures on signals whose answer is known by construction.
import { describe, expect, test } from 'vitest'
import type { Stereo } from '../master/loudness.ts'
import { integratedLufs } from '../master/loudness.ts'
import {
  bandCorrelation, checkClarity, CLARITY, drumCrest, eventOnsets, formatClarityReport, highFloorDb, lowMidShare, percentile, reverbReturn,
  STOCK_GROUPS, STOCK_LOWMID, STOCK_STEREO, stockWindow,
} from './clarity.ts'

const SR = 48000
const TAU = 2 * Math.PI
/** a seeded noise source in -1..1, so a test reads the same numbers on every run */
function noise(seed: number) {
  let s = seed >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 31 - 1 }
}
const buffer = (seconds: number, f: (t: number, i: number) => number): Float32Array => Float32Array.from({ length: Math.round(seconds * SR) }, (_, i) => f(i / SR, i))
const both = (x: Float32Array): Stereo => [x, x.slice()]
const sine = (hz: number, amp = 1) => (t: number) => amp * Math.sin(TAU * hz * t)
const row = (r: ReturnType<typeof checkClarity>, start: string) => r.rows.find((x) => x.item.startsWith(start))!

describe('percentile', () => {
  test('interpolates between the sorted values', () => {
    expect(percentile([4, 1, 3, 2], 10)).toBeCloseTo(1.3, 10)
    expect(percentile([4, 1, 3, 2], 50)).toBeCloseTo(2.5, 10)
    expect(percentile([7], 10)).toBe(7)
    expect(percentile([], 10)).toBeNaN()
  })
})

describe('200-500 Hz share', () => {
  test('two tones of one level, one inside the band: half the energy', () => {
    const x = buffer(4, (t) => 0.4 * Math.sin(TAU * 300 * t) + 0.4 * Math.sin(TAU * 1500 * t))
    expect(lowMidShare(both(x), SR)).toBeCloseTo(50, 0)
  })
  test('a tone outside the band has none, one inside has all of it', () => {
    expect(lowMidShare(both(buffer(2, sine(1000, 0.5))), SR)).toBeLessThan(0.01)
    expect(lowMidShare(both(buffer(2, sine(320, 0.5))), SR)).toBeGreaterThan(99.9)
  })
  test('a level change does not move it', () => {
    const x = buffer(2, (t) => 0.4 * Math.sin(TAU * 300 * t) + 0.2 * Math.sin(TAU * 1500 * t))
    expect(lowMidShare(both(x.map((v) => v * 0.1)), SR)).toBeCloseTo(lowMidShare(both(x), SR), 6)
  })
})

describe('4-16 kHz floor', () => {
  // white noise holds half its power between 4 and 16 kHz at 48 kHz: with a 440 Hz tone of power 0.5 over it,
  // the band sits 10 log10(0.5 n / (0.5 + n)) under the mix, n being the noise power
  const withHiss = (noiseDb: number) => {
    const rnd = noise(7), a = Math.sqrt(3) * 10 ** (noiseDb / 20) // uniform noise of amplitude a has power a^2 / 3
    return both(buffer(6, (t) => Math.sin(TAU * 440 * t) + a * rnd()))
  }
  test('a known noise floor reads where it was put', () => {
    for (const db of [-30, -45, -60]) {
      const n = 10 ** (db / 10), want = 10 * Math.log10((0.5 * n) / (0.5 + n))
      expect(Math.abs(highFloorDb(withHiss(db), SR) - want), `hiss at ${db} dB`).toBeLessThan(1)
    }
  })
  test('bright hits with silence between them: the floor is the silence, not the hits', () => {
    const rnd = noise(3)
    const hits = both(buffer(6, (t) => Math.sin(TAU * 220 * t) * 0.5 + (t % 0.5 < 0.05 ? rnd() : 0)))
    expect(highFloorDb(hits, SR)).toBeLessThan(-80)
    const wash = both(buffer(6, (t) => Math.sin(TAU * 220 * t) * 0.5 + rnd() * (t % 0.5 < 0.05 ? 1 : 0.05)))
    expect(highFloorDb(wash, SR)).toBeGreaterThan(-40)
  })
  test('silence has no floor to report', () => {
    expect(highFloorDb(both(new Float32Array(SR)), SR)).toBeNaN()
  })
})

describe('drum crest', () => {
  /** a hit every half second on the 10 ms grid: `shape(t)` is its level t seconds in */
  const hits = (shape: (t: number) => number) => both(buffer(8, (t) => { const u = (t + 1e-9) % 0.5; return shape(u) * Math.sin(TAU * 1000 * u) }))
  /** peak over RMS of the first 100 ms of one hit, worked out from the shape itself */
  const crestOf = (shape: (t: number) => number) => {
    let pk = 0, sq = 0
    const n = Math.round(0.1 * SR)
    for (let i = 0; i < n; i++) { const v = shape(i / SR) * Math.sin(TAU * 1000 * (i / SR)); pk = Math.max(pk, Math.abs(v)); sq += v * v }
    return 20 * Math.log10(pk / Math.sqrt(sq / n))
  }
  test('a known crest: decaying hits read the crest of their own shape', () => {
    for (const tau of [0.005, 0.02, 0.06]) {
      const shape = (t: number) => Math.exp(-t / tau)
      const got = drumCrest(hits(shape), SR)
      // sixteen hits; the one that opens the buffer has no frame before it to rise from
      expect(got.hits, `tau ${tau}`).toBe(15)
      expect(Math.abs(got.db - crestOf(shape)), `tau ${tau}`).toBeLessThan(0.2)
    }
  })
  test('a short hit has more crest than a long one', () => {
    const short = drumCrest(hits((t) => Math.exp(-t / 0.005)), SR).db, long = drumCrest(hits((t) => Math.exp(-t / 0.06)), SR).db
    expect(short).toBeGreaterThan(CLARITY.crestDb)
    expect(long).toBeLessThan(CLARITY.crestDb)
  })
  test('a tone that never stops has no hits', () => {
    expect(drumCrest(both(buffer(3, sine(200, 0.5))), SR)).toEqual({ db: NaN, hits: 0 })
  })
})

describe('reverb return', () => {
  /** a dry 2 kHz burst of 50 ms at every onset, and a return of `db` re the burst from 50 to 300 ms after it */
  const piece = (db: number) => {
    const onsets = Array.from({ length: 12 }, (_, k) => 1.5 + k * 0.5)
    const g = 10 ** (db / 20)
    const at = (t: number) => { const u = t - 1.5; return u < 0 ? -1 : u % 0.5 }
    const dry = buffer(9, (t) => { const u = at(t); return u >= 0 && u < 0.05 ? 0.5 * Math.sin(TAU * 2000 * t) : 0 })
    const ret = buffer(9, (t) => { const u = at(t); return u >= 0.05 && u < 0.3 ? 0.5 * g * Math.sin(TAU * 2000 * t) : 0 })
    const mix = dry.map((v, i) => v + ret[i])
    return { onsets, mix: both(mix), returns: both(ret) }
  }
  test('a known tail reads where it was put', () => {
    for (const db of [-12, -20, -30]) {
      const p = piece(db)
      const got = reverbReturn(p.mix, p.returns, SR, p.onsets)
      expect(got.onsets).toBeGreaterThan(0)
      expect(Math.abs(got.db - db), `a tail at ${db} dB`).toBeLessThan(0.5)
    }
  })
  test('only the stronger half of the onsets is read, and none in the first second or the last two', () => {
    const p = piece(-20)
    expect(reverbReturn(p.mix, p.returns, SR, [0.2, ...p.onsets, 8.5]).onsets).toBe(reverbReturn(p.mix, p.returns, SR, p.onsets).onsets)
    // onsets that land on nothing are the weaker half: they do not pull the number
    const withGhosts = [...p.onsets, ...p.onsets.map((t) => t + 0.4)].sort((a, b) => a - b)
    expect(Math.abs(reverbReturn(p.mix, p.returns, SR, withGhosts).db + 20)).toBeLessThan(0.5)
  })
  test('a return outside 500 Hz to 8 kHz is not counted', () => {
    const p = piece(-20)
    const low = both(buffer(9, sine(80, 0.4)))
    const mix: Stereo = [p.mix[0].map((v, i) => v + low[0][i]), p.mix[1].map((v, i) => v + low[1][i])]
    const ret: Stereo = [p.returns[0].map((v, i) => v + low[0][i]), p.returns[1].map((v, i) => v + low[1][i])]
    expect(Math.abs(reverbReturn(mix, ret, SR, p.onsets).db + 20)).toBeLessThan(0.5)
  })
  test('no onsets: nothing to read', () => {
    const p = piece(-20)
    expect(reverbReturn(p.mix, p.returns, SR, []).db).toBeNaN()
  })
})

describe('onsets from events', () => {
  test('events that start together count once, silent ones and swells not at all', () => {
    const ev = [{ t: 1, value: { s: 'bd' } }, { t: 1.005, value: { s: 'hh' } }, { t: 1.5, value: { s: 'sd', gain: 0 } }, { t: 2, value: { s: 'crash', swell: 1 } }, { t: 0.5, value: { note: 60 } }]
    expect(eventOnsets(ev)).toEqual([0.5, 1])
  })
})

describe('L/R correlation by band', () => {
  test('the same on both sides is 1, opposite sides -1, unrelated sides about 0', () => {
    const a = noise(11), b = noise(23)
    const l = buffer(6, () => 0.3 * a()), r = buffer(6, () => 0.3 * b())
    for (const c of bandCorrelation([l, l.slice()], SR).median) expect(c).toBeCloseTo(1, 6)
    for (const c of bandCorrelation([l, l.map((v) => -v)], SR).median) expect(c).toBeCloseTo(-1, 6)
    for (const c of bandCorrelation([l, r], SR).median.slice(1)) expect(Math.abs(c)).toBeLessThan(0.1)
  })
  test('each band is read on its own: a mono bass under wide highs', () => {
    const a = noise(5), b = noise(9)
    const l = buffer(6, (t) => 0.5 * Math.sin(TAU * 60 * t) + 0.2 * Math.sin(TAU * 3000 * t) + 0.01 * a())
    const r = buffer(6, (t) => 0.5 * Math.sin(TAU * 60 * t) - 0.2 * Math.sin(TAU * 3000 * t) + 0.01 * b())
    const c = bandCorrelation([l, r], SR)
    expect(c.median[0]).toBeGreaterThan(0.99)
    expect(c.median[3]).toBeLessThan(-0.9)
    expect(c.whole[0]).toBeGreaterThan(0.99)
    expect(c.whole[3]).toBeLessThan(-0.9)
  })
  test('a known mix of shared and unshared sound: correlation is the shared share', () => {
    // each side is a shared noise plus its own at the same level: half of each side is shared, so 0.5
    const m = noise(1), a = noise(2), b = noise(3)
    const mid = buffer(20, () => m())
    const l = mid.map((v) => 0.3 * (v + a())), r = mid.map((v) => 0.3 * (v + b()))
    for (const c of bandCorrelation([l, r], SR).median.slice(1)) expect(Math.abs(c - 0.5)).toBeLessThan(0.08)
  })
})

describe('the stock numbers', () => {
  test('every group has a low-mid median inside its range and a window for every length', () => {
    for (const g of STOCK_GROUPS) {
      const s = STOCK_LOWMID[g]
      expect(s.median).toBeGreaterThanOrEqual(s.range[0])
      expect(s.median).toBeLessThanOrEqual(s.range[1])
      for (const w of ['w30', 'w45', 'w60'] as const) expect(STOCK_STEREO[g][w].medians).toHaveLength(5)
    }
    expect([20, 37.4, 37.5, 48, 52.5, 90].map(stockWindow)).toEqual(['w30', 'w30', 'w45', 'w45', 'w60', 'w60'])
  })
})

describe('the report', () => {
  // a 1 kHz tone at a chosen loudness, the same on both sides
  const tone = (lufs: number): Stereo => {
    const x = both(buffer(8, sine(1000, 0.1)))
    const g = 10 ** ((lufs - integratedLufs(x, SR)) / 20)
    return [x[0].map((v) => v * g), x[1].map((v) => v * g)]
  }
  test('seven rows, each with a number, a target, a source and a reason', () => {
    const r = checkClarity({ sampleRate: SR, mix: tone(-16) })
    expect(r.rows.map((x) => x.item)).toEqual([
      'reverb return, 50-300 ms after onsets', '200-500 Hz share of energy', 'drum crest', '4-16 kHz floor between events', 'L/R correlation by band',
      'integrated loudness', 'true peak',
    ])
    for (const x of r.rows) {
      expect(['PASS', 'FAIL', 'n/a']).toContain(x.result)
      for (const k of ['measured', 'target', 'source', 'reason'] as const) expect(x[k].length, `${x.item}: ${k}`).toBeGreaterThan(0)
    }
    expect(formatClarityReport(r)).toContain('Advice, not a gate')
    expect(formatClarityReport(r, true)).toContain('| check | measured | target | result | why |')
  })
  test('a measure with nothing to read is n/a, never a fail', () => {
    const r = checkClarity({ sampleRate: SR, mix: tone(-16) })
    expect(row(r, 'reverb return').result).toBe('n/a')
    expect(row(r, 'drum crest').result).toBe('n/a')
    const dry = checkClarity({ sampleRate: SR, mix: tone(-16), premaster: tone(-16), returns: both(new Float32Array(8 * SR)), events: [{ t: 2 }] })
    expect(row(dry, 'reverb return').result).toBe('n/a')
    expect(row(dry, 'reverb return').measured).toBe('no returns')
  })
  test('loudness and true peak are judged against the library target', () => {
    const ok = checkClarity({ sampleRate: SR, mix: tone(-16) })
    expect(row(ok, 'integrated loudness').result).toBe('PASS')
    expect(row(ok, 'integrated loudness').value).toBeCloseTo(-16, 1)
    expect(row(ok, 'true peak').result).toBe('PASS')
    const hot = checkClarity({ sampleRate: SR, mix: tone(-3) })
    expect(row(hot, 'integrated loudness').result).toBe('FAIL')
    expect(row(hot, 'integrated loudness').reason).toContain('over')
    expect(row(hot, 'true peak').result).toBe('PASS')
    // a full-scale tone is over the ceiling
    const clipped = row(checkClarity({ sampleRate: SR, mix: both(buffer(4, sine(1000, 1))) }), 'true peak')
    expect(clipped.result).toBe('FAIL')
    expect(clipped.value).toBeCloseTo(0, 1)
    expect(row(checkClarity({ sampleRate: SR, mix: tone(-24) }), 'integrated loudness').reason).toContain('under')
    expect(row(checkClarity({ sampleRate: SR, mix: tone(-9), lufs: [-10, -8], ceilingDb: 0 }), 'integrated loudness').result).toBe('PASS')
  })
  test('the low-mid share is held to the named genre, and to the highest stock median when none is named', () => {
    // 12 % of the energy at 300 Hz: over the cinematic median (9.6), under the chill one (16.2)
    const a = Math.sqrt(0.12 / 0.88)
    const mix = both(buffer(6, (t) => 0.2 * (a * Math.sin(TAU * 300 * t) + Math.sin(TAU * 1500 * t))))
    expect(row(checkClarity({ sampleRate: SR, mix }), '200-500 Hz').value).toBeCloseTo(12, 0)
    expect(row(checkClarity({ sampleRate: SR, mix, genre: 'cinematic' }), '200-500 Hz').result).toBe('FAIL')
    expect(row(checkClarity({ sampleRate: SR, mix, genre: 'chill' }), '200-500 Hz').result).toBe('PASS')
    expect(row(checkClarity({ sampleRate: SR, mix }), '200-500 Hz').result).toBe('PASS')
  })
  test('a noise bed on purpose is reported, not judged', () => {
    const rnd = noise(4)
    const mix = both(buffer(6, (t) => 0.3 * Math.sin(TAU * 440 * t) + 0.02 * rnd()))
    expect(row(checkClarity({ sampleRate: SR, mix }), '4-16 kHz').result).toBe('FAIL')
    const bed = row(checkClarity({ sampleRate: SR, mix, noiseBed: true }), '4-16 kHz')
    expect(bed.result).toBe('n/a')
    expect(bed.value).not.toBeNull()
  })
  test('a mono mix fails the width row, the same sound spread passes it', () => {
    const a = noise(2), b = noise(8), m = noise(6)
    const mid = buffer(20, () => m())
    const mono = checkClarity({ sampleRate: SR, mix: both(mid.map((v) => 0.1 * v)), genre: 'upbeat' })
    expect(row(mono, 'L/R correlation').result).toBe('FAIL')
    const wide = checkClarity({ sampleRate: SR, mix: [mid.map((v) => 0.1 * (v + a())), mid.map((v) => 0.1 * (v + b()))], genre: 'upbeat' })
    expect(row(wide, 'L/R correlation').result).toBe('PASS')
  })
  test('crisp drums pass and a wet return fails, each with a reason that says where to look', () => {
    const drums = both(buffer(8, (t) => { const u = (t + 1e-9) % 0.5; return Math.exp(-u / 0.005) * Math.sin(TAU * 1000 * u) }))
    const onsets = Array.from({ length: 10 }, (_, k) => ({ t: 1.5 + k * 0.5 }))
    const dry = buffer(8, (t) => { const u = t - 1.5; return u >= 0 && u % 0.5 < 0.05 ? 0.5 * Math.sin(TAU * 2000 * t) : 0 })
    const ret = buffer(8, (t) => { const u = t - 1.5; return u >= 0 && u % 0.5 >= 0.05 && u % 0.5 < 0.3 ? 0.2 * Math.sin(TAU * 2000 * t) : 0 })
    const premaster = both(dry.map((v, i) => v + ret[i]))
    const r = checkClarity({ sampleRate: SR, mix: premaster, premaster, returns: both(ret), drums, events: onsets })
    expect(row(r, 'drum crest').result).toBe('PASS')
    expect(row(r, 'reverb return').result).toBe('FAIL')
    expect(row(r, 'reverb return').value).toBeCloseTo(-8, 0)
    expect(row(r, 'reverb return').reason).toContain('wetter')
  })
})
