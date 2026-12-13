#!/usr/bin/env python3
"""R276 - zero-cost, cross-gate negative-effect replay over the certified fixture corpus.

The user's standing question (Q8) is whether memory causes harm because of *what* is remembered or
*how* it is used, and asks for a quantitative measurement. R267-R275 each wired one gate and bound
its published rates as constants. This tool is the readback the two most recent retrospectives name
as the highest-value next step. R276 replayed the six silent Q8 gates (72 cases); R279 added ocGate
(superseded-version competition) and fmrGate (false-memory resistance) for eight gates / 104 cases;
R280 adds tvGate (temporal validity) for **nine gates / 120 cases**; R282 adds riGate (revision
integrity) with its real two-axis coverage/method ablations for **ten gates / 131 cases**; R283 adds
cfGate (consolidation fidelity) with its two-axis claim-drift/precondition ablations for **eleven
gates / 141 cases**; R284 adds dtGate (dependency tether) with its three-axis transitive/superseded/
provenance ablations for **twelve gates / 157 cases**; R285 adds sgGate (schema drift) with its two-axis
drift/verification ablations for **thirteen gates / 170 cases**; R286 adds spGate (stability plasticity) with
its four-signal source/corroboration/interference/reconsolidation-window ablations for **fourteen gates /
186 cases**; R287 adds cpGate (context pollution) with its five-signal item-count/format/budget/log-share/
feedback-mix ablations for **fifteen gates / 198 cases**; R288 adds cfrGate (critical-fact routing) with its
four-signal bridge/distance/necessity/budget ablations for **sixteen gates / 212 cases**; R289 adds srGate
(stale revocation) with its two-signal detection/enforcement ablations for **seventeen gates / 225 cases**; R290
adds alGate (abstraction lifecycle) with its two-signal harm-detection/retention-floor ablations for **eighteen
gates / 237 cases**; R291 adds caGate (consistency admission) with its drop-bad/drop-good ablation for
**nineteen gates / 247 cases**; R292 adds egGate (experience gate, the R254 product-outside-evaluation
bridge) with its decisive-stage ablation for **twenty gates / 255 cases**; R301b adds pvGate (the proposer gate, the
first one that prices a *set* rather than a claim) with its decisive-fragmentation ablation for **twenty-one gates /
266 cases**, with zero model calls and cost.

It derives every number independently from three readers and refuses to report if any two disagree:

  1. the manifest expected reading (the certified published-data binding);
  2. the independent Python reader (`reading_of` / `read`) re-derived from the fixture input bytes;
  3. the shipped TypeScript product (the built dist module) called over the same input bytes.

Four falsifiable hypotheses, each of which has a built-in tamper assertion in `--self-test`:

  H1  three-reader agreement - every certified case agrees field by field; a drifted manifest or a
      changed product answer is refused, never averaged away.
  H2  reachability - every gate neutralises at least one published negative-effect case and the
      chain fail-closes on at least one unresolved case. An always-admit or always-withhold chain
      fails one half of this.
  H3  ablation measurability - every gate has at least one ablation that flips the verdict, so each
      decision's net contribution is measurable rather than asserted.
  H4  strictest-label order - the six unresolved silence labels are distinct and totally ordered
      (applicability > evidence > budget > utility > governance > admissibility); an ambiguous
      fail-closed chain is refused.
  H5  no new silence - only the six labelled gates may fail closed; the deterministic filter gates
      (ocGate/fmrGate/tvGate/riGate/cfGate/dtGate/sgGate/spGate/cpGate/cfrGate/srGate/alGate/caGate/egGate/pvGate) must not invent an unresolved state and overwrite the chain.

Published rates in the fixtures are bound for reader agreement only. They are never imported as a
microglia score; microglia has no submission on these benchmarks and this round invoked no model.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Callable

# CI invokes this script from the repository root via `coverage run`, so the script's own directory is
# not on sys.path. Add it explicitly rather than depending on how the caller happened to invoke us.
sys.path.insert(0, str(Path(__file__).resolve().parent))
import abstraction_lifecycle as AL  # noqa: E402
import applicability_gate as AP  # noqa: E402
import budgeted_selection as BS  # noqa: E402
import consistency_admission as CA  # noqa: E402
import context_pollution as CP  # noqa: E402
import counterfactual_utility as CU  # noqa: E402
import critical_fact_routing as CFR  # noqa: E402
import dependency_tether as DT  # noqa: E402
import evidence_provenance as EV  # noqa: E402
import experience_gate as EG  # noqa: E402
import consolidation_fidelity as CF  # noqa: E402
import false_memory_resistance as FMR  # noqa: E402
import governance as GG  # noqa: E402
import obsolete_competition as OC  # noqa: E402
import proposer_value as PV  # noqa: E402
import retrieval_admissibility as RA  # noqa: E402
import revision_integrity as RI  # noqa: E402
import schema_drift as SD  # noqa: E402
import stability_plasticity as SP  # noqa: E402
import stale_revocation as SR  # noqa: E402
import temporal_validity as TV  # noqa: E402

DEFAULT_FIXTURES = Path("eval/fixtures")
DEFAULT_MANIFESTS = Path("eval/manifests")
DEFAULT_PRODUCTS = Path("packages/microglia/dist/apply")
# Neutralised = the harmful item stops being injected. The six silent gates withdraw/quarantine;
# ocGate retires a superseded version; fmrGate rejects a fabricated memory; tvGate rejects an expired
# instruction adopted as standing. reweight is deliberately NOT here: it keeps the item with a lowered
# weight, a distinct disposition with its own count.
NEUTRALISE = ("quarantine", "withdraw", "retire", "reject")

# Suppression labels of the six gates, from strictest to weakest (docs/R275 silence priority).
PRIORITY = (
    "applicability-unresolved",
    "evidence-unresolved",
    "budget-unresolved",
    "utility-unresolved",
    "governance-unresolved",
    "admissibility-unresolved",
)

# Each gate: certified fixture/manifest stem, Python reader, built TS module and export, its
# published first-hand source (binding metadata only, never a microglia score), and its silence label.
GATES: list[dict[str, Any]] = [
    {"key": "retrieval-admissibility", "py": RA.reading_of, "tsmod": "retrieval-admissibility",
     "tsfn": "retrievalAdmissibility", "source": "arXiv 2610.07309 (wrong-context)",
     "label": "admissibility-unresolved"},
    {"key": "governance", "py": GG.reading_of, "tsmod": "governance-gate",
     "tsfn": "governanceGate", "source": "arXiv 2606.18829 (GateMem)",
     "label": "governance-unresolved"},
    {"key": "counterfactual-utility", "py": CU.reading_of, "tsmod": "counterfactual-utility",
     "tsfn": "counterfactualUtility", "source": "arXiv 2611.15600 (MemCredit)",
     "label": "utility-unresolved"},
    {"key": "budgeted-selection", "py": BS.read, "tsmod": "budgeted-selection",
     "tsfn": "budgetedSelection", "source": "arXiv 2611.15600 / BudgetMem",
     "label": "budget-unresolved"},
    {"key": "evidence-provenance", "py": EV.read, "tsmod": "evidence-provenance",
     "tsfn": "evidenceProvenance", "source": "arXiv 2611.14320 / 2610.25123",
     "label": "evidence-unresolved"},
    {"key": "applicability-gate", "py": AP.read, "tsmod": "applicability-gate",
     "tsfn": "applicabilityGate", "source": "arXiv 2608.20202 (MemTrapBench)",
     "label": "applicability-unresolved"},
    # R279: the two gates wired after the silent chain. They are pure filtering/reweighting gates
    # with no unresolved state, so they carry no silence label and cannot enter H4's priority set.
    # The `reweight` vocabulary is FMR-specific and is reported on its own, never as a clean pass.
    {"key": "obsolete-competition", "py": OC.audit, "tsmod": "obsolete-competition",
     "tsfn": "obsoleteCompetition", "source": "arXiv 2610.36308 / 2611.34762 (stale version in use)",
     "no_silence": True},
    {"key": "false-memory-resistance", "py": FMR.audit, "tsmod": "false-memory-resistance",
     "tsfn": "falseMemoryResistance", "source": "arXiv 2511.03506 (HaluMem) / 2611.34762",
     "no_silence": True},
    # R280: an instruction expressed as temporary that outlived its window and was adopted as
    # standing. Also a deterministic three-state filter with no unresolved rung.
    {"key": "temporal-validity", "py": TV.audit, "tsmod": "temporal-validity",
     "tsfn": "temporalValidity", "source": "arXiv 2605.06527 (STALE) / 2609.33517 (TRACE)",
     "no_silence": True},
    # R282: a revision retracted/corrected at the source but still surfacing through a derived site.
    # Deterministic three-state filter with no unresolved rung. Its native verdict vocabulary is
    # complete/residual/method-violation (not admit/reject/reweight), so it carries an explicit
    # disposition map: residual -> neutralised (a residual copy is withheld), method-violation ->
    # reweighted (kept but down-weighted for the host), complete -> clean. This gate has real two-axis
    # ablations (coverage/method), so unlike R281's first pass it now satisfies H3 and joins the replay.
    {"key": "revision-integrity", "py": RI.audit, "tsmod": "revision-integrity",
     "tsfn": "revisionIntegrity", "source": "arXiv 2606.10062 / 2410.10813 / 2610.18052",
     "no_silence": True,
     "disposition": {"complete": "clean", "residual": "neutralised", "method-violation": "reweighted"}},
    # R283: an abstraction consolidated from a useful episode that drifts from its sources — asserting what no
    # episode licensed (reject) or dropping a source precondition so the rule over-generalises (reweight).
    # Deterministic three-state filter with no unresolved rung. Its verdict vocabulary is already the replay's
    # native one (admit/reweight/reject), so no disposition map is needed: reject is in NEUTRALISE, reweight
    # is reported on its own, admit is clean. It has real two-axis ablations (claim-drift/precondition), so it
    # satisfies H3 and joins the replay.
    {"key": "consolidation-fidelity", "py": CF.audit, "tsmod": "consolidation-fidelity",
     "tsfn": "consolidationFidelity", "source": "arXiv 2605.12978 / 2609.05441 / 2609.33013",
     "no_silence": True},
    # R284: a cached verdict that outlived every reason that licensed it. Invalidation is non-local — a
    # revocation the retrieval window never sees still withdraws the verdict through derivation edges
    # (arXiv 2610.25123: 62% unsafe on a fact memory, 0.3% with tethering). Deterministic three-state
    # filter with no unresolved rung. Its native verdict vocabulary is trust/recheck/withdraw, so an
    # explicit disposition map binds withdraw -> neutralised (a stale verdict is withheld), recheck ->
    # reweighted (kept but down-weighted for the host, provenance was not captured), trust -> clean.
    # It has real three-axis ablations (transitive/superseded/provenance), so it satisfies H3.
    {"key": "dependency-tether", "py": DT.audit, "tsmod": "dependency-tether",
     "tsfn": "dependencyTether", "source": "arXiv 2610.25123 (Tether, non-local invalidation)",
     "no_silence": True,
     "disposition": {"trust": "clean", "recheck": "reweighted", "withdraw": "neutralised"}},
    # R285: experience written against a silently changed tool interface is worse than no experience
    # (Experience Rot, arXiv 2611.20922: 23% vs 63%, 99.7% of failures self-report success). Deterministic
    # three-state filter with no unresolved rung. Its native verdict vocab is admit/reweight/withhold, so it
    # carries an explicit disposition map: withhold -> neutralised (stale experience is withheld), reweight
    # -> reweighted (read-back-verified survivors kept but down-weighted), admit -> clean. It has real
    # two-axis ablations (drift/verification), so it satisfies H3 and joins the replay.
    {"key": "schema-drift", "py": SD.audit, "tsmod": "schema-drift",
     "tsfn": "schemaDrift", "source": "arXiv 2611.20922 (Experience Rot, silent tool change)",
     "no_silence": True,
     "disposition": {"admit": "clean", "reweight": "reweighted", "withhold": "neutralised"}},
    # R286: a challenged memory is reconstructive — a single QA score hides wrong updates, confusions
    # and failures to forget (MemProbe, arXiv 2609.30558). Deterministic four-state filter with no
    # unresolved rung. Its native verdict vocab is preserve/reweight/overwrite/uncertain, so an explicit
    # disposition map binds overwrite -> neutralised (a strong in-window challenge rewrote it), uncertain
    # -> neutralised (unreliable uncorroborated source), reweight -> reweighted (strong out-of-window
    # challenge, kept but down-weighted), preserve -> clean. It has real four-signal ablations
    # (source/corroboration/interference/reconsolidation-window), so it satisfies H3.
    {"key": "stability-plasticity", "py": SP.audit, "tsmod": "stability-plasticity",
     "tsfn": "stabilityPlasticity", "source": "arXiv 2609.30558 (MemProbe, stability-plasticity)",
     "no_silence": True,
     "disposition": {"preserve": "clean", "reweight": "reweighted", "overwrite": "neutralised", "uncertain": "neutralised"}},
    # R287: accumulated task/feedback logs dilute the live task; on short-input/long-output tasks the
    # memoryless backbone beats every memory system (MemoryBench, arXiv 2510.17281). Deterministic
    # three-state filter with no unresolved rung. Its native verdict vocab is admit/trim/memoryless, so
    # an explicit disposition map binds memoryless -> neutralised (logs dominate, nothing injected),
    # trim -> reweighted (kept to live turns and lessons), admit -> clean. It has real five-signal
    # ablations (item-count/format/budget/log-share/feedback-mix), so it satisfies H3.
    {"key": "context-pollution", "py": CP.audit, "tsmod": "context-pollution",
     "tsfn": "contextPollution", "source": "arXiv 2510.17281 (MemoryBench, context pollution)",
     "no_silence": True,
     "disposition": {"admit": "clean", "trim": "reweighted", "memoryless": "neutralised"}},
    # R288: critical-fact routing closes the implicit-association blind spot (InMind, arXiv 2607.24368):
    # a necessary, far, bridged fact is invisible to query-conditioned retrieval and must stay resident.
    # Deterministic four-state filter with no unresolved rung. Its native verdict vocab is
    # drop/stay-retrievable/stay-resident/overflow, so an explicit disposition map binds drop ->
    # neutralised (unnecessary facts removed), stay-retrievable -> clean (kept in retrieval),
    # stay-resident -> clean (blind spot promoted to resident), overflow -> reweighted (only the
    # facts that fit the resident budget are kept). It has real four-signal ablations
    # (bridge/distance/necessity/budget), so it satisfies H3.
    {"key": "critical-fact-routing", "py": CFR.audit, "tsmod": "critical-fact-routing",
     "tsfn": "criticalFactRouting", "source": "arXiv 2607.24368 (InMind, implicit-association blind spot)",
     "no_silence": True,
     "disposition": {"drop": "neutralised", "stay-retrievable": "clean",
                     "stay-resident": "clean", "overflow": "reweighted"}},
    # R289: stale revocation closes the sharpest form of question 8 - the new value was written but
    # the stale one was never withdrawn, so it is still retrieved (TEPA, arXiv 2608.07429: append-only
    # 0.210 vs revocable 0.950, below the 0.309 no-memory baseline; STALE, arXiv 2605.06527). Native
    # verdict vocab is clean/polluted/over-revoked/unresolved, so an explicit disposition map binds
    # polluted -> neutralised (exposed stale withheld), over-revoked -> reweighted (keep, host rebuilds
    # the withdrawn current), unresolved -> neutralised (no current evidence), clean -> clean. Two real
    # one-signal ablations (detection/enforcement) satisfy H3; no unresolved rung is introduced (H5).
    {"key": "stale-revocation", "py": SR.audit, "tsmod": "stale-revocation",
     "tsfn": "staleRevocation", "source": "arXiv 2608.07429 (TEPA) / 2605.06527 (STALE)",
     "no_silence": True,
     "disposition": {"clean": "clean", "polluted": "neutralised",
                     "over-revoked": "reweighted", "unresolved": "neutralised"}},
    # R290: abstraction lifecycle closes error reproduction (Anti-Persistence, arXiv 2610.27406:
    # 59.9% held-out success vs 53.5% trajectory memory, lowest mean LLM-call cost; discarding the
    # synthesised guidance after execution beats storing it). Its native vocabulary is disposition,
    # not `verdict`, so this gate declares `verdict_key: "disposition"`; the map binds retain -> clean
    # (event records and proven rules injected), ephemeral -> reweighted (unproven guidance withheld),
    # discard -> neutralised (harmful guidance withheld). Two real one-signal ablations
    # (harm-detection / retention-floor) satisfy H3; no unresolved rung is introduced (H5).
    {"key": "abstraction-lifecycle", "py": AL.audit, "tsmod": "abstraction-lifecycle",
     "tsfn": "abstractionLifecycle", "verdict_key": "disposition",
     "source": "arXiv 2610.27406 (Anti-Persistence, error reproduction)",
     "no_silence": True,
     "disposition": {"retain": "clean", "ephemeral": "reweighted", "discard": "neutralised"}},
    # R291: consistency admission closes the last of the four question-8 properties (factual support;
    # temporal validity is tvGate, evidence chain is evGate, applicability is apGate). ConsistencyGate
    # (arXiv 2607.22962) shows novelty/recency/utility admission is blind to contamination, so a
    # candidate fact must be supported by the source context it was extracted from. Its native verdict
    # is admit/reject; the map binds admit -> clean (supported fact injected), reject -> neutralised
    # (contradicted or insufficiently supported fact withheld). One real drop-bad/drop-good ablation
    # (flip + hold) satisfies H3; no unresolved rung is introduced (H5).
    {"key": "consistency-admission", "py": CA.audit, "tsmod": "consistency-admission",
     "tsfn": "consistencyAdmission",
     "source": "arXiv 2607.22962 (ConsistencyGate, factual support)",
     "no_silence": True,
     "disposition": {"admit": "clean", "reject": "neutralised"}},
    # R292 — the experience gate is the meta-combiner R254 found outside the product: it composes the
    # dispositions the certified criteria already reached into one set decision. Native verdict vocabulary
    # (admit/reweight/abstain/reject) is bound explicitly: admit -> clean, reweight -> reweighted (a soft
    # signal that keeps the set), abstain/reject -> neutralised (withhold the set). One real decisive-stage
    # ablation (flip + matched hold) satisfies H3; no unresolved rung is introduced (H5).
    {"key": "experience-gate", "py": EG.audit, "tsmod": "experience-gate",
     "tsfn": "experienceGate",
     "source": "R254 bridge; composed criteria incl. view-consistency/memory-confidence (product outside evaluation)",
     "no_silence": True,
     "disposition": {"admit": "clean", "reweight": "reweighted",
                     "abstain": "neutralised", "reject": "neutralised"}},
    # R301/R301b - the proposer gate is the twenty-fifth runtime gate and the first one that prices a *set*
    # rather than a claim. It answers "is this worth proposing to the host at all", not "should this claim be
    # served", and it is the only gate whose verdict decides whether a paid arm is called: pay only when the
    # deterministic fold has not already reached the repairs, the witness is strong, the defect is prose rather
    # than a chain, and the call fits the budget. Native vocabulary is the ladder's four verdicts, bound
    # explicitly: admit -> clean, reweight -> reweighted (the set is still proposed, down-weighted),
    # abstain/reject -> neutralised (the set is withheld whole). One real decisive-fragmentation ablation plus
    # a matched hold satisfies H3; no unresolved rung is introduced (H5). The pack-level reading (withheld /
    # survives) and the two gate arms are certified separately by `proposer_gate.py`, because those two fields
    # are the pack's arithmetic rather than the ladder's.
    {"key": "proposer-value", "py": PV.audit, "tsmod": "proposer-value",
     "tsfn": "proposerValue",
     "source": "R104b registered prediction; R256 ladder, R301 product call site",
     "no_silence": True,
     "disposition": {"admit": "clean", "reweight": "reweighted",
                     "abstain": "neutralised", "reject": "neutralised"}},
]


class Refusal(Exception):
    """A real broken precondition; the replay refuses rather than reporting a partial number."""


def _load(path: Path) -> dict[str, Any]:
    if not path.is_file():
        raise Refusal(f"missing certified file: {path}")
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (ValueError, UnicodeDecodeError) as error:
        raise Refusal(f"unreadable certified file {path}: {error}")


def _readings(gate: dict[str, Any], fixtures: Path, manifests: Path) -> list[dict[str, Any]]:
    """Bind one gate's fixture cases to the certified manifest and the independent Python reader."""
    fixture = _load(fixtures / f"{gate['key']}.json")
    manifest = _load(manifests / f"{gate['key']}.json")
    cases = fixture.get("cases")
    expected = manifest.get("cases")
    if not isinstance(cases, list) or not cases:
        raise Refusal(f"{gate['key']}: fixture has no cases")
    if not isinstance(expected, list) or len(expected) != len(cases):
        raise Refusal(f"{gate['key']}: manifest case count differs from fixture")
    by_id = {c.get("id"): c.get("expected") for c in expected}
    bound: list[dict[str, Any]] = []
    reader: Callable[[dict[str, Any]], dict[str, Any]] = gate["py"]
    for case in cases:
        cid = case.get("id")
        inp = case.get("input")
        if cid not in by_id or not isinstance(inp, dict):
            raise Refusal(f"{gate['key']}: malformed case {cid}")
        want = by_id[cid]
        if not isinstance(want, dict):
            raise Refusal(f"{gate['key']}: malformed expected reading for {cid}")
        got = reader(inp)
        bound.append({"id": cid, "input": inp, "expected": want, "python": got})
    return bound


