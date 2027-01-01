/**
 * R521: a zero-call funnel of the 22-task paid k=1 probe, from extracted notes to rendered pack.
 *
 * R520 bought 22 coverage-miss tasks with one extraction call each and found that only 49 of 193
 * extracted notes reached the reader while 7 of the 22 packs came out empty. Three mechanisms can
 * produce that and they point at different next levers: cortex's admission gate could withhold a
 * note at load, the stemmed lexical read gate could fail to see a note that shares no token with
 * the question, or the top-k cut and the character budget could drop a note the store did return.
 *
 * This module attributes the loss exactly, from the committed probe fixture and the committed paid
 * record only. The derivation re-runs the real `packOfNotes` pipeline locally and refuses to write a
 * fixture whose pack ids differ from the paid record, so the attribution is a statement about the
 * run that happened rather than a model of it.
 *
 * What the numbers say: the gate withholds nothing (all 193 notes clear it), the top-k cut and the
 * 48,000-character budget drop nothing, and the whole loss sits at candidacy — 144 of 193 notes share
 * no Porter-stemmed token with their question. Six of the seven empty packs are selector misses (the
 * top-1 session was not a gold session); the seventh read a gold session and still wrote notes with
 * zero lexical bridge to the question.
 */
import { CORTEX_ADMIT_THRESHOLD, toCortexMemory } from '../memory/cortex-contract.js';
import { stemToken, tokenize } from '../protocol/index.js';
import { contentTokens } from './longmemeval-fact-coverage.js';
import { extractNoteItems, packOfNotesWithHits, parseExtractedNotes } from './longmemeval-extract-pilot.js';
import { longMemEvalTasks } from './memory-lane-adapters.js';

export const LME_READ_LOSS_SCHEMA = 'microglia.longmemeval-read-loss-anatomy/1';
export const LME_READ_LOSS_METRIC = 'longmemeval-read-loss-anatomy@note-funnel@zero-call/1';
export const LME_READ_LOSS_FIXTURE_SCHEMA = 'microglia.longmemeval-read-loss-anatomy-fixture/1';
export const LME_READ_LOSS_FIXTURE_REL = 'eval/fixtures/longmemeval-read-loss-anatomy-r521.json';
export const LME_READ_LOSS_TASKS = 22;
export const LME_READ_LOSS_NOTES = 193;
export const LME_READ_LOSS_RENDERED = 49;
export const LME_READ_LOSS_EMPTY = 7;
export const LME_READ_LOSS_SELECTOR_MISSES = 6;
export const LME_READ_LOSS_ADMIT = CORTEX_ADMIT_THRESHOLD;

export type ReadLossRow = {
  readonly id: string;
  readonly coverageClass: string;
  readonly questionType: string;
  readonly selectorGold: boolean;
  readonly notes: number;
  readonly admitted: number;
  readonly candidates: number;
  readonly hits: number;
  readonly rendered: number;
  readonly packChars: number;
  readonly bridgeTokens: number;
  readonly answerInNotes: boolean;
  readonly answerInPack: boolean;
};

export type ReadLossFixture = {
  readonly schema: typeof LME_READ_LOSS_FIXTURE_SCHEMA;
  readonly dataset: {
    readonly name: string;
    readonly tasks: number;
    readonly notes: number;
    readonly rendered: number;
    readonly releaseSha256: string;
  };
  readonly provenance: {
    readonly releaseSha256: string;
    readonly probeFixtureSha256: string;
    readonly probeRecordSha256: string;
  };
  readonly checks: {
    readonly tasks: number;
    readonly packsReproduced: number;
  };
  readonly rows: readonly ReadLossRow[];
};

export type ReadLossVerdicts = {
  readonly funnelConsistent: boolean;
  readonly packsReproduced: boolean;
  readonly admissionSilent: boolean;
  readonly renderingFaithful: boolean;
  readonly candidacyDominates: boolean;
};

