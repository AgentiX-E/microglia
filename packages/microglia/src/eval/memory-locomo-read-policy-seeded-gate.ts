/**
 * R424 — LoCoMo answer-seeded read policy: paid probe record and offline gate.
 *
 * ## What R423 pre-registered
 *
 * R423 showed that on the 87 answerable base-correct loss candidates of the R422 probe population
 * a gold evidence turn sits inside the current question-only selection for 31 rows (check 9,
 * rescue 27), while seeding the ranking with the base answer's stems raises that to 75 (check 67,
 * rescue 71) without shrinking the attribution witness on the 251 adversarial gain candidates
 * (check 179 -> 217). It registered a 434-row probe that keeps the product's premise-check prompt
 * and parser unchanged, seeds both selections with question stems weight 1 plus answer stems
 * weight 2, replaces the loose rescue wording with an attribution-strict prompt, and stays inside
 * 900 calls / 3 CNY (868 calls at most, 2.5924 CNY worst case, 0.30-0.70 CNY expected).
 *
 * ## What this module owns
 *
 * The probe record stores every reply, prompt digest, token count, band and call count; totals,
 * ceilings and plan verdicts recompute from items alone. The gate joins the probe labels for the
 * 434 re-probed rows with the recorded R422 outcomes of the 233 untouched rows, recomputes the
 * 667-row policy against base (1,031), staged (1,195) and the previous candidate R422 (1,219),
 * prices ten criteria and yields `promote`, `precision-candidate` or `hold`.
 *
 * ## What it is not
 *
 * The probe re-reads the 434 abstained rows and leaves the 233 staged releases and outside rows
 * untouched; it is a targeted probe, not a full re-dispatch. Evidence still comes from the
 * rendered pack, the check prompt and parser are the product ones, and an unparsed rescue label
 * keeps the abstention. The seeded selection is a stemmed-overlap heuristic; it does not read
 * semantic synonyms beyond the shared stems it is handed.
 */
import { createHash } from 'node:crypto';
import { addToBand, billOf, type BandedUsage, type RateBand, type TokenUsage } from './cost.js';
import { CNY_PER_USD } from './memory-lane-dispatch.js';
import { exactMcNemarP } from './memory-locomo-read-policy-promotion-gate.js';
import {
  READ_POLICY_SEEDED_LIMITS,
  selectSeededCheckEvidence,
  selectSeededRescueEvidence,
} from './memory-locomo-read-policy-seeded-headroom-gate.js';

export const READ_POLICY_SEEDED_PROBE_SCHEMA = 'microglia.memory-locomo-read-policy-seeded-probe/1';
export const READ_POLICY_SEEDED_PROBE_METRIC = 'memory-locomo-read-policy@seeded-probe/1';
export const READ_POLICY_SEEDED_GATE_SCHEMA = 'microglia.memory-locomo-read-policy-seeded-gate/1';
export const READ_POLICY_SEEDED_GATE_METRIC = 'memory-locomo-read-policy@seeded-gate/1';

export const READ_POLICY_SEEDED_GATE_CATEGORIES = [1, 2, 3, 4, 5] as const;
export type ReadPolicySeededGateCategory = (typeof READ_POLICY_SEEDED_GATE_CATEGORIES)[number];
export const READ_POLICY_SEEDED_GATE_OUTCOMES = ['outside', 'released', 'abstained'] as const;
export type ReadPolicySeededGateOutcome = (typeof READ_POLICY_SEEDED_GATE_OUTCOMES)[number];
export const READ_POLICY_SEEDED_GATE_LABELS = ['supported', 'unsupported', 'unparsed'] as const;
export type ReadPolicySeededGateLabel = (typeof READ_POLICY_SEEDED_GATE_LABELS)[number];
export const READ_POLICY_SEEDED_GATE_STAGES = ['check', 'rescue'] as const;
export type ReadPolicySeededGateStage = (typeof READ_POLICY_SEEDED_GATE_STAGES)[number];
export const READ_POLICY_SEEDED_GATE_DECISIONS = ['promote', 'precision-candidate', 'hold'] as const;
export type ReadPolicySeededGateDecision = (typeof READ_POLICY_SEEDED_GATE_DECISIONS)[number];

export type ReadPolicySeededProbeConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly readPolicy: 'premise-rescue';
  readonly probeRows: number;
  readonly checkTurns: number;
  readonly rescueTurns: number;
  readonly turnChars: number;
  readonly questionWeight: number;
  readonly answerWeight: number;
  readonly maxOutputTokens: number;
  readonly splitTasks: number;
  readonly baseCorrect: number;
  readonly stagedFinalCorrect: number;
  readonly previousFinalCorrect: number;
};

export const READ_POLICY_SEEDED_PROBE_CONFIG: ReadPolicySeededProbeConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  readPolicy: 'premise-rescue',
  probeRows: 434,
  checkTurns: READ_POLICY_SEEDED_LIMITS.checkTurns,
  rescueTurns: READ_POLICY_SEEDED_LIMITS.rescueTurns,
  turnChars: READ_POLICY_SEEDED_LIMITS.turnChars,
  questionWeight: READ_POLICY_SEEDED_LIMITS.questionWeight,
  answerWeight: READ_POLICY_SEEDED_LIMITS.answerWeight,
  maxOutputTokens: 16,
  splitTasks: 1986,
  baseCorrect: 1031,
  stagedFinalCorrect: 1195,
  previousFinalCorrect: 1219,
};

