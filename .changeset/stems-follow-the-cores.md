---
'@vosjs/music': minor
---

Stems render as many at once as the machine has cores for. A stem is one more render of the whole piece, and four ran at a time whatever the machine: a piece of sixteen parts took 40 s to cut by part on an 18-core machine, and takes 19 s now. The number is the cores less two, at least 4 and at most 16; `render --jobs <n>` sets it, and `renderStems` takes it as `concurrency`. How many run at once changes how long the stems take and nothing in them: the samples are the same. `check` and `clarity-check`, which render five side by side, now run all five at once.
