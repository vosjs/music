---
'@vosjs/music': minor
---

`vos-music levels <out.wav>` prints the level of a render over time as rows of text: the mix and, when it was rendered with stems, each stem, one character a stretch of time, on one scale, under a ruler of the piece's bars. It reads the files a render wrote and renders nothing. `--from` and `--to` show a stretch (a shorter one is drawn finer), `--marks` puts a `|` at a moment in seconds, and `--json` gives every column in dBFS. It is for a reader that cannot hear: when each part sounds, how loud it is beside the others, and the shape of a moment such as a swell or a tail. `levelsOf` and `formatLevels` are exported from `@vosjs/music/checks`.