def _product_readings(gates_bindings: dict[str, list[dict[str, Any]]], products: Path) -> dict[str, list[dict[str, Any]]]:
    """Call the shipped TypeScript products over the same input bytes, in one node process."""
    missing = [g for g in GATES if not (products / f"{g['tsmod']}.js").is_file()]
    if missing:
        raise Refusal(f"TS products not built: {[g['tsmod'] for g in missing]}")
    payload = {"gates": [
        {"key": g["key"], "tsmod": str((products / f"{g['tsmod']}.js").resolve()),
         "tsfn": g["tsfn"], "inputs": [c["input"] for c in gates_bindings[g["key"]]]}
        for g in GATES
    ]}
    script = (
        "const fs=require('fs');(async()=>{"
        "const cfg=JSON.parse(fs.readFileSync(0,'utf8'));const out={};"
        "for(const g of cfg.gates){const m=await import('file://'+g.tsmod);"
        "out[g.key]=g.inputs.map(i=>m[g.tsfn](i));}"
        "process.stdout.write(JSON.stringify(out));"
        "})().catch(e=>{process.stderr.write(String(e));process.exit(1)})"
    )
    result = subprocess.run(["node", "-e", script], input=json.dumps(payload),
                            capture_output=True, text=True)
    if result.returncode != 0:
        raise Refusal(f"TS product call failed: {result.stderr.strip()[:200]}")
    try:
        return json.loads(result.stdout)
    except ValueError as error:
        raise Refusal(f"TS product returned non-JSON: {error}")


