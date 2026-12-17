/**
 * R341 — replay the production causal gate over a REAL adversarial memory sub-leaderboard, and
 * decide whether its net gain clears the lane's measured noise floor.
 *
 * ## The claim this audits (standing directive 8: memory harms by how it is used)
 *
 * R340 put three negative-effect gates on one runnable product decision path, but its proof was a
 * teaching fixture. This module is the first time that causal selection arithmetic is replayed over
 * the project's own REAL paid memory-vs-no-memory reading: R323 ran 274 paired ALFWorld games on
 * deepseek-v4-pro ($4.5823), and the committed artefact localises every control-only loss (a game
 * the no-memory arm won and the memory arm lost) to one task kind, `examine`, which also carries the
 * lowest paired gain. This is the same useful/irrelevant/harmful structure CAUSAL-LOCOMO scores,
 * reproduced inside our own workload — an analogous offline sub-leaderboard, not a published rank.
 *
 *   - Selection signal is paired gain g only. The causal gate keeps kinds with g >= tauGain and
 *     ranks the top-K by g (ties by id). It NEVER reads the harm label (controlOnly).
 *   - Ground-truth harm is controlOnly > 0, read only to GRADE the verdict, never to select.
 *   - always-in injects every kind; causal-gated injects only the selected kinds. The verdict asks:
 *       did the gate drop the harm, keep the clean gain, and is the net gain larger than noise?
 *
 * ## Noise-aware decision (WikiTrace regression-to-noise, arXiv 2611.14320)
 *
 * A net gain is only real if it clears the lane's own run-to-run noise floor. The committed numbers
 * come from two real artefacts: the gain-regression record (netDeltaPp / regression rate) and the
 * four-replicate noise-floor record (meanDetectablePp / meanFlipRate). Two explicit comparisons:
 *
 *   netGainExceedsNoise  netDeltaPp > meanDetectablePp   (gain is bigger than the smallest detectable difference)
 *   regressionBelowNoise regressionRatePct/100 <= meanFlipRate  (harm rate is under random flip noise)
 *
 * ## Falsifiability
 *
 * Eight verdicts are derived from the fixture, never hard-coded; each has a perturbing input that
 * flips it (and flips replicationVerified with it). Published CAUSAL-LOCOMO/MINTEval numbers live in
 * a reference field and never decide a verdict. No model, embedding or network call is made.
 */
import { createHash } from 'node:crypto';
import { passesGain } from './causal-harm-replay.js';

export const ADVERSARIAL_SUBLEADERBOARD_REPLAY_SCHEMA = 'microglia.adversarial-subleaderboard-replay/1';
export const ADVERSARIAL_SUBLEADERBOARD_REPLAY_METRIC = 'adversarial-subleaderboard-replay@r323-causal-locomo-analog@1';

export type SubleaderboardKind = {
  readonly id: string;
  readonly pairedDelta: number;
  readonly games: number;
  readonly controlOnly: number;
  readonly treatmentOnly: number;
};
export type AlwaysInReading = {
  readonly games: number;
  readonly controlOnly: number;
  readonly treatmentOnly: number;
  readonly netDeltaPp: number;
  readonly regressionRatePct: number;
  readonly gainRatePct: number;
  readonly harmBlockHarmed: number;
  readonly harmBlockHelped: number;
};
export type NoiseReading = {
  readonly replicates: number;
  readonly tasks: number;
  readonly meanFlipRate: number;
  readonly maxFlipRate: number;
  readonly meanAbsDeltaPp: number;
  readonly meanDetectablePp: number;
};
export type AdversarialSubleaderboardConfig = {
  readonly tauGain: number;
  readonly topK: number;
  readonly minCleanGainSum: number;
  readonly minGainRetention: number;
};
export type AdversarialSubleaderboardInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly papers: readonly string[];
    readonly reported: Record<string, unknown>;
  };
  readonly config: AdversarialSubleaderboardConfig;
  readonly alwaysIn: AlwaysInReading;
  readonly noise: NoiseReading;
  readonly kinds: readonly SubleaderboardKind[];
};

