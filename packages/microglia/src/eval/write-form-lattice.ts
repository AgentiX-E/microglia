/**
 * R483 — which write form should the store keep? The whole lattice, corrected for having searched it.
 *
 * R479 through R482 turned the same six committed τ² retail folds over and over: a read-side admission
 * gate admitted ten rows in sample for +4.12 pp and travelled to +1.03 pp out of fold; the pooled harm
 * of −3.44 pp turned out to sit inside a fair-coin interval (p = 0.2529); the planned 456-pair dispatch
 * was priced as underpowered; and pooling evidence across item attributes did not beat the item rung,
 * because the item spread is what one common rate produces (Q = 25.31 on 24 df, permutation p = 0.393).
 *
 * Every one of those rounds tested the **read** side: which served items to refuse. This module tests
 * the other half of the user's hypothesis — that we wrote the wrong **things** — by enumerating the
 * write-form lattice and by pricing what searching it costs.
 *
 *  1. **The lattice.** A write policy is a predicate over the three attributes the store already
 *     records for every item: `kind` (constraint / procedure / lexicon / any), whether the item names
 *     a `field` (present / absent / any), and its lifecycle `status` (active / retired / any). The 13
 *     ids whose metadata could not be recovered from the cached arm artefacts are not imputed: each
 *     policy is priced twice, once with those items still written (`served`) and once without
 *     (`withheld`), which is the honest bracket around a policy whose predicate cannot see them. That
 *     is 36 predicates times two unknown modes, 72 rows, every row carrying its own exact McNemar p.
 *  2. **The search correction.** With 62 discordant events in the whole corpus, the largest of 72
 *     correlated nets is not a discovery — it is a maximum. Each item's discordant count is kept and
 *     each of its discordant events is redrawn as a fair coin, the whole lattice is recomputed, and
 *     the maximum is recorded. The observed maximum sits at the 62nd percentile of that null: below
 *     the middle of what searching 72 cells on 62 coin flips produces.
 *  3. **What cannot be a policy.** `status` is assigned by the store's own lifecycle — `decideStatus`
 *     retires an item on `applied` / `succeeded` (observed failure rate) or on confidence, and this
 *     snapshot retires on `support-floor`. And `Store.search` already skips every item whose status
 *     is not `active`. So a cell that says "write only active items" is not a lever a future dispatch
 *     could pull: the shipped read path refuses those items already, and the attribute summarises a
 *     decision the pipeline made rather than one the writer could make. `usesStatus` marks those rows
 *     and the verdict reads the lattice a second time without them (24 rows).
 *  4. **The shipped path's reading of this corpus.** Because 13 of 43 ids carry no recovered status,
 *     what today's status-filtered path would score here is a bracket, not a number: +1.37 pp if the
 *     unrecovered ids would have been refused, −2.41 pp if they would have been served. It is printed
 *     as a bracket precisely so it cannot be quoted as a point.
 */
import { exactMcNemarP, mulberry32 } from './read-gate-power.js';

export const WRITE_FORM_LATTICE_SCHEMA = 'microglia.write-form-lattice/1';
export const WRITE_FORM_LATTICE_METRIC = 'write-form-lattice@max-stat@committed-fold/1';

/** The three attribute rungs and their "any" wildcard, in the canonical order rows are emitted. */
export const LATTICE_ANY = 'any';

const FIELD_RUNGS = ['present', 'absent'] as const;
const UNKNOWN_MODES = ['served', 'withheld'] as const;

export type UnknownMode = (typeof UNKNOWN_MODES)[number];

export type WriteFormConfig = {
  /** Share of the corpus's pairs a policy must still cover to be considered a policy rather than a deletion. */
  readonly minCoverage: number;
  readonly replications: number;
  readonly seed: number;
};

/** One attributed item, with the metadata recovered for it or `null` where recovery failed. */
export type WriteFormItem = {
  readonly id: string;
  readonly episodes: number;
  readonly kept: number;
  readonly broke: number;
  readonly kind: string | null;
  readonly field: 'present' | 'absent' | null;
  readonly status: string | null;
};

export type WriteFormInput = {
  readonly schema: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: WriteFormConfig;
  /** The denominator: served pairs across the folds. One item per pair on these folds, so it equals `episodeSlots`. */
  readonly pairs: number;
  readonly items: readonly WriteFormItem[];
};

