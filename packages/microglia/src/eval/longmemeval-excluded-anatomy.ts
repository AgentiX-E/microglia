/**
 * R520 arm A: a zero-call anatomy of the 19 excluded misses of the claimed 48k arm.
 *
 * Of the 60 residual misses in R502, 19 are the official LongMemEval-S unscored population
 * (10 tokenless gold answers, 6 false-premise `_abs` abstentions, 3 single-session preference
 * questions). No prior round has dissected them. This module derives their reply shapes, token
 * usage, judge-only wrong cases and per-reason accuracy ceiling (19 / 500 = 3.8 pp) from four
 * committed records, then cross-checks the committed R507 free pack-overlap signals.
 *
 * The central finding is that the excluded pool is not a refusal problem: the reader answers
 * fluently in 18 of 19 cases, including on gold-abstention questions, and R507's best deployable
 * free signal nets -1 on the 500-task split. Both the dataset and the pack are therefore implicated
 * in the negative effect, and no free signal authorises a paid arm.
 */
export const LME_EXCLUDED_SCHEMA = 'microglia.longmemeval-excluded-anatomy/1';
export const LME_EXCLUDED_METRIC = 'longmemeval-excluded-anatomy@reply-shape-and-ceiling@zero-call/1';
export const LME_EXCLUDED_FIXTURE_SCHEMA = 'microglia.longmemeval-excluded-anatomy-fixture/1';
export const LME_EXCLUDED_FIXTURE_REL = 'eval/fixtures/longmemeval-excluded-anatomy-r520.json';
export const LME_EXCLUDED_TASKS = 500;
export const LME_EXCLUDED_TARGETS = 19;
export const LME_EXCLUDED_BY_REASON = { abstention: 6, preference: 3, tokenless: 10 } as const;
export const LME_EXCLUDED_SHAPES = ['refusal', 'hedged', 'enumeration', 'numeric', 'entity', 'other'] as const;
export const LME_EXCLUDED_REFUSAL_MARKERS = [
  "don't have",
  'cannot be determined',
  'not enough information',
  'no remembered notes',
  'not mentioned',
  "can't reliably",
  'no information',
  'not stated',
] as const;
export const LME_EXCLUDED_HEDGE_MARKERS = [
  'if that',
  'perhaps',
  'might',
  'assuming',
  'roughly',
  'likely',
  "i'd suggest",
] as const;
export const LME_EXCLUDED_GATES = {
  r507BestNetCeiling: 0,
  maxRefusalsForFluencyDominance: 5,
} as const;

export type ExcludedReason = 'abstention' | 'preference' | 'tokenless';
export type ExcludedShape = (typeof LME_EXCLUDED_SHAPES)[number];

export type LocusTaskLike = {
  readonly id: string;
  readonly type: string;
  readonly abstention: boolean;
  readonly tokens: readonly unknown[];
};

export type ExcludedRow = {
  readonly id: string;
  readonly reason: ExcludedReason;
  readonly type: string;
  readonly taskClass: string;
  readonly packChars: number;
  readonly replyChars: number;
  readonly completionTokens: number;
  readonly cachedTokens: number;
  readonly promptTokens: number;
  readonly judgeVerdict: string;
  readonly deterministicCorrect: boolean;
  readonly reply: string;
};

export type ExcludedFixture = {
  readonly schema: typeof LME_EXCLUDED_FIXTURE_SCHEMA;
  readonly dataset: {
    readonly name: string;
    readonly tasks: number;
    readonly releaseSha256: string;
  };
  readonly provenance: {
    readonly releaseSha256: string;
    readonly treatmentSha256: string;
    readonly locusSha256: string;
    readonly ledgerSha256: string;
    readonly r507Sha256: string;
  };
  readonly population: {
    readonly tasks: number;
    readonly correct: number;
    readonly misses: number;
    readonly excluded: number;
  };
  readonly r507: {
    readonly bestSignal: string;
    readonly bestNet: number;
    readonly cleared: boolean;
    readonly signals: number;
  };
  readonly rows: readonly ExcludedRow[];
};

export type ExcludedVerdicts = {
  readonly censusComplete: boolean;
  readonly populationConsistent: boolean;
  readonly r507Consistent: boolean;
  readonly noFreeSignalPositive: boolean;
  readonly fluencyDominates: boolean;
};

