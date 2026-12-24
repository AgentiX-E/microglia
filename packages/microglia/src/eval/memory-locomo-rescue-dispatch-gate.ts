/**
 * R413 — LoCoMo staged rescue read-policy dispatch gate.
 *
 * ## What this gate decides
 *
 * `memory/premise-rescue.ts` owns the pure staged policy (attribution flag, premise-check evidence
 * and prompt, rescue evidence and prompt, label parser, staged outcome) and
 * `memory-lane-dispatch.ts` executes it after the base answer when `readPolicy=premise-rescue` is
 * registered. This gate replays the exact staged decision over the committed R399 premise fixture,
 * R401 premise-check fixture, R404 rescue fixture and R412 product gate with no model, embedding or
 * network call:
 *
 *   - the attribution gate flags the same 667 rows the check probe priced;
 *   - the premise check ran on all 667 flagged rows and the rescue check on the 575 UNSUPPORTED ones;
 *   - `premiseRescueOutcome` reproduces every R412 outcome row for row (1,411 outside, 145 released,
 *     430 abstained);
 *   - final correctness under the staged policy is 1,208/1,986 = 0.6083, with the remaining error
 *     budget and the layered cost recomputed from the recorded probes.
 *
 * ## What it is not
 *
 * The rows are joined from committed probes on the recorded R392 replies; this gate does not make a
 * new dispatch call and does not re-measure the model. It proves the product policy the dispatcher
 * runs is the policy the fixtures priced, not that a fresh run will land on the same answers.
 */
import { createHash } from 'node:crypto';
import { premiseRescueOutcome, type PremiseRescueLabel, type PremiseRescueOutcome } from '../memory/premise-rescue.js';

export const RESCUE_DISPATCH_SCHEMA = 'microglia.memory-locomo-rescue-dispatch-gate/1';
export const RESCUE_DISPATCH_METRIC = 'memory-locomo-rescue-dispatch@staged-policy/1';

export const RESCUE_DISPATCH_CATEGORIES = [1, 2, 3, 4, 5] as const;
export type RescueDispatchCategory = (typeof RESCUE_DISPATCH_CATEGORIES)[number];

export type RescueDispatchConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly splitTasks: number;
  readonly baseCorrect: number;
  readonly flaggedTasks: number;
  readonly checkSupported: number;
  readonly checkUnsupported: number;
  readonly rescueRows: number;
  readonly released: number;
  readonly abstained: number;
  readonly finalCorrect: number;
  readonly sotaReferenceAccuracy: number;
  readonly baseRecordCny: number;
  readonly parentCheckCny: number;
  readonly rescueCny: number;
};

export const RESCUE_DISPATCH_CONFIG: RescueDispatchConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  splitTasks: 1986,
  baseCorrect: 1047,
  flaggedTasks: 667,
  checkSupported: 92,
  checkUnsupported: 575,
  rescueRows: 575,
  released: 145,
  abstained: 430,
  finalCorrect: 1208,
  sotaReferenceAccuracy: 0.947,
  baseRecordCny: 9.8863,
  parentCheckCny: 0.1591,
  rescueCny: 0.1224,
};

export const RESCUE_DISPATCH_LIMITATIONS: readonly string[] = [
  'the gate replays committed R401/R404 probes on the recorded R392 replies; it makes no model or embedding call and does not re-measure a fresh dispatch',
  'the attribution flag is recomputed from the committed R399 fixture (namedSpeaker and subjectMismatch) and is not recomputed from raw facebook conversation turns here',
  'an abstained row is scored as correct only in category 5 and zero on answerable categories, matching the R404/R412 counterfactual rule rather than re-scoring the abstain phrase with the F1 tokenizer',
  'the layered cost sums the recorded R392 base bill, R401 check probe and R404 rescue probe; the incremental per-correct figure divides that increment by the recorded net gain',
];

const SHA256 = /^[0-9a-f]{64}$/;

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new RangeError(`${label} must be a non-empty string`);
  }
  return value;
}

function isCategory(value: unknown): value is RescueDispatchCategory {
  return typeof value === 'number' && RESCUE_DISPATCH_CATEGORIES.includes(value as RescueDispatchCategory);
}

function isLabel(value: unknown): value is PremiseRescueLabel {
  return value === 'supported' || value === 'unsupported' || value === 'unparsed';
}

