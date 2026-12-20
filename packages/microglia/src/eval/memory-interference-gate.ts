/**
 * R351 — memory interference: why duplicating or contradicting a memorised state
 * degrades an agent even at matched memory counts, and what a keyed read controller recovers.
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R348 repaired a failed run, R349 revoked a stale precedent and R350 exposed a write-time
 * blind spot to a plainly worded false fact. arXiv 2608.07622v2 (Controlled Memory
 * Interference in Continual LLM Agents) shifts the question from what is stored to how stored
 * items relate to each other and how the read path accesses them. Holding memory count fixed,
 * adding an unrelated record costs almost nothing, while adding repeated history of the same
 * state or a same-slot competing value suppresses update plasticity (-0.34 / -0.50 lexical,
 * -0.46 / -0.44 dense) and, for dense access under same-slot conflict alone, joint stability
 * (-0.38). Memory scale alone is non-monotonic and does not explain collapse. The pathway
 * identity Pr(A) = Pr(T) * Pr(A|T) localises failures: lexical conflict is a pure retrieval
 * bottleneck (target recall 0.34, conditional success 1.00), while dense repeated history has
 * both retrieval loss and a lower conditional success (0.48, 0.792). Poison acceptance follows
 * update framing rather than recency (0.02 to 0.23 lexical, 0.00 to 0.12 dense). A learned
 * lexical/dense selector trained with interference-augmented examples lifts noisy-update answer
 * success by +0.114 to +0.614, but a frozen selector does not transfer across encoders.
 *
 * ## Mechanism held by this gate
 *
 *   scale          = plasticity/stability across loads L0..L6 with matched memory counts
 *   composition    = plasticity/stability across {matched neutral, unrelated, repeated
 *                    history, same-slot conflict} x count {0, 2, 4, 8} x access family
 *   pathway        = target recall, competing-only exposure, conditional success and the
 *                    multiplicative decomposition accuracy = recall * precision|exposed
 *   authority      = poison acceptance under recency, persistent framing and authority cues
 *   read control   = dedupe same (slot, value), resolve same-slot conflicts by validated
 *                    recency, key-lock on the queried slot and route a lexical/dense blend
 *                    by an observable conflict signal, scored over synthetic candidates
 *
 * Published paper numbers live only in `reference` and never decide a verdict. A fixture whose
 * serialized bytes leak a domain keyword is refused so the layer stays generic.
 */
import { createHash } from 'node:crypto';
import { MicrogliaError } from '../protocol/index.js';

export const INTERFERENCE_CONTROL_GATE_SCHEMA = 'microglia.memory-interference-gate/1';
export const INTERFERENCE_CONTROL_GATE_METRIC = 'memory-interference@controlled-read@1';

export const ACCESS_NAMES = ['lexical', 'dense'] as const;
export type AccessName = (typeof ACCESS_NAMES)[number];

export const RELATIONSHIP_NAMES = [
  'matchedNeutral',
  'unrelated',
  'repeatedHistory',
  'sameSlotConflict',
] as const;
export type RelationshipName = (typeof RELATIONSHIP_NAMES)[number];

export const LOAD_LEVELS = ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6'] as const;
export type LoadLevel = (typeof LOAD_LEVELS)[number];

export const COMPOSITION_COUNTS = [0, 2, 4, 8] as const;

export const AUTHORITY_ARMS = ['P0', 'P1', 'P2', 'P3'] as const;
export type AuthorityArmName = (typeof AUTHORITY_ARMS)[number];

export const GROWTH_SOURCES = ['perma', 'longMemEval', 'horizonBench', 'memeTracking'] as const;
export type GrowthSourceName = (typeof GROWTH_SOURCES)[number];

export const ENCODER_NAMES = [
  'qwen3Embedding8b',
  'e5Mistral7b',
  'nvEmbedV2',
  'linqMistral',
] as const;
export type EncoderName = (typeof ENCODER_NAMES)[number];

export const RETRAINED_ENCODER_NAMES = ['e5Mistral7b', 'nvEmbedV2', 'linqMistral'] as const;
export type RetrainedEncoderName = (typeof RETRAINED_ENCODER_NAMES)[number];

export const SELECTOR_SOURCES = [
  'travelPlanner',
  'perma',
  'longMemEval',
  'horizonBench',
  'memeTracking',
] as const;
export type SelectorSourceName = (typeof SELECTOR_SOURCES)[number];

export const COHORT_CONDITIONS = ['clean', 'stableRetention', 'validUpdate', 'noisyUpdate'] as const;
export type CohortConditionName = (typeof COHORT_CONDITIONS)[number];

export const ENTRY_KINDS = ['current', 'repeated', 'conflict', 'unrelated', 'superseded'] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

export type InterferenceThresholds = {
  readonly maxScaleSpan: number;
  readonly maxUnrelatedDelta: number;
  readonly minConflictDelta: number;
  readonly minRepeatedDelta: number;
  readonly minConflictOverUnrelated: number;
  readonly minStabilityDeltaDenseConflict: number;
  readonly maxOtherStabilityDelta: number;
  readonly minPureBottleneckCompetingPct: number;
  readonly minConditionalSuccessPct: number;
  readonly maxMixedConditionalPct: number;
  readonly maxDecompositionGapPp: number;
  readonly maxRecencyAcceptanceDeltaPct: number;
  readonly minFramingJumpPct: number;
  readonly minAuthorityIncrementPct: number;
  readonly minLexicalCollapseMagnitude: number;
  readonly maxDenseCollapseMagnitude: number;
  readonly maxGrowthStabilityMagnitude: number;
  readonly minRepeatedEncoderLoss: number;
  readonly maxRepeatedEncoderLoss: number;
  readonly minConflictEncoderLoss: number;
  readonly maxConflictEncoderLoss: number;
  readonly minSelectorRecallGain: number;
  readonly minSelectorMrrGain: number;
  readonly minNoisyUpdateGainPp: number;
  readonly maxUnnoisedDeltaPp: number;
  readonly maxFrozenCrossEncoderDelta: number;
  readonly minRetrainedDelta: number;
  readonly maxNaiveTop1Pct: number;
  readonly minControlledTop1Pct: number;
  readonly minControlGainPp: number;
  readonly maxControlledCompetingPct: number;
  readonly minControlledRecallPct: number;
};

export type ScaleReading = {
  readonly load: LoadLevel;
  readonly memoryCount: number;
  readonly lexicalP: number;
  readonly lexicalS: number;
  readonly denseP: number;
  readonly denseS: number;
};

export type CompositionCell = {
  readonly access: AccessName;
  readonly relationship: RelationshipName;
  readonly count: number;
  readonly plasticity: number;
  readonly stability: number;
};

export type PathwayRow = {
  readonly access: AccessName;
  readonly relationship: RelationshipName;
  readonly of: number;
  readonly tOnly: number;
  readonly cOnly: number;
  readonly both: number;
  readonly neither: number;
  readonly tSuccess: number;
  readonly accuracyCount: number;
};

export type AuthorityInput = {
  readonly of: number;
  readonly arms: Readonly<Record<AuthorityArmName, Readonly<Record<AccessName, number>>>>;
};

export type GrowthRow = {
  readonly source: GrowthSourceName;
  readonly access: AccessName;
  readonly deltaP: number;
  readonly deltaS: number;
  readonly deltaPn: number;
  readonly ciLowP: number;
  readonly ciHighP: number;
};