export type ExcludedAnatomyRecord = {
  readonly schema: typeof LME_EXCLUDED_SCHEMA;
  readonly metric: typeof LME_EXCLUDED_METRIC;
  readonly source: ExcludedFixture['provenance'];
  readonly dataset: ExcludedFixture['dataset'];
  readonly population: ExcludedFixture['population'];
  readonly ceilingPp: number;
  readonly byReason: Readonly<Record<ExcludedReason, { readonly count: number; readonly ceilingPp: number }>>;
  readonly byShape: Readonly<Record<ExcludedShape, number>>;
  readonly shapeByReason: Readonly<Record<ExcludedReason, Readonly<Record<ExcludedShape, number>>>>;
  readonly tokens: {
    readonly completionTotal: number;
    readonly cachedTotal: number;
    readonly promptTotal: number;
    readonly packCharsMin: number;
    readonly packCharsMax: number;
    readonly packCharsMean: number;
    readonly replyCharsMean: number;
  };
  readonly judgeOnlyWrong: number;
  readonly r507: ExcludedFixture['r507'];
  readonly verdicts: ExcludedVerdicts;
  readonly outcome: 'retire' | 'candidate';
  readonly dispatchRecommended: false;
  readonly reason: string;
  readonly limitations: readonly string[];
  readonly cost: { readonly calls: 0; readonly cny: 0 };
};

export const LME_EXCLUDED_LIMITATIONS: readonly string[] = [
  'No model call was made: every field is derived from the committed R500 48k-arm record, the R493 locus fixture, the R502 residual-ledger fixture and the R507 abstention-signals record.',
  'The 19 tasks are the official unscored population of LongMemEval-S; recovering them would require changing the judge rubric, so the 3.8 pp figure is a ceiling on a different scoring contract, not a projected gain on the official judged accuracy.',
  'The `abstention` label is a property of the gold answer, not of the model reply: 18 of 19 replies are fluent answers, so the label must not be read as model refusal behaviour.',
  'Reply-shape markers are fixed lexical strings; a different phrasing changes the shape census without changing the underlying judge verdict.',
  'Two of the 19 replies are deterministic token-overlap hits that the judge marked wrong; the judge verdict remains authoritative, and the judge itself is stochastic (R507 records 4.71% re-score flips on its own rubric).',
  'R507 cutoffs were chosen in-sample over the same 500 rows they are scored on, so its best net of -1 is optimistic; an out-of-sample deployment cannot score higher.',
  'The 48k pack mean of 46,992 characters on these 19 rows sits close to the arm budget, so the unscored population may still be affected by pack truncation; that hypothesis is not tested here.',
  'The anatomy does not authorise a paid arm: `dispatchRecommended` is always false and any new policy must be registered and measured on a paired 500-task split.',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, name: string): Record<string, unknown> {
  if (!isRecord(value)) throw new RangeError(`${name} must be an object`);
  return value;
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new RangeError(`${name} must be a non-empty string`);
  return value;
}

function requireInt(value: unknown, name: string): number {
  if (!Number.isInteger(value) || (value as number) < 0) {
    throw new RangeError(`${name} must be a non-negative integer`);
  }
  return value as number;
}

function requireSignedInt(value: unknown, name: string): number {
  if (!Number.isInteger(value)) throw new RangeError(`${name} must be an integer`);
  return value as number;
}

