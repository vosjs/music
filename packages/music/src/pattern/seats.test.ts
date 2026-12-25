// The seats a piece declares with cast(): which parts each member is, and who is heard in each bar.
import assert from 'node:assert/strict'
import { test } from 'vitest'
import { evaluate } from './index.ts'

const PIECE = `setcpm(30)
const bass = cast('bass', { call: note("c2 e2"), growl: note("g2*2"), spare: note("c3") }, 'call growl call ~')
// part: Bass
$: bass.call.s("sine")
// part: Growl
$: bass.growl.s("sawtooth").late(1/64)
// part: Kick
$: s("bd*4")
`

test('a seat: the parts of each member, and who is heard in each bar', () => {
  assert.deepEqual(evaluate(PIECE).seats(16), [{
    name: 'bass',
    members: [{ name: 'call', parts: [0] }, { name: 'growl', parts: [1] }, { name: 'spare', parts: [] }],
    bars: [['call'], ['growl'], ['call'], [], ['call'], ['growl'], ['call'], []],
  }])
})

test('a piece that casts nothing has no seats, and reading seats changes no event', () => {
  assert.deepEqual(evaluate('setcpm(30)\n$: s("bd*4")').seats(8), [])
  const read = evaluate(PIECE), unread = evaluate(PIECE)
  read.seats(16)
  assert.deepEqual(read.events(16), unread.events(16))
})

test('a part made of two members, and a seat cast again inside arrange()', () => {
  const [seat, ...rest] = evaluate(`setcpm(30)
const one = cast('bass', { a: note("c2"), b: note("g2") }, 'a b')
const two = cast('bass', { b: note("g2"), c: note("e2") }, 'c')
$: arrange([2, silence], [2, stack(one.a, one.b)], [2, two.c]).s("sine")`).seats(12)
  assert.equal(rest.length, 0)
  assert.deepEqual(seat, {
    name: 'bass',
    members: [{ name: 'a', parts: [0] }, { name: 'b', parts: [0] }, { name: 'c', parts: [0] }],
    bars: [[], [], ['a'], ['b'], ['c'], ['c']],
  })
})
