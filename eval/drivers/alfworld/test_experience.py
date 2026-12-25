"""The episodic bank: one winning transcript per entry, tagged with the task kind it won.

`experience.py` turns a `valid_seen` pass that recorded transcripts into a bank `agent.py` can read, so the
lane can measure **raw experience** against the LLM-distilled rules bank (R426) at fixed source, fixed harness
and fixed backbone. A bank of transcripts has only as much value as the checks on it: a lost trajectory, a
pass driven with a restarted arm, or two entries that contain one another would all be paid for and reported
under the bank's name. Every refusal below is one of those.

No model is called and no fixture is a mock: the shards are the shape `agent.py --record-transcripts` writes.
"""

from __future__ import annotations

import contextlib
import hashlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import agent as driver  # noqa: E402
import distill  # noqa: E402
import experience  # noqa: E402


def episode(gamefile: str, kind: str, won: bool, trajectory: str | None, steps: int = 12) -> dict:
    payload = {
        "gamefile": gamefile,
        "task_kind": kind,
        "won": won,
        "steps": steps,
        "commands": ["go to desk 1", "take cd 1 from desk 1"],
    }
    if trajectory is not None:
        payload["trajectory"] = trajectory
    return payload


def shard(split: str = "eval_in_distribution", arm: str = "none", transcripts: bool = True, model: str = "deepseek-flash") -> dict:
    return {
        "summary": {
            "split": split,
            "arm": arm,
            "policy": "model",
            "model": model,
            "transcripts": transcripts,
            "games_driven": 2,
        }
    }


def transcripts() -> dict[str, str]:
    return {
        "a": "-= Welcome to TextWorld, ALFRED! =-\n\nYou are in the middle of a room.\n\nYour task is to: put some spraybottle on toilet.\n> think: Find it.\n> go to countertop 1\n> take spraybottle 1 from countertop 1",
        "b": "-= Welcome to TextWorld, ALFRED! =-\n\nYou are in the middle of a room.\n\nYour task is to: cool some tomato and put it in garbagecan.\n> think: Cool it.\n> go to fridge 1\n> take tomato 1 from countertop 1",
        "c": "-= Welcome to TextWorld, ALFRED! =-\n\nYou are in the middle of a room.\n\nYour task is to: put both a mug and a book in cabinet.\n> think: Two objects.\n> go to desk 1\n> take mug 1 from desk 1",
    }


def shards() -> "list[dict]":
    text = transcripts()
    one = shard()
    one["episodes"] = [
        episode("json_2.1.1/valid_seen/put/trial_1/game.tw-pddl", "put", True, text["a"]),
        episode("json_2.1.1/valid_seen/cool/trial_2/game.tw-pddl", "cool", True, text["b"]),
    ]
    two = shard()
    two["episodes"] = [
        episode("json_2.1.1/valid_seen/puttwo/trial_3/game.tw-pddl", "puttwo", True, text["c"]),
        episode("json_2.1.1/valid_seen/put/trial_4/game.tw-pddl", "put", False, "failed run"),
    ]
    return [one, two]


class BuildTest(unittest.TestCase):
    def test_only_won_episodes_are_kept_and_each_is_tagged_with_its_kind(self):
        bank = experience.build_bank(shards())
        self.assertEqual(bank["schema"], distill.SCHEMA)
        self.assertEqual(bank["render"], "transcript")
        self.assertEqual(len(bank["entries"]), 3)
        texts = [entry["text"] for entry in bank["entries"]]
        self.assertNotIn("failed run", texts)
        kinds = {entry["text"]: entry["kinds"] for entry in bank["entries"]}
        text = transcripts()
        self.assertEqual(kinds[text["a"]], ["put"])
        self.assertEqual(kinds[text["b"]], ["cool"])
        self.assertEqual(kinds[text["c"]], ["puttwo"])
        for entry in bank["entries"]:
            self.assertEqual(entry["votes"], 1)

    def test_entries_are_sorted_by_gamefile_so_shard_order_cannot_move_the_draw(self):
        first = experience.build_bank(shards())
        second = experience.build_bank(list(reversed(shards())))
        # Sorted by the path, which is the pass's own game order rather than the order shards were read in.
        self.assertEqual(json.dumps(first, sort_keys=True), json.dumps(second, sort_keys=True))
        self.assertEqual([entry["kinds"][0] for entry in first["entries"]], ["cool", "put", "puttwo"])

    def test_source_records_the_episodes_the_wins_and_every_shard_sha(self):
        source = experience.build_bank(shards(), run="51735076775")["source"]
        self.assertEqual(source["train_split"], "eval_in_distribution")
        self.assertEqual(source["episodes"], 4)
        self.assertEqual(source["won"], 3)
        self.assertEqual(source["model"], "deepseek-flash")
        self.assertEqual(source["train_run"], "51735076775")
        self.assertEqual(len(source["files"]), 2)
        for item in source["files"]:
            self.assertEqual(len(item["sha256"]), 64)
        self.assertEqual(source["registration"], "R430")

    def test_stats_count_the_wins_by_kind_and_the_rendered_characters(self):
        bank = experience.build_bank(shards())
        text = transcripts()
        self.assertEqual(bank["stats"]["by_kind"], {"cool": 1, "put": 1, "puttwo": 1})
        self.assertEqual(bank["stats"]["chars"], sum(len(value) for value in text.values()))
        self.assertEqual(bank["stats"]["mean_chars"], round(bank["stats"]["chars"] / 3, 1))

    def test_a_clean_bank_validates_and_the_driver_reads_it_back(self):
        bank = experience.build_bank(shards())
        self.assertEqual(distill.validate_bank(bank), [])
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "bank.json"
            path.write_text(json.dumps(bank), encoding="utf-8")
            rules, kinds = driver.load_bank(path)
        self.assertEqual(rules, [entry["text"] for entry in bank["entries"]])
        self.assertEqual(kinds, [entry["kinds"] for entry in bank["entries"]])


