/**
 * R416 — residual read-error taxonomy for the staged LoCoMo policy.
 *
 * ## Why this gate exists
 *
 * R413 staged the premise-rescue read policy at 1,208/1,986 = 0.6083 and left 778 errors; R415
 * showed 585 of those rows carry the gold tokens in some substrate and 193 do not. Neither says
 * what the *reader* did with the pack it saw. This gate joins the recorded base replies, the
 * official gold answers and the R413 staged outcomes and sorts every residual error into one
 * exclusive bucket with no model call:
 *
 *   - `policy_loss` - an answerable row the base answered correctly but the staged policy
 *     abstained on (a baseCorrect row whose outcome is `abstained`);
 *   - `exact_gold_substring` / `gold_stems_majority` - the reply contains the gold string, or at
 *     least half its content stems, yet scores below the 0.5 F1 threshold (verbosity/formatting
 *     is the loss, not coverage);
 *   - `gold_stems_partial` / `gold_stems_none` - the reply shares some or none of the gold stems
 *     (evidence selection or answer construction);
 *   - `abstention_reply` - the reply is an abstention wording;
 *   - `goldless` - the official answer has no content words to match;
 *   - `adversarial_unflagged` / `adversarial_released` / `adversarial_outside` - the residual
 *     adversarial rows by whether the attribution flag fired and the staged outcome.
 *
 * ## What it is not
 *
 * The classification is lexical and deterministic; it reads the recorded reply text and the
 * official gold, proposes no answer rewrite and makes no model, embedding or network call.
 */
import { createHash } from 'node:crypto';

export const READ_RESIDUAL_GATE_SCHEMA = 'microglia.memory-locomo-read-residual-gate/1';
export const READ_RESIDUAL_GATE_METRIC = 'memory-locomo-read-residual@error-taxonomy/1';

export type ReadResidualConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly splitTasks: number;
  readonly baseCorrect: number;
  readonly finalCorrect: number;
  readonly residualErrors: number;
  readonly answerableLoss: number;
  readonly packAvailableErrors: number;
  readonly majorityShare: number;
  readonly sotaReferenceAccuracy: number;
};

export const READ_RESIDUAL_CONFIG: ReadResidualConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  splitTasks: 1986,
  baseCorrect: 1047,
  finalCorrect: 1208,
  residualErrors: 778,
  answerableLoss: 86,
  packAvailableErrors: 520,
  majorityShare: 0.5,
  sotaReferenceAccuracy: 0.947,
};

export const READ_RESIDUAL_LIMITATIONS: readonly string[] = [
  'the bucket rules are lexical and threshold-based; they sort recorded errors and propose no answer rewrite or retriever',
  'a reply containing the gold string can still miss on token over-precision, so exact_gold_substring marks a formatting candidate rather than a guaranteed fix',
  'adversarial rows are scored by the staged policy outcome, not by a reply reading; their buckets describe flag and outcome, not answer quality',
  'packAvailable is the R415 lexical availability floor; it is an upper-bound indicator, not a reader accuracy, and no model, embedding or network call is made',
];

export const READ_RESIDUAL_OUTCOMES = ['outside', 'released', 'abstained'] as const;
export type ReadResidualOutcome = (typeof READ_RESIDUAL_OUTCOMES)[number];

export const READ_RESIDUAL_BUCKETS = [
  'policy_loss',
  'exact_gold_substring',
  'gold_stems_majority',
  'gold_stems_partial',
  'gold_stems_none',
  'abstention_reply',
  'goldless',
  'adversarial_unflagged',
  'adversarial_released',
  'adversarial_outside',
] as const;
export type ReadResidualBucket = (typeof READ_RESIDUAL_BUCKETS)[number];

export const READ_RESIDUAL_CATEGORIES = [1, 2, 3, 4, 5] as const;
export type ReadResidualCategory = (typeof READ_RESIDUAL_CATEGORIES)[number];

export type ReadResidualRow = {
  readonly id: string;
  readonly category: ReadResidualCategory;
  readonly adversarial: boolean;
  readonly baseCorrect: boolean;
  readonly finalCorrect: boolean;
  readonly citationMissing: boolean;
  readonly outcome: ReadResidualOutcome;
  readonly flagged: boolean;
  readonly goldTerms: number;
  readonly replyGoldHits: number;
  readonly exactSubstring: boolean;
  readonly abstentionReply: boolean;
  readonly replyTokens: number;
  readonly replyChars: number;
  readonly packAvailable: boolean;
};

