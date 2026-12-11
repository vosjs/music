# vos music studio

A room for directing music that a coding agent writes. Your agent writes a piece as a small JavaScript file in a
folder; the studio renders every save, shows what was made, plays it, and lets you compare one take with another.

It runs on your machine. One command opens a folder and serves it on a loopback address. There is no account, no
server of ours and no model behind it: nothing is generated anywhere but where you run it.

```sh
pnpm install
VOS_MUSIC_SOUNDS=<the sound files> pnpm --filter @vosjs/music-studio studio <folder>
```

Then open the address it prints (`http://127.0.0.1:4750` unless that port is taken). The sound files are the
engine's: `pnpm --filter @vosjs/music sounds fetch <dir>` downloads them once, and `VOS_MUSIC_SOUNDS` or `--sounds`
says where they are. Without them a piece that plays only the engine's synths still renders, and one that plays a
sampled sound says which it could not find. A render runs in a headless Chrome, as the engine's own renders do.

| Flag | What it does |
| --- | --- |
| `--seconds <n>` | Render every piece to this length, whatever its own form says |
| `--port <n>` | The port to listen on (the next free one is taken if it is busy) |
| `--set cc0` or `cc-by` | Hold every render to a sound set: a take that plays a sound outside it does not render, and says which |
| `--sounds <dir>` | Where the sound files are |

## What a project is

A project is a folder. Every `.js` file at its top is a piece (files in dot folders and `node_modules` are left
alone). A piece is what `@vosjs/music` plays: each part is a statement that starts with `$:`, and a
`// part: <name>` comment above a statement names its part. Statements that share a name are one part.

Each save of a piece that renders becomes a take: its code, its audio, a stem for each part, its events, what the
checks say and which sounds it played. Takes live in `<folder>/.vos-music/`, newest first, and none is thrown
away. A take is keyed by a hash of its code and of what decides a render (the length asked for, the sound set, the
engine's version), so code that already has a take is never rendered twice. Delete `.vos-music/` and the studio
renders the pieces as they are saved now; the takes before them are gone with it.

How long a take is: `--seconds` when it is given; else the piece's own form, the bars after which its parts come
round, where the engine can read one; else 60 seconds, cut to whole bars. The page says which of the three it was.

Stems are kept as 16-bit files, one for each part, beside a 24-bit mix. A take of a twelve part piece of 48
seconds is about 100 MB on disk.

## The page

- The map: parts down, bars across, a cell filled by how much the part plays in the bar. Under it, the lanes of
  the selected part: a piano roll where it is pitched, a lane for each sound where it is not.
- The code of the take, read and never edited. The selected part's statements are shaded, and a dot stands beside
  each statement that is sounding now.
- Solo and mute, from the take's stems.
- Takes, each with one line on what changed against the one before.
- A comparison of two takes at the same place, and a blind one that keeps your pick in
  `.vos-music/picks.jsonl`.
- What the checks say and which sounds the take played, under the map. The checks are advice and never a gate.

Space plays and pauses, the arrows move by a bar, 1 to 9 select a part, S and M solo and mute it, L loops the bar
under the playhead, C compares with the take before, A and B switch in a comparison, and `?` shows every key.

## What it trusts

The studio evaluates a piece's JavaScript on your machine, in a process of its own for each render, exactly as
the engine's command line does: open a folder only if you would run the code in it. See `SECURITY.md` at the top
of the repository. The page never evaluates a piece: it is handed events, audio and the code as text.

The server listens on `127.0.0.1` only, answers only a request whose `Host` is its own loopback address and port,
takes a write only from its own page, and serves nothing but its page and the files of a take.

## Working on it

```sh
pnpm --filter @vosjs/music-studio typecheck
pnpm --filter @vosjs/music-studio test       # the pure parts
pnpm --filter @vosjs/music-studio build      # the page
VOS_MUSIC_SOUNDS=<dir> pnpm --filter @vosjs/music-studio smoke   # the whole thing: real renders, a real browser
```

`src/server` is the local server (`job.ts` is the process a render runs in), `src/shared` is what the server and
the page both read (the map from events, the line on what changed), and `src/page` is the page. The fonts in
`src/page/fonts` are Lexend and JetBrains Mono under the SIL Open Font License; their licences sit beside them.
