/**
 * Critical-fact routing (R260) — the write/routing-time gate that keeps a decisive memory visible.
 *
 * ## The negative effect this closes
 *
 * "Keep It InMind: Benchmarking the Implicit-Association Blind Spot in Agent Memory" (Li, Du, Xu, Mao;
 * USTC / Metastone; arXiv 2607.24368, 2026-07-27) formalises an assumption retrieval memory systems rely on
 * but never state: *a memory that is needed will resemble the query that needs it*. World knowledge breaks
 * it. A tree-nut allergy must change the answer to a macaron request through almond flour, yet the two
 * texts share no cue a retriever can see. On 125 expert-verified indirect queries, with the decisive memory
 * placed in context the backbone answers 84.0%; when the same memory must be retrieved, six vector/graph/
 * agentic systems reach at most 14.4%, despite up to 100% on-demand naive recall. An embedding with 8x the
 * dimensionality raises target recall for every system yet leaves the gap essentially intact; a diagnostic
 * always-in-state probe recovers most of the gap, locating the failure in the query-conditioned interface
 * itself and pointing to **routing — deciding which facts must stay visible — as the open problem**.
 *
 * microglia's R244-R259 criteria gate what is written, trusted, revoked, assembled, replayed and scoped
 * *after* retrieval. None of them asks the question this module asks at write/routing time: **is this fact
 * necessary, semantically far from the queries it must serve, and only connectable through a knowledge
 * bridge — i.e. invisible to query-conditioned retrieval, so it must be promoted to the resident state?**
 *
 * The gate is provider-agnostic and domain-agnostic: it reads routing metadata, never the fact's prose,
 * and never imports a published rate as a microglia score. Those rates are registered as constants for
 * reader binding only.
 *
 * ## The registered ladder (strict priority by severity, not check order)
 *
 * 1. `resident-overflow`    — blind spots exceed the resident budget: a decisive fact cannot stay visible.
 * 2. `implicit-association` — a necessary, far, bridged fact: promote to resident / always-visible state.
 * 3. `retrievable`          — necessary but reachable by relevance (near, or no bridge): keep in retrieval.
 * 4. `unnecessary`          — the answer is unchanged without it: drop from the store.
 * 5. `no-candidates`        — an empty candidate set is vacuous, not a free win.
 *
 * Three falsifiable boundaries are deliberately pinned: distance uses `>=` (at the floor the fact is far),
 * budget overflow uses strict `>` (filling the budget exactly is allowed), and a far fact with no knowledge
 * bridge is not a blind spot. When the budget is tight, high-risk blind spots win the resident slots before
 * low-risk ones, with input order breaking ties. All firing rungs are collected before the severity table
 * picks the winner, so "strictest wins" does not depend on check order. Ablations neutralise one signal and
 * re-run the ladder; that is the marginal contribution of each routing signal.
 *
 * ## Discipline
 *
 * Pure and deterministic; no clock, network, model or host-domain coupling; zero cost. Every guard refuses
 * rather than defaults: a malformed routing input must never silently become a resident one. All quantities
 * are integers, so the product and the independent Python reader compare integers.
 */
import { MicrogliaError } from '../protocol/index.js';

/** Semantic-distance floor in thousandths: at or above it a fact is 'far' from its serving queries. */
export const DISTANCE_FLOOR_MILLI = 500;

/** Host-agnostic risk labels used only to order resident slots; not a vertical domain. */
export const FACT_RISKS = ['low', 'high'] as const;
export type FactRisk = (typeof FACT_RISKS)[number];

/** Verdicts, in increasing strictness. */
export const ROUTE_VERDICTS = ['drop', 'stay-retrievable', 'stay-resident', 'overflow'] as const;
export type RouteVerdict = (typeof ROUTE_VERDICTS)[number];

/** Reasons, one per ladder rung. */
export const ROUTE_REASONS = [
  'no-candidates', 'unnecessary', 'retrievable', 'implicit-association', 'resident-overflow',
] as const;
export type RouteReason = (typeof ROUTE_REASONS)[number];

