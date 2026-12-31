/**
 * R504 — does a smaller write unit at the same 48k budget recover the truncated facts? A zero-call
 * LongMemEval-S shadow of six window budgets on the released 500-task fixture.
 *
 * R501 replayed ten configurations at the claimed 48k rung and found every deterministic lever
 * under the +1.5 pp gate: the 64k rung projected +0.58 pp, the 1,600-character window with a
 * 64-hit limit was identical to the 48-hit limit (48 notes already fill the 48,000 characters),
 * and the 800-character window at the unchanged 48-hit limit recovered 3 truncated tasks for a
 * net of zero `full`. What that left untested is the interaction: a smaller write unit whose hit
 * limit is raised in proportion so the same 48,000 characters hold more, finer notes. A fact
 * index written by a model is the expensive version of that idea; a smaller deterministic window
 * with a proportionally deeper hit list is its zero-call shadow.
 *
 * This module replays `ingestion -> lexical search -> pack rendering` per task in a fresh in-memory
 * cortex store for six configurations at the unchanged 48,000-character budget, applies the R493
 * token classifier to each rendered pack and projects accuracy by applying the committed R500 48k
 * record's class accuracies to each configuration's class distribution. No model and no embedder
 * is called and no answer is generated. The registration is `prereg/R504-longmemeval-unit-budget-shadow.md`.
 */
import {
  LEVER_SHADOW_GATES,
  deriveLeverShadowFixtureFor,
  leverTaskClassOf,
  validateLeverShadowFixture,
  type LeverShadowBaseline,
  type LeverShadowConfig,
  type LeverShadowConfigRows,
  type LeverShadowFixture,
  type LeverShadowSource,
  type LeverShadowTaskRow,
} from './longmemeval-lever-shadow.js';
import {
  LME_LOCUS_TASK_CLASSES,
  LME_LOCUS_TOKEN_CLASSES,
  type LmeLocusTaskClass,
  type LmeLocusTokenClass,
} from './longmemeval-fact-locus.js';

export const LME_UNIT_SHADOW_SCHEMA = 'microglia.longmemeval-unit-budget-shadow/1';
export const LME_UNIT_SHADOW_METRIC = 'longmemeval-unit-budget-shadow@write-unit-budget@zero-call/1';
export const UNIT_SHADOW_FIXTURE_REL = 'eval/fixtures/longmemeval-unit-budget-shadow-r504.json';

/** The claimed R500 preset replayed as the shadow baseline. */
export const UNIT_SHADOW_BASELINE = 'window-1600-limit48';

/** The six configurations, fixed in the registration: unit size crossed with a budget-filling depth. */
export const UNIT_SHADOW_CONFIGS: readonly LeverShadowConfig[] = [
  { name: UNIT_SHADOW_BASELINE, granularity: 'window', windowChars: 1600, limit: 48, maxChars: 48000, preset: 'cortex-notes-window-stem-time-budget48k' },
  { name: 'window-1600-limit96', granularity: 'window', windowChars: 1600, limit: 96, maxChars: 48000, preset: null },
  { name: 'window-800-limit96', granularity: 'window', windowChars: 800, limit: 96, maxChars: 48000, preset: null },
  { name: 'window-400-limit192', granularity: 'window', windowChars: 400, limit: 192, maxChars: 48000, preset: null },
  { name: 'window-200-limit384', granularity: 'window', windowChars: 200, limit: 384, maxChars: 48000, preset: null },
  { name: 'window-3200-limit24', granularity: 'window', windowChars: 3200, limit: 24, maxChars: 48000, preset: null },
];

/** The R500 arm bills the projection scales; the ceiling is the registered pair ceiling. */
export const UNIT_SHADOW_COST = {
  baselineArmCny: 2.9952,
  freshBaselineArmCny: 1.0253,
  pairCeilingCny: 9.4,
} as const;

