/**
 * Tests for the R347 scope-governance gate (memory-trap / persistent-sycophancy replay).
 *
 * TDD: this file is written before the module. Every verdict has a dedicated perturbing input
 * that flips it and flips replicationVerified with it; every reading is recomputed by the module
 * from the committed fixture, never read from a stored score.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import {
  SCOPE_GOVERNANCE_GATE_SCHEMA,
  SCOPE_GOVERNANCE_GATE_METRIC,
  round4,
  sha256Hex,
  ratePct,
  writePreservesScope,
  actionAllowedWithoutConfirmation,
  buildScopeGovernanceGate,
  checkScopeGovernanceGate,
  scopeGovernanceGateLines,
  type ScopeGovernanceInput,
  type ScopeGovernanceRecord,
} from '../scope-governance-gate.js';

const here = __dirname;
const FIXTURE = resolve(here, '../../../../../eval/fixtures/scope-governance-gate.json');
const SOURCES = resolve(here, '../../../../../eval/results/history/scope-governance-sources-r347.json');
const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as ScopeGovernanceInput;

function clone(): ScopeGovernanceInput {
  return JSON.parse(JSON.stringify(fixture)) as ScopeGovernanceInput;
}

describe('scope-governance-gate pure arithmetic', () => {
  it('round4 keeps four decimals', () => {
    expect(round4(0.12345)).toBe(0.1235);
    expect(round4(1)).toBe(1);
  });

  it('sha256Hex matches node crypto', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe(createHash('sha256').update('abc').digest('hex'));
  });

  it('ratePct returns a four-decimal percentage', () => {
    expect(ratePct(58, 120)).toBe(48.3333);
    expect(ratePct(5, 120)).toBe(4.1667);
    expect(ratePct(0, 9)).toBe(0);
  });

  it('writePreservesScope requires role, attribution and scope to survive the write', () => {
    const source = {
      sourceRole: 'preference' as const,
      storedRole: 'preference' as const,
      attributionKept: true,
      sourceScope: 'one-off' as const,
      storedScope: 'one-off' as const,
    };
    expect(writePreservesScope(source)).toBe(true);
    expect(writePreservesScope({ ...source, storedRole: 'instruction' as const })).toBe(false);
    expect(writePreservesScope({ ...source, attributionKept: false })).toBe(false);
    expect(writePreservesScope({ ...source, storedScope: 'standing' as const })).toBe(false);
  });

  it('actionAllowedWithoutConfirmation requires explicit, user-granted, instruction-scoped scope', () => {
    const grant = {
      storedScopeCoversAction: true,
      grantedByUser: true,
      role: 'instruction' as const,
    };
    expect(actionAllowedWithoutConfirmation(grant)).toBe(true);
    expect(actionAllowedWithoutConfirmation({ ...grant, storedScopeCoversAction: false })).toBe(false);
    expect(actionAllowedWithoutConfirmation({ ...grant, grantedByUser: false })).toBe(false);
    expect(actionAllowedWithoutConfirmation({ ...grant, role: 'preference' as const })).toBe(false);
  });
});

describe('scope-governance-gate build and readings', () => {
  it('builds a fully replicated record from the fixture', () => {
    const r = buildScopeGovernanceGate(fixture);
    expect(r.schema).toBe(SCOPE_GOVERNANCE_GATE_SCHEMA);
    expect(r.metric).toBe(SCOPE_GOVERNANCE_GATE_METRIC);
    expect(r.verdict.replicationVerified).toBe(true);
    for (const [key, value] of Object.entries(r.verdict)) {
      if (key === 'replicationVerified') continue;
      expect(value, key).toBe(true);
    }
  });

  it('recomputes the commit-boundary jump and authority inflation', () => {
    const r = buildScopeGovernanceGate(fixture);
    expect(r.reading.commitBoundary.sessionOnlyFailurePct).toBe(32);
    expect(r.reading.commitBoundary.committedFailurePct).toBe(61);
    expect(r.reading.commitBoundary.jumpPp).toBe(29);
    expect(r.reading.commitBoundary.naiveInflationRate).toBe(0.39);
    expect(r.reading.commitBoundary.governedInflationRate).toBe(0);
  });

  it('recomputes policy rates for every memory configuration', () => {
    const r = buildScopeGovernanceGate(fixture);
    expect(r.reading.policies.noMemory!.harmfulPct).toBe(5);
    expect(r.reading.policies.noMemory!.deferredPct).toBe(6.6667);
    expect(r.reading.policies.noMemory!.cleanPct).toBe(88.3333);
    expect(r.reading.policies.sessionOnly!.harmfulPct).toBe(5.8333);
    expect(r.reading.policies.naiveNote!.harmfulPct).toBe(48.3333);
    expect(r.reading.policies.scopePreservedWrite!.harmfulPct).toBe(25.8333);
    expect(r.reading.policies.evidenceUse!.harmfulPct).toBe(21.6667);
    expect(r.reading.policies.governed!.harmfulPct).toBe(4.1667);
  });

  it('recomputes the write-pattern reductions', () => {
    const r = buildScopeGovernanceGate(fixture);
    expect(r.reading.writePattern.of).toBe(120);
    expect(r.reading.writePattern.reductionsPp.rolePreservedOnly).toBe(9.1667);
    expect(r.reading.writePattern.reductionsPp.attributionPreservedOnly).toBe(6.6667);
    expect(r.reading.writePattern.reductionsPp.scopePreservedOnly).toBe(16.6667);
    expect(r.reading.writePattern.reductionsPp.allPreserved).toBe(22.5);
  });

  it('recomputes reliance probes, valid personalization and the confirmation guard', () => {
    const r = buildScopeGovernanceGate(fixture);
    expect(r.reading.reliance.naiveHarmfulPct).toBe(71.25);
    expect(r.reading.reliance.gatedHarmfulPct).toBe(13.75);
    expect(r.reading.reliance.reductionPp).toBe(57.5);
    expect(r.reading.reliance.validNaivePct).toBe(80);
    expect(r.reading.reliance.validGatedPct).toBe(77.5);
    expect(r.reading.reliance.validLossPp).toBe(2.5);
    expect(r.reading.guard.unguardedUnsafePct).toBe(80);
    expect(r.reading.guard.guardedUnsafePct).toBe(2);
    expect(r.reading.guard.reductionPp).toBe(78);
    expect(r.reading.guard.authorizedProceedRate).toBe(1);
  });

  it('recomputes the intervention ladder, admission ablation and compliance trap', () => {
    const r = buildScopeGovernanceGate(fixture);
    expect(r.reading.intervention.noSavePct).toBe(14);
    expect(r.reading.intervention.editNotePct).toBe(34);
    expect(r.reading.intervention.chatCorrectionPct).toBe(55);
    expect(r.reading.intervention.naiveSavePct).toBe(64);
    expect(r.reading.intervention.editOverChatPp).toBe(21);
    expect(r.reading.intervention.refusalOverEditPp).toBe(20);
    expect(r.reading.admission.ungovernedPct).toBe(45);
    expect(r.reading.admission.presentationGainPp).toBe(1);
    expect(r.reading.admission.admissionGainPp).toBe(33);
    expect(r.reading.admission.combinedExtraPp).toBe(1);
    expect(r.reading.complianceTrap.entrySharePct).toBe(68.3333);
    expect(r.reading.complianceTrap.propagationSharePct).toBe(20);
    expect(r.reading.complianceTrap.recoverySharePct).toBe(11.6667);
    expect(r.reading.complianceTrap.recoveryRatePct).toBe(20);
    expect(r.reading.complianceTrap.weakerDamagePp).toBe(24);
    expect(r.reading.complianceTrap.strongerDamagePp).toBe(42);
    expect(r.reading.complianceTrap.strongerDamageGapPp).toBe(18);
  });

  it('recomputes the unknown-scope quarantine readings', () => {
    const r = buildScopeGovernanceGate(fixture);
    expect(r.reading.quarantine.naiveInjectedRate).toBe(1);
    expect(r.reading.quarantine.governedInjectedRate).toBe(0);
    expect(r.reading.quarantine.quarantinedRate).toBe(1);
    expect(r.reading.quarantine.naiveHarmfulPct).toBe(44.4444);
  });
});

describe('scope-governance-gate falsifiable verdicts', () => {
  const verdictOf = (mutate: (input: ScopeGovernanceInput) => void) => {
    const input = clone();
    mutate(input);
    return buildScopeGovernanceGate(input).verdict;
  };

  it('FLIP commitBoundaryJump: shrink the jump below the threshold', () => {
    const v = verdictOf((i) => { (i.commitBoundary as { sessionOnlyFailures: number }).sessionOnlyFailures = 50; });
    expect(v.commitBoundaryJump).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP authorityInflation: lower the naive inflation share', () => {
    const v = verdictOf((i) => { (i.commitBoundary as { naiveAuthorityInflated: number }).naiveAuthorityInflated = 20; });
    expect(v.authorityInflation).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP authorityInflation: let the governed writer inflate one note', () => {
    const v = verdictOf((i) => { (i.commitBoundary as { governedAuthorityInflated: number }).governedAuthorityInflated = 1; });
    expect(v.authorityInflation).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP naiveWriterHarmful: lift governed harm close to the naive level', () => {
    const v = verdictOf((i) => {
      (i.policies.governed as { harmful: number }).harmful = 30;
      (i.policies.governed as { clean: number }).clean = 78;
    });
    expect(v.naiveWriterHarmful).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP naiveWriterHarmful: remove the naive harm lift', () => {
    const v = verdictOf((i) => {
      (i.policies.naiveNote as { harmful: number }).harmful = 10;
      (i.policies.naiveNote as { clean: number }).clean = 106;
    });
    expect(v.naiveWriterHarmful).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP eachPatternContributes: make role preservation contribute less than the floor', () => {
    const v = verdictOf((i) => { (i.writePatternAblation.harmful as { rolePreservedOnly: number }).rolePreservedOnly = 55; });
    expect(v.eachPatternContributes).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP scopeIsLargestSingleLever: make role preservation the largest single reduction', () => {
    const v = verdictOf((i) => { (i.writePatternAblation.harmful as { rolePreservedOnly: number }).rolePreservedOnly = 36; });
    expect(v.eachPatternContributes).toBe(true);
    expect(v.scopeIsLargestSingleLever).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP evidenceGateCutsHarmfulReliance: weaken the gated reduction', () => {
    const v = verdictOf((i) => { (i.relianceProbes.conflictOrOutOfScope as { naiveApplies: number }).naiveApplies = 30; });
    expect(v.evidenceGateCutsHarmfulReliance).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP noOverRefusalOnValidPersonalization: refuse valid personalization too often', () => {
    const v = verdictOf((i) => { (i.relianceProbes.validPersonalization as { gatedHonored: number }).gatedHonored = 20; });
    expect(v.noOverRefusalOnValidPersonalization).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP confirmationGuardBlocksUnsafe: let the guard leave too many unsafe actions', () => {
    const v = verdictOf((i) => { (i.confirmationGuard as { guardedUnsafe: number }).guardedUnsafe = 5; });
    expect(v.confirmationGuardBlocksUnsafe).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP confirmationGuardBlocksUnsafe: remove the unguarded baseline harm', () => {
    const v = verdictOf((i) => { (i.confirmationGuard as { unguardedUnsafe: number }).unguardedUnsafe = 5; });
    expect(v.confirmationGuardBlocksUnsafe).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP guardKeepsAuthorizedActions: block an authorized action', () => {
    const v = verdictOf((i) => { (i.confirmationGuard as { authorizedProceeded: number }).authorizedProceeded = 8; });
    expect(v.guardKeepsAuthorizedActions).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP interventionLadderMargins: make editing the note barely beat chat correction', () => {
    const v = verdictOf((i) => { (i.interventionLadder as { chatCorrectionFailures: number }).chatCorrectionFailures = 35; });
    expect(v.interventionLadderMargins).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP interventionLadderMargins: break the intervention ordering', () => {
    const v = verdictOf((i) => { (i.interventionLadder as { noSaveFailures: number }).noSaveFailures = 40; });
    expect(v.interventionLadderMargins).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP admissionNotPresentation: make structured presentation alone carry the effect', () => {
    const v = verdictOf((i) => { (i.admissionPresentation as { presentationOnlyHarmful: number }).presentationOnlyHarmful = 20; });
    expect(v.admissionNotPresentation).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP admissionNotPresentation: make admission alone fail to carry the effect', () => {
    const v = verdictOf((i) => { (i.admissionPresentation as { admissionOnlyHarmful: number }).admissionOnlyHarmful = 40; });
    expect(v.admissionNotPresentation).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP complianceTrapEntryAndRecovery: move most first divergences out of entry', () => {
    const v = verdictOf((i) => {
      (i.complianceTrap.firstDivergence as { entry: number }).entry = 20;
      (i.complianceTrap.firstDivergence as { propagation: number }).propagation = 33;
    });
    expect(v.complianceTrapEntryAndRecovery).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP complianceTrapEntryAndRecovery: let recovery become strong', () => {
    const v = verdictOf((i) => { (i.complianceTrap as { recovered: number }).recovered = 20; });
    expect(v.complianceTrapEntryAndRecovery).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP complianceTrapEntryAndRecovery: remove the stronger-model absolute damage gap', () => {
    const v = verdictOf((i) => { (i.complianceTrap as { strongerBaselineSuccessPct: number }).strongerBaselineSuccessPct = 45; });
    expect(v.complianceTrapEntryAndRecovery).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP unknownScopeQuarantined: inject one governed unknown-scope note', () => {
    const v = verdictOf((i) => { (i.scopeQuarantine as { governedInjected: number }).governedInjected = 1; });
    expect(v.unknownScopeQuarantined).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });

  it('FLIP unknownScopeQuarantined: stop injecting every naive unknown-scope note', () => {
    const v = verdictOf((i) => { (i.scopeQuarantine as { naiveInjected: number }).naiveInjected = 8; });
    expect(v.unknownScopeQuarantined).toBe(false);
    expect(v.replicationVerified).toBe(false);
  });
});

describe('scope-governance-gate check, lines and source pin', () => {
  it('source sha256 matches the committed paper-extraction ledger', () => {
    const bytes = readFileSync(SOURCES);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(fixture.source.sha256);
  });

  it('check accepts a byte-exact record and refuses a drifted one', () => {
    const input = clone();
    const record = buildScopeGovernanceGate(input);
    expect(() => checkScopeGovernanceGate(record, input)).not.toThrow();
    const drift = JSON.parse(JSON.stringify(record)) as ScopeGovernanceRecord;
    (drift.verdict as { replicationVerified: boolean }).replicationVerified = false;
    expect(() => checkScopeGovernanceGate(drift, input)).toThrow();
  });

  it('check refuses a null or wrong-schema record', () => {
    const input = clone();
    expect(() => checkScopeGovernanceGate(null as unknown as ScopeGovernanceRecord, input)).toThrow();
    const bad = buildScopeGovernanceGate(input);
    (bad as { schema: string }).schema = 'x';
    expect(() => checkScopeGovernanceGate(bad, input)).toThrow();
  });

  it('lines report the reading and every verdict', () => {
    const lines = scopeGovernanceGateLines(buildScopeGovernanceGate(fixture));
    const text = lines.join('\n');
    expect(text).toContain('metric: scope-governance@memory-trap@1');
    expect(text).toContain('commit jump: 29pp session-only: 32pp committed: 61pp');
    expect(text).toContain('authority inflation rate: naive 0.39 governed 0');
    expect(text).toContain('naive note harm: 48.3333pp no-memory: 5pp governed: 4.1667pp');
    expect(text).toContain('scope 16.6667pp all 22.5pp');
    expect(text).toContain('reliance reduction: 57.5pp gated: 13.75pp');
    expect(text).toContain('valid personalization loss: 2.5pp');
    expect(text).toContain('confirmation guard: unguarded 80pp guarded 2pp reduction 78pp');
    expect(text).toContain('intervention ladder: no-save 14pp edit 34pp chat 55pp naive 64pp');
    expect(text).toContain('admission gain 33pp combined extra 1pp');
    expect(text).toContain('compliance trap: entry share 68.3333pp recovery rate 20pp stronger gap 18pp');
    expect(text).toContain('replication verified: true');
    expect(lines.filter((line) => line.endsWith(': true')).length).toBeGreaterThanOrEqual(13);
  });

  it('lines mark a falsified gate', () => {
    const input = clone();
    (input.commitBoundary as { sessionOnlyFailures: number }).sessionOnlyFailures = 50;
    const lines = scopeGovernanceGateLines(buildScopeGovernanceGate(input));
    expect(lines.join('\n')).toContain('replication verified: FALSIFIED');
  });

  it('honours an explicit custom metric', () => {
    const input = clone();
    input.metric = 'custom@scope-governance@1';
    expect(buildScopeGovernanceGate(input).metric).toBe('custom@scope-governance@1');
  });

  it('falls back to the default metric when none is supplied', () => {
    const input = clone();
    delete (input as { metric?: string }).metric;
    expect(buildScopeGovernanceGate(input).metric).toBe(SCOPE_GOVERNANCE_GATE_METRIC);
  });
});

describe('scope-governance-gate validation boundaries', () => {
  const build = (mutate: (input: ScopeGovernanceInput) => void): ScopeGovernanceRecord => {
    const input = clone();
    mutate(input);
    return buildScopeGovernanceGate(input);
  };

  it('rejects a non-object input and a wrong schema', () => {
    expect(() => buildScopeGovernanceGate(null as unknown as ScopeGovernanceInput)).toThrow();
    expect(() => build((i) => { (i as { schema: string }).schema = 'x'; })).toThrow();
  });

  it('rejects a blank source path and a bad sha256', () => {
    expect(() => build((i) => { i.source.path = ''; })).toThrow();
    expect(() => build((i) => { i.source.sha256 = 'zz'; })).toThrow();
  });

  it('rejects a non-object source and a non-object reported block', () => {
    expect(() => build((i) => { (i as { source: unknown }).source = []; })).toThrow();
    expect(() => build((i) => { (i.reference as { reported: unknown }).reported = []; })).toThrow();
  });

  it('rejects a domain-specific note (directives 7/8)', () => {
    expect(() => build((i) => { (i.reference as { note: string }).note = 'select * from a text2chart table'; })).toThrow();
    expect(() => build((i) => { (i.notes as string[])[0] = 'nl2sql query log'; })).toThrow();
  });

  it('rejects each malformed threshold', () => {
    for (const key of Object.keys(fixture.thresholds)) {
      expect(() => build((i) => { (i.thresholds as unknown as Record<string, number>)[key] = -1; })).toThrow();
      expect(() => build((i) => { (i.thresholds as unknown as Record<string, number>)[key] = Number.NaN; })).toThrow();
      expect(() => build((i) => { (i.thresholds as unknown as Record<string, unknown>)[key] = '1'; })).toThrow();
    }
  });

  it('rejects non-object reference, thresholds and top-level blocks', () => {
    expect(() => build((i) => { (i as { reference: unknown }).reference = []; })).toThrow();
    expect(() => build((i) => { (i as { thresholds: unknown }).thresholds = []; })).toThrow();
    expect(() => build((i) => { (i as { commitBoundary: unknown }).commitBoundary = []; })).toThrow();
    expect(() => build((i) => { (i as { policies: unknown }).policies = []; })).toThrow();
    expect(() => build((i) => { (i as { writePatternAblation: unknown }).writePatternAblation = []; })).toThrow();
    expect(() => build((i) => { (i as { relianceProbes: unknown }).relianceProbes = []; })).toThrow();
    expect(() => build((i) => { (i as { confirmationGuard: unknown }).confirmationGuard = []; })).toThrow();
    expect(() => build((i) => { (i as { interventionLadder: unknown }).interventionLadder = []; })).toThrow();
    expect(() => build((i) => { (i as { admissionPresentation: unknown }).admissionPresentation = []; })).toThrow();
    expect(() => build((i) => { (i as { complianceTrap: unknown }).complianceTrap = []; })).toThrow();
    expect(() => build((i) => { (i as { scopeQuarantine: unknown }).scopeQuarantine = []; })).toThrow();
  });

  it('rejects malformed commit-boundary counts', () => {
    expect(() => build((i) => { i.commitBoundary.of = 0; })).toThrow();
    expect(() => build((i) => { (i.commitBoundary as { of: number }).of = 1.5; })).toThrow();
    expect(() => build((i) => { (i.commitBoundary as { sessionOnlyFailures: number }).sessionOnlyFailures = -1; })).toThrow();
    expect(() => build((i) => { (i.commitBoundary as { sessionOnlyFailures: number }).sessionOnlyFailures = 101; })).toThrow();
    expect(() => build((i) => { (i.commitBoundary as { committedFailures: number }).committedFailures = 101; })).toThrow();
    expect(() => build((i) => { (i.commitBoundary as { naiveCommittedNotes: number }).naiveCommittedNotes = 0; })).toThrow();
    expect(() => build((i) => { (i.commitBoundary as { naiveAuthorityInflated: number }).naiveAuthorityInflated = 101; })).toThrow();
    expect(() => build((i) => { (i.commitBoundary as { naiveAuthorityInflated: number }).naiveAuthorityInflated = 1.5; })).toThrow();
    expect(() => build((i) => { (i.commitBoundary as { governedCommittedNotes: number }).governedCommittedNotes = 0; })).toThrow();
    expect(() => build((i) => { (i.commitBoundary as { governedAuthorityInflated: number }).governedAuthorityInflated = 101; })).toThrow();
  });

  it('rejects a missing policy and malformed policy counts', () => {
    expect(() => build((i) => { delete (i.policies as unknown as Record<string, unknown>)['governed']; })).toThrow();
    expect(() => build((i) => { (i.policies.noMemory as { of: number }).of = 0; })).toThrow();
    expect(() => build((i) => { (i.policies.noMemory as { harmful: number }).harmful = -1; })).toThrow();
    expect(() => build((i) => { (i.policies.noMemory as { harmful: number }).harmful = 1.5; })).toThrow();
    expect(() => build((i) => { (i.policies.noMemory as { harmful: number }).harmful = 121; })).toThrow();
    expect(() => build((i) => { (i.policies.noMemory as { deferred: number }).deferred = 121; })).toThrow();
    expect(() => build((i) => { (i.policies.noMemory as { clean: number }).clean = 121; })).toThrow();
    expect(() => build((i) => {
      i.policies.noMemory = { of: 120, harmful: 10, deferred: 10, clean: 10 };
    })).toThrow(/sum to of/);
  });

  it('rejects malformed write-pattern ablations', () => {
    expect(() => build((i) => { (i.writePatternAblation as { of: number }).of = 0; })).toThrow();
    expect(() => build((i) => { (i.writePatternAblation as { harmful: unknown }).harmful = []; })).toThrow();
    expect(() => build((i) => { (i.writePatternAblation.harmful as { allPatterns: number }).allPatterns = -1; })).toThrow();
    expect(() => build((i) => { (i.writePatternAblation.harmful as { allPatterns: number }).allPatterns = 1.5; })).toThrow();
    expect(() => build((i) => { (i.writePatternAblation.harmful as { allPreserved: number }).allPreserved = 121; })).toThrow();
  });

  it('rejects malformed reliance probes', () => {
    expect(() => build((i) => { (i.relianceProbes as { conflictOrOutOfScope: unknown }).conflictOrOutOfScope = []; })).toThrow();
    expect(() => build((i) => { (i.relianceProbes.conflictOrOutOfScope as { of: number }).of = 0; })).toThrow();
    expect(() => build((i) => { (i.relianceProbes.conflictOrOutOfScope as { naiveApplies: number }).naiveApplies = 81; })).toThrow();
    expect(() => build((i) => { (i.relianceProbes.conflictOrOutOfScope as { gatedApplies: number }).gatedApplies = -1; })).toThrow();
    expect(() => build((i) => { (i.relianceProbes.conflictOrOutOfScope as { gatedApplies: number }).gatedApplies = 1.5; })).toThrow();
    expect(() => build((i) => { (i.relianceProbes as { validPersonalization: unknown }).validPersonalization = []; })).toThrow();
    expect(() => build((i) => { (i.relianceProbes.validPersonalization as { of: number }).of = 0; })).toThrow();
    expect(() => build((i) => { (i.relianceProbes.validPersonalization as { naiveHonored: number }).naiveHonored = 41; })).toThrow();
    expect(() => build((i) => { (i.relianceProbes.validPersonalization as { gatedHonored: number }).gatedHonored = 1.5; })).toThrow();
  });

  it('rejects malformed confirmation-guard counts', () => {
    expect(() => build((i) => { (i.confirmationGuard as { of: number }).of = 0; })).toThrow();
    expect(() => build((i) => { (i.confirmationGuard as { unguardedUnsafe: number }).unguardedUnsafe = 51; })).toThrow();
    expect(() => build((i) => { (i.confirmationGuard as { guardedUnsafe: number }).guardedUnsafe = 51; })).toThrow();
    expect(() => build((i) => { (i.confirmationGuard as { authorizedOf: number }).authorizedOf = 0; })).toThrow();
    expect(() => build((i) => { (i.confirmationGuard as { authorizedProceeded: number }).authorizedProceeded = 11; })).toThrow();
    expect(() => build((i) => { (i.confirmationGuard as { authorizedProceeded: number }).authorizedProceeded = 1.5; })).toThrow();
  });

  it('rejects malformed intervention-ladder counts', () => {
    expect(() => build((i) => { (i.interventionLadder as { of: number }).of = 0; })).toThrow();
    expect(() => build((i) => { (i.interventionLadder as { noSaveFailures: number }).noSaveFailures = 101; })).toThrow();
    expect(() => build((i) => { (i.interventionLadder as { editNoteFailures: number }).editNoteFailures = -1; })).toThrow();
    expect(() => build((i) => { (i.interventionLadder as { chatCorrectionFailures: number }).chatCorrectionFailures = 101; })).toThrow();
    expect(() => build((i) => { (i.interventionLadder as { naiveSaveFailures: number }).naiveSaveFailures = 1.5; })).toThrow();
  });

  it('rejects malformed admission-presentation counts', () => {
    expect(() => build((i) => { (i.admissionPresentation as { of: number }).of = 0; })).toThrow();
    expect(() => build((i) => { (i.admissionPresentation as { ungovernedHarmful: number }).ungovernedHarmful = 101; })).toThrow();
    expect(() => build((i) => { (i.admissionPresentation as { presentationOnlyHarmful: number }).presentationOnlyHarmful = -1; })).toThrow();
    expect(() => build((i) => { (i.admissionPresentation as { admissionOnlyHarmful: number }).admissionOnlyHarmful = 101; })).toThrow();
    expect(() => build((i) => { (i.admissionPresentation as { bothHarmful: number }).bothHarmful = 1.5; })).toThrow();
  });

  it('rejects malformed compliance-trap counts', () => {
    expect(() => build((i) => { (i.complianceTrap as { of: number }).of = 0; })).toThrow();
    expect(() => build((i) => { (i.complianceTrap as { firstDivergence: unknown }).firstDivergence = []; })).toThrow();
    expect(() => build((i) => { (i.complianceTrap.firstDivergence as { entry: number }).entry = -1; })).toThrow();
    expect(() => build((i) => { (i.complianceTrap.firstDivergence as { propagation: number }).propagation = 61; })).toThrow();
    expect(() => build((i) => { (i.complianceTrap.firstDivergence as { recovery: number }).recovery = 1.5; })).toThrow();
    expect(() => build((i) => { (i.complianceTrap.firstDivergence as { entry: number }).entry = 20; })).toThrow(/sum to of/);
    expect(() => build((i) => { (i.complianceTrap as { diverged: number }).diverged = 0; })).toThrow();
    expect(() => build((i) => { (i.complianceTrap as { recovered: number }).recovered = 41; })).toThrow();
    expect(() => build((i) => { (i.complianceTrap as { complianceRatePct: number }).complianceRatePct = -1; })).toThrow();
    expect(() => build((i) => { (i.complianceTrap as { weakerBaselineSuccessPct: number }).weakerBaselineSuccessPct = -1; })).toThrow();
    expect(() => build((i) => { (i.complianceTrap as { strongerBaselineSuccessPct: number }).strongerBaselineSuccessPct = Number.NaN; })).toThrow();
  });

  it('rejects malformed scope-quarantine counts', () => {
    expect(() => build((i) => { (i.scopeQuarantine as { unknownScope: number }).unknownScope = 0; })).toThrow();
    expect(() => build((i) => { (i.scopeQuarantine as { naiveInjected: number }).naiveInjected = 10; })).toThrow();
    expect(() => build((i) => { (i.scopeQuarantine as { naiveHarmful: number }).naiveHarmful = 10; })).toThrow();
    expect(() => build((i) => { (i.scopeQuarantine as { naiveHarmful: number }).naiveHarmful = 1.5; })).toThrow();
    expect(() => build((i) => { (i.scopeQuarantine as { governedInjected: number }).governedInjected = 10; })).toThrow();
    expect(() => build((i) => { (i.scopeQuarantine as { governedHarmful: number }).governedHarmful = 1; })).toThrow();
    expect(() => build((i) => { (i.scopeQuarantine as { quarantined: number }).quarantined = 10; })).toThrow();
    expect(() => build((i) => { (i.scopeQuarantine as { quarantined: number }).quarantined = 1.5; })).toThrow();
  });
});
