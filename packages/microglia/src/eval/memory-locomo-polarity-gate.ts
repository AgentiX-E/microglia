/**
 * R398 — LoCoMo read-side polarity gate: does the LongMemEval-S read policy transfer to LoCoMo?
 *
 * ## What this gate answers
 *
 * R395 shipped the read-side temporal polarity policy (`memory/polarity-read.ts`) and it lifted the
 * LongMemEval-S default from 0.7720 to 0.8020 (+3.00pp, exact McNemar p=0.0059). R397 separated the
 * two halves of that policy and priced each: the frame line alone is worth about +1.60pp and the
 * pole-ordered head placement about +1.40pp. LoCoMo is the second lane, and its packs are shaped
 * differently: the default arm (`cortex-notes-window-stem-concise-time`, R392) renders each
 * retrieved window as one dated line of concatenated turns, every line starts with a timestamp and
 * most lines mention both speakers. A read policy that lifts three lines sharing a content word with
 * the question can therefore lift three lines that share only a speaker name.
 *
 * This gate replays two real candidate reads over all 1,542 answerable LoCoMo packs recorded in the
 * R392 full-split record, with no model, embedding or network call:
 *
 *   1. `head` — `polarityReadPack`: frame line plus up to three pole-ordered matching lines at the
 *      head, the product policy the LongMemEval-S default runs;
 *   2. `tail` — `polarityAppendPack`: the frame appended below the pack with the retrieved order
 *      untouched (the R397 frame-only ablation arm).
 *
 * For each policy it reads where the gold-bearing line lands — top-1, top-3, mean reciprocal rank —
 * and how many rows move up or down, overall and per LoCoMo category.
 *
 * ## What it is not
 *
 * A gold rank is a retrieval/read readout, not an answer accuracy; the answer effect of a read would
 * be a paid pairing. A row's gold line is the first evidence line whose article- and pronoun-invariant
 * normalisation contains the gold value (`valueMatches`), and a short date gold can match more than
 * one line. The 444 answerless/adversarial LoCoMo rows carry no gold string and are outside this
 * gate; the answerable count and the category names come from the official fixture.
 */
import { createHash } from 'node:crypto';
import {
  POLARITY_HEAD_LINES,
  parsePolarityPackLines,
  polarityAppendPack,
  polarityReadPack,
  questionPolarity,
  type QuestionPolarity,
} from '../memory/index.js';
import { goldRank } from './memory-polarity-read-gate.js';

export const POLARITY_LOCOMO_GATE_SCHEMA = 'microglia.memory-locomo-polarity-gate/1';
export const POLARITY_LOCOMO_GATE_METRIC = 'memory-locomo-polarity@read-policy/1';

export type PolarityLocomoConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly headLines: number;
};

export const POLARITY_LOCOMO_CONFIG: PolarityLocomoConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  headLines: POLARITY_HEAD_LINES,
};

export const POLARITY_LOCOMO_CATEGORIES = [1, 2, 3, 4, 5] as const;
export type PolarityLocomoCategory = (typeof POLARITY_LOCOMO_CATEGORIES)[number];

const SHA256 = /^[0-9a-f]{64}$/;
const POLARITIES: readonly QuestionPolarity[] = ['past', 'current'];

export type PolarityLocomoRow = {
  readonly id: string;
  readonly category: PolarityLocomoCategory;
  readonly polarity: QuestionPolarity;
  readonly correct: boolean;
  readonly rankBefore: number;
  readonly rankAfterHead: number;
  readonly rankAfterTail: number;
  readonly framedHead: boolean;
  readonly framedTail: boolean;
};

export type PolarityLocomoLineStats = {
  readonly lines: number;
  readonly datedLines: number;
};

