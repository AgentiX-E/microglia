#!/usr/bin/env python3
"""R324 — a zero-call audit of the ALFWorld artifacts: harm rows and trajectory recovery RR(k).

The four cells of the R186/R323 model x pack grid were dispatched from archived slice documents
(`arm-*.json`). Those documents carry, per episode, the observation length of every executed action,
the invalid-action count and the 50-step verdict fields, which is enough to audit two questions
without a single model call:

1. **Harm.** Every game the control wins and the treatment loses is listed with its kind, turn
   count, call count and ending flags. A previous round summarized these rows as "all five harms are
   budget-exhausted"; the per-episode record shows 8 of 10 are `budget_exhausted: true` and 2 of 10
   ended at step 50 with the environment's own `done` flag (`budget_exhausted: false`). All 10 end at
   the 50-turn cap. The audit records the exact split instead of the rounded sentence.
2. **Recovery Rate RR(k).** The harness-variance paper (arXiv 2605.23950) defines RR(k) as the
   probability that a trajectory returns from a detected anomaly state to a task-advancing state
   within k steps, and asks for the curve over k in {1, 3, 5, 10}. In this lane an anomaly state is
   the environment's `Nothing happens.` reply (length 16), which the agent records as an invalid
   action; the per-episode invariant `count(len == 16) == invalid_actions` holds in all archived
   episodes. A task-advancing state is the next executed action whose observation is not that reply.
   An anomaly episode starts at the first anomalous step of a maximal run; it is recovered at k when
   the next non-anomalous observation occurs at most k steps after that start.

The committed record embeds the compact per-episode evidence (game, kind, outcome, counters, the
0/1 anomaly trace) so `--check` re-derives every aggregate from the record itself in CI. `build`
re-derives the same record from archived slice documents, and refuses an episode where the trace
disagrees with `invalid_actions` or where the observation list does not match the action count.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any

SCHEMA = "microglia.alfworld-audit/1"
RECORD_ID = "alfworld-audit-r324"
NO_OP_CHARS = len("Nothing happens.")
MAX_STEPS = 50
RECOVERY_KS = (1, 3, 5, 10)
ARMS = ("always-in@kind+anyline", "none@anyline")
Z95 = 1.959963984540054


class AuditError(Exception):
    """A slice or a committed record that violates the audit's invariants."""


def wilson(k: int, n: int, z: float = Z95) -> "tuple[float, float]":
    """The Wilson score interval for k of n, clamped to [0, 1] and rounded to six decimals."""
    if n <= 0:
        raise AuditError("a Wilson interval needs a positive denominator")
    if k < 0 or k > n:
        raise AuditError(f"{k} of {n} is not a proportion")
    p = k / n
    denominator = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denominator
    spread = (z / denominator) * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return round(max(0.0, centre - spread), 6), round(min(1.0, centre + spread), 6)


def recovery_counts(sequence: str, ks: "tuple[int, ...]" = RECOVERY_KS) -> "tuple[int, dict[int, int]]":
    """Anomaly episodes and recovered counts at each k for one 0/1 trace.

    `sequence[i] == "1"` is an anomaly at action step i. A maximal run of ones is one anomaly
    episode whose clock starts at its first one; the recovery is the first zero after that start,
    and it counts for k when `zero_index - start <= k`.
    """
    if any(ch not in "01" for ch in sequence):
        raise AuditError("a trace is a string of '0' and '1' characters")
    if any(isinstance(k, bool) or not isinstance(k, int) or k < 1 for k in ks):
        raise AuditError("every k must be a positive integer")
    if len(set(ks)) != len(ks):
        raise AuditError("k values must be unique")
    episodes = 0
    counts = {k: 0 for k in ks}
    i = 0
    n = len(sequence)
    while i < n:
        if sequence[i] == "1":
            episodes += 1
            j = sequence.find("0", i + 1)
            if j != -1:
                for k in ks:
                    if j - i <= k:
                        counts[k] += 1
            while i < n and sequence[i] == "1":
                i += 1
        else:
            i += 1
    return episodes, counts


