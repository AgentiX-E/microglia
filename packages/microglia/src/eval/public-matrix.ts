/**
 * The public matrix: one record that puts every measured reading on the accuracy × cost plane,
 * attaches its Harness Card and QCRI grade, and marks the noise it actually has.
 *
 * The matrix is assembled from certified artefacts rather than typed in. Every arm row carries an
 * exact Wilson interval around its accuracy; every contrast row carries its paired interval, exact
 * p-value, minimum detectable difference and verdict; every row carries the same Harness Card fields
 * and is graded against the nine QCRI items. A row whose QCRI grade is not 9/9 is refused rather than
 * published with a footnote, and a contrast cannot call itself BENEFIT or HARM unless its interval is
 * on the claimed side of zero (BENEFIT must also clear its own MDE) — a positive point estimate alone
 * never becomes a significant claim here.
 *
 * The 63 ablation dimensions of the negative-effect replay are projected beside the lane rows at
 * their own units: a deterministic flip share over ablated cases, exact Wilson interval, zero model
 * calls, and `kind: deterministic` noise. They are labelled signal-level rather than end-to-end; the
 * public lanes are the rows with an accuracy axis.
 *
 * Missing lanes are first-class `gaps` rows. A matrix that showed only the lanes it had would read as
 * a complete survey; one that names the missing lanes and why they are missing is a progress report.
 */
import { wilsonInterval } from './reproduction.js';
import { qcriCheck, type HarnessCard, type QcriReport } from './harness-card.js';

export const PUBLIC_MATRIX_SCHEMA = 'microglia.public-matrix/1';

/** The planning rate the project quotes beside every dollar bill. */
export const CNY_PER_USD = 7.2;

/** The resolution bar the lane verdicts are read against, in percentage points. */
export const FIVE_PP_BAR = 5;

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function nonEmpty(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new RangeError(`${what} must be a non-empty string`);
  }
  return value.trim();
}

export type CostLine = {
  readonly usd: number;
  readonly cny: number;
  readonly calls: number;
  readonly tasks: number;
};

function validCost(cost: unknown, where: string): CostLine {
  if (cost === null || typeof cost !== 'object' || Array.isArray(cost)) {
    throw new RangeError(`${where}: cost must be an object`);
  }
  const record = cost as Record<string, unknown>;
  const usd = record['usd'];
  const cny = record['cny'];
  const calls = record['calls'];
  const tasks = record['tasks'];
  if (
    typeof usd !== 'number' ||
    typeof cny !== 'number' ||
    typeof calls !== 'number' ||
    typeof tasks !== 'number' ||
    !Number.isFinite(usd) ||
    !Number.isFinite(cny) ||
    usd < 0 ||
    cny < 0 ||
    !Number.isInteger(calls) ||
    calls < 0 ||
    !Number.isInteger(tasks) ||
    tasks < 1
  ) {
    throw new RangeError(`${where}: cost must be non-negative with integer calls and positive tasks`);
  }
  return { usd, cny, calls, tasks };
}

/** A bill in both currencies at the stated planning rate. */
export function costLine(usd: number, calls: number, tasks: number): CostLine {
  return validCost({ usd, cny: round4(usd * CNY_PER_USD), calls, tasks }, 'costLine');
}

export type MatrixSource = {
  readonly path: string;
  readonly cost: CostLine;
};

export type ArmInput = {
  readonly id: string;
  readonly lane: string;
  readonly model: string;
  readonly arm: string;
  readonly metric: string;
  readonly accuracy: number;
  readonly n: number;
  readonly cost: CostLine;
  readonly card: HarnessCard;
  readonly rawTrajectoryRef: string;
};

export type MatrixArmRow = ArmInput & {
  readonly interval: { readonly low: number; readonly high: number };
  readonly qcri: QcriReport;
};

export type ContrastVerdict = 'BENEFIT' | 'HARM' | 'UNRESOLVED';