/** Which signal a reason came from. */
export const ROUTE_SIGNALS = ['none', 'necessity', 'distance', 'bridge', 'budget'] as const;
export type RouteSignal = (typeof ROUTE_SIGNALS)[number];

/** Signals a caller may ablate. */
export const ROUTE_ABLATABLE_SIGNALS = ['bridge', 'distance', 'necessity', 'budget'] as const;
export type RouteAblatableSignal = (typeof ROUTE_ABLATABLE_SIGNALS)[number];

/** Published InMind findings in thousandths (arXiv 2607.24368); registered for reader binding, not scored. */
export const INMIND_RATES_MILLI: Readonly<Record<string, number>> = {
  inContext: 840,
  bestRetrieval: 144,
  naiveRecall: 1000,
  alwaysInState: 688,
  embeddingScale: 8,
};

/** Severity (strictness) of each reason — the strictest firing rung wins, independent of check order. */
const REASON_SEVERITY: Readonly<Record<RouteReason, number>> = {
  'no-candidates': 0,
  unnecessary: 1,
  retrievable: 2,
  'implicit-association': 3,
  'resident-overflow': 4,
};

const VERDICT_OF: Readonly<Record<RouteReason, RouteVerdict>> = {
  'no-candidates': 'drop',
  unnecessary: 'drop',
  retrievable: 'stay-retrievable',
  'implicit-association': 'stay-resident',
  'resident-overflow': 'overflow',
};

const SIGNAL_OF: Readonly<Record<RouteReason, RouteSignal>> = {
  'no-candidates': 'none',
  unnecessary: 'necessity',
  retrievable: 'distance',
  'implicit-association': 'bridge',
  'resident-overflow': 'budget',
};

export type CriticalFact = {
  readonly id: string;
  /** The answer changes without this fact. */
  readonly necessary: boolean;
  /** Semantic distance from the queries it must serve, in thousandths. */
  readonly semanticDistanceMilli: number;
  /** Whether a world-knowledge bridge is needed to connect fact and query. */
  readonly needsBridge: boolean;
  readonly risk: FactRisk;
};

export type RouteAblation = {
  readonly id: string;
  readonly removedSignal: RouteAblatableSignal;
};

export type CriticalFactRoutingInput = {
  readonly id: string;
  /** Number of facts that can stay in the resident / always-visible state. */
  readonly residentBudget: number;
  readonly candidates: readonly CriticalFact[];
  /** Inert: InMind's always-in-state probe is a diagnostic, not a deployable design. */
  readonly probeInContext: boolean;
  readonly ablations?: readonly RouteAblation[];
};

export type RouteAblationReading = {
  readonly id: string;
  readonly removedSignal: RouteAblatableSignal;
  readonly beforeVerdict: RouteVerdict;
  readonly afterVerdict: RouteVerdict;
  readonly changed: boolean;
};

export type CriticalFactRouting = {
  readonly id: string;
  readonly verdict: RouteVerdict;
  readonly reason: RouteReason;
  readonly decidingSignal: RouteSignal;
  readonly candidateCount: number;
  readonly blindSpotCount: number;
  readonly retrievableCount: number;
  readonly unnecessaryCount: number;
  readonly overflowCount: number;
  readonly residentBudget: number;
  readonly probeInContext: boolean;
  readonly inmindRatesMilli: Readonly<Record<string, number>>;
  /** Blind spots promoted to resident state; high risk first, input order breaking ties. */
  readonly residentIds: readonly string[];
  readonly retrievableIds: readonly string[];
  readonly droppedIds: readonly string[];
  readonly ablations: readonly RouteAblationReading[];
};

const isNonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);
const riskSet: ReadonlySet<string> = new Set<string>(FACT_RISKS);
const signalSet: ReadonlySet<string> = new Set<string>(ROUTE_ABLATABLE_SIGNALS);

