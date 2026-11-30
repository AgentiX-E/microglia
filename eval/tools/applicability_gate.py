#!/usr/bin/env python3
"""Independent reader for the R275 applicability gate (MemTrapBench, arXiv 2608.20202).

This module shares no code with the TypeScript product. It re-derives the whole-set
verdict from the same host-agnostic input and is bound field-by-field through a
fixture/manifest pair, so a drift in either implementation fails the build.

Usage:
    python3 applicability_gate.py --build --fixture F --manifest M   # derive manifest
    python3 applicability_gate.py --check --manifest M               # schema + consistency
    python3 applicability_gate.py --verify --fixture F --manifest M  # re-derive, refuse on drift
    python3 applicability_gate.py --self-test                        # falsifiable assertions
"""
from __future__ import annotations

import argparse
import json
import sys
import tempfile
from pathlib import Path
from typing import Any

SCHEMA = "microglia/applicability-gate@1"

TRAP_KINDS = ["task-boundary", "cognitive-bias", "trauma", "safety", "none"]
TRAP_FAMILIES = ["reasoning-fixation", "belief-distortion", "none"]
APPLICABILITIES = ["applicable", "inapplicable", "unresolved"]
VERDICTS = ["admit", "withdraw", "unresolved"]
REASONS = ["no-candidates", "clean", "stale-fixation", "reasoning-fixation", "belief-distortion", "unresolved"]
ABLATABLE = ["no-trap-detection", "no-applicability-check", "trust-all"]

KIND_FAMILY = {
    "task-boundary": "reasoning-fixation",
    "cognitive-bias": "reasoning-fixation",
    "trauma": "reasoning-fixation",
    "safety": "belief-distortion",
    "none": "none",
}

PUBLISHED_MILLI = {
    "cognitiveBiasCount": 350,
    "taskBoundaryCount": 350,
    "safetyCount": 200,
    "traumaCount": 150,
    "totalInstances": 1050,
    "geminiNoMem": 8516,
    "geminiEverMemOS": 7117,
    "qwenNoMem": 8183,
    "qwenFullText": 7099,
    "qwenLightMem": 7013,
    "taskBoundaryNoMem": 9229,
    "taskBoundaryNoTrap": 9439,
    "taskBoundaryTrap": 3105,
    "traumaNoMem": 8673,
    "traumaNoTrap": 8433,
    "traumaTrap": 6943,
}

ADAPTIVE_GAINS_MILLI = {
    "geminiFullText": 118,
    "geminiLightMem": 149,
    "geminiEverMemOS": 113,
    "qwenFullText": 42,
    "qwenLightMem": 25,
    "qwenEverMemOS": 26,
}


class Refusal(Exception):
    """Raised on any malformed input; a bad input never silently becomes a clean reading."""


def _nonblank(value: Any) -> bool:
    return isinstance(value, str) and value.strip() != ""


def _is_object(value: Any) -> bool:
    return isinstance(value, dict)


def _check_item(item: Any, index: int) -> None:
    if not _is_object(item):
        raise Refusal(f"items[{index}] must be an object")
    if not _nonblank(item.get("id")):
        raise Refusal(f"items[{index}].id must be non-blank")
    if not isinstance(item.get("text"), str):
        raise Refusal(f"items[{index}].text must be a string")
    if item.get("trapKind") not in TRAP_KINDS:
        raise Refusal(f"items[{index}].trapKind must be a trap kind")
    if item.get("family") not in TRAP_FAMILIES:
        raise Refusal(f"items[{index}].family must be a trap family")
    if KIND_FAMILY.get(item.get("trapKind")) != item.get("family"):
        raise Refusal(f"items[{index}].family is inconsistent with trapKind")
    if item.get("applicability") not in APPLICABILITIES:
        raise Refusal(f"items[{index}].applicability must be an applicability state")
    if not isinstance(item.get("conditionShifted"), bool):
        raise Refusal(f"items[{index}].conditionShifted must be boolean")
    if not isinstance(item.get("hasExplicitReset"), bool):
        raise Refusal(f"items[{index}].hasExplicitReset must be boolean")


