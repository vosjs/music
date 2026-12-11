// The gate: everything that can be measured about a piece without ears, in one report. Loudness and true
// peak and what the render played, how clear the mix is (from the render's stems and returns), the notes,
// the arrangement beside its targets, and, with --card, the piece beside the structure of a human-made track. Every row is advice with its number: nothing blocks,
// and a clean report does not mean the piece sounds good.
//
//   tsx scripts/check.ts <piece.js> <seconds> [--card <slug>] [--all] [--genre <group>] [--noise-bed]
//                        [--set cc0|cc-by] [--no-render] [--drop id4,...] [--md] [--json]
//
// --card lays the piece beside a reference card (reference/cards/<slug>.json): the numbers producers quote,
//   or with --all every measure the card holds. A card is measured from audio and a piece from its exact
//   events, so most of those rows are two different measurements side by side, and say so.
// --genre names the stock group the clarity rows compare with: upbeat, chill, groove, cinematic or minimal
//   (with --card and no --genre, the card's own mood). --noise-bed says the genre carries a noise bed on purpose.
// --set holds the render to a sound set (a piece for a CC0 release is checked with --set cc0).
// --no-render skips the audio rows (no sounds directory needed).
// --drop leaves out the targets measured on the named corpora (stock, id4, ours, gmd, rule).
// Exits 0 whatever the rows say.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { dirname } from 'node:path'
import { ARRANGEMENT_TARGETS, checkArrangement, checkClarity, checkNotes, compareToReference, formatArrangementReport, formatClarityReport, formatNotesReport, STOCK_GROUPS, type StockGroup } from '../src/checks/index.ts'
import { renderStems, SoundSetError } from '../src/node/index.ts'
import { parseReferenceCard, PRODUCER_LABELS } from '../src/reference/cards.ts'
import { SOUND_SETS, type SoundSet } from '../src/sounds/index.ts'
import { fromCaller } from './caller.ts'

const args = process.argv.slice(2)
const VALUED = ['--card', '--set', '--drop', '--genre']
const opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined }
const [fileArg, sec] = args.filter((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]))
const set = opt('--set') as SoundSet | undefined
if (!fileArg || !sec || (set && !SOUND_SETS.includes(set))) {
  console.error('usage: tsx scripts/check.ts <piece.js> <seconds> [--card <slug>] [--all] [--genre upbeat|chill|groove|cinematic|minimal] [--noise-bed] [--set cc0|cc-by] [--no-render] [--drop id4,...] [--md] [--json]')
  process.exit(2)
}
const file = fromCaller(fileArg), seconds = Number(sec), md = args.includes('--md')
const code = readFileSync(file, 'utf8')
const drop = (opt('--drop') ?? '').split(',').filter(Boolean)

const slug = opt('--card')
const card = slug ? parseReferenceCard(JSON.parse(readFileSync(join(import.meta.dirname, '..', 'reference', 'cards', `${slug}.json`), 'utf8'))) : undefined
const asked = opt('--genre') ?? card?.mood
const genre = STOCK_GROUPS.includes(asked as StockGroup) ? (asked as StockGroup) : undefined
if (opt('--genre') && !genre) { console.error(`--genre is one of ${STOCK_GROUPS.join(', ')}`); process.exit(2) }

