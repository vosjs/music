# The method

How a piece is made, why each step exists, and what the blind tests said. Read all of it once before the first
piece. `SKILL.md` holds the short form.

## 1. The target

A piece of instrumental background music that a person would put under a video, and that a listener hears as made
by an experienced human producer.

The stakes, in the order they are judged: the piece is played unlabelled beside human-made tracks of the same
request and must be heard as one of them; it must be usable as library music, so it sits under a video and can
be cut; and its production must be clear. You are the producer, not an assistant to one: the choices are yours,
and so are the reasons.

One listener judged every result this method rests on. The same five preferences came back in every round:

1. **Clarity over realism.** Offered a version that sounded more real and one that sounded clearer, the listener
   took the clear one for a video every time. Realism has to come from performance and arrangement, never from
   room sound, saturation or noise. Clear does not mean dull or dark.
2. **Genre idiom over generic realism.** An acoustic kit in an electronic genre is wrong even when it sounds more
   natural.
3. **Expensive harmony: layered, moving, wide.** One sound holding every chord note at a constant tone was heard
   as cheap, and once as a church organ. The harmony the listener liked was a blend of sources that moves inside
   each note and sits under the drums.
4. **Fluent production.** Pieces without fills, micro-timing, accents and moving filters were heard as "a new
   speaker saying words one by one".
5. **Composition and rhythm of an experienced producer.** With the sounds fixed, the remaining tell was structure:
   "very naive, like beginners just learned and made this music".

### The listener's words, and what they measured as

| the listener said | what it turned out to be |
|---|---|
| "clear", "punchy", "good sound quality" | less energy at 250 to 500 Hz, more at 1 to 2 kHz and 4 to 8 kHz, drums 1 to 2 dB forward, crisp transients, little reverb return, no noise between events |
| "not clear", "like recorded in a live house" | a room or hall on everything, saturation and glue on every bus, noise beds, an acoustic kit |
| "stifling" | over-darkened: the fix for harshness went too far |
| "cheap" harmony | a static synth layer, one source, too bright, too narrow, parts voiced too high |
| "takes too much space" | a pad as loud as the drums. A human harmony layer sits 2 to 3 dB under them |
| "like church organ" | fixed harmonics at a constant level, one sound on every chord note |
| "a little sharp, like retro electronic music" | vibrato on a pad, and two equal detuned saws per voice |
| "the guitar does not sound like a guitar" | a single-line part with no slides, mutes or hammer-ons: played like a keyboard |
| "the voice is a little bit fake" | sung samples used as lines and chops |
| "naive, like beginners" | a chord per bar, no committed loop, many short sections, a lead in every bar, the same transition at every seam, a square rhythm |
| "it is the rhythm that makes it sound AI" | every part on the same rhythm cell, swing on the hats alone, the bass on every kick |
| "chaotic, messy, not smooth" | too many independent rhythmic events: off-beat chops, call and response in every bar, swing on every part |

## 2. Why the method is reference-led

Three ways of working were tried before this one, and each failed in a way worth knowing.

- **Writing from a list of rules.** Told what good music contains (hook variation, approach notes, pushed changes,
  fills, ear candy), the producer put all of it in every bar. The piece that passed the most note checks was
  heard as the least human. Human tracks use each device rarely and repeat almost everything else.
