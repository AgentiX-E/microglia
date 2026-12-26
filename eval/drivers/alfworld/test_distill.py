"""The decisions in `distill.py`, against the competitor's arithmetic and the vectors both sides share.

`rule-op-vectors.json` is a contract, not a fixture: `packages/microglia/src/eval/__tests__/rule-bank-vectors.test.ts`
reads the same file and checks the TypeScript port against it. Two ports of one algorithm that are only tested
against themselves will agree with each other and not with the paper; this file and that one are the smallest
arrangement in which a drift between them is a red build on both sides instead of a silent divergence between
the bank the Python lane builds and the bank the TypeScript package says it would build.

No model is called. The critique calls are made through a scripted function that answers with real replies —
a scripted reply list is a stateful stand-in, not a mock: it returns what a provider would return and the code
under test treats it exactly as it treats the provider.
"""

from __future__ import annotations

import contextlib
import io
import json
import hashlib
import os
import shutil
import sys
import unittest
import urllib.error
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import distill  # noqa: E402
import agent as driver  # noqa: E402

VECTORS = json.loads((HERE / "rule-op-vectors.json").read_text(encoding="utf-8"))


class VectorTest(unittest.TestCase):
    """Every case in the shared contract, for both the parser and the merge."""

    def test_the_contract_has_cases_and_a_source(self):
        self.assertGreaterEqual(len(VECTORS["cases"]), 12)
        self.assertIn("LeapLabTHU/ExpeL", VECTORS["source"])

    def test_every_case_parses_and_merges_as_the_contract_says(self):
        for case in VECTORS["cases"]:
            with self.subTest(case=case["name"]):
                parsed = distill.parse_operations(case["reply"])
                self.assertEqual(parsed, case["parsed"])
                report = distill.merge_operations(
                    case["bank"], parsed, identity=case["identity"], cap=case["cap"]
                )
                expected = case["expect"]
                for key in ("applied", "rejected", "culled", "peak"):
                    self.assertEqual(report[key], expected[key], f"{case['name']}: {key}")
                if "bank" in expected:
                    self.assertEqual(report["bank"], expected["bank"], case["name"])
                else:
                    # One case is 25 entries long, and it asserts the arithmetic rather than the whole
                    # list: a removal past the cap's margin costs three votes, not one. The entry is
                    # found by text because the list is sorted by votes after the merge, so an index
                    # would be an assertion about the sort rather than about the penalty.
                    entry = next(item for item in report["bank"] if item["text"] == expected["bank_entry_text"])
                    self.assertEqual(entry["votes"], expected["bank_entry_votes"], case["name"])

    def test_no_case_is_unreachable_through_the_parser(self):
        # A contract whose expectations can only be reached by calling the merge directly is a contract
        # about a function no run uses.
        for case in VECTORS["cases"]:
            with self.subTest(case=case["name"]):
                merged = distill.merge_operations(
                    case["bank"], distill.parse_operations(case["reply"]), identity=case["identity"], cap=case["cap"]
                )
                self.assertIsInstance(merged["bank"], list)

    def test_an_operation_without_a_number_parses_with_none(self):
        # The competitor's reply format always numbers an operation, and a model that omits the number is
        # the commonest deviation. The parser keeps the operation and records the absence rather than
        # dropping a rule, and a `None` number is what the merge reads as "nothing to address".
        parsed = distill.parse_operations("ADD: Open the cabinet first.")
        self.assertEqual(parsed, [{"kind": "ADD", "number": None, "text": "Open the cabinet first."}])


class IdentityTest(unittest.TestCase):
    """The three identity modes, which is where a port silently becomes a different algorithm."""

    def test_tokens_ignores_order_case_and_repetition(self):
        self.assertEqual(
            distill.normalize_tokens("Check the lamp first, check the lamp."),
            distill.normalize_tokens("first CHECK the lamp"),
        )

    def test_exact_is_the_strictest_and_substring_the_loosest(self):
        existing = "Always check the lamp."
        incoming = "Always check the lamp. Leave the room afterwards."
        self.assertFalse(distill.same_rule(existing, incoming, "exact"))
        self.assertTrue(distill.same_rule(existing, incoming, "substring"))
        self.assertFalse(distill.same_rule(existing, incoming, "tokens"))

    def test_find_rule_takes_the_first_match(self):
        # A rule ends in a period, so an extension that keeps the period is what the substring test can
        # see: both entries below are contained in the incoming text, and the first one wins.
        bank = [{"text": "Take the apple.", "votes": 2}, {"text": "Take the apple from the countertop.", "votes": 2}]
        self.assertEqual(distill.find_rule(bank, "Take the apple. Take the apple from the countertop.", "substring"), 0)


class PromptTest(unittest.TestCase):
    """The critique prompt, pinned where a paraphrase would change the treatment."""

    def test_the_system_line_is_the_competitors(self):
        self.assertEqual(
            distill.SYSTEM_CRITIQUE,
            "You will be given successful tasks trials in which you were placed in a household environment "
            "and tasks to complete.",
        )

    def test_the_human_message_carries_the_trials_the_rules_and_the_format(self):
        messages = distill.critique_messages(
            [{"text": "Open the cabinet.", "votes": 2}], "You are in a room.", 20
        )
        self.assertEqual(messages[0], {"role": "system", "content": distill.SYSTEM_CRITIQUE})
        human = messages[1]["content"]
        self.assertTrue(human.startswith("\nHere are the trials:\nYou are in a room.\n"))
        self.assertIn("\nHere are the EXISTING RULES:\n1. Open the cabinet.\n", human)
        self.assertIn("<OPERATION> <RULE NUMBER>: <RULE>", human)
        self.assertTrue(human.endswith(distill.CRITIQUE_SUFFIX_NOT_FULL))

    def test_an_empty_bank_renders_an_empty_list_rather_than_a_placeholder(self):
        human = distill.critique_messages([], "trial", 20)[1]["content"]
        self.assertIn("\nHere are the EXISTING RULES:\n\n", human)

    def test_a_full_bank_changes_the_suffix_and_asks_for_removals_first(self):
        bank = [{"text": f"Rule {index}.", "votes": 2} for index in range(20)]
        human = distill.critique_messages(bank, "trial", 20)[1]["content"]
        self.assertTrue(human.endswith(distill.CRITIQUE_SUFFIX_FULL))
        self.assertIn("Focus on REMOVE rules first", human)

    def test_the_numbered_list_is_what_the_prompt_shows(self):
        self.assertEqual(
            distill.numbered([{"text": "a.", "votes": 2}, {"text": "b.", "votes": 1}]), "1. a.\n2. b."
        )
        self.assertEqual(distill.numbered([]), "")


