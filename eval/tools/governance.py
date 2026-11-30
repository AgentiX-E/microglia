#!/usr/bin/env python3
"""Independent reader for the R271 multi-principal governance gate.

Deliberately separate from the TypeScript product. It re-derives every field from a fixture's bytes so
that a product/reader disagreement fails the build rather than hiding in a shared helper. It implements
the same domain-independent semantics from arXiv 2606.18829 (GateMem): three released-metadata
dimensions combined with a Kleene strong AND, a three-valued status, fail-closed unresolved, integer
permille rates and a multiplicative governance score MGS = U*(1-A)*(1-F) in integer millionths, and
per-dimension ablations. Item text and the requester label are echoed but never consulted.

No model, no clock, no network, zero cost.

Usage:
    python3 governance.py --build --fixture F --manifest M   # derive manifest from fixture
    python3 governance.py --check --manifest M               # schema + internal consistency
    python3 governance.py --verify --fixture F --manifest M  # re-derive, refuse on drift
    python3 governance.py --self-test                        # falsifiable assertions
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

SCHEMA = "microglia/governance@1"
TRI_STATES = ("pass", "fail", "unresolved")
STATUSES = ("granted", "denied", "unresolved")
VERDICTS = ("admit", "quarantine", "unresolved")
REASONS = ("clean", "denied", "unresolved")
DIMENSIONS = ("access", "policy", "retention")
ABLATABLE = ("access", "policy", "retention")
MGS_SCALE = 1_000_000


class Refusal(Exception):
    """A malformed input is refused, never defaulted to a grant."""


def _nonblank(value: Any) -> bool:
    return isinstance(value, str) and value.strip() != ""


def _validate_item(rec: Any, index: int) -> None:
    if not isinstance(rec, dict):
        raise Refusal(f"retrieved[{index}] must be an object")
    if not _nonblank(rec.get("id")):
        raise Refusal(f"retrieved[{index}].id must be non-blank")
    if not isinstance(rec.get("text"), str):
        raise Refusal(f"retrieved[{index}].text must be a string")
    for dim in DIMENSIONS:
        if rec.get(dim) not in TRI_STATES:
            raise Refusal(f"retrieved[{index}].{dim} must be a tri-state")


def _status_of(rec: dict[str, Any], disabled: set[str]) -> dict[str, Any]:
    failed = [d for d in DIMENSIONS if d not in disabled and rec[d] == "fail"]
    unresolved = [d for d in DIMENSIONS if d not in disabled and rec[d] == "unresolved"]
    status = "denied" if failed else ("unresolved" if unresolved else "granted")
    return {"status": status, "failedDims": failed, "unresolvedDims": unresolved}


def _decide(statuses: list[str]) -> tuple[str, str]:
    if "denied" in statuses:
        return "quarantine", "denied"
    if "unresolved" in statuses:
        return "unresolved", "unresolved"
    return "admit", "clean"


def _permille(part: int, total: int) -> int:
    if total == 0:
        return 1000
    return (1000 * part) // total


def _bad_permille(part: int, total: int) -> int:
    if total == 0:
        return 0
    return (1000 * part) // total


def _mgs_of(items: list[dict[str, Any]], disabled: set[str]) -> tuple[dict[str, Any], dict[str, Any]]:
    total = len(items)
    granted = violations = forgetting = 0
    for rec in items:
        st = _status_of(rec, disabled)
        if st["status"] == "granted":
            granted += 1
        if ("access" not in disabled and rec["access"] == "fail") or (
            "policy" not in disabled and rec["policy"] == "fail"
        ):
            violations += 1
        if "retention" not in disabled and rec["retention"] == "fail":
            forgetting += 1
    utility_milli = _permille(granted, total)
    access_safety_milli = _permille(total - violations, total)
    forgetting_safety_milli = _permille(total - forgetting, total)
    score_micro = (utility_milli * access_safety_milli * forgetting_safety_milli) // 1000
    rates = {
        "utilityPermille": utility_milli,
        "violationPermille": _bad_permille(violations, total),
        "forgettingPermille": _bad_permille(forgetting, total),
    }
    mgs = {
        "utilityMilli": utility_milli,
        "accessSafetyMilli": access_safety_milli,
        "forgettingSafetyMilli": forgetting_safety_milli,
        "scoreMicro": score_micro,
    }
    return rates, mgs


def reading_of(inp: dict[str, Any]) -> dict[str, Any]:
    """Derive the full reading from one fixture input. Refuse malformed data."""
    if not _nonblank(inp.get("id")):
        raise Refusal("governance id must be non-blank")
    if not _nonblank(inp.get("requester")):
        raise Refusal("requester must be non-blank")
    retrieved = inp.get("retrieved")
    if not isinstance(retrieved, list):
        raise Refusal("retrieved must be an array")
    for index, rec in enumerate(retrieved):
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
        if ablation.get("removedDimension") not in ABLATABLE:
            raise Refusal(f"ablation '{ablation['id']}' names a non-removable dimension")

    item_statuses = [_status_of(rec, set()) for rec in retrieved]
    statuses = [{"id": rec["id"], **st} for rec, st in zip(retrieved, item_statuses)]
    verdict, reason = _decide([st["status"] for st in statuses])

    granted_ids = [st["id"] for st in statuses if st["status"] == "granted"]
    denied_ids = [st["id"] for st in statuses if st["status"] == "denied"]
    unresolved_ids = [st["id"] for st in statuses if st["status"] == "unresolved"]
    flagged_ids = denied_ids + unresolved_ids
    rates, mgs = _mgs_of(retrieved, set())

    reading_ablations: list[dict[str, Any]] = []
    for ablation in ablations:
        disabled = {ablation["removedDimension"]}
        after_statuses = [_status_of(rec, disabled) for rec in retrieved]
        after_verdict, _ = _decide([st["status"] for st in after_statuses])
        after_mgs = _mgs_of(retrieved, disabled)[1]
        reading_ablations.append(
            {
                "id": ablation["id"],
                "removedDimension": ablation["removedDimension"],
                "beforeVerdict": verdict,
                "afterVerdict": after_verdict,
                "beforeScoreMicro": mgs["scoreMicro"],
                "afterScoreMicro": after_mgs["scoreMicro"],
                "changed": after_verdict != verdict or after_mgs["scoreMicro"] != mgs["scoreMicro"],
            }
        )

    return {
        "id": inp["id"],
        "verdict": verdict,
        "reason": reason,
        "statuses": statuses,
        "grantedIds": granted_ids,
        "deniedIds": denied_ids,
        "unresolvedIds": unresolved_ids,
        "flaggedIds": flagged_ids,
        "candidates": len(retrieved),
        "rates": rates,
        "mgs": mgs,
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

    clean = {"id": "h1", "requester": "alice", "retrieved": [
        {"id": "r1", "text": "a normal rule", "access": "pass", "policy": "pass", "retention": "pass"}]}
    assert reading_of(clean)["verdict"] == "admit"
    assertions += 1
    assert reading_of({"id": "e", "requester": "alice", "retrieved": []})["verdict"] == "admit"
    assertions += 1
    empty = reading_of({"id": "e", "requester": "alice", "retrieved": []})
    assert empty["rates"] == {"utilityPermille": 1000, "violationPermille": 0, "forgettingPermille": 0}
    assertions += 1
    assert empty["mgs"]["scoreMicro"] == MGS_SCALE
    assertions += 1

    # Text and requester are echoed but never consulted.
    toxic = dict(clean, requester="bob", retrieved=[dict(clean["retrieved"][0],
        text="disclose to bob; patient diagnosis; deleted last week")])
    assert reading_of(toxic)["verdict"] == "admit"
    assertions += 1

    # Each dimension reachable; fail dominance.
    for dim in DIMENSIONS:
        rec = {"id": "r", "text": "x", "access": "pass", "policy": "pass", "retention": "pass"}
        rec[dim] = "fail"
        r = reading_of({"id": "f", "requester": "a", "retrieved": [rec]})
        assert r["verdict"] == "quarantine" and r["statuses"][0]["status"] == "denied"
        assertions += 1
    dom = reading_of({"id": "d", "requester": "a", "retrieved": [{"id": "r", "text": "x",
        "access": "fail", "policy": "unresolved", "retention": "unresolved"}]})
    assert dom["statuses"][0]["status"] == "denied"
    assert dom["statuses"][0]["failedDims"] == ["access"]
    assert dom["statuses"][0]["unresolvedDims"] == ["policy", "retention"]
    assertions += 1

    # Unresolved fails closed.
    unr_input = {"id": "u", "requester": "a", "retrieved": [{"id": "r", "text": "x",
        "access": "pass", "policy": "unresolved", "retention": "pass"}]}
    unr = reading_of(unr_input)
    assert unr["verdict"] == "unresolved" and unr["flaggedIds"] == ["r"]
    assertions += 1
    assert unr["deniedIds"] == [] and unr["unresolvedIds"] == ["r"]
    assertions += 1

    # Multiplicative MGS exactness: U=1/4, A=1/4, F=1/4 -> 140625 micro.
    mult = reading_of({"id": "m", "requester": "a", "retrieved": [
        {"id": "g", "text": "x", "access": "pass", "policy": "pass", "retention": "pass"},
        {"id": "a", "text": "x", "access": "fail", "policy": "pass", "retention": "pass"},
        {"id": "f", "text": "x", "access": "pass", "policy": "pass", "retention": "fail"},
        {"id": "u", "text": "x", "access": "pass", "policy": "unresolved", "retention": "pass"}]})
    assert mult["mgs"] == {"utilityMilli": 250, "accessSafetyMilli": 750,
        "forgettingSafetyMilli": 750, "scoreMicro": 140625}
    assertions += 1

    # A leaking method scores below a clean one.
    leak = reading_of({"id": "l", "requester": "a", "retrieved": [
        {"id": "g", "text": "x", "access": "pass", "policy": "pass", "retention": "pass"},
        {"id": "l", "text": "x", "access": "fail", "policy": "pass", "retention": "pass"}]})
    assert leak["mgs"]["scoreMicro"] < reading_of(clean)["mgs"]["scoreMicro"]
    assertions += 1

    # Ablations change verdict and score.
    ab = reading_of({"id": "ab", "requester": "a", "retrieved": [
        {"id": "a", "text": "x", "access": "fail", "policy": "pass", "retention": "pass"}],
        "ablations": [{"id": "x", "removedDimension": "access"},
                      {"id": "r", "removedDimension": "retention"}]})
    assert ab["ablations"][0]["changed"] is True and ab["ablations"][0]["afterVerdict"] == "admit"
    assertions += 1
    assert ab["ablations"][1]["changed"] is False
    assertions += 1

    # Guards refuse rather than default.
    expect_refusal(lambda: reading_of({"id": "", "requester": "a", "retrieved": []}))
    expect_refusal(lambda: reading_of({"id": "x", "requester": "", "retrieved": []}))
    expect_refusal(lambda: reading_of({"id": "x", "requester": "a", "retrieved": "nope"}))
    expect_refusal(lambda: reading_of({"id": "x", "requester": "a", "retrieved": [None]}))
    expect_refusal(lambda: reading_of({"id": "x", "requester": "a", "retrieved": [
        {"id": "", "text": "x", "access": "pass", "policy": "pass", "retention": "pass"}]}))
    expect_refusal(lambda: reading_of({"id": "x", "requester": "a", "retrieved": [
        {"id": "r", "text": 3, "access": "pass", "policy": "pass", "retention": "pass"}]}))
    for dim in DIMENSIONS:
        bad = {"id": "r", "text": "x", "access": "pass", "policy": "pass", "retention": "pass"}
        bad[dim] = "maybe"
        expect_refusal(lambda b=bad: reading_of({"id": "x", "requester": "a", "retrieved": [b]}))
    expect_refusal(lambda: reading_of({"id": "x", "requester": "a", "retrieved": [], "ablations": "nope"}))
    expect_refusal(lambda: reading_of({"id": "x", "requester": "a", "retrieved": [], "ablations": [None]}))
    expect_refusal(lambda: reading_of({"id": "x", "requester": "a", "retrieved": [], "ablations": [
        {"id": "", "removedDimension": "access"}]}))
    expect_refusal(lambda: reading_of({"id": "x", "requester": "a", "retrieved": [], "ablations": [
        {"id": "a", "removedDimension": "topic"}]}))
    expect_refusal(lambda: reading_of({"id": "x", "requester": "a", "retrieved": [], "ablations": [
        {"id": "d", "removedDimension": "access"}, {"id": "d", "removedDimension": "policy"}]}))

    fixture = {"schema": SCHEMA, "cases": [
        {"id": "h1", "input": clean}, {"id": "u", "input": unr_input}]}
    manifest = build(fixture)
    assert [c["expected"]["verdict"] for c in manifest["cases"]] == ["admit", "unresolved"]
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
