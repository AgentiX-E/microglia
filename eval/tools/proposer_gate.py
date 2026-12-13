#!/usr/bin/env python3
"""R301b - the evaluation's independent reading of the twenty-fifth gate's *pack* fields.

`proposer_value.py` certifies the ladder: given a set's signals it re-derives the verdict, the reason, the deciding
signal, the price and every ablation. What it cannot say is what the *pack* will publish, because two of the six
fields the pack records are not the ladder's: how many candidates the gate was asked about, and how many it withheld.

Those two are the whole runtime contract, and they are where a set-level gate differs from every gate before it:

  * `withheld` is the entire set or nothing - never a subset. A gate that decided on a set has no partial
    disposition, and a number between `0` and `candidates` would let a reader believe in a subset that never existed;
  * an emptied set is not a named silence. The pack leaves `suppressed` unset, so "a gate withdrew this" stays
    distinguishable from "nothing matched".

This tool derives both from the fixture's bytes and pins them in a manifest the product must reproduce. It does not
re-implement the ladder: it imports `proposer_value.audit`, so the two readers cannot drift *on the ladder*, and the
only thing that is independently derived here is the arithmetic the ladder does not own.

It also derives the two arms the gate is measured against, because a gate that withholds nothing and a gate that
withholds everything both look like work:

  * `blind` - the three value signals sit at their boundaries, so only cost and an empty set can fire. It is what a
    pure budget checkpoint would have done. Substituting the boundary value is exactly the neutralisation the
    ladder's own single-signal ablation performs, so an arm and an ablation agree by construction.
  * `floor` - no threshold at all: admit, and still price the set.

Because muting can only remove firing rungs, the withholding is nested: `full >= blind >= floor = 0`. That is a
falsifiable structural law rather than a claim, and it is checked on every case.

    python3 eval/tools/proposer_gate.py --build --write
    python3 eval/tools/proposer_gate.py --check
    python3 eval/tools/proposer_gate.py --verify
    python3 eval/tools/proposer_gate.py --self-test

No model was called here; the whole readback is integers and zero cost.
"""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
from pathlib import Path

# CI invokes this script from the repository root, so the sibling reader is not on sys.path by accident.
sys.path.insert(0, str(Path(__file__).resolve().parent))
import proposer_value as PV  # noqa: E402  (the ladder is deliberately shared, not re-implemented)

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "eval" / "fixtures" / "proposer-gate.json"
MANIFEST = ROOT / "eval" / "manifests" / "proposer-gate.json"

SCHEMA = "microglia/proposer-gate@1"
FIXTURE_SCHEMA = "microglia/proposer-gate-inputs@1"
ARMS = ("full", "blind", "floor")
WITHHOLDING = ("abstain", "reject")
SIGNAL_KEYS = ("fragmentationMilli", "witnessMilli", "chainedShareMilli")
MONEY_KEYS = ("unitCostMicros", "budgetMicros")


class Refusal(Exception):
    pass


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


