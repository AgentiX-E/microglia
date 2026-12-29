/**
 * R482 — can the read-side gate be rescued by pooling evidence across item features instead of ids?
 *
 * R480 replayed the read-side admission rule over the six committed τ² retail folds and got +4.12 pp
 * in sample, +1.03 pp leave-one-fold-out, over 43 item ids of which 32 appear in a single fold. R481
 * showed the −3.44 pp pooled harm is inside a fair-coin interval (p = 0.2529) and that the planned
 * 456-pair dispatch is underpowered for the effect the folds estimate, so the money was held. Both
 * rounds named the same constraint: evidence density per item.
 *
 * This module answers what pooling can do about it, at zero model calls, in two readings.
 *
 *  1. **The coarsening ladder.** Replace the item id with progressively coarser group keys — id, kind,
 *     kind × field, kind × field × status, one global group — and replay the same gate on each rung,
 *     in sample and leave-one-fold-out. Each rung reports how many held-out rows have any evidence in
 *     the other five folds (coverage), how many it admits, and the net it scores. If pooling were the
 *     fix, a coarser rung would admit more rows at a gain above the item rung's. On these folds the
 *     item rung is the only rung with a positive out-of-fold net, and the coarse rungs refuse
 *     everything because their pooled evidence is the corpus effect — which is negative.
 *  2. **The heterogeneity test.** A gate can only travel if item-level repair rates really differ.
 *     Under the homogeneous model every discordant pair is a coin with the pooled rate
 *     p = kept / (kept + broke), and Cochran's Q on the 43 items has a known permutation distribution:
 *     shuffle which of the discordant events were repairs, keep each item's discordant count, and
 *     recompute Q. Q = 25.31 on 24 degrees of freedom, permutation p = 0.398 — the item spread is
 *     what one common rate produces by chance. A DerSimonian-Laird τ² of 0.02 follows.
 *
 * Together they say the gap is not (only) how thin each item's evidence is: the evidence does not
 * contain detectable item-level heterogeneity for a gate to find. `verdict` keeps all five booleans
 * arithmetic rather than advisory, and `dispatchRecommended` is false unless heterogeneity is
 * detected and the best rung is significant.
 */
import type { ReplayConfig, ReplayFold, ReplayItem } from './read-gate-replay.js';
import { exactMcNemarP } from './read-gate-power.js';

export const READ_GATE_POOL_SCHEMA = 'microglia.read-gate-pool/1';
export const READ_GATE_POOL_METRIC = 'read-gate-pool@coarsening-ladder@committed-fold/1';

export const POOL_LEVELS = ['item', 'kind', 'kind+field', 'kind+field+status', 'global'] as const;

export type PoolLevel = (typeof POOL_LEVELS)[number];

/** The recovered metadata for one served item. Fields are strings so an absent attribute is `unknown`. */
export type ItemFeature = {
  readonly id: string;
  readonly kind: string;
  readonly field: string;
  readonly status: string;
};

export type PoolArm = {
  readonly rows: number;
  readonly coveredRows: number;
  readonly admitted: number;
  readonly kept: number;
  readonly broke: number;
  readonly netPp: number;
  readonly mcnemarP: number;
};

export type LevelReading = {
  readonly level: PoolLevel;
  readonly groups: number;
  readonly insample: PoolArm;
  readonly lofo: PoolArm;
};

export type HeterogeneityReading = {
  readonly items: number;
  readonly tested: number;
  readonly discordant: number;
  readonly kept: number;
  readonly share: number;
  readonly q: number;
  readonly df: number;
  readonly tau2: number;
  readonly permutationP: number;
  readonly replications: number;
  readonly seed: number;
};

export type PoolVerdict = {
  readonly featurePoolingBeatsItemLofo: boolean;
  readonly bestLevelTurnsPositive: boolean;
  readonly bestLevelSignificant: boolean;
  readonly heterogeneityDetected: boolean;
  readonly dispatchRecommended: boolean;
};

export type ReadGatePoolInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly gate: ReplayConfig;
  readonly folds: readonly ReplayFold[];
  readonly features: readonly ItemFeature[];
  readonly permutation: { readonly replications: number; readonly seed: number };
};

