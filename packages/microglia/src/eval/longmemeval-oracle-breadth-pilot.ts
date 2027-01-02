/**
 * R523: the oracle-breadth paid pilot on the 22 coverage misses of the claimed 48k arm.
 *
 * ## What this round asks
 *
 * R520 fed the single top-ranked session of R514's lexical selector to R506's extraction contract
 * and recovered 0 of 22 at CNY 0.0511; R522 then showed the pipeline never wrote the answer token
 * into its notes. Two readings survive that pair: the write contract paraphrases too lossily, or
 * the evidence breadth — one session out of a task whose gold evidence is spread over several —
 * starved the contract. This module derives the condition that separates them.
 *
 * ## The oracle-breadth condition
 *
 * For each of the 22 targets, the released row's haystack is restricted to the sessions its
 * `answer_session_ids` names, in the released order, and nothing else changes: the extraction
 * prompt, the pack builder, the reader and the judge are R520's, unchanged. That condition is gold
 * information and is not a deployable arm; it exists to attribute the miss before the next lever is
 * bought. The fixture also records, per target, the R514 rank of every gold session and the
 * `goldAtK` histogram, which is the exact ceiling of a deployable "feed the top-k sessions" arm.
 *
 * The decision rule registered in `prereg/R523-longmemeval-oracle-breadth-pilot.md` reads the same
 * instrument R520 read (`recovered`), so the two probes are comparable by construction.
 */
import { longMemEvalTasks } from './memory-lane-adapters.js';
import { laneChunks } from './memory-lane-cortex-arm.js';
import { contentTokens } from './longmemeval-fact-coverage.js';
import {
  LME_EXTRACT_FIXTURE_SCHEMA,
  parseExtractedNotes,
  type ExtractCoverageClass,
  type ExtractPilotRecord,
  type ExtractTargets,
} from './longmemeval-extract-pilot.js';
import { rankSessions } from './longmemeval-selective-index.js';
import { rawSessionsOf, type SelectiveProbeFixture } from './longmemeval-selective-probe.js';

export const LME_ORACLE_BREADTH_SCHEMA = 'microglia.longmemeval-oracle-breadth-fixture/1';
export const LME_ORACLE_BREADTH_FIXTURE_REL = 'eval/fixtures/longmemeval-oracle-breadth-r523.json';
export const LME_ORACLE_BREADTH_RECORD = 'poc-longmemeval-oracle-breadth-r523';
export const LME_ORACLE_BREADTH_TASKS = 22;
export const LME_ORACLE_BREADTH_GOLD_SESSIONS = 69;
export const LME_ORACLE_BREADTH_MULTI_SESSION = 21;
export const LME_ORACLE_BREADTH_CALLS = 140;
export const LME_ORACLE_BREADTH_CNY = 0.6;
export const LME_ORACLE_BREADTH_GATE = 8;
export const LME_ORACLE_BREADTH_PARTIAL = 4;
/** The top-k depths priced in `breadth.goldAtK`; k=1 is the condition R520 paid for. */
export const LME_ORACLE_BREADTH_K = [1, 2, 3, 4, 5] as const;
/** One recovered task out of the 500-task split, in percentage points. */
export const LME_ORACLE_BREADTH_TASK_PP = 0.2;

export type OracleBreadthTarget = {
  readonly id: string;
  readonly sessionIds: readonly string[];
  readonly goldSessions: number;
  readonly chars: number;
  /** 1-based R514 rank of each gold session over the full haystack, in `sessionIds` order. */
  readonly goldRanks: readonly number[];
};

export type OracleBreadthBreadth = {
  readonly targets: number;
  readonly goldSessions: number;
  readonly multiSession: number;
  readonly goldAtK: Readonly<Record<string, number>>;
};

export type OracleBreadthFixture = {
  readonly schema: typeof LME_ORACLE_BREADTH_SCHEMA;
  readonly dataset: {
    readonly name: string;
    readonly tasks: number;
    readonly releaseSha256: string;
  };
  readonly provenance: {
    readonly releaseSha256: string;
    readonly probeFixtureSha256: string;
  };
  readonly targets: ExtractTargets;
  readonly breadth: OracleBreadthBreadth;
  readonly selected: readonly OracleBreadthTarget[];
  /** The 22 released raw rows, each restricted to the sessions its gold evidence names. */
  readonly tasks: readonly unknown[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new RangeError(`${name} must be a non-empty string`);
  }
  return value;
}

