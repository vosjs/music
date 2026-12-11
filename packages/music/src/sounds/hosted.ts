// Where the sound set is published. The audio is not in git: every file sounds/files.json lists is served
// at <base>/sounds/<set version>/<path>, never changed once published (a changed file is a new set version
// under its own prefix), with the licence and credit lists and the manifests beside them.
import { SOUNDS_VERSION, soundFile } from './files.ts'

/** the public address of the sound set */
export const SOUNDS_HOST = 'https://sounds.vos.so'

/** the lists that travel with the sounds (sounds/LICENSES.md and sounds/CREDITS.md in this repository): every
 *  source and licence, and the credits the credited sounds require */
export const SOUND_RECORDS: readonly string[] = ['LICENSES.md', 'CREDITS.md']

/** a path as files.json writes one: plain segments, no `..`, nothing absolute */
export const isSoundPath = (path: string): boolean =>
  /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(path) && !path.split('/').some((s) => s === '..' || s === '.')

/** the address of one file of this set. Throws on a path the set does not list (a record is listed by SOUND_RECORDS). */
export function hostedSoundUrl(path: string, base: string = SOUNDS_HOST): string {
  if (!isSoundPath(path)) throw new Error(`not a sound path: ${path}`)
  if (!soundFile(path) && !SOUND_RECORDS.includes(path)) throw new Error(`the sound set ${SOUNDS_VERSION} lists no file ${path}`)
  return `${base.replace(/\/+$/, '')}/sounds/${SOUNDS_VERSION}/${path}`
}
