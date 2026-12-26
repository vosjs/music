# @vosjs/music

## 0.32.1

### Patch Changes

- 24e8bdf: `sounds fetch --help`, the command's own help and the README say the sound set is about 2.6 GB, the size the fetch itself prints. They said 1.1 GB, which the set outgrew. The package's homepage is `vos.so/music/create`.

## 0.32.0

### Minor Changes

- 239ea16: A spoken voice: `vox_spoken` holds 69 CC0 clips by `n`, a deadpan low female voice saying fashion and film lines, single words and a few whispers.

## 0.31.0

### Minor Changes

- bd0ad79: Electric and nylon guitar. Four new CC0 sounds: `guitar_electric` (the raw pickup signal, two touches, three takes), `guitar_palm` (palm mutes), `guitar_harmonic` (natural harmonics) and `guitar_nylon`. Eight more: `guitar_steel` (steel-string acoustic), `guitar_twang` (hollow-body) with its hammer-ons `guitar_legato`, `guitar_banjo`, `guitar_slide` (slides and pick scrapes), and the basses `bass_electric`, `bass_pick` and `bass_vintage`. A guitar amplifier and speaker for a bus: `mix(2, { guitaramp: 'clean' | 'crunch' | 'lead', cab: 'open' | 'closed' | 'vintage' })` with `ampgain`, `ampbass`, `ampmid`, `amptreble` and `ampout`. A render whose page the browser drops is run again instead of ending the whole job, which stopped long stem renders.

## 0.30.1

### Patch Changes

- 8936bc5: A piece played live no longer goes silent while its place moves on. A render made ahead of the clock is heard only once enough of it is in hand, and hands back to voices before it runs out; it now runs up to half a minute ahead. Where voices miss nearly every buffer, the player holds its place, renders, and goes on from there.

## 0.30.0

### Minor Changes

- 193a465: The note checks ask what leads into each block of a piece that names its sections. The new row, "ways into a block", reads four things from the notes: a part heard only in the bars before a block's line (a pickup, when it then plays on), a hit on the line alone, a part that rests before the line, and a fill. It names each line nothing leads into. A seat is read as one voice, a section shorter than a phrase is not asked, and a sweep of level or filter alone is not read. The composing skill plans a piece's form as its `sections()` line and writes what leads into each seam.

## 0.29.0

### Minor Changes

- 972c7f1: A piece can name its sections: `sections('intro 16 | drop 32 | break 16 | drop 32 | outro 8')`, each a name and a length in bars. It is a label and changes no note. A section is read in blocks of 16 bars and phrases of 4 (`{ block, phrase }` sets another unit). The names are in the piece's facts and in the map a page draws (`view.layout`), with `placeOf` and `placeWords` to say where a bar stands ("drop 1, block 2, bar 7"). The note checks gain three rows for a piece that names its sections: the plan read back with any bar that sounds outside it, and whether each block turns and closes on bars that differ from the phrase before.
- 6017ec8: The true peak a render reports, and the ceiling its limiter holds, are read with the interpolator BS.1770-4 describes. The meter before it drew a cubic through four samples and read a bright master up to 0.7 dB low, so `ceiling: -2` could play at -1.3 dBTP. Loud pieces come out a few hundredths of a dB different; the live player's limiter follows the file's as before.

### Patch Changes

- 5da8259: A piece that places one-off notes on a slow cycle (`note('c2').slow(96).late(24)`) is read much faster: a control on a long note no longer costs the square of the note's length. A 91-bar song of such cues went from 9.2 s to 1.1 s for its first 100 seconds. What plays is unchanged.

## 0.28.0

### Minor Changes

- 9152adb: A host can give one bar of a seat to another member and hear it, without changing the piece's code: `planLive(code, { recast: [{ seat: 'bass', bar: 6, who: ['turn'] }] })` reads the piece as it would be with that bar written into its `cast()` plan. The bar is that one bar of the piece (not every round of the plan), `who` may name two members or nobody, and the rows are the piece's own, so a player takes the plan over with `swap()`. A member or a seat the piece does not have stops the reading with a sentence that names it.

## 0.27.0

### Minor Changes

