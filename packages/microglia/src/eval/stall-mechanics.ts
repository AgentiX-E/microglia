/**
 * No-op stall mechanics of memory harm and gain (zero-call).
 *
 * R326 quantified *whether* memory helps or harms (Gain/Regression over the eligible outcome sets).
 * R327 quantified *how stable* that reading is across replicates. Neither says *how* a stored
 * experience changes the agent's behaviour on the games it flips. This module closes that gap
 * without calling a model. It reads the archived ALFWorld audit, where every game carries a
 * per-step trace: one character per executed action, `1` when the environment answered with the
 * fixed no-op sentinel ("Nothing happened") and `0` otherwise. A run of `1`s is the agent repeating
 * an action the environment keeps refusing — a stall.
 *
 * Three things are measured on each game of both arms, then paired by game id:
 *
 *  - no-op burden (count and rate),
 *  - the longest consecutive no-op run (a stall of any position),
 *  - the *terminal* no-op run (a stall the game never escaped — the agent exhausted its step cap
 *    repeating a refused action).
 *
 * The two interesting cells are the mismatches. On a **regression** (control wins, memory loses)
 * the question is whether memory *induced* a terminal stall that the control did not have: terminal
 * run >= K on treatment and < K on control. On a **gain** (control loses, memory wins) the mirror
 * question is whether memory *broke* a control terminal stall: terminal run < K on treatment and
 * >= K on control. Both are Wilson-bounded proportions over the eligible set, not over all games,
 * and both are reported together so an induced-stall regression cannot be hidden by a
 * broken-stall gain in the same model.
 *
 * The decomposition is descriptive and causal claims are refused. The traces are archived runs at
 * temperature zero, which is not bit-deterministic, and no counterfactual replay was run: the
 * reading is "memory and a terminal stall co-occur on the flipped games", not "memory caused the
 * stall". That distinction is written into `limitations` and printed nowhere as a rank.
 *
 * Every number is arithmetic over committed rows. `check` rebuilds the record byte-for-byte from
 * its sources, so a projection cannot silently drift from the audit it claims to read.
 */
import { wilsonInterval } from './reproduction.js';

export const STALL_MECHANICS_SCHEMA = 'microglia.stall-mechanics/1';
export const STALL_MECHANICS_METRIC = 'stall-mechanics@no-op@success@1';

/** Terminal-run thresholds registered before the first reading is written. */
export const DEFAULT_THRESHOLDS: readonly number[] = [3, 5, 10];

const Z95 = 1.959963984540054;

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

export type StallSource = {
  readonly path: string;
  readonly sha256: string;
};

export type GameInput = {
  /** Game file id, paired across the two arms. */
  readonly id: string;
  /** Task kind carried through for the per-kind census. */
  readonly kind: string;
  /** Control-arm success. */
  readonly controlWon: boolean;
  /** Treatment-arm success. */
  readonly treatmentWon: boolean;
  /** Per-step trace of the control arm, characters in {0,1}. */
  readonly controlTrace: string;
  /** Per-step trace of the treatment arm, characters in {0,1}. */
  readonly treatmentTrace: string;
  /** Executed steps in the control arm. */
  readonly controlSteps: number;
  /** Executed steps in the treatment arm. */
  readonly treatmentSteps: number;
};

export type ModelInput = {
  readonly model: string;
  readonly games: readonly GameInput[];
};

export type StallMechanicsInput = {
  readonly id: string;
  readonly command: string;
  readonly sources: readonly StallSource[];
  /** The character that marks a no-op observation; the audit uses `1`. */
  readonly noOpChar: string;
  /** Terminal-run thresholds, positive integers. */
  readonly thresholds: readonly number[];
  readonly models: readonly ModelInput[];
};

export type StallRate = {
  readonly count: number;
  readonly eligible: number;
  readonly ratePct: number;
  readonly ciLowPct: number;
  readonly ciHighPct: number;
};

export type ArmTraceStats = {
  readonly games: number;
  readonly meanNoOps: number;
  readonly meanNoOpRatePct: number;
  readonly meanLongestRun: number;
  readonly meanTerminalRun: number;
  /** Games whose terminal run reached each threshold, aligned to `thresholds`. */
  readonly stalled: readonly number[];
};

