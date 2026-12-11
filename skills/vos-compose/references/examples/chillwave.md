# Chillwave, twice (`chillwave-one-cell.js`, `chillwave-from-structure.js`)

Brief: a chillwave / dream-pop instrumental for a sunset lifestyle reel. 45 s. CC0 sounds and synthesis only.

Two pieces for one brief. The second was written on a human reference's structure and was heard as more human.

| version | how it was made | verdict |
|---|---|---|
| `chillwave-one-cell.js` | through-written: intro, A, B, A', a final chord. A pad, a chorused guitar arpeggio in 8ths, a square bass, a synth lead in 2-bar phrases, a glockenspiel doubling | marked AI-made, use 4 of 5; human 3 of 5 after its synths were redesigned. "It is the rhythm that makes the music sound AI" |
| `chillwave-from-structure.js` | the same sounds; the notes re-composed on a human reference's loop, map and rhythm | human 4 of 5: "improved a lot" |

## The reference and why it was chosen

Three human chill tracks were read. One was a one-chord vamp with every part in from bar 1 and 0.3 dB of level
range: nothing to copy. One had no bass stem. The third was chosen:

- its sound was nearest (80s synths, a gated drum-machine kit)
- it was the most committed loop: chroma correlation across 8 bars 0.98; 62 % of drum bars repeat exactly 4 bars
  later
- its map had real moves: a thin intro, drums held back to bar 9, the bass dropping out 8 bars later
- its rhythm interlocked: 15 of 16 slots used across the parts, a bass that leaves the kick its slots (0.14 of
  kicks start a bass note), a straight kit

## What was copied

| | the reference | the piece |
|---|---|---|
| harmonic rhythm | a bass root every bar in a 4-bar loop; a pad that changes every 2 bars, holding over two bass notes | the same durations, new roots and chords |
| riff | 2 pitch classes on the 8th grid, held over every chord | guitar, 3 pitch classes, 16th syncopation, a hammer-on and a pull-off |
| bass | a 16th pulse on the root, mostly off the kick | a root pulse on 7 slots with two octave pops; on the kick at slot 0 alone |
| drums | a 2-bar loop, straight, the kick off the beat, snare pickups every second bar | the same shape on other slots, held unchanged |
| lead | sparse high notes on two bars of the loop | one high ping and one 4-note sigh |
| map | thin for 4 bars; drums at 9; the bass pulse out for 2 bars while a low synth swells; full again | the same, with the 8-bar intro halved to fit 45 s |

Every part is a `line()` loop of 4 bars, gated by one per-bar lane. There are no per-bar conditionals.
Ear candy, each once: the riff's filter opening, a snare pickup, a delay throw on the lead's last note, the hard
stop. No crash, no reversed cymbal, no riser.

## Rounds

The loop alone, played four times, measured in range before any arrangement existed: 15 composite slots, drum
energy on the beat 0.45, co-variation 0.06. Then:

- The cue: 0.35 of bars harmonically new. Replacing two silent bars with the reference's own move (the bass pulse
  stops, held roots swell in) brought it to 0.24.
- Several rounds on harmonic rhythm. The same durations measured anywhere from 1.0 to 2.0 bars per chord as the
  voicings changed: the chord measures depend on voicing as much as on rhythm.
- A two-chord version read as 0 chord changes, below the human range: too static. A third chord colour fixed it.

## Doubts stated at delivery

- Bars per chord 1.38, between the reference's 1.25 and the target 1.5.
- Co-variation 0.54, out of range, read as a measuring artifact: nothing in the code varies rhythmically.
- The guitar riff repeats unchanged for 17 bars, as the reference's does.
- The hard stop in the middle of the loop was new and had not been heard.

## What teaches

- Compare the drum and bass lanes of the two files. In the earlier one every part sits on the same rhythm cell.
  In the later one the parts leave each other's slots free. That is the difference the listener named.
- Write the loop, measure the loop, then arrange it.
- A dropout is better as a move the reference makes (one part out, another swelling in) than as silence.
