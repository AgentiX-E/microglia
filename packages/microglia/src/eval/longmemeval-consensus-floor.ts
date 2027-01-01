/**
 * R509: how much of the claimed 48k arm's residual does the committed arm family already solve — and
 * how much is solved by no arm at all?
 *
 * ## The question
 *
 * Fourteen committed 500-task LongMemEval-S records share one model (`deepseek-flash`), one judge
 * (`thinking` off at 512 under the R499 repair on the claimed arm) and one released fixture, and
 * differ only in how the same conversation history is chunked, packed and read. R492/R493 showed
 * that eight of them render the same retrieval set, and R503 showed that a read-side re-form can
 * even cost accuracy. The residual of the claimed 48k arm (60 misses) therefore splits in two:
 * tasks a sibling read form already answers (read-form-flippable) and tasks no committed arm
 * answers (the structural floor of this family).
 *
 * ## What this ledger measures
 *
 * Per task it records the correctness vector over the committed arms and the R502 ledger class and
 * reason. From that it computes the family oracle (the union: the per-task maximum over the
 * family), the structural floor (tasks no arm solves), the per-arm unique contribution and missed
 * union, and the split of the claimed arm's misses into flippable and structural. The oracle is a
 * ceiling for read-form selection by a per-task oracle, not an achievable single-arm result, so
 * `dispatchRecommended` is always false.
 */
export const LME_CONSENSUS_SCHEMA = 'microglia.longmemeval-consensus-floor/1';
export const LME_CONSENSUS_METRIC = 'longmemeval-consensus-floor@arm-family-oracle@zero-call/1';
export const LME_CONSENSUS_FIXTURE_SCHEMA = 'microglia.longmemeval-consensus-floor-fixture/1';
export const LME_CONSENSUS_FIXTURE_REL = 'eval/fixtures/longmemeval-consensus-floor.json';
export const LME_CONSENSUS_SAMPLE = 500;
/** The record id of the claimed 48k arm inside the family. */
export const LME_CONSENSUS_CLAIMED = 'window-budget48k-r500';
/** The structural floor must be at least this many tasks to call the residual structural. */
export const LME_CONSENSUS_FLOOR_GATE = 30;
/** The flippable headroom must be at least this many tasks to call sibling read forms useful. */
export const LME_CONSENSUS_FLIPPABLE_GATE = 8;
/** The family oracle must stay below this accuracy to call read-form selection insufficient. */
export const LME_CONSENSUS_ORACLE_GATE_PP = 95;

export type ConsensusArm = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
};

export type ConsensusRow = {
  readonly id: string;
  readonly type: string;
  readonly reason: string;
  readonly taskClass: string;
  readonly correct: readonly boolean[];
};

export type ConsensusFixture = {
  readonly schema: typeof LME_CONSENSUS_FIXTURE_SCHEMA;
  readonly source: {
    readonly ledger: string;
    readonly ledgerSha256: string;
    readonly arms: readonly ConsensusArm[];
  };
  readonly tasks: number;
  readonly rows: readonly ConsensusRow[];
};

export type ConsensusArmSummary = {
  readonly id: string;
  readonly arm: string;
  readonly correct: number;
  readonly accuracyPp: number;
  readonly missedUnion: number;
  readonly uniqueHits: number;
};

export type ConsensusSplit = {
  readonly byClass: Readonly<Record<string, number>>;
  readonly byReason: Readonly<Record<string, number>>;
};

