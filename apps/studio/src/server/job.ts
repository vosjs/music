// One take, made in a process of its own: read the piece, render it with a stem per row of the map, run the
// checks, and write the take's folder. The server starts this file as a child for every render, so a piece
// that loops for ever or crashes takes down this process and not the studio, and a render that a newer save
// has made stale can be stopped.
//
// This process RUNS the piece's code (a piece is JavaScript; see SECURITY.md at the root of the repository).
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as acorn from 'acorn'
import { checkArrangement, checkClarity, checkNotes } from '@vosjs/music/checks'
import { encodeWav24 } from '@vosjs/music/master'
import { pieceForm, planStems, renderStems, SoundSetError, type RenderStemsResult } from '@vosjs/music/node'
import { evaluate, noteToMidi } from '@vosjs/music/pattern'
import { buildView, type MapPart } from '../shared/map.ts'
import type { CheckGroup, CheckResult, Finding, LengthFrom, PlayedSound, RowFacts, Sounds, Statement, TakeMeta, View } from '../shared/types.ts'
import { sha256 } from './key.ts'
import { encodeWav16 } from './wav16.ts'

export interface JobInput {
  /** the piece's file name, and the project folder (a pack named by a relative path is read from it) */
  file: string
  folder: string
  code: string
  key: string
  id: string
  /** where the take is written: a folder that does not exist yet */
  out: string
  seconds: number | null
  defaultSeconds: number
  set: 'cc0' | 'cc-by' | null
  soundsDir: string | null
}

export type JobMessage =
  | { stage: 'reading' | 'checking' | 'writing' }
  | { stage: 'rendering'; done: number; total: number }
  | { landed: TakeMeta }
  | { failed: string }

const say = (m: JobMessage) => { process.send?.(m) }

/** an error a person can act on: said as it is, with no stack */
class Told extends Error {}

/** The `$:` statements of a piece in the order they are written: the line each starts and ends on. */
export function statementsOf(code: string): { line: number; to: number }[] {
  let ast: acorn.Program
  try {
    ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, locations: true })
  } catch (e) {
    const at = (e as { loc?: { line: number; column: number } }).loc
    const what = String((e as Error).message).replace(/\s*\(\d+:\d+\)$/, '')
    throw new Told(at ? `The piece does not parse. Line ${at.line}, column ${at.column + 1}: ${what}.` : `The piece does not parse: ${what}.`)
  }
  const out: { line: number; to: number }[] = []
  const visit = (node: unknown) => {
    if (!node || typeof node !== 'object') return
    const n = node as { type?: string; label?: { name: string }; loc?: acorn.SourceLocation; [k: string]: unknown }
    if (typeof n.type !== 'string') return
    if (n.type === 'LabeledStatement' && n.label?.name === '$' && n.loc) out.push({ line: n.loc.start.line, to: n.loc.end.line })
    for (const k of Object.keys(n)) {
      if (k === 'loc') continue
      const v = n[k]
      if (Array.isArray(v)) v.forEach(visit)
      else if (v && typeof v === 'object') visit(v)
    }
  }
  visit(ast)
  return out.sort((a, b) => a.line - b.line)
}

