import { describe, expect, it } from 'vitest';
import {
  EVALUATOR_EVOLUTION_SCORER,
  HARNESS_CARD_SCHEMA,
  HARNESS_CARD_SCHEMA_V2,
  QCRI_FIELDS,
  assertHeterogeneous,
  harnessCard,
  harnessCardV2,
  harnessCardDrift,
  parseHarnessCard,
  qcriCheck,
  qcriLine,
  verifyHarnessCard,
  type HarnessCalibration,
  type HarnessCardInput,
  type HarnessCardV2Input,
  type QcriReading,
} from '../harness-card.js';

function input(overrides: Partial<HarnessCardInput> = {}): HarnessCardInput {
  return {
    lane: 'tau2-retail',
    benchmark: 'tau2-bench retail',
    datasetVersion: 'v1.0.1@fc0055dc4e0a',
    split: 'official+official-swapped (114 tasks)',
    sample: 114,
    arms: ['reference', 'held', 'memory'],
    model: 'deepseek/deepseek-flash',
    promptVersion: 'v1.0.1 built-in agent prompt',
    scorer: { kind: 'tau2-reward', version: 'fc0055dc4e0a' },
    sampling: { temperature: 0, seed: 300, trials: 4, k: 4 },
    memoryLayer: 'cortex:SqliteStorage:admit=0.5',
    command: 'gh workflow run host-arms.yml',
    ...overrides,
  };
}

const BASE = harnessCard(input());

function reading(overrides: Partial<QcriReading> = {}): QcriReading {
  return {
    metric: 'pass^4',
    magnitude: 0.5,
    interval: { low: 0.4, high: 0.6 },
    cost: { usd: 1.001, cny: 7.2072, calls: 200 },
    card: BASE,
    rawTrajectoryRef: 'eval/results/history/r315-official-arm-memory.json',
    ...overrides,
  };
}