export type KindReplayReading = {
  readonly id: string;
  readonly pairedDelta: number;
  readonly controlOnly: number;
  readonly passedGain: boolean;
  readonly selected: boolean;
};
export type SubleaderboardVerdict = {
  readonly harmIsLowGain: boolean;
  readonly causalExcludesHarm: boolean;
  readonly alwaysInAdmitsHarm: boolean;
  readonly cleanGainPreserved: boolean;
  readonly gainRetained: boolean;
  readonly netGainExceedsNoise: boolean;
  readonly regressionBelowNoise: boolean;
  readonly replicationVerified: boolean;
};
export type SubleaderboardTotals = {
  readonly selectedIds: readonly string[];
  readonly droppedIds: readonly string[];
  readonly harmKinds: readonly string[];
  readonly selectedGainSum: number;
  readonly totalGainSum: number;
  readonly gainRetention: number;
  readonly gatedControlOnly: number;
  readonly alwaysInControlOnly: number;
  readonly netGainMarginPp: number;
  readonly regressionMargin: number;
};
export type AdversarialSubleaderboardRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: AdversarialSubleaderboardConfig;
  readonly kinds: readonly KindReplayReading[];
  readonly totals: SubleaderboardTotals;
  readonly verdict: SubleaderboardVerdict;
  readonly dimensions: readonly { readonly name: string; readonly status: 'comparable' | 'not-comparable'; readonly reason: string }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export function round4(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}
export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new RangeError(`${label} must be a finite number`);
  return value;
}
function nonNegInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) throw new RangeError(`${label} must be a non-negative integer`);
  return value;
}
function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}
function rate(value: unknown, label: string): number {
  const v = finite(value, label);
  if (v < 0 || v > 1) throw new RangeError(`${label} must be in [0,1]`);
  return v;
}

/** A net gain is real only when it clears the lane's smallest detectable difference. */
export function netGainExceedsNoise(netDeltaPp: number, meanDetectablePp: number): boolean {
  return round4(netDeltaPp) > round4(meanDetectablePp);
}
/** The harm rate must sit under the lane's random flip rate (regression-to-noise, WikiTrace). */
export function regressionBelowNoise(regressionRatePct: number, meanFlipRate: number): boolean {
  return round4(regressionRatePct / 100) <= round4(meanFlipRate);
}
/** Fraction of the total clean gain retained after the gate drops low-gain kinds. */
export function gainRetention(selectedGainSum: number, totalGainSum: number): number {
  if (!(totalGainSum > 0)) throw new RangeError('totalGainSum must be positive');
  return round4(selectedGainSum / totalGainSum);
}

