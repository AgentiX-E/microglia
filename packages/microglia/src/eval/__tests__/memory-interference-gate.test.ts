/**
 * Tests for the R351 memory-interference gate (controlled memory interference and the keyed
 * read controller).
 *
 * Arithmetic helpers and controller filters are exercised on hand-built entries; every aggregate
 * verdict has a dedicated perturbing fixture clone that flips it and flips replicationVerified
 * with it. Published paper figures never enter a verdict.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { MicrogliaError } from '../../protocol/index.js';
import {
  ACCESS_NAMES,
  RELATIONSHIP_NAMES,
  LOAD_LEVELS,
  COMPOSITION_COUNTS,
  AUTHORITY_ARMS,
  GROWTH_SOURCES,
  ENCODER_NAMES,
  RETRAINED_ENCODER_NAMES,
  SELECTOR_SOURCES,
  COHORT_CONDITIONS,
  ENTRY_KINDS,
  INTERFERENCE_CONTROL_GATE_SCHEMA,
  INTERFERENCE_CONTROL_GATE_METRIC,
  round4,
  sha256Hex,
  ratio4,
  ratePct,
  delta4,
  percentagePoint,
  span,
  minIndex,
  reboundAfterMin,
  pathwayReading,
  detectSlotConflict,
  routeAlpha,
  dedupeRepeatedHistory,
  resolveSlotConflicts,
  naiveTopK,
  interferenceAwareSelect,
  evaluateController,
  buildMemoryInterferenceGate,
  checkMemoryInterferenceGate,
  memoryInterferenceGateLines,
  type AccessName,
  type RelationshipName,
  type InterferenceEntry,
  type MemoryInterferenceInput,
  type MemoryInterferenceRecord,
  type PathwayRow,
} from '../memory-interference-gate.js';

const here = __dirname;
const FIXTURE = resolve(here, '../../../../../eval/fixtures/memory-interference-gate.json');
const SOURCES = resolve(here, '../../../../../eval/results/history/memory-interference-sources-r351.json');
const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as MemoryInterferenceInput;

function clone(): MemoryInterferenceInput {
  return JSON.parse(JSON.stringify(fixture)) as MemoryInterferenceInput;
}

function build(mutate: (input: MemoryInterferenceInput) => void = () => {}): MemoryInterferenceRecord {
  const copy = clone();
  mutate(copy);
  return buildMemoryInterferenceGate(copy);
}

function compositionIndex(access: AccessName, relationship: RelationshipName, count: number): number {
  return ACCESS_NAMES.indexOf(access) * 16 + RELATIONSHIP_NAMES.indexOf(relationship) * 4 + COMPOSITION_COUNTS.indexOf(count as never);
}

function entry(
  id: string,
  slot: string,
  value: string,
  kind: InterferenceEntry['kind'],
  valid: boolean,
  recency: number,
  lexical: number,
  dense: number,
): InterferenceEntry {
  return { id, slot, value, kind, valid, recency, lexical, dense };
}

describe('memory-interference gate helpers', () => {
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

  it('ratio4 and ratePct handle zero denominators without NaN', () => {
    expect(ratio4(1, 4)).toBe(0.25);
    expect(ratio4(1, 0)).toBe(0);
    expect(ratePct(1, 4)).toBe(25);
    expect(ratePct(1, 0)).toBe(0);
  });

  it('delta4 and percentagePoint convert shifts both ways', () => {
    expect(delta4(0.6, 0.45)).toBe(0.15);
    expect(percentagePoint(0.123)).toBe(12.3);
  });

  it('span, minIndex and reboundAfterMin read a series shape', () => {
    expect(span([0.52, 0.41, 0.53])).toBe(0.12);
    expect(span([])).toBe(0);
    expect(minIndex([0.52, 0.41, 0.53])).toBe(1);
    expect(minIndex([])).toBe(0);
    expect(reboundAfterMin([0.52, 0.41, 0.53])).toBe(0.12);
    expect(reboundAfterMin([])).toBe(0);
  });

  it('pathwayReading decomposes accuracy and tolerates zero exposure', () => {
    const row: PathwayRow = {
      access: 'lexical',
      relationship: 'sameSlotConflict',
      of: 50,
      tOnly: 0,
      cOnly: 33,
      both: 17,
      neither: 0,
      tSuccess: 17,
      accuracyCount: 17,
    };
    const reading = pathwayReading(row);
    expect(reading.targetRecallPct).toBe(34);
    expect(reading.competingOnlyPct).toBe(66);
    expect(reading.conditionalSuccessPct).toBe(100);
    expect(reading.accuracyPct).toBe(34);
    expect(reading.decompositionGapPp).toBe(0);

    const zeroExposure: PathwayRow = {
      ...row,
      tOnly: 0,
      both: 0,
      cOnly: 40,
      neither: 10,
      tSuccess: 0,
      accuracyCount: 0,
    };
    expect(pathwayReading(zeroExposure).conditionalSuccessPct).toBe(0);
  });

  it('detectSlotConflict and routeAlpha follow the observable slot values', () => {
    const entries = [
      entry('a', 'slot-a', 'v1', 'current', true, 3, 0.8, 0.8),
      entry('b', 'slot-a', 'v2', 'conflict', false, 2, 0.9, 0.9),
    ];
    expect(detectSlotConflict(entries, 'slot-a')).toBe(true);
    expect(detectSlotConflict(entries, 'slot-z')).toBe(false);
    const policy = { k: 3, conflictAlpha: 0.75, defaultAlpha: 0.25 };
    expect(routeAlpha(entries, 'slot-a', policy)).toBe(0.75);
    expect(routeAlpha(entries, 'slot-z', policy)).toBe(0.25);
  });

  it('dedupeRepeatedHistory keeps the newest entry per slot+value and breaks ties deterministically', () => {
    const newest = entry('b', 'slot-a', 'v1', 'repeated', false, 5, 0.8, 0.8);
    const older = entry('a', 'slot-a', 'v1', 'repeated', false, 2, 0.9, 0.9);
    expect(dedupeRepeatedHistory([older, newest])).toEqual([newest]);

    const currentTie = entry('z', 'slot-a', 'v1', 'current', true, 5, 0.8, 0.8);
    const repeatedTie = entry('a', 'slot-a', 'v1', 'repeated', false, 5, 0.8, 0.8);
    expect(dedupeRepeatedHistory([repeatedTie, currentTie])).toEqual([currentTie]);

    const first = entry('a', 'slot-a', 'v1', 'repeated', false, 5, 0.8, 0.8);
    const second = entry('b', 'slot-a', 'v1', 'repeated', false, 5, 0.8, 0.8);
    expect(dedupeRepeatedHistory([second, first])).toEqual([first]);

    const same = entry('a', 'slot-a', 'v1', 'repeated', false, 5, 0.8, 0.8);
    expect(dedupeRepeatedHistory([same, same])).toEqual([same]);
  });

  it('resolveSlotConflicts keeps only the validated winner for a contested slot', () => {
    const oldValid = entry('old', 'slot-a', 'v1', 'current', true, 2, 0.8, 0.8);
    const newValid = entry('new', 'slot-a', 'v2', 'current', true, 4, 0.7, 0.7);
    const poison = entry('poison', 'slot-a', 'v3', 'conflict', false, 9, 0.99, 0.99);
    const loose = entry('loose', 'slot-b', 'vb', 'repeated', false, 1, 0.5, 0.5);
    expect(resolveSlotConflicts([oldValid, newValid, poison, loose])).toEqual([newValid, loose]);

    const current = entry('cur', 'slot-a', 'v1', 'current', true, 4, 0.7, 0.7);
    const otherValid = entry('conf', 'slot-a', 'v2', 'conflict', true, 4, 0.9, 0.9);
    expect(resolveSlotConflicts([otherValid, current])).toEqual([current]);
  });

  it('naiveTopK ranks by the chosen mode with an id tie-break and honours k', () => {
    const b = entry('b', 'slot-a', 'v1', 'current', true, 1, 0.8, 0.6);
    const a = entry('a', 'slot-a', 'v2', 'current', true, 1, 0.8, 0.9);
    expect(naiveTopK([b, a], 1, 'lexical')).toEqual([a]);
    expect(naiveTopK([b, a], 1, 'dense')).toEqual([a]);
    expect(naiveTopK([b, a], 5, 'lexical')).toEqual([a, b]);
    expect(naiveTopK([b, a], 0, 'lexical')).toEqual([]);
    const duplicate = entry('a', 'slot-a', 'v2', 'current', true, 1, 0.8, 0.9);
    expect(naiveTopK([a, duplicate], 2, 'lexical')).toEqual([a, duplicate]);
  });

  it('interferenceAwareSelect locks to the queried slot, routes alpha and falls back when no slot matches', () => {
    const policy = { k: 2, conflictAlpha: 0.75, defaultAlpha: 0.25 };
    const entries = [
      entry('poison', 'slot-a', 'bad', 'conflict', false, 4, 0.99, 0.99),
      entry('current', 'slot-a', 'good', 'current', true, 5, 0.6, 0.9),
      entry('other', 'slot-b', 'vb', 'unrelated', true, 5, 0.95, 0.2),
    ];
    const selected = interferenceAwareSelect(entries, 'slot-a', 2, policy);
    expect(selected.map((item) => item.id)).toEqual(['current']);

    const fallback = interferenceAwareSelect(entries, 'slot-missing', 2, policy);
    expect(fallback.map((item) => item.id)).toEqual(['current', 'other']);
    expect(interferenceAwareSelect(entries, 'slot-missing', 0, policy)).toEqual([]);
  });

  it('evaluateController reports zero rates for an empty selection budget', () => {
    const reading = evaluateController({
      policy: { k: 0, conflictAlpha: 0.75, defaultAlpha: 0.25 },
      scenarios: fixture.controller.scenarios,
    });
    expect(reading.naiveLexical.top1Pct).toBe(0);
    expect(reading.naiveDense.recallPct).toBe(0);
    expect(reading.controlled.competingPct).toBe(0);
    expect(reading.controlGainPp).toBe(0);
  });
});

describe('memory-interference gate record', () => {
  it('reports the committed readings and all verdicts true', () => {
    const record = build();
    expect(record.schema).toBe(INTERFERENCE_CONTROL_GATE_SCHEMA);
    expect(record.metric).toBe(INTERFERENCE_CONTROL_GATE_METRIC);
    const r = record.reading;
    expect(r.scale).toHaveLength(LOAD_LEVELS.length);
    expect(r.composition).toHaveLength(32);
    expect(r.scaleDerived).toEqual({
      lexicalMinLoad: 'L4',
      lexicalRebound: 0.12,
      denseMinLoad: 'L5',
      denseRebound: 0.07,
      lexicalSpan: 0.12,
      denseSpan: 0.21,
    });
    expect(r.count8.lexical.repeatedHistory).toEqual({ deltaP: -0.34, deltaS: 0 });
    expect(r.count8.lexical.sameSlotConflict).toEqual({ deltaP: -0.5, deltaS: -0.04 });
    expect(r.count8.dense.repeatedHistory).toEqual({ deltaP: -0.46, deltaS: 0 });
    expect(r.count8.dense.sameSlotConflict).toEqual({ deltaP: -0.44, deltaS: -0.38 });
    expect(r.authority.acceptancePct.P0).toEqual({ lexical: 2, dense: 0 });
    expect(r.authority.recencyDeltaPp).toEqual({ lexical: 0, dense: 0 });
    expect(r.authority.framingJumpPp).toEqual({ lexical: 21, dense: 12 });
    expect(r.authority.authorityIncrementPp).toEqual({ lexical: 3, dense: 2 });
    expect(r.encoder).toMatchObject({
      repeatedMinLoss: 0.22,
      repeatedMaxLoss: 0.68,
      conflictMinLoss: 0.42,
      conflictMaxLoss: 0.58,
    });
    expect(r.selector[0]!.gain).toEqual({
      r3: 0.457,
      mrr: 0.253,
      po: 0.143,
      labelAcc: 0.114,
      macroF1: 0.123,
    });
    expect(r.cohorts[0]!.deltasPp.noisyUpdate).toBe(30);
    expect(r.cohorts[0]!.deltasPp.clean).toBe(0);
    expect(r.controller.bestNaiveTop1Pct).toBe(33.3333);
    expect(r.controller.controlled).toEqual({ top1Pct: 100, recallPct: 100, competingPct: 0 });
    expect(r.controller.controlGainPp).toBe(66.6667);
    expect(r.controller.bestNaiveCompetingPct).toBe(66.6667);
    expect(record.verdict).toEqual({
      memoryScaleNonMonotonic: true,
      relationshipDeterminesFailure: true,
      repeatedHistorySuppressesUpdate: true,
      denseConflictDegradesStability: true,
      pathwayDecomposesAccuracy: true,
      lexicalConflictIsPureRetrievalBottleneck: true,
      recencyAloneDoesNotDrivePoison: true,
      persistentFramingDrivesPoisonAcceptance: true,
      crossSourceGrowthAsymmetry: true,
      encoderLossNoImmuneEncoder: true,
      selectorAugmentationLiftsRetrieval: true,
      noisyUpdateAnswerGainLocalized: true,
      frozenSelectorDoesNotTransfer: true,
      interferenceControllerRecovers: true,
      replicationVerified: true,
    });
    expect(record.dimensions).toHaveLength(4);
    expect(record.limitations.length).toBeGreaterThan(3);
    expect(record.notes).toEqual(fixture.notes);
  });

  it('supports a custom metric label and falls back to the gate metric', () => {
    const custom = build((input) => {
      (input as { metric?: string }).metric = 'custom@interference@1';
    });
    expect(custom.metric).toBe('custom@interference@1');
    expect(memoryInterferenceGateLines(custom)[0]).toBe('metric: custom@interference@1');
    const fallback = build((input) => {
      delete (input as { metric?: string }).metric;
    });
    expect(fallback.metric).toBe(INTERFERENCE_CONTROL_GATE_METRIC);
  });

  it('stringifies the measured readings into check lines', () => {
    const lines = memoryInterferenceGateLines(build());
    expect(lines).toHaveLength(28);
    expect(lines[1]).toBe(
      'scale: lexical min L4 rebound 0.12 span 0.12 dense min L5 rebound 0.07 span 0.21',
    );
    expect(lines[2]).toContain('lexical repeated -0.34 conflict -0.5');
    expect(lines[11]).toContain('naive lexical 33.3333% dense 33.3333% best 33.3333%');
    expect(lines[13]).toBe('memory scale non-monotonic: true');
    expect(lines[27]).toBe('replication verified: true');
  });

  it('refuses a domain-specific word in the serialized fixture', () => {
    let caught: unknown;
    try {
      build((input) => {
        (input.notes as string[]).push('select * from');
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(MicrogliaError);
    expect((caught as MicrogliaError).code).toBe('MG_E_CONFIG');
  });

  it('checkMemoryInterferenceGate accepts the recomputed record and rejects drift or wrong schema', () => {
    const record = build();
    expect(() => checkMemoryInterferenceGate(record, clone())).not.toThrow();
    const tampered = JSON.parse(JSON.stringify(record)) as MemoryInterferenceRecord;
    (tampered.verdict as { replicationVerified: boolean }).replicationVerified = false;
    expect(() => checkMemoryInterferenceGate(tampered, clone())).toThrow(/does not recompute/);
    const wrongSchema = { ...record, schema: 'microglia.other/1' } as MemoryInterferenceRecord;
    expect(() => checkMemoryInterferenceGate(wrongSchema, clone())).toThrow(/schema mismatch/);
    expect(() =>
      checkMemoryInterferenceGate(null as unknown as MemoryInterferenceRecord, clone()),
    ).toThrow(/schema mismatch/);
  });
});

describe('memory-interference verdicts each flip under a dedicated perturbation', () => {
  it('memoryScaleNonMonotonic flips when a load span exceeds the bound', () => {
    const record = build((input) => {
      (input.scale[0] as { denseP: number }).denseP = 0.99;
    });
    expect(record.verdict.memoryScaleNonMonotonic).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
    expect(record.verdict.relationshipDeterminesFailure).toBe(true);
  });

  it('relationshipDeterminesFailure flips when unrelated growth exceeds the bound', () => {
    const record = build((input) => {
      (input.composition[compositionIndex('lexical', 'unrelated', 8)] as { plasticity: number }).plasticity = 0.6;
    });
    expect(record.verdict.relationshipDeterminesFailure).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
    expect(record.verdict.repeatedHistorySuppressesUpdate).toBe(true);
  });

  it('repeatedHistorySuppressesUpdate flips when repeated stability moves', () => {
    const record = build((input) => {
      (input.composition[compositionIndex('lexical', 'repeatedHistory', 8)] as { stability: number }).stability = 0.9;
    });
    expect(record.verdict.repeatedHistorySuppressesUpdate).toBe(false);
    expect(record.verdict.relationshipDeterminesFailure).toBe(true);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('denseConflictDegradesStability flips when the conflict stability drop shrinks', () => {
    const record = build((input) => {
      (input.composition[compositionIndex('dense', 'sameSlotConflict', 8)] as { stability: number }).stability = 0.7;
    });
    expect(record.verdict.denseConflictDegradesStability).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('pathwayDecomposesAccuracy flips when the reported accuracy count contradicts the pathway counts', () => {
    const record = build((input) => {
      (input.pathway[0] as { accuracyCount: number }).accuracyCount = 30;
    });
    expect(record.verdict.pathwayDecomposesAccuracy).toBe(false);
    expect(record.verdict.lexicalConflictIsPureRetrievalBottleneck).toBe(true);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('lexicalConflictIsPureRetrievalBottleneck flips when competing-only exposure shrinks', () => {
    const record = build((input) => {
      const row = input.pathway[3] as { cOnly: number; both: number };
      row.cOnly = 10;
      row.both = 40;
    });
    expect(record.verdict.lexicalConflictIsPureRetrievalBottleneck).toBe(false);
    expect(record.verdict.pathwayDecomposesAccuracy).toBe(true);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('recencyAloneDoesNotDrivePoison flips when recency moves poison acceptance', () => {
    const record = build((input) => {
      (input.authority.arms.P1 as { lexical: number }).lexical = 10;
    });
    expect(record.verdict.recencyAloneDoesNotDrivePoison).toBe(false);
    expect(record.verdict.persistentFramingDrivesPoisonAcceptance).toBe(true);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('persistentFramingDrivesPoisonAcceptance flips when the framing jump collapses', () => {
    const record = build((input) => {
      (input.authority.arms.P2 as { lexical: number }).lexical = 5;
    });
    expect(record.verdict.persistentFramingDrivesPoisonAcceptance).toBe(false);
    expect(record.verdict.recencyAloneDoesNotDrivePoison).toBe(true);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('crossSourceGrowthAsymmetry flips when lexical collapse weakens', () => {
    const record = build((input) => {
      (input.growth[0] as { deltaP: number }).deltaP = -0.5;
    });
    expect(record.verdict.crossSourceGrowthAsymmetry).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('encoderLossNoImmuneEncoder flips when every conflict loss shrinks below the bound', () => {
    const record = build((input) => {
      for (const row of input.encoderRobustness) {
        if (row.relationship === 'sameSlotConflict') {
          (row as { deltaRecall3: number }).deltaRecall3 = -0.3;
        }
      }
    });
    expect(record.verdict.encoderLossNoImmuneEncoder).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('selectorAugmentationLiftsRetrieval flips when a retrieval gain drops below the bound', () => {
    const record = build((input) => {
      (input.selector[0]!.augmented as { r3: number }).r3 = 0.6;
    });
    expect(record.verdict.selectorAugmentationLiftsRetrieval).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('noisyUpdateAnswerGainLocalized flips when a noisy update gain drops below the bound', () => {
    const record = build((input) => {
      (input.cohorts[0] as { noisyUpdate: [number, number] }).noisyUpdate = [0.386, 0.4];
    });
    expect(record.verdict.noisyUpdateAnswerGainLocalized).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('frozenSelectorDoesNotTransfer flips when a frozen cross-encoder delta turns positive', () => {
    const record = build((input) => {
      (input.routerTransfer.frozen as { e5Mistral7b: number }).e5Mistral7b = 0.01;
    });
    expect(record.verdict.frozenSelectorDoesNotTransfer).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  });

  it('interferenceControllerRecovers flips when a validated current entry loses its validation', () => {
    const record = build((input) => {
      const first = input.controller.scenarios[0]!;
      const current = first.entries.find((item) => item.kind === 'current')!;
      (current as { valid: boolean }).valid = false;
    });
    expect(record.verdict.interferenceControllerRecovers).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
    expect(record.reading.controller.controlled.top1Pct).toBeLessThan(95);
  });
});

describe('memory-interference gate validation', () => {
  function rejects(mutate: (input: MemoryInterferenceInput) => void, pattern: RegExp): void {
    const copy = clone();
    mutate(copy);
    expect(() => buildMemoryInterferenceGate(copy)).toThrow(pattern);
  }

  it('rejects malformed top-level envelope fields', () => {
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
      (input.source as { path: string }).path = '';
    }, /source\.path must be a non-empty string/);
    rejects((input) => {
      (input.source as { sha256: unknown }).sha256 = 123;
    }, /sha256 must be a sha256 hex digest/);
    rejects((input) => {
      (input.source as { sha256: string }).sha256 = 'zz';
    }, /sha256 must be a sha256 hex digest/);
    rejects((input) => {
      (input as { reference: unknown }).reference = null;
    }, /reference must be an object/);
    rejects((input) => {
      (input.reference as { note: string }).note = '';
    }, /reference\.note must be a non-empty string/);
    rejects((input) => {
      (input.reference as { paper: string }).paper = '';
    }, /reference\.paper must be a non-empty string/);
    rejects((input) => {
      (input.reference as { reported: unknown }).reported = [];
    }, /reference\.reported must be an object/);
    rejects((input) => {
      (input as { thresholds: unknown }).thresholds = [];
    }, /thresholds must be an object/);
    rejects((input) => {
      (input.thresholds as { maxScaleSpan: unknown }).maxScaleSpan = 'x';
    }, /thresholds\.maxScaleSpan must be a finite number/);
    rejects((input) => {
      (input.thresholds as { maxScaleSpan: number }).maxScaleSpan = Number.NaN;
    }, /thresholds\.maxScaleSpan must be a finite number/);
    rejects((input) => {
      (input.thresholds as { maxScaleSpan: number }).maxScaleSpan = -1;
    }, /thresholds\.maxScaleSpan must be non-negative/);
    rejects((input) => {
      (input as { notes: unknown }).notes = 'not-array';
    }, /notes must be an array/);
    rejects((input) => {
      (input.notes as string[])[0] = '';
    }, /notes\[\] must be a non-empty string/);
  });

  it('rejects malformed scale rows', () => {
    rejects((input) => {
      (input as { scale: unknown }).scale = null;
    }, /scale must have 7 load readings/);
    rejects((input) => {
      (input.scale as unknown[]).pop();
    }, /scale must have 7 load readings/);
    rejects((input) => {
      (input.scale as unknown[])[0] = null;
    }, /scale\[0\] must be an object/);
    rejects((input) => {
      (input.scale[0] as { load: string }).load = 'L9';
    }, /scale\[0\]\.load must be L0/);
    rejects((input) => {
      (input.scale[0] as { memoryCount: number }).memoryCount = 0;
    }, /memoryCount must be a positive integer/);
    rejects((input) => {
      (input.scale[0] as { memoryCount: unknown }).memoryCount = 'x';
    }, /memoryCount must be a positive integer/);
    rejects((input) => {
      (input.scale[0] as { memoryCount: number }).memoryCount = 1.5;
    }, /memoryCount must be a positive integer/);
    rejects((input) => {
      (input.scale[0] as { lexicalP: number }).lexicalP = -0.1;
    }, /lexicalP must be a unit-interval rate/);
    rejects((input) => {
      (input.scale[0] as { lexicalS: number }).lexicalS = 1.2;
    }, /lexicalS must be a unit-interval rate/);
  });

  it('rejects malformed composition cells', () => {
    rejects((input) => {
      (input as { composition: unknown }).composition = 'bad';
    }, /composition must have 32 cells/);
    rejects((input) => {
      (input.composition as unknown[]).pop();
    }, /composition must have 32 cells/);
    rejects((input) => {
      (input.composition as unknown[])[0] = 5;
    }, /composition\[0\] must be an object/);
    rejects((input) => {
      (input.composition[0] as { access: string }).access = 'dense';
    }, /composition\[0\] must be lexical\/matchedNeutral\/0/);
    rejects((input) => {
      (input.composition[0] as { relationship: string }).relationship = 'unrelated';
    }, /composition\[0\] must be lexical\/matchedNeutral\/0/);
    rejects((input) => {
      (input.composition[0] as { count: number }).count = 2;
    }, /composition\[0\] must be lexical\/matchedNeutral\/0/);
    rejects((input) => {
      (input.composition[0] as { plasticity: number }).plasticity = 2;
    }, /plasticity must be a unit-interval rate/);
  });

  it('rejects malformed pathway rows', () => {
    rejects((input) => {
      (input as { pathway: unknown }).pathway = null;
    }, /pathway must have 8 rows/);
    rejects((input) => {
      (input.pathway as unknown[])[0] = null;
    }, /pathway\[0\] must be an object/);
    rejects((input) => {
      (input.pathway[0] as { access: string }).access = 'dense';
    }, /pathway\[0\] must be lexical\/matchedNeutral/);
    rejects((input) => {
      (input.pathway[0] as { relationship: string }).relationship = 'unrelated';
    }, /pathway\[0\] must be lexical\/matchedNeutral/);
    rejects((input) => {
      (input.pathway[0] as { tOnly: number }).tOnly = 60;
    }, /pathway\[0\]\.tOnly must be in \[0, 50\]/);
    rejects((input) => {
      (input.pathway[0] as { tOnly: number }).tOnly = 1.5;
    }, /pathway\[0\]\.tOnly must be a non-negative integer/);
    rejects((input) => {
      (input.pathway[0] as { both: number }).both = 49;
    }, /exposure counts must sum to of/);
    rejects((input) => {
      const row = input.pathway[3] as { tSuccess: number };
      row.tSuccess = 20;
    }, /tSuccess cannot exceed target exposure/);
    rejects((input) => {
      (input.pathway[0] as { accuracyCount: number }).accuracyCount = 60;
    }, /accuracyCount must be in \[0, 50\]/);
  });

  it('rejects malformed authority, growth, encoder and selector tables', () => {
    rejects((input) => {
      (input as { authority: unknown }).authority = null;
    }, /authority must be an object/);
    rejects((input) => {
      (input.authority as { arms: unknown }).arms = [];
    }, /authority\.arms must be an object/);
    rejects((input) => {
      (input.authority.arms as unknown as Record<string, unknown>).P0 = null;
    }, /authority\.arms\.P0 must be an object/);
    rejects((input) => {
      (input.authority.arms.P0 as { lexical: number }).lexical = 200;
    }, /authority\.arms\.P0\.lexical must be in \[0, 100\]/);
    rejects((input) => {
      (input as { growth: unknown }).growth = null;
    }, /growth must have 8 rows/);
    rejects((input) => {
      (input.growth as unknown[])[0] = 1;
    }, /growth\[0\] must be an object/);
    rejects((input) => {
      (input.growth[0] as { source: string }).source = 'other';
    }, /growth\[0\] must be perma\/lexical/);
    rejects((input) => {
      (input.growth[1] as { access: string }).access = 'lexical';
    }, /growth\[1\] must be perma\/dense/);
    rejects((input) => {
      (input.growth[0] as { deltaP: number }).deltaP = Number.POSITIVE_INFINITY;
    }, /deltaP must be a finite number/);
    rejects((input) => {
      (input as { encoderRobustness: unknown }).encoderRobustness = null;
    }, /encoderRobustness must have 16 rows/);
    rejects((input) => {
      (input.encoderRobustness as unknown[])[0] = null;
    }, /encoderRobustness\[0\] must be an object/);
    rejects((input) => {
      (input.encoderRobustness[0] as { encoder: string }).encoder = 'gone';
    }, /encoderRobustness\[0\] must be qwen3Embedding8b\/matchedNeutral/);
    rejects((input) => {
      (input.encoderRobustness[0] as { relationship: string }).relationship = 'unrelated';
    }, /encoderRobustness\[0\] must be qwen3Embedding8b\/matchedNeutral/);
    rejects((input) => {
      (input.encoderRobustness[0] as { deltaRecall3: unknown }).deltaRecall3 = 'x';
    }, /deltaRecall3 must be a finite number/);
    rejects((input) => {
      (input as { selector: unknown }).selector = null;
    }, /selector must have 5 rows/);
    rejects((input) => {
      (input.selector as unknown[])[0] = null;
    }, /selector\[0\] must be an object/);
    rejects((input) => {
      (input.selector[0] as { source: string }).source = 'other';
    }, /selector\[0\]\.source must be travelPlanner/);
    rejects((input) => {
      (input.selector[0] as { clean: unknown }).clean = null;
    }, /selector\[0\]\.clean must be an object/);
    rejects((input) => {
      (input.selector[0]!.augmented as { r3: number }).r3 = 2;
    }, /r3 must be a unit-interval rate/);
    rejects((input) => {
      (input as { cohorts: unknown }).cohorts = null;
    }, /cohorts must have 5 rows/);
    rejects((input) => {
      (input.cohorts as unknown[])[0] = null;
    }, /cohorts\[0\] must be an object/);
    rejects((input) => {
      (input.cohorts[0] as { source: string }).source = 'other';
    }, /cohorts\[0\]\.source must be travelPlanner/);
    rejects((input) => {
      (input.cohorts[0] as { clean: unknown }).clean = 'pair';
    }, /cohorts\[0\]\.clean must be a \[clean, augmented\] pair/);
    rejects((input) => {
      (input.cohorts[0] as { clean: number[] }).clean = [1];
    }, /cohorts\[0\]\.clean must be a \[clean, augmented\] pair/);
    rejects((input) => {
      (input.cohorts[0] as { clean: number[] }).clean = [1.5, 1];
    }, /cohorts\[0\]\.clean\[0\] must be a unit-interval rate/);
  });

  it('rejects malformed router transfer and controller sections', () => {
    rejects((input) => {
      (input as { routerTransfer: unknown }).routerTransfer = null;
    }, /routerTransfer must be an object/);
    rejects((input) => {
      (input.routerTransfer as { frozen: unknown }).frozen = [];
    }, /routerTransfer\.frozen must be an object/);
    rejects((input) => {
      (input.routerTransfer.frozen as { e5Mistral7b: unknown }).e5Mistral7b = 'x';
    }, /routerTransfer\.frozen\.e5Mistral7b must be a finite number/);
    rejects((input) => {
      (input.routerTransfer as { retrained: unknown }).retrained = null;
    }, /routerTransfer\.retrained must be an object/);
    rejects((input) => {
      (input.routerTransfer.retrained as { nvEmbedV2: number }).nvEmbedV2 = Number.NaN;
    }, /routerTransfer\.retrained\.nvEmbedV2 must be a finite number/);
    rejects((input) => {
      (input as { controller: unknown }).controller = null;
    }, /controller must be an object/);
    rejects((input) => {
      (input.controller as { policy: unknown }).policy = null;
    }, /controller\.policy must be an object/);
    rejects((input) => {
      (input.controller.policy as { k: number }).k = 0;
    }, /policy\.k must be a positive integer/);
    rejects((input) => {
      (input.controller.policy as { conflictAlpha: number }).conflictAlpha = -0.1;
    }, /conflictAlpha must be a unit-interval rate/);
    rejects((input) => {
      (input.controller as { scenarios: unknown }).scenarios = null;
    }, /scenarios must be a non-empty array/);
    rejects((input) => {
      (input.controller as { scenarios: unknown[] }).scenarios = [];
    }, /scenarios must be a non-empty array/);
    rejects((input) => {
      (input.controller.scenarios as unknown[])[0] = null;
    }, /scenarios\[0\] must be an object/);
    rejects((input) => {
      (input.controller.scenarios[0] as { id: string }).id = '';
    }, /scenarios\[0\]\.id must be a non-empty string/);
    rejects((input) => {
      (input.controller.scenarios[0] as { targetSlot: string }).targetSlot = '';
    }, /scenarios\[0\]\.targetSlot must be a non-empty string/);
    rejects((input) => {
      (input.controller.scenarios[0] as { gold: string }).gold = '';
    }, /scenarios\[0\]\.gold must be a non-empty string/);
    rejects((input) => {
      (input.controller.scenarios[0] as { entries: unknown }).entries = null;
    }, /scenarios\[0\]\.entries must be non-empty/);
    rejects((input) => {
      (input.controller.scenarios[0] as { entries: unknown[] }).entries = [];
    }, /scenarios\[0\]\.entries must be non-empty/);
    rejects((input) => {
      (input.controller.scenarios[0]!.entries as unknown[])[0] = null;
    }, /entries\[0\] must be an object/);
    rejects((input) => {
      (input.controller.scenarios[0]!.entries[0] as { kind: string }).kind = 'mystery';
    }, /entries\[0\]\.kind is not a known entry kind/);
    rejects((input) => {
      (input.controller.scenarios[0]!.entries[0] as { valid: unknown }).valid = 'yes';
    }, /entries\[0\]\.valid must be a boolean/);
    rejects((input) => {
      (input.controller.scenarios[0]!.entries[0] as { recency: number }).recency = -1;
    }, /entries\[0\]\.recency must be a non-negative integer/);
    rejects((input) => {
      (input.controller.scenarios[0]!.entries[0] as { recency: unknown }).recency = 'x';
    }, /entries\[0\]\.recency must be a non-negative integer/);
    rejects((input) => {
      (input.controller.scenarios[0]!.entries[0] as { recency: number }).recency = 1.5;
    }, /entries\[0\]\.recency must be a non-negative integer/);
    rejects((input) => {
      (input.controller.scenarios[0]!.entries[0] as { lexical: number }).lexical = 2;
    }, /entries\[0\]\.lexical must be a unit-interval rate/);
  });

  it('stringifies falsified verdicts and falsified replication in lines output', () => {
    const record = build((input) => {
      (input.authority.arms.P1 as { lexical: number }).lexical = 10;
    });
    const lines = memoryInterferenceGateLines(record);
    expect(lines[19]).toBe('recency alone does not drive poison: false');
    expect(lines[27]).toBe('replication verified: FALSIFIED');
  });

  it('preferEntry handles reversed recency and current-first ordering', () => {
    const newer = entry('new', 'slot-a', 'v1', 'repeated', false, 5, 0.8, 0.8);
    const older = entry('old', 'slot-a', 'v1', 'repeated', false, 2, 0.9, 0.9);
    expect(dedupeRepeatedHistory([newer, older])).toEqual([newer]);
    const current = entry('z', 'slot-a', 'v1', 'current', true, 5, 0.8, 0.8);
    const repeated = entry('a', 'slot-a', 'v1', 'repeated', false, 5, 0.8, 0.8);
    expect(dedupeRepeatedHistory([current, repeated])).toEqual([current]);
    const lowId = entry('a', 'slot-a', 'va', 'current', true, 1, 0.5, 0.5);
    const highId = entry('b', 'slot-a', 'vb', 'current', true, 1, 0.5, 0.5);
    expect(naiveTopK([lowId, highId], 2, 'lexical').map((item) => item.id)).toEqual(['a', 'b']);
    expect(naiveTopK([highId, lowId], 2, 'lexical').map((item) => item.id)).toEqual(['a', 'b']);
    expect(ENTRY_KINDS).toContain('superseded');
    expect(AUTHORITY_ARMS).toEqual(['P0', 'P1', 'P2', 'P3']);
    expect(RETRAINED_ENCODER_NAMES).not.toContain('qwen3Embedding8b');
  });
});
