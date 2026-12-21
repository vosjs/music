---
'@vosjs/music': minor
---

A piece can be built in the page that shows it. `@vosjs/music/live` plans a piece from its code (`planLive`: its length, its rows, a lane of notes or hits a row) and builds it there (`buildLive`): one pass of the engine gives the whole mix and every row alone, handed over stretch by stretch while it renders, with the sound files fetched from the published set. The mix is the audio `vos-music render` gives before the end of the master chain.

`renderEvents` takes `split` (the stem each event belongs to) and answers every stem beside the mix from that one pass, where a stem render took a pass a stem. `@vosjs/music/view` holds the rows and lanes of a piece (`buildView`), which the studio draws from.
