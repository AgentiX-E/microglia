/**
 * R421 — zero-call evidence headroom gate and pre-registration for the LoCoMo read-policy probe.
 *
 * ## What R420 left open
 *
 * R420 showed that the 87 policy losses (answerable, base-correct rows the read policy abstained on)
 * and the 251 policy gains (adversarial, base-wrong rows the abstention rescued) are not separable
 * by lexical signals of the recorded reply or of the pack: attestation, reply length and rescue
 * evidence counts fail in both directions. The two read stages each see at most two turns truncated
 * to 400 characters, while the pack carries tens of turns that share the question's content words.
 * Before paying for a wider-evidence probe, this gate asks with no model call:
 *
 *   - how much evidence the two stages currently see versus what the wider selection would see
 *     (top four turns, 300 characters each, any speaker for the check and the named speaker for
 *     the rescue);
 *   - whether the answer's stemmed content words are already visible to the stages on the loss
 *     stratum: 31 rows in the check evidence and 25 in the rescue evidence, against 81 whose pack
 *     contains the gold words and 47 whose wider rescue evidence would contain them;
 *   - how many loss rows the wider selection newly exposes (7 via the check, 22 via the rescue,
 *     17 via either), and what the probe costs at worst: 868 calls, 2.4947 CNY at the peak rate
 *     card, 434 probe rows, ceiling 900 calls / 3 CNY.
 *
 * The gate also registers the probe and its pass thresholds so the paid record cannot quietly move
 * them: a `precision-candidate` requires the wider policy to beat the R418 staged 1,195, keep at
 * least ten more answerable rows (losses <= 77), and stay inside the 20% per-category harm bound.
 *
 * ## What it is not
 *
 * The gate reads one committed staged record and its rendered packs; it makes no model call and
 * cannot say whether the model will change a label when the extra turns are shown. Gold-word
 * visibility is a lexical proxy for evidence presence, not a correctness guarantee, and category 5
 * has no gold words by construction, so its visibility counts are zero rather than informative.
 */
import { createHash } from 'node:crypto';

export const READ_POLICY_HEADROOM_SCHEMA = 'microglia.memory-locomo-read-policy-headroom-gate/1';
export const READ_POLICY_HEADROOM_METRIC = 'memory-locomo-read-policy@evidence-headroom/1';

export const READ_POLICY_HEADROOM_CATEGORIES = [1, 2, 3, 4, 5] as const;
export type ReadPolicyHeadroomCategory = (typeof READ_POLICY_HEADROOM_CATEGORIES)[number];
export const READ_POLICY_HEADROOM_OUTCOMES = ['outside', 'released', 'abstained'] as const;
export type ReadPolicyHeadroomOutcome = (typeof READ_POLICY_HEADROOM_OUTCOMES)[number];
export const READ_POLICY_HEADROOM_STRATA = [
  'loss',
  'gain',
  'abstainedAnswerableWrong',
  'abstainedAdversarialBaseCorrect',
  'released',
  'outside',
] as const;
export type ReadPolicyHeadroomStratum = (typeof READ_POLICY_HEADROOM_STRATA)[number];

export type ReadPolicyHeadroomConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly readPolicy: 'premise-rescue';
  readonly splitTasks: number;
  readonly baseCorrect: number;
  readonly stagedFinalCorrect: number;
  readonly flaggedTasks: number;
  readonly released: number;
  readonly abstained: number;
  readonly outside: number;
  readonly policyLoss: number;
  readonly policyGain: number;
  readonly abstainedAnswerableWrong: number;
  readonly abstainedAdversarialBaseCorrect: number;
  readonly currentCheckTurns: number;
  readonly currentRescueTurns: number;
  readonly currentTurnChars: number;
  readonly probeRows: number;
  readonly probeCheckTurns: number;
  readonly probeRescueTurns: number;
  readonly probeTurnChars: number;
  readonly probeMaxCalls: number;
  readonly probeCeilingCalls: number;
  readonly probeCeilingCny: number;
  readonly probeWorstCaseCny: number;
  readonly probeExpectedCnyLow: number;
  readonly probeExpectedCnyHigh: number;
  readonly lossReductionTarget: number;
  readonly lossHalfTarget: number;
  readonly sotaReferenceAccuracy: number;
};

