#!/usr/bin/env python3
"""R451 — the eight-draw paired pool of the two cap-50 cells, read game by game.

R450 pooled four repaired draws and four plain draws as sums (532/536 against 531/536) and named what that
sum cannot say: a pooled rate is a sum over independent draws, not a paired contrast over the same games.
This module closes the gap without a model call. It takes the per-game win vectors of the eight draws,
pairs the two cells inside each game, and reports what the pooled sum does not carry:

* the mean paired per-game difference `mean_g (p_repaired(g) - p_plain(g))`, the quantity a game-level
  bootstrap describes;
* a game-level bootstrap CI (resampling the 134 games, never the draws);
* a within-game permutation p-value: in each game the eight draw outcomes are held fixed and four of them
  are reassigned to the repaired cell (all C(8,4) = 70 assignments enumerated per game, Monte Carlo over
  the 134-game mean), which answers "could the label have been drawn at random inside each game?";
* the non-inferiority and equivalence decisions against a margin in games (`--margin-games`, default 3).

The inputs are committed: `--emit` builds the per-game table from the fetched run artefacts, and `--check`
rebuilds the reading from the committed table, so the number in the document is a computation over bytes
in the repository rather than a transcription.

Usage:
  pool.py --emit --root /workspace --out eval/results/history/alfworld-r451-pool-games.json
  pool.py --table eval/results/history/alfworld-r451-pool-games.json \\
          --out eval/results/history/alfworld-r451-pool-reading.json
  pool.py --table ... --out ... --check
"""

from __future__ import annotations

import argparse
import json
import random
import sys
from itertools import combinations
from pathlib import Path

TABLE_SCHEMA = "microglia.alfworld-pool-games/1"
READING_SCHEMA = "microglia.alfworld-pool-reading/1"
DEFAULT_SEED = 20261227
DEFAULT_RESAMPLES = 10000
DEFAULT_MARGIN_GAMES = 3
SPLIT = "eval_out_of_distribution"
GAMES = 134
ARM = "always-in"

# The eleven draws the pool is built from. `cell` names the configuration (the plain seven-rule bank or the
# same bank under --guard-commandless --state-ledger), `cap` the step cap. The order within each
# (cell, cap) pair is the order of that pair's outcomes in the per-game vectors.
DRAWS = (
    {"round": "R443", "name": "navigate", "cell": "plain", "cap": 50, "dir": "r443-run-navigate"},
    {"round": "R444a", "name": "repro", "cell": "plain", "cap": 50, "dir": "r444-run-repro"},
    {"round": "R448", "name": "plain", "cell": "plain", "cap": 50, "dir": "r448-run-plain"},
    {"round": "R450", "name": "plain50d", "cell": "plain", "cap": 50, "dir": "r450-run-plain50d"},
    {"round": "R447", "name": "statepair", "cell": "repaired", "cap": 50, "dir": "r447-run-statepair"},
    {"round": "R448", "name": "both", "cell": "repaired", "cap": 50, "dir": "r448-run-both"},
    {"round": "R450", "name": "both50a", "cell": "repaired", "cap": 50, "dir": "r450-run-both50a"},
    {"round": "R450", "name": "both50b", "cell": "repaired", "cap": 50, "dir": "r450-run-both50b"},
    {"round": "R449", "name": "cap60", "cell": "plain", "cap": 60, "dir": "r449-run-cap60"},
    {"round": "R449", "name": "bothcap60", "cell": "repaired", "cap": 60, "dir": "r449-run-bothcap60"},
    {"round": "R450", "name": "both60b", "cell": "repaired", "cap": 60, "dir": "r450-run-both60b"},
)
VECTORS = ("plain50", "repaired50", "plain60", "repaired60")


class PoolError(ValueError):
    """A table or an artefact that cannot carry the reading this module exists to compute."""


def load_draw(directory, arm=ARM):
    """The win of every game in one draw's treatment arm, read from the arm's shard artefacts.

    Refuses a draw whose shards repeat a game: a repeated game would be counted twice and the denominator
    would silently exceed the split's size.
    """
    paths = sorted(Path(directory).glob(f"arm-{arm}-*.json"))
    if not paths:
        raise PoolError(f"{directory}: no arm-{arm}-*.json shards; a draw with no shards is not a draw")
    outcomes = {}
    for path in paths:
        payload = json.loads(path.read_text(encoding="utf-8"))
        episodes = payload.get("episodes")
        if not isinstance(episodes, list) or not episodes:
            raise PoolError(f"{path}: no episodes list")
        for episode in episodes:
            gamefile = episode.get("gamefile")
            won = episode.get("won")
            if not isinstance(gamefile, str) or not gamefile:
                raise PoolError(f"{path}: an episode has no gamefile")
            if not isinstance(won, bool):
                raise PoolError(f"{path}: {gamefile} has no boolean win")
            if gamefile in outcomes:
                raise PoolError(f"{path}: {gamefile} appears twice in one draw")
            outcomes[gamefile] = 1 if won else 0
    return outcomes


