// Note names, scales and chord voicings.

const LETTER_PC: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B']
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']

const NOTE_RE = /^([a-gA-G])([#bs]*)(-?\d+(?:\.\d+)?)?$/

export function isNoteName(x: unknown): x is string {
  return typeof x === 'string' && NOTE_RE.test(x)
}

/** Note name (c4, Eb3, f#2, a) to MIDI number; octave 3 when missing. */
export function noteToMidi(name: string, defaultOctave = 3): number {
  const m = NOTE_RE.exec(name)
  if (!m) throw new Error(`not a note name: ${name}`)
  let acc = 0
  for (const c of m[2]) acc += c === 'b' ? -1 : 1
  const oct = m[3] === undefined ? defaultOctave : Number(m[3])
  return 12 * (oct + 1) + LETTER_PC[m[1].toLowerCase()] + acc
}

/** Numeric value of a note-ish value: numbers pass, note names convert. */
export function toMidi(x: unknown): number {
  if (typeof x === 'number') return x
  if (isNoteName(x)) return noteToMidi(x)
  return Number(x)
}

/** MIDI number to a name spelled with flats (Db3, Bb4), as Strudel's voicings print them. */
export function midiToFlatName(m: number): string {
  const pc = ((m % 12) + 12) % 12
  return `${FLAT_NAMES[pc]}${Math.floor(m / 12) - 1}`
}

// ---------------------------------------------------------------- scales
// Scales as intervals above the tonic. Names are spelled from the intervals (A minor -> A B C D E F G,
// G blues -> G Bb C Db D F, Bb chromatic -> Bb Cb C Db ...). The table holds every scale name Strudel
// was observed to accept (black-box probe at tonic C, see docs/engine-pattern-notes.md); in
// mini-notation multi-word names are written with colons: "C:minor:pentatonic".
const SCALES: Record<string, string> = {
  'major pentatonic': '1P 2M 3M 5P 6M',
  'minor pentatonic': '1P 3m 4P 5P 7m',
  'ionian pentatonic': '1P 3M 4P 5P 7M',
  'mixolydian pentatonic': '1P 3M 4P 5P 7m',
  'ritusen': '1P 2M 4P 5P 6M',
  'egyptian': '1P 2M 4P 5P 7m',
  'vietnamese 1': '1P 3m 4P 5P 6m',
  'pelog': '1P 2m 3m 5P 6m',
  'kumoijoshi': '1P 2m 4P 5P 6m',
  'hirajoshi': '1P 2M 3m 5P 6m',
  'iwato': '1P 2m 4P 5d 7m',
  'in-sen': '1P 2m 4P 5P 7m',
  'lydian pentatonic': '1P 3M 4A 5P 7M',
  'malkos raga': '1P 3m 4P 6m 7m',
  'locrian pentatonic': '1P 3m 4P 5d 7m',
  'minor six pentatonic': '1P 3m 4P 5P 6M',
  'flat three pentatonic': '1P 2M 3m 5P 6M',
  'flat six pentatonic': '1P 2M 3M 5P 6m',
  'scriabin': '1P 2m 3M 5P 6M',
  'whole tone pentatonic': '1P 3M 5d 6m 7m',
  'lydian #5P pentatonic': '1P 3M 4A 5A 7M',
  'lydian dominant pentatonic': '1P 3M 4A 5P 7m',
  'minor #7M pentatonic': '1P 3m 4P 5P 7M',
  'super locrian pentatonic': '1P 3m 4d 5d 7m',
  'minor hexatonic': '1P 2M 3m 4P 5P 7M',
  'augmented': '1P 2A 3M 5P 5A 7M',
  'major blues': '1P 2M 3m 3M 5P 6M',
  'piongio': '1P 2M 4P 5P 6M 7m',
  'prometheus': '1P 2M 3M 4A 6M 7m',
  'mystery #1': '1P 2m 3M 5d 6m 7m',
  'six tone symmetric': '1P 2m 3M 4P 5A 6M',
  'whole tone': '1P 2M 3M 4A 5A 6A',
  'minor blues': '1P 3m 4P 5d 5P 7m',
  'locrian major': '1P 2M 3M 4P 5d 6m 7m',
  'double harmonic lydian': '1P 2m 3M 4A 5P 6m 7M',
  'harmonic minor': '1P 2M 3m 4P 5P 6m 7M',
  'altered': '1P 2m 2A 3M 4A 6m 7m',
  'locrian #2': '1P 2M 3m 4P 5d 6m 7m',
  'mixolydian b6': '1P 2M 3M 4P 5P 6m 7m',
  'lydian dominant': '1P 2M 3M 4A 5P 6M 7m',
  'lydian': '1P 2M 3M 4A 5P 6M 7M',
  'lydian augmented': '1P 2M 3M 4A 5A 6M 7M',
  'dorian b2': '1P 2m 3m 4P 5P 6M 7m',
  'melodic minor': '1P 2M 3m 4P 5P 6M 7M',
  'locrian': '1P 2m 3m 4P 5d 6m 7m',
  'ultralocrian': '1P 2m 3m 4d 5d 6m 7d',
  'locrian 6': '1P 2m 3m 4P 5d 6M 7m',
  'augmented heptatonic': '1P 2A 3M 4P 5P 5A 7M',
  'dorian #4': '1P 2M 3m 4A 5P 6M 7m',
  'lydian diminished': '1P 2M 3m 4A 5P 6M 7M',
  'phrygian': '1P 2m 3m 4P 5P 6m 7m',
  'leading whole tone': '1P 2M 3M 4A 5A 7m 7M',
  'lydian minor': '1P 2M 3M 4A 5P 6m 7m',
  'phrygian dominant': '1P 2m 3M 4P 5P 6m 7m',
  'balinese': '1P 2m 3m 4P 5P 6m 7M',
  'aeolian': '1P 2M 3m 4P 5P 6m 7m',
  'harmonic major': '1P 2M 3M 4P 5P 6m 7M',
  'double harmonic major': '1P 2m 3M 4P 5P 6m 7M',
  'dorian': '1P 2M 3m 4P 5P 6M 7m',
  'hungarian minor': '1P 2M 3m 4A 5P 6m 7M',
  'hungarian major': '1P 2A 3M 4A 5P 6M 7m',
  'oriental': '1P 2m 3M 4P 5d 6M 7m',
  'flamenco': '1P 2m 3m 3M 4A 5P 7m',
  'todi raga': '1P 2m 3m 4A 5P 6m 7M',
  'mixolydian': '1P 2M 3M 4P 5P 6M 7m',
  'persian': '1P 2m 3M 4P 5d 6m 7M',
  'major': '1P 2M 3M 4P 5P 6M 7M',
  'enigmatic': '1P 2m 3M 5d 6m 7m 7M',
  'major augmented': '1P 2M 3M 4P 5A 6M 7M',
  'lydian #9': '1P 2A 3M 4A 5P 6M 7M',
  'purvi raga': '1P 2m 3M 4P 4A 5P 6m 7M',
  'spanish heptatonic': '1P 2m 3m 3M 4P 5P 6m 7m',
  'bebop': '1P 2M 3M 4P 5P 6M 7m 7M',
  'bebop minor': '1P 2M 3m 3M 4P 5P 6M 7m',
  'bebop major': '1P 2M 3M 4P 5P 5A 6M 7M',
  'bebop locrian': '1P 2m 3m 4P 5d 5P 6m 7m',
  'minor bebop': '1P 2M 3m 4P 5P 6m 7m 7M',
  'diminished': '1P 2M 3m 4P 5d 6m 6M 7M',
  'ichikosucho': '1P 2M 3M 4P 5d 5P 6M 7M',
  'minor six diminished': '1P 2M 3m 4P 5P 6m 6M 7M',
  'half-whole diminished': '1P 2m 3m 3M 4A 5P 6M 7m',
  'kafi raga': '1P 3m 3M 4P 5P 6M 7m 7M',
  'composite blues': '1P 2M 3m 3M 4P 5d 5P 6M 7m',
  'chromatic': '1P 2m 2M 3m 3M 4P 5d 5P 6m 6M 7m 7M',
  'ionian': '1P 2M 3M 4P 5P 6M 7M',
  'minor': '1P 2M 3m 4P 5P 6m 7m',
  'blues': '1P 3m 4P 5d 5P 7m',
  'pentatonic': '1P 2M 3M 5P 6M',
  'gypsy': '1P 2m 3M 4P 5P 6m 7M',
  'spanish': '1P 2m 3M 4P 5P 6m 7m',
  'super locrian': '1P 2m 2A 3M 4A 6m 7m',
  'melodic minor second mode': '1P 2m 3m 4P 5P 6M 7m',
  'lydian b7': '1P 2M 3M 4A 5P 6M 7m',
  'vietnamese 2': '1P 3m 4P 5P 7m',
  'chinese': '1P 3M 4A 5P 7M',
  'dominant': '1P 2M 3M 4P 5P 6M 7m',
}

const INTERVAL_BASE = [0, 2, 4, 5, 7, 9, 11]
/** "3m" -> { steps: 2, semis: 3 } */
function parseInterval(iv: string): { steps: number; semis: number } {
  const m = /^(\d+)([PMmAd]+)$/.exec(iv)
  if (!m) throw new Error(`bad interval ${iv}`)
  const num = Number(m[1])
  const q = m[2]
  const steps = num - 1
  const base = INTERVAL_BASE[steps % 7] + 12 * Math.floor(steps / 7)
  const perfect = [0, 3, 4].includes(steps % 7)
  let off = 0
  if (q[0] === 'A') off = q.length
  else if (q[0] === 'd') off = perfect ? -q.length : -q.length - 1
  else if (q === 'm') off = -1
  return { steps, semis: base + off }
}
const PARSED_SCALES: Record<string, { steps: number; semis: number }[]> = Object.fromEntries(
  Object.entries(SCALES).map(([k, v]) => [k, v.split(' ').map(parseInterval)]),
)

/** Scale degree n (rounded; negative and > length wrap by octaves) in a scale like "A3:minor",
 *  "C:major" or "G:minor:pentatonic" (octave 3 when missing). Returns a spelled note name, or
 *  undefined for an unknown scale (Strudel plays nothing then). */
export function scaleNote(n: number, scale: string): string | undefined {
  const i = scale.indexOf(':')
  const tonic = (i < 0 ? scale : scale.slice(0, i)).trim()
  const type = (i < 0 ? 'major' : scale.slice(i + 1)).trim().replace(/:/g, ' ')
  const def = PARSED_SCALES[type]
  if (!def) return undefined
  const tm = /^([a-gA-G])([#b]*)(-?\d+)?$/.exec(tonic)
  if (!tm) return undefined
  const tonicMidi = noteToMidi(tonic)
  const tonicLetter = LETTERS.indexOf(tm[1].toUpperCase())
  const tonicOct = tm[3] === undefined ? 3 : Number(tm[3])
  const len = def.length
  const deg = Math.round(n)
  const oct = Math.floor(deg / len)
  const iv = def[deg - oct * len]
  const midi = tonicMidi + iv.semis + 12 * oct
  const letterAbs = tonicLetter + iv.steps + 7 * oct
  const letter = ((letterAbs % 7) + 7) % 7
  const nameOct = tonicOct + Math.floor(letterAbs / 7)
  const natural = 12 * (nameOct + 1) + LETTER_PC[LETTERS[letter].toLowerCase()]
  const acc = midi - natural
  const accStr = acc > 0 ? '#'.repeat(acc) : 'b'.repeat(-acc)
  return `${LETTERS[letter]}${accStr}${nameOct}`
}

// ---------------------------------------------------------------- chords and voicings
// Voicings per chord symbol, as semitones above the root. These are the shapes Strudel's default
// `.voicing()` (anchor c5, mode "below") was observed to choose for every chord type below in all 12
// roots (black-box probe, see docs/engine-pattern-notes.md). Choosing among them by "the highest top
// note at or below the anchor" reproduces every observed voicing. Symbols missing here (maj7, maj9,
// m13, sus4, sus2, 7sus4, dim, dim7, mM7, o^7) produced no notes at all in Strudel either.
const VOICINGS: Record<string, string[]> = {
  '2': ['0 7 12 14 19', '0 7 12 14'],
  '5': ['7 12 19 24', '0 7 12 19'],
  '6': ['0 7 12 16 21', '0 7 9 12 16'],
  '7': ['4 10 16 19 24', '4 10 12 16 22', '0 10 12 16 19', '0 7 10 12 16'],
  '9': ['10 14 16 22 24', '0 10 14 16 19', '0 7 10 14 16', '4 10 12 19 26'],
  '11': ['10 12 14 17 19', '0 7 10 14 17', '10 12 17 19 26'],
  '13': ['10 14 16 21 24', '0 10 14 16 21', '0 9 10 14 16'],
  '69': ['0 7 14 16 21', '0 7 9 14 16'],
  '': ['4 12 16 19 24', '0 7 12 16 19', '0 7 12 16'],
  M: ['4 12 16 19 24', '0 7 12 16 19', '0 7 12 16'],
  '^': ['4 12 16 19 24', '0 7 12 16 19', '0 7 12 16'],
  m: ['7 12 15 19 24', '0 7 12 15 19', '0 3 7 12 15'],
  '-': ['7 12 15 19 24', '0 7 12 15 19', '0 3 7 12 15'],
  m7: ['10 15 19 22 24', '3 10 12 15 22', '0 7 10 15 19', '0 3 7 10 15'],
  '-7': ['10 15 19 22 24', '3 10 12 15 22', '0 7 10 15 19', '0 3 7 10 15'],
  '^7': ['0 16 19 23', '0 7 11 16 19', '7 12 16 23 28'],
  M7: ['0 16 19 23', '0 7 11 16 19', '7 12 16 23 28'],
  m9: ['3 10 14 19 24', '7 12 14 15 22', '3 10 12 14 19', '0 3 7 10 14'],
  '-9': ['3 10 14 19 24', '7 12 14 15 22', '3 10 12 14 19', '0 3 7 10 14'],
  '^9': ['0 11 14 16 19', '0 7 11 14 16', '4 11 12 19 26'],
  m11: ['3 10 14 17 24', '7 12 17 22', '0 5 10 15 19', '0 3 10 14 17', '7 12 17 22 26'],
  m6: ['0 3 7 9 12', '0 7 12 15 21', '0 7 9 12 15'],
  '-6': ['0 3 7 9 12', '0 7 12 15 21', '0 7 9 12 15'],
  m69: ['0 7 14 15 21', '3 9 14 15 19', '0 3 7 9 14'],
  '-69': ['0 7 14 15 21', '3 9 14 15 19', '0 3 7 9 14'],
  sus: ['0 5 7 12', '7 12 17 19', '0 5 7 12 17'],
  '7sus': ['7 12 17 19 22', '0 7 10 12 17'],
  o: ['3 12 15 18 24', '0 6 12 15 18'],
  o7: ['3 12 18 21 24', '0 9 15 18 21', '0 9 12 15 18', '6 15 21 24 27'],
  h7: ['10 15 18 22 24', '3 10 12 18 22', '0 6 10 15 18', '3 6 10 12 15'],
  h: ['10 15 18 22 24', '3 10 12 18 22', '0 6 10 15 18', '3 6 10 12 15'],
  m7b5: ['10 15 18 22 24', '3 10 12 18 22', '0 10 15 18', '3 6 10 12 15'],
  aug: ['4 12 16 20 24', '0 8 12 16 20', '0 4 8 12 16'],
  '7b9': ['10 13 16 22 24', '4 10 12 13 22', '0 4 10 13 16'],
  '7#9': ['10 15 16 22 24', '4 10 12 15 22', '0 4 10 15'],
  '7#11': ['10 16 18 22 24', '0 4 10 16 18'],
  '7b13': ['10 16 20 22 24', '4 10 12 20 22', '0 4 10 16 20'],
  add9: ['4 12 14 19 24', '0 7 14 16 19', '0 7 12 14 16'],
  'm^7': ['7 11 12 15 23', '0 7 11 15 19', '0 3 7 11 15'],
  '-^7': ['7 11 12 15 23', '0 7 11 15 19', '0 3 7 11 15'],
  '^7#11': ['0 11 16 18 23', '0 7 11 16 18'],
  '9sus': ['10 12 14 17 19', '0 7 10 14 17', '10 12 17 19 26'],
  '7alt': ['4 10 13 18 24', '0 10 15 16 20', '4 10 12 13 18', '10 16 18 24 27'],
  '13sus': ['10 14 17 21 24', '0 10 14 17 21', '0 5 9 10 14'],
}
const SHAPES: Record<string, number[][]> = Object.fromEntries(
  Object.entries(VOICINGS).map(([k, v]) => [k, v.map((s) => s.split(' ').map(Number))]),
)

/** Chord symbols voicing() could not voice (it drops them silently, as Strudel does); read by
 *  scripts/notes-check.ts to warn about the trap. */
export const unknownChords = new Set<string>()

/** MIDI notes (ascending) of a chord symbol like "Bm7", "C^7", "Fm9"; undefined if unknown. */
export function voiceChord(symbol: string, anchor = 72, mode = 'below'): number[] | undefined {
  const m = /^([A-Ga-g])([#b]?)(.*)$/.exec(symbol.trim())
  if (!m) return undefined
  const shapes = SHAPES[m[3]]
  if (!shapes) return undefined
  const rootPc = (((LETTER_PC[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0)) % 12) + 12) % 12
  let best: { top: number; notes: number[] } | undefined
  for (const sh of shapes) {
    const topOff = sh[sh.length - 1]
    // highest transposition of the root with top <= anchor (mode below; "duck" keeps it under)
    const limit = mode === 'duck' ? anchor - 1 : anchor
    let base = rootPc + 12 * Math.floor((limit - topOff - rootPc) / 12)
    const top = base + topOff
    if (mode === 'above') {
      // lowest transposition whose bottom is >= anchor
      base = rootPc + 12 * Math.ceil((anchor - sh[0] - rootPc) / 12)
      const bottom = base + sh[0]
      if (!best || bottom < best.notes[0]) best = { top: base + topOff, notes: sh.map((x) => x + base) }
      continue
    }
    if (!best || top > best.top) best = { top, notes: sh.map((x) => x + base) }
  }
  return best?.notes
}
