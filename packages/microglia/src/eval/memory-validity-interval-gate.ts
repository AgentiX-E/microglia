/**
 * R402 — write-side validity intervals: what would invalidation delete?
 *
 * ## Why this gate exists
 *
 * The R393/R395/R397 read-side results show that a temporal memory has to keep both poles of an
 * updated fact: the past question needs the earlier value and the current question needs the later
 * one, and a frame at read time decides between them. A write-side validity interval is the other
 * half of that design: every fact carries the span it was true for, a later write closes the older
 * span instead of deleting it, and a read can ask for the value valid at a time. EverOS's Foresight
 * cells and Zep/Graphiti's bitemporal edges are built this way.
 *
 * Before adding a write-side field, this gate measures the cost of the policy it replaces. The
 * cheapest write-side "update" is invalidation by deletion: keep the latest dated note that matches
 * a question's terms, or the oldest, and drop the rest. On the two committed full-split records
 * (LongMemEval-S R395, 500 tasks; LoCoMo R392, 1,986 questions) this gate reads every rendered
 * pack, parses its dated notes, and compares the two deletion policies with the interval policy
 * that keeps all notes and closes their spans.
 *
 * For a question the gate finds the dated notes that share at least `minOverlap` content-word stems
 * with the question, tags whether the normalised gold string appears in any of them, and marks
 * whether the newest / oldest dated matching note still carries it. A gold found only in an older
 * note is what a latest-only invalidation erases; a gold found only in a newer note is what an
 * oldest-only replay erases. The retained-accuracy numbers are ceilings: an erased gold is assumed
 * to cost the recorded correct answer, while dropping the other notes is assumed to change nothing.
 *
 * ## What it is not
 *
 * The gate makes no model, embedding or network call. It does not decide an answer or simulate a
 * read rerun; it prices what deletion can remove before any read policy runs. The window arm
 * renders several turns per line and the gate reads the leading timestamp of each line, the same
 * timestamp the read-side polarity policy reads. Gold containment is the lexical oracle R393 used:
 * paraphrases undercount availability and a coincidental number overcounts it.
 */
import { createHash } from 'node:crypto';
import { contentWords, lineTimestamp } from '../memory/index.js';
import { stemToken } from '../protocol/index.js';
import { valueMatches } from './memory-time-polarity-gate.js';

export const VALIDITY_INTERVAL_SCHEMA = 'microglia.memory-validity-interval-gate/1';
export const VALIDITY_INTERVAL_METRIC = 'memory-validity-interval@write-deletion-cost/1';

export type ValidityIntervalConfig = {
  readonly minOverlap: number;
};

export const VALIDITY_INTERVAL_CONFIG: ValidityIntervalConfig = { minOverlap: 2 };

export const VALIDITY_INTERVAL_LANES = ['longmemeval-s', 'locomo10'] as const;
export type ValidityIntervalLane = (typeof VALIDITY_INTERVAL_LANES)[number];

export const VALIDITY_INTERVAL_LIMITATIONS: readonly string[] = [
  'the retained-accuracy numbers are ceilings: an erased gold is assumed to cost the recorded correct answer and removing the other notes is assumed to change nothing else',
  'gold containment is a lexical oracle on the normalised gold string; paraphrases undercount availability and a coincidental number overcounts it',
  'a rendered line may carry several inline turns; the gate reads the leading timestamp of the line, the same timestamp the read-side polarity policy reads',
  'the gate prices write-side deletion policies against the recorded R395 and R392 packs and does not rerun a model on a validity-annotated prompt',
];

const SHA256 = /^[0-9a-f]{64}$/;
function digitEnd(text: string, from: number): number {
  let index = from;
  while (text.charCodeAt(index) >= 48 && text.charCodeAt(index) <= 57) index += 1;
  return index;
}

type LocomoMarkerSpan = { readonly start: number; readonly end: number };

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
    spans.push({ start: open, end: close + 1 });
    cursor = close + 1;
  }
  return spans;
}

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