export type ReadResidualSource = {
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type ReadResidualInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ReadResidualConfig;
  readonly sources: readonly ReadResidualSource[];
  readonly rows: readonly ReadResidualRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type ReadResidualBucketCount = {
  readonly bucket: ReadResidualBucket;
  readonly n: number;
  readonly share: number;
  readonly packAvailable: number;
};

export type ReadResidualCategoryReading = {
  readonly category: ReadResidualCategory;
  readonly n: number;
  readonly residual: number;
  readonly policyLoss: number;
  readonly exactGoldSubstring: number;
  readonly goldStemsMajority: number;
  readonly goldStemsPartial: number;
  readonly goldStemsNone: number;
  readonly abstentionReply: number;
  readonly goldless: number;
  readonly adversarial: number;
};

export type ReadResidualReadings = {
  readonly n: number;
  readonly baseCorrect: number;
  readonly baseAccuracy: number;
  readonly finalCorrect: number;
  readonly finalAccuracy: number;
  readonly sotaReferenceAccuracy: number;
  readonly gapToSotaPp: number;
  readonly residualErrors: number;
  readonly residualShare: number;
  readonly policyLoss: number;
  readonly answerTrimCandidates: number;
  readonly exactGoldSubstring: number;
  readonly goldStemsMajority: number;
  readonly goldStemsPartial: number;
  readonly goldStemsNone: number;
  readonly abstentionReplies: number;
  readonly goldless: number;
  readonly adversarialUnflagged: number;
  readonly adversarialReleased: number;
  readonly adversarialOutside: number;
  readonly adversarialErrors: number;
  readonly packAvailableErrors: number;
  readonly packAvailableAmongResidual: number;
  readonly citationMissingErrors: number;
  readonly buckets: readonly ReadResidualBucketCount[];
  readonly categories: readonly ReadResidualCategoryReading[];
};

export type ReadResidualVerdicts = {
  readonly rowsAligned: boolean;
  readonly baseMatchesRecordedScore: boolean;
  readonly finalMatchesStagedGate: boolean;
  readonly residualMatchesStagedGate: boolean;
  readonly bucketsPartitionResidual: boolean;
  readonly packAvailableMatchesRawEvidence: boolean;
  readonly policyLossMatchesAnswerableLoss: boolean;
  readonly answerTrimCandidatesAboveZero: boolean;
  readonly selectionCandidatesAboveZero: boolean;
  readonly mostResidualPackAvailable: boolean;
  readonly adversarialUnflaggedDominates: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryReadResidualRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ReadResidualConfig;
  readonly sources: readonly ReadResidualSource[];
  readonly rows: readonly ReadResidualRow[];
  readonly readings: ReadResidualReadings;
  readonly verdicts: ReadResidualVerdicts;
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

function isOutcome(value: unknown): value is ReadResidualOutcome {
  return value === 'outside' || value === 'released' || value === 'abstained';
}

function isCategory(value: unknown): value is ReadResidualCategory {
  return typeof value === 'number' && READ_RESIDUAL_CATEGORIES.includes(value as ReadResidualCategory);
}

function validateConfig(raw: unknown): ReadResidualConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (
    value['lane'] !== READ_RESIDUAL_CONFIG.lane ||
    value['arm'] !== READ_RESIDUAL_CONFIG.arm ||
    value['splitTasks'] !== READ_RESIDUAL_CONFIG.splitTasks ||
    value['baseCorrect'] !== READ_RESIDUAL_CONFIG.baseCorrect ||
    value['finalCorrect'] !== READ_RESIDUAL_CONFIG.finalCorrect ||
    value['residualErrors'] !== READ_RESIDUAL_CONFIG.residualErrors ||
    value['answerableLoss'] !== READ_RESIDUAL_CONFIG.answerableLoss ||
    value['packAvailableErrors'] !== READ_RESIDUAL_CONFIG.packAvailableErrors ||
    value['majorityShare'] !== READ_RESIDUAL_CONFIG.majorityShare ||
    value['sotaReferenceAccuracy'] !== READ_RESIDUAL_CONFIG.sotaReferenceAccuracy
  ) {
    throw new RangeError('config does not match the registered read-residual constants');
  }
  return { ...(value as unknown as ReadResidualConfig) };
}

function validateRow(raw: unknown): ReadResidualRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  const id = requireString(value['id'], 'row.id');
  const category = value['category'];
  if (!isCategory(category)) throw new RangeError(`row ${id}.category must be 1..5`);
  const adversarial = requireBoolean(value['adversarial'], `row ${id}.adversarial`);
  const baseCorrect = requireBoolean(value['baseCorrect'], `row ${id}.baseCorrect`);
  const finalCorrect = requireBoolean(value['finalCorrect'], `row ${id}.finalCorrect`);
  const citationMissing = requireBoolean(value['citationMissing'], `row ${id}.citationMissing`);
  const outcome = value['outcome'];
  if (!isOutcome(outcome)) throw new RangeError(`row ${id}.outcome must be outside, released or abstained`);
  const flagged = requireBoolean(value['flagged'], `row ${id}.flagged`);
  const goldTerms = requireNonNegativeInteger(value['goldTerms'], `row ${id}.goldTerms`);
  const replyGoldHits = requireNonNegativeInteger(value['replyGoldHits'], `row ${id}.replyGoldHits`);
  const exactSubstring = requireBoolean(value['exactSubstring'], `row ${id}.exactSubstring`);
  const abstentionReply = requireBoolean(value['abstentionReply'], `row ${id}.abstentionReply`);
  const replyTokens = requireNonNegativeInteger(value['replyTokens'], `row ${id}.replyTokens`);
  const replyChars = requireNonNegativeInteger(value['replyChars'], `row ${id}.replyChars`);
  const packAvailable = requireBoolean(value['packAvailable'], `row ${id}.packAvailable`);
  if (replyGoldHits > goldTerms) throw new RangeError(`row ${id}.replyGoldHits exceeds goldTerms`);
  if (replyTokens > replyChars) throw new RangeError(`row ${id}.replyTokens exceeds replyChars`);
  const expectedFinal = outcome === 'abstained' ? adversarial : baseCorrect;
  if (finalCorrect !== expectedFinal) throw new RangeError(`row ${id}.finalCorrect disagrees with outcome`);
  return {
    id,
    category,
    adversarial,
    baseCorrect,
    finalCorrect,
    citationMissing,
    outcome,
    flagged,
    goldTerms,
    replyGoldHits,
    exactSubstring,
    abstentionReply,
    replyTokens,
    replyChars,
    packAvailable,
  };
}

