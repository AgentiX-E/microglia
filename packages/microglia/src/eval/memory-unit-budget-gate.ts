/**
 * R389 — memory unit budget: a zero-call probe of how the write unit decides whether a pack can
 * carry the evidence a question needs.
 *
 * ## The question this closes
 *
 * R388 joined the R384 full records to the annotated gold evidence units and found that accuracy is
 * 0.9643 (LongMemEval-S) and 0.7353 (LoCoMo) when the pack carries every annotated unit, against
 * 0.2438 / 0.3673 for partial evidence. On LongMemEval-S only 112 of 500 packs were complete and a
 * multi-session question was complete 1 time in 133. The reason was arithmetic: the session arm
 * writes one 16,000-character chunk per session, so one session drains the 16,000-character pack and
 * the second and third evidence sessions never enter.
 *
 * This gate holds the retrieval and the pack budget fixed — top 16 hits, 16,000 characters, Porter
 * stemming, relative-time normalisation — and varies only the write unit: `turn` (one memory per
 * transcript turn), `session` (one memory per session) and `window` (consecutive turns of one
 * session packed into a 1,600-character unit, never splitting a turn or crossing a session). Every
 * design is replayed through the same cortex store over the official full fixtures, so the rows are
 * paired per task and the difference is the unit design alone.
 *
 * The reading is a budget-capacity question plus a retrieval question. The capacity columns ask
 * whether the cheapest selection of gold units even fits the budget (a design whose gold units sum
 * past 16,000 characters cannot be complete for any ranking); the retrieved columns report what the
 * lexical arm actually packed. On LongMemEval-S the session design's gold sessions almost never fit
 * while the window design's do, and the measured packs move with it: evidence recall and complete
 * packs rise on both lanes. No model, embedding or network call is made.
 */
import { createHash } from 'node:crypto';
import { assertNoDownstreamDomainWords } from './domain-guard.js';
import {
  MA_LOCOMO_CATEGORY_NAMES,
  MA_LOCOMO_STRATA,
  MA_LME_STRATA,
  answerInPack,
  maRound4,
} from './memory-availability-gate.js';
import {
  CORTEX_LANE_TASK,
  CORTEX_WINDOW_CHARS,
  ingestLaneTask,
  laneChunks,
  renderPackHits,
  type LaneChunk,
  type LaneGranularity,
} from './memory-lane-cortex-arm.js';
import {
  locomoTasks,
  longMemEvalTasks,
  type LocomoTask,
  type LongMemEvalTask,
} from './memory-lane-adapters.js';
import { CortexJournal, EmbeddedMemory } from '../memory/index.js';
import { InMemoryCortexStorage } from './in-memory-cortex-storage.js';

export const UNIT_BUDGET_GATE_SCHEMA = 'microglia.memory-unit-budget-gate/1';
export const UNIT_BUDGET_GATE_METRIC = 'memory-unit-budget@subsession-window/1';

export const UB_LANES = ['longmemeval-s', 'locomo10'] as const;
export type UbLane = (typeof UB_LANES)[number];

export const UB_DESIGNS = ['turn', 'session', 'window'] as const;
export type UbDesign = (typeof UB_DESIGNS)[number];

/** Fixed across every design so a row isolates the write unit, not the retrieval budget. */
export const UB_LIMIT = 16;
export const UB_MAX_CHARS = 16_000;
export const UB_WINDOW_CHARS = CORTEX_WINDOW_CHARS;

export type UbConfig = {
  readonly limit: number;
  readonly maxChars: number;
  readonly windowChars: number;
  readonly stemming: boolean;
  readonly time: boolean;
};

export const UB_CONFIG: UbConfig = {
  limit: UB_LIMIT,
  maxChars: UB_MAX_CHARS,
  windowChars: UB_WINDOW_CHARS,
  stemming: true,
  time: true,
};

