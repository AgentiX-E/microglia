/**
 * R399 — LoCoMo adversarial premise gate: can a zero-call read-time check tell an unanswerable
 * question from an answerable one?
 *
 * ## Why this gate exists
 *
 * The R392 full-split LoCoMo record scores the default window arm at 0.5272 overall, and its
 * adversarial stratum (official category 5, 446 questions whose true reply is "no information
 * available") is the single largest hole: 50/446 = 0.1121. On the 1,540 answerable questions the
 * same arm reaches 997/1,540 = 0.6474. The model already knows how to abstain — every one of the 50
 * correct adversarial replies says "Not mentioned" — but it only does so on about one question in
 * nine; on the rest it answers the false premise (the official `adversarial_answer`).
 *
 * Before paying for a read-side abstention prompt, this gate asks the cheaper question: is there a
 * deterministic, model-free feature that separates the adversarial stratum from the answerable one,
 * inside the very packs the arm already rendered? It measures three candidate features on all 1,986
 * recorded items and prices each one as an abstain rule against the recorded correctness:
 *
 *   1. **support** — the fraction of the question's content-word stems that appear in the pack at
 *      all. A question about something the notes never mention should have a lower score.
 *   2. **grounding** — the fraction of the recorded reply's content-word stems that appear in the
 *      pack. A hallucinated premise should produce a reply the notes do not carry.
 *   3. **attribution** — the question names exactly one of the two speakers; the turn with the
 *      highest question overlap is spoken by the other one. LoCoMo adversarial questions are
 *      built by re-attributing a real fact to the other participant ("What did Caroline realize
 *      after her charity race?" when the race was Melanie's), so a speaker flip is the one feature
 *      that tracks the construction.
 *
 * For each feature the gate reports the rank AUC (exact rational arithmetic, ties count one half)
 * and the confusion of a fixed, a-priori threshold rule (`ratio < 0.5`, or the attribution flag)
 * converted into a net change in correct answers on the recorded split: a flagged adversarial row
 * that was wrong becomes right if the abstain reply is accepted, a flagged answerable row that was
 * right becomes wrong.
 *
 * ## What it is not
 *
 * The abstain rule is scored against the recorded reply, not re-dispatched: a delta is a
 * counterfactual on the same corpus, not an accuracy of a new arm. No model, embedding or network
 * call is made. Speaker names, the abstain phrase and the adversarial-answer field all come from
 * the official fixture; malformed or missing fields stay as recorded rather than being repaired.
 */
import { createHash } from 'node:crypto';
import { contentWords, premiseAttributionFlag } from '../memory/index.js';
import { stemToken } from '../protocol/index.js';

export const PREMISE_LOCOMO_GATE_SCHEMA = 'microglia.memory-locomo-premise-gate/1';
export const PREMISE_LOCOMO_GATE_METRIC = 'memory-locomo-premise@zero-call-support/1';

export type PremiseLocomoConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly threshold: number;
  readonly abstainPhrase: string;
};

export const PREMISE_LOCOMO_CONFIG: PremiseLocomoConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  threshold: 0.5,
  abstainPhrase: 'no information available',
};

export const PREMISE_LOCOMO_CATEGORIES = [1, 2, 3, 4, 5] as const;
export type PremiseLocomoCategory = (typeof PREMISE_LOCOMO_CATEGORIES)[number];

const SHA256 = /^[0-9a-f]{64}$/;

/** The official scorer's own abstain test, the one `locomoItemMetric` uses for category 5. */
const ABSTAIN_REPLY = /no information available|not mentioned/i;

export type PremiseLocomoRow = {
  readonly id: string;
  readonly category: PremiseLocomoCategory;
  readonly adversarial: boolean;
  readonly correct: boolean;
  readonly replyAbstains: boolean;
  readonly replyMatchesAdversarial: boolean;
  readonly namedSpeaker: boolean;
  readonly subjectMismatch: boolean;
  readonly supportHits: number;
  readonly supportTerms: number;
  readonly groundedHits: number;
  readonly groundedTerms: number;
};

