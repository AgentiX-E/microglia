#!/usr/bin/env python3
"""Independent reader for the R273 budgeted memory selection gate.

Deliberately separate from the TypeScript product. It re-derives every field from a fixture's bytes so
that a product/reader disagreement fails the build rather than hiding in a shared helper. It implements
the same domain-independent semantics from arXiv 2611.15600 (MemCredit): select greedily by credit per
marginal token, rescore after every insertion so overlap with an already-selected group lowers a
candidate's credit, treat the budget as a ceiling rather than a quota, and keep semantic relevance out
of the primary score. Credit-per-token is compared by integer cross multiplication, never floats.

No model, no clock, no network, zero cost.

Usage:
    python3 budgeted_selection.py --build --fixture F --manifest M   # derive manifest from fixture
    python3 budgeted_selection.py --check --manifest M               # schema + internal consistency
    python3 budgeted_selection.py --verify --fixture F --manifest M  # re-derive, refuse on drift
    python3 budgeted_selection.py --self-test                        # falsifiable assertions
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

SCHEMA = "microglia/budgeted-selection@1"
TRI_STATES = ("pass", "fail", "unresolved")
VERDICTS = ("admit", "quarantine", "unresolved")
REASONS = ("clean", "no-eligible", "unresolved")
ABLATABLE = ("no-rescore", "blend-relevance", "fill-budget")
QUALITY_MAX = 1000


class Refusal(Exception):
    """A malformed input is refused, never defaulted to a grant."""


def _nonblank(value: Any) -> bool:
    return isinstance(value, str) and value.strip() != ""


def _quality(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= QUALITY_MAX


def _cost(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value > 0


def _validate_item(rec: Any, index: int) -> None:
    if not isinstance(rec, dict):
        raise Refusal(f"items[{index}] must be an object")
    if not _nonblank(rec.get("id")):
        raise Refusal(f"items[{index}].id must be non-blank")
    if not isinstance(rec.get("text"), str):
        raise Refusal(f"items[{index}].text must be a string")
    if not _cost(rec.get("tokenCost")):
        raise Refusal(f"items[{index}].tokenCost must be a positive integer")
    for key in ("creditMilli", "relevanceMilli", "overlapMilli"):
        if not _quality(rec.get(key)):
            raise Refusal(f"items[{index}].{key} must be an integer permille")
    if not _nonblank(rec.get("group")):
        raise Refusal(f"items[{index}].group must be non-blank")
    if rec.get("creditValid") not in TRI_STATES:
        raise Refusal(f"items[{index}].creditValid must be a tri-state")


def _validate_input(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise Refusal("case input must be an object")
    if not _nonblank(raw.get("id")):
        raise Refusal("input.id must be non-blank")
    if not _cost(raw.get("budgetTokens")):
        raise Refusal("input.budgetTokens must be a positive integer")
    if not _quality(raw.get("minCreditPermille")):
        raise Refusal("input.minCreditPermille must be an integer permille")
    if not isinstance(raw.get("items"), list):
        raise Refusal("input.items must be an array")
    for index, rec in enumerate(raw["items"]):
        _validate_item(rec, index)
    ids = [rec["id"] for rec in raw["items"]]
    if len(ids) != len(set(ids)):
        raise Refusal("duplicate item id")
    ablations = raw.get("ablations", [])
    if not isinstance(ablations, list):
        raise Refusal("input.ablations must be an array")
    a_ids: set[str] = set()
    for ab in ablations:
        if not isinstance(ab, dict):
            raise Refusal("every ablation must be an object")
        if not _nonblank(ab.get("id")):
            raise Refusal("ablation id must be non-blank")
        if ab["id"] in a_ids:
            raise Refusal(f"duplicate ablation id '{ab['id']}'")
        a_ids.add(ab["id"])
        if ab.get("remove") not in ABLATABLE:
            raise Refusal("ablation names a target that cannot be removed")
    return raw


def _effective_credit(item: dict[str, Any], selected: list[dict[str, Any]], options: dict[str, Any]) -> int:
    credit = (
        (item["creditMilli"] + item["relevanceMilli"]) // 2
        if options["blend"]
        else item["creditMilli"]
    )
    if options["rescore"] and any(entry["group"] == item["group"] for entry in selected):
        credit = max(0, credit - item["overlapMilli"])
    return credit


def _outranks(a: dict[str, Any], b: dict[str, Any]) -> bool:
    left = a["eff"] * b["cost"]
    right = b["eff"] * a["cost"]
    if left != right:
        return left > right
    return a["id"] < b["id"]


def _run_selection(items: list[dict[str, Any]], budget: int, options: dict[str, Any]) -> dict[str, Any]:
    pending = [
        dict(rec) for rec in items if rec["creditValid"] == "pass"
    ]
    selected: list[dict[str, Any]] = []
    selections: list[dict[str, Any]] = []
    spent = 0
    while pending:
        best: dict[str, Any] | None = None
        for candidate in pending:
            eff = _effective_credit(candidate, selected, options)
            if eff <= options["threshold"]:
                continue
            if spent + candidate["tokenCost"] > budget:
                continue
            proposal = {"id": candidate["id"], "eff": eff, "cost": candidate["tokenCost"]}
            if best is None or _outranks(proposal, best):
                best = {"item": candidate, "eff": eff, "id": candidate["id"], "cost": candidate["tokenCost"]}
        if best is None:
            break
        selected.append(best["item"])
        spent += best["item"]["tokenCost"]
        selections.append({
            "id": best["item"]["id"],
            "effCreditMilli": best["eff"],
            "tokenCost": best["item"]["tokenCost"],
            "spentAfter": spent,
        })
        pending = [rec for rec in pending if rec["id"] != best["item"]["id"]]
    return {
        "selectedIds": [rec["id"] for rec in selected],
        "selections": selections,
        "spentTokens": spent,
    }


def read(raw_input: dict[str, Any]) -> dict[str, Any]:
    """Re-derive the full gate reading from one case input; refuse malformed input."""
    data = _validate_input(raw_input)
    unresolved_ids = [rec["id"] for rec in data["items"] if rec["creditValid"] == "unresolved"]
    main_options = {"rescore": True, "blend": False, "threshold": data["minCreditPermille"]}
    main = _run_selection(data["items"], data["budgetTokens"], main_options)

    if unresolved_ids:
        verdict, reason = "unresolved", "unresolved"
        selected_ids: list[str] = []
        selections: list[dict[str, Any]] = []
        spent = 0
    elif not data["items"]:
        verdict, reason = "admit", "clean"
        selected_ids, selections, spent = [], [], 0
    else:
        verdict = "admit" if main["selectedIds"] else "quarantine"
        reason = "clean" if main["selectedIds"] else "no-eligible"
        selected_ids, selections, spent = main["selectedIds"], main["selections"], main["spentTokens"]

    selected_set = set(selected_ids)
    flagged_ids = [rec["id"] for rec in data["items"] if rec["id"] not in selected_set]

    ablations: list[dict[str, Any]] = []
    for ab in data.get("ablations", []):
        if ab["remove"] == "no-rescore":
            options = {**main_options, "rescore": False}
        elif ab["remove"] == "blend-relevance":
            options = {**main_options, "blend": True}
        else:
            options = {**main_options, "threshold": 0}
        after = _run_selection(data["items"], data["budgetTokens"], options)
        ablations.append({
            "id": ab["id"],
            "remove": ab["remove"],
            "beforeSelectedIds": selected_ids,
            "afterSelectedIds": after["selectedIds"],
            "beforeSpentTokens": spent,
            "afterSpentTokens": after["spentTokens"],
            "changed": after["selectedIds"] != selected_ids or after["spentTokens"] != spent,
        })

    return {
        "id": data["id"],
        "verdict": verdict,
        "reason": reason,
        "selectedIds": selected_ids,
        "flaggedIds": flagged_ids,
        "unresolvedIds": unresolved_ids,
        "selections": selections,
        "spentTokens": spent,
        "budgetTokens": data["budgetTokens"],
        "minCreditPermille": data["minCreditPermille"],
        "candidates": len(data["items"]),
        "relevanceIgnored": True,
        "ablations": ablations,
    }


def build(fixture: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(fixture, dict) or fixture.get("schema") != SCHEMA:
        raise Refusal("fixture schema mismatch")
    cases = fixture.get("cases")
    if not isinstance(cases, list):
        raise Refusal("fixture.cases must be an array")
    ids: set[str] = set()
    built: list[dict[str, Any]] = []
    for case in cases:
        if not isinstance(case, dict):
            raise Refusal("every case must be an object")
        cid = case.get("id")
        if not _nonblank(cid) or cid in ids:
            raise Refusal("duplicate or blank case id")
        ids.add(cid)
        built.append({"id": cid, "input": case.get("input"), "expected": read(case.get("input"))})
    return {"schema": SCHEMA, "fixtureSchema": SCHEMA, "cases": built}


def _load(path: str) -> dict[str, Any]:
    p = Path(path)
    if not p.is_file():
        raise Refusal(f"missing file: {path}")
    return json.loads(p.read_text(encoding="utf-8"))


def self_test() -> int:
    assertions = 0

    # Credit-per-token integer comparison: 690/6 beats 700/7.
    items = [
        {"id": "A", "text": "a", "tokenCost": 7, "creditMilli": 700, "relevanceMilli": 0,
         "overlapMilli": 0, "group": "a", "creditValid": "pass"},
        {"id": "B", "text": "b", "tokenCost": 6, "creditMilli": 690, "relevanceMilli": 0,
         "overlapMilli": 0, "group": "b", "creditValid": "pass"},
    ]
    reading = read({"id": "c", "budgetTokens": 100, "minCreditPermille": 0, "items": items})
    assert reading["selectedIds"] == ["B", "A"]
    assertions += 1

    # Budget is a ceiling, not a quota.
    reading = read({"id": "c", "budgetTokens": 6, "minCreditPermille": 0, "items": [
        {"id": "A", "text": "a", "tokenCost": 6, "creditMilli": 900, "relevanceMilli": 0,
         "overlapMilli": 0, "group": "a", "creditValid": "pass"},
        {"id": "B", "text": "b", "tokenCost": 5, "creditMilli": 800, "relevanceMilli": 0,
         "overlapMilli": 0, "group": "b", "creditValid": "pass"},
        {"id": "C", "text": "c", "tokenCost": 1, "creditMilli": 100, "relevanceMilli": 0,
         "overlapMilli": 0, "group": "c", "creditValid": "pass"},
    ]})
    assert reading["selectedIds"] == ["B", "C"] and reading["spentTokens"] == 6
    assertions += 1

    # Rescore: same-group overlap lowers the second credit.
    reading = read({"id": "c", "budgetTokens": 100, "minCreditPermille": 0, "items": [
        {"id": "A", "text": "a", "tokenCost": 1, "creditMilli": 800, "relevanceMilli": 0,
         "overlapMilli": 500, "group": "g", "creditValid": "pass"},
        {"id": "B", "text": "b", "tokenCost": 1, "creditMilli": 700, "relevanceMilli": 0,
         "overlapMilli": 500, "group": "g", "creditValid": "pass"},
    ]})
    assert reading["selections"][1]["effCreditMilli"] == 200
    assertions += 1

    # Unresolved fails closed; fail isolates one item.
    resolvable = {"id": "A", "text": "a", "tokenCost": 1, "creditMilli": 900, "relevanceMilli": 0,
                  "overlapMilli": 0, "group": "a", "creditValid": "pass"}
    unresolved = {**resolvable, "id": "B", "creditValid": "unresolved"}
    reading = read({"id": "c", "budgetTokens": 10, "minCreditPermille": 0,
                    "items": [resolvable, unresolved]})
    assert reading["verdict"] == "unresolved" and reading["selectedIds"] == []
    assertions += 1
    failed = {**resolvable, "id": "B", "creditValid": "fail"}
    reading = read({"id": "c", "budgetTokens": 10, "minCreditPermille": 0,
                    "items": [resolvable, failed]})
    assert reading["verdict"] == "admit" and reading["flaggedIds"] == ["B"]
    assertions += 1

    # Blend-relevance ablation flips the winner (the -5.97pp trap).
    reading = read({"id": "c", "budgetTokens": 1, "minCreditPermille": 0, "items": [
        {"id": "A", "text": "a", "tokenCost": 1, "creditMilli": 900, "relevanceMilli": 0,
         "overlapMilli": 0, "group": "a", "creditValid": "pass"},
        {"id": "B", "text": "b", "tokenCost": 1, "creditMilli": 100, "relevanceMilli": 1000,
         "overlapMilli": 0, "group": "b", "creditValid": "pass"},
    ], "ablations": [{"id": "ab", "remove": "blend-relevance"}]})
    assert reading["selectedIds"] == ["A"]
    assert reading["ablations"][0]["afterSelectedIds"] == ["B"]
    assertions += 1

    # Empty set is admitted without manufacturing a suppression (byte-identical contract).
    empty = read({"id": "c", "budgetTokens": 10, "minCreditPermille": 0, "items": []})
    assert empty["verdict"] == "admit" and empty["selectedIds"] == [] and empty["flaggedIds"] == []
    assertions += 1

    # Guard refusals - every malformed shape must be refused, never defaulted.
    bad_inputs = (
        {"id": "c", "budgetTokens": 0, "minCreditPermille": 0, "items": []},
        {"id": "c", "budgetTokens": 1.5, "minCreditPermille": 0, "items": []},
        {"id": "c", "budgetTokens": 10, "minCreditPermille": 1001, "items": []},
        {"id": "c", "budgetTokens": 10, "minCreditPermille": -1, "items": []},
        {"id": "  ", "budgetTokens": 10, "minCreditPermille": 0, "items": []},
        {"id": "c", "budgetTokens": 10, "minCreditPermille": 0, "items": [42]},
        {"id": "c", "budgetTokens": 10, "minCreditPermille": 0, "items": [{**resolvable, "id": "  "}]},
        {"id": "c", "budgetTokens": 10, "minCreditPermille": 0, "items": [{**resolvable, "text": 7}]},
        {"id": "c", "budgetTokens": 10, "minCreditPermille": 0, "items": [{**resolvable, "tokenCost": 0}]},
        {"id": "c", "budgetTokens": 10, "minCreditPermille": 0, "items": [{**resolvable, "creditMilli": 1001}]},
        {"id": "c", "budgetTokens": 10, "minCreditPermille": 0, "items": [{**resolvable, "relevanceMilli": -1}]},
        {"id": "c", "budgetTokens": 10, "minCreditPermille": 0, "items": [{**resolvable, "group": "  "}]},
        {"id": "c", "budgetTokens": 10, "minCreditPermille": 0, "items": [{**resolvable, "creditValid": "yes"}]},
        {"id": "c", "budgetTokens": 10, "minCreditPermille": 0, "items": [resolvable, resolvable]},
        {"id": "c", "budgetTokens": 10, "minCreditPermille": 0, "items": [], "ablations": 7},
        {"id": "c", "budgetTokens": 10, "minCreditPermille": 0, "items": [], "ablations": [42]},
        {"id": "c", "budgetTokens": 10, "minCreditPermille": 0, "items": [], "ablations": [{"id": "  ", "remove": "no-rescore"}]},
        {"id": "c", "budgetTokens": 10, "minCreditPermille": 0, "items": [], "ablations": [{"id": "x", "remove": "no-rescore"}, {"id": "x", "remove": "fill-budget"}]},
        {"id": "c", "budgetTokens": 10, "minCreditPermille": 0, "items": [], "ablations": [{"id": "x", "remove": "magic"}]},
    )
    for bad in bad_inputs:
        try:
            read(bad)
        except Refusal:
            assertions += 1
        else:
            raise AssertionError(f"expected refusal for {bad}")
    try:
        read(42)
    except Refusal:
        assertions += 1
    else:
        raise AssertionError("expected refusal for a non-object input")
    try:
        read({"id": "c", "budgetTokens": 10, "minCreditPermille": 0})
    except Refusal:
        assertions += 1
    else:
        raise AssertionError("expected refusal for a missing items array")

    fixture = {"schema": SCHEMA, "cases": [
        {"id": "pick", "input": {"id": "c", "budgetTokens": 100, "minCreditPermille": 0,
                                 "items": items}},
        {"id": "unres", "input": {"id": "c", "budgetTokens": 10, "minCreditPermille": 0,
                                  "items": [resolvable, unresolved]}},
    ]}
    manifest = build(fixture)
    assert [c["expected"]["verdict"] for c in manifest["cases"]] == ["admit", "unresolved"]
    assertions += 1

    import tempfile
    with tempfile.TemporaryDirectory() as tmp:
        fx = Path(tmp) / "fixture.json"
        mf = Path(tmp) / "manifest.json"
        fx.write_text(json.dumps(fixture, ensure_ascii=False), encoding="utf-8")
        assert main(["--build", "--fixture", str(fx), "--manifest", str(mf)]) == 0
        assertions += 1
        assert main(["--check", "--manifest", str(mf)]) == 0
        assertions += 1
        assert main(["--verify", "--fixture", str(fx), "--manifest", str(mf)]) == 0
        assertions += 1
        assert main([]) == 0
        assertions += 1
        drifted = json.loads(mf.read_text(encoding="utf-8"))
        drifted["cases"][0]["expected"]["verdict"] = "reject"
        mf.write_text(json.dumps(drifted, ensure_ascii=False), encoding="utf-8")
        assert main(["--verify", "--fixture", str(fx), "--manifest", str(mf)]) == 2
        assertions += 1
        for mutate in (
            lambda d: d.update(schema="wrong"),
            lambda d: d["cases"].__setitem__(1, dict(d["cases"][0])),
            lambda d: d["cases"][0]["expected"].__setitem__("verdict", "???"),
            lambda d: d["cases"][0]["expected"].__setitem__("reason", "???"),
        ):
            fresh = build(fixture)
            mutate(fresh)
            mf.write_text(json.dumps(fresh, ensure_ascii=False), encoding="utf-8")
            assert main(["--check", "--manifest", str(mf)]) == 2
            assertions += 1
        # build() refusals: wrong schema, cases not a list, case not an object, duplicate/blank case id.
        for bad_fixture in (
            {"schema": "wrong", "cases": []},
            {"schema": SCHEMA, "cases": 7},
            {"schema": SCHEMA, "cases": [42]},
            {"schema": SCHEMA, "cases": [{"id": "x", "input": {"id": "c", "budgetTokens": 1, "minCreditPermille": 0, "items": []}},
                                         {"id": "x", "input": {"id": "c", "budgetTokens": 1, "minCreditPermille": 0, "items": []}}]},
            {"schema": SCHEMA, "cases": [{"id": "  ", "input": {"id": "c", "budgetTokens": 1, "minCreditPermille": 0, "items": []}}]},
        ):
            try:
                build(bad_fixture)
            except Refusal:
                assertions += 1
            else:
                raise AssertionError(f"expected refusal for fixture {bad_fixture}")
        assert main(["--check", "--manifest", str(Path(tmp) / "missing.json")]) == 2
        assertions += 1

    print(f"self-test: ok ({assertions} assertions)")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", action="store_true")
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--verify", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--fixture")
    parser.add_argument("--manifest")
    args = parser.parse_args(argv)

    if args.self_test:
        return self_test()

    try:
        if args.build:
            manifest = build(_load(args.fixture))
            Path(args.manifest).write_text(
                json.dumps(manifest, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
            print(f"wrote {args.manifest}")
            return 0
        if args.check:
            manifest = _load(args.manifest)
            if manifest.get("schema") != SCHEMA or manifest.get("fixtureSchema") != SCHEMA:
                raise Refusal("manifest schema mismatch")
            ids = [c.get("id") for c in manifest["cases"]]
            if len(ids) != len(set(ids)):
                raise Refusal("duplicate case id in manifest")
            for case in manifest["cases"]:
                if case["expected"]["verdict"] not in VERDICTS:
                    raise Refusal("unknown verdict in manifest")
                if case["expected"]["reason"] not in REASONS:
                    raise Refusal("unknown reason in manifest")
            print(f"check: ok ({len(ids)} cases)")
            return 0
        if args.verify:
            fixture = _load(args.fixture)
            manifest = _load(args.manifest)
            derived = build(fixture)
            if derived != manifest:
                raise Refusal("manifest drift: re-derived reading differs from the committed manifest")
            print(f"verify: ok ({len(manifest['cases'])} cases)")
            return 0
        parser.print_help()
        return 0
    except Refusal as exc:
        print(f"REFUSED: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
