/**
 * The ALFWorld public submission package: a cross-model claim that can be published without a call.
 *
 * The matrix says which two ALFWorld contrasts are certified; the audit says what the traces actually
 * contained. This module publishes a row only when those two agree: the wins are recounted from the
 * audited episodes, the interval and verdict come from the certified public matrix, each backbone
 * carries its own Harness Card, every row is QCRI 9/9, and the price is the *arm's own* audited bill
 * divided by its games — not the whole reading's bill, which on the flash reading also pays for a
 * third arm that is not part of this claim.
 *
 * It deliberately emits no leaderboard rank. There is no pinned ALFWorld submission schema here like
 * the tau2 board has, so a package that invented a rank would be uncheckable. What it emits is the
 * accuracy × cost row, its paired interval, its harness and its raw trajectory reference: enough for
 * a reader to place it on any board that states its own metric and version.
 */
import { qcriCheck, verifyHarnessCard, type HarnessCard, type QcriReport } from './harness-card.js';
import { wilsonInterval } from './reproduction.js';
import { CNY_PER_USD, PUBLIC_MATRIX_SCHEMA, type CostLine, type NoiseMark, type PublicMatrixRecord } from './public-matrix.js';

export const ALFWORLD_SUBMISSION_SCHEMA = 'microglia.alfworld-submission/1';

/** The two certified cross-model BENEFIT rows of the r324 public matrix. */
export const SUBMISSION_ROWS = [
  { id: 'alfworld/kind+anyline-vs-none-anyline', model: 'deepseek-flash' },
  { id: 'alfworld/kind+anyline-vs-none-anyline@deepseek-v4-pro', model: 'deepseek-v4-pro' },
] as const;

export const CONTROL_ARM = 'none@anyline';
export const TREATMENT_ARM = 'always-in@kind+anyline';
export const SUBMISSION_METRIC = 'success@1';

export type SubmissionSource = {
  readonly path: string;
  readonly kind: 'public-matrix' | 'audit';
  readonly sha256: string;
};

type AuditCell = {
  readonly model: string;
  readonly arm: string;
  readonly games: number;
  readonly cost: { readonly usd: number; readonly calls: number };
  readonly episodes: readonly (readonly [string, string, boolean, number, number, boolean, boolean, string])[];
};

export type AuditLike = {
  readonly schema: string;
  readonly cells: readonly AuditCell[];
};

type ContrastLike = {
  readonly id: string;
  readonly lane: string;
  readonly model: string;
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
  readonly verdict: 'BENEFIT' | 'HARM' | 'UNRESOLVED';
  readonly noise: NoiseMark;
  readonly cost: CostLine;
  readonly card: HarnessCard;
  readonly rawTrajectoryRef: string;
  readonly qcri: QcriReport;
};

export type AlfworldSubmissionInput = {
  readonly id: string;
  readonly command: string;
  readonly sources: readonly SubmissionSource[];
  readonly matrix: PublicMatrixRecord;
  readonly audit: AuditLike;
};

export type PerGameCost = CostLine & {
  readonly usdPerGame: number;
  readonly cnyPerGame: number;
  readonly callsPerGame: number;
};

export type SubmissionArm = {
  readonly id: string;
  readonly model: string;
  readonly arm: string;
  readonly wins: number;
  readonly games: number;
  readonly successRatePct: number;
  readonly intervalPp: { readonly low: number; readonly high: number };
  readonly cost: PerGameCost;
  readonly cardHash: string;
  readonly command: string;
  readonly rawTrajectoryRef: string;
  readonly qcri: QcriReport;
};

export type SubmissionRow = {
  readonly id: string;
  readonly model: string;
  readonly metric: string;
  readonly baselineArm: string;
  readonly candidateArm: string;
  readonly baselineSuccessRatePct: number;
  readonly candidateSuccessRatePct: number;
  readonly deltaPp: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
  readonly p: number;
  readonly mdePp: number;
  readonly verdict: 'BENEFIT' | 'HARM' | 'UNRESOLVED';
  readonly noise: NoiseMark;
  readonly perGame: {
    readonly baselineUsdPerGame: number;
    readonly baselineCnyPerGame: number;
    readonly candidateUsdPerGame: number;
    readonly candidateCnyPerGame: number;
  };
  readonly cardHash: string;
  readonly command: string;
  readonly deployment: {
    readonly harness: 'open-source-self-hosted';
    readonly model: 'closed-source-api';
  };
  readonly rawTrajectoryRef: string;
  readonly qcri: QcriReport;
};

