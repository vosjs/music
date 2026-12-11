# The measures

What the commands print, what each number means, the range human tracks sit in, and where each number misleads.
Every row is advice with a number. None blocks a piece. You decide, and you write the reason down.

## The commands

Run them from the engine repo root with `VOS_MUSIC_SOUNDS` set to the folder of sound files. A path is read from
the folder you type the command in; an absolute path always works.

```bash
export VOS_MUSIC_SOUNDS=/path/to/sounds

# render: writes the wav and <out.wav>.provenance.json beside it
pnpm --filter @vosjs/music render /abs/piece.js 45 /abs/piece.wav --set cc0
pnpm --filter @vosjs/music render /abs/piece.js 45 /abs/piece.wav --set cc0 --stems groups

# the gate: the render, clarity, the note checks, the arrangement measures, the piece beside a card
# (it renders the piece five times side by side, about 15 s; --genre names the stock group for clarity,
#  --no-render skips the audio rows, --all prints every measure of the card)
pnpm --filter @vosjs/music check /abs/piece.js 45 --card <slug> --set cc0

# the reference cards
pnpm --filter @vosjs/music cards --mood chill          # moods: upbeat, chill, groove, cinematic, minimal
pnpm --filter @vosjs/music cards --genre funk          # matches a model's guess at what is heard, and titles
pnpm --filter @vosjs/music cards --test x9             # leaves out the opponents of that blind test
pnpm --filter @vosjs/music cards <slug>                # one card in short

# the note checks alone
pnpm --filter @vosjs/music notes-check /abs/piece.js 45

# the reference track itself, and your render beside it (tools/README.md has the setup)
pnpm --filter @vosjs/music reference fetch <slug>                        # CC0 only, into ~/vos-music-reference
skills/vos-compose/tools/reftrack read <slug> --stems <dir>              # a track, from its stems
skills/vos-compose/tools/reftrack read /abs/piece.wav --bpm 120          # your render, from the engine's stems
skills/vos-compose/tools/reftrack barmap <name>
skills/vos-compose/tools/reftrack compare <yours> <slug> --map 1-4=1-4,5-12=5-8
```

The exact layout of what `check` and `cards` print, and the exact fields of a card file, may change. Read what is
printed and read the card file itself. Do not write a parser around either.

### What the render tells you

- Integrated loudness and true peak, the gain the master applied, and how much the limiter worked.
- The licences of the sounds played, and the credits a credited sound requires.
- **Missing sounds**: a name with no file. A missing sound is silent in the wav and the command fails. Fix the
  name. It is never acceptable in a delivered piece.
- With `--set cc0` the render stops at a sound that is not CC0 and names it. A piece for a CC0 release is always
  rendered this way. Replace the sound (see `sounds.md`), do not drop the flag.
- With `--stems groups` it also writes drums, bass and everything else as separate files (`parts`: one per `$:`,
  `orbits`: one per bus), for level and balance checks. The stems add up to the mix as it stood before the limiter.

The render does not fade the end. Whatever is sounding at the last second is cut.

## 1. Loudness and peak

By default the master keeps the mix at the level it was made, trims it so the limiter never works more than 3 dB
(`maxgr`), and holds true peaks under -1 dBTP (`ceiling`). A loudness target is opt-in: `master({ lufs: -14 })`
brings the piece to that level. The worked examples that set one write `master({ monobass: 120, lufs: -14 })`.
Add nothing else to the master unless a row tells you to.

- If the limiter works hard (several dB), the mix is too peaky or one part is far too loud. Fix the part.
- A quiet intro is allowed. Note it as a doubt if the first bars sit far under the rest.

## 2. Clarity

Five checks guard the listener's first preference without a listen. They were set on pieces the listener called
clear.

| check | range | what it catches |
|---|---|---|
| reverb return 50 to 300 ms after onsets | 20 dB or more under the onset | a wash. Much more than 30 dB under is dead: raise the sends |
| share of energy at 200 to 500 Hz | no higher than the human median of the genre (measured medians: upbeat 14.5 %, groove 14.9 %, chill 16.2 %, minimal 13.4 %, cinematic 9.6 %) | mud. Cut the buses that crowd it, by 2 to 6 dB near 250 to 400 Hz |
| drum crest | 15 dB or more | drums squashed by compression, saturation or a room |
| 4 to 16 kHz floor between events | under about -40 dB in genres without a noise bed | hiss, ringing hats, a reverb on noise |
| left to right correlation of the mids and highs | no more alike than the widest fifth of human tracks in the genre | a narrow mix: get width from pairs of parts panned apart, which keeps a mix clear, before chorus and reverb, which cost it |

