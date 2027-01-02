/**
 * R522: if the read gate is relaxed, does any answer become visible?
 *
 * R521 attributed the 22-task probe's loss to candidacy alone: 144 of 193 extracted notes shared no
 * Porter stem with their question and were never read. That leaves two readings standing — the gate
 * is the lever (the dropped notes held what the reader needed), or the gate is inert for answers
 * (the notes themselves never wrote the answer token down, so no gate can surface it). The
 * registry for this round (`prereg/R522-longmemeval-read-gate-relaxation.md`) fixes four candidate
 * policies and one missing stage above the notes: whether the answer token is present in the
 * session statement the notes were extracted from.
 *
 * Everything here is zero-call and derived from committed artefacts: the R520 probe fixture and its
 * paid record, and the R521 read-loss fixture. The derivation rebuilds P0 through the real pipeline
 * and refuses to write a row whose P0 numbers differ from the committed R521 row, so the baseline
 * is the shipped gate rather than a reimplementation of it.
 */
import { contentTokens } from './longmemeval-fact-coverage.js';
import { extractNoteItems, packOfNotesWithHits, parseExtractedNotes } from './longmemeval-extract-pilot.js';
import { sharedStems } from './longmemeval-read-loss-anatomy.js';
import { renderPackHits } from './memory-lane-cortex-arm.js';
import { longMemEvalTasks } from './memory-lane-adapters.js';
import { stemToken } from '../protocol/index.js';

export const LME_READ_GATE_SCHEMA = 'microglia.longmemeval-read-gate-relaxation/1';
export const LME_READ_GATE_METRIC = 'longmemeval-read-gate-relaxation@four-policies@zero-call/1';
export const LME_READ_GATE_FIXTURE_SCHEMA = 'microglia.longmemeval-read-gate-relaxation-fixture/1';
export const LME_READ_GATE_FIXTURE_REL = 'eval/fixtures/longmemeval-read-gate-relaxation-r522.json';
export const LME_READ_GATE_TASKS = 22;
export const LME_READ_GATE_NOTES = 193;
export const LME_READ_GATE_P0_CANDIDATES = 49;
export const LME_READ_GATE_P0_RENDERED = 49;
export const LME_READ_GATE_P0_EMPTY = 7;
export const LME_READ_GATE_P0_ANSWER = 4;
export const LME_READ_GATE_ANSWER_NOTES = 4;
export const LME_READ_GATE_JACCARD = 0.05;
export const LME_READ_GATE_LIMIT = 48;
export const LME_READ_GATE_MAX_CHARS = 48_000;

export const LME_READ_GATE_POLICIES = [
  'P0-gate',
  'P1-all-notes',
  'P2-fuzzy-gate',
  'P3-question-cue',
] as const;

export type GatePolicy = (typeof LME_READ_GATE_POLICIES)[number];
/** The three simulated policies; P0 is measured through the shipped pipeline, not simulated. */
export type SimulatedPolicy = Exclude<GatePolicy, 'P0-gate'>;
export const LME_READ_GATE_SIMULATED: readonly SimulatedPolicy[] = ['P1-all-notes', 'P2-fuzzy-gate', 'P3-question-cue'];

type CueRow = { readonly leads: readonly string[]; readonly cues: readonly string[]; readonly fallback?: true };

/** The fixed cue table, matched on the lower-cased question prefix; the first matching row wins. */
export const LME_READ_GATE_CUES: readonly CueRow[] = [
  {
    leads: ['who'],
    cues: ['person', 'people', 'friend', 'sister', 'brother', 'mother', 'father', 'wife', 'husband', 'partner', 'colleague', 'manager', 'name'],
  },
  {
    leads: ['when', 'what year', 'what date', 'how long'],
    cues: ['date', 'time', 'year', 'month', 'day', 'week', 'last', 'ago', 'since'],
  },
  {
    leads: ['how many', 'how much'],
    cues: ['count', 'number', 'total', 'many', 'much', 'price', 'cost', 'dollar', 'pound', 'hour', 'time'],
  },
  {
    leads: ['where'],
    cues: ['place', 'location', 'city', 'country', 'state', 'home', 'office', 'store', 'restaurant', 'hotel', 'school', 'airport'],
  },
  {
    leads: ['why'],
    cues: ['reason', 'because', 'since', 'decided', 'wanted'],
  },
  {
    leads: [],
    cues: ['thing', 'object', 'item', 'called', 'named', 'kind', 'type', 'bought', 'got', 'made', 'used'],
    fallback: true,
  },
];