function isOutcome(value: unknown): value is PremiseRescueOutcome {
  return value === 'outside' || value === 'released' || value === 'abstained';
}

export type RescueDispatchRow = {
  readonly id: string;
  readonly category: RescueDispatchCategory;
  readonly adversarial: boolean;
  readonly baseCorrect: boolean;
  readonly citationMissing: boolean;
  readonly flagged: boolean;
  readonly checkLabel: PremiseRescueLabel | null;
  readonly rescueLabel: PremiseRescueLabel | null;
  readonly expectedOutcome: PremiseRescueOutcome;
};

export type RescueDispatchSource = {
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type RescueDispatchInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: RescueDispatchConfig;
  readonly sources: readonly RescueDispatchSource[];
  readonly rows: readonly RescueDispatchRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type RescueDispatchStages = {
  readonly flagged: number;
  readonly checkCalls: number;
  readonly checkSupported: number;
  readonly checkUnsupported: number;
  readonly checkUnparsed: number;
  readonly rescueCalls: number;
  readonly rescueSupported: number;
  readonly rescueUnsupported: number;
  readonly rescueUnparsed: number;
  readonly released: number;
  readonly abstained: number;
};

export type RescueDispatchErrorBudget = {
  readonly adversarialErrors: number;
  readonly answerableCompleteErrors: number;
  readonly answerableMissingErrors: number;
  readonly totalErrors: number;
};

export type RescueDispatchCost = {
  readonly baseRecordCny: number;
  readonly parentCheckCny: number;
  readonly rescueCny: number;
  readonly stagedTotalCny: number;
  readonly incrementalReadCny: number;
  readonly incrementalCnyPerCorrect: number;
};

export type RescueDispatchReadings = {
  readonly n: number;
  readonly baseCorrect: number;
  readonly baseAccuracy: number;
  readonly finalCorrect: number;
  readonly finalAccuracy: number;
  readonly deltaCorrect: number;
  readonly deltaPp: number;
  readonly sotaReferenceAccuracy: number;
  readonly gapToSotaPp: number;
  readonly stages: RescueDispatchStages;
  readonly remainingErrors: RescueDispatchErrorBudget;
  readonly cost: RescueDispatchCost;
};

export type RescueDispatchVerdicts = {
  readonly rowsAligned: boolean;
  readonly baseMatchesRecordedScore: boolean;
  readonly flaggedMatchesPremiseGate: boolean;
  readonly checkRowCountsMatchParentProbe: boolean;
  readonly rescueRowCountsMatchParentProbe: boolean;
  readonly onlyUnsupportedInitiatesRescue: boolean;
  readonly outcomesMatchProductGate: boolean;
  readonly finalMatchesRecordedRescueSplit: boolean;
  readonly stagedPolicyPositive: boolean;
  readonly gapToSotaAboveThirtyPoints: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryRescueDispatchRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: RescueDispatchConfig;
  readonly sources: readonly RescueDispatchSource[];
  readonly rows: readonly RescueDispatchRow[];
  readonly readings: RescueDispatchReadings;
  readonly verdicts: RescueDispatchVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function validateConfig(raw: unknown): RescueDispatchConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  const fields = Object.keys(RESCUE_DISPATCH_CONFIG) as (keyof RescueDispatchConfig)[];
  for (const field of fields) {
    if (value[field] !== RESCUE_DISPATCH_CONFIG[field]) {
      throw new RangeError(`config.${field} does not match the registered rescue-dispatch constants`);
    }
  }
  return { ...(value as unknown as RescueDispatchConfig) };
}

function validateRow(raw: unknown): RescueDispatchRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  const id = requireString(value['id'], 'row.id');
  if (!isCategory(value['category'])) throw new RangeError(`row ${id}.category must be 1..5`);
  for (const field of ['adversarial', 'baseCorrect', 'citationMissing', 'flagged'] as const) {
    if (typeof value[field] !== 'boolean') throw new RangeError(`row ${id}.${field} must be boolean`);
  }
  for (const field of ['checkLabel', 'rescueLabel'] as const) {
    const label = value[field];
    if (label !== null && !isLabel(label)) {
      throw new RangeError(`row ${id}.${field} must be null or a premise-rescue label`);
    }
  }
  if (!isOutcome(value['expectedOutcome'])) {
    throw new RangeError(`row ${id}.expectedOutcome must be outside, released or abstained`);
  }
  return {
    id,
    category: value['category'],
    adversarial: value['adversarial'] as boolean,
    baseCorrect: value['baseCorrect'] as boolean,
    citationMissing: value['citationMissing'] as boolean,
    flagged: value['flagged'] as boolean,
    checkLabel: value['checkLabel'] as PremiseRescueLabel | null,
    rescueLabel: value['rescueLabel'] as PremiseRescueLabel | null,
    expectedOutcome: value['expectedOutcome'] as PremiseRescueOutcome,
  };
}