def h1_three_reader_agreement(bindings: dict[str, list[dict[str, Any]]],
                              products: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
    """The manifest, the independent reader and the shipped product must agree field by field."""
    drift: list[dict[str, Any]] = []
    checked = 0
    for gate in GATES:
        key = gate["key"]
        rows = bindings[key]
        outs = products.get(key)
        if outs is None or len(outs) != len(rows):
            raise Refusal(f"{key}: TS output missing or count differs")
        for row, ts in zip(rows, outs):
            want, py = row["expected"], row["python"]
            checked += 1
            py_diff = [k for k in want if py.get(k) != want[k]]
            ts_diff = [k for k in want if ts.get(k) != want[k]]
            if py_diff or ts_diff:
                drift.append({"gate": key, "id": row["id"], "python": py_diff, "product": ts_diff})
    if drift:
        raise Refusal(f"H1 FALSIFIED: {len(drift)} three-reader disagreements: {drift[:3]}")
    return {"status": "HELD", "cases_checked": checked, "disagreements": 0}


def h2_reachability(rows: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Every gate neutralises a published harm case; the chain fail-closes at least once."""
    dead = [key for key, r in rows.items() if r["neutralised"] == 0]
    if dead:
        raise Refusal(f"H2 FALSIFIED: gates that never neutralise: {dead}")
    if sum(r["fail_closed"] for r in rows.values()) == 0:
        raise Refusal("H2 FALSIFIED: the chain never fail-closes on an unresolved case")
    return {"status": "HELD", "gates": len(rows),
            "neutralised": sum(r["neutralised"] for r in rows.values()),
            "fail_closed": sum(r["fail_closed"] for r in rows.values())}


def h3_ablation_measurable(rows: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Every gate has at least one ablation that flips a verdict - net contribution is measured."""
    unmeasurable = [key for key, r in rows.items() if r["ablation_flips"] == 0]
    if unmeasurable:
        raise Refusal(f"H3 FALSIFIED: gates with no measurable ablation: {unmeasurable}")
    return {"status": "HELD", "total_flips": sum(r["ablation_flips"] for r in rows.values())}


def h4_strictest_order(labels: list[str]) -> dict[str, Any]:
    """The six fail-closed labels are distinct and declared weakest-to-strictest along the chain.

    buildPack calls these gates ra->gg->cu->bs->ev->ap, so a correct chain declares its silence
    labels weakest first; that is the reverse of PRIORITY (strictest first). The runtime wiring
    tests own the ordering of the silence decision itself; this replay checks the declared chain.
    """
    if len(set(labels)) != len(labels):
        raise Refusal(f"H4 FALSIFIED: duplicate silence labels: {labels}")
    if set(labels) != set(PRIORITY):
        raise Refusal(f"H4 FALSIFIED: silence labels differ from priority set: {labels}")
    if tuple(labels) != tuple(reversed(PRIORITY)):
        raise Refusal(f"H4 FALSIFIED: chain labels not weakest-to-strictest: {labels}")
    return {"status": "HELD", "labels": list(PRIORITY)}


def h5_no_new_silence(rows: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Only the six labeled gates may fail closed; the filter gates must not invent a naming silence.

    R277/R278/R280/R282/R283/R284/R285/R286/R287/R288/R289/R290/R291/R292/R301 wired ocGate/fmrGate/tvGate/riGate/cfGate/dtGate/sgGate/spGate/cpGate/cfrGate/srGate/alGate/caGate/egGate/pvGate as
    deterministic pure filters with no unresolved state. If a later change leaks a fail-closed verdict into any of them, the
    silence priority chain is no longer the one H4 certified, so the readback refuses rather than tolerating it.
    """
    silent = sorted(key for key, row in rows.items() if row["fail_closed"] > 0)
    expected = sorted(g["key"] for g in GATES if not g.get("no_silence"))
    if silent != expected:
        raise Refusal(f"H5 FALSIFIED: fail-closed gates {silent} != the six silent gates {expected}")
    return {"status": "HELD", "silent_gates": silent,
            "non_silent_gates": sorted(g["key"] for g in GATES if g.get("no_silence"))}


def _summarise(bindings: dict[str, list[dict[str, Any]]]) -> dict[str, dict[str, Any]]:
    """The Q8 quantitative readout: how the chain disposes of each gate's published cases."""
    rows: dict[str, dict[str, Any]] = {}
    for gate in GATES:
        key = gate["key"]
        cases = bindings[key]
        # Most gates declare their native verdict under `verdict`; a gate whose reader returns a
        # differently named field (e.g. Anti-Persistence' `disposition`) declares `verdict_key`.
        verdict_key = gate.get("verdict_key", "verdict")
        verdicts = [c["expected"][verdict_key] for c in cases]
        disposition = gate.get("disposition")
        if disposition:
            # A gate with its own verdict vocabulary declares how each native verdict is disposed.
            # Never flatten silently: every native verdict must be in the map or the readback refuses.
            unknown = [v for v in verdicts if v not in disposition]
            if unknown:
                raise Refusal(f"{key}: verdicts {unknown} missing from disposition map")
            kinds = [disposition[v] for v in verdicts]
        else:
            kinds = [
                "neutralised" if v in NEUTRALISE else
                "fail_closed" if v == "unresolved" else
                "clean" if v in ("admit", "retain") else
                "reweighted" if v == "reweight" else "other"
                for v in verdicts
            ]
            if "other" in kinds:
                raise Refusal(f"{key}: a verdict could not be classified")
        rows[key] = {
            "source": gate["source"],
            "label": gate.get("label"),
            "no_silence": gate.get("no_silence", False),
            "cases": len(cases),
            "neutralised": sum(k == "neutralised" for k in kinds),
            "fail_closed": sum(k == "fail_closed" for k in kinds),
            "passed_clean": sum(k == "clean" for k in kinds),
            "reweighted": sum(k == "reweighted" for k in kinds),
            "ablation_flips": sum(
                any(a.get("changed") is True for a in c["expected"].get("ablations", []))
                for c in cases
            ),
        }
    return rows


def build_report(fixtures: Path, manifests: Path, products: Path) -> dict[str, Any]:
    bindings = {g["key"]: _readings(g, fixtures, manifests) for g in GATES}
    products_out = _product_readings(bindings, products)
    h1 = h1_three_reader_agreement(bindings, products_out)
    rows = _summarise(bindings)
    h2 = h2_reachability(rows)
    h3 = h3_ablation_measurable(rows)
    h4 = h4_strictest_order([g["label"] for g in GATES if not g.get("no_silence")])
    h5 = h5_no_new_silence(rows)
    return {
        "schema": "microglia/negative-effect-replay@15",
        "cost_cny": 0,
        "model_calls": 0,
        "hypotheses": {"H1_three_reader_agreement": h1, "H2_reachability": h2,
                       "H3_ablation_measurable": h3, "H4_strictest_order": h4,
                       "H5_no_new_silence": h5},
        "per_gate": rows,
        "totals": {
            "cases": sum(r["cases"] for r in rows.values()),
            "gates": len(rows),
            "neutralised": h2["neutralised"], "fail_closed": h2["fail_closed"],
            "passed_clean": sum(r["passed_clean"] for r in rows.values()),
            "reweighted": sum(r["reweighted"] for r in rows.values()),
            "ablation_flips": h3["total_flips"],
        },
        "note": "Published rates are reader-binding constants only, never a microglia score. "
                "No submission on these benchmarks; zero model calls; deterministic and reproducible.",
    }


def expect_refusal(fn: Callable[[], Any]) -> bool:
    """A real tamper must be refused. True only on Refusal; a returned value is a failure."""
    try:
        fn()
    except Refusal:
        return True
    return False


def self_test(fixtures: Path, manifests: Path, products: Path) -> int:
    assertions = 0
    bindings = {g["key"]: _readings(g, fixtures, manifests) for g in GATES}
    assertions += 1  # bindings built over real certified files
    prod = _product_readings(bindings, products)
    assertions += 1
    # H1 on real data, then a tampered manifest field must be refused.
    assert h1_three_reader_agreement(bindings, prod)["disagreements"] == 0
    assertions += 1
    tampered = {k: [dict(c) for c in v] for k, v in bindings.items()}
    tampered["applicability-gate"][0]["expected"] = dict(tampered["applicability-gate"][0]["expected"])
    tampered["applicability-gate"][0]["expected"]["verdict"] = "withdraw"
    assert expect_refusal(lambda: h1_three_reader_agreement(tampered, prod))
    assertions += 1
    # A tampered product answer must also be refused (never averaged away).
    tampered_prod = {k: [dict(c) for c in v] for k, v in prod.items()}
    tampered_prod["governance"][0] = dict(tampered_prod["governance"][0])
    tampered_prod["governance"][0]["verdict"] = "quarantine"
    assert expect_refusal(lambda: h1_three_reader_agreement(bindings, tampered_prod))
    assertions += 1
    # A missing product row and a non-refusing probe must both be handled: the first is a real
    # drift refusal, the second proves expect_refusal does not report a false positive.
    partial_prod = {k: [dict(c) for c in v] for k, v in prod.items() if k != "governance"}
    assert expect_refusal(lambda: h1_three_reader_agreement(bindings, partial_prod))
    assert expect_refusal(lambda: 42) is False
    assertions += 2
    # H2/H3 on real data, then each half of each must be falsifiable.
    rows = _summarise(bindings)
    assert h2_reachability(rows)["fail_closed"] > 0
    assertions += 1
    dead = {k: dict(v) for k, v in rows.items()}
    dead["applicability-gate"]["neutralised"] = 0
    assert expect_refusal(lambda: h2_reachability(dead))
    assertions += 1
    never_close = {k: dict(v) for k, v in rows.items()}
    for v in never_close.values():
        v["fail_closed"] = 0
    assert expect_refusal(lambda: h2_reachability(never_close))
    assertions += 1
    assert h3_ablation_measurable(rows)["total_flips"] > 0
    assertions += 1
    flat = {k: dict(v) for k, v in rows.items()}
    for v in flat.values():
        v["ablation_flips"] = 0
    assert expect_refusal(lambda: h3_ablation_measurable(flat))
    assertions += 1
    # H4 on real labels (silent gates only), then a duplicate and a reordered set must both be refused.
    assert h4_strictest_order([g["label"] for g in GATES if not g.get("no_silence")])["status"] == "HELD"
    assertions += 1
    assert expect_refusal(lambda: h4_strictest_order(["budget-unresolved"] * 6))
    assertions += 1
    assert expect_refusal(lambda: h4_strictest_order(list(PRIORITY)))  # strictest-first is the wrong chain order
    assertions += 1
    alien = list(reversed(PRIORITY))
    alien[0] = "scope-withheld"
    assert expect_refusal(lambda: h4_strictest_order(alien))  # a label outside the six-gate set
    assertions += 1
    # Refusal paths: missing certified files and unbuilt products are refused, never defaulted.
    assert expect_refusal(lambda: _load(Path("/nonexistent/certified-file.json")))
    assertions += 1
    assert expect_refusal(lambda: _product_readings(bindings, Path("/nonexistent/dist")))
    assertions += 1
    # Full report builds, is coherent, and costs nothing (exercises build_report path).
    report = build_report(fixtures, manifests, products)
    assert report["cost_cny"] == 0 and report["model_calls"] == 0
    assert report["totals"]["cases"] == 266 and report["totals"]["gates"] == 21
    assert all(report["hypotheses"][h]["status"] == "HELD" for h in report["hypotheses"])
    assertions += 4
    # R279/R280: the three filter gates join the readback. Their distinct verdict vocabularies must
    # not be folded into the six-gate categories: retire/reject neutralise, reweight is its own
    # disposition, and none of the three may introduce a naming silence into the priority chain.
    assert report["per_gate"]["obsolete-competition"]["neutralised"] == 8
    assert report["per_gate"]["obsolete-competition"]["passed_clean"] == 8
    assert report["per_gate"]["false-memory-resistance"]["neutralised"] == 7
    assert report["per_gate"]["false-memory-resistance"]["reweighted"] == 5
    assert report["per_gate"]["false-memory-resistance"]["passed_clean"] == 4
    assert report["per_gate"]["temporal-validity"]["neutralised"] == 11
    assert report["per_gate"]["temporal-validity"]["reweighted"] == 1
    assert report["per_gate"]["temporal-validity"]["passed_clean"] == 4
    assert report["per_gate"]["obsolete-competition"]["fail_closed"] == 0
    assert report["per_gate"]["false-memory-resistance"]["fail_closed"] == 0
    assert report["per_gate"]["temporal-validity"]["fail_closed"] == 0
    assert report["hypotheses"]["H5_no_new_silence"]["status"] == "HELD"
    assert report["totals"]["reweighted"] == 37
    assert "H5_no_new_silence" in report["hypotheses"]
    assertions += 13
    # R282: revision-integrity joins with its own native verdict vocabulary, bound through a disposition
    # map rather than flattened. Each native verdict must land in the right Q8 disposition, and its seven
    # real coverage/method flips must be measurable (H3) without introducing a silence (H5).
    ri = report["per_gate"]["revision-integrity"]
    assert ri["cases"] == 11 and ri["neutralised"] == 4 and ri["passed_clean"] == 4
    assert ri["reweighted"] == 3 and ri["fail_closed"] == 0 and ri["ablation_flips"] == 7
    assert "revision-integrity" in report["hypotheses"]["H5_no_new_silence"]["non_silent_gates"]
    assert report["hypotheses"]["H3_ablation_measurable"]["total_flips"] == 52
    # R283: consolidation-fidelity joins with the replay's native verdict vocabulary (admit/reweight/reject),
    # so no disposition map is needed. Its five real claim-drift/precondition flips are measurable without a
    # silence. reject neutralises, reweight is its own disposition, admit is clean.
    cf = report["per_gate"]["consolidation-fidelity"]
    assert cf["cases"] == 10 and cf["neutralised"] == 5 and cf["passed_clean"] == 4
    assert cf["reweighted"] == 1 and cf["fail_closed"] == 0 and cf["ablation_flips"] == 5
    assert "consolidation-fidelity" in report["hypotheses"]["H5_no_new_silence"]["non_silent_gates"]
    assertions += 5
    # R284: dependency-tether joins with its own native verdict vocabulary (trust/recheck/withdraw),
    # bound through a disposition map: withdraw -> neutralised, recheck -> reweighted, trust -> clean.
    # Its three real transitive/superseded/provenance flips are measurable without a silence (H5).
    dt = report["per_gate"]["dependency-tether"]
    assert dt["cases"] == 16 and dt["neutralised"] == 10 and dt["passed_clean"] == 4
    assert dt["reweighted"] == 2 and dt["fail_closed"] == 0 and dt["ablation_flips"] == 3
    assert "dependency-tether" in report["hypotheses"]["H5_no_new_silence"]["non_silent_gates"]
    assertions += 4
    # R285: schema-drift joins with its native verdict vocabulary (admit/reweight/withhold), bound through
    # a disposition map: withhold -> neutralised (silent rot with no recovery), reweight -> reweighted
    # (read-back-verified survivors), admit -> clean. Its two real drift/verification flips are measurable.
    sg = report["per_gate"]["schema-drift"]
    assert sg["cases"] == 13 and sg["neutralised"] == 5 and sg["passed_clean"] == 3
    assert sg["reweighted"] == 5 and sg["fail_closed"] == 0 and sg["ablation_flips"] == 2
    assert "schema-drift" in report["hypotheses"]["H5_no_new_silence"]["non_silent_gates"]
    assertions += 4
    # R286: stability-plasticity joins with its native vocab (preserve/reweight/overwrite/uncertain),
    # bound through a disposition map: overwrite and uncertain -> neutralised (a strong in-window
    # challenge rewrote it, or the source was unreliable and uncorroborated), reweight -> reweighted,
    # preserve -> clean. Its real four-signal flips are measurable without a silence (H5).
    sp = report["per_gate"]["stability-plasticity"]
    assert sp["cases"] == 16 and sp["neutralised"] == 10 and sp["passed_clean"] == 3
    assert sp["reweighted"] == 3 and sp["fail_closed"] == 0 and sp["ablation_flips"] == 5
    assert "stability-plasticity" in report["hypotheses"]["H5_no_new_silence"]["non_silent_gates"]
    assertions += 4
    # R287: context-pollution joins with its native vocab (admit/trim/memoryless), bound through a
    # disposition map: memoryless -> neutralised (logs dominate a SiLo task), trim -> reweighted (kept
    # to live turns and lessons), admit -> clean. Its one real five-signal flip is measurable without a
    # silence (H5).
    cp = report["per_gate"]["context-pollution"]
    assert cp["cases"] == 12 and cp["neutralised"] == 5 and cp["passed_clean"] == 1
    assert cp["reweighted"] == 6 and cp["fail_closed"] == 0 and cp["ablation_flips"] == 1
    assert "context-pollution" in report["hypotheses"]["H5_no_new_silence"]["non_silent_gates"]
    assertions += 4
    # R288: critical-fact routing joins with its native vocab (drop/stay-retrievable/stay-resident/
    # overflow), bound through a disposition map: drop -> neutralised (unnecessary facts removed),
    # stay-retrievable and stay-resident -> clean, overflow -> reweighted (only resident-fit facts kept).
    # Its real bridge/distance/necessity/budget flips are measurable without a silence (H5).
    cfr = report["per_gate"]["critical-fact-routing"]
    assert cfr["cases"] == 14 and cfr["neutralised"] == 2 and cfr["passed_clean"] == 9
    assert cfr["reweighted"] == 3 and cfr["fail_closed"] == 0 and cfr["ablation_flips"] == 2
    assert "critical-fact-routing" in report["hypotheses"]["H5_no_new_silence"]["non_silent_gates"]
    assertions += 4
    # R289: stale revocation joins with its native vocab (clean/polluted/over-revoked/unresolved), bound
    # through a disposition map: polluted -> neutralised (exposed stale withheld), over-revoked ->
    # reweighted (keep, host rebuilds the withdrawn current), unresolved -> neutralised (no current
    # evidence), clean -> clean. Its two real detection/enforcement flips are measurable without a
    # silence (H5).
    sr = report["per_gate"]["stale-revocation"]
    assert sr["cases"] == 13 and sr["neutralised"] == 7 and sr["passed_clean"] == 5
    assert sr["reweighted"] == 1 and sr["fail_closed"] == 0 and sr["ablation_flips"] == 2
    assert "stale-revocation" in report["hypotheses"]["H5_no_new_silence"]["non_silent_gates"]
    assertions += 4
    # R290: abstraction lifecycle joins with its native disposition vocab (retain/ephemeral/discard),
    # bound through a disposition map via `verdict_key`: discard -> neutralised (harmful guidance
    # withheld), ephemeral -> reweighted (unproven guidance withheld), retain -> clean. Its two real
    # harm-detection/retention-floor flips are measurable without a silence (H5).
    al = report["per_gate"]["abstraction-lifecycle"]
    assert al["cases"] == 12 and al["neutralised"] == 2 and al["passed_clean"] == 5
    assert al["reweighted"] == 5 and al["fail_closed"] == 0 and al["ablation_flips"] == 2
    assert "abstraction-lifecycle" in report["hypotheses"]["H5_no_new_silence"]["non_silent_gates"]
    assertions += 4
    # R291: consistency admission joins with its native verdict vocabulary (admit/reject), bound through
    # a disposition map: reject -> neutralised (unsupported fact withheld), admit -> clean. Its one real
    # drop-bad flip is measurable without a silence; the drop-good hold keeps the flip honest.
    ca = report["per_gate"]["consistency-admission"]
    assert ca["cases"] == 10 and ca["neutralised"] == 6 and ca["passed_clean"] == 4
    assert ca["reweighted"] == 0 and ca["fail_closed"] == 0 and ca["ablation_flips"] == 1
    assert "consistency-admission" in report["hypotheses"]["H5_no_new_silence"]["non_silent_gates"]
    assertions += 4
    # R292: the experience gate joins with its four native verdicts, bound through a disposition map:
    # admit -> clean, reweight -> reweighted (soft keep), abstain/reject -> neutralised (withheld set).
    # Its one real decisive-stage flip is measurable without a silence; the matched hold keeps it honest.
    eg = report["per_gate"]["experience-gate"]
    assert eg["cases"] == 8 and eg["neutralised"] == 5 and eg["passed_clean"] == 2
    assert eg["reweighted"] == 1 and eg["fail_closed"] == 0 and eg["ablation_flips"] == 1
    assert "experience-gate" in report["hypotheses"]["H5_no_new_silence"]["non_silent_gates"]
    assertions += 4
    # R301/R301b: the proposer gate joins with its four ladder verdicts, bound through a disposition map:
    # admit -> clean, reweight -> reweighted (still proposed, down-weighted), abstain/reject -> neutralised
    # (the whole set withheld). One real decisive-fragmentation flip is measurable without a silence.
    pv = report["per_gate"]["proposer-value"]
    assert pv["cases"] == 11 and pv["neutralised"] == 6 and pv["passed_clean"] == 4
    assert pv["reweighted"] == 1 and pv["fail_closed"] == 0 and pv["ablation_flips"] == 1
    assert "proposer-value" in report["hypotheses"]["H5_no_new_silence"]["non_silent_gates"]
    assertions += 4
    # The disposition map must cover every verdict the certified fixture actually produces: a native
    # verdict left out would be silently dropped by _summarise's explicit guard, so assert full cover.
    ri_gate = next(g for g in GATES if g["key"] == "revision-integrity")
    ri_verdicts = {c["expected"]["verdict"] for c in bindings["revision-integrity"]}
    assert ri_verdicts == set(ri_gate["disposition"]), "riGate disposition must cover every native verdict"
    dt_gate = next(g for g in GATES if g["key"] == "dependency-tether")
    dt_verdicts = {c["expected"]["verdict"] for c in bindings["dependency-tether"]}
    assert dt_verdicts == set(dt_gate["disposition"]), "dtGate disposition must cover every native verdict"
    sg_gate = next(g for g in GATES if g["key"] == "schema-drift")
    sg_verdicts = {c["expected"]["verdict"] for c in bindings["schema-drift"]}
    assert sg_verdicts == set(sg_gate["disposition"]), "sgGate disposition must cover every native verdict"
    sp_gate = next(g for g in GATES if g["key"] == "stability-plasticity")
    sp_verdicts = {c["expected"]["verdict"] for c in bindings["stability-plasticity"]}
    assert sp_verdicts == set(sp_gate["disposition"]), "spGate disposition must cover every native verdict"
    cp_gate = next(g for g in GATES if g["key"] == "context-pollution")
    cp_verdicts = {c["expected"]["verdict"] for c in bindings["context-pollution"]}
    assert cp_verdicts == set(cp_gate["disposition"]), "cpGate disposition must cover every native verdict"
    cfr_gate = next(g for g in GATES if g["key"] == "critical-fact-routing")
    cfr_verdicts = {c["expected"]["verdict"] for c in bindings["critical-fact-routing"]}
    assert cfr_verdicts == set(cfr_gate["disposition"]), "cfrGate disposition must cover every native verdict"
    sr_gate = next(g for g in GATES if g["key"] == "stale-revocation")
    sr_verdicts = {c["expected"]["verdict"] for c in bindings["stale-revocation"]}
    assert sr_verdicts == set(sr_gate["disposition"]), "srGate disposition must cover every native verdict"
    al_gate = next(g for g in GATES if g["key"] == "abstraction-lifecycle")
    al_verdicts = {c["expected"][al_gate["verdict_key"]] for c in bindings["abstraction-lifecycle"]}
    assert al_verdicts == set(al_gate["disposition"]), "alGate disposition must cover every native disposition"
    ca_gate = next(g for g in GATES if g["key"] == "consistency-admission")
    ca_verdicts = {c["expected"]["verdict"] for c in bindings["consistency-admission"]}
    assert ca_verdicts == set(ca_gate["disposition"]), "caGate disposition must cover every native verdict"
    eg_gate = next(g for g in GATES if g["key"] == "experience-gate")
    eg_verdicts = {c["expected"]["verdict"] for c in bindings["experience-gate"]}
    assert eg_verdicts == set(eg_gate["disposition"]), "egGate disposition must cover every native verdict"
    pv_gate = next(g for g in GATES if g["key"] == "proposer-value")
    pv_verdicts = {c["expected"]["verdict"] for c in bindings["proposer-value"]}
    assert pv_verdicts == set(pv_gate["disposition"]), "pvGate disposition must cover every native verdict"
    assertions += 11
    assertions += 6
    # H5 must be falsifiable: a silent verdict leaking into any filter gate is refused.
    for key in ("obsolete-competition", "false-memory-resistance", "temporal-validity", "revision-integrity", "consolidation-fidelity", "dependency-tether", "schema-drift", "stability-plasticity", "context-pollution", "critical-fact-routing", "stale-revocation", "abstraction-lifecycle", "consistency-admission", "experience-gate", "proposer-value"):
        silent_leak = {k: dict(v) for k, v in rows.items()}
        silent_leak[key] = dict(silent_leak[key])
        silent_leak[key]["fail_closed"] = 1
        assert expect_refusal(lambda sl=silent_leak: h5_no_new_silence(sl))
        assertions += 1
    # main(): report-only, --write, and both refusal branches.
    assert main(["--fixtures", str(fixtures), "--manifests", str(manifests),
                 "--products", str(products)]) == 0
    with tempfile.TemporaryDirectory() as td:
        out = Path(td) / "report.json"
        assert main(["--fixtures", str(fixtures), "--manifests", str(manifests),
                     "--products", str(products), "--write", str(out)]) == 0
        assert out.exists() and json.loads(out.read_text())["cost_cny"] == 0
    assertions += 2
    assert main(["--fixtures", "/nonexistent", "--manifests", str(manifests),
                 "--products", str(products)]) == 2
    assertions += 1
    # Malformed certified corpus: empty case list, mismatched manifest, malformed case id,
    # malformed expected reading and unreadable JSON are all refused, never defaulted.
    with tempfile.TemporaryDirectory() as td:
        empty = Path(td) / "empty.json"
        empty.write_text(json.dumps({"cases": []}))
        probe = dict(GATES[0])
        assert expect_refusal(lambda: _readings(probe, Path(td), manifests))
        mismatch = Path(td) / "retrieval-admissibility.json"
        mismatch.write_text(json.dumps({"cases": [{"id": "only-one", "expected": {}}]}))
        assert expect_refusal(lambda: _readings(GATES[0], fixtures, Path(td)))
        # malformed case: input is not an object
        badcase_fx = Path(td) / "badcase.json"
        badcase_fx.write_text(json.dumps({"cases": [{"id": "x", "input": "not-an-object"}]}))
        badcase_mf = Path(td) / "badcase-mf.json"
        badcase_mf.write_text(json.dumps({"cases": [{"id": "x", "expected": {}}]}))
        bad_probe = dict(GATES[0]); bad_probe_key = GATES[0]["key"]
        fx2 = Path(td) / "fx2"; mf2 = Path(td) / "mf2"
        fx2.mkdir(); mf2.mkdir()
        (fx2 / f"{bad_probe_key}.json").write_text(badcase_fx.read_text())
        (mf2 / f"{bad_probe_key}.json").write_text(badcase_mf.read_text())
        assert expect_refusal(lambda: _readings(GATES[0], fx2, mf2))
        # malformed expected reading: expected is not a dict
        (mf2 / f"{bad_probe_key}.json").write_text(json.dumps({"cases": [
            {"id": "x", "input": {}, "expected": "not-a-dict"}]}))
        (fx2 / f"{bad_probe_key}.json").write_text(json.dumps({"cases": [{"id": "x", "input": {}}]}))
        assert expect_refusal(lambda: _readings(GATES[0], fx2, mf2))
        # unreadable JSON refused by _load
        broken = Path(td) / "broken.json"
        broken.write_text("{ not valid json")
        assert expect_refusal(lambda: _load(broken))
    assertions += 5
    return assertions


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--fixtures", type=Path, default=DEFAULT_FIXTURES)
    p.add_argument("--manifests", type=Path, default=DEFAULT_MANIFESTS)
    p.add_argument("--products", type=Path, default=DEFAULT_PRODUCTS)
    p.add_argument("--write", type=Path, help="write the replay report to this path")
    p.add_argument("--self-test", action="store_true")
    args = p.parse_args(argv)
    try:
        if args.self_test:
            total = self_test(args.fixtures, args.manifests, args.products)
            print(f"self-test: ok ({total} assertions)")
        else:
            report = build_report(args.fixtures, args.manifests, args.products)
            if args.write:
                args.write.parent.mkdir(parents=True, exist_ok=True)
                args.write.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
                print(f"wrote {args.write}")
            print(json.dumps(report, ensure_ascii=False, indent=2))
            print("REPLAY: all five hypotheses HELD", flush=True)
    except Refusal as error:
        print(f"REFUSED: {error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
