/**
 * R412 — LoCoMo rescue-policy productization gate and error-budget decomposition.
 *
 * ## What this gate decides
 *
 * R404 measured the named-participant rescue policy on 575 rows and lifted the recorded LoCoMo split
 * from 1,047 to 1,208 correct (0.5272 to 0.6083, +8.11pp). R411 showed that perfect citation coverage
 * on the base arm only reaches 0.5684. This gate joins the committed R399 premise fixture, R406
 * citation fixture, R401 premise-check fixture and R404 rescue fixture over all 1,986 official rows
 * to recompute, with no model or embedding call:
 *
 *   - the final correctness under the product-side release policy (`memory/premise-rescue.ts`);
 *   - the error budget before and after the policy, split into adversarial errors, answerable
 *     complete-citation errors and answerable missing-citation errors;
 *   - the policy's own gains, answerable losses, precision and layered cost;
 *   - the gap to the externally registered 0.947 SOTA reference.
 *
 * ## What it is not
 *
 * The counterfactual keeps the recorded R392 replies; an abstained adversarial row is scored as
 * correct and an abstained answerable row as incorrect, matching R404's registered rule. It does not
 * claim that the host will realize the same delta on a fresh run, and it prices the already-recorded
 * probes rather than making any new call.
 */
import { createHash } from 'node:crypto';

export const RESCUE_PRODUCT_SCHEMA = 'microglia.memory-locomo-rescue-product/1';
export const RESCUE_PRODUCT_METRIC = 'memory-locomo-rescue-product@error-budget/1';

export const RESCUE_PRODUCT_CATEGORIES = [1, 2, 3, 4, 5] as const;
export type RescueProductCategory = (typeof RESCUE_PRODUCT_CATEGORIES)[number];

export const RESCUE_OUTCOMES = ['outside', 'released', 'abstained'] as const;
export type RescueOutcome = (typeof RESCUE_OUTCOMES)[number];

export type RescueProductConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly splitTasks: number;
  readonly baseCorrect: number;
  readonly parentCheckFlagged: number;
  readonly rescueRows: number;
  readonly baseRecordCny: number;
  readonly parentCheckCny: number;
  readonly rescueCny: number;
  readonly sotaReferenceAccuracy: number;
};

export const RESCUE_PRODUCT_CONFIG: RescueProductConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  splitTasks: 1986,
  baseCorrect: 1047,
  parentCheckFlagged: 667,
  rescueRows: 575,
  baseRecordCny: 9.8863,
  parentCheckCny: 0.1591,
  rescueCny: 0.1224,
  sotaReferenceAccuracy: 0.947,
};

export const RESCUE_PRODUCT_LIMITATIONS: readonly string[] = [
  'the final split is a counterfactual over R392 recorded replies; abstaining on an adversarial row scores one and on an answerable row scores zero, matching the R404 registered rule',
  'the product-side policy selects at most two named-participant turns shared with question content stems and parsed SUPPORTED releases the parent abstention; the gate does not make a new model call',
  'the base, R401 and R404 bills are recorded probe costs on their own firing sets, not a fresh layered run; the layered total is their arithmetic sum',
  'the SOTA accuracy is an externally reported 0.947 reference registered for the gap reading and is not re-measured here',
];

const SHA256 = /^[0-9a-f]{64}$/;
export const RESCUE_PRODUCT_CONFIG_DIGEST: string = createHash('sha256')
  .update(JSON.stringify(RESCUE_PRODUCT_CONFIG))
  .digest('hex');

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

function isCategory(value: unknown): value is RescueProductCategory {
  return typeof value === 'number' && RESCUE_PRODUCT_CATEGORIES.includes(value as RescueProductCategory);
}

function isOutcome(value: unknown): value is RescueOutcome {
  return typeof value === 'string' && (RESCUE_OUTCOMES as readonly string[]).includes(value);
}

