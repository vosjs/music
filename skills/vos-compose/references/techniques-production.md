# Production techniques

A lookup of production devices, each with notation checked on this engine: how to mark a seam, make a groove feel
played, move a sound over a section, layer a hit, and set up buses. Open it when a measured gap or a genre page sends
you here. Times are in seconds unless a line says cycles (one cycle is one bar); `.early()` and `.late()` take cycles.

## How to use this page

- Reach for a device when a measurement or the genre calls for it: "the seam at bar 9 is unmarked", "the hats are
  machine-gunned", "the pad pumps to silence". Never add one because it is listed here.
- One device per seam. A cue wants 2 to 4 marked moments, a different device at each, each used once.
- Most bars repeat exactly. A loop heard four times unchanged reads as intended; a loop edited every bar reads as
  assembled.
- Adding all of these to one piece made pieces worse in blind tests. Four pieces rebuilt with every device were
  heard as more human but "not clear, like recorded in a room"; with a composition checklist on top they were heard
  as the least human of all. These devices are punctuation. Structure and repetition carry the piece.
- Change one thing, render, measure, and keep the change if the gap closed.

## Seams and transitions

Human reference tracks change at 8-bar seams, mostly by whole parts entering or leaving: about 1 to 1.6 on/off
switches per part over a cue and 3 to 4 sections a minute. Pieces the listener flagged changed something every few
bars (about 7 sections a minute) and put the same crash plus reverse cymbal on every seam. Let the entering or
leaving part make the seam, and add one device below where the seam still reads as unmarked.

`arrange` places a device once. It loops after its last section, so its bar counts must add up to the cue's length.

### A fill sized to the boundary

When: the last beat before a new section; a whole bar before the biggest change; nothing at 4-bar points. How
often: at 8-bar seams. A fill that returns is the same fill each time, so it is part of the loop.

```js
setcpm(120 / 4)
const K = "RolandTR909"
const beat = s("bd*4, ~ sd ~ sd, hh*8").bank(K)
// bars 1 to 7 repeat exactly; bar 8 gives up its last beat to four snare hits that get louder
$: beat.lastOf(8, (p) => stack(p.mask("1 1 1 0"), s("~ ~ ~ sd*4").bank(K).velocity("0 0 0 [0.4 0.55 0.7 0.9]")))
```

### A crash or an impact on the downbeat

When: the downbeat where the biggest section starts. How often: once or twice in a cue, never on every section.
Measured lengths: a machine `s("cr")` rings 1.7 to 2.4 s, `kit_crash` up to 5 s, `impact` 5 to 6 s (`n` 0 boom,
1 metal, 2 trailer hit, 3 sub drop). A sample plays to its end unless the part sets `clip` or `release`.

```js
setcpm(120 / 4)
const K = "RolandTR909"
$: s("bd*4, ~ cp ~ cp").bank(K).mask("<0!8 1!8>")
// one crash in 16 bars, on the downbeat of bar 9 where the drums enter
$: arrange([8, silence], [1, s("cr").bank(K).hpf(300).gain(0.5)], [7, silence])
```

### The gap before the biggest move

When: the beat (or half bar) before the one move the cue is built around. Every part stops, the tails ring, and the
downbeat lands harder. How often: once. `mask` stops new notes; reverb and delay tails keep sounding.

```js
setcpm(120 / 4)
const gap = (p) => p.mask("<1!7 [1 1 1 0]>")          // the last beat of bar 8 is empty
$: gap(s("bd*4, ~ cp ~ cp, hh*8").bank("RolandTR909"))
$: gap(note("<a1!4 f1!4>").struct("x ~ ~ x ~ x ~ ~").s("sawtooth").lpf(600).clip(0.6))
```

### A reverse swell of the piece's own material

`swell` takes a length in seconds. The note renders alone with its sends, the result is reversed and placed so that
it ends on the note's own onset. The forward note is not played, so the real chord stays a separate part.
`swellat` (cycles) moves the target; notes with the same target swell as one group. When: into a chord or hit the
piece already has, in genres where a noise riser is wrong. How often: once.

