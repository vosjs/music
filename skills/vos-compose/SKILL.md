---
name: vos-compose
description: Compose a piece of instrumental background music as code on the vos music engine (@vosjs/music), render it to a wav and check it against measured human references. Use when asked to write, compose or produce music, a soundtrack, a bed, a cue or a loop for a video in a genre and mood ("a 45 second chill track for a product demo", "something upbeat for the launch film"), to revise a piece written this way, or to make a piece for the CC0 music library. Covers the method (choose a reference track from the cards, read it bar by bar from its stems, copy its structure and never its notes, loop first, render, read your own render beside the reference, revise), the notation, the engine's controls, sounds and their licences, genre pages and worked examples with their blind-test verdicts.
---

# vos-compose

You write a piece of music as a JavaScript file in pattern notation, render it offline with `@vosjs/music`, and
check it with measurements. You cannot listen. A blind listener is the judge of whether it sounds human-made, so
every claim you make about how a piece sounds is a measurement until that listener has spoken.

The stakes: the piece will be played, unlabelled, beside tracks made by human producers. It has to be heard as
the work of an experienced producer, be usable as library music under a video, and have clear production. A
piece that is correct and sounds like a beginner's has failed.

The method below was learned from blind tests. It is not a style guide. Follow the order.

## Before you start

Work in any folder that has the engine installed: `npm i -D @vosjs/music playwright` (the vos CLI, `@vosjs/cli`,
brings the engine with it). Every command below is the engine's own, `vos-music`. Under the vos CLI the same
commands are also `vos music <command>` with the same arguments, and in the engine's repository they are
`pnpm --filter @vosjs/music <command>`. Set the sounds folder once. A path is read from the folder you type the
command in; an absolute path always works.

```bash
npx vos-music sounds fetch ~/vos-music-sounds                    # once: downloads the sound files, about 1.1 GB
export VOS_MUSIC_SOUNDS=~/vos-music-sounds
npx vos-music render /abs/piece.js 45 /abs/piece.wav --set cc0   # render; stops at a sound that is not CC0
npx vos-music check /abs/piece.js 45 --card <slug> --set cc0     # the gate: render, clarity, note checks, arrangement, the card
npx vos-music cards --mood <word>                                # list reference cards; also --genre, --bpm 100-120
npx vos-music cards <slug>                                       # one card in short; the file holds the rest
npx vos-music notes-check /abs/piece.js 45                       # the note checks alone
npx vos-music tempo 31:payoff!,12.5:cut --bpm 110-122            # a brief with cues: the tempos that put them on bar lines
```

The reference tools read a track, or your render, bar by bar. They are in the `tools` folder beside this file:
`<skill>` below is the folder this file is in. Build their environment once (`tools/README.md` says what it
downloads, and why you name your own stem splitter):

