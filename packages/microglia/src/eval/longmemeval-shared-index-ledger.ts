/**
 * R519: if the fact index were shared across tasks, what would it cost and how far could it reach?
 *
 * ## The question
 *
 * R506 bought one extraction call per session on the 22 coverage misses of the claimed 48k arm
 * (1,006 calls, CNY 3.685) and recovered 8 of them. R505 priced a full-split index at CNY 98.65
 * per task-shaped unit and R514 showed that every selective selector fitting CNY 6 covers at most
 * 6 of the 8 recoveries. One structural objection stayed open through both rounds: the index was
 * always priced as if every task paid for its own extraction, and LongMemEval-S haystacks are
 * drawn from a shared pool of conversations, so a session seen by two tasks could be extracted
 * once and read by both.
 *
 * This ledger answers that objection at zero calls, on the full 500-task split, with the census of
 * the released fixture and the 1,006 extraction calls R506 actually paid for:
 *
 *  - **Census.** Every session statement of all 500 haystacks is enumerated through the lane's own
 *    chunker (the same unit R506 extracted) and identified two ways: by its exact statement
 *    (what the extractor prompt carries, including the `[date] (session)` prefix) and by its
 *    content (that prefix stripped). The gap between the two is the only sharing a shared index
 *    can harvest.
 *  - **Calibration.** The 1,006 R506 extraction calls are joined to their statements by prompt
 *    sha256 (1,006 of 1,006) and fitted as prompt tokens against statement characters. The fit
 *    turns the census into a bill: predicted prompt tokens on one side, the measured completion
 *    mean on the other, at the committed off-peak flash row.
 *  - **Coverage.** The R506 recoveries, by coverage class, cap what the mechanism can reach on the
 *    split: 440 baseline-correct plus the recovered count, and a class ceiling that assumes every
 *    one of the 22 coverage misses would be recovered.
 *
 * ## What this ledger is not
 *
 * It is not a purchase. No answer is generated, no extractor is called, `dispatchRecommended` is
 * always false. The harm term on the 440 tasks the claimed arm answers right is unmeasured (R506
 * extracted only misses), and the pack-compression census below is reported so a future paid
 * paired arm is designed with that risk in view rather than discovered by it.
 */
import { createHash } from 'node:crypto';
import { bandsFor, RATE_CARD, type BandRates } from './cost.js';
import { CNY_PER_USD } from './memory-lane-dispatch.js';
import { LME_READ_ADMISSION_FIXTURE_SHA256 } from './longmemeval-read-admission.js';
import { buildSessionExtractPrompt, LME_EXTRACT_SCHEMA } from './longmemeval-extract-pilot.js';

export const LME_SHARED_SCHEMA = 'microglia.longmemeval-shared-index-ledger/1';
export const LME_SHARED_METRIC = 'longmemeval-shared-index-ledger@zero-call/1';
export const LME_SHARED_FIXTURE_SCHEMA = 'microglia.longmemeval-shared-index-ledger-fixture/1';
export const LME_SHARED_FIXTURE_REL = 'eval/fixtures/longmemeval-shared-index-ledger-r519.json';
export const LME_SHARED_LEDGER_SCHEMA = 'microglia.longmemeval-residual-ledger-fixture/1';

/** The registered split and the registered shape of the fixture this ledger reads. */
export const LME_SHARED_TASKS = 500;
export const LME_SHARED_TARGETS = 22;
export const LME_SHARED_CALLS = 1006;

/** The recorded bill of the claimed 48k arm, the multiple every bill is quoted against. */
export const LME_SHARED_BASELINE_CNY = 2.9952;

/** Coverage classes R506 recorded on the 22 targets; the same four R502 called coverage misses. */
export const LME_SHARED_COVERAGE = ['truncated', 'unretGold', 'unretOther', 'numeric'] as const;
export type SharedCoverageClass = (typeof LME_SHARED_COVERAGE)[number];

/** The gates and planning constants fixed in the registration. */
export const LME_SHARED_GATES = {
  /** CNY ceiling one arm's mechanism spend is allowed to reach (the R505/R514/R516 gate). */
  armCeilingCny: 6,
  /** Tasks the claimed 48k arm answers right; the base every coverage projection adds to. */
  baselineCorrect: 440,
  /** Coverage misses R502 counted on the claimed 48k arm. */
  coverageMisses: 22,
  /** Recoveries that clear the +1.5 pp gate on 500 tasks (8 x 0.2 pp = 1.6 pp). */
  recoveryGate: 8,
  /** Accuracy the ledger is asked whether the mechanism can reach. */
  sotaRate: 0.94,
  /** Minimum R2 of the prompt-token fit for the calibrated bill to be quoted. */
  fitR2Floor: 0.95,
  /** Minimum content-level call saving, above which sharing is a real lever rather than noise. */
  sharingShareFloor: 0.15,
} as const;

/** One task as the census reads it: its id and its session statements in lane order. */
export type SharedTaskEntry = { readonly id: string; readonly statements: readonly string[] };

export type SharedCensusRow = {
  readonly id: string;
  readonly sessions: number;
  readonly uniqueStatements: number;
  readonly contentUnique: number;
  readonly chars: number;
};

