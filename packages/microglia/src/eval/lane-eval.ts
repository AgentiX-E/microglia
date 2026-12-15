/**
 * The offline three-lane evaluation report (`microglia eval`).
 *
 * Gate one of the implementation plan asks a concrete question: with no network and no provider
 * key, can the evaluation command walk the three committed lanes — τ² retail, BIRD dev and
 * ALFWorld — and print each lane's Harness Card together with its paired intervals? This module
 * answers it from the public-matrix record, which is itself rebuilt byte-for-byte from the lane
 * sources by `pnpm eval:public-matrix -- --check`.
 *
 * The report is not a pretty-printer over trusted JSON. Every row is re-audited before it is
 * printed: the Harness Card hash has to recompute, the nine QCRI items have to pass again from the
 * row's own fields, a lane without a paired interval is refused rather than shown as a card-only
 * lane, the three required lanes have to be present, and the census cost has to equal the bill
 * summed from the source list. A record that was hand-edited after it was written fails here, and
 * the exit code is the report.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { qcriCheck, verifyHarnessCard, type HarnessCard } from './harness-card.js';
import {
  PUBLIC_MATRIX_SCHEMA,
  type CostLine,
  type MatrixArmRow,
  type MatrixContrastRow,
  type NoiseMark,
  type PublicMatrixRecord,
} from './public-matrix.js';

export const LANE_EVAL_SCHEMA = 'microglia.lane-eval/1';

/** The three lanes gate one names, in the order the report prints them. */
export const REQUIRED_LANES = ['tau2-retail', 'bird-dev', 'alfworld'] as const;

export type RequiredLane = (typeof REQUIRED_LANES)[number];

export type LaneInterval = {
  readonly id: string;
  readonly contrast: string;
  readonly baselineArm: string;
  readonly candidateArm: string;
  readonly deltaPp: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
  readonly p: number;
  readonly mdePp: number;
  readonly verdict: string;
  readonly noise: NoiseMark;
  readonly cost: CostLine;
  readonly harnessHash: string;
};

export type LaneEvalLane = {
  readonly lane: RequiredLane;
  readonly arms: number;
  readonly contrasts: number;
  readonly rows: number;
  readonly cards: readonly HarnessCard[];
  readonly intervals: readonly LaneInterval[];
  readonly qcri: { readonly rows: number; readonly complete: number };
};

export type LaneEvalReport = {
  readonly schema: typeof LANE_EVAL_SCHEMA;
  readonly id: string;
  readonly lanes: readonly LaneEvalLane[];
  readonly totals: {
    readonly lanes: number;
    readonly arms: number;
    readonly contrasts: number;
    readonly cards: number;
    readonly qcriRows: number;
    readonly qcriComplete: number;
  };
  readonly cost: { readonly usd: number; readonly cny: number; readonly calls: number };
};

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function auditRow(row: MatrixArmRow | MatrixContrastRow, kind: 'arm' | 'contrast'): void {
  if (!verifyHarnessCard(row.card)) {
    throw new RangeError(`${row.id}: Harness Card hash does not recompute`);
  }
  const report = qcriCheck({
    metric: row.metric,
    magnitude: kind === 'arm' ? (row as MatrixArmRow).accuracy : (row as MatrixContrastRow).deltaPp,
    interval:
      kind === 'arm'
        ? (row as MatrixArmRow).interval
        : { low: (row as MatrixContrastRow).ciLowPp, high: (row as MatrixContrastRow).ciHighPp },
    cost: row.cost,
    card: row.card,
    rawTrajectoryRef: row.rawTrajectoryRef,
  });
  if (!report.ok) {
    const named = report.issues.map((issue) => `${issue.field}: ${issue.reason}`).join('; ');
    throw new RangeError(`${row.id}: QCRI ${String(report.passed)}/${String(report.of)} (${named})`);
  }
  if (kind === 'arm') {
    const arm = row as MatrixArmRow;
    if (!Number.isFinite(arm.accuracy) || arm.accuracy < 0 || arm.accuracy > 1) {
      throw new RangeError(`${arm.id}: accuracy must be a fraction in [0, 1]`);
    }
    if (!Number.isInteger(arm.n) || arm.n < 1) {
      throw new RangeError(`${arm.id}: n must be a positive integer`);
    }
  } else {
    const contrast = row as MatrixContrastRow;
    if (!Number.isFinite(contrast.p) || contrast.p < 0 || contrast.p > 1) {
      throw new RangeError(`${contrast.id}: p must be a probability in [0, 1]`);
    }
    if (!Number.isFinite(contrast.mdePp) || contrast.mdePp <= 0) {
      throw new RangeError(`${contrast.id}: mdePp must be a positive finite number`);
    }
    if (!['BENEFIT', 'HARM', 'UNRESOLVED'].includes(contrast.verdict)) {
      throw new RangeError(`${contrast.id}: unknown verdict '${String(contrast.verdict)}'`);
    }
    const state = contrast.noise?.state;
    if (!['significant', 'unresolved', 'resolved-null'].includes(state)) {
      throw new RangeError(`${contrast.id}: unknown noise state '${String(state)}'`);
    }
  }
}

