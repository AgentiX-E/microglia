/**
 * R505 — what does a write-side fact index cost, and does any extraction granularity fit the arm's
 * CNY ceiling? A zero-call LongMemEval-S pricing ledger over the released 500-task fixture.
 *
 * R502 named the write-side fact index the largest remaining non-read candidate: 22 coverage
 * misses (`truncated` 10, `numeric` 10, `unretGold` 2), ceiling 4.4 pp, and the honest version of
 * the idea pays one model call per write unit. R503 retired the read-side rehearsal (423/500
 * against 440/500, p = 0.003327) and R504 closed the deterministic write-unit levers at the same
 * 48k budget (best projected +0.06 pp, net `full` 0). What no round has priced is the write-side
 * index itself: how many write units the lane's own ingestion path produces at each granularity,
 * how many tokens one extraction call per unit would read and write, and whether the bill fits
 * the CNY 6 ceiling an arm is allowed to spend.
 *
 * This module counts write units and characters over the committed fixture through the committed
 * intake (`laneChunkItems` with time normalization and the 1,600-character window), prices them at
 * the committed deepseek-flash off-peak row of the rate card, and compares the full-population
 * bill and the targeted 22-task pilot bill with the registered ceilings. No model and no embedder
 * is called and no accuracy is claimed: every figure is a count, a token planning floor or a
 * rate-card price. The registration is `prereg/R505-longmemeval-write-index-feasibility.md`.
 */
import { RATE_CARD } from './cost.js';
import { CNY_PER_USD } from './memory-lane-dispatch.js';
import { longMemEvalTasks } from './memory-lane-adapters.js';
import { laneChunkItems, type LaneGranularity } from './memory-lane-cortex-arm.js';

export const LME_WRITE_INDEX_SCHEMA = 'microglia.longmemeval-write-index-feasibility/1';
export const LME_WRITE_INDEX_METRIC = 'longmemeval-write-index-feasibility@write-side-price@zero-call/1';
export const LME_WRITE_INDEX_FIXTURE_SCHEMA = 'microglia.longmemeval-write-index-feasibility-fixture/1';
export const WRITE_INDEX_FIXTURE_REL = 'eval/fixtures/longmemeval-write-index-r505.json';

/** The three write granularities the lane can ingest at, in registration order. */
export const WRITE_INDEX_GRANULARITIES: readonly LaneGranularity[] = ['turn', 'window', 'session'];

/** The model whose off-peak row prices the extraction calls; the rate card's default row. */
export const WRITE_INDEX_MODEL = RATE_CARD.defaultModel;

/** The window size the claimed 48k arm ingests at; only the window granularity uses it. */
export const WRITE_INDEX_WINDOW_CHARS = 1600;

/** The R502 coverage classes a write-side index targets. */
export const WRITE_INDEX_COVERAGE_CLASSES = ['truncated', 'unretGold', 'unretOther', 'numeric'] as const;

export const WRITE_INDEX_GATES = {
  /** CNY ceiling one paid arm of this lane is allowed to spend (the R503 treatment ceiling). */
  armCeilingCny: 6,
  /** CNY ceiling a targeted mechanism pilot on the R502 coverage misses may spend. */
  pilotCeilingCny: 6,
  /** The R502 ceiling of the write-fact-index candidate, in accuracy points. */
  ceilingPp: 4.4,
} as const;

/**
 * Token planning constants, fixed in the registration.
 *
 * They are a floor, not a tokenizer: four characters per prompt token plus a fixed instruction
 * overhead per call and a fixed output allowance for the extracted fact list. A real bill can be
 * higher or lower, which is why the record reports the input floor beside the total.
 */
export const WRITE_INDEX_TOKENS = {
  charsPerToken: 4,
  promptOverheadTokens: 120,
  outputTokensPerCall: 256,
} as const;

const OFF_PEAK = RATE_CARD.bands['off_peak'];

export type WriteIndexPopulationRow = {
  readonly granularity: LaneGranularity;
  readonly units: number;
  readonly chars: number;
  readonly subsetUnits: number;
  readonly subsetChars: number;
};

export type WriteIndexFixture = {
  readonly schema: string;
  readonly dataset: { readonly name: string; readonly tasks: number; readonly releaseSha256: string };
  readonly provenance: {
    readonly releaseSha256: string;
    readonly residualPath: string;
    readonly residualSha256: string;
  };
  readonly subsetTasks: number;
  readonly rows: readonly WriteIndexPopulationRow[];
};