def build_table(root, draws=None, expected=None):
    """Emit the per-game table for the draws, checking that every draw covers the same games."""
    draws = DRAWS if draws is None else draws
    expected = GAMES if expected is None else expected
    loaded = []
    for draw in draws:
        loaded.append((draw, load_draw(Path(root) / draw["dir"])))
    gamefiles = sorted(loaded[0][1])
    for draw, outcomes in loaded[1:]:
        if sorted(outcomes) != gamefiles:
            raise PoolError(f"{draw['dir']}: covers a different game set from {draws[0]['dir']}")
    if len(gamefiles) != expected:
        raise PoolError(f"the draws cover {len(gamefiles)} games, not {expected}")
    rows = []
    for gamefile in gamefiles:
        row = {"gamefile": gamefile}
        for vector in VECTORS:
            row[vector] = [
                outcomes[gamefile]
                for draw, outcomes in loaded
                if f"{draw['cell']}{draw['cap']}" == vector
            ]
        rows.append(row)
    return {
        "schema": TABLE_SCHEMA,
        "round": "R451",
        "split": SPLIT,
        "games": len(rows),
        "draws": [
            {"round": draw["round"], "name": draw["name"], "cell": draw["cell"], "cap": draw["cap"], "wins": sum(outcomes.values())}
            for draw, outcomes in loaded
        ],
        "rows": rows,
    }


def _percentile(values, q):
    """Linear-interpolated percentile of an ascending list (`q` in 0..100)."""
    if not values:
        raise PoolError("an empty sample has no percentile")
    if len(values) == 1:
        return values[0]
    position = (len(values) - 1) * q / 100.0
    lower = int(position)
    upper = min(lower + 1, len(values) - 1)
    weight = position - lower
    return values[lower] * (1.0 - weight) + values[upper] * weight


def _outcomes(row, key, expected):
    values = row.get(key)
    if not isinstance(values, list) or len(values) != expected:
        raise PoolError(f"row {row.get('gamefile')}: {key} must be a list of {expected} outcomes")
    if any(value not in (0, 1) for value in values):
        raise PoolError(f"row {row.get('gamefile')}: {key} carries a value that is not 0 or 1")
    return values


def _counts(table):
    draws = table.get("draws")
    if not isinstance(draws, list) or not draws:
        raise PoolError("the table carries no draws")
    counts = {}
    for draw in draws:
        key = f"{draw['cell']}{draw['cap']}"
        counts[key] = counts.get(key, 0) + 1
    return counts


def analyse(table, seed=DEFAULT_SEED, resamples=DEFAULT_RESAMPLES, margin_games=DEFAULT_MARGIN_GAMES):
    """Compute the paired pool reading from a per-game table."""
    if table.get("schema") != TABLE_SCHEMA:
        raise PoolError(f"table schema is {table.get('schema')!r}, not {TABLE_SCHEMA}")
    counts = _counts(table)
    for key in VECTORS:
        if counts.get(key, 0) == 0:
            raise PoolError(f"the table has no {key} draw")
    rows = table.get("rows")
    if not isinstance(rows, list) or not rows:
        raise PoolError("the table has no rows")
    n_games = len(rows)
    if table.get("games") != n_games:
        raise PoolError(f"the table claims {table.get('games')} games and holds {n_games}")

    paired = []
    choices = []
    agree = 0
    wins = {key: 0 for key in VECTORS}
    cap60_both = 0
    cap60_repaired_only = 0
    cap60_plain_only = 0
    for row in rows:
        vectors = {key: _outcomes(row, key, counts[key]) for key in VECTORS}
        for key in VECTORS:
            wins[key] += sum(vectors[key])
        plain50 = vectors["plain50"]
        repaired50 = vectors["repaired50"]
        paired.append(sum(repaired50) / len(repaired50) - sum(plain50) / len(plain50))
        if sum(repaired50) == sum(plain50):
            agree += 1
        repaired60 = sum(vectors["repaired60"])
        plain60 = sum(vectors["plain60"])
        if repaired60 and plain60:
            cap60_both += 1
        elif repaired60:
            cap60_repaired_only += 1
        elif plain60:
            cap60_plain_only += 1
        eight = list(repaired50) + list(plain50)
        total = sum(eight)
        choices.append(
            [(2.0 * sum(eight[index] for index in pick) - total) / len(repaired50) for pick in combinations(range(len(eight)), len(repaired50))]
        )

    observed = sum(paired) / n_games
    rng = random.Random(seed)
    boots = []
    for _ in range(resamples):
        sample = 0.0
        for _ in range(n_games):
            sample += paired[rng.randrange(n_games)]
        boots.append(sample / n_games)
    boots.sort()
    tost_low = _percentile(boots, 5.0)
    tost_high = _percentile(boots, 95.0)

    prng = random.Random(seed + 1)
    hits = 0
    for _ in range(resamples):
        total = 0.0
        for options in choices:
            total += options[prng.randrange(len(options))]
        if abs(total / n_games) >= abs(observed) - 1e-12:
            hits += 1
    p_value = (hits + 1) / (resamples + 1)

    margin = margin_games / n_games
    return {
        "schema": READING_SCHEMA,
        "round": "R451",
        "split": table.get("split", SPLIT),
        "games": n_games,
        "seed": seed,
        "resamples": resamples,
        "cells": {
            key: {"wins": wins[key], "games": n_games * counts[key], "rate": wins[key] / (n_games * counts[key])}
            for key in ("repaired50", "plain50")
        },
        "paired": {
            "mean_delta": observed,
            "mean_delta_games": observed * n_games,
            "ci_low": _percentile(boots, 2.5),
            "ci_high": _percentile(boots, 97.5),
            "p_two_sided": p_value,
            "agree_games": agree,
            "agree_rate": agree / n_games,
            "mean_abs_delta": sum(abs(value) for value in paired) / n_games,
        },
        "non_inferiority": {
            "margin_games": margin_games,
            "margin": margin,
            "one_sided_lower": tost_low,
            "non_inferior": tost_low > -margin,
            "tost_low": tost_low,
            "tost_high": tost_high,
            "equivalent": tost_low > -margin and tost_high < margin,
        },
        "cap60": {
            "plain": {"wins": wins["plain60"], "games": n_games * counts["plain60"]},
            "repaired": {"wins": wins["repaired60"], "games": n_games * counts["repaired60"]},
            "both_won": cap60_both,
            "repaired_only": cap60_repaired_only,
            "plain_only": cap60_plain_only,
            "neither": n_games - cap60_both - cap60_repaired_only - cap60_plain_only,
        },
    }


