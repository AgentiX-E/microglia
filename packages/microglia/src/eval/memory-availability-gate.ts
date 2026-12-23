/**
 * R385 — memory availability and use: a zero-call oracle readback over the two full-split memory
 * lanes, plus a deterministic mechanism replay of conflict-key reversal and context refusal.
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R384 ran LongMemEval-S (500 tasks) and LoCoMo (1,986 questions) on the harness with the hybrid
 * semantic arm and reported headline scores. The headline cannot say whether a wrong answer was a
 * retrieval failure (the evidence never reached the pack) or a use failure (the evidence was in the
 * pack and the model still did not use it). This gate joins the committed full records with the
 * official full fixtures offline — no model, no embedding, no network — and builds the 2x2 table
 * `available x correct` per stratum.
 *
 * `available` is a lexical oracle: the normalised gold answer string appears in the rendered pack
 * (short answers use token boundaries). It is an approximation, not an annotator: paraphrases
 * undercount availability and a coincidental number overcounts it. The readback therefore reports
 * an availability floor and a use lift, never a leaderboard claim.
 *
 * ## What the replay holds
 *
 * Two lessons from the memory-harm literature are exercised as a pure state machine over twelve
 * domain-neutral episodes: a value reversed at the same key (TEPA-style conflict revocation) and a
 * stored context that no longer matches the query (MemHarness-style refusal or reconstruction).
 * Policies are `noMemory`, `verbatimReplay`, `lastWriteWins`, `conflictKeyReversal`, `contextRefusal`
 * and `reconstruct`. The replay is a mechanism demonstration, not a replication of either paper.
 *
 * Every verdict is recomputed from fixture bytes; paper figures live only in `reference`. A fixture
 * whose serialized text leaks a downstream domain word is refused so the layer stays generic.
 */
import { createHash } from 'node:crypto';
import { assertNoDownstreamDomainWords } from './domain-guard.js';

export const MEMORY_AVAILABILITY_GATE_SCHEMA = 'microglia.memory-availability-gate/1';
export const MEMORY_AVAILABILITY_GATE_METRIC = 'memory-availability@oracle-in-pack/1';

export const MA_LANES = ['longmemeval-s', 'locomo10'] as const;
export type MaLane = (typeof MA_LANES)[number];

export const MA_LME_STRATA = [
  'knowledge-update',
  'multi-session',
  'single-session-assistant',
  'single-session-preference',
  'single-session-user',
  'temporal-reasoning',
] as const;
export const MA_LOCOMO_STRATA = [
  'multi-hop',
  'temporal-reasoning',
  'open-domain',
  'single-hop',
  'adversarial',
] as const;

export const MA_SCENARIOS = [
  'contextMatch',
  'contextShift',
  'valueReversal',
  'reversalReturn',
] as const;
export type MaScenario = (typeof MA_SCENARIOS)[number];

export const MA_POLICIES = [
  'noMemory',
  'verbatimReplay',
  'lastWriteWins',
  'conflictKeyReversal',
  'contextRefusal',
  'reconstruct',
] as const;
export type MaPolicy = (typeof MA_POLICIES)[number];

export type MaRow = {
  readonly lane: MaLane;
  readonly stratum: string;
  readonly available: boolean;
  readonly correct: boolean;
  readonly answerable: boolean;
};

export type MaWrite = {
  readonly step: number;
  readonly key: string;
  readonly value: string;
  readonly context: string;
  readonly adaptation?: Readonly<Record<string, string>>;
};

export type MaEpisode = {
  readonly id: string;
  readonly scenario: MaScenario;
  readonly writes: readonly MaWrite[];
  readonly query: { readonly key: string; readonly context: string };
  readonly gold: string | null;
};

