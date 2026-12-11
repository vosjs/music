"""A bar table (measure.py writes one as table.json) printed as a bar map, and two of them laid side by side.

Standard library only, so it runs, and is tested, on a machine with no audio packages at all.

A bar map is what a producer reads a track from: per bar the level of every stem and of four bands of the
music stem, the chord, a 16-slot pattern for each drum lane, the bass and the music stem, then where every
layer enters and leaves, the moves, the patterns that repeat, the ending, and whether the track has a form.
"""
from __future__ import annotations

STEMS = ("drums", "bass", "other")
BANDS = ("low", "lowMid", "highMid", "high")
DRUM_LANES = ("kick", "snare", "hat")
LANES = (*DRUM_LANES, "bass", "other")
LAYERS = (*STEMS, *BANDS, *DRUM_LANES)
SAY = {"other": "music", "lowMid": "lmid", "highMid": "hmid"}
FLOOR = -59.95


def say(layer: str) -> str:
    return SAY.get(layer, layer)


def percentile(values: list[float], q: float) -> float:
    v = sorted(values)
    if not v:
        return float("nan")
    k = (len(v) - 1) * q / 100
    lo = int(k)
    hi = min(lo + 1, len(v) - 1)
    return v[lo] + (v[hi] - v[lo]) * (k - lo)


def median(values: list[float]) -> float:
    return percentile(values, 50)


def bars_of(table: dict) -> int:
    return len(table["levels"]["mix"])


def active(table: dict) -> dict[str, list[bool]]:
    """Which layers play in which bars.

    A stem or a band plays in a bar when it is within 20 dB of its own loud bars and within 30 dB of the
    loudest bars of the mix. A drum lane plays in a bar that holds a full hit of it.
    """
    out = {}
    for k in (*STEMS, *BANDS):
        v = table["levels"][k]
        top = percentile(v, 95)
        out[k] = [x > top - 20 and x > -30 for x in v]
    for k in DRUM_LANES:
        out[k] = ["x" in row for row in table["lanes"][k]]
        # a lane a splitter invented from bleed: no bar where its stem plays
        out[k] = [a and d for a, d in zip(out[k], out["drums"])]
    return out


def settled(flags: list[bool], hold: int = 2) -> list[bool]:
    """The same flags with every hole and every blip shorter than `hold` bars taken back: a band that is out
    for a single bar, or a drum lane that is read out and in again within a bar or two, has not left or
    entered. Holes are filled first, so a layer that rests one bar in every four is on throughout. A run that
    reaches the first or the last bar is kept: a track may open or end on it."""
    out = list(flags)
    for state in (False, True):  # short holes, then short blips
        i = 0
        while i < len(out):
            j = i
            while j < len(out) and out[j] == out[i]:
                j += 1
            if out[i] == state and 0 < i and j < len(out) and j - i < hold:
                out[i:j] = [not state] * (j - i)
            i = j
    return out


def held(act: dict[str, list[bool]]) -> dict[str, list[bool]]:
    """Activity as the moves read it: stems as they are, bands settled over 2 bars and drum lanes over 4 (a
    lane's reading is the least steady: a soft hit read as a full one turns a lane on for a bar)."""
    return {k: (v if k in STEMS else settled(v, 4 if k in DRUM_LANES else 2)) for k, v in act.items()}


def ranges(bars: list[int]) -> str:
    """[1, 2, 3, 5, 8, 9] -> '1-3, 5, 8-9' (bars counted from 1)."""
    out, i = [], 0
    while i < len(bars):
        j = i
        while j + 1 < len(bars) and bars[j + 1] == bars[j] + 1:
            j += 1
        out.append(str(bars[i]) if i == j else f"{bars[i]}-{bars[j]}")
        i = j + 1
    return ", ".join(out)


def where(flags: list[bool]) -> str:
    on = [i + 1 for i, f in enumerate(flags) if f]
    if not on:
        return "never"
    return "every bar" if len(on) == len(flags) else ranges(on)


def sections(table: dict, act: dict[str, list[bool]] | None = None) -> list[dict]:
    """Runs of bars with the same stems playing."""
    act = act or active(table)
    n = bars_of(table)
    out: list[dict] = []
    for i in range(n):
        on = tuple(k for k in STEMS if act[k][i])
        if out and out[-1]["stems"] == on:
            out[-1]["end"] = i + 1
        else:
            out.append({"start": i + 1, "end": i + 1, "stems": on})
    for s in out:
        s["mixDb"] = round(sum(table["levels"]["mix"][s["start"] - 1:s["end"]]) / (s["end"] - s["start"] + 1), 1)
    return out


