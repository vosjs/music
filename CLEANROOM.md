# Clean room

This engine plays a notation in the Tidal tradition. The best-known programs
that play such a notation are copyleft (AGPL or GPL). This repository is MIT,
and it stays MIT by one rule that binds every person and every agent who
writes code here.

## The rule

**Never open the source of a copyleft music program.** Not in its repository,
not in a bundle, not in `node_modules`, not pasted into a chat. That covers
Strudel and superdough, TidalCycles, Hydra, Sonic Pi's program source, openDAW,
GridSound, Surge XT, Vital, Dexed, Odin 2, OB-Xd, and anything else under GPL
or AGPL. Do not copy code from one, and do not ask a model to summarise one.

If you have read such source for the part you are about to write, do not write
that part.

## What is allowed

- **Public documentation**: reference and tutorial pages that say what a
  function does. Function names and notation are an interface.
- **Black-box outputs**: what a separate program produced (an event list, an
  audio file) for an input we wrote. The program runs as its own process and
  is never imported, linked or bundled here.
- **Papers and books**, implemented from the equations (Zavalishin,
  Simper, Huovilainen, Valimaki and others, Brandt, Parker and others on
  antiderivative antialiasing, Karplus and Strong, Jaffe and Smith,
  J. O. Smith).
- **Permissive code** (MIT, BSD, ISC, Apache) with its notice. Code with no
  stated licence is not permissive: use the published maths, not the code.

## What was learned from outputs

Three tables were fitted numerically to another program's outputs, never read
from its code: the random function, the default chord voicings (which notes
were chosen, per symbol and root) and the scale table. Several laws that
match (the shaper curve, FM depth, filter-envelope defaults) are textbook
formulas confirmed by measurement.

Comments in the code that say "measured" mean this: a number was read off a
render, ours or another program's.

## What was ported

Nothing. Every audio worklet here was written from papers. The drum machines
are synthesized from public descriptions of the circuits, not sampled from
the machines.

## Sounds

The sample sets other live-coding tools load by default (Dirt-Samples,
tidal-drum-machines, the General MIDI soundfont data files) are not in this
repository, are not fetched by it and are not needed by it. Several carry no
licence. A name a piece may use from that tradition (`bd`, a bank such as
`RolandTR909`, `gm_epiano1`) plays a licensed sound of ours; see
`packages/music/sounds/`.

## History, kept honest

The engine was written in a private research repository before it was copied
here into a new history. The rule above was written down on 2026-12-08. One
note from the day before, in an experiment folder that is not part of the
engine and was not copied here, describes another renderer's voice limiter in
internal detail, and how that was learned was not recorded. The notation and
the audio engine were written under the rule.

## Names

This project is not affiliated with Strudel, TidalCycles or their authors. We
say "Tidal-style mini-notation" and credit TidalCycles and Alex McLean for
the idea. We do not claim compatibility with any program: the tests say what
this engine does.