export type ReadLossOutcome = 'candidacy-bound' | 'rendering-bound' | 'unresolved';

export type ReadLossAnatomyRecord = {
  readonly schema: typeof LME_READ_LOSS_SCHEMA;
  readonly metric: typeof LME_READ_LOSS_METRIC;
  readonly source: ReadLossFixture['provenance'];
  readonly dataset: ReadLossFixture['dataset'];
  readonly funnel: {
    readonly extracted: number;
    readonly admitted: number;
    readonly candidates: number;
    readonly hits: number;
    readonly rendered: number;
    readonly lostAdmission: number;
    readonly lostCandidacy: number;
    readonly lostRank: number;
    readonly lostBudget: number;
  };
  readonly packs: {
    readonly tasks: number;
    readonly nonEmpty: number;
    readonly empty: number;
    readonly selectorGold: number;
    readonly selectorMiss: number;
    readonly goldReadNoBridge: number;
  };
  readonly answers: {
    readonly inNotes: number;
    readonly inPack: number;
    readonly lostByRendering: number;
  };
  readonly checks: ReadLossFixture['checks'];
  readonly verdicts: ReadLossVerdicts;
  readonly outcome: ReadLossOutcome;
  readonly reason: string;
  readonly limitations: readonly string[];
  readonly cost: { readonly calls: 0; readonly cny: 0 };
};

export const LME_READ_LOSS_LIMITATIONS: readonly string[] = [
  'No model call was made: every field is derived from the committed R520 probe fixture and the committed R520 paid probe record.',
  'The slice is the 22 coverage-miss tasks R520 bought, not the 500-task split, so every rate here is a mechanism reading at that size and never a leaderboard cell.',
  'Candidacy is the stemmed token overlap between the question and a note, which is exactly the candidate set `LexicalIndex.candidates` returns for a stemmed query; it is a lexical statement about the arm\'s read path, not a semantic judgement about relevance.',
  '`admitted` records whether a note would survive `CortexJournal.load()`\'s value gate, and it is computed separately from candidacy: the notes pack puts items into a fresh memory after opening, so the gate is measured on a reload, not on the write path the record ran, and a change in note trust would break the row invariant rather than hide the gate.',
  'The answer-visibility flags test content-token overlap between the gold answer and the note or pack text; numeric and multi-hop answers that are computed rather than quoted are counted as absent, so `answerInNotes` is a lower bound and not a ceiling on what a reader could derive.',
  'Seven empty packs are attributed by whether the extracted top-1 session is a gold session; that attribute does not say whether a different session would have answered the question, only that the one read was not gold.',
  'The anatomy authorises no paid arm: the registered next step is a zero-call simulation (R522) of a relaxed read gate over the same 22 tasks.',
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

/** The distinct Porter-stemmed tokens of one text, in query order — the lexical index's own token form. */
function stemsOf(text: string): readonly string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of tokenize(text)) {
    const stem = stemToken(token);
    if (seen.has(stem)) continue;
    seen.add(stem);
    out.push(stem);
  }
  return out;
}

/** The distinct stemmed tokens two texts share, in the order the first text introduces them. */
export function sharedStems(left: string, right: string): readonly string[] {
  const rightStems = new Set(stemsOf(right));
  return stemsOf(left).filter((stem) => rightStems.has(stem));
}

/** The distinct content tokens of a gold answer, the lexical form the visibility flags test. */
export function answerTokensOf(answer: string): readonly string[] {
  return [...new Set(contentTokens(answer))];
}

type SelectedRow = {
  readonly id: string;
  readonly sessionId: string;
};

type ProbeItem = {
  readonly id: string;
  readonly coverageClass: string;
  readonly reply: string;
  readonly packIds: readonly string[];
  readonly packRendered: string;
};

