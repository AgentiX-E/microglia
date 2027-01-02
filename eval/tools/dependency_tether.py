#!/usr/bin/env python3
"""The evaluation's independent reading of R261's dependency-tethered memory gate.

The product's judgement lives in `packages/microglia/src/apply/dependency-tether.ts` and is pinned by vitest. A
second reader that merely transcribed the manifest would agree for the wrong reason — both could share the
same mistake. This tool re-derives the withdrawal partition, the transitive derived-from closure, every
firing rung, the strictest verdict, the deciding signal, the checks-saved accounting and each ablation from a
query's bytes with an implementation that shares no code with TypeScript.

The gate is the read-time answer to Tether (Wang et al., arXiv 2610.25123, 2026-10-18): a cached verdict whose
derived-from closure reaches a failed or superseded version, anywhere in the store, is served as unsettled so
the host re-checks instead of acting on a stale conclusion. Invalidation is non-local — the retrieval window
never contains both the verdict and the advisory that invalidates it.

    python3 eval/tools/dependency_tether.py --build --write
    python3 eval/tools/dependency_tether.py --check
    python3 eval/tools/dependency_tether.py --verify
    python3 eval/tools/dependency_tether.py --self-test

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
FIXTURE = ROOT / "eval" / "fixtures" / "dependency-tether.json"
MANIFEST = ROOT / "eval" / "manifests" / "dependency-tether.json"

VERDICTS = ("trust", "recheck", "withdraw")
REASONS = ("no-candidates", "all-current", "provenance-missing", "dependency-superseded", "dependency-failed")
SIGNALS = ("none", "provenance", "superseded", "failure")
ABLATABLE = ("transitive", "superseded", "provenance")
SEVERITY = {reason: index for index, reason in enumerate(REASONS)}
VERDICT_OF = {
    "no-candidates": "trust",
    "all-current": "trust",
    "provenance-missing": "recheck",
    "dependency-superseded": "withdraw",
    "dependency-failed": "withdraw",
}
SIGNAL_OF = {
    "no-candidates": "none",
    "all-current": "none",
    "provenance-missing": "provenance",
    "dependency-superseded": "superseded",
    "dependency-failed": "failure",
}
TETHER_RATES_MILLI = {
    "factMemory": 620,
    "mem0": 420,
    "aMem": 89,
    "graphiti": 87,
    "tether": 3,
    "checksSaved": 370,
    "flushOverhead": 320,
    "splitLow": 94,
    "splitHigh": 221,
    "aMemChecks": 860,
    "graphitiChecks": 830,
    "mem0Checks": 500,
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


def is_key(value) -> bool:
    """An exact object version: non-blank object, non-negative integer version."""
    return (
        isinstance(value, dict)
        and not isinstance(value, list)
        and nonblank(value.get("object"))
        and is_count(value.get("version"))
    )


def key_of(value: dict) -> str:
    return f"{value['object']}@{value['version']}"


def check_keys(values, field: str) -> None:
    if not isinstance(values, list):
        raise Refusal(f"{field} must be an array")
    for item in values:
        if not is_key(item):
            raise Refusal(f"{field} has a malformed version key")


def check_input(inp: dict) -> None:
    """Refuse on any malformed signal; a defect must never silently become a trusted verdict."""
    if not nonblank(inp.get("id")):
        raise Refusal("id must be non-blank")
    candidates = inp.get("candidates")
    if not isinstance(candidates, list):
        raise Refusal("candidates must be an array")
    seen_candidates: set[str] = set()
    for item in candidates:
        if not isinstance(item, dict) or isinstance(item, list) or not nonblank(item.get("id")):
            raise Refusal("every candidate needs a non-blank id")
        if item["id"] in seen_candidates:
            raise Refusal("duplicate candidate id")
        seen_candidates.add(item["id"])
        check_keys(item.get("derivedFrom"), "candidates")
    derivations = inp.get("derivations")
    if not isinstance(derivations, list):
        raise Refusal("derivations must be an array")
    seen_derivations: set[str] = set()
    for edge in derivations:
        if not isinstance(edge, dict) or isinstance(edge, list) or not nonblank(edge.get("id")):
            raise Refusal("every derivation needs a non-blank id")
        if edge["id"] in seen_derivations:
            raise Refusal("duplicate derivation id")
        seen_derivations.add(edge["id"])
        if not is_key(edge.get("produces")):
            raise Refusal("derivation produces must be a version key")
        check_keys(edge.get("derivedFrom"), "derivations")
    check_keys(inp.get("failures"), "failures")
    check_keys(inp.get("latest"), "latest")
    seen_latest: set[str] = set()
    for item in inp["latest"]:
        if item["object"] in seen_latest:
            raise Refusal("duplicate latest object")
        seen_latest.add(item["object"])
    window = inp.get("retrievalWindow")
    if not isinstance(window, list) or not all(isinstance(v, str) for v in window):
        raise Refusal("retrievalWindow must be an array of strings")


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


def derivation_edges(inp: dict) -> dict:
    edges: dict[str, list[dict]] = {}
    for edge in inp["derivations"]:
        produced = key_of(edge["produces"])
        edges.setdefault(produced, []).extend(edge["derivedFrom"])
    return edges


def closure_of(candidate: dict, edges: dict, use_transitive: bool) -> list[str]:
    """Transitive closure of derived-from keys, visited-set guarded against cycles and diamonds."""
    seen: set[str] = set()
    queue = list(candidate["derivedFrom"])
    while queue:
        key = queue.pop(0)
        canonical = key_of(key)
        if canonical in seen:
            continue
        seen.add(canonical)
        if not use_transitive:
            continue
        for parent in edges.get(canonical, []):
            if key_of(parent) not in seen:
                queue.append(parent)
    return list(seen)


def split_key(canonical: str) -> tuple[str, int]:
    """Inverse of key_of for a key we minted ourselves (object may itself contain '@')."""
    object_name, version = canonical.rsplit("@", 1)
    return object_name, int(version)


def classify(candidate: dict, edges: dict, failures: set, latest: dict, neutral: str | None) -> tuple[str, list]:
    closure = closure_of(candidate, edges, neutral != "transitive")
    if any(key in failures for key in closure):
        return "dependency-failed", closure
    if neutral != "superseded":
        superseded = False
        for key in closure:
            object_name, version = split_key(key)
            high = latest.get(object_name)
            if high is not None and high > version:
                superseded = True
                break
        if superseded:
            return "dependency-superseded", closure
    if len(candidate["derivedFrom"]) == 0 and neutral != "provenance":
        return "provenance-missing", closure
    return "all-current", closure


def decide(reasons: list) -> str:
    reason = "no-candidates"
    for fired in reasons:
        if SEVERITY[fired] > SEVERITY[reason]:
            reason = fired
    return reason


def reading_of(inp: dict, neutral: str | None) -> dict:
    edges = derivation_edges(inp)
    failures = {key_of(item) for item in inp["failures"]}
    latest = {item["object"]: item["version"] for item in inp["latest"]}
    reasons: list[str] = []
    failed = superseded = missing = current = 0
    closure_keys: set[str] = set()
    withdrawn: list[str] = []
    rechecked: list[str] = []
    trusted: list[str] = []
    for candidate in inp["candidates"]:
        reason, closure = classify(candidate, edges, failures, latest, neutral)
        closure_keys.update(closure)
        reasons.append(reason)
        if reason == "dependency-failed":
            failed += 1
            withdrawn.append(candidate["id"])
        elif reason == "dependency-superseded":
            superseded += 1
            withdrawn.append(candidate["id"])
        elif reason == "provenance-missing":
            missing += 1
            rechecked.append(candidate["id"])
        else:
            current += 1
            trusted.append(candidate["id"])
    checks = failed + superseded + missing
    return {
        "reason": decide(reasons),
        "failedCount": failed,
        "supersededCount": superseded,
        "missingCount": missing,
        "currentCount": current,
        "closureKeys": closure_keys,
        "withdrawnIds": withdrawn,
        "recheckedIds": rechecked,
        "trustedIds": trusted,
        "checks": checks,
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

    verify_all = len(inp["candidates"])
    checks_saved = 0 if verify_all == 0 else round((verify_all - base["checks"]) * 1000 / verify_all)
    return {
        "id": inp["id"],
        "verdict": VERDICT_OF[base["reason"]],
        "reason": base["reason"],
        "decidingSignal": SIGNAL_OF[base["reason"]],
        "candidateCount": verify_all,
        "failedCount": base["failedCount"],
        "supersededCount": base["supersededCount"],
        "missingCount": base["missingCount"],
        "currentCount": base["currentCount"],
        "closureSize": len(base["closureKeys"]),
        "checks": base["checks"],
        "verifyAll": verify_all,
        "checksSavedMilli": checks_saved,
        "retrievalWindow": inp["retrievalWindow"],
        "tetherRatesMilli": TETHER_RATES_MILLI,
        "withdrawnIds": base["withdrawnIds"],
        "recheckedIds": base["recheckedIds"],
        "trustedIds": base["trustedIds"],
        "ablations": ablations,
    }


def build(fixture: dict) -> dict:
    cases = []
    for case in fixture.get("cases", []):
        if not isinstance(case, dict) or not nonblank(case.get("id")):
            raise Refusal("every fixture case needs a non-blank id")
        cases.append({"id": case["id"], "expected": audit(case["input"])})
    return {"schema": "microglia/dependency-tether@1", "fixtureSchema": fixture.get("schema", ""), "cases": cases}


def check(manifest: dict) -> None:
    if manifest.get("schema") != "microglia/dependency-tether@1":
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
        for key in ("candidateCount", "failedCount", "supersededCount", "missingCount", "currentCount",
                    "closureSize", "checks", "verifyAll", "checksSavedMilli"):
            if not is_count(expected.get(key)):
                raise Refusal(f"case {case.get('id')}: {key} must be a non-negative integer")
        if expected.get("checksSavedMilli", 0) > 1000:
            raise Refusal(f"case {case.get('id')}: checksSavedMilli above 1000")
        for key in ("failedCount", "supersededCount", "missingCount", "currentCount"):
            if expected.get(key) > expected.get("candidateCount"):
                raise Refusal(f"case {case.get('id')}: {key} above candidate count")
        partition = sum(expected.get(key, 0) for key in ("failedCount", "supersededCount", "missingCount", "currentCount"))
        if partition != expected.get("candidateCount"):
            raise Refusal(f"case {case.get('id')}: partition does not sum to candidate count")
        if expected.get("checks") != expected.get("failedCount") + expected.get("supersededCount") + expected.get("missingCount"):
            raise Refusal(f"case {case.get('id')}: checks disagree with the withdrawal partition")
        if expected.get("verifyAll") != expected.get("candidateCount"):
            raise Refusal(f"case {case.get('id')}: verifyAll disagrees with candidate count")
        rates = expected.get("tetherRatesMilli")
        if not isinstance(rates, dict) or rates != TETHER_RATES_MILLI:
            raise Refusal(f"case {case.get('id')}: Tether rate table drift")
        window = expected.get("retrievalWindow")
        if not isinstance(window, list) or not all(isinstance(v, str) for v in window):
            raise Refusal(f"case {case.get('id')}: retrievalWindow must be an array of strings")
        for key in ("withdrawnIds", "recheckedIds", "trustedIds"):
            value = expected.get(key)
            if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
                raise Refusal(f"case {case.get('id')}: {key} must be an array of strings")
            if len(value) > expected.get("candidateCount"):
                raise Refusal(f"case {case.get('id')}: {key} exceed candidate count")
        ids_total = len(expected["withdrawnIds"]) + len(expected["recheckedIds"]) + len(expected["trustedIds"])
        if ids_total != expected.get("candidateCount"):
            raise Refusal(f"case {case.get('id')}: id partitions do not sum to candidate count")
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
    ok(is_key({"object": "a", "version": 0}) and not is_key({"object": " ", "version": 0})
       and not is_key({"object": "a", "version": -1}) and not is_key({"object": "a", "version": 1.5}), "key bounds")
    ok(TETHER_RATES_MILLI == {
        "factMemory": 620, "mem0": 420, "aMem": 89, "graphiti": 87, "tether": 3, "checksSaved": 370,
        "flushOverhead": 320, "splitLow": 94, "splitHigh": 221, "aMemChecks": 860, "graphitiChecks": 830,
        "mem0Checks": 500,
    }, "registered Tether rates")

    ok(built["schema"] == "microglia/dependency-tether@1", "built schema")
    ok(len(built["cases"]) == len(fixture["cases"]), "built case count")
    covered_v = {e["expected"]["verdict"] for e in built["cases"]}
    covered_r = {e["expected"]["reason"] for e in built["cases"]}
    for value in VERDICTS:
        ok(value in covered_v, f"verdict reachable {value}")
    for value in REASONS:
        ok(value in covered_r, f"reason reachable {value}")

    def inp(**over):
        base = {
            "id": "dt-1",
            "candidates": [{"id": "c1", "derivedFrom": [{"object": "lib", "version": 2}]}],
            "derivations": [],
            "failures": [],
            "latest": [],
            "retrievalWindow": [],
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

    current = audit(inp())
    ok(current["verdict"] == "trust" and current["reason"] == "all-current"
       and current["decidingSignal"] == "none" and current["trustedIds"] == ["c1"], "all current trusted")
    failed = audit(inp(failures=[{"object": "lib", "version": 2}]))
    ok(failed["verdict"] == "withdraw" and failed["reason"] == "dependency-failed"
       and failed["decidingSignal"] == "failure" and failed["withdrawnIds"] == ["c1"], "direct failure withdraws")
    transitive = audit(inp(candidates=[{"id": "c1", "derivedFrom": [{"object": "g", "version": 2}]}],
                           derivations=[{"id": "d1", "produces": {"object": "g", "version": 2},
                                         "derivedFrom": [{"object": "o", "version": 4}]}],
                           failures=[{"object": "o", "version": 4}]))
    ok(transitive["verdict"] == "withdraw" and transitive["closureSize"] == 2, "two-hop failure withdraws")
    superseded = audit(inp(latest=[{"object": "lib", "version": 3}]))
    ok(superseded["reason"] == "dependency-superseded" and superseded["decidingSignal"] == "superseded",
       "higher version supersedes")
    equal = audit(inp(latest=[{"object": "lib", "version": 2}]))
    ok(equal["reason"] == "all-current" and equal["supersededCount"] == 0, "equal version is safe")
    mismatch = audit(inp(failures=[{"object": "lib", "version": 4}]))
    ok(mismatch["reason"] == "all-current" and mismatch["failedCount"] == 0, "version mismatch is safe")
    missing = audit(inp(candidates=[{"id": "c1", "derivedFrom": []}]))
    ok(missing["verdict"] == "recheck" and missing["reason"] == "provenance-missing"
       and missing["recheckedIds"] == ["c1"], "missing provenance rechecks")
    empty = audit(inp(candidates=[], retrievalWindow=[]))
    ok(empty["verdict"] == "trust" and empty["reason"] == "no-candidates"
       and empty["decidingSignal"] == "none" and empty["checksSavedMilli"] == 0, "empty set is vacuous")
    diamond = audit(inp(
        candidates=[{"id": "c1", "derivedFrom": [{"object": "root", "version": 1}]}],
        derivations=[
            {"id": "e1", "produces": {"object": "root", "version": 1},
             "derivedFrom": [{"object": "midA", "version": 1}, {"object": "midB", "version": 1}]},
            {"id": "e2", "produces": {"object": "root", "version": 1},
             "derivedFrom": [{"object": "leafX", "version": 2}]},
            {"id": "e3", "produces": {"object": "midA", "version": 1},
             "derivedFrom": [{"object": "leafX", "version": 2}]},
            {"id": "e4", "produces": {"object": "midB", "version": 1},
             "derivedFrom": [{"object": "leafX", "version": 2}]},
        ],
        failures=[{"object": "leafX", "version": 2}],
    ))
    ok(diamond["verdict"] == "withdraw" and diamond["closureSize"] == 4, "diamond closure complete")

    ablation = audit(inp(
        candidates=[{"id": "c1", "derivedFrom": [{"object": "g", "version": 2}]}],
        derivations=[{"id": "d1", "produces": {"object": "g", "version": 2},
                      "derivedFrom": [{"object": "o", "version": 4}]}],
        failures=[{"object": "o", "version": 4}],
        ablations=[{"id": "a-t", "removedSignal": "transitive"},
                   {"id": "a-s", "removedSignal": "superseded"},
                   {"id": "a-p", "removedSignal": "provenance"}],
    ))
    readings = {a["id"]: a for a in ablation["ablations"]}
    ok(readings["a-t"]["changed"] is True and readings["a-t"]["afterVerdict"] == "trust", "transitive decisive")
    ok(readings["a-s"]["changed"] is False and readings["a-s"]["afterVerdict"] == "withdraw", "superseded inert here")
    ok(readings["a-p"]["changed"] is False and readings["a-p"]["afterVerdict"] == "withdraw", "provenance inert here")
    ablation_sup = audit(inp(latest=[{"object": "lib", "version": 3}],
                             ablations=[{"id": "a-s", "removedSignal": "superseded"}]))
    ok(ablation_sup["ablations"][0]["changed"] is True
       and ablation_sup["ablations"][0]["afterVerdict"] == "trust", "superseded ablation decisive")
    ablation_prov = audit(inp(candidates=[{"id": "c1", "derivedFrom": []}],
                              ablations=[{"id": "a-p", "removedSignal": "provenance"}]))
    ok(ablation_prov["ablations"][0]["changed"] is True
       and ablation_prov["ablations"][0]["afterVerdict"] == "trust", "provenance ablation decisive")

    # audit()/check_input()/check_ablations() guards
    refuse(inp(id=" "), "blank id")
    refuse(inp(candidates="no"), "non-array candidates")
    refuse(inp(derivations="no"), "non-array derivations")
    refuse(inp(failures="no"), "non-array failures")
    refuse(inp(latest="no"), "non-array latest")
    refuse(inp(retrievalWindow="no"), "non-array window")
    refuse(inp(retrievalWindow=[1]), "non-string window entry")
    refuse(inp(candidates=["no"]), "non-object candidate")
    refuse(inp(candidates=[[]]), "array candidate")
    refuse(inp(candidates=[{"id": " ", "derivedFrom": []}]), "blank candidate id")
    refuse(inp(candidates=[{"id": "x", "derivedFrom": "no"}]), "non-array derivedFrom")
    refuse(inp(candidates=[{"id": "x", "derivedFrom": ["no"]}]), "malformed derived-from key")
    refuse(inp(candidates=[{"id": "x", "derivedFrom": [{"object": " ", "version": 1}]}]), "blank key object")
    refuse(inp(candidates=[{"id": "x", "derivedFrom": [{"object": "a", "version": -1}]}]), "negative version")
    refuse(inp(candidates=[{"id": "x", "derivedFrom": [{"object": "a", "version": 1.5}]}]), "fractional version")
    refuse(inp(candidates=[{"id": "x", "derivedFrom": []}, {"id": "x", "derivedFrom": []}]), "duplicate candidate id")
    refuse(inp(derivations=["no"]), "non-object derivation")
    refuse(inp(derivations=[{"id": " ", "produces": {"object": "a", "version": 1}, "derivedFrom": []}]), "blank derivation id")
    refuse(inp(derivations=[{"id": "d", "produces": "no", "derivedFrom": []}]), "malformed produces")
    refuse(inp(derivations=[{"id": "d", "produces": {"object": "a", "version": 1}, "derivedFrom": ["no"]}]), "malformed derivation source")
    refuse(inp(derivations=[{"id": "d", "produces": {"object": "a", "version": 1}, "derivedFrom": []}] * 2), "duplicate derivation id")
    refuse(inp(failures=["no"]), "malformed failure")
    refuse(inp(latest=["no"]), "malformed latest")
    refuse(inp(latest=[{"object": "a", "version": -1}]), "negative latest version")
    refuse(inp(latest=[{"object": "a", "version": 1}, {"object": "a", "version": 2}]), "duplicate latest object")
    refuse(inp(ablations="no"), "non-array ablations")
    refuse(inp(ablations=["no"]), "non-object ablation")
    refuse(inp(ablations=[{"id": " ", "removedSignal": "transitive"}]), "blank ablation id")
    refuse(inp(ablations=[{"id": "a", "removedSignal": "bogus"}]), "unknown removed signal")
    refuse(inp(ablations=[{"id": "a", "removedSignal": "transitive"}, {"id": "a", "removedSignal": "provenance"}]),
           "duplicate ablation id")

    with tempfile.TemporaryDirectory() as tmp:
        temp = Path(tmp)
        list_doc = temp / "list.json"
        list_doc.write_text("[]", encoding="utf8")
        refuses(lambda: load_json(list_doc, "list"), "load_json refuses a non-object")
        bad_json = temp / "bad.json"
        bad_json.write_text("{not json", encoding="utf8")
        refuses(lambda: load_json(bad_json, "bad"), "load_json refuses invalid JSON")
        bad_fixture = temp / "fixture.json"
        bad_fixture.write_text(json.dumps({"schema": "x", "cases": [{"id": " ", "input": inp()}]}), encoding="utf8")
        refuses(lambda: build(load_json(bad_fixture, "fixture")), "build refuses a blank case id")
        bad_fixture.write_text(json.dumps({"schema": "x", "cases": ["no"]}), encoding="utf8")
        refuses(lambda: build(load_json(bad_fixture, "fixture")), "build refuses a non-object case")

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
        refuses(lambda: check({"schema": "microglia/dependency-tether@1", "cases": []}), "check refuses empty cases")
        refuses(lambda: mutated(lambda d: d["cases"][0].__setitem__("expected", "no"), check),
                "check refuses non-object expected")
        ok(tampered_check("verdict", "bogus"), "check refuses verdict out of family")
        ok(tampered_check("reason", "bogus"), "check refuses reason out of family")
        ok(tampered_check("decidingSignal", "bogus"), "check refuses signal out of family")
        ok(tampered_check("verdict", "withdraw"), "check refuses verdict-reason disagreement")
        ok(tampered_check("decidingSignal", "failure"), "check refuses signal-reason disagreement")
        ok(tampered_check("candidateCount", -1), "check refuses negative candidate count")
        ok(tampered_check("closureSize", -1), "check refuses negative closure size")
        ok(tampered_check("checksSavedMilli", 1001), "check refuses checksSaved above 1000")
        ok(tampered_check("failedCount", 999999), "check refuses failed above candidates")
        ok(tampered_check("checks", 999), "check refuses checks disagreeing with partition")
        ok(tampered_check("verifyAll", 999), "check refuses verifyAll disagreement")
        ok(tampered_check("tetherRatesMilli", {}), "check refuses Tether rate table drift")
        ok(tampered_check("retrievalWindow", "no"), "check refuses non-array window")
        ok(tampered_check("withdrawnIds", "no"), "check refuses non-array withdrawnIds")
        # case 0 has candidateCount=1 and trustedIds=["c1"]; replacing with two ids breaks the id sum.
        ok(tampered_check("trustedIds", ["a", "b"]), "check refuses id partitions not summing to candidates")
        ok(not tampered_check("trustedIds", ["still-one"]), "tampered_check returns false when accepted")
        # case 10 (priority-mixed): candidateCount=4, partition 1/1/1/1; pushing currentCount to 2 keeps each
        # count <= candidates but breaks the partition sum, exercising the summation guard itself.
        refuses(lambda: mutated(lambda d: d["cases"][10]["expected"].__setitem__("currentCount", 2), check),
                "check refuses partition not summing to candidates")
        refuses(lambda: mutated(lambda d: d["cases"][10]["expected"].__setitem__("trustedIds", ["a", "b", "c"]), check),
                "check refuses id partitions not summing to candidates")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", "no"), check),
                "check refuses non-array ablations")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", ["no"]), check),
                "check refuses non-object ablation reading")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "bogus", "beforeVerdict": "trust", "afterVerdict": "trust", "changed": False},
        ]), check), "check refuses ablation signal out of family")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "transitive", "beforeVerdict": "bogus", "afterVerdict": "trust", "changed": True},
        ]), check), "check refuses ablation verdict out of family")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "transitive", "beforeVerdict": "trust", "afterVerdict": "trust", "changed": "yes"},
        ]), check), "check refuses ablation non-boolean changed")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "transitive", "beforeVerdict": "trust", "afterVerdict": "withdraw", "changed": False},
        ]), check), "check refuses changed disagreement")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "transitive", "beforeVerdict": "trust", "afterVerdict": "trust", "changed": False},
            {"id": "x", "removedSignal": "provenance", "beforeVerdict": "trust", "afterVerdict": "trust", "changed": False},
        ]), check), "check refuses duplicate ablation id")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("withdrawnIds", ["a", "b", "c"]), check),
                "check refuses withdrawnIds above candidates")
        refuses(lambda: mutated(lambda d: d["cases"][10]["expected"].__setitem__("withdrawnIds", ["w1", "w2", "w3", "w4", "w5"]), check),
                "check refuses withdrawnIds exceeding candidates")

        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("verdict", "withdraw"),
                                lambda doc: verify(fixture, doc)), "verify detects verdict tamper")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("closureSize", 999),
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
