/**
 * R435 — the harm census of the R434 three-arm retriever run (zero model calls).
 *
 * R434 left a finding its paired reading does not explain: the episodic bank helped by +34 to
 * +36 pp overall, yet both memory arms lost games the unaided control won (8 for `packs`, 7 for
 * `retrieved`), and the R426 distilled four-rule bank lost none. This module is the arithmetic that
 * says *how* those losses end, *where* they concentrate and *what* the memory form changes. It reads
 * the compact per-episode audit of the R434 shards plus the two committed readings and calls nothing.
 *
 * The census measures, over the 134 held-out games:
 *
 *  - **cap.** Every loss of a memory arm ends at the 50-step cap (steps == max_steps), with the
 *    `budget_exhausted` split beside it. A harm that ends at the cap is a slow tail, not an early
 *    wrong commit.
 *  - **quartiles.** Control-won games are ranked by the control's own call count and split into four
 *    equal-count quartiles; harm is reported per quartile so a tail effect shows as a rising rate.
 *  - **verbs.** Whether the episode ever issued `move <object> to <receptacle>` — the phrasing that
 *    completes a receptacle goal when `put` answers "Nothing happens." — and the win rate with and
 *    without it. On the games `packs` harmed, the control's and the treatment's use of the verb are
 *    counted side by side.
 *  - **form.** The harm share of the distilled four-rule bank (R426) against the two episodic arms
 *    (R434), with a two-sided Fisher exact p over harmed vs not-harmed among the diverged games.
 *
 * The census is descriptive, post hoc and refuses causal language: the shards are archived runs at
 * temperature zero, no counterfactual replay was run, and the distilled row is a cross-dispatch
 * comparison. Every finding carries a boolean `holds` computed from the numbers, so `--check`
 * rebuilds the whole record byte-for-byte and a source that moves away from a finding turns red
 * instead of being re-read.
 */
import { wilsonInterval } from './reproduction.js';

export const HARM_AUDIT_SCHEMA = 'microglia.alfworld-harm-audit/1';
export const HARM_CENSUS_SCHEMA = 'microglia.alfworld-harm-census/1';
export const HARM_CENSUS_METRIC = 'harm-census@alfworld@success@1';
export const STEP_CAP = 50;
export const QUARTILES = 4;
export const CONTROL_ARM = 'none@anyline';
export const PACKS_ARM = 'packs@cortex-bm25+anyline';
export const RETRIEVED_ARM = 'retrieved@k1+kind+anyline';
export const DISTILLED_ARM = 'always-in@anyline';

const MOVE_PREFIX = 'move ';

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function object(value: unknown, what: string): Record<string, unknown> {
  if (!isObject(value)) throw new RangeError(`${what} must be an object`);
  return value;
}

function list(value: unknown, what: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new RangeError(`${what} must be a list`);
  return value;
}

function text(value: unknown, what: string): string {
  if (typeof value !== 'string' || value === '') throw new RangeError(`${what} must be a non-empty string`);
  return value;
}

function stringValue(value: unknown, what: string): string {
  if (typeof value !== 'string') throw new RangeError(`${what} must be a string`);
  return value;
}

function flag(value: unknown, what: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${what} must be a boolean`);
  return value;
}

function count(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${what} must be a non-negative integer`);
  }
  return value;
}

export type AuditEpisode = {
  readonly gamefile: string;
  readonly task_kind: string;
  readonly won: boolean;
  readonly calls: number;
  readonly steps: number;
  readonly invalid_actions: number;
  readonly budget_exhausted: boolean;
  readonly pack_chars: number;
  readonly pack_digest: string;
  readonly uses_move: boolean;
};

export type AuditCell = {
  readonly model: string;
  readonly arm: string;
  readonly episodes: readonly AuditEpisode[];
};

export type ShardRef = {
  readonly name: string;
  readonly sha256: string;
};

export type HarmAudit = {
  readonly schema: typeof HARM_AUDIT_SCHEMA;
  readonly id: string;
  readonly source: { readonly run: number; readonly shards: readonly ShardRef[] };
  readonly max_steps: number;
  readonly cells: readonly AuditCell[];
};

export type ShardInput = {
  readonly name: string;
  readonly sha256: string;
  readonly text: string;
};

export type CallsStats = {
  readonly mean: number;
  readonly median: number;
  readonly p90: number;
  readonly max: number;
};

export type VerbStats = {
  readonly games: number;
  readonly wins: number;
  readonly rate: number;
};

