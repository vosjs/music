# Garage and drum and bass: future garage, UK garage (2-step), liquid drum and bass

Broken-beat genres: the kick plays twice a bar, not four times, and the snare holds 2 and 4.
A piece here reads as made by a person when the drums shuffle as one kit around a straight kick and backbeat, and the cue is carried by one short figure (a chopped voice, a riff, a piano phrase) that repeats and builds, not by a chord in every bar.

## At a glance

Bars for 30 / 45 / 60 s name the bar whose downbeat is the final hit, with about 2 to 3 s left for it to ring.

| Genre | Tempo | Bar; bars for 30 / 45 / 60 s | Swing | Kit | Bass | Harmony | Hook |
|---|---|---|---|---|---|---|---|
| Future garage | 130 to 138 | 1.78 s at 135; 16 / 25 / 33 | hats, rims, ghost snares and the hook, `swingBy(0.2, 8)` to `swingBy(0.28, 8)`; kick and backbeat straight | `.bank("RolandTR909")` kick in layers, snare plus clap, rim from `.bank("RolandTR808")` | sine sub on the roots, struck with the kick; the next root arrives an 8th early with a scoop | 4 chords, 1 bar each, three of four voices held through the loop | yes: a chopped voice cell of 2 to 4 notes, mostly rest |
| UK garage (2-step) | 128 to 134 | 1.82 s at 132; 16 / 24 / 32 | everything except the kick and the backbeat, `swingBy(0.28, 8)` to `swingBy(0.36, 8)` | `.bank("RolandTR909")` kick tuned up with `speed(1.12)`, three clap layers, hats from `.bank("accordclean")`, two rims | organ bass over a sine sub, octave pops on the swung 16ths, glides | 2 to 4 chords as short swung stabs; a one-chord vamp works only under a strong riff | yes, and the cue depends on it: a 2-bar riff with a call and an answer |
| Liquid drum and bass | 170 to 176 | 1.38 s at 174; 21 / 32 / 42 | none; the feel comes from ghost snares and a break layer | `.bank("RolandTR909")` kick in layers, snare plus clap plus a noise body, `breaks165` under it, ride later | sine sub plus a filtered saw an octave up; 3 + 3 + 2 eighths, or a held root struck again on the "and" of 3 | 1 chord a bar, a 4-bar phrase played twice, the second ending on a major V | optional: the keys carry the tune; a pluck phrase from the second drop on |

## Drums

- The kick is on beat 1 and on the "and" of 3 (the 11th 16th). It stays on the grid. Vary it by the bar, not by the hit: every second bar adds one kick (on the 2nd or the 7th 16th), every fourth bar a pickup.
- Snare or clap on 2 and 4, straight, in layers a few ms apart: the main clap 4 ms early, others later and panned out, a quiet snare under them.
- Swing every other drum voice by one amount: hats, rims, ghost snares, toms. `swingBy(x, 8)` moves only the even 16ths.
- Garage hats avoid a clean open hat on every off-beat, which turns the beat into house. Put the accents on the last 16th of each beat, and alternate a busy bar with a sparse bar.
- Rims work as a call and an answer: one louder, one softer and 2 semitones up (`speed(1.12)`), on opposite sides, off the backbeat.
- Ghost snares are 6 to 12 dB under the backbeat, darker (`veltone`, a lower `lpf`), never three in a row, and not in every bar.
- Liquid drum and bass is straight: hats in 8ths with the off-beats accented and one 16th ghost, ghost snares on the 8th, 10th and 16th 16ths, and `breaks165` high-passed near 350 Hz at low level for texture. The drums stay nearly dry.
- Use the machines. A played acoustic kit or a room on the drums was heard as less clear, and the listener chose the clear version.

