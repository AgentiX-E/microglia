/**
 * The Gain/Regression projection: a zero-call audit that splits one paired accuracy delta into the
 * two quantities an averaged success rate hides (WikiTrace, arXiv 2611.14320).
 *
 * Gain is the share of control-fail tasks that the memory arm rescues; Regression is the share of
 * control-win tasks that the memory arm breaks. Both are rates over their own eligible set, not
 * over all games: a backbone that only wins 16 control games and loses five of them under memory
 * carries a 31.25% Regression even while its overall net delta is a large positive BENEFIT. That is
 * the capability-band dependence a single +37.96pp row cannot show.
 *
 * Nothing here calls a model. The two arms' episodes are paired on gamefile, the win flips are
 * recounted from the audited trace rows, the net delta is required to equal the certified public
 * matrix delta, and the harm count is required to equal the audited harm block. For every broken
 * game the recovery curve of the memory arm's anomaly trace is recomputed with the same maximal-run
 * semantics as the audit, so the record says not just that memory hurt but whether the agent ever
 * escaped the loop it entered.
 */
import { wilsonInterval } from './reproduction.js';
import { PUBLIC_MATRIX_SCHEMA } from './public-matrix.js';

export const GAIN_REGRESSION_SCHEMA = 'microglia.gain-regression/1';
export const GAIN_REGRESSION_METRIC = 'gain-regression@success@1';
export const CONTROL_ARM = 'none@anyline';
export const TREATMENT_ARM = 'always-in@kind+anyline';
export const RECOVERY_KS = [1, 3, 5, 10] as const;

const Z95 = 1.959963984540054;

export type GainRegressionSource = {
  readonly path: string;
  readonly kind: 'audit' | 'public-matrix';
  readonly sha256: string;
};

/** One 8-field audited episode: [game, kind, won, steps, calls, budget_exhausted, truncated, trace]. */
type Episode = readonly [string, string, boolean, number, number, boolean, boolean, string];

type AuditCell = {
  readonly model: string;
  readonly arm: string;
  readonly games: number;
  readonly max_steps?: number;
  readonly episodes: readonly Episode[];
};

export type AuditLike = {
  readonly schema: string;
  readonly cells: readonly AuditCell[];
  readonly harm: Readonly<Record<string, { readonly harmed: number; readonly helped: number }>>;
};

export type CertifiedRow = {
  readonly model: string;
  readonly deltaPp: number;
  readonly verdict: 'BENEFIT' | 'HARM' | 'UNRESOLVED';
};

export type GainRegressionInput = {
  readonly id: string;
  readonly command: string;
  readonly sources: readonly GainRegressionSource[];
  readonly audit: AuditLike;
  readonly certified: readonly CertifiedRow[];
  readonly recoveryKs?: readonly number[];
};

export type Contingency = {
  readonly gain: number;
  readonly regression: number;
  readonly bothWin: number;
  readonly bothLose: number;
  readonly gainEligible: number;
  readonly regressionEligible: number;
};

export type RateWithInterval = {
  readonly count: number;
  readonly eligible: number;
  readonly ratePct: number;
  readonly ciLowPct: number;
  readonly ciHighPct: number;
};

export type RecoveryEntry = {
  readonly k: number;
  readonly recovered: number;
  readonly ratePct: number;
};

export type RecoveryBlock = {
  readonly anomalyEpisodes: number;
  readonly perK: readonly RecoveryEntry[];
};

export type HarmEndState = {
  readonly broken: number;
  readonly endedAtCap: number;
  readonly budgetExhausted: number;
  readonly envDone: number;
};

export type GainRegressionPair = {
  readonly model: string;
  readonly games: number;
  readonly metric: typeof GAIN_REGRESSION_METRIC;
  readonly contingency: Contingency;
  readonly gain: RateWithInterval;
  readonly regression: RateWithInterval;
  readonly netDeltaPp: number;
  readonly certifiedDeltaPp: number;
  readonly deltaGapPp: number;
  readonly harmBlockHarmed: number;
  readonly harmBlockHelped: number;
  readonly recovery: RecoveryBlock;
  readonly harmEndState: HarmEndState;
  readonly regressionKinds: Readonly<Record<string, number>>;
};

