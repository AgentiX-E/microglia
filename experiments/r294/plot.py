#!/usr/bin/env python3
"""Figure for R294: the composition of the memory, not its dose.

Left panel  — net gain of the four strata (aggregate x premise) on train and dev, with
              paired-bootstrap 95% intervals over questions.
Right panel — what the corpus actually contains: the injection-count distribution, and the
              family reach across the two folds.
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
OUT = Path(os.environ.get("MICROGLIA_DOCS", HERE.parents[2] / "microglia-docs")) / "figures"
OUT.mkdir(parents=True, exist_ok=True)

AGG = re.compile(r"\b(count|sum|avg|min|max)\b", re.I)
PRE = re.compile(r"\b(unique|once|one row|at most|per row|duplicat)\b", re.I)
SEED = 7
RESAMPLES = 10_000


def load(name: str) -> list[dict]:
    doc = json.loads((REPO / "eval" / "results" / name).read_text())
    return [
        {
            "with_mem": bool(c["correct"]),
            "without_mem": bool(c["withoutMemoryCorrect"]),
            "texts": list(c.get("injected") or []),
        }
        for c in doc["per_case"]
    ]


def strata(rows: list[dict]) -> dict[str, list[float]]:
    out = {k: [] for k in ("agg_premise", "agg_plain", "plain_premise", "plain_plain")}
    for r in rows:
        agg = any(AGG.search(t) for t in r["texts"])
        pre = any(PRE.search(t) for t in r["texts"])
        key = ("agg_" if agg else "plain_") + ("premise" if pre else "plain")
        out[key].append(1.0 if r["with_mem"] and not r["without_mem"] else -1.0 if r["without_mem"] and not r["with_mem"] else 0.0)
    return out


def boot(deltas: list[float]) -> tuple[float, float, float]:
    if not deltas:
        return 0.0, 0.0, 0.0
    arr = np.asarray(deltas) * 100
    rng = np.random.default_rng(SEED)
    idx = rng.integers(0, len(arr), size=(RESAMPLES, len(arr)))
    means = arr[idx].mean(axis=1)
    return float(arr.mean()), float(np.percentile(means, 2.5)), float(np.percentile(means, 97.5))


def main() -> None:
    train_rows = load("poc-sota-bird-train.json")
    train = strata(train_rows)
    dev = strata(load("poc-sota-bird-dev.json"))

    labels = ["aggregate\n+ premise", "aggregate\nno premise", "non-aggregate\n+ premise", "non-aggregate\nno premise"]
    keys = ["agg_premise", "agg_plain", "plain_premise", "plain_plain"]

    fig, (ax, bx) = plt.subplots(1, 2, figsize=(12.6, 5.2), gridspec_kw={"width_ratios": [1.65, 1]})

    x = np.arange(len(keys))
    width = 0.36
    for offset, data, name, color in (
        (-width / 2, train, "train (7,000)", "#8a8f98"),
        (width / 2, dev, "dev (1,534)", "#1f6feb"),
    ):
        means, lows, highs, ns = [], [], [], []
        for k in keys:
            m, lo, hi = boot(data[k])
            means.append(m)
            lows.append(m - lo)
            highs.append(hi - m)
            ns.append(len(data[k]))
        ax.bar(x + offset, means, width, label=name, color=color, alpha=0.92)
        ax.errorbar(x + offset, means, yerr=[lows, highs], fmt="none", ecolor="#111", elinewidth=1.1, capsize=3)
        for xi, m, n in zip(x + offset, means, ns):
            ax.annotate(f"n={n}", (xi, 0), ha="center", va="bottom" if m >= 0 else "top",
                        fontsize=7.5, color="#111", xytext=(0, 3 if m >= 0 else -3), textcoords="offset points",
                        bbox=dict(boxstyle="round,pad=0.12", facecolor="white", edgecolor="none", alpha=0.72))

    ax.axhline(0, color="#222", linewidth=1)
    ax.set_xticks(x)
    ax.set_xticklabels(labels, fontsize=9)
    ax.set_ylabel("net gain over memory-off (percentage points)")
    ax.set_title("Only non-aggregate memories that state a premise read positive on both folds", fontsize=11)
    ax.legend(frameon=False, fontsize=9, loc="lower left")
    ax.grid(axis="y", alpha=0.25)
    for spine in ("top", "right"):
        ax.spines[spine].set_visible(False)

    doses = {"1": 0, "2": 0, "3": 0}
    for r in train_rows:
        k = str(len(r["texts"]))
        doses[k] = doses.get(k, 0) + 1
    total = sum(doses.values())
    bx.bar(list(doses), [v / total * 100 for v in doses.values()], color="#1f6feb", alpha=0.9)
    for i, (k, v) in enumerate(doses.items()):
        bx.annotate(f"{v/total*100:.1f}%", (i, v / total * 100), ha="center", va="bottom", fontsize=9)
    bx.set_xlabel("memories injected per question")
    bx.set_ylabel("share of train questions (%)")
    bx.set_ylim(0, 105)
    bx.set_title("There is no dose to respond to:\n99.9% of questions receive exactly two", fontsize=11)
    bx.grid(axis="y", alpha=0.25)
    for spine in ("top", "right"):
        bx.spines[spine].set_visible(False)

    fig.tight_layout()
    target = OUT / "r294-memory-composition.png"
    fig.savefig(target, dpi=170)
    print(f"wrote {target}")


if __name__ == "__main__":
    main()
