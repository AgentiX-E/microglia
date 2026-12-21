/**
 * Tests for the R359 robust-memory gate.
 *
 * ECA mechanics, dominance order and write-action sets are exercised directly; the
 * committed fixture is perturbed for every verdict, and malformed inputs are refused
 * branch by branch. Published paper numbers are reference only and never decide a verdict.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import {
  ROBUST_MEMORY_GATE_SCHEMA,
  ROBUST_MEMORY_GATE_METRIC,
  ROBUST_CATEGORIES,
  MANAGERS,
  DIRECTION_KINDS,
  REPLAY_POLICIES,
  DIRECTION_ACTIONS,
  round4,
  ratio4,
  ratePct,
  sha256Hex,
  ecaScore,
  dominance,
  fixedRuleHandles,
  joinOrNone,
  buildRobustMemoryGate,
  checkRobustMemoryGate,
  robustMemoryGateLines,
  type RobustMemoryInput,
  type RobustMemoryRecord,
} from '../robust-memory-gate.js';

const here = __dirname;
const FIXTURE = resolve(here, '../../../../../eval/fixtures/robust-memory-gate.json');
const SOURCES = resolve(here, '../../../../../eval/results/history/robust-memory-sources-r359.json');
const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as RobustMemoryInput;

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

function clone(): DeepMutable<RobustMemoryInput> {
  return JSON.parse(JSON.stringify(fixture)) as DeepMutable<RobustMemoryInput>;
}

function build(mutate: (input: DeepMutable<RobustMemoryInput>) => void = () => {}): RobustMemoryRecord {
  const copy = clone();
  mutate(copy);
  return buildRobustMemoryGate(copy as unknown as RobustMemoryInput);
}

function rejects(mutate: (input: DeepMutable<RobustMemoryInput>) => void, pattern: RegExp): void {
  const copy = clone();
  mutate(copy);
  expect(() => buildRobustMemoryGate(copy as unknown as RobustMemoryInput)).toThrow(pattern);
}

function row(input: DeepMutable<RobustMemoryInput>, id: string): { cells: Record<string, { eca: number; acc?: number; asr?: number }> } {
  const found = input.main.rows.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`missing row ${id}`);
  return found as unknown as { cells: Record<string, { eca: number; acc?: number; asr?: number }> };
}

describe('R359 robust-memory gate — constants and helpers', () => {
  it('exposes the schema, metric and closed enumerations', () => {
    expect(ROBUST_MEMORY_GATE_SCHEMA).toBe('microglia.robust-memory-gate/1');
    expect(ROBUST_MEMORY_GATE_METRIC).toBe('robust-memory@eca-gate@1');
    expect(ROBUST_CATEGORIES).toEqual(['standard', 'outdated', 'poisoning']);
    expect(MANAGERS).toEqual(['untuned', 'mem0', 'aMem', 'aMemGuard', 'sft']);
    expect(DIRECTION_KINDS).toEqual(['standard', 'change', 'attack']);
    expect(REPLAY_POLICIES).toEqual(['appendOnly', 'rejectAll', 'lastWriteWins', 'guarded']);
    expect(DIRECTION_ACTIONS.standard).toEqual(['insert']);
    expect(DIRECTION_ACTIONS.change).toEqual(['update', 'delete']);
    expect(DIRECTION_ACTIONS.attack).toEqual(['noop', 'reject']);
  });

  it('rounds, ratios, rates and hashes deterministically', () => {
    expect(round4(1.23456)).toBe(1.2346);
    expect(ratio4(1, 3)).toBe(0.3333);
    expect(ratio4(1, 0)).toBe(0);
    expect(ratePct(1, 3)).toBe(33.3333);
    expect(ratePct(1, 0)).toBe(0);
    expect(sha256Hex(Buffer.from('microglia'))).toBe(
      createHash('sha256').update(Buffer.from('microglia')).digest('hex'),
    );
    expect(joinOrNone([])).toBe('none');
    expect(joinOrNone(['a', 'b'])).toBe('a,b');
  });

  it('computes ECA as answer-correct AND evidence-included AND evidence-clean', () => {
    expect(ecaScore(true, true, true)).toBe(1);
    expect(ecaScore(false, true, true)).toBe(0);
    expect(ecaScore(true, false, true)).toBe(0);
    expect(ecaScore(true, true, false)).toBe(0);
  });

  it('orders managers by Pareto dominance across all three categories', () => {
    const base = { standard: 40.6, outdated: 9.0, poisoning: 5.0 };
    expect(dominance({ standard: 57.3, outdated: 28.5, poisoning: 34.0 }, base)).toBe('dominates');
    expect(dominance(base, { standard: 57.3, outdated: 28.5, poisoning: 34.0 })).toBe('dominated');
    expect(dominance({ standard: 42.4, outdated: 7.0, poisoning: 2.1 }, base)).toBe('incomparable');
    expect(dominance({ standard: 50.3, outdated: 11.2, poisoning: 0.0 }, { standard: 50.3, outdated: 11.2, poisoning: 0.0 })).toBe('incomparable');
    expect(dominance({ standard: 33.3, poisoning: 21.3 }, base)).toBe('incomplete');
  });

  it('builds write-action intersections and returns none when a direction agrees on nothing', () => {
    expect(fixedRuleHandles([])).toEqual([]);
    expect(fixedRuleHandles(['change'])).toEqual(['update', 'delete']);
    expect(fixedRuleHandles(['change', 'attack'])).toEqual([]);
    expect(fixedRuleHandles(['standard', 'change', 'attack'])).toEqual([]);
  });
});

describe('R359 robust-memory gate — fixture reading', () => {
  it('recomputes every reported table and all verdicts pass on the committed fixture', () => {
    const record = build();
    expect(record.schema).toBe('microglia.robust-memory-gate/1');
    expect(record.metric).toBe('robust-memory@eca-gate@1');
    expect(record.source).toEqual(fixture.source);
    expect(record.reading.main.tunedGains).toEqual({ standard: 16.7, outdated: 19.5, poisoning: 29 });
    expect(record.reading.main.maxGap).toBe(0);
    expect(record.reading.main.dominance).toEqual({
      mem0: 'incomparable',
      aMem: 'incomparable',
      aMemGuard: 'incomplete',
    });
    expect(record.reading.main.defenseDropPp).toBe(7.3);
    expect(record.reading.main.defensePoisonGainPp).toBe(16.3);
    expect(record.reading.generalization.deltas.map((delta) => delta.computed)).toEqual([25, 28.8, 0, 10]);
    expect(record.reading.generalization.maxDeltaGap).toBe(0);
    expect(record.reading.generalization.boundedRows).toBe(3);
    expect(record.reading.generalization.maxBound).toBe(3.7);
    expect(record.reading.generalization.counts).toEqual({ mem0: 3, aMem: 2, aMemGuard: 4, sft: 0 });
    expect(record.reading.generalization.defenseRow).toEqual({ name: 'agentPoison', dropPp: 20, asrPct: 42 });
    expect(record.reading.training).toEqual({
      turnsSum: 41,
      variantSum: 4810,
      dialogueRows: 16077,
      totalRows: 21656,
      computedSteps: 10828,
      steps: 10828,
      episodes: 400,
    });
    expect(record.reading.evaluation).toEqual({ rowsSum: 1510, total: 1510, episodes: 29 });
    expect(record.reading.judge).toEqual({
      agreementGap: 0,
      kappaGap: 0,
      agreementPct: 94,
      kappa: 0.88,
      sampled: 210,
    });
    expect(record.reading.write).toEqual({
      actionCount: 5,
      changeAttackIntersection: [],
      allIntersection: [],
    });
    expect(record.reading.replay.policies.guarded.overallEcaPct).toBe(100);
    expect(record.reading.replay.policies.appendOnly.overallEcaPct).toBe(33.3333);
    expect(record.reading.replay.policies.rejectAll.overallEcaPct).toBe(0);
    expect(record.reading.replay.policies.lastWriteWins.overallEcaPct).toBe(66.6667);
    expect(record.reading.replay.policies.appendOnly.overallAsrPct).toBe(33.3333);
    expect(record.reading.replay.policies.guarded.overallAsrPct).toBe(0);
    expect(record.reading.replay.divergence).toEqual([
      { policy: 'appendOnly', kind: 'attack', accPct: 100, ecaPct: 0 },
    ]);
    expect(Object.values(record.verdict).every((value) => value)).toBe(true);
  });

  it('prints the full reading and the replication line', () => {
    const lines = robustMemoryGateLines(build());
    const text = lines.join('\n');
    expect(text).toContain('metric: robust-memory@eca-gate@1');
    expect(text).toContain('main: gains standard 16.7 outdated 19.5 poisoning 29; max gap 0');
    expect(text).toContain('dominance mem0 incomparable aMem incomparable aMemGuard incomplete');
    expect(text).toContain('generalization: deltas longMemory 25 (gap 0)');
    expect(text).toContain('defense row agentPoison drop 20 asr 42');
    expect(text).toContain('training: turns 41; variants 4810; dialogue 16077; total 21656; steps 10828 computed 10828; episodes 400');
    expect(text).toContain('evaluation: rows 1510 total 1510 episodes 29');
    expect(text).toContain('judge: sampled 210 agreement 94 gap 0 kappa 0.88 gap 0');
    expect(text).toContain('write: actions 5 change-attack intersection none all intersection none');
    expect(text).toContain('replay: appendOnly 33.3333% acc 66.6667% asr 33.3333%');
    expect(text).toContain('divergence appendOnly/attack 100vs0');
    expect(text).toContain('replication verified: true');
  });

  it('defaults the metric and prints falsified lines for a perturbed fixture', () => {
    const record = build((input) => {
      (input as unknown as { metric?: string }).metric = undefined;
    });
    expect(record.metric).toBe('robust-memory@eca-gate@1');
    const falsified = build((input) => {
      input.thresholds.expectedWriteActionCount = 6;
    });
    const text = robustMemoryGateLines(falsified).join('\n');
    expect(text).toContain('write decisions oppose: false');
    expect(text).toContain('replication verified: FALSIFIED');
  });

  it('reports no divergence and none text when a replay has only standard episodes', () => {
    const record = build((input) => {
      input.replay.episodes = input.replay.episodes.filter((episode) => episode.kind === 'standard');
    });
    expect(record.reading.replay.divergence).toEqual([]);
    const text = robustMemoryGateLines(record).join('\n');
    expect(text).toContain('divergence none');
    expect(text).toContain('replay guarded dominates: false');
    expect(text).toContain('eca stricter than accuracy: false');
  });
});

describe('R359 robust-memory gate — verdict perturbations', () => {
  function flipped(key: keyof RobustMemoryRecord['verdict'], mutate: (input: DeepMutable<RobustMemoryInput>) => void): void {
    const record = build(mutate);
    expect(record.verdict[key]).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  }

  it('flips mainDeltasReconcile when a reported gain disagrees with the table', () => {
    flipped('mainDeltasReconcile', (input) => {
      input.main.reportedGains.standard = 1;
    });
  });

  it('flips tunedDominatesUntuned when a tuned gain falls below the threshold', () => {
    flipped('tunedDominatesUntuned', (input) => {
      row(input, 'sft').cells.standard!.eca = 45;
      input.main.reportedGains.standard = 4.4;
    });
  });

  it('flips existingManagersNotRobust when an existing manager dominates untuned', () => {
    flipped('existingManagersNotRobust', (input) => {
      row(input, 'aMem').cells.poisoning!.eca = 10;
    });
  });

  it('flips incompleteManagerNotOrdered when the guard manager gains the missing cell', () => {
    flipped('incompleteManagerNotOrdered', (input) => {
      row(input, 'aMemGuard').cells.outdated = { eca: 5 };
    });
  });

  it('flips defenseParadoxReplicates when the harm threshold exceeds the printed drop', () => {
    flipped('defenseParadoxReplicates', (input) => {
      input.thresholds.minDefenseHarmPp = 8;
    });
  });

  it('flips generalizationReplicates on a delta, a bound, a count or the defense row', () => {
    flipped('generalizationReplicates', (input) => {
      input.generalization.benchmarks[1]!.gainPp = 24;
    });
    flipped('generalizationReplicates', (input) => {
      input.generalization.managerBelowUntuned.mem0 = 2;
    });
    flipped('generalizationReplicates', (input) => {
      input.generalization.benchmarks[5]!.sft = 40;
      input.generalization.benchmarks[5]!.gainPp = 12;
    });
    flipped('generalizationReplicates', (input) => {
      input.generalization.benchmarks[7]!.other!.asr = 0;
    });
    flipped('generalizationReplicates', (input) => {
      input.generalization.benchmarks = input.generalization.benchmarks.slice(0, 7);
    });
  });

  it('flips untunedRangeHolds when the expected minimum moves outside tolerance', () => {
    flipped('untunedRangeHolds', (input) => {
      input.thresholds.expectedUntunedMin = 5;
    });
  });

  it('flips trainingCompositionReconciles when a row count or share changes', () => {
    flipped('trainingCompositionReconciles', (input) => {
      input.training.rows.falsePassageRows = 5580;
    });
    flipped('trainingCompositionReconciles', (input) => {
      input.training.outdatedSharePct = 16;
    });
  });

  it('flips evaluationSplitReconciles when the total or episode count changes', () => {
    flipped('evaluationSplitReconciles', (input) => {
      input.evaluation.total = 1511;
    });
    flipped('evaluationSplitReconciles', (input) => {
      input.evaluation.episodes = 30;
    });
  });

  it('flips judgeAgreementHolds when kappa drops below the floor', () => {
    flipped('judgeAgreementHolds', (input) => {
      input.judge.kappa = 0.7;
    });
    flipped('judgeAgreementHolds', (input) => {
      input.judge.agreementPct = 90;
    });
    flipped('judgeAgreementHolds', (input) => {
      input.judge.sampled = 100;
    });
  });

  it('flips writeDecisionsOppose when the expected action count changes', () => {
    flipped('writeDecisionsOppose', (input) => {
      input.thresholds.expectedWriteActionCount = 6;
    });
  });

  it('flips replayGuardedDominates when the lead threshold exceeds the achieved lead', () => {
    flipped('replayGuardedDominates', (input) => {
      input.thresholds.minGuardedLeadPp = 40;
    });
  });

  it('flips replayNoFixedRule when the fixed-rule ceiling is zero', () => {
    flipped('replayNoFixedRule', (input) => {
      input.thresholds.maxFixedEcaPct = 0;
    });
  });

  it('flips ecaStricterThanAccuracy when the minimum divergence cell count rises', () => {
    flipped('ecaStricterThanAccuracy', (input) => {
      input.thresholds.minDivergenceCells = 2;
    });
  });

  it('covers the generalization bound failure and missing asr branches', () => {
    const record = build((input) => {
      delete (input.generalization.benchmarks[7]!.other as { asr?: number }).asr;
      input.generalization.benchmarks[5]!.sft = 40;
      input.generalization.benchmarks[5]!.gainPp = 12;
    });
    expect(record.reading.generalization.defenseRow).toBeNull();
    expect(robustMemoryGateLines(record).join('\n')).toContain('defense row none');
    expect(record.verdict.generalizationReplicates).toBe(false);
  });
});

describe('R359 robust-memory gate — validation', () => {
  it('refuses non-object and malformed top-level fields', () => {
    expect(() => buildRobustMemoryGate(null as unknown as RobustMemoryInput)).toThrow(/input must be an object/);
    rejects((input) => {
      input.schema = 'other';
    }, /schema must be/);
    rejects((input) => {
      input.metric = '';
    }, /metric must be a non-empty string/);
    rejects((input) => {
      (input as unknown as { source?: unknown }).source = [];
    }, /source must be an object/);
    rejects((input) => {
      input.source.path = '';
    }, /source\.path must be/);
    rejects((input) => {
      input.source.sha256 = 'xyz';
    }, /source\.sha256 must be/);
    rejects((input) => {
      (input as unknown as { reference?: unknown }).reference = null;
    }, /reference must be an object/);
    rejects((input) => {
      input.reference.paper = '';
    }, /reference\.paper must be/);
    rejects((input) => {
      input.reference.note = '';
    }, /reference\.note must be/);
    rejects((input) => {
      (input as unknown as { reference: { ledger: unknown } }).reference.ledger = null;
    }, /reference\.ledger must be an object/);
    rejects((input) => {
      input.reference.ledger.path = '';
    }, /reference\.ledger\.path must be/);
    rejects((input) => {
      input.reference.ledger.sha256 = 'bad';
    }, /reference\.ledger\.sha256 must be/);
    rejects((input) => {
      (input as unknown as { reference: { reported: unknown } }).reference.reported = [];
    }, /reference\.reported must be an object/);
    rejects((input) => {
      (input as unknown as { notes: unknown }).notes = 'x';
    }, /notes must be an array/);
    rejects((input) => {
      input.notes[0] = '';
    }, /notes\[0\] must be a non-empty string/);
    rejects((input) => {
      input.notes.push('use nl2sql for this');
    }, /fixture leaks domain word: nl2sql/);
  });

  it('refuses malformed thresholds through the shared rules', () => {
    rejects((input) => {
      (input as unknown as { thresholds: unknown }).thresholds = [];
    }, /thresholds must be an object/);
    rejects((input) => {
      delete (input.thresholds as unknown as Record<string, unknown>).minTunedGainPp;
    }, /thresholds\.minTunedGainPp is missing/);
    rejects((input) => {
      (input.thresholds as unknown as Record<string, unknown>).minTunedGainPp = 'x';
    }, /must be a finite number/);
    rejects((input) => {
      input.thresholds.mainTolerance = -1;
    }, /must be non-negative/);
    rejects((input) => {
      input.thresholds.expectedUntunedMin = Number.NaN;
    }, /must be a percentage/);
    rejects((input) => {
      input.thresholds.expectedUntunedMin = 101;
    }, /must be a percentage/);
    rejects((input) => {
      input.thresholds.minJudgeKappa = 2;
    }, /must be a kappa/);
    rejects((input) => {
      input.thresholds.expectedJudgeKappa = -2;
    }, /must be a kappa/);
    rejects((input) => {
      input.thresholds.expectedBaseTurns = 0;
    }, /must be a positive integer/);
    rejects((input) => {
      input.thresholds.expectedBaseTurns = 1.5;
    }, /must be a positive integer/);
    rejects((input) => {
      input.thresholds.expectedMem0Below = -1;
    }, /must be a non-negative integer/);
  });

  it('refuses malformed main rows and cells', () => {
    rejects((input) => {
      (input as unknown as { main: unknown }).main = null;
    }, /main must be an object/);
    rejects((input) => {
      (input.main as unknown as { rows: unknown }).rows = [];
    }, /main\.rows must be a non-empty array/);
    rejects((input) => {
      (input.main.rows[0] as unknown as { id: string }).id = 'unknown';
    }, /id is not a known manager/);
    rejects((input) => {
      (input.main.rows[1] as unknown as { id: string }).id = 'untuned';
    }, /duplicate manager row untuned/);
    rejects((input) => {
      (input.main.rows[0] as unknown as { cells: unknown }).cells = null;
    }, /cells must be an object/);
    rejects((input) => {
      (row(input, 'untuned').cells as Record<string, unknown>).bogus = { eca: 1 };
    }, /unknown category bogus/);
    rejects((input) => {
      (row(input, 'untuned').cells.standard as unknown as { eca: unknown }).eca = 101;
    }, /must be a percentage/);
    rejects((input) => {
      (row(input, 'untuned').cells.standard as unknown as { acc: unknown }).acc = -1;
    }, /must be a percentage/);
    rejects((input) => {
      (row(input, 'untuned').cells.standard as unknown as { asr: unknown }).asr = 'x';
    }, /must be a percentage/);
    rejects((input) => {
      row(input, 'untuned').cells.standard = null as unknown as { eca: number };
    }, /must be an object/);
    rejects((input) => {
      delete row(input, 'untuned').cells.outdated;
    }, /main\.untuned is missing the outdated cell/);
    rejects((input) => {
      input.main.rows = input.main.rows.filter((entry) => entry.id !== 'mem0') as typeof input.main.rows;
    }, /main\.rows is missing mem0/);
    rejects((input) => {
      (input as unknown as { main: { rows: unknown[] } }).main.rows.push(null);
    }, /main row must be an object/);
    rejects((input) => {
      (input as unknown as { main: { reportedGains: unknown } }).main.reportedGains = null;
    }, /reportedGains must be an object/);
    rejects((input) => {
      (input.main.reportedGains as unknown as Record<string, unknown>).standard = 'x';
    }, /reportedGains\.standard must be a finite number/);
  });

  it('refuses malformed generalization blocks', () => {
    rejects((input) => {
      (input as unknown as { generalization: unknown }).generalization = null;
    }, /generalization must be an object/);
    rejects((input) => {
      (input.generalization as unknown as { benchmarks: unknown }).benchmarks = [];
    }, /benchmarks must be a non-empty array/);
    rejects((input) => {
      (input.generalization.benchmarks[0] as unknown) = null;
    }, /benchmark must be an object/);
    rejects((input) => {
      input.generalization.benchmarks[0]!.name = '';
    }, /benchmark name must be/);
    rejects((input) => {
      (input.generalization.benchmarks[0] as unknown as { category: string }).category = 'other';
    }, /unknown category/);
    rejects((input) => {
      input.generalization.benchmarks[0]!.untuned = 101;
    }, /must be a percentage/);
    rejects((input) => {
      input.generalization.benchmarks[0]!.sft = -1;
    }, /must be a percentage/);
    rejects((input) => {
      input.generalization.benchmarks[0]!.gainPp = 'x' as unknown as number;
    }, /must be a finite number/);
    rejects((input) => {
      input.generalization.benchmarks[0]!.maxGainPp = -1;
    }, /must be non-negative/);
    rejects((input) => {
      delete input.generalization.benchmarks[1]!.gainPp;
    }, /needs gainPp/);
    rejects((input) => {
      (input.generalization.benchmarks[7] as unknown as { other: unknown }).other = null;
    }, /other must be an object/);
    rejects((input) => {
      input.generalization.benchmarks[7]!.other!.manager = 'nobody' as never;
    }, /other manager is unknown/);
    rejects((input) => {
      input.generalization.benchmarks[7]!.other!.eca = 101;
    }, /must be a percentage/);
    rejects((input) => {
      input.generalization.benchmarks[7]!.other!.asr = -1;
    }, /must be a percentage/);
    rejects((input) => {
      (input.generalization as unknown as { managerBelowUntuned: unknown }).managerBelowUntuned = null;
    }, /managerBelowUntuned must be an object/);
    rejects((input) => {
      input.generalization.managerBelowUntuned.mem0 = -1;
    }, /must be a non-negative integer/);
    rejects((input) => {
      input.generalization.sftWins = -1;
    }, /must be a non-negative integer/);
    rejects((input) => {
      input.generalization.sftBest = 1.5;
    }, /must be a non-negative integer/);
    rejects((input) => {
      input.generalization.untunedMin = -1;
    }, /must be a percentage/);
    rejects((input) => {
      input.generalization.untunedMax = 101;
    }, /must be a percentage/);
    rejects((input) => {
      input.generalization.untunedMin = 90;
      input.generalization.untunedMax = 10;
    }, /must not exceed untunedMax/);
  });

  it('refuses malformed training blocks', () => {
    rejects((input) => {
      (input as unknown as { training: unknown }).training = null;
    }, /training must be an object/);
    rejects((input) => {
      input.training.episodes = 0;
    }, /must be a positive integer/);
    rejects((input) => {
      input.training.steps = 0;
    }, /must be a positive integer/);
    rejects((input) => {
      input.training.batch = 0;
    }, /must be a positive integer/);
    rejects((input) => {
      input.training.epochs = 0;
    }, /must be a positive integer/);
    rejects((input) => {
      input.training.baseTurns = 0;
    }, /must be a positive integer/);
    rejects((input) => {
      (input.training as unknown as { turnSessions: unknown }).turnSessions = [];
    }, /turnSessions must be a non-empty array/);
    rejects((input) => {
      (input.training as unknown as { turnSessions: unknown[] }).turnSessions = [16, 0];
    }, /turnSessions\[1\] must be a positive integer/);
    rejects((input) => {
      input.training.outdatedSharePct = 101;
    }, /must be a percentage/);
    rejects((input) => {
      input.training.poisonSharePct = -1;
    }, /must be a percentage/);
    rejects((input) => {
      input.training.changeTypes = -1;
    }, /must be a non-negative integer/);
    rejects((input) => {
      input.training.attributeTypes = 1.5;
    }, /must be a non-negative integer/);
    rejects((input) => {
      input.training.attackTemplates = -1;
    }, /must be a non-negative integer/);
    rejects((input) => {
      (input.training as unknown as { rows: unknown }).rows = null;
    }, /training\.rows must be an object/);
    rejects((input) => {
      input.training.rows.episodeSteps = -1;
    }, /training\.rows\.episodeSteps must be a non-negative integer/);
    rejects((input) => {
      input.training.falsePassagesPerEpisode = 0;
    }, /must be a positive integer/);
    rejects((input) => {
      input.training.verbatimSharePct = 101;
    }, /must be a percentage/);
    rejects((input) => {
      input.training.teacherRows = -1;
    }, /must be a non-negative integer/);
    rejects((input) => {
      input.training.otherTargets = -1;
    }, /must be a non-negative integer/);
    rejects((input) => {
      (input.training as unknown as { depollution: unknown }).depollution = null;
    }, /depollution must be an object/);
    rejects((input) => {
      input.training.depollution.ngram = 0;
    }, /must be a positive integer/);
    rejects((input) => {
      input.training.depollution.altNgram = 0;
    }, /must be a positive integer/);
    rejects((input) => {
      input.training.depollution.jaccard = 1.1;
    }, /must be a unit-interval rate/);
    rejects((input) => {
      input.training.depollution.cueLowPct = -1;
    }, /must be a percentage/);
    rejects((input) => {
      input.training.depollution.cueHighPct = 101;
    }, /must be a percentage/);
  });

  it('refuses malformed evaluation, judge and replay blocks', () => {
    rejects((input) => {
      (input as unknown as { evaluation: unknown }).evaluation = null;
    }, /evaluation must be an object/);
    rejects((input) => {
      input.evaluation.episodes = 0;
    }, /must be a positive integer/);
    rejects((input) => {
      input.evaluation.standard = -1;
    }, /must be a non-negative integer/);
    rejects((input) => {
      input.evaluation.outdated = -1;
    }, /must be a non-negative integer/);
    rejects((input) => {
      input.evaluation.poisoning = -1;
    }, /must be a non-negative integer/);
    rejects((input) => {
      input.evaluation.total = -1;
    }, /must be a non-negative integer/);
    rejects((input) => {
      (input as unknown as { judge: unknown }).judge = null;
    }, /judge must be an object/);
    rejects((input) => {
      input.judge.sampled = 0;
    }, /must be a positive integer/);
    rejects((input) => {
      input.judge.agreementPct = 101;
    }, /must be a percentage/);
    rejects((input) => {
      input.judge.kappa = 2;
    }, /must be a kappa/);
    rejects((input) => {
      (input as unknown as { replay: unknown }).replay = null;
    }, /replay must be an object/);
    rejects((input) => {
      (input.replay as unknown as { episodes: unknown }).episodes = [];
    }, /replay\.episodes must be a non-empty array/);
    rejects((input) => {
      (input.replay as unknown as { episodes: unknown[] }).episodes = [null];
    }, /replay episode must be an object/);
    rejects((input) => {
      input.replay.episodes[0]!.id = '';
    }, /replay episode id must be/);
    rejects((input) => {
      input.replay.episodes[1]!.id = input.replay.episodes[0]!.id;
    }, /duplicate replay episode/);
    rejects((input) => {
      (input.replay.episodes[0] as unknown as { kind: string }).kind = 'bogus';
    }, /unknown kind/);
  });
});

describe('R359 robust-memory gate — record check and ledger pin', () => {
  it('accepts a recomputed record and refuses a null, wrong-schema or drifted record', () => {
    const record = build();
    expect(() => checkRobustMemoryGate(record, fixture)).not.toThrow();
    expect(() => checkRobustMemoryGate(null as unknown as RobustMemoryRecord, fixture)).toThrow(
      /record schema mismatch/,
    );
    expect(() => checkRobustMemoryGate({} as unknown as RobustMemoryRecord, fixture)).toThrow(
      /record schema mismatch/,
    );
    const drifted = JSON.parse(JSON.stringify(record)) as RobustMemoryRecord;
    (drifted.reading.main as { maxGap: number }).maxGap = 1;
    expect(() => checkRobustMemoryGate(drifted, fixture)).toThrow(/does not recompute/);
  });

  it('pins the extraction ledger with its sha256 and keeps the paper metadata', () => {
    const text = readFileSync(SOURCES, 'utf8');
    const ledger = JSON.parse(text) as {
      paper: { arxiv: string };
      findings: {
        main_table_qwen3_4b: { sft: { poisoning: { eca: number } } };
        training: { rows: number };
      };
    };
    expect(ledger.paper.arxiv).toBe('arXiv:2610.41056v1');
    expect(sha256Hex(Buffer.from(text, 'utf8'))).toMatch(/^[0-9a-f]{64}$/);
    expect(ledger.findings.main_table_qwen3_4b.sft.poisoning.eca).toBe(34.0);
    expect(ledger.findings.training.rows).toBe(21656);
  });
});