```js
setcpm(132 / 4)
const sw = (p) => p.swingBy(0.34, 8)                  // 67 %: every voice except the kick and the backbeat
$: s("<[bd ~ ~ ~ ~ ~ ~ ~ ~ ~ bd ~ ~ ~ ~ ~] [bd bd ~ ~ ~ ~ ~ ~ ~ ~ bd ~ ~ ~ ~ ~]>").bank("RolandTR909")
  .speed(1.12).velocity("<[1@10 .9@6] [1 .7 .88@14]>").orbit(1)
$: s("~ cp ~ cp").bank("RolandTR909").early(0.0022).hpf(300).gain(0.4).orbit(1)
$: s("~ cp ~ cp").bank("RolandTR808").late(0.005).hpf(1200).gain(0.28).pan(0.85).orbit(1)
$: sw(s("<[~ hh hh hh]*4 [~ ~ ~ hh ~ ~ hh hh ~ ~ hh hh ~ ~ ~ hh]>")).bank("accordclean").velocity("[0 .32 .55 .9]*4")
  .cut(1).hpf(3000).gain(0.5).pan("[0.3 0.72 0.42 0.62]*4").orbit(1)
$: sw(s("<[~@7 rim ~ rim ~@6] [~@3 rim ~@10 rim ~]>")).bank("RolandTR808").speed("<1 1.12>").hpf(400).gain(0.3).pan("<0.3 0.72>").orbit(1)
$: sw(s("<[~@7 sd ~@7 sd] [~@9 sd ~@6]>")).bank("RolandTR909").velocity(0.3).hpf(300).lpf(4000).gain(0.22).orbit(1)   // ghosts
```

## Bass

- Future garage: a sine sub on the chord roots, struck with the kick on 1 and on the "and" of 3. The next root arrives on the 15th 16th with a short scoop up into it (`penv(-3)` with a `pdecay` near 0.14). Add a quiet low-passed saw on the same notes so small speakers carry it.
- UK garage: the organ bass (see Sound). Root on 1, the octave popped on a swung 16th, the 5th before beat 4, an approach note into about half the changes and a push into some. Play it mono with a short `glide`.
- Liquid drum and bass: a new note every three 8ths (3 + 3 + 2 in the bar) on roots, 5ths and 3rds, with a run at the end of every second 4-bar pass. Or hold the root and strike it again on the "and" of 3. Rest the bass for the last two beats of a 16-bar section. Keep sub roots between about E1 and Eb2, and put a filtered saw an octave above the sine, with a gap around the snare.
- A root held for the whole bar, every bar, is the machine-made version of all three.

```js
setcpm(174 / 4)
const A = '[f1@3 c2@3 ab1@2] [db2@3 ab1@3 f1@2] [eb2@3 bb1@3 g1@2] [c2@3 g1@3 c2@2]'
const B = '[f1@3 f1@3 ab1@2] [db2@3 f2@3 ab1@2] [eb2@3 eb2@3 bb1@2] [c2@3 e1 g1 bb1 c2 e2]'     // the second pass ends with a run
const bass = note('<' + A + ' ' + B + '>')
$: bass.s("sine").attack(0.008).release(0.05).clip(0.96).gain(0.5).orbit(2)
$: bass.add(note(12)).s("sawtooth").decay(0.25).sustain(0.55).release(0.05).clip(0.9).lpf(380).lpenv(1.8).lpdecay(0.18).shape(0.15).gain(0.3).orbit(2)
$: s("bd ~ ~ ~ ~ ~ ~ ~ ~ ~ bd ~ ~ ~ ~ ~").bank("RolandTR909").orbit(1)
$: s("bd ~ ~ ~ ~ ~ ~ ~ ~ ~ bd ~ ~ ~ ~ ~").bank("RolandTR909").gain(0).duck(2).duckdepth(0.4).duckattack(0.13).orbit(9)
```

## Harmony and the chord part

- Slow harmony under fast drums. One chord a bar is the fastest these genres go; at 174 BPM that is one chord every 1.4 s.
- Future garage: a 4-bar loop voiced so three of the four upper voices stay where they are from chord to chord. The root is in the bass alone. The dominant is minor (v, not V). A quiet designed pad holds the chords, strings double its top two voices, a soft piano strikes them from the middle of the cue.
- UK garage: rootless 4-voice stabs, short, swung, off the kick, as a 2-bar cell. The second bar pushes the next chord in on the 15th 16th and the following bar then skips its beat 1. Two common tones stay through three of the chords.
- Liquid drum and bass: major 7th and minor 9th voicings. Play a 4-bar phrase twice and end the second pass on a major V (C7 in F minor) so the loop lifts back to its start. Comp like a player: the full chord on beat 1 and on the "and" of 3, the top two voices alone on two other 16ths.
- `rhodes` is the usual stab and comp sound and needs a credit. Without one use `grand_pedal`, `felt_piano` or `vibraphone`.

