/**
 * R411 — the zero-call ceiling of citation-coverage repair on LoCoMo.
 *
 * ## Why this ceiling exists
 *
 * R406 measured that the R392 window arm carries 2,289 of 2,815 official citations (recall 0.8131)
 * and that rows missing a citation answer at 0.3540 (multi-hop) against 0.5207 on complete rows.
 * R409 showed a one-hop entity bridge over the rendered pack recovers only 9 of 526 missing
 * citations. Before spending on any coverage mechanism, the right question is how much answer
 * accuracy perfect coverage could buy at all: this gate assigns every row that misses a citation
 * its own category's complete-row accuracy (the R406 reading) and compares the resulting oracle
 * accuracy with the recorded LoCoMo score and the published SOTA reference.
 *
 * The projection is an upper bound on a mean-reassignment, not an achievable arm: it assumes every
 * missing-citation row becomes exactly as answerable as the average complete-citation row of its
 * category, ignores the selection that made those rows miss a citation, and counts the negative
 * gap of the adversarial category as recovered. It prices no model call; the numbers it bounds are
 * the most any retrieval-only citation repair can move the recorded score.
 *
 * ## What it is not
 *
 * It does not propose or measure a retriever and does not claim a row's answer would become correct
 * if its citation were carried; it measures how far the headroom is and therefore whether coverage
 * alone can approach the SOTA reference. The SOTA figure is an external reported number registered
 * for the gap reading, not a re-measurement.
 */
import { createHash } from 'node:crypto';

export const COVERAGE_CEILING_SCHEMA = 'microglia.memory-locomo-coverage-ceiling/1';
export const COVERAGE_CEILING_METRIC = 'memory-locomo-coverage-ceiling@oracle-upper-bound/1';

export type CoverageCeilingConfig = {
  readonly lane: 'locomo10';
  readonly splitTasks: number;
  readonly maxProjectedGainPp: number;
  readonly sotaReferenceAccuracy: number;
};

export const COVERAGE_CEILING_CONFIG: CoverageCeilingConfig = {
  lane: 'locomo10',
  splitTasks: 1986,
  maxProjectedGainPp: 5,
  sotaReferenceAccuracy: 0.947,
};

export const COVERAGE_CEILING_LIMITATIONS: readonly string[] = [
  'the oracle reassigns every missing-citation row its category\'s complete-row accuracy; it is a mean-reassignment headroom, not a prediction about any row or an achievable arm',
  'the complete-row accuracy absorbs the selection that made those rows complete, so the projection can understate or overstate a real citation repair',
  'categories without a complete row contribute no reassignment; the recorded score and projection are both over all 1,986 rows',
  'the SOTA accuracy is an externally reported reference registered for the gap reading and is not re-measured here; no model, embedding or network call is made',
];

const SHA256 = /^[0-9a-f]{64}$/;
export const COVERAGE_CATEGORIES = [1, 2, 3, 4, 5] as const;
export type CoverageCategory = (typeof COVERAGE_CATEGORIES)[number];

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export type CoverageCeilingRow = {
  readonly id: string;
  readonly category: CoverageCategory;
  readonly correct: boolean;
  readonly missing: number;
};

export type CoverageCeilingSource = {
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type CoverageCeilingInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: CoverageCeilingConfig;
  readonly sources: readonly CoverageCeilingSource[];
  readonly rows: readonly CoverageCeilingRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type CoverageCeilingCategory = {
  readonly category: CoverageCategory;
  readonly n: number;
  readonly completeRows: number;
  readonly completeCorrect: number;
  readonly completeAccuracy: number;
  readonly missingRows: number;
  readonly missingCorrect: number;
  readonly missingAccuracy: number;
  readonly expectedMissingCorrect: number;
  readonly deltaCorrect: number;
  readonly deltaPp: number;
};

export type CoverageCeilingReadings = {
  readonly n: number;
  readonly baseCorrect: number;
  readonly baseAccuracy: number;
  readonly projectedCorrect: number;
  readonly projectedAccuracy: number;
  readonly gainCorrect: number;
  readonly gainPp: number;
  readonly sotaReferenceAccuracy: number;
  readonly gapToSotaPp: number;
  readonly categories: readonly CoverageCeilingCategory[];
};

export type CoverageCeilingVerdicts = {
  readonly rowsAligned: boolean;
  readonly baseMatchesRecordedScore: boolean;
  readonly everyMissingRowProjected: boolean;
  readonly projectedCeilingAboveBase: boolean;
  readonly projectedGainBelowFivePoints: boolean;
  readonly projectedCeilingBelowSixtyPercent: boolean;
  readonly projectionBelowSotaReference: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryCoverageCeilingRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: CoverageCeilingConfig;
  readonly sources: readonly CoverageCeilingSource[];
  readonly rows: readonly CoverageCeilingRow[];
  readonly readings: CoverageCeilingReadings;
  readonly verdicts: CoverageCeilingVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function validateConfig(raw: unknown): CoverageCeilingConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (
    value['lane'] !== COVERAGE_CEILING_CONFIG.lane ||
    value['splitTasks'] !== COVERAGE_CEILING_CONFIG.splitTasks ||
    value['maxProjectedGainPp'] !== COVERAGE_CEILING_CONFIG.maxProjectedGainPp ||
    value['sotaReferenceAccuracy'] !== COVERAGE_CEILING_CONFIG.sotaReferenceAccuracy
  ) {
    throw new RangeError('config does not match the registered coverage-ceiling constants');
  }
  return { ...(value as unknown as CoverageCeilingConfig) };
}

function validateRow(raw: unknown): CoverageCeilingRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  const id = requireString(value['id'], 'row.id');
  const category = value['category'];
  if (typeof category !== 'number' || !COVERAGE_CATEGORIES.includes(category as CoverageCategory)) {
    throw new RangeError(`row ${id}.category must be 1..5`);
  }
  if (typeof value['correct'] !== 'boolean') throw new RangeError(`row ${id}.correct must be boolean`);
  if (!isNonNegativeInteger(value['missing'])) throw new RangeError(`row ${id}.missing must be a non-negative integer`);
  return {
    id,
    category: category as CoverageCategory,
    correct: value['correct'],
    missing: value['missing'],
  };
}