def moves(table: dict, act: dict[str, list[bool]] | None = None) -> list[dict]:
    """Bars where something happens: a stem enters or leaves, a band of the music stem does for 2 bars or more,
    a drum lane does for 4 bars or more, a stem or band that is heard steps 6 dB or more against the bar before,
    or the mix steps 3 dB or more."""
    act = held(act or active(table))
    lv = table["levels"]
    out = []
    for i in range(1, bars_of(table)):
        enters = [k for k in LAYERS if act[k][i] and not act[k][i - 1]]
        leaves = [k for k in LAYERS if not act[k][i] and act[k][i - 1]]
        steps = []
        for k in (*STEMS, *BANDS):
            if k in enters or k in leaves:
                continue
            d = lv[k][i] - lv[k][i - 1]
            if abs(d) >= 6 and max(lv[k][i], lv[k][i - 1]) > -30:
                steps.append((k, round(d, 1)))
        mix = round(lv["mix"][i] - lv["mix"][i - 1], 1)
        if enters or leaves or steps or abs(mix) >= 3:
            out.append({"bar": i + 1, "enters": enters, "leaves": leaves, "steps": steps, "mixStepDb": mix})
    return out


def block_range(table: dict) -> float:
    """The loudest 4-bar block of the mix minus the quietest, in dB."""
    m = table["levels"]["mix"]
    blocks = [sum(m[i:i + 4]) / 4 for i in range(0, len(m) - 3, 4)]
    return round(max(blocks) - min(blocks), 1) if blocks else 0.0


def pattern_runs(rows: list[str], on: list[bool] | None = None, rhythm: bool = False) -> tuple[list[tuple[str, str, list[int]]], str]:
    """The distinct patterns of a lane, lettered by how often they play, and the lane as runs of letters.

    Returns ([(letter, pattern, bars)], '1-7 A, 8 B, 9-15 A, 16 B'). A bar with nothing in it has no letter.
    With `rhythm` every mark counts the same (x): two bars of a bass or music part are one pattern when their
    notes start in the same slots, whatever was soft, high or a chord.
    """
    if rhythm:
        rows = ["".join("." if c == "." else "x" for c in r) for r in rows]
    count: dict[str, list[int]] = {}
    for i, r in enumerate(rows):
        if set(r) <= {"."} or (on is not None and not on[i]):
            continue
        count.setdefault(r, []).append(i + 1)
    order = sorted(count.items(), key=lambda kv: (-len(kv[1]), kv[1][0]))
    letters = {}
    for i, (pat, _) in enumerate(order):
        letters[pat] = chr(ord("A") + i) if i < 26 else "?"
    runs: list[list] = []
    for i, r in enumerate(rows):
        letter = letters.get(r) if (on is None or on[i]) else None
        if letter is None:
            continue
        if runs and runs[-1][2] == letter and runs[-1][1] == i:
            runs[-1][1] = i + 1
        else:
            runs.append([i + 1, i + 1, letter])
    line = ", ".join(f"{a} {c}" if a == b else f"{a}-{b} {c}" for a, b, c in runs)
    return [(letters[p], p, bars) for p, bars in order], line


def hits_in(row: str) -> int:
    return sum(1 for c in row if c != ".")


def chord_runs(chords: list[str]) -> list[tuple[str, int]]:
    out: list[list] = []
    for c in chords:
        for part in c.split(">"):
            share = 1 / len(c.split(">"))
            if out and out[-1][0] == part:
                out[-1][1] += share
            else:
                out.append([part, share])
    return [(c, n) for c, n in out if c != "-"]


