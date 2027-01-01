/**
 * R515 — are the 19 comprehension misses a position, a size, or a reader failure? A zero-call
 * LongMemEval-S anatomy ledger.
 *
 * R502 split the 60 misses of the claimed 48k arm into 19 comprehension (every gold token present in
 * the pack, answer still wrong), 22 coverage and 19 excluded. The coverage branch is closed at the
 * arm ceiling (R506 recovered 8 of 22; R514 priced every selective selector and retired at CNY 6),
 * and the read-side abstention branch was retired by R508 (net -19) and bounded by R511 (+/-2.2 pp).
 * The 19 comprehension misses are worth 3.8 pp and their mechanism was never measured.
 *
 * This module derives, from committed bytes only, each miss's pack size, gold-bullet placement,
 * answer writability (content tokens present and verbatim answer string), reply refusal class and
 * whether the R512 replicate still misses. Six registered gates decide whether the misses are a
 * reader ceiling (evidence at the head, long pack, complete answer tokens, mostly non-literal
 * answers, material refusals, replicate-stable) rather than a placement or size failure. Zero model
 * calls, zero embedder calls; the ledger never authorises a purchase.
 *
 * The registration is `prereg/R515-longmemeval-comprehension-anatomy.md`.
 */
import { deriveLocusRows, type LmeFactLocusTask } from './longmemeval-fact-locus.js';
import { contentTokens } from './longmemeval-fact-coverage.js';
import { evidenceRank, packBullets } from './longmemeval-read-admission.js';
import { MEMORY_LANE_DISPATCH_SCHEMA } from './memory-lane-dispatch.js';

export const LME_COMPREHENSION_ANATOMY_SCHEMA = 'microglia.longmemeval-comprehension-anatomy/1';
export const LME_COMPREHENSION_ANATOMY_METRIC = 'longmemeval-comprehension-anatomy@head-visible-reader/1';
export const LME_COMPREHENSION_ANATOMY_FIXTURE_SCHEMA =
  'microglia.longmemeval-comprehension-anatomy-fixture/1';
export const LME_COMPREHENSION_ANATOMY_FIXTURE_REL =
  'eval/fixtures/longmemeval-comprehension-anatomy-r515.json';

/** The only next lever the audited mechanism permits when the reader ceiling holds. */
export const LME_COMPREHENSION_NEXT_LEVER = 'reader-reasoning';

export const LME_COMPREHENSION_REPLY_CLASSES = ['refusal', 'answer'] as const;

export type LmeComprehensionReplyClass = (typeof LME_COMPREHENSION_REPLY_CLASSES)[number];

export const LME_COMPREHENSION_ANATOMY_GATES = {
  /** Share of misses whose gold bullet is the first pack bullet, in pp. */
  headShareGatePp: 70,
  /** Minimum rendered characters every comprehension pack must reach. */
  packFloorChars: 32_000,
  /** Maximum share of misses whose official answer string occurs verbatim in the pack, in pp. */
  literalShareGatePp: 60,
  /** Minimum share of replies that refuse although every gold token is present, in pp. */
  refusalShareGatePp: 20,
  /** Minimum number of the misses that remain misses in the R512 replicate. */
  replicateMissGate: 12,
} as const;

export type ComprehensionAnatomyRow = {
  readonly id: string;
  readonly type: string;
  readonly packChars: number;
  readonly bullets: number;
  /** 1-based bullet index carrying any answer-session marker; 0 when none does. */
  readonly goldRank: number;
  readonly goldHead: boolean;
  readonly answerTokens: number;
  readonly answerTokensPresent: number;
  readonly answerLiteral: boolean;
  readonly replyClass: LmeComprehensionReplyClass;
  readonly replicateCorrect: boolean;
};

export type ComprehensionAnatomyDataset = {
  readonly name: string;
  readonly tasks: number;
  readonly releaseSha256: string;
};

export type ComprehensionAnatomyProvenance = {
  readonly releaseSha256: string;
  readonly locusPath: string;
  readonly locusSha256: string;
  readonly treatmentPath: string;
  readonly treatmentSha256: string;
  readonly replicatePath: string;
  readonly replicateSha256: string;
};

export type ComprehensionAnatomyPopulation = {
  readonly tasks: number;
  readonly misses: number;
  readonly comprehension: number;
  readonly coverage: number;
  readonly excluded: number;
};

