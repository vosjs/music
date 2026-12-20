---
"@vosjs/music": patch
---

Long pieces that use the analog filters (`ftype`) or the worklet synths render in time proportional to their length. Finished voices kept their worklet nodes wired in, Chrome went on visiting them, and the render time grew with the square of the length: a 138 s piece with chord stabs through the ladder filter was not done after 25 minutes and now takes under two. The sound is unchanged, bit for bit.