function selectedRowsOf(probeFixture: Record<string, unknown>): ReadonlyMap<string, SelectedRow> {
  const selected = requireArray(probeFixture['selected'], 'probe fixture.selected');
  const map = new Map<string, SelectedRow>();
  for (const [index, entry] of selected.entries()) {
    const row = requireRecord(entry, `probe fixture.selected[${String(index)}]`);
    const id = requireString(row['id'], `probe fixture.selected[${String(index)}].id`);
    if (map.has(id)) throw new RangeError(`probe fixture.selected repeats task ${id}`);
    map.set(id, {
      id,
      sessionId: requireString(row['sessionId'], `probe fixture.selected[${String(index)}].sessionId`),
    });
  }
  return map;
}

function probeItemsOf(probeRecord: Record<string, unknown>): ReadonlyMap<string, ProbeItem> {
  const items = requireArray(probeRecord['items'], 'probe record.items');
  const map = new Map<string, ProbeItem>();
  for (const [index, entry] of items.entries()) {
    const item = requireRecord(entry, `probe record.items[${String(index)}]`);
    const id = requireString(item['id'], `probe record.items[${String(index)}].id`);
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
    const packIds = requireArray(pack['ids'], `probe record ${id}.pack.ids`).map((value, position) =>
      requireString(value, `probe record ${id}.pack.ids[${String(position)}]`),
    );
    if (typeof pack['rendered'] !== 'string') {
      throw new RangeError(`probe record ${id}.pack.rendered must be a string`);
    }
    map.set(id, {
      id,
      coverageClass: requireString(item['coverageClass'], `probe record ${id}.coverageClass`),
      reply,
      packIds,
      packRendered: pack['rendered'],
    });
  }
  return map;
}

/**
 * Derive the 22-row read-loss fixture from the committed probe fixture and paid probe record.
 *
 * Every pack is rebuilt by the same local pipeline the probe used; a task whose rebuilt pack ids or
 * text differ from the paid record throws rather than writing a fixture that describes a different
 * run.
 */
export async function deriveReadLossFixture(
  probeFixture: unknown,
  probeRecord: unknown,
  provenance: ReadLossFixture['provenance'],
): Promise<ReadLossFixture> {
  const fixture = requireRecord(probeFixture, 'probe fixture');
  const record = requireRecord(probeRecord, 'probe record');
  const tasks = longMemEvalTasks(requireArray(fixture['tasks'], 'probe fixture.tasks'));
  if (tasks.length === 0) throw new RangeError('probe fixture carries no tasks');
  const selected = selectedRowsOf(fixture);
  const items = probeItemsOf(record);
  const seen = new Set(tasks.map((task) => task.id));
  for (const id of items.keys()) {
    if (!seen.has(id)) throw new RangeError(`probe record row ${id} has no task in the probe fixture`);
  }
  const rows: ReadLossRow[] = [];
  let reproduced = 0;
  let notes = 0;
  let rendered = 0;
  for (const task of tasks) {
    const item = items.get(task.id);
    if (item === undefined) throw new RangeError(`probe record has no row for task ${task.id}`);
    const picked = selected.get(task.id);
    if (picked === undefined) throw new RangeError(`probe fixture.selected has no row for task ${task.id}`);
    const noteLines = parseExtractedNotes(item.reply);
    const knowledge = extractNoteItems(task, 0, noteLines);
    const gate = new Set(
      knowledge.filter((entry) => toCortexMemory(entry).value >= LME_READ_LOSS_ADMIT).map((entry) => entry.id),
    );
    const { pack, hitIds } = await packOfNotesWithHits(task, [noteLines]);
    if (
      JSON.stringify(pack.ids) !== JSON.stringify(item.packIds) ||
      pack.rendered !== item.packRendered
    ) {
      throw new RangeError(`task ${task.id}: the local pipeline does not reproduce the committed pack`);
    }
    reproduced += 1;
    const candidates = knowledge.flatMap((entry, index) => {
      const shared = sharedStems(task.question, noteLines[index]!);
      return shared.length === 0 ? [] : [{ id: entry.id, shared }];
    });
    const renderedIds = new Set(pack.ids);
    const hitSet = new Set(hitIds);
    const bridges = new Set(candidates.flatMap((entry) => entry.shared));
    const answerTokens = new Set(answerTokensOf(task.answer));
    const noteTokens = new Set(noteLines.flatMap((note) => contentTokens(note)));
    const packTokens = new Set(contentTokens(pack.rendered));
    const answerInNotes =
      answerTokens.size > 0 && [...answerTokens].some((token) => noteTokens.has(token));
    const answerInPack = answerTokens.size > 0 && [...answerTokens].some((token) => packTokens.has(token));
    notes += noteLines.length;
    rendered += candidates.filter((entry) => renderedIds.has(entry.id)).length;
    rows.push({
      id: task.id,
      coverageClass: item.coverageClass,
      questionType: task.questionType,
      selectorGold: task.evidenceSessionIds.includes(picked.sessionId),
      notes: noteLines.length,
      admitted: gate.size,
      candidates: candidates.length,
      hits: candidates.filter((entry) => hitSet.has(entry.id)).length,
      rendered: candidates.filter((entry) => renderedIds.has(entry.id)).length,
      packChars: pack.rendered.length,
      bridgeTokens: bridges.size,
      answerInNotes,
      answerInPack,
    });
  }
  return {
    schema: LME_READ_LOSS_FIXTURE_SCHEMA,
    dataset: {
      name: 'LongMemEval-S read-loss slice (22 paid k=1 probe tasks)',
      tasks: rows.length,
      notes,
      rendered,
      releaseSha256: provenance.releaseSha256,
    },
    provenance,
    checks: { tasks: rows.length, packsReproduced: reproduced },
    rows,
  };
}

