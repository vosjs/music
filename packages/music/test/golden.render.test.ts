// Renders held to their goldens (test/golden/*.json): the same code, sounds and engine must give the same
// audio. A golden moves only on purpose: UPDATE_GOLDEN=1 rewrites them, and the diff is reviewed by ear.
//
// Needs a browser and the sounds directory ($VOS_MUSIC_SOUNDS); without the sounds the file is skipped.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { launchBrowser, renderPiece } from '../src/node/index.ts'
import { differences, fingerprint, type Fingerprint } from './golden/fingerprint.ts'

const HERE = import.meta.dirname
/** the pieces and how long each is rendered */
const PIECES: [name: string, file: string, seconds: number, sounds: 'cc0' | 'cc-by'][] = [
  ['x8-cinematic-hope', 'golden/pieces/x8-cinematic-hope.js', 50, 'cc0'],
  ['x8-disco-funk', 'golden/pieces/x8-disco-funk.js', 48, 'cc0'],
  ['x6-cinematic-piano', 'golden/pieces/x6-cinematic-piano.js', 50, 'cc0'],
  ['x6-nu-disco', 'golden/pieces/x6-nu-disco.js', 50, 'cc0'],
  // written for the base notation alone (no mix(), master() or source models); they name sounds that need a credit
  ['x3-brand-cinematic', 'oracle/x3-brand-cinematic-take-1.js', 40, 'cc-by'],
  ['x4-explainer-vo', 'oracle/x4-explainer-vo-take-1.js', 40, 'cc-by'],
]
const sounds = process.env.VOS_MUSIC_SOUNDS
const update = process.env.UPDATE_GOLDEN === '1'

describe.skipIf(!sounds)('goldens', () => {
  let browser: Browser
  beforeAll(async () => { browser = await launchBrowser() })
  afterAll(async () => { await browser?.close() })

  // every piece is started together, each a page of its own in the one browser; a test awaits its own
  const renders = new Map<string, ReturnType<typeof renderPiece>>()
  beforeAll(() => {
    for (const [name, file, seconds, sounds] of PIECES) {
      const p = renderPiece(readFileSync(join(HERE, file), 'utf8'), { seconds, sounds, browser })
      p.catch(() => {}) // a render that fails fails the test that awaits it, not the run
      renders.set(name, p)
    }
  })

  for (const [name, , , sounds] of PIECES) {
    test(name, async () => {
      const r = await renders.get(name)!
      expect(r.missing, 'sounds no file answers to').toEqual([])
      expect(r.failedUrls, 'sound files that did not load').toEqual([])
      const got = fingerprint(r.audio, r.sampleRate, r.events.length, r.provenance.files.map((f) => f.file))
      if (sounds === 'cc0') expect(r.provenance.licenses).toEqual(['CC0 1.0'])
      const path = join(HERE, 'golden', `${name}.json`)
      if (update || !existsSync(path)) {
        if (!update) throw new Error(`no golden for ${name}: run with UPDATE_GOLDEN=1`)
        writeFileSync(path, JSON.stringify({ ...got, browser: r.provenance.browser }) + '\n')
        return
      }
      const want = JSON.parse(readFileSync(path, 'utf8')) as Fingerprint
      expect(differences(got, want)).toEqual([])
    })
  }
})
