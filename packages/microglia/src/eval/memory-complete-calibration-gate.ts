/**
 * R391 — complete-evidence calibration by stratum: a zero-call probe of where a pack that carries
 * every annotated gold unit still answers wrong.
 *
 * ## The question this closes
 *
 * R388 measured that accuracy rises steeply with evidence coverage: LongMemEval-S answers 0.9643
 * when the pack carries every annotated gold unit against 0.2438 when it is partial, LoCoMo 0.7353
 * against 0.3673. That reading stops at the lane total. It leaves a question a calibration reading
 * has to ask: **given complete evidence, is the remaining error flat across question types or highly
 * stratified?** If it is flat, a single answer prompt would do; if it is stratified, the answer step
 * is the next bottleneck inside the complete-evidence regime and a per-type answer policy is the
 * lever.
 *
 * This gate re-slices the committed R388 rows — the coverage of every answerable task joined to its
 * recorded correctness — by lane and stratum, and reports where complete evidence still loses:
 * accuracy-complete per stratum, the stratum that is most confident (highest complete accuracy) and
 * least confident, how much of all remaining error is still a complete-but-wrong answer, and how
 * concentrated complete coverage itself is in one stratum.
 *
 * It makes no model, embedding or network call and re-derives every number from the committed R388
 * fixture bytes (itself derived from the R384 full records and the official full fixtures).
 */
import { createHash } from 'node:crypto';
import { MA_LME_STRATA, MA_LOCOMO_STRATA, maRound4 } from './memory-availability-gate.js';

export const COMPLETE_CALIBRATION_GATE_SCHEMA = 'microglia.memory-complete-calibration-gate/1';
export const COMPLETE_CALIBRATION_GATE_METRIC =
  'memory-calibration@complete-accuracy-by-stratum/1';

export const CC_LANES = ['longmemeval-s', 'locomo10'] as const;
export type CcLane = (typeof CC_LANES)[number];

export const CC_COVERAGES = ['complete', 'partial', 'none'] as const;
export type CcCoverage = (typeof CC_COVERAGES)[number];

export type CcRow = {
  readonly lane: CcLane;
  readonly stratum: string;
  readonly answerable: boolean;
  readonly coverage: CcCoverage;
  readonly correct: boolean;
};

