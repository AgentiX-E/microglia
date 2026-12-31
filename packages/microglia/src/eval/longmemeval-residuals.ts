/**
 * R497: the residual census — what the `numeric` and `unretGold` classes actually are.
 *
 * R493 left two residual missing-fact classes on the eight committed LongMemEval-S arms: 42
 * answerable tasks whose only missing gold tokens are `numeric` (22/42 correct, 52.38%) and 9 whose
 * gold token sits in an answer session that was never retrieved (`unretGold`, 0/9). This round asks
 * what those two classes are made of, at zero calls, from committed bytes only.
 *
 * For `numeric` the committed baseline record, the R493 hash-only locus fixture and the R494
 * write-shadow fixture answer four questions: is the answer's session visible in the pack, is the
 * missing number a decoration twin of a numeric token that is present (`$`/`%` membership), or does
 * the answer value not appear in the pack at all, and does any write-form configuration of R494
 * recover those tasks. For `unretGold` the same fixtures answer whether the golden session is simply
 * below the 16-bullet retrieval cap (the doubled-budget configuration recovers it) or stays unseen,
 * and whether any of the eight committed arms ever answers one of the 9.
 *
 * The derived fixture stores per task only counts and booleans (no token text and no session text):
 * answer-session visibility, missing-token counts, whether the missing numeric value was recovered
 * by bounded enumeration and has a digit twin, the class each shadow configuration assigns, and
 * whether each committed arm answered the task right.
 */
export const LME_RESIDUALS_SCHEMA = 'microglia.longmemeval-residuals/1';
export const LME_RESIDUALS_METRIC = 'longmemeval-residuals@residual-class-mechanism@committed-arm/1';
export const LME_RESIDUALS_FIXTURE_SCHEMA = 'microglia.longmemeval-residuals-fixture/1';

/** The R494 shadow configuration whose class vector is the baseline (`limit` 16, `maxChars` 16,000). */
export const RESIDUAL_BASELINE_CONFIG = 'window-1600';
/** The R494 shadow configuration that doubles the pack budget (`limit` 32, `maxChars` 32,000). */
export const RESIDUAL_BUDGET_CONFIG = 'window-1600-budget32k';
/** Upper bound of the numeric-value enumeration: plain, `$`-prefixed and `%`-suffixed integers. */
export const RESIDUAL_NUMERIC_ENUM_BOUND = 200_000;

export type ResidualClass = 'numeric' | 'unretGold';

export type ResidualConfig = {
  /** Share of numeric tasks with at least one answer-session marker visible that makes visibility the rule. */
  readonly numericVisibleGate: number;
  /** Share of numeric tasks whose missing value is not a digit twin that makes the value absent. */
  readonly numericAbsentGate: number;
  /** Share of numeric tasks whose missing value has a digit twin at or below which that is a minority. */
  readonly numericDigitTwinGate: number;
  /** Largest number of the 42 numeric tasks any one shadow configuration may recover. */
  readonly numericWriteFormLimit: number;
  /** Largest cross-arm accuracy spread in pp among numeric tasks that counts as stable. */
  readonly numericArmSpreadLimitPp: number;
  /** Share of unretGold tasks the doubled-budget configuration must make visible. */
  readonly unretDepthRecoveredGate: number;
};

export type ResidualTaskRow = {
  readonly id: string;
  readonly type: string;
  readonly class: ResidualClass;
  readonly correct: boolean;
  readonly answerSessions: number;
  readonly visibleAnswerSessions: number;
  readonly tokens: number;
  readonly missingTokens: number;
  readonly missingNumeric: number;
  /** Missing numeric tokens whose value was recovered by the bounded plain/`$`/`%` enumeration. */
  readonly numericRecovered: number;
  /** True when every missing numeric token was recovered and has a digit twin in the pack. */
  readonly digitTwin: boolean;
  /** Hits (bullets) the baseline shadow configuration returned for the task. */
  readonly hits: number;
  /** Task class under each shadow configuration, in `configs` order. */
  readonly configClasses: readonly string[];
  /** Whether each committed arm answered the task right, in `arms` order. */
  readonly armCorrect: readonly boolean[];
};

