// A player's clock: the audio thread says that a little more of the piece has been played, about fifty times a
// second. A page's own timers cannot be counted on for this. A browser runs the timers of a page nobody is
// looking at (a tab behind another, a window that is covered or put away) once a second, sound or no sound,
// and a player that builds a fifth of a second ahead on such a timer plays one note in five where it belongs.
// A message from the audio thread is not a timer, and comes while there is sound to make.

/** how many render quanta lie between two messages (8: 21 ms at 48 kHz) */
const QUANTA = 8
const CLOCK_WORKLET = `registerProcessor('vos-live-clock', class extends AudioWorkletProcessor { constructor() { super(); this.n = 0 } process() { if (++this.n >= ${QUANTA}) { this.n = 0; this.port.postMessage(0) } return true } })`

/** a processor's name can be taken once in a context, whoever plays in it */
const ready = new WeakMap<BaseAudioContext, Promise<void>>()

/** A node that sends its port a message every few render quanta for as long as it is connected on the way to
 *  the context's output. It has one output and puts out silence. */
export async function clockNode(ctx: BaseAudioContext): Promise<AudioWorkletNode> {
  let module = ready.get(ctx)
  if (!module) {
    const url = URL.createObjectURL(new Blob([CLOCK_WORKLET], { type: 'application/javascript' }))
    module = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url))
    ready.set(ctx, module)
    module.catch(() => ready.delete(ctx))
  }
  await module
  return new AudioWorkletNode(ctx, 'vos-live-clock', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] })
}

/** a beat that comes this long after the one before it came late, seconds */
const BEAT_LATE = 0.1
/** the furthest ahead of the clock a player builds, however late its beats come, seconds */
export const LEAD_MOST = 2.5
/** how long it takes the lead to come half way back to the usual one once beats are on time, seconds */
const LEAD_HALF = 10

/** How far ahead of the clock a player builds after a beat that came `gap` seconds after the one before it,
 *  given how far it built until then and how far it builds when nothing is in its way (`usual`). A late beat
 *  sets it to the usual lead and twice the gap, so the next gap of that length is covered with room to spare,
 *  at most LEAD_MOST; beats on time bring it back down, half way every LEAD_HALF seconds. */
export function leadAfter(lead: number, gap: number, usual: number): number {
  if (!(gap > 0)) return lead
  if (gap >= BEAT_LATE) return Math.min(LEAD_MOST, Math.max(lead, usual + 2 * gap))
  return usual + (lead - usual) * 0.5 ** (gap / LEAD_HALF)
}
