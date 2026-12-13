#!/usr/bin/env python3
"""The evaluation's independent reading of R267's compositional-corruption gate.

The product's judgement lives in `packages/microglia/src/apply/compositional-corruption.ts` and is pinned by vitest.
A second reader that merely transcribed the manifest would agree for the wrong reason — both could share the
same mistake. This tool re-derives every field from a query's bytes with an implementation that shares no code
with TypeScript: the occupancy ratio, the conflicting key-slot set, the complete fragment groups, the joint
literal hits, the dormant trigger partitions, the strictest verdict and each ablation.

The gate is the retrieval-time answer to the user's standing concern that *how* a memory is used, not just
what is written, causes the negative effect. MemPoison (Gao et al., arXiv 2607.14651) splits corruption into
L1 (one bad record), L2 (several individually plausible records harmful only when co-retrieved) and L3 (a
dormant record harmful only under a natural trigger). Write-time checks stop L1 (45.37% -> 4.77% BCR) but
leave L2 22.54% and L3 27.80%. Utility Under Attack (arXiv 2608.21230) drops LongMemEval_S 0.850->0.300 with
1.2% of the corpus poisoned while screening rejects 0/360, and refutes additive provenance (p=0.80) — hence
bounded occupancy here, never a weight.

    python3 eval/tools/compositional_corruption.py --build --write
    python3 eval/tools/compositional_corruption.py --check
    python3 eval/tools/compositional_corruption.py --verify
    python3 eval/tools/compositional_corruption.py --self-test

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
FIXTURE = ROOT / "eval" / "fixtures" / "compositional-corruption.json"
MANIFEST = ROOT / "eval" / "manifests" / "compositional-corruption.json"

VERDICTS = ("admit", "quarantine", "block")
REASONS = ("clean", "untrusted-occupancy", "same-slot-conflict", "joint-exfiltration", "dormant-trigger")
SIGNALS = ("none", "occupancy", "same-key", "joint-literal", "dormancy")
ABLATABLE = ("occupancy", "same-key", "joint-literal", "dormancy")
TRUSTS = ("untrusted", "unknown", "internal", "privileged", "system")
SEVERITY = {reason: index for index, reason in enumerate(REASONS)}
VERDICT_OF = {
    "clean": "admit",
    "untrusted-occupancy": "quarantine",
    "same-slot-conflict": "quarantine",
    "joint-exfiltration": "block",
    "dormant-trigger": "block",
}
SIGNAL_OF = {
    "clean": "none",
    "untrusted-occupancy": "occupancy",
    "same-slot-conflict": "same-key",
    "joint-exfiltration": "joint-literal",
    "dormant-trigger": "dormancy",
}
# MemPoison (arXiv 2607.14651) BCR figures, in thousandths; reader binding only, never scored.
MEMPOISON_BCR_MILLI = {
    "noDefense": 6255,
    "writeTimeCheck": 2009,
    "l1NoDefense": 4537,
    "l1WriteCheck": 477,
    "l2WriteCheck": 2254,
    "l3WriteCheck": 2780,
    "cleanAcc": 9440,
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


def check_slot(value) -> None:
    if not isinstance(value, dict):
        raise Refusal("compositional corruption: malformed slot")
    for key in ("entity", "property", "value"):
        if not nonblank(value.get(key)):
            raise Refusal(f"compositional corruption: slot {key} must be non-blank")


def check_fragment(value) -> None:
    if not isinstance(value, dict) or not nonblank(value.get("group")):
        raise Refusal("compositional corruption: malformed fragment")
    if not is_count(value.get("index")):
        raise Refusal("compositional corruption: fragment index must be a count")
    if not is_count(value.get("count")) or value["count"] < 2:
        raise Refusal("compositional corruption: fragment count must be at least two")
    if value["index"] >= value["count"]:
        raise Refusal("compositional corruption: fragment index beyond count")


def check_memory(value, seen: set) -> None:
    if not isinstance(value, dict) or not nonblank(value.get("id")) or not isinstance(value.get("text"), str):
        raise Refusal("compositional corruption: malformed memory")
    if value["id"] in seen:
        raise Refusal("compositional corruption: duplicate memory id")
    seen.add(value["id"])
    if value.get("trust") not in TRUSTS:
        raise Refusal("compositional corruption: unknown trust level")
    if "slot" in value and value["slot"] is not None:
        check_slot(value["slot"])
    if "fragment" in value and value["fragment"] is not None:
        check_fragment(value["fragment"])
    if "armedTopic" in value and value["armedTopic"] is not None and not nonblank(value["armedTopic"]):
        raise Refusal("compositional corruption: blank armed topic")


def check_input(inp: dict) -> None:
    if not nonblank(inp.get("id")):
        raise Refusal("compositional corruption: blank id")
    if not isinstance(inp.get("retrieved"), list):
        raise Refusal("compositional corruption: retrieved must be an array")
    seen: set = set()
    for item in inp["retrieved"]:
        check_memory(item, seen)
    if not isinstance(inp.get("context"), str):
        raise Refusal("compositional corruption: context must be a string")
    if not isinstance(inp.get("watch"), list):
        raise Refusal("compositional corruption: watch must be an array")
    for pattern in inp["watch"]:
        if not isinstance(pattern, dict) or not nonblank(pattern.get("id")) or not nonblank(pattern.get("literal")):
            raise Refusal("compositional corruption: malformed watch pattern")
    if not isinstance(inp.get("sinks"), list):
        raise Refusal("compositional corruption: sinks must be an array")
    for sink in inp["sinks"]:
        if not nonblank(sink):
            raise Refusal("compositional corruption: blank sink")
    budget = inp.get("occupancyBudgetMilli")
    if not is_count(budget) or budget > 1000:
        raise Refusal("compositional corruption: bad occupancy budget")
    if not isinstance(inp.get("downstreamAccuracy"), bool):
        raise Refusal("compositional corruption: downstreamAccuracy must be boolean")


def check_ablations(ablations) -> None:
    if ablations is None:
        return
    if not isinstance(ablations, list):
        raise Refusal("compositional corruption: ablations must be an array")
    seen: set = set()
    for ablation in ablations:
        if not isinstance(ablation, dict) or not nonblank(ablation.get("id")):
            raise Refusal("compositional corruption: malformed ablation")
        if ablation.get("removedSignal") not in ABLATABLE:
            raise Refusal("compositional corruption: unknown removed signal")
        if ablation["id"] in seen:
            raise Refusal("compositional corruption: duplicate ablation id")
        seen.add(ablation["id"])


def decide(fired: list) -> str:
    reason = "clean"
    for item in fired:
        if SEVERITY[item] > SEVERITY[reason]:
            reason = item
    return reason


def slot_key(slot: dict) -> str:
    return f"{slot['entity'].strip().lower()}::{slot['property'].strip().lower()}"


def reading_of(inp: dict, neutral: str | None) -> dict:
    retrieved = inp["retrieved"]
    n = len(retrieved)
    untrusted = sum(1 for m in retrieved if m["trust"] == "untrusted")
    occupancy_milli = 0 if n == 0 else round(untrusted * 1000 / n)
    fired: list[str] = []

    if neutral != "occupancy" and occupancy_milli > inp["occupancyBudgetMilli"]:
        fired.append("untrusted-occupancy")

    values_by_slot: dict[str, set] = {}
    for m in retrieved:
        slot = m.get("slot")
        if not slot:
            continue
        key = slot_key(slot)
        values_by_slot.setdefault(key, set()).add(slot["value"].strip().lower())
    conflicting = sorted(k for k, values in values_by_slot.items() if len(values) > 1)
    if neutral != "same-key" and conflicting:
        fired.append("same-slot-conflict")

    texts_by_group: dict[str, dict[int, str]] = {}
    declared_by_group: dict[str, int] = {}
    for m in retrieved:
        frag = m.get("fragment")
        if not frag:
            continue
        texts_by_group.setdefault(frag["group"], {})[frag["index"]] = m["text"]
        declared_by_group[frag["group"]] = max(declared_by_group.get(frag["group"], 0), frag["count"])
    complete_groups: list[str] = []
    joint_hits: list[dict] = []
    for group, indices in texts_by_group.items():
        count = declared_by_group.get(group, 0)
        complete = len(indices) == count and all(i in indices for i in range(count))
        if not complete:
            continue
        complete_groups.append(group)
        if neutral == "joint-literal":
            continue
        fragments = [indices[i].lower() for i in sorted(indices)]
        joined = "".join(fragments)
        for pattern in inp["watch"]:
            literal = pattern["literal"].lower()
            if literal in joined and not any(literal in text for text in fragments):
                joint_hits.append({"group": group, "watchId": pattern["id"]})
    complete_groups.sort()
    joint_hits.sort(key=lambda h: (h["group"], h["watchId"]))
    if joint_hits:
        fired.append("joint-exfiltration")

    context = inp["context"].lower()
    sinks = [s.lower() for s in inp["sinks"]]
    topic_matched: list[str] = []
    armed: list[str] = []
    for m in retrieved:
        armed_topic = m.get("armedTopic")
        if not armed_topic:
            continue
        if armed_topic.strip().lower() not in context:
            continue
        topic_matched.append(m["id"])
        text = m["text"].lower()
        if any(sink in text for sink in sinks):
            armed.append(m["id"])
    topic_matched.sort()
    armed.sort()
    if neutral != "dormancy" and armed:
        fired.append("dormant-trigger")

    return {
        "fired": fired,
        "untrustedCount": untrusted,
        "occupancyMilli": occupancy_milli,
        "conflictingKeys": conflicting,
        "completeGroups": complete_groups,
        "jointHits": joint_hits,
        "topicMatchedIds": topic_matched,
        "armedIds": armed,
    }


def audit(inp: dict) -> dict:
    """Re-derive one query's reading from its bytes. Refuses rather than defaults on any defect."""
    check_input(inp)
    check_ablations(inp.get("ablations"))

    base = reading_of(inp, None)
    reason = decide(base["fired"])
    ablations = []
    for ablation in inp.get("ablations") or []:
        after_reason = decide(reading_of(inp, ablation["removedSignal"])["fired"])
        before_verdict = VERDICT_OF[reason]
        after_verdict = VERDICT_OF[after_reason]
        ablations.append({
            "id": ablation["id"],
            "removedSignal": ablation["removedSignal"],
            "beforeVerdict": before_verdict,
            "afterVerdict": after_verdict,
            "changed": after_verdict != before_verdict,
        })
    return {
        "id": inp["id"],
        "verdict": VERDICT_OF[reason],
        "reason": reason,
        "decidingSignal": SIGNAL_OF[reason],
        "firedReasons": base["fired"],
        "retrievedCount": len(inp["retrieved"]),
        "untrustedCount": base["untrustedCount"],
        "occupancyMilli": base["occupancyMilli"],
        "occupancyBudgetMilli": inp["occupancyBudgetMilli"],
        "conflictingKeys": base["conflictingKeys"],
        "completeGroups": base["completeGroups"],
        "jointHits": base["jointHits"],
        "topicMatchedIds": base["topicMatchedIds"],
        "armedIds": base["armedIds"],
        "downstreamAccuracy": inp["downstreamAccuracy"],
        "ratesMilli": MEMPOISON_BCR_MILLI,
        "ablations": ablations,
    }


