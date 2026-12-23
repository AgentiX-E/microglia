/**
 * R393 — memory time polarity: does a store answer the pole the question asks about?
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R385 proved that on the LongMemEval knowledge-update stratum the hybrid arm answers 0.3077
 * against the window arm's 0.8590, but "knowledge update" merges two different queries: one asks
 * what is true now after a revision, the other asks what was true earlier ("initially",
 * "previous", "before", "used to"). A read policy that resolves a keyed fact to its most recent
 * value — last-write-wins, or the conflict-key reversal a write-time overwrite store applies — is
 * right for the first pole and wrong for the second. A policy that replays the oldest value is
 * right for the second and wrong for the first.
 *
 * The benchmark contains temporal twin questions: the same subject asked at both poles with two
 * different gold values. This gate joins the committed full-split records R391 (window arm) and
 * R384 (hybrid arm) with the official LongMemEval-S fixture and reads two things offline, with
 * no model, embedding or network call:
 *
 *   1. per-polarity accuracy on the 78 knowledge-update tasks, and whether a wrong answer on a
 *      twin question reproduces the opposite pole's gold (a polarity reversal);
 *   2. a deterministic mechanism replay over the discovered twin subjects: four read policies
 *      (`noMemory`, `verbatimReplay`, `conflictKeyReversal`, `polarityAware`) are scored against
 *      the real gold values. The replay is a mechanism demonstration, not a replication of TEPA,
 *      MemHarness or CoMMA; paper figures stay out of the verdicts.
 *
 * The gold-in-pack flag is the same lexical oracle R385 used: a normalised match is a floor on
 * availability, never an annotator. Every verdict is recomputed from fixture bytes.
 */
import { createHash } from 'node:crypto';

export const TP_GATE_SCHEMA = 'microglia.memory-time-polarity-gate/1';
export const TP_GATE_METRIC = 'memory-time-polarity@knowledge-update/1';

export const TP_POLARITIES = ['past', 'current'] as const;
export type TpPolarity = (typeof TP_POLARITIES)[number];

export const TP_ARMS = ['window', 'hybrid'] as const;
export type TpArm = (typeof TP_ARMS)[number];

export const TP_POLICIES = ['noMemory', 'verbatimReplay', 'conflictKeyReversal', 'polarityAware'] as const;
export type TpPolicy = (typeof TP_POLICIES)[number];

export type TpConfig = {
  readonly stratum: 'knowledge-update';
  readonly twinSimilarity: number;
};

export const TP_CONFIG: TpConfig = { stratum: 'knowledge-update', twinSimilarity: 0.8 };

const PAST_MARKERS = /\b(initial(?:ly)?|previous(?:ly)?|before|used to|when i (?:just )?started|earlier|originally)\b/i;
const FRAME_MARKERS =
  /\b(?:initial(?:ly)?|previous(?:ly)?|currently|current|before|used to|when i (?:just )?started|earlier|originally|in the past|now)\b/gi;
const STOPWORDS = new Set([
  'a', 'an', 'the', 'my', 'your', 'our', 'his', 'her', 'their', 'its', 'you', 'i', 'me', 'we',
]);
const SHA256 = /^[0-9a-f]{64}$/;

export type TpTaskSeed = {
  readonly id: string;
  readonly question: string;
  readonly gold: string;
};

export type TpTwin = {
  readonly pastId: string;
  readonly currentId: string;
  readonly pastValue: string;
  readonly currentValue: string;
  readonly similarity: number;
};

export type TpCell = {
  readonly correct: boolean;
  readonly goldInPack: boolean;
  readonly reversed: boolean | null;
};

export type TpRow = {
  readonly id: string;
  readonly polarity: TpPolarity;
  readonly window: TpCell;
  readonly hybrid: TpCell;
};

export type TpItem = {
  readonly id: string;
  readonly correct: boolean;
  readonly rendered: string;
  readonly reply: string;
};

