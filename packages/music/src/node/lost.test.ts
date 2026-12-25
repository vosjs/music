import { describe, expect, test } from 'vitest'
import { keepPage, pageLost } from './lost.ts'

const LOST = 'voice render failed: page.evaluate: Target page, context or browser has been closed'
/** a job that fails with each message in turn, then gives 'audio' */
const failing = (...messages: string[]) => {
  const run = { count: 0, job: async () => { const m = messages[run.count++]; if (m) throw new Error(m); return 'audio' } }
  return run
}

describe('a render that loses its page', () => {
  test('is run again in a new page', async () => {
    const r = failing(LOST, LOST)
    expect(await keepPage(r.job, () => true)).toBe('audio')
    expect(r.count).toBe(3)
  })
  test('is given up after three runs, with its own error', async () => {
    const r = failing(LOST, LOST, LOST, LOST)
    await expect(keepPage(r.job, () => true)).rejects.toThrow('has been closed')
    expect(r.count).toBe(3)
  })
  test('is not run again when the browser is gone, or when the piece is at fault', async () => {
    const gone = failing(LOST), wrong = failing('voice render failed: page.evaluate: no such sound')
    await expect(keepPage(gone.job, () => false)).rejects.toThrow('has been closed')
    await expect(keepPage(wrong.job, () => true)).rejects.toThrow('no such sound')
    expect([gone.count, wrong.count]).toEqual([1, 1])
    expect(pageLost(undefined)).toBe(false)
  })
})
