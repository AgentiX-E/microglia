/**
 * R387 — memory pack fit: a zero-call probe of the rendering rule at the head of a pack.
 *
 * ## The defect this measures
 *
 * R386 left one number unexplained: 144 of 500 LongMemEval-S packs in the R384 full record (0.288)
 * render with no memory line at all, while only 10.2% of packs reach the character budget. That
 * contradicted the readback's own conclusion that the empty pack was a ranking or threshold miss.
 *
 * It is a rendering rule. `renderPackHits` walks the hits best first and stopped at the first line
 * that would exceed the character budget. With the session-granularity arm a session chunk holds
 * several turns joined verbatim and is routinely longer than the 16,000-character budget, so when
 * the top-ranked chunk is oversized the loop breaks before admitting any line and the pack is empty:
 * the prompt tells the model there is no memory, and the second-ranked chunk is discarded by the
 * length of the first. The store had four hits; the pack used none.
 *
 * R387 fixes the rule in `renderPackHits`: while nothing has been admitted, an oversized hit is
 * skipped and the first hit that fits becomes the head; after the head the stop rule is unchanged.
 * This gate is the zero-call measurement of that change on the official LongMemEval-S fixture with
 * the lexical counterpart of the R384 arm (`cortex-notes-session-stem-time`): for every task it
 * records the hits, the head line length, the old break pack and the new first-fit pack, and reports
 * how many packs the fix recovers and how many rows gain the gold string.
 *
 * No model, embedding or network call is made. The lexical arm reproduces the record's empty-pack
 * count within 8 tasks (136 vs 144) and its gold-in-pack count exactly (138), so the probe measures
 * the rule rather than a new treatment; the accuracy effect of a larger pack still needs a paid
 * dispatch, and the gate says so in its limitations.
 */
import { createHash } from 'node:crypto';
import { assertNoDownstreamDomainWords } from './domain-guard.js';
import {
  MA_LME_STRATA,
  answerInPack,
  maRound4,
} from './memory-availability-gate.js';
import {
  CORTEX_LANE_TASK,
  cortexArmPresetOf,
  ingestLaneTask,
  renderPackHits,
} from './memory-lane-cortex-arm.js';
import { longMemEvalTasks } from './memory-lane-adapters.js';
import { CortexJournal, EmbeddedMemory } from '../memory/index.js';
import { InMemoryCortexStorage } from './in-memory-cortex-storage.js';
import type { SearchHit } from '../memory/index.js';

export const PACK_FIT_GATE_SCHEMA = 'microglia.memory-pack-fit-gate/1';
export const PACK_FIT_GATE_METRIC = 'memory-pack-fit@head-skip/1';

export const PF_LANES = ['longmemeval-s'] as const;
export type PfLane = (typeof PF_LANES)[number];

/** The lexical counterpart of the R384 LongMemEval-S arm: same granularity, limit, budget and time. */
export const PF_ARM = 'cortex-notes-session-stem-time';

/** The arm asks for at most four hits, so a pack with no head can skip at most four lines. */
export const PF_MAX_HEAD_SKIPS = 4;

export type PfRow = {
  readonly lane: PfLane;
  readonly stratum: string;
  /** Hits the arm asked for (limit 4, or fewer). */
  readonly hits: number;
  /** Character length of the head line, 0 when there were no hits. */
  readonly headChars: number;
  /** Hits skipped at the head before the first one that fit the budget. */
  readonly headSkips: number;
  readonly maxChars: number;
  /** The old rule: stop at the first line that would exceed the budget. */
  readonly breakUnits: number;
  readonly breakChars: number;
  readonly breakAvailable: boolean;
  /** The R387 rule: skip an oversized head, then stop at the first overflow. */
  readonly fitUnits: number;
  readonly fitChars: number;
  readonly fitAvailable: boolean;
};

export type PfSource = {
  readonly lane: PfLane;
  readonly fixture: string;
  readonly fixtureSha256: string;
  readonly arm: string;
  readonly derivedBy: string;
};

export type PfInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly sources: readonly PfSource[];
  readonly rows: readonly PfRow[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
};

export type PfReading = {
  readonly n: number;
  readonly breakEmpty: number;
  readonly fitEmpty: number;
  readonly breakNonEmpty: number;
  readonly fitNonEmpty: number;
  readonly breakUnits: number;
  readonly fitUnits: number;
  readonly breakAvailable: number;
  readonly fitAvailable: number;
  readonly availabilityBreak: number;
  readonly availabilityFit: number;
  readonly availabilityGainPp: number;
  readonly emptyRecovered: number;
  readonly goldRecovered: number;
  readonly goldLost: number;
  readonly oversizedHeads: number;
  readonly emptyHits: number;
  readonly headSkips: number;
  readonly headSkipMax: number;
  readonly budgetViolations: number;
  readonly maxChars: number;
  readonly strata: Readonly<Record<string, PfStratumReading>>;
};

