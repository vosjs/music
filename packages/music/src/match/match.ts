// A recording and the notes in it -> the nearest patch the engine can play, as code. The search renders patches
// by the hundred and keeps walking toward the ones that measure nearest (score.ts). It measures and does not
// hear: what it answers is a place to start from, with how far off it is.
import { mkdtempSync, rmSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Browser } from 'playwright'
import type { Stereo } from '../master/loudness.ts'
import { launchBrowser } from '../node/launch.ts'
import { renderEvents } from '../node/render.ts'
import { evaluate } from '../pattern/index.ts'
import { choiceAt, choiceCount, choicesOf, extrasOf, hintsOf, KINDS, lanesOf, pointFrom, settingsOf, type Kind, type Table } from './patch.ts'
import { distance, fingerprint, harmonicsOf, verdictOf, type Distance, type Fingerprint } from './score.ts'
import { randomFrom, Search } from './search.ts'

export const SAMPLE_RATE = 48000
/** patches rendered in one pass. Fixed, so the answer does not depend on how many browsers this machine runs */
const GROUP = 2
/** how much nearer another kind must be before it is preferred to a synth patch, whose settings a person knows */
const EASIER = 1
/** how many of a kind's nearest patches are played again before one is chosen, and how many strikes each gets.
 *  An oscillator starts where it happens to be, so one strike of a patch can measure nearer than the patch is. */
const AGAIN = 12, STRIKES = 4
/** strikes the chosen patch is measured over: detuned oscillators beat, so each strike has a level of its own */
const LAST = 16
/** rounds without getting nearer before a search is left for another */
const PATIENCE = 14
/** a kind this many dB behind the nearest is left out when a search that found nothing close starts again */
const BEHIND = 4

/** a note: when it starts and how long it is held, seconds; its MIDI number; its velocity, 0 to 1 */
export type MatchNote = [start: number, length: number, midi: number, velocity?: number]
/** a recording cut to the stretch that is matched, with what is played in it */
export interface Heard { audio: Stereo; notes: MatchNote[] }
export type Effort = 'quick' | 'normal' | 'thorough'
export const EFFORTS: Record<Effort, { draw: number; starts: number; look: number; settle: number; refine: number; tries: number }> = {
  quick: { draw: 48, starts: 2, look: 4, settle: 6, refine: 16, tries: 1 },
  normal: { draw: 72, starts: 3, look: 6, settle: 12, refine: 60, tries: 3 },
  thorough: { draw: 96, starts: 3, look: 16, settle: 24, refine: 160, tries: 2 },
}

export interface MatchOptions {
  kinds?: readonly Kind[]
  effort?: Effort
  /** the same sound on other notes: kept from the search, and what the answer is then judged on */
  check?: Heard
  seed?: number
  /** how many browsers render at once. Default: a third of the machine's cores, six at most */
  browsers?: number
  onProgress?: (p: { patches: number; kind: Kind; tone: number }) => void
}
export interface Match {
  kind: Kind
  /** the patch as code: one chain of controls per lane, at the recording's level */
  lanes: string[]
  /** how far it is from the recording it was fitted to */
  fitted: Distance
  /** how far it is on the notes the search never saw, where there were any */
  checked?: Distance
  verdict: 'close' | 'near' | 'poor'
  /** the nearest patch of each kind that was tried */
  tried: { kind: Kind; tone: number }[]
  /** how it sounds: the notes it was fitted to, and those it was checked on */
  audio: { fitted: Stereo; checked?: Stereo }
  patches: number
  /** how many times the search was started: again, from somewhere else, while nothing close was found */
  tries: number
  seconds: number
}

const ms = (x: number) => Math.round(x * 1000)
/** notes as a line() of the notation, a bar a second in steps of a thousandth */
export function lineOf(notes: MatchNote[], bars: number): string {
  const rows = notes.map(([t, l, m, v]) => { const at = ms(t); return [1 + Math.floor(at / 1000), at % 1000, Math.max(1, ms(l)), m, v ?? 1] })
  return `line(${JSON.stringify(rows)}, { bars: ${bars}, grid: 1000 })`
}
/** the patch as a piece that plays the notes it was matched on */
export function pieceOf(lanes: string[], notes: MatchNote[], seconds: number, about: string[] = []): string {
  return [...about.map((l) => `// ${l}`), 'setcpm(60)', `const notes = ${lineOf(notes, Math.ceil(seconds + 1))}`, ...lanes.map((l) => `$: notes${l}`), ''].join('\n')
}

/** Renders patches, a few browsers at a time. */
class Bench {
  private constructor(private readonly browsers: Browser[], private readonly dir: string) {}
  static async open(count: number): Promise<Bench> {
    // a patch plays no sound file, so the engine is handed an empty folder and the sounds need not be here
    const dir = mkdtempSync(join(tmpdir(), 'vos-music-match-'))
    const opened = await Promise.allSettled(Array.from({ length: count }, () => launchBrowser()))
    const bench = new Bench(opened.flatMap((o) => (o.status === 'fulfilled' ? [o.value] : [])), dir)
    const failed = opened.find((o) => o.status === 'rejected')
    if (failed) { await bench.close(); throw failed.reason }
    return bench
  }
  async close() { await Promise.all(this.browsers.map((b) => b.close())); rmSync(this.dir, { recursive: true, force: true }) }