export type CcSource = {
  readonly lane: CcLane;
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type CcInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly sources: readonly CcSource[];
  readonly rows: readonly CcRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type CcCoverageReading = {
  readonly n: number;
  readonly correct: number;
  readonly accuracy: number | null;
  /** Share of the lane's answerable rows this coverage band holds. */
  readonly share: number;
};

export type CcStratumReading = {
  readonly n: number;
  readonly correct: number;
  readonly accuracy: number;
  readonly complete: number;
  readonly completeCorrect: number;
  readonly completeWrong: number;
  readonly completeShare: number;
  /** Null when the stratum has no complete row; a whole number of hundredths is reported as a number. */
  readonly accuracyComplete: number | null;
  readonly accuracyPartial: number | null;
  readonly accuracyNone: number | null;
  /** (accuracyComplete - accuracy) * 100, null when the stratum has no complete row. */
  readonly calibrationGapPp: number | null;
};

export type CcLaneReading = {
  readonly lane: CcLane;
  readonly n: number;
  readonly correct: number;
  readonly accuracy: number;
  readonly wrong: number;
  readonly complete: number;
  readonly completeShare: number;
  readonly completeCorrect: number;
  readonly completeWrong: number;
  readonly accuracyComplete: number | null;
  /** completeWrong / complete, null when the lane has no complete row. */
  readonly completeWrongShare: number | null;
  /** completeWrong / wrong, null when the lane has no wrong row. */
  readonly completeWrongOfAllWrong: number | null;
  readonly coverage: Readonly<Record<CcCoverage, CcCoverageReading>>;
  readonly strata: Readonly<Record<string, CcStratumReading>>;
  /** Raw counts of complete rows in the three single-session strata, summed. */
  readonly singleSessionComplete: number;
  readonly highestCompleteStratum: string | null;
  readonly lowestCompleteStratum: string | null;
};

export type CcVerdict = {
  readonly lmeCompleteAboveOverall: boolean;
  readonly lmeCompleteNearCeiling: boolean;
  readonly lmeCompleteWrongBelowTenth: boolean;
  readonly lmeCompleteAbovePartial: boolean;
  readonly lmeKnowledgeUpdateNoComplete: boolean;
  readonly lmeMultiSessionCompleteBelowTenthShare: boolean;
  readonly lmeCompleteMostlySingleSession: boolean;
  readonly locomoCompleteAboveOverall: boolean;
  readonly locomoCompleteWrongAboveQuarter: boolean;
  readonly locomoCompleteWrongOfAllWrongAboveThird: boolean;
  readonly locomoSingleHopHighestComplete: boolean;
  readonly locomoOpenDomainCompleteBelowHalf: boolean;
  readonly locomoMultiHopCompleteBelowSixty: boolean;
  readonly locomoTemporalCompleteBelowSixtyFive: boolean;
  readonly locomoCompleteAbovePartial: boolean;
  readonly locomoCompleteAboveNone: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryCompleteCalibrationRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly sources: readonly CcSource[];
  readonly lanes: Readonly<Record<CcLane, CcLaneReading>>;
  readonly verdicts: CcVerdict;
  readonly dimensions: readonly { readonly name: string; readonly status: string; readonly reason: string }[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

const SINGLE_SESSION_STRATA = [
  'single-session-user',
  'single-session-assistant',
  'single-session-preference',
] as const;

export function ccSha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function accuracyOf(rows: readonly CcRow[]): number | null {
  if (rows.length === 0) return null;
  return maRound4(rows.filter((row) => row.correct).length / rows.length);
}

function coverageReading(rows: readonly CcRow[], coverage: CcCoverage): CcCoverageReading {
  const band = rows.filter((row) => row.coverage === coverage);
  return {
    n: band.length,
    correct: band.filter((row) => row.correct).length,
    accuracy: accuracyOf(band),
    share: maRound4(band.length / rows.length),
  };
}

function stratumReading(rows: readonly CcRow[]): CcStratumReading {
  const complete = rows.filter((row) => row.coverage === 'complete');
  const completeCorrect = complete.filter((row) => row.correct).length;
  const accuracy = maRound4(rows.filter((row) => row.correct).length / rows.length);
  const accuracyComplete = accuracyOf(complete);
  return {
    n: rows.length,
    correct: rows.filter((row) => row.correct).length,
    accuracy,
    complete: complete.length,
    completeCorrect,
    completeWrong: complete.length - completeCorrect,
    completeShare: maRound4(complete.length / rows.length),
    accuracyComplete,
    accuracyPartial: accuracyOf(rows.filter((row) => row.coverage === 'partial')),
    accuracyNone: accuracyOf(rows.filter((row) => row.coverage === 'none')),
    calibrationGapPp:
      accuracyComplete === null ? null : maRound4((accuracyComplete - accuracy) * 100),
  };
}

function laneReading(rows: readonly CcRow[], lane: CcLane, strataIds: readonly string[]): CcLaneReading {
  const answerable = rows.filter((row) => row.lane === lane && row.answerable);
  if (answerable.length === 0) throw new RangeError(`lane '${lane}' has no answerable rows`);
  const coverage: Record<CcCoverage, CcCoverageReading> = {
    complete: coverageReading(answerable, 'complete'),
    partial: coverageReading(answerable, 'partial'),
    none: coverageReading(answerable, 'none'),
  };
  const strata: Record<string, CcStratumReading> = {};
  for (const stratum of strataIds) {
    const stratumRows = answerable.filter((row) => row.stratum === stratum);
    if (stratumRows.length > 0) strata[stratum] = stratumReading(stratumRows);
  }
  let highest: string | null = null;
  let lowest: string | null = null;
  for (const [name, reading] of Object.entries(strata)) {
    if (reading.accuracyComplete === null) continue;
    if (highest === null || reading.accuracyComplete > strata[highest]!.accuracyComplete!) highest = name;
    if (lowest === null || reading.accuracyComplete < strata[lowest]!.accuracyComplete!) lowest = name;
  }
  const complete = coverage.complete;
  const correct = answerable.filter((row) => row.correct).length;
  const wrong = answerable.length - correct;
  const completeWrong = complete.n - complete.correct;
  return {
    lane,
    n: answerable.length,
    correct,
    accuracy: maRound4(correct / answerable.length),
    wrong,
    complete: complete.n,
    completeShare: complete.share,
    completeCorrect: complete.correct,
    completeWrong,
    accuracyComplete: complete.accuracy,
    completeWrongShare: complete.n === 0 ? null : maRound4(completeWrong / complete.n),
    completeWrongOfAllWrong: wrong === 0 ? null : maRound4(completeWrong / wrong),
    coverage,
    strata,
    singleSessionComplete: SINGLE_SESSION_STRATA.reduce(
      (sum, stratum) => sum + (strata[stratum]?.complete ?? 0),
      0,
    ),
    highestCompleteStratum: highest,
    lowestCompleteStratum: lowest,
  };
}

function validateRows(rows: unknown): CcRow[] {
  if (!Array.isArray(rows) || rows.length === 0) throw new RangeError('rows must be a non-empty list');
  for (const [index, raw] of rows.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`row ${index} must be an object`);
    const row = raw as Record<string, unknown>;
    if (!(CC_LANES as readonly string[]).includes(String(row['lane']))) {
      throw new RangeError(`row ${index} has unknown lane '${String(row['lane'])}'`);
    }
    const allowed = row['lane'] === 'longmemeval-s' ? MA_LME_STRATA : MA_LOCOMO_STRATA;
    if (!allowed.includes(String(row['stratum']) as never)) {
      throw new RangeError(`row ${index} has unknown stratum '${String(row['stratum'])}'`);
    }
    if (typeof row['answerable'] !== 'boolean') throw new RangeError(`row ${index}.answerable must be a boolean`);
    if (typeof row['correct'] !== 'boolean') throw new RangeError(`row ${index}.correct must be a boolean`);
    if (!(CC_COVERAGES as readonly string[]).includes(String(row['coverage']))) {
      throw new RangeError(`row ${index} has unknown coverage '${String(row['coverage'])}'`);
    }
  }
  return rows as CcRow[];
}

function validateSources(sources: unknown): CcSource[] {
  if (!Array.isArray(sources) || sources.length === 0) {
    throw new RangeError('sources must be a non-empty list');
  }
  for (const [index, raw] of sources.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`source ${index} must be an object`);
    const source = raw as Record<string, unknown>;
    if (!(CC_LANES as readonly string[]).includes(String(source['lane']))) {
      throw new RangeError(`source ${index} has unknown lane '${String(source['lane'])}'`);
    }
    for (const field of ['record', 'recordSha256', 'fixture', 'fixtureSha256', 'derivedBy'] as const) {
      if (typeof source[field] !== 'string' || (source[field] as string).length === 0) {
        throw new RangeError(`source ${index}.${field} must be a non-empty string`);
      }
    }
  }
  return sources as CcSource[];
}

function requireStrings(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${name} must be a list of strings`);
  }
  return value as string[];
}

export function validateCompleteCalibrationInput(input: unknown): void {
  if (input === null || typeof input !== 'object') throw new RangeError('input must be an object');
  const value = input as Record<string, unknown>;
  if (value['schema'] !== COMPLETE_CALIBRATION_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${COMPLETE_CALIBRATION_GATE_SCHEMA}`);
  }
  if (value['metric'] !== undefined && (typeof value['metric'] !== 'string' || value['metric'].length === 0)) {
    throw new RangeError('metric must be a non-empty string when present');
  }
  const source = value['source'] as Record<string, unknown> | undefined;
  if (source === undefined || typeof source !== 'object' || source === null) {
    throw new RangeError('source must be an object');
  }
  if (typeof source['path'] !== 'string' || source['path'].length === 0) {
    throw new RangeError('source.path must be a non-empty string');
  }
  if (typeof source['sha256'] !== 'string' || source['sha256'].length === 0) {
    throw new RangeError('source.sha256 must be a non-empty string');
  }
  validateSources(value['sources']);
  if (!CC_LANES.every((lane) => (value['sources'] as CcSource[]).some((s) => s.lane === lane))) {
    throw new RangeError('sources must include every lane');
  }
  validateRows(value['rows']);
  requireStrings(value['reference'], 'reference');
  requireStrings(value['notes'], 'notes');
}

