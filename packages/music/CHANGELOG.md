# @vosjs/music

## 0.5.1

### Patch Changes

- 804d577: A stems render no longer stops at a note written as a number in text. `render --stems groups` refused a piece that holds one, a fraction included (`note("34.80")`, a sample pitched between two semitones), with "not a note name", though the same piece rendered without stems. The notes check reads such a note as its number too.

## 0.5.0

### Minor Changes

- b564562: A trailer orchestra: string sections and articulations, low brass, rolls, more hits, a per-note section stacker and recorded halls for the reverb.

  - `section(n)` plays one note as n players: copies apart in pitch (`secspread`, cents), time (`sectime`, ms) and place (`secpan`, a power-keeping balance), each at 1/sqrt(n) of the level. A sampled sound gives each copy its next round robin; a synth plays each as its own voice. The offsets come from the note and the render's seed, so a section renders the same every time, and `section(1)` is the note itself.
  - `roomtype("ir")` with `roomir(name)` puts a recorded impulse response in a note's reverb: `karlskirche`, `notredame` or `standrews` (the sounds `ir_karlskirche`, `ir_notredame`, `ir_standrews`, CC0 from Freesound). A mono recording is made stereo by fixed allpasses, the level matches the made reverb of the same length, `roomsize` cuts it shorter, and the file is listed, credited and held to the sound set like any sound.
  - New CC0 sounds from VSCO-2-CE and VCSL: `strings_spic`, `strings_pizz`, `strings_trem`, `strings_sus` and their sections (`violins_*`, `violas_*`, `celli_*`, `basses_*` for spic, pizz and trem; `violins_sus`, `violas_sus`, `celli_sus`), `trombone`, `trombone_short`, `brass_fall`, `tuba`, `tuba_stac`, `trumpet`, `horn_stac`, `timpani_roll`, `cymbal_roll`, `bassdrum_cresc`.
  - `impact` gains n 4-29 (layered hits, and 18 CC0 hits from a Freesound pack, each with its own credit), `taiko_ens` n 8-15, `gong` n 7-15 (a VSCO gong pp to fff and a roll). Their earlier files keep their `n`.
  - The sound set version moves to `29dbd7da2c84`, which must be uploaded to the sound host before a render can fetch it.

  Pieces that use none of the new controls or sounds render bit-identically to before.

## 0.4.0

### Minor Changes

- 73aa6ab: The reference cards and their commands are gone. The `cards` command and the `reference` command (which downloaded a card's track, into the folder its environment variable named) no longer exist, the package no longer ships `reference/cards/`, and the `@vosjs/music/reference` and `@vosjs/music/reference/cards/*` exports are removed. `check` no longer lays a piece beside a card (its card flag and `--all` are gone), nor does `arrangement-check` (its card flag and `--exact-card` are gone). `@vosjs/music/checks` no longer exports `compareToReference`, `summarizeMeasures` or the `ReferenceCard`, `CompareOptions` and `MeasureSummary` types.

  Nothing replaces them. `check` and `arrangement-check` still lay a piece beside the same targets and ranges as before, with the same rows and numbers: those were never read from the cards.

## 0.3.0

### Minor Changes

- 4771318: The engine gets the dubstep tools, renders the same to the bit every time, and plays 53 CC0 vocal one-shots.

  - New controls, per note and (where it makes sense) on a bus or the master: `ott` (3-band upward and downward compression), `clipper` (4x oversampled soft or hard clipping), `formant` / `formantseq` (a vowel morph) and `syllable`, a per-note tempo-synced LFO (`lfosync` with `lfolpf`, `lfofm`, `lfofb`, `lfoformant`, `lfogain`, `lfopitch`), FM index lanes and operator feedback (`fmfb`, `fmos`, an oversampled FM worklet), `comb`, `flanger`, a multi-stage phaser (`phaserstages`, `phaserfb`), `monobelow` and `widthabove`, a transient shaper (`tattack`, `tsustain`), a waveshaper menu (`wshape`), `autosub`, and `stretch` (time-stretch without a pitch change).
  - Two new sources: `s("voice")`, a sung voice with breath, vibrato, scoops, falls and consonants, and `s("wt")`, a band-limited wavetable oscillator.
  - Ducking takes one setting per target (`duck("2:3").duckdb("30:3").duckattack("0.1:0.12")`; a colon list now reaches the engine as a list), several parts may duck the same bus, and `duckmode("low")` ducks only the band below `duckfreq`.
  - Resampling: `bounce(name, pattern, { bars, root, tail, fx })` renders a pattern before the piece and plays it by name like a sample; `.slice(n, indices)` re-sequences any sample. A render held to a sound set holds what a heard bounce plays too.
  - A render is bit-identical from run to run and from one browser launch to the next (`installDeterministicSumming()`, installed in the render page). `vos-music render --determinism` renders twice in separate launches and refuses (exit 3) when the two differ by more than -120 dBFS.
  - New sounds `vox_cc0`, `vox_cc0_f`, `vox_cc0_m`, `vox_cc0_breath`: 53 dry CC0 vocal one-shots (sung ad-libs, shouts and tags, breaths), each file with its own credit in the provenance. The sound set version moves to `cba7f236d872`.

  Pieces that use none of the new controls sound as before.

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