Where they mislead:

- The drum crest limit was set on drums separated from a finished mix. Measured on the engine's own drum stem
  the same piece reads up to about 1 dB lower, so a miss by a decibel is not a finding.

- A matched band share can come from hiss as easily as from transients. That is why the floor is measured between
  events.
- A sustained piano and strings piece misses the floor and the crest by nature: the floor is the instruments
  themselves. Say so and keep the short hall.
- Drying everything until the checks pass is its own tell. Close, not dead.

## 3. The note checks

Pass or fail checks on the piece's exact events, about 28 rows for a typical piece (26 kinds of check; voice
leading prints one row per chord part): the hook and its variation, phrase starts and breaths, the climax, steps
and leaps, range, note lengths, voice leading, the bass line's approaches, pushed chord changes, how many elements
sound at once, repeats, and the ending. Each row prints its number and its target. Parts are recognised by their sound names, or by a comment `// part: <role>` above the part.

Useful flags when the roles are read wrongly: `--parts lead=brass,bass=bass` names the roles, `--chords "Am F C G"`
gives the chords, `--style ambient` relaxes the groove rows.

**These are advice, and weak advice.**

- Worked examples that passed the blind test fail 9 to 11 rows each. Passing them all made pieces less human.
- They reward variation everywhere. Human background music repeats.
- They cannot see some intended variation, such as a changed ending played by another part.
- Use them to find gross errors: a parallel octave between bass and lead, a voicing that jumps, a lead with no
  rests, nine elements at once. Never rewrite notes to turn a row green.

## 4. The arrangement measures

These are the measures that found the beginner structure. `check` prints yours, the card's when `--card` is
given, and the target.

### Harmony

| measure | target | meaning |
|---|---|---|
| bars per chord | 1.5 or more | how long a chord lasts. A chord a bar reads as a beginner |
| chord changes per 8 bars | 5 or fewer | |
| distinct bar-chords | 4 to 5 or fewer | how many different chords the bars carry |
| bar-to-bar pitch-content correlation | 0.15 or more | whether something is held from bar to bar |
| chord roots in the piece | 2 to 4 | |

### Repetition

| measure | target | meaning |
|---|---|---|
| pitch-content correlation with the bar 8 bars back | 0.75 or more | a committed loop |
| drum bars equal to the bar 4 bars back, exact / varied | 0.4 or more / 0.2 or less | the kit repeats |
| harmonically new bars | 0.25 or less | bars unlike any before them |
| a part's bar equal to its previous bar | 0.3 or more | |
| per-bar conditionals in the code | about 0 | a part is a loop |

### Form

| measure | target | meaning |
|---|---|---|
| sections per minute | 4 or fewer | |
| toggles per part / re-entries per 8 bars | 2 or fewer / 1.5 or fewer | parts do not switch on and off |
| share of entries on the biggest entry bar | 0.4 or more | one big move, not many small ones |
| 4-bar block level range | inside the cards' range, 2 to 13 dB; 9 or more in upbeat genres | real contrast |
| fewest stems in a bar; bass-off share | as the card | a thin place exists |

### Rhythm

| measure | target | meaning |
|---|---|---|
| composite 16th slots | 11 or more of 16 | across all parts, how many slots of the bar are used |
| drum energy on the beat | 0.5 or less | not square |
| bass slot entropy | 3.6 bits or more | the bass uses varied slots |
| lead and chord notes off the 8th grid | 0.35 or more | syncopation |
| kicks that start a bass note | 0.1 to 0.35 | the bass leaves the kick its slots |
| snare ghosts; off-beat snare share | 0.1 to 0.25; 0.10 to 0.32 | more than a backbeat |
| hat rhythm equal to 4 bars back; hat density variation | 0.75 or more; 0.3 or less | the hats are steady |
| co-variation across parts | 0.30 or less | the parts do not all change together |
| lead onsets that coincide with a chord onset | 0.35 or less | the lead moves between the chords |

### Melody and register