function requireDigest(value: unknown, label: string): string {
  if (typeof value !== 'string' || !SHA256.test(value)) throw new RangeError(`${label} must be a sha256 hex digest`);
  return value;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** One dated note recovered from a rendered pack. */
export type ValidityNote = {
  readonly timestamp: number;
  readonly text: string;
};

/**
 * Split a rendered pack into its dated notes.
 *
 * LongMemEval renders one note per line (`- [YYYY/MM/DD ...] (id) role: text`). LoCoMo renders its
 * turns in one stream of `[D#:# @ ...] speaker: text` markers, so each marker opens a note whose
 * timestamp is the marker's own. Lines and markers without a parseable timestamp are left out; the
 * gate counts only notes a read policy could order by date.
 */
export function validityNotes(rendered: string, lane: ValidityIntervalLane): readonly ValidityNote[] {
  if (lane === 'longmemeval-s') {
    const notes: ValidityNote[] = [];
    for (const line of rendered.split('\n')) {
      if (!line.startsWith('- [')) continue;
      const timestamp = lineTimestamp(line);
      if (timestamp !== null) notes.push({ timestamp, text: line });
    }
    return notes;
  }
  const markers = locomoMarkerSpans(rendered);
  const notes: ValidityNote[] = [];
  for (const [index, marker] of markers.entries()) {
    const timestamp = lineTimestamp(`- ${rendered.slice(marker.start, marker.end)}`);
    if (timestamp === null) continue;
    const start = marker.end;
    const next = markers[index + 1];
    const end = next === undefined ? rendered.length : next.start;
    notes.push({ timestamp, text: rendered.slice(start, end) });
  }
  return notes;
}

function noteStems(text: string): ReadonlySet<string> {
  return new Set(contentWords(text).map((word) => stemToken(word)));
}

/** The distinct content-word stems a question asks about, with participant names removed. */
export function validityQuestionTerms(question: string, speakers: readonly string[]): ReadonlySet<string> {
  const speakerStems = new Set(speakers.flatMap((name) => contentWords(name).map((word) => stemToken(word))));
  const terms = new Set<string>();
  for (const word of contentWords(question)) {
    const stem = stemToken(word);
    if (!speakerStems.has(stem)) terms.add(stem);
  }
  return terms;
}

export type ValidityRow = {
  readonly id: string;
  readonly lane: ValidityIntervalLane;
  readonly group: string;
  readonly adversarial: boolean;
  readonly correctBefore: boolean;
  readonly datedNotes: number;
  readonly matchingNotes: number;
  readonly multiDate: boolean;
  readonly goldPresent: boolean;
  readonly goldInLatest: boolean;
  readonly goldInOldest: boolean;
  readonly goldOnlyOlder: boolean;
  readonly goldOnlyNewer: boolean;
};

export type ValidityRowTask = {
  readonly id: string;
  readonly lane: ValidityIntervalLane;
  readonly group: string;
  readonly adversarial: boolean;
  readonly correct: boolean;
  readonly question: string;
  readonly gold: string;
  readonly speakers: readonly string[];
  readonly rendered: string;
  readonly config?: ValidityIntervalConfig;
};

/**
 * The write-deletion readings for one question. `goldOnlyOlder` and `goldOnlyNewer` are defined only
 * when the gold appears in at least one matching note; otherwise all gold flags are false and the
 * row is counted as unavailable under every write policy alike.
 */
export function validityRowOf(task: ValidityRowTask): ValidityRow {
  const config = task.config ?? VALIDITY_INTERVAL_CONFIG;
  if (!Number.isInteger(config.minOverlap) || config.minOverlap < 1) {
    throw new RangeError('minOverlap must be a positive integer');
  }
  const notes = validityNotes(task.rendered, task.lane);
  const terms = validityQuestionTerms(task.question, task.speakers);
  const minOverlap = terms.size >= config.minOverlap ? config.minOverlap : Math.max(1, terms.size);
  const matching = notes.filter((note) => {
    if (terms.size === 0) return false;
    const stems = noteStems(note.text);
    let overlap = 0;
    for (const term of terms) if (stems.has(term)) overlap += 1;
    return overlap >= minOverlap;
  });
  const dates = new Set(matching.map((note) => note.timestamp));
  const goldMatches = matching.filter((note) => valueMatches(note.text, task.gold));
  const goldPresent = goldMatches.length > 0;
  const latestTimestamp = matching.length === 0 ? 0 : Math.max(...matching.map((note) => note.timestamp));
  const oldestTimestamp = matching.length === 0 ? 0 : Math.min(...matching.map((note) => note.timestamp));
  const goldInLatest = goldPresent && matching.some((note) => note.timestamp === latestTimestamp && valueMatches(note.text, task.gold));
  const goldInOldest = goldPresent && matching.some((note) => note.timestamp === oldestTimestamp && valueMatches(note.text, task.gold));
  return {
    id: task.id,
    lane: task.lane,
    group: task.group,
    adversarial: task.adversarial,
    correctBefore: task.correct,
    datedNotes: notes.length,
    matchingNotes: matching.length,
    multiDate: dates.size > 1,
    goldPresent,
    goldInLatest,
    goldInOldest,
    goldOnlyOlder: goldPresent && !goldInLatest,
    goldOnlyNewer: goldPresent && !goldInOldest,
  };
}

export type ValiditySource = {
  readonly lane: ValidityIntervalLane;
  readonly arm: string;
  readonly record: string;
  readonly recordSha256: string;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly derivedBy: string;
};

export type ValidityInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ValidityIntervalConfig;
  readonly sources: readonly ValiditySource[];
  readonly rows: readonly ValidityRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type ValidityGroup = {
  readonly group: string;
  readonly n: number;
  readonly correct: number;
  readonly goldPresent: number;
  readonly goldOnlyOlder: number;
  readonly goldOnlyNewer: number;
};

export type ValidityLaneReading = {
  readonly n: number;
  readonly datedNotes: number;
  readonly rowsWithDatedNotes: number;
  readonly rowsWithMatchingNotes: number;
  readonly rowsWithMultiDate: number;
  readonly goldPresent: number;
  readonly goldInLatest: number;
  readonly goldInOldest: number;
  readonly goldOnlyOlder: number;
  readonly goldOnlyNewer: number;
  readonly correctBefore: number;
  readonly correctGoldPresent: number;
  readonly correctGoldOnlyOlder: number;
  readonly correctGoldOnlyNewer: number;
  readonly latestOnlyRetained: number;
  readonly oldestOnlyRetained: number;
  readonly intervalRetained: number;
  readonly latestOnlyLossPp: number;
  readonly oldestOnlyLossPp: number;
};

export type ValidityReadings = {
  readonly n: number;
  readonly lanes: {
    readonly 'longmemeval-s': ValidityLaneReading;
    readonly locomo10: ValidityLaneReading;
  };
  readonly groups: readonly ValidityGroup[];
};

export type ValidityVerdicts = {
  readonly everyRowLabelled: boolean;
  readonly datedNotesParsed: boolean;
  readonly goldPresentOnBothLanes: boolean;
  readonly latestOnlyErasesGold: boolean;
  readonly oldestOnlyErasesGold: boolean;
  readonly latestOnlyErasesCorrectGold: boolean;
  readonly oldestOnlyErasesCorrectGold: boolean;
  readonly latestOnlyLossAboveFivePoints: boolean;
  readonly oldestOnlyLossAboveFivePoints: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryValidityIntervalRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ValidityIntervalConfig;
  readonly sources: readonly ValiditySource[];
  readonly rows: readonly ValidityRow[];
  readonly readings: ValidityReadings;
  readonly verdicts: ValidityVerdicts;
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function validateConfig(raw: unknown): ValidityIntervalConfig {
  if (raw === null || typeof raw !== 'object') throw new RangeError('config must be an object');
  const value = raw as Record<string, unknown>;
  if (!Number.isInteger(value['minOverlap']) || (value['minOverlap'] as number) < 1) {
    throw new RangeError('config.minOverlap must be a positive integer');
  }
  return { minOverlap: value['minOverlap'] as number };
}

function validateRow(raw: unknown): ValidityRow {
  if (raw === null || typeof raw !== 'object') throw new RangeError('row must be an object');
  const value = raw as Record<string, unknown>;
  if (typeof value['id'] !== 'string' || value['id'].length === 0) throw new RangeError('row.id must be a string');
  if (!(VALIDITY_INTERVAL_LANES as readonly unknown[]).includes(value['lane'])) {
    throw new RangeError(`row ${value['id']} has an unknown lane`);
  }
  if (typeof value['group'] !== 'string' || value['group'].length === 0) {
    throw new RangeError(`row ${value['id']} has no group`);
  }
  for (const field of [
    'adversarial',
    'correctBefore',
    'multiDate',
    'goldPresent',
    'goldInLatest',
    'goldInOldest',
    'goldOnlyOlder',
    'goldOnlyNewer',
  ] as const) {
    if (typeof value[field] !== 'boolean') throw new RangeError(`row ${value['id']} field ${field} must be boolean`);
  }
  for (const field of ['datedNotes', 'matchingNotes'] as const) {
    if (!isNonNegativeInteger(value[field])) {
      throw new RangeError(`row ${value['id']} field ${field} must be a non-negative integer`);
    }
  }
  return value as unknown as ValidityRow;
}

export function validateValidityIntervalInput(input: ValidityInput, expectedSha: string): void {
  if (input.schema !== VALIDITY_INTERVAL_SCHEMA) throw new RangeError(`schema must be ${VALIDITY_INTERVAL_SCHEMA}`);
  if (input.source.sha256 !== expectedSha || !SHA256.test(input.source.sha256)) {
    throw new RangeError('source.sha256 does not match the fixture bytes');
  }
  validateConfig(input.config);
  if (!Array.isArray(input.reference) || input.reference.some((entry) => typeof entry !== 'string')) {
    throw new RangeError('reference must be a list of strings');
  }
  if (!Array.isArray(input.notes) || input.notes.some((entry) => typeof entry !== 'string')) {
    throw new RangeError('notes must be a list of strings');
  }
  if (!Array.isArray(input.sources) || input.sources.length !== VALIDITY_INTERVAL_LANES.length) {
    throw new RangeError('sources must carry one entry per lane');
  }
  const lanes = new Set<string>();
  for (const raw of input.sources as readonly unknown[]) {
    if (raw === null || typeof raw !== 'object') throw new RangeError('source must be an object');
    const source = raw as Record<string, unknown>;
    const lane = requireString(source['lane'], 'source.lane');
    if (!(VALIDITY_INTERVAL_LANES as readonly string[]).includes(lane)) {
      throw new RangeError(`source has unknown lane ${lane}`);
    }
    lanes.add(lane);
    requireString(source['arm'], 'source.arm');
    requireString(source['record'], 'source.record');
    requireDigest(source['recordSha256'], 'source.recordSha256');
    requireString(source['fixture'], 'source.fixture');
    requireDigest(source['fixtureSha256'], 'source.fixtureSha256');
    requireString(source['derivedBy'], 'source.derivedBy');
  }
  if (lanes.size !== VALIDITY_INTERVAL_LANES.length) throw new RangeError('sources must name distinct lanes');
  if (!Array.isArray(input.rows) || input.rows.length === 0) throw new RangeError('rows must be a non-empty list');
  const seen = new Set<string>();
  for (const raw of input.rows) {
    const row = validateRow(raw);
    if (seen.has(row.id)) throw new RangeError(`duplicate row: ${row.id}`);
    seen.add(row.id);
  }
}

function laneReadingOf(rows: readonly ValidityRow[], lane: ValidityIntervalLane): ValidityLaneReading {
  const selected = rows.filter((row) => row.lane === lane);
  const count = (test: (row: ValidityRow) => boolean): number => selected.filter(test).length;
  const n = selected.length;
  const correctBefore = count((row) => row.correctBefore);
  const correctGoldOnlyOlder = count((row) => row.correctBefore && row.goldOnlyOlder);
  const correctGoldOnlyNewer = count((row) => row.correctBefore && row.goldOnlyNewer);
  const latestOnlyRetained = correctBefore - correctGoldOnlyOlder;
  const oldestOnlyRetained = correctBefore - correctGoldOnlyNewer;
  return {
    n,
    datedNotes: selected.reduce((sum, row) => sum + row.datedNotes, 0),
    rowsWithDatedNotes: count((row) => row.datedNotes > 0),
    rowsWithMatchingNotes: count((row) => row.matchingNotes > 0),
    rowsWithMultiDate: count((row) => row.multiDate),
    goldPresent: count((row) => row.goldPresent),
    goldInLatest: count((row) => row.goldInLatest),
    goldInOldest: count((row) => row.goldInOldest),
    goldOnlyOlder: count((row) => row.goldOnlyOlder),
    goldOnlyNewer: count((row) => row.goldOnlyNewer),
    correctBefore,
    correctGoldPresent: count((row) => row.correctBefore && row.goldPresent),
    correctGoldOnlyOlder,
    correctGoldOnlyNewer,
    latestOnlyRetained,
    oldestOnlyRetained,
    intervalRetained: correctBefore,
    latestOnlyLossPp: round4((correctGoldOnlyOlder / n) * 100),
    oldestOnlyLossPp: round4((correctGoldOnlyNewer / n) * 100),
  };
}

function groupsOf(rows: readonly ValidityRow[]): readonly ValidityGroup[] {
  const map = new Map<string, ValidityRow[]>();
  for (const row of rows) {
    const key = `${row.lane}:${row.group}`;
    const list = map.get(key);
    if (list === undefined) map.set(key, [row]);
    else list.push(row);
  }
  return [...map.keys()].sort().map((key) => {
    const list = map.get(key)!;
    return {
      group: key,
      n: list.length,
      correct: list.filter((row) => row.correctBefore).length,
      goldPresent: list.filter((row) => row.goldPresent).length,
      goldOnlyOlder: list.filter((row) => row.goldOnlyOlder).length,
      goldOnlyNewer: list.filter((row) => row.goldOnlyNewer).length,
    };
  });
}

function readingsOf(input: ValidityInput): ValidityReadings {
  return {
    n: input.rows.length,
    lanes: {
      'longmemeval-s': laneReadingOf(input.rows, 'longmemeval-s'),
      locomo10: laneReadingOf(input.rows, 'locomo10'),
    },
    groups: groupsOf(input.rows),
  };
}

function verdictsOf(readings: ValidityReadings, rows: readonly ValidityRow[]): ValidityVerdicts {
  const lme = readings.lanes['longmemeval-s'];
  const locomo = readings.lanes.locomo10;
  const checks = {
    everyRowLabelled: rows.every(
      (row) =>
        row.goldOnlyOlder === (row.goldPresent && !row.goldInLatest) &&
        row.goldOnlyNewer === (row.goldPresent && !row.goldInOldest),
    ),
    datedNotesParsed: lme.datedNotes > 0 && locomo.datedNotes > 0,
    goldPresentOnBothLanes: lme.goldPresent > 0 && locomo.goldPresent > 0,
    latestOnlyErasesGold: lme.goldOnlyOlder + locomo.goldOnlyOlder > 0,
    oldestOnlyErasesGold: lme.goldOnlyNewer + locomo.goldOnlyNewer > 0,
    latestOnlyErasesCorrectGold: lme.correctGoldOnlyOlder + locomo.correctGoldOnlyOlder > 0,
    oldestOnlyErasesCorrectGold: lme.correctGoldOnlyNewer + locomo.correctGoldOnlyNewer > 0,
    latestOnlyLossAboveFivePoints:
      lme.latestOnlyLossPp > 5 && locomo.latestOnlyLossPp > 5,
    oldestOnlyLossAboveFivePoints:
      lme.oldestOnlyLossPp > 5 && locomo.oldestOnlyLossPp > 5,
  };
  return { ...checks, replicationVerified: Object.values(checks).every((value) => value === true) };
}

export function buildMemoryValidityIntervalGate(
  input: ValidityInput,
  expectedSha: string,
): MemoryValidityIntervalRecord {
  validateValidityIntervalInput(input, expectedSha);
  const readings = readingsOf(input);
  return {
    schema: VALIDITY_INTERVAL_SCHEMA,
    metric: input.metric ?? VALIDITY_INTERVAL_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: input.config,
    sources: input.sources,
    rows: input.rows,
    readings,
    verdicts: verdictsOf(readings, input.rows),
    reference: input.reference,
    notes: input.notes,
    limitations: VALIDITY_INTERVAL_LIMITATIONS,
  };
}

export function checkMemoryValidityIntervalGate(
  record: MemoryValidityIntervalRecord,
  input: ValidityInput,
  expectedSha: string,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryValidityIntervalGate(input, expectedSha);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-validity-interval: the record does not recompute from its inputs');
  }
}

function laneLine(label: string, reading: ValidityLaneReading): string {
  return `[memory-validity-interval] lane=${label} n=${String(reading.n)} datedNotes=${String(reading.datedNotes)} withNotes=${String(reading.rowsWithDatedNotes)} withMatch=${String(reading.rowsWithMatchingNotes)} multiDate=${String(reading.rowsWithMultiDate)} goldPresent=${String(reading.goldPresent)} goldLatest=${String(reading.goldInLatest)} goldOldest=${String(reading.goldInOldest)} goldOnlyOlder=${String(reading.goldOnlyOlder)} goldOnlyNewer=${String(reading.goldOnlyNewer)} correct=${String(reading.correctBefore)} latestOnlyRetained=${String(reading.latestOnlyRetained)} oldestOnlyRetained=${String(reading.oldestOnlyRetained)} latestLossPp=${reading.latestOnlyLossPp.toFixed(4)} oldestLossPp=${reading.oldestOnlyLossPp.toFixed(4)}`;
}

export function memoryValidityIntervalLines(record: MemoryValidityIntervalRecord): string[] {
  const readings = record.readings;
  const lines = [
    `[memory-validity-interval] n=${String(readings.n)} groups=${String(readings.groups.length)}`,
    laneLine('longmemeval-s', readings.lanes['longmemeval-s']),
    laneLine('locomo10', readings.lanes.locomo10),
  ];
  for (const group of readings.groups) {
    lines.push(
      `[memory-validity-interval] group=${group.group} n=${String(group.n)} correct=${String(group.correct)} goldPresent=${String(group.goldPresent)} goldOnlyOlder=${String(group.goldOnlyOlder)} goldOnlyNewer=${String(group.goldOnlyNewer)}`,
    );
  }
  const verdicts = record.verdicts;
  lines.push(
    `[memory-validity-interval] verdicts everyRowLabelled=${String(verdicts.everyRowLabelled)} datedNotesParsed=${String(verdicts.datedNotesParsed)} goldPresentOnBothLanes=${String(verdicts.goldPresentOnBothLanes)} latestOnlyErasesGold=${String(verdicts.latestOnlyErasesGold)} oldestOnlyErasesGold=${String(verdicts.oldestOnlyErasesGold)} latestOnlyErasesCorrectGold=${String(verdicts.latestOnlyErasesCorrectGold)} oldestOnlyErasesCorrectGold=${String(verdicts.oldestOnlyErasesCorrectGold)} latestOnlyLossAboveFivePoints=${String(verdicts.latestOnlyLossAboveFivePoints)} oldestOnlyLossAboveFivePoints=${String(verdicts.oldestOnlyLossAboveFivePoints)} replicationVerified=${String(verdicts.replicationVerified)}`,
  );
  return lines;
}

export function validityIntervalSourceOf(
  path: string,
  text: string,
): { readonly path: string; readonly sha256: string } {
  return { path, sha256: sha256Hex(text) };
}
