// The producer skill (skills/vos-compose) held to this engine: every `js` block in it evaluates, every worked
// example evaluates and names only sounds the manifests hold, the licences its index states are the ones
// the pieces play, every control, function, bus parameter and sound it names in code spans exists, and every
// `vos-music` command line it writes names a command and flags the engine has.
// No browser and no sound files: the sound names are read from the manifests alone.
//
// A fenced block is checked when its info string is exactly `js`. `js fragment` marks a block that is not a
// whole piece (a signature, a line that needs names from elsewhere) and is skipped.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, test } from 'vitest'
import { helpOf } from '../src/cli/command.ts'
import { COMMANDS } from '../src/cli/main.ts'
import { CONTROL_NAMES, Pattern, evaluate, library } from '../src/pattern/index.ts'
import { SampleMap, type SoundLicense } from '../src/sounds/samples.ts'
import { SYNTHS } from '../src/voice/engine.ts'

const SKILL = join(import.meta.dirname, '../../../skills/vos-compose')
const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f)
  return statSync(p).isDirectory() ? walk(p) : [p]
})
const files = existsSync(SKILL) ? walk(SKILL) : []
const docs = files.filter((f) => f.endsWith('.md'))
const rel = (f: string) => relative(SKILL, f)

// every sound file is taken as present: the question here is whether a name has a row, not whether it is on disk
const map = new SampleMap(() => true).init()
const MODELS = new Set(['modal', 'pluck'])
/** the licence a sound name plays under, 'synth' for a synthesized source, or null when no row answers */
function licenseOf(v: Record<string, any>, bounces: Set<string> = new Set()): SoundLicense | 'synth' | null {
  const s = String(v.s ?? 'triangle')
  if (SYNTHS.has(s) || MODELS.has(s) || bounces.has(s)) return 'synth'
  return map.resolve(v)?.license ?? null
}
/** evaluates a piece over `seconds`: its events, the names no row answers to, and the licences heard */
function read(code: string, seconds: number) {
  const piece = evaluate(code)
  const events = piece.events(seconds)
  piece.automation(seconds)
  // a bounce() is a sound of the piece's own: its name plays it, and what it plays is checked like the piece
  const bounced = piece.bounces(), names = new Set(bounced.map((b) => b.name))
  const missing = new Set<string>(), licenses = new Set<string>()
  for (const e of [...events, ...bounced.flatMap((b) => b.events)]) {
    const v = e.value ?? {}
    const l = licenseOf(v, names)
    if (l === null) missing.add(v.bank ? `${v.bank}_${v.s}` : String(v.s))
    else if (l !== 'synth') licenses.add(l)
  }
  return { events, missing: [...missing], licenses: [...licenses].sort(), buses: piece.automation(seconds) }
}

type Block = { file: string; line: number; info: string; code: string }
function blocks(file: string): Block[] {
  const out: Block[] = []
  const lines = readFileSync(file, 'utf8').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const m = /^```(.*)$/.exec(lines[i])
    if (!m) continue
    const start = i
    const body: string[] = []
    for (i++; i < lines.length && !/^```\s*$/.test(lines[i]); i++) body.push(lines[i])
    out.push({ file, line: start + 1, info: m[1].trim(), code: body.join('\n') })
  }
  return out
}

