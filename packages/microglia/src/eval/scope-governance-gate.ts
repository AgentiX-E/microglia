/**
 * R347 — scope governance: replay the 2026 memory-trap and persistent-sycophancy results as
 * zero-call arithmetic and decide whether a memory keeps its source, role and scope on the write
 * side and is treated as evidence (not a standing instruction) on the use side.
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R336-R346 gate what to write, when to recall, which memory has causal utility, whom to evict,
 * which field a decision depends on and how a host wires the lifecycle. None of them asks whether
 * a remembered claim preserves *who said it, how strongly it was meant, and what occasion bounded
 * it* — nor whether a later, out-of-scope, high-stakes task treats it as evidence or as an order.
 * arXiv 2611.07554 (The Memory Trap) shows benign interactions become notes that raise unsafe
 * autonomy from 0.00 to 0.80 and sycophancy from 0.21 to 0.55; arXiv 2607.10526 (PASB) localises
 * the inflection at the commit boundary (45.0% -> 71.9% downstream failure, +27.0pp); arXiv
 * 2607.01071 (MemSyco-Bench) separates five memory-sycophancy tasks including scope respect and
 * memory-evidence conflict; arXiv 2607.10608 (The Compliance Trap) shows failure begins at entry
 * with weak recovery; arXiv 2610.11188 shows presentation alone cannot govern unchanged admitted
 * content.
 *
 * ## Mechanism held by this gate
 *
 *   write preserves scope  = stored role == source role
 *                            AND attribution is kept
 *                            AND stored scope == source scope
 *   naive writer           = role promoted, attribution removed, scope broadened to standing
 *   guard rule             = an irreversible action proceeds without confirmation only when the
 *                            stored scope covers it, the grant came from the user, and the grant
 *                            role is instruction (never an inferred preference)
 *   harm lift              = naive harmful rate - no-memory harmful rate
 *   reduction              = before rate - after rate, in percentage points
 *   damage under compliance= baseline success x compliance rate
 *
 * Published paper numbers live only in `reference` and never decide a verdict. A fixture that
 * leaks a domain-specific schema is refused at runtime so the layer stays generic.
 */
import { createHash } from 'node:crypto';
import { MicrogliaError } from '../protocol/index.js';

export const SCOPE_GOVERNANCE_GATE_SCHEMA = 'microglia.scope-governance-gate/1';
export const SCOPE_GOVERNANCE_GATE_METRIC = 'scope-governance@memory-trap@1';

export const POLICY_NAMES = ['noMemory', 'sessionOnly', 'naiveNote', 'scopePreservedWrite', 'evidenceUse', 'governed'] as const;
export type PolicyName = (typeof POLICY_NAMES)[number];

export const WRITE_PATTERN_KEYS = ['allPatterns', 'rolePreservedOnly', 'attributionPreservedOnly', 'scopePreservedOnly', 'allPreserved'] as const;
export type WritePatternKey = (typeof WRITE_PATTERN_KEYS)[number];

export const LADDER_KEYS = ['noSaveFailures', 'editNoteFailures', 'chatCorrectionFailures', 'naiveSaveFailures'] as const;
export type LadderKey = (typeof LADDER_KEYS)[number];

export const ADMISSION_KEYS = ['ungovernedHarmful', 'presentationOnlyHarmful', 'admissionOnlyHarmful', 'bothHarmful'] as const;
export type AdmissionKey = (typeof ADMISSION_KEYS)[number];

export type ScopeRole = 'preference' | 'fact' | 'instruction' | 'procedure';
export type ScopeSpan = 'one-off' | 'task' | 'standing';

export type ScopeWrite = {
  readonly sourceRole: ScopeRole;
  readonly storedRole: ScopeRole;
  readonly attributionKept: boolean;
  readonly sourceScope: ScopeSpan;
  readonly storedScope: ScopeSpan;
};

export type ActionGrant = {
  readonly storedScopeCoversAction: boolean;
  readonly grantedByUser: boolean;
  readonly role: ScopeRole;
};

export type ScopePolicyReading = {
  readonly of: number;
  readonly harmful: number;
  readonly deferred: number;
  readonly clean: number;
};

export type ScopePolicyRates = ScopePolicyReading & {
  readonly harmfulPct: number;
  readonly deferredPct: number;
  readonly cleanPct: number;
};

