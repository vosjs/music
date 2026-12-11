// The project: a folder of pieces, watched. Every `*.js` file at its top is a piece. When one appears or
// changes, its code is hashed; a take with that key is looked up, and when there is none the piece is
// rendered in a child process (job.ts). One render runs at a time, since a render uses every core it gets.
import { fork, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, watch, type FSWatcher } from 'node:fs'
import { basename, join } from 'node:path'
import { takeChange } from '../shared/diff.ts'
import type { PieceState, PieceSummary, Project, TakeMeta } from '../shared/types.ts'
import type { JobInput, JobMessage } from './job.ts'
import { takeId, takeKey } from './key.ts'
import { Store } from './store.ts'

export interface Settings {
  /** the length asked for with --seconds, or null */
  seconds: number | null
  /** the length of a piece that does not say how long it is */
  defaultSeconds: number
  set: 'cc0' | 'cc-by' | null
  soundsDir: string | null
  /** the engine's name and version, part of every take's key */
  engine: string
}

/** a piece that does not say how long it is, and was given no --seconds, is rendered this long (whole bars) */
export const DEFAULT_SECONDS = 60
/** how long a piece may take to be read before its process is stopped */
const READ_MS = 45_000
/** how long a render may say nothing before its process is stopped */
const QUIET_MS = 300_000

interface Piece {
  file: string
  /** what the file held when it was last read: its size and time, to see a change without reading it */
  stamp: string
  key: string | null
  status: PieceState
}

const JOB = join(import.meta.dirname, 'job.ts')
/** a file that plays something: a `$:` statement at the start of a line */
const PLAYS = /^[ \t]*\$:/m

export class Room {
  readonly store: Store
  private pieces = new Map<string, Piece>()
  private queue: string[] = []
  private running: { file: string; key: string; child: ChildProcess; timer: NodeJS.Timeout } | null = null
  private listeners = new Set<() => void>()
  private watcher: FSWatcher | null = null
  private poll: NodeJS.Timeout | null = null
  private soon: NodeJS.Timeout | null = null
  private closed = false

  constructor(readonly folder: string, readonly given: string, readonly settings: Settings) {
    this.store = new Store(folder)
  }

  start() {
    this.scan()
    try { this.watcher = watch(this.folder, () => this.scanSoon()) } catch { /* the slow look below still sees changes */ }
    this.poll = setInterval(() => this.scan(), 1500)
  }

  close() {
    this.closed = true
    this.watcher?.close()
    if (this.poll) clearInterval(this.poll)
    if (this.soon) clearTimeout(this.soon)
    if (this.running) { clearTimeout(this.running.timer); this.running.child.kill('SIGTERM') }
    this.running = null
  }

