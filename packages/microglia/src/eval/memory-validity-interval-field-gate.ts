/**
 * R405 — write-side validity intervals on rendered packs: the field, the annotation and its bill.
 *
 * ## What R402 left open
 *
 * R402 priced what the two deletion policies would erase: a latest-only validity view retained 314
 * of 401 LongMemEval-S correct answers and 812 of 1,047 LoCoMo answers, an oldest-only view 265 and
 * 803. The interval policy retained every answer because it keeps every note and closes the older
 * note's span instead of deleting it. That gate left the field itself unbuilt: no note carried a
 * validity span and no read saw one.
 *
 * ## What this gate adds
 *
 * `memory/validity-interval.validityFieldsFor` computes a `validFrom` / `validTo` field for every
 * keyed dated note: `validTo` is the next distinct timestamp for the key, or open when the note is
 * the newest. This gate applies that field to the two committed full-split rendered packs: for each
 * question it selects the dated notes sharing `minOverlap` content-word stems with the question
 * (the R402 matcher), treats them as one candidate fact key, annotates each matching note in place
 * with ` [valid_from=...,valid_to=...]`, and leaves every other byte of the pack untouched. No note
 * is dropped, so the pack keeps both the earlier and the later value and the model can see which
 * span each value was current for.
 *
 * The readings are deterministic: how many rows and notes receive a field, how many spans close and
 * how many stay open, whether stripping the annotations restores the input pack byte for byte,
 * whether gold containment is unchanged on every row, and what the annotation adds to the prompt:
 * characters, peak-rate token upper bound and CNY upper bound across both full splits. The cost is
 * a ceiling computed from characters (a token is never more numerous than its characters) at the
 * model's peak miss rate, not a measured bill: this gate dispatches no model.
 *
 * ## What it is not
 *
 * The candidate key is the question's own matching set, because a rendered pack does not carry a
 * store-level fact key; the annotation is a read-side demonstration of the field, not a claim that
 * production writes use one key per question. Whether annotating spans changes accuracy is the
 * paid replay this gate prices and does not run.
 */
import { createHash } from 'node:crypto';
import { CNY_PER_USD } from './memory-lane-dispatch.js';
import { RATE_CARD } from './cost.js';
import { contentWords, lineTimestamp } from '../memory/index.js';
import { stemToken } from '../protocol/index.js';
import {
  formatValidityField,
  validityFieldsFor,
  type ValidityField,
} from '../memory/validity-interval.js';
import { validityNotes, validityQuestionTerms, type ValidityIntervalLane } from './memory-validity-interval-gate.js';

export const VALIDITY_FIELD_SCHEMA = 'microglia.memory-validity-interval-field-gate/1';
export const VALIDITY_FIELD_METRIC = 'memory-validity-interval-field@write-render-cost/1';

export type ValidityFieldConfig = {
  readonly minOverlap: number;
  readonly maxMeanExtraCharsPerRow: number;
  readonly maxExtraCnyUpperBound: number;
};

export const VALIDITY_FIELD_CONFIG: ValidityFieldConfig = {
  minOverlap: 2,
  maxMeanExtraCharsPerRow: 600,
  maxExtraCnyUpperBound: 3,
};

export const VALIDITY_FIELD_LIMITATIONS: readonly string[] = [
  'the candidate key is the question\'s own matching set because a rendered pack carries no store-level fact key; production writes would key each field by the fact the note updates',
  'the annotation adds characters to the prompt and the cost is a peak-rate upper bound computed from those characters, not a measured bill; this gate dispatches no model',
  'gold containment is the normalised gold-string oracle R402 used; paraphrases undercount availability and a coincidental number overcounts it',
  'a rendered line may carry several inline turns; the field is attached to the whole line or note at its leading timestamp, the timestamp the read-side policy reads',
];

const SHA256 = /^[0-9a-f]{64}$/;
const LOCOMO_MARKER = /\[D\d+:\d+ @ [^\]]+\]/g;
const ANNOTATION = /\s\[valid_from=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z,valid_to=(?:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z|open)\]/g;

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

function noteStems(text: string): ReadonlySet<string> {
  return new Set(contentWords(text).map((word) => stemToken(word)));
}