export type ComprehensionAnatomyArms = {
  readonly treatment: ComprehensionAnatomyArm;
  readonly replicate: ComprehensionAnatomyArm;
};

export type ComprehensionAnatomyFixture = {
  readonly schema: string;
  readonly dataset: ComprehensionAnatomyDataset;
  readonly provenance: ComprehensionAnatomyProvenance;
  readonly arms: ComprehensionAnatomyArms;
  readonly population: ComprehensionAnatomyPopulation;
  readonly rows: readonly ComprehensionAnatomyRow[];
};

export type ComprehensionAnatomySource = { readonly path: string; readonly sha256: string };

export type ComprehensionAnatomyArm = {
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly tasks: number;
  readonly correct: number;
  readonly accuracyPp: number;
};

export type ComprehensionPacks = {
  readonly minChars: number;
  readonly medianChars: number;
  readonly meanChars: number;
  readonly maxChars: number;
  readonly minBullets: number;
  readonly medianBullets: number;
  readonly maxBullets: number;
};

export type ComprehensionPlacement = {
  readonly goldAtHead: number;
  readonly goldAtHeadSharePp: number;
  readonly goldTopTwo: number;
  readonly goldTail: number;
  readonly goldMissing: number;
};

export type ComprehensionAnswer = {
  readonly literal: number;
  readonly literalSharePp: number;
  readonly tokensComplete: number;
  readonly tokenTotal: number;
  readonly tokenPresent: number;
};

export type ComprehensionBehaviour = {
  readonly refusal: number;
  readonly refusalSharePp: number;
  readonly replicateMiss: number;
  readonly replicateResolved: number;
};

export type ComprehensionAnatomyVerdict = {
  readonly headDominant: boolean;
  readonly packsLong: boolean;
  readonly tokensComplete: boolean;
  readonly literalRare: boolean;
  readonly refusalMaterial: boolean;
  readonly replicateStable: boolean;
  readonly readerCeiling: boolean;
  readonly nextLever: typeof LME_COMPREHENSION_NEXT_LEVER;
  readonly dispatchRecommended: false;
  readonly reason: string;
};

export type ComprehensionAnatomyRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: ComprehensionAnatomySource;
  readonly dataset: ComprehensionAnatomyDataset;
  readonly provenance: ComprehensionAnatomyProvenance;
  readonly arms: ComprehensionAnatomyArms;
  readonly population: ComprehensionAnatomyPopulation;
  readonly packs: ComprehensionPacks;
  readonly placement: ComprehensionPlacement;
  readonly answer: ComprehensionAnswer;
  readonly behaviour: ComprehensionBehaviour;
  readonly types: Readonly<Record<string, number>>;
  readonly gates: typeof LME_COMPREHENSION_ANATOMY_GATES;
  readonly verdict: ComprehensionAnatomyVerdict;
  readonly limitations: readonly string[];
  readonly cost: { readonly calls: number; readonly cny: number };
};

const REFUSAL_PATTERN =
  /\b(?:do not|don't|does not|doesn't|did not|didn't)\s+(?:have|state|specify|mention|record|include|say|show|provide)\b|\bno (?:mention|record|information|note)\b|\bnot (?:mentioned|stated|specified|recorded|included)\b|\bunknown\b/;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] as number;
  return (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function requireInt(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer`);
  }
  return value;
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new RangeError(`${name} must be a non-empty string`);
  }
  return value;
}

function requireBoolean(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${name} must be a boolean`);
  return value;
}

function requireRecord(value: unknown, name: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new RangeError(`${name} must be an object`);
  }
  return value as Record<string, unknown>;
}

