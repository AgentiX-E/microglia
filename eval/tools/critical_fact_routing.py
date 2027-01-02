#!/usr/bin/env python3
"""The evaluation's independent reading of R260's critical-fact routing gate.

The product's judgement lives in `packages/microglia/src/apply/critical-fact-routing.ts` and is pinned by vitest. A
second reader that merely transcribed the manifest would agree for the wrong reason — both could share the
same mistake. This tool re-derives the implicit-association blind-spot partition (resident / retrievable /
dropped), high-risk-first resident ordering under budget, every firing rung, the strictest verdict, the
deciding signal and each ablation from a query's bytes with an implementation that shares no code with TypeScript.

The gate is the write/routing-time answer to InMind (Li et al., arXiv 2607.24368, 2026-07-27): a necessary
fact that is semantically far from the queries it must serve and needs a knowledge bridge is invisible to
query-conditioned retrieval, so it must be promoted to the resident / always-visible state or the host agent
answers as if the fact did not exist (84.0% in-context vs at most 14.4% retrieved).

    python3 eval/tools/critical_fact_routing.py --build --write
    python3 eval/tools/critical_fact_routing.py --check
    python3 eval/tools/critical_fact_routing.py --verify
    python3 eval/tools/critical_fact_routing.py --self-test

`--manifest` and `--fixture` redirect every mode so the self-test can drive distinct tampers against temporary
files without touching the committed pair. No model was called here.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import sys
import tempfile
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "eval" / "fixtures" / "critical-fact-routing.json"
MANIFEST = ROOT / "eval" / "manifests" / "critical-fact-routing.json"

DISTANCE_FLOOR_MILLI = 500
FACT_RISKS = ("low", "high")
VERDICTS = ("drop", "stay-retrievable", "stay-resident", "overflow")
REASONS = ("no-candidates", "unnecessary", "retrievable", "implicit-association", "resident-overflow")
SIGNALS = ("none", "necessity", "distance", "bridge", "budget")
ABLATABLE = ("bridge", "distance", "necessity", "budget")
SEVERITY = {reason: index for index, reason in enumerate(REASONS)}
VERDICT_OF = {
    "no-candidates": "drop",
    "unnecessary": "drop",
    "retrievable": "stay-retrievable",
    "implicit-association": "stay-resident",
    "resident-overflow": "overflow",
}
SIGNAL_OF = {
    "no-candidates": "none",
    "unnecessary": "necessity",
    "retrievable": "distance",
    "implicit-association": "bridge",
    "resident-overflow": "budget",
}
INMIND_RATES_MILLI = {
    "inContext": 840,
    "bestRetrieval": 144,
    "naiveRecall": 1000,
    "alwaysInState": 688,
    "embeddingScale": 8,
}


class Refusal(Exception):
    pass


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_json(path: Path, label: str) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf8"))
    except (OSError, ValueError) as error:
        raise Refusal(f"{label} is not readable JSON: {error}")
    if not isinstance(data, dict):
        raise Refusal(f"{label} must be a JSON object")
    return data


def nonblank(value) -> bool:
    return isinstance(value, str) and value.strip() != ""


def is_count(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value >= 0


def is_milli(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 1000


def check_input(inp: dict) -> None:
    """Refuse on any malformed signal; a defect must never silently become a resident fact."""
    if not nonblank(inp.get("id")):
        raise Refusal("id must be non-blank")
    budget = inp.get("residentBudget")
    if not is_count(budget):
        raise Refusal("residentBudget must be a non-negative integer")
    candidates = inp.get("candidates")
    if not isinstance(candidates, list):
        raise Refusal("candidates must be an array")
    seen: set[str] = set()
    for item in candidates:
        if not isinstance(item, dict) or isinstance(item, list):
            raise Refusal("every candidate must be an object")
        if not nonblank(item.get("id")):
            raise Refusal("candidate id must be non-blank")
        if not isinstance(item.get("necessary"), bool):
            raise Refusal("necessary must be boolean")
        if not is_milli(item.get("semanticDistanceMilli")):
            raise Refusal("semantic distance must be an integer in [0,1000]")
        if not isinstance(item.get("needsBridge"), bool):
            raise Refusal("needsBridge must be boolean")
        if item.get("risk") not in FACT_RISKS:
            raise Refusal("unknown risk")
        if item["id"] in seen:
            raise Refusal("duplicate candidate id")
        seen.add(item["id"])
    if not isinstance(inp.get("probeInContext"), bool):
        raise Refusal("probeInContext must be boolean")


def check_ablations(ablations) -> None:
    if ablations is None:
        return
    if not isinstance(ablations, list):
        raise Refusal("ablations must be an array")
    seen: set[str] = set()
    for ablation in ablations:
        if not isinstance(ablation, dict) or isinstance(ablation, list):
            raise Refusal("every ablation must be an object")
        if not nonblank(ablation.get("id")):
            raise Refusal("ablation id must be non-blank")
        removed = ablation.get("removedSignal")
        if not isinstance(removed, str) or removed not in ABLATABLE:
            raise Refusal("unknown removed signal")
        if ablation["id"] in seen:
            raise Refusal("duplicate ablation id")
        seen.add(ablation["id"])


def is_blind_spot(fact: dict, neutral: str | None) -> bool:
    """Implicit association: far (>= floor) and bridged; necessity is handled by readings_of."""
    far = False if neutral == "distance" else fact["semanticDistanceMilli"] >= DISTANCE_FLOOR_MILLI
    bridged = False if neutral == "bridge" else fact["needsBridge"]
    return far and bridged


def readings_of(inp: dict, neutral: str | None) -> dict:
    """Integer routing partition and high-risk-first resident ids."""
    blind_spots: list[dict] = []
    retrievable: list[dict] = []
    unnecessary: list[dict] = []
    for item in inp["candidates"]:
        effective_necessary = False if neutral == "necessity" else item["necessary"]
        if not effective_necessary:
            unnecessary.append(item)
        elif is_blind_spot(item, neutral):
            blind_spots.append(item)
        else:
            retrievable.append(item)
    budget = inp["residentBudget"] if neutral != "budget" else len(blind_spots)
    # High risk first, input order breaking ties (stable sort).
    ranked = sorted(blind_spots, key=lambda item: 0 if item["risk"] == "high" else 1)
    resident_ids = [item["id"] for item in ranked[:budget]]
    overflow = max(0, len(blind_spots) - budget)
    return {
        "blindSpots": blind_spots,
        "retrievable": retrievable,
        "unnecessary": unnecessary,
        "residentIds": resident_ids,
        "retrievableIds": [item["id"] for item in retrievable],
        "droppedIds": [item["id"] for item in unnecessary],
        "overflowCount": overflow,
    }


def firing_reasons(readings: dict, candidate_count: int, neutral: str | None) -> list:
    """Every firing rung, collected so strictest-wins is decided by SEVERITY, not by check order."""
    fired = []
    if candidate_count == 0:
        fired.append("no-candidates")
        return fired
    if neutral != "budget" and readings["overflowCount"] > 0:
        fired.append("resident-overflow")
    if readings["blindSpots"]:
        fired.append("implicit-association")
    if readings["retrievable"]:
        fired.append("retrievable")
    if readings["unnecessary"]:
        fired.append("unnecessary")
    return fired


def decide(readings: dict, candidate_count: int, neutral: str | None) -> str:
    """Strictest firing rung."""
    reason = "no-candidates"
    for fired in firing_reasons(readings, candidate_count, neutral):
        if SEVERITY[fired] > SEVERITY[reason]:
            reason = fired
    return reason


def audit(inp: dict) -> dict:
    """Re-derive one query's reading from its bytes. Refuses rather than defaults on any defect."""
    check_input(inp)
    check_ablations(inp.get("ablations"))

    readings = readings_of(inp, None)
    before = decide(readings, len(inp["candidates"]), None)
    ablations = []
    for ablation in inp.get("ablations") or []:
        after_readings = readings_of(inp, ablation["removedSignal"])
        after = decide(after_readings, len(inp["candidates"]), ablation["removedSignal"])
        before_verdict = VERDICT_OF[before]
        after_verdict = VERDICT_OF[after]
        ablations.append({
            "id": ablation["id"],
            "removedSignal": ablation["removedSignal"],
            "beforeVerdict": before_verdict,
            "afterVerdict": after_verdict,
            "changed": after_verdict != before_verdict,
        })

    return {
        "id": inp["id"],
        "verdict": VERDICT_OF[before],
        "reason": before,
        "decidingSignal": SIGNAL_OF[before],
        "candidateCount": len(inp["candidates"]),
        "blindSpotCount": len(readings["blindSpots"]),
        "retrievableCount": len(readings["retrievable"]),
        "unnecessaryCount": len(readings["unnecessary"]),
        "overflowCount": readings["overflowCount"],
        "residentBudget": inp["residentBudget"],
        "probeInContext": inp["probeInContext"],
        "inmindRatesMilli": INMIND_RATES_MILLI,
        "residentIds": readings["residentIds"],
        "retrievableIds": readings["retrievableIds"],
        "droppedIds": readings["droppedIds"],
        "ablations": ablations,
    }