export type PolarityLocomoSource = {
  readonly arm: string;
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type PolarityLocomoInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: PolarityLocomoConfig;
  readonly lineStats: PolarityLocomoLineStats;
  readonly sources: readonly PolarityLocomoSource[];
  readonly rows: readonly PolarityLocomoRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type PolarityLocomoPolicyReading = {
  readonly top1: number;
  readonly top3: number;
  readonly mrr: number;
  readonly improved: number;
  readonly worsened: number;
};

export type PolarityLocomoCategoryReading = {
  readonly category: PolarityLocomoCategory;
  readonly n: number;
  readonly goldInPack: number;
  readonly top1Before: number;
  readonly top1Head: number;
  readonly top1Tail: number;
  readonly improvedHead: number;
  readonly worsenedHead: number;
};

export type PolarityLocomoReadings = {
  readonly n: number;
  readonly lines: number;
  readonly datedLines: number;
  readonly framedHead: number;
  readonly framedTail: number;
  readonly goldInPack: number;
  readonly pastShare: number;
  readonly baseline: PolarityLocomoPolicyReading;
  readonly head: PolarityLocomoPolicyReading;
  readonly tail: PolarityLocomoPolicyReading;
  readonly byCategory: readonly PolarityLocomoCategoryReading[];
};

export type PolarityLocomoVerdicts = {
  readonly datedParsingComplete: boolean;
  readonly bothPoliciesFrameEveryRow: boolean;
  readonly headPolicyLowersTop1: boolean;
  readonly headPolicyLowersMrr: boolean;
  readonly headPolicyWorsensMoreThanItImproves: boolean;
  readonly headRetentionBelowNinetyPercent: boolean;
  readonly tailPolicyPreservesRank: boolean;
  readonly tailPolicyAddsNoTop1: boolean;
  readonly pastQuestionsRare: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryPolarityLocomoRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: PolarityLocomoConfig;
  readonly lineStats: PolarityLocomoLineStats;
  readonly sources: readonly PolarityLocomoSource[];
  readonly rows: readonly PolarityLocomoRow[];
  readonly readings: PolarityLocomoReadings;
  readonly verdicts: PolarityLocomoVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export const POLARITY_LOCOMO_LIMITATIONS: readonly string[] = [
  'the gold rank is a readout over the recorded R392 LoCoMo window-arm packs, not an answer accuracy; the answer effect of a read policy is a paid pairing',
  'LoCoMo questions are classified by the same closed past-marker list as LongMemEval-S; the past pole is rare on this lane, so these rows mostly measure the current-frame branch',
  'every LoCoMo window line opens with a session timestamp and most mention both speakers, so a content-word overlap can be satisfied by a speaker name; the gate reports the resulting degradation rather than filtering those lines',
  'the 444 answerless/adversarial LoCoMo rows carry no gold string and are outside this gate; the rank baseline is the R392 recorded order, and another retriever, budget or ingestion unit changes it',
];

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isCategory(value: unknown): value is PolarityLocomoCategory {
  return typeof value === 'number' && (POLARITY_LOCOMO_CATEGORIES as readonly number[]).includes(value);
}

function requireStrings(value: unknown, label: string): void {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${label} must be a list of strings`);
  }
}

function validateConfig(raw: unknown): PolarityLocomoConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (value['lane'] !== POLARITY_LOCOMO_CONFIG.lane) {
    throw new RangeError(`config.lane must be ${POLARITY_LOCOMO_CONFIG.lane}`);
  }
  if (typeof value['arm'] !== 'string' || value['arm'].length === 0) {
    throw new RangeError('config.arm must be a non-empty string');
  }
  if (value['headLines'] !== POLARITY_LOCOMO_CONFIG.headLines) {
    throw new RangeError(`config.headLines must be ${String(POLARITY_LOCOMO_CONFIG.headLines)}`);
  }
  return value as unknown as PolarityLocomoConfig;
}

function validateLineStats(raw: unknown): PolarityLocomoLineStats {
  if (raw === null || typeof raw !== 'object') throw new RangeError('lineStats must be an object');
  const value = raw as Record<string, unknown>;
  if (!isNonNegativeInteger(value['lines']) || value['lines'] === 0) {
    throw new RangeError('lineStats.lines must be a positive integer');
  }
  if (!isNonNegativeInteger(value['datedLines'])) {
    throw new RangeError('lineStats.datedLines must be a non-negative integer');
  }
  if (value['datedLines'] > value['lines']) {
    throw new RangeError('lineStats.datedLines cannot exceed lineStats.lines');
  }
  return value as unknown as PolarityLocomoLineStats;
}

function validateSources(raw: unknown): readonly PolarityLocomoSource[] {
  if (!Array.isArray(raw) || raw.length !== 1) {
    throw new RangeError('sources must carry one entry for the window arm');
  }
  const source = raw[0];
  if (source === null || typeof source !== 'object') throw new RangeError('sources[0] must be an object');
  const value = source as Record<string, unknown>;
  if (value['arm'] !== POLARITY_LOCOMO_CONFIG.arm) {
    throw new RangeError(`sources[0].arm must be ${POLARITY_LOCOMO_CONFIG.arm}`);
  }
  for (const field of ['record', 'fixture', 'derivedBy'] as const) {
    if (typeof value[field] !== 'string' || (value[field] as string).length === 0) {
      throw new RangeError(`sources[0].${field} must be a non-empty string`);
    }
  }
  for (const field of ['recordSha256', 'fixtureSha256'] as const) {
    if (typeof value[field] !== 'string' || !SHA256.test(value[field] as string)) {
      throw new RangeError(`sources[0].${field} must be a sha256 hex digest`);
    }
  }
  return raw as PolarityLocomoSource[];
}

function validateRows(raw: unknown): readonly PolarityLocomoRow[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new RangeError('rows must be a non-empty list');
  const seen = new Set<string>();
  for (const [index, entry] of raw.entries()) {
    if (entry === null || typeof entry !== 'object') throw new RangeError(`row ${index} must be an object`);
    const row = entry as Record<string, unknown>;
    if (typeof row['id'] !== 'string' || row['id'].length === 0) {
      throw new RangeError(`row ${index}.id must be a non-empty string`);
    }
    if (seen.has(row['id'])) throw new RangeError(`row ${index} repeats id '${row['id']}'`);
    seen.add(row['id']);
    if (!isCategory(row['category'])) throw new RangeError(`row ${index}.category must be 1..5`);
    if (!POLARITIES.includes(row['polarity'] as QuestionPolarity)) {
      throw new RangeError(`row ${index}.polarity must be past or current`);
    }
    if (typeof row['correct'] !== 'boolean') throw new RangeError(`row ${index}.correct must be a boolean`);
    for (const field of ['rankBefore', 'rankAfterHead', 'rankAfterTail'] as const) {
      if (!isNonNegativeInteger(row[field])) {
        throw new RangeError(`row ${index}.${field} must be a non-negative integer`);
      }
    }
    for (const field of ['framedHead', 'framedTail'] as const) {
      if (typeof row[field] !== 'boolean') throw new RangeError(`row ${index}.${field} must be a boolean`);
    }
  }
  return raw as PolarityLocomoRow[];
}

export function validatePolarityLocomoInput(input: unknown, expectedSha: string): PolarityLocomoInput {
  if (input === null || typeof input !== 'object') throw new RangeError('input must be an object');
  const value = input as Record<string, unknown>;
  if (value['schema'] !== POLARITY_LOCOMO_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${POLARITY_LOCOMO_GATE_SCHEMA}`);
  }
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
  validateLineStats(value['lineStats']);
  validateSources(value['sources']);
  validateRows(value['rows']);
  requireStrings(value['reference'], 'reference');
  requireStrings(value['notes'], 'notes');
  return value as unknown as PolarityLocomoInput;
}

