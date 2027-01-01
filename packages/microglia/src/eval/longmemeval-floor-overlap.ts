/**
 * R510: how much of each R502 mechanism candidate still has targets above the family floor?
 *
 * ## The question
 *
 * R502 scored three mechanism candidates over the claimed 48k arm's 60 misses:
 * `read-rehearsal` (29 targets, 5.8 pp), `write-fact-index` (22 targets, 4.4 pp) and
 * `abstention-policy` (9 targets, 1.8 pp). R509 then measured the committed family of fourteen
 * 500-task arms: the family oracle is 456/500 and 44 of the claimed arm's 60 misses are solved by
 * no arm at all. A candidate's ceiling over the claimed arm is therefore not the ceiling of the
 * mechanism: a target a sibling arm already solves buys nothing over the family oracle, and a
 * candidate whose targets are mostly flippable is chasing what another read form already does.
 *
 * ## What this ledger measures
 *
 * It re-applies each R502 target predicate to the R509 fixture (per-task correctness vector over
 * the fourteen arms, R502 ledger class and reason) and splits each candidate's targets into
 * structural (solved by no arm) and flippable (solved by a sibling arm), with the ceiling over the
 * claimed arm and the incremental ceiling over the family oracle. A candidate clears the
 * incremental gate iff it carries at least 8 structural targets (8 x 0.2 pp = 1.6 pp). Zero calls,
 * and `dispatchRecommended` is always false.
 */
import type { ConsensusFixture, ConsensusRow } from './longmemeval-consensus-floor.js';

export const LME_OVERLAP_SCHEMA = 'microglia.longmemeval-floor-overlap/1';
export const LME_OVERLAP_METRIC = 'longmemeval-floor-overlap@candidate-incremental-ceiling@zero-call/1';
export const LME_OVERLAP_CONSENSUS_FIXTURE_REL = 'eval/fixtures/longmemeval-consensus-floor.json';
export const LME_OVERLAP_CONSENSUS_RECORD = 'eval/results/poc-longmemeval-consensus-floor-r509.json';
export const LME_OVERLAP_SAMPLE = 500;
/** Minimum structural targets a candidate must carry to keep an incremental ceiling worth buying. */
export const LME_OVERLAP_SEGMENT_GATE = 8;

export const LME_OVERLAP_CANDIDATES = [
  { id: 'read-rehearsal', side: 'read', extraCall: false },
  { id: 'write-fact-index', side: 'write', extraCall: true },
  { id: 'abstention-policy', side: 'read', extraCall: false },
] as const;
export type OverlapCandidateId = (typeof LME_OVERLAP_CANDIDATES)[number]['id'];

const COVERAGE_CLASSES: readonly string[] = ['truncated', 'unretGold', 'unretOther', 'numeric'];
const REFUSAL_REASONS: readonly string[] = ['abstention', 'preference'];

export type OverlapCandidate = {
  readonly id: OverlapCandidateId;
  readonly side: 'read' | 'write';
  readonly extraCall: boolean;
  readonly targeted: number;
  readonly structural: number;
  readonly flippable: number;
  readonly ceilingPp: number;
  readonly incrementalPp: number;
  readonly qualifies: boolean;
  readonly incrementalQualifies: boolean;
};

export type FloorOverlapRecord = {
  readonly schema: typeof LME_OVERLAP_SCHEMA;
  readonly metric: typeof LME_OVERLAP_METRIC;
  readonly source: {
    readonly consensusFixture: string;
    readonly consensusFixtureSha256: string;
    readonly consensusRecord: string;
    readonly consensusRecordSha256: string;
  };
  readonly dataset: {
    readonly tasks: number;
    readonly arms: number;
    readonly claimedCorrect: number;
    readonly misses: number;
    readonly floor: number;
    readonly flippable: number;
  };
  readonly candidates: readonly OverlapCandidate[];
  readonly verdict: {
    readonly segmentGate: number;
    readonly bestIncremental: number;
    readonly bestIncrementalPp: number;
    readonly anyIncrementalQualifies: boolean;
    readonly dispatchRecommended: boolean;
    readonly reason: string;
  };
  readonly limitations: readonly string[];
};

