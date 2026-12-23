/**
 * R395 — read-side temporal polarity gate: what the polarity read does to the full split, offline.
 *
 * ## What this gate answers
 *
 * R393 measured the gap between the two poles of the LongMemEval-S knowledge-update stratum and
 * replayed four read policies over the two temporal twin pairs it found. The product-side policy is
 * `polarityReadPack` (`memory/polarity-read.ts`): it reads the question's pole, moves up to three
 * dated notes that share a content word with the question to the head in the order that pole names,
 * and renders one frame line above them. This gate applies that policy to the recorded
 * LongMemEval-S window-arm packs of all 78 knowledge-update tasks (R391, `cortex-notes-window-stem-time`)
 * and reads, with no model, embedding or network call:
 *
 *   1. whether the dated lines parse, the frame is injected on every question and the evidence lines
 *      are preserved as a multiset;
 *   2. where the gold-bearing note sits in the pack before and after the read — rank 1, top 3, MRR —
 *      split by `past` and `current` question pole, and how many rows move up or down.
 *
 * ## What it is not
 *
 * The rank of the gold-bearing line is a retrieval-readout, not an answer accuracy: the LLM judge
 * accuracy is the R391 record's, and the effect of the read on answers is a paid pairing. A move up
 * of a note that already sat first is a place, not a proof; a row whose gold note does not share a
 * content word with the question can be pushed behind notes that do, which this gate counts as a
 * worsening rather than hiding. All outputs are recomputed from committed fixture bytes.
 */
import { createHash } from 'node:crypto';
import {
  POLARITY_HEAD_LINES,
  parsePolarityPackLines,
  polarityFrame,
  polarityReadPack,
  questionPolarity,
  type PolarityPackLine,
  type QuestionPolarity,
} from '../memory/index.js';
import { valueMatches } from './memory-time-polarity-gate.js';

export const PR_GATE_SCHEMA = 'microglia.memory-polarity-read-gate/1';
export const PR_GATE_METRIC = 'memory-polarity-read@knowledge-update/1';

export type PrConfig = {
  readonly stratum: 'knowledge-update';
  readonly headLines: number;
};

export const PR_CONFIG: PrConfig = { stratum: 'knowledge-update', headLines: POLARITY_HEAD_LINES };

const SHA256 = /^[0-9a-f]{64}$/;
const POLARITIES: readonly QuestionPolarity[] = ['past', 'current'];

export type PrRowInput = {
  readonly id: string;
  readonly question: string;
  readonly gold: string;
  readonly correct: boolean;
  readonly rendered: string;
};

