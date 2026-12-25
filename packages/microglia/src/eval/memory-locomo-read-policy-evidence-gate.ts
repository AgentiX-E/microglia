/**
 * R422 — LoCoMo evidence-widened read policy: paid probe record and offline gate.
 *
 * ## What R421 pre-registered
 *
 * R421 showed that the two read stages see at most two turns (400 characters each) while the pack
 * holds tens of overlapping turns, and that the gold answer words of the 87 policy losses sit in
 * the wider selection for 17 rows that the stages never saw (7 through the check, 22 through the
 * rescue, 17 through either). It registered a 434-row probe (the R418 abstained rows) that widens
 * both selections to the top four turns, 300 characters each, keeping the product's prompt wording
 * and parser unchanged: check any speaker then rescue named speaker, at most 868 calls, ceiling
 * 900 calls / 3 CNY. A `precision-candidate` requires beating the staged 1,195, losses <= 77 and
 * every answerable category inside the 20% loss-share bound.
 *
 * ## What this module owns
 *
 * The wider selection is a pure function over the rendered pack, using the same stemmed overlap
 * ranking as `memory/premise-rescue` with registered limits. The probe record stores every reply,
 * its prompt digest, tokens, band and call count; totals and bands recompute from the items alone.
 * The offline gate joins the probe's labels for the 434 re-probed rows with the recorded outcomes of
 * the 233 other flagged rows, so the 667-row policy is priced on the same full split as R418:
 * base 1,031, staged 1,195, and an unflagged contribution of 786 that neither policy touches.
 *
 * ## What it is not
 *
 * The probe re-reads the 434 abstained rows and leaves the 233 staged releases and outside rows
 * untouched; it is a targeted precision probe, not a full re-dispatch of the 667 flagged rows. The
 * wider evidence is still drawn from the rendered pack, not the raw transcript, and the probe does
 * not change the prompt wording or the parser. Labels are one-word replies and an unparsed label
 * keeps the product semantics (a non-unsupported check releases the base answer; an unparsed
 * rescue keeps the abstention).
 */
import { createHash } from 'node:crypto';
import { addToBand, billOf, type BandedUsage, type RateBand, type TokenUsage } from './cost.js';
import { CNY_PER_USD } from './memory-lane-dispatch.js';
import { contentWords } from '../memory/polarity-read.js';
import { premiseRescueNamedSpeakers } from '../memory/premise-rescue.js';
import { stemToken } from '../protocol/index.js';
import { type LocomoPackTurn } from './memory-locomo-premise-gate.js';
import { exactMcNemarP } from './memory-locomo-read-policy-promotion-gate.js';

export const READ_POLICY_EVIDENCE_PROBE_SCHEMA = 'microglia.memory-locomo-read-policy-evidence-probe/1';
export const READ_POLICY_EVIDENCE_PROBE_METRIC = 'memory-locomo-read-policy@evidence-probe/1';
export const READ_POLICY_EVIDENCE_SCHEMA = 'microglia.memory-locomo-read-policy-evidence-gate/1';
export const READ_POLICY_EVIDENCE_METRIC = 'memory-locomo-read-policy@evidence-widened-probe/1';

export const READ_POLICY_EVIDENCE_CATEGORIES = [1, 2, 3, 4, 5] as const;
export type ReadPolicyEvidenceCategory = (typeof READ_POLICY_EVIDENCE_CATEGORIES)[number];
export const READ_POLICY_EVIDENCE_OUTCOMES = ['outside', 'released', 'abstained'] as const;
export type ReadPolicyEvidenceOutcome = (typeof READ_POLICY_EVIDENCE_OUTCOMES)[number];
export const READ_POLICY_EVIDENCE_LABELS = ['supported', 'unsupported', 'unparsed'] as const;
export type ReadPolicyEvidenceLabel = (typeof READ_POLICY_EVIDENCE_LABELS)[number];
export const READ_POLICY_EVIDENCE_STAGES = ['check', 'rescue'] as const;
export type ReadPolicyEvidenceStage = (typeof READ_POLICY_EVIDENCE_STAGES)[number];
export const READ_POLICY_EVIDENCE_DECISIONS = ['promote', 'precision-candidate', 'hold'] as const;
export type ReadPolicyEvidenceDecision = (typeof READ_POLICY_EVIDENCE_DECISIONS)[number];

export type ReadPolicyEvidenceLimits = {
  readonly checkTurns: number;
  readonly rescueTurns: number;
  readonly turnChars: number;
};

/** The wider evidence limits R421 registered for the probe. */
export const READ_POLICY_EVIDENCE_LIMITS: ReadPolicyEvidenceLimits = {
  checkTurns: 4,
  rescueTurns: 4,
  turnChars: 300,
};

export type ReadPolicyEvidenceProbeConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly readPolicy: 'premise-rescue';
  readonly probeRows: number;
  readonly checkTurns: number;
  readonly rescueTurns: number;
  readonly turnChars: number;
  readonly maxOutputTokens: number;
  readonly splitTasks: number;
  readonly baseCorrect: number;
  readonly stagedFinalCorrect: number;
};

