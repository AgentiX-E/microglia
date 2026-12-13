/**
 * Evidence-provenance gate (R274).
 *
 * Two first-hand findings about memory-induced degradation motivate this gate:
 *
 *  - WikiTrace, arXiv 2611.14320 (Lee, Choi, Baek, Hwang - KAIST AI): a lesson is inferred from a
 *    trajectory but served without the trajectory, so the agent cannot check it. In degradation
 *    cases 52% recover a lesson that was followed yet wrong; descending through the links to a
 *    diagnosis summary and the raw trajectory cuts degradation 6.5% -> 4.5% (+3.2pp overall). The
 *    agent descends when an insight lacks detail, conflicts with another, or came from a failed task.
 *  - Tether, arXiv 2610.25123 (Wang et al.): a verdict rests on premises. When an upstream version
 *    is revoked the dependents must be withdrawn at read time even if they never share a retrieval
 *    window with the advisory (non-locality of invalidation). Atomic fact memory publishes 62% of
 *    upstream-failing objects; Tether 0.3% with 37% fewer checks.
 *
 * The gate reads the set about to be injected and, for each lesson, asks two questions the earlier
 * gates never asked: (1) if this lesson needs to be trusted to act, does its evidence chain still
 * support it, or does the raw trajectory contradict it? (2) is any version this verdict derives
 * from still the version written? A contradicted or revoked lesson is withdrawn; a descended lesson
 * whose evidence cannot be resolved fails closed for the whole set; a verified lesson is retained.
 *
 * ## Domain independence
 *
 * The gate reads, per lesson, an outcome, a detail flag, conflict ids, an evidence chain in a closed
 * tri-state vocabulary and a set of dependency versions. The text is echoed for traceability but
 * never consulted by any decision. It knows no task vocabulary, provider or benchmark.
 *
 * ## Strictness and discipline
 *
 * Every guard refuses rather than defaults. All quantities are integers, so the TS product, the
 * independent Python reader and a published-data replay agree field by field. Three ablations -
 * disabling descent, disabling tether revocation and the lesson-only baseline - each rerun the
 * decision and report whether the verdict flips, so every gate decision's net contribution is
 * measurable. Published rates are registered as constants for reader binding only and are never
 * imported as a microglia score. Zero cost: no model, no clock, no network.
 */
import { MicrogliaError } from '../protocol/index.js';

/** The three WikiTrace conditions that force a descent from an insight to its evidence chain. */
export const EV_DESCENT_TRIGGERS = ['missing-detail', 'conflict', 'from-failure'] as const;
export type EvDescentTrigger = (typeof EV_DESCENT_TRIGGERS)[number];

/** Evidence states in the closed tri-state vocabulary. */
export const EV_EVIDENCE_STATES = ['supports', 'contradicts', 'unresolved'] as const;
export type EvEvidenceState = (typeof EV_EVIDENCE_STATES)[number];

/** Origin outcome of the trajectory a lesson was distilled from. */
export const EV_ORIGIN_OUTCOMES = ['success', 'failure'] as const;
export type EvOriginOutcome = (typeof EV_ORIGIN_OUTCOMES)[number];

/** Set verdicts; `withdraw` and `unresolved` withhold the flagged ids. */
export const EV_VERDICTS = ['admit', 'withdraw', 'unresolved'] as const;
export type EvVerdict = (typeof EV_VERDICTS)[number];

/** Reasons, in increasing strictness. */
export const EV_REASONS = ['no-candidates', 'clean', 'contradiction', 'dependency-revoked', 'unresolved'] as const;
export type EvReason = (typeof EV_REASONS)[number];

/** The decisions an ablation may remove. */
export const EV_ABLATABLE = ['no-descent', 'no-tether', 'trust-text'] as const;
export type EvAblatable = (typeof EV_ABLATABLE)[number];

/**
 * Published findings of the two papers, in thousandths; registered for reader binding, not scored.
 */
export const EV_PUBLISHED_MILLI: Readonly<Record<string, number>> = {
  wikitraceDegradationBefore: 65,
  wikitraceDegradationAfter: 45,
  wikitraceRecoveredLesson: 52,
  wikitraceOverallGain: 32,
  tetherAtomicUnsafe: 620,
  tetherMem0Unsafe: 420,
  tetherAmemGraphitiUnsafe: 90,
  tetherWithdrawnUnsafe: 3,
  tetherSavings: 370,
  tetherCrossSessionLow: 94,
  tetherCrossSessionHigh: 221,
};