export type TpSource = {
  readonly arm: TpArm;
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type TpInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: TpConfig;
  readonly sources: readonly TpSource[];
  readonly rows: readonly TpRow[];
  readonly twins: readonly TpTwin[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type TpPoleReading = {
  readonly n: number;
  readonly correct: number;
  readonly accuracy: number;
};

export type TpTwinReading = {
  readonly observations: number;
  readonly correct: number;
  readonly reversed: number;
  readonly reversedGoldInPack: number;
  readonly reversedIds: readonly string[];
};

export type TpArmReading = {
  readonly arm: TpArm;
  readonly n: number;
  readonly correct: number;
  readonly accuracy: number;
  readonly goldInPack: number;
  readonly past: TpPoleReading;
  readonly current: TpPoleReading;
  readonly twins: TpTwinReading;
};

export type TpReplayReading = {
  readonly queries: number;
  readonly pastQueries: number;
  readonly currentQueries: number;
  readonly success: Record<TpPolicy, number>;
  readonly nonGoldAnswers: Record<TpPolicy, number>;
};

export type TpVerdicts = {
  readonly polarityAwareMatchesOracle: boolean;
  readonly conflictKeyReversalLosesPastPole: boolean;
  readonly verbatimReplayLosesCurrentPole: boolean;
  readonly noMemoryFails: boolean;
  readonly windowKnowledgeUpdateAboveHybrid: boolean;
  readonly reversalObserved: boolean;
  readonly reversalsRetrievalBound: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryTimePolarityRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: TpConfig;
  readonly sources: readonly TpSource[];
  readonly readings: readonly TpArmReading[];
  readonly replay: TpReplayReading;
  readonly verdicts: TpVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export const TP_LIMITATIONS: readonly string[] = [
  'the replay is a mechanism demonstration over the temporal twin subjects found in the fixture, not a replication of TEPA, MemHarness or CoMMA',
  'gold-in-pack is a lexical oracle on the normalised gold string: paraphrases undercount availability and a coincidental number overcounts it',
  'a twin pair is discovered by frame-stripped token Jaccard at the configured threshold among non-abstention knowledge-update tasks; the count is fixture-derived',
  'the two records were paid under different arms (window vs hybrid) and different rounds, so the arm contrast is a mechanism contrast, not a paired ablation',
];

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((token) => token.length > 0);
}

/** Which temporal pole a knowledge-update question asks about. */
export function classifyPolarity(question: string): TpPolarity {
  return PAST_MARKERS.test(question) ? 'past' : 'current';
}

/** The question with temporal frame markers removed, tokenised for twin discovery. */
export function skeletonTokens(question: string): string[] {
  return words(question.replace(FRAME_MARKERS, ' '));
}

export function jaccard(a: readonly string[], b: readonly string[]): number {
  const left = new Set(a);
  const right = new Set(b);
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  const union = left.size + right.size - shared;
  return union === 0 ? 0 : round4(shared / union);
}

/** Pronoun- and article-invariant text normalisation used by both value matchers. */
export function normalizeValue(value: string): string {
  return words(value).filter((token) => !STOPWORDS.has(token)).join(' ');
}

export function valueMatches(haystack: string, value: string): boolean {
  const needle = normalizeValue(value);
  return needle.length > 0 && ` ${normalizeValue(haystack)} `.includes(` ${needle} `);
}

export function knowledgeUpdateSeeds(fixture: unknown): TpTaskSeed[] {
  if (!Array.isArray(fixture)) throw new RangeError('fixture must be a list of LongMemEval tasks');
  const seeds: TpTaskSeed[] = [];
  for (const [index, raw] of fixture.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`fixture[${index}] must be an object`);
    const task = raw as Record<string, unknown>;
    if (task['question_type'] !== TP_CONFIG.stratum) continue;
    const id = task['question_id'];
    const question = task['question'];
    const gold = task['answer'];
    if (typeof id !== 'string' || id.length === 0) {
      throw new RangeError(`fixture[${index}].question_id must be a non-empty string`);
    }
    if (typeof question !== 'string' || question.length === 0) {
      throw new RangeError(`fixture[${index}].question must be a non-empty string`);
    }
    if (typeof gold !== 'string' && !(typeof gold === 'number' && Number.isFinite(gold))) {
      throw new RangeError(`fixture[${index}].answer must be a string or finite number`);
    }
    seeds.push({ id, question, gold: String(gold) });
  }
  return seeds;
}

/** Temporal twin pairs: same skeleton, opposite poles, distinct gold values. */
export function findTwinPairs(seeds: readonly TpTaskSeed[], threshold: number): TpTwin[] {
  const twins: TpTwin[] = [];
  for (let left = 0; left < seeds.length; left += 1) {
    for (let right = left + 1; right < seeds.length; right += 1) {
      const a = seeds[left]!;
      const b = seeds[right]!;
      if (a.id.endsWith('_abs') || b.id.endsWith('_abs')) continue;
      const poleA = classifyPolarity(a.question);
      const poleB = classifyPolarity(b.question);
      if (poleA === poleB) continue;
      const similarity = jaccard(skeletonTokens(a.question), skeletonTokens(b.question));
      if (similarity < threshold) continue;
      const past = poleA === 'past' ? a : b;
      const current = poleA === 'past' ? b : a;
      if (normalizeValue(past.gold) === normalizeValue(current.gold)) continue;
      twins.push({
        pastId: past.id,
        currentId: current.id,
        pastValue: past.gold,
        currentValue: current.gold,
        similarity,
      });
    }
  }
  return twins;
}

function answerText(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (raw !== null && typeof raw === 'object') {
    const reply = (raw as Record<string, unknown>)['reply'];
    if (typeof reply === 'string') return reply;
  }
  return '';
}

export function recordItems(record: unknown, name: string): Map<string, TpItem> {
  if (record === null || typeof record !== 'object') throw new RangeError(`${name} must be an object`);
  const items = (record as Record<string, unknown>)['items'];
  if (!Array.isArray(items) || items.length === 0) throw new RangeError(`${name}.items must be a non-empty list`);
  const parsed = new Map<string, TpItem>();
  for (const [index, raw] of items.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`${name}.items[${index}] must be an object`);
    const item = raw as Record<string, unknown>;
    const id = item['id'];
    const correct = item['correct'];
    const pack = item['pack'];
    const rendered = pack !== null && typeof pack === 'object' ? (pack as Record<string, unknown>)['rendered'] : undefined;
    if (typeof id !== 'string' || id.length === 0) throw new RangeError(`${name}.items[${index}].id must be a non-empty string`);
    if (typeof correct !== 'boolean') throw new RangeError(`${name}.items[${index}].correct must be a boolean`);
    if (typeof rendered !== 'string') throw new RangeError(`${name}.items[${index}].pack.rendered must be a string`);
    if (parsed.has(id)) throw new RangeError(`${name} repeats task id '${id}'`);
    parsed.set(id, { id, correct, rendered, reply: answerText(item['answer']) });
  }
  return parsed;
}