describe('harnessCard', () => {
  it('builds a canonical card with a content hash and a none judge mark', () => {
    const card = harnessCard(input());
    expect(card.schema).toBe(HARNESS_CARD_SCHEMA);
    expect(card.harnessHash).toMatch(/^[0-9a-f]{16}$/);
    expect(card.judge).toEqual({ kind: 'none' });
    expect(card.lane).toBe('tau2-retail');
    expect(card.arms).toEqual(['reference', 'held', 'memory']);
    expect(verifyHarnessCard(card)).toBe(true);
    expect(harnessCard(input())).toEqual(card);
    expect(harnessCard(input({ memoryLayer: null })).memoryLayer).toBeNull();
    expect(harnessCard(input({ sampling: { temperature: null, seed: null, trials: 1, k: null } })).sampling).toEqual({
      temperature: null,
      seed: null,
      trials: 1,
      k: null,
    });
  });

  it('marks a same-source judge and refuses to call it heterogeneous', () => {
    const same = harnessCard(input({ judge: { model: 'deepseek/deepseek-flash' } }));
    expect(same.judge).toEqual({
      kind: 'same-source',
      judgeModel: 'deepseek/deepseek-flash',
      judgePromptVersion: null,
      targetModel: 'deepseek/deepseek-flash',
    });
    expect(() => assertHeterogeneous(BASE)).toThrow(/names no judge/);
    expect(() => assertHeterogeneous(same)).toThrow(/same-source judge/);
  });

  it('accepts a heterogeneous judge with a prompt version and keeps it in the hash', () => {
    const other = harnessCard(
      input({
        model: 'deepseek/deepseek-chat',
        judge: { model: 'openai/gpt-4o', promptVersion: 'judge-prompt/2' },
      }),
    );
    expect(other.judge).toEqual({
      kind: 'heterogeneous',
      judgeModel: 'openai/gpt-4o',
      judgePromptVersion: 'judge-prompt/2',
      targetModel: 'deepseek/deepseek-chat',
    });
    expect(() => assertHeterogeneous(other)).not.toThrow();
    const withoutPrompt = harnessCard(
      input({
        model: 'deepseek/deepseek-chat',
        judge: { model: 'openai/gpt-4o' },
      }),
    );
    expect(withoutPrompt.harnessHash).not.toBe(other.harnessHash);
  });

  it('refuses malformed text, sample, arms, scorer, judge, sampling and memory layer', () => {
    const bad = (overrides: Partial<HarnessCardInput>, pattern: RegExp): void => {
      expect(() => harnessCard(input(overrides))).toThrow(pattern);
    };
    bad({ lane: '' }, /lane must be a non-empty string/);
    bad({ benchmark: 7 as unknown as string }, /benchmark must be a non-empty string/);
    bad({ datasetVersion: '  ' }, /datasetVersion must be a non-empty string/);
    bad({ split: '' }, /split must be a non-empty string/);
    bad({ sample: 0 }, /sample must be a positive integer/);
    bad({ sample: 1.5 }, /sample must be a positive integer/);
    bad({ arms: [] }, /arms must be a non-empty list/);
    bad({ arms: 'memory' as unknown as string[] }, /arms must be a non-empty list/);
    bad({ arms: ['memory', ''] }, /arms entry must be a non-empty string/);
    bad({ arms: ['memory', 'memory'] }, /arms must not repeat/);
    bad({ model: '' }, /model must be a non-empty string/);
    bad({ promptVersion: '' }, /promptVersion must be a non-empty string/);
    bad({ scorer: null as unknown as HarnessCardInput['scorer'] }, /scorer must be an object/);
    bad({ scorer: [] as unknown as HarnessCardInput['scorer'] }, /scorer must be an object/);
    bad({ scorer: { kind: '', version: 'v1' } }, /scorer.kind must be a non-empty string/);
    bad({ scorer: { kind: 'judge', version: 'v1' } }, /judge scorer must state its judge model/);
    bad({ judge: null as unknown as NonNullable<HarnessCardInput['judge']> }, /judge must be an object/);
    bad({ judge: [] as unknown as NonNullable<HarnessCardInput['judge']> }, /judge must be an object/);
    bad({ judge: { model: '' } }, /judge.model must be a non-empty string/);
    bad({ judge: { model: 'openai/gpt-4o', promptVersion: '' } }, /judge.promptVersion must be a non-empty string/);
    bad({ sampling: null as unknown as HarnessCardInput['sampling'] }, /sampling must be an object/);
    bad({ sampling: [] as unknown as HarnessCardInput['sampling'] }, /sampling must be an object/);
    bad({ sampling: { temperature: -1, seed: 0, trials: 1, k: null } }, /sampling.temperature/);
    bad({ sampling: { temperature: 3, seed: 0, trials: 1, k: null } }, /sampling.temperature/);
    bad({ sampling: { temperature: '0' as unknown as number, seed: 0, trials: 1, k: null } }, /sampling.temperature/);
    bad({ sampling: { temperature: 0, seed: -1, trials: 1, k: null } }, /sampling.seed/);
    bad({ sampling: { temperature: 0, seed: 1.5, trials: 1, k: null } }, /sampling.seed/);
    bad({ sampling: { temperature: 0, seed: null, trials: 0, k: null } }, /sampling.trials/);
    bad({ sampling: { temperature: 0, seed: null, trials: 1.5, k: null } }, /sampling.trials/);
    bad({ sampling: { temperature: 0, seed: null, trials: 4, k: 0 } }, /sampling.k/);
    bad({ sampling: { temperature: 0, seed: null, trials: 4, k: 5 } }, /sampling.k/);
    bad({ sampling: { temperature: 0, seed: null, trials: 4, k: 1.5 } }, /sampling.k/);
    bad({ memoryLayer: '  ' }, /memoryLayer must be a non-empty string/);
    bad({ command: '' }, /command must be a non-empty string/);
  });
});

