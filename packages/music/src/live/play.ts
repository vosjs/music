// A piece played as it is read: the engine's own pass run in a running AudioContext, its voices built a
// stretch ahead of the clock (LiveRun, src/voice/engine.ts), so a piece sounds a moment after it is planned and
// a change to its code is heard at the next stretch.
//
// The sound is the engine's: the same events, buses, sends and master chain a render builds, before the end of
// the master chain (finishMaster's loudness and limiter are a file's). What a render computes with time to
// spare, a player computes against the clock, so the notes the compiled kernel plays (src/voice/compiled) are
// what make a full piece fit; the rest are the node graph's, as in a render.
//
// A change of plan (swap) is a second pass in the same context, taking over on a stretch boundary: the pass
// that was playing builds nothing from there on and what it has sounding rings out through its own buses,
// and the new pass plays from that piece time on. Nothing is cut and nothing is crossfaded.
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
import { type LivePlan, PieceError } from './plan.ts'

export interface PlayOptions {
  /** the context to play in (one of the player's own, at 48 kHz, when not given; stop() closes only its own) */
  context?: AudioContext
  /** where the player's sound goes (the context's destination when not given) */
  destination?: AudioNode
  /** the piece time to start from, seconds */
  from?: number
  /** start over when the piece ends */
  loop?: boolean
  /** play the notes the compiled kernel can play with it (on unless false) */
  compiled?: boolean
  /** where the sound set is published (the set's own host when not given) */
  base?: string
  seed?: number
  fetch?: typeof fetch
  /** how many of a plan's sound files have arrived */
  onSounds?: (done: number, total: number) => void
}

/** what a plan's start says */
export interface LiveStarted {
  /** the piece time the plan plays from, and the context time that sounds at */
  from: number
  at: number
  /** from the call to the pass standing ready, ms: the sound files, and the engine's own setup */
  loadMs: number
  setupMs: number
  /** sounds the set has no file for (their events are left out), and files that did not arrive */
  missing: string[]
  failed: string[]
}

export interface LivePlayer {
  readonly context: AudioContext
  /** what the first plan's start said */
  readonly started: LiveStarted
  /** the piece time that is sounding, seconds */
  position(): number
  /** play another plan from the next stretch on. Swaps asked for while one is under way are taken in order. */
  swap(plan: LivePlan): Promise<LiveStarted>
  /** stop the sound (and close the context, when it is the player's own) */
  stop(): Promise<void>
}

let hosted: SampleMap | undefined
const hostedMap = () => (hosted ??= new SampleMap((path) => !!soundFile(path)).init())

/** how far ahead of the clock the first note of a player is set, seconds */
const LEAD = 0.12
/** how long a pass that was taken over is left to ring out, seconds */
const RING = 12
/** how long before a looped piece ends its next round is made ready, seconds */
const LOOP_AHEAD = 1

interface Pass { run: LiveRun; out: GainNode; at: number; from: number; seconds: number }

