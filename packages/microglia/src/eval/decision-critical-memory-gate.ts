/**
 * R345 — decision-critical memory: replay the DC-Bench "does agent memory keep what decisions
 * depend on?" result as zero-call arithmetic and decide whether a memory keeps the earlier
 * information that can flip the next action, measured by paired accuracy.
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R336–R344 gate what to write, when to recall, which memory has causal utility, whether the
 * judging signal is reliable, and whom to evict at capacity. None of them asks whether the
 * memory actually retains the field a decision depends on, nor whether the evaluation itself
 * rewards a default answer. arXiv 2612.01503 (DC-Bench, 1 Dec 2026) formalises both. Earlier
 * information is *decision-critical* when changing its value changes the correct next action
 * while the task and the current observation stay fixed. A benchmark pair differs only in that
 * earlier information and requires different next actions; paired accuracy credits a pair only
 * when BOTH trajectories are answered correctly, so a constant default action that happens to
 * match one trajectory scores zero. L1 (recoverability) and L2 (decision use) are separate:
 * an agent may retrieve the updated value (or recover the field) and still not act on it.
 *
 * The replay builds a domain-neutral demonstration set where:
 *   - paired accuracy is strictly below marginal (per-trajectory) accuracy for every memory
 *     policy, and a constant default action has positive marginal accuracy but zero paired;
 *   - the ledger recovers 65% of critical fields but turns only 42.5% of pairs into two
 *     correct decisions (recoverability is not use);
 *   - a small ledger selected by the counterfactual rule "would a different value change the
 *     action?" beats every similarity/recency baseline on paired decisions at a third of the
 *     full-history token cost, while trailing full history by less than the registered margin;
 *   - observation-mediated differences far earlier than the recent window collapse recency and
 *     similarity baselines, while the ledger keeps them;
 *   - adding an event log lifts recoverability substantially without lifting decision use;
 *   - an unobserved but decision-critical field stays explicitly unresolved.
 *
 * ## Arithmetic (all fixture-derived)
 *
 *   critical(f)      = valueA != valueB and actionA != actionB       (same task + observation)
 *   select(fields)   -> kept (observed critical), dropped (observed non-critical), unresolved
 *   paired(p)        = bothCorrect / of
 *   marginal(p)      = (2 * bothCorrect + oneCorrect) / (2 * of)
 *   recoverable(p)   = recoverable / of
 *   recall(S, C)     = |S intersect C| / |C| ; precision(S, C) = |S intersect C| / |S|
 *   lift(with, w/o)  = pct(with) - pct(w/o)                           (event-log ablation)
 *
 * Published DC-Bench numbers live only in `reference` and never decide a verdict. A
 * domain-specific schema is refused at runtime so the layer stays generic.
 */
import { createHash } from 'node:crypto';
import { MicrogliaError } from '../protocol/index.js';

export const DECISION_CRITICAL_MEMORY_GATE_SCHEMA = 'microglia.decision-critical-memory-gate/1';
export const DECISION_CRITICAL_MEMORY_GATE_METRIC = 'decision-critical-memory@dc-bench@1';

export const POLICY_NAMES = ['fullHistory', 'recentWindow', 'retrievalMemory', 'summaryMemory', 'decisionLedger', 'defaultAction'] as const;
export type PolicyName = (typeof POLICY_NAMES)[number];
export const MEMORY_POLICY_NAMES = ['fullHistory', 'recentWindow', 'retrievalMemory', 'summaryMemory', 'decisionLedger'] as const;
export type MemoryPolicyName = (typeof MEMORY_POLICY_NAMES)[number];
export const BASELINE_POLICY_NAMES = ['recentWindow', 'retrievalMemory', 'summaryMemory'] as const;
export type BaselinePolicyName = (typeof BASELINE_POLICY_NAMES)[number];
export const SELECTION_BASELINE_NAMES = ['similarityRetrieval', 'recencyWindow'] as const;
export type SelectionBaselineName = (typeof SELECTION_BASELINE_NAMES)[number];

export type DecisionField = {
  readonly id: string;
  readonly label: string;
  readonly valueA: string;
  readonly valueB: string;
  readonly actionA: string;
  readonly actionB: string;
  readonly observed: boolean;
};

