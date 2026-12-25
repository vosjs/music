---
'@vosjs/music': minor
---

A live piece that is too heavy to be made in time is rendered ahead of the clock and played from memory. `playLive` turns to it by itself once the browser has dropped sound (`ahead: 'auto'`, the default), from the start with `ahead: true`, and never with `ahead: false`; `player.ahead` says which is heard. A short stretch that goes round is rendered once. A change by hand goes back to voices made live, and is heard within a fifth of a second or so while a render plays.
