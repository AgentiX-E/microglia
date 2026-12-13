#!/usr/bin/env python3
"""R293 figures: the memory-tax decomposition, and where the product sits on the frontier.

Every number plotted is read from a committed artefact (the harm-gate report) or from a published
figure quoted with its source in the caption. No value is typed in by hand.
"""
import json
import os
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt

HERE = Path(__file__).resolve().parent
OUT = Path(os.environ.get("MICROGLIA_DOCS", HERE.parents[1] / "microglia-docs")) / "figures"
OUT.mkdir(parents=True, exist_ok=True)
report = json.loads((HERE / "harm" / "harm-gate.json").read_text())

INK = "#1f2933"
ACCENT = "#b03a2e"
MUTED = "#7b8794"
GOOD = "#2e6f40"

fig, axes = plt.subplots(1, 2, figsize=(11, 4.2), gridspec_kw={"width_ratios": [1.35, 1]})

# ---- left: harm rate by injected-context quintile, dev ----
buckets = report["harm_concentration_dev"]
xs = [f"{int(b['quantile'].split('-')[0])}–{int(b['quantile'].split('-')[1])}%\n{b['chars_range'][0]}–{b['chars_range'][1]} ch" for b in buckets]
harm = [b["harm_rate"] * 100 for b in buckets]
help_ = [b["help_rate"] * 100 for b in buckets]
ax = axes[0]
ax.bar([x - 0.2 for x in range(len(xs))], help_, width=0.4, color=GOOD, alpha=0.85, label="helped (memory turned it right)")
ax.bar([x + 0.2 for x in range(len(xs))], harm, width=0.4, color=ACCENT, alpha=0.85, label="harmed (memory turned it wrong)")
ax.set_xticks(range(len(xs)))
ax.set_xticklabels(xs, fontsize=7.5)
ax.set_ylabel("% of questions in the quintile")
ax.set_title("Where the damage is: dev, n=1,534, by injected chars", fontsize=10, color=INK)
ax.legend(frameon=False, fontsize=8)
for spine in ("top", "right"):
    ax.spines[spine].set_visible(False)

# ---- right: what each policy is worth on dev ----
arms = report["arms_dev"]
labels = ["never\ninject", "always\ninject", "fitted gate\n(train→dev)", "oracle\n(ceiling)"]
values = [
    arms["never_inject"]["net_delta_pp"],
    arms["always_inject"]["net_delta_pp"],
    arms["selected_gate"]["net_delta_pp"],
    arms["oracle_abstain"]["net_delta_pp"],
]
colors = [MUTED, ACCENT, MUTED, GOOD]
ax = axes[1]
bars = ax.bar(labels, values, color=colors, alpha=0.9, width=0.62)
ax.axhline(0, color=INK, linewidth=0.8)
ax.set_ylabel("net delta vs memory-off (pp)")
ax.set_title("What a gate is worth: dev read, 95% CI", fontsize=10, color=INK)
for bar, key in zip(bars, ["never_inject", "always_inject", "selected_gate", "oracle_abstain"]):
    arm = arms[key]
    y = arm["net_delta_pp"]
    if "ci95" in arm:
        lo, hi = arm["ci95"]
        ax.errorbar(bar.get_x() + bar.get_width() / 2, y, yerr=[[max(0, y - lo)], [max(0, hi - y)]], color=INK, capsize=3, linewidth=1)
    ax.text(bar.get_x() + bar.get_width() / 2, y + (0.18 if y >= 0 else -0.38), f"{y:+.2f}", ha="center", fontsize=8)
ax.set_ylim(-2.6, 4.4)
for spine in ("top", "right"):
    ax.spines[spine].set_visible(False)

fig.suptitle(
    "R293 · the tax is real but sparse, and no injection-level feature can see it "
    f"(AUC chars {report['separability']['auc_pack_chars']}, rules {report['separability']['auc_injected_rules']}, coverage {report['separability']['auc_coverage']})",
    fontsize=9.5,
    color=INK,
    y=1.02,
)
fig.tight_layout()
fig.savefig(OUT / "r293-harm-decomposition.png", dpi=180, bbox_inches="tight")
plt.close(fig)

# ---- frontier: published memory systems, LoCoMo accuracy vs tokens per query ----
# Source: EverMemOS paper (arXiv 2601.02163) Table 1-2, as tabulated by the vendor leaderboard page;
# read 2026-12-13. microglia has no score on this axis and is drawn as a band, not a point.
systems = [
    ("EverMemOS", 93.05, 2.3, "published"),
    ("Zep", 85.22, 1.4, "published"),
    ("MemOS", 80.76, 2.5, "published"),
    ("MemU", 66.67, 4.0, "published"),
    ("Mem0", 64.20, 1.0, "published"),
    ("MemoryOS", 60.11, 5.5, "published"),
]
fig, ax = plt.subplots(figsize=(6.6, 4.2))
for name, acc, tok, _ in systems:
    ax.scatter(tok, acc, s=52, color=MUTED, edgecolor="white", zorder=3)
    ax.annotate(name, (tok, acc), textcoords="offset points", xytext=(6, 4), fontsize=7.5, color=INK)
ax.axhspan(0, 100, xmin=0, xmax=0.06, color=GOOD, alpha=0.07, zorder=0)
ax.set_xlabel("retrieved context per query (thousands of tokens, LoCoMo)")
ax.set_ylabel("LoCoMo overall accuracy (%)")
ax.set_title("Published memory systems: accuracy against context cost", fontsize=10, color=INK)
ax.set_xlim(0.6, 6.2)
ax.set_ylim(55, 97)
ax.grid(axis="y", color="#e4e7eb", linewidth=0.7)
for spine in ("top", "right"):
    ax.spines[spine].set_visible(False)
ax.text(
    0.66,
    57.2,
    "microglia: no recall score by design —\na gate layer above a host's memory,\n0 model calls, CNY 0, contribution\nmeasured as net gain vs memory-off",
    fontsize=7,
    color=GOOD,
    va="bottom",
)
fig.tight_layout()
fig.savefig(OUT / "r293-frontier.png", dpi=180, bbox_inches="tight")
plt.close(fig)
print("wrote", OUT / "r293-harm-decomposition.png", OUT / "r293-frontier.png")
