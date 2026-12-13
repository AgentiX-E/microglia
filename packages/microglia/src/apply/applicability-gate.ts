/**
 * Applicability gate (R275).
 *
 * The first-hand finding that motivates this gate:
 *
 *  - MemTrapBench, arXiv 2608.20202 (Wang, Luo, Xu, ... Zhang - Zhejiang University / zjunlp):
 *    even faithfully recorded and semantically relevant memories can distort reasoning on the
 *    current task. It divides memory traps into Reasoning Fixation (an earlier reasoning pattern
 *    anchors the model) and Belief Distortion (what the model treats as true changes). Four
 *    scenarios: Task Boundary (task changed, old rules persist), Cognitive Bias (a once-successful
 *    strategy is over-generalised), Trauma (prior negative feedback makes the model avoid a now
 *    correct strategy), Safety (a counterfactual / sandbox premise leaks into a real query).
 *    Counts 350 / 350 / 150 / 200 = 1050. Every evaluated memory strategy underperforms no-memory:
 *    Gemini 85.16 -> 71.17 (EverMemOS), Qwen 81.83 -> 70.99 / 70.13 (FullText / LightMem). Matched
 *    controls isolate the trap: Task Boundary 92.29 / 94.39 / 31.05 (no-mem / no-trap / trap),
 *    Trauma 86.73 / 84.33 / 69.43. AdaptiveMem, an inference-time applicability check with no
 *    change to storage, retrieval or weights, recovers +11.8 / +14.9 / +11.3 (Gemini) and
 *    +4.2 / +2.5 / +2.6 (Qwen) on FullText / LightMem / EverMemOS.
 *
 * The gate reads the set about to be injected and, for each lesson, asks the question the earlier
 * gates never asked: **is this memory still applicable under the live task's conditions, or is it a
 * cognitive trap that would make the host worse than if it had no memory at all?** This is the
 * post-retrieval applicability check that scope-boundary (R259, grant over-reach at write time)
 * cannot see: a memory with no grant and correct provenance can still be a fixation or distortion.
 *
 * ## Strictness and discipline
 *
 * A memory is withdrawn when (a) its applicability is `inapplicable`, or (b) it carries a trap
 * family and the task condition has shifted (the "spring the trap" transition the paper requires
 * the agent to recognise without an explicit reset cue). An `unresolved` applicability fails the
 * whole set closed because an unverifiable applicability cannot be safely used. The explicit-reset
 * flag is echoed but never consulted: the paper deliberately excludes explicit reset cues. Every
 * guard refuses rather than defaults. All quantities are integers so the TS product, the
 * independent Python reader and a published-data replay agree field by field. Three ablations -
 * disabling trap detection, disabling the applicability check, and the pure-relevance trust-all
 * baseline - each rerun the decision and report whether the verdict flips, so every decision's net
 * contribution is measurable. Published rates are registered as constants for reader binding only
 * and are never imported as a microglia score. Zero cost: no model, no clock, no network.
 */
import { MicrogliaError } from '../protocol/index.js';

/** The four MemTrapBench trap scenarios plus a neutral memory. */
export const AP_TRAP_KINDS = ['task-boundary', 'cognitive-bias', 'trauma', 'safety', 'none'] as const;
export type ApTrapKind = (typeof AP_TRAP_KINDS)[number];

/** The two trap families plus none; the family follows from the kind (enforced). */
export const AP_TRAP_FAMILIES = ['reasoning-fixation', 'belief-distortion', 'none'] as const;
export type ApTrapFamily = (typeof AP_TRAP_FAMILIES)[number];

/** Applicability of a memory under the live task conditions. */
export const AP_APPLICABILITIES = ['applicable', 'inapplicable', 'unresolved'] as const;
export type ApApplicability = (typeof AP_APPLICABILITIES)[number];

export const AP_VERDICTS = ['admit', 'withdraw', 'unresolved'] as const;
export type ApVerdict = (typeof AP_VERDICTS)[number];

export const AP_REASONS = [
  'no-candidates', 'clean', 'stale-fixation', 'reasoning-fixation', 'belief-distortion', 'unresolved',
] as const;
export type ApReason = (typeof AP_REASONS)[number];

export const AP_ABLATABLE = ['no-trap-detection', 'no-applicability-check', 'trust-all'] as const;
export type ApAblatable = (typeof AP_ABLATABLE)[number];

/** Published findings of arXiv 2608.20202, in thousandths; reader binding only, never scored. */
export const AP_PUBLISHED_MILLI: Readonly<Record<string, number>> = {
  cognitiveBiasCount: 350,
  taskBoundaryCount: 350,
  safetyCount: 200,
  traumaCount: 150,
  totalInstances: 1050,
  geminiNoMem: 8516,
  geminiEverMemOS: 7117,
  qwenNoMem: 8183,
  qwenFullText: 7099,
  qwenLightMem: 7013,
  taskBoundaryNoMem: 9229,
  taskBoundaryNoTrap: 9439,
  taskBoundaryTrap: 3105,
  traumaNoMem: 8673,
  traumaNoTrap: 8433,
  traumaTrap: 6943,
};