- c7214ea: A render carries less finished work: its voices are built a quarter of a second at a time and let go a tenth of a second after they end. A piece with many overlapping notes renders in 70 to 85 percent of the time it took; a sparse one takes as long as before. The goldens hold.
- 8082282: A piece played live keeps its notes in time in a tab nobody is looking at. A browser runs a hidden page's timers once a second, and the player built its notes a fifth of a second ahead on such a timer, so most of them were late or dropped. The audio thread now tells the player when to build. When the page's thread is held up, the player builds further ahead until it is on time again. A round of a loop that has finished is let go once it is silent, instead of always after twelve seconds.
- f169d27: A live piece that is too heavy to be made in time is rendered ahead of the clock and played from memory. `playLive` turns to it by itself once the browser has dropped sound (`ahead: 'auto'`, the default), from the start with `ahead: true`, and never with `ahead: false`; `player.ahead` says which is heard. A short stretch that goes round is rendered once. A change by hand goes back to voices made live, and is heard within a fifth of a second or so while a render plays.

### Patch Changes

- c7214ea: A `mix` level that moves on a bus's `wet` or `dry` is heard when that path is first used later in the piece. It was ignored when the bus's first reverb came after the first second.

## 0.26.0

### Minor Changes

- f48249d: The seat a piece declares with `cast()` is read by the note checks and the map. `notes-check` prints who is heard in each bar of each seat (`who plays: bass: (call growl call noise call growl turn*2) x4`), says when one member keeps a seat for more than eight bars or is never heard, and takes the members of a seat named `bass` or `lead` as one line, so a bass made of noise is no longer counted as a drum, in the stems by group as well. A row of the map carries `seat`, its name and the members the row plays, and `evaluate(code).seats(seconds)` gives the same facts to a program. No event and no render changes.

## 0.25.0

### Minor Changes

- 20e070d: `instrument('wide-pad', notes, { orbit: 5 })` plays a slow, wide supersaw pad in a long hall for a breakdown or an intro, picked blind over the composing guide's bed in the breakdown of a track.

## 0.24.0

### Minor Changes

- 9ebb749: A piece can say who plays each bar of a job that several parts share. `cast('bass', { call, growl, turn }, 'call growl call turn')` returns each member heard only in the bars the plan names it, so a family of bass sounds that take turns is one line to write and one word to change, where it was a row of digits for every member. `name*3` holds bars, `~` is a bar nobody holds, `a+b` is a shared bar, and a name that is not a member stops the piece and says which bar.

## 0.23.0

### Minor Changes

- 905b046: `instrument('brass-stab', notes, { orbit: 5 })` plays recorded short trumpets, trombones and a baritone sax with a quiet synth edge, picked blind over the composing guide's synth brass.

## 0.22.0

### Minor Changes

- ebda075: `vos-music levels <out.wav>` prints the level of a render over time as rows of text: the mix and, when it was rendered with stems, each stem, one character a stretch of time, on one scale, under a ruler of the piece's bars. It reads the files a render wrote and renders nothing. `--from` and `--to` show a stretch (a shorter one is drawn finer), `--marks` puts a `|` at a moment in seconds, and `--json` gives every column in dBFS. It is for a reader that cannot hear: when each part sounds, how loud it is beside the others, and the shape of a moment such as a swell or a tail. `levelsOf` and `formatLevels` are exported from `@vosjs/music/checks`.
- ebda075: A render says when a reverse swell does not rise, and when a bus clipper has no ceiling of its own. A swell is the first seconds of its note played backwards, so on a held note, or a sound that comes up slowly, it starts loud and falls into its target. Each swell is now measured as it is rendered, and one that rises by less than 3 dB is named by where it lands: `advice: swell into 11.21 s: falls 12.1 dB`. A bus clipper driven by `clipdb` with no `clipceil` is named as well: its ceiling is then 0 dBFS, and on a bus that peaks under the knee `clipdb` clips nothing and is only gain. `check` shows the same rows, the clipper's with `--no-render` too. Advice changes neither the audio nor the exit code; a render's result carries it as `advice`.
- ebda075: Stems render as many at once as the machine has cores for. A stem is one more render of the whole piece, and four ran at a time whatever the machine: a piece of sixteen parts took 40 s to cut by part on an 18-core machine, and takes 19 s now. The number is the cores less two, at least 4 and at most 16; `render --jobs <n>` sets it, and `renderStems` takes it as `concurrency`. How many run at once changes how long the stems take and nothing in them: the samples are the same. `check` and `clarity-check`, which render five side by side, now run all five at once.

