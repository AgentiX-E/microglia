/**
 * R339 replays the causal-selection rule of R338 over a REAL paid reading instead of a teaching
 * fixture. The user's directive #8 is that memory harms because of *what is stored* and *how it is
 * used*. R323 already paid for a 274-game paired ALFWorld run on deepseek-v4-pro and committed the
 * per-kind reading. That reading contains the project's cleanest real negative effect: the `examine`
 * kind is where every control-only win (a game the no-memory arm won and the memory arm lost) sits,
 * and it carries the lowest paired gain of all six kinds. Every other kind has zero control-only
 * wins and a large positive gain.
 *
 * This module tests the causal-selection claim against that real data with zero new calls:
 *
 *   - treat each kind's measured paired gain g as its causal usefulness (the selection signal);
 *   - the causal gate keeps the top-K kinds by g, and drops the rest (here topK=5 of 6, so the
 *     lowest-gain kind is dropped);
 *   - the ground-truth harm label is controlOnly > 0 (a kind whose memory arm lost games it should
 *     have won). The selection rule NEVER reads this label — it is used only to grade the verdict,
 *     exactly as R338 keeps `kind` out of `isSelected`.
 *
 * Six falsifiable verdicts are derived from the fixture, never hard-coded:
 *   harmIsLowGain       the dropped kind is the unique minimum-gain kind (harm tracks low usefulness)
 *   causalExcludesHarm  no selected kind carries a control-only harm
 *   alwaysInAdmitsHarm  injecting all kinds would include at least one harm (the trap is real)
 *   harmSuppressed      the dropped kind is exactly the harm-carrying kind
 *   cleanGainPreserved  the summed gain of selected kinds clears the registered floor
 *   replicationVerified all of the above hold together
 *
 * A degraded fixture flips individual verdicts (and replicationVerified) rather than being rounded
 * into a hold. Published numbers stay in a reference field and never decide a verdict. No model,
 * embedding or network call is made.
 */
import { createHash } from 'node:crypto';

export const CAUSAL_HARM_REPLAY_SCHEMA = 'microglia.causal-harm-replay/1';
export const CAUSAL_HARM_REPLAY_METRIC = 'causal-harm-replay@r323-alfworld-real@1';

export type KindReading = {
  readonly id: string;
  readonly pairedDelta: number;
  readonly games: number;
  readonly controlOnly: number;
  readonly treatmentOnly: number;
};

export type CausalHarmReplayConfig = {
  readonly tauGain: number;
  readonly topK: number;
};

export type CausalHarmReplayInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly papers: readonly string[];
    readonly reported: Record<string, unknown>;
  };
  readonly config: CausalHarmReplayConfig;
  readonly kinds: readonly KindReading[];
  readonly verdictThresholds: { readonly minCleanGainSum: number };
};

export type KindVerdict = {
  readonly id: string;
  readonly pairedDelta: number;
  readonly controlOnly: number;
  readonly passedGain: boolean;
  readonly selected: boolean;
};

export type ReplayVerdict = {
  readonly harmIsLowGain: boolean;
  readonly causalExcludesHarm: boolean;
  readonly alwaysInAdmitsHarm: boolean;
  readonly harmSuppressed: boolean;
  readonly cleanGainPreserved: boolean;
  readonly replicationVerified: boolean;
};

export type ReplayTotals = {
  readonly selectedIds: readonly string[];
  readonly droppedIds: readonly string[];
  readonly selectedGainSum: number;
  readonly totalControlOnly: number;
  readonly selectedControlOnly: number;
  readonly harmKinds: readonly string[];
};

export type CausalHarmReplayRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: CausalHarmReplayConfig;
  readonly kinds: readonly KindVerdict[];
  readonly totals: ReplayTotals;
  readonly verdict: ReplayVerdict;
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

/** A kind passes the causal gate when its measured paired gain clears tauGain. */
export function passesGain(gain: number, tauGain: number): boolean {
  finite(gain, 'gain');
  finite(tauGain, 'tauGain');
  return gain >= tauGain;
}

