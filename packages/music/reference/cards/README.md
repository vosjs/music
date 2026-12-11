# Reference cards

A reference card is the measured structure of one CC0 stock track, written down as numbers. There is one JSON
file per track, and `index.json` lists them all with enough to choose by (mood, tags, tempo, bars, ending, the
blind tests the track took part in, how many caveats the card carries).

## What a card is for

The pieces that held up in blind tests were written from a reference: the producer picked one human-made
track of the same genre, read how it is built, and wrote a new piece on that build. The reading is the
expensive part. It needs the track split into stems and transcribed, which this package does not do and must
not need. A card is that reading, made once.

From a card a producer takes:

- **the form**: which stems play in which bars, how loud each is bar by bar, where something enters or
  leaves, how the track starts and ends (`form`)
- **the harmonic rhythm**: how many bars each chord is held and how the chords repeat (`harmony`)
- **the rhythm profile**: where on the 16th grid each part puts its onsets, and how often (`rhythm`)
- **the balance**: how loud bass and the rest are against the drums (`levels`)
- **the summary numbers** to hold the new piece to (`summary`)

Read `caveats` first. Then `analysis.confidence`.

`opponentIn` lists the blind tests a track was played in as an opponent. A track is never the reference for a
piece entered in one of those tests: `mayReference(card, 'x8')` says so.

## What a card must never hold

Numbers and facts about structure, and nothing a tune could be rebuilt from:

- no audio, no envelope or spectrum long enough to be a signal
- no notes: no transcription, no pitch sequence, no melody or its contour, no riff, no bass line, no voicing
- no key and no chord names. A chord is a letter, how many semitones its root lies above the root the track
  holds longest, and major or minor. The same card describes the track in any key.
- rhythm is given as rates per 16th slot over many bars (how often a part plays there), never as the hits of
  any one bar, and never with pitch

The statistics in `summary` that are about pitch (how wide a part's range is, how often a line steps or
leaps) are single numbers over the whole track.

`src/reference/cards.ts` holds the type with a comment on every field, the check (`cardProblems`,
`parseReferenceCard`) and the list of keys a card may not carry. `test/reference-cards.test.ts` runs the check
on every file here.

## How the cards were made

Offline, once, from the private research repository this method came from, by its script
`analysis/cards/export_cards.py`. Nothing here is fetched or computed when the package is used.

1. **Which tracks.** Only tracks whose licence in the research's licence ledger is CC0, and only where the
   catalogue agrees. 49 of the 60 stock tracks qualify. The other 11 carry the Unminus License and have no
   card. `opponentIn` is read from the same ledger and was checked against the blind tests' answer keys.
2. **Stems.** Demucs 4.0.1, model `htdemucs`, splits a track into drums, bass and other (everything else; the
   catalogue lists no vocals on any of them). At most the first 120 seconds are split.
3. **Transcription.** basic-pitch 0.4.0 turns the bass and other stems into note onsets. Kick, snare and hat
   onsets are picked from the drum stem by band. The notes themselves stay behind: the card keeps counts,
   rates and statistics.
4. **The grid.** A straight grid of beats, fitted with librosa 0.11.0 and numpy: the catalogue's tempo is
   refined against the onsets, the phase is set on the drum onsets, and bar 1 is chosen by where the kick,
   the backbeat and the bass fall. `analysis.grid` records how well each step fitted.
5. **The measures.** The research's own analysis functions, run on that grid, under their own names. Tools:
   librosa 0.11.0, numpy 2.0.2, scipy 1.13.1, pandas 2.3.3, Python 3.9.
6. **machineTags.** The catalogue has no genre tags for these tracks, only a mood group. `machineTags` are the
   labels an audio tagging model (PANNs CNN14, panns-inference 0.1.1) gave the track. A hint for choosing.

## These are measurements, with error

- **Stems bleed.** Some of the kick is in the bass stem and some of the snare in the other stem. A stem at
  -40 dB is bleed, not a quiet part. A snare "hit" on the kick's slots at -19 dB under the snare's loud hits
  is the kick (`slotLevelDb` is there to tell).
- **The transcription misses and invents notes**, more on busy or soft material.
- **Everything hangs on the grid.** A beat phase off by a 16th moves every slot number; a bar line off by a
  beat moves them by 4. `analysis.confidence` and `caveats` say where that is likely. Section lengths and
  levels survive it; slot numbers do not.
- **The chords are a triad fit to each bar's pitch-class energy.** Trust the durations and the repeats more
  than major against minor, and expect the odd bar read as a neighbouring chord.
- Against the research's earlier readings of the same stems on a different beat grid, 83% of the summary
  numbers land within 5% (or 0.02). The ones that move are timing in milliseconds (`*_timing_bias_ms`,
  `*_swing*_ms`, `sw_*`), `covar`, and counts that turn on one slot or one bar (`composite_slots_used`,
  `harm_novel_bar_share`). Treat those as rough.
- `summary.arrangement`, `summary.rhythm` and `summary.spread` read the first 60 seconds; the rest read the
  whole analysed part.

## Names

A key in snake_case is the research's own name for a measure, kept letter for letter so the same measure
taken on a new piece can be compared by name. A key in camelCase is the card's own. Producers' notes quote a
handful of the numbers by a short label; `PRODUCER_LABELS` maps each label to its name:

| in the notes | in `summary` |
|---|---|
| bars per chord | `arrangement.harm_bar_run_mean` |
| chord changes / 8 bars | `arrangement.harm_bar_changes_per_8bars` |
| distinct bar-chords | `arrangement.harm_bar_distinct` |
| chroma corr lag 1, lag 8 | `arrangement.harm_corr_lag1`, `harm_corr_lag8` |
| harmonically new bars | `arrangement.harm_novel_bar_share` |
| drum lag-4 exact, varied | `arrangement.drum_lag4_exact_share`, `drum_lag4_varied_share` |
| 4-bar block range dB | `arrangement.mix_block_range` |
| drums, bass enter (bar) | `arrangement.drums_entry_bar`, `bass_entry_bar` |
| composite 16th slots | `rhythm.composite_slots_used` |
| drum onset energy on beat | `rhythm.drums_beat_share` |
| bass slot entropy | `rhythm.bass_slot_entropy` |
| other off-16th share | `rhythm.other_odd16_share` |
| top-line pcs / 4 bars | `arrangement.top_pc_per_4bars` |
| other p90-p10 (st) | `spread.other_p90_p10` |
| kicks that start a bass note | `taste.kick_with_bass_frac` |
| hat rhythm vs 4 back | `taste.hat_rhythm_rep_lag4` |
| co-variation across parts | `covar.covar` |
