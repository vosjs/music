"""The bar map's formatting and its reading of form, from two small made-up tables (fixtures/).

Needs nothing but Python: python3 -I skills/vos-compose/tools/test_barmap.py
"""
import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import barmap  # noqa: E402


def table(name: str) -> dict:
    return json.loads((HERE / "fixtures" / f"{name}.json").read_text())


class BarMap(unittest.TestCase):
    def setUp(self) -> None:
        self.song = table("small-song")
        self.loop = table("small-loop")

    def test_one_line_a_bar_with_levels_chord_and_every_lane(self) -> None:
        text = barmap.format_barmap(self.song)
        rows = [line for line in text.splitlines() if line[:3].strip().isdigit() and "|" in line]
        self.assertEqual(len(rows), 8)
        self.assertEqual(rows[0], "  1  0:00 |  -12   --   --  -12 |   --  -14   --   -- | Am      | ................ ................ ................ | ................ | X.......X.......")
        self.assertEqual(rows[4], "  5  0:08 |    0   -3   -8   -9 |   --  -12  -13   -- | Am      | x...x...x...x... ....x.......x... x.x.x.x.x.x.x.x. | x..x..x...x..^.. | X..x..x.X..x..x.")
        self.assertIn("the grid is the tempo you gave", text)
        self.assertIn("stems: true", text)

    def test_layers_say_where_they_play(self) -> None:
        act = barmap.active(self.song)
        self.assertEqual(barmap.where(act["drums"]), "3-5, 7")
        self.assertEqual(barmap.where(act["bass"]), "3-5, 7")
        self.assertEqual(barmap.where(act["other"]), "every bar")
        self.assertEqual(barmap.where(act["highMid"]), "5-8")
        self.assertEqual(barmap.where(act["low"]), "never")
        self.assertEqual(barmap.where(act["kick"]), "3-5, 7")
        self.assertEqual(barmap.where(act["snare"]), "3-5, 7")

    def test_sections_are_runs_of_the_same_stems(self) -> None:
        got = [(s["start"], s["end"], s["stems"]) for s in barmap.sections(self.song)]
        self.assertEqual(got, [(1, 2, ("other",)), (3, 5, ("drums", "bass", "other")), (6, 6, ("other",)), (7, 7, ("drums", "bass", "other")), (8, 8, ("other",))])

    def test_moves_name_what_enters_what_leaves_and_by_how_much(self) -> None:
        mv = {m["bar"]: m for m in barmap.moves(self.song)}
        self.assertEqual(mv[3]["enters"], ["drums", "bass", "kick", "snare", "hat"])
        self.assertEqual(mv[3]["mixStepDb"], 11)
        self.assertEqual(mv[5]["enters"], ["highMid"])
        self.assertEqual(mv[6]["leaves"], ["drums", "bass"])  # a one-bar hole: the stems leave, the lanes have not
        self.assertEqual(mv[6]["mixStepDb"], -9)
        self.assertEqual(mv[8]["leaves"], ["drums", "bass", "kick", "snare", "hat"])
        self.assertNotIn(4, mv)
        text = barmap.format_barmap(self.song)
        self.assertIn("  bar 3   in: drums, bass, kick, snare, hat; mix +11.0 dB", text)
        self.assertIn("the biggest: bar 8 (-17.0 dB), bar 3 (+11.0 dB)", text)

    def test_a_one_bar_flip_of_a_band_or_lane_is_not_a_move(self) -> None:
        self.assertEqual(barmap.settled([True, False, True, True, False, False, True]), [True, True, True, True, False, False, True])
        self.assertEqual(barmap.settled([False, True, False, True, False]), [False, True, True, True, False])
        self.assertEqual(barmap.settled([False, False, True, False, False]), [False, False, False, False, False])
        on_off = [True, False, False, True, True, True, True, True, False, False, True, True, True, True]
        self.assertEqual(barmap.settled(on_off, 4), [True] * 14)
        self.assertEqual(barmap.settled([False] * 4 + [True] * 6 + [False]), [False] * 4 + [True] * 6 + [False])

    def test_a_drum_lane_read_in_and_out_is_not_a_form(self) -> None:
        loop = table("small-loop")
        for bar in (1, 2, 5):
            loop["lanes"]["snare"][bar] = "................"
        self.assertFalse(barmap.form(loop)["has"])

    def test_patterns_are_lettered_by_how_often_they_play(self) -> None:
        pats, line = barmap.pattern_runs(self.song["lanes"]["kick"])
        self.assertEqual(pats[0], ("A", "x...x...x...x...", [3, 4, 5]))
        self.assertEqual(line, "3-5 A, 7 B, 8 C")
        pats, line = barmap.pattern_runs(self.song["lanes"]["bass"], rhythm=True)
        self.assertEqual([(p[0], p[1]) for p in pats[:2]], [("A", "x..x..x...x....."), ("B", "x..x..x...x..x..")])
        self.assertEqual(line, "3-4 A, 5 B, 7 B, 8 C")

    def test_chords_are_runs_and_a_bar_can_hold_two(self) -> None:
        self.assertEqual(barmap.chord_runs(self.song["chords"]), [("Am", 3), ("F", 1), ("Am", 2), ("F", 0.5), ("G", 0.5), ("Am", 1)])
        self.assertIn("Am 3 | F 1 | Am 2 | F 0.5 | G 0.5 | Am 1", barmap.format_barmap(self.song))

    def test_the_ending_is_said_in_words(self) -> None:
        self.assertIn("Ending: ring (a last hit is left to ring for 1.5 s). The last bar holds music.", barmap.format_barmap(self.song))
        self.assertIn("Ending: hard (it plays to the last moment and stops).", barmap.format_barmap(self.loop))

    def test_a_song_has_form_and_the_reasons_are_layers_not_only_level(self) -> None:
        f = barmap.form(self.song)
        self.assertTrue(f["has"])
        self.assertFalse(f["onlyInside"])
        self.assertTrue(any("enters or leaves at bar 3, 5-7" in x for x in f["facts"]), f["facts"])
        self.assertIn("Form: has form.", barmap.format_barmap(self.song))

    def test_a_loop_has_no_form_and_is_refused_in_words(self) -> None:
        f = barmap.form(self.loop)
        self.assertFalse(f["has"])
        self.assertEqual(f["everythingOn"], 1.0)
        text = barmap.format_barmap(self.loop)
        self.assertIn("Form: NONE.", text)
        self.assertIn("choose another track.", text)

    def test_a_pickup_into_a_loop_is_not_a_form(self) -> None:
        pickup = table("small-loop")
        pickup["levels"]["bass"][0] = -60
        pickup["levels"]["mix"][0] = -4
        pickup["lanes"]["bass"][0] = "................"
        self.assertEqual(barmap.moves(pickup)[0]["enters"], ["bass"])
        self.assertFalse(barmap.form(pickup)["has"])
        late = table("small-loop")
        for k in ("drums", "bass"):
            late["levels"][k][:4] = [-60] * 4
        self.assertTrue(barmap.form(late)["has"])

    def test_form_inside_the_stems_is_found_when_the_mix_never_moves(self) -> None:
        flat = table("small-loop")
        flat["levels"]["other"] = [-22, -22, -22, -22, -12, -12, -12, -12]
        flat["levels"]["highMid"] = [-45, -45, -45, -45, -14, -14, -14, -14]
        f = barmap.form(flat)
        self.assertTrue(f["has"])
        self.assertTrue(f["onlyInside"])
        self.assertEqual(f["blockRangeDb"], 0.0)
        self.assertIn("only inside the stems", barmap.format_barmap(flat))