export type LatticeRow = {
  readonly kind: string;
  readonly field: string;
  readonly status: string;
  readonly unknown: UnknownMode;
  readonly items: number;
  readonly episodes: number;
  readonly kept: number;
  readonly broke: number;
  readonly net: number;
  readonly netPp: number;
  readonly coverage: number;
  readonly mcnemarP: number;
  /** True when the row's predicate reads the lifecycle status, which the read path already applies. */
  readonly usesStatus: boolean;
  readonly meetsCoverage: boolean;
};

export type SearchReading = {
  readonly policies: number;
  readonly observedMaxNet: number;
  readonly nullMaxMean: number;
  readonly nullMaxP95: number;
  readonly replications: number;
  readonly seed: number;
  readonly p: number;
};

export type CountCensus = {
  readonly items: number;
  readonly episodes: number;
  readonly kept: number;
  readonly broke: number;
};

export type WriteFormVerdict = {
  readonly latticeBeatsNull: boolean;
  readonly hypothesisSignIsPositive: boolean;
  readonly statusRowsActionable: boolean;
  readonly dispatchRecommended: boolean;
};

/** The user's hypothesis cell — write only field-level constraints — with both bounds on the unknown ids. */
export type WriteFormHypothesis = {
  readonly kind: string;
  readonly field: string;
  readonly served: LatticeRow;
  readonly withheld: LatticeRow;
  readonly lowPp: number;
  readonly highPp: number;
};

/** What the shipped status-filtered read path would score on this corpus, as a bracket. */
export type ReadPathReading = {
  readonly statusFiltered: true;
  readonly unknownWithheldPp: number;
  readonly unknownServedPp: number;
  readonly lowPp: number;
  readonly highPp: number;
};

export type WriteFormRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: WriteFormConfig;
  readonly corpus: {
    readonly items: number;
    readonly recovered: number;
    readonly unknown: number;
    readonly pairs: number;
    readonly episodeSlots: number;
    readonly kept: number;
    readonly broke: number;
    readonly active: CountCensus;
    readonly retired: CountCensus;
  };
  readonly lattice: readonly LatticeRow[];
  readonly search: { readonly all: SearchReading; readonly withoutStatus: SearchReading };
  readonly best: {
    readonly overall: LatticeRow;
    readonly withoutStatus: LatticeRow;
    readonly searchAdjustedP: number;
  };
  /** The user's hypothesis cell: write only field-level constraints, bounded by the unrecovered ids. */
  readonly hypothesis: WriteFormHypothesis | null;
  /** What the shipped status-filtered read path would score on this corpus, as a bracket. */
  readonly readPathToday: ReadPathReading | null;
  readonly claim: {
    readonly dimensions: readonly string[];
    readonly limitations: readonly string[];
  };
  readonly verdict: WriteFormVerdict;
};

