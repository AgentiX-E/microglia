/**
 * R406 — LoCoMo citation recall: which official evidence turns does the recorded window pack carry,
 * and what do the missing ones look like?
 *
 * ## Why this gate exists
 *
 * R392 scores the LoCoMo default window arm at 1,047/1,986 and R401/R404 push the adversarial
 * stratum; the next question is retrieval rather than reading. Every LoCoMo question carries the
 * official evidence turn ids (`D#:#`) that answer it. The committed R392 packs are the exact packs
 * the arm rendered, so this gate can check model-free which cited turns appear in each pack, how
 * accuracy splits between rows with complete citations and rows missing at least one, and — for
 * the missing citations that map to an official conversation turn — whether that turn shares a
 * content stem with the question or is spoken by the participant the question names.
 *
 * The multi-hop stratum (category 1) is the sharpest consumer: questions combine facts from
 * several turns, so a pack that drops one cited turn can hold the wording of the question and miss
 * the bridge. The readings price the gap on that stratum and profile the missing turns: a missing
 * turn with zero question-term overlap cannot be recovered by expanding the same lexical query,
 * and one spoken by the named participant rules out a speaker-attribution fix as the explanation.
 *
 * ## What it is not
 *
 * Citation presence reads the rendered marker ids (`[D#:# @ ...]`), not whether the model used the
 * turn; a present citation is not a claim that the model attended to it. The accuracy split is an
 * observational contrast on the recorded replies, not a causal effect: a question whose citations
 * are scattered across sessions may be harder for that reason alone. The derived characterisations
 * are diagnostics of missing citations, not a proposed retriever; a graph or bridge-walking arm is
 * a separate candidate that must be measured on its own.
 */
import { createHash } from 'node:crypto';

export const CITATION_GATE_SCHEMA = 'microglia.memory-locomo-citation-gate/1';
export const CITATION_GATE_METRIC = 'memory-locomo-citation@evidence-recall/1';

export type CitationConfig = {
  readonly lane: 'locomo10';
  readonly arm: string;
  readonly splitTasks: number;
  readonly overlapFloor: number;
  readonly zeroOverlapShareFloor: number;
  readonly namedSpeakerShareFloor: number;
  readonly accuracyGapFloorPp: number;
};

export const CITATION_CONFIG: CitationConfig = {
  lane: 'locomo10',
  arm: 'cortex-notes-window-stem-concise-time',
  splitTasks: 1986,
  overlapFloor: 0.8,
  zeroOverlapShareFloor: 0.6,
  namedSpeakerShareFloor: 0.8,
  accuracyGapFloorPp: 10,
};

export const CITATION_LIMITATIONS: readonly string[] = [
  'citation presence reads rendered marker ids only and does not claim the model attended to a present turn or ignored a missing one',
  'the accuracy contrast between rows with complete and missing citations is observational, not a causal effect of the missing turn',
  'turn characterisation only covers missing citations whose id maps to a turn in the official conversation; citations without a matching turn count in the missing total and in neither characterisation',
  'the gate makes no model or embedding call and does not propose or measure a retriever; a bridge-walking arm is a separate candidate',
];

const SHA256 = /^[0-9a-f]{64}$/;
export const CITATION_CATEGORIES = [1, 2, 3, 4, 5] as const;
export type CitationCategory = (typeof CITATION_CATEGORIES)[number];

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

export type CitationRow = {
  readonly id: string;
  readonly category: CitationCategory;
  readonly adversarial: boolean;
  readonly correct: boolean;
  readonly cited: number;
  readonly present: number;
  readonly missing: number;
  readonly missingZeroOverlap: number;
  readonly missingNamedSpeaker: number;
};

