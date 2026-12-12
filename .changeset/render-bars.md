---
'@vosjs/music': patch
---

`render` takes a bar range: `vos-music render piece.js bars.wav --bars 9..12` renders only those bars of the piece (counted from 1, both included; `--bars 9` is one bar), and `--times 4` plays them that many times end to end. The piece is still played from its start, so the bars hold what they hold in the piece (what rings into them, the mix as it stands there); the loudness, trim and limiter are the excerpt's own, `--stems` cuts the stems with it, and the provenance says which stretch it is (`excerpt`). No facts file is written for an excerpt. In code, `renderPiece` and `renderStems` take `excerpt: { from, times }`, and `barSpan(code, first, last)` gives a bar range in seconds.