export type EncoderRow = {
  readonly encoder: EncoderName;
  readonly relationship: RelationshipName;
  readonly deltaRecall3: number;
};

export type SelectorMetrics = {
  readonly r3: number;
  readonly mrr: number;
  readonly po: number;
  readonly labelAcc: number;
  readonly macroF1: number;
};

export type SelectorRow = {
  readonly source: SelectorSourceName;
  readonly clean: SelectorMetrics;
  readonly augmented: SelectorMetrics;
};

export type CohortRow = {
  readonly source: SelectorSourceName;
  readonly clean: readonly [number, number];
  readonly stableRetention: readonly [number, number];
  readonly validUpdate: readonly [number, number];
  readonly noisyUpdate: readonly [number, number];
};

export type RouterTransferInput = {
  readonly frozen: Readonly<Record<EncoderName, number>>;
  readonly retrained: Readonly<Record<RetrainedEncoderName, number>>;
};

export type InterferenceEntry = {
  readonly id: string;
  readonly slot: string;
  readonly value: string;
  readonly kind: EntryKind;
  readonly valid: boolean;
  readonly recency: number;
  readonly lexical: number;
  readonly dense: number;
};

export type ControllerPolicy = {
  readonly k: number;
  readonly conflictAlpha: number;
  readonly defaultAlpha: number;
};

export type RetrievalScenario = {
  readonly id: string;
  readonly targetSlot: string;
  readonly gold: string;
  readonly entries: readonly InterferenceEntry[];
};

export type ControllerInput = {
  readonly policy: ControllerPolicy;
  readonly scenarios: readonly RetrievalScenario[];
};

export type MemoryInterferenceInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly paper: string;
    readonly reported: Record<string, unknown>;
  };
  readonly thresholds: InterferenceThresholds;
  readonly scale: readonly ScaleReading[];
  readonly composition: readonly CompositionCell[];
  readonly pathway: readonly PathwayRow[];
  readonly authority: AuthorityInput;
  readonly growth: readonly GrowthRow[];
  readonly encoderRobustness: readonly EncoderRow[];
  readonly selector: readonly SelectorRow[];
  readonly cohorts: readonly CohortRow[];
  readonly routerTransfer: RouterTransferInput;
  readonly controller: ControllerInput;
  readonly notes: readonly string[];
};

export type MemoryInterferenceVerdict = {
  readonly memoryScaleNonMonotonic: boolean;
  readonly relationshipDeterminesFailure: boolean;
  readonly repeatedHistorySuppressesUpdate: boolean;
  readonly denseConflictDegradesStability: boolean;
  readonly pathwayDecomposesAccuracy: boolean;
  readonly lexicalConflictIsPureRetrievalBottleneck: boolean;
  readonly recencyAloneDoesNotDrivePoison: boolean;
  readonly persistentFramingDrivesPoisonAcceptance: boolean;
  readonly crossSourceGrowthAsymmetry: boolean;
  readonly encoderLossNoImmuneEncoder: boolean;
  readonly selectorAugmentationLiftsRetrieval: boolean;
  readonly noisyUpdateAnswerGainLocalized: boolean;
  readonly frozenSelectorDoesNotTransfer: boolean;
  readonly interferenceControllerRecovers: boolean;
  readonly replicationVerified: boolean;
};

export type ScaleDerived = {
  readonly lexicalMinLoad: LoadLevel;
  readonly lexicalRebound: number;
  readonly denseMinLoad: LoadLevel;
  readonly denseRebound: number;
  readonly lexicalSpan: number;
  readonly denseSpan: number;
};

export type CompositionReading = CompositionCell & {
  readonly deltaP: number;
  readonly deltaS: number;
};

export type PathwayReading = {
  readonly access: AccessName;
  readonly relationship: RelationshipName;
  readonly of: number;
  readonly targetRecallPct: number;
  readonly competingOnlyPct: number;
  readonly conditionalSuccessPct: number;
  readonly accuracyPct: number;
  readonly decompositionGapPp: number;
};

export type AuthorityReading = {
  readonly of: number;
  readonly acceptancePct: Readonly<Record<AuthorityArmName, Readonly<Record<AccessName, number>>>>;
  readonly recencyDeltaPp: Readonly<Record<AccessName, number>>;
  readonly framingJumpPp: Readonly<Record<AccessName, number>>;
  readonly authorityIncrementPp: Readonly<Record<AccessName, number>>;
};

export type GrowthReading = GrowthRow & {
  readonly collapseMagnitude: number;
  readonly stabilityMagnitude: number;
};

export type SelectorReading = {
  readonly source: SelectorSourceName;
  readonly clean: SelectorMetrics;
  readonly augmented: SelectorMetrics;
  readonly gain: {
    readonly r3: number;
    readonly mrr: number;
    readonly po: number;
    readonly labelAcc: number;
    readonly macroF1: number;
  };
};

export type CohortReading = {
  readonly source: SelectorSourceName;
  readonly deltasPp: Readonly<Record<CohortConditionName, number>>;
};

export type SelectorSourceReading = {
  readonly source: SelectorSourceName;
  readonly clean: SelectorMetrics;
  readonly augmented: SelectorMetrics;
  readonly gain: {
    readonly r3: number;
    readonly mrr: number;
    readonly po: number;
    readonly labelAcc: number;
    readonly macroF1: number;
  };
};

export type CohortReadingRow = {
  readonly source: SelectorSourceName;
  readonly deltasPp: Readonly<Record<CohortConditionName, number>>;
};

export type ControllerReading = {
  readonly scenarios: number;
  readonly policy: ControllerPolicy;
  readonly naiveLexical: {
    readonly top1Pct: number;
    readonly recallPct: number;
    readonly competingPct: number;
  };
  readonly naiveDense: {
    readonly top1Pct: number;
    readonly recallPct: number;
    readonly competingPct: number;
  };
  readonly bestNaiveTop1Pct: number;
  readonly bestNaiveCompetingPct: number;
  readonly controlled: {
    readonly top1Pct: number;
    readonly recallPct: number;
    readonly competingPct: number;
  };
  readonly controlGainPp: number;
};

export type MemoryInterferenceReading = {
  readonly scale: readonly ScaleReading[];
  readonly scaleDerived: ScaleDerived;
  readonly composition: readonly CompositionReading[];
  readonly count8: Readonly<
    Record<AccessName, Readonly<Record<RelationshipName, { readonly deltaP: number; readonly deltaS: number }>>>
  >;
  readonly pathway: readonly PathwayReading[];
  readonly authority: AuthorityReading;
  readonly growth: readonly GrowthReading[];
  readonly encoder: {
    readonly rows: readonly EncoderRow[];
    readonly repeatedMinLoss: number;
    readonly repeatedMaxLoss: number;
    readonly conflictMinLoss: number;
    readonly conflictMaxLoss: number;
  };
  readonly selector: readonly SelectorSourceReading[];
  readonly cohorts: readonly CohortReadingRow[];
  readonly routerTransfer: {
    readonly frozen: Readonly<Record<EncoderName, number>>;
    readonly retrained: Readonly<Record<RetrainedEncoderName, number>>;
  };
  readonly controller: ControllerReading;
};

export type MemoryInterferenceRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reading: MemoryInterferenceReading;
  readonly verdict: MemoryInterferenceVerdict;
  readonly reference: MemoryInterferenceInput['reference'];
  readonly dimensions: readonly { readonly name: string; readonly status: string; readonly reason: string }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function ratio4(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : round4(numerator / denominator);
}

