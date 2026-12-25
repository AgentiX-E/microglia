/**
 * R417 — zero-call answer-shaping ablation on the staged LoCoMo replies.
 *
 * ## Why this gate exists
 *
 * R416 sorted the 778 residual errors: 89 rows already carry the gold string or its majority
 * stems inside the reply (exact_gold_substring 9, gold_stems_majority 80), and 187 more carry
 * part of it. The recorded replies are verbose temporal ranges whose token precision fails the
 * official F1 threshold. This gate re-scores fixed, pre-registered post-processing rewrites of
 * the recorded replies against the official LoCoMo metric with no model call:
 *
 *   - `identity` - the recorded reply unchanged (the control and the R413 staged score);
 *   - `firstClause` - the reply up to its first `;`, em dash or spaced hyphen clause;
 *   - `monthYear` - the first `Month YYYY` span when the reply contains one, otherwise unchanged.
 *
 * Every row keeps the staged outcome: abstained rows stay abstentions (correct only for
 * adversarial rows), while outside/released rows are re-scored on the shaped reply.
 *
 * ## What it is not
 *
 * The rewrites are lexical post-processing candidates evaluated on recorded replies, not a new
 * model run and not a retriever; the win is concentrated in category 2 (temporal) and is quoted
 * with its gains and losses rather than as a leaderboard result.
 */
import { createHash } from 'node:crypto';

export const ANSWER_SHAPING_GATE_SCHEMA = 'microglia.memory-locomo-answer-shaping-gate/1';
export const ANSWER_SHAPING_GATE_METRIC = 'memory-locomo-answer-shaping@postprocess-ablation/1';

export type AnswerShapingConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly splitTasks: number;
  readonly stagedCorrect: number;
  readonly firstClauseCorrect: number;
  readonly monthYearCorrect: number;
  readonly monthYearGains: number;
  readonly monthYearLosses: number;
  readonly monthYearMatched: number;
  readonly sotaReferenceAccuracy: number;
};

export const ANSWER_SHAPING_CONFIG: AnswerShapingConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  splitTasks: 1986,
  stagedCorrect: 1208,
  firstClauseCorrect: 1208,
  monthYearCorrect: 1221,
  monthYearGains: 17,
  monthYearLosses: 4,
  monthYearMatched: 180,
  sotaReferenceAccuracy: 0.947,
};

export const ANSWER_SHAPING_LIMITATIONS: readonly string[] = [
  'the shapers are lexical post-processing rules scored on recorded replies; no model, embedding or network call is made and no retrieval change is claimed',
  'three shapers are read side by side; the monthYear win is concentrated in category 2 (temporal) and may not transfer to other datasets or reply styles',
  'the official LoCoMo item metric is a thresholded token F1; a shorter span can win by precision while losing detail, which is why losses are reported with gains',
  'the SOTA accuracy is an externally reported reference registered for the gap reading and is not re-measured',
];

export const ANSWER_SHAPING_SHAPERS = ['identity', 'firstClause', 'monthYear'] as const;
export type AnswerShapingShaper = (typeof ANSWER_SHAPING_SHAPERS)[number];
export const ANSWER_SHAPING_OUTCOMES = ['outside', 'released', 'abstained'] as const;
export type AnswerShapingOutcome = (typeof ANSWER_SHAPING_OUTCOMES)[number];
export const ANSWER_SHAPING_CATEGORIES = [1, 2, 3, 4, 5] as const;
export type AnswerShapingCategory = (typeof ANSWER_SHAPING_CATEGORIES)[number];

export type AnswerShapingRow = {
  readonly id: string;
  readonly category: AnswerShapingCategory;
  readonly adversarial: boolean;
  readonly outcome: AnswerShapingOutcome;
  readonly identityCorrect: boolean;
  readonly firstClauseCorrect: boolean;
  readonly monthYearCorrect: boolean;
  readonly monthYearMatched: boolean;
  readonly replyTokens: number;
  readonly shapedTokens: number;
};

