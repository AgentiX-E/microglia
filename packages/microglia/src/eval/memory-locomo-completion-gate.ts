/**
 * R400 — LoCoMo evidence completion gate: can local expansion close the multi-evidence gap?
 *
 * ## What this gate answers
 *
 * The R392 window-arm record leaves 298 of its 1,986 questions without every annotated evidence
 * turn in the pack: 167 questions hold only part of their evidence and 131 hold none of it. The
 * accuracy gradient is steep — 0.5724 when all evidence is present, 0.3473 on partial coverage and
 * 0.1756 on none. Completing coverage for every affected question is worth at most +4.51pp, and
 * 323 of the 525 missing evidence references belong to the multi-hop category (161 of its 282
 * questions).
 *
 * Against that ceiling this gate measures, without a model or a network call, how much of the gap
 * three deterministic expansions could close on the very packs the arm retrieved:
 *
 *   1. **neighbour turns** — add the un-retrieved turns of a retrieved session that lie within
 *      `offset` turns of any retrieved turn, ranked by distance and capped at `cap` turns per
 *      question (`offset` 1, 2 and 4, `cap` 32);
 *   2. **adjacent sessions** — add every turn of the sessions immediately before and after each
 *      retrieved session;
 *   3. **lexical ceiling** — the share of missing references whose turn shares a content-word stem
 *      with the question (an upper bound for any question-term search, not a policy).
 *
 * For each expansion the gate records recovered references, the share of the missing references
 * that is recovered, helped and newly completed questions, added turns and characters, the gold
 * turns among those added (precision) and the mean characters added per question across the whole
 * split. The readings are coverage and cost statistics over recorded packs, not answer accuracies;
 * a paid pairing would price the attention cost of the added noise.
 *
 * ## What it is not
 *
 * The fixture holds the official evidence strings verbatim, including the two malformed tokens the
 * dataset carries (`D`, `D:11:26`): those are counted as malformed and left out of the valid
 * references. Turns are matched by dialogue id; a missing reference whose turn is absent from the
 * fixture conversation stays missing and contributes to no expansion.
 */
import { createHash } from 'node:crypto';
import { contentWords } from '../memory/index.js';
import { stemToken } from '../protocol/index.js';

export const COMPLETION_LOCOMO_GATE_SCHEMA = 'microglia.memory-locomo-completion-gate/1';
export const COMPLETION_LOCOMO_GATE_METRIC = 'memory-locomo-completion@evidence-expansion/1';

export type CompletionLocomoConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly offsets: readonly [number, number, number];
  readonly cap: number;
};

export const COMPLETION_LOCOMO_CONFIG: CompletionLocomoConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  offsets: [1, 2, 4],
  cap: 32,
};

export const COMPLETION_LOCOMO_CATEGORIES = [1, 2, 3, 4, 5] as const;
export type CompletionLocomoCategory = (typeof COMPLETION_LOCOMO_CATEGORIES)[number];

const SHA256 = /^[0-9a-f]{64}$/;
function digitEnd(text: string, from: number): number {
  let index = from;
  while (text.charCodeAt(index) >= 48 && text.charCodeAt(index) <= 57) index += 1;
  return index;
}

type LocomoMarkerSpan = { readonly start: number; readonly end: number; readonly dia: string };

/** `[D<session>:<turn> @ <timestamp>]` spans, scanned linearly to avoid nested-quantifier backtracking. */
function locomoMarkerSpans(text: string): readonly LocomoMarkerSpan[] {
  const spans: LocomoMarkerSpan[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const open = text.indexOf('[D', cursor);
    if (open < 0) break;
    const colon = digitEnd(text, open + 2);
    if (colon === open + 2 || text.charCodeAt(colon) !== 58) {
      cursor = open + 1;
      continue;
    }
    const turnEnd = digitEnd(text, colon + 1);
    if (turnEnd === colon + 1 || !text.startsWith(' @ ', turnEnd)) {
      cursor = open + 1;
      continue;
    }
    const contentStart = turnEnd + 3;
    const close = text.indexOf(']', contentStart);
    if (close < 0) break;
    if (close === contentStart) {
      cursor = open + 1;
      continue;
    }
    spans.push({ start: open, end: close + 1, dia: text.slice(open + 1, turnEnd) });
    cursor = close + 1;
  }
  return spans;
}
const DIA_TOKEN = /^D(\d+):(\d+)$/;

