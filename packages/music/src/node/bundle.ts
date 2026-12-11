// The voice engine as one script for the render page.
//
// A built package ships it (dist/voice-page.js, written by the build). Run from source, it is bundled on
// first use into the cache directory. Both go through esbuild with the SAME options, and those options are
// part of the sound: the worklets hand their own source text to the audio thread, so a minifier or
// `keepNames` would change what runs there.
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** esbuild options of the page bundle (the build reads them too) */
export const PAGE_BUNDLE = { bundle: true, format: 'iife', target: 'chrome120', logLevel: 'error' } as const

const here = dirname(fileURLToPath(import.meta.url))

/** where scratch files go: $VOS_MUSIC_CACHE, else a folder in the system's temporary directory */
export const cacheDir = () => process.env.VOS_MUSIC_CACHE ?? join(tmpdir(), 'vos-music')

let bundled: Promise<string> | null = null
/** the path of the page bundle, building it once per process when running from source */
export function voiceBundle(): Promise<string> {
  bundled ??= (async () => {
    // built: dist/voice-page.js, and this code is in dist/ or one folder under it (the build decides)
    for (const shipped of [join(here, 'voice-page.js'), join(here, '..', 'voice-page.js')]) if (existsSync(shipped)) return shipped
    const entry = join(here, '..', 'voice', 'browser.ts')
    if (!existsSync(entry)) throw new Error(`the render page bundle is missing beside ${here}`)
    // one file per process: two renders from a tree being edited must not overwrite each other's bundle
    const out = join(cacheDir(), `voice-page.${process.pid}.js`)
    mkdirSync(cacheDir(), { recursive: true })
    const { build } = await import('esbuild')
    await build({ ...PAGE_BUNDLE, entryPoints: [entry], outfile: out })
    process.on('exit', () => { try { rmSync(out) } catch {} })
    return out
  })()
  return bundled
}