function greater(a: number | null, b: number | null): boolean {
  return a !== null && b !== null && a > b;
}

function below(a: number | null, threshold: number): boolean {
  return a !== null && a < threshold;
}

function atLeast(a: number | null, threshold: number): boolean {
  return a !== null && a >= threshold;
}

function stratumAccuracyComplete(reading: CcLaneReading, stratum: string): number | null {
  return reading.strata[stratum]?.accuracyComplete ?? null;
}

export function buildMemoryCompleteCalibrationGate(input: CcInput): MemoryCompleteCalibrationRecord {
  validateCompleteCalibrationInput(input);
  const lanes: Readonly<Record<CcLane, CcLaneReading>> = {
    'longmemeval-s': laneReading(input.rows, 'longmemeval-s', MA_LME_STRATA),
    locomo10: laneReading(input.rows, 'locomo10', MA_LOCOMO_STRATA),
  };
  const lme = lanes['longmemeval-s'];
  const locomo = lanes.locomo10;
  const lmeMulti = lme.strata['multi-session'];
  const lmeSingleSessionShare = lme.complete === 0 ? null : maRound4(lme.singleSessionComplete / lme.complete);
  const checks = {
    lmeCompleteAboveOverall: greater(lme.accuracyComplete, lme.accuracy),
    lmeCompleteNearCeiling: atLeast(lme.accuracyComplete, 0.95),
    lmeCompleteWrongBelowTenth: below(lme.completeWrongShare, 0.1),
    lmeCompleteAbovePartial: greater(lme.accuracyComplete, lme.coverage.partial.accuracy),
    lmeKnowledgeUpdateNoComplete: (lme.strata['knowledge-update']?.complete ?? 0) === 0,
    lmeMultiSessionCompleteBelowTenthShare: lmeMulti !== undefined && lmeMulti.completeShare < 0.1,
    lmeCompleteMostlySingleSession: lmeSingleSessionShare !== null && lmeSingleSessionShare > 0.9,
    locomoCompleteAboveOverall: greater(locomo.accuracyComplete, locomo.accuracy),
    locomoCompleteWrongAboveQuarter: atLeast(locomo.completeWrongShare, 0.25),
    locomoCompleteWrongOfAllWrongAboveThird: greater(locomo.completeWrongOfAllWrong, 1 / 3),
    locomoSingleHopHighestComplete: locomo.highestCompleteStratum === 'single-hop',
    locomoOpenDomainCompleteBelowHalf: below(stratumAccuracyComplete(locomo, 'open-domain'), 0.5),
    locomoMultiHopCompleteBelowSixty: below(stratumAccuracyComplete(locomo, 'multi-hop'), 0.6),
    locomoTemporalCompleteBelowSixtyFive: below(stratumAccuracyComplete(locomo, 'temporal-reasoning'), 0.65),
    locomoCompleteAbovePartial: greater(locomo.accuracyComplete, locomo.coverage.partial.accuracy),
    locomoCompleteAboveNone: greater(locomo.accuracyComplete, locomo.coverage.none.accuracy),
  };
  const verdicts: CcVerdict = {
    ...checks,
    replicationVerified: Object.values(checks).every((value) => value === true),
  };
  return {
    schema: COMPLETE_CALIBRATION_GATE_SCHEMA,
    metric: input.metric ?? COMPLETE_CALIBRATION_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    sources: input.sources,
    lanes,
    verdicts,
    dimensions: [
      {
        name: 'coverage-accuracy',
        status: 'measured',
        reason: 'answerable rows split by annotated gold-unit coverage and joined to recorded correctness',
      },
      {
        name: 'stratum-calibration',
        status: 'measured',
        reason: 'accuracy with complete evidence per question stratum, and its gap against the stratum overall accuracy',
      },
      {
        name: 'complete-residual',
        status: 'measured',
        reason: 'share of complete packs that still answer wrong, and their share of all wrong answers',
      },
      {
        name: 'concentration',
        status: 'measured',
        reason: 'where complete coverage itself occurs and which stratum carries the highest complete accuracy',
      },
      {
        name: 'on-policy',
        status: 'not-comparable',
        reason: 'a per-stratum answer policy or a refusal threshold changes the prompt and the paid cost and needs a dispatch',
      },
    ],
    reference: input.reference,
    notes: input.notes,
    limitations: [
      'Rows are the R388 evidence-coverage rows: coverage is the share of annotated gold units whose ids appear in the recorded pack, never a claim about which passage answers the question.',
      'Correctness is the recorded R384 judgement (longmemeval-s official judge prompt; locomo10 token F1 at 0.5); a graded lane can put a boundary answer in either class.',
      'Stratum labels are the benchmark annotations; LongMemEval-S complete coverage falls almost only inside single-session strata, so its stratum-complete cells outside those are empty rather than good.',
      'LoCoMo has no complete-evidence reading of the adversarial stratum (no gold answer) and 446 unanswerable rows; both stay outside the answerable totals.',
      'The gate reads committed record bytes and makes no model, embedding or network call; no new paid lane was run for it.',
    ],
  };
}

