---
'@vosjs/music': minor
---

A piece can name its sections: `sections('intro 16 | drop 32 | break 16 | drop 32 | outro 8')`, each a name and a length in bars. It is a label and changes no note. A section is read in blocks of 16 bars and phrases of 4 (`{ block, phrase }` sets another unit). The names are in the piece's facts and in the map a page draws (`view.layout`), with `placeOf` and `placeWords` to say where a bar stands ("drop 1, block 2, bar 7"). The note checks gain three rows for a piece that names its sections: the plan read back with any bar that sounds outside it, and whether each block turns and closes on bars that differ from the phrase before.
