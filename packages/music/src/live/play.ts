// A piece played as it is read: the engine's own pass run in a running AudioContext, its voices built a
// stretch ahead of the clock (LiveRun, src/voice/engine.ts), so a piece sounds a moment after it is planned and
// a change to its code is heard at the next stretch.
//
// The sound is the engine's: the same events, buses, sends and master chain a render builds, and
// then the file's limiter (limiter.ts), so a loud piece does not clip. The level a file is given is found from
// the whole of it, which a player has not heard: it plays the piece at the level it is written at, unless it is
// told (trim). What a render computes with time to
// spare, a player computes against the clock, so the notes the compiled kernel plays (src/voice/compiled) are
// what make a full piece fit; the rest are the node graph's, as in a render.
//
// A change of plan (swap) is a second pass in the same context, taking over on a stretch boundary: the pass
// that was playing builds nothing from there on and what it has sounding rings out through its own buses,
// and the new pass plays from that piece time on. Nothing is cut and nothing is crossfaded. A move to another
// place (play, pause) is the other kind of change: what is sounding is cut, and a new pass starts there, with the
// notes that are held at that place picked up part way through (src/voice/late.ts).
//
// A row is heard or not through a gate on each of its voices (hear): the voices go on, so a row comes back
// mid-note, and what a row sends to a reverb or a delay goes with it.
//
// playLive() does not patch AudioNode (the exact summing a render uses, src/voice/junction.ts): a player's
// output is not held to the bit.
import { soundFile } from '../sounds/files.ts'
import { hostedSoundUrl, SOUNDS_HOST } from '../sounds/hosted.ts'
import { SampleMap, SOUNDS_PATH } from '../sounds/samples.ts'
import { type EngineInput, LIVE_AHEAD, LIVE_WINDOW, type LiveRun, renderEngine } from '../voice/engine.ts'
import { resolveEvents } from '../voice/resolve.ts'
import '../voice/worklets/vcf.ts'
import '../voice/worklets/vco.ts'
import '../voice/worklets/modal-synth.ts'
import '../voice/worklets/pluck-synth.ts'
import '../voice/worklets/fm.ts'
import '../voice/worklets/voice.ts'
import '../voice/worklets/wavetable.ts'
import { limiterDelay, limiterNode, limiterSettings } from './limiter.ts'
import { type LivePlan, PieceError } from './plan.ts'

/** a stretch of the piece that goes round, seconds; `true` is the whole piece */
export type LiveLoop = boolean | [number, number] | null

export interface PlayOptions {
  /** the context to play in (one of the player's own, at 48 kHz, when not given; stop() closes only its own) */
  context?: AudioContext
  /** where the player's sound goes (the context's destination when not given) */
  destination?: AudioNode
  /** the piece time to start from, seconds */
  from?: number
  /** fetch the piece's sounds and stand ready, without a sound: play() starts it */
  paused?: boolean
  loop?: LiveLoop
  /** play the notes the compiled kernel can play with it (on unless false) */
  compiled?: boolean
  /** hold the sound under the piece's ceiling (`master({ ceiling, limitrelease })`), as a file is held (on unless
   *  false). It passes the sound on 3 ms late. */
  limit?: boolean
  /** the level the piece is played at, dB, before the limiter: 0 unless given. The `trimDb` finishMaster answers
   *  for the piece plays it at the level of that file. */
  trim?: number
  /** where the sound set is published (the set's own host when not given) */
  base?: string
  seed?: number
  fetch?: typeof fetch
  /** how many of a plan's sound files have arrived */
  onSounds?: (done: number, total: number) => void
  /** the piece ran to its end (a looped piece never does) */
  onEnd?: () => void
}

/** what a plan's sounds said when they arrived */
export interface LiveLoaded {
  loadMs: number
  /** sounds the set has no file for (their events are left out), and files that did not arrive */
  missing: string[]
  failed: string[]
}
/** what a start says */
export interface LiveStarted extends LiveLoaded {
  /** the piece time the pass plays from, and the context time that sounds at */
  from: number
  at: number
  /** the engine's own setup, ms */
  setupMs: number
}

