#!/usr/bin/env python3
"""R294b: what the four admission rules would have bought, replayed on the recorded folds.

This is a policy replay, not a new run. Each fold is induced from its own observations — the same
discipline the rules impose — and then the fold is scored under the policy. Because the induction
reads the outcomes of the questions it is later scored on, the number is an in-fold ceiling, not an
out-of-sample estimate; the script labels it that way and the documents quote it that way. The
prospective test is r295.

Policy, applied per fold:
  write   evidence >= 3 distinct questions, a premise present in the family's texts, and
          helped > harmed on the family's own record
  read    an aggregate family may be injected only on the schema it was induced on

Counterfactual scoring is conservative: a question keeps its memory answer only when every family it
received passes both checks; otherwise it falls back to its recorded no-memory answer. A mixed pack
is not partially credited, because the recording cannot attribute a share of the answer to one item.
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
OUT = HERE / "policy-replay.json"

AGGREGATE = re.compile(r"\b(count|sum|avg|min|max)\b", re.I)
PREMISE = re.compile(r"\b(unique|once|one row|at most|per row|duplicat)\b", re.I)
MIN_EVIDENCE = 3


def print_line(line: str = "") -> None:
    print(line)


def net(rows: list[dict]) -> dict:
    helped = sum(1 for r in rows if r["with_mem"] and not r["without_mem"])
    harmed = sum(1 for r in rows if not r["with_mem"] and r["without_mem"])
    n = len(rows)
    discordant = helped + harmed
    p = 1.0
    if discordant:
        p = min(1.0, 2 * sum(comb(discordant, i) for i in range(min(helped, harmed) + 1)) / 2**discordant)
    return {
        "n": n,
        "helped": helped,
        "harmed": harmed,
        "net_pp": round((helped - harmed) / n * 100, 4) if n else 0.0,
        "p_exact": round(p, 6),
    }


def load(name: str) -> list[dict]:
    doc = json.loads((RESULTS / name).read_text())
    out = []
    for c in doc["per_case"]:
        out.append(
            {
                "id": c["id"],
                "db": c["dbId"],
                "with_mem": bool(c["correct"]),
                "without_mem": bool(c["withoutMemoryCorrect"]),
                "families": list(c.get("packIdList") or []),
                "texts": list(c.get("injected") or []),
            }
        )
    return out


def induce(rows: list[dict]) -> dict:
    """One record per family, built only from the questions that used it."""
    fam: dict[str, dict] = {}
    for r in rows:
        for family, text in zip(r["families"], r["texts"]):
            rec = fam.setdefault(family, {"questions": set(), "helped": set(), "harmed": set(), "texts": [], "dbs": collections.Counter()})
            if r["id"] in rec["questions"]:
                continue
            rec["questions"].add(r["id"])
            rec["texts"].append(text)
            rec["dbs"][r["db"]] += 1
            if r["with_mem"] and not r["without_mem"]:
                rec["helped"].add(r["id"])
            if not r["with_mem"] and r["without_mem"]:
                rec["harmed"].add(r["id"])

    admitted: dict[str, dict] = {}
    for family, rec in fam.items():
        evidence = len(rec["questions"])
        aggregate = any(AGGREGATE.search(t) for t in rec["texts"])
        premise = any(PREMISE.search(t) for t in rec["texts"])
        helped, harmed = len(rec["helped"]), len(rec["harmed"])
        reasons = []
        if evidence < MIN_EVIDENCE:
            reasons.append("thin-evidence")
        if not premise:
            reasons.append("no-premise")
        if harmed >= helped:
            reasons.append("net-nonpositive")
        admitted[family] = {
            "kind": "aggregate" if aggregate else "declarative",
            "premise": premise,
            "schema": rec["dbs"].most_common(1)[0][0],
            "evidence": evidence,
            "helped": helped,
            "harmed": harmed,
            "reasons": reasons,
        }
    return admitted


def score(rows: list[dict], admitted: dict) -> dict:
    kept, dropped = [], []
    for r in rows:
        ok = True
        for family in r["families"]:
            record = admitted.get(family)
            if record is None or record["reasons"]:
                ok = False
                break
            if record["kind"] == "aggregate" and record["schema"] != r["db"]:
                ok = False
                break
        if ok and r["families"]:
            kept.append(r)
        else:
            dropped.append(r)

    # A dropped question answers without memory; a kept one keeps the recorded answer.
    replay = [dict(r, replay_with=r["with_mem"]) for r in kept] + [dict(r, replay_with=r["without_mem"]) for r in dropped]
    helped = sum(1 for r in replay if r["replay_with"] and not r["without_mem"])
    harmed = sum(1 for r in replay if not r["replay_with"] and r["without_mem"])
    n = len(replay)
    return {
        "n": n,
        "questions_kept": len(kept),
        "questions_dropped": len(dropped),
        "abstain_rate": round(len(dropped) / n, 4) if n else 0.0,
        "replay_helped": helped,
        "replay_harmed": harmed,
        "replay_net_pp": round((helped - harmed) / n * 100, 4) if n else 0.0,
        "baseline_net_pp": round((sum(1 for r in rows if r["with_mem"] and not r["without_mem"]) - sum(1 for r in rows if not r["with_mem"] and r["without_mem"])) / n * 100, 4) if n else 0.0,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Replay the admission rules over the recorded folds.")
    parser.add_argument("--out", default=None)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()

    report = {"schema": "microglia/r294/policy-replay/1", "folds": {}}
    for name, file in (("train", "poc-sota-bird-train.json"), ("dev", "poc-sota-bird-dev.json")):
        rows = load(file)
        admitted = induce(rows)
        clean = [f for f, r in admitted.items() if not r["reasons"]]
        report["folds"][name] = {
            "families": len(admitted),
            "admitted_families": len(clean),
            "refused_by_reason": dict(collections.Counter(reason for r in admitted.values() for reason in r["reasons"])),
            "policy": score(rows, admitted),
            "always_inject": net(rows),
            "note": "in-fold ceiling: the induction reads the outcomes the fold is scored on",
        }

    destination = Path(args.out) if args.out else OUT
    if args.check:
        committed = json.loads(OUT.read_text())
        if json.dumps(committed, sort_keys=True) != json.dumps(report, sort_keys=True):
            raise SystemExit("policy replay drifted from the committed report")
        print_line(f"r294b: {OUT.name} recomputes to itself")
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")

    for fold, data in report["folds"].items():
        p = data["policy"]
        print_line(
            f"{fold}: families {data['families']} admitted {data['admitted_families']} "
            f"abstain {p['abstain_rate']:.2%} net {p['replay_net_pp']:+.2f}pp "
            f"(always-inject {data['always_inject']['net_pp']:+.2f}pp)"
        )
        print_line(f"   refused: {data['refused_by_reason']}")


if __name__ == "__main__":
    main()