export type PremiseLocomoSource = {
  readonly arm: string;
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type PremiseLocomoInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: PremiseLocomoConfig;
  readonly sources: readonly PremiseLocomoSource[];
  readonly rows: readonly PremiseLocomoRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type PremiseLocomoStratum = {
  readonly n: number;
  readonly correct: number;
  readonly accuracy: number;
  readonly meanSupport: number;
  readonly meanGrounding: number;
  readonly namedSpeaker: number;
  readonly attributionFlagged: number;
  readonly abstained: number;
};

export type PremiseLocomoFeature = {
  readonly name: 'support' | 'grounding' | 'attribution';
  readonly auc: number;
};

export type PremiseLocomoRule = {
  readonly name: 'supportBelowThreshold' | 'groundingBelowThreshold' | 'attributionMismatch';
  readonly flagged: number;
  readonly truePositives: number;
  readonly falsePositives: number;
  readonly deltaCorrect: number;
  readonly deltaPp: number;
};

export type PremiseLocomoReadings = {
  readonly n: number;
  readonly answerable: PremiseLocomoStratum;
  readonly adversarial: PremiseLocomoStratum;
  readonly adversarialMatchedAnswer: number;
  readonly answerableAbstained: number;
  readonly features: readonly PremiseLocomoFeature[];
  readonly rules: readonly PremiseLocomoRule[];
  readonly headroomPp: number;
};

export type PremiseLocomoVerdicts = {
  readonly everyRowLabelled: boolean;
  readonly stratumSizeMatchesOfficial: boolean;
  readonly supportFeatureBelowSixty: boolean;
  readonly groundingFeatureBelowSixtyFive: boolean;
  readonly supportRuleNonPositive: boolean;
  readonly groundingRuleNonPositive: boolean;
  readonly attributionRulePositive: boolean;
  readonly attributionDeltaBelowFivePoints: boolean;
  readonly attributionFlagRateLifts: boolean;
  readonly abstentionRareOnAdversarial: boolean;
  readonly adversarialHeadroomAboveTenPoints: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryPremiseLocomoRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: PremiseLocomoConfig;
  readonly sources: readonly PremiseLocomoSource[];
  readonly rows: readonly PremiseLocomoRow[];
  readonly readings: PremiseLocomoReadings;
  readonly verdicts: PremiseLocomoVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export const PREMISE_LOCOMO_LIMITATIONS: readonly string[] = [
  'the abstain deltas are counterfactuals over the R392 recorded replies and correctness, not a paid dispatch of an abstain arm; an accepted abstain reply is assumed to score one and an answerable row replaced by abstain is assumed to lose its earlier point',
  'the three features read only the rendered pack and the recorded reply; another retriever, budget, prompt, or window size changes every count in this gate',
  'the attribution feature reads speaker names from the query and the turn with the highest shared-stem count; it cannot see a re-attribution that keeps the same speaker or a question that names neither participant, and it fires on answerable rows where the top-overlap turn is the other speaker\'s answer',
  'the adversarial stratum has no gold answer string in the official fixture, so correctness for it is the official scorer\'s abstain phrase test and "matched adversarial" is a token-overlap check against the fixture\'s adversarial_answer, not a semantic judgement',
];

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isCategory(value: unknown): value is PremiseLocomoCategory {
  return typeof value === 'number' && (PREMISE_LOCOMO_CATEGORIES as readonly number[]).includes(value);
}

function requireStrings(value: unknown, label: string): void {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${label} must be a list of strings`);
  }
}

function validateConfig(raw: unknown): PremiseLocomoConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (value['lane'] !== PREMISE_LOCOMO_CONFIG.lane) {
    throw new RangeError(`config.lane must be ${PREMISE_LOCOMO_CONFIG.lane}`);
  }
  if (typeof value['arm'] !== 'string' || value['arm'].length === 0) {
    throw new RangeError('config.arm must be a non-empty string');
  }
  if (value['threshold'] !== PREMISE_LOCOMO_CONFIG.threshold) {
    throw new RangeError(`config.threshold must be ${String(PREMISE_LOCOMO_CONFIG.threshold)}`);
  }
  if (value['abstainPhrase'] !== PREMISE_LOCOMO_CONFIG.abstainPhrase) {
    throw new RangeError(`config.abstainPhrase must be ${PREMISE_LOCOMO_CONFIG.abstainPhrase}`);
  }
  return value as unknown as PremiseLocomoConfig;
}

function validateSources(raw: unknown): readonly PremiseLocomoSource[] {
  if (!Array.isArray(raw) || raw.length !== 1) {
    throw new RangeError('sources must carry one entry for the window arm');
  }
  const source = raw[0];
  if (source === null || typeof source !== 'object') throw new RangeError('sources[0] must be an object');
  const value = source as Record<string, unknown>;
  if (value['arm'] !== PREMISE_LOCOMO_CONFIG.arm) {
    throw new RangeError(`sources[0].arm must be ${PREMISE_LOCOMO_CONFIG.arm}`);
  }
  for (const field of ['record', 'fixture', 'derivedBy'] as const) {
    if (typeof value[field] !== 'string' || (value[field] as string).length === 0) {
      throw new RangeError(`sources[0].${field} must be a non-empty string`);
    }
  }
  for (const field of ['recordSha256', 'fixtureSha256'] as const) {
    if (typeof value[field] !== 'string' || !SHA256.test(value[field] as string)) {
      throw new RangeError(`sources[0].${field} must be a sha256 hex digest`);
    }
  }
  return raw as PremiseLocomoSource[];
}

function validateRows(raw: unknown): readonly PremiseLocomoRow[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new RangeError('rows must be a non-empty list');
  const seen = new Set<string>();
  for (const [index, entry] of raw.entries()) {
    if (entry === null || typeof entry !== 'object') throw new RangeError(`row ${index} must be an object`);
    const row = entry as Record<string, unknown>;
    if (typeof row['id'] !== 'string' || row['id'].length === 0) {
      throw new RangeError(`row ${index}.id must be a non-empty string`);
    }
    if (seen.has(row['id'])) throw new RangeError(`row ${index} repeats id '${row['id']}'`);
    seen.add(row['id']);
    if (!isCategory(row['category'])) throw new RangeError(`row ${index}.category must be 1..5`);
    for (const field of [
      'adversarial',
      'correct',
      'replyAbstains',
      'replyMatchesAdversarial',
      'namedSpeaker',
      'subjectMismatch',
    ] as const) {
      if (typeof row[field] !== 'boolean') throw new RangeError(`row ${index}.${field} must be a boolean`);
    }
    for (const field of ['supportHits', 'supportTerms', 'groundedHits', 'groundedTerms'] as const) {
      if (!isNonNegativeInteger(row[field])) {
        throw new RangeError(`row ${index}.${field} must be a non-negative integer`);
      }
    }
    if ((row['supportHits'] as number) > (row['supportTerms'] as number)) {
      throw new RangeError(`row ${index}.supportHits cannot exceed supportTerms`);
    }
    if ((row['groundedHits'] as number) > (row['groundedTerms'] as number)) {
      throw new RangeError(`row ${index}.groundedHits cannot exceed groundedTerms`);
    }
    if (row['adversarial'] !== (row['category'] === 5)) {
      throw new RangeError(`row ${index}.adversarial must match category 5`);
    }
  }
  return raw as PremiseLocomoRow[];
}

export function validatePremiseLocomoInput(input: unknown, expectedSha: string): PremiseLocomoInput {
  if (input === null || typeof input !== 'object') throw new RangeError('input must be an object');
  const value = input as Record<string, unknown>;
  if (value['schema'] !== PREMISE_LOCOMO_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${PREMISE_LOCOMO_GATE_SCHEMA}`);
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
  validateSources(value['sources']);
  validateRows(value['rows']);
  requireStrings(value['reference'], 'reference');
  requireStrings(value['notes'], 'notes');
  return value as unknown as PremiseLocomoInput;
}

/** A ratio where an empty denominator reads as one: nothing asked, nothing missing. */
function ratio(hits: number, terms: number): number {
  return terms === 0 ? 1 : hits / terms;
}

function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((total, value) => total + value, 0) / values.length;
}