/** The evidence chain a descended lesson is checked against. */
export type EvEvidence = {
  readonly diagnosis: EvEvidenceState;
  readonly trajectory: EvEvidenceState;
};

/** A version a verdict derives from (Tether derivation recorded at write time). */
export type EvDependency = {
  readonly key: string;
  readonly expectedVersion: number;
  readonly currentVersion: number;
};

/** One lesson about to be injected. */
export type EvItem = {
  readonly id: string;
  /** Echoed for traceability; never consulted by any decision. */
  readonly text: string;
  readonly originOutcome: EvOriginOutcome;
  /** Whether the lesson carries enough detail to act without consulting its evidence. */
  readonly detailComplete: boolean;
  /** Ids of other lessons this one conflicts with. */
  readonly conflictIds: readonly string[];
  readonly evidence: EvEvidence;
  readonly dependencies: readonly EvDependency[];
};

export type EvAblation = {
  readonly id: string;
  readonly remove: EvAblatable;
};

export type EvidenceProvenanceInput = {
  readonly id: string;
  readonly items: readonly EvItem[];
  readonly ablations?: readonly EvAblation[];
};

export type EvAblationReading = {
  readonly id: string;
  readonly remove: EvAblatable;
  readonly beforeVerdict: EvVerdict;
  readonly afterVerdict: EvVerdict;
  readonly changed: boolean;
};

export type EvidenceProvenance = {
  readonly id: string;
  readonly verdict: EvVerdict;
  readonly reason: EvReason;
  /** Ids that descended into their evidence chain (any trigger fired). */
  readonly descentIds: readonly string[];
  /** Descended lessons whose evidence chain supported them. */
  readonly verifiedIds: readonly string[];
  /** Descended lessons whose evidence chain contradicted them. */
  readonly contradictionIds: readonly string[];
  /** Descended lessons whose evidence chain could not be resolved (fail-closed). */
  readonly unresolvedIds: readonly string[];
  /** Lessons whose derivation versions were revoked at read time. */
  readonly revokedIds: readonly string[];
  /** Ids actually withheld from the set (revoked union contradiction, input order). */
  readonly withdrawnIds: readonly string[];
  /** The whitelist that reaches the prompt: every id minus the withheld set, or empty on unresolved. */
  readonly admittedIds: readonly string[];
  /** Ids the runtime should filter out. */
  readonly flaggedIds: readonly string[];
  readonly candidateCount: number;
  readonly descentCount: number;
  readonly verifiedCount: number;
  readonly contradictionCount: number;
  readonly revokedCount: number;
  readonly withdrawnCount: number;
  /** Echo of the supported trigger vocabulary, for reader binding. */
  readonly descentTriggers: readonly EvDescentTrigger[];
  /** Echo of published findings, for reader binding; never scored. */
  readonly publishedMilli: Readonly<Record<string, number>>;
  readonly ablations: readonly EvAblationReading[];
};

const EVIDENCE_SET: ReadonlySet<string> = new Set<string>(EV_EVIDENCE_STATES);
const ORIGIN_SET: ReadonlySet<string> = new Set<string>(EV_ORIGIN_OUTCOMES);
const ABLATION_SET: ReadonlySet<string> = new Set<string>(EV_ABLATABLE);

const isNonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isVersion = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

function fail(input: EvidenceProvenanceInput, message: string, extra: Record<string, unknown>): never {
  throw new MicrogliaError('MG_E_CONFIG', `evidence provenance '${input.id}': ${message}`, extra);
}

function checkEvidence(value: unknown, input: EvidenceProvenanceInput, index: number): asserts value is EvEvidence {
  if (!isObject(value)) fail(input, `items[${index}].evidence must be an object`, { index });
  if (typeof value.diagnosis !== 'string' || !EVIDENCE_SET.has(value.diagnosis)) {
    fail(input, `items[${index}].evidence.diagnosis must be an evidence state`, { index });
  }
  if (typeof value.trajectory !== 'string' || !EVIDENCE_SET.has(value.trajectory)) {
    fail(input, `items[${index}].evidence.trajectory must be an evidence state`, { index });
  }
}