function validateInput(input: AdversarialSubleaderboardInput): void {
  if (input.schema !== ADVERSARIAL_SUBLEADERBOARD_REPLAY_SCHEMA) throw new RangeError('schema mismatch');
  nonEmpty(input.source.path, 'source.path');
  if (!/^[0-9a-f]{64}$/.test(input.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  if (!Array.isArray(input.kinds) || input.kinds.length === 0) throw new RangeError('kinds must not be empty');
  const c = input.config;
  finite(c.tauGain, 'tauGain');
  const k = nonNegInt(c.topK, 'topK');
  if (!(k > 0)) throw new RangeError('topK must be positive');
  if (k > input.kinds.length) throw new RangeError('topK must not exceed kinds length');
  if (!(c.minCleanGainSum > 0)) throw new RangeError('minCleanGainSum must be positive');
  rate(c.minGainRetention, 'minGainRetention');
  const a = input.alwaysIn;
  nonNegInt(a.games, 'alwaysIn.games');
  nonNegInt(a.controlOnly, 'alwaysIn.controlOnly');
  nonNegInt(a.treatmentOnly, 'alwaysIn.treatmentOnly');
  finite(a.netDeltaPp, 'alwaysIn.netDeltaPp');
  finite(a.regressionRatePct, 'alwaysIn.regressionRatePct');
  finite(a.gainRatePct, 'alwaysIn.gainRatePct');
  nonNegInt(a.harmBlockHarmed, 'alwaysIn.harmBlockHarmed');
  nonNegInt(a.harmBlockHelped, 'alwaysIn.harmBlockHelped');
  const n = input.noise;
  nonNegInt(n.replicates, 'noise.replicates');
  nonNegInt(n.tasks, 'noise.tasks');
  rate(n.meanFlipRate, 'noise.meanFlipRate');
  rate(n.maxFlipRate, 'noise.maxFlipRate');
  finite(n.meanAbsDeltaPp, 'noise.meanAbsDeltaPp');
  finite(n.meanDetectablePp, 'noise.meanDetectablePp');
  const ids = new Set<string>();
  for (const item of input.kinds) {
    nonEmpty(item.id, 'kind id must be a non-empty string');
    if (ids.has(item.id)) throw new RangeError('duplicate kind id');
    ids.add(item.id);
    finite(item.pairedDelta, 'pairedDelta');
    const games = nonNegInt(item.games, 'games');
    if (!(games > 0)) throw new RangeError('games must be positive');
    nonNegInt(item.controlOnly, 'controlOnly');
    nonNegInt(item.treatmentOnly, 'treatmentOnly');
    if (item.controlOnly > games || item.treatmentOnly > games) throw new RangeError('discordant wins cannot exceed games');
  }
}

/** Ids ranked by paired gain, descending, ties by id — the same rule as R338/R339. */
function rankByGain(items: readonly KindReplayReading[]): string[] {
  return [...items]
    .sort((a, b) => {
      const diff = b.pairedDelta - a.pairedDelta;
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    })
    .map((item) => item.id);
}

export function buildAdversarialSubleaderboardReplay(input: AdversarialSubleaderboardInput): AdversarialSubleaderboardRecord {
  validateInput(input);
  const c = input.config;
  const readings: KindReplayReading[] = input.kinds.map((item) => ({
    id: item.id,
    pairedDelta: round4(item.pairedDelta),
    controlOnly: item.controlOnly,
    passedGain: passesGain(item.pairedDelta, c.tauGain),
    selected: false,
  }));
  const byId = (id: string): KindReplayReading => readings.find((r) => r.id === id)!;
  const ranked = rankByGain(readings);
  const selectedIds = ranked.slice(0, c.topK);
  const droppedIds = ranked.slice(c.topK);
  const selectedSet = new Set(selectedIds);
  const kinds = readings
    .map((r) => ({ ...r, selected: selectedSet.has(r.id) }))
    .sort((a, b) => a.id.localeCompare(b.id));

  const harmKinds = input.kinds.filter((item) => item.controlOnly > 0).map((item) => item.id).sort();
  const lowestGainId = ranked[ranked.length - 1]!;
  const selectedGainSum = round4(selectedIds.reduce((s, id) => s + byId(id).pairedDelta, 0));
  const totalGainSum = round4(input.kinds.reduce((s, item) => s + item.pairedDelta, 0));
  const retention = gainRetention(selectedGainSum, totalGainSum);
  const gatedControlOnly = selectedIds.reduce((s, id) => s + byId(id).controlOnly, 0);
  const alwaysInControlOnly = input.alwaysIn.controlOnly;

  const harmIsLowGain =
    harmKinds.length > 0 && harmKinds.every((id) => byId(id).pairedDelta <= byId(lowestGainId).pairedDelta + 1e-12);
  const causalExcludesHarm = gatedControlOnly === 0;
  const alwaysInAdmitsHarm = alwaysInControlOnly > 0;
  const cleanGainPreserved = selectedGainSum >= c.minCleanGainSum;
  const gainRetained = retention >= c.minGainRetention;
  const netGainExceeds = netGainExceedsNoise(input.alwaysIn.netDeltaPp, input.noise.meanDetectablePp);
  const regressionBelow = regressionBelowNoise(input.alwaysIn.regressionRatePct, input.noise.meanFlipRate);
  const verdict: SubleaderboardVerdict = {
    harmIsLowGain,
    causalExcludesHarm,
    alwaysInAdmitsHarm,
    cleanGainPreserved,
    gainRetained,
    netGainExceedsNoise: netGainExceeds,
    regressionBelowNoise: regressionBelow,
    replicationVerified:
      harmIsLowGain && causalExcludesHarm && alwaysInAdmitsHarm && cleanGainPreserved &&
      gainRetained && netGainExceeds && regressionBelow,
  };

  return {
    schema: ADVERSARIAL_SUBLEADERBOARD_REPLAY_SCHEMA,
    metric: input.metric ?? ADVERSARIAL_SUBLEADERBOARD_REPLAY_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: c,
    kinds,
    totals: {
      selectedIds,
      droppedIds,
      harmKinds,
      selectedGainSum,
      totalGainSum,
      gainRetention: retention,
      gatedControlOnly,
      alwaysInControlOnly,
      netGainMarginPp: round4(input.alwaysIn.netDeltaPp - input.noise.meanDetectablePp),
      regressionMargin: round4(input.noise.meanFlipRate - input.alwaysIn.regressionRatePct / 100),
    },
    verdict,
    dimensions: [
      { name: 'causal gate arithmetic over one real paid reading', status: 'comparable', reason: 'Gains and harm labels are transcribed from one committed R323 ALFWorld reading; the same selection rule runs in R340.' },
      { name: 'net gain against the lane noise floor', status: 'comparable', reason: 'netDeltaPp and meanDetectablePp are both percentage-point differences from committed replicates.' },
      { name: 'published CAUSAL-LOCOMO / MINTEval scores', status: 'not-comparable', reason: 'Reported numbers are reference only; our reading is an analogous offline sub-leaderboard, not a leaderboard submission.' },
      { name: 'new backbone or new dispatch', status: 'not-comparable', reason: 'This replays committed real data; it buys no new episodes and changes no prompt.' },
    ],
    notes: [
      'Selection ranks kinds by paired gain only and never reads controlOnly; the harm label grades verdicts only.',
      'always-in injects every kind (including the harm-carrying one); causal-gated injects only the selected kinds.',
      'The dropped lowest-gain kind (examine) carries every real control-only harm in the R323 reading.',
      'net gain clears noise only if netDeltaPp exceeds the four-replicate mean detectable difference.',
    ],
    limitations: [
      'One paid reading on one backbone (deepseek-v4-pro); no repeated-seed variance on the causal gate itself.',
      'Harm is localised at kind granularity (31 examine games), not per game.',
      'The noise floor comes from a tau2-bench replicate grid, used as a cross-lane noise reference, not the same tasks.',
      'No LLM, embedding or network call is made; this replays committed real data, not a new dispatch.',
    ],
  };
}

export function checkAdversarialSubleaderboardReplay(
  record: AdversarialSubleaderboardRecord,
  input: AdversarialSubleaderboardInput,
): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  const expected = buildAdversarialSubleaderboardReplay(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function adversarialSubleaderboardReplayLines(record: AdversarialSubleaderboardRecord): string[] {
  const v = record.verdict;
  const t = record.totals;
  const status = (b: boolean): string => (b ? 'true' : 'false');
  return [
    `metric: ${record.metric}`,
    `harm is low gain: ${status(v.harmIsLowGain)}`,
    `causal excludes harm: ${status(v.causalExcludesHarm)}`,
    `always-in admits harm: ${status(v.alwaysInAdmitsHarm)}`,
    `clean gain preserved: ${status(v.cleanGainPreserved)}`,
    `gain retained: ${status(v.gainRetained)}`,
    `net gain exceeds noise: ${status(v.netGainExceedsNoise)}`,
    `regression below noise: ${status(v.regressionBelowNoise)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
    `selected ids: ${t.selectedIds.join(',')}`,
    `dropped ids: ${t.droppedIds.join(',')}`,
    `harm kinds: ${t.harmKinds.join(',')}`,
    `gain retention: ${t.gainRetention}`,
    `gated control-only: ${t.gatedControlOnly}`,
    `always-in control-only: ${t.alwaysInControlOnly}`,
    `net gain margin pp: ${t.netGainMarginPp}`,
    `regression margin: ${t.regressionMargin}`,
  ];
}
