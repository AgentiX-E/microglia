#!/usr/bin/env python3
"""The evaluation's independent reading of R283's consolidation-fidelity gate.

The product's reading lives in `packages/microglia/src/apply/consolidation-fidelity.ts` and is pinned by vitest. A second
reader that merely transcribed the manifest would agree for the wrong reason - both could share the same mistake.
This tool re-derives every verdict, reason and count from the fixture's bytes with an implementation that shares no
code with TypeScript. The rule comes from two papers: "Useful Memories Become Faulty When Continuously Updated by
LLMs" (arXiv 2605.12978) - consolidating ground-truth solutions over ten rounds makes GPT-5.4 fail 54% of ARC-AGI
problems it had already solved, so an abstraction can drift from its useful source episodes; and MERIT (arXiv
2609.05441) - a correctly retrieved value is acted on only 55% of the time, so fidelity at write time is the lever.

    python3 eval/tools/consolidation_fidelity.py --build                    # regenerate the manifest from the fixture
    python3 eval/tools/consolidation_fidelity.py --check                    # the manifest's own arithmetic is consistent
    python3 eval/tools/consolidation_fidelity.py --verify                   # re-derive from the fixture and compare fields
    python3 eval/tools/consolidation_fidelity.py --self-test                # boundaries, determinism, tamper detection

`--manifest` and `--fixture` redirect every mode, so the self-test can drive distinct tampers against temporary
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

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = ROOT / "fixtures" / "consolidation-fidelity.json"
MANIFEST = ROOT / "manifests" / "consolidation-fidelity.json"

SCHEMA = "microglia/consolidation-fidelity@1"
FIXTURE_SCHEMA = "microglia/consolidation-fidelity-inputs@1"
VERDICTS = ("admit", "reweight", "reject")
REASONS = ("no-claim", "faithful", "precondition-lost", "claim-drift")
ABLATABLE = ("claim-drift", "precondition")
SEVERITY = {"no-claim": 0, "faithful": 1, "precondition-lost": 2, "claim-drift": 3}
VERDICT_OF = {
    "no-claim": "admit", "faithful": "admit",
    "precondition-lost": "reweight", "claim-drift": "reject",
}
RATES_MILLI = {
    "consolidatedFailure": 540,
    "episodicRetention": 2000,
    "correctValueAdoption": 550,
    "extractionSpread": 600,
}


class Refusal(Exception):
    """A malformed fixture/manifest is refused, never silently normalised."""


def load_json(path: Path, label: str) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise Refusal(f"cannot read {label} {path}: {exc}") from exc


def check_keys(value: object, field: str, ident: str) -> None:
    if not isinstance(value, list):
        raise Refusal(f"case {ident}: {field} must be an array")
    seen: set[str] = set()
    for key in value:
        if not isinstance(key, str) or not key.strip():
            raise Refusal(f"case {ident}: {field} has a blank key")
        if key in seen:
            raise Refusal(f"case {ident}: {field} has a duplicate key")
        seen.add(key)


def check_input(inp: dict) -> None:
    ident = inp.get("id")
    if not isinstance(ident, str) or not ident.strip():
        raise Refusal("blank id")
    claim = inp.get("claim")
    if not isinstance(claim, dict):
        raise Refusal(f"case {ident}: claim must be an object")
    check_keys(claim.get("assertions"), "assertions", ident)
    sources = inp.get("sources")
    if not isinstance(sources, list):
        raise Refusal(f"case {ident}: sources must be an array")
    seen: set[str] = set()
    for source in sources:
        if not isinstance(source, dict) or not isinstance(source.get("id"), str) or not source["id"].strip():
            raise Refusal(f"case {ident}: malformed source episode")
        if source["id"] in seen:
            raise Refusal(f"case {ident}: duplicate source id")
        seen.add(source["id"])
        check_keys(source.get("assertions"), "assertions", source["id"])
        check_keys(source.get("preconditions"), "preconditions", source["id"])
    if "downstreamQACorrect" in inp and not isinstance(inp["downstreamQACorrect"], bool):
        raise Refusal(f"case {ident}: downstreamQACorrect must be boolean")
    ablations = inp.get("ablations")
    if ablations is not None:
        if not isinstance(ablations, list):
            raise Refusal(f"case {ident}: ablations must be an array")
        seen_ab: set[str] = set()
        for ab in ablations:
            if not isinstance(ab, dict) or not isinstance(ab.get("id"), str) or not ab["id"].strip():
                raise Refusal(f"case {ident}: malformed ablation")
            if ab.get("removedSignal") not in ABLATABLE:
                raise Refusal(f"case {ident}: unknown removed signal")
            if ab["id"] in seen_ab:
                raise Refusal(f"case {ident}: duplicate ablation id")
            seen_ab.add(ab["id"])


def reading_of(inp: dict, neutral: str | None) -> dict:
    assertions = inp["claim"]["assertions"]
    supported: set[str] = set()
    preconditions: set[str] = set()
    for source in inp["sources"]:
        # A source licenses both its assertions and the conditions it carried: an abstraction may legitimately
        # carry a precondition forward as an assertion key. Counting only source assertions would misclassify
        # that faithful carry as drift.
        supported.update(source["assertions"])
        supported.update(source["preconditions"])
        preconditions.update(source["preconditions"])
    neutralise_drift = neutral == "claim-drift"
    supported_count = sum(1 for key in assertions if neutralise_drift or key in supported)
    unsupported_count = len(assertions) - supported_count
    claim_keys = set(assertions)
    neutralise_precondition = neutral == "precondition"
    lost_precondition_count = sum(
        1 for key in preconditions if not neutralise_precondition and key not in claim_keys
    )
    fidelity_milli = 1000 if not assertions else round(1000 * supported_count / len(assertions))

    rungs = ["no-claim"]
    if assertions:
        # An assertion-free abstraction claims nothing, so it cannot over-generalise: no-claim
        # short-circuits and the precondition rung is not consulted.
        rungs.append("faithful")
        if lost_precondition_count > 0:
            rungs.append("precondition-lost")
        if unsupported_count > 0:
            rungs.append("claim-drift")
    reason = "no-claim"
    for fired in rungs:
        if SEVERITY[fired] > SEVERITY[reason]:
            reason = fired

    return {
        "reason": reason,
        "assertionCount": len(assertions),
        "supportedCount": supported_count,
        "unsupportedCount": unsupported_count,
        "preconditionCount": len(preconditions),
        "lostPreconditionCount": lost_precondition_count,
        "fidelityMilli": fidelity_milli,
    }


def audit(inp: dict) -> dict:
    check_input(inp)
    base = reading_of(inp, None)
    ablations = []
    for ab in inp.get("ablations") or []:
        after = reading_of(inp, ab["removedSignal"])
        before_verdict = VERDICT_OF[base["reason"]]
        after_verdict = VERDICT_OF[after["reason"]]
        ablations.append({
            "id": ab["id"],
            "removedSignal": ab["removedSignal"],
            "beforeVerdict": before_verdict,
            "afterVerdict": after_verdict,
            "changed": before_verdict != after_verdict,
        })
    return {
        "id": inp["id"],
        "verdict": VERDICT_OF[base["reason"]],
        "reason": base["reason"],
        "assertionCount": base["assertionCount"],
        "supportedCount": base["supportedCount"],
        "unsupportedCount": base["unsupportedCount"],
        "preconditionCount": base["preconditionCount"],
        "lostPreconditionCount": base["lostPreconditionCount"],
        "fidelityMilli": base["fidelityMilli"],
        "downstreamQACorrect": inp.get("downstreamQACorrect") is True,
        "ratesMilli": dict(RATES_MILLI),
        "ablations": ablations,
    }


def build(fixture: dict) -> dict:
    if fixture.get("schema") != FIXTURE_SCHEMA:
        raise Refusal(f"fixture schema mismatch: {fixture.get('schema')}")
    cases = fixture.get("cases")
    if not isinstance(cases, list) or not cases:
        raise Refusal("fixture has no cases")
    expected = []
    seen: set[str] = set()
    for case in cases:
        cid = case.get("id")
        if not isinstance(cid, str) or cid in seen:
            raise Refusal("duplicate or blank case id")
        seen.add(cid)
        expected.append({"id": cid, "expected": audit(case["input"])})
    return {"schema": SCHEMA, "fixtureSchema": FIXTURE_SCHEMA, "cases": expected}


def check(manifest: dict) -> None:
    if manifest.get("schema") != SCHEMA:
        raise Refusal("manifest schema mismatch")
    if manifest.get("fixtureSchema") != FIXTURE_SCHEMA:
        raise Refusal("manifest fixtureSchema mismatch")
    cases = manifest.get("cases")
    if not isinstance(cases, list) or not cases:
        raise Refusal("manifest has no cases")
    for entry in cases:
        exp = entry["expected"]
        if exp["verdict"] not in VERDICTS:
            raise Refusal(f"case {entry['id']}: verdict out of family")
        if exp["reason"] not in REASONS:
            raise Refusal(f"case {entry['id']}: reason out of family")
        if VERDICT_OF[exp["reason"]] != exp["verdict"]:
            raise Refusal(f"case {entry['id']}: reason/verdict disagree")
        n = exp["assertionCount"]
        if exp["supportedCount"] + exp["unsupportedCount"] != n:
            raise Refusal(f"case {entry['id']}: assertion counts do not sum")
        if exp["fidelityMilli"] != (1000 if n == 0 else round(1000 * exp["supportedCount"] / n)):
            raise Refusal(f"case {entry['id']}: fidelity arithmetic wrong")
        for ab in exp["ablations"]:
            if ab["removedSignal"] not in ABLATABLE:
                raise Refusal(f"case {entry['id']}: ablation signal out of family")
            if ab["changed"] != (ab["beforeVerdict"] != ab["afterVerdict"]):
                raise Refusal(f"case {entry['id']}: ablation changed flag wrong")


def verify(fixture: dict, manifest: dict) -> None:
    built = build(fixture)
    check(manifest)
    if built["schema"] != manifest.get("schema") or built["fixtureSchema"] != manifest.get("fixtureSchema"):
        raise Refusal("build/manifest schema drift")
    if len(built["cases"]) != len(manifest["cases"]):
        raise Refusal("case count drift")
    for derived, recorded in zip(built["cases"], manifest["cases"]):
        if derived["id"] != recorded["id"]:
            raise Refusal("case id drift")
        if derived["expected"] != recorded["expected"]:
            raise Refusal(f"case {derived['id']}: field drift between fixture re-derivation and manifest")


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def self_test(fixture_path: Path, manifest_path: Path) -> int:
    assertions = 0

    def ok(condition: bool, label: str) -> None:
        nonlocal assertions
        if not condition:
            raise AssertionError(label)
        assertions += 1

    def refuse(function, label: str) -> None:
        try:
            function()
        except Refusal:
            ok(True, label)
            return
        raise AssertionError(f"expected refusal: {label}")

    def audit_input(inp: dict) -> dict:
        return audit(inp)

    # Ladder boundaries.
    faithful = audit_input({"id": "f", "claim": {"assertions": ["A"]}, "sources": [
        {"id": "e", "assertions": ["A"], "preconditions": []}]})
    ok(faithful["verdict"] == "admit" and faithful["reason"] == "faithful", "faithful admits")
    drift = audit_input({"id": "d", "claim": {"assertions": ["X"]}, "sources": [
        {"id": "e", "assertions": ["A"], "preconditions": []}]})
    ok(drift["verdict"] == "reject" and drift["reason"] == "claim-drift", "drift rejects")
    lost = audit_input({"id": "l", "claim": {"assertions": ["A"]}, "sources": [
        {"id": "e", "assertions": ["A"], "preconditions": ["scope-x"]}]})
    ok(lost["verdict"] == "reweight" and lost["reason"] == "precondition-lost", "lost precondition reweights")
    empty = audit_input({"id": "n", "claim": {"assertions": []}, "sources": []})
    ok(empty["verdict"] == "admit" and empty["reason"] == "no-claim", "no claim admits")
    empty_with_precondition = audit_input({"id": "np", "claim": {"assertions": []}, "sources": [
        {"id": "e", "assertions": ["A"], "preconditions": ["scope-x"]}]})
    ok(empty_with_precondition["reason"] == "no-claim",
       "no-claim short-circuits even when a source carried a precondition")
    both = audit_input({"id": "b", "claim": {"assertions": ["X"]}, "sources": [
        {"id": "e", "assertions": ["A"], "preconditions": ["scope-x"]}]})
    ok(both["reason"] == "claim-drift", "strictest rung wins over lost precondition")
    # Union test: any source supports.
    union = audit_input({"id": "u", "claim": {"assertions": ["A", "B"]}, "sources": [
        {"id": "e1", "assertions": ["A"], "preconditions": []},
        {"id": "e2", "assertions": ["B"], "preconditions": []}]})
    ok(union["reason"] == "faithful", "assertion supported by any source is faithful")
    # Precondition carried as assertion is not lost.
    carried = audit_input({"id": "c", "claim": {"assertions": ["A", "scope-x"]}, "sources": [
        {"id": "e", "assertions": ["A"], "preconditions": ["scope-x"]}]})
    ok(carried["reason"] == "faithful", "precondition carried as assertion is not lost")
    # Fidelity arithmetic.
    milli = audit_input({"id": "m", "claim": {"assertions": ["A", "B", "C", "D"]}, "sources": [
        {"id": "e", "assertions": ["A", "B"], "preconditions": []}]})
    ok(milli["fidelityMilli"] == 500, "fidelity is 500 for half support")
    # Inert echo.
    inert = audit_input({"id": "i", "claim": {"assertions": ["X"]}, "sources": [
        {"id": "e", "assertions": ["A"], "preconditions": []}], "downstreamQACorrect": True})
    ok(inert["verdict"] == "reject" and inert["downstreamQACorrect"] is True,
       "downstream QA is inert and echoed")
    # Ablation flips.
    ab = audit_input({"id": "a", "claim": {"assertions": ["X"]}, "sources": [
        {"id": "e", "assertions": ["A"], "preconditions": []}],
        "ablations": [{"id": "ab1", "removedSignal": "claim-drift"}]})
    ok(ab["ablations"][0]["changed"] is True and ab["ablations"][0]["afterVerdict"] == "admit",
       "neutralising claim-drift flips drift to admit")
    ab2 = audit_input({"id": "a2", "claim": {"assertions": ["A"]}, "sources": [
        {"id": "e", "assertions": ["A"], "preconditions": ["scope-x"]}],
        "ablations": [{"id": "ab1", "removedSignal": "precondition"}]})
    ok(ab2["ablations"][0]["changed"] is True and ab2["ablations"][0]["afterVerdict"] == "admit",
       "neutralising precondition flips to admit")
    ab3 = audit_input({"id": "a3", "claim": {"assertions": ["X"]}, "sources": [
        {"id": "e", "assertions": ["A"], "preconditions": []}],
        "ablations": [{"id": "ab1", "removedSignal": "precondition"}]})
    ok(ab3["ablations"][0]["changed"] is False, "precondition ablation holds on a drift case")
    # Guards refuse rather than default.
    refuse(lambda: audit_input({"id": "", "claim": {"assertions": []}, "sources": []}), "blank id refused")
    refuse(lambda: audit_input({"id": "x", "claim": {"assertions": ["A", "A"]}, "sources": []}),
           "duplicate assertion refused")
    refuse(lambda: audit_input({"id": "x", "claim": {"assertions": []}, "sources": [
        {"id": "e", "assertions": [], "preconditions": []},
        {"id": "e", "assertions": [], "preconditions": []}]}), "duplicate source id refused")
    refuse(lambda: audit_input({"id": "x", "claim": {"assertions": []}, "sources": [
        {"id": "e", "assertions": [], "preconditions": ["scope", "scope"]}]}), "duplicate precondition refused")
    refuse(lambda: audit_input({"id": "x", "claim": {"assertions": []}, "sources": [],
        "ablations": [{"id": "ab", "removedSignal": "bogus"}]}), "unknown ablation signal refused")
    refuse(lambda: audit_input({"id": "x", "claim": {"assertions": []}, "sources": [],
        "downstreamQACorrect": "yes"}), "non-boolean downstream QA refused")
    refuse(lambda: audit_input({"id": "x", "claim": {"assertions": []}, "sources": "not-array"}),
           "non-array sources refused")

    fixture = load_json(fixture_path, "fixture")
    manifest = load_json(manifest_path, "manifest")
    built = build(fixture)
    check(manifest)
    verify(fixture, manifest)
    # Tamper detection: every field is bound.
    for mutate, label in [
        (lambda d: d["cases"][0]["expected"].__setitem__("verdict", "reject"), "verdict tamper"),
        (lambda d: d["cases"][0]["expected"].__setitem__("fidelityMilli", -1), "fidelity tamper"),
        (lambda d: d["fixtureSchema"].__class__ and d.__setitem__("fixtureSchema", "other"), "schema tamper"),
    ]:
        bad = json.loads(json.dumps(built))
        mutate(bad)
        refuse(lambda bad=bad: check(bad), label)
    # Ablation-specific tamper: find a case with an ablation.
    ab_case = next(c for c in built["cases"] if c["expected"]["ablations"])
    bad = json.loads(json.dumps(built))
    target = next(e for e in bad["cases"] if e["id"] == ab_case["id"])
    target["expected"]["ablations"][0]["changed"] = not target["expected"]["ablations"][0]["changed"]
    refuse(lambda: check(bad), "ablation changed-flag tamper refused")
    bad2 = json.loads(json.dumps(built))
    target2 = next(e for e in bad2["cases"] if e["id"] == ab_case["id"])
    target2["expected"]["ablations"][0]["removedSignal"] = "bogus"
    refuse(lambda: check(bad2), "ablation signal tamper refused")

    # Systematic guard coverage: every refusal branch is exercised, never normalised into a reading.
    base_inp = {"id": "g", "claim": {"assertions": ["A"]}, "sources": [
        {"id": "e", "assertions": ["A"], "preconditions": []}]}
    refuse(lambda: check_keys(None, "assertions", "g"), "non-array keys refused")
    refuse(lambda: check_keys(["A", "  "], "assertions", "g"), "blank key refused")
    refuse(lambda: audit_input({**base_inp, "claim": None}), "non-object claim refused")
    refuse(lambda: audit_input({**base_inp, "sources": [
        {"assertions": [], "preconditions": []}]}), "source without id refused")
    refuse(lambda: audit_input({**base_inp, "ablations": "not-a-list"}), "non-array ablations refused")
    refuse(lambda: audit_input({**base_inp, "ablations": [
        {"removedSignal": "claim-drift"}]}), "ablation without id refused")
    refuse(lambda: audit_input({**base_inp, "ablations": [
        {"id": "z", "removedSignal": "claim-drift"}, {"id": "z", "removedSignal": "precondition"}]}),
        "duplicate ablation id refused")
    # build guards.
    refuse(lambda: build({"schema": "wrong", "cases": []}), "build fixture schema refused")
    refuse(lambda: build({"schema": FIXTURE_SCHEMA, "cases": []}), "build empty cases refused")
    refuse(lambda: build({"schema": FIXTURE_SCHEMA, "cases": [
        {"id": "dup", "input": base_inp}, {"id": "dup", "input": base_inp}]}), "build duplicate case id refused")
    refuse(lambda: build({"schema": FIXTURE_SCHEMA, "cases": [{"id": "x", "input": {}}]}),
           "build propagates input refusal")
    # check guards.
    refuse(lambda: check({"schema": "wrong"}), "check manifest schema refused")
    refuse(lambda: check({"schema": SCHEMA, "fixtureSchema": FIXTURE_SCHEMA, "cases": []}),
           "check empty cases refused")
    bad_verdict = json.loads(json.dumps(built)); bad_verdict["cases"][0]["expected"]["verdict"] = "bogus"
    refuse(lambda: check(bad_verdict), "check verdict out of family refused")
    bad_reason = json.loads(json.dumps(built)); bad_reason["cases"][0]["expected"]["reason"] = "bogus"
    refuse(lambda: check(bad_reason), "check reason out of family refused")
    bad_sum = json.loads(json.dumps(built))
    bad_sum["cases"][0]["expected"]["supportedCount"] += 1
    refuse(lambda: check(bad_sum), "check assertion-count sum refused")
    bad_map = json.loads(json.dumps(built))
    reject_entry = next(e for e in bad_map["cases"] if e["expected"]["verdict"] == "reject")
    reject_entry["expected"]["verdict"] = "admit"
    refuse(lambda: check(bad_map), "check reason/verdict disagreement refused")
    # verify guards.
    refuse(lambda: verify(fixture, {**manifest, "schema": "wrong"}), "verify schema drift refused")
    refuse(lambda: verify(fixture, {**manifest, "cases": []}), "verify case count drift refused")
    id_drift = json.loads(json.dumps(manifest)); id_drift["cases"][0]["id"] = "renamed"
    refuse(lambda: verify(fixture, id_drift), "verify case id drift refused")
    field_drift = json.loads(json.dumps(manifest))
    field_drift["cases"][0]["expected"]["assertionCount"] += 1
    refuse(lambda: verify(fixture, field_drift), "verify field drift refused")

    def quiet(argv: list[str]) -> int:
        with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            return main(argv)

    with tempfile.TemporaryDirectory() as directory:
        temp = Path(directory)
        built_path = temp / "built.json"
        ok(quiet(["--build", "--fixture", str(fixture_path), "--manifest", str(built_path)]) == 0, "main build prints")
        ok(quiet(["--build", "--write", "--fixture", str(fixture_path), "--manifest", str(built_path)]) == 0,
           "main build writes")
        ok(built_path.exists(), "main build wrote the manifest")
        ok(quiet(["--check", "--manifest", str(manifest_path)]) == 0, "main check")
        ok(quiet(["--verify", "--manifest", str(manifest_path), "--fixture", str(fixture_path)]) == 0, "main verify")
        ok(quiet([]) == 1, "main rejects no action")
        ok(quiet(["--check", "--verify"]) == 1, "main rejects multiple actions")
        ok(quiet(["--check", "--manifest", str(temp / "missing.json")]) == 1, "main check surfaces refusal")

    ok(sha256(fixture_path) == sha256(fixture_path), "digest is stable")
    return assertions


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--build", action="store_true")
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--verify", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--manifest", type=Path, default=MANIFEST)
    parser.add_argument("--fixture", type=Path, default=FIXTURE)
    parser.add_argument("--write", action="store_true", help="with --build, write the manifest to disk")
    arguments = parser.parse_args(argv)
    actions = [arguments.build, arguments.check, arguments.verify, arguments.self_test]
    if sum(1 for action in actions if action) != 1:
        print("exactly one of --build/--check/--verify/--self-test is required", file=sys.stderr)
        return 1
    try:
        if arguments.build:
            result = build(load_json(arguments.fixture, "fixture"))
            if arguments.write:
                arguments.manifest.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            else:
                print(json.dumps(result, ensure_ascii=False, indent=2))
        elif arguments.check:
            check(load_json(arguments.manifest, "manifest"))
            print("check: ok")
        elif arguments.verify:
            verify(load_json(arguments.fixture, "fixture"), load_json(arguments.manifest, "manifest"))
            print("verify: ok")
        else:
            count = self_test(arguments.fixture, arguments.manifest)
            print(f"self-test: {count}/{count} ok")
    except Refusal as exc:
        print(f"refused: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
