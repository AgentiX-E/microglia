import { describe, expect, it } from 'vitest';
import {
  EVALUATOR_PROGRAM_SCHEMA,
  type EvaluatorProgram,
} from '../../protocol/evaluator-program.js';
import {
  PREFERENCE_PAIR_SCHEMA,
  normalisePreferencePair,
  type PreferencePair,
} from '../../protocol/preference.js';
import type { CandidateObservation } from '../../evaluator/score.js';
import type { ProposalOutcome } from '../../evaluator/evolve.js';
import {
  EVALUATOR_READOUT_COMMAND,
  EVALUATOR_READOUT_METRIC,
  EVALUATOR_READOUT_SCHEMA,
  buildEvaluatorReadout,
  checkEvaluatorReadout,
  readoutLines,
  type EvaluatorReadoutInput,
  type EvaluatorReadoutRecord,
} from '../evaluator-readout.js';
import { EVALUATOR_EVOLUTION_SCORER, HARNESS_CARD_SCHEMA_V2 } from '../harness-card.js';

const SEED_PROGRAM: EvaluatorProgram = {
  schema: EVALUATOR_PROGRAM_SCHEMA,
  id: 'readout-seed',
  promptVersion: 'prompt/readout/1',
  sheet: [{ id: 'slice', definition: 'fixture slice', values: ['s1', 's2'] }],
  groups: [
    {
      id: 'quality',
      fields: [
        {
          id: 'accuracy',
          definition: 'accuracy',
          values: ['high', 'mid', 'low'],
          ordered: true,
          direction: 'higher-better',
          na: true,
        },
        { id: 'style', definition: 'style', values: ['good', 'bad'], na: true },
      ],
    },
  ],
  rules: [
    { field: 'accuracy', utilities: { high: 2, mid: 1, low: 0 } },
    { field: 'style', utilities: { good: 1, bad: -1 } },
  ],
  retired: [],
};

const ADD_EVIDENCE: ProposalOutcome = {
  kind: 'edit',
  edit: {
    kind: 'add-field',
    group: 'quality',
    field: { id: 'evidence', definition: 'evidence', values: ['yes', 'no'], na: true },
    rule: { field: 'evidence', utilities: { yes: 2, no: 0 }, tier: 'additive' },
  },
  rationale: 'evidence separates the candidates',
};

function pair(
  task: string,
  outcome: 'a' | 'b' | 'tie',
  annotation: 'none' | 'agree' | 'dispute' | 'tie' = 'none',
  tag = '',
): PreferencePair {
  const a = `${task}-${tag}-a`;
  const b = `${task}-${tag}-b`;
  const base: Record<string, unknown> = {
    schema: PREFERENCE_PAIR_SCHEMA,
    task,
    a,
    b,
    outcome,
    criterion: 'quality',
  };
  if (annotation !== 'none' && (outcome === 'a' || outcome === 'b')) {
    const flip = outcome === 'a' ? 'b' : 'a';
    const first = annotation === 'dispute' ? flip : annotation === 'tie' ? 'tie' : outcome;
    const second = outcome;
    base['annotators'] = [
      { rater: 'r1', choice: first, at: 1 },
      { rater: 'r2', choice: second, at: 1 },
    ];
    if (first !== second) base['adjudicator'] = { rater: 'r3', choice: outcome, at: 2 };
  }
  return normalisePreferencePair(base);
}

function obs(
  candidate: string,
  accuracy: string,
  style: string,
  evidence: string,
  slice = 's1',
): CandidateObservation {
  return {
    candidate,
    sheet: { slice },
    observations: [
      { field: 'accuracy', value: accuracy },
      { field: 'style', value: style },
      { field: 'evidence', value: evidence },
    ],
  };
}

function improved(
  task: string,
  annotation: 'none' | 'agree' | 'dispute' | 'tie' = 'none',
  tag = '',
): {
  pair: PreferencePair;
  entry: { pairId: string; candidates: readonly CandidateObservation[] };
} {
  const p = pair(task, 'a', annotation, tag);
  return {
    pair: p,
    entry: { pairId: p.pairId, candidates: [obs(p.a, 'low', 'bad', 'yes'), obs(p.b, 'mid', 'bad', 'no')] },
  };
}

