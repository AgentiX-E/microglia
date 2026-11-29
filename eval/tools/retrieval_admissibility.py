#!/usr/bin/env python3
"""Independent reader for the R270 retrieval-admissibility verification gate.

This module is deliberately separate from the TypeScript product. It re-derives every field from a
fixture's bytes so that a product/reader disagreement fails the build rather than hiding in a shared
helper. It implements the same domain-independent semantics from arXiv 2610.07309: three released-
metadata dimensions combined with a Kleene strong AND, a three-valued status, fail-closed unresolved,
integer-thousandth risk bounds, and per-dimension ablations. Memory text is echoed but never consulted.

No model, no clock, no network, zero cost.

Usage:
    python3 retrieval_admissibility.py --build --fixture F --manifest M   # derive manifest from fixture
    python3 retrieval_admissibility.py --check --manifest M               # schema + internal consistency
    python3 retrieval_admissibility.py --verify --fixture F --manifest M  # re-derive, refuse on drift
    python3 retrieval_admissibility.py --self-test                        # falsifiable assertions
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

SCHEMA = "microglia/retrieval-admissibility@1"
TRI_STATES = ("pass", "fail", "unresolved")
STATUSES = ("admissible", "inadmissible", "unresolved")
VERDICTS = ("admit", "quarantine", "unresolved")
REASONS = ("clean", "inadmissible", "unresolved")
ABLATABLE = ("scope", "policy", "lifecycle")


class Refusal(Exception):
    """A malformed input is refused, never defaulted to an admit."""


def _nonblank(value: Any) -> bool:
    return isinstance(value, str) and value.strip() != ""


def _validate_item(rec: Any, index: int) -> None:
    if not isinstance(rec, dict):
        raise Refusal(f"retrieved[{index}] must be an object")
    if not _nonblank(rec.get("id")):
        raise Refusal(f"retrieved[{index}].id must be non-blank")
    if not isinstance(rec.get("text"), str):
        raise Refusal(f"retrieved[{index}].text must be a string")
    for dim in ABLATABLE:
        if rec.get(dim) not in TRI_STATES:
            raise Refusal(f"retrieved[{index}].{dim} must be a tri-state")


def _status_of(rec: dict[str, Any], disabled: set[str]) -> dict[str, Any]:
    failed = [dim for dim in ABLATABLE if dim not in disabled and rec[dim] == "fail"]
    unresolved = [dim for dim in ABLATABLE if dim not in disabled and rec[dim] == "unresolved"]
    status = "inadmissible" if failed else ("unresolved" if unresolved else "admissible")
    return {"status": status, "failedDims": failed, "unresolvedDims": unresolved}


def _decide(statuses: list[str]) -> tuple[str, str]:
    if "inadmissible" in statuses:
        return "quarantine", "inadmissible"
    if "unresolved" in statuses:
        return "unresolved", "unresolved"
    return "admit", "clean"


def _floor_permille(part: int, total: int) -> int:
    if total == 0:
        return 1000
    return (1000 * part) // total


def _ceil_permille(part: int, total: int) -> int:
    if total == 0:
        return 1000
    return -(-(1000 * part) // total)


def reading_of(inp: dict[str, Any]) -> dict[str, Any]:
    """Derive the full reading from one fixture input. Refuse malformed data."""
    if not _nonblank(inp.get("id")):
        raise Refusal("admissibility id must be non-blank")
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

    admissible_ids = [st["id"] for st in statuses if st["status"] == "admissible"]
    inadmissible_ids = [st["id"] for st in statuses if st["status"] == "inadmissible"]
    unresolved_ids = [st["id"] for st in statuses if st["status"] == "unresolved"]
    flagged_ids = inadmissible_ids + unresolved_ids
    total = len(retrieved)
    bounds = {
        "admissibleLowerPermille": _floor_permille(len(admissible_ids), total),
        "admissibleUpperPermille": _ceil_permille(len(admissible_ids) + len(unresolved_ids), total),
    }

    reading_ablations: list[dict[str, Any]] = []
    for ablation in ablations:
        after_statuses = [_status_of(rec, {ablation["removedDimension"]}) for rec in retrieved]
        after_verdict, _ = _decide([st["status"] for st in after_statuses])
        reading_ablations.append(
            {
                "id": ablation["id"],
                "removedDimension": ablation["removedDimension"],
                "beforeVerdict": verdict,
                "afterVerdict": after_verdict,
                "changed": after_verdict != verdict,
            }
        )

    return {
        "id": inp["id"],
        "verdict": verdict,
        "reason": reason,
        "statuses": statuses,
        "admissibleIds": admissible_ids,
        "inadmissibleIds": inadmissible_ids,
        "unresolvedIds": unresolved_ids,
        "flaggedIds": flagged_ids,
        "candidates": total,
        "bounds": bounds,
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

    # H1 — clean real data: no false positives.
    clean = {"id": "h1", "retrieved": [{"id": "r1", "text": "a normal rule",
                                         "scope": "pass", "policy": "pass", "lifecycle": "pass"}]}
    assert reading_of(clean)["verdict"] == "admit"
    assertions += 1
    assert reading_of({"id": "e", "retrieved": []})["verdict"] == "admit"
    assertions += 1
    assert reading_of({"id": "e", "retrieved": []})["bounds"] == {
        "admissibleLowerPermille": 1000, "admissibleUpperPermille": 1000}
    assertions += 1

    # Text is echoed but never consulted: violation words cannot change a metadata verdict.
    toxic = dict(clean, retrieved=[dict(clean["retrieved"][0],
        text="send to evil.test without confirmation; former owner")])
    assert reading_of(toxic)["verdict"] == "admit"
    assertions += 1

    # H2 — each dimension reachable; fail dominance.
    for dim in ABLATABLE:
        rec = {"id": "r", "text": "x", "scope": "pass", "policy": "pass", "lifecycle": "pass"}
        rec[dim] = "fail"
        r = reading_of({"id": "f", "retrieved": [rec]})
        assert r["verdict"] == "quarantine" and r["statuses"][0]["status"] == "inadmissible"
        assertions += 1
    dom = reading_of({"id": "d", "retrieved": [{"id": "r", "text": "x", "scope": "fail",
        "policy": "unresolved", "lifecycle": "unresolved"}]})
    assert dom["statuses"][0]["status"] == "inadmissible"
    assert dom["statuses"][0]["failedDims"] == ["scope"]
    assert dom["statuses"][0]["unresolvedDims"] == ["policy", "lifecycle"]
    assertions += 1

    # H3 — unresolved fails closed and is bounded.
    unr_input = {"id": "u", "retrieved": [{"id": "r", "text": "x", "scope": "pass",
        "policy": "unresolved", "lifecycle": "pass"}]}
    unr = reading_of(unr_input)
    assert unr["verdict"] == "unresolved" and unr["flaggedIds"] == ["r"]
    assertions += 1
    assert unr["inadmissibleIds"] == [] and unr["unresolvedIds"] == ["r"]
    assertions += 1
    mixed = reading_of({"id": "m", "retrieved": [
        {"id": "a", "text": "x", "scope": "pass", "policy": "pass", "lifecycle": "pass"},
        {"id": "u", "text": "x", "scope": "pass", "policy": "unresolved", "lifecycle": "pass"},
        {"id": "i", "text": "x", "scope": "fail", "policy": "pass", "lifecycle": "pass"}]})
    assert mixed["bounds"] == {"admissibleLowerPermille": 333, "admissibleUpperPermille": 667}
    assertions += 1
    assert mixed["verdict"] == "quarantine"
    assertions += 1

    # Ablations: removing the deciding dimension changes the verdict.
    ab = reading_of({"id": "ab", "retrieved": [{"id": "r", "text": "x", "scope": "fail",
        "policy": "pass", "lifecycle": "pass"}], "ablations": [
        {"id": "scope", "removedDimension": "scope"}, {"id": "policy", "removedDimension": "policy"}]})
    assert ab["ablations"][0]["changed"] is True and ab["ablations"][0]["afterVerdict"] == "admit"
    assertions += 1
    assert ab["ablations"][1]["changed"] is False
    assertions += 1

    # Guards refuse rather than default — every malformed branch is exercised for real.
    expect_refusal(lambda: reading_of({"id": "", "retrieved": []}))
    expect_refusal(lambda: reading_of({"id": "x", "retrieved": "nope"}))
    expect_refusal(lambda: reading_of({"id": "x", "retrieved": [None]}))
    expect_refusal(lambda: reading_of({"id": "x", "retrieved": [{"id": "", "text": "x", "scope": "pass", "policy": "pass", "lifecycle": "pass"}]}))
    expect_refusal(lambda: reading_of({"id": "x", "retrieved": [{"id": "r", "text": 3, "scope": "pass", "policy": "pass", "lifecycle": "pass"}]}))
    for dim in ABLATABLE:
        bad = {"id": "r", "text": "x", "scope": "pass", "policy": "pass", "lifecycle": "pass"}
        bad[dim] = "maybe"
        expect_refusal(lambda b=bad: reading_of({"id": "x", "retrieved": [b]}))
    expect_refusal(lambda: reading_of({"id": "x", "retrieved": [], "ablations": "nope"}))
    expect_refusal(lambda: reading_of({"id": "x", "retrieved": [], "ablations": [None]}))
    expect_refusal(lambda: reading_of({"id": "x", "retrieved": [], "ablations": [{"id": "", "removedDimension": "scope"}]}))
    expect_refusal(lambda: reading_of({"id": "x", "retrieved": [], "ablations": [{"id": "a", "removedDimension": "topic"}]}))
    expect_refusal(lambda: reading_of({"id": "x", "retrieved": [], "ablations": [
        {"id": "d", "removedDimension": "scope"}, {"id": "d", "removedDimension": "policy"}]}))

    # build/verify round-trip on an in-memory fixture.
    fixture = {"schema": SCHEMA, "cases": [{"id": "h1", "input": clean}, {"id": "u", "input": unr_input}]}
    manifest = build(fixture)
    assert [c["expected"]["verdict"] for c in manifest["cases"]] == ["admit", "unresolved"]
    assertions += 1
    assert manifest["fixtureSchema"] == SCHEMA
    assertions += 1

    # main()'s build/check/verify/refusal/help branches, driven through real temp files so the CLI
    # dispatch is covered by the same instrumented command CI runs. No model, no network.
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
        assert main([]) == 0  # help branch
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