```js
setcpm(96 / 4)
const chord = note("[d3,a3,f4]").s("felt_piano")
$: arrange([4, silence], [4, chord.room(0.2).roomsize(1)])
// the same chord through a long reverb, reversed: 2 s of swell that ends on the downbeat of bar 5
$: arrange([4, silence], [1, chord.room(1).roomsize(3).dry(0).swell(2).gain(0.6)], [3, silence])
```

### Riser sounds

Five CC0 sounds are made for seams. They are fixed-length recordings: the engine does not fit them to the tempo.

| sound | what it is (measured) | where to start it |
| --- | --- | --- |
| `riser` | `n` 0 to 2 cymbal swells (3.8, 7.2, 3.4 s), 3 and 4 noise risers (4.0, 8.0 s), 5 both (3.8 s); loudest at the end | its length before the downbeat |
| `reverse_cymbal` | `n` 0 to 3: 4, 4, 3 and 5 s; loudest at the end | its length before the downbeat |
| `whoosh` | `n` 0 to 4: 0.6 to 1.6 s; loudest in the middle, at 0.14, 0.36, 0.54, 0.73, 0.96 s | that far before the moment |
| `impact` | a low hit with a 5 to 6 s tail; loudest at its onset | on the downbeat |
| `braam` | a low brass stack, root C2, 5.7 s; swells for 1.2 s, then decays | on the downbeat, `note` in the key |

When: cinematic, trailer and big dance drops. Lo-fi, chill and corporate beds want a quiet seam or none. How often:
one riser into one hit in a cue. Before a riser-plus-crash, ask whether a part entering already marks the seam.

```js
setcpm(120 / 4)
const bar = 240 / 120                                  // seconds in a bar
const at = (p, cycle, lead = 0) => p.slow(64).late(cycle - lead / bar)   // once, `lead` seconds before `cycle`
$: s("bd*4, ~ cp ~ cp").bank("RolandTR909").mask("<0!8 1!56>")
$: at(s("riser:3"), 8, 4).gain(0.45)                   // the 4 s noise riser ends on the downbeat of bar 9
$: at(s("impact:0"), 8).gain(0.5)                      // the boom it leads to
```

### A bus filter move

A `mix` parameter can be a number, a mini-notation string (one step per bar) or a signal; strings and signals are
read every 5 ms along the timeline, so the filter moves held notes and tails too. When: house and techno, over the
last one or two bars before a section. How often: once or twice.

```js
setcpm(124 / 4)
$: s("bd*4, ~ cp ~ cp, [~ hh]*4").bank("RolandTR909").orbit(1)
$: note("<[a2,e3,c4] [f2,c3,a3]>/2").struct("x*8").s("sawtooth").lpf(2500).clip(0.5).gain(0.3).orbit(3)
// bars 15 and 16: the chord bus closes in two steps, then opens on the downbeat of bar 17
mix(3, { lpf: "<20000!14 1500 500 20000!16>", lpslope: 24 })
```

### A send throw

The delay send opens for one note: the last note of a phrase, with space after it. Everywhere else the lead stays
dry. `delaylp` makes each repeat darker. How often: a few phrase ends in a cue, not every phrase.

```js
setcpm(110 / 4)
// a 4-bar phrase; the send is 0 except on the first note of bar 4
$: note("<[e5 d5 c5 a4] [c5 d5 e5 ~] [g5 e5 d5 c5] [d5 ~ ~ ~]>").s("triangle").decay(0.3).sustain(0.2)
  .delay("<0 0 0 [0.6 0 0 0]>").delaytime(60 / 110 * 0.75).delayfeedback(0.45).delaylp(2500).orbit(4)
```

### Cutting a tail

`wet` on a bus is the level of its reverb and delay returns. A step to 0 makes a gap truly empty, or a downbeat
dry. A tail that is still ringing comes back when `wet` returns to 1, so use it with short reverbs. How often: with
the one gap of the cue. For a tail that clears on every hit, a trigger part can set `duckmode("wet")`.

```js
setcpm(120 / 4)
$: note("<[a3,c4,e4] [f3,a3,c4]>").struct("x ~ x ~ ~ x ~ x").s("felt_piano").room(0.5).roomsize(1.2).orbit(3)
mix(3, { wet: "<1!7 [1 1 1 0]>" })                     // returns muted for the last beat of bar 8
```

