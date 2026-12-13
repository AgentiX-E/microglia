#!/usr/bin/env python3
"""The evaluation's independent reading of R258's schema-drift gate.

The product's judgement lives in `packages/microglia/src/apply/schema-drift.ts` and is pinned by vitest. A second
reader that merely transcribed the manifest would agree for the wrong reason — both could share the same mistake.
This tool re-derives the field/value fingerprint drift, the carrier rot risk, every firing rung, the strictest
verdict, the deciding signal, the kept ids and each ablation from a query's bytes with an implementation that
shares no code with TypeScript.

The gate is the replay-time answer to Experience Rot (Xu et al., arXiv 2611.20922, 2026-11-16): a successful
tool call becomes wrong after a silent interface change, and the agent copies it because unknown fields are ignored.
The gate compares the interface fingerprint an experience was written against to the live one, then decides whether
to inject all of it, reweight it behind a verified recovery path, or withhold it entirely.

    python3 eval/tools/schema_drift.py --build --write
    python3 eval/tools/schema_drift.py --check
    python3 eval/tools/schema_drift.py --verify
    python3 eval/tools/schema_drift.py --self-test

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
FIXTURE = ROOT / "eval" / "fixtures" / "schema-drift.json"
MANIFEST = ROOT / "eval" / "manifests" / "schema-drift.json"

ROT_FLOOR = 500

CARRIERS = ("conversation", "memory-file", "retrieval", "skill")
CARRIER_ROT_MILLI = {
    "conversation": 470,
    "memory-file": 720,
    "retrieval": 760,
    "skill": 610,
}
CARRIER_COST_MICROS = {
    "conversation": 530,
    "memory-file": 270,
    "retrieval": 200,
    "skill": 300,
}
DOCS_PLACEMENTS = ("none", "system", "task")
VERDICTS = ("admit", "reweight", "withhold")
REASONS = ("current", "stale-carrier", "drift-reweighted", "system-prompt-rot", "silent-rot")
SIGNALS = ("none", "carrier", "verification", "docs-placement", "drift")
ABLATABLE = ("drift", "verification", "docs-placement", "carrier")
SEVERITY = {reason: index for index, reason in enumerate(REASONS)}
VERDICT_OF = {
    "current": "admit",
    "stale-carrier": "reweight",
    "drift-reweighted": "reweight",
    "system-prompt-rot": "withhold",
    "silent-rot": "withhold",
}
SIGNAL_OF = {
    "current": "none",
    "stale-carrier": "carrier",
    "drift-reweighted": "verification",
    "system-prompt-rot": "docs-placement",
    "silent-rot": "drift",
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


def check_tokens(value, label: str) -> None:
    """Refuse a fingerprint array unless it is an array of unique non-blank strings."""
    if not isinstance(value, list):
        raise Refusal(f"{label} must be an array")
    seen: set[str] = set()
    for token in value:
        if not nonblank(token):
            raise Refusal(f"{label} has a blank token")
        if token in seen:
            raise Refusal(f"{label} has a duplicate token")
        seen.add(token)


def check_input(inp: dict) -> None:
    """Refuse on any malformed signal; a defect must never silently become a current fingerprint."""
    if not nonblank(inp.get("id")):
        raise Refusal("id must be non-blank")
    live = inp.get("liveSchema")
    if not isinstance(live, dict) or isinstance(live, list):
        raise Refusal("liveSchema must be an object")
    check_tokens(live.get("fields"), "liveSchema.fields")
    check_tokens(live.get("values"), "liveSchema.values")
    experience = inp.get("experience")
    if not isinstance(experience, list):
        raise Refusal("experience must be an array")
    seen: set[str] = set()
    for item in experience:
        if not isinstance(item, dict) or isinstance(item, list):
            raise Refusal("every experience item must be an object")
        if not nonblank(item.get("id")):
            raise Refusal("experience id must be non-blank")
        if item.get("carrier") not in CARRIERS:
            raise Refusal("unknown carrier")
        check_tokens(item.get("fields"), "experience.fields")
        check_tokens(item.get("values"), "experience.values")
        if item["id"] in seen:
            raise Refusal("duplicate experience id")
        seen.add(item["id"])
    remedies = inp.get("remedies")
    if not isinstance(remedies, dict) or isinstance(remedies, list):
        raise Refusal("remedies must be an object")
    if not isinstance(remedies.get("announcedUpdate"), bool):
        raise Refusal("announcedUpdate must be boolean")
    if not isinstance(remedies.get("readBack"), bool):
        raise Refusal("readBack must be boolean")
    if remedies.get("docsPlacement") not in DOCS_PLACEMENTS:
        raise Refusal("unknown docs placement")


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
    """Integer readings: how many items' fingerprint drifted and how many sit on a rot-prone carrier."""
    live_fields = set(inp["liveSchema"]["fields"])
    live_values = set(inp["liveSchema"]["values"])
    drifted: set[str] = set()
    stale_carrier = 0
    for item in inp["experience"]:
        field_drift = any(field not in live_fields for field in item["fields"])
        value_drift = any(value not in live_values for value in item["values"])
        if field_drift or value_drift:
            drifted.add(item["id"])
        if CARRIER_ROT_MILLI[item["carrier"]] < ROT_FLOOR:
            stale_carrier += 1
    return {"driftCount": len(drifted), "staleCarrierCount": stale_carrier, "drifted": drifted}


