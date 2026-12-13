/**
 * Consolidation fidelity (R283) — the write-time gate against an abstraction drifting from its source episodes.
 *
 * ## The negative effect this closes
 *
 * "Useful Memories Become Faulty When Continuously Updated by LLMs" (arXiv 2605.12978, 2026-05-13) reports that
 * consolidating ground-truth solutions over ten rounds makes GPT-5.4 fail **54%** of ARC-AGI problems it had
 * previously solved without memory; memory utility first rises then degrades below the no-memory baseline, and an
 * episodic-only control that retains the raw trajectories stays competitive with the consolidators. The regression
 * is traced to the *consolidation step*, not the experience: the same trajectories yield qualitatively different
 * memories under different update schedules. MERIT (arXiv 2609.05441) adds the cost side: across 23,440 scored
 * episodes ($42.57) a correctly retrieved value is acted on only 55% of the time, and swapping the extraction
 * implementation shifts task success by up to 60 points. Together they say what write-time screening misses: an
 * abstraction can be built from a useful episode and still be unfaithful to it — it asserts things the episode
 * never supported, or drops the applicability condition the episode carried, so the rule over-generalises.
 *
 * R247's `abstractionLifecycle` asks *whether* an abstraction has earned persistence (from observed net flips);
 * R281's `revisionIntegrity` asks whether a revision covered every derived site. Neither asks *whether the
 * abstraction still says what its source episodes said*. That is the structural blank this gate closes.
 *
 * ## The registered ladder (strictest by severity, not check order)
 *
 * All assertions and preconditions are canonical string keys (ids), never prose, so the product and the independent
 * Python reader compare strings and integers — no model, no embedding, no float. For one abstraction:
 * 1. `claim-drift`       — an assertion in the abstraction is unsupported by *every* source episode → reject
 *                           (the rule asserts something no episode licensed).
 * 2. `precondition-lost` — an applicability condition carried by a source episode is absent from the abstraction
 *                           → reweight (the rule is kept but narrowed by the host).
 * 3. `faithful`          — every assertion is supported and every precondition is carried → admit.
 * 4. `no-claim`          — the abstraction asserts nothing → admit (vacuous; nothing to drift).
 *
 * Two falsifiable boundaries are pinned. A single source supporting an assertion is enough (this is fidelity to
 * experience, not corroboration count — that is a different gate), and an assertion that appears in *any* source is
 * supported (drift is a union test, not a per-source test). Ablations re-run the ladder with one signal neutralised
 * and report whether the verdict flipped — the marginal contribution of that signal.
 *
 * ## Discipline
 *
 * Pure and deterministic; no clock, network, model or host-domain coupling; zero cost. Every guard refuses rather
 * than defaults: malformed claims, episodes or ablation ids must never silently become a faithful reading.
 * Published rates are registered as constants for reader binding only and are never imported as a microglia score.
 */
import { MicrogliaError } from '../protocol/index.js';

/** Host-agnostic verdicts, in increasing strictness. */
export const CONSOLIDATION_VERDICTS = ['admit', 'reweight', 'reject'] as const;
export type ConsolidationVerdict = (typeof CONSOLIDATION_VERDICTS)[number];

/** Reasons, one per ladder rung. */
export const CONSOLIDATION_REASONS = [
  'no-claim', 'faithful', 'precondition-lost', 'claim-drift',
] as const;
export type ConsolidationReason = (typeof CONSOLIDATION_REASONS)[number];

/** Signals a caller may ablate. */
export const CONSOLIDATION_ABLATABLE = ['claim-drift', 'precondition'] as const;
export type ConsolidationAblatable = (typeof CONSOLIDATION_ABLATABLE)[number];

/** Published findings in thousandths (arXiv 2605.12978 / 2609.05441); reader-binding constants, not a score. */
export const CONSOLIDATION_RATES_MILLI: Readonly<Record<string, number>> = {
  consolidatedFailure: 540,       // GPT-5.4 fails 54% of previously solved ARC-AGI after 10 consolidation rounds
  episodicRetention: 2000,        // raw-trajectory control is ~2x the forced-consolidation accuracy
  correctValueAdoption: 550,      // agents act on a correctly retrieved value only 55% of the time
  extractionSpread: 600,          // swapping the extraction implementation shifts success by up to 60 points
};

const REASON_SEVERITY: Readonly<Record<ConsolidationReason, number>> = {
  'no-claim': 0,
  'faithful': 1,
  'precondition-lost': 2,
  'claim-drift': 3,
};