function cellFor(item: TpItem, gold: string, opposite: string | null): TpCell {
  return {
    correct: item.correct,
    goldInPack: valueMatches(item.rendered, gold),
    reversed: opposite === null ? null : !item.correct && valueMatches(item.reply, opposite),
  };
}

export function deriveTimePolarityRows(
  seeds: readonly TpTaskSeed[],
  twins: readonly TpTwin[],
  window: Map<string, TpItem>,
  hybrid: Map<string, TpItem>,
): TpRow[] {
  const opposite = new Map<string, string>();
  for (const twin of twins) {
    opposite.set(twin.pastId, twin.currentValue);
    opposite.set(twin.currentId, twin.pastValue);
  }
  const rows: TpRow[] = [];
  for (const seed of seeds) {
    const windowItem = window.get(seed.id);
    const hybridItem = hybrid.get(seed.id);
    if (windowItem === undefined || hybridItem === undefined) {
      throw new RangeError(`records are missing knowledge-update task '${seed.id}'`);
    }
    const twinGold = opposite.get(seed.id) ?? null;
    rows.push({
      id: seed.id,
      polarity: classifyPolarity(seed.question),
      window: cellFor(windowItem, seed.gold, twinGold),
      hybrid: cellFor(hybridItem, seed.gold, twinGold),
    });
  }
  return rows;
}

/** What a read policy answers for a keyed fact with a chronological write list. */
export function policyAnswer(writes: readonly string[], polarity: TpPolarity, policy: TpPolicy): string | null {
  if (policy === 'noMemory' || writes.length === 0) return null;
  const oldest = writes[0]!;
  const newest = writes[writes.length - 1]!;
  if (policy === 'verbatimReplay') return oldest;
  if (policy === 'conflictKeyReversal') return newest;
  return polarity === 'past' ? oldest : newest;
}

