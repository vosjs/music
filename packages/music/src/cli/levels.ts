// The level of a render over time, as rows of text: the mix and, where it was rendered with stems, each stem.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { formatLevels, levelsOf, type LevelTrack } from '../checks/levels.ts'
import { readWav } from '../node/measure.ts'
import { read, typed, usage, type Command } from './command.ts'

export const levels: Command = {
  name: 'levels',
  summary: 'the level of a render over time as rows of text: the mix and each of its stems',
  usage: ['<out.wav> [--from <seconds>] [--to <seconds>] [--step <seconds>] [--range <dB>] [--marks <seconds>,...] [--no-stems] [--json]'],
  help: `Reads a render that is already on disk and renders nothing: the audio, the stems beside it
(<out.wav>.stems/, when it was rendered with --stems) and the bars from <out.wav>.facts.json. It prints one
row a track and one character a stretch of time, eight heights of block for the level, all rows on one scale:

       bar 1          2          3          4          |5
     drums                                             █▇▅▆ ▅██▇▆▅ █▅▆▃▅█
        fx █▇▇▆▆▅▄▂                               ▃▄▅▆▇█▇▇▇▆▆▆▆▆▆▆▆▄▁

It is a picture for a reader that cannot hear: when each part sounds, how loud it is beside the others, and
the shape of a moment, such as a swell that rises into a downbeat or a tail that rings past the end. It shows
level and nothing else: not pitch, not tone, and not whether the piece sounds good.

--from, --to  the stretch to show, in seconds (default: the whole file). A short stretch is drawn finer.
--step        seconds a column (default: the finest of 0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, ... that keeps a
              row to 120 characters).
--range       how far under the loudest column a level still shows, in dB (default 60).
--marks       moments to mark on the ruler with a |, in seconds: --marks 11.2,26.6
--no-stems    the mix alone, even when stems lie beside it.
--json        the numbers: every column of every row in dBFS (null: silence).

Exits 2 when the file cannot be read as a WAV or the stretch holds nothing.`,
  async run(args, at) {
    const { opt, has, positional: [fileArg, ...rest] } = read(args, ['--from', '--to', '--step', '--range', '--marks'])
    const num = (k: string) => { const x = opt(k); return x === undefined ? undefined : Number(x) }
    const from = num('--from'), to = num('--to'), step = num('--step'), range = num('--range')
    const marks = (opt('--marks') ?? '').split(',').filter(Boolean).map(Number)
    const bad = [from, to, step, range, ...marks].some((x) => x !== undefined && !(Number.isFinite(x) && x >= 0)) || (step !== undefined && !(step > 0)) || (range !== undefined && !(range > 0))
    if (!fileArg || rest.length || bad) { console.error(usage(levels, at)); return 2 }
    const file = typed(at, fileArg)
    const tracks: LevelTrack[] = []
    try {
      tracks.push({ name: 'mix', ...readWav(file) })
      const dir = `${file}.stems`
      if (!has('--no-stems') && existsSync(dir)) {
        // in the order the render wrote them, when it says; else by name
        const said: string[] = existsSync(`${dir}/stems.json`) ? (JSON.parse(readFileSync(`${dir}/stems.json`, 'utf8')).stems ?? []).map((s: { file: string }) => s.file) : []
        const there = readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.wav')).sort()
        for (const f of [...said.filter((f) => there.includes(f)), ...there.filter((f) => !said.includes(f))]) tracks.push({ name: basename(f).replace(/\.wav$/i, ''), ...readWav(`${dir}/${f}`) })
      }
    } catch (e) {
      console.error(`${file}: ${(e as Error).message}`)
      return 2
    }
    const facts = existsSync(`${file}.facts.json`) ? JSON.parse(readFileSync(`${file}.facts.json`, 'utf8')) as { bar?: number; firstBar?: number } : {}
    let l
    try {
      l = levelsOf(tracks, { from, to, step, range, marks, bar: facts.bar, firstBar: facts.firstBar })
    } catch (e) {
      console.error((e as Error).message)
      return 2
    }
    console.log(has('--json') ? JSON.stringify({ file, ...l }) : formatLevels(l))
    return 0
  },
}