export type ResidualsFixture = {
  readonly schema: string;
  readonly dataset: {
    readonly name: string;
    readonly tasks: number;
    readonly releaseSha256: string;
  };
  readonly provenance: {
    readonly locusPath: string;
    readonly locusSha256: string;
    readonly baselineRecord: string;
    readonly baselineSha256: string;
    readonly shadowFixturePath: string;
    readonly shadowFixtureSha256: string;
    readonly locusRecord: string;
    readonly locusRecordSha256: string;
  };
  readonly arms: readonly string[];
  readonly configs: readonly string[];
  /** Hits of the baseline shadow configuration; a task at or above it is capped. */
  readonly hitCap: number;
  readonly recovery: {
    readonly bound: number;
    readonly distinctNumericTokens: number;
    readonly recoveredTokens: number;
  };
  readonly tasks: readonly ResidualTaskRow[];
};

export type ResidualConfigOutcome = {
  readonly name: string;
  readonly stays: number;
  readonly leaves: number;
  readonly full: number;
};

export type ResidualCohort = {
  readonly tasks: number;
  readonly correct: number;
  readonly accuracyPp: number;
  readonly types: Readonly<Record<string, number>>;
  readonly visibleTasks: number;
  readonly visibleShare: number;
  readonly answerSessions: number;
  readonly visibleSessions: number;
  readonly armCorrect: readonly number[];
  readonly armAccuracyPp: readonly number[];
  readonly armSpreadPp: number;
  readonly shadow: readonly ResidualConfigOutcome[];
};

export type ResidualNumericCohort = ResidualCohort & {
  readonly missingNumericTokens: number;
  readonly singleMissingTasks: number;
  readonly multiMissingTasks: number;
  readonly digitTwinTasks: number;
  readonly digitTwinShare: number;
  readonly absentTasks: number;
  readonly absentShare: number;
  readonly digitTwinAccuracyPp: number;
  readonly absentAccuracyPp: number;
  readonly maxRecovered: number;
};

export type ResidualUnretCohort = ResidualCohort & {
  readonly missingTokens: number;
  readonly visibleSessionShare: number;
  readonly hitCap: number;
  readonly hitsCappedTasks: number;
  readonly budgetRecovered: number;
  readonly budgetRemaining: number;
};

export type ResidualVerdict = {
  readonly numericSessionVisible: boolean;
  readonly numericValueAbsent: boolean;
  readonly numericDigitTwinMinority: boolean;
  readonly numericWriteFormBlind: boolean;
  readonly numericArmStable: boolean;
  readonly unretDepthRecoverable: boolean;
  readonly unretDepthResidual: boolean;
  readonly unretZeroAllArms: boolean;
  readonly dispatchRecommended: false;
  readonly reason: string;
};

export type ResidualsRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly dataset: {
    readonly name: string;
    readonly tasks: number;
    readonly releaseSha256: string;
  };
  readonly config: ResidualConfig;
  readonly armIds: readonly string[];
  readonly configs: readonly string[];
  readonly recovery: {
    readonly bound: number;
    readonly distinctNumericTokens: number;
    readonly recoveredTokens: number;
  };
  readonly numeric: ResidualNumericCohort;
  readonly unretGold: ResidualUnretCohort;
  readonly verdict: ResidualVerdict;
  readonly limitations: readonly string[];
  readonly cost: { readonly calls: number; readonly cny: number };
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function sharePp(part: number, whole: number): number {
  return whole === 0 ? 0 : round2((100 * part) / whole);
}

function share(part: number, whole: number): number {
  return whole === 0 ? 0 : round4(part / whole);
}

