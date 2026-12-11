// The studio's page: a project's pieces and takes at the left, the open take's map, lanes, checks and sounds
// in the middle, its code at the right, and the transport along the top.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { barBeat, clock } from '../shared/map.ts'
import type { Project, TakeSummary } from '../shared/types.ts'
import { keepPick, loadTake, takeUrl, watchProject, type TakeData } from './api.ts'
import type { Track } from './audio.ts'
import { CodePane } from './CodePane.tsx'
import { onFrame, player, playerVersion, repaint, watchPlayer } from './frame.ts'
import { Checks, Keys, lengthOf, Pips, SoundsPanel, StatusWords, Takes } from './Panels.tsx'
import { madeAt, rowKeys } from './rows.ts'
import { Stage, type Bars } from './Stage.tsx'
import { currentTheme, keepTheme, type Theme } from './theme.ts'

/** two takes side by side. Blind: which is which is hidden until one is picked. */
interface Comparison { a: string; b: string; blind: boolean; picked: string | null; switches: number; kept: boolean | null }

const LENGTH_WORDS = { form: 'its own length', flag: 'as asked', default: 'the default length' } as const
const LENGTH_TITLES = {
  form: 'The length is the piece\'s own form: the bars after which it comes round, read from its events.',
  flag: 'The length was set with --seconds when the studio was started.',
  default: 'The piece does not say how long it is, so it was rendered at the default length, cut to whole bars.',
} as const

function useTakeData(take: TakeSummary | undefined): { data: TakeData | null; problem: string | null } {
  const [state, setState] = useState<{ id: string; data: TakeData | null; problem: string | null }>({ id: '', data: null, problem: null })
  const id = take ? `${take.piece}\n${take.id}` : ''
  useEffect(() => {
    if (!take) return
    let live = true
    loadTake(take).then(
      (data) => { if (live) setState({ id, data, problem: null }) },
      (e: Error) => { if (live) setState({ id, data: null, problem: e.message }) },
    )
    return () => { live = false }
  }, [id])
  // a take that has been read stays on the page while the next one is on its way
  return { data: state.data && take && state.data.take.piece === take.piece ? state.data : null, problem: state.id === id ? state.problem : null }
}

const trackOf = (take: TakeSummary, data: TakeData | null): Track => ({
  id: take.id, mixUrl: takeUrl(take.piece, take.id, 'mix.wav'), seconds: take.seconds,
  stems: data && data.take.id === take.id ? data.view.rows.filter((r) => r.stem).map((r) => ({ row: r.id, url: takeUrl(take.piece, take.id, r.stem!) })) : [],
  stemGain: 10 ** ((take.stems.playDb - take.stems.fileDb) / 20),
})