export type WriteIndexSource = { readonly path: string; readonly sha256: string };

export type WriteIndexCostRow = {
  readonly granularity: LaneGranularity;
  readonly units: number;
  readonly chars: number;
  readonly subsetUnits: number;
  readonly subsetChars: number;
  readonly meanCharsPerUnit: number;
  readonly promptTokens: number;
  readonly outputTokens: number;
  readonly usd: number;
  readonly cny: number;
  readonly inputFloorCny: number;
  readonly subsetPromptTokens: number;
  readonly subsetOutputTokens: number;
  readonly subsetUsd: number;
  readonly subsetCny: number;
  readonly cnyPerTask: number;
  readonly subsetCnyPerTask: number;
  readonly affordableFull: boolean;
  readonly pilotFits: boolean;
};

export type WriteIndexVerdict = {
  readonly cheapestFull: LaneGranularity;
  readonly cheapestFullCny: number;
  readonly cheapestInputFloorCny: number;
  readonly ceilingMultiple: number;
  readonly inputFloorMultiple: number;
  readonly costPerCeilingPpCny: number;
  readonly fullFitsCeiling: boolean;
  readonly pilotGranularity: LaneGranularity;
  readonly pilotCny: number;
  readonly pilotFitsCeiling: boolean;
  readonly pilotRecommended: boolean;
  readonly dispatchRecommended: false;
  readonly reason: string;
};

export type WriteIndexRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: WriteIndexSource;
  readonly dataset: WriteIndexFixture['dataset'];
  readonly provenance: WriteIndexFixture['provenance'];
  readonly subsetTasks: number;
  readonly rows: readonly WriteIndexCostRow[];
  readonly gates: typeof WRITE_INDEX_GATES;
  readonly verdict: WriteIndexVerdict;
  readonly limitations: readonly string[];
  readonly cost: { readonly calls: number; readonly cny: number };
};

export const WRITE_INDEX_LIMITATIONS: readonly string[] = [
  'No answer is generated, no model is called and no accuracy is measured: every figure is a write-unit count, a token planning floor or a rate-card price.',
  'Write units and characters come from the committed intake (`laneChunkItems` with time normalization and the 1,600-character window) over the released 500-task fixture; stemming and time do not change chunk boundaries or character counts.',
  'Prompt tokens use a four-characters-per-token floor plus a fixed 120-token instruction overhead per call and a fixed 256-token output allowance per call; the provider tokenizer and a real extractor reply can differ in both directions.',
  'Every prompt token is priced at the miss band of the deepseek-flash off-peak row with the fixed 7.2 conversion; prefix-cache hits are ignored, so the bill is an upper bound on input and the peak band would double it.',
  'The ledger prices extraction only: a paid pilot or pair also pays answer and judge calls for the tasks it re-answers, which the targeted bill excludes.',
  'The targeted subset is the set of answerable tasks the R502 ledger marks as coverage misses (wrong answer and class truncated, unretGold, unretOther or numeric); pricing that subset bounds the mechanism there and says nothing about losses on the other tasks.',
  'A write-side index can add wrong facts, drop facts or merge entities; no price and no unit count models an extractor factual precision.',
  'The ledger never authorises a purchase: `dispatchRecommended` is always false and the pilot it recommends would buy only its own pre-registered ceiling.',
];

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function formatBool(value: boolean): string {
  return value ? 'true' : 'false';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value === '') throw new RangeError(`${name} must be a non-empty string`);
  return value;
}

function requireInt(value: unknown, name: string, min: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    throw new RangeError(`${name} must be an integer >= ${min}`);
  }
  return value;
}