export type GainRegressionRecord = {
  readonly schema: typeof GAIN_REGRESSION_SCHEMA;
  readonly id: string;
  readonly command: string;
  readonly sources: readonly GainRegressionSource[];
  readonly metric: typeof GAIN_REGRESSION_METRIC;
  readonly recoveryKs: readonly number[];
  readonly pairs: readonly GainRegressionPair[];
  readonly census: {
    readonly models: number;
    readonly games: number;
    readonly gain: number;
    readonly regression: number;
    readonly discordant: number;
  };
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function nonEmpty(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new RangeError(`${what} must be a non-empty string`);
  return value;
}

function integer(value: unknown, what: string): number {
  if (!Number.isInteger(value) || (value as number) < 0) throw new RangeError(`${what} must be a non-negative integer`);
  return value as number;
}

function validSources(value: unknown): readonly GainRegressionSource[] {
  if (!Array.isArray(value) || value.length === 0) throw new RangeError('sources must be a non-empty list');
  const seenPaths = new Set<string>();
  const seenKinds = new Set<string>();
  return value.map((entry) => {
    if (entry === null || typeof entry !== 'object') throw new RangeError('a source is not an object');
    const fields = entry as Record<string, unknown>;
    const path = nonEmpty(fields.path, 'source path');
    const kind = fields.kind;
    if (kind !== 'audit' && kind !== 'public-matrix') throw new RangeError(`source kind '${String(kind)}' is not audit or public-matrix`);
    const sha256 = fields.sha256;
    if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) throw new RangeError('source sha256 is not a 64-hex digest');
    if (seenPaths.has(path)) throw new RangeError('duplicate source path');
    if (seenKinds.has(kind)) throw new RangeError('duplicate source kind');
    seenPaths.add(path);
    seenKinds.add(kind);
    return { path, kind, sha256 };
  });
}

function checkEpisode(raw: unknown): Episode {
  if (!Array.isArray(raw) || raw.length !== 8) throw new RangeError('an episode is not an 8-field row');
  if (typeof raw[0] !== 'string' || raw[0] === '') throw new RangeError('an episode carries no game');
  if (typeof raw[1] !== 'string' || raw[1] === '') throw new RangeError('an episode carries no kind');
  if (typeof raw[2] !== 'boolean') throw new RangeError('an episode won flag is not boolean');
  integer(raw[3], 'episode steps');
  integer(raw[4], 'episode calls');
  if (typeof raw[5] !== 'boolean' || typeof raw[6] !== 'boolean') throw new RangeError('an episode end flag is not boolean');
  if (typeof raw[7] !== 'string' || /[^01]/.test(raw[7])) throw new RangeError('an episode trace is not a string of 0 and 1');
  return raw as unknown as Episode;
}

function checkCell(raw: unknown): AuditCell {
  if (raw === null || typeof raw !== 'object') throw new RangeError('a cell is not an object');
  const cell = raw as AuditCell;
  nonEmpty(cell.model, 'cell model');
  nonEmpty(cell.arm, 'cell arm');
  integer(cell.games, 'cell games');
  if (!Array.isArray(cell.episodes)) throw new RangeError('a cell carries no episode list');
  for (const episode of cell.episodes) checkEpisode(episode);
  return cell as AuditCell;
}

/** Recovery of one maximal anomaly run, with the audit's `zero_index - start <= k` semantics. */
function recoveryOf(trace: string, ks: readonly number[]): { episodes: number; counts: Map<number, number> } {
  const counts = new Map<number, number>();
  for (const k of ks) counts.set(k, 0);
  let episodes = 0;
  let i = 0;
  const n = trace.length;
  while (i < n) {
    if (trace[i] === '1') {
      episodes += 1;
      const start = i;
      let j = -1;
      for (let cursor = start + 1; cursor < n; cursor += 1) {
        if (trace[cursor] === '0') {
          j = cursor;
          break;
        }
      }
      if (j !== -1) {
        for (const k of ks) if (j - start <= k) counts.set(k, (counts.get(k) ?? 0) + 1);
      }
      while (i < n && trace[i] === '1') i += 1;
    } else {
      i += 1;
    }
  }
  return { episodes, counts };
}