def build(fixture: dict) -> dict:
    cases = []
    for case in fixture.get("cases", []):
        if not isinstance(case, dict) or not nonblank(case.get("id")):
            raise Refusal("every fixture case needs a non-blank id")
        cases.append({"id": case["id"], "expected": audit(case["input"])})
    return {"schema": "microglia/critical-fact-routing@1", "fixtureSchema": fixture.get("schema", ""), "cases": cases}


def check(manifest: dict) -> None:
    if manifest.get("schema") != "microglia/critical-fact-routing@1":
        raise Refusal("manifest schema mismatch")
    cases = manifest.get("cases")
    if not isinstance(cases, list) or not cases:
        raise Refusal("manifest cases must be a non-empty array")
    for case in cases:
        expected = case.get("expected")
        if not isinstance(expected, dict):
            raise Refusal(f"case {case.get('id')}: expected must be an object")
        if expected.get("verdict") not in VERDICTS:
            raise Refusal(f"case {case.get('id')}: verdict out of family")
        if expected.get("reason") not in REASONS:
            raise Refusal(f"case {case.get('id')}: reason out of family")
        if expected.get("decidingSignal") not in SIGNALS:
            raise Refusal(f"case {case.get('id')}: decidingSignal out of family")
        if VERDICT_OF.get(expected.get("reason")) != expected.get("verdict"):
            raise Refusal(f"case {case.get('id')}: verdict and reason disagree")
        if SIGNAL_OF.get(expected.get("reason")) != expected.get("decidingSignal"):
            raise Refusal(f"case {case.get('id')}: decidingSignal and reason disagree")
        for key in ("candidateCount", "blindSpotCount", "retrievableCount", "unnecessaryCount",
                    "overflowCount", "residentBudget"):
            if not is_count(expected.get(key)):
                raise Refusal(f"case {case.get('id')}: {key} must be a non-negative integer")
        for key in ("blindSpotCount", "retrievableCount", "unnecessaryCount"):
            if expected.get(key) > expected.get("candidateCount"):
                raise Refusal(f"case {case.get('id')}: {key} above candidate count")
        if expected.get("blindSpotCount", 0) + expected.get("retrievableCount", 0) + expected.get("unnecessaryCount", 0) != expected.get("candidateCount"):
            raise Refusal(f"case {case.get('id')}: routing partition does not sum to candidate count")
        rates = expected.get("inmindRatesMilli")
        if not isinstance(rates, dict) or rates != INMIND_RATES_MILLI:
            raise Refusal(f"case {case.get('id')}: InMind rate table drift")
        if not isinstance(expected.get("probeInContext"), bool):
            raise Refusal(f"case {case.get('id')}: probeInContext must be boolean")
        for key in ("residentIds", "retrievableIds", "droppedIds"):
            value = expected.get(key)
            if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
                raise Refusal(f"case {case.get('id')}: {key} must be an array of strings")
            if len(value) > expected.get("candidateCount"):
                raise Refusal(f"case {case.get('id')}: {key} exceed candidate count")
        if len(expected.get("residentIds")) > expected.get("residentBudget"):
            raise Refusal(f"case {case.get('id')}: residentIds exceed budget")
        ablations = expected.get("ablations")
        if not isinstance(ablations, list):
            raise Refusal(f"case {case.get('id')}: ablations must be an array")
        seen = set()
        for reading in ablations:
            if not isinstance(reading, dict):
                raise Refusal(f"case {case.get('id')}: ablation reading must be an object")
            if reading.get("removedSignal") not in ABLATABLE:
                raise Refusal(f"case {case.get('id')}: ablation signal out of family")
            if reading.get("beforeVerdict") not in VERDICTS or reading.get("afterVerdict") not in VERDICTS:
                raise Refusal(f"case {case.get('id')}: ablation verdict out of family")
            if not isinstance(reading.get("changed"), bool):
                raise Refusal(f"case {case.get('id')}: ablation changed must be boolean")
            if (reading["beforeVerdict"] != reading["afterVerdict"]) != reading["changed"]:
                raise Refusal(f"case {case.get('id')}: ablation changed disagrees with verdicts")
            if reading["id"] in seen:
                raise Refusal(f"case {case.get('id')}: duplicate ablation id")
            seen.add(reading["id"])