export type ClassKey = 'gain' | 'regression' | 'bothWin' | 'bothLose';

export type ClassReading = {
  readonly key: ClassKey;
  readonly games: number;
  readonly control: ArmTraceStats;
  readonly treatment: ArmTraceStats;
};

export type MechanismReading = {
  readonly threshold: number;
  /** Regressions where treatment stalled and control did not. */
  readonly inducedRegression: StallRate;
  /** Gains where control stalled and treatment did not. */
  readonly brokenGain: StallRate;
};

export type ModelReading = {
  readonly model: string;
  readonly games: number;
  readonly classes: readonly ClassReading[];
  readonly byThreshold: readonly MechanismReading[];
};

export type StallMechanicsRecord = {
  readonly schema: typeof STALL_MECHANICS_SCHEMA;
  readonly id: string;
  readonly command: string;
  readonly sources: readonly StallSource[];
  readonly metric: typeof STALL_MECHANICS_METRIC;
  readonly noOpChar: string;
  readonly thresholds: readonly number[];
  readonly models: readonly ModelReading[];
  readonly overall: readonly MechanismReading[];
  readonly census: {
    readonly models: number;
    readonly games: number;
    readonly gains: number;
    readonly regressions: number;
    readonly bothWin: number;
    readonly bothLose: number;
    readonly emptyTraces: number;
  };
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function validSources(raw: unknown): StallSource[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new RangeError('sources must be a non-empty list');
  const seen = new Set<string>();
  return raw.map((entry) => {
    if (entry === null || typeof entry !== 'object') throw new RangeError('a source is not an object');
    const record = entry as Record<string, unknown>;
    const pathName = nonEmpty(record.path, 'source path');
    const sha256 = nonEmpty(record.sha256, 'source sha256');
    if (!/^[0-9a-f]{64}$/.test(sha256)) throw new RangeError('source sha256 must be 64 lower-case hex characters');
    if (seen.has(pathName)) throw new RangeError(`duplicate source path ${pathName}`);
    seen.add(pathName);
    return { path: pathName, sha256 };
  });
}

function validThresholds(raw: unknown): number[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new RangeError('thresholds must be a non-empty list');
  const values = raw.map((value) => {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
      throw new RangeError('a threshold must be a positive integer');
    }
    return value;
  });
  if (new Set(values).size !== values.length) throw new RangeError('thresholds must be unique');
  return [...values].sort((a, b) => a - b);
}

function validTrace(raw: unknown, label: string): string {
  if (typeof raw !== 'string') throw new RangeError(`${label} trace must be a string`);
  for (const ch of raw) {
    if (ch !== '0' && ch !== '1') throw new RangeError(`${label} trace must contain only 0/1`);
  }
  return raw;
}

function validSteps(raw: unknown, label: string): number {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) {
    throw new RangeError(`${label} steps must be a non-negative integer`);
  }
  return raw;
}

function validGame(raw: unknown): GameInput {
  if (raw === null || typeof raw !== 'object') throw new RangeError('a game is not an object');
  const record = raw as Record<string, unknown>;
  const id = nonEmpty(record.id, 'game id');
  const kind = nonEmpty(record.kind, 'game kind');
  if (typeof record.controlWon !== 'boolean') throw new RangeError(`${id}: controlWon is not a boolean`);
  if (typeof record.treatmentWon !== 'boolean') throw new RangeError(`${id}: treatmentWon is not a boolean`);
  const controlTrace = validTrace(record.controlTrace, `${id}: control`);
  const treatmentTrace = validTrace(record.treatmentTrace, `${id}: treatment`);
  return {
    id,
    kind,
    controlWon: record.controlWon,
    treatmentWon: record.treatmentWon,
    controlTrace,
    treatmentTrace,
    controlSteps: validSteps(record.controlSteps, `${id}: control`),
    treatmentSteps: validSteps(record.treatmentSteps, `${id}: treatment`),
  };
}

