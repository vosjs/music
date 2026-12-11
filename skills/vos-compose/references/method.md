# The method

How a piece is made, why each step exists, and what the blind tests said. Read all of it once before the first
piece. `SKILL.md` holds the short form.

## 1. The target

A piece of instrumental background music that a person would put under a video, and that a listener hears as made
by an experienced human producer.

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

What worked: take the **structure** of one human track of the same genre and mood, write new notes inside it,
build the piece from one loop, and then measure. Pieces written this way passed 5 times in 8, against 4 in 8 for
the same sounds without it, and the mean "would you use it" rose from 4.13 to 4.88 of 5.

## 3. The steps

### 3.1 Read or write the brief

See `brief.md`. A brief fixes the genre, the mood words, the length in seconds, and a tempo range. Everything else
is yours to decide. If you were given one line, write the brief yourself and show it before composing.

### 3.2 Pick a reference card and say why

A reference card holds the measured structure of one human-made, CC0 track: how long each chord lasts and how the
loop repeats, a bar-by-bar map of which stems play, and a rhythm profile. It holds no notes.

```bash
pnpm --filter @vosjs/music cards --genre funk
pnpm --filter @vosjs/music cards --mood chill
```

Choose one card. Prefer, in this order: the same instrument family as the brief; a clear arrangement map with one
or two real moves (a thin intro, a part held back, a dropout); a tempo near the brief's; an interlocking rhythm.
Reject a card whose track is flat (every stem in every bar, a level range under about 1 dB): it has no map to
copy. If nothing in the mood fits, take a card from a neighbouring mood and say so.

Write in your notes which cards you considered, which you chose, and why. Read the chosen card file itself, all of
it: do not work from the list line.

Two fences:

- If a card names tests in which its track is an opponent (the field `opponentIn`), and your piece is for one of
  those tests, that card is not a reference for it. A piece must never be compared with the track it was built on.
- A card is a structure. You never see its notes, and you do not go looking for the track to hear them.

### 3.3 Copy the structure, never the notes

Take three things from the card:

1. **Harmonic rhythm**: the sequence of chord durations and how it repeats. Choose your own key and your own chord
   qualities afterwards.
2. **The arrangement map**, scaled to your length: when drums, bass and the other parts enter and leave, how long
   the sections are, the one or two big moves, and how it ends. If the card's intro is 8 bars and your piece is
   45 s, halve it and say so.
3. **The rhythm profile**: which 16th slots each part uses, how much swing and on which parts, off-beat snares and
   ghosts, and how the bass relates to the kick.

No melody, riff, chord progression or arrangement may be recognisably taken from an existing song, the card's
track included.

### 3.4 Write in this order

1. Drums and bass: the groove.
2. A riff written as a rhythm part: few pitch classes, repeated notes allowed.
3. The harmony bed that follows the bass.
4. A lead or hook, where the card or the genre has one, and for those bars alone.

### 3.5 Loop first

Write one finished loop of 4 or 8 bars with all its parts. Render it played four times. Check it as a loop: it
should already use most of the 16th slots across its parts, leave the kick its slots, and sit near the card's
rhythm numbers. A loop that is not right will not be rescued by an arrangement.

Then build the piece from literal copies of that loop:

- Place whole parts with `arrange()` or a per-bar mask (`.mask("<0 0 1 1>")`).
- No conditionals on the bar number inside a part. A part is a loop. The arrangement decides where it plays.
- Change things at 8-bar seams, mostly by whole parts entering or leaving.
- Ear candy: 2 to 4 moments in the whole piece, a different device each, each used once.

### 3.6 Render, check, revise

```bash
pnpm --filter @vosjs/music render /abs/path/piece.js 45 /abs/path/piece.wav --set cc0
pnpm --filter @vosjs/music check /abs/path/piece.js 45 --card <slug>
```

Revise at least three rounds. In each round: read every row of the check, pick the rows that are far outside the
human range or far from the card, change the piece for those rows alone, render and check again, and write the
round into your notes. See `measures.md` for what each row means and where it misleads.

Check what was rendered, not what you wrote:

- A missing sound is a bug. The render names it.
- Solo each part once (mute the others with `_$:`) and read its loudness. A part 30 dB under the rest is not in
  the piece.
- Render any sound that is new to you alone, at two pitches, before relying on it.

Stop when the check has at most two rows outside their range for which you have no reason, and nothing is left
that a top producer would change.

### 3.7 Deliver

Three things: the piece (`.js`), the render (`.wav`, with the provenance file the render writes beside it), and
notes. The notes hold:

- the brief
- the cards considered, the one chosen, and why
- what was copied from the card and what was scaled
- tempo, key, bar count, the form as a table of bars
- one table of measures per round: yours, the card's, the target
- every number you left outside its target, with the reason
- **what you are least sure about**

Write the doubts plainly. In the tests, a producer's doubts were often an accurate prediction of what the listener
then heard. A producer's confidence predicted nothing.

## 4. Guardrails

Each of these is a way the method itself failed.

- **Keep a hook where the genre wants one**: funk, pop, house, garage. A card without a lead does not mean the
  genre has none. A piece the listener liked lost its hook this way and fell from 4 to 2.
- **Do not over-fill the groove.** Fill the 16th slots with a few parts that each play a simple, repeating figure.
  Reaching a slot count with chops, call and response in every bar and swing on every part was heard as chaos.
- **The numbers are necessary, not sufficient.** A one-chord vamp can match a card's statistics and be naive. A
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

## 9. Open questions

Not everything is known. These were unresolved when this was written:

- Quiet, mid-tempo pieces on electric piano, jazz guitar and finger bass (lo-fi, neo-soul) were flagged more than
  any other palette, twice with a chord-a-bar loop. One such piece with a chord a bar passed on other sounds. The
  cause may be the clock, the sounds or the comping.
- A calm electronic piece with weak contrast and drums on the beat was flagged. Contrast is the leading suspect.
- A one-chord vamp that matched its numbers stayed naive. What makes a vamp work is a riff and a build, and no
  measure here reads either.
