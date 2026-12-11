# Worked examples

Thirteen finished pieces, each a file that renders as it stands, with the notes its producer kept and the verdict
a blind listener gave it. Read the one nearest your brief before you write, and read one that failed.

The listener heard each piece beside human-made tracks of the same request, with no labels, and answered two
questions: would you use it (1 to 5), and was it made by AI. Some pieces were later heard again beside another
version of themselves, with the question "how human does it sound" (1 to 5).

| piece | genre | length | verdict | what to take from it |
|---|---|---|---|---|
| `disco-funk.js` | disco, funk | 48 s | passed, use 5 | a groove of sampled players on a one-chord vamp with turnarounds; a hook kept where the reference had less |
| `hopeful-cinematic.js` | cinematic, piano and strings | 50 s | passed, use 5 | a build copied as durations and a layer map; the tonic saved for the last hit |
| `feelgood-pop.js` | guitar pop | 40 s | passed, use 5 | a riff in every bar because the genre wants one; a bass rewritten off the kick |
| `nu-disco.js` | nu-disco | 50 s | passed, use 5 | a synth lead that passed, because guitars and strings carry the piece |
| `cinematic-piano.js` | cinematic, piano and strings | 50 s | passed, use 5 | one loop whose fourth bar changes every time; strings tied, not re-bowed |
| `downtempo.js` | downtempo electronica | 45 s | passed, use 5 | a broken beat on drum machines under a sampled band |
| `funk-hiphop.js` | boom-bap, funk | 30 s | passed, use 5 | a 2-bar loop, a horn hook with a changed ending, gated acoustic drums |
| `neo-soul.js` | neo-soul | 48 s | marked AI, use 5 | a chord a bar on a two-chord vamp: correct by its reference and still flagged |
| `ambient-electronica.js` | minimal ambient electronica | 45 s | marked AI, use 4 | weak contrast and drums that sit on the beat |
| `synth-funk-hook.js` | synth-funk | 37 s | human 4 of 5 | designed synth patches; a hook the listener liked |
| `synth-funk-overfilled.js` | synth-funk | 37 s | human 2 of 5 | the same piece rewritten to match a reference's numbers: the hook removed, the groove over-filled |
| `chillwave-one-cell.js` | chillwave | 45 s | human 3 of 5 | every part on one rhythm cell: "it is the rhythm that makes it sound AI" |
| `chillwave-from-structure.js` | chillwave | 45 s | human 4 of 5 | the same sounds re-composed on a reference's loop, map and rhythm |

`index.json` holds the same list for tools: the file, its notes, how many seconds to render, and whether it plays
credited sounds.

## Which examples need a credit

Four examples play sounds under a Creative Commons Attribution licence. They render, but they cannot be part of a
CC0 release, and `--set cc0` stops at them and names the sound.

| piece | credited sound | what a CC0 piece uses in its place |
|---|---|---|
| `feelgood-pop.js` | `salamander` (the piano in the lift) | `grand` or `grand_pedal` |
| `neo-soul.js` | `rhodes` | `felt_piano`, `vibraphone`, or a designed electric piano (see `../patches.md`) |
| `downtempo.js` | `rhodes` | the same |
| `funk-hiphop.js` | `rhodes` | the same |

The other nine play CC0 sounds and synthesis alone.

## How to read an example

1. Read the header comment: tempo, key, bars, the form with bar numbers.
2. Find the helpers (`cell`, `hits`, `ARR`, `lane`): every reference-led example writes each part as one short loop
   and places whole loops with `arrange()` or a per-bar mask. Nothing inside a part asks which bar it is.
3. Read the buses at the bottom: one `mix()` per group, and `master()`.
4. Read the notes: which tracks were refused as a reference and why, what was read from the chosen one and
   copied, which numbers were left outside their target and why, and what the producer doubted. The doubts are the honest part: nobody listened before the blind test.

Do not copy an example's notes, riff or chord loop into a new piece. Copy how it is built.