function validateSource(raw: unknown): ReadResidualSource {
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

export function validateReadResidualInput(input: ReadResidualInput, expectedSha: string): void {
  if (input.schema !== READ_RESIDUAL_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${READ_RESIDUAL_GATE_SCHEMA}`);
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

export function readResidualBucketOf(row: ReadResidualRow): ReadResidualBucket | null {
  if (row.finalCorrect) return null;
  if (row.adversarial) {
    if (!row.flagged) return 'adversarial_unflagged';
    return row.outcome === 'released' ? 'adversarial_released' : 'adversarial_outside';
  }
  if (row.baseCorrect) return 'policy_loss';
  if (row.goldTerms === 0) return 'goldless';
  if (row.abstentionReply) return 'abstention_reply';
  if (row.exactSubstring) return 'exact_gold_substring';
  const share = row.replyGoldHits / row.goldTerms;
  if (share >= READ_RESIDUAL_CONFIG.majorityShare) return 'gold_stems_majority';
  if (row.replyGoldHits > 0) return 'gold_stems_partial';
  return 'gold_stems_none';
}

function readingsOf(rows: readonly ReadResidualRow[]): ReadResidualReadings {
  const n = rows.length;
  const baseCorrect = rows.filter((row) => row.baseCorrect).length;
  const finalCorrect = rows.filter((row) => row.finalCorrect).length;
  const baseAccuracy = round4(baseCorrect / n);
  const finalAccuracy = round4(finalCorrect / n);
  const bucketRows = new Map<ReadResidualBucket, ReadResidualRow[]>();
  for (const bucket of READ_RESIDUAL_BUCKETS) bucketRows.set(bucket, []);
  for (const row of rows) {
    const bucket = readResidualBucketOf(row);
    if (bucket !== null) bucketRows.get(bucket)!.push(row);
  }
  const bucketCount = (bucket: ReadResidualBucket): number => bucketRows.get(bucket)!.length;
  const residualWords = rows.filter((row) => !row.finalCorrect);
  const residualErrors = residualWords.length;
  const buckets: ReadResidualBucketCount[] = READ_RESIDUAL_BUCKETS.map((bucket) => {
    const members = bucketRows.get(bucket)!;
    return {
      bucket,
      n: members.length,
      share: residualErrors === 0 ? 0 : round4(members.length / residualErrors),
      packAvailable: members.filter((row) => row.packAvailable).length,
    };
  });
  const categories: ReadResidualCategoryReading[] = READ_RESIDUAL_CATEGORIES.map((category) => {
    const members = rows.filter((row) => row.category === category);
    const residual = members.filter((row) => !row.finalCorrect);
    const inBucket = (bucket: ReadResidualBucket): number => residual.filter((row) => readResidualBucketOf(row) === bucket).length;
    return {
      category,
      n: members.length,
      residual: residual.length,
      policyLoss: inBucket('policy_loss'),
      exactGoldSubstring: inBucket('exact_gold_substring'),
      goldStemsMajority: inBucket('gold_stems_majority'),
      goldStemsPartial: inBucket('gold_stems_partial'),
      goldStemsNone: inBucket('gold_stems_none'),
      abstentionReply: inBucket('abstention_reply'),
      goldless: inBucket('goldless'),
      adversarial: residual.filter((row) => row.adversarial).length,
    };
  });
  const packAvailableErrors = residualWords.filter((row) => row.packAvailable).length;
  const policyLoss = bucketCount('policy_loss');
  const exactGoldSubstring = bucketCount('exact_gold_substring');
  const goldStemsMajority = bucketCount('gold_stems_majority');
  const goldStemsPartial = bucketCount('gold_stems_partial');
  const goldStemsNone = bucketCount('gold_stems_none');
  const abstentionReplies = bucketCount('abstention_reply');
  const goldless = bucketCount('goldless');
  const adversarialUnflagged = bucketCount('adversarial_unflagged');
  const adversarialReleased = bucketCount('adversarial_released');
  const adversarialOutside = bucketCount('adversarial_outside');
  return {
    n,
    baseCorrect,
    baseAccuracy,
    finalCorrect,
    finalAccuracy,
    sotaReferenceAccuracy: READ_RESIDUAL_CONFIG.sotaReferenceAccuracy,
    gapToSotaPp: round4((READ_RESIDUAL_CONFIG.sotaReferenceAccuracy - finalAccuracy) * 100),
    residualErrors,
    residualShare: round4(residualErrors / n),
    policyLoss,
    answerTrimCandidates: exactGoldSubstring + goldStemsMajority,
    exactGoldSubstring,
    goldStemsMajority,
    goldStemsPartial,
    goldStemsNone,
    abstentionReplies,
    goldless,
    adversarialUnflagged,
    adversarialReleased,
    adversarialOutside,
    adversarialErrors: adversarialUnflagged + adversarialReleased + adversarialOutside,
    packAvailableErrors,
    packAvailableAmongResidual: residualErrors === 0 ? 0 : round4(packAvailableErrors / residualErrors),
    citationMissingErrors: residualWords.filter((row) => row.citationMissing).length,
    buckets,
    categories,
  };
}

function verdictsOf(readings: ReadResidualReadings): ReadResidualVerdicts {
  const bucketSum = readings.buckets.reduce((total, entry) => total + entry.n, 0);
  const bucketPackSum = readings.buckets.reduce((total, entry) => total + entry.packAvailable, 0);
  const selectionCandidates = readings.goldStemsNone + readings.abstentionReplies;
  const verdicts = {
    rowsAligned: readings.n === READ_RESIDUAL_CONFIG.splitTasks,
    baseMatchesRecordedScore:
      readings.baseCorrect === READ_RESIDUAL_CONFIG.baseCorrect &&
      readings.baseAccuracy === round4(READ_RESIDUAL_CONFIG.baseCorrect / READ_RESIDUAL_CONFIG.splitTasks),
    finalMatchesStagedGate:
      readings.finalCorrect === READ_RESIDUAL_CONFIG.finalCorrect &&
      readings.finalAccuracy === round4(READ_RESIDUAL_CONFIG.finalCorrect / READ_RESIDUAL_CONFIG.splitTasks),
    residualMatchesStagedGate: readings.residualErrors === READ_RESIDUAL_CONFIG.residualErrors,
    bucketsPartitionResidual:
      bucketSum === readings.residualErrors && bucketPackSum === readings.packAvailableErrors,
    packAvailableMatchesRawEvidence: readings.packAvailableErrors === READ_RESIDUAL_CONFIG.packAvailableErrors,
    policyLossMatchesAnswerableLoss: readings.policyLoss === READ_RESIDUAL_CONFIG.answerableLoss,
    answerTrimCandidatesAboveZero: readings.answerTrimCandidates > 0,
    selectionCandidatesAboveZero: selectionCandidates > 0,
    mostResidualPackAvailable: readings.packAvailableErrors * 2 > readings.residualErrors,
    adversarialUnflaggedDominates:
      readings.adversarialUnflagged > readings.adversarialReleased + readings.adversarialOutside,
    replicationVerified: false,
  };
  const allTrue =
    verdicts.rowsAligned &&
    verdicts.baseMatchesRecordedScore &&
    verdicts.finalMatchesStagedGate &&
    verdicts.residualMatchesStagedGate &&
    verdicts.bucketsPartitionResidual &&
    verdicts.packAvailableMatchesRawEvidence &&
    verdicts.policyLossMatchesAnswerableLoss &&
    verdicts.answerTrimCandidatesAboveZero &&
    verdicts.selectionCandidatesAboveZero &&
    verdicts.mostResidualPackAvailable &&
    verdicts.adversarialUnflaggedDominates;
  return { ...verdicts, replicationVerified: allTrue };
}

export function buildReadResidualGate(input: ReadResidualInput, expectedSha: string): MemoryReadResidualRecord {
  validateReadResidualInput(input, expectedSha);
  const readings = readingsOf(input.rows);
  return {
    schema: READ_RESIDUAL_GATE_SCHEMA,
    metric: input.metric ?? READ_RESIDUAL_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: validateConfig(input.config),
    sources: input.sources,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings),
    reference: input.reference,
    notes: input.notes,
    limitations: READ_RESIDUAL_LIMITATIONS,
  };
}

export function checkReadResidualGate(
  record: MemoryReadResidualRecord,
  input: ReadResidualInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildReadResidualGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-read-residual: the record does not recompute from its inputs');
  }
}

export function readResidualGateLines(record: MemoryReadResidualRecord): string[] {
  const readings = record.readings;
  const bucketLine = readings.buckets
    .map((entry) => `${entry.bucket}=${String(entry.n)}(pack${String(entry.packAvailable)})`)
    .join(' ');
  const categoryLine = readings.categories
    .map(
      (entry) =>
        `cat${String(entry.category)}=n${String(entry.n)}/res${String(entry.residual)}/policy${String(entry.policyLoss)}/exact${String(entry.exactGoldSubstring)}/maj${String(entry.goldStemsMajority)}/part${String(entry.goldStemsPartial)}/none${String(entry.goldStemsNone)}/abst${String(entry.abstentionReply)}/goldless${String(entry.goldless)}/adv${String(entry.adversarial)}`,
    )
    .join(' ');
  const verdicts = record.verdicts;
  return [
    `[memory-read-residual] n=${String(readings.n)} baseCorrect=${String(readings.baseCorrect)} baseAccuracy=${readings.baseAccuracy.toFixed(4)} finalCorrect=${String(readings.finalCorrect)} finalAccuracy=${readings.finalAccuracy.toFixed(4)} sota=${readings.sotaReferenceAccuracy.toFixed(4)} gapToSotaPp=${readings.gapToSotaPp.toFixed(4)} residual=${String(readings.residualErrors)} residualShare=${readings.residualShare.toFixed(4)}`,
    `[memory-read-residual] buckets ${bucketLine}`,
    `[memory-read-residual] levers policyLoss=${String(readings.policyLoss)} answerTrim=${String(readings.answerTrimCandidates)}(exact=${String(readings.exactGoldSubstring)},majority=${String(readings.goldStemsMajority)}) partial=${String(readings.goldStemsPartial)} none=${String(readings.goldStemsNone)} abstention=${String(readings.abstentionReplies)} goldless=${String(readings.goldless)} packAvailable=${String(readings.packAvailableErrors)}(${readings.packAvailableAmongResidual.toFixed(4)}) citationMissing=${String(readings.citationMissingErrors)}`,
    `[memory-read-residual] adversarial unflagged=${String(readings.adversarialUnflagged)} released=${String(readings.adversarialReleased)} outside=${String(readings.adversarialOutside)} total=${String(readings.adversarialErrors)}`,
    `[memory-read-residual] categories ${categoryLine}`,
    `[memory-read-residual] verdicts rowsAligned=${String(verdicts.rowsAligned)} baseMatchesRecordedScore=${String(verdicts.baseMatchesRecordedScore)} finalMatchesStagedGate=${String(verdicts.finalMatchesStagedGate)} residualMatchesStagedGate=${String(verdicts.residualMatchesStagedGate)} bucketsPartitionResidual=${String(verdicts.bucketsPartitionResidual)} packAvailableMatchesRawEvidence=${String(verdicts.packAvailableMatchesRawEvidence)} policyLossMatchesAnswerableLoss=${String(verdicts.policyLossMatchesAnswerableLoss)} answerTrimCandidatesAboveZero=${String(verdicts.answerTrimCandidatesAboveZero)} selectionCandidatesAboveZero=${String(verdicts.selectionCandidatesAboveZero)} mostResidualPackAvailable=${String(verdicts.mostResidualPackAvailable)} adversarialUnflaggedDominates=${String(verdicts.adversarialUnflaggedDominates)} replicationVerified=${String(verdicts.replicationVerified)}`,
  ];
}

export { sha256Hex as readResidualSha256 };