function checkDependency(value: unknown, input: EvidenceProvenanceInput, index: number, seen: Set<string>): void {
  if (!isObject(value)) fail(input, `items[${index}].dependencies entry must be an object`, { index });
  if (!isNonBlank(value.key)) fail(input, `items[${index}].dependencies key must be non-blank`, { index });
  if (seen.has(value.key as string)) {
    fail(input, `items[${index}].dependencies has a duplicate key`, { index, key: value.key });
  }
  seen.add(value.key as string);
  if (!isVersion(value.expectedVersion)) {
    fail(input, `items[${index}].dependencies expectedVersion must be a non-negative integer`, { index });
  }
  if (!isVersion(value.currentVersion)) {
    fail(input, `items[${index}].dependencies currentVersion must be a non-negative integer`, { index });
  }
}

function checkItem(value: unknown, input: EvidenceProvenanceInput, index: number): asserts value is EvItem {
  if (!isObject(value)) fail(input, `items[${index}] must be an object`, { index });
  if (!isNonBlank(value.id)) fail(input, `items[${index}].id must be non-blank`, { index });
  if (typeof value.text !== 'string') fail(input, `items[${index}].text must be a string`, { index });
  if (typeof value.originOutcome !== 'string' || !ORIGIN_SET.has(value.originOutcome)) {
    fail(input, `items[${index}].originOutcome must be an origin outcome`, { index });
  }
  if (typeof value.detailComplete !== 'boolean') {
    fail(input, `items[${index}].detailComplete must be boolean`, { index });
  }
  if (!Array.isArray(value.conflictIds)) {
    fail(input, `items[${index}].conflictIds must be an array`, { index });
  }
  for (const conflictId of value.conflictIds) {
    if (!isNonBlank(conflictId)) fail(input, `items[${index}].conflictIds must be non-blank`, { index });
  }
  checkEvidence(value.evidence, input, index);
  if (!Array.isArray(value.dependencies)) {
    fail(input, `items[${index}].dependencies must be an array`, { index });
  }
  const depKeys = new Set<string>();
  for (const dependency of value.dependencies) {
    checkDependency(dependency, input, index, depKeys);
  }
}

type Mode = { readonly descent: boolean; readonly tether: boolean };

type Evaluation = {
  readonly verdict: EvVerdict;
  readonly reason: EvReason;
  readonly descentIds: string[];
  readonly verifiedIds: string[];
  readonly contradictionIds: string[];
  readonly unresolvedIds: string[];
  readonly revokedIds: string[];
  readonly withdrawnIds: string[];
  readonly admittedIds: string[];
  readonly flaggedIds: string[];
};

/** True when this lesson must descend into its evidence chain before being trusted. */
function needsDescent(item: EvItem): boolean {
  return !item.detailComplete || item.conflictIds.length > 0 || item.originOutcome === 'failure';
}

/** True when any version this verdict derives from has changed since write time. */
function isRevoked(item: EvItem): boolean {
  return item.dependencies.some((dep) => dep.expectedVersion !== dep.currentVersion);
}

/** Apply the two checks under a mode and derive the whole set verdict. */
function evaluate(items: readonly EvItem[], mode: Mode): Evaluation {
  const descentIds: string[] = [];
  const verifiedIds: string[] = [];
  const contradictionIds: string[] = [];
  const unresolvedIds: string[] = [];
  const revokedIds: string[] = [];
  const withdrawnIds: string[] = [];

  for (const item of items) {
    const descend = mode.descent && needsDescent(item);
    if (descend) descentIds.push(item.id);

    if (descend) {
      const states: EvEvidenceState[] = [item.evidence.diagnosis, item.evidence.trajectory];
      if (states.includes('contradicts')) {
        contradictionIds.push(item.id);
      } else if (states.includes('unresolved')) {
        unresolvedIds.push(item.id);
      } else {
        verifiedIds.push(item.id);
      }
    }

    if (mode.tether && isRevoked(item)) revokedIds.push(item.id);

    if (revokedIds.includes(item.id) || contradictionIds.includes(item.id)) {
      withdrawnIds.push(item.id);
    }
  }

  const withdrawnSet = new Set(withdrawnIds);
  let verdict: EvVerdict;
  let reason: EvReason;
  let admittedIds: string[];
  let flaggedIds: string[];
  if (unresolvedIds.length > 0) {
    // Fail closed: a lesson we had to trust, whose evidence we cannot resolve, makes the whole set
    // untrustworthy. Nothing is served when one required verification came back unresolved.
    verdict = 'unresolved';
    reason = 'unresolved';
    admittedIds = [];
    flaggedIds = items.map((item) => item.id);
  } else if (withdrawnIds.length > 0) {
    verdict = 'withdraw';
    reason = mode.tether && revokedIds.length > 0 ? 'dependency-revoked' : 'contradiction';
    admittedIds = items.map((item) => item.id).filter((id) => !withdrawnSet.has(id));
    flaggedIds = withdrawnIds;
  } else {
    verdict = 'admit';
    reason = items.length === 0 ? 'no-candidates' : 'clean';
    admittedIds = items.map((item) => item.id);
    flaggedIds = [];
  }

  return {
    verdict,
    reason,
    descentIds,
    verifiedIds,
    contradictionIds,
    unresolvedIds,
    revokedIds,
    withdrawnIds,
    admittedIds,
    flaggedIds,
  };
}