def recovery_block(sequence: str) -> dict[str, Any]:
    """The RR(k) series for one trace, with Wilson intervals around each proportion."""
    episodes, counts = recovery_counts(sequence)
    per_k: dict[str, Any] = {}
    for k in RECOVERY_KS:
        if episodes == 0:
            per_k[str(k)] = {"recovered": 0, "rate": None, "ciLow": None, "ciHigh": None}
            continue
        low, high = wilson(counts[k], episodes)
        per_k[str(k)] = {
            "recovered": counts[k],
            "rate": round(counts[k] / episodes, 6),
            "ciLow": low,
            "ciHigh": high,
        }
    return {"anomalyEpisodes": episodes, "perK": per_k}


def aggregate_recovery(sequences: "list[str]") -> dict[str, Any]:
    """Aggregate RR(k) over every episode in a cell: episodes and counts add, rates recompute."""
    episodes = 0
    counts = {k: 0 for k in RECOVERY_KS}
    for sequence in sequences:
        one_episodes, one_counts = recovery_counts(sequence)
        episodes += one_episodes
        for k in RECOVERY_KS:
            counts[k] += one_counts[k]
    per_k: dict[str, Any] = {}
    for k in RECOVERY_KS:
        if episodes == 0:
            per_k[str(k)] = {"recovered": 0, "rate": None, "ciLow": None, "ciHigh": None}
        else:
            low, high = wilson(counts[k], episodes)
            per_k[str(k)] = {
                "recovered": counts[k],
                "rate": round(counts[k] / episodes, 6),
                "ciLow": low,
                "ciHigh": high,
            }
    return {"anomalyEpisodes": episodes, "perK": per_k}


def _sequence(episode: dict[str, Any]) -> str:
    """The anomaly trace of one archived episode, checked against its counters."""
    observations = episode.get("observe_chars")
    actions = episode.get("actions")
    invalid = episode.get("invalid_actions")
    if not isinstance(observations, list) or len(observations) == 0:
        raise AuditError("an episode carries no observe_chars list")
    if not isinstance(actions, int) or isinstance(actions, bool) or actions < 0:
        raise AuditError("an episode carries no non-negative actions count")
    if len(observations) - 1 != actions:
        raise AuditError(f"observe_chars has {len(observations)} entries for {actions} actions")
    if not isinstance(invalid, int) or isinstance(invalid, bool) or invalid < 0:
        raise AuditError("an episode carries no non-negative invalid_actions count")
    trace = "".join("1" if length == NO_OP_CHARS else "0" for length in observations[1:])
    if trace.count("1") != invalid:
        raise AuditError(f"the trace has {trace.count('1')} no-op replies against {invalid} invalid actions")
    return trace


def _episode_row(episode: dict[str, Any]) -> "list[Any]":
    """One compact evidence row: [game, kind, won, steps, calls, budget_exhausted, truncated, trace]."""
    for key in ("gamefile", "task_kind"):
        if not isinstance(episode.get(key), str) or episode[key] == "":
            raise AuditError(f"an episode carries no {key}")
    for key in ("won", "budget_exhausted", "truncated"):
        if not isinstance(episode.get(key), bool):
            raise AuditError(f"an episode carries no boolean {key}")
    for key in ("steps", "calls"):
        value = episode.get(key)
        if not isinstance(value, int) or isinstance(value, bool) or value < 0:
            raise AuditError(f"an episode carries no non-negative {key}")
    return [
        episode["gamefile"],
        episode["task_kind"],
        episode["won"],
        episode["steps"],
        episode["calls"],
        episode["budget_exhausted"],
        episode["truncated"],
        _sequence(episode),
    ]


