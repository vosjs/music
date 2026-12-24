// A reverse swell (`swell`, a length in seconds): the note is rendered alone with its sends, reversed, and
// placed so that it ENDS on its target (`swellat`, in cycles; without one, the note's own start). The forward
// note is not played. So a swell is heard before its target, for its length, and not from where the note is
// written onwards. Notes that share a target swell as one group, for as long as the longest of them.
//
// The group and its place are read here by the engine that plays a swell and by the pictures of a piece (its
// map and its sounding events), so a swell is drawn where it sounds.

export interface SwellEvent { t: number; dur: number; value?: Record<string, any> | null }

/** a control's value as one number: a lane (a value that moves through the note) counts as where it starts */
const one = (x: any): number => (x && typeof x === 'object' && Array.isArray(x.lane) ? Number(x.lane[0]) : Number(x))

/** the length of an event's swell in seconds: 0 for a note that plays forward */
export function swellOf(e: SwellEvent): number {
  const x = e.value?.swell
  const n = x === undefined || x === null ? 0 : one(x)
  return n > 0 ? n : 0
}

/** the group a swelling note belongs to: every note with its target, or the notes that start with it on its bus */
export function swellKey(e: SwellEvent): string {
  const at = e.value?.swellat
  return at !== undefined ? `at${one(at)}` : `t${e.t.toFixed(6)}|${e.value?.orbit ?? 1}`
}

/** where a group of swelling notes lands: `t0` its earliest note, `len` its longest swell, `target` where it ends */
export function swellPlace(group: SwellEvent[], cps: number): { t0: number; len: number; target: number } {
  const t0 = Math.min(...group.map((e) => e.t))
  const len = Math.max(...group.map(swellOf))
  const at = group[0].value?.swellat
  return { t0, len, target: at !== undefined ? one(at) / cps : t0 }
}

/** For each event, when it is heard: a forward note from its start for its length; a swell for its group's
 *  length, ending on the group's target (and never before the piece starts). */
export function heardSpans(events: SwellEvent[], cps: number): { t: number; dur: number }[] {
  const groups = new Map<string, SwellEvent[]>()
  for (const e of events) {
    if (!(swellOf(e) > 0)) continue
    const k = swellKey(e)
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k)!.push(e)
  }
  const span = new Map<string, { t: number; dur: number }>()
  for (const [k, g] of groups) {
    const { len, target } = swellPlace(g, cps)
    const from = Math.max(0, target - len)
    span.set(k, { t: from, dur: Math.max(0, target - from) })
  }
  return events.map((e) => (swellOf(e) > 0 ? span.get(swellKey(e))! : { t: e.t, dur: e.dur }))
}
