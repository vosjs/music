# @vosjs/music

## 0.2.2

### Patch Changes

- d1061fe: A render writes the piece's notes as data: beside `out.wav`, `out.wav.events.json` holds the layers of the piece from the drums to the lead (each with its role and the sounds it plays) and every note and hit as `[start, length, layer, pitch, level]`, with the times in seconds and the pitch a MIDI number (null on drums and effects). It is what a picture of the piece is drawn from, a piano roll or a visual that follows the playhead. Like the facts, it is read from the piece's events and is not written for a bar range. In code, `soundingEvents(code, seconds)` returns the same data.

## 0.2.1

### Patch Changes

- 657ea82: `render` takes a bar range: `vos-music render piece.js bars.wav --bars 9..12` renders only those bars of the piece (counted from 1, both included; `--bars 9` is one bar), and `--times 4` plays them that many times end to end. The piece is still played from its start, so the bars hold what they hold in the piece (what rings into them, the mix as it stands there); the loudness, trim and limiter are the excerpt's own, `--stems` cuts the stems with it, and the provenance says which stretch it is (`excerpt`). No facts file is written for an excerpt. In code, `renderPiece` and `renderStems` take `excerpt: { from, times }`, and `barSpan(code, first, last)` gives a bar range in seconds.

## 0.2.0

### Minor Changes

- 57cca53: `vos-music tempo <cues> --bpm <low>-<high>` (and `fitTempo`) answers the tempos at which moments in seconds fall on bar lines, for music written to a film's cuts. A render writes `<out.wav>.facts.json` beside the audio: the piece's tempo, the length of its bars and beats, the bar lines where parts come in and go out, and how it ends, read from its events (`pieceFacts` in `@vosjs/music/checks`). `@vosjs/music/cli` exports the command line, so another one can host these commands under its own name.

## 0.1.0

### Minor Changes

- a3e5561: The first release. `@vosjs/music` is music written as code: a piece is a small JavaScript file in a Tidal-style notation, which the package evaluates to a list of events and renders offline, through Web Audio in a headless browser, into a mastered WAV with a record of every sound it played. It installs a `vos-music` command beside the library: `render`, `check`, `cards`, `sounds fetch` and `sounds verify`, and the notes, arrangement and clarity checks.
- 0128e24: `pieceForm(code)` reads a piece's length from its own events: the number of bars after which every part comes round. `renderStems` takes `onRender(done, total)`, called as each of its renders ends.