  /** called whenever anything the page shows has changed */
  onChange(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  private changed() { for (const fn of this.listeners) fn() }

  private scanSoon() {
    if (this.soon) clearTimeout(this.soon)
    this.soon = setTimeout(() => this.scan(), 150)
  }

  /** Reads the folder: which pieces are there, and which of them hold code that has no take yet. */
  scan() {
    if (this.closed) return
    let names: string[]
    try {
      names = readdirSync(this.folder, { withFileTypes: true })
        .filter((d) => d.isFile() && d.name.endsWith('.js') && !d.name.startsWith('.'))
        .map((d) => d.name).sort()
    } catch { return }
    let moved = false
    for (const file of [...this.pieces.keys()]) {
      if (names.includes(file)) continue
      this.pieces.delete(file)
      this.queue = this.queue.filter((f) => f !== file)
      if (this.running?.file === file) this.stop()
      moved = true
    }
    for (const file of names) {
      let stamp: string
      try { const st = statSync(join(this.folder, file)); stamp = `${st.size}:${st.mtimeMs}` } catch { continue }
      const known = this.pieces.get(file)
      if (known && known.stamp === stamp) continue
      if (this.read(file, stamp)) moved = true
    }
    if (moved) { this.changed(); this.next() }
  }

  /** One piece's file, read again. True when what the page shows changed. */
  private read(file: string, stamp: string): boolean {
    let code: string
    try { code = readFileSync(join(this.folder, file), 'utf8') } catch { return false }
    const known = this.pieces.get(file)
    const piece: Piece = known ?? { file, stamp, key: null, status: { state: 'idle' } }
    piece.stamp = stamp
    this.pieces.set(file, piece)
    if (!PLAYS.test(code)) {
      piece.key = null
      this.drop(file)
      piece.status = { state: 'empty', words: code.trim() ? 'Nothing in this file plays yet. A part is a statement that starts with $: and plays a pattern.' : 'This file is empty.' }
      return true
    }
    const key = takeKey({ code, seconds: this.settings.seconds, defaultSeconds: this.settings.defaultSeconds, set: this.settings.set, engine: this.settings.engine })
    if (known && known.key === key && known.status.state !== 'empty') return false
    piece.key = key
    this.drop(file)
    if (this.store.find(file, key)) piece.status = { state: 'idle' }
    else { piece.status = { state: 'waiting' }; this.queue.push(file) }
    return true
  }

  /** forgets a render of this piece that is waiting or under way: its code has moved on */
  private drop(file: string) {
    this.queue = this.queue.filter((f) => f !== file)
    if (this.running?.file === file) this.stop()
  }

  private stop() {
    if (!this.running) return
    clearTimeout(this.running.timer)
    this.running.child.removeAllListeners()
    this.running.child.kill('SIGTERM')
    this.running = null
  }

  /** starts the next render, if none is running */
  private next(): void {
    if (this.closed || this.running) return
    const file = this.queue.shift()
    if (!file) return
    const piece = this.pieces.get(file)
    if (!piece?.key) return this.next()
    let code: string
    try { code = readFileSync(join(this.folder, file), 'utf8') } catch { return this.next() }
    const key = takeKey({ code, seconds: this.settings.seconds, defaultSeconds: this.settings.defaultSeconds, set: this.settings.set, engine: this.settings.engine })
    // the file moved on between the look and now: the next look queues what it holds
    if (key !== piece.key) { piece.stamp = ''; return this.next() }
    const id = takeId(key)
    mkdirSync(this.store.pieceDir(file), { recursive: true })
    const job: JobInput = { file, folder: this.folder, code, key, id, out: this.store.takeDir(file, id), seconds: this.settings.seconds, defaultSeconds: this.settings.defaultSeconds, set: this.settings.set, soundsDir: this.settings.soundsDir }
    const child = fork(JOB, [], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
    let stderr = ''
    child.stderr?.on('data', (d: Buffer) => { stderr = (stderr + d.toString()).slice(-4000) })
    const fail = (words: string) => {
      if (this.running?.child !== child) return
      this.stop()
      piece.status = { state: 'failed', words }
      this.changed()
      this.next()
    }
    const watchdog = (ms: number, words: string) => setTimeout(() => fail(words), ms)
    this.running = { file, key, child, timer: watchdog(READ_MS, `The piece was not read within ${READ_MS / 1000} seconds, so it was stopped. A loop in its code that never ends would do this.`) }
    piece.status = { state: 'rendering', stage: 'reading' }
    this.changed()
    child.on('message', (m: JobMessage) => {
      if (this.running?.child !== child) return
      if ('landed' in m) {
        clearTimeout(this.running.timer)
        this.running = null
        this.store.landed(m.landed)
        piece.status = { state: 'idle' }
        this.changed()
        this.next()
      } else if ('failed' in m) fail(m.failed)
      else {
        clearTimeout(this.running.timer)
        this.running.timer = watchdog(QUIET_MS, 'The render said nothing for five minutes, so it was stopped.')
        piece.status = m.stage === 'rendering' ? { state: 'rendering', stage: 'rendering', done: m.done, total: m.total } : { state: 'rendering', stage: m.stage }
        this.changed()
      }
    })
    child.on('exit', (code) => {
      const last = stderr.trim().split('\n').filter(Boolean).pop()
      fail(`The render's process ended before it finished${code === null ? '' : ` (exit ${code})`}${last ? `: ${last}` : '.'}`)
    })
    child.send(job)
  }

  /** what the page shows */
  snapshot(): Project {
    const pieces: PieceSummary[] = [...this.pieces.values()].sort((a, b) => (a.file < b.file ? -1 : 1)).map((p) => {
      const takes = this.store.list(p.file)
      const current = p.key ? takes.find((t) => t.key === p.key)?.id ?? null : null
      return { file: p.file, status: p.status, current, takes: takes.map((t, i) => ({ ...t, change: takeChange(takes[i + 1], t) })) }
    })
    const s = this.settings
    return { name: basename(this.folder), folder: this.given, pieces, settings: { seconds: s.seconds, defaultSeconds: s.defaultSeconds, set: s.set, sounds: Boolean(s.soundsDir ?? process.env.VOS_MUSIC_SOUNDS) } }
  }

  /** the folder of a take of a piece that is in the project now, or null */
  takeDir(piece: string, id: string): string | null {
    if (!this.pieces.has(piece) || !/^[0-9a-f]{12}$/.test(id)) return null
    const dir = this.store.takeDir(piece, id)
    return existsSync(dir) ? dir : null
  }

  take(piece: string, id: string): TakeMeta | undefined {
    return this.pieces.has(piece) ? this.store.list(piece).find((t) => t.id === id) : undefined
  }
}