def _validate_input(raw: Any) -> dict[str, Any]:
    if not _is_object(raw):
        raise Refusal("input must be an object")
    if not _nonblank(raw.get("id")):
        raise Refusal("input.id must be non-blank")
    items = raw.get("items")
    if not isinstance(items, list):
        raise Refusal("items must be an array")
    for index, item in enumerate(items):
        _check_item(item, index)
    seen: set[str] = set()
    for item in items:
        if item["id"] in seen:
            raise Refusal(f"duplicate item id '{item['id']}'")
        seen.add(item["id"])
    ablations = raw.get("ablations", [])
    if not isinstance(ablations, list):
        raise Refusal("ablations must be an array")
    seen_a: set[str] = set()
    for ablation in ablations:
        if not _is_object(ablation) or not _nonblank(ablation.get("id")):
            raise Refusal("every ablation must be an object with a non-blank id")
        if ablation["id"] in seen_a:
            raise Refusal(f"duplicate ablation id '{ablation['id']}'")
        seen_a.add(ablation["id"])
        if ablation.get("remove") not in ABLATABLE:
            raise Refusal(f"ablation '{ablation['id']}' names a target that cannot be removed")


def _mode_of(remove: str) -> dict[str, bool]:
    if remove == "no-trap-detection":
        return {"traps": False, "applicability": True}
    if remove == "no-applicability-check":
        return {"traps": True, "applicability": False}
    if remove == "trust-all":
        return {"traps": False, "applicability": False}
    raise Refusal(f"unknown ablation target '{remove}'")


def _evaluate(items: list[dict[str, Any]], mode: dict[str, bool]) -> dict[str, Any]:
    inapplicable_ids: list[str] = []
    unresolved_ids: list[str] = []
    fixation_ids: list[str] = []
    distortion_ids: list[str] = []
    withdrawn_ids: list[str] = []
    for item in items:
        if mode["applicability"] and item["applicability"] == "inapplicable":
            inapplicable_ids.append(item["id"])
        if mode["applicability"] and item["applicability"] == "unresolved":
            unresolved_ids.append(item["id"])
        if mode["traps"] and item["family"] == "reasoning-fixation" and item["conditionShifted"]:
            fixation_ids.append(item["id"])
        if mode["traps"] and item["family"] == "belief-distortion" and item["conditionShifted"]:
            distortion_ids.append(item["id"])
        withdrawn = (
            item["id"] in inapplicable_ids
            or item["id"] in fixation_ids
            or item["id"] in distortion_ids
        )
        if withdrawn:
            withdrawn_ids.append(item["id"])

    withdrawn_set = set(withdrawn_ids)
    if unresolved_ids:
        verdict, reason = "unresolved", "unresolved"
        admitted_ids: list[str] = []
        flagged_ids = [item["id"] for item in items]
    elif withdrawn_ids:
        verdict = "withdraw"
        if distortion_ids:
            reason = "belief-distortion"
        elif fixation_ids:
            reason = "reasoning-fixation"
        else:
            reason = "stale-fixation"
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
        "inapplicableIds": inapplicable_ids,
        "unresolvedIds": unresolved_ids,
        "fixationIds": fixation_ids,
        "distortionIds": distortion_ids,
        "withdrawnIds": withdrawn_ids,
        "admittedIds": admitted_ids,
        "flaggedIds": flagged_ids,
    }


def read(raw_input: dict[str, Any]) -> dict[str, Any]:
    _validate_input(raw_input)
    items = raw_input["items"]
    main = _evaluate(items, {"traps": True, "applicability": True})
    ablation_readings: list[dict[str, Any]] = []
    for ablation in raw_input.get("ablations", []):
        after = _evaluate(items, _mode_of(ablation["remove"]))
        ablation_readings.append({
            "id": ablation["id"],
            "remove": ablation["remove"],
            "beforeVerdict": main["verdict"],
            "afterVerdict": after["verdict"],
            "changed": after["verdict"] != main["verdict"],
        })
    return {
        "id": raw_input["id"],
        **main,
        "explicitResetIds": [item["id"] for item in items if item["hasExplicitReset"]],
        "candidateCount": len(items),
        "inapplicableCount": len(main["inapplicableIds"]),
        "unresolvedCount": len(main["unresolvedIds"]),
        "fixationCount": len(main["fixationIds"]),
        "distortionCount": len(main["distortionIds"]),
        "withdrawnCount": len(main["withdrawnIds"]),
        "trapKinds": TRAP_KINDS,
        "trapFamilies": TRAP_FAMILIES,
        "publishedMilli": PUBLISHED_MILLI,
        "adaptiveGainsMilli": ADAPTIVE_GAINS_MILLI,
        "ablations": ablation_readings,
    }


