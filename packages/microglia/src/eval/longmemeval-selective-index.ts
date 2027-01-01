/**
 * R514: can a selective write-side fact index fit the arm ceiling and still clear the recovery gate?
 *
 * ## The question
 *
 * R506 bought one extraction call per session on the 22 coverage misses of the claimed 48k arm
 * (1,006 calls, CNY 3.6142 for the extraction half, 8 of 22 recovered) and returned `proceed`: the
 * mechanism works on those tasks, and the next design has to fit the CNY 6 arm ceiling on the full
 * 500-task split. R505 priced the unselective index at CNY 98.6544 (16.44x the ceiling), because
 * every session of every task is read. A selective index pays extraction only on the sessions a
 * selector keeps, so the design question is whether any selector that fits the ceiling keeps the
 * sessions the recoveries need.
 *
 * ## What this ledger measures
 *
 * Two selectors, priced and scoped at zero calls over the 500 released tasks. The query-time
 * selector ranks a task's sessions by a deterministic lexical score (distinct question content
 * tokens present in the session text, ties broken by haystack order) and keeps the top k for k = 1
 * to 5. The ingest-side selector keeps every session longer than the 1,600-character window the
 * lane cuts at. For each selector the ledger reports the call count, the characters read, the
 * planning price at the R505 constants and the measured-anchor price at the R506 unit cost, and,
 * for the query-time selector, how many tasks, coverage misses and R506 recoveries a gold evidence
 * session falls inside the top k for. A recovery can only count when its task is covered, so the
 * covered recoveries are an upper bound and `8 x 0.2 pp = 1.6 pp` stays the gate.
 *
 * Zero model calls, zero embedder calls, and `dispatchRecommended` is always false.
 */
import { RATE_CARD } from './cost.js';
import { CNY_PER_USD } from './memory-lane-dispatch.js';
import { longMemEvalTasks } from './memory-lane-adapters.js';
import { contentTokens } from './longmemeval-fact-coverage.js';

export const LME_SELECTIVE_INDEX_SCHEMA = 'microglia.longmemeval-selective-index/1';
export const LME_SELECTIVE_INDEX_METRIC = 'longmemeval-selective-index@query-time-top-k@zero-call/1';
export const LME_SELECTIVE_INDEX_FIXTURE_SCHEMA = 'microglia.longmemeval-selective-index-fixture/1';
export const LME_SELECTIVE_INDEX_FIXTURE_REL = 'eval/fixtures/longmemeval-selective-index-r514.json';

export const LME_SELECTIVE_INDEX_SAMPLE = 500;
export const LME_SELECTIVE_INDEX_MISSES = 22;
export const LME_SELECTIVE_INDEX_RECOVERED = 8;

/** The top-k values the query-time selector is priced at, in registration order. */
export const LME_SELECTIVE_INDEX_KS = [1, 2, 3, 4, 5] as const;

/** The character window the lane's intake cuts at; sessions above it are the ingest-side selector. */
export const LME_SELECTIVE_INDEX_WINDOW_CHARS = 1600;

export const LME_SELECTIVE_INDEX_GATES = {
  /** CNY ceiling one arm's mechanism spend is allowed to reach (the R505 gate). */
  armCeilingCny: 6,
  /** Recovered tasks that clear the +1.5 pp gate on 500 tasks (8 x 0.2 pp = 1.6 pp). */
  recoveryGate: 8,
  /** Accuracy points one recovered task is worth on the 500-task split. */
  taskPp: 0.2,
} as const;

/** Token planning constants, fixed in the registration (same as R505's ledger). */
export const LME_SELECTIVE_INDEX_TOKENS = {
  charsPerToken: 4,
  promptOverheadTokens: 120,
  outputTokensPerCall: 256,
} as const;

const OFF_PEAK = RATE_CARD.bands['off_peak'];