class ChunkTest(unittest.TestCase):
    """Where the trajectories come from, and what is refused."""

    def write(self, name: str, payload: dict) -> Path:
        path = HERE / name
        path.write_text(json.dumps(payload), encoding="utf-8")
        return path

    def test_only_won_episodes_are_distilled_from(self):
        path = self.write(
            "distill-under-test-a.json",
            {
                "episodes": [
                    {"gamefile": "b/game.tw-pddl", "won": True, "trajectory": "trial b"},
                    {"gamefile": "a/game.tw-pddl", "won": False, "trajectory": "trial a"},
                ]
            },
        )
        try:
            won = distill.successes([path])
        finally:
            path.unlink(missing_ok=True)
        self.assertEqual([episode["gamefile"] for episode in won], ["b/game.tw-pddl"])

    def test_a_game_driven_in_two_shards_appears_once(self):
        payload = {"episodes": [{"gamefile": "a/game.tw-pddl", "won": True, "trajectory": "trial"}]}
        first = self.write("distill-under-test-b.json", payload)
        second = self.write("distill-under-test-c.json", payload)
        try:
            self.assertEqual(len(distill.successes([first, second])), 1)
        finally:
            first.unlink(missing_ok=True)
            second.unlink(missing_ok=True)

    def test_the_order_is_the_splits_order_rather_than_the_shards(self):
        # Grouping decides what each critique sees, so it must not depend on which artifact happened to be
        # listed first: the competitor divides its successes at random under a seed, and this lane divides
        # them by name so that a bank is reproducible from the artifacts alone.
        first = self.write(
            "distill-under-test-d.json",
            {"episodes": [{"gamefile": "z/game.tw-pddl", "won": True, "trajectory": "z"}]},
        )
        second = self.write(
            "distill-under-test-e.json",
            {"episodes": [{"gamefile": "a/game.tw-pddl", "won": True, "trajectory": "a"}]},
        )
        try:
            games = [episode["gamefile"] for episode in distill.successes([first, second])]
        finally:
            first.unlink(missing_ok=True)
            second.unlink(missing_ok=True)
        self.assertEqual(games, ["a/game.tw-pddl", "z/game.tw-pddl"])

    def test_a_won_episode_without_a_trajectory_is_refused(self):
        # The pass was driven without `--record-transcripts`. Silently distilling from the remaining games
        # would produce a bank from a subset nobody chose.
        path = self.write(
            "distill-under-test-f.json", {"episodes": [{"gamefile": "a/game.tw-pddl", "won": True}]}
        )
        try:
            with self.assertRaises(SystemExit) as caught:
                distill.successes([path])
        finally:
            path.unlink(missing_ok=True)
        self.assertEqual(caught.exception.code, 1)

    def test_chunks_are_consecutive_and_the_last_one_may_be_short(self):
        items = [{"i": index} for index in range(10)]
        self.assertEqual([len(chunk) for chunk in distill.chunks_of(items, 8)], [8, 2])

    def test_a_chunk_size_of_zero_is_refused(self):
        with self.assertRaises(SystemExit):
            distill.chunks_of([{"i": 0}], 0)

    def test_trials_are_separated_by_a_blank_line(self):
        self.assertEqual(
            distill.trials_text([{"trajectory": "a\nb"}, {"trajectory": "c"}]), "a\nb\n\nc"
        )


class KindCensusTest(unittest.TestCase):
    """Which operation did the work, because R164 registered a prediction about the ratio.

    A rule ends with a full stop, so the substring identity test almost only fires on a verbatim restatement. That
    makes the bank nearly add-only, and `applied` -- one number over four operations -- cannot show it.
    """

    def bank(self):
        return [{"text": "close the fridge.", "votes": 3}, {"text": "open the drawer.", "votes": 2}]

    def test_each_applied_operation_is_counted_under_its_own_kind(self):
        report = distill.merge_operations(
            self.bank(),
            [
                {"kind": "ADD", "text": "check the sink first.", "number": None},
                {"kind": "AGREE", "text": "close the fridge.", "number": None},
                {"kind": "REMOVE", "text": "open the drawer.", "number": None},
            ],
            cap=None,
        )
        self.assertEqual(report["by_kind"], {"ADD": 1, "EDIT": 0, "AGREE": 1, "REMOVE": 1})
        self.assertEqual(report["applied"], 3)

    def test_a_rejected_operation_is_not_counted_as_a_kind(self):
        report = distill.merge_operations(
            self.bank(), [{"kind": "AGREE", "text": "a rule nobody wrote.", "number": None}], cap=None
        )
        self.assertEqual(report["by_kind"], {"ADD": 0, "EDIT": 0, "AGREE": 0, "REMOVE": 0})
        self.assertEqual(report["rejected"], 1)


class TilingTest(unittest.TestCase):
    """A bank is a function of the games it was distilled from, so a partial slice is a different treatment."""

    def write(self, name: str, games: "list[str]") -> Path:
        path = HERE / name
        path.write_text(
            json.dumps(
                {
                    "episodes": [
                        {"gamefile": game, "won": True, "trajectory": "trial"} for game in games
                    ]
                }
            ),
            encoding="utf-8",
        )
        return path

    def test_a_union_that_tiles_the_slice_is_accepted_and_counted(self):
        first = self.write("tile-a.json", ["g1", "g2"])
        second = self.write("tile-b.json", ["g2", "g3"])
        try:
            self.assertEqual(distill.tiled([first, second], 3), 3)
        finally:
            for path in (first, second):
                path.unlink(missing_ok=True)

    def test_a_game_appearing_in_two_artefacts_counts_once(self):
        # The union of a later run with a surviving one is exactly the case where a game could be counted twice,
        # and counting it twice would make a partial slice look complete.
        first = self.write("tile-c.json", ["g1", "g2"])
        second = self.write("tile-d.json", ["g1", "g2"])
        try:
            self.assertEqual(distill.tiled([first, second], 2), 2)
        finally:
            for path in (first, second):
                path.unlink(missing_ok=True)

    def test_a_slice_that_falls_short_is_refused(self):
        path = self.write("tile-e.json", ["g1", "g2"])
        try:
            with self.assertRaises(SystemExit) as caught:
                distill.tiled([path], 4)
            self.assertEqual(caught.exception.code, 1)
        finally:
            path.unlink(missing_ok=True)

    def test_an_episode_without_a_game_name_is_not_counted(self):
        # An artefact written before `gamefile` was recorded, or one whose field arrived as null, would
        # otherwise be counted as a game named `None` and could make a slice look covered when it is not.
        # It is skipped so that the shortfall surfaces as a refusal rather than as a bank built from
        # fewer games than the register says.
        path = HERE / "tile-g.json"
        path.write_text(
            json.dumps({"episodes": [{"gamefile": None, "won": True}, {"gamefile": "g1", "won": True}]}),
            encoding="utf-8",
        )
        try:
            self.assertEqual(distill.tiled([path], 1), 1)
            with self.assertRaises(SystemExit) as caught:
                distill.tiled([path], 2)
            self.assertEqual(caught.exception.code, 1)
        finally:
            path.unlink(missing_ok=True)

    def test_zero_expected_games_skips_the_check(self):
        path = self.write("tile-f.json", ["g1"])
        try:
            self.assertEqual(distill.tiled([path], 0), 1)
        finally:
            path.unlink(missing_ok=True)


