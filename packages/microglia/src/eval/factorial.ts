/**
 * The factorial projection: a model x harness grid decomposed into the four statistics the
 * harness-variance paper asks for (arXiv 2605.23950), plus the trajectory recovery curve RR(k).
 *
 * HV(M) is the population variance of a model's accuracy across harnesses (pp^2); MV(H) is the
 * population variance of a harness's accuracy across models. The aggregate ratio is the mean HV over
 * the mean MV; ranking reversals count model pairs whose ordering flips between two harnesses, with
 * any tie reported separately rather than counted as a reversal. A single run per cell has no
 * residual degrees of freedom, so the sum-of-squares shares are reported as descriptive composition
 * and explicitly carry `inferential: false` rather than pretending to be a partial eta-squared.
 *
 * RR(k) is the probability that a trajectory returns from an anomaly state to an advancing state
 * within k steps. Its input is counts measured by the lane's audit; rates and Wilson intervals are
 * recomputed here so a record cannot carry a rate that disagrees with its counts.
 */
import { wilsonInterval } from './reproduction.js';

export const FACTORIAL_SCHEMA = 'microglia.factorial-matrix/1';
export const RECOVERY_KS = [1, 3, 5, 10] as const;
const Z95 = 1.959963984540054;

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function nonEmpty(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new RangeError(`${what} must be a non-empty string`);
  }
  return value.trim();
}

