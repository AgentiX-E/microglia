/**
 * R480 — the read-side admission rule replayed over the six committed τ² retail folds.
 *
 * R479 reduced the December 2026 negative-effect literature to one decision per candidate record:
 * admit it iff its counterfactual treatment effect clears `minTreatmentEffect` and its harm rate
 * stays inside `harmTolerance`. That module was arithmetic over a teaching fixture. This one
 * answers the question the fixture could not: on the folds this repository already committed,
 * where memory's pooled marginal effect is −3.44 pp over 291 served packs (26 repairs, 36
 * breaks), does the same rule turn the sign around, and does it travel?
 *
 * Two replays, one rule, one denominator:
 *
 *  - `insample` decides each row from the row's own evidence and scores the same rows. It is the
 *    optimistic bound, and it is not a claim about new tasks.
 *  - `lofo` (leave-one-fold-out) decides a row from the *other* five folds' evidence for the same
 *    item id and scores the held-out fold. An item with no evidence elsewhere is refused, which
 *    is the conservative reading: refusing a record leaves the pair to the control arm.
 *
 * Every number is a sum over `attribution.items[]` of the committed folds: for one served pair
 * the contribution of an item is `kept - broke` (a repair is +1, a break is −1, inert is 0), so
 * `treatmentEffect = (kept - broke) / episodes` and `harmRate = broke / episodes` are exactly the
 * two quantities R479 defined, computed without splitting inert pairs. No model, embedding or
 * network call is made, and the fold records are hashed so a replay cannot silently read a
 * changed fold.
 */
import { createHash } from 'node:crypto';

export const READ_GATE_REPLAY_SCHEMA = 'microglia.read-gate-replay/1';
export const READ_GATE_REPLAY_METRIC = 'read-gate-replay@leave-one-fold-out@committed-fold/1';

export type ReplayItem = {
  readonly id: string;
  readonly episodes: number;
  readonly kept: number;
  readonly broke: number;
};

export type ReplayFold = {
  readonly id: string;
  readonly record: string;
  readonly recordSha256: string;
  readonly paired: number;
  readonly renders: number;
  readonly repairs: number;
  readonly breaks: number;
  readonly deltaPp: number;
  readonly items: readonly ReplayItem[];
};

export type ReplayConfig = {
  readonly minTreatmentEffect: number;
  readonly harmTolerance: number;
  readonly minEpisodes: number;
};

export type ReplayGrid = {
  readonly minTreatmentEffects: readonly number[];
  readonly harmTolerances: readonly number[];
  readonly minEpisodes: readonly number[];
};

export type ReadGateReplayInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ReplayConfig;
  readonly grid: ReplayGrid;
  readonly folds: readonly ReplayFold[];
};

export type ReplayArm = {
  readonly rows: number;
  readonly kept: number;
  readonly broke: number;
  readonly netPp: number;
};

export type ReplayGridPoint = {
  readonly minTreatmentEffect: number;
  readonly harmTolerance: number;
  readonly minEpisodes: number;
  readonly insampleNetPp: number;
  readonly insampleBroke: number;
  readonly lofoNetPp: number;
  readonly lofoBroke: number;
};

export type ReplayConcentration = {
  readonly breaks: number;
  readonly rowsWithBreaks: number;
  readonly top1Share: number;
  readonly top3Share: number;
  readonly top5Share: number;
  readonly top10Share: number;
};

export type ReadGateReplayVerdict = {
  readonly invariantsHold: boolean;
  readonly insampleTurnsPositive: boolean;
  readonly insampleHarmFree: boolean;
  readonly lofoTurnsPositive: boolean;
  readonly lofoHarmFree: boolean;
  readonly externalGateValid: boolean;
};

