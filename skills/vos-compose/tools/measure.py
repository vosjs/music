"""Audio in, a bar table out: the reading of one track or one render that `barmap.py` prints.

Needs the tools environment (setup.sh): numpy, scipy, librosa, soundfile and basic-pitch. It splits nothing:
the stems come from the caller, whatever made them.

A table is plain JSON. Per bar it holds the level of the mix, of each stem and of four bands of the music
stem, a chord, and a 16-slot pattern for the kick, the snare, the hat, the bass and the music stem.
"""
from __future__ import annotations

import contextlib
import csv
import hashlib
import io
import json
import logging
import math
import os
import warnings
from pathlib import Path

import numpy as np

TABLE_VERSION = 1
SR_HI = 44100  # drums are read here: the hat band runs to 16 kHz
SR = 22050  # levels, chroma, bass and the music stem
STEMS = ("drums", "bass", "other")
AUDIO = (".wav", ".flac", ".mp3", ".ogg", ".aiff", ".aif")
BANDS = {"low": (40, 250), "lowMid": (250, 1000), "highMid": (1000, 4000), "high": (4000, 11000)}
NOTE = "C C# D Eb E F F# G Ab A Bb B".split()
FLOOR = -60.0
TARGET_LUFS = -16.0
# basic-pitch settings per stem: the frequency range keeps the bass reading out of the music stem's and back
PITCHED = {
    "bass": dict(onset_threshold=0.5, frame_threshold=0.3, minimum_note_length=70, minimum_frequency=28, maximum_frequency=330),
    "other": dict(onset_threshold=0.5, frame_threshold=0.3, minimum_note_length=70, minimum_frequency=70, maximum_frequency=4200),
}


class ReadError(Exception):
    pass


# ---------------------------------------------------------------- files

def find_stems(folder: Path) -> dict[str, Path]:
    """The stem files under a folder, wherever a splitter put them: drums, bass, other, and vocals if there."""
    found: dict[str, list[Path]] = {}
    for p in sorted(folder.rglob("*")):
        if p.is_file() and p.suffix.lower() in AUDIO and p.stem.lower() in (*STEMS, "vocals"):
            found.setdefault(p.stem.lower(), []).append(p)
    problems = [f"no {k} file" for k in STEMS if k not in found] + [f"{len(v)} files named {k}: {', '.join(str(x) for x in v)}" for k, v in found.items() if len(v) > 1]
    if problems:
        raise ReadError(f"{folder} does not hold one set of stems ({'; '.join(problems)}). It needs drums, bass and other as wav, flac or mp3, in one folder at any depth.")
    return {k: v[0] for k, v in found.items()}


def true_stems(folder: Path) -> dict | None:
    """What the engine wrote beside its own stems (render --stems groups), or None for stems from a splitter."""
    f = folder / "stems.json"
    if not f.exists():
        return None
    try:
        info = json.loads(f.read_text())
    except ValueError:
        return None
    return info if info.get("by") == "groups" else None


def load_mono(path: Path, sr: int) -> np.ndarray:
    import librosa
    import soundfile as sf

    try:
        y, file_sr = sf.read(str(path), dtype="float32", always_2d=True)
    except Exception as e:  # noqa: BLE001  (soundfile raises its own type; the message is what matters)
        raise ReadError(f"cannot read {path}: {e}") from e
    y = y.mean(1)
    return y if file_sr == sr else librosa.resample(y, orig_sr=file_sr, target_sr=sr)


def fingerprint(paths: list[Path]) -> str:
    h = hashlib.sha256()
    for p in paths:
        st = p.stat()
        h.update(f"{p.resolve()}|{st.st_size}|{st.st_mtime_ns}\n".encode())
    return h.hexdigest()[:16]


# ---------------------------------------------------------------- level

