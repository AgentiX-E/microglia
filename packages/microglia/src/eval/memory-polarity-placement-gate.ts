/**
 * R397 — polarity placement ablation: the frame line alone against the frame line plus ordering.
 *
 * ## What this gate grades
 *
 * R395 shipped the head placement: the question's temporal frame is read, up to three dated notes
 * sharing a content word with the question move to the head of the pack, and one frame line sits
 * above them. That arm beat the R391 default by +3.00pp at exact McNemar p = 0.0059. It changed two
 * things at once — the frame the answer reads and the order of the notes — so the gain cannot say
 * which half earned it.
 *
 * R397 adds the tail placement (`polarityAppendPack`): the same frame line is appended below the
 * notes, the notes stay in their retrieved order, and nothing is moved. Pairing that arm against
 * the same R391 default separates the two halves: `tailVsBaseline` is the frame's contribution alone,
 * `headVsBaseline` is frame plus ordering, and `tailVsHead` is the ordering's contribution at a fixed
 * frame. `headVsBaseline.deltaPp - tailVsBaseline.deltaPp` is the ordering's marginal share.
 *
 * ## The cache provenance correction
 *
 * R391's record carried 317,309 cached prompt tokens and the R395 write-up attributed the CNY 0.4061
 * cost difference to a prompt-cache loss caused by the head frame line. That attribution was wrong:
 * R391's cached tokens sit almost entirely on the first 100 tasks (302,461 of 317,309), whose prompt
 * bytes are identical to the R390 100-task dispatch of the same arm (84 of the 100 prompt hashes
 * match), so the cache was warmed by that earlier run rather than earned by the arm. This gate
 * records the provenance (`sharedPrompts`, `sharedCachedTokens`) and prices every arm cold — all
 * prompt tokens at the miss rate — so the comparison is not decided by which run happened to follow
 * a warm cache.
 */
import { createHash } from 'node:crypto';
import { mcnemarExact } from '../protocol/index.js';

export const POLARITY_PLACEMENT_GATE_SCHEMA = 'microglia.memory-polarity-placement-gate/1';
export const POLARITY_PLACEMENT_GATE_METRIC = 'memory-polarity-placement@frame-order-ablation/1';

export type PolarityPlacementConfig = {
  readonly lane: string;
  readonly stratum: string;
  readonly baselineArm: string;
  readonly headArm: string;
  readonly tailArm: string;
};

export const POLARITY_PLACEMENT_CONFIG: PolarityPlacementConfig = {
  lane: 'longmemeval-s',
  stratum: 'knowledge-update',
  baselineArm: 'cortex-notes-window-stem-time',
  headArm: 'cortex-notes-window-stem-time-polarity',
  tailArm: 'cortex-notes-window-stem-time-polarity-tail',
};

/** One arm's recorded bill plus the cold-adjusted bill the gate compares against. */
export type PlacementArmBilling = {
  readonly record: string;
  readonly sha256: string;
  readonly arm: string;
  readonly calls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly llmCny: number;
  /** What the same token counts would bill with every cached prompt token at the miss rate. */
  readonly coldAdjustedCny: number;
  readonly embeddingTokens: number;
  readonly embeddingCalls: number;
  readonly embeddingCny: number;
};

export type PlacementRow = {
  readonly id: string;
  readonly baselineCorrect: boolean;
  readonly headCorrect: boolean;
  readonly tailCorrect: boolean;
  readonly stratum: boolean;
};

/** Why the R391 baseline carries cache hits: the prior record whose prompts it repeated. */
export type PlacementCacheProvenance = {
  readonly priorRecord: string;
  readonly priorArm: string;
  readonly priorTasks: number;
  readonly sharedPrompts: number;
  readonly sharedCachedTokens: number;
};