export const READ_POLICY_HEADROOM_CONFIG: ReadPolicyHeadroomConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  readPolicy: 'premise-rescue',
  splitTasks: 1986,
  baseCorrect: 1031,
  stagedFinalCorrect: 1195,
  flaggedTasks: 667,
  released: 144,
  abstained: 434,
  outside: 89,
  policyLoss: 87,
  policyGain: 251,
  abstainedAnswerableWrong: 72,
  abstainedAdversarialBaseCorrect: 24,
  currentCheckTurns: 2,
  currentRescueTurns: 2,
  currentTurnChars: 400,
  probeRows: 434,
  probeCheckTurns: 4,
  probeRescueTurns: 4,
  probeTurnChars: 300,
  probeMaxCalls: 868,
  probeCeilingCalls: 900,
  probeCeilingCny: 3,
  probeWorstCaseCny: 2.4947,
  probeExpectedCnyLow: 0.4,
  probeExpectedCnyHigh: 0.9,
  lossReductionTarget: 77,
  lossHalfTarget: 43,
  sotaReferenceAccuracy: 0.947,
};

export const READ_POLICY_HEADROOM_LIMITATIONS: readonly string[] = [
  'the gate replays one committed R418 staged record and the turn features of its rendered packs; it makes no model, embedding or network call',
  'gold-word visibility is a lexical proxy for evidence presence and is measured over the wider selection the probe will read; it does not predict the model label',
  'category 5 rows carry no gold answer words by construction, so their visibility counts are zero and are reported as not informative',
  'the worst-case cost is the peak-rate bound over the wider prompts; the expected range is an estimate, not a bill, and the ceiling is enforced per call by the probe client',
];

export type ReadPolicyHeadroomRow = {
  readonly id: string;
  readonly category: ReadPolicyHeadroomCategory;
  readonly adversarial: boolean;
  readonly baseCorrect: boolean;
  readonly outcome: ReadPolicyHeadroomOutcome;
  readonly packHasGold: boolean;
  readonly namedGoldTurns: number;
  readonly anyOverlapTurns: number;
  readonly namedOverlapTurns: number;
  readonly currentCheckGold: boolean;
  readonly currentRescueGold: boolean;
  readonly widerCheckGold: boolean;
  readonly widerRescueGold: boolean;
  readonly widerCheckAddsTurn: boolean;
  readonly widerRescueAddsTurn: boolean;
};