function validModels(raw: unknown): ModelInput[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new RangeError('models must be a non-empty list');
  const models = raw.map((entry) => {
    if (entry === null || typeof entry !== 'object') throw new RangeError('a model is not an object');
    const record = entry as Record<string, unknown>;
    const model = nonEmpty(record.model, 'model');
    if (!Array.isArray(record.games) || record.games.length === 0) {
      throw new RangeError(`${model}: games must be a non-empty list`);
    }
    const games = record.games.map(validGame);
    const ids = new Set<string>();
    for (const game of games) {
      if (ids.has(game.id)) throw new RangeError(`${model}: duplicate game id ${game.id}`);
      ids.add(game.id);
    }
    return { model, games };
  });
  const names = new Set<string>();
  for (const model of models) {
    if (names.has(model.model)) throw new RangeError(`duplicate model ${model.model}`);
    names.add(model.model);
  }
  return models;
}

function classify(game: GameInput): ClassKey {
  if (!game.controlWon && game.treatmentWon) return 'gain';
  if (game.controlWon && !game.treatmentWon) return 'regression';
  if (game.controlWon && game.treatmentWon) return 'bothWin';
  return 'bothLose';
}

function noOpCount(trace: string, ch: string): number {
  let count = 0;
  for (const value of trace) if (value === ch) count += 1;
  return count;
}

function longestRun(trace: string, ch: string): number {
  let best = 0;
  let current = 0;
  for (const value of trace) {
    current = value === ch ? current + 1 : 0;
    if (current > best) best = current;
  }
  return best;
}

function terminalRun(trace: string, ch: string): number {
  let count = 0;
  for (let i = trace.length - 1; i >= 0 && trace[i] === ch; i -= 1) count += 1;
  return count;
}

function armStats(traces: readonly string[], steps: readonly number[], ch: string, thresholds: readonly number[]): ArmTraceStats {
  const games = traces.length;
  if (games === 0) {
    return {
      games: 0,
      meanNoOps: 0,
      meanNoOpRatePct: 0,
      meanLongestRun: 0,
      meanTerminalRun: 0,
      stalled: thresholds.map(() => 0),
    };
  }
  let noOps = 0;
  let rateSum = 0;
  let longestSum = 0;
  let terminalSum = 0;
  let stepSum = 0;
  const stalled = thresholds.map(() => 0);
  for (let i = 0; i < games; i += 1) {
    const trace = traces[i]!;
    const count = noOpCount(trace, ch);
    noOps += count;
    // An empty trace executed no observed actions: its no-op rate is zero, not NaN.
    rateSum += trace.length === 0 ? 0 : count / trace.length;
    longestSum += longestRun(trace, ch);
    const terminal = terminalRun(trace, ch);
    terminalSum += terminal;
    stepSum += steps[i]!;
    for (let t = 0; t < thresholds.length; t += 1) {
      if (terminal >= thresholds[t]!) stalled[t] = stalled[t]! + 1;
    }
  }
  return {
    games,
    meanNoOps: round4(noOps / games),
    meanNoOpRatePct: round4((rateSum / games) * 100),
    meanLongestRun: round4(longestSum / games),
    meanTerminalRun: round4(terminalSum / games),
    stalled,
  };
}

function rate(count: number, eligible: number): StallRate {
  if (eligible === 0) {
    // No eligible games: report zero with a zero-width interval rather than passing n=0 to Wilson,
    // which would divide by zero. The zero count makes the degenerate reading explicit.
    return { count: 0, eligible: 0, ratePct: 0, ciLowPct: 0, ciHighPct: 0 };
  }
  const interval = wilsonInterval({ accuracy: count / eligible, n: eligible }, Z95);
  return {
    count,
    eligible,
    ratePct: round4((count / eligible) * 100),
    ciLowPct: round4(interval.low * 100),
    ciHighPct: round4(interval.high * 100),
  };
}

const CLASS_KEYS: readonly ClassKey[] = ['gain', 'regression', 'bothWin', 'bothLose'];

type Paired = {
  readonly game: GameInput;
  readonly controlTerminal: number;
  readonly treatmentTerminal: number;
};

