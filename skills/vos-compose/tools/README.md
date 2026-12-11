# Reference tools

A producer reads a reference track bar by bar, and reads its own render the same way every round. These tools
do the reading: stems in, a bar map out, and two bar maps side by side.

```bash
skills/vos-compose/tools/setup.sh                                # once: builds the tools' Python environment
pnpm --filter @vosjs/music reference fetch <slug>                # a card's track, CC0 only, into the reference folder
skills/vos-compose/tools/reftrack read <slug> --stems <dir>      # a fetched track, from stems you already have
skills/vos-compose/tools/reftrack read <slug> --split "<cmd>"    # or split it with your own splitter first
skills/vos-compose/tools/reftrack read out/piece.wav --bpm 120   # your render, from the engine's own stems
skills/vos-compose/tools/reftrack barmap <name>                  # the bar map of anything read
skills/vos-compose/tools/reftrack compare <yours> <reference> --map 1-4=1-4,5-12=5-8
skills/vos-compose/tools/reftrack where                          # the folder, and what is in it
```

## Where things are kept

Everything lives in one folder outside the repository: `$VOS_MUSIC_REFERENCE`, or `~/vos-music-reference` when
that is not set. Nothing is installed anywhere else, and no audio is written into the repository.

| In it | What |
| --- | --- |
| `venv/` | the Python environment `setup.sh` builds |
| `tracks/<slug>/` | a fetched track and `track.json`: its licence, a hash of its bytes, the card's beat grid |
| `read/<name>/` | a reading: `stems/` (mono, at one loudness), `notes.csv` (every hit and note), `table.json` (the bar table) |

## What setup installs

`setup.sh` needs Python 3.9, 3.10 or 3.11 and downloads 43 packages from PyPI at pinned versions
(`requirements.txt`, `constraints.txt`). Measured on macOS, Apple silicon, Python 3.9: 97 MB of downloads,
424 MB on disk, 33 seconds. That is the only machine it was built and checked on. It ends by transcribing a
test tone, so a build that printed `ready` works. After it, `barmap` and `compare` need no network and `read`
needs none either.

It downloads no stem splitter and no model but the note transcriber's, which is inside its package.

## Stems, and why no splitter ships

A track is read from its stems: `drums`, `bass` and `other` (everything else that is not a voice), and
`vocals` when there is one. This repository ships no stem splitter and `setup.sh` installs none. The facts:

- A splitter is a trained model, and the model weights have terms of their own, apart from the code's.
- Demucs: the code is MIT. Of the pretrained weights its author wrote "The model weights are not covered by
  the MIT license, and are provided only for scientific purposes" (facebookresearch/demucs, issue 327).
- Spleeter: the code is MIT. Whether its pretrained weights are is unconfirmed: its maintainers have not
  answered the question put to them (deezer/spleeter, issue 898).

So which splitter you use, and under what terms, is your choice. Nothing here picks one for you. The tools read
any folder that holds one `drums`, one `bass` and one `other` file (wav, flac or mp3, at any depth), whatever
made them:

```bash
skills/vos-compose/tools/reftrack read end-credits --stems ~/stems/end-credits
```

Or name your own splitter's command once, with `{input}` where the audio file goes and `{output}` where it
should write. `read` runs it, then reads what it wrote:

```bash
export VOS_MUSIC_SPLIT='your-splitter {input} --out {output}'
skills/vos-compose/tools/reftrack read end-credits
```

Your own render needs no splitter. Render it with `--stems groups` and the engine writes its true stems beside
the file; `read` finds them there. `compare` says when one side is true stems and the other separated ones, and
marks the rows that bleed between separated stems touches.

## The bar map

One line a bar: the level of the mix and of each stem, the music stem alone in four bands, the chord, and a
16-slot pattern for the kick, the snare, the hat, the bass and the music stem. Under it: the sections, the bars
each layer plays in, every move in dB, the patterns that repeat, how long a chord holds, the ending, and
whether the track has a form at all. The legend at its head says what each mark means.

How far to trust it, measured on an engine render whose every event is known (true stems, 24 bars):

| Row | Slots it marks that are right | Real slots it finds |
| --- | --- | --- |
| kick (full hits) | 100 % | 100 % |
| snare | 98 % | 99 % |
| hat | 100 % | 71 % (it misses the quiet 16ths of a shaker) |
| bass rhythm | 93 % | 100 % |
| music rhythm | 90 % | 86 % |

On separated stems there is no such truth to measure against. Levels, entries, exits and drum lanes hold up;
a bass or music mark can sit a 16th off; soft marks may be another instrument. The beat grid is the card's for
a card's track. For other audio give `--bpm`, or let it be estimated and check the first lines of the bar map.

A chord is a major or minor triad fitted to each bar. Trust how long a chord holds more than its name.

## Tests

```bash
python3 -I skills/vos-compose/tools/test_barmap.py
```

The bar map and the compare are plain Python with no packages, tested from two small made-up tables in
`fixtures/`. The repository's fast test suite runs this file too.

## Licences

The tools' own code is this repository's (MIT). What `setup.sh` installs:

| Package | Version | Licence |
| --- | --- | --- |
| basic-pitch (the note transcriber, with its model) | 0.4.0 | Apache-2.0 |
| librosa, resampy | 0.11.0, 0.4.2 | ISC |
| numpy, scipy, scikit-learn, numba, llvmlite | 2.0.2, 1.13.1, 1.6.1, 0.60.0, 0.43.0 | BSD |
| coremltools (runs the transcriber on macOS) | 9.0 | BSD |
| soundfile | 0.13.1 | BSD, and it bundles libsndfile 1.2.2 with LAME and mpg123, all LGPL |
| soxr | 1.2.0 | LGPL-2.1-or-later |
| mir_eval, pretty_midi, mido, audioread, attrs, cattrs, cffi, charset-normalizer, exceptiongroup, platformdirs, PyYAML, six, urllib3, zipp | pinned | MIT |
| joblib, pooch, lazy-loader, decorator, threadpoolctl, idna, pycparser, sympy, mpmath, protobuf | pinned | BSD |
| msgpack, requests, importlib_resources | pinned | Apache-2.0 |
| packaging | 26.3 | Apache-2.0 or BSD |
| certifi | 2026.11.20 | MPL-2.0 |
| tqdm | 4.70.1 | MPL-2.0 and MIT |
| typing_extensions | 4.16.0 | PSF-2.0 |
| pyaml | 26.7.0 | WTFPL |

The LGPL parts are libraries the environment links on your machine; nothing of them is in this repository.
`setup.sh` refuses to finish if the environment holds a GPL, AGPL or non-commercial package, and it never
installs Essentia, madmom or a stem splitter.