function integer(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${what} must be a non-negative integer`);
  }
  return value;
}

export type FactorialCellInput = {
  readonly model: string;
  readonly harness: string;
  readonly wins: number;
  readonly n: number;
};

export type RecoveryInput = {
  readonly model: string;
  readonly harness: string;
  readonly anomalyEpisodes: number;
  readonly recovered: Readonly<Record<string, number>>;
};

export type FactorialSource = {
  readonly path: string;
  readonly kind: string;
  readonly sha256: string;
};

export type FactorialInput = {
  readonly id: string;
  readonly command: string;
  readonly lane: string;
  readonly metric: string;
  readonly cells: readonly FactorialCellInput[];
  readonly recovery: readonly RecoveryInput[];
  readonly sources: readonly FactorialSource[];
  readonly definitions: {
    readonly harness: string;
    readonly recovery: string;
  };
};

export type FactorialCell = {
  readonly model: string;
  readonly harness: string;
  readonly wins: number;
  readonly n: number;
  readonly accuracy: number;
  readonly ratePp: number;
  readonly interval: { readonly low: number; readonly high: number };
};

export type RecoverySeriesEntry = {
  readonly recovered: number;
  readonly rate: number | null;
  readonly low: number | null;
  readonly high: number | null;
};

export type RecoveryCell = {
  readonly model: string;
  readonly harness: string;
  readonly anomalyEpisodes: number;
  readonly perK: Readonly<Record<string, RecoverySeriesEntry>>;
};

export type ReversalRow = {
  readonly models: readonly [string, string];
  readonly harnesses: readonly [string, string];
  readonly firstDifferencePp: number;
  readonly secondDifferencePp: number;
  readonly firstSign: -1 | 0 | 1;
  readonly secondSign: -1 | 0 | 1;
  readonly reversed: boolean;
  readonly tie: boolean;
};

export type FactorialMatrix = {
  readonly schema: typeof FACTORIAL_SCHEMA;
  readonly id: string;
  readonly lane: string;
  readonly metric: string;
  readonly command: string;
  readonly design: {
    readonly models: readonly string[];
    readonly harnesses: readonly string[];
    readonly cells: number;
    readonly replicatesPerCell: 1;
    readonly harness: string;
  };
  readonly cells: readonly FactorialCell[];
  readonly variance: {
    readonly hvPp2: Readonly<Record<string, number>>;
    readonly mvPp2: Readonly<Record<string, number>>;
    readonly meanHvPp2: number;
    readonly meanMvPp2: number;
    readonly hvOverMv: number | null;
    readonly definition: string;
  };
  readonly sumOfSquares: {
    readonly modelPp2: number;
    readonly harnessPp2: number;
    readonly interactionPp2: number;
    readonly totalPp2: number;
    readonly shares: { readonly model: number; readonly harness: number; readonly interaction: number } | null;
    readonly maxAbsResidualPp: number;
    readonly inferential: false;
    readonly definition: string;
  };
  readonly reversals: {
    readonly comparisons: readonly ReversalRow[];
    readonly count: number;
    readonly ties: number;
    readonly total: number;
    readonly definition: string;
  };
  readonly recovery: {
    readonly ks: readonly number[];
    readonly cells: readonly RecoveryCell[];
    readonly definition: string;
  };
  readonly sources: readonly FactorialSource[];
};

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Population variance (divide by N), in pp^2 — the convention the paper's Table 2 reports. */
export function populationVariance(values: readonly number[]): number {
  if (values.length === 0) throw new RangeError('a variance needs at least one value');
  const centre = mean(values);
  return mean(values.map((value) => (value - centre) ** 2));
}

function signOf(value: number): -1 | 0 | 1 {
  if (value > 0) return 1;
  if (value < 0) return -1;
  return 0;
}

function buildCells(input: readonly FactorialCellInput[]): {
  readonly cells: FactorialCell[];
  readonly models: string[];
  readonly harnesses: string[];
  readonly lookup: Map<string, FactorialCell>;
} {
  if (!Array.isArray(input) || input.length === 0) throw new RangeError('cells must be a non-empty list');
  const seen = new Set<string>();
  const built: FactorialCell[] = [];
  const models = new Set<string>();
  const harnesses = new Set<string>();
  for (const item of input) {
    const model = nonEmpty(item.model, 'cell.model');
    const harness = nonEmpty(item.harness, 'cell.harness');
    const wins = integer(item.wins, `${model}/${harness}: wins`);
    const n = integer(item.n, `${model}/${harness}: n`);
    if (n < 1) throw new RangeError(`${model}/${harness}: n must be positive`);
    if (wins > n) throw new RangeError(`${model}/${harness}: wins exceeds n`);
    const key = `${model}\u0000${harness}`;
    if (seen.has(key)) throw new RangeError(`duplicate cell ${model}/${harness}`);
    seen.add(key);
    models.add(model);
    harnesses.add(harness);
    const accuracy = wins / n;
    const interval = wilsonInterval({ accuracy, n }, Z95);
    built.push({
      model,
      harness,
      wins,
      n,
      accuracy,
      ratePp: round4(accuracy * 100),
      interval: { low: interval.low, high: interval.high },
    });
  }
  const modelList = [...models].sort();
  const harnessList = [...harnesses].sort();
  if (modelList.length < 2) throw new RangeError('a factorial grid needs at least two models');
  if (harnessList.length < 2) throw new RangeError('a factorial grid needs at least two harnesses');
  if (built.length !== modelList.length * harnessList.length) {
    throw new RangeError('the model x harness grid is not rectangular: every model needs every harness');
  }
  const lookup = new Map<string, FactorialCell>(
    built.map((cell) => [`${cell.model}\u0000${cell.harness}`, cell]),
  );
  const ordered: FactorialCell[] = [];
  for (const model of modelList) {
    for (const harness of harnessList) {
      ordered.push(lookup.get(`${model}\u0000${harness}`) as FactorialCell);
    }
  }
  return { cells: ordered, models: modelList, harnesses: harnessList, lookup };
}

function buildRecovery(
  cells: readonly FactorialCell[],
  input: readonly RecoveryInput[],
): RecoveryCell[] {
  if (!Array.isArray(input) || input.length === 0) throw new RangeError('recovery must be a non-empty list');
  const seen = new Set<string>();
  const byKey = new Map<string, RecoveryCell>();
  for (const item of input) {
    const model = nonEmpty(item.model, 'recovery.model');
    const harness = nonEmpty(item.harness, 'recovery.harness');
    const key = `${model}\u0000${harness}`;
    if (seen.has(key)) throw new RangeError(`duplicate recovery cell ${model}/${harness}`);
    seen.add(key);
    const episodes = integer(item.anomalyEpisodes, `${model}/${harness}: anomalyEpisodes`);
    const perK: Record<string, RecoverySeriesEntry> = {};
    const keys = Object.keys(item.recovered ?? {});
    for (const k of RECOVERY_KS) {
      const recoveredRaw = item.recovered?.[String(k)];
      if (recoveredRaw === undefined) throw new RangeError(`${model}/${harness}: missing k=${String(k)}`);
      const recovered = integer(recoveredRaw, `${model}/${harness}: recovered[${String(k)}]`);
      if (recovered > episodes) throw new RangeError(`${model}/${harness}: recovered k=${String(k)} exceeds episodes`);
      if (episodes === 0) {
        perK[String(k)] = { recovered: 0, rate: null, low: null, high: null };
        continue;
      }
      const rate = recovered / episodes;
      const interval = wilsonInterval({ accuracy: rate, n: episodes }, Z95);
      perK[String(k)] = { recovered, rate, low: interval.low, high: interval.high };
    }
    const extras = keys.filter((key) => !(RECOVERY_KS as readonly number[]).map(String).includes(key));
    if (extras.length > 0) throw new RangeError(`${model}/${harness}: unexpected k value(s) ${extras.join(', ')}`);
    byKey.set(key, { model, harness, anomalyEpisodes: episodes, perK });
  }
  const ordered: RecoveryCell[] = [];
  for (const cell of cells) {
    const recovery = byKey.get(`${cell.model}\u0000${cell.harness}`);
    if (recovery === undefined) throw new RangeError(`recovery is missing the ${cell.model}/${cell.harness} cell`);
    ordered.push(recovery);
  }
  if (byKey.size !== cells.length) throw new RangeError('recovery has cells that are not in the grid');
  return ordered;
}

export function buildFactorialMatrix(input: FactorialInput): FactorialMatrix {
  const id = nonEmpty(input.id, 'id');
  const command = nonEmpty(input.command, 'command');
  const lane = nonEmpty(input.lane, 'lane');
  const metric = nonEmpty(input.metric, 'metric');
  if (!Array.isArray(input.sources) || input.sources.length === 0) {
    throw new RangeError('sources must be a non-empty list');
  }
  const sources = input.sources.map((source) => {
    const path = nonEmpty(source.path, 'source.path');
    const kind = nonEmpty(source.kind, 'source.kind');
    const sha256 = nonEmpty(source.sha256, `source ${path} sha256`);
    if (!/^[0-9a-f]{64}$/.test(sha256)) throw new RangeError(`source ${path}: sha256 must be 64 lowercase hex`);
    return { path, kind, sha256 };
  });
  const harnessDefinition = nonEmpty(input.definitions?.harness, 'definitions.harness');
  const recoveryDefinition = nonEmpty(input.definitions?.recovery, 'definitions.recovery');
  const { cells, models, harnesses } = buildCells(input.cells);
  const recovery = buildRecovery(cells, input.recovery);

  const rateByKey = new Map<string, number>(
    cells.map((cell) => [`${cell.model}\u0000${cell.harness}`, cell.accuracy * 100]),
  );
  const rateOf = (model: string, harness: string): number => rateByKey.get(`${model}\u0000${harness}`) as number;
  const grand = mean(cells.map((cell) => cell.accuracy * 100));
  const modelMeans = new Map<string, number>(
    models.map((model) => [model, mean(harnesses.map((harness) => rateOf(model, harness)))]),
  );
  const harnessMeans = new Map<string, number>(
    harnesses.map((harness) => [harness, mean(models.map((model) => rateOf(model, harness)))]),
  );

  const hv: Record<string, number> = {};
  for (const model of models) {
    hv[model] = round4(populationVariance(harnesses.map((harness) => rateOf(model, harness))));
  }
  const mv: Record<string, number> = {};
  for (const harness of harnesses) {
    mv[harness] = round4(populationVariance(models.map((model) => rateOf(model, harness))));
  }
  const meanHvRaw = mean(models.map((model) => populationVariance(harnesses.map((harness) => rateOf(model, harness)))));
  const meanMvRaw = mean(harnesses.map((harness) => populationVariance(models.map((model) => rateOf(model, harness)))));
  const meanHvPp2 = round4(meanHvRaw);
  const meanMvPp2 = round4(meanMvRaw);
  const hvOverMv = meanMvRaw === 0 ? null : round4(meanHvRaw / meanMvRaw);

  const residuals = cells.map((cell) => {
    const row = modelMeans.get(cell.model) as number;
    const col = harnessMeans.get(cell.harness) as number;
    return cell.accuracy * 100 - row - col + grand;
  });
  const ssModel = harnesses.length * models.reduce((sum, model) => sum + ((modelMeans.get(model) as number) - grand) ** 2, 0);
  const ssHarness = models.length * harnesses.reduce((sum, harness) => sum + ((harnessMeans.get(harness) as number) - grand) ** 2, 0);
  const ssInteraction = residuals.reduce((sum, value) => sum + value ** 2, 0);
  const ssTotal = ssModel + ssHarness + ssInteraction;
  const shares =
    ssTotal === 0
      ? null
      : {
          model: round4(ssModel / ssTotal),
          harness: round4(ssHarness / ssTotal),
          interaction: round4(ssInteraction / ssTotal),
        };

  const comparisons: ReversalRow[] = [];
  for (let i = 0; i < models.length; i += 1) {
    for (let j = i + 1; j < models.length; j += 1) {
      for (let p = 0; p < harnesses.length; p += 1) {
        for (let q = p + 1; q < harnesses.length; q += 1) {
          const firstDifference = rateOf(models[i] as string, harnesses[p] as string) -
            rateOf(models[j] as string, harnesses[p] as string);
          const secondDifference = rateOf(models[i] as string, harnesses[q] as string) -
            rateOf(models[j] as string, harnesses[q] as string);
          const firstSign = signOf(firstDifference);
          const secondSign = signOf(secondDifference);
          const tie = firstSign === 0 || secondSign === 0;
          comparisons.push({
            models: [models[i] as string, models[j] as string],
            harnesses: [harnesses[p] as string, harnesses[q] as string],
            firstDifferencePp: round4(firstDifference),
            secondDifferencePp: round4(secondDifference),
            firstSign,
            secondSign,
            reversed: !tie && firstSign !== secondSign,
            tie,
          });
        }
      }
    }
  }
  const reversals = comparisons.filter((row) => row.reversed).length;
  const ties = comparisons.filter((row) => row.tie).length;

  return {
    schema: FACTORIAL_SCHEMA,
    id,
    lane,
    metric,
    command,
    design: {
      models,
      harnesses,
      cells: cells.length,
      replicatesPerCell: 1,
      harness: harnessDefinition,
    },
    cells,
    variance: {
      hvPp2: hv,
      mvPp2: mv,
      meanHvPp2,
      meanMvPp2,
      hvOverMv,
      definition:
        'HV(M) = population variance of model M accuracy in pp^2 across harnesses; MV(H) = population ' +
        'variance of harness H accuracy across models; hvOverMv = mean(HV) / mean(MV).',
    },
    sumOfSquares: {
      modelPp2: round4(ssModel),
      harnessPp2: round4(ssHarness),
      interactionPp2: round4(ssInteraction),
      totalPp2: round4(ssTotal),
      shares,
      maxAbsResidualPp: round4(Math.max(...residuals.map((value) => Math.abs(value)))),
      inferential: false,
      definition:
        'Descriptive additive sum-of-squares composition over the cell rates (pp^2). One run per cell ' +
        'leaves zero residual degrees of freedom, so this is not an inferential partial eta-squared.',
    },
    reversals: {
      comparisons,
      count: reversals,
      ties,
      total: comparisons.length,
      definition:
        'A comparison is one unordered model pair crossed with one unordered harness pair. It is reversed ' +
        'when the strict ordering of the two models differs between the two harnesses; any zero difference ' +
        'is a tie and is not counted as a reversal.',
    },
    recovery: {
      ks: [...RECOVERY_KS],
      cells: recovery,
      definition: recoveryDefinition,
    },
    sources,
  };
}

/** The one-line summary the CLI prints and a reader can scan. */
export function factorialLines(record: FactorialMatrix): readonly string[] {
  const ratio = record.variance.hvOverMv === null ? 'undefined' : `${record.variance.hvOverMv.toFixed(4)}x`;
  const shares = record.sumOfSquares.shares;
  const shareText = shares === null
    ? 'shares=none'
    : `shares=model:${shares.model} harness:${shares.harness} interaction:${shares.interaction}`;
  return [
    `[factorial] ${record.id} cells=${String(record.design.cells)} models=${record.design.models.join(',')} ` +
      `harnesses=${record.design.harnesses.length} hv=${record.variance.meanHvPp2.toFixed(4)}pp2 ` +
      `mv=${record.variance.meanMvPp2.toFixed(4)}pp2 hv/mv=${ratio} flips=${String(record.reversals.count)}/` +
      `${String(record.reversals.total)} ties=${String(record.reversals.ties)} ${shareText}`,
    ...record.recovery.cells.map((cell) => {
      const series = Object.entries(cell.perK)
        .sort((a, b) => Number(a[0]) - Number(b[0]))
        .map(([k, entry]) => `k=${k}:${entry.rate === null ? 'n/a' : entry.rate.toFixed(4)}`)
        .join(' ');
      return `[factorial] rr ${cell.model}/${cell.harness} episodes=${String(cell.anomalyEpisodes)} ${series}`;
    }),
  ];
}
