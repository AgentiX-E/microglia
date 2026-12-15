import { describe, expect, it } from 'vitest';
import {
  CNY_PER_USD,
  FIVE_PP_BAR,
  PUBLIC_MATRIX_SCHEMA,
  buildPublicMatrix,
  costLine,
  matrixLines,
  type ArmInput,
  type ContrastInput,
  type CostLine,
  type DimensionInput,
  type GapInput,
  type MatrixSource,
  type PublicMatrixInput,
} from '../public-matrix.js';
import { harnessCard, type HarnessCard } from '../harness-card.js';

function card(overrides: { lane?: string; model?: string } = {}): HarnessCard {
  return harnessCard({
    lane: overrides.lane ?? 'tau2-retail',
    benchmark: 'tau2-bench retail',
    datasetVersion: 'v1.0.1@fc0055dc4e0a',
    split: 'official+official-swapped (114 tasks)',
    sample: 114,
    arms: ['reference', 'held', 'memory'],
    model: overrides.model ?? 'deepseek/deepseek-flash',
    promptVersion: 'v1.0.1 built-in agent prompt',
    scorer: { kind: 'tau2-reward', version: 'fc0055dc4e0a' },
    judge: { model: 'deepseek/deepseek-flash' },
    sampling: { temperature: 0, seed: 300, trials: 4, k: 4 },
    memoryLayer: 'cortex:SqliteStorage:admit=0.5',
    command: 'gh workflow run host-arms.yml',
  });
}

const CARD = card();
const COST: CostLine = costLine(1.5, 1200, 114);

function arm(overrides: Partial<ArmInput> = {}): ArmInput {
  return {
    id: 'tau2-crossfit/memory',
    lane: 'tau2-retail',
    model: 'deepseek/deepseek-flash',
    arm: 'memory',
    metric: 'pass^4',
    accuracy: 0.75,
    n: 114,
    cost: COST,
    card: CARD,
    rawTrajectoryRef: 'eval/results/history/r315-official-arm-memory.json',
    ...overrides,
  };
}

function contrast(overrides: Partial<ContrastInput> = {}): ContrastInput {
  return {
    id: 'tau2-crossfit/net',
    lane: 'tau2-retail',
    model: 'deepseek/deepseek-flash',
    contrast: 'net (reference -> memory)',
    metric: 'pass^4',
    baselineArm: 'reference',
    candidateArm: 'memory',
    baselineAccuracy: 0.7,
    candidateAccuracy: 0.75,
    deltaPp: 5,
    ciLowPp: -3.5,
    ciHighPp: 13.2,
    p: 0.31,
    mdePp: 12,
    verdict: 'UNRESOLVED',
    cost: COST,
    card: CARD,
    rawTrajectoryRef: 'eval/results/history/r315-official-arm-memory.json',
    ...overrides,
  };
}

function dimension(overrides: Partial<DimensionInput> = {}): DimensionInput {
  return {
    gate: 'compositional-corruption',
    dimension: 'occupancy',
    ablated: 4,
    flipped: 1,
    declaredInert: false,
    ...overrides,
  };
}

function gap(overrides: Partial<GapInput> = {}): GapInput {
  return {
    id: 'gap/locomo',
    lane: 'LoCoMo',
    status: 'not-implemented',
    detail: 'no lane in this repository',
    ...overrides,
  };
}

function source(overrides: Partial<MatrixSource> = {}): MatrixSource {
  return { path: 'eval/results/history/r315-official-arm-memory.json', cost: COST, ...overrides };
}

function shape(overrides: Partial<PublicMatrixInput> = {}): PublicMatrixInput {
  return {
    id: 'poc-public-matrix-test',
    command: 'pnpm eval:public-matrix -- --record poc-public-matrix-test --write',
    sources: [source()],
    arms: [arm()],
    contrasts: [contrast()],
    dimensions: [dimension(), dimension({ gate: 'schema-drift', dimension: 'docs-placement', flipped: 0, declaredInert: true })],
    gaps: [gap()],
    ...overrides,
  };
}

function refusal(overrides: Partial<PublicMatrixInput>, pattern: RegExp): void {
  expect(() => buildPublicMatrix(shape(overrides))).toThrow(pattern);
}