def form(table: dict) -> dict:
    """Whether the track has a form to copy, read from layers and patterns and not from the mix level alone.

    A track has form when something about it is different in one stretch of bars from another: a layer that
    enters or leaves, a stem or a band of the music stem that steps 6 dB or more, a block of bars that is
    2 dB or more louder than another, or a part whose rhythm is at least twice as busy in one 4-bar block as
    in another. A loop has none of these: every row of its bar map reads the same from bar 3 to the last.
    The first two bars and the final bar are left out: a pickup into a loop is not a form, and every track ends.
    A drum lane that comes or goes is shown among the moves and is not counted here: on separated stems a
    lane's reading changes from one split to the next, and a form has to be there in both.
    """
    act = active(table)
    n = bars_of(table)
    mv = [m for m in moves(table, act) if 3 <= m["bar"] < n]
    layer_bars = sorted({m["bar"] for m in mv if [k for k in m["enters"] + m["leaves"] if k not in DRUM_LANES]})
    step_bars = sorted({m["bar"] for m in mv if m["steps"]} - set(layer_bars))
    rng = block_range(table)
    busy = []
    for lane in ("bass", "other"):
        stem = lane
        counts = [hits_in(r) for r, a in zip(table["lanes"][lane], act[stem])]
        blocks = [sum(counts[i:i + 4]) / 4 for i in range(0, n - 3, 4) if any(act[stem][i:i + 4])]
        if blocks and max(blocks) >= 2 * max(min(blocks), 0.5) and max(blocks) - min(blocks) >= 3:
            busy.append((lane, round(min(blocks), 1), round(max(blocks), 1)))
    facts = []
    if layer_bars:
        facts.append(f"a stem or a band of the music stem enters or leaves at bar {ranges(layer_bars)}")
    if step_bars:
        facts.append(f"a stem or band steps 6 dB or more at bar {ranges(step_bars)}")
    if rng >= 2:
        facts.append(f"the loudest 4-bar block of the mix is {rng} dB over the quietest")
    for lane, lo, hi in busy:
        facts.append(f"the {say(lane)} plays {lo} notes a bar in its thinnest 4-bar block and {hi} in its busiest")
    stem_bars = [m["bar"] for m in mv if [k for k in m["enters"] + m["leaves"] if k in STEMS]]
    weak = bool(facts) and not stem_bars and rng < 2
    on = held(act)
    return {"has": bool(facts), "onlyInside": weak, "facts": facts, "blockRangeDb": rng,
            "everythingOn": round(sum(all(on[k][i] for k in (*STEMS, *BANDS) if any(on[k])) for i in range(n)) / n, 2)}


# ---------------------------------------------------------------- printing

def clock(seconds: float) -> str:
    return f"{int(seconds // 60)}:{int(seconds % 60):02d}"


def db(x: float, width: int = 4) -> str:
    return ("--" if x <= FLOOR else f"{x:.0f}").rjust(width)


LEGEND = """Levels are dB under the loudest bars of the mix; -- is silence. music is the stem that is neither drums nor bass,
and low, lmid, hmid, high are that stem alone in four bands (40-250 Hz, 250-1k, 1-4k, 4-11k): a band that
comes or goes is an instrument, or a register of one, entering or leaving.
Patterns are 16 slots a bar. kick, snare, hat: x a hit, o a soft one (a ghost, or bleed from another drum).
The snare lane is snares, claps and rims together; the hat lane is every short bright sound.
bass: x a note starts, o a soft one (a ghost note, or the kick in a separated stem), ^ a note 7 semitones or
more above the bar's lowest. A bass with level and no mark is holding a note from before. music: x one or two
notes start, X three or more together (a chord, a stab). A pattern is a rhythm: no pitch is in it. On
separated stems a bass or music mark is good to a 16th either side."""


def head(table: dict) -> str:
    g = table["grid"]
    src = {"card": "the grid is the card's", "given": "the grid is the tempo you gave", "estimated": "the grid was ESTIMATED from the audio: check it against the patterns before trusting a slot"}.get(g.get("from", ""), "")
    line = f"{table['name']}: {g['bars']} bars at {g['bpm']:g} BPM, a bar is {g['barSeconds']:.3f} s, bar 1 starts at {g['firstDownbeatSeconds']:.2f} s; {table['seconds']:g} s read; {src}"
    if g.get("from") == "estimated":
        line += f" (beat margin {g.get('beatMargin')}, bar-1 margin {g.get('downbeatMargin')}: under 1.3 and under 0.1 are coin tosses)"
    return line + f"\nstems: {table['stems']['kind']} ({table['stems']['note']})"


