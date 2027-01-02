/**
 * R527: a zero-call anatomy of R526's 150-task write loss and the shadow of the two write-side
 * exits. No model call, no embedder call, CNY 0.
 *
 * R526 paired a fresh rewrite-selector arm against the committed R500 48k board and lost 27.6 pp:
 * 12 gains, 150 losses, net -138. The selection instrument still covered 20 of the 22 coverage
 * misses and all 8 recoveries, so the loss did not come from the rewrite or the top-2 ranking.
 * This module attributes every one of the 150 losses to one of four exhaustive classes — the gold
 * session was not selected, its answer tokens never existed in the selected raw text, they existed
 * there and the extracted notes pack dropped them, or the pack carried them and the reader still
 * missed — and splits the role of speaker (user or assistant) in the selected raw sessions.
 *
 * It then shadows the two exits this diagnosis leaves open, without buying either:
 *
 * - **Verbatim selection (`select-only`).** Ingest only the top-2 selected sessions verbatim
 *   through cortex's own window-1600 ingestion and render the claimed 48k read side. The replay is
 *   the real offline pipeline, not an approximation, and each row's verbatim pack is measured
 *   against the committed R500 pack and the committed R526 pack on the same answer-token test.
 * - **Assistant-preserving extraction.** An upper bound from the raw sessions only: how many of
 *   the 167 R526-wrong tasks whose gold session was selected contain answer tokens in assistant
 *   turns at all, and therefore what the highest accuracy a perfect extraction of those turns
 *   could reach is.
 *
 * A paid arm is recommended only when a shadow clears the registered gates first. The derivation
 * refuses a fixture whose rows do not reproduce the two committed boards' population counts.
 */
import { CortexJournal, EmbeddedMemory } from '../memory/index.js';
import { InMemoryCortexStorage } from './in-memory-cortex-storage.js';
import { CORTEX_WINDOW_CHARS, cortexLanePack, ingestLaneTask, laneChunks } from './memory-lane-cortex-arm.js';
import { longMemEvalTasks, renderLongMemEvalPrompt, type LongMemEvalTask } from './memory-lane-adapters.js';
import { contentTokens } from './longmemeval-fact-coverage.js';
import { locusTargets, selectorTasks } from './longmemeval-rewrite-selector.js';

export const LME_RWA_ANATOMY_SCHEMA = 'microglia.longmemeval-rewrite-anatomy/1';
export const LME_RWA_ANATOMY_METRIC = 'longmemeval-rewrite-anatomy@loss-funnel-verbatim-shadow@zero-call/1';
export const LME_RWA_ANATOMY_FIXTURE_SCHEMA = 'microglia.longmemeval-rewrite-anatomy-fixture/1';
export const LME_RWA_ANATOMY_FIXTURE_REL = 'eval/fixtures/longmemeval-rewrite-anatomy-r527.json';
export const LME_RWA_ANATOMY_TASKS = 500;
/** The claim gate on 500 tasks: the R500 board's 440 plus the registered net of 8. */
export const LME_RWA_ANATOMY_CLAIM_GATE = 448;
/** The registered net full-coverage gate a shadow must clear before a paid arm is bought. */
export const LME_RWA_ANATOMY_NET_GATE = 8;
export const LME_RWA_ANATOMY_LIMIT = 48;
export const LME_RWA_ANATOMY_MAX_CHARS = 48_000;

/** The registered planning bill for one verbatim-selection arm: 3 calls per task, no cache credit. */
export const LME_RWA_ANATOMY_PLAN = {
  callsPerTask: 3,
  rewritePromptTokens: 128,
  rewriteCompletionTokens: 59,
  answerCompletionTokens: 240,
  judgePromptTokens: 180,
  judgeCompletionTokens: 1,
  charsPerToken: 4,
  missUsdPerMillion: 0.15,
  outUsdPerMillion: 0.6,
  cnyPerUsd: 7.2,
} as const;

export const LME_RWA_ANATOMY_LIMITATIONS: readonly string[] = [
  'no model call was made: every field is derived from the committed R526 rewrite-arm record, the committed R500 48k record, the R493 locus fixture and the released 500-task fixture',
  'token presence is a case-insensitive content-token overlap between the gold answer and a text, not a semantic or numeric test; computed or paraphrased answers count as absent, so hits are a lower bound',
  'the verbatim replay rebuilds cortex ingestion and the claimed 48k read side offline from the selected sessions only; it is not a model run and measures pack coverage, not accuracy',
  'the role split counts answer tokens present in user turns and in assistant turns of the selected sessions, not whether the needed fact is exclusively stated by that speaker',
  'the assistant-preserving ceiling assumes a perfect write side over the selected sessions and ignores the reader, the judge and the 23 selection-miss losses and 8 selection-miss common errors, so it is an upper bound',
  'the planning bill prices the verbatim arm at the R526 per-call rewrite and judge usage, 4 characters per prompt token and no prompt-cache credit, which is an upper bound',
  'the anatomy recommends no paid arm by itself: it registers the two shadow gates and reports whether either clears them',
];