export type PolicyCounts = {
  readonly candidates: number;
  readonly hits: number;
  readonly rendered: number;
  readonly packChars: number;
  readonly answerInPack: boolean;
};

export type PolicyTotals = {
  readonly candidates: number;
  readonly hits: number;
  readonly rendered: number;
  readonly emptyPacks: number;
  readonly packChars: number;
  readonly answerInPack: number;
};

export type GateRow = {
  readonly id: string;
  readonly coverageClass: string;
  readonly questionType: string;
  readonly notes: number;
  readonly answerInSession: boolean;
  readonly answerInNotes: boolean;
  readonly policies: Readonly<Record<GatePolicy, PolicyCounts>>;
};

export type ReadGateFixture = {
  readonly schema: typeof LME_READ_GATE_FIXTURE_SCHEMA;
  readonly dataset: {
    readonly name: string;
    readonly tasks: number;
    readonly notes: number;
    readonly releaseSha256: string;
  };
  readonly provenance: {
    readonly releaseSha256: string;
    readonly probeFixtureSha256: string;
    readonly probeRecordSha256: string;
  };
  readonly checks: {
    readonly tasks: number;
    readonly p0Reproduced: number;
  };
  readonly rows: readonly GateRow[];
};

export type ReadGateVerdicts = {
  readonly funnelConsistent: boolean;
  readonly p0Reproduced: boolean;
  readonly allNotesRender: boolean;
  readonly sessionCoversNotes: boolean;
  readonly anyPolicyGains: boolean;
};

export type ReadGateOutcome = 'gate-bound' | 'write-bound' | 'unresolved';

export type ReadGateRecord = {
  readonly schema: typeof LME_READ_GATE_SCHEMA;
  readonly metric: typeof LME_READ_GATE_METRIC;
  readonly source: ReadGateFixture['provenance'];
  readonly dataset: ReadGateFixture['dataset'];
  readonly stage: {
    readonly answerInSession: number;
    readonly answerInNotes: number;
    readonly answerInPackAllNotes: number;
  };
  readonly policies: Readonly<Record<GatePolicy, PolicyTotals>>;
  readonly checks: ReadGateFixture['checks'];
  readonly verdicts: ReadGateVerdicts;
  readonly outcome: ReadGateOutcome;
  readonly reason: string;
  readonly limitations: readonly string[];
  readonly cost: { readonly calls: 0; readonly cny: 0 };
};

export const LME_READ_GATE_LIMITATIONS: readonly string[] = [
  'No model call was made: every field is derived from the committed R520 probe fixture, the committed R520 paid probe record and the committed R521 read-loss fixture.',
  'The slice is the 22 coverage-miss tasks R520 bought, not the 500-task split, so every rate here is a mechanism reading at that size and never a leaderboard cell.',
  'Candidates are chosen by lexical predicates over Porter stems or character 3-grams; a semantic or embedding-assisted candidate set is a different arm and is not simulated here.',
  'The answer-visibility flags test content-token overlap between the gold answer and the session statement, the notes or the rendered pack; answers that are computed rather than quoted count as absent, so the stage numbers are lower bounds on what a reader could derive.',
  '`answerInSession` uses the exact `selected[].statement` the R520 probe fed to extraction, so it prices the ceiling of that session choice rather than the best session in the haystack.',
  'The three simulated policies share one ranking rule (shared-stem count, then note index) and one renderer (`renderPackHits`, 48 hits, 48,000 characters); they isolate candidacy and are not a claim about the ranking quality of the shipped BM25 gate.',
  'The relaxation authorises no paid arm by itself: `gate-bound` would allow registering one, `write-bound` retires the gate as a lever and points the next round at the extraction note.',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, name: string): Record<string, unknown> {
  if (!isRecord(value)) throw new RangeError(`${name} must be an object`);
  return value;
}