const VERDICT_OF: Readonly<Record<ConsolidationReason, ConsolidationVerdict>> = {
  'no-claim': 'admit',
  'faithful': 'admit',
  'precondition-lost': 'reweight',
  'claim-drift': 'reject',
};

/** The abstraction produced by consolidation: canonical keys of what it asserts and where it came from. */
export type ConsolidationClaim = {
  readonly assertions: readonly string[];
};

/** One source episode the abstraction was derived from. */
export type ConsolidationSource = {
  readonly id: string;
  /** Canonical keys of the assertions the episode actually licensed. */
  readonly assertions: readonly string[];
  /** Canonical keys of the applicability conditions the episode carried. */
  readonly preconditions: readonly string[];
};

export type ConsolidationAblation = {
  readonly id: string;
  readonly removedSignal: ConsolidationAblatable;
};

export type ConsolidationFidelityInput = {
  readonly id: string;
  readonly claim: ConsolidationClaim;
  readonly sources: readonly ConsolidationSource[];
  /** Inert: downstream QA correctness. Recorded and echoed, never consulted by the decision. */
  readonly downstreamQACorrect?: boolean;
  readonly ablations?: readonly ConsolidationAblation[];
};

export type ConsolidationAblationReading = {
  readonly id: string;
  readonly removedSignal: ConsolidationAblatable;
  readonly beforeVerdict: ConsolidationVerdict;
  readonly afterVerdict: ConsolidationVerdict;
  readonly changed: boolean;
};

export type ConsolidationFidelity = {
  readonly id: string;
  readonly verdict: ConsolidationVerdict;
  readonly reason: ConsolidationReason;
  readonly assertionCount: number;
  /** Assertions licensed by at least one source episode. */
  readonly supportedCount: number;
  /** Assertions licensed by no source episode (drift). */
  readonly unsupportedCount: number;
  /** Distinct preconditions carried by the source episodes. */
  readonly preconditionCount: number;
  /** Source preconditions absent from the abstraction. */
  readonly lostPreconditionCount: number;
  /** Fidelity in thousandths: round(1000 * supported / assertionCount); vacuously 1000 when empty. */
  readonly fidelityMilli: number;
  /** Inert echo. */
  readonly downstreamQACorrect: boolean;
  readonly ratesMilli: Readonly<Record<string, number>>;
  readonly ablations: readonly ConsolidationAblationReading[];
};

const isNonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const ablatableSet: ReadonlySet<string> = new Set<string>(CONSOLIDATION_ABLATABLE);

function checkKeys(value: unknown, field: string, id: string): void {
  if (!Array.isArray(value)) {
    throw new MicrogliaError('MG_E_CONFIG', `consolidation fidelity: ${field} must be an array`, { field, id });
  }
  const seen = new Set<string>();
  for (const key of value) {
    if (!isNonBlank(key)) {
      throw new MicrogliaError('MG_E_CONFIG', `consolidation fidelity: ${field} has a blank key`, { field, id });
    }
    if (seen.has(key)) {
      throw new MicrogliaError('MG_E_CONFIG', `consolidation fidelity: ${field} has a duplicate key`, { field, id });
    }
    seen.add(key);
  }
}

function checkSource(value: unknown, seen: Set<string>): void {
  if (!isObject(value) || !isNonBlank(value.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'consolidation fidelity: malformed source episode', { field: 'sources' });
  }
  if (seen.has(value.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'consolidation fidelity: duplicate source id', { field: 'sources' });
  }
  seen.add(value.id);
  checkKeys(value.assertions, 'assertions', value.id);
  checkKeys(value.preconditions, 'preconditions', value.id);
}

function checkInput(input: ConsolidationFidelityInput): void {
  if (!isNonBlank(input.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'consolidation fidelity: blank id', { field: 'id' });
  }
  if (!isObject(input.claim)) {
    throw new MicrogliaError('MG_E_CONFIG', 'consolidation fidelity: claim must be an object', { field: 'claim' });
  }
  checkKeys(input.claim.assertions, 'assertions', input.id);
  if (!Array.isArray(input.sources)) {
    throw new MicrogliaError('MG_E_CONFIG', 'consolidation fidelity: sources must be an array', { field: 'sources' });
  }
  const seen = new Set<string>();
  for (const source of input.sources) checkSource(source, seen);
  if (input.downstreamQACorrect !== undefined && typeof input.downstreamQACorrect !== 'boolean') {
    throw new MicrogliaError('MG_E_CONFIG', 'consolidation fidelity: downstreamQACorrect must be boolean', {
      field: 'downstreamQACorrect',
    });
  }
}