export type PolicyReading = {
  readonly of: number;
  readonly bothCorrect: number;
  readonly oneCorrect: number;
  readonly neitherCorrect: number;
  readonly recoverable: number;
  readonly tokens: number;
};

export type PolicyRates = PolicyReading & {
  readonly pairedPct: number;
  readonly marginalPct: number;
  readonly recoverablePct: number;
  readonly marginalMinusPairedPp: number;
};

export type DecisionCriticalThresholds = {
  readonly minPairMarginalGapPp: number;
  readonly minDefaultMarginalPp: number;
  readonly minRecoverableNotUsedGapPp: number;
  readonly minLedgerOverBaselinePp: number;
  readonly maxFullHistoryPairedGapPp: number;
  readonly minHistoryTokenRatio: number;
  readonly maxLedgerTokenRatio: number;
  readonly minLongDistanceGainPp: number;
  readonly minFieldSelectionGain: number;
  readonly minEventRecoveryLiftPp: number;
  readonly maxEventUseLiftPp: number;
};

export type DecisionCriticalMemoryInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly paper: string;
    readonly reported: Record<string, unknown>;
  };
  readonly thresholds: DecisionCriticalThresholds;
  readonly fields: readonly DecisionField[];
  readonly selectionBaselines: Record<SelectionBaselineName, readonly string[]>;
  readonly measurement: {
    readonly policies: Record<PolicyName, PolicyReading>;
    readonly longDistance: {
      readonly of: number;
      readonly pairedCorrect: Record<MemoryPolicyName, number>;
    };
    readonly eventLogAblation: {
      readonly withoutEvents: { readonly of: number; readonly recoverable: number; readonly bothCorrect: number };
      readonly withEvents: { readonly of: number; readonly recoverable: number; readonly bothCorrect: number };
    };
  };
  readonly notes: readonly string[];
};

export type SelectionReading = {
  readonly critical: readonly string[];
  readonly kept: readonly string[];
  readonly dropped: readonly string[];
  readonly unresolved: readonly string[];
  readonly baselineRecall: Record<SelectionBaselineName, number>;
  readonly baselinePrecision: Record<SelectionBaselineName, number>;
  readonly ledgerRecall: number;
  readonly ledgerPrecision: number;
  readonly baselineKeepsNonCritical: boolean;
};

export type DecisionCriticalMemoryVerdict = {
  readonly pairedStricterThanMarginal: boolean;
  readonly defaultActionZeroPairedCredit: boolean;
  readonly recoverableNotEnoughForUse: boolean;
  readonly ledgerBeatsBestBaseline: boolean;
  readonly diminishingHistoryReturn: boolean;
  readonly ledgerCutsTokens: boolean;
  readonly ledgerHandlesLongDistance: boolean;
  readonly decisionCriticalSelectionBeatsBaseline: boolean;
  readonly ledgerDropsActionIrrelevantFields: boolean;
  readonly unresolvedFieldsTracked: boolean;
  readonly eventLogLiftsRecoveryNotUse: boolean;
  readonly replicationVerified: boolean;
};

export type DecisionCriticalMemoryRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reading: {
    readonly policies: Record<PolicyName, PolicyRates>;
    readonly selection: SelectionReading;
    readonly longDistance: {
      readonly of: number;
      readonly pairedPct: Record<MemoryPolicyName, number>;
      readonly ledgerGainPp: number;
      readonly baselineBestPct: number;
    };
    readonly eventLog: { readonly recoveryLiftPp: number; readonly useLiftPp: number };
    readonly efficiency: { readonly tokenRatio: number; readonly historyTokenRatio: number };
  };
  readonly verdict: DecisionCriticalMemoryVerdict;
  readonly reference: DecisionCriticalMemoryInput['reference'];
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

/** Earlier information is decision-critical when a changed value changes the required action. */
export function isDecisionCritical(field: DecisionField): boolean {
  return field.valueA !== field.valueB && field.actionA !== field.actionB;
}

