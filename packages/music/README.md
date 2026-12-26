# @vosjs/music

Music written as code, for [vos](https://github.com/vosjs/vos).

A piece is a small JavaScript file in a Tidal-style notation. This package
evaluates it to a list of events and renders that list offline, through Web
Audio in a headless browser, into a mastered WAV.

```js
setcpm(120 / 4)

$: s("bd*4").bank("RolandTR909").gain(0.9)
$: note("<c2 c2 eb2 f2>").s("sawtooth").lpf(600).release(0.2)
$: chord("<Cm7 Fm7>").voicing().s("triangle").room(0.3)
```

```bash
npm i @vosjs/music playwright
npx playwright install chromium                  # once: the browser a render runs in
npx vos-music sounds fetch ~/vos-music-sounds    # once, about 2.6 GB
export VOS_MUSIC_SOUNDS=~/vos-music-sounds
npx vos-music render piece.js 48 out.wav         # 48 seconds, as a mastered WAV
npx vos-music render piece.js bars.wav --bars 9..12 --times 4   # only those bars, four times over
```

A render runs in that Chromium, or in the installed Google Chrome where it is
missing. `--pinned` holds a render to Chromium, and `VOS_MUSIC_BROWSER=chrome`
asks for Chrome.
`npx vos-music --help` lists the other commands: `check`, `sounds`,
`tempo`, `notes-check`, `arrangement-check`, `clarity-check` and `match`.

```js
import { evaluate } from '@vosjs/music' // the notation: code to events, no browser
import { renderPiece } from '@vosjs/music/node' // events to audio, through Playwright
import { planLive, playLive } from '@vosjs/music/live' // a piece played in a page, as it is read
```

A piece's code is JavaScript and a render runs it. Render only code you would
run yourself.

The whole guide is the
[repository's README](https://github.com/vosjs/music#readme): the commands,
the sounds and their licences, stems, and holding a render to a sound set.

The code is MIT. Each sound has its own licence, CC0, the Unlicense or CC BY, listed in
`sounds/LICENSES.md` and `sounds/CREDITS.md` in this package.
