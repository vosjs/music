// Which reference tracks may be fetched, and where they may be kept.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'vitest'
import { fetchVerdict, isInside, isSlug, referenceHome, trackRecord } from './fetch.ts'

const card = (slug: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../../reference/cards', `${slug}.json`), 'utf8')) as Record<string, unknown>

describe('fetching a reference track', () => {
  test('a CC0 card is fetched from its own address, under its own name', () => {
    const v = fetchVerdict('end-credits', card('end-credits'))
    assert.ok(v.ok)
    assert.equal(v.url, 'https://assets.vos.so/music/end-credits.mp3')
    assert.equal(v.file, 'end-credits.mp3')
  })

  test('a card under any other licence is refused, and the refusal names the licence', () => {
    for (const licence of ['CC BY 4.0', 'Unminus License', 'CC BY-NC 4.0', undefined, 'cc0']) {
      const v = fetchVerdict('end-credits', { ...card('end-credits'), licence })
      assert.ok(!v.ok)
      assert.match(v.reason, /not CC0/)
      if (licence) assert.ok(v.reason.includes(licence))
    }
  })

  test('a name with no card is refused: only a card\'s track is fetched', () => {
    const v = fetchVerdict('some-other-song', undefined)
    assert.ok(!v.ok)
    assert.match(v.reason, /no card named some-other-song/)
  })

  test('a name that could leave the folder is refused before anything is read', () => {
    for (const slug of ['../end-credits', 'end credits', 'End-Credits', 'a/b', '', '.', 'a--b']) {
      assert.equal(isSlug(slug), false, slug)
      assert.ok(!fetchVerdict(slug, card('end-credits')).ok)
    }
  })

  test('a card that describes another track, or names no https audio file, is refused', () => {
    assert.ok(!fetchVerdict('plucky', card('end-credits')).ok)
    for (const sourceUrl of ['http://assets.vos.so/music/end-credits.mp3', 'https://assets.vos.so/music/end-credits', 'file:///tmp/end-credits.mp3', 'not an address']) {
      const v = fetchVerdict('end-credits', { ...card('end-credits'), sourceUrl })
      assert.ok(!v.ok, sourceUrl)
    }
  })

  test('a card that fails its own check is refused: its licence line cannot be trusted', () => {
    const broken = { ...card('end-credits'), form: undefined }
    const v = fetchVerdict('end-credits', broken)
    assert.ok(!v.ok)
    assert.match(v.reason, /does not hold up/)
  })

  test('the record kept beside the audio carries the licence, the bytes\' hash and the card\'s grid', () => {
    const v = fetchVerdict('bring-on-the-fever', card('bring-on-the-fever'))
    assert.ok(v.ok)
    const r = trackRecord(v.card, v.file, 721135, 'ab'.repeat(32))
    assert.equal(r.licence, 'CC0')
    assert.equal(r.file, 'bring-on-the-fever.mp3')
    assert.equal(r.grid.bars, 16)
    assert.ok(Math.abs(r.grid.barSeconds - 240 / r.grid.bpm) < 0.001)
    assert.equal(r.sha256.length, 64)
  })
})

describe('where reference audio is kept', () => {
  test('the folder is $VOS_MUSIC_REFERENCE, else one in the home folder', () => {
    assert.equal(referenceHome({}, '/home/a'), join('/home/a', 'vos-music-reference'))
    assert.equal(referenceHome({ VOS_MUSIC_REFERENCE: '/data/ref' }, '/home/a'), '/data/ref')
    assert.equal(referenceHome({ VOS_MUSIC_REFERENCE: '~/ref' }, '/home/a'), join('/home/a', 'ref'))
  })

  test('a folder inside the repository is told from one outside it', () => {
    assert.equal(isInside('/work/music', '/work/music'), true)
    assert.equal(isInside('/work/music/out/ref', '/work/music'), true)
    assert.equal(isInside('/work/music/../music/ref', '/work/music'), true)
    assert.equal(isInside('/work/music-ref', '/work/music'), false)
    assert.equal(isInside('/work', '/work/music'), false)
    assert.equal(isInside('/home/a/vos-music-reference', '/work/music'), false)
  })
})