function neutral(
  task: string,
  annotation: 'none' | 'agree' | 'dispute' | 'tie' = 'none',
  tag = '',
): {
  pair: PreferencePair;
  entry: { pairId: string; candidates: readonly CandidateObservation[] };
} {
  const p = pair(task, 'b', annotation, tag);
  return {
    pair: p,
    entry: { pairId: p.pairId, candidates: [obs(p.a, 'mid', 'bad', 'no'), obs(p.b, 'high', 'bad', 'no')] },
  };
}

function baseInput(): EvaluatorReadoutInput {
  const evolution = Array.from({ length: 18 }, (_, index) => improved(`evo-${String(index + 1)}`));
  const templates: readonly ('agree' | 'dispute' | 'tie' | 'none')[] = [
    'agree',
    'dispute',
    'tie',
    'none',
  ];
  const evaluation: { pair: PreferencePair; entry: { pairId: string; candidates: readonly CandidateObservation[] } }[] = [];
  for (let task = 1; task <= 4; task += 1) {
    for (let offset = 0; offset < 2; offset += 1) {
      const index = (task - 1) * 2 + offset;
      const annotation = templates[index % templates.length] as 'agree' | 'dispute' | 'tie' | 'none';
      const made = offset === 0 ? improved(`eval-${String(task)}`, annotation, String(offset)) : neutral(`eval-${String(task)}`, annotation, String(offset));
      evaluation.push(made);
    }
  }
  return {
    schema: EVALUATOR_READOUT_SCHEMA,
    metric: EVALUATOR_READOUT_METRIC,
    source: { path: 'eval/fixtures/test.json', sha256: 'a'.repeat(64) },
    prereg: { alpha: 0.05, mdePp: 5, resamples: 80, seed: 9, minTasks: 2 },
    provider: { kind: 'offline-fixture', model: 'none', paid: false },
    seedProgram: SEED_PROGRAM,
    evolution: {
      config: {
        fit: 6,
        check: 6,
        confirm: 6,
        seed: 5,
        steps: 1,
        maxSteps: 1,
        stageLimit: 1,
        maxRepairs: 0,
        maxReopen: 0,
        maxCalls: 4,
      },
      pairs: evolution.map((entry) => entry.pair),
      observations: evolution.map((entry) => entry.entry),
      proposals: [ADD_EVIDENCE],
    },
    evaluation: {
      pairs: evaluation.map((entry) => entry.pair),
      observations: evaluation.map((entry) => entry.entry),
    },
  };
}

const BASE = baseInput();

async function expectFail(mutate: (input: EvaluatorReadoutInput) => void, pattern: RegExp): Promise<void> {
  const input = structuredClone(BASE) as EvaluatorReadoutInput;
  mutate(input);
  await expect(buildEvaluatorReadout(input)).rejects.toThrow(pattern);
}