export type RescueProductRow = {
  readonly id: string;
  readonly category: RescueProductCategory;
  readonly adversarial: boolean;
  readonly baseCorrect: boolean;
  readonly citationMissing: boolean;
  readonly rescue: RescueOutcome;
};

export type RescueProductSource = {
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type RescueProductInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: RescueProductConfig;
  readonly sources: readonly RescueProductSource[];
  readonly rows: readonly RescueProductRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type RescueErrorStratum = {
  readonly adversarial: boolean;
  readonly citationMissing: boolean;
  readonly n: number;
  readonly baseCorrect: number;
  readonly baseErrors: number;
  readonly finalCorrect: number;
  readonly finalErrors: number;
};

export type RescueErrorBudget = {
  readonly adversarialErrors: number;
  readonly answerableCompleteErrors: number;
  readonly answerableMissingErrors: number;
  readonly totalErrors: number;
};

export type RescuePolicyReading = {
  readonly released: number;
  readonly abstained: number;
  readonly adversarialGains: number;
  readonly answerableLosses: number;
  readonly deltaCorrect: number;
  readonly precision: number;
};

export type RescueCostReading = {
  readonly baseRecordCny: number;
  readonly parentCheckCny: number;
  readonly rescueCny: number;
  readonly layeredTotalCny: number;
  readonly incrementalReadCny: number;
};

export type RescueProductReadings = {
  readonly n: number;
  readonly baseCorrect: number;
  readonly baseAccuracy: number;
  readonly finalCorrect: number;
  readonly finalAccuracy: number;
  readonly deltaCorrect: number;
  readonly deltaPp: number;
  readonly sotaReferenceAccuracy: number;
  readonly gapToSotaPp: number;
  readonly strata: readonly RescueErrorStratum[];
  readonly baseErrorBudget: RescueErrorBudget;
  readonly finalErrorBudget: RescueErrorBudget;
  readonly rescuePolicy: RescuePolicyReading;
  readonly cost: RescueCostReading;
};

export type RescueProductVerdicts = {
  readonly rowsAligned: boolean;
  readonly baseMatchesRecordedScore: boolean;
  readonly rescueRowsMatchParentCheck: boolean;
  readonly finalMatchesRecordedRescueSplit: boolean;
  readonly rescuePolicyPositive: boolean;
  readonly rescuePrecisionAboveHalf: boolean;
  readonly readingErrorsExceedMissingErrors: boolean;
  readonly adversarialErrorsBelowBase: boolean;
  readonly gapToSotaAboveThirtyPoints: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryRescueProductRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: RescueProductConfig;
  readonly sources: readonly RescueProductSource[];
  readonly rows: readonly RescueProductRow[];
  readonly readings: RescueProductReadings;
  readonly verdicts: RescueProductVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function validateConfig(raw: unknown): RescueProductConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (
    value['lane'] !== RESCUE_PRODUCT_CONFIG.lane ||
    value['arm'] !== RESCUE_PRODUCT_CONFIG.arm ||
    value['splitTasks'] !== RESCUE_PRODUCT_CONFIG.splitTasks ||
    value['baseCorrect'] !== RESCUE_PRODUCT_CONFIG.baseCorrect ||
    value['parentCheckFlagged'] !== RESCUE_PRODUCT_CONFIG.parentCheckFlagged ||
    value['rescueRows'] !== RESCUE_PRODUCT_CONFIG.rescueRows ||
    value['baseRecordCny'] !== RESCUE_PRODUCT_CONFIG.baseRecordCny ||
    value['parentCheckCny'] !== RESCUE_PRODUCT_CONFIG.parentCheckCny ||
    value['rescueCny'] !== RESCUE_PRODUCT_CONFIG.rescueCny ||
    value['sotaReferenceAccuracy'] !== RESCUE_PRODUCT_CONFIG.sotaReferenceAccuracy
  ) {
    throw new RangeError('config does not match the registered rescue-product constants');
  }
  return { ...(value as unknown as RescueProductConfig) };
}

function validateRow(raw: unknown): RescueProductRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  const id = requireString(value['id'], 'row.id');
  if (!isCategory(value['category'])) throw new RangeError(`row ${id}.category must be 1..5`);
  if (typeof value['adversarial'] !== 'boolean') throw new RangeError(`row ${id}.adversarial must be boolean`);
  if (typeof value['baseCorrect'] !== 'boolean') throw new RangeError(`row ${id}.baseCorrect must be boolean`);
  if (typeof value['citationMissing'] !== 'boolean') {
    throw new RangeError(`row ${id}.citationMissing must be boolean`);
  }
  if (!isOutcome(value['rescue'])) throw new RangeError(`row ${id}.rescue must be outside, released or abstained`);
  return {
    id,
    category: value['category'],
    adversarial: value['adversarial'],
    baseCorrect: value['baseCorrect'],
    citationMissing: value['citationMissing'],
    rescue: value['rescue'],
  };
}

