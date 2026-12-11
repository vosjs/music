# @vosjs/music

## 0.2.0

### Minor Changes

- 57cca53: `vos-music tempo <cues> --bpm <low>-<high>` (and `fitTempo`) answers the tempos at which moments in seconds fall on bar lines, for music written to a film's cuts. A render writes `<out.wav>.facts.json` beside the audio: the piece's tempo, the length of its bars and beats, the bar lines where parts come in and go out, and how it ends, read from its events (`pieceFacts` in `@vosjs/music/checks`). `@vosjs/music/cli` exports the command line, so another one can host these commands under its own name.

## 0.1.0

### Minor Changes

- a3e5561: The first release. `@vosjs/music` is music written as code: a piece is a small JavaScript file in a Tidal-style notation, which the package evaluates to a list of events and renders offline, through Web Audio in a headless browser, into a mastered WAV with a record of every sound it played. It installs a `vos-music` command beside the library: `render`, `check`, `cards`, `sounds fetch` and `sounds verify`, and the notes, arrangement and clarity checks.
- 0128e24: `pieceForm(code)` reads a piece's length from its own events: the number of bars after which every part comes round. `renderStems` takes `onRender(done, total)`, called as each of its renders ends.