export function validateRescueDispatchInput(input: RescueDispatchInput, expectedSha: string): void {
  if (input.schema !== RESCUE_DISPATCH_SCHEMA) {
    throw new RangeError(`schema must be ${RESCUE_DISPATCH_SCHEMA}`);
  }
  if (input.source.sha256 !== expectedSha || !SHA256.test(input.source.sha256)) {
    throw new RangeError('source.sha256 does not match the fixture bytes');
  }
  validateConfig(input.config);
  if (!Array.isArray(input.sources) || input.sources.length === 0) {
    throw new RangeError('sources must name at least one source record');
  }
  for (const source of input.sources) {
    if (
      typeof source.record !== 'string' ||
      !SHA256.test(source.recordSha256) ||
      !SHA256.test(source.fixtureSha256) ||
      typeof source.fixture !== 'string' ||
      typeof source.derivedBy !== 'string'
    ) {
      throw new RangeError('source digest or path is malformed');
    }
  }
  if (!Array.isArray(input.rows) || input.rows.length === 0) {
    throw new RangeError('rows must be a non-empty list');
  }
  const seen = new Set<string>();
  for (const raw of input.rows) {
    const row = validateRow(raw);
    if (seen.has(row.id)) throw new RangeError(`duplicate row: ${row.id}`);
    seen.add(row.id);
  }
  if (
    !Array.isArray(input.reference) ||
    input.reference.length === 0 ||
    input.reference.some((line) => typeof line !== 'string')
  ) {
    throw new RangeError('reference must name at least one source');
  }
  if (!Array.isArray(input.notes) || input.notes.some((line) => typeof line !== 'string')) {
    throw new RangeError('notes must be a list of strings');
  }
}

function outcomeOf(row: RescueDispatchRow): PremiseRescueOutcome {
  return premiseRescueOutcome(row.flagged, row.checkLabel ?? undefined, row.rescueLabel ?? undefined);
}

function finalCorrectOf(row: RescueDispatchRow): boolean {
  return outcomeOf(row) === 'abstained' ? row.adversarial : row.baseCorrect;
}

function stagesOf(rows: readonly RescueDispatchRow[]): RescueDispatchStages {
  const stages = {
    flagged: 0,
    checkCalls: 0,
    checkSupported: 0,
    checkUnsupported: 0,
    checkUnparsed: 0,
    rescueCalls: 0,
    rescueSupported: 0,
    rescueUnsupported: 0,
    rescueUnparsed: 0,
    released: 0,
    abstained: 0,
  };
  for (const row of rows) {
    if (row.flagged) stages.flagged += 1;
    const checkLabel = row.checkLabel;
    if (checkLabel !== null) {
      stages.checkCalls += 1;
      if (checkLabel === 'supported') stages.checkSupported += 1;
      else if (checkLabel === 'unsupported') stages.checkUnsupported += 1;
      else stages.checkUnparsed += 1;
    }
    const rescueLabel = row.rescueLabel;
    if (rescueLabel !== null) {
      stages.rescueCalls += 1;
      if (rescueLabel === 'supported') stages.rescueSupported += 1;
      else if (rescueLabel === 'unsupported') stages.rescueUnsupported += 1;
      else stages.rescueUnparsed += 1;
    }
    const outcome = outcomeOf(row);
    if (outcome === 'released') stages.released += 1;
    else if (outcome === 'abstained') stages.abstained += 1;
  }
  return stages;
}

