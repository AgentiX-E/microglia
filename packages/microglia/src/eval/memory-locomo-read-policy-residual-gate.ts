/**
 * R420 — zero-call attribution residual gate for the LoCoMo premise-rescue read policy.
 *
 * ## Why this gate exists
 *
 * R419 recorded the R418 staged readout as `conditional`: headline accuracy rose from 1,031 to
 * 1,195 (+8.26pp, exact McNemar p ≈ 1.4e-19) but every answerable category lost base-correct rows
 * to abstention (cat1 -19, cat2 -12, cat3 -5, cat4 -51) while category 5 gained 251. Before any new
 * paid probe is bought, this gate sorts the 791 residual errors against the 667 attribution flags
 * and asks three questions with no model call:
 *
 *   - what the flag set can and cannot reach: 306 of 667 flagged rows are adversarial (precision
 *     0.4588), 140 adversarial rows were never flagged, and with a perfect decision on the same flag
 *     set the split would score 1,312/1,986 = 0.6606 (+117 over the staged record);
 *   - where the errors sit: unflagged wrong 533, outside-flagged wrong 30, released wrong 69,
 *     abstained answerable wrong 72 and policy loss 87 sum to the 791 residual;
 *   - whether a zero-call rule refinement closes the gap: ten fixed refinements of the attribution
 *     flag (turn-overlap margins and sums) and of the abstention release (lexical attestation of the
 *     reply in the pack, reply length, rescue-evidence presence) are scored counterfactually on the
 *     same rows. The best one (`releaseReplyAtLeastEightTerms`) recovers 3 losses and loses 1 gain,
 *     +2 rows, below the registered 5% headroom threshold (5.85 rows).
 *
 * ## What it is not
 *
 * The gate replays one committed dispatch record's per-row features; it does not re-run the check
 * or rescue prompts, and a negative refinement result does not prove that no prompt or rubric change
 * could help. It measures that the residual is not separable by these lexical signals.
 */
import { createHash } from 'node:crypto';

export const READ_POLICY_RESIDUAL_SCHEMA = 'microglia.memory-locomo-read-policy-residual-gate/1';
export const READ_POLICY_RESIDUAL_METRIC = 'memory-locomo-read-policy@residual-diagnosis/1';

export const READ_POLICY_RESIDUAL_CATEGORIES = [1, 2, 3, 4, 5] as const;
export type ReadPolicyResidualCategory = (typeof READ_POLICY_RESIDUAL_CATEGORIES)[number];
export const READ_POLICY_RESIDUAL_OUTCOMES = ['outside', 'released', 'abstained'] as const;
export type ReadPolicyResidualOutcome = (typeof READ_POLICY_RESIDUAL_OUTCOMES)[number];
export const READ_POLICY_RESIDUAL_LABELS = ['supported', 'unsupported', 'unparsed'] as const;
export type ReadPolicyResidualLabel = (typeof READ_POLICY_RESIDUAL_LABELS)[number];

export const READ_POLICY_REFINEMENTS = [
  'identity',
  'flagMarginAtLeastOne',
  'flagMarginAtLeastTwo',
  'flagSumOtherStrict',
  'flagCntOtherStrict',
  'flagNamedZeroOnly',
  'releaseFullyAttested',
  'releaseReplyAtLeastEightTerms',
  'releaseReplyAtLeastTenTerms',
  'releaseEmptyRescueEvidence',
  'releaseAttestedInRescue',
] as const;
export type ReadPolicyRefinementName = (typeof READ_POLICY_REFINEMENTS)[number];

export type ReadPolicyResidualConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly readPolicy: 'premise-rescue';
  readonly splitTasks: number;
  readonly baseCorrect: number;
  readonly finalCorrect: number;
  readonly residualErrors: number;
  readonly flaggedTasks: number;
  readonly flagAdversarial: number;
  readonly flaggedBaseCorrect: number;
  readonly checkSupported: number;
  readonly checkUnsupported: number;
  readonly checkUnparsed: number;
  readonly rescueSupported: number;
  readonly rescueUnsupported: number;
  readonly rescueUnparsed: number;
  readonly released: number;
  readonly abstained: number;
  readonly policyLoss: number;
  readonly policyGain: number;
  readonly abstainedAnswerableWrong: number;
  readonly releasedWrong: number;
  readonly outsideFlaggedWrong: number;
  readonly unflaggedWrong: number;
  readonly unflaggedAdversarial: number;
  readonly unflaggedAdversarialBaseCorrect: number;
  readonly oracleCorrect: number;
  readonly oracleGain: number;
  readonly oracleRecoverablePolicyLoss: number;
  readonly oracleRecoverableFlaggedAdversarial: number;
  readonly bestRefinement: ReadPolicyRefinementName;
  readonly bestRefinementDelta: number;
  readonly refinementHeadroomShare: number;
  readonly maxFlagPrecision: number;
  readonly sotaReferenceAccuracy: number;
};