function validateRow(entry: unknown, index: number): ReadLossRow {
  const row = requireRecord(entry, `rows[${String(index)}]`);
  const rowValue: ReadLossRow = {
    id: requireString(row['id'], `rows[${String(index)}].id`),
    coverageClass: requireString(row['coverageClass'], `rows[${String(index)}].coverageClass`),
    questionType: requireString(row['questionType'], `rows[${String(index)}].questionType`),
    selectorGold: requireBoolean(row['selectorGold'], `rows[${String(index)}].selectorGold`),
    notes: requireInt(row['notes'], `rows[${String(index)}].notes`),
    admitted: requireInt(row['admitted'], `rows[${String(index)}].admitted`),
    candidates: requireInt(row['candidates'], `rows[${String(index)}].candidates`),
    hits: requireInt(row['hits'], `rows[${String(index)}].hits`),
    rendered: requireInt(row['rendered'], `rows[${String(index)}].rendered`),
    packChars: requireInt(row['packChars'], `rows[${String(index)}].packChars`),
    bridgeTokens: requireInt(row['bridgeTokens'], `rows[${String(index)}].bridgeTokens`),
    answerInNotes: requireBoolean(row['answerInNotes'], `rows[${String(index)}].answerInNotes`),
    answerInPack: requireBoolean(row['answerInPack'], `rows[${String(index)}].answerInPack`),
  };
  if (
    !(
      rowValue.rendered <= rowValue.hits &&
      rowValue.hits <= rowValue.candidates &&
      rowValue.candidates <= rowValue.admitted &&
      rowValue.admitted <= rowValue.notes
    )
  ) {
    throw new RangeError(
      `rows[${String(index)}] breaks the funnel: rendered ${String(rowValue.rendered)} <= hits ${String(rowValue.hits)} <= candidates ${String(rowValue.candidates)} <= admitted ${String(rowValue.admitted)} <= notes ${String(rowValue.notes)}`,
    );
  }
  return rowValue;
}