def bar_rows(table: dict) -> list[str]:
    lv, lanes, g = table["levels"], table["lanes"], table["grid"]
    vocals = "vocals" in lv
    out = ["bar  time |  mix drum bass musi" + (" voc " if vocals else "") + " |  low lmid hmid high | chord   | kick             snare            hat              | bass             | music"]
    for i in range(g["bars"]):
        t = g["firstDownbeatSeconds"] + i * g["barSeconds"]
        out.append(f"{i + 1:3d} {clock(t):>5} | " + "".join(db(lv[k][i]) + " " for k in ("mix", *STEMS)).rstrip() + (" " + db(lv["vocals"][i]) if vocals else "")
                   + " | " + " ".join(db(lv[k][i]) for k in BANDS) + f" | {table['chords'][i]:<7} | "
                   + " ".join(lanes[k][i] for k in DRUM_LANES) + f" | {lanes['bass'][i]} | {lanes['other'][i]}")
    return out


def format_barmap(table: dict, legend: bool = True) -> str:
    act = active(table)
    n = bars_of(table)
    out = [head(table), ""]
    if legend:
        out += [LEGEND, ""]
    out += bar_rows(table)

    out += ["", "Sections (runs of bars with the same stems playing)"]
    for s in sections(table, act):
        span = str(s["start"]) if s["start"] == s["end"] else f"{s['start']}-{s['end']}"
        out.append(f"  {span:<7} {' + '.join(say(k) for k in s['stems']) or 'nothing':<22} mix {s['mixDb']:.0f} dB")

    out += ["", "Where each layer plays (bars)"]
    for k in LAYERS:
        out.append(f"  {say(k):<6} {where(act[k])}")

    mv = moves(table, act)
    out += ["", "Moves (a stem enters or leaves; a band does for 2 bars or more, a drum lane for 4; a stem or band steps 6 dB; the mix steps 3 dB)"]
    for m in mv:
        parts = []
        if m["enters"]:
            parts.append("in: " + ", ".join(say(k) for k in m["enters"]))
        if m["leaves"]:
            parts.append("out: " + ", ".join(say(k) for k in m["leaves"]))
        parts += [f"{say(k)} {d:+.0f} dB" for k, d in m["steps"]]
        out.append(f"  bar {m['bar']:<3} {'; '.join(parts) or 'the mix alone'}; mix {m['mixStepDb']:+.1f} dB")
    if not mv:
        out.append("  none")
    big = sorted(mv, key=lambda m: -abs(m["mixStepDb"]))[:2]
    if big:
        out.append("  the biggest: " + ", ".join(f"bar {m['bar']} ({m['mixStepDb']:+.1f} dB)" for m in big) + f"; 4-bar blocks of the mix span {block_range(table)} dB")

    out += ["", "Patterns that repeat (a letter is one bar pattern, for bass and music its rhythm alone; then the lane as runs of bars)"]
    for lane in LANES:
        stem_on = act["drums"] if lane in DRUM_LANES else act[lane]
        pats, line = pattern_runs(table["lanes"][lane], stem_on, lane not in DRUM_LANES)
        if not pats:
            out.append(f"  {say(lane):<6} nothing")
            continue
        shown = [p for p in pats if len(p[2]) >= 2][:4] or pats[:1]
        once = len(pats) - len(shown)
        out.append(f"  {say(lane):<6} " + "   ".join(f"{letter} {pat} x{len(bars)}" for letter, pat, bars in shown) + (f"   and {once} more, each in a bar or two" if once else ""))
        if len(pats) <= 8:
            out.append(f"         {line}")
        else:
            out.append(f"         {len(pats)} different bars in {sum(stem_on)}: no loop is repeated exactly (a played part, or a reading that wobbles)")

    runs = chord_runs(table["chords"])
    out += ["", "Chords (a triad fitted to each bar: trust how long one holds more than its name)"]
    if runs:
        out.append("  " + " | ".join(f"{c} {n:g}" for c, n in runs))
        held = sum(n for _, n in runs)
        out.append(f"  {held / len(runs):.2f} bars a chord, {len(set(c for c, _ in runs))} different")
    else:
        out.append("  nothing pitched to read")

    e = table["ending"]
    how = {"hard": "it plays to the last moment and stops", "ring": f"a last hit is left to ring for {e['tailSeconds']:g} s", "fade": f"the level comes down over the last {e['tailSeconds']:g} s"}[e["type"]]
    last = [say(k) for k in STEMS if act[k][n - 1]]
    out += ["", f"Ending: {e['type']} ({how}). The last bar holds {', '.join(last) or 'nothing loud'}."]

    f = form(table)
    out.append("")
    if not f["has"]:
        out.append(f"Form: NONE. After its first two bars nothing enters, leaves or steps: every stem and band plays to the end at one level, on one rhythm ({f['blockRangeDb']} dB between 4-bar blocks). This is a loop. It has no arrangement to copy: choose another track.")
    else:
        kind = "has form, but only inside the stems (no stem enters or leaves and the mix level never moves: the form is in the music stem's level and bands and in the patterns, so read those rows)" if f["onlyInside"] else "has form"
        out.append(f"Form: {kind}. Everything plays at once in {round(f['everythingOn'] * 100)} % of the bars.")
        out += [f"  - {x}" for x in f["facts"]]
    return "\n".join(out)