```js
setcpm(174 / 4)
const full = "<[ab3,c4,eb4,f4] [bb3,c4,f4,g4] [g3,bb3,eb4,f4] [c4,eb4,g4,ab4] [ab3,c4,eb4,f4] [bb3,c4,f4,g4] [g3,bb3,eb4,f4] [bb3,db4,e4,g4]>"
const top = "<[eb4,f4] [f4,g4] [eb4,f4] [g4,ab4] [eb4,f4] [f4,g4] [eb4,f4] [e4,g4]>"
const keys = (p) => p.s("grand_pedal").clip(0.95).release(0.25).hpf(250).room(0.25).roomsize(2.5).orbit(3)
$: keys(note(full).struct("x@3 ~@7 x@4 ~@2")).gain(0.5).pan(0.3)                  // full chord on 1 and on the "and" of 3
$: keys(note(top).struct("~@3 x@3 ~@8 x@2")).velocity("[.62 .75]").gain(0.5).pan(0.7)   // top voices between
$: note("<db2 eb2 c2 f1 db2 eb2 c2 c2>").s("sine").clip(0.96).gain(0.5).orbit(2)        // the last bar is C7, the major V
```

## Hook or riff

- Future garage: a chopped voice. A cell of 2 to 4 notes on the swung 16ths, a 2-bar phrase in which the second bar answers the first, one scoop per phrase, a quiet echo three 16ths later on the far side. Most of each bar is rest. A continuous synth lead does not belong here.
- UK garage: write the riff before the chords. A 2-bar call and answer on a pluck, 3 or 4 pitch classes, the same opening every time. It enters in the second section, its ending changes in the last one, and it reaches its highest note once.
- Liquid drum and bass: the keys are the tune. A pluck phrase may enter at the second drop as a call and an answer over the 8-bar loop; a counter-line shares the keys' rhythm and contour.
- The hook repeats exactly for 8 bars. Change its last one or two notes at a seam, not in every bar.

```js
setcpm(135 / 4)
const cell = note("<[~ ~ f#5 ~ ~ ~ e5 ~ ~ d5 ~ ~ b4 ~ ~ ~] [~ ~ f#5 ~ ~ a5 ~ f#5 ~ ~ e5 ~ d5 ~ ~ ~]>").swingBy(0.28, 8)
$: cell.penv("<[0 0 -2 0 0 0 0 0 0 0 0 0 0 0 0 0] 0>").pattack(0.001).pdecay(0.09).psustain(0)   // one scoop per phrase
  .off(3 / 16, (x) => x.mul(velocity(0.32)).pan("[0.9 0.1]"))
  .s("gm_choir_aahs").begin(0.04).clip(1.6).release(0.09).hpf(350).lpf(6000).pan("[0.3 0.7]*4").gain(0.75).room(0.35).roomsize(4).orbit(5)
$: s("<[bd ~ ~ ~ ~ ~ ~ ~ ~ ~ bd ~ ~ ~ ~ ~] [bd ~ ~ ~ ~ ~ bd ~ ~ ~ bd ~ ~ ~ ~ ~]>").bank("RolandTR909").orbit(1)
```

The hook that passed was this one: `gm_choir_aahs` started 4 % into the recording and cut short, so its slow attack and its sustain are never heard. `vox_chop` is a recorded short "ah" for the same job. Neither works as a held part.

## Sound: patches that worked

