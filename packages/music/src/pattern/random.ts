// Seeded randomness as a pure function of time, matched to Strudel's output by black-box probing
// (see docs/engine-pattern-notes.md): the value at time t (cycles) is a 32-bit xorshift (13, 17, 5)
// of trunc(t * 2^29 / 300), reduced modulo 2^29 and scaled to [0, 1). The same time always gives the
// same number, so `rand`, `irand`, `choose`, `degradeBy` and `sometimesBy` repeat exactly per position.

const TWO29 = 536870912

let shift = 0
/** Test hook: shifts every random lookup in time, so random-dependent events can be told apart from
 *  deterministic ones (the oracle runs a piece twice). 0 = Strudel-compatible. */
export function setRandomShift(cycles: number) {
  shift = cycles
}

function xorshift(seed: number): number {
  let x = seed | 0
  x ^= x << 13
  x ^= x >> 17
  x ^= x << 5
  return x
}

/** Random number in [0, 1) for time t (in cycles). */
export function randAt(t: number): number {
  if (shift) t += shift
  const seed = Math.trunc((t * TWO29) / 300)
  return Math.abs(xorshift(seed) % TWO29) / TWO29
}

/** Smooth noise: interpolates randAt at integer cycles with a quintic (smootherstep) curve. */
export function perlinAt(t: number): number {
  const i = Math.floor(t)
  const f = t - i
  const a = randAt(i)
  const b = randAt(i + 1)
  const s = 6 * f ** 5 - 15 * f ** 4 + 10 * f ** 3
  return a + s * (b - a)
}