export type PfStratumReading = {
  readonly n: number;
  readonly breakEmpty: number;
  readonly fitEmpty: number;
  readonly breakAvailable: number;
  readonly fitAvailable: number;
};

export type PfVerdict = {
  readonly breakEmptyAboveQuarter: boolean;
  readonly fitEmptyBelowTenth: boolean;
  readonly firstFitShrinksEmpty: boolean;
  readonly firstFitRecoversEmptyPacks: boolean;
  readonly firstFitRaisesAvailability: boolean;
  readonly firstFitLosesNoAvailableRow: boolean;
  readonly firstFitRespectsBudget: boolean;
  readonly headSkipsStayWithinLimit: boolean;
  readonly breakEmptyEqualsOversizedHeads: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryPackFitRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly sources: readonly PfSource[];
  readonly reading: PfReading;
  readonly verdicts: PfVerdict;
  readonly dimensions: readonly {
    readonly name: string;
    readonly status: string;
    readonly reason: string;
  }[];
  readonly reference: readonly string[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export function pfSha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** One rendered pack line, exactly as `renderPackHits` builds it. */
function lineOf(hit: SearchHit): string {
  return `- ${hit.item.statement.replace(/\s+/g, ' ').trim()}`;
}

/** The pre-R387 rule, kept here so the gate can read both packs from the same hits. */
function breakPack(hits: readonly SearchHit[], maxChars: number): { rendered: string; units: number } {
  let rendered = '';
  let units = 0;
  for (const hit of hits) {
    const line = lineOf(hit);
    const next = rendered === '' ? line : `${rendered}\n${line}`;
    if (next.length > maxChars) break;
    rendered = next;
    units += 1;
  }
  return { rendered, units };
}

/** How many hits at the head do not fit the budget before the first one that does. */
function headSkipsOf(hits: readonly SearchHit[], maxChars: number): number {
  let skips = 0;
  for (const hit of hits) {
    if (lineOf(hit).length <= maxChars) break;
    skips += 1;
  }
  return skips;
}

/**
 * Derive one row per LongMemEval-S task by running the lexical arm in a fresh in-memory store.
 *
 * A fresh store per task keeps BM25 statistics task-local and the derivation deterministic; the
 * R384 hybrid dispatch shared one store across a wave, which is noted in the gate's limitations.
 */
export async function derivePackFitRows(fixture: unknown): Promise<PfRow[]> {
  if (!Array.isArray(fixture)) throw new RangeError('longmemeval fixture must be a list of tasks');
  const preset = cortexArmPresetOf(PF_ARM)!;
  const tasks = longMemEvalTasks(fixture);
  const rows: PfRow[] = [];
  for (const task of tasks) {
    const memory = await EmbeddedMemory.open(new CortexJournal({ storage: new InMemoryCortexStorage() }));
    await ingestLaneTask(memory, task, preset.granularity, preset.time === true);
    const hits = await memory.search({
      task: CORTEX_LANE_TASK,
      text: task.question,
      namespace: task.id,
      limit: preset.limit,
      stemming: preset.stemming,
    });
    await memory.close();
    const old = breakPack(hits, preset.maxChars);
    const fit = renderPackHits(hits, preset.maxChars);
    rows.push({
      lane: 'longmemeval-s',
      stratum: task.questionType,
      hits: hits.length,
      headChars: hits.length === 0 ? 0 : lineOf(hits[0]!).length,
      headSkips: headSkipsOf(hits, preset.maxChars),
      maxChars: preset.maxChars,
      breakUnits: old.units,
      breakChars: old.rendered.length,
      breakAvailable: answerInPack(old.rendered, task.answer),
      fitUnits: fit.ids.length,
      fitChars: fit.rendered.length,
      fitAvailable: answerInPack(fit.rendered, task.answer),
    });
  }
  return rows;
}

function requireInt(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer`);
  }
  return value;
}

function requireBool(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${name} must be a boolean`);
  return value;
}

function validateSources(sources: unknown): PfSource[] {
  if (!Array.isArray(sources) || sources.length === 0) {
    throw new RangeError('sources must be a non-empty list');
  }
  for (const [index, raw] of sources.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`source ${index} must be an object`);
    const source = raw as Record<string, unknown>;
    if (!(PF_LANES as readonly string[]).includes(String(source['lane']))) {
      throw new RangeError(`source ${index} has unknown lane '${String(source['lane'])}'`);
    }
    for (const field of ['fixture', 'fixtureSha256', 'arm', 'derivedBy'] as const) {
      if (typeof source[field] !== 'string' || (source[field] as string).length === 0) {
        throw new RangeError(`source ${index}.${field} must be a non-empty string`);
      }
    }
  }
  return sources as PfSource[];
}

