/**
 * Tests for the R345 decision-critical memory gate (DC-Bench replay).
 *
 * TDD: these tests were written before the module. Every verdict has a dedicated perturbing
 * input that flips it and flips replicationVerified with it; every measurement is recomputed
 * from the committed fixture, never read from a stored score.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import {
  DECISION_CRITICAL_MEMORY_GATE_SCHEMA,
  DECISION_CRITICAL_MEMORY_GATE_METRIC,
  round4,
  sha256Hex,
  isDecisionCritical,
  selectDecisionLedger,
  pairedRate,
  marginalRate,
  recoverableRate,
  selectionRecall,
  selectionPrecision,
  buildDecisionCriticalMemoryGate,
  checkDecisionCriticalMemoryGate,
  decisionCriticalMemoryGateLines,
  type DecisionCriticalMemoryInput,
  type DecisionCriticalMemoryRecord,
  type DecisionField,
} from '../decision-critical-memory-gate.js';

const here = __dirname;
const FIXTURE = resolve(here, '../../../../../eval/fixtures/decision-critical-memory-gate.json');
const R323 = resolve(here, '../../../../../eval/results/history/alfworld-r323-reading.json');
const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as DecisionCriticalMemoryInput;

function clone(): DecisionCriticalMemoryInput {
  return JSON.parse(JSON.stringify(fixture)) as DecisionCriticalMemoryInput;
}
function field(id: string): DecisionField {
  return fixture.fields.find((f) => f.id === id)!;
}

describe('decision-critical-memory-gate pure arithmetic', () => {
  it('round4 keeps four decimals', () => {
    expect(round4(0.12345)).toBe(0.1235);
    expect(round4(1)).toBe(1);
  });

  it('sha256Hex matches node crypto', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe(createHash('sha256').update('abc').digest('hex'));
  });

  it('isDecisionCritical is true only when the value and the required action both change', () => {
    expect(isDecisionCritical(field('f1'))).toBe(true);
    expect(isDecisionCritical(field('f3'))).toBe(false);
    expect(isDecisionCritical(field('f4'))).toBe(false);
  });

  it('selectDecisionLedger keeps observed critical fields, drops irrelevant ones, tracks unobserved', () => {
    const s = selectDecisionLedger(fixture.fields);
    expect(s.kept).toEqual(['f1', 'f2', 'f6']);
    expect(s.dropped).toEqual(['f3', 'f4']);
    expect(s.unresolved).toEqual(['f5']);
  });

  it('pairedRate is both-correct over pairs', () => {
    expect(pairedRate(fixture.measurement.policies.fullHistory!)).toBe(0.4625);
  });

  it('marginalRate credits one-correct pairs that paired accuracy refuses', () => {
    expect(marginalRate(fixture.measurement.policies.fullHistory!)).toBe(0.6625);
    expect(marginalRate(fixture.measurement.policies.defaultAction!)).toBe(0.275);
  });

  it('recoverableRate is recoverable over pairs', () => {
    expect(recoverableRate(fixture.measurement.policies.decisionLedger!)).toBe(0.65);
  });

  it('selectionRecall and selectionPrecision handle empty inputs', () => {
    expect(selectionRecall(['f2', 'f3'], ['f1', 'f2', 'f6'])).toBe(0.3333);
    expect(selectionRecall(['f2'], [])).toBe(0);
    expect(selectionPrecision(['f2', 'f3'], ['f2', 'f3'])).toBe(1);
    expect(selectionPrecision([], ['f1'])).toBe(0);
  });
});

describe('decision-critical-memory-gate build and verdicts', () => {
  it('builds a fully replicated record from the fixture', () => {
    const r = buildDecisionCriticalMemoryGate(fixture);
    expect(r.schema).toBe(DECISION_CRITICAL_MEMORY_GATE_SCHEMA);
    expect(r.metric).toBe(DECISION_CRITICAL_MEMORY_GATE_METRIC);
    expect(r.verdict.replicationVerified).toBe(true);
    for (const [k, v] of Object.entries(r.verdict)) {
      if (k === 'replicationVerified') continue;
      expect(v, k).toBe(true);
    }
  });

  it('recomputes paired, marginal and recoverability rates', () => {
    const r = buildDecisionCriticalMemoryGate(fixture);
    expect(r.reading.policies.fullHistory!.pairedPct).toBe(46.25);
    expect(r.reading.policies.fullHistory!.marginalPct).toBe(66.25);
    expect(r.reading.policies.fullHistory!.marginalMinusPairedPp).toBe(20);
    expect(r.reading.policies.decisionLedger!.pairedPct).toBe(42.5);
    expect(r.reading.policies.decisionLedger!.marginalPct).toBe(63.75);
    expect(r.reading.policies.defaultAction!.pairedPct).toBe(0);
    expect(r.reading.policies.defaultAction!.marginalPct).toBe(27.5);
    expect(r.reading.policies.decisionLedger!.recoverablePct).toBe(65);
  });

  it('recomputes selection, token and event-log readings', () => {
    const r = buildDecisionCriticalMemoryGate(fixture);
    expect(r.reading.selection.kept).toEqual(['f1', 'f2', 'f6']);
    expect(r.reading.selection.unresolved).toEqual(['f5']);
    expect(r.reading.selection.baselineRecall.similarityRetrieval).toBe(0.3333);
    expect(r.reading.selection.baselineRecall.recencyWindow).toBe(0);
    expect(r.reading.efficiency.tokenRatio).toBe(0.3239);
    expect(r.reading.efficiency.historyTokenRatio).toBe(3.0877);
    expect(r.reading.eventLog.recoveryLiftPp).toBe(15);
    expect(r.reading.eventLog.useLiftPp).toBe(1.25);
    expect(r.reading.longDistance.ledgerGainPp).toBe(22.5);
  });

  it('FLIP pairedStricterThanMarginal: make a policy marginal equal to paired', () => {
    const input = clone();
    input.measurement.policies.recentWindow = {
      of: 80, bothCorrect: 45, oneCorrect: 0, neitherCorrect: 35, recoverable: 38, tokens: 6600,
    };
    const v = buildDecisionCriticalMemoryGate(input).verdict;
    expect(v.pairedStricterThanMarginal).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP defaultActionZeroPairedCredit: give the default action some paired wins', () => {
    const input = clone();
    input.measurement.policies.defaultAction = {
      of: 80, bothCorrect: 10, oneCorrect: 24, neitherCorrect: 46, recoverable: 20, tokens: 0,
    };
    const v = buildDecisionCriticalMemoryGate(input).verdict;
    expect(v.defaultActionZeroPairedCredit).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP recoverableNotEnoughForUse: raise ledger decision use near its recovery', () => {
    const input = clone();
    input.measurement.policies.decisionLedger = {
      of: 80, bothCorrect: 41, oneCorrect: 27, neitherCorrect: 12, recoverable: 52, tokens: 5700,
    };
    const v = buildDecisionCriticalMemoryGate(input).verdict;
    expect(v.recoverableNotEnoughForUse).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP ledgerBeatsBestBaseline: raise the best memory baseline above the ledger', () => {
    const input = clone();
    input.measurement.policies.retrievalMemory = {
      of: 80, bothCorrect: 40, oneCorrect: 20, neitherCorrect: 20, recoverable: 46, tokens: 6800,
    };
    const v = buildDecisionCriticalMemoryGate(input).verdict;
    expect(v.ledgerBeatsBestBaseline).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP diminishingHistoryReturn: widen the full-history paired gap past the budget', () => {
    const input = clone();
    input.measurement.policies.decisionLedger = {
      of: 80, bothCorrect: 28, oneCorrect: 44, neitherCorrect: 8, recoverable: 52, tokens: 5700,
    };
    const v = buildDecisionCriticalMemoryGate(input).verdict;
    expect(v.diminishingHistoryReturn).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP ledgerCutsTokens: make the ledger cost as much as full history', () => {
    const input = clone();
    input.measurement.policies.decisionLedger = {
      of: 80, bothCorrect: 34, oneCorrect: 34, neitherCorrect: 12, recoverable: 52, tokens: 12000,
    };
    const v = buildDecisionCriticalMemoryGate(input).verdict;
    expect(v.ledgerCutsTokens).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP ledgerHandlesLongDistance: make the ledger fail far-away pairs', () => {
    const input = clone();
    input.measurement.longDistance.pairedCorrect.decisionLedger = 8;
    const v = buildDecisionCriticalMemoryGate(input).verdict;
    expect(v.ledgerHandlesLongDistance).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP decisionCriticalSelectionBeatsBaseline: give a similarity selector every critical field', () => {
    const input = clone();
    input.selectionBaselines.similarityRetrieval = ['f1', 'f2', 'f6', 'f3'];
    const v = buildDecisionCriticalMemoryGate(input).verdict;
    expect(v.decisionCriticalSelectionBeatsBaseline).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP ledgerDropsActionIrrelevantFields: let baselines keep only critical fields', () => {
    const input = clone();
    input.selectionBaselines.similarityRetrieval = ['f1', 'f2', 'f6'];
    input.selectionBaselines.recencyWindow = ['f1'];
    const v = buildDecisionCriticalMemoryGate(input).verdict;
    expect(v.ledgerDropsActionIrrelevantFields).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP unresolvedFieldsTracked: mark the unobserved field as observed', () => {
    const input = clone();
    const f = input.fields.find((x) => x.id === 'f5')!;
    (f as { observed: boolean }).observed = true;
    const v = buildDecisionCriticalMemoryGate(input).verdict;
    expect(v.unresolvedFieldsTracked).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP eventLogLiftsRecoveryNotUse: let the event log also lift decision use', () => {
    const input = clone();
    input.measurement.eventLogAblation.withEvents.bothCorrect = 42;
    const v = buildDecisionCriticalMemoryGate(input).verdict;
    expect(v.eventLogLiftsRecoveryNotUse).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP eventLogLiftsRecoveryNotUse: remove the recovery lift', () => {
    const input = clone();
    input.measurement.eventLogAblation.withEvents.recoverable = 42;
    const v = buildDecisionCriticalMemoryGate(input).verdict;
    expect(v.eventLogLiftsRecoveryNotUse).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
});

describe('decision-critical-memory-gate check, lines and source pin', () => {
  it('source sha256 matches the committed real R323 artefact', () => {
    const bytes = readFileSync(R323);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(fixture.source.sha256);
  });

  it('check accepts a byte-exact record and refuses a drifted one', () => {
    const input = clone();
    const record = buildDecisionCriticalMemoryGate(input);
    expect(() => checkDecisionCriticalMemoryGate(record, input)).not.toThrow();
    const drift = JSON.parse(JSON.stringify(record)) as DecisionCriticalMemoryRecord;
    (drift.verdict as { replicationVerified: boolean }).replicationVerified = false;
    expect(() => checkDecisionCriticalMemoryGate(drift, input)).toThrow();
  });

  it('check refuses a null or wrong-schema record', () => {
    const input = clone();
    expect(() => checkDecisionCriticalMemoryGate(null as unknown as DecisionCriticalMemoryRecord, input)).toThrow();
    const bad = buildDecisionCriticalMemoryGate(input);
    (bad as { schema: string }).schema = 'x';
    expect(() => checkDecisionCriticalMemoryGate(bad, input)).toThrow();
  });

  it('lines report the decision and every verdict', () => {
    const lines = decisionCriticalMemoryGateLines(buildDecisionCriticalMemoryGate(fixture));
    const text = lines.join('\n');
    expect(text).toContain('metric: decision-critical-memory@dc-bench@1');
    expect(text).toContain('full history paired: 46.25pp');
    expect(text).toContain('decision ledger paired: 42.5pp');
    expect(text).toContain('decision ledger marginal: 63.75pp');
    expect(text).toContain('default action marginal: 27.5pp paired: 0pp');
    expect(text).toContain('unresolved fields: f5');
    expect(text).toContain('ledger field recall: 1 baseline best recall: 0.3333');
    expect(text).toContain('replication verified: true');
    expect(lines.filter((l) => l.endsWith(': true')).length).toBeGreaterThanOrEqual(11);
  });

  it('lines mark a falsified gate', () => {
    const input = clone();
    input.measurement.longDistance.pairedCorrect.decisionLedger = 8;
    const lines = decisionCriticalMemoryGateLines(buildDecisionCriticalMemoryGate(input));
    expect(lines.join('\n')).toContain('replication verified: FALSIFIED');
  });

  it('honours an explicit custom metric', () => {
    const input = clone();
    input.metric = 'custom@decision-critical@1';
    expect(buildDecisionCriticalMemoryGate(input).metric).toBe('custom@decision-critical@1');
  });

  it('falls back to the default metric when none is supplied', () => {
    const input = clone();
    delete (input as { metric?: string }).metric;
    expect(buildDecisionCriticalMemoryGate(input).metric).toBe(DECISION_CRITICAL_MEMORY_GATE_METRIC);
  });
});

describe('decision-critical-memory-gate validation boundaries', () => {
  const build = (mutate: (input: DecisionCriticalMemoryInput) => void): DecisionCriticalMemoryRecord => {
    const input = clone();
    mutate(input);
    return buildDecisionCriticalMemoryGate(input);
  };

  it('rejects a wrong schema', () => {
    expect(() => build((i) => { (i as { schema: string }).schema = 'x'; })).toThrow();
  });

  it('rejects a blank source path and a bad sha256', () => {
    expect(() => build((i) => { i.source.path = ''; })).toThrow();
    expect(() => build((i) => { i.source.sha256 = 'zz'; })).toThrow();
  });

  it('rejects a domain-specific reference note (directive 7/8)', () => {
    expect(() => build((i) => { (i.reference as { note: string }).note = 'select * from a text2chart table'; })).toThrow();
    expect(() => build((i) => { (i.notes as string[])[0] = 'nl2sql query log'; })).toThrow();
  });

  it('rejects each malformed threshold', () => {
    for (const key of Object.keys(fixture.thresholds)) {
      expect(() => build((i) => { (i.thresholds as unknown as Record<string, number>)[key] = -1; })).toThrow();
      expect(() => build((i) => { (i.thresholds as unknown as Record<string, number>)[key] = Number.NaN; })).toThrow();
      expect(() => build((i) => { (i.thresholds as unknown as Record<string, unknown>)[key] = '1'; })).toThrow();
    }
  });

  it('rejects missing policies and malformed policy counts', () => {
    expect(() => build((i) => { delete (i.measurement.policies as Record<string, unknown>)['decisionLedger']; })).toThrow();
    expect(() => build((i) => { i.measurement.policies.fullHistory!.of = 0; })).toThrow();
    expect(() => build((i) => { (i.measurement.policies.fullHistory as { of: number }).of = 1.5; })).toThrow();
    expect(() => build((i) => { (i.measurement.policies.fullHistory as { bothCorrect: number }).bothCorrect = -1; })).toThrow();
    expect(() => build((i) => { (i.measurement.policies.fullHistory as { bothCorrect: number }).bothCorrect = 1.5; })).toThrow();
    expect(() => build((i) => { i.measurement.policies.fullHistory!.bothCorrect = 100; })).toThrow();
    expect(() => build((i) => { i.measurement.policies.fullHistory!.recoverable = 81; })).toThrow();
    expect(() => build((i) => { (i.measurement.policies.fullHistory as { recoverable: number }).recoverable = 1.5; })).toThrow();
    expect(() => build((i) => { i.measurement.policies.fullHistory!.tokens = -1; })).toThrow();
    expect(() => build((i) => { i.measurement.policies.fullHistory!.tokens = Number.NaN; })).toThrow();
  });

  it('rejects zero tokens where a ratio needs a denominator', () => {
    expect(() => build((i) => { i.measurement.policies.fullHistory!.tokens = 0; })).toThrow();
    expect(() => build((i) => { i.measurement.policies.decisionLedger!.tokens = 0; })).toThrow();
  });

  it('rejects malformed fields, duplicate ids and unobserved non-boolean flags', () => {
    expect(() => build((i) => { (i as { fields: DecisionField[] }).fields = []; })).toThrow();
    expect(() => build((i) => { i.fields[0]!.id = ''; })).toThrow();
    expect(() => build((i) => { i.fields[1]!.id = 'f1'; })).toThrow();
    expect(() => build((i) => { i.fields[0]!.label = ''; })).toThrow();
    expect(() => build((i) => { i.fields[0]!.valueA = ''; })).toThrow();
    expect(() => build((i) => { i.fields[0]!.valueB = ''; })).toThrow();
    expect(() => build((i) => { i.fields[0]!.actionA = ''; })).toThrow();
    expect(() => build((i) => { i.fields[0]!.actionB = ''; })).toThrow();
    expect(() => build((i) => { (i.fields[0] as { observed: unknown }).observed = 'yes'; })).toThrow();
  });

  it('rejects malformed selection baselines', () => {
    expect(() => build((i) => { delete (i.selectionBaselines as Record<string, unknown>)['similarityRetrieval']; })).toThrow();
    expect(() => build((i) => { delete (i.selectionBaselines as Record<string, unknown>)['recencyWindow']; })).toThrow();
    expect(() => build((i) => { i.selectionBaselines.similarityRetrieval = 'f1' as unknown as string[]; })).toThrow();
    expect(() => build((i) => { i.selectionBaselines.similarityRetrieval = ['ghost']; })).toThrow();
    expect(() => build((i) => { i.selectionBaselines.similarityRetrieval = ['f1', 'f1']; })).toThrow();
  });

  it('rejects malformed long-distance readings', () => {
    expect(() => build((i) => { (i.measurement.longDistance as { of: number }).of = 0; })).toThrow();
    expect(() => build((i) => { (i.measurement.longDistance as { pairedCorrect: Record<string, unknown> }).pairedCorrect = {}; })).toThrow();
    expect(() => build((i) => { (i.measurement.longDistance.pairedCorrect as { fullHistory: number }).fullHistory = -1; })).toThrow();
    expect(() => build((i) => { (i.measurement.longDistance.pairedCorrect as { fullHistory: number }).fullHistory = 1.5; })).toThrow();
    expect(() => build((i) => { i.measurement.longDistance.pairedCorrect.fullHistory = 41; })).toThrow();
  });

  it('rejects a missing measurement or a missing policies block', () => {
    expect(() => build((i) => { delete (i as { measurement?: unknown }).measurement; })).toThrow();
    expect(() => build((i) => { delete (i.measurement as { policies?: unknown }).policies; })).toThrow();
  });

  it('rejects non-object long-distance, pairedCorrect and event-log blocks', () => {
    expect(() => build((i) => { delete (i.measurement as { longDistance?: unknown }).longDistance; })).toThrow();
    expect(() => build((i) => { (i.measurement.longDistance as { pairedCorrect: unknown }).pairedCorrect = []; })).toThrow();
    expect(() => build((i) => { delete (i.measurement as { eventLogAblation?: unknown }).eventLogAblation; })).toThrow();
  });

  it('rejects non-object reference, thresholds, field and selectionBaselines blocks', () => {
    expect(() => build((i) => { (i as { reference: unknown }).reference = []; })).toThrow();
    expect(() => build((i) => { (i as { thresholds: unknown }).thresholds = []; })).toThrow();
    expect(() => build((i) => { (i as { fields: unknown[] }).fields = ['f1'] as unknown as DecisionField[]; })).toThrow();
    expect(() => build((i) => { (i as { selectionBaselines: unknown }).selectionBaselines = []; })).toThrow();
  });

  it('rejects pair counts in range that do not sum to of', () => {
    expect(() => build((i) => {
      i.measurement.policies.fullHistory = { of: 80, bothCorrect: 10, oneCorrect: 10, neitherCorrect: 10, recoverable: 20, tokens: 100 };
    })).toThrow(/sum to of/);
  });

  it('rejects malformed event-log ablation readings', () => {
    expect(() => build((i) => { delete (i.measurement.eventLogAblation as Record<string, unknown>)['withEvents']; })).toThrow();
    expect(() => build((i) => { (i.measurement.eventLogAblation.withEvents as { of: number }).of = 0; })).toThrow();
    expect(() => build((i) => { (i.measurement.eventLogAblation.withEvents as { recoverable: number }).recoverable = 81; })).toThrow();
    expect(() => build((i) => { (i.measurement.eventLogAblation.withEvents as { recoverable: number }).recoverable = 1.5; })).toThrow();
    expect(() => build((i) => { (i.measurement.eventLogAblation.withEvents as { bothCorrect: number }).bothCorrect = 81; })).toThrow();
  });
});