export type HarmRow = {
  readonly gamefile: string;
  readonly task_kind: string;
  readonly control_calls: number;
  readonly calls: number;
  readonly steps: number;
  readonly invalid_actions: number;
  readonly budget_exhausted: boolean;
  readonly pack_chars: number;
  readonly pack_digest: string;
  readonly control_used_move: boolean;
  readonly treatment_used_move: boolean;
};

export type QuartileRow = {
  readonly quartile: number;
  readonly games: number;
  readonly harmed: number;
  readonly rate: number;
  readonly min_calls: number;
  readonly max_calls: number;
};

export type ArmCensus = {
  readonly arm: string;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  readonly losses_at_cap: number;
  readonly losses_budget_exhausted: number;
  readonly harmed: number;
  readonly harmed_by_kind: Readonly<Record<string, number>>;
  readonly harm_rows: readonly HarmRow[];
  readonly harm_by_control_quartile: readonly QuartileRow[];
  readonly control_on_won: { readonly calls: CallsStats; readonly used_move: number };
  readonly treatment_on_won: { readonly calls: CallsStats; readonly used_move: number };
  readonly verbs: { readonly use_move: VerbStats; readonly no_move: VerbStats };
  readonly harmed_move: { readonly control_used_move: number; readonly treatment_used_move: number };
  readonly pack_chars: { readonly mean: number; readonly min: number; readonly max: number };
};

export type OverlapBlock = {
  readonly packs_harmed: number;
  readonly retrieved_harmed: number;
  readonly shared: number;
  readonly packs_only: number;
  readonly retrieved_only: number;
  readonly union: number;
  readonly jaccard: number;
};

export type FormRow = {
  readonly label: string;
  readonly arm: string;
  readonly source: string;
  readonly entries: number;
  readonly chars: number;
  readonly games: number;
  readonly wins: number;
  readonly rate: number;
  readonly harmed: number;
  readonly diverged: number;
  readonly harm_share: number;
  readonly harm_share_ci: readonly number[];
};

export type FormBlock = {
  readonly rows: readonly FormRow[];
  readonly fisher: {
    readonly distilled_vs_packs: number;
    readonly distilled_vs_retrieved: number;
    readonly packs_vs_retrieved: number;
  };
};

export type Finding = {
  readonly id: string;
  readonly holds: boolean;
  readonly statement: string;
};

export type HarmCensusSource = {
  readonly path: string;
  readonly sha256: string;
};

export type HarmCensusRecord = {
  readonly schema: typeof HARM_CENSUS_SCHEMA;
  readonly id: string;
  readonly command: string;
  readonly sources: readonly HarmCensusSource[];
  readonly metric: typeof HARM_CENSUS_METRIC;
  readonly max_steps: number;
  readonly audit_id: string;
  readonly arms: Readonly<Record<string, ArmCensus>>;
  readonly overlap: OverlapBlock;
  readonly form: FormBlock;
  readonly findings: readonly Finding[];
  readonly limitations: readonly string[];
};

export type HarmCensusInput = {
  readonly id: string;
  readonly command: string;
  readonly sources: readonly HarmCensusSource[];
  readonly audit: unknown;
  readonly r426: unknown;
  readonly r434: unknown;
};

/** Two-sided Fisher exact p for the 2x2 table [[a, b], [c, d]], rounded to six decimals. */
export function fisherTwoSided(a: number, b: number, c: number, d: number): number {
  for (const [value, label] of [
    [a, 'a'],
    [b, 'b'],
    [c, 'c'],
    [d, 'd'],
  ] as const) {
    if (!Number.isInteger(value) || value < 0) throw new RangeError(`fisher cell ${label} must be a non-negative integer`);
  }
  const n = a + b + c + d;
  if (n === 0) throw new RangeError('a Fisher table needs at least one observation');
  const total = choose(n, a + c);
  const rows = a + b;
  const columns = a + c;
  const probability = (x: number): number => (choose(rows, x) * choose(n - rows, columns - x)) / total;
  const observed = probability(a);
  const low = Math.max(0, columns - (n - rows));
  const high = Math.min(rows, columns);
  let tail = 0;
  for (let x = low; x <= high; x += 1) {
    const p = probability(x);
    if (p <= observed * (1 + 1e-12)) tail += p;
  }
  return round6(Math.min(1, tail));
}

function choose(n: number, k: number): number {
  const steps = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= steps; i += 1) result = (result * (n - steps + i)) / i;
  return result;
}