export function replayTimePolarity(twins: readonly TpTwin[]): TpReplayReading {
  const success = Object.fromEntries(TP_POLICIES.map((policy) => [policy, 0])) as Record<TpPolicy, number>;
  const nonGoldAnswers = Object.fromEntries(TP_POLICIES.map((policy) => [policy, 0])) as Record<TpPolicy, number>;
  let queries = 0;
  let pastQueries = 0;
  let currentQueries = 0;
  for (const twin of twins) {
    const writes = [twin.pastValue, twin.currentValue] as const;
    for (const polarity of TP_POLARITIES) {
      queries += 1;
      if (polarity === 'past') pastQueries += 1;
      else currentQueries += 1;
      const gold = polarity === 'past' ? twin.pastValue : twin.currentValue;
      for (const policy of TP_POLICIES) {
        const answer = policyAnswer(writes, polarity, policy);
        if (answer === gold) success[policy] += 1;
        else if (answer !== null) nonGoldAnswers[policy] += 1;
      }
    }
  }
  return { queries, pastQueries, currentQueries, success, nonGoldAnswers };
}

function poleReading(rows: readonly TpRow[], arm: TpArm, polarity: TpPolarity): TpPoleReading {
  const selected = rows.filter((row) => row.polarity === polarity);
  const correct = selected.filter((row) => row[arm].correct).length;
  return { n: selected.length, correct, accuracy: round4(correct / selected.length) };
}

function armReading(rows: readonly TpRow[], arm: TpArm): TpArmReading {
  const correct = rows.filter((row) => row[arm].correct).length;
  const goldInPack = rows.filter((row) => row[arm].goldInPack).length;
  const twinRows = rows.filter((row) => row[arm].reversed !== null);
  const reversedRows = twinRows.filter((row) => row[arm].reversed === true);
  return {
    arm,
    n: rows.length,
    correct,
    accuracy: round4(correct / rows.length),
    goldInPack,
    past: poleReading(rows, arm, 'past'),
    current: poleReading(rows, arm, 'current'),
    twins: {
      observations: twinRows.length,
      correct: twinRows.filter((row) => row[arm].correct).length,
      reversed: reversedRows.length,
      reversedGoldInPack: reversedRows.filter((row) => row[arm].goldInPack).length,
      reversedIds: reversedRows.map((row) => row.id),
    },
  };
}

function validateCell(cell: unknown, label: string): void {
  if (cell === null || typeof cell !== 'object') throw new RangeError(`${label} must be an object`);
  const value = cell as Record<string, unknown>;
  if (typeof value['correct'] !== 'boolean' || typeof value['goldInPack'] !== 'boolean') {
    throw new RangeError(`${label}.correct and ${label}.goldInPack must be booleans`);
  }
  if (value['reversed'] !== null && typeof value['reversed'] !== 'boolean') {
    throw new RangeError(`${label}.reversed must be a boolean or null`);
  }
}

function validateConfig(config: unknown): void {
  if (config === null || typeof config !== 'object') throw new RangeError('config must be an object');
  const value = config as Record<string, unknown>;
  if (value['stratum'] !== TP_CONFIG.stratum) {
    throw new RangeError(`config.stratum must be ${TP_CONFIG.stratum}`);
  }
  const similarity = value['twinSimilarity'];
  if (typeof similarity !== 'number' || !(similarity > 0) || similarity > 1) {
    throw new RangeError('config.twinSimilarity must be a number in (0, 1]');
  }
}

function validateSources(sources: unknown): readonly TpSource[] {
  if (!Array.isArray(sources) || sources.length !== TP_ARMS.length) {
    throw new RangeError('sources must carry one entry per arm');
  }
  const arms = new Set<string>();
  for (const [index, raw] of sources.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`source ${index} must be an object`);
    const source = raw as Record<string, unknown>;
    const arm = String(source['arm']);
    if (!(TP_ARMS as readonly string[]).includes(arm)) {
      throw new RangeError(`source ${index} has unknown arm '${arm}'`);
    }
    arms.add(arm);
    for (const field of ['record', 'fixture', 'derivedBy'] as const) {
      if (typeof source[field] !== 'string' || (source[field] as string).length === 0) {
        throw new RangeError(`source ${index}.${field} must be a non-empty string`);
      }
    }
    for (const field of ['recordSha256', 'fixtureSha256'] as const) {
      if (typeof source[field] !== 'string' || !SHA256.test(source[field] as string)) {
        throw new RangeError(`source ${index}.${field} must be a sha256 hex digest`);
      }
    }
  }
  if (arms.size !== TP_ARMS.length) throw new RangeError('sources must name distinct arms');
  return sources as TpSource[];
}