describe('buildEvaluatorReadout', () => {
  it('replays seed to evolved on the independent split and reports the paired reading', async () => {
    const record = await buildEvaluatorReadout(BASE);
    expect(record.schema).toBe(EVALUATOR_READOUT_SCHEMA);
    expect(record.metric).toBe(EVALUATOR_READOUT_METRIC);
    expect(record.description).toBeNull();
    expect(record.source).toEqual(BASE.source);
    expect(record.provider).toEqual({ kind: 'offline-fixture', model: 'none', paid: false });
    expect(record.evaluation.n).toBe(8);
    expect(record.evaluation.tasks).toBe(4);
    expect(record.evaluation.seed.accuracy).toBe(0.5);
    expect(record.evaluation.seed.correct).toBe(4);
    expect(record.evaluation.evolved.accuracy).toBe(1);
    expect(record.evaluation.evolved.correct).toBe(8);
    expect(record.evaluation.delta.point).toBe(0.5);
    expect(record.evaluation.delta.improvedPairs).toBe(4);
    expect(record.evaluation.delta.regressedPairs).toBe(0);
    expect(record.evaluation.delta.movedPairs).toBe(4);
    expect(record.evaluation.delta.interval.low).toBe(0.5);
    expect(record.verdict).toMatchObject({
      label: 'improved',
      deltaPp: 50,
      ciLowPp: 50,
      ciHighPp: 50,
      mdePp: 5,
      mdeMet: true,
      ciExcludesZero: true,
    });
    expect(record.evolution.seedDigest).toMatch(/^[0-9a-f]{16}$/);
    expect(record.evolution.evolvedDigest).toMatch(/^[0-9a-f]{16}$/);
    expect(record.evolution.evolvedDigest).not.toBe(record.evolution.seedDigest);
    expect(record.evolution.versions).toBe(2);
    expect(record.evolution.acceptedEdits).toBe(1);
    expect(record.evolution.budget).toMatchObject({ calls: 1, maxCalls: 4, stopped: false });
    expect(record.evolution.splits).toMatchObject({ fit: 6, check: 6, confirm: 6, unused: 0, seed: 5 });
    expect(record.evolution.gates).toHaveLength(5);
    expect(record.evolution.gatesAllPass).toBe(true);
    expect(record.evaluation.ablation).toEqual([
      expect.objectContaining({ versionId: 'v0', correct: 4, accuracy: 0.5, split: 'B', parent: null }),
      expect.objectContaining({ versionId: 'v1', correct: 8, accuracy: 1, split: 'R', parent: 'v0' }),
    ]);
    expect(record.evaluation.position).toEqual({
      seed: { pairs: 8, flips: 0, flipRate: 0 },
      evolved: { pairs: 8, flips: 0, flipRate: 0 },
    });
    expect(record.evaluation.adjudication).toEqual({
      annotatedPairs: 6,
      disputes: 4,
      adjudicated: 4,
      raterN: 4,
      interRaterKappa: record.evaluation.adjudication.interRaterKappa,
    });
    expect(record.evaluation.adjudication.interRaterKappa).not.toBeNull();
    expect(record.evaluation.kappa.evolved.kappa).toBe(1);
    expect(record.evaluation.kappa.seed.kappa).not.toBeNull();
    expect(record.harnessCard.schema).toBe(HARNESS_CARD_SCHEMA_V2);
    expect(record.harnessCard.evaluatorDigest).toBe(record.evolution.evolvedDigest);
    expect(record.harnessCard.scorer.version).toBe(EVALUATOR_EVOLUTION_SCORER);
    expect(record.harnessCard.command).toBe(EVALUATOR_READOUT_COMMAND);
    expect(record.harnessCard.calibration).toEqual({
      kappa: 1,
      positionFlipRate: 0,
      n: 8,
    });
    expect(record.qcri).toEqual({ passed: 9, of: 9, ok: true, issues: [] });
  });

  it('keeps a description when given and rewrites it into the record', async () => {
    const input = structuredClone(BASE) as EvaluatorReadoutInput;
    (input as { description?: string }).description = 'an offline fixture';
    const record = await buildEvaluatorReadout(input);
    expect(record.description).toBe('an offline fixture');
  });

  it('replays deterministically and checks stored records by full identity', async () => {
    const first = await buildEvaluatorReadout(BASE);
    const second = await buildEvaluatorReadout(BASE);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    await expect(checkEvaluatorReadout(JSON.parse(JSON.stringify(first)), BASE)).resolves.toEqual(first);
    const tampered = structuredClone(first) as { evaluation: { seed: { accuracy: number } } };
    tampered.evaluation.seed.accuracy = 0.75;
    await expect(checkEvaluatorReadout(tampered, BASE)).rejects.toThrow(/drifted/);
    await expect(checkEvaluatorReadout(null, BASE)).rejects.toThrow(/drifted/);
  });

  it('reports no-improvement when the loop accepts nothing or misses its MDE', async () => {
    const noEdit = structuredClone(BASE) as EvaluatorReadoutInput;
    noEdit.evolution.proposals = [];
    const record = await buildEvaluatorReadout(noEdit);
    expect(record.evolution.acceptedEdits).toBe(0);
    expect(record.evolution.gatesAllPass).toBe(false);
    expect(record.evaluation.delta.point).toBe(0);
    expect(record.evaluation.evolved.accuracy).toBe(record.evaluation.seed.accuracy);
    expect(record.verdict).toMatchObject({
      label: 'no-improvement',
      ciExcludesZero: false,
      mdeMet: false,
    });

    const highBar = structuredClone(BASE) as EvaluatorReadoutInput;
    highBar.prereg.mdePp = 100;
    const missed = await buildEvaluatorReadout(highBar);
    expect(missed.verdict).toMatchObject({
      label: 'no-improvement',
      ciExcludesZero: true,
      mdeMet: false,
    });
  });

  it('covers scripted proposer exhaustion and a tied evaluation verdict', async () => {
    const twoSteps = structuredClone(BASE) as EvaluatorReadoutInput;
    twoSteps.evolution.config.steps = 2;
    twoSteps.evolution.config.maxCalls = 8;
    const exhausted = await buildEvaluatorReadout(twoSteps);
    expect(exhausted.evolution.budget.calls).toBe(2);

    const tied = structuredClone(BASE) as EvaluatorReadoutInput;
    const p = pair('eval-tie', 'b');
    tied.evaluation.pairs.push(p);
    tied.evaluation.observations.push({
      pairId: p.pairId,
      candidates: [obs(p.a, 'mid', 'bad', 'no'), obs(p.b, 'mid', 'bad', 'no')],
    });
    const secondTie = normalisePreferencePair({
      schema: PREFERENCE_PAIR_SCHEMA,
      task: 'eval-tie-second',
      a: 'eval-tie-second-a',
      b: 'eval-tie-second-b',
      outcome: 'b',
      criterion: 'quality',
      annotators: [
        { rater: 'r1', choice: 'b', at: 1 },
        { rater: 'r2', choice: 'tie', at: 1 },
      ],
      adjudicator: { rater: 'r3', choice: 'b', at: 2 },
    });
    tied.evaluation.pairs.push(secondTie);
    tied.evaluation.observations.push({
      pairId: secondTie.pairId,
      candidates: [obs(secondTie.a, 'mid', 'bad', 'no'), obs(secondTie.b, 'high', 'bad', 'no')],
    });
    const record = await buildEvaluatorReadout(tied);
    expect(record.evaluation.evolved.tie).toBe(1);
    expect(record.evaluation.adjudication.adjudicated).toBeGreaterThan(0);

    const unannotated = structuredClone(BASE) as EvaluatorReadoutInput;
    for (const entry of unannotated.evaluation.pairs as unknown as Record<string, unknown>[]) {
      delete entry['annotators'];
      delete entry['adjudicator'];
    }
    const bare = await buildEvaluatorReadout(unannotated);
    expect(bare.evaluation.adjudication).toMatchObject({
      annotatedPairs: 0,
      raterN: 0,
      interRaterKappa: null,
    });
  });

  it('refuses malformed inputs by name', async () => {
    await expect(buildEvaluatorReadout(null as unknown as EvaluatorReadoutInput)).rejects.toThrow(/must carry schema/);
    await expectFail((input) => {
      (input as { schema: string }).schema = 'x';
    }, /must carry schema/);
    await expectFail((input) => {
      input.metric = 'other';
    }, /metric must be/);
    await expectFail((input) => {
      (input as { description?: string }).description = ' ';
    }, /description must be/);
    await expectFail((input) => {
      (input as { source: unknown }).source = null;
    }, /source must be/);
    await expectFail((input) => {
      input.source.path = '';
    }, /source.path must be/);
    await expectFail((input) => {
      input.source.sha256 = 'XYZ';
    }, /source.sha256 must be/);
    await expectFail((input) => {
      (input as { prereg: unknown }).prereg = null;
    }, /prereg must be/);
    await expectFail((input) => {
      input.prereg.alpha = 0;
    }, /prereg.alpha/);
    await expectFail((input) => {
      input.prereg.alpha = 1;
    }, /prereg.alpha/);
    await expectFail((input) => {
      input.prereg.alpha = Number.NaN;
    }, /prereg.alpha/);
    await expectFail((input) => {
      input.prereg.mdePp = -1;
    }, /prereg.mdePp/);
    await expectFail((input) => {
      input.prereg.mdePp = Number.POSITIVE_INFINITY;
    }, /prereg.mdePp/);
    await expectFail((input) => {
      input.prereg.resamples = 0;
    }, /prereg.resamples/);
    await expectFail((input) => {
      input.prereg.resamples = 1.5;
    }, /prereg.resamples/);
    await expectFail((input) => {
      input.prereg.seed = Number.NaN;
    }, /prereg.seed/);
    await expectFail((input) => {
      input.prereg.minTasks = 0;
    }, /prereg.minTasks/);
    await expectFail((input) => {
      input.prereg.minTasks = 1.5;
    }, /prereg.minTasks/);
    await expectFail((input) => {
      (input as { provider: unknown }).provider = null;
    }, /provider must be/);
    await expectFail((input) => {
      (input.provider as { kind: string }).kind = 'paid';
    }, /provider.kind/);
    await expectFail((input) => {
      (input.provider as { paid: boolean }).paid = true;
    }, /provider.paid/);
    await expectFail((input) => {
      input.provider.model = '';
    }, /provider.model/);
    await expectFail((input) => {
      (input.seedProgram as { id: string }).id = '';
    }, /seedProgram is invalid/);
    await expectFail((input) => {
      (input.evolution as { pairs: unknown }).pairs = 'no';
    }, /evolution.pairs must be a non-empty array/);
    await expectFail((input) => {
      input.evolution.pairs = [];
    }, /evolution.pairs must be a non-empty array/);
    await expectFail((input) => {
      input.evolution.pairs.push(input.evolution.pairs[0] as PreferencePair);
    }, /duplicate pairId/);
    await expectFail((input) => {
      (input.evaluation as { pairs: unknown }).pairs = [];
    }, /evaluation.pairs must be a non-empty array/);
    await expectFail((input) => {
      const first = input.evaluation.pairs[0] as PreferencePair;
      input.evaluation.pairs[0] = { ...first, outcome: 'tie' };
    }, /must carry a decisive/);
    await expectFail((input) => {
      input.evaluation.pairs.push(input.evaluation.pairs[0] as PreferencePair);
    }, /duplicate pairId/);
    await expectFail((input) => {
      (input.evolution as { proposals: unknown }).proposals = 'no';
    }, /proposals must be an array/);
    await expectFail((input) => {
      (input.evolution as { observations: unknown }).observations = 'no';
    }, /evolution.observations must be an array/);
    await expectFail((input) => {
      input.evolution.observations[0] = null as never;
    }, /observations entry must be an object/);
    await expectFail((input) => {
      input.evolution.observations[0] = { pairId: '', candidates: [] };
    }, /pairId must be a non-empty string/);
    await expectFail((input) => {
      input.evolution.observations[0] = { pairId: input.evolution.observations[0]!.pairId, candidates: [] };
    }, /candidates must be a non-empty array/);
    await expectFail((input) => {
      input.evolution.observations.push(input.evolution.observations[0] as never);
    }, /duplicate observation pairId/);
    await expectFail((input) => {
      input.evolution.observations.splice(0, 1);
    }, /no complete candidate observation pair/);
    await expectFail((input) => {
      const entry = input.evaluation.observations[0]!;
      input.evaluation.observations[0] = { pairId: entry.pairId, candidates: [entry.candidates[0]!] };
    }, /no complete candidate observation pair/);
    await expectFail((input) => {
      const first = input.evaluation.pairs[0] as PreferencePair;
      const moved = normalisePreferencePair({
        schema: PREFERENCE_PAIR_SCHEMA,
        task: input.evolution.pairs[0]!.task,
        a: `${first.task}-moved-a`,
        b: `${first.task}-moved-b`,
        outcome: 'a',
        criterion: 'quality',
      });
      input.evaluation.pairs[0] = moved;
      input.evaluation.observations[0] = {
        pairId: moved.pairId,
        candidates: [obs(moved.a, 'low', 'bad', 'yes'), obs(moved.b, 'mid', 'bad', 'no')],
      };
    }, /evaluation tasks overlap evolution tasks/);
    await expectFail((input) => {
      input.prereg.minTasks = 99;
    }, /below the pre-registered minimum/);
    await expectFail((input) => {
      const entry = input.evaluation.observations[0]!;
      const first = entry.candidates[0] as CandidateObservation;
      input.evaluation.observations[0] = {
        pairId: entry.pairId,
        candidates: [{ ...first, observations: [{ field: 'accuracy', value: 'bogus' }] }, entry.candidates[1]!],
      };
    }, /scoring pair .* failed: MG_E_EVAL_INPUT/);
    await expectFail((input) => {
      const bad = normalisePreferencePair({
        schema: PREFERENCE_PAIR_SCHEMA,
        task: 'eval-mismatch',
        a: 'eval-mismatch-a',
        b: 'eval-mismatch-b',
        outcome: 'a',
        criterion: 'quality',
        annotators: [
          { rater: 'r1', choice: 'b', at: 1 },
          { rater: 'r2', choice: 'b', at: 1 },
        ],
      });
      input.evaluation.pairs[0] = bad;
      input.evaluation.observations[0] = {
        pairId: bad.pairId,
        candidates: [obs(bad.a, 'low', 'bad', 'yes'), obs(bad.b, 'mid', 'bad', 'no')],
      };
    }, /disagrees with the annotation protocol/);
    await expectFail((input) => {
      const p = pair('eval-degenerate', 'b');
      input.evaluation.pairs = [p];
      input.evaluation.observations = [
        { pairId: p.pairId, candidates: [obs(p.a, 'mid', 'bad', 'no'), obs(p.b, 'high', 'bad', 'no')] },
      ];
      input.prereg.minTasks = 1;
    }, /evolved kappa is not estimable/);
  });
});