function parseEpisode(value: unknown, what: string): AuditEpisode {
  const row = object(value, what);
  return {
    gamefile: text(row['gamefile'], `${what}.gamefile`),
    task_kind: text(row['task_kind'], `${what}.task_kind`),
    won: flag(row['won'], `${what}.won`),
    calls: count(row['calls'], `${what}.calls`),
    steps: count(row['steps'], `${what}.steps`),
    invalid_actions: count(row['invalid_actions'], `${what}.invalid_actions`),
    budget_exhausted: flag(row['budget_exhausted'], `${what}.budget_exhausted`),
    pack_chars: count(row['pack_chars'], `${what}.pack_chars`),
    pack_digest: stringValue(row['pack_digest'], `${what}.pack_digest`),
    uses_move: flag(row['uses_move'], `${what}.uses_move`),
  };
}

function parseCell(value: unknown, index: number): AuditCell {
  const what = `audit.cells[${String(index)}]`;
  const cell = object(value, what);
  const episodes = list(cell['episodes'], `${what}.episodes`);
  const seen = new Set<string>();
  const parsed: AuditEpisode[] = [];
  episodes.forEach((episode, episodeIndex) => {
    const row = parseEpisode(episode, `${what}.episodes[${String(episodeIndex)}]`);
    if (seen.has(row.gamefile)) throw new RangeError(`${what} lists ${row.gamefile} twice`);
    seen.add(row.gamefile);
    parsed.push(row);
  });
  return {
    model: text(cell['model'], `${what}.model`),
    arm: text(cell['arm'], `${what}.arm`),
    episodes: [...parsed].sort((left, right) => (left.gamefile < right.gamefile ? -1 : 1)),
  };
}

/** Validate an untrusted value as a harm audit and return it in canonical (sorted) shape. */
export function parseAudit(value: unknown): HarmAudit {
  const what = 'the harm audit';
  const doc = object(value, what);
  if (doc['schema'] !== HARM_AUDIT_SCHEMA) throw new RangeError(`${what} is not a harm audit record`);
  const source = object(doc['source'], `${what}.source`);
  const shards = list(source['shards'], `${what}.source.shards`).map((entry, index) => {
    const shard = object(entry, `${what}.source.shards[${String(index)}]`);
    return {
      name: text(shard['name'], `${what}.source.shards[${String(index)}].name`),
      sha256: text(shard['sha256'], `${what}.source.shards[${String(index)}].sha256`),
    };
  });
  const cells = list(doc['cells'], `${what}.cells`).map(parseCell);
  const arms = new Set<string>();
  let games: string | undefined;
  for (const cell of cells) {
    if (arms.has(cell.arm)) throw new RangeError(`${what} lists arm ${cell.arm} twice`);
    arms.add(cell.arm);
    const key = cell.episodes.map((episode) => episode.gamefile).join('\n');
    if (games === undefined) games = key;
    else if (games !== key) throw new RangeError(`the arm ${cell.arm} does not cover the same games as the first cell`);
  }
  if (cells.length < 2) throw new RangeError(`${what} needs a control cell and at least one treatment cell`);
  const maxSteps = count(doc['max_steps'], `${what}.max_steps`);
  if (maxSteps !== STEP_CAP) throw new RangeError(`${what}.max_steps must be ${String(STEP_CAP)}`);
  return {
    schema: HARM_AUDIT_SCHEMA,
    id: text(doc['id'], `${what}.id`),
    source: { run: count(source['run'], `${what}.source.run`), shards },
    max_steps: maxSteps,
    cells,
  };
}

function compactEpisode(value: unknown, what: string): AuditEpisode {
  const episode = object(value, what);
  const commands = list(episode['commands'], `${what}.commands`);
  const lines = commands.map((line, index) => text(line, `${what}.commands[${String(index)}]`));
  return {
    gamefile: text(episode['gamefile'], `${what}.gamefile`),
    task_kind: text(episode['task_kind'], `${what}.task_kind`),
    won: flag(episode['won'], `${what}.won`),
    calls: count(episode['calls'], `${what}.calls`),
    steps: count(episode['steps'], `${what}.steps`),
    invalid_actions: count(episode['invalid_actions'], `${what}.invalid_actions`),
    budget_exhausted: flag(episode['budget_exhausted'], `${what}.budget_exhausted`),
    pack_chars: count(episode['pack_chars'], `${what}.pack_chars`),
    pack_digest: stringValue(episode['pack_digest'], `${what}.pack_digest`),
    uses_move: lines.some((line) => line.startsWith(MOVE_PREFIX)),
  };
}

/**
 * Build the compact per-episode audit from archived slice documents: one cell per arm label, one
 * row per game. The shard's own summary names the arm; every slice of one arm is merged into one
 * cell and a game repeated inside an arm is refused.
 */
