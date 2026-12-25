/**
 * R415 — raw-evidence availability vs the governed memory pack on LoCoMo.
 *
 * ## Why this gate exists
 *
 * R392 scored the default LoCoMo window arm at 1,047/1,986 = 0.5272, and R413 raised the staged
 * policy to 1,208/1,986 = 0.6083 while leaving 778 errors. R385 measured gold availability inside
 * the rendered pack only; that cannot separate "the evidence was never selected or normalised"
 * from "the evidence was in the pack and the reader missed it". This gate measures the same
 * lexical gold-answer availability over three substrates on all 1,986 rows:
 *
 *   1. **pack** - the governed rendered pack the arm actually saw, with resolved absolute dates,
 *      speaker labels and window selection;
 *   2. **rawEvidence** - the official evidence turns only, as written in the source transcript,
 *      with relative time expressions intact;
 *   3. **rawTranscript** - the whole raw official conversation, including image captions.
 *
 * It then prices each substrate as an oracle upper bound (a wrong row whose gold tokens are
 * available becomes correct) and intersects availability with the residual errors of the staged
 * read policy. The governance-marker contrast is the temporal slice: relative-time evidence rows
 * lock the difference between raw text (where "yesterday" carries no date) and the governed pack
 * (where the session timestamp resolves it to an absolute date). No model, embedding or network
 * call is made.
 *
 * ## What it is not
 *
 * Availability is a lexical token-overlap floor (Porter stems of content words at a fixed 0.5
 * threshold), not a claim that a reader would answer correctly from it; rows whose official
 * answer has no content words (single digits) are counted as goldless. The oracle is a headroom
 * bound for choosing the next mechanism, not an achievable accuracy or a proposed retriever.
 */
import { createHash } from 'node:crypto';

export const RAW_EVIDENCE_GATE_SCHEMA = 'microglia.memory-locomo-raw-evidence-gate/1';
export const RAW_EVIDENCE_GATE_METRIC = 'memory-locomo-raw-evidence@governance-contrast/1';

export type RawEvidenceConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly splitTasks: number;
  readonly availabilityThreshold: number;
  readonly baseCorrect: number;
  readonly finalCorrect: number;
  readonly sotaReferenceAccuracy: number;
};

export const RAW_EVIDENCE_CONFIG: RawEvidenceConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  splitTasks: 1986,
  availabilityThreshold: 0.5,
  baseCorrect: 1047,
  finalCorrect: 1208,
  sotaReferenceAccuracy: 0.947,
};

export const RAW_EVIDENCE_LIMITATIONS: readonly string[] = [
  'availability is a lexical content-stem overlap floor at the declared 0.5 threshold, not a reader accuracy or a proposed retriever',
  'official answers without content words (single-character numeric answers) count as goldless and cannot be available in any substrate',
  'the oracle promotes every wrong row with available gold tokens to correct; it is a substrate headroom bound, not an achievable arm',
  'the SOTA accuracy is an externally reported reference registered for the gap reading and is not re-measured; no model, embedding or network call is made',
];

const SHA256 = /^[0-9a-f]{64}$/;
export const RAW_EVIDENCE_SOURCES = ['pack', 'rawEvidence', 'rawTranscript'] as const;
export type RawEvidenceSourceName = (typeof RAW_EVIDENCE_SOURCES)[number];
export const RAW_EVIDENCE_CATEGORIES = [1, 2, 3, 4, 5] as const;
export type RawEvidenceCategory = (typeof RAW_EVIDENCE_CATEGORIES)[number];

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

function requireBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${label} must be boolean`);
  return value;
}

function requireNonNegativeInteger(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer`);
  }
  return value;
}

export type RawEvidenceRow = {
  readonly id: string;
  readonly category: RawEvidenceCategory;
  readonly adversarial: boolean;
  readonly baseCorrect: boolean;
  readonly finalCorrect: boolean;
  readonly citationMissing: boolean;
  readonly goldTerms: number;
  readonly packHits: number;
  readonly rawEvidenceHits: number;
  readonly rawTranscriptHits: number;
  readonly relativeEvidence: boolean;
  readonly packTurns: number;
  readonly datedTurns: number;
};

