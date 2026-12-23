// A recording and its notes -> the nearest patch, as a piece.
import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { encodeWav24 } from '../master/index.ts'
import type { Stereo } from '../master/loudness.ts'
import { EFFORTS, KINDS, matchSound, pieceOf, readRecording, SAMPLE_RATE, type Effort, type Heard, type Kind } from '../match/index.ts'
import { read, typed, usage, type Command } from './command.ts'

const VALUED = ['--notes', '--length', '--seconds', '--kind', '--effort', '--check', '--check-notes', '--compare', '--seed']
const SAYS = { close: 'close', near: 'near, and not the same sound', poor: 'no match found: the nearest patch is another sound' } as const

const NAMED = { synth: 'A synth patch', fm: 'An FM patch', wavetable: 'A wavetable patch' } as const

/** the original, then the match, at one level, with a breath between: for the ear */
export function besideEachOther(pairs: [Stereo, Stereo][], sampleRate: number): Stereo {
  const parts = pairs.flatMap(([a, b], i) => [...(i ? [1.1] : []), a, 0.5, b])
  const long = (p: Stereo | number) => (typeof p === 'number' ? Math.round(p * sampleRate) : p[0].length)
  const out: Stereo = [new Float32Array(parts.reduce<number>((s, p) => s + long(p), 0)), new Float32Array(parts.reduce<number>((s, p) => s + long(p), 0))]
  let at = 0, top = 0
  for (const p of parts) {
    if (typeof p !== 'number') p.forEach((ch, c) => {
      out[c].set(ch, at)
      // a stretch cut out of a longer sound ends in 10 ms and not in a click
      const fade = Math.min(ch.length, Math.round(sampleRate / 100))
      for (let i = 0; i < fade; i++) out[c][at + ch.length - 1 - i] *= i / fade
    })
    at += long(p)
  }
  for (const ch of out) for (const x of ch) top = Math.max(top, Math.abs(x))
  const g = top > 0.89 ? 0.89 / top : 1
  return out.map((ch) => ch.map((x) => x * g)) as Stereo
}