export type ConsensusRecord = {
  readonly schema: typeof LME_CONSENSUS_SCHEMA;
  readonly metric: typeof LME_CONSENSUS_METRIC;
  readonly source: ConsensusFixture['source'];
  readonly dataset: {
    readonly tasks: number;
    readonly arms: number;
    readonly claimed: {
      readonly id: string;
      readonly arm: string;
      readonly correct: number;
      readonly accuracyPp: number;
    };
  };
  readonly stability: {
    readonly union: number;
    readonly unionPp: number;
    readonly floor: number;
    readonly floorPp: number;
    readonly solvedByAll: number;
    readonly histogram: readonly { readonly solvedBy: number; readonly tasks: number }[];
  };
  readonly claimed: {
    readonly misses: number;
    readonly structural: number;
    readonly flippable: number;
    readonly flippablePp: number;
    readonly hitsSolvedByAll: number;
  };
  readonly split: {
    readonly structural: ConsensusSplit;
    readonly flippable: ConsensusSplit;
  };
  readonly family: readonly ConsensusArmSummary[];
  readonly verdict: {
    readonly floorGate: number;
    readonly flippableGate: number;
    readonly oracleGatePp: number;
    readonly floorHolds: boolean;
    readonly flippableHolds: boolean;
    readonly oracleBelowGate: boolean;
    readonly dispatchRecommended: boolean;
    readonly reason: string;
  };
  readonly limitations: readonly string[];
};

export const LME_CONSENSUS_LIMITATIONS: readonly string[] = [
  'the family mixes read forms and pack budgets (the 14k window up to the claimed 48k arm), so the union is a per-task maximum over a heterogeneous family rather than one treatment contrast',
  'the stored verdicts of each record are used as committed; the R499 judge-tail repair is a separate documented correction and is not applied here',
  'the family oracle is not achievable by any single arm: it is a ceiling for read-form selection by a per-task oracle, not a method',
  'solvedBy counts include the claimed arm itself, and the flippable count reads the claimed arm misses that at least one sibling arm solves',
  'no model call is made and the ledger never authorises a dispatch: dispatchRecommended is always false',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function ppOf(count: number, tasks: number): number {
  return tasks === 0 ? 0 : Math.round((count / tasks) * 10000) / 100;
}

function sortedCounts(counts: Map<string, number>): Record<string, number> {
  const ordered: Record<string, number> = {};
  for (const key of [...counts.keys()].sort()) ordered[key] = counts.get(key)!;
  return ordered;
}

export type ConsensusArmInput = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
  readonly parsed: unknown;
};

function armCorrect(parsed: unknown): Map<string, boolean> {
  if (!isRecord(parsed) || !Array.isArray(parsed['items'])) {
    throw new RangeError('arm record must carry an items array');
  }
  const map = new Map<string, boolean>();
  for (const item of parsed['items']) {
    if (!isRecord(item) || typeof item['id'] !== 'string' || typeof item['correct'] !== 'boolean') {
      throw new RangeError('arm record item must carry an id and a correct flag');
    }
    if (map.has(item['id'])) throw new RangeError('arm record carries a duplicate task id');
    map.set(item['id'], item['correct']);
  }
  return map;
}

/** The ledger rows of the family: class and reason per task, in ledger order. */
export function deriveConsensusFloor(
  arms: readonly ConsensusArmInput[],
  ledger: unknown,
  ledgerPath: { readonly ledger: string; readonly ledgerSha256: string },
): ConsensusFixture {
  if (arms.length === 0) {
    throw new RangeError('consensus floor needs at least one arm record');
  }
  if (!isRecord(ledger) || !Array.isArray(ledger['rows'])) {
    throw new RangeError('residual ledger must carry a rows array');
  }
  const perArm: Map<string, boolean>[] = [];
  for (const arm of arms) perArm.push(armCorrect(arm.parsed));
  const claimedIndex = arms.findIndex((arm) => arm.id === LME_CONSENSUS_CLAIMED);
  if (claimedIndex === -1) throw new RangeError('consensus floor needs the claimed 48k arm');
  const claimedMap = perArm[claimedIndex]!;
  const rows: ConsensusRow[] = [];
  const seen = new Set<string>();
  for (const row of ledger['rows']) {
    if (
      !isRecord(row) ||
      typeof row['id'] !== 'string' ||
      typeof row['type'] !== 'string' ||
      typeof row['reason'] !== 'string' ||
      !isRecord(row['treatment']) ||
      typeof row['treatment']['taskClass'] !== 'string'
    ) {
      throw new RangeError('residual ledger row must carry id, type, reason and treatment class');
    }
    if (seen.has(row['id'])) throw new RangeError('residual ledger carries a duplicate task id');
    seen.add(row['id']);
    if (!claimedMap.has(row['id'])) {
      throw new RangeError('the claimed arm record is missing a ledger task');
    }
    const correct: boolean[] = [];
    for (const map of perArm) {
      const flag = map.get(row['id']);
      if (flag === undefined) throw new RangeError('an arm record is missing a ledger task');
      correct.push(flag);
    }
    rows.push({
      id: row['id'],
      type: row['type'],
      reason: row['reason'],
      taskClass: row['treatment']['taskClass'],
      correct,
    });
  }
  return {
    schema: LME_CONSENSUS_FIXTURE_SCHEMA,
    source: {
      ledger: ledgerPath.ledger,
      ledgerSha256: ledgerPath.ledgerSha256,
      arms: arms.map(({ id, arm, record, sha256 }) => ({ id, arm, record, sha256 })),
    },
    tasks: rows.length,
    rows,
  };
}

