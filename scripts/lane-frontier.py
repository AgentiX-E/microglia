#!/usr/bin/env python3
"""Per-leaderboard accuracy against prompt cost, for the two memory lanes (LongMemEval-S, LoCoMo).

Left column of each row: what microglia measured on committed dispatch records (file name printed
beside the point). The x coordinate is the record's own billed token total divided by the questions
it answered -- prompt plus any embedding tokens, the browser bill rather than an estimate -- and the
y coordinate is the lane's own reported metric: the LLM-judge accuracy for LongMemEval-S and the
official token-F1 mean for LoCoMo. The records range from 100-task pairs to full splits; these are
mechanism readings, not leaderboard cells, and the panel says so.

Right column: the published leaderboard numbers for the same lane, marked by product type (open-source
self-hosted vs closed-source cloud) and labelled with the published token cost where the vendor or
the third-party harness reports one; "not disclosed" is written where it is not. Those rows are vendor
or third-party reported and were not re-run here.

Output: docs/benchmarks/lane-frontier.svg, deterministic (no timestamps, no network).
"""

from __future__ import annotations

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import matplotlib.ticker  # noqa: E402
from matplotlib.lines import Line2D  # noqa: E402

INK = "#1b1b1f"
MUTED = "#6b6b76"
OURS = "#a8452e"
OPEN = "#2f6f8f"
CLOUD = "#7a4c9e"
GRID = "#e4e4ea"

# --------------------------------------------------------------------- measured (microglia excerpt)
# Every tuple: (label, prompt tokens per question, metric percent, record file).
LME_MEASURED = [
    ("R390 session unit (n=100)", 316412 / 100, 37.00, "poc-memory-lane-window-session-r390.json"),
    ("R391 full window (n=500)", 1855850 / 500, 77.20, "poc-memory-lane-full-lme-window-r391.json"),
    ("R390 window unit (n=100)", 368388 / 100, 79.00, "poc-memory-lane-window-unit-r390.json"),
    ("R384 full hybrid (n=500, embed CNY 32.66)", (1172125 + 65328683) / 500, 34.00, "poc-memory-lane-full-lme-r384.json"),
    ("R394 full prefilter hybrid (n=500, embed CNY 3.11)", (1864190 + 6216709) / 500, 79.20, "poc-memory-lane-full-lme-window-hybrid-pre32-r394.json"),
    ("R395 full polarity window (n=500)", 1873240 / 500, 80.20, "poc-memory-lane-full-lme-window-polarity-r395.json"),
    ("R407 combined hybrid+polarity (n=500, embed CNY 3.11)", (1881607 + 6216709) / 500, 80.20, "poc-memory-lane-full-lme-window-hybrid-pre32-polarity-r407.json"),
    ("R397 full polarity tail frame (n=500)", 1872443 / 500, 78.80, "poc-memory-lane-full-lme-window-polarity-tail-r397.json"),
]
LOCOMO_MEASURED = [
    ("R392 cross-conv turn (n=100)", 118778 / 100, 53.20, "poc-memory-lane-locomo-crossconv-turn-r392.json"),
    ("R391 turn concise (n=100)", 118941 / 100, 47.27, "poc-memory-lane-locomo-concise-r391.json"),
    ("R392 cross-conv window (n=100)", 458032 / 100, 56.00, "poc-memory-lane-locomo-crossconv-window-r392.json"),
    ("R391 window concise (n=100)", 445445 / 100, 56.50, "poc-memory-lane-locomo-window-concise-r391.json"),
    ("R384 full hybrid (n=1986, embed CNY 0.21)", (2349990 + 410340) / 1986, 45.17, "poc-memory-lane-full-locomo-r384.json"),
    ("R401 premise check (n=1986, +CNY 0.16)", (9098840 + 136879) / 1986, 58.61, "poc-memory-locomo-premise-check-r401.json"),
    ("R404 named-participant rescue (n=1986, +CNY 0.28)", (9098840 + 136879 + 104908) / 1986, 60.83, "poc-memory-locomo-premise-rescue-gate-r404.json"),
]

# --------------------------------------------------------------------- published leaderboards
# (name, metric percent, product type, published token cost note)
LME_PUBLISHED = [
    ("Synap (vendor)", 95.6, "cloud", "tokens not disclosed"),
    ("Mem0 (vendor)", 94.4, "open", "tokens not disclosed"),
    ("cortex self-test, N=500", 93.4, "ours", "independent of this harness"),
    ("Mnemon (reproducible)", 91.7, "open", "<4k token/question"),
    ("MemOS (third-party)", 89.2, "open", "tokens not disclosed"),
]
LOCOMO_PUBLISHED = [
    ("Zep (vendor)", 94.7, "cloud", "tokens not disclosed"),
    ("Agent Zero", 93.6, "open", "tokens not disclosed"),
    ("Mem0 hosted (vendor)", 92.5, "cloud", "~7.0k token/query"),
    ("MemOS (third-party)", 88.83, "open", "tokens not disclosed"),
]

PANELS = [
    ("LongMemEval-S: committed records (judge accuracy; n per label)",
     LME_MEASURED, "upper left", [3000, 4000, 10000, 30000, 100000],
     "LongMemEval-S: published leaderboard (judge accuracy)",
     LME_PUBLISHED),
    ("LoCoMo: committed records (official F1 mean; n per label)",
     LOCOMO_MEASURED, "upper left", [1000, 2000, 4000, 8000, 16000],
     "LoCoMo: published leaderboard (official F1 mean)",
     LOCOMO_PUBLISHED),
]