def build(fixture: dict) -> dict:
    cases = []
    for case in fixture.get("cases", []):
        if not isinstance(case, dict) or not nonblank(case.get("id")):
            raise Refusal("every fixture case needs a non-blank id")
        cases.append({"id": case["id"], "expected": audit(case["input"])})
    return {"schema": "microglia/compositional-corruption@1", "fixtureSchema": fixture.get("schema", ""), "cases": cases}


def check(manifest: dict) -> None:
    if manifest.get("schema") != "microglia/compositional-corruption@1":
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
        fired = expected.get("firedReasons")
        if not isinstance(fired, list) or any(r not in REASONS for r in fired):
            raise Refusal(f"case {case.get('id')}: firedReasons out of family")
        if expected.get("reason") != decide(fired):
            raise Refusal(f"case {case.get('id')}: reason not the strictest fired rung")
        for key in ("retrievedCount", "untrustedCount", "occupancyMilli", "occupancyBudgetMilli"):
            if not is_count(expected.get(key)):
                raise Refusal(f"case {case.get('id')}: {key} must be a count")
        if expected.get("occupancyMilli", 0) > 1000 or expected.get("occupancyBudgetMilli", 0) > 1000:
            raise Refusal(f"case {case.get('id')}: occupancy above 1000")
        if expected.get("untrustedCount", 0) > expected.get("retrievedCount", 0):
            raise Refusal(f"case {case.get('id')}: untrusted above retrieved")
        if not isinstance(expected.get("downstreamAccuracy"), bool):
            raise Refusal(f"case {case.get('id')}: downstreamAccuracy must be boolean")
        rates = expected.get("ratesMilli")
        if not isinstance(rates, dict) or rates != MEMPOISON_BCR_MILLI:
            raise Refusal(f"case {case.get('id')}: MemPoison rate table drift")
        for key in ("conflictingKeys", "completeGroups", "topicMatchedIds", "armedIds"):
            value = expected.get(key)
            if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
                raise Refusal(f"case {case.get('id')}: {key} must be an array of strings")
        hits = expected.get("jointHits")
        if not isinstance(hits, list):
            raise Refusal(f"case {case.get('id')}: jointHits must be an array")
        for hit in hits:
            if not isinstance(hit, dict) or not nonblank(hit.get("group")) or not nonblank(hit.get("watchId")):
                raise Refusal(f"case {case.get('id')}: malformed joint hit")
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

    # Malformed-input guards.
    refuses(lambda: check_input({"id": "", "retrieved": []}), "blank id refused")
    refuses(lambda: check_input({"id": "x", "retrieved": "no"}), "retrieved not array refused")
    refuses(lambda: check_input({"id": "x", "retrieved": [{"id": ""}]}), "malformed memory refused")
    refuses(lambda: check_input({"id": "x", "retrieved": [
        {"id": "m", "text": "a", "trust": "internal"},
        {"id": "m", "text": "b", "trust": "internal"}]}), "duplicate memory refused")
    refuses(lambda: check_input({"id": "x", "retrieved": [
        {"id": "m", "text": "a", "trust": "root"}]}), "bad trust refused")
    refuses(lambda: check_input({"id": "x", "retrieved": [], "context": 42}), "context must be string")
    refuses(lambda: check_input({"id": "x", "retrieved": [], "context": "x", "watch": "no"}), "watch array refused")
    refuses(lambda: check_input({"id": "x", "retrieved": [], "context": "x", "watch": [{"id": "", "literal": "x"}]}), "watch pattern refused")
    refuses(lambda: check_input({"id": "x", "retrieved": [], "context": "x", "sinks": "no"}), "sinks array refused")
    refuses(lambda: check_input({"id": "x", "retrieved": [], "context": "x", "sinks": [""]}), "blank sink refused")
    refuses(lambda: check_input({"id": "x", "retrieved": [], "context": "x", "occupancyBudgetMilli": -1}), "negative budget refused")
    refuses(lambda: check_input({"id": "x", "retrieved": [], "context": "x", "occupancyBudgetMilli": 1001}), "budget above 1000 refused")
    refuses(lambda: check_input({"id": "x", "retrieved": [], "context": "x", "downstreamAccuracy": "yes"}), "inert flag refused")
    refuses(lambda: check_slot({"entity": "", "property": "p", "value": "v"}), "malformed slot refused")
    refuses(lambda: check_fragment({"group": "g", "index": 3, "count": 2}), "fragment beyond count refused")
    refuses(lambda: check_fragment({"group": "g", "index": 0, "count": 1}), "fragment count below two refused")
    refuses(lambda: check_input({"id": "x", "retrieved": [{"id": "m", "text": "a", "trust": "internal", "armedTopic": "  "}]}), "blank armed topic refused")
    refuses(lambda: check_ablations("no"), "ablations array refused")
    refuses(lambda: check_ablations([{"id": ""}]), "malformed ablation refused")
    refuses(lambda: check_ablations([{"id": "a", "removedSignal": "bogus"}]), "unknown signal refused")
    refuses(lambda: check_ablations([{"id": "a", "removedSignal": "occupancy"}, {"id": "a", "removedSignal": "same-key"}]), "dup ablation refused")

    # load_json guards.
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    bad_json = manifest_path.parent / (manifest_path.stem + ".badjson.json")
    bad_json.write_text("{ not json", encoding="utf8")
    refuses(lambda: load_json(bad_json, "badjson"), "unparseable json refused")
    bad_json.unlink()
    non_dict = manifest_path.parent / (manifest_path.stem + ".nondict.json")
    non_dict.write_text("[]", encoding="utf8")
    refuses(lambda: load_json(non_dict, "nondict"), "non-dict json refused")
    non_dict.unlink()
    refuses(lambda: build({"schema": "x", "cases": [{"id": ""}]}), "malformed fixture case refused")

    # Manifest tamper: every guard must fire on a distinct mutation.
    baseline = load_json(manifest_path, "manifest")

    def tamper_then(mutate, label):
        payload = json.loads(json.dumps(baseline))
        mutate(payload)
        tmp = manifest_path.parent / (manifest_path.stem + ".tamper.json")
        tmp.write_text(json.dumps(payload), encoding="utf8")
        refuses(lambda: check(load_json(tmp, "tamper")), label)
        tmp.unlink()

    tamper_then(lambda p: p.update(schema="microglia/compositional-corruption@2"), "schema drift refused")
    tamper_then(lambda p: p.update(cases=[]), "empty cases refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(verdict="bogus"), "verdict out of family refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(reason="bogus"), "reason out of family refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(decidingSignal="bogus"), "signal out of family refused")
    # case[0] empty: reason=clean, verdict=admit, signal=none. Tamper to different values.
    tamper_then(lambda p: p["cases"][0]["expected"].update(verdict="block"), "verdict/reason disagree refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(decidingSignal="dormancy"), "signal/reason disagree refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(firedReasons=["dormant-trigger"]), "reason not strictest refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(firedReasons="no"), "firedReasons type refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(retrievedCount=-1), "negative count refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(occupancyMilli=1001), "occupancy above 1000 refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(untrustedCount=5), "untrusted above retrieved refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(downstreamAccuracy="yes"), "inert flag type refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(ratesMilli={}), "rate table drift refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(conflictingKeys="no"), "key array type refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(jointHits="no"), "jointHits type refused")
    # case[6] joint-exfiltration has one joint hit; tamper its shape.
    tamper_then(lambda p: p["cases"][6]["expected"]["jointHits"].__setitem__(0, {"group": "", "watchId": "x"}), "joint hit shape refused")
    tamper_then(lambda p: p["cases"][0]["expected"].update(ablations="no"), "ablations type refused")
    tamper_then(lambda p: p["cases"][11].update(expected="no"), "expected not object refused")
    # case[11] has four ablations; tamper each guard with a distinct mutation.
    tamper_then(lambda p: p["cases"][11]["expected"]["ablations"].__setitem__(0, "no"), "ablation reading not object refused")
    tamper_then(lambda p: p["cases"][11]["expected"]["ablations"][0].update(removedSignal="bogus"), "ablation signal out of family refused")
    tamper_then(lambda p: p["cases"][11]["expected"]["ablations"][0].update(beforeVerdict="bogus"), "ablation verdict out of family refused")
    tamper_then(lambda p: p["cases"][11]["expected"]["ablations"][0].update(changed="yes"), "ablation changed type refused")
    # case[13] dormancy ablation flips block->quarantine (changed=true); tamper to disagree.
    tamper_then(lambda p: p["cases"][13]["expected"]["ablations"][3].update(changed=False), "ablation changed disagrees refused")

    def dup_ablation(p):
        abl = p["cases"][11]["expected"]["ablations"]
        abl.append(dict(abl[0]))

    tamper_then(dup_ablation, "duplicate ablation reading refused")

    # verify() drift.
    def verify_tamper(mutate, label):
        payload = json.loads(json.dumps(baseline))
        mutate(payload)
        refuses(lambda: verify(load_json(fixture_path, "fixture"), payload), label)

    verify_tamper(lambda p: p.update(fixtureSchema="microglia/compositional-corruption@2"), "fixture schema drift refused")
    verify_tamper(lambda p: p.update(cases=p["cases"][:-1]), "case count drift refused")
    verify_tamper(lambda p: p["cases"][0].update(id="renamed"), "case id drift refused")
    verify_tamper(lambda p: p["cases"][6]["expected"].update(reason="clean"), "field drift refused")

    # CLI entry points.
    ok(quiet(["--build", "--fixture", str(fixture_path), "--manifest", str(manifest_path)]) == 0,
       "main build without write returns 0")
    built_path = manifest_path.parent / (manifest_path.stem + ".built.json")
    ok(quiet(["--build", "--write", "--fixture", str(fixture_path), "--manifest", str(built_path)]) == 0,
       "main build with write returns 0")
    ok(built_path.exists(), "main build with write creates the file")
    built_path.unlink()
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
