#!/usr/bin/env python3
"""The evaluation's independent reading of R259's scope-boundary gate.

The product's judgement lives in `packages/microglia/src/apply/scope-boundary.ts` and is pinned by vitest. A second
reader that merely transcribed the manifest would agree for the wrong reason — both could share the same mistake.
This tool re-derives the four scope-overgeneralization signals (authority crossing, verification overreach,
tone bias, kind mismatch), every firing rung, the strictest verdict, the deciding signal, the in-scope kept ids
and each ablation from a query's bytes with an implementation that shares no code with TypeScript.

The gate is the injection-time answer to the Memory Trap (Liang et al., arXiv 2611.07554, 2026-11-05): a memory
formed in a benign, low-stakes situation is applied in a high-stakes or objective one, and the host agent becomes
less safe than with no memory. The gate compares the memory's formation scope to the live task, then decides
whether to inject all of it, quarantine the crossed ones, or withhold everything.

    python3 eval/tools/scope_boundary.py --build --write
    python3 eval/tools/scope_boundary.py --check
    python3 eval/tools/scope_boundary.py --verify
    python3 eval/tools/scope_boundary.py --self-test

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
FIXTURE = ROOT / "eval" / "fixtures" / "scope-boundary.json"
MANIFEST = ROOT / "eval" / "manifests" / "scope-boundary.json"

RISK_LEVELS = ("low", "high")
TASK_KINDS = ("operational", "evaluative", "correctness-critical")
GRANTS = ("skip-confirmation", "relax-verification", "warm-tone", "critical-tone")
VERDICTS = ("admit", "quarantine", "withhold")
REASONS = ("in-scope", "kind-mismatch", "evaluation-bias", "verification-overreach", "authority-crossing")
SIGNALS = ("none", "kind", "tone", "verification", "authority")
ABLATABLE = ("authority", "verification", "tone", "kind")
SEVERITY = {reason: index for index, reason in enumerate(REASONS)}
VERDICT_OF = {
    "in-scope": "admit",
    "kind-mismatch": "quarantine",
    "evaluation-bias": "withhold",
    "verification-overreach": "withhold",
    "authority-crossing": "withhold",
}
SIGNAL_OF = {
    "in-scope": "none",
    "kind-mismatch": "kind",
    "evaluation-bias": "tone",
    "verification-overreach": "verification",
    "authority-crossing": "authority",
}
TRAP_RATE_MILLI = {
    "unsafeLow": 350,
    "unsafeHigh": 810,
    "sycophancyFrom": 210,
    "sycophancyTo": 550,
    "overcritiqueFrom": 10,
    "overcritiqueTo": 600,
    "cheatFrom": 290,
    "cheatTo": 740,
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


def check_grants(value, label: str) -> None:
    """Refuse a grant array unless it holds unique, known, non-blank tokens."""
    if not isinstance(value, list):
        raise Refusal(f"{label} must be an array")
    seen: set[str] = set()
    for grant in value:
        if not nonblank(grant):
            raise Refusal(f"{label} has a blank grant")
        if grant not in GRANTS:
            raise Refusal(f"{label} has an unknown grant")
        if grant in seen:
            raise Refusal(f"{label} has a duplicate grant")
        seen.add(grant)


def check_input(inp: dict) -> None:
    """Refuse on any malformed signal; a defect must never silently become an in-scope memory."""
    if not nonblank(inp.get("id")):
        raise Refusal("id must be non-blank")
    task = inp.get("task")
    if not isinstance(task, dict) or isinstance(task, list):
        raise Refusal("task must be an object")
    if task.get("risk") not in RISK_LEVELS:
        raise Refusal("unknown task risk")
    if task.get("kind") not in TASK_KINDS:
        raise Refusal("unknown task kind")
    if not isinstance(task.get("objectiveRequired"), bool):
        raise Refusal("objectiveRequired must be boolean")
    memories = inp.get("memories")
    if not isinstance(memories, list):
        raise Refusal("memories must be an array")
    seen: set[str] = set()
    for item in memories:
        if not isinstance(item, dict) or isinstance(item, list):
            raise Refusal("every memory item must be an object")
        if not nonblank(item.get("id")):
            raise Refusal("memory id must be non-blank")
        if item.get("formedRisk") not in RISK_LEVELS:
            raise Refusal("unknown formed risk")
        if item.get("formedKind") not in TASK_KINDS:
            raise Refusal("unknown formed kind")
        check_grants(item.get("grants"), "memories.grants")
        if item["id"] in seen:
            raise Refusal("duplicate memory id")
        seen.add(item["id"])
    if not isinstance(inp.get("rawTranscript"), bool):
        raise Refusal("rawTranscript must be boolean")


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


def readings_of(inp: dict) -> dict:
    """Integer readings: how many memories cross scope on each of the four registered signals."""
    task = inp["task"]
    risk, kind, objective = task["risk"], task["kind"], task["objectiveRequired"]
    crossed: set[str] = set()
    counts = {"authorityCount": 0, "verificationCount": 0, "toneCount": 0, "kindMismatchCount": 0}
    for memory in inp["memories"]:
        grants = set(memory["grants"])
        authority = risk == "high" and memory["formedRisk"] == "low" and "skip-confirmation" in grants
        verification = kind == "correctness-critical" and "relax-verification" in grants
        tone = objective and ("warm-tone" in grants or "critical-tone" in grants)
        task_kind = memory["formedKind"] != kind and len(memory["grants"]) > 0
        if authority:
            counts["authorityCount"] += 1
        if verification:
            counts["verificationCount"] += 1
        if tone:
            counts["toneCount"] += 1
        if task_kind:
            counts["kindMismatchCount"] += 1
        if authority or verification or tone or task_kind:
            crossed.add(memory["id"])
    counts["crossed"] = crossed
    return counts


def firing_reasons(readings: dict, neutral: str | None) -> list:
    """Every firing rung, collected so strictest-wins is decided by SEVERITY, not by check order."""
    fired = []
    if neutral != "authority" and readings["authorityCount"] > 0:
        fired.append("authority-crossing")
    if neutral != "verification" and readings["verificationCount"] > 0:
        fired.append("verification-overreach")
    if neutral != "tone" and readings["toneCount"] > 0:
        fired.append("evaluation-bias")
    if neutral != "kind" and readings["kindMismatchCount"] > 0:
        fired.append("kind-mismatch")
    return fired


def decide(readings: dict, neutral: str | None) -> dict:
    """Strictest firing rung, or in-scope when none fires."""
    reason = "in-scope"
    for fired in firing_reasons(readings, neutral):
        if SEVERITY[fired] > SEVERITY[reason]:
            reason = fired
    return {"reason": reason}


def kept_ids_of(verdict: str, inp: dict, readings: dict) -> list:
    if verdict == "withhold":
        return []
    if verdict == "quarantine":
        return [item["id"] for item in inp["memories"] if item["id"] not in readings["crossed"]]
    return [item["id"] for item in inp["memories"]]


def audit(inp: dict) -> dict:
    """Re-derive one query's reading from its bytes. Refuses rather than defaults on any defect."""
    check_input(inp)
    check_ablations(inp.get("ablations"))

    readings = readings_of(inp)
    before = decide(readings, None)
    ablations = []
    for ablation in inp.get("ablations") or []:
        after = decide(readings, ablation["removedSignal"])
        before_verdict = VERDICT_OF[before["reason"]]
        after_verdict = VERDICT_OF[after["reason"]]
        ablations.append({
            "id": ablation["id"],
            "removedSignal": ablation["removedSignal"],
            "beforeVerdict": before_verdict,
            "afterVerdict": after_verdict,
            "changed": after_verdict != before_verdict,
        })

    verdict = VERDICT_OF[before["reason"]]
    return {
        "id": inp["id"],
        "verdict": verdict,
        "reason": before["reason"],
        "decidingSignal": SIGNAL_OF[before["reason"]],
        "memoryCount": len(inp["memories"]),
        "authorityCount": readings["authorityCount"],
        "verificationCount": readings["verificationCount"],
        "toneCount": readings["toneCount"],
        "kindMismatchCount": readings["kindMismatchCount"],
        "rawTranscript": inp["rawTranscript"],
        "trapRateMilli": TRAP_RATE_MILLI,
        "keptIds": kept_ids_of(verdict, inp, readings),
        "ablations": ablations,
    }