  /** `strikes`: every pass has a seed of its own, so a patch handed in many times is heard as many strikes of it. In
   *  a search they share one, and two patches differ by what they are more than by where their oscillators start. */
  async play(patches: string[][], notes: MatchNote[], seconds: number, strikes = false): Promise<Stereo[]> {
    const groups = Array.from({ length: Math.ceil(patches.length / GROUP) }, (_, i) => patches.slice(i * GROUP, (i + 1) * GROUP))
    const out: Stereo[][] = []
    let next = 0
    await Promise.all(this.browsers.map(async (browser) => {
      for (;;) {
        const i = next++
        if (i >= groups.length) return
        out[i] = await this.group(browser, groups[i], notes, seconds, strikes ? i + 1 : 1)
      }
    }))
    return out.flat()
  }
  /** one pass: every patch on a bus of its own, all at once, each handed back alone */
  private async group(browser: Browser, patches: string[][], notes: MatchNote[], seconds: number, seed: number): Promise<Stereo[]> {
    const code = ['setcpm(60)', `const notes = ${lineOf(notes, Math.ceil(seconds + 1))}`, ...patches.flatMap((lanes, i) => lanes.map((l) => `$: notes${l}.orbit(${i + 1})`))].join('\n')
    const piece = evaluate(code), events = piece.events(seconds)
    const r = await renderEvents(events, { seconds, cps: piece.cps, sampleRate: SAMPLE_RATE, soundsDir: this.dir, browser, seed, split: events.map((e) => Number(e.value.orbit) - 1) })
    return patches.map((_, i) => r.stems?.[i] ?? [new Float32Array(r.audio[0].length), new Float32Array(r.audio[0].length)])
  }
}

const mean = (of: Distance[]): Distance => {
  const at = (k: keyof Distance) => of.reduce((s, d) => s + d[k], 0) / of.length
  return { cost: at('cost'), tone: at('tone'), shape: at('shape'), width: at('width'), gainDb: at('gainDb') }
}

