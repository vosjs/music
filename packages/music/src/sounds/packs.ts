// Sounds from outside the engine: a piece loads a pack with samples(). A pack is a map of sound names to
// files (the JSON that sample repositories publish as strudel.json, or an object written in the piece).
// The engine plays what it is pointed at. What those sounds may be used for is between the person and the
// pack's owner: the engine records where each came from and calls its licence 'unknown'.

import type { PackRequest } from '../pattern/evaluate.ts'
export type { PackRequest }

/** one sound of a pack: files picked by n, or files by the note they were recorded at */
export type PackBank = string[] | Record<string, string>

export interface Pack {
  /** how the piece named it, for a person to read: an address, or "a map in the piece" */
  from: string
  /** where its files are: an http(s) address ending in "/", or a directory */
  base: string
  banks: Record<string, PackBank>
}

/** `github:user/repo[/branch[/path]]` as the address of its files; no branch named means `branches` in turn */
export function githubBases(from: string, branches = ['main', 'master']): string[] {
  const [user, repo, branch, ...rest] = from.slice('github:'.length).split('/').filter(Boolean)
  if (!user || !repo) throw new Error(`"${from}" does not name a repository: write github:user/repo`)
  const path = rest.length ? rest.join('/') + '/' : ''
  return (branch ? [branch] : branches).map((b) => `https://raw.githubusercontent.com/${user}/${repo}/${b}/${path}`)
}

export const isRemote = (address: string) => /^https?:\/\//.test(address)

/** a pack's map as banks. `_base`, where the map names one, is where its files are. */
export function readPackMap(json: unknown): { base?: string; banks: Record<string, PackBank> } {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('a sound pack is an object of sound names')
  const banks: Record<string, PackBank> = {}
  let base: string | undefined
  for (const [name, v] of Object.entries(json as Record<string, unknown>)) {
    if (name === '_base') { if (typeof v === 'string') base = v; continue }
    if (name.startsWith('_')) continue
    if (typeof v === 'string') banks[name] = [v]
    else if (Array.isArray(v)) { const files = v.filter((f): f is string => typeof f === 'string'); if (files.length) banks[name] = files }
    else if (v && typeof v === 'object') {
      // by note: a note may name several takes, of which the first plays
      const byNote: Record<string, string> = {}
      for (const [note, f] of Object.entries(v as Record<string, unknown>)) {
        const file = Array.isArray(f) ? f[0] : f
        if (typeof file === 'string') byNote[note] = file
      }
      if (Object.keys(byNote).length) banks[name] = byNote
    }
  }
  return { base, banks }
}