function mechanismAt(threshold: number, paired: readonly Paired[]): MechanismReading {
  const regressions = paired.filter((p) => classify(p.game) === 'regression');
  const gains = paired.filter((p) => classify(p.game) === 'gain');
  let induced = 0;
  for (const p of regressions) {
    if (p.treatmentTerminal >= threshold && p.controlTerminal < threshold) induced += 1;
  }
  let broken = 0;
  for (const p of gains) {
    if (p.controlTerminal >= threshold && p.treatmentTerminal < threshold) broken += 1;
  }
  return {
    threshold,
    inducedRegression: rate(induced, regressions.length),
    brokenGain: rate(broken, gains.length),
  };
}

function readModel(model: ModelInput, ch: string, thresholds: readonly number[]): ModelReading {
  const paired: Paired[] = model.games.map((game) => ({
    game,
    controlTerminal: terminalRun(game.controlTrace, ch),
    treatmentTerminal: terminalRun(game.treatmentTrace, ch),
  }));
  const classes = CLASS_KEYS.map((key) => {
    const subset = paired.filter((p) => classify(p.game) === key);
    return {
      key,
      games: subset.length,
      control: armStats(
        subset.map((p) => p.game.controlTrace),
        subset.map((p) => p.game.controlSteps),
        ch,
        thresholds,
      ),
      treatment: armStats(
        subset.map((p) => p.game.treatmentTrace),
        subset.map((p) => p.game.treatmentSteps),
        ch,
        thresholds,
      ),
    };
  });
  return {
    model: model.model,
    games: model.games.length,
    classes,
    byThreshold: thresholds.map((threshold) => mechanismAt(threshold, paired)),
  };
}

function allPaired(models: readonly ModelInput[], ch: string): Paired[] {
  return models.flatMap((model) =>
    model.games.map((game) => ({
      game,
      controlTerminal: terminalRun(game.controlTrace, ch),
      treatmentTerminal: terminalRun(game.treatmentTrace, ch),
    })),
  );
}

export function buildStallMechanics(input: StallMechanicsInput): StallMechanicsRecord {
  const id = nonEmpty(input.id, 'id');
  const command = nonEmpty(input.command, 'command');
  const sources = validSources(input.sources);
  const noOpChar = nonEmpty(input.noOpChar, 'noOpChar');
  if (noOpChar.length !== 1 || (noOpChar !== '0' && noOpChar !== '1')) {
    throw new RangeError('noOpChar must be a single 0/1 character');
  }
  const thresholds = validThresholds(input.thresholds);
  const models = validModels(input.models);
  const readings = models.map((model) => readModel(model, noOpChar, thresholds));
  const paired = allPaired(models, noOpChar);
  const overall = thresholds.map((threshold) => mechanismAt(threshold, paired));
  const counts = {
    gain: paired.filter((p) => classify(p.game) === 'gain').length,
    regression: paired.filter((p) => classify(p.game) === 'regression').length,
    bothWin: paired.filter((p) => classify(p.game) === 'bothWin').length,
    bothLose: paired.filter((p) => classify(p.game) === 'bothLose').length,
  };
  const emptyTraces = paired.filter((p) => p.game.controlTrace.length === 0 || p.game.treatmentTrace.length === 0).length;
  return {
    schema: STALL_MECHANICS_SCHEMA,
    id,
    command,
    sources,
    metric: STALL_MECHANICS_METRIC,
    noOpChar,
    thresholds,
    models: readings,
    overall,
    census: {
      models: readings.length,
      games: paired.length,
      gains: counts.gain,
      regressions: counts.regression,
      bothWin: counts.bothWin,
      bothLose: counts.bothLose,
      emptyTraces,
    },
    notes: [
      'A no-op is an action whose observation is the fixed no-op sentinel; a run of no-ops is a stall.',
      'The terminal run is the trailing no-op run: a stall the game never escaped before its cap.',
      'Induced regression = treatment terminal run >= K and control < K; broken gain is the mirror.',
      'Rates use the eligible outcome set (regressions or gains), never all games, with Wilson intervals.',
      'Readings are paired by game id across the two arms of the same model; models are never pooled in per-model rows.',
    ],
    limitations: [
      'Archived runs at temperature zero are not bit-deterministic; this is a co-occurrence, not a causal replay.',
      'No counterfactual run re-executed a flipped game with the stall removed, so no mechanism is claimed to be the sole cause.',
      'The finding covers ALFWorld only; no other benchmark and no board rank are claimed.',
      'No model calls, no judge variance and no product-side rank are claimed by this projection.',
    ],
  };
}