export type PolarityPlacementGateInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: PolarityPlacementConfig;
  readonly arms: {
    readonly baseline: PlacementArmBilling;
    readonly head: PlacementArmBilling;
    readonly tail: PlacementArmBilling;
  };
  readonly rows: readonly PlacementRow[];
  readonly cache: PlacementCacheProvenance;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type PlacementArmSummary = {
  readonly arm: string;
  readonly record: string;
  readonly planned: number;
  readonly correct: number;
  readonly accuracy: number;
  readonly calls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly cachedShare: number;
  readonly completionTokens: number;
  readonly llmCny: number;
  readonly coldAdjustedCny: number;
  readonly embeddingTokens: number;
  readonly embeddingCny: number;
  readonly totalCny: number;
  readonly cnyPerTask: number;
};

export type PlacementPairing = {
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

export type PlacementPairings = {
  readonly headVsBaseline: PlacementPairing;
  readonly tailVsBaseline: PlacementPairing;
  readonly tailVsHead: PlacementPairing;
};

export type PlacementStratum = {
  readonly stratum: string;
  readonly n: number;
  readonly headVsBaseline: PlacementPairing;
  readonly tailVsBaseline: PlacementPairing;
  readonly tailVsHead: PlacementPairing;
};

export type PlacementCostSummary = {
  readonly baselineColdCny: number;
  readonly headColdCny: number;
  readonly tailColdCny: number;
  readonly headColdGapCny: number;
  readonly tailColdGapCny: number;
  readonly headColdGapShare: number;
  readonly tailColdGapShare: number;
  readonly baselineCachedShare: number;
  readonly headCachedShare: number;
  readonly tailCachedShare: number;
};

export type PolarityPlacementVerdicts = {
  readonly headAccuracyAboveBaseline: boolean;
  readonly headDeltaSignificant: boolean;
  readonly tailAccuracyAboveBaseline: boolean;
  readonly tailDeltaSignificant: boolean;
  readonly frameContributes: boolean;
  readonly orderContributes: boolean;
  readonly tailRecoversHalfHeadGain: boolean;
  readonly baselineCacheWarmedByPrior: boolean;
  readonly coldGapBelowFivePercent: boolean;
  readonly noEmbeddingBilled: boolean;
  readonly rowsAligned: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryPolarityPlacementRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: PolarityPlacementConfig;
  readonly arms: {
    readonly baseline: PlacementArmSummary;
    readonly head: PlacementArmSummary;
    readonly tail: PlacementArmSummary;
  };
  readonly pairings: PlacementPairings;
  readonly stratum: PlacementStratum;
  readonly cache: PlacementCacheProvenance;
  readonly cost: PlacementCostSummary;
  readonly verdicts: PolarityPlacementVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export const POLARITY_PLACEMENT_LIMITATIONS: readonly string[] = [
  'the three arms are full-split records scored through the harness judge arm on the same fixture, model and ceiling; a delta is a mechanism reading, not an official leaderboard submission',
  'the tail arm keeps the notes in retrieved order and appends the frame below them; its frame sentence is the head frame with its positional word turned from below to above, and its prompt adds one line without reordering a note',
  'the cold-adjusted CNY re-prices every cached prompt token at the miss rate using the committed rate card and the record FX; it is a counterfactual bill, not a recorded one',
  'the R391 baseline ran after the R390 100-task dispatch of the same arm on the same fixture head, so most of its cache-hit tokens are a warm-cache carry-over rather than a property of the arm',
];

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function validateBilling(raw: unknown, name: string): PlacementArmBilling {
  if (raw === null || typeof raw !== 'object') throw new RangeError(`${name} must be an object`);
  const value = raw as Record<string, unknown>;
  for (const field of ['record', 'sha256', 'arm'] as const) {
    if (typeof value[field] !== 'string' || value[field].length === 0) {
      throw new RangeError(`${name}.${field} must be a non-empty string`);
    }
  }
  for (const field of [
    'calls',
    'promptTokens',
    'cachedTokens',
    'completionTokens',
    'embeddingTokens',
    'embeddingCalls',
  ] as const) {
    if (!isNonNegativeInteger(value[field])) {
      throw new RangeError(`${name}.${field} must be a non-negative integer`);
    }
  }
  if ((value['promptTokens'] as number) === 0) throw new RangeError(`${name}.promptTokens must be positive`);
  for (const field of ['llmCny', 'coldAdjustedCny', 'embeddingCny'] as const) {
    if (!isNonNegativeNumber(value[field])) {
      throw new RangeError(`${name}.${field} must be a non-negative number`);
    }
  }
  return value as unknown as PlacementArmBilling;
}

function validateConfig(raw: unknown): PolarityPlacementConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  for (const field of ['lane', 'stratum', 'baselineArm', 'headArm', 'tailArm'] as const) {
    if (typeof value[field] !== 'string' || value[field].length === 0) {
      throw new RangeError(`config.${field} must be a non-empty string`);
    }
  }
  return value as unknown as PolarityPlacementConfig;
}

function validateRows(raw: unknown): readonly PlacementRow[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new RangeError('rows must be a non-empty list');
  const seen = new Set<string>();
  for (const [index, entry] of raw.entries()) {
    if (entry === null || typeof entry !== 'object') throw new RangeError(`row ${index} must be an object`);
    const row = entry as Record<string, unknown>;
    if (typeof row['id'] !== 'string' || row['id'].length === 0) {
      throw new RangeError(`row ${index}.id must be a non-empty string`);
    }
    if (seen.has(row['id'])) throw new RangeError(`row ${index} repeats id ${row['id']}`);
    seen.add(row['id']);
    for (const field of ['baselineCorrect', 'headCorrect', 'tailCorrect', 'stratum'] as const) {
      if (typeof row[field] !== 'boolean') throw new RangeError(`row ${index}.${field} must be a boolean`);
    }
  }
  return raw as PlacementRow[];
}

function validateCache(raw: unknown): PlacementCacheProvenance {
  if (raw === null || typeof raw !== 'object') throw new RangeError('cache must be an object');
  const value = raw as Record<string, unknown>;
  for (const field of ['priorRecord', 'priorArm'] as const) {
    if (typeof value[field] !== 'string' || value[field].length === 0) {
      throw new RangeError(`cache.${field} must be a non-empty string`);
    }
  }
  for (const field of ['priorTasks', 'sharedPrompts', 'sharedCachedTokens'] as const) {
    if (!isNonNegativeInteger(value[field])) {
      throw new RangeError(`cache.${field} must be a non-negative integer`);
    }
  }
  return value as unknown as PlacementCacheProvenance;
}

function requireStrings(value: unknown, name: string): void {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${name} must be a list of strings`);
  }
}

export function validatePolarityPlacementInput(input: unknown, expectedSha: string): PolarityPlacementGateInput {
  if (input === null || typeof input !== 'object') throw new RangeError('input must be an object');
  const value = input as Record<string, unknown>;
  if (value['schema'] !== POLARITY_PLACEMENT_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${POLARITY_PLACEMENT_GATE_SCHEMA}`);
  }
  if (value['metric'] !== undefined && (typeof value['metric'] !== 'string' || value['metric'].length === 0)) {
    throw new RangeError('metric must be a non-empty string when present');
  }
  const source = value['source'];
  if (source === null || typeof source !== 'object') throw new RangeError('source must be an object');
  const sourceValue = source as Record<string, unknown>;
  if (typeof sourceValue['path'] !== 'string' || sourceValue['path'].length === 0) {
    throw new RangeError('source.path must be a non-empty string');
  }
  if (sourceValue['sha256'] !== expectedSha) throw new RangeError('source.sha256 does not match fixture bytes');
  validateConfig(value['config']);
  const arms = value['arms'];
  if (arms === null || typeof arms !== 'object') throw new RangeError('arms must be an object');
  const armValue = arms as Record<string, unknown>;
  validateBilling(armValue['baseline'], 'arms.baseline');
  validateBilling(armValue['head'], 'arms.head');
  validateBilling(armValue['tail'], 'arms.tail');
  validateRows(value['rows']);
  validateCache(value['cache']);
  requireStrings(value['reference'], 'reference');
  requireStrings(value['notes'], 'notes');
  return value as unknown as PolarityPlacementGateInput;
}