/** Structural validation of a write-index fixture against the registered granularity list. */
export function validateWriteIndexFixture(fixture: unknown): WriteIndexFixture {
  if (!isRecord(fixture)) throw new RangeError('write-index fixture must be an object');
  if (fixture['schema'] !== LME_WRITE_INDEX_FIXTURE_SCHEMA) {
    throw new RangeError(`write-index fixture schema must be ${LME_WRITE_INDEX_FIXTURE_SCHEMA}`);
  }
  const datasetRaw = fixture['dataset'];
  if (!isRecord(datasetRaw)) throw new RangeError('write-index fixture dataset must be an object');
  const provenanceRaw = fixture['provenance'];
  if (!isRecord(provenanceRaw)) throw new RangeError('write-index fixture provenance must be an object');
  const tasks = requireInt(datasetRaw['tasks'], 'dataset.tasks', 1);
  const subsetTasks = requireInt(fixture['subsetTasks'], 'subsetTasks', 1);
  if (subsetTasks > tasks) throw new RangeError('subsetTasks cannot exceed dataset.tasks');
  const rowsRaw = fixture['rows'];
  if (!Array.isArray(rowsRaw)) throw new RangeError('write-index fixture rows must be an array');
  if (rowsRaw.length !== WRITE_INDEX_GRANULARITIES.length) {
    throw new RangeError(`write-index fixture must carry ${WRITE_INDEX_GRANULARITIES.length} granularity rows`);
  }
  const rows: WriteIndexPopulationRow[] = [];
  for (const [index, raw] of rowsRaw.entries()) {
    if (!isRecord(raw)) throw new RangeError('write-index fixture row must be an object');
    const granularity = WRITE_INDEX_GRANULARITIES[index]!;
    if (raw['granularity'] !== granularity) throw new RangeError(`row ${index} must be ${granularity}`);
    const units = requireInt(raw['units'], 'row.units', 1);
    const chars = requireInt(raw['chars'], 'row.chars', 1);
    const subsetUnits = requireInt(raw['subsetUnits'], 'row.subsetUnits', 1);
    const subsetChars = requireInt(raw['subsetChars'], 'row.subsetChars', 1);
    if (subsetUnits > units) throw new RangeError('row.subsetUnits cannot exceed row.units');
    if (subsetChars > chars) throw new RangeError('row.subsetChars cannot exceed row.chars');
    rows.push({ granularity, units, chars, subsetUnits, subsetChars });
  }
  return {
    schema: LME_WRITE_INDEX_FIXTURE_SCHEMA,
    dataset: {
      name: requireString(datasetRaw['name'], 'dataset.name'),
      tasks,
      releaseSha256: requireString(datasetRaw['releaseSha256'], 'dataset.releaseSha256'),
    },
    provenance: {
      releaseSha256: requireString(provenanceRaw['releaseSha256'], 'provenance.releaseSha256'),
      residualPath: requireString(provenanceRaw['residualPath'], 'provenance.residualPath'),
      residualSha256: requireString(provenanceRaw['residualSha256'], 'provenance.residualSha256'),
    },
    subsetTasks,
    rows,
  };
}

type Bill = {
  readonly promptTokens: number;
  readonly outputTokens: number;
  readonly usd: number;
  readonly cny: number;
};

function billOf(chars: number, units: number): Bill {
  const promptTokens = Math.ceil(chars / WRITE_INDEX_TOKENS.charsPerToken) + units * WRITE_INDEX_TOKENS.promptOverheadTokens;
  const outputTokens = units * WRITE_INDEX_TOKENS.outputTokensPerCall;
  const usd = round4((promptTokens * OFF_PEAK.miss + outputTokens * OFF_PEAK.out) / 1_000_000);
  return { promptTokens, outputTokens, usd, cny: round4(usd * CNY_PER_USD) };
}

function inputFloorCnyOf(promptTokens: number): number {
  const usd = round4((promptTokens * OFF_PEAK.miss) / 1_000_000);
  return round4(usd * CNY_PER_USD);
}

function costRow(row: WriteIndexPopulationRow, tasks: number, subsetTasks: number): WriteIndexCostRow {
  const full = billOf(row.chars, row.units);
  const subset = billOf(row.subsetChars, row.subsetUnits);
  return {
    granularity: row.granularity,
    units: row.units,
    chars: row.chars,
    subsetUnits: row.subsetUnits,
    subsetChars: row.subsetChars,
    meanCharsPerUnit: round2(row.chars / row.units),
    promptTokens: full.promptTokens,
    outputTokens: full.outputTokens,
    usd: full.usd,
    cny: full.cny,
    inputFloorCny: inputFloorCnyOf(full.promptTokens),
    subsetPromptTokens: subset.promptTokens,
    subsetOutputTokens: subset.outputTokens,
    subsetUsd: subset.usd,
    subsetCny: subset.cny,
    cnyPerTask: round4(full.cny / tasks),
    subsetCnyPerTask: round4(subset.cny / subsetTasks),
    affordableFull: full.cny <= WRITE_INDEX_GATES.armCeilingCny,
    pilotFits: subset.cny <= WRITE_INDEX_GATES.pilotCeilingCny,
  };
}

