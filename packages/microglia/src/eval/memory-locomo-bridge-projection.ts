/**
 * R409 — zero-call projection of a one-hop entity bridge for LoCoMo citations the default pack misses.
 *
 * ## Why this projection exists
 *
 * R406 read the committed R392 LoCoMo window pack against the official evidence lists: every
 * question cites 3,462 turns, the pack carries 2,815 (recall 0.8131) and 526 are missing. Of the
 * 323 missing multi-hop citations, 209 (64.71%) share no content stem with the question and 267
 * (82.66%) are spoken by the participant the question names. Expanding the same lexical query or
 * reweighting the speaker cannot reach a turn that shares no query word, so the next candidate is a
 * bridge: follow a shared entity from the turns the pack already carries to a turn it does not.
 *
 * This module projects that bridge without a model or embedding call. For each question the pack's
 * rendered markers name the turns it carries; those turns are the anchors. Every turn of the same
 * conversation outside the pack is scored by how many content stems it shares with the anchors
 * (speaker names excluded, because a participant's name appears on every one of their turns and
 * bridges nothing), ranked by shared stems then dialogue order, and the top `topK` are taken. A
 * missing official citation is recovered when it is one of those bridge turns. The readings report
 * how many missing citations and how many zero-overlap multi-hop citations the bridge reaches, the
 * per-category recall before and after, and a character/CNY upper bound for the injected turns.
 *
 * ## What it is not
 *
 * The projection reads the official evidence list only to score the bridge; the candidate ranking
 * itself never reads it. It is an oracle-scored, model-free upper bound on one specific one-hop
 * expansion, not a measured accuracy: evidence recall is not correctness, and a bridge that adds
 * top-2 turns can also add turns no answer needs. Whether the recovered citations convert into
 * correct answers is a paid paired arm, which this gate prices and does not run.
 */
import { createHash } from 'node:crypto';
import { RATE_CARD } from './cost.js';
import { CNY_PER_USD } from './memory-lane-dispatch.js';

export const BRIDGE_PROJECTION_SCHEMA = 'microglia.memory-locomo-bridge-projection/1';
export const BRIDGE_PROJECTION_METRIC = 'memory-locomo-bridge@entity-expansion-projection/1';

export type BridgeProjectionConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly splitTasks: number;
  readonly topK: number;
  readonly sharedStemFloor: number;
  readonly markerChars: number;
  readonly maxExtraCnyUpperBound: number;
  readonly minRecoveredShare: number;
  readonly minZeroOverlapRecoveredShare: number;
  readonly minProjectedRecallGain: number;
};

export const BRIDGE_CONFIG: BridgeProjectionConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  splitTasks: 1986,
  topK: 2,
  sharedStemFloor: 1,
  markerChars: 48,
  maxExtraCnyUpperBound: 3,
  minRecoveredShare: 0.05,
  minZeroOverlapRecoveredShare: 0.05,
  minProjectedRecallGain: 0.01,
};

export const BRIDGE_LIMITATIONS: readonly string[] = [
  'the candidate ranking never reads the evidence list but the recovery score does, so the readings are an oracle-scored projection of one one-hop expansion, not a claim about correctness',
  'sharing an entity with a carried turn is a necessary condition for the bridge to propose a turn, not evidence that the turn answers the question; an added turn can be irrelevant',
  'the bridge adds at most topK turns per question and does not drop any carried turn; a real arm that trades turns under the same character budget could differ',
  'the CNY figure is a peak-rate character upper bound for the injected turns, not a measured bill; this gate dispatches no model and no embedding call',
  'speaker names are excluded from bridge stems because a participant name appears on every one of their turns and would bridge every turn of that speaker',
];

const SHA256 = /^[0-9a-f]{64}$/;
export const BRIDGE_CATEGORIES = [1, 2, 3, 4, 5] as const;
export type BridgeCategory = (typeof BRIDGE_CATEGORIES)[number];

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

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export type BridgeProjectionRow = {
  readonly id: string;
  readonly category: BridgeCategory;
  readonly adversarial: boolean;
  readonly correct: boolean;
  readonly cited: number;
  readonly present: number;
  readonly missing: number;
  readonly bridgeTurns: number;
  readonly bridged: number;
  readonly zeroOverlapMissing: number;
  readonly zeroOverlapBridged: number;
  readonly namedSpeakerMissing: number;
  readonly namedSpeakerBridged: number;
  readonly extraChars: number;
};

