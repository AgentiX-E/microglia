/**
 * R520 arm B: a 22-task paid probe of R514's affordable query-time k=1 selector.
 *
 * R514 priced the lexical top-1 selector at CNY 2.4514 for the 500-task split and bounded its
 * recovery count at 6 of R506's 8 recoveries (a covered session is necessary but not sufficient).
 * This module derives a 22-task fixture in which each coverage-miss task's haystack is restricted
 * to the single session R514's registered selector ranks first. That fixture is fed to R506's
 * committed `runExtractPilot` / `replayExtractPilot` machinery unchanged, so the probe inherits
 * the same prompt rendering, pack construction, judge, billing and byte-for-byte replay.
 *
 * The probe's own ceilings are 80 HTTP calls and CNY 0.5, off-peak only. It never authorises a
 * 500-task purchase by itself; `probeGoNoGo` applies the decision rule registered in
 * `prereg/R520-longmemeval-excluded-and-selective-probe.md`.
 */
import { createHash } from 'node:crypto';
import { longMemEvalTasks } from './memory-lane-adapters.js';
import { laneChunks } from './memory-lane-cortex-arm.js';
import { buildSessionExtractPrompt, type ExtractPilotRecord } from './longmemeval-extract-pilot.js';
import {
  rankSessions,
  validateSelectiveIndexFixture,
  type SelectiveIndexFixture,
} from './longmemeval-selective-index.js';
import { LME_EXTRACT_FIXTURE_SCHEMA, type ExtractCoverageClass, type ExtractTargets } from './longmemeval-extract-pilot.js';

export const LME_SELECTIVE_PROBE_SCHEMA = 'microglia.longmemeval-selective-probe-fixture/1';
export const LME_SELECTIVE_PROBE_FIXTURE_REL = 'eval/fixtures/longmemeval-selective-probe-r520.json';
export const LME_SELECTIVE_PROBE_RECORD = 'poc-longmemeval-selective-probe-r520';
export const LME_SELECTIVE_PROBE_CALLS = 80;
export const LME_SELECTIVE_PROBE_CNY = 0.5;
export const LME_SELECTIVE_PROBE_K = 1;
export const LME_SELECTIVE_PROBE_TASKS = 22;
export const LME_SELECTIVE_PROBE_R506_RECOVERIES = 8;
export const LME_SELECTIVE_PROBE_COVERED_UPPER = 6;
export const LME_SELECTIVE_PROBE_GO_RECOVERIES = 4;

export const LME_SELECTIVE_PROBE_LIMITATIONS: readonly string[] = [
  'Only the 22 coverage misses of the claimed 48k arm are dispatched; the 440 already-correct tasks and the excluded 19 are untouched, so any recovery is a gain with no loss observed inside the subset.',
  'The selector is R514\'s deterministic lexical rank over question content tokens and raw session text; ties break by haystack order and no embedding or reranker is involved.',
  'One extraction call per task reads the single top-ranked session; the notes pack is built by R506\'s packOfNotes with the same 48-item / 48,000-character memory-only reading contract.',
  'A covered recovery in R514 is an upper bound: the gold evidence session being ranked first does not guarantee that the extractor writes the fact or that the reader uses it.',
  'The record is a probe, not a 500-task arm: its realised recovery count is an estimate on 22 tasks with a wide interval and cannot be extrapolated to a full-split accuracy claim.',
  'The call ceiling (80) and CNY ceiling (0.5) are checked before every call with a peak-rate worst-case bound; off-peak dispatch is required by the workflow.',
];

export type SelectiveProbeTarget = {
  readonly id: string;
  readonly sessionId: string;
  readonly statement: string;
  readonly chars: number;
  readonly coveredR506Recovery: boolean;
};

export type SelectiveProbeFixture = {
  readonly schema: typeof LME_SELECTIVE_PROBE_SCHEMA;
  readonly dataset: {
    readonly name: string;
    readonly tasks: number;
    readonly releaseSha256: string;
  };
  readonly provenance: {
    readonly releaseSha256: string;
    readonly selectiveIndexSha256: string;
    readonly extractPilotSha256: string;
    readonly residualLedgerSha256: string;
  };
  readonly targets: ExtractTargets;
  readonly selected: readonly SelectiveProbeTarget[];
  /** The 22 released raw rows, each with haystack arrays restricted to the single selected session. */
  readonly tasks: readonly unknown[];
};