function validRecoveryKs(value: unknown): readonly number[] {
  const ks = value === undefined ? [...RECOVERY_KS] : value;
  if (!Array.isArray(ks) || ks.length === 0) throw new RangeError('recoveryKs must be a non-empty list');
  const seen = new Set<number>();
  for (const k of ks) {
    if (typeof k !== 'number' || !Number.isInteger(k) || k < 1) throw new RangeError('every recovery k must be a positive integer');
    if (seen.has(k)) throw new RangeError('recovery k values must be unique');
    seen.add(k);
  }
  return [...ks] as readonly number[];
}

function rate(count: number, eligible: number): RateWithInterval {
  if (eligible === 0) throw new RangeError('a rate has no eligible tasks');
  const interval = wilsonInterval({ accuracy: count / eligible, n: eligible }, Z95);
  return {
    count,
    eligible,
    ratePct: round((count / eligible) * 100, 4),
    ciLowPct: round(interval.low * 100, 4),
    ciHighPct: round(interval.high * 100, 4),
  };
}

function pairFor(
  model: string,
  cells: readonly AuditCell[],
  certified: readonly CertifiedRow[],
  harm: AuditLike['harm'],
  ks: readonly number[],
): GainRegressionPair {
  const mine = cells.filter((cell) => cell.model === model);
  if (mine.length !== 2) throw new RangeError(`${model}: expected two cells, found ${String(mine.length)}`);
  const treatment = mine.find((cell) => cell.arm === TREATMENT_ARM);
  const control = mine.find((cell) => cell.arm === CONTROL_ARM);
  if (treatment === undefined || control === undefined) throw new RangeError(`${model}: the pair must carry ${TREATMENT_ARM} and ${CONTROL_ARM}`);
  const games = treatment.games;
  if (control.games !== games) throw new RangeError(`${model}: the two arms do not carry the same game count`);
  if (treatment.episodes.length !== games || control.episodes.length !== games) {
    throw new RangeError(`${model}: the cell game count disagrees with the episode rows`);
  }
  const controlByGame = new Map<string, Episode>();
  for (const episode of control.episodes) {
    if (controlByGame.has(episode[0])) throw new RangeError(`${model}: duplicate control game '${episode[0]}'`);
    controlByGame.set(episode[0], episode);
  }
  const treatmentByGame = new Map<string, Episode>();
  for (const episode of treatment.episodes) {
    if (treatmentByGame.has(episode[0])) throw new RangeError(`${model}: duplicate treatment game '${episode[0]}'`);
    treatmentByGame.set(episode[0], episode);
  }
  // Duplicate games are already refused above and episodes.length === games was checked, so both
  // sets have the same size here; only the membership check can still fail.
  for (const game of treatmentByGame.keys()) {
    if (!controlByGame.has(game)) throw new RangeError(`${model}: the arms do not cover the same games`);
  }

  let gain = 0;
  let regression = 0;
  let bothWin = 0;
  let bothLose = 0;
  const broken: Episode[] = [];
  for (const [game, treated] of treatmentByGame) {
    const controlRow = controlByGame.get(game)!;
    const tWon = treated[2];
    const cWon = controlRow[2];
    if (cWon && !tWon) {
      regression += 1;
      broken.push(treated);
    } else if (!cWon && tWon) {
      gain += 1;
    } else if (cWon && tWon) {
      bothWin += 1;
    } else {
      bothLose += 1;
    }
  }
  // Every treatment game fell into exactly one of the four buckets, so the contingency
  // partitions `games` by construction; the two eligible sets therefore partition it too.
  const gainEligible = gain + bothLose;
  const regressionEligible = regression + bothWin;

  const certifiedRows = certified.filter((row) => row.model === model);
  if (certifiedRows.length === 0) throw new RangeError(`${model}: missing certified delta`);
  if (certifiedRows.length > 1) throw new RangeError(`${model}: duplicate certified delta`);
  const certifiedRow = certifiedRows[0] as CertifiedRow;
  if (certifiedRow.verdict !== 'BENEFIT') throw new RangeError(`${model}: only a BENEFIT may be projected`);
  const netDeltaPp = round(((gain - regression) / games) * 100, 4);
  const deltaGapPp = round(Math.abs(netDeltaPp - certifiedRow.deltaPp), 4);
  if (deltaGapPp > 0.01) {
    throw new RangeError(`${model}: net delta ${String(netDeltaPp)}pp disagrees with certified ${String(certifiedRow.deltaPp)}pp`);
  }

  const harmBlock = harm[model];
  if (harmBlock === null || typeof harmBlock !== 'object') throw new RangeError(`${model}: no audited harm block`);
  const harmBlockHarmed = integer(harmBlock.harmed, `${model} harm harmed`);
  const harmBlockHelped = integer(harmBlock.helped, `${model} harm helped`);
  if (harmBlockHarmed !== regression) throw new RangeError(`${model}: harm block harmed ${String(harmBlockHarmed)} disagrees with regression ${String(regression)}`);
  if (harmBlockHelped !== gain) throw new RangeError(`${model}: harm block helped ${String(harmBlockHelped)} disagrees with gain ${String(gain)}`);

  let anomalyEpisodes = 0;
  const totals = new Map<number, number>();
  for (const k of ks) totals.set(k, 0);
  const regressionKinds: Record<string, number> = {};
  let endedAtCap = 0;
  let budgetExhausted = 0;
  for (const episode of broken) {
    const recovered = recoveryOf(episode[7], ks);
    anomalyEpisodes += recovered.episodes;
    for (const k of ks) totals.set(k, totals.get(k)! + recovered.counts.get(k)!);
    regressionKinds[episode[1]] = (regressionKinds[episode[1]] ?? 0) + 1;
    if (episode[3] === 50) endedAtCap += 1;
    if (episode[5]) budgetExhausted += 1;
  }

  return {
    model,
    games,
    metric: GAIN_REGRESSION_METRIC,
    contingency: { gain, regression, bothWin, bothLose, gainEligible, regressionEligible },
    gain: rate(gain, gainEligible),
    regression: rate(regression, regressionEligible),
    netDeltaPp,
    certifiedDeltaPp: certifiedRow.deltaPp,
    deltaGapPp,
    harmBlockHarmed,
    harmBlockHelped,
    recovery: {
      anomalyEpisodes,
      perK: ks.map((k) => {
        const recovered = totals.get(k) as number;
        return {
          k,
          recovered,
          ratePct: anomalyEpisodes === 0 ? 0 : round((recovered / anomalyEpisodes) * 100, 4),
        };
      }),
    },
    harmEndState: {
      broken: broken.length,
      endedAtCap,
      budgetExhausted,
      envDone: broken.length - budgetExhausted,
    },
    regressionKinds: Object.fromEntries(Object.entries(regressionKinds).sort(([a], [b]) => a.localeCompare(b))),
  };
}

