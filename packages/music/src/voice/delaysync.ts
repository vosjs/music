// `delaysync`: the delay time as a note value at the piece's tempo, beside the other synced controls (lfosync,
// tremolosync, flangersync). A cycle is a bar of four beats (setcpm(bpm / 4)), so "1/4" is a beat.
//
//   a number n         1/n of a cycle, as lfosync reads it: 4 a quarter, 8 an eighth, 16 a sixteenth
//   "a/b"              a/b of a cycle: "1/4", "3/16" (a dotted eighth), "1/8"
//   "8t", "1/8t"       a triplet: two thirds of the note
//   "8d", "8.", "3/16d" dotted: one and a half times the note
// Anything else is unset (the delay keeps `delaytime`). Pure.

/** the note value as a share of a cycle, or NaN */
export function delaySyncCycles(x: unknown): number {
  if (x === undefined || x === null) return NaN
  if (typeof x === 'number') return Number.isFinite(x) && x > 0 ? 1 / x : NaN
  const m = /^\s*(?:(\d*\.?\d+)\s*\/\s*)?(\d*\.?\d+)\s*(t|d|\.)?\s*$/i.exec(String(x))
  if (!m) return NaN
  const num = m[1] !== undefined ? Number(m[1]) : 1, den = Number(m[2])
  if (!(num > 0) || !(den > 0)) return NaN
  const k = m[3] ? (m[3].toLowerCase() === 't' ? 2 / 3 : 1.5) : 1
  return (k * num) / den
}

/** the delay time in seconds at `cps` cycles a second, or NaN when unset */
export function delaySyncSeconds(x: unknown, cps: number): number {
  const c = delaySyncCycles(x)
  return Number.isFinite(c) && cps > 0 ? c / cps : NaN
}