def report(reading):
    """The reading as lines a person reads."""
    cells = reading["cells"]
    paired = reading["paired"]
    test = reading["non_inferiority"]
    cap60 = reading["cap60"]
    return [
        f"[pool] repaired50 {cells['repaired50']['wins']}/{cells['repaired50']['games']} = {100 * cells['repaired50']['rate']:.2f}%  "
        f"plain50 {cells['plain50']['wins']}/{cells['plain50']['games']} = {100 * cells['plain50']['rate']:.2f}%",
        f"[pool] paired mean delta {100 * paired['mean_delta']:+.2f}pp ({paired['mean_delta_games']:+.2f} games) "
        f"95% CI [{100 * paired['ci_low']:+.2f}, {100 * paired['ci_high']:+.2f}]pp p={paired['p_two_sided']:.4f}",
        f"[pool] games agreeing {paired['agree_games']}/{reading['games']} = {100 * paired['agree_rate']:.2f}%; "
        f"mean |delta| {100 * paired['mean_abs_delta']:.2f}pp",
        f"[pool] non-inferiority at a {test['margin_games']}-game margin ({100 * test['margin']:.2f}pp): "
        f"one-sided lower {100 * test['one_sided_lower']:+.2f}pp -> {'non-inferior' if test['non_inferior'] else 'NOT non-inferior'}; "
        f"TOST 90% CI [{100 * test['tost_low']:+.2f}, {100 * test['tost_high']:+.2f}]pp -> "
        f"{'equivalent' if test['equivalent'] else 'not equivalent'}",
        f"[pool] cap60 plain {cap60['plain']['wins']}/{cap60['plain']['games']} "
        f"repaired {cap60['repaired']['wins']}/{cap60['repaired']['games']}; "
        f"both {cap60['both_won']} repaired-only {cap60['repaired_only']} "
        f"plain-only {cap60['plain_only']} neither {cap60['neither']}",
    ]


def main(argv=None):
    parser = argparse.ArgumentParser(description="R451 eight-draw paired pool")
    parser.add_argument("--emit", action="store_true")
    parser.add_argument("--root", default="/workspace")
    parser.add_argument("--table", default="")
    parser.add_argument("--out", default="")
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED)
    parser.add_argument("--resamples", type=int, default=DEFAULT_RESAMPLES)
    parser.add_argument("--margin-games", type=int, default=DEFAULT_MARGIN_GAMES)
    arguments = parser.parse_args(argv)
    try:
        if arguments.emit:
            if not arguments.out:
                raise PoolError("--emit needs --out")
            table = build_table(arguments.root)
            Path(arguments.out).write_text(json.dumps(table, indent=2) + "\n", encoding="utf-8")
            print(f"[pool] wrote {arguments.out} games={table['games']} draws={len(table['draws'])}")
            return 0
        if not arguments.table:
            raise PoolError("either --emit or --table is required")
        table = json.loads(Path(arguments.table).read_text(encoding="utf-8"))
        reading = analyse(table, seed=arguments.seed, resamples=arguments.resamples, margin_games=arguments.margin_games)
        text = json.dumps(reading, indent=2) + "\n"
        if arguments.check:
            if not arguments.out:
                raise PoolError("--check needs --out")
            if Path(arguments.out).read_text(encoding="utf-8") != text:
                raise PoolError(f"{arguments.out} is not the reading this table computes")
            for line in report(reading):
                print(line)
            print(f"[pool] check ok games={reading['games']}")
            return 0
        if arguments.out:
            Path(arguments.out).write_text(text, encoding="utf-8")
        for line in report(reading):
            print(line)
        return 0
    except PoolError as error:
        print(f"[pool] {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":  # pragma: no cover
    sys.exit(main())
