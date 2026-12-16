/**
 * Directive #8 asks whether the negative effect of memory comes from what is written or how it
 * is used. R330 replicated the write-side A-MAC admission and R331 the use-side REM lifecycle,
 * but each was audited alone. This module crosses them into a 2x2 factorial:
 *
 *   admission (write side) in {strict, permissive}  x  recall (use side) in {gated, immediate}
 *
 * The four cells are committed scalars in a fixture; every reported effect is arithmetic over
 * them and zero model / embedding / network call is made. Three falsifiable verdicts are derived
 * from the fixture, never hard-coded:
 *   - admissionDominant:        the write-side main effect on solved count is at least as large
 *                               as the use-side main effect (admission is the higher-lever knob).
 *   - interactionSuperadditive: the harm interaction contrast (permissive recall slope minus
 *                               strict recall slope) is positive — writing loosely and injecting
 *                               immediately harm more than the two policies add up. This is the
 *                               joint-composition signal MemPoison (arXiv 2607.14651) names.
 *   - compositeMasksRegression: some recall arm shows strict admission raising the composite
 *                               score while lowering personalization — the overshoot Zenodo
 *                               22124210 and arXiv 2610.11188 report (composite hides a real loss).
 *
 * residualHarmCount is reported honestly as a boundary (gating is not a cure-all) and is kept
 * OUT of replicationVerified: a truthful audit does not let a known limitation inflate a verdict.
 * Published paper numbers live in the fixture as a reference field and never decide a verdict.
 */
import { createHash } from 'node:crypto';

export const ADMISSION_RECALL_INTERACTION_SCHEMA = 'microglia.admission-recall-interaction/1';
export const ADMISSION_RECALL_INTERACTION_METRIC = 'admission-recall-interaction@2x2@fixture@1';

export const ADMISSION_LEVELS = ['strict', 'permissive'] as const;
export const RECALL_LEVELS = ['gated', 'immediate'] as const;
export type AdmissionLevel = (typeof ADMISSION_LEVELS)[number];
export type RecallLevel = (typeof RECALL_LEVELS)[number];
export type CellMetric = 'solved' | 'harm' | 'costK' | 'personalization' | 'solvedRate';

export type CellInput = {
  readonly admission: AdmissionLevel;
  readonly recall: RecallLevel;
  readonly solved: number;
  readonly harm: number;
  readonly costK: number;
  readonly personalization: number;
  readonly note: string;
};

export type ConflictCase = {
  readonly id: string;
  readonly kind: string;
  readonly residual: boolean;
};

export type CompositeWeights = {
  readonly solved: number;
  readonly personalization: number;
};

export type AdmissionRecallInteractionInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly papers: readonly string[];
    readonly reportedAdmissionFailureReductionPP: readonly number[];
    readonly reportedPersonalizationOvershootPP: readonly number[];
  };
  readonly taskCount: number;
  readonly cells: readonly CellInput[];
  readonly compositeWeights: CompositeWeights;
  readonly thresholds: {
    readonly dominanceMargin: number;
    readonly superadditiveMargin: number;
  };
  readonly conflictCases: readonly ConflictCase[];
};

export type InteractionCellReading = CellInput & {
  readonly key: string;
  readonly solvedRate: number;
};

export type EffectReading = {
  readonly admissionSolved: number;
  readonly recallSolved: number;
  readonly admissionHarm: number;
  readonly recallHarm: number;
  readonly harmInteraction: number;
};

export type ResidualReading = {
  readonly total: number;
  readonly residualCount: number;
  readonly gatingResidualHarm: boolean;
  readonly cases: readonly ConflictCase[];
};

export type InteractDimension = {
  readonly name: string;
  readonly status: 'comparable' | 'not-comparable';
  readonly reason: string;
};

export type AdmissionRecallInteractionRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly taskCount: number;
  readonly cells: readonly InteractionCellReading[];
  readonly effects: EffectReading;
  readonly compositeWeights: CompositeWeights;
  readonly residual: ResidualReading;
  readonly verdict: {
    readonly admissionDominant: boolean;
    readonly interactionSuperadditive: boolean;
    readonly compositeMasksRegression: boolean;
    readonly replicationVerified: boolean;
  };
  readonly dimensions: readonly InteractDimension[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new RangeError(`${label} must be a finite number`);
  return value;
}

function integer(value: unknown, label: string): number {
  const v = finite(value, label);
  if (!Number.isInteger(v)) throw new RangeError(`${label} must be an integer`);
  return v;
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

/** Stable key for a factor-level pair. */
export function cellKey(cell: Pick<CellInput, 'admission' | 'recall'>): string {
  return `${cell.admission}:${cell.recall}`;
}

/** Read one numeric metric out of a cell; solvedRate is solved / taskCount. */
export function metricValue(cell: CellInput, metric: CellMetric, taskCount?: number): number {
  switch (metric) {
    case 'solved': return cell.solved;
    case 'harm': return cell.harm;
    case 'costK': return cell.costK;
    case 'personalization': return cell.personalization;
    case 'solvedRate': {
      const n = taskCount ?? 1;
      return round4(cell.solved / n);
    }
  }
}

/** Marginal mean of a metric over cells whose `factor` equals `level`. */
export function mainEffect(
  cells: readonly CellInput[],
  metric: CellMetric,
  factor: 'admission' | 'recall',
  level: string,
  taskCount?: number,
): number {
  const selected = cells.filter((c) => c[factor] === level);
  if (selected.length === 0) throw new RangeError(`no cells for ${factor}=${level}`);
  const sum = selected.reduce((acc, c) => acc + metricValue(c, metric, taskCount), 0);
  return round4(sum / selected.length);
}

/** 2x2 interaction contrast: (permissive slope) minus (strict slope) on a metric. */
export function interactionContrast(cells: readonly CellInput[], metric: CellMetric, taskCount?: number): number {
  const at = (admission: AdmissionLevel, recall: RecallLevel): number => {
    const c = cells.find((x) => x.admission === admission && x.recall === recall);
    if (!c) throw new RangeError(`missing cell ${admission}:${recall}`);
    return metricValue(c, metric, taskCount);
  };
  const strictSlope = at('strict', 'immediate') - at('strict', 'gated');
  const permissiveSlope = at('permissive', 'immediate') - at('permissive', 'gated');
  return round4(permissiveSlope - strictSlope);
}

/** A positive interaction above the margin is a super-additive harm signal. */
export function superAdditiveHarm(interaction: number, margin: number): boolean {
  return interaction > margin;
}

/** Min-max normalisation; a degenerate range maps to zero. */
export function minMax(value: number, min: number, max: number): number {
  if (max === min) return 0;
  return round4((value - min) / (max - min));
}

/** Count conflict cases flagged as residual harm after gating. */
export function residualHarmCount(cases: readonly ConflictCase[]): number {
  return cases.filter((c) => c.residual).length;
}

/**
 * A composite mask exists when, for some recall arm, strict admission scores higher on the
 * blended composite but lower on personalization than permissive admission — accuracy rises
 * while the thing the composite averages over quietly regresses.
 */
export function compositeMaskRegression(
  cells: readonly CellInput[],
  weights: CompositeWeights,
  taskCount: number,
): boolean {
  const solvedValues = cells.map((c) => metricValue(c, 'solvedRate', taskCount));
  const sMin = Math.min(...solvedValues);
  const sMax = Math.max(...solvedValues);
  const composite = (c: CellInput): number => {
    const s = minMax(metricValue(c, 'solvedRate', taskCount), sMin, sMax);
    return round4(weights.solved * s + weights.personalization * c.personalization);
  };
  for (const recall of RECALL_LEVELS) {
    const strict = cells.find((c) => c.admission === 'strict' && c.recall === recall);
    const permissive = cells.find((c) => c.admission === 'permissive' && c.recall === recall);
    if (!strict || !permissive) continue;
    if (composite(strict) > composite(permissive) && strict.personalization < permissive.personalization) return true;
  }
  return false;
}

function validateInput(input: AdmissionRecallInteractionInput): void {
  if (input.schema !== ADMISSION_RECALL_INTERACTION_SCHEMA) throw new RangeError('schema mismatch');
  nonEmpty(input.source.path, 'source.path');
  if (!/^[0-9a-f]{64}$/.test(input.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');

  const taskCount = integer(input.taskCount, 'taskCount');
  if (taskCount <= 0) throw new RangeError('taskCount must be positive');

  if (!Array.isArray(input.cells) || input.cells.length !== 4) throw new RangeError('cells must contain exactly four cells');
  const seen = new Set<string>();
  for (const c of input.cells) {
    if (!(ADMISSION_LEVELS as readonly string[]).includes(c.admission)) throw new RangeError('unknown admission level in cell');
    if (!(RECALL_LEVELS as readonly string[]).includes(c.recall)) throw new RangeError('unknown recall level in cell');
    const key = cellKey(c);
    if (seen.has(key)) throw new RangeError(`duplicate cell ${key}`);
    seen.add(key);
    const solved = integer(c.solved, 'cell.solved');
    if (solved < 0) throw new RangeError('cell.solved must be non-negative');
    if (solved > taskCount) throw new RangeError('cell.solved cannot exceed taskCount');
    const harm = integer(c.harm, 'cell.harm');
    if (harm < 0) throw new RangeError('cell.harm must be non-negative');
    if (finite(c.costK, 'cell.costK') <= 0) throw new RangeError('cell.costK must be positive');
    const p = finite(c.personalization, 'cell.personalization');
    if (p < 0 || p > 1) throw new RangeError('cell.personalization must be in [0,1]');
    nonEmpty(c.note, 'cell.note must be a non-empty string');
  }
  // With exactly four cells, all levels validated and no duplicate key, the 2x2 grid is complete.

  const w = input.compositeWeights;
  const ws = finite(w.solved, 'weight.solved');
  const wp = finite(w.personalization, 'weight.personalization');
  if (ws < 0 || wp < 0) throw new RangeError('weight solved/personalization must be non-negative');
  if (Math.abs(ws + wp - 1) > 1e-9) throw new RangeError('weights must sum to one');

  finite(input.thresholds.dominanceMargin, 'dominanceMargin');
  finite(input.thresholds.superadditiveMargin, 'superadditiveMargin');

  for (const cc of input.conflictCases) {
    nonEmpty(cc.id, 'conflict case id must be a non-empty string');
    nonEmpty(cc.kind, 'conflict case kind must be a non-empty string');
    if (typeof cc.residual !== 'boolean') throw new RangeError('residual must be boolean');
  }
}

export function buildAdmissionRecallInteraction(input: AdmissionRecallInteractionInput): AdmissionRecallInteractionRecord {
  validateInput(input);
  const tc = input.taskCount;
  const cells: InteractionCellReading[] = input.cells.map((c) => ({
    ...c,
    key: cellKey(c),
    solvedRate: metricValue(c, 'solvedRate', tc),
  }));

  const effects: EffectReading = {
    admissionSolved: round4(mainEffect(input.cells, 'solved', 'admission', 'strict') - mainEffect(input.cells, 'solved', 'admission', 'permissive')),
    recallSolved: round4(mainEffect(input.cells, 'solved', 'recall', 'gated') - mainEffect(input.cells, 'solved', 'recall', 'immediate')),
    admissionHarm: round4(mainEffect(input.cells, 'harm', 'admission', 'strict') - mainEffect(input.cells, 'harm', 'admission', 'permissive')),
    recallHarm: round4(mainEffect(input.cells, 'harm', 'recall', 'gated') - mainEffect(input.cells, 'harm', 'recall', 'immediate')),
    harmInteraction: interactionContrast(input.cells, 'harm'),
  };

  const admissionDominant = effects.admissionSolved >= Math.abs(effects.recallSolved) + input.thresholds.dominanceMargin;
  const interactionSuperadditive = superAdditiveHarm(effects.harmInteraction, input.thresholds.superadditiveMargin);
  const compositeMasks = compositeMaskRegression(input.cells, input.compositeWeights, tc);
  const replicationVerified = admissionDominant && interactionSuperadditive && compositeMasks;

  const rCount = residualHarmCount(input.conflictCases);
  const residual: ResidualReading = {
    total: input.conflictCases.length,
    residualCount: rCount,
    gatingResidualHarm: rCount > 0,
    cases: [...input.conflictCases],
  };

  const dimensions: InteractDimension[] = [
    { name: '2x2 within-grid effects', status: 'comparable', reason: 'All four cells are committed scalars over one fixture with the same taskCount; only the write and use policies vary.' },
    { name: 'paper headline success rates', status: 'not-comparable', reason: 'Published numbers come from different harnesses and backbones; they are a reference field and never decide a verdict.' },
    { name: 'residual harm after gating', status: 'not-comparable', reason: 'Conflict cases are a teaching ledger; residual counts are an honest boundary and are excluded from replicationVerified.' },
  ];

  return {
    schema: ADMISSION_RECALL_INTERACTION_SCHEMA,
    metric: ADMISSION_RECALL_INTERACTION_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    taskCount: tc,
    cells,
    effects,
    compositeWeights: { ...input.compositeWeights },
    residual,
    verdict: { admissionDominant, interactionSuperadditive, compositeMasksRegression: compositeMasks, replicationVerified },
    dimensions,
    notes: [
      'admission is the write-side gate (A-MAC / correctness); recall is the use-side gate (REM difficulty + single-exposure evict).',
      'The interaction contrast is the permissive recall slope minus the strict recall slope on harm; positive means super-additive damage.',
      'compositeMaskRegression fires when strict admission lifts the blended score while lowering personalization in the same recall arm.',
      'Admission dominance compares the absolute write-side solved effect to the absolute use-side solved effect with a configured margin.',
      'Residual harm is reported honestly and is deliberately excluded from replicationVerified so a limitation cannot inflate a verdict.',
    ],
    limitations: [
      'The fixture is a deterministic teaching projection, not LoCoMo / SWE-bench; effects are not claims on any published leaderboard.',
      'No model, embedding or network call is made; paper numbers serve only as a reference field and never decide a verdict.',
      'Cell scalars are committed, so this audits the interaction arithmetic and mechanism, not a freshly measured model run.',
    ],
  };
}

export function checkAdmissionRecallInteraction(record: AdmissionRecallInteractionRecord, input: AdmissionRecallInteractionInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  const expected = buildAdmissionRecallInteraction(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function admissionRecallInteractionLines(record: AdmissionRecallInteractionRecord): string[] {
  const v = record.verdict;
  const e = record.effects;
  return [
    `metric: ${record.metric}`,
    `admission dominant: ${v.admissionDominant}`,
    `interaction superadditive: ${v.interactionSuperadditive}`,
    `composite masks regression: ${v.compositeMasksRegression}`,
    `replication verified: ${v.replicationVerified}`,
    `admission solved effect: ${e.admissionSolved}, recall solved effect: ${e.recallSolved}`,
    `admission harm effect: ${e.admissionHarm}, recall harm effect: ${e.recallHarm}`,
    `harm interaction contrast: ${e.harmInteraction}`,
    ...record.cells.map((c) => `  cell ${c.key}: solved ${c.solved}/${record.taskCount}, harm ${c.harm}, cost ${c.costK}K, personalization ${c.personalization}`),
    `gating residual harm: ${record.residual.gatingResidualHarm} (${record.residual.residualCount}/${record.residual.total})`,
    ...record.dimensions.filter((d) => d.status === 'comparable').map((d) => `comparable: ${d.name} - ${d.reason}`),
    ...record.dimensions.filter((d) => d.status === 'not-comparable').map((d) => `not-comparable: ${d.name} - ${d.reason}`),
  ];
}

/** Convenience: sha256 of a fixture's bytes (alias kept symmetric with sibling modules). */
export function fixtureSha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}
