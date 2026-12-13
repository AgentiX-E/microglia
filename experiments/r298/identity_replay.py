#!/usr/bin/env python3
"""R298: score the two stores the write path produced, under the four rules R294b wrote down.

R297 replayed the rules over *groups of texts* and reported 203 -> 13 admitted on train under the
sentence key and 116 -> 17 under the structural key. That was a re-reading, not a write: nothing was
stored, and the "family" was a dictionary key rather than an item.

R298 changed the write path, so the question changes with it: given the same recordings distilled twice —
once with `identity: 'statement'`, once with `identity: 'family'` — what does each store admit, and does
the admission survive the move from a dictionary to a store? `eval/bin/identity-replay.ts` produces the
two stores; this script joins them to the recorded outcomes and applies the same four rules:

  * at least three independent observations (distinct tasks),
  * a stated premise, read off the wording because the corpus has no signature (R297: `premise_every`
    is 0/116, so `any` is the only reading that admits anything),
  * a positive net on the item's own record (helped > harmed),
  * no schema crossing for an aggregate.

The last rule cannot fire here: an item is written under the scope of the pack that taught it, so its
schema is its cases' schema. It is kept in the code because the artifact of a rule that never fired is
worth more than a comment claiming it would have.

Cost: zero model calls. `--check` re-derives the report and refuses a drift.
"""
from __future__ import annotations

import argparse
import collections
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
OUT = HERE / "identity-replay.json"
STORE = REPO / "eval" / "results" / "r298-identity.json"

sys.path.insert(0, str(REPO / "experiments" / "r297"))
from family_replay import exact_p  # noqa: E402  (one implementation of the test, shared)

PREMISE = re.compile(r"\b(unique|once|one row|at most|per row|duplicat)\b", re.I)
MIN_EVIDENCE = 3


def load_outcomes(name: str) -> dict[str, dict]:
    document = json.loads((REPO / "eval" / "results" / name).read_text())
    out = {}
    for case in document["per_case"]:
        out[case["id"]] = {
            "db": case["dbId"],
            "with_mem": bool(case["correct"]),
            "without_mem": bool(case["withoutMemoryCorrect"]),
        }
    return out


def admit(items: list[dict], outcomes: dict[str, dict]) -> dict[str, dict]:
    """One verdict per item, with the reasons as a list so a reader sees every refusal, not the first."""
    verdicts = {}
    for item in items:
        cases = [case for case in item["caseIds"] if case in outcomes]
        helped = [
            case
            for case in cases
            if outcomes[case]["with_mem"] and not outcomes[case]["without_mem"]
        ]
        harmed = [
            case
            for case in cases
            if not outcomes[case]["with_mem"] and outcomes[case]["without_mem"]
        ]
        reasons = []
        if item["observations"] < MIN_EVIDENCE:
            reasons.append("thin-evidence")
        if not any(PREMISE.search(text) for text in item["variants"]):
            reasons.append("no-premise")
        if len(harmed) >= len(helped):
            reasons.append("net-nonpositive")
        if item["kind"] == "procedure":
            # An aggregate may not migrate across a schema. Every case behind an item was written under
            # the item's own scope, so this can only fire on a store that merged across scopes.
            foreign = [case for case in cases if outcomes[case]["db"] != item["scope"].get("schemaDigest")]
            if foreign:
                reasons.append("schema-crossing")
        verdicts[item["id"]] = {
            "kind": item["kind"],
            "observations": item["observations"],
            "helped": len(helped),
            "harmed": len(harmed),
            "variants": len(item["variants"]),
            "reasons": reasons,
        }
    return verdicts


