import { expect, test } from 'vitest'
import { ignoredSettings } from '../node/ignored.ts'
import { evaluate } from './index.ts'
import { sendsOf } from './sends.ts'

const PART = `$: note('c2').s('sawtooth')\n`
const read = (code: string) => { const p = evaluate(PART + code); return { mix: p.automation(4)!, events: p.events(4) } }
const buses = (code: string) => read(code).mix.buses
const said = (code: string) => { const p = read(code); return ignoredSettings({ mix: p.mix as any, events: p.events }) }

test('a send names its buses, merges with an earlier one, and moves like any bus setting', () => {
  expect(sendsOf(buses(`mix(1, { send: { 9: 0.3, 8: 0.1 } })\nmix(1, { send: { 8: 0.2 }, gain: 0.5 })\nmix(9, { room: 1 })`)[1])).toEqual([[8, 0.2], [9, 0.3]])
  const lane = sendsOf(buses(`mix(1, { send: { 9: "<0 1>" } })`)[1])[0][1]
  expect([lane.lane[0], lane.lane[Math.round(2.5 / lane.dt)]]).toEqual([0, 1])
  expect(sendsOf(buses(`mix(1, { send: { 9: 0.3 } })\nmix(1, { send: { 9: null } })`)[1])).toEqual([])
})

test('the words and note values of a return arrive whole, in either kind of quotes', () => {
  for (const q of ['"', "'"]) {
    const P = buses(`mix(1, { send: { 9: 1 } })\nmix(9, { room: 1, roomtype: ${q}hall${q}, delay: 0.5, delaysync: ${q}3/16${q} })`)[9]
    expect([P.roomtype, P.delaysync]).toEqual(['hall', '3/16'])
  }
})

test('what cannot be built is refused as the piece is read', () => {
  expect(() => buses(`mix(1, { send: { 1: 0.3 } })`)).toThrow('sends the bus to itself')
  expect(() => buses(`mix(8, { delay: 1, send: { 9: 0.3 } })\nmix(9, { room: 1, send: { 8: 0.3 } })`)).toThrow(/buses \d and \d go round in a loop/)
  // a compressor that listens to the return its own bus feeds is the same loop
  expect(() => buses(`mix(1, { send: { 9: 0.3 }, comp: -20, sidechain: 9 })\nmix(9, { room: 1 })`)).toThrow('loop')
  expect(() => buses(`mix(1, { send: { 9: 0.3 }, comp: -20 })\nmix(9, { room: 1, comp: -20, sidechain: 1 })`)).not.toThrow()
  expect(() => buses(`mix(1, { send: 0.3 })`)).toThrow('names the buses it goes to')
  expect(() => buses(`mix(1, { send: { hall: 0.3 } })`)).toThrow('"hall" is not a bus number')
  expect(() => buses(`mix(9, { room: 1, roomsize: "<1 4>" })`)).toThrow('one value for the whole piece')
  expect(() => buses(`mix(9, { room: "<0 1>", delay: 1, delaytime: "<0.1 0.2>" })`)).not.toThrow()
})

test('a return nothing feeds, settings of an effect it does not have, and a send to nowhere are named', () => {
  expect(said(`mix(1, { send: { 9: 0.3 } })\nmix(9, { room: 1, roomsize: 3, hpf: 200, delay: 0.2, pingpong: 1 })`)).toEqual([])
  expect(said(`mix(9, { room: 1 })`)).toEqual(['mix(9) room (nothing sends to this bus; on a note it is .room())'])
  expect(said(`mix(1, { send: { 9: 0.3 } })\nmix(9, { roomsize: 3 })`)).toEqual(['mix(9) roomsize (the bus has no room: add room: 1)'])
  expect(said(`mix(1, { send: { 9: 0.3 } })`)).toEqual(['mix(1) send 9 (bus 9 has no settings: write mix(9, { room: 1 }) for a reverb, { delay: 1 } for an echo)'])
  expect(said(`mix(1, { send: { 9: 0.3 } })\nmix(9, { comp: -20 })`)).toEqual([])
})