function overlapCount(terms: ReadonlySet<string>, stems: ReadonlySet<string>): number {
  let overlap = 0;
  for (const term of terms) if (stems.has(term)) overlap += 1;
  return overlap;
}

/** Remove the annotation suffixes this gate inserts, restoring the rendered pack byte for byte. */
export function stripValidityAnnotations(annotated: string): string {
  return annotated.replace(ANNOTATION, '');
}

export type AnnotatedPack = {
  readonly annotated: string;
  readonly matchingNotes: number;
  readonly closedIntervals: number;
  readonly openIntervals: number;
};

function fieldCounts(fields: readonly ValidityField[]): Pick<AnnotatedPack, 'closedIntervals' | 'openIntervals'> {
  return {
    closedIntervals: fields.filter((field) => field.validTo !== null).length,
    openIntervals: fields.filter((field) => field.validTo === null).length,
  };
}

/**
 * Annotate the question-matching dated notes of one rendered pack with their validity spans.
 *
 * LongMemEval-S notes are lines starting `- [`; LoCoMo notes are the slices opened by its
 * `[D#:# @ ...]` markers. Notes whose timestamp cannot be parsed are left untouched. Everything not
 * matching the question keeps its bytes and order, and `stripValidityAnnotations(annotated)` equals
 * the input rendered pack for every input.
 */
export function validityFieldAnnotatedPack(
  rendered: string,
  lane: ValidityIntervalLane,
  question: string,
  speakers: readonly string[],
  config: ValidityFieldConfig = VALIDITY_FIELD_CONFIG,
): AnnotatedPack {
  if (!Number.isInteger(config.minOverlap) || config.minOverlap < 1) {
    throw new RangeError('minOverlap must be a positive integer');
  }
  const notes = validityNotes(rendered, lane);
  const terms = validityQuestionTerms(question, speakers);
  const minOverlap = terms.size >= config.minOverlap ? config.minOverlap : Math.max(1, terms.size);
  const matches =
    terms.size === 0
      ? []
      : notes.filter((note) => overlapCount(terms, noteStems(note.text)) >= minOverlap);
  const fields = validityFieldsFor(matches.map((note) => ({ key: 'question', timestamp: note.timestamp, text: note.text })));
  const suffixByNote = new Map<string, string>();
  for (const [index, note] of matches.entries()) {
    const field = fields[index]!;
    suffixByNote.set(
      `${String(note.timestamp)}\u0000${note.text}`,
      ` [${formatValidityField({ validFrom: field.validFrom, validTo: field.validTo })}]`,
    );
  }
  const suffixOf = (timestamp: number, text: string): string | undefined =>
    suffixByNote.get(`${String(timestamp)}\u0000${text}`);
  let annotated = '';
  if (lane === 'longmemeval-s') {
    annotated = rendered
      .split('\n')
      .map((line) => {
        if (!line.startsWith('- [')) return line;
        const timestamp = lineTimestamp(line);
        if (timestamp === null) return line;
        const suffix = suffixOf(timestamp, line);
        return suffix === undefined ? line : `${line}${suffix}`;
      })
      .join('\n');
  } else {
    const markers = [...rendered.matchAll(LOCOMO_MARKER)];
    let cursor = 0;
    for (const [index, marker] of markers.entries()) {
      const start = marker.index! + marker[0].length;
      const next = markers[index + 1];
      const end = next === undefined ? rendered.length : next.index!;
      annotated += rendered.slice(cursor, end);
      cursor = end;
      const timestamp = lineTimestamp(`- ${marker[0]}`);
      if (timestamp === null) continue;
      const noteText = rendered.slice(start, end);
      const suffix = suffixOf(timestamp, noteText);
      if (suffix !== undefined) annotated += suffix;
    }
    annotated += rendered.slice(cursor);
  }
  return {
    annotated,
    matchingNotes: matches.length,
    ...fieldCounts(fields),
  };
}

export type ValidityFieldRow = {
  readonly id: string;
  readonly lane: ValidityIntervalLane;
  readonly group: string;
  readonly adversarial: boolean;
  readonly correctBefore: boolean;
  readonly matchingNotes: number;
  readonly closedIntervals: number;
  readonly openIntervals: number;
  readonly extraChars: number;
  readonly preserved: boolean;
  readonly goldPresentBefore: boolean;
  readonly goldPresentAfter: boolean;
};