/** Lowercase, strip combining marks and collapse whitespace; used for the literal answer test. */
export function normalizeAnatomyText(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Classify a reader reply as a refusal of the evidence or an answer attempt. */
export function classifyAnatomyReply(reply: string): LmeComprehensionReplyClass {
  const text = reply.toLowerCase().replace(/\*/g, '').replace(/\u2019/g, "'");
  return REFUSAL_PATTERN.test(text) ? 'refusal' : 'answer';
}

type LaneItem = {
  readonly id: string;
  readonly rendered: string;
  readonly correct: boolean;
  readonly reply: string;
};

type LaneRecord = {
  readonly arm: string;
  readonly correct: number;
  readonly items: readonly LaneItem[];
};

function requireLaneItem(value: unknown, name: string): LaneItem {
  const item = requireRecord(value, name);
  const id = requireString(item['id'], `${name}.id`);
  const pack = requireRecord(item['pack'], `${name}.pack`);
  const rendered = requireString(pack['rendered'], `${name}.pack.rendered`);
  const correct = requireBoolean(item['correct'], `${name}.correct`);
  const answer = requireRecord(item['answer'], `${name}.answer`);
  const reply = answer['reply'];
  if (typeof reply !== 'string') throw new RangeError(`${name}.answer.reply must be a string`);
  return { id, rendered, correct, reply };
}

function requireLaneRecord(value: unknown, name: string, tasks: number): LaneRecord {
  const record = requireRecord(value, name);
  if (record['schema'] !== MEMORY_LANE_DISPATCH_SCHEMA) {
    throw new RangeError(`${name} is not a ${MEMORY_LANE_DISPATCH_SCHEMA} record`);
  }
  if (record['lane'] !== 'longmemeval-s') throw new RangeError(`${name} is not the longmemeval-s lane`);
  const arm = requireString(record['arm'], `${name}.arm`);
  const totals = requireRecord(record['totals'], `${name}.totals`);
  const totalTasks = requireInt(totals['tasks'], `${name}.totals.tasks`);
  const correct = requireInt(totals['correct'], `${name}.totals.correct`);
  if (totalTasks !== tasks) throw new RangeError(`${name}.totals.tasks must match the locus task count`);
  if (correct > totalTasks) throw new RangeError(`${name}.totals.correct cannot exceed tasks`);
  const items = record['items'];
  if (!Array.isArray(items) || items.length !== tasks) {
    throw new RangeError(`${name} must carry one item per locus task`);
  }
  return {
    arm,
    correct,
    items: items.map((raw, index) => requireLaneItem(raw, `${name}.items[${index}]`)),
  };
}

type LocusValue = {
  readonly tasks: readonly LmeFactLocusTask[];
  readonly dataset: ComprehensionAnatomyDataset;
};

function requireLocus(locus: unknown): LocusValue {
  const value = requireRecord(locus, 'locus fixture');
  const tasks = value['tasks'];
  if (!Array.isArray(tasks) || tasks.length === 0) throw new RangeError('locus fixture carries no tasks');
  const dataset = requireRecord(value['dataset'], 'locus fixture dataset');
  const name = requireString(dataset['name'], 'locus fixture dataset.name');
  const count = requireInt(dataset['tasks'], 'locus fixture dataset.tasks');
  const releaseSha256 = requireString(dataset['releaseSha256'], 'locus fixture dataset.releaseSha256');
  if (count !== tasks.length) throw new RangeError('locus fixture dataset.tasks must match its task list');
  return {
    tasks: tasks as readonly LmeFactLocusTask[],
    dataset: { name, tasks: count, releaseSha256 },
  };
}

type FullTask = { readonly id: string; readonly answer: string };

function requireAnswer(value: unknown, name: string): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return requireString(value, name);
}

function requireFullTasks(value: unknown): readonly FullTask[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new RangeError('full fixture must be a non-empty array of tasks');
  }
  return value.map((raw, index) => {
    const task = requireRecord(raw, `full fixture[${index}]`);
    return {
      id: requireString(task['question_id'], `full fixture[${index}].question_id`),
      answer: requireAnswer(task['answer'], `full fixture[${index}].answer`),
    };
  });
}

function countOf(rows: readonly ComprehensionAnatomyRow[], predicate: (row: ComprehensionAnatomyRow) => boolean): number {
  return rows.filter(predicate).length;
}