/** One item's expansion counts: recovered / added turns / added chars / gold added per offset. */
export type CompletionLocomoRow = {
  readonly id: string;
  readonly category: CompletionLocomoCategory;
  readonly correct: boolean;
  readonly evidenceRefs: number;
  readonly malformedRefs: number;
  readonly missingRefs: number;
  readonly recovered: readonly [number, number, number];
  readonly addedTurns: readonly [number, number, number];
  readonly addedChars: readonly [number, number, number];
  readonly goldAdded: readonly [number, number, number];
  readonly newlyCompleted: readonly [boolean, boolean, boolean];
  readonly adjacentSessionRefs: number;
  readonly adjacentSessionChars: number;
  readonly questionSharedRefs: number;
};

export type CompletionLocomoSource = {
  readonly arm: string;
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type CompletionLocomoInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: CompletionLocomoConfig;
  readonly sources: readonly CompletionLocomoSource[];
  readonly rows: readonly CompletionLocomoRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type CompletionLocomoCoverage = {
  readonly n: number;
  readonly correct: number;
  readonly accuracy: number;
};

export type CompletionLocomoCategoryReading = {
  readonly category: CompletionLocomoCategory;
  readonly n: number;
  readonly evidenceRefs: number;
  readonly missingRefs: number;
  readonly itemsMissing: number;
  readonly correct: number;
  readonly accuracy: number;
};

export type CompletionLocomoPolicy = {
  readonly name: 'neighbour1' | 'neighbour2' | 'neighbour4';
  readonly limit: number;
  readonly recovered: number;
  readonly recoverShare: number;
  readonly itemsHelped: number;
  readonly newlyCompleted: number;
  readonly addedTurns: number;
  readonly addedChars: number;
  readonly goldAdded: number;
  readonly precision: number;
  readonly meanAddedCharsPerItem: number;
};

export type CompletionLocomoAdjacent = {
  readonly recovered: number;
  readonly recoverShare: number;
  readonly itemsHelped: number;
  readonly addedChars: number;
  readonly meanAddedCharsPerItem: number;
};

export type CompletionLocomoReadings = {
  readonly n: number;
  readonly evidenceRefs: number;
  readonly malformedRefs: number;
  readonly missingRefs: number;
  readonly itemsMissing: number;
  readonly coverage: {
    readonly all: CompletionLocomoCoverage;
    readonly partial: CompletionLocomoCoverage;
    readonly none: CompletionLocomoCoverage;
    readonly noEvidence: CompletionLocomoCoverage;
  };
  readonly byCategory: readonly CompletionLocomoCategoryReading[];
  readonly policies: readonly CompletionLocomoPolicy[];
  readonly adjacentSession: CompletionLocomoAdjacent;
  readonly lexicalCeiling: { readonly refs: number; readonly share: number };
  readonly completionHeadroomPp: number;
};

export type CompletionLocomoVerdicts = {
  readonly everyItemLabelled: boolean;
  readonly malformedRefsBelowOnePercent: boolean;
  readonly mostMissingInMultiHop: boolean;
  readonly accuracyTracksCoverage: boolean;
  readonly completionHeadroomBelowFivePoints: boolean;
  readonly neighbourRecoverBelowQuarter: boolean;
  readonly neighbourPrecisionBelowOnePercent: boolean;
  readonly neighbourAddsOverOneThousandChars: boolean;
  readonly adjacentRecoversMoreThanNeighbour: boolean;
  readonly adjacentAddsOverTenThousandChars: boolean;
  readonly lexicalCeilingBelowHalf: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryCompletionLocomoRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: CompletionLocomoConfig;
  readonly sources: readonly CompletionLocomoSource[];
  readonly rows: readonly CompletionLocomoRow[];
  readonly readings: CompletionLocomoReadings;
  readonly verdicts: CompletionLocomoVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export const COMPLETION_LOCOMO_LIMITATIONS: readonly string[] = [
  'the gate measures evidence coverage and expansion cost on the R392 recorded packs; it does not dispatch an expanded arm, so the accuracy gradient by coverage is an association, not a causal estimate of completion',
  'turns are matched by dialogue id; a missing reference whose turn is absent from the fixture conversation cannot be recovered by any expansion and stays missing',
  'the expansion policies are two fixed geometries (same-session neighbour turns up to cap 32, and all turns of chronologically adjacent sessions); other retrieval, budgets or window sizes change every count',
  'the official evidence field carries two malformed tokens in the full split (`D` and `D:11:26`), counted as malformed and excluded; a multi-reference string is split on whitespace and semicolons',
];

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isCategory(value: unknown): value is CompletionLocomoCategory {
  return typeof value === 'number' && (COMPLETION_LOCOMO_CATEGORIES as readonly number[]).includes(value);
}

function requireStrings(value: unknown, label: string): void {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${label} must be a list of strings`);
  }
}

function validateConfig(raw: unknown): CompletionLocomoConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (value['lane'] !== COMPLETION_LOCOMO_CONFIG.lane) {
    throw new RangeError(`config.lane must be ${COMPLETION_LOCOMO_CONFIG.lane}`);
  }
  if (typeof value['arm'] !== 'string' || value['arm'].length === 0) {
    throw new RangeError('config.arm must be a non-empty string');
  }
  if (JSON.stringify(value['offsets']) !== JSON.stringify(COMPLETION_LOCOMO_CONFIG.offsets)) {
    throw new RangeError(`config.offsets must be ${JSON.stringify(COMPLETION_LOCOMO_CONFIG.offsets)}`);
  }
  if (value['cap'] !== COMPLETION_LOCOMO_CONFIG.cap) {
    throw new RangeError(`config.cap must be ${String(COMPLETION_LOCOMO_CONFIG.cap)}`);
  }
  return value as unknown as CompletionLocomoConfig;
}

function validateSources(raw: unknown): readonly CompletionLocomoSource[] {
  if (!Array.isArray(raw) || raw.length !== 1) {
    throw new RangeError('sources must carry one entry for the window arm');
  }
  const source = raw[0];
  if (source === null || typeof source !== 'object') throw new RangeError('sources[0] must be an object');
  const value = source as Record<string, unknown>;
  if (value['arm'] !== COMPLETION_LOCOMO_CONFIG.arm) {
    throw new RangeError(`sources[0].arm must be ${COMPLETION_LOCOMO_CONFIG.arm}`);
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
  return raw as CompletionLocomoSource[];
}

function validateTuple(
  raw: unknown,
  label: string,
  check: (entry: unknown) => boolean,
  expectation: string,
): void {
  if (!Array.isArray(raw) || raw.length !== 3 || !raw.every(check)) {
    throw new RangeError(`${label} must be a list of three ${expectation}`);
  }
}

function validateRows(raw: unknown): readonly CompletionLocomoRow[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new RangeError('rows must be a non-empty list');
  const seen = new Set<string>();
  const integer = (entry: unknown): boolean => isNonNegativeInteger(entry);
  const boolean = (entry: unknown): boolean => typeof entry === 'boolean';
  for (const [index, entry] of raw.entries()) {
    if (entry === null || typeof entry !== 'object') throw new RangeError(`row ${index} must be an object`);
    const row = entry as Record<string, unknown>;
    if (typeof row['id'] !== 'string' || row['id'].length === 0) {
      throw new RangeError(`row ${index}.id must be a non-empty string`);
    }
    if (seen.has(row['id'])) throw new RangeError(`row ${index} repeats id '${row['id']}'`);
    seen.add(row['id']);
    if (!isCategory(row['category'])) throw new RangeError(`row ${index}.category must be 1..5`);
    if (typeof row['correct'] !== 'boolean') throw new RangeError(`row ${index}.correct must be a boolean`);
    for (const field of ['evidenceRefs', 'malformedRefs', 'missingRefs', 'adjacentSessionRefs', 'adjacentSessionChars', 'questionSharedRefs'] as const) {
      if (!isNonNegativeInteger(row[field])) throw new RangeError(`row ${index}.${field} must be a non-negative integer`);
    }
    if ((row['missingRefs'] as number) > (row['evidenceRefs'] as number)) {
      throw new RangeError(`row ${index}.missingRefs cannot exceed evidenceRefs`);
    }
    validateTuple(row['recovered'], `row ${index}.recovered`, integer, 'non-negative integers');
    validateTuple(row['addedTurns'], `row ${index}.addedTurns`, integer, 'non-negative integers');
    validateTuple(row['addedChars'], `row ${index}.addedChars`, integer, 'non-negative integers');
    validateTuple(row['goldAdded'], `row ${index}.goldAdded`, integer, 'non-negative integers');
    validateTuple(row['newlyCompleted'], `row ${index}.newlyCompleted`, boolean, 'booleans');
  }
  return raw as CompletionLocomoRow[];
}

export function validateCompletionLocomoInput(input: unknown, expectedSha: string): CompletionLocomoInput {
  if (input === null || typeof input !== 'object') throw new RangeError('input must be an object');
  const value = input as Record<string, unknown>;
  if (value['schema'] !== COMPLETION_LOCOMO_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${COMPLETION_LOCOMO_GATE_SCHEMA}`);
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
  validateSources(value['sources']);
  validateRows(value['rows']);
  requireStrings(value['reference'], 'reference');
  requireStrings(value['notes'], 'notes');
  return value as unknown as CompletionLocomoInput;
}

function coverageOf(rows: readonly CompletionLocomoRow[]): CompletionLocomoCoverage {
  const correct = rows.filter((row) => row.correct).length;
  return {
    n: rows.length,
    correct,
    accuracy: rows.length === 0 ? 0 : round4(correct / rows.length),
  };
}

function coverageBucket(row: CompletionLocomoRow): 'all' | 'partial' | 'none' | 'noEvidence' {
  if (row.evidenceRefs === 0) return 'noEvidence';
  if (row.missingRefs === 0) return 'all';
  return row.missingRefs < row.evidenceRefs ? 'partial' : 'none';
}

function policyName(index: 0 | 1 | 2): CompletionLocomoPolicy['name'] {
  return index === 0 ? 'neighbour1' : index === 1 ? 'neighbour2' : 'neighbour4';
}

function policyReading(
  rows: readonly CompletionLocomoRow[],
  missingRefs: number,
  index: 0 | 1 | 2,
): CompletionLocomoPolicy {
  const recovered = rows.reduce((total, row) => total + row.recovered[index], 0);
  const addedTurns = rows.reduce((total, row) => total + row.addedTurns[index], 0);
  const addedChars = rows.reduce((total, row) => total + row.addedChars[index], 0);
  const goldAdded = rows.reduce((total, row) => total + row.goldAdded[index], 0);
  return {
    name: policyName(index),
    limit: COMPLETION_LOCOMO_CONFIG.offsets[index],
    recovered,
    recoverShare: missingRefs === 0 ? 0 : round4(recovered / missingRefs),
    itemsHelped: rows.filter((row) => row.recovered[index] > 0).length,
    newlyCompleted: rows.filter((row) => row.newlyCompleted[index]).length,
    addedTurns,
    addedChars,
    goldAdded,
    precision: addedTurns === 0 ? 0 : round4(goldAdded / addedTurns),
    meanAddedCharsPerItem: Math.round(addedChars / rows.length),
  };
}

function readRows(input: CompletionLocomoInput): CompletionLocomoReadings {
  const rows = input.rows;
  const evidenceRefs = rows.reduce((total, row) => total + row.evidenceRefs, 0);
  const missingRefs = rows.reduce((total, row) => total + row.missingRefs, 0);
  const bucket = (name: 'all' | 'partial' | 'none' | 'noEvidence'): CompletionLocomoCoverage =>
    coverageOf(rows.filter((row) => coverageBucket(row) === name));
  const coverage = {
    all: bucket('all'),
    partial: bucket('partial'),
    none: bucket('none'),
    noEvidence: bucket('noEvidence'),
  };
  const byCategory: readonly CompletionLocomoCategoryReading[] = COMPLETION_LOCOMO_CATEGORIES.map((category) => {
    const scoped = rows.filter((row) => row.category === category);
    const correct = scoped.filter((row) => row.correct).length;
    return {
      category,
      n: scoped.length,
      evidenceRefs: scoped.reduce((total, row) => total + row.evidenceRefs, 0),
      missingRefs: scoped.reduce((total, row) => total + row.missingRefs, 0),
      itemsMissing: scoped.filter((row) => row.missingRefs > 0).length,
      correct,
      accuracy: scoped.length === 0 ? 0 : round4(correct / scoped.length),
    };
  });
  const adjacentRefs = rows.reduce((total, row) => total + row.adjacentSessionRefs, 0);
  const adjacentChars = rows.reduce((total, row) => total + row.adjacentSessionChars, 0);
  const lexicalRefs = rows.reduce((total, row) => total + row.questionSharedRefs, 0);
  const headroom =
    ((coverage.partial.n * (coverage.all.accuracy - coverage.partial.accuracy) +
      coverage.none.n * (coverage.all.accuracy - coverage.none.accuracy)) /
      rows.length) *
    100;
  return {
    n: rows.length,
    evidenceRefs,
    malformedRefs: rows.reduce((total, row) => total + row.malformedRefs, 0),
    missingRefs,
    itemsMissing: rows.filter((row) => row.missingRefs > 0).length,
    coverage,
    byCategory,
    policies: [
      policyReading(rows, missingRefs, 0),
      policyReading(rows, missingRefs, 1),
      policyReading(rows, missingRefs, 2),
    ],
    adjacentSession: {
      recovered: adjacentRefs,
      recoverShare: missingRefs === 0 ? 0 : round4(adjacentRefs / missingRefs),
      itemsHelped: rows.filter((row) => row.adjacentSessionRefs > 0).length,
      addedChars: adjacentChars,
      meanAddedCharsPerItem: Math.round(adjacentChars / rows.length),
    },
    lexicalCeiling: {
      refs: lexicalRefs,
      share: missingRefs === 0 ? 0 : round4(lexicalRefs / missingRefs),
    },
    completionHeadroomPp: round4(headroom),
  };
}

function verdictsOf(readings: CompletionLocomoReadings): CompletionLocomoVerdicts {
  const coverage = readings.coverage;
  const total = coverage.all.n + coverage.partial.n + coverage.none.n + coverage.noEvidence.n;
  const missing = readings.byCategory.map((entry) => entry.missingRefs);
  const multiHop = readings.byCategory[0]!.missingRefs;
  const maxPolicy = (value: (policy: CompletionLocomoPolicy) => number): number =>
    Math.max(...readings.policies.map(value));
  const checks = {
    everyItemLabelled: total === readings.n,
    malformedRefsBelowOnePercent:
      readings.malformedRefs / (readings.evidenceRefs + readings.malformedRefs) < 0.01,
    mostMissingInMultiHop: multiHop > 0 && missing.every((count, index) => index === 0 || count < multiHop),
    accuracyTracksCoverage:
      coverage.all.accuracy > coverage.partial.accuracy &&
      coverage.partial.accuracy > coverage.none.accuracy,
    completionHeadroomBelowFivePoints: readings.completionHeadroomPp < 5,
    neighbourRecoverBelowQuarter: maxPolicy((policy) => policy.recoverShare) < 0.25,
    neighbourPrecisionBelowOnePercent: maxPolicy((policy) => policy.precision) < 0.01,
    neighbourAddsOverOneThousandChars: Math.min(...readings.policies.map((policy) => policy.meanAddedCharsPerItem)) > 1000,
    adjacentRecoversMoreThanNeighbour: readings.adjacentSession.recovered > maxPolicy((policy) => policy.recovered),
    adjacentAddsOverTenThousandChars: readings.adjacentSession.meanAddedCharsPerItem > 10000,
    lexicalCeilingBelowHalf: readings.lexicalCeiling.share < 0.5,
  };
  return { ...checks, replicationVerified: Object.values(checks).every((entry) => entry === true) };
}

export function buildMemoryCompletionLocomoGate(
  input: CompletionLocomoInput,
  expectedSha: string,
): MemoryCompletionLocomoRecord {
  validateCompletionLocomoInput(input, expectedSha);
  const readings = readRows(input);
  return {
    schema: COMPLETION_LOCOMO_GATE_SCHEMA,
    metric: input.metric ?? COMPLETION_LOCOMO_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: {
      lane: input.config.lane,
      arm: input.config.arm,
      offsets: input.config.offsets,
      cap: input.config.cap,
    },
    sources: input.sources,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings),
    reference: input.reference,
    notes: input.notes,
    limitations: COMPLETION_LOCOMO_LIMITATIONS,
  };
}

