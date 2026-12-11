// What changed between a take and the take before it, in one line. Everything said here is read from the two
// takes' own facts (their events, their mix settings, their code): nothing is guessed at.
import type { TakeMeta } from './types.ts'

type Facts = Pick<TakeMeta, 'bpm' | 'bars' | 'seconds' | 'rows' | 'mix' | 'codeSha'>

const list = (names: string[]) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)
const tempo = (bpm: number) => String(Math.round(bpm * 10) / 10)
/** the most names a line spells out before it counts the rest */
const NAMED = 4
const some = (names: string[]) => (names.length > NAMED ? `${names.slice(0, NAMED - 1).join(', ')} and ${names.length - (NAMED - 1)} more` : list(names))

/** One line: tempo, bars, parts added and removed, then the parts whose notes or whose sound changed. */
export function takeChange(before: Facts | undefined, after: Facts): string {
  if (!before) return 'The first take.'
  if (before.codeSha === after.codeSha) return 'The same code, rendered again.'
  const said: string[] = []
  if (Math.abs(before.bpm - after.bpm) >= 0.05) said.push(`tempo ${tempo(before.bpm)} to ${tempo(after.bpm)} BPM`)
  if (before.bars !== after.bars) said.push(`${before.bars} to ${after.bars} bars`)
  else if (Math.abs(before.seconds - after.seconds) >= 0.05 && Math.abs(before.bpm - after.bpm) < 0.05) said.push(`${before.seconds.toFixed(1)} to ${after.seconds.toFixed(1)} s`)

  // rows are matched by name; two rows of one name are matched in the order they are written
  const left = new Map<string, Facts['rows']>()
  for (const r of before.rows) left.set(r.name, [...(left.get(r.name) ?? []), r])
  const added: string[] = [], notes: string[] = [], sound: string[] = []
  for (const r of after.rows) {
    const was = left.get(r.name)?.shift()
    if (!was) added.push(r.name)
    else if (was.notes !== r.notes) notes.push(r.name)
    else if (was.sound !== r.sound) sound.push(r.name)
  }
  const removed = [...left.values()].flat().map((r) => r.name)
  const uniq = (xs: string[]) => [...new Set(xs)]
  if (added.length) said.push(`adds ${some(uniq(added))}`)
  if (removed.length) said.push(`drops ${some(uniq(removed))}`)
  if (notes.length) said.push(`new notes in ${some(uniq(notes))}`)
  if (sound.length) said.push(`new sound on ${some(uniq(sound))}`)
  if (before.mix !== after.mix) said.push('new mix settings')
  if (!said.length) return 'The code changed and the events did not.'
  const line = said.join('; ')
  return `${line[0].toUpperCase()}${line.slice(1)}.`
}
