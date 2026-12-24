/**
 * R403 — hybrid retrieval against the polarity default: does the semantic half still earn its bill?
 *
 * ## What is already known
 *
 * Three full-split LongMemEval-S records share one fixture (`fbad039f…`), one model and one judge:
 *
 *   - R391 lexical window (`cortex-notes-window-stem-time`), 386/500 = 0.7720, LLM CNY 2.4588;
 *   - R394 prefiltered hybrid window (`cortex-notes-window-stem-time-hybrid-pre32`), 396/500 =
 *     0.7920, LLM CNY 2.4725 plus embedding CNY 3.1084;
 *   - R395 read-side polarity window (`cortex-notes-window-stem-time-polarity`), 401/500 = 0.8020,
 *     LLM CNY 2.8649 and no embedding.
 *
 * R394 measured hybrid against the lexical default and R395 measured polarity against the same
 * default, but neither paired hybrid against polarity directly. That is the comparison a product
 * choice needs: if the +1.40pp polarity gain costs nothing and the semantic half does not add on top
 * of it, embedding stays a measured option rather than the default path.
 *
 * This gate joins the three committed records item by item and computes the three pairwise exact
 * McNemar tables, per-question-type counts, and the cost each arm actually billed (with the
 * cold-adjusted LLM bill that re-prices cached prompt tokens at the miss rate, the R397 correction).
 * It makes no model, embedding or network call.
 *
 * ## What it is not
 *
 * The three records ran in different rounds under different warm-cache conditions, so the recorded
 * bills are compared as recorded and beside their cold-adjusted versions; the cold bill is a
 * counterfactual. The gate does not measure a combined arm (hybrid retrieval plus the polarity
 * read), which would be a new paid dispatch; it measures whether the two recorded treatments differ
 * on the same questions.
 */
import { createHash } from 'node:crypto';
import { mcnemarExact } from '../protocol/index.js';

export const HYBRID_POLARITY_GATE_SCHEMA = 'microglia.memory-hybrid-polarity-gate/1';
export const HYBRID_POLARITY_GATE_METRIC = 'memory-hybrid-polarity@paired-accuracy-cost/1';

export type HybridPolarityConfig = {
  readonly lane: 'longmemeval-s';
  readonly lexicalArm: string;
  readonly hybridArm: string;
  readonly polarityArm: string;
};

export const HYBRID_POLARITY_CONFIG: HybridPolarityConfig = {
  lane: 'longmemeval-s',
  lexicalArm: 'cortex-notes-window-stem-time',
  hybridArm: 'cortex-notes-window-stem-time-hybrid-pre32',
  polarityArm: 'cortex-notes-window-stem-time-polarity',
};

