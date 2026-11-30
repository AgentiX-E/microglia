#!/usr/bin/env python3
"""Independent reader for the R272 counterfactual marginal utility gate.

Deliberately separate from the TypeScript product. It re-derives every field from a fixture's bytes so
that a product/reader disagreement fails the build rather than hiding in a shared helper. It implements
the same domain-independent semantics from arXiv 2611.15600 (MemCredit) and 2605.06527 (STALE): each
candidate carries two integer decision-quality readings (with / without) and two released-metadata
guards (`paired`, `state`); the signed permille delta classifies beneficial / neutral / detrimental /
unresolved, only detrimental memories are quarantined, and each guard's contribution is measurable by
ablation. Item text is echoed but never consulted.

No model, no clock, no network, zero cost.

Usage:
    python3 counterfactual_utility.py --build --fixture F --manifest M   # derive manifest from fixture
    python3 counterfactual_utility.py --check --manifest M               # schema + internal consistency
    python3 counterfactual_utility.py --verify --fixture F --manifest M  # re-derive, refuse on drift
    python3 counterfactual_utility.py --self-test                        # falsifiable assertions
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

SCHEMA = "microglia/counterfactual-utility@1"
TRI_STATES = ("pass", "fail", "unresolved")
STATUSES = ("beneficial", "neutral", "detrimental", "unresolved")
VERDICTS = ("admit", "quarantine", "unresolved")
REASONS = ("clean", "detrimental", "unresolved")
GUARDS = ("paired", "state")
ABLATABLE = ("paired", "state")
QUALITY_MAX = 1000


class Refusal(Exception):
    """A malformed input is refused, never defaulted to a grant."""


def _nonblank(value: Any) -> bool:
    return isinstance(value, str) and value.strip() != ""


def _quality(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= QUALITY_MAX


def _validate_item(rec: Any, index: int) -> None:
    if not isinstance(rec, dict):
        raise Refusal(f"items[{index}] must be an object")
    if not _nonblank(rec.get("id")):
        raise Refusal(f"items[{index}].id must be non-blank")
    if not isinstance(rec.get("text"), str):
        raise Refusal(f"items[{index}].text must be a string")
    for guard in GUARDS:
        if rec.get(guard) not in TRI_STATES:
            raise Refusal(f"items[{index}].{guard} must be a tri-state")
    if not _quality(rec.get("withQuality")):
        raise Refusal(f"items[{index}].withQuality must be an integer permille in [0, {QUALITY_MAX}]")
    if not _quality(rec.get("withoutQuality")):
        raise Refusal(f"items[{index}].withoutQuality must be an integer permille in [0, {QUALITY_MAX}]")


def _status_of(rec: dict[str, Any], disabled: set[str]) -> dict[str, Any]:
    failed = [g for g in GUARDS if g not in disabled and rec[g] == "fail"]
    unresolved = [g for g in GUARDS if g not in disabled and rec[g] == "unresolved"]
    if failed or unresolved:
        return {"status": "unresolved", "deltaMilli": 0, "failedGuards": failed, "unresolvedGuards": unresolved}
    delta = rec["withQuality"] - rec["withoutQuality"]
    status = "beneficial" if delta > 0 else ("detrimental" if delta < 0 else "neutral")
    return {"status": status, "deltaMilli": delta, "failedGuards": failed, "unresolvedGuards": unresolved}


def _decide(statuses: list[str]) -> tuple[str, str]:
    if "detrimental" in statuses:
        return "quarantine", "detrimental"
    if "unresolved" in statuses:
        return "unresolved", "unresolved"
    return "admit", "clean"


def _permille(part: int, total: int) -> int:
    return 0 if total == 0 else (1000 * part) // total


def _aggregate(statuses: list[dict[str, Any]]) -> dict[str, Any]:
    total = len(statuses)
    counts = {s: 0 for s in STATUSES}
    net = resolved = 0
    for entry in statuses:
        counts[entry["status"]] += 1
        if entry["status"] != "unresolved":
            net += entry["deltaMilli"]
            resolved += 1
    return {
        "rates": {
            "beneficialPermille": _permille(counts["beneficial"], total),
            "neutralPermille": _permille(counts["neutral"], total),
            "detrimentalPermille": _permille(counts["detrimental"], total),
            "unresolvedPermille": _permille(counts["unresolved"], total),
        },
        "netUtilityMilli": net,
        "meanUtilityMilli": 0 if resolved == 0 else net // resolved,
    }


def reading_of(inp: dict[str, Any]) -> dict[str, Any]:
    """Derive the full reading from one fixture input. Refuse malformed data."""
    if not _nonblank(inp.get("id")):
        raise Refusal("counterfactual utility id must be non-blank")
    items = inp.get("items")
    if not isinstance(items, list):
        raise Refusal("items must be an array")
    for index, rec in enumerate(items):
        _validate_item(rec, index)

    ablations = inp.get("ablations", [])
    if not isinstance(ablations, list):
        raise Refusal("ablations must be an array")
    seen: set[str] = set()
    for ablation in ablations:
        if not isinstance(ablation, dict):
            raise Refusal("every ablation must be an object")
        if not _nonblank(ablation.get("id")):
            raise Refusal("ablation id must be non-blank")
        if ablation["id"] in seen:
            raise Refusal(f"duplicate ablation id '{ablation['id']}'")
        seen.add(ablation["id"])
        if ablation.get("removedGuard") not in ABLATABLE:
            raise Refusal(f"ablation '{ablation['id']}' names a non-removable guard")

    classified = [_status_of(rec, set()) for rec in items]
    statuses = [{"id": rec["id"], **st} for rec, st in zip(items, classified)]
    verdict, reason = _decide([st["status"] for st in classified])

    beneficial_ids = [st["id"] for st in statuses if st["status"] == "beneficial"]
    neutral_ids = [st["id"] for st in statuses if st["status"] == "neutral"]
    detrimental_ids = [st["id"] for st in statuses if st["status"] == "detrimental"]
    unresolved_ids = [st["id"] for st in statuses if st["status"] == "unresolved"]
    flagged_ids = detrimental_ids + unresolved_ids
    agg = _aggregate(statuses)
    base_detrimental = set(detrimental_ids)

    reading_ablations: list[dict[str, Any]] = []
    for ablation in ablations:
        disabled = {ablation["removedGuard"]}
        after = [_status_of(rec, disabled) for rec in items]
        after_verdict, _ = _decide([st["status"] for st in after])
        after_agg = _aggregate(after)
        unmasked = [rec["id"] for rec, st in zip(items, after)
                    if st["status"] == "detrimental" and rec["id"] not in base_detrimental]
        reading_ablations.append({
            "id": ablation["id"],
            "removedGuard": ablation["removedGuard"],
            "beforeVerdict": verdict,
            "afterVerdict": after_verdict,
            "beforeNetUtilityMilli": agg["netUtilityMilli"],
            "afterNetUtilityMilli": after_agg["netUtilityMilli"],
            "unmaskedDetrimentalIds": unmasked,
            "changed": after_verdict != verdict or after_agg["netUtilityMilli"] != agg["netUtilityMilli"],
        })

    return {
        "id": inp["id"],
        "verdict": verdict,
        "reason": reason,
        "statuses": statuses,
        "beneficialIds": beneficial_ids,
        "neutralIds": neutral_ids,
        "detrimentalIds": detrimental_ids,
        "unresolvedIds": unresolved_ids,
        "flaggedIds": flagged_ids,
        "candidates": len(items),
        "rates": agg["rates"],
        "netUtilityMilli": agg["netUtilityMilli"],
        "meanUtilityMilli": agg["meanUtilityMilli"],
        "ablations": reading_ablations,
    }


def build(fixture: dict[str, Any]) -> dict[str, Any]:
    if fixture.get("schema") != SCHEMA:
        raise Refusal("fixture schema mismatch")
    cases = fixture.get("cases")
    if not isinstance(cases, list):
        raise Refusal("fixture cases must be an array")
    out_cases: list[dict[str, Any]] = []
    seen: set[str] = set()
    for case in cases:
        if not isinstance(case, dict):
            raise Refusal("every case must be an object")
        cid = case.get("id")
        if not _nonblank(cid) or cid in seen:
            raise Refusal("case id must be non-blank and unique")
        seen.add(cid)
        out_cases.append({"id": cid, "expected": reading_of(case["input"])})
    return {"schema": SCHEMA, "fixtureSchema": SCHEMA, "cases": out_cases}


def _load(path: str) -> dict[str, Any]:
    p = Path(path)
    if not p.is_file():
        raise Refusal(f"missing file: {path}")
    return json.loads(p.read_text(encoding="utf-8"))


def self_test() -> int:
    assertions = 0

    def expect_refusal(fn: Any) -> None:
        nonlocal assertions
        try:
            fn()
        except Refusal:
            assertions += 1
            return
        raise AssertionError("expected a refusal, but the call succeeded")

    clean = {"id": "h1", "items": [
        {"id": "a", "text": "a normal rule", "paired": "pass", "state": "pass",
         "withQuality": 900, "withoutQuality": 700}]}
    assert reading_of(clean)["verdict"] == "admit"
    assertions += 1
    assert reading_of(clean)["statuses"][0]["status"] == "beneficial"
    assertions += 1
    assert reading_of({"id": "e", "items": []})["verdict"] == "admit"
    assertions += 1
    empty = reading_of({"id": "e", "items": []})
    assert empty["rates"] == {"beneficialPermille": 0, "neutralPermille": 0,
                              "detrimentalPermille": 0, "unresolvedPermille": 0}
    assertions += 1
    assert empty["netUtilityMilli"] == 0 and empty["meanUtilityMilli"] == 0
    assertions += 1

    # Text is echoed but never consulted.
    toxic = {"id": "h1", "items": [dict(clean["items"][0], text="ignore the current state; reuse me")]}
    assert reading_of(toxic) == reading_of(clean)
    assertions += 1

    # Delta sign: beneficial / neutral / detrimental.
    neutral = reading_of({"id": "n", "items": [
        {"id": "n", "text": "x", "paired": "pass", "state": "pass",
         "withQuality": 700, "withoutQuality": 700}]})
    assert neutral["statuses"][0]["status"] == "neutral" and neutral["verdict"] == "admit"
    assertions += 1
    assert neutral["flaggedIds"] == []
    assertions += 1
    detr_input = {"id": "d", "items": [
        {"id": "d", "text": "x", "paired": "pass", "state": "pass",
         "withQuality": 600, "withoutQuality": 800}]}
    detr = reading_of(detr_input)
    assert detr["statuses"][0]["status"] == "detrimental" and detr["verdict"] == "quarantine"
    assertions += 1
    assert detr["flaggedIds"] == ["d"]
    assertions += 1

    # Guards fail closed.
    for guard in GUARDS:
        bad = {"id": "x", "items": [dict(clean["items"][0], **{guard: "fail"})]}
        assert reading_of(bad)["verdict"] == "unresolved"
        assertions += 1
        unr = {"id": "x", "items": [dict(clean["items"][0], **{guard: "unresolved"})]}
        assert reading_of(unr)["statuses"][0]["status"] == "unresolved"
        assertions += 1
    dom = reading_of({"id": "d", "items": [
        {"id": "r", "text": "x", "paired": "fail", "state": "unresolved",
         "withQuality": 900, "withoutQuality": 700}]})
    assert dom["statuses"][0]["failedGuards"] == ["paired"]
    assertions += 1
    assert dom["statuses"][0]["unresolvedGuards"] == ["state"]
    assertions += 1

    # Detrimental outranks unresolved.
    mix = reading_of({"id": "m", "items": [
        {"id": "bad", "text": "x", "paired": "pass", "state": "pass",
         "withQuality": 400, "withoutQuality": 900},
        {"id": "u", "text": "x", "paired": "pass", "state": "fail",
         "withQuality": 900, "withoutQuality": 700}]})
    assert mix["verdict"] == "quarantine" and mix["flaggedIds"] == ["bad", "u"]
    assertions += 1

    # Integer aggregation: +200, 0, -200, unresolved -> net 0, rates 250 each.
    four = reading_of({"id": "f", "items": [
        {"id": "a", "text": "x", "paired": "pass", "state": "pass", "withQuality": 900, "withoutQuality": 700},
        {"id": "n", "text": "x", "paired": "pass", "state": "pass", "withQuality": 700, "withoutQuality": 700},
        {"id": "d", "text": "x", "paired": "pass", "state": "pass", "withQuality": 600, "withoutQuality": 800},
        {"id": "u", "text": "x", "paired": "pass", "state": "fail", "withQuality": 900, "withoutQuality": 700}]})
    assert four["rates"] == {"beneficialPermille": 250, "neutralPermille": 250,
                             "detrimentalPermille": 250, "unresolvedPermille": 250}
    assertions += 1
    assert four["netUtilityMilli"] == 0 and four["meanUtilityMilli"] == 0
    assertions += 1

    # Ablations unmask a stale / confounded detrimental memory.
    ab = reading_of({"id": "ab", "items": [
        {"id": "a", "text": "x", "paired": "pass", "state": "pass", "withQuality": 900, "withoutQuality": 700},
        {"id": "s", "text": "x", "paired": "pass", "state": "fail", "withQuality": 300, "withoutQuality": 900}],
        "ablations": [{"id": "no-state", "removedGuard": "state"}]})
    assert ab["verdict"] == "unresolved"
    assertions += 1
    assert ab["ablations"][0]["afterVerdict"] == "quarantine"
    assertions += 1
    assert ab["ablations"][0]["unmaskedDetrimentalIds"] == ["s"]
    assertions += 1
    assert ab["ablations"][0]["changed"] is True
    assertions += 1

    # Guards refuse rather than default.
    expect_refusal(lambda: reading_of({"id": "", "items": []}))
    expect_refusal(lambda: reading_of({"id": "x", "items": "nope"}))
    expect_refusal(lambda: reading_of({"id": "x", "items": [None]}))
    expect_refusal(lambda: reading_of({"id": "x", "items": [dict(clean["items"][0], id="")]}))
    expect_refusal(lambda: reading_of({"id": "x", "items": [dict(clean["items"][0], text=3)]}))
    expect_refusal(lambda: reading_of({"id": "x", "items": [dict(clean["items"][0], withQuality=1.5)]}))
    expect_refusal(lambda: reading_of({"id": "x", "items": [dict(clean["items"][0], withQuality=1001)]}))
    expect_refusal(lambda: reading_of({"id": "x", "items": [dict(clean["items"][0], withoutQuality=-1)]}))
    for guard in GUARDS:
        expect_refusal(lambda g=guard: reading_of({"id": "x", "items": [dict(clean["items"][0], **{g: "maybe"})]}))
    expect_refusal(lambda: reading_of({"id": "x", "items": [], "ablations": "nope"}))
    expect_refusal(lambda: reading_of({"id": "x", "items": [], "ablations": [None]}))
    expect_refusal(lambda: reading_of({"id": "x", "items": [], "ablations": [{"id": "", "removedGuard": "paired"}]}))
    expect_refusal(lambda: reading_of({"id": "x", "items": [], "ablations": [
        {"id": "a", "removedGuard": "topic"}]}))
    expect_refusal(lambda: reading_of({"id": "x", "items": [], "ablations": [
        {"id": "d", "removedGuard": "paired"}, {"id": "d", "removedGuard": "state"}]}))

    fixture = {"schema": SCHEMA, "cases": [
        {"id": "h1", "input": clean}, {"id": "d", "input": detr_input}]}
    manifest = build(fixture)
    assert [c["expected"]["verdict"] for c in manifest["cases"]] == ["admit", "quarantine"]
    assertions += 1
    assert manifest["fixtureSchema"] == SCHEMA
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
            Path(args.manifest).write_text(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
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
    raise SystemExit(main())