export function buildHarmAudit(input: {
  readonly id: string;
  readonly run: number;
  readonly shards: readonly ShardInput[];
}): HarmAudit {
  if (input.shards.length === 0) throw new RangeError('no shard documents were handed to the audit');
  const byArm = new Map<string, { model: string; episodes: AuditEpisode[]; seen: Set<string> }>();
  for (const shard of input.shards) {
    let doc: unknown;
    try {
      doc = JSON.parse(shard.text);
    } catch (error) {
      throw new RangeError(`${shard.name}: cannot parse slice (${(error as Error).message})`);
    }
    const slice = object(doc, shard.name);
    const summary = object(slice['summary'], `${shard.name}.summary`);
    const model = text(summary['model'], `${shard.name}.summary.model`);
    const arm = text(summary['arm_label'], `${shard.name}.summary.arm_label`);
    const entry = byArm.get(arm) ?? { model, episodes: [], seen: new Set<string>() };
    if (entry.model !== model) throw new RangeError(`${shard.name}: arm ${arm} spans two models (${entry.model}, ${model})`);
    list(slice['episodes'], `${shard.name}.episodes`).forEach((episode, index) => {
      const row = compactEpisode(episode, `${shard.name}.episodes[${String(index)}]`);
      if (entry.seen.has(row.gamefile)) throw new RangeError(`${shard.name}: ${row.gamefile} appears twice in ${arm}`);
      entry.seen.add(row.gamefile);
      entry.episodes.push(row);
    });
    byArm.set(arm, entry);
  }
  const cells: AuditCell[] = [...byArm.entries()]
    .sort(([left], [right]) => (left < right ? -1 : 1))
    .map(([arm, entry]) => ({
      model: entry.model,
      arm,
      episodes: [...entry.episodes].sort((left, right) => (left.gamefile < right.gamefile ? -1 : 1)),
    }));
  return parseAudit({
    schema: HARM_AUDIT_SCHEMA,
    id: input.id,
    source: {
      run: input.run,
      shards: input.shards.map((shard) => ({ name: shard.name, sha256: shard.sha256 })),
    },
    max_steps: STEP_CAP,
    cells,
  });
}

function callsStats(values: readonly number[]): CallsStats {
  // A control that wins nothing leaves an empty distribution; the quartiles that read it are empty too.
  if (values.length === 0) return { mean: 0, median: 0, p90: 0, max: 0 };
  const sorted = [...values].sort((left, right) => left - right);
  const n = sorted.length;
  const middle = Math.floor(n / 2);
  const median =
    n % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
  const p90 = sorted[Math.ceil(0.9 * n) - 1]!;
  return {
    mean: round6(sorted.reduce((sum, value) => sum + value, 0) / n),
    median,
    p90,
    max: sorted[n - 1]!,
  };
}

function rate(wins: number, games: number): number {
  return games === 0 ? 0 : round6(wins / games);
}

