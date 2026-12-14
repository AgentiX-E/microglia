/**
 * The transition: the thirteen commands, what each one writes, and what each one refuses.
 *
 * The first test is the one the plan's exit condition is written against — thirteen commands, twenty-six
 * effects — and it is computed by summing what the commands actually emitted, with the composition
 * spelled out. A total alone would be satisfied by fourteen commands of the wrong shape.
 */
import { describe, expect, it } from 'vitest';
import { MicrogliaError } from '../../protocol/index.js';
import type { Json } from '../../protocol/index.js';
import { transition, type Effect } from '../core.js';
import { EMPTY_STATE, type ControlState } from '../state.js';
import { script, seed } from './script.js';
import type { CommandInput } from '../commands.js';

function run(
  commands: readonly CommandInput[],
  from: ControlState = EMPTY_STATE,
  at = 1_760_000_000_000,
): { state: ControlState; effects: Effect[]; results: Json[] } {
  let state = from;
  const effects: Effect[] = [];
  const results: Json[] = [];
  commands.forEach((command, index) => {
    const applied = transition(state, command, { at: at + index });
    state = applied.state;
    effects.push(...applied.effects);
    results.push(applied.result);
  });
  return { state, effects, results };
}

const seeded = (): ControlState => run(seed).state;

describe('thirteen commands, twenty-six effects', () => {
  it('emits exactly 26 effects, and this is what they are', () => {
    const { effects } = run(script, seeded());
    const counts = new Map<string, number>();
    for (const effect of effects) counts.set(effect.type, (counts.get(effect.type) ?? 0) + 1);
    expect(Object.fromEntries(counts)).toEqual({
      'store.put': 10,
      'store.del': 1,
      event: 13,
      gate: 2,
    });
    expect(effects).toHaveLength(26);
  });

  it('logs one event per command, in order, each carrying both hashes', () => {
    const { effects } = run(script, seeded());
    const events = effects.flatMap((effect) => (effect.type === 'event' ? [effect.event] : []));
    expect(events.map((event) => event.topic)).toEqual([...script.map((command) => command.kind)]);
    expect(events.map((event) => event.seq)).toEqual(events.map((_, index) => index + 3));
    for (const event of events) {
      expect(event.stateHash).toMatch(/^[0-9a-f]{16}$/);
      expect(event.effectHash).toMatch(/^[0-9a-f]{16}$/);
    }
  });

  it('advances the sequence by exactly the number of commands', () => {
    const { state } = run(script, seeded());
    expect(state.seq).toBe(seed.length + script.length);
  });
});