export type SharedCensusGlobal = {
  readonly tasks: number;
  readonly instances: number;
  readonly statementDistinct: number;
  readonly contentDistinct: number;
  readonly contentChars: number;
};

export type SharedCallRow = {
  readonly chars: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly cachedTokens: number;
};

export type SharedCoverageRow = {
  readonly id: string;
  readonly taskClass: SharedCoverageClass;
  readonly recovered: boolean;
  readonly baselineChars: number;
  readonly packChars: number;
};

export type SharedIndexProvenance = {
  readonly recordPath: string;
  readonly recordSha256: string;
  readonly ledgerPath: string;
  readonly ledgerSha256: string;
};

export type SharedIndexFixture = {
  readonly schema: string;
  readonly dataset: { readonly name: string; readonly tasks: number; readonly releaseSha256: string };
  readonly provenance: SharedIndexProvenance;
  readonly pilot: { readonly tasks: number; readonly sessions: number; readonly promptsMatched: number };
  readonly census: SharedCensusGlobal;
  readonly rows: readonly SharedCensusRow[];
  readonly calls: readonly SharedCallRow[];
  readonly coverage: readonly SharedCoverageRow[];
};

export type SharedIndexSource = { readonly path: string; readonly sha256: string };

export type SharedBill = {
  readonly calls: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly cachedTokens: number;
  readonly usd: number;
  readonly cny: number;
  readonly multipleOfBaseline: number;
  readonly multipleOfCeiling: number;
  readonly fitsCeiling: boolean;
};

export type SharedIndexRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: SharedIndexSource;
  readonly dataset: SharedIndexFixture['dataset'];
  readonly provenance: SharedIndexProvenance;
  readonly pilot: SharedIndexFixture['pilot'];
  readonly rates: {
    readonly card: string;
    readonly model: string;
    readonly band: 'off_peak';
    readonly cnyPerUsd: number;
    readonly rates: BandRates;
  };
  readonly census: {
    readonly tasks: number;
    readonly instances: number;
    readonly statementDistinct: number;
    readonly contentDistinct: number;
    readonly statementShare: number;
    readonly contentShare: number;
    readonly charsTotal: number;
    readonly contentChars: number;
    readonly meanCharsPerInstance: number;
    readonly meanCharsPerContent: number;
  };
  readonly calibration: {
    readonly calls: number;
    readonly charsSum: number;
    readonly promptTokens: number;
    readonly completionTokens: number;
    readonly cachedTokens: number;
    readonly meanChars: number;
    readonly meanPromptTokens: number;
    readonly meanCompletionTokens: number;
    readonly slope: number;
    readonly intercept: number;
    readonly r2: number;
    readonly rmse: number;
    readonly maxAbsResidual: number;
  };
  readonly bills: { readonly naive: SharedBill; readonly shared: SharedBill; readonly oracle: SharedBill };
  readonly coverage: {
    readonly coverageMisses: number;
    readonly recovered: number;
    readonly recoveredShare: number;
    readonly recoveredByClass: Readonly<Record<SharedCoverageClass, number>>;
    readonly baselineCorrect: number;
    readonly measuredCeilingTasks: number;
    readonly measuredCeilingRate: number;
    readonly classCeilingTasks: number;
    readonly classCeilingRate: number;
    readonly sotaTasks: number;
    readonly sotaRate: number;
    readonly gapToSotaTasks: number;
    readonly gapToSotaPp: number;
    readonly pack: {
      readonly tasks: number;
      readonly baselineCharsMean: number;
      readonly notesCharsMean: number;
      readonly compression: number;
      readonly notesCharsMin: number;
      readonly notesCharsMax: number;
    };
  };
  readonly verdicts: {
    readonly promptJoin: boolean;
    readonly censusConsistent: boolean;
    readonly calibrationGate: boolean;
    readonly sharingGate: boolean;
    readonly costGate: boolean;
    readonly coverageGate: boolean;
  };
  readonly verdict: { readonly outcome: 'proceed' | 'retire'; readonly dispatchRecommended: false; readonly reason: string };
  readonly limitations: readonly string[];
  readonly cost: { readonly calls: 0; readonly cny: 0 };
};

export const LME_SHARED_LIMITATIONS: readonly string[] = [
  'No answer is generated, no extractor is called and no accuracy is measured: every figure is a count, a length, a fitted token estimate or a rate-card price.',
  'The bill is a linear fit of prompt tokens on statement characters over the 1,006 R506 extraction calls; the per-call residual is reported (rmse, max) and the extrapolated aggregate assumes those residuals stay mean-zero on the 500-task population, whose mean statement is shorter than the pilot mean.',
  'Sharing is counted at two identities: the exact statement (with the [date] (session) prefix the extractor prompt carries) and the content with that prefix stripped; the content-level saving is an upper bound because a shared index would have to store undated facts to harvest it.',
  'Every extraction call is priced at the off-peak miss rate with no prefix cache; R506 cached nothing on its 1,006 extraction calls (256 cached tokens across the whole record, all on answers and judges), so a cache cannot move these bills by more than a rounding step.',
  'The projection assumes each distinct content is extracted once and read once; a shared index would still pay an answer call and a judge call per task, which are not part of this bill because the claimed arm already pays them.',
  'No loss is modelled on the 440 tasks the claimed arm answers right: R506 extracted only the 22 misses, and the notes pack it rendered is 13.6x smaller than the claimed arm pack on the same tasks, so a harm term exists and is unmeasured.',
  'The coverage ceiling is the R506 recovery rate on the 22 coverage misses; a different extraction contract could recover more of the 22, which is why the absolute class ceiling is reported beside it and both are below the 94.0% reference.',
  'The 94.0% reference is a self-reported LongMemEval total from a system run on a stronger reader under a different prompt protocol, not a same-protocol target.',
  'The ledger never authorises a purchase: dispatchRecommended is always false and no paid arm is registered by it.',
];

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, name: string): Record<string, unknown> {
  if (!isRecord(value)) throw new RangeError(`${name} must be an object`);
  return value;
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value === '') throw new RangeError(`${name} must be a non-empty string`);
  return value;
}

