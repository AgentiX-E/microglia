"""Tests for the R324 zero-call audit: harm rows, RR(k), build/check and every refusal."""

from __future__ import annotations

import io
import json
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import audit  # noqa: E402


def episode(game: str, kind: str = "examine", won: bool = False, *, steps: int = 50, calls: int = 50,
            budget: bool = True, truncated: bool = False, seq: str = "") -> dict:
    observations = [37] + [16 if ch == "1" else 40 for ch in seq]
    return {
        "gamefile": game,
        "task_kind": kind,
        "won": won,
        "steps": steps,
        "calls": calls,
        "budget_exhausted": budget,
        "truncated": truncated,
        "actions": len(seq),
        "invalid_actions": seq.count("1"),
        "observe_chars": observations,
    }


def slice_doc(model: str, arm: str, episodes: "list[dict]", *, usd: float = 0.1, calls: int = 10) -> dict:
    return {
        "summary": {
            "model": model,
            "arm_label": arm,
            "bill": {"usd": usd},
            "calls": calls,
        },
        "episodes": episodes,
    }


class RecoveryTest(unittest.TestCase):
    def test_a_trace_without_anomalies_has_no_episodes_and_null_rates(self):
        episodes, counts = audit.recovery_counts("0000")
        self.assertEqual(episodes, 0)
        self.assertEqual(counts, {1: 0, 3: 0, 5: 0, 10: 0})
        block = audit.aggregate_recovery(["0000", ""])
        self.assertEqual(block["anomalyEpisodes"], 0)
        self.assertEqual(block["perK"]["1"], {"recovered": 0, "rate": None, "ciLow": None, "ciHigh": None})

    def test_a_single_anomaly_recovers_at_the_distance_to_the_next_advancing_step(self):
        episodes, counts = audit.recovery_counts("101")
        self.assertEqual(episodes, 2)
        self.assertEqual(counts, {1: 1, 3: 1, 5: 1, 10: 1})
        episodes, counts = audit.recovery_counts("1100")
        self.assertEqual(episodes, 1)
        self.assertEqual(counts, {1: 0, 3: 1, 5: 1, 10: 1})

    def test_a_run_of_anomalies_is_one_episode_clocked_from_its_first_step(self):
        episodes, counts = audit.recovery_counts("011100", ks=(2, 3, 4))
        self.assertEqual(episodes, 1)
        self.assertEqual(counts, {2: 0, 3: 1, 4: 1})

    def test_an_anomaly_at_the_end_is_unrecovered_at_every_k(self):
        episodes, counts = audit.recovery_counts("0101")
        self.assertEqual(episodes, 2)
        self.assertEqual(counts, {1: 1, 3: 1, 5: 1, 10: 1})

    def test_bad_trace_characters_and_k_values_are_refused(self):
        for bad in ["2", "x0"]:
            with self.assertRaises(audit.AuditError):
                audit.recovery_counts(bad)
        for ks in ((0,), (-1,), (1, 1), (True,)):
            with self.assertRaises(audit.AuditError):
                audit.recovery_counts("10", ks=ks)

    def test_recovery_block_without_anomalies_has_null_rates(self):
        block = audit.recovery_block("00")
        self.assertEqual(block["anomalyEpisodes"], 0)
        self.assertIsNone(block["perK"]["1"]["rate"])

    def test_recovery_block_carries_rates_and_wilson_intervals(self):
        block = audit.recovery_block("1010")
        self.assertEqual(block["anomalyEpisodes"], 2)
        entry = block["perK"]["1"]
        self.assertEqual(entry["recovered"], 2)
        self.assertEqual(entry["rate"], 1.0)
        self.assertAlmostEqual(entry["ciLow"], 0.34238, places=6)
        self.assertEqual(entry["ciHigh"], 1.0)

    def test_wilson_refuses_impossible_denominators_and_counts(self):
        with self.assertRaises(audit.AuditError):
            audit.wilson(0, 0)
        with self.assertRaises(audit.AuditError):
            audit.wilson(3, 2)
        low, high = audit.wilson(0, 5)
        self.assertEqual(low, 0.0)
        self.assertGreater(high, 0.0)

    def test_aggregate_adds_episodes_and_counts_over_many_traces(self):
        block = audit.aggregate_recovery(["10", "110", ""])
        self.assertEqual(block["anomalyEpisodes"], 2)
        self.assertEqual(block["perK"]["1"]["recovered"], 1)
        self.assertEqual(block["perK"]["3"]["recovered"], 2)