### Tape stop and stutter

Both are bus or master edits, timed in cycles. `tapestop: [start, length]` slows the bus to a stop over that length;
after it the bus plays on at normal speed, on the grid. `stutter: [start, length, count]` repeats the slice of that
length `count` times (it covers count times length); three more numbers set gate, pitch drop per repeat and level
per repeat. When: a tape stop at the end of a bar in lo-fi and hip-hop; a stutter in glitchy electronic genres.
How often: once in a cue.

```js
setcpm(88 / 4)
$: s("bd ~ ~ bd ~ ~ bd ~, ~ sd ~ sd, hh*8").bank("RolandTR808").orbit(1)
$: note("<[d3,f3,a3,c4] [g2,b2,d3,f3]>").s("felt_piano").orbit(3)
mix(1, { tapestop: [7.75, 0.25] })                     // the last beat of bar 8 winds down, bar 9 starts on time
mix(3, { tapestop: [7.75, 0.25] })
master({ stutter: [15.5, 1 / 16, 4] })                 // bar 16, beat 3: one 16th played four times
```

## Groove and performance

What the measurements of human reference tracks say, before any device:

- They are quantised: timing spread about 3 to 4 ms. Micro-timing was not the gap. A small fixed offset on one
  instrument is fine; it is not what makes a piece read as human, and random jitter is not needed.
- Hats hold one pattern: a hat bar is nearly the same as the bar 4 bars earlier. Do not re-program hats per section.
- The bass starts a note on about 0.1 to 0.35 of the kicks (disco octaves and similar idioms excepted). Write the
  bass after the kick, into the kick's gaps.
- A snare wants some off-beat hits or ghosts, 0.1 to 0.25 of its hits, and not the backbeat alone.

### Accent map

Three or four levels by position, held for the whole section. On the drum machines and the `kit_*` sounds
`velocity` also picks one of four recorded layers (below 0.25, 0.5, 0.75, up to 1), so a soft hit is a different,
darker hit; the level stays `gain` times `velocity`. Keep `gain` as the lane's fader and write accents in `velocity`.

```js
setcpm(110 / 4)
const K = "RolandTR909"
// 16ths: beat, off 8th and the two 16ths between them; each level sits in a different layer
$: s("hh*16").bank(K).velocity("[0.95 0.3 0.6 0.3]*4").gain(0.4)
$: s("bd ~ ~ ~ ~ ~ bd ~ bd ~ ~ ~ ~ ~ ~ ~, ~ sd ~ sd").bank(K)
```

### Ghost notes

Quiet snare hits between the backbeats: velocity under 0.25 (the softest layer, more than 10 dB under the main
hits). Aim for 0.1 to 0.25 of the snare's hits, on 16ths the hats leave free, never three in a row.

```js
setcpm(92 / 4)
const K = "RolandTR808"
$: s("bd ~ ~ ~ ~ ~ ~ bd ~ ~ bd ~ ~ ~ ~ ~, hh*8").bank(K)
$: s("~ sd ~ sd").bank(K)
$: s("<[~ ~ ~ ~ ~ ~ ~ sd ~ ~ ~ ~ ~ ~ ~ ~] ~>").bank(K).velocity(0.2)   // one ghost every second bar: 1 hit in 5
```

### Velocity layers and round robin

Every lane of the drum machines has 4 layers of 4 takes. `kit_kick`, `kit_snare`, `kit_rim`, `kit_hat`, `kit_ohat`,
`kit_pedal`, `kit_crash`, `ride`, `ride_bell` and the brush sounds have 4 layers of 3 takes; `kit_tom` 2 of 2;
`cabasa` 2 of 6. Takes rotate inside the layer without being asked. On any other sampled sound, `rr(1)` steps
through its takes and `rr(2)` picks at random, never the same take twice; a sound with one take gets a small
change per hit instead (8 cents, 0.8 dB). An explicit `n` on a `kit_*` sound plays that file and stops the rotation.