class Compare(unittest.TestCase):
    def setUp(self) -> None:
        self.song = table("small-song")
        self.loop = table("small-loop")

    def test_the_map_lays_your_bars_beside_the_reference(self) -> None:
        self.assertEqual(barmap.parse_map(None, 4, 8), [1, 3, 5, 7])
        self.assertEqual(barmap.parse_map("1-2=1-2,3-6=3-4,8=8", 8, 8), [1, 2, 3, 3, 4, 4, None, 8])
        for bad in ("1-9=1-2", "0=1", "1-2=7-9", "a=b", "3"):
            with self.assertRaises(ValueError):
                barmap.parse_map(bad, 8, 8)

    def test_a_loop_beside_a_song_is_told_what_it_lacks(self) -> None:
        text = barmap.format_compare(self.loop, self.song)
        self.assertIn("Everything is on in 100 % of your bars and 25 % of the reference's", text)
        self.assertIn("The drums play in 100 % of your bars and 50 % of the reference's: yours is held on where the reference rests it.", text)
        self.assertIn("A stem or band enters or leaves in 4.0 bars per 8 of the reference and 0.0 of yours: it changes by whole layers and yours does not.", text)
        self.assertIn("Your ending is hard; the reference's is ring.", text)

    def test_true_stems_beside_separated_ones_are_flagged_and_the_blurred_rows_marked(self) -> None:
        text = barmap.format_compare(self.song, self.loop)
        self.assertIn("One side has true stems and the other separated ones (the reference's came from a splitter)", text)
        self.assertTrue(any(line.startswith("~ bass against drums") for line in text.splitlines()))
        self.assertTrue(any(line.startswith("  drums play in") for line in text.splitlines()))
        same = barmap.format_compare(self.song, self.song)
        self.assertNotIn("One side has true stems", same)
        self.assertFalse(any(line.startswith("~") for line in same.splitlines()))
        self.assertIn("none of the structural rows is far apart", same)

    def test_bars_side_by_side_follow_the_map(self) -> None:
        text = barmap.format_compare(self.loop, self.song, "1-4=1-2,5-8=5-8")
        rows = [line for line in text.splitlines() if "||" in line and line[:3].strip().isdigit()]
        self.assertEqual(len(rows), 8)
        self.assertTrue(rows[0].split("||")[1].startswith("   1 |"))
        self.assertTrue(rows[3].split("||")[1].startswith("   2 |"))
        self.assertTrue(rows[4].split("||")[1].startswith("   5 |"))
        self.assertIn("reference bars with none of yours beside them: 3-4", text)

    def test_no_em_dash_anywhere(self) -> None:
        for text in (barmap.format_barmap(self.song), barmap.format_compare(self.loop, self.song), barmap.LEGEND):
            self.assertNotIn(chr(8212), text)


if __name__ == "__main__":
    unittest.main(verbosity=1)