function checkAblations(ablations: readonly ConsolidationAblation[] | undefined): void {
  if (ablations === undefined) return;
  if (!Array.isArray(ablations)) {
    throw new MicrogliaError('MG_E_CONFIG', 'consolidation fidelity: ablations must be an array', { field: 'ablations' });
  }
  const seen = new Set<string>();
  for (const ablation of ablations) {
    if (!isObject(ablation) || !isNonBlank(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'consolidation fidelity: malformed ablation', { field: 'ablations' });
    }
    if (typeof ablation.removedSignal !== 'string' || !ablatableSet.has(ablation.removedSignal)) {
      throw new MicrogliaError('MG_E_CONFIG', 'consolidation fidelity: unknown removed signal', { field: 'ablations' });
    }
    if (seen.has(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'consolidation fidelity: duplicate ablation id', { field: 'ablations' });
    }
    seen.add(ablation.id);
  }
}

type Reading = {
  readonly reason: ConsolidationReason;
  readonly assertionCount: number;
  readonly supportedCount: number;
  readonly unsupportedCount: number;
  readonly preconditionCount: number;
  readonly lostPreconditionCount: number;
  readonly fidelityMilli: number;
};

function readingOf(input: ConsolidationFidelityInput, neutral: ConsolidationAblatable | undefined): Reading {
  const assertions = input.claim.assertions;
  const supported = new Set<string>();
  const preconditions = new Set<string>();
  for (const source of input.sources) {
    // A source licenses both its assertions and the conditions it carried: an abstraction may legitimately
    // carry a precondition forward as an assertion key. Counting only source assertions would misclassify
    // that faithful carry as drift.
    for (const key of source.assertions) supported.add(key);
    for (const key of source.preconditions) supported.add(key);
    for (const key of source.preconditions) preconditions.add(key);
  }
  // Neutralising claim-drift pretends every assertion was licensed by a source.
  const neutraliseDrift = neutral === 'claim-drift';
  let supportedCount = 0;
  for (const key of assertions) {
    if (neutraliseDrift || supported.has(key)) supportedCount += 1;
  }
  const unsupportedCount = assertions.length - supportedCount;
  // Neutralising precondition pretends every source condition was carried into the abstraction.
  const claimKeys = new Set<string>(assertions);
  const neutralisePrecondition = neutral === 'precondition';
  let lostPreconditionCount = 0;
  for (const key of preconditions) {
    if (!neutralisePrecondition && !claimKeys.has(key)) lostPreconditionCount += 1;
  }
  const fidelityMilli = assertions.length === 0
    ? 1000
    : Math.round((1000 * supportedCount) / assertions.length);

  const rungs: ConsolidationReason[] = ['no-claim'];
  if (assertions.length > 0) {
    rungs.push('faithful');
    // An assertion-free abstraction claims nothing, so it cannot over-generalise: no-claim short-circuits
    // and the precondition rung is not consulted.
    if (lostPreconditionCount > 0) rungs.push('precondition-lost');
    if (unsupportedCount > 0) rungs.push('claim-drift');
  }
  let reason: ConsolidationReason = 'no-claim';
  for (const fired of rungs) {
    if (REASON_SEVERITY[fired] > REASON_SEVERITY[reason]) reason = fired;
  }

  return {
    reason,
    assertionCount: assertions.length,
    supportedCount,
    unsupportedCount,
    preconditionCount: preconditions.size,
    lostPreconditionCount,
    fidelityMilli,
  };
}

/**
 * Read one abstraction against the episodes it was consolidated from. Zero cost, no model, deterministic. The
 * severity ladder makes the verdict a function of the strictest firing rung. Ablations re-run the ladder with one
 * signal neutralised and report whether the verdict flipped — the marginal contribution of each signal.
 */
export function consolidationFidelity(input: ConsolidationFidelityInput): ConsolidationFidelity {
  checkInput(input);
  checkAblations(input.ablations);
  const base = readingOf(input, undefined);
  const ablations: ConsolidationAblationReading[] = [];
  for (const ablation of input.ablations ?? []) {
    const after = readingOf(input, ablation.removedSignal);
    const beforeVerdict = VERDICT_OF[base.reason];
    const afterVerdict = VERDICT_OF[after.reason];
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
    verdict: VERDICT_OF[base.reason],
    reason: base.reason,
    assertionCount: base.assertionCount,
    supportedCount: base.supportedCount,
    unsupportedCount: base.unsupportedCount,
    preconditionCount: base.preconditionCount,
    lostPreconditionCount: base.lostPreconditionCount,
    fidelityMilli: base.fidelityMilli,
    downstreamQACorrect: input.downstreamQACorrect === true,
    ratesMilli: CONSOLIDATION_RATES_MILLI,
    ablations,
  };
}