| measure | target | meaning |
|---|---|---|
| lead bar coverage | 0.4 or less | the lead rests |
| top-line pitch classes per 4 bars | 5.5 or fewer | a riff, not a wander |
| repeated-note share; leap share in the lead | 0.15 or more each | |
| ear candy | each device at most once | |
| pad span; span of the non-drum, non-bass layer | about 20; about 27 semitones | wide voicings |

### Where they mislead

- **One card can sit outside the targets.** A human track with a chord a bar exists, and a piece that followed it
  was liked. When the card and the target disagree, follow the card, write it down, and name it as a doubt.
- **The genre can contradict a target.** A four-on-the-floor kit reads 0.6 to 0.7 on the beat. A disco octave
  bass starts on most kicks. A guitar-pop riff plays in every bar. Keep the genre.
- **Chord measures depend on voicing.** The same chord durations measured from 1.0 to 2.0 bars per chord as the
  voicings changed. Short turnarounds are not counted at all. Trust your written harmony when the events agree
  with it.
- **Matching every number makes a bad piece.** One piece matched its reference on a one-chord vamp and stayed
  naive. One reached its slot count and was heard as chaos.
- **A short piece has no 8-bar repeat.** Eleven bars with an intro and a tag cannot score on the 8-bar measures.
- **Timing offsets leak across bar lines.** Parts played 15 ms late with swing can put a pickup's root in the next
  bar's count.
- **Where measures come from separated stems**, sound leaks between them: a dotted bass can read as drum
  variation.
- **A stereo measure rewards widening.** A part widened to pass a check can sound seasick. Widen by doubling a
  part as two takes, not by an effect.

## 5. The bar map and the compare

The bar map is a reading of audio, yours or the reference's, by one method: so the two can be laid side by side.
Its legend says what each mark means. What each part is for:

| part | read it for | where it misleads |
|---|---|---|
| levels per bar (mix, drums, bass, music) | sections, entries, the size of a move | on separated stems a stem reads about -40 dB where it is silent: bleed |
| the four bands of the music stem | layers inside "everything else": a band that comes or goes is an instrument entering or leaving | a cymbal wash can light the high band on separated stems |
| chord per bar | how long a chord holds | the name is a fitted triad: a 7th or a sus chord gets the nearest one |
| kick, snare, hat patterns | the drum loop, where it changes, fills | the snare lane is snares, claps and rims together; quiet 16th hats are missed |
| bass and music patterns | rhythm: which slots, how busy, where it rests | a mark can sit a 16th off on separated stems; a held note has no mark |
| sections, where each layer plays, moves | the form, in bar numbers | a one-bar hole in a band is not counted as an exit |
| form | whether there is anything to copy | it reads from bar 3 on: a pickup is not a form |

The rows of the compare, and when a gap matters:

| row | a gap that matters | what to do |
|---|---|---|
| bars with every stem and band on | yours 20 points or more above the reference's | take whole parts out where it rests them |
| a stem or band plays in | 20 points apart | the same, for that layer or register |
| a stem enters at | a tenth of the length apart | move the entry, or say why not |
| bars where a stem or band enters or leaves, per 8 | under half the reference's, or over twice | change by whole layers at seams; or stop toggling |
| 4-bar blocks of the mix span | 3 dB apart | more or less contrast between sections |
| bass or music against drums | 4 dB apart | a mix move, if the genre agrees |
| level range of the music over its bars | the reference's 6 dB or more, yours under half | the bed is one level throughout: let it step |
| bars a chord | a factor of 1.5 apart | check your written harmony first: short turnarounds are not read |
| hits or onsets a bar, per lane | a factor of 1.5 apart | a busier or sparser part; never fill to reach a count |
| bass notes that start with a kick | yours 20 points above | move bass notes off the kick's slots, unless the genre puts them there |
| ending | different | a choice: say which and why |

Rows marked `~` are blurred when one side is true stems and the other separated. The reference is one track: a
gap is a question to answer in the notes, not an order.

## 6. How to use a round of numbers

1. Read every row once.
2. Mark the rows far outside the human range, or far from the reference. Ignore rows that are a little out.
3. For each marked row, find the cause in the code: which part, which bars.
4. Change that. Do not touch what is in range.
5. Render and check again. A fix often moves another row: if a row that was in range left it, look at whether the
   fix was too large.
6. Write the round in the notes: the rows, the cause, the change.

At most two unexplained rows out of range at the end is normal. Human tracks miss a row or two themselves. Never
push a profile above the human range.
