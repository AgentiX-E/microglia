#!/usr/bin/env python3
"""R294: what the memory is made of, and why it costs more than it gives.

R293 showed that the harm is not explained by how much memory is injected: the three
injection-level features separate the harmed questions at AUC 0.50-0.54, and a budget
gate fitted on train transfers to dev as -0.065pp at 93.68% abstention. That result left
one question open, and it is the question a product has to answer: if volume is not the
cause, what is?

This read looks at the memory itself rather than at its dose. It is a replay over the
same committed paired outcomes, so it calls no model and costs nothing, and it is
pre-registered before the numbers are computed:

  Q1  dosage      what the injection-count distribution actually is. A dose-response
                  study run on a corpus with one dose is not a dose-response study.
  Q2  identity    whether a memory id has one text or many. A memory whose text changes
                  per question is a prompt, not a fact.
  Q3  reach       whether a memory written on train is ever read on dev. Zero overlap
                  means nothing is accumulated across folds, whatever the field is called.
  Q4  kind        whether the net effect depends on what the memory says. The strata are
                  fixed from the text with regular expressions declared below, before the
                  outcomes are joined.
  Q5  stability   whether a family's sign on train predicts its sign on dev. If it does
                  not, no historical reading of a memory can tell a good one from a bad.

Statistics: exact McNemar (two-sided binomial at p=0.5) on the discordant pairs, the same
instrument R293 used. Strata are reported with their support; a stratum under 300 questions
is labelled thin rather than quoted as a finding.
"""
from __future__ import annotations

import argparse
import collections
import json
import re
from math import comb
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
RESULTS = REPO / "eval" / "results"
OUT = HERE / "memory-composition.json"

TRAIN = "poc-sota-bird-train.json"
DEV = "poc-sota-bird-dev.json"

# Declared before the join so that the strata are not chosen after seeing the outcome.
AGGREGATE = re.compile(r"\b(count|sum|avg|min|max)\b", re.I)
PREMISE = re.compile(r"\b(unique|once|one row|at most|per row|duplicat)\b", re.I)
RESTATES = re.compile(r"the question asks", re.I)
KINDS = {
    "aggregate": AGGREGATE,
    "premise_stated": PREMISE,
    "restates_question": RESTATES,
}
MIN_SUPPORT = 300


def print_line(line: str = "") -> None:
    print(line)


def load(name: str) -> dict:
    return json.loads((RESULTS / name).read_text())


def rows(doc: dict) -> list[dict]:
    out = []
    for case in doc["per_case"]:
        out.append(
            {
                "id": case["id"],
                "db": case["dbId"],
                "with_mem": bool(case["correct"]),
                "without_mem": bool(case["withoutMemoryCorrect"]),
                "families": list(case.get("packIdList") or []),
                "texts": list(case.get("injected") or []),
                "chars": case.get("packChars") or 0,
            }
        )
    return out


def transitions(rs: list[dict]) -> dict:
    n = len(rs)
    helped = sum(1 for r in rs if r["with_mem"] and not r["without_mem"])
    harmed = sum(1 for r in rs if not r["with_mem"] and r["without_mem"])
    discordant = helped + harmed
    p = 1.0
    if discordant:
        tail = sum(comb(discordant, i) for i in range(0, min(helped, harmed) + 1))
        p = min(1.0, 2 * tail / 2**discordant)
    return {
        "n": n,
        "helped": helped,
        "harmed": harmed,
        "net_pp": round((helped - harmed) / n * 100, 4) if n else 0.0,
        "p_exact": round(p, 6),
        "thin": n < MIN_SUPPORT,
    }


def jaccard(a: str, b: str) -> float:
    left = set(re.findall(r"\w+", a.lower()))
    right = set(re.findall(r"\w+", b.lower()))
    if not left or not right:
        return 0.0
    return len(left & right) / len(left | right)


def q1_dosage(tr: list[dict], dv: list[dict]) -> dict:
    def dist(rs: list[dict]) -> dict:
        counts = collections.Counter(len(r["texts"]) for r in rs)
        total = sum(counts.values())
        return {
            "distribution": {str(k): v for k, v in sorted(counts.items())},
            "share_at_two": round(counts.get(2, 0) / total, 4),
            "distinct_doses": len(counts),
        }

    return {"train": dist(tr), "dev": dist(dv)}