export type AnswerShapingSource = {
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type AnswerShapingInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: AnswerShapingConfig;
  readonly sources: readonly AnswerShapingSource[];
  readonly rows: readonly AnswerShapingRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type AnswerShapingCategoryReading = {
  readonly category: AnswerShapingCategory;
  readonly n: number;
  readonly identityCorrect: number;
  readonly firstClauseCorrect: number;
  readonly monthYearCorrect: number;
  readonly monthYearGains: number;
  readonly monthYearLosses: number;
  readonly monthYearMatched: number;
};

export type AnswerShapingReadings = {
  readonly n: number;
  readonly identityCorrect: number;
  readonly identityAccuracy: number;
  readonly firstClauseCorrect: number;
  readonly firstClauseDelta: number;
  readonly monthYearCorrect: number;
  readonly monthYearAccuracy: number;
  readonly monthYearDelta: number;
  readonly monthYearGains: number;
  readonly monthYearLosses: number;
  readonly monthYearMatched: number;
  readonly monthYearMatchedGains: number;
  readonly monthYearMatchedLosses: number;
  readonly sotaReferenceAccuracy: number;
  readonly gapToSotaPp: number;
  readonly categories: readonly AnswerShapingCategoryReading[];
};

export type AnswerShapingVerdicts = {
  readonly rowsAligned: boolean;
  readonly identityMatchesStagedGate: boolean;
  readonly firstClauseNotHarmful: boolean;
  readonly monthYearNetPositive: boolean;
  readonly monthYearGainsExceedLosses: boolean;
  readonly monthYearGainsMatchNetDelta: boolean;
  readonly monthYearBelowSota: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryAnswerShapingRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: AnswerShapingConfig;
  readonly sources: readonly AnswerShapingSource[];
  readonly rows: readonly AnswerShapingRow[];
  readonly readings: AnswerShapingReadings;
  readonly verdicts: AnswerShapingVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

const SHA256 = /^[0-9a-f]{64}$/;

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

function requireBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${label} must be boolean`);
  return value;
}

function requireNonNegativeInteger(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer`);
  }
  return value;
}

function isOutcome(value: unknown): value is AnswerShapingOutcome {
  return value === 'outside' || value === 'released' || value === 'abstained';
}

function isCategory(value: unknown): value is AnswerShapingCategory {
  return typeof value === 'number' && ANSWER_SHAPING_CATEGORIES.includes(value as AnswerShapingCategory);
}

function validateConfig(raw: unknown): AnswerShapingConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (
    value['lane'] !== ANSWER_SHAPING_CONFIG.lane ||
    value['arm'] !== ANSWER_SHAPING_CONFIG.arm ||
    value['splitTasks'] !== ANSWER_SHAPING_CONFIG.splitTasks ||
    value['stagedCorrect'] !== ANSWER_SHAPING_CONFIG.stagedCorrect ||
    value['firstClauseCorrect'] !== ANSWER_SHAPING_CONFIG.firstClauseCorrect ||
    value['monthYearCorrect'] !== ANSWER_SHAPING_CONFIG.monthYearCorrect ||
    value['monthYearGains'] !== ANSWER_SHAPING_CONFIG.monthYearGains ||
    value['monthYearLosses'] !== ANSWER_SHAPING_CONFIG.monthYearLosses ||
    value['monthYearMatched'] !== ANSWER_SHAPING_CONFIG.monthYearMatched ||
    value['sotaReferenceAccuracy'] !== ANSWER_SHAPING_CONFIG.sotaReferenceAccuracy
  ) {
    throw new RangeError('config does not match the registered answer-shaping constants');
  }
  return { ...(value as unknown as AnswerShapingConfig) };
}

function validateRow(raw: unknown): AnswerShapingRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  const id = requireString(value['id'], 'row.id');
  const category = value['category'];
  if (!isCategory(category)) throw new RangeError(`row ${id}.category must be 1..5`);
  const adversarial = requireBoolean(value['adversarial'], `row ${id}.adversarial`);
  const outcome = value['outcome'];
  if (!isOutcome(outcome)) throw new RangeError(`row ${id}.outcome must be outside, released or abstained`);
  const identityCorrect = requireBoolean(value['identityCorrect'], `row ${id}.identityCorrect`);
  const firstClauseCorrect = requireBoolean(value['firstClauseCorrect'], `row ${id}.firstClauseCorrect`);
  const monthYearCorrect = requireBoolean(value['monthYearCorrect'], `row ${id}.monthYearCorrect`);
  const monthYearMatched = requireBoolean(value['monthYearMatched'], `row ${id}.monthYearMatched`);
  const replyTokens = requireNonNegativeInteger(value['replyTokens'], `row ${id}.replyTokens`);
  const shapedTokens = requireNonNegativeInteger(value['shapedTokens'], `row ${id}.shapedTokens`);
  if (outcome === 'abstained') {
    if (
      identityCorrect !== adversarial ||
      firstClauseCorrect !== adversarial ||
      monthYearCorrect !== adversarial
    ) {
      throw new RangeError(`row ${id} is an abstained row and every shaper must equal the adversarial verdict`);
    }
  }
  if (!monthYearMatched) {
    if (monthYearCorrect !== identityCorrect) throw new RangeError(`row ${id}.monthYearCorrect disagrees with identity`);
    if (shapedTokens !== replyTokens) throw new RangeError(`row ${id}.shapedTokens differs without a match`);
  } else {
    if (shapedTokens > replyTokens) throw new RangeError(`row ${id}.shapedTokens exceeds replyTokens`);
    if (replyTokens < 2) throw new RangeError(`row ${id}.replyTokens cannot carry a month-year match`);
  }
  return {
    id,
    category,
    adversarial,
    outcome,
    identityCorrect,
    firstClauseCorrect,
    monthYearCorrect,
    monthYearMatched,
    replyTokens,
    shapedTokens,
  };
}