export function App() {
  const [project, setProject] = useState<Project | null>(null)
  const [connected, setConnected] = useState(true)
  const [pieceFile, setPieceFile] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [cmp, setCmp] = useState<Comparison | null>(null)
  const [selKey, setSelKey] = useState<string | null>(null)
  const [solo, setSolo] = useState<Set<string>>(new Set())
  const [mute, setMute] = useState<Set<string>>(new Set())
  const [range, setRange] = useState<Bars | null>(null)
  const [looping, setLooping] = useState(false)
  const [theme, setTheme] = useState<Theme>(currentTheme())
  const [keys, setKeys] = useState(false)
  useSyncExternalStore(watchPlayer, playerVersion)

  useEffect(() => watchProject(setProject, setConnected), [])

  const piece = project?.pieces.find((p) => p.file === pieceFile) ?? project?.pieces.find((p) => p.takes.length) ?? project?.pieces[0]
  const takes = piece?.takes ?? []
  const byId = (id: string | null | undefined) => takes.find((t) => t.id === id)
  const open = byId(openId) ?? takes[0]
  // a comparison whose takes are gone (another piece was opened) is over
  const comparing = cmp && byId(cmp.a) && byId(cmp.b) ? cmp : null
  const hidden = Boolean(comparing?.blind && !comparing.picked)
  const shown = comparing ? byId(player.heard === 'b' ? comparing.b : comparing.a) : open
  const { data, problem } = useTakeData(shown)
  const view = data?.view ?? null
  const keysOfRows = useMemo(() => (view ? rowKeys(view) : []), [view])
  const selected = view && selKey !== null ? (keysOfRows.indexOf(selKey) >= 0 ? keysOfRows.indexOf(selKey) : null) : null

  // what is heard of each row: solo wins over mute
  const soloOn = keysOfRows.some((k) => solo.has(k)), muteOn = keysOfRows.some((k) => mute.has(k))
  const heard = keysOfRows.map((k) => (soloOn ? solo.has(k) : !mute.has(k)))
  const allHeard = !soloOn && !muteOn

  // the takes go into the transport: one alone, or two for a comparison
  const aId = comparing ? comparing.a : open?.id
  const bId = comparing ? comparing.b : undefined
  const stemsKnown = data?.take.id === aId
  useEffect(() => {
    const a = byId(aId), b = byId(bId)
    void player.load(a ? trackOf(a, data) : null, b ? trackOf(b, null) : null)
  }, [piece?.file, aId, bId, stemsKnown])
  useEffect(() => {
    if (!view || comparing) return player.setRows(() => true, true)
    const ids = new Map(view.rows.map((r, i) => [r.id, i]))
    player.setRows((row) => heard[ids.get(row) ?? -1] ?? true, allHeard)
  }, [view, heard.join(), Boolean(comparing)])
  const bar = view?.bar ?? 0
  useEffect(() => {
    player.setLoop(looping && range && bar ? { from: range.from * bar, to: range.to * bar } : null)
  }, [looping, range?.from, range?.to, bar, aId, bId])
  useEffect(repaint, [view, hidden])

  // the time and the bar: written to their elements once a frame
  const timeEl = useRef<HTMLSpanElement>(null), beatEl = useRef<HTMLElement>(null)
  useEffect(() => onFrame((t) => {
    if (timeEl.current) timeEl.current.textContent = clock(t)
    if (beatEl.current) { const at = bar ? barBeat(Math.min(t, Math.max(0, (view?.seconds ?? 0) - 1e-3)), bar) : null; beatEl.current.textContent = at ? `${at.bar}.${at.beat}` : '' }
  }), [bar, view?.seconds, hidden])

  const seek = (t: number) => {
    if (range && bar && (t < range.from * bar || t >= range.to * bar)) { setRange(null); setLooping(false) }
    player.seek(t)
  }
  const pickRange = (r: Bars | null) => { setRange(r); setLooping(Boolean(r)) }
  const toggle = (set: Set<string>, put: (s: Set<string>) => void, row: number) => {
    const k = keysOfRows[row]
    if (k === undefined) return
    const next = new Set(set)
    if (next.has(k)) next.delete(k); else next.add(k)
    put(next)
  }
  // another piece starts from its start, with nothing soloed, muted or looped
  const openPiece = (file: string) => {
    if (file === piece?.file) return
    player.pause(); player.seek(0)
    setPieceFile(file); setOpenId(null); setCmp(null); setSelKey(null); setSolo(new Set()); setMute(new Set()); setRange(null); setLooping(false)
  }
  const openTake = (id: string) => { setCmp(null); setOpenId(id === takes[0]?.id ? null : id) }
  const compareWith = (id: string) => { if (open && id !== open.id) { setCmp({ a: open.id, b: id, blind: false, picked: null, switches: 0, kept: null }); player.hear('a') } }
  const shuffle = (c: Comparison): Comparison => {
    const swap = crypto.getRandomValues(new Uint8Array(1))[0] < 128
    return { a: swap ? c.b : c.a, b: swap ? c.a : c.b, blind: true, picked: null, switches: 0, kept: null }
  }
  const hear = (slot: 'a' | 'b') => {
    if (!comparing || player.heard === slot) return
    player.hear(slot)
    setCmp({ ...comparing, switches: comparing.switches + 1 })
  }
  const pick = (slot: 'a' | 'b') => {
    if (!comparing || !piece) return
    const picked = slot === 'a' ? comparing.a : comparing.b
    setCmp({ ...comparing, picked })
    void keepPick({ piece: piece.file, a: comparing.a, b: comparing.b, picked, position: player.position(), switches: comparing.switches })
      .then((kept) => setCmp((c) => (c && c.picked === picked ? { ...c, kept } : c)))
  }

  // the keys. One listener, which reads what is on the page now.
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {})
  onKey.current = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const k = e.key
    const stop = () => e.preventDefault()
    if (k === '?') { stop(); return setKeys((v) => !v) }
    if (k === 'Escape') {
      if (keys) return setKeys(false)
      if (comparing) return setCmp(null)
      if (range) { setRange(null); setLooping(false) }
      return
    }
    if (keys) return
    if (k === ' ') { stop(); return player.toggle() }
    const now = player.position()
    const b = bar ? Math.floor(now / bar + 1e-6) : 0
    if (k === 'Home') { stop(); return seek(0) }
    if ((k === 'ArrowLeft' || k === 'ArrowRight') && view) {
      stop()
      if (e.shiftKey) {
        const r = range ?? { from: Math.min(b, view.bars - 1), to: Math.min(b, view.bars - 1) + 1 }
        const to = Math.max(r.from + 1, Math.min(view.bars, r.to + (range ? (k === 'ArrowRight' ? 1 : -1) : 0)))
        return pickRange({ from: r.from, to })
      }
      // back: to the start of this bar, or of the one before when the playhead is already at a start
      const back = now - b * bar > (player.playing ? 0.35 : 0.02) ? b : b - 1
      return seek(Math.max(0, Math.min(view.seconds, (k === 'ArrowRight' ? b + 1 : back) * bar)))
    }
    if ((k === 'ArrowUp' || k === 'ArrowDown') && view && !hidden) {
      stop()
      const n = view.rows.length
      const next = selected === null ? (k === 'ArrowDown' ? 0 : n - 1) : Math.max(0, Math.min(n - 1, selected + (k === 'ArrowDown' ? 1 : -1)))
      return setSelKey(keysOfRows[next] ?? null)
    }
    if (/^[1-9]$/.test(k) && view && !hidden) { const row = Number(k) - 1; if (row < view.rows.length) setSelKey(keysOfRows[row]); return }
    const low = k.toLowerCase()
    if (low === 'l' && view) {
      if (range) return setLooping(!looping)
      return pickRange({ from: Math.min(b, view.bars - 1), to: Math.min(b, view.bars - 1) + 1 })
    }
    if (comparing) {
      if (low === 'a' || low === 'b') return hear(low)
    } else if (selected !== null && view?.rows[selected].stem) {
      if (low === 's') return toggle(solo, setSolo, selected)
      if (low === 'm') return toggle(mute, setMute, selected)
    }
    if (low === 'c' && open) {
      if (comparing) return setCmp(null)
      const before = takes[takes.findIndex((t) => t.id === open.id) + 1] ?? (takes[0]?.id !== open.id ? takes[0] : undefined)
      if (before) compareWith(before.id)
    }
  }
  useEffect(() => {
    const down = (e: KeyboardEvent) => onKey.current(e)
    // a button that has the focus would press itself when Space comes up
    const up = (e: KeyboardEvent) => { if (e.key === ' ') e.preventDefault() }
    // a control pressed with the pointer gives the focus back, so the keys that follow are the page's
    const letGo = (e: PointerEvent) => { if (e.pointerType && (e.target as Element | null)?.closest?.('button')) requestAnimationFrame(() => (document.activeElement as HTMLElement | null)?.blur?.()) }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('pointerup', letGo)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('pointerup', letGo) }
  }, [])

  if (!project) return <div className="empty"><div><p className="soft">{connected ? 'Opening the project.' : 'The studio\'s server is not answering.'}</p></div></div>

  const status = piece?.status
  const slotName = (id: string) => (comparing ? (comparing.a === id ? 'A' : 'B') : '')
  const takeWords = (t: TakeSummary) => { const w = madeAt(t.madeAt); return `the take from ${w.day ? `${w.day} ` : ''}${w.time}` }
  const residual = shown?.stems.residualDb ?? null
  return (
    <div className="app">
      <div className="bar">
        <span className="name">vos music studio</span>
        <div className="transport">
          <button className="well play" data-testid="play" aria-pressed={player.playing} disabled={!shown || player.loading} onClick={() => player.toggle()}>{player.playing ? 'Pause' : 'Play'}</button>
          <span className="clock" ref={timeEl} data-testid="clock">0:00.0</span>
          {!hidden && view && (
            <span className="facts">
              <span><b ref={beatEl} data-testid="barbeat" /> bar.beat</span>
              <span><b>{Math.round(view.bpm * 10) / 10}</b> BPM</span>
              <span><b data-testid="bars">{view.bars}</b> bars</span>
              {shown && <span title={LENGTH_TITLES[shown.length]}><b>{lengthOf(shown)}</b> {LENGTH_WORDS[shown.length]}</span>}
              {shown && <span><b>{shown.loudness.lufs.toFixed(1)}</b> LUFS</span>}
            </span>
          )}
        </div>
        <span className="grow" />
        {!connected && <span className="state"><i className="dot report" />The studio's server is not answering</span>}
        {range && view && (
          <button className="well" aria-pressed={looping} data-testid="loop" onClick={() => setLooping(!looping)}>
            {range.to - range.from === 1 ? `Loop bar ${range.from + 1}` : `Loop bars ${range.from + 1} to ${range.to}`}
          </button>
        )}
        {!comparing && takes.length > 0 && <button className="well" data-testid="compare-open" disabled={takes.length < 2} title="Compare this take with the one before it" onClick={() => onKey.current(new KeyboardEvent('keydown', { key: 'c' }))}>Compare <kbd>C</kbd></button>}
        <button className="well" data-testid="theme" onClick={() => { const next = theme === 'dark' ? 'light' : 'dark'; keepTheme(next); setTheme(next) }}>{theme === 'dark' ? 'Light' : 'Dark'}</button>
        <button className="well" onClick={() => setKeys(true)}>Keys <kbd>?</kbd></button>
      </div>

      <div className="body" data-bare={!piece}>
        {piece && <aside className="panel rail">
          {project.pieces.length > 1 && (
            <>
              <header><h2>Pieces</h2></header>
              <div className="pieces">
                {project.pieces.map((p) => (
                  <button key={p.file} className="piece" data-testid="piece" aria-current={p.file === piece?.file} onClick={() => openPiece(p.file)}>
                    <span className="file">{p.file}</span>
                    {p.status.state === 'rendering' || p.status.state === 'waiting' ? <i className="dot busy" /> : p.status.state === 'failed' ? <i className="dot report" /> : null}
                  </button>
                ))}
              </div>
            </>
          )}
          {piece && (
            <>
              <header>
                <h2>Takes</h2>
                <span className="faint mono">{takes.length}</span>
              </header>
              {takes.length ? <Takes piece={piece} openId={comparing ? null : open?.id ?? null} slots={comparing && !hidden ? { a: comparing.a, b: comparing.b } : null} onOpen={openTake} onCompare={compareWith} />
                : <p className="soft" style={{ padding: '0 20px 20px' }}>Each save of {piece.file} that renders becomes a take here, newest first.</p>}
            </>
          )}
        </aside>}

        <main className="panel centre">
          {!piece ? (
            <div className="empty" data-testid="empty">
              <div>
                <h1>No pieces yet</h1>
                <p>This folder has no piece in it. A piece is a <code>.js</code> file your coding agent writes, with each part as a statement that starts with <code>$:</code>.</p>
                <p>Put one at the top of <code>{project.folder}</code> and the studio renders it when it is saved. Every save after that is a new take.</p>
              </div>
            </div>
          ) : (
            <>
              {status?.state === 'failed' && (
                <div className="notice" data-testid="failed">
                  <span className="state"><i className="dot report" /><b style={{ fontWeight: 500 }}>{piece.file} did not render as it is saved.</b></span>
                  <p className="words" data-testid="error-words">{status.words}</p>
                  {takes.length > 0 && <p className="soft">The last take that rendered is still here and still plays.</p>}
                </div>
              )}
              {status?.state === 'empty' && <div className="notice"><span className="state"><i className="dot ring" />{piece.file}</span><p className="soft">{status.words}</p></div>}
              {(status?.state === 'rendering' || status?.state === 'waiting') && (
                <div className="notice" data-testid="rendering">
                  <span className="state" style={{ gap: 12 }}>
                    <StatusWords status={status} />
                    {status.state === 'rendering' && status.stage === 'rendering' && status.total ? <Pips done={status.done ?? 0} total={status.total} /> : null}
                  </span>
                  <p className="soft">{takes.length ? `The save of ${piece.file} on disk is becoming a new take.` : `The first take of ${piece.file} is being made. A render is the whole mix, then one more for each part's stem.`}</p>
                </div>
              )}

              {comparing && shown && (
                <div className="compare" data-testid="compare">
                  <span className="title">{comparing.blind ? 'Blind comparison' : 'Comparing'}</span>
                  {(['a', 'b'] as const).map((slot) => {
                    const t = byId(comparing[slot])!
                    return (
                      <button key={slot} className="well slotbtn" data-testid={`hear-${slot}`} aria-pressed={player.heard === slot} onClick={() => hear(slot)}>
                        <b>{slot.toUpperCase()}</b>{hidden ? '' : `${madeAt(t.madeAt).time}  ${t.loudness.lufs.toFixed(1)} LUFS`}
                      </button>
                    )
                  })}
                  <span className="grow" style={{ flex: 1 }} />
                  {hidden && <button className="well" data-testid="pick-a" onClick={() => pick('a')}>I prefer A</button>}
                  {hidden && <button className="well" data-testid="pick-b" onClick={() => pick('b')}>I prefer B</button>}
                  {!hidden && <button className="well" data-testid="blind" onClick={() => { setCmp(shuffle(comparing)); player.hear('a') }}>{comparing.blind ? 'Blind again' : 'Blind'}</button>}
                  <button className="well" data-testid="compare-done" onClick={() => setCmp(null)}>Done</button>
                  <p className="said" data-testid="compare-said">
                    {hidden ? 'Which take is A and which is B was drawn at random. Press A and B to switch at the same place, then say which you prefer.'
                      : comparing.picked ? `You preferred ${slotName(comparing.picked)}, ${takeWords(byId(comparing.picked)!)}. ${slotName(comparing.picked) === 'A' ? 'B' : 'A'} was ${takeWords(byId(comparing.picked === comparing.a ? comparing.b : comparing.a)!)}. ${comparing.kept === null ? '' : comparing.kept ? 'The pick is kept in .vos-music/picks.jsonl.' : 'The pick could not be written down.'}`
                        : 'Press A and B to switch between the two takes at the same place. A louder take tends to win: mind the LUFS.'}
                  </p>
                </div>
              )}

              {hidden ? (
                <div className="hidden-map" data-testid="hidden-map"><p>The map and the code are put away while the comparison is blind.<br />They come back when you have said which take you prefer.</p></div>
              ) : view && shown ? (
                <>
                  <Stage
                    view={view} selected={selected} onSelect={(row) => setSelKey(keysOfRows[row] ?? null)} heard={heard}
                    solo={keysOfRows.map((k) => solo.has(k))} mute={keysOfRows.map((k) => mute.has(k))}
                    onSolo={(row) => toggle(solo, setSolo, row)} onMute={(row) => toggle(mute, setMute, row)} resting={Boolean(comparing)}
                    range={range} looping={looping} onRange={pickRange} onSeek={seek} theme={theme}
                  />
                  {(!allHeard || player.problem) && (
                    <p className="stemnote" data-testid="stemnote">
                      {player.problem ?? (comparing ? 'Solo and mute rest while two takes are compared: a comparison plays the finished mixes.'
                        : player.stemsLoading ? `Reading the stems, ${player.stemsLoading} to go. The mix plays until they are in.`
                          : residual !== null && residual > -60 ? `Solo and mute play this take's stems, taken before the limiter. In this take they do not add up to the mix exactly: what is left between their sum and the mix sits ${Math.abs(residual).toFixed(0)} dB under it, as happens when a bus with saturation is cut across stems.`
                            : 'Solo and mute play this take\'s stems. They are taken before the limiter and add up to the mix as it stood there, so what you hear now is not limited and can sit a little apart from the mix in level.')}
                    </p>
                  )}
                  {data && data.take.id === shown.id && (
                    <div className="under">
                      <Checks groups={data.checks} />
                      <SoundsPanel sounds={data.sounds} />
                    </div>
                  )}
                </>
              ) : takes.length ? (
                <div className="empty"><div><p className="soft">{problem ?? 'Opening the take.'}</p></div></div>
              ) : status?.state === 'idle' ? (
                <div className="empty"><div><p className="soft">No take of {piece.file} yet.</p></div></div>
              ) : null}
            </>
          )}
        </main>

        {piece && <aside className="panel">
          {hidden ? null : data && view && shown ? (
            <>
              <header className="codehead">
                <span className="file">{shown.piece}</span>
                <span className="faint">{piece?.current === shown.id ? 'as it is saved' : `as it was at ${madeAt(shown.madeAt).time}`}</span>
              </header>
              <CodePane code={data.code} view={view} selected={selected} onSelect={(row) => setSelKey(keysOfRows[row] ?? null)} />
            </>
          ) : null}
        </aside>}
      </div>
      {keys && <Keys onClose={() => setKeys(false)} />}
    </div>
  )
}
