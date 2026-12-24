/**
 * R401 — LoCoMo adversarial premise check: does one cheap read-side model call separate a false
 * premise from an answerable question on the rows a deterministic rule already flags?
 *
 * ## What R399 left open
 *
 * R399 measured three deterministic features on the 1,986 recorded R392 window-arm items and found
 * one with signal: the attribution flip — the question names one participant and the turn with the
 * highest question overlap is spoken by the other one. Firing on all 667 flagged rows (306
 * adversarial and 361 answerable) priced at +58 correct answers (+2.92pp), because 361 answerable
 * rows were flagged alongside the 306 adversarial ones. The adversarial stratum still carries the
 * largest headroom in the corpus (446 questions at 0.1121), so the next question is whether a single
 * cheap model call, given the same memory turns the arm rendered, can check the premise more
 * precisely than the deterministic flip.
 *
 * This module holds the whole probe as pure, testable parts: evidence selection, the prompt, the
 * label parser, the raw probe record and the gate that prices the check as an abstain rule against
 * the recorded R392 replies. Only the CLI performs network calls.
 *
 * ## What is measured
 *
 * The check runs on the 667 attribution-flagged rows, not on the full split: it is a gate on a
 * rule's firing set, and paying for 1,986 prompts would measure a different mechanism. Each call
 * receives the question and at most two rendered turns ranked by shared question stems. The model
 * answers `SUPPORTED` or `UNSUPPORTED`; the gate treats `UNSUPPORTED` as an abstain decision and
 * prices it against the recorded replies exactly as R399 priced its rules: an adversarial row that
 * was wrong gains, an answerable row that was right loses. Every derived field recomputes from the
 * committed fixture bytes; the raw probe record is bound by digest.
 *
 * ## What it is not
 *
 * The delta is a counterfactual over the R392 replies: replacing a flagged reply with the abstain
 * phrase is assumed to score one on an adversarial row and zero on an answerable one. The check
 * reads up to three turns of the rendered pack, not the whole pack, so a false premise whose
 * evidence sits in a lower-ranked turn can be misread as unsupported. The model is asked a binary
 * question; no claim is made that its label is a calibrated probability, and no claim is made that
 * the check is the cheapest possible one.
 */
import { createHash } from 'node:crypto';
import { addToBand, billOf, type BandedUsage, type RateBand, type TokenUsage } from './cost.js';
import { CNY_PER_USD, worstCaseCallCny } from './memory-lane-dispatch.js';
import { contentWords } from '../memory/index.js';
import { stemToken } from '../protocol/index.js';
import {
  locomoPackTurns,
  type LocomoPackTurn,
  type PremiseLocomoCategory,
} from './memory-locomo-premise-gate.js';

export const PREMISE_CHECK_SCHEMA = 'microglia.memory-locomo-premise-check/1';
export const PREMISE_CHECK_PROBE_SCHEMA = 'microglia.memory-locomo-premise-probe/1';
export const PREMISE_CHECK_METRIC = 'memory-locomo-premise-check@read-policy/1';

export type PremiseCheckConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly evidenceTurns: number;
  readonly maxTurnChars: number;
  readonly maxOutputTokens: number;
  readonly splitTasks: number;
  readonly splitCorrect: number;
  readonly flaggedTasks: number;
};

export const PREMISE_CHECK_CONFIG: PremiseCheckConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  evidenceTurns: 2,
  maxTurnChars: 400,
  maxOutputTokens: 16,
  splitTasks: 1986,
  splitCorrect: 1047,
  flaggedTasks: 667,
};

export type PremiseCheckLabel = 'supported' | 'unsupported' | 'unparsed';

export const PREMISE_CHECK_LABELS: readonly PremiseCheckLabel[] = [
  'supported',
  'unsupported',
  'unparsed',
];