describe('costLine', () => {
  it('converts to both currencies at the planning rate and refuses bad bills', () => {
    const bill = costLine(3.0985, 22647, 114);
    expect(bill).toEqual({ usd: 3.0985, cny: Math.round(3.0985 * CNY_PER_USD * 10000) / 10000, calls: 22647, tasks: 114 });
    expect(CNY_PER_USD).toBe(7.2);
    expect(() => costLine(-1, 1, 1)).toThrow(/cost must be non-negative/);
    expect(() => costLine(1, -1, 1)).toThrow(/cost must be non-negative/);
    expect(() => costLine(1, 1, 0)).toThrow(/cost must be non-negative/);
  });
});

describe('buildPublicMatrix', () => {
  it('assembles a QCRI-complete matrix with census, Wilson interval and noise marks', () => {
    const record = buildPublicMatrix(shape());
    expect(record.schema).toBe(PUBLIC_MATRIX_SCHEMA);
    expect(record.id).toBe('poc-public-matrix-test');
    expect(record.arms).toHaveLength(1);
    expect(record.arms[0]!.interval.low).toBeLessThan(0.75);
    expect(record.arms[0]!.interval.high).toBeGreaterThan(0.75);
    expect(record.arms[0]!.qcri).toEqual({ passed: 9, of: 9, ok: true, issues: [] });
    expect(record.contrasts[0]!.noise).toEqual({
      state: 'unresolved',
      mdePp: 12,
      effectToMde: 0.4167,
      fivePpResolvable: false,
    });
    expect(record.contrasts[0]!.qcri.ok).toBe(true);
    expect(record.dimensions).toHaveLength(2);
    expect(record.dimensions[0]).toMatchObject({
      id: 'compositional-corruption/occupancy',
      flipSharePp: 25,
      decisive: true,
      declaredInert: false,
      cost: { usd: 0, cny: 0, calls: 0 },
      noise: { kind: 'deterministic', mdePp: 0 },
    });
    expect(record.dimensions[1]).toMatchObject({
      id: 'schema-drift/docs-placement',
      flipSharePp: 0,
      decisive: false,
      declaredInert: true,
    });
    expect(record.census).toEqual({
      lanes: [{ lane: 'tau2-retail', arms: 1, contrasts: 1 }],
      rows: 2,
      arms: 1,
      contrasts: 1,
      qcri: { rows: 2, complete: 2, failed: 0 },
      dimensions: 2,
      decisive: 1,
      declaredInert: 1,
      gaps: 1,
      noise: { significant: 0, unresolved: 1, resolvedNull: 0 },
      cost: { usd: 1.5, cny: COST.cny, calls: 1200 },
    });
    const lines = matrixLines(record);
    expect(lines[0]).toContain('arms=1 contrasts=1 qcri=2/2');
    expect(lines[0]).toContain('dimensions=1/2 gaps=1');
    expect(lines[1]).toBe(
      '[matrix] tau2-crossfit/net delta=5.00pp [-3.50, 13.20] p=0.3100 mde=12.00pp UNRESOLVED noise=unresolved',
    );
  });

  it('marks significant, resolved-null and benefit/harm noise states honestly', () => {
    const benefit = buildPublicMatrix(
      shape({
        contrasts: [
          contrast({
            id: 'c/benefit',
            deltaPp: 8,
            ciLowPp: 2,
            ciHighPp: 14,
            mdePp: 6,
            verdict: 'BENEFIT',
          }),
        ],
      }),
    );
    expect(benefit.contrasts[0]!.noise).toEqual({
      state: 'significant',
      mdePp: 6,
      effectToMde: 1.3333,
      fivePpResolvable: false,
    });
    const harm = buildPublicMatrix(
      shape({
        contrasts: [
          contrast({
            id: 'c/harm',
            deltaPp: -8,
            ciLowPp: -14,
            ciHighPp: -2,
            mdePp: 6,
            verdict: 'HARM',
          }),
        ],
      }),
    );
    expect(harm.contrasts[0]!.noise.state).toBe('significant');
    const resolvedNull = buildPublicMatrix(
      shape({
        contrasts: [
          contrast({ id: 'c/null', deltaPp: 0.5, ciLowPp: -1.6, ciHighPp: 2.6, mdePp: 5, verdict: 'UNRESOLVED' }),
        ],
      }),
    );
    expect(resolvedNull.contrasts[0]!.noise).toEqual({
      state: 'resolved-null',
      mdePp: FIVE_PP_BAR,
      effectToMde: 0.1,
      fivePpResolvable: true,
    });
  });

  it('counts lanes across arms and contrasts and sums distinct source bills', () => {
    const bird = card({ lane: 'bird-dev', model: 'deepseek-flash' });
    const record = buildPublicMatrix(
      shape({
        sources: [source(), source({ path: 'eval/results/poc-sota-bird.json', cost: costLine(0.5, 400, 800) })],
        arms: [arm(), arm({ id: 'bird/full', lane: 'bird-dev', model: 'deepseek-flash', card: bird, accuracy: 0.61, n: 800 })],
        contrasts: [
          contrast(),
          contrast({
            id: 'bird/full-vs-none',
            lane: 'bird-dev',
            model: 'deepseek-flash',
            card: bird,
            rawTrajectoryRef: 'eval/results/poc-sota-bird.json#per_case',
          }),
        ],
      }),
    );
    expect(record.census.lanes).toEqual([
      { lane: 'bird-dev', arms: 1, contrasts: 1 },
      { lane: 'tau2-retail', arms: 1, contrasts: 1 },
    ]);
    expect(record.census.cost).toEqual({
      usd: 2,
      cny: Math.round((COST.cny + 3.6) * 10000) / 10000,
      calls: 1600,
    });
    expect(record.census.rows).toBe(4);
  });

  it('opens a lane from a contrast even when no arm row names that lane', () => {
    const locomo = card({ lane: 'locomo', model: 'deepseek-flash' });
    const record = buildPublicMatrix(
      shape({
        contrasts: [
          contrast(),
          contrast({
            id: 'locomo/net',
            lane: 'locomo',
            model: 'deepseek-flash',
            card: locomo,
            rawTrajectoryRef: 'eval/results/poc-locomo.json',
          }),
        ],
      }),
    );
    expect(record.census.lanes).toEqual([
      { lane: 'locomo', arms: 0, contrasts: 1 },
      { lane: 'tau2-retail', arms: 1, contrasts: 1 },
    ]);
    expect(record.census.contrasts).toBe(2);
    expect(record.census.rows).toBe(3);
  });

  it('refuses malformed matrix-level metadata and costs', () => {
    refusal({ id: '' }, /matrix id must be a non-empty string/);
    refusal({ command: ' ' }, /matrix command must be a non-empty string/);
    refusal({ sources: [] }, /sources must be a non-empty list/);
    refusal({ sources: [source({ path: '' })] }, /source path must be a non-empty string/);
    refusal({ sources: [{ path: 'x', cost: null as unknown as CostLine }] }, /cost must be an object/);
    refusal({ sources: [source({ cost: { usd: -1, cny: 0, calls: 0, tasks: 1 } })] }, /cost must be non-negative/);
    refusal({ sources: [source({ cost: { usd: 1, cny: 1, calls: 1.5, tasks: 1 } })] }, /cost must be non-negative/);
    refusal({ sources: [source({ cost: { usd: 1, cny: 1, calls: 1, tasks: 0 } })] }, /cost must be non-negative/);
    refusal({ sources: [source({ cost: { usd: Number.NaN, cny: 1, calls: 1, tasks: 1 } })] }, /cost must be non-negative/);
  });

  it('refuses malformed arms, cards and QCRI-incomplete arm rows', () => {
    refusal({ arms: [arm({ id: '' })] }, /arm id must be a non-empty string/);
    refusal({ arms: [arm(), arm()] }, /duplicate row id/);
    refusal({ arms: [arm({ lane: '' })] }, /lane must be a non-empty string/);
    refusal({ arms: [arm({ model: '' })] }, /model must be a non-empty string/);
    refusal({ arms: [arm({ arm: '' })] }, /arm must be a non-empty string/);
    refusal({ arms: [arm({ metric: '' })] }, /metric must be a non-empty string/);
    refusal({ arms: [arm({ accuracy: 1.5 })] }, /accuracy must be a fraction/);
    refusal({ arms: [arm({ n: 0 })] }, /n must be a positive integer/);
    refusal({ arms: [arm({ card: card({ lane: 'bird-dev' }) })] }, /card lane/);
    refusal({ arms: [arm({ card: card({ model: 'deepseek/deepseek-chat' }) })] }, /card model/);
    refusal({ arms: [arm({ rawTrajectoryRef: '' })] }, /QCRI 8\/9/);
  });

  it('refuses malformed contrasts, impossible verdicts and QCRI-incomplete rows', () => {
    refusal({ contrasts: [contrast({ id: '' })] }, /contrast id must be a non-empty string/);
    refusal({ contrasts: [contrast(), contrast()] }, /duplicate row id/);
    refusal({ contrasts: [contrast({ lane: '' })] }, /lane must be a non-empty string/);
    refusal({ contrasts: [contrast({ model: '' })] }, /model must be a non-empty string/);
    refusal({ contrasts: [contrast({ metric: '' })] }, /metric must be a non-empty string/);
    refusal({ contrasts: [contrast({ contrast: '' })] }, /contrast must be a non-empty string/);
    refusal({ contrasts: [contrast({ baselineArm: '' })] }, /baselineArm must be a non-empty string/);
    refusal({ contrasts: [contrast({ candidateArm: '' })] }, /candidateArm must be a non-empty string/);
    refusal({ contrasts: [contrast({ baselineAccuracy: -0.1 })] }, /baselineAccuracy must be a fraction/);
    refusal({ contrasts: [contrast({ candidateAccuracy: 1.1 })] }, /candidateAccuracy must be a fraction/);
    refusal({ contrasts: [contrast({ deltaPp: Number.NaN })] }, /deltaPp must be a finite number/);
    refusal({ contrasts: [contrast({ ciLowPp: Number.POSITIVE_INFINITY })] }, /ciLowPp must be a finite number/);
    refusal({ contrasts: [contrast({ ciHighPp: Number.NaN })] }, /ciHighPp must be a finite number/);
    refusal({ contrasts: [contrast({ p: 1.2 })] }, /p must be a probability/);
    refusal({ contrasts: [contrast({ mdePp: 0 })] }, /mdePp must be a positive finite number/);
    refusal({ contrasts: [contrast({ ciLowPp: 6, ciHighPp: 4 })] }, /ciLowPp exceeds ciHighPp/);
    refusal({ contrasts: [contrast({ ciLowPp: -4, ciHighPp: 4, deltaPp: 5 })] }, /interval does not contain/);
    refusal({ contrasts: [contrast({ deltaPp: -1, ciLowPp: -5, ciHighPp: 9, verdict: 'BENEFIT' })] }, /BENEFIT must have a positive delta/);
    refusal({ contrasts: [contrast({ deltaPp: 8, ciLowPp: 0, ciHighPp: 14, verdict: 'BENEFIT' })] }, /BENEFIT must have a positive delta/);
    refusal({ contrasts: [contrast({ deltaPp: 8, ciLowPp: 2, ciHighPp: 14, mdePp: 10, verdict: 'BENEFIT' })] }, /BENEFIT must clear its own MDE/);
    refusal({ contrasts: [contrast({ deltaPp: 1, ciLowPp: -8, ciHighPp: 9, verdict: 'HARM' })] }, /HARM must have a negative delta/);
    refusal({ contrasts: [contrast({ deltaPp: -8, ciLowPp: -14, ciHighPp: 1, verdict: 'HARM' })] }, /HARM must have a negative delta/);
    refusal({ contrasts: [contrast({ verdict: 'MAYBE' as unknown as ContrastInput['verdict'] })] }, /unknown verdict/);
    refusal({ contrasts: [contrast({ card: card({ lane: 'bird-dev' }) })] }, /card lane/);
    refusal({ contrasts: [contrast({ card: card({ model: 'deepseek/deepseek-chat' }) })] }, /card model/);
    refusal({ contrasts: [contrast({ rawTrajectoryRef: '' })] }, /QCRI 8\/9/);
  });

  it('refuses malformed dimensions and gaps', () => {
    refusal({ dimensions: [dimension({ gate: '' })] }, /dimension gate must be a non-empty string/);
    refusal({ dimensions: [dimension({ dimension: '' })] }, /dimension name must be a non-empty string/);
    refusal({ dimensions: [dimension(), dimension()] }, /duplicate row id/);
    refusal({ dimensions: [dimension({ ablated: 0 })] }, /ablated must be a positive integer/);
    refusal({ dimensions: [dimension({ flipped: -1 })] }, /flipped must be an integer/);
    refusal({ dimensions: [dimension({ flipped: 5 })] }, /flipped must be an integer/);
    refusal({ dimensions: [dimension({ flipped: 1, declaredInert: true })] }, /contradicts declaredInert/);
    refusal({ dimensions: [dimension({ flipped: 0, declaredInert: false })] }, /contradicts declaredInert/);
    refusal({ gaps: [gap({ id: '' })] }, /gap id must be a non-empty string/);
    refusal({ gaps: [gap(), gap()] }, /duplicate row id/);
    refusal({ gaps: [gap({ lane: '' })] }, /lane must be a non-empty string/);
    refusal({ gaps: [gap({ detail: '' })] }, /detail must be a non-empty string/);
    refusal({ gaps: [gap({ status: 'unknown' as unknown as GapInput['status'] })] }, /unknown gap status/);
  });
});
