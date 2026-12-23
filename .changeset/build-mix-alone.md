---
'@vosjs/music': minor
---

`buildLive(plan, { rows: false })` builds the mix alone: the render a file gets, with no row rendered beside it, which is about twice as quick on a piece of sixteen rows. Its stretches are handed over once the render is done, in the same order and lengths, with no rows, and `onProgress` says how far the render has got meanwhile. `renderEngine` takes the same `onProgress` for a render that is not split.
