/**
 * R511: what does an identical re-run of one 500-task arm disagree with itself about?
 *
 * ## The question
 *
 * Three committed LongMemEval-S arms were dispatched twice with the same arm id on the same 500
 * tasks, one model (`deepseek-flash`) and one judge. The budget ladder's rungs (R496: +19 tasks,
 * R500: +14 tasks) were each a single draw of their arm and the candidate gates of R508 (8 tasks)
 * and R509 (16 tasks) are expressed in tasks. A ledger of arm-to-arm differences cannot tell a
 * mechanism from provider nondeterminism unless the size of an identical re-run's disagreement is
 * measured: where the two prompt hashes of a task are equal, the context handed to the model was
 * byte-identical and the difference in verdict is noise.
 *
 * ## What this ledger measures
 *
 * Per replicate pair it records the prompt-match count, the 2 x 2 agreement table (both correct,
 * both wrong, each side only), the net delta in tasks and points, an exact two-sided sign test on
 * the discordant tasks and the two draws' CNY cost, over all 500 tasks and over the prompt-matched
 * subset. The band is the largest absolute net delta of the three replicate pairs; the two claimed
 * ladder rungs and the two published gates are then placed against it and against the largest
 * replicate discordance. Zero calls, and `dispatchRecommended` is always false.
 */
export const LME_NOISE_SCHEMA = 'microglia.longmemeval-replicate-noise/1';
export const LME_NOISE_METRIC = 'longmemeval-replicate-noise@same-arm-replicate-band@zero-call/1';
export const LME_NOISE_FIXTURE_SCHEMA = 'microglia.longmemeval-replicate-noise-fixture/1';
export const LME_NOISE_FIXTURE_REL = 'eval/fixtures/longmemeval-replicate-noise.json';
export const LME_NOISE_SAMPLE = 500;
/** The R508 read-side self-check gate, in tasks. */
export const LME_NOISE_SELFCHECK_GATE = 8;
/** The R509 flippable pool of the claimed arm, in tasks. */
export const LME_NOISE_FLIPPABLE = 16;

export type NoiseItem = {
  readonly id: string;
  readonly promptSha256: string;
  readonly correct: boolean;
};

export type NoiseSourceArm = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly cny: number;
  readonly items: readonly NoiseItem[];
};

export type NoisePairSpec = {
  readonly id: string;
  readonly arm: string;
  readonly a: string;
  readonly b: string;
};

export type NoiseFixture = {
  readonly schema: typeof LME_NOISE_FIXTURE_SCHEMA;
  readonly source: {
    readonly records: readonly NoiseSourceArm[];
  };
  readonly pairs: readonly NoisePairSpec[];
  readonly ladder: readonly NoisePairSpec[];
};

export type NoiseCounts = {
  readonly tasks: number;
  readonly promptMatched: number;
  readonly promptMismatched: number;
  readonly bothCorrect: number;
  readonly bothWrong: number;
  readonly aOnly: number;
  readonly bOnly: number;
  readonly discordant: number;
  readonly discordancePp: number;
  readonly netTasks: number;
  readonly netPp: number;
  readonly signTestP: number;
};

export type NoisePairStats = {
  readonly id: string;
  readonly arm: string;
  readonly a: string;
  readonly b: string;
  readonly costCny: { readonly a: number; readonly b: number };
  readonly all: NoiseCounts;
  readonly matched: NoiseCounts;
};

export type ReplicateNoiseRecord = {
  readonly schema: typeof LME_NOISE_SCHEMA;
  readonly metric: typeof LME_NOISE_METRIC;
  readonly source: {
    readonly fixture: string;
    readonly fixtureSha256: string;
  };
  readonly dataset: {
    readonly records: number;
    readonly tasks: number;
    readonly pairs: number;
    readonly ladderPairs: number;
    readonly minPromptMatched: number;
  };
  readonly replicates: readonly NoisePairStats[];
  readonly ladder: readonly NoisePairStats[];
  readonly band: {
    readonly tasks: number;
    readonly pp: number;
    readonly maxDiscordant: number;
    readonly maxDiscordantPp: number;
  };
  readonly references: {
    readonly selfCheckGate: { readonly tasks: number; readonly insideBand: boolean };
    readonly flippablePool: {
      readonly tasks: number;
      readonly insideDiscordance: boolean;
      readonly aboveBand: boolean;
    };
  };
  readonly verdict: {
    readonly ladderOutsideBand: boolean;
    readonly dispatchRecommended: boolean;
    readonly reason: string;
  };
  readonly limitations: readonly string[];
};

