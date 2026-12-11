// The tempos that put moments of a clock on bar lines.
import { fitTempo, formatTempoFit, type TempoCue } from '../tempo.ts'
import { usage, type Command } from './command.ts'

/** `31`, `31:payoff`, and `31:payoff!` for the main one */
export function readCue(raw: string): TempoCue | null {
  const m = /^(\d+(?:\.\d+)?)(?::([^!]+))?(!)?$/.exec(raw.trim())
  if (!m) return null
  return { at: Number(m[1]), ...(m[2] ? { name: m[2] } : {}), ...(m[3] ? { main: true } : {}) }
}

export const tempo: Command = {
  name: 'tempo',
  summary: 'the tempos at which moments in seconds fall on bar lines',
  usage: ['<cue>[,<cue>...] --bpm <lowest>-<highest> [--prefer <bpm>] [--beats <n>] [--tolerance <seconds>] [--top <n>] [--json]'],
  help: `A piece keeps one tempo and starts at zero, so its tempo decides where every bar line falls. Given the
moments a piece must meet, this answers the tempos inside a range that put them on bar lines, best first.

A cue is seconds from the start of the piece, with a name after a colon if you like: 12.5:cut. One cue may
end in ! to say it matters most: 31:payoff!. Every tempo offered puts at least one cue exactly on a bar line.
A cue after 8, 16 or 24 bars is worth most, then 4, then 2, then any bar line, then a beat.

--bpm        the range to look in, beats a minute: 100-124
--prefer     the tempo to lean towards when two fit alike (default: the middle of the range)
--beats      beats in a bar (default 4)
--tolerance  how far a cue may sit from a line and still be on it, seconds (default 0.04)
--top        how many tempos to answer (default 5)
--json       the answer as data

Exits 2 when the cues or the range cannot be read.`,
  async run(argv, at) {
    const args = [...argv]
    const flag = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : undefined }
    const range = /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(flag('--bpm') ?? '')
    const prefer = flag('--prefer'), beats = flag('--beats'), tolerance = flag('--tolerance'), top = flag('--top')
    const json = args.includes('--json')
    if (json) args.splice(args.indexOf('--json'), 1)
    const cues = (args[0] ?? '').split(',').filter(Boolean).map(readCue)
    if (!range || !cues.length || cues.some((c) => !c) || args.length !== 1) { console.error(usage(tempo, at)); return 2 }
    let fits
    try {
      fits = fitTempo({
        cues: cues as TempoCue[],
        bpm: [Number(range[1]), Number(range[2])],
        ...(prefer ? { prefer: Number(prefer) } : {}),
        ...(beats ? { beatsPerBar: Number(beats) } : {}),
        ...(tolerance ? { tolerance: Number(tolerance) } : {}),
        ...(top ? { top: Number(top) } : {}),
      })
    } catch (e) {
      console.error((e as Error).message)
      return 2
    }
    console.log(json ? JSON.stringify(fits, null, 2) : fits.map(formatTempoFit).join('\n'))
    return 0
  },
}