export function validateRescueProductInput(input: RescueProductInput, expectedSha: string): void {
  if (input.schema !== RESCUE_PRODUCT_SCHEMA) {
    throw new RangeError(`schema must be ${RESCUE_PRODUCT_SCHEMA}`);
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
      typeof source.fixture !== 'string' ||
      !SHA256.test(source.fixtureSha256) ||
      typeof source.derivedBy !== 'string'
    ) {
      throw new RangeError('source digest or path is malformed');
    }
  }
  if (!Array.isArray(input.rows) || input.rows.length === 0) throw new RangeError('rows must be a non-empty list');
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

function finalCorrectOf(row: RescueProductRow): boolean {
  return row.rescue === 'abstained' ? row.adversarial : row.baseCorrect;
}

function stratumOf(
  rows: readonly RescueProductRow[],
  adversarial: boolean,
  citationMissing: boolean,
): RescueErrorStratum {
  const selected = rows.filter((row) => row.adversarial === adversarial && row.citationMissing === citationMissing);
  const baseCorrect = selected.filter((row) => row.baseCorrect).length;
  const finalCorrect = selected.filter((row) => finalCorrectOf(row)).length;
  return {
    adversarial,
    citationMissing,
    n: selected.length,
    baseCorrect,
    baseErrors: selected.length - baseCorrect,
    finalCorrect,
    finalErrors: selected.length - finalCorrect,
  };
}

function errorBudgetOf(rows: readonly RescueProductRow[], final: boolean): RescueErrorBudget {
  const wrong = (row: RescueProductRow): boolean => (final ? !finalCorrectOf(row) : !row.baseCorrect);
  const adversarialErrors = rows.filter((row) => row.adversarial && wrong(row)).length;
  const answerableCompleteErrors = rows.filter(
    (row) => !row.adversarial && !row.citationMissing && wrong(row),
  ).length;
  const answerableMissingErrors = rows.filter(
    (row) => !row.adversarial && row.citationMissing && wrong(row),
  ).length;
  return {
    adversarialErrors,
    answerableCompleteErrors,
    answerableMissingErrors,
    totalErrors: adversarialErrors + answerableCompleteErrors + answerableMissingErrors,
  };
}