export type RawEvidenceSource = {
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type RawEvidenceInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: RawEvidenceConfig;
  readonly sources: readonly RawEvidenceSource[];
  readonly rows: readonly RawEvidenceRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type RawEvidenceAvailability = {
  readonly source: RawEvidenceSourceName;
  readonly goldRows: number;
  readonly availableRows: number;
  readonly availability: number;
  readonly availableCorrect: number;
  readonly availableAccuracy: number;
  readonly oracleCorrect: number;
  readonly oracleAccuracy: number;
  readonly headroomPp: number;
  readonly onlyRows: number;
};

export type RawEvidenceCategoryReading = {
  readonly category: RawEvidenceCategory;
  readonly n: number;
  readonly goldRows: number;
  readonly packAvailable: number;
  readonly rawEvidenceAvailable: number;
  readonly rawTranscriptAvailable: number;
  readonly finalCorrect: number;
};

export type RawEvidenceGovernance = {
  readonly relativeRows: number;
  readonly packAvailableAmongRelative: number;
  readonly rawEvidenceAvailableAmongRelative: number;
  readonly rawTranscriptAvailableAmongRelative: number;
  readonly packTurns: number;
  readonly datedTurns: number;
  readonly markerCoverage: number;
};

export type RawEvidenceResidual = {
  readonly finalErrors: number;
  readonly goldlessErrors: number;
  readonly packAvailableErrors: number;
  readonly rawEvidenceAvailableErrors: number;
  readonly anyAvailableErrors: number;
  readonly noneAvailableErrors: number;
};

export type RawEvidenceReadings = {
  readonly n: number;
  readonly baseCorrect: number;
  readonly baseAccuracy: number;
  readonly finalCorrect: number;
  readonly finalAccuracy: number;
  readonly sotaReferenceAccuracy: number;
  readonly gapToSotaPp: number;
  readonly availability: readonly RawEvidenceAvailability[];
  readonly packOnlyRows: number;
  readonly rawEvidenceOnlyRows: number;
  readonly rawTranscriptOnlyRows: number;
  readonly combinedOracleCorrect: number;
  readonly combinedOracleAccuracy: number;
  readonly combinedHeadroomPp: number;
  readonly categories: readonly RawEvidenceCategoryReading[];
  readonly governance: RawEvidenceGovernance;
  readonly residual: RawEvidenceResidual;
};

export type RawEvidenceVerdicts = {
  readonly rowsAligned: boolean;
  readonly baseMatchesRecordedScore: boolean;
  readonly finalMatchesStagedGate: boolean;
  readonly packAvailabilityAboveRawEvidence: boolean;
  readonly temporalPackLiftPositive: boolean;
  readonly packOnlyRowsPositive: boolean;
  readonly rawEvidenceAddsNoRows: boolean;
  readonly rawTranscriptAddsRows: boolean;
  readonly combinedOracleAboveFinal: boolean;
  readonly mostResidualErrorsAvailable: boolean;
  readonly governanceMarkersComplete: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryRawEvidenceRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: RawEvidenceConfig;
  readonly sources: readonly RawEvidenceSource[];
  readonly rows: readonly RawEvidenceRow[];
  readonly readings: RawEvidenceReadings;
  readonly verdicts: RawEvidenceVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function validateConfig(raw: unknown): RawEvidenceConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (
    value['lane'] !== RAW_EVIDENCE_CONFIG.lane ||
    value['arm'] !== RAW_EVIDENCE_CONFIG.arm ||
    value['splitTasks'] !== RAW_EVIDENCE_CONFIG.splitTasks ||
    value['availabilityThreshold'] !== RAW_EVIDENCE_CONFIG.availabilityThreshold ||
    value['baseCorrect'] !== RAW_EVIDENCE_CONFIG.baseCorrect ||
    value['finalCorrect'] !== RAW_EVIDENCE_CONFIG.finalCorrect ||
    value['sotaReferenceAccuracy'] !== RAW_EVIDENCE_CONFIG.sotaReferenceAccuracy
  ) {
    throw new RangeError('config does not match the registered raw-evidence constants');
  }
  return { ...(value as unknown as RawEvidenceConfig) };
}

function validateRow(raw: unknown): RawEvidenceRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  const id = requireString(value['id'], 'row.id');
  const category = value['category'];
  if (typeof category !== 'number' || !RAW_EVIDENCE_CATEGORIES.includes(category as RawEvidenceCategory)) {
    throw new RangeError(`row ${id}.category must be 1..5`);
  }
  const adversarial = requireBoolean(value['adversarial'], `row ${id}.adversarial`);
  const baseCorrect = requireBoolean(value['baseCorrect'], `row ${id}.baseCorrect`);
  const finalCorrect = requireBoolean(value['finalCorrect'], `row ${id}.finalCorrect`);
  const citationMissing = requireBoolean(value['citationMissing'], `row ${id}.citationMissing`);
  const relativeEvidence = requireBoolean(value['relativeEvidence'], `row ${id}.relativeEvidence`);
  const goldTerms = requireNonNegativeInteger(value['goldTerms'], `row ${id}.goldTerms`);
  const packHits = requireNonNegativeInteger(value['packHits'], `row ${id}.packHits`);
  const rawEvidenceHits = requireNonNegativeInteger(value['rawEvidenceHits'], `row ${id}.rawEvidenceHits`);
  const rawTranscriptHits = requireNonNegativeInteger(value['rawTranscriptHits'], `row ${id}.rawTranscriptHits`);
  const packTurns = requireNonNegativeInteger(value['packTurns'], `row ${id}.packTurns`);
  const datedTurns = requireNonNegativeInteger(value['datedTurns'], `row ${id}.datedTurns`);
  for (const [label, hits] of [
    ['packHits', packHits],
    ['rawEvidenceHits', rawEvidenceHits],
    ['rawTranscriptHits', rawTranscriptHits],
  ] as const) {
    if (hits > goldTerms) throw new RangeError(`row ${id}.${label} exceeds goldTerms`);
  }
  if (datedTurns > packTurns) throw new RangeError(`row ${id}.datedTurns exceeds packTurns`);
  return {
    id,
    category: category as RawEvidenceCategory,
    adversarial,
    baseCorrect,
    finalCorrect,
    citationMissing,
    goldTerms,
    packHits,
    rawEvidenceHits,
    rawTranscriptHits,
    relativeEvidence,
    packTurns,
    datedTurns,
  };
}