export type UnitShadowSummary = {
  readonly name: string;
  readonly windowChars: number;
  readonly limit: number;
  readonly maxChars: number;
  readonly preset: string | null;
  readonly meanChars: number;
  readonly meanHits: number;
  readonly meanUnits: number;
  readonly emptyPacks: number;
  readonly goldVisible: number;
  readonly goldAtHead: number;
  readonly meanGoldDose: number;
  readonly tokenClasses: Readonly<Record<LmeLocusTokenClass, number>>;
  readonly coveragePp: number;
  readonly tokenTotal: number;
  readonly taskClasses: Readonly<Record<LmeLocusTaskClass, number>>;
  readonly taskVector: string;
  readonly projectedAccuracyPp: number;
  readonly projectedDeltaPp: number;
  readonly charsRatio: number;
  readonly baseTruncated: number;
  readonly recoveredTruncated: number;
  readonly recoveryShare: number;
  readonly baseFull: number;
  readonly lostFull: number;
  readonly baseFullKept: number;
  readonly netFull: number;
  readonly qualifies: boolean;
};

export type UnitShadowVerdict = {
  readonly baselineReproduces: boolean;
  readonly bestConfig: string;
  readonly bestDeltaPp: number;
  readonly bestCharsRatio: number;
  readonly projectedTreatmentCny: number;
  readonly projectedPairCny: number;
  readonly dispatchRecommended: false;
  readonly reason: string;
};

export type UnitShadowRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: LeverShadowSource;
  readonly dataset: LeverShadowFixture['dataset'];
  readonly provenance: LeverShadowFixture['provenance'];
  readonly baseline: {
    readonly record: string;
    readonly arm: string;
    readonly sha256: string;
    readonly tasks: number;
    readonly scored: number;
    readonly correct: number;
    readonly accuracyPp: number;
    readonly accuracyByClass: LeverShadowBaseline['accuracyByClass'];
    readonly agreementPp: number;
    readonly mismatches: number;
  };
  readonly configs: readonly UnitShadowSummary[];
  readonly gates: typeof LEVER_SHADOW_GATES;
  readonly verdict: UnitShadowVerdict;
  readonly limitations: readonly string[];
  readonly cost: { readonly calls: number; readonly cny: number };
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function share(correct: number, tasks: number): number {
  return tasks === 0 ? 0 : round2((100 * correct) / tasks);
}

function fraction(part: number, whole: number): number {
  return whole === 0 ? 0 : round4(part / whole);
}

/**
 * Validate the fixture against the format it shares with R501 and against this round's registered
 * configuration list: same names, same order, same shape.
 */
export function validateUnitShadowFixture(fixture: unknown): LeverShadowFixture {
  const validated = validateLeverShadowFixture(fixture);
  const registered = UNIT_SHADOW_CONFIGS.map((config) => JSON.stringify(config));
  const stored = validated.configs.map((config) => {
    const { name, granularity, windowChars, limit, maxChars, preset } = config;
    return JSON.stringify({ name, granularity, windowChars, limit, maxChars, preset });
  });
  if (JSON.stringify(stored) !== JSON.stringify(registered)) {
    throw new RangeError('fixture configs do not match the R504 registered list');
  }
  return validated;
}

function emptyTokenClasses(): Record<LmeLocusTokenClass, number> {
  return { present: 0, truncated: 0, unretGold: 0, unretOther: 0, computed: 0, numeric: 0 };
}

function emptyTaskClasses(): Record<LmeLocusTaskClass, number> {
  return { truncated: 0, unretGold: 0, unretOther: 0, computed: 0, numeric: 0, full: 0 };
}

type Tally = {
  readonly config: LeverShadowConfigRows;
  readonly rows: readonly LeverShadowTaskRow[];
  readonly sumChars: number;
  readonly sumHits: number;
  readonly sumUnits: number;
  readonly emptyPacks: number;
  readonly goldVisible: number;
  readonly goldAtHead: number;
  readonly doseSum: number;
  readonly tokenClasses: Record<LmeLocusTokenClass, number>;
  readonly presentTokens: number;
  readonly tokenTotal: number;
  readonly taskClasses: Record<LmeLocusTaskClass, number>;
  readonly scored: number;
  readonly projected: number;
  readonly classes: ReadonlyMap<string, LmeLocusTaskClass | 'unscored'>;
};