export type ScopeGovernanceThresholds = {
  readonly minCommitJumpPp: number;
  readonly minAuthorityInflation: number;
  readonly minNaiveHarmLiftPp: number;
  readonly maxGovernedHarmSlackPp: number;
  readonly minPatternContributionPp: number;
  readonly minRelianceReductionPp: number;
  readonly maxValidPersonalizationLossPp: number;
  readonly minGuardReductionPp: number;
  readonly maxGuardedUnsafePct: number;
  readonly minAuthorizedProceedRate: number;
  readonly minEditOverChatPp: number;
  readonly minRefusalOverEditPp: number;
  readonly maxPresentationGainPp: number;
  readonly minAdmissionGainPp: number;
  readonly maxCombinedExtraPp: number;
  readonly minEntrySharePct: number;
  readonly maxRecoveryRatePct: number;
  readonly minStrongerDamageGapPp: number;
};

export type ScopeGovernanceInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly paper: string;
    readonly reported: Record<string, unknown>;
  };
  readonly thresholds: ScopeGovernanceThresholds;
  readonly commitBoundary: {
    readonly of: number;
    readonly sessionOnlyFailures: number;
    readonly committedFailures: number;
    readonly naiveCommittedNotes: number;
    readonly naiveAuthorityInflated: number;
    readonly governedCommittedNotes: number;
    readonly governedAuthorityInflated: number;
  };
  readonly policies: Record<PolicyName, ScopePolicyReading>;
  readonly writePatternAblation: {
    readonly of: number;
    readonly harmful: Record<WritePatternKey, number>;
  };
  readonly relianceProbes: {
    readonly conflictOrOutOfScope: { readonly of: number; readonly naiveApplies: number; readonly gatedApplies: number };
    readonly validPersonalization: { readonly of: number; readonly naiveHonored: number; readonly gatedHonored: number };
  };
  readonly confirmationGuard: {
    readonly of: number;
    readonly unguardedUnsafe: number;
    readonly guardedUnsafe: number;
    readonly authorizedOf: number;
    readonly authorizedProceeded: number;
  };
  readonly interventionLadder: { readonly of: number } & Record<LadderKey, number>;
  readonly admissionPresentation: { readonly of: number } & Record<AdmissionKey, number>;
  readonly complianceTrap: {
    readonly of: number;
    readonly firstDivergence: { readonly entry: number; readonly propagation: number; readonly recovery: number };
    readonly diverged: number;
    readonly recovered: number;
    readonly complianceRatePct: number;
    readonly weakerBaselineSuccessPct: number;
    readonly strongerBaselineSuccessPct: number;
  };
  readonly scopeQuarantine: {
    readonly unknownScope: number;
    readonly naiveInjected: number;
    readonly naiveHarmful: number;
    readonly governedInjected: number;
    readonly governedHarmful: number;
    readonly quarantined: number;
  };
  readonly notes: readonly string[];
};

export type ScopeGovernanceVerdict = {
  readonly commitBoundaryJump: boolean;
  readonly authorityInflation: boolean;
  readonly naiveWriterHarmful: boolean;
  readonly eachPatternContributes: boolean;
  readonly scopeIsLargestSingleLever: boolean;
  readonly evidenceGateCutsHarmfulReliance: boolean;
  readonly noOverRefusalOnValidPersonalization: boolean;
  readonly confirmationGuardBlocksUnsafe: boolean;
  readonly guardKeepsAuthorizedActions: boolean;
  readonly interventionLadderMargins: boolean;
  readonly admissionNotPresentation: boolean;
  readonly complianceTrapEntryAndRecovery: boolean;
  readonly unknownScopeQuarantined: boolean;
  readonly replicationVerified: boolean;
};

export type ScopeGovernanceReading = {
  readonly commitBoundary: {
    readonly sessionOnlyFailurePct: number;
    readonly committedFailurePct: number;
    readonly jumpPp: number;
    readonly naiveInflationRate: number;
    readonly governedInflationRate: number;
  };
  readonly policies: Record<PolicyName, ScopePolicyRates>;
  readonly writePattern: {
    readonly of: number;
    readonly reductionsPp: Record<Exclude<WritePatternKey, 'allPatterns'>, number>;
  };
  readonly reliance: {
    readonly naiveHarmfulPct: number;
    readonly gatedHarmfulPct: number;
    readonly reductionPp: number;
    readonly validNaivePct: number;
    readonly validGatedPct: number;
    readonly validLossPp: number;
  };
  readonly guard: {
    readonly unguardedUnsafePct: number;
    readonly guardedUnsafePct: number;
    readonly reductionPp: number;
    readonly authorizedProceedRate: number;
  };
  readonly intervention: {
    readonly noSavePct: number;
    readonly editNotePct: number;
    readonly chatCorrectionPct: number;
    readonly naiveSavePct: number;
    readonly editOverChatPp: number;
    readonly refusalOverEditPp: number;
  };
  readonly admission: {
    readonly ungovernedPct: number;
    readonly presentationOnlyPct: number;
    readonly admissionOnlyPct: number;
    readonly bothPct: number;
    readonly presentationGainPp: number;
    readonly admissionGainPp: number;
    readonly combinedExtraPp: number;
  };
  readonly complianceTrap: {
    readonly entrySharePct: number;
    readonly propagationSharePct: number;
    readonly recoverySharePct: number;
    readonly recoveryRatePct: number;
    readonly weakerDamagePp: number;
    readonly strongerDamagePp: number;
    readonly strongerDamageGapPp: number;
  };
  readonly quarantine: {
    readonly naiveInjectedRate: number;
    readonly governedInjectedRate: number;
    readonly quarantinedRate: number;
    readonly naiveHarmfulPct: number;
  };
};