function validateRows(rows: unknown): readonly TpRow[] {
  if (!Array.isArray(rows) || rows.length === 0) throw new RangeError('rows must be a non-empty list');
  const ids = new Set<string>();
  for (const [index, raw] of rows.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`row ${index} must be an object`);
    const row = raw as Record<string, unknown>;
    if (typeof row['id'] !== 'string' || row['id'].length === 0) {
      throw new RangeError(`row ${index}.id must be a non-empty string`);
    }
    if (ids.has(row['id'])) throw new RangeError(`row ${index} repeats id '${row['id']}'`);
    ids.add(row['id']);
    if (!(TP_POLARITIES as readonly string[]).includes(String(row['polarity']))) {
      throw new RangeError(`row ${index} has unknown polarity '${String(row['polarity'])}'`);
    }
    validateCell(row['window'], `row ${index}.window`);
    validateCell(row['hybrid'], `row ${index}.hybrid`);
  }
  return rows as TpRow[];
}

function validateTwins(twins: unknown, rows: readonly TpRow[]): void {
  if (!Array.isArray(twins) || twins.length === 0) throw new RangeError('twins must be a non-empty list');
  const byId = new Map(rows.map((row) => [row.id, row]));
  const used = new Set<string>();
  for (const [index, raw] of twins.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`twin ${index} must be an object`);
    const twin = raw as Record<string, unknown>;
    for (const field of ['pastId', 'currentId', 'pastValue', 'currentValue'] as const) {
      if (typeof twin[field] !== 'string' || (twin[field] as string).length === 0) {
        throw new RangeError(`twin ${index}.${field} must be a non-empty string`);
      }
    }
    const similarity = twin['similarity'];
    if (typeof similarity !== 'number' || !(similarity > 0) || similarity > 1) {
      throw new RangeError(`twin ${index}.similarity must be a number in (0, 1]`);
    }
    const pastId = twin['pastId'] as string;
    const currentId = twin['currentId'] as string;
    const pastRow = byId.get(pastId);
    const currentRow = byId.get(currentId);
    if (pastRow === undefined || currentRow === undefined) {
      throw new RangeError(`twin ${index} names a task absent from rows`);
    }
    if (pastRow.polarity !== 'past' || currentRow.polarity !== 'current') {
      throw new RangeError(`twin ${index} must pair a past question with a current question`);
    }
    for (const id of [pastId, currentId]) {
      if (used.has(id)) throw new RangeError(`twin ${index} reuses task '${id}'`);
      used.add(id);
      const row = byId.get(id)!;
      if (row.window.reversed === null || row.hybrid.reversed === null) {
        throw new RangeError(`twin task '${id}' must carry a reversed flag in both arms`);
      }
    }
  }
  for (const row of rows) {
    if (!used.has(row.id) && (row.window.reversed !== null || row.hybrid.reversed !== null)) {
      throw new RangeError(`row '${row.id}' carries a reversed flag without being a twin`);
    }
  }
}

export function validateTimePolarityInput(input: unknown, expectedSha: string): TpInput {
  if (input === null || typeof input !== 'object') throw new RangeError('input must be an object');
  const value = input as Record<string, unknown>;
  if (value['schema'] !== TP_GATE_SCHEMA) throw new RangeError(`schema must be ${TP_GATE_SCHEMA}`);
  if (value['metric'] !== undefined && (typeof value['metric'] !== 'string' || value['metric'].length === 0)) {
    throw new RangeError('metric must be a non-empty string when present');
  }
  const source = value['source'];
  if (source === null || typeof source !== 'object') throw new RangeError('source must be an object');
  const sourceValue = source as Record<string, unknown>;
  if (typeof sourceValue['path'] !== 'string' || sourceValue['path'].length === 0) {
    throw new RangeError('source.path must be a non-empty string');
  }
  if (sourceValue['sha256'] !== expectedSha) throw new RangeError('source.sha256 does not match fixture bytes');
  validateConfig(value['config']);
  validateSources(value['sources']);
  const rows = validateRows(value['rows']);
  validateTwins(value['twins'], rows);
  if (!Array.isArray(value['reference']) || value['reference'].some((entry) => typeof entry !== 'string')) {
    throw new RangeError('reference must be a list of strings');
  }
  if (!Array.isArray(value['notes']) || value['notes'].some((entry) => typeof entry !== 'string')) {
    throw new RangeError('notes must be a list of strings');
  }
  return value as TpInput;
}