/** Lowest full-population CNY wins; ties break on fewer write units, then registration order. */
function pickCheapest(rows: readonly WriteIndexCostRow[]): WriteIndexCostRow {
  let best = rows[0]!;
  for (const row of rows) {
    if (row.cny < best.cny || (row.cny === best.cny && row.units < best.units)) best = row;
  }
  return best;
}

function buildVerdict(
  rows: readonly WriteIndexCostRow[],
  gates: typeof WRITE_INDEX_GATES,
  subsetTasks: number,
): WriteIndexVerdict {
  const cheapest = pickCheapest(rows);
  const fullFitsCeiling = cheapest.affordableFull;
  const pilotFitsCeiling = cheapest.pilotFits;
  const pilotRecommended = !fullFitsCeiling && pilotFitsCeiling;
  const ceilingMultiple = round2(cheapest.cny / gates.armCeilingCny);
  const inputFloorMultiple = round2(cheapest.inputFloorCny / gates.armCeilingCny);
  const costPerCeilingPpCny = round2(cheapest.cny / gates.ceilingPp);
  const reason =
    `cheapest full-population index is ${cheapest.granularity} at CNY ${cheapest.cny} (${ceilingMultiple}x the CNY ${gates.armCeilingCny} arm ceiling; input floor CNY ${cheapest.inputFloorCny} = ${inputFloorMultiple}x); ` +
    `the ${subsetTasks}-task pilot at that granularity costs CNY ${cheapest.subsetCny} and fits ${formatBool(pilotFitsCeiling)}; ` +
    `full fits ${formatBool(fullFitsCeiling)}; pilot recommended ${formatBool(pilotRecommended)}; no paid arm dispatched`;
  return {
    cheapestFull: cheapest.granularity,
    cheapestFullCny: cheapest.cny,
    cheapestInputFloorCny: cheapest.inputFloorCny,
    ceilingMultiple,
    inputFloorMultiple,
    costPerCeilingPpCny,
    fullFitsCeiling,
    pilotGranularity: cheapest.granularity,
    pilotCny: cheapest.subsetCny,
    pilotFitsCeiling,
    pilotRecommended,
    dispatchRecommended: false,
    reason,
  };
}

/** Build the record from a validated fixture and the fixture's own path and sha256. */
export function buildWriteIndexRecord(fixture: WriteIndexFixture, source: WriteIndexSource): WriteIndexRecord {
  const rows = fixture.rows.map((row) => costRow(row, fixture.dataset.tasks, fixture.subsetTasks));
  return {
    schema: LME_WRITE_INDEX_SCHEMA,
    metric: LME_WRITE_INDEX_METRIC,
    source,
    dataset: fixture.dataset,
    provenance: fixture.provenance,
    subsetTasks: fixture.subsetTasks,
    rows,
    gates: WRITE_INDEX_GATES,
    verdict: buildVerdict(rows, WRITE_INDEX_GATES, fixture.subsetTasks),
    limitations: WRITE_INDEX_LIMITATIONS,
    cost: { calls: 0, cny: 0 },
  };
}

/** Rebuild the record from the fixture and fail when the stored record has drifted. */
export function checkWriteIndexRecord(record: WriteIndexRecord, fixture: WriteIndexFixture, source: WriteIndexSource): void {
  if (record.schema !== LME_WRITE_INDEX_SCHEMA) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== source.sha256) throw new RangeError('source sha256 mismatch');
  if (JSON.stringify(record) !== JSON.stringify(buildWriteIndexRecord(fixture, source))) {
    throw new RangeError('record drifted from inputs');
  }
}

type ResidualRow = {
  readonly id?: unknown;
  readonly treatment?: { readonly taskClass?: unknown; readonly correct?: unknown };
};

/**
 * The targeted task ids the R502 residual ledger names as coverage misses: wrong answers whose
 * treatment task class is one the write-side index could reach.
 */