describe('verifyHarnessCard and harnessCardDrift', () => {
  it('detects a hand-edited card and malformed objects', () => {
    const tampered = { ...BASE, lane: 'other-lane' };
    expect(verifyHarnessCard(tampered)).toBe(false);
    expect(verifyHarnessCard({ ...BASE, schema: 'microglia.harness-card/0' })).toBe(false);
    expect(verifyHarnessCard(null as unknown as typeof BASE)).toBe(false);
    const broken = { ...BASE, judge: undefined } as unknown as typeof BASE;
    expect(verifyHarnessCard(broken)).toBe(false);
  });

  it('names every differing field and reports identical cards as the same', () => {
    expect(harnessCardDrift(BASE, harnessCard(input()))).toEqual({ same: true, fields: [] });
    const other = harnessCard(
      input({
        lane: 'bird-dev',
        benchmark: 'BIRD dev',
        datasetVersion: 'BIRD dev@d98',
        split: 'dev',
        sample: 800,
        arms: ['none', 'full'],
        model: 'deepseek/deepseek-chat',
        promptVersion: 'sql-prompt/3',
        scorer: { kind: 'execution', version: 'multiset' },
        judge: { model: 'openai/gpt-4o', promptVersion: 'judge/1' },
        sampling: { temperature: 0.5, seed: 7, trials: 1, k: 1 },
        memoryLayer: null,
        command: 'other',
      }),
    );
    const drift = harnessCardDrift(BASE, other);
    expect(drift.same).toBe(false);
    expect(drift.fields).toEqual([
      'lane',
      'benchmark',
      'datasetVersion',
      'split',
      'sample',
      'arms',
      'model',
      'promptVersion',
      'scorer.kind',
      'scorer.version',
      'judge.kind',
      'judge.model',
      'judge.promptVersion',
      'judge.targetModel',
      'sampling.temperature',
      'sampling.seed',
      'sampling.trials',
      'sampling.k',
      'memoryLayer',
      'command',
    ]);
    // A same-source judge still reports its model, prompt version and target on the flat view.
    const same = harnessCard(input({ judge: { model: 'deepseek/deepseek-flash' } }));
    expect(harnessCardDrift(BASE, same).fields).toEqual([
      'judge.kind',
      'judge.model',
      'judge.targetModel',
    ]);
  });
});

