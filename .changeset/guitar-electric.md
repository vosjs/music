---
"@vosjs/music": minor
---

Electric and nylon guitar. Four new CC0 sounds: `guitar_electric` (the raw pickup signal, two touches, three takes), `guitar_palm` (palm mutes), `guitar_harmonic` (natural harmonics) and `guitar_nylon`. Eight more: `guitar_steel` (steel-string acoustic), `guitar_twang` (hollow-body) with its hammer-ons `guitar_legato`, `guitar_banjo`, `guitar_slide` (slides and pick scrapes), and the basses `bass_electric`, `bass_pick` and `bass_vintage`. A guitar amplifier and speaker for a bus: `mix(2, { guitaramp: 'clean' | 'crunch' | 'lead', cab: 'open' | 'closed' | 'vintage' })` with `ampgain`, `ampbass`, `ampmid`, `amptreble` and `ampout`. A render whose page the browser drops is run again instead of ending the whole job, which stopped long stem renders.