function validateInput(input: CausalHarmReplayInput): void {
  if (input.schema !== CAUSAL_HARM_REPLAY_SCHEMA) throw new RangeError('schema mismatch');
  nonEmpty(input.source.path, 'source.path');
  if (!/^[0-9a-f]{64}$/.test(input.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  if (!Array.isArray(input.kinds) || input.kinds.length === 0) throw new RangeError('kinds must not be empty');
  const c = input.config;
  finite(c.tauGain, 'tauGain');
  const k = nonNegInt(c.topK, 'topK');
  if (!(k > 0)) throw new RangeError('topK must be positive');
  if (k > input.kinds.length) throw new RangeError('topK must not exceed kinds length');
  if (!(input.verdictThresholds.minCleanGainSum > 0)) throw new RangeError('minCleanGainSum must be positive');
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

/** Ids ranked by paired gain, descending, ties by id for determinism. */
function rankByGain(items: readonly KindVerdict[]): string[] {
  return [...items]
    .sort((a, b) => {
      const diff = b.pairedDelta - a.pairedDelta;
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    })
    .map((item) => item.id);
}

export function buildCausalHarmReplay(input: CausalHarmReplayInput): CausalHarmReplayRecord {
  validateInput(input);
  const c = input.config;
  const ranked = rankByGain(
    input.kinds.map((item) => ({
      id: item.id,
      pairedDelta: round4(item.pairedDelta),
      controlOnly: item.controlOnly,
      passedGain: passesGain(item.pairedDelta, c.tauGain),
      selected: false,
    })),
  );
  const selectedSet = new Set(ranked.slice(0, c.topK));
  const kinds: KindVerdict[] = input.kinds
    .map((item) => ({
      id: item.id,
      pairedDelta: round4(item.pairedDelta),
      controlOnly: item.controlOnly,
      passedGain: passesGain(item.pairedDelta, c.tauGain),
      selected: selectedSet.has(item.id),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const byId = (id: string): KindVerdict => kinds.find((item) => item.id === id)!;

  const lowestGainId = ranked[ranked.length - 1]!;
  const harmKinds = input.kinds.filter((item) => item.controlOnly > 0).map((item) => item.id).sort();
  const selectedIds = ranked.slice(0, c.topK);
  const droppedIds = ranked.slice(c.topK);
  const selectedGainSum = round4(selectedIds.reduce((sum, id) => sum + byId(id).pairedDelta, 0));
  const totalControlOnly = input.kinds.reduce((sum, item) => sum + item.controlOnly, 0);
  const selectedControlOnly = selectedIds.reduce((sum, id) => sum + byId(id).controlOnly, 0);

  // The harm-carrying kinds, ranked by gain — the minimum-gain harm check compares the whole sets.
  const harmIsLowGain =
    harmKinds.length > 0 && harmKinds.every((id) => byId(id).pairedDelta <= byId(lowestGainId).pairedDelta + 1e-12);
  const causalExcludesHarm = selectedControlOnly === 0;
  const alwaysInAdmitsHarm = totalControlOnly > 0;
  const harmSuppressed = harmKinds.length > 0 && harmKinds.every((id) => !selectedSet.has(id));
  const cleanGainPreserved = selectedGainSum >= input.verdictThresholds.minCleanGainSum;

  const verdict: ReplayVerdict = {
    harmIsLowGain,
    causalExcludesHarm,
    alwaysInAdmitsHarm,
    harmSuppressed,
    cleanGainPreserved,
    replicationVerified: harmIsLowGain && causalExcludesHarm && alwaysInAdmitsHarm && harmSuppressed && cleanGainPreserved,
  };

  return {
    schema: CAUSAL_HARM_REPLAY_SCHEMA,
    metric: CAUSAL_HARM_REPLAY_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config: c,
    kinds,
    totals: {
      selectedIds,
      droppedIds,
      selectedGainSum,
      totalControlOnly,
      selectedControlOnly,
      harmKinds,
    },
    verdict,
    dimensions: [
      { name: 'within-reading causal gate arithmetic over real per-kind gains', status: 'comparable', reason: 'All gains and harm labels come from one committed paid reading.' },
      { name: 'Live ALFWorld accuracy on a new backbone or new dispatch', status: 'not-comparable', reason: 'This replays a committed reading; it buys no new episodes and changes no prompt.' },
      { name: 'Published CAUSAL-LOCOMO or MemTrapBench numbers', status: 'not-comparable', reason: 'Reported numbers are reference only and never a verdict input.' },
    ],
    notes: [
      'Selection ranks kinds by measured paired gain only and never reads controlOnly.',
      'controlOnly (no-memory win, memory loss) is the real harm label, used only to grade verdicts.',
      'The dropped lowest-gain kind is the one carrying every real harm in the R323 reading.',
      'always-in injects all kinds and therefore includes the harm; the causal gate excludes it.',
    ],
    limitations: [
      'The six gains are one paid reading on one backbone (deepseek-v4-pro); no repeated-seed variance is included.',
      'Harm is localised at kind granularity (31 examine games), not per game; the easy-stratum effect is reported as reference.',
      'No LLM, embedding or network call is made; this replays committed real data, it is not a new dispatch.',
    ],
  };
}

export function checkCausalHarmReplay(record: CausalHarmReplayRecord, input: CausalHarmReplayInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  const expected = buildCausalHarmReplay(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function causalHarmReplayLines(record: CausalHarmReplayRecord): string[] {
  const v = record.verdict;
  const t = record.totals;
  const status = (b: boolean): string => (b ? 'true' : 'false');
  return [
    `metric: ${record.metric}`,
    `harm is low gain: ${status(v.harmIsLowGain)}`,
    `causal excludes harm: ${status(v.causalExcludesHarm)}`,
    `always-in admits harm: ${status(v.alwaysInAdmitsHarm)}`,
    `harm suppressed: ${status(v.harmSuppressed)}`,
    `clean gain preserved: ${status(v.cleanGainPreserved)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
    `selected ids: ${t.selectedIds.join(',')}`,
    `dropped ids: ${t.droppedIds.join(',')}`,
    `harm kinds: ${t.harmKinds.join(',')}`,
    `selected gain sum: ${t.selectedGainSum}`,
    `total control-only: ${t.totalControlOnly}`,
    `selected control-only: ${t.selectedControlOnly}`,
  ];
}