describe('what the script leaves behind', () => {
  const { state, results } = run(script, seeded());

  it('records one of each keyed record', () => {
    expect(Object.keys(state.datasets)).toEqual(['ds_refunds', 'ds_authored', 'ds_traces']);
    expect(Object.keys(state.evaluators)).toEqual(['ev_rubric']);
    expect(Object.keys(state.rules)).toEqual(['rule_1']);
    expect(Object.keys(state.runs)).toEqual(['run_base', 'run_cand']);
    expect(Object.keys(state.prompts)).toEqual(['p_1']);
    expect(Object.keys(state.ablations)).toEqual(['abl_1']);
    expect(Object.keys(state.cycles)).toEqual(['cyc_1']);
    expect(Object.keys(state.rollbacks)).toHaveLength(1);
  });

  it('counts a trace dataset by raw length when it is told not to dedupe', () => {
    const applied = transition(
      EMPTY_STATE,
      {
        kind: 'dataset.fromTraces',
        datasetId: 'ds_raw',
        name: 'raw',
        revision: 'r',
        traceIds: ['t1', 't1', 't2'],
        dedupe: false,
      },
      { at: 1 },
    );
    expect(applied.result).toMatchObject({ caseCount: 3, deduped: false });
  });

  it('counts a trace dataset by distinct traces', () => {
    expect(state.datasets.ds_traces).toMatchObject({ caseCount: 2, source: 'traces' });
    expect(state.datasets.ds_authored).toMatchObject({ caseCount: 6, source: 'authored' });
    expect(results[1]).toMatchObject({ caseCount: 2, deduped: true });
  });

  it('derives a run score from its outcomes rather than accepting one', () => {
    expect(state.runs.run_cand?.score).toBeCloseTo(0.4);
    expect(state.runs.run_base?.score).toBe(1);
  });

  it('reads the candidate as a regression, and the reading survives into the cycle', () => {
    const cycle = state.cycles.cyc_1;
    expect(cycle).toBeDefined();
    expect(cycle?.verdict).toBe('REGRESSION');
    expect(cycle?.delta).toBeCloseTo(-0.6);
    expect(cycle?.cases).toBe(10);
    expect(cycle?.costUsd).toBeCloseTo(0.05);
    expect(cycle?.ci95[1]).toBeLessThan(0);
    expect(cycle?.blockers).toEqual([]);
  });

  it('promotes the prompt, then withdraws it when the rollback is prepared', () => {
    const promoted = run(script.slice(6, 8), seeded()).state;
    expect(promoted.live).toMatchObject({ promptId: 'p_1' });
    expect(state.live).toBeNull();
    expect(state.rollbacks[Object.keys(state.rollbacks)[0] as string]).toMatchObject({
      cycleId: 'cyc_1',
      verdict: 'REGRESSION',
    });
  });

  it('clears rollbackReady once the rollback is prepared, and sets it when the cycle regressed', () => {
    const assessed = run(script.slice(0, 11), seeded()).state;
    expect(assessed.rollbackReady).toBe(true);
    expect(state.rollbackReady).toBe(false);
  });

  it('records the label and the ablation the script asked for', () => {
    const [label] = Object.values(state.labels);
    expect(label).toMatchObject({ target: 'run:run_cand', value: 'regressed', actor: 'lambertyan' });
    expect(state.ablations.abl_1).toMatchObject({ cases: 10, onPasses: 7, offPasses: 5 });
    expect(state.ablations.abl_1?.delta).toBeCloseTo(0.2);
  });

  it('answers the gate question with a decision, not with a second opinion', () => {
    expect(results[12]).toMatchObject({ subject: 'cycle', id: 'cyc_1', verdict: 'REGRESSION', decision: 'withhold' });
  });

  it('raises two gates, both from readings rather than from writes', () => {
    const { effects } = run(script, seeded());
    const gates = effects.flatMap((effect) => (effect.type === 'gate' ? [effect.gate] : []));
    expect(gates.map((gate) => gate.gate)).toEqual(['experiment.compare', 'cycle.assess']);
    expect(gates.map((gate) => gate.verdict)).toEqual(['REGRESSION', 'REGRESSION']);
  });
});

describe('a command re-issued is a no-op; a command contradicted is refused', () => {
  it('leaves the record where it was when the same command arrives twice', () => {
    const once = run([seed[0] as CommandInput]).state;
    const twice = run([seed[0] as CommandInput, seed[0] as CommandInput]).state;
    expect(twice.datasets).toEqual(once.datasets);
    expect(twice.seq).toBe(2);
  });

  it('refuses the same id with different content: an identity that means two things is a name', () => {
    expect(() =>
      run([
        seed[0] as CommandInput,
        { kind: 'dataset.create', datasetId: 'ds_refunds', name: 'other', revision: 'd1', caseCount: 3 },
      ]),
    ).toThrow(/already exists with different content/);
  });
});

