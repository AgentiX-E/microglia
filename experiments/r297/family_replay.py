#!/usr/bin/env python3
"""R297: re-score the recorded folds under the *structural* family key instead of the sentence key.

R294b replayed four admission rules over the folded BIRD recordings and reported 203 families -> 13
admitted (6.4%) on train, 66 -> 7 on dev, with a replay net of +0.09pp / +0.00pp. The rules were not the
problem: the *unit* was. A family id was `namespace|kind|scope|statement`, so 93.6% of the ids carried
2-5 paraphrases of one claim and the train/dev intersection was zero.

This script asks the question R294b could not: what do those same rules say when the unit is the claim
rather than the wording? It recomputes the family of every injected text with the product's structural
key (`distill/family.ts`, mirrored in `family.py` and cross-checked against
`eval/fixtures/family-vectors.json`) and replays the identical rules over it.

It also reproduces the old reading as a regression anchor. If the two readers, the loader and the rule
implementation are all correct, the `packIdList` arm must land on R294b's committed numbers; a drift
there means the harness changed, not the corpus, and the new arm cannot be trusted either.

What the recordings do not carry, and what this script therefore infers:

  * **scope.** A pack records texts and a db id, not the scope each claim was induced under. The scope
    used here is `task=bird.answer, domain=<db>, schemaDigest=<db>`, which is the scope the lane wrote.
  * **kind.** Declared from the text before the outcomes are joined, the same regex R294a used, so the
    stratification is not chosen after seeing the result.
  * **premise.** Free text cannot be evaluated, which is the reason M2 moved the premise into the
    signature. Here it can only be read off the wording, so the report gives both readings - `any`
    variant states a premise (R294b's rule) and `every` variant does - and the difference is the
    sensitivity of the conclusion to a definition this corpus cannot settle.

Cost: zero model calls. The numbers are a re-reading of recordings, not a new run, and the report says
so in its own schema string.
"""
from __future__ import annotations

import argparse
import collections
import json
import re
import sys
from math import comb
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import family  # noqa: E402  (local module, path set above)

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
RESULTS = REPO / "eval" / "results"
OUT = HERE / "family-replay.json"

AGGREGATE = re.compile(r"\b(count|sum|avg|min|max)\b", re.I)
PREMISE = re.compile(r"\b(unique|once|one row|at most|per row|duplicat)\b", re.I)
MIN_EVIDENCE = 3
TASK = "bird.answer"


def load(name: str) -> list[dict]:
    doc = json.loads((RESULTS / name).read_text())
    rows = []
    for case in doc["per_case"]:
        rows.append(
            {
                "id": case["id"],
                "db": case["dbId"],
                "with_mem": bool(case["correct"]),
                "without_mem": bool(case["withoutMemoryCorrect"]),
                "families": list(case.get("packIdList") or []),
                "texts": list(case.get("injected") or []),
            }
        )
    return rows


def family_key_of_text(db: str, text: str) -> str:
    """The structural key for one injected text, under the scope the lane wrote."""
    kind = "strategy" if AGGREGATE.search(text) else "constraint"
    return family.family_key(
        {
            "namespace": "bird",
            "kind": kind,
            "scope": {"task": TASK, "domain": db, "schemaDigest": db},
        }
    )


def structural_families(row: dict) -> list[str]:
    return [family_key_of_text(row["db"], text) for text in row["texts"]]


def group(rows: list[dict], key_of) -> dict[str, dict]:
    """One record per family, built only from the questions that used it."""
    families: dict[str, dict] = {}
    for row in rows:
        keys = key_of(row)
        for key, text in zip(keys, row["texts"]):
            record = families.setdefault(
                key,
                {
                    "questions": set(),
                    "helped": set(),
                    "harmed": set(),
                    "texts": [],
                    "dbs": collections.Counter(),
                    "premise_any": False,
                    "premise_every": True,
                },
            )
            if row["id"] in record["questions"]:
                continue
            record["questions"].add(row["id"])
            record["texts"].append(text)
            record["dbs"][row["db"]] += 1
            has_premise = bool(PREMISE.search(text))
            record["premise_any"] = record["premise_any"] or has_premise
            record["premise_every"] = record["premise_every"] and has_premise
            if row["with_mem"] and not row["without_mem"]:
                record["helped"].add(row["id"])
            if not row["with_mem"] and row["without_mem"]:
                record["harmed"].add(row["id"])
    return families


def admit(families: dict[str, dict], premise_rule: str) -> dict[str, dict]:
    admitted = {}
    for key, record in families.items():
        evidence = len(record["questions"])
        premise = record["premise_any"] if premise_rule == "any" else record["premise_every"]
        helped, harmed = len(record["helped"]), len(record["harmed"])
        reasons = []
        if evidence < MIN_EVIDENCE:
            reasons.append("thin-evidence")
        if not premise:
            reasons.append("no-premise")
        if harmed >= helped:
            reasons.append("net-nonpositive")
        admitted[key] = {
            "kind": "aggregate" if any(AGGREGATE.search(t) for t in record["texts"]) else "declarative",
            "premise": premise,
            "schema": record["dbs"].most_common(1)[0][0],
            "evidence": evidence,
            "helped": helped,
            "harmed": harmed,
            "variants": len(set(record["texts"])),
            "reasons": reasons,
        }
    return admitted