export interface LivePlayer {
  readonly context: AudioContext
  /** what the first plan's sounds said */
  readonly loaded: LiveLoaded
  /** what the first start said (null for a player made paused) */
  readonly started: LiveStarted | null
  readonly playing: boolean
  /** the piece time that is sounding, or that the player rests at, seconds */
  position(): number
  /** Play from a piece time (where the player rests when not given), with a stretch going round when one is
   *  given. What is sounding is cut. */
  play(from?: number, loop?: LiveLoop): Promise<LiveStarted>
  /** Stop the sound where it is. */
  pause(): Promise<void>
  /** Play another plan from the next stretch on, what is sounding left to ring out. The rows named in `cut` are
   *  the exception: what they are sounding is shut where the new plan takes over, and the new plan picks their
   *  held notes up part way through, so a row whose sound or notes changed is heard changed at once and not
   *  at its next note. A player at rest keeps
   *  the plan for its next play and answers null. Changes asked for while one is under way are taken in order. */
  swap(plan: LivePlan, how?: { cut?: number[] }): Promise<LiveStarted | null>
  /** the stretch that goes round, from the next stretch on */
  setLoop(loop: LiveLoop): Promise<void>
  /** the rows that are heard (every row when null): the others' voices go on, silent */
  hear(rows: number[] | null): void
  /** A level a row, as a gain (1: as written; rows not named are as written; null: every row as written). It is
   *  a level on voices that are already sounding, so it is heard at once, with no new pass. */
  setLevels(levels: Record<number, number> | null): void
  /** the level the piece is played at, dB, before the limiter (see PlayOptions.trim) */
  setTrim(db: number): void
  /** stop the sound for good (and close the context, when it is the player's own) */
  stop(): Promise<void>
}

let hosted: SampleMap | undefined
const hostedMap = () => (hosted ??= new SampleMap((path) => !!soundFile(path)).init())

/** how far ahead of the clock the first note of a pass is set, seconds */
const LEAD = 0.12
/** how long a pass that was taken over is left to ring out, seconds */
const RING = 12
/** how long before a round ends its next round is made ready, seconds */
const LOOP_AHEAD = 1
/** how fast a row is opened or shut, and a cut pass let go: a time constant, seconds */
const GATE_TC = 0.008

/** the worklet modules each context has: a second player in one finds them there */
const modulesOf = new WeakMap<BaseAudioContext, Set<string>>()
const linear = (db: number) => (Number.isFinite(db) ? 10 ** (db / 20) : 1)

interface Pass { run: LiveRun; out: GainNode; at: number; from: number; seconds: number; until?: number }
type Take = 'over' | { from: number; at?: number }