function censusForArm(control: AuditCell, treatment: AuditCell, maxSteps: number): ArmCensus {
  const controlByGame = new Map(control.episodes.map((episode) => [episode.gamefile, episode]));
  const wins = treatment.episodes.filter((episode) => episode.won).length;
  const losses = treatment.episodes.length - wins;
  const lossesAtCap = treatment.episodes.filter((episode) => !episode.won && episode.steps >= maxSteps).length;
  const lossesBudgetExhausted = treatment.episodes.filter(
    (episode) => !episode.won && episode.budget_exhausted,
  ).length;
  const harmRows: HarmRow[] = [];
  for (const episode of treatment.episodes) {
    const base = controlByGame.get(episode.gamefile)!;
    if (!base.won || episode.won) continue;
    harmRows.push({
      gamefile: episode.gamefile,
      task_kind: episode.task_kind,
      control_calls: base.calls,
      calls: episode.calls,
      steps: episode.steps,
      invalid_actions: episode.invalid_actions,
      budget_exhausted: episode.budget_exhausted,
      pack_chars: episode.pack_chars,
      pack_digest: episode.pack_digest,
      control_used_move: base.uses_move,
      treatment_used_move: episode.uses_move,
    });
  }
  const harmedByKind: Record<string, number> = {};
  for (const row of harmRows) harmedByKind[row.task_kind] = (harmedByKind[row.task_kind] ?? 0) + 1;
  const controlWon = control.episodes
    .filter((episode) => episode.won)
    .sort((left, right) => left.calls - right.calls || Number(left.gamefile > right.gamefile) - Number(left.gamefile < right.gamefile));
  const treatmentByGame = new Map(treatment.episodes.map((episode) => [episode.gamefile, episode]));
  const buckets: { games: number; harmed: number; min: number; max: number }[] = Array.from(
    { length: QUARTILES },
    () => ({ games: 0, harmed: 0, min: Number.POSITIVE_INFINITY, max: Number.NEGATIVE_INFINITY }),
  );
  controlWon.forEach((base, index) => {
    const bucket = buckets[Math.min(QUARTILES - 1, Math.floor((index * QUARTILES) / controlWon.length))]!;
    bucket.games += 1;
    bucket.min = Math.min(bucket.min, base.calls);
    bucket.max = Math.max(bucket.max, base.calls);
    if (!treatmentByGame.get(base.gamefile)!.won) bucket.harmed += 1;
  });
  const quartiles: QuartileRow[] = buckets.map((bucket, index) => ({
    quartile: index + 1,
    games: bucket.games,
    harmed: bucket.harmed,
    rate: rate(bucket.harmed, bucket.games),
    min_calls: bucket.games === 0 ? 0 : bucket.min,
    max_calls: bucket.games === 0 ? 0 : bucket.max,
  }));
  const moveEpisodes = treatment.episodes.filter((episode) => episode.uses_move);
  const stillEpisodes = treatment.episodes.filter((episode) => !episode.uses_move);
  const packChars = treatment.episodes.map((episode) => episode.pack_chars);
  return {
    arm: treatment.arm,
    games: treatment.episodes.length,
    wins,
    losses,
    losses_at_cap: lossesAtCap,
    losses_budget_exhausted: lossesBudgetExhausted,
    harmed: harmRows.length,
    harmed_by_kind: harmedByKind,
    harm_rows: harmRows,
    harm_by_control_quartile: quartiles,
    control_on_won: {
      calls: callsStats(controlWon.map((episode) => episode.calls)),
      used_move: controlWon.filter((episode) => episode.uses_move).length,
    },
    treatment_on_won: {
      calls: callsStats(controlWon.map((episode) => treatmentByGame.get(episode.gamefile)!.calls)),
      used_move: controlWon.filter((episode) => treatmentByGame.get(episode.gamefile)!.uses_move).length,
    },
    verbs: {
      use_move: {
        games: moveEpisodes.length,
        wins: moveEpisodes.filter((episode) => episode.won).length,
        rate: rate(moveEpisodes.filter((episode) => episode.won).length, moveEpisodes.length),
      },
      no_move: {
        games: stillEpisodes.length,
        wins: stillEpisodes.filter((episode) => episode.won).length,
        rate: rate(stillEpisodes.filter((episode) => episode.won).length, stillEpisodes.length),
      },
    },
    harmed_move: {
      control_used_move: harmRows.filter((row) => row.control_used_move).length,
      treatment_used_move: harmRows.filter((row) => row.treatment_used_move).length,
    },
    pack_chars: {
      mean: round6(packChars.reduce((sum, value) => sum + value, 0) / packChars.length),
      min: Math.min(...packChars),
      max: Math.max(...packChars),
    },
  };
}

type ReadingView = {
  readonly treatment: string;
  readonly games: number;
  readonly wins: number;
  readonly control_wins: number;
  readonly harmed: number;
  readonly diverged: number;
  readonly harmShare: number;
  readonly entries: number;
  readonly chars: number;
};

function readingView(
  doc: unknown,
  label: string,
  treatmentArm: string,
  controlArm: string,
  requireCarried: boolean,
): ReadingView {
  const record = object(doc, label);
  const readings = list(record['readings'], `${label}.readings`);
  const found = readings.find((entry) => {
    if (!isObject(entry)) return false;
    return entry['treatment'] === treatmentArm && entry['control'] === controlArm;
  });
  if (found === undefined) {
    throw new RangeError(`${label} has no reading of ${treatmentArm} against ${controlArm}`);
  }
  const reading = object(found, `${label} reading`);
  const wins = object(reading['wins'], `${label} reading.wins`);
  const engagement = object(reading['engagement'], `${label} reading.engagement`);
  const diverged = count(engagement['diverged'], `${label} reading.engagement.diverged`);
  const harmed = count(engagement['harmed'], `${label} reading.engagement.harmed`);
  if (harmed > diverged) throw new RangeError(`${label}: harmed exceeds diverged`);
  let meanEntries = 0;
  let meanChars = 0;
  if (requireCarried) {
    const carried = object(object(record['carried'], `${label}.carried`)[treatmentArm], `${label}.carried.${treatmentArm}`);
    meanEntries = count(carried['mean'], `${label}.carried.${treatmentArm}.mean`);
    const byChars = object(carried['by_chars'], `${label}.carried.${treatmentArm}.by_chars`);
    let total = 0;
    let weighted = 0;
    for (const [chars, games] of Object.entries(byChars)) {
      const key = Number(chars);
      if (!Number.isInteger(key) || key < 0) throw new RangeError(`${label}: by_chars key ${chars} is not a length`);
      const gamesCount = count(games, `${label}.carried.${treatmentArm}.by_chars[${chars}]`);
      weighted += key * gamesCount;
      total += gamesCount;
    }
    if (total === 0) throw new RangeError(`${label}: carried.${treatmentArm}.by_chars is empty`);
    meanChars = weighted / total;
  }
  return {
    treatment: treatmentArm,
    games: count(reading['games'], `${label} reading.games`),
    wins: count(wins[treatmentArm], `${label} reading.wins.${treatmentArm}`),
    control_wins: count(wins[controlArm], `${label} reading.wins.${controlArm}`),
    harmed,
    diverged,
    harmShare: round6(diverged === 0 ? 0 : harmed / diverged),
    entries: meanEntries,
    chars: meanChars,
  };
}

