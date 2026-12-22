// Which rows dip, told on the row that dips and in the names of rows that sound.
import { describe, expect, test } from 'vitest'
import { planLive } from '../live/plan.ts'

const KICK = '// part: Kick\n$: s("bd*4").bank("vosclean")', SNARE = '// part: Snare\n$: s("~ sd ~ sd").bank("vosclean")', HATS = '// part: Hats\n$: s("hh*16").bank("vosclean")'
const BASS = '// part: Bass\n$: note("c2*2").s("sawtooth").orbit(2)', PIANO = '// part: Piano\n$: note("c4").s("triangle").orbit(3)'
const dips = (...lines: string[]) => {
  const { view } = planLive(['setcps(0.5)', ...lines].join('\n'), { seconds: 8 })
  return Object.fromEntries(view.rows.map((r) => [r.name, r.dips ? `${r.dips.with.map((id) => view.rows.find((x) => x.id === id)!.name).join('+')} ${r.dips.db}` : null]))
}
describe('the rows that dip', () => {
  test('by a kick that ducks them itself', () => {
    expect(dips(`${KICK}.duckorbit(2).duckdb(9)`, HATS, BASS, PIANO)).toEqual({ Kick: null, Hats: null, Bass: 'Kick 9', Piano: null })
  })
  test('by a silent copy of the kick and the snare, set a little early: the ones that sound are named', () => {
    const duck = '// part: Duck\n$: s("bd*4").bank("vosclean").gain(0).early(0.003).duckorbit("2:3").duckdb("12:4")'
    expect(dips(KICK, SNARE, HATS, BASS, PIANO, duck)).toEqual({ Kick: null, Snare: null, Hats: null, Bass: 'Kick+Snare 12', Piano: 'Kick+Snare 4', Duck: null })
  })
  test('by a silent trigger of its own rhythm: nothing is named', () => {
    expect(dips(HATS, BASS, '$: s("~ [~ bd]").bank("vosclean").gain(0).duckorbit(2).duckdb(6)')).toMatchObject({ Bass: ' 6' })
  })
})