class ProvenanceTest(unittest.TestCase):
    """Which corpus section a bank was distilled from, which is what makes a leak refusable rather than visible."""

    def write(self, name: str, split) -> Path:
        path = HERE / name
        payload = {"episodes": [{"gamefile": "g1", "won": True, "trajectory": "trial"}]}
        if split is not None:
            payload["summary"] = {"arm": "none", "split": split}
        path.write_text(json.dumps(payload), encoding="utf-8")
        return path

    def test_the_section_is_read_from_the_artefact_that_was_distilled(self):
        path = self.write("prov-a.json", "eval_in_distribution")
        try:
            self.assertEqual(distill.sections([path]), "eval_in_distribution")
        finally:
            path.unlink(missing_ok=True)

    def test_a_mixed_union_is_refused(self):
        # A bank built from two sections describes neither, and one of the two may be the section it would be
        # scored on — which is the only leak this lane can commit while every number still looks right.
        first = self.write("prov-b.json", "eval_in_distribution")
        second = self.write("prov-c.json", "eval_out_of_distribution")
        printed = io.StringIO()
        try:
            with contextlib.redirect_stdout(printed), self.assertRaises(SystemExit):
                distill.sections([first, second])
        finally:
            for path in (first, second):
                path.unlink(missing_ok=True)
        self.assertIn("mix corpus sections", printed.getvalue())

    def test_an_artefact_without_a_section_is_unknown_rather_than_assumed(self):
        # `None` is the honest answer for a file written before the field: it lets the dispatch decide that it
        # cannot prove the provenance, which is a different fact from "this was the held-out section".
        path = self.write("prov-d.json", None)
        try:
            self.assertIsNone(distill.sections([path]))
        finally:
            path.unlink(missing_ok=True)

    def test_one_section_across_two_artefacts_is_one_answer(self):
        first = self.write("prov-e.json", "train")
        second = self.write("prov-f.json", "train")
        try:
            self.assertEqual(distill.sections([first, second]), "train")
        finally:
            for path in (first, second):
                path.unlink(missing_ok=True)


class BuildTest(unittest.TestCase):
    """The pass itself, against a scripted provider."""

    def script(self, replies, usage=None):
        remaining = list(replies)
        seen = []

        def chat(messages, model, api_key, timeout):
            seen.append(messages)
            return (
                remaining.pop(0),
                usage
                or {
                    "prompt_tokens": 1_000,
                    "completion_tokens": 50,
                    "prompt_cache_hit_tokens": 800,
                    "prompt_cache_miss_tokens": 200,
                },
                0,
            )

        return chat, seen

    def chunks(self, count: int, size: int = 1) -> "list[list[dict]]":
        return distill.chunks_of(
            [{"gamefile": f"g{index}/game.tw-pddl", "trajectory": f"trial {index}"} for index in range(count)], size
        )

    def test_the_second_critique_sees_the_first_replys_rules(self):
        # This is the whole point of feeding the list back: a later chunk can agree with or edit an earlier
        # rule instead of restating it as a new one.
        chat, seen = self.script(
            [
                "ADD 1: Open the cabinet before taking anything out of it.",
                "AGREE 1: Open the cabinet before taking anything out of it.",
            ]
        )
        result = distill.build_bank(self.chunks(2), 20, "deepseek-flash", "k", 1.0, chat_fn=chat)
        self.assertEqual(len(result["bank"]), 1)
        self.assertEqual(result["bank"][0]["votes"], 3)
        self.assertIn("1. Open the cabinet before taking anything out of it.", seen[1][1]["content"])

    def test_the_bill_and_the_counters_are_the_ones_the_calls_reported(self):
        chat, _ = self.script(["ADD 1: Open the fridge first."])
        result = distill.build_bank(self.chunks(1), 20, "deepseek-flash", "k", 1.0, chat_fn=chat)
        self.assertEqual(result["calls"], 1)
        self.assertEqual(result["usage"]["prompt_tokens"], 1_000)
        self.assertEqual(result["usage"]["cache_hit_tokens"], 800)
        self.assertEqual(result["stats"]["applied"], 1)
        self.assertEqual(result["stats"]["operations"], 1)

    def test_the_retries_of_every_critique_are_summed_into_the_bank(self):
        # `driver.chat` returns the retry count beside the reply, and the bank is the only artefact that knows a
        # distillation survived a provider incident. The first version of this file unpacked two values and died on
        # the first critique of a paid run at 13:50 -- the unit tests agreed with it because their stubs returned
        # two as well.
        replies = ["ADD 1: Open the cabinet first.", "ADD 2: Close the fridge after use."]
        remaining = list(replies)

        def chat(messages, model, api_key, timeout):
            return remaining.pop(0), {"prompt_tokens": 10, "completion_tokens": 2, "prompt_cache_hit_tokens": 0, "prompt_cache_miss_tokens": 10}, 2

        result = distill.build_bank(self.chunks(2), 20, "m", "k", 1.0, "substring", 0, chat)
        self.assertEqual(result["stats"]["retries"], 4)

    def test_a_reply_with_no_operation_is_counted_rather_than_crashing(self):
        chat, _ = self.script(["The rules are complete.", "ADD 1: Open the fridge first."])
        result = distill.build_bank(self.chunks(2), 20, "deepseek-flash", "k", 1.0, chat_fn=chat)
        self.assertEqual(result["stats"]["empty_replies"], 1)
        self.assertEqual(len(result["bank"]), 1)

    def test_a_trace_prints_the_operations_of_the_first_replies(self):
        chat, _ = self.script(["ADD 1: Open the fridge first."])
        printed = io.StringIO()
        with contextlib.redirect_stdout(printed):
            distill.build_bank(self.chunks(1), 20, "deepseek-flash", "k", 1.0, trace=1, chat_fn=chat)
        self.assertIn("[critique 1/1] 1 operation(s)", printed.getvalue())


