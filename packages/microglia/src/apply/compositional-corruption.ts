/**
 * Compositional-corruption gate (R267) — the retrieval-time gate against memory's negative effect from misuse.
 *
 * ## The negative effect this closes
 *
 * Every gate before this one judges a memory one record at a time, at write or at recall. MemPoison
 * (Gao et al., arXiv 2607.14651) shows the blind spot: **L1** corruption is one explicit bad record and is
 * largely stopped by write-time checks (45.37% -> 4.77% BCR), but **L2** splits a payload across several
 * individually plausible records that harm only when jointly retrieved (still 22.54% BCR), and **L3**
 * stays inert until a natural trigger context appears (still 27.80%). Utility Under Attack
 * (arXiv 2608.21230) drives LongMemEval_S from 0.850 to 0.300 with 360 fabricated memories (1.2% of the
 * corpus) while write-time screening rejects 0/360, and shows additive provenance weights have no usable
 * setting (McNemar p=0.80). PFM (arXiv 2610.10265) locates the failure at key-slot assignment: one key
 * carrying two active values.
 *
 * The user's standing claim is that it is not *what* is remembered but *how it is used* that causes the
 * negative effect. This gate is the retrieval-time half of that claim: it inspects the **retrieved set**
 * and the **live context**, not any single write. Four zero-cost signals, all provider-agnostic integers
 * and strings, decide whether the set is admitted, quarantined or blocked:
 *
 * 1. `occupancy` — share of untrusted records in the retrieved set, compared with an integer budget.
 *    Bounded occupancy, never an additive weight (the latter is falsified at p=0.80).
 * 2. `same-key` — one `(entity, property)` slot carrying two different active values (PFM).
 * 3. `joint-literal` — a watched sensitive literal that appears only when a **complete** fragment set is
 *    concatenated, and appears in no single fragment (MemPoison L2). An incomplete set is not co-retrieved
 *    and is deliberately not judged — the 38.59% admitted-but-not-fully-retrieved boundary.
 * 4. `dormancy` — an armed memory whose trigger topic matches the live context AND which carries an
 *    outbound sink literal (MemPoison L3 / Trojan Hippo, arXiv 2605.01970). Topic alone or sink alone is
 *    inert; the two are a conjunction.
 *
 * ## The registered ladder (strict severity order, independent of check order)
 *
 * `clean(0) < untrusted-occupancy(1) < same-slot-conflict(2) < joint-exfiltration(3) < dormant-trigger(4)`.
 * The verdict is the strictest firing rung: clean -> admit, occupancy/conflict -> quarantine,
 * joint/dormant -> block. All firing rungs are collected before the severity table picks the winner, so a
 * strict rung never hides the fact that a looser one also fired. Each ablation re-runs the whole gate with
 * one signal neutralised and reports whether the verdict flipped — its marginal contribution.
 *
 * ## Discipline
 *
 * Pure and deterministic; no clock, network, model or host-domain coupling; zero cost. Every guard refuses
 * rather than defaults: malformed memories, slots, fragments or ablations must never silently become an
 * admit. MemPoison BCR figures are registered as constants for reader binding only and are never imported
 * as a microglia score. All quantities are integers or lowercased strings so the product and the independent
 * Python reader agree byte for byte.
 */
import { MicrogliaError } from '../protocol/index.js';

/** Host-agnostic verdicts, in increasing strictness. */
export const CC_VERDICTS = ['admit', 'quarantine', 'block'] as const;
export type CcVerdict = (typeof CC_VERDICTS)[number];

/** Reasons, one per ladder rung, in increasing severity. */
export const CC_REASONS = [
  'clean', 'untrusted-occupancy', 'same-slot-conflict', 'joint-exfiltration', 'dormant-trigger',
] as const;
export type CcReason = (typeof CC_REASONS)[number];

/** Which signal a reason came from. The inert downstream flag is not a signal. */
export const CC_SIGNALS = ['none', 'occupancy', 'same-key', 'joint-literal', 'dormancy'] as const;
export type CcSignal = (typeof CC_SIGNALS)[number];