export type PrSource = {
  readonly arm: 'window';
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type PrInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: PrConfig;
  readonly sources: readonly PrSource[];
  readonly rows: readonly PrRowInput[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type PrRowReading = {
  readonly id: string;
  readonly polarity: QuestionPolarity;
  readonly correct: boolean;
  readonly goldInPack: boolean;
  readonly rankBefore: number;
  readonly rankAfter: number;
  readonly moved: boolean;
};

export type PrPoleReading = {
  readonly n: number;
  readonly goldInPack: number;
  readonly top1Before: number;
  readonly top1After: number;
  readonly top3Before: number;
  readonly top3After: number;
  readonly mrrBefore: number;
  readonly mrrAfter: number;
};

export type PrReadings = {
  readonly n: number;
  readonly lines: number;
  readonly datedLines: number;
  readonly injected: number;
  readonly goldInPack: number;
  readonly top1Before: number;
  readonly top1After: number;
  readonly top3Before: number;
  readonly top3After: number;
  readonly mrrBefore: number;
  readonly mrrAfter: number;
  readonly improved: number;
  readonly worsened: number;
  readonly byPolarity: Readonly<Record<QuestionPolarity, PrPoleReading>>;
};

export type PrVerdicts = {
  readonly datedParsingComplete: boolean;
  readonly everyQuestionFramed: boolean;
  readonly framePolarityMatched: boolean;
  readonly contentPreserved: boolean;
  readonly goldAvailabilityPreserved: boolean;
  readonly aggregateHeadImproved: boolean;
  readonly mrrImproved: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryPolarityReadRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: PrConfig;
  readonly sources: readonly PrSource[];
  readonly rows: readonly PrRowReading[];
  readonly readings: PrReadings;
  readonly verdicts: PrVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export const PR_LIMITATIONS: readonly string[] = [
  'the gold-bearing rank is a retrieval-readout of the recorded R391 window arm packs, not an answer accuracy; the answer effect is a paid pairing',
  'the policy promotes dated notes that share a content word with the question, so a gold note with no lexical overlap can move down; those rows are counted as worsened, not filtered out',
  'the packs are the R391 window arm\'s recorded render; a different retriever, budget or ingestion granularity changes the rank baseline and is not measured here',
  'the frame raises the pole preference in the prompt; whether the LLM follows it is not observable offline and stays a paid readback',
];

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function evidenceLines(rendered: string, question: string): readonly PolarityPackLine[] {
  return parsePolarityPackLines(rendered, question).filter((line) => line.text.startsWith('- '));
}

/** 1-based position of the first gold-bearing evidence line, or 0 when the pack holds no gold. */
export function goldRank(lines: readonly PolarityPackLine[], gold: string): number {
  const index = lines.findIndex((line) => valueMatches(line.text, gold));
  return index < 0 ? 0 : index + 1;
}

function multiset(lines: readonly PolarityPackLine[]): string[] {
  return lines.map((line) => line.text).sort();
}

function top3(rank: number): boolean {
  return rank >= 1 && rank <= 3;
}

function poleReading(rows: readonly PrRowReading[]): PrPoleReading {
  const count = (test: (row: PrRowReading) => boolean): number => rows.filter(test).length;
  const mrr = (key: 'rankBefore' | 'rankAfter'): number => {
    const sum = rows.reduce((total, row) => total + (row[key] > 0 ? 1 / row[key] : 0), 0);
    return rows.length === 0 ? 0 : round4(sum / rows.length);
  };
  return {
    n: rows.length,
    goldInPack: count((row) => row.goldInPack),
    top1Before: count((row) => row.rankBefore === 1),
    top1After: count((row) => row.rankAfter === 1),
    top3Before: count((row) => top3(row.rankBefore)),
    top3After: count((row) => top3(row.rankAfter)),
    mrrBefore: mrr('rankBefore'),
    mrrAfter: mrr('rankAfter'),
  };
}

function validateConfig(config: unknown): void {
  if (config === null || typeof config !== 'object') throw new RangeError('config must be an object');
  const value = config as Record<string, unknown>;
  if (value['stratum'] !== PR_CONFIG.stratum) {
    throw new RangeError(`config.stratum must be ${PR_CONFIG.stratum}`);
  }
  if (value['headLines'] !== PR_CONFIG.headLines) {
    throw new RangeError(`config.headLines must be ${String(PR_CONFIG.headLines)}`);
  }
}

function validateSources(sources: unknown): readonly PrSource[] {
  if (!Array.isArray(sources) || sources.length !== 1) {
    throw new RangeError('sources must carry one entry for the window arm');
  }
  const source = sources[0];
  if (source === null || typeof source !== 'object') throw new RangeError('sources[0] must be an object');
  const value = source as Record<string, unknown>;
  if (value['arm'] !== 'window') throw new RangeError("sources[0].arm must be 'window'");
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
  return sources as PrSource[];
}

function validateRows(rows: unknown): readonly PrRowInput[] {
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
    for (const field of ['question', 'gold', 'rendered'] as const) {
      if (typeof row[field] !== 'string') {
        throw new RangeError(`row ${index}.${field} must be a string`);
      }
    }
    if ((row['question'] as string).length === 0 || (row['gold'] as string).length === 0) {
      throw new RangeError(`row ${index}.question and row ${index}.gold must be non-empty`);
    }
    if (typeof row['correct'] !== 'boolean') throw new RangeError(`row ${index}.correct must be a boolean`);
  }
  return rows as PrRowInput[];
}

function validateStringList(value: unknown, label: string): void {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${label} must be a list of strings`);
  }
}

export function validatePolarityReadInput(input: unknown, expectedSha: string): PrInput {
  if (input === null || typeof input !== 'object') throw new RangeError('input must be an object');
  const value = input as Record<string, unknown>;
  if (value['schema'] !== PR_GATE_SCHEMA) throw new RangeError(`schema must be ${PR_GATE_SCHEMA}`);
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
  validateRows(value['rows']);
  validateStringList(value['reference'], 'reference');
  validateStringList(value['notes'], 'notes');
  return value as PrInput;
}

export function buildMemoryPolarityReadGate(input: PrInput, expectedSha: string): MemoryPolarityReadRecord {
  validatePolarityReadInput(input, expectedSha);
  const readings: PrRowReading[] = [];
  const beforePacks: string[] = [];
  const afterPacks: string[] = [];
  const movedFrames: string[] = [];
  const expectedFrames: string[] = [];
  let lines = 0;
  let datedLines = 0;
  let injected = 0;
  for (const row of input.rows) {
    const polarity = questionPolarity(row.question);
    const before = evidenceLines(row.rendered, row.question);
    const afterRendered = polarityReadPack(row.rendered, row.question);
    const after = evidenceLines(afterRendered, row.question);
    const moved = afterRendered !== row.rendered;
    if (moved) {
      injected += 1;
      movedFrames.push(afterRendered.split('\n')[0]!);
      expectedFrames.push(polarityFrame(polarity));
    }
    beforePacks.push(multiset(before).join('\n'));
    afterPacks.push(multiset(after).join('\n'));
    const parsed = parsePolarityPackLines(row.rendered, row.question);
    lines += parsed.length;
    datedLines += parsed.filter((line) => line.timestamp !== null).length;
    const rankBefore = goldRank(before, row.gold);
    const rankAfter = goldRank(after, row.gold);
    readings.push({
      id: row.id,
      polarity,
      correct: row.correct,
      goldInPack: rankBefore > 0,
      rankBefore,
      rankAfter,
      moved,
    });
  }
  const contentPreserved = beforePacks.join('\u001e') === afterPacks.join('\u001e');
  const framePolarityMatched = movedFrames.join('\u001e') === expectedFrames.join('\u001e');
  const goldAvailabilityPreserved =
    readings.filter((row) => row.rankBefore === 0).length ===
    readings.filter((row) => row.rankAfter === 0).length;
  const count = (test: (row: PrRowReading) => boolean): number => readings.filter(test).length;
  const mrr = (key: 'rankBefore' | 'rankAfter'): number =>
    round4(readings.reduce((total, row) => total + (row[key] > 0 ? 1 / row[key] : 0), 0) / readings.length);
  const poleRows = (polarity: QuestionPolarity): readonly PrRowReading[] =>
    readings.filter((row) => row.polarity === polarity);
  const aggregate: PrReadings = {
    n: readings.length,
    lines,
    datedLines,
    injected,
    goldInPack: count((row) => row.goldInPack),
    top1Before: count((row) => row.rankBefore === 1),
    top1After: count((row) => row.rankAfter === 1),
    top3Before: count((row) => top3(row.rankBefore)),
    top3After: count((row) => top3(row.rankAfter)),
    mrrBefore: mrr('rankBefore'),
    mrrAfter: mrr('rankAfter'),
    improved: count((row) => row.rankBefore > 0 && row.rankAfter > 0 && row.rankAfter < row.rankBefore),
    worsened: count((row) => row.rankBefore > 0 && row.rankAfter > 0 && row.rankAfter > row.rankBefore),
    byPolarity: {
      past: poleReading(poleRows('past')),
      current: poleReading(poleRows('current')),
    },
  };
  const checks = {
    datedParsingComplete: datedLines === lines,
    everyQuestionFramed: injected === readings.length,
    framePolarityMatched,
    contentPreserved,
    goldAvailabilityPreserved,
    aggregateHeadImproved: aggregate.top1After > aggregate.top1Before,
    mrrImproved: aggregate.mrrAfter > aggregate.mrrBefore,
  };
  return {
    schema: PR_GATE_SCHEMA,
    metric: input.metric ?? PR_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: { stratum: input.config.stratum, headLines: input.config.headLines },
    sources: input.sources,
    rows: readings,
    readings: aggregate,
    verdicts: { ...checks, replicationVerified: Object.values(checks).every((entry) => entry === true) },
    reference: input.reference,
    notes: input.notes,
    limitations: PR_LIMITATIONS,
  };
}

export function checkMemoryPolarityReadGate(
  record: MemoryPolarityReadRecord,
  input: PrInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryPolarityReadGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-polarity-read: the record does not recompute from its inputs');
  }
}

export function memoryPolarityReadLines(record: MemoryPolarityReadRecord): string[] {
  const reading = record.readings;
  const lines = [
    `[memory-polarity-read] rows=${String(reading.n)} lines=${String(reading.lines)} dated=${String(reading.datedLines)} injected=${String(reading.injected)} goldInPack=${String(reading.goldInPack)}`,
    `[memory-polarity-read] gold-rank top1=${String(reading.top1Before)}->${String(reading.top1After)} top3=${String(reading.top3Before)}->${String(reading.top3After)} mrr=${reading.mrrBefore.toFixed(4)}->${reading.mrrAfter.toFixed(4)} improved=${String(reading.improved)} worsened=${String(reading.worsened)}`,
  ];
  for (const polarity of POLARITIES) {
    const pole = reading.byPolarity[polarity];
    lines.push(
      `[memory-polarity-read] pole=${polarity} n=${String(pole.n)} goldInPack=${String(pole.goldInPack)} top1=${String(pole.top1Before)}->${String(pole.top1After)} top3=${String(pole.top3Before)}->${String(pole.top3After)} mrr=${pole.mrrBefore.toFixed(4)}->${pole.mrrAfter.toFixed(4)}`,
    );
  }
  const verdicts = record.verdicts;
  lines.push(
    `[memory-polarity-read] verdicts datedParsingComplete=${String(verdicts.datedParsingComplete)} everyQuestionFramed=${String(verdicts.everyQuestionFramed)} framePolarityMatched=${String(verdicts.framePolarityMatched)} contentPreserved=${String(verdicts.contentPreserved)} goldAvailabilityPreserved=${String(verdicts.goldAvailabilityPreserved)} aggregateHeadImproved=${String(verdicts.aggregateHeadImproved)} mrrImproved=${String(verdicts.mrrImproved)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export function polarityReadSourceOf(path: string, text: string): { readonly path: string; readonly sha256: string } {
  return { path, sha256: createHash('sha256').update(text, 'utf8').digest('hex') };
}