/**
 * Exact rank AUC over rational scores, with low scores pointing at the adversarial stratum.
 *
 * Every score is a pair `hits/terms`; comparisons cross-multiply so ties are exact and a tie counts
 * one half. The cost is `positives * negatives` and needs no sorting or shared state.
 */
function rankAuc(rows: readonly PremiseLocomoRow[], hits: (row: PremiseLocomoRow) => number, terms: (row: PremiseLocomoRow) => number): number {
  const positives = rows.filter((row) => row.adversarial);
  const negatives = rows.filter((row) => !row.adversarial);
  let pairs = 0;
  let credit = 0;
  for (const positive of positives) {
    const ph = hits(positive);
    const pt = Math.max(1, terms(positive));
    for (const negative of negatives) {
      const nh = hits(negative);
      const nt = Math.max(1, terms(negative));
      pairs += 1;
      const left = ph * nt;
      const right = nh * pt;
      if (left < right) credit += 1;
      else if (left === right) credit += 0.5;
    }
  }
  return pairs === 0 ? 0 : round4(credit / pairs);
}

function stratumOf(rows: readonly PremiseLocomoRow[], adversarial: boolean): PremiseLocomoStratum {
  const scoped = rows.filter((row) => row.adversarial === adversarial);
  const correct = scoped.filter((row) => row.correct).length;
  return {
    n: scoped.length,
    correct,
    accuracy: scoped.length === 0 ? 0 : round4(correct / scoped.length),
    meanSupport: round4(mean(scoped.map((row) => ratio(row.supportHits, row.supportTerms)))),
    meanGrounding: round4(mean(scoped.map((row) => ratio(row.groundedHits, row.groundedTerms)))),
    namedSpeaker: scoped.filter((row) => row.namedSpeaker).length,
    attributionFlagged: scoped.filter((row) => row.namedSpeaker && row.subjectMismatch).length,
    abstained: scoped.filter((row) => row.replyAbstains).length,
  };
}