export function validateRawEvidenceInput(input: RawEvidenceInput, expectedSha: string): void {
  if (input.schema !== RAW_EVIDENCE_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${RAW_EVIDENCE_GATE_SCHEMA}`);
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
      source.record.length === 0 ||
      !SHA256.test(source.recordSha256) ||
      typeof source.fixture !== 'string' ||
      source.fixture.length === 0 ||
      !SHA256.test(source.fixtureSha256) ||
      typeof source.derivedBy !== 'string' ||
      source.derivedBy.length === 0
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

function hitsOf(row: RawEvidenceRow, source: RawEvidenceSourceName): number {
  if (source === 'pack') return row.packHits;
  if (source === 'rawEvidence') return row.rawEvidenceHits;
  return row.rawTranscriptHits;
}

function available(row: RawEvidenceRow, source: RawEvidenceSourceName): boolean {
  if (row.goldTerms === 0) return false;
  return hitsOf(row, source) / row.goldTerms >= RAW_EVIDENCE_CONFIG.availabilityThreshold;
}

function availabilityOf(
  rows: readonly RawEvidenceRow[],
  source: RawEvidenceSourceName,
): RawEvidenceAvailability {
  const others = RAW_EVIDENCE_SOURCES.filter((name) => name !== source);
  const goldRows = rows.filter((row) => row.goldTerms > 0).length;
  const selected = rows.filter((row) => available(row, source));
  const availableCorrect = selected.filter((row) => row.finalCorrect).length;
  const oracleCorrect = rows.filter((row) => row.finalCorrect || available(row, source)).length;
  const onlyRows = selected.filter((row) => others.every((other) => !available(row, other))).length;
  return {
    source,
    goldRows,
    availableRows: selected.length,
    availability: goldRows === 0 ? 0 : round4(selected.length / goldRows),
    availableCorrect,
    availableAccuracy: selected.length === 0 ? 0 : round4(availableCorrect / selected.length),
    oracleCorrect,
    oracleAccuracy: round4(oracleCorrect / rows.length),
    headroomPp: round4((oracleCorrect / rows.length - rows.filter((row) => row.finalCorrect).length / rows.length) * 100),
    onlyRows,
  };
}

function categoryOf(rows: readonly RawEvidenceRow[], category: RawEvidenceCategory): RawEvidenceCategoryReading {
  const selected = rows.filter((row) => row.category === category);
  return {
    category,
    n: selected.length,
    goldRows: selected.filter((row) => row.goldTerms > 0).length,
    packAvailable: selected.filter((row) => available(row, 'pack')).length,
    rawEvidenceAvailable: selected.filter((row) => available(row, 'rawEvidence')).length,
    rawTranscriptAvailable: selected.filter((row) => available(row, 'rawTranscript')).length,
    finalCorrect: selected.filter((row) => row.finalCorrect).length,
  };
}

function governanceOf(rows: readonly RawEvidenceRow[]): RawEvidenceGovernance {
  const relative = rows.filter((row) => row.relativeEvidence);
  const packTurns = rows.reduce((sum, row) => sum + row.packTurns, 0);
  const datedTurns = rows.reduce((sum, row) => sum + row.datedTurns, 0);
  return {
    relativeRows: relative.length,
    packAvailableAmongRelative: relative.filter((row) => available(row, 'pack')).length,
    rawEvidenceAvailableAmongRelative: relative.filter((row) => available(row, 'rawEvidence')).length,
    rawTranscriptAvailableAmongRelative: relative.filter((row) => available(row, 'rawTranscript')).length,
    packTurns,
    datedTurns,
    markerCoverage: packTurns === 0 ? 0 : round4(datedTurns / packTurns),
  };
}

function residualOf(rows: readonly RawEvidenceRow[]): RawEvidenceResidual {
  const errors = rows.filter((row) => !row.finalCorrect);
  const anyAvailable = errors.filter(
    (row) => available(row, 'pack') || available(row, 'rawEvidence') || available(row, 'rawTranscript'),
  );
  return {
    finalErrors: errors.length,
    goldlessErrors: errors.filter((row) => row.goldTerms === 0).length,
    packAvailableErrors: errors.filter((row) => available(row, 'pack')).length,
    rawEvidenceAvailableErrors: errors.filter((row) => available(row, 'rawEvidence')).length,
    anyAvailableErrors: anyAvailable.length,
    noneAvailableErrors: errors.length - anyAvailable.length,
  };
}

function readingsOf(rows: readonly RawEvidenceRow[]): RawEvidenceReadings {
  const baseCorrect = rows.filter((row) => row.baseCorrect).length;
  const finalCorrect = rows.filter((row) => row.finalCorrect).length;
  const availability = RAW_EVIDENCE_SOURCES.map((source) => availabilityOf(rows, source));
  const combinedCorrect = rows.filter(
    (row) =>
      row.finalCorrect ||
      available(row, 'pack') ||
      available(row, 'rawEvidence') ||
      available(row, 'rawTranscript'),
  ).length;
  const baseAccuracy = round4(baseCorrect / rows.length);
  const finalAccuracy = round4(finalCorrect / rows.length);
  return {
    n: rows.length,
    baseCorrect,
    baseAccuracy,
    finalCorrect,
    finalAccuracy,
    sotaReferenceAccuracy: RAW_EVIDENCE_CONFIG.sotaReferenceAccuracy,
    gapToSotaPp: round4((RAW_EVIDENCE_CONFIG.sotaReferenceAccuracy - finalAccuracy) * 100),
    availability,
    packOnlyRows: availability.find((entry) => entry.source === 'pack')!.onlyRows,
    rawEvidenceOnlyRows: availability.find((entry) => entry.source === 'rawEvidence')!.onlyRows,
    rawTranscriptOnlyRows: availability.find((entry) => entry.source === 'rawTranscript')!.onlyRows,
    combinedOracleCorrect: combinedCorrect,
    combinedOracleAccuracy: round4(combinedCorrect / rows.length),
    combinedHeadroomPp: round4(((combinedCorrect - finalCorrect) / rows.length) * 100),
    categories: RAW_EVIDENCE_CATEGORIES.map((category) => categoryOf(rows, category)),
    governance: governanceOf(rows),
    residual: residualOf(rows),
  };
}

function verdictsOf(readings: RawEvidenceReadings): RawEvidenceVerdicts {
  const pack = readings.availability.find((entry) => entry.source === 'pack')!;
  const rawEvidence = readings.availability.find((entry) => entry.source === 'rawEvidence')!;
  const checks = {
    rowsAligned: readings.n === RAW_EVIDENCE_CONFIG.splitTasks,
    baseMatchesRecordedScore: readings.baseCorrect === RAW_EVIDENCE_CONFIG.baseCorrect,
    finalMatchesStagedGate:
      readings.finalCorrect === RAW_EVIDENCE_CONFIG.finalCorrect &&
      readings.finalAccuracy === round4(RAW_EVIDENCE_CONFIG.finalCorrect / RAW_EVIDENCE_CONFIG.splitTasks),
    packAvailabilityAboveRawEvidence: pack.availableRows > rawEvidence.availableRows,
    temporalPackLiftPositive:
      readings.governance.relativeRows > 0 &&
      readings.governance.packAvailableAmongRelative > readings.governance.rawEvidenceAvailableAmongRelative,
    packOnlyRowsPositive: readings.packOnlyRows > 0,
    rawEvidenceAddsNoRows: readings.rawEvidenceOnlyRows === 0,
    rawTranscriptAddsRows: readings.rawTranscriptOnlyRows > 0,
    combinedOracleAboveFinal: readings.combinedOracleCorrect > readings.finalCorrect,
    mostResidualErrorsAvailable:
      readings.residual.finalErrors > 0 &&
      readings.residual.anyAvailableErrors * 2 > readings.residual.finalErrors,
    governanceMarkersComplete:
      readings.governance.packTurns > 0 && readings.governance.datedTurns === readings.governance.packTurns,
  };
  return { ...checks, replicationVerified: Object.values(checks).every((value) => value === true) };
}

export function buildRawEvidenceGate(input: RawEvidenceInput, expectedSha: string): MemoryRawEvidenceRecord {
  validateRawEvidenceInput(input, expectedSha);
  const readings = readingsOf(input.rows);
  return {
    schema: RAW_EVIDENCE_GATE_SCHEMA,
    metric: input.metric ?? RAW_EVIDENCE_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: validateConfig(input.config),
    sources: input.sources,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings),
    reference: input.reference,
    notes: input.notes,
    limitations: RAW_EVIDENCE_LIMITATIONS,
  };
}

export function checkRawEvidenceGate(
  record: MemoryRawEvidenceRecord,
  input: RawEvidenceInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildRawEvidenceGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-raw-evidence: the record does not recompute from its inputs');
  }
}

export function rawEvidenceGateLines(record: MemoryRawEvidenceRecord): string[] {
  const readings = record.readings;
  const availabilityLine = readings.availability
    .map(
      (entry) =>
        `${entry.source}=${String(entry.availableRows)}/${String(entry.goldRows)}(${entry.availability.toFixed(4)}) oracle=${String(entry.oracleCorrect)}(${entry.oracleAccuracy.toFixed(4)}) headroomPp=${entry.headroomPp.toFixed(2)} only=${String(entry.onlyRows)}`,
    )
    .join(' ');
  const categoryLine = readings.categories
    .map(
      (entry) =>
        `cat${String(entry.category)}=n${String(entry.n)}/gold${String(entry.goldRows)}/pack${String(entry.packAvailable)}/rawEv${String(entry.rawEvidenceAvailable)}/rawTr${String(entry.rawTranscriptAvailable)}/correct${String(entry.finalCorrect)}`,
    )
    .join(' ');
  const governance = readings.governance;
  const residual = readings.residual;
  const verdicts = record.verdicts;
  return [
    `[memory-raw-evidence] n=${String(readings.n)} baseCorrect=${String(readings.baseCorrect)} baseAccuracy=${readings.baseAccuracy.toFixed(4)} finalCorrect=${String(readings.finalCorrect)} finalAccuracy=${readings.finalAccuracy.toFixed(4)} sota=${readings.sotaReferenceAccuracy.toFixed(4)} gapToSotaPp=${readings.gapToSotaPp.toFixed(4)}`,
    `[memory-raw-evidence] availability threshold=${record.config.availabilityThreshold.toFixed(2)} ${availabilityLine} combinedOracle=${String(readings.combinedOracleCorrect)}(${readings.combinedOracleAccuracy.toFixed(4)}) combinedHeadroomPp=${readings.combinedHeadroomPp.toFixed(2)}`,
    `[memory-raw-evidence] categories ${categoryLine}`,
    `[memory-raw-evidence] governance relativeRows=${String(governance.relativeRows)} packAmongRelative=${String(governance.packAvailableAmongRelative)} rawEvidenceAmongRelative=${String(governance.rawEvidenceAvailableAmongRelative)} rawTranscriptAmongRelative=${String(governance.rawTranscriptAvailableAmongRelative)} turns=${String(governance.packTurns)} datedTurns=${String(governance.datedTurns)} markerCoverage=${governance.markerCoverage.toFixed(4)}`,
    `[memory-raw-evidence] residual errors=${String(residual.finalErrors)} goldless=${String(residual.goldlessErrors)} packAvailable=${String(residual.packAvailableErrors)} rawEvidenceAvailable=${String(residual.rawEvidenceAvailableErrors)} anyAvailable=${String(residual.anyAvailableErrors)} none=${String(residual.noneAvailableErrors)}`,
    `[memory-raw-evidence] verdicts rowsAligned=${String(verdicts.rowsAligned)} baseMatchesRecordedScore=${String(verdicts.baseMatchesRecordedScore)} finalMatchesStagedGate=${String(verdicts.finalMatchesStagedGate)} packAvailabilityAboveRawEvidence=${String(verdicts.packAvailabilityAboveRawEvidence)} temporalPackLiftPositive=${String(verdicts.temporalPackLiftPositive)} packOnlyRowsPositive=${String(verdicts.packOnlyRowsPositive)} rawEvidenceAddsNoRows=${String(verdicts.rawEvidenceAddsNoRows)} rawTranscriptAddsRows=${String(verdicts.rawTranscriptAddsRows)} combinedOracleAboveFinal=${String(verdicts.combinedOracleAboveFinal)} mostResidualErrorsAvailable=${String(verdicts.mostResidualErrorsAvailable)} governanceMarkersComplete=${String(verdicts.governanceMarkersComplete)} replicationVerified=${String(verdicts.replicationVerified)}`,
  ];
}

export { sha256Hex as rawEvidenceSha256 };