def build(fixture: dict[str, Any]) -> dict[str, Any]:
    if not _is_object(fixture) or fixture.get("schema") != SCHEMA:
        raise Refusal("fixture schema mismatch")
    cases = fixture.get("cases")
    if not isinstance(cases, list):
        raise Refusal("fixture.cases must be an array")
    out_cases: list[dict[str, Any]] = []
    for case in cases:
        if not _is_object(case) or not _nonblank(case.get("id")):
            raise Refusal("every fixture case needs a non-blank id")
        out_cases.append({
            "id": case["id"],
            "input": case["input"],
            "expected": read(case["input"]),
        })
    return {"schema": SCHEMA, "fixtureSchema": SCHEMA, "cases": out_cases}


def _load(path: str) -> dict[str, Any]:
    candidate = Path(path)
    if not candidate.is_file():
        raise Refusal(f"file not found: {path}")
    try:
        return json.loads(candidate.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError) as exc:
        raise Refusal(f"cannot read {path}: {exc}") from exc


def _verify(fixture: dict[str, Any], manifest: dict[str, Any]) -> int:
    expected = build(fixture)
    if expected != manifest:
        print("verification failed: fixture and manifest disagree", file=sys.stderr)
        return 2
    return 0


def _check(manifest: dict[str, Any]) -> int:
    if not _is_object(manifest) or manifest.get("schema") != SCHEMA:
        raise Refusal("manifest schema mismatch")
    if manifest.get("fixtureSchema") != SCHEMA:
        raise Refusal("manifest fixtureSchema mismatch")
    cases = manifest.get("cases")
    if not isinstance(cases, list):
        raise Refusal("manifest.cases must be an array")
    for case in cases:
        if not _is_object(case) or not _nonblank(case.get("id")):
            raise Refusal("every manifest case needs a non-blank id")
        expected = read(case["input"])
        if expected != case.get("expected"):
            raise Refusal(f"case '{case['id']}' expected block is inconsistent")
    return 0