def loudness(y: np.ndarray, sr: int) -> float:
    """Integrated loudness of a mono signal in LUFS (ITU-R BS.1770: K-weighting, 400 ms blocks, two gates)."""
    import scipy.signal as ss

    k = math.tan(math.pi * 1681.974450955533 / sr)
    vh = 10 ** (3.999843853973347 / 20)
    vb = vh ** 0.4996667741545416
    q = 0.7071752369554196
    a0 = 1 + k / q + k * k
    shelf = ([(vh + vb * k / q + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0], [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0])
    k = math.tan(math.pi * 38.13547087602444 / sr)
    q = 0.5003270373238773
    a0 = 1 + k / q + k * k
    high = ([1, -2, 1], [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0])
    z = ss.lfilter(*high, ss.lfilter(*shelf, y.astype(np.float64)))
    n, hop = int(0.4 * sr), int(0.1 * sr)
    if len(z) < n:
        return -70.0
    ms = np.array([np.mean(z[i:i + n] ** 2) for i in range(0, len(z) - n + 1, hop)])
    lk = -0.691 + 10 * np.log10(ms + 1e-12)
    keep = ms[lk > -70]
    if not len(keep):
        return -70.0
    rel = -0.691 + 10 * np.log10(keep.mean()) - 10
    keep = ms[(lk > -70) & (lk > rel)]
    return float(-0.691 + 10 * np.log10(keep.mean())) if len(keep) else -70.0


def bar_db(y: np.ndarray, edges: np.ndarray, sr: int, band: tuple[int, int] | None = None) -> np.ndarray:
    import scipy.signal as ss

    if band is not None:
        y = ss.sosfilt(ss.butter(4, band, btype="band", fs=sr, output="sos"), y)
    out = []
    for a, b in zip(edges[:-1], edges[1:]):
        s = y[max(0, int(a * sr)):max(0, int(b * sr))]
        out.append(10 * np.log10(np.mean(s.astype(np.float64) ** 2) + 1e-12) if len(s) else -120.0)
    return np.array(out)


# ---------------------------------------------------------------- hits and notes

def drum_hits(y: np.ndarray, sr: int) -> list[tuple[str, float, float]]:
    """Kick, snare and hat onsets of a drum stem as (lane, seconds, level in dB), from the rise of three bands.

    kick 40-120 Hz, snare 1.2-5 kHz, hat 7-16 kHz. A snare needs a burst that lasts (a kick's click in that
    band is gone in 35 ms) and that the hat band does not explain, or a body hit at 150-400 Hz with it. The
    snare lane is therefore snares, claps and rims together, and the hat lane every bright short sound.
    """
    import librosa

    hop = 256
    lead = 16 * hop  # silence in front, so a hit on the very first sample still has something to rise from
    y = np.concatenate([np.zeros(lead, dtype=y.dtype), y])
    S = np.abs(librosa.stft(y, n_fft=2048, hop_length=hop)) ** 2
    freqs = librosa.fft_frequencies(sr=sr, n_fft=2048)
    fr = sr / hop
    env = {k: 10 * np.log10(S[(freqs >= lo) & (freqs < hi)].sum(0) + 1e-10)
           for k, (lo, hi) in {"kick": (40, 120), "body": (150, 400), "snare": (1200, 5000), "hat": (7000, 16000)}.items()}

    def picks(e: np.ndarray, min_gap: float, under_top: float) -> list[tuple[int, float]]:
        flux = np.maximum(0, np.diff(e, prepend=e[0]))
        rise = flux + np.roll(flux, 1) + np.roll(flux, 2)  # an attack is fast: its rise over three frames
        med = np.median(rise)
        mad = np.median(np.abs(rise - med)) + 1e-6
        need = max(med + 2.0 * 1.4826 * mad, 4.0)
        top = np.percentile(e, 99)
        w = max(1, int(min_gap * fr))
        out = []
        for p in librosa.util.peak_pick(rise, pre_max=w, post_max=w, pre_avg=w * 2, post_avg=w, delta=0.5, wait=w):
            level = float(e[p:p + int(0.03 * fr) + 1].max())
            if rise[p] >= need and level >= top - under_top:
                out.append((int(p), level))
        return out

    at = lambda p: max(0.0, (p - 1 - 16) / fr)  # noqa: E731
    kicks = picks(env["kick"], 0.07, 30)
    hits = [("kick", at(p), lv) for p, lv in kicks]
    hits += [("hat", at(p), lv) for p, lv in picks(env["hat"], 0.045, 30)]
    near = int(0.03 * fr) + 1
    for p, lv in picks(env["snare"], 0.07, 25):
        if p <= 3 or p + 15 >= len(env["snare"]):
            continue
        rise_of = lambda k: float(np.max(np.diff(env[k][p - 3:p + 2])))  # noqa: E731
        sustain = float(env["snare"][p + 5:p + 15].mean() - env["snare"][p:p + 4].max())
        # a kick's own click: it lands with a kick and is 6 dB down within 35 ms, where a snare or a clap still rings
        click = any(abs(p - k) <= near for k, _ in kicks) and lv - float(env["snare"][p + 3:p + 9].mean()) > 6
        if sustain > -15 and not click and (rise_of("snare") > rise_of("hat") + 1.0 or rise_of("body") > 6):
            hits.append(("snare", at(p), lv))
    return sorted(hits, key=lambda h: h[1])


_MODEL = None


def pitched_notes(path: Path, stem: str) -> list[tuple[float, float, int, float]]:
    """Notes of a bass or music stem as (seconds, length, MIDI pitch, strength 0-1), read by basic-pitch."""
    global _MODEL
    logging.getLogger().setLevel(logging.ERROR)
    with warnings.catch_warnings(), contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        warnings.simplefilter("ignore")
        from basic_pitch import ICASSP_2022_MODEL_PATH
        from basic_pitch.inference import Model, predict

        if _MODEL is None:
            _MODEL = Model(ICASSP_2022_MODEL_PATH)
        _, _, notes = predict(str(path), _MODEL, melodia_trick=True, multiple_pitch_bends=False, **PITCHED[stem])
    return sorted((float(s), float(e - s), int(p), float(a)) for s, e, p, a, _ in notes)


# ---------------------------------------------------------------- the grid

def estimate_grid(x: dict[str, np.ndarray], hits: list[tuple[str, float, float]], bass: list[tuple[float, float, int, float]], bpm: float | None) -> dict:
    """A straight grid for audio that came with none: the tempo, where the beat falls, and which beat is 1.

    The tempo is librosa's, refined so that onsets pile up on one 16th grid. The beat is the 16th phase that
    holds the most kick, snare and bass onsets. Bar 1 is the beat phase that puts kicks and bass notes on 1 and
    snares on 2 and 4. Each step can be wrong, and the margins say how close the runner-up was.
    """
    import librosa

    mix = x["mix"]
    hop = 256
    env = librosa.onset.onset_strength(y=mix, sr=SR, hop_length=hop)
    t = librosa.frames_to_time(np.arange(len(env)), sr=SR, hop_length=hop)
    dur = len(mix) / SR
    if bpm is None:
        guess = float(np.atleast_1d(librosa.beat.beat_track(onset_envelope=env, sr=SR, hop_length=hop, tightness=100)[0])[0])
        while guess < 70:
            guess *= 2
        while guess > 180:
            guess /= 2
        best = (-1.0, guess)
        for cand in np.arange(guess * 0.96, guess * 1.04, 0.01):
            step = 15 / cand  # a 16th
            ph = (t % step) / step * 2 * np.pi
            sharp = float(np.abs(np.sum(env * np.exp(1j * ph))) / (env.sum() + 1e-9))
            if sharp > best[0]:
                best = (sharp, float(cand))
        sharp, bpm = best
    else:
        sharp = float("nan")
    beat = 60 / bpm
    weight = {"kick": 2.0, "snare": 1.0}
    onsets = [(tt, weight[lane]) for lane, tt, _ in hits if lane in weight] + [(tt, 1.0) for tt, _, _, _ in bass]
    if not onsets:
        onsets = [(float(tt), float(e)) for tt, e in zip(t, env) if e > np.percentile(env, 95)]
    ot = np.array([o[0] for o in onsets])
    ow = np.array([o[1] for o in onsets])
    # the beat's phase: the circular mean of the onsets on the 16th grid gives the fine offset, then the
    # 16th that holds the most weight is the beat
    step = beat / 4
    ang = np.angle(np.sum(ow * np.exp(1j * 2 * np.pi * (ot % step) / step)))
    fine = (ang / (2 * np.pi) * step) % step
    slot = np.round((ot - fine) / step).astype(int)
    by16 = np.array([ow[slot % 4 == k].sum() for k in range(4)])
    k16 = int(np.argmax(by16))
    first_beat = (fine + k16 * step) % beat
    beat_margin = float(np.sort(by16)[-1] / (np.sort(by16)[-2] + 1e-9))

    def on_beat(times: np.ndarray) -> np.ndarray:
        i = np.round((times - first_beat) / beat)
        return i[np.abs(times - (first_beat + i * beat)) < beat / 8].astype(int)

    ki = on_beat(np.array([tt for lane, tt, _ in hits if lane == "kick"]))
    si = on_beat(np.array([tt for lane, tt, _ in hits if lane == "snare"]))
    bi = on_beat(np.array([tt for tt, _, _, _ in bass]))
    lv = 10 * np.log10(np.array([np.mean(mix[int(a * SR):int((a + beat) * SR)] ** 2) + 1e-12 for a in np.arange(first_beat, dur - beat, beat)]))
    jump = np.abs(np.diff(lv, prepend=lv[0]))
    scores = []
    for ph in range(4):
        s = np.sum((ki - ph) % 4 == 0) + np.sum((si - ph) % 2 == 1) - np.sum((si - ph) % 4 == 0) + 0.5 * np.sum((bi - ph) % 4 == 0)
        # a part that enters or leaves does it on a bar line: weigh the level steps of 3 dB and more
        s += 2.0 * np.sum(jump[ph::4] >= 3)
        scores.append(float(s))
    ph = int(np.argmax(scores))
    order = np.sort(scores)
    down = first_beat + ph * beat
    while down - 4 * beat >= -beat / 8:  # bar 1 is the first whole bar: a pickup shorter than a bar comes before it
        down -= 4 * beat
    return {
        "bpm": round(float(bpm), 3), "barSeconds": round(4 * beat, 4), "firstDownbeatSeconds": round(max(0.0, float(down)), 3), "from": "estimated",
        "sixteenthSharpness": None if math.isnan(sharp) else round(sharp, 3),
        "beatMargin": round(beat_margin, 2),
        "downbeatMargin": round(float((order[-1] - order[-2]) / (abs(order[-1]) + 1e-9)), 2),
    }


# ---------------------------------------------------------------- per-bar readings

TRIADS = []
for _root in range(12):
    for _suffix, _steps in (("", (0, 4, 7)), ("m", (0, 3, 7))):
        _v = np.zeros(12)
        _v[[(_root + s) % 12 for s in _steps]] = 1
        TRIADS.append((NOTE[_root] + _suffix, _v / np.linalg.norm(_v)))


def bar_chords(y: np.ndarray, edges: np.ndarray, level: np.ndarray, ref: float) -> list[str]:
    """One triad per bar, fitted to the pitch-class energy of bass plus music. `A>B` when the two halves of a
    bar fit different triads. `-` where there is nothing pitched to read."""
    import librosa

    C = librosa.feature.chroma_cqt(y=y, sr=SR, hop_length=512, bins_per_octave=36)
    t = librosa.frames_to_time(np.arange(C.shape[1]), sr=SR, hop_length=512)

    def fit(a: float, b: float) -> tuple[str, float]:
        parts = []
        for s0, s1 in zip(np.linspace(a, b, 5)[:-1], np.linspace(a, b, 5)[1:]):
            m = (t >= s0) & (t < s1)
            parts.append(C[:, m].mean(1) if m.any() else np.zeros(12))
        v = np.mean(parts, axis=0)
        v = v / (np.linalg.norm(v) + 1e-9)
        sc = [float(v @ tv) for _, tv in TRIADS]
        i = int(np.argmax(sc))
        return TRIADS[i][0], sc[i]

    out = []
    for i, (a, b) in enumerate(zip(edges[:-1], edges[1:])):
        if level[i] < ref - 40:
            out.append("-")
            continue
        whole, _ = fit(a, b)
        first, s1 = fit(a, (a + b) / 2)
        second, s2 = fit((a + b) / 2, b)
        out.append(f"{first}>{second}" if first != second and whole in (first, second) and min(s1, s2) > 0.75 else whole)
    return out


def slot_of(t: float, edges: np.ndarray, lag: float = 0.0) -> tuple[int, int] | None:
    """(bar, 16th slot) of a moment, counted from 0: the slot it is nearest to, once the part's own lateness
    is taken off."""
    t = t - lag
    b = int(np.searchsorted(edges, t + 0.03, side="right")) - 1
    if b < 0 or b >= len(edges) - 1:
        return None
    s = int(round((t - edges[b]) / (edges[b + 1] - edges[b]) * 16))
    if s == 16:
        b, s = b + 1, 0
    return (b, max(s, 0)) if b < len(edges) - 1 else None


def lateness(notes: list[tuple[float, float, int, float]], edges: np.ndarray, earliest: float) -> float:
    """How late, in seconds, a stem's transcribed notes sit against the 16th grid, as one number for the track.

    A note is found some time after it starts: a model needs a few cycles of a low pitch, a bass that a kick
    ducks comes up after the kick, and a splitter smears an attack. Read slot by slot that lateness turns an
    on-beat note into one on the next 16th. The circular mean of where the notes fall inside a 16th is that
    lateness, up to a whole 16th: `earliest` (a share of a 16th, negative) says how far ahead of the grid a
    part is allowed to be before the answer is read as late instead.
    """
    if len(notes) < 8 or len(edges) < 2:
        return 0.0
    step = float(edges[1] - edges[0]) / 16
    # the strong half only: in a separated stem the weak notes are mostly another instrument (a kick in the
    # bass stem), and they arrive on their own clock
    cut = float(np.median([n[3] for n in notes]))
    t = np.array([n[0] for n in notes if n[3] >= cut])
    w = np.array([n[3] for n in notes if n[3] >= cut])
    phase = np.angle(np.sum(w * np.exp(2j * np.pi * ((t - edges[0]) % step) / step))) / (2 * np.pi)  # -0.5 .. 0.5
    if phase < earliest:
        phase += 1
    return float(phase * step)


def drum_patterns(hits: list[tuple[str, float, float]], edges: np.ndarray) -> dict[str, list[str]]:
    """Per lane and bar, 16 slots: `x` a hit, `o` a soft one (10 dB or more under the lane's loud hits: a
    ghost, or another drum bleeding into this lane's band), `.` nothing."""
    nb = len(edges) - 1
    out = {}
    for lane in ("kick", "snare", "hat"):
        mine = [(t, lv) for ln, t, lv in hits if ln == lane]
        loud = np.percentile([lv for _, lv in mine], 90) if mine else 0.0
        rows = [["."] * 16 for _ in range(nb)]
        for t, lv in mine:
            at = slot_of(t, edges)
            if at is None:
                continue
            g = "x" if lv > loud - 10 else "o"
            if rows[at[0]][at[1]] != "x":
                rows[at[0]][at[1]] = g
        out[lane] = ["".join(r) for r in rows]
    return out


def note_patterns(notes: list[tuple[float, float, int, float]], edges: np.ndarray, stem: str) -> tuple[list[str], float]:
    """Per bar, 16 slots of where notes start, and the lateness that was taken off first (seconds).

    bass: `x` a note, `o` a soft one (under 0.6 of the bar's strongest: a ghost note, or in a separated stem the
    kick), `^` a note 7 semitones or more above the lowest note of its bar (an octave pop, a fill up high),
    `.` nothing. Notes under a third of the bar's strongest are left out. A slot's note is the lowest one found
    there: what a model hears above it is mostly its overtones.
    music: `x` one or two notes start, `X` three or more start together (a chord, a stab), `.` nothing.
    No pitch is written: the pattern is a rhythm.
    """
    nb = len(edges) - 1
    lag = lateness(notes, edges, -0.2 if stem == "bass" else -0.4)
    per_bar: list[list[tuple[int, int, float]]] = [[] for _ in range(nb)]
    for t, _, pitch, amp in notes:
        at = slot_of(t, edges, lag)
        if at is not None:
            per_bar[at[0]].append((at[1], pitch, amp))
    rows = []
    for bar in per_bar:
        row = ["."] * 16
        if stem == "bass":
            top = max((a for _, _, a in bar), default=0.0)
            lowest: dict[int, tuple[int, float]] = {}
            for s, p, a in bar:
                if a >= top / 3 and (s not in lowest or p < lowest[s][0]):
                    lowest[s] = (p, max(a, lowest.get(s, (0, 0.0))[1]))
                elif s in lowest:
                    lowest[s] = (lowest[s][0], max(a, lowest[s][1]))
            floor = min((p for p, _ in lowest.values()), default=0)
            for s, (p, a) in lowest.items():
                row[s] = "^" if p >= floor + 7 else "x" if a >= 0.6 * top else "o"
        else:
            for s in range(16):
                n = sum(1 for sl, _, _ in bar if sl == s)
                row[s] = "X" if n >= 3 else "x" if n else "."
        rows.append("".join(row))
    return rows, lag


def ending(mix: np.ndarray, sr: int) -> dict:
    """How the audio ends: hard (it plays to the last moment), ring (a last hit is left to die away) or fade
    (the level comes down over seconds while the music still plays)."""
    n = int(0.25 * sr)
    k = len(mix) // n
    e = 10 * np.log10((mix[:k * n].reshape(k, n).astype(np.float64) ** 2).mean(1) + 1e-12)
    dur = k * 0.25
    med = float(np.median(e[:-12])) if k > 20 else float(np.median(e))
    strong = np.where(e > med - 6)[0]
    last = float(strong[-1] * 0.25) if len(strong) else 0.0
    tail = dur - last
    after = e[strong[-1] + 1:] if len(strong) else e
    # a ring falls from the first frame after the last loud moment; a fade is music going on at a falling level
    drop_first = float(med - after[0]) if len(after) else 0.0
    kind = "hard" if tail <= 0.5 else "ring" if (tail < 4.0 or drop_first > 12) else "fade"
    return {"type": kind, "tailSeconds": round(tail, 2), "lastLoudSeconds": round(last, 2), "seconds": round(dur, 2),
            "last2sDb": round(float(e[-8:].mean() - med), 1)}


# ---------------------------------------------------------------- the table

def write_notes(path: Path, hits, bass, other) -> None:
    rows = [("drums", lane, t, 0.0, -1, lv, 0.0) for lane, t, lv in hits]
    rows += [("bass", "", t, d, p, 20 * math.log10(max(a, 1e-4)), a) for t, d, p, a in bass]
    rows += [("other", "", t, d, p, 20 * math.log10(max(a, 1e-4)), a) for t, d, p, a in other]
    with path.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["stem", "lane", "t", "dur", "pitch", "level_db", "amp"])
        for r in sorted(rows, key=lambda r: r[2]):
            w.writerow([r[0], r[1], f"{r[2]:.4f}", f"{r[3]:.4f}", r[4], f"{r[5]:.2f}", f"{r[6]:.4f}"])