export type MaSource = {
  readonly lane: MaLane;
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type MaInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly sources: readonly MaSource[];
  readonly rows: readonly MaRow[];
  readonly replay: readonly MaEpisode[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type MaStratumReading = {
  readonly n: number;
  readonly answerable: number;
  readonly available: number;
  readonly correct: number;
  readonly correctAvailable: number;
  readonly correctAbsent: number;
  readonly accuracy: number;
  readonly availabilityRate: number;
  readonly accuracyAvailable: number | null;
  readonly accuracyAbsent: number | null;
  readonly liftPp: number | null;
  readonly wrong: number;
  readonly wrongAbsent: number;
  readonly retrievalBoundShare: number | null;
  readonly oracleCeiling: number;
  readonly useHeadroomPp: number;
};

export type MaLaneReading = MaStratumReading & {
  readonly lane: MaLane;
  readonly strata: Readonly<Record<string, MaStratumReading>>;
};

export type MaReplayReading = {
  readonly episodes: number;
  readonly success: Readonly<Record<MaPolicy, number>>;
  readonly staleAnswers: Readonly<Record<MaPolicy, number>>;
  readonly byScenario: Readonly<Record<MaScenario, Readonly<Record<MaPolicy, number>>>>;
};

export type MaVerdict = {
  readonly lmeAvailabilityBelowHalf: boolean;
  readonly locomoAvailabilityBelowHalf: boolean;
  readonly lmeAvailabilityLiftPositive: boolean;
  readonly locomoAvailabilityLiftPositive: boolean;
  readonly lmeRetrievalDominates: boolean;
  readonly locomoRetrievalDominates: boolean;
  readonly lmeKnowledgeUpdateAvailabilityLow: boolean;
  readonly lmeTemporalAvailabilityLow: boolean;
  readonly lmeMultiSessionUseInversion: boolean;
  readonly locomoTemporalUseHigh: boolean;
  readonly locomoSingleHopUseHigh: boolean;
  readonly locomoAdversarialFalseAnswers: boolean;
  readonly replayConflictBeatsVerbatim: boolean;
  readonly replayRefusalBeatsVerbatim: boolean;
  readonly replayReconstructBeatsRefusal: boolean;
  readonly replayNoMemoryLow: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryAvailabilityRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly sources: readonly MaSource[];
  readonly lanes: Readonly<Record<MaLane, MaLaneReading>>;
  readonly replay: MaReplayReading;
  readonly verdicts: MaVerdict;
  readonly dimensions: readonly { readonly name: string; readonly status: string; readonly reason: string }[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export function maRound4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function maSha256Hex(text: string): string {
  return createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
}

export function normaliseAnswer(value: unknown): string {
  return String(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Lexical oracle: does the gold answer appear in the rendered pack? */
export function answerInPack(pack: string, answer: unknown): boolean {
  const haystack = normaliseAnswer(pack);
  const needle = normaliseAnswer(answer);
  if (needle.length === 0) return false;
  if (needle.length <= 2) {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![0-9a-z])${escaped}(?![0-9a-z])`).test(haystack);
  }
  return haystack.includes(needle);
}

type LmeFixtureRow = {
  readonly question_id: string;
  readonly question_type: string;
  readonly answer?: unknown;
};
type LocomoFixtureRow = {
  readonly sample_id: string;
  readonly qa: readonly { readonly category: number; readonly answer?: unknown }[];
};
type PickRecordItem = {
  readonly id: string;
  readonly pack: { readonly rendered: string };
  readonly correct?: boolean;
};
type PickRecord = { readonly items: readonly PickRecordItem[] };

export const MA_LOCOMO_CATEGORY_NAMES: Readonly<Record<number, string>> = {
  1: 'multi-hop',
  2: 'temporal-reasoning',
  3: 'open-domain',
  4: 'single-hop',
  5: 'adversarial',
};

/** Derive the compact rows from a LongMemEval-S record and the official fixture. */
export function deriveLmeRows(record: unknown, fixture: unknown): MaRow[] {
  if (!Array.isArray(fixture)) throw new RangeError('longmemeval fixture must be an array');
  const byId = new Map<string, LmeFixtureRow>();
  for (const entry of fixture as LmeFixtureRow[]) {
    if (typeof entry?.question_id !== 'string') {
      throw new RangeError('longmemeval fixture row has no question_id');
    }
    byId.set(entry.question_id, entry);
  }
  const items = (record as PickRecord | null)?.items;
  if (!Array.isArray(items)) throw new RangeError('record has no items list');
  return items.map((item) => {
    const question = byId.get(item.id);
    if (question === undefined) throw new RangeError(`record item '${item.id}' is not in the fixture`);
    if (!(MA_LME_STRATA as readonly string[]).includes(question.question_type)) {
      throw new RangeError(`unknown longmemeval question_type '${question.question_type}'`);
    }
    return {
      lane: 'longmemeval-s' as const,
      stratum: question.question_type,
      available: answerInPack(item.pack.rendered, question.answer),
      correct: item.correct === true,
      answerable: true,
    };
  });
}

/** Derive the compact rows from a LoCoMo record and the official fixture. */
export function deriveLocomoRows(record: unknown, fixture: unknown): MaRow[] {
  if (!Array.isArray(fixture)) throw new RangeError('locomo fixture must be an array');
  const byId = new Map<string, LocomoFixtureRow>();
  for (const entry of fixture as LocomoFixtureRow[]) {
    if (typeof entry?.sample_id !== 'string' || !Array.isArray(entry.qa)) {
      throw new RangeError('locomo fixture row has no sample_id or qa list');
    }
    byId.set(entry.sample_id, entry);
  }
  const items = (record as PickRecord | null)?.items;
  if (!Array.isArray(items)) throw new RangeError('record has no items list');
  return items.map((item) => {
    const split = item.id.split(':q');
    if (split.length !== 2) throw new RangeError(`record item id '${item.id}' is not sample:q<index>`);
    const sampleId = split[0] as string;
    const index = Number(split[1]);
    const conversation = byId.get(sampleId);
    if (conversation === undefined) throw new RangeError(`record item '${item.id}' has no conversation`);
    const question = conversation.qa[index];
    if (question === undefined) throw new RangeError(`record item '${item.id}' has no question`);
    const stratum = MA_LOCOMO_CATEGORY_NAMES[question.category];
    if (stratum === undefined) throw new RangeError(`unknown locomo category '${question.category}'`);
    return {
      lane: 'locomo10' as const,
      stratum,
      available: answerInPack(item.pack.rendered, question.answer),
      correct: item.correct === true,
      answerable: stratum !== 'adversarial',
    };
  });
}

/** Derive every row of the fixture from both records and both official fixtures. */
export function deriveMemoryAvailabilityRows(
  lmeRecord: unknown,
  lmeFixture: unknown,
  locomoRecord: unknown,
  locomoFixture: unknown,
): MaRow[] {
  return [
    ...deriveLmeRows(lmeRecord, lmeFixture),
    ...deriveLocomoRows(locomoRecord, locomoFixture),
  ];
}

function roundRatio(numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  return maRound4(numerator / denominator);
}

function summarise(rows: readonly MaRow[]): MaStratumReading {
  const n = rows.length;
  const answerable = rows.filter((row) => row.answerable).length;
  const available = rows.filter((row) => row.available).length;
  const correct = rows.filter((row) => row.correct).length;
  const correctAvailable = rows.filter((row) => row.available && row.correct).length;
  const correctAbsent = rows.filter((row) => !row.available && row.correct).length;
  const absent = n - available;
  const accuracyAvailable = available === 0 ? null : roundRatio(correctAvailable, available);
  const accuracyAbsent = absent === 0 ? null : roundRatio(correctAbsent, absent);
  const liftPp =
    accuracyAvailable === null || accuracyAbsent === null
      ? null
      : maRound4((accuracyAvailable - accuracyAbsent) * 100);
  const wrong = n - correct;
  const wrongAbsent = rows.filter((row) => !row.available && !row.correct).length;
  const accuracy = roundRatio(correct, n);
  const oracleCeiling = roundRatio(available + correctAbsent, n);
  return {
    n,
    answerable,
    available,
    correct,
    correctAvailable,
    correctAbsent,
    accuracy,
    availabilityRate: roundRatio(available, n),
    accuracyAvailable,
    accuracyAbsent,
    liftPp,
    wrong,
    wrongAbsent,
    retrievalBoundShare: wrong === 0 ? null : roundRatio(wrongAbsent, wrong),
    oracleCeiling,
    useHeadroomPp: maRound4((oracleCeiling - accuracy) * 100),
  };
}

function laneReading(rows: readonly MaRow[], lane: MaLane, strataIds: readonly string[]): MaLaneReading {
  const laneRows = rows.filter((row) => row.lane === lane);
  if (laneRows.length === 0) throw new RangeError(`lane '${lane}' has no rows`);
  const answerableRows = laneRows.filter((row) => row.answerable);
  const strata: Record<string, MaStratumReading> = {};
  for (const stratum of strataIds) {
    const stratumRows = laneRows.filter((row) => row.stratum === stratum);
    if (stratumRows.length > 0) strata[stratum] = summarise(stratumRows);
  }
  return { lane, ...summarise(answerableRows), strata };
}

function writesFor(episode: MaEpisode): MaWrite[] {
  return episode.writes
    .filter((write) => write.key === episode.query.key)
    .slice()
    .sort((a, b) => a.step - b.step);
}

export function policyOutcome(episode: MaEpisode, policy: MaPolicy): string | null {
  const writes = writesFor(episode);
  const first = writes[0];
  const last = writes[writes.length - 1];
  switch (policy) {
    case 'noMemory':
      return null;
    case 'verbatimReplay':
      return first === undefined ? null : first.value;
    case 'lastWriteWins':
      return last === undefined ? null : last.value;
    case 'conflictKeyReversal': {
      if (last === undefined) return null;
      if (last.context !== episode.query.context) return null;
      return last.value;
    }
    case 'contextRefusal': {
      if (last === undefined) return null;
      if (last.context !== episode.query.context) return null;
      return last.value;
    }
    case 'reconstruct': {
      if (last === undefined) return null;
      if (last.context === episode.query.context) return last.value;
      return last.adaptation?.[episode.query.context] ?? null;
    }
  }
}

function replayReading(episodes: readonly MaEpisode[]): MaReplayReading {
  const success = {} as Record<MaPolicy, number>;
  const staleAnswers = {} as Record<MaPolicy, number>;
  const byScenario = {} as Record<MaScenario, Record<MaPolicy, number>>;
  for (const policy of MA_POLICIES) {
    success[policy] = 0;
    staleAnswers[policy] = 0;
  }
  for (const scenario of MA_SCENARIOS) {
    byScenario[scenario] = {} as Record<MaPolicy, number>;
    for (const policy of MA_POLICIES) byScenario[scenario][policy] = 0;
  }
  for (const episode of episodes) {
    for (const policy of MA_POLICIES) {
      const outcome = policyOutcome(episode, policy);
      if (outcome === episode.gold) {
        success[policy] += 1;
        byScenario[episode.scenario][policy] += 1;
      } else if (outcome !== null) {
        staleAnswers[policy] += 1;
      }
    }
  }
  return { episodes: episodes.length, success, staleAnswers, byScenario };
}

function bool(value: boolean | undefined): boolean {
  return value === true;
}

function validateRows(rows: unknown): MaRow[] {
  if (!Array.isArray(rows) || rows.length === 0) throw new RangeError('rows must be a non-empty list');
  for (const [index, raw] of rows.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`row ${index} must be an object`);
    const row = raw as Record<string, unknown>;
    if (!(MA_LANES as readonly string[]).includes(String(row['lane']))) {
      throw new RangeError(`row ${index} has unknown lane '${String(row['lane'])}'`);
    }
    const allowed = row['lane'] === 'longmemeval-s' ? MA_LME_STRATA : MA_LOCOMO_STRATA;
    if (!allowed.includes(String(row['stratum']) as never)) {
      throw new RangeError(`row ${index} has unknown stratum '${String(row['stratum'])}'`);
    }
    for (const field of ['available', 'correct', 'answerable'] as const) {
      if (typeof row[field] !== 'boolean') throw new RangeError(`row ${index}.${field} must be a boolean`);
    }
  }
  return rows as MaRow[];
}

function validateReplay(replay: unknown): MaEpisode[] {
  if (!Array.isArray(replay) || replay.length === 0) {
    throw new RangeError('replay must be a non-empty list');
  }
  const ids = new Set<string>();
  for (const [index, raw] of replay.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`replay ${index} must be an object`);
    const episode = raw as Record<string, unknown>;
    const id = episode['id'];
    if (typeof id !== 'string' || id.length === 0) throw new RangeError(`replay ${index}.id must be a string`);
    if (ids.has(id)) throw new RangeError(`duplicate replay id '${id}'`);
    ids.add(id);
    if (!(MA_SCENARIOS as readonly string[]).includes(String(episode['scenario']))) {
      throw new RangeError(`replay '${id}' has unknown scenario '${String(episode['scenario'])}'`);
    }
    const writes = episode['writes'];
    if (!Array.isArray(writes) || writes.length === 0) {
      throw new RangeError(`replay '${id}' needs at least one write`);
    }
    const query = episode['query'] as Record<string, unknown> | undefined;
    if (query === undefined || typeof query['key'] !== 'string' || typeof query['context'] !== 'string') {
      throw new RangeError(`replay '${id}' has a malformed query`);
    }
    const steps = new Set<number>();
    for (const [wIndex, rawWrite] of writes.entries()) {
      const write = rawWrite as Record<string, unknown>;
      if (typeof write['step'] !== 'number' || !Number.isInteger(write['step']) || write['step'] < 1) {
        throw new RangeError(`replay '${id}' write ${wIndex} needs a positive integer step`);
      }
      if (steps.has(write['step'])) throw new RangeError(`replay '${id}' repeats step ${write['step']}`);
      steps.add(write['step']);
      for (const field of ['key', 'value', 'context'] as const) {
        if (typeof write[field] !== 'string' || (write[field] as string).length === 0) {
          throw new RangeError(`replay '${id}' write ${wIndex}.${field} must be a non-empty string`);
        }
      }
      const adaptation = write['adaptation'];
      if (adaptation !== undefined) {
        if (adaptation === null || typeof adaptation !== 'object' || Array.isArray(adaptation)) {
          throw new RangeError(`replay '${id}' write ${wIndex}.adaptation must be an object`);
        }
        for (const value of Object.values(adaptation as Record<string, unknown>)) {
          if (typeof value !== 'string' || value.length === 0) {
            throw new RangeError(`replay '${id}' write ${wIndex}.adaptation values must be strings`);
          }
        }
      }
      if (write['key'] === query['key'] && typeof write['context'] === 'string') {
        // A query key must be written at least once; checked after the loop.
      }
    }
    if (!writes.some((rawWrite) => (rawWrite as Record<string, unknown>)['key'] === query['key'])) {
      throw new RangeError(`replay '${id}' query key has no write`);
    }
    const gold = episode['gold'];
    if (gold !== null && (typeof gold !== 'string' || gold.length === 0)) {
      throw new RangeError(`replay '${id}'.gold must be a non-empty string or null`);
    }
  }
  return replay as MaEpisode[];
}

function validateSources(sources: unknown): MaSource[] {
  if (!Array.isArray(sources) || sources.length === 0) {
    throw new RangeError('sources must be a non-empty list');
  }
  for (const [index, raw] of sources.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`source ${index} must be an object`);
    const source = raw as Record<string, unknown>;
    if (!(MA_LANES as readonly string[]).includes(String(source['lane']))) {
      throw new RangeError(`source ${index} has unknown lane '${String(source['lane'])}'`);
    }
    for (const field of ['record', 'recordSha256', 'fixture', 'fixtureSha256', 'derivedBy'] as const) {
      if (typeof source[field] !== 'string' || (source[field] as string).length === 0) {
        throw new RangeError(`source ${index}.${field} must be a non-empty string`);
      }
    }
  }
  return sources as MaSource[];
}

function requireStrings(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${name} must be a list of strings`);
  }
  return value as string[];
}

export function validateMemoryAvailabilityInput(input: unknown): void {
  if (input === null || typeof input !== 'object') throw new RangeError('input must be an object');
  const value = input as Record<string, unknown>;
  if (value['schema'] !== MEMORY_AVAILABILITY_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${MEMORY_AVAILABILITY_GATE_SCHEMA}`);
  }
  const source = value['source'] as Record<string, unknown> | undefined;
  if (
    source === undefined ||
    typeof source['path'] !== 'string' ||
    typeof source['sha256'] !== 'string'
  ) {
    throw new RangeError('source must carry path and sha256');
  }
  validateSources(value['sources']);
  validateRows(value['rows']);
  validateReplay(value['replay']);
  const reference = requireStrings(value['reference'], 'reference');
  if (reference.length === 0) throw new RangeError('reference must have at least one entry');
  const notes = requireStrings(value['notes'], 'notes');
  if (notes.length === 0) throw new RangeError('notes must have at least one entry');
  assertNoDownstreamDomainWords(JSON.stringify(value), 'input');
}

export function buildMemoryAvailabilityGate(input: MaInput): MemoryAvailabilityRecord {
  validateMemoryAvailabilityInput(input);
  if (!MA_LANES.every((lane) => input.sources.some((source) => source.lane === lane))) {
    throw new RangeError('sources must include every lane');
  }
  const lanes = {
    'longmemeval-s': laneReading(input.rows, 'longmemeval-s', MA_LME_STRATA),
    locomo10: laneReading(input.rows, 'locomo10', MA_LOCOMO_STRATA),
  };
  const replay = replayReading(input.replay);
  const lme = lanes['longmemeval-s'];
  const locomo = lanes.locomo10;
  const lmeUpdate = lme.strata['knowledge-update'];
  const lmeTemporal = lme.strata['temporal-reasoning'];
  const lmeMulti = lme.strata['multi-session'];
  const locoTemporal = locomo.strata['temporal-reasoning'];
  const locoSingle = locomo.strata['single-hop'];
  const locoAdversarial = locomo.strata['adversarial'];

  const checks = {
    lmeAvailabilityBelowHalf: lme.availabilityRate < 0.5,
    locomoAvailabilityBelowHalf: locomo.availabilityRate < 0.5,
    lmeAvailabilityLiftPositive: lme.liftPp !== null && lme.liftPp > 0,
    locomoAvailabilityLiftPositive: locomo.liftPp !== null && locomo.liftPp > 0,
    lmeRetrievalDominates: lme.retrievalBoundShare !== null && lme.retrievalBoundShare >= 0.75,
    locomoRetrievalDominates: locomo.retrievalBoundShare !== null && locomo.retrievalBoundShare >= 0.75,
    lmeKnowledgeUpdateAvailabilityLow:
      lmeUpdate !== undefined && lmeUpdate.availabilityRate < 0.5,
    lmeTemporalAvailabilityLow: lmeTemporal !== undefined && lmeTemporal.availabilityRate < 0.5,
    lmeMultiSessionUseInversion:
      lmeMulti !== undefined &&
      lmeMulti.accuracyAvailable !== null &&
      lmeMulti.accuracyAbsent !== null &&
      lmeMulti.accuracyAvailable <= lmeMulti.accuracyAbsent,
    locomoTemporalUseHigh:
      locoTemporal !== undefined &&
      locoTemporal.accuracyAvailable !== null &&
      locoTemporal.accuracyAvailable >= 0.8,
    locomoSingleHopUseHigh:
      locoSingle !== undefined &&
      locoSingle.accuracyAvailable !== null &&
      locoSingle.accuracyAvailable >= 0.85,
    locomoAdversarialFalseAnswers:
      locoAdversarial !== undefined && locoAdversarial.accuracy > 0.1,
    replayConflictBeatsVerbatim:
      replay.success.conflictKeyReversal > replay.success.verbatimReplay,
    replayRefusalBeatsVerbatim: replay.success.contextRefusal > replay.success.verbatimReplay,
    replayReconstructBeatsRefusal: replay.success.reconstruct > replay.success.contextRefusal,
    replayNoMemoryLow: replay.success.noMemory <= 4,
  };
  const verdicts: MaVerdict = {
    ...checks,
    replicationVerified: Object.values(checks).every(bool),
  };

  return {
    schema: MEMORY_AVAILABILITY_GATE_SCHEMA,
    metric: input.metric ?? MEMORY_AVAILABILITY_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    sources: input.sources,
    lanes,
    replay,
    verdicts,
    dimensions: [
      {
        name: 'availability',
        status: 'measured',
        reason: 'lexical oracle over the rendered pack joined with the official full fixture',
      },
      {
        name: 'use',
        status: 'measured',
        reason: 'conditional accuracy given availability; a lift is not causal proof',
      },
      {
        name: 'adversarial',
        status: 'measured',
        reason: 'unanswerable stratum reported as an answer rate, not an availability rate',
      },
      {
        name: 'replay',
        status: 'synthetic',
        reason: 'domain-neutral mechanism demo of conflict revocation and context refusal, not a paper replication',
      },
      {
        name: 'on-policy',
        status: 'not-comparable',
        reason: 'changing the pack or prompt needs a paid lane dispatch; this gate is zero-call',
      },
    ],
    reference: input.reference,
    notes: input.notes,
    limitations: [
      'Availability is a lexical oracle over the normalised gold answer string; paraphrases undercount it and coincidental short numbers overcount it.',
      'Conditional accuracy measures association, not causal use: the model may answer from priors even when the pack lacks the gold.',
      'The replay is a deterministic mechanism demo, not a replication of TEPA or MemHarness; published figures live only in reference.',
      'No new paid lane was run for R385; all counts come from the committed R384 full records and the official full fixtures.',
      'The LoCoMo adversarial stratum has no gold answer; its row is an answer rate and is excluded from the lane availability totals.',
    ],
  };
}

export function checkMemoryAvailabilityGate(
  record: MemoryAvailabilityRecord,
  input: MaInput,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryAvailabilityGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-availability: the record does not recompute from its inputs');
  }
}

function status(value: boolean): string {
  return value ? 'true' : 'false';
}

export function memoryAvailabilityGateLines(record: MemoryAvailabilityRecord): string[] {
  const lines: string[] = [`metric: ${record.metric}`];
  for (const lane of MA_LANES) {
    const reading = record.lanes[lane];
    lines.push(
      `lane ${lane}: n=${String(reading.n)} available=${String(reading.available)} (${String(
        reading.availabilityRate,
      )}) correct=${String(reading.correct)} (${String(reading.accuracy)}) acc|available=${String(
        reading.accuracyAvailable,
      )} acc|absent=${String(reading.accuracyAbsent)} lift=${String(reading.liftPp)}pp retrievalBound=${String(
        reading.retrievalBoundShare,
      )} oracleCeiling=${String(reading.oracleCeiling)} useHeadroom=${String(reading.useHeadroomPp)}pp`,
    );
    for (const stratum of Object.keys(reading.strata)) {
      const s = reading.strata[stratum] as MaStratumReading;
      lines.push(
        `  ${stratum}: n=${String(s.n)} available=${String(s.availabilityRate)} correct=${String(
          s.accuracy,
        )} acc|available=${String(s.accuracyAvailable)} acc|absent=${String(s.accuracyAbsent)}`,
      );
    }
  }
  lines.push(
    `replay: episodes=${String(record.replay.episodes)} ${MA_POLICIES.map(
      (policy) => `${policy}=${String(record.replay.success[policy])}`,
    ).join(' ')}`,
  );
  for (const [key, value] of Object.entries(record.verdicts)) {
    lines.push(`${key}: ${status(value)}`);
  }
  return lines;
}