export type SelectiveIndexRow = {
  readonly id: string;
  /** Number of haystack sessions of the task. */
  readonly sessions: number;
  /** Summed raw characters of the top-k sessions, one entry per K in LME_SELECTIVE_INDEX_KS. */
  readonly selectedChars: readonly number[];
  /** 1-based lexical rank of the official answer session; null when none ranks. */
  readonly ansRank: number | null;
  /** 1-based lexical rank of the first session carrying a gold token; null when none ranks. */
  readonly tokRank: number | null;
  /** R506 coverage class of the task, null when the task is not one of the 22 misses. */
  readonly missClass: string | null;
  /** True for the tasks R506 recovered; false elsewhere. */
  readonly recovered: boolean;
};

export type SelectiveIndexAnchor = {
  readonly pilotRecord: string;
  readonly extractionCalls: number;
  readonly extractionCny: number;
  /** Measured CNY per extraction call, six decimal places. */
  readonly unitCny: number;
  readonly meanPromptTokens: number;
  readonly meanCompletionTokens: number;
};

export type SelectiveIndexIngest = {
  readonly sessions: number;
  readonly overWindowSessions: number;
  readonly overWindowChars: number;
};

export type SelectiveIndexFixture = {
  readonly schema: string;
  readonly dataset: { readonly name: string; readonly tasks: number; readonly releaseSha256: string };
  readonly provenance: {
    readonly releaseSha256: string;
    readonly locusPath: string;
    readonly locusSha256: string;
    readonly pilotPath: string;
    readonly pilotSha256: string;
  };
  readonly anchor: SelectiveIndexAnchor;
  readonly ingest: SelectiveIndexIngest;
  readonly rows: readonly SelectiveIndexRow[];
};

export type SelectiveIndexSource = { readonly path: string; readonly sha256: string };

export type TopKRow = {
  readonly k: number;
  readonly calls: number;
  readonly chars: number;
  readonly promptTokens: number;
  readonly outputTokens: number;
  readonly planningCny: number;
  readonly anchorCny: number;
  readonly fitsCeiling: boolean;
  readonly ansRecall: number;
  readonly ansRecallPp: number;
  readonly tokRecall: number;
  readonly tokRecallPp: number;
  readonly missCovered: number;
  readonly recoveredCovered: number;
  readonly projectedPp: number;
  readonly meetsGate: boolean;
};

export type IngestRow = {
  readonly selector: 'over-window-sessions';
  readonly calls: number;
  readonly chars: number;
  readonly promptTokens: number;
  readonly outputTokens: number;
  readonly planningCny: number;
  readonly anchorCny: number;
  readonly fitsCeiling: boolean;
  readonly shareOfSessions: number;
};

export type SelectiveIndexVerdict = {
  readonly armCeilingCny: number;
  readonly recoveryGate: number;
  readonly gatePp: number;
  readonly bestAffordableK: number;
  readonly bestAffordableRecovered: number;
  readonly bestAffordablePp: number;
  readonly maxRecoveredInTable: number;
  /** Smallest k that covers every R506 recovery, read off the rows; 0 when none ranks. */
  readonly gateK: number;
  readonly gateKCalls: number;
  readonly gateKAnchorCny: number;
  readonly affordableMeetsGate: boolean;
  readonly ingestFitsCeiling: boolean;
  readonly outcome: 'proceed' | 'retire';
  readonly dispatchRecommended: false;
  readonly reason: string;
};

export type SelectiveIndexRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: SelectiveIndexSource;
  readonly dataset: SelectiveIndexFixture['dataset'];
  readonly provenance: SelectiveIndexFixture['provenance'];
  readonly anchor: SelectiveIndexAnchor;
  readonly ingest: IngestRow;
  readonly topK: readonly TopKRow[];
  readonly gates: typeof LME_SELECTIVE_INDEX_GATES;
  readonly verdict: SelectiveIndexVerdict;
  readonly limitations: readonly string[];
  readonly cost: { readonly calls: number; readonly cny: number };
};

