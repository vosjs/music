---
"@vosjs/music": patch
---

The true-peak meter counts a render's first sample and last two, which it skipped before, and `render` warns when the 24-bit WAV it writes clips, with how many frames and where the first one is.