/** Strict structural validation of the committed 22-row fixture. */
export function validateReadLossFixture(value: unknown): ReadLossFixture {
  const raw = requireRecord(value, 'read-loss fixture');
  if (raw['schema'] !== LME_READ_LOSS_FIXTURE_SCHEMA) {
    throw new RangeError(`read-loss fixture schema must be ${LME_READ_LOSS_FIXTURE_SCHEMA}`);
  }
  const datasetRaw = requireRecord(raw['dataset'], 'dataset');
  const dataset = {
    name: requireString(datasetRaw['name'], 'dataset.name'),
    tasks: requireInt(datasetRaw['tasks'], 'dataset.tasks'),
    notes: requireInt(datasetRaw['notes'], 'dataset.notes'),
    rendered: requireInt(datasetRaw['rendered'], 'dataset.rendered'),
    releaseSha256: requireString(datasetRaw['releaseSha256'], 'dataset.releaseSha256'),
  };
  if (
    dataset.tasks !== LME_READ_LOSS_TASKS ||
    dataset.notes !== LME_READ_LOSS_NOTES ||
    dataset.rendered !== LME_READ_LOSS_RENDERED
  ) {
    throw new RangeError(
      `dataset header must carry ${String(LME_READ_LOSS_TASKS)} tasks, ${String(LME_READ_LOSS_NOTES)} notes and ${String(LME_READ_LOSS_RENDERED)} rendered`,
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
    packsReproduced: requireInt(checksRaw['packsReproduced'], 'checks.packsReproduced'),
  };
  if (checks.tasks !== LME_READ_LOSS_TASKS) {
    throw new RangeError(`checks.tasks must be ${String(LME_READ_LOSS_TASKS)}`);
  }
  if (checks.packsReproduced > LME_READ_LOSS_TASKS) {
    throw new RangeError(`checks.packsReproduced cannot exceed ${String(LME_READ_LOSS_TASKS)}`);
  }
  const rowsRaw = requireArray(raw['rows'], 'rows');
  if (rowsRaw.length !== LME_READ_LOSS_TASKS) {
    throw new RangeError(`rows must carry ${String(LME_READ_LOSS_TASKS)} tasks`);
  }
  const seen = new Set<string>();
  const rows = rowsRaw.map((entry, index) => {
    const row = validateRow(entry, index);
    if (seen.has(row.id)) throw new RangeError(`rows repeat task ${row.id}`);
    seen.add(row.id);
    return row;
  });
  return { schema: LME_READ_LOSS_FIXTURE_SCHEMA, dataset, provenance, checks, rows };
}

/** The registered outcome: fixed precedence, so a loss at the gate is never relabelled as a budget cut. */
export function readLossOutcomeOf(verdicts: ReadLossVerdicts): ReadLossOutcome {
  if (!verdicts.funnelConsistent || !verdicts.packsReproduced) return 'unresolved';
  if (!verdicts.renderingFaithful) return 'rendering-bound';
  if (!verdicts.admissionSilent || !verdicts.candidacyDominates) return 'unresolved';
  return 'candidacy-bound';
}

/** Build the record from a validated fixture; every number is recomputed here. */
export function buildReadLossAnatomyRecord(fixtureValue: unknown): ReadLossAnatomyRecord {
  const fixture = validateReadLossFixture(fixtureValue);
  let extracted = 0;
  let admitted = 0;
  let candidates = 0;
  let hits = 0;
  let rendered = 0;
  let nonEmpty = 0;
  let selectorGold = 0;
  let selectorMiss = 0;
  let goldReadNoBridge = 0;
  let inNotes = 0;
  let inPack = 0;
  for (const row of fixture.rows) {
    extracted += row.notes;
    admitted += row.admitted;
    candidates += row.candidates;
    hits += row.hits;
    rendered += row.rendered;
    if (row.selectorGold) selectorGold += 1;
    if (row.rendered > 0) {
      nonEmpty += 1;
    } else if (row.selectorGold) {
      goldReadNoBridge += 1;
    } else {
      selectorMiss += 1;
    }
    if (row.answerInNotes) inNotes += 1;
    if (row.answerInPack) inPack += 1;
  }
  const empty = fixture.rows.length - nonEmpty;
  const lostAdmission = extracted - admitted;
  const lostCandidacy = admitted - candidates;
  const lostRank = candidates - hits;
  const lostBudget = hits - rendered;
  const verdicts: ReadLossVerdicts = {
    funnelConsistent:
      extracted === fixture.dataset.notes &&
      rendered === fixture.dataset.rendered &&
      empty === LME_READ_LOSS_EMPTY,
    packsReproduced: fixture.checks.packsReproduced === fixture.checks.tasks,
    admissionSilent: lostAdmission === 0,
    renderingFaithful: lostRank === 0 && lostBudget === 0,
    candidacyDominates: lostCandidacy > lostRank + lostBudget,
  };
  const outcome = readLossOutcomeOf(verdicts);
  const candidacyPct = (lostCandidacy / Math.max(extracted, 1)) * 100;
  return {
    schema: LME_READ_LOSS_SCHEMA,
    metric: LME_READ_LOSS_METRIC,
    source: fixture.provenance,
    dataset: fixture.dataset,
    funnel: {
      extracted,
      admitted,
      candidates,
      hits,
      rendered,
      lostAdmission,
      lostCandidacy,
      lostRank,
      lostBudget,
    },
    packs: {
      tasks: fixture.rows.length,
      nonEmpty,
      empty,
      selectorGold,
      selectorMiss,
      goldReadNoBridge,
    },
    answers: { inNotes, inPack, lostByRendering: inNotes - inPack },
    checks: fixture.checks,
    verdicts,
    outcome,
    reason:
      `${String(extracted)} extracted -> ${String(admitted)} admitted -> ${String(candidates)} candidates -> ` +
      `${String(hits)} hits -> ${String(rendered)} rendered; lost ${String(lostAdmission)} at admission, ` +
      `${String(lostCandidacy)} of ${String(extracted)} (${candidacyPct.toFixed(1)}%) at candidacy, ` +
      `${String(lostRank)} at rank, ${String(lostBudget)} at budget; ` +
      `${String(empty)} of ${String(fixture.rows.length)} packs empty ` +
      `(${String(selectorMiss)} selector miss, ${String(goldReadNoBridge)} gold read with no bridge); ` +
      `outcome ${outcome}`,
    limitations: LME_READ_LOSS_LIMITATIONS,
    cost: { calls: 0, cny: 0 },
  };
}

/** Byte-for-byte replay check: the record must equal what the fixture rebuilds. */
export function checkReadLossAnatomyRecord(record: unknown, fixture: unknown): boolean {
  const rebuilt = buildReadLossAnatomyRecord(fixture);
  if (JSON.stringify(record) !== JSON.stringify(rebuilt)) {
    throw new RangeError('read-loss anatomy record drifted from its fixture');
  }
  return true;
}

export function readLossAnatomyLines(record: ReadLossAnatomyRecord): string[] {
  const { funnel, packs, answers } = record;
  return [
    `metric: ${record.metric}`,
    `funnel: ${String(funnel.extracted)} extracted -> ${String(funnel.admitted)} admitted -> ${String(funnel.candidates)} candidates -> ${String(funnel.hits)} hits -> ${String(funnel.rendered)} rendered (admission ${String(funnel.lostAdmission)}, candidacy ${String(funnel.lostCandidacy)}, rank ${String(funnel.lostRank)}, budget ${String(funnel.lostBudget)})`,
    `packs: ${String(packs.tasks)} tasks, ${String(packs.empty)} empty (${String(packs.selectorMiss)} selector miss, ${String(packs.goldReadNoBridge)} gold read no bridge), ${String(packs.nonEmpty)} served, selector gold ${String(packs.selectorGold)}`,
    `answers: in notes ${String(answers.inNotes)}, in pack ${String(answers.inPack)}, lost by rendering ${String(answers.lostByRendering)}`,
    `verdict: ${record.outcome} — ${record.reason}`,
  ];
}