function inTop3(rank: number): boolean {
  return rank >= 1 && rank <= 3;
}

function policyReading(
  rows: readonly PolarityLocomoRow[],
  after: (row: PolarityLocomoRow) => number,
  movement: boolean,
): PolarityLocomoPolicyReading {
  const mrrSum = rows.reduce((total, row) => total + (after(row) > 0 ? 1 / after(row) : 0), 0);
  return {
    top1: rows.filter((row) => after(row) === 1).length,
    top3: rows.filter((row) => inTop3(after(row))).length,
    mrr: round4(mrrSum / rows.length),
    improved: movement
      ? rows.filter((row) => row.rankBefore > 0 && after(row) > 0 && after(row) < row.rankBefore).length
      : 0,
    worsened: movement
      ? rows.filter((row) => row.rankBefore > 0 && after(row) > 0 && after(row) > row.rankBefore).length
      : 0,
  };
}

function categoryReading(
  rows: readonly PolarityLocomoRow[],
  category: PolarityLocomoCategory,
): PolarityLocomoCategoryReading {
  const scoped = rows.filter((row) => row.category === category);
  return {
    category,
    n: scoped.length,
    goldInPack: scoped.filter((row) => row.rankBefore > 0).length,
    top1Before: scoped.filter((row) => row.rankBefore === 1).length,
    top1Head: scoped.filter((row) => row.rankAfterHead === 1).length,
    top1Tail: scoped.filter((row) => row.rankAfterTail === 1).length,
    improvedHead: scoped.filter(
      (row) => row.rankBefore > 0 && row.rankAfterHead > 0 && row.rankAfterHead < row.rankBefore,
    ).length,
    worsenedHead: scoped.filter(
      (row) => row.rankBefore > 0 && row.rankAfterHead > 0 && row.rankAfterHead > row.rankBefore,
    ).length,
  };
}

