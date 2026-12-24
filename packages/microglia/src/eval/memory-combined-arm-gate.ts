/**
 * R408 — the combined arm (hybrid retrieval plus polarity read) against the polarity default.
 *
 * ## What is already known
 *
 * Four full-split LongMemEval-S records share one fixture (`fbad039f…`), one model and one judge:
 *
 *   - R391 lexical window, 386/500 = 0.7720, LLM CNY 2.4588;
 *   - R394 prefiltered hybrid window, 396/500 = 0.7920, LLM CNY 2.4725 plus embedding CNY 3.1084;
 *   - R395 read-side polarity window, 401/500 = 0.8020, LLM CNY 2.8649 and no embedding;
 *   - R407 combined hybrid-pre32 retrieval with the polarity read, 401/500 = 0.8020, LLM CNY
 *     2.4869 plus embedding CNY 3.1084.
 *
 * R403 showed polarity beating hybrid and staying cheaper; R407 is the arm that applies both at
 * once. This gate joins the four records item by item on the same 500 tasks, computes the three
 * new pairwise exact McNemar tables, per-question-type strata, and prices the combined arm's
 * recorded and cold-adjusted LLM bill beside its embedding bill. It makes no model, embedding or
 * network call.
 *
 * ## What it is not
 *
 * The records ran in different rounds under different warm-cache conditions; the cold-adjusted
 * LLM bill is a counterfactual that re-prices cached prompt tokens at the miss rate. Embedding is
 * billed as recorded. The gate measures add-on accuracy and cost; it does not retune the prefilter
 * width or the polarity placement.
 */
import { createHash } from 'node:crypto';
import { mcnemarExact } from '../protocol/index.js';

export const COMBINED_ARM_GATE_SCHEMA = 'microglia.memory-combined-arm-gate/1';
export const COMBINED_ARM_GATE_METRIC = 'memory-combined-arm@add-on-accuracy-cost/1';

export type CombinedArmConfig = {
  readonly lane: 'longmemeval-s';
  readonly lexicalArm: string;
  readonly hybridArm: string;
  readonly polarityArm: string;
  readonly combinedArm: string;
};

export const COMBINED_ARM_CONFIG: CombinedArmConfig = {
  lane: 'longmemeval-s',
  lexicalArm: 'cortex-notes-window-stem-time',
  hybridArm: 'cortex-notes-window-stem-time-hybrid-pre32',
  polarityArm: 'cortex-notes-window-stem-time-polarity',
  combinedArm: 'cortex-notes-window-stem-time-hybrid-pre32-polarity',
};