function requireInt(value: unknown, name: string): number {
  if (!Number.isInteger(value) || (value as number) < 0) {
    throw new RangeError(`${name} must be a non-negative integer`);
  }
  return value as number;
}

/**
 * Derive the oracle-breadth fixture from the released split and the committed R520 probe fixture.
 *
 * The probe fixture is the validated one the bin already parsed, so its target ids and coverage
 * classes come from a committed artefact rather than from a second derivation. The gold session ids
 * are read from the released row itself, so a hand-edited probe fixture cannot move the condition.
 */
export function deriveOracleBreadthFixture(
  fullFixture: unknown,
  probe: SelectiveProbeFixture,
  provenance: OracleBreadthFixture['provenance'],
): OracleBreadthFixture {
  if (!Array.isArray(fullFixture)) {
    throw new RangeError('released fixture must be an array of rows');
  }
  const released = longMemEvalTasks(fullFixture);
  const releasedById = new Map(released.map((task) => [task.id, task] as const));
  const rawById = new Map<string, Record<string, unknown>>();
  for (const entry of fullFixture as readonly Record<string, unknown>[]) {
    rawById.set(entry['question_id'] as string, entry);
  }
  const selected: OracleBreadthTarget[] = [];
  const trimmed: Record<string, unknown>[] = [];
  for (const id of probe.targets.ids) {
    const raw = rawById.get(id);
    const task = releasedById.get(id);
    if (raw === undefined || task === undefined) {
      throw new RangeError(`released fixture has no row for target ${id}`);
    }
    const gold = raw['answer_session_ids'];
    if (!Array.isArray(gold) || gold.length === 0) {
      throw new RangeError(`target ${id}: answer_session_ids must be a non-empty array`);
    }
    const sessions = rawSessionsOf(raw, task.history);
    const bySessionId = new Map(sessions.map((session) => [session.id, session] as const));
    const order = rankSessions(task.question, sessions);
    const rankOf = new Map(order.map((entry, position) => [entry.id, position + 1] as const));
    const indices: number[] = [];
    const sessionIds: string[] = [];
    const ranks: number[] = [];
    for (const sessionId of gold as readonly string[]) {
      const session = bySessionId.get(sessionId);
      if (session === undefined) {
        throw new RangeError(`target ${id}: gold session ${sessionId} is not in the haystack`);
      }
      indices.push(session.index);
      sessionIds.push(sessionId);
      ranks.push(rankOf.get(sessionId)!);
    }
    const haystacks = raw['haystack_sessions'] as readonly unknown[];
    const dates = raw['haystack_dates'] as readonly unknown[];
    const haystackIds = raw['haystack_session_ids'] as readonly unknown[];
    const trimmedRaw: Record<string, unknown> = { ...raw };
    trimmedRaw['haystack_sessions'] = indices.map((index) => haystacks[index]);
    trimmedRaw['haystack_dates'] = indices.map((index) => dates[index]);
    trimmedRaw['haystack_session_ids'] = indices.map((index) => haystackIds[index]);
    const trimmedTask = longMemEvalTasks([trimmedRaw])[0]!;
    const statements = laneChunks(trimmedTask, 'session', true).map((chunk) => chunk.statement);
    if (statements.length !== sessionIds.length) {
      throw new RangeError(
        `target ${id}: trimmed task yields ${String(statements.length)} statements for ${String(sessionIds.length)} gold sessions`,
      );
    }
    selected.push({
      id,
      sessionIds,
      goldSessions: sessionIds.length,
      chars: statements.reduce((sum, statement) => sum + statement.length, 0),
      goldRanks: ranks,
    });
    trimmed.push(trimmedRaw);
  }
  const goldAtK: Record<string, number> = {};
  for (const k of LME_ORACLE_BREADTH_K) {
    goldAtK[String(k)] = selected.reduce(
      (sum, row) => sum + row.goldRanks.filter((rank) => rank <= k).length,
      0,
    );
  }
  return {
    schema: LME_ORACLE_BREADTH_SCHEMA,
    dataset: {
      name: 'LongMemEval-S (cleaned release, 500-task official split, 22-task oracle-breadth probe)',
      tasks: LME_ORACLE_BREADTH_TASKS,
      releaseSha256: provenance.releaseSha256,
    },
    provenance,
    targets: probe.targets,
    breadth: {
      targets: selected.length,
      goldSessions: selected.reduce((sum, row) => sum + row.goldSessions, 0),
      multiSession: selected.filter((row) => row.goldSessions > 1).length,
      goldAtK,
    },
    selected,
    tasks: trimmed,
  };
}