export type NoiseMark = {
  readonly state: 'significant' | 'unresolved' | 'resolved-null';
  readonly mdePp: number;
  readonly effectToMde: number | null;
  readonly fivePpResolvable: boolean;
};

export type ContrastInput = {
  readonly id: string;
  readonly lane: string;
  readonly model: string;
  readonly contrast: string;
  readonly metric: string;
  readonly baselineArm: string;
  readonly candidateArm: string;
  readonly baselineAccuracy: number;
  readonly candidateAccuracy: number;
  readonly deltaPp: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
  readonly p: number;
  readonly mdePp: number;
  readonly verdict: ContrastVerdict;
  readonly cost: CostLine;
  readonly card: HarnessCard;
  readonly rawTrajectoryRef: string;
};

export type MatrixContrastRow = Omit<ContrastInput, 'verdict'> & {
  readonly verdict: ContrastVerdict;
  readonly noise: NoiseMark;
  readonly qcri: QcriReport;
};

export type DimensionInput = {
  readonly gate: string;
  readonly dimension: string;
  readonly ablated: number;
  readonly flipped: number;
  readonly declaredInert: boolean;
};

export type DimensionRow = {
  readonly id: string;
  readonly gate: string;
  readonly dimension: string;
  readonly ablated: number;
  readonly flipped: number;
  readonly flipSharePp: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
  readonly decisive: boolean;
  readonly declaredInert: boolean;
  readonly cost: { readonly usd: 0; readonly cny: 0; readonly calls: 0 };
  readonly noise: { readonly kind: 'deterministic'; readonly mdePp: 0 };
};

export type GapStatus = 'not-implemented' | 'interval-missing' | 'cost-missing';

export type GapInput = {
  readonly id: string;
  readonly lane: string;
  readonly status: GapStatus;
  readonly detail: string;
};

export type PublicMatrixInput = {
  readonly id: string;
  readonly command: string;
  readonly sources: readonly MatrixSource[];
  readonly arms: readonly ArmInput[];
  readonly contrasts: readonly ContrastInput[];
  readonly dimensions: readonly DimensionInput[];
  readonly gaps: readonly GapInput[];
};

export type MatrixCensus = {
  readonly lanes: readonly { readonly lane: string; readonly arms: number; readonly contrasts: number }[];
  readonly rows: number;
  readonly arms: number;
  readonly contrasts: number;
  readonly qcri: { readonly rows: number; readonly complete: number; readonly failed: number };
  readonly dimensions: number;
  readonly decisive: number;
  readonly declaredInert: number;
  readonly gaps: number;
  readonly noise: { readonly significant: number; readonly unresolved: number; readonly resolvedNull: number };
  readonly cost: { readonly usd: number; readonly cny: number; readonly calls: number };
};

export type PublicMatrixRecord = {
  readonly schema: typeof PUBLIC_MATRIX_SCHEMA;
  readonly id: string;
  readonly command: string;
  readonly sources: readonly MatrixSource[];
  readonly census: MatrixCensus;
  readonly arms: readonly MatrixArmRow[];
  readonly contrasts: readonly MatrixContrastRow[];
  readonly dimensions: readonly DimensionRow[];
  readonly gaps: readonly GapInput[];
};

function requireCardMatches(
  card: HarnessCard,
  lane: string,
  model: string,
  where: string,
): void {
  if (card.lane !== lane) {
    throw new RangeError(`${where}: card lane '${card.lane}' does not match row lane '${lane}'`);
  }
  if (card.model !== model) {
    throw new RangeError(`${where}: card model '${card.model}' does not match row model '${model}'`);
  }
}

function noiseOf(deltaPp: number, mdePp: number, verdict: ContrastVerdict): NoiseMark {
  const state =
    verdict === 'UNRESOLVED'
      ? mdePp <= FIVE_PP_BAR
        ? 'resolved-null'
        : 'unresolved'
      : 'significant';
  return {
    state,
    mdePp,
    effectToMde: round4(Math.abs(deltaPp) / mdePp),
    fivePpResolvable: mdePp <= FIVE_PP_BAR,
  };
}