export const COMBINED_ARM_LIMITATIONS: readonly string[] = [
  'the four records ran in different rounds and warm-cache conditions; recorded bills are compared as recorded beside a cold-adjusted LLM bill that is a counterfactual',
  'embeddings are billed as recorded and their recorded token and call totals are not cold-adjusted',
  'the combined arm reuses the R394 top-32 prefilter and the R395 polarity placement; neither is retuned here',
  'no model, embedding or network call is made; the gate recomputes only from committed fixtures and records',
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
const CORRECT_FIELDS = ['lexicalCorrect', 'hybridCorrect', 'polarityCorrect', 'combinedCorrect'] as const;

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

export type CombinedArmBilling = {
  readonly record: string;
  readonly sha256: string;
  readonly arm: string;
  readonly calls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly llmCny: number;
  readonly coldAdjustedCny: number;
  readonly embeddingTokens: number;
  readonly embeddingCalls: number;
  readonly embeddingCny: number;
};

export type CombinedArmRow = {
  readonly id: string;
  readonly questionType: string;
  readonly lexicalCorrect: boolean;
  readonly hybridCorrect: boolean;
  readonly polarityCorrect: boolean;
  readonly combinedCorrect: boolean;
};

export type CombinedArmFixture = {
  readonly path: string;
  readonly sha256: string;
  readonly tasks: number;
  readonly model: string;
  readonly judge: boolean;
};

export type CombinedArmInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: CombinedArmConfig;
  readonly fixture: CombinedArmFixture;
  readonly arms: {
    readonly lexical: CombinedArmBilling;
    readonly hybrid: CombinedArmBilling;
    readonly polarity: CombinedArmBilling;
    readonly combined: CombinedArmBilling;
  };
  readonly rows: readonly CombinedArmRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type CombinedArmSummary = {
  readonly arm: string;
  readonly record: string;
  readonly planned: number;
  readonly correct: number;
  readonly accuracy: number;
  readonly llmCny: number;
  readonly coldAdjustedCny: number;
  readonly embeddingCny: number;
  readonly totalCny: number;
  readonly coldTotalCny: number;
};

export type CombinedArmPairing = {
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

export type CombinedArmStratum = {
  readonly questionType: string;
  readonly n: number;
  readonly lexicalCorrect: number;
  readonly hybridCorrect: number;
  readonly polarityCorrect: number;
  readonly combinedCorrect: number;
};

export type CombinedArmCostReading = {
  readonly combinedEmbeddingCny: number;
  readonly combinedTotalCny: number;
  readonly polarityTotalCny: number;
  readonly combinedSurchargeCny: number;
  readonly combinedColdSurchargeCny: number;
  readonly combinedCostMultiple: number;
  readonly combinedEmbeddingShare: number;
};

export type CombinedArmReadings = {
  readonly n: number;
  readonly arms: {
    readonly lexical: CombinedArmSummary;
    readonly hybrid: CombinedArmSummary;
    readonly polarity: CombinedArmSummary;
    readonly combined: CombinedArmSummary;
  };
  readonly pairings: {
    readonly combinedVsPolarity: CombinedArmPairing;
    readonly combinedVsHybrid: CombinedArmPairing;
    readonly combinedVsLexical: CombinedArmPairing;
  };
  readonly strata: readonly CombinedArmStratum[];
  readonly cost: CombinedArmCostReading;
};

export type CombinedArmVerdicts = {
  readonly rowsAligned: boolean;
  readonly fixtureTasksComplete: boolean;
  readonly combinedAccuracyAboveLexical: boolean;
  readonly combinedAccuracyEqualsPolarity: boolean;
  readonly combinedVsPolarityNotSignificant: boolean;
  readonly combinedVsPolarityNetZero: boolean;
  readonly combinedVsLexicalSignificant: boolean;
  readonly combinedVsHybridNotSignificant: boolean;
  readonly combinedEmbeddingMatchesHybrid: boolean;
  readonly combinedCostsMoreThanPolarity: boolean;
  readonly shippingDefaultStaysPolarity: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryCombinedArmRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: CombinedArmConfig;
  readonly fixture: CombinedArmFixture;
  readonly arms: CombinedArmInput['arms'];
  readonly rows: readonly CombinedArmRow[];
  readonly readings: CombinedArmReadings;
  readonly verdicts: CombinedArmVerdicts;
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

function validateConfig(raw: unknown): CombinedArmConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (value['lane'] !== COMBINED_ARM_CONFIG.lane) throw new RangeError('config.lane must be longmemeval-s');
  if (
    value['lexicalArm'] !== COMBINED_ARM_CONFIG.lexicalArm ||
    value['hybridArm'] !== COMBINED_ARM_CONFIG.hybridArm ||
    value['polarityArm'] !== COMBINED_ARM_CONFIG.polarityArm ||
    value['combinedArm'] !== COMBINED_ARM_CONFIG.combinedArm
  ) {
    throw new RangeError('config arms do not match the registered arms');
  }
  return { ...(value as unknown as CombinedArmConfig) };
}

function validateBilling(raw: unknown, label: string): CombinedArmBilling {
  if (raw === null || typeof raw !== 'object') throw new RangeError(`${label} must be an object`);
  const value = raw as Record<string, unknown>;
  requireString(value['record'], `${label}.record`);
  requireDigest(value['sha256'], `${label}.sha256`);
  requireString(value['arm'], `${label}.arm`);
  for (const field of [
    'calls',
    'promptTokens',
    'cachedTokens',
    'completionTokens',
    'embeddingTokens',
    'embeddingCalls',
  ] as const) {
    if (!isNonNegativeInteger(value[field])) throw new RangeError(`${label}.${field} must be an integer`);
  }
  for (const field of ['llmCny', 'coldAdjustedCny', 'embeddingCny'] as const) {
    if (!isNonNegativeNumber(value[field])) throw new RangeError(`${label}.${field} must be a number`);
  }
  return value as unknown as CombinedArmBilling;
}

function validateRow(raw: unknown): CombinedArmRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  const id = requireString(value['id'], 'row.id');
  const questionType = value['questionType'];
  if (typeof questionType !== 'string' || !(QUESTION_TYPES as readonly string[]).includes(questionType)) {
    throw new RangeError(`row ${id} has an unknown questionType`);
  }
  for (const field of CORRECT_FIELDS) {
    if (typeof value[field] !== 'boolean') throw new RangeError(`row ${id}.${field} must be boolean`);
  }
  return {
    id,
    questionType,
    lexicalCorrect: value['lexicalCorrect'] as boolean,
    hybridCorrect: value['hybridCorrect'] as boolean,
    polarityCorrect: value['polarityCorrect'] as boolean,
    combinedCorrect: value['combinedCorrect'] as boolean,
  };
}

export function validateCombinedArmInput(input: CombinedArmInput, expectedSha: string): void {
  if (input.schema !== COMBINED_ARM_GATE_SCHEMA) throw new RangeError(`schema must be ${COMBINED_ARM_GATE_SCHEMA}`);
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
  validateBilling(input.arms.lexical, 'arms.lexical');
  validateBilling(input.arms.hybrid, 'arms.hybrid');
  validateBilling(input.arms.polarity, 'arms.polarity');
  validateBilling(input.arms.combined, 'arms.combined');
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
  billing: CombinedArmBilling,
  rows: readonly CombinedArmRow[],
  field: (typeof CORRECT_FIELDS)[number],
): CombinedArmSummary {
  const correct = rows.filter((row) => row[field]).length;
  const totalCny = round4(billing.llmCny + billing.embeddingCny);
  return {
    arm: billing.arm,
    record: billing.record,
    planned: rows.length,
    correct,
    accuracy: round4(correct / rows.length),
    llmCny: billing.llmCny,
    coldAdjustedCny: billing.coldAdjustedCny,
    embeddingCny: billing.embeddingCny,
    totalCny,
    coldTotalCny: round4(billing.coldAdjustedCny + billing.embeddingCny),
  };
}

function pairingOf(
  rows: readonly CombinedArmRow[],
  fromField: (typeof CORRECT_FIELDS)[number],
  toField: (typeof CORRECT_FIELDS)[number],
  from: string,
  to: string,
): CombinedArmPairing {
  const bothCorrect = rows.filter((row) => row[fromField] && row[toField]).length;
  const fromOnly = rows.filter((row) => row[fromField] && !row[toField]).length;
  const toOnly = rows.filter((row) => !row[fromField] && row[toField]).length;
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

function strataOf(rows: readonly CombinedArmRow[]): readonly CombinedArmStratum[] {
  return QUESTION_TYPES.map((questionType) => {
    const selected = rows.filter((row) => row.questionType === questionType);
    return {
      questionType,
      n: selected.length,
      lexicalCorrect: selected.filter((row) => row.lexicalCorrect).length,
      hybridCorrect: selected.filter((row) => row.hybridCorrect).length,
      polarityCorrect: selected.filter((row) => row.polarityCorrect).length,
      combinedCorrect: selected.filter((row) => row.combinedCorrect).length,
    };
  }).filter((stratum) => stratum.n > 0);
}

function readingsOf(input: CombinedArmInput): CombinedArmReadings {
  const config = input.config;
  const arms = {
    lexical: summaryOf(input.arms.lexical, input.rows, 'lexicalCorrect'),
    hybrid: summaryOf(input.arms.hybrid, input.rows, 'hybridCorrect'),
    polarity: summaryOf(input.arms.polarity, input.rows, 'polarityCorrect'),
    combined: summaryOf(input.arms.combined, input.rows, 'combinedCorrect'),
  };
  return {
    n: input.rows.length,
    arms,
    pairings: {
      combinedVsPolarity: pairingOf(
        input.rows,
        'polarityCorrect',
        'combinedCorrect',
        config.polarityArm,
        config.combinedArm,
      ),
      combinedVsHybrid: pairingOf(input.rows, 'hybridCorrect', 'combinedCorrect', config.hybridArm, config.combinedArm),
      combinedVsLexical: pairingOf(
        input.rows,
        'lexicalCorrect',
        'combinedCorrect',
        config.lexicalArm,
        config.combinedArm,
      ),
    },
    strata: strataOf(input.rows),
    cost: {
      combinedEmbeddingCny: input.arms.combined.embeddingCny,
      combinedTotalCny: arms.combined.totalCny,
      polarityTotalCny: arms.polarity.totalCny,
      combinedSurchargeCny: round4(arms.combined.totalCny - arms.polarity.totalCny),
      combinedColdSurchargeCny: round4(arms.combined.coldTotalCny - arms.polarity.coldTotalCny),
      combinedCostMultiple: round4(arms.combined.totalCny / arms.polarity.totalCny),
      combinedEmbeddingShare: round4(input.arms.combined.embeddingCny / arms.combined.totalCny),
    },
  };
}

function verdictsOf(readings: CombinedArmReadings, input: CombinedArmInput): CombinedArmVerdicts {
  const { arms, pairings, cost } = readings;
  const rowsAligned =
    readings.n === input.fixture.tasks &&
    arms.lexical.planned === readings.n &&
    arms.hybrid.planned === readings.n &&
    arms.polarity.planned === readings.n &&
    arms.combined.planned === readings.n;
  const checks = {
    rowsAligned,
    fixtureTasksComplete: readings.n === 500,
    combinedAccuracyAboveLexical: arms.combined.accuracy > arms.lexical.accuracy,
    combinedAccuracyEqualsPolarity: arms.combined.accuracy === arms.polarity.accuracy,
    combinedVsPolarityNotSignificant: pairings.combinedVsPolarity.mcnemarP >= 0.05,
    combinedVsPolarityNetZero: pairings.combinedVsPolarity.gains === pairings.combinedVsPolarity.losses,
    combinedVsLexicalSignificant: pairings.combinedVsLexical.mcnemarP < 0.05,
    combinedVsHybridNotSignificant: pairings.combinedVsHybrid.mcnemarP >= 0.05,
    combinedEmbeddingMatchesHybrid:
      input.arms.combined.embeddingCny === input.arms.hybrid.embeddingCny &&
      input.arms.combined.embeddingTokens === input.arms.hybrid.embeddingTokens &&
      input.arms.combined.embeddingCalls === input.arms.hybrid.embeddingCalls &&
      input.arms.polarity.embeddingCny === 0,
    combinedCostsMoreThanPolarity: cost.combinedTotalCny > cost.polarityTotalCny,
    shippingDefaultStaysPolarity:
      arms.combined.accuracy <= arms.polarity.accuracy && cost.combinedTotalCny > cost.polarityTotalCny,
  };
  return { ...checks, replicationVerified: Object.values(checks).every((value) => value === true) };
}

export function buildMemoryCombinedArmGate(input: CombinedArmInput, expectedSha: string): MemoryCombinedArmRecord {
  validateCombinedArmInput(input, expectedSha);
  const readings = readingsOf(input);
  return {
    schema: COMBINED_ARM_GATE_SCHEMA,
    metric: input.metric ?? COMBINED_ARM_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: validateConfig(input.config),
    fixture: input.fixture,
    arms: input.arms,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings, input),
    reference: input.reference,
    notes: input.notes,
    limitations: COMBINED_ARM_LIMITATIONS,
  };
}

export function checkMemoryCombinedArmGate(
  record: MemoryCombinedArmRecord,
  input: CombinedArmInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryCombinedArmGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-combined-arm: the record does not recompute from its inputs');
  }
}

