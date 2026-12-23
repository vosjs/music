---
'@vosjs/music': minor
---

`vos-music match <recording> <out.js> --notes "c3 eb3 g3"` finds the nearest patch the engine can play to a recorded sound and writes it as a piece: a synth voice, FM, or a wavetable read out of the recording. It says how far off the patch is, judged on notes the search never heard when `--check` hands it some, and exits 1 when nothing it can play is near. `--compare` writes the recording and the match side by side. `matchSound` in `@vosjs/music/match` does the same from code.