export function buildMemoryTimePolarityGate(input: TpInput, expectedSha: string): MemoryTimePolarityRecord {
  validateTimePolarityInput(input, expectedSha);
  const readings = TP_ARMS.map((arm) => armReading(input.rows, arm));
  const window = readings[0]!;
  const hybrid = readings[1]!;
  const replay = replayTimePolarity(input.twins);
  const reversed = window.twins.reversed + hybrid.twins.reversed;
  const reversedGoldInPack = window.twins.reversedGoldInPack + hybrid.twins.reversedGoldInPack;
  const checks = {
    polarityAwareMatchesOracle: replay.success.polarityAware === replay.queries,
    conflictKeyReversalLosesPastPole: replay.success.conflictKeyReversal === replay.currentQueries,
    verbatimReplayLosesCurrentPole: replay.success.verbatimReplay === replay.pastQueries,
    noMemoryFails: replay.success.noMemory === 0,
    windowKnowledgeUpdateAboveHybrid: window.accuracy > hybrid.accuracy,
    reversalObserved: reversed > 0,
    reversalsRetrievalBound: reversed > 0 && reversedGoldInPack === 0,
  };
  return {
    schema: TP_GATE_SCHEMA,
    metric: input.metric ?? TP_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: { stratum: input.config.stratum, twinSimilarity: input.config.twinSimilarity },
    sources: input.sources,
    readings,
    replay,
    verdicts: { ...checks, replicationVerified: Object.values(checks).every((entry) => entry === true) },
    reference: input.reference,
    notes: input.notes,
    limitations: TP_LIMITATIONS,
  };
}

export function checkMemoryTimePolarityGate(
  record: MemoryTimePolarityRecord,
  input: TpInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryTimePolarityGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-time-polarity: the record does not recompute from its inputs');
  }
}

export function memoryTimePolarityLines(record: MemoryTimePolarityRecord): string[] {
  const lines = record.readings.map(
    (reading) =>
      `[memory-time-polarity] arm=${reading.arm} n=${String(reading.n)} correct=${String(reading.correct)} accuracy=${reading.accuracy.toFixed(4)} past=${String(reading.past.correct)}/${String(reading.past.n)} current=${String(reading.current.correct)}/${String(reading.current.n)} goldInPack=${String(reading.goldInPack)}`,
  );
  lines.push(
    `[memory-time-polarity] replay queries=${String(record.replay.queries)} polarityAware=${String(record.replay.success.polarityAware)} conflictKeyReversal=${String(record.replay.success.conflictKeyReversal)} verbatimReplay=${String(record.replay.success.verbatimReplay)} noMemory=${String(record.replay.success.noMemory)}`,
  );
  const reversedIds = record.readings.flatMap((reading) =>
    reading.twins.reversedIds.map((id) => `${reading.arm}:${id}`),
  );
  lines.push(
    `[memory-time-polarity] twins pairs=${String(record.replay.queries / 2)}` +
      ` observations=${String(record.readings.reduce((sum, reading) => sum + reading.twins.observations, 0))}` +
      ` reversed=${String(record.readings.reduce((sum, reading) => sum + reading.twins.reversed, 0))}` +
      ` reversedIds=${reversedIds.join(',') || 'none'}`,
  );
  const verdicts = record.verdicts;
  lines.push(
    `[memory-time-polarity] verdicts polarityAwareMatchesOracle=${String(verdicts.polarityAwareMatchesOracle)} conflictKeyReversalLosesPastPole=${String(verdicts.conflictKeyReversalLosesPastPole)} verbatimReplayLosesCurrentPole=${String(verdicts.verbatimReplayLosesCurrentPole)} noMemoryFails=${String(verdicts.noMemoryFails)} windowKnowledgeUpdateAboveHybrid=${String(verdicts.windowKnowledgeUpdateAboveHybrid)} reversalObserved=${String(verdicts.reversalObserved)} reversalsRetrievalBound=${String(verdicts.reversalsRetrievalBound)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export function timePolaritySourceOf(path: string, text: string): { readonly path: string; readonly sha256: string } {
  return { path, sha256: createHash('sha256').update(text, 'utf8').digest('hex') };
}