export type UbRow = {
  readonly lane: UbLane;
  readonly stratum: string;
  readonly answerable: boolean;
  readonly budget: number;
  /** Resolved annotated gold units the task requires: sessions (LongMemEval) or turns (LoCoMo). */
  readonly evidenceRefs: number;
  readonly turnUnits: number;
  readonly turnChars: number;
  readonly turnEvidenceHit: number;
  readonly turnComplete: boolean;
  readonly turnGold: boolean;
  readonly sessionUnits: number;
  readonly sessionChars: number;
  readonly sessionEvidenceHit: number;
  readonly sessionComplete: boolean;
  readonly sessionGold: boolean;
  readonly windowUnits: number;
  readonly windowChars: number;
  readonly windowEvidenceHit: number;
  readonly windowComplete: boolean;
  readonly windowGold: boolean;
  /** Cheapest session-chunk selection that carries every resolved gold unit, line lengths summed. */
  readonly sessionCapChars: number;
  /** Longest single session chunk in that selection; a unit longer than the budget cannot enter. */
  readonly sessionCapMax: number;
  /** Cheapest window selection that carries every resolved gold unit, line lengths summed. */
  readonly windowCapChars: number;
  readonly windowCapMax: number;
};

export type UbSource = {
  readonly lane: UbLane;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type UbInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: UbConfig;
  readonly sources: readonly UbSource[];
  readonly rows: readonly UbRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type UbDesignReading = {
  readonly meanUnits: number;
  readonly meanChars: number;
  readonly emptyShare: number;
  readonly evidenceHit: number;
  readonly evidenceRecall: number | null;
  readonly complete: number;
  readonly completeShare: number;
  readonly gold: number;
  readonly goldShare: number;
};

export type UbStratumReading = {
  readonly n: number;
  readonly sessionRecall: number | null;
  readonly windowRecall: number | null;
  readonly sessionCompleteShare: number;
  readonly windowCompleteShare: number;
};

export type UbLaneReading = {
  readonly n: number;
  readonly answerable: number;
  readonly budget: number;
  readonly evidenceRefs: number;
  readonly turn: UbDesignReading;
  readonly session: UbDesignReading;
  readonly window: UbDesignReading;
  readonly sessionCapacityFit: number;
  readonly sessionCapacityFitShare: number;
  readonly windowCapacityFit: number;
  readonly windowCapacityFitShare: number;
  readonly strata: Record<string, UbStratumReading>;
};

export type UbVerdict = {
  readonly windowRecallBeatsSessionOnLongMemEval: boolean;
  readonly windowCompleteBeatsSessionOnLongMemEval: boolean;
  readonly windowGoldBeatsSessionOnLongMemEval: boolean;
  readonly windowRecallNearTurnOnLongMemEval: boolean;
  readonly windowGoldBeatsTurnOnLongMemEval: boolean;
  readonly locomoWindowRecallBeatsSession: boolean;
  readonly locomoWindowRecallBeatsTurn: boolean;
  readonly locomoWindowCompleteBeatsSession: boolean;
  readonly locomoWindowCompleteBeatsTurn: boolean;
  readonly locomoWindowGoldBeatsSession: boolean;
  readonly locomoWindowGoldBeatsTurn: boolean;
  readonly windowCapacityFitsEveryLongMemEval: boolean;
  readonly sessionCapacityFailsMostLongMemEval: boolean;
  readonly everyWindowPackRespectsBudget: boolean;
  readonly windowPacksAreNeverEmpty: boolean;
  readonly windowFillsLongMemEvalBudget: boolean;
  readonly windowPacksMoreUnitsThanSession: boolean;
  readonly budgetHeldConstantAcrossRows: boolean;
  readonly windowRaisesCompleteOnEveryLocomoStratum: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryUnitBudgetRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: UbConfig;
  readonly sources: readonly UbSource[];
  readonly lanes: Record<UbLane, UbLaneReading>;
  readonly verdicts: UbVerdict;
  readonly dimensions: readonly { readonly name: string; readonly status: string; readonly reason: string }[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

/** SHA-256 over the fixture bytes, the identity the record and its check carry. */
export function ubSha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** The rendered length of one memory line, the same measure `renderPackHits` budgets. */
function lineChars(statement: string): number {
  return `- ${oneLine(statement)}`.length;
}

function joinedChars(lengths: readonly number[]): number {
  if (lengths.length === 0) return 0;
  return lengths.reduce((sum, length) => sum + length, 0) + (lengths.length - 1);
}

/** Chunk indexes of pack ids; the ids are produced in this process by `renderPackHits` for `taskId`. */
function packIndexes(ids: readonly string[]): Set<number> {
  const out = new Set<number>();
  for (const id of ids) out.add(Number(id.slice(id.lastIndexOf('#m') + 2)));
  return out;
}

type UnitDesign = {
  readonly design: UbDesign;
  readonly chunks: readonly LaneChunk[];
  /** Session id of every unit, for the session-representation check. */
  readonly sessions: readonly string[];
  /** Turn indices of every unit, for the turn-evidence check. */
  readonly turns: readonly (readonly number[])[];
};

function unitsOf(task: LongMemEvalTask | LocomoTask, design: UbDesign): UnitDesign {
  const granularity: LaneGranularity = design;
  const chunks = laneChunks(task, granularity, true, UB_WINDOW_CHARS);
  const sessions = chunks.map((chunk) => task.history[chunk.turns[0]!]!.sessionId);
  return { design, chunks, sessions, turns: chunks.map((chunk) => chunk.turns) };
}

async function packOf(
  task: LongMemEvalTask | LocomoTask,
  design: UbDesign,
): Promise<{ readonly units: number; readonly chars: number; readonly packIds: readonly string[]; readonly rendered: string }> {
  const memory = await EmbeddedMemory.open(new CortexJournal({ storage: new InMemoryCortexStorage() }));
  try {
    await ingestLaneTask(memory, task, design, true, UB_WINDOW_CHARS);
    const hits = await memory.search({
      task: CORTEX_LANE_TASK,
      text: task.question,
      namespace: task.id,
      limit: UB_LIMIT,
      stemming: UB_CONFIG.stemming,
    });
    const pack = renderPackHits(hits, UB_MAX_CHARS);
    return { units: pack.ids.length, chars: pack.rendered.length, packIds: pack.ids, rendered: pack.rendered };
  } finally {
    await memory.close();
  }
}

function capacityOfLme(
  goldSessions: readonly string[],
  designs: Readonly<Record<UbDesign, UnitDesign>>,
): { readonly sessionChars: number; readonly sessionMax: number; readonly windowChars: number; readonly windowMax: number } {
  const sessionIndex = new Map<string, number>();
  for (const [index, session] of designs.session.sessions.entries()) sessionIndex.set(session, index);
  const sessionLengths = goldSessions.map((session) =>
    lineChars(designs.session.chunks[sessionIndex.get(session)!]!.statement),
  );
  const windowMin = new Map<string, number>();
  for (const [index, session] of designs.window.sessions.entries()) {
    const length = lineChars(designs.window.chunks[index]!.statement);
    const existing = windowMin.get(session);
    if (existing === undefined || length < existing) windowMin.set(session, length);
  }
  const windowLengths = goldSessions.map((session) => windowMin.get(session)!);
  return {
    sessionChars: joinedChars(sessionLengths),
    sessionMax: sessionLengths.length === 0 ? 0 : Math.max(...sessionLengths),
    windowChars: joinedChars(windowLengths),
    windowMax: windowLengths.length === 0 ? 0 : Math.max(...windowLengths),
  };
}

function capacityOfLocomo(
  goldTurns: readonly number[],
  designs: Readonly<Record<UbDesign, UnitDesign>>,
): { readonly sessionChars: number; readonly sessionMax: number; readonly windowChars: number; readonly windowMax: number } {
  const unitOfTurn = (units: UnitDesign, turn: number): number =>
    units.turns.findIndex((turns) => turns.includes(turn));
  const sessionIndexes = new Set<number>();
  const windowIndexes = new Set<number>();
  for (const turn of goldTurns) {
    sessionIndexes.add(unitOfTurn(designs.session, turn));
    windowIndexes.add(unitOfTurn(designs.window, turn));
  }
  const sessionLengths = [...sessionIndexes].map((index) => lineChars(designs.session.chunks[index]!.statement));
  const windowLengths = [...windowIndexes].map((index) => lineChars(designs.window.chunks[index]!.statement));
  return {
    sessionChars: joinedChars(sessionLengths),
    sessionMax: sessionLengths.length === 0 ? 0 : Math.max(...sessionLengths),
    windowChars: joinedChars(windowLengths),
    windowMax: windowLengths.length === 0 ? 0 : Math.max(...windowLengths),
  };
}

type DesignReadingRaw = {
  readonly units: number;
  readonly chars: number;
  readonly evidenceHit: number;
  readonly complete: boolean;
  readonly gold: boolean;
};

function evidenceHit(
  lane: UbLane,
  task: LongMemEvalTask | LocomoTask,
  design: UnitDesign,
  packIds: readonly string[],
): { readonly refs: number; readonly hit: number } {
  const turns = new Set<number>();
  for (const index of packIndexes(packIds)) {
    for (const turn of design.turns[index]!) turns.add(turn);
  }
  if (lane === 'longmemeval-s') {
    const memo = task as LongMemEvalTask;
    const sessions = new Set(memo.history.map((message) => message.sessionId));
    const present = new Set([...sessions].filter((session) => memo.evidenceSessionIds.includes(session)));
    const hitSessions = new Set<string>();
    for (const turn of turns) hitSessions.add(memo.history[turn]!.sessionId);
    return { refs: present.size, hit: [...present].filter((session) => hitSessions.has(session)).length };
  }
  const loco = task as LocomoTask;
  const diaIndex = new Map<string, number>();
  for (const [index, message] of loco.history.entries()) diaIndex.set(message.diaId, index);
  const evidenceTurns = new Set<number>();
  for (const id of loco.evidence) {
    const index = diaIndex.get(id);
    if (index !== undefined) evidenceTurns.add(index);
  }
  const hit = [...evidenceTurns].filter((turn) => turns.has(turn)).length;
  return { refs: evidenceTurns.size, hit };
}

/** Replay one task through the three write units at the fixed retrieval budget. */
async function rowOf(task: LongMemEvalTask | LocomoTask, lane: UbLane): Promise<UbRow> {
  const designs: Record<UbDesign, UnitDesign> = {
    turn: unitsOf(task, 'turn'),
    session: unitsOf(task, 'session'),
    window: unitsOf(task, 'window'),
  };
  const raw: Record<UbDesign, DesignReadingRaw> = {} as Record<UbDesign, DesignReadingRaw>;
  let refs = 0;
  for (const design of UB_DESIGNS) {
    const pack = await packOf(task, design);
    const hit = evidenceHit(lane, task, designs[design], pack.packIds);
    refs = hit.refs;
    raw[design] = {
      units: pack.units,
      chars: pack.chars,
      evidenceHit: hit.hit,
      complete: hit.refs > 0 && hit.hit === hit.refs,
      gold: answerInPack(pack.rendered, task.answer),
    };
  }
  let capacity: { readonly sessionChars: number; readonly sessionMax: number; readonly windowChars: number; readonly windowMax: number };
  if (lane === 'longmemeval-s') {
    const memo = task as LongMemEvalTask;
    const present = new Set(memo.history.map((message) => message.sessionId));
    const gold = [...new Set(memo.evidenceSessionIds)].filter((id) => present.has(id));
    capacity = capacityOfLme(gold, designs);
  } else {
    const loco = task as LocomoTask;
    const diaIndex = new Map<string, number>();
    for (const [index, message] of loco.history.entries()) diaIndex.set(message.diaId, index);
    const gold = [...new Set(loco.evidence)]
      .map((id) => diaIndex.get(id))
      .filter((index): index is number => index !== undefined);
    capacity = capacityOfLocomo(gold, designs);
  }
  const stratum =
    lane === 'longmemeval-s'
      ? (task as LongMemEvalTask).questionType
      : (MA_LOCOMO_CATEGORY_NAMES[(task as LocomoTask).category] as string);
  return {
    lane,
    stratum,
    answerable: lane === 'longmemeval-s' || stratum !== 'adversarial',
    budget: UB_MAX_CHARS,
    evidenceRefs: refs,
    turnUnits: raw.turn.units,
    turnChars: raw.turn.chars,
    turnEvidenceHit: raw.turn.evidenceHit,
    turnComplete: raw.turn.complete,
    turnGold: raw.turn.gold,
    sessionUnits: raw.session.units,
    sessionChars: raw.session.chars,
    sessionEvidenceHit: raw.session.evidenceHit,
    sessionComplete: raw.session.complete,
    sessionGold: raw.session.gold,
    windowUnits: raw.window.units,
    windowChars: raw.window.chars,
    windowEvidenceHit: raw.window.evidenceHit,
    windowComplete: raw.window.complete,
    windowGold: raw.window.gold,
    sessionCapChars: capacity.sessionChars,
    sessionCapMax: capacity.sessionMax,
    windowCapChars: capacity.windowChars,
    windowCapMax: capacity.windowMax,
  };
}

/** Derive the paired rows for one lane from its official full fixture. */
export async function deriveUnitBudgetRows(lane: UbLane, fixture: unknown): Promise<UbRow[]> {
  if (!Array.isArray(fixture)) throw new RangeError(`${lane} fixture must be a list of tasks`);
  const tasks: readonly (LongMemEvalTask | LocomoTask)[] =
    lane === 'longmemeval-s' ? longMemEvalTasks(fixture) : locomoTasks(fixture);
  const rows: UbRow[] = [];
  for (const task of tasks) rows.push(await rowOf(task, lane));
  return rows;
}

function requireInt(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer`);
  }
  return value;
}

function requireConfig(value: unknown): UbConfig {
  if (value === null || typeof value !== 'object') throw new RangeError('config must be an object');
  const config = value as Record<string, unknown>;
  if (config['limit'] !== UB_LIMIT) throw new RangeError(`config.limit must be ${String(UB_LIMIT)}`);
  if (config['maxChars'] !== UB_MAX_CHARS) {
    throw new RangeError(`config.maxChars must be ${String(UB_MAX_CHARS)}`);
  }
  if (config['windowChars'] !== UB_WINDOW_CHARS) {
    throw new RangeError(`config.windowChars must be ${String(UB_WINDOW_CHARS)}`);
  }
  if (config['stemming'] !== true || config['time'] !== true) {
    throw new RangeError('config must hold stemming and time at true');
  }
  return config as unknown as UbConfig;
}

function validateSources(sources: unknown): UbSource[] {
  if (!Array.isArray(sources) || sources.length === 0) {
    throw new RangeError('sources must be a non-empty list');
  }
  for (const [index, raw] of sources.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`source ${index} must be an object`);
    const source = raw as Record<string, unknown>;
    if (!(UB_LANES as readonly string[]).includes(String(source['lane']))) {
      throw new RangeError(`source ${index} has unknown lane '${String(source['lane'])}'`);
    }
    for (const field of ['fixture', 'fixtureSha256', 'derivedBy'] as const) {
      if (typeof source[field] !== 'string' || (source[field] as string).length === 0) {
        throw new RangeError(`source ${index}.${field} must be a non-empty string`);
      }
    }
  }
  return sources as UbSource[];
}

function validateRows(rows: unknown): UbRow[] {
  if (!Array.isArray(rows) || rows.length === 0) throw new RangeError('rows must be a non-empty list');
  for (const [index, raw] of rows.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`row ${index} must be an object`);
    const row = raw as Record<string, unknown>;
    if (!(UB_LANES as readonly string[]).includes(String(row['lane']))) {
      throw new RangeError(`row ${index} has unknown lane '${String(row['lane'])}'`);
    }
    const allowed = row['lane'] === 'longmemeval-s' ? MA_LME_STRATA : MA_LOCOMO_STRATA;
    if (!allowed.includes(String(row['stratum']) as never)) {
      throw new RangeError(`row ${index} has unknown stratum '${String(row['stratum'])}'`);
    }
    for (const field of ['answerable', 'turnComplete', 'turnGold', 'sessionComplete', 'sessionGold', 'windowComplete', 'windowGold'] as const) {
      if (typeof row[field] !== 'boolean') throw new RangeError(`row ${index}.${field} must be a boolean`);
    }
    for (const field of [
      'budget',
      'evidenceRefs',
      'turnUnits',
      'turnChars',
      'turnEvidenceHit',
      'sessionUnits',
      'sessionChars',
      'sessionEvidenceHit',
      'windowUnits',
      'windowChars',
      'windowEvidenceHit',
      'sessionCapChars',
      'sessionCapMax',
      'windowCapChars',
      'windowCapMax',
    ] as const) {
      requireInt(row[field], `row ${index}.${field}`);
    }
    if ((row['budget'] as number) === 0) throw new RangeError(`row ${index}.budget must be positive`);
    for (const design of UB_DESIGNS) {
      const hit = row[`${design}EvidenceHit`] as number;
      const refs = row['evidenceRefs'] as number;
      if (hit > refs) throw new RangeError(`row ${index}.${design}EvidenceHit cannot exceed evidenceRefs`);
      const complete = refs > 0 && hit === refs;
      if (row[`${design}Complete`] !== complete) {
        throw new RangeError(`row ${index}.${design}Complete does not match evidenceHit/evidenceRefs`);
      }
    }
  }
  return rows as UbRow[];
}

function requireStrings(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${name} must be a list of strings`);
  }
  return value as string[];
}

export function validateUnitBudgetInput(input: unknown): void {
  if (input === null || typeof input !== 'object') throw new RangeError('input must be an object');
  const value = input as Record<string, unknown>;
  if (value['schema'] !== UNIT_BUDGET_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${UNIT_BUDGET_GATE_SCHEMA}`);
  }
  const source = value['source'] as Record<string, unknown> | undefined;
  if (source === undefined || typeof source['path'] !== 'string' || typeof source['sha256'] !== 'string') {
    throw new RangeError('source must carry path and sha256');
  }
  requireConfig(value['config']);
  validateSources(value['sources']);
  validateRows(value['rows']);
  if (requireStrings(value['reference'], 'reference').length === 0) {
    throw new RangeError('reference must have at least one entry');
  }
  if (requireStrings(value['notes'], 'notes').length === 0) {
    throw new RangeError('notes must have at least one entry');
  }
  assertNoDownstreamDomainWords(JSON.stringify(value), 'input');
}

function summarizeDesign(rows: readonly UbRow[], design: UbDesign): UbDesignReading {
  const units = rows.reduce((sum, row) => sum + (row[`${design}Units`] as number), 0);
  const chars = rows.reduce((sum, row) => sum + (row[`${design}Chars`] as number), 0);
  const hits = rows.reduce((sum, row) => sum + (row[`${design}EvidenceHit`] as number), 0);
  const refs = rows.reduce((sum, row) => sum + row.evidenceRefs, 0);
  const empty = rows.filter((row) => (row[`${design}Chars`] as number) === 0).length;
  const complete = rows.filter((row) => row[`${design}Complete`] as boolean).length;
  const gold = rows.filter((row) => row[`${design}Gold`] as boolean).length;
  return {
    meanUnits: maRound4(units / rows.length),
    meanChars: maRound4(chars / rows.length),
    emptyShare: maRound4(empty / rows.length),
    evidenceHit: hits,
    evidenceRecall: refs === 0 ? null : maRound4(hits / refs),
    complete,
    completeShare: maRound4(complete / rows.length),
    gold,
    goldShare: maRound4(gold / rows.length),
  };
}

function capacityFitShare(rows: readonly UbRow[], design: 'session' | 'window'): number {
  const fit = rows.filter((row) => {
    const chars = design === 'session' ? row.sessionCapChars : row.windowCapChars;
    const max = design === 'session' ? row.sessionCapMax : row.windowCapMax;
    return chars <= row.budget && max <= row.budget;
  }).length;
  return maRound4(fit / rows.length);
}

function summarizeStratum(rows: readonly UbRow[]): UbStratumReading {
  const n = rows.length;
  const sHits = rows.reduce((sum, row) => sum + row.sessionEvidenceHit, 0);
  const wHits = rows.reduce((sum, row) => sum + row.windowEvidenceHit, 0);
  const refs = rows.reduce((sum, row) => sum + row.evidenceRefs, 0);
  return {
    n,
    sessionRecall: refs === 0 ? null : maRound4(sHits / refs),
    windowRecall: refs === 0 ? null : maRound4(wHits / refs),
    sessionCompleteShare: maRound4(rows.filter((row) => row.sessionComplete).length / n),
    windowCompleteShare: maRound4(rows.filter((row) => row.windowComplete).length / n),
  };
}

function laneReading(rows: readonly UbRow[], lane: UbLane, strataIds: readonly string[]): UbLaneReading {
  const laneRows = rows.filter((row) => row.lane === lane);
  if (laneRows.length === 0) throw new RangeError(`lane '${lane}' has no rows`);
  const answerable = laneRows.filter((row) => row.answerable);
  if (answerable.length === 0) throw new RangeError(`lane '${lane}' has no answerable rows`);
  const strata: Record<string, UbStratumReading> = {};
  for (const stratum of strataIds) {
    const stratumRows = laneRows.filter((row) => row.stratum === stratum);
    if (stratumRows.length > 0) strata[stratum] = summarizeStratum(stratumRows);
  }
  const sessionFit = capacityFitShare(answerable, 'session');
  const windowFit = capacityFitShare(answerable, 'window');
  return {
    n: laneRows.length,
    answerable: answerable.length,
    budget: UB_MAX_CHARS,
    evidenceRefs: answerable.reduce((sum, row) => sum + row.evidenceRefs, 0),
    turn: summarizeDesign(answerable, 'turn'),
    session: summarizeDesign(answerable, 'session'),
    window: summarizeDesign(answerable, 'window'),
    sessionCapacityFit: Math.round(sessionFit * answerable.length),
    sessionCapacityFitShare: sessionFit,
    windowCapacityFit: Math.round(windowFit * answerable.length),
    windowCapacityFitShare: windowFit,
    strata,
  };
}

function greater(a: number | null, b: number | null): boolean {
  return a !== null && b !== null && a > b;
}

export function buildMemoryUnitBudgetGate(input: UbInput): MemoryUnitBudgetRecord {
  validateUnitBudgetInput(input);
  if (!UB_LANES.every((lane) => input.sources.some((source) => source.lane === lane))) {
    throw new RangeError('sources must include every lane');
  }
  const lanes = {
    'longmemeval-s': laneReading(input.rows, 'longmemeval-s', MA_LME_STRATA),
    locomo10: laneReading(input.rows, 'locomo10', MA_LOCOMO_STRATA),
  };
  const lme = lanes['longmemeval-s'];
  const locomo = lanes.locomo10;
  const locomoStrata = Object.values(locomo.strata).filter((stratum) => stratum.n > 0);
  const checks = {
    windowRecallBeatsSessionOnLongMemEval: greater(lme.window.evidenceRecall, lme.session.evidenceRecall),
    windowCompleteBeatsSessionOnLongMemEval: greater(lme.window.completeShare, lme.session.completeShare),
    windowGoldBeatsSessionOnLongMemEval: greater(lme.window.goldShare, lme.session.goldShare),
    windowRecallNearTurnOnLongMemEval:
      lme.window.evidenceRecall !== null &&
      lme.turn.evidenceRecall !== null &&
      lme.window.evidenceRecall >= maRound4(lme.turn.evidenceRecall - 0.02),
    windowGoldBeatsTurnOnLongMemEval: greater(lme.window.goldShare, lme.turn.goldShare),
    locomoWindowRecallBeatsSession: greater(locomo.window.evidenceRecall, locomo.session.evidenceRecall),
    locomoWindowRecallBeatsTurn: greater(locomo.window.evidenceRecall, locomo.turn.evidenceRecall),
    locomoWindowCompleteBeatsSession: greater(locomo.window.completeShare, locomo.session.completeShare),
    locomoWindowCompleteBeatsTurn: greater(locomo.window.completeShare, locomo.turn.completeShare),
    locomoWindowGoldBeatsSession: greater(locomo.window.goldShare, locomo.session.goldShare),
    locomoWindowGoldBeatsTurn: greater(locomo.window.goldShare, locomo.turn.goldShare),
    windowCapacityFitsEveryLongMemEval: lme.windowCapacityFit === lme.answerable,
    sessionCapacityFailsMostLongMemEval: lme.sessionCapacityFitShare < 0.3,
    everyWindowPackRespectsBudget: input.rows.every((row) => row.windowChars <= row.budget),
    windowPacksAreNeverEmpty: lme.window.emptyShare === 0 && locomo.window.emptyShare === 0,
    windowFillsLongMemEvalBudget: lme.window.meanChars > lme.session.meanChars,
    windowPacksMoreUnitsThanSession:
      lme.window.meanUnits > lme.session.meanUnits && locomo.window.meanUnits > locomo.session.meanUnits,
    budgetHeldConstantAcrossRows: input.rows.every((row) => row.budget === UB_MAX_CHARS),
    windowRaisesCompleteOnEveryLocomoStratum: locomoStrata.every(
      (stratum) => stratum.windowCompleteShare > stratum.sessionCompleteShare,
    ),
  };
  const verdicts: UbVerdict = {
    ...checks,
    replicationVerified: Object.values(checks).every((value) => value === true),
  };
  return {
    schema: UNIT_BUDGET_GATE_SCHEMA,
    metric: input.metric ?? UNIT_BUDGET_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: requireConfig(input.config),
    sources: input.sources,
    lanes,
    verdicts,
    dimensions: [
      {
        name: 'write-units',
        status: 'measured',
        reason: 'turn, session and 1,600-character window units rebuilt from the official fixtures and ingested through the lexical cortex store',
      },
      {
        name: 'fixed-budget',
        status: 'measured',
        reason: 'every design retrieves top 16 hits under a 16,000-character pack budget with stemming and relative-time normalisation held constant',
      },
      {
        name: 'evidence-coverage',
        status: 'measured',
        reason: 'annotated gold sessions (LongMemEval) or turns (LoCoMo) represented in the pack, complete share and gold-string share paired per task',
      },
      {
        name: 'capacity-ceiling',
        status: 'measured',
        reason: 'cheapest gold-unit selection summed against the budget: whether a design can be complete for any ranking',
      },
      {
        name: 'on-policy',
        status: 'not-comparable',
        reason: 'the window unit changes the rendered prompt and the embedding workload; its accuracy effect needs a paired dispatch',
      },
    ],
    reference: input.reference,
    notes: input.notes,
    limitations: [
      'The lexical replay uses the in-memory cortex store and no embedder: it measures the write unit at a fixed lexical retrieval budget, not the R384 hybrid arm\'s semantic ranking.',
      'LongMemEval annotates evidence sessions, not turns; a pack that holds any window of an evidence session counts as representing it, which can over-credit a window that does not carry the answering sentence. LoCoMo annotates exact evidence turns, so its recall is a strict turn-level reading.',
      'The capacity columns choose the cheapest gold unit per evidence session (or the fixed window of each evidence turn): they are a budget ceiling, not the ranking\'s outcome.',
      'The window unit is a candidate treatment and has no paid accuracy record; the current lane defaults still name the measured arms and are not changed by this gate.',
      'No model, embedding or network call is made; rows recompute from the official full fixtures and the record refuses drift.',
    ],
  };
}

export function checkMemoryUnitBudgetGate(record: MemoryUnitBudgetRecord, input: UbInput): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryUnitBudgetGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-unit-budget: the record does not recompute from its inputs');
  }
}

function designLine(name: string, reading: UbDesignReading): string {
  return `  ${name}: meanUnits=${String(reading.meanUnits)} meanChars=${String(reading.meanChars)} empty=${String(
    reading.emptyShare,
  )} evidenceHit=${String(reading.evidenceHit)} recall=${String(reading.evidenceRecall)} complete=${String(
    reading.complete,
  )} (${String(reading.completeShare)}) gold=${String(reading.gold)} (${String(reading.goldShare)})`;
}

export function memoryUnitBudgetGateLines(record: MemoryUnitBudgetRecord): string[] {
  const lines: string[] = [`metric: ${record.metric}`];
  for (const lane of UB_LANES) {
    const reading = record.lanes[lane];
    lines.push(
      `lane ${lane}: n=${String(reading.n)} answerable=${String(reading.answerable)} budget=${String(
        reading.budget,
      )} evidenceRefs=${String(reading.evidenceRefs)} sessionCapacityFit=${String(
        reading.sessionCapacityFit,
      )} (${String(reading.sessionCapacityFitShare)}) windowCapacityFit=${String(
        reading.windowCapacityFit,
      )} (${String(reading.windowCapacityFitShare)})`,
    );
    lines.push(designLine('turn', reading.turn));
    lines.push(designLine('session', reading.session));
    lines.push(designLine('window', reading.window));
    for (const stratum of Object.keys(reading.strata)) {
      const s = reading.strata[stratum] as UbStratumReading;
      lines.push(
        `  ${stratum}: n=${String(s.n)} sessionRecall=${String(s.sessionRecall)} windowRecall=${String(
          s.windowRecall,
        )} sessionCompleteShare=${String(s.sessionCompleteShare)} windowCompleteShare=${String(
          s.windowCompleteShare,
        )}`,
      );
    }
  }
  const verdicts = record.verdicts;
  lines.push(
    `verdicts: ${Object.keys(verdicts)
      .filter((key) => key !== 'replicationVerified')
      .map((key) => `${key}=${String(verdicts[key as keyof UbVerdict])}`)
      .join(' ')}`,
  );
  lines.push(`replicationVerified: ${String(verdicts.replicationVerified)}`);
  return lines;
}