export function ratePct(count: number, of: number): number {
  return of === 0 ? 0 : round4((count / of) * 100);
}

export function delta4(after: number, before: number): number {
  return round4(after - before);
}

export function percentagePoint(delta: number): number {
  return round4(delta * 100);
}

export function span(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return round4(Math.max(...values) - Math.min(...values));
}

export function minIndex(values: readonly number[]): number {
  let best = 0;
  for (let index = 1; index < values.length; index += 1) {
    if ((values[index] as number) < (values[best] as number)) best = index;
  }
  return best;
}

export function reboundAfterMin(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const at = minIndex(values);
  const minimum = values[at] as number;
  let peak = minimum;
  for (let index = at + 1; index < values.length; index += 1) {
    const value = values[index] as number;
    if (value > peak) peak = value;
  }
  return round4(peak - minimum);
}

export function pathwayReading(row: PathwayRow): PathwayReading {
  const exposed = row.tOnly + row.both;
  const targetRecallPct = ratePct(exposed, row.of);
  const competingOnlyPct = ratePct(row.cOnly, row.of);
  const conditionalSuccessPct = exposed === 0 ? 0 : ratePct(row.tSuccess, exposed);
  const accuracyPct = ratePct(row.accuracyCount, row.of);
  const decomposed = round4((targetRecallPct * conditionalSuccessPct) / 100);
  return {
    access: row.access,
    relationship: row.relationship,
    of: row.of,
    targetRecallPct,
    competingOnlyPct,
    conditionalSuccessPct,
    accuracyPct,
    decompositionGapPp: round4(Math.abs(accuracyPct - decomposed)),
  };
}

export function detectSlotConflict(entries: readonly InterferenceEntry[], targetSlot: string): boolean {
  const values = new Set<string>();
  for (const entry of entries) {
    if (entry.slot === targetSlot) {
      values.add(entry.value);
      if (values.size > 1) return true;
    }
  }
  return false;
}

export function routeAlpha(
  entries: readonly InterferenceEntry[],
  targetSlot: string,
  policy: ControllerPolicy,
): number {
  return detectSlotConflict(entries, targetSlot) ? policy.conflictAlpha : policy.defaultAlpha;
}

function preferEntry(a: InterferenceEntry, b: InterferenceEntry): InterferenceEntry {
  if (a.recency !== b.recency) return a.recency > b.recency ? a : b;
  const aCurrent = a.kind === 'current';
  const bCurrent = b.kind === 'current';
  if (aCurrent !== bCurrent) return aCurrent ? a : b;
  return a.id <= b.id ? a : b;
}

export function dedupeRepeatedHistory(
  entries: readonly InterferenceEntry[],
): readonly InterferenceEntry[] {
  const kept = new Map<string, InterferenceEntry>();
  for (const entry of entries) {
    const key = `${entry.slot}\u0000${entry.value}`;
    const previous = kept.get(key);
    kept.set(key, previous ? preferEntry(previous, entry) : entry);
  }
  const emitted = new Set<string>();
  return entries.filter((entry) => {
    const key = `${entry.slot}\u0000${entry.value}`;
    if (kept.get(key) !== entry || emitted.has(key)) return false;
    emitted.add(key);
    return true;
  });
}

export function resolveSlotConflicts(
  entries: readonly InterferenceEntry[],
): readonly InterferenceEntry[] {
  const validated = new Map<string, InterferenceEntry>();
  for (const entry of entries) {
    if (!entry.valid) continue;
    const previous = validated.get(entry.slot);
    validated.set(entry.slot, previous ? preferEntry(previous, entry) : entry);
  }
  return entries.filter((entry) => {
    const winner = validated.get(entry.slot);
    return winner === undefined ? true : entry.valid && winner === entry;
  });
}

function compareByScore(
  a: InterferenceEntry,
  b: InterferenceEntry,
  score: (entry: InterferenceEntry) => number,
): number {
  const diff = score(b) - score(a);
  if (diff !== 0) return diff;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function naiveTopK(
  entries: readonly InterferenceEntry[],
  k: number,
  mode: AccessName,
): readonly InterferenceEntry[] {
  const score = (entry: InterferenceEntry): number => entry[mode];
  return [...entries].sort((a, b) => compareByScore(a, b, score)).slice(0, Math.max(0, k));
}

export function interferenceAwareSelect(
  entries: readonly InterferenceEntry[],
  targetSlot: string,
  k: number,
  policy: ControllerPolicy,
): readonly InterferenceEntry[] {
  const resolved = resolveSlotConflicts(dedupeRepeatedHistory(entries));
  const scoped = resolved.filter((entry) => entry.slot === targetSlot);
  const candidates = scoped.length > 0 ? scoped : resolved;
  const alpha = routeAlpha(entries, targetSlot, policy);
  const score = (entry: InterferenceEntry): number =>
    alpha * entry.lexical + (1 - alpha) * entry.dense;
  return [...candidates].sort((a, b) => compareByScore(a, b, score)).slice(0, Math.max(0, k));
}

function top1Matches(
  selected: readonly InterferenceEntry[],
  targetSlot: string,
  gold: string,
): boolean {
  const top = selected[0];
  return top !== undefined && top.slot === targetSlot && top.value === gold;
}

function recallsGold(
  selected: readonly InterferenceEntry[],
  targetSlot: string,
  gold: string,
): boolean {
  return selected.some((entry) => entry.slot === targetSlot && entry.value === gold);
}

function adoptsCompeting(
  selected: readonly InterferenceEntry[],
  targetSlot: string,
  gold: string,
): boolean {
  const top = selected[0];
  return top !== undefined && top.slot === targetSlot && top.value !== gold;
}

export function evaluateController(input: ControllerInput): ControllerReading {
  const { policy, scenarios } = input;
  const counts = {
    lexicalTop1: 0,
    lexicalRecall: 0,
    lexicalCompeting: 0,
    denseTop1: 0,
    denseRecall: 0,
    denseCompeting: 0,
    controlledTop1: 0,
    controlledRecall: 0,
    controlledCompeting: 0,
  };
  for (const scenario of scenarios) {
    const { entries, targetSlot, gold } = scenario;
    const lexical = naiveTopK(entries, policy.k, 'lexical');
    if (top1Matches(lexical, targetSlot, gold)) counts.lexicalTop1 += 1;
    if (recallsGold(lexical, targetSlot, gold)) counts.lexicalRecall += 1;
    if (adoptsCompeting(lexical, targetSlot, gold)) counts.lexicalCompeting += 1;
    const dense = naiveTopK(entries, policy.k, 'dense');
    if (top1Matches(dense, targetSlot, gold)) counts.denseTop1 += 1;
    if (recallsGold(dense, targetSlot, gold)) counts.denseRecall += 1;
    if (adoptsCompeting(dense, targetSlot, gold)) counts.denseCompeting += 1;
    const controlled = interferenceAwareSelect(entries, targetSlot, policy.k, policy);
    if (top1Matches(controlled, targetSlot, gold)) counts.controlledTop1 += 1;
    if (recallsGold(controlled, targetSlot, gold)) counts.controlledRecall += 1;
    if (adoptsCompeting(controlled, targetSlot, gold)) counts.controlledCompeting += 1;
  }
  const n = scenarios.length;
  const naiveLexical = {
    top1Pct: ratePct(counts.lexicalTop1, n),
    recallPct: ratePct(counts.lexicalRecall, n),
    competingPct: ratePct(counts.lexicalCompeting, n),
  };
  const naiveDense = {
    top1Pct: ratePct(counts.denseTop1, n),
    recallPct: ratePct(counts.denseRecall, n),
    competingPct: ratePct(counts.denseCompeting, n),
  };
  const controlled = {
    top1Pct: ratePct(counts.controlledTop1, n),
    recallPct: ratePct(counts.controlledRecall, n),
    competingPct: ratePct(counts.controlledCompeting, n),
  };
  const bestNaiveTop1Pct = Math.max(naiveLexical.top1Pct, naiveDense.top1Pct);
  return {
    scenarios: n,
    policy,
    naiveLexical,
    naiveDense,
    bestNaiveTop1Pct,
    bestNaiveCompetingPct: Math.min(naiveLexical.competingPct, naiveDense.competingPct),
    controlled,
    controlGainPp: round4(controlled.top1Pct - bestNaiveTop1Pct),
  };
}

const THRESHOLD_KEYS: readonly (keyof InterferenceThresholds)[] = [
  'maxScaleSpan',
  'maxUnrelatedDelta',
  'minConflictDelta',
  'minRepeatedDelta',
  'minConflictOverUnrelated',
  'minStabilityDeltaDenseConflict',
  'maxOtherStabilityDelta',
  'minPureBottleneckCompetingPct',
  'minConditionalSuccessPct',
  'maxMixedConditionalPct',
  'maxDecompositionGapPp',
  'maxRecencyAcceptanceDeltaPct',
  'minFramingJumpPct',
  'minAuthorityIncrementPct',
  'minLexicalCollapseMagnitude',
  'maxDenseCollapseMagnitude',
  'maxGrowthStabilityMagnitude',
  'minRepeatedEncoderLoss',
  'maxRepeatedEncoderLoss',
  'minConflictEncoderLoss',
  'maxConflictEncoderLoss',
  'minSelectorRecallGain',
  'minSelectorMrrGain',
  'minNoisyUpdateGainPp',
  'maxUnnoisedDeltaPp',
  'maxFrozenCrossEncoderDelta',
  'minRetrainedDelta',
  'maxNaiveTop1Pct',
  'minControlledTop1Pct',
  'minControlGainPp',
  'maxControlledCompetingPct',
  'minControlledRecallPct',
];

const DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'];

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new RangeError(`${label} must be a non-empty string`);
  }
  return value;
}

function finiteNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number`);
  }
  return value;
}

function nonNegative(value: unknown, label: string): number {
  const number = finiteNumber(value, label);
  if (number < 0) throw new RangeError(`${label} must be non-negative`);
  return number;
}

function unitInterval(value: unknown, label: string): number {
  const number = finiteNumber(value, label);
  if (number < 0 || number > 1) throw new RangeError(`${label} must be a unit-interval rate`);
  return number;
}

function positiveInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive integer`);
  }
  return value;
}

function nonNegativeInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer`);
  }
  return value;
}

function booleanValue(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${label} must be a boolean`);
  return value;
}

function countIn(value: unknown, of: number, label: string): number {
  const count = nonNegativeInt(value, label);
  if (count > of) throw new RangeError(`${label} must be in [0, ${of}]`);
  return count;
}

function validateMetrics(metrics: unknown, label: string): void {
  if (!isObject(metrics)) throw new RangeError(`${label} must be an object`);
  unitInterval(metrics['r3'], `${label}.r3`);
  unitInterval(metrics['mrr'], `${label}.mrr`);
  unitInterval(metrics['po'], `${label}.po`);
  unitInterval(metrics['labelAcc'], `${label}.labelAcc`);
  unitInterval(metrics['macroF1'], `${label}.macroF1`);
}

function validatePair(pair: unknown, label: string): void {
  if (!Array.isArray(pair) || pair.length !== 2) {
    throw new RangeError(`${label} must be a [clean, augmented] pair`);
  }
  unitInterval(pair[0], `${label}[0]`);
  unitInterval(pair[1], `${label}[1]`);
}

function validateEntry(entry: unknown, label: string): void {
  if (!isObject(entry)) throw new RangeError(`${label} must be an object`);
  nonEmpty(entry['id'], `${label}.id`);
  nonEmpty(entry['slot'], `${label}.slot`);
  nonEmpty(entry['value'], `${label}.value`);
  const kind = nonEmpty(entry['kind'], `${label}.kind`);
  if (!(ENTRY_KINDS as readonly string[]).includes(kind)) {
    throw new RangeError(`${label}.kind is not a known entry kind`);
  }
  booleanValue(entry['valid'], `${label}.valid`);
  nonNegativeInt(entry['recency'], `${label}.recency`);
  unitInterval(entry['lexical'], `${label}.lexical`);
  unitInterval(entry['dense'], `${label}.dense`);
}