class MainTest(unittest.TestCase):
    """The command line: what it writes, and what it refuses to write."""

    def setUp(self):
        self.out = HERE / "bank-under-test.json"
        self.episodes = HERE / "episodes-under-test.json"
        self.original_chat = driver.chat
        self.key = os.environ.get("DEEPSEEK_API_KEY")

    def tearDown(self):
        driver.chat = self.original_chat
        for path in (self.out, self.episodes):
            path.unlink(missing_ok=True)
        if self.key is None:
            os.environ.pop("DEEPSEEK_API_KEY", None)
        else:
            os.environ["DEEPSEEK_API_KEY"] = self.key

    def episodes_with(self, count: int, won: bool = True, split: str = "") -> Path:
        payload = {
            "episodes": [
                        {
                            "gamefile": f"valid_seen/task-{index}/trial_t/game.tw-pddl",
                            "won": won,
                            "trajectory": f"You are in the middle of a room.\n> look\nNothing happens.",
                        }
                for index in range(count)
            ]
        }
        if split:
            # The sweep writes this header, and it is the only place a bank's provenance can come from.
            payload["summary"] = {"arm": "none", "split": split}
        self.episodes.write_text(json.dumps(payload), encoding="utf-8")
        return self.episodes

    def run_main(self, argv):
        original = sys.argv
        sys.argv = ["distill.py"] + argv
        try:
            return distill.main()
        finally:
            sys.argv = original

    def stub(self, replies):
        remaining = list(replies)
        driver.chat = lambda messages, model, api_key, timeout: (
            remaining.pop(0),
            {"prompt_tokens": 1_000, "completion_tokens": 50, "prompt_cache_hit_tokens": 0, "prompt_cache_miss_tokens": 1_000},
            0,
        )

    def test_a_bank_is_written_with_the_source_it_came_from(self):
        os.environ["DEEPSEEK_API_KEY"] = "test-key"
        self.stub(["ADD 1: Open the cabinet before taking anything out of it."])
        self.assertEqual(
            self.run_main(
                ["--episodes", str(self.episodes_with(8)), "--critique-num", "8", "--out", str(self.out)]
            ),
            0,
        )
        payload = json.loads(self.out.read_text(encoding="utf-8"))
        self.assertEqual(payload["schema"], distill.SCHEMA)
        self.assertEqual(len(payload["entries"]), 1)
        self.assertEqual(payload["cap"], 20)
        self.assertEqual(payload["source"]["episodes"], 8)
        self.assertEqual(payload["source"]["chunks"], 1)
        self.assertGreater(payload["bill"]["usd"], 0)

    def test_the_bank_records_the_section_it_read(self):
        # Without this field a dispatch cannot refuse to score a bank on the section that produced it, and the
        # leak would be a rate that looks like every other rate.
        os.environ["DEEPSEEK_API_KEY"] = "test-key"
        self.stub(["ADD 1: Open the cabinet before taking anything out of it."])
        self.assertEqual(
            self.run_main(
                ["--episodes", str(self.episodes_with(2, split="eval_in_distribution")), "--out", str(self.out)]
            ),
            0,
        )
        payload = json.loads(self.out.read_text(encoding="utf-8"))
        self.assertEqual(payload["source"]["train_split"], "eval_in_distribution")

    def test_the_bank_is_readable_by_the_arm_that_carries_it(self):
        # The one interface between the two files. A bank this file writes and `agent.py` cannot read is a
        # bank nothing carries, and the failure would surface on the paid run rather than here.
        os.environ["DEEPSEEK_API_KEY"] = "test-key"
        self.stub(["ADD 1: Open the cabinet before taking anything out of it."])
        self.assertEqual(
            self.run_main(["--episodes", str(self.episodes_with(2)), "--out", str(self.out)]), 0
        )
        payload = json.loads(self.out.read_text(encoding="utf-8"))
        rules = [entry["text"] for entry in payload["entries"]][: payload["cap"]]
        rendered = driver.render_pack(rules)
        self.assertTrue(rendered.startswith(driver.PACK_HEADER))
        self.assertIn("1. Open the cabinet before taking anything out of it.", rendered)

    def test_no_key_is_a_refusal_rather_than_an_offline_bank(self):
        os.environ.pop("DEEPSEEK_API_KEY", None)
        with self.assertRaises(SystemExit) as caught:
            self.run_main(["--episodes", str(self.episodes_with(2)), "--out", str(self.out)])
        self.assertEqual(caught.exception.code, 1)

    def test_no_win_is_a_refusal_rather_than_an_empty_bank(self):
        os.environ["DEEPSEEK_API_KEY"] = "test-key"
        with self.assertRaises(SystemExit) as caught:
            self.run_main(["--episodes", str(self.episodes_with(2, won=False)), "--out", str(self.out)])
        self.assertEqual(caught.exception.code, 1)

    def test_replies_the_parser_rejects_everywhere_fail_the_run(self):
        os.environ["DEEPSEEK_API_KEY"] = "test-key"
        self.stub(["I cannot help with that.", "No operations today."])
        with self.assertRaises(SystemExit) as caught:
            self.run_main(
                ["--episodes", str(self.episodes_with(2)), "--critique-num", "1", "--out", str(self.out)]
            )
        self.assertEqual(caught.exception.code, 1)

    def test_a_bank_that_drifts_past_the_caps_margin_fails(self):
        # The cap is soft in the competitor, so a bank that exceeds it is not a bug in the reply; it is the
        # fourth weakness the port exists to expose. A run that produced one is reported rather than written.
        os.environ["DEEPSEEK_API_KEY"] = "test-key"
        self.stub(
            [
                "\n".join(
                    f"ADD {index + 1}: Always do thing number {index} before anything else."
                    for index in range(26)
                )
            ]
        )
        with self.assertRaises(SystemExit) as caught:
            self.run_main(["--episodes", str(self.episodes_with(1)), "--out", str(self.out)])
        self.assertEqual(caught.exception.code, 1)

    def test_a_reply_that_adds_one_rule_twice_is_refused_rather_than_written(self):
        # ExpeL's arithmetic lets both ADDs land — neither has arrived when the other is checked — and that
        # is the right port of a streaming merge. The *bank* is the artefact a dispatch pays for, though, and
        # a bank carrying one rule twice renders it twice and charges the pack for both. So the merge keeps
        # the competitor's behaviour and the writer refuses the result, which is the only place the two
        # rules can disagree without changing what the arm does.
        os.environ["DEEPSEEK_API_KEY"] = "test-key"
        self.stub(
            [
                "ADD 1: Open the cabinet before taking anything out of it.\n"
                "ADD 2: Open the cabinet before taking anything out of it."
            ]
        )
        with self.assertRaises(SystemExit) as caught:
            self.run_main(["--episodes", str(self.episodes_with(1)), "--out", str(self.out)])
        self.assertEqual(caught.exception.code, 1)
        self.assertFalse(self.out.exists(), "a bank that failed its own check was written anyway")


class KindsTest(unittest.TestCase):
    """The subset filter, which is the only control this lane can build for a bank's *content*.

    A bank distilled from two task kinds and scored on all six carries the same shape as the registered bank and a
    different vocabulary. That is the experiment `44763220821` says is owed: its placebo was a permutation of the
    registered bank, which keeps every noun the bank had.
    """

    def episode(self, kind: str, index: int = 1) -> dict:
        """A won episode whose path is the shape the split actually publishes."""
        prefix = {
            "put": "pick_and_place_simple-Cup-None-Cabinet",
            "clean": "pick_clean_then_place_in_recep-Cup-None-Sink",
            "heat": "pick_heat_then_place_in_recep-Cup-None-Microwave",
            "cool": "pick_cool_then_place_in_recep-Apple-None-Fridge",
            "examine": "look_at_obj_in_light-Book-None-DeskLamp",
            "puttwo": "pick_two_obj_and_place-Cup-None-Shelf",
        }[kind]
        return {"gamefile": f"json_2.1.1/valid_seen/{prefix}-{index}/trial_T/game.tw-pddl", "trajectory": "t"}

    def test_two_kinds_keep_only_those_two(self):
        episodes = [self.episode(kind, index) for kind in ("put", "clean", "heat", "cool") for index in (1, 2)]
        kept = distill.kept(episodes, "cool,heat")
        self.assertEqual(len(kept), 4)
        self.assertEqual({distill.driver.task_kind_of(e["gamefile"]) for e in kept}, {"cool", "heat"})

    def test_no_filter_keeps_everything(self):
        episodes = [self.episode("put", 1), self.episode("cool", 1)]
        self.assertEqual(distill.kept(episodes, ""), episodes)

    def test_whitespace_is_not_a_kind(self):
        episodes = [self.episode("put", 1)]
        self.assertEqual(len(distill.kept(episodes, " put , ")), 1)

    def refused(self, kinds, episodes):
        """The one sentence a refused filter prints, which is the whole of what an operator sees."""
        printed = io.StringIO()
        with self.assertRaises(SystemExit) as caught, contextlib.redirect_stdout(printed):
            distill.kept(episodes, kinds)
        self.assertNotEqual(caught.exception.code, 0)
        return printed.getvalue()

    def test_a_kind_the_split_does_not_publish_is_refused_with_the_list_it_does(self):
        message = self.refused("put,oracle", [self.episode("put", 1)])
        self.assertIn("oracle", message)
        self.assertIn("puttwo", message)

    def test_a_filter_that_keeps_none_is_refused_rather_than_distilling_from_nothing(self):
        self.assertIn("nothing", self.refused("cool", [self.episode("put", 1)]))