describe('what the commands refuse', () => {
  const seededState = seeded();
  const refuses = (command: CommandInput, pattern: RegExp): void => {
    expect(() => transition(seededState, command, { at: 1 })).toThrow(MicrogliaError);
    expect(() => transition(seededState, command, { at: 1 })).toThrow(pattern);
  };

  it('refuses a dataset with no cases, or with a fractional count', () => {
    refuses(
      { kind: 'dataset.create', datasetId: 'd', name: 'n', revision: 'r', caseCount: 0 },
      /positive integer/,
    );
    refuses(
      { kind: 'dataset.create', datasetId: 'd', name: 'n', revision: 'r', caseCount: 1.5 },
      /positive integer/,
    );
  });

  it('refuses a dataset built from no traces', () => {
    refuses(
      { kind: 'dataset.fromTraces', datasetId: 'd', name: 'n', revision: 'r', traceIds: [] },
      /zero traces/,
    );
  });

  it('refuses a kappa outside [0, 1], from either side', () => {
    const base = {
      kind: 'evaluator.register' as const,
      evaluatorId: 'e',
      name: 'n',
      method: 'exact' as const,
      version: '1',
    };
    refuses({ ...base, kappa: -0.1 }, /kappa/);
    refuses({ ...base, kappa: 1.1 }, /kappa/);
  });

  it('refuses a rule for an evaluator that does not exist', () => {
    refuses(
      {
        kind: 'online.rule',
        ruleId: 'r',
        evaluatorId: 'nobody',
        sampleRate: 0.5,
        threshold: 0.5,
        enabled: true,
      },
      /no evaluator registered/,
    );
  });

  it('refuses a sample rate outside (0, 1]', () => {
    // The evaluator this rule points at has to exist, or the refusal would be about the evaluator.
    const withEvaluator = run([...seed, script[2] as CommandInput]).state;
    const base = {
      kind: 'online.rule' as const,
      ruleId: 'rule_2',
      evaluatorId: 'ev_rubric',
      threshold: 0.5,
      enabled: true,
    };
    expect(() => transition(withEvaluator, { ...base, sampleRate: 0 }, { at: 1 })).toThrow(/sampleRate/);
    expect(() => transition(withEvaluator, { ...base, sampleRate: 2 }, { at: 1 })).toThrow(/sampleRate/);
  });

  it('refuses a run with no outcomes, an unknown revision, or a case twice', () => {
    const base = {
      kind: 'experiment.record' as const,
      runId: 'run_x',
      datasetRevision: 'd1',
      harnessHash: 'h1',
      arm: 'candidate' as const,
      costUsd: 0,
    };
    refuses({ ...base, outcomes: [] }, /no outcomes/);
    refuses(
      { ...base, datasetRevision: 'nope', outcomes: [{ caseId: 'c', passed: true }] },
      /no dataset registered/,
    );
    refuses(
      {
        ...base,
        outcomes: [
          { caseId: 'c', passed: true },
          { caseId: 'c', passed: false },
        ],
      },
      /appears twice/,
    );
  });

  it('refuses to promote a prompt that does not exist', () => {
    refuses({ kind: 'prompt.promote', promptId: 'p_missing' }, /no prompt version/);
  });

  it('refuses an ablation whose passes do not fit its cases', () => {
    const base = {
      kind: 'ablation.record' as const,
      ablationId: 'a',
      dimension: 'd',
      cases: 10,
      onPasses: 5,
      offPasses: 5,
    };
    refuses({ ...base, cases: 0 }, /positive case count/);
    refuses({ ...base, cases: 1.5 }, /positive case count/);
    refuses({ ...base, onPasses: 11 }, /positive case count/);
    refuses({ ...base, offPasses: -1 }, /positive case count/);
    refuses({ ...base, onPasses: 1.5 }, /positive case count/);
  });

  it('refuses a rollback against a cycle nobody assessed', () => {
    refuses({ kind: 'rollback.prepare', cycleId: 'cyc_missing', reason: 'r' }, /no cycle assessed/);
  });

  it('refuses a rollback against a cycle that did not regress, unless it is forced', () => {
    const improving = run(
      [
        seed[0] as CommandInput,
        seed[1] as CommandInput,
        {
          kind: 'experiment.record',
          runId: 'run_better',
          datasetRevision: 'd1',
          harnessHash: 'h1',
          arm: 'candidate',
          outcomes: Array.from({ length: 10 }, (_, index) => ({ caseId: `case-${index}`, passed: true })),
          costUsd: 0,
        },
        {
          kind: 'cycle.assess',
          cycleId: 'cyc_pass',
          suiteRevision: 's1',
          baselineRunId: 'run_base',
          candidateRunId: 'run_base',
          contaminationRate: 0,
        },
      ],
    ).state;
    expect(improving.cycles.cyc_pass?.verdict).toBe('PASS');
    expect(() =>
      transition(improving, { kind: 'rollback.prepare', cycleId: 'cyc_pass', reason: 'r' }, { at: 9 }),
    ).toThrow(/needs a regression or force/);
    const forced = transition(
      improving,
      { kind: 'rollback.prepare', cycleId: 'cyc_pass', reason: 'r', force: true },
      { at: 9 },
    );
    expect(forced.state.rollbacks[Object.keys(forced.state.rollbacks)[0] as string]).toMatchObject({
      verdict: 'PASS',
    });
  });

  it('refuses to promote anything while a rollback is pending', () => {
    const assessed = run(script.slice(0, 11), seeded()).state;
    expect(assessed.rollbackReady).toBe(true);
    expect(() =>
      transition(assessed, { kind: 'prompt.promote', promptId: 'p_1' }, { at: 9 }),
    ).toThrow(/rollback is pending/);
  });

  it('refuses a gate question about a cycle or a prompt nobody recorded', () => {
    refuses({ kind: 'gate.evaluate', subject: 'cycle', id: 'cyc_missing' }, /no cycle assessed/);
    refuses({ kind: 'gate.evaluate', subject: 'promotion', id: 'p_missing' }, /no prompt version/);
  });
});