export type ReadPolicySeededGateConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly readPolicy: 'premise-rescue';
  readonly splitTasks: number;
  readonly baseCorrect: number;
  readonly stagedFinalCorrect: number;
  readonly previousFinalCorrect: number;
  readonly flaggedTasks: number;
  readonly flaggedBaseCorrect: number;
  readonly probeRows: number;
  readonly checkTurns: number;
  readonly rescueTurns: number;
  readonly turnChars: number;
  readonly questionWeight: number;
  readonly answerWeight: number;
  readonly probeCeilingCalls: number;
  readonly probeCeilingCny: number;
  readonly lossesReductionTarget: number;
  readonly lossesHalfTarget: number;
  readonly maxAnswerableLossShare: number;
  readonly mcnemarAlpha: number;
  readonly unparsedRateBound: number;
  readonly netGainAtLeast: number;
  readonly categoryTasks: Readonly<Record<'1' | '2' | '3' | '4' | '5', number>>;
  readonly categoryBaseCorrect: Readonly<Record<'1' | '2' | '3' | '4' | '5', number>>;
  readonly categoryStagedFinal: Readonly<Record<'1' | '2' | '3' | '4' | '5', number>>;
  readonly categoryPreviousFinal: Readonly<Record<'1' | '2' | '3' | '4' | '5', number>>;
  readonly sotaReferenceAccuracy: number;
};

export const READ_POLICY_SEEDED_GATE_CONFIG: ReadPolicySeededGateConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  readPolicy: 'premise-rescue',
  splitTasks: 1986,
  baseCorrect: 1031,
  stagedFinalCorrect: 1195,
  previousFinalCorrect: 1219,
  flaggedTasks: 667,
  flaggedBaseCorrect: 245,
  probeRows: 434,
  checkTurns: 4,
  rescueTurns: 4,
  turnChars: 300,
  questionWeight: 1,
  answerWeight: 2,
  probeCeilingCalls: 900,
  probeCeilingCny: 3,
  lossesReductionTarget: 50,
  lossesHalfTarget: 30,
  maxAnswerableLossShare: 0.2,
  mcnemarAlpha: 0.001,
  unparsedRateBound: 0.01,
  netGainAtLeast: 164,
  categoryTasks: { '1': 282, '2': 321, '3': 96, '4': 841, '5': 446 },
  categoryBaseCorrect: { '1': 116, '2': 195, '3': 29, '4': 647, '5': 44 },
  categoryStagedFinal: { '1': 97, '2': 183, '3': 24, '4': 596, '5': 295 },
  categoryPreviousFinal: { '1': 104, '2': 187, '3': 24, '4': 612, '5': 292 },
  sotaReferenceAccuracy: 0.947,
};

export const READ_POLICY_SEEDED_GATE_LIMITATIONS: readonly string[] = [
  'the probe re-reads only the 434 R418 abstained rows and keeps the 233 staged released and outside rows unchanged; it is a targeted probe, not a fresh dispatch of the 667 flagged rows',
  'the seeded evidence is drawn from the rendered pack, not the raw transcript; the check prompt and parser are the product ones and an unparsed rescue label keeps the abstention',
  'the rescue prompt is a registered attribution-strict wording that has not shipped to the product layer; it is priced as part of this candidate only',
  'the seeded selection is a stemmed-overlap heuristic with registered question weight 1 and answer weight 2; turns beyond the fourth rank or the 300-character truncation stay unseen, and an abstention-like base answer contributes no stems',
];

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

const SHA256 = /^[0-9a-f]{64}$/;

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isCategory(value: unknown): value is ReadPolicySeededGateCategory {
  return typeof value === 'number' && [1, 2, 3, 4, 5].includes(value);
}

function isOutcome(value: unknown): value is ReadPolicySeededGateOutcome {
  return value === 'outside' || value === 'released' || value === 'abstained';
}

function isLabel(value: unknown): value is ReadPolicySeededGateLabel {
  return value === 'supported' || value === 'unsupported' || value === 'unparsed';
}

function isStage(value: unknown): value is ReadPolicySeededGateStage {
  return value === 'check' || value === 'rescue';
}