# ---------------------------------------------------------------- two tables side by side

def parse_map(text: str | None, mine: int, theirs: int) -> list[int | None]:
    """Which bar of the reference each of your bars is laid beside.

    '1-4=1-4,5-12=5-8,24=16': your bars 1-4 beside its 1-4, your 5-12 stretched over its 5-8, your 24 beside
    its 16. With no map the whole piece is stretched over the whole reference.
    """
    out: list[int | None] = [None] * mine
    for part in (text or f"1-{mine}=1-{theirs}").split(","):
        left, _, right = part.strip().partition("=")
        a0, _, a1 = left.partition("-")
        b0, _, b1 = right.partition("-")
        try:
            a0, a1, b0, b1 = int(a0), int(a1 or a0), int(b0), int(b1 or b0)
        except ValueError:
            raise ValueError(f"cannot read '{part}' in --map: write it as yours=reference, like 5-12=5-8") from None
        if not (1 <= a0 <= a1 <= mine and 1 <= b0 <= b1 <= theirs):
            raise ValueError(f"'{part}' in --map names a bar outside the piece (1-{mine}) or the reference (1-{theirs})")
        for i in range(a0, a1 + 1):
            out[i - 1] = b0 + (i - a0) * (b1 - b0 + 1) // (a1 - a0 + 1)
    return out


def facts(table: dict) -> dict:
    """The numbers of one table that the compare lays beside another's."""
    act = active(table)
    lv, lanes = table["levels"], table["lanes"]
    n = bars_of(table)
    out: dict = {"bars": n}
    for k in (*STEMS, *BANDS):
        out[f"on.{k}"] = sum(act[k]) / n
        heard = [lv[k][i] for i in range(n) if act[k][i]]
        out[f"range.{k}"] = percentile(heard, 90) - percentile(heard, 10) if len(heard) >= 4 else None
        on = [i for i in range(n) if act[k][i]]
        out[f"first.{k}"] = (on[0] / n) if on else None
    f = form(table)
    out["everythingOn"] = f["everythingOn"]
    out["blockRange"] = f["blockRangeDb"]
    both = lambda a, b: [lv[a][i] - lv[b][i] for i in range(n) if act[a][i] and act[b][i]]  # noqa: E731
    out["bassVsDrums"] = median(both("bass", "drums")) if both("bass", "drums") else None
    out["musicVsDrums"] = median(both("other", "drums")) if both("other", "drums") else None
    out["musicVsBass"] = median(both("other", "bass")) if both("other", "bass") else None
    mv = [m for m in moves(table, act) if m["bar"] < n]
    out["movesPer8"] = len(mv) / n * 8
    out["layerMovesPer8"] = len([m for m in mv if [k for k in m["enters"] + m["leaves"] if k not in DRUM_LANES]]) / n * 8
    runs = chord_runs(table["chords"])
    out["barsPerChord"] = sum(c for _, c in runs) / len(runs) if runs else None
    out["chords"] = len(set(c for c, _ in runs)) if runs else None
    for lane in LANES:
        stem_on = act["drums"] if lane in DRUM_LANES else act[lane]
        rows = [r for r, a in zip(lanes[lane], stem_on) if a]
        out[f"hits.{lane}"] = median([hits_in(r) for r in rows]) if rows else None
        out[f"slots.{lane}"] = sum(1 for s in range(16) if sum(r[s] != "." for r in rows) >= max(1, len(rows) / 4)) if rows else None
        pats, _ = pattern_runs(lanes[lane], stem_on, lane not in DRUM_LANES)
        out[f"patterns.{lane}"] = len(pats) / max(1, len(rows)) * 8 if rows else None
    snare = [r for r, a in zip(lanes["snare"], act["drums"]) if a]
    marks = sum(hits_in(r) for r in snare)
    out["snareOffBackbeat"] = sum(1 for r in snare for s, c in enumerate(r) if c != "." and s not in (4, 12)) / marks if marks else None
    kick_slots = [{s for s, c in enumerate(r) if c == "x"} for r in lanes["kick"]]
    bass_marks = [(i, s) for i, r in enumerate(lanes["bass"]) for s, c in enumerate(r) if c != "." and act["bass"][i]]
    out["bassOnKick"] = sum(1 for i, s in bass_marks if s in kick_slots[i]) / len(bass_marks) if bass_marks else None
    out["ending"] = table["ending"]["type"]
    return out