/** Select ledger fields by counterfactual action value; unobserved fields stay unresolved. */
export function selectDecisionLedger(fields: readonly DecisionField[]): {
  kept: string[];
  dropped: string[];
  unresolved: string[];
} {
  const kept: string[] = [];
  const dropped: string[] = [];
  const unresolved: string[] = [];
  for (const field of fields) {
    if (!field.observed) unresolved.push(field.id);
    else if (isDecisionCritical(field)) kept.push(field.id);
    else dropped.push(field.id);
  }
  return { kept, dropped, unresolved };
}

export function pairedRate(reading: PolicyReading): number {
  return round4(reading.bothCorrect / reading.of);
}

export function marginalRate(reading: PolicyReading): number {
  return round4((2 * reading.bothCorrect + reading.oneCorrect) / (2 * reading.of));
}

export function recoverableRate(reading: PolicyReading): number {
  return round4(reading.recoverable / reading.of);
}

export function selectionRecall(selected: readonly string[], critical: readonly string[]): number {
  if (critical.length === 0) return 0;
  const set = new Set(selected);
  let hits = 0;
  for (const id of critical) if (set.has(id)) hits += 1;
  return round4(hits / critical.length);
}

export function selectionPrecision(selected: readonly string[], critical: readonly string[]): number {
  if (selected.length === 0) return 0;
  const set = new Set(critical);
  let hits = 0;
  for (const id of selected) if (set.has(id)) hits += 1;
  return round4(hits / selected.length);
}

const THRESHOLD_KEYS: readonly (keyof DecisionCriticalThresholds)[] = [
  'minPairMarginalGapPp',
  'minDefaultMarginalPp',
  'minRecoverableNotUsedGapPp',
  'minLedgerOverBaselinePp',
  'maxFullHistoryPairedGapPp',
  'minHistoryTokenRatio',
  'maxLedgerTokenRatio',
  'minLongDistanceGainPp',
  'minFieldSelectionGain',
  'minEventRecoveryLiftPp',
  'maxEventUseLiftPp',
];

const DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'];

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

function finiteNonNegative(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a finite non-negative number`);
  }
  return value;
}

function positiveInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive integer`);
  }
  return value;
}