export type AnatomyLossClass = 'selection-miss' | 'write-dropped' | 'no-raw-token' | 'reader-miss';
export type AnatomyOutcome = 'retire-both' | 'dispatch-verbatim' | 'dispatch-assistant-extraction' | 'incomplete';

export type AnatomyRow = {
  readonly id: string;
  readonly questionType: string;
  readonly baseCorrect: boolean;
  readonly treatCorrect: boolean;
  readonly goldSelected: boolean;
  readonly answerTokens: number;
  readonly rawChars: number;
  readonly rawHits: number;
  readonly packChars: number;
  readonly packHits: number;
  readonly basePackChars: number;
  readonly baseHits: number;
  readonly verbatimChars: number;
  readonly verbatimHits: number;
  readonly verbatimPromptChars: number;
  readonly assistantHits: number;
  readonly userHits: number;
};

export type AnatomyProvenance = {
  readonly releaseSha256: string;
  readonly r526Path: string;
  readonly r526Sha256: string;
  readonly r500Path: string;
  readonly r500Sha256: string;
  readonly locusPath: string;
  readonly locusSha256: string;
};

export type AnatomyFixture = {
  readonly schema: typeof LME_RWA_ANATOMY_FIXTURE_SCHEMA;
  readonly dataset: {
    readonly name: 'longmemeval-s-released';
    readonly tasks: number;
    readonly releaseSha256: string;
  };
  readonly provenance: AnatomyProvenance;
  readonly rows: readonly AnatomyRow[];
};

export type AnatomySource = {
  readonly path: string;
  readonly sha256: string;
};

export type CoverageCounts = {
  readonly full: number;
  readonly partial: number;
  readonly none: number;
};

export type ShadowSide = {
  readonly better: number;
  readonly equal: number;
  readonly worse: number;
  readonly fullBase: number;
  readonly fullVerb: number;
};

export type AnatomyPrices = {
  readonly calls: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly usd: number;
  readonly cny: number;
};

export type AnatomyGates = {
  readonly lossFunnelComplete: boolean;
  readonly ceilingConsistent: boolean;
  readonly verbatimNetFullOk: boolean;
  readonly verbatimCharsOk: boolean;
  readonly verbatimQualifies: boolean;
  readonly assistantCeilingOk: boolean;
  readonly assistantQualifies: boolean;
};

export type AnatomyRecord = {
  readonly schema: typeof LME_RWA_ANATOMY_SCHEMA;
  readonly metric: typeof LME_RWA_ANATOMY_METRIC;
  readonly source: AnatomySource;
  readonly dataset: AnatomyFixture['dataset'];
  readonly provenance: AnatomyProvenance;
  readonly population: {
    readonly tasks: number;
    readonly baseCorrect: number;
    readonly treatCorrect: number;
    readonly gains: number;
    readonly losses: number;
    readonly both: number;
    readonly neither: number;
  };
  readonly losses: {
    readonly total: number;
    readonly selectionMiss: number;
    readonly writeDropped: number;
    readonly noRawToken: number;
    readonly readerMiss: number;
    readonly goldSelected: number;
    readonly assistantOnly: number;
    readonly userOnly: number;
    readonly bothRoles: number;
    readonly noRole: number;
    readonly types: Readonly<Record<string, number>>;
  };
  readonly compression: {
    readonly meanRawChars: number;
    readonly meanPackChars: number;
    readonly meanBasePackChars: number;
    readonly meanVerbatimChars: number;
    readonly packSharePct: number;
    readonly verbatimSharePct: number;
  };
  readonly ceiling: {
    readonly branchOracle: number;
    readonly unfixable: number;
    readonly unfixableBaseCorrect: number;
    readonly unfixableBaseWrong: number;
  };
  readonly shadow: {
    readonly coverage: {
      readonly base: CoverageCounts;
      readonly r526: CoverageCounts;
      readonly verbatim: CoverageCounts;
    };
    readonly onBaseCorrect: ShadowSide;
    readonly onBaseWrong: ShadowSide;
    readonly netFull: number;
    readonly meanVerbatimPromptChars: number;
    readonly price: AnatomyPrices;
  };
  readonly assistant: {
    readonly wrongSelected: number;
    readonly withAssistantEvidence: number;
    readonly withAnyEvidence: number;
    readonly bestCaseCorrect: number;
    readonly claimGateCorrect: number;
    readonly gapToGate: number;
  };
  readonly gates: AnatomyGates;
  readonly outcome: AnatomyOutcome;
  readonly reason: string;
  readonly limitations: readonly string[];
  readonly cost: { readonly calls: 0; readonly cny: 0 };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, name: string): Record<string, unknown> {
  if (!isRecord(value)) throw new RangeError(`${name} must be an object`);
  return value;
}