def load_cells(directories: "list[Path]", arms: "tuple[str, ...]" = ARMS) -> dict[tuple[str, str], dict[str, Any]]:
    """Read archived slice documents under the directories, keyed by (model, arm_label)."""
    cells: dict[tuple[str, str], dict[str, Any]] = {}
    files = 0
    for directory in directories:
        if not directory.is_dir():
            raise AuditError(f"{directory} is not a directory")
        for path in sorted(directory.rglob("arm-*.json")):
            files += 1
            try:
                doc = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError) as error:
                raise AuditError(f"{path}: cannot read slice ({error})") from error
            summary = doc.get("summary") if isinstance(doc, dict) else None
            episodes = doc.get("episodes") if isinstance(doc, dict) else None
            if not isinstance(summary, dict) or not isinstance(episodes, list):
                raise AuditError(f"{path}: not an alfworld slice document")
            model = summary.get("model")
            arm = summary.get("arm_label")
            if not isinstance(model, str) or model == "" or model is None:
                raise AuditError(f"{path}: summary.model is missing or empty")
            if not isinstance(arm, str) or arm == "":
                raise AuditError(f"{path}: summary.arm_label is missing or empty")
            if arm not in arms:
                continue
            bill = summary.get("bill")
            if not isinstance(bill, dict) or not isinstance(bill.get("usd"), (int, float)):
                raise AuditError(f"{path}: summary.bill.usd is missing")
            entry = cells.setdefault(
                (model, arm),
                {"models": model, "arm": arm, "slices": 0, "usd": 0.0, "calls": 0, "rows": [], "seen": set()},
            )
            entry["slices"] += 1
            entry["usd"] += float(bill["usd"])
            calls = summary.get("calls")
            if not isinstance(calls, int) or isinstance(calls, bool) or calls < 0:
                raise AuditError(f"{path}: summary.calls is missing or not a count")
            entry["calls"] += calls
            for episode in episodes:
                if not isinstance(episode, dict):
                    raise AuditError(f"{path}: an episode is not an object")
                row = _episode_row(episode)
                game = row[0]
                if game in entry["seen"]:
                    raise AuditError(f"{path}: game {game} appears twice in {model}/{arm}")
                entry["seen"].add(game)
                entry["rows"].append(row)
    if files == 0:
        raise AuditError("no arm-*.json slice documents were found")
    return cells


def harm_block(treatment: dict[str, Any], control: dict[str, Any]) -> dict[str, Any]:
    """Pair a treatment and a control cell on gamefile and enumerate every harm and help."""
    treatment_rows = treatment["episodes"] if "episodes" in treatment else treatment["rows"]
    control_rows = control["episodes"] if "episodes" in control else control["rows"]
    treatment_by_game = {row[0]: row for row in treatment_rows}
    control_by_game = {row[0]: row for row in control_rows}
    if set(treatment_by_game) != set(control_by_game):
        left = set(treatment_by_game) - set(control_by_game)
        right = set(control_by_game) - set(treatment_by_game)
        model_label = treatment.get("model") or treatment.get("models")
        raise AuditError(
            f"{model_label}: the arms do not cover the same games "
            f"({len(left)} only in treatment, {len(right)} only in control)"
        )
    games = sorted(treatment_by_game)
    helped = []
    harmed = []
    for game in games:
        t = treatment_by_game[game]
        c = control_by_game[game]
        if t[2] and not c[2]:
            helped.append(game)
        elif c[2] and not t[2]:
            harmed.append(game)
    kinds: dict[str, int] = {}
    rows = []
    for game in harmed:
        t = treatment_by_game[game]
        c = control_by_game[game]
        kind = t[1]
        kinds[kind] = kinds.get(kind, 0) + 1
        rows.append(
            {
                "game": game,
                "task_kind": kind,
                "treatment": {
                    "steps": t[3],
                    "calls": t[4],
                    "budget_exhausted": t[5],
                    "truncated": t[6],
                },
                "control": {
                    "steps": c[3],
                    "calls": c[4],
                    "budget_exhausted": c[5],
                    "truncated": c[6],
                },
            }
        )
    helped_kinds: dict[str, int] = {}
    for game in helped:
        kind = treatment_by_game[game][1]
        helped_kinds[kind] = helped_kinds.get(kind, 0) + 1
    discordant = len(helped) + len(harmed)
    return {
        "games": len(games),
        "helped": len(helped),
        "harmed": len(harmed),
        "discordant": discordant,
        "helped_kinds": dict(sorted(helped_kinds.items())),
        "harm_kinds": dict(sorted(kinds.items())),
        "all_harms_end_at_cap": all(row["treatment"]["steps"] == MAX_STEPS for row in rows),
        "all_harms_calls_at_cap": all(row["treatment"]["calls"] == MAX_STEPS for row in rows),
        "all_harms_budget_exhausted": all(row["treatment"]["budget_exhausted"] for row in rows),
        "budget_exhausted_harms": sum(1 for row in rows if row["treatment"]["budget_exhausted"]),
        "env_done_at_cap_harms": sum(1 for row in rows if not row["treatment"]["budget_exhausted"]),
        "rows": rows,
    }