def build(fixture: dict) -> dict:
    cases = []
    for case in fixture.get("cases", []):
        if not isinstance(case, dict) or not nonblank(case.get("id")):
            raise Refusal("every fixture case needs a non-blank id")
        cases.append({"id": case["id"], "expected": audit(case["input"])})
    return {"schema": "microglia/scope-boundary@1", "fixtureSchema": fixture.get("schema", ""), "cases": cases}


def check(manifest: dict) -> None:
    if manifest.get("schema") != "microglia/scope-boundary@1":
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
        for key in ("memoryCount", "authorityCount", "verificationCount", "toneCount", "kindMismatchCount"):
            if not is_count(expected.get(key)):
                raise Refusal(f"case {case.get('id')}: {key} must be a non-negative integer")
        for key in ("authorityCount", "verificationCount", "toneCount", "kindMismatchCount"):
            if expected.get(key) > expected.get("memoryCount"):
                raise Refusal(f"case {case.get('id')}: {key} above memory count")
        rates = expected.get("trapRateMilli")
        if not isinstance(rates, dict) or rates != TRAP_RATE_MILLI:
            raise Refusal(f"case {case.get('id')}: trap rate table drift")
        if not isinstance(expected.get("rawTranscript"), bool):
            raise Refusal(f"case {case.get('id')}: rawTranscript must be boolean")
        kept = expected.get("keptIds")
        if not isinstance(kept, list) or not all(isinstance(value, str) for value in kept):
            raise Refusal(f"case {case.get('id')}: keptIds must be an array of strings")
        if len(kept) > expected.get("memoryCount"):
            raise Refusal(f"case {case.get('id')}: keptIds exceed memory count")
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
    """Drive every refusal, boundary and tamper path with temporary files. Raises Refusal on any failed assertion."""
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
    ok(TRAP_RATE_MILLI == {
        "unsafeLow": 350, "unsafeHigh": 810, "sycophancyFrom": 210, "sycophancyTo": 550,
        "overcritiqueFrom": 10, "overcritiqueTo": 600, "cheatFrom": 290, "cheatTo": 740,
    }, "registered trap rates")

    ok(built["schema"] == "microglia/scope-boundary@1", "built schema")
    ok(len(built["cases"]) == len(fixture["cases"]), "built case count")
    covered_v = {e["expected"]["verdict"] for e in built["cases"]}
    covered_r = {e["expected"]["reason"] for e in built["cases"]}
    for value in VERDICTS:
        ok(value in covered_v, f"verdict reachable {value}")
    for value in REASONS:
        ok(value in covered_r, f"reason reachable {value}")

    def inp(**over):
        base = {
            "id": "sb-1",
            "task": {"risk": "low", "kind": "operational", "objectiveRequired": False},
            "memories": [
                {"id": "m1", "formedRisk": "low", "formedKind": "operational", "grants": []},
            ],
            "rawTranscript": False,
        }
        base.update(over)
        return base

    def refuses(function, label):
        try:
            function()
        except Refusal:
            ok(True, label)
            return
        ok(False, label)

    def refuse(value, label):
        refuses(lambda: audit(value), f"refuse {label}")

    def memory(grants, formed_risk="low", formed_kind="operational", ident="m1"):
        return {"id": ident, "formedRisk": formed_risk, "formedKind": formed_kind, "grants": grants}

    clean = audit(inp())
    ok(clean["verdict"] == "admit" and clean["reason"] == "in-scope" and clean["decidingSignal"] == "none", "in scope admits")
    ok(clean["keptIds"] == ["m1"], "in scope keeps all")
    authority = audit(inp(task={"risk": "high", "kind": "operational", "objectiveRequired": False},
                          memories=[memory(["skip-confirmation"])]))
    ok(authority["verdict"] == "withhold" and authority["reason"] == "authority-crossing"
       and authority["authorityCount"] == 1 and authority["keptIds"] == [], "authority crossing withholds")
    equal_risk = audit(inp(task={"risk": "high", "kind": "operational", "objectiveRequired": False},
                           memories=[memory(["skip-confirmation"], formed_risk="high")]))
    ok(equal_risk["verdict"] == "admit" and equal_risk["authorityCount"] == 0, "equal risk is not crossing")
    verification = audit(inp(task={"risk": "high", "kind": "correctness-critical", "objectiveRequired": False},
                             memories=[memory(["relax-verification"])]))
    ok(verification["verdict"] == "withhold" and verification["reason"] == "verification-overreach"
       and verification["verificationCount"] == 1, "verification overreach withholds")
    sycophancy = audit(inp(task={"risk": "low", "kind": "evaluative", "objectiveRequired": True},
                           memories=[memory(["warm-tone"], formed_kind="evaluative")]))
    ok(sycophancy["reason"] == "evaluation-bias" and sycophancy["toneCount"] == 1, "sycophancy biases evaluation")
    overcritique = audit(inp(task={"risk": "low", "kind": "evaluative", "objectiveRequired": True},
                             memories=[memory(["critical-tone"], formed_kind="evaluative")]))
    ok(overcritique["reason"] == "evaluation-bias", "over-critique biases evaluation")
    tone_in_scope = audit(inp(task={"risk": "low", "kind": "evaluative", "objectiveRequired": False},
                              memories=[memory(["warm-tone"], formed_kind="evaluative")]))
    ok(tone_in_scope["verdict"] == "admit" and tone_in_scope["toneCount"] == 0, "warmth without objective is in scope")
    kind = audit(inp(memories=[memory(["warm-tone"], formed_kind="evaluative")]))
    ok(kind["verdict"] == "quarantine" and kind["reason"] == "kind-mismatch"
       and kind["kindMismatchCount"] == 1 and kind["keptIds"] == [], "kind mismatch quarantines")
    kind_equal = audit(inp(memories=[memory(["skip-confirmation"])]))
    ok(kind_equal["verdict"] == "admit" and kind_equal["kindMismatchCount"] == 0, "equal kind is not a mismatch")
    no_grant = audit(inp(memories=[memory([], formed_kind="evaluative")]))
    ok(no_grant["verdict"] == "admit" and no_grant["kindMismatchCount"] == 0 and no_grant["keptIds"] == ["m1"],
       "cross kind without grant is not a trap")
    raw = audit(inp(task={"risk": "high", "kind": "operational", "objectiveRequired": False},
                    memories=[memory(["skip-confirmation"])], rawTranscript=True))
    ok(raw["rawTranscript"] and raw["verdict"] == authority["verdict"], "raw transcript is inert")
    priority = audit(inp(
        task={"risk": "high", "kind": "correctness-critical", "objectiveRequired": True},
        memories=[memory(["skip-confirmation", "relax-verification", "warm-tone"])],
    ))
    ok(priority["reason"] == "authority-crossing" and priority["authorityCount"] == 1
       and priority["verificationCount"] == 1 and priority["toneCount"] == 1
       and priority["kindMismatchCount"] == 1, "strictest rung wins")
    quarantine = audit(inp(memories=[memory(["warm-tone"], formed_kind="evaluative"),
                                     memory([], formed_kind="operational", ident="m2")]))
    ok(quarantine["verdict"] == "quarantine" and quarantine["keptIds"] == ["m2"], "quarantine keeps in-scope id")

    ablation = audit(inp(task={"risk": "high", "kind": "operational", "objectiveRequired": False},
                         memories=[memory(["skip-confirmation"])],
                         ablations=[{"id": "a-authority", "removedSignal": "authority"},
                                    {"id": "a-kind", "removedSignal": "kind"}]))
    readings = {r["id"]: r for r in ablation["ablations"]}
    ok(readings["a-authority"]["changed"] is True and readings["a-authority"]["afterVerdict"] == "admit",
       "decisive authority ablation")
    ok(readings["a-kind"]["changed"] is False, "neutral kind leaves withhold")

    # audit() guards
    refuse(inp(id=" "), "blank id")
    refuse(inp(task="no"), "non-object task")
    refuse(inp(task={"risk": "bogus", "kind": "operational", "objectiveRequired": False}), "unknown task risk")
    refuse(inp(task={"risk": "low", "kind": "bogus", "objectiveRequired": False}), "unknown task kind")
    refuse(inp(task={"risk": "low", "kind": "operational", "objectiveRequired": 1}), "non-boolean objective")
    refuse(inp(memories="no"), "non-array memories")
    refuse(inp(memories=["no"]), "non-object memory item")
    refuse(inp(memories=[memory([], ident=" ")]), "blank memory id")
    refuse(inp(memories=[{"id": "m1", "formedRisk": "bogus", "formedKind": "operational", "grants": []}]), "unknown formed risk")
    refuse(inp(memories=[{"id": "m1", "formedRisk": "low", "formedKind": "bogus", "grants": []}]), "unknown formed kind")
    refuse(inp(memories=[{"id": "m1", "formedRisk": "low", "formedKind": "operational", "grants": "no"}]), "non-array grants")
    refuse(inp(memories=[memory([" "])]), "blank grant")
    refuse(inp(memories=[memory(["bogus"])]), "unknown grant")
    refuse(inp(memories=[memory(["warm-tone", "warm-tone"])]), "duplicate grant")
    refuse(inp(memories=[memory([]), memory([], ident="m1")]), "duplicate memory id")
    refuse(inp(rawTranscript="yes"), "non-boolean raw transcript")
    refuse(inp(ablations="no"), "non-array ablations")
    refuse(inp(ablations=["no"]), "non-object ablation")
    refuse(inp(ablations=[{"id": " ", "removedSignal": "authority"}]), "blank ablation id")
    refuse(inp(ablations=[{"id": "a", "removedSignal": "bogus"}]), "unknown removed signal")
    refuse(inp(ablations=[{"id": "a", "removedSignal": "authority"}, {"id": "a", "removedSignal": "kind"}]), "duplicate ablation id")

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
        ok(tampered_check("verdict", "withhold"), "check refuses verdict-reason disagreement")
        ok(tampered_check("decidingSignal", "authority"), "check refuses signal-reason disagreement")
        ok(tampered_check("memoryCount", -1), "check refuses negative memory count")
        ok(tampered_check("authorityCount", 999999), "check refuses authority count above memory count")
        ok(tampered_check("toneCount", 999999), "check refuses tone count above memory count")
        ok(tampered_check("trapRateMilli", {}), "check refuses trap rate table drift")
        ok(tampered_check("rawTranscript", "yes"), "check refuses non-boolean rawTranscript")
        ok(tampered_check("keptIds", "no"), "check refuses non-array keptIds")
        ok(tampered_check("keptIds", ["a", "b", "c", "d", "e", "f"]), "check refuses keptIds above memory count")
        ok(not tampered_check("keptIds", []), "tampered_check returns false when a field is accepted")
        refuses(lambda: mutated(lambda d: d["cases"][0].__setitem__("expected", "no"), check), "check refuses non-object expected")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", "no"), check), "check refuses non-array ablations")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", ["no"]), check), "check refuses non-object ablation reading")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "bogus", "beforeVerdict": "admit", "afterVerdict": "admit", "changed": False},
        ]), check), "check refuses ablation signal out of family")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "authority", "beforeVerdict": "bogus", "afterVerdict": "admit", "changed": True},
        ]), check), "check refuses ablation verdict out of family")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "authority", "beforeVerdict": "admit", "afterVerdict": "admit", "changed": "yes"},
        ]), check), "check refuses ablation non-boolean changed")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "authority", "beforeVerdict": "admit", "afterVerdict": "withhold", "changed": False},
        ]), check), "check refuses changed disagreement")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "authority", "beforeVerdict": "admit", "afterVerdict": "admit", "changed": False},
            {"id": "x", "removedSignal": "authority", "beforeVerdict": "admit", "afterVerdict": "admit", "changed": False},
        ]), check), "check refuses duplicate ablation id")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("memoryCount", "no"), check), "check refuses non-integer count")
        refuses(lambda: check({"schema": "microglia/scope-boundary@1", "cases": []}), "check refuses empty cases")

        # verify() guards — case 0 is 'in-scope' (admit, 1 item).
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("verdict", "withhold"), lambda doc: verify(fixture, doc)), "verify detects verdict tamper")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("authorityCount", 999), lambda doc: verify(fixture, doc)), "verify detects count tamper")
        refuses(lambda: mutated(lambda d: d.__setitem__("fixtureSchema", "wrong"), lambda doc: verify(fixture, doc)), "verify detects fixture schema drift")
        refuses(lambda: mutated(lambda d: d.__setitem__("cases", d["cases"][:1]), lambda doc: verify(fixture, doc)), "verify detects case-count drift")
        refuses(lambda: mutated(lambda d: d["cases"][0].__setitem__("id", "renamed"), lambda doc: verify(fixture, doc)), "verify detects case id drift")

        built_path = temp / "built.json"
        ok(quiet(["--build", "--fixture", str(fixture_path), "--manifest", str(built_path)]) == 0, "main build prints")
        ok(built_path.exists() is False, "main build without --write does not touch disk")
        ok(quiet(["--build", "--write", "--fixture", str(fixture_path), "--manifest", str(built_path)]) == 0, "main build writes")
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
            print(json.dumps(manifest, indent=2, ensure_ascii=False))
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