function typesOf(rows: readonly ResidualTaskRow[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) counts[row.type] = (counts[row.type] ?? 0) + 1;
  const sorted: Record<string, number> = {};
  for (const key of Object.keys(counts).sort()) sorted[key] = counts[key] as number;
  return sorted;
}

function shadowOutcomes(
  rows: readonly ResidualTaskRow[],
  configs: readonly string[],
  taskClass: ResidualClass,
): ResidualConfigOutcome[] {
  return configs.map((name, index) => {
    const classes = rows.map((row) => row.configClasses[index]);
    const stays = classes.filter((value) => value === taskClass).length;
    const full = classes.filter((value) => value === 'full').length;
    return { name, stays, leaves: rows.length - stays, full };
  });
}

function cohortOf(
  rows: readonly ResidualTaskRow[],
  arms: readonly string[],
  configs: readonly string[],
  taskClass: ResidualClass,
): ResidualCohort {
  const correct = rows.filter((row) => row.correct).length;
  const visibleTasks = rows.filter((row) => row.visibleAnswerSessions > 0).length;
  const armCorrect = arms.map((_, index) => rows.filter((row) => row.armCorrect[index]).length);
  const armAccuracyPp = armCorrect.map((value) => sharePp(value, rows.length));
  const spread = round2(Math.max(...armAccuracyPp) - Math.min(...armAccuracyPp));
  return {
    tasks: rows.length,
    correct,
    accuracyPp: sharePp(correct, rows.length),
    types: typesOf(rows),
    visibleTasks,
    visibleShare: share(visibleTasks, rows.length),
    answerSessions: rows.reduce((sum, row) => sum + row.answerSessions, 0),
    visibleSessions: rows.reduce((sum, row) => sum + row.visibleAnswerSessions, 0),
    armCorrect,
    armAccuracyPp,
    armSpreadPp: spread,
    shadow: shadowOutcomes(rows, configs, taskClass),
  };
}

const RESIDUAL_CONFIG: ResidualConfig = {
  numericVisibleGate: 0.95,
  numericAbsentGate: 0.5,
  numericDigitTwinGate: 0.25,
  numericWriteFormLimit: 5,
  numericArmSpreadLimitPp: 10,
  unretDepthRecoveredGate: 0.5,
};

function assertFixture(fixture: ResidualsFixture): void {
  if (fixture.schema !== LME_RESIDUALS_FIXTURE_SCHEMA) throw new RangeError('fixture schema mismatch');
  if (fixture.arms.length === 0) throw new RangeError('fixture has no arms');
  if (fixture.configs.length === 0) throw new RangeError('fixture has no configurations');
  if (!fixture.configs.includes(RESIDUAL_BUDGET_CONFIG)) {
    throw new RangeError(`fixture has no ${RESIDUAL_BUDGET_CONFIG} configuration`);
  }
  for (const row of fixture.tasks) {
    if (row.armCorrect.length !== fixture.arms.length) {
      throw new RangeError(`task ${row.id} arm vector length mismatch`);
    }
    if (row.configClasses.length !== fixture.configs.length) {
      throw new RangeError(`task ${row.id} config vector length mismatch`);
    }
    if (row.class === 'numeric' && row.missingNumeric < 1) {
      throw new RangeError(`numeric task ${row.id} has no missing numeric token`);
    }
  }
}

/**
 * Build the residual census record from the derived fixture.
 *
 * Every number is a count or share over the fixture rows; gates compare raw counts to the
 * thresholds the registration fixed, never rounded display values.
 */