class HarmTest(unittest.TestCase):
    def cell(self, episodes: "list[dict]", model: str = "m") -> dict:
        return {"models": model, "arm": "a", "rows": [audit._episode_row(item) for item in episodes]}

    def test_harms_and_helps_are_paired_and_classified(self):
        treatment = self.cell([
            episode("g1", "examine", won=False, steps=50, budget=True, seq="10"),
            episode("g2", "heat", won=False, steps=50, budget=False, seq="10"),
            episode("g3", "cool", won=True, steps=8, budget=False, seq="0"),
            episode("g4", "put", won=True, steps=9, budget=False, seq="0"),
            episode("g5", "put", won=False, steps=12, budget=False, seq="0"),
            episode("g6", "clean", won=False, steps=12, budget=False, seq="0"),
        ])
        control = self.cell([
            episode("g1", "examine", won=True, steps=6, budget=False, seq="0"),
            episode("g2", "heat", won=True, steps=6, budget=False, seq="0"),
            episode("g3", "cool", won=False, steps=20, budget=False, seq="0"),
            episode("g4", "put", won=False, steps=20, budget=False, seq="0"),
            episode("g5", "put", won=False, steps=20, budget=False, seq="0"),
            episode("g6", "clean", won=False, steps=20, budget=False, seq="0"),
        ])
        block = audit.harm_block(treatment, control)
        self.assertEqual(block["games"], 6)
        self.assertEqual(block["helped"], 2)
        self.assertEqual(block["harmed"], 2)
        self.assertEqual(block["discordant"], 4)
        self.assertEqual(block["harm_kinds"], {"examine": 1, "heat": 1})
        self.assertEqual(block["helped_kinds"], {"cool": 1, "put": 1})
        self.assertTrue(block["all_harms_end_at_cap"])
        self.assertTrue(block["all_harms_calls_at_cap"])
        self.assertFalse(block["all_harms_budget_exhausted"])
        self.assertEqual(block["budget_exhausted_harms"], 1)
        self.assertEqual(block["env_done_at_cap_harms"], 1)
        self.assertEqual(len(block["rows"]), 2)
        self.assertEqual(block["rows"][0]["treatment"]["steps"], 50)

    def test_unpaired_games_are_refused_with_the_side_counts(self):
        treatment = self.cell([episode("g1", seq="0")])
        control = self.cell([episode("g2", seq="0"), episode("g3", seq="0")])
        with self.assertRaises(audit.AuditError) as caught:
            audit.harm_block(treatment, control)
        self.assertIn("1 only in treatment", str(caught.exception))
        self.assertIn("2 only in control", str(caught.exception))

    def test_no_discordant_pair_has_no_helpers_or_harms(self):
        treatment = self.cell([episode("g1", won=True, budget=False, seq="0")])
        control = self.cell([episode("g1", won=True, budget=False, seq="0")])
        block = audit.harm_block(treatment, control)
        self.assertEqual(block["discordant"], 0)
        self.assertTrue(block["all_harms_end_at_cap"])
        self.assertEqual(block["rows"], [])


class EpisodeTest(unittest.TestCase):
    def test_the_sequence_counts_no_op_replies_and_matches_invalid_actions(self):
        self.assertEqual(audit._sequence(episode("g", seq="010")), "010")
        bad = episode("g", seq="01")
        bad["invalid_actions"] = 0
        with self.assertRaises(audit.AuditError):
            audit._sequence(bad)

    def test_observation_and_action_mismatch_is_refused(self):
        bad = episode("g", seq="0")
        bad["actions"] = 9
        with self.assertRaises(audit.AuditError):
            audit._sequence(bad)

    def test_bad_episode_fields_are_refused(self):
        cases = []
        for key, value in [("observe_chars", []), ("actions", -1), ("invalid_actions", -1), ("gamefile", ""),
                           ("won", "yes"), ("steps", -1), ("calls", True)]:
            bad = episode("g", seq="0")
            bad[key] = value
            cases.append(bad)
        for bad in cases:
            with self.assertRaises(audit.AuditError):
                audit._episode_row(bad)

    def test_task_kind_must_be_a_non_empty_string(self):
        bad = episode("g", seq="0")
        bad["task_kind"] = ""
        with self.assertRaises(audit.AuditError):
            audit._episode_row(bad)