def score(rows: list[dict], key_of, admitted: dict[str, dict]) -> dict:
    kept, dropped = [], []
    for row in rows:
        keys = key_of(row)
        ok = bool(keys)
        for key in keys:
            record = admitted.get(key)
            if record is None or record["reasons"]:
                ok = False
                break
            if record["kind"] == "aggregate" and record["schema"] != row["db"]:
                ok = False
                break
        (kept if ok else dropped).append(row)

    replay = [dict(row, replay_with=row["with_mem"]) for row in kept] + [
        dict(row, replay_with=row["without_mem"]) for row in dropped
    ]
    helped = sum(1 for row in replay if row["replay_with"] and not row["without_mem"])
    harmed = sum(1 for row in replay if not row["replay_with"] and row["without_mem"])
    total = len(replay)
    baseline_helped = sum(1 for row in rows if row["with_mem"] and not row["without_mem"])
    baseline_harmed = sum(1 for row in rows if not row["with_mem"] and row["without_mem"])
    return {
        "n": total,
        "questions_kept": len(kept),
        "questions_dropped": len(dropped),
        "abstain_rate": round(len(dropped) / total, 4) if total else 0.0,
        "replay_helped": helped,
        "replay_harmed": harmed,
        "replay_net_pp": round((helped - harmed) / total * 100, 4) if total else 0.0,
        "baseline_net_pp": round((baseline_helped - baseline_harmed) / total * 100, 4) if total else 0.0,
        "p_exact": exact_p(helped, harmed),
    }


def exact_p(helped: int, harmed: int) -> float:
    discordant = helped + harmed
    if discordant == 0:
        return 1.0
    tail = sum(comb(discordant, i) for i in range(min(helped, harmed) + 1))
    return round(min(1.0, 2 * tail / 2**discordant), 6)


def variants_census(families: dict[str, dict]) -> dict:
    """Counts per family, with integer keys spelled as strings.

    JSON has no integer keys: `json.dumps({2: 1})` writes `"2"`, and reading the file back yields string
    keys that then sort lexicographically. Leaving the keys as integers means the report compares unequal
    to itself after a round trip, so `--check` fails on a file that has not drifted at all.
    """
    sizes = collections.Counter(len(set(record["texts"])) for record in families.values())
    support = collections.Counter(len(record["questions"]) for record in families.values())
    return {
        "variants_per_family": {str(size): count for size, count in sorted(sizes.items())},
        "questions_per_family": {str(size): count for size, count in sorted(support.items())},
        "families_with_more_than_one_wording": sum(1 for r in families.values() if len(set(r["texts"])) > 1),
        "max_questions_per_family": max((len(r["questions"]) for r in families.values()), default=0),
    }


def arm(rows: list[dict], key_of, premise_rule: str) -> dict:
    families = group(rows, key_of)
    admitted = admit(families, premise_rule)
    clean = [key for key, record in admitted.items() if not record["reasons"]]
    return {
        "families": len(families),
        "admitted_families": len(clean),
        "admission_rate": round(len(clean) / len(families), 4) if families else 0.0,
        "refused_by_reason": dict(
            collections.Counter(reason for record in admitted.values() for reason in record["reasons"])
        ),
        "census": variants_census(families),
        "policy": score(rows, key_of, admitted),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Re-score the folded recordings under the structural family key.")
    parser.add_argument("--out", default=None)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()

    disagreements = family.check_vectors()
    if disagreements:
        raise SystemExit("family reader disagrees with the product:\n  " + "\n  ".join(disagreements))

    report = {
        "schema": "microglia/r297/family-replay/1",
        "note": "re-reading of recordings; the in-fold ceiling caveat from r294b applies to both arms",
        "vectors_checked": len(family.load_vectors()),
        "folds": {},
    }
    for name, file in (("train", "poc-sota-bird-train.json"), ("dev", "poc-sota-bird-dev.json")):
        rows = load(file)
        report["folds"][name] = {
            "n": len(rows),
            "sentence_key": arm(rows, lambda row: row["families"], "any"),
            "structural_key": {
                "any": arm(rows, structural_families, "any"),
                "every": arm(rows, structural_families, "every"),
            },
        }

    destination = Path(args.out) if args.out else OUT
    if args.check:
        committed = json.loads(OUT.read_text())
        if json.dumps(committed, sort_keys=True) != json.dumps(report, sort_keys=True):
            raise SystemExit("family replay drifted from the committed report")
        print(f"r297: {OUT.name} recomputes to itself")
        return
    destination.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")

    for fold, data in report["folds"].items():
        old = data["sentence_key"]
        new_any = data["structural_key"]["any"]
        new_every = data["structural_key"]["every"]
        print(f"{fold} (n={data['n']})")
        print(
            f"  sentence key   families {old['families']:>4} admitted {old['admitted_families']:>3} "
            f"({old['admission_rate']:.1%}) abstain {old['policy']['abstain_rate']:.2%} "
            f"net {old['policy']['replay_net_pp']:+.2f}pp p={old['policy']['p_exact']:.3g}"
        )
        print(
            f"  structural any families {new_any['families']:>4} admitted {new_any['admitted_families']:>3} "
            f"({new_any['admission_rate']:.1%}) abstain {new_any['policy']['abstain_rate']:.2%} "
            f"net {new_any['policy']['replay_net_pp']:+.2f}pp p={new_any['policy']['p_exact']:.3g}"
        )
        print(
            f"  structural all families {new_every['families']:>4} admitted {new_every['admitted_families']:>3} "
            f"({new_every['admission_rate']:.1%}) abstain {new_every['policy']['abstain_rate']:.2%} "
            f"net {new_every['policy']['replay_net_pp']:+.2f}pp p={new_every['policy']['p_exact']:.3g}"
        )
        print(f"  refused (sentence)   {old['refused_by_reason']}")
        print(f"  refused (structural) {new_any['refused_by_reason']}")
        print(f"  census   (sentence)   {old['census']}")
        print(f"  census   (structural) {new_any['census']}")


if __name__ == "__main__":
    main()
