/**
 * R423 — zero-call answer-seeded evidence headroom gate for the LoCoMo read policy.
 *
 * ## Why the read policy still abstains on answerable rows
 *
 * R422 widened both read stages to the top four turns (300 characters each) but ranked those turns
 * by shared stems with the question alone. On the 87 answerable, base-correct losses of the R418
 * abstained population that ranking rarely retrieves the gold evidence turn: a question asks
 * "What martial arts has John done?" while the gold turn says "I'm doing kickboxing", so the two
 * share no content stem and the gold turn is never eligible. R423 measures, with no model call, a
 * single-variable retrieval change: seed the ranking with the base answer's stems as well as the
 * question's stems, so the turn that carries the claimed content surfaces and the unchanged
 * attribution rubric can decide whether the named participant actually said it.
 *
 * ## What the gate reads
 *
 * The gate replays the 434 rows R422 re-probed (the R418 abstained population: 87 answerable
 * base-correct loss candidates, 251 adversarial base-wrong gain candidates, 96 neutral rows) and
 * counts, per stratum, whether an evidence turn of the row is inside the current question-only
 * selection and inside the answer-seeded selection. Selection is the registered 4 turns x 300
 * characters with question stems weighted 1 and answer stems weighted 2; an abstention-like base
 * answer contributes no stems. The probe plan prices the 434 seeded check prompts (unchanged
 * product wording) plus at most 434 attribution-strict rescue prompts: 868 calls, 2.5924 CNY worst
 * case at the peak rate card, inside the 900-call / 3 CNY ceiling, expected 0.30-0.70 CNY.
 *
 * ## What it is not
 *
 * The gate makes no model call and cannot say whether the model will change a label when the gold
 * turn is shown. Evidence visibility is a lexical proxy for presence, not a correctness guarantee.
 * Category 5 rows carry the swapped-attribution turn as their evidence id, so their visibility
 * counts measure whether the prompt still shows the attribution witness, not whether abstaining is
 * correct.
 */
import { createHash } from 'node:crypto';
import { contentWords } from '../memory/polarity-read.js';
import { premiseRescueNamedSpeakers } from '../memory/premise-rescue.js';
import { stemToken } from '../protocol/index.js';
import { type LocomoPackTurn } from './memory-locomo-premise-gate.js';

export const READ_POLICY_SEEDED_HEADROOM_SCHEMA =
  'microglia.memory-locomo-read-policy-seeded-headroom/1';
export const READ_POLICY_SEEDED_HEADROOM_METRIC = 'memory-locomo-read-policy@answer-seeded-headroom/1';

export const READ_POLICY_SEEDED_CATEGORIES = [1, 2, 3, 4, 5] as const;
export type ReadPolicySeededCategory = (typeof READ_POLICY_SEEDED_CATEGORIES)[number];
export const READ_POLICY_SEEDED_STRATA = ['loss', 'gain', 'neutral'] as const;
export type ReadPolicySeededStratum = (typeof READ_POLICY_SEEDED_STRATA)[number];

export type ReadPolicySeededLimits = {
  readonly checkTurns: number;
  readonly rescueTurns: number;
  readonly turnChars: number;
  readonly questionWeight: number;
  readonly answerWeight: number;
};

/** The evidence shape and query weights R423 registers for the answer-seeded probe. */
export const READ_POLICY_SEEDED_LIMITS: ReadPolicySeededLimits = {
  checkTurns: 4,
  rescueTurns: 4,
  turnChars: 300,
  questionWeight: 1,
  answerWeight: 2,
};

/** A base answer that abstains by itself carries no content to seed the ranking with. */
export const READ_POLICY_SEEDED_ABSTENTION = /^\s*(?:not mentioned|no information|unknown|unanswerable|no answer|none|n\/a)\b/i;

export type ReadPolicySeededHeadroomConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly readPolicy: 'premise-rescue';
  readonly splitTasks: number;
  readonly baseCorrect: number;
  readonly stagedFinalCorrect: number;
  readonly previousFinalCorrect: number;
  readonly flaggedTasks: number;
  readonly probeRows: number;
  readonly probeLossCandidates: number;
  readonly probeGainCandidates: number;
  readonly probeNeutral: number;
  readonly checkTurns: number;
  readonly rescueTurns: number;
  readonly turnChars: number;
  readonly questionWeight: number;
  readonly answerWeight: number;
  readonly probeMaxCalls: number;
  readonly probeCeilingCalls: number;
  readonly probeCeilingCny: number;
  readonly probeExpectedCnyLow: number;
  readonly probeExpectedCnyHigh: number;
  readonly lossesReductionTarget: number;
  readonly lossesHalvedTarget: number;
  readonly maxAnswerableLossShare: number;
  readonly mcnemarAlpha: number;
  readonly unparsedRateBound: number;
  readonly netGainAtLeast: number;
  readonly sotaReferenceAccuracy: number;
};

export const READ_POLICY_SEEDED_CONFIG: ReadPolicySeededHeadroomConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  readPolicy: 'premise-rescue',
  splitTasks: 1986,
  baseCorrect: 1031,
  stagedFinalCorrect: 1195,
  previousFinalCorrect: 1219,
  flaggedTasks: 667,
  probeRows: 434,
  probeLossCandidates: 87,
  probeGainCandidates: 251,
  probeNeutral: 96,
  checkTurns: 4,
  rescueTurns: 4,
  turnChars: 300,
  questionWeight: 1,
  answerWeight: 2,
  probeMaxCalls: 868,
  probeCeilingCalls: 900,
  probeCeilingCny: 3,
  probeExpectedCnyLow: 0.3,
  probeExpectedCnyHigh: 0.7,
  lossesReductionTarget: 50,
  lossesHalvedTarget: 30,
  maxAnswerableLossShare: 0.2,
  mcnemarAlpha: 0.001,
  unparsedRateBound: 0.01,
  netGainAtLeast: 164,
  sotaReferenceAccuracy: 0.947,
};

export const READ_POLICY_SEEDED_LIMITATIONS: readonly string[] = [
  'the gate replays the 434 R422 re-probed rows and their rendered packs; it makes no model, embedding or network call',
  'evidence visibility is a lexical proxy for presence under the registered selection and does not predict the model label',
  'category 5 rows carry the swapped-attribution turn as their evidence id, so their counts measure whether the attribution witness stays visible rather than whether abstaining is correct',
  'the worst-case cost is the peak-rate bound over the seeded prompts; the expected range is an estimate, not a bill, and the ceiling is enforced per call by the probe client',
];

function stemsOf(text: string): readonly string[] {
  return contentWords(text).map((word) => stemToken(word));
}

export type ReadPolicySeededOptions = {
  readonly namedOnly: boolean;
  readonly checkTurns: number;
  readonly rescueTurns: number;
  readonly turnChars: number;
  readonly questionWeight: number;
  readonly answerWeight: number;
};

/**
 * Rank the pack's turns by shared stemmed question and answer words, keep the named participant's
 * turns only when asked, and truncate to the stage's turn limit and character cap. Ties keep
 * document order, a turn must share at least one stem to be eligible, and participant name stems
 * are removed from both query sides so a name cannot rank a turn by itself. An abstention-like
 * base answer contributes no stems.
 */
export function selectSeededEvidence(
  turns: readonly LocomoPackTurn[],
  question: string,
  answer: string,
  speakers: readonly string[],
  options: ReadPolicySeededOptions,
): readonly LocomoPackTurn[] {
  const named = premiseRescueNamedSpeakers(question, speakers);
  const namedLower = new Set(named.map((name) => name.toLowerCase()));
  const speakerStems = new Set(speakers.flatMap((name) => stemsOf(name)));
  const questionTerms = new Set(
    [...new Set(stemsOf(question))].filter((term) => !speakerStems.has(term)),
  );
  const answerTerms = new Set(
    READ_POLICY_SEEDED_ABSTENTION.test(answer)
      ? []
      : [...new Set(stemsOf(answer))].filter((term) => !speakerStems.has(term)),
  );
  const scored = turns.map((turn, index) => {
    const turnTerms = new Set(stemsOf(turn.text));
    let questionOverlap = 0;
    for (const term of questionTerms) if (turnTerms.has(term)) questionOverlap += 1;
    let answerOverlap = 0;
    for (const term of answerTerms) if (turnTerms.has(term)) answerOverlap += 1;
    return {
      turn,
      index,
      score: options.questionWeight * questionOverlap + options.answerWeight * answerOverlap,
      named: namedLower.has(turn.speaker.toLowerCase()),
    };
  });
  const limit = options.namedOnly ? options.rescueTurns : options.checkTurns;
  return scored
    .filter((entry) => entry.score > 0 && (!options.namedOnly || entry.named))
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .slice(0, limit)
    .map((entry) => ({
      speaker: entry.turn.speaker,
      text:
        entry.turn.text.length > options.turnChars
          ? entry.turn.text.slice(0, options.turnChars)
          : entry.turn.text,
    }));
}

