// The producer skill's reference tools (skills/vos-compose/tools): the bar map and compare are plain Python
// and their own tests run here when the machine has a python3; what the tools' environment installs is held
// to the licence rule (no stem splitter, nothing copyleft or non-commercial by name) and to the README's table.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'vitest'

const TOOLS = join(import.meta.dirname, '../../../skills/vos-compose/tools')
const python = spawnSync('python3', ['-I', '-c', 'import sys; print(sys.version_info >= (3, 9))'], { encoding: 'utf8' })
const hasPython = python.status === 0 && python.stdout.trim() === 'True'

const pins = (file: string): Map<string, string> => {
  const out = new Map<string, string>()
  for (const line of readFileSync(join(TOOLS, file), 'utf8').split('\n')) {
    const m = /^([A-Za-z0-9_.-]+)==(\S+)$/.exec(line.trim())
    if (m) out.set(m[1].toLowerCase().replace(/_/g, '-'), m[2])
    else assert.ok(!line.trim() || line.startsWith('#'), `${file}: every package is pinned with ==, got "${line}"`)
  }
  return out
}

describe.skipIf(!existsSync(TOOLS))('skills/vos-compose/tools', () => {
  test.skipIf(!hasPython)('the bar map and the compare pass their own tests (plain Python, no packages)', () => {
    const r = spawnSync('python3', ['-I', join(TOOLS, 'test_barmap.py')], { encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stderr, /\nOK\s*$/)
  })

  test.skipIf(!hasPython)('a bar map prints from a stored table with no audio packages on the machine', () => {
    const r = spawnSync('python3', ['-I', join(TOOLS, 'reftrack.py'), 'barmap', join(TOOLS, 'fixtures/small-loop.json')], { encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stdout, /Form: NONE\./)
    const c = spawnSync('python3', ['-I', join(TOOLS, 'reftrack.py'), 'compare', join(TOOLS, 'fixtures/small-loop.json'), join(TOOLS, 'fixtures/small-song.json')], { encoding: 'utf8' })
    assert.equal(c.status, 0, c.stderr)
    assert.match(c.stdout, /Differences that matter/)
  })

  test('the environment installs no stem splitter and nothing the licence rule refuses', () => {
    const all = new Map([...pins('requirements.txt'), ...pins('constraints.txt')])
    assert.ok(all.has('basic-pitch') && all.has('librosa') && all.has('soundfile'))
    for (const refused of ['demucs', 'spleeter', 'torch', 'torchaudio', 'tensorflow', 'essentia', 'essentia-tensorflow', 'madmom', 'diffq', 'lameenc', 'openunmix', 'audio-separator'])
      assert.ok(!all.has(refused), `${refused} must not be installed by the reference tools`)
  })

  test('every package the environment pins is in the README licence table', () => {
    const readme = readFileSync(join(TOOLS, 'README.md'), 'utf8').toLowerCase().replace(/_/g, '-')
    const table = readme.slice(readme.indexOf('## licences'))
    const all = new Map([...pins('requirements.txt'), ...pins('constraints.txt')])
    const missing = [...all.keys()].filter((name) => !new RegExp(`(^|[\\s,|(])${name.replace(/[.]/g, '\\.')}([\\s,|)]|$)`, 'm').test(table))
    assert.deepEqual(missing, [])
  })

  test('the tools never name a splitter to run: the command is the user\'s', () => {
    for (const f of ['reftrack.py', 'measure.py', 'barmap.py', 'reftrack', 'setup.sh']) {
      const text = readFileSync(join(TOOLS, f), 'utf8')
      assert.ok(!/demucs|spleeter|import torch/i.test(text), `${f} names a stem splitter`)
    }
  })
})