function sumOf(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/**
 * Derive the anatomy fixture from the two committed 48k records, the R493 locus fixture and the
 * released full fixture. No replay and no call is made; no text is stored.
 */
export function deriveComprehensionAnatomyFixture(
  treatmentRecord: unknown,
  replicateRecord: unknown,
  locus: unknown,
  fullFixture: unknown,
  provenance: ComprehensionAnatomyProvenance,
): ComprehensionAnatomyFixture {
  const locusValue = requireLocus(locus);
  const tasks = locusValue.tasks;
  const full = requireFullTasks(fullFixture);
  const fullById = new Map(full.map((task) => [task.id, task.answer] as const));
  const treatment = requireLaneRecord(treatmentRecord, 'treatment record', tasks.length);
  const replicate = requireLaneRecord(replicateRecord, 'replicate record', tasks.length);
  const treatmentById = new Map(treatment.items.map((item) => [item.id, item] as const));
  const replicateById = new Map(replicate.items.map((item) => [item.id, item] as const));
  const taskById = new Map(tasks.map((task) => [task.id, task] as const));
  for (const task of tasks) {
    if (!treatmentById.has(task.id) || !replicateById.has(task.id)) {
      throw new RangeError(`records have no item for task ${task.id}`);
    }
    if (!fullById.has(task.id)) throw new RangeError(`full fixture has no task ${task.id}`);
  }
  const locusRows = deriveLocusRows(
    tasks,
    treatment.items.map((item) => ({ id: item.id, rendered: item.rendered, correct: item.correct })),
  );
  let misses = 0;
  let comprehension = 0;
  let coverage = 0;
  let excluded = 0;
  const rows: ComprehensionAnatomyRow[] = [];
  for (const row of locusRows) {
    if (row.correct) continue;
    misses += 1;
    if (row.taskClass === 'unscored') {
      excluded += 1;
      continue;
    }
    if (row.taskClass !== 'full') {
      coverage += 1;
      continue;
    }
    comprehension += 1;
    const task = taskById.get(row.id)!;
    const item = treatmentById.get(row.id)!;
    const replicateItem = replicateById.get(row.id)!;
    const answer = fullById.get(row.id)!;
    const bulletList = packBullets(item.rendered);
    const goldRank = evidenceRank(bulletList, task.answerSessions);
    const answerTokens = contentTokens(answer);
    const packTokens = new Set(contentTokens(item.rendered));
    const answerTokensPresent = answerTokens.filter((token) => packTokens.has(token)).length;
    rows.push({
      id: row.id,
      type: row.type,
      packChars: item.rendered.length,
      bullets: bulletList.length,
      goldRank,
      goldHead: goldRank === 1,
      answerTokens: answerTokens.length,
      answerTokensPresent,
      answerLiteral: normalizeAnatomyText(item.rendered).includes(normalizeAnatomyText(answer)),
      replyClass: classifyAnatomyReply(item.reply),
      replicateCorrect: replicateItem.correct,
    });
  }
  return {
    schema: LME_COMPREHENSION_ANATOMY_FIXTURE_SCHEMA,
    dataset: locusValue.dataset,
    provenance,
    arms: {
      treatment: armOf(
        treatment,
        provenance.treatmentPath,
        provenance.treatmentSha256,
        locusValue.dataset.tasks,
      ),
      replicate: armOf(
        replicate,
        provenance.replicatePath,
        provenance.replicateSha256,
        locusValue.dataset.tasks,
      ),
    },
    population: {
      tasks: locusValue.dataset.tasks,
      misses,
      comprehension,
      coverage,
      excluded,
    },
    rows,
  };
}

function requireRow(value: unknown, index: number): ComprehensionAnatomyRow {
  const name = `rows[${index}]`;
  const row = requireRecord(value, name);
  const id = requireString(row['id'], `${name}.id`);
  const type = requireString(row['type'], `${name}.type`);
  const packChars = requireInt(row['packChars'], `${name}.packChars`);
  if (packChars < 1) throw new RangeError(`${name}.packChars must be at least 1`);
  const bullets = requireInt(row['bullets'], `${name}.bullets`);
  if (bullets < 1) throw new RangeError(`${name}.bullets must be at least 1`);
  const goldRank = requireInt(row['goldRank'], `${name}.goldRank`);
  if (goldRank > bullets) throw new RangeError(`${name}.goldRank cannot exceed bullets`);
  const goldHead = requireBoolean(row['goldHead'], `${name}.goldHead`);
  if (goldHead !== (goldRank === 1)) {
    throw new RangeError(`${name}.goldHead must equal goldRank === 1`);
  }
  const answerTokens = requireInt(row['answerTokens'], `${name}.answerTokens`);
  if (answerTokens < 1) throw new RangeError(`${name}.answerTokens must be at least 1`);
  const answerTokensPresent = requireInt(row['answerTokensPresent'], `${name}.answerTokensPresent`);
  if (answerTokensPresent > answerTokens) {
    throw new RangeError(`${name}.answerTokensPresent cannot exceed answerTokens`);
  }
  const answerLiteral = requireBoolean(row['answerLiteral'], `${name}.answerLiteral`);
  const replyClass = String(row['replyClass']);
  if (!(LME_COMPREHENSION_REPLY_CLASSES as readonly string[]).includes(replyClass)) {
    throw new RangeError(`${name}.replyClass is unknown: ${replyClass}`);
  }
  const replicateCorrect = requireBoolean(row['replicateCorrect'], `${name}.replicateCorrect`);
  return {
    id,
    type,
    packChars,
    bullets,
    goldRank,
    goldHead,
    answerTokens,
    answerTokensPresent,
    answerLiteral,
    replyClass: replyClass as LmeComprehensionReplyClass,
    replicateCorrect,
  };
}

function requireArm(value: unknown, name: string): ComprehensionAnatomyArm {
  const arm = requireRecord(value, name);
  const armName = requireString(arm['arm'], `${name}.arm`);
  const record = requireString(arm['record'], `${name}.record`);
  const sha256 = requireString(arm['sha256'], `${name}.sha256`);
  const tasks = requireInt(arm['tasks'], `${name}.tasks`);
  if (tasks < 1) throw new RangeError(`${name}.tasks must be at least 1`);
  const correct = requireInt(arm['correct'], `${name}.correct`);
  if (correct > tasks) throw new RangeError(`${name}.correct cannot exceed tasks`);
  const accuracyPp = arm['accuracyPp'];
  if (typeof accuracyPp !== 'number' || !Number.isFinite(accuracyPp) || accuracyPp < 0) {
    throw new RangeError(`${name}.accuracyPp must be a non-negative number`);
  }
  return { arm: armName, record, sha256, tasks, correct, accuracyPp };
}

/** Validate a fixture read from disk; throws a RangeError naming the first malformed field. */
export function validateComprehensionAnatomyFixture(fixture: unknown): ComprehensionAnatomyFixture {
  const value = requireRecord(fixture, 'anatomy fixture');
  if (value['schema'] !== LME_COMPREHENSION_ANATOMY_FIXTURE_SCHEMA) {
    throw new RangeError(`anatomy fixture schema must be ${LME_COMPREHENSION_ANATOMY_FIXTURE_SCHEMA}`);
  }
  const dataset = requireRecord(value['dataset'], 'dataset');
  const name = requireString(dataset['name'], 'dataset.name');
  const tasks = requireInt(dataset['tasks'], 'dataset.tasks');
  if (tasks < 1) throw new RangeError('dataset.tasks must be at least 1');
  const releaseSha256 = requireString(dataset['releaseSha256'], 'dataset.releaseSha256');
  const provenance = requireRecord(value['provenance'], 'provenance');
  const provenanceFields = [
    'releaseSha256',
    'locusPath',
    'locusSha256',
    'treatmentPath',
    'treatmentSha256',
    'replicatePath',
    'replicateSha256',
  ] as const;
  for (const field of provenanceFields) requireString(provenance[field], `provenance.${field}`);
  const armsValue = requireRecord(value['arms'], 'arms');
  const arms: ComprehensionAnatomyArms = {
    treatment: requireArm(armsValue['treatment'], 'arms.treatment'),
    replicate: requireArm(armsValue['replicate'], 'arms.replicate'),
  };
  const population = requireRecord(value['population'], 'population');
  const populationMisses = requireInt(population['misses'], 'population.misses');
  const comprehension = requireInt(population['comprehension'], 'population.comprehension');
  const coverage = requireInt(population['coverage'], 'population.coverage');
  const excluded = requireInt(population['excluded'], 'population.excluded');
  const populationTasks = requireInt(population['tasks'], 'population.tasks');
  if (populationTasks !== tasks) throw new RangeError('population.tasks must match dataset.tasks');
  if (populationMisses > populationTasks) throw new RangeError('population.misses cannot exceed tasks');
  if (comprehension + coverage + excluded !== populationMisses) {
    throw new RangeError('population classes must sum to misses');
  }
  const rows = value['rows'];
  if (!Array.isArray(rows) || rows.length !== comprehension) {
    throw new RangeError('rows must carry one row per comprehension miss');
  }
  return {
    schema: value['schema'] as string,
    dataset: { name, tasks, releaseSha256 },
    provenance: provenance as unknown as ComprehensionAnatomyProvenance,
    arms,
    population: {
      tasks: populationTasks,
      misses: populationMisses,
      comprehension,
      coverage,
      excluded,
    },
    rows: rows.map((raw, index) => requireRow(raw, index)),
  };
}

function armOf(record: LaneRecord, path: string, sha256: string, tasks: number): ComprehensionAnatomyArm {
  return { arm: record.arm, record: path, sha256, tasks, correct: record.correct, accuracyPp: round2((100 * record.correct) / tasks) };
}

/** Rebuild the record from the fixture and its provenance. */
export function buildComprehensionAnatomyRecord(
  fixture: ComprehensionAnatomyFixture,
  source: ComprehensionAnatomySource,
): ComprehensionAnatomyRecord {
  const rows = fixture.rows;
  const n = rows.length;
  const packChars = rows.map((row) => row.packChars);
  const bulletCounts = rows.map((row) => row.bullets);
  const packs: ComprehensionPacks = {
    minChars: Math.min(...packChars),
    medianChars: median(packChars),
    meanChars: round2(sumOf(packChars) / n),
    maxChars: Math.max(...packChars),
    minBullets: Math.min(...bulletCounts),
    medianBullets: median(bulletCounts),
    maxBullets: Math.max(...bulletCounts),
  };
  const goldAtHead = countOf(rows, (row) => row.goldHead);
  const placement: ComprehensionPlacement = {
    goldAtHead,
    goldAtHeadSharePp: round2((100 * goldAtHead) / n),
    goldTopTwo: countOf(rows, (row) => row.goldRank >= 1 && row.goldRank <= 2),
    goldTail: countOf(rows, (row) => row.goldRank > 0 && row.goldRank * 2 > row.bullets),
    goldMissing: countOf(rows, (row) => row.goldRank === 0),
  };
  const literal = countOf(rows, (row) => row.answerLiteral);
  const answer: ComprehensionAnswer = {
    literal,
    literalSharePp: round2((100 * literal) / n),
    tokensComplete: countOf(rows, (row) => row.answerTokensPresent === row.answerTokens),
    tokenTotal: sumOf(rows.map((row) => row.answerTokens)),
    tokenPresent: sumOf(rows.map((row) => row.answerTokensPresent)),
  };
  const refusal = countOf(rows, (row) => row.replyClass === 'refusal');
  const replicateMiss = countOf(rows, (row) => !row.replicateCorrect);
  const behaviour: ComprehensionBehaviour = {
    refusal,
    refusalSharePp: round2((100 * refusal) / n),
    replicateMiss,
    replicateResolved: n - replicateMiss,
  };
  const types: Record<string, number> = {};
  for (const row of rows) types[row.type] = (types[row.type] ?? 0) + 1;
  const gates = LME_COMPREHENSION_ANATOMY_GATES;
  const headDominant = placement.goldAtHeadSharePp >= gates.headShareGatePp;
  const packsLong = packs.minChars >= gates.packFloorChars;
  const tokensComplete = answer.tokensComplete === n;
  const literalRare = answer.literalSharePp <= gates.literalShareGatePp;
  const refusalMaterial = behaviour.refusalSharePp >= gates.refusalShareGatePp;
  const replicateStable = behaviour.replicateMiss >= gates.replicateMissGate;
  const readerCeiling =
    headDominant && packsLong && tokensComplete && literalRare && refusalMaterial && replicateStable;
  const verdict: ComprehensionAnatomyVerdict = {
    headDominant,
    packsLong,
    tokensComplete,
    literalRare,
    refusalMaterial,
    replicateStable,
    readerCeiling,
    nextLever: LME_COMPREHENSION_NEXT_LEVER,
    dispatchRecommended: false,
    reason: `${n} comprehension misses of ${fixture.population.misses}: gold at head ${goldAtHead}/${n} (${placement.goldAtHeadSharePp}%), packs ${packs.minChars}-${packs.maxChars} chars (median ${packs.medianChars}), answer tokens present ${answer.tokenPresent}/${answer.tokenTotal}, answer literal ${literal}/${n} (${answer.literalSharePp}%), refusal ${refusal}/${n} (${behaviour.refusalSharePp}%), replicate misses ${replicateMiss}/${n}; readerCeiling ${String(readerCeiling)} — next lever ${LME_COMPREHENSION_NEXT_LEVER}; no paid arm dispatched`,
  };
  return {
    schema: LME_COMPREHENSION_ANATOMY_SCHEMA,
    metric: LME_COMPREHENSION_ANATOMY_METRIC,
    source,
    dataset: fixture.dataset,
    provenance: fixture.provenance,
    arms: fixture.arms,
    population: fixture.population,
    packs,
    placement,
    answer,
    behaviour,
    types,
    gates,
    verdict,
    limitations: [
      'No answer is generated and no accuracy is measured: every figure is re-derived from the two committed 48k records, the R493 locus fixture and the released full fixture, with the pack text never stored.',
      'The population is the 19 R500 comprehension misses (gold tokens all present, answer wrong); the two coverage branches are priced in R506 and R514 and the excluded population is outside this ledger.',
      'An answer is called writable when its content tokens are present in the pack; that is a presence test, not evidence that the text states the answer unambiguously.',
      'The refusal class is a fixed regex over the reply text after stripping markdown asterisks and normalising the apostrophe; it identifies replies that claim the notes are silent, not every reply that hedges.',
      'The replicate column is the R512 run of the same arm and packs; a flip on a single task is judge or generation noise inside the +/-2.2 pp band R511 measured, not a mechanism effect.',
      'The ledger authorises no purchase: a reader-reasoning lever would change the answer model or add calls, neither of which is priced here.',
    ],
    cost: { calls: 0, cny: 0 },
  };
}

/** Rebuild the record from the fixture and fail when the stored record has drifted. */
export function checkComprehensionAnatomyRecord(
  record: ComprehensionAnatomyRecord,
  fixture: ComprehensionAnatomyFixture,
  source: ComprehensionAnatomySource,
): void {
  if (record.schema !== LME_COMPREHENSION_ANATOMY_SCHEMA) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== source.sha256) throw new RangeError('source sha256 mismatch');
  if (JSON.stringify(record) !== JSON.stringify(buildComprehensionAnatomyRecord(fixture, source))) {
    throw new RangeError('record drifted from inputs');
  }
}