function requireStrings(value: unknown, label: string): void {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${label} must be a list of strings`);
  }
}

export type ReadPolicySeededProbeUsage = {
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
};

export type ReadPolicySeededProbeItem = {
  readonly id: string;
  readonly stage: ReadPolicySeededGateStage;
  readonly promptSha256: string;
  readonly promptChars: number;
  readonly reply: string;
  readonly label: ReadPolicySeededGateLabel;
  readonly usage: ReadPolicySeededProbeUsage;
  readonly band: RateBand;
  readonly calls: number;
};

export type ReadPolicySeededProbeTotals = {
  readonly calls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly usd: number;
  readonly cny: number;
  readonly checkItems: number;
  readonly rescueItems: number;
  readonly supported: number;
  readonly unsupported: number;
  readonly unparsed: number;
};

const EMPTY_USAGE: TokenUsage = { promptTokens: 0, cachedTokens: 0, completionTokens: 0 };

/** Totals and the band-aware bill of a raw probe run, recomputed from item tokens alone. */
export function readPolicySeededProbeTotals(
  items: readonly ReadPolicySeededProbeItem[],
  model: string = 'deepseek-flash',
): ReadPolicySeededProbeTotals {
  let banded: BandedUsage = { peak: EMPTY_USAGE, off_peak: EMPTY_USAGE };
  let calls = 0;
  let promptTokens = 0;
  let cachedTokens = 0;
  let completionTokens = 0;
  let checkItems = 0;
  let rescueItems = 0;
  let supported = 0;
  let unsupported = 0;
  let unparsed = 0;
  for (const item of items) {
    calls += item.calls;
    promptTokens += item.usage.promptTokens;
    cachedTokens += item.usage.cachedTokens;
    completionTokens += item.usage.completionTokens;
    if (item.stage === 'check') checkItems += 1;
    else rescueItems += 1;
    if (item.label === 'supported') supported += 1;
    else if (item.label === 'unsupported') unsupported += 1;
    else unparsed += 1;
    const usage: TokenUsage = {
      promptTokens: item.usage.promptTokens,
      cachedTokens: item.usage.cachedTokens,
      completionTokens: item.usage.completionTokens,
    };
    banded =
      item.band === 'peak'
        ? addToBand(banded, new Date('2024-01-01T02:00:00Z'), usage)
        : addToBand(banded, new Date('2024-01-01T05:00:00Z'), usage);
  }
  const usd = billOf(banded, model).usd;
  return {
    calls,
    promptTokens,
    cachedTokens,
    completionTokens,
    usd,
    cny: round4(usd * CNY_PER_USD),
    checkItems,
    rescueItems,
    supported,
    unsupported,
    unparsed,
  };
}

export type ReadPolicySeededProbeSource = {
  readonly path: string;
  readonly sha256: string;
};

export type ReadPolicySeededProbeRecord = {
  readonly schema: typeof READ_POLICY_SEEDED_PROBE_SCHEMA;
  readonly metric: typeof READ_POLICY_SEEDED_PROBE_METRIC;
  readonly config: ReadPolicySeededProbeConfig;
  readonly model: string;
  readonly source: ReadPolicySeededProbeSource;
  readonly parent: ReadPolicySeededProbeSource & { readonly rows: number };
  readonly fixture: { readonly path: string; readonly sha256: string; readonly tasks: number };
  readonly ceiling: { readonly calls: number; readonly cny: number; readonly cnyPerUsd: number };
  readonly planned: number;
  readonly dispatchedRows: number;
  readonly stop: 'completed' | 'call-ceiling' | 'cost-ceiling';
  readonly items: readonly ReadPolicySeededProbeItem[];
  readonly totals: ReadPolicySeededProbeTotals;
  readonly verdicts: {
    readonly ceilingRespected: boolean;
    readonly planComplete: boolean;
    readonly promptsHashed: boolean;
    readonly labelsParsed: boolean;
  };
};

export type ReadPolicySeededProbeParts = {
  readonly config: ReadPolicySeededProbeConfig;
  readonly model: string;
  readonly source: ReadPolicySeededProbeSource;
  readonly parent: ReadPolicySeededProbeSource & { readonly rows: number };
  readonly fixture: { readonly path: string; readonly sha256: string; readonly tasks: number };
  readonly ceiling: { readonly calls: number; readonly cny: number };
  readonly planned: number;
  readonly stop: ReadPolicySeededProbeRecord['stop'];
  readonly items: readonly ReadPolicySeededProbeItem[];
};

function validateProbeConfig(raw: unknown): ReadPolicySeededProbeConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('probe config must be an object');
  const value = raw as Record<string, unknown>;
  if (value['lane'] !== READ_POLICY_SEEDED_PROBE_CONFIG.lane) throw new RangeError('probe config lane mismatch');
  if (typeof value['arm'] !== 'string' || value['arm'] === '') throw new RangeError('probe config arm must be non-empty');
  if (value['readPolicy'] !== READ_POLICY_SEEDED_PROBE_CONFIG.readPolicy) throw new RangeError('probe config readPolicy mismatch');
  for (const field of [
    'probeRows',
    'checkTurns',
    'rescueTurns',
    'turnChars',
    'questionWeight',
    'answerWeight',
    'maxOutputTokens',
    'splitTasks',
    'baseCorrect',
    'stagedFinalCorrect',
    'previousFinalCorrect',
  ] as const) {
    if (value[field] !== READ_POLICY_SEEDED_PROBE_CONFIG[field]) throw new RangeError(`probe config.${field} mismatch`);
  }
  return { ...(value as unknown as ReadPolicySeededProbeConfig) };
}

/** Assemble a raw seeded probe record; totals, ceilings and plan completeness derive from items. */
export function buildReadPolicySeededProbeRecord(parts: ReadPolicySeededProbeParts): ReadPolicySeededProbeRecord {
  if (!SHA256.test(parts.source.sha256)) throw new RangeError('probe source.sha256 must be a digest');
  if (!SHA256.test(parts.parent.sha256)) throw new RangeError('probe parent.sha256 must be a digest');
  if (!SHA256.test(parts.fixture.sha256)) throw new RangeError('probe fixture.sha256 must be a digest');
  if (!isNonNegativeInteger(parts.parent.rows) || parts.parent.rows <= 0) throw new RangeError('probe parent.rows must be positive');
  if (!isNonNegativeInteger(parts.ceiling.calls) || parts.ceiling.calls <= 0) throw new RangeError('ceiling.calls must be positive');
  if (!(parts.ceiling.cny > 0)) throw new RangeError('ceiling.cny must be positive');
  if (!isNonNegativeInteger(parts.planned) || parts.planned <= 0) throw new RangeError('planned must be positive');
  const seen = new Set<string>();
  const checkIds = new Set<string>();
  const rescueIds = new Set<string>();
  for (const item of parts.items) {
    if (typeof item.id !== 'string' || item.id === '') throw new RangeError('probe item id must be non-empty');
    if (!isStage(item.stage)) throw new RangeError(`probe item ${item.id} has an unknown stage`);
    if (!isLabel(item.label)) throw new RangeError(`probe item ${item.id} has an unknown label`);
    const key = `${item.id}:${item.stage}`;
    if (seen.has(key)) throw new RangeError(`duplicate probe item: ${key}`);
    seen.add(key);
    if (item.stage === 'check') checkIds.add(item.id);
    else rescueIds.add(item.id);
  }
  for (const id of rescueIds) {
    if (!checkIds.has(id)) throw new RangeError(`rescue item ${id} has no check item`);
  }
  const labels = new Map<string, ReadPolicySeededGateLabel>();
  for (const item of parts.items) if (item.stage === 'check') labels.set(item.id, item.label);
  for (const item of parts.items) {
    if (item.stage === 'rescue' && labels.get(item.id) !== 'unsupported') {
      throw new RangeError(`rescue item ${item.id} follows a check that did not abstain`);
    }
    if (item.stage === 'check' && item.label === 'unsupported' && parts.stop === 'completed' && !rescueIds.has(item.id)) {
      throw new RangeError(`check item ${item.id} abstained without a rescue item`);
    }
  }
  const totals = readPolicySeededProbeTotals(parts.items, parts.model);
  const checks = {
    ceilingRespected: totals.calls <= parts.ceiling.calls && totals.cny <= parts.ceiling.cny,
    planComplete: parts.stop === 'completed' && checkIds.size === parts.planned,
    promptsHashed: parts.items.every((item) => SHA256.test(item.promptSha256) && item.promptChars > 0),
    labelsParsed: totals.unparsed === 0,
  };
  return {
    schema: READ_POLICY_SEEDED_PROBE_SCHEMA,
    metric: READ_POLICY_SEEDED_PROBE_METRIC,
    config: validateProbeConfig(parts.config),
    model: parts.model,
    source: { ...parts.source },
    parent: { ...parts.parent },
    fixture: { ...parts.fixture },
    ceiling: { ...parts.ceiling, cnyPerUsd: CNY_PER_USD },
    planned: parts.planned,
    dispatchedRows: checkIds.size,
    stop: parts.stop,
    items: [...parts.items],
    totals,
    verdicts: { ...checks },
  };
}

export type ReadPolicySeededGateRow = {
  readonly id: string;
  readonly category: ReadPolicySeededGateCategory;
  readonly adversarial: boolean;
  readonly baseCorrect: boolean;
  readonly recordedOutcome: ReadPolicySeededGateOutcome;
  readonly previousOutcome: ReadPolicySeededGateOutcome;
  readonly outcome: ReadPolicySeededGateOutcome;
  readonly checkLabel: ReadPolicySeededGateLabel | null;
  readonly rescueLabel: ReadPolicySeededGateLabel | null;
};

export type ReadPolicySeededGateSource = {
  readonly record: string;
  readonly recordSha256: string;
  readonly previousFixture: string;
  readonly previousFixtureSha256: string;
  readonly headroomFixture: string;
  readonly headroomFixtureSha256: string;
  readonly probe: string;
  readonly probeSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type ReadPolicySeededProbeCost = {
  readonly calls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly usd: number;
  readonly cny: number;
};

export type ReadPolicySeededGateInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ReadPolicySeededGateConfig;
  readonly sources: readonly ReadPolicySeededGateSource[];
  readonly probe: ReadPolicySeededProbeCost;
  readonly rows: readonly ReadPolicySeededGateRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type ReadPolicySeededPaired = {
  readonly bothCorrect: number;
  readonly newOnly: number;
  readonly previousOnly: number;
  readonly bothWrong: number;
  readonly mcnemarP: number;
};

export type ReadPolicySeededCategoryReading = {
  readonly category: ReadPolicySeededGateCategory;
  readonly n: number;
  readonly baseCorrect: number;
  readonly stagedCorrect: number;
  readonly previousCorrect: number;
  readonly correct: number;
  readonly deltaVsBase: number;
  readonly deltaVsStaged: number;
  readonly deltaVsPrevious: number;
  readonly losses: number;
  readonly gains: number;
  readonly net: number;
  readonly lossShareOfBaseCorrect: number;
  readonly netNonNegative: boolean;
};

export type ReadPolicySeededCriteria = {
  readonly probeCeilingRespected: boolean;
  readonly unparsedWithinBound: boolean;
  readonly beatsStaged: boolean;
  readonly beatsPrevious: boolean;
  readonly lossesReduced: boolean;
  readonly lossesHalved: boolean;
  readonly answerableHarmBounded: boolean;
  readonly perCategoryNetNonNegative: boolean;
  readonly mcnemarSignificantVsBase: boolean;
  readonly mcnemarSignificantVsPrevious: boolean;
  readonly netGainAtLeastStaged: boolean;
};

export type ReadPolicySeededGateReadings = {
  readonly n: number;
  readonly reprobed: number;
  readonly unresampled: number;
  readonly baseCorrect: number;
  readonly stagedFinalCorrect: number;
  readonly previousFinalCorrect: number;
  readonly finalCorrect: number;
  readonly deltaVsBase: number;
  readonly deltaVsBasePp: number;
  readonly deltaVsStaged: number;
  readonly deltaVsStagedPp: number;
  readonly deltaVsPrevious: number;
  readonly deltaVsPreviousPp: number;
  readonly losses: number;
  readonly gains: number;
  readonly previousLosses: number;
  readonly previousGains: number;
  readonly stagedLosses: number;
  readonly stagedGains: number;
  readonly pairedVsPrevious: ReadPolicySeededPaired;
  readonly pairedVsBase: ReadPolicySeededPaired;
  readonly unparsed: number;
  readonly labelCount: number;
  readonly unparsedRate: number;
  readonly categories: readonly ReadPolicySeededCategoryReading[];
  readonly probe: ReadPolicySeededProbeCost;
  readonly criteria: ReadPolicySeededCriteria;
  readonly failedCriteria: readonly string[];
  readonly decision: ReadPolicySeededGateDecision;
  readonly sotaGapPp: number;
};

export type ReadPolicySeededGateVerdicts = {
  readonly rowsAlignWithPrevious: boolean;
  readonly reprobeMatchesAbstained: boolean;
  readonly previousRecomputes: boolean;
  readonly stagedRecomputes: boolean;
  readonly probeCeilingRespected: boolean;
  readonly unparsedWithinBound: boolean;
  readonly categoriesAlign: boolean;
  readonly decisionMatchesCriteria: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryReadPolicySeededRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ReadPolicySeededGateConfig;
  readonly sources: readonly ReadPolicySeededGateSource[];
  readonly probe: ReadPolicySeededProbeCost;
  readonly rows: readonly ReadPolicySeededGateRow[];
  readonly readings: ReadPolicySeededGateReadings;
  readonly verdicts: ReadPolicySeededGateVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function validateConfig(raw: unknown): ReadPolicySeededGateConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (value['lane'] !== READ_POLICY_SEEDED_GATE_CONFIG.lane) throw new RangeError(`config.lane must be ${READ_POLICY_SEEDED_GATE_CONFIG.lane}`);
  if (typeof value['arm'] !== 'string' || value['arm'] === '') throw new RangeError('config.arm must be non-empty');
  if (value['readPolicy'] !== READ_POLICY_SEEDED_GATE_CONFIG.readPolicy) throw new RangeError('config.readPolicy mismatch');
  for (const field of [
    'splitTasks',
    'baseCorrect',
    'stagedFinalCorrect',
    'previousFinalCorrect',
    'flaggedTasks',
    'flaggedBaseCorrect',
    'probeRows',
    'checkTurns',
    'rescueTurns',
    'turnChars',
    'questionWeight',
    'answerWeight',
    'probeCeilingCalls',
    'probeCeilingCny',
    'lossesReductionTarget',
    'lossesHalfTarget',
    'maxAnswerableLossShare',
    'mcnemarAlpha',
    'unparsedRateBound',
    'netGainAtLeast',
    'sotaReferenceAccuracy',
  ] as const) {
    if (value[field] !== READ_POLICY_SEEDED_GATE_CONFIG[field]) throw new RangeError(`config.${field} mismatch`);
  }
  for (const key of ['categoryTasks', 'categoryBaseCorrect', 'categoryStagedFinal', 'categoryPreviousFinal'] as const) {
    const table = value[key];
    if (table === null || typeof table !== 'object') throw new RangeError(`config.${key} must be an object`);
    for (const cat of ['1', '2', '3', '4', '5'] as const) {
      if ((table as Record<string, unknown>)[cat] !== READ_POLICY_SEEDED_GATE_CONFIG[key][cat]) {
        throw new RangeError(`config.${key}.${cat} mismatch`);
      }
    }
  }
  return { ...(value as unknown as ReadPolicySeededGateConfig) };
}

function validateProbeCost(raw: unknown): ReadPolicySeededProbeCost {
  if (raw === null || typeof raw !== 'object') throw new RangeError('probe must be an object');
  const value = raw as Record<string, unknown>;
  for (const field of ['calls', 'promptTokens', 'cachedTokens', 'completionTokens'] as const) {
    if (!isNonNegativeInteger(value[field])) throw new RangeError(`probe.${field} must be a non-negative integer`);
  }
  if (typeof value['usd'] !== 'number' || value['usd'] < 0 || typeof value['cny'] !== 'number' || value['cny'] < 0) {
    throw new RangeError('probe.usd and probe.cny must be non-negative numbers');
  }
  return {
    calls: value['calls'] as number,
    promptTokens: value['promptTokens'] as number,
    cachedTokens: value['cachedTokens'] as number,
    completionTokens: value['completionTokens'] as number,
    usd: value['usd'],
    cny: value['cny'],
  };
}

function validateRow(raw: unknown): ReadPolicySeededGateRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  const id = value['id'];
  if (typeof id !== 'string' || id === '') throw new RangeError('row.id must be a non-empty string');
  if (!isCategory(value['category'])) throw new RangeError(`row ${id} has no category 1..5`);
  const category = value['category'];
  if (typeof value['adversarial'] !== 'boolean' || value['adversarial'] !== (category === 5)) {
    throw new RangeError(`row ${id} adversarial must follow category 5`);
  }
  if (typeof value['baseCorrect'] !== 'boolean') throw new RangeError(`row ${id} has no baseCorrect flag`);
  if (!isOutcome(value['recordedOutcome'])) throw new RangeError(`row ${id} has no known recorded outcome`);
  if (!isOutcome(value['previousOutcome'])) throw new RangeError(`row ${id} has no known previous outcome`);
  if (!isOutcome(value['outcome'])) throw new RangeError(`row ${id} has no known outcome`);
  const check = value['checkLabel'];
  const rescue = value['rescueLabel'];
  if (check !== null && !isLabel(check)) throw new RangeError(`row ${id}.checkLabel is invalid`);
  if (rescue !== null && !isLabel(rescue)) throw new RangeError(`row ${id}.rescueLabel is invalid`);
  if (check === null) {
    if (
      rescue !== null ||
      value['outcome'] !== value['previousOutcome'] ||
      value['previousOutcome'] !== value['recordedOutcome']
    ) {
      throw new RangeError(`row ${id} keeps a label without a re-probed check or changes its previous outcome`);
    }
  }
  if (check !== null && value['recordedOutcome'] !== 'abstained') {
    throw new RangeError(`row ${id} is re-probed but its recorded outcome is not abstained`);
  }
  if (check === 'unsupported') {
    if (rescue === null) throw new RangeError(`row ${id} abstained without a rescue label`);
    const expected = rescue === 'supported' ? 'released' : 'abstained';
    if (value['outcome'] !== expected) throw new RangeError(`row ${id} outcome does not follow its rescue label`);
  } else if (check !== null) {
    if (rescue !== null) throw new RangeError(`row ${id} carries a rescue label after a non-abstaining check`);
    if (value['outcome'] !== 'outside') throw new RangeError(`row ${id} outcome must stay outside after a non-abstaining check`);
  }
  return {
    id,
    category,
    adversarial: value['adversarial'],
    baseCorrect: value['baseCorrect'],
    recordedOutcome: value['recordedOutcome'],
    previousOutcome: value['previousOutcome'],
    outcome: value['outcome'],
    checkLabel: check,
    rescueLabel: rescue,
  };
}

export function validateReadPolicySeededGateInput(input: ReadPolicySeededGateInput, expectedSha: string): void {
  if (input.schema !== READ_POLICY_SEEDED_GATE_SCHEMA) throw new RangeError(`schema must be ${READ_POLICY_SEEDED_GATE_SCHEMA}`);
  if (input.source.sha256 !== expectedSha || !SHA256.test(input.source.sha256)) {
    throw new RangeError('source.sha256 does not match the fixture bytes');
  }
  validateConfig(input.config);
  validateProbeCost(input.probe);
  requireStrings(input.reference, 'reference');
  requireStrings(input.notes, 'notes');
  if (!Array.isArray(input.sources) || input.sources.length === 0) throw new RangeError('sources must name at least one source record');
  for (const source of input.sources) {
    if (
      typeof source.record !== 'string' ||
      !SHA256.test(source.recordSha256) ||
      typeof source.previousFixture !== 'string' ||
      !SHA256.test(source.previousFixtureSha256) ||
      typeof source.headroomFixture !== 'string' ||
      !SHA256.test(source.headroomFixtureSha256) ||
      typeof source.probe !== 'string' ||
      !SHA256.test(source.probeSha256) ||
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
}

function finalCorrectOf(row: ReadPolicySeededGateRow, outcome: ReadPolicySeededGateOutcome): boolean {
  return outcome === 'abstained' ? row.adversarial : row.baseCorrect;
}

function categoryReadingsOf(
  input: ReadPolicySeededGateInput,
  unflaggedByCategory: Readonly<Record<string, number>>,
): readonly ReadPolicySeededCategoryReading[] {
  const config = input.config;
  return READ_POLICY_SEEDED_GATE_CATEGORIES.map((category) => {
    const key = String(category) as '1' | '2' | '3' | '4' | '5';
    const rows = input.rows.filter((row) => row.category === category);
    const baseCorrect = config.categoryBaseCorrect[key];
    const stagedCorrect = config.categoryStagedFinal[key];
    const previousCorrect = config.categoryPreviousFinal[key];
    const flaggedFinal = rows.filter((row) => finalCorrectOf(row, row.outcome)).length;
    const correct = unflaggedByCategory[key]! + flaggedFinal;
    const losses = rows.filter((row) => !row.adversarial && row.baseCorrect && row.outcome === 'abstained').length;
    const gains = rows.filter((row) => row.adversarial && !row.baseCorrect && row.outcome === 'abstained').length;
    const net = correct - baseCorrect;
    return {
      category,
      n: config.categoryTasks[key],
      baseCorrect,
      stagedCorrect,
      previousCorrect,
      correct,
      deltaVsBase: net,
      deltaVsStaged: correct - stagedCorrect,
      deltaVsPrevious: correct - previousCorrect,
      losses,
      gains,
      net,
      lossShareOfBaseCorrect: round4(losses / baseCorrect),
      netNonNegative: net >= 0,
    };
  });
}

function criteriaOf(
  input: ReadPolicySeededGateInput,
  readings: {
    finalCorrect: number;
    losses: number;
    unparsedRate: number;
    pairedVsBase: ReadPolicySeededPaired;
    pairedVsPrevious: ReadPolicySeededPaired;
    categories: readonly ReadPolicySeededCategoryReading[];
  },
): ReadPolicySeededCriteria {
  const config = input.config;
  return {
    probeCeilingRespected: input.probe.calls <= config.probeCeilingCalls && input.probe.cny <= config.probeCeilingCny,
    unparsedWithinBound: readings.unparsedRate <= config.unparsedRateBound,
    beatsStaged: readings.finalCorrect > config.stagedFinalCorrect,
    beatsPrevious: readings.finalCorrect > config.previousFinalCorrect,
    lossesReduced: readings.losses <= config.lossesReductionTarget,
    lossesHalved: readings.losses <= config.lossesHalfTarget,
    answerableHarmBounded: readings.categories
      .filter((entry) => entry.category !== 5)
      .every((entry) => entry.lossShareOfBaseCorrect <= config.maxAnswerableLossShare),
    perCategoryNetNonNegative: readings.categories.every((entry) => entry.netNonNegative),
    mcnemarSignificantVsBase: readings.pairedVsBase.mcnemarP < config.mcnemarAlpha,
    mcnemarSignificantVsPrevious: readings.pairedVsPrevious.mcnemarP < config.mcnemarAlpha,
    netGainAtLeastStaged: readings.finalCorrect - config.baseCorrect >= config.netGainAtLeast,
  };
}

function decisionOf(criteria: ReadPolicySeededCriteria): ReadPolicySeededGateDecision {
  const base = [
    criteria.probeCeilingRespected,
    criteria.unparsedWithinBound,
    criteria.beatsStaged,
    criteria.beatsPrevious,
    criteria.lossesReduced,
    criteria.answerableHarmBounded,
    criteria.mcnemarSignificantVsBase,
    criteria.mcnemarSignificantVsPrevious,
    criteria.netGainAtLeastStaged,
  ].every(Boolean);
  if (base) return criteria.perCategoryNetNonNegative ? 'promote' : 'precision-candidate';
  return 'hold';
}

function readingsOf(input: ReadPolicySeededGateInput): ReadPolicySeededGateReadings {
  const config = input.config;
  const rows = input.rows;
  const reprobed = rows.filter((row) => row.checkLabel !== null).length;
  const flaggedBaseCorrect = rows.filter((row) => row.baseCorrect).length;
  const unflaggedCorrect = config.baseCorrect - flaggedBaseCorrect;
  const unflaggedByCategory: Record<string, number> = {};
  for (const category of READ_POLICY_SEEDED_GATE_CATEGORIES) {
    const key = String(category);
    const flaggedBase = rows.filter((row) => row.category === category && row.baseCorrect).length;
    unflaggedByCategory[key] = config.categoryBaseCorrect[key as '1' | '2' | '3' | '4' | '5'] - flaggedBase;
  }
  const stagedFinal = unflaggedCorrect + rows.filter((row) => finalCorrectOf(row, row.recordedOutcome)).length;
  const previousFinal = unflaggedCorrect + rows.filter((row) => finalCorrectOf(row, row.previousOutcome)).length;
  const finalCorrect = unflaggedCorrect + rows.filter((row) => finalCorrectOf(row, row.outcome)).length;
  const losses = rows.filter((row) => !row.adversarial && row.baseCorrect && row.outcome === 'abstained').length;
  const gains = rows.filter((row) => row.adversarial && !row.baseCorrect && row.outcome === 'abstained').length;
  const previousLosses = rows.filter((row) => !row.adversarial && row.baseCorrect && row.previousOutcome === 'abstained').length;
  const previousGains = rows.filter((row) => row.adversarial && !row.baseCorrect && row.previousOutcome === 'abstained').length;
  const stagedLosses = rows.filter((row) => !row.adversarial && row.baseCorrect && row.recordedOutcome === 'abstained').length;
  const stagedGains = rows.filter((row) => row.adversarial && !row.baseCorrect && row.recordedOutcome === 'abstained').length;
  let bothCorrect = 0;
  let newOnly = 0;
  let previousOnly = 0;
  let bothWrong = 0;
  let newOnlyVsBase = 0;
  let baseOnlyVsNew = 0;
  for (const row of rows) {
    const previous = finalCorrectOf(row, row.previousOutcome);
    const next = finalCorrectOf(row, row.outcome);
    const base = row.baseCorrect;
    if (previous && next) bothCorrect += 1;
    else if (!previous && next) newOnly += 1;
    else if (previous && !next) previousOnly += 1;
    else bothWrong += 1;
    if (next && !base) newOnlyVsBase += 1;
    if (base && !next) baseOnlyVsNew += 1;
  }
  const labelRows = rows.filter((row) => row.checkLabel !== null);
  const labelCount = labelRows.length + labelRows.filter((row) => row.rescueLabel !== null).length;
  const unparsed =
    labelRows.filter((row) => row.checkLabel === 'unparsed').length +
    labelRows.filter((row) => row.rescueLabel === 'unparsed').length;
  const unparsedRate = labelCount === 0 ? 0 : round4(unparsed / labelCount);
  const categories = categoryReadingsOf(input, unflaggedByCategory);
  const unflaggedWrong = config.splitTasks - config.baseCorrect - unflaggedCorrect;
  const pairedVsPrevious: ReadPolicySeededPaired = {
    bothCorrect: bothCorrect + unflaggedCorrect,
    newOnly,
    previousOnly,
    bothWrong: bothWrong + unflaggedWrong,
    mcnemarP: exactMcNemarP(newOnly, previousOnly),
  };
  const bothCorrectVsBase =
    rows.filter((row) => row.baseCorrect && finalCorrectOf(row, row.outcome)).length + (config.baseCorrect - flaggedBaseCorrect);
  const pairedVsBase: ReadPolicySeededPaired = {
    bothCorrect: bothCorrectVsBase,
    newOnly: newOnlyVsBase,
    previousOnly: baseOnlyVsNew,
    bothWrong: config.splitTasks - bothCorrectVsBase - newOnlyVsBase - baseOnlyVsNew,
    mcnemarP: exactMcNemarP(newOnlyVsBase, baseOnlyVsNew),
  };
  const criteria = criteriaOf(input, { finalCorrect, losses, unparsedRate, pairedVsBase, pairedVsPrevious, categories });
  const failedCriteria = (Object.entries(criteria) as [string, boolean][]).filter(([, value]) => !value).map(([key]) => key);
  return {
    n: rows.length,
    reprobed,
    unresampled: rows.length - reprobed,
    baseCorrect: config.baseCorrect,
    stagedFinalCorrect: stagedFinal,
    previousFinalCorrect: previousFinal,
    finalCorrect,
    deltaVsBase: finalCorrect - config.baseCorrect,
    deltaVsBasePp: round4(((finalCorrect - config.baseCorrect) / config.splitTasks) * 100),
    deltaVsStaged: finalCorrect - config.stagedFinalCorrect,
    deltaVsStagedPp: round4(((finalCorrect - config.stagedFinalCorrect) / config.splitTasks) * 100),
    deltaVsPrevious: finalCorrect - config.previousFinalCorrect,
    deltaVsPreviousPp: round4(((finalCorrect - config.previousFinalCorrect) / config.splitTasks) * 100),
    losses,
    gains,
    previousLosses,
    previousGains,
    stagedLosses,
    stagedGains,
    pairedVsPrevious,
    pairedVsBase,
    unparsed,
    labelCount,
    unparsedRate,
    categories,
    probe: { ...input.probe },
    criteria,
    failedCriteria,
    decision: decisionOf(criteria),
    sotaGapPp: round4((config.sotaReferenceAccuracy - finalCorrect / config.splitTasks) * 100),
  };
}

function verdictsOf(input: ReadPolicySeededGateInput, readings: ReadPolicySeededGateReadings): ReadPolicySeededGateVerdicts {
  const config = input.config;
  const rows = input.rows;
  const recorded = (outcome: ReadPolicySeededGateOutcome): number => rows.filter((row) => row.recordedOutcome === outcome).length;
  const previous = (outcome: ReadPolicySeededGateOutcome): number => rows.filter((row) => row.previousOutcome === outcome).length;
  const categoriesSum = readings.categories.reduce(
    (sum, entry) => ({
      n: sum.n + entry.n,
      baseCorrect: sum.baseCorrect + entry.baseCorrect,
      stagedCorrect: sum.stagedCorrect + entry.stagedCorrect,
      previousCorrect: sum.previousCorrect + entry.previousCorrect,
      correct: sum.correct + entry.correct,
    }),
    { n: 0, baseCorrect: 0, stagedCorrect: 0, previousCorrect: 0, correct: 0 },
  );
  const checks = {
    rowsAlignWithPrevious:
      readings.n === config.flaggedTasks &&
      readings.reprobed === config.probeRows &&
      recorded('released') === 144 &&
      recorded('abstained') === 434 &&
      recorded('outside') === 89 &&
      previous('abstained') === 394 &&
      previous('released') === 180 &&
      previous('outside') === 93 &&
      rows.filter((row) => row.baseCorrect).length === config.flaggedBaseCorrect,
    reprobeMatchesAbstained: rows
      .filter((row) => row.checkLabel !== null)
      .every((row) => row.recordedOutcome === 'abstained'),
    previousRecomputes:
      readings.previousFinalCorrect === config.previousFinalCorrect &&
      readings.previousLosses === 60 &&
      readings.previousGains === 248,
    stagedRecomputes:
      readings.stagedFinalCorrect === config.stagedFinalCorrect &&
      readings.stagedLosses === 87 &&
      readings.stagedGains === 251,
    probeCeilingRespected: readings.criteria.probeCeilingRespected,
    unparsedWithinBound: readings.criteria.unparsedWithinBound,
    categoriesAlign:
      categoriesSum.n === config.splitTasks &&
      categoriesSum.baseCorrect === config.baseCorrect &&
      categoriesSum.stagedCorrect === config.stagedFinalCorrect &&
      categoriesSum.previousCorrect === config.previousFinalCorrect &&
      categoriesSum.correct === readings.finalCorrect,
    decisionMatchesCriteria: readings.decision === decisionOf(readings.criteria),
  };
  return { ...checks, replicationVerified: Object.values(checks).every((value) => value === true) };
}

export function buildReadPolicySeededGate(
  input: ReadPolicySeededGateInput,
  expectedSha: string,
): MemoryReadPolicySeededRecord {
  validateReadPolicySeededGateInput(input, expectedSha);
  const readings = readingsOf(input);
  return {
    schema: READ_POLICY_SEEDED_GATE_SCHEMA,
    metric: input.metric ?? READ_POLICY_SEEDED_GATE_METRIC,
    source: { ...input.source },
    config: validateConfig(input.config),
    sources: input.sources,
    probe: { ...input.probe },
    rows: input.rows,
    readings,
    verdicts: verdictsOf(input, readings),
    reference: input.reference,
    notes: input.notes,
    limitations: READ_POLICY_SEEDED_GATE_LIMITATIONS,
  };
}

export function checkReadPolicySeededGate(
  record: MemoryReadPolicySeededRecord,
  input: ReadPolicySeededGateInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildReadPolicySeededGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-read-policy-seeded: the record does not recompute from its inputs');
  }
}

export function readPolicySeededGateLines(record: MemoryReadPolicySeededRecord): string[] {
  const readings = record.readings;
  const categories = readings.categories
    .map(
      (entry) =>
        `c${String(entry.category)}:${String(entry.baseCorrect)}->${String(entry.correct)}(net ${String(entry.net)})`,
    )
    .join(' ');
  const lines = [
    `[memory-locomo-read-policy-seeded] n=${String(readings.n)} reprobed=${String(readings.reprobed)} base=${String(readings.baseCorrect)} staged=${String(readings.stagedFinalCorrect)} previous=${String(readings.previousFinalCorrect)} final=${String(readings.finalCorrect)} deltaVsBase=${readings.deltaVsBasePp.toFixed(4)} deltaVsStaged=${readings.deltaVsStagedPp.toFixed(4)} deltaVsPrevious=${readings.deltaVsPreviousPp.toFixed(4)}`,
    `[memory-locomo-read-policy-seeded] losses=${String(readings.losses)} (previous ${String(readings.previousLosses)}, staged ${String(readings.stagedLosses)}) gains=${String(readings.gains)} (previous ${String(readings.previousGains)}, staged ${String(readings.stagedGains)}) unparsed=${String(readings.unparsed)}/${String(readings.labelCount)}=${readings.unparsedRate.toFixed(4)}`,
    `[memory-locomo-read-policy-seeded] pairedVsPrevious both=${String(readings.pairedVsPrevious.bothCorrect)} newOnly=${String(readings.pairedVsPrevious.newOnly)} previousOnly=${String(readings.pairedVsPrevious.previousOnly)} bothWrong=${String(readings.pairedVsPrevious.bothWrong)} p=${String(readings.pairedVsPrevious.mcnemarP)} pairedVsBase p=${String(readings.pairedVsBase.mcnemarP)}`,
    `[memory-locomo-read-policy-seeded] categories ${categories}`,
    `[memory-locomo-read-policy-seeded] probe calls=${String(readings.probe.calls)} promptTokens=${String(readings.probe.promptTokens)} cachedTokens=${String(readings.probe.cachedTokens)} completionTokens=${String(readings.probe.completionTokens)} usd=${readings.probe.usd.toFixed(4)} cny=${readings.probe.cny.toFixed(4)}`,
    `[memory-locomo-read-policy-seeded] criteria ${Object.entries(readings.criteria).map(([key, value]) => `${key}=${String(value)}`).join(' ')} failed=${readings.failedCriteria.join(',') || 'none'} decision=${readings.decision} sotaGapPp=${readings.sotaGapPp.toFixed(4)}`,
  ];
  const verdicts = record.verdicts;
  lines.push(
    `[memory-locomo-read-policy-seeded] verdicts rowsAlignWithPrevious=${String(verdicts.rowsAlignWithPrevious)} reprobeMatchesAbstained=${String(verdicts.reprobeMatchesAbstained)} previousRecomputes=${String(verdicts.previousRecomputes)} stagedRecomputes=${String(verdicts.stagedRecomputes)} probeCeilingRespected=${String(verdicts.probeCeilingRespected)} unparsedWithinBound=${String(verdicts.unparsedWithinBound)} categoriesAlign=${String(verdicts.categoriesAlign)} decisionMatchesCriteria=${String(verdicts.decisionMatchesCriteria)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export function readPolicySeededProbeLines(record: ReadPolicySeededProbeRecord): string[] {
  const totals = record.totals;
  const verdicts = record.verdicts;
  return [
    `[memory-locomo-read-policy-seeded-probe] planned=${String(record.planned)} rows=${String(record.dispatchedRows)} items=${String(record.items.length)} stop=${record.stop} calls=${String(totals.calls)} cny=${totals.cny.toFixed(4)} usd=${totals.usd.toFixed(4)}`,
    `[memory-locomo-read-policy-seeded-probe] stages check=${String(totals.checkItems)} rescue=${String(totals.rescueItems)} labels supported=${String(totals.supported)} unsupported=${String(totals.unsupported)} unparsed=${String(totals.unparsed)} tokens prompt=${String(totals.promptTokens)} cached=${String(totals.cachedTokens)} completion=${String(totals.completionTokens)}`,
    `[memory-locomo-read-policy-seeded-probe] verdicts ceilingRespected=${String(verdicts.ceilingRespected)} planComplete=${String(verdicts.planComplete)} promptsHashed=${String(verdicts.promptsHashed)} labelsParsed=${String(verdicts.labelsParsed)}`,
  ];
}

export { sha256Hex as readPolicySeededSha256 };
export { selectSeededCheckEvidence, selectSeededRescueEvidence };
