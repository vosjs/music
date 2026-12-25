import { describe, expect, it } from 'vitest'
import { evaluate } from './evaluate.ts'
import { layoutWords, placeOf, placeWords, readSections } from './layout.ts'

const PLAN = 'intro 16 | drop 32 | break 8 | drop 32 | outro 8'

describe('sections(): a piece names its sections', () => {
  it('reads names and lengths, from bar 1, and counts a name that comes again', () => {
    const l = readSections(PLAN)
    expect(l.bars).toBe(96)
    expect(l.block).toBe(16)
    expect(l.phrase).toBe(4)
    expect(l.sections.map((s) => [s.name, s.bar, s.bars, s.nth, s.of])).toEqual([
      ['intro', 1, 16, 1, 1], ['drop', 17, 32, 1, 2], ['break', 49, 8, 1, 1], ['drop', 57, 32, 2, 2], ['outro', 89, 8, 1, 1],
    ])
    expect(layoutWords(l)).toBe(PLAN)
  })

  it('takes a name of several words, and its own block and phrase', () => {
    const l = readSections('build up 8 | drop 2 24', { block: 8, phrase: 2 })
    expect(l.sections.map((s) => [s.name, s.bars])).toEqual([['build up', 8], ['drop 2', 24]])
    expect([l.block, l.phrase]).toEqual([8, 2])
  })

  it('says where a bar stands: its section, its block, and the bar in the block', () => {
    const l = readSections(PLAN)
    expect(placeWords(placeOf(l, 3)!)).toBe('intro, bar 3')
    expect(placeWords(placeOf(l, 17)!)).toBe('drop 1, block 1, bar 1')
    expect(placeWords(placeOf(l, 39)!)).toBe('drop 1, block 2, bar 7')
    expect(placeWords(placeOf(l, 57)!)).toBe('drop 2, block 1, bar 1')
    expect(placeOf(l, 39)!.blockBar).toBe(33)
    expect(placeOf(l, 97)).toBeNull()
    expect(placeOf(l, 0)).toBeNull()
  })

  it('marks the turn (the last two bars of the first eight) and the close (the last two of sixteen)', () => {
    const l = readSections('drop 16')
    const marks = Array.from({ length: 16 }, (_, k) => { const p = placeOf(l, k + 1)!; return p.close ? 'c' : p.turn ? 't' : '.' }).join('')
    expect(marks).toBe('......tt......cc')
  })

  it('a section shorter than a block turns and closes where it ends', () => {
    const l = readSections('break 8')
    const marks = Array.from({ length: 8 }, (_, k) => { const p = placeOf(l, k + 1)!; return p.close ? 'c' : p.turn ? 't' : '.' }).join('')
    expect(marks).toBe('..tt..cc')
    expect(placeOf(readSections('hit 1'), 1)).toMatchObject({ turn: false, close: false })
  })

  it('refuses a plan it cannot read, and says which section', () => {
    expect(() => readSections('')).toThrow(/the first argument is the plan/)
    expect(() => readSections('intro | drop 32')).toThrow(/section 1 \("intro"\) does not end in its length/)
    expect(() => readSections('intro 16 | | drop 32')).toThrow(/section 2 is empty/)
    expect(() => readSections('intro 0')).toThrow(/does not end in its length/)
    expect(() => readSections('intro 1.5')).toThrow(/does not end in its length/)
    expect(() => readSections('a 16', { block: 6, phrase: 4 })).toThrow(/a block of 6 bars is not a whole number of 4-bar phrases/)
    expect(() => readSections('a 16', { block: 0 })).toThrow(/block is a whole number/)
  })
})

describe('a piece that calls sections()', () => {
  const body = 'setcpm(170 / 4)\n$: s("bd*4")\n$: note("c2 eb2").s("sawtooth")\n'
  it('carries its layout, in either kind of quotes', () => {
    expect(evaluate(body).layout).toBeUndefined()
    expect(layoutWords(evaluate(`sections('intro 8 | drop 16')\n${body}`).layout!)).toBe('intro 8 | drop 16')
    expect(layoutWords(evaluate(`sections("intro 8 | drop 16", { block: 8 })\n${body}`).layout!)).toBe('intro 8 | drop 16')
    expect(evaluate(`sections("intro 8 | drop 16", { block: 8 })\n${body}`).layout!.block).toBe(8)
  })

  it('plays what it plays without it: the label changes no event', () => {
    const plain = evaluate(body).events(12)
    const named = evaluate(`sections('intro 8 | drop 16')\n${body}`).events(12)
    expect(named).toEqual(plain)
  })

  it('names its sections once', () => {
    expect(() => evaluate(`sections('a 8')\nsections('b 8')\n${body}`)).toThrow(/names its sections twice/)
  })
})