function remainingErrorsOf(rows: readonly RescueDispatchRow[]): RescueDispatchErrorBudget {
  const errors = { adversarialErrors: 0, answerableCompleteErrors: 0, answerableMissingErrors: 0 };
  for (const row of rows) {
    if (finalCorrectOf(row)) continue;
    if (row.adversarial) errors.adversarialErrors += 1;
    else if (row.citationMissing) errors.answerableMissingErrors += 1;
    else errors.answerableCompleteErrors += 1;
  }
  return { ...errors, totalErrors: errors.adversarialErrors + errors.answerableCompleteErrors + errors.answerableMissingErrors };
}

function readingsOf(rows: readonly RescueDispatchRow[]): RescueDispatchReadings {
  const n = rows.length;
  const baseCorrect = rows.filter((row) => row.baseCorrect).length;
  const finalCorrect = rows.filter((row) => finalCorrectOf(row)).length;
  const baseAccuracy = round4(baseCorrect / n);
  const finalAccuracy = round4(finalCorrect / n);
  const deltaCorrect = finalCorrect - baseCorrect;
  const incrementalReadCny = round4(RESCUE_DISPATCH_CONFIG.parentCheckCny + RESCUE_DISPATCH_CONFIG.rescueCny);
  return {
    n,
    baseCorrect,
    baseAccuracy,
    finalCorrect,
    finalAccuracy,
    deltaCorrect,
    deltaPp: round4((finalAccuracy - baseAccuracy) * 100),
    sotaReferenceAccuracy: RESCUE_DISPATCH_CONFIG.sotaReferenceAccuracy,
    gapToSotaPp: round4((RESCUE_DISPATCH_CONFIG.sotaReferenceAccuracy - finalAccuracy) * 100),
    stages: stagesOf(rows),
    remainingErrors: remainingErrorsOf(rows),
    cost: {
      baseRecordCny: RESCUE_DISPATCH_CONFIG.baseRecordCny,
      parentCheckCny: RESCUE_DISPATCH_CONFIG.parentCheckCny,
      rescueCny: RESCUE_DISPATCH_CONFIG.rescueCny,
      stagedTotalCny: round4(
        RESCUE_DISPATCH_CONFIG.baseRecordCny +
          RESCUE_DISPATCH_CONFIG.parentCheckCny +
          RESCUE_DISPATCH_CONFIG.rescueCny,
      ),
      incrementalReadCny,
      incrementalCnyPerCorrect: deltaCorrect > 0 ? round4(incrementalReadCny / deltaCorrect) : 0,
    },
  };
}

function verdictsOf(
  readings: RescueDispatchReadings,
  rows: readonly RescueDispatchRow[],
): RescueDispatchVerdicts {
  const stages = readings.stages;
  const config = RESCUE_DISPATCH_CONFIG;
  const checks = {
    rowsAligned: readings.n === config.splitTasks && rows.every((row) => row.adversarial === (row.category === 5)),
    baseMatchesRecordedScore: readings.baseCorrect === config.baseCorrect && readings.baseAccuracy === 0.5272,
    flaggedMatchesPremiseGate:
      stages.flagged === config.flaggedTasks &&
      rows.every((row) => row.flagged === (row.checkLabel !== null)),
    checkRowCountsMatchParentProbe:
      stages.checkCalls === config.flaggedTasks &&
      stages.checkSupported === config.checkSupported &&
      stages.checkUnsupported === config.checkUnsupported &&
      stages.checkUnparsed === 0,
    rescueRowCountsMatchParentProbe:
      stages.rescueCalls === config.rescueRows &&
      stages.rescueSupported === config.released &&
      stages.rescueUnsupported === config.abstained &&
      stages.rescueUnparsed === 0,
    onlyUnsupportedInitiatesRescue:
      rows.every((row) => row.rescueLabel === null || row.checkLabel === 'unsupported') &&
      rows.every((row) => row.checkLabel !== 'unsupported' || row.rescueLabel !== null),
    outcomesMatchProductGate: rows.every((row) => outcomeOf(row) === row.expectedOutcome),
    finalMatchesRecordedRescueSplit:
      readings.finalCorrect === config.finalCorrect && readings.finalAccuracy === 0.6083,
    stagedPolicyPositive: readings.finalCorrect > readings.baseCorrect,
    gapToSotaAboveThirtyPoints: readings.gapToSotaPp > 30,
  };
  return { ...checks, replicationVerified: Object.values(checks).every((value) => value === true) };
}

