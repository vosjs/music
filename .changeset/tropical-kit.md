---
'@vosjs/music': minor
---

A tropical kit: hand percussion, a kalimba, winds, an FM electric piano, a ukulele and house vocals, a pump with a hold and a release curve, a tempo-synced delay, a formant-preserving pitch shift for samples, and the velocity layers of the sampled piano, guitar and basses.

- `duckhold` holds a duck at its floor before it comes back (a number is a share of a beat, `"30ms"` milliseconds) and `duckcurve` picks the release: `exp` (the law so far), `lin` or `log`. A duck that lands while another recovers starts from where the gain stands.
- `delaysync` sets the delay time as a note value at the tempo: `"1/4"`, `"3/16"`, `"8d"` (dotted), `"8t"` (triplet), or a number n for 1/n. It wins over `delaytime`.
- `formantshift` (`fshift`) moves a sample's pitch by up to 12 semitones either way and keeps its formants and its length (pitch-synchronous overlap-add), so a vocal chop changes key without turning into a chipmunk. `note` and `speed` still varispeed on top.
- `vlayers(1)` lets velocity pick the recorded layer of `grand`, `grand_pedal`, `guitar_clean`, `bass_finger` and `bass_upright` (3 layers each, the guitar and basses with 2 takes that rotate), each layer levelled to the middle one so the level still follows `gain` x `velocity`.
- New CC0 sounds from Virtuosity Drums and VCSL: `conga`, `conga_mute`, `tumba`, `bongo_hi`, `bongo_lo`, `agogo`, `agogo_lo`, `claves`, `cowbell`, `guiro`, `triangle`, `woodblock`, `cajon`, `shaker_small` (velocity layers and round robins, laid out as the `kit_*` sounds), `kalimba`, `sax_tenor`, `sax_tenor_stac`, `sax_tenor_vib`, `recorder_alto`, `recorder_alto_vib`, `recorder_alto_stac`, `ocarina`, `ocarina_stac`, `epiano_fm`; `ukulele` from a CC0 Freesound pack, each file with its own credit; `vox_house` (110 files from the Producer Space CC0 library: sung phrases and chops in six stated keys, Spanish tags, vocal percussion) with its banks `vox_house_e`, `vox_house_fsm`, `vox_house_abm`, `vox_house_fm`, `vox_house_em`, `vox_house_cm`, `vox_house_es`, `vox_house_perc`.
- `tambourine` gains n 7-16 (ten close shakes); its earlier files keep their `n`.
- The sound set version moves to `a65ce208d9a6`, which must be uploaded to the sound host before a render can fetch it.

Pieces that use none of the new controls or sounds render bit-identically to before.