- Organ bass: two drawbar-like sources above the sub, a `triangle` an octave up and a `square` a twelfth up, each through `ftype("ladder")` with a short velocity-scaled envelope and `oscphase(0)`, a 12 ms noise key click, and `chorustype("juno1")` on the organ layers alone. The sub stays a mono sine with `oscphase(0)`.
- Pad: a `pulse` with slow width modulation (`pwm(0.28)`, `pwmrate(0.37)`) through `ftype("ota")` with `lpkey(0.4)` and `chorustype("juno2")`, an octave above the stabs, very quiet, ducked by the kick.
- Pluck riff: a `sawtooth` and a `square` 7 cents apart through `ftype("ladder")` with `lpenv(1.9)` over 100 ms, an amp decay near 0.32 s with a release long enough not to chop, and a sine body under them.
- Kick: a machine kick for the click, a sine at the root with `penv(24)` for the body, a 20 ms band-passed noise burst for the knock.
- Space: a plate under 1.5 s on keys, pad and hook, with `roompre` near 0.02 and `roomhp` near 450. Delay as a throw on a phrase's last note. No crackle or hiss bed: noise beds were heard as murk.

```js
setcpm(132 / 4)
const b = note("<[g1@3 g2@3 g1@2 ~@2 d2@2 ~ g1 a1@2] [c2@2 ~ c2 ~@2 c3@2 c2@2 ~ g1@2 ~ d2@2]>").swingBy(0.34, 8)
const organ = (p) => p.legato(1).glide(0.045).oscphase(0).attack(0.003).decay(0.22).sustain(0.45).release(0.06)
  .ftype("ladder").lpf(1200).res(0.12).lpenv(2.4).lpdecay(0.12).lpkey(0.5).lpenvvel(0.7).chorus(0.5).chorustype("juno1")
$: organ(b.add(note(12)).s("triangle")).mono(1).gain(0.3).orbit(2)                    // drawbar an octave up
$: organ(b.add(note(19)).s("square")).mono(3).gain(0.17).orbit(2)                     // drawbar a twelfth up
$: b.s("white").attack(0.0005).decay(0.012).sustain(0).lpf(3500).hpf(600).gain(0.05).orbit(2)   // key click
$: b.s("sine").oscphase(0).analog(0.3).legato(1).mono(2).glide(0.045).decay(0.4).sustain(0.75).release(0.06).gain(0.56).orbit(2)
```

```js
setcpm(132 / 4)
$: note("<[d5,f5,a5] [d5,eb5,g5] [d5,f5,g5] [d5,f5,a5]>").s("pulse").pwm(0.28).pwmrate(0.37)
  .attack(0.25).decay(1).sustain(0.7).release(0.6).ftype("ota").lpf(sine.rangex(1300, 2800).slow(8).cont()).res(0.1).lpkey(0.4).hpf(500)
  .chorus(0.7).chorustype("juno2").gain(0.15).room(0.3).roomtype("plate").roompre(0.03).roomhp(500).orbit(6)   // pad
const riff = note("<[~ ~ d5 f5@2 ~ g5@3 ~ f5 d5@2 ~@3] [~@6 bb4 c5@4 ~@5]>").swingBy(0.34, 8)
const pl = (p) => p.oscphase(0).attack(0.002).decay(0.32).sustain(0.06).release(0.14)
  .ftype("ladder").lpf(600).res(0.2).lpenv(1.9).lpdecay(0.1).lpkey(0.3).lpenvvel(0.7)
$: pl(riff.s("sawtooth")).gain(0.5).orbit(4)
$: pl(riff.add(note(0.07)).s("square")).gain(0.3).orbit(4)
$: riff.s("sine").oscphase(0).decay(0.2).sustain(0.12).release(0.1).gain(0.9).orbit(4)
```

## Form for a 30 to 60 s cue

Something plays in the first two seconds, the kick and the bass arrive together as the first big move, a short break sets up the second, and the cue ends on a hit.