function buildArm(input: ArmInput, seen: Set<string>): MatrixArmRow {
  const id = nonEmpty(input.id, 'arm id');
  if (seen.has(id)) throw new RangeError(`duplicate row id '${id}'`);
  seen.add(id);
  const lane = nonEmpty(input.lane, `${id}: lane`);
  const model = nonEmpty(input.model, `${id}: model`);
  const arm = nonEmpty(input.arm, `${id}: arm`);
  const metric = nonEmpty(input.metric, `${id}: metric`);
  if (!Number.isFinite(input.accuracy) || input.accuracy < 0 || input.accuracy > 1) {
    throw new RangeError(`${id}: accuracy must be a fraction in [0, 1]`);
  }
  if (!Number.isInteger(input.n) || input.n < 1) {
    throw new RangeError(`${id}: n must be a positive integer`);
  }
  const cost = validCost(input.cost, id);
  requireCardMatches(input.card, lane, model, id);
  const interval = wilsonInterval({ accuracy: input.accuracy, n: input.n });
  const qcri = qcriCheck({
    metric,
    magnitude: input.accuracy,
    interval,
    cost,
    card: input.card,
    rawTrajectoryRef: input.rawTrajectoryRef,
  });
  if (!qcri.ok) {
    const named = qcri.issues.map((issue) => `${issue.field}: ${issue.reason}`).join('; ');
    throw new RangeError(`${id}: QCRI ${String(qcri.passed)}/${String(qcri.of)} (${named})`);
  }
  return { ...input, lane, model, arm, metric, cost, interval, qcri };
}

function buildContrast(input: ContrastInput, seen: Set<string>): MatrixContrastRow {
  const id = nonEmpty(input.id, 'contrast id');
  if (seen.has(id)) throw new RangeError(`duplicate row id '${id}'`);
  seen.add(id);
  const lane = nonEmpty(input.lane, `${id}: lane`);
  const model = nonEmpty(input.model, `${id}: model`);
  const metric = nonEmpty(input.metric, `${id}: metric`);
  const contrast = nonEmpty(input.contrast, `${id}: contrast`);
  const baselineArm = nonEmpty(input.baselineArm, `${id}: baselineArm`);
  const candidateArm = nonEmpty(input.candidateArm, `${id}: candidateArm`);
  for (const [name, value] of [
    ['baselineAccuracy', input.baselineAccuracy],
    ['candidateAccuracy', input.candidateAccuracy],
  ] as const) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new RangeError(`${id}: ${name} must be a fraction in [0, 1]`);
    }
  }
  for (const [name, value] of [
    ['deltaPp', input.deltaPp],
    ['ciLowPp', input.ciLowPp],
    ['ciHighPp', input.ciHighPp],
  ] as const) {
    if (!Number.isFinite(value)) {
      throw new RangeError(`${id}: ${name} must be a finite number`);
    }
  }
  if (!Number.isFinite(input.p) || input.p < 0 || input.p > 1) {
    throw new RangeError(`${id}: p must be a probability in [0, 1]`);
  }
  if (!Number.isFinite(input.mdePp) || input.mdePp <= 0) {
    throw new RangeError(`${id}: mdePp must be a positive finite number`);
  }
  if (input.ciLowPp > input.ciHighPp) {
    throw new RangeError(`${id}: ciLowPp exceeds ciHighPp`);
  }
  if (input.deltaPp < input.ciLowPp || input.deltaPp > input.ciHighPp) {
    throw new RangeError(`${id}: the interval does not contain its own delta`);
  }
  if (input.verdict === 'BENEFIT') {
    if (input.deltaPp <= 0 || input.ciLowPp <= 0) {
      throw new RangeError(`${id}: a BENEFIT must have a positive delta and interval above zero`);
    }
    if (input.deltaPp < input.mdePp) {
      throw new RangeError(`${id}: a BENEFIT must clear its own MDE (${String(input.mdePp)}pp)`);
    }
  }
  if (input.verdict === 'HARM' && (input.deltaPp >= 0 || input.ciHighPp >= 0)) {
    throw new RangeError(`${id}: a HARM must have a negative delta and interval below zero`);
  }
  if (!['BENEFIT', 'HARM', 'UNRESOLVED'].includes(input.verdict)) {
    throw new RangeError(`${id}: unknown verdict '${String(input.verdict)}'`);
  }
  const cost = validCost(input.cost, id);
  requireCardMatches(input.card, lane, model, id);
  const qcri = qcriCheck({
    metric,
    magnitude: input.deltaPp,
    interval: { low: input.ciLowPp, high: input.ciHighPp },
    cost,
    card: input.card,
    rawTrajectoryRef: input.rawTrajectoryRef,
  });
  if (!qcri.ok) {
    const named = qcri.issues.map((issue) => `${issue.field}: ${issue.reason}`).join('; ');
    throw new RangeError(`${id}: QCRI ${String(qcri.passed)}/${String(qcri.of)} (${named})`);
  }
  const noise = noiseOf(input.deltaPp, input.mdePp, input.verdict);
  return {
    ...input,
    lane,
    model,
    metric,
    contrast,
    baselineArm,
    candidateArm,
    cost,
    noise,
    qcri,
  };
}