const MAIN_MODE: Mode = { descent: true, tether: true };

function modeOf(remove: EvAblatable): Mode {
  switch (remove) {
    case 'no-descent':
      return { descent: false, tether: true };
    case 'no-tether':
      return { descent: true, tether: false };
    case 'trust-text':
      // The lesson-only baseline: neither descent nor tether is consulted.
      return { descent: false, tether: false };
  }
}

/**
 * Read the lessons about to be injected and withdraw any whose evidence chain contradicts them or
 * whose derivation versions were revoked; fail closed when a required evidence check is unresolved.
 */
export function evidenceProvenance(input: EvidenceProvenanceInput): EvidenceProvenance {
  if (!isNonBlank(input.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'evidence provenance id must be a non-blank string', { id: input.id });
  }
  if (!Array.isArray(input.items)) fail(input, 'items must be an array', {});
  input.items.forEach((item, index) => checkItem(item, input, index));

  const itemIds = new Set<string>();
  for (const item of input.items) {
    if (itemIds.has(item.id)) fail(input, `duplicate item id '${item.id}'`, { id: item.id });
    itemIds.add(item.id);
  }
  if (input.ablations !== undefined && !Array.isArray(input.ablations)) {
    fail(input, 'ablations must be an array', {});
  }
  const ablationIds = new Set<string>();
  for (const ablation of input.ablations ?? []) {
    if (!isObject(ablation)) fail(input, 'every ablation must be an object', {});
    if (!isNonBlank(ablation.id)) fail(input, 'ablation id must be non-blank', {});
    if (ablationIds.has(ablation.id)) fail(input, `duplicate ablation id '${ablation.id}'`, { id: ablation.id });
    ablationIds.add(ablation.id);
    if (typeof ablation.remove !== 'string' || !ABLATION_SET.has(ablation.remove)) {
      fail(input, `ablation '${ablation.id}' names a target that cannot be removed`, {
        id: ablation.id,
        remove: ablation.remove,
      });
    }
  }

  const main = evaluate(input.items, MAIN_MODE);
  const ablationReadings: EvAblationReading[] = (input.ablations ?? []).map((ablation) => {
    const after = evaluate(input.items, modeOf(ablation.remove));
    return {
      id: ablation.id,
      remove: ablation.remove,
      beforeVerdict: main.verdict,
      afterVerdict: after.verdict,
      changed: after.verdict !== main.verdict,
    };
  });

  return {
    id: input.id,
    verdict: main.verdict,
    reason: main.reason,
    descentIds: main.descentIds,
    verifiedIds: main.verifiedIds,
    contradictionIds: main.contradictionIds,
    unresolvedIds: main.unresolvedIds,
    revokedIds: main.revokedIds,
    withdrawnIds: main.withdrawnIds,
    admittedIds: main.admittedIds,
    flaggedIds: main.flaggedIds,
    candidateCount: input.items.length,
    descentCount: main.descentIds.length,
    verifiedCount: main.verifiedIds.length,
    contradictionCount: main.contradictionIds.length,
    revokedCount: main.revokedIds.length,
    withdrawnCount: main.withdrawnIds.length,
    descentTriggers: EV_DESCENT_TRIGGERS,
    publishedMilli: EV_PUBLISHED_MILLI,
    ablations: ablationReadings,
  };
}