/** Rebuild from the same sources and refuse a stored projection that no longer follows them. */
export function checkStallMechanics(record: StallMechanicsRecord, input: StallMechanicsInput): void {
  if (record === null || typeof record !== 'object' || record.schema !== STALL_MECHANICS_SCHEMA) {
    throw new RangeError(`record is not a ${STALL_MECHANICS_SCHEMA} record`);
  }
  const fresh = buildStallMechanics(input);
  if (JSON.stringify(fresh) !== JSON.stringify(record)) {
    throw new RangeError(`${input.id}: the projection does not recompute from its sources`);
  }
}

/** One census line, one class line per model, one mechanism line per model/threshold and overall. */
export function stallMechanicsLines(record: StallMechanicsRecord): readonly string[] {
  const c = record.census;
  const header =
    `[stall-mech] ${record.id} models=${String(c.models)} games=${String(c.games)} ` +
    `gains=${String(c.gains)} regressions=${String(c.regressions)} bothWin=${String(c.bothWin)} ` +
    `bothLose=${String(c.bothLose)} emptyTraces=${String(c.emptyTraces)} noOpChar=${record.noOpChar}`;
  const lines: string[] = [header];
  for (const model of record.models) {
    for (const cls of model.classes) {
      if (cls.games === 0) continue;
      lines.push(
        `[stall-mech] ${model.model} ${cls.key} games=${String(cls.games)} ` +
          `treat(no-op=${cls.treatment.meanNoOps} term=${cls.treatment.meanTerminalRun} ` +
          `stall@${String(record.thresholds[record.thresholds.length - 1])}=${String(cls.treatment.stalled[cls.treatment.stalled.length - 1])}) ` +
          `ctrl(no-op=${cls.control.meanNoOps} term=${cls.control.meanTerminalRun} ` +
          `stall@${String(record.thresholds[record.thresholds.length - 1])}=${String(cls.control.stalled[cls.control.stalled.length - 1])})`,
      );
    }
    for (const m of model.byThreshold) {
      lines.push(
        `[stall-mech] ${model.model} K=${String(m.threshold)} ` +
          `induced=${String(m.inducedRegression.count)}/${String(m.inducedRegression.eligible)} ` +
          `(${m.inducedRegression.ratePct.toFixed(2)}% [${m.inducedRegression.ciLowPct.toFixed(2)}, ${m.inducedRegression.ciHighPct.toFixed(2)}]) ` +
          `broken=${String(m.brokenGain.count)}/${String(m.brokenGain.eligible)} ` +
          `(${m.brokenGain.ratePct.toFixed(2)}% [${m.brokenGain.ciLowPct.toFixed(2)}, ${m.brokenGain.ciHighPct.toFixed(2)}])`,
      );
    }
  }
  for (const m of record.overall) {
    lines.push(
      `[stall-mech] overall K=${String(m.threshold)} ` +
        `induced=${String(m.inducedRegression.count)}/${String(m.inducedRegression.eligible)} ` +
        `(${m.inducedRegression.ratePct.toFixed(2)}% [${m.inducedRegression.ciLowPct.toFixed(2)}, ${m.inducedRegression.ciHighPct.toFixed(2)}]) ` +
        `broken=${String(m.brokenGain.count)}/${String(m.brokenGain.eligible)} ` +
        `(${m.brokenGain.ratePct.toFixed(2)}% [${m.brokenGain.ciLowPct.toFixed(2)}, ${m.brokenGain.ciHighPct.toFixed(2)}])`,
    );
  }
  return lines;
}