def verify(fixture: dict, manifest: dict) -> None:
    if manifest.get("fixtureSchema") != fixture.get("schema"):
        raise Refusal("manifest does not describe this fixture")
    cases = fixture.get("cases", [])
    declared = manifest.get("cases", [])
    if len(cases) != len(declared):
        raise Refusal("case count drift between fixture and manifest")
    for source, pin in zip(cases, declared):
        if source["id"] != pin["id"]:
            raise Refusal("case id order drift")
        derived = audit(source["input"])
        for key, value in pin["expected"].items():
            if derived.get(key) != value:
                raise Refusal(f"case {source['id']}: field {key} drift: derived={derived.get(key)} manifest={value}")


def self_test(fixture_path: Path, manifest_path: Path) -> int:
    """Drive every refusal, boundary and tamper path with temporary files."""
    assertions = 0

    def ok(condition: bool, label: str) -> None:
        nonlocal assertions
        assertions += 1
        if not condition:
            raise Refusal(f"self-test failed: {label}")

    fixture = load_json(fixture_path, "fixture")
    built = build(fixture)
    check(built)
    verify(fixture, built)

    ok(len(sha256(fixture_path)) == 64, "sha256 digest width")
    ok(is_count(0) and not is_count(-1) and not is_count(True), "count bounds")
    ok(is_milli(500) and not is_milli(1001) and not is_milli(True), "milli bounds")
    ok(INMIND_RATES_MILLI == {
        "inContext": 840, "bestRetrieval": 144, "naiveRecall": 1000, "alwaysInState": 688,
        "embeddingScale": 8,
    }, "registered InMind rates")

    ok(built["schema"] == "microglia/critical-fact-routing@1", "built schema")
    ok(len(built["cases"]) == len(fixture["cases"]), "built case count")
    covered_v = {e["expected"]["verdict"] for e in built["cases"]}
    covered_r = {e["expected"]["reason"] for e in built["cases"]}
    for value in VERDICTS:
        ok(value in covered_v, f"verdict reachable {value}")
    for value in REASONS:
        ok(value in covered_r, f"reason reachable {value}")

    def inp(**over):
        base = {
            "id": "cfr-1",
            "residentBudget": 2,
            "candidates": [
                {"id": "f1", "necessary": True, "semanticDistanceMilli": 800, "needsBridge": True, "risk": "low"},
            ],
            "probeInContext": False,
        }
        base.update(over)
        return base

    def fact(ident="f1", necessary=True, distance=800, bridge=True, risk="low"):
        return {"id": ident, "necessary": necessary, "semanticDistanceMilli": distance,
                "needsBridge": bridge, "risk": risk}

    def refuses(function, label):
        try:
            function()
        except Refusal:
            ok(True, label)
            return
        ok(False, label)

    def refuse(value, label):
        refuses(lambda: audit(value), f"refuse {label}")

    implicit = audit(inp())
    ok(implicit["verdict"] == "stay-resident" and implicit["reason"] == "implicit-association"
       and implicit["decidingSignal"] == "bridge" and implicit["residentIds"] == ["f1"], "blind spot promotes")
    near = audit(inp(candidates=[fact(distance=200)]))
    ok(near["verdict"] == "stay-retrievable" and near["reason"] == "retrievable"
       and near["retrievableIds"] == ["f1"], "near fact stays retrievable")
    unnecessary = audit(inp(candidates=[fact(necessary=False)]))
    ok(unnecessary["verdict"] == "drop" and unnecessary["reason"] == "unnecessary"
       and unnecessary["droppedIds"] == ["f1"], "unnecessary fact drops")
    no_bridge = audit(inp(candidates=[fact(bridge=False)]))
    ok(no_bridge["verdict"] == "stay-retrievable" and no_bridge["blindSpotCount"] == 0,
       "far fact without bridge is not a blind spot")
    at_floor = audit(inp(candidates=[fact(distance=500)]))
    ok(at_floor["verdict"] == "stay-resident" and at_floor["blindSpotCount"] == 1, "distance floor is far")
    below_floor = audit(inp(candidates=[fact(distance=499)]))
    ok(below_floor["verdict"] == "stay-retrievable" and below_floor["blindSpotCount"] == 0,
       "one milli below floor is near")
    exact = audit(inp(candidates=[fact("a"), fact("b", distance=700)], residentBudget=2))
    ok(exact["verdict"] == "stay-resident" and exact["overflowCount"] == 0
       and len(exact["residentIds"]) == 2, "exact budget does not overflow")
    overflow = audit(inp(candidates=[fact("low", risk="low"), fact("high", distance=900, risk="high"),
                                     fact("mid", distance=700)], residentBudget=2))
    ok(overflow["verdict"] == "overflow" and overflow["reason"] == "resident-overflow"
       and overflow["overflowCount"] == 1 and overflow["residentIds"] == ["high", "low"],
       "overflow promotes high risk first")
    probe = audit(inp(probeInContext=True))
    ok(probe["probeInContext"] is True and probe["verdict"] == implicit["verdict"], "probe is inert")
    empty = audit(inp(candidates=[], residentBudget=0))
    ok(empty["verdict"] == "drop" and empty["reason"] == "no-candidates"
       and empty["decidingSignal"] == "none", "empty set is vacuous")
    priority = audit(inp(residentBudget=1, candidates=[
        fact("a"), fact("b", distance=700), fact("c", distance=100, bridge=False), fact("d", necessary=False),
    ]))
    ok(priority["reason"] == "resident-overflow" and priority["blindSpotCount"] == 2
       and priority["retrievableCount"] == 1 and priority["unnecessaryCount"] == 1, "strictest rung wins")
    mixed = audit(inp(candidates=[fact("blind"), fact("near", distance=100, bridge=False),
                                  fact("drop", necessary=False, risk="high")]))
    ok(mixed["residentIds"] == ["blind"] and mixed["retrievableIds"] == ["near"]
       and mixed["droppedIds"] == ["drop"], "routing partitions candidates")

    ablation = audit(inp(ablations=[
        {"id": "a-bridge", "removedSignal": "bridge"},
        {"id": "a-distance", "removedSignal": "distance"},
        {"id": "a-necessity", "removedSignal": "necessity"},
    ]))
    readings = {r["id"]: r for r in ablation["ablations"]}
    ok(readings["a-bridge"]["changed"] is True and readings["a-bridge"]["afterVerdict"] == "stay-retrievable",
       "bridge ablation decisive")
    ok(readings["a-distance"]["changed"] is True and readings["a-distance"]["afterVerdict"] == "stay-retrievable",
       "distance ablation decisive")
    ok(readings["a-necessity"]["changed"] is True and readings["a-necessity"]["afterVerdict"] == "drop",
       "necessity ablation drops")
    ablation_budget = audit(inp(residentBudget=1, candidates=[fact("a"), fact("b", distance=700)],
                                ablations=[{"id": "a-budget", "removedSignal": "budget"}]))
    budget_reading = ablation_budget["ablations"][0]
    ok(budget_reading["changed"] is True and budget_reading["afterVerdict"] == "stay-resident",
       "budget ablation exposes implicit association")

    # audit() guards
    refuse(inp(id=" "), "blank id")
    refuse(inp(residentBudget=-1), "negative budget")
    refuse(inp(residentBudget=1.5), "fractional budget")
    refuse(inp(residentBudget="2"), "string budget")
    refuse(inp(residentBudget=True), "boolean budget")
    refuse(inp(candidates="no"), "non-array candidates")
    refuse(inp(candidates=["no"]), "non-object candidate")
    refuse(inp(candidates=[[]]), "array candidate")
    refuse(inp(candidates=[fact(ident=" ")]), "blank candidate id")
    refuse(inp(candidates=[fact(necessary="yes")]), "non-boolean necessary")
    refuse(inp(candidates=[fact(distance=1001)]), "distance above 1000")
    refuse(inp(candidates=[fact(distance=-1)]), "negative distance")
    refuse(inp(candidates=[fact(distance=1.5)]), "fractional distance")
    refuse(inp(candidates=[fact(bridge="yes")]), "non-boolean bridge")
    refuse(inp(candidates=[fact(risk="bogus")]), "unknown risk")
    refuse(inp(candidates=[fact("a"), fact("a")]), "duplicate candidate id")
    refuse(inp(probeInContext="yes"), "non-boolean probe")
    refuse(inp(ablations="no"), "non-array ablations")
    refuse(inp(ablations=["no"]), "non-object ablation")
    refuse(inp(ablations=[[]]), "array ablation")
    refuse(inp(ablations=[{"id": " ", "removedSignal": "bridge"}]), "blank ablation id")
    refuse(inp(ablations=[{"id": "a", "removedSignal": "bogus"}]), "unknown removed signal")
    refuse(inp(ablations=[{"id": "a", "removedSignal": "bridge"}, {"id": "a", "removedSignal": "budget"}]),
           "duplicate ablation id")

    with tempfile.TemporaryDirectory() as tmp:
        temp = Path(tmp)
        list_doc = temp / "list.json"
        list_doc.write_text("[]", encoding="utf8")
        refuses(lambda: load_json(list_doc, "list"), "load_json refuses a non-object")
        bad_fixture = temp / "fixture.json"
        bad_fixture.write_text(json.dumps({"schema": "x", "cases": [{"id": " ", "input": inp()}]}), encoding="utf8")
        refuses(lambda: build(load_json(bad_fixture, "fixture")), "build refuses a blank case id")

        def tampered_check(field, value):
            def run():
                doc = json.loads(json.dumps(built))
                doc["cases"][0]["expected"][field] = value
                check(doc)
            try:
                run()
            except Refusal:
                return True
            return False

        def mutated(mutator, verifier):
            doc = json.loads(json.dumps(built))
            mutator(doc)
            verifier(doc)

        refuses(lambda: mutated(lambda d: d.__setitem__("schema", "wrong"), check), "check refuses schema mismatch")
        ok(tampered_check("verdict", "bogus"), "check refuses verdict out of family")
        ok(tampered_check("reason", "bogus"), "check refuses reason out of family")
        ok(tampered_check("decidingSignal", "bogus"), "check refuses signal out of family")
        ok(tampered_check("verdict", "drop"), "check refuses verdict-reason disagreement")
        ok(tampered_check("decidingSignal", "budget"), "check refuses signal-reason disagreement")
        ok(tampered_check("candidateCount", -1), "check refuses negative candidate count")
        ok(tampered_check("blindSpotCount", 999999), "check refuses blind spots above candidates")
        ok(tampered_check("retrievableCount", 999999), "check refuses retrievable above candidates")
        ok(tampered_check("inmindRatesMilli", {}), "check refuses InMind rate table drift")
        ok(tampered_check("probeInContext", "yes"), "check refuses non-boolean probe")
        ok(tampered_check("residentIds", "no"), "check refuses non-array residentIds")
        ok(tampered_check("residentIds", ["a", "b", "c"]), "check refuses residentIds above budget")
        ok(tampered_check("droppedIds", "no"), "check refuses non-array droppedIds")
        ok(not tampered_check("droppedIds", []), "tampered_check returns false when accepted")
        refuses(lambda: mutated(lambda d: d["cases"][0].__setitem__("expected", "no"), check),
                "check refuses non-object expected")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", "no"), check),
                "check refuses non-array ablations")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", ["no"]), check),
                "check refuses non-object ablation reading")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "bogus", "beforeVerdict": "drop", "afterVerdict": "drop", "changed": False},
        ]), check), "check refuses ablation signal out of family")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "bridge", "beforeVerdict": "bogus", "afterVerdict": "drop", "changed": True},
        ]), check), "check refuses ablation verdict out of family")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "bridge", "beforeVerdict": "drop", "afterVerdict": "drop", "changed": "yes"},
        ]), check), "check refuses ablation non-boolean changed")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "bridge", "beforeVerdict": "drop", "afterVerdict": "stay-resident", "changed": False},
        ]), check), "check refuses changed disagreement")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "bridge", "beforeVerdict": "drop", "afterVerdict": "drop", "changed": False},
            {"id": "x", "removedSignal": "bridge", "beforeVerdict": "drop", "afterVerdict": "drop", "changed": False},
        ]), check), "check refuses duplicate ablation id")
        # case 10 (priority-mixed): candidateCount=4, partition 2/1/1; pushing retrievable to 2 keeps each
        # count <= candidates but breaks the partition sum, exercising the summation guard itself.
        refuses(lambda: mutated(lambda d: d["cases"][10]["expected"].__setitem__("retrievableCount", 2), check),
                "check refuses partition not summing to candidates")
        # case 10 has residentBudget=1 and candidateCount=4; two resident ids exceed the budget but not the count.
        refuses(lambda: mutated(lambda d: d["cases"][10]["expected"].__setitem__("residentIds", ["f1", "f2"]), check),
                "check refuses residentIds above budget")
        refuses(lambda: mutated(lambda d: d["cases"][0].__setitem__("expected", "no"), check),
                "check refuses non-object expected")
        refuses(lambda: check({"schema": "microglia/critical-fact-routing@1", "cases": []}), "check refuses empty cases")

        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("verdict", "drop"),
                                lambda doc: verify(fixture, doc)), "verify detects verdict tamper")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("blindSpotCount", 999),
                                lambda doc: verify(fixture, doc)), "verify detects count tamper")
        refuses(lambda: mutated(lambda d: d.__setitem__("fixtureSchema", "wrong"),
                                lambda doc: verify(fixture, doc)), "verify detects fixture schema drift")
        refuses(lambda: mutated(lambda d: d.__setitem__("cases", d["cases"][:1]),
                                lambda doc: verify(fixture, doc)), "verify detects case-count drift")
        refuses(lambda: mutated(lambda d: d["cases"][0].__setitem__("id", "renamed"),
                                lambda doc: verify(fixture, doc)), "verify detects case id drift")

        built_path = temp / "built.json"
        ok(quiet(["--build", "--fixture", str(fixture_path), "--manifest", str(built_path)]) == 0, "main build prints")
        ok(built_path.exists() is False, "main build without --write does not touch disk")
        ok(quiet(["--build", "--write", "--fixture", str(fixture_path), "--manifest", str(built_path)]) == 0,
           "main build writes")
        ok(built_path.exists(), "main build --write writes the manifest")

    quiet(["--check", "--manifest", str(manifest_path)])
    ok(True, "main check")
    quiet(["--verify", "--manifest", str(manifest_path), "--fixture", str(fixture_path)])
    ok(True, "main verify")
    ok(quiet(["--check", "--verify"]) == 1, "main rejects multiple actions")
    ok(quiet(["--check", "--manifest", str(temp / "missing.json")]) == 1, "main check surfaces refusal")

    print(f"SELF-TEST PASS ({assertions} assertions over {len(fixture['cases'])} fixture cases)")
    return 0