function requireArray(value: unknown, name: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new RangeError(`${name} must be an array`);
  return value;
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new RangeError(`${name} must be a non-empty string`);
  return value;
}

function requireInt(value: unknown, name: string): number {
  if (!Number.isInteger(value) || (value as number) < 0) {
    throw new RangeError(`${name} must be a non-negative integer`);
  }
  return value as number;
}

function requireBoolean(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${name} must be a boolean`);
  return value;
}

/** The content-token character 3-grams of a text; a token shorter than 3 characters adds itself. */
export function trigramsOf(text: string): ReadonlySet<string> {
  const grams = new Set<string>();
  for (const token of contentTokens(text)) {
    if (token.length < 3) {
      grams.add(token);
      continue;
    }
    for (let index = 0; index + 3 <= token.length; index += 1) grams.add(token.slice(index, index + 3));
  }
  return grams;
}

/** Character-3-gram Jaccard similarity of two texts' content tokens; 0 when either side is empty. */
export function fuzzyJaccard(left: string, right: string): number {
  const a = trigramsOf(left);
  const b = trigramsOf(right);
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const gram of a) if (b.has(gram)) shared += 1;
  return shared / (a.size + b.size - shared);
}

/** The Porter stems of the fixed cue table's row for this question's leading interrogative. */
export function cueStemsFor(question: string): readonly string[] {
  const normalized = question.toLowerCase().replace(/\s+/g, ' ').trim();
  const row =
    LME_READ_GATE_CUES.find((entry) =>
      entry.leads.some((lead) => normalized === lead || normalized.startsWith(`${lead} `)),
    ) ?? LME_READ_GATE_CUES[LME_READ_GATE_CUES.length - 1]!;
  const stems = new Set<string>();
  for (const cue of row.cues) stems.add(stemToken(cue));
  return [...stems];
}

/** The candidate note indexes one simulated policy admits, in note order. */
export function candidateIndexesFor(
  policy: SimulatedPolicy,
  question: string,
  notes: readonly string[],
): readonly number[] {
  if (policy === 'P1-all-notes') return notes.map((_, index) => index);
  if (policy === 'P2-fuzzy-gate') {
    return notes.flatMap((note, index) => (fuzzyJaccard(note, question) >= LME_READ_GATE_JACCARD ? [index] : []));
  }
  return notes.flatMap((note, index) => {
    const noteStems = new Set(sharedStems(note, note));
    const sharedQuestion = sharedStems(question, note).length > 0;
    const sharedCue = cueStemsFor(question).some((stem) => noteStems.has(stem));
    return sharedQuestion || sharedCue ? [index] : [];
  });
}

/** The candidate note indexes in reading order: most shared question stems first, then note index. */
export function rankedIndexesFor(
  question: string,
  notes: readonly string[],
  candidates: readonly number[],
): readonly number[] {
  return [...candidates]
    .map((index) => ({ index, shared: sharedStems(question, notes[index]!).length }))
    .sort((left, right) => (right.shared === left.shared ? left.index - right.index : right.shared - left.shared))
    .map((entry) => entry.index);
}

function answerPresent(answerTokens: ReadonlySet<string>, text: string): boolean {
  if (answerTokens.size === 0) return false;
  const textTokens = new Set(contentTokens(text));
  for (const token of answerTokens) if (textTokens.has(token)) return true;
  return false;
}

type SelectedRow = { readonly statement: string };
type ProbeItem = { readonly reply: string; readonly packIds: readonly string[]; readonly packRendered: string };
type LossRow = {
  readonly coverageClass: string;
  readonly notes: number;
  readonly admitted: number;
  readonly candidates: number;
  readonly hits: number;
  readonly rendered: number;
  readonly packChars: number;
  readonly answerInNotes: boolean;
  readonly answerInPack: boolean;
};

function selectedRowsOf(probeFixture: Record<string, unknown>): ReadonlyMap<string, SelectedRow> {
  const selected = requireArray(probeFixture['selected'], 'probe fixture.selected');
  const map = new Map<string, SelectedRow>();
  for (const [position, entry] of selected.entries()) {
    const row = requireRecord(entry, `probe fixture.selected[${String(position)}]`);
    const id = requireString(row['id'], `probe fixture.selected[${String(position)}].id`);
    if (map.has(id)) throw new RangeError(`probe fixture.selected repeats task ${id}`);
    map.set(id, { statement: requireString(row['statement'], `probe fixture.selected[${String(position)}].statement`) });
  }
  return map;
}

function probeItemsOf(probeRecord: Record<string, unknown>): ReadonlyMap<string, ProbeItem> {
  const items = requireArray(probeRecord['items'], 'probe record.items');
  const map = new Map<string, ProbeItem>();
  for (const [position, entry] of items.entries()) {
    const item = requireRecord(entry, `probe record.items[${String(position)}]`);
    const id = requireString(item['id'], `probe record.items[${String(position)}].id`);
    if (map.has(id)) throw new RangeError(`probe record.items repeats task ${id}`);
    const extraction = requireArray(item['extraction'], `probe record ${id}.extraction`);
    if (extraction.length !== 1) {
      throw new RangeError(`probe record ${id}: one extraction reply is recorded, found ${String(extraction.length)}`);
    }
    const reply = requireString(
      requireRecord(extraction[0], `probe record ${id}.extraction[0]`)['reply'],
      `probe record ${id}.extraction[0].reply`,
    );
    const pack = requireRecord(item['pack'], `probe record ${id}.pack`);
    const packIds = requireArray(pack['ids'], `probe record ${id}.pack.ids`).map((value, index) =>
      requireString(value, `probe record ${id}.pack.ids[${String(index)}]`),
    );
    const packRendered = pack['rendered'];
    if (typeof packRendered !== 'string') throw new RangeError(`probe record ${id}.pack.rendered must be a string`);
    map.set(id, { reply, packIds, packRendered });
  }
  return map;
}

function lossRowsOf(readLossFixture: Record<string, unknown>): ReadonlyMap<string, LossRow> {
  const rows = requireArray(readLossFixture['rows'], 'read-loss fixture.rows');
  const map = new Map<string, LossRow>();
  for (const [position, entry] of rows.entries()) {
    const row = requireRecord(entry, `read-loss fixture.rows[${String(position)}]`);
    const id = requireString(row['id'], `read-loss fixture.rows[${String(position)}].id`);
    if (map.has(id)) throw new RangeError(`read-loss fixture.rows repeats task ${id}`);
    map.set(id, {
      coverageClass: requireString(row['coverageClass'], `read-loss row ${id}.coverageClass`),
      notes: requireInt(row['notes'], `read-loss row ${id}.notes`),
      admitted: requireInt(row['admitted'], `read-loss row ${id}.admitted`),
      candidates: requireInt(row['candidates'], `read-loss row ${id}.candidates`),
      hits: requireInt(row['hits'], `read-loss row ${id}.hits`),
      rendered: requireInt(row['rendered'], `read-loss row ${id}.rendered`),
      packChars: requireInt(row['packChars'], `read-loss row ${id}.packChars`),
      answerInNotes: requireBoolean(row['answerInNotes'], `read-loss row ${id}.answerInNotes`),
      answerInPack: requireBoolean(row['answerInPack'], `read-loss row ${id}.answerInPack`),
    });
  }
  return map;
}

function emptyPolicyCounts(): PolicyCounts {
  return { candidates: 0, hits: 0, rendered: 0, packChars: 0, answerInPack: false };
}

/**
 * Derive the 22-row gate-relaxation fixture from the committed R520 probe artefacts and the R521
 * read-loss fixture.
 *
 * P0 is rebuilt through the shipped pipeline and its counts must match the committed R521 row and
 * the committed paid pack on every task; a mismatch throws rather than writing a row that describes
 * a different run. P1-P3 are simulated over the same notes with the same renderer.
 */
export async function deriveReadGateFixture(
  probeFixture: unknown,
  probeRecord: unknown,
  readLossFixture: unknown,
  provenance: ReadGateFixture['provenance'],
): Promise<ReadGateFixture> {
  const fixture = requireRecord(probeFixture, 'probe fixture');
  const record = requireRecord(probeRecord, 'probe record');
  const tasks = longMemEvalTasks(requireArray(fixture['tasks'], 'probe fixture.tasks'));
  if (tasks.length === 0) throw new RangeError('probe fixture carries no tasks');
  const selected = selectedRowsOf(fixture);
  const items = probeItemsOf(record);
  const lossRows = lossRowsOf(requireRecord(readLossFixture, 'read-loss fixture'));
  const taskIds = new Set(tasks.map((task) => task.id));
  for (const id of items.keys()) {
    if (!taskIds.has(id)) throw new RangeError(`probe record row ${id} has no task in the probe fixture`);
  }
  for (const id of lossRows.keys()) {
    if (!taskIds.has(id)) throw new RangeError(`read-loss row ${id} has no task in the probe fixture`);
  }
  const rows: GateRow[] = [];
  let reproduced = 0;
  let notes = 0;
  for (const task of tasks) {
    const item = items.get(task.id);
    if (item === undefined) throw new RangeError(`probe record has no row for task ${task.id}`);
    const picked = selected.get(task.id);
    if (picked === undefined) throw new RangeError(`probe fixture.selected has no row for task ${task.id}`);
    const loss = lossRows.get(task.id);
    if (loss === undefined) throw new RangeError(`read-loss fixture has no row for task ${task.id}`);
    const noteLines = parseExtractedNotes(item.reply);
    const knowledge = extractNoteItems(task, 0, noteLines);
    const { pack, hitIds } = await packOfNotesWithHits(task, [noteLines]);
    if (JSON.stringify(pack.ids) !== JSON.stringify(item.packIds) || pack.rendered !== item.packRendered) {
      throw new RangeError(`task ${task.id}: the shipped pipeline does not reproduce the committed pack`);
    }
    const answerTokens = new Set(contentTokens(task.answer));
    const p0Candidates = noteLines.filter((note) => sharedStems(task.question, note).length > 0).length;
    const p0: PolicyCounts = {
      candidates: p0Candidates,
      hits: hitIds.length,
      rendered: pack.ids.length,
      packChars: pack.rendered.length,
      answerInPack: answerPresent(answerTokens, pack.rendered),
    };
    if (
      noteLines.length !== loss.notes ||
      p0.candidates !== loss.candidates ||
      p0.hits !== loss.hits ||
      p0.rendered !== loss.rendered ||
      p0.packChars !== loss.packChars ||
      p0.answerInPack !== loss.answerInPack
    ) {
      throw new RangeError(`task ${task.id}: P0 does not reproduce the committed R521 row`);
    }
    reproduced += 1;
    const policies: Record<GatePolicy, PolicyCounts> = {
      'P0-gate': p0,
      'P1-all-notes': emptyPolicyCounts(),
      'P2-fuzzy-gate': emptyPolicyCounts(),
      'P3-question-cue': emptyPolicyCounts(),
    };
    for (const policy of LME_READ_GATE_SIMULATED) {
      const candidates = candidateIndexesFor(policy, task.question, noteLines);
      const ordered = rankedIndexesFor(task.question, noteLines, candidates).slice(0, LME_READ_GATE_LIMIT);
      const hits = ordered.map((index) => ({ item: knowledge[index]!, score: 1, lexical: 1 }));
      const relaxed = renderPackHits(hits, LME_READ_GATE_MAX_CHARS);
      policies[policy] = {
        candidates: candidates.length,
        hits: ordered.length,
        rendered: relaxed.ids.length,
        packChars: relaxed.rendered.length,
        answerInPack: answerPresent(answerTokens, relaxed.rendered),
      };
    }
    notes += noteLines.length;
    rows.push({
      id: task.id,
      coverageClass: loss.coverageClass,
      questionType: task.questionType,
      notes: noteLines.length,
      answerInSession: answerPresent(answerTokens, picked.statement),
      answerInNotes: loss.answerInNotes,
      policies,
    });
  }
  return {
    schema: LME_READ_GATE_FIXTURE_SCHEMA,
    dataset: {
      name: 'LongMemEval-S read-gate relaxation slice (22 paid k=1 probe tasks)',
      tasks: rows.length,
      notes,
      releaseSha256: provenance.releaseSha256,
    },
    provenance,
    checks: { tasks: rows.length, p0Reproduced: reproduced },
    rows,
  };
}

function validateCounts(entry: unknown, label: string, notes: number): PolicyCounts {
  const raw = requireRecord(entry, label);
  const counts: PolicyCounts = {
    candidates: requireInt(raw['candidates'], `${label}.candidates`),
    hits: requireInt(raw['hits'], `${label}.hits`),
    rendered: requireInt(raw['rendered'], `${label}.rendered`),
    packChars: requireInt(raw['packChars'], `${label}.packChars`),
    answerInPack: requireBoolean(raw['answerInPack'], `${label}.answerInPack`),
  };
  if (!(counts.rendered <= counts.hits && counts.hits <= counts.candidates && counts.candidates <= notes)) {
    throw new RangeError(
      `${label} breaks the fold: rendered ${String(counts.rendered)} <= hits ${String(counts.hits)} <= candidates ${String(counts.candidates)} <= notes ${String(notes)}`,
    );
  }
  return counts;
}

function validateGateRow(entry: unknown, index: number): GateRow {
  const label = `rows[${String(index)}]`;
  const raw = requireRecord(entry, label);
  const notes = requireInt(raw['notes'], `${label}.notes`);
  const answerInNotes = requireBoolean(raw['answerInNotes'], `${label}.answerInNotes`);
  const policiesRaw = requireRecord(raw['policies'], `${label}.policies`);
  const policies = {} as Record<GatePolicy, PolicyCounts>;
  for (const policy of LME_READ_GATE_POLICIES) {
    const counts = validateCounts(policiesRaw[policy], `${label}.policies[${policy}]`, notes);
    if (counts.answerInPack && !answerInNotes) {
      throw new RangeError(`${label}: ${policy} claims an answer the notes do not carry`);
    }
    policies[policy] = counts;
  }
  return {
    id: requireString(raw['id'], `${label}.id`),
    coverageClass: requireString(raw['coverageClass'], `${label}.coverageClass`),
    questionType: requireString(raw['questionType'], `${label}.questionType`),
    notes,
    answerInSession: requireBoolean(raw['answerInSession'], `${label}.answerInSession`),
    answerInNotes,
    policies,
  };
}

/** Strict structural validation of the committed 22-row fixture. */
export function validateReadGateFixture(value: unknown): ReadGateFixture {
  const raw = requireRecord(value, 'read-gate fixture');
  if (raw['schema'] !== LME_READ_GATE_FIXTURE_SCHEMA) {
    throw new RangeError(`read-gate fixture schema must be ${LME_READ_GATE_FIXTURE_SCHEMA}`);
  }
  const datasetRaw = requireRecord(raw['dataset'], 'dataset');
  const dataset = {
    name: requireString(datasetRaw['name'], 'dataset.name'),
    tasks: requireInt(datasetRaw['tasks'], 'dataset.tasks'),
    notes: requireInt(datasetRaw['notes'], 'dataset.notes'),
    releaseSha256: requireString(datasetRaw['releaseSha256'], 'dataset.releaseSha256'),
  };
  if (dataset.tasks !== LME_READ_GATE_TASKS || dataset.notes !== LME_READ_GATE_NOTES) {
    throw new RangeError(
      `dataset header must carry ${String(LME_READ_GATE_TASKS)} tasks and ${String(LME_READ_GATE_NOTES)} notes`,
    );
  }
  const provenanceRaw = requireRecord(raw['provenance'], 'provenance');
  const provenance = {
    releaseSha256: requireString(provenanceRaw['releaseSha256'], 'provenance.releaseSha256'),
    probeFixtureSha256: requireString(provenanceRaw['probeFixtureSha256'], 'provenance.probeFixtureSha256'),
    probeRecordSha256: requireString(provenanceRaw['probeRecordSha256'], 'provenance.probeRecordSha256'),
  };
  const checksRaw = requireRecord(raw['checks'], 'checks');
  const checks = {
    tasks: requireInt(checksRaw['tasks'], 'checks.tasks'),
    p0Reproduced: requireInt(checksRaw['p0Reproduced'], 'checks.p0Reproduced'),
  };
  if (checks.tasks !== LME_READ_GATE_TASKS) {
    throw new RangeError(`checks.tasks must be ${String(LME_READ_GATE_TASKS)}`);
  }
  if (checks.p0Reproduced > LME_READ_GATE_TASKS) {
    throw new RangeError(`checks.p0Reproduced cannot exceed ${String(LME_READ_GATE_TASKS)}`);
  }
  const rowsRaw = requireArray(raw['rows'], 'rows');
  if (rowsRaw.length !== LME_READ_GATE_TASKS) {
    throw new RangeError(`rows must carry ${String(LME_READ_GATE_TASKS)} tasks`);
  }
  const seen = new Set<string>();
  const rows = rowsRaw.map((entry, index) => {
    const row = validateGateRow(entry, index);
    if (seen.has(row.id)) throw new RangeError(`rows repeat task ${row.id}`);
    seen.add(row.id);
    return row;
  });
  return { schema: LME_READ_GATE_FIXTURE_SCHEMA, dataset, provenance, checks, rows };
}

/** The registered outcome: fixed precedence, so a gate gain is never relabelled as a write bound. */
export function readGateOutcomeOf(verdicts: ReadGateVerdicts): ReadGateOutcome {
  if (!verdicts.funnelConsistent || !verdicts.p0Reproduced) return 'unresolved';
  if (verdicts.anyPolicyGains) return 'gate-bound';
  if (verdicts.allNotesRender && verdicts.sessionCoversNotes) return 'write-bound';
  return 'unresolved';
}

function totalsOf(fixture: ReadGateFixture, policy: GatePolicy): PolicyTotals {
  let candidates = 0;
  let hits = 0;
  let rendered = 0;
  let emptyPacks = 0;
  let packChars = 0;
  let answerInPack = 0;
  for (const row of fixture.rows) {
    const counts = row.policies[policy];
    candidates += counts.candidates;
    hits += counts.hits;
    rendered += counts.rendered;
    packChars += counts.packChars;
    if (counts.rendered === 0) emptyPacks += 1;
    if (counts.answerInPack) answerInPack += 1;
  }
  return { candidates, hits, rendered, emptyPacks, packChars, answerInPack };
}

/** Build the record from a validated fixture; every number is recomputed here. */
export function buildReadGateRecord(fixtureValue: unknown): ReadGateRecord {
  const fixture = validateReadGateFixture(fixtureValue);
  const policies = {} as Record<GatePolicy, PolicyTotals>;
  for (const policy of LME_READ_GATE_POLICIES) policies[policy] = totalsOf(fixture, policy);
  let inSession = 0;
  let inNotes = 0;
  for (const row of fixture.rows) {
    if (row.answerInSession) inSession += 1;
    if (row.answerInNotes) inNotes += 1;
  }
  const p0 = policies['P0-gate'];
  const p1 = policies['P1-all-notes'];
  const anyPolicyGains = fixture.rows.some((row) =>
    LME_READ_GATE_SIMULATED.some((policy) => row.policies[policy].answerInPack && !row.policies['P0-gate'].answerInPack),
  );
  const verdicts: ReadGateVerdicts = {
    funnelConsistent: p0.rendered === LME_READ_GATE_P0_RENDERED && p0.emptyPacks === LME_READ_GATE_P0_EMPTY,
    p0Reproduced: fixture.checks.p0Reproduced === fixture.checks.tasks,
    allNotesRender: p1.rendered === fixture.dataset.notes && p1.emptyPacks === 0,
    sessionCoversNotes: inSession > inNotes,
    anyPolicyGains,
  };
  const outcome = readGateOutcomeOf(verdicts);
  return {
    schema: LME_READ_GATE_SCHEMA,
    metric: LME_READ_GATE_METRIC,
    source: fixture.provenance,
    dataset: fixture.dataset,
    stage: { answerInSession: inSession, answerInNotes: inNotes, answerInPackAllNotes: p1.answerInPack },
    policies,
    checks: fixture.checks,
    verdicts,
    outcome,
    reason:
      `stage: answer token in session ${String(inSession)} -> in notes ${String(inNotes)} -> in pack(all notes) ${String(p1.answerInPack)} of ${String(fixture.rows.length)}; ` +
      `candidates P0 ${String(p0.candidates)} / P1 ${String(p1.candidates)} / P2 ${String(policies['P2-fuzzy-gate'].candidates)} / P3 ${String(policies['P3-question-cue'].candidates)}; ` +
      `rendered P0 ${String(p0.rendered)} / P1 ${String(p1.rendered)} / P2 ${String(policies['P2-fuzzy-gate'].rendered)} / P3 ${String(policies['P3-question-cue'].rendered)}; ` +
      `answerInPack P0 ${String(p0.answerInPack)} / P1 ${String(p1.answerInPack)} / P2 ${String(policies['P2-fuzzy-gate'].answerInPack)} / P3 ${String(policies['P3-question-cue'].answerInPack)}; ` +
      `outcome ${outcome}`,
    limitations: LME_READ_GATE_LIMITATIONS,
    cost: { calls: 0, cny: 0 },
  };
}

/** Byte-for-byte replay check: the record must equal what the fixture rebuilds. */
export function checkReadGateRecord(record: unknown, fixture: unknown): boolean {
  const rebuilt = buildReadGateRecord(fixture);
  if (JSON.stringify(record) !== JSON.stringify(rebuilt)) {
    throw new RangeError('read-gate record drifted from its fixture');
  }
  return true;
}

export function readGateLines(record: ReadGateRecord): string[] {
  const lines = [
    `metric: ${record.metric}`,
    `stage: in session ${String(record.stage.answerInSession)} -> in notes ${String(record.stage.answerInNotes)} -> in pack(all notes) ${String(record.stage.answerInPackAllNotes)}`,
  ];
  for (const policy of LME_READ_GATE_POLICIES) {
    const totals = record.policies[policy];
    lines.push(
      `policy ${policy}: ${String(totals.candidates)} candidates -> ${String(totals.hits)} hits -> ${String(totals.rendered)} rendered, ${String(totals.emptyPacks)} empty packs, ${String(totals.packChars)} chars, answerInPack ${String(totals.answerInPack)}`,
    );
  }
  lines.push(`verdict: ${record.outcome} — ${record.reason}`);
  return lines;
}