export type ReadGateReplayRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: ReplayConfig;
  readonly corpus: {
    readonly folds: number;
    readonly rows: number;
    readonly items: number;
    readonly itemsInOneFold: number;
    readonly paired: number;
    readonly renders: number;
    readonly repairs: number;
    readonly breaks: number;
    readonly pooledDeltaPp: number;
    readonly foldSumsMatch: boolean;
    readonly deltasMatch: boolean;
  };
  readonly arms: {
    readonly baseline: ReplayArm;
    readonly insample: ReplayArm;
    readonly lofo: ReplayArm;
  };
  readonly grid: {
    readonly points: readonly ReplayGridPoint[];
    readonly bestLofo: ReplayGridPoint;
    readonly bestInsample: ReplayGridPoint;
  };
  readonly concentration: ReplayConcentration;
  readonly verdict: ReadGateReplayVerdict;
  readonly dimensions: readonly {
    readonly name: string;
    readonly status: 'comparable' | 'not-comparable';
    readonly reason: string;
  }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export function replaySha256Hex(buffer: Buffer | string): string {
  return createHash('sha256').update(buffer).digest('hex');
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function validateInput(input: ReadGateReplayInput): void {
  if (input.schema !== READ_GATE_REPLAY_SCHEMA) {
    throw new RangeError(`schema must be ${READ_GATE_REPLAY_SCHEMA}`);
  }
  if (input.folds.length === 0) {
    throw new RangeError('folds must not be empty');
  }
  if (input.grid.minTreatmentEffects.length === 0 || input.grid.harmTolerances.length === 0 || input.grid.minEpisodes.length === 0) {
    throw new RangeError('grid axes must not be empty');
  }
  const seenFolds = new Set<string>();
  for (const fold of input.folds) {
    if (seenFolds.has(fold.id)) throw new RangeError(`duplicate fold id ${fold.id}`);
    seenFolds.add(fold.id);
    if (fold.paired <= 0) throw new RangeError(`fold ${fold.id} has no paired trials`);
    if (fold.items.length === 0) throw new RangeError(`fold ${fold.id} has no attributed rows`);
    if (!/^[0-9a-f]{64}$/.test(fold.recordSha256)) {
      throw new RangeError(`fold ${fold.id} has no sha256 for its record`);
    }
    const seenItems = new Set<string>();
    for (const item of fold.items) {
      if (seenItems.has(item.id)) throw new RangeError(`fold ${fold.id} repeats item ${item.id}`);
      seenItems.add(item.id);
      if (item.episodes <= 0) throw new RangeError(`item ${item.id} in ${fold.id} has no episodes`);
      if (item.kept < 0 || item.broke < 0) throw new RangeError(`item ${item.id} in ${fold.id} has a negative count`);
      if (item.kept + item.broke > item.episodes) {
        throw new RangeError(`item ${item.id} in ${fold.id} claims more outcomes than episodes`);
      }
    }
  }
}

type Evidence = { readonly episodes: number; readonly kept: number; readonly broke: number };

function admits(evidence: Evidence, config: ReplayConfig): boolean {
  if (evidence.episodes < config.minEpisodes) return false;
  const effect = (evidence.kept - evidence.broke) / evidence.episodes;
  const harm = evidence.broke / evidence.episodes;
  return effect > config.minTreatmentEffect && harm <= config.harmTolerance;
}

function armOf(rows: readonly Evidence[], paired: number): ReplayArm {
  let kept = 0;
  let broke = 0;
  for (const row of rows) {
    kept += row.kept;
    broke += row.broke;
  }
  return { rows: rows.length, kept, broke, netPp: round4((100 * (kept - broke)) / paired) };
}

function inSampleRows(input: ReadGateReplayInput, config: ReplayConfig): Evidence[] {
  const out: Evidence[] = [];
  for (const fold of input.folds) {
    for (const item of fold.items) {
      if (admits(item, config)) out.push(item);
    }
  }
  return out;
}

function otherFoldEvidence(input: ReadGateReplayInput, heldOut: ReplayFold): Map<string, Evidence> {
  const totals = new Map<string, { episodes: number; kept: number; broke: number }>();
  for (const fold of input.folds) {
    if (fold.id === heldOut.id) continue;
    for (const item of fold.items) {
      const acc = totals.get(item.id) ?? { episodes: 0, kept: 0, broke: 0 };
      acc.episodes += item.episodes;
      acc.kept += item.kept;
      acc.broke += item.broke;
      totals.set(item.id, acc);
    }
  }
  return totals;
}

function lofoRows(input: ReadGateReplayInput, config: ReplayConfig): Evidence[] {
  const out: Evidence[] = [];
  for (const fold of input.folds) {
    const evidence = otherFoldEvidence(input, fold);
    for (const item of fold.items) {
      const seen = evidence.get(item.id);
      if (seen !== undefined && admits(seen, config)) out.push(item);
    }
  }
  return out;
}

function foldSumsMatch(fold: ReplayFold): boolean {
  let episodes = 0;
  let kept = 0;
  let broke = 0;
  for (const item of fold.items) {
    episodes += item.episodes;
    kept += item.kept;
    broke += item.broke;
  }
  return episodes === fold.renders && kept === fold.repairs && broke === fold.breaks;
}

function deltaMatches(fold: ReplayFold): boolean {
  const recomputed = (100 * (fold.repairs - fold.breaks)) / fold.paired;
  return Math.abs(recomputed - fold.deltaPp) <= 0.05;
}

function concentrationOf(input: ReadGateReplayInput): ReplayConcentration {
  const breaks: number[] = [];
  for (const fold of input.folds) {
    for (const item of fold.items) breaks.push(item.broke);
  }
  breaks.sort((a, b) => b - a);
  const total = breaks.reduce((sum, value) => sum + value, 0);
  const share = (k: number): number => (total === 0 ? 0 : round4(breaks.slice(0, k).reduce((s, v) => s + v, 0) / total));
  return {
    breaks: total,
    rowsWithBreaks: breaks.filter((value) => value > 0).length,
    top1Share: share(1),
    top3Share: share(3),
    top5Share: share(5),
    top10Share: share(10),
  };
}

export function buildReadGateReplay(input: ReadGateReplayInput): ReadGateReplayRecord {
  validateInput(input);
  const config = input.config;
  const paired = input.folds.reduce((sum, fold) => sum + fold.paired, 0);
  const renders = input.folds.reduce((sum, fold) => sum + fold.renders, 0);
  const repairs = input.folds.reduce((sum, fold) => sum + fold.repairs, 0);
  const breaks = input.folds.reduce((sum, fold) => sum + fold.breaks, 0);
  const rows = input.folds.reduce((sum, fold) => sum + fold.items.length, 0);

  const appearances = new Map<string, number>();
  for (const fold of input.folds) {
    for (const item of fold.items) appearances.set(item.id, (appearances.get(item.id) ?? 0) + 1);
  }
  const itemsInOneFold = [...appearances.values()].filter((count) => count === 1).length;

  const baselineRows: Evidence[] = [];
  for (const fold of input.folds) baselineRows.push(...fold.items);

  const baseline = armOf(baselineRows, paired);
  const insample = armOf(inSampleRows(input, config), paired);
  const lofo = armOf(lofoRows(input, config), paired);

  const points: ReplayGridPoint[] = [];
  for (const minTreatmentEffect of input.grid.minTreatmentEffects) {
    for (const harmTolerance of input.grid.harmTolerances) {
      for (const minEpisodes of input.grid.minEpisodes) {
        const pointConfig: ReplayConfig = { minTreatmentEffect, harmTolerance, minEpisodes };
        const pointIn = armOf(inSampleRows(input, pointConfig), paired);
        const pointLofo = armOf(lofoRows(input, pointConfig), paired);
        points.push({
          minTreatmentEffect,
          harmTolerance,
          minEpisodes,
          insampleNetPp: pointIn.netPp,
          insampleBroke: pointIn.broke,
          lofoNetPp: pointLofo.netPp,
          lofoBroke: pointLofo.broke,
        });
      }
    }
  }
  const bestBy = (key: 'lofoNetPp' | 'insampleNetPp'): ReplayGridPoint => {
    let best = points[0]!;
    for (const point of points) {
      if (point[key] > best[key]) best = point;
    }
    return best;
  };

  const invariantsHold = input.folds.every((fold) => foldSumsMatch(fold) && deltaMatches(fold));
  const insampleTurnsPositive = insample.netPp > baseline.netPp;
  const insampleHarmFree = insample.broke === 0;
  const lofoTurnsPositive = lofo.netPp > baseline.netPp;
  const lofoHarmFree = lofo.broke === 0;

  return {
    schema: READ_GATE_REPLAY_SCHEMA,
    metric: input.metric ?? READ_GATE_REPLAY_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config,
    corpus: {
      folds: input.folds.length,
      rows,
      items: appearances.size,
      itemsInOneFold,
      paired,
      renders,
      repairs,
      breaks,
      pooledDeltaPp: round4((100 * (repairs - breaks)) / paired),
      foldSumsMatch: input.folds.every((fold) => foldSumsMatch(fold)),
      deltasMatch: input.folds.every((fold) => deltaMatches(fold)),
    },
    arms: { baseline, insample, lofo },
    grid: { points, bestLofo: bestBy('lofoNetPp'), bestInsample: bestBy('insampleNetPp') },
    concentration: concentrationOf(input),
    verdict: {
      invariantsHold,
      insampleTurnsPositive,
      insampleHarmFree,
      lofoTurnsPositive,
      lofoHarmFree,
      externalGateValid: lofoTurnsPositive && lofoHarmFree,
    },
    dimensions: [
      {
        name: 'within-corpus replay on the six committed folds',
        status: 'comparable',
        reason: 'All three arms answer the same 291 paired episodes from the same fold bytes under one denominator.',
      },
      {
        name: 'published ConMem / MeClear / MemGate accuracies',
        status: 'not-comparable',
        reason: 'Those papers report their own task suites and models; nothing here is re-measured on them.',
      },
      {
        name: 'leaderboard pass^k on a live memory system',
        status: 'not-comparable',
        reason: 'This replays committed per-item attributions; it is not a new run and claims no board row.',
      },
    ],
    notes: [
      'treatmentEffect = (kept - broke) / episodes equals mean(served) - mean(without) over one item pair without splitting inert pairs.',
      'harmRate = broke / episodes equals the share of pairs where the record turned a success into a failure.',
      'insample decides and scores the same rows; lofo decides from the other folds and scores the held-out fold.',
      'lofo refuses an item with no evidence outside the held-out fold; a refused record leaves its pair to the control arm.',
      'bestLofo and bestInsample are the grid maximum over the reported axes, not a tuned configuration.',
    ],
    limitations: [
      'The six folds share one model and one task suite; a leave-one-fold-out reading is a within-corpus extrapolation.',
      'Only 11 of 43 item ids appear in more than one fold, so the held-out fold can be decided for few rows.',
      'This is not a new paid run; it re-uses the committed attributions and costs zero model calls.',
      'A withheld record is scored as the control outcome, so refusal can never add harm and cannot add help either.',
    ],
  };
}

export function checkReadGateReplay(record: ReadGateReplayRecord, input: ReadGateReplayInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  const expected = buildReadGateReplay(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function readGateReplayLines(record: ReadGateReplayRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const arm = (label: string, value: ReplayArm): string =>
    `${label}: ${value.netPp} pp (rows ${value.rows}, kept ${value.kept}, broke ${value.broke})`;
  return [
    `metric: ${record.metric}`,
    `corpus: ${record.corpus.folds} folds, ${record.corpus.rows} rows, ${record.corpus.items} items (${record.corpus.itemsInOneFold} in one fold only)`,
    `baseline pooled: ${record.corpus.pooledDeltaPp} pp over ${record.corpus.paired} pairs (${record.corpus.repairs} repairs, ${record.corpus.breaks} breaks)`,
    arm('insample', record.arms.insample),
    arm('lofo', record.arms.lofo),
    `best lofo: ${record.grid.bestLofo.lofoNetPp} pp at effect > ${record.grid.bestLofo.minTreatmentEffect}, harm <= ${record.grid.bestLofo.harmTolerance}, episodes >= ${record.grid.bestLofo.minEpisodes}`,
    `breaks concentration: top1 ${record.concentration.top1Share}, top3 ${record.concentration.top3Share}, top5 ${record.concentration.top5Share}, top10 ${record.concentration.top10Share}`,
    `invariants hold: ${flag(record.verdict.invariantsHold)}`,
    `insample turns positive: ${flag(record.verdict.insampleTurnsPositive)}`,
    `insample harm free: ${flag(record.verdict.insampleHarmFree)}`,
    `lofo turns positive: ${flag(record.verdict.lofoTurnsPositive)}`,
    `lofo harm free: ${flag(record.verdict.lofoHarmFree)}`,
    `external gate valid: ${record.verdict.externalGateValid ? 'true' : 'FALSIFIED'}`,
  ];
}
