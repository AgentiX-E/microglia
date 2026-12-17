import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { MicrogliaError } from '../../protocol/index.js';
import {
  JUDGE_VARIANCE_DECOMPOSITION_SCHEMA,
  JUDGE_VARIANCE_DECOMPOSITION_METRIC,
  buildJudgeVarianceDecomposition,
  checkJudgeVarianceDecomposition,
  judgeVarianceDecompositionLines,
  kappaDeflationPp,
  testRetestAlpha,
  positionFlipRate,
  positionBias,
  maxRankShift,
  consistencyBiasParadox,
  ppiCorrection,
  signalToNoiseMargin,
  judgeTrusted,
  round4,
  sha256Hex,
  type JudgeVarianceInput,
  type LabelMap,
  type PositionPair,
} from '../judge-variance-decomposition.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(
  readFileSync(resolve(here, '../../../../../eval/fixtures/judge-variance-decomposition.json'), 'utf8'),
) as JudgeVarianceInput;

function clone(): JudgeVarianceInput {
  return JSON.parse(JSON.stringify(fixture)) as JudgeVarianceInput;
}

const labels = (obj: Record<string, boolean>): LabelMap => Object.freeze({ ...obj });

describe('judge-variance-decomposition pure functions', () => {
  it('round4 rounds to four decimals', () => {
    expect(round4(0.823529)).toBe(0.8235);
    expect(round4(23)).toBe(23);
  });

  it('kappaDeflationPp is exact-match minus kappa in points', () => {
    expect(kappaDeflationPp(0.84, 0.61)).toBe(23);
    expect(kappaDeflationPp(0.5, 0.5)).toBe(0);
  });

  it('testRetestAlpha equals chance-corrected agreement over shared items', () => {
    const map = fixture.raterMatrices;
    const a = labels(map[0]!.labels as Record<string, boolean>);
    const b = labels(map[1]!.labels as Record<string, boolean>);
    expect(testRetestAlpha(a, b)).toBe(0.8235);
  });

  it('testRetestAlpha ignores items not shared by both raters', () => {
    const a = labels({ m01: true, m02: true, onlyA: true });
    const b = labels({ m01: true, m02: true });
    // Only m01 and m02 are shared, and both raters are constant true there: chance agreement is total.
    expect(testRetestAlpha(a, b)).toBeUndefined();
  });

  it('testRetestAlpha returns undefined when there are no shared items', () => {
    expect(testRetestAlpha(labels({ a: true }), labels({ b: false }))).toBeUndefined();
  });

  it('positionFlipRate counts AB/BA disagreements', () => {
    expect(positionFlipRate(fixture.positionPairs)).toBe(0.0833);
  });

  it('positionFlipRate rejects an empty pair set', () => {
    expect(() => positionFlipRate([])).toThrow(RangeError);
  });

  it('positionBias is |P(AB=true) - 0.5|', () => {
    expect(positionBias(fixture.positionPairs)).toBe(0.0833);
  });

  it('positionBias rejects an empty pair set', () => {
    expect(() => positionBias([])).toThrow(RangeError);
  });

  it('maxRankShift is the largest per-judge position displacement', () => {
    expect(maxRankShift(fixture.rankLists.protocolA, fixture.rankLists.protocolB)).toBe(1);
  });

  it('maxRankShift ignores judges absent from one list', () => {
    expect(maxRankShift(['a', 'b', 'c'], ['c', 'b', 'a', 'extra'])).toBe(2);
  });

  it('maxRankShift rejects an empty list', () => {
    expect(() => maxRankShift([], ['a'])).toThrow(RangeError);
  });

  it('consistencyBiasParadox fires only when both alpha and bias are high', () => {
    expect(consistencyBiasParadox(0.97, 0.12, 0.95, 0.1)).toBe(true);
    expect(consistencyBiasParadox(0.97, 0.05, 0.95, 0.1)).toBe(false);
    expect(consistencyBiasParadox(0.8, 0.12, 0.95, 0.1)).toBe(false);
  });

  it('ppiCorrection subtracts the expert residual and builds a CI', () => {
    const c = ppiCorrection(fixture.ppi);
    expect(c.corrected).toBe(0.69);
    expect(c.halfWidth).toBe(0.0438);
    expect(c.ciLow).toBe(0.6462);
    expect(c.ciHigh).toBe(0.7338);
  });

  it('ppiCorrection rejects non-finite and out-of-range inputs', () => {
    expect(() => ppiCorrection({ ...fixture.ppi, judgeMean: Number.NaN })).toThrow(RangeError);
    expect(() => ppiCorrection({ ...fixture.ppi, nExpert: 0 })).toThrow(RangeError);
    expect(() => ppiCorrection({ ...fixture.ppi, expertDisagreement: -1 })).toThrow(RangeError);
  });

  it('signalToNoiseMargin divides net gain by the detectable floor', () => {
    expect(signalToNoiseMargin(fixture.signal)).toBe(1.5691);
  });

  it('signalToNoiseMargin rejects a non-positive detectable floor', () => {
    expect(() => signalToNoiseMargin({ ...fixture.signal, meanDetectablePp: 0 })).toThrow(RangeError);
  });

  it('judgeTrusted requires all component gates', () => {
    expect(judgeTrusted(true, true, true, true)).toBe(true);
    expect(judgeTrusted(true, true, true, false)).toBe(false);
  });
});

