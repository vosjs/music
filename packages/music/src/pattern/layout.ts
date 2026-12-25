// The sections a piece declares with sections(): their names and lengths in bars, and the blocks and phrases a
// section is read in. A label and nothing else: it changes no event, so a piece sounds the same with it and
// without it. Pure: no pattern is read here.
import { Pattern } from './pattern.ts'

/** one section, as the piece names it */
export interface Section {
  name: string
  /** its first bar, counted from 1 */
  bar: number
  /** its length in bars */
  bars: number
  /** which section of that name it is, from 1, and how many the piece has */
  nth: number
  of: number
}

/** what sections() declares */
export interface Layout {
  sections: Section[]
  /** a section is read in blocks of this many bars, counted from its own first bar (the last may be shorter) */
  block: number
  /** and a block in phrases of this many bars */
  phrase: number
  /** the bars the sections cover together */
  bars: number
}

/** where a bar stands in the layout */
export interface Place {
  /** the index of its section in `layout.sections` */
  index: number
  section: Section
  /** the block inside the section, from 1, the blocks the section has, and the block's first bar in the piece */
  block: number
  blocks: number
  blockBar: number
  /** the bar inside the block, from 1 */
  bar: number
  /** the bar is in the last half phrase of the block's first half: where a block turns */
  turn: boolean
  /** the bar is in the last half phrase of the block: where it closes */
  close: boolean
}

export interface SectionOptions { block?: number; phrase?: number }

const whole = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 1
const MAX_SECTIONS = 64
const MAX_BARS = 4096

/**
 * Reads a plan of sections: `'intro 16 | drop 32 | break 16 | drop 32 | outro 8'`. A section is a name and its
 * length in bars; the name is the piece's own word and may be several ("build up 8"), and a name that comes
 * again is counted ("drop 1", "drop 2"). Sections follow one another from bar 1. `block` (16) and `phrase` (4)
 * are the bars a section and a block are read in.
 */
export function readSections(plan: string, opts: SectionOptions = {}): Layout {
  if ((plan as unknown) instanceof Pattern) throw new Error('sections(): the plan is a pattern. Write it as text: sections(\'intro 16 | drop 32\')')
  const example = "sections('intro 16 | drop 32 | outro 8')"
  if (typeof plan !== 'string' || !plan.trim()) throw new Error(`sections(): the first argument is the plan, each section's name and its length in bars: ${example}`)
  if (opts === null || typeof opts !== 'object' || Array.isArray(opts)) throw new Error('sections(): the second argument is { block, phrase }, in bars')
  const block = opts.block ?? 16, phrase = opts.phrase ?? 4
  if (!whole(block)) throw new Error('sections(): block is a whole number of bars, 16 when it is not given')
  if (!whole(phrase)) throw new Error('sections(): phrase is a whole number of bars, 4 when it is not given')
  if (block % phrase !== 0) throw new Error(`sections(): a block of ${block} bars is not a whole number of ${phrase}-bar phrases`)

  const sections: Section[] = []
  let bar = 1
  for (const [k, raw] of plan.split('|').entries()) {
    const text = raw.trim()
    const m = /^(.*\S)\s+(\S+)$/.exec(text)
    const bars = m ? Number(m[2]) : NaN
    const at = `sections(): section ${k + 1}${text ? ` ("${text}")` : ''}`
    if (!text) throw new Error(`${at} is empty. Write a name and its length in bars between the bars: ${example}`)
    if (!m || !/^\d+$/.test(m[2]) || !whole(bars)) throw new Error(`${at} does not end in its length in bars. Write a name, then a whole number: 'drop 32'`)
    const name = m[1].replace(/\s+/g, ' ')
    if (name.length > 40) throw new Error(`${at} has a name over 40 characters`)
    sections.push({ name, bar, bars, nth: 1, of: 1 })
    bar += bars
    if (sections.length > MAX_SECTIONS) throw new Error(`sections(): a piece names ${MAX_SECTIONS} sections at most`)
    if (bar - 1 > MAX_BARS) throw new Error(`sections(): the sections cover ${MAX_BARS} bars at most`)
  }
  const seen = new Map<string, number>()
  for (const s of sections) { s.nth = (seen.get(s.name) ?? 0) + 1; seen.set(s.name, s.nth) }
  for (const s of sections) s.of = seen.get(s.name)!
  return { sections, block, phrase, bars: bar - 1 }
}

/** Where bar `bar` (from 1) stands, or null when no section holds it. */
export function placeOf(layout: Layout, bar: number): Place | null {
  const index = layout.sections.findIndex((s) => bar >= s.bar && bar < s.bar + s.bars)
  if (index < 0 || !Number.isInteger(bar)) return null
  const section = layout.sections[index]
  const into = bar - section.bar
  const block = Math.floor(into / layout.block)
  const inBlock = into - block * layout.block
  // a block's own length: the last block of a section may be cut short, and turns and closes where it ends
  const size = Math.min(layout.block, section.bars - block * layout.block)
  const edge = Math.min(Math.max(1, Math.floor(layout.phrase / 2)), Math.floor(size / 2))
  const half = size / 2
  const close = edge > 0 && inBlock >= size - edge
  const turn = edge > 0 && Number.isInteger(half) && half > edge && inBlock >= half - edge && inBlock < half
  return { index, section, block: block + 1, blocks: Math.ceil(section.bars / layout.block), blockBar: section.bar + block * layout.block, bar: inBlock + 1, turn, close }
}

/** A section's name as it is said: "drop 2" where the piece has two drops, "intro" where it has one. */
export function sectionName(s: Section): string {
  return s.of > 1 ? `${s.name} ${s.nth}` : s.name
}

/** A place in words: "drop 2, block 1, bar 7", or "intro, bar 3" in a section of one block. */
export function placeWords(p: Place): string {
  return [sectionName(p.section), ...(p.blocks > 1 ? [`block ${p.block}`] : []), `bar ${p.bar}`].join(', ')
}

/** The layout as its plan is written: "intro 16 | drop 32 | outro 8". */
export function layoutWords(layout: Layout): string {
  return layout.sections.map((s) => `${s.name} ${s.bars}`).join(' | ')
}