function tally(counted: LeverShadowConfigRows, baseline: LeverShadowBaseline): Tally {
  const tokenClasses = emptyTokenClasses();
  const taskClasses = emptyTaskClasses();
  const classes = new Map<string, LmeLocusTaskClass | 'unscored'>();
  let sumChars = 0;
  let sumHits = 0;
  let sumUnits = 0;
  let emptyPacks = 0;
  let goldVisible = 0;
  let goldAtHead = 0;
  let doseSum = 0;
  let scored = 0;
  let presentTokens = 0;
  let tokenTotal = 0;
  let projected = 0;
  for (const row of counted.tasks) {
    sumChars += row.chars;
    sumHits += row.hits;
    sumUnits += row.units;
    if (row.chars === 0) emptyPacks += 1;
    if (row.goldVisible) {
      goldVisible += 1;
      doseSum += row.goldRank - 1;
      if (row.goldRank === 1) goldAtHead += 1;
    }
    const taskClass = leverTaskClassOf(row);
    classes.set(row.id, taskClass);
    if (taskClass === 'unscored') continue;
    scored += 1;
    for (const [index, tokenClass] of LME_LOCUS_TOKEN_CLASSES.entries()) {
      tokenClasses[tokenClass] += row.counts[index]!;
      tokenTotal += row.counts[index]!;
    }
    presentTokens += row.counts[0]!;
    taskClasses[taskClass] += 1;
    projected += baseline.accuracyByClass[taskClass].accuracyPp / 100;
  }
  return {
    config: counted,
    rows: counted.tasks,
    sumChars,
    sumHits,
    sumUnits,
    emptyPacks,
    goldVisible,
    goldAtHead,
    doseSum,
    tokenClasses,
    presentTokens,
    tokenTotal,
    taskClasses,
    scored,
    projected,
    classes,
  };
}

function summarize(counted: Tally, base: Tally): UnitShadowSummary {
  const config = counted.config;
  const baseTruncated = base.taskClasses.truncated;
  const baseFull = base.taskClasses.full;
  let recovered = 0;
  let lostFull = 0;
  for (const row of counted.rows) {
    const before = base.classes.get(row.id);
    const after = counted.classes.get(row.id);
    if (before === 'truncated' && after === 'full') recovered += 1;
    if (before === 'full' && after !== 'full') lostFull += 1;
  }
  const projectedAccuracyPp = counted.scored === 0 ? 0 : round2((100 * counted.projected) / counted.scored);
  const baseAccuracyPp = base.scored === 0 ? 0 : round2((100 * base.projected) / base.scored);
  const charsRatio = fraction(counted.sumChars, base.sumChars);
  const netFull = counted.taskClasses.full - baseFull;
  const projectedDeltaPp = round2(projectedAccuracyPp - baseAccuracyPp);
  return {
    name: config.name,
    windowChars: config.windowChars,
    limit: config.limit,
    maxChars: config.maxChars,
    preset: config.preset,
    meanChars: round2(counted.sumChars / counted.rows.length),
    meanHits: round2(counted.sumHits / counted.rows.length),
    meanUnits: round2(counted.sumUnits / counted.rows.length),
    emptyPacks: counted.emptyPacks,
    goldVisible: counted.goldVisible,
    goldAtHead: counted.goldAtHead,
    meanGoldDose: counted.goldVisible === 0 ? 0 : round2(counted.doseSum / counted.goldVisible),
    tokenClasses: counted.tokenClasses,
    coveragePp: share(counted.presentTokens, counted.tokenTotal),
    tokenTotal: counted.tokenTotal,
    taskClasses: counted.taskClasses,
    taskVector: LME_LOCUS_TASK_CLASSES.map((taskClass) => counted.taskClasses[taskClass]).join('/'),
    projectedAccuracyPp,
    projectedDeltaPp,
    charsRatio,
    baseTruncated,
    recoveredTruncated: recovered,
    recoveryShare: fraction(recovered, baseTruncated),
    baseFull,
    lostFull,
    baseFullKept: baseFull - lostFull,
    netFull,
    qualifies:
      projectedDeltaPp >= LEVER_SHADOW_GATES.deltaGatePp &&
      charsRatio <= LEVER_SHADOW_GATES.charsRatioGate &&
      netFull >= LEVER_SHADOW_GATES.netFullGate,
  };
}