function armSummary(
  billing: PlacementArmBilling,
  rows: readonly PlacementRow[],
  field: 'baselineCorrect' | 'headCorrect' | 'tailCorrect',
): PlacementArmSummary {
  const correct = rows.filter((row) => row[field]).length;
  const totalCny = round4(billing.llmCny + billing.embeddingCny);
  return {
    arm: billing.arm,
    record: billing.record,
    planned: rows.length,
    correct,
    accuracy: round4(correct / rows.length),
    calls: billing.calls,
    promptTokens: billing.promptTokens,
    cachedTokens: billing.cachedTokens,
    cachedShare: round4(billing.cachedTokens / billing.promptTokens),
    completionTokens: billing.completionTokens,
    llmCny: billing.llmCny,
    coldAdjustedCny: billing.coldAdjustedCny,
    embeddingTokens: billing.embeddingTokens,
    embeddingCny: billing.embeddingCny,
    totalCny,
    cnyPerTask: round4(totalCny / rows.length),
  };
}

function pairingOf(
  rows: readonly PlacementRow[],
  fromField: 'baselineCorrect' | 'headCorrect',
  toField: 'headCorrect' | 'tailCorrect',
  from: string,
  to: string,
): PlacementPairing {
  const bothCorrect = rows.filter((row) => row[fromField] && row[toField]).length;
  const fromOnly = rows.filter((row) => row[fromField] && !row[toField]).length;
  const toOnly = rows.filter((row) => !row[fromField] && row[toField]).length;
  const bothWrong = rows.length - bothCorrect - fromOnly - toOnly;
  const fromCorrect = bothCorrect + fromOnly;
  const toCorrect = bothCorrect + toOnly;
  return {
    from,
    to,
    n: rows.length,
    bothCorrect,
    fromOnly,
    toOnly,
    bothWrong,
    gains: toOnly,
    losses: fromOnly,
    deltaPp: round4(((toCorrect - fromCorrect) / rows.length) * 100),
    mcnemarP: round4(mcnemarExact(toOnly, fromOnly)),
    fromAccuracy: round4(fromCorrect / rows.length),
    toAccuracy: round4(toCorrect / rows.length),
  };
}