def read_notes(path: Path):
    hits, bass, other = [], [], []
    with path.open() as f:
        for r in csv.DictReader(f):
            if r["stem"] == "drums":
                hits.append((r["lane"], float(r["t"]), float(r["level_db"])))
            else:
                (bass if r["stem"] == "bass" else other).append((float(r["t"]), float(r["dur"]), int(r["pitch"]), float(r["amp"])))
    return hits, bass, other


def read_track(audio: Path, stems_dir: Path, out: Path, name: str, grid: dict | None, bpm: float | None, downbeat: float | None,
               max_seconds: float = 120.0, force: bool = False, say=print) -> dict:
    """Stems and a mix in, `out/notes.csv` and `out/table.json` out. Returns the table."""
    import soundfile as sf

    files = find_stems(stems_dir)
    engine = true_stems(files["drums"].parent)
    out.mkdir(parents=True, exist_ok=True)
    (out / "stems").mkdir(exist_ok=True)

    n_hi = int(max_seconds * SR_HI)
    mix_hi = load_mono(audio, SR_HI)[:n_hi]
    gain = 10 ** ((TARGET_LUFS - loudness(mix_hi, SR_HI)) / 20)
    import librosa

    x = {"mix": librosa.resample(mix_hi, orig_sr=SR_HI, target_sr=SR) * gain}
    drums_hi = load_mono(files["drums"], SR_HI)[:n_hi] * gain
    x["drums"] = librosa.resample(drums_hi, orig_sr=SR_HI, target_sr=SR)
    for k in ("bass", "other", "vocals"):
        if k in files:
            x[k] = load_mono(files[k], SR)[:int(max_seconds * SR)] * gain
    n = min(len(v) for v in x.values())
    if max(len(v) for v in x.values()) - n > SR:
        raise ReadError(f"the stems and {audio.name} differ in length by more than a second: are they the same track?")
    x = {k: v[:n] for k, v in x.items()}
    seconds = n / SR

    # the notes: slow (a model reads two stems), so kept until a stem file changes
    stamp = fingerprint([audio, *files.values()])
    notes_f, stamp_f = out / "notes.csv", out / "notes.stamp"
    if force or not notes_f.exists() or not stamp_f.exists() or stamp_f.read_text() != stamp:
        say("reading the drums (band onsets) and the bass and music stems (basic-pitch)")
        for k in ("bass", "other"):
            sf.write(str(out / "stems" / f"{k}.flac"), np.clip(x[k], -1, 1), SR, subtype="PCM_24")
        sf.write(str(out / "stems" / "drums.flac"), np.clip(drums_hi, -1, 1), SR_HI, subtype="PCM_24")
        sf.write(str(out / "stems" / "mix.flac"), np.clip(x["mix"], -1, 1), SR, subtype="PCM_24")
        hits = drum_hits(drums_hi, SR_HI)
        bass = pitched_notes(out / "stems" / "bass.flac", "bass")
        other = pitched_notes(out / "stems" / "other.flac", "other")
        write_notes(notes_f, hits, bass, other)
        stamp_f.write_text(stamp)
    hits, bass, other = read_notes(notes_f)

    if grid is None:
        if bpm is not None and downbeat is None:
            downbeat = 0.0  # a render of this engine starts on bar 1
        if bpm is not None:
            grid = {"bpm": bpm, "barSeconds": round(240 / bpm, 4), "firstDownbeatSeconds": downbeat, "from": "given"}
        else:
            grid = estimate_grid(x, hits, bass, None)
    bar = grid["barSeconds"] if grid.get("barSeconds") else 240 / grid["bpm"]
    t0 = grid["firstDownbeatSeconds"]
    nb = int(math.floor((seconds - t0) / bar + 0.25))  # a last bar counts when three quarters of it is there
    if nb < 2:
        raise ReadError(f"{seconds:.1f} s at {grid['bpm']} BPM is under two bars: nothing to map")
    edges = t0 + bar * np.arange(nb + 1)

    lv = {k: bar_db(x[k], edges, SR) for k in x}
    ref = float(np.percentile(lv["mix"], 95))
    for band, hz in BANDS.items():
        lv[band] = bar_db(x["other"], edges, SR, hz)
    levels = {k: [round(float(max(v - ref, FLOOR)), 1) for v in vals] for k, vals in lv.items()}
    if "vocals" in levels and max(levels["vocals"]) < -40:
        del levels["vocals"]

    bass_rows, bass_lag = note_patterns(bass, edges, "bass")
    other_rows, other_lag = note_patterns(other, edges, "other")
    table = {
        "tableVersion": TABLE_VERSION,
        "name": name,
        "audio": audio.name,
        "seconds": round(seconds, 2),
        "stems": {
            "kind": "true" if engine else "separated",
            "note": ("written by the engine before the end of its master chain: nothing bleeds between them" if engine
                     else "made by a stem splitter: each stem holds some of the others, so a level under about -40 dB is bleed and not a quiet part"),
        },
        "grid": {**grid, "barSeconds": round(bar, 4), "bars": nb},
        "levels": levels,
        "chords": bar_chords(x["other"] + x["bass"], edges, np.maximum(lv["other"], lv["bass"]), ref),
        "lanes": {**drum_patterns(hits, edges), "bass": bass_rows, "other": other_rows},
        "latenessMs": {"bass": round(bass_lag * 1000), "other": round(other_lag * 1000)},
        "ending": ending(x["mix"], SR),
    }
    (out / "table.json").write_text(json.dumps(table, indent=1) + "\n")
    return table


def self_test(say=print) -> None:
    """A second of a low tone through the transcription model: proves the environment works on this machine."""
    import tempfile

    import soundfile as sf

    with tempfile.TemporaryDirectory() as d:
        t = np.arange(SR * 2) / SR
        y = (0.3 * np.sin(2 * np.pi * 110 * t) * (t < 1.0)).astype(np.float32)
        p = Path(d) / "bass.flac"
        sf.write(str(p), y, SR, subtype="PCM_24")
        notes = pitched_notes(p, "bass")
    if not any(abs(pitch - 45) <= 1 for _, _, pitch, _ in notes):
        raise ReadError(f"the transcription model ran but did not read a 110 Hz tone as A2 (it read {[n[2] for n in notes]})")
    say(f"transcription model: ok (read a 110 Hz tone as MIDI {notes[0][2]})")


os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "3")
