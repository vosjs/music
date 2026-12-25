---
'@vosjs/music': patch
---

A piece that places one-off notes on a slow cycle (`note('c2').slow(96).late(24)`) is read much faster: a control on a long note no longer costs the square of the note's length. A 91-bar song of such cues went from 9.2 s to 1.1 s for its first 100 seconds. What plays is unchanged.