/** Structural validation; the bin additionally checks the fixture's sha256 against the record. */
export function checkOracleBreadthFixture(value: unknown): OracleBreadthFixture {
  if (!isRecord(value)) throw new RangeError('oracle-breadth fixture must be an object');
  if (value['schema'] !== LME_ORACLE_BREADTH_SCHEMA) {
    throw new RangeError(`oracle-breadth fixture schema must be ${LME_ORACLE_BREADTH_SCHEMA}`);
  }
  const dataset = value['dataset'];
  if (!isRecord(dataset)) throw new RangeError('oracle-breadth dataset must be an object');
  const datasetName = requireString(dataset['name'], 'dataset.name');
  if (requireInt(dataset['tasks'], 'dataset.tasks') !== LME_ORACLE_BREADTH_TASKS) {
    throw new RangeError(`dataset.tasks must be ${String(LME_ORACLE_BREADTH_TASKS)}`);
  }
  const datasetRelease = requireString(dataset['releaseSha256'], 'dataset.releaseSha256');
  const provenance = value['provenance'];
  if (!isRecord(provenance)) throw new RangeError('oracle-breadth provenance must be an object');
  const releaseSha256 = requireString(provenance['releaseSha256'], 'provenance.releaseSha256');
  const probeFixtureSha256 = requireString(provenance['probeFixtureSha256'], 'provenance.probeFixtureSha256');
  const targets = value['targets'];
  if (!isRecord(targets)) throw new RangeError('oracle-breadth targets must be an object');
  if (targets['schema'] !== LME_EXTRACT_FIXTURE_SCHEMA) {
    throw new RangeError(`oracle-breadth targets.schema must be ${LME_EXTRACT_FIXTURE_SCHEMA}`);
  }
  const source = targets['source'];
  if (!isRecord(source)) throw new RangeError('oracle-breadth targets.source must be an object');
  const ledger = requireString(source['ledger'], 'targets.source.ledger');
  const ledgerSha256 = requireString(source['ledgerSha256'], 'targets.source.ledgerSha256');
  const record = requireString(source['record'], 'targets.source.record');
  const targetIds = targets['ids'];
  if (!Array.isArray(targetIds) || targetIds.length !== LME_ORACLE_BREADTH_TASKS) {
    throw new RangeError(`oracle-breadth targets.ids must carry ${String(LME_ORACLE_BREADTH_TASKS)} ids`);
  }
  const classes = targets['classes'];
  if (!isRecord(classes) || Object.keys(classes).length !== LME_ORACLE_BREADTH_TASKS) {
    throw new RangeError('oracle-breadth targets.classes must name every target');
  }
  const breadth = value['breadth'];
  if (!isRecord(breadth)) throw new RangeError('oracle-breadth breadth must be an object');
  if (requireInt(breadth['targets'], 'breadth.targets') !== LME_ORACLE_BREADTH_TASKS) {
    throw new RangeError(`breadth.targets must be ${String(LME_ORACLE_BREADTH_TASKS)}`);
  }
  if (requireInt(breadth['goldSessions'], 'breadth.goldSessions') !== LME_ORACLE_BREADTH_GOLD_SESSIONS) {
    throw new RangeError(`breadth.goldSessions must be ${String(LME_ORACLE_BREADTH_GOLD_SESSIONS)}`);
  }
  if (requireInt(breadth['multiSession'], 'breadth.multiSession') !== LME_ORACLE_BREADTH_MULTI_SESSION) {
    throw new RangeError(`breadth.multiSession must be ${String(LME_ORACLE_BREADTH_MULTI_SESSION)}`);
  }
  const goldAtK = breadth['goldAtK'];
  if (!isRecord(goldAtK)) throw new RangeError('breadth.goldAtK must be an object');
  let previous = 0;
  for (const k of LME_ORACLE_BREADTH_K) {
    const count = requireInt(goldAtK[String(k)], `breadth.goldAtK.${String(k)}`);
    if (count < previous || count > LME_ORACLE_BREADTH_GOLD_SESSIONS) {
      throw new RangeError(`breadth.goldAtK.${String(k)} must be monotone and at most ${String(LME_ORACLE_BREADTH_GOLD_SESSIONS)}`);
    }
    previous = count;
  }
  const selected = value['selected'];
  if (!Array.isArray(selected) || selected.length !== LME_ORACLE_BREADTH_TASKS) {
    throw new RangeError(`oracle-breadth selected must carry ${String(LME_ORACLE_BREADTH_TASKS)} rows`);
  }
  const rows: OracleBreadthTarget[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < selected.length; i += 1) {
    const row = selected[i];
    if (!isRecord(row)) throw new RangeError(`selected[${String(i)}] must be an object`);
    const id = requireString(row['id'], `selected[${String(i)}].id`);
    if (seen.has(id)) throw new RangeError(`selected repeats task ${id}`);
    seen.add(id);
    const sessionIds = row['sessionIds'];
    if (!Array.isArray(sessionIds) || sessionIds.length === 0) {
      throw new RangeError(`selected[${String(i)}].sessionIds must be a non-empty array`);
    }
    for (const sessionId of sessionIds) {
      requireString(sessionId, `selected[${String(i)}].sessionIds[]`);
    }
    if (requireInt(row['goldSessions'], `selected[${String(i)}].goldSessions`) !== sessionIds.length) {
      throw new RangeError(`selected[${String(i)}].goldSessions must equal the session id count`);
    }
    requireInt(row['chars'], `selected[${String(i)}].chars`);
    const ranks = row['goldRanks'];
    if (!Array.isArray(ranks) || ranks.length !== sessionIds.length) {
      throw new RangeError(`selected[${String(i)}].goldRanks must match the session id count`);
    }
    for (const rank of ranks) {
      if (requireInt(rank, `selected[${String(i)}].goldRanks[]`) < 1) {
        throw new RangeError(`selected[${String(i)}].goldRanks must be 1-based`);
      }
    }
    rows.push({
      id,
      sessionIds: sessionIds as readonly string[],
      goldSessions: sessionIds.length,
      chars: row['chars'] as number,
      goldRanks: ranks as readonly number[],
    });
  }
  if (rows.reduce((sum, row) => sum + row.goldSessions, 0) !== LME_ORACLE_BREADTH_GOLD_SESSIONS) {
    throw new RangeError('oracle-breadth rows must sum to the registered gold session count');
  }
  const tasks = value['tasks'];
  if (!Array.isArray(tasks) || tasks.length !== LME_ORACLE_BREADTH_TASKS) {
    throw new RangeError(`oracle-breadth tasks must carry ${String(LME_ORACLE_BREADTH_TASKS)} rows`);
  }
  const parsed = longMemEvalTasks(tasks);
  const expected = new Map(rows.map((row) => [row.id, row.goldSessions] as const));
  for (const task of parsed) {
    const goldSessions = expected.get(task.id);
    if (goldSessions === undefined) throw new RangeError(`trimmed task ${task.id} is not in selected`);
    const statements = laneChunks(task, 'session', true).length;
    if (statements !== goldSessions) {
      throw new RangeError(`trimmed task ${task.id} must carry ${String(goldSessions)} statements`);
    }
  }
  return {
    schema: LME_ORACLE_BREADTH_SCHEMA,
    dataset: {
      name: datasetName,
      tasks: LME_ORACLE_BREADTH_TASKS,
      releaseSha256: datasetRelease,
    },
    provenance: { releaseSha256, probeFixtureSha256 },
    targets: {
      schema: LME_EXTRACT_FIXTURE_SCHEMA,
      source: { ledger, ledgerSha256, record },
      ids: targetIds as readonly string[],
      classes: classes as Readonly<Record<string, ExtractCoverageClass>>,
    },
    breadth: {
      targets: LME_ORACLE_BREADTH_TASKS,
      goldSessions: LME_ORACLE_BREADTH_GOLD_SESSIONS,
      multiSession: LME_ORACLE_BREADTH_MULTI_SESSION,
      goldAtK: goldAtK as Readonly<Record<string, number>>,
    },
    selected: rows,
    tasks,
  };
}

