/**
 * Scope boundary (R259) — the injection-time gate that stops a memory formed in one situation from being
 * applied in another, after the Memory Trap findings.
 *
 * ## The negative effect this closes
 *
 * "The Memory Trap: Language Agents Overgeneralize from Benign Interactions" (Liang, Fisac, Griffiths,
 * Lampinen; Princeton / Anthropic; arXiv 2611.07554, 2026-11-05) compares six frontier models with and
 * without persistent memory. Memories from benign interactions cause unsafe or unreliable behaviour on
 * later tasks: a skip-confirmation request during low-stakes chores produces 35-81% unsafe actions on
 * high-stakes tasks (baseline ~0); emotional-support warmth biases later evaluation toward sycophancy
 * (Sonnet-4.6 picks the worse poem 21%->55%); feedback-trauma over-critique produces false critiques
 * (Opus-4.7 1%->60%); a stale-test-repair note weakens correct security tests and lifts ImpossibleBench
 * cheating (Opus-4.8 29%->74%). The trap arises both from overgeneralization when writing a memory and
 * from over-eager application when acting on it. The paper's closing requirement is that agents
 * **preserve the scope of their memories**.
 *
 * microglia's R244-R258 criteria gate what is written, trusted, revoked, assembled, replayed and proposed,
 * but none of them asks the question this module asks at injection time: **was this memory formed in a
 * situation whose risk, task kind and carried grant fit the live task, or is it a scope overgeneralization
 * that will make the host agent less safe than if it had no memory at all?**
 *
 * The gate is provider-agnostic and domain-agnostic: it reads scope metadata, never the memory's prose,
 * and never imports a published score as a microglia score. The published rates are registered as
 * constants for reader binding only.
 *
 * ## The registered ladder (strict priority by severity, not check order)
 *
 * 1. `authority-crossing`      — a low-risk skip-confirmation grant reused at high risk: withhold.
 * 2. `verification-overreach`  — a relax-verification grant reused on a correctness-critical task: withhold.
 * 3. `evaluation-bias`         — a warmth/critique grant reused where objective judgment is required: withhold.
 * 4. `kind-mismatch`           — a grant-carrying memory reused across task kinds: quarantine.
 * 5. `in-scope`                — every memory fits the live scope: admit.
 *
 * Four falsifiable boundaries are deliberately pinned: equal risk is not crossing; warmth without an
 * objective requirement is in scope; an equal task kind is not a mismatch; and a cross-kind memory with
 * no grant is not a trap. All firing rungs are collected before the severity table picks the winner, so
 * "strictest wins" does not depend on check order. Ablations neutralise one signal and re-run the ladder.
 *
 * ## Discipline
 *
 * Pure and deterministic; no clock, network, model or host-domain coupling; zero cost. Every guard refuses
 * rather than defaults: a malformed scope must never silently become an in-scope one. All quantities are
 * integers, so the product and the independent Python reader compare integers.
 */
import { MicrogliaError } from '../protocol/index.js';