function checkInput(input: CriticalFactRoutingInput): void {
  if (!isNonBlank(input.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'critical-fact routing: blank id', { field: 'id' });
  }
  if (!isInt(input.residentBudget) || input.residentBudget < 0) {
    throw new MicrogliaError('MG_E_CONFIG', 'critical-fact routing: resident budget must be a non-negative integer', {
      field: 'residentBudget',
    });
  }
  if (!Array.isArray(input.candidates)) {
    throw new MicrogliaError('MG_E_CONFIG', 'critical-fact routing: candidates must be an array', { field: 'candidates' });
  }
  const seen = new Set<string>();
  for (const item of input.candidates) {
    if (!isObject(item)) {
      throw new MicrogliaError('MG_E_CONFIG', 'critical-fact routing: candidate must be an object', { field: 'candidates' });
    }
    if (!isNonBlank(item.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'critical-fact routing: blank candidate id', { field: 'candidates' });
    }
    if (typeof item.necessary !== 'boolean') {
      throw new MicrogliaError('MG_E_CONFIG', 'critical-fact routing: necessary must be boolean', { field: 'candidates' });
    }
    if (!isInt(item.semanticDistanceMilli) || item.semanticDistanceMilli < 0 || item.semanticDistanceMilli > 1000) {
      throw new MicrogliaError('MG_E_CONFIG', 'critical-fact routing: semantic distance must be an integer in [0,1000]', {
        field: 'candidates',
      });
    }
    if (typeof item.needsBridge !== 'boolean') {
      throw new MicrogliaError('MG_E_CONFIG', 'critical-fact routing: needsBridge must be boolean', { field: 'candidates' });
    }
    if (typeof item.risk !== 'string' || !riskSet.has(item.risk)) {
      throw new MicrogliaError('MG_E_CONFIG', 'critical-fact routing: unknown risk', { field: 'candidates' });
    }
    if (seen.has(item.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'critical-fact routing: duplicate candidate id', { field: 'candidates' });
    }
    seen.add(item.id);
  }
  if (typeof input.probeInContext !== 'boolean') {
    throw new MicrogliaError('MG_E_CONFIG', 'critical-fact routing: probeInContext must be boolean', {
      field: 'probeInContext',
    });
  }
}

function checkAblations(ablations: readonly RouteAblation[] | undefined): void {
  if (ablations === undefined) return;
  if (!Array.isArray(ablations)) {
    throw new MicrogliaError('MG_E_CONFIG', 'critical-fact routing: ablations must be an array', { field: 'ablations' });
  }
  const seen = new Set<string>();
  for (const ablation of ablations) {
    if (!isObject(ablation)) {
      throw new MicrogliaError('MG_E_CONFIG', 'critical-fact routing: ablation must be an object', { field: 'ablations' });
    }
    if (!isNonBlank(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'critical-fact routing: blank ablation id', { field: 'ablations' });
    }
    if (typeof ablation.removedSignal !== 'string' || !signalSet.has(ablation.removedSignal)) {
      throw new MicrogliaError('MG_E_CONFIG', 'critical-fact routing: unknown removed signal', { field: 'ablations' });
    }
    if (seen.has(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'critical-fact routing: duplicate ablation id', { field: 'ablations' });
    }
    seen.add(ablation.id);
  }
}

/** Integer routing partition derived from the same bytes, with no floating point. */
type Readings = {
  blindSpots: readonly CriticalFact[];
  retrievable: readonly CriticalFact[];
  unnecessary: readonly CriticalFact[];
  residentIds: readonly string[];
  overflowCount: number;
};

/**
 * The implicit-association condition: far (>= floor) and bridged. Necessity is an orthogonal gate handled
 * by readingsOf, so this predicate never re-reads it; ablations neutralise one condition at a time.
 */
function isBlindSpot(fact: CriticalFact, neutral: RouteAblatableSignal | undefined): boolean {
  const far = neutral === 'distance' ? false : fact.semanticDistanceMilli >= DISTANCE_FLOOR_MILLI;
  const bridged = neutral === 'bridge' ? false : fact.needsBridge;
  return far && bridged;
}