```js
setcpm(96 / 4)
$: s("kit_hat*8").velocity("0.8 0.4 0.6 0.4").gain(0.5)      // layer from velocity, take by rotation
$: s("kit_kick ~ ~ kit_kick ~ ~ kit_kick ~, ~ kit_snare ~ kit_snare")
$: s("~ realclaps ~ realclaps").rr(1).gain(0.4)              // four recorded claps, in turn
```

### Velocity to tone

`veltone` (0 to 1) makes softer notes darker and shorter on any sound: at 1, a note at velocity 0 is low-passed
5.5 octaves down and its decay and hold are 60 % shorter. Use it on pitched samples that have one layer, so an
accent map changes tone as well as level. Around 0.4 to 0.6 is enough.

```js
setcpm(84 / 4)
$: note("<[d4 ~ f4 a4] [g4 ~ e4 ~]>").s("felt_piano").velocity("0.9 0.5 0.7 0.55").veltone(0.5)
```

### Swing: the whole kit or nothing

`swingBy(x, n)` delays the second half of every 1/n of a bar by x/(2n) bars: `n` 8 swings the off 16ths, `n` 4 the
off 8ths. In milliseconds the delay is x/(2n) times 240000/BPM. Swung human tracks swing hats, snare and kick
together (about 33, 38 and 23 ms on their off 16ths) and often the bass and the comp; straight tracks stay under
10 ms. Swinging the hats alone was a tell: two parts on the same off 16th land 15 to 20 ms apart, which is heard as
loose playing. Give every part that plays off 16ths the same amount, or give none.

Swing first, shift after. `swingBy` reads where a note stands when it is called. `.early(0.01)` before it drops
every on-beat note and plays every off-beat note twice (measured); a larger `.early()` swings the on-beat notes in
place of the off-beat ones. `.late()` before it is safe while the shift is under half a slice. A note moved before
time 0 by `.early()` is dropped, so to put one part ahead, delay the others.

```js
setcpm(92 / 4)
const K = "RolandTR808"
const sw = (p) => p.swingBy(0.16, 8)                   // off 16ths 26 ms late at 92 BPM, on every part
$: sw(s("bd ~ ~ bd ~ ~ ~ ~ bd ~ ~ ~ ~ ~ ~ bd").bank(K))
$: sw(s("~ ~ ~ ~ sd ~ ~ ~ ~ ~ ~ ~ sd ~ ~ sd").bank(K)).late(0.004)   // then 10 ms laid back, after the swing
$: sw(s("hh*16").bank(K).velocity("[0.9 0.3 0.6 0.3]*4").gain(0.4))
$: sw(note("a1 ~ ~ ~ ~ ~ a1 ~ ~ ~ c2 ~ ~ a1 ~ ~").s("sawtooth").lpf(500).clip(0.8))
```

### Note length as groove

`clip` (also written `legato`) multiplies each note's length. Long on the beat and short off it makes the same
notes move; one length for every note sounds sequenced. Values over 1 overlap the next note.

```js
setcpm(112 / 4)
// eight 8ths: the on-beat ones full, the off-beat ones under half; the rests are part of the rhythm
$: note("a1 a1 a2 a1 g1 a1 c2 a1").s("sawtooth").lpf(700).clip("[1 0.4]*4").release(0.03)
```

### Strum

`strum` is the time between chord tones that start together on one sound and bus; each later tone is shortened so
the chord still ends together. `strumdir` is `up` (low to high) or `down`. Use 0.008 to 0.02 for keys and guitar
comping, more for a slow roll. Pads do not need it.

```js
setcpm(100 / 4)
$: note("<[c3,e3,g3,c4] [a2,e3,a3,c4]>").struct("x ~ ~ x ~ ~ x ~").s("felt_piano").strum(0.018).strumdir("<up down>")
```

### Mono and glide

`glide` is a slide time in seconds; it reaches about 95 % of the interval in that time. Setting it makes the part
mono: notes that touch do not retrigger, the pitch moves to the new note. Notes touch at `legato(1)` or more; a
shorter note before a gap retriggers. `mono` alone gives the legato without the slide. Use it on a synth bass or
lead where the genre slides (acid, 808-style bass, a soft lead), on chosen notes.