/** the first line shown as a statement: its `// part:` comment when that stands in the comment lines above it */
function labelLine(lines: string[], line: number): number {
  for (let l = line - 1; l >= 1; l--) {
    if (!/^\s*\/\//.test(lines[l - 1])) break
    if (/\/\/\s*part:\s*\S/.test(lines[l - 1])) return l
  }
  return line
}

const pitchOf = (v: Record<string, unknown>): number | undefined => {
  if (typeof v.note === 'number') return Number.isFinite(v.note) ? v.note : undefined
  if (typeof v.note === 'string') { const m = noteToMidi(v.note); return Number.isFinite(m) ? m : undefined }
  if (typeof v.freq === 'number' && v.freq > 0) return 69 + 12 * Math.log2(v.freq / 440)
  return undefined
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const stop = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`)

function checksOf(file: string, code: string, seconds: number, r: RenderStemsResult, view: View): CheckGroup[] {
  const groups: CheckGroup[] = []
  const tried = (name: string, about: string, make: () => Finding[]) => {
    try { groups.push({ name, about, findings: make() }) }
    catch (e) { groups.push({ name, about, findings: [], problem: `This check could not be run: ${stop(String((e as Error).message))}` }) }
  }
  const p = r.piece, m = p.master
  const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : 'none')
  tried('The render', 'Loudness, peak and what was found, read from the finished mix.', () => {
    const rows: Finding[] = []
    const add = (ok: boolean | null, sentence: string, target: string, note = '') => rows.push({ result: ok === null ? 'advice' : ok ? 'inside' : 'outside', sentence, target, note })
    const lost = [...p.missing, ...(p.failedUrls.length ? [`${p.failedUrls.length} sound file(s) that did not load`] : [])]
    add(!lost.length, lost.length ? `Some sounds were not found, and their events are silent: ${lost.join(', ')}.` : 'Every sound the piece names was found.', 'Every sound the piece names plays.', lost.length ? 'A name that plays nothing is misspelt, or is a sound this engine does not have.' : '')
    if (p.ignored.length) add(false, `Some settings change nothing: ${p.ignored.join(', ')}.`, 'Every setting of mix() and master() does something.', 'The name is misspelt, or is a setting this engine does not have.')
    add(m.lufsIn >= -20 && m.lufsIn <= -12, `The mix arrives at the master at ${f1(m.lufsIn)} LUFS.`, 'Between -20 and -12 LUFS.', m.lufsIn > -12 ? 'It arrives hot: the limiter will work on every hit.' : m.lufsIn < -20 ? 'It arrives quiet.' : '')
    add(null, `The finished mix is at ${f1(m.lufs)} LUFS, after a trim of ${f1(m.trimDb)} dB.`, 'The level the piece asks for with master(), if it asks.')
    add(m.truePeak <= -0.95, `Its true peak is ${f1(m.truePeak)} dBTP.`, 'At or under -1 dBTP.')
    add(m.maxGrDb <= 3.05, `The limiter takes off ${f1(m.maxGrDb)} dB at most.`, '3 dB or less.', m.maxGrDb > 3.05 ? 'The limiter is doing the work of the mix: lower the loud parts instead.' : '')
    return rows
  })
  tried('Clarity', 'How clear the mix is, measured on the render, its drums and its reverb returns.', () => {
    const drumRows = view.rows.map((row, i) => (row.role === 'drums' ? r.stems.find((s) => s.name === view.rows[i].id) : undefined)).filter((s) => s !== undefined)
    let drums: [Float32Array, Float32Array] | undefined
    if (drumRows.length) {
      const n = p.audio[0].length
      drums = [new Float32Array(n), new Float32Array(n)]
      for (const s of drumRows) for (let c = 0; c < 2; c++) { const from = s.audio[c], to = drums[c]; for (let i = 0; i < n; i++) to[i] += from[i] }
    }
    const report = checkClarity({ sampleRate: p.sampleRate, mix: p.audio, events: p.events, drums, returns: r.returns, premaster: r.premaster })
    return report.rows.map((x) => ({ result: x.result === 'FAIL' ? 'outside' : x.result === 'PASS' ? 'inside' : 'unmeasured', sentence: stop(`${cap(x.item)}: ${x.measured}`), target: stop(`Target: ${x.target}`), note: x.reason ? stop(cap(x.reason)) : '' }))
  })
  tried('Notes', 'The melody, the harmony and how the parts fit, read from the events.', () =>
    checkNotes(file, code, seconds).rows.map((x) => ({ result: x.result === 'FAIL' ? 'outside' : x.result === 'PASS' ? 'inside' : 'unmeasured', sentence: stop(`${cap(x.item)}: ${x.measured}`), target: stop(`Target: ${x.target}`), note: '' })))
  tried('Arrangement', 'When parts enter and leave, how long chords hold and where the rhythm sits, beside measured references.', () =>
    checkArrangement(file, code, seconds).rows.map((x) => {
      const off = /^(under|over) the bound/.test(x.reason)
      const result: CheckResult = x.result === 'FAIL' ? 'outside' : x.result === 'n/a' ? 'unmeasured' : x.result === 'advice' && off ? 'advice' : 'inside'
      return { result, sentence: stop(`${cap(x.label || x.item)}: ${x.measured}`), target: stop(`Target: ${x.target}`), note: x.reason ? stop(cap(x.reason)) : '' }
    }))
  return groups
}

function soundsOf(r: RenderStemsResult, set: string | null): Sounds {
  const prov = r.piece.provenance
  const by = new Map<string, PlayedSound>()
  for (const f of prov.files) {
    const row = by.get(f.sound) ?? { sound: f.sound, license: f.license, credit: f.credit, files: 0, changed: false }
    row.files++
    if (f.changed) row.changed = true
    by.set(f.sound, row)
  }
  const played = [...by.values()].sort((a, b) => (a.sound < b.sound ? -1 : 1))
  // CC0 1.0 and the Unlicense dedicate a sound to the public domain: both may be in a CC0 release (the engine's cc0 set)
  const cc0 = played.every((s) => (s.license === 'CC0 1.0' || s.license === 'Unlicense') && !s.changed) && !prov.packs.length
  return { cc0, set, played, packs: prov.packs, missing: r.piece.missing, synthOnly: !played.length }
}

async function run(job: JobInput): Promise<TakeMeta> {
  say({ stage: 'reading' })
  const { code } = job
  const written = statementsOf(code)
  let piece: ReturnType<typeof evaluate>
  try { piece = evaluate(code) } catch (e) { throw new Told(`The piece stopped while it was read: ${stop(String((e as Error).message))}`) }
  if (!piece.parts.length) throw new Told('The piece has no parts. A part is a statement that starts with $: and plays a pattern.')
  if (!(piece.cps > 0)) throw new Told('The piece sets a tempo of zero, so it has no bars to play.')

  // the length: what the person asked for, else the piece's own form, else the default cut to whole bars
  const bar = 1 / piece.cps
  let seconds: number, length: LengthFrom
  const form = job.seconds === null ? pieceForm(code) : null
  if (job.seconds !== null) { seconds = job.seconds; length = 'flag' }
  else if (form && form.seconds <= 600) { seconds = form.seconds; length = 'form' }
  else { seconds = Math.max(1, Math.floor(job.defaultSeconds / bar + 1e-9)) * bar; length = 'default' }

  // the rows of the map, and a stem for each
  const plan = planStems(code, seconds, 'parts')
  const lines = code.split('\n')
  const byLine = new Map(written.map((w) => [w.line, w]))
  const parts: MapPart[] = plan.parts.map((p) => {
    const info = piece.partInfo[p.index]
    const to = byLine.get(p.line)?.to ?? p.line
    const statement: Statement = { part: p.index, from: labelLine(lines, p.line), line: p.line, to }
    return { label: info?.label, name: p.name, role: p.role, ...(p.seat && { seat: p.seat }), statement }
  })
  const partOf = piece.eventParts(seconds)
  const view = buildView({ events: plan.events, partOf, parts, cps: piece.cps, seconds, pitchOf, layout: piece.layout })
  const rowOfPart = new Map<number, string>()
  view.rows.forEach((row) => row.statements.forEach((s) => rowOfPart.set(s.part, row.id)))

  say({ stage: 'rendering', done: 0, total: view.rows.filter((r) => r.events > 0).length + 2 })
  let r: RenderStemsResult
  try {
    r = await renderStems(code, {
      seconds, by: (p) => rowOfPart.get(p.index), returns: true, sounds: job.set ?? undefined, soundsDir: job.soundsDir ?? undefined, packsDir: job.folder,
      onRender: (done, total) => say({ stage: 'rendering', done, total }),
    })
  } catch (e) {
    if (e instanceof SoundSetError) throw new Told(`The render is held to the ${job.set} sound set and stopped: ${stop(e.message)}`)
    throw new Told(`The render stopped: ${stop(String((e as Error).message).split('\n')[0])}`)
  }

  say({ stage: 'checking' })
  const p = r.piece, m = p.master
  const top = Math.max(-Infinity, ...r.stems.map((s) => s.peakDb))
  // back at the mix's level, less what the limiter was holding down beyond a decibel: a sum that cannot clip
  const playDb = m.trimDb - Math.max(0, m.maxGrDb - 0.9)
  const fileDb = Number.isFinite(top) ? Math.min(playDb, -0.1 - top) : playDb
  for (const row of view.rows) {
    const stem = r.stems.find((s) => s.name === row.id)
    if (stem && Number.isFinite(stem.peakDb)) { row.stem = `stems/${row.id}.wav`; row.peakDb = stem.peakDb }
  }
  const checks = checksOf(job.file, code, seconds, r, view)
  const sounds = soundsOf(r, job.set)

  say({ stage: 'writing' })
  const facts: RowFacts[] = view.rows.map((row) => {
    const mine = plan.events.filter((_, k) => rowOfPart.get(partOf[k]) === row.id)
    const tick = (x: number) => Math.round(x * piece.cps * 1920)
    const notes = mine.map((e) => { const v = e.value ?? {}; return [tick(e.t), tick(e.dur), v.s ?? '', v.note ?? v.freq ?? '', v.n ?? ''] })
    const sound = mine.map((e) => [tick(e.t), tick(e.dur), e.value])
    return { name: row.name, events: mine.length, notes: sha256(JSON.stringify(notes)).slice(0, 16), sound: sha256(JSON.stringify(sound)).slice(0, 16) }
  })
  const meta: TakeMeta = {
    id: job.id, piece: job.file, key: job.key, codeSha: sha256(code), madeAt: new Date().toISOString(),
    seconds, bars: view.bars, bpm: view.bpm, length, events: plan.events.length, rows: facts,
    mix: sha256(JSON.stringify(piece.automation(seconds) ?? null)).slice(0, 16), lines: lines.length,
    loudness: { lufs: m.lufs, truePeak: m.truePeak, limiterDb: m.maxGrDb },
    stems: { fileDb, playDb, residualDb: Number.isFinite(r.residualDb) ? r.residualDb : null },
    cc0: sounds.cc0, engine: `${p.provenance.engine.name} ${p.provenance.engine.version}`, renderMs: r.ms,
  }
  const tmp = `${job.out}.writing-${process.pid}`
  rmSync(tmp, { recursive: true, force: true })
  mkdirSync(join(tmp, 'stems'), { recursive: true })
  const json = (name: string, value: unknown) => writeFileSync(join(tmp, name), JSON.stringify(value) + '\n')
  writeFileSync(join(tmp, 'piece.js'), code)
  writeFileSync(join(tmp, 'mix.wav'), encodeWav24(p.audio, p.sampleRate))
  const g = 10 ** (fileDb / 20)
  for (const row of view.rows) {
    const stem = r.stems.find((s) => s.name === row.id)
    if (row.stem && stem) writeFileSync(join(tmp, row.stem), encodeWav16(stem.audio, p.sampleRate, g))
  }
  // the events exactly as the engine gave them, each with the part and the row it belongs to
  json('events.json', { cps: piece.cps, seconds, events: plan.events, parts: partOf, rows: plan.events.map((_, k) => rowOfPart.get(partOf[k]) ?? null) })
  json('view.json', view)
  json('checks.json', checks)
  json('sounds.json', sounds)
  writeFileSync(join(tmp, 'provenance.json'), JSON.stringify(p.provenance, null, 2) + '\n')
  writeFileSync(join(tmp, 'take.json'), JSON.stringify(meta, null, 2) + '\n')
  rmSync(job.out, { recursive: true, force: true })
  renameSync(tmp, job.out)
  return meta
}

// started by the server: one message in (the job), messages out as it goes, then it ends
if (process.send) {
  process.once('message', (job: JobInput) => {
    run(job).then(
      (landed) => { say({ landed }); process.exit(0) },
      (e: unknown) => {
        say({ failed: e instanceof Told ? e.message : `The take could not be made: ${stop(String((e as Error)?.message ?? e).split('\n')[0])}` })
        process.exit(1)
      },
    )
  })
}
