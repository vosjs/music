---
'@vosjs/music': patch
---

A reverse swell is drawn where it is heard. A note with `swell` plays for the swell's length and ends where the note is written, but a piece's map (`buildView`, which `planLive` hands a page) and its sounding events (`soundingEvents`, a render's `events.json`) placed it at the note's own start and length, so a swell into bar 5 was drawn in bar 5, after it had sounded. Both now give the seconds it sounds in. The rule is one module, `pattern/swell.ts`, which the engine that plays a swell reads too.
