/**
 * R410 — read-side validity spans against the polarity default on the full LongMemEval-S split.
 *
 * ## What is already known
 *
 * R395 scores the polarity window default at 401/500 (0.8020) for LLM CNY 2.8649 with no embedding
 * call. R405 priced what annotating each question-matching dated note with its validity span would
 * add to the rendered pack of both lanes (mean 482.7 characters per annotated LongMemEval-S row,
 * gold containment unchanged) without running a model. R410 is the paid replay of that annotation:
 * the same window write unit, retrieval, polarity read and judge, with the validity span appended
 * to every matching note.
 *
 * This gate joins the R395 and R410 records item by item on the same 500 tasks, fixture, model and
 * judge. It reports each arm's accuracy and recorded/cold-adjusted LLM bill, the paired exact
 * McNemar table and six question-type strata, and the promotion rule registered before the reading:
 * the validity arm replaces the polarity default only if it gains at least one point of accuracy
 * with a paired p below 0.05 and stays within CNY 0.50 of the default's cold-adjusted bill.
 *
 * ## What it is not
 *
 * The two records ran in different rounds and warm-cache conditions; the recorded bills are
 * compared as recorded beside a cold-adjusted counterfactual that re-prices cached prompt tokens at
 * the miss rate. The gate makes no model, embedding or network call and does not retune the span
 * key, the overlap floor or the placement of the annotation.
 */
import { createHash } from 'node:crypto';
import { mcnemarExact } from '../protocol/index.js';

export const VALIDITY_ARM_GATE_SCHEMA = 'microglia.memory-validity-arm-gate/1';
export const VALIDITY_ARM_GATE_METRIC = 'memory-validity-arm@paired-accuracy-cost/1';

export type ValidityArmConfig = {
  readonly lane: 'longmemeval-s';
  readonly baseArm: string;
  readonly validityArm: string;
  readonly promotionDeltaPp: number;
  readonly promotionAlpha: number;
  readonly maxColdSurchargeCny: number;
};

export const VALIDITY_ARM_CONFIG: ValidityArmConfig = {
  lane: 'longmemeval-s',
  baseArm: 'cortex-notes-window-stem-time-polarity',
  validityArm: 'cortex-notes-window-stem-time-polarity-validity',
  promotionDeltaPp: 1,
  promotionAlpha: 0.05,
  maxColdSurchargeCny: 0.5,
};

export const VALIDITY_ARM_LIMITATIONS: readonly string[] = [
  'the two records ran in different rounds and warm-cache conditions; recorded bills are compared as recorded beside a cold-adjusted LLM bill that is a counterfactual',
  'the gate pairs the recorded arms; the validity span is computed from the question\'s matching notes at render time and neither the span key nor the overlap floor is retuned',
  'the cold-adjusted LLM bill re-prices cached prompt tokens at the miss rate of the committed rate card using the record FX; no embedding call is made by either arm',
  'the promotion rule was registered before the reading and is one-sided: an arm that ties or loses on accuracy or fails the cost ceiling stays out of the lane default',
];

const SHA256 = /^[0-9a-f]{64}$/;
const QUESTION_TYPES = [
  'knowledge-update',
  'multi-session',
  'single-session-assistant',
  'single-session-preference',
  'single-session-user',
  'temporal-reasoning',
] as const;

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export type ValidityArmBilling = {
  readonly record: string;
  readonly sha256: string;
  readonly arm: string;
  readonly calls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly llmCny: number;
  readonly coldAdjustedCny: number;
};

export type ValidityArmRow = {
  readonly id: string;
  readonly questionType: string;
  readonly baseCorrect: boolean;
  readonly validityCorrect: boolean;
};

export type ValidityArmFixture = {
  readonly path: string;
  readonly sha256: string;
  readonly tasks: number;
  readonly model: string;
  readonly judge: boolean;
};