/** Structural validation of a consensus floor fixture. */
export function checkConsensusFloor(value: unknown): ConsensusFixture {
  if (!isRecord(value)) throw new RangeError('consensus floor fixture must be an object');
  if (value['schema'] !== LME_CONSENSUS_FIXTURE_SCHEMA) {
    throw new RangeError(`consensus floor fixture schema must be ${LME_CONSENSUS_FIXTURE_SCHEMA}`);
  }
  const source = value['source'];
  if (
    !isRecord(source) ||
    typeof source['ledger'] !== 'string' ||
    typeof source['ledgerSha256'] !== 'string' ||
    !Array.isArray(source['arms']) ||
    source['arms'].length === 0
  ) {
    throw new RangeError('consensus floor fixture source must name a ledger and at least one arm');
  }
  const arms: ConsensusArm[] = [];
  for (const arm of source['arms']) {
    if (
      !isRecord(arm) ||
      typeof arm['id'] !== 'string' ||
      typeof arm['arm'] !== 'string' ||
      typeof arm['record'] !== 'string' ||
      typeof arm['sha256'] !== 'string'
    ) {
      throw new RangeError('consensus floor fixture arm must carry id, arm, record and sha256');
    }
    arms.push({ id: arm['id'], arm: arm['arm'], record: arm['record'], sha256: arm['sha256'] });
  }
  const rows = value['rows'];
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new RangeError('consensus floor fixture rows must be a non-empty array');
  }
  const checked: ConsensusRow[] = [];
  for (const row of rows) {
    if (
      !isRecord(row) ||
      typeof row['id'] !== 'string' ||
      typeof row['type'] !== 'string' ||
      typeof row['reason'] !== 'string' ||
      typeof row['taskClass'] !== 'string' ||
      !Array.isArray(row['correct']) ||
      row['correct'].length !== arms.length ||
      !row['correct'].every((flag) => typeof flag === 'boolean')
    ) {
      throw new RangeError('consensus floor fixture row carries a missing or mistyped field');
    }
    checked.push({
      id: row['id'],
      type: row['type'],
      reason: row['reason'],
      taskClass: row['taskClass'],
      correct: row['correct'] as boolean[],
    });
  }
  if (value['tasks'] !== checked.length) {
    throw new RangeError('consensus floor fixture tasks must equal its row count');
  }
  return {
    schema: LME_CONSENSUS_FIXTURE_SCHEMA,
    source: { ledger: source['ledger'], ledgerSha256: source['ledgerSha256'], arms },
    tasks: checked.length,
    rows: checked,
  };
}

function splitOf(rows: readonly ConsensusRow[]): ConsensusSplit {
  const byClass = new Map<string, number>();
  const byReason = new Map<string, number>();
  for (const row of rows) {
    byClass.set(row.taskClass, (byClass.get(row.taskClass) ?? 0) + 1);
    byReason.set(row.reason, (byReason.get(row.reason) ?? 0) + 1);
  }
  return { byClass: sortedCounts(byClass), byReason: sortedCounts(byReason) };
}

/**
 * Build the ledger record from the fixture. Every field is a function of the rows, so `--check`
 * rebuilds it byte for byte without reading the fourteen arm records it was derived from.
 */