export const READ_POLICY_EVIDENCE_PROBE_CONFIG: ReadPolicyEvidenceProbeConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  readPolicy: 'premise-rescue',
  probeRows: 434,
  checkTurns: 4,
  rescueTurns: 4,
  turnChars: 300,
  maxOutputTokens: 16,
  splitTasks: 1986,
  baseCorrect: 1031,
  stagedFinalCorrect: 1195,
};

export type ReadPolicyEvidenceConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly readPolicy: 'premise-rescue';
  readonly splitTasks: number;
  readonly baseCorrect: number;
  readonly stagedFinalCorrect: number;
  readonly flaggedTasks: number;
  readonly flaggedBaseCorrect: number;
  readonly probeRows: number;
  readonly checkTurns: number;
  readonly rescueTurns: number;
  readonly turnChars: number;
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
  readonly sotaReferenceAccuracy: number;
};

export const READ_POLICY_EVIDENCE_CONFIG: ReadPolicyEvidenceConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  readPolicy: 'premise-rescue',
  splitTasks: 1986,
  baseCorrect: 1031,
  stagedFinalCorrect: 1195,
  flaggedTasks: 667,
  flaggedBaseCorrect: 245,
  probeRows: 434,
  checkTurns: 4,
  rescueTurns: 4,
  turnChars: 300,
  probeCeilingCalls: 900,
  probeCeilingCny: 3,
  lossesReductionTarget: 77,
  lossesHalfTarget: 43,
  maxAnswerableLossShare: 0.2,
  mcnemarAlpha: 0.001,
  unparsedRateBound: 0.01,
  netGainAtLeast: 164,
  categoryTasks: { '1': 282, '2': 321, '3': 96, '4': 841, '5': 446 },
  categoryBaseCorrect: { '1': 116, '2': 195, '3': 29, '4': 647, '5': 44 },
  categoryStagedFinal: { '1': 97, '2': 183, '3': 24, '4': 596, '5': 295 },
  sotaReferenceAccuracy: 0.947,
};