export function buildResiduals(
  fixture: ResidualsFixture,
  source: { readonly path: string; readonly sha256: string },
): ResidualsRecord {
  assertFixture(fixture);
  const numericRows = fixture.tasks.filter((row) => row.class === 'numeric');
  const unretRows = fixture.tasks.filter((row) => row.class === 'unretGold');
  if (numericRows.length === 0) throw new RangeError('fixture has no numeric tasks');
  if (unretRows.length === 0) throw new RangeError('fixture has no unretGold tasks');
  const numericBase = cohortOf(numericRows, fixture.arms, fixture.configs, 'numeric');
  const unretBase = cohortOf(unretRows, fixture.arms, fixture.configs, 'unretGold');
  const numeric: ResidualNumericCohort = {
    ...numericBase,
    missingNumericTokens: numericRows.reduce((sum, row) => sum + row.missingNumeric, 0),
    singleMissingTasks: numericRows.filter((row) => row.missingNumeric === 1).length,
    multiMissingTasks: numericRows.filter((row) => row.missingNumeric >= 2).length,
    digitTwinTasks: numericRows.filter((row) => row.digitTwin).length,
    digitTwinShare: share(numericRows.filter((row) => row.digitTwin).length, numericRows.length),
    absentTasks: numericRows.filter((row) => !row.digitTwin).length,
    absentShare: share(numericRows.filter((row) => !row.digitTwin).length, numericRows.length),
    digitTwinAccuracyPp: sharePp(
      numericRows.filter((row) => row.digitTwin && row.correct).length,
      numericRows.filter((row) => row.digitTwin).length,
    ),
    absentAccuracyPp: sharePp(
      numericRows.filter((row) => !row.digitTwin && row.correct).length,
      numericRows.filter((row) => !row.digitTwin).length,
    ),
    maxRecovered: Math.max(...numericBase.shadow.map((outcome) => outcome.leaves)),
  };
  const budgetIndex = fixture.configs.indexOf(RESIDUAL_BUDGET_CONFIG);
  const unretBudget = unretBase.shadow[budgetIndex] as ResidualConfigOutcome;
  const unretGold: ResidualUnretCohort = {
    ...unretBase,
    missingTokens: unretRows.reduce((sum, row) => sum + row.missingTokens, 0),
    visibleSessionShare: share(unretBase.visibleSessions, unretBase.answerSessions),
    hitCap: fixture.hitCap,
    hitsCappedTasks: unretRows.filter((row) => row.hits >= fixture.hitCap).length,
    budgetRecovered: unretBudget.leaves,
    budgetRemaining: unretBudget.stays,
  };
  const config = RESIDUAL_CONFIG;
  const numericShareVisible = numeric.visibleTasks / numeric.tasks;
  const numericShareAbsent = numeric.absentTasks / numeric.tasks;
  const numericShareTwin = numeric.digitTwinTasks / numeric.tasks;
  const verdict: ResidualVerdict = {
    numericSessionVisible: numericShareVisible >= config.numericVisibleGate,
    numericValueAbsent: numericShareAbsent >= config.numericAbsentGate,
    numericDigitTwinMinority: numericShareTwin <= config.numericDigitTwinGate,
    numericWriteFormBlind: numeric.maxRecovered <= config.numericWriteFormLimit,
    numericArmStable: numeric.armSpreadPp <= config.numericArmSpreadLimitPp,
    unretDepthRecoverable: unretGold.budgetRecovered / unretGold.tasks >= config.unretDepthRecoveredGate,
    unretDepthResidual: unretGold.budgetRemaining >= 1,
    unretZeroAllArms: unretGold.armCorrect.every((value) => value === 0),
    dispatchRecommended: false,
    reason: `numeric ${numeric.correct}/${numeric.tasks} (${numeric.accuracyPp}%): gold session visible ${numeric.visibleTasks}, digit twin ${numeric.digitTwinTasks}, value absent ${numeric.absentTasks}, shadow max recovered ${numeric.maxRecovered}; unretGold ${unretGold.correct}/${unretGold.tasks}: capped ${unretGold.hitsCappedTasks}/${unretGold.tasks}, budget32k recovered ${unretGold.budgetRecovered} left ${unretGold.budgetRemaining}, zero across arms ${unretGold.armCorrect.every((value) => value === 0)}; no paid arm dispatched`,
  };
  return {
    schema: LME_RESIDUALS_SCHEMA,
    metric: LME_RESIDUALS_METRIC,
    source,
    dataset: fixture.dataset,
    config,
    armIds: fixture.arms,
    configs: fixture.configs,
    recovery: fixture.recovery,
    numeric,
    unretGold,
    verdict,
    limitations: [
      'The registration was amended after an exploratory tally on the primary arm: every probability-free count is descriptive.',
      'A digit twin is a recovered numeric value whose digit string equals the digits of another numeric token in the timestamp-stripped pack text; it does not claim the currency or percent decoration means the same thing.',
      'Numeric values are recovered only for plain, `$`-prefixed and `%`-suffixed integers from 0 to the enumeration bound; tokens outside that family stay unrecovered and are counted as absent.',
      'Visibility is the R488 marker test: an answer session counts as visible when its `(id)` marker appears in a rendered bullet, not when the bullet carries the answering sentence.',
      'The cohort is the R486 baseline task classes (42 numeric, 9 unretGold); unscored tasks (abstention, preference, tokenless) are excluded.',
      'Shadow configuration classes come from the R494 lexical replay, which agrees with the committed baseline on 484/500 tasks; they are a replayed structure, not paid outputs.',
    ],
    cost: { calls: 0, cny: 0 },
  };
}