/** The seeded check evidence: any speaker, top four turns, 300 characters each. */
export function selectSeededCheckEvidence(
  turns: readonly LocomoPackTurn[],
  question: string,
  answer: string,
  speakers: readonly string[],
  limits: ReadPolicySeededLimits = READ_POLICY_SEEDED_LIMITS,
): readonly LocomoPackTurn[] {
  return selectSeededEvidence(turns, question, answer, speakers, {
    namedOnly: false,
    ...limits,
  });
}

/** The seeded rescue evidence: the question's named participant only, same limits. */
export function selectSeededRescueEvidence(
  turns: readonly LocomoPackTurn[],
  question: string,
  answer: string,
  speakers: readonly string[],
  limits: ReadPolicySeededLimits = READ_POLICY_SEEDED_LIMITS,
): readonly LocomoPackTurn[] {
  return selectSeededEvidence(turns, question, answer, speakers, {
    namedOnly: true,
    ...limits,
  });
}

/**
 * The attribution-strict rescue prompt R423 registers. The R404 rescue wording accepted any turn
 * that "mentions or addresses" the topic "even indirectly"; with answer-seeded evidence that lets
 * a named participant's reaction to another person's story count as support. This prompt asks for
 * the same attribution the check already asks for: the named participant doing or saying it.
 */
export function buildAttributionRescuePrompt(
  question: string,
  evidence: readonly LocomoPackTurn[],
  speakers: readonly string[],
): string {
  const named = premiseRescueNamedSpeakers(question, speakers);
  const names = named.length === 0 ? 'the participant named in the question' : named.join(' and ');
  const lines = [
    `You check whether remembered conversation turns spoken by ${names} support the premise of a question that names ${names}.`,
    `Turns spoken by ${names}:`,
    ...(evidence.length === 0
      ? ['(no turn spoken by the named participant shares a content word with the question or answer)']
      : evidence.map((turn, index) => `${String(index + 1)}. ${turn.speaker}: ${turn.text}`)),
    `Question: ${question}`,
    `Answer SUPPORTED only if these turns show ${names} doing or saying what the question asks about. Answer UNSUPPORTED if the turns only react to or discuss the topic without showing ${names} doing it, or if they do not address it.`,
    'Reply with one word only: SUPPORTED or UNSUPPORTED.',
  ];
  return lines.join('\n');
}

export type ReadPolicySeededRow = {
  readonly id: string;
  readonly category: ReadPolicySeededCategory;
  readonly adversarial: boolean;
  readonly baseCorrect: boolean;
  readonly inPack: boolean;
  readonly currentCheck: boolean;
  readonly currentRescue: boolean;
  readonly seededCheck: boolean;
  readonly seededRescue: boolean;
  readonly checkPromptChars: number;
  readonly rescuePromptChars: number;
};

