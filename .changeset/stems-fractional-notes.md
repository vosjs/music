---
'@vosjs/music': patch
---

A stems render no longer stops at a note written as a number in text. `render --stems groups` refused a piece that holds one, a fraction included (`note("34.80")`, a sample pitched between two semitones), with "not a note name", though the same piece rendered without stems. The notes check reads such a note as its number too.