def is_milli(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 1000


def ladder_input(case: dict) -> dict:
    """The ladder input a case implies, with the candidate count taken from the set the pack hands over.

    The fixture declares the set size once. Deriving `candidateCount` from it rather than letting a case state both
    makes it impossible to certify a gate that priced a count it was not given - the one wiring bug a set-level gate
    can have and no per-claim gate can.
    """
    if not isinstance(case, dict):
        raise Refusal("every fixture case must be an object")
    if not nonblank(case.get("id")):
        raise Refusal("every fixture case needs a non-blank id")
    candidates = case.get("candidates")
    if not is_count(candidates):
        raise Refusal(f"case {case['id']}: candidates must be a non-negative integer")
    signals = case.get("signals")
    if not isinstance(signals, dict):
        raise Refusal(f"case {case['id']}: signals must be an object")
    for key in SIGNAL_KEYS:
        if not is_milli(signals.get(key)):
            raise Refusal(f"case {case['id']}: {key} must be an integer in [0,1000]")
    for key in MONEY_KEYS:
        if not is_count(signals.get(key)):
            raise Refusal(f"case {case['id']}: {key} must be a non-negative integer")
    return {"id": case["id"], "candidateCount": candidates,
            **{key: signals[key] for key in SIGNAL_KEYS}, **{key: signals[key] for key in MONEY_KEYS}}


def arm_value(case: dict, arm: str) -> dict:
    """One arm's set decision, derived through the shared ladder (except `floor`, which has no ladder)."""
    inp = ladder_input(case)
    if arm == "full":
        return PV.audit(inp)
    if arm == "blind":
        return PV.audit({**inp,
                         "fragmentationMilli": PV.FRAGMENTATION_FLOOR,
                         "witnessMilli": PV.WITNESS_FLOOR,
                         "chainedShareMilli": PV.CHAINED_CEILING})
    if arm == "floor":
        return {"id": inp["id"], "verdict": "admit", "reason": "worth-proposing",
                "decidingSignal": "none", "estimatedCostMicros": PV.cost_of(inp),
                "overBudgetByMicros": 0, "candidateCount": inp["candidateCount"],
                "fragmentationFloorMilli": PV.FRAGMENTATION_FLOOR,
                "witnessFloorMilli": PV.WITNESS_FLOOR,
                "chainedCeilingMilli": PV.CHAINED_CEILING, "ablations": []}
    raise Refusal(f"unknown arm: {arm}")


def withheld_of(candidates: int, verdict: str) -> int:
    """The whole set or nothing. Set-level, so there is no third answer."""
    if not is_count(candidates):
        raise Refusal("candidates must be a non-negative integer")
    return candidates if verdict in WITHHOLDING else 0


def gate_reading(candidates: int, value: dict) -> dict:
    """The six fields the pack publishes, in the order the product declares them."""
    verdict = value.get("verdict")
    if verdict not in PV.VERDICTS:
        raise Refusal(f"verdict out of family: {verdict}")
    return {"verdict": verdict, "reason": value.get("reason"),
            "decidingSignal": value.get("decidingSignal"),
            "estimatedCostMicros": value.get("estimatedCostMicros"),
            "candidates": candidates, "withheld": withheld_of(candidates, verdict)}


def arm_reading(case: dict, arm: str) -> dict:
    """What one arm does to the set: the verdict, the count it withholds, and whether the set survives."""
    value = arm_value(case, arm)
    withheld = withheld_of(case["candidates"], value["verdict"])
    return {"verdict": value["verdict"], "withheld": withheld, "survives": withheld == 0}


def audit(case: dict) -> dict:
    """Re-derive one case's pack-level reading and its three-arm matrix from the fixture's bytes."""
    candidates = case["candidates"]
    arms = {arm: arm_reading(case, arm) for arm in ARMS}
    return {"id": case["id"], "candidates": candidates,
            "proposerGate": gate_reading(candidates, arm_value(case, "full")), "arms": arms}


def build(fixture: dict) -> dict:
    cases = []
    for case in fixture.get("cases", []):
        cases.append({"id": case.get("id"), "expected": audit(case)})
    return {"schema": SCHEMA, "fixtureSchema": fixture.get("schema", ""), "cases": cases}


def check(manifest: dict) -> None:
    """Refuse a manifest whose arithmetic, vocabulary or nesting is wrong - never average a defect away."""
    if manifest.get("schema") != SCHEMA:
        raise Refusal("manifest schema mismatch")
    cases = manifest.get("cases")
    if not isinstance(cases, list) or not cases:
        raise Refusal("manifest cases must be a non-empty array")
    for case in cases:
        cid = case.get("id")
        expected = case.get("expected")
        if not isinstance(expected, dict):
            raise Refusal(f"case {cid}: expected must be an object")
        candidates = expected.get("candidates")
        if not is_count(candidates):
            raise Refusal(f"case {cid}: candidates must be a non-negative integer")
        gate = expected.get("proposerGate")
        if not isinstance(gate, dict):
            raise Refusal(f"case {cid}: proposerGate must be an object")
        if gate.get("verdict") not in PV.VERDICTS:
            raise Refusal(f"case {cid}: verdict out of family")
        if gate.get("reason") not in PV.REASONS:
            raise Refusal(f"case {cid}: reason out of family")
        if PV.VERDICT_OF.get(gate.get("reason")) != gate.get("verdict"):
            raise Refusal(f"case {cid}: verdict and reason disagree")
        if not is_count(gate.get("estimatedCostMicros")):
            raise Refusal(f"case {cid}: estimatedCostMicros must be a non-negative integer")
        if gate.get("candidates") != candidates:
            raise Refusal(f"case {cid}: the gate priced a count it was not given")
        if gate.get("withheld") != withheld_of(candidates, gate["verdict"]):
            raise Refusal(f"case {cid}: withheld disagrees with the verdict")
        arms = expected.get("arms")
        if not isinstance(arms, dict) or sorted(arms) != sorted(ARMS):
            raise Refusal(f"case {cid}: arms must be exactly {list(ARMS)}")
        for arm in ARMS:
            reading = arms[arm]
            if not isinstance(reading, dict):
                raise Refusal(f"case {cid}: arm {arm} must be an object")
            if reading.get("verdict") not in PV.VERDICTS:
                raise Refusal(f"case {cid}: arm {arm} verdict out of family")
            if reading.get("withheld") != withheld_of(candidates, reading["verdict"]):
                raise Refusal(f"case {cid}: arm {arm} withheld disagrees with its verdict")
            if reading.get("survives") is not (reading["withheld"] == 0):
                raise Refusal(f"case {cid}: arm {arm} survives disagrees with withheld")
        if arms["full"]["verdict"] != gate["verdict"] or arms["full"]["withheld"] != gate["withheld"]:
            raise Refusal(f"case {cid}: the full arm disagrees with the published reading")
        if not arms["full"]["withheld"] >= arms["blind"]["withheld"] >= arms["floor"]["withheld"] == 0:
            raise Refusal(f"case {cid}: withholding is not nested full >= blind >= floor = 0")


def verify(fixture: dict, manifest: dict) -> None:
    if manifest.get("fixtureSchema") != fixture.get("schema"):
        raise Refusal("manifest does not describe this fixture")
    cases = fixture.get("cases", [])
    declared = manifest.get("cases", [])
    if len(cases) != len(declared):
        raise Refusal("case count drift between fixture and manifest")
    for source, pin in zip(cases, declared):
        if source.get("id") != pin.get("id"):
            raise Refusal("case id order drift")
        derived = audit(source)
        for key, value in pin["expected"].items():
            if derived.get(key) != value:
                raise Refusal(f"case {source.get('id')}: field {key} drift: derived={derived.get(key)} manifest={value}")


def self_test(fixture_path: Path, manifest_path: Path) -> int:
    """Drive every refusal, law and CLI branch with temporary files. Any failed assertion raises Refusal."""
    assertions = 0

    def ok(condition: bool, label: str) -> None:
        nonlocal assertions
        assertions += 1
        if not condition:
            raise Refusal(f"self-test failed: {label}")

    def refuses(function, label) -> None:
        try:
            function()
        except Refusal:
            ok(True, label)
            return
        ok(False, label)

    fixture = load_json(fixture_path, "fixture")
    built = build(fixture)
    check(built)
    verify(fixture, built)
    ok(built["schema"] == SCHEMA and built["fixtureSchema"] == FIXTURE_SCHEMA, "built schemas")
    ok(len(built["cases"]) == len(fixture["cases"]), "built case count")

    # Vocabulary coverage: a case set that cannot reach a verdict does not certify that verdict.
    verdicts = {c["expected"]["proposerGate"]["verdict"] for c in built["cases"]}
    for value in PV.VERDICTS:
        ok(value in verdicts, f"verdict reachable {value}")
    full = [c["expected"]["arms"]["full"] for c in built["cases"]]
    ok(any(a["survives"] for a in full), "some set survives")
    ok(any(not a["survives"] for a in full), "some set is withheld")
    ok(any(not a["survives"] and c["expected"]["candidates"] > 0 for a, c in zip(full, built["cases"])),
       "a non-empty set is withheld")
    ok(any(c["expected"]["arms"]["blind"] != c["expected"]["arms"]["full"] for c in built["cases"]),
       "the blind arm changes at least one case")
    ok(any(c["expected"]["arms"]["floor"] != c["expected"]["arms"]["blind"] for c in built["cases"]),
       "the floor arm changes at least one case")
    ok(sum(1 for c in built["cases"] if c["expected"]["arms"]["blind"] == c["expected"]["arms"]["full"]) >= 1,
       "at least one case where blind agrees, so blind is not merely 'less strict'")
    ok(any(c["expected"]["candidates"] == 0 and c["expected"]["proposerGate"]["withheld"] == 0
           and c["expected"]["proposerGate"]["verdict"] == "reject" for c in built["cases"]),
       "an empty set is refused without withholding anything")

    def case(**over):
        base = {"id": "cg-1", "candidates": 5,
                "signals": {"fragmentationMilli": 600, "witnessMilli": 700, "chainedShareMilli": 100,
                            "unitCostMicros": 10000, "budgetMicros": 200000}}
        base.update(over)
        return base

    ok(withheld_of(3, "abstain") == 3 and withheld_of(3, "reject") == 3, "both refusals withhold the set")
    ok(withheld_of(3, "admit") == 0 and withheld_of(3, "reweight") == 0, "soft verdicts withhold nothing")
    refuses(lambda: withheld_of(-1, "admit"), "refuse negative candidates")
    refuses(lambda: gate_reading(1, {"verdict": "bogus"}), "refuse verdict out of family")
    refuses(lambda: arm_value(case(), "sideways"), "refuse unknown arm")

    # The blind arm must agree with the ladder's own neutralisation wherever it is the same mutation: muting a value
    # signal means putting it on its boundary, which is exactly what the certified single-signal ablation does. The
    # cost rung is the exception and must stay: a budget checkpoint is what `blind` *is*.
    def probe_with(**signals) -> dict:
        base = {"fragmentationMilli": 900, "witnessMilli": 900, "chainedShareMilli": 100,
                "unitCostMicros": 10000, "budgetMicros": 200000}
        base.update(signals)
        return case(signals=base)

    for signal, firing in (("fragmentation", {"fragmentationMilli": 0}),
                           ("witness", {"witnessMilli": 100}),
                           ("chaining", {"chainedShareMilli": 800})):
        probe = probe_with(**firing)
        inp = ladder_input(probe)
        ablated = PV.audit({**inp, "ablations": [{"id": "a", "removedSignal": signal}]})["ablations"][0]
        blind = arm_value(probe, "blind")
        ok(ablated["changed"] is True, f"{signal}: the single-signal ablation is decisive on its own probe")
        ok(ablated["afterVerdict"] == blind["verdict"], f"{signal}: blind equals the ladder's neutralisation")
    over = case(signals={"fragmentationMilli": 900, "witnessMilli": 900, "chainedShareMilli": 100,
                         "unitCostMicros": 10000, "budgetMicros": 0})
    ok(arm_value(over, "blind")["verdict"] == "reject", "blind keeps the cost rung")
    ok(PV.audit({**ladder_input(over), "ablations": [{"id": "a", "removedSignal": "cost"}]})["ablations"][0]["afterVerdict"]
       == "admit", "the cost ablation is what blind refuses to do")

    # ladder_input / build guards.
    refuses(lambda: ladder_input("no"), "refuse a non-object case")
    refuses(lambda: ladder_input({"id": " ", "candidates": 1, "signals": case()["signals"]}), "refuse a blank case id")
    refuses(lambda: ladder_input(case(candidates=-1)), "refuse negative candidates")
    refuses(lambda: ladder_input(case(candidates=1.5)), "refuse non-integer candidates")
    refuses(lambda: ladder_input(case(signals="no")), "refuse non-object signals")
    refuses(lambda: ladder_input(case(signals={**case()["signals"], "witnessMilli": 1001})), "refuse witness above 1000")
    refuses(lambda: ladder_input(case(signals={**case()["signals"], "chainedShareMilli": -1})), "refuse negative chaining")
    refuses(lambda: ladder_input(case(signals={**case()["signals"], "unitCostMicros": -1})), "refuse negative unit cost")
    refuses(lambda: ladder_input(case(signals={**case()["signals"], "budgetMicros": True})), "refuse a boolean budget")

    with tempfile.TemporaryDirectory() as tmp:
        temp = Path(tmp)
        list_doc = temp / "list.json"
        list_doc.write_text("[]", encoding="utf8")
        refuses(lambda: load_json(list_doc, "list"), "load_json refuses a non-object")
        refuses(lambda: load_json(temp / "missing.json", "missing"), "load_json refuses a missing file")
        bad = temp / "bad.json"
        bad.write_text("{ not json", encoding="utf8")
        refuses(lambda: load_json(bad, "bad"), "load_json refuses invalid JSON")

        def tamper(mutator) -> None:
            doc = json.loads(json.dumps(built))
            mutator(doc)
            check(doc)

        refuses(lambda: tamper(lambda d: d.__setitem__("schema", "wrong")), "check refuses schema mismatch")
        refuses(lambda: check({"schema": SCHEMA, "cases": []}), "check refuses empty cases")
        refuses(lambda: check({"schema": SCHEMA}), "check refuses a missing case list")
        refuses(lambda: tamper(lambda d: d["cases"][0].__setitem__("expected", "no")), "check refuses non-object expected")
        refuses(lambda: tamper(lambda d: d["cases"][0]["expected"].__setitem__("candidates", "no")), "check refuses non-integer candidates")
        refuses(lambda: tamper(lambda d: d["cases"][0]["expected"].__setitem__("proposerGate", "no")), "check refuses non-object proposerGate")
        refuses(lambda: tamper(lambda d: d["cases"][0]["expected"]["proposerGate"].__setitem__("verdict", "bogus")), "check refuses verdict out of family")
        refuses(lambda: tamper(lambda d: d["cases"][0]["expected"]["proposerGate"].__setitem__("reason", "bogus")), "check refuses reason out of family")
        refuses(lambda: tamper(lambda d: d["cases"][0]["expected"]["proposerGate"].__setitem__("verdict", "reject")), "check refuses verdict-reason disagreement")
        refuses(lambda: tamper(lambda d: d["cases"][0]["expected"]["proposerGate"].__setitem__("estimatedCostMicros", -1)), "check refuses negative cost")
        refuses(lambda: tamper(lambda d: d["cases"][0]["expected"]["proposerGate"].__setitem__("candidates", 99)), "check refuses a mis-priced count")
        refuses(lambda: tamper(lambda d: d["cases"][0]["expected"]["proposerGate"].__setitem__("withheld", 1)), "check refuses a partial withholding")
        refuses(lambda: tamper(lambda d: d["cases"][0]["expected"].__setitem__("arms", {"full": d["cases"][0]["expected"]["arms"]["full"]})), "check refuses a missing arm")
        refuses(lambda: tamper(lambda d: d["cases"][0]["expected"]["arms"].__setitem__("full", "no")), "check refuses a non-object arm")
        refuses(lambda: tamper(lambda d: d["cases"][0]["expected"]["arms"]["full"].__setitem__("verdict", "bogus")), "check refuses an arm verdict out of family")
        refuses(lambda: tamper(lambda d: d["cases"][0]["expected"]["arms"]["full"].__setitem__("withheld", 1)), "check refuses an arm withholding a subset")
        refuses(lambda: tamper(lambda d: d["cases"][0]["expected"]["arms"]["floor"].__setitem__("survives", False)), "check refuses an arm survives disagreement")
        rejects = next(i for i, c in enumerate(built["cases"]) if not c["expected"]["arms"]["full"]["survives"])
        admits = next(i for i, c in enumerate(built["cases"]) if c["expected"]["arms"]["full"]["survives"])

        def full_disagrees(doc):
            # Internally consistent (abstain withholds the set) but not what the pack published for `full`.
            doc["cases"][rejects]["expected"]["arms"]["full"]["verdict"] = "abstain"

        refuses(lambda: tamper(full_disagrees), "check refuses full disagreeing with the reading")

        def unnest(doc):
            # Withholding is nested because muting can only remove firing rungs; blind cannot beat full.
            doc["cases"][admits]["expected"]["arms"]["blind"]["verdict"] = "reject"
            doc["cases"][admits]["expected"]["arms"]["blind"]["withheld"] = doc["cases"][admits]["expected"]["candidates"]
            doc["cases"][admits]["expected"]["arms"]["blind"]["survives"] = False

        refuses(lambda: tamper(unnest), "check refuses a non-nested withholding ladder")

        def verify_tamper(mutator) -> None:
            doc = json.loads(json.dumps(built))
            mutator(doc)
            verify(fixture, doc)

        refuses(lambda: verify_tamper(lambda d: d.__setitem__("fixtureSchema", "wrong")), "verify detects fixture schema drift")
        refuses(lambda: verify_tamper(lambda d: d["cases"][0].__setitem__("id", "renamed")), "verify detects case id drift")
        refuses(lambda: verify_tamper(lambda d: d.__setitem__("cases", d["cases"][:1])), "verify detects case-count drift")
        refuses(lambda: verify_tamper(lambda d: d["cases"][admits]["expected"]["arms"]["full"].__setitem__("survives", False)),
                 "verify detects an arm survives tamper")

        written = temp / "built.json"
        ok(quiet(["--build", "--fixture", str(fixture_path), "--manifest", str(written)]) == 0, "main build prints")
        ok(not written.exists(), "main build without --write does not touch disk")
        ok(quiet(["--build", "--write", "--fixture", str(fixture_path), "--manifest", str(written)]) == 0, "main build writes")
        ok(written.exists(), "main build --write writes the manifest")
        ok(quiet(["--check", "--manifest", str(written)]) == 0, "main check accepts a fresh build")

    ok(quiet(["--check", "--manifest", str(manifest_path)]) == 0, "main check accepts the committed manifest")
    ok(quiet(["--verify", "--manifest", str(manifest_path), "--fixture", str(fixture_path)]) == 0, "main verify accepts the pair")
    ok(quiet(["--check", "--verify"]) == 1, "main rejects two actions")
    ok(quiet([]) == 1, "main rejects no action")
    ok(quiet(["--bogus"]) == 2, "argparse rejects an unknown flag through SystemExit")
    missing = Path(tempfile.gettempdir()) / "__proposer_gate_missing__" / "manifest.json"
    ok(quiet(["--check", "--manifest", str(missing)]) == 1, "main surfaces a refusal")

    print(f"SELF-TEST PASS ({assertions} assertions over {len(fixture['cases'])} fixture cases)")
    return 0


def quiet(argv: list[str]) -> int:
    import io
    from contextlib import redirect_stderr, redirect_stdout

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


if __name__ == "__main__":
    sys.exit(main())