function harmShareInterval(harmed: number, diverged: number): readonly number[] {
  if (diverged === 0) return [0, 0];
  const interval = wilsonInterval({ accuracy: harmed / diverged, n: diverged });
  return [round6(interval.low), round6(interval.high)];
}

function formRow(label: string, arm: string, source: string, view: ReadingView): FormRow {
  return {
    label,
    arm,
    source,
    entries: round6(view.entries),
    chars: round6(view.chars),
    games: view.games,
    wins: view.wins,
    rate: rate(view.wins, view.games),
    harmed: view.harmed,
    diverged: view.diverged,
    harm_share: view.harmShare,
    harm_share_ci: harmShareInterval(view.harmed, view.diverged),
  };
}

function rowById(rows: readonly FormRow[], arm: string): FormRow {
  const row = rows.find((entry) => entry.arm === arm);
  if (row === undefined) throw new RangeError(`no form row for arm ${arm}`);
  return row;
}

/**
 * Build the harm census record from the audit and the two readings. Every number is arithmetic;
 * the R434 audit is cross-checked against the R434 reading (games, wins, harmed must agree) before
 * a record is returned.
 */
export function buildHarmCensus(input: HarmCensusInput): HarmCensusRecord {
  const audit = parseAudit(input.audit);
  const control = audit.cells.find((cell) => cell.arm === CONTROL_ARM);
  if (control === undefined) throw new RangeError(`the harm audit has no control cell ${CONTROL_ARM}`);
  const arms: Record<string, ArmCensus> = {};
  for (const cell of audit.cells) {
    if (cell.arm === CONTROL_ARM) continue;
    arms[cell.arm] = censusForArm(control, cell, audit.max_steps);
  }
  const packsCensus = arms[PACKS_ARM];
  const retrievedCensus = arms[RETRIEVED_ARM];
  if (packsCensus === undefined) throw new RangeError(`the harm audit has no ${PACKS_ARM} cell`);
  if (retrievedCensus === undefined) throw new RangeError(`the harm audit has no ${RETRIEVED_ARM} cell`);

  const packsGames = new Set(packsCensus.harm_rows.map((row) => row.gamefile));
  const retrievedGames = new Set(retrievedCensus.harm_rows.map((row) => row.gamefile));
  const shared = [...packsGames].filter((gamefile) => retrievedGames.has(gamefile)).length;
  const union = packsGames.size + retrievedGames.size - shared;
  const overlap: OverlapBlock = {
    packs_harmed: packsGames.size,
    retrieved_harmed: retrievedGames.size,
    shared,
    packs_only: packsGames.size - shared,
    retrieved_only: retrievedGames.size - shared,
    union,
    jaccard: union === 0 ? 0 : round6(shared / union),
  };

  const r434Packs = readingView(input.r434, 'the R434 reading', PACKS_ARM, CONTROL_ARM, true);
  const r434Retrieved = readingView(input.r434, 'the R434 reading', RETRIEVED_ARM, CONTROL_ARM, true);
  const r426Distilled = readingView(input.r426, 'the R426 reading', DISTILLED_ARM, CONTROL_ARM, true);
  for (const [view, census] of [
    [r434Packs, packsCensus],
    [r434Retrieved, retrievedCensus],
  ] as const) {
    if (view.games !== census.games) {
      throw new RangeError(`${view.treatment}: the reading has ${String(view.games)} games and the audit ${String(census.games)}`);
    }
    if (view.wins !== census.wins) {
      throw new RangeError(`${view.treatment}: the reading has ${String(view.wins)} wins and the audit ${String(census.wins)}`);
    }
    if (view.harmed !== census.harmed) {
      throw new RangeError(
        `${view.treatment}: the reading has ${String(view.harmed)} harmed games and the audit ${String(census.harmed)}`,
      );
    }
  }
  const rows: FormRow[] = [
    formRow('distilled-4-rules@anyline (R426)', DISTILLED_ARM, 'eval/results/history/alfworld-r426-reading.json', r426Distilled),
    formRow('episodic@packs-cortex-bm25+anyline (R434)', PACKS_ARM, 'eval/results/history/alfworld-r434-reading.json', r434Packs),
    formRow(
      'episodic@retrieved@k1+kind+anyline (R434)',
      RETRIEVED_ARM,
      'eval/results/history/alfworld-r434-reading.json',
      r434Retrieved,
    ),
  ];
  const fisherOrOne = (a: number, b: number, c: number, d: number): number =>
    a + b + c + d === 0 ? 1 : fisherTwoSided(a, b, c, d);
  const distilledRow = rowById(rows, DISTILLED_ARM);
  const packsRow = rowById(rows, PACKS_ARM);
  const retrievedRow = rowById(rows, RETRIEVED_ARM);
  const form: FormBlock = {
    rows,
    fisher: {
      distilled_vs_packs: fisherOrOne(
        packsRow.harmed,
        packsRow.diverged - packsRow.harmed,
        distilledRow.harmed,
        distilledRow.diverged - distilledRow.harmed,
      ),
      distilled_vs_retrieved: fisherOrOne(
        retrievedRow.harmed,
        retrievedRow.diverged - retrievedRow.harmed,
        distilledRow.harmed,
        distilledRow.diverged - distilledRow.harmed,
      ),
      packs_vs_retrieved: fisherOrOne(
        packsRow.harmed,
        packsRow.diverged - packsRow.harmed,
        retrievedRow.harmed,
        retrievedRow.diverged - retrievedRow.harmed,
      ),
    },
  };

  const packsQuartiles = packsCensus.harm_by_control_quartile;
  const retrievedQuartiles = retrievedCensus.harm_by_control_quartile;
  const first = (rows: readonly QuartileRow[]): QuartileRow => rows[0]!;
  const last = (rows: readonly QuartileRow[]): QuartileRow => rows[rows.length - 1]!;
  const gap = (rows: readonly QuartileRow[]): number => last(rows).rate - first(rows).rate;
  const controlsAgree =
    r426Distilled.games === r434Packs.games && r426Distilled.control_wins === r434Packs.control_wins;

  const findings: Finding[] = [
    {
      id: 'cap',
      holds: packsCensus.losses_at_cap === packsCensus.losses && retrievedCensus.losses_at_cap === retrievedCensus.losses,
      statement:
        `every memory-arm loss ended at the ${String(audit.max_steps)}-step cap: packs ${String(packsCensus.losses_at_cap)}/` +
        `${String(packsCensus.losses)} (budget_exhausted ${String(packsCensus.losses_budget_exhausted)}), retrieved ` +
        `${String(retrievedCensus.losses_at_cap)}/${String(retrievedCensus.losses)} (budget_exhausted ` +
        `${String(retrievedCensus.losses_budget_exhausted)})`,
    },
    {
      id: 'tail',
      holds: gap(packsQuartiles) > 0 && gap(retrievedQuartiles) > 0,
      statement:
        `harm rises with control effort: packs Q1 ${String(first(packsQuartiles).harmed)}/${String(first(packsQuartiles).games)} ` +
        `(${String(first(packsQuartiles).rate)}) to Q4 ${String(last(packsQuartiles).harmed)}/${String(last(packsQuartiles).games)} ` +
        `(${String(last(packsQuartiles).rate)}), retrieved Q1 ${String(first(retrievedQuartiles).harmed)}/` +
        `${String(first(retrievedQuartiles).games)} (${String(first(retrievedQuartiles).rate)}) to Q4 ` +
        `${String(last(retrievedQuartiles).harmed)}/${String(last(retrievedQuartiles).games)} (${String(last(retrievedQuartiles).rate)})`,
    },
    {
      id: 'overlap',
      holds: overlap.shared >= 3,
      statement:
        `the arms share ${String(overlap.shared)} of ${String(overlap.union)} harmed games (jaccard ${String(overlap.jaccard)}): ` +
        `packs ${String(overlap.packs_only)} only, retrieved ${String(overlap.retrieved_only)} only`,
    },
    {
      id: 'form',
      holds:
        distilledRow.harm_share < packsRow.harm_share &&
        distilledRow.harm_share < retrievedRow.harm_share &&
        form.fisher.distilled_vs_packs < 0.01,
      statement:
        `the distilled four-rule bank harmed ${String(distilledRow.harmed)}/${String(distilledRow.diverged)} ` +
        `(${String(distilledRow.harm_share)}) against packs ${String(packsRow.harmed)}/${String(packsRow.diverged)} ` +
        `(${String(packsRow.harm_share)}), Fisher p ${String(form.fisher.distilled_vs_packs)}; retrieved ` +
        `${String(retrievedRow.harmed)}/${String(retrievedRow.diverged)} (${String(retrievedRow.harm_share)}), p ` +
        `${String(form.fisher.distilled_vs_retrieved)}`,
    },
    {
      id: 'verb',
      holds:
        packsCensus.harmed_move.control_used_move >= Math.ceil((packsCensus.harmed * 3) / 4) &&
        packsCensus.harmed_move.treatment_used_move * 2 < packsCensus.harmed_move.control_used_move,
      statement:
        `on the ${String(packsCensus.harmed)} games packs harmed, the control issued move on ` +
        `${String(packsCensus.harmed_move.control_used_move)} and packs on ${String(packsCensus.harmed_move.treatment_used_move)}; ` +
        `win rate with move ${String(packsCensus.verbs.use_move.rate)} (${String(packsCensus.verbs.use_move.wins)}/` +
        `${String(packsCensus.verbs.use_move.games)}) against ${String(packsCensus.verbs.no_move.rate)} ` +
        `(${String(packsCensus.verbs.no_move.wins)}/${String(packsCensus.verbs.no_move.games)}) without it`,
    },
    {
      id: 'control-parity',
      holds: controlsAgree,
      statement:
        `the R426 distilled row and the R434 episodic rows share a control: none won ` +
        `${String(r426Distilled.control_wins)}/${String(r426Distilled.games)} in R426 and ` +
        `${String(r434Packs.control_wins)}/${String(r434Packs.games)} in R434`,
    },
  ];

  return {
    schema: HARM_CENSUS_SCHEMA,
    id: input.id,
    command: input.command,
    sources: input.sources,
    metric: HARM_CENSUS_METRIC,
    max_steps: audit.max_steps,
    audit_id: audit.id,
    arms,
    overlap,
    form,
    findings,
    limitations: [
      'Descriptive post-hoc forensics over an archived paid dispatch: no statement here was registered before the R434 shards were read, so no p-value in this record is confirmatory.',
      'The shards are archived runs at temperature zero, which is not bit-deterministic; no counterfactual replay was run, so co-occurrence of the step cap or of the move verb with a harm is not a causal claim.',
      'The distilled row is a cross-dispatch comparison (R426 against R434): both controls won the same number of games, but they are separate draws.',
      `The harm share is bounded over the diverged games of each arm (packs ${String(packsRow.diverged)}, retrieved ${String(retrievedRow.diverged)}, distilled ${String(distilledRow.diverged)}), not over all 134; a non-significant Fisher between the two episodic arms (${String(form.fisher.packs_vs_retrieved)}) is no resolved difference at this n, not equivalence.`,
    ],
  };
}