export type ValidityFieldSource = {
  readonly lane: ValidityIntervalLane;
  readonly arm: string;
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type ValidityFieldInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ValidityFieldConfig;
  readonly sources: readonly ValidityFieldSource[];
  readonly rows: readonly ValidityFieldRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type ValidityFieldLaneReading = {
  readonly n: number;
  readonly rowsAnnotated: number;
  readonly matchingNotes: number;
  readonly closedIntervals: number;
  readonly openIntervals: number;
  readonly rowsPreserved: number;
  readonly extraChars: number;
  readonly meanExtraCharsPerRow: number;
  readonly goldPresentBefore: number;
  readonly goldPresentAfter: number;
};

export type ValidityFieldCost = {
  readonly extraChars: number;
  readonly extraTokensUpperBound: number;
  readonly peakMissUsdPerMillion: number;
  readonly extraUsdUpperBound: number;
  readonly extraCnyUpperBound: number;
};

export type ValidityFieldReadings = {
  readonly n: number;
  readonly rowsAnnotated: number;
  readonly maxExtraChars: number;
  readonly lanes: Readonly<Record<ValidityIntervalLane, ValidityFieldLaneReading>>;
  readonly cost: ValidityFieldCost;
};

export type ValidityFieldVerdicts = {
  readonly everyRowLabelled: boolean;
  readonly bothLanesAnnotated: boolean;
  readonly everyMatchingNoteFielded: boolean;
  readonly everyRowPreserved: boolean;
  readonly goldRetainedOnEveryRow: boolean;
  readonly openSpanOnEveryAnnotatedRow: boolean;
  readonly meanExtraCharsBelowBudget: boolean;
  readonly costUpperBoundBelowThreeCny: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryValidityFieldRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ValidityFieldConfig;
  readonly sources: readonly ValidityFieldSource[];
  readonly rows: readonly ValidityFieldRow[];
  readonly readings: ValidityFieldReadings;
  readonly verdicts: ValidityFieldVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function validateConfig(raw: unknown): ValidityFieldConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (
    value['minOverlap'] !== VALIDITY_FIELD_CONFIG.minOverlap ||
    value['maxMeanExtraCharsPerRow'] !== VALIDITY_FIELD_CONFIG.maxMeanExtraCharsPerRow ||
    value['maxExtraCnyUpperBound'] !== VALIDITY_FIELD_CONFIG.maxExtraCnyUpperBound
  ) {
    throw new RangeError('config does not match the registered validity-field constants');
  }
  return { ...(value as unknown as ValidityFieldConfig) };
}

function validateRow(raw: unknown): ValidityFieldRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  const id = requireString(value['id'], 'row.id');
  requireString(value['group'], `row ${id}.group`);
  const lane = value['lane'];
  if (lane !== 'longmemeval-s' && lane !== 'locomo10') throw new RangeError(`row ${id}.lane must be a known lane`);
  for (const flag of ['adversarial', 'correctBefore', 'preserved', 'goldPresentBefore', 'goldPresentAfter'] as const) {
    if (typeof value[flag] !== 'boolean') throw new RangeError(`row ${id}.${flag} must be a boolean`);
  }
  for (const count of ['matchingNotes', 'closedIntervals', 'openIntervals', 'extraChars'] as const) {
    if (!isNonNegativeInteger(value[count])) throw new RangeError(`row ${id}.${count} must be a non-negative integer`);
  }
  return {
    id,
    lane,
    group: value['group'] as string,
    adversarial: value['adversarial'] as boolean,
    correctBefore: value['correctBefore'] as boolean,
    matchingNotes: value['matchingNotes'] as number,
    closedIntervals: value['closedIntervals'] as number,
    openIntervals: value['openIntervals'] as number,
    extraChars: value['extraChars'] as number,
    preserved: value['preserved'] as boolean,
    goldPresentBefore: value['goldPresentBefore'] as boolean,
    goldPresentAfter: value['goldPresentAfter'] as boolean,
  };
}

