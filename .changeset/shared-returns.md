---
'@vosjs/music': minor
---

Several buses can share one reverb and one echo. `mix(1, { send: { 9: 0.3 } })` feeds what leaves bus 1 to bus 9 too, and `mix(9, { room: 1, roomsize: 3 })` or `mix(8, { delay: 1, delaysync: '3/16' })` makes that bus the return, with the settings a note's `room` and `delay` take. A send can be automated, a return can be filtered, compressed, ducked and sent on, and a part that ducks keeps the tail it already sent. A piece that sends nothing renders as before, bit for bit.