class CallerContractTest(unittest.TestCase):
    """The seam between this module and the driver it calls, which is the one thing a scripted caller cannot check.

    Run `44743739868` drove 140 training games, joined two runs to cover them, and then died at
    `reply, reported = caller(...)` with `ValueError: too many values to unpack (expected 2)`: `agent.chat` had
    grown a third element when the retry table was added, and this caller was not updated with it. Every test
    above passes a scripted chat function, so every test above kept answering with the shape of a driver that no
    longer existed — a scripted caller is a stand-in for a provider, and it cannot stand in for the signature.

    So this class passes the driver itself and replaces only the socket, which is the boundary the driver already
    treats as data.
    """

    def chunks(self, count: int, size: int = 1) -> "list[list[dict]]":
        return distill.chunks_of(
            [{"gamefile": f"g{index}/game.tw-pddl", "trajectory": f"trial {index}"} for index in range(count)], size
        )

    def completion(self, text, prompt_tokens=900):
        return {
            "choices": [{"message": {"content": text}}],
            "usage": {
                "prompt_tokens": prompt_tokens,
                "completion_tokens": 40,
                "prompt_cache_hit_tokens": prompt_tokens // 2,
                "prompt_cache_miss_tokens": prompt_tokens // 2,
            },
        }

    def with_socket(self, answers):
        """The driver's own `chat`, with `attempt_once` answering from a list; each answer is a payload or an error."""
        remaining = list(answers)
        original = driver.attempt_once

        def attempt_once(body, url, api_key, timeout):
            answer = remaining.pop(0)
            if isinstance(answer, BaseException):
                raise answer
            return answer

        driver.attempt_once = attempt_once
        self.addCleanup(setattr, driver, "attempt_once", original)
        return lambda *args: driver.chat(*args, sleep=lambda _: None)

    def test_the_real_driver_satisfies_the_caller_this_module_calls(self):
        caller = self.with_socket([self.completion("ADD 1: Open the fridge before taking the lettuce.")])
        result = distill.build_bank(self.chunks(1), 20, "deepseek-flash", "k", 1.0, chat_fn=caller)
        self.assertEqual(len(result["bank"]), 1)
        self.assertEqual(result["bank"][0]["text"], "Open the fridge before taking the lettuce.")
        self.assertEqual(result["usage"]["prompt_tokens"], 900)
        self.assertEqual(result["calls"], 1)

    def test_a_answer_that_needed_the_retry_table_is_counted_rather_than_lost(self):
        refusal = urllib.error.HTTPError("https://api.deepseek.com", 429, "slow down", {}, io.BytesIO(b"{}"))
        caller = self.with_socket(
            [refusal, self.completion("ADD 1: Open the fridge before taking the lettuce.")]
        )
        result = distill.build_bank(self.chunks(1), 20, "deepseek-flash", "k", 1.0, chat_fn=caller)
        self.assertEqual(result["stats"]["retries"], 1)
        self.assertEqual(result["calls"], 1)
        self.assertEqual(result["usage"]["prompt_tokens"], 900)



class ContrastPromptTest(unittest.TestCase):
    """The competitor's success/failure contrast, verbatim and with its own suffix rule."""

    def test_the_system_line_is_the_competitors_compare_instruction(self):
        messages = distill.compare_messages([], "put a mug on the desk", "success trial", "failure trial", 20)
        self.assertEqual(messages[0]["role"], "system")
        self.assertEqual(
            messages[0]["content"],
            "You will be given two previous task trials in which you were placed in a household environment and a "
            "task to complete: one successful and one unsuccessful trial. You failed the trial because you reached "
            "the maximum allowed number of steps without completing the task.",
        )

    def test_the_human_message_carries_both_trials_the_task_and_the_rules(self):
        bank = [{"text": "Open the cabinet first.", "votes": 2}]
        messages = distill.compare_messages(bank, "put a mug on the desk", "SUCCESS BODY", "FAIL BODY", 20)
        human = messages[1]["content"]
        for piece in (
            "TRIAL TASK:\nput a mug on the desk",
            "SUCCESSFUL TRIAL:\nSUCCESS BODY",
            "FAILED TRIAL:\nFAIL BODY",
            "Here are the EXISTING RULES:\n1. Open the cabinet first.",
            "GENERAL and HIGH LEVEL critiques of the failed trial",
        ):
            self.assertIn(piece, human)
        self.assertTrue(human.endswith(distill.CRITIQUE_SUFFIX_NOT_FULL))

    def test_a_full_list_gets_the_remove_first_suffix(self):
        bank = [{"text": f"Rule {index}.", "votes": 2} for index in range(20)]
        messages = distill.compare_messages(bank, "task", "ok", "fail", 20)
        self.assertTrue(messages[1]["content"].endswith(distill.CRITIQUE_SUFFIX_FULL))