export type SelectiveProbeGoNoGo = {
  readonly recovered: number;
  readonly coveredUpper: number;
  readonly stop: string;
  readonly cny: number;
  readonly go: boolean;
  readonly reason: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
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
 * Group a validated task's history into sessions in haystack order, the same grouping R514's
 * fixture uses. The first haystack index of each session id is kept to trim the released raw row.
 */
export function rawSessionsOf(
  raw: Record<string, unknown>,
  history: readonly { readonly sessionId: string; readonly content: string }[],
): readonly { readonly id: string; readonly index: number; readonly text: string }[] {
  const ids = raw['haystack_session_ids'] as readonly string[];
  const firstIndex = new Map<string, number>();
  for (let index = 0; index < ids.length; index += 1) {
    if (!firstIndex.has(ids[index]!)) firstIndex.set(ids[index]!, index);
  }
  const order: string[] = [];
  const byId = new Map<string, string[]>();
  for (const message of history) {
    const parts = byId.get(message.sessionId);
    if (parts === undefined) {
      order.push(message.sessionId);
      byId.set(message.sessionId, [message.content]);
    } else {
      parts.push(message.content);
    }
  }
  return order.map((id) => ({ id, index: firstIndex.get(id)!, text: byId.get(id)!.join('\n') }));
}

/** Read R506's committed extraction prompt hashes for cross-checking the derived selection. */
function r506ExtractionHashes(pilot: unknown): ReadonlySet<string> {
  if (!isRecord(pilot) || !Array.isArray(pilot['items'])) {
    throw new RangeError('R506 extract pilot record must carry an items array');
  }
  const hashes = new Set<string>();
  for (const item of pilot['items']) {
    if (!isRecord(item) || !Array.isArray(item['extraction'])) {
      throw new RangeError('R506 extract pilot item must carry an extraction array');
    }
    for (const call of item['extraction']) {
      if (!isRecord(call)) throw new RangeError('R506 extraction call must be an object');
      hashes.add(requireString(call['promptSha256'], 'R506 extraction promptSha256'));
    }
  }
  return hashes;
}

/**
 * Derive the 22-task restricted fixture from the released split, R514's rank table and R506's
 * committed pilot. Every selected statement is verified to be one of R506's measured extraction
 * prompts, so no new prompt shape is introduced by the probe.
 */
export function deriveSelectiveProbeFixture(
  fullFixture: unknown,
  selectiveIndex: unknown,
  extractPilot: unknown,
  provenance: SelectiveProbeFixture['provenance'],
): SelectiveProbeFixture {
  const released = longMemEvalTasks(fullFixture);
  const index: SelectiveIndexFixture = validateSelectiveIndexFixture(selectiveIndex);
  const r506Ids = r506ExtractionHashes(extractPilot);
  const rowById = new Map(index.rows.map((row) => [row.id, row] as const));
  const releasedById = new Map(released.map((task) => [task.id, task] as const));
  const rawById = new Map<string, Record<string, unknown>>();
  for (const entry of fullFixture as readonly Record<string, unknown>[]) {
    rawById.set(entry['question_id'] as string, entry);
  }
  const selected: SelectiveProbeTarget[] = [];
  const trimmed: Record<string, unknown>[] = [];
  const classes: Record<string, ExtractCoverageClass> = {};
  const ids: string[] = [];
  for (const row of index.rows) {
    if (row.missClass === null) continue;
    ids.push(row.id);
    classes[row.id] = row.missClass as ExtractCoverageClass;
    const raw = rawById.get(row.id);
    const task = releasedById.get(row.id);
    if (raw === undefined || task === undefined) {
      throw new RangeError(`released fixture has no row for target ${row.id}`);
    }
    const sessions = rawSessionsOf(raw, task.history);
    const ranked = rankSessions(task.question, sessions);
    const top = ranked[0]!;
    const rankRow = rowById.get(row.id)!;
    const first = sessions.find((session) => session.id === top.id)!;
    const trimmedRaw: Record<string, unknown> = { ...raw };
    const dates = raw['haystack_dates'] as readonly unknown[];
    trimmedRaw['haystack_sessions'] = [(raw['haystack_sessions'] as readonly unknown[])[first.index]];
    trimmedRaw['haystack_dates'] = [dates[first.index]];
    trimmedRaw['haystack_session_ids'] = [first.id];
    const trimmedTask = longMemEvalTasks([trimmedRaw])[0]!;
    const statement = laneChunks(trimmedTask, 'session', true)[0]!.statement;
    const hash = sha256Hex(buildSessionExtractPrompt(statement));
    if (!r506Ids.has(hash)) {
      throw new RangeError(`target ${row.id}: selected statement was never extracted by R506`);
    }
    selected.push({
      id: row.id,
      sessionId: top.id,
      statement,
      chars: statement.length,
      coveredR506Recovery: rankRow.recovered && (rankRow.ansRank === 1 || rankRow.tokRank === 1),
    });
    trimmed.push(trimmedRaw);
  }
  if (released.length !== index.dataset.tasks) {
    throw new RangeError('released fixture and R514 rank table describe different populations');
  }
  return {
    schema: LME_SELECTIVE_PROBE_SCHEMA,
    dataset: {
      name: 'LongMemEval-S (cleaned release, 500-task official split, 22-task k=1 probe)',
      tasks: LME_SELECTIVE_PROBE_TASKS,
      releaseSha256: provenance.releaseSha256,
    },
    provenance,
    targets: {
      schema: LME_EXTRACT_FIXTURE_SCHEMA,
      source: {
        ledger: 'eval/fixtures/longmemeval-residual-ledger.json',
        ledgerSha256: provenance.residualLedgerSha256,
        record: 'poc-longmemeval-residual-ledger-r502',
      },
      ids,
      classes,
    },
    selected,
    tasks: trimmed,
  };
}

/** Structural validation; the bin additionally checks the fixture's sha256 against the record. */
export function checkSelectiveProbeFixture(value: unknown): SelectiveProbeFixture {
  if (!isRecord(value)) throw new RangeError('selective probe fixture must be an object');
  if (value['schema'] !== LME_SELECTIVE_PROBE_SCHEMA) {
    throw new RangeError(`selective probe fixture schema must be ${LME_SELECTIVE_PROBE_SCHEMA}`);
  }
  const dataset = value['dataset'];
  if (!isRecord(dataset)) throw new RangeError('selective probe dataset must be an object');
  const datasetName = requireString(dataset['name'], 'dataset.name');
  if (requireInt(dataset['tasks'], 'dataset.tasks') !== LME_SELECTIVE_PROBE_TASKS) {
    throw new RangeError(`dataset.tasks must be ${String(LME_SELECTIVE_PROBE_TASKS)}`);
  }
  const datasetRelease = requireString(dataset['releaseSha256'], 'dataset.releaseSha256');
  const provenance = value['provenance'];
  if (!isRecord(provenance)) throw new RangeError('selective probe provenance must be an object');
  const releaseSha256 = requireString(provenance['releaseSha256'], 'provenance.releaseSha256');
  const selectiveIndexSha256 = requireString(provenance['selectiveIndexSha256'], 'provenance.selectiveIndexSha256');
  const extractPilotSha256 = requireString(provenance['extractPilotSha256'], 'provenance.extractPilotSha256');
  const residualLedgerSha256 = requireString(provenance['residualLedgerSha256'], 'provenance.residualLedgerSha256');
  const ids = value['targets'];
  if (!isRecord(ids)) throw new RangeError('selective probe targets must be an object');
  const classes = ids['classes'];
  if (!isRecord(classes)) throw new RangeError('selective probe targets.classes must be an object');
  const targetIds = ids['ids'];
  if (!Array.isArray(targetIds) || targetIds.length !== LME_SELECTIVE_PROBE_TASKS) {
    throw new RangeError(`selective probe targets.ids must carry ${String(LME_SELECTIVE_PROBE_TASKS)} ids`);
  }
  const selected = value['selected'];
  if (!Array.isArray(selected) || selected.length !== LME_SELECTIVE_PROBE_TASKS) {
    throw new RangeError(`selective probe selected must carry ${String(LME_SELECTIVE_PROBE_TASKS)} rows`);
  }
  const tasks = value['tasks'];
  if (!Array.isArray(tasks) || tasks.length !== LME_SELECTIVE_PROBE_TASKS) {
    throw new RangeError(`selective probe tasks must carry ${String(LME_SELECTIVE_PROBE_TASKS)} rows`);
  }
  const parsed = longMemEvalTasks(tasks);
  const seen = new Set<string>();
  for (let i = 0; i < selected.length; i += 1) {
    const row = selected[i];
    if (!isRecord(row)) throw new RangeError(`selected[${i}] must be an object`);
    const id = requireString(row['id'], `selected[${i}].id`);
    if (seen.has(id)) throw new RangeError(`selected repeats task ${id}`);
    seen.add(id);
    requireString(row['sessionId'], `selected[${i}].sessionId`);
    requireString(row['statement'], `selected[${i}].statement`);
    requireInt(row['chars'], `selected[${i}].chars`);
    if (typeof row['coveredR506Recovery'] !== 'boolean') {
      throw new RangeError(`selected[${i}].coveredR506Recovery must be a boolean`);
    }
    const cls = classes[id];
    if (typeof cls !== 'string' || !['truncated', 'unretGold', 'unretOther', 'numeric'].includes(cls)) {
      throw new RangeError(`selective probe target ${id} carries no coverage class`);
    }
  }
  if (Object.keys(classes).length !== LME_SELECTIVE_PROBE_TASKS) {
    throw new RangeError('selective probe targets.classes names a task outside the id list');
  }
  for (const task of parsed) {
    if (!seen.has(task.id)) throw new RangeError(`trimmed task ${task.id} is not in selected`);
    const statements = laneChunks(task, 'session', true).map((chunk) => chunk.statement);
    if (statements.length !== 1) throw new RangeError(`trimmed task ${task.id} must carry 1 statement`);
  }
  return {
    schema: LME_SELECTIVE_PROBE_SCHEMA,
    dataset: {
      name: datasetName,
      tasks: LME_SELECTIVE_PROBE_TASKS,
      releaseSha256: datasetRelease,
    },
    provenance: {
      releaseSha256,
      selectiveIndexSha256,
      extractPilotSha256,
      residualLedgerSha256,
    },
    targets: {
      schema: LME_EXTRACT_FIXTURE_SCHEMA,
      source: {
        ledger: 'eval/fixtures/longmemeval-residual-ledger.json',
        ledgerSha256: residualLedgerSha256,
        record: 'poc-longmemeval-residual-ledger-r502',
      },
      ids: targetIds as readonly string[],
      classes: classes as ExtractTargets['classes'],
    },
    selected: selected as readonly SelectiveProbeTarget[],
    tasks,
  };
}

/** Apply the registered go/no-go rule for a 500-task k=1 purchase. */
export function probeGoNoGo(
  record: ExtractPilotRecord,
  fixture: SelectiveProbeFixture,
): SelectiveProbeGoNoGo {
  const recovered = record.totals.recovered;
  const coveredUpper = fixture.selected.filter((row) => row.coveredR506Recovery).length;
  const go =
    record.stop === 'completed' &&
    record.totals.tasks === LME_SELECTIVE_PROBE_TASKS &&
    record.totals.judged === LME_SELECTIVE_PROBE_TASKS &&
    recovered >= LME_SELECTIVE_PROBE_GO_RECOVERIES &&
    record.totals.cny <= LME_SELECTIVE_PROBE_CNY;
  const reason = go
    ? `go: ${String(recovered)} of ${String(LME_SELECTIVE_PROBE_R506_RECOVERIES)} R506 recoveries at CNY ${record.totals.cny.toFixed(4)}; full k=1 at CNY 2.4514 merits a paired 500-task buy`
    : `no-go: stop ${record.stop}, ${String(record.totals.tasks)} tasks, ${String(record.totals.judged)} judged, ${String(recovered)} of ${String(LME_SELECTIVE_PROBE_R506_RECOVERIES)} recovered (covered upper ${String(coveredUpper)}, gate ${String(LME_SELECTIVE_PROBE_GO_RECOVERIES)}), CNY ${record.totals.cny.toFixed(4)}`;
  return { recovered, coveredUpper, stop: record.stop, cny: record.totals.cny, go, reason };
}

export type SelectiveProbeEmptyPacks = {
  readonly empty: number;
  readonly tasks: number;
  readonly pct: number;
  readonly notes: number;
};

/**
 * Tasks whose rendered reader pack retained zero units even though extraction wrote notes.
 * This is the second, read-side loss between a covered gold session and a recovered answer.
 */
export function emptyPacksOf(record: ExtractPilotRecord): SelectiveProbeEmptyPacks {
  const lost = record.items.filter((item) => item.pack.ids.length === 0);
  return {
    empty: lost.length,
    tasks: record.items.length,
    pct: Math.round((lost.length / record.items.length) * 1000) / 10,
    notes: lost.reduce((sum, item) => sum + item.notes, 0),
  };
}

export function selectiveProbeLines(
  record: ExtractPilotRecord,
  fixture: SelectiveProbeFixture,
): string[] {
  const verdict = probeGoNoGo(record, fixture);
  const empty = emptyPacksOf(record);
  return [
    `metric: longmemeval-selective-probe@k1@22-task-paid/1`,
    `selector: R514 lexical top-1, ${String(fixture.selected.length)} tasks, covered R506 recoveries ${String(verdict.coveredUpper)} of ${String(LME_SELECTIVE_PROBE_R506_RECOVERIES)} (upper bound)`,
    `calls: ${String(record.totals.calls)} / ${String(LME_SELECTIVE_PROBE_CALLS)}, CNY ${record.totals.cny.toFixed(4)} / ${LME_SELECTIVE_PROBE_CNY.toFixed(2)}, stop ${record.stop}`,
    `recovered: ${String(verdict.recovered)} of ${String(LME_SELECTIVE_PROBE_R506_RECOVERIES)}, projected ${(verdict.recovered * 0.2).toFixed(1)} pp`,
    `empty-packs: ${String(empty.empty)} of ${String(empty.tasks)} (${empty.pct.toFixed(1)}%) with ${String(empty.notes)} extracted notes discarded by the reader pack`,
    `decision: ${verdict.go ? 'go' : 'no-go'} — ${verdict.reason}`,
  ];
}
