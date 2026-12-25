---
'@vosjs/music': minor
---

A host can give one bar of a seat to another member and hear it, without changing the piece's code: `planLive(code, { recast: [{ seat: 'bass', bar: 6, who: ['turn'] }] })` reads the piece as it would be with that bar written into its `cast()` plan. The bar is that one bar of the piece (not every round of the plan), `who` may name two members or nobody, and the rows are the piece's own, so a player takes the plan over with `swap()`. A member or a seat the piece does not have stops the reading with a sentence that names it.