export function buildRescueDispatchGate(
  input: RescueDispatchInput,
  expectedSha: string,
): MemoryRescueDispatchRecord {
  validateRescueDispatchInput(input, expectedSha);
  const readings = readingsOf(input.rows);
  return {
    schema: RESCUE_DISPATCH_SCHEMA,
    metric: input.metric ?? RESCUE_DISPATCH_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: validateConfig(input.config),
    sources: input.sources,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings, input.rows),
    reference: input.reference,
    notes: input.notes,
    limitations: RESCUE_DISPATCH_LIMITATIONS,
  };
}

export function checkRescueDispatchGate(
  record: MemoryRescueDispatchRecord,
  input: RescueDispatchInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildRescueDispatchGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-rescue-dispatch: the record does not recompute from its inputs');
  }
}

export function rescueDispatchSha256(text: string): string {
  return sha256Hex(text);
}

export function rescueDispatchLines(record: MemoryRescueDispatchRecord): string[] {
  const readings = record.readings;
  const stages = readings.stages;
  const errors = readings.remainingErrors;
  const cost = readings.cost;
  const verdicts = record.verdicts;
  return [
    `[memory-rescue-dispatch] n=${String(readings.n)} baseCorrect=${String(readings.baseCorrect)} baseAccuracy=${readings.baseAccuracy.toFixed(4)} finalCorrect=${String(readings.finalCorrect)} finalAccuracy=${readings.finalAccuracy.toFixed(4)} deltaCorrect=${String(readings.deltaCorrect)} deltaPp=${readings.deltaPp.toFixed(4)} sota=${readings.sotaReferenceAccuracy.toFixed(4)} gapToSotaPp=${readings.gapToSotaPp.toFixed(4)}`,
    `[memory-rescue-dispatch] stages flagged=${String(stages.flagged)} checkCalls=${String(stages.checkCalls)} checkSupported=${String(stages.checkSupported)} checkUnsupported=${String(stages.checkUnsupported)} checkUnparsed=${String(stages.checkUnparsed)} rescueCalls=${String(stages.rescueCalls)} rescueSupported=${String(stages.rescueSupported)} rescueUnsupported=${String(stages.rescueUnsupported)} rescueUnparsed=${String(stages.rescueUnparsed)} released=${String(stages.released)} abstained=${String(stages.abstained)}`,
    `[memory-rescue-dispatch] remainingErrors adversarial=${String(errors.adversarialErrors)} answerableComplete=${String(errors.answerableCompleteErrors)} answerableMissing=${String(errors.answerableMissingErrors)} total=${String(errors.totalErrors)}`,
    `[memory-rescue-dispatch] cost baseRecordCny=${cost.baseRecordCny.toFixed(4)} parentCheckCny=${cost.parentCheckCny.toFixed(4)} rescueCny=${cost.rescueCny.toFixed(4)} stagedTotalCny=${cost.stagedTotalCny.toFixed(4)} incrementalReadCny=${cost.incrementalReadCny.toFixed(4)} incrementalCnyPerCorrect=${cost.incrementalCnyPerCorrect.toFixed(4)}`,
    `[memory-rescue-dispatch] verdicts rowsAligned=${String(verdicts.rowsAligned)} baseMatchesRecordedScore=${String(verdicts.baseMatchesRecordedScore)} flaggedMatchesPremiseGate=${String(verdicts.flaggedMatchesPremiseGate)} checkRowCountsMatchParentProbe=${String(verdicts.checkRowCountsMatchParentProbe)} rescueRowCountsMatchParentProbe=${String(verdicts.rescueRowCountsMatchParentProbe)} onlyUnsupportedInitiatesRescue=${String(verdicts.onlyUnsupportedInitiatesRescue)} outcomesMatchProductGate=${String(verdicts.outcomesMatchProductGate)} finalMatchesRecordedRescueSplit=${String(verdicts.finalMatchesRecordedRescueSplit)} stagedPolicyPositive=${String(verdicts.stagedPolicyPositive)} gapToSotaAboveThirtyPoints=${String(verdicts.gapToSotaAboveThirtyPoints)} replicationVerified=${String(verdicts.replicationVerified)}`,
  ];
}