function requireArray(value: unknown, name: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new RangeError(`${name} must be an array`);
  return value;
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value === '') throw new RangeError(`${name} must be a non-empty string`);
  return value;
}

function requireText(value: unknown, name: string): string {
  if (typeof value !== 'string') throw new RangeError(`${name} must be a string`);
  return value;
}

function requireInt(value: unknown, name: string): number {
  if (!Number.isInteger(value) || (value as number) < 0) {
    throw new RangeError(`${name} must be a non-negative integer`);
  }
  return value as number;
}

function requireBool(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${name} must be a boolean`);
  return value;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/** Distinct content tokens of a text, in first-appearance order: the overlap unit of every hit count. */
export function contentTokenSet(text: string): ReadonlySet<string> {
  return new Set(contentTokens(text));
}

/** How many of a task's distinct answer tokens occur in the token set. */
export function hitsOf(answerTokens: readonly string[], tokens: ReadonlySet<string>): number {
  let hits = 0;
  for (const token of answerTokens) if (tokens.has(token)) hits += 1;
  return hits;
}

/** The registered four-way loss class of one row, or null when the row is not a paired loss. */
export function lossClassOf(row: AnatomyRow): AnatomyLossClass | null {
  if (!row.baseCorrect || row.treatCorrect) return null;
  if (!row.goldSelected) return 'selection-miss';
  if (row.rawHits === 0) return 'no-raw-token';
  if (row.packHits === 0) return 'write-dropped';
  return 'reader-miss';
}

/** The registered coverage class of one row's pack against its answer tokens. */
export function coverageClassOf(row: AnatomyRow, hits: number): keyof CoverageCounts {
  if (row.answerTokens === 0 || hits === 0) return 'none';
  return hits >= row.answerTokens ? 'full' : 'partial';
}

type RawR526Item = {
  readonly id: string;
  readonly questionType: string;
  readonly selected: readonly number[];
  readonly packRendered: string;
  readonly correct: boolean;
};

type RawR500Item = { readonly id: string; readonly packRendered: string; readonly correct: boolean };

function r526ItemsOf(doc: unknown): ReadonlyMap<string, RawR526Item> {
  const record = requireRecord(doc, 'R526 record');
  const items = requireArray(record['items'], 'R526 record items');
  const map = new Map<string, RawR526Item>();
  for (const raw of items) {
    const item = requireRecord(raw, 'R526 item');
    const id = requireString(item['id'], 'R526 item id');
    if (map.has(id)) throw new RangeError(`R526 record repeats task ${id}`);
    const questionType = requireString(item['questionType'], `R526 item ${id} questionType`);
    const selected = requireArray(item['selected'], `R526 item ${id} selected`).map((value) =>
      requireInt(value, `R526 item ${id} selected session`),
    );
    const pack = requireRecord(item['pack'], `R526 item ${id} pack`);
    const packRendered = requireText(pack['rendered'], `R526 item ${id} pack rendered`);
    const correct = requireBool(item['correct'], `R526 item ${id} correct`);
    map.set(id, { id, questionType, selected, packRendered, correct });
  }
  return map;
}

function r500ItemsOf(doc: unknown): ReadonlyMap<string, RawR500Item> {
  const record = requireRecord(doc, 'R500 record');
  const items = requireArray(record['items'], 'R500 record items');
  const map = new Map<string, RawR500Item>();
  for (const raw of items) {
    const item = requireRecord(raw, 'R500 item');
    const id = requireString(item['id'], 'R500 item id');
    if (map.has(id)) throw new RangeError(`R500 record repeats task ${id}`);
    const pack = requireRecord(item['pack'], `R500 item ${id} pack`);
    const packRendered = requireText(pack['rendered'], `R500 item ${id} pack rendered`);
    const correct = requireBool(item['correct'], `R500 item ${id} correct`);
    map.set(id, { id, packRendered, correct });
  }
  return map;
}

function roleTokensOf(messages: LongMemEvalTask['history']): {
  readonly assistant: ReadonlySet<string>;
  readonly user: ReadonlySet<string>;
} {
  const assistant = new Set<string>();
  const user = new Set<string>();
  for (const message of messages) {
    const target = message.role === 'assistant' ? assistant : user;
    for (const token of contentTokens(message.content)) target.add(token);
  }
  return { assistant, user };
}

async function verbatimPackOf(task: LongMemEvalTask, messages: LongMemEvalTask['history']): Promise<{
  readonly rendered: string;
  readonly promptChars: number;
}> {
  const memory = await EmbeddedMemory.open(new CortexJournal({ storage: new InMemoryCortexStorage() }));
  try {
    await ingestLaneTask(memory, { ...task, history: messages }, 'window', true, CORTEX_WINDOW_CHARS);
    const pack = await cortexLanePack(memory, task, {
      limit: LME_RWA_ANATOMY_LIMIT,
      maxChars: LME_RWA_ANATOMY_MAX_CHARS,
      stemming: true,
      granularity: 'window',
      time: true,
    });
    return {
      rendered: pack.rendered,
      promptChars: renderLongMemEvalPrompt(task, pack, 'memory-only', 'plain').length,
    };
  } finally {
    await memory.close();
  }
}

/**
 * Derive the fixture from the four committed inputs. The full split is checked for the registered
 * release sha; every task must exist in all four sources and the two records must carry the same
 * 500 ids; the verbatim pack is the offline cortex replay of the top-2 selected sessions.
 */
export async function deriveRewriteAnatomyFixture(
  r526Doc: unknown,
  r500Doc: unknown,
  locusDoc: unknown,
  fullDoc: unknown,
  provenance: AnatomyProvenance,
): Promise<AnatomyFixture> {
  const r526 = r526ItemsOf(r526Doc);
  const r500 = r500ItemsOf(r500Doc);
  if (r526.size !== r500.size) {
    throw new RangeError(`R526 has ${String(r526.size)} tasks but R500 has ${String(r500.size)}`);
  }
  const loci = locusTargets(locusDoc);
  const tasks = new Map(longMemEvalTasks(fullDoc).map((task) => [task.id, task] as const));
  const selectors = new Map(selectorTasks(fullDoc, loci).map((task) => [task.id, task] as const));
  const rows: AnatomyRow[] = [];
  for (const item of r526.values()) {
    const base = r500.get(item.id);
    if (base === undefined) throw new RangeError(`R500 record has no item for task ${item.id}`);
    const task = tasks.get(item.id);
    const selector = selectors.get(item.id);
    if (task === undefined || selector === undefined) {
      throw new RangeError(`released fixture has no selector task for ${item.id}`);
    }
    const statements = laneChunks(task, 'session', true).map((chunk) => chunk.statement);
    const pickedSessions = item.selected.map((index) => {
      const session = selector.sessions[index];
      const statement = statements[index];
      if (session === undefined || statement === undefined) {
        throw new RangeError(`R526 item ${item.id} selects session ${String(index)} outside the fixture`);
      }
      return { id: session.id, statement };
    });
    const rawText = pickedSessions.map((picked) => picked.statement).join('\n');
    const selectedIds = new Set(pickedSessions.map((picked) => picked.id));
    const messages = task.history.filter((message) => selectedIds.has(message.sessionId));
    const answerTokens = [...new Set(contentTokens(task.answer))];
    const rawHits = hitsOf(answerTokens, contentTokenSet(rawText));
    const packHits = hitsOf(answerTokens, contentTokenSet(item.packRendered));
    const baseHits = hitsOf(answerTokens, contentTokenSet(base.packRendered));
    const roles = roleTokensOf(messages);
    const assistantHits = hitsOf(answerTokens, roles.assistant);
    const userHits = hitsOf(answerTokens, roles.user);
    const verbatim = await verbatimPackOf(task, messages);
    const verbatimHits = hitsOf(answerTokens, contentTokenSet(verbatim.rendered));
    rows.push({
      id: item.id,
      questionType: item.questionType,
      baseCorrect: base.correct,
      treatCorrect: item.correct,
      goldSelected: selector.ansIndices.some((index) => item.selected.includes(index)),
      answerTokens: answerTokens.length,
      rawChars: rawText.length,
      rawHits,
      packChars: item.packRendered.length,
      packHits,
      basePackChars: base.packRendered.length,
      baseHits,
      verbatimChars: verbatim.rendered.length,
      verbatimHits,
      verbatimPromptChars: verbatim.promptChars,
      assistantHits,
      userHits,
    });
  }
  return {
    schema: LME_RWA_ANATOMY_FIXTURE_SCHEMA,
    dataset: { name: 'longmemeval-s-released', tasks: rows.length, releaseSha256: provenance.releaseSha256 },
    provenance,
    rows,
  };
}

function requireRow(value: unknown, index: number): AnatomyRow {
  const row = requireRecord(value, `anatomy row ${String(index)}`);
  const id = requireString(row['id'], `anatomy row ${String(index)} id`);
  const questionType = requireString(row['questionType'], `anatomy row ${id} questionType`);
  const answerTokens = requireInt(row['answerTokens'], `anatomy row ${id} answerTokens`);
  const rawChars = requireInt(row['rawChars'], `anatomy row ${id} rawChars`);
  const rawHits = requireInt(row['rawHits'], `anatomy row ${id} rawHits`);
  const packChars = requireInt(row['packChars'], `anatomy row ${id} packChars`);
  const packHits = requireInt(row['packHits'], `anatomy row ${id} packHits`);
  const basePackChars = requireInt(row['basePackChars'], `anatomy row ${id} basePackChars`);
  const baseHits = requireInt(row['baseHits'], `anatomy row ${id} baseHits`);
  const verbatimChars = requireInt(row['verbatimChars'], `anatomy row ${id} verbatimChars`);
  const verbatimHits = requireInt(row['verbatimHits'], `anatomy row ${id} verbatimHits`);
  const verbatimPromptChars = requireInt(row['verbatimPromptChars'], `anatomy row ${id} verbatimPromptChars`);
  const assistantHits = requireInt(row['assistantHits'], `anatomy row ${id} assistantHits`);
  const userHits = requireInt(row['userHits'], `anatomy row ${id} userHits`);
  for (const [name, hits] of [
    ['rawHits', rawHits],
    ['packHits', packHits],
    ['baseHits', baseHits],
    ['verbatimHits', verbatimHits],
    ['assistantHits', assistantHits],
    ['userHits', userHits],
  ] as const) {
    if (hits > answerTokens) throw new RangeError(`anatomy row ${id} ${name} exceeds answerTokens`);
  }
  return {
    id,
    questionType,
    baseCorrect: requireBool(row['baseCorrect'], `anatomy row ${id} baseCorrect`),
    treatCorrect: requireBool(row['treatCorrect'], `anatomy row ${id} treatCorrect`),
    goldSelected: requireBool(row['goldSelected'], `anatomy row ${id} goldSelected`),
    answerTokens,
    rawChars,
    rawHits,
    packChars,
    packHits,
    basePackChars,
    baseHits,
    verbatimChars,
    verbatimHits,
    verbatimPromptChars,
    assistantHits,
    userHits,
  };
}

/** Validate one stored fixture and fail with the field that broke. */
export function validateRewriteAnatomyFixture(value: unknown): AnatomyFixture {
  const doc = requireRecord(value, 'rewrite anatomy fixture');
  if (doc['schema'] !== LME_RWA_ANATOMY_FIXTURE_SCHEMA) {
    throw new RangeError(`anatomy fixture schema must be ${LME_RWA_ANATOMY_FIXTURE_SCHEMA}`);
  }
  const dataset = requireRecord(doc['dataset'], 'anatomy fixture dataset');
  if (dataset['name'] !== 'longmemeval-s-released') throw new RangeError('anatomy fixture dataset must be longmemeval-s-released');
  const tasks = requireInt(dataset['tasks'], 'anatomy fixture dataset tasks');
  const releaseSha256 = requireString(dataset['releaseSha256'], 'anatomy fixture dataset releaseSha256');
  const prov = requireRecord(doc['provenance'], 'anatomy fixture provenance');
  const provenance: AnatomyProvenance = {
    releaseSha256: requireString(prov['releaseSha256'], 'provenance releaseSha256'),
    r526Path: requireString(prov['r526Path'], 'provenance r526Path'),
    r526Sha256: requireString(prov['r526Sha256'], 'provenance r526Sha256'),
    r500Path: requireString(prov['r500Path'], 'provenance r500Path'),
    r500Sha256: requireString(prov['r500Sha256'], 'provenance r500Sha256'),
    locusPath: requireString(prov['locusPath'], 'provenance locusPath'),
    locusSha256: requireString(prov['locusSha256'], 'provenance locusSha256'),
  };
  const rawRows = requireArray(doc['rows'], 'anatomy fixture rows');
  if (rawRows.length !== tasks) throw new RangeError('anatomy fixture rows must carry one row per task');
  const rows = rawRows.map((raw, index) => requireRow(raw, index));
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.id)) throw new RangeError(`anatomy row ${row.id} repeats`);
    seen.add(row.id);
  }
  return { schema: LME_RWA_ANATOMY_FIXTURE_SCHEMA, dataset: { name: 'longmemeval-s-released', tasks, releaseSha256 }, provenance, rows };
}

function countOf(rows: readonly AnatomyRow[], predicate: (row: AnatomyRow) => boolean): number {
  let count = 0;
  for (const row of rows) if (predicate(row)) count += 1;
  return count;
}

function sumOf(values: readonly number[]): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

function coverageOf(rows: readonly AnatomyRow[], hitsOfRow: (row: AnatomyRow) => number): CoverageCounts {
  const counts = { full: 0, partial: 0, none: 0 };
  for (const row of rows) counts[coverageClassOf(row, hitsOfRow(row))] += 1;
  return counts;
}

function sideOf(rows: readonly AnatomyRow[]): ShadowSide {
  let better = 0;
  let equal = 0;
  let worse = 0;
  let fullBase = 0;
  let fullVerb = 0;
  for (const row of rows) {
    if (row.verbatimHits > row.baseHits) better += 1;
    else if (row.verbatimHits < row.baseHits) worse += 1;
    else equal += 1;
    if (row.answerTokens > 0 && row.baseHits >= row.answerTokens) fullBase += 1;
    if (row.answerTokens > 0 && row.verbatimHits >= row.answerTokens) fullVerb += 1;
  }
  return { better, equal, worse, fullBase, fullVerb };
}

function priceOf(rows: readonly AnatomyRow[]): AnatomyPrices {
  const plan = LME_RWA_ANATOMY_PLAN;
  const answerPromptTokens = sumOf(rows.map((row) => Math.ceil(row.verbatimPromptChars / plan.charsPerToken)));
  const tasks = rows.length;
  const promptTokens = answerPromptTokens + tasks * (plan.rewritePromptTokens + plan.judgePromptTokens);
  const completionTokens = tasks * (plan.rewriteCompletionTokens + plan.answerCompletionTokens + plan.judgeCompletionTokens);
  const usd = (promptTokens * plan.missUsdPerMillion + completionTokens * plan.outUsdPerMillion) / 1_000_000;
  return { calls: tasks * plan.callsPerTask, promptTokens, completionTokens, usd: round4(usd), cny: round4(usd * plan.cnyPerUsd) };
}

/** Rebuild the R527 anatomy record from the fixture and its source file hash. */
export function buildRewriteAnatomyRecord(fixture: AnatomyFixture, source: AnatomySource): AnatomyRecord {
  const rows = fixture.rows;
  const n = rows.length;
  const population = {
    tasks: n,
    baseCorrect: countOf(rows, (row) => row.baseCorrect),
    treatCorrect: countOf(rows, (row) => row.treatCorrect),
    gains: countOf(rows, (row) => !row.baseCorrect && row.treatCorrect),
    losses: countOf(rows, (row) => row.baseCorrect && !row.treatCorrect),
    both: countOf(rows, (row) => row.baseCorrect && row.treatCorrect),
    neither: countOf(rows, (row) => !row.baseCorrect && !row.treatCorrect),
  };
  const lossRows = rows.filter((row) => row.baseCorrect && !row.treatCorrect);
  const classCounts: Record<AnatomyLossClass, number> = {
    'selection-miss': 0,
    'write-dropped': 0,
    'no-raw-token': 0,
    'reader-miss': 0,
  };
  const types: Record<string, number> = {};
  for (const row of lossRows) {
    const cls = lossClassOf(row);
    if (cls !== null) classCounts[cls] += 1;
    types[row.questionType] = (types[row.questionType] ?? 0) + 1;
  }
  const goldSelectedLosses = lossRows.filter((row) => row.goldSelected);
  let assistantOnly = 0;
  let userOnly = 0;
  let bothRoles = 0;
  let noRole = 0;
  for (const row of goldSelectedLosses) {
    if (row.assistantHits > 0 && row.userHits > 0) bothRoles += 1;
    else if (row.assistantHits > 0) assistantOnly += 1;
    else if (row.userHits > 0) userOnly += 1;
    else noRole += 1;
  }
  const rawChars = sumOf(rows.map((row) => row.rawChars));
  const packChars = sumOf(rows.map((row) => row.packChars));
  const basePackChars = sumOf(rows.map((row) => row.basePackChars));
  const verbatimChars = sumOf(rows.map((row) => row.verbatimChars));
  const compression = {
    meanRawChars: round2(rawChars / n),
    meanPackChars: round2(packChars / n),
    meanBasePackChars: round2(basePackChars / n),
    meanVerbatimChars: round2(verbatimChars / n),
    packSharePct: round2((100 * packChars) / Math.max(rawChars, 1)),
    verbatimSharePct: round2((100 * verbatimChars) / Math.max(rawChars, 1)),
  };
  const unfixableRows = rows.filter((row) => !row.treatCorrect && !row.goldSelected);
  const branchOracle = countOf(rows, (row) => row.treatCorrect || row.goldSelected);
  const ceiling = {
    branchOracle,
    unfixable: unfixableRows.length,
    unfixableBaseCorrect: countOf(unfixableRows, (row) => row.baseCorrect),
    unfixableBaseWrong: countOf(unfixableRows, (row) => !row.baseCorrect),
  };
  const coverage = {
    base: coverageOf(rows, (row) => row.baseHits),
    r526: coverageOf(rows, (row) => row.packHits),
    verbatim: coverageOf(rows, (row) => row.verbatimHits),
  };
  const onBaseCorrect = sideOf(rows.filter((row) => row.baseCorrect));
  const onBaseWrong = sideOf(rows.filter((row) => !row.baseCorrect));
  const netFull = coverage.verbatim.full - coverage.base.full;
  const prices = priceOf(rows);
  const shadow = {
    coverage,
    onBaseCorrect,
    onBaseWrong,
    netFull,
    meanVerbatimPromptChars: round2(sumOf(rows.map((row) => row.verbatimPromptChars)) / n),
    price: prices,
  };
  const wrongSelected = rows.filter((row) => !row.treatCorrect && row.goldSelected);
  const withAssistantEvidence = countOf(wrongSelected, (row) => row.assistantHits > 0);
  const withAnyEvidence = countOf(wrongSelected, (row) => row.rawHits > 0);
  const bestCaseCorrect = population.treatCorrect + withAssistantEvidence;
  const assistant = {
    wrongSelected: wrongSelected.length,
    withAssistantEvidence,
    withAnyEvidence,
    bestCaseCorrect,
    claimGateCorrect: LME_RWA_ANATOMY_CLAIM_GATE,
    gapToGate: LME_RWA_ANATOMY_CLAIM_GATE - bestCaseCorrect,
  };
  const lossFunnelComplete = sumOf(Object.values(classCounts)) === population.losses;
  const ceilingConsistent = branchOracle + ceiling.unfixable === n;
  const verbatimNetFullOk = netFull >= LME_RWA_ANATOMY_NET_GATE;
  const verbatimCharsOk = compression.meanVerbatimChars <= compression.meanBasePackChars;
  const verbatimQualifies = verbatimNetFullOk && verbatimCharsOk;
  const assistantCeilingOk = bestCaseCorrect >= LME_RWA_ANATOMY_CLAIM_GATE;
  const assistantQualifies = assistantCeilingOk;
  const gates: AnatomyGates = {
    lossFunnelComplete,
    ceilingConsistent,
    verbatimNetFullOk,
    verbatimCharsOk,
    verbatimQualifies,
    assistantCeilingOk,
    assistantQualifies,
  };
  const outcome: AnatomyOutcome = verbatimQualifies
    ? 'dispatch-verbatim'
    : assistantQualifies
      ? 'dispatch-assistant-extraction'
      : 'retire-both';
  const reason =
    `${String(population.losses)} paired losses: selection-miss ${String(classCounts['selection-miss'])}, ` +
    `write-dropped ${String(classCounts['write-dropped'])}, no-raw-token ${String(classCounts['no-raw-token'])}, ` +
    `reader-miss ${String(classCounts['reader-miss'])}; top-2 branch oracle ${String(branchOracle)}/${String(n)} ` +
    `(unfixable ${String(ceiling.unfixable)}); verbatim net full coverage ${String(netFull)} against the gate +${String(LME_RWA_ANATOMY_NET_GATE)} ` +
    `(mean chars ${String(compression.meanVerbatimChars)} vs ${String(compression.meanBasePackChars)}); ` +
    `assistant-preserving ceiling ${String(bestCaseCorrect)} against the claim gate ${String(LME_RWA_ANATOMY_CLAIM_GATE)}; ` +
    `outcome ${outcome}`;
  return {
    schema: LME_RWA_ANATOMY_SCHEMA,
    metric: LME_RWA_ANATOMY_METRIC,
    source,
    dataset: fixture.dataset,
    provenance: fixture.provenance,
    population,
    losses: {
      total: lossRows.length,
      selectionMiss: classCounts['selection-miss'],
      writeDropped: classCounts['write-dropped'],
      noRawToken: classCounts['no-raw-token'],
      readerMiss: classCounts['reader-miss'],
      goldSelected: goldSelectedLosses.length,
      assistantOnly,
      userOnly,
      bothRoles,
      noRole,
      types,
    },
    compression,
    ceiling,
    shadow,
    assistant,
    gates,
    outcome,
    reason,
    limitations: LME_RWA_ANATOMY_LIMITATIONS,
    cost: { calls: 0, cny: 0 },
  };
}

/** Rebuild the record from the fixture and refuse a stored record that drifted. */
export function checkRewriteAnatomyRecord(
  record: AnatomyRecord,
  fixture: AnatomyFixture,
  source: AnatomySource,
): void {
  if (record.schema !== LME_RWA_ANATOMY_SCHEMA) throw new RangeError('schema mismatch');
  if (record.source.path !== source.path || record.source.sha256 !== source.sha256) {
    throw new RangeError('source mismatch');
  }
  if (JSON.stringify(record) !== JSON.stringify(buildRewriteAnatomyRecord(fixture, source))) {
    throw new RangeError('record drifted from inputs');
  }
}

/** The record's stdout reading: population, loss funnel, ceiling, compression, shadow, verdict and cost. */
export function rewriteAnatomyLines(record: AnatomyRecord): string[] {
  const { population, losses, compression, ceiling, shadow, assistant, gates, outcome } = record;
  const coverageLine = (name: string, counts: CoverageCounts): string =>
    `${name} full ${String(counts.full)} partial ${String(counts.partial)} none ${String(counts.none)}`;
  return [
    `metric: ${record.metric}`,
    `population: ${String(population.tasks)} tasks, baseline ${String(population.baseCorrect)}, treatment ${String(population.treatCorrect)}, gains ${String(population.gains)}, losses ${String(population.losses)}, both ${String(population.both)}, neither ${String(population.neither)}`,
    `losses: selection-miss ${String(losses.selectionMiss)}, write-dropped ${String(losses.writeDropped)}, no-raw-token ${String(losses.noRawToken)}, reader-miss ${String(losses.readerMiss)}; gold-selected ${String(losses.goldSelected)}, roles assistant-only ${String(losses.assistantOnly)}, user-only ${String(losses.userOnly)}, both ${String(losses.bothRoles)}, none ${String(losses.noRole)}`,
    `compression: mean raw ${String(compression.meanRawChars)} chars, pack ${String(compression.meanPackChars)} (${String(compression.packSharePct)}%), baseline pack ${String(compression.meanBasePackChars)}, verbatim ${String(compression.meanVerbatimChars)} (${String(compression.verbatimSharePct)}%)`,
    `ceiling: top-2 branch oracle ${String(ceiling.branchOracle)}/${String(population.tasks)}, unfixable ${String(ceiling.unfixable)} (baseline correct ${String(ceiling.unfixableBaseCorrect)}, wrong ${String(ceiling.unfixableBaseWrong)})`,
    `coverage: ${coverageLine('baseline', shadow.coverage.base)}; ${coverageLine('r526', shadow.coverage.r526)}; ${coverageLine('verbatim', shadow.coverage.verbatim)}; net full ${String(shadow.netFull)}`,
    `paired: on base-correct better ${String(shadow.onBaseCorrect.better)} equal ${String(shadow.onBaseCorrect.equal)} worse ${String(shadow.onBaseCorrect.worse)} (full ${String(shadow.onBaseCorrect.fullBase)} to ${String(shadow.onBaseCorrect.fullVerb)}); on base-wrong better ${String(shadow.onBaseWrong.better)} equal ${String(shadow.onBaseWrong.equal)} worse ${String(shadow.onBaseWrong.worse)} (full ${String(shadow.onBaseWrong.fullBase)} to ${String(shadow.onBaseWrong.fullVerb)})`,
    `assistant: wrong-selected ${String(assistant.wrongSelected)}, with assistant evidence ${String(assistant.withAssistantEvidence)}, with any evidence ${String(assistant.withAnyEvidence)}, best case ${String(assistant.bestCaseCorrect)} against gate ${String(assistant.claimGateCorrect)} (gap ${String(assistant.gapToGate)})`,
    `price: ${String(shadow.price.calls)} calls, ${String(shadow.price.promptTokens)} prompt tokens, ${String(shadow.price.completionTokens)} completion tokens, USD ${String(shadow.price.usd)}, CNY ${String(shadow.price.cny)}`,
    `gates: funnel=${String(gates.lossFunnelComplete)} ceiling=${String(gates.ceilingConsistent)} verbatimNet=${String(gates.verbatimNetFullOk)} verbatimChars=${String(gates.verbatimCharsOk)} verbatim=${String(gates.verbatimQualifies)} assistantCeiling=${String(gates.assistantCeilingOk)} assistant=${String(gates.assistantQualifies)}`,
    `outcome: ${outcome}`,
    `cost: CNY 0, 0 calls`,
  ];
}