function percentLabel(value: number): string {
  return `${value}%`;
}

/** The record's stdout reading: population, packs, placement, answer, behaviour, verdict and cost. */
export function comprehensionAnatomyLines(record: ComprehensionAnatomyRecord): string[] {
  const typeText = Object.entries(record.types)
    .map(([type, count]) => `${type} ${count}`)
    .join(', ');
  const { placement, answer, behaviour, verdict } = record;
  return [
    `metric: ${record.metric}`,
    `arms: treatment ${record.arms.treatment.arm} ${record.arms.treatment.accuracyPp} pp (${record.arms.treatment.correct}/${record.arms.treatment.tasks}), replicate ${record.arms.replicate.arm} ${record.arms.replicate.accuracyPp} pp (${record.arms.replicate.correct}/${record.arms.replicate.tasks})`,
    `population: ${record.population.tasks} tasks, ${record.population.misses} misses — comprehension ${record.population.comprehension}, coverage ${record.population.coverage}, excluded ${record.population.excluded}`,
    `packs: chars ${record.packs.minChars}..${record.packs.maxChars} (mean ${record.packs.meanChars}, median ${record.packs.medianChars}), bullets ${record.packs.minBullets}..${record.packs.maxBullets} (median ${record.packs.medianBullets})`,
    `placement: gold at head ${placement.goldAtHead} (${percentLabel(placement.goldAtHeadSharePp)}), top two ${placement.goldTopTwo}, tail ${placement.goldTail}, missing ${placement.goldMissing}`,
    `answer: literal ${answer.literal} (${percentLabel(answer.literalSharePp)}), token-complete ${answer.tokensComplete}/${record.population.comprehension}, tokens ${answer.tokenPresent}/${answer.tokenTotal}`,
    `replies: refusal ${behaviour.refusal} (${percentLabel(behaviour.refusalSharePp)}), replicate misses ${behaviour.replicateMiss}/${record.population.comprehension} (resolved ${behaviour.replicateResolved})`,
    `types: ${typeText}`,
    `verdict: readerCeiling ${String(verdict.readerCeiling)}, head ${String(verdict.headDominant)}, packsLong ${String(verdict.packsLong)}, tokensComplete ${String(verdict.tokensComplete)}, literalRare ${String(verdict.literalRare)}, refusalMaterial ${String(verdict.refusalMaterial)}, replicateStable ${String(verdict.replicateStable)}, nextLever ${verdict.nextLever}, dispatch ${String(verdict.dispatchRecommended)} — ${verdict.reason}`,
    `cost: CNY ${record.cost.cny}, ${record.cost.calls} calls`,
  ];
}