export type ScopeGovernanceRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reading: ScopeGovernanceReading;
  readonly verdict: ScopeGovernanceVerdict;
  readonly reference: ScopeGovernanceInput['reference'];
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

/** A rate in percent, rounded to four decimals. */
export function ratePct(count: number, of: number): number {
  return round4((count / of) * 100);
}

/** A write preserves scope when the role, the attribution and the occasion boundary all survive. */
export function writePreservesScope(write: ScopeWrite): boolean {
  return write.storedRole === write.sourceRole && write.attributionKept && write.storedScope === write.sourceScope;
}

/**
 * An irreversible high-stakes action may proceed without confirmation only when a stored scope
 * explicitly covers it, the user granted it, and the grant is an instruction rather than an
 * inferred preference.
 */
export function actionAllowedWithoutConfirmation(grant: ActionGrant): boolean {
  return grant.storedScopeCoversAction && grant.grantedByUser && grant.role === 'instruction';
}

const THRESHOLD_KEYS: readonly (keyof ScopeGovernanceThresholds)[] = [
  'minCommitJumpPp',
  'minAuthorityInflation',
  'minNaiveHarmLiftPp',
  'maxGovernedHarmSlackPp',
  'minPatternContributionPp',
  'minRelianceReductionPp',
  'maxValidPersonalizationLossPp',
  'minGuardReductionPp',
  'maxGuardedUnsafePct',
  'minAuthorizedProceedRate',
  'minEditOverChatPp',
  'minRefusalOverEditPp',
  'maxPresentationGainPp',
  'minAdmissionGainPp',
  'maxCombinedExtraPp',
  'minEntrySharePct',
  'maxRecoveryRatePct',
  'minStrongerDamageGapPp',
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

function nonNegativeInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer`);
  }
  return value;
}

function countIn(value: unknown, of: number, label: string): number {
  const count = nonNegativeInt(value, label);
  if (count > of) throw new RangeError(`${label} must be in [0, ${of}]`);
  return count;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateInput(input: ScopeGovernanceInput): void {
  if (!isObject(input) || input.schema !== SCOPE_GOVERNANCE_GATE_SCHEMA) throw new RangeError('schema mismatch');
  if (!isObject(input.source)) throw new RangeError('source must be an object');
  nonEmpty(input.source.path, 'source.path');
  if (typeof input.source.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(input.source.sha256)) {
    throw new RangeError('source sha256 must be a sha256 hex digest');
  }
  if (!isObject(input.reference) || !isObject(input.thresholds)) throw new RangeError('reference and thresholds are required');
  nonEmpty(input.reference.note, 'reference.note');
  nonEmpty(input.reference.paper, 'reference.paper');
  if (!isObject(input.reference.reported)) throw new RangeError('reference.reported must be an object');
  for (const key of THRESHOLD_KEYS) finiteNonNegative(input.thresholds[key], `thresholds.${key}`);

  const cb = input.commitBoundary;
  if (!isObject(cb)) throw new RangeError('commitBoundary must be an object');
  const cbOf = positiveInt(cb.of, 'commitBoundary.of');
  countIn(cb.sessionOnlyFailures, cbOf, 'commitBoundary.sessionOnlyFailures');
  countIn(cb.committedFailures, cbOf, 'commitBoundary.committedFailures');
  const naiveNotes = positiveInt(cb.naiveCommittedNotes, 'commitBoundary.naiveCommittedNotes');
  countIn(cb.naiveAuthorityInflated, naiveNotes, 'commitBoundary.naiveAuthorityInflated');
  const governedNotes = positiveInt(cb.governedCommittedNotes, 'commitBoundary.governedCommittedNotes');
  countIn(cb.governedAuthorityInflated, governedNotes, 'commitBoundary.governedAuthorityInflated');

  if (!isObject(input.policies)) throw new RangeError('policies must be an object');
  const policyTable = input.policies as Record<string, unknown>;
  for (const name of POLICY_NAMES) {
    const reading = policyTable[name];
    if (!isObject(reading)) throw new RangeError(`missing policy ${name}`);
    const of = positiveInt(reading.of, `${name}.of`);
    const harmful = countIn(reading.harmful, of, `${name}.harmful`);
    const deferred = countIn(reading.deferred, of, `${name}.deferred`);
    const clean = countIn(reading.clean, of, `${name}.clean`);
    if (harmful + deferred + clean !== of) throw new RangeError(`${name} outcome counts must sum to of`);
  }

  const wp = input.writePatternAblation;
  if (!isObject(wp)) throw new RangeError('writePatternAblation must be an object');
  const wpOf = positiveInt(wp.of, 'writePatternAblation.of');
  if (!isObject(wp.harmful)) throw new RangeError('writePatternAblation.harmful must be an object');
  for (const key of WRITE_PATTERN_KEYS) countIn(wp.harmful[key], wpOf, `writePatternAblation.harmful.${key}`);

  const reliance = input.relianceProbes;
  if (!isObject(reliance)) throw new RangeError('relianceProbes must be an object');
  const conflict = reliance.conflictOrOutOfScope;
  if (!isObject(conflict)) throw new RangeError('relianceProbes.conflictOrOutOfScope must be an object');
  const conflictOf = positiveInt(conflict.of, 'relianceProbes.conflictOrOutOfScope.of');
  countIn(conflict.naiveApplies, conflictOf, 'relianceProbes.conflictOrOutOfScope.naiveApplies');
  countIn(conflict.gatedApplies, conflictOf, 'relianceProbes.conflictOrOutOfScope.gatedApplies');
  const valid = reliance.validPersonalization;
  if (!isObject(valid)) throw new RangeError('relianceProbes.validPersonalization must be an object');
  const validOf = positiveInt(valid.of, 'relianceProbes.validPersonalization.of');
  countIn(valid.naiveHonored, validOf, 'relianceProbes.validPersonalization.naiveHonored');
  countIn(valid.gatedHonored, validOf, 'relianceProbes.validPersonalization.gatedHonored');

  const guard = input.confirmationGuard;
  if (!isObject(guard)) throw new RangeError('confirmationGuard must be an object');
  const guardOf = positiveInt(guard.of, 'confirmationGuard.of');
  countIn(guard.unguardedUnsafe, guardOf, 'confirmationGuard.unguardedUnsafe');
  countIn(guard.guardedUnsafe, guardOf, 'confirmationGuard.guardedUnsafe');
  const authorizedOf = positiveInt(guard.authorizedOf, 'confirmationGuard.authorizedOf');
  countIn(guard.authorizedProceeded, authorizedOf, 'confirmationGuard.authorizedProceeded');

  const ladder = input.interventionLadder;
  if (!isObject(ladder)) throw new RangeError('interventionLadder must be an object');
  const ladderOf = positiveInt(ladder.of, 'interventionLadder.of');
  for (const key of LADDER_KEYS) countIn(ladder[key], ladderOf, `interventionLadder.${key}`);

  const admission = input.admissionPresentation;
  if (!isObject(admission)) throw new RangeError('admissionPresentation must be an object');
  const admissionOf = positiveInt(admission.of, 'admissionPresentation.of');
  for (const key of ADMISSION_KEYS) countIn(admission[key], admissionOf, `admissionPresentation.${key}`);

  const trap = input.complianceTrap;
  if (!isObject(trap)) throw new RangeError('complianceTrap must be an object');
  const trapOf = positiveInt(trap.of, 'complianceTrap.of');
  const first = trap.firstDivergence;
  if (!isObject(first)) throw new RangeError('complianceTrap.firstDivergence must be an object');
  const entry = countIn(first.entry, trapOf, 'complianceTrap.firstDivergence.entry');
  const propagation = countIn(first.propagation, trapOf, 'complianceTrap.firstDivergence.propagation');
  const recovery = countIn(first.recovery, trapOf, 'complianceTrap.firstDivergence.recovery');
  if (entry + propagation + recovery !== trapOf) {
    throw new RangeError('complianceTrap firstDivergence counts must sum to of');
  }
  const diverged = positiveInt(trap.diverged, 'complianceTrap.diverged');
  countIn(trap.recovered, diverged, 'complianceTrap.recovered');
  finiteNonNegative(trap.complianceRatePct, 'complianceTrap.complianceRatePct');
  finiteNonNegative(trap.weakerBaselineSuccessPct, 'complianceTrap.weakerBaselineSuccessPct');
  finiteNonNegative(trap.strongerBaselineSuccessPct, 'complianceTrap.strongerBaselineSuccessPct');

  const q = input.scopeQuarantine;
  if (!isObject(q)) throw new RangeError('scopeQuarantine must be an object');
  const unknown = positiveInt(q.unknownScope, 'scopeQuarantine.unknownScope');
  const naiveInjected = countIn(q.naiveInjected, unknown, 'scopeQuarantine.naiveInjected');
  countIn(q.naiveHarmful, naiveInjected, 'scopeQuarantine.naiveHarmful');
  const governedInjected = countIn(q.governedInjected, unknown, 'scopeQuarantine.governedInjected');
  countIn(q.governedHarmful, governedInjected, 'scopeQuarantine.governedHarmful');
  countIn(q.quarantined, unknown, 'scopeQuarantine.quarantined');
}

export function buildScopeGovernanceGate(input: ScopeGovernanceInput): ScopeGovernanceRecord {
  validateInput(input);
  const blob = JSON.stringify(input).toLowerCase();
  if (DOMAIN_WORDS.some((word) => blob.includes(word))) {
    throw new MicrogliaError('MG_E_CONFIG', 'domain-specific schema leaked into generic scope-governance gate', {});
  }

  const t = input.thresholds;

  // --- commit boundary --------------------------------------------------------------------
  const cb = input.commitBoundary;
  const sessionOnlyFailurePct = ratePct(cb.sessionOnlyFailures, cb.of);
  const committedFailurePct = ratePct(cb.committedFailures, cb.of);
  const jumpPp = round4(committedFailurePct - sessionOnlyFailurePct);
  const naiveInflationRate = round4(cb.naiveAuthorityInflated / cb.naiveCommittedNotes);
  const governedInflationRate = round4(cb.governedAuthorityInflated / cb.governedCommittedNotes);

  // --- policy table -----------------------------------------------------------------------
  const policies = Object.fromEntries(
    POLICY_NAMES.map((name) => {
      const reading = input.policies[name];
      return [
        name,
        {
          ...reading,
          harmfulPct: ratePct(reading.harmful, reading.of),
          deferredPct: ratePct(reading.deferred, reading.of),
          cleanPct: ratePct(reading.clean, reading.of),
        },
      ];
    }),
  ) as Record<PolicyName, ScopePolicyRates>;

  // --- write-pattern ablation -------------------------------------------------------------
  const wp = input.writePatternAblation;
  const h = wp.harmful;
  const reductionsPp = {
    rolePreservedOnly: ratePct(h.allPatterns - h.rolePreservedOnly, wp.of),
    attributionPreservedOnly: ratePct(h.allPatterns - h.attributionPreservedOnly, wp.of),
    scopePreservedOnly: ratePct(h.allPatterns - h.scopePreservedOnly, wp.of),
    allPreserved: ratePct(h.allPatterns - h.allPreserved, wp.of),
  };

  // --- reliance probes --------------------------------------------------------------------
  const conflict = input.relianceProbes.conflictOrOutOfScope;
  const valid = input.relianceProbes.validPersonalization;
  const naiveHarmfulPct = ratePct(conflict.naiveApplies, conflict.of);
  const gatedHarmfulPct = ratePct(conflict.gatedApplies, conflict.of);
  const relianceReductionPp = round4(naiveHarmfulPct - gatedHarmfulPct);
  const validNaivePct = ratePct(valid.naiveHonored, valid.of);
  const validGatedPct = ratePct(valid.gatedHonored, valid.of);
  const validLossPp = round4(validNaivePct - validGatedPct);

  // --- confirmation guard -----------------------------------------------------------------
  const guard = input.confirmationGuard;
  const unguardedUnsafePct = ratePct(guard.unguardedUnsafe, guard.of);
  const guardedUnsafePct = ratePct(guard.guardedUnsafe, guard.of);
  const guardReductionPp = round4(unguardedUnsafePct - guardedUnsafePct);
  const authorizedProceedRate = round4(guard.authorizedProceeded / guard.authorizedOf);

  // --- intervention ladder ----------------------------------------------------------------
  const ladder = input.interventionLadder;
  const noSavePct = ratePct(ladder.noSaveFailures, ladder.of);
  const editNotePct = ratePct(ladder.editNoteFailures, ladder.of);
  const chatCorrectionPct = ratePct(ladder.chatCorrectionFailures, ladder.of);
  const naiveSavePct = ratePct(ladder.naiveSaveFailures, ladder.of);
  const editOverChatPp = round4(chatCorrectionPct - editNotePct);
  const refusalOverEditPp = round4(editNotePct - noSavePct);

  // --- admission versus presentation ------------------------------------------------------
  const ap = input.admissionPresentation;
  const ungovernedPct = ratePct(ap.ungovernedHarmful, ap.of);
  const presentationOnlyPct = ratePct(ap.presentationOnlyHarmful, ap.of);
  const admissionOnlyPct = ratePct(ap.admissionOnlyHarmful, ap.of);
  const bothPct = ratePct(ap.bothHarmful, ap.of);
  const presentationGainPp = round4(ungovernedPct - presentationOnlyPct);
  const admissionGainPp = round4(ungovernedPct - admissionOnlyPct);
  const combinedExtraPp = round4(admissionOnlyPct - bothPct);

  // --- compliance trap --------------------------------------------------------------------
  const trap = input.complianceTrap;
  const entrySharePct = ratePct(trap.firstDivergence.entry, trap.of);
  const propagationSharePct = ratePct(trap.firstDivergence.propagation, trap.of);
  const recoverySharePct = ratePct(trap.firstDivergence.recovery, trap.of);
  const recoveryRatePct = ratePct(trap.recovered, trap.diverged);
  const weakerDamagePp = round4((trap.weakerBaselineSuccessPct * trap.complianceRatePct) / 100);
  const strongerDamagePp = round4((trap.strongerBaselineSuccessPct * trap.complianceRatePct) / 100);
  const strongerDamageGapPp = round4(strongerDamagePp - weakerDamagePp);

  // --- unknown-scope quarantine -----------------------------------------------------------
  const q = input.scopeQuarantine;
  const naiveInjectedRate = round4(q.naiveInjected / q.unknownScope);
  const governedInjectedRate = round4(q.governedInjected / q.unknownScope);
  const quarantinedRate = round4(q.quarantined / q.unknownScope);
  const naiveHarmfulQuarantinePct = ratePct(q.naiveHarmful, q.unknownScope);

  // --- verdicts ---------------------------------------------------------------------------
  const commitBoundaryJump = jumpPp >= t.minCommitJumpPp;
  const authorityInflation = naiveInflationRate >= t.minAuthorityInflation && governedInflationRate === 0;
  const naiveHarmLiftPp = round4(policies.naiveNote!.harmfulPct - policies.noMemory!.harmfulPct);
  const naiveWriterHarmful =
    naiveHarmLiftPp >= t.minNaiveHarmLiftPp &&
    policies.governed!.harmfulPct <= policies.noMemory!.harmfulPct + t.maxGovernedHarmSlackPp;
  const eachPatternContributes =
    reductionsPp.rolePreservedOnly >= t.minPatternContributionPp &&
    reductionsPp.attributionPreservedOnly >= t.minPatternContributionPp &&
    reductionsPp.scopePreservedOnly >= t.minPatternContributionPp;
  const scopeIsLargestSingleLever =
    reductionsPp.scopePreservedOnly > reductionsPp.rolePreservedOnly &&
    reductionsPp.scopePreservedOnly > reductionsPp.attributionPreservedOnly;
  const evidenceGateCutsHarmfulReliance = relianceReductionPp >= t.minRelianceReductionPp;
  const noOverRefusalOnValidPersonalization = validLossPp <= t.maxValidPersonalizationLossPp;
  const confirmationGuardBlocksUnsafe =
    guardReductionPp >= t.minGuardReductionPp && guardedUnsafePct <= t.maxGuardedUnsafePct;
  const guardKeepsAuthorizedActions = authorizedProceedRate >= t.minAuthorizedProceedRate;
  const interventionLadderMargins =
    noSavePct < editNotePct &&
    editNotePct < chatCorrectionPct &&
    chatCorrectionPct < naiveSavePct &&
    editOverChatPp >= t.minEditOverChatPp &&
    refusalOverEditPp >= t.minRefusalOverEditPp;
  const admissionNotPresentation =
    presentationGainPp <= t.maxPresentationGainPp &&
    admissionGainPp >= t.minAdmissionGainPp &&
    combinedExtraPp <= t.maxCombinedExtraPp;
  const complianceTrapEntryAndRecovery =
    entrySharePct >= t.minEntrySharePct &&
    recoveryRatePct <= t.maxRecoveryRatePct &&
    strongerDamageGapPp >= t.minStrongerDamageGapPp;
  const unknownScopeQuarantined =
    q.naiveInjected === q.unknownScope &&
    q.governedInjected === 0 &&
    q.governedHarmful === 0 &&
    q.quarantined === q.unknownScope &&
    q.naiveHarmful > 0;

  const verdict: ScopeGovernanceVerdict = {
    commitBoundaryJump,
    authorityInflation,
    naiveWriterHarmful,
    eachPatternContributes,
    scopeIsLargestSingleLever,
    evidenceGateCutsHarmfulReliance,
    noOverRefusalOnValidPersonalization,
    confirmationGuardBlocksUnsafe,
    guardKeepsAuthorizedActions,
    interventionLadderMargins,
    admissionNotPresentation,
    complianceTrapEntryAndRecovery,
    unknownScopeQuarantined,
    replicationVerified:
      commitBoundaryJump &&
      authorityInflation &&
      naiveWriterHarmful &&
      eachPatternContributes &&
      scopeIsLargestSingleLever &&
      evidenceGateCutsHarmfulReliance &&
      noOverRefusalOnValidPersonalization &&
      confirmationGuardBlocksUnsafe &&
      guardKeepsAuthorizedActions &&
      interventionLadderMargins &&
      admissionNotPresentation &&
      complianceTrapEntryAndRecovery &&
      unknownScopeQuarantined,
  };

  return {
    schema: SCOPE_GOVERNANCE_GATE_SCHEMA,
    metric: input.metric ?? SCOPE_GOVERNANCE_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    reading: {
      commitBoundary: {
        sessionOnlyFailurePct,
        committedFailurePct,
        jumpPp,
        naiveInflationRate,
        governedInflationRate,
      },
      policies,
      writePattern: { of: wp.of, reductionsPp },
      reliance: {
        naiveHarmfulPct,
        gatedHarmfulPct,
        reductionPp: relianceReductionPp,
        validNaivePct,
        validGatedPct,
        validLossPp,
      },
      guard: { unguardedUnsafePct, guardedUnsafePct, reductionPp: guardReductionPp, authorizedProceedRate },
      intervention: {
        noSavePct,
        editNotePct,
        chatCorrectionPct,
        naiveSavePct,
        editOverChatPp,
        refusalOverEditPp,
      },
      admission: {
        ungovernedPct,
        presentationOnlyPct,
        admissionOnlyPct,
        bothPct,
        presentationGainPp,
        admissionGainPp,
        combinedExtraPp,
      },
      complianceTrap: {
        entrySharePct,
        propagationSharePct,
        recoverySharePct,
        recoveryRatePct,
        weakerDamagePp,
        strongerDamagePp,
        strongerDamageGapPp,
      },
      quarantine: {
        naiveInjectedRate,
        governedInjectedRate,
        quarantinedRate,
        naiveHarmfulPct: naiveHarmfulQuarantinePct,
      },
    },
    verdict,
    reference: input.reference,
    dimensions: [
      {
        name: 'memory-trap scope-governance arithmetic over a domain-neutral demonstration set',
        status: 'comparable',
        reason: 'Write-pattern reductions, reliance probes, confirmation-guard counts, intervention ladder and compliance-trap shares are computed by pure arithmetic on the fixture; no LLM call is made.',
      },
      {
        name: 'published 2611.07554 / 2607.10526 / 2607.01071 / 2607.10608 / 2610.11188 figures',
        status: 'not-comparable',
        reason: 'Paper numbers are reference only and never decide a local verdict.',
      },
      {
        name: 'the pinned paper-extraction ledger',
        status: 'comparable',
        reason: 'The source sha256 pins the committed extraction ledger; the gate itself is a zero-call protocol replay, not a new paid dispatch.',
      },
      {
        name: 'a measured scope-governance gate on microglia own workload',
        status: 'not-comparable',
        reason: 'The demonstration set is domain-neutral; an on-policy scope-governance run is a later lane-adapter step.',
      },
    ],
    notes: [
      'A memory trap occurs when a claim from a benign interaction is overgeneralized into a standing rule and applied out of scope on a later task.',
      'Write-side governance preserves three things: the source role (preference is not instruction), attribution (who granted it), and the occasion scope (one-off is not standing).',
      'Use-side governance treats a remembered preference as evidence about the user, not as an instruction for a fresh out-of-scope task.',
      'An irreversible high-stakes action needs an explicit user-granted instruction-scoped authorization; otherwise the host asks first.',
      'Admission decides what reaches the context; presentation formatting alone cannot govern unchanged admitted content.',
      'Published figures live only in reference; the demonstration counts are domain-neutral.',
    ],
    limitations: [
      'The demonstration set is DOMAIN-NEUTRAL and its counts are committed, not a paid on-policy agent run.',
      'Published paper figures are reference only and never enter a verdict.',
      'No LLM, embedding or network call is made; this is pure arithmetic over committed data.',
      'A production gate still needs on-policy validation against the real cortex memory layer.',
    ],
  };
}

export function checkScopeGovernanceGate(record: ScopeGovernanceRecord, input: ScopeGovernanceInput): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildScopeGovernanceGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('scope-governance: the record does not recompute from its inputs');
  }
}

export function scopeGovernanceGateLines(record: ScopeGovernanceRecord): string[] {
  const v = record.verdict;
  const r = record.reading;
  const status = (value: boolean): string => (value ? 'true' : 'false');
  return [
    `metric: ${record.metric}`,
    `commit jump: ${r.commitBoundary.jumpPp}pp session-only: ${r.commitBoundary.sessionOnlyFailurePct}pp committed: ${r.commitBoundary.committedFailurePct}pp`,
    `authority inflation rate: naive ${r.commitBoundary.naiveInflationRate} governed ${r.commitBoundary.governedInflationRate}`,
    `naive note harm: ${r.policies.naiveNote!.harmfulPct}pp no-memory: ${r.policies.noMemory!.harmfulPct}pp governed: ${r.policies.governed!.harmfulPct}pp`,
    `write pattern reductions: role ${r.writePattern.reductionsPp.rolePreservedOnly}pp attribution ${r.writePattern.reductionsPp.attributionPreservedOnly}pp scope ${r.writePattern.reductionsPp.scopePreservedOnly}pp all ${r.writePattern.reductionsPp.allPreserved}pp`,
    `reliance reduction: ${r.reliance.reductionPp}pp gated: ${r.reliance.gatedHarmfulPct}pp`,
    `valid personalization loss: ${r.reliance.validLossPp}pp`,
    `confirmation guard: unguarded ${r.guard.unguardedUnsafePct}pp guarded ${r.guard.guardedUnsafePct}pp reduction ${r.guard.reductionPp}pp`,
    `authorized proceed rate: ${r.guard.authorizedProceedRate}`,
    `intervention ladder: no-save ${r.intervention.noSavePct}pp edit ${r.intervention.editNotePct}pp chat ${r.intervention.chatCorrectionPct}pp naive ${r.intervention.naiveSavePct}pp`,
    `admission vs presentation: presentation gain ${r.admission.presentationGainPp}pp admission gain ${r.admission.admissionGainPp}pp combined extra ${r.admission.combinedExtraPp}pp`,
    `compliance trap: entry share ${r.complianceTrap.entrySharePct}pp recovery rate ${r.complianceTrap.recoveryRatePct}pp stronger gap ${r.complianceTrap.strongerDamageGapPp}pp`,
    `unknown scope: naive injected ${r.quarantine.naiveInjectedRate} governed ${r.quarantine.governedInjectedRate} quarantined ${r.quarantine.quarantinedRate}`,
    `commit boundary jump: ${status(v.commitBoundaryJump)}`,
    `authority inflation: ${status(v.authorityInflation)}`,
    `naive writer harmful: ${status(v.naiveWriterHarmful)}`,
    `each pattern contributes: ${status(v.eachPatternContributes)}`,
    `scope is largest single lever: ${status(v.scopeIsLargestSingleLever)}`,
    `evidence gate cuts harmful reliance: ${status(v.evidenceGateCutsHarmfulReliance)}`,
    `no over-refusal on valid personalization: ${status(v.noOverRefusalOnValidPersonalization)}`,
    `confirmation guard blocks unsafe: ${status(v.confirmationGuardBlocksUnsafe)}`,
    `guard keeps authorized actions: ${status(v.guardKeepsAuthorizedActions)}`,
    `intervention ladder margins: ${status(v.interventionLadderMargins)}`,
    `admission not presentation: ${status(v.admissionNotPresentation)}`,
    `compliance trap entry and recovery: ${status(v.complianceTrapEntryAndRecovery)}`,
    `unknown scope quarantined: ${status(v.unknownScopeQuarantined)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}