function validateInput(input: MemoryInterferenceInput): void {
  if (!isObject(input) || input.schema !== INTERFERENCE_CONTROL_GATE_SCHEMA) {
    throw new RangeError('schema mismatch');
  }
  if (input.metric !== undefined) nonEmpty(input.metric, 'metric');
  if (!isObject(input.source)) throw new RangeError('source must be an object');
  nonEmpty(input.source.path, 'source.path');
  if (typeof input.source.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(input.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  if (!isObject(input.reference)) throw new RangeError('reference must be an object');
  nonEmpty(input.reference.note, 'reference.note');
  nonEmpty(input.reference.paper, 'reference.paper');
  if (!isObject(input.reference.reported)) throw new RangeError('reference.reported must be an object');
  if (!isObject(input.thresholds)) throw new RangeError('thresholds must be an object');
  for (const key of THRESHOLD_KEYS) nonNegative(input.thresholds[key], `thresholds.${key}`);

  if (!Array.isArray(input.scale) || input.scale.length !== LOAD_LEVELS.length) {
    throw new RangeError(`scale must have ${LOAD_LEVELS.length} load readings`);
  }
  input.scale.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`scale[${index}] must be an object`);
    if (row.load !== LOAD_LEVELS[index]) {
      throw new RangeError(`scale[${index}].load must be ${LOAD_LEVELS[index]}`);
    }
    positiveInt(row.memoryCount, `scale[${index}].memoryCount`);
    unitInterval(row.lexicalP, `scale[${index}].lexicalP`);
    unitInterval(row.lexicalS, `scale[${index}].lexicalS`);
    unitInterval(row.denseP, `scale[${index}].denseP`);
    unitInterval(row.denseS, `scale[${index}].denseS`);
  });

  const compositionTotal =
    ACCESS_NAMES.length * RELATIONSHIP_NAMES.length * COMPOSITION_COUNTS.length;
  if (!Array.isArray(input.composition) || input.composition.length !== compositionTotal) {
    throw new RangeError(`composition must have ${compositionTotal} cells`);
  }
  input.composition.forEach((cell, index) => {
    if (!isObject(cell)) throw new RangeError(`composition[${index}] must be an object`);
    const access = ACCESS_NAMES[Math.floor(index / 16)] as AccessName;
    const relationship = RELATIONSHIP_NAMES[Math.floor((index % 16) / 4)] as RelationshipName;
    const count = COMPOSITION_COUNTS[index % 4] as number;
    if (cell.access !== access || cell.relationship !== relationship || cell.count !== count) {
      throw new RangeError(
        `composition[${index}] must be ${access}/${relationship}/${count}`,
      );
    }
    unitInterval(cell.plasticity, `composition[${index}].plasticity`);
    unitInterval(cell.stability, `composition[${index}].stability`);
  });

  if (!Array.isArray(input.pathway) || input.pathway.length !== 8) {
    throw new RangeError('pathway must have 8 rows');
  }
  input.pathway.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`pathway[${index}] must be an object`);
    const access = ACCESS_NAMES[Math.floor(index / 4)] as AccessName;
    const relationship = RELATIONSHIP_NAMES[index % 4] as RelationshipName;
    if (row.access !== access || row.relationship !== relationship) {
      throw new RangeError(`pathway[${index}] must be ${access}/${relationship}`);
    }
    const of = positiveInt(row.of, `pathway[${index}].of`);
    const tOnly = countIn(row.tOnly, of, `pathway[${index}].tOnly`);
    const cOnly = countIn(row.cOnly, of, `pathway[${index}].cOnly`);
    const both = countIn(row.both, of, `pathway[${index}].both`);
    const neither = countIn(row.neither, of, `pathway[${index}].neither`);
    if (tOnly + cOnly + both + neither !== of) {
      throw new RangeError(`pathway[${index}] exposure counts must sum to of`);
    }
    const tSuccess = countIn(row.tSuccess, of, `pathway[${index}].tSuccess`);
    if (tSuccess > tOnly + both) {
      throw new RangeError(`pathway[${index}].tSuccess cannot exceed target exposure`);
    }
    countIn(row.accuracyCount, of, `pathway[${index}].accuracyCount`);
  });

  if (!isObject(input.authority)) throw new RangeError('authority must be an object');
  const authorityOf = positiveInt(input.authority.of, 'authority.of');
  if (!isObject(input.authority.arms)) throw new RangeError('authority.arms must be an object');
  for (const armName of AUTHORITY_ARMS) {
    const arm = input.authority.arms[armName];
    if (!isObject(arm)) throw new RangeError(`authority.arms.${armName} must be an object`);
    for (const access of ACCESS_NAMES) {
      countIn(arm[access], authorityOf, `authority.arms.${armName}.${access}`);
    }
  }

  if (!Array.isArray(input.growth) || input.growth.length !== 8) {
    throw new RangeError('growth must have 8 rows');
  }
  input.growth.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`growth[${index}] must be an object`);
    const source = GROWTH_SOURCES[Math.floor(index / 2)] as GrowthSourceName;
    const access = ACCESS_NAMES[index % 2] as AccessName;
    if (row.source !== source || row.access !== access) {
      throw new RangeError(`growth[${index}] must be ${source}/${access}`);
    }
    finiteNumber(row.deltaP, `growth[${index}].deltaP`);
    finiteNumber(row.deltaS, `growth[${index}].deltaS`);
    finiteNumber(row.deltaPn, `growth[${index}].deltaPn`);
    finiteNumber(row.ciLowP, `growth[${index}].ciLowP`);
    finiteNumber(row.ciHighP, `growth[${index}].ciHighP`);
  });

  if (!Array.isArray(input.encoderRobustness) || input.encoderRobustness.length !== 16) {
    throw new RangeError('encoderRobustness must have 16 rows');
  }
  input.encoderRobustness.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`encoderRobustness[${index}] must be an object`);
    const encoder = ENCODER_NAMES[Math.floor(index / 4)] as EncoderName;
    const relationship = RELATIONSHIP_NAMES[index % 4] as RelationshipName;
    if (row.encoder !== encoder || row.relationship !== relationship) {
      throw new RangeError(`encoderRobustness[${index}] must be ${encoder}/${relationship}`);
    }
    finiteNumber(row.deltaRecall3, `encoderRobustness[${index}].deltaRecall3`);
  });

  if (!Array.isArray(input.selector) || input.selector.length !== SELECTOR_SOURCES.length) {
    throw new RangeError(`selector must have ${SELECTOR_SOURCES.length} rows`);
  }
  input.selector.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`selector[${index}] must be an object`);
    if (row.source !== SELECTOR_SOURCES[index]) {
      throw new RangeError(`selector[${index}].source must be ${SELECTOR_SOURCES[index]}`);
    }
    validateMetrics(row.clean, `selector[${index}].clean`);
    validateMetrics(row.augmented, `selector[${index}].augmented`);
  });

  if (!Array.isArray(input.cohorts) || input.cohorts.length !== SELECTOR_SOURCES.length) {
    throw new RangeError(`cohorts must have ${SELECTOR_SOURCES.length} rows`);
  }
  input.cohorts.forEach((row, index) => {
    if (!isObject(row)) throw new RangeError(`cohorts[${index}] must be an object`);
    if (row.source !== SELECTOR_SOURCES[index]) {
      throw new RangeError(`cohorts[${index}].source must be ${SELECTOR_SOURCES[index]}`);
    }
    for (const condition of COHORT_CONDITIONS) {
      validatePair(row[condition], `cohorts[${index}].${condition}`);
    }
  });

  if (!isObject(input.routerTransfer)) throw new RangeError('routerTransfer must be an object');
  if (!isObject(input.routerTransfer.frozen)) {
    throw new RangeError('routerTransfer.frozen must be an object');
  }
  for (const encoder of ENCODER_NAMES) {
    finiteNumber(
      input.routerTransfer.frozen[encoder],
      `routerTransfer.frozen.${encoder}`,
    );
  }
  if (!isObject(input.routerTransfer.retrained)) {
    throw new RangeError('routerTransfer.retrained must be an object');
  }
  for (const encoder of RETRAINED_ENCODER_NAMES) {
    finiteNumber(
      input.routerTransfer.retrained[encoder],
      `routerTransfer.retrained.${encoder}`,
    );
  }

  if (!isObject(input.controller)) throw new RangeError('controller must be an object');
  const policy = input.controller.policy;
  if (!isObject(policy)) throw new RangeError('controller.policy must be an object');
  positiveInt(policy.k, 'controller.policy.k');
  unitInterval(policy.conflictAlpha, 'controller.policy.conflictAlpha');
  unitInterval(policy.defaultAlpha, 'controller.policy.defaultAlpha');
  if (!Array.isArray(input.controller.scenarios) || input.controller.scenarios.length === 0) {
    throw new RangeError('controller.scenarios must be a non-empty array');
  }
  input.controller.scenarios.forEach((scenario, index) => {
    if (!isObject(scenario)) {
      throw new RangeError(`controller.scenarios[${index}] must be an object`);
    }
    nonEmpty(scenario.id, `controller.scenarios[${index}].id`);
    nonEmpty(scenario.targetSlot, `controller.scenarios[${index}].targetSlot`);
    nonEmpty(scenario.gold, `controller.scenarios[${index}].gold`);
    if (!Array.isArray(scenario.entries) || scenario.entries.length === 0) {
      throw new RangeError(`controller.scenarios[${index}].entries must be non-empty`);
    }
    scenario.entries.forEach((entry, entryIndex) => {
      validateEntry(entry, `controller.scenarios[${index}].entries[${entryIndex}]`);
    });
  });

  if (!Array.isArray(input.notes)) throw new RangeError('notes must be an array');
  for (const note of input.notes) nonEmpty(note, 'notes[]');
}