function validateSource(raw: unknown): AnswerShapingSource {
  if (raw === null || typeof raw !== 'object') throw new RangeError('source must be an object');
  const value = raw as Record<string, unknown>;
  const record = requireString(value['record'], 'source.record');
  const recordSha256 = requireString(value['recordSha256'], 'source.recordSha256');
  const fixture = requireString(value['fixture'], 'source.fixture');
  const fixtureSha256 = requireString(value['fixtureSha256'], 'source.fixtureSha256');
  const derivedBy = requireString(value['derivedBy'], 'source.derivedBy');
  if (!SHA256.test(recordSha256)) throw new RangeError('source.recordSha256 must be a sha256 hex digest');
  if (!SHA256.test(fixtureSha256)) throw new RangeError('source.fixtureSha256 must be a sha256 hex digest');
  return { record, recordSha256, fixture, fixtureSha256, derivedBy };
}

export function validateAnswerShapingInput(input: AnswerShapingInput, expectedSha: string): void {
  if (input.schema !== ANSWER_SHAPING_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${ANSWER_SHAPING_GATE_SCHEMA}`);
  }
  if (input.source.sha256 !== expectedSha || !SHA256.test(input.source.sha256)) {
    throw new RangeError('source.sha256 does not match the fixture bytes');
  }
  validateConfig(input.config);
  if (!Array.isArray(input.sources) || input.sources.length === 0) {
    throw new RangeError('sources must name at least one source record');
  }
  for (const source of input.sources) validateSource(source);
  if (!Array.isArray(input.rows) || input.rows.length !== input.config.splitTasks) {
    throw new RangeError(`rows must carry ${String(input.config.splitTasks)} rows of the official split`);
  }
  if (
    !Array.isArray(input.reference) ||
    input.reference.length === 0 ||
    !input.reference.every((entry) => typeof entry === 'string' && entry.length > 0)
  ) {
    throw new RangeError('reference must name at least one source');
  }
  if (
    !Array.isArray(input.notes) ||
    input.notes.length === 0 ||
    !input.notes.every((entry) => typeof entry === 'string' && entry.length > 0)
  ) {
    throw new RangeError('notes must state the reading context');
  }
  const seen = new Set<string>();
  for (const raw of input.rows) {
    const row = validateRow(raw);
    if (seen.has(row.id)) throw new RangeError(`duplicate row id ${row.id}`);
    seen.add(row.id);
  }
}

function readingsOf(rows: readonly AnswerShapingRow[]): AnswerShapingReadings {
  const n = rows.length;
  const identityCorrect = rows.filter((row) => row.identityCorrect).length;
  const firstClauseCorrect = rows.filter((row) => row.firstClauseCorrect).length;
  const monthYearCorrect = rows.filter((row) => row.monthYearCorrect).length;
  const gainsRows = rows.filter((row) => row.monthYearCorrect && !row.identityCorrect);
  const lossRows = rows.filter((row) => row.identityCorrect && !row.monthYearCorrect);
  const matchedRows = rows.filter((row) => row.monthYearMatched);
  const monthYearAccuracy = round4(monthYearCorrect / n);
  const categories: AnswerShapingCategoryReading[] = ANSWER_SHAPING_CATEGORIES.map((category) => {
    const members = rows.filter((row) => row.category === category);
    return {
      category,
      n: members.length,
      identityCorrect: members.filter((row) => row.identityCorrect).length,
      firstClauseCorrect: members.filter((row) => row.firstClauseCorrect).length,
      monthYearCorrect: members.filter((row) => row.monthYearCorrect).length,
      monthYearGains: members.filter((row) => row.monthYearCorrect && !row.identityCorrect).length,
      monthYearLosses: members.filter((row) => row.identityCorrect && !row.monthYearCorrect).length,
      monthYearMatched: members.filter((row) => row.monthYearMatched).length,
    };
  });
  return {
    n,
    identityCorrect,
    identityAccuracy: round4(identityCorrect / n),
    firstClauseCorrect,
    firstClauseDelta: firstClauseCorrect - identityCorrect,
    monthYearCorrect,
    monthYearAccuracy,
    monthYearDelta: monthYearCorrect - identityCorrect,
    monthYearGains: gainsRows.length,
    monthYearLosses: lossRows.length,
    monthYearMatched: matchedRows.length,
    monthYearMatchedGains: gainsRows.filter((row) => row.monthYearMatched).length,
    monthYearMatchedLosses: lossRows.filter((row) => row.monthYearMatched).length,
    sotaReferenceAccuracy: ANSWER_SHAPING_CONFIG.sotaReferenceAccuracy,
    gapToSotaPp: round4((ANSWER_SHAPING_CONFIG.sotaReferenceAccuracy - monthYearAccuracy) * 100),
    categories,
  };
}

function verdictsOf(readings: AnswerShapingReadings): AnswerShapingVerdicts {
  const verdicts = {
    rowsAligned: readings.n === ANSWER_SHAPING_CONFIG.splitTasks,
    identityMatchesStagedGate:
      readings.identityCorrect === ANSWER_SHAPING_CONFIG.stagedCorrect &&
      readings.identityAccuracy === round4(ANSWER_SHAPING_CONFIG.stagedCorrect / ANSWER_SHAPING_CONFIG.splitTasks),
    firstClauseNotHarmful: readings.firstClauseDelta >= 0,
    monthYearNetPositive: readings.monthYearCorrect > readings.identityCorrect,
    monthYearGainsExceedLosses: readings.monthYearGains > readings.monthYearLosses,
    monthYearGainsMatchNetDelta: readings.monthYearDelta === readings.monthYearGains - readings.monthYearLosses,
    monthYearBelowSota: readings.monthYearAccuracy < ANSWER_SHAPING_CONFIG.sotaReferenceAccuracy,
    replicationVerified: false,
  };
  const allTrue =
    verdicts.rowsAligned &&
    verdicts.identityMatchesStagedGate &&
    verdicts.firstClauseNotHarmful &&
    verdicts.monthYearNetPositive &&
    verdicts.monthYearGainsExceedLosses &&
    verdicts.monthYearGainsMatchNetDelta &&
    verdicts.monthYearBelowSota;
  return { ...verdicts, replicationVerified: allTrue };
}

export function buildAnswerShapingGate(input: AnswerShapingInput, expectedSha: string): MemoryAnswerShapingRecord {
  validateAnswerShapingInput(input, expectedSha);
  const readings = readingsOf(input.rows);
  return {
    schema: ANSWER_SHAPING_GATE_SCHEMA,
    metric: input.metric ?? ANSWER_SHAPING_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: validateConfig(input.config),
    sources: input.sources,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings),
    reference: input.reference,
    notes: input.notes,
    limitations: ANSWER_SHAPING_LIMITATIONS,
  };
}

export function checkAnswerShapingGate(
  record: MemoryAnswerShapingRecord,
  input: AnswerShapingInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildAnswerShapingGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-answer-shaping: the record does not recompute from its inputs');
  }
}

export function answerShapingGateLines(record: MemoryAnswerShapingRecord): string[] {
  const readings = record.readings;
  const categoryLine = readings.categories
    .map(
      (entry) =>
        `cat${String(entry.category)}=n${String(entry.n)}/id${String(entry.identityCorrect)}/first${String(entry.firstClauseCorrect)}/month${String(entry.monthYearCorrect)}/gains${String(entry.monthYearGains)}/losses${String(entry.monthYearLosses)}/matched${String(entry.monthYearMatched)}`,
    )
    .join(' ');
  const verdicts = record.verdicts;
  return [
    `[memory-answer-shaping] n=${String(readings.n)} identity=${String(readings.identityCorrect)}(${readings.identityAccuracy.toFixed(4)}) firstClause=${String(readings.firstClauseCorrect)}(${String(readings.firstClauseDelta)}) monthYear=${String(readings.monthYearCorrect)}(${readings.monthYearAccuracy.toFixed(4)}) delta=${String(readings.monthYearDelta)} gains=${String(readings.monthYearGains)} losses=${String(readings.monthYearLosses)} sota=${readings.sotaReferenceAccuracy.toFixed(4)} gapToSotaPp=${readings.gapToSotaPp.toFixed(4)}`,
    `[memory-answer-shaping] monthYear matched=${String(readings.monthYearMatched)} matchedGains=${String(readings.monthYearMatchedGains)} matchedLosses=${String(readings.monthYearMatchedLosses)}`,
    `[memory-answer-shaping] categories ${categoryLine}`,
    `[memory-answer-shaping] verdicts rowsAligned=${String(verdicts.rowsAligned)} identityMatchesStagedGate=${String(verdicts.identityMatchesStagedGate)} firstClauseNotHarmful=${String(verdicts.firstClauseNotHarmful)} monthYearNetPositive=${String(verdicts.monthYearNetPositive)} monthYearGainsExceedLosses=${String(verdicts.monthYearGainsExceedLosses)} monthYearGainsMatchNetDelta=${String(verdicts.monthYearGainsMatchNetDelta)} monthYearBelowSota=${String(verdicts.monthYearBelowSota)} replicationVerified=${String(verdicts.replicationVerified)}`,
  ];
}

export { sha256Hex as answerShapingSha256 };