export type AlfworldSubmissionRecord = {
  readonly schema: typeof ALFWORLD_SUBMISSION_SCHEMA;
  readonly id: string;
  readonly command: string;
  readonly sources: readonly SubmissionSource[];
  readonly board: {
    readonly name: string;
    readonly metric: typeof SUBMISSION_METRIC;
    readonly scope: string;
    readonly officialSubmission: false;
  };
  readonly arms: readonly SubmissionArm[];
  readonly rows: readonly SubmissionRow[];
  readonly census: {
    readonly models: number;
    readonly arms: number;
    readonly rows: number;
    readonly qcri: { readonly rows: number; readonly complete: number };
    readonly usd: number;
    readonly cny: number;
    readonly calls: number;
  };
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function nonEmpty(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new RangeError(`${what} must be a non-empty string`);
  }
  return value.trim();
}

function validSources(value: unknown): readonly SubmissionSource[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new RangeError('sources must be a non-empty list');
  }
  const paths = new Set<string>();
  const kinds = new Set<string>();
  const sources = value.map((entry, index) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new RangeError(`sources[${String(index)}] must be an object`);
    }
    const record = entry as Record<string, unknown>;
    const path = nonEmpty(record['path'], `sources[${String(index)}].path`);
    const kind = nonEmpty(record['kind'], `sources[${String(index)}].kind`) as SubmissionSource['kind'];
    if (kind !== 'public-matrix' && kind !== 'audit') {
      throw new RangeError(`sources[${String(index)}].kind must be public-matrix or audit`);
    }
    const sha256 = nonEmpty(record['sha256'], `sources[${String(index)}].sha256`);
    if (!/^[0-9a-f]{64}$/.test(sha256)) {
      throw new RangeError(`sources[${String(index)}].sha256 must be 64 lowercase hex characters`);
    }
    if (paths.has(path)) throw new RangeError(`duplicate source path '${path}'`);
    paths.add(path);
    kinds.add(kind);
    return { path, kind, sha256 };
  });
  if (kinds.size !== 2) throw new RangeError('sources must carry one public-matrix and one audit');
  return sources;
}

function auditCells(raw: AuditLike): Map<string, AuditCell> {
  if (raw === null || typeof raw !== 'object' || raw.schema !== 'microglia.alfworld-audit/1') {
    throw new RangeError('audit is not an alfworld-audit record');
  }
  if (!Array.isArray(raw.cells) || raw.cells.length === 0) {
    throw new RangeError('audit cells must be a non-empty list');
  }
  const cells = new Map<string, AuditCell>();
  for (const cell of raw.cells) {
    const model = nonEmpty(cell?.model, 'audit cell model');
    const arm = nonEmpty(cell?.arm, 'audit cell arm');
    if (!Number.isInteger(cell.games) || cell.games < 1) {
      throw new RangeError(`${model}/${arm}: games must be a positive integer`);
    }
    if (!Array.isArray(cell.episodes)) {
      throw new RangeError(`${model}/${arm}: episodes must be a list`);
    }
    if (
      cell.cost === null ||
      typeof cell.cost !== 'object' ||
      !Number.isFinite(cell.cost.usd) ||
      cell.cost.usd < 0 ||
      !Number.isInteger(cell.cost.calls) ||
      cell.cost.calls < 1
    ) {
      throw new RangeError(`${model}/${arm}: cost must be a non-negative finite bill with positive calls`);
    }
    const key = `${model}\u0000${arm}`;
    if (cells.has(key)) throw new RangeError(`duplicate cell ${model}/${arm}`);
    cells.set(key, cell);
  }
  return cells;
}