class LoadBuildCheckTest(unittest.TestCase):
    def write_slice(self, root: Path, name: str, doc: dict) -> Path:
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(doc if isinstance(doc, str) else json.dumps(doc), encoding="utf-8")
        return path

    def tree(self, root: Path) -> None:
        for model in ("m-flash", "m-pro"):
            self.write_slice(root / model, "arm-a.json", slice_doc(model, "always-in@kind+anyline", [
                episode("g1", "examine", won=True, steps=10, budget=False, seq="0"),
                episode("g2", "heat", won=False, steps=50, budget=True, seq="10"),
            ], usd=0.2, calls=20))
            self.write_slice(root / model, "arm-b.json", slice_doc(model, "none@anyline", [
                episode("g1", "examine", won=False, steps=20, budget=False, seq="0"),
                episode("g2", "heat", won=True, steps=12, budget=False, seq="0"),
            ], usd=0.3, calls=30))
            self.write_slice(root / model, "arm-other.json", slice_doc(model, "always-in@anyline", [
                episode("g1", "examine", won=True, steps=10, budget=False, seq="0")
            ]))

    def test_build_and_check_roundtrip_over_archived_shapes(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            self.tree(root)
            cells = audit.load_cells([root])
            self.assertEqual(len(cells), 4)
            record = audit.build_record(cells)
            path = root / "record.json"
            audit._write(path, record)
            reloaded = json.loads(path.read_text(encoding="utf-8"))
            summary = audit.check_record(reloaded)
            self.assertEqual(summary["models"], ["m-flash", "m-pro"])
            self.assertEqual(summary["actions"], 10)
            self.assertEqual(summary["anomalies"], 2)
            self.assertEqual(len(reloaded["harm"]["m-flash"]["rows"]), 1)
            code = audit.main(["build", "--dir", str(root / "m-flash"), "--dir", str(root / "m-pro"),
                               "--out", str(root / "built.json")])
            self.assertEqual(code, 0)
            code = audit.main(["check", "--record", str(root / "built.json")])
            self.assertEqual(code, 0)

    def test_load_refuses_empty_missing_and_bad_slice_documents(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            with self.assertRaises(audit.AuditError):
                audit.load_cells([root])
            with self.assertRaises(audit.AuditError):
                audit.load_cells([root / "missing"])
        bad_docs = [
            {"summary": "no", "episodes": []},
            {"summary": {}, "episodes": []},
            {"summary": {"model": "", "arm_label": "x"}, "episodes": []},
            {"summary": {"model": "m", "arm_label": ""}, "episodes": []},
            {"summary": {"model": "m", "arm_label": "always-in@kind+anyline", "bill": {}}, "episodes": []},
            {"summary": {"model": "m", "arm_label": "always-in@kind+anyline", "bill": {"usd": 1.0}, "calls": -1},
             "episodes": []},
            {"summary": {"model": "m", "arm_label": "always-in@kind+anyline", "bill": {"usd": 1.0}, "calls": 1},
             "episodes": [1]},
            "not json",
        ]
        for index, doc in enumerate(bad_docs):
            with self.subTest(case=index), tempfile.TemporaryDirectory() as temp:
                root = Path(temp)
                self.write_slice(root, "arm-1.json", doc)
                with self.assertRaises(audit.AuditError):
                    audit.load_cells([root])

    def test_load_refuses_a_duplicate_game_within_one_cell(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            ep = episode("g1", seq="0")
            self.write_slice(root, "arm-1.json", slice_doc("m", "always-in@kind+anyline", [ep], calls=1))
            self.write_slice(root, "arm-2.json", slice_doc("m", "always-in@kind+anyline", [ep], calls=1))
            with self.assertRaises(audit.AuditError) as caught:
                audit.load_cells([root])
            self.assertIn("appears twice", str(caught.exception))

    def test_build_refuses_a_missing_arm_or_a_single_model(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            self.write_slice(root, "arm-1.json", slice_doc("m", "always-in@kind+anyline", [episode("g", seq="0")]))
            cells = audit.load_cells([root])
            with self.assertRaises(audit.AuditError):
                audit.build_record(cells)  # one model, one arm
            self.write_slice(root, "arm-2.json", slice_doc("m", "none@anyline", [episode("g", seq="0")]))
            with self.assertRaises(audit.AuditError) as caught:
                audit.build_record(audit.load_cells([root]))
            self.assertIn("at least two models", str(caught.exception))
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for model in ("m1", "m2"):
                self.write_slice(root / model, "arm-1.json",
                                 slice_doc(model, "always-in@kind+anyline", [episode("g", seq="0")]))
            with self.assertRaises(audit.AuditError) as caught:
                audit.build_record(audit.load_cells([root]))
            self.assertIn("is missing the", str(caught.exception))

    def test_check_refuses_a_record_that_does_not_recompute(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            self.tree(root)
            record = audit.build_record(audit.load_cells([root]))
            for mutate in (
                lambda rec: rec.update(schema="wrong"),
                lambda rec: rec.update(id="wrong"),
                lambda rec: rec.update(no_op_chars=15),
                lambda rec: rec.update(cells=rec["cells"][:1]),
                lambda rec: rec["cells"][0].update(model=""),
                lambda rec: rec["cells"][1].update(model=rec["cells"][0]["model"], arm=rec["cells"][0]["arm"]),
                lambda rec: rec["cells"][0].update(episodes=[]),
                lambda rec: rec["cells"][0].update(cost={}),
                lambda rec: rec["cells"][0]["episodes"][0].__setitem__(7, "11"),
                lambda rec: rec["cells"][0]["recovery"]["perK"]["1"].update(rate=0.0),
                lambda rec: rec.update(harm={}),
                lambda rec: rec.update(harm=[]),
                lambda rec: rec["harm"]["m-flash"]["rows"].clear(),
                lambda rec: rec["cells"].__setitem__(0, "not a cell"),
            ):
                copy = json.loads(json.dumps(record))
                mutate(copy)
                with self.assertRaises(audit.AuditError):
                    audit.check_record(copy)

    def test_check_refuses_missing_cells_and_bad_shapes(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            self.tree(root)
            record = audit.build_record(audit.load_cells([root]))
            del record["cells"][0]["episodes"]
            with self.assertRaises(audit.AuditError):
                audit.check_record(record)
            record = audit.build_record(audit.load_cells([root]))
            record["cells"][0]["episodes"][0] = [1]
            with self.assertRaises(audit.AuditError):
                audit.check_record(record)
            record = audit.build_record(audit.load_cells([root]))
            record["cells"] = [cell for cell in record["cells"] if not (cell["model"] == "m-pro" and cell["arm"] == "none@anyline")]
            with self.assertRaises(audit.AuditError):
                audit.check_record(record)
            record = audit.build_record(audit.load_cells([root]))
            extra = json.loads(json.dumps(record["cells"][0]))
            extra["model"] = "m-extra"
            record["cells"][3] = extra
            with self.assertRaises(audit.AuditError) as caught:
                audit.check_record(record)
            self.assertIn("is missing", str(caught.exception))

    def test_cli_reports_errors_on_stderr_and_returns_one(self):
        buffer = io.StringIO()
        with redirect_stderr(buffer):
            code = audit.main(["check", "--record", "/nonexistent/record.json"])
        self.assertEqual(code, 1)
        self.assertIn("[audit]", buffer.getvalue())
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "bad.json"
            path.write_text("{not json", encoding="utf-8")
            with redirect_stderr(io.StringIO()):
                self.assertEqual(audit.main(["check", "--record", str(path)]), 1)

    def test_main_success_paths_print_their_summary(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            self.tree(root)
            out = root / "out.json"
            builder = io.StringIO()
            with redirect_stdout(builder):
                self.assertEqual(audit.main(["build", "--dir", str(root), "--out", str(out)]), 0)
            self.assertIn("[audit] built", builder.getvalue())

    def test_check_success_prints_cells_and_harms(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            self.tree(root)
            record = audit.build_record(audit.load_cells([root]))
            path = root / "r.json"
            path.write_text(json.dumps(record), encoding="utf-8")
            buffer = io.StringIO()
            with redirect_stdout(buffer):
                self.assertEqual(audit.main(["check", "--record", str(path)]), 0)
            text = buffer.getvalue()
            self.assertIn("m-flash/always-in@kind+anyline: 2 games", text)
            self.assertIn("budget_exhausted 1/1", text)


if __name__ == "__main__":
    unittest.main()