function validateRows(rows: unknown): PfRow[] {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new RangeError('rows must be a non-empty list');
  }
  for (const [index, raw] of rows.entries()) {
    if (raw === null || typeof raw !== 'object') throw new RangeError(`row ${index} must be an object`);
    const row = raw as Record<string, unknown>;
    if (!(PF_LANES as readonly string[]).includes(String(row['lane']))) {
      throw new RangeError(`row ${index} has unknown lane '${String(row['lane'])}'`);
    }
    if (typeof row['stratum'] !== 'string' || (row['stratum'] as string).length === 0) {
      throw new RangeError(`row ${index}.stratum must be a non-empty string`);
    }
    for (const field of [
      'hits',
      'headChars',
      'headSkips',
      'maxChars',
      'breakUnits',
      'breakChars',
      'fitUnits',
      'fitChars',
    ] as const) {
      requireInt(row[field], `row ${index}.${field}`);
    }
    requireBool(row['breakAvailable'], `row ${index}.breakAvailable`);
    requireBool(row['fitAvailable'], `row ${index}.fitAvailable`);
    if ((row['hits'] as number) === 0 && (row['breakUnits'] as number) > 0) {
      throw new RangeError(`row ${index} has units without hits`);
    }
  }
  return rows as PfRow[];
}

function requireStrings(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new RangeError(`${name} must be a list of strings`);
  }
  return value as string[];
}