export const HYBRID_POLARITY_LIMITATIONS: readonly string[] = [
  'the three records ran in different rounds and warm-cache conditions; recorded bills are compared as recorded beside a cold-adjusted LLM bill that is a counterfactual',
  'the gate pairs the recorded arms; a combined arm (hybrid retrieval plus the polarity read) is not measured here',
  'the cold-adjusted LLM bill re-prices cached prompt tokens at the miss rate of the committed rate card using the record FX; embedding is billed as recorded',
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

export type HybridArmBilling = {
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

export type HybridPolarityRow = {
  readonly id: string;
  readonly questionType: string;
  readonly lexicalCorrect: boolean;
  readonly hybridCorrect: boolean;
  readonly polarityCorrect: boolean;
};

export type HybridPolarityFixture = {
  readonly path: string;
  readonly sha256: string;
  readonly tasks: number;
  readonly model: string;
  readonly judge: boolean;
};

export type HybridPolarityInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: HybridPolarityConfig;
  readonly fixture: HybridPolarityFixture;
  readonly arms: {
    readonly lexical: HybridArmBilling;
    readonly hybrid: HybridArmBilling;
    readonly polarity: HybridArmBilling;
  };
  readonly rows: readonly HybridPolarityRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type HybridArmSummary = {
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

export type HybridPairing = {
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

export type HybridStratum = {
  readonly questionType: string;
  readonly n: number;
  readonly lexicalCorrect: number;
  readonly hybridCorrect: number;
  readonly polarityCorrect: number;
};

export type HybridCostReading = {
  readonly hybridEmbeddingCny: number;
  readonly hybridTotalCny: number;
  readonly polarityTotalCny: number;
  readonly hybridSurchargeCny: number;
  readonly hybridColdSurchargeCny: number;
  readonly hybridCostMultiple: number;
  readonly hybridEmbeddingShare: number;
};

export type HybridPolarityReadings = {
  readonly n: number;
  readonly arms: {
    readonly lexical: HybridArmSummary;
    readonly hybrid: HybridArmSummary;
    readonly polarity: HybridArmSummary;
  };
  readonly pairings: {
    readonly polarityVsLexical: HybridPairing;
    readonly hybridVsLexical: HybridPairing;
    readonly polarityVsHybrid: HybridPairing;
  };
  readonly strata: readonly HybridStratum[];
  readonly cost: HybridCostReading;
};

export type HybridPolarityVerdicts = {
  readonly rowsAligned: boolean;
  readonly fixtureTasksComplete: boolean;
  readonly polarityAccuracyAboveHybrid: boolean;
  readonly polarityAccuracyAboveLexical: boolean;
  readonly hybridAccuracyAboveLexical: boolean;
  readonly polarityVsHybridNotSignificant: boolean;
  readonly polarityVsLexicalSignificant: boolean;
  readonly hybridVsLexicalNotSignificant: boolean;
  readonly hybridPaysEmbedding: boolean;
  readonly polarityCheaperThanHybrid: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryHybridPolarityRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: HybridPolarityConfig;
  readonly fixture: HybridPolarityFixture;
  readonly arms: HybridPolarityInput['arms'];
  readonly rows: readonly HybridPolarityRow[];
  readonly readings: HybridPolarityReadings;
  readonly verdicts: HybridPolarityVerdicts;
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

function validateConfig(raw: unknown): HybridPolarityConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (value['lane'] !== HYBRID_POLARITY_CONFIG.lane) throw new RangeError('config.lane must be longmemeval-s');
  if (
    value['lexicalArm'] !== HYBRID_POLARITY_CONFIG.lexicalArm ||
    value['hybridArm'] !== HYBRID_POLARITY_CONFIG.hybridArm ||
    value['polarityArm'] !== HYBRID_POLARITY_CONFIG.polarityArm
  ) {
    throw new RangeError('config arms do not match the registered arms');
  }
  return { ...(value as unknown as HybridPolarityConfig) };
}

function validateBilling(raw: unknown, label: string): HybridArmBilling {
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
  return value as unknown as HybridArmBilling;
}

function validateRow(raw: unknown): HybridPolarityRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  const id = requireString(value['id'], 'row.id');
  const questionType = value['questionType'];
  if (typeof questionType !== 'string' || !(QUESTION_TYPES as readonly string[]).includes(questionType)) {
    throw new RangeError(`row ${id} has an unknown questionType`);
  }
  for (const field of ['lexicalCorrect', 'hybridCorrect', 'polarityCorrect'] as const) {
    if (typeof value[field] !== 'boolean') throw new RangeError(`row ${id}.${field} must be boolean`);
  }
  return { id, questionType, lexicalCorrect: value['lexicalCorrect'] as boolean, hybridCorrect: value['hybridCorrect'] as boolean, polarityCorrect: value['polarityCorrect'] as boolean };
}

export function validateHybridPolarityInput(input: HybridPolarityInput, expectedSha: string): void {
  if (input.schema !== HYBRID_POLARITY_GATE_SCHEMA) throw new RangeError(`schema must be ${HYBRID_POLARITY_GATE_SCHEMA}`);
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
  billing: HybridArmBilling,
  rows: readonly HybridPolarityRow[],
  field: 'lexicalCorrect' | 'hybridCorrect' | 'polarityCorrect',
): HybridArmSummary {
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
  rows: readonly HybridPolarityRow[],
  fromField: 'lexicalCorrect' | 'hybridCorrect' | 'polarityCorrect',
  toField: 'lexicalCorrect' | 'hybridCorrect' | 'polarityCorrect',
  from: string,
  to: string,
): HybridPairing {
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

function strataOf(rows: readonly HybridPolarityRow[]): readonly HybridStratum[] {
  return QUESTION_TYPES.map((questionType) => {
    const selected = rows.filter((row) => row.questionType === questionType);
    return {
      questionType,
      n: selected.length,
      lexicalCorrect: selected.filter((row) => row.lexicalCorrect).length,
      hybridCorrect: selected.filter((row) => row.hybridCorrect).length,
      polarityCorrect: selected.filter((row) => row.polarityCorrect).length,
    };
  }).filter((stratum) => stratum.n > 0);
}

function readingsOf(input: HybridPolarityInput): HybridPolarityReadings {
  const config = input.config;
  const arms = {
    lexical: summaryOf(input.arms.lexical, input.rows, 'lexicalCorrect'),
    hybrid: summaryOf(input.arms.hybrid, input.rows, 'hybridCorrect'),
    polarity: summaryOf(input.arms.polarity, input.rows, 'polarityCorrect'),
  };
  const hybridSurchargeCny = round4(arms.hybrid.totalCny - arms.polarity.totalCny);
  return {
    n: input.rows.length,
    arms,
    pairings: {
      polarityVsLexical: pairingOf(input.rows, 'lexicalCorrect', 'polarityCorrect', config.lexicalArm, config.polarityArm),
      hybridVsLexical: pairingOf(input.rows, 'lexicalCorrect', 'hybridCorrect', config.lexicalArm, config.hybridArm),
      polarityVsHybrid: pairingOf(input.rows, 'hybridCorrect', 'polarityCorrect', config.hybridArm, config.polarityArm),
    },
    strata: strataOf(input.rows),
    cost: {
      hybridEmbeddingCny: input.arms.hybrid.embeddingCny,
      hybridTotalCny: arms.hybrid.totalCny,
      polarityTotalCny: arms.polarity.totalCny,
      hybridSurchargeCny,
      hybridColdSurchargeCny: round4(arms.hybrid.coldTotalCny - arms.polarity.coldTotalCny),
      hybridCostMultiple: round4(arms.hybrid.totalCny / arms.polarity.totalCny),
      hybridEmbeddingShare: round4(input.arms.hybrid.embeddingCny / arms.hybrid.totalCny),
    },
  };
}

function verdictsOf(readings: HybridPolarityReadings, input: HybridPolarityInput): HybridPolarityVerdicts {
  const { arms, pairings } = readings;
  const rowsAligned =
    readings.n === input.fixture.tasks &&
    arms.lexical.planned === readings.n &&
    arms.hybrid.planned === readings.n &&
    arms.polarity.planned === readings.n;
  const checks = {
    rowsAligned,
    fixtureTasksComplete: readings.n === 500,
    polarityAccuracyAboveHybrid: arms.polarity.accuracy > arms.hybrid.accuracy,
    polarityAccuracyAboveLexical: arms.polarity.accuracy > arms.lexical.accuracy,
    hybridAccuracyAboveLexical: arms.hybrid.accuracy > arms.lexical.accuracy,
    polarityVsHybridNotSignificant: pairings.polarityVsHybrid.mcnemarP >= 0.05,
    polarityVsLexicalSignificant: pairings.polarityVsLexical.mcnemarP < 0.05,
    hybridVsLexicalNotSignificant: pairings.hybridVsLexical.mcnemarP >= 0.05,
    hybridPaysEmbedding: input.arms.hybrid.embeddingCny > 0 && input.arms.polarity.embeddingCny === 0,
    polarityCheaperThanHybrid: arms.polarity.totalCny < arms.hybrid.totalCny,
  };
  return { ...checks, replicationVerified: Object.values(checks).every((value) => value === true) };
}

export function buildMemoryHybridPolarityGate(
  input: HybridPolarityInput,
  expectedSha: string,
): MemoryHybridPolarityRecord {
  validateHybridPolarityInput(input, expectedSha);
  const readings = readingsOf(input);
  return {
    schema: HYBRID_POLARITY_GATE_SCHEMA,
    metric: input.metric ?? HYBRID_POLARITY_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: validateConfig(input.config),
    fixture: input.fixture,
    arms: input.arms,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings, input),
    reference: input.reference,
    notes: input.notes,
    limitations: HYBRID_POLARITY_LIMITATIONS,
  };
}

export function checkMemoryHybridPolarityGate(
  record: MemoryHybridPolarityRecord,
  input: HybridPolarityInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryHybridPolarityGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-hybrid-polarity: the record does not recompute from its inputs');
  }
}

export function memoryHybridPolarityLines(record: MemoryHybridPolarityRecord): string[] {
  const readings = record.readings;
  const { arms, pairings, cost } = readings;
  const lines = [
    `[memory-hybrid-polarity] n=${String(readings.n)} fixture=${record.fixture.sha256.slice(0, 8)}`,
    `[memory-hybrid-polarity] arm=lexical ${arms.lexical.arm} correct=${String(arms.lexical.correct)}/${String(arms.lexical.planned)}=${arms.lexical.accuracy.toFixed(4)} llmCny=${arms.lexical.llmCny.toFixed(4)} coldCny=${arms.lexical.coldAdjustedCny.toFixed(4)} totalCny=${arms.lexical.totalCny.toFixed(4)}`,
    `[memory-hybrid-polarity] arm=hybrid ${arms.hybrid.arm} correct=${String(arms.hybrid.correct)}/${String(arms.hybrid.planned)}=${arms.hybrid.accuracy.toFixed(4)} llmCny=${arms.hybrid.llmCny.toFixed(4)} coldCny=${arms.hybrid.coldAdjustedCny.toFixed(4)} embeddingCny=${arms.hybrid.embeddingCny.toFixed(4)} totalCny=${arms.hybrid.totalCny.toFixed(4)}`,
    `[memory-hybrid-polarity] arm=polarity ${arms.polarity.arm} correct=${String(arms.polarity.correct)}/${String(arms.polarity.planned)}=${arms.polarity.accuracy.toFixed(4)} llmCny=${arms.polarity.llmCny.toFixed(4)} coldCny=${arms.polarity.coldAdjustedCny.toFixed(4)} totalCny=${arms.polarity.totalCny.toFixed(4)}`,
    `[memory-hybrid-polarity] pairing=polarityVsLexical gains=${String(pairings.polarityVsLexical.gains)} losses=${String(pairings.polarityVsLexical.losses)} deltaPp=${pairings.polarityVsLexical.deltaPp.toFixed(4)} p=${pairings.polarityVsLexical.mcnemarP.toFixed(4)}`,
    `[memory-hybrid-polarity] pairing=hybridVsLexical gains=${String(pairings.hybridVsLexical.gains)} losses=${String(pairings.hybridVsLexical.losses)} deltaPp=${pairings.hybridVsLexical.deltaPp.toFixed(4)} p=${pairings.hybridVsLexical.mcnemarP.toFixed(4)}`,
    `[memory-hybrid-polarity] pairing=polarityVsHybrid gains=${String(pairings.polarityVsHybrid.gains)} losses=${String(pairings.polarityVsHybrid.losses)} deltaPp=${pairings.polarityVsHybrid.deltaPp.toFixed(4)} p=${pairings.polarityVsHybrid.mcnemarP.toFixed(4)}`,
    `[memory-hybrid-polarity] cost hybridSurchargeCny=${cost.hybridSurchargeCny.toFixed(4)} coldSurchargeCny=${cost.hybridColdSurchargeCny.toFixed(4)} multiple=${cost.hybridCostMultiple.toFixed(4)} embeddingShare=${cost.hybridEmbeddingShare.toFixed(4)}`,
  ];
  for (const stratum of readings.strata) {
    lines.push(
      `[memory-hybrid-polarity] stratum=${stratum.questionType} n=${String(stratum.n)} lexical=${String(stratum.lexicalCorrect)} hybrid=${String(stratum.hybridCorrect)} polarity=${String(stratum.polarityCorrect)}`,
    );
  }
  const verdicts = record.verdicts;
  lines.push(
    `[memory-hybrid-polarity] verdicts rowsAligned=${String(verdicts.rowsAligned)} fixtureTasksComplete=${String(verdicts.fixtureTasksComplete)} polarityAccuracyAboveHybrid=${String(verdicts.polarityAccuracyAboveHybrid)} polarityAccuracyAboveLexical=${String(verdicts.polarityAccuracyAboveLexical)} hybridAccuracyAboveLexical=${String(verdicts.hybridAccuracyAboveLexical)} polarityVsHybridNotSignificant=${String(verdicts.polarityVsHybridNotSignificant)} polarityVsLexicalSignificant=${String(verdicts.polarityVsLexicalSignificant)} hybridVsLexicalNotSignificant=${String(verdicts.hybridVsLexicalNotSignificant)} hybridPaysEmbedding=${String(verdicts.hybridPaysEmbedding)} polarityCheaperThanHybrid=${String(verdicts.polarityCheaperThanHybrid)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export function hybridPolaritySourceOf(
  path: string,
  text: string,
): { readonly path: string; readonly sha256: string } {
  return { path, sha256: sha256Hex(text) };
}