export function buildConsensusFloorRecord(fixture: ConsensusFixture): ConsensusRecord {
  if (fixture.schema !== LME_CONSENSUS_FIXTURE_SCHEMA) {
    throw new RangeError(`consensus floor fixture schema mismatch: ${String(fixture.schema)}`);
  }
  const { arms } = fixture.source;
  const claimedIndex = arms.findIndex((arm) => arm.id === LME_CONSENSUS_CLAIMED);
  if (claimedIndex === -1) throw new RangeError('consensus floor fixture has no claimed arm');
  const rows = fixture.rows;
  const armCount = arms.length;
  const solvedByOf = (row: ConsensusRow): number => row.correct.filter(Boolean).length;
  const unionRows = rows.filter((row) => solvedByOf(row) > 0);
  const floorRows = rows.filter((row) => solvedByOf(row) === 0);
  const claimedCorrectRows = rows.filter((row) => row.correct[claimedIndex]);
  const hitRows = rows.filter((row) => !row.correct[claimedIndex]);
  const structuralRows = hitRows.filter((row) => solvedByOf(row) === 0);
  const flippableRows = hitRows.filter((row) => solvedByOf(row) > 0);
  const histogram: { solvedBy: number; tasks: number }[] = [];
  for (let count = 0; count <= armCount; count += 1) {
    const tasks = rows.filter((row) => solvedByOf(row) === count).length;
    if (tasks > 0) histogram.push({ solvedBy: count, tasks });
  }
  const armsSummaries: ConsensusArmSummary[] = arms.map((arm, index) => {
    const correct = rows.filter((row) => row.correct[index]).length;
    const uniqueHits = rows.filter((row) => row.correct[index] && solvedByOf(row) === 1).length;
    return {
      id: arm.id,
      arm: arm.arm,
      correct,
      accuracyPp: ppOf(correct, rows.length),
      missedUnion: unionRows.length - correct,
      uniqueHits,
    };
  });
  const claimedSummary = armsSummaries[claimedIndex]!;
  const unionPp = ppOf(unionRows.length, rows.length);
  const floorPp = ppOf(floorRows.length, rows.length);
  const flippablePp = ppOf(flippableRows.length, rows.length);
  const floorHolds = floorRows.length >= LME_CONSENSUS_FLOOR_GATE;
  const flippableHolds = flippableRows.length >= LME_CONSENSUS_FLIPPABLE_GATE;
  const oracleBelowGate = unionPp < LME_CONSENSUS_ORACLE_GATE_PP;
  const reason =
    `no committed arm solves ${String(floorRows.length)} of ${String(rows.length)} tasks (${floorPp.toFixed(2)} pp) ` +
    `and ${String(flippableRows.length)} of the claimed 48k arm's ${String(hitRows.length)} misses are solved by a sibling arm; ` +
    `the family oracle is ${String(unionRows.length)}/${String(rows.length)} = ${unionPp.toFixed(2)} pp against the ${String(LME_CONSENSUS_ORACLE_GATE_PP)} pp gate, ` +
    `so read-form selection alone leaves ${floorPp.toFixed(2)} pp unreachable and the next lever must change what is written or how a task is decided`;
  return {
    schema: LME_CONSENSUS_SCHEMA,
    metric: LME_CONSENSUS_METRIC,
    source: { ...fixture.source, arms },
    dataset: {
      tasks: rows.length,
      arms: armCount,
      claimed: {
        id: claimedSummary.id,
        arm: claimedSummary.arm,
        correct: claimedSummary.correct,
        accuracyPp: claimedSummary.accuracyPp,
      },
    },
    stability: {
      union: unionRows.length,
      unionPp,
      floor: floorRows.length,
      floorPp,
      solvedByAll: rows.filter((row) => solvedByOf(row) === armCount).length,
      histogram,
    },
    claimed: {
      misses: hitRows.length,
      structural: structuralRows.length,
      flippable: flippableRows.length,
      flippablePp,
      hitsSolvedByAll: claimedCorrectRows.filter((row) => solvedByOf(row) === armCount).length,
    },
    split: {
      structural: splitOf(structuralRows),
      flippable: splitOf(flippableRows),
    },
    family: armsSummaries,
    verdict: {
      floorGate: LME_CONSENSUS_FLOOR_GATE,
      flippableGate: LME_CONSENSUS_FLIPPABLE_GATE,
      oracleGatePp: LME_CONSENSUS_ORACLE_GATE_PP,
      floorHolds,
      flippableHolds,
      oracleBelowGate,
      dispatchRecommended: false,
      reason,
    },
    limitations: LME_CONSENSUS_LIMITATIONS,
  };
}