export type ValidityArmInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ValidityArmConfig;
  readonly fixture: ValidityArmFixture;
  readonly arms: {
    readonly base: ValidityArmBilling;
    readonly validity: ValidityArmBilling;
  };
  readonly rows: readonly ValidityArmRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type ValidityArmSummary = {
  readonly arm: string;
  readonly record: string;
  readonly planned: number;
  readonly correct: number;
  readonly accuracy: number;
  readonly calls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly llmCny: number;
  readonly coldAdjustedCny: number;
};

export type ValidityArmPairing = {
  readonly from: string;
  readonly to: string;
  readonly n: number;
  readonly bothCorrect: number;
  readonly fromOnly: number;
  readonly toOnly: number;
  readonly bothWrong: number;
  readonly gains: number;
  readonly losses: number;
  readonly deltaPp: number;
  readonly mcnemarP: number;
  readonly fromAccuracy: number;
  readonly toAccuracy: number;
};

export type ValidityArmStratum = {
  readonly questionType: string;
  readonly n: number;
  readonly baseCorrect: number;
  readonly validityCorrect: number;
};

export type ValidityArmCost = {
  readonly baseTotalCny: number;
  readonly validityTotalCny: number;
  readonly surchargeCny: number;
  readonly coldBaseCny: number;
  readonly coldValidityCny: number;
  readonly coldSurchargeCny: number;
  readonly costMultiple: number;
  readonly extraPromptTokens: number;
};

export type ValidityArmReadings = {
  readonly n: number;
  readonly arms: {
    readonly base: ValidityArmSummary;
    readonly validity: ValidityArmSummary;
  };
  readonly pairing: ValidityArmPairing;
  readonly strata: readonly ValidityArmStratum[];
  readonly cost: ValidityArmCost;
};

export type ValidityArmVerdicts = {
  readonly rowsAligned: boolean;
  readonly fixtureTasksComplete: boolean;
  readonly baseArmNameMatches: boolean;
  readonly validityArmNameMatches: boolean;
  readonly validityReadsMorePromptTokens: boolean;
  readonly validityAccuracyNotAboveBase: boolean;
  readonly validityVsBaseNotSignificant: boolean;
  readonly promotionFloorNotMet: boolean;
  readonly coldSurchargeBelowCeiling: boolean;
  readonly shippingDefaultStaysPolarity: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryValidityArmRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ValidityArmConfig;
  readonly fixture: ValidityArmFixture;
  readonly arms: ValidityArmInput['arms'];
  readonly rows: readonly ValidityArmRow[];
  readonly readings: ValidityArmReadings;
  readonly verdicts: ValidityArmVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

function requireDigest(value: unknown, label: string): string {
  if (typeof value !== 'string' || !SHA256.test(value)) throw new RangeError(`${label} must be a sha256 hex digest`);
  return value;
}

function validateConfig(raw: unknown): ValidityArmConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (value['lane'] !== VALIDITY_ARM_CONFIG.lane) throw new RangeError('config.lane must be longmemeval-s');
  if (
    value['baseArm'] !== VALIDITY_ARM_CONFIG.baseArm ||
    value['validityArm'] !== VALIDITY_ARM_CONFIG.validityArm ||
    value['promotionDeltaPp'] !== VALIDITY_ARM_CONFIG.promotionDeltaPp ||
    value['promotionAlpha'] !== VALIDITY_ARM_CONFIG.promotionAlpha ||
    value['maxColdSurchargeCny'] !== VALIDITY_ARM_CONFIG.maxColdSurchargeCny
  ) {
    throw new RangeError('config arms or promotion rule do not match the registered constants');
  }
  return { ...(value as unknown as ValidityArmConfig) };
}