describe('qcriCheck and qcriLine', () => {
  it('grades a complete reading 9/9 and prints one line', () => {
    const report = qcriCheck(reading());
    expect(report).toEqual({ passed: QCRI_FIELDS.length, of: 9, ok: true, issues: [] });
    expect(qcriLine('tau2-crossfit/net', report)).toBe('[matrix] tau2-crossfit/net qcri=9/9');
  });

  it('names every missing or invalid item', () => {
    const failed = qcriCheck(
      reading({
        metric: '',
        magnitude: Number.NaN,
        interval: { low: 0.4, high: 0.6 },
        cost: { usd: -1, cny: 0, calls: 1 },
        card: null,
        rawTrajectoryRef: '',
      }),
    );
    expect(failed.ok).toBe(false);
    expect(failed.issues.map((issue) => issue.field)).toEqual([
      'metric',
      'magnitude',
      'cost',
      'harness',
      'datasetVersion',
      'scorerVersion',
      'judgeHeterogeneity',
      'rawTrajectoryRef',
    ]);
    expect(failed.passed).toBe(1);
    expect(qcriLine('bad-row', failed)).toContain('failed (');
  });

  it('refuses each interval and cost shape by name', () => {
    expect(qcriCheck(reading({ interval: null })).issues.map((issue) => issue.field)).toEqual(['interval']);
    expect(
      qcriCheck(reading({ interval: { low: 0.6, high: 0.4 } })).issues.map((issue) => issue.field),
    ).toEqual(['interval']);
    expect(
      qcriCheck(reading({ interval: { low: Number.NaN, high: 0.6 } })).issues.map((issue) => issue.field),
    ).toEqual(['interval']);
    expect(
      qcriCheck(reading({ interval: { low: 0.1, high: 0.2 } })).issues.map((issue) => issue.field),
    ).toEqual(['interval']);
    expect(
      qcriCheck(reading({ magnitude: Number.NaN, interval: { low: 0.1, high: 0.2 } })).issues.map(
        (issue) => issue.field,
      ),
    ).toEqual(['magnitude']);
    for (const cost of [
      null,
      { usd: -1, cny: 0, calls: 1 },
      { usd: 1, cny: -1, calls: 1 },
      { usd: 1, cny: 1, calls: 1.5 },
      { usd: 1, cny: 1, calls: -1 },
      { usd: Number.NaN, cny: 1, calls: 1 },
      { usd: 1, cny: Number.NaN, calls: 1 },
    ]) {
      expect(qcriCheck(reading({ cost })).issues.map((issue) => issue.field)).toEqual(['cost']);
    }
  });

  it('checks the card hash and the card-derived fields', () => {
    const tampered = { ...BASE, lane: 'other' };
    expect(qcriCheck(reading({ card: tampered })).issues.map((issue) => issue.field)).toEqual(['harness']);
    expect(qcriCheck(reading({ card: { ...BASE, schema: 'x' } })).issues.map((issue) => issue.field)).toEqual([
      'harness',
    ]);
    const badCard = { ...BASE, datasetVersion: '', scorer: { kind: 'execution', version: '' } } as typeof BASE;
    // The hand-edited fields also fail the hash; the card-derived checks still name each missing item.
    const issues = qcriCheck(reading({ card: badCard })).issues.map((issue) => issue.field);
    expect(issues).toContain('harness');
    expect(issues).toContain('datasetVersion');
    expect(issues).toContain('scorerVersion');
    const noJudge = { ...BASE, judge: undefined } as unknown as typeof BASE;
    const judgeIssues = qcriCheck(reading({ card: noJudge })).issues.map((issue) => issue.field);
    expect(judgeIssues).toContain('judgeHeterogeneity');
    expect(qcriCheck(reading({ rawTrajectoryRef: null })).issues.map((issue) => issue.field)).toEqual([
      'rawTrajectoryRef',
    ]);
    expect(qcriCheck(reading({ metric: 4 as unknown as string })).issues.map((issue) => issue.field)).toEqual([
      'metric',
    ]);
  });
});

