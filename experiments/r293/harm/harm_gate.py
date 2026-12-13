#!/usr/bin/env python3
"""R293 experiment A: where memory harms, and whether an injection-level gate can see it.

Reads the recorded paired runs already in the repository (one row per BIRD question, with the
answer produced with memory and the answer produced without it). Nothing is regenerated and no model
is called: the experiment replays *policies* over recorded outcomes, the same read the repository's
negative-effect replay performs.

Pre-registration, fixed before the read:
  P1  unit        = one question; paired outcome = (with_memory_correct, without_memory_correct)
  P2  estimand    = net delta in percentage points, gate minus memory-off, on dev
  P3  families    = (a) budget: abstain when pack_chars > B
                    (b) rule cap: abstain when injected_rules >= K
                    (c) coverage: abstain when coverage < C
                    (d) combined (a)+(b)
  P4  selection   = argmax net delta on train; tie -> the least abstaining setting
  P5  statistics  = paired bootstrap, 10,000 resamples, seed 7; exact McNemar two-sided
  P6  controls    = always-inject, never-inject, oracle-abstain (ceiling, not a policy)
  P7  no tuning on dev; dev is read once
  P8  separability = rank AUC of each injection-level feature against the harmed label
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
RESULTS = REPO / "eval" / "results"
OUT = HERE / "harm-gate.json"

BUDGETS = [400, 600, 800, 1000, 1200, 1600, 2400, 10**9]
RULE_CAPS = [1, 2, 3, 4, 5, 10**9]
COVERAGES = [0.0, 0.05, 0.1, 0.15, 0.2, 0.3]
RESAMPLES = 10_000
SEED = 7


def load(name: str) -> dict:
    return json.loads((RESULTS / name).read_text())


def rows(doc: dict) -> list[dict]:
    out = []
    for case in doc["per_case"]:
        out.append(
            {
                "id": case["id"],
                "db": case["dbId"],
                "fold": case["fold"],
                "difficulty": case["difficulty"],
                "chars": case.get("packChars") or 0,
                "rules": case.get("packIds") or 0,
                "coverage": case.get("coverage") or 0.0,
                "with_mem": bool(case["correct"]),
                "without_mem": bool(case["withoutMemoryCorrect"]),
                "tokens": case.get("tokens") or 0,
            }
        )
    return out


def transitions(rs: list[dict]) -> dict:
    helped = sum(1 for r in rs if r["with_mem"] and not r["without_mem"])
    harmed = sum(1 for r in rs if not r["with_mem"] and r["without_mem"])
    n = len(rs)
    return {
        "n": n,
        "kept_right": sum(1 for r in rs if r["with_mem"] and r["without_mem"]),
        "kept_wrong": sum(1 for r in rs if not r["with_mem"] and not r["without_mem"]),
        "helped": helped,
        "harmed": harmed,
        "net_delta_pp": round((helped - harmed) / n * 100, 4),
        "acc_with": round(sum(r["with_mem"] for r in rs) / n, 6),
        "acc_without": round(sum(r["without_mem"] for r in rs) / n, 6),
        "databases": len({r["db"] for r in rs}),
    }


def gate(family: str, a, b):
    if family == "budget":
        return lambda r: r["chars"] > a
    if family == "rules":
        return lambda r: r["rules"] >= a
    if family == "coverage":
        return lambda r: r["coverage"] < a
    if family == "combined":
        return lambda r: r["chars"] > a or r["rules"] >= b
    raise ValueError(family)


def gated_ok(r: dict, abstain) -> bool:
    return r["without_mem"] if abstain(r) else r["with_mem"]


def evaluate(rs: list[dict], abstain) -> dict:
    n = len(rs)
    diffs = np.array(
        [
            (1.0 if gated_ok(r, abstain) else 0.0) - (1.0 if r["without_mem"] else 0.0)
            for r in rs
        ]
    )
    rng = np.random.default_rng(SEED)
    idx = rng.integers(0, n, size=(RESAMPLES, n))
    samples = diffs[idx].mean(axis=1) * 100
    low, high = np.percentile(samples, [2.5, 97.5])
    gated_only = sum(1 for r in rs if gated_ok(r, abstain) and not r["without_mem"])
    base_only = sum(1 for r in rs if r["without_mem"] and not gated_ok(r, abstain))
    m = gated_only + base_only
    if m == 0:
        p = 1.0
    else:
        k = min(gated_only, base_only)
        p = min(1.0, 2 * sum(math.comb(m, i) for i in range(k + 1)) / 2**m)
    abstained = sum(1 for r in rs if abstain(r))
    kept = sum(r["chars"] for r in rs if not abstain(r))
    total = sum(r["chars"] for r in rs)
    return {
        "net_delta_pp": round(float(diffs.mean() * 100), 4),
        "ci95": [round(float(low), 4), round(float(high), 4)],
        "mcnemar_p": round(p, 6),
        "acc": round(sum(1 for r in rs if gated_ok(r, abstain)) / n, 6),
        "abstain_rate": round(abstained / n, 4),
        "context_chars_saved_share": round(1 - kept / total, 4) if total else 0.0,
    }


def net_on_train(rs: list[dict], abstain) -> float:
    helped = sum(1 for r in rs if gated_ok(r, abstain) and not r["without_mem"])
    harmed = sum(1 for r in rs if r["without_mem"] and not gated_ok(r, abstain))
    return (helped - harmed) / len(rs) * 100


def select(train: list[dict]) -> tuple[dict, dict]:
    candidates = []
    for b in BUDGETS:
        candidates.append(("budget", {"budget": b, "cap": 10**9}))
    for k in RULE_CAPS:
        candidates.append(("rules", {"budget": 10**9, "cap": k}))
    for c in COVERAGES:
        candidates.append(("coverage", {"coverage": c}))
    for b in BUDGETS:
        for k in RULE_CAPS:
            candidates.append(("combined", {"budget": b, "cap": k}))

    best = None
    for family, params in candidates:
        if family == "budget":
            fn = gate("budget", params["budget"], None)
        elif family == "rules":
            fn = gate("rules", params["cap"], None)
        elif family == "coverage":
            fn = gate("coverage", params["coverage"], None)
        else:
            fn = gate("combined", params["budget"], params["cap"])
        delta = net_on_train(train, fn)
        abstain = sum(1 for r in train if fn(r))
        # P4: maximise delta; tie -> fewer abstentions (larger key sorts first)
        key = (round(delta, 6), -abstain)
        if best is None or key > best[0]:
            best = (key, family, params, delta)
    _, family, params, delta = best
    return {"family": family, **params, "train_delta_pp": round(delta, 4)}, best


def auc(values: list[float], labels: list[bool]) -> float:
    pairs = sorted(zip(values, labels))
    rank = 0.0
    ranks = [0.0] * len(pairs)
    i = 0
    while i < len(pairs):
        j = i
        while j + 1 < len(pairs) and pairs[j + 1][0] == pairs[i][0]:
            j += 1
        avg = (i + j) / 2 + 1
        for k in range(i, j + 1):
            ranks[k] = avg
        i = j + 1
    pos = sum(1 for _, y in pairs if y)
    neg = len(pairs) - pos
    if pos == 0 or neg == 0:
        return float("nan")
    s = sum(r for r, (_, y) in zip(ranks, pairs) if y)
    return round((s - pos * (pos + 1) / 2) / (pos * neg), 4)


def concentration(rs: list[dict]) -> list[dict]:
    ordered = sorted(rs, key=lambda r: r["chars"])
    n = len(ordered)
    out = []
    for lo, hi in [(0, 0.2), (0.2, 0.4), (0.4, 0.6), (0.6, 0.8), (0.8, 1.0)]:
        part = ordered[int(lo * n) : max(int(hi * n), int(lo * n) + 1)]
        harmed = sum(1 for r in part if not r["with_mem"] and r["without_mem"])
        helped = sum(1 for r in part if r["with_mem"] and not r["without_mem"])
        out.append(
            {
                "quantile": f"{int(lo*100)}-{int(hi*100)}",
                "cases": len(part),
                "chars_range": [part[0]["chars"], part[-1]["chars"]],
                "harmed": harmed,
                "helped": helped,
                "harm_rate": round(harmed / len(part), 4),
                "help_rate": round(helped / len(part), 4),
                "p_harm_given_harm_or_help": round(harmed / (harmed + helped), 4)
                if harmed + helped
                else None,
            }
        )
    return out


def main() -> None:
    train = rows(load("poc-sota-bird-train.json"))
    dev = rows(load("poc-sota-bird-dev.json"))

    selected, _ = select(train)
    fam = selected["family"]
    if fam == "budget":
        fn = gate("budget", selected["budget"], None)
    elif fam == "rules":
        fn = gate("rules", selected["cap"], None)
    elif fam == "coverage":
        fn = gate("coverage", selected["coverage"], None)
    else:
        fn = gate("combined", selected["budget"], selected["cap"])

    never = lambda r: True
    always = lambda r: False
    oracle = lambda r: (not r["with_mem"]) and r["without_mem"]

    harmed_train = [r for r in train if not r["with_mem"] and r["without_mem"]]
    report = {
        "schema": "microglia/harm-gate@1",
        "preregistration": {
            "unit": "one question, paired (with_memory_correct, without_memory_correct)",
            "estimand": "net delta pp, gate minus memory-off, on dev",
            "families": [
                "budget (pack_chars > B)",
                "rules (injected_rules >= K)",
                "coverage (coverage < C)",
                "combined (budget or rules)",
            ],
            "selection": "argmax net delta on train; tie -> fewer abstentions",
            "statistics": f"paired bootstrap {RESAMPLES} resamples seed {SEED}; exact McNemar",
            "controls": ["always-inject", "never-inject", "oracle-abstain (ceiling)"],
            "dev_reads": 1,
        },
        "corpora": {
            "train": transitions(train),
            "dev": transitions(dev),
        },
        "selected_gate": selected,
        "arms_dev": {
            "always_inject": evaluate(dev, always),
            "never_inject": evaluate(dev, never),
            "oracle_abstain": evaluate(dev, oracle),
            "selected_gate": evaluate(dev, fn),
        },
        "arms_train": {
            "always_inject": evaluate(train, always),
            "never_inject": evaluate(train, never),
            "selected_gate": evaluate(train, fn),
        },
        "separability": {
            "label": "harmed (memory turned a correct answer wrong)",
            "base_rate_train": round(len(harmed_train) / len(train), 4),
            "auc_pack_chars": auc([r["chars"] for r in train], [not r["with_mem"] and r["without_mem"] for r in train]),
            "auc_injected_rules": auc([r["rules"] for r in train], [not r["with_mem"] and r["without_mem"] for r in train]),
            "auc_coverage": auc([r["coverage"] for r in train], [not r["with_mem"] and r["without_mem"] for r in train]),
            "note": "0.5 is chance; a gate built on these features cannot separate harm from help",
        },
        "harm_concentration_train": concentration(train),
        "harm_concentration_dev": concentration(dev),
    }
    destination = OUT
    parser = argparse.ArgumentParser(description="Replay gate policies over recorded BIRD outcomes.")
    parser.add_argument("--out", default=None, help="where to write the report (default: beside this script)")
    arguments = parser.parse_args()
    if arguments.out is not None:
        destination = Path(arguments.out)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
