// The published address of a sound file, and which paths may be asked for.
import assert from 'node:assert/strict'
import { describe, test } from 'vitest'
import { SOUNDS_VERSION, namedFiles } from './files.ts'
import { hostedSoundUrl, isSoundPath, SOUND_RECORDS, SOUNDS_HOST } from './hosted.ts'

describe('the hosted sound set', () => {
  test('a listed file is at <host>/sounds/<version>/<path>', () => {
    const path = namedFiles()[0]!
    assert.equal(hostedSoundUrl(path), `${SOUNDS_HOST}/sounds/${SOUNDS_VERSION}/${path}`)
    assert.equal(hostedSoundUrl(path, 'https://mirror.example/x/'), `https://mirror.example/x/sounds/${SOUNDS_VERSION}/${path}`)
  })

  test('every file the manifests name has a plain path', () => {
    assert.deepEqual(namedFiles().filter((p) => !isSoundPath(p)), [])
  })

  test('the records are addressed like a sound', () => {
    for (const r of SOUND_RECORDS) assert.ok(hostedSoundUrl(r).endsWith(`/sounds/${SOUNDS_VERSION}/${r}`))
  })

  test('a path that climbs, is absolute, or is not in the set is refused', () => {
    for (const p of ['../secret.wav', 'drums/../../x.wav', '/etc/passwd', 'drums//x.wav', 'drums/./x.wav', 'a b.wav', 'https://x/y.wav', ''])
      assert.equal(isSoundPath(p), false, p)
    assert.throws(() => hostedSoundUrl('../x.wav'), /not a sound path/)
    assert.throws(() => hostedSoundUrl('drums/nothing/here.wav'), /lists no file/)
  })
})