describe('judge-variance-decomposition build and verdicts', () => {
  it('builds a replication-verified record from the fixture', () => {
    const record = buildJudgeVarianceDecomposition(fixture);
    expect(record.schema).toBe(JUDGE_VARIANCE_DECOMPOSITION_SCHEMA);
    expect(record.verdict.replicationVerified).toBe(true);
    expect(Object.values(record.verdict).every((v) => v === true)).toBe(true);
    expect(record.protocol.deflationPp).toBe(23);
    expect(record.protocol.testRetestAlpha).toBe(0.8235);
    expect(record.protocol.positionFlipRate).toBe(0.0833);
    expect(record.signal.margin).toBe(1.5691);
  });

  it('flags kappa deflation detected (raw agreement overstates discrimination)', () => {
    const record = buildJudgeVarianceDecomposition(fixture);
    expect(record.verdict.deflationDetected).toBe(true);
    expect(record.verdict.deflationWithinBudget).toBe(true);
  });

  it('FLIP: raw agreement equal to kappa makes deflation undetected', () => {
    const input = clone();
    input.agreement = { exactMatch: 0.61, kappa: 0.61, n: 12 };
    const record = buildJudgeVarianceDecomposition(input);
    expect(record.verdict.deflationDetected).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('FLIP: deflation above budget fails deflationWithinBudget', () => {
    const input = clone();
    input.agreement = { exactMatch: 0.99, kappa: 0.2, n: 12 };
    const record = buildJudgeVarianceDecomposition(input);
    expect(record.verdict.deflationWithinBudget).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('FLIP: an unreliable test-retest fails testRetestReliable', () => {
    const input = clone();
    // Make run-2 disagree on many items, dropping alpha below the floor.
    const run2 = input.raterMatrices[1]!.labels as Record<string, boolean>;
    for (const k of ['m01', 'm02', 'm04', 'm06', 'm09', 'm11']) run2[k] = !run2[k];
    const record = buildJudgeVarianceDecomposition(input);
    expect(record.protocol.testRetestAlpha).toBeLessThan(0.8);
    expect(record.verdict.testRetestReliable).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('FLIP: a committee below the kappa floor fails committeeReliable', () => {
    const input = clone();
    const comm = input.raterMatrices[2]!.labels as Record<string, boolean>;
    for (const k of ['m01', 'm02', 'm03', 'm05', 'm06', 'm08', 'm09', 'm10']) comm[k] = !comm[k];
    const record = buildJudgeVarianceDecomposition(input);
    expect(record.verdict.committeeReliable).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('FLIP: many position flips fail positionStable', () => {
    const input = clone();
    input.positionPairs = input.positionPairs.map((p, i) => ({ ...p, ba: i % 2 === 0 ? !p.ab : p.ba }));
    const record = buildJudgeVarianceDecomposition(input);
    expect(record.protocol.positionFlipRate).toBeGreaterThan(0.1);
    expect(record.verdict.positionStable).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('FLIP: a large cross-protocol rank shift fails rankStable', () => {
    const input = clone();
    input.rankLists = { protocolA: ['a', 'b', 'c', 'd', 'e'], protocolB: ['e', 'd', 'c', 'b', 'a'] };
    const record = buildJudgeVarianceDecomposition(input);
    expect(record.protocol.maxRankShift).toBe(4);
    expect(record.verdict.rankStable).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('FLIP: high alpha with high position bias fires the paradox', () => {
    const input = clone();
    // Raise test-retest reliability to the paradox zone by making both runs identical.
    const a = input.raterMatrices[0]!.labels as Record<string, boolean>;
    const b = input.raterMatrices[1]!.labels as Record<string, boolean>;
    for (const k of Object.keys(a)) b[k] = a[k]!;
    // Raise position bias above threshold by making AB almost always true.
    input.positionPairs = input.positionPairs.map((p) => ({ ...p, ab: true }));
    const record = buildJudgeVarianceDecomposition(input);
    expect(record.verdict.noConsistencyBiasParadox).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('FLIP: a net gain within the detectable floor fails signalExceedsNoise', () => {
    const input = clone();
    input.signal = { ...input.signal, netGainPp: 15.0 };
    const record = buildJudgeVarianceDecomposition(input);
    expect(record.verdict.signalExceedsNoise).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('FLIP: a wide PPI interval fails ppiIntervalTight', () => {
    const input = clone();
    input.ppi = { ...input.ppi, nExpert: 20 };
    const record = buildJudgeVarianceDecomposition(input);
    expect(record.verdict.ppiIntervalTight).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });
});

describe('judge-variance-decomposition validation, check and lines', () => {
  it('refuses a schema mismatch', () => {
    const input = clone();
    (input as unknown as { schema: string }).schema = 'wrong';
    expect(() => buildJudgeVarianceDecomposition(input)).toThrow(RangeError);
  });

  it('refuses a malformed source sha256', () => {
    const input = clone();
    input.source = { ...input.source, sha256: 'not-a-digest' };
    expect(() => buildJudgeVarianceDecomposition(input)).toThrow(RangeError);
  });

  it('refuses a domain-specific schema leak', () => {
    const input = clone();
    (input as unknown as { note: string }).note = 'this lane judges nl2sql queries';
    expect(() => buildJudgeVarianceDecomposition(input)).toThrow(MicrogliaError);
  });

  it('refuses thresholds out of range', () => {
    const input = clone();
    input.thresholds = { ...input.thresholds, minTestRetestAlpha: 1.5 };
    expect(() => buildJudgeVarianceDecomposition(input)).toThrow(RangeError);
  });

  it('refuses duplicate rater ids', () => {
    const input = clone();
    input.raterMatrices = [input.raterMatrices[0]!, { ...input.raterMatrices[0]! }];
    expect(() => buildJudgeVarianceDecomposition(input)).toThrow(RangeError);
  });

  it('check passes for the exact record and fails on drift', () => {
    const record = buildJudgeVarianceDecomposition(fixture);
    expect(() => checkJudgeVarianceDecomposition(record, fixture)).not.toThrow();
    const drifted = JSON.parse(JSON.stringify(record));
    drifted.protocol.testRetestAlpha = 0.1;
    expect(() => checkJudgeVarianceDecomposition(drifted, fixture)).toThrow(RangeError);
  });

  it('check refuses a record schema mismatch', () => {
    const record = JSON.parse(JSON.stringify(buildJudgeVarianceDecomposition(fixture)));
    record.schema = 'other';
    expect(() => checkJudgeVarianceDecomposition(record, fixture)).toThrow(RangeError);
  });

  it('lines carry every verdict and the replication status', () => {
    const lines = judgeVarianceDecompositionLines(buildJudgeVarianceDecomposition(fixture));
    const joined = lines.join('\n');
    expect(joined).toContain('kappa deflation: 23pp');
    expect(joined).toContain('test-retest alpha: 0.8235');
    expect(joined).toContain('position flip rate: 0.0833');
    expect(joined).toContain('signal/noise margin: 1.5691');
    expect(joined).toContain('replication verified: true');
  });

  it('lines report FALSIFIED when replication fails', () => {
    const input = clone();
    input.signal = { ...input.signal, netGainPp: 1 };
    const lines = judgeVarianceDecompositionLines(buildJudgeVarianceDecomposition(input));
    expect(lines.join('\n')).toContain('replication verified: FALSIFIED');
  });

  it('source sha256 matches the committed real artefact', () => {
    const bytes = readFileSync(resolve(here, '../../../../../eval/results/history/alfworld-r323-reading.json'));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(fixture.source.sha256);
  });

  it('sha256Hex matches node crypto for arbitrary bytes', () => {
    const bytes = Buffer.from('judge-variance', 'utf8');
    expect(sha256Hex(bytes)).toBe(createHash('sha256').update(bytes).digest('hex'));
  });

  it('kappaDeflationPp rejects non-finite inputs', () => {
    expect(() => kappaDeflationPp(Number.NaN, 0.5)).toThrow(RangeError);
    expect(() => kappaDeflationPp(0.8, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it('signalToNoiseMargin rejects non-finite net gain', () => {
    expect(() => signalToNoiseMargin({ ...fixture.signal, netGainPp: Number.NaN })).toThrow(RangeError);
  });

  it('ppiCorrection rejects a non-integer nExpert and out-of-range means', () => {
    expect(() => ppiCorrection({ ...fixture.ppi, nExpert: 1.5 })).toThrow(RangeError);
    expect(() => ppiCorrection({ ...fixture.ppi, expertResidualMean: Number.POSITIVE_INFINITY })).toThrow(RangeError);
  });

  it('refuses fewer than two rater matrices and malformed labels', () => {
    const one = clone();
    one.raterMatrices = [one.raterMatrices[0]!];
    expect(() => buildJudgeVarianceDecomposition(one)).toThrow(RangeError);
    const malformed = clone();
    (malformed.raterMatrices[0] as unknown as { labels: unknown }).labels = null;
    expect(() => buildJudgeVarianceDecomposition(malformed)).toThrow(RangeError);
  });

  it('refuses empty positionPairs and malformed rankLists', () => {
    const noPairs = clone();
    noPairs.positionPairs = [];
    expect(() => buildJudgeVarianceDecomposition(noPairs)).toThrow(RangeError);
    const badRanks = clone();
    (badRanks as unknown as { rankLists: unknown }).rankLists = { protocolA: 'not-a-list', protocolB: [] };
    expect(() => buildJudgeVarianceDecomposition(badRanks)).toThrow(RangeError);
  });

  it('refuses an empty rater name and out-of-range thresholds', () => {
    const emptyName = clone();
    emptyName.raterMatrices = [{ rater: '', labels: { m01: true } }, emptyName.raterMatrices[1]!];
    expect(() => buildJudgeVarianceDecomposition(emptyName)).toThrow(RangeError);
    const badT = clone();
    badT.thresholds = { ...badT.thresholds, minCommitteeKappa: 2 };
    expect(() => buildJudgeVarianceDecomposition(badT)).toThrow(RangeError);
  });

  it('check refuses a non-object record', () => {
    expect(() => checkJudgeVarianceDecomposition(null as unknown as JudgeVarianceRecord, fixture)).toThrow(RangeError);
  });

  it('ppiCorrection rejects a non-integer or non-positive nJudge', () => {
    expect(() => ppiCorrection({ ...fixture.ppi, nJudge: 0 })).toThrow(RangeError);
    expect(() => ppiCorrection({ ...fixture.ppi, nJudge: 1.5 })).toThrow(RangeError);
  });

  it('refuses a non-number threshold (typeof guard)', () => {
    const input = clone();
    (input.thresholds as unknown as { minSignalMarginNoise: unknown }).minSignalMarginNoise = 'high';
    expect(() => buildJudgeVarianceDecomposition(input)).toThrow(RangeError);
  });

  it('refuses a non-integer or non-positive agreement sample size', () => {
    const badN = clone();
    badN.agreement = { ...badN.agreement, n: 0 };
    expect(() => buildJudgeVarianceDecomposition(badN)).toThrow(RangeError);
    const fracN = clone();
    fracN.agreement = { ...fracN.agreement, n: 1.5 };
    expect(() => buildJudgeVarianceDecomposition(fracN)).toThrow(RangeError);
  });

  it('falls back to the repeat rater when no committee matrix is present', () => {
    const input = clone();
    input.raterMatrices = [input.raterMatrices[0]!, input.raterMatrices[1]!];
    const record = buildJudgeVarianceDecomposition(input);
    expect(record.protocol.committeeKappa).toBe(record.protocol.testRetestAlpha);
  });

  it('honours an explicit custom metric', () => {
    const input = clone();
    input.metric = 'custom@judge-protocol@1';
    expect(buildJudgeVarianceDecomposition(input).metric).toBe('custom@judge-protocol@1');
  });

  it('uses the default metric when the fixture omits one', () => {
    const input = clone();
    delete (input as { metric?: string }).metric;
    expect(buildJudgeVarianceDecomposition(input).metric).toBe(JUDGE_VARIANCE_DECOMPOSITION_METRIC);
  });

  it('lines show n/a when test-retest and committee kappa are not estimable', () => {
    const input = clone();
    const a = input.raterMatrices[0]!.labels as Record<string, boolean>;
    const b = input.raterMatrices[1]!.labels as Record<string, boolean>;
    const c = input.raterMatrices[2]!.labels as Record<string, boolean>;
    for (const k of Object.keys(a)) { a[k] = true; b[k] = true; c[k] = true; }
    const lines = judgeVarianceDecompositionLines(buildJudgeVarianceDecomposition(input));
    const joined = lines.join('\n');
    expect(joined).toContain('test-retest alpha: n/a');
    expect(joined).toContain('committee kappa: n/a');
  });
});