function cellOf(cells: Map<string, AuditCell>, model: string, arm: string, games: number): AuditCell {
  const cell = cells.get(`${model}\u0000${arm}`);
  if (cell === undefined) throw new RangeError(`no cell for ${model}/${arm}`);
  if (cell.games !== games) {
    throw new RangeError(
      `${model}/${arm} audits ${String(cell.games)} games, the card sample says ${String(games)}`,
    );
  }
  if (cell.episodes.length !== games) {
    throw new RangeError(`${model}/${arm} carries ${String(cell.episodes.length)} episodes for ${String(games)} games`);
  }
  for (const episode of cell.episodes) {
    if (!Array.isArray(episode) || episode.length < 8 || typeof episode[2] !== 'boolean') {
      throw new RangeError(`${model}/${arm}: an episode has no won flag`);
    }
  }
  return cell;
}

function winsOf(cell: AuditCell): number {
  return cell.episodes.reduce((sum, episode) => sum + (episode[2] ? 1 : 0), 0);
}

function perGame(cell: AuditCell): PerGameCost {
  const usd = round(cell.cost.usd, 6);
  const cny = round(cell.cost.usd * CNY_PER_USD, 4);
  return {
    usd,
    cny,
    calls: cell.cost.calls,
    tasks: cell.games,
    usdPerGame: round(usd / cell.games, 6),
    cnyPerGame: round(cny / cell.games, 6),
    callsPerGame: round(cell.cost.calls / cell.games, 4),
  };
}

function armRow(
  model: string,
  arm: string,
  cell: AuditCell,
  card: HarnessCard,
  rawTrajectoryRef: string,
): SubmissionArm {
  const wins = winsOf(cell);
  const rate = wins / cell.games;
  const interval = wilsonInterval({ accuracy: rate, n: cell.games });
  const cost = perGame(cell);
  const qcri = qcriCheck({
    metric: SUBMISSION_METRIC,
    magnitude: rate,
    interval: { low: interval.low, high: interval.high },
    cost,
    card,
    rawTrajectoryRef: `${RAW_REF}#${model}/${arm}`,
  });
  return {
    id: `${model}/${arm}`,
    model,
    arm,
    wins,
    games: cell.games,
    successRatePct: round(rate * 100, 2),
    intervalPp: { low: round(interval.low * 100, 2), high: round(interval.high * 100, 2) },
    cost,
    cardHash: card.harnessHash,
    command: card.command,
    rawTrajectoryRef,
    qcri,
  };
}

const RAW_REF = 'eval/results/history/alfworld-audit-r324.json';

function contrastOf(matrix: PublicMatrixRecord, id: string, model: string): ContrastLike {
  const rows = matrix.contrasts.filter((row) => row.id === id);
  if (rows.length === 0) throw new RangeError(`missing contrast '${id}'`);
  const row = rows[0] as ContrastLike;
  if (row.model !== model) throw new RangeError(`${id}: model is '${String(row.model)}', expected '${model}'`);
  if (row.lane !== 'alfworld') throw new RangeError(`${id}: lane is not alfworld`);
  if (row.verdict !== 'BENEFIT') throw new RangeError(`${id}: only a BENEFIT row may be submitted`);
  if (row.noise?.state !== 'significant') throw new RangeError(`${id}: the row is not noise-significant`);
  if (!(row.deltaPp > 0) || !(row.ciLowPp > 0) || row.deltaPp < row.mdePp) {
    throw new RangeError(`${id}: the BENEFIT does not clear zero and its MDE`);
  }
  if (row.qcri === null || typeof row.qcri !== 'object' || row.qcri.ok !== true || row.qcri.passed !== 9) {
    throw new RangeError(`${id}: QCRI ${String(row.qcri?.passed)}/9 cannot be submitted`);
  }
  const card = row.card as HarnessCard;
  if (card === null || typeof card !== 'object') throw new RangeError(`${id}: no Harness Card`);
  if (card.lane !== 'alfworld') throw new RangeError(`${id}: card lane is not alfworld`);
  if (card.model !== model) throw new RangeError(`${id}: card model '${String(card.model)}' disagrees with '${model}'`);
  if (!Array.isArray(card.arms) || !card.arms.includes(TREATMENT_ARM) || !card.arms.includes(CONTROL_ARM)) {
    throw new RangeError(`${id}: card arms do not include both submitted arms`);
  }
  return row;
}

