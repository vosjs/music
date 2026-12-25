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