export function checkMemoryCompletionLocomoGate(
  record: MemoryCompletionLocomoRecord,
  input: CompletionLocomoInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryCompletionLocomoGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-completion: the record does not recompute from its inputs');
  }
}

export function memoryCompletionLocomoLines(record: MemoryCompletionLocomoRecord): string[] {
  const readings = record.readings;
  const lines = [
    `[memory-locomo-completion] n=${String(readings.n)} refs=${String(readings.evidenceRefs)} malformed=${String(readings.malformedRefs)} missing=${String(readings.missingRefs)} itemsMissing=${String(readings.itemsMissing)} headroomPp=${readings.completionHeadroomPp.toFixed(4)}`,
    `[memory-locomo-completion] coverage all=${String(readings.coverage.all.n)}@${readings.coverage.all.accuracy.toFixed(4)} partial=${String(readings.coverage.partial.n)}@${readings.coverage.partial.accuracy.toFixed(4)} none=${String(readings.coverage.none.n)}@${readings.coverage.none.accuracy.toFixed(4)} noEvidence=${String(readings.coverage.noEvidence.n)}`,
    `[memory-locomo-completion] lexicalCeiling refs=${String(readings.lexicalCeiling.refs)} share=${readings.lexicalCeiling.share.toFixed(4)}`,
  ];
  for (const category of readings.byCategory) {
    lines.push(
      `[memory-locomo-completion] category=${String(category.category)} n=${String(category.n)} refs=${String(category.evidenceRefs)} missing=${String(category.missingRefs)} itemsMissing=${String(category.itemsMissing)} accuracy=${category.accuracy.toFixed(4)}`,
    );
  }
  for (const policy of readings.policies) {
    lines.push(
      `[memory-locomo-completion] policy=${policy.name} recovered=${String(policy.recovered)} share=${policy.recoverShare.toFixed(4)} helped=${String(policy.itemsHelped)} completed=${String(policy.newlyCompleted)} turns=${String(policy.addedTurns)} chars=${String(policy.addedChars)} gold=${String(policy.goldAdded)} precision=${policy.precision.toFixed(4)} meanChars=${String(policy.meanAddedCharsPerItem)}`,
    );
  }
  lines.push(
    `[memory-locomo-completion] adjacentSession recovered=${String(readings.adjacentSession.recovered)} share=${readings.adjacentSession.recoverShare.toFixed(4)} helped=${String(readings.adjacentSession.itemsHelped)} chars=${String(readings.adjacentSession.addedChars)} meanChars=${String(readings.adjacentSession.meanAddedCharsPerItem)}`,
  );
  const verdicts = record.verdicts;
  lines.push(
    `[memory-locomo-completion] verdicts everyItemLabelled=${String(verdicts.everyItemLabelled)} malformedRefsBelowOnePercent=${String(verdicts.malformedRefsBelowOnePercent)} mostMissingInMultiHop=${String(verdicts.mostMissingInMultiHop)} accuracyTracksCoverage=${String(verdicts.accuracyTracksCoverage)} completionHeadroomBelowFivePoints=${String(verdicts.completionHeadroomBelowFivePoints)} neighbourRecoverBelowQuarter=${String(verdicts.neighbourRecoverBelowQuarter)} neighbourPrecisionBelowOnePercent=${String(verdicts.neighbourPrecisionBelowOnePercent)} neighbourAddsOverOneThousandChars=${String(verdicts.neighbourAddsOverOneThousandChars)} adjacentRecoversMoreThanNeighbour=${String(verdicts.adjacentRecoversMoreThanNeighbour)} adjacentAddsOverTenThousandChars=${String(verdicts.adjacentAddsOverTenThousandChars)} lexicalCeilingBelowHalf=${String(verdicts.lexicalCeilingBelowHalf)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export function locomoCompletionSourceOf(
  path: string,
  text: string,
): { readonly path: string; readonly sha256: string } {
  return { path, sha256: createHash('sha256').update(text, 'utf8').digest('hex') };
}

/** One conversation's dialogue turns by session and turn number, as text. */
export type CompletionSessionTurns = ReadonlyMap<number, ReadonlyMap<number, string>>;

/** Parse an official evidence list into unique valid dialogue ids and a malformed-token count. */
export function parseLocomoEvidence(evidence: readonly string[]): {
  readonly valid: readonly string[];
  readonly malformed: number;
} {
  const valid: string[] = [];
  let malformed = 0;
  for (const raw of evidence) {
    for (const token of raw.trim().split(/[;\s]+/)) {
      if (token.length === 0) continue;
      if (DIA_TOKEN.test(token)) {
        if (!valid.includes(token)) valid.push(token);
      } else {
        malformed += 1;
      }
    }
  }
  return { valid, malformed };
}

/** The unique dialogue ids a rendered LoCoMo pack displays, in pack order. */
export function locomoPackDias(rendered: string): readonly string[] {
  const dias: string[] = [];
  for (const marker of locomoMarkerSpans(rendered)) {
    if (!dias.includes(marker.dia)) dias.push(marker.dia);
  }
  return dias;
}

function coordinates(dia: string): { readonly session: number; readonly turn: number } {
  const match = DIA_TOKEN.exec(dia)!;
  return { session: Number(match[1]), turn: Number(match[2]) };
}

function stemsOf(text: string): ReadonlySet<string> {
  return new Set(contentWords(text).map((word) => stemToken(word)));
}

/**
 * The expansion counts for one recorded question.
 *
 * `sessions` is the conversation's turns keyed by session number and turn number. The function
 * returns the per-row fields of the gate: valid evidence references, malformed tokens, missing
 * references, and for each configured offset the recovered references, added turns, added
 * characters, gold turns among the added and whether the row is newly completed — plus the
 * adjacent-session expansion and the question-term lexical ceiling.
 */
export function locomoCompletionFeatures(
  rendered: string,
  question: string,
  speakers: readonly string[],
  evidence: readonly string[],
  sessions: CompletionSessionTurns,
  config: Pick<CompletionLocomoConfig, 'offsets' | 'cap'> = COMPLETION_LOCOMO_CONFIG,
): Omit<CompletionLocomoRow, 'id' | 'category' | 'correct'> {
  const pack = locomoPackDias(rendered);
  const packSet = new Set(pack);
  const parsed = parseLocomoEvidence(evidence);
  const missing = parsed.valid.filter((dia) => !packSet.has(dia));
  const retrieved = pack.map((dia) => coordinates(dia));
  const retrievedSessions = new Set(retrieved.map((entry) => entry.session));
  const bySession = new Map<number, number[]>();
  for (const entry of retrieved) {
    const turns = bySession.get(entry.session) ?? [];
    turns.push(entry.turn);
    bySession.set(entry.session, turns);
  }
  const recovered: [number, number, number] = [0, 0, 0];
  const addedTurns: [number, number, number] = [0, 0, 0];
  const addedChars: [number, number, number] = [0, 0, 0];
  const goldAdded: [number, number, number] = [0, 0, 0];
  const newlyCompleted: [boolean, boolean, boolean] = [false, false, false];
  for (const [index, offset] of config.offsets.entries()) {
    const candidates: { readonly dia: string; readonly distance: number; readonly session: number; readonly turn: number }[] = [];
    for (const [session, turns] of bySession) {
      const conversation = sessions.get(session);
      if (conversation === undefined) continue;
      for (const turn of conversation.keys()) {
        const dia = `D${String(session)}:${String(turn)}`;
        if (packSet.has(dia)) continue;
        const distance = Math.min(...turns.map((other) => Math.abs(other - turn)));
        if (distance <= offset) candidates.push({ dia, distance, session, turn });
      }
    }
    candidates.sort(
      (left, right) => left.distance - right.distance || left.session - right.session || left.turn - right.turn,
    );
    const added = candidates.slice(0, config.cap);
    const addedDias = new Set(added.map((entry) => entry.dia));
    const recoveredHere = missing.filter((dia) => addedDias.has(dia)).length;
    recovered[index as 0 | 1 | 2] = recoveredHere;
    addedTurns[index as 0 | 1 | 2] = added.length;
    addedChars[index as 0 | 1 | 2] = added.reduce(
      (total, entry) => total + sessions.get(entry.session)!.get(entry.turn)!.length,
      0,
    );
    goldAdded[index as 0 | 1 | 2] = added.filter(
      (entry) => parsed.valid.includes(entry.dia),
    ).length;
    newlyCompleted[index as 0 | 1 | 2] =
      missing.length > 0 && missing.every((dia) => packSet.has(dia) || addedDias.has(dia));
  }
  const adjacentSessions = new Set<number>();
  for (const session of retrievedSessions) {
    for (const neighbour of [session - 1, session + 1]) {
      if (neighbour >= 1 && sessions.has(neighbour) && !retrievedSessions.has(neighbour)) {
        adjacentSessions.add(neighbour);
      }
    }
  }
  const adjacentDias = new Set<string>();
  let adjacentSessionChars = 0;
  for (const session of adjacentSessions) {
    for (const [turn, text] of sessions.get(session)!) {
      adjacentDias.add(`D${String(session)}:${String(turn)}`);
      adjacentSessionChars += text.length;
    }
  }
  const adjacentSessionRefs = missing.filter((dia) => adjacentDias.has(dia)).length;
  const speakerStems = new Set(speakers.flatMap((name) => contentWords(name).map((word) => stemToken(word))));
  const questionStems = [...stemsOf(question)].filter((stem) => !speakerStems.has(stem));
  const shared = (dia: string): boolean => {
    const position = coordinates(dia);
    const text = sessions.get(position.session)?.get(position.turn);
    if (text === undefined) return false;
    const turnStems = stemsOf(text);
    return questionStems.some((stem) => turnStems.has(stem));
  };
  return {
    evidenceRefs: parsed.valid.length,
    malformedRefs: parsed.malformed,
    missingRefs: missing.length,
    recovered,
    addedTurns,
    addedChars,
    goldAdded,
    newlyCompleted,
    adjacentSessionRefs,
    adjacentSessionChars,
    questionSharedRefs: missing.filter(shared).length,
  };
}
