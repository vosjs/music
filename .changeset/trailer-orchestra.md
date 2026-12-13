---
'@vosjs/music': minor
---

A trailer orchestra: string sections and articulations, low brass, rolls, more hits, a per-note section stacker and recorded halls for the reverb.

- `section(n)` plays one note as n players: copies apart in pitch (`secspread`, cents), time (`sectime`, ms) and place (`secpan`, a power-keeping balance), each at 1/sqrt(n) of the level. A sampled sound gives each copy its next round robin; a synth plays each as its own voice. The offsets come from the note and the render's seed, so a section renders the same every time, and `section(1)` is the note itself.
- `roomtype("ir")` with `roomir(name)` puts a recorded impulse response in a note's reverb: `karlskirche`, `notredame` or `standrews` (the sounds `ir_karlskirche`, `ir_notredame`, `ir_standrews`, CC0 from Freesound). A mono recording is made stereo by fixed allpasses, the level matches the made reverb of the same length, `roomsize` cuts it shorter, and the file is listed, credited and held to the sound set like any sound.
- New CC0 sounds from VSCO-2-CE and VCSL: `strings_spic`, `strings_pizz`, `strings_trem`, `strings_sus` and their sections (`violins_*`, `violas_*`, `celli_*`, `basses_*` for spic, pizz and trem; `violins_sus`, `violas_sus`, `celli_sus`), `trombone`, `trombone_short`, `brass_fall`, `tuba`, `tuba_stac`, `trumpet`, `horn_stac`, `timpani_roll`, `cymbal_roll`, `bassdrum_cresc`.
- `impact` gains n 4-29 (layered hits, and 18 CC0 hits from a Freesound pack, each with its own credit), `taiko_ens` n 8-15, `gong` n 7-15 (a VSCO gong pp to fff and a roll). Their earlier files keep their `n`.
- The sound set version moves to `29dbd7da2c84`, which must be uploaded to the sound host before a render can fetch it.

Pieces that use none of the new controls or sounds render bit-identically to before.