export const LME_OVERLAP_LIMITATIONS: readonly string[] = [
  'the candidate targets are the R502 predicates re-applied to the R509 fixture; no gold text or model output is read here',
  'structural and flippable are relative to the fourteen committed arms and to the claimed 48k arm misses',
  'the ceilings are task-count ceilings at 0.2 pp per task, not modelled recovery probabilities',
  'a flippable target says a sibling read form solves the task, not that the candidate mechanism can',
  'zero calls are made and the ledger never authorises a dispatch: dispatchRecommended is always false',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function ppOf(count: number, tasks: number): number {
  return tasks === 0 ? 0 : Math.round((count / tasks) * 10000) / 100;
}

/** Whether a claimed-arm miss falls inside the R502 target predicate of one candidate. */
export function isCandidateTarget(id: OverlapCandidateId, row: ConsensusRow): boolean {
  if (id === 'read-rehearsal') return row.taskClass === 'full' || row.reason === 'tokenless';
  if (id === 'write-fact-index') return COVERAGE_CLASSES.includes(row.taskClass);
  return REFUSAL_REASONS.includes(row.reason);
}

export type FloorOverlapSource = FloorOverlapRecord['source'];

function checkSource(value: unknown): FloorOverlapSource {
  if (
    !isRecord(value) ||
    typeof value['consensusFixture'] !== 'string' ||
    typeof value['consensusFixtureSha256'] !== 'string' ||
    typeof value['consensusRecord'] !== 'string' ||
    typeof value['consensusRecordSha256'] !== 'string'
  ) {
    throw new RangeError('floor overlap source must name the consensus fixture, its record and their hashes');
  }
  return {
    consensusFixture: value['consensusFixture'],
    consensusFixtureSha256: value['consensusFixtureSha256'],
    consensusRecord: value['consensusRecord'],
    consensusRecordSha256: value['consensusRecordSha256'],
  };
}

/**
 * Build the overlap ledger from the R509 fixture. Every field is a function of the fixture rows,
 * so `--check` rebuilds the record byte for byte without touching the fourteen arm records.
 */
export function buildFloorOverlapRecord(
  consensus: ConsensusFixture,
  source: unknown,
  claimedId: string,
): FloorOverlapRecord {
  const checkedSource = checkSource(source);
  const arms = consensus.source.arms;
  const claimedIndex = arms.findIndex((arm) => arm.id === claimedId);
  if (claimedIndex === -1) throw new RangeError('floor overlap needs the claimed arm inside the consensus fixture');
  const rows = consensus.rows;
  const solvedBy = (row: ConsensusRow): number => row.correct.filter(Boolean).length;
  const misses = rows.filter((row) => !row.correct[claimedIndex]);
  const floor = rows.filter((row) => solvedBy(row) === 0);
  const flippable = misses.filter((row) => solvedBy(row) > 0);
  const candidates: OverlapCandidate[] = LME_OVERLAP_CANDIDATES.map((spec) => {
    const targets = misses.filter((row) => isCandidateTarget(spec.id, row));
    const structural = targets.filter((row) => solvedBy(row) === 0).length;
    const covered = targets.length - structural;
    return {
      id: spec.id,
      side: spec.side,
      extraCall: spec.extraCall,
      targeted: targets.length,
      structural,
      flippable: covered,
      ceilingPp: ppOf(targets.length, rows.length),
      incrementalPp: ppOf(structural, rows.length),
      qualifies: targets.length >= LME_OVERLAP_SEGMENT_GATE,
      incrementalQualifies: structural >= LME_OVERLAP_SEGMENT_GATE,
    };
  });
  let best = candidates[0]!;
  for (const candidate of candidates) {
    if (candidate.structural > best.structural) best = candidate;
  }
  const anyIncrementalQualifies = candidates.some((candidate) => candidate.incrementalQualifies);
  const summary = candidates
    .map(
      (candidate) =>
        `${candidate.id} ${String(candidate.structural)} structural (${candidate.incrementalPp.toFixed(2)} pp incremental) and ${String(candidate.flippable)} flippable of ${String(candidate.targeted)} targets`,
    )
    .join('; ');
  const failed = candidates.filter((candidate) => !candidate.incrementalQualifies);
  const reason =
    `${summary}; best incremental ceiling is ${String(best.structural)} tasks (${best.incrementalPp.toFixed(2)} pp) on ${best.id}, ` +
    (failed.length === 0
      ? `every candidate clears the ${String(LME_OVERLAP_SEGMENT_GATE)}-structural-target gate`
      : `${failed.map((candidate) => candidate.id).join(', ')} fail${failed.length === 1 ? 's' : ''} the ${String(LME_OVERLAP_SEGMENT_GATE)}-structural-target gate`);
  return {
    schema: LME_OVERLAP_SCHEMA,
    metric: LME_OVERLAP_METRIC,
    source: checkedSource,
    dataset: {
      tasks: rows.length,
      arms: arms.length,
      claimedCorrect: rows.length - misses.length,
      misses: misses.length,
      floor: floor.length,
      flippable: flippable.length,
    },
    candidates,
    verdict: {
      segmentGate: LME_OVERLAP_SEGMENT_GATE,
      bestIncremental: best.structural,
      bestIncrementalPp: best.incrementalPp,
      anyIncrementalQualifies,
      dispatchRecommended: false,
      reason,
    },
    limitations: LME_OVERLAP_LIMITATIONS,
  };
}

/** Replay a stored overlap record from the consensus fixture and check its provenance. */
export function replayFloorOverlap(
  record: FloorOverlapRecord,
  consensus: ConsensusFixture,
  claimedId: string,
): FloorOverlapRecord {
  if (record.schema !== LME_OVERLAP_SCHEMA) {
    throw new RangeError(`floor overlap record schema mismatch: ${String(record.schema)}`);
  }
  if (record.metric !== LME_OVERLAP_METRIC) {
    throw new RangeError(`floor overlap record metric mismatch: ${String(record.metric)}`);
  }
  if (record.dataset.tasks !== consensus.rows.length) {
    throw new RangeError('floor overlap record was built from a different consensus fixture');
  }
  return buildFloorOverlapRecord(consensus, record.source, claimedId);
}

/** Deterministic readback lines for the overlap ledger. */
export function floorOverlapLines(record: FloorOverlapRecord): string[] {
  const { dataset, verdict } = record;
  return [
    `[longmemeval-floor-overlap] record=candidate-incremental ledger=${record.source.consensusRecord}`,
    `[longmemeval-floor-overlap] dataset tasks=${String(dataset.tasks)} arms=${String(dataset.arms)} claimed=${String(dataset.claimedCorrect)} misses=${String(dataset.misses)} floor=${String(dataset.floor)} flippable=${String(dataset.flippable)}`,
    ...record.candidates.map(
      (candidate) =>
        `[longmemeval-floor-overlap] candidate ${candidate.id} side=${candidate.side} extraCall=${String(candidate.extraCall)} targeted=${String(candidate.targeted)} structural=${String(candidate.structural)} flippable=${String(candidate.flippable)} ceilingPp=${candidate.ceilingPp.toFixed(2)} incrementalPp=${candidate.incrementalPp.toFixed(2)} qualifies=${String(candidate.qualifies)} incrementalQualifies=${String(candidate.incrementalQualifies)}`,
    ),
    `[longmemeval-floor-overlap] verdict segmentGate=${String(verdict.segmentGate)} bestIncremental=${String(verdict.bestIncremental)} bestIncrementalPp=${verdict.bestIncrementalPp.toFixed(2)} anyIncrementalQualifies=${String(verdict.anyIncrementalQualifies)} dispatchRecommended=${String(verdict.dispatchRecommended)}`,
    `[longmemeval-floor-overlap] reason ${verdict.reason}`,
  ];
}
