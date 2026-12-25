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
// What tells the player to build the next stretch is the audio thread itself (clock.ts), with a timer of the
// page's beside it. A browser runs the timers of a page nobody is looking at once a second, and a page's thread
// can be held by other work: when the player's beats come late it builds further ahead of the clock, and comes
// back to its usual lead once they are on time again.
//
// A piece may need more of the audio thread than a machine has to give it, and what is late there is heard as a
// crackle. A player whose context has dropped sound takes over from itself with a pass that is rendered a few
// seconds ahead (ahead.ts). A change by hand goes back to voices in the context, where it is heard at once, and the
// render takes over again a moment later.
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
import { type AheadPass, aheadPass, BLOCK, blocksOf, giveWay, CROSS, replay } from './ahead.ts'
import { clockNode, leadAfter } from './clock.ts'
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
  /** Render the piece a few seconds ahead of the clock and play what was rendered: 'auto' (the default) once the
   *  context has dropped sound, true as soon as it has started, false never. */
  ahead?: boolean | 'auto'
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
  /** what is sounding was rendered ahead of the clock (see PlayOptions.ahead) */
  readonly ahead: boolean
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
/** the longest a pass that was taken over is left to ring out, seconds */
const RING = 12
/** A pass that rings this quietly (a level: 60 dB under full scale) for RING_QUIET_FOR seconds is let go
 *  sooner. While it rings its buses and its master are worked, whatever is in them: a bar going round has a
 *  pass a round, and with every one of them kept the whole 12 seconds the audio thread carries several
 *  pieces' worth of mixing for sound nobody can hear. */
const RING_QUIET = 0.001
const RING_QUIET_FOR = 0.5
/** how often a pass that rings is listened to, seconds, and how much of its sound is read each time (samples:
 *  longer than the time between two reads, so no echo falls between them) */
const RING_READ = 0.25
const RING_FRAMES = 16384
/** how long before a round ends its next round is made ready, seconds */
const LOOP_AHEAD = 1
/** how often the timer beside the clock beats, ms */
const BEAT_MS = 20
/** how fast a row is opened or shut, and a cut pass let go: a time constant, seconds */
const GATE_TC = 0.008

/** the worklet modules each context has: a second player in one finds them there */
const modulesOf = new WeakMap<BaseAudioContext, Set<string>>()
const linear = (db: number) => (Number.isFinite(db) ? 10 ** (db / 20) : 1)

/** how long after a start or a change by hand a rendered pass takes over, seconds */
const AHEAD_AFTER = 1
/** how much of the piece before it such a pass renders unheard, seconds */
const AHEAD_BEFORE = 1.5
/** the longest stretch going round that is rendered once and kept, seconds, and how much of it must be in hand before
 *  a round is played from it */
const ROUND_KEPT = 30
const ROUND_READY = 1
/** A render is heard once this much of it is in hand past the clock, and gives way again when less than AHEAD_LEAST is
 *  left, seconds: what is sounding never stops for a sound that is still to come. */
const AHEAD_READY = 1.2
const AHEAD_LEAST = 0.6
/** a render that has not enough in hand is waited for as long as it gains on the clock: this much, in this many seconds */
const AHEAD_GAIN = 0.1
const AHEAD_GAIN_IN = 3
/** The context has stopped keeping up when it misses this many buffers in BROKEN_IN seconds: nearly every one of them,
 *  so next to nothing of the piece is heard. The player then holds its place, renders, and goes on once HOLD_READY
 *  seconds are in hand (twice as many each time it runs low again, at most HOLD_READY_MOST). */
const BROKEN = 12
const BROKEN_IN = 0.5
const HOLD_READY = 2
const HOLD_READY_MOST = 5
/** how much of a loop's own render may be missing before the place that is held for that render to be waited for, seconds */
const HOLD_NEAR = 3
/** how long before a round ends a render of the next one is begun, and how much of it past its start must be in hand
 *  for it to be heard, seconds */
const ROUND_AHEAD = 8
/** how long a piece whose render did not keep up is played by voices in the context before a render is tried again,
 *  seconds: twice as long each time, and at most AHEAD_AGAIN_MOST */
