// The smaller surfaces: the takes of a piece, what the checks say, what the take played, and the keys.
import { useState } from 'react'
import type { CheckGroup, Finding, PieceState, PieceSummary, Sounds, TakeSummary } from '../shared/types.ts'
import { madeAt } from './rows.ts'

export const lengthOf = (t: TakeSummary) => `${t.seconds.toFixed(1)} s`

export function StatusWords({ status }: { status: PieceState }) {
  if (status.state === 'rendering') {
    const words = status.stage === 'reading' ? 'Reading the piece' : status.stage === 'checking' ? 'Running the checks' : status.stage === 'writing' ? 'Writing the take' : `Rendering: ${status.done ?? 0} of ${status.total ?? 0} done`
    return <span className="state" data-testid="status"><i className="dot busy" />{words}</span>
  }
  if (status.state === 'waiting') return <span className="state" data-testid="status"><i className="dot ring" />Waiting for the render before it</span>
  if (status.state === 'failed') return <span className="state" data-testid="status"><i className="dot report" />Did not render</span>
  if (status.state === 'empty') return <span className="state" data-testid="status"><i className="dot ring" />Nothing plays yet</span>
  return null
}

/** one pip per render of the take: the full mix, a stem per part, the returns. A count, never a percentage. */
export function Pips({ done, total }: { done: number; total: number }) {
  return <span className="pips" aria-hidden="true">{Array.from({ length: total }, (_, i) => <i key={i} className={i < done ? 'done' : ''} />)}</span>
}

interface TakesProps {
  piece: PieceSummary
  openId: string | null
  /** in a comparison: the takes in slots A and B, or null where the slots are not to be told */
  slots: { a: string; b: string } | null
  onOpen(id: string): void
  onCompare(id: string): void
}

export function Takes({ piece, openId, slots, onOpen, onCompare }: TakesProps) {
  return (
    <div className="takes" data-testid="takes">
      {piece.takes.map((t, i) => {
        const when = madeAt(t.madeAt)
        const slot = slots ? (slots.a === t.id ? 'A' : slots.b === t.id ? 'B' : '') : ''
        return (
          <div className="take" key={t.id} data-testid="take" data-id={t.id} data-open={t.id === openId}>
            <button className="open" onClick={() => onOpen(t.id)}>
              <span className="when">
                {slot && <span className="slot">{slot}</span>}
                <b>{when.time}</b>
                <span>{when.day ? `${when.day}  ` : ''}{lengthOf(t)}  {t.bars} bars</span>
              </span>
              <p className="change" data-testid="change">{t.change}</p>
              {(piece.current === t.id || i === 0) && (
                <span className="marks">
                  {i === 0 && <span className="state"><i className="dot full" />Newest</span>}
                  {piece.current === t.id && <span className="state"><i className="dot ring" />The file as it is saved</span>}
                </span>
              )}
            </button>
            {t.id !== openId && !slots && <button className="well small versus" onClick={() => onCompare(t.id)}>Compare</button>}
          </div>
        )
      })}
    </div>
  )
}

const DOT: Record<Finding['result'], string> = { outside: 'dot full', advice: 'dot', inside: 'dot ring', unmeasured: 'dot ring' }
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function Group({ group }: { group: CheckGroup }) {
  const [all, setAll] = useState(false)
  const outside = group.findings.filter((f) => f.result === 'outside')
  const advice = group.findings.filter((f) => f.result === 'advice')
  const inside = group.findings.filter((f) => f.result === 'inside')
  const unmeasured = group.findings.filter((f) => f.result === 'unmeasured')
  const shown = [...outside, ...advice, ...(all ? [...inside, ...unmeasured] : [])]
  const rest = inside.length + unmeasured.length
  return (
    <section className="group" data-testid="check-group">
      <h3>{group.name}</h3>
      <p className="about">
        {group.problem ?? [
          outside.length ? `${count(outside.length, 'finding is', 'findings are')} outside a target.` : 'Nothing is outside its target.',
          advice.length ? `${count(advice.length, 'finding sits', 'findings sit')} apart from a reference.` : '',
          group.about,
        ].filter(Boolean).join(' ')}
      </p>
      {shown.length > 0 && (
        <ul className="findings">
          {shown.map((f, i) => (
            <li className="finding" key={i} data-result={f.result}>
              <i className={DOT[f.result]} title={f.result === 'outside' ? 'Outside its target' : f.result === 'advice' ? 'Apart from a reference' : f.result === 'inside' ? 'Inside its target' : 'Not measured'} />
              <span>{f.sentence}</span>
              <span className="more">{[f.target, f.note].filter(Boolean).join(' ')}</span>
            </li>
          ))}
        </ul>
      )}
      {rest > 0 && (
        <button className="well small fold" onClick={() => setAll(!all)}>
          {all ? 'Show less' : `Show the ${[inside.length ? `${inside.length} inside` : '', unmeasured.length ? `${unmeasured.length} not measured` : ''].filter(Boolean).join(' and ')}`}
        </button>
      )}
    </section>
  )
}

