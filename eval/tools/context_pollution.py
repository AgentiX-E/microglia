#!/usr/bin/env python3
"""The evaluation's independent reading of R257's context-pollution gate.

The product's judgement lives in `packages/microglia/src/apply/context-pollution.ts` and is pinned by vitest. A second
reader that merely transcribed the manifest would agree for the wrong reason — both could share the same mistake.
This tool re-derives the task format, the token and log shares, every firing rung, the strictest verdict, the
deciding signal, the kept ids and each ablation from a query's bytes with an implementation that shares no code
with TypeScript.

The gate is the read-time answer to MemoryBench (ICML 2025, arXiv 2510.17281): on short-input/long-output tasks a
memoryless backbone beats every memory system because accumulated task/feedback logs are injected as if they were
live context. The gate measures how much of the pending context is history, formats it by the 600-token threshold,
and decides whether to inject all of it, trim to live turns and lessons, or inject nothing.

    python3 eval/tools/context_pollution.py --build --write
    python3 eval/tools/context_pollution.py --check
    python3 eval/tools/context_pollution.py --verify
    python3 eval/tools/context_pollution.py --self-test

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
FIXTURE = ROOT / "eval" / "fixtures" / "context-pollution.json"
MANIFEST = ROOT / "eval" / "manifests" / "context-pollution.json"

LOG_SHARE_FLOOR = 500
TOKEN_THRESHOLD = 600

ITEM_KINDS = ("current-context", "task-log", "feedback-log", "lesson")
FORMATS = ("LiSo", "SiLo", "LiLo", "SiSo")
VERDICTS = ("admit", "trim", "memoryless")
REASONS = (
    "clean-context",
    "log-present",
    "feedback-dominant",
    "over-budget",
    "siLo-log-dominant",
    "no-items",
)
SIGNALS = ("none", "log-share", "feedback-mix", "budget", "format", "item-count")
ABLATABLE = ("item-count", "format", "budget", "log-share", "feedback-mix")
SEVERITY = {reason: index for index, reason in enumerate(REASONS)}
VERDICT_OF = {
    "clean-context": "admit",
    "log-present": "trim",
    "feedback-dominant": "trim",
    "over-budget": "trim",
    "siLo-log-dominant": "memoryless",
    "no-items": "memoryless",
}
SIGNAL_OF = {
    "clean-context": "none",
    "log-present": "log-share",
    "feedback-dominant": "feedback-mix",
    "over-budget": "budget",
    "siLo-log-dominant": "format",
    "no-items": "item-count",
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


def check_input(inp: dict) -> None:
    """Refuse on any malformed signal; a defect must never silently become a clean context."""
    if not nonblank(inp.get("id")):
        raise Refusal("id must be non-blank")
    for key in ("inputTokens", "outputTokens", "budgetTokens"):
        if not is_count(inp.get(key)):
            raise Refusal(f"{key} must be a non-negative integer")
    items = inp.get("items")
    if not isinstance(items, list):
        raise Refusal("items must be an array")
    seen: set[str] = set()
    for item in items:
        if not isinstance(item, dict) or isinstance(item, list):
            raise Refusal("every item must be an object")
        if not nonblank(item.get("id")):
            raise Refusal("item id must be non-blank")
        if item.get("kind") not in ITEM_KINDS:
            raise Refusal("unknown item kind")
        if not is_count(item.get("tokens")):
            raise Refusal("item tokens must be a non-negative integer")
        if item["id"] in seen:
            raise Refusal("duplicate item id")
        seen.add(item["id"])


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


def format_of(inp: dict) -> str:
    """600-token threshold: >= is long, < is short."""
    input_long = inp["inputTokens"] >= TOKEN_THRESHOLD
    output_long = inp["outputTokens"] >= TOKEN_THRESHOLD
    if input_long:
        return "LiLo" if output_long else "LiSo"
    return "SiLo" if output_long else "SiSo"


def share(part: int, total: int) -> int:
    """Integer thousandth share, round-half-up to match Python and the TS Math.round on non-negative values."""
    if total == 0:
        return 0
    return (part * 1000 * 2 + total) // (2 * total)


def readings_of(inp: dict) -> dict:
    total = sum(item["tokens"] for item in inp["items"])
    log_tokens = sum(
        item["tokens"] for item in inp["items"]
        if item["kind"] in ("task-log", "feedback-log")
    )
    feedback_tokens = sum(
        item["tokens"] for item in inp["items"] if item["kind"] == "feedback-log"
    )
    return {
        "format": format_of(inp),
        "totalTokens": total,
        "logTokens": log_tokens,
        "feedbackTokens": feedback_tokens,
        "logShareMilli": share(log_tokens, total),
        "feedbackShareMilli": share(feedback_tokens, total),
        "overBudgetByTokens": max(0, total - inp["budgetTokens"]),
    }


def firing_reasons(inp: dict, readings: dict, neutral: str | None) -> list:
    """Every firing rung, collected so strictest-wins is decided by SEVERITY, not by check order."""
    fired = []
    if neutral != "item-count" and len(inp["items"]) == 0:
        fired.append("no-items")
    if (neutral != "format" and readings["format"] == "SiLo"
            and readings["logShareMilli"] >= LOG_SHARE_FLOOR):
        fired.append("siLo-log-dominant")
    if neutral != "budget" and readings["totalTokens"] > inp["budgetTokens"]:
        fired.append("over-budget")
    if (neutral != "feedback-mix" and readings["logShareMilli"] >= LOG_SHARE_FLOOR
            and readings["feedbackShareMilli"] >= LOG_SHARE_FLOOR
            and readings["feedbackTokens"] > readings["logTokens"] - readings["feedbackTokens"]):
        fired.append("feedback-dominant")
    if neutral != "log-share" and readings["logShareMilli"] > 0:
        fired.append("log-present")
    return fired


def decide(inp: dict, readings: dict, neutral: str | None) -> dict:
    """Strictest firing rung, or clean-context when none fires."""
    reason = "clean-context"
    for fired in firing_reasons(inp, readings, neutral):
        if SEVERITY[fired] > SEVERITY[reason]:
            reason = fired
    return {"reason": reason}


def kept_ids_of(verdict: str, inp: dict) -> list:
    if verdict == "memoryless":
        return []
    if verdict == "admit":
        return [item["id"] for item in inp["items"]]
    return [
        item["id"] for item in inp["items"]
        if item["kind"] in ("current-context", "lesson")
    ]


def audit(inp: dict) -> dict:
    """Re-derive one query's reading from its bytes. Refuses rather than defaults on any defect."""
    check_input(inp)
    check_ablations(inp.get("ablations"))

    readings = readings_of(inp)
    before = decide(inp, readings, None)
    ablations = []
    for ablation in inp.get("ablations") or []:
        after = decide(inp, readings, ablation["removedSignal"])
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
        "format": readings["format"],
        "totalTokens": readings["totalTokens"],
        "logTokens": readings["logTokens"],
        "feedbackTokens": readings["feedbackTokens"],
        "logShareMilli": readings["logShareMilli"],
        "feedbackShareMilli": readings["feedbackShareMilli"],
        "overBudgetByTokens": readings["overBudgetByTokens"],
        "itemCount": len(inp["items"]),
        "logShareFloorMilli": LOG_SHARE_FLOOR,
        "tokenThreshold": TOKEN_THRESHOLD,
        "keptIds": kept_ids_of(verdict, inp),
        "ablations": ablations,
    }