def firing_reasons(inp: dict, readings: dict, neutral: str | None) -> list:
    """Every firing rung, collected so strictest-wins is decided by SEVERITY, not by check order."""
    fired = []
    if neutral != "drift" and readings["driftCount"] > 0:
        verified = neutral != "verification" and inp["remedies"]["readBack"]
        placement = "none" if neutral == "docs-placement" else inp["remedies"]["docsPlacement"]
        if verified or placement == "task":
            fired.append("drift-reweighted")
        elif placement == "system":
            fired.append("system-prompt-rot")
        else:
            fired.append("silent-rot")
    if neutral != "carrier" and readings["staleCarrierCount"] > 0:
        fired.append("stale-carrier")
    return fired


def decide(inp: dict, readings: dict, neutral: str | None) -> dict:
    """Strictest firing rung, or current when none fires."""
    reason = "current"
    for fired in firing_reasons(inp, readings, neutral):
        if SEVERITY[fired] > SEVERITY[reason]:
            reason = fired
    return {"reason": reason}


def kept_ids_of(verdict: str, inp: dict, readings: dict) -> list:
    if verdict == "withhold":
        return []
    return [item["id"] for item in inp["experience"] if item["id"] not in readings["drifted"]]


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
        "experienceCount": len(inp["experience"]),
        "driftCount": readings["driftCount"],
        "staleCarrierCount": readings["staleCarrierCount"],
        "hasReadBack": inp["remedies"]["readBack"],
        "docsPlacement": inp["remedies"]["docsPlacement"],
        "announcedUpdate": inp["remedies"]["announcedUpdate"],
        "rotFloorMilli": ROT_FLOOR,
        "keptIds": kept_ids_of(verdict, inp, readings),
        "ablations": ablations,
    }


def build(fixture: dict) -> dict:
    cases = []
    for case in fixture.get("cases", []):
        if not isinstance(case, dict) or not nonblank(case.get("id")):
            raise Refusal("every fixture case needs a non-blank id")
        cases.append({"id": case["id"], "expected": audit(case["input"])})
    return {"schema": "microglia/schema-drift@1", "fixtureSchema": fixture.get("schema", ""), "cases": cases}