ROWS = [
    # key, label, kind (share / db / num / word), the gap that matters, rows a separated stem blurs
    ("everythingOn", "bars with every stem and band on", "share", 0.2, True),
    ("on.drums", "drums play in", "share", 0.15, False),
    ("on.bass", "bass plays in", "share", 0.15, False),
    ("on.other", "music plays in", "share", 0.15, False),
    ("on.low", "music, low band, plays in", "share", 0.2, True),
    ("on.lowMid", "music, low-mid band, plays in", "share", 0.2, True),
    ("on.highMid", "music, high-mid band, plays in", "share", 0.2, True),
    ("on.high", "music, high band, plays in", "share", 0.2, True),
    ("first.drums", "drums enter at (share of the length)", "share", 0.1, False),
    ("first.bass", "bass enters at", "share", 0.1, False),
    ("first.other", "music enters at", "share", 0.1, False),
    ("blockRange", "4-bar blocks of the mix span", "db", 3.0, False),
    ("layerMovesPer8", "bars where a stem or band enters or leaves, per 8", "num", 0.75, True),
    ("movesPer8", "bars with any move, per 8", "num", 1.5, True),
    ("range.drums", "drums, level range over their bars", "db", 4.0, False),
    ("range.bass", "bass, level range over its bars", "db", 4.0, True),
    ("range.other", "music, level range over its bars", "db", 4.0, True),
    ("bassVsDrums", "bass against drums", "db", 4.0, True),
    ("musicVsDrums", "music against drums", "db", 4.0, True),
    ("musicVsBass", "music against bass", "db", 4.0, True),
    ("barsPerChord", "bars a chord", "num", 0.75, False),
    ("chords", "different chords", "num", 2.0, False),
    ("hits.kick", "kick hits a bar", "num", 1.5, False),
    ("hits.snare", "snare hits a bar", "num", 1.5, True),
    ("hits.hat", "hat hits a bar", "num", 3.0, True),
    ("snareOffBackbeat", "snare hits off beats 2 and 4", "share", 0.2, True),
    ("hits.bass", "bass notes a bar", "num", 3.0, True),
    ("slots.bass", "16th slots the bass uses", "num", 4.0, True),
    ("bassOnKick", "bass notes that start with a kick", "share", 0.2, True),
    ("hits.other", "music onsets a bar", "num", 3.0, True),
    ("slots.other", "16th slots the music uses", "num", 4.0, True),
    ("patterns.kick", "different kick bars per 8", "num", 2.0, False),
    ("patterns.snare", "different snare bars per 8", "num", 3.0, True),
    ("ending", "ending", "word", None, False),
]


def show(kind: str, v) -> str:
    if v is None:
        return "-"
    if kind == "share":
        return f"{round(v * 100)} %"
    if kind == "db":
        return f"{v:.1f} dB"
    if kind == "word":
        return str(v)
    return f"{v:.1f}" if abs(v - round(v)) > 0.05 else str(int(round(v)))