export function validateCoverageCeilingInput(input: CoverageCeilingInput, expectedSha: string): void {
  if (input.schema !== COVERAGE_CEILING_SCHEMA) {
    throw new RangeError(`schema must be ${COVERAGE_CEILING_SCHEMA}`);
  }
  if (input.source.sha256 !== expectedSha || !SHA256.test(input.source.sha256)) {
    throw new RangeError('source.sha256 does not match the fixture bytes');
  }
  validateConfig(input.config);
  if (!Array.isArray(input.sources) || input.sources.length === 0) {
    throw new RangeError('sources must name at least one source record');
  }
  for (const source of input.sources) {
    if (
      typeof source.record !== 'string' ||
      !SHA256.test(source.recordSha256) ||
      typeof source.fixture !== 'string' ||
      !SHA256.test(source.fixtureSha256) ||
      typeof source.derivedBy !== 'string'
    ) {
      throw new RangeError('source digest or path is malformed');
    }
  }
  if (!Array.isArray(input.rows) || input.rows.length === 0) throw new RangeError('rows must be a non-empty list');
  const seen = new Set<string>();
  for (const raw of input.rows) {
    const row = validateRow(raw);
    if (seen.has(row.id)) throw new RangeError(`duplicate row: ${row.id}`);
    seen.add(row.id);
  }
  if (
    !Array.isArray(input.reference) ||
    input.reference.length === 0 ||
    input.reference.some((line) => typeof line !== 'string')
  ) {
    throw new RangeError('reference must name at least one source');
  }
  if (!Array.isArray(input.notes) || input.notes.some((line) => typeof line !== 'string')) {
    throw new RangeError('notes must be a list of strings');
  }
}

function categoryOf(rows: readonly CoverageCeilingRow[], category: CoverageCategory): CoverageCeilingCategory {
  const selected = rows.filter((row) => row.category === category);
  const complete = selected.filter((row) => row.missing === 0);
  const missing = selected.filter((row) => row.missing > 0);
  const completeCorrect = complete.filter((row) => row.correct).length;
  const missingCorrect = missing.filter((row) => row.correct).length;
  const completeAccuracy = complete.length === 0 ? 0 : round4(completeCorrect / complete.length);
  const missingAccuracy = missing.length === 0 ? 0 : round4(missingCorrect / missing.length);
  const expectedMissingCorrect = round4(missing.length * completeAccuracy);
  return {
    category,
    n: selected.length,
    completeRows: complete.length,
    completeCorrect,
    completeAccuracy,
    missingRows: missing.length,
    missingCorrect,
    missingAccuracy,
    expectedMissingCorrect,
    deltaCorrect: round4(expectedMissingCorrect - missingCorrect),
    deltaPp: missing.length === 0 ? 0 : round4((completeAccuracy - missingAccuracy) * 100),
  };
}