/** Play a planned piece. Resolves when its first notes are set. */
export async function playLive(plan: LivePlan, opts: PlayOptions = {}): Promise<LivePlayer> {
  const own = !opts.context
  const ctx = opts.context ?? new AudioContext({ sampleRate: 48000, latencyHint: 'playback' })
  if (ctx.state !== 'running') await ctx.resume()
  const seed = opts.seed ?? 1
  const get = opts.fetch ?? fetch
  const modules = new Set<string>()
  const files = new Map<string, Promise<AudioBuffer | null>>()
  const master = ctx.createGain()
  master.connect(opts.destination ?? ctx.destination)
  let cur: Pass | null = null
  /** a looped piece near its end: the round still sounding, while `cur` is the next round, waiting for it to end */
  let ending: Pass | null = null
  let plans: LivePlan = plan
  let stopped = false
  let loopTimer: ReturnType<typeof setTimeout> | undefined
  /** how long the last pass took from its begin to its first stretch standing built, seconds */
  let building = 0.05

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

  /** a pass that was taken over: left to ring out, then let go */
  const retire = (p: Pass) => {
    setTimeout(() => {
      p.out.gain.setTargetAtTime(0, ctx.currentTime, 0.1)
      setTimeout(() => p.out.disconnect(), 800)
    }, RING * 1000)
  }

  /** start a pass of `plan`. `take`: what it takes over from (the pass playing now), or the place to start. */
  const start = async (plan: LivePlan, take: { from: number; at?: number } | 'over'): Promise<LiveStarted> => {
    if (plan.packs.length) throw new PieceError(`The piece loads sounds from outside the sound set (${plan.packs.join(', ')}), which a page does not fetch.`)
    const t0 = performance.now()
    const { play, bounces, urls, missing } = resolveEvents(plan.events, hostedMap(), { seed, bounces: plan.bounces })
    let done = 0
    opts.onSounds?.(0, urls.length)
    const buffers = await Promise.all(urls.map((u) => file(u).then((b) => { opts.onSounds?.(++done, urls.length); return b })))
    const failed = urls.filter((_, i) => !buffers[i])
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
        const end = (p: Pass) => p.at + (p.seconds - p.from)
        if (take === 'over' && prev?.run.halt) {
          // The pass playing now stops building a little way off (the time this one needs to stand built, and
          // half as much again), and this one plays from the piece time that falls there. A looped piece near
          // its end has two: while the round that is ending can still be taken over well before it ends, it is
          // the one taken over, and the round that was waiting for it is let go unplayed.
          const lands = (p: Pass) => Math.max(p.run.built!(), Math.ceil((ctx.currentTime + room) / LIVE_WINDOW) * LIVE_WINDOW)
          // (with room left after it for the round that follows to be set on time: else the change is the next round's)
          const from = ending && lands(ending) < end(ending) - (LIVE_AHEAD + room + 0.12) ? ending : prev
          if (from !== prev) { prev.run.halt!(); prev.out.disconnect(); ending = null }
          pass.at = from.run.halt!(room)
          pass.from = from.from + (pass.at - from.at)
          // (taken over past its end: this pass is the next round, from where that round would be)
          if (opts.loop && pass.from >= from.seconds) pass.from -= from.seconds
          retire(from)
        } else {
          const t = take === 'over' ? { from: 0 } : take
          pass.at = t.at ?? ctx.currentTime + Math.max(LEAD, room)
          pass.from = t.from
          // (a round set to follow the one playing)
          ending = t.at !== undefined ? prev : null
        }
        cur = pass
        return { at: pass.at, from: pass.from }
      },
    }
    const input: EngineInput = { seconds: plan.seconds, sampleRate: ctx.sampleRate, events: play, bounces: bounces.length ? bounces : undefined, cps: plan.cps, seed, mix: plan.mix, voicing: 'vos', compiled: opts.compiled !== false }
    await renderEngine(input, buffers, undefined, pass.run)
    building = (performance.now() - began) / 1000
    plans = plan
    if (opts.loop) again(pass)
    return { from: pass.from, at: pass.at, loadMs: Math.round(t1 - t0), setupMs: Math.round(performance.now() - t1), missing: [...missing], failed }
  }

  /** a looped piece: its next round is a pass of its own, made ready before this one ends and set to its end */
  const again = (pass: Pass) => {
    if (loopTimer !== undefined) clearTimeout(loopTimer)
    const end = pass.at + (pass.seconds - pass.from)
    loopTimer = setTimeout(() => {
      loopTimer = undefined
      if (stopped || cur !== pass) return
      queue = queue.then(() => (stopped || cur !== pass ? undefined : start(plans, { from: 0, at: Math.max(end, ctx.currentTime + LIVE_AHEAD) }).then(() => retire(pass)))).catch(() => {})
    }, Math.max(0, (end - LOOP_AHEAD - ctx.currentTime) * 1000))
  }

  let queue: Promise<unknown> = Promise.resolve()
  const started = await start(plan, { from: Math.max(0, opts.from ?? 0) })

  return {
    context: ctx,
    started,
    position() {
      if (!cur) return 0
      // (what is heard left the graph an output latency ago)
      const p = cur.from + (ctx.currentTime - (ctx.outputLatency || 0) - cur.at)
      // a looped piece's next round is waiting: the round before it is still the one heard
      if (p < 0 && opts.loop) return Math.max(0, cur.seconds + p)
      return Math.max(0, Math.min(cur.seconds, p))
    },
    swap(next) {
      const r = queue.then(() => {
        if (stopped) throw new DOMException('The player was stopped', 'AbortError')
        return start(next, 'over')
      })
      queue = r.catch(() => {})
      return r
    },
    async stop() {
      if (stopped) return
      stopped = true
      if (loopTimer !== undefined) clearTimeout(loopTimer)
      cur?.run.halt?.()
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.015)
      await new Promise((r) => setTimeout(r, 120))
      master.disconnect()
      if (own) await ctx.close()
    },
  }
}
