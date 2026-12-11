# The brief

A brief is the request a piece answers. It is small on purpose: it fixes what the video needs and leaves the music
to the producer. If you are handed one line ("something upbeat for a product launch, 40 seconds"), write the brief
from it, show it, and compose from the brief.

## Format

```json
{
  "id": "disco-funk-fashion-reel",
  "title": "Disco-funk groove for a fashion reel",
  "duration": 48,
  "bpmRange": [110, 122],
  "genre": "disco / funk groove",
  "mood": ["groovy", "classy", "fun"],
  "cues": {},
  "set": "cc0"
}
```

| field | what it holds |
|---|---|
| `id` | a short slug. The piece, the render and the notes are named after it |
| `title` | one line: the genre and what the video is |
| `duration` | the length of the render in seconds. The music ends inside it |
| `bpmRange` | the lowest and highest tempo allowed. Pick one tempo inside it |
| `genre` | the genre in plain words. Two words joined by a slash are fine |
| `mood` | two to four mood words |
| `cues` | named moments in seconds that the video needs marked, such as a scene change or a reveal. Start a section on each. Usually empty |
| `set` | `cc0` when the piece is for a CC0 release, so it may play CC0 sounds alone. Leave it out, or write `cc-by`, when credited sounds are allowed |

A brief for a blind test adds the test's name and the human tracks the piece will be heard beside. Those tracks are
then off limits: never a reference, never measured, never imitated.

## Turning a brief into a plan

Do this on paper, in the notes, before writing code.

1. **Tempo and bars.** Pick the tempo. One bar lasts `240 / bpm` seconds. Choose a whole number of bars so that
   the last downbeat lands 2 to 3.5 s before `duration`, and let the last hit ring through that tail. Nothing
   fades the end for you. Examples: 48 s at 120 BPM is 23 bars and a hit on bar 24 at 46.0 s. 45 s at 96 BPM is
   17 bars and a hit on bar 18 at 42.5 s.
2. **Cues.** If the brief has cues, place a seam on each. Nudge the tempo inside the range until the seams fall on
   bar lines, 8-bar seams where you can.
3. **Mood to means.** Translate each mood word into something you can write: a register, a kit, a harmonic
   rhythm, a level of contrast. "Classy" is clean playing and restraint, not a string pad. "Minimal" is few
   parts, not quiet ones.
4. **The card.** Pick the reference card (see `method.md`). Its map decides the form. The brief decides the
   length the map is scaled to.
5. **Key and chords.** Choose a key on purpose. Do not default to the one you used last time. Choose chord
   qualities after the durations are fixed.
6. **Each part's job.** One line per part: its role, its sound, its register, its rhythm slots.

## What a brief does not say

- It does not name a song, an artist or a track to imitate. If a request does, take the genre and mood from it
  and nothing else.
- It does not ask for a voice. This engine has no sung sound that passed a blind test.
- It does not fix the key, the chords or the form.

## The first second matters

Background music is often cut at 0 s. Something should sound in the first beat, and a listener should know the
genre within two bars. A long thin intro is a cost: note it as a doubt if the card asks for one.