export type CitationSource = {
  readonly arm: string;
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type CitationInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: CitationConfig;
  readonly sources: readonly CitationSource[];
  readonly rows: readonly CitationRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type CitationTotals = {
  readonly cited: number;
  readonly present: number;
  readonly missing: number;
  readonly recall: number;
};

export type CitationCategoryReading = {
  readonly category: CitationCategory;
  readonly n: number;
  readonly correct: number;
  readonly accuracy: number;
  readonly cited: number;
  readonly present: number;
  readonly missing: number;
  readonly recall: number;
  readonly rowsWithMissing: number;
  readonly accuracyWithMissing: number;
  readonly accuracyComplete: number;
  readonly accuracyGapPp: number;
};

export type CitationMultihop = {
  readonly n: number;
  readonly rowsWithMissing: number;
  readonly missingShare: number;
  readonly cited: number;
  readonly present: number;
  readonly missing: number;
  readonly recall: number;
  readonly missingZeroOverlap: number;
  readonly missingNamedSpeaker: number;
  readonly zeroOverlapShare: number;
  readonly namedSpeakerShare: number;
};

export type CitationReadings = {
  readonly n: number;
  readonly citations: CitationTotals;
  readonly categories: readonly CitationCategoryReading[];
  readonly multihop: CitationMultihop;
};

export type CitationVerdicts = {
  readonly everyRowLabelled: boolean;
  readonly splitSizeMatchesOfficial: boolean;
  readonly citationCountsConsistent: boolean;
  readonly majorityCitationsPresent: boolean;
  readonly multihopRecallBelowSevenTenths: boolean;
  readonly openDomainRecallBelowHalf: boolean;
  readonly multihopMissingRowsAboveHalf: boolean;
  readonly missingRowsAccuracyBelowComplete: boolean;
  readonly missingAccuracyGapAboveTenPoints: boolean;
  readonly missingEvidenceMostlyUnrelated: boolean;
  readonly missingEvidenceNamesParticipant: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryCitationGateRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: CitationConfig;
  readonly sources: readonly CitationSource[];
  readonly rows: readonly CitationRow[];
  readonly readings: CitationReadings;
  readonly verdicts: CitationVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function validateConfig(raw: unknown): CitationConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (
    value['lane'] !== CITATION_CONFIG.lane ||
    typeof value['arm'] !== 'string' ||
    value['arm'] === '' ||
    value['splitTasks'] !== CITATION_CONFIG.splitTasks ||
    value['overlapFloor'] !== CITATION_CONFIG.overlapFloor ||
    value['zeroOverlapShareFloor'] !== CITATION_CONFIG.zeroOverlapShareFloor ||
    value['namedSpeakerShareFloor'] !== CITATION_CONFIG.namedSpeakerShareFloor ||
    value['accuracyGapFloorPp'] !== CITATION_CONFIG.accuracyGapFloorPp
  ) {
    throw new RangeError('config does not match the registered citation-gate constants');
  }
  return { ...(value as unknown as CitationConfig) };
}

function validateRow(raw: unknown): CitationRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  const id = requireString(value['id'], 'row.id');
  const category = value['category'];
  if (typeof category !== 'number' || !CITATION_CATEGORIES.includes(category as CitationCategory)) {
    throw new RangeError(`row ${id}.category must be 1..5`);
  }
  if (typeof value['adversarial'] !== 'boolean' || typeof value['correct'] !== 'boolean') {
    throw new RangeError(`row ${id} must carry adversarial and correct booleans`);
  }
  for (const count of ['cited', 'present', 'missing', 'missingZeroOverlap', 'missingNamedSpeaker'] as const) {
    if (!isNonNegativeInteger(value[count])) throw new RangeError(`row ${id}.${count} must be a non-negative integer`);
  }
  const cited = value['cited'] as number;
  const present = value['present'] as number;
  const missing = value['missing'] as number;
  if (present > cited || missing > cited) throw new RangeError(`row ${id} counts exceed cited`);
  if ((value['missingZeroOverlap'] as number) > missing || (value['missingNamedSpeaker'] as number) > missing) {
    throw new RangeError(`row ${id} missing characterisation exceeds missing`);
  }
  return {
    id,
    category: category as CitationCategory,
    adversarial: value['adversarial'],
    correct: value['correct'],
    cited,
    present,
    missing,
    missingZeroOverlap: value['missingZeroOverlap'] as number,
    missingNamedSpeaker: value['missingNamedSpeaker'] as number,
  };
}

