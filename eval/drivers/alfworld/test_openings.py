"""R431: the 134 held-out openings, read back from the model-free floor artifact.

The file is the input a pack retriever needs and the sweep artefacts do not keep: the full reset
observation of each held-out game, verbatim. These tests pin the shape that the next step reads
(it parses `Your task is to:` out of the same text the driver does) and cross-check the task-kind
counts against the games the R430 reading counted, so a fixture from another split cannot sit here
unnoticed. No model is called and no score is claimed.
"""

from __future__ import annotations

import hashlib
import json
import sys
import unittest
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import agent  # noqa: E402

OPENINGS = HERE / "openings-51815599059.json"
BANK = HERE / "banks" / "bank-experience-51799345180.json"
PACKS = HERE / "packs-cortex-51815599059.json"

# The six task kinds the held-out split carries, in the order the task-kind counts sum to 134.
EXPECTED_KINDS = {
    "pick_clean_then_place_in_recep": 31,
    "pick_and_place_simple": 24,
    "pick_heat_then_place_in_recep": 23,
    "pick_cool_then_place_in_recep": 21,
    "look_at_obj_in_light": 18,
    "pick_two_obj_and_place": 17,
}


def load() -> dict:
    return json.loads(OPENINGS.read_text(encoding="utf-8"))


def kind_of(gamefile: str) -> str:
    return gamefile.split("/")[-3].split("-")[0]


class OpeningsFixtureTest(unittest.TestCase):
    def test_the_fixture_names_the_run_the_split_and_its_134_games(self):
        document = load()
        self.assertEqual(document["schema"], "microglia.alfworld-openings/1")
        self.assertEqual(document["run"], 51815599059)
        self.assertEqual(document["split"], "eval_out_of_distribution")
        self.assertEqual(document["episodes"], 134)
        self.assertEqual(len(document["games"]), 134)

    def test_every_game_is_a_distinct_held_out_gamefile(self):
        games = load()["games"]
        keys = [game["gamefile"] for game in games]
        self.assertEqual(len(set(keys)), 134)
        for key in keys:
            self.assertTrue(key.endswith("game.tw-pddl"), key)
            self.assertIn("valid_unseen", key)

    def test_every_opening_is_the_reset_text_the_driver_reads(self):
        for game in load()["games"]:
            opening = game["opening"]
            self.assertTrue(opening.startswith("-= Welcome to TextWorld, ALFRED! =-"), game["gamefile"])
            self.assertIn("Your task is to:", opening)
            self.assertTrue(opening.strip())

    def test_the_kind_counts_match_the_games_the_r430_reading_counted(self):
        # 31 + 24 + 23 + 21 + 18 + 17 = 134 and each is the game count of one kind in the R430 reading.
        counts = Counter(kind_of(game["gamefile"]) for game in load()["games"])
        self.assertEqual(dict(counts), EXPECTED_KINDS)
        self.assertEqual(sum(EXPECTED_KINDS.values()), 134)


class PacksFixtureTest(unittest.TestCase):
    """R432: the offline cortex picks held against both fixtures they name, and against the driver's kind table."""

    def load(self) -> dict:
        return json.loads(PACKS.read_text(encoding="utf-8"))

    def test_the_fixture_names_the_bank_and_openings_it_was_built_from(self):
        document = self.load()
        self.assertEqual(document["schema"], "microglia.alfworld-packs/1")
        self.assertEqual(document["selector"], "cortex-bm25")
        self.assertEqual(document["source"]["bank"]["sha256"], hashlib.sha256(BANK.read_bytes()).hexdigest())
        self.assertEqual(document["source"]["openings"]["sha256"], hashlib.sha256(OPENINGS.read_bytes()).hexdigest())
        self.assertEqual(document["source"]["bank"]["entries"], len(json.loads(BANK.read_text(encoding="utf-8"))["entries"]))
        self.assertEqual(document["source"]["split"], "eval_out_of_distribution")

    def test_every_opening_game_has_one_pick_and_no_other_game_does(self):
        picks = self.load()["games"]
        self.assertEqual(len(picks), 134)
        self.assertEqual({pick["gamefile"] for pick in picks}, {game["gamefile"] for game in load()["games"]})
        self.assertEqual(self.load()["stats"]["games"], 134)
        self.assertEqual(self.load()["stats"]["with_entry"] + self.load()["stats"]["empty"], 134)

    def test_each_pick_names_a_bank_entry_or_none_and_the_kind_the_driver_reads(self):
        entries = json.loads(BANK.read_text(encoding="utf-8"))["entries"]
        for pick in self.load()["games"]:
            self.assertEqual(pick["task_kind"], agent.task_kind_of(pick["gamefile"]), pick["gamefile"])
            if pick["entry"] is None:
                self.assertIsNone(pick["score"])
            else:
                self.assertTrue(0 <= pick["entry"] < len(entries), pick["gamefile"])
                self.assertIn(pick["task_kind"], entries[pick["entry"]]["kinds"], pick["gamefile"])
                self.assertIsInstance(pick["score"], float)


if __name__ == "__main__":
    unittest.main()