def _cell_from_rows(model: str, arm: str, rows: "list[list[Any]]", cost: dict[str, Any]) -> dict[str, Any]:
    for row in rows:
        if not isinstance(row, list) or len(row) != 8:
            raise AuditError("an episode row is not an 8-field list")
    sequences = [row[7] for row in rows]
    traces = aggregate_recovery(sequences)
    actions = sum(len(sequence) for sequence in sequences)
    anomalies = sum(sequence.count("1") for sequence in sequences)
    return {
        "model": model,
        "arm": arm,
        "games": len(rows),
        "actions": actions,
        "anomalies": anomalies,
        "cost": cost,
        "recovery": traces,
        "episodes": rows,
    }


def build_record(cells: "dict[tuple[str, str], dict[str, Any]]") -> dict[str, Any]:
    """Assemble the committed record from loaded slice cells."""
    models = sorted({model for model, _ in cells})
    if len(models) < 2:
        raise AuditError(f"the audit needs at least two models, found {models}")
    for model in models:
        for arm in ARMS:
            if (model, arm) not in cells:
                raise AuditError(f"the audit is missing the {model}/{arm} cell")
    built = []
    for model in models:
        for arm in ARMS:
            entry = cells[(model, arm)]
            cost = {
                "usd": round(entry["usd"], 6),
                "calls": entry["calls"],
                "slices": entry["slices"],
            }
            built.append(_cell_from_rows(model, arm, entry["rows"], cost))
    harm = {}
    for model in models:
        treatment = cells[(model, ARMS[0])]
        control = cells[(model, ARMS[1])]
        harm[model] = harm_block(treatment, control)
    return {
        "schema": SCHEMA,
        "id": RECORD_ID,
        "no_op_chars": NO_OP_CHARS,
        "max_steps": MAX_STEPS,
        "recovery_ks": list(RECOVERY_KS),
        "recovery_definition": (
            "Anomaly = an executed action whose observation is the environment's 'Nothing happens.' reply "
            "(length 16, equal to the episode's invalid_actions count in every archived episode). "
            "Recovery at k = the first later action whose observation is not that reply occurs at most k "
            "steps after the first anomalous step of the run."
        ),
        "cells": built,
        "harm": harm,
    }