TYPE_COLOUR = {"ours": OURS, "open": OPEN, "cloud": CLOUD}


def measured_panel(
    ax: plt.Axes,
    title: str,
    points: list[tuple[str, float, float, str]],
    legend_anchor: str,
    xticks: list[int],
) -> None:
    xs = [p[1] for p in points]
    ys = [p[2] for p in points]
    ax.scatter(xs, ys, s=74, color=OURS, marker="*", zorder=4, edgecolor="white", linewidth=0.6)
    listing = []
    for index, (label, x, y, record) in enumerate(points, start=1):
        ax.annotate(str(index), xy=(x, y), xytext=(4, 4), textcoords="offset points", fontsize=6.8, color=INK, zorder=5)
        listing.append(f"{index}  {label} — {x:,.0f} tok/q, {y:.2f}%")
    ax.text(
        0.02 if "left" in legend_anchor else 0.98,
        0.62 if "center" in legend_anchor else (0.02 if "lower" in legend_anchor else 0.98),
        "\n".join(listing),
        transform=ax.transAxes,
        ha="left" if "left" in legend_anchor else "right",
        va="center" if "center" in legend_anchor else ("bottom" if "lower" in legend_anchor else "top"),
        fontsize=6.3,
        color=INK,
        linespacing=1.45,
        bbox={"boxstyle": "round,pad=0.35", "facecolor": "white", "edgecolor": GRID, "alpha": 0.95},
        zorder=6,
    )
    ax.set_xscale("log")
    ax.set_xticks(xticks)
    ax.get_xaxis().set_major_formatter(matplotlib.ticker.ScalarFormatter())
    ax.xaxis.set_minor_formatter(matplotlib.ticker.NullFormatter())
    ax.set_xlabel("billed tokens per question (prompt + embedding, log scale)", fontsize=8.2, color=MUTED)
    ax.set_ylabel("metric (%)", fontsize=8.2, color=MUTED)
    ax.set_title(title, fontsize=9.2, color=INK, loc="left")
    ax.tick_params(labelsize=7.4, colors=MUTED)
    ax.grid(True, color=GRID, linewidth=0.6, zorder=0)
    ax.set_axisbelow(True)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    ax.text(
        0.99,
        0.015,
        "committed dispatch records; mechanism readings, not leaderboard cells",
        transform=ax.transAxes,
        ha="right",
        va="bottom",
        fontsize=6.4,
        color=MUTED,
    )


def published_panel(ax: plt.Axes, title: str, rows: list[tuple[str, float, str, str]]) -> None:
    ordered = list(reversed(rows))
    ys = range(len(ordered))
    labels = []
    for y, (name, value, kind, cost_note) in zip(ys, ordered):
        ax.barh(y, value, height=0.58, color=TYPE_COLOUR[kind], alpha=0.88, zorder=3)
        ax.text(value + 0.6, y, f"{value:.2f}%  {cost_note}", va="center", ha="left", fontsize=6.6, color=INK)
        labels.append(name)
    ax.set_yticks(list(ys))
    ax.set_yticklabels(labels, fontsize=7.4, color=INK)
    ax.set_xlim(0, 128)
    ax.set_xlabel("published metric (%)", fontsize=8.2, color=MUTED)
    ax.set_title(title, fontsize=9.2, color=INK, loc="left")
    ax.tick_params(labelsize=7.4, colors=MUTED)
    ax.grid(True, axis="x", color=GRID, linewidth=0.6, zorder=0)
    ax.set_axisbelow(True)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    ax.text(
        0.99,
        0.02,
        "vendor or third-party reported; not re-run here",
        transform=ax.transAxes,
        ha="right",
        va="bottom",
        fontsize=6.4,
        color=MUTED,
    )


def main() -> None:
    fig, axes = plt.subplots(2, 2, figsize=(13.2, 8.4), gridspec_kw={"width_ratios": [1.25, 1.0]})
    for row, (m_title, m_points, anchor, ticks, p_title, p_rows) in enumerate(PANELS):
        measured_panel(axes[row][0], m_title, m_points, anchor, ticks)
        published_panel(axes[row][1], p_title, p_rows)

    legend = [
        Line2D([0], [0], marker="*", color="none", markerfacecolor=OURS, markersize=11, label="microglia, measured here"),
        Line2D([0], [0], marker="o", color="none", markerfacecolor=OPEN, markersize=8, label="open-source self-hosted, published"),
        Line2D([0], [0], marker="s", color="none", markerfacecolor=CLOUD, markersize=8, label="closed-source cloud, published"),
    ]
    fig.legend(handles=legend, loc="upper center", ncol=3, frameon=False, fontsize=8, bbox_to_anchor=(0.5, 0.995))
    fig.suptitle(
        "Memory lanes: what a committed excerpt measured against what the leaderboards publish",
        fontsize=11.2,
        color=INK,
        y=1.025,
    )
    fig.tight_layout(rect=(0, 0, 1, 0.955))
    fig.savefig("docs/benchmarks/lane-frontier.svg", format="svg", bbox_inches="tight")
    print("wrote docs/benchmarks/lane-frontier.svg")


if __name__ == "__main__":
    main()
