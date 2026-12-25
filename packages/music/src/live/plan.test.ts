// A piece read once: the events and the part of each from one reading, the parts named from what the code says.
import { describe, expect, test } from 'vitest'
import { evaluate } from '../pattern/index.ts'
import { PieceError, planLive, planStems } from './plan.ts'

const PIECE = [
  'setcps(0.5)',
  '// part: Keys',
  '$: note("<c4 e4 g4 b4>").s("triangle")',
  'const kick = s("bd*4").bank("vosclean")',
  '$: kick',
  'const hit = (x) => s("hh*8").bank("vosclean")',
  '$: hit(undefined)',
  '$: hit()',
].join('\n')

describe('a piece read once', () => {
  test('the events and their parts come from one reading, and are what two readings give', () => {
    const piece = evaluate(PIECE)
    const both = piece.eventsByPart(8)
    expect(both.events).toEqual(piece.events(8))
    expect(both.parts).toEqual(piece.eventParts(8))
    expect(new Set(both.parts)).toEqual(new Set([0, 1, 2, 3]))
  })

  test('a plan hands back the part of every event it read', () => {
    const plan = planStems(PIECE, 8, 'parts')
    expect(plan.partOf).toHaveLength(plan.events.length)
    expect(plan.partOf).toEqual(evaluate(PIECE).eventParts(8))
    // each part counts the events that are its own
    for (const p of plan.parts) expect(p.events).toBe(plan.partOf.filter((i) => i === p.index).length)
  })

  test('a part is named by its label, else by what its statement is built on, and never after `undefined`', () => {
    const plan = planLive(PIECE, { seconds: 8 })
    expect(plan.view.rows.map((r) => r.name)).toEqual(['Keys', 'kick', 'hit', 'hit'])
    expect(plan.view.rows.map((r) => r.labelled)).toEqual([true, false, false, false])
    expect(plan.rowOf.filter((r) => r === null)).toHaveLength(0)
  })

  test('a piece with no parts is refused in a sentence', () => {
    expect(() => planLive('setcps(0.5)\n')).toThrow(PieceError)
  })
})

test('a row says the seat it takes turns in, and a row of no seat says nothing', () => {
  const view = planLive(`setcps(0.5)
const bass = cast('bass', { call: note("c2"), dirt: s("pink") }, 'call dirt')
// part: Low
$: bass.call.s("sine")
// part: Dirt
$: bass.dirt
// part: Kick
$: s("bd*4")`, { seconds: 8 }).view
  expect(view.rows.map((r) => [r.name, r.role, r.seat])).toEqual([
    ['Low', 'bass', { name: 'bass', members: ['call'] }],
    ['Dirt', 'bass', { name: 'bass', members: ['dirt'] }],
    ['Kick', 'drums', undefined],
  ])
  expect('seat' in view.rows[2]).toBe(false)
})

test('the map carries the sections a piece names, and none for a piece that names none', () => {
  const body = 'setcps(0.5)\n// part: Kick\n$: s("bd*4")\n'
  const named = planLive(`sections('intro 2 | drop 4 | drop 4')\n${body}`, { seconds: 20 })
  expect(named.view.layout).toMatchObject({ block: 16, phrase: 4, bars: 10 })
  expect(named.view.layout!.sections.map((s) => [s.name, s.bar, s.bars, s.nth, s.of])).toEqual([['intro', 1, 2, 1, 1], ['drop', 3, 4, 1, 2], ['drop', 7, 4, 2, 2]])
  const plain = planLive(body, { seconds: 20 })
  expect('layout' in plain.view).toBe(false)
  // a label: the events are the ones the piece plays without it
  expect(named.events).toEqual(plain.events)
})

describe('a bar of a seat given to another member', () => {
  const CAST = `setcps(0.5)
const bass = cast('bass', { call: note("a1*4"), growl: note("a2*2"), turn: note("d2") }, 'call growl call turn')
// part: Kick
$: s("bd*4")
// part: Line
$: bass.call.s("sawtooth")
// part: Growl
$: bass.growl.s("square")
// part: Reese
$: bass.turn.s("supersaw")
`
  /** the names of the rows that start a note in each bar */
  const who = (plan: ReturnType<typeof planLive>) => {
    const bar = 1 / plan.cps
    const bars: string[][] = Array.from({ length: Math.round(plan.seconds / bar) }, () => [])
    plan.events.forEach((e, k) => {
      const name = plan.view.rows[plan.rowOf[k]!].name
      const at = bars[Math.floor(e.t / bar + 1e-6)]
      if (name !== 'Kick' && !at.includes(name)) at.push(name)
    })
    return bars.map((b) => b.join('+') || '~').join(' ')
  }

  test('with none, the plan is the piece as written, event for event', () => {
    expect(planLive(CAST, { seconds: 16, recast: [] })).toEqual(planLive(CAST, { seconds: 16 }))
    expect(who(planLive(CAST, { seconds: 16 }))).toBe('Line Growl Line Reese Line Growl Line Reese')
  })

  test('that one bar plays what the member plays there, and no other round of the plan moves', () => {
    const plan = planLive(CAST, { seconds: 16, recast: [{ seat: 'bass', bar: 6, who: ['turn'] }] })
    expect(who(plan)).toBe('Line Growl Line Reese Line Reese Line Reese')
    // the rows are the piece's own, so a player takes the plan over row for row
    expect(plan.view.rows.map((r) => r.name)).toEqual(planLive(CAST, { seconds: 16 }).view.rows.map((r) => r.name))
    // every other row plays what it played
    const kick = (p: ReturnType<typeof planLive>) => p.events.filter((_, k) => p.rowOf[k] === 0)
    expect(kick(plan)).toEqual(kick(planLive(CAST, { seconds: 16 })))
  })

  test('a bar can be shared, given to nobody, and the later of two entries holds', () => {
    const plan = planLive(CAST, { seconds: 16, recast: [
      { seat: 'bass', bar: 1, who: ['call', 'growl'] },
      { seat: 'bass', bar: 2, who: [] },
      { seat: 'bass', bar: 3, who: ['turn'] },
      { seat: 'bass', bar: 3, who: ['growl'] },
    ] })
    expect(who(plan)).toBe('Line+Growl ~ Growl Reese Line Growl Line Reese')
  })

  test('a member or a seat the piece does not have is said, and stops the reading', () => {
    expect(() => planLive(CAST, { seconds: 16, recast: [{ seat: 'bass', bar: 2, who: ['wob'] }] })).toThrow(PieceError)
    expect(() => planLive(CAST, { seconds: 16, recast: [{ seat: 'bass', bar: 2, who: ['wob'] }] })).toThrow(/bar 2 was given to "wob", which is not a member. The members are call, growl, turn/)
    expect(() => planLive(CAST, { seconds: 16, recast: [{ seat: 'lead', bar: 2, who: [] }] })).toThrow(/casts no seat named "lead"/)
    expect(() => planLive(CAST, { seconds: 16, recast: [{ seat: 'bass', bar: 0, who: [] }] })).toThrow(/a bar counted from 1/)
    // and the next reading is of the piece as written
    expect(who(planLive(CAST, { seconds: 8 }))).toBe('Line Growl Line Reese')
  })
})