function countIn(value: unknown, of: number, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > of) {
    throw new RangeError(`${label} must be an integer in [0, ${of}]`);
  }
  return value;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateInput(input: DecisionCriticalMemoryInput): void {
  if (!isObject(input) || input.schema !== DECISION_CRITICAL_MEMORY_GATE_SCHEMA) throw new RangeError('schema mismatch');
  nonEmpty(input.source?.path, 'source.path');
  if (typeof input.source.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(input.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  if (!isObject(input.reference) || !isObject(input.thresholds)) throw new RangeError('reference and thresholds are required');
  for (const key of THRESHOLD_KEYS) finiteNonNegative(input.thresholds[key], `thresholds.${key}`);

  if (!Array.isArray(input.fields) || input.fields.length === 0) throw new RangeError('fields must not be empty');
  const ids = new Set<string>();
  for (const field of input.fields) {
    if (!isObject(field)) throw new RangeError('field must be an object');
    const id = nonEmpty(field.id, 'field.id');
    if (ids.has(id)) throw new RangeError(`duplicate field id ${id}`);
    ids.add(id);
    nonEmpty(field.label, 'field.label');
    nonEmpty(field.valueA, 'field.valueA');
    nonEmpty(field.valueB, 'field.valueB');
    nonEmpty(field.actionA, 'field.actionA');
    nonEmpty(field.actionB, 'field.actionB');
    if (typeof field.observed !== 'boolean') throw new RangeError('field.observed must be a boolean');
  }

  if (!isObject(input.selectionBaselines)) throw new RangeError('selectionBaselines must be an object');
  for (const name of SELECTION_BASELINE_NAMES) {
    const selected = input.selectionBaselines[name];
    if (!Array.isArray(selected)) throw new RangeError(`selectionBaselines.${name} must be an array`);
    const seen = new Set<string>();
    for (const id of selected) {
      if (!ids.has(id)) throw new RangeError(`selectionBaselines.${name} names unknown field ${String(id)}`);
      if (seen.has(id)) throw new RangeError(`selectionBaselines.${name} repeats ${id}`);
      seen.add(id);
    }
  }

  if (!isObject(input.measurement) || !isObject(input.measurement.policies)) {
    throw new RangeError('measurement.policies must be an object');
  }
  const policies = input.measurement.policies as Record<string, unknown>;
  for (const name of POLICY_NAMES) {
    const reading = policies[name];
    if (!isObject(reading)) throw new RangeError(`missing policy ${name}`);
    const of = positiveInt(reading.of, `${name}.of`);
    const both = countIn(reading.bothCorrect, of, `${name}.bothCorrect`);
    const one = countIn(reading.oneCorrect, of, `${name}.oneCorrect`);
    const neither = countIn(reading.neitherCorrect, of, `${name}.neitherCorrect`);
    if (both + one + neither !== of) throw new RangeError(`${name} pair counts must sum to of`);
    countIn(reading.recoverable, of, `${name}.recoverable`);
    finiteNonNegative(reading.tokens, `${name}.tokens`);
  }
  const fullTokens = (policies['fullHistory'] as PolicyReading).tokens;
  const ledgerTokens = (policies['decisionLedger'] as PolicyReading).tokens;
  if (fullTokens <= 0) throw new RangeError('fullHistory.tokens must be positive');
  if (ledgerTokens <= 0) throw new RangeError('decisionLedger.tokens must be positive');

  const longDistance = input.measurement.longDistance;
  if (!isObject(longDistance)) throw new RangeError('measurement.longDistance must be an object');
  const longOf = positiveInt(longDistance.of, 'longDistance.of');
  if (!isObject(longDistance.pairedCorrect)) throw new RangeError('longDistance.pairedCorrect must be an object');
  const longCounts = longDistance.pairedCorrect as Record<string, unknown>;
  for (const name of MEMORY_POLICY_NAMES) {
    countIn(longCounts[name], longOf, `longDistance.${name}`);
  }

  const ablation = input.measurement.eventLogAblation;
  if (!isObject(ablation)) throw new RangeError('measurement.eventLogAblation must be an object');
  for (const name of ['withoutEvents', 'withEvents'] as const) {
    const cell = ablation[name];
    if (!isObject(cell)) throw new RangeError(`eventLogAblation.${name} must be an object`);
    const of = positiveInt(cell.of, `${name}.of`);
    countIn(cell.recoverable, of, `${name}.recoverable`);
    countIn(cell.bothCorrect, of, `${name}.bothCorrect`);
  }
}

function policyRates(reading: PolicyReading): PolicyRates {
  const pairedPct = round4(pairedRate(reading) * 100);
  const marginalPct = round4(marginalRate(reading) * 100);
  return {
    ...reading,
    pairedPct,
    marginalPct,
    recoverablePct: round4(recoverableRate(reading) * 100),
    marginalMinusPairedPp: round4(marginalPct - pairedPct),
  };
}

function pct(count: number, of: number): number {
  return round4((count / of) * 100);
}

export function buildDecisionCriticalMemoryGate(input: DecisionCriticalMemoryInput): DecisionCriticalMemoryRecord {
  validateInput(input);
  const blob = JSON.stringify(input).toLowerCase();
  if (DOMAIN_WORDS.some((word) => blob.includes(word))) {
    throw new MicrogliaError('MG_E_CONFIG', 'domain-specific schema leaked into generic decision-critical memory gate', {});
  }

  const t = input.thresholds;
  const byId = new Map(input.fields.map((f) => [f.id, f]));
  const rates = Object.fromEntries(
    POLICY_NAMES.map((name) => [name, policyRates(input.measurement.policies[name])]),
  ) as Record<PolicyName, PolicyRates>;

  // --- selection of decision-critical fields ------------------------------------------------
  const criticalIds = input.fields.filter((f) => f.observed && isDecisionCritical(f)).map((f) => f.id);
  const observedNonCriticalIds = input.fields.filter((f) => f.observed && !isDecisionCritical(f)).map((f) => f.id);
  const unobservedIds = input.fields.filter((f) => !f.observed).map((f) => f.id);
  const selection = selectDecisionLedger(input.fields);
  const baselineRecall = Object.fromEntries(
    SELECTION_BASELINE_NAMES.map((name) => [name, selectionRecall(input.selectionBaselines[name], criticalIds)]),
  ) as Record<SelectionBaselineName, number>;
  const baselinePrecision = Object.fromEntries(
    SELECTION_BASELINE_NAMES.map((name) => [name, selectionPrecision(input.selectionBaselines[name], criticalIds)]),
  ) as Record<SelectionBaselineName, number>;
  const ledgerRecall = selectionRecall(selection.kept, criticalIds);
  const ledgerPrecision = selectionPrecision(selection.kept, criticalIds);
  const baselineKeepsNonCritical = SELECTION_BASELINE_NAMES.some((name) =>
    input.selectionBaselines[name].some((id) => {
      const field = byId.get(id)!;
      return field.observed && !isDecisionCritical(field);
    }),
  );
  const selectionReading: SelectionReading = {
    critical: criticalIds,
    kept: selection.kept,
    dropped: selection.dropped,
    unresolved: selection.unresolved,
    baselineRecall,
    baselinePrecision,
    ledgerRecall,
    ledgerPrecision,
    baselineKeepsNonCritical,
  };

  // --- long-distance subset ---------------------------------------------------------------
  const longDistance = input.measurement.longDistance;
  const longPairedPct = Object.fromEntries(
    MEMORY_POLICY_NAMES.map((name) => [name, pct(longDistance.pairedCorrect[name], longDistance.of)]),
  ) as Record<MemoryPolicyName, number>;
  const longBaselineBest = Math.max(...BASELINE_POLICY_NAMES.map((name) => longPairedPct[name]));
  const longLedgerGainPp = round4(longPairedPct.decisionLedger - longBaselineBest);

  // --- event-log ablation -----------------------------------------------------------------
  const ablation = input.measurement.eventLogAblation;
  const recoveryLiftPp = round4(
    pct(ablation.withEvents.recoverable, ablation.withEvents.of) -
      pct(ablation.withoutEvents.recoverable, ablation.withoutEvents.of),
  );
  const useLiftPp = round4(
    pct(ablation.withEvents.bothCorrect, ablation.withEvents.of) -
      pct(ablation.withoutEvents.bothCorrect, ablation.withoutEvents.of),
  );

  // --- efficiency -------------------------------------------------------------------------
  const tokenRatio = round4(rates.decisionLedger.tokens / rates.fullHistory.tokens);
  const historyTokenRatio = round4(rates.fullHistory.tokens / rates.decisionLedger.tokens);

  // --- verdicts ---------------------------------------------------------------------------
  const minPairGap = Math.min(...MEMORY_POLICY_NAMES.map((name) => rates[name].marginalMinusPairedPp));
  const minPairGapMet = minPairGap >= t.minPairMarginalGapPp;
  const defaultActionZeroPairedCredit =
    rates.defaultAction.pairedPct === 0 && rates.defaultAction.marginalPct >= t.minDefaultMarginalPp;
  const recoverableNotEnoughForUse =
    round4(rates.decisionLedger.recoverablePct - rates.decisionLedger.pairedPct) >= t.minRecoverableNotUsedGapPp;
  const baselineBestPct = Math.max(...BASELINE_POLICY_NAMES.map((name) => rates[name].pairedPct));
  const ledgerGainPp = round4(rates.decisionLedger.pairedPct - baselineBestPct);
  const ledgerBeatsBestBaseline = ledgerGainPp >= t.minLedgerOverBaselinePp;
  const historyPairedGapPp = round4(rates.fullHistory.pairedPct - rates.decisionLedger.pairedPct);
  const diminishingHistoryReturn =
    historyPairedGapPp <= t.maxFullHistoryPairedGapPp && historyTokenRatio >= t.minHistoryTokenRatio;
  const ledgerCutsTokens = tokenRatio <= t.maxLedgerTokenRatio;
  const ledgerHandlesLongDistance = longLedgerGainPp >= t.minLongDistanceGainPp;
  const baselineRecallBest = Math.max(...SELECTION_BASELINE_NAMES.map((name) => baselineRecall[name]));
  const decisionCriticalSelectionBeatsBaseline =
    round4(ledgerRecall - baselineRecallBest) >= t.minFieldSelectionGain;
  const keptSet = new Set(selection.kept);
  const droppedSet = new Set(selection.dropped);
  const ledgerDropsActionIrrelevantFields =
    selection.kept.every((id) => isDecisionCritical(byId.get(id)!)) &&
    criticalIds.every((id) => keptSet.has(id)) &&
    observedNonCriticalIds.every((id) => droppedSet.has(id)) &&
    baselineKeepsNonCritical;
  const unresolvedSorted = [...selection.unresolved].sort();
  const unobservedSorted = [...unobservedIds].sort();
  const unresolvedFieldsTracked =
    unresolvedSorted.length > 0 &&
    unresolvedSorted.length === unobservedSorted.length &&
    unresolvedSorted.every((id, index) => id === unobservedSorted[index]) &&
    selection.unresolved.every((id) => !keptSet.has(id) && !droppedSet.has(id));
  const eventLogLiftsRecoveryNotUse =
    recoveryLiftPp >= t.minEventRecoveryLiftPp && useLiftPp >= 0 && useLiftPp <= t.maxEventUseLiftPp;

  const verdict: DecisionCriticalMemoryVerdict = {
    pairedStricterThanMarginal: minPairGapMet,
    defaultActionZeroPairedCredit,
    recoverableNotEnoughForUse,
    ledgerBeatsBestBaseline,
    diminishingHistoryReturn,
    ledgerCutsTokens,
    ledgerHandlesLongDistance,
    decisionCriticalSelectionBeatsBaseline,
    ledgerDropsActionIrrelevantFields,
    unresolvedFieldsTracked,
    eventLogLiftsRecoveryNotUse,
    replicationVerified:
      minPairGapMet &&
      defaultActionZeroPairedCredit &&
      recoverableNotEnoughForUse &&
      ledgerBeatsBestBaseline &&
      diminishingHistoryReturn &&
      ledgerCutsTokens &&
      ledgerHandlesLongDistance &&
      decisionCriticalSelectionBeatsBaseline &&
      ledgerDropsActionIrrelevantFields &&
      unresolvedFieldsTracked &&
      eventLogLiftsRecoveryNotUse,
  };

  return {
    schema: DECISION_CRITICAL_MEMORY_GATE_SCHEMA,
    metric: input.metric ?? DECISION_CRITICAL_MEMORY_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    reading: {
      policies: rates,
      selection: selectionReading,
      longDistance: {
        of: longDistance.of,
        pairedPct: longPairedPct,
        ledgerGainPp: longLedgerGainPp,
        baselineBestPct: longBaselineBest,
      },
      eventLog: { recoveryLiftPp, useLiftPp },
      efficiency: { tokenRatio, historyTokenRatio },
    },
    verdict,
    reference: input.reference,
    dimensions: [
      {
        name: 'DC-Bench decision-criticality and paired-accuracy arithmetic over a domain-neutral demonstration set',
        status: 'comparable',
        reason: 'Counterfactual action flips, paired versus marginal rates, ledger selection and token ratios are computed by pure arithmetic on the fixture; no LLM call is made.',
      },
      {
        name: 'published 2612.01503 L1/L2/token figures',
        status: 'not-comparable',
        reason: 'Paper numbers are reference only and never decide a local verdict.',
      },
      {
        name: 'real R323 paid run',
        status: 'comparable',
        reason: 'The source sha256 pins the committed real paid artefact; the gate itself is a zero-call protocol replay, not a new paid dispatch.',
      },
      {
        name: 'a measured decision-critical gate on microglia own workload',
        status: 'not-comparable',
        reason: 'The demonstration set is domain-neutral; an on-policy paid paired-accuracy run is a later lane-adapter step.',
      },
    ],
    notes: [
      'Decision-critical information is earlier information whose changed value changes the correct next action while task and current observation stay fixed.',
      'Paired accuracy requires both trajectories of a pair to be correct; a default action can be marginally right and still earn zero paired credit.',
      'Recoverability (L1) is not decision use (L2): recovered fields still have to change the next action.',
      'The ledger keeps fields whose counterfactual value changes the action and leaves unobserved critical fields explicitly unresolved.',
      'Published DC-Bench figures live only in reference; the demonstration policy table is domain-neutral.',
    ],
    limitations: [
      'The demonstration set is DOMAIN-NEUTRAL and its measurements are committed, not a paid on-policy agent run.',
      'Published paper figures are reference only and never enter a verdict.',
      'No LLM, embedding or network call is made; this is pure arithmetic over committed data.',
      'A production gate still needs on-policy paired-accuracy validation on the real cortex memory layer.',
    ],
  };
}

export function checkDecisionCriticalMemoryGate(record: DecisionCriticalMemoryRecord, input: DecisionCriticalMemoryInput): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildDecisionCriticalMemoryGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('decision-critical-memory: the record does not recompute from its inputs');
  }
}

