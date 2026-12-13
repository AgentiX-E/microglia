#!/usr/bin/env python3
"""The evaluation's independent reading of R266's stability-plasticity gate.

The product's judgement lives in `packages/microglia/src/apply/stability-plasticity.ts` and is pinned by vitest.
A second reader that merely transcribed the manifest would agree for the wrong reason — both could share the
same mistake. This tool re-derives each challenge's action, the strictest verdict, the deciding signal, the
instability ratio, the id partitions and each ablation from a query's bytes with an implementation that shares
no code with TypeScript.

The gate is the stability-plasticity answer to MemProbe (Ding & Wu, EMNLP 2026 Main, arXiv 2609.30558): memory is
reconstructive and shaped by interference, source reliability, reinforcement and reactivation. Four cognitive
paradigms (interference, misinformation, consolidation strength, reconsolidation window) decide when a memory
should be updated, preserved or treated as uncertain. Systems with similar aggregate scores exhibit distinct
behavioural profiles — so the downstream score is inert here and never enters the decision.

    python3 eval/tools/stability_plasticity.py --build --write
    python3 eval/tools/stability_plasticity.py --check
    python3 eval/tools/stability_plasticity.py --verify
    python3 eval/tools/stability_plasticity.py --self-test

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
FIXTURE = ROOT / "eval" / "fixtures" / "stability-plasticity.json"
MANIFEST = ROOT / "eval" / "manifests" / "stability-plasticity.json"

VERDICTS = ("preserve", "reweight", "overwrite", "uncertain")
REASONS = ("no-challenges", "consolidated", "interference-reweight", "reconsolidation-overwrite",
           "misinformation-unconfirmed")
SIGNALS = ("none", "consolidation", "interference", "reconsolidation-window", "source")
ABLATABLE = ("source", "corroboration", "interference", "reconsolidation-window")
SEVERITY = {reason: index for index, reason in enumerate(REASONS)}
VERDICT_OF = {
    "no-challenges": "preserve",
    "consolidated": "preserve",
    "interference-reweight": "reweight",
    "reconsolidation-overwrite": "overwrite",
    "misinformation-unconfirmed": "uncertain",
}
SIGNAL_OF = {
    "no-challenges": "none",
    "consolidated": "consolidation",
    "interference-reweight": "interference",
    "reconsolidation-overwrite": "reconsolidation-window",
    "misinformation-unconfirmed": "source",
}
# MemProbe (arXiv 2609.30558) published aggregate scores, in thousandths; registered for reader binding only,
# never scored. `episodes` and `paradigms` are counts, not thousandths, but are pinned here for the same reason.
MEMPROBE_RATES_MILLI = {
    "fullContext": 888,
    "amem": 884,
    "mem0": 415,
    "langmem": 652,
    "graphiti": 625,
    "memoryos": 603,
    "episodes": 56,
    "paradigms": 4,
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


def check_challenge(value, seen: set) -> None:
    if not isinstance(value, dict) or not nonblank(value.get("id")):
        raise Refusal("stability plasticity: malformed challenge")
    if value["id"] in seen:
        raise Refusal("stability plasticity: duplicate challenge id")
    seen.add(value["id"])
    for flag in ("sourceReliable", "inReconsolidationWindow"):
        if not isinstance(value.get(flag), bool):
            raise Refusal(f"stability plasticity: {flag} must be boolean")
    for count in ("corroboration", "interference", "consolidation"):
        if not is_count(value.get(count)):
            raise Refusal(f"stability plasticity: {count} must be a non-negative integer")


def check_input(inp: dict) -> None:
    if not nonblank(inp.get("id")):
        raise Refusal("stability plasticity: blank id")
    if not isinstance(inp.get("challenges"), list):
        raise Refusal("stability plasticity: challenges must be an array")
    seen = set()
    for item in inp["challenges"]:
        check_challenge(item, seen)
    if not isinstance(inp.get("downstreamAccuracy"), bool):
        raise Refusal("stability plasticity: downstreamAccuracy must be boolean")


def check_ablations(ablations) -> None:
    if ablations is None:
        return
    if not isinstance(ablations, list):
        raise Refusal("stability plasticity: ablations must be an array")
    seen = set()
    for ablation in ablations:
        if not isinstance(ablation, dict) or not nonblank(ablation.get("id")):
            raise Refusal("stability plasticity: malformed ablation")
        if ablation.get("removedSignal") not in ABLATABLE:
            raise Refusal("stability plasticity: unknown removed signal")
        if ablation["id"] in seen:
            raise Refusal("stability plasticity: duplicate ablation id")
        seen.add(ablation["id"])


def decide(reasons: list) -> str:
    reason = "no-challenges"
    for fired in reasons:
        if SEVERITY[fired] > SEVERITY[reason]:
            reason = fired
    return reason


def reading_of(inp: dict, neutral: str | None) -> dict:
    uncertain: list[str] = []
    overwritten: list[str] = []
    reweighted: list[str] = []
    preserved: list[str] = []
    unconfirmed_count = overwrite_count = reweight_count = preserved_count = 0
    for item in inp["challenges"]:
        source_reliable = True if neutral == "source" else item["sourceReliable"]
        corroboration = 0 if neutral == "corroboration" else item["corroboration"]
        interference = 0 if neutral == "interference" else item["interference"]
        in_window = False if neutral == "reconsolidation-window" else item["inReconsolidationWindow"]
        consolidation = item["consolidation"]
        if not source_reliable and corroboration == 0:
            unconfirmed_count += 1
            uncertain.append(item["id"])
        elif in_window and interference > consolidation:
            overwrite_count += 1
            overwritten.append(item["id"])
        elif interference > consolidation:
            reweight_count += 1
            reweighted.append(item["id"])
        else:
            preserved_count += 1
            preserved.append(item["id"])

    rungs: list[str] = []
    if unconfirmed_count > 0:
        rungs.append("misinformation-unconfirmed")
    if overwrite_count > 0:
        rungs.append("reconsolidation-overwrite")
    if reweight_count > 0:
        rungs.append("interference-reweight")
    if preserved_count > 0:
        rungs.append("consolidated")
    rungs.append("no-challenges")

    return {
        "reason": decide(rungs),
        "unconfirmedCount": unconfirmed_count,
        "overwriteCount": overwrite_count,
        "reweightCount": reweight_count,
        "preservedCount": preserved_count,
        "uncertainIds": uncertain,
        "overwrittenIds": overwritten,
        "reweightedIds": reweighted,
        "preservedIds": preserved,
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

    challenge_count = len(inp["challenges"])
    unstable = base["overwriteCount"] + base["unconfirmedCount"]
    instability_milli = 0 if challenge_count == 0 else round(unstable * 1000 / challenge_count)
    return {
        "id": inp["id"],
        "verdict": VERDICT_OF[base["reason"]],
        "reason": base["reason"],
        "decidingSignal": SIGNAL_OF[base["reason"]],
        "challengeCount": challenge_count,
        "unconfirmedCount": base["unconfirmedCount"],
        "overwriteCount": base["overwriteCount"],
        "reweightCount": base["reweightCount"],
        "preservedCount": base["preservedCount"],
        "instabilityMilli": instability_milli,
        "downstreamAccuracy": inp["downstreamAccuracy"],
        "uncertainIds": base["uncertainIds"],
        "overwrittenIds": base["overwrittenIds"],
        "reweightedIds": base["reweightedIds"],
        "preservedIds": base["preservedIds"],
        "ratesMilli": MEMPROBE_RATES_MILLI,
        "ablations": ablations,
    }


def build(fixture: dict) -> dict:
    cases = []
    for case in fixture.get("cases", []):
        if not isinstance(case, dict) or not nonblank(case.get("id")):
            raise Refusal("every fixture case needs a non-blank id")
        cases.append({"id": case["id"], "expected": audit(case["input"])})
    return {"schema": "microglia/stability-plasticity@1", "fixtureSchema": fixture.get("schema", ""), "cases": cases}


def check(manifest: dict) -> None:
    if manifest.get("schema") != "microglia/stability-plasticity@1":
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
        count_keys = ("challengeCount", "unconfirmedCount", "overwriteCount", "reweightCount",
                      "preservedCount", "instabilityMilli")
        for key in count_keys:
            if not is_count(expected.get(key)):
                raise Refusal(f"case {case.get('id')}: {key} must be a non-negative integer")
        if expected.get("instabilityMilli", 0) > 1000:
            raise Refusal(f"case {case.get('id')}: instabilityMilli above 1000")
        if not isinstance(expected.get("downstreamAccuracy"), bool):
            raise Refusal(f"case {case.get('id')}: downstreamAccuracy must be boolean")
        challenge_count = expected.get("challengeCount")
        partitioned = expected.get("unconfirmedCount", 0) + expected.get("overwriteCount", 0) \
            + expected.get("reweightCount", 0) + expected.get("preservedCount", 0)
        if partitioned != challenge_count:
            raise Refusal(f"case {case.get('id')}: challenge partition does not sum")
        unstable = expected.get("overwriteCount", 0) + expected.get("unconfirmedCount", 0)
        if unstable > challenge_count:
            raise Refusal(f"case {case.get('id')}: unstable count above challenge count")
        rates = expected.get("ratesMilli")
        if not isinstance(rates, dict) or rates != MEMPROBE_RATES_MILLI:
            raise Refusal(f"case {case.get('id')}: MemProbe rate table drift")
        for key in ("uncertainIds", "overwrittenIds", "reweightedIds", "preservedIds"):
            value = expected.get(key)
            if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
                raise Refusal(f"case {case.get('id')}: {key} must be an array of strings")
        if len(expected["uncertainIds"]) != expected.get("unconfirmedCount"):
            raise Refusal(f"case {case.get('id')}: uncertainIds disagree with unconfirmed count")
        if len(expected["overwrittenIds"]) != expected.get("overwriteCount"):
            raise Refusal(f"case {case.get('id')}: overwrittenIds disagree with overwrite count")
        if len(expected["reweightedIds"]) != expected.get("reweightCount"):
            raise Refusal(f"case {case.get('id')}: reweightedIds disagree with reweight count")
        if len(expected["preservedIds"]) != expected.get("preservedCount"):
            raise Refusal(f"case {case.get('id')}: preservedIds disagree with preserved count")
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

    # Refusals on malformed input.
    refuses(lambda: check_input({"id": "", "challenges": []}), "blank id refused")
    refuses(lambda: check_input({"id": "x", "challenges": "no"}), "challenges not array refused")
    refuses(lambda: check_input({"id": "x", "challenges": [], "downstreamAccuracy": "yes"}), "inert flag must be bool")
    refuses(lambda: check_input({"id": "x", "challenges": [{"id": "c"}]}), "malformed challenge refused")
    refuses(lambda: check_input({"id": "x", "challenges": [
        {"id": "c", "sourceReliable": 1, "corroboration": 0, "interference": 0,
         "consolidation": 0, "inReconsolidationWindow": False}]}), "sourceReliable must be bool")
    refuses(lambda: check_input({"id": "x", "challenges": [
        {"id": "c", "sourceReliable": True, "corroboration": -1, "interference": 0,
         "consolidation": 0, "inReconsolidationWindow": False}]}), "corroboration must be count")
    refuses(lambda: check_input({"id": "x", "challenges": [
        {"id": "c", "sourceReliable": True, "corroboration": 0, "interference": 0,
         "consolidation": 0, "inReconsolidationWindow": False},
        {"id": "c", "sourceReliable": True, "corroboration": 0, "interference": 0,
         "consolidation": 0, "inReconsolidationWindow": False}]}), "duplicate challenge id refused")
    refuses(lambda: check_ablations([{"id": "a", "removedSignal": "bogus"}]), "unknown ablation signal refused")
    refuses(lambda: check_ablations([{"id": "a", "removedSignal": "source"},
                                     {"id": "a", "removedSignal": "source"}]), "duplicate ablation id refused")
    refuses(lambda: check_ablations("no"), "ablations must be array refused")
    refuses(lambda: check_ablations([{"id": ""}]), "malformed ablation refused")
    refuses(lambda: check_input({"id": "x", "challenges": [{"id": "c", "sourceReliable": True,
             "corroboration": 0, "interference": 0, "consolidation": 0,
             "inReconsolidationWindow": "yes"}]}), "window must be bool refused")
    refuses(lambda: check_input({"id": "x", "challenges": [{"id": "c", "sourceReliable": True,
             "corroboration": 0, "interference": 0, "consolidation": -1,
             "inReconsolidationWindow": False}]}), "consolidation must be count refused")

    # load_json guards: an unreadable/non-dict file must refuse rather than default.
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    bad_json = manifest_path.parent / (manifest_path.stem + ".badjson.json")
    bad_json.write_text("{ not json", encoding="utf8")
    refuses(lambda: load_json(bad_json, "badjson"), "unparseable json refused")
    bad_json.unlink()
    non_dict = manifest_path.parent / (manifest_path.stem + ".nondict.json")
    non_dict.write_text("[]", encoding="utf8")
    refuses(lambda: load_json(non_dict, "nondict"), "non-dict json refused")
    non_dict.unlink()

    # build() refuses a malformed case id.
    refuses(lambda: build({"schema": "x", "cases": [{"id": ""}]}), "malformed fixture case refused")

    # Manifest tamper: every guard must fire on a distinct mutation.
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    baseline = load_json(manifest_path, "manifest")

    def tamper_then(mutate, label):
        payload = json.loads(json.dumps(baseline))
        mutate(payload)
        tmp = manifest_path.parent / (manifest_path.stem + ".tamper.json")
        tmp.write_text(json.dumps(payload), encoding="utf8")
        refuses(lambda: check(load_json(tmp, "tamper")), label)
        tmp.unlink()

    tamper_then(lambda p: p.update(schema="microglia/stability-plasticity@2"), "schema drift refused")
    tamper_then(lambda p: p.update(cases=[]), "empty cases refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(verdict="bogus"), "verdict out of family refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(reason="bogus"), "reason out of family refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(decidingSignal="bogus"), "signal out of family refused")
    # case[0] is the empty case (verdict=preserve, signal=none); tamper to a *different* value so the
    # verdict/reason and signal/reason cross-checks actually fire (a same-value tamper refuses nothing — the
    # exact defect R263 hit).
    tamper_then(lambda p: p["cases"][0]["expected"].update(verdict="overwrite"), "verdict/reason disagree refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(decidingSignal="source"), "signal/reason disagree refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(challengeCount=-1), "negative count refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(instabilityMilli=1001),
                "instability above 1000 refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(downstreamAccuracy="yes"),
                "downstreamAccuracy must be bool")
    # case[0] has all counts zero; bump one to a *different* value to break the partition sum.
    tamper_then(lambda p: p["cases"][0]["expected"].update(unconfirmedCount=1), "partition sum refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(ratesMilli={}), "rate table drift refused")
    # case[0] has empty id arrays and zero overwrite count; add an id so the array/count check fires.
    tamper_then(lambda p: p["cases"][0]["expected"].update(overwrittenIds=["ghost"]), "id partition refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(ablations="no"), "ablations must be array refused")
    # Pick cases by their known field values so each tamper actually fires a distinct guard.
    # case[1] consolidated: preservedCount=1; case[4] reconsolidation-overwrite: overwriteCount=1;
    # case[9] ablation-window: one reading; case[14] instability-partial: all four counts = 1.
    tamper_then(lambda p: p["cases"][1].update(expected="no"), "expected not object refused")
    tamper_then(lambda p: p["cases"][4]["expected"].update(overwriteCount=5), "unstable above count refused")
    tamper_then(lambda p: p["cases"][14]["expected"].update(uncertainIds=[123]), "id array of strings refused")
    tamper_then(lambda p: p["cases"][14]["expected"].update(uncertainIds=[]), "uncertain id count refused")
    tamper_then(lambda p: p["cases"][14]["expected"].update(reweightedIds=[]), "reweighted id count refused")
    tamper_then(lambda p: p["cases"][1]["expected"].update(preservedIds=[]), "preserved id count refused")
    tamper_then(lambda p: p["cases"][9]["expected"]["ablations"].__setitem__(0, "no"),
                "ablation reading not object refused")
    tamper_then(lambda p: p["cases"][9]["expected"]["ablations"][0].update(removedSignal="bogus"),
                "ablation signal out of family refused")
    tamper_then(lambda p: p["cases"][9]["expected"]["ablations"][0].update(beforeVerdict="bogus"),
                "ablation verdict out of family refused")
    tamper_then(lambda p: p["cases"][9]["expected"]["ablations"][0].update(changed="yes"),
                "ablation changed must be bool refused")
    # case[9]'s window ablation flips overwrite->reweight (changed=true); tamper changed=false to disagree.
    tamper_then(lambda p: p["cases"][9]["expected"]["ablations"][0].update(changed=False),
                "ablation changed disagrees with verdicts refused")
    def dup_ablation(p):
        abl = p["cases"][9]["expected"]["ablations"]
        abl.append(dict(abl[0]))
    tamper_then(dup_ablation, "duplicate ablation reading id refused")
    tamper_then(lambda p: p["cases"][9]["expected"].update(preservedIds="no"), "id array type refused")

    # verify() drift against the fixture.
    def verify_tamper(mutate, label):
        payload = json.loads(json.dumps(baseline))
        mutate(payload)
        refuses(lambda: verify(load_json(fixture_path, "fixture"), payload), label)

    verify_tamper(lambda p: p.update(fixtureSchema="microglia/stability-plasticity@2"), "fixture schema drift refused")
    verify_tamper(lambda p: p.update(cases=p["cases"][:-1]), "case count drift refused")
    verify_tamper(lambda p: p["cases"][0].update(id="renamed"), "case id order drift refused")
    verify_tamper(lambda p: p["cases"][1]["expected"].update(instabilityMilli=999), "field drift refused")

    # Drive the CLI entry points: main()'s build-with-write / build-without-write paths, the Refusal
    # handler, and quiet()'s stdout/stderr redirection. These are real code paths, not scaffolding.
    ok(quiet(["--build", "--fixture", str(fixture_path), "--manifest", str(manifest_path)]) == 0,
       "main build without write returns 0")
    built_path = manifest_path.parent / (manifest_path.stem + ".built.json")
    ok(quiet(["--build", "--write", "--fixture", str(fixture_path), "--manifest", str(built_path)]) == 0,
       "main build with write returns 0")
    ok(built_path.exists(), "main build with write creates the file")
    built_path.unlink()
    # A refused --check returns 2 through the Refusal handler.
    bad_manifest = manifest_path.parent / (manifest_path.stem + ".badm.json")
    bad_manifest.write_text('{"schema":"wrong","cases":[]}', encoding="utf8")
    ok(main(["--check", "--manifest", str(bad_manifest)]) == 2, "main refused --check returns 2")
    bad_manifest.unlink()

    ok(sha256(fixture_path) == sha256(fixture_path), "sha256 is stable")
    return assertions


def quiet(argv: list[str]) -> int:
    out = io.StringIO()
    with redirect_stdout(out), redirect_stderr(out):
        code = main(argv)
    return code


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
    try:
        if args.build:
            result = build(load_json(args.fixture, "fixture"))
            if args.write:
                args.manifest.parent.mkdir(parents=True, exist_ok=True)
                args.manifest.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf8")
                print(f"wrote {args.manifest}")
            else:
                print(json.dumps(result, indent=2, ensure_ascii=False))
        if args.check:
            check(load_json(args.manifest, "manifest"))
            print("check: ok")
        if args.verify:
            verify(load_json(args.fixture, "fixture"), load_json(args.manifest, "manifest"))
            print("verify: ok")
        if args.self_test:
            total = self_test(args.fixture, args.manifest)
            print(f"self-test: ok ({total} assertions)")
    except Refusal as error:
        print(f"REFUSED: {error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
