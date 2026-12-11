// The transport: a take's rendered files played through Web Audio.
//
// Two slots, A and B. Alone, a take sits in A. In a comparison both slots play at once from the same
// position and only one is heard; switching is an equal-power crossfade of a few milliseconds, so there is
// no gap and no click. Solo and mute play slot A's stems in place of its mix: every stem runs in step with
// the mix, and a part is turned up or down by its own gain.
//
// Everything that sounds is started at one moment of the audio clock with one offset, so the files stay
// sample-aligned for as long as they play.

export interface Track {
  /** what names the take: its id */
  id: string
  mixUrl: string
  seconds: number
  /** the stems by row id, and the gain that brings them to the mix's level (linear) */
  stems: { row: string; url: string }[]
  stemGain: number
}

export interface Range { from: number; to: number }

type Slot = 'a' | 'b'
interface Voice { source: AudioBufferSourceNode; gain: GainNode }

const SWITCH = 0.008
const FADE = 0.012
const LEAD = 0.03

export class Player {
  private ctx: AudioContext | null = null
  private out: GainNode | null = null
  private buffers = new Map<string, Promise<AudioBuffer>>()
  private tracks: Record<Slot, Track | null> = { a: null, b: null }
  private mixes: Record<Slot, AudioBuffer | null> = { a: null, b: null }
  private stems = new Map<string, AudioBuffer>()
  private stemsOf: string | null = null
  private stemsWanted = false
  private audible: (row: string) => boolean = () => true

  private bus: Record<Slot, GainNode | null> = { a: null, b: null }
  private mixVoice: Record<Slot, Voice | null> = { a: null, b: null }
  private stemBus: GainNode | null = null
  private stemVoices = new Map<string, Voice>()

  private heardSlot: Slot = 'a'
  private isPlaying = false
  private startedAt = 0
  private offset = 0
  private range: Range | null = null
  /** counts what is playing: a voice that ends after another start belongs to no one */
  private generation = 0
  /** counts what is loaded: a file that arrives after the takes changed is dropped */
  private loaded = 0
  private listeners = new Set<() => void>()

  /** how many stems are still being read, while solo or mute waits for them */
  stemsLoading = 0
  /** in words, when a file could not be read or decoded */
  problem: string | null = null
  /** true while the take in A is being read */
  loading = false

