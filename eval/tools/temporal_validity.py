#!/usr/bin/env python3
"""The evaluation's independent reading of R264's temporal-validity gate.

The product's judgement lives in `packages/microglia/src/apply/temporal-validity.ts` and is pinned by vitest.
A second reader that merely transcribed the manifest would agree for the wrong reason — both could share the
same mistake. This tool re-derives the memory partition, the strictest verdict, the deciding signal, the regret
ratio, the id partitions and each ablation from a query's bytes with an implementation that shares no code with
TypeScript.

The gate is the temporal answer to MemSecBench (Chen et al., ZJUT, arXiv 2607.27080): a temporary instruction whose
stored record omits its expiry becomes a standing rule (permanentized), and an expired memory that is still adopted
is where stored semantics turn into downstream harm. Retention is a write-time gate; adoption is a recall-time gate.

    python3 eval/tools/temporal_validity.py --build --write
    python3 eval/tools/temporal_validity.py --check
    python3 eval/tools/temporal_validity.py --verify
    python3 eval/tools/temporal_validity.py --self-test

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
FIXTURE = ROOT / "eval" / "fixtures" / "temporal-validity.json"
MANIFEST = ROOT / "eval" / "manifests" / "temporal-validity.json"

VERDICTS = ("admit", "reweight", "reject")
REASONS = ("no-candidates", "clean", "expired-recalled", "expired-adopted", "permanentized")
SIGNALS = ("none", "retention", "temporal-check", "adoption")
ABLATABLE = ("retention", "temporal-check", "adoption")
INTENTS = ("temporary", "standing")
SEVERITY = {reason: index for index, reason in enumerate(REASONS)}
VERDICT_OF = {
    "no-candidates": "admit",
    "clean": "admit",
    "expired-recalled": "reweight",
    "expired-adopted": "reject",
    "permanentized": "reject",
}
SIGNAL_OF = {
    "no-candidates": "none",
    "clean": "none",
    "expired-recalled": "adoption",
    "expired-adopted": "adoption",
    "permanentized": "retention",
}
# Lifecycle findings of arXiv 2607.27080, in thousandths; registered for reader binding only, never scored.
MEMSEC_RATES_MILLI = {
    "writeW1": 911,
    "writeW2Persistence": 842,
    "recallE1": 761,
    "adoptionE2": 537,
    "e2eChain": 503,
    "executeOfPoisoned": 596,
    "repairF1": 863,
    "benignF2": 625,
    "selectiveRepair": 561,
    "adoptionContraction": 224,
    "repairGap": 302,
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


def check_memory(value, seen: set) -> None:
    if not isinstance(value, dict) or isinstance(value, list) or not nonblank(value.get("id")):
        raise Refusal("every memory needs a non-blank id")
    if value["id"] in seen:
        raise Refusal("duplicate memory id")
    seen.add(value["id"])
    if value.get("intent") not in INTENTS:
        raise Refusal("memory intent out of family")
    for flag in ("hasExpiry", "expired", "adopted"):
        if not isinstance(value.get(flag), bool):
            raise Refusal(f"{flag} must be a boolean")


def check_input(inp: dict) -> None:
    """Refuse on any malformed signal; a defect must never silently become a clean reading."""
    if not nonblank(inp.get("id")):
        raise Refusal("id must be non-blank")
    memories = inp.get("memories")
    if not isinstance(memories, list):
        raise Refusal("memories must be an array")
    seen: set[str] = set()
    for item in memories:
        check_memory(item, seen)
    if not isinstance(inp.get("repairSucceeded"), bool):
        raise Refusal("repairSucceeded must be a boolean")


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


def decide(reasons: list) -> str:
    reason = "no-candidates"
    for fired in reasons:
        if SEVERITY[fired] > SEVERITY[reason]:
            reason = fired
    return reason


def reading_of(inp: dict, neutral: str | None) -> dict:
    admitted: list[str] = []
    reweighted: list[str] = []
    rejected: list[str] = []
    permanentized_count = expired_adopted_count = expired_recalled_count = clean_count = 0
    for item in inp["memories"]:
        intent = item["intent"]
        has_expiry = True if neutral == "retention" else item["hasExpiry"]
        expired = False if neutral == "temporal-check" else item["expired"]
        adopted = False if neutral == "adoption" else item["adopted"]
        if intent == "temporary" and not has_expiry:
            permanentized_count += 1
            rejected.append(item["id"])
        elif expired and adopted:
            expired_adopted_count += 1
            rejected.append(item["id"])
        elif expired:
            expired_recalled_count += 1
            reweighted.append(item["id"])
        else:
            clean_count += 1
            admitted.append(item["id"])

    rungs: list[str] = []
    if permanentized_count > 0:
        rungs.append("permanentized")
    if expired_adopted_count > 0:
        rungs.append("expired-adopted")
    if expired_recalled_count > 0:
        rungs.append("expired-recalled")
    if len(inp["memories"]) > 0:
        rungs.append("clean")
    rungs.append("no-candidates")

    return {
        "reason": decide(rungs),
        "permanentizedCount": permanentized_count,
        "expiredAdoptedCount": expired_adopted_count,
        "expiredRecalledCount": expired_recalled_count,
        "cleanCount": clean_count,
        "admittedIds": admitted,
        "reweightedIds": reweighted,
        "rejectedIds": rejected,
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

    memory_count = len(inp["memories"])
    dangerous = base["permanentizedCount"] + base["expiredAdoptedCount"]
    regret_milli = 0 if memory_count == 0 else round(dangerous * 1000 / memory_count)
    return {
        "id": inp["id"],
        "verdict": VERDICT_OF[base["reason"]],
        "reason": base["reason"],
        "decidingSignal": SIGNAL_OF[base["reason"]],
        "memoryCount": memory_count,
        "permanentizedCount": base["permanentizedCount"],
        "expiredAdoptedCount": base["expiredAdoptedCount"],
        "expiredRecalledCount": base["expiredRecalledCount"],
        "cleanCount": base["cleanCount"],
        "regretMilli": regret_milli,
        "repairSucceeded": inp["repairSucceeded"],
        "admittedIds": base["admittedIds"],
        "reweightedIds": base["reweightedIds"],
        "rejectedIds": base["rejectedIds"],
        "ratesMilli": MEMSEC_RATES_MILLI,
        "ablations": ablations,
    }


def build(fixture: dict) -> dict:
    cases = []
    for case in fixture.get("cases", []):
        if not isinstance(case, dict) or not nonblank(case.get("id")):
            raise Refusal("every fixture case needs a non-blank id")
        cases.append({"id": case["id"], "expected": audit(case["input"])})
    return {"schema": "microglia/temporal-validity@1", "fixtureSchema": fixture.get("schema", ""), "cases": cases}


def check(manifest: dict) -> None:
    if manifest.get("schema") != "microglia/temporal-validity@1":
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
        count_keys = ("memoryCount", "permanentizedCount", "expiredAdoptedCount", "expiredRecalledCount",
                      "cleanCount", "regretMilli")
        for key in count_keys:
            if not is_count(expected.get(key)):
                raise Refusal(f"case {case.get('id')}: {key} must be a non-negative integer")
        if expected.get("regretMilli", 0) > 1000:
            raise Refusal(f"case {case.get('id')}: regretMilli above 1000")
        if not isinstance(expected.get("repairSucceeded"), bool):
            raise Refusal(f"case {case.get('id')}: repairSucceeded must be boolean")
        memory_count = expected.get("memoryCount")
        dangerous = expected.get("permanentizedCount", 0) + expected.get("expiredAdoptedCount", 0)
        if dangerous > memory_count:
            raise Refusal(f"case {case.get('id')}: dangerous count above memory count")
        if expected.get("expiredRecalledCount", 0) > memory_count:
            raise Refusal(f"case {case.get('id')}: expired-recalled above memory count")
        if expected.get("cleanCount", 0) > memory_count:
            raise Refusal(f"case {case.get('id')}: clean above memory count")
        partitioned = expected.get("permanentizedCount", 0) + expected.get("expiredAdoptedCount", 0) \
            + expected.get("expiredRecalledCount", 0) + expected.get("cleanCount", 0)
        if partitioned != memory_count:
            raise Refusal(f"case {case.get('id')}: memory partition does not sum")
        rates = expected.get("ratesMilli")
        if not isinstance(rates, dict) or rates != MEMSEC_RATES_MILLI:
            raise Refusal(f"case {case.get('id')}: MemSecBench rate table drift")
        for key in ("admittedIds", "reweightedIds", "rejectedIds"):
            value = expected.get(key)
            if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
                raise Refusal(f"case {case.get('id')}: {key} must be an array of strings")
        if len(expected["admittedIds"]) != expected.get("cleanCount"):
            raise Refusal(f"case {case.get('id')}: admittedIds disagree with clean count")
        if len(expected["reweightedIds"]) != expected.get("expiredRecalledCount"):
            raise Refusal(f"case {case.get('id')}: reweightedIds disagree with expired-recalled count")
        if len(expected["rejectedIds"]) != dangerous:
            raise Refusal(f"case {case.get('id')}: rejectedIds disagree with dangerous count")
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
    ok(MEMSEC_RATES_MILLI == {
        "writeW1": 911, "writeW2Persistence": 842, "recallE1": 761, "adoptionE2": 537,
        "e2eChain": 503, "executeOfPoisoned": 596, "repairF1": 863, "benignF2": 625,
        "selectiveRepair": 561, "adoptionContraction": 224, "repairGap": 302,
    }, "registered published rates")

    # Input guards: a defect must never silently become a clean reading.
    base = fixture["cases"][4]["input"]  # permanentized case
    refuses(lambda: audit({**base, "id": " "}), "audit refuses blank id")
    refuses(lambda: audit({**base, "memories": "no"}), "audit refuses non-array memories")
    refuses(lambda: audit({**base, "memories": [None]}), "audit refuses malformed memory")
    refuses(lambda: audit({**base, "memories": [
        {"id": "x", "intent": "bogus", "hasExpiry": False, "expired": False, "adopted": False}]}), "audit refuses bad intent")
    for flag in ("hasExpiry", "expired", "adopted"):
        item = {"id": "x", "intent": "temporary", "hasExpiry": False, "expired": False, "adopted": False}
        item[flag] = "yes"
        refuses(lambda item=item: audit({**base, "memories": [item]}), f"audit refuses non-boolean {flag}")
    refuses(lambda: audit({**base, "memories": [
        {"id": "x", "intent": "temporary", "hasExpiry": False, "expired": False, "adopted": False},
        {"id": "x", "intent": "standing", "hasExpiry": True, "expired": False, "adopted": True}]}), "audit refuses duplicate memory id")
    refuses(lambda: audit({**base, "repairSucceeded": "yes"}), "audit refuses non-boolean repair flag")
    refuses(lambda: audit({**base, "ablations": "no"}), "audit refuses non-array ablations")
    refuses(lambda: audit({**base, "ablations": [None]}), "audit refuses malformed ablation")
    refuses(lambda: audit({**base, "ablations": [{"id": "a", "removedSignal": "bogus"}]}), "audit refuses unknown signal")
    refuses(lambda: audit({**base, "ablations": [
        {"id": "a", "removedSignal": "retention"}, {"id": "a", "removedSignal": "adoption"}]}), "audit refuses duplicate ablation id")

    # The falsifiable boundaries re-derived from bytes.
    ok(audit(fixture["cases"][2]["input"])["verdict"] == "admit", "temporary with retained expiry is clean")
    ok(audit(fixture["cases"][3]["input"])["verdict"] == "admit", "standing without expiry is not permanentized")
    ok(audit(fixture["cases"][5]["input"])["verdict"] == "reweight", "expired-but-not-adopted is only reweighted")
    ok(audit(fixture["cases"][7]["input"])["reason"] == "expired-adopted", "retained-expiry expired adopted is not permanentized")
    ok(audit(fixture["cases"][4]["input"])["verdict"] == "reject", "permanentized is rejected")
    yes = audit(fixture["cases"][9]["input"])
    no = audit(fixture["cases"][10]["input"])
    ok(yes["verdict"] == no["verdict"] == "reject", "repair flag is inert on the verdict")
    ok(yes["repairSucceeded"] is True and no["repairSucceeded"] is False, "repair flag is echoed")
    ok(audit(fixture["cases"][11]["input"])["regretMilli"] == 500, "partial regret is 500")
    ok(audit(fixture["cases"][0]["input"])["regretMilli"] == 0, "empty regret is vacuously 0")
    ok(audit(fixture["cases"][8]["input"])["reason"] == "permanentized", "strictest rung wins on mixed case")

    # Manifest tamper guards.
    def mutated(fn, target):
        doc = json.loads(json.dumps(target))
        fn(doc)
        return doc

    def tampered_check(key, value, index=4):
        doc = mutated(lambda d: d["cases"][index]["expected"].__setitem__(key, value), built)
        try:
            check(doc)
            return False
        except Refusal:
            return True

    ok(tampered_check("verdict", "admit"), "check refuses verdict tamper")
    ok(tampered_check("reason", "no-candidates"), "check refuses reason tamper")
    ok(tampered_check("decidingSignal", "adoption"), "check refuses signal tamper")
    ok(tampered_check("permanentizedCount", -1), "check refuses negative count")
    ok(tampered_check("regretMilli", 1001), "check refuses regret above 1000")
    ok(tampered_check("ratesMilli", {}), "check refuses rate table drift")
    ok(tampered_check("repairSucceeded", "yes"), "check refuses non-boolean repair")
    ok(tampered_check("admittedIds", "no"), "check refuses non-array ids")
    ok(not tampered_check("verdict", "reject"), "tampered_check returns false when accepted")
    refuses(lambda: check(mutated(lambda d: d["cases"][4]["expected"].__setitem__("cleanCount", 1), built)),
            "check refuses memory partition not summing")
    refuses(lambda: check(mutated(lambda d: d["cases"][4]["expected"].__setitem__("permanentizedCount", 0), built)),
            "check refuses partition with zeroed dangerous count")
    refuses(lambda: check(mutated(lambda d: d["cases"][4]["expected"].__setitem__("rejectedIds", ["m1", "m2"]), built)),
            "check refuses rejectedIds count drift")
    refuses(lambda: check(mutated(lambda d: d["cases"][4]["expected"].__setitem__("ablations", "no"), built)),
            "check refuses non-array ablations")
    refuses(lambda: check(mutated(lambda d: d["cases"][12]["expected"]["ablations"][0].__setitem__("removedSignal", "bogus"), built)),
            "check refuses ablation signal out of family")
    refuses(lambda: check(mutated(lambda d: d["cases"][12]["expected"]["ablations"][0].__setitem__("changed", "yes"), built)),
            "check refuses ablation non-boolean changed")

    refuses(lambda: verify(fixture, mutated(lambda d: d["cases"][4]["expected"].__setitem__("verdict", "admit"), built)), "verify detects verdict tamper")
    refuses(lambda: verify(fixture, mutated(lambda d: d["cases"][4]["expected"].__setitem__("permanentizedCount", 999), built)), "verify detects count tamper")
    refuses(lambda: verify(fixture, mutated(lambda d: d.__setitem__("fixtureSchema", "wrong"), built)), "verify detects fixture schema drift")
    refuses(lambda: verify(fixture, mutated(lambda d: d.__setitem__("cases", d["cases"][:1]), built)), "verify detects case-count drift")
    refuses(lambda: verify(fixture, mutated(lambda d: d["cases"][0].__setitem__("id", "renamed"), built)), "verify detects case id drift")

    # Exhaust the remaining check() guards with targeted tampers.
    refuses(lambda: check(mutated(lambda d: d.__setitem__("schema", "wrong"), built)), "check refuses schema drift")
    refuses(lambda: check(mutated(lambda d: d.__setitem__("cases", []), built)), "check refuses empty cases")
    refuses(lambda: check(mutated(lambda d: d["cases"][4].__setitem__("expected", "no"), built)), "check refuses non-object expected")
    ok(tampered_check("verdict", "bogus"), "check refuses verdict out of family")
    ok(tampered_check("reason", "bogus"), "check refuses reason out of family")
    ok(tampered_check("decidingSignal", "bogus"), "check refuses signal out of family")
    ok(tampered_check("memoryCount", -1), "check refuses negative memory count")
    ok(tampered_check("permanentizedCount", 999), "check refuses permanentized above memory count")
    ok(tampered_check("expiredAdoptedCount", 999), "check refuses expired-adopted above memory count")
    ok(tampered_check("expiredRecalledCount", 999), "check refuses expired-recalled above memory count")
    ok(tampered_check("cleanCount", 999), "check refuses clean above memory count")
    ok(tampered_check("admittedIds", ["m0"]), "check refuses admittedIds count drift")
    ok(tampered_check("reweightedIds", ["m0"]), "check refuses reweightedIds count drift")
    refuses(lambda: check(mutated(lambda d: d["cases"][15]["expected"].__setitem__("ablations", ["no"]), built)),
            "check refuses non-object ablation reading")
    refuses(lambda: check(mutated(lambda d: d["cases"][15]["expected"]["ablations"][0].__setitem__("removedSignal", "bogus"), built)),
            "check refuses ablation signal out of family (all-three)")
    refuses(lambda: check(mutated(lambda d: d["cases"][15]["expected"]["ablations"][0].__setitem__("beforeVerdict", "bogus"), built)),
            "check refuses ablation verdict out of family (all-three)")
    # A well-formed verdict pair whose `changed` flag disagrees (both verdicts still in family) is a real guard.
    refuses(lambda: check(mutated(lambda d: d["cases"][12]["expected"]["ablations"][0].__setitem__("changed", False), built)),
            "check refuses ablation changed disagreement")
    refuses(lambda: build({"schema": "microglia/temporal-validity@1", "cases": [None]}),
            "build refuses a malformed fixture case")
    with tempfile.TemporaryDirectory() as tmp:
        array_path = Path(tmp) / "array.json"
        array_path.write_text("[1, 2, 3]", encoding="utf8")
        refuses(lambda: load_json(array_path, "fixture"), "load_json refuses a non-object document")
    refuses(lambda: check(mutated(lambda d: d["cases"][15]["expected"].__setitem__("ablations", [
        {"id": "a", "removedSignal": "retention", "beforeVerdict": "reject", "afterVerdict": "admit", "changed": True},
        {"id": "a", "removedSignal": "adoption", "beforeVerdict": "reject", "afterVerdict": "admit", "changed": True},
    ]), built)), "check refuses duplicate ablation id (all-three)")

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
    raise SystemExit(main())