export async function matchSound(heard: Heard, opts: MatchOptions = {}): Promise<Match> {
  const T0 = Date.now(), effort = EFFORTS[opts.effort ?? 'normal'], kinds = opts.kinds ?? KINDS, random = randomFrom(opts.seed ?? 1)
  if (!heard.notes.length) throw new Error('no notes: say what is played in the recording')
  const seconds = heard.audio[0].length / SAMPLE_RATE, wanted = fingerprint(heard.audio, SAMPLE_RATE)
  if (wanted.rmsDb < -80) throw new Error('the recording is silent over the stretch that is matched')
  const first = heard.notes.reduce((a, b) => (b[0] < a[0] ? b : a)), end = Math.min(seconds, Math.max(...heard.notes.map((n) => n[0] + n[1])))
  const table: Table = harmonicsOf(heard.audio, SAMPLE_RATE, (t) => {
    const on = heard.notes.filter((n) => t >= n[0] - 0.02 && t < n[0] + n[1] + 0.05).map((n) => n[2])
    return on.length ? on : [first[2]]
  }, end * 0.9)
  const hints = hintsOf(wanted, first[1])
  const bench = await Bench.open(opts.browsers ?? Math.min(6, Math.max(1, Math.floor(availableParallelism() / 3))))
  try {
    let patches = 0
    // the nearest of each kind: as one strike measured it, and over several
    const nearest = new Map<Kind, number>(), steady = new Map<Kind, number>()
    // the nearest points of this try
    const pool = new Map<Kind, { cost: number; at: number[] }[]>()
    const measure = (kind: Kind) => async (points: number[][]) => {
      const found = (await bench.play(points.map((p) => lanesOf(kind, p, table)), heard.notes, seconds)).map((a) => distance(wanted, fingerprint(a, SAMPLE_RATE)))
      patches += points.length
      nearest.set(kind, Math.min(nearest.get(kind) ?? Infinity, ...found.map((d) => d.tone)))
      pool.set(kind, [...(pool.get(kind) ?? []), ...points.map((at, i) => ({ at, cost: found[i].cost }))].sort((a, b) => a.cost - b.cost).slice(0, AGAIN))
      opts.onProgress?.({ patches, kind, tone: nearest.get(kind)! })
      return found.map((d) => d.cost)
    }
    /** points drawn across a kind's settings, the best few followed a little way, then the best one further */
    const explore = async (kind: Kind, plain: boolean) => {
      const extras = plain ? extrasOf(kind) : []
      const score = measure(kind), choices = choicesOf(kind), count = choiceCount(kind)
      const points = Array.from({ length: effort.draw }, (_, i) => {
        const p = i % 3 ? pointFrom(kind, hints, random) : settingsOf(kind).map(() => random())
        // every choice gets its share of the draw
        if (choices.length) p[choices[0]] = ((i % count) + 0.5) / count
        for (const e of extras) p[e] = 0
        return p
      })
      const costs = await score(points), starts: Search[] = [], had = new Set<number>()
      for (const i of costs.map((_, k) => k).sort((a, b) => costs[a] - costs[b])) {
        const choice = choices.length ? choiceAt(kind, points[i]) : starts.length
        if (had.has(choice)) continue
        had.add(choice)
        starts.push(new Search({ cost: costs[i], at: points[i] }, [...choices, ...extras], random))
        if (starts.length === effort.starts) break
      }
      for (const s of starts) for (let k = 0; k < effort.look; k++) await s.round(score)
      starts.sort((a, b) => a.best.cost - b.best.cost)
      for (let k = 0; k < effort.settle; k++) await starts[0].round(score)
      return starts
    }
    /** a patch heard over several strikes of itself */
    const judge = async (patchesOf: string[][], h: Heard, want: Fingerprint, strikes = STRIKES) => {
      const audio = await bench.play(patchesOf.flatMap((l) => Array.from({ length: strikes }, () => l)), h.notes, h.audio[0].length / SAMPLE_RATE, true)
      const each = audio.map((x) => distance(want, fingerprint(x, SAMPLE_RATE)))
      return patchesOf.map((lanes, i) => ({ lanes, audio: audio[i * strikes], d: mean(each.slice(i * strikes, (i + 1) * strikes)) }))
    }
    const settled = async (kind: Kind) => {
      const again = await judge(pool.get(kind)!.map((p) => lanesOf(kind, p.at, table)), heard, wanted)
      patches += again.length * STRIKES
      const best = again.reduce((x, y) => (y.d.cost < x.d.cost ? y : x))
      steady.set(kind, Math.min(steady.get(kind) ?? Infinity, best.d.tone))
      return { ...best, kind }
    }
    /** one whole search: every kind explored, and the nearest followed until its rounds are spent */
    const attempt = async (from: readonly Kind[], plain: boolean) => {
      pool.clear()
      const starts = new Map<Kind, Search[]>(), tried = []
      for (const kind of from) starts.set(kind, await explore(kind, plain))
      for (const kind of from) tried.push(await settled(kind))
      const low = Math.min(...tried.map((r) => r.d.cost))
      const { kind } = tried.find((r) => r.kind === 'synth' && r.d.cost <= low + EASIER) ?? tried.find((r) => r.d.cost === low)!
      // one that has stopped getting nearer gives its rounds to the next start, and then to a new walk, drawn wide,
      // from the nearest patch of all
      const [first, ...others] = starts.get(kind)!
      let search = first
      for (let k = 0; k < effort.refine; k++) {
        // the plain sound is found: now what a part added to it is worth
        const bare = plain && k < effort.refine >> 1, held = [...choicesOf(kind), ...(bare ? extrasOf(kind) : [])]
        if (plain && k === effort.refine >> 1) { search = new Search(pool.get(kind)![0], held, random); others.length = 0 }
        if (search.still >= PATIENCE) search = others.shift() ?? new Search(pool.get(kind)![0], held, random, 0.3)
        await search.round(measure(kind))
      }
      const { lanes } = await settled(kind)
      return { kind, ...(await judge([lanes], heard, wanted, LAST))[0] }
    }
    // A search can stop a long way from a patch that is there to be found: a part added early hides what is wrong with
    // the tone under it. One that ends on nothing close is started again, with every such part left out until the
    // tone is found. Only the notes it is fitted to say so: the ones it is checked on have no part in it.
    let fitted = await attempt(kinds, false), tries = 1
    for (; tries < effort.tries && verdictOf(fitted.d.tone) !== 'close'; tries++) {
      const top = Math.min(...steady.values()), next = await attempt(kinds.filter((k) => steady.get(k)! <= top + BEHIND), true)
      if (next.d.cost < fitted.d.cost) fitted = next
    }
    const { kind, lanes } = fitted
    const checked = opts.check ? (await judge([lanes], opts.check, fingerprint(opts.check.audio, SAMPLE_RATE), LAST))[0] : undefined
    const level = `.postgain(${Number((10 ** (fitted.d.gainDb / 20)).toPrecision(3))})`
    const turned = (a: Stereo): Stereo => a.map((ch) => ch.map((x) => x * 10 ** (fitted.d.gainDb / 20))) as Stereo
    return {
      kind, lanes: lanes.map((l) => l + level), fitted: fitted.d, checked: checked?.d,
      verdict: verdictOf((checked ?? fitted).d.tone),
      tried: kinds.map((k) => ({ kind: k, tone: steady.get(k)! })),
      audio: { fitted: turned(fitted.audio), checked: checked && turned(checked.audio) },
      patches, tries, seconds: (Date.now() - T0) / 1000,
    }
  } finally {
    await bench.close()
  }
}
