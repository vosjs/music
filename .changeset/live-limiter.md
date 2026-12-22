---
'@vosjs/music': minor
---

A piece played live is held under its ceiling by the limiter its file gets: the same look-ahead, inter-sample peaks and release, with the piece's own `master({ ceiling, limitrelease })`. It is on unless `playLive(plan, { limit: false })`, passes the sound on 3 ms late, and leaves sound under the ceiling as it was. `trim` and `player.setTrim(db)` set the level before it, so the `trimDb` that `finishMaster` answers plays the piece at that file's level. Two players can also share one `AudioContext`. Renders are unchanged.
