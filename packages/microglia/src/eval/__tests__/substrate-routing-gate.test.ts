/**
 * Tests for the R352 substrate-routing gate.
 *
 * Arithmetic helpers and budget selection are exercised on hand-built rows and scenarios;
 * every aggregate verdict has a dedicated perturbing fixture clone that flips it and flips
 * replicationVerified with it. Published paper figures never enter a verdict.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import {
  SUBSTRATE_IDS,
  SUBSTRATE_FAMILIES,
  MODEL_NAMES,
  QA_COLUMNS,
  REGIME_NAMES,
  REGION_NAMES,
  SCALING_SUBSTRATES,
  KS_WE_UBS,
  QA_EXPECTED_ROWS,
  AGENTIC_EXPECTED_ROWS,
  SUBSTRATE_ROUTING_GATE_SCHEMA,
  SUBSTRATE_ROUTING_GATE_METRIC,
  round4,
  sha256Hex,
  ratio4,
  ratePct,
  percentagePoint,
  sortedRetrieved,
  sortedContext,
  selectUnderBudget,
  scenarioSucceeds,
  buildSubstrateRoutingGate,
  checkSubstrateRoutingGate,
  substrateRoutingGateLines,
  type SubstrateRoutingInput,
  type SubstrateRoutingRecord,
  type RoutingScenario,
  type RoutingEntry,
} from '../substrate-routing-gate.js';

const here = __dirname;
const FIXTURE = resolve(here, '../../../../../eval/fixtures/substrate-routing-gate.json');
const SOURCES = resolve(here, '../../../../../eval/results/history/substrate-routing-sources-r352.json');
const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as SubstrateRoutingInput;

function clone(): SubstrateRoutingInput {
  return JSON.parse(JSON.stringify(fixture)) as SubstrateRoutingInput;
}

function build(mutate: (input: SubstrateRoutingInput) => void = () => {}): SubstrateRoutingRecord {
  const copy = clone();
  mutate(copy);
  return buildSubstrateRoutingGate(copy);
}

function routingEntry(
  id: string,
  region: 'retrieved' | 'context',
  score: number,
  essential: boolean,
): RoutingEntry {
  return { id, region, score, essential };
}

function scenario(
  id: string,
  regime: 'factualQa' | 'sequentialDecision',
  entries: RoutingEntry[],
): RoutingScenario {
  return { id, regime, entries };
}

describe('substrate-routing gate helpers', () => {
  it('round4 keeps four decimals', () => {
    expect(round4(0.12345)).toBe(0.1235);
    expect(round4(7)).toBe(7);
  });

  it('sha256Hex matches node crypto and pins the committed source ledger', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe(createHash('sha256').update('abc').digest('hex'));
    const bytes = readFileSync(SOURCES);
    expect(sha256Hex(bytes)).toBe(fixture.source.sha256);
    expect(bytes.length).toBeGreaterThan(1000);
  });

  it('ratio4, ratePct and percentagePoint handle zero denominators', () => {
    expect(ratio4(1, 4)).toBe(0.25);
    expect(ratio4(1, 0)).toBe(0);
    expect(ratePct(1, 4)).toBe(25);
    expect(ratePct(1, 0)).toBe(0);
    expect(percentagePoint(0.0321)).toBe(3.21);
  });

  it('exposes stable constants', () => {
    expect(SUBSTRATE_IDS).toHaveLength(11);
    expect(SUBSTRATE_FAMILIES.M5).toBe('structural');
    expect(MODEL_NAMES).toContain('gemma-4-26b-a4b-it');
    expect(QA_COLUMNS).toEqual(['loCoMo', 'lmeS', 'lru', 'ttl', 'cr']);
    expect(REGIME_NAMES).toEqual(['factualQa', 'sequentialDecision']);
    expect(REGION_NAMES).toEqual(['retrieved', 'context']);
    expect(SCALING_SUBSTRATES).toEqual(['M8', 'M5', 'M10', 'M9']);
    expect(KS_WE_UBS).toEqual(['M7', 'M1', 'M2']);
    expect(QA_EXPECTED_ROWS).toBe(29);
    expect(AGENTIC_EXPECTED_ROWS).toBe(32);
    expect(SUBSTRATE_ROUTING_GATE_SCHEMA).toBe('microglia.substrate-routing-gate/1');
    expect(SUBSTRATE_ROUTING_GATE_METRIC).toBe('substrate-routing@harness@1');
  });

  it('sorts retrieved entries by score then id and context entries by id', () => {
    const entries = [
      routingEntry('b', 'retrieved', 0.9, false),
      routingEntry('a', 'retrieved', 0.9, false),
      routingEntry('c', 'retrieved', 0.95, true),
      routingEntry('z', 'context', 1, true),
      routingEntry('m', 'context', 0.2, false),
    ];
    expect(sortedRetrieved(entries).map((entry) => entry.id)).toEqual(['c', 'a', 'b']);
    expect(sortedContext(entries).map((entry) => entry.id)).toEqual(['m', 'z']);
  });

  it('selects under a fixed budget and leaves room for context', () => {
    const entries = [
      routingEntry('r1', 'retrieved', 0.99, true),
      routingEntry('r2', 'retrieved', 0.9, false),
      routingEntry('r3', 'retrieved', 0.8, false),
      routingEntry('c3', 'context', 1, true),
      routingEntry('c1', 'context', 1, true),
      routingEntry('c2', 'context', 1, true),
    ];
    const wide = selectUnderBudget(scenario('s', 'sequentialDecision', entries), 2, 4);
    expect([...wide].sort()).toEqual(['c1', 'c2', 'r1', 'r2']);
    const zero = selectUnderBudget(scenario('s', 'sequentialDecision', entries), 5, 3);
    expect([...zero].sort()).toEqual(['r1', 'r2', 'r3']);
  });

  it('scenarioSucceeds checks the regime-required region only', () => {
    const entries = [
      routingEntry('g1', 'retrieved', 0.95, true),
      routingEntry('g2', 'retrieved', 0.85, true),
      routingEntry('c1', 'context', 1, true),
      routingEntry('c2', 'context', 1, true),
    ];
    const qa = scenario('qa', 'factualQa', entries);
    expect(scenarioSucceeds(qa, new Set(['g1', 'g2']))).toBe(true);
    expect(scenarioSucceeds(qa, new Set(['g1', 'c1', 'c2']))).toBe(false);
    const decision = scenario('dec', 'sequentialDecision', entries);
    expect(scenarioSucceeds(decision, new Set(['c1', 'c2']))).toBe(true);
    expect(scenarioSucceeds(decision, new Set(['g1', 'g2', 'c1']))).toBe(false);
  });
});

describe('substrate-routing gate readings', () => {
  const record = build();

  it('computes QA winners, margins and latency premiums', () => {
    const qa = record.reading.qa;
    expect(qa.best['qwen3-8b']).toEqual({
      loCoMo: 'M5',
      lmeS: 'M5',
      lru: 'M10',
      ttl: 'M3',
      cr: 'M5',
    });
    expect(qa.best['qwen3-32b-awq']).toEqual({
      loCoMo: 'M5',
      lmeS: 'M5',
      lru: 'M3',
      ttl: 'M3',
      cr: 'M1',
    });
    expect(qa.best['gemma-4-26b-a4b-it']).toEqual({
      loCoMo: 'M5',
      lmeS: 'M5',
      lru: 'M3',
      ttl: 'M1',
      cr: 'M5',
    });
    expect(qa.distinctWinners).toEqual(['M1', 'M3', 'M5', 'M10']);
    expect(qa.m5LeadMarginMin).toBe(0.014);
    expect(qa.m5LeadsFactual).toBe(true);
    expect(qa.latencyRatio).toEqual({
      'qwen3-8b': 84.3636,
      'qwen3-32b-awq': 12.3291,
      'gemma-4-26b-a4b-it': 52.9592,
    });
    expect(qa.minLatencyRatio).toBe(12.3291);
  });

  it('computes agentic winners, deltas, cost ratios and family split', () => {
    const agentic = record.reading.agentic;
    expect(agentic.bestAlf['qwen3-8b']).toEqual({ substrate: 'M11', value: 11.9 });
    expect(agentic.bestAlf['qwen3-32b-awq']).toEqual({ substrate: 'M7', value: 32.1 });
    expect(agentic.bestBcb['qwen3-8b']).toEqual({ substrate: 'M5', value: 15.5 });
    expect(agentic.bestBcb['qwen3-32b-awq']).toEqual({ substrate: 'M2', value: 19.6 });
    expect(agentic.qaLocoMoBest).toBe('M5');
    expect(agentic.regimeDistinct).toBe(true);
    expect(agentic.refinement).toEqual({ deltaPp: 9.7, costRatio: 1.2281, pass: true });
    expect(agentic.codingFlat).toEqual({ deltaPp: 2, costRatio: 1.25, pass: true });
    expect(agentic.flatAboveNoMemAll).toBe(true);
    expect(agentic.heavy).toEqual([
      { substrate: 'M5', costRatio: 7.75, deltaPp: -1.4 },
      { substrate: 'M9', costRatio: 3.75, deltaPp: -3.4 },
      { substrate: 'M11', costRatio: 5.25, deltaPp: -4.1 },
    ]);
    expect(agentic.heavyAllNegative).toBe(true);
    expect(agentic.familyFlip).toBe(true);
    expect(agentic.refineSplit).toBe(true);
  });

  it('computes k-sweep, attention, scalability and routing readings', () => {
    expect(record.reading.kSweep).toEqual({
      m7DropPp: 7.1,
      m7AboveNoMemoryPp: 2.6,
      flatBelowCount: 2,
      qaMonotone: true,
    });
    expect(record.reading.attention).toEqual({
      qaShift: 0.56,
      alfShift: 0.27,
      qaOverAlfRetrieved: 0.22,
      minCueLossPct: 4,
    });
    expect(record.reading.scalability).toEqual({
      gainMin: 0.19,
      flatSpan: 0.04,
      historyRaises: true,
    });
    expect(record.reading.routing).toEqual({
      scenarios: 4,
      policies: {
        naiveWide: { successPct: 50, byRegime: { factualQa: 100, sequentialDecision: 0 } },
        naiveNarrow: { successPct: 50, byRegime: { factualQa: 0, sequentialDecision: 100 } },
        routed: { successPct: 100, byRegime: { factualQa: 100, sequentialDecision: 100 } },
      },
      routedTable: { factualQa: 'M5', sequentialDecision: 'M7' },
      tableDistinct: true,
    });
  });

  it('reports every verdict true and replication verified', () => {
    expect(record.verdict).toEqual({
      noSingleSubstrateDominates: true,
      structuralLeadsFactualQa: true,
      latencyPremiumIsNotFree: true,
      regimeWinnersDisagree: true,
      refinementWinsEmbodiedPlanning: true,
      flatRetrievalWinsCoding: true,
      heavySubstratesCostWithoutGain: true,
      breadthHelpsQaHurtsDecisions: true,
      attentionShiftExplainsSplit: true,
      historyDepthRaisesQuality: true,
      familyLabelsWeakPredictor: true,
      regimeRoutedReadSucceeds: true,
      replicationVerified: true,
    });
    expect(record.dimensions).toHaveLength(4);
    expect(record.metric).toBe(SUBSTRATE_ROUTING_GATE_METRIC);
    expect(record.schema).toBe(SUBSTRATE_ROUTING_GATE_SCHEMA);
  });

  it('renders stable output lines', () => {
    const lines = substrateRoutingGateLines(record);
    expect(lines).toHaveLength(27);
    expect(lines[0]).toBe('metric: substrate-routing@harness@1');
    expect(lines[2]).toBe(
      'qa winners: distinct 4 -> M1,M3,M5,M10 m5 min margin 0.014 m5 leads factual true',
    );
    expect(lines[13]).toBe(
      'routing: 4 scenarios; naive wide 50% (qa 100% decision 0%); naive narrow 50% (qa 0% decision 100%); routed 100% (qa 100% decision 100%); table qa M5 decision M7 distinct true',
    );
    expect(lines.at(-1)).toBe('replication verified: true');
  });

  it('supports a custom metric and falls back when omitted', () => {
    const custom = build((input) => {
      (input as { metric?: string }).metric = 'custom@substrate@1';
    });
    expect(custom.metric).toBe('custom@substrate@1');
    const fallback = build((input) => {
      delete (input as { metric?: string }).metric;
    });
    expect(fallback.metric).toBe(SUBSTRATE_ROUTING_GATE_METRIC);
  });
});

describe('substrate-routing gate falsification', () => {
  function flip(mutate: (input: SubstrateRoutingInput) => void): SubstrateRoutingRecord {
    return build(mutate);
  }

  it('flips noSingleSubstrateDominates via a stricter distinct-winner threshold', () => {
    const record = flip((input) => {
      (input.thresholds as { minDistinctWinners: number }).minDistinctWinners = 5;
    });
    expect(record.verdict.noSingleSubstrateDominates).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
    expect(substrateRoutingGateLines(record).at(-1)).toBe('replication verified: FALSIFIED');
  });

  it('flips structuralLeadsFactualQa via a larger lead margin', () => {
    const record = flip((input) => {
      (input.thresholds as { minLeadMargin: number }).minLeadMargin = 0.02;
    });
    expect(record.verdict.structuralLeadsFactualQa).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips latencyPremiumIsNotFree via a stricter latency ratio', () => {
    const record = flip((input) => {
      (input.thresholds as { minLatencyRatio: number }).minLatencyRatio = 100;
    });
    expect(record.verdict.latencyPremiumIsNotFree).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips regimeWinnersDisagree when the coding winner matches the QA winner', () => {
    const record = flip((input) => {
      const agentic = input.agentic as { model: string; substrate: string; pass1: number }[];
      const m5 = agentic.find((row) => row.model === 'qwen3-32b-awq' && row.substrate === 'M5');
      const m2 = agentic.find((row) => row.model === 'qwen3-32b-awq' && row.substrate === 'M2');
      m5!.pass1 = 20.5;
      m2!.pass1 = 15;
    });
    expect(record.verdict.regimeWinnersDisagree).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips refinementWinsEmbodiedPlanning via a higher planning delta', () => {
    const record = flip((input) => {
      (input.thresholds as { minPlanningDeltaPp: number }).minPlanningDeltaPp = 20;
    });
    expect(record.verdict.refinementWinsEmbodiedPlanning).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips flatRetrievalWinsCoding via a higher coding delta', () => {
    const record = flip((input) => {
      (input.thresholds as { minCodingDeltaPp: number }).minCodingDeltaPp = 5;
    });
    expect(record.verdict.flatRetrievalWinsCoding).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips heavySubstratesCostWithoutGain via a tighter cost ceiling', () => {
    const record = flip((input) => {
      (input.thresholds as { maxHeavyCostRatio: number }).maxHeavyCostRatio = 4;
    });
    expect(record.verdict.heavySubstratesCostWithoutGain).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips breadthHelpsQaHurtsDecisions when k=5 exceeds k=1 for M7', () => {
    const record = flip((input) => {
      (input.kSweep.rows[0] as { k5Pct: number }).k5Pct = 33;
    });
    expect(record.verdict.breadthHelpsQaHurtsDecisions).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips attentionShiftExplainsSplit via a small cue loss', () => {
    const record = flip((input) => {
      (input.attention.qa as { cueLossPct: number }).cueLossPct = 1;
    });
    expect(record.verdict.attentionShiftExplainsSplit).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips historyDepthRaisesQuality via a flat M8 scaling row', () => {
    const record = flip((input) => {
      (input.scalability[0] as { p4At262k: number }).p4At262k = 0.34;
    });
    expect(record.verdict.historyDepthRaisesQuality).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips familyLabelsWeakPredictor via flat M1 planning that beats M2', () => {
    const record = flip((input) => {
      const m1 = input.agentic.find(
        (row) => row.model === 'qwen3-32b-awq' && row.substrate === 'M1',
      ) as { tsr: number };
      m1.tsr = 21;
    });
    expect(record.verdict.familyLabelsWeakPredictor).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips regimeRoutedReadSucceeds when a QA scenario needs more facts than wideK', () => {
    const record = flip((input) => {
      const qa = input.routing.scenarios.find((item) => item.regime === 'factualQa')!;
      const retrieved = qa.entries.filter((entry) => entry.region === 'retrieved');
      for (const entry of retrieved) (entry as { essential: boolean }).essential = true;
    });
    expect(record.verdict.regimeRoutedReadSucceeds).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('refuses a record that does not recompute and accepts a fresh one', () => {
    const record = build();
    checkSubstrateRoutingGate(record, fixture);
    const drifted = JSON.parse(JSON.stringify(record)) as SubstrateRoutingRecord;
    (drifted.verdict as { replicationVerified: boolean }).replicationVerified = false;
    expect(() => checkSubstrateRoutingGate(drifted, fixture)).toThrow(/does not recompute/);
    const badSchema = JSON.parse(JSON.stringify(record)) as { schema: string };
    badSchema.schema = 'microglia.other/1';
    expect(() => checkSubstrateRoutingGate(badSchema as never, fixture)).toThrow(/schema mismatch/);
  });
});

describe('substrate-routing gate validation', () => {
  function rejects(mutate: (input: SubstrateRoutingInput) => void, pattern: RegExp): void {
    const copy = clone();
    mutate(copy);
    expect(() => buildSubstrateRoutingGate(copy)).toThrow(pattern);
  }

  it('rejects malformed top-level envelope fields', () => {
    rejects((input) => {
      (input as { schema: string }).schema = 'microglia.other/1';
    }, /schema mismatch/);
    rejects((input) => {
      (input as { metric?: string }).metric = '';
    }, /metric must be a non-empty string/);
    rejects((input) => {
      (input as { source: unknown }).source = null;
    }, /source must be an object/);
    rejects((input) => {
      (input as { source: { path: string } }).source.path = '';
    }, /source\.path must be a non-empty string/);
    rejects((input) => {
      (input as { source: { sha256: unknown } }).source.sha256 = 7;
    }, /sha256 must be a sha256 hex digest/);
    rejects((input) => {
      (input as { source: { sha256: string } }).source.sha256 = 'zz';
    }, /sha256 must be a sha256 hex digest/);
    rejects((input) => {
      (input as { reference: unknown }).reference = null;
    }, /reference must be an object/);
    rejects((input) => {
      (input as { reference: { paper: string } }).reference.paper = '';
    }, /reference\.paper must be a non-empty string/);
    rejects((input) => {
      (input as { reference: { note: string } }).reference.note = '';
    }, /reference\.note must be a non-empty string/);
    rejects((input) => {
      (input as { reference: { reported: unknown } }).reference.reported = [];
    }, /reference\.reported must be an object/);
    rejects((input) => {
      (input as { thresholds: unknown }).thresholds = [];
    }, /thresholds must be an object/);
    rejects((input) => {
      (input.thresholds as { minLeadMargin: number }).minLeadMargin = -1;
    }, /thresholds\.minLeadMargin must be non-negative/);
    rejects((input) => {
      (input as { notes: unknown }).notes = 'x';
    }, /notes must be an array/);
    rejects((input) => {
      (input.notes as string[])[0] = '';
    }, /notes\[0\] must be a non-empty string/);
    rejects((input) => {
      (input as { notes: string[] }).notes = ['contains nl2sql text'];
    }, /fixture leaks domain word: nl2sql/);
  });

  it('rejects malformed QA rows', () => {
    rejects((input) => {
      (input as { qa: unknown }).qa = null;
    }, /qa must have 29 rows/);
    rejects((input) => {
      (input.qa as unknown[]).pop();
    }, /qa must have 29 rows/);
    rejects((input) => {
      (input.qa as unknown[])[0] = null;
    }, /qa\[0\] must be an object/);
    rejects((input) => {
      (input.qa[0] as { model: string }).model = '';
    }, /qa\[0\]\.model must be a non-empty string/);
    rejects((input) => {
      (input.qa[0] as { model: string }).model = 'other';
    }, /qa\[0\]\.model is not a known model/);
    rejects((input) => {
      (input.qa[0] as { substrate: string }).substrate = '';
    }, /qa\[0\]\.substrate must be a non-empty string/);
    rejects((input) => {
      (input.qa[0] as { substrate: string }).substrate = 'M99';
    }, /qa\[0\]\.substrate is not a known substrate/);
    rejects((input) => {
      (input.qa[0] as { family: string }).family = 'other';
    }, /qa\[0\]\.family must match the substrate family/);
    rejects((input) => {
      (input.qa[0] as { model: string }).model = 'gemma-4-26b-a4b-it';
      (input.qa[0] as { substrate: string }).substrate = 'M9';
      (input.qa[0] as { family: string }).family = 'weight';
    }, /must not carry M9 for the gemma backbone/);
    rejects((input) => {
      (input.qa[1] as { model: string; substrate: string }).model = input.qa[0]!.model;
      (input.qa[1] as { substrate: string }).substrate = input.qa[0]!.substrate;
      (input.qa[1] as { family: string }).family = input.qa[0]!.family;
    }, /duplicates/);
    rejects((input) => {
      (input.qa[0] as { p4: unknown }).p4 = [];
    }, /qa\[0\]\.p4 must have 5 values/);
    rejects((input) => {
      (input.qa[0] as { p4: number[] }).p4[0] = 2;
    }, /p4\[0\] must be a unit-interval rate/);
    rejects((input) => {
      (input.qa[0] as { e15: number }).e15 = -1;
    }, /qa\[0\]\.e15 must be non-negative/);
  });

  it('rejects malformed agentic rows', () => {
    rejects((input) => {
      (input as { agentic: unknown }).agentic = null;
    }, /agentic must have 32 rows/);
    rejects((input) => {
      (input.agentic as unknown[]).pop();
    }, /agentic must have 32 rows/);
    rejects((input) => {
      (input.agentic as unknown[])[0] = null;
    }, /agentic\[0\] must be an object/);
    rejects((input) => {
      (input.agentic[0] as { model: string }).model = '';
    }, /agentic\[0\]\.model must be a non-empty string/);
    rejects((input) => {
      (input.agentic[0] as { model: string }).model = 'other';
    }, /agentic\[0\]\.model is not a known model/);
    rejects((input) => {
      (input.agentic[0] as { substrate: string }).substrate = '';
    }, /agentic\[0\]\.substrate must be a non-empty string/);
    rejects((input) => {
      (input.agentic[0] as { substrate: string }).substrate = 'M99';
    }, /agentic\[0\]\.substrate is not a known substrate/);
    rejects((input) => {
      (input.agentic[0] as { substrate: string }).substrate = 'M10';
    }, /substrate is excluded for this backbone/);
    rejects((input) => {
      (input.agentic[0] as { model: string }).model = 'gemma-4-26b-a4b-it';
      (input.agentic[0] as { substrate: string }).substrate = 'M9';
    }, /substrate is excluded for this backbone/);
    rejects((input) => {
      (input.agentic[1] as { model: string; substrate: string }).model = input.agentic[0]!.model;
      (input.agentic[1] as { substrate: string }).substrate = input.agentic[0]!.substrate;
    }, /duplicates/);
    rejects((input) => {
      (input.agentic[0] as { tsr: number }).tsr = 120;
    }, /tsr must be a percentage/);
    rejects((input) => {
      (input.agentic[0] as { pass1: number }).pass1 = -1;
    }, /pass1 must be a percentage/);
    rejects((input) => {
      (input.agentic[0] as { alfE15: number }).alfE15 = -1;
    }, /alfE15 must be non-negative/);
    rejects((input) => {
      (input.agentic[0] as { bcbE15: number }).bcbE15 = -1;
    }, /bcbE15 must be non-negative/);
  });

  it('rejects malformed k-sweep and attention rows', () => {
    rejects((input) => {
      (input as { kSweep: unknown }).kSweep = null;
    }, /kSweep must be an object/);
    rejects((input) => {
      (input.kSweep as { noMemoryPct: number }).noMemoryPct = -1;
    }, /noMemoryPct must be non-negative/);
    rejects((input) => {
      (input.kSweep as { qaMonotoneSubstrates: unknown }).qaMonotoneSubstrates = 'x';
    }, /qaMonotoneSubstrates must be a finite number/);
    rejects((input) => {
      (input.kSweep as { qaSubstrateCount: number }).qaSubstrateCount = 0;
    }, /qaSubstrateCount must be a positive integer/);
    rejects((input) => {
      (input.kSweep as { qaMonotoneSubstrates: number }).qaMonotoneSubstrates = 11;
    }, /qaMonotoneSubstrates must be in \[0, qaSubstrateCount\]/);
    rejects((input) => {
      (input.kSweep as { rows: unknown }).rows = null;
    }, /kSweep\.rows must have 3 rows/);
    rejects((input) => {
      (input.kSweep.rows as unknown[])[0] = null;
    }, /kSweep\.rows\[0\] must be an object/);
    rejects((input) => {
      (input.kSweep.rows[0] as { substrate: string }).substrate = 'M9';
    }, /kSweep\.rows\[0\]\.substrate must be M7/);
    rejects((input) => {
      (input.kSweep.rows[0] as { k1Pct: number }).k1Pct = -1;
    }, /k1Pct must be non-negative/);
    rejects((input) => {
      (input.kSweep.rows[0] as { k5Pct: number }).k5Pct = -1;
    }, /k5Pct must be non-negative/);
    rejects((input) => {
      (input.kSweep.rows[0] as { k5BelowNoMemory: unknown }).k5BelowNoMemory = 'no';
    }, /k5BelowNoMemory must be a boolean/);
    rejects((input) => {
      (input as { attention: unknown }).attention = null;
    }, /attention must be an object/);
    rejects((input) => {
      (input.attention as { qa: unknown }).qa = null;
    }, /attention\.qa must be an object/);
    rejects((input) => {
      (input.attention.qa as { context: number }).context = 2;
    }, /attention\.qa\.context must be a unit-interval rate/);
    rejects((input) => {
      (input.attention.qa as { retrieved: number }).retrieved = 2;
    }, /attention\.qa\.retrieved must be a unit-interval rate/);
    rejects((input) => {
      (input.attention.qa as { cueLossPct: number }).cueLossPct = -1;
    }, /attention\.qa\.cueLossPct must be non-negative/);
    rejects((input) => {
      (input.attention.alf as { cueLossPct: number }).cueLossPct = -1;
    }, /attention\.alf\.cueLossPct must be non-negative/);
  });

  it('rejects malformed scalability and routing rows', () => {
    rejects((input) => {
      (input as { scalability: unknown }).scalability = null;
    }, /scalability must have 4 rows/);
    rejects((input) => {
      (input.scalability as unknown[])[0] = null;
    }, /scalability\[0\] must be an object/);
    rejects((input) => {
      (input.scalability[0] as { substrate: string }).substrate = 'M5';
    }, /scalability\[0\]\.substrate must be M8/);
    rejects((input) => {
      (input.scalability[0] as { p4At6k: number }).p4At6k = 2;
    }, /p4At6k must be a unit-interval rate/);
    rejects((input) => {
      (input.scalability[0] as { p4At262k: number }).p4At262k = 2;
    }, /p4At262k must be a unit-interval rate/);
    rejects((input) => {
      (input as { routing: unknown }).routing = null;
    }, /routing must be an object/);
    rejects((input) => {
      (input.routing as { budget: number }).budget = 0;
    }, /routing\.budget must be a positive integer/);
    rejects((input) => {
      (input.routing as { wideK: number }).wideK = 0;
    }, /routing\.wideK must be a positive integer/);
    rejects((input) => {
      (input.routing as { narrowK: number }).narrowK = 0;
    }, /routing\.narrowK must be a positive integer/);
    rejects((input) => {
      (input.routing as { wideK: number }).wideK = 8;
    }, /routing\.wideK must be less than budget/);
    rejects((input) => {
      (input.routing as { narrowK: number }).narrowK = 5;
    }, /routing\.narrowK must be less than wideK/);
    rejects((input) => {
      (input.routing as { scenarios: unknown }).scenarios = [];
    }, /routing\.scenarios must be a non-empty array/);
    rejects((input) => {
      (input.routing.scenarios as unknown[])[0] = null;
    }, /scenarios\[0\] must be an object/);
    rejects((input) => {
      (input.routing.scenarios[0] as { id: string }).id = '';
    }, /scenarios\[0\]\.id must be a non-empty string/);
    rejects((input) => {
      (input.routing.scenarios[0] as { regime: string }).regime = 'other';
    }, /scenarios\[0\]\.regime is not a known regime/);
    rejects((input) => {
      (input.routing.scenarios[0] as { entries: unknown[] }).entries = [];
    }, /scenarios\[0\]\.entries must be non-empty/);
    rejects((input) => {
      (input.routing.scenarios[0]!.entries as unknown[])[0] = null;
    }, /entries\[0\] must be an object/);
    rejects((input) => {
      (input.routing.scenarios[0]!.entries[0] as { id: string }).id = '';
    }, /entries\[0\]\.id must be a non-empty string/);
    rejects((input) => {
      (input.routing.scenarios[0]!.entries[0] as { region: string }).region = 'other';
    }, /entries\[0\]\.region must be retrieved or context/);
    rejects((input) => {
      (input.routing.scenarios[0]!.entries[0] as { score: number }).score = -1;
    }, /entries\[0\]\.score must be non-negative/);
    rejects((input) => {
      (input.routing.scenarios[0]!.entries[0] as { essential: unknown }).essential = 'yes';
    }, /entries\[0\]\.essential must be a boolean/);
    rejects((input) => {
      (input.routing as { wideK: number }).wideK = 8;
      (input.routing as { narrowK: number }).narrowK = 8;
    }, /wideK must be less than budget/);
  });
});