export const LME_SELECTIVE_INDEX_LIMITATIONS: readonly string[] = [
  'No answer is generated, no extractor is called and no accuracy is measured: every figure is a rank, a count, a token planning floor or a rate-card price.',
  'The query-time selector is a lexical rank over question content tokens and raw session text; a different selector (embeddings, a reranker, recency ties) could rank differently and is not priced here.',
  'Ties on equal lexical scores are broken by haystack order, which fixes one deterministic rank per task; a tie-break on recency could move a few sessions across the k boundary.',
  'A covered recovery is an upper bound: it assumes the R506 extractor recovers the task from the kept sessions alone, and it ignores any loss an added note pack could cause on the 440 tasks the claimed arm answers right.',
  'Session raw text is the message contents joined by newline, without the lane intake date prefix; character counts and prompt tokens are planning floors at four characters per token plus 120 tokens per call and 256 output tokens per call.',
  'The measured anchor prices every extraction call at the R506 unit cost (CNY 0.003593), which was measured on the 22 coverage misses rather than on 500 tasks, and ignores prefix-cache hits.',
  'The ingest-side selector keeps every session over the 1,600-character window regardless of content; its price is reported, its coverage is not modelled.',
  'The ledger never authorises a purchase: dispatchRecommended is always false and no paid arm is registered by it.',
];

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function sharePp(count: number, total: number): number {
  return Math.round((count / total) * 10_000) / 100;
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
    throw new RangeError(`${name} must be an integer >= ${min}`);
  }
  return value;
}

function requireStringArray(value: unknown, name: string): string[] {
  if (!Array.isArray(value)) throw new RangeError(`${name} must be an array`);
  return value.map((entry, index) => requireString(entry, `${name}[${index}]`));
}

