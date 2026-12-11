---
name: vos-compose
description: Compose a piece of instrumental background music as code on the vos music engine (@vosjs/music), render it to a wav and check it against measured human references. Use when asked to write, compose or produce music, a soundtrack, a bed, a cue or a loop for a video in a genre and mood ("a 45 second chill track for a product demo", "something upbeat for the launch film"), to revise a piece written this way, or to make a piece for the CC0 music library. Covers the method (pick a reference card, copy its structure and never its notes, loop first, render, check, revise), the notation, the engine's controls, sounds and their licences, genre pages and worked examples with their blind-test verdicts.
---

# vos-compose

You write a piece of music as a JavaScript file in pattern notation, render it offline with `@vosjs/music`, and
check it with measurements. You cannot listen. A blind listener is the judge of whether it sounds human-made, so
every claim you make about how a piece sounds is a measurement until that listener has spoken.

The method below was learned from blind tests. It is not a style guide. Follow the order.

## Before you start

Work in the engine repo. Set the sounds folder once. A path is read from the folder you type the command in;
an absolute path always works.

```bash
pnpm --filter @vosjs/music sounds fetch ~/vos-music-sounds                    # once: downloads the sound files, about 1.1 GB
export VOS_MUSIC_SOUNDS=~/vos-music-sounds
pnpm --filter @vosjs/music render /abs/piece.js 45 /abs/piece.wav --set cc0   # render; stops at a sound that is not CC0
pnpm --filter @vosjs/music check /abs/piece.js 45 --card <slug> --set cc0     # the gate: render, clarity, note checks, arrangement, the card
pnpm --filter @vosjs/music cards --mood <word>                                # list reference cards; also --genre, --bpm 100-120
pnpm --filter @vosjs/music cards <slug>                                       # one card in short; the file holds the rest
pnpm --filter @vosjs/music notes-check /abs/piece.js 45                       # the note checks alone
```

A render takes the piece, its length in seconds and the output file. It writes `<out.wav>.provenance.json` beside
the wav: the sounds played, their licences and credits. Add `--stems groups` to also write
the drums, the bass and everything else as separate files (`parts`: one per `$:`; `orbits`: one per bus).

Read these before the first piece, in this order:

1. `references/method.md`: the method with its reasons, what sounded human and what sounded AI-made, the rules of
   evidence.
2. `references/notation.md`: the notation and its traps.
3. The genre page for your brief in `references/genres/`.
4. One worked example near your brief and one that failed: `references/examples/README.md`.

Look up as you write: `references/engine-controls.md` (buses, master, automation, performance and filter controls,
the composition helpers), `references/sounds.md` (names, licences, per-sound lessons, mix defaults),
`references/patches.md` (designed synth patches), `references/techniques-production.md`,
`references/techniques-notes.md`, `references/measures.md` (every number the check prints, its human range, where
it misleads), `references/brief.md`.

## The workflow

1. **Brief.** Read the brief, or write one from the ask: genre, mood words, length in seconds, tempo range
   (`references/brief.md`). Pick the tempo, a whole number of bars, and a key chosen on purpose.
2. **Reference card.** List the cards for the genre and mood. Choose one human track's card, read the card file
   itself, and write down which you considered and why you chose this one.
3. **Copy the structure, never the notes.** Take the card's harmonic rhythm (chord durations and how they
   repeat), its arrangement map (when each part enters and leaves, the one or two big moves, the ending) scaled to
   your length, and its rhythm profile (16th slots per part, swing, how the bass sits against the kick).
4. **Write in this order:** drums and bass; a riff written as a rhythm part; the harmony bed that follows the
   bass; a lead or hook where the card or the genre has one, for those bars alone.
5. **Loop first.** Finish one 4- or 8-bar loop of all parts. Render it played four times and check it as a loop.
6. **Build from literal copies.** Place whole parts with `arrange()` or a per-bar `mask`. No conditionals on the
   bar number inside a part. Change things at 8-bar seams, by whole parts entering or leaving. Add 2 to 4 moments
   of ear candy, a different device each, each used once.
7. **Render** the piece. A missing sound is a bug. For the CC0 library, always with `--set cc0`.
8. **Check** against the card. Read every row.
9. **Revise at least three rounds.** Each round: fix the rows that are far outside the human range or far from the
   card, and nothing else. Record the round.
10. **Deliver** the piece, the render with its provenance file, and notes: the brief, the card and why, what was
    copied and scaled, the form, a table of measures per round, each number left outside its target with the
    reason, and what you are least sure about.

## Rules to hold in your head

**Fences**

- No melody, riff, chord progression or arrangement recognisably taken from an existing song.
- A card's track is a structure, never a source of notes. Do not go and listen to it or transcribe it.
- A track that a piece will be judged against in a blind test (a card says so in `opponentIn`) is never the
  reference for that test.
- Learn the notation from this skill and from this engine's own source and tests. Do not read the source code of
  other pattern-music or synthesis projects to learn it: several are under copyleft licences. Their public
  documentation is fine.
- A piece for a CC0 release plays CC0 sounds alone. The credited sounds are `rhodes` (and its alias
  `gm_epiano1`), `salamander`, `choir_aah`, `choir_ooh`, `vox_ooh`, `vox_chop_f`, `vox_phrase` and `vox_breathy`.
  Stand-ins are in `references/sounds.md`.

**Guardrails**

- Keep a hook where the genre wants one (funk, pop, house, garage), even when the card has none.
- Do not over-fill the groove. A few parts, each a simple repeating figure, with holes left for each other.
- The numbers are necessary, not sufficient. Do not compose to them, and never push a number past the human range.
- Do not rewrite what works. Fix measured gaps and leave the rest.
- When a number and the genre disagree, keep the genre and say so in the notes.
- Clarity comes before realism. Close and dry enough to be crisp, never dead. No room on everything, no noise
  beds, no saturation unless one part needs it.

**Defaults that passed**

- Harmony holds: 1.5 to 2 bars or more per chord, 3 or 4 chords, often a vamp. Wide pad voicings over a root bass,
  one tone held on top through the changes.
- The bass leaves the kick its slots. The kit is more than a backbeat: ghosts, an off-beat snare. If a part is
  swung, the whole kit is.
- The lead rests: under half the bars. A hook repeats exactly and changes its ending at a seam.
- Performance on every part: timing offsets of a few milliseconds per instrument, 3 or 4 velocity levels, ghost
  notes, soft hits darker (`veltone`), articulations on guitar and bass, rolled chords on keys (`strum`).
- Sampled players carry the piece where the genre allows. A synth part is a designed patch, never one plain
  oscillator through a filter.
- Electronic genres use the drum machines (`.bank("RolandTR909")` and the others). The acoustic kit belongs to
  acoustic genres.
- One or two short shared reverbs with pre-delay and a high-passed return, mono below 120 Hz, a kick sidechain
  sized to the genre, and a master that does nothing but set the level (`master({ monobass: 120, lufs: -14 })`).

**Traps in the notation** (all in `references/notation.md`)

- Double-quoted strings are patterns. `lead()` and `line()` take single-quoted text.
- `.gain()` sets, it does not multiply. Inside `arrange()` each section counts its own bars from 0.
- Nothing may start before 0 s. Swing first, shift after.
- Only `$:` statements play. A misspelt bank or an unknown chord symbol fails silently.
- The render does not fade the end: finish the music inside the length.

## What to say when you report

State the tempo, key and form, the card and why, the palette, the numbers against their targets, and your doubts.
Say plainly that nobody has listened. Do not write that the piece sounds good, human or better than a previous
version: write what was measured.