export const match: Command = {
  name: 'match',
  summary: 'a recording of a sound to the nearest patch the engine can play, as code, with how near it is',
  usage: ['<recording> <out.js> --notes "<notes>" [--length <s>] [--check <recording> --check-notes "<notes>"] [--kind synth|fm|wavetable] [--effort quick|normal|thorough] [--compare <out.wav>] [--seconds <s>] [--seed <n>]'],
  help: `Searches for a patch that sounds like the recording and writes it as a piece that plays the same notes. It suits
pads, stabs, keys and plucks: one sound, alone and dry, on notes you can name. It does not suit a mix, a drum, a
voice, a sound whose overtones are not multiples of its note (a bell or a kalimba), or a bass that keeps moving.
It measures and does not hear: listen to --compare before you keep a patch. No sound files are needed.

--notes   what is played: 'c3 eb3 g3' is a chord held from where the sound starts. For a phrase, a list (or the
          name of a .json file that holds one) of [start, length, note, velocity], in seconds from the start of
          the recording: '[[0, 0.4, "c3 g3", 0.9], [0.5, 0.4, "eb3"]]'.
--length  how long the chord is held, seconds. Left out, until the sound has died away.
--check   the same sound on other notes. The search never hears it, and the patch is judged on it: without one,
          a patch is judged on the notes it was fitted to, which says less.
--kind    try one kind of patch only. synth: a wave through a filter, the easiest to edit, and preferred when
          another is hardly nearer. fm: bells and electric pianos. wavetable: the tone is read out of the
          recording, so it is often the nearest and is a table of numbers and not settings.
--effort  how long to look. normal is the default; thorough looks several times as long, and quick once. A search
          that ends on nothing close starts again, up to three searches in all, and the nearest is kept.
--compare writes the recording and then the match (and the same for --check), at one level.
--seconds how much of the recording is matched, from 0.2 to 10 (default 3). The search takes as much longer.

How near is the mean difference of the spectra over time, in dB: up to 5.5 is close, up to 8 is near. The same
electric piano struck harder is about 4 away, two different instruments 15 to 19.

Exits 1 when no match was found (the nearest patch is written all the same).`,
  async run(argv, at) {
    const { opt, positional } = read(argv, VALUED), [from, to] = positional
    const notes = opt('--notes'), checkFile = opt('--check'), checkNotes = opt('--check-notes'), compare = opt('--compare')
    const kind = opt('--kind') as Kind | undefined, effort = (opt('--effort') ?? 'normal') as Effort
    const num = (k: string) => (opt(k) === undefined ? undefined : Number(opt(k)))
    const seconds = num('--seconds') ?? 3, held = num('--length'), seed = num('--seed') ?? 1
    const unknown = argv.find((a, i) => a.startsWith('--') && !VALUED.includes(a) && !VALUED.includes(argv[i - 1]))
    if (unknown || !from || !to || positional.length > 2 || !notes || !checkFile !== !checkNotes || (kind && !KINDS.includes(kind)) || !(effort in EFFORTS) || !(seconds >= 0.2 && seconds <= 10) || (held !== undefined && !(held > 0)) || !Number.isInteger(seed)) {
      if (unknown) console.error(`${at.prog}: no flag ${unknown}`)
      console.error(usage(match, at))
      return 2
    }
    const said = (n: string) => (/\.json$/i.test(n.trim()) ? readFileSync(typed(at, n), 'utf8') : n)
    const heard: Heard = await readRecording(typed(at, from), said(notes), { seconds, held })
    const check = checkFile && checkNotes ? await readRecording(typed(at, checkFile), said(checkNotes), { seconds, held }) : undefined
    let told = 0
    const m = await matchSound(heard, {
      kinds: kind ? [kind] : undefined, effort, check, seed,
      onProgress: (p) => { if (p.patches - told >= 240) { told = p.patches; console.error(`${p.patches} patches, ${p.kind}: ${p.tone.toFixed(1)} dB away`) } },
    })
    const judged = m.checked
      ? `${m.checked.tone.toFixed(1)} dB away on notes the search never heard (${m.fitted.tone.toFixed(1)} on the ones it was fitted to)`
      : `${m.fitted.tone.toFixed(1)} dB away on the notes it was fitted to`
    writeFileSync(typed(at, to), pieceOf(m.lanes, heard.notes, heard.audio[0].length / SAMPLE_RATE, [`${NAMED[m.kind]} matched to ${basename(from).replace(/[\r\n]/g, ' ')}: ${judged}.`, `${SAYS[m.verdict][0].toUpperCase()}${SAYS[m.verdict].slice(1)}. Measured, not heard.`]))
    if (compare) {
      const pairs: [Stereo, Stereo][] = [[heard.audio, m.audio.fitted]]
      if (check && m.audio.checked) pairs.push([check.audio, m.audio.checked])
      writeFileSync(typed(at, compare), encodeWav24(besideEachOther(pairs, SAMPLE_RATE), SAMPLE_RATE))
    }
    console.log(`${to}: ${m.kind}, ${judged}`)
    console.log(SAYS[m.verdict])
    console.log(`tried ${m.tried.map((t) => `${t.kind} ${t.tone.toFixed(1)}`).join(', ')}: ${m.patches} patches in ${Math.round(m.seconds)} s${m.tries > 1 ? `, ${m.tries} searches` : ''}`)
    if (m.verdict === 'poor') console.log(`a search can miss a patch that is there: ${effort === 'thorough' ? 'another --seed starts it elsewhere' : '--effort thorough looks longer, and another --seed starts elsewhere'}`)
    if (!check) console.log('judged on what it was fitted to: --check with the same sound on other notes says how it plays the rest')
    return m.verdict === 'poor' ? 1 : 0
  },
}