export const READ_POLICY_EVIDENCE_LIMITATIONS: readonly string[] = [
  'the probe re-reads only the 434 R418 abstained rows and keeps the 233 staged released and outside rows unchanged; it is a targeted precision probe, not a fresh dispatch of the 667 flagged rows',
  'the wider evidence is drawn from the rendered pack, not the raw transcript, and the prompt wording, label parser and rescue decision are the product ones unchanged',
  'an unparsed check label keeps the product semantics (the base answer is released because only an explicit UNSUPPORTED abstains), and an unparsed rescue label keeps the abstention',
  'the wider selection is a stemmed-overlap heuristic that still omits turns beyond the fourth rank or the 300-character truncation, and category 5 rows carry no gold answer words to detect evidence for',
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

function isCategory(value: unknown): value is ReadPolicyEvidenceCategory {
  return typeof value === 'number' && [1, 2, 3, 4, 5].includes(value);
}

function isOutcome(value: unknown): value is ReadPolicyEvidenceOutcome {
  return value === 'outside' || value === 'released' || value === 'abstained';
}

function isLabel(value: unknown): value is ReadPolicyEvidenceLabel {
  return value === 'supported' || value === 'unsupported' || value === 'unparsed';
}

function isStage(value: unknown): value is ReadPolicyEvidenceStage {
  return value === 'check' || value === 'rescue';
}

function requireStrings(value: unknown, label: string): void {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${label} must be a list of strings`);
  }
}

function stemsOf(text: string): readonly string[] {
  return contentWords(text).map((word) => stemToken(word));
}

export type PolicyEvidenceOptions = {
  readonly namedOnly: boolean;
  readonly maxTurns: number;
  readonly maxTurnChars: number;
};

/**
 * Rank the pack's turns by shared stemmed question words, keep the named speaker's turns only when
 * asked, and truncate the top `maxTurns` to `maxTurnChars`. Ties keep document order, and turns
 * with no shared question word are never eligible. Participant name stems are removed from the
 * question terms so a name cannot rank a turn by itself.
 */
export function selectPolicyEvidence(
  turns: readonly LocomoPackTurn[],
  question: string,
  speakers: readonly string[],
  options: PolicyEvidenceOptions,
): readonly LocomoPackTurn[] {
  const named = premiseRescueNamedSpeakers(question, speakers);
  const namedLower = new Set(named.map((name) => name.toLowerCase()));
  const speakerStems = new Set(speakers.flatMap((name) => stemsOf(name)));
  const questionTerms = new Set([...new Set(stemsOf(question))].filter((term) => !speakerStems.has(term)));
  const scored = turns.map((turn, index) => {
    const turnTerms = new Set(stemsOf(turn.text));
    let overlap = 0;
    for (const term of questionTerms) if (turnTerms.has(term)) overlap += 1;
    return { turn, index, overlap, named: namedLower.has(turn.speaker.toLowerCase()) };
  });
  return scored
    .filter((entry) => entry.overlap > 0 && (!options.namedOnly || entry.named))
    .sort((left, right) => right.overlap - left.overlap || left.index - right.index)
    .slice(0, options.maxTurns)
    .map((entry) => ({
      speaker: entry.turn.speaker,
      text:
        entry.turn.text.length > options.maxTurnChars
          ? entry.turn.text.slice(0, options.maxTurnChars)
          : entry.turn.text,
    }));
}

/** The wider check evidence: the top four turns of any speaker, 300 characters each. */
export function selectWiderCheckEvidence(
  turns: readonly LocomoPackTurn[],
  question: string,
  speakers: readonly string[],
  limits: ReadPolicyEvidenceLimits = READ_POLICY_EVIDENCE_LIMITS,
): readonly LocomoPackTurn[] {
  return selectPolicyEvidence(turns, question, speakers, {
    namedOnly: false,
    maxTurns: limits.checkTurns,
    maxTurnChars: limits.turnChars,
  });
}

/** The wider rescue evidence: the top four turns spoken by the question's named participant. */
export function selectWiderRescueEvidence(
  turns: readonly LocomoPackTurn[],
  question: string,
  speakers: readonly string[],
  limits: ReadPolicyEvidenceLimits = READ_POLICY_EVIDENCE_LIMITS,
): readonly LocomoPackTurn[] {
  return selectPolicyEvidence(turns, question, speakers, {
    namedOnly: true,
    maxTurns: limits.rescueTurns,
    maxTurnChars: limits.turnChars,
  });
}

export type ReadPolicyEvidenceProbeUsage = {
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
};

export type ReadPolicyEvidenceProbeItem = {
  readonly id: string;
  readonly stage: ReadPolicyEvidenceStage;
  readonly promptSha256: string;
  readonly promptChars: number;
  readonly reply: string;
  readonly label: ReadPolicyEvidenceLabel;
  readonly usage: ReadPolicyEvidenceProbeUsage;
  readonly band: RateBand;
  readonly calls: number;
};

export type ReadPolicyEvidenceProbeTotals = {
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
export function readPolicyEvidenceProbeTotals(
  items: readonly ReadPolicyEvidenceProbeItem[],
  model: string = 'deepseek-flash',
): ReadPolicyEvidenceProbeTotals {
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

export type ReadPolicyEvidenceProbeSource = {
  readonly path: string;
  readonly sha256: string;
};

export type ReadPolicyEvidenceProbeRecord = {
  readonly schema: typeof READ_POLICY_EVIDENCE_PROBE_SCHEMA;
  readonly metric: typeof READ_POLICY_EVIDENCE_PROBE_METRIC;
  readonly config: ReadPolicyEvidenceProbeConfig;
  readonly model: string;
  readonly source: ReadPolicyEvidenceProbeSource;
  readonly parent: ReadPolicyEvidenceProbeSource & { readonly rows: number };
  readonly fixture: { readonly path: string; readonly sha256: string; readonly tasks: number };
  readonly ceiling: { readonly calls: number; readonly cny: number; readonly cnyPerUsd: number };
  readonly planned: number;
  readonly dispatchedRows: number;
  readonly stop: 'completed' | 'call-ceiling' | 'cost-ceiling';
  readonly items: readonly ReadPolicyEvidenceProbeItem[];
  readonly totals: ReadPolicyEvidenceProbeTotals;
  readonly verdicts: {
    readonly ceilingRespected: boolean;
    readonly planComplete: boolean;
    readonly promptsHashed: boolean;
    readonly labelsParsed: boolean;
  };
};

export type ReadPolicyEvidenceProbeParts = {
  readonly config: ReadPolicyEvidenceProbeConfig;
  readonly model: string;
  readonly source: ReadPolicyEvidenceProbeSource;
  readonly parent: ReadPolicyEvidenceProbeSource & { readonly rows: number };
  readonly fixture: { readonly path: string; readonly sha256: string; readonly tasks: number };
  readonly ceiling: { readonly calls: number; readonly cny: number };
  readonly planned: number;
  readonly stop: ReadPolicyEvidenceProbeRecord['stop'];
  readonly items: readonly ReadPolicyEvidenceProbeItem[];
};

function validateProbeConfig(raw: unknown): ReadPolicyEvidenceProbeConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('probe config must be an object');
  const value = raw as Record<string, unknown>;
  if (value['lane'] !== READ_POLICY_EVIDENCE_PROBE_CONFIG.lane) throw new RangeError('probe config lane mismatch');
  if (typeof value['arm'] !== 'string' || value['arm'] === '') throw new RangeError('probe config arm must be non-empty');
  if (value['readPolicy'] !== READ_POLICY_EVIDENCE_PROBE_CONFIG.readPolicy) throw new RangeError('probe config readPolicy mismatch');
  for (const field of ['probeRows', 'checkTurns', 'rescueTurns', 'turnChars', 'maxOutputTokens', 'splitTasks', 'baseCorrect', 'stagedFinalCorrect'] as const) {
    if (value[field] !== READ_POLICY_EVIDENCE_PROBE_CONFIG[field]) throw new RangeError(`probe config.${field} mismatch`);
  }
  return { ...(value as unknown as ReadPolicyEvidenceProbeConfig) };
}

/** Assemble a raw evidence probe record; totals, ceilings and plan completeness derive from items. */
export function buildReadPolicyEvidenceProbeRecord(parts: ReadPolicyEvidenceProbeParts): ReadPolicyEvidenceProbeRecord {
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
  const labels = new Map<string, ReadPolicyEvidenceLabel>();
  for (const item of parts.items) if (item.stage === 'check') labels.set(item.id, item.label);
  for (const item of parts.items) {
    if (item.stage === 'rescue' && labels.get(item.id) !== 'unsupported') {
      throw new RangeError(`rescue item ${item.id} follows a check that did not abstain`);
    }
    if (item.stage === 'check' && item.label === 'unsupported' && parts.stop === 'completed' && !rescueIds.has(item.id)) {
      throw new RangeError(`check item ${item.id} abstained without a rescue item`);
    }
  }
  const totals = readPolicyEvidenceProbeTotals(parts.items, parts.model);
  const checks = {
    ceilingRespected: totals.calls <= parts.ceiling.calls && totals.cny <= parts.ceiling.cny,
    planComplete: parts.stop === 'completed' && checkIds.size === parts.planned,
    promptsHashed: parts.items.every((item) => SHA256.test(item.promptSha256) && item.promptChars > 0),
    labelsParsed: totals.unparsed === 0,
  };
  return {
    schema: READ_POLICY_EVIDENCE_PROBE_SCHEMA,
    metric: READ_POLICY_EVIDENCE_PROBE_METRIC,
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

export type ReadPolicyEvidenceRow = {
  readonly id: string;
  readonly category: ReadPolicyEvidenceCategory;
  readonly adversarial: boolean;
  readonly baseCorrect: boolean;
  readonly recordedOutcome: ReadPolicyEvidenceOutcome;
  readonly outcome: ReadPolicyEvidenceOutcome;
  readonly checkLabel: ReadPolicyEvidenceLabel | null;
  readonly rescueLabel: ReadPolicyEvidenceLabel | null;
};

export type ReadPolicyEvidenceSource = {
  readonly record: string;
  readonly recordSha256: string;
  readonly headroomFixture: string;
  readonly headroomFixtureSha256: string;
  readonly probe: string;
  readonly probeSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type ReadPolicyEvidenceProbeCost = {
  readonly calls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly usd: number;
  readonly cny: number;
};

export type ReadPolicyEvidenceInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ReadPolicyEvidenceConfig;
  readonly sources: readonly ReadPolicyEvidenceSource[];
  readonly probe: ReadPolicyEvidenceProbeCost;
  readonly rows: readonly ReadPolicyEvidenceRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type ReadPolicyEvidencePaired = {
  readonly bothCorrect: number;
  readonly newOnly: number;
  readonly stagedOnly: number;
  readonly bothWrong: number;
  readonly mcnemarP: number;
};

export type ReadPolicyEvidenceCategoryReading = {
  readonly category: ReadPolicyEvidenceCategory;
  readonly n: number;
  readonly baseCorrect: number;
  readonly stagedCorrect: number;
  readonly correct: number;
  readonly deltaVsBase: number;
  readonly deltaVsStaged: number;
  readonly losses: number;
  readonly gains: number;
  readonly net: number;
  readonly lossShareOfBaseCorrect: number;
  readonly netNonNegative: boolean;
};

export type ReadPolicyEvidenceCriteria = {
  readonly probeCeilingRespected: boolean;
  readonly unparsedWithinBound: boolean;
  readonly beatsStaged: boolean;
  readonly lossesReduced: boolean;
  readonly lossesHalved: boolean;
  readonly answerableHarmBounded: boolean;
  readonly perCategoryNetNonNegative: boolean;
  readonly mcnemarSignificantVsBase: boolean;
  readonly netGainAtLeastStaged: boolean;
};

export type ReadPolicyEvidenceReadings = {
  readonly n: number;
  readonly reprobed: number;
  readonly unresampled: number;
  readonly baseCorrect: number;
  readonly stagedFinalCorrect: number;
  readonly finalCorrect: number;
  readonly deltaVsBase: number;
  readonly deltaVsBasePp: number;
  readonly deltaVsStaged: number;
  readonly deltaVsStagedPp: number;
  readonly losses: number;
  readonly gains: number;
  readonly stagedLosses: number;
  readonly stagedGains: number;
  readonly pairedVsStaged: ReadPolicyEvidencePaired;
  readonly pairedVsBase: ReadPolicyEvidencePaired;
  readonly unparsed: number;
  readonly labelCount: number;
  readonly unparsedRate: number;
  readonly categories: readonly ReadPolicyEvidenceCategoryReading[];
  readonly probe: ReadPolicyEvidenceProbeCost;
  readonly criteria: ReadPolicyEvidenceCriteria;
  readonly failedCriteria: readonly string[];
  readonly decision: ReadPolicyEvidenceDecision;
  readonly sotaGapPp: number;
};

export type ReadPolicyEvidenceVerdicts = {
  readonly rowsAlignWithStaged: boolean;
  readonly reprobeMatchesAbstained: boolean;
  readonly stagedRecomputes: boolean;
  readonly probeCeilingRespected: boolean;
  readonly unparsedWithinBound: boolean;
  readonly categoriesAlign: boolean;
  readonly decisionMatchesCriteria: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryReadPolicyEvidenceRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ReadPolicyEvidenceConfig;
  readonly sources: readonly ReadPolicyEvidenceSource[];
  readonly probe: ReadPolicyEvidenceProbeCost;
  readonly rows: readonly ReadPolicyEvidenceRow[];
  readonly readings: ReadPolicyEvidenceReadings;
  readonly verdicts: ReadPolicyEvidenceVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function validateConfig(raw: unknown): ReadPolicyEvidenceConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (value['lane'] !== READ_POLICY_EVIDENCE_CONFIG.lane) throw new RangeError(`config.lane must be ${READ_POLICY_EVIDENCE_CONFIG.lane}`);
  if (typeof value['arm'] !== 'string' || value['arm'] === '') throw new RangeError('config.arm must be non-empty');
  if (value['readPolicy'] !== READ_POLICY_EVIDENCE_CONFIG.readPolicy) throw new RangeError('config.readPolicy mismatch');
  for (const field of [
    'splitTasks',
    'baseCorrect',
    'stagedFinalCorrect',
    'flaggedTasks',
    'flaggedBaseCorrect',
    'probeRows',
    'checkTurns',
    'rescueTurns',
    'turnChars',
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
    if (value[field] !== READ_POLICY_EVIDENCE_CONFIG[field]) throw new RangeError(`config.${field} mismatch`);
  }
  for (const key of ['categoryTasks', 'categoryBaseCorrect', 'categoryStagedFinal'] as const) {
    const table = value[key];
    if (table === null || typeof table !== 'object') throw new RangeError(`config.${key} must be an object`);
    for (const cat of ['1', '2', '3', '4', '5'] as const) {
      if ((table as Record<string, unknown>)[cat] !== READ_POLICY_EVIDENCE_CONFIG[key][cat]) {
        throw new RangeError(`config.${key}.${cat} mismatch`);
      }
    }
  }
  return { ...(value as unknown as ReadPolicyEvidenceConfig) };
}

function validateProbeCost(raw: unknown): ReadPolicyEvidenceProbeCost {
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

function validateRow(raw: unknown): ReadPolicyEvidenceRow {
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
  if (!isOutcome(value['outcome'])) throw new RangeError(`row ${id} has no known outcome`);
  const check = value['checkLabel'];
  const rescue = value['rescueLabel'];
  if (check !== null && !isLabel(check)) throw new RangeError(`row ${id}.checkLabel is invalid`);
  if (rescue !== null && !isLabel(rescue)) throw new RangeError(`row ${id}.rescueLabel is invalid`);
  if (check === null) {
    if (rescue !== null || value['outcome'] !== value['recordedOutcome']) {
      throw new RangeError(`row ${id} keeps a label without a re-probed check or changes its recorded outcome`);
    }
  } else if (check === 'unsupported') {
    if (rescue === null) throw new RangeError(`row ${id} abstained without a rescue label`);
    const expected = rescue === 'supported' ? 'released' : 'abstained';
    if (value['outcome'] !== expected) throw new RangeError(`row ${id} outcome does not follow its rescue label`);
  } else {
    if (rescue !== null) throw new RangeError(`row ${id} carries a rescue label after a non-abstaining check`);
    if (value['outcome'] !== 'outside') throw new RangeError(`row ${id} outcome must stay outside after a non-abstaining check`);
  }
  return {
    id,
    category,
    adversarial: value['adversarial'],
    baseCorrect: value['baseCorrect'],
    recordedOutcome: value['recordedOutcome'],
    outcome: value['outcome'],
    checkLabel: check,
    rescueLabel: rescue,
  };
}

export function validateReadPolicyEvidenceInput(input: ReadPolicyEvidenceInput, expectedSha: string): void {
  if (input.schema !== READ_POLICY_EVIDENCE_SCHEMA) throw new RangeError(`schema must be ${READ_POLICY_EVIDENCE_SCHEMA}`);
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

function finalCorrectOf(row: ReadPolicyEvidenceRow, outcome: ReadPolicyEvidenceOutcome): boolean {
  return outcome === 'abstained' ? row.adversarial : row.baseCorrect;
}

function categoryReadingsOf(input: ReadPolicyEvidenceInput, unflaggedByCategory: Readonly<Record<string, number>>): readonly ReadPolicyEvidenceCategoryReading[] {
  const config = input.config;
  return READ_POLICY_EVIDENCE_CATEGORIES.map((category) => {
    const key = String(category) as '1' | '2' | '3' | '4' | '5';
    const rows = input.rows.filter((row) => row.category === category);
    const baseCorrect = config.categoryBaseCorrect[key];
    const stagedCorrect = config.categoryStagedFinal[key];
    const flaggedFinal = rows.filter((row) => finalCorrectOf(row, row.outcome)).length;
    const correct = unflaggedByCategory[key]! + flaggedFinal;
    const losses = rows.filter((row) => !row.adversarial && row.baseCorrect && row.outcome === 'abstained').length;
    const gains = rows.filter((row) => row.adversarial && !row.baseCorrect && row.outcome === 'abstained').length;
    const net = correct - baseCorrect;
    const lossShare = round4(losses / baseCorrect);
    return {
      category,
      n: config.categoryTasks[key],
      baseCorrect,
      stagedCorrect,
      correct,
      deltaVsBase: net,
      deltaVsStaged: correct - stagedCorrect,
      losses,
      gains,
      net,
      lossShareOfBaseCorrect: lossShare,
      netNonNegative: net >= 0,
    };
  });
}

function criteriaOf(input: ReadPolicyEvidenceInput, readings: {
  finalCorrect: number;
  losses: number;
  unparsedRate: number;
  pairedVsBase: ReadPolicyEvidencePaired;
  categories: readonly ReadPolicyEvidenceCategoryReading[];
}): ReadPolicyEvidenceCriteria {
  const config = input.config;
  return {
    probeCeilingRespected: input.probe.calls <= config.probeCeilingCalls && input.probe.cny <= config.probeCeilingCny,
    unparsedWithinBound: readings.unparsedRate <= config.unparsedRateBound,
    beatsStaged: readings.finalCorrect > config.stagedFinalCorrect,
    lossesReduced: readings.losses <= config.lossesReductionTarget,
    lossesHalved: readings.losses <= config.lossesHalfTarget,
    answerableHarmBounded: readings.categories
      .filter((entry) => entry.category !== 5)
      .every((entry) => entry.lossShareOfBaseCorrect <= config.maxAnswerableLossShare),
    perCategoryNetNonNegative: readings.categories.every((entry) => entry.netNonNegative),
    mcnemarSignificantVsBase: readings.pairedVsBase.mcnemarP < config.mcnemarAlpha,
    netGainAtLeastStaged: readings.finalCorrect - config.baseCorrect >= config.netGainAtLeast,
  };
}

function decisionOf(criteria: ReadPolicyEvidenceCriteria): ReadPolicyEvidenceDecision {
  const base = [
    criteria.probeCeilingRespected,
    criteria.unparsedWithinBound,
    criteria.beatsStaged,
    criteria.lossesReduced,
    criteria.answerableHarmBounded,
    criteria.mcnemarSignificantVsBase,
    criteria.netGainAtLeastStaged,
  ].every(Boolean);
  if (base) return criteria.perCategoryNetNonNegative ? 'promote' : 'precision-candidate';
  return 'hold';
}

function readingsOf(input: ReadPolicyEvidenceInput): ReadPolicyEvidenceReadings {
  const config = input.config;
  const rows = input.rows;
  const reprobed = rows.filter((row) => row.checkLabel !== null).length;
  const flaggedBaseCorrect = rows.filter((row) => row.baseCorrect).length;
  const unflaggedCorrect = config.baseCorrect - flaggedBaseCorrect;
  const unflaggedByCategory: Record<string, number> = {};
  for (const category of READ_POLICY_EVIDENCE_CATEGORIES) {
    const key = String(category);
    const flaggedBase = rows.filter((row) => row.category === category && row.baseCorrect).length;
    unflaggedByCategory[key] = config.categoryBaseCorrect[key as '1' | '2' | '3' | '4' | '5'] - flaggedBase;
  }
  const stagedFinal = unflaggedCorrect + rows.filter((row) => finalCorrectOf(row, row.recordedOutcome)).length;
  const finalCorrect = unflaggedCorrect + rows.filter((row) => finalCorrectOf(row, row.outcome)).length;
  const losses = rows.filter((row) => !row.adversarial && row.baseCorrect && row.outcome === 'abstained').length;
  const gains = rows.filter((row) => row.adversarial && !row.baseCorrect && row.outcome === 'abstained').length;
  const stagedLosses = rows.filter((row) => !row.adversarial && row.baseCorrect && row.recordedOutcome === 'abstained').length;
  const stagedGains = rows.filter((row) => row.adversarial && !row.baseCorrect && row.recordedOutcome === 'abstained').length;
  let bothCorrect = 0;
  let newOnly = 0;
  let stagedOnly = 0;
  let bothWrong = 0;
  let newOnlyVsBase = 0;
  let baseOnlyVsNew = 0;
  for (const row of rows) {
    const staged = finalCorrectOf(row, row.recordedOutcome);
    const next = finalCorrectOf(row, row.outcome);
    const base = row.baseCorrect;
    if (staged && next) bothCorrect += 1;
    else if (!staged && next) newOnly += 1;
    else if (staged && !next) stagedOnly += 1;
    else bothWrong += 1;
    if (next && !base) newOnlyVsBase += 1;
    if (base && !next) baseOnlyVsNew += 1;
  }
  const labelRows = rows.filter((row) => row.checkLabel !== null);
  const labelCount =
    labelRows.length + labelRows.filter((row) => row.rescueLabel !== null).length;
  const unparsed =
    labelRows.filter((row) => row.checkLabel === 'unparsed').length +
    labelRows.filter((row) => row.rescueLabel === 'unparsed').length;
  const unparsedRate = labelCount === 0 ? 0 : round4(unparsed / labelCount);
  const categories = categoryReadingsOf(input, unflaggedByCategory);
  const unflaggedWrong = config.splitTasks - config.baseCorrect - unflaggedCorrect;
  const pairedVsStaged: ReadPolicyEvidencePaired = {
    bothCorrect: bothCorrect + unflaggedCorrect,
    newOnly,
    stagedOnly,
    bothWrong: bothWrong + unflaggedWrong,
    mcnemarP: exactMcNemarP(newOnly, stagedOnly),
  };
  const bothCorrectVsBase =
    rows.filter((row) => row.baseCorrect && finalCorrectOf(row, row.outcome)).length + (config.baseCorrect - flaggedBaseCorrect);
  const pairedVsBase: ReadPolicyEvidencePaired = {
    bothCorrect: bothCorrectVsBase,
    newOnly: newOnlyVsBase,
    stagedOnly: baseOnlyVsNew,
    bothWrong: config.splitTasks - bothCorrectVsBase - newOnlyVsBase - baseOnlyVsNew,
    mcnemarP: exactMcNemarP(newOnlyVsBase, baseOnlyVsNew),
  };
  const criteria = criteriaOf(input, { finalCorrect, losses, unparsedRate, pairedVsBase, categories });
  const failedCriteria = (Object.entries(criteria) as [string, boolean][]).filter(([, value]) => !value).map(([key]) => key);
  return {
    n: rows.length,
    reprobed,
    unresampled: rows.length - reprobed,
    baseCorrect: config.baseCorrect,
    stagedFinalCorrect: stagedFinal,
    finalCorrect,
    deltaVsBase: finalCorrect - config.baseCorrect,
    deltaVsBasePp: round4(((finalCorrect - config.baseCorrect) / config.splitTasks) * 100),
    deltaVsStaged: finalCorrect - config.stagedFinalCorrect,
    deltaVsStagedPp: round4(((finalCorrect - config.stagedFinalCorrect) / config.splitTasks) * 100),
    losses,
    gains,
    stagedLosses,
    stagedGains,
    pairedVsStaged,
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

function verdictsOf(input: ReadPolicyEvidenceInput, readings: ReadPolicyEvidenceReadings): ReadPolicyEvidenceVerdicts {
  const config = input.config;
  const rows = input.rows;
  const recorded = (outcome: ReadPolicyEvidenceOutcome): number => rows.filter((row) => row.recordedOutcome === outcome).length;
  const categoriesSum = readings.categories.reduce(
    (sum, entry) => ({
      n: sum.n + entry.n,
      baseCorrect: sum.baseCorrect + entry.baseCorrect,
      stagedCorrect: sum.stagedCorrect + entry.stagedCorrect,
      correct: sum.correct + entry.correct,
    }),
    { n: 0, baseCorrect: 0, stagedCorrect: 0, correct: 0 },
  );
  const checks = {
    rowsAlignWithStaged:
      readings.n === config.flaggedTasks &&
      readings.reprobed === config.probeRows &&
      recorded('released') === 144 &&
      recorded('abstained') === 434 &&
      recorded('outside') === 89 &&
      rows.filter((row) => row.baseCorrect).length === config.flaggedBaseCorrect,
    reprobeMatchesAbstained: rows
      .filter((row) => row.checkLabel !== null)
      .every((row) => row.recordedOutcome === 'abstained'),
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
      categoriesSum.correct === readings.finalCorrect,
    decisionMatchesCriteria: readings.decision === decisionOf(readings.criteria),
  };
  return { ...checks, replicationVerified: Object.values(checks).every((value) => value === true) };
}

export function buildReadPolicyEvidenceGate(
  input: ReadPolicyEvidenceInput,
  expectedSha: string,
): MemoryReadPolicyEvidenceRecord {
  validateReadPolicyEvidenceInput(input, expectedSha);
  const readings = readingsOf(input);
  return {
    schema: READ_POLICY_EVIDENCE_SCHEMA,
    metric: input.metric ?? READ_POLICY_EVIDENCE_METRIC,
    source: { ...input.source },
    config: validateConfig(input.config),
    sources: input.sources,
    probe: { ...input.probe },
    rows: input.rows,
    readings,
    verdicts: verdictsOf(input, readings),
    reference: input.reference,
    notes: input.notes,
    limitations: READ_POLICY_EVIDENCE_LIMITATIONS,
  };
}

export function checkReadPolicyEvidenceGate(
  record: MemoryReadPolicyEvidenceRecord,
  input: ReadPolicyEvidenceInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildReadPolicyEvidenceGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-read-policy-evidence: the record does not recompute from its inputs');
  }
}

export function readPolicyEvidenceGateLines(record: MemoryReadPolicyEvidenceRecord): string[] {
  const readings = record.readings;
  const categories = readings.categories
    .map((entry) => `c${String(entry.category)}:${String(entry.baseCorrect)}->${String(entry.correct)}(net ${String(entry.net)})`)
    .join(' ');
  const lines = [
    `[memory-locomo-read-policy-evidence] n=${String(readings.n)} reprobed=${String(readings.reprobed)} base=${String(readings.baseCorrect)} staged=${String(readings.stagedFinalCorrect)} final=${String(readings.finalCorrect)} deltaVsBase=${readings.deltaVsBasePp.toFixed(4)} deltaVsStaged=${readings.deltaVsStagedPp.toFixed(4)}`,
    `[memory-locomo-read-policy-evidence] losses=${String(readings.losses)} (staged ${String(readings.stagedLosses)}) gains=${String(readings.gains)} (staged ${String(readings.stagedGains)}) unparsed=${String(readings.unparsed)}/${String(readings.labelCount)}=${readings.unparsedRate.toFixed(4)}`,
    `[memory-locomo-read-policy-evidence] pairedVsStaged both=${String(readings.pairedVsStaged.bothCorrect)} newOnly=${String(readings.pairedVsStaged.newOnly)} stagedOnly=${String(readings.pairedVsStaged.stagedOnly)} bothWrong=${String(readings.pairedVsStaged.bothWrong)} p=${String(readings.pairedVsStaged.mcnemarP)} pairedVsBase p=${String(readings.pairedVsBase.mcnemarP)}`,
    `[memory-locomo-read-policy-evidence] categories ${categories}`,
    `[memory-locomo-read-policy-evidence] probe calls=${String(readings.probe.calls)} promptTokens=${String(readings.probe.promptTokens)} cachedTokens=${String(readings.probe.cachedTokens)} completionTokens=${String(readings.probe.completionTokens)} usd=${readings.probe.usd.toFixed(4)} cny=${readings.probe.cny.toFixed(4)}`,
    `[memory-locomo-read-policy-evidence] criteria ${Object.entries(readings.criteria).map(([key, value]) => `${key}=${String(value)}`).join(' ')} failed=${readings.failedCriteria.join(',') || 'none'} decision=${readings.decision} sotaGapPp=${readings.sotaGapPp.toFixed(4)}`,
  ];
  const verdicts = record.verdicts;
  lines.push(
    `[memory-locomo-read-policy-evidence] verdicts rowsAlignWithStaged=${String(verdicts.rowsAlignWithStaged)} reprobeMatchesAbstained=${String(verdicts.reprobeMatchesAbstained)} stagedRecomputes=${String(verdicts.stagedRecomputes)} probeCeilingRespected=${String(verdicts.probeCeilingRespected)} unparsedWithinBound=${String(verdicts.unparsedWithinBound)} categoriesAlign=${String(verdicts.categoriesAlign)} decisionMatchesCriteria=${String(verdicts.decisionMatchesCriteria)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export function readPolicyEvidenceProbeLines(record: ReadPolicyEvidenceProbeRecord): string[] {
  const totals = record.totals;
  const verdicts = record.verdicts;
  return [
    `[memory-locomo-read-policy-evidence-probe] planned=${String(record.planned)} rows=${String(record.dispatchedRows)} items=${String(record.items.length)} stop=${record.stop} calls=${String(totals.calls)} cny=${totals.cny.toFixed(4)} usd=${totals.usd.toFixed(4)}`,
    `[memory-locomo-read-policy-evidence-probe] stages check=${String(totals.checkItems)} rescue=${String(totals.rescueItems)} labels supported=${String(totals.supported)} unsupported=${String(totals.unsupported)} unparsed=${String(totals.unparsed)} tokens prompt=${String(totals.promptTokens)} cached=${String(totals.cachedTokens)} completion=${String(totals.completionTokens)}`,
    `[memory-locomo-read-policy-evidence-probe] verdicts ceilingRespected=${String(verdicts.ceilingRespected)} planComplete=${String(verdicts.planComplete)} promptsHashed=${String(verdicts.promptsHashed)} labelsParsed=${String(verdicts.labelsParsed)}`,
  ];
}

export { sha256Hex as readPolicyEvidenceSha256 };
