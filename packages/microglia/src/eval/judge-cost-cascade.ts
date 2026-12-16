/**
 * R335a implements the cheap-prefilter / composite-scoring / compact-output judge cascade behind a
 * committed fixture. The question this answers is: can a judge keep its verdicts while not paying
 * for an LLM call on every rubric of every check — and can that saving be measured, not asserted?
 *
 * Three tiers, one accounting model:
 *   - cheap-prefilter: a deterministic or cheap-model screen resolves an "obvious" check with no
 *     LLM judge call at all. Reported field practice resolves ~72% of checks this way.
 *   - composite:      the checks that still reach the judge score all rubrics in one call instead
 *     of one call per rubric, so the shared prompt is paid once.
 *   - toon:           the verdict payload is emitted in a compact encoding, cutting output tokens.
 *
 * Every figure is arithmetic over the fixture's per-check token and call counters. The published
 * 72% / 0.4% / 61-71% / 30% numbers live only in a reference field and never decide a verdict.
 * No model, embedding or network call is made: this audits the cascade cost model, not a live run.
 */
import { createHash } from 'node:crypto';

export const JUDGE_COST_CASCADE_SCHEMA = 'microglia.judge-cost-cascade/1';
export const JUDGE_COST_CASCADE_METRIC = 'judge-cost-cascade@3tier@fixture@1';

export type TierId = 'cheap-prefilter' | 'composite' | 'toon';

export type Check = {
  readonly id: string;
  /** Whether the cheap prefilter can resolve this check without an LLM judge. */
  readonly prefilterResolves: boolean;
  /** Whether the prefilter's verdict agrees with the full judge verdict. */
  readonly prefilterAgrees: boolean;
  readonly baselineCalls: number;
  readonly baselineInputTokens: number;
  readonly baselineOutputTokens: number;
  readonly cascadeCalls: number;
  readonly cascadeInputTokens: number;
  readonly cascadeOutputTokens: number;
};

export type JudgeCostCascadeInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly papers: readonly string[];
    readonly reportedPrefilterShare: number;
    readonly reportedVerdictChangePct: number;
    readonly reportedCompositeInputSavingPct: readonly [number, number];
    readonly reportedToonOutputSavingPct: number;
  };
  readonly checks: readonly Check[];
  readonly verdictThresholds: {
    readonly minPrefilterShare: number;
    readonly maxVerdictChangePct: number;
    readonly minInputSavingPct: number;
    readonly minOutputSavingPct: number;
    readonly minCallsSavingPct: number;
  };
};

export type TierMeta = {
  readonly tier: TierId;
  readonly isLlmCall: boolean;
  readonly reportedEffect: string;
};

export type CheckReading = {
  readonly id: string;
  readonly prefilterResolves: boolean;
  readonly prefilterAgrees: boolean;
  readonly baselineCalls: number;
  readonly cascadeCalls: number;
  readonly baselineInputTokens: number;
  readonly cascadeInputTokens: number;
  readonly baselineOutputTokens: number;
  readonly cascadeOutputTokens: number;
  readonly inputSavingPct: number;
  readonly outputSavingPct: number;
};

export type CascadeTotals = {
  readonly prefilterShare: number;
  readonly verdictChangePct: number;
  readonly baselineCalls: number;
  readonly cascadeCalls: number;
  readonly callsSavingPct: number;
  readonly baselineInputTokens: number;
  readonly cascadeInputTokens: number;
  readonly inputSavingPct: number;
  readonly baselineOutputTokens: number;
  readonly cascadeOutputTokens: number;
  readonly outputSavingPct: number;
};

export type CascadeVerdict = {
  readonly prefilterShareMeetsTarget: boolean;
  readonly verdictDeltaWithinTolerance: boolean;
  readonly inputSavingInRange: boolean;
  readonly outputSavingInRange: boolean;
  readonly callsReduce: boolean;
  readonly replicationVerified: boolean;
};

export type JudgeCostCascadeRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly tiers: readonly TierMeta[];
  readonly checks: { readonly readings: readonly CheckReading[] };
  readonly totals: CascadeTotals;
  readonly verdict: CascadeVerdict;
  readonly dimensions: readonly { readonly name: string; readonly status: 'comparable' | 'not-comparable'; readonly reason: string }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

const TIERS: readonly TierMeta[] = [
  { tier: 'cheap-prefilter', isLlmCall: false, reportedEffect: 'resolves ~72% of checks with no judge call (0.4% verdict change)' },
  { tier: 'composite', isLlmCall: true, reportedEffect: 'scores all rubrics in one call, cutting input tokens 61-71%' },
  { tier: 'toon', isLlmCall: true, reportedEffect: 'compact verdict payload, cutting output tokens ~30%' },
];

