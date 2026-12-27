"""The paired pool, checked on synthetic tables and on the committed one.

`pool.py` turns the eight draws of R450's predecessor rounds into one paired reading: a per-game
difference, a bootstrap CI over the 134 games, a within-game permutation p-value, and the non-inferiority
and equivalence decisions against a game margin. Every one of those numbers is a decision the lane will
quote, so the rules are pinned on tables whose answer is known by construction:

* `LoadTest` drives the artefact reader on synthetic shards: a clean draw, a missing directory, a missing
  episodes list, a non-boolean win, a repeated game.
* `TableTest` drives the table builder: the per-game vectors, a shifted game set, a wrong game count.
* `AnalyseTest` drives the analysis: the reproduction of the committed draw counts (A1 of R451), the
  non-inferiority and equivalence decisions at a margin, the agreeing-game count, the cap-60 census, and
  the refusals of every malformed table the reader can hand it.
* `CliTest` drives `main`: emit, analyse, check, and the refusals.
"""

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

import pool  # noqa: E402

ROOT = HERE.parents[2]
COMMITTED_GAMES = ROOT / "eval/results/history/alfworld-r451-pool-games.json"
COMMITTED_READING = ROOT / "eval/results/history/alfworld-r451-pool-reading.json"


def game(index: int) -> str:
    return f"json_2.1.1/valid_unseen/task-{index}/game.tw-pddl"


def shard(directory: Path, name: str, episodes: dict) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    payload = {"episodes": [{"gamefile": key, "won": value} for key, value in episodes.items()]}
    (directory / name).write_text(json.dumps(payload), encoding="utf-8")


def draw(cell: str, cap: int) -> dict:
    return {"round": "RT", "name": f"{cell}{cap}", "cell": cell, "cap": cap, "dir": f"{cell}{cap}"}


def table(rows, plain50=1, repaired50=1, plain60=1, repaired60=1):
    draws = [draw("plain", 50)] * plain50 + [draw("repaired", 50)] * repaired50
    draws += [draw("plain", 60)] * plain60 + [draw("repaired", 60)] * repaired60
    return {"schema": pool.TABLE_SCHEMA, "round": "R451", "split": pool.SPLIT, "games": len(rows), "draws": draws, "rows": rows}


def row(index: int, **vectors):
    record = {"gamefile": game(index)}
    record.update({"plain50": [0], "repaired50": [0], "plain60": [0], "repaired60": [0]})
    record.update(vectors)
    return record


class LoadTest(unittest.TestCase):
    def test_reads_every_shard_of_one_draw(self):
        with tempfile.TemporaryDirectory() as tmp:
            shard(Path(tmp), "arm-always-in-0.json", {game(0): True, game(1): False})
            shard(Path(tmp), "arm-always-in-1.json", {game(2): True})
            outcomes = pool.load_draw(tmp)
        self.assertEqual(outcomes, {game(0): 1, game(1): 0, game(2): 1})

    def test_refuses_a_directory_with_no_shards(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(pool.PoolError) as caught:
                pool.load_draw(tmp)
        self.assertIn("no arm-always-in-*.json shards", str(caught.exception))

    def test_refuses_a_shard_with_an_empty_episode_list(self):
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, "arm-always-in-0.json").write_text(json.dumps({"episodes": []}), encoding="utf-8")
            with self.assertRaises(pool.PoolError) as caught:
                pool.load_draw(tmp)
        self.assertIn("no episodes list", str(caught.exception))

    def test_refuses_an_episode_without_a_gamefile(self):
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, "arm-always-in-0.json").write_text(json.dumps({"episodes": [{"won": True}]}), encoding="utf-8")
            with self.assertRaises(pool.PoolError) as caught:
                pool.load_draw(tmp)
        self.assertIn("no gamefile", str(caught.exception))

    def test_refuses_a_non_boolean_win(self):
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, "arm-always-in-0.json").write_text(json.dumps({"episodes": [{"gamefile": game(0), "won": 1}]}), encoding="utf-8")
            with self.assertRaises(pool.PoolError) as caught:
                pool.load_draw(tmp)
        self.assertIn("no boolean win", str(caught.exception))

    def test_refuses_a_game_repeated_across_shards(self):
        with tempfile.TemporaryDirectory() as tmp:
            shard(Path(tmp), "arm-always-in-0.json", {game(0): True})
            shard(Path(tmp), "arm-always-in-1.json", {game(0): False})
            with self.assertRaises(pool.PoolError) as caught:
                pool.load_draw(tmp)
        self.assertIn("appears twice", str(caught.exception))