/** Play a planned piece. Resolves when its first notes are set (or, paused, when its sounds are in). */
export async function playLive(plan: LivePlan, opts: PlayOptions = {}): Promise<LivePlayer> {
  const own = !opts.context
  const ctx = opts.context ?? new AudioContext({ sampleRate: 48000, latencyHint: 'playback' })
  const seed = opts.seed ?? 1
  const get = opts.fetch ?? fetch
  let modules = modulesOf.get(ctx)!
  if (!modules) modulesOf.set(ctx, (modules = new Set()))
  const files = new Map<string, Promise<AudioBuffer | null>>()
  const master = ctx.createGain()
  master.gain.value = linear(opts.trim ?? 0)
  const limiter = opts.limit === false ? null : await limiterNode(ctx)
  const last = limiter ?? master
  if (limiter) master.connect(limiter)
  last.connect(opts.destination ?? ctx.destination)
  /** how late the limiter passes the sound on, seconds */
  const late = limiter ? limiterDelay(ctx.sampleRate) / ctx.sampleRate : 0
  /** a plan's ceiling and release, from the context time its pass takes over */
  const limits = (plan: LivePlan, at: number) => {
    const s = limiterSettings(plan.mix?.master)
    for (const k of ['ceiling', 'release'] as const) limiter?.parameters.get(k)!.setValueAtTime(s[k], at)
  }
  let cur: Pass | null = null
  /** a looped piece near the end of a round: the round still sounding, while `cur` is the next, waiting for it */
  let ending: Pass | null = null
  let plans: LivePlan = plan
  let loop: LiveLoop = opts.loop ?? null
  let playing = false
  let rest = Math.max(0, opts.from ?? 0)
  let stopped = false
  let roundTimer: ReturnType<typeof setTimeout> | undefined
  let endTimer: ReturnType<typeof setTimeout> | undefined
  /** how long the last pass took from its begin to its first stretch standing built, seconds */
  let building = 0.05
  // the rows that are heard, and every gate that stands (a voice's, with the row it belongs to)
  let heard: Set<number> | null = null
  const gates = new Map<GainNode, number | undefined>()
  const open = (row: number | undefined) => !heard || (row !== undefined && heard.has(row))
  // a level a row beside it (see setLevels): what a gate lets through when it is open
  let levels: Record<number, number> | null = null
  const through = (row: number | undefined) => (!open(row) ? 0 : row === undefined ? 1 : Math.max(0, Math.min(4, levels?.[row] ?? 1)))
  /** how fast a row's level is moved: slower than a gate, so a dragged level does not zipper */
  const LEVEL_TC = 0.02

  const range = (p: LivePlan): [number, number] | null => (loop === true ? [0, p.seconds] : Array.isArray(loop) && loop[1] - loop[0] > 0.01 ? [Math.max(0, loop[0]), Math.min(p.seconds, loop[1])] : null)
  const endOf = (p: Pass) => p.at + ((p.until ?? p.seconds) - p.from)

  const file = (url: string) => {
    let f = files.get(url)
    if (!f) {
      f = (async () => {
        try {
          if (!url.startsWith(SOUNDS_PATH)) return null
          const r = await get(hostedSoundUrl(url.slice(SOUNDS_PATH.length), opts.base ?? SOUNDS_HOST))
          return r.ok ? await ctx.decodeAudioData(await r.arrayBuffer()) : null
        } catch { return null }
      })()
      files.set(url, f)
    }
    return f
  }
  /** a plan's events as the engine plays them, and its sound files in hand (once a plan) */
  const sounds = new WeakMap<LivePlan, Promise<{ play: EngineInput['events']; bounces: EngineInput['bounces']; rooms: EngineInput['rooms']; buffers: (AudioBuffer | null)[] } & LiveLoaded>>()
  const load = (plan: LivePlan) => {
    let l = sounds.get(plan)
    if (!l) {
      l = (async () => {
        if (plan.packs.length) throw new PieceError(`The piece loads sounds from outside the sound set (${plan.packs.join(', ')}), which a page does not fetch.`)
        const t0 = performance.now()
        const { play, bounces, rooms, urls, missing } = resolveEvents(plan.events, hostedMap(), { seed, split: plan.rowOf, bounces: plan.bounces, buses: plan.mix?.buses })
        let done = 0
        opts.onSounds?.(0, urls.length)
        const buffers = await Promise.all(urls.map((u) => file(u).then((b) => { opts.onSounds?.(++done, urls.length); return b })))
        return { play, bounces: bounces.length ? bounces : undefined, rooms, buffers, loadMs: Math.round(performance.now() - t0), missing: [...missing], failed: urls.filter((_, i) => !buffers[i]) }
      })()
      sounds.set(plan, l)
      l.catch(() => sounds.delete(plan))
    }
    return l
  }

  /** a pass that was taken over: left to ring out, then let go */
  const retire = (p: Pass) => {
    setTimeout(() => {
      p.out.gain.setTargetAtTime(0, ctx.currentTime, 0.1)
      setTimeout(() => p.out.disconnect(), 800)
    }, RING * 1000)
  }
  /** what is sounding, cut: every pass stops building and is let go at once */
  const cut = () => {
    if (roundTimer !== undefined) clearTimeout(roundTimer)
    if (endTimer !== undefined) clearTimeout(endTimer)
    roundTimer = endTimer = undefined
    for (const p of [cur, ending]) {
      if (!p) continue
      p.run.halt?.()
      p.out.gain.setTargetAtTime(0, ctx.currentTime, GATE_TC)
      const out = p.out
      setTimeout(() => out.disconnect(), 200)
    }
    cur = ending = null
  }

  /** start a pass of `plan`: taking over from the pass playing now, or at a place of its own */
  const start = async (plan: LivePlan, take: Take, cutRows?: Set<number>): Promise<LiveStarted> => {
    const l = await load(plan)
    const t1 = performance.now()
    if (stopped) throw new DOMException('The player was stopped', 'AbortError')
    const out = ctx.createGain()
    out.connect(master)
    const pass = { out, at: 0, from: 0, seconds: plan.seconds } as Pass
    let began = 0
    pass.run = {
      ctx, out, modules,
      begin: () => {
        const prev = cur
        began = performance.now()
        const room = building * 1.5 + 0.05
        if (take === 'over' && prev?.run.halt) {
          // The pass playing now stops building a little way off (the time this one needs to stand built, and
          // half as much again), and this one plays from the piece time that falls there. A looped piece near
          // the end of a round has two: while the round that is ending can still be taken over well before
          // it ends, it is the one taken over, and the round that was waiting for it is let go unplayed.
          const lands = (p: Pass) => Math.max(p.run.built!(), Math.ceil((ctx.currentTime + room) / LIVE_WINDOW) * LIVE_WINDOW)
          // (with room left after it for the round that follows to be set on time: else the change is the next round's)
          const from = ending && lands(ending) < endOf(ending) - (LIVE_AHEAD + room + 0.12) ? ending : prev
          if (from !== prev) { prev.run.halt!(); prev.out.disconnect(); ending = null }
          pass.at = from.run.halt!(room)
          pass.from = from.from + (pass.at - from.at)
          // (the round that was waiting was set for the loop as it stood: what follows the ending round now is
          // the stretch's start if the stretch still ends there, and otherwise the piece going on past it)
          if (from === prev && ending) {
            const r = range(plan), was = ending.until ?? ending.seconds
            pass.from = (r && Math.abs(was - r[1]) < 1e-6 ? r[0] : was) + (pass.at - endOf(ending))
          }
          retire(from)
        } else {
          const t = take === 'over' ? { from: rest } : take
          pass.at = t.at ?? ctx.currentTime + Math.max(LEAD, room)
          pass.from = t.from
          // (a round set to follow the one playing)
          ending = t.at !== undefined ? prev : null
        }
        const r = range(plan)
        pass.until = r && pass.from < r[1] - 1e-6 ? r[1] : undefined
        cur = pass
        limits(plan, pass.at)
        // (a pass that takes over has the one before it ringing out the notes that are held)
        // (the gates that stand now are all of passes before this one: those of the rows that are cut shut where
        // this pass takes over, and are no longer anyone's to open)
        if (take === 'over' && cutRows?.size) {
          for (const [g, row] of gates) {
            if (row === undefined || !cutRows.has(row)) continue
            g.gain.cancelScheduledValues(pass.at)
            g.gain.setTargetAtTime(0, pass.at, GATE_TC)
            gates.delete(g)
          }
        }
        return { at: pass.at, from: pass.from, until: pass.until, chase: take !== 'over' ? true : cutRows?.size ? cutRows : false }
      },
      gate: (row, g) => { g.gain.value = through(row); gates.set(g, row) },
      ungate: (nodes) => { for (const n of nodes) gates.delete(n as GainNode) },
    }
    const input: EngineInput = { seconds: plan.seconds, sampleRate: ctx.sampleRate, events: l.play, bounces: l.bounces, cps: plan.cps, seed, mix: plan.mix, rooms: l.rooms, voicing: 'vos', compiled: opts.compiled !== false }
    await renderEngine(input, l.buffers, undefined, pass.run)
    building = (performance.now() - began) / 1000
    plans = plan
    follow(pass)
    return { from: pass.from, at: pass.at, loadMs: l.loadMs, setupMs: Math.round(performance.now() - t1), missing: l.missing, failed: l.failed }
  }

  /** what comes after a pass: its next round, a pass of its own made ready before this one ends and set to
   *  its end; or, for a piece that does not go round, the end */
  const follow = (pass: Pass) => {
    if (roundTimer !== undefined) clearTimeout(roundTimer)
    if (endTimer !== undefined) clearTimeout(endTimer)
    roundTimer = endTimer = undefined
    const end = endOf(pass)
    const r = range(plans)
    if (r && pass.until !== undefined) {
      roundTimer = setTimeout(() => {
        roundTimer = undefined
        if (stopped || cur !== pass) return
        // (read again when it comes due: the stretch may have been let go since)
        const now = range(plans)
        const from = now && Math.abs(pass.until! - now[1]) < 1e-6 ? now[0] : pass.until!
        queue = queue.then(() => (stopped || cur !== pass ? undefined : start(plans, { from, at: Math.max(end, ctx.currentTime + LIVE_AHEAD) }).then(() => retire(pass)))).catch(() => {})
      }, Math.max(0, (end - LOOP_AHEAD - ctx.currentTime) * 1000))
      return
    }
    endTimer = setTimeout(() => {
      endTimer = undefined
      if (stopped || cur !== pass) return
      // (the last notes ring out through the pass: only the building is over)
      playing = false
      rest = 0
      retire(pass)
      cur = ending = null
      opts.onEnd?.()
    }, Math.max(0, (end + late + (ctx.outputLatency || 0) - ctx.currentTime) * 1000))
  }

  // every change is taken in order: a start is not overtaken by the pause or the move that follows it
  let queue: Promise<unknown> = Promise.resolve()
  const next = <T>(fn: () => Promise<T> | T): Promise<T> => {
    const r = queue.then(() => {
      if (stopped) throw new DOMException('The player was stopped', 'AbortError')
      return fn()
    })
    queue = r.catch(() => {})
    return r
  }
  const begin = async (from: number): Promise<LiveStarted> => {
    // (a context a browser will not start, a page with no gesture behind it, is said, never waited on)
    if (ctx.state !== 'running') {
      await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1500))])
      if ((ctx.state as string) !== 'running') throw new DOMException('The browser did not let the sound start', 'NotAllowedError')
    }
    if (playing) cut()
    const at = Math.max(0, Math.min(from, Math.max(0, plans.seconds - 0.01)))
    rest = at
    playing = true
    // (a pass that could not be started may already be sounding: it is let go, or no pause would reach it)
    try { return await start(plans, { from: at }) } catch (e) { cut(); playing = false; throw e }
  }

  const position = (): number => {
    if (!playing || !cur) return rest
    // (what is heard left the graph an output latency ago, and was the limiter's before that)
    const now = ctx.currentTime - (ctx.outputLatency || 0) - late
    // a round that waits for the one before it: that one is still the one heard
    const p = now < cur.at && ending ? ending : cur
    // (a pass that has not sounded yet rests where it will start)
    return Math.max(p.from, Math.min(p.until ?? p.seconds, p.from + (now - p.at)))
  }

  const loaded = await load(plan)
  const started = opts.paused ? null : await next(() => begin(rest))

  return {
    context: ctx,
    loaded: { loadMs: loaded.loadMs, missing: loaded.missing, failed: loaded.failed },
    started,
    get playing() { return playing },
    position,
    play: (from, l) => next(() => { if (l !== undefined) loop = l; return begin(from ?? rest) }),
    pause: () => next(() => {
      if (!playing) return
      const at = position()
      cut()
      playing = false
      rest = at
    }),
    swap: (plan, how) => next(async () => {
      if (!playing) { await load(plan); plans = plan; rest = Math.min(rest, Math.max(0, plan.seconds - 0.01)); return null }
      return start(plan, 'over', how?.cut?.length ? new Set(how.cut) : undefined)
    }),
    setLoop: (l) => next(async () => {
      loop = l
      if (playing && cur) await start(plans, 'over')
    }),
    hear(rows) {
      heard = rows ? new Set(rows) : null
      const now = ctx.currentTime
      for (const [g, row] of gates) g.gain.setTargetAtTime(through(row), now, GATE_TC)
    },
    setLevels(l) {
      levels = l ? { ...l } : null
      const now = ctx.currentTime
      for (const [g, row] of gates) g.gain.setTargetAtTime(through(row), now, LEVEL_TC)
    },
    setTrim(db) { if (!stopped) master.gain.setTargetAtTime(linear(db), ctx.currentTime, 0.015) },
    async stop() {
      if (stopped) return
      stopped = true
      cut()
      playing = false
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.015)
      await new Promise((r) => setTimeout(r, 120))
      master.disconnect()
      last.disconnect()
      if (own) await ctx.close()
    },
  }

}