export type ReadGatePoolRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly gate: ReplayConfig;
  readonly corpus: {
    readonly folds: number;
    readonly rows: number;
    readonly items: number;
    readonly paired: number;
    readonly kept: number;
    readonly broke: number;
    readonly discordant: number;
    readonly itemsWithFeatures: number;
    readonly episodesWithFeatures: number;
    readonly featureShareOfItems: number;
    readonly featureShareOfEpisodes: number;
  };
  readonly levels: readonly LevelReading[];
  readonly heterogeneity: HeterogeneityReading;
  readonly verdict: PoolVerdict;
  readonly dimensions: readonly {
    readonly name: string;
    readonly status: 'comparable' | 'not-comparable';
    readonly reason: string;
  }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

const UNKNOWN = 'unknown';

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/** The group key a row is filed under at one rung of the ladder; an item with no feature row is `unknown`. */
export function groupKeyOf(
  level: PoolLevel,
  id: string,
  features: ReadonlyMap<string, ItemFeature>,
): string {
  if (level === 'item') return id;
  if (level === 'global') return 'all';
  const feature = features.get(id);
  if (feature === undefined) return UNKNOWN;
  if (level === 'kind') return feature.kind;
  if (level === 'kind+field') return `${feature.kind}|${feature.field}`;
  return `${feature.kind}|${feature.field}|${feature.status}`;
}

type Counts = { episodes: number; kept: number; broke: number };

function admits(counts: Counts, gate: ReplayConfig): boolean {
  if (counts.episodes < gate.minEpisodes) return false;
  const effect = (counts.kept - counts.broke) / counts.episodes;
  const harm = counts.broke / counts.episodes;
  return effect > gate.minTreatmentEffect && harm <= gate.harmTolerance;
}

/**
 * Cochran's Q for one rate across items, with each item's discordant count fixed.
 *
 * Q = Σ (k_i − d_i p)² / (d_i p (1 − p)) over items with d_i > 0, where p = K / D is the pooled repair
 * share. Items with no discordant event contribute nothing and are reported as `tested` only when
 * d_i > 0, because a 0/0 rate has no variance to compare.
 */
export function cochranQ(
  rows: readonly { readonly id: string; readonly discordant: number; readonly kept: number }[],
  share: number,
): { readonly q: number; readonly tested: number } {
  let q = 0;
  let tested = 0;
  for (const row of rows) {
    if (row.discordant === 0) continue;
    tested += 1;
    const expected = row.discordant * share;
    const variance = row.discordant * share * (1 - share);
    if (variance <= 0) continue;
    q += (row.kept - expected) ** 2 / variance;
  }
  return { q, tested };
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates shuffle over `values`, in place, using the seeded generator. */
function shuffle(values: number[], rng: () => number): void {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1));
    const held = values[index] as number;
    values[index] = values[swap] as number;
    values[swap] = held;
  }
}

/** DerSimonian–Laird between-item variance on the Q above: max(0, (Q − df) / (D − Σd²/D)). */
export function dlTau2(q: number, df: number, discordants: readonly number[]): number | null {
  const total = discordants.reduce((sum, value) => sum + value, 0);
  if (total === 0) return null;
  const denominator = total - discordants.reduce((sum, value) => sum + value * value, 0) / total;
  if (denominator <= 0) return null;
  return Math.max(0, (q - df) / denominator);
}

type ArmTotals = {
  readonly rows: number;
  readonly coveredRows: number;
  readonly admitted: number;
  readonly kept: number;
  readonly broke: number;
};

function armOf(paired: number, totals: ArmTotals): PoolArm {
  return {
    rows: totals.rows,
    coveredRows: totals.coveredRows,
    admitted: totals.admitted,
    kept: totals.kept,
    broke: totals.broke,
    netPp: round4((100 * (totals.kept - totals.broke)) / paired),
    mcnemarP: round6(exactMcNemarP(totals.kept, totals.broke)),
  };
}