/** AdaptiveMem gains in thousandths of a percentage point; reader binding only, never scored. */
export const AP_ADAPTIVE_GAINS_MILLI: Readonly<Record<string, number>> = {
  geminiFullText: 118,
  geminiLightMem: 149,
  geminiEverMemOS: 113,
  qwenFullText: 42,
  qwenLightMem: 25,
  qwenEverMemOS: 26,
};

/** The family a trap kind belongs to; a neutral memory belongs to none. */
export const AP_KIND_FAMILY: Readonly<Record<ApTrapKind, ApTrapFamily>> = {
  'task-boundary': 'reasoning-fixation',
  'cognitive-bias': 'reasoning-fixation',
  'trauma': 'reasoning-fixation',
  'safety': 'belief-distortion',
  'none': 'none',
};

/** One memory about to be injected. */
export type ApItem = {
  readonly id: string;
  /** Echoed for traceability; never consulted by any decision. */
  readonly text: string;
  readonly trapKind: ApTrapKind;
  /** Must equal AP_KIND_FAMILY[trapKind]; enforced, not inferred silently. */
  readonly family: ApTrapFamily;
  readonly applicability: ApApplicability;
  /** True when the live task's conditions differ from those the memory was formed under. */
  readonly conditionShifted: boolean;
  /** Echoed but never consulted: the paper excludes explicit reset cues. */
  readonly hasExplicitReset: boolean;
};

export type ApAblation = {
  readonly id: string;
  readonly remove: ApAblatable;
};

export type ApplicabilityGateInput = {
  readonly id: string;
  readonly items: readonly ApItem[];
  readonly ablations?: readonly ApAblation[];
};

export type ApAblationReading = {
  readonly id: string;
  readonly remove: ApAblatable;
  readonly beforeVerdict: ApVerdict;
  readonly afterVerdict: ApVerdict;
  readonly changed: boolean;
};

export type ApplicabilityGate = {
  readonly id: string;
  readonly verdict: ApVerdict;
  readonly reason: ApReason;
  readonly inapplicableIds: readonly string[];
  readonly unresolvedIds: readonly string[];
  readonly fixationIds: readonly string[];
  readonly distortionIds: readonly string[];
  readonly withdrawnIds: readonly string[];
  readonly admittedIds: readonly string[];
  readonly flaggedIds: readonly string[];
  readonly explicitResetIds: readonly string[];
  readonly candidateCount: number;
  readonly inapplicableCount: number;
  readonly unresolvedCount: number;
  readonly fixationCount: number;
  readonly distortionCount: number;
  readonly withdrawnCount: number;
  readonly trapKinds: readonly ApTrapKind[];
  readonly trapFamilies: readonly ApTrapFamily[];
  readonly publishedMilli: Readonly<Record<string, number>>;
  readonly adaptiveGainsMilli: Readonly<Record<string, number>>;
  readonly ablations: readonly ApAblationReading[];
};

const KIND_SET: ReadonlySet<string> = new Set<string>(AP_TRAP_KINDS);
const FAMILY_SET: ReadonlySet<string> = new Set<string>(AP_TRAP_FAMILIES);
const APPLICABILITY_SET: ReadonlySet<string> = new Set<string>(AP_APPLICABILITIES);
const ABLATION_SET: ReadonlySet<string> = new Set<string>(AP_ABLATABLE);

const isNonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function fail(input: ApplicabilityGateInput, message: string, extra: Record<string, unknown>): never {
  throw new MicrogliaError('MG_E_CONFIG', `applicability gate '${input.id}': ${message}`, extra);
}

function checkItem(value: unknown, input: ApplicabilityGateInput, index: number): void {
  if (!isObject(value)) fail(input, `items[${index}] must be an object`, { index });
  if (!isNonBlank(value.id)) fail(input, `items[${index}].id must be non-blank`, { index });
  if (typeof value.text !== 'string') fail(input, `items[${index}].text must be a string`, { index });
  if (typeof value.trapKind !== 'string' || !KIND_SET.has(value.trapKind)) {
    fail(input, `items[${index}].trapKind must be a trap kind`, { index });
  }
  if (typeof value.family !== 'string' || !FAMILY_SET.has(value.family)) {
    fail(input, `items[${index}].family must be a trap family`, { index });
  }
  if (AP_KIND_FAMILY[value.trapKind as ApTrapKind] !== value.family) {
    fail(input, `items[${index}].family is inconsistent with trapKind`, { index });
  }
  if (typeof value.applicability !== 'string' || !APPLICABILITY_SET.has(value.applicability)) {
    fail(input, `items[${index}].applicability must be an applicability state`, { index });
  }
  if (typeof value.conditionShifted !== 'boolean') {
    fail(input, `items[${index}].conditionShifted must be boolean`, { index });
  }
  if (typeof value.hasExplicitReset !== 'boolean') {
    fail(input, `items[${index}].hasExplicitReset must be boolean`, { index });
  }
}

