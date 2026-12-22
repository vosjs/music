---
'@vosjs/music': minor
---

A piece can be played as it is read. `playLive(plan)` (from `@vosjs/music/live`) runs the engine's own pass in a running AudioContext, building its voices a stretch ahead of the clock, so a piece sounds a moment after it is planned; `swap(plan)` takes a changed piece over on the next stretch boundary while what was sounding rings out, and `loop` brings a piece round. The supersaw's notes can be played by a compiled voice (one WebAssembly worklet node for a stretch of a bus, `compiled: true` on a render, on by default in a player), which is what lets a full piece keep up with the clock; a render is unchanged unless it asks for it.
