#!/usr/bin/env python3
"""Recompute the harm reading and require it to equal the committed artifact.

The committed `harm-gate.json` is what the two canonical documents quote, so the gate has to answer
one question: does the code in this tree still produce the numbers the prose claims? A byte diff
answers it today and breaks the moment the interpreter's BLAS, its `numpy` build or the JSON writer
reorders a float, which is a false alarm that trains a reader to ignore the gate. This compares the
recomputed report field by field instead: counts and labels exactly, measured rates to their printed
precision.

Run: python3 experiments/r293/harm/assert-reading.py [--out /tmp/harm-gate.json]
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
COMMITTED = HERE / "harm-gate.json"

# Every number in the report is rounded before it is written (rates to 4 decimals), so half a unit of
# the last printed digit is the widest a legitimate cross-build difference can be.
TOLERANCE = 5e-4


def compare(expected, actual, path="", problems=None):
    """Collect every difference between two decoded reports rather than stopping at the first."""
    if problems is None:
        problems = []
    if isinstance(expected, dict):
        if not isinstance(actual, dict):
            problems.append(f"{path or '.'}: expected an object, got {type(actual).__name__}")
            return problems
        for key in expected.keys() - actual.keys():
            problems.append(f"{path}.{key}: missing from the recomputed report")
        for key in actual.keys() - expected.keys():
            problems.append(f"{path}.{key}: present only in the recomputed report")
        for key in expected.keys() & actual.keys():
            compare(expected[key], actual[key], f"{path}.{key}", problems)
        return problems
    if isinstance(expected, list):
        if not isinstance(actual, list) or len(actual) != len(expected):
            problems.append(f"{path}: expected {len(expected)} entries, got {len(actual) if isinstance(actual, list) else type(actual).__name__}")
            return problems
        for index, (left, right) in enumerate(zip(expected, actual)):
            compare(left, right, f"{path}[{index}]", problems)
        return problems
    if isinstance(expected, bool) or isinstance(expected, str) or expected is None:
        if expected != actual:
            problems.append(f"{path}: expected {expected!r}, got {actual!r}")
        return problems
    if isinstance(expected, (int, float)):
        if not isinstance(actual, (int, float)) or abs(expected - actual) > TOLERANCE:
            problems.append(f"{path}: expected {expected}, got {actual}")
        return problems
    problems.append(f"{path}: unhandled type {type(expected).__name__}")
    return problems


def self_test() -> None:
    """Prove the comparison rejects what it must, so a green run is evidence of equality."""
    import copy

    base = json.loads(COMMITTED.read_text())
    cases = []

    cases.append(("identical copies pass", base, copy.deepcopy(base), True))
    within = copy.deepcopy(base)
    within["arms_dev"]["oracle_abstain"]["net_delta_pp"] += 0.0003
    cases.append(("a move inside the printed precision passes", base, within, True))
    outside = copy.deepcopy(base)
    outside["arms_dev"]["oracle_abstain"]["net_delta_pp"] += 0.01
    cases.append(("a 0.01pp move fails", base, outside, False))
    dropped = copy.deepcopy(base)
    del dropped["separability"]["auc_coverage"]
    cases.append(("a dropped field fails", base, dropped, False))
    added = copy.deepcopy(base)
    added["extra"] = 1
    cases.append(("an added field fails", base, added, False))
    retyped = copy.deepcopy(base)
    retyped["corpora"]["dev"]["n"] = str(retyped["corpora"]["dev"]["n"])
    cases.append(("a count retyped as a string fails", base, retyped, False))

    failures = 0
    for label, expected, actual, should_pass in cases:
        passed = not compare(expected, actual)
        if passed != should_pass:
            failures += 1
            print(f"  self-test FAIL {label}: comparison answered {passed}")
    if failures:
        raise SystemExit(f"self-test: {failures} of {len(cases)} cases wrong")
    print(f"self-test: {len(cases)}/{len(cases)} — the comparison accepts rounding and rejects drift")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=None, help="where to write the recomputed report")
    parser.add_argument("--self-test", action="store_true", help="prove the comparison can fail")
    arguments = parser.parse_args()

    if arguments.self_test:
        self_test()
        return

    committed = json.loads(COMMITTED.read_text())
    with tempfile.TemporaryDirectory() as directory:
        destination = Path(arguments.out) if arguments.out else Path(directory) / "harm-gate.json"
        subprocess.run(
            [sys.executable, str(HERE / "harm_gate.py"), "--out", str(destination)],
            check=True,
            stdout=subprocess.DEVNULL,
        )
        recomputed = json.loads(destination.read_text())

    problems = compare(committed, recomputed)
    if problems:
        print(f"harm reading drifted from the committed artifact ({len(problems)} difference(s)):")
        for problem in problems[:40]:
            print(f"  {problem}")
        raise SystemExit(1)

    dev = committed["corpora"]["dev"]
    print(
        f"harm reading reproduced: dev n={dev['n']} net={dev['net_delta_pp']}pp, "
        f"oracle={committed['arms_dev']['oracle_abstain']['net_delta_pp']}pp, "
        f"gate={committed['arms_dev']['selected_gate']['net_delta_pp']}pp at "
        f"{committed['arms_dev']['selected_gate']['abstain_rate']:.2%} abstention"
    )


if __name__ == "__main__":
    main()