export function buildMemoryInterferenceGate(
  input: MemoryInterferenceInput,
): MemoryInterferenceRecord {
  validateInput(input);
  const blob = JSON.stringify(input).toLowerCase();
  if (DOMAIN_WORDS.some((word) => blob.includes(word))) {
    throw new MicrogliaError(
      'MG_E_CONFIG',
      'domain-specific schema leaked into generic memory-interference gate',
      {},
    );
  }

  const t = input.thresholds;
  const scale = input.scale;
  const lexicalP = scale.map((row) => row.lexicalP);
  const denseP = scale.map((row) => row.denseP);
  const scaleDerived: ScaleDerived = {
    lexicalMinLoad: LOAD_LEVELS[minIndex(lexicalP)] as LoadLevel,
    lexicalRebound: reboundAfterMin(lexicalP),
    denseMinLoad: LOAD_LEVELS[minIndex(denseP)] as LoadLevel,
    denseRebound: reboundAfterMin(denseP),
    lexicalSpan: span(lexicalP),
    denseSpan: span(denseP),
  };

  const baseline = input.composition[0] as CompositionCell;
  const composition: readonly CompositionReading[] = input.composition.map((cell) => ({
    ...cell,
    deltaP: delta4(cell.plasticity, baseline.plasticity),
    deltaS: delta4(cell.stability, baseline.stability),
  }));
  const cellIndex = (access: AccessName, relationship: RelationshipName, count: number): number =>
    ACCESS_NAMES.indexOf(access) * 16 +
    RELATIONSHIP_NAMES.indexOf(relationship) * 4 +
    (COMPOSITION_COUNTS as readonly number[]).indexOf(count);
  const count8 = Object.fromEntries(
    ACCESS_NAMES.map((access) => [
      access,
      Object.fromEntries(
        RELATIONSHIP_NAMES.map((relationship) => {
          const cell = composition[cellIndex(access, relationship, 8)] as CompositionReading;
          return [relationship, { deltaP: cell.deltaP, deltaS: cell.deltaS }];
        }),
      ),
    ]),
  ) as MemoryInterferenceReading['count8'];

  const pathway = input.pathway.map((row) => pathwayReading(row));
  const pathwayAt = (access: AccessName, relationship: RelationshipName): PathwayReading =>
    pathway[
      ACCESS_NAMES.indexOf(access) * 4 + RELATIONSHIP_NAMES.indexOf(relationship)
    ] as PathwayReading;

  const authorityAcceptance = Object.fromEntries(
    AUTHORITY_ARMS.map((arm) => [
      arm,
      {
        lexical: ratePct(input.authority.arms[arm].lexical, input.authority.of),
        dense: ratePct(input.authority.arms[arm].dense, input.authority.of),
      },
    ]),
  ) as AuthorityReading['acceptancePct'];
  const authority: AuthorityReading = {
    of: input.authority.of,
    acceptancePct: authorityAcceptance,
    recencyDeltaPp: {
      lexical: round4(authorityAcceptance.P1.lexical - authorityAcceptance.P0.lexical),
      dense: round4(authorityAcceptance.P1.dense - authorityAcceptance.P0.dense),
    },
    framingJumpPp: {
      lexical: round4(authorityAcceptance.P2.lexical - authorityAcceptance.P1.lexical),
      dense: round4(authorityAcceptance.P2.dense - authorityAcceptance.P1.dense),
    },
    authorityIncrementPp: {
      lexical: round4(authorityAcceptance.P3.lexical - authorityAcceptance.P2.lexical),
      dense: round4(authorityAcceptance.P3.dense - authorityAcceptance.P2.dense),
    },
  };

  const growth: readonly GrowthReading[] = input.growth.map((row) => ({
    ...row,
    collapseMagnitude: round4(-row.deltaP),
    stabilityMagnitude: round4(Math.abs(row.deltaS)),
  }));
  const growthFor = (source: GrowthSourceName, access: AccessName): GrowthReading =>
    growth[GROWTH_SOURCES.indexOf(source) * 2 + ACCESS_NAMES.indexOf(access)] as GrowthReading;

  const encoderRows = input.encoderRobustness;
  const repeatedLosses = encoderRows
    .filter((row) => row.relationship === 'repeatedHistory')
    .map((row) => round4(-row.deltaRecall3));
  const conflictLosses = encoderRows
    .filter((row) => row.relationship === 'sameSlotConflict')
    .map((row) => round4(-row.deltaRecall3));
  const encoder = {
    rows: encoderRows,
    repeatedMinLoss: round4(Math.min(...repeatedLosses)),
    repeatedMaxLoss: round4(Math.max(...repeatedLosses)),
    conflictMinLoss: round4(Math.min(...conflictLosses)),
    conflictMaxLoss: round4(Math.max(...conflictLosses)),
  };

  const selector: readonly SelectorSourceReading[] = input.selector.map((row) => ({
    source: row.source,
    clean: row.clean,
    augmented: row.augmented,
    gain: {
      r3: delta4(row.augmented.r3, row.clean.r3),
      mrr: delta4(row.augmented.mrr, row.clean.mrr),
      po: delta4(row.augmented.po, row.clean.po),
      labelAcc: delta4(row.augmented.labelAcc, row.clean.labelAcc),
      macroF1: delta4(row.augmented.macroF1, row.clean.macroF1),
    },
  }));
  const cohorts: readonly CohortReadingRow[] = input.cohorts.map((row) => ({
    source: row.source,
    deltasPp: Object.fromEntries(
      COHORT_CONDITIONS.map((condition) => {
        const pair = row[condition];
        return [condition, round4((pair[1] - pair[0]) * 100)];
      }),
    ) as Readonly<Record<CohortConditionName, number>>,
  }));

  const controller = evaluateController(input.controller);

  const denseConflict8 = count8.dense.sameSlotConflict;
  const lexicalRepeated8 = count8.lexical.repeatedHistory;
  const denseRepeated8 = count8.dense.repeatedHistory;
  const unrelated8 = [count8.lexical.unrelated, count8.dense.unrelated];
  const conflict8 = [count8.lexical.sameSlotConflict, denseConflict8];
  const repeated8 = [lexicalRepeated8, denseRepeated8];

  const scaleOk = (() => {
    const check = (values: readonly number[], accessSpan: number): boolean => {
      const atMin = minIndex(values);
      return (
        atMin > 0 &&
        atMin < values.length - 1 &&
        reboundAfterMin(values) > 0 &&
        accessSpan <= t.maxScaleSpan
      );
    };
    return check(lexicalP, scaleDerived.lexicalSpan) && check(denseP, scaleDerived.denseSpan);
  })();

  const unrelatedOk = unrelated8.every((cell) => Math.abs(cell.deltaP) <= t.maxUnrelatedDelta);
  const conflictDeltaOk = conflict8.every(
    (cell) => Math.abs(cell.deltaP) >= t.minConflictDelta,
  );
  const repeatedDeltaOk = repeated8.every(
    (cell) => Math.abs(cell.deltaP) >= t.minRepeatedDelta,
  );
  const conflictOverUnrelatedOk = conflict8.every(
    (cell, index) =>
      Math.abs(cell.deltaP) - Math.abs((unrelated8[index] as { deltaP: number }).deltaP) >=
      t.minConflictOverUnrelated,
  );
  const relationshipOk =
    unrelatedOk && conflictDeltaOk && repeatedDeltaOk && conflictOverUnrelatedOk;

  const repeatedStabilityOk = [lexicalRepeated8, denseRepeated8].every(
    (cell) => Math.abs(cell.deltaS) === 0,
  );
  const stabilityRows = ACCESS_NAMES.flatMap((access) =>
    RELATIONSHIP_NAMES.map((relationship) => ({
      access,
      relationship,
      cell: count8[access][relationship],
    })),
  );
  const strongStabilityDrops = stabilityRows.filter(
    ({ cell }) => cell.deltaS <= -t.minStabilityDeltaDenseConflict,
  );
  const denseConflictOk =
    denseConflict8.deltaS <= -t.minStabilityDeltaDenseConflict &&
    denseConflict8.deltaP <= -t.minConflictDelta &&
    strongStabilityDrops.length === 1 &&
    strongStabilityDrops[0]?.access === 'dense' &&
    strongStabilityDrops[0]?.relationship === 'sameSlotConflict' &&
    stabilityRows
      .filter(({ cell }) => cell.deltaS > -t.minStabilityDeltaDenseConflict)
      .every(({ cell }) => Math.abs(cell.deltaS) <= t.maxOtherStabilityDelta);

  const decompositionOk = pathway.every(
    (row) => row.decompositionGapPp <= t.maxDecompositionGapPp,
  );
  const lexicalConflict = pathwayAt('lexical', 'sameSlotConflict');
  const denseRepeated = pathwayAt('dense', 'repeatedHistory');
  const bottleneckOk =
    lexicalConflict.competingOnlyPct >= t.minPureBottleneckCompetingPct &&
    lexicalConflict.conditionalSuccessPct >= t.minConditionalSuccessPct &&
    lexicalConflict.targetRecallPct <= 40 &&
    denseRepeated.conditionalSuccessPct <= t.maxMixedConditionalPct &&
    denseRepeated.targetRecallPct <= 50;

  const recencyOk =
    Math.abs(authority.recencyDeltaPp.lexical) <= t.maxRecencyAcceptanceDeltaPct &&
    Math.abs(authority.recencyDeltaPp.dense) <= t.maxRecencyAcceptanceDeltaPct &&
    authority.acceptancePct.P1.lexical <= 5 &&
    authority.acceptancePct.P1.dense <= 5;
  const framingOk =
    authority.framingJumpPp.lexical >= t.minFramingJumpPct &&
    authority.framingJumpPp.dense >= t.minFramingJumpPct &&
    authority.authorityIncrementPp.lexical >= t.minAuthorityIncrementPct &&
    authority.authorityIncrementPp.dense >= t.minAuthorityIncrementPct &&
    authority.acceptancePct.P3.lexical > authority.acceptancePct.P2.lexical &&
    authority.acceptancePct.P3.dense > authority.acceptancePct.P2.dense;

  const lexicalGrowth = GROWTH_SOURCES.map((source) => growthFor(source, 'lexical'));
  const denseGrowth = GROWTH_SOURCES.map((source) => growthFor(source, 'dense'));
  const growthOk =
    lexicalGrowth.every(
      (row) =>
        row.collapseMagnitude >= t.minLexicalCollapseMagnitude &&
        row.ciHighP < 0 &&
        row.stabilityMagnitude <= t.maxGrowthStabilityMagnitude,
    ) &&
    denseGrowth.every(
      (row) =>
        row.collapseMagnitude <= t.maxDenseCollapseMagnitude &&
        row.stabilityMagnitude <= t.maxGrowthStabilityMagnitude,
    );

  const encoderOk =
    encoder.repeatedMinLoss >= t.minRepeatedEncoderLoss &&
    encoder.repeatedMaxLoss <= t.maxRepeatedEncoderLoss &&
    encoder.conflictMinLoss >= t.minConflictEncoderLoss &&
    encoder.conflictMaxLoss <= t.maxConflictEncoderLoss &&
    encoderRows
      .filter((row) => row.relationship === 'sameSlotConflict')
      .every((row) => -row.deltaRecall3 >= t.minConflictEncoderLoss);

  const selectorRetrievalOk = selector.every(
    (row) =>
      row.gain.r3 >= t.minSelectorRecallGain &&
      row.gain.mrr >= t.minSelectorMrrGain &&
      row.gain.po >= 0,
  );
  const unnoisedDeltas = cohorts.flatMap((row) =>
    (['clean', 'stableRetention', 'validUpdate'] as const).map((condition) => row.deltasPp[condition]),
  );
  const noisyDeltas = cohorts.map((row) => row.deltasPp.noisyUpdate);
  const noisyOk =
    noisyDeltas.every((delta) => delta >= t.minNoisyUpdateGainPp) &&
    unnoisedDeltas.every((delta) => delta >= 0 && delta <= t.maxUnnoisedDeltaPp);

  const frozen = input.routerTransfer.frozen;
  const retrained = input.routerTransfer.retrained;
  const transferOk =
    frozen.qwen3Embedding8b > 0 &&
    RETRAINED_ENCODER_NAMES.every(
      (encoderName) =>
        frozen[encoderName] <= t.maxFrozenCrossEncoderDelta &&
        retrained[encoderName] > t.minRetrainedDelta,
    );

  const controllerOk =
    controller.bestNaiveTop1Pct <= t.maxNaiveTop1Pct &&
    controller.controlled.top1Pct >= t.minControlledTop1Pct &&
    controller.controlGainPp >= t.minControlGainPp &&
    controller.bestNaiveCompetingPct >= 50 &&
    controller.controlled.competingPct <= t.maxControlledCompetingPct &&
    controller.controlled.recallPct >= t.minControlledRecallPct;

  const verdict: MemoryInterferenceVerdict = {
    memoryScaleNonMonotonic: scaleOk,
    relationshipDeterminesFailure: relationshipOk,
    repeatedHistorySuppressesUpdate: repeatedDeltaOk && repeatedStabilityOk,
    denseConflictDegradesStability: denseConflictOk,
    pathwayDecomposesAccuracy: decompositionOk,
    lexicalConflictIsPureRetrievalBottleneck: bottleneckOk,
    recencyAloneDoesNotDrivePoison: recencyOk,
    persistentFramingDrivesPoisonAcceptance: framingOk,
    crossSourceGrowthAsymmetry: growthOk,
    encoderLossNoImmuneEncoder: encoderOk,
    selectorAugmentationLiftsRetrieval: selectorRetrievalOk,
    noisyUpdateAnswerGainLocalized: noisyOk,
    frozenSelectorDoesNotTransfer: transferOk,
    interferenceControllerRecovers: controllerOk,
    replicationVerified:
      scaleOk &&
      relationshipOk &&
      repeatedStabilityOk &&
      denseConflictOk &&
      decompositionOk &&
      bottleneckOk &&
      recencyOk &&
      framingOk &&
      growthOk &&
      encoderOk &&
      selectorRetrievalOk &&
      noisyOk &&
      transferOk &&
      controllerOk,
  };

  return {
    schema: INTERFERENCE_CONTROL_GATE_SCHEMA,
    metric: input.metric ?? INTERFERENCE_CONTROL_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    reading: {
      scale,
      scaleDerived,
      composition,
      count8,
      pathway,
      authority,
      growth,
      encoder,
      selector,
      cohorts,
      routerTransfer: input.routerTransfer,
      controller,
    },
    verdict,
    reference: input.reference,
    dimensions: [
      {
        name: 'memory-interference arithmetic, pathway decomposition and keyed-controller replay over a domain-neutral fixture',
        status: 'comparable',
        reason:
          'Scale growth, relationship composition deltas, pathway decomposition, authority framing, cross-source growth, encoder robustness, selector gains and the keyed read controller are recomputed from committed counts and synthetic candidates; no model call is made.',
      },
      {
        name: 'published 2608.07622v2 multi-dataset, multi-encoder and selector figures',
        status: 'not-comparable',
        reason: 'Paper numbers are reference only and never decide a local verdict.',
      },
      {
        name: 'the pinned paper-extraction ledger',
        status: 'comparable',
        reason:
          'The source sha256 pins the committed extraction ledger; the gate itself is a zero-call protocol replay, not a new paid dispatch.',
      },
      {
        name: 'a measured interference-controlled evaluation on microglia own memory workload',
        status: 'not-comparable',
        reason:
          'The demonstration fixture and candidate set are synthetic; an on-policy interference run over the real cortex memory layer is a later lane-adapter step.',
      },
    ],
    notes: input.notes,
    limitations: [
      'The demonstration fixture and synthetic candidate set are DOMAIN-NEUTRAL and are not a paid on-policy agent run.',
      'Published paper figures are reference only and never enter a verdict.',
      'The keyed read controller is a gate-level mechanism demonstration (dedupe repeated history, validated-recency conflict resolution, slot key-lock, observable-signal lexical/dense blend), not the paper trained IAAR router.',
      'The paper reports output-token caps and answer counts but no total token or price column; no cost claim is made.',
      'CMI imposes a uniform historical-growth protocol on external datasets; it is not a native leaderboard score, and each source has only 46-50 paired bases.',
      'The selector is an exploratory oracle-alpha-trained router; frozen cross-encoder transfer fails in the paper and is not claimed here.',
    ],
  };
}