def q2_identity(tr: list[dict], dv: list[dict]) -> dict:
    def variants(rs: list[dict]) -> dict:
        seen: dict[str, set[str]] = collections.defaultdict(set)
        for r in rs:
            for family, text in zip(r["families"], r["texts"]):
                seen[family].add(text)
        counts = collections.Counter(len(v) for v in seen.values())
        pairs = []
        for texts in seen.values():
            unique = list(texts)
            for i in range(len(unique)):
                for j in range(i + 1, len(unique)):
                    pairs.append(jaccard(unique[i], unique[j]))
        pairs.sort()
        return {
            "families": len(seen),
            "variants_per_family": {str(k): v for k, v in sorted(counts.items())},
            "share_multi_text": round(sum(1 for v in seen.values() if len(v) > 1) / len(seen), 4),
            "median_intra_family_jaccard": round(pairs[len(pairs) // 2], 4) if pairs else None,
        }

    return {"train": variants(tr), "dev": variants(dv)}


def q3_reach(tr: list[dict], dv: list[dict]) -> dict:
    a = {f for r in tr for f in r["families"]}
    b = {f for r in dv for f in r["families"]}
    return {
        "train_families": len(a),
        "dev_families": len(b),
        "shared": len(a & b),
        "share_shared_of_dev": round(len(a & b) / len(b), 4) if b else None,
    }


def q4_kind(tr: list[dict], dv: list[dict]) -> dict:
    out = {}
    for name, pattern in KINDS.items():
        def stratum(rs: list[dict]) -> list[dict]:
            return [r for r in rs if any(pattern.search(t) for t in r["texts"])]

        hit_tr, hit_dv = stratum(tr), stratum(dv)
        rest_tr = [r for r in tr if r not in hit_tr]
        rest_dv = [r for r in dv if r not in hit_dv]
        out[name] = {
            "with": {"train": transitions(hit_tr), "dev": transitions(hit_dv)},
            "without": {"train": transitions(rest_tr), "dev": transitions(rest_dv)},
        }
    return out


def q4_cells(tr: list[dict], dv: list[dict]) -> dict:
    """The two-way split the documents quote: an aggregate rule, and a stated premise."""

    def cell(rs: list[dict], aggregate: bool, premise: bool) -> list[dict]:
        return [
            r
            for r in rs
            if any(AGGREGATE.search(t) for t in r["texts"]) == aggregate
            and any(PREMISE.search(t) for t in r["texts"]) == premise
        ]

    out = {}
    for aggregate in (True, False):
        for premise in (True, False):
            key = f"{'aggregate' if aggregate else 'non_aggregate'}_{'premise' if premise else 'no_premise'}"
            out[key] = {"train": transitions(cell(tr, aggregate, premise)), "dev": transitions(cell(dv, aggregate, premise))}
    return out


def q5_stability(tr: list[dict], dv: list[dict]) -> dict:
    def per_family(rs: list[dict]) -> dict[str, list[int]]:
        m: dict[str, list[int]] = collections.defaultdict(lambda: [0, 0, 0])
        for r in rs:
            for f in set(r["families"]):
                m[f][0] += 1
                if r["with_mem"] and not r["without_mem"]:
                    m[f][1] += 1
                if not r["with_mem"] and r["without_mem"]:
                    m[f][2] += 1
        return m

    a, b = per_family(tr), per_family(dv)
    shared = [f for f in a if f in b]
    return {
        "shared_families": len(shared),
        "note": (
            "A family that never appears on both sides cannot be tested for stability; the count is "
            "reported so the absence is visible rather than inferred."
        ),
    }


def assert_drift(committed, recomputed, path: str = "") -> None:
    """Compare a committed artefact with its recomputation; every leaf must agree."""
    if isinstance(committed, dict) and isinstance(recomputed, dict):
        if set(committed) != set(recomputed):
            raise SystemExit(f"drift at {path or '.'}: keys {sorted(set(committed) ^ set(recomputed))}")
        for key in committed:
            assert_drift(committed[key], recomputed[key], f"{path}.{key}" if path else key)
        return
    if isinstance(committed, list) and isinstance(recomputed, list):
        if len(committed) != len(recomputed):
            raise SystemExit(f"drift at {path}: {len(committed)} vs {len(recomputed)} entries")
        for index, (left, right) in enumerate(zip(committed, recomputed)):
            assert_drift(left, right, f"{path}[{index}]")
        return
    if isinstance(committed, (int, float)) and isinstance(recomputed, (int, float)):
        if abs(float(committed) - float(recomputed)) > 1e-9:
            raise SystemExit(f"drift at {path}: {committed} vs {recomputed}")
        return
    if committed != recomputed:
        raise SystemExit(f"drift at {path}: {committed!r} vs {recomputed!r}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Replay the composition of the injected memory.")
    parser.add_argument("--out", default=None)
    parser.add_argument("--check", action="store_true", help="recompute and compare with the committed report")
    args = parser.parse_args()

    tr = rows(load(TRAIN))
    dv = rows(load(DEV))
    assert len(tr) == 7000 and len(dv) == 1534, "the corpus changed shape"

    report = {
        "schema": "microglia/r294/memory-composition/1",
        "sources": [TRAIN, DEV],
        "q1_dosage": q1_dosage(tr, dv),
        "q2_identity": q2_identity(tr, dv),
        "q3_reach": q3_reach(tr, dv),
        "q4_kind": q4_kind(tr, dv),
        "q4_cells": q4_cells(tr, dv),
        "q5_stability": q5_stability(tr, dv),
        "totals": {"train": transitions(tr), "dev": transitions(dv)},
    }

    destination = Path(args.out) if args.out else OUT
    if args.check:
        committed = json.loads(OUT.read_text())
        assert_drift(committed, report)
        print_line(f"r294: {OUT.name} recomputes to itself")
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")

    d = report
    print_line(f"dose: train {d['q1_dosage']['train']['distribution']} dev {d['q1_dosage']['dev']['distribution']}")
    print_line(f"identity: multi-text families {d['q2_identity']['train']['share_multi_text']:.2%} (train)")
    print_line(f"reach: {d['q3_reach']['train_families']} train families, {d['q3_reach']['dev_families']} dev, shared {d['q3_reach']['shared']}")
    for name in KINDS:
        w, wo = d["q4_kind"][name]["with"], d["q4_kind"][name]["without"]
        print_line(
            f"{name}: with train {w['train']['net_pp']:+.2f}pp (n={w['train']['n']}, p={w['train']['p_exact']}) "
            f"dev {w['dev']['net_pp']:+.2f}pp (n={w['dev']['n']}); "
            f"without train {wo['train']['net_pp']:+.2f}pp dev {wo['dev']['net_pp']:+.2f}pp"
        )


if __name__ == "__main__":
    main()