export function validateCitationInput(input: CitationInput, expectedSha: string): void {
  if (input.schema !== CITATION_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${CITATION_GATE_SCHEMA}`);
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
  if (!Array.isArray(input.reference) || input.reference.length === 0 || input.reference.some((s) => typeof s !== 'string')) {
    throw new RangeError('reference must name at least one source');
  }
  if (!Array.isArray(input.notes) || input.notes.some((s) => typeof s !== 'string')) {
    throw new RangeError('notes must be a list of strings');
  }
}

function accuracyOf(correct: number, n: number): number {
  return n === 0 ? 0 : round4(correct / n);
}

function categoryReading(rows: readonly CitationRow[], category: CitationCategory): CitationCategoryReading {
  const selected = rows.filter((row) => row.category === category);
  const missingRows = selected.filter((row) => row.missing > 0);
  const completeRows = selected.filter((row) => row.missing === 0);
  const cited = selected.reduce((sum, row) => sum + row.cited, 0);
  const present = selected.reduce((sum, row) => sum + row.present, 0);
  const correct = selected.filter((row) => row.correct).length;
  const accuracyWithMissing = accuracyOf(missingRows.filter((row) => row.correct).length, missingRows.length);
  const accuracyComplete = accuracyOf(completeRows.filter((row) => row.correct).length, completeRows.length);
  return {
    category,
    n: selected.length,
    correct,
    accuracy: accuracyOf(correct, selected.length),
    cited,
    present,
    missing: selected.reduce((sum, row) => sum + row.missing, 0),
    recall: cited === 0 ? 0 : round4(present / cited),
    rowsWithMissing: missingRows.length,
    accuracyWithMissing,
    accuracyComplete,
    accuracyGapPp: round4((accuracyComplete - accuracyWithMissing) * 100),
  };
}

function readingsOf(input: CitationInput): CitationReadings {
  const rows = input.rows;
  const cited = rows.reduce((sum, row) => sum + row.cited, 0);
  const present = rows.reduce((sum, row) => sum + row.present, 0);
  const categories = CITATION_CATEGORIES.map((category) => categoryReading(rows, category));
  const multi = rows.filter((row) => row.category === 1);
  const multiMissingRows = multi.filter((row) => row.missing > 0).length;
  const missing = multi.reduce((sum, row) => sum + row.missing, 0);
  const missingZeroOverlap = multi.reduce((sum, row) => sum + row.missingZeroOverlap, 0);
  const missingNamedSpeaker = multi.reduce((sum, row) => sum + row.missingNamedSpeaker, 0);
  const multiCited = multi.reduce((sum, row) => sum + row.cited, 0);
  const multiPresent = multi.reduce((sum, row) => sum + row.present, 0);
  return {
    n: rows.length,
    citations: {
      cited,
      present,
      missing: cited - present,
      recall: cited === 0 ? 0 : round4(present / cited),
    },
    categories,
    multihop: {
      n: multi.length,
      rowsWithMissing: multiMissingRows,
      missingShare: multi.length === 0 ? 0 : round4(multiMissingRows / multi.length),
      cited: multiCited,
      present: multiPresent,
      missing,
      recall: multiCited === 0 ? 0 : round4(multiPresent / multiCited),
      missingZeroOverlap,
      missingNamedSpeaker,
      zeroOverlapShare: missing === 0 ? 0 : round4(missingZeroOverlap / missing),
      namedSpeakerShare: missing === 0 ? 0 : round4(missingNamedSpeaker / missing),
    },
  };
}

function verdictsOf(readings: CitationReadings, rows: readonly CitationRow[]): CitationVerdicts {
  const openDomain = readings.categories.find((entry) => entry.category === 3)!;
  const multiHopCategory = readings.categories.find((entry) => entry.category === 1)!;
  const multi = readings.multihop;
  const checks = {
    everyRowLabelled:
      rows.every((row) => row.adversarial === (row.category === 5)) && readings.n > 0,
    splitSizeMatchesOfficial: readings.n === CITATION_CONFIG.splitTasks,
    citationCountsConsistent: rows.every((row) => row.present + row.missing === row.cited),
    majorityCitationsPresent: readings.citations.recall > CITATION_CONFIG.overlapFloor,
    multihopRecallBelowSevenTenths: multi.recall < 0.7,
    openDomainRecallBelowHalf: openDomain.recall < 0.5,
    multihopMissingRowsAboveHalf: multi.missingShare > 0.5,
    missingRowsAccuracyBelowComplete:
      multiHopCategory.rowsWithMissing > 0 &&
      multiHopCategory.accuracyWithMissing < multiHopCategory.accuracyComplete,
    missingAccuracyGapAboveTenPoints:
      multiHopCategory.rowsWithMissing > 0 &&
      multiHopCategory.accuracyGapPp > CITATION_CONFIG.accuracyGapFloorPp,
    missingEvidenceMostlyUnrelated: multi.zeroOverlapShare > CITATION_CONFIG.zeroOverlapShareFloor,
    missingEvidenceNamesParticipant: multi.namedSpeakerShare > CITATION_CONFIG.namedSpeakerShareFloor,
  };
  return { ...checks, replicationVerified: Object.values(checks).every((value) => value === true) };
}

export function buildMemoryCitationGate(input: CitationInput, expectedSha: string): MemoryCitationGateRecord {
  validateCitationInput(input, expectedSha);
  const readings = readingsOf(input);
  return {
    schema: CITATION_GATE_SCHEMA,
    metric: input.metric ?? CITATION_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: validateConfig(input.config),
    sources: input.sources,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings, input.rows),
    reference: input.reference,
    notes: input.notes,
    limitations: CITATION_LIMITATIONS,
  };
}

export function checkMemoryCitationGate(
  record: MemoryCitationGateRecord,
  input: CitationInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryCitationGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-locomo-citation-gate: the record does not recompute from its inputs');
  }
}

export function memoryCitationLines(record: MemoryCitationGateRecord): string[] {
  const readings = record.readings;
  const lines = [
    `[memory-locomo-citation] n=${String(readings.n)} cited=${String(readings.citations.cited)} present=${String(readings.citations.present)} missing=${String(readings.citations.missing)} recall=${readings.citations.recall.toFixed(4)}`,
    `[memory-locomo-citation] multihop n=${String(readings.multihop.n)} rowsWithMissing=${String(readings.multihop.rowsWithMissing)} missingShare=${readings.multihop.missingShare.toFixed(4)} recall=${readings.multihop.recall.toFixed(4)} missing=${String(readings.multihop.missing)} zeroOverlap=${String(readings.multihop.missingZeroOverlap)} (${readings.multihop.zeroOverlapShare.toFixed(4)}) namedSpeaker=${String(readings.multihop.missingNamedSpeaker)} (${readings.multihop.namedSpeakerShare.toFixed(4)})`,
    ...readings.categories.map(
      (entry) =>
        `[memory-locomo-citation] cat${String(entry.category)} n=${String(entry.n)} accuracy=${entry.accuracy.toFixed(4)} recall=${entry.recall.toFixed(4)} rowsWithMissing=${String(entry.rowsWithMissing)} accuracyWithMissing=${entry.accuracyWithMissing.toFixed(4)} accuracyComplete=${entry.accuracyComplete.toFixed(4)} gapPp=${entry.accuracyGapPp.toFixed(4)}`,
    ),
  ];
  const verdicts = record.verdicts;
  lines.push(
    `[memory-locomo-citation] verdicts everyRowLabelled=${String(verdicts.everyRowLabelled)} splitSizeMatchesOfficial=${String(verdicts.splitSizeMatchesOfficial)} citationCountsConsistent=${String(verdicts.citationCountsConsistent)} majorityCitationsPresent=${String(verdicts.majorityCitationsPresent)} multihopRecallBelowSevenTenths=${String(verdicts.multihopRecallBelowSevenTenths)} openDomainRecallBelowHalf=${String(verdicts.openDomainRecallBelowHalf)} multihopMissingRowsAboveHalf=${String(verdicts.multihopMissingRowsAboveHalf)} missingRowsAccuracyBelowComplete=${String(verdicts.missingRowsAccuracyBelowComplete)} missingAccuracyGapAboveTenPoints=${String(verdicts.missingAccuracyGapAboveTenPoints)} missingEvidenceMostlyUnrelated=${String(verdicts.missingEvidenceMostlyUnrelated)} missingEvidenceNamesParticipant=${String(verdicts.missingEvidenceNamesParticipant)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export { sha256Hex as citationGateSha256 };