function readingsOf(rows: readonly RescueProductRow[]): RescueProductReadings {
  const n = rows.length;
  const baseCorrect = rows.filter((row) => row.baseCorrect).length;
  const finalCorrect = rows.filter((row) => finalCorrectOf(row)).length;
  const baseAccuracy = round4(baseCorrect / n);
  const finalAccuracy = round4(finalCorrect / n);
  const released = rows.filter((row) => row.rescue === 'released').length;
  const abstained = rows.filter((row) => row.rescue === 'abstained').length;
  const adversarialGains = rows.filter(
    (row) => row.rescue === 'abstained' && row.adversarial && !row.baseCorrect,
  ).length;
  const answerableLosses = rows.filter(
    (row) => row.rescue === 'abstained' && !row.adversarial && row.baseCorrect,
  ).length;
  const adversarialAbstained = rows.filter(
    (row) => row.rescue === 'abstained' && row.adversarial,
  ).length;
  return {
    n,
    baseCorrect,
    baseAccuracy,
    finalCorrect,
    finalAccuracy,
    deltaCorrect: finalCorrect - baseCorrect,
    deltaPp: round4((finalAccuracy - baseAccuracy) * 100),
    sotaReferenceAccuracy: RESCUE_PRODUCT_CONFIG.sotaReferenceAccuracy,
    gapToSotaPp: round4((RESCUE_PRODUCT_CONFIG.sotaReferenceAccuracy - finalAccuracy) * 100),
    strata: [
      stratumOf(rows, false, false),
      stratumOf(rows, false, true),
      stratumOf(rows, true, false),
      stratumOf(rows, true, true),
    ],
    baseErrorBudget: errorBudgetOf(rows, false),
    finalErrorBudget: errorBudgetOf(rows, true),
    rescuePolicy: {
      released,
      abstained,
      adversarialGains,
      answerableLosses,
      deltaCorrect: adversarialGains - answerableLosses,
      precision: abstained === 0 ? 0 : round4(adversarialAbstained / abstained),
    },
    cost: {
      baseRecordCny: RESCUE_PRODUCT_CONFIG.baseRecordCny,
      parentCheckCny: RESCUE_PRODUCT_CONFIG.parentCheckCny,
      rescueCny: RESCUE_PRODUCT_CONFIG.rescueCny,
      layeredTotalCny: round4(
        RESCUE_PRODUCT_CONFIG.baseRecordCny +
          RESCUE_PRODUCT_CONFIG.parentCheckCny +
          RESCUE_PRODUCT_CONFIG.rescueCny,
      ),
      incrementalReadCny: round4(RESCUE_PRODUCT_CONFIG.parentCheckCny + RESCUE_PRODUCT_CONFIG.rescueCny),
    },
  };
}

function verdictsOf(readings: RescueProductReadings, rows: readonly RescueProductRow[]): RescueProductVerdicts {
  const checks = {
    rowsAligned:
      readings.n === RESCUE_PRODUCT_CONFIG.splitTasks &&
      rows.every((row) => row.adversarial === (row.category === 5)),
    baseMatchesRecordedScore: readings.baseCorrect === 1047 && readings.baseAccuracy === 0.5272,
    rescueRowsMatchParentCheck:
      readings.rescuePolicy.released + readings.rescuePolicy.abstained === RESCUE_PRODUCT_CONFIG.rescueRows,
    finalMatchesRecordedRescueSplit: readings.finalCorrect === 1208 && readings.finalAccuracy === 0.6083,
    rescuePolicyPositive: readings.rescuePolicy.deltaCorrect > 0 && readings.finalCorrect > readings.baseCorrect,
    rescuePrecisionAboveHalf: readings.rescuePolicy.precision > 0.5,
    readingErrorsExceedMissingErrors:
      readings.finalErrorBudget.answerableCompleteErrors > readings.finalErrorBudget.answerableMissingErrors,
    adversarialErrorsBelowBase:
      readings.finalErrorBudget.adversarialErrors < readings.baseErrorBudget.adversarialErrors,
    gapToSotaAboveThirtyPoints: readings.gapToSotaPp > 30,
  };
  return { ...checks, replicationVerified: Object.values(checks).every((value) => value === true) };
}

export function buildRescueProductGate(
  input: RescueProductInput,
  expectedSha: string,
): MemoryRescueProductRecord {
  validateRescueProductInput(input, expectedSha);
  const readings = readingsOf(input.rows);
  return {
    schema: RESCUE_PRODUCT_SCHEMA,
    metric: input.metric ?? RESCUE_PRODUCT_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: validateConfig(input.config),
    sources: input.sources,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings, input.rows),
    reference: input.reference,
    notes: input.notes,
    limitations: RESCUE_PRODUCT_LIMITATIONS,
  };
}

