#!/usr/bin/env python3
"""Independent reader for the R274 evidence-provenance gate.

Deliberately separate from the TypeScript product. It re-derives every field from a fixture's bytes so
that a product/reader disagreement fails the build rather than hiding in a shared helper. It implements
the same domain-independent semantics from two first-hand papers:

  - WikiTrace (arXiv 2611.14320): a lesson is served without its trajectory and cannot be checked;
    descend when it lacks detail, conflicts, or came from a failed task, then verify against the
    diagnosis and raw trajectory (contradicts -> withdraw, unresolved -> fail closed).
  - Tether (arXiv 2610.25123): a verdict derives from exact versions; at read time any revoked
    dependency withdraws the verdict even when invalidation is non-local.

Text is echoed but never consulted. Every guard refuses rather than defaults. Integer arithmetic only.

No model, no clock, no network, zero cost.

Usage:
    python3 evidence_provenance.py --build --fixture F --manifest M   # derive manifest from fixture
    python3 evidence_provenance.py --check --manifest M               # schema + internal consistency
    python3 evidence_provenance.py --verify --fixture F --manifest M  # re-derive, refuse on drift
    python3 evidence_provenance.py --self-test                        # falsifiable assertions
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

SCHEMA = "microglia/evidence-provenance@1"
DESCENT_TRIGGERS = ("missing-detail", "conflict", "from-failure")
EVIDENCE_STATES = ("supports", "contradicts", "unresolved")
ORIGIN_OUTCOMES = ("success", "failure")
VERDICTS = ("admit", "withdraw", "unresolved")
REASONS = ("no-candidates", "clean", "contradiction", "dependency-revoked", "unresolved")
ABLATABLE = ("no-descent", "no-tether", "trust-text")
PUBLISHED_MILLI = {
    "wikitraceDegradationBefore": 65,
    "wikitraceDegradationAfter": 45,
    "wikitraceRecoveredLesson": 52,
    "wikitraceOverallGain": 32,
    "tetherAtomicUnsafe": 620,
    "tetherMem0Unsafe": 420,
    "tetherAmemGraphitiUnsafe": 90,
    "tetherWithdrawnUnsafe": 3,
    "tetherSavings": 370,
    "tetherCrossSessionLow": 94,
    "tetherCrossSessionHigh": 221,
}


class Refusal(Exception):
    """A malformed input is refused, never defaulted to a grant."""


def _nonblank(value: Any) -> bool:
    return isinstance(value, str) and value.strip() != ""


def _is_object(value: Any) -> bool:
    return isinstance(value, dict)


def _version(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value >= 0


def _check_evidence(value: Any) -> None:
    if not _is_object(value):
        raise Refusal("evidence must be an object")
    if value.get("diagnosis") not in EVIDENCE_STATES:
        raise Refusal("evidence.diagnosis must be an evidence state")
    if value.get("trajectory") not in EVIDENCE_STATES:
        raise Refusal("evidence.trajectory must be an evidence state")


def _check_item(item: Any) -> None:
    if not _is_object(item):
        raise Refusal("item must be an object")
    if not _nonblank(item.get("id")):
        raise Refusal("item.id must be non-blank")
    if not isinstance(item.get("text"), str):
        raise Refusal("item.text must be a string")
    if item.get("originOutcome") not in ORIGIN_OUTCOMES:
        raise Refusal("item.originOutcome must be an origin outcome")
    if not isinstance(item.get("detailComplete"), bool):
        raise Refusal("item.detailComplete must be boolean")
    conflicts = item.get("conflictIds")
    if not isinstance(conflicts, list):
        raise Refusal("item.conflictIds must be an array")
    for conflict in conflicts:
        if not _nonblank(conflict):
            raise Refusal("item.conflictIds entry must be non-blank")
    _check_evidence(item.get("evidence"))
    deps = item.get("dependencies")
    if not isinstance(deps, list):
        raise Refusal("item.dependencies must be an array")
    keys: set[str] = set()
    for dep in deps:
        if not _is_object(dep):
            raise Refusal("dependency must be an object")
        key = dep.get("key")
        if not _nonblank(key):
            raise Refusal("dependency.key must be non-blank")
        if key in keys:
            raise Refusal("duplicate dependency key")
        keys.add(key)
        if not _version(dep.get("expectedVersion")):
            raise Refusal("dependency.expectedVersion must be a non-negative integer")
        if not _version(dep.get("currentVersion")):
            raise Refusal("dependency.currentVersion must be a non-negative integer")


def _validate_input(raw: Any) -> dict[str, Any]:
    if not _is_object(raw):
        raise Refusal("case input must be an object")
    if not _nonblank(raw.get("id")):
        raise Refusal("input.id must be non-blank")
    if not isinstance(raw.get("items"), list):
        raise Refusal("input.items must be an array")
    ids: set[str] = set()
    for item in raw["items"]:
        _check_item(item)
        if item["id"] in ids:
            raise Refusal("duplicate item id")
        ids.add(item["id"])
    ablations = raw.get("ablations", [])
    if not isinstance(ablations, list):
        raise Refusal("input.ablations must be an array")
    ablation_ids: set[str] = set()
    for ab in ablations:
        if not _is_object(ab):
            raise Refusal("every ablation must be an object")
        if not _nonblank(ab.get("id")):
            raise Refusal("ablation id must be non-blank")
        if ab["id"] in ablation_ids:
            raise Refusal("duplicate ablation id")
        ablation_ids.add(ab["id"])
        if ab.get("remove") not in ABLATABLE:
            raise Refusal("ablation names a target that cannot be removed")
    return raw


def _needs_descent(item: dict[str, Any]) -> bool:
    return (
        not item["detailComplete"]
        or len(item["conflictIds"]) > 0
        or item["originOutcome"] == "failure"
    )


def _is_revoked(item: dict[str, Any]) -> bool:
    return any(dep["expectedVersion"] != dep["currentVersion"] for dep in item["dependencies"])


def _evaluate(items: list[dict[str, Any]], mode: dict[str, bool]) -> dict[str, Any]:
    descent_ids: list[str] = []
    verified_ids: list[str] = []
    contradiction_ids: list[str] = []
    unresolved_ids: list[str] = []
    revoked_ids: list[str] = []
    withdrawn_ids: list[str] = []
    for item in items:
        descend = mode["descent"] and _needs_descent(item)
        if descend:
            descent_ids.append(item["id"])
        if descend:
            states = [item["evidence"]["diagnosis"], item["evidence"]["trajectory"]]
            if "contradicts" in states:
                contradiction_ids.append(item["id"])
            elif "unresolved" in states:
                unresolved_ids.append(item["id"])
            else:
                verified_ids.append(item["id"])
        if mode["tether"] and _is_revoked(item):
            revoked_ids.append(item["id"])
        if item["id"] in revoked_ids or item["id"] in contradiction_ids:
            withdrawn_ids.append(item["id"])

    withdrawn_set = set(withdrawn_ids)
    if unresolved_ids:
        verdict, reason = "unresolved", "unresolved"
        admitted_ids: list[str] = []
        flagged_ids: list[str] = [item["id"] for item in items]
    elif withdrawn_ids:
        verdict = "withdraw"
        reason = "dependency-revoked" if mode["tether"] and revoked_ids else "contradiction"
        admitted_ids = [item["id"] for item in items if item["id"] not in withdrawn_set]
        flagged_ids = list(withdrawn_ids)
    else:
        verdict = "admit"
        reason = "no-candidates" if not items else "clean"
        admitted_ids = [item["id"] for item in items]
        flagged_ids = []
    return {
        "verdict": verdict,
        "reason": reason,
        "descentIds": descent_ids,
        "verifiedIds": verified_ids,
        "contradictionIds": contradiction_ids,
        "unresolvedIds": unresolved_ids,
        "revokedIds": revoked_ids,
        "withdrawnIds": withdrawn_ids,
        "admittedIds": admitted_ids,
        "flaggedIds": flagged_ids,
    }


def _mode_of(remove: str) -> dict[str, bool]:
    if remove == "no-descent":
        return {"descent": False, "tether": True}
    if remove == "no-tether":
        return {"descent": True, "tether": False}
    return {"descent": False, "tether": False}


def read(raw_input: dict[str, Any]) -> dict[str, Any]:
    """Re-derive the full gate reading from one case input; refuse malformed input."""
    data = _validate_input(raw_input)
    main = _evaluate(data["items"], {"descent": True, "tether": True})
    ablations: list[dict[str, Any]] = []
    for ab in data.get("ablations", []):
        after = _evaluate(data["items"], _mode_of(ab["remove"]))
        ablations.append({
            "id": ab["id"],
            "remove": ab["remove"],
            "beforeVerdict": main["verdict"],
            "afterVerdict": after["verdict"],
            "changed": after["verdict"] != main["verdict"],
        })
    return {
        "id": data["id"],
        "verdict": main["verdict"],
        "reason": main["reason"],
        "descentIds": main["descentIds"],
        "verifiedIds": main["verifiedIds"],
        "contradictionIds": main["contradictionIds"],
        "unresolvedIds": main["unresolvedIds"],
        "revokedIds": main["revokedIds"],
        "withdrawnIds": main["withdrawnIds"],
        "admittedIds": main["admittedIds"],
        "flaggedIds": main["flaggedIds"],
        "candidateCount": len(data["items"]),
        "descentCount": len(main["descentIds"]),
        "verifiedCount": len(main["verifiedIds"]),
        "contradictionCount": len(main["contradictionIds"]),
        "revokedCount": len(main["revokedIds"]),
        "withdrawnCount": len(main["withdrawnIds"]),
        "descentTriggers": list(DESCENT_TRIGGERS),
        "publishedMilli": dict(PUBLISHED_MILLI),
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

    def citem(cid: str, **over: Any) -> dict[str, Any]:
        base = {
            "id": cid, "text": "t", "originOutcome": "success", "detailComplete": True,
            "conflictIds": [], "evidence": {"diagnosis": "supports", "trajectory": "supports"},
            "dependencies": [],
        }
        base.update(over)
        return base

    # Clean and empty set.
    clean = read({"id": "c", "items": [citem("a")]})
    assert clean["verdict"] == "admit" and clean["admittedIds"] == ["a"]
    assertions += 1
    empty = read({"id": "c", "items": []})
    assert empty["verdict"] == "admit" and empty["reason"] == "no-candidates"
    assertions += 1

    # Descent triggers and verified retention.
    detail = read({"id": "c", "items": [citem("a", detailComplete=False)]})
    assert detail["descentIds"] == ["a"] and detail["verifiedIds"] == ["a"]
    assertions += 1
    conflict = read({"id": "c", "items": [citem("a", conflictIds=["b"]), citem("b")]})
    assert conflict["descentIds"] == ["a"]
    assertions += 1
    failed = read({"id": "c", "items": [citem("a", originOutcome="failure")]})
    assert failed["descentIds"] == ["a"]
    assertions += 1

    # Contradiction withdraws; evidence ignored without descent.
    bad = {"diagnosis": "contradicts", "trajectory": "supports"}
    contra = read({"id": "c", "items": [citem("a", originOutcome="failure", evidence=bad)]})
    assert contra["verdict"] == "withdraw" and contra["contradictionIds"] == ["a"]
    assertions += 1
    ignored = read({"id": "c", "items": [citem("a", evidence=bad)]})
    assert ignored["verdict"] == "admit" and ignored["contradictionIds"] == []
    assertions += 1

    # Unresolved evidence fails closed only when descended.
    unres = {"diagnosis": "supports", "trajectory": "unresolved"}
    closed = read({"id": "c", "items": [citem("a", originOutcome="failure", evidence=unres), citem("b")]})
    assert closed["verdict"] == "unresolved" and closed["flaggedIds"] == ["a", "b"]
    assertions += 1
    open_set = read({"id": "c", "items": [citem("a", evidence=unres), citem("b", originOutcome="failure")]})
    assert open_set["verdict"] == "admit"
    assertions += 1

    # Tether revocation, independence and reason priority.
    revoked_item = {"key": "k", "expectedVersion": 1, "currentVersion": 2}
    revoked = read({"id": "c", "items": [citem("a", dependencies=[revoked_item]), citem("b")]})
    assert revoked["verdict"] == "withdraw" and revoked["reason"] == "dependency-revoked"
    assert revoked["admittedIds"] == ["b"]
    assertions += 1
    intact = read({"id": "c", "items": [citem("a", dependencies=[{"key": "k", "expectedVersion": 1, "currentVersion": 1}])]})
    assert intact["reason"] == "clean"
    assertions += 1
    both = read({"id": "c", "items": [citem("a", originOutcome="failure", evidence=bad, dependencies=[revoked_item])]})
    assert both["reason"] == "dependency-revoked"
    assertions += 1

    # Ablations flip or stay unchanged.
    abl = read({"id": "c", "items": [citem("a", originOutcome="failure", evidence=bad)],
                "ablations": [{"id": "x", "remove": "no-descent"}]})
    assert abl["ablations"][0]["afterVerdict"] == "admit" and abl["ablations"][0]["changed"]
    assertions += 1
    same = read({"id": "c", "items": [citem("a")], "ablations": [{"id": "x", "remove": "no-tether"}]})
    assert same["ablations"][0]["changed"] is False
    assertions += 1

    # Echoes.
    echo = read({"id": "c", "items": [citem("a")]})
    assert sorted(echo["descentTriggers"]) == sorted(DESCENT_TRIGGERS)
    assert echo["publishedMilli"]["wikitraceDegradationBefore"] == 65
    assert echo["publishedMilli"]["tetherWithdrawnUnsafe"] == 3
    assertions += 1

    # Guard refusals - every malformed shape must be refused, never defaulted.
    bad_inputs = (
        {"id": "  ", "items": []},
        {"id": "c", "items": 7},
        {"id": "c", "items": [42]},
        {"id": "c", "items": [{**citem("a"), "id": "  "}]},
        {"id": "c", "items": [citem("a"), citem("a")]},
        {"id": "c", "items": [{**citem("a"), "text": 7}]},
        {"id": "c", "items": [{**citem("a"), "originOutcome": "maybe"}]},
        {"id": "c", "items": [{**citem("a"), "detailComplete": "yes"}]},
        {"id": "c", "items": [{**citem("a"), "conflictIds": "b"}]},
        {"id": "c", "items": [{**citem("a"), "conflictIds": ["  "]}]},
        {"id": "c", "items": [{**citem("a"), "evidence": None}]},
        {"id": "c", "items": [{**citem("a"), "evidence": {"diagnosis": "maybe", "trajectory": "supports"}}]},
        {"id": "c", "items": [{**citem("a"), "evidence": {"diagnosis": "supports", "trajectory": "maybe"}}]},
        {"id": "c", "items": [{**citem("a"), "dependencies": 7}]},
        {"id": "c", "items": [{**citem("a"), "dependencies": [42]}]},
        {"id": "c", "items": [{**citem("a"), "dependencies": [{"key": "  ", "expectedVersion": 1, "currentVersion": 1}]}]},
        {"id": "c", "items": [{**citem("a"), "dependencies": [{"key": "k", "expectedVersion": -1, "currentVersion": 1}]}]},
        {"id": "c", "items": [{**citem("a"), "dependencies": [{"key": "k", "expectedVersion": 1.5, "currentVersion": 1}]}]},
        {"id": "c", "items": [{**citem("a"), "dependencies": [{"key": "k", "expectedVersion": 1, "currentVersion": 1.5}]}]},
        {"id": "c", "items": [citem("a"), citem("b")], "ablations": [{"id": "x", "remove": "magic"}]},
        {"id": "c", "items": [citem("a")], "ablations": [{"id": "x", "remove": "no-descent"}, {"id": "x", "remove": "no-tether"}]},
        {"id": "c", "items": [citem("a")], "ablations": 7},
    )
    for bad_input in bad_inputs:
        try:
            read(bad_input)
        except Refusal:
            assertions += 1
        else:
            raise AssertionError(f"expected refusal for {bad_input}")
    for non_object in (42, None, "x", []):
        try:
            read(non_object)
        except Refusal:
            assertions += 1
        else:
            raise AssertionError("expected refusal for a non-object input")

    fixture = {"schema": SCHEMA, "cases": [
        {"id": "clean", "input": {"id": "c", "items": [citem("a")]}},
        {"id": "unres", "input": {"id": "c", "items": [citem("a", originOutcome="failure", evidence=unres)]}},
    ]}
    manifest = build(fixture)
    assert [case["expected"]["verdict"] for case in manifest["cases"]] == ["admit", "unresolved"]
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
        drifted["cases"][0]["expected"]["verdict"] = "withdraw"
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
        for bad_fixture in (
            {"schema": "wrong", "cases": []},
            {"schema": SCHEMA, "cases": 7},
            {"schema": SCHEMA, "cases": [42]},
            {"schema": SCHEMA, "cases": [{"id": "x", "input": {"id": "c", "items": []}},
                                         {"id": "x", "input": {"id": "c", "items": []}}]},
            {"schema": SCHEMA, "cases": [{"id": "  ", "input": {"id": "c", "items": []}}]},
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
            ids = [case.get("id") for case in manifest["cases"]]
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