export function validateValidityFieldInput(input: ValidityFieldInput, expectedSha: string): void {
  if (input.schema !== VALIDITY_FIELD_SCHEMA) {
    throw new RangeError(`schema must be ${VALIDITY_FIELD_SCHEMA}`);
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
      typeof source.arm !== 'string' ||
      typeof source.record !== 'string' ||
      !SHA256.test(source.recordSha256) ||
      typeof source.fixture !== 'string' ||
      !SHA256.test(source.fixtureSha256) ||
      typeof source.derivedBy !== 'string'
    ) {
      throw new RangeError('source digest or path is malformed');
    }
  }
  if (!Array.isArray(input.rows) || input.rows.length === 0) {
    throw new RangeError('rows must be a non-empty list');
  }
  const seen = new Set<string>();
  for (const raw of input.rows) {
    const row = validateRow(raw);
    if (seen.has(row.id)) throw new RangeError(`duplicate row: ${row.id}`);
    seen.add(row.id);
  }
}

function laneReadingOf(rows: readonly ValidityFieldRow[], lane: ValidityIntervalLane): ValidityFieldLaneReading {
  const selected = rows.filter((row) => row.lane === lane);
  const matchingNotes = selected.reduce((sum, row) => sum + row.matchingNotes, 0);
  const extraChars = selected.reduce((sum, row) => sum + row.extraChars, 0);
  return {
    n: selected.length,
    rowsAnnotated: selected.filter((row) => row.matchingNotes > 0).length,
    matchingNotes,
    closedIntervals: selected.reduce((sum, row) => sum + row.closedIntervals, 0),
    openIntervals: selected.reduce((sum, row) => sum + row.openIntervals, 0),
    rowsPreserved: selected.filter((row) => row.preserved).length,
    extraChars,
    meanExtraCharsPerRow: selected.length === 0 ? 0 : round4(extraChars / selected.length),
    goldPresentBefore: selected.filter((row) => row.goldPresentBefore).length,
    goldPresentAfter: selected.filter((row) => row.goldPresentAfter).length,
  };
}

function readingsOf(input: ValidityFieldInput): ValidityFieldReadings {
  const rows = input.rows;
  const extraChars = rows.reduce((sum, row) => sum + row.extraChars, 0);
  const peakMissUsdPerMillion = RATE_CARD.bands.peak.miss;
  const extraUsdUpperBound = round4((extraChars / 1_000_000) * peakMissUsdPerMillion);
  return {
    n: rows.length,
    rowsAnnotated: rows.filter((row) => row.matchingNotes > 0).length,
    maxExtraChars: rows.reduce((max, row) => Math.max(max, row.extraChars), 0),
    lanes: {
      'longmemeval-s': laneReadingOf(rows, 'longmemeval-s'),
      locomo10: laneReadingOf(rows, 'locomo10'),
    },
    cost: {
      extraChars,
      extraTokensUpperBound: extraChars,
      peakMissUsdPerMillion,
      extraUsdUpperBound,
      extraCnyUpperBound: round4(extraUsdUpperBound * CNY_PER_USD),
    },
  };
}

function verdictsOf(readings: ValidityFieldReadings, rows: readonly ValidityFieldRow[]): ValidityFieldVerdicts {
  const longmem = readings.lanes['longmemeval-s'];
  const locomo = readings.lanes.locomo10;
  const annotatedRows = rows.filter((row) => row.matchingNotes > 0);
  const checks = {
    everyRowLabelled:
      rows.every((row) => row.adversarial === (row.lane === 'locomo10' && row.group === 'cat5')) &&
      readings.n > 0,
    bothLanesAnnotated: longmem.matchingNotes > 0 && locomo.matchingNotes > 0,
    everyMatchingNoteFielded: rows.every((row) => row.closedIntervals + row.openIntervals === row.matchingNotes),
    everyRowPreserved: longmem.rowsPreserved === longmem.n && locomo.rowsPreserved === locomo.n,
    goldRetainedOnEveryRow: rows.every((row) => row.goldPresentBefore === row.goldPresentAfter),
    openSpanOnEveryAnnotatedRow: annotatedRows.every((row) => row.openIntervals > 0),
    meanExtraCharsBelowBudget:
      longmem.meanExtraCharsPerRow <= VALIDITY_FIELD_CONFIG.maxMeanExtraCharsPerRow &&
      locomo.meanExtraCharsPerRow <= VALIDITY_FIELD_CONFIG.maxMeanExtraCharsPerRow,
    costUpperBoundBelowThreeCny:
      readings.cost.extraCnyUpperBound <= VALIDITY_FIELD_CONFIG.maxExtraCnyUpperBound,
  };
  return { ...checks, replicationVerified: Object.values(checks).every((value) => value === true) };
}