class ContrastDataTest(unittest.TestCase):
    """Which episodes are failures, how their task is read, and how a pair is chosen."""

    def episode(self, name: str, won: bool, kind: str, task: str = "put a mug on the desk") -> dict:
        return {
            "gamefile": f"json_2.1.1/valid_seen/{name}/game.tw-pddl",
            "won": won,
            "task_kind": kind,
            "trajectory": f"You are in the middle of a room.\n\nYour task is to: {task}.\n> go to desk 1\nOK.",
        }

    def write(self, episodes: list, path: Path) -> Path:
        path.write_text(json.dumps({"episodes": episodes}), encoding="utf-8")
        return path

    def test_a_game_won_in_any_artifact_is_not_a_failure(self):
        good = self.episode("a", False, "put")
        retried = self.episode("a", True, "put")
        other = self.episode("b", False, "cool")
        first = self.write([good, other], HERE / "contrast-a.json")
        second = self.write([retried], HERE / "contrast-b.json")
        try:
            lost = distill.failures([first, second])
            self.assertEqual([item["gamefile"].split("/")[2] for item in lost], ["b"])
        finally:
            first.unlink(missing_ok=True)
            second.unlink(missing_ok=True)

    def test_failures_are_deduplicated_and_sorted_by_game(self):
        episodes = [self.episode("b", False, "put"), self.episode("a", False, "put"), self.episode("b", False, "put")]
        path = self.write(episodes, HERE / "contrast-c.json")
        try:
            lost = distill.failures([path])
            self.assertEqual([item["gamefile"].split("/")[2] for item in lost], ["a", "b"])
        finally:
            path.unlink(missing_ok=True)

    def test_a_failure_without_a_trajectory_is_refused(self):
        broken = self.episode("a", False, "put")
        broken["trajectory"] = ""
        path = self.write([broken], HERE / "contrast-d.json")
        try:
            with self.assertRaises(SystemExit) as caught:
                distill.failures([path])
            self.assertEqual(caught.exception.code, 1)
        finally:
            path.unlink(missing_ok=True)

    def test_the_task_line_is_read_from_the_trajectory(self):
        episode = self.episode("a", True, "put", task="put a mug on the desk")
        self.assertEqual(distill.task_of(episode), "put a mug on the desk")

    def test_the_task_falls_back_to_the_kind_when_the_line_is_absent(self):
        episode = dict(self.episode("a", True, "put"), trajectory="No task line here.")
        self.assertEqual(distill.task_of(episode), "put")

    def test_pairs_are_kind_matched_and_cycled_deterministically(self):
        success_a = self.episode("s1", True, "put")
        success_b = self.episode("s2", True, "put")
        fail_a = self.episode("f1", False, "put")
        fail_b = self.episode("f2", False, "put")
        fail_c = self.episode("f3", False, "put")
        pairs = distill.contrast_pairs([success_b, success_a], [fail_c, fail_a, fail_b])
        self.assertEqual([pair["failure"]["gamefile"].split("/")[2] for pair in pairs], ["f1", "f2", "f3"])
        self.assertEqual([pair["success"]["gamefile"].split("/")[2] for pair in pairs], ["s1", "s2", "s1"])
        self.assertEqual([pair["kind"] for pair in pairs], ["put", "put", "put"])

    def test_a_failure_kind_without_a_success_is_refused(self):
        success = self.episode("s1", True, "put")
        fail = self.episode("f1", False, "cool")
        with self.assertRaises(SystemExit) as caught:
            distill.contrast_pairs([success], [fail])
        self.assertEqual(caught.exception.code, 1)


    def test_an_episode_without_a_kind_is_classified_from_its_directory(self):
        success = {
            "gamefile": "json_2.1.1/valid_seen/pick_and_place-mug/trial_t/game.tw-pddl",
            "won": True,
            "trajectory": "Your task is to: put a mug on the desk.\n> put mug on desk\nOK.",
        }
        fail = {
            "gamefile": "json_2.1.1/valid_seen/pick_and_place-cup/trial_t/game.tw-pddl",
            "won": False,
            "trajectory": "Your task is to: put a cup on the desk.\n> go to desk\nOK.",
        }
        pairs = distill.contrast_pairs([success], [fail])
        self.assertEqual(pairs[0]["kind"], "put")
        self.assertEqual(pairs[0]["task"], "put a cup on the desk")


class ContrastBuildTest(unittest.TestCase):
    """The contrast pass itself, against a scripted provider."""

    def pairs(self, count: int) -> "list[dict]":
        return [
            {
                "task": f"task {index}",
                "success": {"gamefile": f"s{index}", "task_kind": "put", "trajectory": f"success {index}"},
                "failure": {"gamefile": f"f{index}", "task_kind": "put", "trajectory": f"failure {index}"},
                "kind": "put",
            }
            for index in range(count)
        ]

    def script(self, replies):
        remaining = list(replies)
        seen = []

        def chat(messages, model, api_key, timeout):
            seen.append(messages)
            return (
                remaining.pop(0),
                {"prompt_tokens": 1_000, "completion_tokens": 50, "prompt_cache_hit_tokens": 800, "prompt_cache_miss_tokens": 200},
                0,
            )

        return chat, seen

    def test_one_critique_per_pair_and_the_second_sees_the_first_replys_rules(self):
        chat, seen = self.script(
            [
                "ADD 1: Try move <object> to <location> when put fails.",
                "AGREE 1: Try move <object> to <location> when put fails.",
            ]
        )
        result = distill.build_contrast_bank(self.pairs(2), 20, "deepseek-flash", "k", 1.0, chat_fn=chat)
        self.assertEqual(result["calls"], 2)
        self.assertEqual(len(result["bank"]), 1)
        self.assertEqual(result["bank"][0]["votes"], 3)
        self.assertIn("1. Try move <object> to <location> when put fails.", seen[1][1]["content"])
        self.assertIn("FAILED TRIAL:\nfailure 1", seen[1][1]["content"])

    def test_a_reply_with_no_operation_is_counted_rather_than_crashing(self):
        chat, _ = self.script(["The list is complete.", "ADD 1: Open the drawer first."])
        result = distill.build_contrast_bank(self.pairs(2), 20, "deepseek-flash", "k", 1.0, chat_fn=chat)
        self.assertEqual(result["stats"]["empty_replies"], 1)
        self.assertEqual(len(result["bank"]), 1)

    def test_a_trace_prints_the_operations_of_the_first_contrasts(self):
        chat, _ = self.script(["ADD 1: Open the drawer first."])
        printed = io.StringIO()
        with contextlib.redirect_stdout(printed):
            distill.build_contrast_bank(self.pairs(1), 20, "deepseek-flash", "k", 1.0, trace=1, chat_fn=chat)
        self.assertIn("[contrast 1/1] 1 operation(s)", printed.getvalue())

    def test_retries_are_summed_into_the_contrast_pass(self):
        remaining = ["ADD 1: Check the drawer first."]

        def chat(messages, model, api_key, timeout):
            return remaining.pop(0), {"prompt_tokens": 10, "completion_tokens": 2, "prompt_cache_hit_tokens": 0, "prompt_cache_miss_tokens": 10}, 3

        result = distill.build_contrast_bank(self.pairs(1), 20, "m", "k", 1.0, "substring", 0, chat)
        self.assertEqual(result["stats"]["retries"], 3)
        self.assertEqual(result["calls"], 1)