describe('readoutLines', () => {
  it('formats the positive reading and the null/negative branches', async () => {
    const record = await buildEvaluatorReadout(BASE);
    const lines = readoutLines(record);
    expect(lines).toHaveLength(5);
    expect(lines[0]).toContain('delta=+50.00pp');
    expect(lines[0]).toContain('verdict=improved');
    expect(lines[1]).toContain('gates=5/5');
    expect(lines[2]).toContain('evolvedKappa=1.0000');
    expect(lines[3]).toContain('v0=50.00%');
    expect(lines[4]).toContain('card=microglia.harness-card/2');
    expect(lines[4]).toContain('qcri=9/9');
    expect(lines[4]).toContain('paid=false');

    const synthetic = structuredClone(record) as unknown as {
      evaluation: {
        kappa: {
          seed: { kappa: number | null };
          evolved: { kappa: number | null };
        };
        adjudication: { interRaterKappa: number | null; disputes: number };
      };
      verdict: { deltaPp: number; ciLowPp: number; ciHighPp: number; label: string };
      harnessCard: { evaluatorDigest: string | null; schema: string };
    };
    synthetic.evaluation.kappa.seed.kappa = null;
    synthetic.evaluation.kappa.evolved.kappa = null;
    synthetic.evaluation.adjudication.interRaterKappa = null;
    synthetic.verdict.deltaPp = -1;
    synthetic.verdict.ciLowPp = -5;
    synthetic.verdict.ciHighPp = 1;
    synthetic.verdict.label = 'no-improvement';
    synthetic.harnessCard.evaluatorDigest = null;
    const other = readoutLines(synthetic as unknown as EvaluatorReadoutRecord);
    expect(other[0]).toContain('delta=-1.00pp');
    expect(other[0]).toContain('verdict=no-improvement');
    expect(other[2]).toContain('seedKappa=n/a');
    expect(other[2]).toContain('evolvedKappa=n/a');
    expect(other[2]).toContain('interRaterKappa=n/a');
    expect(other[4]).toContain('evaluatorDigest=null');
  });
});