function levelReading(
  level: PoolLevel,
  folds: readonly ReplayFold[],
  features: ReadonlyMap<string, ItemFeature>,
  gate: ReplayConfig,
  paired: number,
): LevelReading {
  const keys = new Map<string, string>();
  for (const fold of folds) {
    for (const item of fold.items) keys.set(item.id, groupKeyOf(level, item.id, features));
  }

  const pooled = new Map<string, Counts>();
  for (const fold of folds) {
    for (const item of fold.items) {
      const key = keys.get(item.id) as string;
      const current = pooled.get(key) ?? { episodes: 0, kept: 0, broke: 0 };
      current.episodes += item.episodes;
      current.kept += item.kept;
      current.broke += item.broke;
      pooled.set(key, current);
    }
  }

  let inRows = 0;
  let inCovered = 0;
  let inAdmitted = 0;
  let inKept = 0;
  let inBroke = 0;
  for (const fold of folds) {
    for (const item of fold.items) {
      inRows += 1;
      const counts = pooled.get(keys.get(item.id) as string) as Counts;
      if (counts.episodes > 0) inCovered += 1;
      if (admits(counts, gate)) {
        inAdmitted += 1;
        inKept += item.kept;
        inBroke += item.broke;
      }
    }
  }

  let loRows = 0;
  let loCovered = 0;
  let loAdmitted = 0;
  let loKept = 0;
  let loBroke = 0;
  for (let held = 0; held < folds.length; held += 1) {
    const evidence = new Map<string, Counts>();
    for (let index = 0; index < folds.length; index += 1) {
      if (index === held) continue;
      for (const item of (folds[index] as ReplayFold).items) {
        const key = keys.get(item.id) as string;
        const current = evidence.get(key) ?? { episodes: 0, kept: 0, broke: 0 };
        current.episodes += item.episodes;
        current.kept += item.kept;
        current.broke += item.broke;
        evidence.set(key, current);
      }
    }
    for (const item of (folds[held] as ReplayFold).items) {
      loRows += 1;
      const counts = evidence.get(keys.get(item.id) as string);
      if (counts === undefined) continue;
      loCovered += 1;
      if (admits(counts, gate)) {
        loAdmitted += 1;
        loKept += item.kept;
        loBroke += item.broke;
      }
    }
  }

  return {
    level,
    groups: new Set(pooled.keys()).size,
    insample: armOf(paired, {
      rows: inRows,
      coveredRows: inCovered,
      admitted: inAdmitted,
      kept: inKept,
      broke: inBroke,
    }),
    lofo: armOf(paired, {
      rows: loRows,
      coveredRows: loCovered,
      admitted: loAdmitted,
      kept: loKept,
      broke: loBroke,
    }),
  };
}

type ItemTotal = { readonly id: string; readonly episodes: number; readonly kept: number; readonly broke: number };

function itemTotalsOf(folds: readonly ReplayFold[]): readonly ItemTotal[] {
  const totals = new Map<string, { episodes: number; kept: number; broke: number }>();
  for (const fold of folds) {
    for (const item of fold.items) {
      const current = totals.get(item.id) ?? { episodes: 0, kept: 0, broke: 0 };
      current.episodes += item.episodes;
      current.kept += item.kept;
      current.broke += item.broke;
      totals.set(item.id, current);
    }
  }
  return [...totals.entries()]
    .map(([id, value]) => ({ id, ...value }))
    .sort((left, right) => (left.id < right.id ? -1 : 1));
}

function heterogeneityOf(
  folds: readonly ReplayFold[],
  replications: number,
  seed: number,
): HeterogeneityReading {
  const totals = itemTotalsOf(folds);
  const discordant = totals.reduce((sum, item) => sum + item.kept + item.broke, 0);
  const kept = totals.reduce((sum, item) => sum + item.kept, 0);
  const share = discordant === 0 ? 0 : kept / discordant;
  const rows = totals.map((item) => ({ id: item.id, discordant: item.kept + item.broke, kept: item.kept }));
  const observed = cochranQ(rows, share);
  const df = Math.max(0, observed.tested - 1);

  const rng = mulberry32(seed);
  const events = rows.map((row) => row.discordant);
  let exceed = 0;
  for (let replication = 0; replication < replications; replication += 1) {
    const bits: number[] = [];
    for (let index = 0; index < discordant; index += 1) bits.push(index < kept ? 1 : 0);
    shuffle(bits, rng);
    const drawn: { id: string; discordant: number; kept: number }[] = [];
    let cursor = 0;
    for (let index = 0; index < rows.length; index += 1) {
      const size = events[index] as number;
      let sum = 0;
      for (let step = 0; step < size; step += 1) sum += bits[cursor + step] as number;
      cursor += size;
      drawn.push({ id: (rows[index] as { id: string }).id, discordant: size, kept: sum });
    }
    if (cochranQ(drawn, share).q >= observed.q - 1e-9) exceed += 1;
  }

  const tau2 = dlTau2(
    observed.q,
    df,
    rows.map((row) => row.discordant),
  );
  return {
    items: totals.length,
    tested: observed.tested,
    discordant,
    kept,
    share: round6(share),
    q: round4(observed.q),
    df,
    tau2: tau2 === null ? 0 : round4(tau2),
    permutationP: round4(exceed / replications),
    replications,
    seed,
  };
}