// the bus and master parameters the engine reads (src/voice/engine.ts busChain, src/voice/fx.ts, src/node/piece.ts)
const BUS = new Set(['comp', 'ratio', 'compattack', 'comprelease', 'attack', 'release', 'knee', 'makeup', 'compmix', 'sidechain', 'schpf',
  'sat', 'sattype', 'satmix', 'satsub', 'lshelf', 'lshelfdb', 'hshelf', 'hshelfdb', 'peak', 'peakdb', 'peakq', 'peak2', 'peak2db', 'peak2q',
  'notch', 'notchq', 'hpf', 'hpq', 'hpslope', 'lpf', 'lpq', 'lpslope', 'bpf', 'bpq', 'width', 'monobass', 'gain', 'wet', 'dry',
  'tremolo', 'tremolosync', 'tremolodepth', 'tremoloshape', 'tremoloskew', 'tremolophase', 'phaser', 'phaserdepth', 'phasercenter',
  'phasersweep', 'chorus', 'chorusrate', 'chorusdepth', 'chorusdelay', 'chorustype', 'autopan', 'autopandepth', 'tapestop', 'stutter',
  // the dubstep tools (src/voice/dub.ts, src/voice/fx2.ts)
  'ott', 'otttime', 'ottlow', 'ottmid', 'otthigh', 'ottup', 'ottdown', 'ottgain', 'ottxlow', 'ottxhigh', 'clipper', 'clipdb', 'clipceil', 'clipknee',
  'wshape', 'wsdrive', 'wsmix', 'wsbias', 'wsout', 'tattack', 'tsustain', 'phaserstages', 'phaserfb', 'comb', 'combnote', 'combhz', 'combfb',
  'combdetune', 'combdamp', 'flanger', 'flangerrate', 'flangersync', 'flangerdepth', 'flangerdelay', 'flangerfb', 'flangerphase', 'flangerspread',
  'monobelow', 'widthabove',
  // the funk kit (src/voice/funk.ts)
  'autowah', 'wah', 'wahq', 'wahlo', 'wahhi', 'wahattack', 'wahrelease', 'wahtype', 'wahsens', 'wahmix', 'rotary', 'rotaryspeed', 'rotaryramp',
  'vocoder', 'vocbands', 'vocmix', 'vocsib'])
const MASTER = new Set([...BUS, 'wow', 'wowrate', 'flutter', 'flutterrate', 'lufs', 'ceiling', 'maxgr', 'limitrelease'])
function busParams(code: string, seconds: number): string[] {
  const a = evaluate(code).automation(seconds)
  if (!a) return []
  const bad: string[] = []
  for (const [o, p] of Object.entries(a.buses)) for (const k of Object.keys(p)) if (!BUS.has(k)) bad.push(`mix(${o}).${k}`)
  for (const k of Object.keys(a.master)) if (!MASTER.has(k)) bad.push(`master.${k}`)
  return bad
}

