// Small readings that several parts of the page share: of a take's view, of a line of code, of a time.
import type { View } from '../shared/types.ts'

/** A name for each row that holds across takes: its name, and which of the rows of that name it is. */
export function rowKeys(view: View): string[] {
  const seen = new Map<string, number>()
  return view.rows.map((r) => { const n = seen.get(r.name) ?? 0; seen.set(r.name, n + 1); return `${r.name}\n${n}` })
}

/** how long a hit is shown as sounding: a drum's event is as short as its step */
const FLASH = 0.11

/** For each part (statement), the stretches of time in which it sounds, merged and sorted: [from, to, ...]. */
export function soundingOf(view: View): Map<number, Float64Array> {
  const spans = new Map<number, [number, number][]>()
  for (const lane of view.lanes) {
    for (const m of lane.kind === 'notes' ? lane.notes : lane.hits) {
      const list = spans.get(m[4]) ?? []
      list.push([m[0], m[0] + Math.max(m[1], FLASH)])
      spans.set(m[4], list)
    }
  }
  const out = new Map<number, Float64Array>()
  for (const [part, list] of spans) {
    list.sort((a, b) => a[0] - b[0])
    const merged: number[] = []
    for (const [a, b] of list) {
      if (merged.length && a <= merged[merged.length - 1]) merged[merged.length - 1] = Math.max(merged[merged.length - 1], b)
      else merged.push(a, b)
    }
    out.set(part, Float64Array.from(merged))
  }
  return out
}

/** true when `t` is inside one of the merged stretches */
export function sounds(spans: Float64Array | undefined, t: number): boolean {
  if (!spans || !spans.length) return false
  let lo = 0, hi = spans.length / 2 - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (t < spans[mid * 2]) hi = mid - 1
    else if (t >= spans[mid * 2 + 1]) lo = mid + 1
    else return true
  }
  return false
}

/** a line as the code part and the comment after it. A `//` inside a string is not a comment. */
export function splitComment(line: string): [code: string, comment: string] {
  let quote = ''
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = '' }
    else if (c === '"' || c === "'" || c === '`') quote = c
    else if (c === '/' && line[i + 1] === '/') return [line.slice(0, i), line.slice(i)]
  }
  return [line, '']
}


const two = (n: number) => String(n).padStart(2, '0')
/** when a take was made: the time, and the day when that is not today */
export function madeAt(iso: string, now = new Date()): { time: string; day: string } {
  const d = new Date(iso)
  const time = `${two(d.getHours())}:${two(d.getMinutes())}`
  const same = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
  return { time, day: same ? '' : `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}` }
}