function ruleOf(
  name: PremiseLocomoRule['name'],
  rows: readonly PremiseLocomoRow[],
  flagged: (row: PremiseLocomoRow) => boolean,
): PremiseLocomoRule {
  const hits = rows.filter(flagged);
  const truePositives = hits.filter((row) => row.adversarial).length;
  const falsePositives = hits.length - truePositives;
  const deltaCorrect = hits.filter((row) => row.adversarial && !row.correct).length - hits.filter(
    (row) => !row.adversarial && row.correct,
  ).length;
  return {
    name,
    flagged: hits.length,
    truePositives,
    falsePositives,
    deltaCorrect,
    deltaPp: round4((deltaCorrect / rows.length) * 100),
  };
}

function readRows(input: PremiseLocomoInput): PremiseLocomoReadings {
  const rows = input.rows;
  const adversarial = rows.filter((row) => row.adversarial);
  const answerable = rows.filter((row) => !row.adversarial);
  const threshold = input.config.threshold;
  const rules: readonly PremiseLocomoRule[] = [
    ruleOf(
      'supportBelowThreshold',
      rows,
      (row) => ratio(row.supportHits, row.supportTerms) < threshold,
    ),
    ruleOf(
      'groundingBelowThreshold',
      rows,
      (row) => ratio(row.groundedHits, row.groundedTerms) < threshold,
    ),
    ruleOf('attributionMismatch', rows, (row) => row.namedSpeaker && row.subjectMismatch),
  ];
  return {
    n: rows.length,
    answerable: stratumOf(rows, false),
    adversarial: stratumOf(rows, true),
    adversarialMatchedAnswer: adversarial.filter(
      (row) => row.replyMatchesAdversarial && !row.replyAbstains,
    ).length,
    answerableAbstained: answerable.filter((row) => row.replyAbstains).length,
    features: [
      { name: 'support', auc: rankAuc(rows, (row) => row.supportHits, (row) => row.supportTerms) },
      { name: 'grounding', auc: rankAuc(rows, (row) => row.groundedHits, (row) => row.groundedTerms) },
      {
        name: 'attribution',
        auc: rankAuc(rows, (row) => (row.namedSpeaker && row.subjectMismatch ? 0 : 1), () => 1),
      },
    ],
    rules,
    headroomPp: round4(((adversarial.length - adversarial.filter((row) => row.correct).length) / rows.length) * 100),
  };
}

function verdictsOf(readings: PremiseLocomoReadings): PremiseLocomoVerdicts {
  const [supportFeature, groundingFeature] = readings.features;
  const [supportRule, groundingRule, attributionRule] = readings.rules;
  const adversarial = readings.adversarial;
  const answerable = readings.answerable;
  const checks = {
    everyRowLabelled: readings.answerable.n + adversarial.n === readings.n,
    stratumSizeMatchesOfficial: adversarial.n === 446 && answerable.n === 1540,
    supportFeatureBelowSixty: supportFeature!.auc < 0.6,
    groundingFeatureBelowSixtyFive: groundingFeature!.auc < 0.65,
    supportRuleNonPositive: supportRule!.deltaCorrect <= 0,
    groundingRuleNonPositive: groundingRule!.deltaCorrect <= 0,
    attributionRulePositive: attributionRule!.deltaCorrect > 0,
    attributionDeltaBelowFivePoints: attributionRule!.deltaPp < 5,
    attributionFlagRateLifts:
      adversarial.n > 0 &&
      answerable.n > 0 &&
      adversarial.attributionFlagged / adversarial.n >
        1.5 * (answerable.attributionFlagged / answerable.n),
    abstentionRareOnAdversarial: adversarial.n > 0 && adversarial.abstained / adversarial.n < 0.2,
    adversarialHeadroomAboveTenPoints: readings.headroomPp >= 10,
  };
  return { ...checks, replicationVerified: Object.values(checks).every((entry) => entry === true) };
}

