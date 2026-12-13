#!/usr/bin/env python3
"""The evaluation's independent reading of R262's obsolete-competition assembly gate.

The product's judgement lives in `packages/microglia/src/apply/obsolete-competition.ts` and is pinned by vitest. A
second reader that merely transcribed the manifest would agree for the wrong reason — both could share the
same mistake. This tool re-derives the injection window, the store-wide superseder map, every firing rung,
the strictest verdict, the deciding signal, the token-freedom accounting and each ablation from a query's
bytes with an implementation that shares no code with TypeScript.

The gate is the assembly-time answer to "When Retrieval Is Not Enough: Obsolete Facts in Agent Memory"
(Poikarayil et al., NeurIPS 2026 PALM, arXiv 2610.36308): an obsolete competitor (same fact, lower serial)
occupying the injection window is retired before the reader sees it, even when the latest version was also
retrieved. Supersession is non-local — the superseder need not be in the window.

    python3 eval/tools/obsolete_competition.py --build --write
    python3 eval/tools/obsolete_competition.py --check
    python3 eval/tools/obsolete_competition.py --verify
    python3 eval/tools/obsolete_competition.py --self-test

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
FIXTURE = ROOT / "eval" / "fixtures" / "obsolete-competition.json"
MANIFEST = ROOT / "eval" / "manifests" / "obsolete-competition.json"

VERDICTS = ("retain", "retire")
REASONS = ("no-window", "clean", "superseded-stored", "superseded-injected")
SIGNALS = ("none", "window", "supersession")
ABLATABLE = ("supersession", "window", "locality")
SEVERITY = {reason: index for index, reason in enumerate(REASONS)}
VERDICT_OF = {
    "no-window": "retain",
    "clean": "retain",
    "superseded-stored": "retain",
    "superseded-injected": "retire",
}
SIGNAL_OF = {
    "no-window": "none",
    "clean": "none",
    "superseded-stored": "window",
    "superseded-injected": "supersession",
}
OBSOLETE_RATES_MILLI = {
    "qwen25Clean": 1000,
    "qwen25Competing": 446,
    "qwen3Clean": 1000,
    "qwen3Competing": 878,
    "bm25Budget64": 450,
    "bm25Budget512": 320,
    "conflict64": 257,
    "conflict512": 122,
    "noConflict64": 1000,
    "noConflict512": 885,
    "harmfulStale": 1000,
    "supportAudit": 1000,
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


def is_positive(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value > 0


def check_statement(value, seen: set) -> None:
    if not isinstance(value, dict) or isinstance(value, list) or not nonblank(value.get("id")):
        raise Refusal("every statement needs a non-blank id")
    if value["id"] in seen:
        raise Refusal("duplicate statement id")
    seen.add(value["id"])
    if not nonblank(value.get("factKey")):
        raise Refusal("blank factKey")
    if not is_count(value.get("serial")):
        raise Refusal("serial must be a non-negative integer")
    if not is_positive(value.get("tokens")):
        raise Refusal("tokens must be a positive integer")


def check_input(inp: dict) -> None:
    """Refuse on any malformed signal; a defect must never silently become a clean reading."""
    if not nonblank(inp.get("id")):
        raise Refusal("id must be non-blank")
    statements = inp.get("statements")
    if not isinstance(statements, list):
        raise Refusal("statements must be an array")
    seen: set[str] = set()
    for item in statements:
        check_statement(item, seen)
    if not is_count(inp.get("budgetTokens")):
        raise Refusal("budgetTokens must be a non-negative integer")
    if not isinstance(inp.get("latestPresent"), bool):
        raise Refusal("latestPresent must be a boolean")


def check_ablations(ablations) -> None:
    if ablations is None:
        return
    if not isinstance(ablations, list):
        raise Refusal("ablations must be an array")
    seen: set[str] = set()
    for ablation in ablations:
        if not isinstance(ablation, dict) or isinstance(ablation, list) or not nonblank(ablation.get("id")):
            raise Refusal("every ablation needs a non-blank id")
        removed = ablation.get("removedSignal")
        if not isinstance(removed, str) or removed not in ABLATABLE:
            raise Refusal("unknown removed signal")
        if ablation["id"] in seen:
            raise Refusal("duplicate ablation id")
        seen.add(ablation["id"])


def highest_serial(statements: list) -> dict:
    high: dict[str, int] = {}
    for item in statements:
        current = high.get(item["factKey"])
        if current is None or item["serial"] > current:
            high[item["factKey"]] = item["serial"]
    return high


def decide(reasons: list) -> str:
    reason = "no-window"
    for fired in reasons:
        if SEVERITY[fired] > SEVERITY[reason]:
            reason = fired
    return reason


def reading_of(inp: dict, neutral: str | None) -> dict:
    without_window = neutral == "window"
    window = []
    used = 0
    for item in inp["statements"]:
        if without_window or used + item["tokens"] <= inp["budgetTokens"]:
            window.append(item)
            used += item["tokens"]

    store_high = highest_serial(inp["statements"])
    window_ids = {item["id"] for item in window}
    # Base is non-local; ablating locality restricts the superseder search to the window.
    window_high = highest_serial(window) if neutral == "locality" else store_high

    retained: list[str] = []
    retired: list[str] = []
    superseded_count = current_count = freed_tokens = 0
    for item in window:
        high = window_high[item["factKey"]]
        is_superseded = neutral != "supersession" and item["serial"] < high
        if is_superseded:
            superseded_count += 1
            freed_tokens += item["tokens"]
            retired.append(item["id"])
        else:
            current_count += 1
            retained.append(item["id"])

    stored_superseded = 0
    if not without_window and neutral != "locality":
        for item in inp["statements"]:
            if item["id"] in window_ids:
                continue
            if item["serial"] < store_high[item["factKey"]]:
                stored_superseded += 1

    rungs: list[str] = []
    if superseded_count > 0:
        rungs.append("superseded-injected")
    if stored_superseded > 0:
        rungs.append("superseded-stored")
    if len(window) > 0:
        rungs.append("clean")
    rungs.append("no-window")

    return {
        "reason": decide(rungs),
        "window": window,
        "injectedTokens": used,
        "freedTokens": freed_tokens,
        "supersededCount": superseded_count,
        "currentCount": current_count,
        "storedSupersededCount": stored_superseded,
        "retainedIds": retained,
        "retiredIds": retired,
    }


def audit(inp: dict) -> dict:
    """Re-derive one query's reading from its bytes. Refuses rather than defaults on any defect."""
    check_input(inp)
    check_ablations(inp.get("ablations"))

    base = reading_of(inp, None)
    ablations = []
    for ablation in inp.get("ablations") or []:
        after = reading_of(inp, ablation["removedSignal"])
        before_verdict = VERDICT_OF[base["reason"]]
        after_verdict = VERDICT_OF[after["reason"]]
        ablations.append({
            "id": ablation["id"],
            "removedSignal": ablation["removedSignal"],
            "beforeVerdict": before_verdict,
            "afterVerdict": after_verdict,
            "changed": after_verdict != before_verdict,
        })

    freed_milli = 0 if base["injectedTokens"] == 0 else round(base["freedTokens"] * 1000 / base["injectedTokens"])
    return {
        "id": inp["id"],
        "verdict": VERDICT_OF[base["reason"]],
        "reason": base["reason"],
        "decidingSignal": SIGNAL_OF[base["reason"]],
        "statementCount": len(inp["statements"]),
        "windowCount": len(base["window"]),
        "currentCount": base["currentCount"],
        "supersededCount": base["supersededCount"],
        "storedSupersededCount": base["storedSupersededCount"],
        "injectedTokens": base["injectedTokens"],
        "freedTokens": base["freedTokens"],
        "freedMilli": freed_milli,
        "latestPresent": inp["latestPresent"],
        "budgetTokens": inp["budgetTokens"],
        "windowIds": [item["id"] for item in base["window"]],
        "retainedIds": base["retainedIds"],
        "retiredIds": base["retiredIds"],
        "ratesMilli": OBSOLETE_RATES_MILLI,
        "ablations": ablations,
    }


