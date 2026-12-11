// The takes of a project, on disk in `<folder>/.vos-music/`:
//
//   takes/<piece>/<take id>/take.json      what the take is (see TakeMeta)
//                           piece.js       the code it was made from
//                           mix.wav        the finished mix, 24-bit
//                           stems/rNN.wav  one stem per row of the map, 16-bit, before the limiter
//                           events.json    the events exactly as the engine gave them
//                           view.json      the map the page draws
//                           checks.json    the checks' findings
//                           sounds.json    what was played, and under which licence
//                           provenance.json  what made the render, as the engine writes it
//   picks.jsonl                            one line per blind comparison
//
// A take's id is the head of its key, and the key is a hash of the code and the render's settings, so the
// folder of a take is where the same code lands again: nothing is rendered twice, and nothing is overwritten.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BlindPick, TakeMeta } from '../shared/types.ts'
import { folderName } from './paths.ts'

export const STORE_DIR = '.vos-music'

export class Store {
  readonly root: string
  private takes = new Map<string, TakeMeta[]>()

  constructor(folder: string) {
    this.root = join(folder, STORE_DIR)
  }

  pieceDir(piece: string) { return join(this.root, 'takes', folderName(piece)) }
  takeDir(piece: string, id: string) { return join(this.pieceDir(piece), id) }

  /** the takes of a piece, newest first */
  list(piece: string): TakeMeta[] {
    let known = this.takes.get(piece)
    if (!known) {
      known = []
      const dir = this.pieceDir(piece)
      if (existsSync(dir)) {
        for (const id of readdirSync(dir)) {
          if (!/^[0-9a-f]{12}$/.test(id)) continue
          try {
            const meta = JSON.parse(readFileSync(join(dir, id, 'take.json'), 'utf8')) as TakeMeta
            if (meta.id === id && meta.piece === piece) known.push(meta)
          } catch { /* a folder that is not a whole take: left alone */ }
        }
      }
      known.sort(newestFirst)
      this.takes.set(piece, known)
    }
    return known
  }

  find(piece: string, key: string): TakeMeta | undefined {
    return this.list(piece).find((t) => t.key === key)
  }

  /** a take the job has just written */
  landed(meta: TakeMeta) {
    const known = this.list(meta.piece).filter((t) => t.id !== meta.id)
    known.push(meta)
    known.sort(newestFirst)
    this.takes.set(meta.piece, known)
  }

  appendPick(pick: BlindPick) {
    mkdirSync(this.root, { recursive: true })
    appendFileSync(join(this.root, 'picks.jsonl'), JSON.stringify(pick) + '\n')
  }
}

const newestFirst = (a: TakeMeta, b: TakeMeta) => (a.madeAt < b.madeAt ? 1 : a.madeAt > b.madeAt ? -1 : 0)