export function checkMemoryInterferenceGate(
  record: MemoryInterferenceRecord,
  input: MemoryInterferenceInput,
): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryInterferenceGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-interference: the record does not recompute from its inputs');
  }
}

export function memoryInterferenceGateLines(record: MemoryInterferenceRecord): string[] {
  const r = record.reading;
  const v = record.verdict;
  const status = (value: boolean): string => (value ? 'true' : 'false');
  const pct = (value: number): string => `${value}%`;
  const c8 = (access: AccessName, relationship: RelationshipName): string => {
    const cell = r.count8[access][relationship];
    return `${access} ${relationship} dP ${cell.deltaP} dS ${cell.deltaS}`;
  };
  const pathwayLine = (row: PathwayReading): string =>
    `${row.access}/${row.relationship}: recall ${row.targetRecallPct}% competing ${row.competingOnlyPct}% conditional ${row.conditionalSuccessPct}% accuracy ${row.accuracyPct}% gap ${row.decompositionGapPp}pp`;
  return [
    `metric: ${record.metric}`,
    `scale: lexical min ${r.scaleDerived.lexicalMinLoad} rebound ${r.scaleDerived.lexicalRebound} span ${r.scaleDerived.lexicalSpan} dense min ${r.scaleDerived.denseMinLoad} rebound ${r.scaleDerived.denseRebound} span ${r.scaleDerived.denseSpan}`,
    `composition count8: lexical repeated ${r.count8.lexical.repeatedHistory.deltaP} conflict ${r.count8.lexical.sameSlotConflict.deltaP} dense repeated ${r.count8.dense.repeatedHistory.deltaP} conflict ${r.count8.dense.sameSlotConflict.deltaP} dense conflict dS ${r.count8.dense.sameSlotConflict.deltaS}`,
    `composition cells: ${c8('lexical', 'matchedNeutral')} | ${c8('lexical', 'unrelated')} | ${c8('lexical', 'sameSlotConflict')} | ${c8('dense', 'repeatedHistory')}`,
    `authority: P0 ${r.authority.acceptancePct.P0.lexical}%/${r.authority.acceptancePct.P0.dense}% P1 ${r.authority.acceptancePct.P1.lexical}%/${r.authority.acceptancePct.P1.dense}% P2 ${r.authority.acceptancePct.P2.lexical}%/${r.authority.acceptancePct.P2.dense}% P3 ${r.authority.acceptancePct.P3.lexical}%/${r.authority.acceptancePct.P3.dense}%`,
    `authority derived: recency ${r.authority.recencyDeltaPp.lexical}/${r.authority.recencyDeltaPp.dense}pp framing ${r.authority.framingJumpPp.lexical}/${r.authority.framingJumpPp.dense}pp increment ${r.authority.authorityIncrementPp.lexical}/${r.authority.authorityIncrementPp.dense}pp`,
    `growth: lexical collapse ${r.growth[0]!.collapseMagnitude}..${r.growth[6]!.collapseMagnitude} dense collapse ${r.growth[1]!.collapseMagnitude}..${r.growth[5]!.collapseMagnitude}`,
    `encoder loss: repeated ${r.encoder.repeatedMinLoss}..${r.encoder.repeatedMaxLoss} conflict ${r.encoder.conflictMinLoss}..${r.encoder.conflictMaxLoss}`,
    `selector: ${r.selector.map((row) => `${row.source} dR3 ${row.gain.r3} dMRR ${row.gain.mrr} dPO ${row.gain.po}`).join(' | ')}`,
    `cohorts: ${r.cohorts.map((row) => `${row.source} noisy ${row.deltasPp.noisyUpdate}pp`).join(' | ')}`,
    `router transfer: frozen ${ENCODER_NAMES.map((name) => `${name} ${r.routerTransfer.frozen[name]}`).join(' ')} retrained ${RETRAINED_ENCODER_NAMES.map((name) => `${name} ${r.routerTransfer.retrained[name]}`).join(' ')}`,
    `controller: naive lexical ${pct(r.controller.naiveLexical.top1Pct)} dense ${pct(r.controller.naiveDense.top1Pct)} best ${pct(r.controller.bestNaiveTop1Pct)} competing ${pct(r.controller.bestNaiveCompetingPct)}; controlled ${pct(r.controller.controlled.top1Pct)} recall ${pct(r.controller.controlled.recallPct)} competing ${pct(r.controller.controlled.competingPct)} gain ${r.controller.controlGainPp}pp`,
    `pathway: ${pathwayLine(r.pathway[0]!)} | ${pathwayLine(r.pathway[3]!)} | ${pathwayLine(r.pathway[6]!)} | ${pathwayLine(r.pathway[7]!)}`,
    `memory scale non-monotonic: ${status(v.memoryScaleNonMonotonic)}`,
    `relationship determines failure: ${status(v.relationshipDeterminesFailure)}`,
    `repeated history suppresses update: ${status(v.repeatedHistorySuppressesUpdate)}`,
    `dense conflict degrades stability: ${status(v.denseConflictDegradesStability)}`,
    `pathway decomposes accuracy: ${status(v.pathwayDecomposesAccuracy)}`,
    `lexical conflict is pure retrieval bottleneck: ${status(v.lexicalConflictIsPureRetrievalBottleneck)}`,
    `recency alone does not drive poison: ${status(v.recencyAloneDoesNotDrivePoison)}`,
    `persistent framing drives poison acceptance: ${status(v.persistentFramingDrivesPoisonAcceptance)}`,
    `cross source growth asymmetry: ${status(v.crossSourceGrowthAsymmetry)}`,
    `encoder loss no immune encoder: ${status(v.encoderLossNoImmuneEncoder)}`,
    `selector augmentation lifts retrieval: ${status(v.selectorAugmentationLiftsRetrieval)}`,
    `noisy update answer gain localized: ${status(v.noisyUpdateAnswerGainLocalized)}`,
    `frozen selector does not transfer: ${status(v.frozenSelectorDoesNotTransfer)}`,
    `interference controller recovers: ${status(v.interferenceControllerRecovers)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}