```js
setcpm(124 / 4)
// the first three notes touch and slide; the short fourth leaves a gap, so the next bar retriggers
$: note("c2 c2 eb2 g1").s("sawtooth").lpf(900).legato("1 1 1 0.5").glide(0.06)
```

### Bend scoops

`bend` is a pitch offset in semitones, usually a `ramp`: from 1 or 2 semitones under, up to the note, in about
0.1 s. Put it on the first note of a phrase or an accent, not on every note.

```js
setcpm(100 / 4)
// the scoop is on notes that start in the first quarter of the bar; vibrato comes in late on held notes
$: note("<[e5 ~ g5 a5] [g5 e5 ~ ~]>").s("triangle").bend(seq(ramp(-2, 0, 'exp', 0.12), 0, 0, 0))
  .vib(5.5).vibmod(0.2).vibdelay(0.25)
```

## Movement

One filter, send or level that moves across a section is enough. A signal written plainly (`lpf(sine.range(...))`)
is read once, at each note's start: fine for parts made of short notes, no movement inside a held note.

### Inside a note: `ramp` and `.cont()`

`ramp(from, to, shape, seconds)` moves a control from the note's start to its end (or over `seconds`, then holds);
the shape is 'lin', 'exp' (slow then fast: filter openings, fade-ins), 'log' or 's'. `.cont()` on a signal reads it
every 5 ms while the note sounds. Both work on `gain`, `lpf`, `hpf`, `pan`, `room`, `delay`, `bend`, `vib` and the
EQ controls; on any other control the value at the note's start is used.

```js
setcpm(90 / 4)
// one chord held for four bars: the filter opens, the pan drifts, the level swells in over 2 s
$: note("<[d3,a3,f4]>/4").s("sawtooth")
  .lpf(ramp(300, 2400, 'exp')).pan(sine.range(0.35, 0.65).slow(8).cont()).gain(ramp(0, 0.3, 's', 2))
```

### Across a section: a slow signal

Stretch a signal to the section's length with `.slow(bars)`. `rangex` sweeps frequencies evenly by ear. Inside
`arrange`, a section's signal starts from the section's own first bar.

```js
setcpm(120 / 4)
// 16 bars: the arp's filter opens note by note; the pad's opens inside its held chords
$: note("a2 e3 a3 c4 e4 c4 a3 e3").s("sawtooth").lpf(saw.rangex(500, 4000).slow(16)).clip(0.5).gain(0.4)
$: note("<[a2,e3,c4]>/2").s("sawtooth").lpf(saw.rangex(300, 2000).slow(16).cont()).gain(0.15)
```

### Automating a bus and the master

Every `mix` and `master` parameter takes a string or a signal. Use it for a move that belongs to a whole group: an
intro that opens, a level step between sections, a wider last section.

```js
setcpm(120 / 4)
$: s("bd*4, ~ cp ~ cp, hh*8").bank("RolandTR909").orbit(1)
$: note("<[a2,e3,c4] [f2,c3,a3]>/2").struct("x*8").s("sawtooth").lpf(3000).clip(0.5).gain(0.3).orbit(3)
mix(3, { lpf: arrange([8, saw.rangex(600, 8000).slow(8)], [24, 20000]) })   // the chords open over the intro
mix(1, { gain: "<0.8!8 1!24>" })                                             // drums 2 dB down for the intro
master({ width: "<1!16 1.2!16>" })                                           // the second half a little wider
```

## Layering a hit

Layer when one source cannot do the job: a kick with no weight in the key, a snare with no body, a bass that
vanishes on a phone. Each layer gets its own band. Two or three layers; more is mud.

### Kick: top, body, sub

```js
setcpm(122 / 4)
const hit = "x*4"
$: stack(
  s("bd").struct(hit).bank("RolandTR909").hpf(250).gain(0.5),                        // top: the knock, lows removed
  note("a1").struct(hit).s("sine").penv(9).pdecay(0.05).decay(0.3).sustain(0).gain(1), // body and sub, tuned to the key
  s("white").struct(hit).hpf(3500).decay(0.012).sustain(0).gain(0.2)                 // click: 12 ms of noise
).orbit(1)
```