export type OracleBreadthOutcome = 'breadth-confirmed' | 'partial' | 'contract-bound' | 'incomplete';

export type OracleBreadthVerdict = {
  readonly recovered: number;
  readonly gate: number;
  readonly outcome: OracleBreadthOutcome;
  readonly projectedDeltaPp: number;
  readonly reason: string;
};

const NEXT_ROUND: Readonly<Record<OracleBreadthOutcome, string>> = {
  'breadth-confirmed': 'R524 prices the deployable top-k selection lever',
  partial: 'R524 tests the citation-lock contract at oracle breadth',
  'contract-bound': 'R524 tests the citation-lock write contract at oracle breadth',
  incomplete: 'nothing is authorised until a complete record exists',
};

/** Apply the registered decision rule to a paid oracle-breadth record. */
export function breadthOutcomeOf(
  record: ExtractPilotRecord,
  fixture: OracleBreadthFixture,
): OracleBreadthVerdict {
  const recovered = record.totals.recovered;
  const complete =
    record.stop === 'completed' &&
    record.totals.tasks === LME_ORACLE_BREADTH_TASKS &&
    record.totals.judged === LME_ORACLE_BREADTH_TASKS &&
    record.verdicts.ceilingRespected;
  const outcome: OracleBreadthOutcome = !complete
    ? 'incomplete'
    : recovered >= LME_ORACLE_BREADTH_GATE
      ? 'breadth-confirmed'
      : recovered >= LME_ORACLE_BREADTH_PARTIAL
        ? 'partial'
        : 'contract-bound';
  const reason = `${String(recovered)} of ${String(LME_ORACLE_BREADTH_TASKS)} recovered against gate ${String(LME_ORACLE_BREADTH_GATE)} and partial floor ${String(LME_ORACLE_BREADTH_PARTIAL)}; top-1 of ${String(fixture.breadth.goldSessions)} gold sessions under R514: ${String(fixture.breadth.goldAtK['1'])}; ${NEXT_ROUND[outcome]}`;
  return {
    recovered,
    gate: LME_ORACLE_BREADTH_GATE,
    outcome,
    projectedDeltaPp: Math.round(recovered * LME_ORACLE_BREADTH_TASK_PP * 100) / 100,
    reason,
  };
}