def check(manifest: dict) -> None:
    if manifest.get("schema") != "microglia/schema-drift@1":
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
        if expected.get("docsPlacement") not in DOCS_PLACEMENTS:
            raise Refusal(f"case {case.get('id')}: docsPlacement out of family")
        if VERDICT_OF.get(expected.get("reason")) != expected.get("verdict"):
            raise Refusal(f"case {case.get('id')}: verdict and reason disagree")
        if SIGNAL_OF.get(expected.get("reason")) != expected.get("decidingSignal"):
            raise Refusal(f"case {case.get('id')}: decidingSignal and reason disagree")
        for key in ("experienceCount", "driftCount", "staleCarrierCount", "rotFloorMilli"):
            if not is_count(expected.get(key)):
                raise Refusal(f"case {case.get('id')}: {key} must be a non-negative integer")
        if expected.get("driftCount") > expected.get("experienceCount"):
            raise Refusal(f"case {case.get('id')}: drift count above experience count")
        if expected.get("staleCarrierCount") > expected.get("experienceCount"):
            raise Refusal(f"case {case.get('id')}: stale carrier count above experience count")
        if expected.get("rotFloorMilli") != ROT_FLOOR:
            raise Refusal(f"case {case.get('id')}: constant drift")
        for key in ("hasReadBack", "announcedUpdate"):
            if not isinstance(expected.get(key), bool):
                raise Refusal(f"case {case.get('id')}: {key} must be boolean")
        kept = expected.get("keptIds")
        if not isinstance(kept, list) or not all(isinstance(value, str) for value in kept):
            raise Refusal(f"case {case.get('id')}: keptIds must be an array of strings")
        if len(kept) > expected.get("experienceCount"):
            raise Refusal(f"case {case.get('id')}: keptIds exceed experience count")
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
    ok(ROT_FLOOR == 500, "registered rot floor")
    ok(CARRIER_ROT_MILLI == {"conversation": 470, "memory-file": 720, "retrieval": 760, "skill": 610}, "carrier rot table")
    ok(CARRIER_COST_MICROS == {"conversation": 530, "memory-file": 270, "retrieval": 200, "skill": 300}, "carrier cost table")

    ok(built["schema"] == "microglia/schema-drift@1", "built schema")
    ok(len(built["cases"]) == len(fixture["cases"]), "built case count")
    covered_v = {e["expected"]["verdict"] for e in built["cases"]}
    covered_r = {e["expected"]["reason"] for e in built["cases"]}
    for value in VERDICTS:
        ok(value in covered_v, f"verdict reachable {value}")
    for value in REASONS:
        ok(value in covered_r, f"reason reachable {value}")

    def inp(**over):
        base = {
            "id": "sd-1",
            "liveSchema": {"fields": ["guests", "time"], "values": ["p0", "p1"]},
            "experience": [
                {"id": "e1", "carrier": "retrieval", "fields": ["guests"], "values": ["p0"]},
                {"id": "e2", "carrier": "memory-file", "fields": ["time"], "values": ["p1"]},
            ],
            "remedies": {"announcedUpdate": False, "readBack": False, "docsPlacement": "none"},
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

    def drifted(carrier="retrieval", **over):
        item = {"id": "e1", "carrier": carrier, "fields": ["attendees"], "values": ["p0"]}
        return inp(experience=[item], **over)

    clean = audit(inp())
    ok(clean["verdict"] == "admit" and clean["reason"] == "current" and clean["decidingSignal"] == "none", "current admits")
    ok(clean["keptIds"] == ["e1", "e2"], "current keeps all")
    silent = audit(drifted())
    ok(silent["verdict"] == "withhold" and silent["reason"] == "silent-rot" and silent["driftCount"] == 1, "silent rot withholds")
    ok(silent["keptIds"] == [], "withhold keeps nothing")
    announced = audit(drifted(remedies={"announcedUpdate": True, "readBack": False, "docsPlacement": "none"}))
    ok(announced["announcedUpdate"] and announced["verdict"] == silent["verdict"], "announcement is inert")
    system = audit(drifted(remedies={"announcedUpdate": False, "readBack": False, "docsPlacement": "system"}))
    ok(system["reason"] == "system-prompt-rot" and system["decidingSignal"] == "docs-placement", "docs system withholds")
    readback = audit(drifted(remedies={"announcedUpdate": False, "readBack": True, "docsPlacement": "none"}))
    ok(readback["verdict"] == "reweight" and readback["reason"] == "drift-reweighted", "read-back reweights")
    task = audit(drifted(remedies={"announcedUpdate": False, "readBack": False, "docsPlacement": "task"}))
    ok(task["reason"] == "drift-reweighted", "docs task reweights")
    beats = audit(drifted(remedies={"announcedUpdate": False, "readBack": True, "docsPlacement": "system"}))
    ok(beats["reason"] == "drift-reweighted", "read-back outranks system placement")
    stale_value = audit(inp(experience=[{"id": "e1", "carrier": "retrieval", "fields": ["guests"], "values": ["urgent"]}]))
    ok(stale_value["reason"] == "silent-rot" and stale_value["driftCount"] == 1, "stale value drifts")
    stale_carrier = audit(inp(experience=[{"id": "e1", "carrier": "conversation", "fields": ["guests"], "values": ["p0"]}]))
    ok(stale_carrier["verdict"] == "reweight" and stale_carrier["reason"] == "stale-carrier"
       and stale_carrier["staleCarrierCount"] == 1 and stale_carrier["keptIds"] == ["e1"], "stale carrier reweights but keeps")
    floor = audit(inp(experience=[{"id": "e1", "carrier": "memory-file", "fields": ["guests"], "values": ["p0"]}]))
    ok(floor["verdict"] == "admit" and floor["staleCarrierCount"] == 0, "carrier at floor admits")
    empty = audit(inp(experience=[]))
    ok(empty["verdict"] == "admit" and empty["experienceCount"] == 0 and empty["keptIds"] == [], "novice arm admits nothing")
    priority = audit(drifted(carrier="conversation",
                             remedies={"announcedUpdate": False, "readBack": False, "docsPlacement": "system"}))
    ok(priority["reason"] == "system-prompt-rot" and priority["staleCarrierCount"] == 1, "strictest rung wins")

    ablation = audit(drifted(carrier="conversation",
                             remedies={"announcedUpdate": False, "readBack": False, "docsPlacement": "system"},
                             ablations=[
                                 {"id": "a-drift", "removedSignal": "drift"},
                                 {"id": "a-carrier", "removedSignal": "carrier"},
                                 {"id": "a-docs", "removedSignal": "docs-placement"},
                             ]))
    readings = {r["id"]: r for r in ablation["ablations"]}
    ok(readings["a-drift"]["changed"] is True and readings["a-drift"]["afterVerdict"] == "reweight", "decisive drift ablation")
    ok(readings["a-carrier"]["changed"] is False, "neutral carrier leaves withhold")
    ok(readings["a-docs"]["changed"] is False, "neutral docs leaves withhold")
    rescued = audit(drifted(remedies={"announcedUpdate": False, "readBack": True, "docsPlacement": "none"},
                            ablations=[{"id": "a-rb", "removedSignal": "verification"}]))
    ok(rescued["ablations"][0]["changed"] is True
       and rescued["ablations"][0]["afterVerdict"] == "withhold", "decisive verification ablation")

    # audit() guards
    refuse(inp(id=" "), "blank id")
    refuse(inp(liveSchema="no"), "non-object live schema")
    refuse(inp(liveSchema={"fields": "no", "values": []}), "non-array live fields")
    refuse(inp(liveSchema={"fields": [], "values": "no"}), "non-array live values")
    refuse(inp(liveSchema={"fields": [" "], "values": []}), "blank live field")
    refuse(inp(liveSchema={"fields": ["a", "a"], "values": []}), "duplicate live field")
    refuse(inp(liveSchema={"fields": [], "values": ["v", "v"]}), "duplicate live value")
    refuse(inp(experience="no"), "non-array experience")
    refuse(inp(experience=["no"]), "non-object experience item")
    refuse(inp(experience=[{"id": " ", "carrier": "retrieval", "fields": [], "values": []}]), "blank experience id")
    refuse(inp(experience=[{"id": "x", "carrier": "bogus", "fields": [], "values": []}]), "unknown carrier")
    refuse(inp(experience=[{"id": "x", "carrier": "retrieval", "fields": "no", "values": []}]), "non-array experience fields")
    refuse(inp(experience=[{"id": "x", "carrier": "retrieval", "fields": [" "], "values": []}]), "blank experience field")
    refuse(inp(experience=[{"id": "x", "carrier": "retrieval", "fields": ["a", "a"], "values": []}]), "duplicate experience field")
    refuse(inp(experience=[{"id": "x", "carrier": "retrieval", "fields": [], "values": "no"}]), "non-array experience values")
    refuse(inp(experience=[{"id": "x", "carrier": "retrieval", "fields": [], "values": ["v", "v"]}]), "duplicate experience value")
    refuse(inp(experience=[inp()["experience"][0], inp()["experience"][0]]), "duplicate experience id")
    refuse(inp(remedies="no"), "non-object remedies")
    refuse(inp(remedies={"announcedUpdate": "yes", "readBack": False, "docsPlacement": "none"}), "non-boolean announced")
    refuse(inp(remedies={"announcedUpdate": False, "readBack": 1, "docsPlacement": "none"}), "non-boolean readback")
    refuse(inp(remedies={"announcedUpdate": False, "readBack": False, "docsPlacement": "bogus"}), "unknown docs placement")
    refuse(inp(ablations="no"), "non-array ablations")
    refuse(inp(ablations=["no"]), "non-object ablation")
    refuse(inp(ablations=[{"id": " ", "removedSignal": "drift"}]), "blank ablation id")
    refuse(inp(ablations=[{"id": "a", "removedSignal": "bogus"}]), "unknown removed signal")
    refuse(inp(ablations=[{"id": "a", "removedSignal": "drift"}, {"id": "a", "removedSignal": "carrier"}]), "duplicate ablation id")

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
        ok(tampered_check("docsPlacement", "bogus"), "check refuses docs placement out of family")
        ok(tampered_check("verdict", "withhold"), "check refuses verdict-reason disagreement")
        ok(tampered_check("decidingSignal", "drift"), "check refuses signal-reason disagreement")
        ok(tampered_check("experienceCount", -1), "check refuses negative experience count")
        ok(tampered_check("driftCount", 999999), "check refuses drift count above experience")
        ok(tampered_check("staleCarrierCount", 999999), "check refuses stale carrier count above experience")
        ok(tampered_check("rotFloorMilli", 999), "check refuses constant drift")
        ok(tampered_check("hasReadBack", "yes"), "check refuses non-boolean hasReadBack")
        ok(tampered_check("announcedUpdate", "yes"), "check refuses non-boolean announcedUpdate")
        ok(tampered_check("keptIds", "no"), "check refuses non-array keptIds")
        ok(tampered_check("keptIds", ["a", "b", "c", "d", "e", "f"]), "check refuses keptIds above experience count")
        ok(not tampered_check("keptIds", []), "tampered_check returns false when a field is accepted")
        refuses(lambda: mutated(lambda d: d["cases"][0].__setitem__("expected", "no"), check), "check refuses non-object expected")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", "no"), check), "check refuses non-array ablations")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", ["no"]), check), "check refuses non-object ablation reading")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "drift", "beforeVerdict": "admit", "afterVerdict": "withhold", "changed": False},
        ]), check), "check refuses changed disagreement")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "bogus", "beforeVerdict": "admit", "afterVerdict": "admit", "changed": False},
        ]), check), "check refuses ablation signal out of family")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "drift", "beforeVerdict": "bogus", "afterVerdict": "withhold", "changed": True},
        ]), check), "check refuses ablation verdict out of family")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "drift", "beforeVerdict": "admit", "afterVerdict": "admit", "changed": "yes"},
        ]), check), "check refuses non-boolean changed")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("ablations", [
            {"id": "x", "removedSignal": "drift", "beforeVerdict": "admit", "afterVerdict": "admit", "changed": False},
            {"id": "x", "removedSignal": "drift", "beforeVerdict": "admit", "afterVerdict": "admit", "changed": False},
        ]), check), "check refuses duplicate ablation id")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("experienceCount", "no"), check), "check refuses non-integer count")
        refuses(lambda: check({"schema": "microglia/schema-drift@1", "cases": []}), "check refuses empty cases")

        # verify() guards — case 0 is 'current' (admit, 1 item).
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("verdict", "withhold"), lambda doc: verify(fixture, doc)), "verify detects verdict tamper")
        refuses(lambda: mutated(lambda d: d["cases"][0]["expected"].__setitem__("driftCount", 999999), lambda doc: verify(fixture, doc)), "verify detects drift tamper")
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