function round(value: number, dp: number): number {
  const m = 10 ** dp;
  return Math.round(value * m) / m;
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new RangeError(`${label} must be a finite number`);
  return value;
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

function nonNegativeInt(value: unknown, label: string): number {
  if (!Number.isInteger(value) || (value as number) < 0) throw new RangeError(`${label} must be a non-negative integer`);
  return value as number;
}

/** Percentage reduction from a positive baseline to a non-negative cascade value. */
export function savingPct(baseline: number, cascade: number): number {
  if (!(baseline > 0)) throw new RangeError('baseline must be positive');
  if (!(cascade >= 0)) throw new RangeError('cascade must be non-negative');
  return round(((baseline - cascade) / baseline) * 100, 2);
}

/** sha256 of a fixture's bytes. */
export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function validateInput(input: JudgeCostCascadeInput): void {
  if (input.schema !== JUDGE_COST_CASCADE_SCHEMA) throw new RangeError('schema mismatch');
  nonEmpty(input.source.path, 'source.path');
  if (!/^[0-9a-f]{64}$/.test(input.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  if (!Array.isArray(input.checks) || input.checks.length === 0) throw new RangeError('checks must not be empty');
  const t = input.verdictThresholds;
  const share = finite(t.minPrefilterShare, 'minPrefilterShare');
  if (share < 0 || share > 1) throw new RangeError('minPrefilterShare must be in [0,1]');
  finite(t.maxVerdictChangePct, 'maxVerdictChangePct');
  finite(t.minInputSavingPct, 'minInputSavingPct');
  finite(t.minOutputSavingPct, 'minOutputSavingPct');
  finite(t.minCallsSavingPct, 'minCallsSavingPct');
  for (const c of input.checks) {
    nonEmpty(c.id, 'id must be a non-empty string');
    if (typeof c.prefilterResolves !== 'boolean') throw new RangeError('prefilterResolves must be a boolean');
    if (typeof c.prefilterAgrees !== 'boolean') throw new RangeError('prefilterAgrees must be a boolean');
    const bc = nonNegativeInt(c.baselineCalls, 'baselineCalls');
    if (!(bc > 0)) throw new RangeError('baselineCalls must be a positive integer');
    nonNegativeInt(c.baselineInputTokens, 'baselineInputTokens');
    nonNegativeInt(c.baselineOutputTokens, 'baselineOutputTokens');
    const cc = nonNegativeInt(c.cascadeCalls, 'cascadeCalls');
    nonNegativeInt(c.cascadeInputTokens, 'cascadeInputTokens');
    nonNegativeInt(c.cascadeOutputTokens, 'cascadeOutputTokens');
    if (cc > bc) throw new RangeError('cascadeCalls must not exceed baselineCalls');
  }
}

export function buildJudgeCostCascade(input: JudgeCostCascadeInput): JudgeCostCascadeRecord {
  validateInput(input);
  const readings: CheckReading[] = input.checks.map((c) => ({
    id: c.id,
    prefilterResolves: c.prefilterResolves,
    prefilterAgrees: c.prefilterAgrees,
    baselineCalls: c.baselineCalls,
    cascadeCalls: c.cascadeCalls,
    baselineInputTokens: c.baselineInputTokens,
    cascadeInputTokens: c.cascadeInputTokens,
    baselineOutputTokens: c.baselineOutputTokens,
    cascadeOutputTokens: c.cascadeOutputTokens,
    inputSavingPct: savingPct(c.baselineInputTokens, c.cascadeInputTokens),
    outputSavingPct: savingPct(c.baselineOutputTokens, c.cascadeOutputTokens),
  }));

  const n = readings.length;
  const sum = (pick: (r: CheckReading) => number): number => readings.reduce((acc, r) => acc + pick(r), 0);
  const prefilterShare = round(readings.filter((r) => r.prefilterResolves).length / n, 4);
  // A verdict change happens only when the prefilter resolves a check but disagrees with the full judge.
  const verdictChangePct = round((readings.filter((r) => r.prefilterResolves && !r.prefilterAgrees).length / n) * 100, 2);
  const baselineCalls = sum((r) => r.baselineCalls);
  const cascadeCalls = sum((r) => r.cascadeCalls);
  const baselineInputTokens = sum((r) => r.baselineInputTokens);
  const cascadeInputTokens = sum((r) => r.cascadeInputTokens);
  const baselineOutputTokens = sum((r) => r.baselineOutputTokens);
  const cascadeOutputTokens = sum((r) => r.cascadeOutputTokens);

  const totals: CascadeTotals = {
    prefilterShare,
    verdictChangePct,
    baselineCalls,
    cascadeCalls,
    callsSavingPct: savingPct(baselineCalls, cascadeCalls),
    baselineInputTokens,
    cascadeInputTokens,
    inputSavingPct: savingPct(baselineInputTokens, cascadeInputTokens),
    baselineOutputTokens,
    cascadeOutputTokens,
    outputSavingPct: savingPct(baselineOutputTokens, cascadeOutputTokens),
  };

  const t = input.verdictThresholds;
  const prefilterShareMeetsTarget = prefilterShare >= t.minPrefilterShare;
  const verdictDeltaWithinTolerance = verdictChangePct <= t.maxVerdictChangePct;
  const inputSavingInRange = totals.inputSavingPct >= t.minInputSavingPct;
  const outputSavingInRange = totals.outputSavingPct >= t.minOutputSavingPct;
  const callsReduce = cascadeCalls < baselineCalls;
  const finalVerdict: CascadeVerdict = {
    prefilterShareMeetsTarget,
    verdictDeltaWithinTolerance,
    inputSavingInRange,
    outputSavingInRange,
    callsReduce,
    replicationVerified: prefilterShareMeetsTarget && verdictDeltaWithinTolerance
      && inputSavingInRange && outputSavingInRange && callsReduce,
  };

  return {
    schema: JUDGE_COST_CASCADE_SCHEMA,
    metric: JUDGE_COST_CASCADE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    tiers: TIERS,
    checks: { readings },
    totals,
    verdict: finalVerdict,
    dimensions: [
      { name: 'within-fixture cascade comparison', status: 'comparable', reason: 'All checks are costed under one baseline and one cascade model from the same fixture bytes.' },
      { name: 'published 72/0.4/61-71/30 figures', status: 'not-comparable', reason: 'Reported field numbers come from other harnesses and are reference only, never a verdict input.' },
      { name: 'prefilter agreement vs model quality', status: 'not-comparable', reason: 'A fixture boolean records agreement; this audits cost accounting, not judge accuracy on real data.' },
    ],
    notes: [
      'cheap-prefilter resolves obvious checks with no LLM judge call; composite scores all rubrics in one call; toon compacts the verdict payload.',
      'verdictChangePct counts prefilter-resolved checks whose prefilter verdict disagrees with the full judge.',
      'All savings are arithmetic over per-check call and token counters; no model or network call is made.',
    ],
    limitations: [
      'The checks are deterministic teaching fixtures, not a live judge run on JudgeBench or RM-Bench.',
      'The published field figures are a reference field and are not remeasured here.',
      'Cost is counted in calls and tokens, not currency; a rate card is applied downstream by cost.ts.',
    ],
  };
}

export function checkJudgeCostCascade(record: JudgeCostCascadeRecord, input: JudgeCostCascadeInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  const expected = buildJudgeCostCascade(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function judgeCostCascadeLines(record: JudgeCostCascadeRecord): string[] {
  const v = record.verdict;
  const t = record.totals;
  const status = (b: boolean): string => (b ? 'true' : 'false');
  return [
    `metric: ${record.metric}`,
    `prefilter share meets target: ${status(v.prefilterShareMeetsTarget)}`,
    `verdict delta within tolerance: ${status(v.verdictDeltaWithinTolerance)}`,
    `input saving in range: ${status(v.inputSavingInRange)}`,
    `output saving in range: ${status(v.outputSavingInRange)}`,
    `calls reduce: ${status(v.callsReduce)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
    `prefilter share: ${t.prefilterShare}`,
    `verdict change: ${t.verdictChangePct}%`,
    `calls: ${t.baselineCalls} -> ${t.cascadeCalls} (saving ${t.callsSavingPct}%)`,
    `calls saving: ${t.callsSavingPct}%`,
    `input tokens: ${t.baselineInputTokens} -> ${t.cascadeInputTokens} (saving ${t.inputSavingPct}%)`,
    `input saving: ${t.inputSavingPct}%`,
    `output tokens: ${t.baselineOutputTokens} -> ${t.cascadeOutputTokens} (saving ${t.outputSavingPct}%)`,
    `output saving: ${t.outputSavingPct}%`,
    `checks: ${record.checks.readings.length}`,
  ];
}