def differences(mine: dict, ref: dict) -> list[str]:
    """Sentences for the gaps a producer should act on, the largest structural ones first."""
    a, b = facts(mine), facts(ref)
    out = []
    if b["everythingOn"] <= 0.8 and a["everythingOn"] >= b["everythingOn"] + 0.2:
        out.append(f"Everything is on in {round(a['everythingOn'] * 100)} % of your bars and {round(b['everythingOn'] * 100)} % of the reference's: your arrangement never thins the way it does. Find the bars where a stem or a band of its music stem is out, and take parts out of yours there.")
    for k in (*STEMS, *BANDS):
        x, y = a[f"on.{k}"], b[f"on.{k}"]
        name = f"The {say(k)}" if k in STEMS else f"The {say(k)} band of the music"
        play, enter = ("play", "enter") if k == "drums" else ("plays", "enters")
        if y == 0 and x >= 0.2:
            out.append(f"{name} {play} in {round(x * 100)} % of your bars and in none of the reference's: yours has a register the reference leaves empty.")
        elif y <= 0.85 and x >= y + 0.2:
            out.append(f"{name} {play} in {round(x * 100)} % of your bars and {round(y * 100)} % of the reference's: yours is held on where the reference rests it.")
        elif x <= 0.85 and y >= x + 0.2:
            out.append(f"{name} {play} in {round(x * 100)} % of your bars and {round(y * 100)} % of the reference's: yours is missing where the reference has it.")
        fx, fy = a[f"first.{k}"], b[f"first.{k}"]
        if k in STEMS and fx is not None and fy is not None and abs(fx - fy) >= 0.1:
            out.append(f"{name} {enter} {round(fx * 100)} % of the way into your piece and {round(fy * 100)} % of the way into the reference.")
    if b["layerMovesPer8"] >= 0.5 and a["layerMovesPer8"] < b["layerMovesPer8"] / 2:
        out.append(f"A stem or band enters or leaves in {b['layerMovesPer8']:.1f} bars per 8 of the reference and {a['layerMovesPer8']:.1f} of yours: it changes by whole layers and yours does not.")
    if a["layerMovesPer8"] >= 2 * max(b["layerMovesPer8"], 0.5):
        out.append(f"A stem or band enters or leaves in {a['layerMovesPer8']:.1f} bars per 8 of yours and {b['layerMovesPer8']:.1f} of the reference: yours toggles parts more often than it does.")
    if abs(a["blockRange"] - b["blockRange"]) >= 3:
        out.append(f"4-bar blocks of your mix span {a['blockRange']} dB and the reference's {b['blockRange']} dB: " + ("your piece has less contrast." if a["blockRange"] < b["blockRange"] else "your piece has more contrast than it."))
    for key, name in (("musicVsDrums", "music sits"), ("bassVsDrums", "bass sits"), ("musicVsBass", "music sits")):
        x, y = a[key], b[key]
        against = "the bass" if key == "musicVsBass" else "the drums"
        if x is not None and y is not None and abs(x - y) >= 4:
            out.append(f"Your {name} {x:+.0f} dB against {against}; the reference's {y:+.0f} dB: yours is {abs(x - y):.0f} dB {'louder' if x > y else 'quieter'} in the balance.")
    for k in ("other", "bass"):
        x, y = a[f"range.{k}"], b[f"range.{k}"]
        if x is not None and y is not None and y >= 6 and x < y / 2:
            out.append(f"The reference's {say(k)} moves over {y:.0f} dB across the bars it plays in and yours over {x:.0f} dB: yours is one level throughout.")
    x, y = a["barsPerChord"], b["barsPerChord"]
    if x is not None and y is not None and (x < y / 1.5 or x > y * 1.5) and abs(x - y) >= 0.75:
        out.append(f"A chord holds {x:.1f} bars in yours and {y:.1f} in the reference.")
    for lane, gap in (("kick", 1.5), ("snare", 1.5), ("hat", 3), ("bass", 3), ("other", 3)):
        x, y = a[f"hits.{lane}"], b[f"hits.{lane}"]
        if x is not None and y is not None and abs(x - y) >= gap and (x < y / 1.5 or x > y * 1.5):
            out.append(f"The {say(lane)} plays {show('num', x)} {'hits' if lane in DRUM_LANES else 'onsets'} a bar in yours and {show('num', y)} in the reference.")
        if (x is None) != (y is None):
            out.append(f"The {say(lane)} lane is {'empty' if x is None else 'there'} in yours and {'empty' if y is None else 'there'} in the reference.")
    x, y = a["bassOnKick"], b["bassOnKick"]
    if x is not None and y is not None and x >= y + 0.2:
        out.append(f"{round(x * 100)} % of your bass notes start with a kick, {round(y * 100)} % of the reference's: your bass sits on the kick more than it does.")
    if a["ending"] != b["ending"]:
        out.append(f"Your ending is {a['ending']}; the reference's is {b['ending']}.")
    return out