function requireInt(value: unknown, name: string, min: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    throw new RangeError(`${name} must be an integer of at least ${min}`);
  }
  return value;
}

function requireBool(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${name} must be a boolean`);
  return value;
}

function isCoverageClass(value: unknown): value is SharedCoverageClass {
  return typeof value === 'string' && (LME_SHARED_COVERAGE as readonly string[]).includes(value);
}

/** The off-peak row for a model, refusing a model the committed card does not price. */
export function sharedRateOf(model: string): BandRates {
  const rates = bandsFor(model);
  if (rates === undefined) throw new RangeError(`the rate card does not price ${model}`);
  return rates.off_peak;
}

/**
 * The content identity of a session statement: the `[date] (session) ` prefix stripped from every
 * turn, so two occurrences of the same conversation under different dates or session ids collide.
 */
export function contentKeyOf(statement: string): string {
  return statement
    .split('\n')
    .map((line) => line.replace(/^\[[^\]]*\] \([^)]*\) /, ''))
    .join('\n');
}

/**
 * Enumerate a task population's session statements into per-task rows and split counts.
 *
 * Statement identity is a sha256 of the statement text; content identity is a sha256 of
 * `contentKeyOf(statement)`. `contentChars` sums the length of the first occurrence of each
 * distinct content, which is what a shared index would pay to extract once per content.
 */
export function censusOf(entries: readonly SharedTaskEntry[]): {
  readonly global: SharedCensusGlobal;
  readonly rows: readonly SharedCensusRow[];
} {
  const seenIds = new Set<string>();
  const statementSeen = new Set<string>();
  const contentSeen = new Set<string>();
  let instances = 0;
  let contentChars = 0;
  const rows: SharedCensusRow[] = [];
  for (const entry of entries) {
    if (seenIds.has(entry.id)) throw new RangeError(`census task ${entry.id} repeats`);
    seenIds.add(entry.id);
    const statements = new Set<string>();
    const contents = new Set<string>();
    let chars = 0;
    for (const statement of entry.statements) {
      chars += statement.length;
      statements.add(statement);
      const key = sha256Hex(contentKeyOf(statement));
      contents.add(key);
      if (!contentSeen.has(key)) {
        contentSeen.add(key);
        contentChars += statement.length;
      }
      statementSeen.add(sha256Hex(statement));
    }
    instances += entry.statements.length;
    rows.push({
      id: entry.id,
      sessions: entry.statements.length,
      uniqueStatements: statements.size,
      contentUnique: contents.size,
      chars,
    });
  }
  return {
    global: {
      tasks: entries.length,
      instances,
      statementDistinct: statementSeen.size,
      contentDistinct: contentSeen.size,
      contentChars,
    },
    rows,
  };
}

/**
 * Derive the ledger fixture from the released fixture, the R506 extraction record and the R502
 * residual ledger.
 *
 * The join between record and census is by sha256 of the extractor prompt: every extraction call
 * must match exactly one censused statement of its own task, and the record's `totals.sessions`
 * must equal the sessions censused over the target tasks. Nothing textual is stored beyond the 22
 * coverage task ids and classes.
 */
export function deriveSharedIndexFixture(
  entries: readonly SharedTaskEntry[],
  record: unknown,
  ledger: unknown,
  provenance: SharedIndexProvenance,
): SharedIndexFixture {
  const root = requireRecord(record, 'extract record');
  if (root['schema'] !== LME_EXTRACT_SCHEMA) {
    throw new RangeError(`extract record is not a ${LME_EXTRACT_SCHEMA} record`);
  }
  const ledgerRoot = requireRecord(ledger, 'residual ledger');
  if (ledgerRoot['schema'] !== LME_SHARED_LEDGER_SCHEMA) {
    throw new RangeError(`residual ledger is not a ${LME_SHARED_LEDGER_SCHEMA} ledger`);
  }
  const ledgerRows = ledgerRoot['rows'];
  if (!Array.isArray(ledgerRows)) throw new RangeError('residual ledger must carry a rows array');
  const baselineChars = new Map<string, number>();
  for (const raw of ledgerRows) {
    const row = requireRecord(raw, 'residual ledger row');
    const id = requireString(row['id'], 'residual ledger row.id');
    const baseline = requireRecord(row['baseline'], `residual ledger row ${id}.baseline`);
    baselineChars.set(id, requireInt(baseline['chars'], `residual ledger row ${id}.baseline.chars`, 0));
  }
  const { global, rows } = censusOf(entries);
  const statementsByTask = new Map<string, readonly string[]>();
  const promptChars = new Map<string, number>();
  for (const entry of entries) {
    statementsByTask.set(entry.id, entry.statements);
    for (const statement of entry.statements) {
      const key = sha256Hex(buildSessionExtractPrompt(statement));
      if (promptChars.has(key)) {
        throw new RangeError(`two statements share one extraction prompt: ${entry.id}`);
      }
      promptChars.set(key, statement.length);
    }
  }
  const items = root['items'];
  if (!Array.isArray(items) || items.length === 0) throw new RangeError('extract record.items must be a non-empty array');
  const calls: SharedCallRow[] = [];
  const coverage: SharedCoverageRow[] = [];
  let sessions = 0;
  for (const rawItem of items) {
    const item = requireRecord(rawItem, 'extract record item');
    const id = requireString(item['id'], 'extract record item.id');
    const statements = statementsByTask.get(id);
    if (statements === undefined) throw new RangeError(`extract record item ${id} is not a censused task`);
    const extraction = item['extraction'];
    if (!Array.isArray(extraction)) throw new RangeError(`extract record item ${id} carries no extraction array`);
    if (extraction.length !== statements.length) {
      throw new RangeError(
        `extract record item ${id}: ${String(extraction.length)} replies for ${String(statements.length)} sessions`,
      );
    }
    sessions += statements.length;
    for (const rawCall of extraction) {
      const call = requireRecord(rawCall, `extract record item ${id} call`);
      const promptSha = requireString(call['promptSha256'], `extract record item ${id} call.promptSha256`);
      const chars = promptChars.get(promptSha);
      if (chars === undefined) {
        throw new RangeError(`extract record item ${id} call ${promptSha.slice(0, 8)} matches no censused session`);
      }
      const usage = requireRecord(call['usage'], `extract record item ${id} call.usage`);
      const promptTokens = requireInt(usage['promptTokens'], `extract record item ${id} call.usage.promptTokens`, 1);
      const cachedTokens = requireInt(usage['cachedTokens'] ?? 0, `extract record item ${id} call.usage.cachedTokens`, 0);
      if (cachedTokens > promptTokens) {
        throw new RangeError(`extract record item ${id} call.usage.cachedTokens cannot exceed promptTokens`);
      }
      calls.push({
        chars,
        promptTokens,
        completionTokens: requireInt(
          usage['completionTokens'],
          `extract record item ${id} call.usage.completionTokens`,
          0,
        ),
        cachedTokens,
      });
    }
    const taskClass = item['coverageClass'];
    if (!isCoverageClass(taskClass)) throw new RangeError(`extract record item ${id} carries no coverage class`);
    const baseChars = baselineChars.get(id);
    if (baseChars === undefined) throw new RangeError(`residual ledger has no baseline row for ${id}`);
    const pack = requireRecord(item['pack'], `extract record item ${id}.pack`);
    const rendered = pack['rendered'];
    if (typeof rendered !== 'string') throw new RangeError(`extract record item ${id}.pack.rendered must be a string`);
    coverage.push({
      id,
      taskClass,
      recovered: requireBool(item['correct'], `extract record item ${id}.correct`),
      baselineChars: baseChars,
      packChars: rendered.length,
    });
  }
  const totals = requireRecord(root['totals'], 'extract record.totals');
  const recordedSessions = requireInt(totals['sessions'], 'extract record.totals.sessions', 1);
  if (recordedSessions !== sessions) {
    throw new RangeError(`extract record.totals.sessions ${String(recordedSessions)} disagrees with ${String(sessions)} censused sessions`);
  }
  return {
    schema: LME_SHARED_FIXTURE_SCHEMA,
    dataset: {
      name: 'LongMemEval-S (cleaned release, 500-task official split)',
      tasks: rows.length,
      releaseSha256: LME_READ_ADMISSION_FIXTURE_SHA256,
    },
    provenance,
    pilot: { tasks: items.length, sessions, promptsMatched: calls.length },
    census: global,
    rows,
    calls,
    coverage,
  };
}

/** Validate a fixture read from disk; throws a RangeError naming the first malformed field. */
export function validateSharedIndexFixture(value: unknown): SharedIndexFixture {
  const record = requireRecord(value, 'fixture');
  if (record['schema'] !== LME_SHARED_FIXTURE_SCHEMA) {
    throw new RangeError(`fixture schema must be ${LME_SHARED_FIXTURE_SCHEMA}`);
  }
  const datasetRaw = requireRecord(record['dataset'], 'fixture.dataset');
  const provenanceRaw = requireRecord(record['provenance'], 'fixture.provenance');
  const pilotRaw = requireRecord(record['pilot'], 'fixture.pilot');
  const censusRaw = requireRecord(record['census'], 'fixture.census');
  const rowsRaw = record['rows'];
  if (!Array.isArray(rowsRaw) || rowsRaw.length === 0) throw new RangeError('fixture.rows must be a non-empty array');
  const rows: SharedCensusRow[] = [];
  const rowIds = new Set<string>();
  for (const [index, raw] of rowsRaw.entries()) {
    const row = requireRecord(raw, `fixture.rows[${String(index)}]`);
    const id = requireString(row['id'], `fixture.rows[${String(index)}].id`);
    if (rowIds.has(id)) throw new RangeError(`fixture.rows[${String(index)}].id duplicates task ${id}`);
    rowIds.add(id);
    const sessions = requireInt(row['sessions'], `fixture.rows[${String(index)}].sessions`, 0);
    const uniqueStatements = requireInt(
      row['uniqueStatements'],
      `fixture.rows[${String(index)}].uniqueStatements`,
      0,
    );
    if (uniqueStatements > sessions) {
      throw new RangeError(`fixture.rows[${String(index)}].uniqueStatements cannot exceed sessions`);
    }
    const contentUnique = requireInt(row['contentUnique'], `fixture.rows[${String(index)}].contentUnique`, 0);
    if (contentUnique > uniqueStatements) {
      throw new RangeError(`fixture.rows[${String(index)}].contentUnique cannot exceed uniqueStatements`);
    }
    rows.push({
      id,
      sessions,
      uniqueStatements,
      contentUnique,
      chars: requireInt(row['chars'], `fixture.rows[${String(index)}].chars`, 0),
    });
  }
  if (rows.length !== LME_SHARED_TASKS) {
    throw new RangeError(`fixture.rows must number ${String(LME_SHARED_TASKS)} tasks`);
  }
  const census: SharedCensusGlobal = {
    tasks: requireInt(censusRaw['tasks'], 'fixture.census.tasks', 1),
    instances: requireInt(censusRaw['instances'], 'fixture.census.instances', 1),
    statementDistinct: requireInt(censusRaw['statementDistinct'], 'fixture.census.statementDistinct', 1),
    contentDistinct: requireInt(censusRaw['contentDistinct'], 'fixture.census.contentDistinct', 1),
    contentChars: requireInt(censusRaw['contentChars'], 'fixture.census.contentChars', 0),
  };
  if (census.tasks !== rows.length) {
    throw new RangeError(`fixture.census.tasks ${String(census.tasks)} does not match ${String(rows.length)} rows`);
  }
  if (census.statementDistinct > census.instances) {
    throw new RangeError('fixture.census.statementDistinct cannot exceed instances');
  }
  if (census.contentDistinct > census.statementDistinct) {
    throw new RangeError('fixture.census.contentDistinct cannot exceed statementDistinct');
  }
  const releaseSha = requireString(datasetRaw['releaseSha256'], 'fixture.dataset.releaseSha256');
  if (releaseSha !== LME_READ_ADMISSION_FIXTURE_SHA256) {
    throw new RangeError('fixture.dataset.releaseSha256 is not the released LongMemEval-S fixture');
  }
  const tasks = requireInt(datasetRaw['tasks'], 'fixture.dataset.tasks', 1);
  if (tasks !== rows.length) {
    throw new RangeError(`fixture.dataset.tasks ${String(tasks)} does not match ${String(rows.length)} rows`);
  }
  const callsRaw = record['calls'];
  if (!Array.isArray(callsRaw) || callsRaw.length === 0) throw new RangeError('fixture.calls must be a non-empty array');
  if (callsRaw.length !== LME_SHARED_CALLS) {
    throw new RangeError(`fixture.calls must number ${String(LME_SHARED_CALLS)} calls`);
  }
  const calls: SharedCallRow[] = [];
  for (const [index, raw] of callsRaw.entries()) {
    const call = requireRecord(raw, `fixture.calls[${String(index)}]`);
    const promptTokens = requireInt(call['promptTokens'], `fixture.calls[${String(index)}].promptTokens`, 1);
    const cachedTokens = requireInt(call['cachedTokens'], `fixture.calls[${String(index)}].cachedTokens`, 0);
    if (cachedTokens > promptTokens) {
      throw new RangeError(`fixture.calls[${String(index)}].cachedTokens cannot exceed promptTokens`);
    }
    calls.push({
      chars: requireInt(call['chars'], `fixture.calls[${String(index)}].chars`, 1),
      promptTokens,
      completionTokens: requireInt(call['completionTokens'], `fixture.calls[${String(index)}].completionTokens`, 0),
      cachedTokens,
    });
  }
  const coverageRaw = record['coverage'];
  if (!Array.isArray(coverageRaw)) throw new RangeError('fixture.coverage must be an array');
  if (coverageRaw.length !== LME_SHARED_TARGETS) {
    throw new RangeError(`fixture.coverage must number ${String(LME_SHARED_TARGETS)} rows`);
  }
  const coverage: SharedCoverageRow[] = [];
  const coverageIds = new Set<string>();
  for (const [index, raw] of coverageRaw.entries()) {
    const row = requireRecord(raw, `fixture.coverage[${String(index)}]`);
    const id = requireString(row['id'], `fixture.coverage[${String(index)}].id`);
    if (coverageIds.has(id)) throw new RangeError(`fixture.coverage[${String(index)}].id duplicates ${id}`);
    coverageIds.add(id);
    const taskClass = row['taskClass'];
    if (!isCoverageClass(taskClass)) {
      throw new RangeError(`fixture.coverage[${String(index)}].taskClass is unknown: ${String(taskClass)}`);
    }
    coverage.push({
      id,
      taskClass,
      recovered: requireBool(row['recovered'], `fixture.coverage[${String(index)}].recovered`),
      baselineChars: requireInt(row['baselineChars'], `fixture.coverage[${String(index)}].baselineChars`, 0),
      packChars: requireInt(row['packChars'], `fixture.coverage[${String(index)}].packChars`, 0),
    });
  }
  const pilot = {
    tasks: requireInt(pilotRaw['tasks'], 'fixture.pilot.tasks', 1),
    sessions: requireInt(pilotRaw['sessions'], 'fixture.pilot.sessions', 1),
    promptsMatched: requireInt(pilotRaw['promptsMatched'], 'fixture.pilot.promptsMatched', 0),
  };
  if (pilot.tasks !== coverage.length) {
    throw new RangeError(`fixture.pilot.tasks ${String(pilot.tasks)} does not match ${String(coverage.length)} coverage rows`);
  }
  if (pilot.promptsMatched !== calls.length) {
    throw new RangeError(`fixture.pilot.promptsMatched ${String(pilot.promptsMatched)} does not match ${String(calls.length)} calls`);
  }
  return {
    schema: LME_SHARED_FIXTURE_SCHEMA,
    dataset: {
      name: requireString(datasetRaw['name'], 'fixture.dataset.name'),
      tasks,
      releaseSha256: releaseSha,
    },
    provenance: {
      recordPath: requireString(provenanceRaw['recordPath'], 'fixture.provenance.recordPath'),
      recordSha256: requireString(provenanceRaw['recordSha256'], 'fixture.provenance.recordSha256'),
      ledgerPath: requireString(provenanceRaw['ledgerPath'], 'fixture.provenance.ledgerPath'),
      ledgerSha256: requireString(provenanceRaw['ledgerSha256'], 'fixture.provenance.ledgerSha256'),
    },
    pilot,
    census,
    rows,
    calls,
    coverage,
  };
}

function sumOf<T>(rows: readonly T[], pick: (row: T) => number): number {
  let total = 0;
  for (const row of rows) total += pick(row);
  return total;
}

type Fit = {
  readonly slope: number;
  readonly intercept: number;
  readonly r2: number;
  readonly rmse: number;
  readonly maxAbsResidual: number;
};

/** Least-squares fit of prompt tokens on statement characters over the calibration calls. */
function fitOf(calls: readonly SharedCallRow[]): Fit {
  const n = calls.length;
  const sxx = sumOf(calls, (call) => call.chars * call.chars);
  const sxy = sumOf(calls, (call) => call.chars * call.promptTokens);
  const sx = sumOf(calls, (call) => call.chars);
  const sy = sumOf(calls, (call) => call.promptTokens);
  const syy = sumOf(calls, (call) => call.promptTokens * call.promptTokens);
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  const intercept = (sy - slope * sx) / n;
  let ssRes = 0;
  let maxAbsResidual = 0;
  for (const call of calls) {
    const residual = call.promptTokens - (intercept + slope * call.chars);
    ssRes += residual * residual;
    maxAbsResidual = Math.max(maxAbsResidual, Math.abs(residual));
  }
  const r2 = 1 - ssRes / (syy - (sy * sy) / n);
  return { slope, intercept, r2, rmse: Math.sqrt(ssRes / n), maxAbsResidual };
}

function billOf(
  calls: number,
  promptTokens: number,
  completionTokens: number,
  cachedTokens: number,
  rate: BandRates,
): SharedBill {
  const miss = promptTokens - cachedTokens;
  const usd = (miss * rate.miss + cachedTokens * rate.hit + completionTokens * rate.out) / 1_000_000;
  const cny = round4(usd * CNY_PER_USD);
  return {
    calls,
    promptTokens,
    completionTokens,
    cachedTokens,
    usd: round6(usd),
    cny,
    multipleOfBaseline: round4(cny / LME_SHARED_BASELINE_CNY),
    multipleOfCeiling: round4(cny / LME_SHARED_GATES.armCeilingCny),
    fitsCeiling: cny <= LME_SHARED_GATES.armCeilingCny,
  };
}

/** Build the ledger record from a validated fixture; every number is arithmetic over its rows. */
export function buildSharedIndexRecord(fixture: SharedIndexFixture, source: SharedIndexSource): SharedIndexRecord {
  const rate = sharedRateOf('deepseek-flash');
  const gates = LME_SHARED_GATES;
  const calls = fixture.calls;
  const n = calls.length;
  const charsSum = sumOf(calls, (call) => call.chars);
  const promptSum = sumOf(calls, (call) => call.promptTokens);
  const completionSum = sumOf(calls, (call) => call.completionTokens);
  const cachedSum = sumOf(calls, (call) => call.cachedTokens);
  const fit = fitOf(calls);
  const meanCompletion = completionSum / n;
  const censusRows = fixture.rows;
  const census = fixture.census;
  const charsTotal = sumOf(censusRows, (row) => row.chars);
  const instancesFromRows = sumOf(censusRows, (row) => row.sessions);
  const statementDuplicated = census.instances - census.statementDistinct;
  const contentDuplicated = census.instances - census.contentDistinct;
  const predicted = (callCount: number, chars: number): number =>
    Math.round(fit.intercept * callCount + fit.slope * chars);
  const naive = billOf(
    census.instances,
    predicted(census.instances, charsTotal),
    Math.round(meanCompletion * census.instances),
    0,
    rate,
  );
  const shared = billOf(
    census.contentDistinct,
    predicted(census.contentDistinct, census.contentChars),
    Math.round(meanCompletion * census.contentDistinct),
    0,
    rate,
  );
  const oracle = billOf(n, promptSum, completionSum, cachedSum, rate);
  const recoveredByClass = { truncated: 0, unretGold: 0, unretOther: 0, numeric: 0 } as Record<
    SharedCoverageClass,
    number
  >;
  let recovered = 0;
  for (const row of fixture.coverage) {
    if (!row.recovered) continue;
    recovered += 1;
    recoveredByClass[row.taskClass] += 1;
  }
  const coverageMisses = fixture.coverage.length;
  const measuredCeilingTasks = gates.baselineCorrect + recovered;
  const classCeilingTasks = gates.baselineCorrect + coverageMisses;
  const sotaTasks = Math.round(gates.sotaRate * LME_SHARED_TASKS);
  const baselineCharsMean = sumOf(fixture.coverage, (row) => row.baselineChars) / coverageMisses;
  const notesCharsMean = sumOf(fixture.coverage, (row) => row.packChars) / coverageMisses;
  const notesChars = fixture.coverage.map((row) => row.packChars);
  const censusConsistent =
    census.tasks === censusRows.length &&
    instancesFromRows === census.instances &&
    census.statementDistinct <= census.instances &&
    census.contentDistinct <= census.statementDistinct &&
    census.contentChars <= charsTotal;
  const calibrationGate = fit.r2 >= gates.fitR2Floor;
  const sharingGate = contentDuplicated / census.instances >= gates.sharingShareFloor;
  const costGate = shared.fitsCeiling;
  const coverageGate = round4(measuredCeilingTasks / LME_SHARED_TASKS) >= gates.sotaRate;
  const promptJoin =
    fixture.pilot.promptsMatched === n &&
    fixture.pilot.sessions === n &&
    fixture.pilot.tasks === coverageMisses &&
    n === LME_SHARED_CALLS;
  const verdicts = {
    promptJoin,
    censusConsistent,
    calibrationGate,
    sharingGate,
    costGate,
    coverageGate,
  };
  const outcome: 'proceed' | 'retire' = sharedOutcomeOf(verdicts);
  const reason =
    `statement identity shares ${String(statementDuplicated)} of ${String(census.instances)} extraction calls; ` +
    `content identity shares ${String(contentDuplicated)} (${(round4(contentDuplicated / census.instances) * 100).toFixed(1)}%), ` +
    `billing CNY ${shared.cny.toFixed(4)} (${shared.multipleOfCeiling.toFixed(2)}x the CNY ${String(gates.armCeilingCny)} ceiling, ` +
    `${shared.multipleOfBaseline.toFixed(2)}x the CNY ${LME_SHARED_BASELINE_CNY.toFixed(4)} baseline); naive billing is ` +
    `CNY ${naive.cny.toFixed(4)}; ${String(recovered)} of ${String(coverageMisses)} coverage misses recovered caps the split at ` +
    `${String(measuredCeilingTasks)}/${String(LME_SHARED_TASKS)} = ${(round4(measuredCeilingTasks / LME_SHARED_TASKS) * 100).toFixed(1)}% ` +
    `against the ${(gates.sotaRate * 100).toFixed(1)}% reference`;
  return {
    schema: LME_SHARED_SCHEMA,
    metric: LME_SHARED_METRIC,
    source,
    dataset: fixture.dataset,
    provenance: fixture.provenance,
    pilot: fixture.pilot,
    rates: {
      card: RATE_CARD.name,
      model: 'deepseek-flash',
      band: 'off_peak',
      cnyPerUsd: CNY_PER_USD,
      rates: rate,
    },
    census: {
      tasks: census.tasks,
      instances: census.instances,
      statementDistinct: census.statementDistinct,
      contentDistinct: census.contentDistinct,
      statementShare: round4(statementDuplicated / census.instances),
      contentShare: round4(contentDuplicated / census.instances),
      charsTotal,
      contentChars: census.contentChars,
      meanCharsPerInstance: round4(charsTotal / census.instances),
      meanCharsPerContent: round4(census.contentChars / census.contentDistinct),
    },
    calibration: {
      calls: n,
      charsSum,
      promptTokens: promptSum,
      completionTokens: completionSum,
      cachedTokens: cachedSum,
      meanChars: round4(charsSum / n),
      meanPromptTokens: round4(promptSum / n),
      meanCompletionTokens: round4(meanCompletion),
      slope: round6(fit.slope),
      intercept: round6(fit.intercept),
      r2: round6(fit.r2),
      rmse: round4(fit.rmse),
      maxAbsResidual: round4(fit.maxAbsResidual),
    },
    bills: { naive, shared, oracle },
    coverage: {
      coverageMisses,
      recovered,
      recoveredShare: round4(recovered / coverageMisses),
      recoveredByClass,
      baselineCorrect: gates.baselineCorrect,
      measuredCeilingTasks,
      measuredCeilingRate: round4(measuredCeilingTasks / LME_SHARED_TASKS),
      classCeilingTasks,
      classCeilingRate: round4(classCeilingTasks / LME_SHARED_TASKS),
      sotaTasks,
      sotaRate: gates.sotaRate,
      gapToSotaTasks: measuredCeilingTasks - sotaTasks,
      gapToSotaPp: round4((measuredCeilingTasks / LME_SHARED_TASKS - gates.sotaRate) * 100),
      pack: {
        tasks: coverageMisses,
        baselineCharsMean: round4(baselineCharsMean),
        notesCharsMean: round4(notesCharsMean),
        compression: round4(baselineCharsMean / notesCharsMean),
        notesCharsMin: Math.min(...notesChars),
        notesCharsMax: Math.max(...notesChars),
      },
    },
    verdicts,
    verdict: { outcome, dispatchRecommended: false, reason },
    limitations: LME_SHARED_LIMITATIONS,
    cost: { calls: 0, cny: 0 },
  };
}

/** Rebuild the record from the fixture and refuse any byte that drifted from the inputs. */
export function checkSharedIndexRecord(
  record: SharedIndexRecord,
  fixture: SharedIndexFixture,
  source: SharedIndexSource,
): void {
  if (record.schema !== LME_SHARED_SCHEMA) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== source.sha256) throw new RangeError('source sha256 mismatch');
  if (JSON.stringify(record) !== JSON.stringify(buildSharedIndexRecord(fixture, source))) {
    throw new RangeError('record drifted from inputs');
  }
}

/**
 * The outcome rule: `proceed` only when the join, the census, the fit, the price and the reach
 * all hold; `retire` otherwise. Exported so a test can drive both sides of the rule directly,
 * because on the registered split the reach gate can never hold (22 coverage misses against the
 * 30 recoveries 94.0% would need).
 */
export function sharedOutcomeOf(verdicts: SharedIndexRecord['verdicts']): 'proceed' | 'retire' {
  return verdicts.promptJoin &&
    verdicts.censusConsistent &&
    verdicts.calibrationGate &&
    verdicts.costGate &&
    verdicts.coverageGate
    ? 'proceed'
    : 'retire';
}

/** The record's stdout reading: census, calibration, three bills, coverage and verdict. */
export function sharedIndexLines(record: SharedIndexRecord): string[] {
  const { census, calibration, bills, coverage, verdict } = record;
  return [
    `metric: ${record.metric}`,
    `census: ${census.tasks} tasks, ${census.instances} sessions, statement distinct ${census.statementDistinct} (share ${(census.statementShare * 100).toFixed(2)}%), content distinct ${census.contentDistinct} (share ${(census.contentShare * 100).toFixed(2)}%), chars ${census.charsTotal} / content ${census.contentChars}`,
    `calibration: ${calibration.calls} calls, slope ${calibration.slope.toFixed(6)} tokens/char, intercept ${calibration.intercept.toFixed(6)}, R2 ${calibration.r2.toFixed(4)}, rmse ${calibration.rmse.toFixed(2)}, max ${calibration.maxAbsResidual.toFixed(2)}, mean ${calibration.meanPromptTokens.toFixed(2)} in / ${calibration.meanCompletionTokens.toFixed(2)} out`,
    `bill naive: ${bills.naive.calls} calls, CNY ${bills.naive.cny.toFixed(4)} (${bills.naive.multipleOfCeiling.toFixed(2)}x ceiling, ${bills.naive.multipleOfBaseline.toFixed(2)}x baseline), fits ${String(bills.naive.fitsCeiling)}`,
    `bill shared: ${bills.shared.calls} calls, CNY ${bills.shared.cny.toFixed(4)} (${bills.shared.multipleOfCeiling.toFixed(2)}x ceiling, ${bills.shared.multipleOfBaseline.toFixed(2)}x baseline), fits ${String(bills.shared.fitsCeiling)}`,
    `bill oracle: ${bills.oracle.calls} calls, CNY ${bills.oracle.cny.toFixed(4)} (${bills.oracle.multipleOfCeiling.toFixed(2)}x ceiling), fits ${String(bills.oracle.fitsCeiling)}`,
    `coverage: ${coverage.recovered}/${coverage.coverageMisses} recovered (${(coverage.recoveredShare * 100).toFixed(1)}%), measured ceiling ${coverage.measuredCeilingTasks}/${String(LME_SHARED_TASKS)} = ${(coverage.measuredCeilingRate * 100).toFixed(1)}%, class ceiling ${coverage.classCeilingTasks}/${String(LME_SHARED_TASKS)} = ${(coverage.classCeilingRate * 100).toFixed(1)}%, gap to ${(coverage.sotaRate * 100).toFixed(1)}% is ${coverage.gapToSotaTasks} tasks (${coverage.gapToSotaPp.toFixed(1)} pp), pack ${coverage.pack.notesCharsMean.toFixed(1)} vs ${coverage.pack.baselineCharsMean.toFixed(1)} chars (${coverage.pack.compression.toFixed(2)}x smaller)`,
    `verdict: outcome ${verdict.outcome}, dispatch ${String(verdict.dispatchRecommended)} — ${verdict.reason}`,
    `cost: CNY ${record.cost.cny}, ${record.cost.calls} calls`,
  ];
}