def score(items: list[dict], outcomes: dict[str, dict], verdicts: dict[str, dict]) -> dict:
    citing: dict[str, list[str]] = collections.defaultdict(list)
    for item in items:
        for case in item["caseIds"]:
            if case in outcomes:
                citing[case].append(item["id"])

    kept, dropped = [], []
    for case in outcomes:
        ids = citing.get(case, [])
        ok = bool(ids)
        for item_id in ids:
            if verdicts[item_id]["reasons"]:
                ok = False
                break
        (kept if ok else dropped).append(case)

    replay_with = {case: outcomes[case]["with_mem"] for case in kept}
    replay_with.update({case: outcomes[case]["without_mem"] for case in dropped})
    helped = sum(
        1 for case, value in replay_with.items() if value and not outcomes[case]["without_mem"]
    )
    harmed = sum(
        1 for case, value in replay_with.items() if not value and outcomes[case]["without_mem"]
    )
    baseline_helped = sum(
        1 for case in outcomes if outcomes[case]["with_mem"] and not outcomes[case]["without_mem"]
    )
    baseline_harmed = sum(
        1 for case in outcomes if not outcomes[case]["with_mem"] and outcomes[case]["without_mem"]
    )
    total = len(outcomes)
    return {
        "n": total,
        "cases_kept": len(kept),
        "cases_dropped": len(dropped),
        "abstain_rate": round(len(dropped) / total, 4) if total else 0.0,
        "replay_helped": helped,
        "replay_harmed": harmed,
        "replay_net_pp": round((helped - harmed) / total * 100, 4) if total else 0.0,
        "baseline_net_pp": round((baseline_helped - baseline_harmed) / total * 100, 4)
        if total
        else 0.0,
        "p_exact": exact_p(helped, harmed),
    }


def arm(items: list[dict], outcomes: dict[str, dict]) -> dict:
    verdicts = admit(items, outcomes)
    clean = [item_id for item_id, verdict in verdicts.items() if not verdict["reasons"]]
    support = collections.Counter(verdict["observations"] for verdict in verdicts.values())
    widths = collections.Counter(verdict["variants"] for verdict in verdicts.values())
    return {
        "items": len(items),
        "admitted": len(clean),
        "admission_rate": round(len(clean) / len(items), 4) if items else 0.0,
        "refused_by_reason": dict(
            sorted(
                collections.Counter(
                    reason for verdict in verdicts.values() for reason in verdict["reasons"]
                ).items()
            )
        ),
        "observations_per_item": {str(size): count for size, count in sorted(support.items())},
        "variants_per_item": {str(size): count for size, count in sorted(widths.items())},
        "policy": score(items, outcomes, verdicts),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Score both identity arms over the recorded folds.")
    parser.add_argument("--out", default=None)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()

    store = json.loads(STORE.read_text())
    report = {
        "schema": "microglia/r298/identity-replay/1",
        "note": (
            "the product write path, scored with R294b's four rules; both arms differ only in identity, "
            "and the guard R298 added (same payload, overlapping wording) is part of both the store and "
            "this reading"
        ),
        "store": STORE.name,
        "folds": {},
    }
    for fold, document in store["folds"].items():
        outcomes = load_outcomes(f"poc-sota-bird-{fold}.json")
        arms = {}
        for name, entry in document["arms"].items():
            # Only the cases this fold sampled: a stride-5 fold scores its own population.
            sample = {case: value for case, value in outcomes.items() if case in {
                c for item in entry["store"] for c in item["caseIds"]
            }}
            arms[name] = {
                "created": entry["created"],
                "merged": entry["merged"],
                "merged_wording": entry["mergedWording"],
                "sampled_cases": len(sample),
                **arm(entry["store"], sample),
            }
        report["folds"][fold] = {
            "n": document["n"],
            "texts": document["texts"],
            "stride": document["stride"],
            "arms": arms,
        }

    destination = Path(args.out) if args.out else OUT
    if args.check:
        committed = json.loads(OUT.read_text())
        if json.dumps(committed, sort_keys=True) != json.dumps(report, sort_keys=True):
            raise SystemExit("identity replay drifted from the committed report")
        print(f"r298: {OUT.name} recomputes to itself")
        return
    destination.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
    for fold, entry in report["folds"].items():
        for name, reading in entry["arms"].items():
            print(
                f"{fold}/{name}: items={reading['items']} admitted={reading['admitted']} "
                f"({reading['admission_rate']:.1%}) abstain={reading['policy']['abstain_rate']:.1%} "
                f"net={reading['policy']['replay_net_pp']:+.2f}pp p={reading['policy']['p_exact']:.4f}"
            )


if __name__ == "__main__":
    main()
