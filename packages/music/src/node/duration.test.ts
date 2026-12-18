import { expect, test } from 'vitest'
import { pieceFacts } from '../checks/facts.ts'
import { soundingEvents } from '../checks/sounding.ts'
import { provenanceOf } from './piece.ts'
import type { RenderEventsResult } from './render.ts'

test.each([194.645669, 103 * 240 / 127, 12.345674])('keeps the same duration in every sidecar at %s seconds', (seconds) => {
  const code = "setcpm(127/4)\n$: note('f2').s('sine')"
  const render = { played: [], sampleRate: 48000, browser: 'test', sounds: { set: 'cc0', version: 'test' } } as unknown as RenderEventsResult
  const p = provenanceOf(code, render, 1, seconds)
  expect(p.seconds).toBe(seconds)
  expect(pieceFacts(code, seconds).seconds).toBe(p.seconds)
  expect(soundingEvents(code, seconds).seconds).toBe(p.seconds)
})