export function targetedCoverageIds(residual: unknown): readonly string[] {
  if (!isRecord(residual) || !Array.isArray(residual['rows'])) {
    throw new RangeError('residual fixture has no rows array');
  }
  const ids = new Set<string>();
  for (const entry of residual['rows'] as readonly unknown[]) {
    if (!isRecord(entry)) throw new RangeError('residual row must be an object');
    const row = entry as ResidualRow;
    const treatment = row.treatment;
    if (
      typeof row.id !== 'string' ||
      treatment === undefined ||
      typeof treatment.correct !== 'boolean' ||
      typeof treatment.taskClass !== 'string'
    ) {
      throw new RangeError('residual row is missing id, treatment.correct or treatment.taskClass');
    }
    if (!treatment.correct && (WRITE_INDEX_COVERAGE_CLASSES as readonly string[]).includes(treatment.taskClass)) {
      ids.add(row.id);
    }
  }
  return [...ids].sort();
}

/**
 * Count write units and characters for each granularity over the full fixture, plus the same
 * counts restricted to the targeted coverage-miss tasks of the residual fixture.
 */
export async function deriveWriteIndexFixture(
  fullFixture: unknown,
  residual: unknown,
  provenance: WriteIndexFixture['provenance'],
): Promise<WriteIndexFixture> {
  const tasks = longMemEvalTasks(fullFixture);
  const targeted = new Set(targetedCoverageIds(residual));
  const known = new Set(tasks.map((task) => task.id));
  const missing = [...targeted].filter((id) => !known.has(id));
  if (missing.length > 0) {
    throw new RangeError(`residual fixture names ${missing.length} tasks absent from the full fixture`);
  }
  const rows = WRITE_INDEX_GRANULARITIES.map((granularity) => {
    let units = 0;
    let chars = 0;
    let subsetUnits = 0;
    let subsetChars = 0;
    for (const task of tasks) {
      const inSubset = targeted.has(task.id);
      for (const item of laneChunkItems(task, granularity, true, WRITE_INDEX_WINDOW_CHARS)) {
        const length = item.statement.length;
        units += 1;
        chars += length;
        if (inSubset) {
          subsetUnits += 1;
          subsetChars += length;
        }
      }
    }
    return { granularity, units, chars, subsetUnits, subsetChars };
  });
  for (const row of rows) {
    if (row.subsetUnits === 0) {
      throw new RangeError(`no targeted task produced a ${row.granularity} write unit`);
    }
  }
  return {
    schema: LME_WRITE_INDEX_FIXTURE_SCHEMA,
    dataset: {
      name: 'LongMemEval-S (cleaned release, 500-task official split)',
      tasks: tasks.length,
      releaseSha256: provenance.releaseSha256,
    },
    provenance,
    subsetTasks: targeted.size,
    rows,
  };
}

/** The record's stdout reading: one header, one line per granularity, gates, verdict and cost. */
export function writeIndexLines(record: WriteIndexRecord): string[] {
  const rowLine = (row: WriteIndexCostRow): string =>
    `row ${row.granularity}: units ${row.units} (subset ${row.subsetUnits}), chars ${row.chars} (mean ${row.meanCharsPerUnit}), tokens ${row.promptTokens} in + ${row.outputTokens} out, CNY ${row.cny} (input floor ${row.inputFloorCny}, CNY/task ${row.cnyPerTask}), subset CNY ${row.subsetCny} (CNY/task ${row.subsetCnyPerTask}), full fits ${formatBool(row.affordableFull)}, pilot fits ${formatBool(row.pilotFits)}`;
  const { verdict } = record;
  return [
    `metric: ${record.metric}`,
    `population: ${record.dataset.tasks} tasks, ${record.subsetTasks} targeted coverage misses (R502), granularities ${WRITE_INDEX_GRANULARITIES.join('/')}`,
    ...record.rows.map(rowLine),
    `gates: arm ceiling CNY ${record.gates.armCeilingCny}, pilot ceiling CNY ${record.gates.pilotCeilingCny}, ceiling ${record.gates.ceilingPp} pp`,
    `verdict: cheapest ${verdict.cheapestFull} CNY ${verdict.cheapestFullCny} (${verdict.ceilingMultiple}x ceiling, CNY ${verdict.costPerCeilingPpCny}/pp), full fits ${formatBool(verdict.fullFitsCeiling)}, pilot ${verdict.pilotGranularity} CNY ${verdict.pilotCny} fits ${formatBool(verdict.pilotFitsCeiling)}, pilot recommended ${formatBool(verdict.pilotRecommended)}, dispatch ${formatBool(verdict.dispatchRecommended)} — ${verdict.reason}`,
    `cost: CNY ${record.cost.cny}, ${record.cost.calls} calls`,
  ];
}