```text
garage, 132 to 135 BPM, 27 bars = 47 s plus the ring
bars  1-2   stabs or pad, swung hats, the hook's first notes; no kick, a low-pass opening
      3-10  kick, snare, bass and chord part: the full 2-step
     11-18  the riff enters; pad and one more percussion voice from bar 15; bar 18 loses its last two beats
     19-20  break: kick out, bass held, a rising snare run on the last two beats
     21-26  everything, the riff with its changed ending, one doubling saved for here
     27     the tonic chord, kick and sub on beat 1; rings about 2.5 s

liquid drum and bass, 174 BPM, 33 bars = 46 s
bars  1-4   keys and pad; the kick enters in bar 2 under a low-pass, the break fades in; a snare roll into 5
      5-12  drop: full kit, sub, comping keys
     13-20  the same with the lead and the ride added; bar 20 stops on beat 4
     21-24  no drums, no bass: piano chords, strings; 16th snares rise through bar 24
     25-32  drop again, with strings
     33     chord, sub and crash on beat 1
```

- The build has to be heard. In human reference tracks the loudest 4-bar block is about 8 dB above the quietest; in our pieces that were called naive it was 3 dB. Hold whole parts back and let them arrive together.
- For 30 s keep the intro, one 8-bar section, a 2-bar break, 4 bars of everything and the hit. For 60 s repeat the full section once more with one part added.
- Mark each seam with a different device, used once: a snare run, two empty beats, a `swell` into the downbeat, a crash.

```js
setcpm(174 / 4)
const kit = stack(s("bd ~ ~ ~ ~ ~ ~ ~ ~ ~ bd ~ ~ ~ ~ ~"), s("~ sd ~ sd"), s("hh*8").velocity("[.5 1]*4").gain(0.35)).bank("RolandTR909")
const roll = s("sd*16").bank("RolandTR909").velocity(saw.range(0.15, 0.95)).hpf(250).gain(0.4)
const sub = note("<f1 db2 eb2 c2>").s("sine").gain(0.5)
$: arrange([15, kit], [1, kit.mask("1 1 1 0")], [3, silence], [1, roll], [8, kit], [1, s("bd ~ ~ ~").bank("RolandTR909")], [2, silence]).orbit(1)
$: arrange([15, sub], [1, sub.mask("1 1 1 0")], [4, silence], [8, sub], [1, note("f1").s("sine").gain(0.5)], [2, silence]).orbit(2)
```

## What the blind tests said

One listener judged each piece without knowing its origin; "passed" means it was not marked as machine-made.

- Future garage: passed, and it was the one synth-led piece of its round that did. Its hook was the short chopped voice sound above.
- UK garage: marked machine-made twice. The organ bass patch improved the sound, but the writing was called naive both times. The second version was a one-chord vamp whose measured numbers matched a human track, and it was still naive. The genre needs a strong riff and a build that is heard.
- Liquid drum and bass: rated usable (5 of 5) and marked machine-made. Of the versions the listener preferred the clear one ("clear and with beat feeling") to one made to sound more live.

## Typical mistakes

Read these as limits, not as a list of things to add: a model told what good music contains put all of it everywhere and was heard as less human than before.

- A kick on every beat, or a clean open hat on every off-beat. Fix: two kicks a bar, accents on the last 16th of the beat.
- Every hit on the grid, or swing on the hats alone. Fix: one swing amount on every voice except the kick and the backbeat.
- Ghost snares as loud as the backbeat, or in a row of three. Fix: quieter, darker, sparse.
- A chord in root position on beat 1 of every bar over a root-per-bar sub. Fix: stabs off the kick, held common tones, a bass with its own rhythm.
- A one-chord vamp with no riff over it. Fix: write the riff, then decide the chords.
- A lead that plays in every bar and wanders over many pitches. Fix: a short cell that repeats, with rests.
- Sections of 4 bars that all sound equally full. Fix: 8-bar sections and parts held back for the return.
- A held pad or choir from General MIDI, or a held voice sample. Fix: the designed pad; voices as short chops.
- A crackle or hiss bed, long reverb on the drums, a played kit for realism. Fix: dry machines and a short plate on the music.
- A pure sine sub with nothing above it. Fix: a filtered saw an octave up.
- The music buried under drums and bass. Fix: keys and pad forward, drums nearly dry.
- The same crash and reverse cymbal at every seam. Fix: a different device at each seam, each used once.