class TableTest(unittest.TestCase):
    def test_builds_vectors_in_the_order_the_draws_were_given(self):
        draws = (draw("repaired", 50), draw("plain", 50), draw("plain", 60), draw("repaired", 60))
        with tempfile.TemporaryDirectory() as tmp:
            shard(Path(tmp, "repaired50"), "arm-always-in-0.json", {game(1): False, game(0): True})
            shard(Path(tmp, "plain50"), "arm-always-in-0.json", {game(0): True, game(1): False})
            shard(Path(tmp, "plain60"), "arm-always-in-0.json", {game(0): True, game(1): True})
            shard(Path(tmp, "repaired60"), "arm-always-in-0.json", {game(0): False, game(1): True})
            built = pool.build_table(tmp, draws=draws, expected=2)
        self.assertEqual([item["gamefile"] for item in built["rows"]], [game(0), game(1)])
        self.assertEqual(built["rows"][0], {"gamefile": game(0), "plain50": [1], "repaired50": [1], "plain60": [1], "repaired60": [0]})
        self.assertEqual(built["rows"][1], {"gamefile": game(1), "plain50": [0], "repaired50": [0], "plain60": [1], "repaired60": [1]})
        self.assertEqual([item["wins"] for item in built["draws"]], [1, 1, 2, 1])
        self.assertEqual(built["games"], 2)

    def test_refuses_a_draw_that_covers_another_game_set(self):
        draws = (draw("plain", 50), draw("repaired", 50), draw("plain", 60), draw("repaired", 60))
        with tempfile.TemporaryDirectory() as tmp:
            shard(Path(tmp, "plain50"), "arm-always-in-0.json", {game(0): True})
            shard(Path(tmp, "repaired50"), "arm-always-in-0.json", {game(1): True})
            shard(Path(tmp, "plain60"), "arm-always-in-0.json", {game(0): True})
            shard(Path(tmp, "repaired60"), "arm-always-in-0.json", {game(0): True})
            with self.assertRaises(pool.PoolError) as caught:
                pool.build_table(tmp, draws=draws, expected=1)
        self.assertIn("different game set", str(caught.exception))

    def test_refuses_a_game_count_that_is_not_the_expected_one(self):
        draws = (draw("plain", 50), draw("repaired", 50), draw("plain", 60), draw("repaired", 60))
        with tempfile.TemporaryDirectory() as tmp:
            for name, cell in (("plain50", "plain"), ("repaired50", "repaired"), ("plain60", "plain"), ("repaired60", "repaired")):
                del cell
                shard(Path(tmp, name), "arm-always-in-0.json", {game(0): True})
            with self.assertRaises(pool.PoolError) as caught:
                pool.build_table(tmp, draws=draws, expected=2)
        self.assertIn("cover 1 games, not 2", str(caught.exception))