function readRows(input: PolarityLocomoInput): PolarityLocomoReadings {
  const rows = input.rows;
  const baseline = policyReading(rows, (row) => row.rankBefore, false);
  const head = policyReading(rows, (row) => row.rankAfterHead, true);
  const tail = policyReading(rows, (row) => row.rankAfterTail, true);
  return {
    n: rows.length,
    lines: input.lineStats.lines,
    datedLines: input.lineStats.datedLines,
    framedHead: rows.filter((row) => row.framedHead).length,
    framedTail: rows.filter((row) => row.framedTail).length,
    goldInPack: rows.filter((row) => row.rankBefore > 0).length,
    pastShare: round4(rows.filter((row) => row.polarity === 'past').length / rows.length),
    baseline,
    head,
    tail,
    byCategory: POLARITY_LOCOMO_CATEGORIES.map((category) => categoryReading(rows, category)),
  };
}

function verdictsOf(readings: PolarityLocomoReadings, rows: readonly PolarityLocomoRow[]): PolarityLocomoVerdicts {
  const checks = {
    datedParsingComplete: readings.datedLines === readings.lines,
    bothPoliciesFrameEveryRow: readings.framedHead === readings.n && readings.framedTail === readings.n,
    headPolicyLowersTop1: readings.head.top1 < readings.baseline.top1,
    headPolicyLowersMrr: readings.head.mrr < readings.baseline.mrr,
    headPolicyWorsensMoreThanItImproves: readings.head.worsened > readings.head.improved,
    headRetentionBelowNinetyPercent:
      readings.baseline.top1 > 0 && readings.head.top1 / readings.baseline.top1 < 0.9,
    tailPolicyPreservesRank: rows.every((row) => row.rankAfterTail === row.rankBefore),
    tailPolicyAddsNoTop1: readings.tail.top1 === readings.baseline.top1,
    pastQuestionsRare: readings.pastShare < 0.05,
  };
  return { ...checks, replicationVerified: Object.values(checks).every((entry) => entry === true) };
}

export function buildMemoryPolarityLocomoGate(
  input: PolarityLocomoInput,
  expectedSha: string,
): MemoryPolarityLocomoRecord {
  validatePolarityLocomoInput(input, expectedSha);
  const readings = readRows(input);
  return {
    schema: POLARITY_LOCOMO_GATE_SCHEMA,
    metric: input.metric ?? POLARITY_LOCOMO_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: {
      lane: input.config.lane,
      arm: input.config.arm,
      headLines: input.config.headLines,
    },
    lineStats: { lines: input.lineStats.lines, datedLines: input.lineStats.datedLines },
    sources: input.sources,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings, input.rows),
    reference: input.reference,
    notes: input.notes,
    limitations: POLARITY_LOCOMO_LIMITATIONS,
  };
}

export function checkMemoryPolarityLocomoGate(
  record: MemoryPolarityLocomoRecord,
  input: PolarityLocomoInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryPolarityLocomoGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-polarity: the record does not recompute from its inputs');
  }
}