function pairingsOf(rows: readonly PlacementRow[], config: PolarityPlacementConfig): PlacementPairings {
  return {
    headVsBaseline: pairingOf(
      rows,
      'baselineCorrect',
      'headCorrect',
      config.baselineArm,
      config.headArm,
    ),
    tailVsBaseline: pairingOf(
      rows,
      'baselineCorrect',
      'tailCorrect',
      config.baselineArm,
      config.tailArm,
    ),
    tailVsHead: pairingOf(rows, 'headCorrect', 'tailCorrect', config.headArm, config.tailArm),
  };
}

function emptyPairing(from: string, to: string): PlacementPairing {
  return {
    from,
    to,
    n: 0,
    bothCorrect: 0,
    fromOnly: 0,
    toOnly: 0,
    bothWrong: 0,
    gains: 0,
    losses: 0,
    deltaPp: 0,
    mcnemarP: 1,
    fromAccuracy: 0,
    toAccuracy: 0,
  };
}

function stratumOf(
  stratum: string,
  rows: readonly PlacementRow[],
  config: PolarityPlacementConfig,
): PlacementStratum {
  if (rows.length === 0) {
    return {
      stratum,
      n: 0,
      headVsBaseline: emptyPairing(config.baselineArm, config.headArm),
      tailVsBaseline: emptyPairing(config.baselineArm, config.tailArm),
      tailVsHead: emptyPairing(config.headArm, config.tailArm),
    };
  }
  return { stratum, n: rows.length, ...pairingsOf(rows, config) };
}

