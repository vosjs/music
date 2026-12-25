---
'@vosjs/music': patch
---

A piece played live no longer goes silent while its place moves on. A render made ahead of the clock is heard only once enough of it is in hand, and hands back to voices before it runs out; it now runs up to half a minute ahead. Where voices miss nearly every buffer, the player holds its place, renders, and goes on from there.