`penv(9)` with `pdecay(0.05)` starts the sine 9 semitones high and drops it to the note in 50 ms: the punch. Tune
the note to the root or fifth of the key. No `pan`: the low end stays in the middle.

### Snare and clap

```js
setcpm(122 / 4)
const K = "RolandTR909"
$: s("~ sd ~ sd").bank(K).gain(0.8)
$: s("~ cp ~ cp").bank(K).hpf(700).gain(0.45).late(0.0025)                       // the clap 5 ms behind: front, then tail
$: note("d3").struct("~ x ~ x").s("triangle").decay(0.07).sustain(0).gain(0.3)   // a tuned body near 147 Hz
```

Offsets of 0 to 10 ms make the layers stages of one hit. Add the clap layer for the full sections and leave it out
of the thin ones: a whole layer entering is a seam move.

### Bass: sub and mid

```js
setcpm(100 / 4)
const bl = note("<a1 a1 f1 g1>").struct("x ~ ~ x ~ x ~ ~")
$: bl.s("sine").attack(0.004).release(0.05).gain(0.8).orbit(2)                  // sub: clean
$: bl.add(note(12)).s("sawtooth").hpf(180).lpf(1400).gain(0.22).orbit(2)        // mid, an octave up: what a phone plays
mix(2, { monobass: 140 })
```

Keep the sub clean and put any drive on the mid layer alone.

### A chord layer is a blend of families

One source playing every chord note was heard as cheap, and at its worst "like a church organ". Blend families
that do different jobs: a dark sustained bed, a struck source that says where the chord starts, and a quiet high
layer for air. Spread the stack over about two octaves. Do not use `gm_pad_warm`, `gm_choir_aahs` or
`gm_synth_choir` as the bed: they were heard as fake.

```js
setcpm(96 / 4)
const ch = "<[d3,a3,f4] [bb2,f3,d4]>/2"
$: note(ch).s("sawtooth").lpf(1100).attack(0.4).release(0.8).gain(0.18).pan(0.4)     // bed: dark and slow
$: note(ch).s("felt_piano").strum(0.02).gain(0.5)                                    // attack: a struck source
$: note(ch).add(note(12)).s("triangle").attack(0.2).gain(0.06).pan(0.62)             // air: quiet, an octave up
```

## Buses and the master

A part goes to a bus with `.orbit(n)`; `mix(n, {...})` sets the bus and `master({...})` the sum. A bus processes
its dry signal plus its reverb and delay returns, in this order: EQ, filters, saturation, compressor, modulation,
width and `monobass`, tape stop and stutter, `gain`. A `duck` acts after the bus.

| bus | holds | default treatment |
| --- | --- | --- |
| 1 | drums | light glue, 2 to 3 dB; little or no reverb |
| 2 | bass | `monobass`; no reverb; a dip under the kick in dance genres |
| 3 | chords, pads | the shared short reverb; high-pass around 150 to 250 Hz; ducked in dance genres |
| 4 | lead, hook | dry and forward; delay throws |
| 9 | a silent copy of the kick | `gain` 0 on the bus; it keys the ducks |

What was heard as murk, so leave it out: halls, plates and rooms on everything; tape saturation and glue on every
bus; noise beds (`vinyl_crackle`, `tape_hiss`, `room_tone`). Use `sat` on one bus when one part needs it.

### Drum glue

`comp` is the threshold in dB and switches the compressor on. Defaults: `ratio` 2, `compattack` 0.01,
`comprelease` 0.15, `knee` 6, `makeup` 0, `compmix` 1. On a machine kit with the kick near full gain,
`comp: -10, ratio: 2` took about 2 dB off the drum bus and `comp: -12, ratio: 2.5` about 3 dB (measured). To check
yours, render the drums with and without the line and compare the loudness the render prints as "before master".

### Ducking, two ways

- `duck` on a trigger part: `duck(n)` names the bus, `duckdepth` the dip, `duckattack` the recovery time. The dip
  is set directly and does not depend on levels. Always set `duckdepth`: left unset it is 1, a cut of about 30 dB.
  Depth to dip: 0.04 is 2 dB, 0.14 is 4 dB, 0.25 is 6 dB, 0.47 is 10 dB (the gain falls to 1 minus the square root).
