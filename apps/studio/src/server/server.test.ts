// What the server answers to and what it will read: the host check, the path guard, the cache key, the stem file.
import { sep } from 'node:path'
import { describe, expect, test } from 'vitest'
import { hostAllowed, originAllowed } from './host.ts'
import { takeId, takeKey, type KeyInput } from './key.ts'
import { folderName, inside, segmentsOf } from './paths.ts'
import { encodeWav16 } from './wav16.ts'

describe('the host check', () => {
  test('its own loopback address and port, and nothing else', () => {
    expect(hostAllowed('127.0.0.1:4750', 4750)).toBe(true)
    expect(hostAllowed('localhost:4750', 4750)).toBe(true)
    expect(hostAllowed('LOCALHOST:4750', 4750)).toBe(true)
    for (const host of [undefined, '', '127.0.0.1', 'localhost', '127.0.0.1:4751', 'evil.example:4750', 'evil.example', '127.0.0.1.evil.example:4750', 'localhost.evil.example:4750', '[::1]:4750', '0.0.0.0:4750', '192.168.1.10:4750'])
      expect(hostAllowed(host, 4750), String(host)).toBe(false)
  })
  test('a write comes from the page itself, or from no page at all', () => {
    expect(originAllowed(undefined, 4750)).toBe(true)
    expect(originAllowed('http://127.0.0.1:4750', 4750)).toBe(true)
    expect(originAllowed('http://localhost:4750', 4750)).toBe(true)
    for (const origin of ['null', 'https://127.0.0.1:4750', 'http://127.0.0.1:4751', 'http://evil.example', 'http://evil.example:4750']) expect(originAllowed(origin, 4750), origin).toBe(false)
  })
})

describe('the path guard', () => {
  test('a path is its decoded segments', () => {
    expect(segmentsOf('/')).toEqual([])
    expect(segmentsOf('/api/take/my%20piece.js/0123456789ab/view.json?x=1')).toEqual(['api', 'take', 'my piece.js', '0123456789ab', 'view.json'])
  })
  test('a path that climbs, hides a slash or is not a path is refused', () => {
    for (const url of ['/..', '/../etc/passwd', '/a/../b', '/a/./b', '/a//b', '/a/', '/%2e%2e/x', '/a/..%2Fb', '/a/b%2F..%2F..%2Fc', '/a/%5C..%5Cb', '/a/b%00', '/%E0%A4%A', 'relative', 'http://x/y'])
      expect(segmentsOf(url), url).toBeNull()
  })
  test('a file is inside its folder or it is nothing', () => {
    const root = `${sep}srv${sep}project`
    expect(inside(root, ['takes', 'a.js', 'mix.wav'])).toBe(`${root}${sep}takes${sep}a.js${sep}mix.wav`)
    for (const segments of [[], ['..'], ['a', '..', '..', 'b'], ['a/../../b'], ['a\\..\\b'], ['.'], ['']]) expect(inside(root, segments), JSON.stringify(segments)).toBeNull()
  })
  test('a piece names one folder, whatever its file is called', () => {
    expect(folderName('piece.js')).toBe('piece.js')
    expect(folderName('my piece (2).js')).toBe('my_piece_2_.js')
    expect(folderName('..')).toBe('_')
    expect(folderName('.hidden.js')).toBe('_hidden.js')
  })
})

describe('the cache key', () => {
  const base: KeyInput = { code: 'setcpm(30)\n$: s("bd")', seconds: null, defaultSeconds: 60, set: null, engine: '@vosjs/music 0.0.0' }
  test('the same code under the same settings is the same take', () => {
    expect(takeKey(base)).toBe(takeKey({ ...base }))
    expect(takeKey(base)).toMatch(/^[0-9a-f]{64}$/)
    expect(takeId(takeKey(base))).toMatch(/^[0-9a-f]{12}$/)
  })
  test('anything that decides the render makes another take', () => {
    const keys = [base, { ...base, code: `${base.code}\n` }, { ...base, seconds: 30 }, { ...base, defaultSeconds: 45 }, { ...base, set: 'cc0' }, { ...base, engine: '@vosjs/music 0.0.1' }].map(takeKey)
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('a stem file', () => {
  test('16-bit stereo PCM with its header, at the gain asked for', () => {
    const wav = encodeWav16([Float32Array.from([0, 0.5, -1, 2]), Float32Array.from([0.25, 0, 1, -2])], 48000, 0.5)
    const view = new DataView(wav.buffer)
    expect(String.fromCharCode(...wav.slice(0, 4), ...wav.slice(8, 12))).toBe('RIFFWAVE')
    expect([view.getUint16(22, true), view.getUint32(24, true), view.getUint16(34, true), view.getUint32(40, true)]).toEqual([2, 48000, 16, 16])
    expect(wav.length).toBe(44 + 16)
    const samples = Array.from({ length: 8 }, (_, i) => view.getInt16(44 + i * 2, true))
    expect(samples).toEqual([0, 4096, 8192, 0, -16383, 16384, 32767, -32767])
  })
})
