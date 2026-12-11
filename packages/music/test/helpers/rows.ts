// A measured row held to its target. Each measurement in these tests is one row:
//
//   step | probe | measured | target | ok
//
// and each row is an assertion that fails with the measured value and the target in its message. A test
// holds several rows; all of them are checked before the test fails (soft assertions).
//
// VOS_MUSIC_ROWS=1 prints the table of a test file when it ends.
import { expect } from 'vitest'

export interface Row { step: string; probe: string; measured: string; target: string; ok: boolean; miss?: string }

const rows: Row[] = []

/**
 * Hold one row to its target.
 *
 * `known.miss` marks a row that is known to miss its target, and says why. Such a row is asserted the other
 * way round (it must still miss), so a change that makes it meet its target is seen and the mark comes off.
 */
export function row(step: string, probe: string, measured: string, target: string, ok: boolean, known?: { miss: string }) {
  rows.push({ step, probe, measured, target, ok, miss: known?.miss })
  if (known) expect.soft(ok, `${step} | ${probe}: marked as a known miss (${known.miss}), but it measured ${measured} against the target ${target} and meets it now: take the mark off`).toBe(false)
  else expect.soft(ok, `${step} | ${probe}: measured ${measured}, target ${target}`).toBe(true)
}

/** call in afterAll: prints the rows of this file as a table when VOS_MUSIC_ROWS is set */
export function printRows(title: string) {
  if (!process.env.VOS_MUSIC_ROWS) return
  const out = [`\n${title}`, '| step | probe | measured | target | ok |', '|---|---|---|---|---|']
  for (const r of rows) out.push(`| ${r.step} | ${r.probe} | ${r.measured} | ${r.target} | ${r.ok ? 'yes' : r.miss ? `no (known: ${r.miss})` : 'NO'} |`)
  const met = rows.filter((r) => r.ok).length, known = rows.filter((r) => !r.ok && r.miss).length
  out.push(`${met}/${rows.length} within target, ${known} known misses, ${rows.length - met - known} failing`)
  console.log(out.join('\n'))
}