export const READ_POLICY_RESIDUAL_CONFIG: ReadPolicyResidualConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  readPolicy: 'premise-rescue',
  splitTasks: 1986,
  baseCorrect: 1031,
  finalCorrect: 1195,
  residualErrors: 791,
  flaggedTasks: 667,
  flagAdversarial: 306,
  flaggedBaseCorrect: 245,
  checkSupported: 89,
  checkUnsupported: 578,
  checkUnparsed: 0,
  rescueSupported: 144,
  rescueUnsupported: 434,
  rescueUnparsed: 0,
  released: 144,
  abstained: 434,
  policyLoss: 87,
  policyGain: 251,
  abstainedAnswerableWrong: 72,
  releasedWrong: 69,
  outsideFlaggedWrong: 30,
  unflaggedWrong: 533,
  unflaggedAdversarial: 140,
  unflaggedAdversarialBaseCorrect: 19,
  oracleCorrect: 1312,
  oracleGain: 117,
  oracleRecoverablePolicyLoss: 87,
  oracleRecoverableFlaggedAdversarial: 30,
  bestRefinement: 'releaseReplyAtLeastEightTerms',
  bestRefinementDelta: 2,
  refinementHeadroomShare: 0.05,
  maxFlagPrecision: 0.5,
  sotaReferenceAccuracy: 0.947,
};

export const READ_POLICY_RESIDUAL_LIMITATIONS: readonly string[] = [
  'the rows replay one R418 full-split dispatch record and the turn features of its rendered packs; the gate makes no model, embedding or network call',
  'the refutations score refinements against the recorded check and rescue labels; a changed prompt or rubric is outside what a zero-call counterfactual can price',
  'the oracle applies a perfect keep-or-abstain choice to the recorded attribution flag set and is an upper bound for that flag, not for a better retriever',
  'the SOTA accuracy is an externally reported reference registered for the gap reading and is not re-measured',
];

export type ReadPolicyResidualRow = {
  readonly id: string;
  readonly category: ReadPolicyResidualCategory;
  readonly adversarial: boolean;
  readonly baseCorrect: boolean;
  readonly finalCorrect: boolean;
  readonly flagged: boolean;
  readonly checkLabel: ReadPolicyResidualLabel | null;
  readonly rescueLabel: ReadPolicyResidualLabel | null;
  readonly outcome: ReadPolicyResidualOutcome;
  readonly maxNamed: number;
  readonly maxOther: number;
  readonly sumNamed: number;
  readonly sumOther: number;
  readonly cntNamed: number;
  readonly cntOther: number;
  readonly attestFull: boolean;
  readonly replyTerms: number;
  readonly rescueEvidence: number;
  readonly replyInRescue: number;
};

