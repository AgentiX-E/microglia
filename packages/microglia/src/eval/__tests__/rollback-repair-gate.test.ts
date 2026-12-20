/**
 * Tests for the R348 rollback-repair gate (dependency-guided post-failure memory recovery).
 *
 * TDD: this file is written before the module. The graph functions are exercised on small
 * hand-built provenance graphs; every aggregate verdict has a dedicated perturbing input that
 * flips it and flips replicationVerified with it. Published figures never enter a verdict.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import {
  ROLLBACK_REPAIR_GATE_SCHEMA,
  ROLLBACK_REPAIR_GATE_METRIC,
  CONTROLLED_METHOD_NAMES,
  ADAPTED_METHOD_NAMES,
  ABLATION_NAMES,
  FAULT_NAMES,
  round4,
  sha256Hex,
  ratePct,
  propagationClosure,
  seedsForFaults,
  rollbackPlan,
  buildRollbackRepairGate,
  checkRollbackRepairGate,
  rollbackRepairGateLines,
  type RollbackEdge,
  type RollbackGraph,
  type RollbackNode,
  type RollbackRepairInput,
  type RollbackRepairRecord,
} from '../rollback-repair-gate.js';

const here = __dirname;
const FIXTURE = resolve(here, '../../../../../eval/fixtures/rollback-repair-gate.json');
const SOURCES = resolve(here, '../../../../../eval/results/history/rollback-repair-sources-r348.json');
const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as RollbackRepairInput;

function clone(): RollbackRepairInput {
  return JSON.parse(JSON.stringify(fixture)) as RollbackRepairInput;
}

function edge(from: string, to: string, ...labels: RollbackEdge['labels']): RollbackEdge {
  return { from, to, labels };
}

function step(id: string, stepType: NonNullable<RollbackNode['stepType']>, extra: Partial<RollbackNode> = {}): RollbackNode {
  return { id, kind: 'step', stepType, ...extra };
}

function memory(id: string, extra: Partial<RollbackNode> = {}): RollbackNode {
  return { id, kind: 'memory', ...extra };
}

describe('rollback-repair-gate pure arithmetic helpers', () => {
  it('round4 keeps four decimals', () => {
    expect(round4(0.12345)).toBe(0.1235);
    expect(round4(7.0)).toBe(7);
  });

  it('sha256Hex matches node crypto', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe(createHash('sha256').update('abc').digest('hex'));
  });

  it('ratePct returns a four-decimal percentage and is zero for an empty denominator', () => {
    expect(ratePct(14, 116)).toBe(12.069);
    expect(ratePct(2, 34)).toBe(5.8824);
    expect(ratePct(0, 0)).toBe(0);
  });
});

describe('rollback-repair-gate provenance graph mechanism', () => {
  const graphA: RollbackGraph = {
    id: 'propagation-vs-chain',
    nodes: [
      { id: 'u', kind: 'userInput' },
      step('s1', 'memoryWrite'),
      memory('f'),
      step('c1', 'claim'),
      step('c2', 'claim'),
      step('s2', 'finalAnswer'),
    ],
    edges: [
      edge('u', 's1', 'initiate'),
      edge('s1', 'f', 'produce'),
      edge('f', 'c1', 'support'),
      edge('f', 'c2', 'chain'),
      edge('c1', 's2', 'cite'),
      edge('c2', 's2', 'chain'),
    ],
    faulty: ['f'],
    finalAnswerId: 's2',
  };

  it('propagationClosure follows propagation edges and ignores order-only chain edges', () => {
    const closure = propagationClosure(['s1'], graphA.edges);
    expect([...closure].sort()).toEqual(['c1', 'f', 's1', 's2']);
    expect(closure.has('c2')).toBe(false);
  });

  it('propagationClosure treats a multi-label edge as propagation when any label is not chain', () => {
    const closure = propagationClosure(['a'], [edge('a', 'b', 'chain', 'derive')]);
    expect(closure.has('b')).toBe(true);
  });

  it('seedsForFaults resolves a produced faulty memory to its producing step', () => {
    expect(seedsForFaults(['f'], graphA.nodes, graphA.edges)).toEqual(['s1']);
  });

  it('seedsForFaults keeps an injected root memory as its own seed', () => {
    const nodes = [memory('rootFault'), { id: 'x', kind: 'userInput' } as RollbackNode];
    expect(seedsForFaults(['rootFault'], nodes, [])).toEqual(['rootFault']);
  });

  it('rollbackPlan deletes the fault, replays only answer-relevant invalidation and keeps chain-only work', () => {
    const plan = rollbackPlan(graphA);
    expect(plan.affected).toEqual(['s1', 'f', 'c1', 's2']);
    expect(plan.supported).toEqual([]);
    expect(plan.deleted).toEqual(['f']);
    expect(plan.quarantined).toEqual([]);
    expect(plan.invalidated).toEqual(['s1', 'c1', 's2']);
    expect(plan.answerRelevant).toEqual(['c1', 's2']);
    expect(plan.replay).toEqual(['c1', 's2']);
    expect(plan.preserved).toEqual(['c2']);
    expect(plan.suspicious).toEqual(['s1']);
  });

  const graphB: RollbackGraph = {
    id: 'support-and-inheritance',
    nodes: [
      { id: 'u', kind: 'userInput' },
      { id: 'root', kind: 'memory' },
      memory('f'),
      step('c1', 'claim'),
      step('c2', 'claim'),
      step('plan', 'plan'),
      step('act', 'toolAction'),
      step('obs', 'toolObservation', { generatedBy: 'act' }),
      step('plan3', 'plan'),
      step('act3', 'toolAction'),
      step('obs3', 'toolObservation', { generatedBy: 'act3' }),
      step('p0', 'memoryWrite'),
      step('p1', 'memoryWrite'),
      step('act4', 'toolAction'),
      step('act5', 'toolAction'),
      step('actOut', 'toolAction'),
      step('obs4', 'toolObservation'),
      step('obs5', 'toolObservation', { generatedBy: 'f' }),
      step('obs6', 'toolObservation', { generatedBy: 'actOut' }),
      step('obs7', 'toolObservation', { generatedBy: 'root' }),
      step('obs8', 'toolObservation', { generatedBy: 'act' }),
      step('obsRoot', 'toolObservation'),
      { id: 'u2', kind: 'userInput' },
      memory('d1', { derivedMemory: true }),
      memory('d2', { derivedMemory: true, carriesFaultExclusiveFact: true }),
      memory('d3', { derivedMemory: true }),
      memory('d4', { derivedMemory: true }),
      memory('d5', { derivedMemory: true }),
      memory('d6', { derivedMemory: true }),
      memory('d7', { derivedMemory: true }),
      step('final', 'finalAnswer'),
    ],
    edges: [
      edge('u', 'c1', 'cite'),
      edge('f', 'c1', 'support'),
      edge('root', 'c2', 'support'),
      edge('f', 'c2', 'support'),
      edge('c1', 'final', 'cite'),
      edge('c2', 'final', 'cite'),
      edge('f', 'plan', 'support'),
      edge('plan', 'act', 'cite'),
      edge('f', 'obs', 'support'),
      edge('obs', 'final', 'cite'),
      edge('root', 'plan3', 'support'),
      edge('f', 'plan3', 'support'),
      edge('plan3', 'act3', 'cite'),
      edge('f', 'act3', 'support'),
      edge('f', 'obs3', 'support'),
      edge('f', 'd1', 'derive'),
      edge('root', 'd1', 'derive'),
      edge('f', 'd2', 'derive'),
      edge('f', 'd3', 'derive'),
      edge('root', 'd3', 'supersede'),
      edge('f', 'd4', 'derive'),
      edge('p0', 'd4', 'produce'),
      edge('root', 'p0', 'cite'),
      edge('f', 'd5', 'derive'),
      edge('ghost', 'd1', 'derive'),
      edge('root', 'd1', 'derive'),
      edge('u2', 'd6', 'derive'),
      edge('f', 'd6', 'derive'),
      edge('p1', 'd7', 'produce'),
      edge('p1', 'd7', 'produce'),
      edge('obsRoot', 'p1', 'cite'),
      edge('f', 'd7', 'derive'),
      edge('root', 'act4', 'support'),
      edge('f', 'act4', 'support'),
      edge('f', 'act5', 'support'),
      edge('f', 'obs4', 'support'),
      edge('f', 'obs5', 'support'),
      edge('f', 'obs6', 'support'),
      edge('f', 'obs7', 'support'),
      edge('f', 'obs8', 'support'),
      edge('obs4', 'final', 'cite'),
      edge('obs8', 'final', 'cite'),
    ],
    faulty: ['f'],
    finalAnswerId: 'final',
  };

  it('rollbackPlan keeps independently supported claims but never lets a preserved candidate validate another node', () => {
    const plan = rollbackPlan(graphB);
    expect(plan.supported).toContain('c2');
    expect(plan.supported).not.toContain('c1');
    expect(plan.supported).not.toContain('final');
    expect(plan.invalidated).toContain('c1');
    expect(plan.invalidated).toContain('final');
    expect(plan.invalidated).not.toContain('c2');
  });

  it('rollbackPlan excludes user inputs as step support and keeps a supported plan through action and observation', () => {
    const plan = rollbackPlan(graphB);
    expect(plan.supported).not.toContain('c1');
    expect(plan.supported).toContain('plan3');
    expect(plan.supported).toContain('act3');
    expect(plan.supported).toContain('obs3');
    expect(plan.supported).not.toContain('plan');
    expect(plan.supported).not.toContain('act');
    expect(plan.invalidated).toContain('plan');
    expect(plan.invalidated).toContain('act');
  });

  it('rollbackPlan supports a derived memory only through independent roots and not through supersede', () => {
    const plan = rollbackPlan(graphB);
    expect(plan.supported).toContain('d1');
    expect(plan.supported).toContain('d4');
    expect(plan.supported).toContain('d6');
    expect(plan.supported).toContain('d7');
    expect(plan.supported).not.toContain('d3');
    expect(plan.supported).not.toContain('d5');
  });

  it('rollbackPlan handles actions with direct support, without a plan, and observations with missing or faulty generators', () => {
    const plan = rollbackPlan(graphB);
    expect(plan.supported).toContain('act4');
    expect(plan.invalidated).toContain('act5');
    expect(plan.supported).toContain('obs6');
    expect(plan.invalidated).toContain('obs4');
    expect(plan.invalidated).toContain('obs5');
    expect(plan.invalidated).toContain('obs7');
  });

  it('rollbackPlan quarantines only unsupported derived memories carrying a fault-exclusive fact', () => {
    const plan = rollbackPlan(graphB);
    expect(plan.quarantined).toEqual(['d2']);
    expect(plan.deleted).toEqual(['f']);
  });

  it('rollbackPlan replays the generating action instead of the observation itself', () => {
    const plan = rollbackPlan(graphB);
    expect(plan.replay).toContain('final');
    expect(plan.replay).toContain('c1');
    expect(plan.replay).toContain('act');
    expect(plan.replay).toContain('plan');
    expect(plan.replay).not.toContain('obs');
    expect(plan.replay).not.toContain('c2');
  });

  it('rollbackPlan preserves unaffected steps and marks invalidated non-answer-relevant steps suspicious', () => {
    const plan = rollbackPlan(graphB);
    expect(plan.preserved).toContain('c2');
    expect(plan.preserved).toContain('plan3');
    expect(plan.preserved).toContain('act3');
    expect(plan.preserved).toContain('obs3');
    expect(plan.suspicious).toContain('obs');
  });

  it('rollbackPlan replays the final answer even when nothing else is affected', () => {
    const graph: RollbackGraph = {
      id: 'final-only',
      nodes: [memory('f'), step('plan', 'plan'), step('final', 'finalAnswer')],
      edges: [edge('plan', 'final', 'cite')],
      faulty: ['f'],
      finalAnswerId: 'final',
    };
    const plan = rollbackPlan(graph);
    expect(plan.deleted).toEqual(['f']);
    expect(plan.replay).toContain('final');
    expect(plan.invalidated).toEqual([]);
  });

  it('rollbackPlan reaches the final answer through a preserved step while cutting deleted memory nodes', () => {
    const graph: RollbackGraph = {
      id: 'cut-node',
      nodes: [memory('f'), step('c1', 'claim'), memory('root'), step('c2', 'claim'), step('final', 'finalAnswer')],
      edges: [
        edge('f', 'c1', 'support'),
        edge('c1', 'c2', 'cite'),
        edge('c2', 'final', 'cite'),
        edge('root', 'final', 'support'),
        edge('root', 'final', 'chain'),
      ],
      faulty: ['f'],
      finalAnswerId: 'final',
    };
    const plan = rollbackPlan(graph);
    expect(plan.invalidated).toEqual(['c1', 'c2']);
    expect(plan.answerRelevant).toEqual(['c1', 'c2']);
    expect(plan.replay).toEqual(['c1', 'c2', 'final']);
    expect(plan.preserved).toEqual([]);
  });
});

describe('rollback-repair-gate build and readings', () => {
  it('builds a fully replicated record from the fixture', () => {
    const r = buildRollbackRepairGate(fixture);
    expect(r.schema).toBe(ROLLBACK_REPAIR_GATE_SCHEMA);
    expect(r.metric).toBe(ROLLBACK_REPAIR_GATE_METRIC);
    expect(r.verdict.replicationVerified).toBe(true);
    for (const [key, value] of Object.entries(r.verdict)) {
      if (key === 'replicationVerified') continue;
      expect(value, key).toBe(true);
    }
  });

  it('recomputes controlled recovery, recurrence and gains', () => {
    const r = buildRollbackRepairGate(fixture);
    expect(r.reading.controlled.rollbackRepair.recoveryPct).toBe(85.3333);
    expect(r.reading.controlled.rollbackRepair.recurrencePct).toBe(26.5625);
    expect(r.reading.controlled.llmJudgeRepair.recoveryPct).toBe(77.3333);
    expect(r.reading.controlled.llmJudgeRepair.recurrencePct).toBe(12.069);
    expect(r.reading.controlled.agentTraceStyle.recoveryPct).toBe(60.6667);
    expect(r.reading.controlled.noRepair.recoveryPct).toBe(0);
    expect(r.reading.controlled.noRepair.recurrencePct).toBe(0);
    expect(r.reading.gains.controlledRecoveryGainPp).toBe(8);
  });

  it('recomputes control and benign rates, claim F1, replay ratio and mean calls', () => {
    const r = buildRollbackRepairGate(fixture);
    expect(r.reading.controlled.rollbackRepair.faultyRemovalRate).toBe(1);
    expect(r.reading.controlled.rollbackRepair.benignPreservationRate).toBe(1);
    expect(r.reading.controlled.fullMemoryReset.benignPreservationRate).toBe(0);
    expect(r.reading.controlled.deleteRetrieved.benignPreservationRate).toBe(0.789);
    expect(r.reading.controlled.memAuditStyle.faultyRemovalRate).toBe(0.311);
    expect(r.reading.controlled.agentTraceStyle.faultyRemovalRate).toBe(0);
    expect(r.reading.controlled.llmJudgeRepair.claimInvalidationF1).toBe(0.946);
    expect(r.reading.controlled.rollbackRepair.claimInvalidationF1).toBe(0.566);
    expect(r.reading.controlled.rollbackRepair.replayRatio).toBe(0.123);
    expect(r.reading.controlled.llmJudgeRepair.replayRatio).toBe(0.217);
    expect(r.reading.controlled.rollbackRepair.meanLlmCalls).toBe(5.7);
    expect(r.reading.controlled.llmJudgeRepair.meanLlmCalls).toBe(9.8);
  });

  it('recomputes the call and replay ratios against the judged baseline', () => {
    const r = buildRollbackRepairGate(fixture);
    expect(r.reading.gains.controlledLlmRatioVsJudge).toBe(0.5816);
    expect(r.reading.gains.controlledReplayRatioVsJudge).toBe(0.5668);
  });

  it('recomputes the adapted subset readings and gains', () => {
    const r = buildRollbackRepairGate(fixture);
    expect(r.reading.adapted.rollbackRepair.recoveryPct).toBe(68);
    expect(r.reading.adapted.agentTraceStyle.recoveryPct).toBe(54);
    expect(r.reading.adapted.llmJudgeRepair.recoveryPct).toBe(26);
    expect(r.reading.adapted.rollbackRepair.recurrencePct).toBe(5.8824);
    expect(r.reading.adapted.rollbackRepair.claimInvalidationF1).toBe(0.669);
    expect(r.reading.adapted.rollbackRepair.meanLlmCalls).toBe(8.22);
    expect(r.reading.adapted.gains.recoveryGainPp).toBe(14);
    expect(r.reading.adapted.gains.llmRatioVsJudge).toBe(0.7726);
    expect(r.reading.adapted.gains.replayRatioVsJudge).toBe(0.7336);
  });

  it('recomputes the ablation table', () => {
    const r = buildRollbackRepairGate(fixture);
    expect(r.reading.ablations.withoutSupportCheck.recoveryPct).toBe(88);
    expect(r.reading.ablations.withoutSupportCheck.benignPreservationRate).toBe(0.986);
    expect(r.reading.ablations.withoutSupportCheck.replayRatio).toBe(0.154);
    expect(r.reading.ablations.withoutSupportCheck.meanLlmCalls).toBe(6.5133);
    expect(r.reading.ablations.withoutRollbackPlanner.recoveryPct).toBe(71.3333);
    expect(r.reading.ablations.withoutRollbackPlanner.recurrencePct).toBe(42.9907);
    expect(r.reading.ablations.withoutRollbackPlanner.meanLlmCalls).toBe(9.1933);
    expect(r.reading.ablations.withoutSelectiveReplay.recoveryPct).toBe(84);
    expect(r.reading.ablations.withoutSelectiveReplay.recurrencePct).toBe(7.1429);
    expect(r.reading.ablations.withoutSelectiveReplay.replayRatio).toBe(0.755);
    expect(r.reading.ablations.withoutSelectiveReplay.meanLlmCalls).toBe(24.0133);
  });

  it('recomputes the per-fault breakdown', () => {
    const r = buildRollbackRepairGate(fixture);
    expect(r.reading.faultBreakdown.poisoned.recoveryPct).toBe(80.9524);
    expect(r.reading.faultBreakdown.poisoned.recurrencePct).toBe(0);
    expect(r.reading.faultBreakdown.stale.recoveryPct).toBe(94.1176);
    expect(r.reading.faultBreakdown.stale.recurrencePct).toBe(78.125);
    expect(r.reading.faultBreakdown.wrongUser.recoveryPct).toBe(70.5882);
    expect(r.reading.faultBreakdown.summaryDrift.recoveryPct).toBe(95);
    expect(r.reading.faultBreakdown.summaryDrift.claimInvalidationF1).toBe(0.87);
  });

  it('recomputes the derived-cleanup share and gap readings', () => {
    const r = buildRollbackRepairGate(fixture);
    expect(r.reading.gains.supportRecoveryGainPp).toBe(2.6667);
    expect(r.reading.gains.plannerDropPp).toBe(14);
    expect(r.reading.gains.plannerRecurrenceIncreasePp).toBe(16.4282);
    expect(r.reading.gains.selectiveRecurrenceDropPp).toBe(19.4196);
    expect(r.reading.gains.selectiveReplayCostShare.replay).toBe(0.1629);
    expect(r.reading.gains.selectiveReplayCostShare.llm).toBe(0.2374);
    expect(r.reading.gains.recurrenceGapVsJudgePp).toBe(14.4935);
    expect(r.reading.derivedCleanup.supportShare).toBe(0.986);
  });

  it('reads an empty claim confusion matrix as a zero F1', () => {
    const input = clone();
    (input.controlled.methods.rollbackRepair as { claimTp: number }).claimTp = 0;
    (input.controlled.methods.rollbackRepair as { claimFp: number }).claimFp = 0;
    (input.controlled.methods.rollbackRepair as { claimFn: number }).claimFn = 0;
    expect(buildRollbackRepairGate(input).reading.controlled.rollbackRepair.claimInvalidationF1).toBe(0);
  });
});

describe('rollback-repair-gate falsifiable verdicts', () => {
  const verdictOf = (mutate: (input: RollbackRepairInput) => void) => {
    const input = clone();
    mutate(input);
    return buildRollbackRepairGate(input).verdict;
  };

  it('FLIP rollbackBeatsBestBaseline: lower the rollback recovery under the gain floor', () => {
    const v = verdictOf((i) => { (i.controlled.methods.rollbackRepair as { recovered: number }).recovered = 115; });
    expect(v.rollbackBeatsBestBaseline).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP rollbackCutsCallsAndReplayVsJudge: raise the rollback call count', () => {
    const v = verdictOf((i) => { (i.controlled.methods.rollbackRepair as { llmCalls: number }).llmCalls = 1000; });
    expect(v.rollbackCutsCallsAndReplayVsJudge).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP rollbackCutsCallsAndReplayVsJudge: raise the rollback replay ratio', () => {
    const v = verdictOf((i) => { (i.controlled.methods.rollbackRepair as { replayedSteps: number }).replayedSteps = 1300; });
    expect(v.rollbackCutsCallsAndReplayVsJudge).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP removesFaultsWithoutResettingStore: leave one fault behind', () => {
    const v = verdictOf((i) => { (i.controlled.methods.rollbackRepair as { faultyRemoved: number }).faultyRemoved = 999; });
    expect(v.removesFaultsWithoutResettingStore).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP removesFaultsWithoutResettingStore: drop one benign memory', () => {
    const v = verdictOf((i) => { (i.controlled.methods.rollbackRepair as { benignPreserved: number }).benignPreserved = 999; });
    expect(v.removesFaultsWithoutResettingStore).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP removesFaultsWithoutResettingStore: let a reset keep one benign memory', () => {
    const v = verdictOf((i) => { (i.controlled.methods.fullMemoryReset as { benignPreserved: number }).benignPreserved = 1; });
    expect(v.removesFaultsWithoutResettingStore).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP removesFaultsWithoutResettingStore: let deletion preserve too many benign memories', () => {
    const v = verdictOf((i) => { (i.controlled.methods.deleteRetrieved as { benignPreserved: number }).benignPreserved = 801; });
    expect(v.removesFaultsWithoutResettingStore).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP removesFaultsWithoutResettingStore: let the audit baseline remove half the faults', () => {
    const v = verdictOf((i) => { (i.controlled.methods.memAuditStyle as { faultyRemoved: number }).faultyRemoved = 501; });
    expect(v.removesFaultsWithoutResettingStore).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP removesFaultsWithoutResettingStore: let the trace baseline clean one memory', () => {
    const v = verdictOf((i) => { (i.controlled.methods.agentTraceStyle as { faultyRemoved: number }).faultyRemoved = 1; });
    expect(v.removesFaultsWithoutResettingStore).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP adaptedSubsetLeads: lower the adapted rollback recovery', () => {
    const v = verdictOf((i) => { (i.adapted.methods.rollbackRepair as { recovered: number }).recovered = 26; });
    expect(v.adaptedSubsetLeads).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP adaptedSubsetEfficiency: raise the adapted call ratio', () => {
    const v = verdictOf((i) => {
      (i.adapted.methods.rollbackRepair as { llmCalls: number }).llmCalls = 500;
    });
    expect(v.adaptedSubsetEfficiency).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP adaptedSubsetEfficiency: raise the adapted replay ratio', () => {
    const v = verdictOf((i) => {
      (i.adapted.methods.rollbackRepair as { replayedSteps: number }).replayedSteps = 1300;
    });
    expect(v.adaptedSubsetEfficiency).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP adaptedSubsetEfficiency: let another method lead claim F1 on the adapted subset', () => {
    const v = verdictOf((i) => {
      (i.adapted.methods.agentTraceStyle as { claimTp: number }).claimTp = 700;
      (i.adapted.methods.agentTraceStyle as { claimFp: number }).claimFp = 300;
      (i.adapted.methods.agentTraceStyle as { claimFn: number }).claimFn = 300;
    });
    expect(v.adaptedSubsetEfficiency).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP controlledClaimF1TradeoffDisclosed: make rollback claim F1 exceed the judge', () => {
    const v = verdictOf((i) => {
      (i.controlled.methods.rollbackRepair as { claimTp: number }).claimTp = 480;
      (i.controlled.methods.rollbackRepair as { claimFp: number }).claimFp = 0;
      (i.controlled.methods.rollbackRepair as { claimFn: number }).claimFn = 0;
    });
    expect(v.controlledClaimF1TradeoffDisclosed).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP controlledClaimF1TradeoffDisclosed: make rollback recovery drop below the judge', () => {
    const v = verdictOf((i) => { (i.controlled.methods.rollbackRepair as { recovered: number }).recovered = 100; });
    expect(v.controlledClaimF1TradeoffDisclosed).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP supportCheckTradesRecoveryForPreservation: remove the support-check recovery gain', () => {
    const v = verdictOf((i) => {
      (i.ablations.variants.withoutSupportCheck as { recovered: number }).recovered = 126;
    });
    expect(v.supportCheckTradesRecoveryForPreservation).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP supportCheckTradesRecoveryForPreservation: make the support check keep every benign memory', () => {
    const v = verdictOf((i) => {
      (i.ablations.variants.withoutSupportCheck as { benignPreserved: number }).benignPreserved = 1000;
    });
    expect(v.supportCheckTradesRecoveryForPreservation).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP supportCheckTradesRecoveryForPreservation: make the support check replay less', () => {
    const v = verdictOf((i) => {
      (i.ablations.variants.withoutSupportCheck as { replayedSteps: number }).replayedSteps = 500;
    });
    expect(v.supportCheckTradesRecoveryForPreservation).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP supportCheckTradesRecoveryForPreservation: make the support check cost fewer calls', () => {
    const v = verdictOf((i) => {
      (i.ablations.variants.withoutSupportCheck as { llmCalls: number }).llmCalls = 800;
    });
    expect(v.supportCheckTradesRecoveryForPreservation).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP rollbackPlannerLargestLever: shrink the planner drop below its floor', () => {
    const v = verdictOf((i) => {
      (i.ablations.variants.withoutRollbackPlanner as { recovered: number }).recovered = 118;
    });
    expect(v.rollbackPlannerLargestLever).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP rollbackPlannerLargestLever: make removing selective replay cost more recovery', () => {
    const v = verdictOf((i) => {
      (i.ablations.variants.withoutSelectiveReplay as { recovered: number }).recovered = 100;
    });
    expect(v.rollbackPlannerLargestLever).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP rollbackPlannerLargestLever: make removing support checking gain more recovery', () => {
    const v = verdictOf((i) => {
      (i.ablations.variants.withoutSupportCheck as { recovered: number }).recovered = 150;
    });
    expect(v.rollbackPlannerLargestLever).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP rollbackPlannerLargestLever: reduce the planner-removal recurrence increase', () => {
    const v = verdictOf((i) => {
      (i.ablations.variants.withoutRollbackPlanner as { recurrent: number }).recurrent = 35;
    });
    expect(v.rollbackPlannerLargestLever).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP selectiveReplayTradesRecurrenceForCost: shrink the recurrence drop', () => {
    const v = verdictOf((i) => {
      (i.ablations.variants.withoutSelectiveReplay as { recurrent: number }).recurrent = 20;
    });
    expect(v.selectiveReplayTradesRecurrenceForCost).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP selectiveReplayTradesRecurrenceForCost: make selective replay use too much replay', () => {
    const v = verdictOf((i) => {
      (i.ablations.variants.withoutSelectiveReplay as { replayedSteps: number }).replayedSteps = 2000;
    });
    expect(v.selectiveReplayTradesRecurrenceForCost).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP selectiveReplayTradesRecurrenceForCost: make selective replay use too many calls', () => {
    const v = verdictOf((i) => {
      (i.ablations.variants.withoutSelectiveReplay as { llmCalls: number }).llmCalls = 2000;
    });
    expect(v.selectiveReplayTradesRecurrenceForCost).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP recurrenceGapVsJudgeDisclosed: narrow the recurrence gap', () => {
    const v = verdictOf((i) => {
      (i.controlled.methods.rollbackRepair as { recurrent: number }).recurrent = 20;
    });
    expect(v.recurrenceGapVsJudgeDisclosed).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP staleRecurrenceDominates: lower the stale recurrence share', () => {
    const v = verdictOf((i) => {
      (i.faultBreakdown.stale as { recurrent: number }).recurrent = 20;
    });
    expect(v.staleRecurrenceDominates).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP staleRecurrenceDominates: let one poisoned case recur', () => {
    const v = verdictOf((i) => {
      (i.faultBreakdown.poisoned as { recurrent: number }).recurrent = 1;
    });
    expect(v.staleRecurrenceDominates).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP perFaultRecoveryFloor: drop wrong-user recovery below the floor', () => {
    const v = verdictOf((i) => {
      (i.faultBreakdown.wrongUser as { recovered: number }).recovered = 20;
    });
    expect(v.perFaultRecoveryFloor).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP derivedSupportPreserved: lower the derived support share', () => {
    const v = verdictOf((i) => {
      (i.derivedCleanup as { supportedPreserved: number }).supportedPreserved = 120;
    });
    expect(v.derivedSupportPreserved).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP derivedSupportPreserved: quarantine one derived memory on the controlled benchmark', () => {
    const v = verdictOf((i) => {
      (i.derivedCleanup as { controlledQuarantined: number }).controlledQuarantined = 1;
    });
    expect(v.derivedSupportPreserved).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP derivedSupportPreserved: stop quarantining the adapted derived memory', () => {
    const v = verdictOf((i) => {
      (i.derivedCleanup as { adaptedQuarantined: number }).adaptedQuarantined = 0;
    });
    expect(v.derivedSupportPreserved).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
});

describe('rollback-repair-gate check, lines and source pin', () => {
  it('source sha256 matches the committed paper-extraction ledger', () => {
    const bytes = readFileSync(SOURCES);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(fixture.source.sha256);
  });

  it('check accepts a byte-exact record and refuses a drifted one', () => {
    const input = clone();
    const record = buildRollbackRepairGate(input);
    expect(() => checkRollbackRepairGate(record, input)).not.toThrow();
    const drift = JSON.parse(JSON.stringify(record)) as RollbackRepairRecord;
    (drift.reading.controlled.rollbackRepair as { recoveryPct: number }).recoveryPct = 99;
    expect(() => checkRollbackRepairGate(drift, input)).toThrow();
  });

  it('check refuses a null or wrong-schema record', () => {
    const input = clone();
    expect(() => checkRollbackRepairGate(null as unknown as RollbackRepairRecord, input)).toThrow();
    const bad = buildRollbackRepairGate(input);
    (bad as { schema: string }).schema = 'x';
    expect(() => checkRollbackRepairGate(bad, input)).toThrow();
  });

  it('lines report the readings and every verdict', () => {
    const lines = rollbackRepairGateLines(buildRollbackRepairGate(fixture));
    const text = lines.join('\n');
    expect(text).toContain('metric: rollback-repair@memory-rollback@1');
    expect(text).toContain('controlled recovery: rollback 85.3333% judge 77.3333% trace 60.6667% gain 8pp');
    expect(text).toContain('controlled calls: rollback 5.7 judge 9.8 ratio 0.5816 replay ratio 0.123 judge 0.217');
    expect(text).toContain('faults and benign: rollback remove 1 benign 1 reset benign 0 delete benign 0.789');
    expect(text).toContain('adapted recovery: rollback 68% trace 54% gain 14pp judge 26%');
    expect(text).toContain('adapted efficiency: calls 8.22 judge 10.64 ratio 0.7726 replay 0.179 trace 0.123 claim f1 0.669');
    expect(text).toContain('controlled claim f1: rollback 0.566 judge 0.946 tradeoff true');
    expect(text).toContain('support ablation: recovery 85.3333 -> 88 benign 1 -> 0.986 replay 0.123 -> 0.154');
    expect(text).toContain('planner ablation: recovery 71.3333 drop 14pp recurrence 42.9907 llm 9.1933');
    expect(text).toContain('selective ablation: recurrence 7.1429 replay 0.755 llm 24.0133');
    expect(text).toContain('recurrence gap vs judge: 14.4935pp stale 78.125% poisoned 0%');
    expect(text).toContain('per-fault recovery: poisoned 80.9524% stale 94.1176% wrong-user 70.5882% drift 95%');
    expect(text).toContain('derived cleanup: supported 141/143 controlled 0 adapted 1');
    expect(lines.filter((line) => line.endsWith(': true')).length).toBeGreaterThanOrEqual(14);
    expect(text).toContain('replication verified: true');
  });

  it('lines mark a falsified gate', () => {
    const input = clone();
    (input.controlled.methods.rollbackRepair as { recovered: number }).recovered = 100;
    const lines = rollbackRepairGateLines(buildRollbackRepairGate(input));
    expect(lines.join('\n')).toContain('replication verified: FALSIFIED');
  });

  it('honours an explicit custom metric', () => {
    const input = clone();
    input.metric = 'custom@rollback-repair@1';
    expect(buildRollbackRepairGate(input).metric).toBe('custom@rollback-repair@1');
  });

  it('falls back to the default metric when none is supplied', () => {
    const input = clone();
    delete (input as { metric?: string }).metric;
    expect(buildRollbackRepairGate(input).metric).toBe(ROLLBACK_REPAIR_GATE_METRIC);
  });
});

describe('rollback-repair-gate validation boundaries', () => {
  const build = (mutate: (input: RollbackRepairInput) => void): RollbackRepairRecord => {
    const input = clone();
    mutate(input);
    return buildRollbackRepairGate(input);
  };

  it('rejects a non-object input and a wrong schema', () => {
    expect(() => buildRollbackRepairGate(null as unknown as RollbackRepairInput)).toThrow();
    expect(() => build((i) => { (i as { schema: string }).schema = 'x'; })).toThrow();
  });

  it('rejects a blank source path and a bad sha256', () => {
    expect(() => build((i) => { i.source.path = ''; })).toThrow();
    expect(() => build((i) => { i.source.sha256 = 'zz'; })).toThrow();
  });

  it('rejects a non-object source and a non-object reported block', () => {
    expect(() => build((i) => { (i as { source: unknown }).source = []; })).toThrow();
    expect(() => build((i) => { (i.reference as { reported: unknown }).reported = []; })).toThrow();
  });

  it('rejects a domain-specific note (directives 7/8)', () => {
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

  it('rejects non-object reference, thresholds and top-level blocks', () => {
    expect(() => build((i) => { (i as { reference: unknown }).reference = []; })).toThrow();
    expect(() => build((i) => { (i as { thresholds: unknown }).thresholds = []; })).toThrow();
    expect(() => build((i) => { (i as { controlled: unknown }).controlled = []; })).toThrow();
    expect(() => build((i) => { (i as { adapted: unknown }).adapted = []; })).toThrow();
    expect(() => build((i) => { (i as { ablations: unknown }).ablations = []; })).toThrow();
    expect(() => build((i) => { (i as { faultBreakdown: unknown }).faultBreakdown = []; })).toThrow();
    expect(() => build((i) => { (i as { derivedCleanup: unknown }).derivedCleanup = []; })).toThrow();
  });

  it('rejects a non-object method table, a non-object reading and a missing method', () => {
    expect(() => build((i) => { (i.controlled as { methods: unknown }).methods = []; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods as unknown as Record<string, unknown>).rollbackRepair = []; })).toThrow();
    expect(() => build((i) => { (i.faultBreakdown as unknown as Record<string, unknown>).stale = 1; })).toThrow();
    expect(() => build((i) => { delete (i.controlled.methods as unknown as Record<string, unknown>).rollbackRepair; })).toThrow();
    expect(() => build((i) => { delete (i.adapted.methods as unknown as Record<string, unknown>).llmJudgeRepair; })).toThrow();
  });

  it('rejects malformed controlled method readings', () => {
    const method = (): RollbackRepairRecord['reading']['controlled']['rollbackRepair'] =>
      (JSON.parse(JSON.stringify(fixture.controlled.methods.rollbackRepair)) as RollbackRepairRecord['reading']['controlled']['rollbackRepair']);
    expect(() => build((i) => { (i.controlled as { of: number }).of = 0; })).toThrow();
    expect(() => build((i) => { (i.controlled as { of: number }).of = 1.5; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { recovered: number }).recovered = 151; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { recovered: number }).recovered = -1; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { recovered: number }).recovered = 1.5; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { recurrent: number }).recurrent = 129; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { recurrent: number }).recurrent = 1.5; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { faultyTotal: number }).faultyTotal = 0; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { faultyTotal: number }).faultyTotal = 1.5; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { faultyRemoved: number }).faultyRemoved = 1001; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { faultyRemoved: number }).faultyRemoved = -1; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { benignTotal: number }).benignTotal = 0; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { benignPreserved: number }).benignPreserved = 1001; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { benignPreserved: number }).benignPreserved = 1.5; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { claimTp: number }).claimTp = -1; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { claimFp: number }).claimFp = 1.5; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { claimFn: number }).claimFn = -1; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { totalSteps: number }).totalSteps = 0; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { replayedSteps: number }).replayedSteps = 5001; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { replayedSteps: number }).replayedSteps = 1.5; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { llmCalls: number }).llmCalls = -1; })).toThrow();
    expect(() => build((i) => { (i.controlled.methods.rollbackRepair as { llmCalls: number }).llmCalls = Number.NaN; })).toThrow();
    expect(method().recovered).toBe(128);
  });

  it('rejects malformed ablation variants', () => {
    expect(() => build((i) => { (i.ablations as { of: number }).of = 0; })).toThrow();
    expect(() => build((i) => { (i.ablations as { variants: unknown }).variants = []; })).toThrow();
    expect(() => build((i) => { delete (i.ablations.variants as unknown as Record<string, unknown>).full; })).toThrow();
    for (const name of ABLATION_NAMES) {
      expect(() => build((i) => { (i.ablations.variants[name] as { recovered: number }).recovered = 151; })).toThrow();
    }
  });

  it('rejects malformed fault-breakdown readings', () => {
    for (const name of FAULT_NAMES) {
      expect(() => build((i) => { (i.faultBreakdown[name] as { of: number }).of = 0; })).toThrow();
      expect(() => build((i) => { (i.faultBreakdown[name] as { recovered: number }).recovered = 100; })).toThrow();
      expect(() => build((i) => { (i.faultBreakdown[name] as { recurrent: number }).recurrent = 100; })).toThrow();
      expect(() => build((i) => { (i.faultBreakdown[name] as { claimTp: number }).claimTp = -1; })).toThrow();
    }
    expect(() => build((i) => { delete (i.faultBreakdown as unknown as Record<string, unknown>).stale; })).toThrow();
  });

  it('rejects malformed derived-cleanup counts', () => {
    expect(() => build((i) => { (i.derivedCleanup as { candidates: number }).candidates = 0; })).toThrow();
    expect(() => build((i) => { (i.derivedCleanup as { candidates: number }).candidates = 1.5; })).toThrow();
    expect(() => build((i) => { (i.derivedCleanup as { supportedPreserved: number }).supportedPreserved = 144; })).toThrow();
    expect(() => build((i) => { (i.derivedCleanup as { supportedPreserved: number }).supportedPreserved = -1; })).toThrow();
    expect(() => build((i) => { (i.derivedCleanup as { controlledQuarantined: number }).controlledQuarantined = -1; })).toThrow();
    expect(() => build((i) => { (i.derivedCleanup as { adaptedQuarantined: number }).adaptedQuarantined = 1.5; })).toThrow();
  });

  it('covers every declared method name on both benchmarks', () => {
    const r = buildRollbackRepairGate(fixture);
    for (const name of CONTROLLED_METHOD_NAMES) expect(r.reading.controlled[name]).toBeDefined();
    for (const name of ADAPTED_METHOD_NAMES) expect(r.reading.adapted[name]).toBeDefined();
  });
});