/** Build the projection; any trace/claim/harm disagreement is refused before a record is emitted. */
export function buildGainRegression(input: GainRegressionInput): GainRegressionRecord {
  const id = nonEmpty(input.id, 'id');
  const command = nonEmpty(input.command, 'command');
  const sources = validSources(input.sources);
  const ks = validRecoveryKs(input.recoveryKs);
  if (input.audit === null || typeof input.audit !== 'object' || input.audit.schema !== 'microglia.alfworld-audit/1') {
    throw new RangeError('audit is not a microglia.alfworld-audit/1 record');
  }
  if (!Array.isArray(input.audit.cells)) throw new RangeError('audit cells must be a list');
  const cells = input.audit.cells.map(checkCell);
  if (!Array.isArray(input.certified) || input.certified.length === 0) throw new RangeError('certified must be a non-empty list');
  const certifiedModels = new Set<string>();
  for (const row of input.certified) {
    if (row === null || typeof row !== 'object') throw new RangeError('a certified row is not an object');
    const model = nonEmpty(row.model, 'certified model');
    if (certifiedModels.has(model)) throw new RangeError('duplicate certified model');
    certifiedModels.add(model);
    if (typeof row.deltaPp !== 'number' || !Number.isFinite(row.deltaPp)) throw new RangeError(`${model}: certified delta is not a number`);
    if (row.verdict !== 'BENEFIT' && row.verdict !== 'HARM' && row.verdict !== 'UNRESOLVED') {
      throw new RangeError(`${model}: certified verdict is not a verdict`);
    }
  }
  const models = [...new Set(cells.map((cell) => cell.model))];
  if (models.length === 0) throw new RangeError('no models in the audit');
  if (models.length !== certifiedModels.size) throw new RangeError('the audit models and certified models disagree');
  for (const model of models) {
    if (!certifiedModels.has(model)) throw new RangeError(`missing certified delta for ${model}`);
  }
  const harm = input.audit.harm;
  if (harm === null || typeof harm !== 'object') throw new RangeError('audit harm block is not an object');
  const pairs = models.map((model) => pairFor(model, cells, input.certified, harm, ks));
  return {
    schema: GAIN_REGRESSION_SCHEMA,
    id,
    command,
    sources,
    metric: GAIN_REGRESSION_METRIC,
    recoveryKs: ks,
    pairs,
    census: {
      models: pairs.length,
      games: pairs.reduce((sum, pair) => sum + pair.games, 0),
      gain: pairs.reduce((sum, pair) => sum + pair.gain.count, 0),
      regression: pairs.reduce((sum, pair) => sum + pair.regression.count, 0),
      discordant: pairs.reduce((sum, pair) => sum + pair.gain.count + pair.regression.count, 0),
    },
    notes: [
      'Gain is the rescued share of control-fail tasks; Regression is the broken share of control-win tasks; each is a rate over its own eligible set, not over all games.',
      'The net delta (gain - regression) / games is required to equal the certified public matrix delta within 0.01 pp, and each harm count is required to equal the audited harm block.',
      'Recovery of every broken game recomputes the memory arm anomaly trace with the maximal-run semantics of the audit, so a regression row also reports whether the agent escaped the loop.',
    ],
    limitations: [
      `Recovery uses the fixed step cap of ${String(50)} and the fixed window set ${ks.map((k) => String(k)).join(',')}; traces are archived, not re-simulated.`,
      'No model calls, no judge variance, and no second-team rerun; execution scoring makes judge variance zero on this lane but temperature-zero calls are not deterministic.',
      `The projection consumes the audit schema microglia.alfworld-audit/1 and the public matrix schema ${PUBLIC_MATRIX_SCHEMA}; a board rank is not claimed.`,
    ],
  };
}