export function buildMemoryPolarityPlacementGate(
  input: PolarityPlacementGateInput,
  expectedSha: string,
): MemoryPolarityPlacementRecord {
  validatePolarityPlacementInput(input, expectedSha);
  const baseline = armSummary(input.arms.baseline, input.rows, 'baselineCorrect');
  const head = armSummary(input.arms.head, input.rows, 'headCorrect');
  const tail = armSummary(input.arms.tail, input.rows, 'tailCorrect');
  const pairings = pairingsOf(input.rows, input.config);
  const stratumRows = input.rows.filter((row) => row.stratum);
  const stratum = stratumOf(input.config.stratum, stratumRows, input.config);
  const headColdGapCny = round4(head.coldAdjustedCny - baseline.coldAdjustedCny);
  const tailColdGapCny = round4(tail.coldAdjustedCny - baseline.coldAdjustedCny);
  const cost: PlacementCostSummary = {
    baselineColdCny: baseline.coldAdjustedCny,
    headColdCny: head.coldAdjustedCny,
    tailColdCny: tail.coldAdjustedCny,
    headColdGapCny,
    tailColdGapCny,
    headColdGapShare: round4(headColdGapCny / baseline.coldAdjustedCny),
    tailColdGapShare: round4(tailColdGapCny / baseline.coldAdjustedCny),
    baselineCachedShare: baseline.cachedShare,
    headCachedShare: head.cachedShare,
    tailCachedShare: tail.cachedShare,
  };
  const armPairs = [
    { billing: input.arms.baseline, expected: input.config.baselineArm, summary: baseline },
    { billing: input.arms.head, expected: input.config.headArm, summary: head },
    { billing: input.arms.tail, expected: input.config.tailArm, summary: tail },
  ];
  const rowsAligned = armPairs.every((pair) => pair.billing.arm === pair.expected);
  const noEmbeddingBilled = armPairs.every(
    (pair) => pair.billing.embeddingTokens === 0 && pair.billing.embeddingCny === 0,
  );
  const coldGapBelowFivePercent = [cost.headColdGapShare, cost.tailColdGapShare].every((share) => share < 0.05);
  const immediate: PolarityPlacementVerdicts = {
    headAccuracyAboveBaseline: head.accuracy > baseline.accuracy,
    headDeltaSignificant: pairings.headVsBaseline.mcnemarP < 0.05,
    tailAccuracyAboveBaseline: tail.accuracy > baseline.accuracy,
    tailDeltaSignificant: pairings.tailVsBaseline.mcnemarP < 0.05,
    frameContributes: pairings.tailVsBaseline.deltaPp > 0,
    orderContributes: pairings.headVsBaseline.deltaPp > pairings.tailVsBaseline.deltaPp,
    tailRecoversHalfHeadGain:
      pairings.headVsBaseline.deltaPp > 0 &&
      pairings.tailVsBaseline.deltaPp * 2 >= pairings.headVsBaseline.deltaPp,
    baselineCacheWarmedByPrior:
      input.cache.sharedPrompts > 0 && input.cache.sharedCachedTokens * 2 >= input.arms.baseline.cachedTokens,
    coldGapBelowFivePercent,
    noEmbeddingBilled,
    rowsAligned,
    replicationVerified: rowsAligned,
  };
  return {
    schema: POLARITY_PLACEMENT_GATE_SCHEMA,
    metric: input.metric ?? POLARITY_PLACEMENT_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: { ...input.config },
    arms: { baseline, head, tail },
    pairings,
    stratum,
    cache: { ...input.cache },
    cost,
    verdicts: immediate,
    reference: input.reference,
    notes: input.notes,
    limitations: POLARITY_PLACEMENT_LIMITATIONS,
  };
}

export function checkMemoryPolarityPlacementGate(
  record: MemoryPolarityPlacementRecord,
  input: PolarityPlacementGateInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryPolarityPlacementGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-polarity-placement: the record does not recompute from its inputs');
  }
}