class AnalyseTest(unittest.TestCase):
    def test_reads_two_identical_cells_as_equivalent_with_no_effect(self):
        rows = [row(index, plain50=[1, 0], repaired50=[1, 0], plain60=[1], repaired60=[1, 0]) for index in range(4)]
        reading = pool.analyse(table(rows, plain50=2, repaired50=2, plain60=1, repaired60=2), resamples=200)
        self.assertEqual(reading["cells"]["repaired50"], {"wins": 4, "games": 8, "rate": 0.5})
        self.assertEqual(reading["paired"]["mean_delta"], 0.0)
        self.assertEqual(reading["paired"]["agree_games"], 4)
        self.assertEqual(reading["paired"]["p_two_sided"], 1.0)
        self.assertTrue(reading["non_inferiority"]["non_inferior"])
        self.assertTrue(reading["non_inferiority"]["equivalent"])
        self.assertEqual(reading["cap60"]["both_won"], 4)

    def test_reads_a_cell_that_loses_every_game_as_not_non_inferior(self):
        rows = [row(index, plain50=[1], repaired50=[0], plain60=[1], repaired60=[0]) for index in range(6)]
        reading = pool.analyse(table(rows), resamples=200)
        self.assertEqual(reading["cells"]["repaired50"]["wins"], 0)
        self.assertEqual(reading["cells"]["plain50"]["wins"], 6)
        self.assertFalse(reading["non_inferiority"]["non_inferior"])
        self.assertFalse(reading["non_inferiority"]["equivalent"])
        self.assertLess(reading["paired"]["mean_delta"], 0.0)

    def test_counts_the_cap60_census_cells(self):
        rows = [
            row(0, plain60=[1], repaired60=[1]),
            row(1, plain60=[0], repaired60=[1]),
            row(2, plain60=[1], repaired60=[0]),
            row(3, plain60=[0], repaired60=[0]),
        ]
        reading = pool.analyse(table(rows), resamples=100)
        self.assertEqual(
            {key: reading["cap60"][key] for key in ("both_won", "repaired_only", "plain_only", "neither")},
            {"both_won": 1, "repaired_only": 1, "plain_only": 1, "neither": 1},
        )

    def test_refuses_a_foreign_schema(self):
        with self.assertRaises(pool.PoolError) as caught:
            pool.analyse({"schema": "other"}, resamples=10)
        self.assertIn("not microglia.alfworld-pool-games/1", str(caught.exception))

    def test_refuses_a_table_without_draws(self):
        with self.assertRaises(pool.PoolError) as caught:
            pool.analyse({"schema": pool.TABLE_SCHEMA, "draws": []}, resamples=10)
        self.assertIn("no draws", str(caught.exception))

    def test_refuses_a_table_that_misses_a_vector(self):
        rows = [row(0)]
        payload = table(rows)
        payload["draws"] = [item for item in payload["draws"] if item["cap"] != 60]
        with self.assertRaises(pool.PoolError) as caught:
            pool.analyse(payload, resamples=10)
        self.assertIn("no plain60 draw", str(caught.exception))

    def test_refuses_a_table_without_rows(self):
        payload = table([])
        with self.assertRaises(pool.PoolError) as caught:
            pool.analyse(payload, resamples=10)
        self.assertIn("no rows", str(caught.exception))

    def test_refuses_a_game_count_that_disagrees_with_the_rows(self):
        payload = table([row(0)])
        payload["games"] = 2
        with self.assertRaises(pool.PoolError) as caught:
            pool.analyse(payload, resamples=10)
        self.assertIn("claims 2 games and holds 1", str(caught.exception))

    def test_refuses_a_vector_of_the_wrong_length(self):
        payload = table([row(0, plain50=[1, 0])], plain50=1)
        with self.assertRaises(pool.PoolError) as caught:
            pool.analyse(payload, resamples=10)
        self.assertIn("must be a list of 1 outcomes", str(caught.exception))

    def test_refuses_a_vector_with_a_value_that_is_not_zero_or_one(self):
        payload = table([row(0, repaired50=[2])])
        with self.assertRaises(pool.PoolError) as caught:
            pool.analyse(payload, resamples=10)
        self.assertIn("not 0 or 1", str(caught.exception))

    def test_percentile_refuses_an_empty_sample(self):
        with self.assertRaises(pool.PoolError) as caught:
            pool._percentile([], 50.0)
        self.assertIn("no percentile", str(caught.exception))

    def test_percentile_returns_a_single_value_unchanged(self):
        self.assertEqual(pool._percentile([0.25], 95.0), 0.25)

    def test_report_renders_the_decision_lines(self):
        rows = [row(index, plain50=[1], repaired50=[1], plain60=[1], repaired60=[1]) for index in range(3)]
        lines = pool.report(pool.analyse(table(rows), resamples=50))
        self.assertEqual(len(lines), 5)
        self.assertTrue(any("non-inferiority at a 3-game margin" in line for line in lines))
        self.assertTrue(any("equivalent" in line for line in lines))

    def test_report_names_a_failed_non_inferiority(self):
        rows = [row(index, plain50=[1], repaired50=[0], plain60=[1], repaired60=[0]) for index in range(6)]
        lines = pool.report(pool.analyse(table(rows), resamples=50))
        self.assertTrue(any("NOT non-inferior" in line for line in lines))
        self.assertTrue(any("not equivalent" in line for line in lines))


