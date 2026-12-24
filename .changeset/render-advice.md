---
'@vosjs/music': minor
---

A render says when a reverse swell does not rise, and when a bus clipper has no ceiling of its own. A swell is the first seconds of its note played backwards, so on a held note, or a sound that comes up slowly, it starts loud and falls into its target. Each swell is now measured as it is rendered, and one that rises by less than 3 dB is named by where it lands: `advice: swell into 11.21 s: falls 12.1 dB`. A bus clipper driven by `clipdb` with no `clipceil` is named as well: its ceiling is then 0 dBFS, and on a bus that peaks under the knee `clipdb` clips nothing and is only gain. `check` shows the same rows, the clipper's with `--no-render` too. Advice changes neither the audio nor the exit code; a render's result carries it as `advice`.