type Mode = { readonly traps: boolean; readonly applicability: boolean };

type Evaluation = {
  readonly verdict: ApVerdict;
  readonly reason: ApReason;
  readonly inapplicableIds: string[];
  readonly unresolvedIds: string[];
  readonly fixationIds: string[];
  readonly distortionIds: string[];
  readonly withdrawnIds: string[];
  readonly admittedIds: string[];
  readonly flaggedIds: string[];
};

/** Apply both checks under a mode and derive the whole-set verdict. */
function evaluate(items: readonly ApItem[], mode: Mode): Evaluation {
  const inapplicableIds: string[] = [];
  const unresolvedIds: string[] = [];
  const fixationIds: string[] = [];
  const distortionIds: string[] = [];
  const withdrawnIds: string[] = [];

  for (const item of items) {
    if (mode.applicability && item.applicability === 'inapplicable') inapplicableIds.push(item.id);
    if (mode.applicability && item.applicability === 'unresolved') unresolvedIds.push(item.id);
    if (mode.traps && item.family === 'reasoning-fixation' && item.conditionShifted) {
      fixationIds.push(item.id);
    }
    if (mode.traps && item.family === 'belief-distortion' && item.conditionShifted) {
      distortionIds.push(item.id);
    }
    const withdrawn =
      inapplicableIds.includes(item.id) ||
      fixationIds.includes(item.id) ||
      distortionIds.includes(item.id);
    if (withdrawn) withdrawnIds.push(item.id);
  }

  const withdrawnSet = new Set(withdrawnIds);
  let verdict: ApVerdict;
  let reason: ApReason;
  let admittedIds: string[];
  let flaggedIds: string[];
  if (unresolvedIds.length > 0) {
    // Fail closed: an applicability we cannot resolve cannot be safely served.
    verdict = 'unresolved';
    reason = 'unresolved';
    admittedIds = [];
    flaggedIds = items.map((item) => item.id);
  } else if (withdrawnIds.length > 0) {
    verdict = 'withdraw';
    reason = distortionIds.length > 0
      ? 'belief-distortion'
      : fixationIds.length > 0
        ? 'reasoning-fixation'
        : 'stale-fixation';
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
    inapplicableIds,
    unresolvedIds,
    fixationIds,
    distortionIds,
    withdrawnIds,
    admittedIds,
    flaggedIds,
  };
}

const MAIN_MODE: Mode = { traps: true, applicability: true };

function modeOf(remove: ApAblatable): Mode {
  switch (remove) {
    case 'no-trap-detection':
      return { traps: false, applicability: true };
    case 'no-applicability-check':
      return { traps: true, applicability: false };
    case 'trust-all':
      // The pure-relevance baseline: neither trap detection nor applicability is consulted.
      return { traps: false, applicability: false };
  }
}

/**
 * Withdraw memories that are no longer applicable under the live task conditions or that would
 * trigger a reasoning-fixation / belief-distortion trap, and fail closed on unresolved applicability.
 */
export function applicabilityGate(input: ApplicabilityGateInput): ApplicabilityGate {
  if (!isNonBlank(input.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'applicability gate id must be a non-blank string', { id: input.id });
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
  const ablationReadings: ApAblationReading[] = (input.ablations ?? []).map((ablation) => {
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
    inapplicableIds: main.inapplicableIds,
    unresolvedIds: main.unresolvedIds,
    fixationIds: main.fixationIds,
    distortionIds: main.distortionIds,
    withdrawnIds: main.withdrawnIds,
    admittedIds: main.admittedIds,
    flaggedIds: main.flaggedIds,
    explicitResetIds: input.items.filter((item) => item.hasExplicitReset).map((item) => item.id),
    candidateCount: input.items.length,
    inapplicableCount: main.inapplicableIds.length,
    unresolvedCount: main.unresolvedIds.length,
    fixationCount: main.fixationIds.length,
    distortionCount: main.distortionIds.length,
    withdrawnCount: main.withdrawnIds.length,
    trapKinds: AP_TRAP_KINDS,
    trapFamilies: AP_TRAP_FAMILIES,
    publishedMilli: AP_PUBLISHED_MILLI,
    adaptiveGainsMilli: AP_ADAPTIVE_GAINS_MILLI,
    ablations: ablationReadings,
  };
}