export function memoryPolarityLocomoLines(record: MemoryPolarityLocomoRecord): string[] {
  const readings = record.readings;
  const lines = [
    `[memory-locomo-polarity] rows=${String(readings.n)} lines=${String(readings.lines)} dated=${String(readings.datedLines)} framedHead=${String(readings.framedHead)} framedTail=${String(readings.framedTail)} goldInPack=${String(readings.goldInPack)} pastShare=${readings.pastShare.toFixed(4)}`,
    `[memory-locomo-polarity] policy=baseline top1=${String(readings.baseline.top1)} top3=${String(readings.baseline.top3)} mrr=${readings.baseline.mrr.toFixed(4)}`,
    `[memory-locomo-polarity] policy=head top1=${String(readings.head.top1)} top3=${String(readings.head.top3)} mrr=${readings.head.mrr.toFixed(4)} improved=${String(readings.head.improved)} worsened=${String(readings.head.worsened)}`,
    `[memory-locomo-polarity] policy=tail top1=${String(readings.tail.top1)} top3=${String(readings.tail.top3)} mrr=${readings.tail.mrr.toFixed(4)} improved=${String(readings.tail.improved)} worsened=${String(readings.tail.worsened)}`,
  ];
  for (const category of readings.byCategory) {
    lines.push(
      `[memory-locomo-polarity] category=${String(category.category)} n=${String(category.n)} goldInPack=${String(category.goldInPack)} top1=${String(category.top1Before)}->${String(category.top1Head)}/tail${String(category.top1Tail)} improved=${String(category.improvedHead)} worsened=${String(category.worsenedHead)}`,
    );
  }
  const verdicts = record.verdicts;
  lines.push(
    `[memory-locomo-polarity] verdicts datedParsingComplete=${String(verdicts.datedParsingComplete)} bothPoliciesFrameEveryRow=${String(verdicts.bothPoliciesFrameEveryRow)} headPolicyLowersTop1=${String(verdicts.headPolicyLowersTop1)} headPolicyLowersMrr=${String(verdicts.headPolicyLowersMrr)} headPolicyWorsensMoreThanItImproves=${String(verdicts.headPolicyWorsensMoreThanItImproves)} headRetentionBelowNinetyPercent=${String(verdicts.headRetentionBelowNinetyPercent)} tailPolicyPreservesRank=${String(verdicts.tailPolicyPreservesRank)} tailPolicyAddsNoTop1=${String(verdicts.tailPolicyAddsNoTop1)} pastQuestionsRare=${String(verdicts.pastQuestionsRare)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export function locomoPolaritySourceOf(
  path: string,
  text: string,
): { readonly path: string; readonly sha256: string } {
  return { path, sha256: createHash('sha256').update(text, 'utf8').digest('hex') };
}

/** The two read policies the gate replays, exported for the derivation command and its tests. */
export function locomoReadPolicies(rendered: string, question: string): {
  readonly head: string;
  readonly tail: string;
} {
  return {
    head: polarityReadPack(rendered, question),
    tail: polarityAppendPack(rendered, question),
  };
}

/** Gold-bearing rank before and after each policy, from a rendered pack and a gold string. */
export function locomoRanks(
  rendered: string,
  question: string,
  gold: string,
): {
  readonly lines: number;
  readonly datedLines: number;
  readonly rankBefore: number;
  readonly rankAfterHead: number;
  readonly rankAfterTail: number;
  readonly framedHead: boolean;
  readonly framedTail: boolean;
  readonly polarity: QuestionPolarity;
} {
  const evidence = (text: string) =>
    parsePolarityPackLines(text, question).filter((line) => line.text.startsWith('- '));
  const parsed = parsePolarityPackLines(rendered, question);
  const before = evidence(rendered);
  const { head, tail } = locomoReadPolicies(rendered, question);
  return {
    lines: parsed.length,
    datedLines: parsed.filter((line) => line.timestamp !== null).length,
    rankBefore: goldRank(before, gold),
    rankAfterHead: goldRank(evidence(head), gold),
    rankAfterTail: goldRank(evidence(tail), gold),
    framedHead: head !== rendered,
    framedTail: tail !== rendered,
    polarity: questionPolarity(question),
  };
}