export type ReadPolicyResidualSource = {
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type ReadPolicyResidualInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ReadPolicyResidualConfig;
  readonly sources: readonly ReadPolicyResidualSource[];
  readonly rows: readonly ReadPolicyResidualRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type ReadPolicyResidualBuckets = {
  readonly unflaggedWrong: number;
  readonly outsideFlaggedWrong: number;
  readonly releasedWrong: number;
  readonly abstainedAnswerableWrong: number;
  readonly policyLoss: number;
};

export type ReadPolicyResidualDecisionCell = {
  readonly outcome: ReadPolicyResidualOutcome;
  readonly baseCorrect: boolean;
  readonly finalCorrect: boolean;
  readonly n: number;
};

export type ReadPolicyRefinementReading = {
  readonly name: ReadPolicyRefinementName;
  readonly kind: 'identity' | 'flag' | 'release';
  readonly keptFlagRows: number | null;
  readonly finalCorrect: number;
  readonly delta: number;
  readonly savedLosses: number;
  readonly lostGains: number;
};

export type ReadPolicyResidualStages = {
  readonly flagged: number;
  readonly checkSupported: number;
  readonly checkUnsupported: number;
  readonly checkUnparsed: number;
  readonly rescueSupported: number;
  readonly rescueUnsupported: number;
  readonly rescueUnparsed: number;
  readonly released: number;
  readonly abstained: number;
  readonly outsideFlagged: number;
};

export type ReadPolicyResidualOracle = {
  readonly flagSetCorrect: number;
  readonly oracleGain: number;
  readonly recoverablePolicyLoss: number;
  readonly recoverableFlaggedAdversarial: number;
  readonly oracleAccuracy: number;
};

export type ReadPolicyResidualReadings = {
  readonly n: number;
  readonly baseCorrect: number;
  readonly finalCorrect: number;
  readonly residualErrors: number;
  readonly buckets: ReadPolicyResidualBuckets;
  readonly policyGain: number;
  readonly decisionTable: readonly ReadPolicyResidualDecisionCell[];
  readonly stages: ReadPolicyResidualStages;
  readonly flagAdversarial: number;
  readonly adversarialTasks: number;
  readonly flagPrecision: number;
  readonly flagRecall: number;
  readonly flaggedBaseCorrect: number;
  readonly unflaggedAdversarial: { readonly n: number; readonly baseCorrect: number; readonly finalCorrect: number };
  readonly oracle: ReadPolicyResidualOracle;
  readonly refinements: readonly ReadPolicyRefinementReading[];
  readonly bestRefinement: ReadPolicyRefinementName;
  readonly bestRefinementDelta: number;
  readonly refinementHeadroomThreshold: number;
  readonly sotaReferenceAccuracy: number;
  readonly gapToSotaPp: number;
};

export type ReadPolicyResidualVerdicts = {
  readonly rowsAligned: boolean;
  readonly baseMatchesRecorded: boolean;
  readonly finalMatchesRecorded: boolean;
  readonly residualMatchesRecorded: boolean;
  readonly bucketsPartitionResidual: boolean;
  readonly bucketCountsMatchRecorded: boolean;
  readonly decisionTablePartitionsRows: boolean;
  readonly stageCountsMatchRecorded: boolean;
  readonly oracleMatchesRecorded: boolean;
  readonly flagPrecisionBelowThreshold: boolean;
  readonly unflaggedAdversarialMatchesRecorded: boolean;
  readonly refinementTableOrdered: boolean;
  readonly refinementDeltaMatches: boolean;
  readonly bestRefinementMatchesRegistered: boolean;
  readonly zeroCallHeadroomBelowThreshold: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryReadPolicyResidualRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ReadPolicyResidualConfig;
  readonly sources: readonly ReadPolicyResidualSource[];
  readonly rows: readonly ReadPolicyResidualRow[];
  readonly readings: ReadPolicyResidualReadings;
  readonly verdicts: ReadPolicyResidualVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

type RefinementDefinition =
  | { readonly name: ReadPolicyRefinementName; readonly kind: 'identity' }
  | {
      readonly name: ReadPolicyRefinementName;
      readonly kind: 'flag' | 'release';
      readonly predicate: (row: ReadPolicyResidualRow) => boolean;
    };

const REFINEMENT_DEFINITIONS: readonly RefinementDefinition[] = [
  { name: 'identity', kind: 'identity' },
  {
    name: 'flagMarginAtLeastOne',
    kind: 'flag',
    predicate: (row) => row.maxOther >= row.maxNamed + 1,
  },
  {
    name: 'flagMarginAtLeastTwo',
    kind: 'flag',
    predicate: (row) => row.maxOther >= row.maxNamed + 2,
  },
  { name: 'flagSumOtherStrict', kind: 'flag', predicate: (row) => row.sumOther > row.sumNamed },
  { name: 'flagCntOtherStrict', kind: 'flag', predicate: (row) => row.cntOther > row.cntNamed },
  {
    name: 'flagNamedZeroOnly',
    kind: 'flag',
    predicate: (row) => row.maxNamed === 0 && row.maxOther > 0,
  },
  { name: 'releaseFullyAttested', kind: 'release', predicate: (row) => row.attestFull },
  {
    name: 'releaseReplyAtLeastEightTerms',
    kind: 'release',
    predicate: (row) => row.replyTerms >= 8,
  },
  {
    name: 'releaseReplyAtLeastTenTerms',
    kind: 'release',
    predicate: (row) => row.replyTerms >= 10,
  },
  {
    name: 'releaseEmptyRescueEvidence',
    kind: 'release',
    predicate: (row) => row.rescueEvidence === 0,
  },
  { name: 'releaseAttestedInRescue', kind: 'release', predicate: (row) => row.replyInRescue >= 1 },
];

const SHA256 = /^[0-9a-f]{64}$/;
const RESCUE_EVIDENCE_LIMIT = 2;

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

function isCategory(value: unknown): value is ReadPolicyResidualCategory {
  return typeof value === 'number' && READ_POLICY_RESIDUAL_CATEGORIES.includes(value as ReadPolicyResidualCategory);
}

function isLabel(value: unknown): value is ReadPolicyResidualLabel {
  return value === 'supported' || value === 'unsupported' || value === 'unparsed';
}

function isOutcome(value: unknown): value is ReadPolicyResidualOutcome {
  return value === 'outside' || value === 'released' || value === 'abstained';
}

function validateConfig(raw: unknown): ReadPolicyResidualConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  const registered = READ_POLICY_RESIDUAL_CONFIG as unknown as Record<string, unknown>;
  for (const key of Object.keys(registered)) {
    if (value[key] !== registered[key]) {
      throw new RangeError('config does not match the registered read-policy residual constants');
    }
  }
  return { ...(value as unknown as ReadPolicyResidualConfig) };
}

function validateRow(raw: unknown): ReadPolicyResidualRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  const id = requireString(value['id'], 'row.id');
  const category = value['category'];
  if (!isCategory(category)) throw new RangeError(`row ${id}.category must be 1..5`);
  const adversarial = requireBoolean(value['adversarial'], `row ${id}.adversarial`);
  if (adversarial !== (category === 5)) {
    throw new RangeError(`row ${id}.adversarial must agree with category 5`);
  }
  const baseCorrect = requireBoolean(value['baseCorrect'], `row ${id}.baseCorrect`);
  const finalCorrect = requireBoolean(value['finalCorrect'], `row ${id}.finalCorrect`);
  const flagged = requireBoolean(value['flagged'], `row ${id}.flagged`);
  const checkLabel = value['checkLabel'] === null ? null : value['checkLabel'];
  const rescueLabel = value['rescueLabel'] === null ? null : value['rescueLabel'];
  if (checkLabel !== null && !isLabel(checkLabel)) throw new RangeError(`row ${id}.checkLabel is invalid`);
  if (rescueLabel !== null && !isLabel(rescueLabel)) throw new RangeError(`row ${id}.rescueLabel is invalid`);
  const outcome = value['outcome'];
  if (!isOutcome(outcome)) throw new RangeError(`row ${id}.outcome must be outside, released or abstained`);
  if (!flagged) {
    if (outcome !== 'outside' || checkLabel !== null || rescueLabel !== null) {
      throw new RangeError(`row ${id} is unflagged and must stay outside with no probe label`);
    }
  } else if (checkLabel === null) {
    throw new RangeError(`row ${id} is flagged and must carry a check label`);
  } else if (checkLabel !== 'unsupported') {
    if (outcome !== 'outside' || rescueLabel !== null) {
      throw new RangeError(`row ${id} has a non-unsupported check and must stay outside without a rescue label`);
    }
  } else if (rescueLabel === null) {
    throw new RangeError(`row ${id} is check-unsupported and must carry a rescue label`);
  } else if (outcome !== (rescueLabel === 'supported' ? 'released' : 'abstained')) {
    throw new RangeError(`row ${id}.outcome disagrees with its rescue label`);
  }
  if (finalCorrect !== (outcome === 'abstained' ? adversarial : baseCorrect)) {
    throw new RangeError(`row ${id}.finalCorrect disagrees with its staged outcome`);
  }
  const maxNamed = requireNonNegativeInteger(value['maxNamed'], `row ${id}.maxNamed`);
  const maxOther = requireNonNegativeInteger(value['maxOther'], `row ${id}.maxOther`);
  const sumNamed = requireNonNegativeInteger(value['sumNamed'], `row ${id}.sumNamed`);
  const sumOther = requireNonNegativeInteger(value['sumOther'], `row ${id}.sumOther`);
  const cntNamed = requireNonNegativeInteger(value['cntNamed'], `row ${id}.cntNamed`);
  const cntOther = requireNonNegativeInteger(value['cntOther'], `row ${id}.cntOther`);
  const attestFull = requireBoolean(value['attestFull'], `row ${id}.attestFull`);
  const replyTerms = requireNonNegativeInteger(value['replyTerms'], `row ${id}.replyTerms`);
  const rescueEvidence = requireNonNegativeInteger(value['rescueEvidence'], `row ${id}.rescueEvidence`);
  const replyInRescue = requireNonNegativeInteger(value['replyInRescue'], `row ${id}.replyInRescue`);
  if (!flagged) {
    const flat =
      maxNamed === 0 &&
      maxOther === 0 &&
      sumNamed === 0 &&
      sumOther === 0 &&
      cntNamed === 0 &&
      cntOther === 0 &&
      !attestFull &&
      replyTerms === 0 &&
      rescueEvidence === 0 &&
      replyInRescue === 0;
    if (!flat) throw new RangeError(`row ${id} is unflagged and must carry zero turn features`);
  } else {
    if (rescueEvidence > RESCUE_EVIDENCE_LIMIT) {
      throw new RangeError(`row ${id}.rescueEvidence exceeds the two-turn evidence limit`);
    }
    if (replyInRescue > replyTerms) {
      throw new RangeError(`row ${id}.replyInRescue cannot exceed replyTerms`);
    }
    if (replyTerms === 0 && attestFull) {
      throw new RangeError(`row ${id}.attestFull cannot hold for an empty reply`);
    }
    if (rescueEvidence === 0 && replyInRescue !== 0) {
      throw new RangeError(`row ${id}.replyInRescue cannot hold without rescue evidence`);
    }
  }
  return {
    id,
    category,
    adversarial,
    baseCorrect,
    finalCorrect,
    flagged,
    checkLabel,
    rescueLabel,
    outcome,
    maxNamed,
    maxOther,
    sumNamed,
    sumOther,
    cntNamed,
    cntOther,
    attestFull,
    replyTerms,
    rescueEvidence,
    replyInRescue,
  };
}