  onChange(fn: () => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  private changed() { for (const fn of this.listeners) fn() }

  private audio(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })
      this.out = this.ctx.createGain()
      this.out.connect(this.ctx.destination)
      for (const s of ['a', 'b'] as Slot[]) {
        const g = this.ctx.createGain()
        g.gain.value = s === this.heardSlot ? 1 : 0
        g.connect(this.out)
        this.bus[s] = g
      }
      this.stemBus = this.ctx.createGain()
      this.stemBus.gain.value = 0
      this.stemBus.connect(this.bus.a!)
    }
    return this.ctx
  }

  private buffer(url: string): Promise<AudioBuffer> {
    let p = this.buffers.get(url)
    if (!p) {
      p = fetch(url).then(async (res) => {
        if (!res.ok) throw new Error(`${res.status}`)
        return this.audio().decodeAudioData(await res.arrayBuffer())
      })
      p.catch(() => this.buffers.delete(url))
      this.buffers.set(url, p)
      // a few mixes are kept decoded, so going back to a take is at once; the oldest goes first
      if (this.buffers.size > 6) for (const k of this.buffers.keys()) { if (k !== url && !this.inUse(k)) { this.buffers.delete(k); break } }
    }
    return p
  }
  private inUse(url: string) { return this.tracks.a?.mixUrl === url || this.tracks.b?.mixUrl === url }

  get playing() { return this.isPlaying }
  get heard(): Slot { return this.heardSlot }
  get loop(): Range | null { return this.range }
  get usingStems() { return this.stemsWanted && this.stemsOf === this.tracks.a?.id && this.stemsLoading === 0 && !this.tracks.b }

  /** the length of what is loaded: the longer of the two takes in a comparison */
  get seconds(): number { return Math.max(this.tracks.a?.seconds ?? 0, this.tracks.b?.seconds ?? 0) }

  /** where the playhead is, in seconds */
  position(): number {
    if (!this.isPlaying || !this.ctx) return this.offset
    let p = this.offset + Math.max(0, this.ctx.currentTime - this.startedAt)
    const r = this.range
    if (r && p >= r.to) p = r.from + ((p - r.from) % (r.to - r.from))
    return Math.min(p, this.seconds)
  }

  /** Puts takes in the slots. The position is kept, and so is playing. */
  async load(a: Track | null, b: Track | null = null): Promise<void> {
    const same = (x: Track | null, y: Track | null) => (x?.id ?? null) === (y?.id ?? null)
    if (same(a, this.tracks.a) && same(b, this.tracks.b)) {
      // the same takes, perhaps known better now (the stems of A arrive with its map)
      this.tracks = { a, b }
      if (this.stemsWanted) void this.readStems()
      return
    }
    const at = this.position(), was = this.isPlaying
    const turn = ++this.loaded
    this.silence()
    this.tracks = { a, b }
    this.mixes = { a: null, b: null }
    if (!b && this.heardSlot === 'b') this.setHeard('a', true)
    if (a?.id !== this.stemsOf) { this.stems.clear(); this.stemsOf = null }
    this.stemsLoading = 0
    this.problem = null
    this.loading = Boolean(a)
    this.offset = Math.min(at, this.seconds)
    this.isPlaying = false
    this.changed()
    try {
      const [ma, mb] = await Promise.all([a ? this.buffer(a.mixUrl) : null, b ? this.buffer(b.mixUrl) : null])
      if (turn !== this.loaded) return
      this.mixes = { a: ma, b: mb }
    } catch {
      if (turn !== this.loaded) return
      this.problem = 'The audio of this take could not be read.'
    }
    this.loading = false
    if (this.range && this.range.to > this.seconds) this.range = null
    if (was && !this.problem) this.start(this.offset)
    this.changed()
    if (this.stemsWanted) void this.readStems()
  }

  async play() {
    if (this.isPlaying || !this.mixes.a) return
    await this.audio().resume()
    const end = this.range ? this.range.to : this.seconds
    this.start(this.offset >= end - 0.01 ? (this.range?.from ?? 0) : this.offset)
    this.changed()
  }

  pause() {
    if (!this.isPlaying) return
    this.offset = this.position()
    this.silence()
    this.isPlaying = false
    this.changed()
  }

  toggle() { if (this.isPlaying) this.pause(); else void this.play() }

  seek(t: number) {
    const to = Math.max(0, Math.min(t, this.seconds))
    // a seek outside the looped bars lets the loop go: the person has gone somewhere else
    if (this.range && (to < this.range.from || to >= this.range.to)) this.range = null
    if (this.isPlaying) { this.silence(); this.start(to) } else this.offset = to
    this.changed()
  }

  /** loops a stretch (seconds), or none. A playhead outside it is brought to its start. */
  setLoop(range: Range | null) {
    const r = range && range.to - range.from > 0.02 ? { from: Math.max(0, range.from), to: Math.min(range.to, this.seconds) } : null
    const at = this.position()
    this.range = r
    const to = r && (at < r.from || at >= r.to) ? r.from : at
    if (this.isPlaying) { this.silence(); this.start(to) } else this.offset = to
    this.changed()
  }

  /** which take of a comparison is heard: an equal-power crossfade, both still running */
  hear(slot: Slot) {
    if (slot === this.heardSlot || (slot === 'b' && !this.tracks.b)) return
    this.setHeard(slot, false)
    this.changed()
  }
  private setHeard(slot: Slot, atOnce: boolean) {
    this.heardSlot = slot
    if (!this.ctx) return
    const now = this.ctx.currentTime
    for (const s of ['a', 'b'] as Slot[]) {
      const g = this.bus[s]!.gain
      const from = g.value, to = s === slot ? 1 : 0
      g.cancelScheduledValues(now)
      if (atOnce) { g.setValueAtTime(to, now); continue }
      // a quarter turn of a sine: the two gains keep their summed power through the switch
      const n = 32, curve = new Float32Array(n)
      for (let i = 0; i < n; i++) { const x = i / (n - 1); curve[i] = to > from ? from + (to - from) * Math.sin((x * Math.PI) / 2) : to + (from - to) * Math.cos((x * Math.PI) / 2) }
      try { g.setValueCurveAtTime(curve, now, SWITCH) } catch { g.setValueAtTime(to, now) }
    }
  }

  /** Which rows are heard. With every row heard the mix plays; else the stems do, once they are read. */
  setRows(audible: (row: string) => boolean, all: boolean) {
    this.audible = audible
    this.stemsWanted = !all
    if (this.stemsWanted) void this.readStems()
    this.balance()
    this.changed()
  }

  private async readStems() {
    const track = this.tracks.a
    if (!track || this.tracks.b || !track.stems.length || this.stemsOf === track.id || this.stemsLoading) return
    const turn = this.loaded
    this.stemsLoading = track.stems.length
    this.changed()
    try {
      const read = new Map<string, AudioBuffer>()
      await Promise.all(track.stems.map(async (s) => {
        const b = await this.buffer(s.url)
        // a stem is not kept in the mixes' cache: it lives as long as its take is open
        this.buffers.delete(s.url)
        read.set(s.row, b)
        if (turn === this.loaded) { this.stemsLoading--; this.changed() }
      }))
      if (turn !== this.loaded) return
      this.stems = read
      this.stemsOf = track.id
    } catch {
      if (turn === this.loaded) { this.stemsLoading = 0; this.problem = 'The stems of this take could not be read, so solo and mute are resting.'; this.changed() }
      return
    }
    this.stemsLoading = 0
    if (this.isPlaying && this.ctx) {
      // join the running mix: the stems start at a moment just ahead, at the position the mix will have then
      const when = this.ctx.currentTime + LEAD
      let at = this.offset + (when - this.startedAt)
      const r = this.range
      if (r && at >= r.to) at = r.from + ((at - r.from) % (r.to - r.from))
      this.startStems(when, at)
    }
    this.balance()
    this.changed()
  }

  /** the gains of the mix, the stems and each row, moved to where they should be */
  private balance() {
    if (!this.ctx) return
    const now = this.ctx.currentTime
    const stems = this.usingStems
    const ramp = (g: AudioParam, to: number) => { g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); g.linearRampToValueAtTime(to, now + FADE) }
    if (this.mixVoice.a) ramp(this.mixVoice.a.gain.gain, stems ? 0 : 1)
    ramp(this.stemBus!.gain, stems ? (this.tracks.a?.stemGain ?? 1) : 0)
    for (const [row, v] of this.stemVoices) ramp(v.gain.gain, this.audible(row) ? 1 : 0)
  }

  private start(at: number) {
    const ctx = this.audio()
    const when = ctx.currentTime + LEAD
    this.startedAt = when
    this.offset = at
    this.isPlaying = true
    const turn = ++this.generation
    for (const s of ['a', 'b'] as Slot[]) {
      const buffer = this.mixes[s]
      if (!buffer || at >= buffer.duration) continue
      const gain = ctx.createGain()
      gain.gain.value = s === 'a' && this.usingStems ? 0 : 1
      gain.connect(this.bus[s]!)
      const source = this.source(buffer, gain, when, at)
      this.mixVoice[s] = { source, gain }
    }
    // the take ends when its longest mix does; a loop never ends
    const longest = (this.mixes.b && this.mixes.b.duration > (this.mixes.a?.duration ?? 0) ? this.mixVoice.b : this.mixVoice.a) ?? this.mixVoice.a ?? this.mixVoice.b
    if (longest && !this.range) longest.source.onended = () => {
      if (turn !== this.generation) return
      this.silence()
      this.isPlaying = false
      this.offset = this.seconds
      this.changed()
    }
    if (this.stemsOf === this.tracks.a?.id && !this.tracks.b) this.startStems(when, at)
    this.stemBus!.gain.value = this.usingStems ? (this.tracks.a?.stemGain ?? 1) : 0
  }

  private startStems(when: number, at: number) {
    const ctx = this.audio()
    for (const [row, buffer] of this.stems) {
      if (at >= buffer.duration) continue
      const gain = ctx.createGain()
      gain.gain.value = this.audible(row) ? 1 : 0
      gain.connect(this.stemBus!)
      this.stemVoices.set(row, { source: this.source(buffer, gain, when, at), gain })
    }
  }

  private source(buffer: AudioBuffer, to: AudioNode, when: number, at: number): AudioBufferSourceNode {
    const source = this.audio().createBufferSource()
    source.buffer = buffer
    const r = this.range
    if (r && r.to <= buffer.duration + 1e-3) { source.loop = true; source.loopStart = r.from; source.loopEnd = Math.min(r.to, buffer.duration) }
    source.connect(to)
    source.start(when, at)
    return source
  }

  /** stops everything that sounds, with a fade short enough to pass for at once and long enough not to click */
  private silence() {
    this.generation++
    if (!this.ctx) return
    const now = this.ctx.currentTime
    const end = (v: Voice) => {
      v.source.onended = null
      v.gain.gain.cancelScheduledValues(now)
      v.gain.gain.setValueAtTime(v.gain.gain.value, now)
      v.gain.gain.linearRampToValueAtTime(0, now + 0.006)
      try { v.source.stop(now + 0.01) } catch { /* it had not started */ }
      setTimeout(() => { v.source.disconnect(); v.gain.disconnect() }, 80)
    }
    for (const s of ['a', 'b'] as Slot[]) { if (this.mixVoice[s]) end(this.mixVoice[s]!); this.mixVoice[s] = null }
    for (const v of this.stemVoices.values()) end(v)
    this.stemVoices.clear()
  }
}