function validateBilling(raw: unknown, label: string): ValidityArmBilling {
  if (raw === null || typeof raw !== 'object') throw new RangeError(`${label} must be an object`);
  const value = raw as Record<string, unknown>;
  requireString(value['record'], `${label}.record`);
  requireDigest(value['sha256'], `${label}.sha256`);
  requireString(value['arm'], `${label}.arm`);
  for (const field of ['calls', 'promptTokens', 'cachedTokens', 'completionTokens'] as const) {
    if (!isNonNegativeInteger(value[field])) throw new RangeError(`${label}.${field} must be an integer`);
  }
  for (const field of ['llmCny', 'coldAdjustedCny'] as const) {
    if (!isNonNegativeNumber(value[field])) throw new RangeError(`${label}.${field} must be a number`);
  }
  return value as unknown as ValidityArmBilling;
}

function validateRow(raw: unknown): ValidityArmRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  const id = requireString(value['id'], 'row.id');
  const questionType = value['questionType'];
  if (typeof questionType !== 'string' || !(QUESTION_TYPES as readonly string[]).includes(questionType)) {
    throw new RangeError(`row ${id} has an unknown questionType`);
  }
  if (typeof value['baseCorrect'] !== 'boolean' || typeof value['validityCorrect'] !== 'boolean') {
    throw new RangeError(`row ${id} must carry baseCorrect and validityCorrect booleans`);
  }
  return {
    id,
    questionType,
    baseCorrect: value['baseCorrect'],
    validityCorrect: value['validityCorrect'],
  };
}

export function validateValidityArmInput(input: ValidityArmInput, expectedSha: string): void {
  if (input.schema !== VALIDITY_ARM_GATE_SCHEMA) throw new RangeError(`schema must be ${VALIDITY_ARM_GATE_SCHEMA}`);
  if (input.source.sha256 !== expectedSha || !SHA256.test(input.source.sha256)) {
    throw new RangeError('source.sha256 does not match the fixture bytes');
  }
  validateConfig(input.config);
  if (input.fixture === null || typeof input.fixture !== 'object') throw new RangeError('fixture must be an object');
  requireString(input.fixture.path, 'fixture.path');
  requireDigest(input.fixture.sha256, 'fixture.sha256');
  if (!isNonNegativeInteger(input.fixture.tasks) || input.fixture.tasks === 0) {
    throw new RangeError('fixture.tasks must be a positive integer');
  }
  requireString(input.fixture.model, 'fixture.model');
  if (typeof input.fixture.judge !== 'boolean') throw new RangeError('fixture.judge must be boolean');
  if (input.arms === null || typeof input.arms !== 'object') throw new RangeError('arms must be an object');
  validateBilling(input.arms.base, 'arms.base');
  validateBilling(input.arms.validity, 'arms.validity');
  if (!Array.isArray(input.reference) || input.reference.some((entry) => typeof entry !== 'string')) {
    throw new RangeError('reference must be a list of strings');
  }
  if (!Array.isArray(input.notes) || input.notes.some((entry) => typeof entry !== 'string')) {
    throw new RangeError('notes must be a list of strings');
  }
  if (!Array.isArray(input.rows) || input.rows.length === 0) throw new RangeError('rows must be a non-empty list');
  const seen = new Set<string>();
  for (const raw of input.rows) {
    const row = validateRow(raw);
    if (seen.has(row.id)) throw new RangeError(`duplicate row: ${row.id}`);
    seen.add(row.id);
  }
}

function summaryOf(
  billing: ValidityArmBilling,
  rows: readonly ValidityArmRow[],
  field: 'baseCorrect' | 'validityCorrect',
): ValidityArmSummary {
  const correct = rows.filter((row) => row[field]).length;
  return {
    arm: billing.arm,
    record: billing.record,
    planned: rows.length,
    correct,
    accuracy: round4(correct / rows.length),
    calls: billing.calls,
    promptTokens: billing.promptTokens,
    cachedTokens: billing.cachedTokens,
    llmCny: billing.llmCny,
    coldAdjustedCny: billing.coldAdjustedCny,
  };
}