export function validatePackFitInput(input: unknown): void {
  if (input === null || typeof input !== 'object') throw new RangeError('input must be an object');
  const value = input as Record<string, unknown>;
  if (value['schema'] !== PACK_FIT_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${PACK_FIT_GATE_SCHEMA}`);
  }
  const source = value['source'] as Record<string, unknown> | undefined;
  if (
    source === undefined ||
    typeof source['path'] !== 'string' ||
    typeof source['sha256'] !== 'string'
  ) {
    throw new RangeError('source must carry path and sha256');
  }
  validateSources(value['sources']);
  validateRows(value['rows']);
  const reference = requireStrings(value['reference'], 'reference');
  if (reference.length === 0) throw new RangeError('reference must have at least one entry');
  const notes = requireStrings(value['notes'], 'notes');
  if (notes.length === 0) throw new RangeError('notes must have at least one entry');
  assertNoDownstreamDomainWords(JSON.stringify(value), 'input');
}

function readingOf(rows: readonly PfRow[]): PfReading {
  const n = rows.length;
  const strata: Record<string, PfStratumReading> = {};
  for (const stratum of MA_LME_STRATA) {
    const subset = rows.filter((row) => row.stratum === stratum);
    if (subset.length === 0) continue;
    strata[stratum] = {
      n: subset.length,
      breakEmpty: subset.filter((row) => row.breakUnits === 0).length,
      fitEmpty: subset.filter((row) => row.fitUnits === 0).length,
      breakAvailable: subset.filter((row) => row.breakAvailable).length,
      fitAvailable: subset.filter((row) => row.fitAvailable).length,
    };
  }
  const breakEmpty = rows.filter((row) => row.breakUnits === 0).length;
  const fitEmpty = rows.filter((row) => row.fitUnits === 0).length;
  const breakAvailable = rows.filter((row) => row.breakAvailable).length;
  const fitAvailable = rows.filter((row) => row.fitAvailable).length;
  const oversizedHeads = rows.filter((row) => row.hits > 0 && row.headChars > row.maxChars).length;
  const emptyHits = rows.filter((row) => row.hits === 0).length;
  return {
    n,
    breakEmpty,
    fitEmpty,
    breakNonEmpty: n - breakEmpty,
    fitNonEmpty: n - fitEmpty,
    breakUnits: rows.reduce((sum, row) => sum + row.breakUnits, 0),
    fitUnits: rows.reduce((sum, row) => sum + row.fitUnits, 0),
    breakAvailable,
    fitAvailable,
    availabilityBreak: maRound4(breakAvailable / n),
    availabilityFit: maRound4(fitAvailable / n),
    availabilityGainPp: maRound4(((fitAvailable - breakAvailable) / n) * 100),
    emptyRecovered: rows.filter((row) => row.breakUnits === 0 && row.fitUnits > 0).length,
    goldRecovered: rows.filter((row) => !row.breakAvailable && row.fitAvailable).length,
    goldLost: rows.filter((row) => row.breakAvailable && !row.fitAvailable).length,
    oversizedHeads,
    emptyHits,
    headSkips: rows.reduce((sum, row) => sum + row.headSkips, 0),
    headSkipMax: rows.reduce((max, row) => Math.max(max, row.headSkips), 0),
    budgetViolations: rows.filter((row) => row.fitChars > row.maxChars || row.breakChars > row.maxChars).length,
    maxChars: rows[0]!.maxChars,
    strata,
  };
}

export function buildMemoryPackFitRecord(input: PfInput): MemoryPackFitRecord {
  validatePackFitInput(input);
  const reading = readingOf(input.rows);
  const checks = {
    breakEmptyAboveQuarter: reading.breakEmpty / reading.n > 0.25,
    fitEmptyBelowTenth: reading.fitEmpty / reading.n < 0.1,
    firstFitShrinksEmpty: reading.fitEmpty < reading.breakEmpty,
    firstFitRecoversEmptyPacks: reading.emptyRecovered >= 0.9 * reading.breakEmpty && reading.breakEmpty > 0,
    firstFitRaisesAvailability: reading.fitAvailable > reading.breakAvailable,
    firstFitLosesNoAvailableRow: reading.goldLost === 0,
    firstFitRespectsBudget: reading.budgetViolations === 0,
    headSkipsStayWithinLimit: reading.headSkipMax <= PF_MAX_HEAD_SKIPS,
    breakEmptyEqualsOversizedHeads:
      reading.breakEmpty === reading.oversizedHeads + reading.emptyHits,
  };
  const verdicts: PfVerdict = {
    ...checks,
    replicationVerified: Object.values(checks).every((value) => value === true),
  };
  return {
    schema: PACK_FIT_GATE_SCHEMA,
    metric: input.metric ?? PACK_FIT_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    sources: input.sources,
    reading,
    verdicts,
    dimensions: [
      {
        name: 'render-rule',
        status: 'measured',
        reason: 'both packs rendered from the same hits: the old break rule and the fixed first-fit rule',
      },
      {
        name: 'availability',
        status: 'measured',
        reason: 'gold string in the rendered pack under the R385 lexical oracle; a floor, not an annotator',
      },
      {
        name: 'cost',
        status: 'measured',
        reason: 'zero calls: the lexical arm runs in an in-memory store on the committed full fixture',
      },
      {
        name: 'accuracy',
        status: 'not-comparable',
        reason: 'a larger pack changes the prompt; any accuracy delta needs a paid dispatch on the same tasks',
      },
    ],
    reference: input.reference,
    notes: input.notes,
    limitations: [
      'The probe runs the lexical arm (cortex-notes-session-stem-time), the lexical counterpart of the R384 hybrid arm; the hybrid ranking could rank a different chunk first.',
      'A fresh in-memory store per task keeps BM25 statistics task-local; the R384 dispatch shared one store across a wave, so boost values are not byte-identical.',
      'Gold-in-pack is the R385 lexical oracle: paraphrases undercount and coincidental short numbers overcount.',
      'The fix adds memory lines to prompts that previously had none; whether the model uses them well is an accuracy question this zero-call gate cannot answer.',
      'No model, embedding or network call was made for R387.',
    ],
  };
}

export function checkMemoryPackFitRecord(record: MemoryPackFitRecord, input: PfInput): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryPackFitRecord(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-pack-fit: the record does not recompute from its inputs');
  }
}

export function memoryPackFitGateLines(record: MemoryPackFitRecord): string[] {
  const r = record.reading;
  const lines = [
    `metric: ${record.metric}`,
    `lane longmemeval-s: n=${String(r.n)} breakEmpty=${String(r.breakEmpty)} fitEmpty=${String(
      r.fitEmpty,
    )} breakUnits=${String(r.breakUnits)} fitUnits=${String(r.fitUnits)} breakAvailable=${String(
      r.breakAvailable,
    )} fitAvailable=${String(r.fitAvailable)} emptyRecovered=${String(
      r.emptyRecovered,
    )} goldRecovered=${String(r.goldRecovered)} availabilityGainPp=${String(
      r.availabilityGainPp,
    )} headSkips=${String(r.headSkips)}`,
  ];
  for (const [stratum, s] of Object.entries(r.strata)) {
    lines.push(
      `  ${stratum}: n=${String(s.n)} breakEmpty=${String(s.breakEmpty)} fitEmpty=${String(
        s.fitEmpty,
      )} breakAvailable=${String(s.breakAvailable)} fitAvailable=${String(s.fitAvailable)}`,
    );
  }
  const v = record.verdicts;
  lines.push(
    `verdicts: ${Object.keys(v)
      .filter((key) => key !== 'replicationVerified')
      .map((key) => `${key}=${String(v[key as keyof PfVerdict])}`)
      .join(' ')}`,
  );
  lines.push(`replicationVerified: ${String(v.replicationVerified)}`);
  return lines;
}
