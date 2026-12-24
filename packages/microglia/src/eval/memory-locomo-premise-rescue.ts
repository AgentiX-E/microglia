/**
 * R404 — LoCoMo premise rescue read: does a second one-word check on the named participant's
 * turns recover the answerable rows the R401 premise check wrongly abstained on?
 *
 * ## What R401 left open
 *
 * R401 priced a single one-word premise check on the 667 rows the R399 attribution rule flags and
 * lifted the LoCoMo split by +117 correct (+5.89pp): the check labelled 303 of 306 adversarial rows
 * UNSUPPORTED (recall 0.9902) but also 272 of 361 answerable rows UNSUPPORTED (precision 0.5270).
 * Among those 272 false positives, 159 were rows whose recorded R392 reply was correct, so the
 * check threw away 159 answers to buy its 276 adversarial gains. R401's evidence turn selection
 * ranked turns only by shared question stems, regardless of who spoke them, so on a question that
 * names one participant the top two turns can be the other participant's turns that merely share
 * the topic; the named participant's own relevant turn can sit lower in the pack.
 *
 * ## What this check changes
 *
 * R404 runs only on the 575 rows R401 labelled UNSUPPORTED, and shows the model the top two turns
 * **spoken by the participant the question names**, ranked by shared question stems, truncated to
 * 400 characters. The prompt asks whether those turns mention or address what the question asks
 * about, and SUPPORTED releases the R401 abstention: the gate keeps the recorded R392 reply for
 * that row. A reply that is not SUPPORTED (UNSUPPORTED or unparsed) keeps the abstention, so an
 * unparsed rescue reply cannot silently re-enable a false-premise answer. The check reads one
 * prompt per row and the gate prices the combined policy against the same recorded replies R401
 * priced, so the two rules sit on one scale.
 *
 * ## What it is not
 *
 * The rescue delta is a counterfactual over the R392 replies, not a fresh answer arm: releasing an
 * abstention on a row whose recorded reply was wrong does not improve it, and the gate prices that
 * correctly. A named participant whose turn never shares a content word with the question receives
 * the empty-evidence prompt, which is expected to stay UNSUPPORTED. The probe is bounded by a call
 * ceiling, a CNY ceiling and a wall-clock deadline, and every prompt, label and total recomputes
 * from the stored replies.
 */
import { createHash } from 'node:crypto';
import { CNY_PER_USD, worstCaseCallCny } from './memory-lane-dispatch.js';
import { contentWords } from '../memory/index.js';
import { stemToken } from '../protocol/index.js';
import { locomoPackTurns, type LocomoPackTurn, type PremiseLocomoCategory } from './memory-locomo-premise-gate.js';
import { parsePremiseCheckLabel, type PremiseCheckLabel, type PremiseProbeItem, premiseProbeTotals } from './memory-locomo-premise-check.js';

export const PREMISE_RESCUE_SCHEMA = 'microglia.memory-locomo-premise-rescue/1';
export const PREMISE_RESCUE_PROBE_SCHEMA = 'microglia.memory-locomo-premise-rescue-probe/1';
export const PREMISE_RESCUE_METRIC = 'memory-locomo-premise-rescue@read-policy/1';

export type PremiseRescueConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly evidenceTurns: number;
  readonly maxTurnChars: number;
  readonly maxOutputTokens: number;
  readonly splitTasks: number;
  readonly splitCorrectBefore: number;
  readonly splitCorrectAfterParent: number;
  readonly parentCheckFlagged: number;
  readonly rescueTasks: number;
};

export const PREMISE_RESCUE_CONFIG: PremiseRescueConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  evidenceTurns: 2,
  maxTurnChars: 400,
  maxOutputTokens: 16,
  splitTasks: 1986,
  splitCorrectBefore: 1047,
  splitCorrectAfterParent: 1164,
  parentCheckFlagged: 575,
  rescueTasks: 575,
};