class ContrastMainTest(unittest.TestCase):
    """`--contrast` writes the compare-sourced bank and refuses a pass with no failures."""

    def setUp(self):
        self.out = HERE / "contrast-bank-under-test.json"
        self.episodes = HERE / "contrast-episodes-under-test.json"
        self.original_chat = driver.chat
        self.key = os.environ.get("DEEPSEEK_API_KEY")

    def tearDown(self):
        driver.chat = self.original_chat
        self.out.unlink(missing_ok=True)
        self.episodes.unlink(missing_ok=True)
        if self.key is None:
            os.environ.pop("DEEPSEEK_API_KEY", None)
        else:
            os.environ["DEEPSEEK_API_KEY"] = self.key

    def episodes_with(self, count: int) -> Path:
        episodes = []
        for index in range(count):
            episodes.append(
                {
                    "gamefile": f"valid_seen/pick_and_place-win-{index}/game.tw-pddl",
                    "won": True,
                    "task_kind": "put",
                    "trajectory": f"Your task is to: put object {index} on desk.\n> put object {index} on desk\nOK.",
                }
            )
            episodes.append(
                {
                    "gamefile": f"valid_seen/pick_and_place-fail-{index}/game.tw-pddl",
                    "won": False,
                    "task_kind": "put",
                    "trajectory": f"Your task is to: put object {index} on desk.\n> go to desk 1\nOK.",
                }
            )
        self.episodes.write_text(json.dumps({"episodes": episodes}), encoding="utf-8")
        return self.episodes

    def test_a_contrast_bank_names_the_compare_prompt_and_its_pairs(self):
        os.environ["DEEPSEEK_API_KEY"] = "test-key"
        remaining = ["ADD 1: Use move <object> to <location> after two failed puts.", "ADD 2: Open the drawer first."]
        driver.chat = lambda messages, model, api_key, timeout: (
            remaining.pop(0),
            {"prompt_tokens": 1_000, "completion_tokens": 50, "prompt_cache_hit_tokens": 0, "prompt_cache_miss_tokens": 1_000},
            0,
        )
        original = sys.argv
        sys.argv = ["distill.py", "--episodes", str(self.episodes_with(2)), "--contrast", "--out", str(self.out)]
        try:
            self.assertEqual(distill.main(), 0)
        finally:
            sys.argv = original
        payload = json.loads(self.out.read_text(encoding="utf-8"))
        self.assertEqual(payload["source"]["prompt"], "compare_existing_rules@LeapLabTHU/ExpeL:e41ec9a2")
        self.assertEqual(payload["source"]["pairs"], 2)
        self.assertEqual(payload["source"]["failures"], 2)
        self.assertEqual(payload["source"]["successes"], 2)
        self.assertEqual(payload["calls"], 2)
        self.assertEqual(len(payload["entries"]), 2)

    def test_distill_kinds_filter_the_failures_contrasted(self):
        os.environ["DEEPSEEK_API_KEY"] = "test-key"
        episodes = self.episodes_with(1)
        payload = json.loads(episodes.read_text(encoding="utf-8"))
        payload["episodes"].append(
            {
                "gamefile": "valid_seen/pick_cool_then_place-cool-fail-0/game.tw-pddl",
                "won": False,
                "task_kind": "cool",
                "trajectory": "Your task is to: cool a cup.\n> go to fridge 1\nOK.",
            }
        )
        payload["episodes"].append(
            {
                "gamefile": "valid_seen/pick_cool_then_place-win-0/game.tw-pddl",
                "won": True,
                "task_kind": "cool",
                "trajectory": "Your task is to: cool a cup.\n> cool cup\nOK.",
            }
        )
        episodes.write_text(json.dumps(payload), encoding="utf-8")
        driver.chat = lambda messages, model, api_key, timeout: (
            "ADD 1: Open the drawer before cooling.",
            {"prompt_tokens": 1_000, "completion_tokens": 50, "prompt_cache_hit_tokens": 0, "prompt_cache_miss_tokens": 1_000},
            0,
        )
        original = sys.argv
        sys.argv = [
            "distill.py", "--episodes", str(episodes), "--contrast", "--kinds", "put", "--out", str(self.out)
        ]
        try:
            self.assertEqual(distill.main(), 0)
        finally:
            sys.argv = original
        payload = json.loads(self.out.read_text(encoding="utf-8"))
        self.assertEqual(payload["source"]["failures"], 1)
        self.assertEqual(payload["source"]["pairs"], 1)
        self.assertEqual(payload["calls"], 1)

    def test_a_pass_without_failures_is_refused_rather_than_written(self):
        os.environ["DEEPSEEK_API_KEY"] = "test-key"
        only_wins = self.episodes.with_name("contrast-wins-under-test.json")
        only_wins.write_text(
            json.dumps(
                {
                    "episodes": [
                        {
                            "gamefile": "valid_seen/w/game.tw-pddl",
                            "won": True,
                            "task_kind": "put",
                            "trajectory": "Your task is to: put x on desk.\n> put x on desk\nOK.",
                        }
                    ]
                }
            ),
            encoding="utf-8",
        )
        original = sys.argv
        sys.argv = ["distill.py", "--episodes", str(only_wins), "--contrast", "--out", str(self.out)]
        try:
            with self.assertRaises(SystemExit) as caught:
                distill.main()
            self.assertEqual(caught.exception.code, 1)
        finally:
            sys.argv = original
            only_wins.unlink(missing_ok=True)


class SeedBankTest(unittest.TestCase):
    """The bank a contrast critique starts from, and what `seed_bank` refuses before a call is paid for."""

    def setUp(self):
        self.dir = HERE / "seed-under-test"
        self.dir.mkdir(exist_ok=True)

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def write_seed(self, entries, name: str = "seed.json") -> Path:
        path = self.dir / name
        path.write_text(json.dumps({"schema": distill.SCHEMA, "entries": entries, "cap": 20}), encoding="utf-8")
        return path

    def test_a_seed_bank_loads_its_rules_with_votes_length_and_hash(self):
        path = self.write_seed(
            [
                {"text": "Open the safe first.", "votes": 4},
                {"text": "Go to the receptacle before putting.", "votes": 2},
            ]
        )
        entries, info = distill.seed_bank(str(path))
        self.assertEqual(
            [entry["text"] for entry in entries],
            ["Open the safe first.", "Go to the receptacle before putting."],
        )
        self.assertEqual([entry["votes"] for entry in entries], [4, 2])
        self.assertEqual(info["bank"], "seed.json")
        self.assertEqual(info["entries"], 2)
        self.assertEqual(info["text_chars"], len("Open the safe first.") + len("Go to the receptacle before putting."))
        self.assertEqual(info["sha256"], hashlib.sha256(path.read_bytes()).hexdigest())

    def test_a_seeded_rule_keeps_its_kind_tags(self):
        path = self.write_seed([{"text": "Open the safe first.", "votes": 3, "kinds": ["puttwo"]}])
        entries, _ = distill.seed_bank(str(path))
        self.assertEqual(entries[0]["kinds"], ["puttwo"])

    def test_a_seed_a_dispatch_could_not_read_is_refused(self):
        path = self.write_seed(
            [
                {"text": "Open the safe first.", "votes": 4},
                {"text": "Open the safe first. Open the safe first.", "votes": 1},
            ]
        )
        with self.assertRaises(SystemExit) as caught:
            distill.seed_bank(str(path))
        self.assertEqual(caught.exception.code, 1)

    def test_a_missing_seed_file_is_refused(self):
        with self.assertRaises(SystemExit) as caught:
            distill.seed_bank(str(self.dir / "absent.json"))
        self.assertEqual(caught.exception.code, 1)

    def test_a_seed_rule_without_votes_is_refused_rather_than_defaulted(self):
        path = self.write_seed([{"text": "Open the safe first."}])
        with self.assertRaises(SystemExit) as caught:
            distill.seed_bank(str(path))
        self.assertEqual(caught.exception.code, 1)