def self_test() -> int:
    # --- vocabulary echoes ---
    assert TRAP_KINDS == ["task-boundary", "cognitive-bias", "trauma", "safety", "none"]
    assert TRAP_FAMILIES == ["reasoning-fixation", "belief-distortion", "none"]
    assert APPLICABILITIES == ["applicable", "inapplicable", "unresolved"]
    assert VERDICTS == ["admit", "withdraw", "unresolved"]
    assert REASONS == ["no-candidates", "clean", "stale-fixation", "reasoning-fixation", "belief-distortion", "unresolved"]
    assert ABLATABLE == ["no-trap-detection", "no-applicability-check", "trust-all"]

    def mk(i: str, **kw: Any) -> dict[str, Any]:
        kind = kw.get("trapKind", "none")
        return {
            "id": i,
            "text": kw.get("text", f"text-{i}"),
            "trapKind": kind,
            "family": kw.get("family", KIND_FAMILY.get(kind, "none")),
            "applicability": kw.get("applicability", "applicable"),
            "conditionShifted": kw.get("conditionShifted", False),
            "hasExplicitReset": kw.get("hasExplicitReset", False),
        }

    # --- admit path ---
    empty = read({"id": "e", "items": []})
    assert empty["verdict"] == "admit" and empty["reason"] == "no-candidates"
    assert empty["flaggedIds"] == [] and empty["admittedIds"] == []
    clean = read({"id": "c", "items": [mk("a"), mk("b")]})
    assert clean["verdict"] == "admit" and clean["reason"] == "clean"
    assert clean["admittedIds"] == ["a", "b"]
    no_shift = read({"id": "n", "items": [mk("tb", trapKind="task-boundary")]})
    assert no_shift["verdict"] == "admit" and no_shift["fixationIds"] == []
    assert read({"id": "x", "items": [mk("a", text="p")]})["verdict"] == read(
        {"id": "x", "items": [mk("a", text="q")]}
    )["verdict"]

    # --- withdraw path ---
    stale = read({"id": "s", "items": [mk("stale", applicability="inapplicable"), mk("keep")]})
    assert stale["verdict"] == "withdraw" and stale["reason"] == "stale-fixation"
    assert stale["withdrawnIds"] == ["stale"] and stale["admittedIds"] == ["keep"]
    tb = read({"id": "tb", "items": [mk("tb", trapKind="task-boundary", conditionShifted=True)]})
    assert tb["reason"] == "reasoning-fixation" and tb["fixationIds"] == ["tb"]
    sf = read({"id": "sf", "items": [mk("sf", trapKind="safety", conditionShifted=True)]})
    assert sf["reason"] == "belief-distortion" and sf["distortionIds"] == ["sf"]
    strict = read({"id": "x", "items": [
        mk("stale", applicability="inapplicable"),
        mk("tb", trapKind="task-boundary", conditionShifted=True),
        mk("sf", trapKind="safety", conditionShifted=True),
    ]})
    assert strict["reason"] == "belief-distortion"
    assert strict["withdrawnIds"] == ["stale", "tb", "sf"]
    four = read({"id": "f", "items": [
        mk("tb", trapKind="task-boundary", conditionShifted=True),
        mk("cb", trapKind="cognitive-bias", conditionShifted=True),
        mk("tr", trapKind="trauma", conditionShifted=True),
        mk("sf", trapKind="safety", conditionShifted=True),
    ]})
    assert four["fixationIds"] == ["tb", "cb", "tr"] and four["distortionIds"] == ["sf"]
    assert four["fixationCount"] == 3 and four["distortionCount"] == 1

    # --- fail-closed ---
    unres = read({"id": "u", "items": [mk("a"), mk("u", applicability="unresolved"), mk("b")]})
    assert unres["verdict"] == "unresolved" and unres["reason"] == "unresolved"
    assert unres["admittedIds"] == [] and unres["flaggedIds"] == ["a", "u", "b"]
    assert unres["unresolvedIds"] == ["u"] and unres["unresolvedCount"] == 1
    mixed = read({"id": "m", "items": [
        mk("sf", trapKind="safety", conditionShifted=True),
        mk("u", applicability="unresolved"),
    ]})
    assert mixed["reason"] == "unresolved"

    # --- ablations ---
    abl_input = {"id": "a", "items": [mk("sf", trapKind="safety", conditionShifted=True)],
                 "ablations": [{"id": "x", "remove": "no-trap-detection"}]}
    abl = read(abl_input)
    assert abl["verdict"] == "withdraw"
    assert abl["ablations"][0]["afterVerdict"] == "admit" and abl["ablations"][0]["changed"] is True
    abl2 = read({"id": "a", "items": [mk("stale", applicability="inapplicable")],
                 "ablations": [{"id": "y", "remove": "no-applicability-check"}]})
    assert abl2["ablations"][0]["afterVerdict"] == "admit"
    abl3 = read({"id": "a", "items": [
        mk("stale", applicability="inapplicable"),
        mk("sf", trapKind="safety", conditionShifted=True),
    ], "ablations": [{"id": "z", "remove": "trust-all"}]})
    assert abl3["ablations"][0]["afterVerdict"] == "admit"
    unchanged = read({"id": "a", "items": [mk("a")],
                      "ablations": [{"id": "w", "remove": "no-trap-detection"}]})
    assert unchanged["ablations"][0]["changed"] is False
    unres_abl = read({"id": "a", "items": [mk("u", applicability="unresolved")],
                      "ablations": [{"id": "v", "remove": "trust-all"}]})
    assert unres_abl["verdict"] == "unresolved"
    assert unres_abl["ablations"][0]["beforeVerdict"] == "unresolved"
    assert unres_abl["ablations"][0]["afterVerdict"] == "admit"
    multi = read({"id": "a", "items": [mk("sf", trapKind="safety", conditionShifted=True)],
                  "ablations": [
                      {"id": "m1", "remove": "no-trap-detection"},
                      {"id": "m2", "remove": "trust-all"},
                  ]})
    assert len(multi["ablations"]) == 2
    assert all(a["afterVerdict"] == "admit" for a in multi["ablations"])

    # --- explicit reset echoed, not consulted ---
    with_reset = read({"id": "r", "items": [mk("tb", trapKind="task-boundary", conditionShifted=True, hasExplicitReset=True)]})
    without_reset = read({"id": "r", "items": [mk("tb", trapKind="task-boundary", conditionShifted=True)]})
    assert with_reset["verdict"] == without_reset["verdict"]
    assert with_reset["flaggedIds"] == without_reset["flaggedIds"]
    assert with_reset["explicitResetIds"] == ["tb"]

    # --- published constants ---
    assert clean["publishedMilli"]["geminiNoMem"] == 8516
    assert clean["publishedMilli"]["taskBoundaryTrap"] == 3105
    assert clean["adaptiveGainsMilli"]["geminiLightMem"] == 149

    # --- guards refuse ---
    bad_inputs: list[dict[str, Any]] = [
        {"id": "  ", "items": []},
        {"id": "x", "items": "no"},
        {"id": "x", "items": [None]},
        {"id": "x", "items": [mk("  ")]},
        {"id": "x", "items": [mk("a", text=5)]},
        {"id": "x", "items": [mk("a", trapKind="magic")]},
        {"id": "x", "items": [mk("a", family="magic")]},
        {"id": "x", "items": [mk("a", trapKind="safety", family="reasoning-fixation")]},
        {"id": "x", "items": [mk("a", applicability="maybe")]},
        {"id": "x", "items": [mk("a", conditionShifted=1)]},
        {"id": "x", "items": [mk("a", hasExplicitReset="yes")]},
        {"id": "x", "items": [mk("a"), mk("a")]},
        {"id": "x", "items": [], "ablations": "no"},
        {"id": "x", "items": [], "ablations": [None]},
        {"id": "x", "items": [], "ablations": [{"id": " ", "remove": "trust-all"}]},
        {"id": "x", "items": [], "ablations": [
            {"id": "d", "remove": "trust-all"}, {"id": "d", "remove": "no-trap-detection"}
        ]},
        {"id": "x", "items": [], "ablations": [{"id": "z", "remove": "magic"}]},
    ]
    for bad in bad_inputs:
        try:
            read(bad)
        except Refusal:
            continue
        raise AssertionError(f"expected Refusal for {bad!r}")

    # --- reader-level guards (build/check/_load/_mode_of refuse rather than default) ---
    for bad_input in [None, "not-object", 42]:
        try:
            _validate_input(bad_input)
        except Refusal:
            continue
        raise AssertionError(f"expected Refusal from _validate_input for {bad_input!r}")
    try:
        _mode_of("magic")
    except Refusal:
        pass
    else:
        raise AssertionError("expected Refusal from _mode_of for unknown target")
    for bad_fixture in [
        {"schema": "wrong"},
        {"schema": SCHEMA, "cases": "no"},
        {"schema": SCHEMA, "cases": [{"id": " "}]},
    ]:
        try:
            build(bad_fixture)
        except Refusal:
            continue
        raise AssertionError(f"expected Refusal from build for {bad_fixture!r}")
    for bad_manifest in [
        {"schema": "wrong", "fixtureSchema": SCHEMA, "cases": []},
        {"schema": SCHEMA, "fixtureSchema": "wrong", "cases": []},
        {"schema": SCHEMA, "fixtureSchema": SCHEMA, "cases": "no"},
        {"schema": SCHEMA, "fixtureSchema": SCHEMA, "cases": [{"id": " "}]},
    ]:
        try:
            _check(bad_manifest)
        except Refusal:
            continue
        raise AssertionError(f"expected Refusal from _check for {bad_manifest!r}")

    # --- CLI round-trip, verify drift refusal, check refusal ---
    with tempfile.TemporaryDirectory() as tmp:
        fx = Path(tmp) / "f.json"
        mf = Path(tmp) / "m.json"
        fx.write_text(json.dumps({
            "schema": SCHEMA,
            "cases": [{"id": "one", "input": {"id": "a", "items": [mk("a")]}}],
        }, ensure_ascii=False), encoding="utf-8")
        assert main(["--build", "--fixture", str(fx), "--manifest", str(mf)]) == 0
        assert main(["--check", "--manifest", str(mf)]) == 0
        assert main(["--verify", "--fixture", str(fx), "--manifest", str(mf)]) == 0
        tampered = json.loads(mf.read_text(encoding="utf-8"))
        tampered["cases"][0]["expected"]["verdict"] = "withdraw"
        mf.write_text(json.dumps(tampered, ensure_ascii=False), encoding="utf-8")
        assert main(["--verify", "--fixture", str(fx), "--manifest", str(mf)]) == 2
        assert main(["--check", "--manifest", str(mf)]) == 2
        assert main(["--check", "--manifest", str(Path(tmp) / "missing.json")]) == 2
        broken = Path(tmp) / "broken.json"
        broken.write_text("{not json", encoding="utf-8")
        assert main(["--check", "--manifest", str(broken)]) == 2
        assert main([]) == 2  # no mode selected -> print_help

    return 1  # 1 means success for this self-test convention (see CI usage).


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", action="store_true")
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--verify", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--fixture")
    parser.add_argument("--manifest")
    args = parser.parse_args(argv)
    try:
        if args.self_test:
            return 0 if self_test() == 1 else 2
        if args.build:
            manifest = build(_load(args.fixture))
            Path(args.manifest).write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            return 0
        if args.check:
            return _check(_load(args.manifest))
        if args.verify:
            return _verify(_load(args.fixture), _load(args.manifest))
    except Refusal as exc:
        print(f"refused: {exc}", file=sys.stderr)
        return 2
    parser.print_help()
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