export type OracleBreadthCoverage = {
  readonly tasks: number;
  readonly answerInNotes: number;
  readonly answerInPack: number;
  readonly emptyPacks: number;
};

/**
 * The R521/R522 surface instrument on a record: tasks whose answer content tokens reach the parsed
 * notes, tasks where they reach the rendered pack, and tasks whose pack is empty.
 */
export function breadthCoverageOf(
  record: ExtractPilotRecord,
  fixture: OracleBreadthFixture,
): OracleBreadthCoverage {
  const byId = new Map(longMemEvalTasks(fixture.tasks).map((task) => [task.id, task] as const));
  let answerInNotes = 0;
  let answerInPack = 0;
  let emptyPacks = 0;
  for (const item of record.items) {
    const tokens = [...new Set(contentTokens(byId.get(item.id)!.answer))];
    const noteTokens = new Set(
      item.extraction.flatMap((call) => parseExtractedNotes(call.reply)).flatMap((note) => contentTokens(note)),
    );
    const packTokens = new Set(contentTokens(item.pack.rendered));
    if (tokens.some((token) => noteTokens.has(token))) answerInNotes += 1;
    if (tokens.some((token) => packTokens.has(token))) answerInPack += 1;
    if (item.pack.ids.length === 0) emptyPacks += 1;
  }
  return { tasks: record.items.length, answerInNotes, answerInPack, emptyPacks };
}

export function oracleBreadthLines(
  record: ExtractPilotRecord,
  fixture: OracleBreadthFixture,
): string[] {
  const verdict = breadthOutcomeOf(record, fixture);
  const coverage = breadthCoverageOf(record, fixture);
  const breadth = fixture.breadth;
  const atK = LME_ORACLE_BREADTH_K.map((k) => String(breadth.goldAtK[String(k)])).join('/');
  return [
    'metric: longmemeval-oracle-breadth@gold-evidence@22-task-paid/1',
    `breadth: ${String(breadth.targets)} targets, ${String(breadth.goldSessions)} gold sessions (mean ${(breadth.goldSessions / breadth.targets).toFixed(2)}), ${String(breadth.multiSession)} multi-session, goldAtK k=1..5: ${atK}`,
    `calls: ${String(record.totals.calls)} / ${String(LME_ORACLE_BREADTH_CALLS)}, CNY ${record.totals.cny.toFixed(4)} / ${LME_ORACLE_BREADTH_CNY.toFixed(2)}, stop ${record.stop}`,
    `recovered: ${String(verdict.recovered)} of ${String(LME_ORACLE_BREADTH_TASKS)}, projected ${verdict.projectedDeltaPp.toFixed(1)} pp`,
    `coverage: answer tokens in notes ${String(coverage.answerInNotes)} of ${String(LME_ORACLE_BREADTH_TASKS)}, in pack ${String(coverage.answerInPack)} of ${String(LME_ORACLE_BREADTH_TASKS)}, empty packs ${String(coverage.emptyPacks)} of ${String(LME_ORACLE_BREADTH_TASKS)}`,
    `decision: ${verdict.outcome} — ${verdict.reason}`,
  ];
}