export const PREMISE_CHECK_LIMITATIONS: readonly string[] = [
  'the abstain deltas are counterfactuals over the R392 recorded replies and correctness, not a paid dispatch of an abstain arm; an accepted abstain reply is assumed to score one on an adversarial row and zero on an answerable row',
  'the check reads at most two rendered turns ranked by shared question stems; evidence that sits in another turn or is split across turns is outside what the check saw, and the probe does not measure a full-pack check',
  'the check runs only on the 667 rows the R399 attribution rule flags, so the readings describe a gate on that firing set and not the full 1,986-question split',
  'the label is a one-word reply parsed by a fixed pattern; a refusal, a hedge or a truncated completion is recorded as unparsed and treated as no change rather than as an abstain',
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

function isCategory(value: unknown): value is PremiseLocomoCategory {
  return typeof value === 'number' && [1, 2, 3, 4, 5].includes(value);
}

function isLabel(value: unknown): value is PremiseCheckLabel {
  return typeof value === 'string' && (PREMISE_CHECK_LABELS as readonly string[]).includes(value);
}

function requireStrings(value: unknown, label: string): void {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${label} must be a list of strings`);
  }
}

function validateConfig(raw: unknown): PremiseCheckConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (value['lane'] !== PREMISE_CHECK_CONFIG.lane) {
    throw new RangeError(`config.lane must be ${PREMISE_CHECK_CONFIG.lane}`);
  }
  if (typeof value['arm'] !== 'string' || value['arm'] === '') {
    throw new RangeError('config.arm must be a non-empty string');
  }
  if (
    value['evidenceTurns'] !== PREMISE_CHECK_CONFIG.evidenceTurns ||
    value['maxTurnChars'] !== PREMISE_CHECK_CONFIG.maxTurnChars ||
    value['maxOutputTokens'] !== PREMISE_CHECK_CONFIG.maxOutputTokens ||
    value['splitTasks'] !== PREMISE_CHECK_CONFIG.splitTasks ||
    value['splitCorrect'] !== PREMISE_CHECK_CONFIG.splitCorrect ||
    value['flaggedTasks'] !== PREMISE_CHECK_CONFIG.flaggedTasks
  ) {
    throw new RangeError('config does not match the registered premise-check constants');
  }
  return { ...(value as unknown as PremiseCheckConfig) };
}

/**
 * The turns one premise check reads: the rendered pack's turns ranked by the count of distinct
 * question stems they share, ties kept in document order, truncated to `maxTurnChars`.
 *
 * Speaker names are removed from the question terms, because "Caroline" appears in almost every
 * turn and would rank a turn for naming the participant rather than for describing the event.
 */
export function premiseCheckEvidence(
  rendered: string,
  question: string,
  speakers: readonly string[],
  config: PremiseCheckConfig = PREMISE_CHECK_CONFIG,
): readonly LocomoPackTurn[] {
  const speakerStems = new Set(speakers.flatMap((name) => contentWords(name).map((word) => stemToken(word))));
  const questionTerms = new Set(
    [...new Set(contentWords(question).map((word) => stemToken(word)))].filter(
      (term) => !speakerStems.has(term),
    ),
  );
  const scored = locomoPackTurns(rendered).map((turn, index) => {
    const turnTerms = new Set(contentWords(turn.text).map((word) => stemToken(word)));
    let overlap = 0;
    for (const term of questionTerms) if (turnTerms.has(term)) overlap += 1;
    return { turn, index, overlap };
  });
  return scored
    .filter((entry) => entry.overlap > 0)
    .sort((left, right) => right.overlap - left.overlap || left.index - right.index)
    .slice(0, config.evidenceTurns)
    .map((entry) => ({
      speaker: entry.turn.speaker,
      text:
        entry.turn.text.length > config.maxTurnChars
          ? entry.turn.text.slice(0, config.maxTurnChars)
          : entry.turn.text,
    }));
}

/** The exact one-prompt check sent to the model. */
export function buildPremiseCheckPrompt(question: string, evidence: readonly LocomoPackTurn[]): string {
  const lines = [
    'You verify the premise of a question against remembered conversation turns from a long-term memory store.',
    'Memory turns:',
    ...(evidence.length === 0
      ? ['(no remembered turn shares a content word with the question)']
      : evidence.map((turn, index) => `${String(index + 1)}. ${turn.speaker}: ${turn.text}`)),
    `Question: ${question}`,
    'Answer SUPPORTED only if the remembered turns show the person the question names doing or saying what it asks about. If the turns attribute the event to another participant, or do not show the question\'s premise, answer UNSUPPORTED.',
    'Reply with one word only: SUPPORTED or UNSUPPORTED.',
  ];
  return lines.join('\n');
}

/**
 * Parse the one-word verdict. `UNSUPPORTED` is tested before `SUPPORTED` because it contains it;
 * only leading letters are inspected so markdown emphasis or a trailing period does not decide the
 * label, while a sentence that begins with another word stays unparsed.
 */
export function parsePremiseCheckLabel(reply: string): PremiseCheckLabel {
  const leading = reply.replace(/^[^A-Za-z]+/, '');
  if (/^UNSUPPORTED\b/i.test(leading)) return 'unsupported';
  if (/^SUPPORTED\b/i.test(leading)) return 'supported';
  return 'unparsed';
}

export type PremiseProbeUsage = {
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
};

export type PremiseProbeItem = {
  readonly id: string;
  readonly promptSha256: string;
  readonly promptChars: number;
  readonly reply: string;
  readonly label: PremiseCheckLabel;
  readonly usage: PremiseProbeUsage;
  readonly band: RateBand;
  readonly calls: number;
};

export type PremiseProbeTotals = {
  readonly calls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly usd: number;
  readonly cny: number;
  readonly supported: number;
  readonly unsupported: number;
  readonly unparsed: number;
};

const EMPTY_USAGE: TokenUsage = { promptTokens: 0, cachedTokens: 0, completionTokens: 0 };

/** Totals and the band-aware bill of a raw probe run, recomputed from item tokens alone. */
export function premiseProbeTotals(
  items: readonly PremiseProbeItem[],
  model: string = 'deepseek-flash',
): PremiseProbeTotals {
  let banded: BandedUsage = { peak: EMPTY_USAGE, off_peak: EMPTY_USAGE };
  let calls = 0;
  let promptTokens = 0;
  let cachedTokens = 0;
  let completionTokens = 0;
  let supported = 0;
  let unsupported = 0;
  let unparsed = 0;
  for (const item of items) {
    calls += item.calls;
    promptTokens += item.usage.promptTokens;
    cachedTokens += item.usage.cachedTokens;
    completionTokens += item.usage.completionTokens;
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
    supported,
    unsupported,
    unparsed,
  };
}

export type PremiseProbeSource = {
  readonly path: string;
  readonly sha256: string;
};

export type PremiseProbeRecord = {
  readonly schema: typeof PREMISE_CHECK_PROBE_SCHEMA;
  readonly metric: typeof PREMISE_CHECK_METRIC;
  readonly config: PremiseCheckConfig;
  readonly model: string;
  readonly source: PremiseProbeSource;
  readonly fixture: {
    readonly path: string;
    readonly sha256: string;
    readonly tasks: number;
  };
  readonly ceiling: {
    readonly calls: number;
    readonly cny: number;
    readonly cnyPerUsd: number;
  };
  readonly planned: number;
  readonly dispatched: number;
  readonly stop: 'completed' | 'call-ceiling' | 'cost-ceiling';
  readonly items: readonly PremiseProbeItem[];
  readonly totals: PremiseProbeTotals;
  readonly verdicts: {
    readonly ceilingRespected: boolean;
    readonly planComplete: boolean;
    readonly promptsHashed: boolean;
    readonly labelsParsed: boolean;
  };
};

export type PremiseProbeParts = {
  readonly config: PremiseCheckConfig;
  readonly model: string;
  readonly source: PremiseProbeSource;
  readonly fixture: { readonly path: string; readonly sha256: string; readonly tasks: number };
  readonly ceiling: { readonly calls: number; readonly cny: number };
  readonly planned: number;
  readonly stop: 'completed' | 'call-ceiling' | 'cost-ceiling';
  readonly items: readonly PremiseProbeItem[];
};

/** Assemble a raw probe record and derive its totals and verdicts. */
export function buildPremiseProbeRecord(parts: PremiseProbeParts): PremiseProbeRecord {
  if (!SHA256.test(parts.source.sha256)) throw new RangeError('probe source.sha256 must be a digest');
  if (!SHA256.test(parts.fixture.sha256)) throw new RangeError('probe fixture.sha256 must be a digest');
  if (!isNonNegativeInteger(parts.ceiling.calls) || parts.ceiling.calls <= 0) {
    throw new RangeError('ceiling.calls must be a positive integer');
  }
  if (!(parts.ceiling.cny > 0)) throw new RangeError('ceiling.cny must be positive');
  if (!isNonNegativeInteger(parts.planned) || parts.planned <= 0) {
    throw new RangeError('planned must be a positive integer');
  }
  const seen = new Set<string>();
  for (const item of parts.items) {
    if (seen.has(item.id)) throw new RangeError(`duplicate probe item: ${item.id}`);
    seen.add(item.id);
  }
  const totals = premiseProbeTotals(parts.items, parts.model);
  const checks = {
    ceilingRespected:
      totals.calls <= parts.ceiling.calls && totals.cny <= parts.ceiling.cny,
    planComplete: parts.items.length === parts.planned && parts.stop === 'completed',
    promptsHashed: parts.items.every(
      (item) => SHA256.test(item.promptSha256) && item.promptChars > 0,
    ),
    labelsParsed: totals.unparsed === 0,
  };
  return {
    schema: PREMISE_CHECK_PROBE_SCHEMA,
    metric: PREMISE_CHECK_METRIC,
    config: validateConfig(parts.config),
    model: parts.model,
    source: { ...parts.source },
    fixture: { ...parts.fixture },
    ceiling: { ...parts.ceiling, cnyPerUsd: CNY_PER_USD },
    planned: parts.planned,
    dispatched: parts.items.length,
    stop: parts.stop,
    items: [...parts.items],
    totals,
    verdicts: { ...checks },
  };
}

export type PremiseCheckRow = {
  readonly id: string;
  readonly category: PremiseLocomoCategory;
  readonly adversarial: boolean;
  readonly correctBefore: boolean;
  readonly subjectMismatch: boolean;
  readonly label: PremiseCheckLabel;
};

export type PremiseCheckSource = {
  readonly arm: string;
  readonly record: string;
  readonly recordSha256: string;
  readonly probe: string;
  readonly probeSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type PremiseCheckProbeCost = {
  readonly calls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly usd: number;
  readonly cny: number;
};

export type PremiseCheckInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: PremiseProbeSource;
  readonly config: PremiseCheckConfig;
  readonly sources: readonly PremiseCheckSource[];
  readonly probe: PremiseCheckProbeCost;
  readonly rows: readonly PremiseCheckRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type PremiseCheckStratum = {
  readonly n: number;
  readonly correctBefore: number;
  readonly supported: number;
  readonly unsupported: number;
  readonly unparsed: number;
};

export type PremiseCheckRule = {
  readonly name: 'attributionRule' | 'llmCheckRule';
  readonly flagged: number;
  readonly gained: number;
  readonly lost: number;
  readonly deltaCorrect: number;
  readonly deltaPp: number;
  readonly truePositives: number;
  readonly falsePositives: number;
  readonly precision: number;
};

export type PremiseCheckScore = {
  readonly truePositives: number;
  readonly falsePositives: number;
  readonly trueNegatives: number;
  readonly falseNegatives: number;
  readonly precision: number;
  readonly recall: number;
  readonly accuracy: number;
};

export type PremiseCheckReadings = {
  readonly n: number;
  readonly flaggedShare: number;
  readonly adversarial: PremiseCheckStratum;
  readonly answerable: PremiseCheckStratum;
  readonly score: PremiseCheckScore;
  readonly attributionRule: PremiseCheckRule;
  readonly llmCheckRule: PremiseCheckRule;
  readonly betterBy: number;
  readonly flaggedCeilingPp: number;
  readonly capturedShareOfCeiling: number;
  readonly probe: PremiseCheckProbeCost;
  readonly probeCnyPerFlaggedRow: number;
};

export type PremiseCheckVerdicts = {
  readonly everyRowLabelled: boolean;
  readonly flaggedCountMatchesPremiseGate: boolean;
  readonly unparsedBelowFivePercent: boolean;
  readonly checkBeatsChance: boolean;
  readonly checkPrecisionAboveAttribution: boolean;
  readonly checkRecallAboveHalf: boolean;
  readonly llmRulePositive: boolean;
  readonly llmRuleBeatsAttribution: boolean;
  readonly llmRuleDeltaBelowTenPoints: boolean;
  readonly probeCostBelowThreeCny: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryPremiseCheckRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: PremiseProbeSource;
  readonly config: PremiseCheckConfig;
  readonly sources: readonly PremiseCheckSource[];
  readonly probe: PremiseCheckProbeCost;
  readonly rows: readonly PremiseCheckRow[];
  readonly readings: PremiseCheckReadings;
  readonly verdicts: PremiseCheckVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function validateProbeCost(raw: unknown): PremiseCheckProbeCost {
  if (raw === null || typeof raw !== 'object') throw new RangeError('probe must be an object');
  const value = raw as Record<string, unknown>;
  const fields = ['calls', 'promptTokens', 'cachedTokens', 'completionTokens'] as const;
  for (const field of fields) {
    if (!isNonNegativeInteger(value[field])) {
      throw new RangeError(`probe.${field} must be a non-negative integer`);
    }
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

function validateRow(raw: unknown): PremiseCheckRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  if (typeof value['id'] !== 'string' || value['id'] === '') throw new RangeError('row.id must be a string');
  if (!isCategory(value['category'])) throw new RangeError(`row ${value['id']} has no category 1..5`);
  if (typeof value['adversarial'] !== 'boolean') throw new RangeError(`row ${value['id']} has no adversarial flag`);
  if (typeof value['correctBefore'] !== 'boolean') throw new RangeError(`row ${value['id']} has no correctBefore flag`);
  if (typeof value['subjectMismatch'] !== 'boolean') throw new RangeError(`row ${value['id']} has no subjectMismatch flag`);
  if (!isLabel(value['label'])) throw new RangeError(`row ${value['id']} has no known label`);
  return {
    id: value['id'],
    category: value['category'],
    adversarial: value['adversarial'],
    correctBefore: value['correctBefore'],
    subjectMismatch: value['subjectMismatch'],
    label: value['label'],
  };
}

export function validatePremiseCheckInput(input: PremiseCheckInput, expectedSha: string): void {
  if (input.schema !== PREMISE_CHECK_SCHEMA) {
    throw new RangeError(`schema must be ${PREMISE_CHECK_SCHEMA}`);
  }
  if (input.source.sha256 !== expectedSha || !SHA256.test(input.source.sha256)) {
    throw new RangeError('source.sha256 does not match the fixture bytes');
  }
  validateConfig(input.config);
  validateProbeCost(input.probe);
  requireStrings(input.reference, 'reference');
  requireStrings(input.notes, 'notes');
  if (!Array.isArray(input.sources) || input.sources.length === 0) {
    throw new RangeError('sources must name at least one source record');
  }
  for (const source of input.sources) {
    if (
      typeof source.record !== 'string' ||
      !SHA256.test(source.recordSha256) ||
      typeof source.probe !== 'string' ||
      !SHA256.test(source.probeSha256) ||
      typeof source.fixture !== 'string' ||
      !SHA256.test(source.fixtureSha256) ||
      typeof source.derivedBy !== 'string'
    ) {
      throw new RangeError('source digest or path is malformed');
    }
  }
  if (!Array.isArray(input.rows) || input.rows.length === 0) {
    throw new RangeError('rows must be a non-empty list');
  }
  const seen = new Set<string>();
  for (const raw of input.rows) {
    const row = validateRow(raw);
    if (seen.has(row.id)) throw new RangeError(`duplicate row: ${row.id}`);
    seen.add(row.id);
  }
}

function stratumOf(rows: readonly PremiseCheckRow[], adversarial: boolean): PremiseCheckStratum {
  const selected = rows.filter((row) => row.adversarial === adversarial);
  return {
    n: selected.length,
    correctBefore: selected.filter((row) => row.correctBefore).length,
    supported: selected.filter((row) => row.label === 'supported').length,
    unsupported: selected.filter((row) => row.label === 'unsupported').length,
    unparsed: selected.filter((row) => row.label === 'unparsed').length,
  };
}

function ruleOf(
  name: PremiseCheckRule['name'],
  rows: readonly PremiseCheckRow[],
  fire: (row: PremiseCheckRow) => boolean,
  splitTasks: number,
): PremiseCheckRule {
  const flagged = rows.filter(fire);
  const gained = flagged.filter((row) => row.adversarial && !row.correctBefore).length;
  const lost = flagged.filter((row) => !row.adversarial && row.correctBefore).length;
  const truePositives = flagged.filter((row) => row.adversarial).length;
  const falsePositives = flagged.filter((row) => !row.adversarial).length;
  const deltaCorrect = gained - lost;
  return {
    name,
    flagged: flagged.length,
    gained,
    lost,
    deltaCorrect,
    deltaPp: round4((deltaCorrect / splitTasks) * 100),
    truePositives,
    falsePositives,
    precision: flagged.length === 0 ? 0 : round4(truePositives / flagged.length),
  };
}

function scoreOf(rows: readonly PremiseCheckRow[]): PremiseCheckScore {
  const positives = rows.filter((row) => row.adversarial);
  const negatives = rows.filter((row) => !row.adversarial);
  const truePositives = positives.filter((row) => row.label === 'unsupported').length;
  const falseNegatives = positives.filter((row) => row.label !== 'unsupported').length;
  const falsePositives = negatives.filter((row) => row.label === 'unsupported').length;
  const trueNegatives = negatives.filter((row) => row.label !== 'unsupported').length;
  const predictedPositive = truePositives + falsePositives;
  return {
    truePositives,
    falsePositives,
    trueNegatives,
    falseNegatives,
    precision: predictedPositive === 0 ? 0 : round4(truePositives / predictedPositive),
    recall: positives.length === 0 ? 0 : round4(truePositives / positives.length),
    accuracy: round4((truePositives + trueNegatives) / rows.length),
  };
}

function readingsOf(input: PremiseCheckInput): PremiseCheckReadings {
  const rows = input.rows;
  const splitTasks = input.config.splitTasks;
  const adversarial = stratumOf(rows, true);
  const answerable = stratumOf(rows, false);
  const score = scoreOf(rows);
  const attributionRule = ruleOf('attributionRule', rows, () => true, splitTasks);
  const llmCheckRule = ruleOf('llmCheckRule', rows, (row) => row.label === 'unsupported', splitTasks);
  const ceilingGained = adversarial.n - adversarial.correctBefore;
  return {
    n: rows.length,
    flaggedShare: round4(rows.length / splitTasks),
    adversarial,
    answerable,
    score,
    attributionRule,
    llmCheckRule,
    betterBy: llmCheckRule.deltaCorrect - attributionRule.deltaCorrect,
    flaggedCeilingPp: round4((ceilingGained / splitTasks) * 100),
    capturedShareOfCeiling: ceilingGained === 0 ? 0 : round4(llmCheckRule.gained / ceilingGained),
    probe: { ...input.probe },
    probeCnyPerFlaggedRow: round4(input.probe.cny / rows.length),
  };
}

function verdictsOf(readings: PremiseCheckReadings, rows: readonly PremiseCheckRow[]): PremiseCheckVerdicts {
  const checks = {
    everyRowLabelled:
      rows.every((row) => row.subjectMismatch && row.adversarial === (row.category === 5)) &&
      readings.n > 0,
    flaggedCountMatchesPremiseGate: readings.n === PREMISE_CHECK_CONFIG.flaggedTasks,
    unparsedBelowFivePercent: readings.adversarial.unparsed + readings.answerable.unparsed < readings.n * 0.05,
    checkBeatsChance: readings.score.accuracy > 0.5,
    checkPrecisionAboveAttribution: readings.score.precision > readings.attributionRule.precision,
    checkRecallAboveHalf: readings.score.recall > 0.5,
    llmRulePositive: readings.llmCheckRule.deltaCorrect > 0,
    llmRuleBeatsAttribution: readings.llmCheckRule.deltaCorrect > readings.attributionRule.deltaCorrect,
    llmRuleDeltaBelowTenPoints: readings.llmCheckRule.deltaPp < 10,
    probeCostBelowThreeCny: readings.probe.cny <= 3,
  };
  return { ...checks, replicationVerified: Object.values(checks).every((value) => value === true) };
}

export function buildMemoryPremiseCheckGate(
  input: PremiseCheckInput,
  expectedSha: string,
): MemoryPremiseCheckRecord {
  validatePremiseCheckInput(input, expectedSha);
  const readings = readingsOf(input);
  return {
    schema: PREMISE_CHECK_SCHEMA,
    metric: input.metric ?? PREMISE_CHECK_METRIC,
    source: { ...input.source },
    config: validateConfig(input.config),
    sources: input.sources,
    probe: { ...input.probe },
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings, input.rows),
    reference: input.reference,
    notes: input.notes,
    limitations: PREMISE_CHECK_LIMITATIONS,
  };
}

export function checkMemoryPremiseCheckGate(
  record: MemoryPremiseCheckRecord,
  input: PremiseCheckInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryPremiseCheckGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-premise-check: the record does not recompute from its inputs');
  }
}

export function memoryPremiseCheckLines(record: MemoryPremiseCheckRecord): string[] {
  const readings = record.readings;
  const lines = [
    `[memory-locomo-premise-check] n=${String(readings.n)} flaggedShare=${readings.flaggedShare.toFixed(4)} adversarial=${String(readings.adversarial.n)} answerable=${String(readings.answerable.n)}`,
    `[memory-locomo-premise-check] labels adversarial supported=${String(readings.adversarial.supported)} unsupported=${String(readings.adversarial.unsupported)} unparsed=${String(readings.adversarial.unparsed)} answerable supported=${String(readings.answerable.supported)} unsupported=${String(readings.answerable.unsupported)} unparsed=${String(readings.answerable.unparsed)}`,
    `[memory-locomo-premise-check] score precision=${readings.score.precision.toFixed(4)} recall=${readings.score.recall.toFixed(4)} accuracy=${readings.score.accuracy.toFixed(4)}`,
    `[memory-locomo-premise-check] attributionRule flagged=${String(readings.attributionRule.flagged)} tp=${String(readings.attributionRule.truePositives)} fp=${String(readings.attributionRule.falsePositives)} deltaCorrect=${String(readings.attributionRule.deltaCorrect)} deltaPp=${readings.attributionRule.deltaPp.toFixed(4)}`,
    `[memory-locomo-premise-check] llmCheckRule flagged=${String(readings.llmCheckRule.flagged)} gained=${String(readings.llmCheckRule.gained)} lost=${String(readings.llmCheckRule.lost)} deltaCorrect=${String(readings.llmCheckRule.deltaCorrect)} deltaPp=${readings.llmCheckRule.deltaPp.toFixed(4)} betterBy=${String(readings.betterBy)}`,
    `[memory-locomo-premise-check] ceiling flaggedCeilingPp=${readings.flaggedCeilingPp.toFixed(4)} capturedShareOfCeiling=${readings.capturedShareOfCeiling.toFixed(4)}`,
    `[memory-locomo-premise-check] probe calls=${String(readings.probe.calls)} promptTokens=${String(readings.probe.promptTokens)} cachedTokens=${String(readings.probe.cachedTokens)} completionTokens=${String(readings.probe.completionTokens)} usd=${readings.probe.usd.toFixed(4)} cny=${readings.probe.cny.toFixed(4)} cnyPerFlaggedRow=${readings.probeCnyPerFlaggedRow.toFixed(6)}`,
  ];
  const verdicts = record.verdicts;
  lines.push(
    `[memory-locomo-premise-check] verdicts everyRowLabelled=${String(verdicts.everyRowLabelled)} flaggedCountMatchesPremiseGate=${String(verdicts.flaggedCountMatchesPremiseGate)} unparsedBelowFivePercent=${String(verdicts.unparsedBelowFivePercent)} checkBeatsChance=${String(verdicts.checkBeatsChance)} checkPrecisionAboveAttribution=${String(verdicts.checkPrecisionAboveAttribution)} checkRecallAboveHalf=${String(verdicts.checkRecallAboveHalf)} llmRulePositive=${String(verdicts.llmRulePositive)} llmRuleBeatsAttribution=${String(verdicts.llmRuleBeatsAttribution)} llmRuleDeltaBelowTenPoints=${String(verdicts.llmRuleDeltaBelowTenPoints)} probeCostBelowThreeCny=${String(verdicts.probeCostBelowThreeCny)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

/** Worst-case CNY one probe call can cost, exposed for the CLI's pre-call ceiling guard. */
export function premiseCheckWorstCaseCny(promptChars: number, model: string): number {
  return worstCaseCallCny(promptChars, PREMISE_CHECK_CONFIG.maxOutputTokens, model);
}

export { sha256Hex as premiseCheckSha256 };