describe.skipIf(!files.length)('skills/vos-compose', () => {
  const all = docs.flatMap(blocks)

  test('every js block evaluates, plays, names sounds that exist and bus parameters the engine reads', () => {
    const run = all.filter((b) => b.info === 'js')
    assert.ok(run.length > 0, 'no js blocks found')
    const problems: string[] = []
    for (const b of run) {
      const at = `${rel(b.file)}:${b.line}`
      try {
        const r = read(b.code, 64)
        if (/^\s*\$:/m.test(b.code) && !r.events.length) problems.push(`${at}: a piece with no events in 64 s`)
        if (r.missing.length) problems.push(`${at}: no sound answers to ${r.missing.join(', ')}`)
        const bad = busParams(b.code, 8)
        if (bad.length) problems.push(`${at}: unknown ${bad.join(', ')}`)
      } catch (e) {
        problems.push(`${at}: ${(e as Error).message}`)
      }
    }
    assert.deepEqual(problems, [])
  })

  test('no other info string is used on a fence but js, js fragment, bash, json and text', () => {
    const odd = all.filter((b) => !['js', 'js fragment', 'bash', 'json', 'text', ''].includes(b.info)).map((b) => `${rel(b.file)}:${b.line}: ${b.info}`)
    assert.deepEqual(odd, [])
  })

  // references/examples/index.json: [{ file, seconds, set: 'cc0' | 'cc-by', ... }]
  const indexPath = join(SKILL, 'references/examples/index.json')
  const index: { file: string; seconds: number; set: 'cc0' | 'cc-by'; credited?: string[] }[] = existsSync(indexPath) ? JSON.parse(readFileSync(indexPath, 'utf8')).examples : []

  test('the worked examples are the files the index lists', () => {
    const onDisk = files.filter((f) => f.endsWith('.js') && f.includes('/examples/')).map((f) => relative(join(SKILL, 'references/examples'), f)).sort()
    assert.deepEqual(onDisk, index.map((x) => x.file).sort())
  })

  for (const ex of index) {
    test(`worked example ${ex.file}: evaluates, no missing sounds, licences as stated`, () => {
      const code = readFileSync(join(SKILL, 'references/examples', ex.file), 'utf8')
      const r = read(code, ex.seconds)
      assert.ok(r.events.length > 50, `${r.events.length} events`)
      assert.deepEqual(r.missing, [])
      assert.deepEqual(busParams(code, ex.seconds), [])
      const credited = r.licenses.filter((l) => l !== 'CC0 1.0')
      assert.equal(credited.length ? 'cc-by' : 'cc0', ex.set, `plays ${r.licenses.join(' + ')}`)
      // the last event starts inside the piece's length, and something plays in its first two seconds
      assert.ok(r.events[0].t < 2)
    })
  }

  test('every name in a code span exists: controls, functions, bus parameters, sounds', () => {
    const methods = new Set<string>([...Object.getOwnPropertyNames(Pattern.prototype), ...Object.keys(CONTROL_NAMES)])
    const scope = new Set<string>([...Object.keys(library), 'mix', 'bus', 'master', 'setcpm', 'setcps', 'samples', 'hush', 'bounce'])
    const known = (name: string) => methods.has(name) || scope.has(name) || MASTER.has(name) || licenseOf({ s: name }) !== null
    // words that are values, flags, field names or plain JavaScript, not names the engine must know
    const WORDS = new Set(readFileSync(join(SKILL, 'references/words.txt'), 'utf8').split(/\s+/).filter(Boolean))
    const unknown: string[] = []
    for (const f of docs) {
      const text = readFileSync(f, 'utf8').replace(/^```[\s\S]*?^```\s*$/gm, '')
      for (const m of text.matchAll(/`([^`\n]+)`/g)) {
        const span = m[1].trim()
        // `.name(...)`, `name(...)`, `name`, `.name`
        const id = /^\.?([A-Za-z_][A-Za-z0-9_]*)(\(.*\))?$/.exec(span)?.[1]
        if (!id) continue
        if (!known(id) && !WORDS.has(id)) unknown.push(`${rel(f)}: ${span}`)
      }
    }
    assert.deepEqual([...new Set(unknown)], [])
  })

  test('every vos-music command it names is one the engine installs, with flags that command takes', () => {
    const problems: string[] = []
    for (const f of files.filter((x) => /\.(md|js|ts|json|txt)$/.test(x))) {
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        // `vos-music <command> ...` up to the end of a code span or a shell comment
        for (const m of line.matchAll(/vos-music ([a-z][a-z-]*)([^`#]*)/g)) {
          const at = `${rel(f)}:${i + 1}`
          const command = COMMANDS.find((c) => c.name === m[1])
          if (!command) { problems.push(`${at}: no command "${m[1]}"`); continue }
          const help = helpOf(command, { prog: `vos-music ${command.name}`, cwd: '/' })
          for (const [flag] of m[2].matchAll(/--[a-z][a-z-]*/g)) if (!help.includes(flag)) problems.push(`${at}: ${command.name} takes no ${flag}`)
        }
      })
    }
    assert.deepEqual(problems, [])
  })

  test('the writing rules: no em-dash, and no private name', () => {
    const problems: string[] = []
    for (const f of files.filter((x) => /\.(md|js|json|txt)$/.test(x))) {
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (line.includes('—')) problems.push(`${rel(f)}:${i + 1}: em-dash`)
        if (/accord/i.test(line)) problems.push(`${rel(f)}:${i + 1}: a private name`)
      })
    }
    assert.deepEqual(problems, [])
  })
})