/** Rebuild from the same sources and refuse a stored projection that no longer follows them. */
export function checkGainRegression(record: GainRegressionRecord, input: GainRegressionInput): void {
  if (record === null || typeof record !== 'object' || record.schema !== GAIN_REGRESSION_SCHEMA) {
    throw new RangeError('record is not a microglia.gain-regression/1 record');
  }
  const fresh = buildGainRegression(input);
  if (JSON.stringify(fresh) !== JSON.stringify(record)) {
    throw new RangeError(`${input.id}: the projection does not recompute from its sources`);
  }
}

/** The census line and one Gain/Regression line per model. */
export function gainRegressionLines(record: GainRegressionRecord): readonly string[] {
  const census = record.census;
  const models = record.pairs.map((pair) => pair.model).join(',');
  const header =
    `[gain-regression] ${record.id} models=${models} games=${String(census.games)} ` +
    `gain=${String(census.gain)} regression=${String(census.regression)} discordant=${String(census.discordant)}`;
  return [
    header,
    ...record.pairs.map((pair) => {
      const at10 = pair.recovery.perK.find((entry) => entry.k === 10);
      const recovered = at10 === undefined ? 0 : at10.recovered;
      return (
        `[gain-regression] ${pair.model} Gain=${pair.gain.ratePct.toFixed(2)}% ` +
        `(${String(pair.gain.count)}/${String(pair.gain.eligible)}) ` +
        `[${pair.gain.ciLowPct.toFixed(2)}, ${pair.gain.ciHighPct.toFixed(2)}] ` +
        `Regression=${pair.regression.ratePct.toFixed(2)}% ` +
        `(${String(pair.regression.count)}/${String(pair.regression.eligible)}) ` +
        `[${pair.regression.ciLowPct.toFixed(2)}, ${pair.regression.ciHighPct.toFixed(2)}] ` +
        `net=${pair.netDeltaPp.toFixed(2)}pp gap=${pair.deltaGapPp.toFixed(2)}pp ` +
        `recovery@10=${String(recovered)}/${String(pair.recovery.anomalyEpisodes)} ` +
        `harm(cap=${String(pair.harmEndState.endedAtCap)} exhausted=${String(pair.harmEndState.budgetExhausted)})`
      );
    }),
  ];
}
