// The take's code, read and never edited. The statements of the selected part are shaded; while the take
// plays, a dot stands beside each statement whose part is sounding now. A click on a statement selects its part.
import { useEffect, useMemo, useRef } from 'react'
import type { View } from '../shared/types.ts'
import { onFrame, player } from './frame.ts'
import { soundingOf, sounds, splitComment } from './rows.ts'

interface Props {
  code: string
  view: View
  selected: number | null
  onSelect(row: number): void
}

export function CodePane({ code, view, selected, onSelect }: Props) {
  const lines = useMemo(() => code.replace(/\n$/, '').split('\n'), [code])
  // for each line, the row its statement belongs to and the statement's part
  const owner = useMemo(() => {
    const row = new Map<number, number>(), first = new Map<number, number>()
    view.rows.forEach((r, i) => r.statements.forEach((s) => {
      for (let l = s.from; l <= s.to; l++) row.set(l, i)
      first.set(s.line, s.part)
    }))
    return { row, first }
  }, [view])
  const spans = useMemo(() => soundingOf(view), [view])
  const box = useRef<HTMLDivElement>(null)

  // the dots: written to the elements once a frame, only where one changed
  useEffect(() => {
    const dots = [...(box.current?.querySelectorAll<HTMLElement>('.live[data-part]') ?? [])].map((el) => ({ el, part: Number(el.dataset.part), on: false }))
    return onFrame((t) => {
      for (const d of dots) {
        const on = sounds(spans.get(d.part), t)
        if (on !== d.on) { d.on = on; d.el.dataset.on = String(on) }
      }
    })
  }, [spans, lines])

  // the selected part's first statement is brought into view
  useEffect(() => {
    if (selected === null) return
    const line = view.rows[selected]?.statements[0]?.from
    if (line) box.current?.querySelector(`[data-line="${line}"]`)?.scrollIntoView({ block: 'center' })
  }, [selected, view])

  return (
    <div className="code" ref={box} data-testid="code" data-playing={player.playing}>
      {lines.map((text, i) => {
        const n = i + 1
        const row = owner.row.get(n)
        const part = owner.first.get(n)
        const [src, comment] = splitComment(text)
        const mark = /^(\s*)(\$:)(.*)$/s.exec(src)
        return (
          <div key={n} data-line={n} data-row={row} className={`line${row !== undefined ? ' part' : ''}${row !== undefined && row === selected ? ' sel' : ''}`} onClick={row !== undefined ? () => onSelect(row) : undefined}>
            {part !== undefined ? <span className="live" data-part={part} data-on="false" /> : <span />}
            <span className="num">{n}</span>
            <span className="src">
              {mark ? <>{mark[1]}<span className="k">{mark[2]}</span>{mark[3]}</> : src}
              {comment && <span className="c">{comment}</span>}
            </span>
          </div>
        )
      })}
    </div>
  )
}