class CommittedTest(unittest.TestCase):
    def test_reproduces_the_published_draw_counts(self):
        committed = json.loads(COMMITTED_GAMES.read_text(encoding="utf-8"))
        reading = json.loads(COMMITTED_READING.read_text(encoding="utf-8"))
        self.assertEqual(reading["cells"]["repaired50"]["wins"], 532)
        self.assertEqual(reading["cells"]["repaired50"]["games"], 536)
        self.assertEqual(reading["cells"]["plain50"]["wins"], 531)
        self.assertEqual(reading["cells"]["plain50"]["games"], 536)
        self.assertEqual(reading["cap60"]["repaired"], {"wins": 268, "games": 268})
        self.assertEqual(reading["cap60"]["plain"], {"wins": 131, "games": 134})
        self.assertEqual([item["wins"] for item in committed["draws"]], [133, 133, 133, 132, 134, 131, 134, 133, 131, 134, 134])
        self.assertGreaterEqual(reading["paired"]["agree_games"], 120)
        self.assertTrue(reading["non_inferiority"]["non_inferior"])
        self.assertLess(abs(reading["paired"]["mean_delta"]), 0.01)

    def test_the_check_path_rebuilds_the_committed_reading(self):
        self.assertEqual(pool.main(["--table", str(COMMITTED_GAMES), "--out", str(COMMITTED_READING), "--check"]), 0)


class CliTest(unittest.TestCase):
    def test_emit_then_analyse_then_check_round_trips(self):
        draws = (draw("plain", 50), draw("repaired", 50), draw("plain", 60), draw("repaired", 60))
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            shard(root / "plain50", "arm-always-in-0.json", {game(0): True, game(1): False})
            shard(root / "repaired50", "arm-always-in-0.json", {game(0): True, game(1): True})
            shard(root / "plain60", "arm-always-in-0.json", {game(0): True, game(1): True})
            shard(root / "repaired60", "arm-always-in-0.json", {game(0): True, game(1): True})
            original = pool.DRAWS
            original_games = pool.GAMES
            pool.DRAWS = draws
            pool.GAMES = 2
            try:
                table_path = root / "table.json"
                reading_path = root / "reading.json"
                with redirect_stdout(io.StringIO()) as out:
                    self.assertEqual(pool.main(["--emit", "--root", tmp, "--out", str(table_path)]), 0)
                self.assertIn("games=2 draws=4", out.getvalue())
                with redirect_stdout(io.StringIO()) as out:
                    self.assertEqual(pool.main(["--table", str(table_path), "--out", str(reading_path), "--resamples", "50"]), 0)
                self.assertIn("paired mean delta", out.getvalue())
                with redirect_stdout(io.StringIO()) as out:
                    self.assertEqual(
                        pool.main(["--table", str(table_path), "--out", str(reading_path), "--resamples", "50", "--check"]), 0
                    )
                self.assertIn("check ok games=2", out.getvalue())
                Path(reading_path).write_text("{}\n", encoding="utf-8")
                with redirect_stderr(io.StringIO()) as err:
                    self.assertEqual(pool.main(["--table", str(table_path), "--out", str(reading_path), "--check"]), 1)
                self.assertIn("is not the reading this table computes", err.getvalue())
            finally:
                pool.DRAWS = original
                pool.GAMES = original_games

    def test_prints_the_reading_without_writing_one(self):
        with tempfile.TemporaryDirectory() as tmp:
            table_path = Path(tmp, "table.json")
            rows = [row(index, plain50=[1], repaired50=[1], plain60=[1], repaired60=[1]) for index in range(3)]
            table_path.write_text(json.dumps(table(rows)), encoding="utf-8")
            with redirect_stdout(io.StringIO()) as out:
                self.assertEqual(pool.main(["--table", str(table_path), "--resamples", "50"]), 0)
        self.assertIn("repaired50 3/3", out.getvalue())

    def test_refuses_an_emit_without_an_output(self):
        with redirect_stderr(io.StringIO()) as err:
            self.assertEqual(pool.main(["--emit"]), 1)
        self.assertIn("--emit needs --out", err.getvalue())

    def test_refuses_a_run_with_neither_table_nor_emit(self):
        with redirect_stderr(io.StringIO()) as err:
            self.assertEqual(pool.main([]), 1)
        self.assertIn("either --emit or --table is required", err.getvalue())

    def test_refuses_a_check_without_an_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            table_path = Path(tmp, "table.json")
            rows = [row(0)]
            table_path.write_text(json.dumps(table(rows)), encoding="utf-8")
            with redirect_stderr(io.StringIO()) as err:
                self.assertEqual(pool.main(["--table", str(table_path), "--check", "--resamples", "20"]), 1)
        self.assertIn("--check needs --out", err.getvalue())


if __name__ == "__main__":
    unittest.main()