/** Audit a public-matrix record and project it into the three-lane offline report. */
export function evaluateLanes(record: PublicMatrixRecord): LaneEvalReport {
  if (
    record === null ||
    typeof record !== 'object' ||
    Array.isArray(record) ||
    (record as { schema?: unknown }).schema !== PUBLIC_MATRIX_SCHEMA
  ) {
    throw new RangeError(`not a ${PUBLIC_MATRIX_SCHEMA} record`);
  }
  if (!Array.isArray(record.arms) || !Array.isArray(record.contrasts)) {
    throw new RangeError('matrix record has no arms and contrasts lists');
  }
  if (!Array.isArray(record.sources) || record.sources.length === 0) {
    throw new RangeError('matrix record has no source bills');
  }
  const totalRows = record.arms.length + record.contrasts.length;
  const census = record.census as
    | { rows?: unknown; qcri?: { rows?: unknown; complete?: unknown }; cost?: { usd?: unknown; cny?: unknown; calls?: unknown } }
    | undefined;
  if (
    census === undefined ||
    census.rows !== totalRows ||
    census.qcri?.rows !== totalRows ||
    census.qcri?.complete !== totalRows
  ) {
    throw new RangeError('census does not match the matrix rows');
  }
  const usd = round4(record.sources.reduce((sum, source) => sum + source.cost.usd, 0));
  const cny = round4(record.sources.reduce((sum, source) => sum + source.cost.cny, 0));
  const calls = record.sources.reduce((sum, source) => sum + source.cost.calls, 0);
  if (census.cost?.usd !== usd || census.cost?.cny !== cny || census.cost?.calls !== calls) {
    throw new RangeError('census cost disagrees with the source bills');
  }

  for (const row of record.arms) auditRow(row, 'arm');
  for (const row of record.contrasts) auditRow(row, 'contrast');

  const present = new Set<string>([
    ...record.arms.map((row) => row.lane),
    ...record.contrasts.map((row) => row.lane),
  ]);
  const missing = REQUIRED_LANES.filter((lane) => !present.has(lane));
  if (missing.length > 0) {
    throw new RangeError(`the record is missing required lane(s): ${missing.join(', ')}`);
  }

  const lanes: LaneEvalLane[] = [];
  let armsTotal = 0;
  let contrastsTotal = 0;
  let cardsTotal = 0;
  for (const lane of REQUIRED_LANES) {
    const armRows = record.arms.filter((row) => row.lane === lane);
    const contrastRows = record.contrasts.filter((row) => row.lane === lane);
    if (contrastRows.length === 0) {
      throw new RangeError(`lane '${lane}' has no paired interval`);
    }
    const cards = new Map<string, HarnessCard>();
    for (const row of [...armRows, ...contrastRows]) cards.set(row.card.harnessHash, row.card);
    const intervals: LaneInterval[] = contrastRows.map((row) => ({
      id: row.id,
      contrast: row.contrast,
      baselineArm: row.baselineArm,
      candidateArm: row.candidateArm,
      deltaPp: row.deltaPp,
      ciLowPp: row.ciLowPp,
      ciHighPp: row.ciHighPp,
      p: row.p,
      mdePp: row.mdePp,
      verdict: row.verdict,
      noise: row.noise,
      cost: row.cost,
      harnessHash: row.card.harnessHash,
    }));
    const rows = armRows.length + contrastRows.length;
    lanes.push({
      lane,
      arms: armRows.length,
      contrasts: contrastRows.length,
      rows,
      cards: [...cards.values()],
      intervals,
      qcri: { rows, complete: rows },
    });
    armsTotal += armRows.length;
    contrastsTotal += contrastRows.length;
    cardsTotal += cards.size;
  }
  return {
    schema: LANE_EVAL_SCHEMA,
    id: record.id,
    lanes,
    totals: {
      lanes: lanes.length,
      arms: armsTotal,
      contrasts: contrastsTotal,
      cards: cardsTotal,
      qcriRows: totalRows,
      qcriComplete: totalRows,
    },
    cost: { usd, cny, calls },
  };
}