export function Checks({ groups }: { groups: CheckGroup[] }) {
  return (
    <div data-testid="checks">
      <h2>Checks</h2>
      <p className="lead">What can be measured without ears. Every line is advice: a take can sit inside every target and still sound wrong, and outside one and be right.</p>
      {groups.map((g) => <Group key={g.name} group={g} />)}
    </div>
  )
}

export function SoundsPanel({ sounds }: { sounds: Sounds }) {
  const free = (l: string) => l === 'CC0 1.0' || l === 'Unlicense'
  const credit = sounds.played.filter((s) => !free(s.license))
  const line = sounds.synthOnly && !sounds.missing.length
    ? 'CC0 throughout: this take plays only the engine\'s own synths, and no sound file at all.'
    : sounds.cc0
      ? `CC0 throughout: every one of the ${count(sounds.played.length, 'sound', 'sounds')} this take played is CC0 or in the public domain (the Unlicense).`
      : `Not CC0 throughout: ${[
          credit.length ? `${count(credit.length, 'sound carries', 'sounds carry')} another licence` : '',
          sounds.packs.length ? `${count(sounds.packs.length, 'pack comes', 'packs come')} from outside the engine` : '',
          sounds.played.some((s) => s.changed) ? 'a sound file is not the one the engine lists' : '',
        ].filter(Boolean).join(', and ')}.`
  return (
    <div data-testid="sounds">
      <h2>Sounds</h2>
      <p className="lead">What this take played, read from the render's own record.</p>
      <p className="soundline cc0" data-testid="cc0"><i className={sounds.cc0 ? 'dot ring' : 'dot full'} /><span>{line}</span></p>
      {sounds.set && <p className="soft soundline">The render was held to the {sounds.set} sound set.</p>}
      {sounds.missing.length > 0 && <p className="soundline">No sound answers to {sounds.missing.join(', ')}, so those events are silent.</p>}
      <ul className="soundlist">
        {sounds.played.map((s) => (
          <li key={s.sound}>
            <span className="s">{s.sound}</span>
            <span className="l">{s.license === 'unknown' ? 'licence not known' : s.license}{s.files > 1 ? `  ${s.files} files` : ''}</span>
            {(!free(s.license) || s.changed) && <span className="c">{s.changed ? 'Not the file the engine lists under this name. ' : ''}{!free(s.license) ? s.credit : ''}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

const KEYS: [string, string][] = [
  ['Space', 'Play or pause'],
  ['Left, Right', 'Back or on by a bar'],
  ['Home', 'Back to the start'],
  ['Shift + Left, Right', 'Shrink or grow the looped bars'],
  ['L', 'Loop the chosen bars, or let them go'],
  ['1 to 9', 'Select a part'],
  ['Up, Down', 'The part above or below'],
  ['S, M', 'Solo or mute the selected part'],
  ['C', 'Compare with the take before'],
  ['A, B', 'In a comparison, hear A or B'],
  ['Escape', 'Leave the comparison, or let the loop go'],
  ['?', 'Show or hide these keys'],
]

export function Keys({ onClose }: { onClose(): void }) {
  return (
    <div className="scrim" onClick={onClose} data-testid="keys">
      <div className="keys" role="dialog" aria-label="Keys" onClick={(e) => e.stopPropagation()}>
        <h2>Keys</h2>
        <dl>{KEYS.map(([k, what]) => [<dt key={k}>{k}</dt>, <dd key={`${k}d`}>{what}</dd>])}</dl>
        <footer><button className="well" onClick={onClose}>Close</button></footer>
      </div>
    </div>
  )
}