/** One-line summary printed by the command and grepped by CI. */
export function harmCensusLine(record: HarmCensusRecord): string {
  const packs = record.arms[PACKS_ARM]!;
  const retrieved = record.arms[RETRIEVED_ARM]!;
  const distilled = rowById(record.form.rows, DISTILLED_ARM);
  const packsRow = rowById(record.form.rows, PACKS_ARM);
  const retrievedRow = rowById(record.form.rows, RETRIEVED_ARM);
  const passed = record.findings.filter((finding) => finding.holds).length;
  return (
    `[alfworld-harm-census] packs=${String(packs.wins)}/${String(packs.games)} harmed=${String(packs.harmed)} ` +
    `at_cap=${String(packs.losses_at_cap)}/${String(packs.losses)} retrieved=${String(retrieved.wins)}/` +
    `${String(retrieved.games)} harmed=${String(retrieved.harmed)} at_cap=${String(retrieved.losses_at_cap)}/` +
    `${String(retrieved.losses)} overlap=${String(record.overlap.shared)} jaccard=${String(record.overlap.jaccard)} ` +
    `distilled_harm=${String(distilled.harm_share)} packs_harm=${String(packsRow.harm_share)} ` +
    `retrieved_harm=${String(retrievedRow.harm_share)} fisher=${String(record.form.fisher.distilled_vs_packs)} ` +
    `findings=${String(passed)}/${String(record.findings.length)}`
  );
}