export type BridgeProjectionSource = {
  readonly arm: string;
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type BridgeProjectionInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: BridgeProjectionConfig;
  readonly sources: readonly BridgeProjectionSource[];
  readonly rows: readonly BridgeProjectionRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type BridgeProjectionTotals = {
  readonly cited: number;
  readonly present: number;
  readonly missing: number;
  readonly recall: number;
  readonly bridged: number;
  readonly projectedPresent: number;
  readonly projectedRecall: number;
};

export type BridgeProjectionCategory = {
  readonly category: BridgeCategory;
  readonly n: number;
  readonly cited: number;
  readonly present: number;
  readonly missing: number;
  readonly recall: number;
  readonly bridged: number;
  readonly projectedRecall: number;
};

export type BridgeProjectionMultihop = {
  readonly n: number;
  readonly rowsWithMissing: number;
  readonly rowsCompleted: number;
  readonly rowsCompletedBefore: number;
  readonly cited: number;
  readonly present: number;
  readonly missing: number;
  readonly recall: number;
  readonly bridged: number;
  readonly projectedRecall: number;
  readonly zeroOverlapMissing: number;
  readonly zeroOverlapBridged: number;
  readonly zeroOverlapRecoveredShare: number;
  readonly namedSpeakerMissing: number;
  readonly namedSpeakerBridged: number;
  readonly namedSpeakerRecoveredShare: number;
};

export type BridgeProjectionCost = {
  readonly extraChars: number;
  readonly extraTokensUpperBound: number;
  readonly peakMissUsdPerMillion: number;
  readonly extraUsdUpperBound: number;
  readonly extraCnyUpperBound: number;
};

export type BridgeProjectionReadings = {
  readonly n: number;
  readonly citations: BridgeProjectionTotals;
  readonly categories: readonly BridgeProjectionCategory[];
  readonly multihop: BridgeProjectionMultihop;
  readonly cost: BridgeProjectionCost;
};

export type BridgeProjectionVerdicts = {
  readonly everyRowLabelled: boolean;
  readonly splitSizeMatchesOfficial: boolean;
  readonly countsConsistent: boolean;
  readonly bridgeTurnsBounded: boolean;
  readonly bridgeRecoversSomeCitations: boolean;
  readonly recoveredShareBelowFloor: boolean;
  readonly zeroOverlapRecoveryBelowFloor: boolean;
  readonly projectedRecallGainBelowFloor: boolean;
  readonly bridgeRaisesOverallRecall: boolean;
  readonly costExceedsCeiling: boolean;
  readonly bridgeNotPromoted: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryBridgeProjectionRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: BridgeProjectionConfig;
  readonly sources: readonly BridgeProjectionSource[];
  readonly rows: readonly BridgeProjectionRow[];
  readonly readings: BridgeProjectionReadings;
  readonly verdicts: BridgeProjectionVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function validateConfig(raw: unknown): BridgeProjectionConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (
    value['lane'] !== BRIDGE_CONFIG.lane ||
    typeof value['arm'] !== 'string' ||
    value['arm'] === '' ||
    value['splitTasks'] !== BRIDGE_CONFIG.splitTasks ||
    value['topK'] !== BRIDGE_CONFIG.topK ||
    value['sharedStemFloor'] !== BRIDGE_CONFIG.sharedStemFloor ||
    value['markerChars'] !== BRIDGE_CONFIG.markerChars ||
    value['maxExtraCnyUpperBound'] !== BRIDGE_CONFIG.maxExtraCnyUpperBound ||
    value['minRecoveredShare'] !== BRIDGE_CONFIG.minRecoveredShare ||
    value['minZeroOverlapRecoveredShare'] !== BRIDGE_CONFIG.minZeroOverlapRecoveredShare ||
    value['minProjectedRecallGain'] !== BRIDGE_CONFIG.minProjectedRecallGain
  ) {
    throw new RangeError('config does not match the registered bridge-projection constants');
  }
  return { ...(value as unknown as BridgeProjectionConfig) };
}

function validateRow(raw: unknown): BridgeProjectionRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  const id = requireString(value['id'], 'row.id');
  const category = value['category'];
  if (typeof category !== 'number' || !BRIDGE_CATEGORIES.includes(category as BridgeCategory)) {
    throw new RangeError(`row ${id}.category must be 1..5`);
  }
  if (typeof value['adversarial'] !== 'boolean' || typeof value['correct'] !== 'boolean') {
    throw new RangeError(`row ${id} must carry adversarial and correct booleans`);
  }
  for (const count of [
    'cited',
    'present',
    'missing',
    'bridgeTurns',
    'bridged',
    'zeroOverlapMissing',
    'zeroOverlapBridged',
    'namedSpeakerMissing',
    'namedSpeakerBridged',
    'extraChars',
  ] as const) {
    if (!isNonNegativeInteger(value[count])) throw new RangeError(`row ${id}.${count} must be a non-negative integer`);
  }
  const cited = value['cited'] as number;
  const present = value['present'] as number;
  const missing = value['missing'] as number;
  const bridged = value['bridged'] as number;
  if (bridged > missing) throw new RangeError(`row ${id}.bridged exceeds missing`);
  if ((value['zeroOverlapMissing'] as number) > missing) {
    throw new RangeError(`row ${id}.zeroOverlapMissing exceeds missing`);
  }
  if ((value['zeroOverlapBridged'] as number) > Math.min(bridged, value['zeroOverlapMissing'] as number)) {
    throw new RangeError(`row ${id}.zeroOverlapBridged exceeds the zero-overlap missing set`);
  }
  if ((value['namedSpeakerMissing'] as number) > missing) {
    throw new RangeError(`row ${id}.namedSpeakerMissing exceeds missing`);
  }
  if ((value['namedSpeakerBridged'] as number) > Math.min(bridged, value['namedSpeakerMissing'] as number)) {
    throw new RangeError(`row ${id}.namedSpeakerBridged exceeds the named-speaker missing set`);
  }
  const bridgeTurns = value['bridgeTurns'] as number;
  if (bridged > 0 && bridgeTurns === 0) {
    throw new RangeError(`row ${id}.bridgeTurns is inconsistent with its bridge`);
  }
  return {
    id,
    category: category as BridgeCategory,
    adversarial: value['adversarial'],
    correct: value['correct'],
    cited,
    present,
    missing,
    bridgeTurns: value['bridgeTurns'] as number,
    bridged,
    zeroOverlapMissing: value['zeroOverlapMissing'] as number,
    zeroOverlapBridged: value['zeroOverlapBridged'] as number,
    namedSpeakerMissing: value['namedSpeakerMissing'] as number,
    namedSpeakerBridged: value['namedSpeakerBridged'] as number,
    extraChars: value['extraChars'] as number,
  };
}