/** Highest projected delta wins; ties break on the lower prompt ratio, then registration order. */
function pickBest(summaries: readonly UnitShadowSummary[]): UnitShadowSummary {
  let best: UnitShadowSummary | undefined;
  for (const summary of summaries) {
    if (summary.name === UNIT_SHADOW_BASELINE) continue;
    if (best === undefined || summary.projectedDeltaPp > best.projectedDeltaPp) {
      best = summary;
      continue;
    }
    if (summary.projectedDeltaPp === best.projectedDeltaPp && summary.charsRatio < best.charsRatio) {
      best = summary;
    }
  }
  if (best === undefined) throw new RangeError('fixture has no candidate config beside the baseline');
  return best;
}

/** Build the record from a validated fixture and the fixture's own path and sha256. */
export function buildUnitShadowRecord(fixture: LeverShadowFixture, source: LeverShadowSource): UnitShadowRecord {
  const configs = fixture.configs;
  const baselineConfig = configs.find((config) => config.name === UNIT_SHADOW_BASELINE);
  if (baselineConfig === undefined) throw new RangeError(`fixture has no baseline config ${UNIT_SHADOW_BASELINE}`);
  const base = tally(baselineConfig, fixture.baseline);
  const summaries = configs.map((config) => summarize(tally(config, fixture.baseline), base));
  let same = 0;
  for (const row of fixture.baseline.rows) {
    if (base.classes.get(row.id) === row.taskClass) same += 1;
  }
  const tasks = fixture.dataset.tasks;
  const best = pickBest(summaries);
  const agreementPp = share(same, tasks);
  const projectedTreatmentCny = round2(UNIT_SHADOW_COST.baselineArmCny * best.charsRatio);
  const projectedPairCny = round2(UNIT_SHADOW_COST.freshBaselineArmCny + projectedTreatmentCny);
  const verdict: UnitShadowVerdict = {
    baselineReproduces: same / tasks >= LEVER_SHADOW_GATES.agreementGate,
    bestConfig: best.name,
    bestDeltaPp: best.projectedDeltaPp,
    bestCharsRatio: best.charsRatio,
    projectedTreatmentCny,
    projectedPairCny,
    dispatchRecommended: false,
    reason: `baseline agreement ${agreementPp} pp (${tasks - same} mismatches); best candidate ${best.name} projects ${best.projectedDeltaPp} pp at prompt x${best.charsRatio} (projected pair CNY ${projectedPairCny}) against the +${LEVER_SHADOW_GATES.deltaGatePp} pp gate; no paid arm dispatched`,
  };
  return {
    schema: LME_UNIT_SHADOW_SCHEMA,
    metric: LME_UNIT_SHADOW_METRIC,
    source,
    dataset: fixture.dataset,
    provenance: fixture.provenance,
    baseline: {
      record: fixture.baseline.record,
      arm: fixture.baseline.arm,
      sha256: fixture.baseline.sha256,
      tasks: fixture.baseline.tasks,
      scored: fixture.baseline.scored,
      correct: fixture.baseline.correct,
      accuracyPp: fixture.baseline.accuracyPp,
      accuracyByClass: fixture.baseline.accuracyByClass,
      agreementPp,
      mismatches: tasks - same,
    },
    configs: summaries,
    gates: LEVER_SHADOW_GATES,
    verdict,
    limitations: [
      'No answer is generated and no accuracy is measured: every figure is gold-token coverage, gold-session placement, pack size or a projection that applies the committed R500 48k class accuracies to this configuration task-class distribution.',
      'The shadow replays ingestion, lexical search and pack rendering in a fresh in-memory store per task and window size; the baseline agreement line reports how closely the shadow baseline reproduces the committed baseline.',
      'A smaller window with a deeper hit limit is the deterministic shadow of a fact index, not a model-written index: it changes unit size and depth under the same 48,000-character budget and cannot invent an atomic fact the transcript never states.',
      'Token class follows the R493 lexical classifier: a token is attributed to every session whose raw text carries it after the R492 tokenizer, and placement is the R488 marker rank.',
      'Only answerable tasks are scored for token classes and projections (abstention ids, rubric-scored preference items and tokenless answers are unscored); pack size and gold placement cover all 500 tasks.',
      'The projected treatment and pair prices multiply the committed arm bills by the pack character ratio and ignore prompt-cache effects, the judge calls a real dispatch also pays and any band difference.',
    ],
    cost: { calls: 0, cny: 0 },
  };
}