- `sidechain` on a bus compressor: the bus is compressed by another bus's level, so the dip follows the kick as
  it is played. Keyed by a machine kick at default gain, `comp: -12, ratio: 4, comprelease: 0.08` dipped a held note
  7 dB and was back within 1 dB after about 150 ms (measured). `schpf` high-passes the key for a shorter dip.

A dip is not a cut. Dance genres: 4 to 10 dB, recovered within 100 to 150 ms. Elsewhere 1 to 3 dB on the bass, or
none. Never to silence, and not on hats or the lead.

### Reverb as a shared return

One or two short reverbs for the whole piece: `roomsize` 0.6 to 1.2 (the default is 2, so always set it),
`roompre` 0.01 to 0.03 so attacks stay clean, `roomhp` 300 to 500 and `roomlp` 6000 to 8000 so the return sits
behind the dry sound. Parts on one bus with the same reverb settings share one reverb; different settings make a
second one. More send on pads, little on drums, none on bass, leads dry.

### The master

Leave it near its defaults: no loudness target (`lufs` unset keeps the piece's level), `ceiling` -1 dBTP, `maxgr`
3 dB. The limiter never takes more than `maxgr`; a hotter piece is turned down as a whole. Set `lufs` when the
brief names a target, and `monobass` 120 to keep the low end in the middle.

### A complete small mix

```js
setcpm(118 / 4)
const K = "RolandTR909"
$: s("bd*4").bank(K).gain(0.9).orbit(1)
$: s("~ cp ~ cp, [~ hh]*4").bank(K).gain(0.4).orbit(1)
$: note("<a1 a1 f1 g1>").struct("x ~ ~ x ~ x [~ x] x").s("sawtooth").lpf(500).clip(0.7).gain(0.7).orbit(2)
$: note("<[a3,e4,g4,c5]!2 [f3,c4,e4,a4] [g3,d4,f4,b4]>").s("sawtooth").lpf(1600).attack(0.03).release(0.3).gain(0.25)
  .room(0.35).roomsize(1).roompre(0.02).roomhp(400).roomlp(7000).orbit(3)
$: note("<[~ e5 ~ g5] ~ [~ e5 d5 c5] ~>").s("triangle").gain(0.35)
  .delay("<0 0 [0 0 0 0.5] 0>").delaytime(60 / 118 * 0.75).delayfeedback(0.4).orbit(4)
$: s("bd*4").bank(K).duck(3).duckdepth(0.25).duckattack(0.12).orbit(9)          // the silent key: ducks the chords 6 dB
mix(9, { gain: 0 })
mix(1, { comp: -10, ratio: 2, compattack: 0.012, comprelease: 0.12 })           // glue
mix(2, { comp: -12, ratio: 4, sidechain: 9, compattack: 0.003, comprelease: 0.08, monobass: 140 })
mix(3, { hpf: 180 })
master({ monobass: 120 })
```

## Endings

End with a button or a ringing last hit, never a fade. The render does not fade for you and it cuts at the length
you ask for, so the last hit must ring out before that length: last onset, plus the longest tail (a machine crash
about 2.4 s, a piano chord its `release`, a reverb its `roomsize`), plus a little. Make the `arrange` sections add up
to at least the render length, or the piece starts again before the cut.

```js
setcpm(120 / 4)
const K = "RolandTR909"
const body = stack(s("bd*4, ~ cp ~ cp, [~ hh]*4").bank(K), note("<a1 a1 f1 g1>").struct("x ~ ~ x ~ x ~ ~").s("sawtooth").lpf(500))
const button = stack(s("bd, cr").bank(K).gain(0.7), note("[a1,a2]").s("sawtooth").lpf(600).decay(0.4).sustain(0),
  note("[a3,c4,e4,a4]").s("felt_piano").room(0.3).roomsize(1))
// 16 bars, one hit on the downbeat of bar 17 (32 s), two bars for it to ring: render 36 s
$: arrange([16, body], [1, button.clip(1)], [1, silence])
```
