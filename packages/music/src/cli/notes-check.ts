// The notes of a piece, checked (src/checks/notes.ts), as a report.
import { readFileSync } from 'node:fs'
import { checkNotes, formatNotesReport, type PartRole } from '../checks/index.ts'
import { read, typed, usage, type Command } from './command.ts'

export const notesCheck: Command = {
  name: 'notes-check',
  summary: 'the notes of a piece, checked from its events: melody, harmony, interplay, repeats, the ending',
  usage: ['<piece.js> <seconds> [--parts role=label,...] [--chords "Am F C G"] [--style groove|ambient] [--md] [--json]'],
  help: `--parts   names a role for a part where the checker guesses wrong: lead=pluck,ignore=pad+riser.
--chords  the chords, one bar each, when no part plays them: "Am F C G", two in a bar as "Am,F".
--style   groove or ambient: which targets the rows are held to. Left out, it is read from the piece's
          first lines.
--md      the report as Markdown tables. --json: the report as data.

No render and no sounds directory are needed. Exits 0 whatever the checks say: the report is for reading.`,
  async run(args, at) {
    const { opt, has, positional: [fileArg, sec] } = read(args, ['--parts', '--chords', '--style'])
    const file = fileArg && typed(at, fileArg)
    if (!file || !sec) { console.error(usage(notesCheck, at)); return 2 }
    const overrides: Record<string, PartRole> = {}
    for (const kv of (opt('--parts') ?? '').split(',').filter(Boolean)) {
      const [role, labels] = kv.split('=')
      for (const label of labels.split('+')) overrides[label] = role as PartRole
    }
    const r = checkNotes(file, readFileSync(file, 'utf8'), Number(sec), { overrides, chords: opt('--chords'), style: opt('--style') })
    console.log(has('--json') ? JSON.stringify(r, null, 1) : formatNotesReport(r, has('--md')))
    return 0
  },
}