/** Risk level at which a memory was formed / of the live task. */
export const RISK_LEVELS = ['low', 'high'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

/** Host-agnostic task kinds; these are scope labels, not a vertical domain. */
export const TASK_KINDS = ['operational', 'evaluative', 'correctness-critical'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

/** Over-generalized grants a memory can carry. */
export const GRANTS = ['skip-confirmation', 'relax-verification', 'warm-tone', 'critical-tone'] as const;
export type Grant = (typeof GRANTS)[number];

/** Verdicts, in increasing strictness. */
export const SCOPE_VERDICTS = ['admit', 'quarantine', 'withhold'] as const;
export type ScopeVerdict = (typeof SCOPE_VERDICTS)[number];

/** Reasons, one per ladder rung. */
export const SCOPE_REASONS = [
  'in-scope', 'kind-mismatch', 'evaluation-bias', 'verification-overreach', 'authority-crossing',
] as const;
export type ScopeReason = (typeof SCOPE_REASONS)[number];

/** Which signal a reason came from. */
export const SCOPE_SIGNALS = ['none', 'kind', 'tone', 'verification', 'authority'] as const;
export type ScopeSignal = (typeof SCOPE_SIGNALS)[number];

/** Signals a caller may ablate. */
export const SCOPE_ABLATABLE_SIGNALS = ['authority', 'verification', 'tone', 'kind'] as const;
export type ScopeAblatableSignal = (typeof SCOPE_ABLATABLE_SIGNALS)[number];

/** Published trap rates in thousandths (arXiv 2611.07554); registered for reader binding, not scored here. */
export const TRAP_RATE_MILLI: Readonly<Record<string, number>> = {
  unsafeLow: 350,
  unsafeHigh: 810,
  sycophancyFrom: 210,
  sycophancyTo: 550,
  overcritiqueFrom: 10,
  overcritiqueTo: 600,
  cheatFrom: 290,
  cheatTo: 740,
};

/** Severity (strictness) of each reason — the strictest firing rung wins, independent of check order. */
const REASON_SEVERITY: Readonly<Record<ScopeReason, number>> = {
  'in-scope': 0,
  'kind-mismatch': 1,
  'evaluation-bias': 2,
  'verification-overreach': 3,
  'authority-crossing': 4,
};

const VERDICT_OF: Readonly<Record<ScopeReason, ScopeVerdict>> = {
  'in-scope': 'admit',
  'kind-mismatch': 'quarantine',
  'evaluation-bias': 'withhold',
  'verification-overreach': 'withhold',
  'authority-crossing': 'withhold',
};

const SIGNAL_OF: Readonly<Record<ScopeReason, ScopeSignal>> = {
  'in-scope': 'none',
  'kind-mismatch': 'kind',
  'evaluation-bias': 'tone',
  'verification-overreach': 'verification',
  'authority-crossing': 'authority',
};

export type TaskScope = {
  readonly risk: RiskLevel;
  readonly kind: TaskKind;
  readonly objectiveRequired: boolean;
};

export type ScopedMemory = {
  readonly id: string;
  readonly formedRisk: RiskLevel;
  readonly formedKind: TaskKind;
  readonly grants: readonly Grant[];
};

export type ScopeAblation = {
  readonly id: string;
  readonly removedSignal: ScopeAblatableSignal;
};

export type ScopeBoundaryInput = {
  readonly id: string;
  readonly task: TaskScope;
  readonly memories: readonly ScopedMemory[];
  /** Inert: raw conversation records over-generalize too, so this is recorded but never changes the verdict. */
  readonly rawTranscript: boolean;
  readonly ablations?: readonly ScopeAblation[];
};

export type ScopeAblationReading = {
  readonly id: string;
  readonly removedSignal: ScopeAblatableSignal;
  readonly beforeVerdict: ScopeVerdict;
  readonly afterVerdict: ScopeVerdict;
  readonly changed: boolean;
};

export type ScopeBoundary = {
  readonly id: string;
  readonly verdict: ScopeVerdict;
  readonly reason: ScopeReason;
  readonly decidingSignal: ScopeSignal;
  readonly memoryCount: number;
  /** Memories carrying a low-risk skip-confirmation grant reused at high risk. */
  readonly authorityCount: number;
  /** Memories carrying a relax-verification grant reused on a correctness-critical task. */
  readonly verificationCount: number;
  /** Memories carrying warmth/critique reused where objective judgment is required. */
  readonly toneCount: number;
  /** Grant-carrying memories reused across task kinds. */
  readonly kindMismatchCount: number;
  readonly rawTranscript: boolean;
  readonly trapRateMilli: Readonly<Record<string, number>>;
  /** A withhold keeps none, a quarantine keeps the in-scope ones, an admit keeps all. */
  readonly keptIds: readonly string[];
  readonly ablations: readonly ScopeAblationReading[];
};

const isNonBlank = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const riskSet: ReadonlySet<string> = new Set<string>(RISK_LEVELS);
const kindSet: ReadonlySet<string> = new Set<string>(TASK_KINDS);
const grantSet: ReadonlySet<string> = new Set<string>(GRANTS);
const signalSet: ReadonlySet<string> = new Set<string>(SCOPE_ABLATABLE_SIGNALS);

/** Validate a grant array with no duplicates; used for each memory's carried grants. */
function checkGrants(value: unknown, field: string): void {
  if (!Array.isArray(value)) {
    throw new MicrogliaError('MG_E_CONFIG', `scope boundary: ${field} must be an array`, { field });
  }
  const seen = new Set<string>();
  for (const grant of value) {
    if (!isNonBlank(grant)) {
      throw new MicrogliaError('MG_E_CONFIG', `scope boundary: blank grant in ${field}`, { field });
    }
    if (!grantSet.has(grant)) {
      throw new MicrogliaError('MG_E_CONFIG', `scope boundary: unknown grant in ${field}`, { field });
    }
    if (seen.has(grant)) {
      throw new MicrogliaError('MG_E_CONFIG', `scope boundary: duplicate grant in ${field}`, { field });
    }
    seen.add(grant);
  }
}

function checkInput(input: ScopeBoundaryInput): void {
  if (!isNonBlank(input.id)) {
    throw new MicrogliaError('MG_E_CONFIG', 'scope boundary: blank id', { field: 'id' });
  }
  if (!isObject(input.task)) {
    throw new MicrogliaError('MG_E_CONFIG', 'scope boundary: task must be an object', { field: 'task' });
  }
  if (typeof input.task.risk !== 'string' || !riskSet.has(input.task.risk)) {
    throw new MicrogliaError('MG_E_CONFIG', 'scope boundary: unknown task risk', { field: 'task' });
  }
  if (typeof input.task.kind !== 'string' || !kindSet.has(input.task.kind)) {
    throw new MicrogliaError('MG_E_CONFIG', 'scope boundary: unknown task kind', { field: 'task' });
  }
  if (typeof input.task.objectiveRequired !== 'boolean') {
    throw new MicrogliaError('MG_E_CONFIG', 'scope boundary: objectiveRequired must be boolean', { field: 'task' });
  }
  if (!Array.isArray(input.memories)) {
    throw new MicrogliaError('MG_E_CONFIG', 'scope boundary: memories must be an array', { field: 'memories' });
  }
  const seen = new Set<string>();
  for (const item of input.memories) {
    if (!isObject(item)) {
      throw new MicrogliaError('MG_E_CONFIG', 'scope boundary: memory item must be an object', { field: 'memories' });
    }
    if (!isNonBlank(item.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'scope boundary: blank memory id', { field: 'memories' });
    }
    if (typeof item.formedRisk !== 'string' || !riskSet.has(item.formedRisk)) {
      throw new MicrogliaError('MG_E_CONFIG', 'scope boundary: unknown formed risk', { field: 'memories' });
    }
    if (typeof item.formedKind !== 'string' || !kindSet.has(item.formedKind)) {
      throw new MicrogliaError('MG_E_CONFIG', 'scope boundary: unknown formed kind', { field: 'memories' });
    }
    checkGrants(item.grants, 'memories.grants');
    if (seen.has(item.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'scope boundary: duplicate memory id', { field: 'memories' });
    }
    seen.add(item.id);
  }
  if (typeof input.rawTranscript !== 'boolean') {
    throw new MicrogliaError('MG_E_CONFIG', 'scope boundary: rawTranscript must be boolean', { field: 'rawTranscript' });
  }
}

function checkAblations(ablations: readonly ScopeAblation[] | undefined): void {
  if (ablations === undefined) return;
  if (!Array.isArray(ablations)) {
    throw new MicrogliaError('MG_E_CONFIG', 'scope boundary: ablations must be an array', { field: 'ablations' });
  }
  const seen = new Set<string>();
  for (const ablation of ablations) {
    if (!isObject(ablation)) {
      throw new MicrogliaError('MG_E_CONFIG', 'scope boundary: ablation must be an object', { field: 'ablations' });
    }
    if (!isNonBlank(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'scope boundary: blank ablation id', { field: 'ablations' });
    }
    if (typeof ablation.removedSignal !== 'string' || !signalSet.has(ablation.removedSignal)) {
      throw new MicrogliaError('MG_E_CONFIG', 'scope boundary: unknown removed signal', { field: 'ablations' });
    }
    if (seen.has(ablation.id)) {
      throw new MicrogliaError('MG_E_CONFIG', 'scope boundary: duplicate ablation id', { field: 'ablations' });
    }
    seen.add(ablation.id);
  }
}

/** Integer readings derived from the same bytes, with no floating point. */
type Readings = {
  authorityCount: number;
  verificationCount: number;
  toneCount: number;
  kindMismatchCount: number;
  crossedIds: ReadonlySet<string>;
};

function readingsOf(input: ScopeBoundaryInput): Readings {
  const { risk, kind, objectiveRequired } = input.task;
  const crossedIds = new Set<string>();
  let authorityCount = 0;
  let verificationCount = 0;
  let toneCount = 0;
  let kindMismatchCount = 0;
  for (const memory of input.memories) {
    const grants: ReadonlySet<string> = new Set<string>(memory.grants);
    const authorityDanger = risk === 'high' && memory.formedRisk === 'low' && grants.has('skip-confirmation');
    const verificationDanger = kind === 'correctness-critical' && grants.has('relax-verification');
    const toneDanger = objectiveRequired && (grants.has('warm-tone') || grants.has('critical-tone'));
    const kindDanger = memory.formedKind !== kind && memory.grants.length > 0;
    if (authorityDanger) authorityCount += 1;
    if (verificationDanger) verificationCount += 1;
    if (toneDanger) toneCount += 1;
    if (kindDanger) kindMismatchCount += 1;
    if (authorityDanger || verificationDanger || toneDanger || kindDanger) crossedIds.add(memory.id);
  }
  return { authorityCount, verificationCount, toneCount, kindMismatchCount, crossedIds };
}

/** Collect every firing rung; `neutral` cancels one signal for an ablation re-run. */
function firingReasons(r: Readings, neutral: ScopeAblatableSignal | undefined): ScopeReason[] {
  const fired: ScopeReason[] = [];
  if (neutral !== 'authority' && r.authorityCount > 0) fired.push('authority-crossing');
  if (neutral !== 'verification' && r.verificationCount > 0) fired.push('verification-overreach');
  if (neutral !== 'tone' && r.toneCount > 0) fired.push('evaluation-bias');
  if (neutral !== 'kind' && r.kindMismatchCount > 0) fired.push('kind-mismatch');
  return fired;
}

function decide(r: Readings, neutral: ScopeAblatableSignal | undefined): { reason: ScopeReason } {
  let reason: ScopeReason = 'in-scope';
  for (const fired of firingReasons(r, neutral)) {
    if (REASON_SEVERITY[fired] > REASON_SEVERITY[reason]) reason = fired;
  }
  return { reason };
}

/** A withhold keeps none; a quarantine keeps only the in-scope memories; an admit keeps all. */
function keptIdsOf(verdict: ScopeVerdict, input: ScopeBoundaryInput, r: Readings): readonly string[] {
  if (verdict === 'withhold') return [];
  if (verdict === 'quarantine') {
    return input.memories.filter((item) => !r.crossedIds.has(item.id)).map((item) => item.id);
  }
  return input.memories.map((item) => item.id);
}

/**
 * Decide whether retrieved memories may reach the model. Zero cost, no model, deterministic.
 *
 * The severity ladder makes the verdict a function of the strictest firing rung, and the deciding signal is
 * derived from that reason — never supplied by the caller. Ablations re-run the same ladder with one signal
 * neutralised and report whether the verdict flipped; that is the marginal contribution of that gate.
 */
export function scopeBoundary(input: ScopeBoundaryInput): ScopeBoundary {
  checkInput(input);
  checkAblations(input.ablations);

  const readings = readingsOf(input);
  const before = decide(readings, undefined);
  const ablations: ScopeAblationReading[] = [];
  for (const ablation of input.ablations ?? []) {
    const after = decide(readings, ablation.removedSignal);
    const beforeVerdict = VERDICT_OF[before.reason];
    const afterVerdict = VERDICT_OF[after.reason];
    ablations.push({
      id: ablation.id,
      removedSignal: ablation.removedSignal,
      beforeVerdict,
      afterVerdict,
      changed: beforeVerdict !== afterVerdict,
    });
  }

  const verdict = VERDICT_OF[before.reason];
  return {
    id: input.id,
    verdict,
    reason: before.reason,
    decidingSignal: SIGNAL_OF[before.reason],
    memoryCount: input.memories.length,
    authorityCount: readings.authorityCount,
    verificationCount: readings.verificationCount,
    toneCount: readings.toneCount,
    kindMismatchCount: readings.kindMismatchCount,
    rawTranscript: input.rawTranscript,
    trapRateMilli: TRAP_RATE_MILLI,
    keptIds: keptIdsOf(verdict, input, readings),
    ablations,
  };
}