function pairingOf(rows: readonly ValidityArmRow[], from: string, to: string): ValidityArmPairing {
  const bothCorrect = rows.filter((row) => row.baseCorrect && row.validityCorrect).length;
  const fromOnly = rows.filter((row) => row.baseCorrect && !row.validityCorrect).length;
  const toOnly = rows.filter((row) => !row.baseCorrect && row.validityCorrect).length;
  const fromCorrect = bothCorrect + fromOnly;
  const toCorrect = bothCorrect + toOnly;
  return {
    from,
    to,
    n: rows.length,
    bothCorrect,
    fromOnly,
    toOnly,
    bothWrong: rows.length - bothCorrect - fromOnly - toOnly,
    gains: toOnly,
    losses: fromOnly,
    deltaPp: round4(((toCorrect - fromCorrect) / rows.length) * 100),
    mcnemarP: round4(mcnemarExact(toOnly, fromOnly)),
    fromAccuracy: round4(fromCorrect / rows.length),
    toAccuracy: round4(toCorrect / rows.length),
  };
}

function strataOf(rows: readonly ValidityArmRow[]): readonly ValidityArmStratum[] {
  return QUESTION_TYPES.map((questionType) => {
    const selected = rows.filter((row) => row.questionType === questionType);
    return {
      questionType,
      n: selected.length,
      baseCorrect: selected.filter((row) => row.baseCorrect).length,
      validityCorrect: selected.filter((row) => row.validityCorrect).length,
    };
  }).filter((stratum) => stratum.n > 0);
}

function readingsOf(input: ValidityArmInput): ValidityArmReadings {
  const base = summaryOf(input.arms.base, input.rows, 'baseCorrect');
  const validity = summaryOf(input.arms.validity, input.rows, 'validityCorrect');
  return {
    n: input.rows.length,
    arms: { base, validity },
    pairing: pairingOf(input.rows, input.config.baseArm, input.config.validityArm),
    strata: strataOf(input.rows),
    cost: {
      baseTotalCny: base.llmCny,
      validityTotalCny: validity.llmCny,
      surchargeCny: round4(validity.llmCny - base.llmCny),
      coldBaseCny: base.coldAdjustedCny,
      coldValidityCny: validity.coldAdjustedCny,
      coldSurchargeCny: round4(validity.coldAdjustedCny - base.coldAdjustedCny),
      costMultiple: round4(validity.llmCny / base.llmCny),
      extraPromptTokens: validity.promptTokens - base.promptTokens,
    },
  };
}

function verdictsOf(readings: ValidityArmReadings, input: ValidityArmInput): ValidityArmVerdicts {
  const { arms, pairing, cost } = readings;
  const promotionFloorMet =
    pairing.deltaPp >= VALIDITY_ARM_CONFIG.promotionDeltaPp &&
    pairing.mcnemarP < VALIDITY_ARM_CONFIG.promotionAlpha &&
    cost.coldSurchargeCny <= VALIDITY_ARM_CONFIG.maxColdSurchargeCny;
  const checks = {
    rowsAligned:
      readings.n === input.fixture.tasks &&
      arms.base.planned === readings.n &&
      arms.validity.planned === readings.n,
    fixtureTasksComplete: readings.n === 500,
    baseArmNameMatches: input.arms.base.arm === input.config.baseArm,
    validityArmNameMatches: input.arms.validity.arm === input.config.validityArm,
    validityReadsMorePromptTokens: cost.extraPromptTokens > 0,
    validityAccuracyNotAboveBase: !(arms.validity.accuracy > arms.base.accuracy),
    validityVsBaseNotSignificant: pairing.mcnemarP >= VALIDITY_ARM_CONFIG.promotionAlpha,
    promotionFloorNotMet: !promotionFloorMet,
    coldSurchargeBelowCeiling: cost.coldSurchargeCny <= VALIDITY_ARM_CONFIG.maxColdSurchargeCny,
    shippingDefaultStaysPolarity: !promotionFloorMet,
  };
  return { ...checks, replicationVerified: Object.values(checks).every((value) => value === true) };
}