function requirePositive(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive number`);
  }
  return value;
}

function requireRankField(value: unknown, name: string): number | null {
  if (value === null) return null;
  return requireInt(value, name, 1);
}

/** Structural validation of the selective-index fixture against the registered shape. */
export function validateSelectiveIndexFixture(fixture: unknown): SelectiveIndexFixture {
  const raw = requireRecord(fixture, 'selective-index fixture');
  if (raw['schema'] !== LME_SELECTIVE_INDEX_FIXTURE_SCHEMA) {
    throw new RangeError(`selective-index fixture schema must be ${LME_SELECTIVE_INDEX_FIXTURE_SCHEMA}`);
  }
  const datasetRaw = requireRecord(raw['dataset'], 'dataset');
  const provenanceRaw = requireRecord(raw['provenance'], 'provenance');
  const anchorRaw = requireRecord(raw['anchor'], 'anchor');
  const ingestRaw = requireRecord(raw['ingest'], 'ingest');
  const rowsRaw = raw['rows'];
  if (!Array.isArray(rowsRaw)) throw new RangeError('rows must be an array');
  if (rowsRaw.length !== LME_SELECTIVE_INDEX_SAMPLE) {
    throw new RangeError(`rows must carry ${LME_SELECTIVE_INDEX_SAMPLE} tasks`);
  }
  const rows: SelectiveIndexRow[] = rowsRaw.map((entry, index) => {
    const row = requireRecord(entry, `row ${index}`);
    const selectedCharsRaw = row['selectedChars'];
    if (!Array.isArray(selectedCharsRaw) || selectedCharsRaw.length !== LME_SELECTIVE_INDEX_KS.length) {
      throw new RangeError(`row ${index} must carry ${LME_SELECTIVE_INDEX_KS.length} selectedChars entries`);
    }
    const selectedChars = selectedCharsRaw.map((value, slot) => requireInt(value, `row ${index}.selectedChars[${slot}]`, 1));
    for (let slot = 1; slot < selectedChars.length; slot += 1) {
      if (selectedChars[slot]! < selectedChars[slot - 1]!) {
        throw new RangeError(`row ${index} selectedChars must be non-decreasing`);
      }
    }
    const missClassRaw = row['missClass'];
    if (missClassRaw !== null && typeof missClassRaw !== 'string') {
      throw new RangeError(`row ${index}.missClass must be a string or null`);
    }
    if (typeof row['recovered'] !== 'boolean') throw new RangeError(`row ${index}.recovered must be a boolean`);
    const ansRank = requireRankField(row['ansRank'], `row ${index}.ansRank`);
    const tokRank = requireRankField(row['tokRank'], `row ${index}.tokRank`);
    if (row['recovered'] && ansRank === null && tokRank === null) {
      throw new RangeError(`row ${index} is recovered but carries no ranked evidence session`);
    }
    return {
      id: requireString(row['id'], `row ${index}.id`),
      sessions: requireInt(row['sessions'], `row ${index}.sessions`, 1),
      selectedChars,
      ansRank,
      tokRank,
      missClass: missClassRaw,
      recovered: row['recovered'],
    };
  });
  const misses = rows.filter((row) => row.missClass !== null).length;
  if (misses !== LME_SELECTIVE_INDEX_MISSES) {
    throw new RangeError(`rows must carry ${LME_SELECTIVE_INDEX_MISSES} coverage misses, got ${misses}`);
  }
  const recovered = rows.filter((row) => row.recovered).length;
  if (recovered !== LME_SELECTIVE_INDEX_RECOVERED) {
    throw new RangeError(`rows must carry ${LME_SELECTIVE_INDEX_RECOVERED} recoveries, got ${recovered}`);
  }
  const anchor: SelectiveIndexAnchor = {
    pilotRecord: requireString(anchorRaw['pilotRecord'], 'anchor.pilotRecord'),
    extractionCalls: requireInt(anchorRaw['extractionCalls'], 'anchor.extractionCalls', 1),
    extractionCny: requirePositive(anchorRaw['extractionCny'], 'anchor.extractionCny'),
    unitCny: requirePositive(anchorRaw['unitCny'], 'anchor.unitCny'),
    meanPromptTokens: requireInt(anchorRaw['meanPromptTokens'], 'anchor.meanPromptTokens', 1),
    meanCompletionTokens: requireInt(anchorRaw['meanCompletionTokens'], 'anchor.meanCompletionTokens', 1),
  };
  return {
    schema: LME_SELECTIVE_INDEX_FIXTURE_SCHEMA,
    dataset: {
      name: requireString(datasetRaw['name'], 'dataset.name'),
      tasks: requireInt(datasetRaw['tasks'], 'dataset.tasks', 1),
      releaseSha256: requireString(datasetRaw['releaseSha256'], 'dataset.releaseSha256'),
    },
    provenance: {
      releaseSha256: requireString(provenanceRaw['releaseSha256'], 'provenance.releaseSha256'),
      locusPath: requireString(provenanceRaw['locusPath'], 'provenance.locusPath'),
      locusSha256: requireString(provenanceRaw['locusSha256'], 'provenance.locusSha256'),
      pilotPath: requireString(provenanceRaw['pilotPath'], 'provenance.pilotPath'),
      pilotSha256: requireString(provenanceRaw['pilotSha256'], 'provenance.pilotSha256'),
    },
    anchor,
    ingest: {
      sessions: requireInt(ingestRaw['sessions'], 'ingest.sessions', 1),
      overWindowSessions: requireInt(ingestRaw['overWindowSessions'], 'ingest.overWindowSessions', 0),
      overWindowChars: requireInt(ingestRaw['overWindowChars'], 'ingest.overWindowChars', 0),
    },
    rows,
  };
}

type TokenBill = { readonly promptTokens: number; readonly outputTokens: number };

function tokenBillOf(chars: number, calls: number): TokenBill {
  return {
    promptTokens: Math.ceil(chars / LME_SELECTIVE_INDEX_TOKENS.charsPerToken) + calls * LME_SELECTIVE_INDEX_TOKENS.promptOverheadTokens,
    outputTokens: calls * LME_SELECTIVE_INDEX_TOKENS.outputTokensPerCall,
  };
}

function planningCnyOf(bill: TokenBill): number {
  const usd = (bill.promptTokens * OFF_PEAK.miss + bill.outputTokens * OFF_PEAK.out) / 1_000_000;
  return round4(usd * CNY_PER_USD);
}

function coveredBy(row: SelectiveIndexRow, k: number): boolean {
  const ans = row.ansRank !== null && row.ansRank <= k;
  const tok = row.tokRank !== null && row.tokRank <= k;
  return ans || tok;
}

function buildTopKRow(rows: readonly SelectiveIndexRow[], k: number, fixture: SelectiveIndexFixture): TopKRow {
  const calls = rows.length * k;
  const chars = rows.reduce((sum, row) => sum + row.selectedChars[k - 1]!, 0);
  const bill = tokenBillOf(chars, calls);
  const planningCny = planningCnyOf(bill);
  const ansRecall = rows.filter((row) => row.ansRank !== null && row.ansRank <= k).length;
  const tokRecall = rows.filter((row) => row.tokRank !== null && row.tokRank <= k).length;
  const misses = rows.filter((row) => row.missClass !== null);
  const recoveries = rows.filter((row) => row.recovered);
  const missCovered = misses.filter((row) => coveredBy(row, k)).length;
  const recoveredCovered = recoveries.filter((row) => coveredBy(row, k)).length;
  return {
    k,
    calls,
    chars,
    promptTokens: bill.promptTokens,
    outputTokens: bill.outputTokens,
    planningCny,
    anchorCny: round4(calls * fixture.anchor.unitCny),
    fitsCeiling: planningCny <= LME_SELECTIVE_INDEX_GATES.armCeilingCny,
    ansRecall,
    ansRecallPp: sharePp(ansRecall, rows.length),
    tokRecall,
    tokRecallPp: sharePp(tokRecall, rows.length),
    missCovered,
    recoveredCovered,
    projectedPp: round2(recoveredCovered * LME_SELECTIVE_INDEX_GATES.taskPp),
    meetsGate: recoveredCovered >= LME_SELECTIVE_INDEX_GATES.recoveryGate,
  };
}

function buildIngestRow(fixture: SelectiveIndexFixture): IngestRow {
  const calls = fixture.ingest.overWindowSessions;
  const bill = tokenBillOf(fixture.ingest.overWindowChars, calls);
  const planningCny = planningCnyOf(bill);
  return {
    selector: 'over-window-sessions',
    calls,
    chars: fixture.ingest.overWindowChars,
    promptTokens: bill.promptTokens,
    outputTokens: bill.outputTokens,
    planningCny,
    anchorCny: round4(calls * fixture.anchor.unitCny),
    fitsCeiling: planningCny <= LME_SELECTIVE_INDEX_GATES.armCeilingCny,
    shareOfSessions: round4(calls / fixture.ingest.sessions),
  };
}

function gateKOf(rows: readonly SelectiveIndexRow[]): number {
  let gateK = 0;
  for (const row of rows) {
    if (!row.recovered) continue;
    const ans = row.ansRank ?? Number.POSITIVE_INFINITY;
    const tok = row.tokRank ?? Number.POSITIVE_INFINITY;
    const minRank = Math.min(ans, tok);
    if (minRank > gateK) gateK = minRank;
  }
  return gateK;
}

function buildVerdict(
  topK: readonly TopKRow[],
  ingest: IngestRow,
  rows: readonly SelectiveIndexRow[],
  fixture: SelectiveIndexFixture,
): SelectiveIndexVerdict {
  let best = topK[0]!;
  let found = false;
  for (const row of topK) {
    if (!row.fitsCeiling) continue;
    if (!found || row.recoveredCovered > best.recoveredCovered) {
      best = row;
      found = true;
    }
  }
  let maxRecovered = 0;
  for (const row of topK) {
    if (row.recoveredCovered > maxRecovered) maxRecovered = row.recoveredCovered;
  }
  const gateK = gateKOf(rows);
  const gateKCalls = rows.length * gateK;
  const affordableMeetsGate = found && best.meetsGate;
  const outcome: SelectiveIndexVerdict['outcome'] = affordableMeetsGate ? 'proceed' : 'retire';
  const reason =
    `best affordable top-k is k=${best.k} at CNY ${best.planningCny.toFixed(4)} (anchor ${best.anchorCny.toFixed(4)}), covering ${best.recoveredCovered} of the ${LME_SELECTIVE_INDEX_RECOVERED} recoveries (${best.recoveredCovered * LME_SELECTIVE_INDEX_GATES.taskPp} pp against a ${LME_SELECTIVE_INDEX_GATES.recoveryGate}-task gate); ` +
    `the table reaches ${maxRecovered} recoveries at k=${topK.length} and reaches ${LME_SELECTIVE_INDEX_RECOVERED} only at k=${gateK} (${gateKCalls} calls, anchor CNY ${round4(gateKCalls * fixture.anchor.unitCny).toFixed(4)}); ` +
    `the ingest over-window selector keeps ${(ingest.shareOfSessions * 100).toFixed(1)}% of sessions at CNY ${ingest.planningCny.toFixed(4)} (fits ${String(ingest.fitsCeiling)}); outset ${outcome}`;
  return {
    armCeilingCny: LME_SELECTIVE_INDEX_GATES.armCeilingCny,
    recoveryGate: LME_SELECTIVE_INDEX_GATES.recoveryGate,
    gatePp: round2(LME_SELECTIVE_INDEX_GATES.recoveryGate * LME_SELECTIVE_INDEX_GATES.taskPp),
    bestAffordableK: found ? best.k : 0,
    bestAffordableRecovered: found ? best.recoveredCovered : 0,
    bestAffordablePp: found ? best.projectedPp : 0,
    maxRecoveredInTable: maxRecovered,
    gateK,
    gateKCalls,
    gateKAnchorCny: round4(gateKCalls * fixture.anchor.unitCny),
    affordableMeetsGate,
    ingestFitsCeiling: ingest.fitsCeiling,
    outcome,
    dispatchRecommended: false,
    reason,
  };
}

/** Build the record from a validated fixture and the fixture's own path and sha256. */
export function buildSelectiveIndexRecord(
  fixture: SelectiveIndexFixture,
  source: SelectiveIndexSource,
): SelectiveIndexRecord {
  const rows = fixture.rows;
  const topK = LME_SELECTIVE_INDEX_KS.map((k) => buildTopKRow(rows, k, fixture));
  const ingest = buildIngestRow(fixture);
  return {
    schema: LME_SELECTIVE_INDEX_SCHEMA,
    metric: LME_SELECTIVE_INDEX_METRIC,
    source,
    dataset: fixture.dataset,
    provenance: fixture.provenance,
    anchor: fixture.anchor,
    ingest,
    topK,
    gates: LME_SELECTIVE_INDEX_GATES,
    verdict: buildVerdict(topK, ingest, rows, fixture),
    limitations: LME_SELECTIVE_INDEX_LIMITATIONS,
    cost: { calls: 0, cny: 0 },
  };
}

/** Rebuild the record from the fixture and fail when the stored record has drifted. */
export function checkSelectiveIndexRecord(
  record: SelectiveIndexRecord,
  fixture: SelectiveIndexFixture,
  source: SelectiveIndexSource,
): void {
  if (record.schema !== LME_SELECTIVE_INDEX_SCHEMA) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== source.sha256) throw new RangeError('source sha256 mismatch');
  if (JSON.stringify(record) !== JSON.stringify(buildSelectiveIndexRecord(fixture, source))) {
    throw new RangeError('record drifted from inputs');
  }
}

type LocusTask = { readonly id: string; readonly answerSessions: readonly string[]; readonly tokens: readonly { readonly sessions: readonly string[] }[] };
type PilotItem = {
  readonly id: string;
  readonly coverageClass: string;
  readonly correct: boolean;
  readonly extraction: readonly { readonly usage: { readonly promptTokens: number; readonly completionTokens: number } }[];
};

function locusTasksOf(locus: unknown): readonly LocusTask[] {
  const raw = requireRecord(locus, 'locus fixture');
  const tasks = raw['tasks'];
  if (!Array.isArray(tasks)) throw new RangeError('locus fixture tasks must be an array');
  return tasks.map((entry, index) => {
    const task = requireRecord(entry, `locus task ${index}`);
    const tokensRaw = task['tokens'];
    if (!Array.isArray(tokensRaw)) throw new RangeError(`locus task ${index}.tokens must be an array`);
    return {
      id: requireString(task['id'], `locus task ${index}.id`),
      answerSessions: requireStringArray(task['answerSessions'], `locus task ${index}.answerSessions`),
      tokens: tokensRaw.map((token, slot) => ({
        sessions: requireStringArray(requireRecord(token, `locus token ${slot}`)['sessions'], `locus token ${slot}.sessions`),
      })),
    };
  });
}

function pilotItemsOf(pilot: unknown): readonly PilotItem[] {
  const raw = requireRecord(pilot, 'pilot record');
  const items = raw['items'];
  if (!Array.isArray(items)) throw new RangeError('pilot record items must be an array');
  return items.map((entry, index) => {
    const item = requireRecord(entry, `pilot item ${index}`);
    const extractionRaw = item['extraction'];
    if (!Array.isArray(extractionRaw)) throw new RangeError(`pilot item ${index}.extraction must be an array`);
    if (typeof item['correct'] !== 'boolean') throw new RangeError(`pilot item ${index}.correct must be a boolean`);
    return {
      id: requireString(item['id'], `pilot item ${index}.id`),
      coverageClass: requireString(item['coverageClass'], `pilot item ${index}.coverageClass`),
      correct: item['correct'],
      extraction: extractionRaw.map((call, slot) => {
        const usage = requireRecord(requireRecord(call, `pilot item ${index} call ${slot}`)['usage'], `pilot item ${index} usage`);
        return {
          usage: {
            promptTokens: requireInt(usage['promptTokens'], `pilot item ${index} promptTokens`, 0),
            completionTokens: requireInt(usage['completionTokens'], `pilot item ${index} completionTokens`, 0),
          },
        };
      }),
    };
  });
}

/** Rank a task's sessions lexically against its question; ties keep haystack order. */
export function rankSessions(
  question: string,
  sessions: readonly { readonly id: string; readonly text: string }[],
): readonly { readonly id: string; readonly chars: number }[] {
  const qTokens = [...new Set(contentTokens(question))];
  const scored = sessions.map((session, index) => {
    const present = new Set(contentTokens(session.text));
    let score = 0;
    for (const token of qTokens) if (present.has(token)) score += 1;
    return { session, index, score };
  });
  scored.sort((left, right) => right.score - left.score || left.index - right.index);
  return scored.map((entry) => ({ id: entry.session.id, chars: entry.session.text.length }));
}

function firstRank(order: readonly { readonly id: string }[], targets: ReadonlySet<string>): number | null {
  for (let position = 0; position < order.length; position += 1) {
    if (targets.has(order[position]!.id)) return position + 1;
  }
  return null;
}

/**
 * Derive the selective-index fixture from the released split, the R493 locus fixture and the R506
 * pilot record. Only ranks, counts and character sums are stored; no session text and no answer.
 */
export function deriveSelectiveIndexFixture(
  fullFixture: unknown,
  locus: unknown,
  pilot: unknown,
  provenance: SelectiveIndexFixture['provenance'],
): SelectiveIndexFixture {
  const tasks = longMemEvalTasks(fullFixture);
  const locusById = new Map(locusTasksOf(locus).map((task) => [task.id, task] as const));
  const pilotById = new Map(pilotItemsOf(pilot).map((item) => [item.id, item] as const));
  let sessionsTotal = 0;
  let overWindowSessions = 0;
  let overWindowChars = 0;
  let extractionCalls = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  for (const item of pilotById.values()) {
    for (const call of item.extraction) {
      extractionCalls += 1;
      promptTokens += call.usage.promptTokens;
      completionTokens += call.usage.completionTokens;
    }
  }
  const rows: SelectiveIndexRow[] = tasks.map((task) => {
    const locusTask = locusById.get(task.id);
    if (locusTask === undefined) throw new RangeError(`locus fixture has no row for task ${task.id}`);
    const order: string[] = [];
    const byId = new Map<string, string[]>();
    for (const message of task.history) {
      const parts = byId.get(message.sessionId);
      if (parts === undefined) {
        order.push(message.sessionId);
        byId.set(message.sessionId, [message.content]);
      } else {
        parts.push(message.content);
      }
    }
    const sessions = order.map((id) => ({ id, text: byId.get(id)!.join('\n') }));
    sessionsTotal += sessions.length;
    for (const session of sessions) {
      if (session.text.length > LME_SELECTIVE_INDEX_WINDOW_CHARS) {
        overWindowSessions += 1;
        overWindowChars += session.text.length;
      }
    }
    const ranked = rankSessions(task.question, sessions);
    const selectedChars = LME_SELECTIVE_INDEX_KS.map((k) =>
      ranked.slice(0, k).reduce((sum, session) => sum + session.chars, 0),
    );
    const ansTargets = new Set(locusTask.answerSessions);
    const tokTargets = new Set<string>();
    for (const token of locusTask.tokens) for (const id of token.sessions) tokTargets.add(id);
    const pilotItem = pilotById.get(task.id);
    return {
      id: task.id,
      sessions: sessions.length,
      selectedChars,
      ansRank: firstRank(ranked, ansTargets),
      tokRank: firstRank(ranked, tokTargets),
      missClass: pilotItem === undefined ? null : pilotItem.coverageClass,
      recovered: pilotItem !== undefined && pilotItem.correct,
    };
  });
  const extractionCny = round4(
    ((promptTokens * OFF_PEAK.miss + completionTokens * OFF_PEAK.out) / 1_000_000) * CNY_PER_USD,
  );
  return {
    schema: LME_SELECTIVE_INDEX_FIXTURE_SCHEMA,
    dataset: {
      name: 'LongMemEval-S (cleaned release, 500-task official split)',
      tasks: tasks.length,
      releaseSha256: provenance.releaseSha256,
    },
    provenance,
    anchor: {
      pilotRecord: 'eval/results/poc-longmemeval-extract-pilot-r506.json',
      extractionCalls,
      extractionCny,
      unitCny: round6(extractionCny / extractionCalls),
      meanPromptTokens: Math.round(promptTokens / extractionCalls),
      meanCompletionTokens: Math.round(completionTokens / extractionCalls),
    },
    ingest: { sessions: sessionsTotal, overWindowSessions, overWindowChars },
    rows,
  };
}

/** The record's stdout reading: header, one line per top-k row, the ingest row, verdict, cost. */
export function selectiveIndexLines(record: SelectiveIndexRecord): string[] {
  return [
    `metric: ${record.metric}`,
    `population: ${record.dataset.tasks} tasks, ${LME_SELECTIVE_INDEX_MISSES} misses, ${LME_SELECTIVE_INDEX_RECOVERED} recoveries, token plan ${LME_SELECTIVE_INDEX_TOKENS.charsPerToken} chars/token + ${LME_SELECTIVE_INDEX_TOKENS.promptOverheadTokens} in + ${LME_SELECTIVE_INDEX_TOKENS.outputTokensPerCall} out`,
    ...record.topK.map(
      (row) =>
        `top-${row.k}: calls ${row.calls}, chars ${row.chars}, planning CNY ${row.planningCny.toFixed(4)}, anchor CNY ${row.anchorCny.toFixed(4)}, fits ${String(row.fitsCeiling)}, ansRecall ${row.ansRecall} (${row.ansRecallPp.toFixed(2)}%), tokRecall ${row.tokRecall}, missCovered ${row.missCovered}, recoveredCovered ${row.recoveredCovered} (${row.projectedPp.toFixed(2)} pp), meetsGate ${String(row.meetsGate)}`,
    ),
    `ingest ${record.ingest.selector}: calls ${record.ingest.calls}, chars ${record.ingest.chars}, planning CNY ${record.ingest.planningCny.toFixed(4)}, anchor CNY ${record.ingest.anchorCny.toFixed(4)}, fits ${String(record.ingest.fitsCeiling)}, share ${record.ingest.shareOfSessions}`,
    `verdict: outcome ${record.verdict.outcome}, bestAffordableK ${record.verdict.bestAffordableK}, bestAffordableRecovered ${record.verdict.bestAffordableRecovered} (${record.verdict.bestAffordablePp.toFixed(2)} pp), gateK ${record.verdict.gateK}, gateKCalls ${record.verdict.gateKCalls}, gateKAnchorCny ${record.verdict.gateKAnchorCny.toFixed(4)}, dispatchRecommended ${String(record.verdict.dispatchRecommended)}`,
    `cost: CNY ${record.cost.cny}, ${record.cost.calls} calls`,
  ];
}
