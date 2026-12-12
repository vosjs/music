---
'@vosjs/music': patch
---

A render writes the piece's notes as data: beside `out.wav`, `out.wav.events.json` holds the layers of the piece from the drums to the lead (each with its role and the sounds it plays) and every note and hit as `[start, length, layer, pitch, level]`, with the times in seconds and the pitch a MIDI number (null on drums and effects). It is what a picture of the piece is drawn from, a piano roll or a visual that follows the playhead. Like the facts, it is read from the piece's events and is not written for a bar range. In code, `soundingEvents(code, seconds)` returns the same data.