- **Writing in sections from a plan** (intro, A, A', break, A'', final chord). The bars looked human and the
  structure was a beginner's: a new colourful chord every bar, parts toggling every few bars, little real
  contrast. Half of those pieces passed.
- **Rewriting a piece to match a reference's numbers.** One piece matched its reference's statistics on a
  one-chord vamp and stayed naive. Another lost its hook and gained a busy groove, and fell from 4 to 2.

- **Working from a summary of the reference.** Given numbers about a track and not the track, the producer
  could not see what the summary left out. A summary said the music stem played in every bar, and it did: but
  inside that stem one stab a bar became a full comp at bar 5 and thinned again for two bars later on, and the
  piece written from the summary held its pad, keys and riff on from the first bar to the last. The detail that makes an arrangement is in the
  track, bar by bar and layer by layer.

What worked: take the **structure** of one human track of the same genre and mood, read from the track itself,
write new notes inside it, build the piece from one loop, and then measure your render the way you measured the
track. Pieces written this way passed 5 times in 8, against 4 in 8 for
the same sounds without it, and the mean "would you use it" rose from 4.13 to 4.88 of 5.

## 3. The steps

### 3.1 Read or write the brief

See `brief.md`. A brief fixes the genre, the mood words, the length in seconds, and a tempo range. Everything else
is yours to decide. If you were given one line, write the brief yourself and show it before composing.

### 3.2 Choose a reference track and read it

The reference is a track, read bar by bar. The cards are the index it is chosen from: a card holds measured
facts about one human-made, CC0 track (its tempo, its form in brief, its rhythm profile) and where its audio is.
A card is never the whole of a reference.

**Candidates.** List the cards and pick two or three, not one:

```bash
npx vos-music cards --genre funk
npx vos-music cards --mood chill
```

Prefer, in this order: the same instrument family as the brief; a form with one or two real moves (a thin intro,
a part held back, a dropout); a tempo near the brief's; an interlocking rhythm. If nothing in the mood fits, take
candidates from a neighbouring mood and say so.

**Fetch and read each candidate.** The tools are in `skills/vos-compose/tools` and `tools/README.md` says how to
set them up. A track is read from its stems, and the repository ships no stem splitter: you pass a folder of
stems, or name your own splitter's command.

```bash
npx vos-music reference fetch end-credits bring-on-the-fever
<skill>/tools/reftrack read end-credits --stems ~/stems/end-credits
<skill>/tools/reftrack barmap end-credits
```

Only a card's track is fetched, and a card exists for a CC0 track alone. No other track is downloaded, read or
written down, whatever the request names.

**Read the bar map.** One line a bar, then what the lines add up to. Read all of it:

- the level of the mix, drums, bass and music stem in each bar, in dB under the loudest bars
- the music stem alone in four bands. This is where the arrangement hides when the mix is flat: a band that
  comes in at bar 5 is an instrument, or a register of one, entering
- the chord of each bar. Read the durations. The names are for you to see where a change falls
- a 16-slot pattern a bar for the kick, the snare, the hat, the bass and the music stem, and under the table the
  patterns that repeat and the bars that play them
- where every layer plays, every move in dB, the ending
- the last lines: whether the track has a form

**Refuse a track with no form, in words.** A level range does not settle it. A track can be flat in the mix and
full of form inside its stems, and a track with a loud first bar can be a loop. Tell from the bar map:

| the bar map shows | it is |
|---|---|
| every stem and band in every bar from bar 3 on, one pattern per lane, no step of 6 dB anywhere, under 2 dB between 4-bar blocks | a loop: nothing to copy. Refuse it |
| the only move is in bar 1 or 2 | a pickup into a loop. Refuse it |
| a stem missing through the whole track | half a reference: refuse it unless the brief wants that |
| the mix flat, but the music stem steps 6 dB or its bands come and go, or its rhythm is twice as busy in one block as another | form inside the stems. Usable: copy that |
| stems entering and leaving, 2 dB or more between blocks | form. Check that its big move fits your length |
| a grid that does not sit: marks smeared across neighbouring slots in every lane | a swung or loose track read on a straight grid. Do not copy slots from it |

Write the refusals in your notes as sentences: "one two-chord loop with everything on from bar 1 and 0.6 dB of
contrast, so no form to copy". Then choose one track and say why.

**Write the structure down as read.** Before any code, in your notes, with bar numbers:

1. the grid: tempo, bars, where bar 1 starts
2. the sections, as a table of bars and what plays
3. each layer's entries and exits, the bands of the music stem included
4. each drum lane: its main pattern, where it changes, what the last bar of a phrase does
5. the bass: its rhythm in words (which slots, where the high notes fall, where it rests)
6. the music stem: how busy it is in each section, chords or single notes, which register
7. the harmonic rhythm: how long each chord holds and how the loop repeats
8. the one or two big moves, in dB, and what makes each
9. the ending

What a reading looks like (two CC0 tracks, read with these tools):

> 26 bars at 142 BPM. Bars 1 to 8: the music stem alone, rising 7 dB by bar 4. Bar 9: drums and bass enter
> together, the mix up 4 dB. From 11 a 4-bar drum loop: three kicks in a bar on slots 0, 6 and 12, the fourth bar
> without a kick and 16 dB down. The bass moves with the kick bars and holds through the rests. Chords hold 1 to
> 2 bars in a 4-bar loop. Bar 26: everything out but one ringing hit, 2.75 s of tail.

> 16 bars at 128 BPM, flat in the mix (0.2 dB between blocks), and still a form: the music stem is one stab a
> bar for 4 bars at 20 dB under the mix, steps up 7 dB at bar 5 when a 16th comp enters, thins for bars 11 and 12,
> and returns. Kick on every beat throughout. The snare lane fills in the last bar of each 8. The bass plays its
> low note on the beat and a high note on the off-8th.

Two fences:

- If your piece will be judged beside particular tracks, in a blind test or a comparison, none of those tracks
  is a reference for it. A piece must never be compared with the track it was built on.
- You read the track closely, and you take none of its notes. The next step says where the line is.

### 3.3 Copy the structure, never the notes

Make a plan table: your bars beside the reference's, scaled to your length. If its intro is 8 bars and your
piece is 45 s, halve it and say so. This table is also the `--map` you give the compare later.

| your bars | what plays | its bars |
|---|---|---|
| 1-4 | drums, bass, one stab a bar | 1-4 |
| 5-12 | the comp enters, the hook on beat 4 | 5-8 |
| 13-16 | the change: two 2-bar chords, strings | 9-12 |
| 17-23 | home, full | 13-15 |
| 24 | the last hit | 16 |

What you may carry over is anything that is a count:

- **Harmonic rhythm**: how long each chord holds and how the loop repeats.
- **The arrangement**: which layers play in which bars, the order they enter, how long the sections are, the big
  moves and how large they are, the ending.
- **The rhythm of each part**: which 16th slots it uses and how many, where a pattern changes, how the bass sits
  against the kick, how much swing and on which parts.
- **The balance**: how far the bass and the music sit under the drums, and how that changes by section.
- **Register**: which band a layer lives in.

What you may not carry over is anything that is a tune:

- the pitches of a melody, a riff or a bass line, in its key or any other
- its chord progression. Choose your own key and your own chords after the durations are fixed. Do not transpose
  its roots
- a rhythm and a contour together that make a figure someone would know

The test for each part: a person who knows the track hears your part alone and does not think of it. The bar map
prints rhythms with no pitches for this reason. The reading keeps a table of notes so the tools can be checked:
do not write from it.

No melody, riff, chord progression or arrangement may be recognisably taken from any existing song.

### 3.4 Write in this order

1. Drums and bass: the groove.
2. A riff written as a rhythm part: few pitch classes, repeated notes allowed.
3. The harmony bed that follows the bass.
4. A lead or hook, where the reference or the genre has one, and for those bars alone.

### 3.5 Loop first

Write one finished loop of 4 or 8 bars with all its parts. Render it played four times with `--stems groups`.
Check it as a loop: it should already use most of the 16th slots across its parts, leave the kick its slots, and
sit near the reference's rhythm. Then read the render and lay it beside the reference's fullest bars:

```bash
npx vos-music render /abs/loop.js 32 /abs/loop.wav --set cc0 --stems groups
<skill>/tools/reftrack read /abs/loop.wav --bpm 120
<skill>/tools/reftrack compare loop bring-on-the-fever --map 1-16=5-8
```

Look at the pattern rows and the balance rows. The form rows will say a loop has no form: that is what a loop
is. A loop that is not right will not be rescued by an arrangement. This is the loop round. It does not count as
one of the three rounds below.

Then build the piece from literal copies of that loop:

- Place whole parts with `arrange()` or a per-bar mask (`.mask("<0 0 1 1>")`).
- No conditionals on the bar number inside a part. A part is a loop. The arrangement decides where it plays.
- Change things at 8-bar seams, mostly by whole parts entering or leaving.
- Ear candy: 2 to 4 moments in the whole piece, a different device each, each used once.

### 3.6 Render, check, read your own render, revise

Every round is the same four commands, on the whole piece:

```bash
npx vos-music render /abs/piece.js 48 /abs/piece.wav --set cc0 --stems groups
npx vos-music check /abs/piece.js 48 --card bring-on-the-fever --set cc0
<skill>/tools/reftrack read /abs/piece.wav --bpm 120 --name piece-r1
<skill>/tools/reftrack compare piece-r1 bring-on-the-fever --map 1-4=1-4,5-12=5-8,13-16=9-12,17-23=13-15,24=16
```

Your render is read from the engine's own stems, so it needs no splitter. The reference was read from separated
stems, which bleed into each other: the compare says so and marks the rows this touches. Entries, exits and steps
of 6 dB survive it. A difference of 2 dB in a marked row does not.

To hear or measure some bars of the piece on their own, render those bars. Do not write a second file for it:

```bash
npx vos-music render /abs/piece.js /abs/bars.wav --bars 9..12 --times 4 --set cc0 --stems groups
<skill>/tools/reftrack read /abs/bars.wav --bpm 120 --name bars-r1
<skill>/tools/reftrack compare bars-r1 bring-on-the-fever --map 1-16=5-8
```

That is bars 9 to 12 as they stand in the piece, four times over, read like the loop of the loop round. Use it
to lay your fullest bars beside the reference's once the arrangement exists, and to check that a section is
still the loop you committed to. What rings past the last bar is cut at each repeat.

**Do at least three full rounds after the loop round.** A round is a full render, the check, the reading and the
compare, then changes for what they showed. Three is the floor. In each round:

1. Read the bar-by-bar table of the compare first, your bars beside its bars. Where does the reference rest a
   layer that you hold on? Where does it step and you do not? This table is the round's main reading.
2. Read the rows under it and the differences listed. A row marked far apart is a question, not an order: the
   reference is one track.
3. Read every row of the check. Pick the rows far outside the human range or far from the reference.
4. Change the piece for those things alone. Do not touch what is in range.
5. Write the round into your notes: what was far, the cause in the code, the change.

See `measures.md` for what each row means and where it misleads.

The question to ask of every bar map of your own piece: **does every layer play from the first bar to the last?**
If the music stem and all its bands are on in every bar, the piece has no arrangement, whatever the mix level
does. Take whole parts out where the reference rests them, and bring them back at a seam.

Check what was rendered, not what you wrote:

- A missing sound is a bug. The render names it.
- Solo each part once (mute the others with `_$:`) and read its loudness. A part 30 dB under the rest is not in
  the piece.
- Render any sound that is new to you alone, at two pitches, before relying on it.
- Read the pattern rows of your own bar map against your code. A part you wrote that the reading does not find
  is too quiet, too short or masked: a listener may not find it either.

**You cannot listen.** Every number here is a stand-in for an ear you do not have, and some will disagree with
what a producer would do. Where a number and taste disagree, choose what a top producer of the genre would do,
and write three things in the notes: the number, the choice, the reason. A four-on-the-floor kick reads as too
much energy on the beat, and stays. A hook the reference lacks stays where the genre wants one. A row that says
your music is 4 dB louder than the reference's is a fact about one track: turn it down if the genre agrees, and
say so if it does not. What you may never do is bend the piece to a number you believe is wrong for the music,
or report a number as something heard.

Stop when three full rounds are done, the check has at most two rows outside their range for which you have no
reason, the compare shows no layer held on where the reference rests it without a reason, and nothing is left
that a top producer would change.

### 3.7 Deliver

Three things: the piece (`.js`), the render (`.wav`, with the provenance file the render writes beside it), and
notes. The notes are part of the work, not a report on it. They hold:

- the brief
- the tracks considered, the ones refused with the reason in a sentence each, the one chosen and why
- the structure of the reference as read, with bar numbers
- the plan table: your bars beside its bars, and what was scaled
- tempo, key, bar count, the form as a table of bars
- one table of measures per round: yours, the reference's, the target
- what the last compare still shows
- every number you left outside its target, with the reason
- every place where a number and taste disagreed, and what you chose
- **what you are least sure about**

Write the doubts plainly. In the tests, a producer's doubts were often an accurate prediction of what the listener
then heard. A producer's confidence predicted nothing.

### 3.8 Three that passed, and why

The worked examples in `examples/` hold the pieces and their notes. Three that a blind listener took for
human-made, and what each took from its reference:

- **A disco-funk groove** (`examples/disco-funk.md`). Its reference was flat in the mix and was kept, because
  the form was inside the stems: one stab a bar for four bars, then a 16th comp, a thinner pair of bars, a snare
  fill at the end of each 8. The piece copied those entries and slot counts and wrote every note new. Two
  candidates were refused: a bare loop with no form, and a track with no bass stem. It kept a hook the reference
  did not have, because the genre wants one, and refused two targets in writing.
- **A cinematic build** (`examples/hopeful-cinematic.md`). The reference's map was one move: keys alone for 8
  bars, drums and bass in together at bar 9, one ringing hit to end. The piece halved the intro for its length,
  kept the single big entry, and saved the tonic for the last hit. A candidate with 2.9 dB of contrast was
  refused: no build.
- **A chillwave piece written twice** (`examples/chillwave.md`). The same sounds scored higher once the notes
  were re-composed on a reference's loop, map and rhythm: drums held back to bar 9, the bass out for 2 bars while
  a low synth swells, each part a 4-bar loop gated by one lane.

What they share: a reference chosen from several and the others refused in words; a structure written down with
bar numbers before any code; whole parts entering and leaving at seams; and notes that say where a number was
refused and why.

## 4. Guardrails

Each of these is a way the method itself failed.

- **Keep a hook where the genre wants one**: funk, pop, house, garage. A reference without a lead does not mean
  the genre has none. A piece the listener liked lost its hook this way and fell from 4 to 2.
- **Do not over-fill the groove.** Fill the 16th slots with a few parts that each play a simple, repeating figure.
  Reaching a slot count with chops, call and response in every bar and swing on every part was heard as chaos.
- **The numbers are necessary, not sufficient.** A one-chord vamp can match a reference's statistics and be naive. A
  vamp needs a strong riff and a real build. No number supplies taste.
- **Do not rewrite what works.** When you revise an existing piece, fix its measured gaps and leave the rest.
  Twice a full rewrite of a piece that was near its target made it worse.
- **Do not compose to the numbers.** Write music, then measure, then fix what is far out.
- **When a number and this method disagree, follow the method and say so in the notes.** When a number and the
  genre disagree (a four-on-the-floor kick reads as too much energy on the beat), follow the genre and say so.

## 5. What made pieces sound human

- **Performance, per instrument.** Micro-timing: snare or clap a few to 25 ms late in laid-back genres, hats
  slightly ahead, the melody a hair ahead of the accompaniment. Accent maps with 3 or 4 velocity levels. Ghost
  notes. Soft hits darker and shorter (`veltone`). Round robin on repeated hits (`rr`).
- **Idiomatic playing.** Guitar with slides, hammer-ons, mutes and strums. Bass with slides, ghost notes and
  varied lengths. Keys with rolled chords (`strum`) and pedal. Synths with drift and a filter envelope that moves
  inside the note.
- **Seams marked, sized to the seam.** At an 8-bar seam: a fill into the new section, a crash or an impact on its
  downbeat, a short gap before the biggest move. A different device at each seam. Nothing at a 4-bar seam.
- **Continuous movement.** A filter, a send or a width that moves across a whole section.
- **Harmony that holds.** 1.5 to 2 bars or more per chord, 3 or 4 chords in a piece, often a vamp of 1 or 2.
  Wide pad stacks over a root bass. A common tone held on top through the changes.
- **A hook that repeats exactly** and changes its ending at a seam, nowhere else.
- **A lead that rests.** Human leads play in under half the bars.
- **Designed synth patches.** See `patches.md`. Engine defaults alone gained nothing in a blind test.

## 6. What made pieces sound AI-made

- **Sources heard as fake.** General-MIDI style pads and choirs. Sung voices as lines or chops. A guitar line
  played like a keyboard. Static synth tones: constant harmonics, constant vibrato, equal detuned pairs. See
  `sounds.md` for the names.
- **Murk.** A hall, plate or room on everything. Saturation and glue on every bus. Noise beds (vinyl, hiss, room
  tone). An acoustic kit in an electronic genre. Shaker rattles.
- **Over-correction.** Drying everything to zero space. Rewriting notes to pass the note checks. Varying every
  bar. Background music repeats: a 2 to 4 bar phrase almost exactly for 8 to 16 bars, changed by adding or
  removing layers. Too much variation is its own tell.
- **Beginner structure.** The measured differences between flagged pieces and human tracks:

| tell | flagged pieces | human tracks |
|---|---|---|
| a new chord every bar | 1.0 bars per chord, 7.5 changes per 8 bars, 6 roots | 1.7 bars per chord, 4.1 changes, 2 to 4 roots |
| nothing held between bars | bar-to-bar pitch-content correlation 0.04 | 0.60 |
| no committed loop | correlation with the bar 8 bars back 0.31; dozens of per-bar conditionals in the code | 0.85; none |
| schematic form | about 7 sections a minute; 4.2 toggles per part; 4-bar level range 3.1 dB | 3.6; 1.6; 8.4 dB |
| a lead always on, wandering | in 63 % of bars; 9.5 pitches; 4 % repeated notes | 28 %; 4; 26 % |
| the same transition at every seam | a crash on nearly every section downbeat, a reversed cymbal into nearly every section | one-off events |
| compact voicings, a wandering bass | pad span 10 semitones; bass range 17 | 22; 6 |
| a square rhythm | 10 of 16 slots used; 0.58 of drum energy on the beat | 11 to 15; 0.44 |
| swing on the hats alone | hats 20 ms, kick 0, bass and lead straight | a swung track swings the whole kit |
| the bass on the kick | 0.34 of kicks start a bass note, up to 0.84 | 0.19 |
| a backbeat-only snare | off-beat snare share 0.07, no ghosts | 0.22 |
| every part on one cell | co-variation across parts 0.46 | 0.18 |

## 7. Rules of evidence

You cannot listen. Hold to these, in the notes and in anything you report.

1. **Every judgement you make is a measurement.** Write "the return sits 24 dB under the onsets", not "the reverb
   sounds clean". Nothing sounds better until a blind listener says so.
2. **The numbers are necessary and not sufficient.** They find defects and distance from the human range. They
   cannot tell naive from good: pieces that passed every check were unusable, and a passing piece fails several
   note checks.
3. **Change one thing per test.** If you want to know whether a patch, a mix move or a rhythm helped, change that
   and hold everything else: every note, every other sound, each part's level within 1 dB measured solo, and its
   place in the stereo field. A test that changed notes, drums and rooms at once came out worse and nobody could
   say why. Where you can, include a control: two identical versions should be rated the same.
4. **A blind test needs a fair opponent.** The human track a piece was built on is never played against it.
5. **A verdict has two halves.** "Would you use it" and "is it AI-made" are separate questions and came apart
   often: several pieces were rated 5 for use and still marked.
6. **Ask what gave a piece away.** A mark is the measure. The reason is the lesson. Without a reason, every
   explanation is a hypothesis: write it as one.
7. **Check the tool before blaming the music.** A missing sound, a stale render, a part an octave low: look at the
   events and the rendered file before changing notes.
8. **A reading is a measurement too.** A bar map of separated stems holds bleed, a pattern row can sit a 16th
   off, a chord name is a fitted triad. Trust what several rows agree on: an entry that shows in the level, the
   band and the pattern is real.
9. **Where a number and taste disagree, a top producer's choice wins, in writing.** The number, the choice and
   the reason go in the notes. Silence about a refused number is the failure, not the refusal.

## 8. Failure modes of a model as producer

Know your own defaults.

- Reporting a measurement as if it were heard.
- The same progression shapes and keys every time, and ambient by default. Choose the key and the chords on
  purpose, per piece.
- Applying every good device everywhere.
- Gaming a measure: widening a part to pass a stereo check, filling slots to reach a count, rewriting notes until
  the note checks pass.
- Rewriting what works when asked to improve it.
- The same crash and reversed cymbal at every seam.
- Trusting a sound's name. A name is not proof of the instrument: render it alone.
- Every part on from bar 1. Asked for a full piece, a model fills every bar with every layer. Human tracks rest
  whole layers for bars at a time.
- Stopping after one clean check. The first render that passes the gate is the first round, not the last.

## 9. Open questions

Not everything is known. These were unresolved when this was written:

- Quiet, mid-tempo pieces on electric piano, jazz guitar and finger bass (lo-fi, neo-soul) were flagged more than
  any other palette, twice with a chord-a-bar loop. One such piece with a chord a bar passed on other sounds. The
  cause may be the clock, the sounds or the comping.
- A calm electronic piece with weak contrast and drums on the beat was flagged. Contrast is the leading suspect.
- A one-chord vamp that matched its numbers stayed naive. What makes a vamp work is a riff and a build, and no
  measure here reads either.