### Patch Changes

- ebda075: The composing guide says what each command costs and which is the cheapest that answers a question, so a round that changes one setting no longer pays for stems and the whole check. It teaches `vos-music levels` as the way to look at a render, and it carries three measured rules: a reverse swell wants a short note with a tail, a bus clipper wants `clipceil` at the bus's own peaks, and a synthesized drum that must hit the same every time wants `analog(0)` (pinning the phase alone leaves about 1 dB between hits).

## 0.21.1

### Patch Changes

- be9bd21: A reverse swell is drawn where it is heard. A note with `swell` plays for the swell's length and ends where the note is written, but a piece's map (`buildView`, which `planLive` hands a page) and its sounding events (`soundingEvents`, a render's `events.json`) placed it at the note's own start and length, so a swell into bar 5 was drawn in bar 5, after it had sounded. Both now give the seconds it sounds in. The rule is one module, `pattern/swell.ts`, which the engine that plays a swell reads too.

## 0.21.0

### Minor Changes

- b930e67: A live player gives a row a level and can cut a changed row over at once. `player.setLevels({ row: gain })` is a level on voices that are already sounding, so it is heard as it is set, with no new pass. `player.swap(plan, { cut: [rows] })` shuts what those rows are sounding where the new plan takes over and picks their held notes up part way through, so a row whose sound or notes changed is heard changed on the next stretch and not at its next note; rows that are not named ring out as before.

## 0.20.0

### Minor Changes

- e953fee: `instrument('glass-keys', notes, { orbit: 5 })` plays a finished sound by name: its layers, the chain of its bus, and its share of one plate, one hall and an echo. Six are in: `round-bass`, `warm-strings`, `glass-keys`, `chord-stab`, `pluck` and `lead`, each picked blind over the patch the composing guide had for the same job. `mix()` on its bus changes any of its settings.

### Patch Changes

- 66a5ed8: `vos-music match` finds a patch it used to miss: a search that ends on nothing close starts again, up to three searches in all, fitting the plain tone before any part is added to it, and keeps the nearest. When it still finds none it says that no match was found and how to look again, where it said the sound was out of reach.

## 0.19.0

### Minor Changes

- db1e836: `vos-music match <recording> <out.js> --notes "c3 eb3 g3"` finds the nearest patch the engine can play to a recorded sound and writes it as a piece: a synth voice, FM, or a wavetable read out of the recording. It says how far off the patch is, judged on notes the search never heard when `--check` hands it some, and exits 1 when nothing it can play is near. `--compare` writes the recording and the match side by side. `matchSound` in `@vosjs/music/match` does the same from code.

## 0.18.0

### Minor Changes

- 27126ad: A piece played live (`playLive`) from a place inside a held note plays that note from there. A pad, a held chord or a riser that began before the place was silent until its next note: the player now picks it up part way through, with its envelope, its filter, its slides and its place in a recording where they would have been. In a loop, a note held past the loop's end is let go there.

  A row of the map says when it dips in time with others: `dips: { with, db }` names the rows it gives way to (the drums that sound, where the trigger is a silent copy of them).

## 0.17.0

### Minor Changes

- d891874: `buildLive(plan, { rows: false })` builds the mix alone: the render a file gets, with no row rendered beside it, which is about twice as quick on a piece of sixteen rows. Its stretches are handed over once the render is done, in the same order and lengths, with no rows, and `onProgress` says how far the render has got meanwhile. `renderEngine` takes the same `onProgress` for a render that is not split.

## 0.16.1

### Patch Changes

- 8240d3e: A piece played live goes on after its page's thread was held. A note whose time had passed when its stretch was built could have two steps of its envelope land on one instant, which a browser refuses, and the pass then built nothing more until it ended: the piece fell silent. Such a note is now played whole from just ahead of the clock, one that would already be over is left out, and a voice that cannot be built is one voice lost.

## 0.16.0

### Minor Changes

- 485649f: A piece played live is held under its ceiling by the limiter its file gets: the same look-ahead, inter-sample peaks and release, with the piece's own `master({ ceiling, limitrelease })`. It is on unless `playLive(plan, { limit: false })`, passes the sound on 3 ms late, and leaves sound under the ceiling as it was. `trim` and `player.setTrim(db)` set the level before it, so the `trimDb` that `finishMaster` answers plays the piece at that file's level. Two players can also share one `AudioContext`. Renders are unchanged.

## 0.15.0

### Minor Changes

- 26177d1: Several buses can share one reverb and one echo. `mix(1, { send: { 9: 0.3 } })` feeds what leaves bus 1 to bus 9 too, and `mix(9, { room: 1, roomsize: 3 })` or `mix(8, { delay: 1, delaysync: '3/16' })` makes that bus the return, with the settings a note's `room` and `delay` take. A send can be automated, a return can be filtered, compressed, ducked and sent on, and a part that ducks keeps the tail it already sent. A piece that sends nothing renders as before, bit for bit.

## 0.14.0

### Minor Changes

- b48890f: `master({ loudness: -14 })` is the loudness of the finished file. It is met after the limiter, to within 0.05 LU, where `lufs` is met before it and a limited file lands under its target. A level the piece cannot reach is said by the render, with where the file is and what to change. `lufs` is as it was, and a piece without `loudness` renders as before, bit for bit.

## 0.13.0

### Minor Changes

- 18484ed: A piece can be built in the page that shows it. `@vosjs/music/live` plans a piece from its code (`planLive`: its length, its rows, a lane of notes or hits a row) and builds it there (`buildLive`): one pass of the engine gives the whole mix and every row alone, handed over stretch by stretch while it renders, with the sound files fetched from the published set. The mix is the audio `vos-music render` gives before the end of the master chain.

  `renderEvents` takes `split` (the stem each event belongs to) and answers every stem beside the mix from that one pass, where a stem render took a pass a stem. `@vosjs/music/view` holds the rows and lanes of a piece (`buildView`), which the studio draws from.

- 18484ed: A piece can be played as it is read. `playLive(plan)` (from `@vosjs/music/live`) runs the engine's own pass in a running AudioContext, building its voices a stretch ahead of the clock, so a piece sounds a moment after it is planned; `swap(plan)` takes a changed piece over on the next stretch boundary while what was sounding rings out, and `loop` brings a piece round. The supersaw's notes can be played by a compiled voice (one WebAssembly worklet node for a stretch of a bus, `compiled: true` on a render, on by default in a player), which is what lets a full piece keep up with the clock; a render is unchanged unless it asks for it.

## 0.12.0

### Minor Changes

- 5355ca7: A drum bus, on `mix()` and `master()`: drive in three curves (`drumbus`, `drumtype`), a fast compressor beside the drums (`drumcomp`), grit above 500 Hz (`drumcrunch`), damping (`drumdamp`), more or less of each onset and of what follows it (`drumpunch`, `drumbody`), a tuned low ring (`drumboom`, `drumboomhz`, `drumboomdecay`) and a blend with the dry drums (`drummix`). A piece that sets none of them renders as before, bit for bit.

## 0.11.0

### Minor Changes

- c76f023: A render runs in the Chromium that `npx playwright install chromium` downloads, and in the installed Google Chrome only where that build is missing (it says so). Rendering in your own Chrome meant a Mac could send it the links you open from other apps, where a headless browser shows none of them. `VOS_MUSIC_BROWSER=chrome` still asks for Chrome, and `--pinned` still refuses anything but Chromium.
- 4a5cb1a: A setting that does nothing is now said. A key `mix()` or `master()` does not have, and a filter slope other than 12 or 24, are listed under "settings with no effect" and the render exits 1; the audio is written and is the same as before. `line()` stops on a note it cannot read, a double-quoted one included, which used to play the hit twice. `wtframes` and `wtwaves` play a single frame, which used to be ignored for the default wave. A sound file that did not load is named, with the reason when it is an AIFF.

## 0.10.1

### Patch Changes

- fd77b1c: Long pieces that use the analog filters (`ftype`) or the worklet synths render in time proportional to their length. Finished voices kept their worklet nodes wired in, Chrome went on visiting them, and the render time grew with the square of the length: a 138 s piece with chord stabs through the ladder filter was not done after 25 minutes and now takes under two. The sound is unchanged, bit for bit.

## 0.10.0

### Minor Changes

- e7237ea: Wide saw stacks can be balanced and can open up inside a note. `sawpan("even")` gives `supersaw` and `jpsaw` the same level left and right; without it a stack leans to the right as before. `detuneamt` scales the detune and accepts `ramp()` and `.cont()`, so a held chord can go from narrow to wide.

## 0.9.1

### Patch Changes

- 892f5f1: Preserve fractional render durations in provenance so the seconds match the facts and events files exactly.

## 0.9.0

### Minor Changes

- e45a373: Add opt-in slurs for mono sample parts. Use `.mono(1).slur(0.03)` to crossfade touching notes into their own recordings and preserve per-note expression.
- e45a373: Allow independent control over velocity shortening with velgate. Set velgate(0) to preserve the written duration and decay of soft notes while using veltone.

### Patch Changes

- e45a373: Report the timing and velocity after groove processing in render event exports, using the render seed for repeatable timing offsets.

## 0.8.0

### Minor Changes

- 0a08320: Set the high-pass and low-pass biquad slopes independently on a voice with `.hpslope(24)` and `.lpslope(12)`. Each omitted slope follows `ftype`. Band-pass and registered filter models keep their existing behavior.

## 0.7.0

### Minor Changes

- 9d21432: A funk kit: pitch moves on a note, an envelope filter and wah pedal, a rotary speaker, a vocoder, groove templates, the alto sax and the finger bass in full, and CC0 saxophones, brass, organ, shouts, a ghost-note snare and hi-hat, funk bass and guitar articulations and real-kit breakbeats.

  - `scoop` bends a note up into its pitch, `fall` and `doit` drop or raise it off its end while it fades (semitones; `scooptime`, `falltime`, `doittime`). On a one-shot sample the fall finishes inside the file.
  - `autowah` (an envelope filter: the centre follows the part's level) and `wah` (a pedal position, 0 heel to 1 toe), with `wahq`, `wahlo`, `wahhi`, `wahattack`, `wahrelease`, `wahsens`, `wahtype` (`bp` or `lp`) and `wahmix`, per note or as `mix()` keys.
  - `rotary` runs the part or a bus through a rotary speaker (horn and drum rotors behind a crossover, Doppler and level swing, two mics); `rotaryspeed` 0 / `slow` to 1 / `fast` ramps the rotors with their own inertia; `rotaryramp` scales it.
  - `vocoder` vocodes a note by a sample (`vocoder("vox_funk:3")`) or a bus by another bus (`mix(2, { vocoder: 3 })`); `vocbands`, `vocmix`, `vocsib`. The sample is credited and held to the sound set like any played sample.
  - `groove` places each note by its 16th step: `"mpc16:S"` and `"mpc8:S"` swing, or a table of offsets; `groovevel` scales velocity per step; `grooveamt`, `groovesteps`, and `groovehuman` (a seeded timing scatter in ms, the same every render).
  - `sax_alto` with `vlayers(1)` plays its whole recording: every semitone C#3 to G#5, piano and forte x 2 takes. Without `vlayers` it plays the same files as before.
  - `bass_finger` with `vlayers(2)` plays its whole recording: 4 layers x 4 takes; `vlayers(1)` and none play as before.
  - New CC0 sounds: `sax_bari_stac`, `sax_bari_sub`, `sax_bari_growl` (Bear Sax); `trumpet_stac`, `trombone_buzz`, `brass_fall_section` (VSCO-2-CE); `brass_fall_pop` (Freesound, each file credited); `organ_rock` (FreePats, its rotary recorded in); `vox_funk` (43 shouts and grunts from the Producer Space CC0 library, each file credited); `snare_vd` (9 velocity layers down to a ghost note), `snare_vd_rim`, `snare_vd_rimshot`, `snare_vd_flam`, `snare_vd_buzz`, `snare_vd_drag`, `hat_vd`, `hat_vd_half`, `hat_vd_34`, `hat_vd_open` (Virtuosity Drums); `bass_finger_stac`, `bass_scrape` (Growlybass); `bass_stac`, `bass_ghost` (Black And Blue Basses); `guitar_scratch` (Black And Green Guitars); `guitar_mute_strat` (Freesound, each file credited); `break_funk` (four 2-bar breaks at 100 BPM) and `break_funk_cut` (their 16th slices).
  - The sound set version moves to `4892d6dc5733`, which must be uploaded to the sound host before a render can fetch it.

  Pieces that use none of the new controls or sounds render bit-identically to before.

### Patch Changes

- 9d21432: 29 sample files that sat 15 to 58 cents off their note are retuned to it, and a finger-bass staccato file that played about G#2 in the F#2 slot is replaced by a sibling take: the four loudest finger-bass takes on E1, the kalimba's F#4, G3 and G#4, the ocarina's G#6, A6 and B6, the baritone sax growls on F#3, G#3 and A3 and staccatos on G#2, A2 and D#3, nine loud steel pan takes, one bass staccato, one trombone and one trumpet staccato. Each plays a new file in the same slot, so sample indices and round robins are as they were.

## 0.6.0

### Minor Changes

- 90fdc02: A tropical kit: hand percussion, a kalimba, a steel pan, winds, an FM electric piano, a ukulele and house vocals, a pump with a hold and a release curve, a tempo-synced delay, a formant-preserving pitch shift for samples, and the velocity layers of the sampled piano, guitar and basses.

  - `duckhold` holds a duck at its floor before it comes back (a number is a share of a beat, `"30ms"` milliseconds) and `duckcurve` picks the release: `exp` (the law so far), `lin` or `log`. A duck that lands while another recovers starts from where the gain stands.
  - `delaysync` sets the delay time as a note value at the tempo: `"1/4"`, `"3/16"`, `"8d"` (dotted), `"8t"` (triplet), or a number n for 1/n. It wins over `delaytime`.
  - `formantshift` (`fshift`) moves a sample's pitch by up to 12 semitones either way and keeps its formants and its length (pitch-synchronous overlap-add), so a vocal chop changes key without turning into a chipmunk. `note` and `speed` still varispeed on top.
  - `vlayers(1)` lets velocity pick the recorded layer of `grand`, `grand_pedal`, `guitar_clean`, `bass_finger` and `bass_upright` (3 layers each, the guitar and basses with 2 takes that rotate), each layer levelled to the middle one so the level still follows `gain` x `velocity`.
  - New CC0 sounds from Virtuosity Drums and VCSL: `conga`, `conga_mute`, `tumba`, `bongo_hi`, `bongo_lo`, `agogo`, `agogo_lo`, `claves`, `cowbell`, `guiro`, `triangle`, `woodblock`, `cajon`, `shaker_small` (velocity layers and round robins, laid out as the `kit_*` sounds), `kalimba`, `sax_tenor`, `sax_tenor_stac`, `sax_tenor_vib`, `recorder_alto`, `recorder_alto_vib`, `recorder_alto_stac`, `ocarina`, `ocarina_stac`, `epiano_fm`; `ukulele` from a CC0 Freesound pack, each file with its own credit; `vox_house` (110 files from the Producer Space CC0 library: sung phrases and chops in six stated keys, Spanish tags, vocal percussion) with its banks `vox_house_e`, `vox_house_fsm`, `vox_house_abm`, `vox_house_fm`, `vox_house_em`, `vox_house_cm`, `vox_house_es`, `vox_house_perc`.
  - `steelpan`: a tenor steel pan in C, C4-B5, 3 velocity layers x 2 takes, from jlearman.SteelDrum under the Unlicense, each file with its own credit.
  - The `cc0` sound set now holds sounds under CC0 1.0 or the Unlicense, a public-domain dedication that asks for as little; CC BY and every other licence are still refused. The provenance lists each file with its own licence ("Unlicense" for the steel pan), neither licence adds a credit line, and a render held to `cc0` can still be released as CC0. Pitched sounds that credit each file now give the played file's credit.
  - `tambourine` gains n 7-16 (ten close shakes); its earlier files keep their `n`.
  - The sound set version moves to `24941366afb3`, which must be uploaded to the sound host before a render can fetch it.

  Pieces that use none of the new controls or sounds render bit-identically to before.

### Patch Changes

- 90fdc02: Render and check report when a direct file selection wraps around a sample bank. The warning names the selected file and its index. Existing patterns keep their sound.

## 0.5.1

### Patch Changes

- 804d577: A stems render no longer stops at a note written as a number in text. `render --stems groups` refused a piece that holds one, a fraction included (`note("34.80")`, a sample pitched between two semitones), with "not a note name", though the same piece rendered without stems. The notes check reads such a note as its number too.

## 0.5.0

### Minor Changes

- b564562: A trailer orchestra: string sections and articulations, low brass, rolls, more hits, a per-note section stacker and recorded halls for the reverb.

  - `section(n)` plays one note as n players: copies apart in pitch (`secspread`, cents), time (`sectime`, ms) and place (`secpan`, a power-keeping balance), each at 1/sqrt(n) of the level. A sampled sound gives each copy its next round robin; a synth plays each as its own voice. The offsets come from the note and the render's seed, so a section renders the same every time, and `section(1)` is the note itself.
  - `roomtype("ir")` with `roomir(name)` puts a recorded impulse response in a note's reverb: `karlskirche`, `notredame` or `standrews` (the sounds `ir_karlskirche`, `ir_notredame`, `ir_standrews`, CC0 from Freesound). A mono recording is made stereo by fixed allpasses, the level matches the made reverb of the same length, `roomsize` cuts it shorter, and the file is listed, credited and held to the sound set like any sound.
  - New CC0 sounds from VSCO-2-CE and VCSL: `strings_spic`, `strings_pizz`, `strings_trem`, `strings_sus` and their sections (`violins_*`, `violas_*`, `celli_*`, `basses_*` for spic, pizz and trem; `violins_sus`, `violas_sus`, `celli_sus`), `trombone`, `trombone_short`, `brass_fall`, `tuba`, `tuba_stac`, `trumpet`, `horn_stac`, `timpani_roll`, `cymbal_roll`, `bassdrum_cresc`.
  - `impact` gains n 4-29 (layered hits, and 18 CC0 hits from a Freesound pack, each with its own credit), `taiko_ens` n 8-15, `gong` n 7-15 (a VSCO gong pp to fff and a roll). Their earlier files keep their `n`.
  - The sound set version moves to `29dbd7da2c84`, which must be uploaded to the sound host before a render can fetch it.

  Pieces that use none of the new controls or sounds render bit-identically to before.

## 0.4.0

### Minor Changes

- 73aa6ab: The reference cards and their commands are gone. The `cards` command and the `reference` command (which downloaded a card's track, into the folder its environment variable named) no longer exist, the package no longer ships `reference/cards/`, and the `@vosjs/music/reference` and `@vosjs/music/reference/cards/*` exports are removed. `check` no longer lays a piece beside a card (its card flag and `--all` are gone), nor does `arrangement-check` (its card flag and `--exact-card` are gone). `@vosjs/music/checks` no longer exports `compareToReference`, `summarizeMeasures` or the `ReferenceCard`, `CompareOptions` and `MeasureSummary` types.

  Nothing replaces them. `check` and `arrangement-check` still lay a piece beside the same targets and ranges as before, with the same rows and numbers: those were never read from the cards.

## 0.3.0

### Minor Changes

- 4771318: The engine gets the dubstep tools, renders the same to the bit every time, and plays 53 CC0 vocal one-shots.

  - New controls, per note and (where it makes sense) on a bus or the master: `ott` (3-band upward and downward compression), `clipper` (4x oversampled soft or hard clipping), `formant` / `formantseq` (a vowel morph) and `syllable`, a per-note tempo-synced LFO (`lfosync` with `lfolpf`, `lfofm`, `lfofb`, `lfoformant`, `lfogain`, `lfopitch`), FM index lanes and operator feedback (`fmfb`, `fmos`, an oversampled FM worklet), `comb`, `flanger`, a multi-stage phaser (`phaserstages`, `phaserfb`), `monobelow` and `widthabove`, a transient shaper (`tattack`, `tsustain`), a waveshaper menu (`wshape`), `autosub`, and `stretch` (time-stretch without a pitch change).
  - Two new sources: `s("voice")`, a sung voice with breath, vibrato, scoops, falls and consonants, and `s("wt")`, a band-limited wavetable oscillator.
  - Ducking takes one setting per target (`duck("2:3").duckdb("30:3").duckattack("0.1:0.12")`; a colon list now reaches the engine as a list), several parts may duck the same bus, and `duckmode("low")` ducks only the band below `duckfreq`.
  - Resampling: `bounce(name, pattern, { bars, root, tail, fx })` renders a pattern before the piece and plays it by name like a sample; `.slice(n, indices)` re-sequences any sample. A render held to a sound set holds what a heard bounce plays too.
  - A render is bit-identical from run to run and from one browser launch to the next (`installDeterministicSumming()`, installed in the render page). `vos-music render --determinism` renders twice in separate launches and refuses (exit 3) when the two differ by more than -120 dBFS.
  - New sounds `vox_cc0`, `vox_cc0_f`, `vox_cc0_m`, `vox_cc0_breath`: 53 dry CC0 vocal one-shots (sung ad-libs, shouts and tags, breaths), each file with its own credit in the provenance. The sound set version moves to `cba7f236d872`.

  Pieces that use none of the new controls sound as before.

## 0.2.2

### Patch Changes

- d1061fe: A render writes the piece's notes as data: beside `out.wav`, `out.wav.events.json` holds the layers of the piece from the drums to the lead (each with its role and the sounds it plays) and every note and hit as `[start, length, layer, pitch, level]`, with the times in seconds and the pitch a MIDI number (null on drums and effects). It is what a picture of the piece is drawn from, a piano roll or a visual that follows the playhead. Like the facts, it is read from the piece's events and is not written for a bar range. In code, `soundingEvents(code, seconds)` returns the same data.

## 0.2.1

### Patch Changes

- 657ea82: `render` takes a bar range: `vos-music render piece.js bars.wav --bars 9..12` renders only those bars of the piece (counted from 1, both included; `--bars 9` is one bar), and `--times 4` plays them that many times end to end. The piece is still played from its start, so the bars hold what they hold in the piece (what rings into them, the mix as it stands there); the loudness, trim and limiter are the excerpt's own, `--stems` cuts the stems with it, and the provenance says which stretch it is (`excerpt`). No facts file is written for an excerpt. In code, `renderPiece` and `renderStems` take `excerpt: { from, times }`, and `barSpan(code, first, last)` gives a bar range in seconds.

## 0.2.0

### Minor Changes

- 57cca53: `vos-music tempo <cues> --bpm <low>-<high>` (and `fitTempo`) answers the tempos at which moments in seconds fall on bar lines, for music written to a film's cuts. A render writes `<out.wav>.facts.json` beside the audio: the piece's tempo, the length of its bars and beats, the bar lines where parts come in and go out, and how it ends, read from its events (`pieceFacts` in `@vosjs/music/checks`). `@vosjs/music/cli` exports the command line, so another one can host these commands under its own name.

## 0.1.0

### Minor Changes

- a3e5561: The first release. `@vosjs/music` is music written as code: a piece is a small JavaScript file in a Tidal-style notation, which the package evaluates to a list of events and renders offline, through Web Audio in a headless browser, into a mastered WAV with a record of every sound it played. It installs a `vos-music` command beside the library: `render`, `check`, `cards`, `sounds fetch` and `sounds verify`, and the notes, arrangement and clarity checks.
- 0128e24: `pieceForm(code)` reads a piece's length from its own events: the number of bars after which every part comes round. `renderStems` takes `onRender(done, total)`, called as each of its renders ends.
