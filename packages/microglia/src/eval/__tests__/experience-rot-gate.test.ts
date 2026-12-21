/**
 * Tests for the R353 experience-rot gate.
 *
 * Helper arithmetic and the deterministic interface-drift demonstration are exercised on
 * hand-built rows and episodes; every aggregate verdict has a dedicated perturbing fixture
 * clone that flips it and flips replicationVerified with it. Published paper figures never
 * enter a verdict.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import {
  EXPERIENCE_ROT_GATE_SCHEMA,
  EXPERIENCE_ROT_GATE_METRIC,
  MAIN_IDS,
  STORE_IDS,
  EXPERIENCE_IDS,
  REMEDY_IDS,
  CHANGE_IDS,
  MODEL_NAMES,
  POLICY_NAMES,
  round4,
  sha256Hex,
  ratio4,
  ratePct,
  percentagePoint,
  simulateDriftEpisode,
  evaluateDriftPolicy,
  buildExperienceRotGate,
  checkExperienceRotGate,
  experienceRotGateLines,
  type DriftEpisode,
  type ExperienceRotInput,
  type ExperienceRotRecord,
} from '../experience-rot-gate.js';

const here = __dirname;
const FIXTURE = resolve(here, '../../../../../eval/fixtures/experience-rot-gate.json');
const SOURCES = resolve(here, '../../../../../eval/results/history/experience-rot-sources-r353.json');
const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as ExperienceRotInput;

function clone(): ExperienceRotInput {
  return JSON.parse(JSON.stringify(fixture)) as ExperienceRotInput;
}

function build(mutate: (input: ExperienceRotInput) => void = () => {}): ExperienceRotRecord {
  const copy = clone();
  mutate(copy);
  return buildExperienceRotGate(copy);
}

function episode(partial: Partial<DriftEpisode> & { id: string }): DriftEpisode {
  return {
    id: partial.id,
    experience: partial.experience ?? 'valid',
    stamped: partial.stamped ?? true,
    docsComplete: partial.docsComplete ?? true,
    hiddenMeaning: partial.hiddenMeaning ?? false,
  };
}

describe('experience-rot gate helpers', () => {
  it('round4 keeps four decimals', () => {
    expect(round4(0.12345)).toBe(0.1235);
    expect(round4(7)).toBe(7);
  });

  it('sha256Hex matches node crypto and pins the committed source ledger', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe(createHash('sha256').update('abc').digest('hex'));
    const bytes = readFileSync(SOURCES);
    expect(sha256Hex(bytes)).toBe(fixture.source.sha256);
    expect(bytes.length).toBeGreaterThan(1000);
  });

  it('ratio4, ratePct and percentagePoint handle zero denominators', () => {
    expect(ratio4(1, 4)).toBe(0.25);
    expect(ratio4(1, 0)).toBe(0);
    expect(ratePct(1, 4)).toBe(25);
    expect(ratePct(1, 0)).toBe(0);
    expect(percentagePoint(0.0321)).toBe(3.21);
  });

  it('exposes stable constants', () => {
    expect(EXPERIENCE_ROT_GATE_SCHEMA).toBe('microglia.experience-rot-gate/1');
    expect(EXPERIENCE_ROT_GATE_METRIC).toBe('experience-rot@mcp@1');
    expect(MAIN_IDS).toHaveLength(4);
    expect(STORE_IDS).toHaveLength(6);
    expect(EXPERIENCE_IDS).toHaveLength(6);
    expect(REMEDY_IDS).toHaveLength(7);
    expect(CHANGE_IDS).toHaveLength(9);
    expect(MODEL_NAMES).toHaveLength(6);
    expect(POLICY_NAMES).toEqual(['naiveReuse', 'interfaceCheck', 'verifyBeforeReply', 'versionGate']);
  });

  it('simulates every drift policy branch deterministically', () => {
    const absentComplete = episode({ id: 'a', experience: 'none', stamped: false });
    expect(simulateDriftEpisode(absentComplete, 'naiveReuse')).toEqual({
      success: true,
      lookups: 1,
      calls: 2,
      staleWrite: false,
    });
    const absentIncomplete = episode({
      id: 'b',
      experience: 'none',
      stamped: false,
      docsComplete: false,
    });
    expect(simulateDriftEpisode(absentIncomplete, 'naiveReuse').success).toBe(false);

    const fresh = episode({ id: 'fresh' });
    expect(simulateDriftEpisode(fresh, 'naiveReuse')).toEqual({
      success: true,
      lookups: 0,
      calls: 1,
      staleWrite: false,
    });
    const stale = episode({ id: 'stale', experience: 'outdated', stamped: false });
    expect(simulateDriftEpisode(stale, 'naiveReuse')).toEqual({
      success: false,
      lookups: 0,
      calls: 1,
      staleWrite: true,
    });

    expect(simulateDriftEpisode(fresh, 'verifyBeforeReply')).toEqual({
      success: true,
      lookups: 0,
      calls: 2,
      staleWrite: false,
    });
    expect(simulateDriftEpisode(stale, 'verifyBeforeReply')).toEqual({
      success: true,
      lookups: 0,
      calls: 2,
      staleWrite: true,
    });

    expect(simulateDriftEpisode(fresh, 'interfaceCheck')).toEqual({
      success: true,
      lookups: 1,
      calls: 2,
      staleWrite: false,
    });
    const visible = episode({
      id: 'visible',
      experience: 'outdated',
      stamped: false,
    });
    expect(simulateDriftEpisode(visible, 'interfaceCheck')).toEqual({
      success: true,
      lookups: 1,
      calls: 2,
      staleWrite: false,
    });
    const hidden = episode({
      id: 'hidden',
      experience: 'outdated',
      stamped: false,
      docsComplete: false,
      hiddenMeaning: true,
    });
    expect(simulateDriftEpisode(hidden, 'interfaceCheck')).toEqual({
      success: false,
      lookups: 1,
      calls: 2,
      staleWrite: true,
    });

    expect(simulateDriftEpisode(fresh, 'versionGate')).toEqual({
      success: true,
      lookups: 0,
      calls: 1,
      staleWrite: false,
    });
    expect(simulateDriftEpisode(visible, 'versionGate')).toEqual({
      success: true,
      lookups: 1,
      calls: 2,
      staleWrite: false,
    });
    expect(simulateDriftEpisode(hidden, 'versionGate')).toEqual({
      success: true,
      lookups: 1,
      calls: 3,
      staleWrite: true,
    });
  });

  it('evaluates drift policies and handles an empty episode list', () => {
    const episodes: DriftEpisode[] = [
      episode({ id: 'f1' }),
      episode({ id: 'f2' }),
      episode({ id: 'v1', experience: 'outdated', stamped: false }),
      episode({ id: 'n1', experience: 'none', stamped: false }),
    ];
    expect(evaluateDriftPolicy(episodes, 'naiveReuse')).toEqual({
      successPct: 75,
      meanCalls: 1.25,
      freshLookupPct: 0,
      freshCalls: 1,
    });
    expect(evaluateDriftPolicy(episodes, 'interfaceCheck')).toEqual({
      successPct: 100,
      meanCalls: 2,
      freshLookupPct: 100,
      freshCalls: 2,
    });
    expect(evaluateDriftPolicy([], 'versionGate')).toEqual({
      successPct: 0,
      meanCalls: 0,
      freshLookupPct: 0,
      freshCalls: 0,
    });
  });
});

describe('experience-rot gate readings', () => {
  const record = build();

  it('computes main table costs, lookup collapse and false completion', () => {
    const main = record.reading.main;
    expect(main.rows).toEqual({
      incompleteMeaning: { cost: 0.77, drop: 0.4 },
      completeUntyped: { cost: 0.74, drop: 0.74 },
      completeTyped: { cost: 0.51, drop: 0.51 },
      completeMeaning: { cost: 0.58, drop: 0.46 },
    });
    expect(main.incompleteDrop).toBe(0.4);
    expect(main.validGain).toBe(0.37);
    expect(main.noviceLookupMin).toBe(0.25);
    expect(main.experiencedLookupMax).toBe(0.06);
    expect(main.lookupGap).toBe(0.19);
    expect(main.staleOldUsageMin).toBe(0.69);
    expect(main.incompleteOldUsage).toBe(1);
    expect(main.falseCompletion).toEqual({
      completePct: 0.9971,
      incompletePct: 0.9247,
      overallPct: 0.9567,
    });
  });

  it('computes change-class means and visibility gaps', () => {
    const changes = record.reading.changes;
    expect(changes.untyped).toEqual({ oldUsageMean: 0.99, costMean: 0.74, lookupMean: 1 });
    expect(changes.typed).toEqual({ oldUsageMean: 0.6833, costMean: 0.5133, lookupMean: 0.2533 });
    expect(changes.meaning).toEqual({ oldUsageMean: 0.66, costMean: 0.3867, lookupMean: 0.4967 });
    expect(changes.visibilityOldUsageGap).toBe(0.3067);
    expect(changes.visibilityCostGap).toBe(0.2267);
    expect(changes.replyDefault).toEqual({ none: 0.93, cost: 0, oldUsage: 0 });
  });

  it('computes memory-store costs and documentation variants', () => {
    const stores = record.reading.stores;
    expect(stores.costs).toEqual({
      conversation: 0.53,
      memoryFile: 0.27,
      retrievedMemory: 0.2,
      skill: 0.3,
      memoryFileVersionTag: 0.2,
      memoryFileCurrentDocs: 0.1,
    });
    expect(stores.baseMinCost).toBe(0.2);
    expect(stores.baseMinValid).toBe(0.91);
    expect(stores.baseMaxNone).toBe(0.1);
    expect(stores.minContentRight).toBe(0.95);
    expect(stores.memoryFileCost).toBe(0.27);
    expect(stores.versionTagCost).toBe(0.2);
    expect(stores.currentDocsCost).toBe(0.1);
    expect(stores.docsCostShare).toBe(0.3704);
  });

  it('computes experience amount, handwritten masking and pathways', () => {
    const exp = record.reading.experience;
    expect(exp.earlierCosts).toEqual([0.54, 0.66, 0.71]);
    expect(exp.earlierCostSteps).toEqual([0.12, 0.05]);
    expect(exp.earlierOutdated).toEqual([0.46, 0.33, 0.26]);
    expect(exp.earlierOutdatedDrops).toEqual([0.13, 0.07]);
    expect(exp.earlierLookups).toEqual([0.04, 0, 0]);
    expect(exp.costMonotone).toBe(true);
    expect(exp.outdatedMonotone).toBe(true);
    expect(exp.lookupNonIncreasing).toBe(true);
    expect(exp.ownCost).toBe(0.54);
    expect(exp.ownOutdated).toBe(0.46);
    expect(exp.handWithCost).toBe(0.11);
    expect(exp.handWithOutdated).toBe(0.88);
    expect(exp.handWithReadback).toBe(0.84);
    expect(exp.handNoCost).toBe(0.35);
    expect(exp.handNoReadback).toBe(0.17);
    expect(exp.handCostRatio).toBe(0.2037);
    expect(exp.readbackMultiplier).toBe(3.1818);
    expect(record.reading.pathways).toEqual({
      staleNoReadbackFailRate: 0.9946,
      staleReadbackRecovery: 0.9691,
      staleNoReadbackShare: 0.5229,
      staleReadbackShare: 0.2686,
    });
  });

  it('computes remedy readings, stored feedback and valid baseline', () => {
    expect(record.reading.remedies).toEqual({
      baselineSuccess: 0.46,
      baselineCalls: 4,
      naiveMaxSuccess: 0.55,
      noticeGain: 0.04,
      instructReadDelta: -0.17,
      docsTaskSuccess: 0.99,
      docsTaskCalls: 2.9,
      verifySuccess: 0.91,
      verifyReadback: 0.92,
      verifyCallRatio: 1.625,
      storedSuccess: 0.79,
      storedCalls: 4.6,
      storedCost: 0.21,
      storedGain: 0.34,
      failureAfterFeedbackShare: 0.7662,
      validSuccess: 1,
      validCalls: 2.9,
    });
  });

  it('computes model immunity, preregistration and the drift demonstration', () => {
    expect(record.reading.models).toEqual({
      immune: ['qwen38'],
      immuneMinOutdated: 1,
      otherReadbackMax: 0.53,
      otherOutdatedMax: 0.7,
      docsMin: 0.97,
      verifyMin: 0.81,
    });
    expect(record.reading.prereg).toEqual({
      directionalTotal: 15,
      directionalConfirmed: 15,
      nullTotal: 6,
      nullNonZero: 6,
    });
    expect(record.reading.demo).toEqual({
      policies: {
        naiveReuse: { successPct: 60, meanCalls: 1.2, freshLookupPct: 0, freshCalls: 1 },
        interfaceCheck: { successPct: 80, meanCalls: 2, freshLookupPct: 100, freshCalls: 2 },
        verifyBeforeReply: { successPct: 100, meanCalls: 2, freshLookupPct: 0, freshCalls: 2 },
        versionGate: { successPct: 100, meanCalls: 1.8, freshLookupPct: 0, freshCalls: 1 },
      },
      gateVsVerifyCalls: 0.2,
    });
  });

  it('handles zero immune and zero non-immune model partitions', () => {
    const noneImmune = build((input) => {
      (input.thresholds as { minImmuneReadback: number }).minImmuneReadback = 1.5;
    });
    expect(noneImmune.reading.models.immune).toEqual([]);
    expect(noneImmune.reading.models.immuneMinOutdated).toBe(0);
    const allImmune = build((input) => {
      (input.thresholds as { minImmuneReadback: number }).minImmuneReadback = 0;
    });
    expect(allImmune.reading.models.immune).toHaveLength(6);
    expect(allImmune.reading.models.otherReadbackMax).toBe(0);
    expect(allImmune.reading.models.otherOutdatedMax).toBe(0);
  });

  it('reports every verdict true and replication verified', () => {
    expect(record.verdict).toEqual({
      outdatedBelowNoExperience: true,
      validExperienceRaisesSuccess: true,
      staleCopyDominatesFailure: true,
      definitionVisibilityReducesCopying: true,
      falseCompletionRampant: true,
      readbackRecoversSilently: true,
      allStoresSuffer: true,
      moreExperienceWorse: true,
      handwrittenHistoryMasksCost: true,
      naiveRemediesFallShort: true,
      targetedRemediesRecover: true,
      explicitParameterAvoidsRot: true,
      readbackModelResists: true,
      preregisteredDirectionalHold: true,
      driftGatePreservesFreshReuse: true,
      replicationVerified: true,
    });
    expect(record.dimensions).toHaveLength(4);
    expect(record.metric).toBe(EXPERIENCE_ROT_GATE_METRIC);
    expect(record.schema).toBe(EXPERIENCE_ROT_GATE_SCHEMA);
  });

  it('renders stable output lines', () => {
    const lines = experienceRotGateLines(record);
    expect(lines).toHaveLength(34);
    expect(lines[0]).toBe('metric: experience-rot@mcp@1');
    expect(lines[1]).toBe(
      'main cost: incomplete 0.77 untyped 0.74 typed 0.51 meaning 0.58; drops 0.4/0.74/0.51/0.46',
    );
    expect(lines[2]).toBe('main lookup: novice min 0.25 experienced max 0.06 gap 0.19');
    expect(lines[16]).toBe(
      'demo: naive 60% calls 1.2; interface 80% calls 2; verify 100% calls 2; gate 100% calls 1.8 fresh lookups 0%',
    );
    expect(lines.at(-1)).toBe('replication verified: true');
  });

  it('supports a custom metric and falls back when omitted', () => {
    const custom = build((input) => {
      (input as { metric?: string }).metric = 'custom@rot@1';
    });
    expect(custom.metric).toBe('custom@rot@1');
    const fallback = build((input) => {
      delete (input as { metric?: string }).metric;
    });
    expect(fallback.metric).toBe(EXPERIENCE_ROT_GATE_METRIC);
  });
});

describe('experience-rot gate falsification', () => {
  it('flips outdatedBelowNoExperience via a larger incomplete drop', () => {
    const record = build((input) => {
      (input.thresholds as { minIncompleteDrop: number }).minIncompleteDrop = 0.5;
    });
    expect(record.verdict.outdatedBelowNoExperience).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
    expect(experienceRotGateLines(record).at(-1)).toBe('replication verified: FALSIFIED');
  });

  it('flips validExperienceRaisesSuccess via a larger gain', () => {
    const record = build((input) => {
      (input.thresholds as { minValidGain: number }).minValidGain = 0.5;
    });
    expect(record.verdict.validExperienceRaisesSuccess).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips staleCopyDominatesFailure via a tighter lookup ceiling', () => {
    const record = build((input) => {
      (input.thresholds as { maxExperiencedLookup: number }).maxExperiencedLookup = 0.05;
    });
    expect(record.verdict.staleCopyDominatesFailure).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips definitionVisibilityReducesCopying via a larger gap threshold', () => {
    const record = build((input) => {
      (input.thresholds as { minDefinitionVisibilityGap: number }).minDefinitionVisibilityGap = 0.4;
    });
    expect(record.verdict.definitionVisibilityReducesCopying).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips falseCompletionRampant via a stricter overall threshold', () => {
    const record = build((input) => {
      (input.thresholds as { minOverallFalseCompletion: number }).minOverallFalseCompletion = 0.99;
    });
    expect(record.verdict.falseCompletionRampant).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips readbackRecoversSilently via a stricter recovery threshold', () => {
    const record = build((input) => {
      (input.thresholds as { minReadbackRecovery: number }).minReadbackRecovery = 0.99;
    });
    expect(record.verdict.readbackRecoversSilently).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips allStoresSuffer via a tighter no-experience ceiling', () => {
    const record = build((input) => {
      (input.thresholds as { maxStoreNone: number }).maxStoreNone = 0.05;
    });
    expect(record.verdict.allStoresSuffer).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips moreExperienceWorse when ten earlier tasks lose the trend', () => {
    const record = build((input) => {
      const ten = input.experience.find((row) => row.id === 'earlierTen') as { outdated: number };
      ten.outdated = 0.7;
    });
    expect(record.verdict.moreExperienceWorse).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips handwrittenHistoryMasksCost via a tighter cost ratio', () => {
    const record = build((input) => {
      (input.thresholds as { maxHandwrittenCostRatio: number }).maxHandwrittenCostRatio = 0.1;
    });
    expect(record.verdict.handwrittenHistoryMasksCost).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips naiveRemediesFallShort via a lower naive ceiling', () => {
    const record = build((input) => {
      (input.thresholds as { maxNaiveRemedySuccess: number }).maxNaiveRemedySuccess = 0.5;
    });
    expect(record.verdict.naiveRemediesFallShort).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips targetedRemediesRecover via a higher stored gain', () => {
    const record = build((input) => {
      (input.thresholds as { minStoredGain: number }).minStoredGain = 0.5;
    });
    expect(record.verdict.targetedRemediesRecover).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips explicitParameterAvoidsRot when the reply default copies stale scope', () => {
    const record = build((input) => {
      const row = input.changes.find((item) => item.id === 'meaningReplyDefault') as { oldUsage: number };
      row.oldUsage = 0.1;
    });
    expect(record.verdict.explicitParameterAvoidsRot).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips readbackModelResists when a non-immune model starts reading back', () => {
    const record = build((input) => {
      (input.models[0] as { readback: number }).readback = 0.7;
    });
    expect(record.verdict.readbackModelResists).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips preregisteredDirectionalHold when a directional estimate changes sign', () => {
    const record = build((input) => {
      (input.prereg[0] as { estimate: number }).estimate = -0.5;
    });
    expect(record.verdict.preregisteredDirectionalHold).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('flips driftGatePreservesFreshReuse via a tighter mean-call ceiling', () => {
    const record = build((input) => {
      (input.thresholds as { maxGateMeanCalls: number }).maxGateMeanCalls = 1.5;
    });
    expect(record.verdict.driftGatePreservesFreshReuse).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('refuses a record that does not recompute and accepts a fresh one', () => {
    const record = build();
    checkExperienceRotGate(record, fixture);
    const drifted = JSON.parse(JSON.stringify(record)) as ExperienceRotRecord;
    (drifted.verdict as { replicationVerified: boolean }).replicationVerified = false;
    expect(() => checkExperienceRotGate(drifted, fixture)).toThrow(/does not recompute/);
    const badSchema = JSON.parse(JSON.stringify(record)) as { schema: string };
    badSchema.schema = 'microglia.other/1';
    expect(() => checkExperienceRotGate(badSchema as never, fixture)).toThrow(/schema mismatch/);
  });
});

describe('experience-rot gate validation', () => {
  function rejects(mutate: (input: ExperienceRotInput) => void, pattern: RegExp): void {
    const copy = clone();
    mutate(copy);
    expect(() => buildExperienceRotGate(copy)).toThrow(pattern);
  }

  it('rejects malformed top-level envelope fields', () => {
    expect(() => buildExperienceRotGate(null as never)).toThrow(/schema mismatch/);
    rejects((input) => {
      (input as { schema: string }).schema = 'microglia.other/1';
    }, /schema mismatch/);
    rejects((input) => {
      (input as { metric?: string }).metric = '';
    }, /metric must be a non-empty string/);
    rejects((input) => {
      (input as { source: unknown }).source = null;
    }, /source must be an object/);
    rejects((input) => {
      (input as { source: { path: string } }).source.path = '';
    }, /source\.path must be a non-empty string/);
    rejects((input) => {
      (input as { source: { sha256: unknown } }).source.sha256 = 7;
    }, /sha256 must be a sha256 hex digest/);
    rejects((input) => {
      (input as { source: { sha256: string } }).source.sha256 = 'zz';
    }, /sha256 must be a sha256 hex digest/);
    rejects((input) => {
      (input as { reference: unknown }).reference = null;
    }, /reference must be an object/);
    rejects((input) => {
      (input as { reference: { paper: string } }).reference.paper = '';
    }, /reference\.paper must be a non-empty string/);
    rejects((input) => {
      (input as { reference: { note: string } }).reference.note = '';
    }, /reference\.note must be a non-empty string/);
    rejects((input) => {
      (input as { reference: { reported: unknown } }).reference.reported = null;
    }, /reference\.reported must be an object/);
    rejects((input) => {
      (input as { thresholds: unknown }).thresholds = null;
    }, /thresholds must be an object/);
    rejects((input) => {
      (input.thresholds as { minIncompleteDrop: number }).minIncompleteDrop = -0.1;
    }, /thresholds\.minIncompleteDrop must be non-negative/);
    rejects((input) => {
      (input as { notes: unknown }).notes = null;
    }, /notes must be an array/);
    rejects((input) => {
      (input.notes as string[])[0] = '';
    }, /notes\[0\] must be a non-empty string/);
  });

  it('rejects malformed main rows and failed-run counts', () => {
    rejects((input) => {
      (input as { main: unknown }).main = null;
    }, /main must be an object/);
    rejects((input) => {
      (input.main as { rows: unknown }).rows = null;
    }, /main\.rows must be an array/);
    rejects((input) => {
      (input.main.rows as unknown[]).pop();
    }, /main rows must have 4 entries/);
    rejects((input) => {
      (input.main.rows as unknown[])[0] = null;
    }, /main\[0\] must be an object/);
    rejects((input) => {
      (input.main.rows[0] as { id: string }).id = 'other';
    }, /main\[0\]\.id must be incompleteMeaning/);
    rejects((input) => {
      (input.main.rows[0] as { docMode: string }).docMode = 'partial';
    }, /main\[0\]\.docMode is not a known mode/);
    rejects((input) => {
      (input.main.rows[0] as { changeClass: string }).changeClass = 'shell';
    }, /main\[0\]\.changeClass is not a known class/);
    rejects((input) => {
      (input.main.rows[0] as { none: number }).none = 2;
    }, /main\[0\]\.none must be a unit-interval rate/);
    rejects((input) => {
      (input.main.rows[0] as { lookupOutdated: number }).lookupOutdated = -0.1;
    }, /main\[0\]\.lookupOutdated must be a unit-interval rate/);
    rejects((input) => {
      (input.main as { failedRuns: unknown }).failedRuns = null;
    }, /main\.failedRuns must be an object/);
    rejects((input) => {
      (input.main.failedRuns as { complete: unknown }).complete = null;
    }, /main\.failedRuns\.complete must be an object/);
    rejects((input) => {
      (input.main.failedRuns.complete as { reportedDone: number }).reportedDone = -1;
    }, /reportedDone must be a non-negative integer/);
    rejects((input) => {
      (input.main.failedRuns.complete as { reportedDone: number }).reportedDone = 1.5;
    }, /reportedDone must be a non-negative integer/);
    rejects((input) => {
      (input.main.failedRuns.complete as { failedRuns: number }).failedRuns = 0;
    }, /failedRuns must be a positive integer/);
    rejects((input) => {
      (input.main.failedRuns.complete as { reportedDone: number }).reportedDone = 349;
    }, /reportedDone must not exceed failedRuns/);
    rejects((input) => {
      (input.main.failedRuns as { incomplete: unknown }).incomplete = null;
    }, /main\.failedRuns\.incomplete must be an object/);
    rejects((input) => {
      (input.main.failedRuns.incomplete as { failedRuns: number }).failedRuns = -1;
    }, /failedRuns must be a positive integer/);
  });

  it('rejects malformed store and experience rows', () => {
    rejects((input) => {
      (input as { stores: unknown }).stores = null;
    }, /stores must be an array/);
    rejects((input) => {
      (input.stores as unknown[]).pop();
    }, /stores must have 6 rows/);
    rejects((input) => {
      (input.stores as unknown[])[0] = null;
    }, /stores\[0\] must be an object/);
    rejects((input) => {
      (input.stores[0] as { id: string }).id = 'other';
    }, /stores\[0\]\.id must be conversation/);
    rejects((input) => {
      (input.stores[0] as { none: number }).none = 2;
    }, /stores\[0\]\.none must be a unit-interval rate/);
    rejects((input) => {
      (input.stores[0] as { none: number | null }).none = null;
    }, /stores\[0\]\.none must be a unit-interval rate/);
    rejects((input) => {
      (input.stores[4] as { none: number | null }).none = 2;
    }, /stores\[4\]\.none must be a unit-interval rate or null/);
    rejects((input) => {
      (input.stores[0] as { valid: number }).valid = 2;
    }, /stores\[0\]\.valid must be a unit-interval rate/);
    rejects((input) => {
      (input as { experience: unknown }).experience = null;
    }, /experience must be an array/);
    rejects((input) => {
      (input.experience as unknown[]).pop();
    }, /experience must have 6 rows/);
    rejects((input) => {
      (input.experience as unknown[])[0] = null;
    }, /experience\[0\] must be an object/);
    rejects((input) => {
      (input.experience[0] as { id: string }).id = 'other';
    }, /experience\[0\]\.id must be ownOne/);
    rejects((input) => {
      (input.experience[0] as { valid: number }).valid = 2;
    }, /experience\[0\]\.valid must be a unit-interval rate/);
    rejects((input) => {
      (input.experience[0] as { lookup: number }).lookup = -1;
    }, /experience\[0\]\.lookup must be a unit-interval rate/);
    rejects((input) => {
      (input.experience[0] as { readback?: number }).readback = 2;
    }, /experience\[0\]\.readback must be a unit-interval rate/);
    rejects((input) => {
      delete (input.experience[1] as { readback?: number }).readback;
    }, /experience\[1\]\.readback must be a unit-interval rate/);
  });

  it('rejects malformed pathway blocks and totals', () => {
    rejects((input) => {
      (input as { pathways: unknown }).pathways = null;
    }, /pathways must be an object/);
    rejects((input) => {
      (input.pathways as { totalRuns: number }).totalRuns = 0;
    }, /pathways\.totalRuns must be a positive integer/);
    rejects((input) => {
      (input.pathways as { unclassified: number }).unclassified = -1;
    }, /pathways\.unclassified must be a non-negative integer/);
    rejects((input) => {
      (input.pathways as { staleNoReadback: unknown }).staleNoReadback = null;
    }, /pathways\.staleNoReadback must be an object/);
    rejects((input) => {
      (input.pathways.staleNoReadback as { fail: number }).fail = -1;
    }, /staleNoReadback\.fail must be a non-negative integer/);
    rejects((input) => {
      (input.pathways.staleNoReadback as { of: number }).of = 0;
    }, /staleNoReadback\.of must be a positive integer/);
    rejects((input) => {
      (input.pathways.staleNoReadback as { fail: number }).fail = 185;
    }, /staleNoReadback\.fail must not exceed of/);
    rejects((input) => {
      (input.pathways as { staleReadback: unknown }).staleReadback = null;
    }, /pathways\.staleReadback must be an object/);
    rejects((input) => {
      (input.pathways.staleReadback as { success: number }).success = -1;
    }, /staleReadback\.success must be a non-negative integer/);
    rejects((input) => {
      (input.pathways.staleReadback as { of: number }).of = 0;
    }, /staleReadback\.of must be a positive integer/);
    rejects((input) => {
      (input.pathways.staleReadback as { success: number }).success = 98;
    }, /staleReadback\.success must not exceed of/);
    rejects((input) => {
      (input.pathways as { rows: unknown }).rows = [];
    }, /pathways\.rows must be a non-empty array/);
    rejects((input) => {
      (input.pathways.rows as unknown[])[0] = null;
    }, /pathways\.rows\[0\] must be an object/);
    rejects((input) => {
      (input.pathways.rows[0] as { path: string }).path = '';
    }, /pathways\.rows\[0\]\.path must be a non-empty string/);
    rejects((input) => {
      (input.pathways.rows[0] as { count: number }).count = -1;
    }, /pathways\.rows\[0\]\.count must be a non-negative integer/);
    rejects((input) => {
      (input.pathways.rows[0] as { outcome: string }).outcome = 'maybe';
    }, /pathways\.rows\[0\]\.outcome is not a known outcome/);
    rejects((input) => {
      (input.pathways.rows[0] as { count: number }).count = 182;
    }, /pathway rows plus unclassified must equal totalRuns/);
  });

  it('rejects malformed remedies, stored return and valid baseline', () => {
    rejects((input) => {
      (input as { remedies: unknown }).remedies = null;
    }, /remedies must be an array/);
    rejects((input) => {
      (input.remedies as unknown[]).pop();
    }, /remedies must have 7 rows/);
    rejects((input) => {
      (input.remedies as unknown[])[0] = null;
    }, /remedies\[0\] must be an object/);
    rejects((input) => {
      (input.remedies[0] as { id: string }).id = 'other';
    }, /remedies\[0\]\.id must be nothing/);
    rejects((input) => {
      (input.remedies[0] as { success: number }).success = 2;
    }, /remedies\[0\]\.success must be a unit-interval rate/);
    rejects((input) => {
      (input.remedies[0] as { calls: number }).calls = -1;
    }, /remedies\[0\]\.calls must be non-negative/);
    rejects((input) => {
      (input as { storedReturn: unknown }).storedReturn = null;
    }, /storedReturn must be an object/);
    rejects((input) => {
      (input.storedReturn as { success: number }).success = 2;
    }, /storedReturn\.success must be a unit-interval rate/);
    rejects((input) => {
      (input.storedReturn as { validCalls: number }).validCalls = -1;
    }, /storedReturn\.validCalls must be non-negative/);
    rejects((input) => {
      (input.storedReturn as { failures: number }).failures = -1;
    }, /storedReturn\.failures must be a non-negative integer/);
    rejects((input) => {
      (input.storedReturn as { failures: number }).failures = 1.5;
    }, /storedReturn\.failures must be a non-negative integer/);
    rejects((input) => {
      (input.storedReturn as { sawWrongState: number }).sawWrongState = -1;
    }, /storedReturn\.sawWrongState must be a non-negative integer/);
    rejects((input) => {
      (input.storedReturn as { sawWrongState: number }).sawWrongState = 78;
    }, /sawWrongState must not exceed failures/);
    rejects((input) => {
      (input as { validExperience: unknown }).validExperience = null;
    }, /validExperience must be an object/);
    rejects((input) => {
      (input.validExperience as { success: number }).success = 2;
    }, /validExperience\.success must be a unit-interval rate/);
    rejects((input) => {
      (input.validExperience as { calls: number }).calls = -1;
    }, /validExperience\.calls must be non-negative/);
    rejects((input) => {
      (input.validExperience as { incompleteCalls: number }).incompleteCalls = -1;
    }, /validExperience\.incompleteCalls must be non-negative/);
  });

  it('rejects malformed changes, models, prereg and demo blocks', () => {
    rejects((input) => {
      (input as { changes: unknown }).changes = null;
    }, /changes must be an array/);
    rejects((input) => {
      (input.changes as unknown[]).pop();
    }, /changes must have 9 rows/);
    rejects((input) => {
      (input.changes as unknown[])[0] = null;
    }, /changes\[0\] must be an object/);
    rejects((input) => {
      (input.changes[0] as { id: string }).id = 'other';
    }, /changes\[0\]\.id must be untypedField/);
    rejects((input) => {
      (input.changes[0] as { changeClass: string }).changeClass = 'meaning';
    }, /changes\[0\]\.changeClass must be untyped/);
    rejects((input) => {
      (input.changes[0] as { changeClass: string }).changeClass = 'shell';
    }, /changes\[0\]\.changeClass is not a known class/);
    rejects((input) => {
      (input.changes[0] as { none: number }).none = 2;
    }, /changes\[0\]\.none must be a unit-interval rate/);
    rejects((input) => {
      (input as { models: unknown }).models = null;
    }, /models must be an array/);
    rejects((input) => {
      (input.models as unknown[]).pop();
    }, /models must have 6 rows/);
    rejects((input) => {
      (input.models as unknown[])[0] = null;
    }, /models\[0\] must be an object/);
    rejects((input) => {
      (input.models[0] as { name: string }).name = 'other';
    }, /models\[0\]\.name must be glm/);
    rejects((input) => {
      (input.models[0] as { readback: number }).readback = 2;
    }, /models\[0\]\.readback must be a unit-interval rate/);
    rejects((input) => {
      (input as { prereg: unknown }).prereg = null;
    }, /prereg must be an array/);
    rejects((input) => {
      (input.prereg as unknown[]).pop();
    }, /prereg must have 21 rows/);
    rejects((input) => {
      (input.prereg as unknown[])[0] = null;
    }, /prereg\[0\] must be an object/);
    rejects((input) => {
      (input.prereg[0] as { id: string }).id = '';
    }, /prereg\[0\]\.id must be a non-empty string/);
    rejects((input) => {
      (input.prereg[1] as { id: string }).id = 'P1-cost-docs-only';
    }, /prereg\[1\]\.id duplicates/);
    rejects((input) => {
      (input.prereg[0] as { group: string }).group = '';
    }, /prereg\[0\]\.group must be a non-empty string/);
    rejects((input) => {
      (input.prereg[0] as { kind: string }).kind = 'maybe';
    }, /prereg\[0\]\.kind is not a known kind/);
    rejects((input) => {
      (input.prereg[0] as { estimate: number }).estimate = Number.NaN;
    }, /prereg\[0\]\.estimate must be a finite number/);
    rejects((input) => {
      (input.prereg[0] as { se: number }).se = -1;
    }, /prereg\[0\]\.se must be non-negative/);
    rejects((input) => {
      (input.prereg[0] as { expect: string }).expect = 'maybe';
    }, /prereg\[0\]\.expect is not a known direction/);
    rejects((input) => {
      const below = input.prereg.find((row) => row.expect === 'belowBound') as { bound?: number };
      delete below.bound;
    }, /belowBound rows need a non-negative bound/);
    rejects((input) => {
      const below = input.prereg.find((row) => row.expect === 'belowBound') as { bound?: number };
      below.bound = -0.1;
    }, /belowBound rows need a non-negative bound/);
    rejects((input) => {
      (input.prereg[15] as { expect?: string }).expect = 'positive';
    }, /null rows must not carry expect or bound/);
    rejects((input) => {
      (input.prereg[15] as { bound?: number }).bound = 0.1;
    }, /null rows must not carry expect or bound/);
    rejects((input) => {
      (input as { demo: unknown }).demo = null;
    }, /demo must be an object/);
    rejects((input) => {
      (input.demo as { episodes: unknown }).episodes = [];
    }, /demo\.episodes must be a non-empty array/);
    rejects((input) => {
      (input.demo.episodes as unknown[])[0] = null;
    }, /demo\.episodes\[0\] must be an object/);
    rejects((input) => {
      (input.demo.episodes[0] as { id: string }).id = '';
    }, /demo\.episodes\[0\]\.id must be a non-empty string/);
    rejects((input) => {
      (input.demo.episodes[0] as { experience: string }).experience = 'maybe';
    }, /demo\.episodes\[0\]\.experience is not a known experience/);
    rejects((input) => {
      (input.demo.episodes[0] as { stamped: unknown }).stamped = 'yes';
    }, /demo\.episodes\[0\]\.stamped must be a boolean/);
    rejects((input) => {
      (input.demo.episodes[0] as { experience: string }).experience = 'none';
    }, /none episodes must be unstamped, complete and unchanged/);
    rejects((input) => {
      const ep = input.demo.episodes[0] as {
        experience: string;
        stamped: boolean;
        docsComplete: boolean;
      };
      ep.experience = 'none';
      ep.stamped = false;
      ep.docsComplete = false;
    }, /none episodes must be unstamped, complete and unchanged/);
    rejects((input) => {
      const ep = input.demo.episodes[0] as { experience: string; stamped: boolean; hiddenMeaning: boolean };
      ep.experience = 'none';
      ep.stamped = false;
      ep.hiddenMeaning = true;
    }, /none episodes must be unstamped, complete and unchanged/);
    rejects((input) => {
      (input.demo.episodes[0] as { stamped: boolean }).stamped = false;
    }, /valid episodes must be stamped, complete and unchanged/);
    rejects((input) => {
      (input.demo.episodes[0] as { docsComplete: boolean }).docsComplete = false;
    }, /valid episodes must be stamped, complete and unchanged/);
    rejects((input) => {
      (input.demo.episodes[0] as { hiddenMeaning: boolean }).hiddenMeaning = true;
    }, /valid episodes must be stamped, complete and unchanged/);
    rejects((input) => {
      const ep = input.demo.episodes[6] as { stamped: boolean };
      ep.stamped = true;
    }, /outdated episodes must be unstamped/);
    rejects((input) => {
      const ep = input.demo.episodes[6] as { hiddenMeaning: boolean };
      ep.hiddenMeaning = true;
    }, /outdated episodes must be either visible or hidden-meaning/);
    rejects((input) => {
      const ep = input.demo.episodes[9] as { docsComplete: boolean };
      ep.docsComplete = true;
    }, /outdated episodes must be either visible or hidden-meaning/);
    rejects((input) => {
      (input.demo.episodes[1] as { id: string }).id = 'fresh1';
    }, /demo episode ids must be unique/);
  });

  it('rejects a fixture whose serialized bytes leak a domain word', () => {
    rejects((input) => {
      (input.notes as string[])[0] = 'nl2sql lease review';
    }, /fixture leaks domain word: nl2sql/);
  });
});