function requireBoolean(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${name} must be a boolean`);
  return value;
}

/** R502's registered precedence: abstention → preference → tokenless → answerable. */
export function excludedReasonOf(task: LocusTaskLike): ExcludedReason | 'answerable' {
  if (task.abstention) return 'abstention';
  if (task.type === 'single-session-preference') return 'preference';
  if (task.tokens.length === 0) return 'tokenless';
  return 'answerable';
}

/** Deterministic reply shape, in registered precedence. */
export function replyShapeOf(reply: string): ExcludedShape {
  const lower = reply.toLowerCase();
  if (LME_EXCLUDED_REFUSAL_MARKERS.some((marker) => lower.includes(marker))) return 'refusal';
  if (LME_EXCLUDED_HEDGE_MARKERS.some((marker) => lower.includes(marker))) return 'hedged';
  if (/^\s*\d+\./m.test(reply)) return 'enumeration';
  if (reply.length < 120) return /\d/.test(reply) ? 'numeric' : 'entity';
  return 'other';
}

function emptyShapes(): Record<ExcludedShape, number> {
  return { refusal: 0, hedged: 0, enumeration: 0, numeric: 0, entity: 0, other: 0 };
}

function requireExcludedReason(value: unknown, name: string): ExcludedReason {
  if (value !== 'abstention' && value !== 'preference' && value !== 'tokenless') {
    throw new RangeError(`${name} must be one of abstention, preference, tokenless`);
  }
  return value;
}

/**
 * Derive the 19-row fixture from the committed R500, R493, R502 and R507 records.
 * Malformed inputs are refused item by item rather than silently dropped.
 */
export function deriveExcludedFixture(
  treatment: unknown,
  locus: unknown,
  ledger: unknown,
  r507: unknown,
  provenance: ExcludedFixture['provenance'],
): ExcludedFixture {
  const treatmentRecord = requireRecord(treatment, 'treatment record');
  if (!Array.isArray(treatmentRecord['items'])) {
    throw new RangeError('treatment record must carry an items array');
  }
  const itemsById = new Map<string, Record<string, unknown>>();
  for (const [index, entry] of treatmentRecord['items'].entries()) {
    const item = requireRecord(entry, `treatment.items[${index}]`);
    const id = requireString(item['id'], `treatment.items[${index}].id`);
    requireRecord(item['answer'], `treatment.items[${index}].answer`);
    itemsById.set(id, item);
  }
  const locusRecord = requireRecord(locus, 'locus fixture');
  if (!Array.isArray(locusRecord['tasks'])) throw new RangeError('locus fixture must carry a tasks array');
  const locusById = new Map<string, LocusTaskLike>();
  for (const [index, entry] of locusRecord['tasks'].entries()) {
    const task = requireRecord(entry, `locus.tasks[${index}]`);
    const id = requireString(task['id'], `locus.tasks[${index}].id`);
    if (!Array.isArray(task['tokens'])) throw new RangeError(`locus.tasks[${index}].tokens must be an array`);
    locusById.set(id, {
      id,
      type: requireString(task['type'], `locus.tasks[${index}].type`),
      abstention: requireBoolean(task['abstention'], `locus.tasks[${index}].abstention`),
      tokens: task['tokens'],
    });
  }
  const ledgerRecord = requireRecord(ledger, 'residual ledger fixture');
  if (!Array.isArray(ledgerRecord['rows'])) throw new RangeError('residual ledger fixture must carry a rows array');
  const r507Record = requireRecord(r507, 'R507 abstention-signals record');
  if (!Array.isArray(r507Record['signals'])) throw new RangeError('R507 record must carry a signals array');
  const verdict = requireRecord(r507Record['verdict'], 'R507 verdict');

  const rows: ExcludedRow[] = [];
  let correct = 0;
  let misses = 0;
  for (const [index, entry] of ledgerRecord['rows'].entries()) {
    const row = requireRecord(entry, `ledger.rows[${index}]`);
    const id = requireString(row['id'], `ledger.rows[${index}].id`);
    const treatmentRow = requireRecord(row['treatment'], `ledger.rows[${index}].treatment`);
    const rowCorrect = requireBoolean(treatmentRow['correct'], `ledger.rows[${index}].treatment.correct`);
    if (rowCorrect) correct += 1;
    else misses += 1;
    const locusTask = locusById.get(id);
    if (locusTask === undefined) throw new RangeError(`locus fixture has no row for task ${id}`);
    const reason = excludedReasonOf(locusTask);
    if (reason === 'answerable' || rowCorrect) continue;
    const item = itemsById.get(id);
    if (item === undefined) throw new RangeError(`treatment record has no row for excluded task ${id}`);
    const answer = requireRecord(item['answer'], `treatment ${id}.answer`);
    const usage = requireRecord(answer['usage'], `treatment ${id}.answer.usage`);
    const judge = requireRecord(item['judge'], `treatment ${id}.judge`);
    const reply = requireString(answer['reply'], `treatment ${id}.answer.reply`);
    rows.push({
      id,
      reason,
      type: locusTask.type,
      taskClass: requireString(treatmentRow['taskClass'], `ledger.rows[${index}].treatment.taskClass`),
      packChars: requireInt(treatmentRow['chars'], `ledger.rows[${index}].treatment.chars`),
      replyChars: reply.length,
      completionTokens: requireInt(usage['completionTokens'], `treatment ${id}.completionTokens`),
      cachedTokens: requireInt(usage['cachedTokens'], `treatment ${id}.cachedTokens`),
      promptTokens: requireInt(usage['promptTokens'], `treatment ${id}.promptTokens`),
      judgeVerdict: requireString(judge['reply'], `treatment ${id}.judge.reply`),
      deterministicCorrect: requireBoolean(item['deterministicCorrect'], `treatment ${id}.deterministicCorrect`),
      reply,
    });
  }
  if (rows.length !== LME_EXCLUDED_TARGETS) {
    throw new RangeError(`expected ${String(LME_EXCLUDED_TARGETS)} excluded misses, got ${String(rows.length)}`);
  }
  if (correct + misses !== LME_EXCLUDED_TASKS) {
    throw new RangeError(`ledger rows must describe ${String(LME_EXCLUDED_TASKS)} tasks`);
  }
  return {
    schema: LME_EXCLUDED_FIXTURE_SCHEMA,
    dataset: {
      name: 'LongMemEval-S (cleaned release, 500-task official split)',
      tasks: LME_EXCLUDED_TASKS,
      releaseSha256: provenance.releaseSha256,
    },
    provenance,
    population: { tasks: LME_EXCLUDED_TASKS, correct, misses, excluded: rows.length },
    r507: {
      bestSignal: requireString(verdict['bestSignal'], 'R507 bestSignal'),
      bestNet: requireSignedInt(verdict['bestNet'], 'R507 bestNet'),
      cleared: requireBoolean(verdict['cleared'], 'R507 cleared'),
      signals: r507Record['signals'].length,
    },
    rows,
  };
}

/** Strict structural validation of the committed 19-row fixture. */
export function validateExcludedFixture(value: unknown): ExcludedFixture {
  const raw = requireRecord(value, 'excluded anatomy fixture');
  if (raw['schema'] !== LME_EXCLUDED_FIXTURE_SCHEMA) {
    throw new RangeError(`excluded anatomy fixture schema must be ${LME_EXCLUDED_FIXTURE_SCHEMA}`);
  }
  const dataset = requireRecord(raw['dataset'], 'dataset');
  const name = requireString(dataset['name'], 'dataset.name');
  if (requireInt(dataset['tasks'], 'dataset.tasks') !== LME_EXCLUDED_TASKS) {
    throw new RangeError(`dataset.tasks must be ${String(LME_EXCLUDED_TASKS)}`);
  }
  const releaseSha256 = requireString(dataset['releaseSha256'], 'dataset.releaseSha256');
  const provenanceRaw = requireRecord(raw['provenance'], 'provenance');
  const provenance: ExcludedFixture['provenance'] = {
    releaseSha256: requireString(provenanceRaw['releaseSha256'], 'provenance.releaseSha256'),
    treatmentSha256: requireString(provenanceRaw['treatmentSha256'], 'provenance.treatmentSha256'),
    locusSha256: requireString(provenanceRaw['locusSha256'], 'provenance.locusSha256'),
    ledgerSha256: requireString(provenanceRaw['ledgerSha256'], 'provenance.ledgerSha256'),
    r507Sha256: requireString(provenanceRaw['r507Sha256'], 'provenance.r507Sha256'),
  };
  const populationRaw = requireRecord(raw['population'], 'population');
  const population = {
    tasks: requireInt(populationRaw['tasks'], 'population.tasks'),
    correct: requireInt(populationRaw['correct'], 'population.correct'),
    misses: requireInt(populationRaw['misses'], 'population.misses'),
    excluded: requireInt(populationRaw['excluded'], 'population.excluded'),
  };
  const r507Raw = requireRecord(raw['r507'], 'r507');
  const r507 = {
    bestSignal: requireString(r507Raw['bestSignal'], 'r507.bestSignal'),
    bestNet: requireSignedInt(r507Raw['bestNet'], 'r507.bestNet'),
    cleared: requireBoolean(r507Raw['cleared'], 'r507.cleared'),
    signals: requireInt(r507Raw['signals'], 'r507.signals'),
  };
  const rowsRaw = raw['rows'];
  if (!Array.isArray(rowsRaw) || rowsRaw.length !== LME_EXCLUDED_TARGETS) {
    throw new RangeError(`rows must carry ${String(LME_EXCLUDED_TARGETS)} excluded misses`);
  }
  const seen = new Set<string>();
  const byReason: Record<ExcludedReason, number> = { abstention: 0, preference: 0, tokenless: 0 };
  const rows = rowsRaw.map((entry, index) => {
    const row = requireRecord(entry, `rows[${index}]`);
    const id = requireString(row['id'], `rows[${index}].id`);
    if (seen.has(id)) throw new RangeError(`rows repeat task ${id}`);
    seen.add(id);
    const reason = requireExcludedReason(row['reason'], `rows[${index}].reason`);
    byReason[reason] += 1;
    return {
      id,
      reason,
      type: requireString(row['type'], `rows[${index}].type`),
      taskClass: requireString(row['taskClass'], `rows[${index}].taskClass`),
      packChars: requireInt(row['packChars'], `rows[${index}].packChars`),
      replyChars: requireInt(row['replyChars'], `rows[${index}].replyChars`),
      completionTokens: requireInt(row['completionTokens'], `rows[${index}].completionTokens`),
      cachedTokens: requireInt(row['cachedTokens'], `rows[${index}].cachedTokens`),
      promptTokens: requireInt(row['promptTokens'], `rows[${index}].promptTokens`),
      judgeVerdict: requireString(row['judgeVerdict'], `rows[${index}].judgeVerdict`),
      deterministicCorrect: requireBoolean(row['deterministicCorrect'], `rows[${index}].deterministicCorrect`),
      reply: requireString(row['reply'], `rows[${index}].reply`),
    };
  });
  for (const reason of ['abstention', 'preference', 'tokenless'] as const) {
    if (byReason[reason] !== LME_EXCLUDED_BY_REASON[reason]) {
      throw new RangeError(
        `rows carry ${String(byReason[reason])} ${reason} misses, expected ${String(LME_EXCLUDED_BY_REASON[reason])}`,
      );
    }
  }
  return {
    schema: LME_EXCLUDED_FIXTURE_SCHEMA,
    dataset: { name, tasks: LME_EXCLUDED_TASKS, releaseSha256 },
    provenance,
    population,
    r507,
    rows,
  };
}

/** The registered outcome: retire iff the census, population and R507 cross-check all hold. */
export function excludedOutcomeOf(verdicts: ExcludedVerdicts): 'retire' | 'candidate' {
  return verdicts.censusComplete &&
    verdicts.populationConsistent &&
    verdicts.r507Consistent &&
    verdicts.noFreeSignalPositive
    ? 'retire'
    : 'candidate';
}

/** Build the record from a validated fixture; every number is recomputed here. */
export function buildExcludedAnatomyRecord(fixtureValue: unknown): ExcludedAnatomyRecord {
  const fixture = validateExcludedFixture(fixtureValue);
  const byReason = {
    abstention: { count: 0, ceilingPp: 0 },
    preference: { count: 0, ceilingPp: 0 },
    tokenless: { count: 0, ceilingPp: 0 },
  };
  const byShape = emptyShapes();
  const shapeByReason: Record<ExcludedReason, Record<ExcludedShape, number>> = {
    abstention: emptyShapes(),
    preference: emptyShapes(),
    tokenless: emptyShapes(),
  };
  let completionTotal = 0;
  let cachedTotal = 0;
  let promptTotal = 0;
  let packCharsMin = Number.POSITIVE_INFINITY;
  let packCharsMax = 0;
  let packCharsSum = 0;
  let replyCharsSum = 0;
  let judgeOnlyWrong = 0;
  for (const row of fixture.rows) {
    byReason[row.reason].count += 1;
    const shape = replyShapeOf(row.reply);
    byShape[shape] += 1;
    shapeByReason[row.reason][shape] += 1;
    completionTotal += row.completionTokens;
    cachedTotal += row.cachedTokens;
    promptTotal += row.promptTokens;
    packCharsMin = Math.min(packCharsMin, row.packChars);
    packCharsMax = Math.max(packCharsMax, row.packChars);
    packCharsSum += row.packChars;
    replyCharsSum += row.replyChars;
    if (row.deterministicCorrect && row.judgeVerdict !== 'yes') judgeOnlyWrong += 1;
  }
  for (const reason of ['abstention', 'preference', 'tokenless'] as const) {
    byReason[reason].ceilingPp = (byReason[reason].count / LME_EXCLUDED_TASKS) * 100;
  }
  const ceilingPp = (fixture.rows.length / LME_EXCLUDED_TASKS) * 100;
  const censusComplete =
    byReason.abstention.count === LME_EXCLUDED_BY_REASON.abstention &&
    byReason.preference.count === LME_EXCLUDED_BY_REASON.preference &&
    byReason.tokenless.count === LME_EXCLUDED_BY_REASON.tokenless;
  const populationConsistent =
    fixture.population.tasks === LME_EXCLUDED_TASKS &&
    fixture.population.correct === 440 &&
    fixture.population.misses === fixture.population.tasks - fixture.population.correct &&
    fixture.population.excluded === LME_EXCLUDED_TARGETS;
  const r507Consistent = fixture.r507.cleared === false && fixture.r507.bestNet < 0;
  const noFreeSignalPositive = fixture.r507.bestNet <= LME_EXCLUDED_GATES.r507BestNetCeiling;
  const fluencyDominates = byShape.refusal <= LME_EXCLUDED_GATES.maxRefusalsForFluencyDominance;
  const verdicts: ExcludedVerdicts = {
    censusComplete,
    populationConsistent,
    r507Consistent,
    noFreeSignalPositive,
    fluencyDominates,
  };
  const outcome = excludedOutcomeOf(verdicts);
  return {
    schema: LME_EXCLUDED_SCHEMA,
    metric: LME_EXCLUDED_METRIC,
    source: fixture.provenance,
    dataset: fixture.dataset,
    population: fixture.population,
    ceilingPp,
    byReason,
    byShape,
    shapeByReason,
    tokens: {
      completionTotal,
      cachedTotal,
      promptTotal,
      packCharsMin,
      packCharsMax,
      packCharsMean: packCharsSum / fixture.rows.length,
      replyCharsMean: replyCharsSum / fixture.rows.length,
    },
    judgeOnlyWrong,
    r507: fixture.r507,
    verdicts,
    outcome,
    dispatchRecommended: false,
    reason:
      `excluded ${String(fixture.rows.length)} / ${String(LME_EXCLUDED_TASKS)} = ${ceilingPp.toFixed(1)} pp ` +
      `(tokenless ${String(byReason.tokenless.count)}, abstention ${String(byReason.abstention.count)}, preference ${String(byReason.preference.count)}); ` +
      `refusal ${String(byShape.refusal)} of ${String(fixture.rows.length)}, judge-only wrong ${String(judgeOnlyWrong)}; ` +
      `R507 best free signal ${fixture.r507.bestSignal} nets ${String(fixture.r507.bestNet)}; outcome ${outcome}`,
    limitations: LME_EXCLUDED_LIMITATIONS,
    cost: { calls: 0, cny: 0 },
  };
}

/** Byte-for-byte replay check: the record must equal what the fixture rebuilds. */
export function checkExcludedAnatomyRecord(record: unknown, fixture: unknown): boolean {
  const rebuilt = buildExcludedAnatomyRecord(fixture);
  if (JSON.stringify(record) !== JSON.stringify(rebuilt)) {
    throw new RangeError('excluded anatomy record drifted from its fixture');
  }
  return true;
}

export function excludedAnatomyLines(record: ExcludedAnatomyRecord): string[] {
  const reasonLine = (['abstention', 'preference', 'tokenless'] as const)
    .map((reason) => `${reason} ${String(record.byReason[reason].count)} (${record.byReason[reason].ceilingPp.toFixed(1)} pp)`)
    .join(', ');
  const shapeLine = LME_EXCLUDED_SHAPES.map((shape) => `${shape} ${String(record.byShape[shape])}`).join(', ');
  return [
    `metric: ${record.metric}`,
    `population: ${String(record.population.tasks)} tasks, ${String(record.population.correct)} correct, ${String(record.population.misses)} misses, excluded ${String(record.population.excluded)} / ${String(LME_EXCLUDED_TASKS)} = ${record.ceilingPp.toFixed(1)} pp`,
    `by reason: ${reasonLine}`,
    `by shape: ${shapeLine}`,
    `judge-only wrong ${String(record.judgeOnlyWrong)}, completion tokens ${String(record.tokens.completionTotal)}, pack chars mean ${record.tokens.packCharsMean.toFixed(1)}`,
    `verdict: ${record.outcome}, dispatch ${String(record.dispatchRecommended)} — ${record.reason}`,
  ];
}
