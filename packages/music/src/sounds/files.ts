// Every sound file the manifests name, with its SHA-256 and size (sounds/files.json, written by
// scripts/hash-sounds.ts). A render checks each file it plays against this list, so a render made with
// other bytes under the same name says so instead of passing as the same sound.
import drumKitsJson from '../../sounds/drum-kits.json' with { type: 'json' }
import filesJson from '../../sounds/files.json' with { type: 'json' }
import instrumentsJson from '../../sounds/instruments.json' with { type: 'json' }
import racksJson from '../../sounds/racks.json' with { type: 'json' }
import soundsJson from '../../sounds/sounds.json' with { type: 'json' }

/** keys whose strings say where a sound came from, not which file plays */
const NOT_FILES = new Set(['from', 'url', 'source', 'credit', 'credits', 'description'])

/** every file path the four manifests name, sorted */
export function namedFiles(): string[] {
  const out = new Set<string>()
  const walk = (x: unknown) => {
    if (typeof x === 'string') { if (/\.(wav|flac|mp3|ogg)$/.test(x) && !/^https?:/.test(x)) out.add(x) }
    else if (Array.isArray(x)) x.forEach(walk)
    else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) if (!NOT_FILES.has(k)) walk(v)
  }
  for (const m of [racksJson, instrumentsJson, drumKitsJson, soundsJson]) walk(m)
  return [...out].sort()
}

export interface SoundFile { sha256: string; bytes: number }
const files = (filesJson as unknown as { version: string; files: Record<string, [string, number]> })

/** the version of the sound set: a hash over every file's name and hash, so it moves when any file does */
export const SOUNDS_VERSION: string = files.version
export const soundFile = (path: string): SoundFile | undefined => {
  const f = files.files[path]
  return f ? { sha256: f[0], bytes: f[1] } : undefined
}
export const soundFileCount = () => Object.keys(files.files).length
