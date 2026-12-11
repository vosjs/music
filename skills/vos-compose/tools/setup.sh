#!/usr/bin/env bash
# Builds the Python environment the reference tools run in. Nothing is installed outside one folder:
#
#   $VOS_MUSIC_REFERENCE/venv     (default: ~/vos-music-reference/venv)
#
# What it downloads, from PyPI: basic-pitch (note transcription, with its model inside the package), librosa,
# numpy, scipy, soundfile and what they need, at the versions pinned in requirements.txt and constraints.txt.
# Measured on macOS (Apple silicon, Python 3.9): 43 packages, 97 MB of downloads, 424 MB on disk, 33 s.
# It downloads no stem splitter and no other model: README.md says why, and how to name your own.
#
#   skills/vos-compose/tools/setup.sh            build, or finish a stopped build
#   PYTHON=python3.10 skills/vos-compose/tools/setup.sh
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
home="${VOS_MUSIC_REFERENCE:-$HOME/vos-music-reference}"
venv="$home/venv"
py="${PYTHON:-python3}"

if ! command -v "$py" >/dev/null 2>&1; then
  echo "no $py on this machine. Install Python 3.9, 3.10 or 3.11, or name one: PYTHON=/path/to/python3.10 $0" >&2
  exit 1
fi
version="$("$py" -c 'import sys; print("%d.%d" % sys.version_info[:2])')"
case "$version" in
  3.9|3.10|3.11) ;;
  *) echo "$py is Python $version. The transcription model's package supports 3.9, 3.10 and 3.11: name one with PYTHON=..." >&2; exit 1 ;;
esac

case "$home/" in
  "$(cd "$here/../../.." && pwd)"/*) echo "$home is inside this repository. Point VOS_MUSIC_REFERENCE at a folder outside it." >&2; exit 1 ;;
esac

echo "reference tools: Python $version, environment at $venv"
echo "downloading basic-pitch, librosa, numpy, scipy, soundfile and what they need from PyPI (about 100 MB, 430 MB on disk)"
mkdir -p "$home"
[ -x "$venv/bin/python" ] || "$py" -m venv "$venv"
"$venv/bin/python" -I -m pip install --quiet --disable-pip-version-check --upgrade "pip==25.2"
"$venv/bin/python" -I -m pip install --quiet --disable-pip-version-check -r "$here/requirements.txt" -c "$here/constraints.txt"

# what the environment may never hold, whatever a later pip resolves: copyleft and non-commercial packages
"$venv/bin/python" -I - <<'PY'
import sys
from importlib import metadata

REFUSED = {"essentia", "essentia-tensorflow", "madmom", "diffq"}
bad = []
for d in metadata.distributions():
    name = (d.metadata["Name"] or "").lower()
    text = " ".join([d.metadata.get("License-Expression") or "", (d.metadata.get("License") or "")[:200]] + (d.metadata.get_all("Classifier") or []))
    low = text.lower()
    copyleft = ("gpl" in low or "general public license" in low) and "lgpl" not in low and "lesser" not in low
    if name in REFUSED or copyleft or "non-commercial" in low or "noncommercial" in low:
        bad.append(name)
if bad:
    sys.exit("refused packages in the environment: " + ", ".join(sorted(bad)))
PY

# one transcription of a test tone: proves the model loads on this machine
"$venv/bin/python" -I "$here/reftrack.py" selftest
echo "ready. The tools: skills/vos-compose/tools/reftrack read|barmap|compare"