describe('the promotion gate', () => {
  it('cannot say anything before a cycle has been assessed', () => {
    // Seven commands: the prompt exists, and nothing has been assessed yet.
    const state = run(script.slice(0, 7), seeded()).state;
    expect(state.cycles).toEqual({});
    const applied = transition(state, { kind: 'gate.evaluate', subject: 'promotion', id: 'p_1' }, { at: 5 });
    expect(applied.result).toMatchObject({ decision: 'unresolved', verdict: null, blockers: ['no-cycle'] });
  });

  it('withholds while a regression is pending, and admits after a clean cycle', () => {
    const assessed = run(script.slice(0, 11), seeded()).state;
    const withheld = transition(
      assessed,
      { kind: 'gate.evaluate', subject: 'promotion', id: 'p_1' },
      { at: 5 },
    );
    expect(withheld.result).toMatchObject({ decision: 'withhold', verdict: 'REGRESSION' });
    expect(withheld.result).toMatchObject({ blockers: ['rollback-pending'] });

    // A cycle whose two arms are the same run: nothing moved, so the verdict is PASS and the gate admits.
    const clean = run(
      [
        ...seed,
        script[6] as CommandInput,
        {
          kind: 'cycle.assess',
          cycleId: 'cyc_clean',
          suiteRevision: 's1',
          baselineRunId: 'run_base',
          candidateRunId: 'run_base',
          contaminationRate: 0,
        },
      ],
    ).state;
    expect(clean.cycles.cyc_clean?.verdict).toBe('PASS');
    const admitted = transition(clean, { kind: 'gate.evaluate', subject: 'promotion', id: 'p_1' }, { at: 5 });
    expect(admitted.result).toMatchObject({ decision: 'admit', verdict: 'PASS' });
  });
});

describe('the gate re-reads the report it was given', () => {
  it('refuses a stored cycle whose verdict its own runs do not reproduce', () => {
    const state = run(script, seeded()).state;
    const report = state.cycles.cyc_1;
    expect(report).toBeDefined();
    // A report edited in place — a migration, a hand fix, a store that lost a field — is not a second
    // opinion, and the recomputation is the only thing that notices.
    const edited: ControlState = {
      ...state,
      cycles: { cyc_1: { ...(report as NonNullable<typeof report>), verdict: 'PASS' } },
    };
    expect(() =>
      transition(edited, { kind: 'gate.evaluate', subject: 'cycle', id: 'cyc_1' }, { at: 5 }),
    ).toThrow(/recomputes to REGRESSION/);
  });
});

