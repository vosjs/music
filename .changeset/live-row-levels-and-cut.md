---
'@vosjs/music': minor
---

A live player gives a row a level and can cut a changed row over at once. `player.setLevels({ row: gain })` is a level on voices that are already sounding, so it is heard as it is set, with no new pass. `player.swap(plan, { cut: [rows] })` shuts what those rows are sounding where the new plan takes over and picks their held notes up part way through, so a row whose sound or notes changed is heard changed on the next stretch and not at its next note; rows that are not named ring out as before.
