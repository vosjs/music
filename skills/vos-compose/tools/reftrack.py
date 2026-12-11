"""The reference tools: read a track or a render from its stems, print its bar map, lay two side by side.

    reftrack read <slug>                      a fetched reference track (its stems: --stems or --split)
    reftrack read <render.wav> --bpm 120      your own render; its stems are the engine's (<render.wav>.stems)
    reftrack barmap <name>                    the bar map of something read
    reftrack compare <yours> <reference>      both, bar beside bar, and the differences that matter
    reftrack where                            the folder everything is kept in

Run through the `reftrack` launcher beside this file, which finds the tools environment (setup.sh builds it).
Everything is kept under $VOS_MUSIC_REFERENCE (default ~/vos-music-reference), never in the repository.
"""
from __future__ import annotations

import argparse
import json
import os
import shlex
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # python -I leaves the script's folder off the path

import barmap  # noqa: E402


def home() -> Path:
    return Path(os.environ.get("VOS_MUSIC_REFERENCE") or Path.home() / "vos-music-reference").expanduser()


def fail(message: str) -> "NoReturn":  # noqa: F821
    print(message, file=sys.stderr)
    sys.exit(1)


NO_STEMS = """no stems for {name}.
A track is read from its stems (drums, bass, other), and this repository ships no stem splitter. Either
  --stems <dir>        a folder that already holds drums, bass and other for this track, or
  --split "<command>"  your own splitter's command, with {{input}} and {{output}} where the audio file and the
                       output folder go (or set VOS_MUSIC_SPLIT to it once).
skills/vos-compose/tools/README.md says why, and shows the shape of the command.
Your own render needs neither: render it with --stems groups and the engine writes its true stems."""


def load_table(name: str) -> dict:
    f = Path(name) if name.endswith(".json") else home() / "read" / name / "table.json"
    if not f.exists():
        fail(f"nothing read under the name {name} ({f} is not there). Read it first: reftrack read ...")
    return json.loads(f.read_text())


def cmd_read(a: argparse.Namespace) -> None:
    import measure

    track = None
    audio = Path(a.source).expanduser()
    if not audio.is_file():
        folder = home() / "tracks" / a.source
        if not (folder / "track.json").exists():
            fail(f"{a.source} is neither an audio file nor a fetched track. Fetch a card's track with: pnpm --filter @vosjs/music reference fetch {a.source}")
        track = json.loads((folder / "track.json").read_text())
        audio = folder / track["file"]
    name = a.name or (track["slug"] if track else audio.name.split(".")[0])
    out = home() / "read" / name
    grid = None
    if track and a.bpm is None:
        grid = {"bpm": track["grid"]["bpm"], "barSeconds": track["grid"]["barSeconds"], "firstDownbeatSeconds": track["grid"]["firstDownbeatSeconds"], "from": "card"}

    stems = Path(a.stems).expanduser() if a.stems else None
    if stems is None and Path(str(audio) + ".stems").is_dir():
        stems = Path(str(audio) + ".stems")  # where the engine's render writes them
    split = a.split or os.environ.get("VOS_MUSIC_SPLIT")
    if stems is None and split:
        if "{input}" not in split or "{output}" not in split:
            fail('the splitter command needs {input} and {output} in it, like: --split "my-splitter {input} --out {output}"')
        stems = out / "split"
        stamp = stems / ".input"
        mark = f"{audio.resolve()}|{audio.stat().st_size}|{audio.stat().st_mtime_ns}|{split}"
        if a.force or not stamp.exists() or stamp.read_text() != mark:
            stems.mkdir(parents=True, exist_ok=True)
            command = split.replace("{input}", shlex.quote(str(audio))).replace("{output}", shlex.quote(str(stems)))
            print(f"splitting with your command: {command}")
            t0 = time.time()
            done = subprocess.run(command, shell=True)
            if done.returncode != 0:
                fail(f"the splitter command failed (exit {done.returncode})")
            stamp.write_text(mark)
            print(f"split in {time.time() - t0:.0f} s")
    if stems is None:
        fail(NO_STEMS.format(name=name))
    if not stems.is_dir():
        fail(f"{stems} is not a folder")
    t0 = time.time()
    try:
        table = measure.read_track(audio, stems, out, name, grid, a.bpm, a.downbeat, max_seconds=a.seconds, force=a.force)
    except measure.ReadError as e:
        fail(str(e))
    g = table["grid"]
    print(f"{name}: {g['bars']} bars at {g['bpm']:g} BPM read in {time.time() - t0:.0f} s ({table['stems']['kind']} stems, grid {g['from']}). Kept in {out}")
    print(f"next: reftrack barmap {name}")


def cmd_barmap(a: argparse.Namespace) -> None:
    table = load_table(a.name)
    print(json.dumps(table, indent=1) if a.json else barmap.format_barmap(table, legend=not a.no_legend))


def cmd_compare(a: argparse.Namespace) -> None:
    try:
        print(barmap.format_compare(load_table(a.yours), load_table(a.reference), a.map))
    except ValueError as e:
        fail(str(e))


def cmd_selftest(_: argparse.Namespace) -> None:
    import measure

    try:
        measure.self_test()
    except measure.ReadError as e:
        fail(str(e))


def cmd_where(_: argparse.Namespace) -> None:
    h = home()
    print(h)
    for sub, what in (("venv", "the tools environment"), ("tracks", "fetched reference tracks"), ("read", "what has been read")):
        p = h / sub
        names = sorted(x.name for x in p.iterdir() if x.is_dir()) if p.is_dir() and sub != "venv" else []
        print(f"  {sub + '/':<8} {what}: {'not there' if not p.exists() else ', '.join(names) or 'there'}")


def main() -> None:
    ap = argparse.ArgumentParser(prog="reftrack", description="Read a track from its stems, print its bar map, compare two.")
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("read", help="stems in, notes and a bar table out")
    r.add_argument("source", help="a fetched track's slug, or an audio file (your render)")
    r.add_argument("--stems", help="a folder holding drums, bass and other for this audio (default for a render: <audio>.stems)")
    r.add_argument("--split", help='your splitter command with {input} and {output} (or $VOS_MUSIC_SPLIT)')
    r.add_argument("--bpm", type=float, help="the tempo, for audio that is not a card's track; bar 1 is then at 0 s unless --downbeat says otherwise")
    r.add_argument("--downbeat", type=float, help="seconds at which bar 1 starts")
    r.add_argument("--name", help="the name to keep the reading under (default: the slug or the file's name)")
    r.add_argument("--seconds", type=float, default=120.0, help="read at most this much (default 120)")
    r.add_argument("--force", action="store_true", help="split and transcribe again")
    r.set_defaults(run=cmd_read)
    b = sub.add_parser("barmap", help="print the bar map of something read")
    b.add_argument("name")
    b.add_argument("--no-legend", action="store_true")
    b.add_argument("--json", action="store_true", help="the table itself")
    b.set_defaults(run=cmd_barmap)
    c = sub.add_parser("compare", help="your render beside a reference")
    c.add_argument("yours")
    c.add_argument("reference")
    c.add_argument("--map", help="which of its bars each of yours lies beside: 1-4=1-4,5-12=5-8,...")
    c.set_defaults(run=cmd_compare)
    sub.add_parser("selftest", help="check the transcription model runs").set_defaults(run=cmd_selftest)
    sub.add_parser("where", help="the folder everything is kept in").set_defaults(run=cmd_where)
    a = ap.parse_args()
    a.run(a)


if __name__ == "__main__":
    main()