export function memoryCombinedArmLines(record: MemoryCombinedArmRecord): string[] {
  const readings = record.readings;
  const { arms, pairings, cost } = readings;
  const lines = [
    `[memory-combined-arm] n=${String(readings.n)} fixture=${record.fixture.sha256.slice(0, 8)}`,
    `[memory-combined-arm] arm=lexical ${arms.lexical.arm} correct=${String(arms.lexical.correct)}/${String(arms.lexical.planned)}=${arms.lexical.accuracy.toFixed(4)} llmCny=${arms.lexical.llmCny.toFixed(4)} coldCny=${arms.lexical.coldAdjustedCny.toFixed(4)} totalCny=${arms.lexical.totalCny.toFixed(4)}`,
    `[memory-combined-arm] arm=hybrid ${arms.hybrid.arm} correct=${String(arms.hybrid.correct)}/${String(arms.hybrid.planned)}=${arms.hybrid.accuracy.toFixed(4)} llmCny=${arms.hybrid.llmCny.toFixed(4)} coldCny=${arms.hybrid.coldAdjustedCny.toFixed(4)} embeddingCny=${arms.hybrid.embeddingCny.toFixed(4)} totalCny=${arms.hybrid.totalCny.toFixed(4)}`,
    `[memory-combined-arm] arm=polarity ${arms.polarity.arm} correct=${String(arms.polarity.correct)}/${String(arms.polarity.planned)}=${arms.polarity.accuracy.toFixed(4)} llmCny=${arms.polarity.llmCny.toFixed(4)} coldCny=${arms.polarity.coldAdjustedCny.toFixed(4)} totalCny=${arms.polarity.totalCny.toFixed(4)}`,
    `[memory-combined-arm] arm=combined ${arms.combined.arm} correct=${String(arms.combined.correct)}/${String(arms.combined.planned)}=${arms.combined.accuracy.toFixed(4)} llmCny=${arms.combined.llmCny.toFixed(4)} coldCny=${arms.combined.coldAdjustedCny.toFixed(4)} embeddingCny=${arms.combined.embeddingCny.toFixed(4)} totalCny=${arms.combined.totalCny.toFixed(4)}`,
    `[memory-combined-arm] pairing=combinedVsPolarity gains=${String(pairings.combinedVsPolarity.gains)} losses=${String(pairings.combinedVsPolarity.losses)} deltaPp=${pairings.combinedVsPolarity.deltaPp.toFixed(4)} p=${pairings.combinedVsPolarity.mcnemarP.toFixed(4)}`,
    `[memory-combined-arm] pairing=combinedVsHybrid gains=${String(pairings.combinedVsHybrid.gains)} losses=${String(pairings.combinedVsHybrid.losses)} deltaPp=${pairings.combinedVsHybrid.deltaPp.toFixed(4)} p=${pairings.combinedVsHybrid.mcnemarP.toFixed(4)}`,
    `[memory-combined-arm] pairing=combinedVsLexical gains=${String(pairings.combinedVsLexical.gains)} losses=${String(pairings.combinedVsLexical.losses)} deltaPp=${pairings.combinedVsLexical.deltaPp.toFixed(4)} p=${pairings.combinedVsLexical.mcnemarP.toFixed(4)}`,
    `[memory-combined-arm] cost combinedSurchargeCny=${cost.combinedSurchargeCny.toFixed(4)} coldSurchargeCny=${cost.combinedColdSurchargeCny.toFixed(4)} multiple=${cost.combinedCostMultiple.toFixed(4)} embeddingShare=${cost.combinedEmbeddingShare.toFixed(4)}`,
  ];
  for (const stratum of readings.strata) {
    lines.push(
      `[memory-combined-arm] stratum=${stratum.questionType} n=${String(stratum.n)} lexical=${String(stratum.lexicalCorrect)} hybrid=${String(stratum.hybridCorrect)} polarity=${String(stratum.polarityCorrect)} combined=${String(stratum.combinedCorrect)}`,
    );
  }
  const verdicts = record.verdicts;
  lines.push(
    `[memory-combined-arm] verdicts rowsAligned=${String(verdicts.rowsAligned)} fixtureTasksComplete=${String(verdicts.fixtureTasksComplete)} combinedAccuracyAboveLexical=${String(verdicts.combinedAccuracyAboveLexical)} combinedAccuracyEqualsPolarity=${String(verdicts.combinedAccuracyEqualsPolarity)} combinedVsPolarityNotSignificant=${String(verdicts.combinedVsPolarityNotSignificant)} combinedVsPolarityNetZero=${String(verdicts.combinedVsPolarityNetZero)} combinedVsLexicalSignificant=${String(verdicts.combinedVsLexicalSignificant)} combinedVsHybridNotSignificant=${String(verdicts.combinedVsHybridNotSignificant)} combinedEmbeddingMatchesHybrid=${String(verdicts.combinedEmbeddingMatchesHybrid)} combinedCostsMoreThanPolarity=${String(verdicts.combinedCostsMoreThanPolarity)} shippingDefaultStaysPolarity=${String(verdicts.shippingDefaultStaysPolarity)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export function combinedArmSourceOf(path: string, text: string): { readonly path: string; readonly sha256: string } {
  return { path, sha256: sha256Hex(text) };
}