const AHEAD_AGAIN = 8
const AHEAD_AGAIN_MOST = 64
/** how much of the wall clock a context may fall behind in AHEAD_WATCH seconds before its sound counts as dropped */
const AHEAD_BEHIND = 0.05
const AHEAD_WATCH = 2

/** how often a context has run out of sound to play, where the browser says */
const underruns = (ctx: AudioContext): number | undefined => {
  const s = (ctx as any).playbackStats ?? (ctx as any).playoutStats
  const n = s?.underrunEvents ?? s?.fallbackFramesEvents
  return typeof n === 'number' ? n : undefined
}

/** `at` and `from` say where a pass stands (that piece time, at that context time); `on` is when it is first heard, where
 *  that is later: until then it is the pass in `over` that sounds. A pass the player holds its place for has no `at`
 *  (Infinity) until it goes on, and `wait` holds it again. */
interface Pass { run: LiveRun; over?: Pass; on?: number; wait?: () => void; ahead?: { halt: (room?: number) => number; held?: () => number }; out: GainNode; at: number; from: number; seconds: number; until?: number }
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
  // The beat: every pass's tick, and what waits for a moment of the context's clock, called by the audio
  // thread's clock and by a timer beside it (for a context whose clock could not be made, and for the time
  // before its first message). The timer runs only while something is there to call.
  const clock = await clockNode(ctx).catch(() => null)
  clock?.connect(master)
  const ticks = new Set<() => void>()
  const waits = new Set<{ due: () => boolean; fn: () => void }>()
  let lead = LIVE_AHEAD
  let beatAt = -1
  let beatTimer: ReturnType<typeof setInterval> | undefined
  const beat = () => {
    if (!ticks.size && !waits.size) return
    const now = performance.now() / 1000
    watch(now)
    if (beatAt >= 0) lead = leadAfter(lead, now - beatAt, LIVE_AHEAD)
    beatAt = now
    for (const tick of [...ticks]) tick()
    for (const w of [...waits]) if (waits.has(w) && w.due()) { waits.delete(w); w.fn() }
    pump()
  }
  const pump = () => {
    const wanted = ticks.size + waits.size > 0
    if (wanted && beatTimer === undefined) { beatAt = -1; beatTimer = setInterval(beat, BEAT_MS) }
    else if (!wanted && beatTimer !== undefined) { clearInterval(beatTimer); beatTimer = undefined }
  }
  if (clock) clock.port.onmessage = beat
  /** call `fn` once `due` answers true, and answer the way to call it off */
  const when = (due: () => boolean, fn: () => void) => {
    const w = { due, fn }
    waits.add(w)
    pump()
    return () => { waits.delete(w); pump() }
  }
  let cur: Pass | null = null
  /** a looped piece near the end of a round: the round still sounding, while `cur` is the next, waiting for it */
  let ending: Pass | null = null
  let plans: LivePlan = plan
  let loop: LiveLoop = opts.loop ?? null
  let playing = false
  let rest = Math.max(0, opts.from ?? 0)
  let stopped = false
  let roundWait: (() => void) | undefined
  let endWait: (() => void) | undefined
  let nextWait: (() => void) | undefined
  const unfollow = () => { roundWait?.(); endWait?.(); nextWait?.(); roundWait = endWait = nextWait = undefined }
  // Rendered ahead: whether this piece is, how many seconds of it a render made in a second, the render that is being
  // made beside the pass that sounds (`base`) until enough of it is in hand to be heard, and what waits to begin one.
  let heavy = opts.ahead === true
  let rate = 1.2
  let coming: { pass: Pass; base: Pass; made: AheadPass; out: GainNode; round: boolean } | null = null
  const letGo = () => {
    if (!coming) return
    coming.made.halt()
    coming.out.disconnect()
    coming = null
  }
  let settling: (() => void) | undefined
  /** the context time voices in the context were last started at (the rounds of a loop do not count) */
  let voicesFrom = 0
  /** no render before this context time: the last one did not keep up */
  let notBefore = 0
  let again = AHEAD_AGAIN
  let holding = false
  /** a pass is being set up: what sounds is not judged until it stands */
  let starting = false
  /** the passes of voices in the context that were taken over and still ring */
  const ringing = new Set<Pass>()
  /** a stretch that goes round, rendered once: the plan and the levels it is of, and its sound so far */
  let round: { plan: LivePlan; from: number; until: number; mark: number; kept: AudioBuffer[]; count: number; halt?: () => void } | null = null
  /** moves when what is heard of the rows does */
  let mark = 0
  const roundOf = (): typeof round => {
    const r = range(plans)
    return round && r && round.plan === plans && round.mark === mark && round.from === r[0] && round.until === r[1] ? round : null
  }
  /** the round in hand far enough to be played */
  const roundReady = () => { const k = roundOf(); return k && k.kept.length >= Math.min(k.count, blocksOf(k.until - k.from + ROUND_READY, ctx.sampleRate)) ? k : null }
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
  /** stop a pass's building `room` seconds off, and answer the context time it is played up to */
  const halt = (p: Pass, room = 0): number => (p.ahead ? p.ahead.halt(room) : p.run.halt?.(room) ?? ctx.currentTime + room)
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

  /** A pass that was taken over at the context time `at`: left to ring out, then let go, once it has rung
   *  down to nothing or after RING seconds. */
  const retire = (p: Pass, at: number) => {
    if (!p.ahead) ringing.add(p)
    const ear = ctx.createAnalyser()
    ear.fftSize = RING_FRAMES
    p.out.connect(ear)
    const heard = new Float32Array(RING_FRAMES)
    let read = at + RING_QUIET_FOR, quiet = 0
    when(() => {
      const now = ctx.currentTime
      if (now >= at + RING) return true
      if (now < read) return false
      read = now + RING_READ
      ear.getFloatTimeDomainData(heard)
      let top = 0
      for (let i = 0; i < heard.length; i++) { const x = Math.abs(heard[i]); if (x > top) top = x }
      quiet = top < RING_QUIET ? quiet + RING_READ : 0
      return quiet >= RING_QUIET_FOR
    }, () => {
      ringing.delete(p)
      p.out.gain.setTargetAtTime(0, ctx.currentTime, 0.1)
      setTimeout(() => { p.out.disconnect(); ear.disconnect() }, 800)
    })
  }
  /** A render that takes over at the context time `at` holds all that is sounding, its echoes too: every pass before
   *  it goes at once, and with it its share of a thread that may have too much to do. */
  const drop = (passes: Iterable<Pass>, at: number) => {
    for (const p of new Set(passes)) {
      ringing.delete(p)
      giveWay(ctx, p.out, at)
      when(() => ctx.currentTime >= at + CROSS + 0.05, () => p.out.disconnect())
    }
  }
  /** what is sounding, cut: every pass stops building and is let go at once */
  const cut = () => {
    unfollow()
    letGo()
    for (const p of [cur, ending]) {
      if (!p) continue
      halt(p)
      p.out.gain.setTargetAtTime(0, ctx.currentTime, GATE_TC)
      const out = p.out
      setTimeout(() => out.disconnect(), 200)
    }
    cur = ending = null
  }

  // The context is watched while voices play in it: sound it had to leave out (where the browser counts it), or a clock
  // that falls behind the wall's. The first second of a pass is not held against it.
  let missed: { wall: number; under: number } | null = null
  let seen: { wall: number; clock: number; under: number | undefined } | null = null
  const watch = (now: number) => {
    // (a render that is running out hands back while there is still enough of it to play until voices stand built)
    if (!starting && cur?.ahead?.held && ctx.currentTime >= (cur.on ?? cur.at)) {
      const held = cur.ahead.held()
      if (held < endOf(cur) && held - ctx.currentTime < AHEAD_LEAST + building * 1.5) tooSlow()
    }
    if (opts.ahead !== false && !holding && cur && !cur.ahead && ctx.currentTime > voicesFrom + 0.3) {
      const under = underruns(ctx)
      if (under === undefined) missed = null
      else if (!missed || under < missed.under) missed = { wall: now, under }
      else if (now - missed.wall >= BROKEN_IN) {
        const broken = under - missed.under >= BROKEN * ((now - missed.wall) / BROKEN_IN)
        missed = { wall: now, under }
        if (broken) hold()
      }
    } else missed = null
    if (heavy || opts.ahead === false || !cur || cur.ahead || ctx.currentTime < voicesFrom + 1) { seen = null; return }
    const under = underruns(ctx)
    if (!seen) { seen = { wall: now, clock: ctx.currentTime, under }; return }
    const span = now - seen.wall
    const dropped = under !== undefined ? under > seen.under! : span >= AHEAD_WATCH && span - (ctx.currentTime - seen.clock) > AHEAD_BEHIND * span
    if (dropped) { heavy = true; seen = null; settle(0) } else if (span >= AHEAD_WATCH) seen = { wall: now, clock: ctx.currentTime, under }
  }
  /** a piece that is rendered ahead goes over to its render once nothing has been changed for a moment */
  const settle = (after = AHEAD_AFTER) => {
    settling?.()
    settling = undefined
    if (!heavy || !playing) return
    const until = Math.max(notBefore, ctx.currentTime + after)
    settling = when(() => ctx.currentTime >= until, () => {
      settling = undefined
      queue = queue.then(async () => {
        if (stopped || !playing || !cur || cur.ahead) return
        const r = range(plans)
        const short = r && cur.until === r[1] && r[1] - r[0] <= ROUND_KEPT
        if (short && !roundOf()) await keepRound(plans, r)
        // (a short stretch goes over to its render where a round begins; one with a while left does so now as well)
        await prepare()
      }).catch(() => {})
    })
  }
  /** a render that does not keep up: back to voices in the context for a while, a longer while each time */
  const tooSlow = () => {
    if (returning || holding) return
    // (a piece that voices could not play is not given back to them)
    if (cur?.wait) { cur.wait(); return }
    notBefore = ctx.currentTime + again
    again = Math.min(AHEAD_AGAIN_MOST, again * 2)
    byHand()
  }
  /** a change by hand while a render is heard: back to voices in the context, which take it at once */
  let returning = false
  const byHand = () => {
    if (!heavy || !playing) return
    letGo()
    if (!cur?.ahead) { settle(); return }
    if (returning) return
    returning = true
    queue = queue.then(() => { returning = false; return stopped || !playing || !cur?.ahead ? undefined : start(plans, 'over') }).catch(() => {})
  }

  const inputOf = (plan: LivePlan, l: Awaited<ReturnType<typeof load>>): EngineInput => ({ seconds: plan.seconds, sampleRate: ctx.sampleRate, events: l.play, bounces: l.bounces, cps: plan.cps, seed, mix: plan.mix, rooms: l.rooms, voicing: 'vos', compiled: opts.compiled !== false })

  /** start a pass of `plan`: taking over from the pass playing now, or at a place of its own */
  const start = async (plan: LivePlan, take: Take, cutRows?: Set<number>): Promise<LiveStarted> => {
    letGo()
    // (a place that is held has no sound to take over from)
    if (cur?.at === Infinity) { rest = position(); cut(); if (take === 'over') take = { from: rest } }
    const l = await load(plan)
    const t1 = performance.now()
    if (stopped) throw new DOMException('The player was stopped', 'AbortError')
    const out = ctx.createGain()
    out.connect(master)
    const pass = { out, at: 0, from: 0, seconds: plan.seconds } as Pass
    let began = 0
    /** the render this pass takes over from, which sounds until this one's voices stand built */
    let from_: Pass | undefined
    const before = { cur, ending }
    const begin: LiveRun['begin'] = () => {
      const prev = cur
      began = performance.now()
      const room = building * 1.5 + 0.05
      // (a rendered pass is cut where it is taken over, so whoever takes over picks its held notes up)
      let picksUp = false
      if (take === 'over' && prev) {
        // The pass playing now stops building a little way off (the time this one needs to stand built, and
        // half as much again), and this one plays from the piece time that falls there. A looped piece near
        // the end of a round has two: while the round that is ending can still be taken over well before
        // it ends, it is the one taken over, and the round that was waiting for it is let go unplayed.
        const lands = (p: Pass) => Math.max(p.ahead ? p.at : p.run.built!(), Math.ceil((ctx.currentTime + room) / LIVE_WINDOW) * LIVE_WINDOW)
        // (with room left after it for the round that follows to be set on time: else the change is the next round's)
        const from = ending && lands(ending) < endOf(ending) - (lead + room + 0.12) ? ending : prev
        if (from !== prev) { halt(prev); prev.out.disconnect(); ending = null }
        picksUp = !!from.ahead
        pass.over = from
        if (from.ahead) {
          from_ = from
          out.gain.value = 0
          pass.on = Infinity
          pass.at = Math.max(from.at, ctx.currentTime + room)
        } else pass.at = halt(from, room)
        when(() => ctx.currentTime >= (pass.on ?? pass.at) + 1 || stopped, () => { pass.over = undefined })
        pass.from = from.from + (pass.at - from.at)
        // (the round that was waiting was set for the loop as it stood: what follows the ending round now is
        // the stretch's start if the stretch still ends there, and otherwise the piece going on past it)
        if (from === prev && ending) {
          const r = range(plan), was = ending.until ?? ending.seconds
          pass.from = (r && Math.abs(was - r[1]) < 1e-6 ? r[0] : was) + (pass.at - endOf(ending))
        }
        if (!from.ahead) retire(from, pass.at)
      } else {
        const t = take === 'over' ? { from: rest } : take
        pass.at = t.at ?? ctx.currentTime + Math.max(LEAD, room)
        pass.from = t.from
        // (a round set to follow the one playing)
        ending = t.at !== undefined ? prev : null
      }
      if (take === 'over' || take.at === undefined) voicesFrom = pass.at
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
      return { at: pass.at, from: pass.from, until: pass.until, chase: take !== 'over' || picksUp ? true : cutRows?.size ? cutRows : false }
    }
    pass.run = {
      ctx, out, modules, begin,
      every: (tick) => { ticks.add(tick); pump(); return () => { ticks.delete(tick); pump() } },
      ahead: () => lead,
      gate: (row, g) => { g.gain.value = through(row); gates.set(g, row) },
      ungate: (nodes) => { for (const n of nodes) gates.delete(n as GainNode) },
    }
    starting = true
    try { await renderEngine(inputOf(plan, l), l.buffers, undefined, pass.run) } catch (e) {
      // (the render it was to take over from plays on)
      if (from_) { pass.run.halt?.(); out.disconnect(); cur = before.cur; ending = before.ending }
      throw e
    } finally { starting = false }
    building = (performance.now() - began) / 1000
    if (from_) {
      const t = Math.max(pass.at, ctx.currentTime + 0.02)
      halt(from_, t - ctx.currentTime)
      out.gain.setValueAtTime(0, t)
      out.gain.linearRampToValueAtTime(1, t + CROSS)
      pass.on = t
      retire(from_, t)
    }
    plans = plan
    follow(pass)
    // (a short stretch going round must not put it off at every round)
    if (!settling) settle()
    return { from: pass.from, at: pass.at, loadMs: l.loadMs, setupMs: Math.round(performance.now() - t1), missing: l.missing, failed: l.failed }
  }

  /** Begin a render beside the pass that sounds: of the same stretch of the piece, to take over from it, or (`end`) of the
   *  round that follows it. Nothing that sounds is touched until enough of the render is in hand. */
  const prepare = async (end?: { at: number; from: number }) => {
    letGo()
    const base = cur!, plan = plans
    // (a pass about to end is played out: what follows it is another's)
    const least = 2 * LOOP_AHEAD + AHEAD_READY + 2.5
    if (!end && (ending || base.over || endOf(base) - ctx.currentTime < least)) { if (base.until !== undefined || ending || base.over) settle(base.over && !ending ? 1.5 : least); return }
    const l = await load(plan)
    const out = ctx.createGain()
    out.connect(master)
    const pass = { out, at: 0, from: 0, seconds: plan.seconds } as Pass
    const r = range(plan)
    const made = await aheadPass({
      ctx, out, before: end ? 0 : AHEAD_BEFORE,
      seconds: (end ? (r && end.from < r[1] ? r[1] : plan.seconds) - end.from : endOf(base) - ctx.currentTime) + 1 + RING,
      begin: () => {
        if (end) { pass.at = end.at; pass.from = end.from; pass.until = r && end.from < r[1] - 1e-6 ? r[1] : undefined }
        else {
          // (as far off as a render of this speed needs to have AHEAD_READY in hand by then)
          pass.at = ctx.currentTime + Math.max(0.8, Math.min(3, (AHEAD_READY + AHEAD_BEFORE + 0.25) / rate))
          pass.from = base.from + (pass.at - base.at)
          pass.until = base.until
        }
        return { at: pass.at, from: pass.from, until: pass.until, chase: true }
      },
      // (its rows are heard as they stand when each voice is built: a change goes back to voices in the context)
      gate: (row, g) => { g.gain.value = through(row) },
      wait: (due, fn) => { when(() => stopped || due(), fn) },
    })
    pass.ahead = made
    pass.run = made.run
    await renderEngine(inputOf(plan, l), l.buffers, undefined, made.run)
    if (stopped || cur !== base) { made.halt(); out.disconnect(); return }
    const c = (coming = { pass, base, made, out, round: !!end })
    made.go()
    if (end) return
    const ready = () => ctx.currentTime >= pass.at - 0.1 && made.held() - Math.max(pass.at, ctx.currentTime) >= AHEAD_READY + building * 1.5
    let looked = pass.at, had = -Infinity
    const losing = () => {
      const now = ctx.currentTime
      if (now < looked) return false
      const has = made.held() - now, gains = has - had >= AHEAD_GAIN
      looked = now + AHEAD_GAIN_IN
      had = has
      return !gains
    }
    when(() => coming !== c || ready() || losing(), () => {
      queue = queue.then(() => {
        if (coming !== c) return
        if (ctx.currentTime > endOf(base) - 2 * LOOP_AHEAD && base.until !== undefined) { letGo(); settle(least); return }
        if (cur !== base || ending || !ready()) { letGo(); tooSlow(); return }
        coming = null
        rate = made.rate()
        const t = Math.max(pass.at, ctx.currentTime + 0.05)
        halt(base, t - ctx.currentTime)
        made.enter(t)
        drop([base, ...ringing], t)
        pass.over = base
        pass.on = t
        when(() => ctx.currentTime >= t + 1 || stopped, () => { pass.over = undefined })
        cur = pass
        follow(pass)
      }).catch(() => {})
    })
  }

  /** Hold the piece where it is, render it from there, and go on once enough is in hand: for a piece that voices in the
   *  context cannot play in time, where what would be heard is mostly silence. */
  const hold = () => {
    holding = true
    heavy = true
    queue = queue.then(async () => {
      if (stopped || !playing || !cur) return
      const plan = plans, from = position(), until = cur.until, seconds = endOf(cur) - cur.at + cur.from - from + 1 + RING
      cut()
      rest = from
      // (a short stretch that goes round has a render of its own, which is the one to wait for if it is nearly there)
      const r = range(plan)
      const short = !!r && until === r[1] && from >= r[0] && r[1] - r[0] <= ROUND_KEPT
      if (short && !roundOf() && from - r[0] < HOLD_NEAR) await keepRound(plan, r)
      const has = short ? roundOf() : null
      const of = has && has.kept.length >= blocksOf(Math.max(0, from - has.from - HOLD_NEAR), ctx.sampleRate) - 2 ? has : null
      if (!of) { round?.halt?.(); round = null }
      const kept: AudioBuffer[] = of?.kept ?? [], before = of ? from - of.from : Math.min(AHEAD_BEFORE, from), count = of?.count ?? blocksOf(before + seconds, ctx.sampleRate)
      const pass = { out: ctx.createGain(), at: Infinity, from, until, seconds: plan.seconds, ahead: { halt: () => 0 } } as unknown as Pass
      cur = pass
      let need = HOLD_READY
      const l = await load(plan)
      const gone = () => stopped || cur !== pass
      pass.run = { ctx, out: pass.out, modules, begin: () => ({ at: 0, from }) }
      let made: AheadPass | undefined
      const resting = (room = 0) => { made?.halt(); return ctx.currentTime + room }
      pass.ahead = { halt: resting }
      if (!of) {
        made = await aheadPass({
          ctx, out: ctx.createGain(), seconds, before: AHEAD_BEFORE,
          begin: () => ({ at: 0, from, until, chase: true }),
          gate: (row, g) => { g.gain.value = through(row) },
          wait: (_, fn) => fn(), keep: (b) => { kept.push(b) },
        })
        await renderEngine(inputOf(plan, l), l.buffers, undefined, made.run)
        if (gone()) { made.halt(); return }
        made.go()
      }
      let quit: ((room?: number) => number) | undefined
      /** play what is in hand from `from` once there are `need` seconds of it past there */
      const resume = () => {
        const past = before + pass.from - from
        const ready = Math.min(count, blocksOf(past + need, ctx.sampleRate))
        const look = () => {
          if (gone()) { made?.halt(); return }
          if (kept.length < ready) { setTimeout(look, 20); return }
          const at = ctx.currentTime + 0.05
          const out = ctx.createGain()
          out.gain.value = 0
          out.connect(master)
          const halt = replay(ctx, out, kept, count, at, when, past)
          out.gain.setValueAtTime(0, at)
          out.gain.linearRampToValueAtTime(1, at + CROSS)
          pass.out = out
          pass.at = at
          quit = halt
          pass.ahead = { halt: (room) => { made?.halt(); return halt(room) }, held: () => (kept.length >= count ? Infinity : at - past + ((kept.length - 1) * BLOCK) / ctx.sampleRate) }
          follow(pass)
        }
        look()
      }
      // (its render ran low: the place is held again until there is more of the same render in hand)
      pass.wait = () => {
        const was = pass.out, at = position()
        unfollow()
        quit?.()
        setTimeout(() => was.disconnect(), 200)
        pass.from = at
        pass.at = Infinity
        pass.ahead = { halt: resting }
        need = Math.min(HOLD_READY_MOST, need * 2)
        resume()
      }
      resume()
    }).catch(() => {}).then(() => { holding = false })
  }

  /** render a stretch that goes round, once, to be played at every round (see follow) */
  const keepRound = async (plan: LivePlan, r: [number, number]) => {
    const l = await load(plan)
    const seconds = r[1] - r[0] + RING
    const kept: AudioBuffer[] = []
    round?.halt?.()
    const of: NonNullable<typeof round> = (round = { plan, from: r[0], until: r[1], mark, kept, count: blocksOf(seconds, ctx.sampleRate) })
    const pass = await aheadPass({
      ctx, out: ctx.createGain(), seconds, before: 0,
      begin: () => ({ at: 0, from: r[0], until: r[1], chase: true }),
      gate: (row, g) => { g.gain.value = through(row) },
      wait: (_, fn) => fn(), keep: (b) => { kept.push(b) },
    })
    await renderEngine(inputOf(plan, l), l.buffers, undefined, pass.run)
    of.halt = () => { pass.halt() }
    pass.go()
  }
  /** the next round, from its render */
  const playRound = (of: NonNullable<typeof round>, at: number) => {
    const out = ctx.createGain()
    out.connect(master)
    const pass: Pass = { run: { ctx, out, modules, begin: () => ({ at, from: of.from }) }, out, at, from: of.from, seconds: plans.seconds, until: of.until, ahead: { halt: replay(ctx, out, of.kept, of.count, at, when) } }
    ending = cur
    cur = pass
    follow(pass)
  }

  /** what comes after a pass: its next round, a pass of its own made ready before this one ends and set to
   *  its end; or, for a piece that does not go round, the end */
  const follow = (pass: Pass) => {
    unfollow()
    const end = endOf(pass)
    const r = range(plans)
    if (r && pass.until !== undefined) {
      // (a render of the next round is begun well before: it is heard only if enough of it is in hand by then)
      if (pass.ahead) nextWait = when(() => ctx.currentTime >= end - ROUND_AHEAD, () => {
        nextWait = undefined
        const now = range(plans)
        const from = now && Math.abs(pass.until! - now[1]) < 1e-6 ? now[0] : pass.until!
        queue = queue.then(() => (stopped || cur !== pass || roundReady() ? undefined : prepare({ at: end, from }))).catch(() => {})
      })
      // (the next round is made ready a second before this one ends, and sooner while the player builds far ahead)
      roundWait = when(() => ctx.currentTime >= end - Math.max(LOOP_AHEAD, lead + 0.5), () => {
        roundWait = undefined
        if (stopped || cur !== pass) return
        // (read again when it comes due: the stretch may have been let go since)
        const now = range(plans)
        const from = now && Math.abs(pass.until! - now[1]) < 1e-6 ? now[0] : pass.until!
        queue = queue.then(() => {
          const kept = roundReady()
          if (!kept || stopped || cur !== pass || from !== kept.from) return
          const at = Math.max(end, ctx.currentTime + 0.05), fresh = !pass.ahead
          letGo()
          playRound(kept, at)
          if (!fresh) { retire(pass, end); return }
          // (the first round from the render: the rounds before it ring from the render too)
          drop([pass, ...ringing], at)
          const length = kept.until - kept.from
          for (let back = length; back < Math.min(RING, at - voicesFrom + 0.01); back += length) {
            const echo = ctx.createGain()
            echo.gain.value = 0
            echo.gain.setValueAtTime(0, at)
            echo.gain.linearRampToValueAtTime(1, at + CROSS)
            echo.connect(master)
            replay(ctx, echo, kept.kept, kept.count, at - back, when)
            when(() => ctx.currentTime >= at - back + length + RING || stopped || cur === null, () => echo.disconnect())
          }
        }).then(() => {
          if (stopped || cur !== pass) return
          const c = coming
          if (c?.round && c.base === pass && c.pass.from === from && ctx.currentTime < end && c.made.held() - end >= AHEAD_READY) {
            coming = null
            c.made.enter(end, true)
            ending = pass
            cur = c.pass
            follow(c.pass)
            retire(pass, end)
            return
          }
          return start(plans, { from, at: Math.max(end, ctx.currentTime + LIVE_AHEAD) }).then(() => retire(pass, end))
        }).catch(() => {})
      })
      return
    }
    endWait = when(() => ctx.currentTime >= end + late + (ctx.outputLatency || 0), () => {
      endWait = undefined
      if (stopped || cur !== pass) return
      // (the last notes ring out through the pass: only the building is over)
      playing = false
      rest = 0
      retire(pass, end)
      cur = ending = null
      opts.onEnd?.()
    })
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

  /** the pass that is heard at the context time `now`: one that is set to begin later has another before it */
  const sounding = (now: number): Pass | null => {
    let p = cur && now < cur.at && ending ? ending : cur
    while (p?.over && now < (p.on ?? p.at)) p = p.over
    return p
  }
  const position = (): number => {
    if (!playing || !cur) return rest
    // (what is heard left the graph an output latency ago, and was the limiter's before that)
    const now = ctx.currentTime - (ctx.outputLatency || 0) - late
    // a round that waits for the one before it: that one is still the one heard
    const p = sounding(now)!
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
    get ahead() { return playing && !!sounding(ctx.currentTime)?.ahead },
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
      mark++
      const now = ctx.currentTime
      for (const [g, row] of gates) g.gain.setTargetAtTime(through(row), now, GATE_TC)
      byHand()
    },
    setLevels(l) {
      levels = l ? { ...l } : null
      mark++
      const now = ctx.currentTime
      for (const [g, row] of gates) g.gain.setTargetAtTime(through(row), now, LEVEL_TC)
      byHand()
    },
    setTrim(db) { if (!stopped) master.gain.setTargetAtTime(linear(db), ctx.currentTime, 0.015) },
    async stop() {
      if (stopped) return
      stopped = true
      cut()
      playing = false
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.015)
      await new Promise((r) => setTimeout(r, 120))
      if (clock) { clock.port.onmessage = null; clock.disconnect() }
      ticks.clear()
      // (a render that waits for the clock is let run out)
      for (const w of [...waits]) if (w.due()) w.fn()
      waits.clear(); pump()
      master.disconnect()
      last.disconnect()
      if (own) await ctx.close()
    },
  }

}