export const LME_NOISE_LIMITATIONS: readonly string[] = [
  'the band is the spread of three replicate pairs on one fixture, one model and one judge; it is an observed range, not a confidence interval',
  'a prompt hash match proves the context was byte-identical; the answer text is never compared, so a verdict that flips is noise by construction',
  'the polarity pair was re-run after the pack rendering changed, so its prompt-matched subset is reported beside its full count',
  'the ladder rungs are single draws: sitting outside the observed band does not by itself prove a mechanism',
  'zero calls are made and the ledger never authorises a dispatch: dispatchRecommended is always false',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function ppOf(count: number, tasks: number): number {
  return tasks === 0 ? 0 : Math.round((count / tasks) * 10000) / 100;
}

/**
 * Exact two-sided sign test on the discordant tasks: the probability, under a fair coin, of a
 * net delta at least as far from zero as the one observed. Rounded to four decimals.
 */
export function signTestP(discordant: number, oneSide: number): number {
  if (discordant === 0) return 1;
  const tail = Math.min(oneSide, discordant - oneSide);
  const total = Math.pow(2, discordant);
  let term = 1;
  let sum = 0;
  for (let index = 0; index <= tail; index += 1) {
    if (index > 0) term = (term * (discordant - index + 1)) / index;
    sum += term;
  }
  return Math.round(Math.min(1, (2 * sum) / total) * 10000) / 10000;
}

function countsOf(rows: readonly { readonly matched: boolean; readonly a: boolean; readonly b: boolean }[]): NoiseCounts {
  let matched = 0;
  let bothCorrect = 0;
  let bothWrong = 0;
  let aOnly = 0;
  let bOnly = 0;
  for (const row of rows) {
    if (row.matched) matched += 1;
    if (row.a && row.b) bothCorrect += 1;
    else if (!row.a && !row.b) bothWrong += 1;
    else if (row.a) aOnly += 1;
    else bOnly += 1;
  }
  const tasks = rows.length;
  const discordant = aOnly + bOnly;
  return {
    tasks,
    promptMatched: matched,
    promptMismatched: tasks - matched,
    bothCorrect,
    bothWrong,
    aOnly,
    bOnly,
    discordant,
    discordancePp: ppOf(discordant, tasks),
    netTasks: bOnly - aOnly,
    netPp: ppOf(bOnly - aOnly, tasks),
    signTestP: signTestP(discordant, aOnly),
  };
}

type Aligned = { readonly matched: boolean; readonly a: boolean; readonly b: boolean };

function pairStats(
  spec: NoisePairSpec,
  left: NoiseSourceArm,
  right: NoiseSourceArm,
): NoisePairStats {
  const rightById = new Map(right.items.map((item) => [item.id, item]));
  const rows: Aligned[] = left.items.map((item) => {
    const other = rightById.get(item.id);
    if (other === undefined) throw new RangeError(`pair ${spec.id} misses task ${item.id} in ${right.id}`);
    return {
      matched: item.promptSha256 === other.promptSha256,
      a: item.correct,
      b: other.correct,
    };
  });
  if (rows.length !== right.items.length) {
    throw new RangeError(`pair ${spec.id} has records of different task counts`);
  }
  const matchedRows = rows.filter((row) => row.matched);
  return {
    id: spec.id,
    arm: spec.arm,
    a: spec.a,
    b: spec.b,
    costCny: { a: left.cny, b: right.cny },
    all: countsOf(rows),
    matched: countsOf(matchedRows),
  };
}

export type NoiseArmInput = {
  readonly id: string;
  readonly record: string;
  readonly sha256: string;
  readonly parsed: unknown;
};

function readArm(input: NoiseArmInput): NoiseSourceArm {
  if (!isRecord(input.parsed) || !Array.isArray(input.parsed['items'])) {
    throw new RangeError(`arm record ${input.id} must carry an items array`);
  }
  const armName = input.parsed['arm'];
  const totals = input.parsed['totals'];
  if (typeof armName !== 'string' || !isRecord(totals) || typeof totals['cny'] !== 'number') {
    throw new RangeError(`arm record ${input.id} must carry an arm name and a totals cost`);
  }
  const items: NoiseItem[] = [];
  const seen = new Set<string>();
  for (const item of input.parsed['items']) {
    if (
      !isRecord(item) ||
      typeof item['id'] !== 'string' ||
      typeof item['promptSha256'] !== 'string' ||
      typeof item['correct'] !== 'boolean'
    ) {
      throw new RangeError(`arm record ${input.id} item must carry id, promptSha256 and correct`);
    }
    if (seen.has(item['id'])) throw new RangeError(`arm record ${input.id} carries a duplicate task id`);
    seen.add(item['id']);
    items.push({ id: item['id'], promptSha256: item['promptSha256'], correct: item['correct'] });
  }
  return {
    id: input.id,
    arm: armName,
    record: input.record,
    sha256: input.sha256,
    cny: totals['cny'],
    items,
  };
}

/** The per-task digest the fixture keeps: prompt hash and verdict, never the answer text. */
export function deriveReplicateNoise(
  arms: readonly NoiseArmInput[],
  specs: { readonly pairs: readonly NoisePairSpec[]; readonly ladder: readonly NoisePairSpec[] },
): NoiseFixture {
  if (arms.length === 0) throw new RangeError('replicate noise needs at least one arm record');
  const ids = new Set<string>();
  const records: NoiseSourceArm[] = [];
  for (const input of arms) {
    if (ids.has(input.id)) throw new RangeError(`replicate noise carries a duplicate record id ${input.id}`);
    ids.add(input.id);
    records.push(readArm(input));
  }
  return {
    schema: LME_NOISE_FIXTURE_SCHEMA,
    source: { records },
    pairs: specs.pairs.map((spec) => ({ ...spec })),
    ladder: specs.ladder.map((spec) => ({ ...spec })),
  };
}

/** Structural validation of a replicate-noise fixture. */export function checkNoiseFixture(value: unknown): NoiseFixture {
  if (!isRecord(value)) throw new RangeError('replicate noise fixture must be an object');
  if (value['schema'] !== LME_NOISE_FIXTURE_SCHEMA) {
    throw new RangeError(`replicate noise fixture schema must be ${LME_NOISE_FIXTURE_SCHEMA}`);
  }
  const source = value['source'];
  if (!isRecord(source) || !Array.isArray(source['records']) || source['records'].length === 0) {
    throw new RangeError('replicate noise fixture source must carry at least one record');
  }
  const records: NoiseSourceArm[] = [];
  for (const arm of source['records']) {
    if (
      !isRecord(arm) ||
      typeof arm['id'] !== 'string' ||
      typeof arm['arm'] !== 'string' ||
      typeof arm['record'] !== 'string' ||
      typeof arm['sha256'] !== 'string' ||
      typeof arm['cny'] !== 'number' ||
      !Array.isArray(arm['items']) ||
      arm['items'].length === 0
    ) {
      throw new RangeError('replicate noise fixture record must carry id, arm, record, sha256, cny and items');
    }
    const items: NoiseItem[] = [];
    for (const item of arm['items']) {
      if (
        !isRecord(item) ||
        typeof item['id'] !== 'string' ||
        typeof item['promptSha256'] !== 'string' ||
        typeof item['correct'] !== 'boolean'
      ) {
        throw new RangeError('replicate noise fixture item must carry id, promptSha256 and correct');
      }
      items.push({ id: item['id'], promptSha256: item['promptSha256'], correct: item['correct'] });
    }
    records.push({
      id: arm['id'],
      arm: arm['arm'],
      record: arm['record'],
      sha256: arm['sha256'],
      cny: arm['cny'],
      items,
    });
  }
  const readPairs = (field: 'pairs' | 'ladder'): NoisePairSpec[] => {
    const raw = value[field];
    if (!Array.isArray(raw) || raw.length === 0) {
      throw new RangeError(`replicate noise fixture ${field} must be a non-empty array`);
    }
    const specs: NoisePairSpec[] = [];
    for (const spec of raw) {
      if (
        !isRecord(spec) ||
        typeof spec['id'] !== 'string' ||
        typeof spec['arm'] !== 'string' ||
        typeof spec['a'] !== 'string' ||
        typeof spec['b'] !== 'string'
      ) {
        throw new RangeError(`replicate noise fixture ${field} entry must carry id, arm, a and b`);
      }
      specs.push({ id: spec['id'], arm: spec['arm'], a: spec['a'], b: spec['b'] });
    }
    return specs;
  };
  return {
    schema: LME_NOISE_FIXTURE_SCHEMA,
    source: { records },
    pairs: readPairs('pairs'),
    ladder: readPairs('ladder'),
  };
}

function pairOfRecords(
  fixture: NoiseFixture,
  spec: NoisePairSpec,
  requireSameArm: boolean,
): NoisePairStats {
  const left = fixture.source.records.find((arm) => arm.id === spec.a);
  const right = fixture.source.records.find((arm) => arm.id === spec.b);
  if (left === undefined || right === undefined) {
    throw new RangeError(`pair ${spec.id} names a record the fixture does not carry`);
  }
  if (requireSameArm && left.arm !== right.arm) {
    throw new RangeError(`replicate pair ${spec.id} mixes two arms: ${left.arm} and ${right.arm}`);
  }
  return pairStats(spec, left, right);
}

/**
 * Build the noise ledger from the fixture. Every field is a function of the fixture's per-task
 * correctness flags and prompt hashes, so `--check` rebuilds the record byte for byte without
 * touching the seven arm records it was derived from.
 */
export function buildReplicateNoiseRecord(
  fixture: NoiseFixture,
  source: ReplicateNoiseRecord['source'],
): ReplicateNoiseRecord {
  if (fixture.schema !== LME_NOISE_FIXTURE_SCHEMA) {
    throw new RangeError(`replicate noise fixture schema mismatch: ${String(fixture.schema)}`);
  }
  if (fixture.pairs.length === 0) throw new RangeError('replicate noise needs at least one replicate pair');
  const replicates = fixture.pairs.map((spec) => pairOfRecords(fixture, spec, true));
  const ladder = fixture.ladder.map((spec) => pairOfRecords(fixture, spec, false));
  let bandTasks = 0;
  let maxDiscordant = 0;
  let minPromptMatched = Number.POSITIVE_INFINITY;
  for (const stats of replicates) {
    bandTasks = Math.max(bandTasks, Math.abs(stats.all.netTasks));
    maxDiscordant = Math.max(maxDiscordant, stats.all.discordant);
    minPromptMatched = Math.min(minPromptMatched, stats.all.promptMatched);
  }
  const tasks = replicates[0]!.all.tasks;
  const bandPp = ppOf(bandTasks, tasks);
  const maxDiscordantPp = ppOf(maxDiscordant, tasks);
  const ladderOutsideBand = ladder.every((stats) => Math.abs(stats.all.netTasks) > bandTasks);
  const gateInsideBand = LME_NOISE_SELFCHECK_GATE <= bandTasks;
  const flippableInsideDiscordance = LME_NOISE_FLIPPABLE <= maxDiscordant;
  const flippableAboveBand = LME_NOISE_FLIPPABLE > bandTasks;
  const rungText = ladder
    .map((stats) => `${stats.id} ${String(stats.all.netTasks)} tasks`)
    .join(', ');
  const reason =
    `two draws of one arm disagree on ${String(Math.min(...replicates.map((stats) => stats.all.discordant)))}-` +
    `${String(maxDiscordant)} of ${String(tasks)} tasks while their net drift stays within ${String(bandTasks)} tasks (${bandPp.toFixed(2)} pp); ` +
    `the claimed rungs (${rungText}) ${ladderOutsideBand ? 'all sit outside' : 'do not all sit outside'} that band; ` +
    `the ${String(LME_NOISE_SELFCHECK_GATE)}-task self-check gate ${gateInsideBand ? 'sits inside' : 'sits outside'} the band and the ` +
    `${String(LME_NOISE_FLIPPABLE)}-task flippable pool ${flippableInsideDiscordance ? 'sits inside' : 'sits outside'} the replicate discordance` +
    `${flippableAboveBand ? ' and above the band' : ' and inside the band'}; ` +
    `a single draw cannot separate a mechanism of this size from provider nondeterminism and dispatchRecommended is false`;
  return {
    schema: LME_NOISE_SCHEMA,
    metric: LME_NOISE_METRIC,
    source,
    dataset: {
      records: fixture.source.records.length,
      tasks,
      pairs: replicates.length,
      ladderPairs: ladder.length,
      minPromptMatched,
    },
    replicates,
    ladder,
    band: { tasks: bandTasks, pp: bandPp, maxDiscordant, maxDiscordantPp },
    references: {
      selfCheckGate: { tasks: LME_NOISE_SELFCHECK_GATE, insideBand: gateInsideBand },
      flippablePool: {
        tasks: LME_NOISE_FLIPPABLE,
        insideDiscordance: flippableInsideDiscordance,
        aboveBand: flippableAboveBand,
      },
    },
    verdict: {
      ladderOutsideBand,
      dispatchRecommended: false,
      reason,
    },
    limitations: LME_NOISE_LIMITATIONS,
  };
}

/** Replay a stored noise record from the fixture and check its provenance. */
export function replayReplicateNoise(
  record: ReplicateNoiseRecord,
  fixture: NoiseFixture,
): ReplicateNoiseRecord {
  if (record.schema !== LME_NOISE_SCHEMA) {
    throw new RangeError(`replicate noise record schema mismatch: ${String(record.schema)}`);
  }
  if (record.metric !== LME_NOISE_METRIC) {
    throw new RangeError(`replicate noise record metric mismatch: ${String(record.metric)}`);
  }
  if (record.dataset.records !== fixture.source.records.length) {
    throw new RangeError('replicate noise record was built from a different fixture');
  }
  return buildReplicateNoiseRecord(fixture, record.source);
}

/** Deterministic readback lines for the noise ledger. */
export function replicateNoiseLines(record: ReplicateNoiseRecord): string[] {
  const { dataset, band, references, verdict } = record;
  const line = (stats: NoisePairStats, tag: string): string =>
    `[longmemeval-replicate-noise] ${tag} ${stats.id} arm=${stats.arm} a=${stats.a} b=${stats.b} ` +
    `promptMatched=${String(stats.all.promptMatched)}/${String(stats.all.tasks)} matchedSubset=${String(stats.matched.tasks)} ` +
    `bothCorrect=${String(stats.all.bothCorrect)} bothWrong=${String(stats.all.bothWrong)} aOnly=${String(stats.all.aOnly)} bOnly=${String(stats.all.bOnly)} ` +
    `discordant=${String(stats.all.discordant)} (${stats.all.discordancePp.toFixed(2)} pp) net=${String(stats.all.netTasks)} (${stats.all.netPp.toFixed(2)} pp) ` +
    `signTestP=${stats.all.signTestP.toFixed(4)} matchedNet=${String(stats.matched.netTasks)} costCny=${stats.costCny.a.toFixed(4)}/${stats.costCny.b.toFixed(4)}`;
  return [
    `[longmemeval-replicate-noise] record=same-arm-noise fixture=${record.source.fixture}`,
    `[longmemeval-replicate-noise] dataset records=${String(dataset.records)} tasks=${String(dataset.tasks)} pairs=${String(dataset.pairs)} ladderPairs=${String(dataset.ladderPairs)} minPromptMatched=${String(dataset.minPromptMatched)}`,
    ...record.replicates.map((stats) => line(stats, 'replicate')),
    ...record.ladder.map((stats) => line(stats, 'ladder')),
    `[longmemeval-replicate-noise] band tasks=${String(band.tasks)} pp=${band.pp.toFixed(2)} maxDiscordant=${String(band.maxDiscordant)} maxDiscordantPp=${band.maxDiscordantPp.toFixed(2)}`,
    `[longmemeval-replicate-noise] references selfCheckGate=${String(references.selfCheckGate.tasks)} insideBand=${String(references.selfCheckGate.insideBand)} flippablePool=${String(references.flippablePool.tasks)} insideDiscordance=${String(references.flippablePool.insideDiscordance)} aboveBand=${String(references.flippablePool.aboveBand)}`,
    `[longmemeval-replicate-noise] verdict ladderOutsideBand=${String(verdict.ladderOutsideBand)} dispatchRecommended=${String(verdict.dispatchRecommended)}`,
    `[longmemeval-replicate-noise] reason ${verdict.reason}`,
  ];
}