function signedPp(value: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}pp`;
}

/** The report as lines: per lane its cards, then each paired interval. */
export function laneEvalLines(report: LaneEvalReport): string[] {
  const lines: string[] = [];
  lines.push(
    `[eval] ${report.id} lanes=${String(report.totals.lanes)} arms=${String(report.totals.arms)} ` +
      `contrasts=${String(report.totals.contrasts)} cards=${String(report.totals.cards)} ` +
      `qcri=${String(report.totals.qcriComplete)}/${String(report.totals.qcriRows)} ` +
      `cost=$${String(report.cost.usd)} (CNY ${String(report.cost.cny)}) calls=${String(report.cost.calls)}`,
  );
  for (const lane of report.lanes) {
    lines.push(
      `[eval] lane ${lane.lane} arms=${String(lane.arms)} contrasts=${String(lane.contrasts)} ` +
        `cards=${String(lane.cards.length)} qcri=${String(lane.qcri.complete)}/${String(lane.qcri.rows)}`,
    );
    for (const card of lane.cards) {
      const temperature = card.sampling.temperature === null ? 'default' : String(card.sampling.temperature);
      const seed = card.sampling.seed === null ? 'none' : String(card.sampling.seed);
      const k = card.sampling.k === null ? '-' : String(card.sampling.k);
      lines.push(
        `[eval]   card ${card.harnessHash} ${card.benchmark} dataset=${card.datasetVersion} ` +
          `sample=${String(card.sample)} model=${card.model} scorer=${card.scorer.kind}/${card.scorer.version} ` +
          `judge=${card.judge.kind} temp=${temperature} seed=${seed} trials=${String(card.sampling.trials)} k=${k} ` +
          `memory=${card.memoryLayer === null ? 'none' : card.memoryLayer}`,
      );
    }
    for (const interval of lane.intervals) {
      lines.push(
        `[eval]   paired ${interval.id} ${interval.baselineArm}->${interval.candidateArm} ` +
          `delta=${signedPp(interval.deltaPp)} [${interval.ciLowPp.toFixed(2)}, ${interval.ciHighPp.toFixed(2)}] ` +
          `p=${interval.p.toFixed(4)} mde=${interval.mdePp.toFixed(2)}pp ${interval.verdict} ` +
          `noise=${interval.noise.state}`,
      );
    }
  }
  return lines;
}

export type CliIo = {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
  readonly resultDir: string;
};

export const MICROGLIA_CLI_USAGE = 'usage: microglia eval [--record <name>]';
export const DEFAULT_EVAL_RECORD = 'poc-public-matrix-r317';

/** The `microglia eval` command: read one record, audit it, print the lanes. */
export function runCli(argv: readonly string[], io: CliIo): number {
  const command = argv[0];
  if (command !== 'eval') {
    io.err(MICROGLIA_CLI_USAGE);
    return 1;
  }
  let name = DEFAULT_EVAL_RECORD;
  const rest = argv.slice(1);
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index] as string;
    if (arg === '--help' || arg === '-h') {
      io.out(MICROGLIA_CLI_USAGE);
      return 0;
    }
    if (arg === '--record') {
      const value = rest[index + 1];
      if (value === undefined || value === '' || value.startsWith('--')) {
        io.err('microglia eval: --record needs a name');
        return 1;
      }
      name = value;
      index += 1;
      continue;
    }
    io.err(`microglia eval: unknown argument '${arg}'`);
    io.err(MICROGLIA_CLI_USAGE);
    return 1;
  }
  const path = join(io.resultDir, `${name}.json`);
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    io.err(`microglia eval: no record at ${path}`);
    return 1;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    io.err(`microglia eval: '${path}' is not JSON`);
    return 1;
  }
  let report: LaneEvalReport;
  try {
    report = evaluateLanes(parsed as PublicMatrixRecord);
  } catch (error) {
    io.err(`microglia eval: ${(error as Error).message}`);
    return 1;
  }
  for (const line of laneEvalLines(report)) io.out(line);
  return 0;
}
