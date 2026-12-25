import { describe, expect, test } from 'vitest'
import { LEAD_MOST, leadAfter } from './clock.ts'

const USUAL = 0.2

describe('how far ahead of the clock a player builds', () => {
  test('beats on time leave the usual lead as it is', () => {
    let lead = USUAL
    for (let i = 0; i < 500; i++) lead = leadAfter(lead, 0.02, USUAL)
    expect(lead).toBe(USUAL)
  })

  test('a beat that came late is covered the next time, with room to spare', () => {
    // a page's thread held for 300 ms
    expect(leadAfter(USUAL, 0.3, USUAL)).toBeCloseTo(0.8, 6)
    // a hidden page's timers, once a second
    const hidden = leadAfter(USUAL, 1, USUAL)
    expect(hidden).toBeGreaterThan(1 + USUAL)
    expect(hidden).toBeLessThanOrEqual(LEAD_MOST)
  })

  test('it never builds further ahead than its most, and a shorter gap does not bring it down at once', () => {
    expect(leadAfter(USUAL, 30, USUAL)).toBe(LEAD_MOST)
    expect(leadAfter(1.4, 0.15, USUAL)).toBe(1.4)
  })

  test('beats on time bring it back, half way in ten seconds', () => {
    let lead = 1.2
    for (let i = 0; i < 500; i++) lead = leadAfter(lead, 0.02, USUAL)
    expect(lead).toBeCloseTo(USUAL + 0.5, 3)
    for (let i = 0; i < 5000; i++) lead = leadAfter(lead, 0.02, USUAL)
    expect(lead).toBeLessThan(USUAL + 0.001)
  })

  test('a beat with no time since the last changes nothing', () => {
    expect(leadAfter(0.9, 0, USUAL)).toBe(0.9)
    expect(leadAfter(0.9, -1, USUAL)).toBe(0.9)
  })
})