/** Build and audit the package; a row with a trace/card/bill disagreement is refused. */
export function buildAlfworldSubmission(input: AlfworldSubmissionInput): AlfworldSubmissionRecord {
  const id = nonEmpty(input.id, 'id');
  const command = nonEmpty(input.command, 'command');
  const sources = validSources(input.sources);
  if (input.matrix === null || typeof input.matrix !== 'object' || input.matrix.schema !== PUBLIC_MATRIX_SCHEMA) {
    throw new RangeError('matrix is not a microglia.public-matrix/1 record');
  }
  if (!Array.isArray(input.matrix.contrasts)) throw new RangeError('matrix contrasts must be a list');
  const observed = new Set(input.matrix.contrasts.map((row) => row.id));
  if (observed.size !== input.matrix.contrasts.length) {
    throw new RangeError('duplicate contrast id');
  }
  for (const expected of SUBMISSION_ROWS) {
    if (!observed.has(expected.id)) throw new RangeError(`missing contrast '${expected.id}'`);
  }
  const cells = auditCells(input.audit);
  const arms: SubmissionArm[] = [];
  const rows: SubmissionRow[] = [];
  for (const expected of SUBMISSION_ROWS) {
    const row = contrastOf(input.matrix, expected.id, expected.model);
    const card = row.card;
    const games = card.sample;
    const control = cellOf(cells, expected.model, CONTROL_ARM, games);
    const treatment = cellOf(cells, expected.model, TREATMENT_ARM, games);
    const controlWins = winsOf(control);
    const treatmentWins = winsOf(treatment);
    const controlRate = controlWins / games;
    const treatmentRate = treatmentWins / games;
    if (Math.abs(controlRate - row.baselineAccuracy) > 1e-9) {
      throw new RangeError(`${expected.id}: the trace has ${String(controlWins)} control wins, the matrix has ${String(row.baselineAccuracy)}`);
    }
    if (Math.abs(treatmentRate - row.candidateAccuracy) > 1e-9) {
      throw new RangeError(`${expected.id}: the trace has ${String(treatmentWins)} wins, the matrix has ${String(row.candidateAccuracy)}`);
    }
    const delta = round((treatmentRate - controlRate) * 100, 4);
    // The public matrix publishes deltas to two decimals; the audited ratio carries more.
    if (Math.abs(delta - row.deltaPp) > 0.01) {
      throw new RangeError(`${expected.id}: delta ${String(row.deltaPp)}pp does not follow from the audited success rates (${String(delta)}pp)`);
    }
    if (!verifyHarnessCard(card)) {
      throw new RangeError(`${expected.id}: the Harness Card hash does not recompute`);
    }
    const recomputed = qcriCheck({
      metric: row.metric,
      magnitude: row.deltaPp / 100,
      interval: { low: row.ciLowPp / 100, high: row.ciHighPp / 100 },
      cost: row.cost,
      card,
      rawTrajectoryRef: row.rawTrajectoryRef,
    });
    if (!recomputed.ok || JSON.stringify(recomputed) !== JSON.stringify(row.qcri)) {
      throw new RangeError(`${expected.id}: the stored QCRI report does not recompute`);
    }
    arms.push(armRow(expected.model, TREATMENT_ARM, treatment, card, row.rawTrajectoryRef));
    arms.push(armRow(expected.model, CONTROL_ARM, control, card, row.rawTrajectoryRef));
    const controlCost = perGame(control);
    const treatmentCost = perGame(treatment);
    rows.push({
      id: row.id,
      model: row.model,
      metric: row.metric,
      baselineArm: row.baselineArm,
      candidateArm: row.candidateArm,
      baselineSuccessRatePct: round(controlRate * 100, 2),
      candidateSuccessRatePct: round(treatmentRate * 100, 2),
      deltaPp: row.deltaPp,
      ciLowPp: row.ciLowPp,
      ciHighPp: row.ciHighPp,
      p: row.p,
      mdePp: row.mdePp,
      verdict: row.verdict,
      noise: row.noise,
      perGame: {
        baselineUsdPerGame: controlCost.usdPerGame,
        baselineCnyPerGame: controlCost.cnyPerGame,
        candidateUsdPerGame: treatmentCost.usdPerGame,
        candidateCnyPerGame: treatmentCost.cnyPerGame,
      },
      cardHash: card.harnessHash,
      command: card.command,
      deployment: { harness: 'open-source-self-hosted', model: 'closed-source-api' },
      rawTrajectoryRef: row.rawTrajectoryRef,
      qcri: row.qcri,
    });
  }
  if (new Set(rows.map((row) => row.cardHash)).size !== rows.length) {
    throw new RangeError('the backbones must carry separate Harness Cards');
  }
  if (new Set(rows.map((row) => row.command)).size !== rows.length) {
    throw new RangeError('the backbones must carry separate dispatch commands');
  }
  const usd = round(arms.reduce((sum, arm) => sum + arm.cost.usd, 0), 6);
  const cny = round(usd * CNY_PER_USD, 4);
  const calls = arms.reduce((sum, arm) => sum + arm.cost.calls, 0);
  return {
    schema: ALFWORLD_SUBMISSION_SCHEMA,
    id,
    command,
    sources,
    board: {
      name: 'alfworld/json_2.1.1 task success',
      metric: SUBMISSION_METRIC,
      scope: 'paired none@anyline -> always-in@kind+anyline, 274 games per backbone',
      officialSubmission: false,
    },
    arms,
    rows,
    census: {
      models: rows.length,
      arms: arms.length,
      rows: rows.length,
      qcri: { rows: arms.length + rows.length, complete: arms.length + rows.length },
      usd,
      cny,
      calls,
    },
    notes: [
      'The interval, p-value, MDE and verdict are the paired readings of the certified public matrix.',
      'Per-game cost is the audited arm bill divided by its 274 games; the flash reading also paid for a third arm that is not part of this package.',
      'Open-source self-hosted harness and closed-source DeepSeek API model are stated separately; no rank is claimed against a different harness.',
    ],
    limitations: [
      'No pinned ALFWorld board submission schema exists in this repository; the package is board-agnostic and not an official board entry.',
      'Temperature-zero model calls are not deterministic; one paired run per cell is reported without a repeated-seed variance estimate.',
      'No judge variance decomposition and no second-team rerun is included; execution scoring makes the judge variance zero on this lane.',
    ],
  };
}