export function validateBridgeProjectionInput(input: BridgeProjectionInput, expectedSha: string): void {
  if (input.schema !== BRIDGE_PROJECTION_SCHEMA) throw new RangeError(`schema must be ${BRIDGE_PROJECTION_SCHEMA}`);
  if (input.source.sha256 !== expectedSha || !SHA256.test(input.source.sha256)) {
    throw new RangeError('source.sha256 does not match the fixture bytes');
  }
  validateConfig(input.config);
  if (!Array.isArray(input.sources) || input.sources.length === 0) {
    throw new RangeError('sources must name at least one source record');
  }
  for (const source of input.sources) {
    if (
      typeof source.arm !== 'string' ||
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

function ratio(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : round4(numerator / denominator);
}

function totalsOf(rows: readonly BridgeProjectionRow[]): BridgeProjectionTotals {
  const cited = rows.reduce((sum, row) => sum + row.cited, 0);
  const present = rows.reduce((sum, row) => sum + row.present, 0);
  const bridged = rows.reduce((sum, row) => sum + row.bridged, 0);
  return {
    cited,
    present,
    missing: cited - present,
    recall: ratio(present, cited),
    bridged,
    projectedPresent: present + bridged,
    projectedRecall: ratio(present + bridged, cited),
  };
}

function categoryOf(rows: readonly BridgeProjectionRow[], category: BridgeCategory): BridgeProjectionCategory {
  const selected = rows.filter((row) => row.category === category);
  const cited = selected.reduce((sum, row) => sum + row.cited, 0);
  const present = selected.reduce((sum, row) => sum + row.present, 0);
  const bridged = selected.reduce((sum, row) => sum + row.bridged, 0);
  return {
    category,
    n: selected.length,
    cited,
    present,
    missing: cited - present,
    recall: ratio(present, cited),
    bridged,
    projectedRecall: ratio(present + bridged, cited),
  };
}

function multihopOf(rows: readonly BridgeProjectionRow[]): BridgeProjectionMultihop {
  const multi = rows.filter((row) => row.category === 1);
  const cited = multi.reduce((sum, row) => sum + row.cited, 0);
  const present = multi.reduce((sum, row) => sum + row.present, 0);
  const bridged = multi.reduce((sum, row) => sum + row.bridged, 0);
  const zeroOverlapMissing = multi.reduce((sum, row) => sum + row.zeroOverlapMissing, 0);
  const zeroOverlapBridged = multi.reduce((sum, row) => sum + row.zeroOverlapBridged, 0);
  const namedSpeakerMissing = multi.reduce((sum, row) => sum + row.namedSpeakerMissing, 0);
  const namedSpeakerBridged = multi.reduce((sum, row) => sum + row.namedSpeakerBridged, 0);
  return {
    n: multi.length,
    rowsWithMissing: multi.filter((row) => row.missing > 0).length,
    rowsCompleted: multi.filter((row) => row.missing > 0 && row.bridged === row.missing).length,
    rowsCompletedBefore: multi.filter((row) => row.missing === 0).length,
    cited,
    present,
    missing: cited - present,
    recall: ratio(present, cited),
    bridged,
    projectedRecall: ratio(present + bridged, cited),
    zeroOverlapMissing,
    zeroOverlapBridged,
    zeroOverlapRecoveredShare: ratio(zeroOverlapBridged, zeroOverlapMissing),
    namedSpeakerMissing,
    namedSpeakerBridged,
    namedSpeakerRecoveredShare: ratio(namedSpeakerBridged, namedSpeakerMissing),
  };
}

function costOf(rows: readonly BridgeProjectionRow[]): BridgeProjectionCost {
  const extraChars = rows.reduce((sum, row) => sum + row.extraChars, 0);
  const peakMissUsdPerMillion = RATE_CARD.bands.peak.miss;
  const extraUsdUpperBound = round4((extraChars / 1_000_000) * peakMissUsdPerMillion);
  return {
    extraChars,
    extraTokensUpperBound: extraChars,
    peakMissUsdPerMillion,
    extraUsdUpperBound,
    extraCnyUpperBound: round4(extraUsdUpperBound * CNY_PER_USD),
  };
}

function readingsOf(rows: readonly BridgeProjectionRow[]): BridgeProjectionReadings {
  return {
    n: rows.length,
    citations: totalsOf(rows),
    categories: BRIDGE_CATEGORIES.map((category) => categoryOf(rows, category)),
    multihop: multihopOf(rows),
    cost: costOf(rows),
  };
}

function verdictsOf(readings: BridgeProjectionReadings, rows: readonly BridgeProjectionRow[]): BridgeProjectionVerdicts {
  const citations = readings.citations;
  const multi = readings.multihop;
  const recoveredShare = ratio(citations.bridged, citations.missing);
  const recallGain = round4(citations.projectedRecall - citations.recall);
  const recoveredBelowFloor = recoveredShare < BRIDGE_CONFIG.minRecoveredShare;
  const zeroOverlapBelowFloor = multi.zeroOverlapRecoveredShare < BRIDGE_CONFIG.minZeroOverlapRecoveredShare;
  const gainBelowFloor = recallGain < BRIDGE_CONFIG.minProjectedRecallGain;
  const checks = {
    everyRowLabelled: readings.n > 0 && rows.every((row) => row.adversarial === (row.category === 5)),
    splitSizeMatchesOfficial: readings.n === BRIDGE_CONFIG.splitTasks,
    countsConsistent: rows.every(
      (row) =>
        row.present + row.missing === row.cited &&
        row.bridged <= row.missing &&
        row.zeroOverlapBridged <= row.zeroOverlapMissing &&
        row.namedSpeakerBridged <= row.namedSpeakerMissing &&
        (row.bridged === 0 || row.bridgeTurns > 0) &&
        row.bridgeTurns <= BRIDGE_CONFIG.topK,
    ),
    bridgeTurnsBounded: rows.every((row) => row.bridgeTurns <= BRIDGE_CONFIG.topK),
    bridgeRecoversSomeCitations: citations.bridged > 0,
    recoveredShareBelowFloor: recoveredBelowFloor,
    zeroOverlapRecoveryBelowFloor: zeroOverlapBelowFloor,
    projectedRecallGainBelowFloor: gainBelowFloor,
    bridgeRaisesOverallRecall: citations.projectedRecall > citations.recall,
    costExceedsCeiling: readings.cost.extraCnyUpperBound > BRIDGE_CONFIG.maxExtraCnyUpperBound,
    bridgeNotPromoted: recoveredBelowFloor && zeroOverlapBelowFloor && gainBelowFloor,
  };
  return { ...checks, replicationVerified: Object.values(checks).every((value) => value === true) };
}

export function buildMemoryBridgeProjection(
  input: BridgeProjectionInput,
  expectedSha: string,
): MemoryBridgeProjectionRecord {
  validateBridgeProjectionInput(input, expectedSha);
  const readings = readingsOf(input.rows);
  return {
    schema: BRIDGE_PROJECTION_SCHEMA,
    metric: input.metric ?? BRIDGE_PROJECTION_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: validateConfig(input.config),
    sources: input.sources,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings, input.rows),
    reference: input.reference,
    notes: input.notes,
    limitations: BRIDGE_LIMITATIONS,
  };
}

export function checkMemoryBridgeProjection(
  record: MemoryBridgeProjectionRecord,
  input: BridgeProjectionInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryBridgeProjection(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-bridge-projection: the record does not recompute from its inputs');
  }
}

export function memoryBridgeProjectionLines(record: MemoryBridgeProjectionRecord): string[] {
  const readings = record.readings;
  const citations = readings.citations;
  const multi = readings.multihop;
  const cost = readings.cost;
  const lines = [
    `[memory-locomo-bridge] n=${String(readings.n)} cited=${String(citations.cited)} present=${String(citations.present)} missing=${String(citations.missing)} recall=${citations.recall.toFixed(4)} bridged=${String(citations.bridged)} projectedRecall=${citations.projectedRecall.toFixed(4)}`,
    `[memory-locomo-bridge] multihop n=${String(multi.n)} rowsWithMissing=${String(multi.rowsWithMissing)} missing=${String(multi.missing)} recall=${multi.recall.toFixed(4)} bridged=${String(multi.bridged)} projectedRecall=${multi.projectedRecall.toFixed(4)} zeroOverlapBridged=${String(multi.zeroOverlapBridged)}/${String(multi.zeroOverlapMissing)} (${multi.zeroOverlapRecoveredShare.toFixed(4)}) namedSpeakerBridged=${String(multi.namedSpeakerBridged)}/${String(multi.namedSpeakerMissing)} (${multi.namedSpeakerRecoveredShare.toFixed(4)}) rowsCompleted=${String(multi.rowsCompletedBefore)}->${String(multi.rowsCompletedBefore + multi.rowsCompleted)}`,
    ...readings.categories.map(
      (entry) =>
        `[memory-locomo-bridge] cat${String(entry.category)} n=${String(entry.n)} cited=${String(entry.cited)} present=${String(entry.present)} missing=${String(entry.missing)} recall=${entry.recall.toFixed(4)} bridged=${String(entry.bridged)} projectedRecall=${entry.projectedRecall.toFixed(4)}`,
    ),
    `[memory-locomo-bridge] cost extraChars=${String(cost.extraChars)} extraTokensUpperBound=${String(cost.extraTokensUpperBound)} peakMissUsdPerMillion=${cost.peakMissUsdPerMillion.toFixed(2)} extraUsdUpperBound=${cost.extraUsdUpperBound.toFixed(4)} extraCnyUpperBound=${cost.extraCnyUpperBound.toFixed(4)}`,
  ];
  const verdicts = record.verdicts;
  lines.push(
    `[memory-locomo-bridge] verdicts everyRowLabelled=${String(verdicts.everyRowLabelled)} splitSizeMatchesOfficial=${String(verdicts.splitSizeMatchesOfficial)} countsConsistent=${String(verdicts.countsConsistent)} bridgeTurnsBounded=${String(verdicts.bridgeTurnsBounded)} bridgeRecoversSomeCitations=${String(verdicts.bridgeRecoversSomeCitations)} recoveredShareBelowFloor=${String(verdicts.recoveredShareBelowFloor)} zeroOverlapRecoveryBelowFloor=${String(verdicts.zeroOverlapRecoveryBelowFloor)} projectedRecallGainBelowFloor=${String(verdicts.projectedRecallGainBelowFloor)} bridgeRaisesOverallRecall=${String(verdicts.bridgeRaisesOverallRecall)} costExceedsCeiling=${String(verdicts.costExceedsCeiling)} bridgeNotPromoted=${String(verdicts.bridgeNotPromoted)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export { sha256Hex as bridgeProjectionSha256 };