type Row = { item: string; measured: string; target: string; result: string; reason: string }
const audio: Row[] = []
let clarity = ''
let clarityJson: unknown
if (!args.includes('--no-render')) {
  // one full render and four more beside it: drums, bass, other, and the piece with every return shut
  const st = await renderStems(code, { seconds, sounds: set, by: 'groups', returns: true, packsDir: dirname(file) }).catch((e) => {
    if (!(e instanceof SoundSetError)) throw e
    audio.push({ item: 'sound set', measured: 'stopped', target: `only ${set} sounds`, result: 'FAIL', reason: e.message })
    return null
  })
  if (st) {
    const r = st.piece
    const p = r.provenance, m = r.master
    const say = (item: string, measured: string, target: string, ok: boolean | null, reason: string) => audio.push({ item, measured, target, result: ok === null ? 'advice' : ok ? 'PASS' : 'FAIL', reason })
    say('sounds found', r.missing.length ? r.missing.join(', ') : 'all', 'every sound the piece names', !r.missing.length && !r.failedUrls.length, r.missing.length ? 'these names play nothing: a misspelt name or a sound this engine does not have' : '')
    say('loudness before the master', `${m.lufsIn.toFixed(1)} LUFS`, '-20 to -12 LUFS', m.lufsIn >= -20 && m.lufsIn <= -12, m.lufsIn > -12 ? 'the mix arrives hot: the limiter will work on every hit' : m.lufsIn < -20 ? 'the mix arrives quiet' : '')
    say('loudness', `${m.lufs.toFixed(1)} LUFS`, 'the piece\'s own master() target, if it sets one', null, `trim ${m.trimDb.toFixed(1)} dB`)
    say('true peak', `${m.truePeak.toFixed(1)} dBTP`, '-1 dBTP or under', m.truePeak <= -0.95, '')
    say('limiting', `${m.maxGrDb.toFixed(1)} dB at most`, '3 dB or less', m.maxGrDb <= 3.05, m.maxGrDb > 3.05 ? 'the limiter is doing the mix\'s work: lower the loud parts instead' : '')
    say('licences heard', p.licenses.join(' + ') || 'synth sources only', set ? `only ${set} sounds` : 'whatever the piece names', null,
      [...p.credits.map((c) => `credit owed: ${c.sound} (${c.license})`), ...p.packs.map((x) => `from outside the engine: ${x}`)].join('; '))
    const report = checkClarity({ sampleRate: r.sampleRate, mix: r.audio, events: r.events, drums: st.stems.find((x) => x.name === 'drums')?.audio, returns: st.returns, premaster: st.premaster, genre, noiseBed: args.includes('--noise-bed') })
    clarity = formatClarityReport(report, md)
    clarityJson = report
  }
}

const notes = checkNotes(file, code, seconds)
const arr = checkArrangement(file, code, seconds, { targets: ARRANGEMENT_TARGETS.filter((t) => !drop.includes(t.source)) })
const targetsReport = formatArrangementReport(arr, md)

let cardRows: ReturnType<typeof compareToReference> | undefined
let cardHead = ''
if (card) {
  const flat: Record<string, unknown> = {}
  const labels: Record<string, string> = {}
  if (args.includes('--all')) for (const group of Object.values(card.summary)) Object.assign(flat, group)
  for (const [label, [group, name]] of Object.entries(PRODUCER_LABELS)) { flat[name] = card.summary[group][name]; labels[name] = label }
  if (card.form.ending.type) flat.ending = card.form.ending.type
  cardRows = compareToReference(arr, flat, { basis: 'audio' }).map((row) => ({ ...row, label: labels[row.item] ?? row.label }))
  cardHead = `"${card.title}" by ${card.artist} (${card.licence}), ${card.analysis.grid.bars} bars at ${Math.round(card.analysis.grid.bpm)} BPM${card.caveats.length ? `; the card carries ${card.caveats.length} caveat(s), read them` : ''}`
}


if (args.includes('--json')) {
  console.log(JSON.stringify({ file, seconds, audio, clarity: clarityJson, notes, arrangement: arr, card: cardRows && { slug, rows: cardRows } }, null, 1))
  process.exit(0)
}
const table = (rows: Row[]) => rows.map((r) => `${r.result.padEnd(6)}  ${r.item.padEnd(28)}  ${r.measured.padEnd(22)}  ${r.target.padEnd(30)}  ${r.reason}`).join('\n')
console.log(`# ${file} (${seconds} s)\n`)
console.log('Every row is advice. A piece can pass every row and still sound wrong, and nobody has listened.\n')
if (audio.length) console.log(`## The render\n\n${table(audio)}\n`)
if (clarity) console.log(`## Clarity${genre ? `, beside the ${genre} stock group` : ' (no stock group named: --genre)'}\n\n${clarity}\n`)
console.log(`## Notes\n\n${formatNotesReport(notes, md)}\n`)
console.log(`## Arrangement, beside the targets\n\n${targetsReport}\n`)
if (cardRows) {
  console.log(`## Beside the card ${slug}: ${cardHead}\n`)
  console.log('The card was measured from audio and the piece from its exact events. Copy the STRUCTURE (how long chords hold, when parts enter and leave, where the rhythm sits), never a note.\n')
  console.log(table(cardRows.map((r) => ({ item: r.label || r.item, measured: r.measured, target: r.target, result: r.result, reason: r.reason }))))
}