function buildDimension(input: DimensionInput, seen: Set<string>): DimensionRow {
  const gate = nonEmpty(input.gate, 'dimension gate');
  const dimension = nonEmpty(input.dimension, 'dimension name');
  const id = `${gate}/${dimension}`;
  if (seen.has(id)) throw new RangeError(`duplicate row id '${id}'`);
  seen.add(id);
  if (!Number.isInteger(input.ablated) || input.ablated < 1) {
    throw new RangeError(`${id}: ablated must be a positive integer`);
  }
  if (!Number.isInteger(input.flipped) || input.flipped < 0 || input.flipped > input.ablated) {
    throw new RangeError(`${id}: flipped must be an integer in [0, ablated]`);
  }
  const decisive = input.flipped > 0;
  if (decisive === input.declaredInert) {
    throw new RangeError(
      `${id}: decisive=${String(decisive)} contradicts declaredInert=${String(input.declaredInert)}`,
    );
  }
  const rate = input.flipped / input.ablated;
  const interval = wilsonInterval({ accuracy: rate, n: input.ablated });
  return {
    id,
    gate,
    dimension,
    ablated: input.ablated,
    flipped: input.flipped,
    flipSharePp: round4(rate * 100),
    ciLowPp: round4(interval.low * 100),
    ciHighPp: round4(interval.high * 100),
    decisive,
    declaredInert: input.declaredInert,
    cost: { usd: 0, cny: 0, calls: 0 },
    noise: { kind: 'deterministic', mdePp: 0 },
  };
}

function buildGap(input: GapInput, seen: Set<string>): GapInput {
  const id = nonEmpty(input.id, 'gap id');
  if (seen.has(id)) throw new RangeError(`duplicate row id '${id}'`);
  seen.add(id);
  const lane = nonEmpty(input.lane, `${id}: lane`);
  const detail = nonEmpty(input.detail, `${id}: detail`);
  if (!['not-implemented', 'interval-missing', 'cost-missing'].includes(input.status)) {
    throw new RangeError(`${id}: unknown gap status '${String(input.status)}'`);
  }
  return { ...input, id, lane, detail };
}