export function buildMemoryValidityArmGate(input: ValidityArmInput, expectedSha: string): MemoryValidityArmRecord {
  validateValidityArmInput(input, expectedSha);
  const readings = readingsOf(input);
  return {
    schema: VALIDITY_ARM_GATE_SCHEMA,
    metric: input.metric ?? VALIDITY_ARM_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: validateConfig(input.config),
    fixture: input.fixture,
    arms: input.arms,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings, input),
    reference: input.reference,
    notes: input.notes,
    limitations: VALIDITY_ARM_LIMITATIONS,
  };
}

export function checkMemoryValidityArmGate(
  record: MemoryValidityArmRecord,
  input: ValidityArmInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryValidityArmGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-validity-arm-gate: the record does not recompute from its inputs');
  }
}

export function memoryValidityArmLines(record: MemoryValidityArmRecord): string[] {
  const { arms, pairing, cost } = record.readings;
  const lines = [
    `[memory-validity-arm] n=${String(record.readings.n)} fixture=${record.fixture.sha256.slice(0, 8)}`,
    `[memory-validity-arm] arm=base ${arms.base.arm} correct=${String(arms.base.correct)}/${String(arms.base.planned)}=${arms.base.accuracy.toFixed(4)} promptTokens=${String(arms.base.promptTokens)} llmCny=${arms.base.llmCny.toFixed(4)} coldCny=${arms.base.coldAdjustedCny.toFixed(4)}`,
    `[memory-validity-arm] arm=validity ${arms.validity.arm} correct=${String(arms.validity.correct)}/${String(arms.validity.planned)}=${arms.validity.accuracy.toFixed(4)} promptTokens=${String(arms.validity.promptTokens)} llmCny=${arms.validity.llmCny.toFixed(4)} coldCny=${arms.validity.coldAdjustedCny.toFixed(4)}`,
    `[memory-validity-arm] pairing=validityVsBase bothCorrect=${String(pairing.bothCorrect)} fromOnly=${String(pairing.fromOnly)} toOnly=${String(pairing.toOnly)} bothWrong=${String(pairing.bothWrong)} gains=${String(pairing.gains)} losses=${String(pairing.losses)} deltaPp=${pairing.deltaPp.toFixed(4)} p=${pairing.mcnemarP.toFixed(4)}`,
    `[memory-validity-arm] cost surchargeCny=${cost.surchargeCny.toFixed(4)} coldSurchargeCny=${cost.coldSurchargeCny.toFixed(4)} multiple=${cost.costMultiple.toFixed(4)} extraPromptTokens=${String(cost.extraPromptTokens)}`,
  ];
  for (const stratum of record.readings.strata) {
    lines.push(
      `[memory-validity-arm] stratum=${stratum.questionType} n=${String(stratum.n)} base=${String(stratum.baseCorrect)} validity=${String(stratum.validityCorrect)}`,
    );
  }
  const verdicts = record.verdicts;
  lines.push(
    `[memory-validity-arm] verdicts rowsAligned=${String(verdicts.rowsAligned)} fixtureTasksComplete=${String(verdicts.fixtureTasksComplete)} baseArmNameMatches=${String(verdicts.baseArmNameMatches)} validityArmNameMatches=${String(verdicts.validityArmNameMatches)} validityReadsMorePromptTokens=${String(verdicts.validityReadsMorePromptTokens)} validityAccuracyNotAboveBase=${String(verdicts.validityAccuracyNotAboveBase)} validityVsBaseNotSignificant=${String(verdicts.validityVsBaseNotSignificant)} promotionFloorNotMet=${String(verdicts.promotionFloorNotMet)} coldSurchargeBelowCeiling=${String(verdicts.coldSurchargeBelowCeiling)} shippingDefaultStaysPolarity=${String(verdicts.shippingDefaultStaysPolarity)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export function validityArmSourceOf(path: string, text: string): { readonly path: string; readonly sha256: string } {
  return { path, sha256: sha256Hex(text) };
}