export function buildMemoryValidityFieldGate(
  input: ValidityFieldInput,
  expectedSha: string,
): MemoryValidityFieldRecord {
  validateValidityFieldInput(input, expectedSha);
  const readings = readingsOf(input);
  return {
    schema: VALIDITY_FIELD_SCHEMA,
    metric: input.metric ?? VALIDITY_FIELD_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: validateConfig(input.config),
    sources: input.sources,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings, input.rows),
    reference: input.reference,
    notes: input.notes,
    limitations: VALIDITY_FIELD_LIMITATIONS,
  };
}

export function checkMemoryValidityFieldGate(
  record: MemoryValidityFieldRecord,
  input: ValidityFieldInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryValidityFieldGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-validity-interval-field-gate: the record does not recompute from its inputs');
  }
}

export function memoryValidityFieldLines(record: MemoryValidityFieldRecord): string[] {
  const readings = record.readings;
  const longmem = readings.lanes['longmemeval-s'];
  const locomo = readings.lanes.locomo10;
  const lines = [
    `[memory-validity-interval-field] n=${String(readings.n)} rowsAnnotated=${String(readings.rowsAnnotated)} maxExtraChars=${String(readings.maxExtraChars)}`,
    `[memory-validity-interval-field] longmemeval-s n=${String(longmem.n)} rowsAnnotated=${String(longmem.rowsAnnotated)} matchingNotes=${String(longmem.matchingNotes)} closed=${String(longmem.closedIntervals)} open=${String(longmem.openIntervals)} preserved=${String(longmem.rowsPreserved)} meanExtraCharsPerRow=${longmem.meanExtraCharsPerRow.toFixed(4)} gold=${String(longmem.goldPresentBefore)}->${String(longmem.goldPresentAfter)}`,
    `[memory-validity-interval-field] locomo10 n=${String(locomo.n)} rowsAnnotated=${String(locomo.rowsAnnotated)} matchingNotes=${String(locomo.matchingNotes)} closed=${String(locomo.closedIntervals)} open=${String(locomo.openIntervals)} preserved=${String(locomo.rowsPreserved)} meanExtraCharsPerRow=${locomo.meanExtraCharsPerRow.toFixed(4)} gold=${String(locomo.goldPresentBefore)}->${String(locomo.goldPresentAfter)}`,
    `[memory-validity-interval-field] cost extraChars=${String(readings.cost.extraChars)} extraTokensUpperBound=${String(readings.cost.extraTokensUpperBound)} peakMissUsdPerMillion=${readings.cost.peakMissUsdPerMillion.toFixed(2)} extraUsdUpperBound=${readings.cost.extraUsdUpperBound.toFixed(4)} extraCnyUpperBound=${readings.cost.extraCnyUpperBound.toFixed(4)}`,
  ];
  const verdicts = record.verdicts;
  lines.push(
    `[memory-validity-interval-field] verdicts everyRowLabelled=${String(verdicts.everyRowLabelled)} bothLanesAnnotated=${String(verdicts.bothLanesAnnotated)} everyMatchingNoteFielded=${String(verdicts.everyMatchingNoteFielded)} everyRowPreserved=${String(verdicts.everyRowPreserved)} goldRetainedOnEveryRow=${String(verdicts.goldRetainedOnEveryRow)} openSpanOnEveryAnnotatedRow=${String(verdicts.openSpanOnEveryAnnotatedRow)} meanExtraCharsBelowBudget=${String(verdicts.meanExtraCharsBelowBudget)} costUpperBoundBelowThreeCny=${String(verdicts.costUpperBoundBelowThreeCny)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export { sha256Hex as validityFieldSha256 };