class RefusalTest(unittest.TestCase):
    def refused(self, payloads: "list[dict]") -> str:
        with self.assertRaises(experience.ExperienceError) as caught:
            experience.build_bank(payloads)
        return str(caught.exception)

    def test_a_pass_driven_without_transcripts_is_refused(self):
        bad = shards()
        bad[0]["summary"]["transcripts"] = False
        self.assertIn("record-transcripts", self.refused(bad))

    def test_a_won_episode_without_a_trajectory_is_refused(self):
        bad = shards()
        bad[0]["episodes"][0].pop("trajectory")
        self.assertIn("trajectory", self.refused(bad))

    def test_the_same_game_twice_is_refused(self):
        bad = shards()
        bad[1]["episodes"].append(dict(bad[0]["episodes"][0]))
        self.assertIn("duplicate", self.refused(bad))

    def test_a_pass_with_no_wins_is_refused(self):
        bad = shards()
        for payload in bad:
            for item in payload["episodes"]:
                item["won"] = False
        self.assertIn("no wins", self.refused(bad))

    def test_a_pass_driven_on_another_split_is_refused(self):
        bad = shards()
        bad[0]["summary"]["split"] = "eval_out_of_distribution"
        self.assertIn("eval_out_of_distribution", self.refused(bad))

    def test_a_pass_driven_with_a_bank_arm_is_refused(self):
        bad = shards()
        bad[0]["summary"]["arm"] = "always-in"
        self.assertIn("always-in", self.refused(bad))

    def test_a_pass_naming_a_kind_the_corpus_does_not_have_is_refused(self):
        bad = shards()
        bad[0]["episodes"][0]["task_kind"] = "washing"
        self.assertIn("washing", self.refused(bad))

    def test_an_empty_pass_is_refused(self):
        self.assertIn("no shards", self.refused([]))

    def test_a_shard_without_a_summary_is_refused(self):
        self.assertIn("no summary", self.refused([{"episodes": []}]))

    def test_an_episode_without_a_gamefile_is_refused(self):
        bad = shards()
        bad[0]["episodes"][0].pop("gamefile")
        self.assertIn("without a gamefile", self.refused(bad))

    def test_two_models_in_one_bank_are_refused(self):
        bad = shards()
        bad[1]["summary"]["model"] = "deepseek-v4-pro"
        self.assertIn("more than one model", self.refused(bad))

    def test_a_shard_that_names_no_model_is_banked_and_says_so(self):
        shard_payloads = shards()
        shard_payloads[0]["summary"].pop("model")
        shard_payloads[1]["summary"].pop("model")
        bank = experience.build_bank(shard_payloads)
        self.assertIsNone(bank["source"]["model"])

    def test_a_sha_list_that_does_not_line_up_with_the_shards_is_refused(self):
        with self.assertRaises(experience.ExperienceError) as caught:
            experience.build_bank(shards(), raw=[("train-0.json", b"{}")])
        self.assertIn("cannot line up", str(caught.exception))

    def test_two_wins_whose_transcripts_swallow_one_another_are_refused_by_the_bank_validator(self):
        bad = shards()
        bad[1]["episodes"][0]["trajectory"] = transcripts()["a"] + "\n> go to desk 1"
        self.assertIn("stored twice", self.refused(bad))


class CliTest(unittest.TestCase):
    def run_main(self, argv: "list[str]") -> "tuple[int, str, str]":
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = experience.main(argv)
        return code, out.getvalue(), err.getvalue()

    def test_the_cli_writes_the_bank_and_prints_its_stats(self):
        with tempfile.TemporaryDirectory() as tmp:
            inputs = []
            for index, payload in enumerate(shards()):
                path = Path(tmp) / f"train-{index}.json"
                path.write_text(json.dumps(payload), encoding="utf-8")
                inputs += ["--input", str(path)]
            target = Path(tmp) / "bank.json"
            code, out, _ = self.run_main(inputs + ["--out", str(target), "--run", "1"])
            self.assertEqual(code, 0)
            bank = json.loads(target.read_text(encoding="utf-8"))
            self.assertEqual(len(bank["entries"]), 3)
            self.assertIn("wins=3", out)
            self.assertIn("entries=3", out)

    def test_the_cli_refuses_a_bad_shard_with_a_sentence_and_a_nonzero_exit(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "train-0.json"
            bad = shards()[0]
            bad["summary"]["transcripts"] = False
            path.write_text(json.dumps(bad), encoding="utf-8")
            target = Path(tmp) / "bank.json"
            code, _, err = self.run_main(["--input", str(path), "--out", str(target)])
            self.assertEqual(code, 1)
            self.assertIn("record-transcripts", err)
            self.assertFalse(target.exists())


if __name__ == "__main__":
    unittest.main()