function readingsOf(rows: readonly CoverageCeilingRow[]): CoverageCeilingReadings {
  const categories = COVERAGE_CATEGORIES.map((category) => categoryOf(rows, category));
  const baseCorrect = rows.filter((row) => row.correct).length;
  const baseAccuracy = round4(baseCorrect / rows.length);
  const projectedCorrect = round4(
    categories.reduce((sum, entry) => sum + entry.completeCorrect + entry.expectedMissingCorrect, 0),
  );
  const projectedAccuracy = round4(projectedCorrect / rows.length);
  return {
    n: rows.length,
    baseCorrect,
    baseAccuracy,
    projectedCorrect,
    projectedAccuracy,
    gainCorrect: round4(projectedCorrect - baseCorrect),
    gainPp: round4((projectedAccuracy - baseAccuracy) * 100),
    sotaReferenceAccuracy: COVERAGE_CEILING_CONFIG.sotaReferenceAccuracy,
    gapToSotaPp: round4((COVERAGE_CEILING_CONFIG.sotaReferenceAccuracy - projectedAccuracy) * 100),
    categories,
  };
}

function verdictsOf(readings: CoverageCeilingReadings, rows: readonly CoverageCeilingRow[]): CoverageCeilingVerdicts {
  const missingRows = rows.filter((row) => row.missing > 0).length;
  const projectedRows = readings.categories.reduce((sum, entry) => sum + entry.missingRows, 0);
  const checks = {
    rowsAligned: readings.n === COVERAGE_CEILING_CONFIG.splitTasks,
    baseMatchesRecordedScore: readings.baseCorrect === 1047 && readings.baseAccuracy === 0.5272,
    everyMissingRowProjected: missingRows === projectedRows && missingRows > 0,
    projectedCeilingAboveBase: readings.projectedAccuracy > readings.baseAccuracy,
    projectedGainBelowFivePoints: readings.gainPp < COVERAGE_CEILING_CONFIG.maxProjectedGainPp,
    projectedCeilingBelowSixtyPercent: readings.projectedAccuracy < 0.6,
    projectionBelowSotaReference: readings.projectedAccuracy < readings.sotaReferenceAccuracy,
  };
  return { ...checks, replicationVerified: Object.values(checks).every((value) => value === true) };
}

export function buildCoverageCeilingGate(
  input: CoverageCeilingInput,
  expectedSha: string,
): MemoryCoverageCeilingRecord {
  validateCoverageCeilingInput(input, expectedSha);
  const readings = readingsOf(input.rows);
  return {
    schema: COVERAGE_CEILING_SCHEMA,
    metric: input.metric ?? COVERAGE_CEILING_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: validateConfig(input.config),
    sources: input.sources,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings, input.rows),
    reference: input.reference,
    notes: input.notes,
    limitations: COVERAGE_CEILING_LIMITATIONS,
  };
}

export function checkCoverageCeilingGate(
  record: MemoryCoverageCeilingRecord,
  input: CoverageCeilingInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildCoverageCeilingGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-coverage-ceiling: the record does not recompute from its inputs');
  }
}

export function memoryCoverageCeilingLines(record: MemoryCoverageCeilingRecord): string[] {
  const readings = record.readings;
  const lines = [
    `[memory-coverage-ceiling] n=${String(readings.n)} baseCorrect=${String(readings.baseCorrect)} baseAccuracy=${readings.baseAccuracy.toFixed(4)} projectedCorrect=${String(readings.projectedCorrect)} projectedAccuracy=${readings.projectedAccuracy.toFixed(4)} gainPp=${readings.gainPp.toFixed(4)} sota=${readings.sotaReferenceAccuracy.toFixed(4)} gapToSotaPp=${readings.gapToSotaPp.toFixed(4)}`,
    ...readings.categories.map(
      (entry) =>
        `[memory-coverage-ceiling] cat${String(entry.category)} n=${String(entry.n)} complete=${String(entry.completeRows)} completeCorrect=${String(entry.completeCorrect)} completeAccuracy=${entry.completeAccuracy.toFixed(4)} missingRows=${String(entry.missingRows)} missingAccuracy=${entry.missingAccuracy.toFixed(4)} expectedMissingCorrect=${entry.expectedMissingCorrect.toFixed(4)} deltaCorrect=${entry.deltaCorrect.toFixed(4)} deltaPp=${entry.deltaPp.toFixed(4)}`,
    ),
  ];
  const verdicts = record.verdicts;
  lines.push(
    `[memory-coverage-ceiling] verdicts rowsAligned=${String(verdicts.rowsAligned)} baseMatchesRecordedScore=${String(verdicts.baseMatchesRecordedScore)} everyMissingRowProjected=${String(verdicts.everyMissingRowProjected)} projectedCeilingAboveBase=${String(verdicts.projectedCeilingAboveBase)} projectedGainBelowFivePoints=${String(verdicts.projectedGainBelowFivePoints)} projectedCeilingBelowSixtyPercent=${String(verdicts.projectedCeilingBelowSixtyPercent)} projectionBelowSotaReference=${String(verdicts.projectionBelowSotaReference)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export { sha256Hex as coverageCeilingSha256 };
