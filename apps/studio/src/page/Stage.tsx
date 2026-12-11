// The map and, under it, the lanes of the selected part, with the playhead across both.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { barBeat, clock } from '../shared/map.ts'
import type { View } from '../shared/types.ts'
import { barOfX, GUTTER, LANES, noteName as nameOf, paintLanes, paintMap, ROW, RULER, scaleOf, timeOfX, xOfTime, type Ink } from './draw.ts'
import { onFrame } from './frame.ts'

export interface Bars { from: number; to: number }

interface Props {
  view: View
  selected: number | null
  onSelect(row: number): void
  /** per row: heard now, soloed, muted */
  heard: boolean[]
  solo: boolean[]
  mute: boolean[]
  onSolo(row: number): void
  onMute(row: number): void
  /** solo and mute rest (a comparison plays mixes) */
  resting: boolean
  range: Bars | null
  looping: boolean
  onRange(range: Bars | null): void
  onSeek(seconds: number): void
  theme: string
}

function readInk(): Ink {
  const css = getComputedStyle(document.documentElement)
  return { ink: css.getPropertyValue('--ink-rgb'), ground: css.getPropertyValue('--ground-rgb'), sans: css.getPropertyValue('--sans'), mono: css.getPropertyValue('--mono') }
}

export function Stage({ view, selected, onSelect, heard, solo, mute, onSolo, onMute, resting, range, looping, onRange, onSeek, theme }: Props) {
  const plot = useRef<HTMLDivElement>(null)
  const map = useRef<HTMLCanvasElement>(null)
  const lanes = useRef<HTMLCanvasElement>(null)
  const head = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [fonts, setFonts] = useState(0)
  const [readout, setReadout] = useState('')
  const drag = useRef<{ bar: number; moved: boolean } | null>(null)

  useLayoutEffect(() => {
    const el = plot.current!
    const measure = () => setWidth(Math.floor(el.clientWidth))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // the canvases write their words in the page's faces: paint again once those have arrived
  useEffect(() => { void document.fonts.ready.then(() => setFonts((n) => n + 1)) }, [])

  const seconds = range ? { from: range.from * view.bar, to: Math.min(range.to * view.bar, view.seconds) } : null
  useLayoutEffect(() => {
    if (!width || !map.current || !lanes.current) return
    const ink = readInk()
    paintMap(map.current, view, width, ink, { selected, range: seconds, looping, quiet: heard.map((h) => !h) })
    paintLanes(lanes.current, view, selected === null ? null : view.lanes[selected] ?? null, width, ink, { range: seconds, looping })
  }, [view, width, selected, range?.from, range?.to, looping, heard.join(), theme, fonts])

  useEffect(() => {
    if (!width) return
    const s = scaleOf(view, width)
    return onFrame((t) => { if (head.current) head.current.style.transform = `translateX(${xOfTime(Math.min(t, view.seconds), s).toFixed(2)}px)` })
  }, [view, width])

  const at = (e: { clientX: number; clientY: number }, el: HTMLElement, inset = 0) => {
    const box = el.getBoundingClientRect()
    return { x: e.clientX - box.left - inset, y: e.clientY - box.top }
  }
  const scale = () => scaleOf(view, Math.max(1, width))

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const { x, y } = at(e, e.currentTarget)
    if (y < RULER) {
      // the ruler: a press picks a bar, a drag picks a stretch of bars to loop
      drag.current = { bar: barOfX(x, scale(), view.bars), moved: false }
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }
    const row = Math.floor((y - RULER) / ROW)
    if (row >= 0 && row < view.rows.length) onSelect(row)
    onSeek(timeOfX(x, scale(), view.seconds))
  }
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const { x, y } = at(e, e.currentTarget)
    const s = scale()
    const d = drag.current
    if (d) {
      const b = barOfX(x, s, view.bars)
      if (b !== d.bar) d.moved = true
      if (d.moved) onRange({ from: Math.min(d.bar, b), to: Math.max(d.bar, b) + 1 })
      return
    }
    const b = barOfX(x, s, view.bars)
    const row = Math.floor((y - RULER) / ROW)
    const t = timeOfX(x, s, view.seconds)
    const where = barBeat(t, view.bar)
    if (y < RULER || row < 0 || row >= view.rows.length) return setReadout(`bar ${b + 1}  ${clock(t)}`)
    const r = view.rows[row], n = view.counts[row][b], fill = Math.round(view.cells[row][b] * 100)
    setReadout(`${r.name}  bar ${where.bar}  ${n} ${r.kind === 'notes' ? (n === 1 ? 'note' : 'notes') : n === 1 ? 'hit' : 'hits'}  fills ${fill}%`)
  }
  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (!d.moved) onSeek(Math.min(d.bar * view.bar, view.seconds))
    e.currentTarget.releasePointerCapture(e.pointerId)
  }
  const laneDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const { x } = at(e, e.currentTarget, GUTTER)
    if (e.button === 0 && x >= 0) onSeek(timeOfX(x, scale(), view.seconds))
  }

  const chosen = selected === null ? null : view.rows[selected]
  const lane = selected === null ? null : view.lanes[selected]
  const unpitched = chosen && lane?.kind === 'notes' ? chosen.events - lane.notes.length : 0
  return (
    <div className="stage" data-testid="stage">
      <div className="map">
        <div className="names">
          <div className="head">{view.rows.length} {view.rows.length === 1 ? 'part' : 'parts'}</div>
          {view.rows.map((r, i) => (
            <div className="rowname" key={r.id} data-testid="row" data-selected={selected === i} data-quiet={!heard[i]}>
              <button className="pick" onClick={() => onSelect(i)} title={r.labelled ? `${r.name}: ${r.events} events` : `${r.name}: a statement with no part label, ${r.events} events`}>
                <span className="n">{i < 9 ? i + 1 : ''}</span>
                <span className={r.labelled ? 'label' : 'label unnamed'}>{r.name}</span>
                {r.stem === null && <span className="tag">{r.events ? 'silent' : 'no events'}</span>}
              </button>
              {r.stem !== null && (
                <span className="sm" data-on={solo[i] || mute[i]}>
                  <button className="well small" aria-pressed={solo[i]} disabled={resting} onClick={() => onSolo(i)}>Solo</button>
                  <button className="well small" aria-pressed={mute[i]} disabled={resting} onClick={() => onMute(i)}>Mute</button>
                </span>
              )}
            </div>
          ))}
        </div>
        <div className="plot" ref={plot} data-testid="plot" data-bars={view.bars} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={() => setReadout('')}>
          <canvas ref={map} height={RULER + view.rows.length * ROW} />
        </div>
      </div>
      <div className="lanehead">
        {chosen ? (
          <>
            <h2 data-testid="lane-title">{chosen.name}</h2>
            <span className="soft">
              {lane?.kind === 'notes' ? `${lane.notes.length} notes, from ${nameOf(lane.low)} to ${nameOf(lane.high)}` : `${chosen.events} hits on ${lane?.kind === 'hits' ? lane.sounds.length : 0} ${lane?.kind === 'hits' && lane.sounds.length === 1 ? 'sound' : 'sounds'}`}
              {unpitched > 0 ? `, and ${unpitched} hits with no pitch that this lane does not draw` : ''}
            </span>
          </>
        ) : (
          <span className="soft">Select a part to see its notes. Press 1 to 9, or click a row.</span>
        )}
        <span className="readout" data-testid="readout">{readout}</span>
      </div>
      <div className="lanes" onPointerDown={laneDown} data-testid="lanes" data-kind={lane?.kind ?? 'none'}>
        <canvas ref={lanes} height={LANES} />
      </div>
      <div className="playhead" ref={head} data-testid="playhead" />
    </div>
  )
}

