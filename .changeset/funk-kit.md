---
'@vosjs/music': minor
---

A funk kit: pitch moves on a note, an envelope filter and wah pedal, a rotary speaker, a vocoder, groove templates, the alto sax and the finger bass in full, and CC0 saxophones, brass, organ, shouts, a ghost-note snare and hi-hat, funk bass and guitar articulations and real-kit breakbeats.

- `scoop` bends a note up into its pitch, `fall` and `doit` drop or raise it off its end while it fades (semitones; `scooptime`, `falltime`, `doittime`). On a one-shot sample the fall finishes inside the file.
- `autowah` (an envelope filter: the centre follows the part's level) and `wah` (a pedal position, 0 heel to 1 toe), with `wahq`, `wahlo`, `wahhi`, `wahattack`, `wahrelease`, `wahsens`, `wahtype` (`bp` or `lp`) and `wahmix`, per note or as `mix()` keys.
- `rotary` runs the part or a bus through a rotary speaker (horn and drum rotors behind a crossover, Doppler and level swing, two mics); `rotaryspeed` 0 / `slow` to 1 / `fast` ramps the rotors with their own inertia; `rotaryramp` scales it.
- `vocoder` vocodes a note by a sample (`vocoder("vox_funk:3")`) or a bus by another bus (`mix(2, { vocoder: 3 })`); `vocbands`, `vocmix`, `vocsib`. The sample is credited and held to the sound set like any played sample.
- `groove` places each note by its 16th step: `"mpc16:S"` and `"mpc8:S"` swing, or a table of offsets; `groovevel` scales velocity per step; `grooveamt`, `groovesteps`, and `groovehuman` (a seeded timing scatter in ms, the same every render).
- `sax_alto` with `vlayers(1)` plays its whole recording: every semitone C#3 to G#5, piano and forte x 2 takes. Without `vlayers` it plays the same files as before.
- `bass_finger` with `vlayers(2)` plays its whole recording: 4 layers x 4 takes; `vlayers(1)` and none play as before.
- New CC0 sounds: `sax_bari_stac`, `sax_bari_sub`, `sax_bari_growl` (Bear Sax); `trumpet_stac`, `trombone_buzz`, `brass_fall_section` (VSCO-2-CE); `brass_fall_pop` (Freesound, each file credited); `organ_rock` (FreePats, its rotary recorded in); `vox_funk` (43 shouts and grunts from the Producer Space CC0 library, each file credited); `snare_vd` (9 velocity layers down to a ghost note), `snare_vd_rim`, `snare_vd_rimshot`, `snare_vd_flam`, `snare_vd_buzz`, `snare_vd_drag`, `hat_vd`, `hat_vd_half`, `hat_vd_34`, `hat_vd_open` (Virtuosity Drums); `bass_finger_stac`, `bass_scrape` (Growlybass); `bass_stac`, `bass_ghost` (Black And Blue Basses); `guitar_scratch` (Black And Green Guitars); `guitar_mute_strat` (Freesound, each file credited); `break_funk` (four 2-bar breaks at 100 BPM) and `break_funk_cut` (their 16th slices).
- The sound set version moves to `b713e6521d65`, which must be uploaded to the sound host before a render can fetch it.

Pieces that use none of the new controls or sounds render bit-identically to before.