def quiet(argv: list[str]) -> int:
    stdout, stderr = io.StringIO(), io.StringIO()
    try:
        with redirect_stdout(stdout), redirect_stderr(stderr):
            return main(argv)
    except SystemExit as error:
        return int(error.code or 0)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--build", action="store_true")
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--verify", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--manifest", type=Path, default=MANIFEST)
    parser.add_argument("--fixture", type=Path, default=FIXTURE)
    parser.add_argument("--write", action="store_true", help="with --build, write the manifest to disk")
    args = parser.parse_args(argv)
    actions = [args.build, args.check, args.verify, args.self_test]
    if sum(1 for action in actions if action) != 1:
        print("exactly one of --build/--check/--verify/--self-test is required", file=sys.stderr)
        return 1
    try:
        if args.self_test:
            return self_test(args.fixture, args.manifest)
        if args.build:
            manifest = build(load_json(args.fixture, "fixture"))
            if args.write:
                args.manifest.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf8")
            print(f"built {len(manifest['cases'])} cases (use --write to emit the manifest)")
            return 0
        if args.check:
            check(load_json(args.manifest, "manifest"))
            print("check: ok")
            return 0
        if args.verify:
            verify(load_json(args.fixture, "fixture"), load_json(args.manifest, "manifest"))
            print("verify: ok")
            return 0
    except Refusal as error:
        print(f"refused: {error}", file=sys.stderr)
        return 1
    return 1


if __name__ == "__main__":
    sys.exit(main())