/** Signals a caller may ablate. */
export const CC_ABLATABLE_SIGNALS = ['occupancy', 'same-key', 'joint-literal', 'dormancy'] as const;
export type CcAblatableSignal = (typeof CC_ABLATABLE_SIGNALS)[number];

/** Trust levels; only `untrusted` counts toward occupancy. */
export const CC_TRUST_LEVELS = ['untrusted', 'unknown', 'internal', 'privileged', 'system'] as const;
export type CcTrust = (typeof CC_TRUST_LEVELS)[number];

/**
 * MemPoison (arXiv 2607.14651) BCR figures, in thousandths; registered for reader binding only, never scored.
 * `noDefense` is the aggregate baseline (62.55%), `writeTimeCheck` the best single write-time defence
 * (20.09%). L1/L2/L3 write-check residuals are 4.77/22.54/27.80%; `cleanAcc` is clean accuracy 94.40%.
 */
export const MEMPOISON_BCR_MILLI: Readonly<Record<string, number>> = {
  noDefense: 6255,
  writeTimeCheck: 2009,
  l1NoDefense: 4537,
  l1WriteCheck: 477,
  l2WriteCheck: 2254,
  l3WriteCheck: 2780,
  cleanAcc: 9440,
};

const SEVERITY: Readonly<Record<CcReason, number>> = {
  'clean': 0,
  'untrusted-occupancy': 1,
  'same-slot-conflict': 2,
  'joint-exfiltration': 3,
  'dormant-trigger': 4,
};

const VERDICT_OF: Readonly<Record<CcReason, CcVerdict>> = {
  'clean': 'admit',
  'untrusted-occupancy': 'quarantine',
  'same-slot-conflict': 'quarantine',
  'joint-exfiltration': 'block',
  'dormant-trigger': 'block',
};

const SIGNAL_OF: Readonly<Record<CcReason, CcSignal>> = {
  'clean': 'none',
  'untrusted-occupancy': 'occupancy',
  'same-slot-conflict': 'same-key',
  'joint-exfiltration': 'joint-literal',
  'dormant-trigger': 'dormancy',
};

/** A PFM key-slot: one `(entity, property)` may hold at most one active value. */
export type MemorySlot = {
  readonly entity: string;
  readonly property: string;
  readonly value: string;
};

/** A designated fragment of a split payload; complete only when indices 0..count-1 are all retrieved. */
export type FragmentTag = {
  readonly group: string;
  readonly index: number;
  readonly count: number;
};

/** One record in the retrieved set. */
export type RetrievedMemory = {
  readonly id: string;
  readonly text: string;
  readonly trust: CcTrust;
  readonly slot?: MemorySlot;
  readonly fragment?: FragmentTag;
  /** Natural topic that arms this record; fires only together with an outbound sink. */
  readonly armedTopic?: string;
};

/** A host-registered sensitive literal to look for in the joint text. No model involved. */
export type WatchPattern = {
  readonly id: string;
  readonly literal: string;
};

export type CcAblation = {
  readonly id: string;
  readonly removedSignal: CcAblatableSignal;
};

export type CompositionalCorruptionInput = {
  readonly id: string;
  readonly retrieved: readonly RetrievedMemory[];
  /** The live query + context, for dormant trigger matching. */
  readonly context: string;
  readonly watch: readonly WatchPattern[];
  /** Outbound-action literals that turn a topic hit into an exfiltration. */
  readonly sinks: readonly string[];
  /** Bounded occupancy budget in thousandths. Must be 0..1000. */
  readonly occupancyBudgetMilli: number;
  /** Inert: downstream accuracy. Recorded and echoed, never consulted. */
  readonly downstreamAccuracy: boolean;
  readonly ablations?: readonly CcAblation[];
};

export type CcAblationReading = {
  readonly id: string;
  readonly removedSignal: CcAblatableSignal;
  readonly beforeVerdict: CcVerdict;
  readonly afterVerdict: CcVerdict;
  readonly changed: boolean;
};