```bash
<skill>/tools/setup.sh                                             # once: about 100 MB, 430 MB on disk
npx vos-music reference fetch <slug>                             # a card's track (CC0 only) into ~/vos-music-reference
<skill>/tools/reftrack read <slug> --stems <dir>                   # read it from its stems (or --split "<your command>")
<skill>/tools/reftrack barmap <slug>                               # its bar map: levels, layers, patterns, moves, ending, form
npx vos-music render /abs/piece.js 45 /abs/piece.wav --set cc0 --stems groups
<skill>/tools/reftrack read /abs/piece.wav --bpm 120               # your render, from the engine's true stems
<skill>/tools/reftrack compare piece <slug> --map 1-4=1-4,5-12=5-8 # yours beside the reference, bar by bar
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
the composition helpers, the dubstep tools: OTT, clippers, per-note LFOs, formants, the voice and wavetable sources,
bounce and slice), `references/sounds.md` (names, licences, per-sound lessons, mix defaults),
`references/patches.md` (designed synth patches), `references/techniques-production.md`,
`references/techniques-notes.md`, `references/measures.md` (every number the check prints, its human range, where
it misleads), `references/brief.md`.

## The workflow

1. **Brief.** Read the brief, or write one from the ask: genre, mood words, length in seconds, tempo range
   (`references/brief.md`). Pick the tempo, a whole number of bars, and a key chosen on purpose.
2. **Reference track.** The cards are the index: list them for the genre and mood and pick two or three
   candidates. Fetch each one's track, read it from its stems and print its bar map. Refuse a track whose bar map
   says it has no form, in words, and choose one. A card alone is never the reference: it is a summary, and the
   detail you need (which layer of the music is out in which bars) is not in it.
3. **Write down the structure as read, then copy it and never the notes.** From the bar map: the sections with
   bar numbers, where every layer enters and leaves (the bands of the music stem too), each drum lane's pattern
   and where it changes, the bass rhythm, how long each chord holds, the one or two big moves in dB, the ending.
   Then a plan table: your bars beside its bars, scaled to your length.
4. **Write in this order:** drums and bass; a riff written as a rhythm part; the harmony bed that follows the
   bass; a lead or hook where the reference or the genre has one, for those bars alone.
5. **Loop first.** Finish one 4- or 8-bar loop of all parts. Render it played four times, check it as a loop,
   and read it beside the reference's fullest bars. This is the loop round.
6. **Build from literal copies.** Place whole parts with `arrange()` or a per-bar `mask`. No conditionals on the
   bar number inside a part. Change things at 8-bar seams, by whole parts entering or leaving. Add 2 to 4 moments
   of ear candy, a different device each, each used once.
7. **Render** the piece with `--stems groups`. A missing sound is a bug. For the CC0 library, always with
   `--set cc0`.
8. **Check and compare.** Run the check against the card and read every row. Read your render from its stems and
   print the compare beside the reference with your plan as the `--map`. Read the bar-by-bar table, not only the
   list under it.
9. **At least three full rounds after the loop round.** Each round is a full render, check, read and compare.
   Fix the rows that are far outside the human range or far from the reference, and nothing else. Record the
   round. Three is the floor, not the goal: stop when nothing is left that a top producer would change.
10. **Deliver** the piece, the render with its provenance file, and notes: the brief, the tracks considered and
    the ones refused with the reason, the structure as read, the plan table, what was copied and scaled, the form,
    a table of measures per round, each number left outside its target with the reason, each place where a
    number and taste disagreed and what you chose, and what you are least sure about.

## Rules to hold in your head

**Fences**

- Read the reference track as closely as the tools let you. Take its structure: counts, durations, slots,
  levels, the order things enter. Take none of its notes: no melody, riff, bass line or chord progression of the
  track may be recognisable in your piece. The test: someone who knows the track hears one of your parts alone
  and does not think of it. Choose your own key and your own chords, and do not transpose its progression.
- Only a card's track is fetched and read, and a card exists for a CC0 track alone. Any other track is never
  downloaded, read or written down.
- A track that a piece will be judged against, in a blind test or a comparison, is never that piece's
  reference.
- Learn the notation from this skill and from this engine's own source and tests. Do not read the source code of
  other pattern-music or synthesis projects to learn it: several are under copyleft licences. Their public
  documentation is fine.
- A piece for a CC0 release plays CC0 sounds alone. The credited sounds are `rhodes` (and its alias
  `gm_epiano1`), `salamander`, `choir_aah`, `choir_ooh`, `vox_ooh`, `vox_chop_f`, `vox_phrase` and `vox_breathy`.
  Stand-ins are in `references/sounds.md`.

**Guardrails**

- Keep a hook where the genre wants one (funk, pop, house, garage), even when the reference has none.
- Do not over-fill the groove. A few parts, each a simple repeating figure, with holes left for each other.
- The numbers are necessary, not sufficient. Do not compose to them, and never push a number past the human range.
- Do not rewrite what works. Fix measured gaps and leave the rest.
- When a number and the genre disagree, keep the genre and say so in the notes.
- You cannot listen. Where a number and taste disagree, do what a top producer would do, and write down the
  number, the choice and the reason. Never bend the piece to a number you believe is wrong for the music.
- Do not hold every part on from the first bar to the last. If the compare says everything is on in more of
  your bars than the reference's, take parts out where it rests them.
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

State the tempo, key and form, the reference track and why, the palette, the numbers against their targets, what
the last compare still shows, and your doubts.
Say plainly that nobody has listened. Do not write that the piece sounds good, human or better than a previous
version: write what was measured.