function pairingLine(prefix: string, pairing: PlacementPairing): string {
  return `[${prefix}] ${pairing.from} -> ${pairing.to} n=${String(pairing.n)} bothCorrect=${String(pairing.bothCorrect)} fromOnly=${String(pairing.fromOnly)} toOnly=${String(pairing.toOnly)} bothWrong=${String(pairing.bothWrong)} deltaPp=${pairing.deltaPp.toFixed(2)} mcnemarP=${String(pairing.mcnemarP)} from=${pairing.fromAccuracy.toFixed(4)} to=${pairing.toAccuracy.toFixed(4)}`;
}

export function memoryPolarityPlacementLines(record: MemoryPolarityPlacementRecord): string[] {
  const { baseline, head, tail } = record.arms;
  const lines = [
    `[memory-polarity-placement] baseline=${baseline.arm} correct=${String(baseline.correct)}/${String(baseline.planned)}=${baseline.accuracy.toFixed(4)} llmCny=${baseline.llmCny.toFixed(4)} coldCny=${baseline.coldAdjustedCny.toFixed(4)} cached=${String(baseline.cachedTokens)}`,
    `[memory-polarity-placement] head=${head.arm} correct=${String(head.correct)}/${String(head.planned)}=${head.accuracy.toFixed(4)} llmCny=${head.llmCny.toFixed(4)} coldCny=${head.coldAdjustedCny.toFixed(4)} cached=${String(head.cachedTokens)}`,
    `[memory-polarity-placement] tail=${tail.arm} correct=${String(tail.correct)}/${String(tail.planned)}=${tail.accuracy.toFixed(4)} llmCny=${tail.llmCny.toFixed(4)} coldCny=${tail.coldAdjustedCny.toFixed(4)} cached=${String(tail.cachedTokens)}`,
    pairingLine('memory-polarity-placement', record.pairings.headVsBaseline),
    pairingLine('memory-polarity-placement', record.pairings.tailVsBaseline),
    pairingLine('memory-polarity-placement', record.pairings.tailVsHead),
    pairingLine('memory-polarity-placement.stratum', record.stratum.headVsBaseline),
    pairingLine('memory-polarity-placement.stratum', record.stratum.tailVsBaseline),
    pairingLine('memory-polarity-placement.stratum', record.stratum.tailVsHead),
    `[memory-polarity-placement] cost headColdGap=${record.cost.headColdGapCny.toFixed(4)} (${record.cost.headColdGapShare.toFixed(4)}) tailColdGap=${record.cost.tailColdGapCny.toFixed(4)} (${record.cost.tailColdGapShare.toFixed(4)}) cachedShare baseline=${record.cost.baselineCachedShare.toFixed(4)} head=${record.cost.headCachedShare.toFixed(4)} tail=${record.cost.tailCachedShare.toFixed(4)}`,
    `[memory-polarity-placement] cache prior=${record.cache.priorRecord} arm=${record.cache.priorArm} priorTasks=${String(record.cache.priorTasks)} sharedPrompts=${String(record.cache.sharedPrompts)} sharedCachedTokens=${String(record.cache.sharedCachedTokens)}`,
  ];
  const v = record.verdicts;
  lines.push(
    `[memory-polarity-placement] verdicts headAccuracyAboveBaseline=${String(v.headAccuracyAboveBaseline)} headDeltaSignificant=${String(v.headDeltaSignificant)} tailAccuracyAboveBaseline=${String(v.tailAccuracyAboveBaseline)} tailDeltaSignificant=${String(v.tailDeltaSignificant)} frameContributes=${String(v.frameContributes)} orderContributes=${String(v.orderContributes)} tailRecoversHalfHeadGain=${String(v.tailRecoversHalfHeadGain)} baselineCacheWarmedByPrior=${String(v.baselineCacheWarmedByPrior)} coldGapBelowFivePercent=${String(v.coldGapBelowFivePercent)} noEmbeddingBilled=${String(v.noEmbeddingBilled)} rowsAligned=${String(v.rowsAligned)} replicationVerified=${String(v.replicationVerified)}`,
  );
  return lines;
}

export function polarityPlacementSourceOf(
  path: string,
  text: string,
): { readonly path: string; readonly sha256: string } {
  return { path, sha256: createHash('sha256').update(text, 'utf8').digest('hex') };
}