function validateSource(raw: unknown): ReadPolicyResidualSource {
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

export function validateReadPolicyResidualInput(input: ReadPolicyResidualInput, expectedSha: string): void {
  if (input.schema !== READ_POLICY_RESIDUAL_SCHEMA) {
    throw new RangeError(`schema must be ${READ_POLICY_RESIDUAL_SCHEMA}`);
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

function refinementReading(
  rows: readonly ReadPolicyResidualRow[],
  definition: RefinementDefinition,
  recordedFinal: number,
): ReadPolicyRefinementReading {
  if (definition.kind === 'identity') {
    return {
      name: definition.name,
      kind: 'identity',
      keptFlagRows: null,
      finalCorrect: recordedFinal,
      delta: 0,
      savedLosses: 0,
      lostGains: 0,
    };
  }
  const predicate = definition.predicate;
  if (definition.kind === 'flag') {
    let keptFlagRows = 0;
    let finalCorrect = 0;
    let savedLosses = 0;
    let lostGains = 0;
    for (const row of rows) {
      if (!row.flagged) {
        if (row.baseCorrect) finalCorrect += 1;
        continue;
      }
      if (predicate(row)) {
        keptFlagRows += 1;
        if (row.finalCorrect) finalCorrect += 1;
      } else {
        if (row.baseCorrect) finalCorrect += 1;
        if (row.baseCorrect && !row.finalCorrect) savedLosses += 1;
        if (!row.baseCorrect && row.finalCorrect) lostGains += 1;
      }
    }
    return {
      name: definition.name,
      kind: 'flag',
      keptFlagRows,
      finalCorrect,
      delta: finalCorrect - recordedFinal,
      savedLosses,
      lostGains,
    };
  }
  let finalCorrect = 0;
  let savedLosses = 0;
  let lostGains = 0;
  for (const row of rows) {
    const released = row.flagged && row.outcome === 'abstained' && predicate(row);
    const ok = released ? row.baseCorrect : row.finalCorrect;
    if (ok) finalCorrect += 1;
    if (released) {
      if (row.baseCorrect && !row.finalCorrect) savedLosses += 1;
      if (!row.baseCorrect && row.finalCorrect) lostGains += 1;
    }
  }
  return {
    name: definition.name,
    kind: 'release',
    keptFlagRows: null,
    finalCorrect,
    delta: finalCorrect - recordedFinal,
    savedLosses,
    lostGains,
  };
}

function readingsOf(rows: readonly ReadPolicyResidualRow[], config: ReadPolicyResidualConfig): ReadPolicyResidualReadings {
  const n = rows.length;
  const totalUsage = (label: ReadPolicyResidualLabel): number => rows.filter((row) => row.checkLabel === label).length;
  const rescueUsage = (label: ReadPolicyResidualLabel): number =>
    rows.filter((row) => row.rescueLabel === label).length;
  const baseCorrect = rows.filter((row) => row.baseCorrect).length;
  const finalCorrect = rows.filter((row) => row.finalCorrect).length;
  const residualErrors = n - finalCorrect;
  const buckets: { unflaggedWrong: number; outsideFlaggedWrong: number; releasedWrong: number; abstainedAnswerableWrong: number; policyLoss: number } = {
    unflaggedWrong: 0,
    outsideFlaggedWrong: 0,
    releasedWrong: 0,
    abstainedAnswerableWrong: 0,
    policyLoss: 0,
  };
  const decisionCells: Record<string, number> = {};
  for (const row of rows) {
    const cellKey = `${row.outcome}|${String(row.baseCorrect)}|${String(row.finalCorrect)}`;
    decisionCells[cellKey] = (decisionCells[cellKey] ?? 0) + 1;
    if (row.finalCorrect) continue;
    if (!row.flagged) buckets.unflaggedWrong += 1;
    else if (row.outcome === 'outside') buckets.outsideFlaggedWrong += 1;
    else if (row.outcome === 'released') buckets.releasedWrong += 1;
    else if (row.baseCorrect) buckets.policyLoss += 1;
    else buckets.abstainedAnswerableWrong += 1;
  }
  const decisionTable: ReadPolicyResidualDecisionCell[] = [];
  for (const outcome of READ_POLICY_RESIDUAL_OUTCOMES) {
    for (const base of [true, false]) {
      for (const final of [true, false]) {
        const key = `${outcome}|${String(base)}|${String(final)}`;
        decisionTable.push({ outcome, baseCorrect: base, finalCorrect: final, n: decisionCells[key] ?? 0 });
      }
    }
  }
  const flaggedRows = rows.filter((row) => row.flagged);
  const flagged = flaggedRows.length;
  const adversarialTasks = rows.filter((row) => row.adversarial).length;
  const flagAdversarial = flaggedRows.filter((row) => row.adversarial).length;
  const flaggedBaseCorrect = flaggedRows.filter((row) => row.baseCorrect).length;
  const unflaggedAdversarialRows = rows.filter((row) => !row.flagged && row.adversarial);
  const policyGain = rows.filter((row) => row.finalCorrect && !row.baseCorrect).length;
  const stages: ReadPolicyResidualStages = {
    flagged,
    checkSupported: totalUsage('supported'),
    checkUnsupported: totalUsage('unsupported'),
    checkUnparsed: totalUsage('unparsed'),
    rescueSupported: rescueUsage('supported'),
    rescueUnsupported: rescueUsage('unsupported'),
    rescueUnparsed: rescueUsage('unparsed'),
    released: rows.filter((row) => row.outcome === 'released').length,
    abstained: rows.filter((row) => row.outcome === 'abstained').length,
    outsideFlagged: flaggedRows.filter((row) => row.outcome === 'outside').length,
  };
  const flagSetCorrect = rows.filter((row) => row.baseCorrect || (row.flagged && row.adversarial)).length;
  const recoverablePolicyLoss = flaggedRows.filter(
    (row) => row.outcome === 'abstained' && row.baseCorrect && !row.finalCorrect,
  ).length;
  const recoverableFlaggedAdversarial = flaggedRows.filter(
    (row) => row.adversarial && !row.baseCorrect && !row.finalCorrect,
  ).length;
  const oracle: ReadPolicyResidualOracle = {
    flagSetCorrect,
    oracleGain: flagSetCorrect - finalCorrect,
    recoverablePolicyLoss,
    recoverableFlaggedAdversarial,
    oracleAccuracy: round4(flagSetCorrect / n),
  };
  const refinements = REFINEMENT_DEFINITIONS.map((definition) => refinementReading(rows, definition, finalCorrect));
  const best = refinements.reduce((left, right) => (right.delta > left.delta ? right : left));
  const refinementHeadroomThreshold = round4(oracle.oracleGain * config.refinementHeadroomShare);
  return {
    n,
    baseCorrect,
    finalCorrect,
    residualErrors,
    buckets,
    policyGain,
    decisionTable,
    stages,
    flagAdversarial,
    adversarialTasks,
    flagPrecision: flagged > 0 ? round4(flagAdversarial / flagged) : 0,
    flagRecall: adversarialTasks > 0 ? round4(flagAdversarial / adversarialTasks) : 0,
    flaggedBaseCorrect,
    unflaggedAdversarial: {
      n: unflaggedAdversarialRows.length,
      baseCorrect: unflaggedAdversarialRows.filter((row) => row.baseCorrect).length,
      finalCorrect: unflaggedAdversarialRows.filter((row) => row.finalCorrect).length,
    },
    oracle,
    refinements,
    bestRefinement: best.name,
    bestRefinementDelta: best.delta,
    refinementHeadroomThreshold,
    sotaReferenceAccuracy: config.sotaReferenceAccuracy,
    gapToSotaPp: round4((config.sotaReferenceAccuracy - finalCorrect / n) * 100),
  };
}

function verdictsOf(readings: ReadPolicyResidualReadings, config: ReadPolicyResidualConfig): ReadPolicyResidualVerdicts {
  const buckets = readings.buckets;
  const bucketSum =
    buckets.unflaggedWrong +
    buckets.outsideFlaggedWrong +
    buckets.releasedWrong +
    buckets.abstainedAnswerableWrong +
    buckets.policyLoss;
  const stages = readings.stages;
  const base = {
    rowsAligned: readings.n === config.splitTasks,
    baseMatchesRecorded: readings.baseCorrect === config.baseCorrect,
    finalMatchesRecorded: readings.finalCorrect === config.finalCorrect,
    residualMatchesRecorded: readings.residualErrors === config.residualErrors,
    bucketsPartitionResidual: bucketSum === readings.residualErrors && bucketSum === readings.n - readings.finalCorrect,
    bucketCountsMatchRecorded:
      buckets.unflaggedWrong === config.unflaggedWrong &&
      buckets.outsideFlaggedWrong === config.outsideFlaggedWrong &&
      buckets.releasedWrong === config.releasedWrong &&
      buckets.abstainedAnswerableWrong === config.abstainedAnswerableWrong &&
      buckets.policyLoss === config.policyLoss &&
      readings.policyGain === config.policyGain,
    decisionTablePartitionsRows:
      readings.decisionTable.reduce((sum, cell) => sum + cell.n, 0) === readings.n,
    stageCountsMatchRecorded:
      stages.flagged === config.flaggedTasks &&
      readings.flagAdversarial === config.flagAdversarial &&
      readings.flaggedBaseCorrect === config.flaggedBaseCorrect &&
      stages.checkSupported === config.checkSupported &&
      stages.checkUnsupported === config.checkUnsupported &&
      stages.checkUnparsed === config.checkUnparsed &&
      stages.rescueSupported === config.rescueSupported &&
      stages.rescueUnsupported === config.rescueUnsupported &&
      stages.rescueUnparsed === config.rescueUnparsed &&
      stages.released === config.released &&
      stages.abstained === config.abstained,
    oracleMatchesRecorded:
      readings.oracle.flagSetCorrect === config.oracleCorrect &&
      readings.oracle.oracleGain === config.oracleGain &&
      readings.oracle.recoverablePolicyLoss === config.oracleRecoverablePolicyLoss &&
      readings.oracle.recoverableFlaggedAdversarial === config.oracleRecoverableFlaggedAdversarial &&
      readings.oracle.oracleGain ===
        readings.oracle.recoverablePolicyLoss + readings.oracle.recoverableFlaggedAdversarial,
    flagPrecisionBelowThreshold: readings.flagPrecision < config.maxFlagPrecision,
    unflaggedAdversarialMatchesRecorded:
      readings.unflaggedAdversarial.n === config.unflaggedAdversarial &&
      readings.unflaggedAdversarial.baseCorrect === config.unflaggedAdversarialBaseCorrect &&
      readings.unflaggedAdversarial.finalCorrect === config.unflaggedAdversarialBaseCorrect,
    refinementTableOrdered: readings.refinements.every((entry, index) => entry.name === READ_POLICY_REFINEMENTS[index]),
    refinementDeltaMatches: readings.refinements.every(
      (entry) => entry.delta === entry.savedLosses - entry.lostGains,
    ),
    bestRefinementMatchesRegistered:
      readings.bestRefinement === config.bestRefinement &&
      readings.bestRefinementDelta === config.bestRefinementDelta,
    zeroCallHeadroomBelowThreshold: readings.bestRefinementDelta < readings.refinementHeadroomThreshold,
  };
  const replicationVerified =
    base.rowsAligned &&
    base.baseMatchesRecorded &&
    base.finalMatchesRecorded &&
    base.residualMatchesRecorded &&
    base.bucketsPartitionResidual &&
    base.bucketCountsMatchRecorded &&
    base.decisionTablePartitionsRows &&
    base.stageCountsMatchRecorded &&
    base.oracleMatchesRecorded &&
    base.flagPrecisionBelowThreshold &&
    base.unflaggedAdversarialMatchesRecorded &&
    base.refinementTableOrdered &&
    base.refinementDeltaMatches &&
    base.bestRefinementMatchesRegistered &&
    base.zeroCallHeadroomBelowThreshold;
  return { ...base, replicationVerified };
}

export function buildReadPolicyResidualGate(
  input: ReadPolicyResidualInput,
  expectedSha: string,
): MemoryReadPolicyResidualRecord {
  validateReadPolicyResidualInput(input, expectedSha);
  const config = validateConfig(input.config);
  const readings = readingsOf(input.rows, config);
  return {
    schema: READ_POLICY_RESIDUAL_SCHEMA,
    metric: input.metric ?? READ_POLICY_RESIDUAL_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config,
    sources: input.sources,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings, config),
    reference: input.reference,
    notes: input.notes,
    limitations: READ_POLICY_RESIDUAL_LIMITATIONS,
  };
}

export function checkReadPolicyResidualGate(
  record: MemoryReadPolicyResidualRecord,
  input: ReadPolicyResidualInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildReadPolicyResidualGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-read-policy-residual: the record does not recompute from its inputs');
  }
}

export function readPolicyResidualGateLines(record: MemoryReadPolicyResidualRecord): string[] {
  const readings = record.readings;
  const buckets = readings.buckets;
  const stages = readings.stages;
  const oracle = readings.oracle;
  const refinementLine = readings.refinements
    .map((entry) => `${entry.name}=${String(entry.finalCorrect)}(${String(entry.delta)})`)
    .join(' ');
  const verdicts = record.verdicts;
  return [
    `[memory-read-policy-residual] n=${String(readings.n)} base=${String(readings.baseCorrect)} final=${String(readings.finalCorrect)} residual=${String(readings.residualErrors)} buckets unflagged=${String(buckets.unflaggedWrong)} outside=${String(buckets.outsideFlaggedWrong)} released=${String(buckets.releasedWrong)} abstained=${String(buckets.abstainedAnswerableWrong)} policyLoss=${String(buckets.policyLoss)} gain=${String(readings.policyGain)}`,
    `[memory-read-policy-residual] stages flagged=${String(stages.flagged)} flagAdversarial=${String(readings.flagAdversarial)} flagPrecision=${readings.flagPrecision.toFixed(4)} flagRecall=${readings.flagRecall.toFixed(4)} flaggedBase=${String(readings.flaggedBaseCorrect)} checkSupported=${String(stages.checkSupported)} checkUnsupported=${String(stages.checkUnsupported)} checkUnparsed=${String(stages.checkUnparsed)} rescueSupported=${String(stages.rescueSupported)} rescueUnsupported=${String(stages.rescueUnsupported)} rescueUnparsed=${String(stages.rescueUnparsed)} released=${String(stages.released)} abstained=${String(stages.abstained)} outsideFlagged=${String(stages.outsideFlagged)}`,
    `[memory-read-policy-residual] unflaggedAdversarial n=${String(readings.unflaggedAdversarial.n)} base=${String(readings.unflaggedAdversarial.baseCorrect)} final=${String(readings.unflaggedAdversarial.finalCorrect)} oracle correct=${String(oracle.flagSetCorrect)}(${oracle.oracleAccuracy.toFixed(4)}) gain=${String(oracle.oracleGain)} recoverablePolicyLoss=${String(oracle.recoverablePolicyLoss)} recoverableAdversarial=${String(oracle.recoverableFlaggedAdversarial)} gapToSotaPp=${readings.gapToSotaPp.toFixed(4)}`,
    `[memory-read-policy-residual] best=${readings.bestRefinement} delta=${String(readings.bestRefinementDelta)} threshold=${readings.refinementHeadroomThreshold.toFixed(2)}`,
    `[memory-read-policy-residual] refinements ${refinementLine}`,
    `[memory-read-policy-residual] verdicts rowsAligned=${String(verdicts.rowsAligned)} baseMatchesRecorded=${String(verdicts.baseMatchesRecorded)} finalMatchesRecorded=${String(verdicts.finalMatchesRecorded)} residualMatchesRecorded=${String(verdicts.residualMatchesRecorded)} bucketsPartitionResidual=${String(verdicts.bucketsPartitionResidual)} bucketCountsMatchRecorded=${String(verdicts.bucketCountsMatchRecorded)} decisionTablePartitionsRows=${String(verdicts.decisionTablePartitionsRows)} stageCountsMatchRecorded=${String(verdicts.stageCountsMatchRecorded)} oracleMatchesRecorded=${String(verdicts.oracleMatchesRecorded)} flagPrecisionBelowThreshold=${String(verdicts.flagPrecisionBelowThreshold)} unflaggedAdversarialMatchesRecorded=${String(verdicts.unflaggedAdversarialMatchesRecorded)} refinementTableOrdered=${String(verdicts.refinementTableOrdered)} refinementDeltaMatches=${String(verdicts.refinementDeltaMatches)} bestRefinementMatchesRegistered=${String(verdicts.bestRefinementMatchesRegistered)} zeroCallHeadroomBelowThreshold=${String(verdicts.zeroCallHeadroomBelowThreshold)} replicationVerified=${String(verdicts.replicationVerified)}`,
  ];
}

export { sha256Hex as readPolicyResidualSha256 };
