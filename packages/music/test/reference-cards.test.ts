// The reference cards in reference/cards: every one is a card, is CC0, says which blind tests it was an
// opponent in, and holds nothing a tune could be rebuilt from.
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { CARD_VERSION, FORBIDDEN_KEYS, PRODUCER_LABELS, cardProblems, mayReference, parseCardIndex, parseReferenceCard, quoted } from '../src/reference/cards.ts'

const dir = fileURLToPath(new URL('../reference/cards/', import.meta.url))
const read = (name: string): unknown => JSON.parse(readFileSync(dir + name, 'utf8'))
const files = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json').sort()
const cards = files.map((f) => ({ file: f, raw: read(f) as Record<string, any> })).sort((a, b) => (a.raw.slug < b.raw.slug ? -1 : 1))

/** every key of a value, at any depth */
function keysOf(v: unknown, out: string[] = []): string[] {
  if (Array.isArray(v)) v.forEach((x) => keysOf(x, out))
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) {
      out.push(k)
      keysOf(x, out)
    }
  return out
}

describe('reference cards', () => {
  it('there are cards', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  it.each(cards)('$file parses, is CC0 and names its opponent tests', ({ file, raw }) => {
    expect(cardProblems(raw)).toEqual([])
    const card = parseReferenceCard(raw)
    expect(card.cardVersion).toBe(CARD_VERSION)
    expect(card.licence).toBe('CC0')
    expect(`${card.slug}.json`).toBe(file)
    expect(Array.isArray(card.opponentIn)).toBe(true)
    for (const o of card.opponentIn) expect(mayReference(card, o.test)).toBe(false)
  })

  it.each(cards)('$file holds no forbidden field, no long list and no text but its own facts', ({ raw }) => {
    const keys = keysOf(raw).map((k) => k.toLowerCase())
    for (const k of FORBIDDEN_KEYS) expect(keys).not.toContain(k)
    // a chord is a letter, a step above the most-held root and a quality: never a name, a key or its notes
    for (const chord of Object.values(raw.harmony.chords)) expect(Object.keys(chord as object).sort()).toEqual(['quality', 'rootStep'])
    for (const letter of raw.harmony.barChords) if (letter !== null) expect(letter).toMatch(/^[A-Z]{1,2}$/)
    // the most-held root is step 0, so no card records where on the keyboard the track sits
    const held = new Map<number, number>()
    for (const r of raw.harmony.rootRuns) if (r.rootStep !== null) held.set(r.rootStep, (held.get(r.rootStep) ?? 0) + r.bars)
    if (held.size) expect(Math.max(...held.values())).toBe(held.get(0))
    // a lane's rhythm is rates per 16th slot and nothing else
    for (const lane of Object.values(raw.rhythm.lanes)) if (lane) for (const k of Object.keys(lane)) expect(['hitsPerBar', 'activeBars', 'slotRate', 'twoBarSlotRate', 'slotLevelDb']).toContain(k)
    // the only free text is the caveats
    const text = JSON.stringify(raw)
    expect(text).not.toContain(String.fromCharCode(0x2014))
    expect(text.length).toBeLessThan(60_000)
  })

  it('the checker refuses what a card may not hold', () => {
    const good = cards[0]!.raw
    const bad = (change: (c: Record<string, any>) => void) => {
      const c = structuredClone(good)
      change(c)
      return cardProblems(c).length
    }
    expect(bad((c) => (c.licence = 'Unminus'))).toBeGreaterThan(0)
    expect(bad((c) => delete c.opponentIn)).toBeGreaterThan(0)
    expect(bad((c) => (c.rhythm.lanes.bass = { ...(c.rhythm.lanes.bass ?? {}), notes: [40, 43, 45] }))).toBeGreaterThan(0)
    expect(bad((c) => (c.harmony.key = 'F minor'))).toBeGreaterThan(0)
    expect(bad((c) => (c.form.melody = []))).toBeGreaterThan(0)
    expect(bad((c) => (c.summary.taste.envelope = Array.from({ length: 4000 }, () => 0)))).toBeGreaterThan(0)
    expect(bad((c) => (c.caveats = ['E4']))).toBeGreaterThan(0)
    expect(bad((c) => (c.cardVersion = 2))).toBeGreaterThan(0)
  })

  it('the index lists every card as the card has it', () => {
    const index = parseCardIndex(read('index.json'))
    expect(index.cards.map((e) => e.slug)).toEqual(cards.map((c) => c.raw.slug))
    for (const e of index.cards) {
      const card = cards.find((c) => c.raw.slug === e.slug)!.raw
      expect(e.opponentIn).toEqual(card.opponentIn)
      expect(e.referenceIn).toEqual(card.referenceIn)
      expect(e.mood).toBe(card.mood)
      expect(e.bpm).toBe(card.bpm)
      expect(e.bars).toBe(card.form.bars)
      expect(e.caveats).toBe(card.caveats.length)
    }
  })

  it('every quoted number is in every card under its own name', () => {
    for (const { raw } of cards) {
      const card = raw as ReturnType<typeof parseReferenceCard>
      for (const [label, [group, name]] of Object.entries(PRODUCER_LABELS)) {
        expect(card.summary[group], `${card.slug} ${label}`).toHaveProperty(name)
        expect(quoted(card, label)).toBe(card.summary[group][name])
      }
    }
  })
})