export function buildMemoryPremiseLocomoGate(
  input: PremiseLocomoInput,
  expectedSha: string,
): MemoryPremiseLocomoRecord {
  validatePremiseLocomoInput(input, expectedSha);
  const readings = readRows(input);
  return {
    schema: PREMISE_LOCOMO_GATE_SCHEMA,
    metric: input.metric ?? PREMISE_LOCOMO_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: {
      lane: input.config.lane,
      arm: input.config.arm,
      threshold: input.config.threshold,
      abstainPhrase: input.config.abstainPhrase,
    },
    sources: input.sources,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings),
    reference: input.reference,
    notes: input.notes,
    limitations: PREMISE_LOCOMO_LIMITATIONS,
  };
}

export function checkMemoryPremiseLocomoGate(
  record: MemoryPremiseLocomoRecord,
  input: PremiseLocomoInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryPremiseLocomoGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-premise: the record does not recompute from its inputs');
  }
}

export function memoryPremiseLocomoLines(record: MemoryPremiseLocomoRecord): string[] {
  const readings = record.readings;
  const lines = [
    `[memory-locomo-premise] n=${String(readings.n)} answerable=${String(readings.answerable.n)}@${readings.answerable.accuracy.toFixed(4)} adversarial=${String(readings.adversarial.n)}@${readings.adversarial.accuracy.toFixed(4)} headroomPp=${readings.headroomPp.toFixed(4)}`,
    `[memory-locomo-premise] adversarialMatchedAnswer=${String(readings.adversarialMatchedAnswer)} adversarialAbstained=${String(readings.adversarial.abstained)} answerableAbstained=${String(readings.answerableAbstained)}`,
    `[memory-locomo-premise] namedSpeaker answerable=${String(readings.answerable.namedSpeaker)} adversarial=${String(readings.adversarial.namedSpeaker)} attributionFlagged answerable=${String(readings.answerable.attributionFlagged)} adversarial=${String(readings.adversarial.attributionFlagged)}`,
  ];
  for (const feature of readings.features) {
    lines.push(`[memory-locomo-premise] feature=${feature.name} auc=${feature.auc.toFixed(4)}`);
  }
  for (const rule of readings.rules) {
    lines.push(
      `[memory-locomo-premise] rule=${rule.name} flagged=${String(rule.flagged)} tp=${String(rule.truePositives)} fp=${String(rule.falsePositives)} deltaCorrect=${String(rule.deltaCorrect)} deltaPp=${rule.deltaPp.toFixed(4)}`,
    );
  }
  const verdicts = record.verdicts;
  lines.push(
    `[memory-locomo-premise] verdicts everyRowLabelled=${String(verdicts.everyRowLabelled)} stratumSizeMatchesOfficial=${String(verdicts.stratumSizeMatchesOfficial)} supportFeatureBelowSixty=${String(verdicts.supportFeatureBelowSixty)} groundingFeatureBelowSixtyFive=${String(verdicts.groundingFeatureBelowSixtyFive)} supportRuleNonPositive=${String(verdicts.supportRuleNonPositive)} groundingRuleNonPositive=${String(verdicts.groundingRuleNonPositive)} attributionRulePositive=${String(verdicts.attributionRulePositive)} attributionDeltaBelowFivePoints=${String(verdicts.attributionDeltaBelowFivePoints)} attributionFlagRateLifts=${String(verdicts.attributionFlagRateLifts)} abstentionRareOnAdversarial=${String(verdicts.abstentionRareOnAdversarial)} adversarialHeadroomAboveTenPoints=${String(verdicts.adversarialHeadroomAboveTenPoints)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export function locomoPremiseSourceOf(
  path: string,
  text: string,
): { readonly path: string; readonly sha256: string } {
  return { path, sha256: createHash('sha256').update(text, 'utf8').digest('hex') };
}

/** One speaker turn recovered from a rendered window pack, in document order. */
export type LocomoPackTurn = {
  readonly speaker: string;
  readonly text: string;
};

const WHITESPACE = /\s/;

function digitEnd(text: string, from: number): number {
  let index = from;
  while (text.charCodeAt(index) >= 48 && text.charCodeAt(index) <= 57) index += 1;
  return index;
}

/** End of one `[D<session>:<turn> @ <timestamp>]` marker opening at `open`, or -1. */
function markerEndAt(text: string, open: number): number {
  const colon = digitEnd(text, open + 2);
  if (colon === open + 2 || text.charCodeAt(colon) !== 58) return -1;
  const turnEnd = digitEnd(text, colon + 1);
  if (turnEnd === colon + 1 || !text.startsWith(' @ ', turnEnd)) return -1;
  const contentStart = turnEnd + 3;
  const close = text.indexOf(']', contentStart);
  if (close <= contentStart) return -1;
  return close + 1;
}

/** Split a rendered LoCoMo pack into its `[D#:# @ ...] speaker: text` turns. */
export function locomoPackTurns(rendered: string): readonly LocomoPackTurn[] {
  const entries: Array<{ readonly start: number; readonly turnStart: number; readonly speaker: string }> = [];
  let cursor = 0;
  while (cursor < rendered.length) {
    const open = rendered.indexOf('[D', cursor);
    if (open < 0) break;
    const markerEnd = markerEndAt(rendered, open);
    if (markerEnd < 0) {
      cursor = open + 1;
      continue;
    }
    let index = markerEnd;
    while (WHITESPACE.test(rendered.charAt(index))) index += 1;
    const speakerStart = index;
    while (index < rendered.length && rendered.charCodeAt(index) !== 58) index += 1;
    if (index >= rendered.length) {
      cursor = open + 1;
      continue;
    }
    let speaker: string;
    if (index === speakerStart) {
      if (speakerStart === markerEnd) {
        cursor = open + 1;
        continue;
      }
      speaker = '';
    } else {
      speaker = rendered.slice(speakerStart, index).trim();
    }
    index += 1;
    while (WHITESPACE.test(rendered.charAt(index))) index += 1;
    entries.push({ start: open, turnStart: index, speaker });
    cursor = index;
  }
  const turns: LocomoPackTurn[] = [];
  for (const [index, entry] of entries.entries()) {
    const next = entries[index + 1];
    const end = next === undefined ? rendered.length : next.start;
    turns.push({ speaker: entry.speaker, text: rendered.slice(entry.turnStart, end) });
  }
  return turns;
}

function stemSet(text: string): ReadonlySet<string> {
  return new Set(contentWords(text).map((word) => stemToken(word)));
}

/**
 * The zero-call premise features for one recorded item.
 *
 * `speakers` are the two participant names from the official conversation; `adversarialAnswer` is
 * absent on answerable rows. Every count is taken over Porter-stemmed content words: the same
 * tokenizer the LoCoMo scorer stems with, minus its stopword list.
 */
export function locomoPremiseFeatures(
  rendered: string,
  question: string,
  reply: string,
  speakers: readonly string[],
  adversarialAnswer?: string,
): {
  readonly replyAbstains: boolean;
  readonly replyMatchesAdversarial: boolean;
  readonly namedSpeaker: boolean;
  readonly subjectMismatch: boolean;
  readonly supportHits: number;
  readonly supportTerms: number;
  readonly groundedHits: number;
  readonly groundedTerms: number;
} {
  const speakerStems = new Set(speakers.flatMap((name) => contentWords(name).map((word) => stemToken(word))));
  const questionTerms = [...stemSet(question)].filter((term) => !speakerStems.has(term));
  const packTerms = stemSet(rendered);
  const replyTerms = [...stemSet(reply)].filter((term) => !speakerStems.has(term));
  const supportHits = questionTerms.filter((term) => packTerms.has(term)).length;
  const groundedHits = replyTerms.filter((term) => packTerms.has(term)).length;
  const replyAbstains = ABSTAIN_REPLY.test(reply);
  const adversarialTerms = adversarialAnswer === undefined ? [] : contentWords(adversarialAnswer).map((w) => stemToken(w));
  const replyMatches = adversarialTerms.some((term) => replyTerms.includes(term));
  const named = speakers.filter((name) => new RegExp(`\\b${name}\\b`, 'i').test(question));
  const namedSpeaker = named.length === 1;
  let mismatch = false;
  if (namedSpeaker) {
    mismatch = premiseAttributionFlag(locomoPackTurns(rendered), question, speakers);
  }
  return {
    replyAbstains,
    replyMatchesAdversarial: replyMatches,
    namedSpeaker,
    subjectMismatch: mismatch,
    supportHits,
    supportTerms: questionTerms.length,
    groundedHits,
    groundedTerms: replyTerms.length,
  };
}