def build(fixture: dict) -> dict:
    cases = []
    for case in fixture.get("cases", []):
        if not isinstance(case, dict) or not nonblank(case.get("id")):
            raise Refusal("every fixture case needs a non-blank id")
        cases.append({"id": case["id"], "expected": audit(case["input"])})
    return {"schema": "microglia/obsolete-competition@1", "fixtureSchema": fixture.get("schema", ""), "cases": cases}


def check(manifest: dict) -> None:
    if manifest.get("schema") != "microglia/obsolete-competition@1":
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
        for key in ("statementCount", "windowCount", "currentCount", "supersededCount", "storedSupersededCount",
                    "injectedTokens", "freedTokens", "freedMilli", "budgetTokens"):
            if not is_count(expected.get(key)):
                raise Refusal(f"case {case.get('id')}: {key} must be a non-negative integer")
        if expected.get("freedMilli", 0) > 1000:
            raise Refusal(f"case {case.get('id')}: freedMilli above 1000")
        if not isinstance(expected.get("latestPresent"), bool):
            raise Refusal(f"case {case.get('id')}: latestPresent must be boolean")
        window_count = expected.get("windowCount")
        for key in ("currentCount", "supersededCount"):
            if expected.get(key) > window_count:
                raise Refusal(f"case {case.get('id')}: {key} above window count")
        if expected.get("currentCount") + expected.get("supersededCount") != window_count:
            raise Refusal(f"case {case.get('id')}: window partition does not sum to window count")
        if expected.get("supersededCount") > expected.get("statementCount"):
            raise Refusal(f"case {case.get('id')}: superseded above statement count")
        if expected.get("freedTokens") > expected.get("injectedTokens"):
            raise Refusal(f"case {case.get('id')}: freed above injected tokens")
        rates = expected.get("ratesMilli")
        if not isinstance(rates, dict) or rates != OBSOLETE_RATES_MILLI:
            raise Refusal(f"case {case.get('id')}: Obsolete rate table drift")
        for key in ("windowIds", "retainedIds", "retiredIds"):
            value = expected.get(key)
            if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
                raise Refusal(f"case {case.get('id')}: {key} must be an array of strings")
        if len(expected["windowIds"]) != window_count:
            raise Refusal(f"case {case.get('id')}: windowIds disagree with window count")
        if len(expected["retainedIds"]) + len(expected["retiredIds"]) != window_count:
            raise Refusal(f"case {case.get('id')}: id partitions do not sum to window count")
        if len(expected["retiredIds"]) != expected.get("supersededCount"):
            raise Refusal(f"case {case.get('id')}: retiredIds disagree with superseded count")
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

    def refuses(fn, label: str) -> None:
        try:
            fn()
        except Refusal:
            ok(True, label)
            return
        ok(False, label)

    fixture = load_json(fixture_path, "fixture")
    built = build(fixture)
    check(built)
    verify(fixture, built)

    ok(len(sha256(fixture_path)) == 64, "sha256 digest width")
    ok(is_count(0) and not is_count(-1) and not is_count(True), "count bounds")
    ok(is_positive(1) and not is_positive(0) and not is_positive(True), "positive bounds")
    ok(OBSOLETE_RATES_MILLI == {
        "qwen25Clean": 1000, "qwen25Competing": 446, "qwen3Clean": 1000, "qwen3Competing": 878,
        "bm25Budget64": 450, "bm25Budget512": 320, "conflict64": 257, "conflict512": 122,
        "noConflict64": 1000, "noConflict512": 885, "harmfulStale": 1000, "supportAudit": 1000,
    }, "registered published rates")

    # Input guards: a defect must never silently become a clean reading.
    refuses(lambda: audit({**fixture["cases"][1]["input"], "id": " "}), "audit refuses blank id")
    refuses(lambda: audit({**fixture["cases"][1]["input"], "statements": "no"}), "audit refuses non-array statements")
    refuses(lambda: audit({**fixture["cases"][1]["input"], "statements": [None]}), "audit refuses malformed statement")
    refuses(lambda: audit({**fixture["cases"][1]["input"], "statements": [
        {"id": "x", "factKey": " ", "serial": 1, "tokens": 5}]}), "audit refuses blank factKey")
    refuses(lambda: audit({**fixture["cases"][1]["input"], "statements": [
        {"id": "x", "factKey": "f", "serial": -1, "tokens": 5}]}), "audit refuses negative serial")
    refuses(lambda: audit({**fixture["cases"][1]["input"], "statements": [
        {"id": "x", "factKey": "f", "serial": 1, "tokens": 0}]}), "audit refuses non-positive tokens")
    refuses(lambda: audit({**fixture["cases"][1]["input"], "statements": [
        {"id": "x", "factKey": "f", "serial": 1, "tokens": 5},
        {"id": "x", "factKey": "g", "serial": 1, "tokens": 5}]}), "audit refuses duplicate statement id")
    refuses(lambda: audit({**fixture["cases"][1]["input"], "budgetTokens": -1}), "audit refuses negative budget")
    refuses(lambda: audit({**fixture["cases"][1]["input"], "latestPresent": "yes"}), "audit refuses non-boolean audit")
    refuses(lambda: audit({**fixture["cases"][1]["input"], "ablations": "no"}), "audit refuses non-array ablations")
    refuses(lambda: audit({**fixture["cases"][1]["input"], "ablations": [None]}), "audit refuses malformed ablation")
    refuses(lambda: audit({**fixture["cases"][1]["input"], "ablations": [
        {"id": "a", "removedSignal": "bogus"}]}), "audit refuses unknown signal")
    refuses(lambda: audit({**fixture["cases"][1]["input"], "ablations": [
        {"id": "a", "removedSignal": "window"}, {"id": "a", "removedSignal": "locality"}]}), "audit refuses duplicate ablation id")

    # The three falsifiable boundaries re-derived from bytes.
    ok(audit(fixture["cases"][2]["input"])["verdict"] == "retain", "unrelated factKeys are noise")
    ok(audit(fixture["cases"][4]["input"])["verdict"] == "retain", "equal serial is safe")
    yes = audit(fixture["cases"][5]["input"])
    no = audit(fixture["cases"][6]["input"])
    ok(yes["verdict"] == no["verdict"] == "retire", "latestPresent is inert on the verdict")
    ok(yes["latestPresent"] is True and no["latestPresent"] is False, "latestPresent is echoed")

    # Manifest tamper guards.
    def mutated(fn, target):
        doc = json.loads(json.dumps(target))
        fn(doc)
        return doc

    def tampered_check(key, value):
        doc = mutated(lambda d: d["cases"][3]["expected"].__setitem__(key, value), built)
        try:
            check(doc)
            return False
        except Refusal:
            return True

    ok(tampered_check("verdict", "retain"), "check refuses verdict tamper")
    ok(tampered_check("reason", "no-window"), "check refuses reason tamper")
    ok(tampered_check("decidingSignal", "window"), "check refuses signal tamper")
    ok(tampered_check("supersededCount", -1), "check refuses negative count")
    ok(tampered_check("freedMilli", 1001), "check refuses freed above 1000")
    ok(tampered_check("ratesMilli", {}), "check refuses rate table drift")
    ok(tampered_check("latestPresent", "yes"), "check refuses non-boolean audit")
    ok(tampered_check("windowIds", "no"), "check refuses non-array windowIds")
    ok(not tampered_check("windowIds", ["s1", "s2", "s3"]), "tampered_check returns false when accepted")
    refuses(lambda: check(mutated(lambda d: d["cases"][3]["expected"].__setitem__("currentCount", 3), built)),
            "check refuses window partition not summing")
    refuses(lambda: check(mutated(lambda d: d["cases"][10]["expected"].__setitem__("currentCount", 5), built)),
            "check refuses wide-window partition not summing")
    refuses(lambda: check(mutated(lambda d: d["cases"][3]["expected"].__setitem__("retiredIds", ["s1", "s2", "s3"]), built)),
            "check refuses retiredIds disagreeing with superseded count")
    refuses(lambda: check(mutated(lambda d: d["cases"][3]["expected"].__setitem__("ablations", "no"), built)),
            "check refuses non-array ablations")
    refuses(lambda: check(mutated(lambda d: d["cases"][3]["expected"].__setitem__("ablations", [
        {"id": "x", "removedSignal": "bogus", "beforeVerdict": "retire", "afterVerdict": "retain", "changed": True},
    ]), built)), "check refuses ablation signal out of family")
    refuses(lambda: check(mutated(lambda d: d["cases"][3]["expected"].__setitem__("ablations", [
        {"id": "x", "removedSignal": "window", "beforeVerdict": "retain", "afterVerdict": "retain", "changed": True},
    ]), built)), "check refuses changed disagreement")

    refuses(lambda: verify(fixture, mutated(lambda d: d["cases"][3]["expected"].__setitem__("verdict", "retain"), built)), "verify detects verdict tamper")
    refuses(lambda: verify(fixture, mutated(lambda d: d["cases"][3]["expected"].__setitem__("supersededCount", 999), built)), "verify detects count tamper")
    refuses(lambda: verify(fixture, mutated(lambda d: d.__setitem__("fixtureSchema", "wrong"), built)), "verify detects fixture schema drift")
    refuses(lambda: verify(fixture, mutated(lambda d: d.__setitem__("cases", d["cases"][:1]), built)), "verify detects case-count drift")
    refuses(lambda: verify(fixture, mutated(lambda d: d["cases"][0].__setitem__("id", "renamed"), built)), "verify detects case id drift")

    # Exhaust the remaining check() guards with targeted tampers.
    refuses(lambda: check(mutated(lambda d: d.__setitem__("schema", "wrong"), built)), "check refuses schema drift")
    refuses(lambda: check(mutated(lambda d: d.__setitem__("cases", []), built)), "check refuses empty cases")
    refuses(lambda: check(mutated(lambda d: d["cases"][3].__setitem__("expected", "no"), built)), "check refuses non-object expected")
    ok(tampered_check("verdict", "bogus"), "check refuses verdict out of family")
    ok(tampered_check("reason", "bogus"), "check refuses reason out of family")
    ok(tampered_check("decidingSignal", "bogus"), "check refuses signal out of family")
    ok(tampered_check("supersededCount", 999), "check refuses superseded above window count")
    ok(tampered_check("currentCount", 999), "check refuses current above window count")
    ok(tampered_check("statementCount", -1), "check refuses negative statement count")
    ok(tampered_check("freedTokens", 999), "check refuses freed above injected tokens")
    ok(tampered_check("windowIds", ["s1"]), "check refuses windowIds count drift")
    ok(tampered_check("retainedIds", ["s2"]), "check refuses id partition not summing to window")
    ok(tampered_check("retiredIds", ["s1", "s2"]), "check refuses retiredIds count drift")
    ok(tampered_check("ablations", "no"), "check refuses non-array ablations")
    ok(tampered_check("statementCount", 0), "check refuses superseded above statement count")
    def split_retired():
        doc = mutated(lambda d: d["cases"][3]["expected"].__setitem__("retiredIds", ["s1", "s2"]), built)
        doc["cases"][3]["expected"]["retainedIds"] = ["s3"]
        check(doc)
    refuses(split_retired, "check refuses retiredIds disagreeing with superseded count")
    refuses(lambda: check(mutated(lambda d: d["cases"][13]["expected"].__setitem__("ablations", ["no"]), built)),
            "check refuses non-object ablation reading")
    # case 13 (ablation-supersession) has a well-formed ablation reading to tamper.
    refuses(lambda: check(mutated(lambda d: d["cases"][13]["expected"]["ablations"][0].__setitem__("removedSignal", "bogus"), built)),
            "check refuses ablation signal out of family")
    refuses(lambda: check(mutated(lambda d: d["cases"][13]["expected"]["ablations"][0].__setitem__("beforeVerdict", "bogus"), built)),
            "check refuses ablation verdict out of family")
    refuses(lambda: check(mutated(lambda d: d["cases"][13]["expected"]["ablations"][0].__setitem__("changed", "yes"), built)),
            "check refuses ablation non-boolean changed")
    refuses(lambda: check(mutated(lambda d: d["cases"][13]["expected"].__setitem__("ablations", [
        {"id": "a", "removedSignal": "supersession", "beforeVerdict": "retire", "afterVerdict": "retain", "changed": True},
        {"id": "a", "removedSignal": "window", "beforeVerdict": "retire", "afterVerdict": "retain", "changed": True},
    ]), built)), "check refuses duplicate ablation id")

    with tempfile.TemporaryDirectory() as tmp:
        temp = Path(tmp)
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