/** Rebuild from the same sources and refuse a stored package that no longer follows them. */
export function checkAlfworldSubmission(
  record: AlfworldSubmissionRecord,
  input: AlfworldSubmissionInput,
): void {
  const fresh = buildAlfworldSubmission(input);
  if (JSON.stringify(fresh) !== JSON.stringify(record)) {
    throw new RangeError(`${input.id}: the submission package does not recompute from its sources`);
  }
}

/** The one-line census and one line per backbone, with the per-game price in both currencies. */
export function submissionLines(record: AlfworldSubmissionRecord): readonly string[] {
  const census = record.census;
  const models = [...new Set(record.rows.map((row) => row.model))];
  const header =
    `[alfworld-submission] ${record.id} models=${models.join(',')} arms=${String(census.arms)} ` +
    `rows=${String(census.rows)} qcri=${String(census.qcri.complete)}/${String(census.qcri.rows)} ` +
    `cost=$${census.usd.toFixed(4)} (CNY ${census.cny.toFixed(4)}) calls=${String(census.calls)}`;
  return [
    header,
    ...record.rows.map((row) => {
      // buildAlfworldSubmission emits one arm row per row arm, so both finds are guaranteed.
      const candidate = record.arms.find(
        (arm) => arm.model === row.model && arm.arm === row.candidateArm,
      )!;
      const interval = `[${row.ciLowPp.toFixed(2)}, ${row.ciHighPp.toFixed(2)}]`;
      return (
        `[alfworld-submission] ${row.model} ${row.candidateSuccessRatePct.toFixed(2)}% ` +
        `[${candidate.intervalPp.low.toFixed(2)}, ${candidate.intervalPp.high.toFixed(2)}] ` +
        `vs ${row.baselineSuccessRatePct.toFixed(2)}% delta=+${row.deltaPp.toFixed(2)}pp ${interval} ` +
        `p=${row.p.toFixed(4)} mde=${row.mdePp.toFixed(2)}pp ${row.verdict} ` +
        `$${row.perGame.candidateUsdPerGame.toFixed(4)}/game CNY ${row.perGame.candidateCnyPerGame.toFixed(4)}/game ` +
        `baseline=$${row.perGame.baselineUsdPerGame.toFixed(4)}/game card=${row.cardHash.slice(0, 12)}`
      );
    }),
  ];
}
