// What the page asks the studio's server for. Every address is the page's own origin.
import type { BlindPick, CheckGroup, Project, Sounds, TakeSummary, View } from '../shared/types.ts'

export const takeUrl = (piece: string, id: string, file: string) => `/api/take/${encodeURIComponent(piece)}/${id}/${file}`

/** The project now, and again whenever it changes. Returns how to stop listening. */
export function watchProject(on: (p: Project) => void, live: (connected: boolean) => void): () => void {
  const source = new EventSource('/api/events')
  source.onmessage = (e) => { live(true); on(JSON.parse(e.data as string) as Project) }
  source.onerror = () => live(false)
  return () => source.close()
}

/** everything the page shows of one take, apart from its audio */
export interface TakeData { take: TakeSummary; view: View; checks: CheckGroup[]; sounds: Sounds; code: string }

const loaded = new Map<string, Promise<TakeData>>()
/** A take never changes once written, so one that has been read is kept. */
export function loadTake(take: TakeSummary): Promise<TakeData> {
  const key = `${take.piece}\n${take.id}`
  let p = loaded.get(key)
  if (!p) {
    const get = async (file: string) => {
      const res = await fetch(takeUrl(take.piece, take.id, file))
      if (!res.ok) throw new Error(`The take's ${file} could not be read (${res.status}).`)
      return res
    }
    p = Promise.all([get('view.json'), get('checks.json'), get('sounds.json'), get('piece.js')]).then(async ([view, checks, sounds, code]) => ({
      take, view: (await view.json()) as View, checks: (await checks.json()) as CheckGroup[], sounds: (await sounds.json()) as Sounds, code: await code.text(),
    }))
    p.catch(() => loaded.delete(key))
    loaded.set(key, p)
  }
  return p.then((d) => ({ ...d, take }))
}

export async function keepPick(pick: Omit<BlindPick, 'at'>): Promise<boolean> {
  try {
    const res = await fetch('/api/picks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pick) })
    return res.ok
  } catch { return false }
}