function readingsOf(input: CriticalFactRoutingInput, budget: number, neutral: RouteAblatableSignal | undefined): Readings {
  const blindSpots: CriticalFact[] = [];
  const retrievable: CriticalFact[] = [];
  const unnecessary: CriticalFact[] = [];
  for (const fact of input.candidates) {
    if (neutral === 'necessity' || !fact.necessary) {
      unnecessary.push(fact);
    } else if (isBlindSpot(fact, neutral)) {
      blindSpots.push(fact);
    } else {
      retrievable.push(fact);
    }
  }
  // High risk first, input order breaking ties; never re-sorts the other partitions.
  const ranked = blindSpots
    .map((fact, index) => ({ fact, index }))
    .sort((a, b) => {
      const ar = a.fact.risk === 'high' ? 1 : 0;
      const br = b.fact.risk === 'high' ? 1 : 0;
      return ar === br ? a.index - b.index : br - ar;
    });
  const residentIds = ranked.slice(0, budget).map((entry) => entry.fact.id);
  const overflowCount = Math.max(0, blindSpots.length - budget);
  return { blindSpots, retrievable, unnecessary, residentIds, overflowCount };
}

/** Collect every firing rung; `neutral` cancels one signal for an ablation re-run. */
function firingReasons(r: Readings, candidateCount: number, neutral: RouteAblatableSignal | undefined): RouteReason[] {
  const fired: RouteReason[] = [];
  if (candidateCount === 0) {
    fired.push('no-candidates');
    return fired;
  }
  if (neutral !== 'budget' && r.overflowCount > 0) fired.push('resident-overflow');
  if (r.blindSpots.length > 0) fired.push('implicit-association');
  if (r.retrievable.length > 0) fired.push('retrievable');
  if (r.unnecessary.length > 0) fired.push('unnecessary');
  return fired;
}

function decide(r: Readings, candidateCount: number, neutral: RouteAblatableSignal | undefined): RouteReason {
  let reason: RouteReason = 'no-candidates';
  for (const fired of firingReasons(r, candidateCount, neutral)) {
    if (REASON_SEVERITY[fired] > REASON_SEVERITY[reason]) reason = fired;
  }
  return reason;
}

/**
 * Route candidate facts at write time. Zero cost, no model, deterministic.
 *
 * The severity ladder makes the verdict a function of the strictest firing rung, and the deciding signal is
 * derived from that reason — never supplied by the caller. Ablations re-run the same ladder with one signal
 * neutralised and report whether the verdict flipped; that is the marginal contribution of that gate.
 */
export function criticalFactRouting(input: CriticalFactRoutingInput): CriticalFactRouting {
  checkInput(input);
  checkAblations(input.ablations);

  const budget = input.residentBudget;
  const readings = readingsOf(input, budget, undefined);
  const before = decide(readings, input.candidates.length, undefined);
  const ablations: RouteAblationReading[] = [];
  for (const ablation of input.ablations ?? []) {
    const afterReadings = readingsOf(input, budget, ablation.removedSignal);
    const after = decide(afterReadings, input.candidates.length, ablation.removedSignal);
    const beforeVerdict = VERDICT_OF[before];
    const afterVerdict = VERDICT_OF[after];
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
    verdict: VERDICT_OF[before],
    reason: before,
    decidingSignal: SIGNAL_OF[before],
    candidateCount: input.candidates.length,
    blindSpotCount: readings.blindSpots.length,
    retrievableCount: readings.retrievable.length,
    unnecessaryCount: readings.unnecessary.length,
    overflowCount: readings.overflowCount,
    residentBudget: budget,
    probeInContext: input.probeInContext,
    inmindRatesMilli: INMIND_RATES_MILLI,
    residentIds: readings.residentIds,
    retrievableIds: readings.retrievable.map((fact) => fact.id),
    droppedIds: readings.unnecessary.map((fact) => fact.id),
    ablations,
  };
}