/** Rebuild the record from the fixture and fail when the stored record has drifted. */
export function checkUnitShadowRecord(record: UnitShadowRecord, fixture: LeverShadowFixture, source: LeverShadowSource): void {
  if (record.schema !== LME_UNIT_SHADOW_SCHEMA) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== source.sha256) throw new RangeError('source sha256 mismatch');
  if (JSON.stringify(record) !== JSON.stringify(buildUnitShadowRecord(fixture, source))) {
    throw new RangeError('record drifted from inputs');
  }
}

/** Derive the fixture for this round's registered configurations. */
export async function deriveUnitShadowFixture(
  fullFixture: unknown,
  locus: unknown,
  baselineRecord: unknown,
  provenance: LeverShadowFixture['provenance'],
): Promise<LeverShadowFixture> {
  return deriveLeverShadowFixtureFor(UNIT_SHADOW_CONFIGS, fullFixture, locus, baselineRecord, provenance);
}

/** The record's stdout reading: one line per configuration plus gates, verdict and cost. */
export function unitShadowLines(record: UnitShadowRecord): string[] {
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const configLine = (summary: UnitShadowSummary): string =>
    `config ${summary.name} (window ${summary.windowChars} limit ${summary.limit} maxChars ${summary.maxChars}): chars ${summary.meanChars} (x${summary.charsRatio}), units ${summary.meanUnits}, hits ${summary.meanHits}, empty ${summary.emptyPacks}, goldVisible ${summary.goldVisible}, coverage ${summary.coveragePp} pp, classes ${summary.taskVector}, projected ${summary.projectedAccuracyPp} pp (${summary.projectedDeltaPp} pp), truncated->full ${summary.recoveredTruncated}/${summary.baseTruncated} (${summary.recoveryShare}), netFull ${summary.netFull}, qualifies ${flag(summary.qualifies)}`;
  const { verdict } = record;
  return [
    `metric: ${record.metric}`,
    `baseline: ${record.baseline.arm} accuracy ${record.baseline.accuracyPp} pp (${record.baseline.correct}/${record.baseline.scored}), shadow agreement ${record.baseline.agreementPp} pp (${record.baseline.mismatches} mismatches)`,
    ...record.configs.map(configLine),
    `gates: agreement ${record.gates.agreementGate}, delta ${record.gates.deltaGatePp} pp, charsRatio ${record.gates.charsRatioGate}, netFull ${record.gates.netFullGate}`,
    `verdict: baselineReproduces ${flag(verdict.baselineReproduces)}, best ${verdict.bestConfig} ${verdict.bestDeltaPp} pp at x${verdict.bestCharsRatio}, projected treatment CNY ${verdict.projectedTreatmentCny}, projected pair CNY ${verdict.projectedPairCny}, dispatch ${flag(verdict.dispatchRecommended)} — ${verdict.reason}`,
    `cost: CNY ${record.cost.cny}, ${record.cost.calls} calls`,
  ];
}
