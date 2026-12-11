// One clock for everything that moves with the playhead: the time, the bar and beat, the playhead itself and
// the marks beside the code. Each is written straight to its element once a frame, so the page does not
// render again sixty times a second.
import { Player } from './audio.ts'

export const player = new Player()

let version = 0
player.onChange(() => { version++ })
export const playerVersion = () => version
export const watchPlayer = (fn: () => void) => player.onChange(fn)

const each = new Set<(t: number) => void>()
/** calls `fn` with the playhead's time on every frame; returns how to stop */
export function onFrame(fn: (t: number) => void): () => void {
  each.add(fn)
  fn(player.position())
  return () => each.delete(fn)
}

let last = -1
function loop() {
  const t = player.position()
  // nothing moved: nothing to write (a paused page costs nothing)
  if (t !== last) { last = t; for (const fn of each) fn(t) }
  requestAnimationFrame(loop)
}
requestAnimationFrame(loop)
/** writes every moving thing again now, for when what is shown changed but the time did not */
export const repaint = () => { last = -1 }