export type ReadPolicySeededSource = {
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type ReadPolicySeededProbe = {
  readonly rows: number;
  readonly maxCalls: number;
  readonly checkPromptChars: number;
  readonly rescuePromptChars: number;
  readonly maxCheckPromptChars: number;
  readonly maxRescuePromptChars: number;
  readonly worstCaseCny: number;
  readonly ceilingCalls: number;
  readonly ceilingCny: number;
  readonly expectedCnyLow: number;
  readonly expectedCnyHigh: number;
};

export type ReadPolicySeededInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ReadPolicySeededHeadroomConfig;
  readonly sources: readonly ReadPolicySeededSource[];
  readonly probe: ReadPolicySeededProbe;
  readonly rows: readonly ReadPolicySeededRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type ReadPolicySeededStratumReading = {
  readonly n: number;
  readonly inPack: number;
  readonly currentCheck: number;
  readonly currentRescue: number;
  readonly currentEither: number;
  readonly seededCheck: number;
  readonly seededRescue: number;
  readonly seededEither: number;
};

export type ReadPolicySeededReadings = {
  readonly n: number;
  readonly counts: Readonly<Record<ReadPolicySeededStratum, number>>;
  readonly visibility: Readonly<Record<ReadPolicySeededStratum, ReadPolicySeededStratumReading>>;
  readonly probe: ReadPolicySeededProbe;
  readonly thresholds: {
    readonly lossesReductionTarget: number;
    readonly lossesHalvedTarget: number;
    readonly maxAnswerableLossShare: number;
    readonly mcnemarAlpha: number;
    readonly unparsedRateBound: number;
    readonly netGainAtLeast: number;
  };
  readonly previousFinalCorrect: number;
  readonly sotaGapPp: number;
};

export type ReadPolicySeededVerdicts = {
  readonly rowsAlignWithR422: boolean;
  readonly lossEvidenceInPack: boolean;
  readonly gainEvidenceInPack: boolean;
  readonly seededCoversMoreLosses: boolean;
  readonly seededRetainsGainWitnesses: boolean;
  readonly probePlanMatchesAbstained: boolean;
  readonly probeWorstCaseWithinCeiling: boolean;
  readonly probeExpectedRangeWithinCeiling: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryReadPolicySeededHeadroomRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ReadPolicySeededHeadroomConfig;
  readonly sources: readonly ReadPolicySeededSource[];
  readonly probe: ReadPolicySeededProbe;
  readonly rows: readonly ReadPolicySeededRow[];
  readonly readings: ReadPolicySeededReadings;
  readonly verdicts: ReadPolicySeededVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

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

function isCategory(value: unknown): value is ReadPolicySeededCategory {
  return typeof value === 'number' && [1, 2, 3, 4, 5].includes(value);
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function requireStrings(value: unknown, label: string): void {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${label} must be a list of strings`);
  }
}

function validateConfig(raw: unknown): ReadPolicySeededHeadroomConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (value['lane'] !== READ_POLICY_SEEDED_CONFIG.lane) {
    throw new RangeError(`config.lane must be ${READ_POLICY_SEEDED_CONFIG.lane}`);
  }
  if (typeof value['arm'] !== 'string' || value['arm'] === '') {
    throw new RangeError('config.arm must be a non-empty string');
  }
  if (value['readPolicy'] !== READ_POLICY_SEEDED_CONFIG.readPolicy) {
    throw new RangeError(`config.readPolicy must be ${READ_POLICY_SEEDED_CONFIG.readPolicy}`);
  }
  for (const field of [
    'splitTasks',
    'baseCorrect',
    'stagedFinalCorrect',
    'previousFinalCorrect',
    'flaggedTasks',
    'probeRows',
    'probeLossCandidates',
    'probeGainCandidates',
    'probeNeutral',
    'checkTurns',
    'rescueTurns',
    'turnChars',
    'questionWeight',
    'answerWeight',
    'probeMaxCalls',
    'probeCeilingCalls',
    'probeCeilingCny',
    'probeExpectedCnyLow',
    'probeExpectedCnyHigh',
    'lossesReductionTarget',
    'lossesHalvedTarget',
    'maxAnswerableLossShare',
    'mcnemarAlpha',
    'unparsedRateBound',
    'netGainAtLeast',
    'sotaReferenceAccuracy',
  ] as const) {
    if (value[field] !== READ_POLICY_SEEDED_CONFIG[field]) {
      throw new RangeError(`config.${field} does not match the registered seeded headroom constants`);
    }
  }
  return { ...(value as unknown as ReadPolicySeededHeadroomConfig) };
}

function validateProbe(raw: unknown): ReadPolicySeededProbe {
  if (raw === null || typeof raw !== 'object') throw new RangeError('probe must be an object');
  const value = raw as Record<string, unknown>;
  for (const field of [
    'rows',
    'maxCalls',
    'checkPromptChars',
    'rescuePromptChars',
    'maxCheckPromptChars',
    'maxRescuePromptChars',
    'ceilingCalls',
  ] as const) {
    if (!isNonNegativeInteger(value[field])) throw new RangeError(`probe.${field} must be a non-negative integer`);
  }
  for (const field of ['worstCaseCny', 'ceilingCny', 'expectedCnyLow', 'expectedCnyHigh'] as const) {
    if (typeof value[field] !== 'number' || !((value[field] as number) >= 0)) {
      throw new RangeError(`probe.${field} must be a non-negative number`);
    }
  }
  const checkChars = value['checkPromptChars'] as number;
  const rescueChars = value['rescuePromptChars'] as number;
  if ((value['maxCheckPromptChars'] as number) > checkChars || (value['maxRescuePromptChars'] as number) > rescueChars) {
    throw new RangeError('probe maximum prompt length exceeds the summed prompt length');
  }
  if ((value['expectedCnyLow'] as number) > (value['expectedCnyHigh'] as number)) {
    throw new RangeError('probe expected cost range is inverted');
  }
  return {
    rows: value['rows'] as number,
    maxCalls: value['maxCalls'] as number,
    checkPromptChars: checkChars,
    rescuePromptChars: rescueChars,
    maxCheckPromptChars: value['maxCheckPromptChars'] as number,
    maxRescuePromptChars: value['maxRescuePromptChars'] as number,
    worstCaseCny: value['worstCaseCny'] as number,
    ceilingCalls: value['ceilingCalls'] as number,
    ceilingCny: value['ceilingCny'] as number,
    expectedCnyLow: value['expectedCnyLow'] as number,
    expectedCnyHigh: value['expectedCnyHigh'] as number,
  };
}

function validateRow(raw: unknown): ReadPolicySeededRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  const id = value['id'];
  if (typeof id !== 'string' || id === '') throw new RangeError('row.id must be a non-empty string');
  if (!isCategory(value['category'])) throw new RangeError(`row ${id} has no category 1..5`);
  const category = value['category'];
  if (!isBoolean(value['adversarial'])) throw new RangeError(`row ${id} has no adversarial flag`);
  if (value['adversarial'] !== (category === 5)) throw new RangeError(`row ${id} adversarial must follow category 5`);
  if (!isBoolean(value['baseCorrect'])) throw new RangeError(`row ${id} has no baseCorrect flag`);
  for (const field of ['inPack', 'currentCheck', 'currentRescue', 'seededCheck', 'seededRescue'] as const) {
    if (!isBoolean(value[field])) throw new RangeError(`row ${id}.${field} must be boolean`);
  }
  for (const field of ['checkPromptChars', 'rescuePromptChars'] as const) {
    if (!isNonNegativeInteger(value[field])) throw new RangeError(`row ${id}.${field} must be a non-negative integer`);
  }
  return {
    id,
    category,
    adversarial: value['adversarial'],
    baseCorrect: value['baseCorrect'],
    inPack: value['inPack'] as boolean,
    currentCheck: value['currentCheck'] as boolean,
    currentRescue: value['currentRescue'] as boolean,
    seededCheck: value['seededCheck'] as boolean,
    seededRescue: value['seededRescue'] as boolean,
    checkPromptChars: value['checkPromptChars'] as number,
    rescuePromptChars: value['rescuePromptChars'] as number,
  };
}

export function validateReadPolicySeededInput(input: ReadPolicySeededInput, expectedSha: string): void {
  if (input.schema !== READ_POLICY_SEEDED_HEADROOM_SCHEMA) {
    throw new RangeError(`schema must be ${READ_POLICY_SEEDED_HEADROOM_SCHEMA}`);
  }
  if (input.source.sha256 !== expectedSha || !SHA256.test(input.source.sha256)) {
    throw new RangeError('source.sha256 does not match the fixture bytes');
  }
  validateConfig(input.config);
  validateProbe(input.probe);
  requireStrings(input.reference, 'reference');
  requireStrings(input.notes, 'notes');
  if (!Array.isArray(input.sources) || input.sources.length === 0) {
    throw new RangeError('sources must name at least one source record');
  }
  for (const source of input.sources) {
    if (
      typeof source.record !== 'string' ||
      !SHA256.test(source.recordSha256) ||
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

function stratumOf(row: ReadPolicySeededRow): ReadPolicySeededStratum {
  if (row.baseCorrect && !row.adversarial) return 'loss';
  if (!row.baseCorrect && row.adversarial) return 'gain';
  return 'neutral';
}

function stratumReadingOf(rows: readonly ReadPolicySeededRow[], stratum: ReadPolicySeededStratum): ReadPolicySeededStratumReading {
  const selected = rows.filter((row) => stratumOf(row) === stratum);
  const count = (pick: (row: ReadPolicySeededRow) => boolean): number => selected.filter(pick).length;
  return {
    n: selected.length,
    inPack: count((row) => row.inPack),
    currentCheck: count((row) => row.currentCheck),
    currentRescue: count((row) => row.currentRescue),
    currentEither: count((row) => row.currentCheck || row.currentRescue),
    seededCheck: count((row) => row.seededCheck),
    seededRescue: count((row) => row.seededRescue),
    seededEither: count((row) => row.seededCheck || row.seededRescue),
  };
}

function readingsOf(input: ReadPolicySeededInput): ReadPolicySeededReadings {
  const rows = input.rows;
  const counts = {} as Record<ReadPolicySeededStratum, number>;
  const visibility = {} as Record<ReadPolicySeededStratum, ReadPolicySeededStratumReading>;
  for (const stratum of READ_POLICY_SEEDED_STRATA) {
    const reading = stratumReadingOf(rows, stratum);
    counts[stratum] = reading.n;
    visibility[stratum] = reading;
  }
  return {
    n: rows.length,
    counts,
    visibility,
    probe: { ...input.probe },
    thresholds: {
      lossesReductionTarget: input.config.lossesReductionTarget,
      lossesHalvedTarget: input.config.lossesHalvedTarget,
      maxAnswerableLossShare: input.config.maxAnswerableLossShare,
      mcnemarAlpha: input.config.mcnemarAlpha,
      unparsedRateBound: input.config.unparsedRateBound,
      netGainAtLeast: input.config.netGainAtLeast,
    },
    previousFinalCorrect: input.config.previousFinalCorrect,
    sotaGapPp: round4(
      (input.config.sotaReferenceAccuracy - input.config.previousFinalCorrect / input.config.splitTasks) * 100,
    ),
  };
}

function verdictsOf(readings: ReadPolicySeededReadings): ReadPolicySeededVerdicts {
  const config = READ_POLICY_SEEDED_CONFIG;
  const counts = readings.counts;
  const visibility = readings.visibility;
  const probe = readings.probe;
  const checks = {
    rowsAlignWithR422: [
      readings.n === config.probeRows,
      counts.loss === config.probeLossCandidates,
      counts.gain === config.probeGainCandidates,
      counts.neutral === config.probeNeutral,
    ].every(Boolean),
    lossEvidenceInPack: counts.loss > 0 && visibility.loss.inPack / counts.loss >= 0.9,
    gainEvidenceInPack: counts.gain > 0 && visibility.gain.inPack / counts.gain >= 0.9,
    seededCoversMoreLosses: visibility.loss.seededEither > visibility.loss.currentEither,
    seededRetainsGainWitnesses: visibility.gain.seededCheck >= visibility.gain.currentCheck,
    probePlanMatchesAbstained: [
      probe.rows === config.probeRows,
      probe.maxCalls === config.probeMaxCalls,
      probe.ceilingCalls === config.probeCeilingCalls,
    ].every(Boolean),
    probeWorstCaseWithinCeiling: probe.worstCaseCny <= probe.ceilingCny,
    probeExpectedRangeWithinCeiling: probe.expectedCnyHigh <= probe.ceilingCny,
  };
  return { ...checks, replicationVerified: Object.values(checks).every((value) => value === true) };
}

export function buildReadPolicySeededHeadroomGate(
  input: ReadPolicySeededInput,
  expectedSha: string,
): MemoryReadPolicySeededHeadroomRecord {
  validateReadPolicySeededInput(input, expectedSha);
  const readings = readingsOf(input);
  return {
    schema: READ_POLICY_SEEDED_HEADROOM_SCHEMA,
    metric: input.metric ?? READ_POLICY_SEEDED_HEADROOM_METRIC,
    source: { ...input.source },
    config: validateConfig(input.config),
    sources: input.sources,
    probe: { ...input.probe },
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings),
    reference: input.reference,
    notes: input.notes,
    limitations: READ_POLICY_SEEDED_LIMITATIONS,
  };
}

export function checkReadPolicySeededHeadroomGate(
  record: MemoryReadPolicySeededHeadroomRecord,
  input: ReadPolicySeededInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildReadPolicySeededHeadroomGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-read-policy-seeded-headroom: the record does not recompute from its inputs');
  }
}

export function readPolicySeededHeadroomGateLines(record: MemoryReadPolicySeededHeadroomRecord): string[] {
  const readings = record.readings;
  const loss = readings.visibility.loss;
  const gain = readings.visibility.gain;
  const probe = readings.probe;
  const lines = [
    `[memory-locomo-read-policy-seeded-headroom] n=${String(readings.n)} loss=${String(readings.counts.loss)} gain=${String(readings.counts.gain)} neutral=${String(readings.counts.neutral)}`,
    `[memory-locomo-read-policy-seeded-headroom] loss inPack=${String(loss.inPack)} currentCheck=${String(loss.currentCheck)} currentRescue=${String(loss.currentRescue)} currentEither=${String(loss.currentEither)} seededCheck=${String(loss.seededCheck)} seededRescue=${String(loss.seededRescue)} seededEither=${String(loss.seededEither)}`,
    `[memory-locomo-read-policy-seeded-headroom] gain inPack=${String(gain.inPack)} currentCheck=${String(gain.currentCheck)} currentRescue=${String(gain.currentRescue)} seededCheck=${String(gain.seededCheck)} seededRescue=${String(gain.seededRescue)}`,
    `[memory-locomo-read-policy-seeded-headroom] probe rows=${String(probe.rows)} maxCalls=${String(probe.maxCalls)} checkChars=${String(probe.checkPromptChars)} rescueChars=${String(probe.rescuePromptChars)} worstCaseCny=${probe.worstCaseCny.toFixed(4)} ceilingCny=${probe.ceilingCny.toFixed(2)} expectedCny=${probe.expectedCnyLow.toFixed(2)}-${probe.expectedCnyHigh.toFixed(2)}`,
    `[memory-locomo-read-policy-seeded-headroom] thresholds lossesReductionTarget=${String(readings.thresholds.lossesReductionTarget)} lossesHalvedTarget=${String(readings.thresholds.lossesHalvedTarget)} previousFinal=${String(readings.previousFinalCorrect)} sotaGapPp=${readings.sotaGapPp.toFixed(4)}`,
  ];
  const verdicts = record.verdicts;
  lines.push(
    `[memory-locomo-read-policy-seeded-headroom] verdicts rowsAlignWithR422=${String(verdicts.rowsAlignWithR422)} lossEvidenceInPack=${String(verdicts.lossEvidenceInPack)} gainEvidenceInPack=${String(verdicts.gainEvidenceInPack)} seededCoversMoreLosses=${String(verdicts.seededCoversMoreLosses)} seededRetainsGainWitnesses=${String(verdicts.seededRetainsGainWitnesses)} probePlanMatchesAbstained=${String(verdicts.probePlanMatchesAbstained)} probeWorstCaseWithinCeiling=${String(verdicts.probeWorstCaseWithinCeiling)} probeExpectedRangeWithinCeiling=${String(verdicts.probeExpectedRangeWithinCeiling)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export { sha256Hex as readPolicySeededHeadroomSha256 };