/** Replay a stored ledger record from its fixture and compare it with the stored copy. */
export function replayConsensusFloor(
  record: ConsensusRecord,
  fixture: ConsensusFixture,
): ConsensusRecord {
  if (record.schema !== LME_CONSENSUS_SCHEMA) {
    throw new RangeError(`consensus floor record schema mismatch: ${String(record.schema)}`);
  }
  if (record.metric !== LME_CONSENSUS_METRIC) {
    throw new RangeError(`consensus floor record metric mismatch: ${String(record.metric)}`);
  }
  if (record.source.ledgerSha256 !== fixture.source.ledgerSha256) {
    throw new RangeError('consensus floor record was derived from a different ledger');
  }
  return buildConsensusFloorRecord(fixture);
}

/** Deterministic readback lines for the ledger. */
export function consensusFloorLines(record: ConsensusRecord): string[] {
  const { dataset, stability, claimed, split, verdict } = record;
  const pairs = (counts: Readonly<Record<string, number>>): string =>
    Object.entries(counts)
      .map(([key, value]) => `${key}:${String(value)}`)
      .join(',');
  return [
    `[longmemeval-consensus-floor] record=arm-family ledger=${record.source.ledger} arms=${String(dataset.arms)}`,
    `[longmemeval-consensus-floor] dataset tasks=${String(dataset.tasks)} claimed=${String(dataset.claimed.correct)}/${String(dataset.tasks)} (${dataset.claimed.accuracyPp.toFixed(2)} pp)`,
    `[longmemeval-consensus-floor] stability union=${String(stability.union)} (${stability.unionPp.toFixed(2)} pp) floor=${String(stability.floor)} (${stability.floorPp.toFixed(2)} pp) solvedByAll=${String(stability.solvedByAll)}`,
    `[longmemeval-consensus-floor] histogram ${stability.histogram
      .map((bucket) => `${String(bucket.solvedBy)}:${String(bucket.tasks)}`)
      .join(',')}`,
    `[longmemeval-consensus-floor] claimed misses=${String(claimed.misses)} structural=${String(claimed.structural)} flippable=${String(claimed.flippable)} (${claimed.flippablePp.toFixed(2)} pp) hitsSolvedByAll=${String(claimed.hitsSolvedByAll)}`,
    `[longmemeval-consensus-floor] structural byClass ${pairs(split.structural.byClass)} byReason ${pairs(split.structural.byReason)}`,
    `[longmemeval-consensus-floor] flippable byClass ${pairs(split.flippable.byClass)} byReason ${pairs(split.flippable.byReason)}`,
    ...record.family.map(
      (arm) =>
        `[longmemeval-consensus-floor] arm ${arm.id} correct=${String(arm.correct)} accuracyPp=${arm.accuracyPp.toFixed(2)} missedUnion=${String(arm.missedUnion)} uniqueHits=${String(arm.uniqueHits)}`,
    ),
    `[longmemeval-consensus-floor] verdict floorGate=${String(verdict.floorGate)} floorHolds=${String(verdict.floorHolds)} flippableGate=${String(verdict.flippableGate)} flippableHolds=${String(verdict.flippableHolds)} oracleGatePp=${String(verdict.oracleGatePp)} oracleBelowGate=${String(verdict.oracleBelowGate)} dispatchRecommended=${String(verdict.dispatchRecommended)}`,
    `[longmemeval-consensus-floor] reason ${verdict.reason}`,
  ];
}