def check_record(record: dict[str, Any]) -> dict[str, Any]:
    """Re-derive every aggregate from the embedded episode rows and the paired harm rows."""
    if not isinstance(record, dict) or record.get("schema") != SCHEMA:
        raise AuditError(f"not a {SCHEMA} record")
    if record.get("id") != RECORD_ID:
        raise AuditError(f"the record id is not {RECORD_ID}")
    if record.get("no_op_chars") != NO_OP_CHARS or record.get("max_steps") != MAX_STEPS:
        raise AuditError("the record's instrument constants moved")
    cells = record.get("cells")
    if not isinstance(cells, list) or len(cells) < 4:
        raise AuditError("the record carries fewer than four cells")
    rebuilt_cells = []
    index: dict[tuple[str, str], dict[str, Any]] = {}
    for cell in cells:
        if not isinstance(cell, dict):
            raise AuditError("a cell is not an object")
        model, arm = cell.get("model"), cell.get("arm")
        if not isinstance(model, str) or not isinstance(arm, str) or arm not in ARMS or model == "":
            raise AuditError("a cell names no model or an unknown arm")
        if (model, arm) in index:
            raise AuditError(f"duplicate cell {model}/{arm}")
        rows = cell.get("episodes")
        if not isinstance(rows, list) or len(rows) == 0:
            raise AuditError(f"{model}/{arm}: no episodes")
        cost = cell.get("cost")
        if not isinstance(cost, dict) or not isinstance(cost.get("usd"), (int, float)):
            raise AuditError(f"{model}/{arm}: no cost block")
        rebuilt = _cell_from_rows(model, arm, rows, cost)
        if rebuilt != cell:
            raise AuditError(f"{model}/{arm}: the cell does not recompute from its episodes")
        index[(model, arm)] = rebuilt
        rebuilt_cells.append(rebuilt)
    models = sorted({model for model, _ in index})
    for model in models:
        for arm in ARMS:
            if (model, arm) not in index:
                raise AuditError(f"the check is missing {model}/{arm}")
    harm = record.get("harm")
    if not isinstance(harm, dict):
        raise AuditError("the record carries no harm block")
    rebuilt_harm = {}
    for model in models:
        paired = harm_block(index[(model, ARMS[0])], index[(model, ARMS[1])])
        if harm.get(model) != paired:
            raise AuditError(f"{model}: the harm block does not recompute from its episodes")
        rebuilt_harm[model] = paired
    return {
        "cells": rebuilt_cells,
        "harm": rebuilt_harm,
        "models": models,
        "actions": sum(cell["actions"] for cell in rebuilt_cells),
        "anomalies": sum(cell["anomalies"] for cell in rebuilt_cells),
    }


def _write(path: Path, record: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(record, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")


def main(argv: "list[str] | None" = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)
    builder = sub.add_parser("build", help="build the record from archived slice directories")
    builder.add_argument("--dir", action="append", required=True, help="directory searched recursively for arm-*.json")
    builder.add_argument("--out", required=True, help="where to write the record")
    checker = sub.add_parser("check", help="recompute the aggregates from a committed record")
    checker.add_argument("--record", required=True, help="the committed record to check")
    arguments = parser.parse_args(argv)
    try:
        if arguments.command == "build":
            record = build_record(load_cells([Path(item) for item in arguments.dir]))
            _write(Path(arguments.out), record)
            print(
                f"[audit] built {arguments.out}: {len(record['cells'])} cells, "
                f"{sum(cell['games'] for cell in record['cells'])} episodes"
            )
            return 0
        record = json.loads(Path(arguments.record).read_text(encoding="utf-8"))
        summary = check_record(record)
        for cell in summary["cells"]:
            rates = " ".join(
                f"k={k}:{cell['recovery']['perK'][str(k)]['rate']:.4f}"
                for k in RECOVERY_KS
                if cell["recovery"]["perK"][str(k)]["rate"] is not None
            )
            print(
                f"[audit] {cell['model']}/{cell['arm']}: {cell['games']} games, "
                f"{cell['anomalies']} anomalies, {rates}"
            )
        for model in summary["models"]:
            block = summary["harm"][model]
            print(
                f"[audit] {model}: helped {block['helped']}, harmed {block['harmed']}, "
                f"end-at-cap {block['all_harms_end_at_cap']}, "
                f"budget_exhausted {block['budget_exhausted_harms']}/{block['harmed']}"
            )
        return 0
    except (AuditError, OSError, json.JSONDecodeError) as error:
        print(f"[audit] {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