export const PREMISE_RESCUE_LIMITATIONS: readonly string[] = [
  'the rescue delta is a counterfactual over the R392 recorded replies and correctness, not a fresh answer arm; releasing an abstention on a row whose recorded reply was wrong does not turn it correct',
  'the rescue reads at most two rendered turns spoken by the question\'s named participant, ranked by shared question stems and truncated to 400 characters; a relevant turn outside the pack, below rank two, or beyond the truncation is outside what the check saw',
  'the check runs only on the 575 rows the R401 premise check labelled UNSUPPORTED, so the readings describe the combined policy on the R399 attribution firing set and not the full 1,986-question split',
  'unparsed or UNSUPPORTED rescue replies keep the parent abstention, so a refusal or hedge cannot re-enable an answer; the label parser reads leading letters only',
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
  return value === 'supported' || value === 'unsupported' || value === 'unparsed';
}

function requireStrings(value: unknown, label: string): void {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${label} must be a list of strings`);
  }
}

function validateConfig(raw: unknown): PremiseRescueConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (value['lane'] !== PREMISE_RESCUE_CONFIG.lane) {
    throw new RangeError(`config.lane must be ${PREMISE_RESCUE_CONFIG.lane}`);
  }
  if (typeof value['arm'] !== 'string' || value['arm'] === '') {
    throw new RangeError('config.arm must be a non-empty string');
  }
  if (
    value['evidenceTurns'] !== PREMISE_RESCUE_CONFIG.evidenceTurns ||
    value['maxTurnChars'] !== PREMISE_RESCUE_CONFIG.maxTurnChars ||
    value['maxOutputTokens'] !== PREMISE_RESCUE_CONFIG.maxOutputTokens ||
    value['splitTasks'] !== PREMISE_RESCUE_CONFIG.splitTasks ||
    value['splitCorrectBefore'] !== PREMISE_RESCUE_CONFIG.splitCorrectBefore ||
    value['splitCorrectAfterParent'] !== PREMISE_RESCUE_CONFIG.splitCorrectAfterParent ||
    value['parentCheckFlagged'] !== PREMISE_RESCUE_CONFIG.parentCheckFlagged ||
    value['rescueTasks'] !== PREMISE_RESCUE_CONFIG.rescueTasks
  ) {
    throw new RangeError('config does not match the registered rescue-check constants');
  }
  return { ...(value as unknown as PremiseRescueConfig) };
}

/** Escape a participant name for a case-insensitive word-boundary test. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The participants a question names exactly once (case-insensitive word boundary). */
export function rescueNamedSpeakers(question: string, speakers: readonly string[]): readonly string[] {
  return speakers.filter((name) => new RegExp(`\\b${escapeRegExp(name)}\\b`, 'i').test(question));
}

/**
 * The turns one rescue read sees: rendered turns spoken by the question's named participant whose
 * text shares at least one stemmed content word with the question, ranked by that shared count with
 * document order for ties, truncated to `maxTurnChars`. Speaker names are removed from the question
 * terms; turns from a speaker the question does not name are excluded.
 */
export function rescueEvidence(
  rendered: string,
  question: string,
  speakers: readonly string[],
  config: PremiseRescueConfig = PREMISE_RESCUE_CONFIG,
): readonly LocomoPackTurn[] {
  const named = rescueNamedSpeakers(question, speakers);
  if (named.length === 0) return [];
  const namedLower = new Set(named.map((name) => name.toLowerCase()));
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
    return { turn, index, overlap, named: namedLower.has(turn.speaker.toLowerCase()) };
  });
  return scored
    .filter((entry) => entry.named && entry.overlap > 0)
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

/** The exact rescue prompt sent to the model. */
export function buildPremiseRescuePrompt(
  question: string,
  evidence: readonly LocomoPackTurn[],
  speakers: readonly string[],
): string {
  const named = rescueNamedSpeakers(question, speakers);
  const names = named.length === 0 ? 'the participant named in the question' : named.join(' and ');
  const lines = [
    `You check whether remembered conversation turns spoken by ${names} address a question that names ${names}.`,
    `Turns spoken by ${names}:`,
    ...(evidence.length === 0
      ? ['(no turn spoken by the named participant shares a content word with the question)']
      : evidence.map((turn, index) => `${String(index + 1)}. ${turn.speaker}: ${turn.text}`)),
    `Question: ${question}`,
    `Answer SUPPORTED if any of these turns mentions or addresses what the question asks about, even indirectly. Answer UNSUPPORTED if they do not.`,
    'Reply with one word only: SUPPORTED or UNSUPPORTED.',
  ];
  return lines.join('\n');
}

export type PremiseRescueProbeSource = { readonly path: string; readonly sha256: string };

export type PremiseRescueProbeRecord = {
  readonly schema: typeof PREMISE_RESCUE_PROBE_SCHEMA;
  readonly metric: typeof PREMISE_RESCUE_METRIC;
  readonly config: PremiseRescueConfig;
  readonly model: string;
  readonly source: PremiseRescueProbeSource;
  readonly parent: PremiseRescueProbeSource & { readonly rows: number };
  readonly fixture: { readonly path: string; readonly sha256: string; readonly tasks: number };
  readonly ceiling: { readonly calls: number; readonly cny: number; readonly cnyPerUsd: number };
  readonly planned: number;
  readonly dispatched: number;
  readonly stop: 'completed' | 'call-ceiling' | 'cost-ceiling';
  readonly items: readonly PremiseProbeItem[];
  readonly totals: ReturnType<typeof premiseProbeTotals>;
  readonly verdicts: {
    readonly ceilingRespected: boolean;
    readonly planComplete: boolean;
    readonly promptsHashed: boolean;
    readonly labelsParsed: boolean;
  };
};

export type PremiseRescueProbeParts = {
  readonly config: PremiseRescueConfig;
  readonly model: string;
  readonly source: PremiseRescueProbeSource;
  readonly parent: PremiseRescueProbeSource & { readonly rows: number };
  readonly fixture: { readonly path: string; readonly sha256: string; readonly tasks: number };
  readonly ceiling: { readonly calls: number; readonly cny: number };
  readonly planned: number;
  readonly stop: PremiseRescueProbeRecord['stop'];
  readonly items: readonly PremiseProbeItem[];
};

/** Assemble a raw rescue probe record and derive its totals and verdicts. */
export function buildPremiseRescueProbeRecord(parts: PremiseRescueProbeParts): PremiseRescueProbeRecord {
  if (!SHA256.test(parts.source.sha256)) throw new RangeError('probe source.sha256 must be a digest');
  if (!SHA256.test(parts.parent.sha256)) throw new RangeError('probe parent.sha256 must be a digest');
  if (!SHA256.test(parts.fixture.sha256)) throw new RangeError('probe fixture.sha256 must be a digest');
  if (!isNonNegativeInteger(parts.parent.rows) || parts.parent.rows <= 0) {
    throw new RangeError('probe parent.rows must be a positive integer');
  }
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
    ceilingRespected: totals.calls <= parts.ceiling.calls && totals.cny <= parts.ceiling.cny,
    planComplete: parts.items.length === parts.planned && parts.stop === 'completed',
    promptsHashed: parts.items.every((item) => SHA256.test(item.promptSha256) && item.promptChars > 0),
    labelsParsed: totals.unparsed === 0,
  };
  return {
    schema: PREMISE_RESCUE_PROBE_SCHEMA,
    metric: PREMISE_RESCUE_METRIC,
    config: validateConfig(parts.config),
    model: parts.model,
    source: { ...parts.source },
    parent: { ...parts.parent },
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

export type PremiseRescueRow = {
  readonly id: string;
  readonly category: PremiseLocomoCategory;
  readonly adversarial: boolean;
  readonly correctBefore: boolean;
  readonly label: PremiseCheckLabel;
};

export type PremiseRescueSource = {
  readonly arm: string;
  readonly record: string;
  readonly recordSha256: string;
  readonly parentCheckRecord: string;
  readonly parentCheckRecordSha256: string;
  readonly parentFixture: string;
  readonly parentFixtureSha256: string;
  readonly probe: string;
  readonly probeSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type PremiseRescueProbeCost = {
  readonly calls: number;
  readonly promptTokens: number;
  readonly cachedTokens: number;
  readonly completionTokens: number;
  readonly usd: number;
  readonly cny: number;
};

export type PremiseRescueInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: PremiseRescueProbeSource;
  readonly config: PremiseRescueConfig;
  readonly sources: readonly PremiseRescueSource[];
  readonly probe: PremiseRescueProbeCost;
  readonly rows: readonly PremiseRescueRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type PremiseRescueStratum = {
  readonly n: number;
  readonly correctBefore: number;
  readonly supported: number;
  readonly unsupported: number;
  readonly unparsed: number;
};

export type PremiseRescueRule = {
  readonly name: 'parentCheckRule' | 'rescueRule';
  readonly flagged: number;
  readonly gained: number;
  readonly lost: number;
  readonly deltaCorrect: number;
  readonly deltaPp: number;
  readonly truePositives: number;
  readonly falsePositives: number;
  readonly precision: number;
};

export type PremiseRescueReadings = {
  readonly n: number;
  readonly flaggedShare: number;
  readonly adversarial: PremiseRescueStratum;
  readonly answerable: PremiseRescueStratum;
  readonly parentRule: PremiseRescueRule;
  readonly rescueRule: PremiseRescueRule;
  readonly betterBy: number;
  readonly rescued: {
    readonly n: number;
    readonly adversarial: number;
    readonly answerable: number;
    readonly answerableCorrect: number;
    readonly adversarialWrongBefore: number;
    readonly netGainVsParent: number;
  };
  readonly answerableRescueShare: number;
  readonly adversarialAbstainShare: number;
  readonly splitCorrectAfterRescue: number;
  readonly probe: PremiseRescueProbeCost;
  readonly probeCnyPerRescueRow: number;
};

export type PremiseRescueVerdicts = {
  readonly everyRowLabelled: boolean;
  readonly rescueCountMatchesParent: boolean;
  readonly unparsedBelowFivePercent: boolean;
  readonly parentRuleMatchesR401: boolean;
  readonly rescueRulePositive: boolean;
  readonly rescueRuleBeatsParent: boolean;
  readonly answerableRescueShareAboveQuarter: boolean;
  readonly adversarialAbstainShareAboveFourFifths: boolean;
  readonly rescueDeltaBelowTenPoints: boolean;
  readonly probeCostBelowTwoCny: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryPremiseRescueRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: PremiseRescueProbeSource;
  readonly config: PremiseRescueConfig;
  readonly sources: readonly PremiseRescueSource[];
  readonly probe: PremiseRescueProbeCost;
  readonly rows: readonly PremiseRescueRow[];
  readonly readings: PremiseRescueReadings;
  readonly verdicts: PremiseRescueVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function validateProbeCost(raw: unknown): PremiseRescueProbeCost {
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

function validateRow(raw: unknown): PremiseRescueRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  if (typeof value['id'] !== 'string' || value['id'] === '') throw new RangeError('row.id must be a string');
  if (!isCategory(value['category'])) throw new RangeError(`row ${value['id']} has no category 1..5`);
  if (typeof value['adversarial'] !== 'boolean') throw new RangeError(`row ${value['id']} has no adversarial flag`);
  if (typeof value['correctBefore'] !== 'boolean') throw new RangeError(`row ${value['id']} has no correctBefore flag`);
  if (!isLabel(value['label'])) throw new RangeError(`row ${value['id']} has no known label`);
  return {
    id: value['id'],
    category: value['category'],
    adversarial: value['adversarial'],
    correctBefore: value['correctBefore'],
    label: value['label'],
  };
}

export function validatePremiseRescueInput(input: PremiseRescueInput, expectedSha: string): void {
  if (input.schema !== PREMISE_RESCUE_SCHEMA) {
    throw new RangeError(`schema must be ${PREMISE_RESCUE_SCHEMA}`);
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
      typeof source.parentCheckRecord !== 'string' ||
      !SHA256.test(source.parentCheckRecordSha256) ||
      typeof source.parentFixture !== 'string' ||
      !SHA256.test(source.parentFixtureSha256) ||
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

function stratumOf(rows: readonly PremiseRescueRow[], adversarial: boolean): PremiseRescueStratum {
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
  name: PremiseRescueRule['name'],
  rows: readonly PremiseRescueRow[],
  fire: (row: PremiseRescueRow) => boolean,
  splitTasks: number,
): PremiseRescueRule {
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

function readingsOf(input: PremiseRescueInput): PremiseRescueReadings {
  const rows = input.rows;
  const splitTasks = input.config.splitTasks;
  const adversarial = stratumOf(rows, true);
  const answerable = stratumOf(rows, false);
  const parentRule = ruleOf('parentCheckRule', rows, () => true, splitTasks);
  const rescueRule = ruleOf('rescueRule', rows, (row) => row.label !== 'supported', splitTasks);
  const rescued = rows.filter((row) => row.label === 'supported');
  const answerableCorrect = rescued.filter((row) => !row.adversarial && row.correctBefore).length;
  const adversarialWrongBefore = rescued.filter((row) => row.adversarial && !row.correctBefore).length;
  const answerableAbstain = adversarial.n - adversarial.supported;
  return {
    n: rows.length,
    flaggedShare: round4(rows.length / splitTasks),
    adversarial,
    answerable,
    parentRule,
    rescueRule,
    betterBy: rescueRule.deltaCorrect - parentRule.deltaCorrect,
    rescued: {
      n: rescued.length,
      adversarial: rescued.filter((row) => row.adversarial).length,
      answerable: rescued.filter((row) => !row.adversarial).length,
      answerableCorrect,
      adversarialWrongBefore,
      netGainVsParent: answerableCorrect - adversarialWrongBefore,
    },
    answerableRescueShare: answerable.n === 0 ? 0 : round4(answerable.supported / answerable.n),
    adversarialAbstainShare: adversarial.n === 0 ? 0 : round4(answerableAbstain / adversarial.n),
    splitCorrectAfterRescue: input.config.splitCorrectBefore + rescueRule.deltaCorrect,
    probe: { ...input.probe },
    probeCnyPerRescueRow: round4(input.probe.cny / rows.length),
  };
}

function verdictsOf(readings: PremiseRescueReadings, rows: readonly PremiseRescueRow[]): PremiseRescueVerdicts {
  const checks = {
    everyRowLabelled: rows.every((row) => row.adversarial === (row.category === 5)) && readings.n > 0,
    rescueCountMatchesParent: readings.n === PREMISE_RESCUE_CONFIG.parentCheckFlagged,
    unparsedBelowFivePercent: readings.adversarial.unparsed + readings.answerable.unparsed < readings.n * 0.05,
    parentRuleMatchesR401: readings.parentRule.deltaCorrect === 117,
    rescueRulePositive: readings.rescueRule.deltaCorrect > 0,
    rescueRuleBeatsParent: readings.rescueRule.deltaCorrect > readings.parentRule.deltaCorrect,
    answerableRescueShareAboveQuarter: readings.answerableRescueShare > 0.25,
    adversarialAbstainShareAboveFourFifths: readings.adversarialAbstainShare > 0.8,
    rescueDeltaBelowTenPoints: readings.rescueRule.deltaPp < 10,
    probeCostBelowTwoCny: readings.probe.cny <= 2,
  };
  return { ...checks, replicationVerified: Object.values(checks).every((value) => value === true) };
}

export function buildMemoryPremiseRescueGate(
  input: PremiseRescueInput,
  expectedSha: string,
): MemoryPremiseRescueRecord {
  validatePremiseRescueInput(input, expectedSha);
  const readings = readingsOf(input);
  return {
    schema: PREMISE_RESCUE_SCHEMA,
    metric: input.metric ?? PREMISE_RESCUE_METRIC,
    source: { ...input.source },
    config: validateConfig(input.config),
    sources: input.sources,
    probe: { ...input.probe },
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings, input.rows),
    reference: input.reference,
    notes: input.notes,
    limitations: PREMISE_RESCUE_LIMITATIONS,
  };
}

export function checkMemoryPremiseRescueGate(
  record: MemoryPremiseRescueRecord,
  input: PremiseRescueInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryPremiseRescueGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-premise-rescue: the record does not recompute from its inputs');
  }
}

export function memoryPremiseRescueLines(record: MemoryPremiseRescueRecord): string[] {
  const readings = record.readings;
  const lines = [
    `[memory-locomo-premise-rescue] n=${String(readings.n)} flaggedShare=${readings.flaggedShare.toFixed(4)} adversarial=${String(readings.adversarial.n)} answerable=${String(readings.answerable.n)}`,
    `[memory-locomo-premise-rescue] labels adversarial supported=${String(readings.adversarial.supported)} unsupported=${String(readings.adversarial.unsupported)} unparsed=${String(readings.adversarial.unparsed)} answerable supported=${String(readings.answerable.supported)} unsupported=${String(readings.answerable.unsupported)} unparsed=${String(readings.answerable.unparsed)}`,
    `[memory-locomo-premise-rescue] parentRule flagged=${String(readings.parentRule.flagged)} tp=${String(readings.parentRule.truePositives)} fp=${String(readings.parentRule.falsePositives)} deltaCorrect=${String(readings.parentRule.deltaCorrect)} deltaPp=${readings.parentRule.deltaPp.toFixed(4)} precision=${readings.parentRule.precision.toFixed(4)}`,
    `[memory-locomo-premise-rescue] rescueRule flagged=${String(readings.rescueRule.flagged)} gained=${String(readings.rescueRule.gained)} lost=${String(readings.rescueRule.lost)} deltaCorrect=${String(readings.rescueRule.deltaCorrect)} deltaPp=${readings.rescueRule.deltaPp.toFixed(4)} precision=${readings.rescueRule.precision.toFixed(4)} betterBy=${String(readings.betterBy)}`,
    `[memory-locomo-premise-rescue] rescued n=${String(readings.rescued.n)} adversarial=${String(readings.rescued.adversarial)} answerable=${String(readings.rescued.answerable)} answerableCorrect=${String(readings.rescued.answerableCorrect)} adversarialWrongBefore=${String(readings.rescued.adversarialWrongBefore)} netGainVsParent=${String(readings.rescued.netGainVsParent)}`,
    `[memory-locomo-premise-rescue] shares answerableRescueShare=${readings.answerableRescueShare.toFixed(4)} adversarialAbstainShare=${readings.adversarialAbstainShare.toFixed(4)} splitCorrectAfterRescue=${String(readings.splitCorrectAfterRescue)}`,
    `[memory-locomo-premise-rescue] probe calls=${String(readings.probe.calls)} promptTokens=${String(readings.probe.promptTokens)} cachedTokens=${String(readings.probe.cachedTokens)} completionTokens=${String(readings.probe.completionTokens)} usd=${readings.probe.usd.toFixed(4)} cny=${readings.probe.cny.toFixed(4)} cnyPerRescueRow=${readings.probeCnyPerRescueRow.toFixed(6)}`,
  ];
  const verdicts = record.verdicts;
  lines.push(
    `[memory-locomo-premise-rescue] verdicts everyRowLabelled=${String(verdicts.everyRowLabelled)} rescueCountMatchesParent=${String(verdicts.rescueCountMatchesParent)} unparsedBelowFivePercent=${String(verdicts.unparsedBelowFivePercent)} parentRuleMatchesR401=${String(verdicts.parentRuleMatchesR401)} rescueRulePositive=${String(verdicts.rescueRulePositive)} rescueRuleBeatsParent=${String(verdicts.rescueRuleBeatsParent)} answerableRescueShareAboveQuarter=${String(verdicts.answerableRescueShareAboveQuarter)} adversarialAbstainShareAboveFourFifths=${String(verdicts.adversarialAbstainShareAboveFourFifths)} rescueDeltaBelowTenPoints=${String(verdicts.rescueDeltaBelowTenPoints)} probeCostBelowTwoCny=${String(verdicts.probeCostBelowTwoCny)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

/** Worst-case CNY one rescue call can cost, exposed for the CLI's pre-call ceiling guard. */
export function premiseRescueWorstCaseCny(promptChars: number, model: string): number {
  return worstCaseCallCny(promptChars, PREMISE_RESCUE_CONFIG.maxOutputTokens, model);
}

export { parsePremiseCheckLabel, sha256Hex as premiseRescueSha256 };