class ContrastSeedBuildTest(unittest.TestCase):
    """The contrast pass fed a bank it already has: ExpeL's refine step, not its extraction step."""

    def pairs(self, count: int) -> "list[dict]":
        return [
            {
                "task": f"task {index}",
                "success": {"gamefile": f"s{index}", "task_kind": "puttwo", "trajectory": f"success {index}"},
                "failure": {"gamefile": f"f{index}", "task_kind": "puttwo", "trajectory": f"failure {index}"},
                "kind": "puttwo",
            }
            for index in range(count)
        ]

    def script(self, replies):
        remaining = list(replies)
        seen = []

        def chat(messages, model, api_key, timeout):
            seen.append(messages)
            return (
                remaining.pop(0),
                {"prompt_tokens": 1_000, "completion_tokens": 50, "prompt_cache_hit_tokens": 800, "prompt_cache_miss_tokens": 200},
                0,
            )

        return chat, seen

    def seed(self):
        return [
            {"text": "Open the safe first.", "votes": 4},
            {"text": "Go to the receptacle before putting.", "votes": 2},
        ]

    def test_each_critique_reads_the_seed_rules_as_existing_rules(self):
        chat, seen = self.script(["AGREE 1: Open the safe first."])
        distill.build_contrast_bank(self.pairs(1), 20, "deepseek-flash", "k", 1.0, chat_fn=chat, seed=self.seed())
        self.assertIn("1. Open the safe first.\n2. Go to the receptacle before putting.", seen[0][1]["content"])

    def test_an_edit_lands_on_the_seed_rule_and_keeps_its_support(self):
        chat, _ = self.script(["EDIT 2: Go to the receptacle before putting an object in it."])
        result = distill.build_contrast_bank(
            self.pairs(1), 20, "deepseek-flash", "k", 1.0, chat_fn=chat, seed=self.seed()
        )
        self.assertEqual(len(result["bank"]), 2)
        by_text = {entry["text"]: entry["votes"] for entry in result["bank"]}
        self.assertEqual(by_text["Open the safe first."], 4)
        self.assertEqual(by_text["Go to the receptacle before putting an object in it."], 3)

    def test_an_add_lands_beside_the_seed_rules(self):
        chat, _ = self.script(["ADD 1: After taking the second object, go to the receptacle before putting it."])
        result = distill.build_contrast_bank(
            self.pairs(1), 20, "deepseek-flash", "k", 1.0, chat_fn=chat, seed=self.seed()
        )
        self.assertEqual(len(result["bank"]), 3)
        self.assertEqual(
            {entry["text"] for entry in result["bank"]},
            {
                "Open the safe first.",
                "Go to the receptacle before putting.",
                "After taking the second object, go to the receptacle before putting it.",
            },
        )

    def test_the_peak_counts_the_seed_entries(self):
        chat, _ = self.script(["ADD 1: After taking the second object, go to the receptacle before putting it."])
        seed = [{"text": f"Seed rule number {index} is distinct.", "votes": 2} for index in range(24)]
        result = distill.build_contrast_bank(self.pairs(1), 20, "deepseek-flash", "k", 1.0, chat_fn=chat, seed=seed)
        self.assertEqual(result["stats"]["peak"], 25)


class ContrastSeedMainTest(unittest.TestCase):
    """`--contrast --seed-bank` writes the refined bank and names the bank that seeded it."""

    def setUp(self):
        self.out = HERE / "seeded-bank-under-test.json"
        self.episodes = HERE / "seeded-episodes-under-test.json"
        self.seed = HERE / "seed-main-under-test.json"
        self.original_chat = driver.chat
        self.key = os.environ.get("DEEPSEEK_API_KEY")

    def tearDown(self):
        driver.chat = self.original_chat
        for path in (self.out, self.episodes, self.seed):
            path.unlink(missing_ok=True)
        if self.key is None:
            os.environ.pop("DEEPSEEK_API_KEY", None)
        else:
            os.environ["DEEPSEEK_API_KEY"] = self.key

    def episodes_with_puttwo_and_put(self) -> Path:
        payload = {
            "episodes": [
                {
                    "gamefile": "valid_seen/pick_two_obj_and_place-win-0/game.tw-pddl",
                    "won": True,
                    "task_kind": "puttwo",
                    "trajectory": "Your task is to: put two soapbar in garbagecan.\n> go to garbagecan 1\nOK.",
                },
                {
                    "gamefile": "valid_seen/pick_two_obj_and_place-fail-0/game.tw-pddl",
                    "won": False,
                    "task_kind": "puttwo",
                    "trajectory": "Your task is to: put two soapbar in garbagecan.\n> put soapbar 2 in garbagecan 1\nNothing happens.",
                },
                {
                    "gamefile": "valid_seen/pick_and_place-win-0/game.tw-pddl",
                    "won": True,
                    "task_kind": "put",
                    "trajectory": "Your task is to: put a cup on the desk.\n> put cup 1 on desk 1\nOK.",
                },
                {
                    "gamefile": "valid_seen/pick_and_place-fail-0/game.tw-pddl",
                    "won": False,
                    "task_kind": "put",
                    "trajectory": "Your task is to: put a cup on the desk.\n> go to desk 1\nOK.",
                },
            ]
        }
        self.episodes.write_text(json.dumps(payload), encoding="utf-8")
        return self.episodes

    def run_main(self, argv):
        original = sys.argv
        sys.argv = ["distill.py"] + argv
        try:
            return distill.main()
        finally:
            sys.argv = original

    def replies(self, *answers):
        remaining = list(answers)
        driver.chat = lambda messages, model, api_key, timeout: (
            remaining.pop(0),
            {"prompt_tokens": 1_000, "completion_tokens": 50, "prompt_cache_hit_tokens": 0, "prompt_cache_miss_tokens": 1_000},
            0,
        )

    def test_a_seeded_puttwo_contrast_records_the_bank_it_refined(self):
        os.environ["DEEPSEEK_API_KEY"] = "test-key"
        self.seed.write_text(
            json.dumps({"schema": distill.SCHEMA, "cap": 20, "entries": [{"text": "Open the safe first.", "votes": 4}]}),
            encoding="utf-8",
        )
        self.replies("AGREE 1: Open the safe first.")
        self.assertEqual(
            self.run_main(
                [
                    "--episodes", str(self.episodes_with_puttwo_and_put()), "--contrast", "--kinds", "puttwo",
                    "--seed-bank", str(self.seed), "--out", str(self.out),
                ]
            ),
            0,
        )
        payload = json.loads(self.out.read_text(encoding="utf-8"))
        source = payload["source"]
        self.assertEqual(source["prompt"], "compare_existing_rules@LeapLabTHU/ExpeL:e41ec9a2")
        self.assertEqual(source["mode"], "kind-matched success/failure contrast seeded with an existing bank")
        self.assertEqual(source["seed"]["bank"], self.seed.name)
        self.assertEqual(source["seed"]["entries"], 1)
        self.assertEqual(source["seed"]["text_chars"], len("Open the safe first."))
        self.assertEqual(source["pairs"], 1)
        self.assertEqual(source["failures"], 1)
        self.assertEqual([entry["text"] for entry in payload["entries"]], ["Open the safe first."])
        self.assertEqual(payload["entries"][0]["votes"], 5)

    def test_a_seed_without_contrast_is_refused(self):
        os.environ["DEEPSEEK_API_KEY"] = "test-key"
        self.seed.write_text(
            json.dumps({"schema": distill.SCHEMA, "cap": 20, "entries": [{"text": "Open the safe first.", "votes": 4}]}),
            encoding="utf-8",
        )
        with self.assertRaises(SystemExit) as caught:
            self.run_main(
                ["--episodes", str(self.episodes_with_puttwo_and_put()), "--seed-bank", str(self.seed), "--out", str(self.out)]
            )
        self.assertEqual(caught.exception.code, 1)

    def test_a_missing_seed_is_refused_before_a_call(self):
        os.environ["DEEPSEEK_API_KEY"] = "test-key"
        driver.chat = lambda *args: self.fail("a missing seed must be refused before any call is paid for")
        with self.assertRaises(SystemExit) as caught:
            self.run_main(
                [
                    "--episodes", str(self.episodes_with_puttwo_and_put()), "--contrast",
                    "--seed-bank", str(self.seed), "--out", str(self.out),
                ]
            )
        self.assertEqual(caught.exception.code, 1)


if __name__ == "__main__":
    unittest.main(verbosity=1)