export function decisionCriticalMemoryGateLines(record: DecisionCriticalMemoryRecord): string[] {
  const v = record.verdict;
  const r = record.reading;
  const status = (b: boolean): string => (b ? 'true' : 'false');
  return [
    `metric: ${record.metric}`,
    `full history paired: ${r.policies.fullHistory.pairedPct}pp`,
    `decision ledger paired: ${r.policies.decisionLedger.pairedPct}pp`,
    `decision ledger marginal: ${r.policies.decisionLedger.marginalPct}pp`,
    `default action marginal: ${r.policies.defaultAction.marginalPct}pp paired: ${r.policies.defaultAction.pairedPct}pp`,
    `ledger recoverable: ${r.policies.decisionLedger.recoverablePct}pp use gap: ${round4(r.policies.decisionLedger.recoverablePct - r.policies.decisionLedger.pairedPct)}pp`,
    `best baseline paired: ${Math.max(r.policies.recentWindow.pairedPct, r.policies.retrievalMemory.pairedPct, r.policies.summaryMemory.pairedPct)}pp ledger gain: ${round4(r.policies.decisionLedger.pairedPct - Math.max(r.policies.recentWindow.pairedPct, r.policies.retrievalMemory.pairedPct, r.policies.summaryMemory.pairedPct))}pp`,
    `token ratio ledger/full: ${r.efficiency.tokenRatio}`,
    `history token ratio: ${r.efficiency.historyTokenRatio}`,
    `long-distance ledger: ${r.longDistance.pairedPct.decisionLedger}pp baseline best: ${r.longDistance.baselineBestPct}pp`,
    `ledger field recall: ${r.selection.ledgerRecall} baseline best recall: ${Math.max(r.selection.baselineRecall.similarityRetrieval, r.selection.baselineRecall.recencyWindow)}`,
    `ledger precision: ${r.selection.ledgerPrecision} baseline keeps non-critical: ${status(r.selection.baselineKeepsNonCritical)}`,
    `unresolved fields: ${r.selection.unresolved.join(',')}`,
    `event recovery lift: ${r.eventLog.recoveryLiftPp}pp use lift: ${r.eventLog.useLiftPp}pp`,
    `paired stricter than marginal: ${status(v.pairedStricterThanMarginal)}`,
    `default action zero paired credit: ${status(v.defaultActionZeroPairedCredit)}`,
    `recoverable not enough for use: ${status(v.recoverableNotEnoughForUse)}`,
    `ledger beats best baseline: ${status(v.ledgerBeatsBestBaseline)}`,
    `diminishing history return: ${status(v.diminishingHistoryReturn)}`,
    `ledger cuts tokens: ${status(v.ledgerCutsTokens)}`,
    `ledger handles long distance: ${status(v.ledgerHandlesLongDistance)}`,
    `decision-critical selection beats baseline: ${status(v.decisionCriticalSelectionBeatsBaseline)}`,
    `ledger drops action-irrelevant fields: ${status(v.ledgerDropsActionIrrelevantFields)}`,
    `unresolved fields tracked: ${status(v.unresolvedFieldsTracked)}`,
    `event log lifts recovery not use: ${status(v.eventLogLiftsRecoveryNotUse)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}
