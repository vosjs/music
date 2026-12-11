// The reference cards (reference/cards/): the measured structure of human-made CC0 tracks, for a producer to
// choose one by mood, genre and tempo.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { mayReference, parseCardIndex, parseReferenceCard, PRODUCER_LABELS } from '../reference/cards.ts'
import { packageFile, read, type Command } from './command.ts'

export const cards: Command = {
  name: 'cards',
  summary: 'the reference cards (the measured structure of CC0 tracks): list them, filter them, open one',
  usage: ['[--mood <word>] [--genre <word>] [--bpm <low>-<high>] [--test <id>] [--json]', "<slug>            the card's own facts, short; the file holds the rest"],
  help: `--mood   the cards of one mood.
--genre  matches a card's tags, its machine-made tags (a model's guess at what is heard) and its title.
--bpm    the cards whose tempo is in a range (90-110), or at one tempo.
--test   leaves out the cards whose track was an opponent in that test: such a track is never the
         reference for a piece of that test.
--json   the list, or the card, as data.

A card is a track's structure, never its notes.`,
  async run(args) {
    const DIR = packageFile('reference', 'cards')
    const { opt, has, positional: [slug] } = read(args, ['--mood', '--genre', '--bpm', '--test'])
    const fmt = (x: unknown) => (typeof x === 'number' ? String(Math.round(x * 100) / 100) : x === null || x === undefined ? '-' : String(x))

    if (slug) {
      const path = join(DIR, `${slug}.json`)
      const card = parseReferenceCard(JSON.parse(readFileSync(path, 'utf8')))
      if (has('--json')) { console.log(JSON.stringify(card, null, 1)); return 0 }
      console.log(`${card.slug}: "${card.title}" by ${card.artist} (${card.licence}), ${card.mood}, ${fmt(card.analysis.grid.bpm)} BPM, ${card.analysis.grid.bars} bars`)
      console.log(`file: ${path}`)
      if (card.opponentIn.length) console.log(`an opponent in: ${card.opponentIn.map((t) => `${t.test} (${t.brief})`).join(', ')}. Never the reference for a piece of those tests.`)
      for (const c of card.caveats) console.log(`caveat: ${c}`)
      console.log(`\nsections (bars, stems playing): ${card.form.sections.map((s) => `${s.startBar}-${s.startBar + s.bars - 1} ${s.stems.join('+') || 'nothing'}`).join(' | ')}`)
      console.log(`ending: ${card.form.ending?.type ?? '-'}`)
      console.log(`chord of each bar (a letter is a chord, never a pitch): ${card.harmony.barChords.join(' ')}`)
      console.log('\nthe numbers producers quote:')
      for (const [label, [group, name]] of Object.entries(PRODUCER_LABELS)) console.log(`  ${label.padEnd(32)} ${fmt(card.summary[group][name])}`)
      console.log('\nThe file holds the bar-by-bar levels, the moves, the 16th-slot profiles of every lane and all the measures.')
      return 0
    }

    const index = parseCardIndex(JSON.parse(readFileSync(join(DIR, 'index.json'), 'utf8')))
    const mood = opt('--mood')?.toLowerCase(), genre = opt('--genre')?.toLowerCase(), test = opt('--test')
    const [lo, hi] = (opt('--bpm') ?? '').split('-').map(Number)
    const list = index.cards.filter((c) =>
      (!mood || c.mood.toLowerCase().includes(mood))
      && (!genre || [...c.tags, ...c.machineTags, c.title, c.slug].some((t) => t.toLowerCase().includes(genre)))
      && (!opt('--bpm') || (c.gridBpm >= lo && c.gridBpm <= (hi || lo)))
      && (!test || mayReference(c, test)))
    if (has('--json')) { console.log(JSON.stringify(list, null, 1)); return 0 }
    if (!list.length) { console.log('no card matches. Moods: ' + [...new Set(index.cards.map((c) => c.mood))].sort().join(', ')); return 0 }
    console.log(`${list.length} of ${index.count} cards. A card is a track's STRUCTURE, never its notes. Open one with: cards <slug>\n`)
    console.log(['slug'.padEnd(28), 'mood'.padEnd(10), 'BPM'.padStart(5), 'bars'.padStart(4), 'ends'.padEnd(5), 'caveats', 'opponent in'.padEnd(14), 'heard as (a guess)'].join('  '))
    for (const c of list) {
      console.log([c.slug.padEnd(28), c.mood.padEnd(10), fmt(c.gridBpm).padStart(5), String(c.bars).padStart(4), (c.ending ?? '-').padEnd(5), String(c.caveats).padStart(7),
        ([...new Set(c.opponentIn.map((t) => t.test))].join(' ') || '-').padEnd(14), c.machineTags.slice(0, 4).join(', ')].join('  '))
    }
    return 0
  },
}