def format_compare(mine: dict, ref: dict, bar_map: str | None = None) -> str:
    n, m = bars_of(mine), bars_of(ref)
    beside = parse_map(bar_map, n, m)
    out = ["YOURS      " + head(mine), "REFERENCE  " + head(ref), ""]
    a_true, b_true = mine["stems"]["kind"] == "true", ref["stems"]["kind"] == "true"
    if a_true != b_true:
        sep = "the reference's" if a_true else "yours"
        out += [f"One side has true stems and the other separated ones ({sep} came from a splitter). A separated stem holds some of",
                "the others, so on that side: a stem or band reads about -40 dB where a true stem reads silence; soft drum hits",
                "(o) and extra snare and hat hits can be another drum; the bass row can hold kick; a band of the music stem can",
                "hold cymbal wash. Rows marked ~ below are the ones this touches. Entries, exits and steps of 6 dB survive it.", ""]
    elif not a_true:
        out += ["Both sides are separated stems: the same bleed on both, so the rows compare like with like.", ""]
    out += [f"Bar by bar, your bars beside the reference's ({'your map' if bar_map else f'no --map given: your {n} bars stretched over its {m}'}). Levels in dB under each one's own loudest bars.", ""]
    out.append("yours     |  mix drum bass musi |  low lmid hmid high | chord   || ref  |  mix drum bass musi |  low lmid hmid high | chord")
    la, lb = mine["levels"], ref["levels"]
    for i in range(n):
        j = beside[i]
        left = f"{i + 1:3d} {clock(mine['grid']['firstDownbeatSeconds'] + i * mine['grid']['barSeconds']):>5} | " + " ".join(db(la[k][i]) for k in ("mix", *STEMS)) + " | " + " ".join(db(la[k][i]) for k in BANDS) + f" | {mine['chords'][i]:<7}"
        right = "   - |" if j is None else f" {j:3d} | " + " ".join(db(lb[k][j - 1]) for k in ("mix", *STEMS)) + " | " + " ".join(db(lb[k][j - 1]) for k in BANDS) + f" | {ref['chords'][j - 1]}"
        out.append(f"{left} ||{right}")
    unused = sorted(set(range(1, m + 1)) - {j for j in beside if j})
    if unused:
        out.append(f"reference bars with none of yours beside them: {ranges(unused)}")

    out += ["", "Patterns, lane by lane (16 slots a bar; letters are each side's own)"]
    for lane in LANES:
        for who, t in (("yours", mine), ("ref", ref)):
            on = active(t)["drums" if lane in DRUM_LANES else lane]
            pats, line = pattern_runs(t["lanes"][lane], on, lane not in DRUM_LANES)
            shown = [p for p in pats if len(p[2]) >= 2][:3] or pats[:1]
            text = "   ".join(f"{letter} {pat} x{len(bars)}" for letter, pat, bars in shown) if pats else "nothing"
            more = f"   ({len(pats)} different bars)" if len(pats) > len(shown) else ""
            out.append(f"  {say(lane):<6} {who:<6} {text}{more}")
            if pats and len(pats) <= 6:
                out.append(f"  {'':<13} {line}")

    fa, fb = facts(mine), facts(ref)
    out += ["", f"{'':2}{'':<50} {'yours':>9} {'reference':>10}"]
    for key, label, kind, gap, blurred in ROWS:
        x, y = fa[key], fb[key]
        far = (x != y) if kind == "word" else (x is not None and y is not None and gap is not None and abs(x - y) >= gap)
        mark = "~" if blurred and a_true != b_true else " "
        out.append(f"{mark} {label:<50} {show(kind, x):>9} {show(kind, y):>10}{'   <<' if far else ''}")
    out.append("  << marks a row where the two are far apart. A gap is a question, not an order: the reference is one track.")

    diff = differences(mine, ref)
    out += ["", "Differences that matter"]
    out += [f"  - {d}" for d in diff] or ["  none of the structural rows is far apart"]
    return "\n".join(out)