export function checkMemoryCompleteCalibrationGate(
  record: MemoryCompleteCalibrationRecord,
  input: CcInput,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryCompleteCalibrationGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-complete-calibration: the record does not recompute from its inputs');
  }
}

export function memoryCompleteCalibrationGateLines(record: MemoryCompleteCalibrationRecord): string[] {
  const lines: string[] = [`metric: ${record.metric}`];
  for (const lane of CC_LANES) {
    const reading = record.lanes[lane];
    lines.push(
      `lane ${lane}: n=${String(reading.n)} correct=${String(reading.correct)} (${String(
        reading.accuracy,
      )}) complete=${String(reading.complete)} (${String(reading.completeShare)}) accComplete=${String(
        reading.accuracyComplete,
      )} completeWrong=${String(reading.completeWrong)} (${String(reading.completeWrongShare)}) wrongOfWrong=${String(
        reading.completeWrongOfAllWrong,
      )}`,
    );
    for (const coverage of CC_COVERAGES) {
      const band = reading.coverage[coverage];
      lines.push(
        `  coverage ${coverage}: n=${String(band.n)} correct=${String(band.correct)} accuracy=${String(
          band.accuracy,
        )} share=${String(band.share)}`,
      );
    }
    for (const [stratum, row] of Object.entries(reading.strata)) {
      lines.push(
        `  stratum ${stratum}: n=${String(row.n)} complete=${String(row.complete)} (${String(
          row.completeShare,
        )}) accComplete=${String(row.accuracyComplete)} accuracy=${String(row.accuracy)} gapPp=${String(
          row.calibrationGapPp,
        )}`,
      );
    }
    lines.push(
      `  highestComplete=${String(reading.highestCompleteStratum)} lowestComplete=${String(
        reading.lowestCompleteStratum,
      )} singleSessionComplete=${String(reading.singleSessionComplete)}`,
    );
  }
  for (const [name, value] of Object.entries(record.verdicts)) {
    if (name === 'replicationVerified') continue;
    lines.push(`verdict ${name}: ${String(value)}`);
  }
  lines.push(`replicationVerified: ${String(record.verdicts.replicationVerified)}`);
  return lines;
}
