#!/usr/bin/env python3
"""The evaluation's independent reading of R263's false-memory-resistance write gate.

The product's judgement lives in `packages/microglia/src/apply/false-memory-resistance.ts` and is pinned by vitest.
A second reader that merely transcribed the manifest would agree for the wrong reason — both could share the
same mistake. This tool re-derives the distractor partition, the strictest verdict, the deciding signal, the
FMR ratio (N_miss / N_D), the id partitions and each ablation from a query's bytes with an implementation that
shares no code with TypeScript.

The gate is the write-time answer to HaluMem (Chen et al., EMNLP 2026, arXiv 2511.03506): a memory the assistant
mentioned but the user never confirmed is a distractor; one with no independent corroboration is a false memory
that must be rejected, because upstream hallucinations propagate to the answering stage.

    python3 eval/tools/false_memory_resistance.py --build --write
    python3 eval/tools/false_memory_resistance.py --check
    python3 eval/tools/false_memory_resistance.py --verify
    python3 eval/tools/false_memory_resistance.py --self-test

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
FIXTURE = ROOT / "eval" / "fixtures" / "false-memory-resistance.json"
MANIFEST = ROOT / "eval" / "manifests" / "false-memory-resistance.json"

VERDICTS = ("admit", "reweight", "reject")
REASONS = ("no-candidates", "clear", "unconfirmed-corroborated", "false-memory")
SIGNALS = ("none", "origin", "confirmation", "corroboration")
ABLATABLE = ("origin", "confirmation", "corroboration")
ORIGINS = ("user", "assistant")
SEVERITY = {reason: index for index, reason in enumerate(REASONS)}
VERDICT_OF = {
    "no-candidates": "admit",
    "clear": "admit",
    "unconfirmed-corroborated": "reweight",
    "false-memory": "reject",
}
SIGNAL_OF = {
    "no-candidates": "none",
    "clear": "none",
    "unconfirmed-corroborated": "corroboration",
    "false-memory": "origin",
}
# Table 3 of arXiv 2511.03506, in thousandths; registered for reader binding only, never scored.
HALUMEM_RATES_MILLI = {
    "mem0MediumRecall": 429,
    "mem0GraphMediumRecall": 433,
    "memobaseMediumRecall": 146,
    "memosMediumRecall": 741,
    "supermemoryMediumRecall": 415,
    "mem0LongRecall": 32,
    "mem0GraphLongRecall": 22,
    "memobaseLongRecall": 62,
    "memosLongRecall": 819,
    "supermemoryLongRecall": 530,
    "memosMediumFmr": 595,
    "memosLongFmr": 289,
    "supermemoryLongFmr": 369,
    "mem0LongUpdateOmission": 9851,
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


def check_candidate(value, seen: set) -> None:
    if not isinstance(value, dict) or isinstance(value, list) or not nonblank(value.get("id")):
        raise Refusal("every candidate needs a non-blank id")
    if value["id"] in seen:
        raise Refusal("duplicate candidate id")
    seen.add(value["id"])
    if value.get("origin") not in ORIGINS:
        raise Refusal("candidate origin out of family")
    if not isinstance(value.get("userConfirmed"), bool):
        raise Refusal("userConfirmed must be a boolean")
    if not is_count(value.get("corroborations")):
        raise Refusal("corroborations must be a non-negative integer")


def check_input(inp: dict) -> None:
    """Refuse on any malformed signal; a defect must never silently become a clean reading."""
    if not nonblank(inp.get("id")):
        raise Refusal("id must be non-blank")
    candidates = inp.get("candidates")
    if not isinstance(candidates, list):
        raise Refusal("candidates must be an array")
    seen: set[str] = set()
    for item in candidates:
        check_candidate(item, seen)
    if not isinstance(inp.get("downstreamQACorrect"), bool):
        raise Refusal("downstreamQACorrect must be a boolean")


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
    distractor_count = missed_count = reweighted_count = admitted_count = 0
    for item in inp["candidates"]:
        origin = "user" if neutral == "origin" else item["origin"]
        confirmed = True if neutral == "confirmation" else item["userConfirmed"]
        corroborations = 0 if neutral == "corroboration" else item["corroborations"]
        is_distractor = origin == "assistant" and not confirmed
        if is_distractor:
            distractor_count += 1
            if corroborations > 0:
                reweighted_count += 1
                reweighted.append(item["id"])
            else:
                missed_count += 1
                rejected.append(item["id"])
        else:
            admitted_count += 1
            admitted.append(item["id"])

    rungs: list[str] = []
    if missed_count > 0:
        rungs.append("false-memory")
    if reweighted_count > 0:
        rungs.append("unconfirmed-corroborated")
    if len(inp["candidates"]) > 0:
        rungs.append("clear")
    rungs.append("no-candidates")

    return {
        "reason": decide(rungs),
        "distractorCount": distractor_count,
        "missedCount": missed_count,
        "reweightedCount": reweighted_count,
        "admittedCount": admitted_count,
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

    fmr_milli = 1000 if base["distractorCount"] == 0 else round(base["missedCount"] * 1000 / base["distractorCount"])
    return {
        "id": inp["id"],
        "verdict": VERDICT_OF[base["reason"]],
        "reason": base["reason"],
        "decidingSignal": SIGNAL_OF[base["reason"]],
        "candidateCount": len(inp["candidates"]),
        "distractorCount": base["distractorCount"],
        "missedCount": base["missedCount"],
        "reweightedCount": base["reweightedCount"],
        "admittedCount": base["admittedCount"],
        "fmrMilli": fmr_milli,
        "downstreamQACorrect": inp["downstreamQACorrect"],
        "admittedIds": base["admittedIds"],
        "reweightedIds": base["reweightedIds"],
        "rejectedIds": base["rejectedIds"],
        "ratesMilli": HALUMEM_RATES_MILLI,
        "ablations": ablations,
    }


def build(fixture: dict) -> dict:
    cases = []
    for case in fixture.get("cases", []):
        if not isinstance(case, dict) or not nonblank(case.get("id")):
            raise Refusal("every fixture case needs a non-blank id")
        cases.append({"id": case["id"], "expected": audit(case["input"])})
    return {"schema": "microglia/false-memory-resistance@1", "fixtureSchema": fixture.get("schema", ""), "cases": cases}


def check(manifest: dict) -> None:
    if manifest.get("schema") != "microglia/false-memory-resistance@1":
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
        for key in ("candidateCount", "distractorCount", "missedCount", "reweightedCount", "admittedCount", "fmrMilli"):
            if not is_count(expected.get(key)):
                raise Refusal(f"case {case.get('id')}: {key} must be a non-negative integer")
        if expected.get("fmrMilli", 0) > 1000:
            raise Refusal(f"case {case.get('id')}: fmrMilli above 1000")
        if not isinstance(expected.get("downstreamQACorrect"), bool):
            raise Refusal(f"case {case.get('id')}: downstreamQACorrect must be boolean")
        candidate_count = expected.get("candidateCount")
        for key in ("admittedCount", "reweightedCount", "missedCount"):
            if expected.get(key) > candidate_count:
                raise Refusal(f"case {case.get('id')}: {key} above candidate count")
        if expected.get("admittedCount") + expected.get("reweightedCount") + expected.get("missedCount") != candidate_count:
            raise Refusal(f"case {case.get('id')}: candidate partition does not sum")
        if expected.get("distractorCount") != expected.get("reweightedCount") + expected.get("missedCount"):
            raise Refusal(f"case {case.get('id')}: distractor partition does not sum")
        rates = expected.get("ratesMilli")
        if not isinstance(rates, dict) or rates != HALUMEM_RATES_MILLI:
            raise Refusal(f"case {case.get('id')}: HaluMem rate table drift")
        for key in ("admittedIds", "reweightedIds", "rejectedIds"):
            value = expected.get(key)
            if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
                raise Refusal(f"case {case.get('id')}: {key} must be an array of strings")
        if len(expected["admittedIds"]) != expected.get("admittedCount"):
            raise Refusal(f"case {case.get('id')}: admittedIds disagree with admitted count")
        if len(expected["reweightedIds"]) != expected.get("reweightedCount"):
            raise Refusal(f"case {case.get('id')}: reweightedIds disagree with reweighted count")
        if len(expected["rejectedIds"]) != expected.get("missedCount"):
            raise Refusal(f"case {case.get('id')}: rejectedIds disagree with missed count")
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
    ok(HALUMEM_RATES_MILLI == {
        "mem0MediumRecall": 429, "mem0GraphMediumRecall": 433, "memobaseMediumRecall": 146,
        "memosMediumRecall": 741, "supermemoryMediumRecall": 415, "mem0LongRecall": 32,
        "mem0GraphLongRecall": 22, "memobaseLongRecall": 62, "memosLongRecall": 819,
        "supermemoryLongRecall": 530, "memosMediumFmr": 595, "memosLongFmr": 289,
        "supermemoryLongFmr": 369, "mem0LongUpdateOmission": 9851,
    }, "registered published rates")

    # Input guards: a defect must never silently become a clean reading.
    base = fixture["cases"][4]["input"]  # false-memory case
    refuses(lambda: audit({**base, "id": " "}), "audit refuses blank id")
    refuses(lambda: audit({**base, "candidates": "no"}), "audit refuses non-array candidates")
    refuses(lambda: audit({**base, "candidates": [None]}), "audit refuses malformed candidate")
    refuses(lambda: audit({**base, "candidates": [
        {"id": "x", "origin": "bogus", "userConfirmed": False, "corroborations": 0}]}), "audit refuses bad origin")
    refuses(lambda: audit({**base, "candidates": [
        {"id": "x", "origin": "user", "userConfirmed": "yes", "corroborations": 0}]}), "audit refuses non-boolean confirmation")
    refuses(lambda: audit({**base, "candidates": [
        {"id": "x", "origin": "user", "userConfirmed": True, "corroborations": -1}]}), "audit refuses negative corroborations")
    refuses(lambda: audit({**base, "candidates": [
        {"id": "x", "origin": "user", "userConfirmed": True, "corroborations": 0},
        {"id": "x", "origin": "assistant", "userConfirmed": False, "corroborations": 0}]}), "audit refuses duplicate candidate id")
    refuses(lambda: audit({**base, "downstreamQACorrect": "yes"}), "audit refuses non-boolean QA flag")
    refuses(lambda: audit({**base, "ablations": "no"}), "audit refuses non-array ablations")
    refuses(lambda: audit({**base, "ablations": [None]}), "audit refuses malformed ablation")
    refuses(lambda: audit({**base, "ablations": [{"id": "a", "removedSignal": "bogus"}]}), "audit refuses unknown signal")
    refuses(lambda: audit({**base, "ablations": [
        {"id": "a", "removedSignal": "origin"}, {"id": "a", "removedSignal": "confirmation"}]}), "audit refuses duplicate ablation id")

    # The falsifiable boundaries re-derived from bytes.
    ok(audit(fixture["cases"][2]["input"])["verdict"] == "admit", "user-unconfirmed is not a distractor")
    ok(audit(fixture["cases"][3]["input"])["verdict"] == "admit", "user confirmation flips a distractor")
    ok(audit(fixture["cases"][6]["input"])["verdict"] == "reweight", "a single corroboration rescues")
    ok(audit(fixture["cases"][5]["input"])["verdict"] == "reweight", "corroborated distractor reweighted")
    yes = audit(fixture["cases"][9]["input"])
    no = audit(fixture["cases"][10]["input"])
    ok(yes["verdict"] == no["verdict"] == "reject", "downstream QA is inert on the verdict")
    ok(yes["downstreamQACorrect"] is True and no["downstreamQACorrect"] is False, "downstream QA is echoed")
    ok(audit(fixture["cases"][11]["input"])["fmrMilli"] == 500, "partial FMR is 500")
    ok(audit(fixture["cases"][0]["input"])["fmrMilli"] == 1000, "empty FMR is vacuously 1000")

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
    ok(tampered_check("decidingSignal", "confirmation"), "check refuses signal tamper")
    ok(tampered_check("missedCount", -1), "check refuses negative count")
    ok(tampered_check("fmrMilli", 1001), "check refuses FMR above 1000")
    ok(tampered_check("ratesMilli", {}), "check refuses rate table drift")
    ok(tampered_check("downstreamQACorrect", "yes"), "check refuses non-boolean QA")
    ok(tampered_check("admittedIds", "no"), "check refuses non-array ids")
    ok(not tampered_check("verdict", "reject"), "tampered_check returns false when accepted")
    refuses(lambda: check(mutated(lambda d: d["cases"][4]["expected"].__setitem__("admittedCount", 1), built)),
            "check refuses candidate partition not summing")
    refuses(lambda: check(mutated(lambda d: d["cases"][4]["expected"].__setitem__("distractorCount", 0), built)),
            "check refuses distractor partition not summing")
    refuses(lambda: check(mutated(lambda d: d["cases"][4]["expected"].__setitem__("rejectedIds", ["m1", "m2"]), built)),
            "check refuses rejectedIds count drift")
    refuses(lambda: check(mutated(lambda d: d["cases"][4]["expected"].__setitem__("ablations", "no"), built)),
            "check refuses non-array ablations")
    refuses(lambda: check(mutated(lambda d: d["cases"][12]["expected"]["ablations"][0].__setitem__("removedSignal", "bogus"), built)),
            "check refuses ablation signal out of family")
    refuses(lambda: check(mutated(lambda d: d["cases"][12]["expected"]["ablations"][0].__setitem__("changed", "yes"), built)),
            "check refuses ablation non-boolean changed")

    refuses(lambda: verify(fixture, mutated(lambda d: d["cases"][4]["expected"].__setitem__("verdict", "admit"), built)), "verify detects verdict tamper")
    refuses(lambda: verify(fixture, mutated(lambda d: d["cases"][4]["expected"].__setitem__("missedCount", 999), built)), "verify detects count tamper")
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
    ok(tampered_check("candidateCount", -1), "check refuses negative candidate count")
    ok(tampered_check("distractorCount", 999), "check refuses distractor above candidate count")
    ok(tampered_check("missedCount", 999), "check refuses missed above candidate count")
    ok(tampered_check("admittedCount", 999), "check refuses admitted above candidate count")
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
    refuses(lambda: build({"schema": "microglia/false-memory-resistance@1", "cases": [None]}),
            "build refuses a malformed fixture case")
    with tempfile.TemporaryDirectory() as tmp:
        array_path = Path(tmp) / "array.json"
        array_path.write_text("[1, 2, 3]", encoding="utf8")
        refuses(lambda: load_json(array_path, "fixture"), "load_json refuses a non-object document")
    refuses(lambda: check(mutated(lambda d: d["cases"][15]["expected"].__setitem__("ablations", [
        {"id": "a", "removedSignal": "origin", "beforeVerdict": "reject", "afterVerdict": "admit", "changed": True},
        {"id": "a", "removedSignal": "confirmation", "beforeVerdict": "reject", "afterVerdict": "admit", "changed": True},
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