export function checkRescueProductGate(
  record: MemoryRescueProductRecord,
  input: RescueProductInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildRescueProductGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-rescue-product: the record does not recompute from its inputs');
  }
}

export function rescueProductLines(record: MemoryRescueProductRecord): string[] {
  const readings = record.readings;
  const lines = [
    `[memory-rescue-product] n=${String(readings.n)} baseCorrect=${String(readings.baseCorrect)} baseAccuracy=${readings.baseAccuracy.toFixed(4)} finalCorrect=${String(readings.finalCorrect)} finalAccuracy=${readings.finalAccuracy.toFixed(4)} deltaCorrect=${String(readings.deltaCorrect)} deltaPp=${readings.deltaPp.toFixed(4)} sota=${readings.sotaReferenceAccuracy.toFixed(4)} gapToSotaPp=${readings.gapToSotaPp.toFixed(4)}`,
    ...readings.strata.map(
      (entry) =>
        `[memory-rescue-product] stratum adversarial=${String(entry.adversarial)} citationMissing=${String(entry.citationMissing)} n=${String(entry.n)} baseCorrect=${String(entry.baseCorrect)} baseErrors=${String(entry.baseErrors)} finalCorrect=${String(entry.finalCorrect)} finalErrors=${String(entry.finalErrors)}`,
    ),
    `[memory-rescue-product] baseErrors adversarial=${String(readings.baseErrorBudget.adversarialErrors)} answerableComplete=${String(readings.baseErrorBudget.answerableCompleteErrors)} answerableMissing=${String(readings.baseErrorBudget.answerableMissingErrors)} total=${String(readings.baseErrorBudget.totalErrors)}`,
    `[memory-rescue-product] finalErrors adversarial=${String(readings.finalErrorBudget.adversarialErrors)} answerableComplete=${String(readings.finalErrorBudget.answerableCompleteErrors)} answerableMissing=${String(readings.finalErrorBudget.answerableMissingErrors)} total=${String(readings.finalErrorBudget.totalErrors)}`,
    `[memory-rescue-product] rescuePolicy released=${String(readings.rescuePolicy.released)} abstained=${String(readings.rescuePolicy.abstained)} adversarialGains=${String(readings.rescuePolicy.adversarialGains)} answerableLosses=${String(readings.rescuePolicy.answerableLosses)} deltaCorrect=${String(readings.rescuePolicy.deltaCorrect)} precision=${readings.rescuePolicy.precision.toFixed(4)}`,
    `[memory-rescue-product] cost baseRecordCny=${readings.cost.baseRecordCny.toFixed(4)} parentCheckCny=${readings.cost.parentCheckCny.toFixed(4)} rescueCny=${readings.cost.rescueCny.toFixed(4)} layeredTotalCny=${readings.cost.layeredTotalCny.toFixed(4)} incrementalReadCny=${readings.cost.incrementalReadCny.toFixed(4)}`,
  ];
  const verdicts = record.verdicts;
  lines.push(
    `[memory-rescue-product] verdicts rowsAligned=${String(verdicts.rowsAligned)} baseMatchesRecordedScore=${String(verdicts.baseMatchesRecordedScore)} rescueRowsMatchParentCheck=${String(verdicts.rescueRowsMatchParentCheck)} finalMatchesRecordedRescueSplit=${String(verdicts.finalMatchesRecordedRescueSplit)} rescuePolicyPositive=${String(verdicts.rescuePolicyPositive)} rescuePrecisionAboveHalf=${String(verdicts.rescuePrecisionAboveHalf)} readingErrorsExceedMissingErrors=${String(verdicts.readingErrorsExceedMissingErrors)} adversarialErrorsBelowBase=${String(verdicts.adversarialErrorsBelowBase)} gapToSotaAboveThirtyPoints=${String(verdicts.gapToSotaAboveThirtyPoints)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export { sha256Hex as rescueProductSha256 };