export type ReadPolicyHeadroomSource = {
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type ReadPolicyHeadroomProbe = {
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

export type ReadPolicyHeadroomInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ReadPolicyHeadroomConfig;
  readonly sources: readonly ReadPolicyHeadroomSource[];
  readonly probe: ReadPolicyHeadroomProbe;
  readonly rows: readonly ReadPolicyHeadroomRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type ReadPolicyHeadroomStratumReading = {
  readonly n: number;
  readonly packHasGold: number;
  readonly currentCheckGold: number;
  readonly currentRescueGold: number;
  readonly widerCheckGold: number;
  readonly widerRescueGold: number;
  readonly widerCheckAddsTurn: number;
  readonly widerRescueAddsTurn: number;
};

export type ReadPolicyHeadroomReadings = {
  readonly n: number;
  readonly counts: Readonly<Record<ReadPolicyHeadroomStratum, number>>;
  readonly strata: Readonly<Record<ReadPolicyHeadroomStratum, ReadPolicyHeadroomStratumReading>>;
  readonly loss: {
    readonly packHasGold: number;
    readonly currentVisible: number;
    readonly widerVisible: number;
    readonly newlyVisibleCheck: number;
    readonly newlyVisibleRescue: number;
    readonly newlyVisibleEither: number;
    readonly unseenEvenWider: number;
  };
  readonly probe: ReadPolicyHeadroomProbe;
  readonly thresholds: {
    readonly lossReductionTarget: number;
    readonly lossHalfTarget: number;
  };
  readonly sotaGapPp: number;
};

export type ReadPolicyHeadroomVerdicts = {
  readonly rowsAlignWithStaged: boolean;
  readonly goldVisibleInPackForLoss: boolean;
  readonly widerEvidenceExpandsCoverage: boolean;
  readonly lossHeadroomAboveTenRows: boolean;
  readonly gainStratumHasNoGold: boolean;
  readonly probePlanMatchesAbstained: boolean;
  readonly probeWorstCaseWithinCeiling: boolean;
  readonly probeExpectedRangeWithinCeiling: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryReadPolicyHeadroomRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ReadPolicyHeadroomConfig;
  readonly sources: readonly ReadPolicyHeadroomSource[];
  readonly probe: ReadPolicyHeadroomProbe;
  readonly rows: readonly ReadPolicyHeadroomRow[];
  readonly readings: ReadPolicyHeadroomReadings;
  readonly verdicts: ReadPolicyHeadroomVerdicts;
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

function isCategory(value: unknown): value is ReadPolicyHeadroomCategory {
  return typeof value === 'number' && [1, 2, 3, 4, 5].includes(value);
}

function isOutcome(value: unknown): value is ReadPolicyHeadroomOutcome {
  return value === 'outside' || value === 'released' || value === 'abstained';
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function requireStrings(value: unknown, label: string): void {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${label} must be a list of strings`);
  }
}

function validateConfig(raw: unknown): ReadPolicyHeadroomConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (value['lane'] !== READ_POLICY_HEADROOM_CONFIG.lane) {
    throw new RangeError(`config.lane must be ${READ_POLICY_HEADROOM_CONFIG.lane}`);
  }
  if (typeof value['arm'] !== 'string' || value['arm'] === '') {
    throw new RangeError('config.arm must be a non-empty string');
  }
  if (value['readPolicy'] !== READ_POLICY_HEADROOM_CONFIG.readPolicy) {
    throw new RangeError(`config.readPolicy must be ${READ_POLICY_HEADROOM_CONFIG.readPolicy}`);
  }
  const numeric = [
    'splitTasks',
    'baseCorrect',
    'stagedFinalCorrect',
    'flaggedTasks',
    'released',
    'abstained',
    'outside',
    'policyLoss',
    'policyGain',
    'abstainedAnswerableWrong',
    'abstainedAdversarialBaseCorrect',
    'currentCheckTurns',
    'currentRescueTurns',
    'currentTurnChars',
    'probeRows',
    'probeCheckTurns',
    'probeRescueTurns',
    'probeTurnChars',
    'probeMaxCalls',
    'probeCeilingCalls',
    'probeCeilingCny',
    'probeWorstCaseCny',
    'probeExpectedCnyLow',
    'probeExpectedCnyHigh',
    'lossReductionTarget',
    'lossHalfTarget',
    'sotaReferenceAccuracy',
  ] as const;
  for (const field of numeric) {
    if (value[field] !== READ_POLICY_HEADROOM_CONFIG[field]) {
      throw new RangeError(`config.${field} does not match the registered headroom constants`);
    }
  }
  return { ...(value as unknown as ReadPolicyHeadroomConfig) };
}

function validateProbe(raw: unknown): ReadPolicyHeadroomProbe {
  if (raw === null || typeof raw !== 'object') throw new RangeError('probe must be an object');
  const value = raw as Record<string, unknown>;
  const integers = [
    'rows',
    'maxCalls',
    'checkPromptChars',
    'rescuePromptChars',
    'maxCheckPromptChars',
    'maxRescuePromptChars',
    'ceilingCalls',
  ] as const;
  for (const field of integers) {
    if (!isNonNegativeInteger(value[field])) throw new RangeError(`probe.${field} must be a non-negative integer`);
  }
  const numbers = ['worstCaseCny', 'ceilingCny', 'expectedCnyLow', 'expectedCnyHigh'] as const;
  for (const field of numbers) {
    if (typeof value[field] !== 'number' || !(value[field] as number >= 0)) {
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

function validateRow(raw: unknown): ReadPolicyHeadroomRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  const id = value['id'];
  if (typeof id !== 'string' || id === '') throw new RangeError('row.id must be a non-empty string');
  if (!isCategory(value['category'])) throw new RangeError(`row ${id} has no category 1..5`);
  const category = value['category'];
  if (!isBoolean(value['adversarial'])) throw new RangeError(`row ${id} has no adversarial flag`);
  if (value['adversarial'] !== (category === 5)) throw new RangeError(`row ${id} adversarial must follow category 5`);
  if (!isBoolean(value['baseCorrect'])) throw new RangeError(`row ${id} has no baseCorrect flag`);
  if (!isOutcome(value['outcome'])) throw new RangeError(`row ${id} has no known outcome`);
  for (const field of [
    'packHasGold',
    'currentCheckGold',
    'currentRescueGold',
    'widerCheckGold',
    'widerRescueGold',
    'widerCheckAddsTurn',
    'widerRescueAddsTurn',
  ] as const) {
    if (!isBoolean(value[field])) throw new RangeError(`row ${id}.${field} must be boolean`);
  }
  for (const field of ['namedGoldTurns', 'anyOverlapTurns', 'namedOverlapTurns'] as const) {
    if (!isNonNegativeInteger(value[field])) throw new RangeError(`row ${id}.${field} must be a non-negative integer`);
  }
  if ((value['namedOverlapTurns'] as number) > (value['anyOverlapTurns'] as number)) {
    throw new RangeError(`row ${id} named overlap turns exceed all overlap turns`);
  }
  return {
    id,
    category,
    adversarial: value['adversarial'],
    baseCorrect: value['baseCorrect'],
    outcome: value['outcome'],
    packHasGold: value['packHasGold'] as boolean,
    namedGoldTurns: value['namedGoldTurns'] as number,
    anyOverlapTurns: value['anyOverlapTurns'] as number,
    namedOverlapTurns: value['namedOverlapTurns'] as number,
    currentCheckGold: value['currentCheckGold'] as boolean,
    currentRescueGold: value['currentRescueGold'] as boolean,
    widerCheckGold: value['widerCheckGold'] as boolean,
    widerRescueGold: value['widerRescueGold'] as boolean,
    widerCheckAddsTurn: value['widerCheckAddsTurn'] as boolean,
    widerRescueAddsTurn: value['widerRescueAddsTurn'] as boolean,
  };
}

export function validateReadPolicyHeadroomInput(input: ReadPolicyHeadroomInput, expectedSha: string): void {
  if (input.schema !== READ_POLICY_HEADROOM_SCHEMA) {
    throw new RangeError(`schema must be ${READ_POLICY_HEADROOM_SCHEMA}`);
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

function stratumRows(rows: readonly ReadPolicyHeadroomRow[], stratum: ReadPolicyHeadroomStratum): readonly ReadPolicyHeadroomRow[] {
  switch (stratum) {
    case 'loss':
      return rows.filter((row) => row.outcome === 'abstained' && !row.adversarial && row.baseCorrect);
    case 'gain':
      return rows.filter((row) => row.outcome === 'abstained' && row.adversarial && !row.baseCorrect);
    case 'abstainedAnswerableWrong':
      return rows.filter((row) => row.outcome === 'abstained' && !row.adversarial && !row.baseCorrect);
    case 'abstainedAdversarialBaseCorrect':
      return rows.filter((row) => row.outcome === 'abstained' && row.adversarial && row.baseCorrect);
    case 'released':
      return rows.filter((row) => row.outcome === 'released');
    case 'outside':
      return rows.filter((row) => row.outcome === 'outside');
  }
}

function stratumReadingOf(selected: readonly ReadPolicyHeadroomRow[]): ReadPolicyHeadroomStratumReading {
  const count = (pick: (row: ReadPolicyHeadroomRow) => boolean): number => selected.filter(pick).length;
  return {
    n: selected.length,
    packHasGold: count((row) => row.packHasGold),
    currentCheckGold: count((row) => row.currentCheckGold),
    currentRescueGold: count((row) => row.currentRescueGold),
    widerCheckGold: count((row) => row.widerCheckGold),
    widerRescueGold: count((row) => row.widerRescueGold),
    widerCheckAddsTurn: count((row) => row.widerCheckAddsTurn),
    widerRescueAddsTurn: count((row) => row.widerRescueAddsTurn),
  };
}

function readingsOf(input: ReadPolicyHeadroomInput): ReadPolicyHeadroomReadings {
  const rows = input.rows;
  const counts = {} as Record<ReadPolicyHeadroomStratum, number>;
  const strata = {} as Record<ReadPolicyHeadroomStratum, ReadPolicyHeadroomStratumReading>;
  for (const name of READ_POLICY_HEADROOM_STRATA) {
    const selected = stratumRows(rows, name);
    counts[name] = selected.length;
    strata[name] = stratumReadingOf(selected);
  }
  const lossRows = stratumRows(rows, 'loss');
  const loss = {
    packHasGold: lossRows.filter((row) => row.packHasGold).length,
    currentVisible: lossRows.filter((row) => row.currentCheckGold || row.currentRescueGold).length,
    widerVisible: lossRows.filter((row) => row.widerCheckGold || row.widerRescueGold).length,
    newlyVisibleCheck: lossRows.filter((row) => row.widerCheckGold && !row.currentCheckGold).length,
    newlyVisibleRescue: lossRows.filter((row) => row.widerRescueGold && !row.currentRescueGold).length,
    newlyVisibleEither: lossRows.filter(
      (row) => (row.widerCheckGold || row.widerRescueGold) && !(row.currentCheckGold || row.currentRescueGold),
    ).length,
    unseenEvenWider: lossRows.filter((row) => !row.widerCheckGold && !row.widerRescueGold).length,
  };
  return {
    n: rows.length,
    counts,
    strata,
    loss,
    probe: { ...input.probe },
    thresholds: {
      lossReductionTarget: input.config.lossReductionTarget,
      lossHalfTarget: input.config.lossHalfTarget,
    },
    sotaGapPp: round4((input.config.sotaReferenceAccuracy - input.config.stagedFinalCorrect / input.config.splitTasks) * 100),
  };
}

function verdictsOf(readings: ReadPolicyHeadroomReadings): ReadPolicyHeadroomVerdicts {
  const config = READ_POLICY_HEADROOM_CONFIG;
  const counts = readings.counts;
  const loss = readings.loss;
  const probe = readings.probe;
  const checks = {
    rowsAlignWithStaged: [
      readings.n === config.flaggedTasks,
      counts.released === config.released,
      counts.loss === config.policyLoss,
      counts.gain === config.policyGain,
      counts.abstainedAnswerableWrong === config.abstainedAnswerableWrong,
      counts.abstainedAdversarialBaseCorrect === config.abstainedAdversarialBaseCorrect,
      counts.outside === config.outside,
    ].every(Boolean),
    goldVisibleInPackForLoss: counts.loss > 0 && readings.strata.loss.packHasGold / counts.loss >= 0.8,
    widerEvidenceExpandsCoverage: loss.widerVisible > loss.currentVisible,
    lossHeadroomAboveTenRows: loss.newlyVisibleEither >= 10,
    gainStratumHasNoGold: readings.strata.gain.packHasGold === 0,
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

export function buildReadPolicyHeadroomGate(
  input: ReadPolicyHeadroomInput,
  expectedSha: string,
): MemoryReadPolicyHeadroomRecord {
  validateReadPolicyHeadroomInput(input, expectedSha);
  const readings = readingsOf(input);
  return {
    schema: READ_POLICY_HEADROOM_SCHEMA,
    metric: input.metric ?? READ_POLICY_HEADROOM_METRIC,
    source: { ...input.source },
    config: validateConfig(input.config),
    sources: input.sources,
    probe: { ...input.probe },
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings),
    reference: input.reference,
    notes: input.notes,
    limitations: READ_POLICY_HEADROOM_LIMITATIONS,
  };
}

export function checkReadPolicyHeadroomGate(
  record: MemoryReadPolicyHeadroomRecord,
  input: ReadPolicyHeadroomInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildReadPolicyHeadroomGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-read-policy-headroom: the record does not recompute from its inputs');
  }
}

export function readPolicyHeadroomGateLines(record: MemoryReadPolicyHeadroomRecord): string[] {
  const readings = record.readings;
  const loss = readings.loss;
  const probe = readings.probe;
  const lines = [
    `[memory-locomo-read-policy-headroom] n=${String(readings.n)} loss=${String(readings.counts.loss)} gain=${String(readings.counts.gain)} abstainedAnswerableWrong=${String(readings.counts.abstainedAnswerableWrong)} released=${String(readings.counts.released)} outside=${String(readings.counts.outside)}`,
    `[memory-locomo-read-policy-headroom] loss gold packHasGold=${String(readings.strata.loss.packHasGold)} currentCheck=${String(readings.strata.loss.currentCheckGold)} currentRescue=${String(readings.strata.loss.currentRescueGold)} widerCheck=${String(readings.strata.loss.widerCheckGold)} widerRescue=${String(readings.strata.loss.widerRescueGold)}`,
    `[memory-locomo-read-policy-headroom] headroom currentVisible=${String(loss.currentVisible)} widerVisible=${String(loss.widerVisible)} newlyCheck=${String(loss.newlyVisibleCheck)} newlyRescue=${String(loss.newlyVisibleRescue)} newlyEither=${String(loss.newlyVisibleEither)} unseenEvenWider=${String(loss.unseenEvenWider)}`,
    `[memory-locomo-read-policy-headroom] probe rows=${String(probe.rows)} maxCalls=${String(probe.maxCalls)} checkChars=${String(probe.checkPromptChars)} rescueChars=${String(probe.rescuePromptChars)} worstCaseCny=${probe.worstCaseCny.toFixed(4)} ceilingCny=${probe.ceilingCny.toFixed(2)} expectedCny=${probe.expectedCnyLow.toFixed(2)}-${probe.expectedCnyHigh.toFixed(2)}`,
    `[memory-locomo-read-policy-headroom] thresholds lossReductionTarget=${String(readings.thresholds.lossReductionTarget)} lossHalfTarget=${String(readings.thresholds.lossHalfTarget)} sotaGapPp=${readings.sotaGapPp.toFixed(4)}`,
  ];
  const verdicts = record.verdicts;
  lines.push(
    `[memory-locomo-read-policy-headroom] verdicts rowsAlignWithStaged=${String(verdicts.rowsAlignWithStaged)} goldVisibleInPackForLoss=${String(verdicts.goldVisibleInPackForLoss)} widerEvidenceExpandsCoverage=${String(verdicts.widerEvidenceExpandsCoverage)} lossHeadroomAboveTenRows=${String(verdicts.lossHeadroomAboveTenRows)} gainStratumHasNoGold=${String(verdicts.gainStratumHasNoGold)} probePlanMatchesAbstained=${String(verdicts.probePlanMatchesAbstained)} probeWorstCaseWithinCeiling=${String(verdicts.probeWorstCaseWithinCeiling)} probeExpectedRangeWithinCeiling=${String(verdicts.probeExpectedRangeWithinCeiling)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export { sha256Hex as readPolicyHeadroomSha256 };
