// The cache key of a take: a hash of the code and of everything else that decides what a render holds. The
// same key is the same take, so a piece saved twice with the same code is rendered once.
import { createHash } from 'node:crypto'

/** bumped when what a take holds on disk changes shape, so older takes are rendered again */
export const STORE_VERSION = 1

export const sha256 = (text: string | Uint8Array) => createHash('sha256').update(text).digest('hex')

export interface KeyInput {
  code: string
  /** the length a person asked for with --seconds (null: the piece's own form, else the default) */
  seconds: number | null
  /** the length used when the piece does not say and no one asked */
  defaultSeconds: number
  /** the sound set the render is held to */
  set: string | null
  /** the engine's name and version */
  engine: string
}

export function takeKey(k: KeyInput): string {
  return sha256(JSON.stringify([STORE_VERSION, sha256(k.code), k.seconds, k.defaultSeconds, k.set, k.engine]))
}

/** the id of a take: the head of its key, short enough to read and to name a folder */
export const takeId = (key: string) => key.slice(0, 12)