/** Assemble and audit the public matrix; any invalid or QCRI-incomplete row is refused. */
export function buildPublicMatrix(input: PublicMatrixInput): PublicMatrixRecord {
  const id = nonEmpty(input.id, 'matrix id');
  const command = nonEmpty(input.command, 'matrix command');
  if (!Array.isArray(input.sources) || input.sources.length === 0) {
    throw new RangeError('sources must be a non-empty list');
  }
  const sources = input.sources.map((source) => ({
    path: nonEmpty(source.path, 'source path'),
    cost: validCost(source.cost, nonEmpty(source.path, 'source path')),
  }));
  const seen = new Set<string>();
  const arms = input.arms.map((arm) => buildArm(arm, seen));
  const contrasts = input.contrasts.map((contrast) => buildContrast(contrast, seen));
  const dimensions = input.dimensions.map((dimension) => buildDimension(dimension, seen));
  const gaps = input.gaps.map((gap) => buildGap(gap, seen));

  const laneIndex = new Map<string, { lane: string; arms: number; contrasts: number }>();
  for (const row of arms) {
    const entry = laneIndex.get(row.lane) ?? { lane: row.lane, arms: 0, contrasts: 0 };
    entry.arms += 1;
    laneIndex.set(row.lane, entry);
  }
  for (const row of contrasts) {
    const entry = laneIndex.get(row.lane) ?? { lane: row.lane, arms: 0, contrasts: 0 };
    entry.contrasts += 1;
    laneIndex.set(row.lane, entry);
  }
  const qcriRows = arms.length + contrasts.length;
  const qcriComplete = [...arms, ...contrasts].filter((row) => row.qcri.ok).length;
  const noise = {
    significant: contrasts.filter((row) => row.noise.state === 'significant').length,
    unresolved: contrasts.filter((row) => row.noise.state === 'unresolved').length,
    resolvedNull: contrasts.filter((row) => row.noise.state === 'resolved-null').length,
  };
  const usd = round4(sources.reduce((sum, source) => sum + source.cost.usd, 0));
  const cny = round4(sources.reduce((sum, source) => sum + source.cost.cny, 0));
  const calls = sources.reduce((sum, source) => sum + source.cost.calls, 0);
  const census: MatrixCensus = {
    lanes: [...laneIndex.values()].sort((left, right) => left.lane.localeCompare(right.lane)),
    rows: qcriRows,
    arms: arms.length,
    contrasts: contrasts.length,
    qcri: { rows: qcriRows, complete: qcriComplete, failed: qcriRows - qcriComplete },
    dimensions: dimensions.length,
    decisive: dimensions.filter((dimension) => dimension.decisive).length,
    declaredInert: dimensions.filter((dimension) => dimension.declaredInert).length,
    gaps: gaps.length,
    noise,
    cost: { usd, cny, calls },
  };
  return {
    schema: PUBLIC_MATRIX_SCHEMA,
    id,
    command,
    sources,
    census,
    arms,
    contrasts,
    dimensions,
    gaps,
  };
}

/** The summary line the command prints and the record can be read by at a glance. */
export function matrixLines(record: PublicMatrixRecord): readonly string[] {
  const c = record.census;
  return [
    `[matrix] ${record.id} arms=${String(c.arms)} contrasts=${String(c.contrasts)} ` +
      `qcri=${String(c.qcri.complete)}/${String(c.qcri.rows)} ` +
      `noise=${String(c.noise.significant)}/${String(c.noise.unresolved)}/${String(c.noise.resolvedNull)} ` +
      `dimensions=${String(c.decisive)}/${String(c.dimensions)} gaps=${String(c.gaps)} ` +
      `cost=$${String(c.cost.usd)} (CNY ${String(c.cost.cny)}) calls=${String(c.cost.calls)}`,
    ...record.contrasts.map(
      (row) =>
        `[matrix] ${row.id} delta=${row.deltaPp.toFixed(2)}pp ` +
        `[${row.ciLowPp.toFixed(2)}, ${row.ciHighPp.toFixed(2)}] p=${row.p.toFixed(4)} ` +
        `mde=${row.mdePp.toFixed(2)}pp ${row.verdict} noise=${row.noise.state}`,
    ),
  ];
}
