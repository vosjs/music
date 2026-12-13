---
'@vosjs/music': minor
---

The engine gets the dubstep tools, renders the same to the bit every time, and plays 53 CC0 vocal one-shots.

- New controls, per note and (where it makes sense) on a bus or the master: `ott` (3-band upward and downward compression), `clipper` (4x oversampled soft or hard clipping), `formant` / `formantseq` (a vowel morph) and `syllable`, a per-note tempo-synced LFO (`lfosync` with `lfolpf`, `lfofm`, `lfofb`, `lfoformant`, `lfogain`, `lfopitch`), FM index lanes and operator feedback (`fmfb`, `fmos`, an oversampled FM worklet), `comb`, `flanger`, a multi-stage phaser (`phaserstages`, `phaserfb`), `monobelow` and `widthabove`, a transient shaper (`tattack`, `tsustain`), a waveshaper menu (`wshape`), `autosub`, and `stretch` (time-stretch without a pitch change).
- Two new sources: `s("voice")`, a sung voice with breath, vibrato, scoops, falls and consonants, and `s("wt")`, a band-limited wavetable oscillator.
- Ducking takes one setting per target (`duck("2:3").duckdb("30:3").duckattack("0.1:0.12")`; a colon list now reaches the engine as a list), several parts may duck the same bus, and `duckmode("low")` ducks only the band below `duckfreq`.
- Resampling: `bounce(name, pattern, { bars, root, tail, fx })` renders a pattern before the piece and plays it by name like a sample; `.slice(n, indices)` re-sequences any sample. A render held to a sound set holds what a heard bounce plays too.
- A render is bit-identical from run to run and from one browser launch to the next (`installDeterministicSumming()`, installed in the render page). `vos-music render --determinism` renders twice in separate launches and refuses (exit 3) when the two differ by more than -120 dBFS.
- New sounds `vox_cc0`, `vox_cc0_f`, `vox_cc0_m`, `vox_cc0_breath`: 53 dry CC0 vocal one-shots (sung ad-libs, shouts and tags, breaths), each file with its own credit in the provenance. The sound set version moves to `cba7f236d872`.

Pieces that use none of the new controls sound as before.