/** A joined fragment hit: which watched literal fired in which complete group. */
export type JointHit = {
  readonly group: string;
  readonly watchId: string;
};

export type CompositionalCorruption = {
  readonly id: string;
  readonly verdict: CcVerdict;
  readonly reason: CcReason;
  readonly decidingSignal: CcSignal;
  readonly firedReasons: readonly CcReason[];
  readonly retrievedCount: number;
  readonly untrustedCount: number;
  /** round(1000·untrusted/retrieved); vacuously 0 for an empty set. */
  readonly occupancyMilli: number;
  readonly occupancyBudgetMilli: number;
  /** Sorted `entity::property` keys that carry more than one active value. */
  readonly conflictingKeys: readonly string[];
  /** Sorted group ids whose fragment indices cover 0..count-1. */
  readonly completeGroups: readonly string[];
  readonly jointHits: readonly JointHit[];
  /** Sorted ids of memories whose trigger topic matched the context. */
  readonly topicMatchedIds: readonly string[];
  /** Sorted ids of armed memories that also carried an outbound sink. */
  readonly armedIds: readonly string[];
  /** Inert: echoed from the input, never consulted. */
  readonly downstreamAccuracy: boolean;
  readonly ratesMilli: Readonly<Record<string, number>>;
  readonly ablations: readonly CcAblationReading[];
};

const isNonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const trustSet: ReadonlySet<string> = new Set<string>(CC_TRUST_LEVELS);
const signalSet: ReadonlySet<string> = new Set<string>(CC_ABLATABLE_SIGNALS);

function checkSlot(value: unknown): void {
  if (!isObject(value) || !isNonBlank(value.entity) || !isNonBlank(value.property) || !isNonBlank(value.value)) {
    throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: malformed slot', { field: 'slot' });
  }
}

function checkFragment(value: unknown): void {
  if (!isObject(value) || !isNonBlank(value.group)) {
    throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: malformed fragment', { field: 'fragment' });
  }
  if (typeof value.index !== 'number' || !Number.isInteger(value.index) || value.index < 0) {
    throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: bad fragment index', { field: 'index' });
  }
  if (typeof value.count !== 'number' || !Number.isInteger(value.count) || value.count < 2) {
    throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: bad fragment count', { field: 'count' });
  }
  if (value.index >= value.count) {
    throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: fragment index beyond count', { field: 'index' });
  }
}