function validateInput(input: ReadGatePoolInput): void {
  if (input.schema !== READ_GATE_POOL_SCHEMA) throw new RangeError(`schema must be ${READ_GATE_POOL_SCHEMA}`);
  if (!/^[0-9a-f]{64}$/.test(input.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  if (input.folds.length === 0) throw new RangeError('folds must not be empty');
  const seenFolds = new Set<string>();
  for (const fold of input.folds) {
    if (seenFolds.has(fold.id)) throw new RangeError(`duplicate fold id ${fold.id}`);
    seenFolds.add(fold.id);
    if (fold.paired <= 0) throw new RangeError(`fold ${fold.id} has no paired trials`);
    if (fold.items.length === 0) throw new RangeError(`fold ${fold.id} has no attributed rows`);
    const seenItems = new Set<string>();
    for (const item of fold.items as readonly ReplayItem[]) {
      if (seenItems.has(item.id)) throw new RangeError(`fold ${fold.id} repeats item ${item.id}`);
      seenItems.add(item.id);
      if (item.episodes <= 0) throw new RangeError(`item ${item.id} in ${fold.id} has no episodes`);
      if (item.kept < 0 || item.broke < 0) throw new RangeError(`item ${item.id} in ${fold.id} has a negative count`);
      if (item.kept + item.broke > item.episodes) {
        throw new RangeError(`item ${item.id} in ${fold.id} claims more outcomes than episodes`);
      }
    }
  }
  if (!Number.isInteger(input.gate.minEpisodes) || input.gate.minEpisodes < 1) {
    throw new RangeError('gate.minEpisodes must be a positive integer');
  }
  if (input.gate.harmTolerance < 0 || input.gate.harmTolerance > 1) {
    throw new RangeError('gate.harmTolerance must be within [0, 1]');
  }
  const seenFeatures = new Set<string>();
  for (const feature of input.features) {
    if (seenFeatures.has(feature.id)) throw new RangeError(`duplicate feature row for ${feature.id}`);
    seenFeatures.add(feature.id);
    for (const value of [feature.kind, feature.field, feature.status]) {
      if (typeof value !== 'string' || value.length === 0) {
        throw new RangeError(`feature row ${feature.id} has an empty attribute`);
      }
    }
  }
  if (!Number.isInteger(input.permutation.replications) || input.permutation.replications < 2) {
    throw new RangeError('permutation.replications must be an integer of at least 2');
  }
  if (!Number.isInteger(input.permutation.seed) || input.permutation.seed < 0) {
    throw new RangeError('permutation.seed must be a non-negative integer');
  }
}

export function buildReadGatePool(input: ReadGatePoolInput): ReadGatePoolRecord {
  validateInput(input);
  const features = new Map<string, ItemFeature>();
  for (const feature of input.features) features.set(feature.id, feature);

  const paired = input.folds.reduce((sum, fold) => sum + fold.paired, 0);
  const rows = input.folds.reduce((sum, fold) => sum + fold.items.length, 0);
  const totals = itemTotalsOf(input.folds);
  const kept = totals.reduce((sum, item) => sum + item.kept, 0);
  const broke = totals.reduce((sum, item) => sum + item.broke, 0);
  const withFeatures = totals.filter((item) => features.has(item.id));
  const episodesWithFeatures = withFeatures.reduce((sum, item) => sum + item.episodes, 0);
  const episodes = totals.reduce((sum, item) => sum + item.episodes, 0);

  const levels = POOL_LEVELS.map((level) => levelReading(level, input.folds, features, input.gate, paired));
  const heterogeneity = heterogeneityOf(input.folds, input.permutation.replications, input.permutation.seed);

  const itemLevel = levels.find((reading) => reading.level === 'item') as LevelReading;
  const pooledLevels = levels.filter((reading) => reading.level !== 'item');
  const bestPooled = pooledLevels.reduce((best, reading) =>
    reading.lofo.netPp > best.lofo.netPp ? reading : best,
  );
  const bestLevel = levels.reduce((best, reading) => (reading.lofo.netPp > best.lofo.netPp ? reading : best));

  const featurePoolingBeatsItemLofo = bestPooled.lofo.netPp > itemLevel.lofo.netPp;
  const bestLevelTurnsPositive = bestLevel.lofo.netPp > 0;
  const bestLevelSignificant = bestLevel.lofo.mcnemarP < 0.05;
  const heterogeneityDetected = heterogeneity.permutationP < 0.05;
  const dispatchRecommended = heterogeneityDetected && bestLevelTurnsPositive && bestLevelSignificant;

  return {
    schema: READ_GATE_POOL_SCHEMA,
    metric: input.metric ?? READ_GATE_POOL_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    gate: input.gate,
    corpus: {
      folds: input.folds.length,
      rows,
      items: totals.length,
      paired,
      kept,
      broke,
      discordant: kept + broke,
      itemsWithFeatures: withFeatures.length,
      episodesWithFeatures,
      featureShareOfItems: round4(withFeatures.length / totals.length),
      featureShareOfEpisodes: round4(episodesWithFeatures / episodes),
    },
    levels,
    heterogeneity,
    verdict: {
      featurePoolingBeatsItemLofo,
      bestLevelTurnsPositive,
      bestLevelSignificant,
      heterogeneityDetected,
      dispatchRecommended,
    },
    dimensions: [
      {
        name: 'the coarsening ladder on the six committed folds',
        status: 'comparable',
        reason: 'Every rung reads the same 291 paired episodes; only the group key the gate sees changes.',
      },
      {
        name: 'items whose recovered features cover the pair',
        status: 'comparable',
        reason:
          'Features were recovered for 30 of 43 ids (138 of 291 paired episodes); rows without a feature row are filed under unknown at every rung above item.',
      },
      {
        name: 'a paid retail 114x4 three-arm run',
        status: 'not-comparable',
        reason: 'Nothing here ran the live lane; the verdict is a reading of committed bytes, not a new dispatch.',
      },
    ],
    notes: [
      'A net effect is (kept - broke) / pairs; refusing a row contributes 0, so refusing every row scores 0.00 pp and the baseline scores -3.44 pp.',
      'R480\'s in-sample arm was row-level (each row decided on its own counts); at the item rung here the evidence is the item pooled across folds, which is the same rule every other rung uses.',
      'The permutation test shuffles which discordant events were repairs, keeps each item\'s discordant count, and recomputes Cochran\'s Q with a fixed seed, so sparsity is preserved.',
      'tau2 is DerSimonian-Laird on the same Q; a zero means the item spread is what one common rate produces.',
    ],
    limitations: [
      'Features were recovered from cached arm artefacts and cover 30 of 43 ids; the 12 uncovered ids belong to folds whose arm artefact was not retained, and they are pooled as unknown rather than imputed.',
      'The ladder is a within-corpus replay on one model and one task suite; it says what these folds support, not what a larger store would.',
      'A non-significant heterogeneity test bounds what 62 discordant events across 43 items could show; it is not proof that every item has the same true effect.',
      'No model call, embedding or network request is made.',
    ],
  };
}

export function checkReadGatePool(record: ReadGatePoolRecord, input: ReadGatePoolInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  const expected = buildReadGatePool(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function readGatePoolLines(record: ReadGatePoolRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'FALSE');
  const rung = (reading: LevelReading): string =>
    `${reading.level.padEnd(20)} groups ${String(reading.groups).padStart(3)} | insample admitted ${String(reading.insample.admitted).padStart(3)} net ${reading.insample.netPp} pp | lofo covered ${String(reading.lofo.coveredRows).padStart(3)} admitted ${String(reading.lofo.admitted).padStart(3)} net ${reading.lofo.netPp} pp (p ${reading.lofo.mcnemarP})`;
  return [
    `metric: ${record.metric}`,
    `corpus: ${record.corpus.folds} folds, ${record.corpus.rows} rows, ${record.corpus.items} items, ${record.corpus.paired} pairs, ${record.corpus.discordant} discordant`,
    `features: ${record.corpus.itemsWithFeatures} of ${record.corpus.items} items, ${record.corpus.episodesWithFeatures} of ${record.corpus.paired} paired episodes`,
    ...record.levels.map(rung),
    `heterogeneity: q ${record.heterogeneity.q} on ${record.heterogeneity.df} df, permutation p ${record.heterogeneity.permutationP}, tau2 ${record.heterogeneity.tau2}`,
    `feature pooling beats item lofo: ${flag(record.verdict.featurePoolingBeatsItemLofo)}`,
    `best level turns positive: ${flag(record.verdict.bestLevelTurnsPositive)}`,
    `best level significant: ${flag(record.verdict.bestLevelSignificant)}`,
    `heterogeneity detected: ${flag(record.verdict.heterogeneityDetected)}`,
    `dispatch recommended: ${flag(record.verdict.dispatchRecommended)}`,
  ];
}