describe('harness-card /2', () => {
  function v2Input(overrides: Partial<HarnessCardV2Input> = {}): HarnessCardV2Input {
    return {
      ...input(),
      scorer: { kind: 'evaluator-program', version: EVALUATOR_EVOLUTION_SCORER },
      evaluatorDigest: '0123456789abcdef',
      ...overrides,
    };
  }

  it('builds a canonical /2 card whose hash covers digest, prompt version and calibration', () => {
    const card = harnessCardV2({
      ...v2Input(),
      evaluatorPromptVersion: 'prompt/eval/2',
      calibration: { kappa: 0.8, positionFlipRate: 0.02, n: 60 },
    });
    expect(card.schema).toBe(HARNESS_CARD_SCHEMA_V2);
    expect(card.evaluatorDigest).toBe('0123456789abcdef');
    expect(card.evaluatorPromptVersion).toBe('prompt/eval/2');
    expect(card.calibration).toEqual({ kappa: 0.8, positionFlipRate: 0.02, n: 60 });
    expect(verifyHarnessCard(card)).toBe(true);
    expect(verifyHarnessCard(BASE)).toBe(true);
    const plain = harnessCardV2({
      ...input(),
    });
    expect(plain.schema).toBe(HARNESS_CARD_SCHEMA_V2);
    expect(plain.evaluatorDigest).toBeNull();
    expect(plain.evaluatorPromptVersion).toBeNull();
    expect(plain.calibration).toBeNull();
    expect(verifyHarnessCard(plain)).toBe(true);
    expect(harnessCard(input()).schema).toBe(HARNESS_CARD_SCHEMA);
    expect(card.harnessHash).not.toBe(plain.harnessHash);
    const otherDigest = harnessCardV2(v2Input({ evaluatorDigest: 'fedcba9876543210' }));
    expect(otherDigest.harnessHash).not.toBe(harnessCardV2(v2Input()).harnessHash);
    const otherPrompt = harnessCardV2({ ...v2Input(), evaluatorPromptVersion: 'prompt/eval/3' });
    expect(otherPrompt.harnessHash).not.toBe(harnessCardV2(v2Input()).harnessHash);
    const otherCalibration = harnessCardV2({
      ...v2Input(),
      calibration: { kappa: 0.7, positionFlipRate: 0.02, n: 60 },
    });
    expect(otherCalibration.harnessHash).not.toBe(
      harnessCardV2({ ...v2Input(), calibration: { kappa: 0.8, positionFlipRate: 0.02, n: 60 } }).harnessHash,
    );
    // Two /2 cards whose hashes collide only if every included field matches.
    expect(harnessCardV2({ ...v2Input(), calibration: { kappa: 0.8, positionFlipRate: 0, n: 1 } })).toEqual(
      harnessCardV2({ ...v2Input(), calibration: { kappa: 0.8, positionFlipRate: 0, n: 1 } }),
    );
  });

  it('requires the evaluator digest under the evolution scorer and validates optional fields', () => {
    expect(() => harnessCardV2({ ...v2Input(), evaluatorDigest: undefined })).toThrow(/evaluatorDigest is required/);
    expect(() => harnessCardV2({ ...v2Input(), evaluatorDigest: '' })).toThrow(/evaluatorDigest must be a non-empty string/);
    expect(() => harnessCardV2({ ...v2Input(), evaluatorPromptVersion: ' ' })).toThrow(
      /evaluatorPromptVersion must be a non-empty string/,
    );
    expect(() => harnessCardV2({ ...v2Input(), calibration: null as unknown as HarnessCalibration })).toThrow(
      /calibration must be an object/,
    );
    expect(() => harnessCardV2({ ...v2Input(), calibration: [] as unknown as HarnessCalibration })).toThrow(
      /calibration must be an object/,
    );
    expect(() =>
      harnessCardV2({ ...v2Input(), calibration: { kappa: 1.2, positionFlipRate: 0, n: 1 } }),
    ).toThrow(/calibration.kappa/);
    expect(() =>
      harnessCardV2({ ...v2Input(), calibration: { kappa: Number.NaN, positionFlipRate: 0, n: 1 } }),
    ).toThrow(/calibration.kappa/);
    expect(() =>
      harnessCardV2({ ...v2Input(), calibration: { kappa: 0, positionFlipRate: -0.1, n: 1 } }),
    ).toThrow(/calibration.positionFlipRate/);
    expect(() =>
      harnessCardV2({ ...v2Input(), calibration: { kappa: 0, positionFlipRate: 1.1, n: 1 } }),
    ).toThrow(/calibration.positionFlipRate/);
    expect(() =>
      harnessCardV2({ ...v2Input(), calibration: { kappa: 0, positionFlipRate: 0, n: 0 } }),
    ).toThrow(/calibration.n/);
    expect(() =>
      harnessCardV2({ ...v2Input(), calibration: { kappa: 0, positionFlipRate: 0, n: 1.5 } }),
    ).toThrow(/calibration.n/);
    expect(
      harnessCardV2({ ...v2Input(), calibration: { kappa: -1, positionFlipRate: 1, n: 1 } }).calibration,
    ).toEqual({ kappa: -1, positionFlipRate: 1, n: 1 });
  });

  it('verifies and drifts /2 cards across every extra field and the schema', () => {
    const full = harnessCardV2({
      ...v2Input(),
      evaluatorPromptVersion: 'prompt/eval/2',
      calibration: { kappa: 0.8, positionFlipRate: 0.02, n: 60 },
    });
    const plain = harnessCardV2(input());
    expect(harnessCardDrift(plain, full).fields).toEqual([
      'scorer.kind',
      'scorer.version',
      'evaluatorDigest',
      'evaluatorPromptVersion',
      'calibration.kappa',
      'calibration.positionFlipRate',
      'calibration.n',
    ]);
    expect(harnessCardDrift(full, harnessCardV2({
      ...v2Input(),
      evaluatorPromptVersion: 'prompt/eval/2',
      calibration: { kappa: 0.8, positionFlipRate: 0.02, n: 60 },
    })).same).toBe(true);
    expect(harnessCardDrift(BASE, plain).fields).toEqual(['schema']);
    expect(verifyHarnessCard({ ...full, evaluatorDigest: 'tampered' })).toBe(false);
    expect(verifyHarnessCard({ ...full, schema: 'microglia.harness-card/9' })).toBe(false);
    const missingDigest = { ...harnessCardV2(input()), scorer: { kind: 'evaluator-program', version: EVALUATOR_EVOLUTION_SCORER }, evaluatorDigest: null };
    expect(verifyHarnessCard(missingDigest)).toBe(false);
    expect(verifyHarnessCard({ ...plain, judge: undefined })).toBe(false);
  });

  it('parses /1 and /2 cards, normalises omitted optional fields, and refuses malformed cards', () => {
    expect(parseHarnessCard(JSON.stringify(BASE))).toEqual(BASE);
    const noMemory = harnessCard(input({ memoryLayer: null }));
    expect(parseHarnessCard(noMemory)).toEqual(noMemory);
    const judged = harnessCard(input({ judge: { model: 'openai/gpt-4o', promptVersion: 'judge/1' } }));
    expect(parseHarnessCard(judged)).toEqual(judged);
    const noPromptJudge = harnessCard(input({ model: 'deepseek/deepseek-chat', judge: { model: 'openai/gpt-4o' } }));
    expect(parseHarnessCard(noPromptJudge)).toEqual(noPromptJudge);
    const full = harnessCardV2({
      ...v2Input(),
      evaluatorPromptVersion: 'prompt/eval/2',
      calibration: { kappa: 0.8, positionFlipRate: 0.02, n: 60 },
    });
    expect(parseHarnessCard(full)).toEqual(full);
    const plainV2 = harnessCardV2(input());
    const sparse = { ...plainV2 } as Record<string, unknown>;
    delete sparse['evaluatorDigest'];
    delete sparse['evaluatorPromptVersion'];
    delete sparse['calibration'];
    expect(parseHarnessCard(sparse)).toEqual(plainV2);
    const nullFields = harnessCardV2({ ...v2Input(), evaluatorDigest: '0123456789abcdef' });
    expect(parseHarnessCard(JSON.parse(JSON.stringify(nullFields)))).toEqual(nullFields);
    expect(() => parseHarnessCard('{')).toThrow(/not valid JSON/);
    expect(() => parseHarnessCard(null)).toThrow(/must be an object/);
    expect(() => parseHarnessCard([])).toThrow(/must be an object/);
    expect(() => parseHarnessCard({ ...BASE, schema: 'x' })).toThrow(/unsupported harness card schema/);
    expect(() => parseHarnessCard({ ...BASE, judge: null })).toThrow(/judge must be an object/);
    expect(() => parseHarnessCard({ ...BASE, judge: [] })).toThrow(/judge must be an object/);
    expect(() => parseHarnessCard({ ...BASE, lane: '' })).toThrow(/lane must be a non-empty string/);
    expect(() => parseHarnessCard({ ...BASE, harnessHash: '0'.repeat(16) })).toThrow(/hash does not match/);
    const noDigest = { ...harnessCardV2(input()), scorer: { kind: 'evaluator-program', version: EVALUATOR_EVOLUTION_SCORER }, evaluatorDigest: null };
    expect(() => parseHarnessCard(noDigest)).toThrow(/evaluatorDigest is required/);
    const badJudgeModel = { ...BASE, judge: { kind: 'heterogeneous', judgeModel: '' } };
    expect(() => parseHarnessCard(badJudgeModel)).toThrow(/judge.judgeModel must be a non-empty string/);
  });

  it('grades a /2 card as 9/9 in QCRI', () => {
    const card = harnessCardV2({ ...v2Input(), calibration: { kappa: 0.8, positionFlipRate: 0, n: 60 } });
    expect(qcriCheck(reading({ card }))).toEqual({ passed: 9, of: 9, ok: true, issues: [] });
  });
});