def build(fixture: dict) -> dict:
    cases = []
    for case in fixture.get("cases", []):
        if not isinstance(case, dict) or not nonblank(case.get("id")):
            raise Refusal("every fixture case needs a non-blank id")
        cases.append({"id": case["id"], "expected": audit(case["input"])})
    return {"schema": "microglia/context-pollution@1", "fixtureSchema": fixture.get("schema", ""), "cases": cases}


def check(manifest: dict) -> None:
    if manifest.get("schema") != "microglia/context-pollution@1":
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
        if expected.get("format") not in FORMATS:
            raise Refusal(f"case {case.get('id')}: format out of family")
        if VERDICT_OF.get(expected.get("reason")) != expected.get("verdict"):
            raise Refusal(f"case {case.get('id')}: verdict and reason disagree")
        if SIGNAL_OF.get(expected.get("reason")) != expected.get("decidingSignal"):
            raise Refusal(f"case {case.get('id')}: decidingSignal and reason disagree")
        for key in ("totalTokens", "logTokens", "feedbackTokens", "overBudgetByTokens", "itemCount"):
            if not is_count(expected.get(key)):
                raise Refusal(f"case {case.get('id')}: {key} must be a non-negative integer")
        for key in ("logShareMilli", "feedbackShareMilli"):
            value = expected.get(key)
            if not is_count(value) or value > 1000:
                raise Refusal(f"case {case.get('id')}: {key} must be a thousandth")
        if expected.get("logTokens") > expected.get("totalTokens"):
            raise Refusal(f"case {case.get('id')}: log tokens exceed total")
        if expected.get("feedbackTokens") > expected.get("logTokens"):
            raise Refusal(f"case {case.get('id')}: feedback tokens exceed log tokens")
        if expected.get("logShareFloorMilli") != LOG_SHARE_FLOOR or expected.get("tokenThreshold") != TOKEN_THRESHOLD:
            raise Refusal(f"case {case.get('id')}: constant drift")
        kept = expected.get("keptIds")
        if not isinstance(kept, list) or not all(isinstance(value, str) for value in kept):
            raise Refusal(f"case {case.get('id')}: keptIds must be an array of strings")
        if len(kept) > expected.get("itemCount"):
            raise Refusal(f"case {case.get('id')}: keptIds exceed item count")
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
    ok(LOG_SHARE_FLOOR == 500 and TOKEN_THRESHOLD == 600, "registered constants")

    ok(built["schema"] == "microglia/context-pollution@1", "built schema")
    ok(len(built["cases"]) == len(fixture["cases"]), "built case count")
    covered_v = {e["expected"]["verdict"] for e in built["cases"]}
    covered_r = {e["expected"]["reason"] for e in built["cases"]}
    covered_f = {e["expected"]["format"] for e in built["cases"]}
    for value in VERDICTS:
        ok(value in covered_v, f"verdict reachable {value}")
    for value in REASONS:
        ok(value in covered_r, f"reason reachable {value}")

    def inp(**over):
        base = {
            "id": "cp-1", "inputTokens": 800, "outputTokens": 200, "budgetTokens": 2000,
            "items": [
                {"id": "cur", "kind": "current-context", "tokens": 900},
                {"id": "old", "kind": "task-log", "tokens": 100},
            ],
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

    clean = audit(inp(items=[{"id": "cur", "kind": "current-context", "tokens": 500},
                              {"id": "lesson", "kind": "lesson", "tokens": 200}]))
    ok(clean["verdict"] == "admit" and clean["reason"] == "clean-context" and clean["decidingSignal"] == "none", "clean admits")
    ok(clean["keptIds"] == ["cur", "lesson"], "clean keeps all")
    light = audit(inp())
    ok(light["verdict"] == "trim" and light["reason"] == "log-present" and light["logShareMilli"] == 100, "light log trims")
    ok(light["keptIds"] == ["cur"], "trim keeps only live")
    fb = audit(inp(items=[{"id": "cur", "kind": "current-context", "tokens": 400},
                          {"id": "fb", "kind": "feedback-log", "tokens": 600}]))
    ok(fb["reason"] == "feedback-dominant" and fb["decidingSignal"] == "feedback-mix", "feedback dominant")
    silo = audit(inp(inputTokens=300, outputTokens=900,
                     items=[{"id": "cur", "kind": "current-context", "tokens": 300},
                            {"id": "old", "kind": "task-log", "tokens": 700}]))
    ok(silo["verdict"] == "memoryless" and silo["reason"] == "siLo-log-dominant" and silo["format"] == "SiLo", "silo memoryless")
    over = audit(inp(budgetTokens=1000,
                     items=[{"id": "cur", "kind": "current-context", "tokens": 900},
                            {"id": "old", "kind": "task-log", "tokens": 600}]))
    ok(over["reason"] == "over-budget" and over["overBudgetByTokens"] == 500, "over budget")
    empty = audit(inp(items=[]))
    ok(empty["reason"] == "no-items" and empty["totalTokens"] == 0 and empty["logShareMilli"] == 0, "no items")
    ok(empty["keptIds"] == [], "memoryless keeps nothing")
    bound_share = audit(inp(items=[{"id": "cur", "kind": "current-context", "tokens": 500},
                                   {"id": "fb", "kind": "feedback-log", "tokens": 500}]))
    ok(bound_share["logShareMilli"] == 500 and bound_share["reason"] == "feedback-dominant", "share boundary is >=")
    bound_budget = audit(inp(budgetTokens=1000))
    ok(bound_budget["reason"] == "log-present" and bound_budget["overBudgetByTokens"] == 0, "budget boundary is strict >")
    ok(audit(inp(inputTokens=599, outputTokens=700))["format"] == "SiLo", "599 input is short")
    ok(audit(inp(inputTokens=600, outputTokens=700))["format"] == "LiLo", "600 input is long")
    ok(audit(inp(inputTokens=300, outputTokens=200))["format"] == "SiSo", "short short is SiSo")
    priority = audit(inp(inputTokens=300, outputTokens=900, budgetTokens=1000,
                         items=[{"id": "cur", "kind": "current-context", "tokens": 100},
                                {"id": "old", "kind": "task-log", "tokens": 1900}]))
    ok(priority["reason"] == "siLo-log-dominant", "strictest rung wins")

    ablation = audit(inp(inputTokens=300, outputTokens=900,
                         items=[{"id": "cur", "kind": "current-context", "tokens": 200},
                                {"id": "fb", "kind": "feedback-log", "tokens": 800}],
                         ablations=[
                            {"id": "a-format", "removedSignal": "format"},
                            {"id": "a-budget", "removedSignal": "budget"},
                            {"id": "a-items", "removedSignal": "item-count"},
                            {"id": "a-share", "removedSignal": "log-share"},
                            {"id": "a-mix", "removedSignal": "feedback-mix"},
                         ]))
    readings = {r["id"]: r for r in ablation["ablations"]}
    ok(readings["a-format"]["changed"] is True and readings["a-format"]["afterVerdict"] == "trim", "decisive format ablation")
    ok(readings["a-budget"]["changed"] is False, "neutral budget leaves memoryless")
    ok(readings["a-items"]["changed"] is False, "neutral item-count leaves memoryless")
    ok(readings["a-share"]["changed"] is False, "neutral log-share leaves memoryless")
    ok(readings["a-mix"]["changed"] is False, "neutral feedback-mix leaves memoryless")

    # audit() guards
    refuse(inp(id=" "), "blank id")
    refuse(inp(inputTokens=-1), "negative input tokens")
    refuse(inp(outputTokens=1.5), "non-integer output tokens")
    refuse(inp(budgetTokens=-1), "negative budget")
    refuse(inp(items="no"), "non-array items")
    refuse(inp(items=["no"]), "non-object item")
    refuse(inp(items=[{"id": " ", "kind": "task-log", "tokens": 1}]), "blank item id")
    refuse(inp(items=[{"id": "x", "kind": "bogus", "tokens": 1}]), "unknown item kind")
    refuse(inp(items=[{"id": "x", "kind": "task-log", "tokens": -1}]), "negative item tokens")
    refuse(inp(items=[{"id": "x", "kind": "task-log", "tokens": 1},
                      {"id": "x", "kind": "lesson", "tokens": 1}]), "duplicate item id")
    refuse(inp(ablations="no"), "non-array ablations")
    refuse(inp(ablations=["no"]), "non-object ablation")
    refuse(inp(ablations=[{"id": " ", "removedSignal": "budget"}]), "blank ablation id")
    refuse(inp(ablations=[{"id": "a", "removedSignal": "unknown"}]), "unknown removed signal")
    refuse(inp(ablations=[{"id": "a", "removedSignal": "budget"}, {"id": "a", "removedSignal": "format"}]), "duplicate ablation id")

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
        ok(tampered_check("format", "bogus"), "check refuses format out of family")
        ok(tampered_check("verdict", "memoryless"), "check refuses verdict-reason disagreement")
        ok(tampered_check("decidingSignal", "format"), "check refuses signal-reason disagreement")
        ok(tampered_check("totalTokens", -1), "check refuses negative total")
        ok(tampered_check("logShareMilli", 1001), "check refuses share above 1000")
        ok(tampered_check("logShareFloorMilli", 999), "check refuses floor drift")
        ok(tampered_check("logTokens", 999999), "check refuses log tokens above total")
        ok(tampered_check("feedbackTokens", 999999), "check refuses feedback tokens above log")
        ok(tampered_check("keptIds", "no"), "check refuses non-array keptIds")
        ok(tampered_check("keptIds", ["a", "b", "c", "d", "e", "f"]), "check refuses keptIds above item count")
        ok(not tampered_check("keptIds", []), "tampered_check returns false when a field is accepted")
        refuses(lambda: mutated(lambda d: d["cases"][0].__setitem__("expected", "no"), check), "check refuses non-object expected")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", "no"), check), "check refuses non-array ablations")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", ["no"]), check), "check refuses non-object ablation reading")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "budget", "beforeVerdict": "admit", "afterVerdict": "trim", "changed": False},
        ]), check), "check refuses changed disagreement")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "bogus", "beforeVerdict": "admit", "afterVerdict": "admit", "changed": False},
        ]), check), "check refuses ablation signal out of family")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "budget", "beforeVerdict": "bogus", "afterVerdict": "trim", "changed": True},
        ]), check), "check refuses ablation verdict out of family")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "budget", "beforeVerdict": "admit", "afterVerdict": "admit", "changed": "yes"},
        ]), check), "check refuses non-boolean changed")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "budget", "beforeVerdict": "admit", "afterVerdict": "admit", "changed": False},
            {"id": "x", "removedSignal": "budget", "beforeVerdict": "admit", "afterVerdict": "admit", "changed": False},
        ]), check), "check refuses duplicate ablation id")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("itemCount", "no"), check), "check refuses non-integer count")
        refuses(lambda: check({"schema": "microglia/context-pollution@1", "cases": []}), "check refuses empty cases")

        # verify() guards — pick a case whose verdict is admit so the tamper actually changes it.
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("verdict", "trim"), lambda doc: verify(fixture, doc)), "verify detects verdict tamper")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("totalTokens", 999999), lambda doc: verify(fixture, doc)), "verify detects total tamper")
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