export function checkResiduals(
  record: ResidualsRecord,
  fixture: ResidualsFixture,
  source: { readonly path: string; readonly sha256: string },
): void {
  if (record.schema !== LME_RESIDUALS_SCHEMA) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== source.sha256) throw new RangeError('source sha256 mismatch');
  if (JSON.stringify(record) !== JSON.stringify(buildResiduals(fixture, source))) {
    throw new RangeError('record drifted from inputs');
  }
}

export function residualLines(record: ResidualsRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const { numeric, unretGold, verdict } = record;
  return [
    `metric: ${record.metric}`,
    `numeric: ${numeric.correct}/${numeric.tasks} (${numeric.accuracyPp}%), visible ${numeric.visibleTasks}/${numeric.tasks} (${numeric.visibleShare}), missing numeric ${numeric.missingNumericTokens} (single ${numeric.singleMissingTasks}, multi ${numeric.multiMissingTasks}), digit twin ${numeric.digitTwinTasks} (${numeric.digitTwinShare}, acc ${numeric.digitTwinAccuracyPp}%) absent ${numeric.absentTasks} (${numeric.absentShare}, acc ${numeric.absentAccuracyPp}%), shadow max recovered ${numeric.maxRecovered}, arm spread ${numeric.armSpreadPp} pp`,
    `unretGold: ${unretGold.correct}/${unretGold.tasks} (${unretGold.accuracyPp}%), visible tasks ${unretGold.visibleTasks}, visible sessions ${unretGold.visibleSessions}/${unretGold.answerSessions} (${unretGold.visibleSessionShare}), capped ${unretGold.hitsCappedTasks}/${unretGold.tasks} at ${unretGold.hitCap}, budget32k recovered ${unretGold.budgetRecovered} left ${unretGold.budgetRemaining}`,
    `recovery: ${record.recovery.recoveredTokens}/${record.recovery.distinctNumericTokens} distinct numeric tokens enumerated to ${record.recovery.bound}`,
    `verdict: numericSessionVisible ${flag(verdict.numericSessionVisible)}, numericValueAbsent ${flag(verdict.numericValueAbsent)}, numericDigitTwinMinority ${flag(verdict.numericDigitTwinMinority)}, numericWriteFormBlind ${flag(verdict.numericWriteFormBlind)}, numericArmStable ${flag(verdict.numericArmStable)}, unretDepthRecoverable ${flag(verdict.unretDepthRecoverable)}, unretDepthResidual ${flag(verdict.unretDepthResidual)}, unretZeroAllArms ${flag(verdict.unretZeroAllArms)}, dispatch ${flag(verdict.dispatchRecommended)} — ${verdict.reason}`,
    `cost: CNY ${record.cost.cny}, ${record.cost.calls} calls`,
  ];
}