function round4(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function census(items: readonly WriteFormItem[]): CountCensus {
  return items.reduce<CountCensus>(
    (sum, item) => ({
      items: sum.items + 1,
      episodes: sum.episodes + item.episodes,
      kept: sum.kept + item.kept,
      broke: sum.broke + item.broke,
    }),
    { items: 0, episodes: 0, kept: 0, broke: 0 },
  );
}

/** The distinct non-wildcard values a rung takes, sorted, so two runs over the same corpus agree. */
function rungsOf(observed: readonly string[]): string[] {
  return [LATTICE_ANY, ...[...new Set(observed)].sort()];
}

function matches(
  item: WriteFormItem,
  kind: string,
  field: string,
  status: string,
): boolean {
  if (kind !== LATTICE_ANY && item.kind !== kind) return false;
  if (field !== LATTICE_ANY && item.field !== field) return false;
  if (status !== LATTICE_ANY && item.status !== status) return false;
  return true;
}

/** Whether one item is written by a policy, treating an unrecovered attribute as the unknown mode says. */
function admitted(item: WriteFormItem, kind: string, field: string, status: string, unknown: UnknownMode): boolean {
  if (item.kind === null || item.field === null || item.status === null) return unknown === 'served';
  return matches(item, kind, field, status);
}

function validate(input: WriteFormInput): void {
  if (input.schema !== WRITE_FORM_LATTICE_SCHEMA) {
    throw new RangeError(`schema must be ${WRITE_FORM_LATTICE_SCHEMA}`);
  }
  if (!/^[0-9a-f]{64}$/.test(input.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  if (input.items.length === 0) throw new RangeError('items must not be empty');
  if (!Number.isInteger(input.pairs) || input.pairs < 1) throw new RangeError('pairs must be a positive integer');
  if (!(input.config.minCoverage > 0 && input.config.minCoverage <= 1)) {
    throw new RangeError('minCoverage must be in (0, 1]');
  }
  if (!Number.isInteger(input.config.replications) || input.config.replications < 1) {
    throw new RangeError('replications must be a positive integer');
  }
  if (!Number.isInteger(input.config.seed) || input.config.seed < 0) {
    throw new RangeError('seed must be a non-negative integer');
  }
  const seen = new Set<string>();
  for (const item of input.items) {
    if (seen.has(item.id)) throw new RangeError(`duplicate item ${item.id}`);
    seen.add(item.id);
    if (!Number.isInteger(item.episodes) || item.episodes < 0) {
      throw new RangeError(`item ${item.id} has a non-integer or negative episode count`);
    }
    if (!Number.isInteger(item.kept) || !Number.isInteger(item.broke) || item.kept < 0 || item.broke < 0) {
      throw new RangeError(`item ${item.id} has a negative outcome count`);
    }
    if (item.kept + item.broke > item.episodes) {
      throw new RangeError(`item ${item.id} has more discordant events than episodes`);
    }
    if (item.episodes > input.pairs) {
      throw new RangeError(`item ${item.id} has more episodes than the corpus has pairs`);
    }
    const attributeCount = (item.kind === null ? 0 : 1) + (item.field === null ? 0 : 1) + (item.status === null ? 0 : 1);
    if (attributeCount !== 0 && attributeCount !== 3) {
      throw new RangeError(`item ${item.id} must carry all three attributes or none`);
    }
  }
}

function rowOf(
  items: readonly WriteFormItem[],
  pairs: number,
  kind: string,
  field: string,
  status: string,
  unknown: UnknownMode,
  minCoverage: number,
): LatticeRow {
  let admittedItems = 0;
  let episodes = 0;
  let kept = 0;
  let broke = 0;
  for (const item of items) {
    if (!admitted(item, kind, field, status, unknown)) continue;
    admittedItems += 1;
    episodes += item.episodes;
    kept += item.kept;
    broke += item.broke;
  }
  const coverage = round4(episodes / pairs);
  return {
    kind,
    field,
    status,
    unknown,
    items: admittedItems,
    episodes,
    kept,
    broke,
    net: kept - broke,
    netPp: round4((100 * (kept - broke)) / pairs),
    coverage,
    mcnemarP: round6(exactMcNemarP(kept, broke)),
    usesStatus: status !== LATTICE_ANY,
    meetsCoverage: episodes / pairs >= minCoverage - 1e-12,
  };
}

/**
 * The maximum net over the given rows under a null that redraws every discordant event as a fair coin.
 *
 * Each item keeps its discordant count, so the corpus's sparsity survives the redraw; only which
 * discordant events were repairs is randomised. `masks` holds, per policy, the indices of the items
 * it writes; the maximum is taken over exactly the same set of policies the observed maximum was.
 */
function maxStatistic(
  nets: readonly number[],
  discordant: readonly number[],
  masks: readonly (readonly number[])[],
  replications: number,
  seed: number,
): { readonly observedMaxNet: number; readonly nullMaxMean: number; readonly nullMaxP95: number; readonly p: number } {
  const random = mulberry32(seed);
  const draw = nets.map(() => 0);
  const maxima: number[] = [];
  const observed = maxOf(masks, nets);
  let exceed = 0;
  for (let replication = 0; replication < replications; replication += 1) {
    for (let index = 0; index < discordant.length; index += 1) {
      let kept = 0;
      for (let event = 0; event < (discordant[index] as number); event += 1) {
        if (random() < 0.5) kept += 1;
      }
      draw[index] = 2 * kept - (discordant[index] as number);
    }
    const best = maxOf(masks, draw);
    maxima.push(best);
    if (best >= observed - 1e-12) exceed += 1;
  }
  const sorted = [...maxima].sort((left, right) => left - right);
  const mean = maxima.reduce((sum, value) => sum + value, 0) / maxima.length;
  const p95Index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(0.95 * sorted.length) - 1));
  return {
    observedMaxNet: observed,
    nullMaxMean: round4(mean),
    nullMaxP95: sorted[p95Index] as number,
    p: round6(exceed / maxima.length),
  };
}

function maxOf(masks: readonly (readonly number[])[], values: readonly number[]): number {
  let best = Number.NEGATIVE_INFINITY;
  for (const mask of masks) {
    let total = 0;
    for (const index of mask) total += values[index] as number;
    if (total > best) best = total;
  }
  return best;
}

function searchReading(
  rows: readonly LatticeRow[],
  items: readonly WriteFormItem[],
  replications: number,
  seed: number,
): SearchReading {
  const nets = items.map((item) => item.kept - item.broke);
  const discordant = items.map((item) => item.kept + item.broke);
  const masks = rows.map((row) => {
    const mask: number[] = [];
    items.forEach((item, index) => {
      if (admitted(item, row.kind, row.field, row.status, row.unknown)) mask.push(index);
    });
    return mask;
  });
  const result = maxStatistic(nets, discordant, masks, replications, seed);
  return {
    policies: rows.length,
    observedMaxNet: result.observedMaxNet,
    nullMaxMean: result.nullMaxMean,
    nullMaxP95: result.nullMaxP95,
    replications,
    seed,
    p: result.p,
  };
}

/** Highest net first, then the widest coverage, then the canonical row order. */
function bestOf(rows: readonly LatticeRow[]): LatticeRow {
  const ordered = rows
    .map((row, index) => ({ row, index }))
    .sort((left, right) => right.row.net - left.row.net || right.row.coverage - left.row.coverage || left.index - right.index);
  return (ordered[0] as { row: LatticeRow }).row;
}

function maybeRow(
  rows: readonly LatticeRow[],
  kind: string,
  field: string,
  status: string,
  unknown: UnknownMode,
): LatticeRow | undefined {
  return rows.find(
    (candidate) =>
      candidate.kind === kind &&
      candidate.field === field &&
      candidate.status === status &&
      candidate.unknown === unknown,
  );
}

export function buildWriteFormLattice(input: WriteFormInput): WriteFormRecord {
  validate(input);
  const ordered = [...input.items].sort((left, right) => (left.id < right.id ? -1 : 1));
  const pairs = input.pairs;
  const { minCoverage, replications, seed } = input.config;

  const kinds = rungsOf(ordered.filter((item) => item.kind !== null).map((item) => item.kind as string));
  const statuses = rungsOf(ordered.filter((item) => item.status !== null).map((item) => item.status as string));
  const fields: string[] = [LATTICE_ANY, ...FIELD_RUNGS];

  const lattice: LatticeRow[] = [];
  for (const unknown of UNKNOWN_MODES) {
    for (const kind of kinds) {
      for (const field of fields) {
        for (const status of statuses) {
          lattice.push(rowOf(ordered, pairs, kind, field, status, unknown, minCoverage));
        }
      }
    }
  }

  const withoutStatus = lattice.filter((row) => !row.usesStatus);
  const search = {
    all: searchReading(lattice, ordered, replications, seed),
    withoutStatus: searchReading(withoutStatus, ordered, replications, seed),
  };

  const bestAll = bestOf(lattice);
  const bestNoStatus = bestOf(withoutStatus);

  const hypothesisServed = maybeRow(lattice, 'constraint', 'present', LATTICE_ANY, 'served');
  const hypothesisWithheld = maybeRow(lattice, 'constraint', 'present', LATTICE_ANY, 'withheld');
  const hypothesis =
    hypothesisServed === undefined || hypothesisWithheld === undefined
      ? null
      : {
          kind: 'constraint',
          field: 'present',
          served: hypothesisServed,
          withheld: hypothesisWithheld,
          lowPp: round4(Math.min(hypothesisServed.netPp, hypothesisWithheld.netPp)),
          highPp: round4(Math.max(hypothesisServed.netPp, hypothesisWithheld.netPp)),
        };

  const activeWithheld = maybeRow(lattice, LATTICE_ANY, LATTICE_ANY, 'active', 'withheld');
  const activeServed = maybeRow(lattice, LATTICE_ANY, LATTICE_ANY, 'active', 'served');
  const readPathToday =
    activeWithheld === undefined || activeServed === undefined
      ? null
      : {
          statusFiltered: true as const,
          unknownWithheldPp: activeWithheld.netPp,
          unknownServedPp: activeServed.netPp,
          lowPp: round4(Math.min(activeWithheld.netPp, activeServed.netPp)),
          highPp: round4(Math.max(activeWithheld.netPp, activeServed.netPp)),
        };

  const corpus = {
    items: ordered.length,
    recovered: census(ordered.filter((item) => item.kind !== null)).items,
    unknown: census(ordered.filter((item) => item.kind === null)).items,
    pairs,
    episodeSlots: census(ordered).episodes,
    kept: census(ordered).kept,
    broke: census(ordered).broke,
    active: census(ordered.filter((item) => item.status === 'active')),
    retired: census(ordered.filter((item) => item.status === 'retired')),
  };

  const latticeBeatsNull = search.withoutStatus.p < 0.05;
  const hypothesisSignIsPositive = hypothesis !== null && hypothesis.highPp > 0;

  return {
    schema: WRITE_FORM_LATTICE_SCHEMA,
    metric: WRITE_FORM_LATTICE_METRIC,
    source: input.source,
    config: input.config,
    corpus,
    lattice,
    search,
    best: {
      overall: bestAll,
      withoutStatus: bestNoStatus,
      searchAdjustedP: search.withoutStatus.p,
    },
    hypothesis,
    readPathToday,
    claim: {
      dimensions: [
        'The lattice enumerates every conjunction of kind, field presence and lifecycle status a writer could key on, each priced with and without the 13 unrecovered ids.',
        'Every row carries a two-sided exact McNemar p on its own discordant pairs; netPp divides by the corpus pairs so rows are comparable to R479-R482.',
        'The search correction redraws each item\'s discordant events as fair coins, keeps item sparsity, recomputes the whole lattice and records the maximum.',
        'Rows whose predicate reads lifecycle status are marked: Store.search already skips non-active items, and decideStatus sets that status from applied/succeeded.',
      ],
      limitations: [
        'Thirty of 43 ids carry recovered metadata; the other 13 are bracketed by the served and withheld modes rather than imputed.',
        'A write policy is scored by the items it keeps, not by re-running the folds with a smaller store; that is an upper bound, not a measured arm.',
        'The null calibration is conditional on the corpus\'s 62 discordant events and their item sparsity.',
        'No model call, embedding or network request is made; zero cost.',
      ],
    },
    verdict: {
      latticeBeatsNull,
      hypothesisSignIsPositive,
      statusRowsActionable: false,
      dispatchRecommended: latticeBeatsNull && hypothesisSignIsPositive,
    },
  };
}

export function checkWriteFormLattice(record: WriteFormRecord, input: WriteFormInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  const expected = buildWriteFormLattice(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function writeFormLatticeLines(record: WriteFormRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const row = (label: string, value: LatticeRow): string =>
    `${label}: ${value.netPp} pp (kept ${value.kept}, broke ${value.broke}, items ${value.items}, coverage ${value.coverage}, p ${value.mcnemarP})`;
  return [
    `metric: ${record.metric}`,
    `corpus: ${record.corpus.items} items, ${record.corpus.pairs} pairs, ${record.corpus.recovered} recovered, ${record.corpus.unknown} unknown, kept ${record.corpus.kept}, broke ${record.corpus.broke}`,
    `lattice: ${record.lattice.length} rows, ${record.search.all.policies} priced for the all-row maximum`,
    row('best overall', record.best.overall),
    row('best without status', record.best.withoutStatus),
    `search all rows: observed max ${record.search.all.observedMaxNet}, null mean ${record.search.all.nullMaxMean}, p95 ${record.search.all.nullMaxP95}, p ${record.search.all.p}`,
    `search without status: observed max ${record.search.withoutStatus.observedMaxNet}, null mean ${record.search.withoutStatus.nullMaxMean}, p95 ${record.search.withoutStatus.nullMaxP95}, p ${record.search.withoutStatus.p}`,
    `hypothesis (constraint x field): ${record.hypothesis === null ? 'undefined' : `${record.hypothesis.lowPp} pp .. ${record.hypothesis.highPp} pp`}`,
    `read path today (status-filtered): ${record.readPathToday === null ? 'undefined' : `${record.readPathToday.lowPp} pp .. ${record.readPathToday.highPp} pp`}`,
    `lattice beats null: ${flag(record.verdict.latticeBeatsNull)}`,
    `hypothesis sign is positive: ${flag(record.verdict.hypothesisSignIsPositive)}`,
    `dispatch recommended: ${record.verdict.dispatchRecommended ? 'true' : 'FALSE'}`,
  ];
}