describe('comparing two rulers', () => {
  const twoRulers = (): ControlState =>
    run([
      seed[0] as CommandInput,
      seed[1] as CommandInput,
      { kind: 'dataset.create', datasetId: 'ds_other', name: 'other', revision: 'd9', caseCount: 3 },
      {
        kind: 'experiment.record',
        runId: 'run_other',
        datasetRevision: 'd9',
        harnessHash: 'h2',
        arm: 'candidate',
        outcomes: [{ caseId: 'case-0', passed: false }],
        costUsd: 0,
      },
    ]).state;

  it('refuses a comparison with a run that was never recorded, naming which one', () => {
    expect(() =>
      transition(
        seeded(),
        { kind: 'experiment.compare', baselineRunId: 'ghost', candidateRunId: 'run_base' },
        { at: 1 },
      ),
    ).toThrow(/no run recorded as ghost/);
    expect(() =>
      transition(
        seeded(),
        { kind: 'experiment.compare', baselineRunId: 'run_base', candidateRunId: 'ghost' },
        { at: 1 },
      ),
    ).toThrow(/no run recorded as ghost/);
  });

  it('marks a comparison across two rulers INCONCLUSIVE, and says which ruler moved', () => {
    const applied = transition(
      twoRulers(),
      { kind: 'experiment.compare', baselineRunId: 'run_base', candidateRunId: 'run_other' },
      { at: 1 },
    );
    expect(applied.result).toMatchObject({ verdict: 'INCONCLUSIVE' });
    expect(applied.result).toMatchObject({ blockers: ['dataset-revision', 'harness-hash'] });
    expect(applied.effects.flatMap((effect) => (effect.type === 'gate' ? [effect.gate] : []))).toHaveLength(1);
  });

  it('reads an improvement when the candidate wins cases the baseline lost', () => {
    const cases = Array.from({ length: 20 }, (_, index) => `case-${index}`);
    const state = run([
      seed[0] as CommandInput,
      {
        kind: 'experiment.record',
        runId: 'run_low',
        datasetRevision: 'd1',
        harnessHash: 'h1',
        arm: 'baseline',
        outcomes: cases.map((caseId, index) => ({ caseId, passed: index < 10 })),
        costUsd: 0.01,
      },
      {
        kind: 'experiment.record',
        runId: 'run_high',
        datasetRevision: 'd1',
        harnessHash: 'h1',
        arm: 'candidate',
        outcomes: cases.map((caseId) => ({ caseId, passed: true })),
        costUsd: 0.01,
      },
    ]).state;
    const applied = transition(
      state,
      { kind: 'experiment.compare', baselineRunId: 'run_low', candidateRunId: 'run_high' },
      { at: 1 },
    );
    expect(applied.result).toMatchObject({ verdict: 'IMPROVEMENT', cases: 20 });
    expect(applied.result).toMatchObject({ candidateOnly: 10, baselineOnly: 0 });
  });

  it('refuses to call a moved point estimate with a spanning interval anything but inconclusive', () => {
    // One case of ten: the point estimate moves, the interval does not clear zero, and the verdict says so.
    const cases = Array.from({ length: 10 }, (_, index) => `case-${index}`);
    const state = run([
      seed[0] as CommandInput,
      {
        kind: 'experiment.record',
        runId: 'run_a',
        datasetRevision: 'd1',
        harnessHash: 'h1',
        arm: 'baseline',
        outcomes: cases.map((caseId, index) => ({ caseId, passed: index < 5 })),
        costUsd: 0,
      },
      {
        kind: 'experiment.record',
        runId: 'run_b',
        datasetRevision: 'd1',
        harnessHash: 'h1',
        arm: 'candidate',
        outcomes: cases.map((caseId, index) => ({ caseId, passed: index < 6 })),
        costUsd: 0,
      },
    ]).state;
    const applied = transition(
      state,
      { kind: 'experiment.compare', baselineRunId: 'run_a', candidateRunId: 'run_b' },
      { at: 1 },
    );
    expect(applied.result).toMatchObject({ verdict: 'INCONCLUSIVE', delta: 0.1 });
    expect(applied.result).toMatchObject({ blockers: ['interval-spans-zero'] });
  });

  it('marks a comparison with no shared case INCONCLUSIVE', () => {
    const state = run([
      seed[0] as CommandInput,
      seed[1] as CommandInput,
      {
        kind: 'experiment.record',
        runId: 'run_disjoint',
        datasetRevision: 'd1',
        harnessHash: 'h1',
        arm: 'candidate',
        outcomes: [{ caseId: 'unseen-1', passed: true }],
        costUsd: 0,
      },
    ]).state;
    const applied = transition(
      state,
      { kind: 'experiment.compare', baselineRunId: 'run_base', candidateRunId: 'run_disjoint' },
      { at: 1 },
    );
    expect(applied.result).toMatchObject({ verdict: 'INCONCLUSIVE', cases: 0 });
    expect(applied.result).toMatchObject({ blockers: ['no-paired-cases'] });
  });

  it('marks a contaminated comparison INCONCLUSIVE even when the interval is clean', () => {
    const state = run([
      seed[0] as CommandInput,
      seed[1] as CommandInput,
      {
        kind: 'experiment.record',
        runId: 'run_better',
        datasetRevision: 'd1',
        harnessHash: 'h1',
        arm: 'candidate',
        outcomes: [{ caseId: 'case-0', passed: true }],
        costUsd: 0,
      },
    ]).state;
    const applied = transition(
      state,
      {
        kind: 'experiment.compare',
        baselineRunId: 'run_base',
        candidateRunId: 'run_better',
        contaminationRate: 0.4,
      },
      { at: 1 },
    );
    expect(applied.result).toMatchObject({ verdict: 'INCONCLUSIVE', blockers: ['contamination'] });
  });
});