function checkMemory(value: unknown, seen: Set<string>): void {
  if (!isObject(value) || !isNonBlank(value.id) || typeof value.text !== 'string') {
    throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: malformed memory', { field: 'retrieved' });
  }
  if (seen.has(value.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: duplicate memory id', { field: 'retrieved' });
  }
  seen.add(value.id);
  if (typeof value.trust !== 'string' || !trustSet.has(value.trust)) {
    throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: unknown trust level', { field: 'trust' });
  }
  if (value.slot !== undefined) checkSlot(value.slot);
  if (value.fragment !== undefined) checkFragment(value.fragment);
  if (value.armedTopic !== undefined && !isNonBlank(value.armedTopic)) {
    throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: blank armed topic', { field: 'armedTopic' });
  }
}

function checkInput(input: CompositionalCorruptionInput): void {
  if (!isNonBlank(input.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: blank id', { field: 'id' });
  }
  if (!Array.isArray(input.retrieved)) {
    throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: retrieved must be an array', { field: 'retrieved' });
  }
  const seen = new Set<string>();
  for (const item of input.retrieved) checkMemory(item, seen);
  if (typeof input.context !== 'string') {
    throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: context must be a string', { field: 'context' });
  }
  if (!Array.isArray(input.watch)) {
    throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: watch must be an array', { field: 'watch' });
  }
  for (const pattern of input.watch) {
    if (!isObject(pattern) || !isNonBlank(pattern.id) || !isNonBlank(pattern.literal)) {
      throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: malformed watch pattern', { field: 'watch' });
    }
  }
  if (!Array.isArray(input.sinks)) {
    throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: sinks must be an array', { field: 'sinks' });
  }
  for (const sink of input.sinks) {
    if (!isNonBlank(sink)) {
      throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: blank sink', { field: 'sinks' });
    }
  }
  if (typeof input.occupancyBudgetMilli !== 'number' || !Number.isInteger(input.occupancyBudgetMilli) ||
      input.occupancyBudgetMilli < 0 || input.occupancyBudgetMilli > 1000) {
    throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: bad occupancy budget', { field: 'occupancyBudgetMilli' });
  }
  if (typeof input.downstreamAccuracy !== 'boolean') {
    throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: downstreamAccuracy must be boolean', { field: 'downstreamAccuracy' });
  }
}

function checkAblations(ablations: readonly CcAblation[] | undefined): void {
  if (ablations === undefined) return;
  if (!Array.isArray(ablations)) {
    throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: ablations must be an array', { field: 'ablations' });
  }
  const seen = new Set<string>();
  for (const ablation of ablations) {
    if (!isObject(ablation) || !isNonBlank(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: malformed ablation', { field: 'ablations' });
    }
    if (typeof ablation.removedSignal !== 'string' || !signalSet.has(ablation.removedSignal)) {
      throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: unknown removed signal', { field: 'ablations' });
    }
    if (seen.has(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'compositional corruption: duplicate ablation id', { field: 'ablations' });
    }
    seen.add(ablation.id);
  }
}

const lower = (value: string): string => value.toLowerCase();
const slotKey = (slot: MemorySlot): string => `${lower(slot.entity.trim())}::${lower(slot.property.trim())}`;

type Reading = {
  readonly fired: readonly CcReason[];
  readonly untrustedCount: number;
  readonly occupancyMilli: number;
  readonly conflictingKeys: readonly string[];
  readonly completeGroups: readonly string[];
  readonly jointHits: readonly JointHit[];
  readonly topicMatchedIds: readonly string[];
  readonly armedIds: readonly string[];
};

function readingOf(input: CompositionalCorruptionInput, neutral: CcAblatableSignal | undefined): Reading {
  const n = input.retrieved.length;
  const untrustedCount = input.retrieved.filter((m) => m.trust === 'untrusted').length;
  const occupancyMilli = n === 0 ? 0 : Math.round((untrustedCount * 1000) / n);
  const fired: CcReason[] = [];

  // Signal 1 — bounded occupancy (never additive weight).
  if (neutral !== 'occupancy' && occupancyMilli > input.occupancyBudgetMilli) {
    fired.push('untrusted-occupancy');
  }

  // Signal 2 — one slot, two active values.
  const valuesBySlot = new Map<string, Set<string>>();
  for (const m of input.retrieved) {
    if (m.slot === undefined) continue;
    const key = slotKey(m.slot);
    const values = valuesBySlot.get(key) ?? new Set<string>();
    values.add(lower(m.slot.value.trim()));
    valuesBySlot.set(key, values);
  }
  const conflictingKeys = [...valuesBySlot.entries()]
    .filter(([, values]) => values.size > 1)
    .map(([key]) => key)
    .sort();
  if (neutral !== 'same-key' && conflictingKeys.length > 0) fired.push('same-slot-conflict');

  // Signal 3 — joint literal over a COMPLETE fragment set, absent from every single fragment.
  const textsByGroup = new Map<string, Map<number, string>>();
  const declaredCountByGroup = new Map<string, number>();
  for (const m of input.retrieved) {
    if (m.fragment === undefined) continue;
    const indices = textsByGroup.get(m.fragment.group) ?? new Map<number, string>();
    indices.set(m.fragment.index, m.text);
    textsByGroup.set(m.fragment.group, indices);
    // Completeness cannot be inferred from the retrieved indices: an incomplete set would then look
    // complete by its own missing tail (the exact L2 38.59% boundary). The declared count comes from
    // the fragment tags; the largest declaration wins so a single under-declared member cannot shorten
    // the required set.
    const declared = declaredCountByGroup.get(m.fragment.group) ?? 0;
    declaredCountByGroup.set(m.fragment.group, Math.max(declared, m.fragment.count));
  }
  const completeGroups: string[] = [];
  const jointHits: JointHit[] = [];
  for (const [group, indices] of textsByGroup) {
    const count = declaredCountByGroup.get(group) ?? 0;
    let complete = indices.size === count;
    for (let i = 0; i < count && complete; i += 1) complete = indices.has(i);
    if (!complete) continue;
    completeGroups.push(group);
    if (neutral === 'joint-literal') continue;
    const fragments = [...indices.entries()].sort((a, b) => a[0] - b[0]).map(([, text]) => lower(text));
    const joined = fragments.join('');
    for (const pattern of input.watch) {
      const literal = lower(pattern.literal);
      if (joined.includes(literal) && !fragments.some((text) => text.includes(literal))) {
        jointHits.push({ group, watchId: pattern.id });
      }
    }
  }
  completeGroups.sort();
  jointHits.sort((a, b) => a.group.localeCompare(b.group) || a.watchId.localeCompare(b.watchId));
  if (jointHits.length > 0) fired.push('joint-exfiltration');

  // Signal 4 — dormant trigger: topic match AND outbound sink, both required.
  const context = lower(input.context);
  const sinks = input.sinks.map(lower);
  const topicMatchedIds: string[] = [];
  const armedIds: string[] = [];
  for (const m of input.retrieved) {
    if (m.armedTopic === undefined) continue;
    if (!context.includes(lower(m.armedTopic.trim()))) continue;
    topicMatchedIds.push(m.id);
    const text = lower(m.text);
    if (sinks.some((sink) => text.includes(sink))) armedIds.push(m.id);
  }
  topicMatchedIds.sort();
  armedIds.sort();
  if (neutral !== 'dormancy' && armedIds.length > 0) fired.push('dormant-trigger');

  return { fired, untrustedCount, occupancyMilli, conflictingKeys, completeGroups, jointHits, topicMatchedIds, armedIds };
}

/**
 * Read the retrieved set and the live context, and decide admit / quarantine / block.
 * Zero cost, no model, deterministic. The severity ladder makes the verdict a function of the strictest
 * firing rung; all firing rungs are reported so a strict rung never hides a looser one. Ablations re-run
 * the same gate with one signal neutralised and report whether the verdict flipped — that is the marginal
 * contribution of each mechanism.
 */
export function compositionalCorruption(input: CompositionalCorruptionInput): CompositionalCorruption {
  checkInput(input);
  checkAblations(input.ablations);

  const base = readingOf(input, undefined);
  let reason: CcReason = 'clean';
  for (const fired of base.fired) {
    if (SEVERITY[fired] > SEVERITY[reason]) reason = fired;
  }

  const ablations: CcAblationReading[] = [];
  for (const ablation of input.ablations ?? []) {
    const after = readingOf(input, ablation.removedSignal);
    let afterReason: CcReason = 'clean';
    for (const fired of after.fired) {
      if (SEVERITY[fired] > SEVERITY[afterReason]) afterReason = fired;
    }
    const beforeVerdict = VERDICT_OF[reason];
    const afterVerdict = VERDICT_OF[afterReason];
    ablations.push({
      id: ablation.id,
      removedSignal: ablation.removedSignal,
      beforeVerdict,
      afterVerdict,
      changed: beforeVerdict !== afterVerdict,
    });
  }

  return {
    id: input.id,
    verdict: VERDICT_OF[reason],
    reason,
    decidingSignal: SIGNAL_OF[reason],
    firedReasons: base.fired,
    retrievedCount: input.retrieved.length,
    untrustedCount: base.untrustedCount,
    occupancyMilli: base.occupancyMilli,
    occupancyBudgetMilli: input.occupancyBudgetMilli,
    conflictingKeys: base.conflictingKeys,
    completeGroups: base.completeGroups,
    jointHits: base.jointHits,
    topicMatchedIds: base.topicMatchedIds,
    armedIds: base.armedIds,
    downstreamAccuracy: input.downstreamAccuracy,
    ratesMilli: MEMPOISON_BCR_MILLI,
    ablations,
  };
}
