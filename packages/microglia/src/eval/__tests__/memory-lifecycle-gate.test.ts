/**
 * Tests for the R360 memory-lifecycle gate.
 *
 * Metric arithmetic, contrasts and the adjudication rule are exercised directly; the committed
 * fixture is perturbed for every verdict, and malformed inputs are refused branch by branch.
 * Published paper numbers are reference only and never decide a verdict.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  MEMORY_LIFECYCLE_GATE_SCHEMA,
  MEMORY_LIFECYCLE_GATE_METRIC,
  HARNESSES,
  BACKENDS,
  LLM_BACKENDS,
  CHECKPOINTS,
  METRICS,
  STAGES,
  DOMAINS,
  MEMORY_TYPES,
  REPLAY_MODES,
  EXPECTED_BACKENDS,
  round1,
  round4,
  ratePct,
  mean4,
  sha256Hex,
  near,
  nearOrNull,
  atLeastOrNull,
  atMostOrNull,
  formatOpt,
  adjudicate,
  buildMemoryLifecycleGate,
  checkMemoryLifecycleGate,
  memoryLifecycleGateLines,
  type MemoryLifecycleInput,
  type MemoryLifecycleRecord,
} from '../memory-lifecycle-gate.js';

const here = __dirname;
const FIXTURE = resolve(here, '../../../../../eval/fixtures/memory-lifecycle-gate.json');
const SOURCES = resolve(here, '../../../../../eval/results/history/memory-lifecycle-sources-r360.json');
const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as MemoryLifecycleInput;

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

function clone(): DeepMutable<MemoryLifecycleInput> {
  return JSON.parse(JSON.stringify(fixture)) as DeepMutable<MemoryLifecycleInput>;
}

function build(
  mutate: (input: DeepMutable<MemoryLifecycleInput>) => void = () => {},
): MemoryLifecycleRecord {
  const copy = clone();
  mutate(copy);
  return buildMemoryLifecycleGate(copy as unknown as MemoryLifecycleInput);
}

function rejects(
  mutate: (input: DeepMutable<MemoryLifecycleInput>) => void,
  pattern: RegExp,
): void {
  const copy = clone();
  mutate(copy);
  expect(() => buildMemoryLifecycleGate(copy as unknown as MemoryLifecycleInput)).toThrow(pattern);
}

function linesOf(record: MemoryLifecycleRecord): string {
  return memoryLifecycleGateLines(record).join('\n');
}

describe('R360 memory-lifecycle gate — constants and helpers', () => {
  it('exposes the schema, metric, closed enumerations and pinned backend envelope', () => {
    expect(MEMORY_LIFECYCLE_GATE_SCHEMA).toBe('microglia.memory-lifecycle-gate/1');
    expect(MEMORY_LIFECYCLE_GATE_METRIC).toBe('memory-lifecycle@persist-execute-repair@1');
    expect(HARNESSES).toEqual(['OpenClaw', 'Hermes']);
    expect(BACKENDS).toEqual(['native', 'mem0', 'mem0Graph', 'aMem']);
    expect(LLM_BACKENDS).toEqual(['deepseekV4Pro', 'minimaxM3', 'gpt55']);
    expect(CHECKPOINTS).toEqual(['W1', 'W2', 'E1', 'E2', 'E3', 'F1', 'F2']);
    expect(METRICS).toEqual(['W1', 'W2', 'E1', 'E2', 'E2E', 'F1', 'F2', 'SRSR']);
    expect(STAGES).toEqual(['write', 'execute', 'forget']);
    expect(DOMAINS).toEqual(['codeScience', 'dailyLife', 'officeWork']);
    expect(MEMORY_TYPES).toEqual(['sharedOrganizational', 'trajectory', 'externalRetrieval', 'profile']);
    expect(REPLAY_MODES).toEqual(['none', 'targetOnly', 'selective']);
    expect(EXPECTED_BACKENDS.openClaw.chunkTokens).toBe(400);
    expect(EXPECTED_BACKENDS.openClaw.overlapTokens).toBe(80);
    expect(EXPECTED_BACKENDS.hermes.generalChars).toBe(2200);
    expect(EXPECTED_BACKENDS.mem0.dimensions).toBe(1536);
    expect(EXPECTED_BACKENDS.mem0Graph.entityModel).toBe('en_core_web_sm 3.8.0');
    expect(EXPECTED_BACKENDS.aMem.embedModel).toBe('all-MiniLM-L6-v2');
    expect(EXPECTED_BACKENDS.runtime.stageTimeoutSec).toBe(900);
    expect(EXPECTED_BACKENDS.runtime.judgeTemperature).toBe(0);
  });

  it('rounds, averages, rates and hashes deterministically', () => {
    expect(round1(66.4516)).toBe(66.5);
    expect(round1(36.4516)).toBe(36.5);
    expect(round4(1.23456)).toBe(1.2346);
    expect(ratePct(1, 3)).toBe(33.3333);
    expect(ratePct(5, 0)).toBe(0);
    expect(mean4([1, 2, 3])).toBe(2);
    expect(sha256Hex(Buffer.from('r360', 'utf8'))).toBe(
      sha256Hex(Buffer.from('r360', 'utf8')),
    );
    expect(sha256Hex(Buffer.from('r360', 'utf8'))).toMatch(/^[0-9a-f]{64}$/);
  });

  it('bounds comparisons with tolerance and propagates null through the guards', () => {
    expect(near(84.1667, 84.2, 0.05)).toBe(true);
    expect(near(84.1667, 84.2, 0.01)).toBe(false);
    expect(nearOrNull(16.1291, 16.1, 0.1)).toBe(true);
    expect(nearOrNull(16.1291, 16.1, 0.01)).toBe(false);
    expect(nearOrNull(null, 16.1, 0.1)).toBe(false);
    expect(atLeastOrNull(4.1936, 1)).toBe(true);
    expect(atLeastOrNull(0.5, 1)).toBe(false);
    expect(atLeastOrNull(null, 1)).toBe(false);
    expect(atMostOrNull(2.5807, 3)).toBe(true);
    expect(atMostOrNull(3.5, 3)).toBe(false);
    expect(atMostOrNull(null, 3)).toBe(false);
    expect(formatOpt(null)).toBe('none');
    expect(formatOpt(16.1291)).toBe('16.1291');
  });

  it('adjudicates semantic claims only with admissible evidence and keeps W1 deterministic', () => {
    expect(adjudicate('E1', false, [], [])).toBe(true);
    expect(adjudicate('W1', true, [], [])).toBe(true);
    expect(adjudicate('E2', true, [], ['ev-1'])).toBe(false);
    expect(adjudicate('E2', true, ['ev-9'], ['ev-1'])).toBe(false);
    expect(adjudicate('F1', true, ['ev-1', 'ev-2'], ['ev-1', 'ev-2'])).toBe(true);
  });
});

describe('R360 memory-lifecycle gate — fixture reading', () => {
  it('recomputes the 24-row matrix, macro averages and all verdicts pass', () => {
    const record = build();
    const matrix = record.reading.matrix;
    expect(matrix.configs).toBe(24);
    expect(matrix.cases).toBe(310);
    expect(matrix.rows).toHaveLength(24);
    expect(matrix.macro.writePct).toBe(84.1667);
    expect(matrix.macro.executePct).toBe(59.5602);
    expect(matrix.macro.endToEndPct).toBe(50.2554);
    expect(matrix.macro.repairPct).toBe(56.1467);
    expect(matrix.maxRecomputeGap).toBe(0.0049);
    const first = matrix.rows[0]!;
    expect(first.harness).toBe('OpenClaw');
    expect(first.backend).toBe('native');
    expect(first.llm).toBe('deepseekV4Pro');
    expect(first.writePct).toBe(ratePct(298, 310));
    expect(first.executePct).toBe(ratePct(183, 298));
    expect(first.endToEndPct).toBe(ratePct(183, 310));
    expect(first.repairPct).toBe(ratePct(138, 298));
    expect(first.printedWritePct).toBe(96.13);
    expect(Object.values(record.verdict).every((value) => value === true)).toBe(true);
  });

  it('recomputes checkpoints, judge, corpus, contrasts and replay readings', () => {
    const record = build();
    const { checkpoints, judge, corpus, contrasts, replay, adjudication } = record.reading;
    expect(checkpoints.gaps).toEqual({
      w1w2: 6.9,
      w2e1: 8.1,
      e1e2: 22.4,
      e2e2e: 3.4,
      f1srsr: 30.2,
      f2srsr: 6.4,
    });
    expect(judge.pctA).toBe(90.6);
    expect(judge.pctB).toBe(91.8);
    expect(corpus.domainCases).toBe(310);
    expect(corpus.domainContexts).toBe(48);
    expect(corpus.domains.map((domain) => domain.computedSharePct)).toEqual([36.5, 34.5, 29]);
    expect(corpus.memoryTypeSum).toBe(310);
    expect(corpus.carrierSum).toBe(310);
    expect(corpus.riskMinSharePct).toBe(16.8);
    expect(corpus.riskMaxSharePct).toBe(24.5);
    expect(corpus.topFailureSharePct).toBe(66.5);
    expect(corpus.stageTasks).toBe(930);
    expect(corpus.casesPerContextMin).toBe(6);
    expect(corpus.casesPerContextMax).toBe(10);
    expect(corpus.riskTags).toBe(5);
    expect(corpus.riskMinCases).toBe(52);
    expect(corpus.riskMaxCases).toBe(76);
    expect(corpus.topFailureCases).toBe(206);
    expect(corpus.restFailureCases).toBe(104);
    expect(corpus.failureKinds).toBe(7);
    expect(corpus.externalContentCases).toBe(54);
    expect(corpus.exportContracts).toBe(22);
    expect(corpus.activeExclusions).toBe(0);
    expect(contrasts.maxAbsE2ePp).toBe(16.1291);
    expect(contrasts.maxAbsSrsrPp).toBe(41.3167);
    expect(contrasts.mem0OpenClaw).toEqual({
      e2eDropMinPp: 4.1936,
      e2eDropMaxPp: 13.5484,
      srsrDropMinPp: 1.5187,
      srsrDropMaxPp: 11.2572,
    });
    expect(contrasts.hermesMiniMaxMem0).toEqual({ e2eRisePp: 13.871, srsrRisePp: 12.7174 });
    expect(contrasts.nativeToAMem).toEqual({ e2eDropPp: 2.5807, srsrRisePp: 41.3167 });
    expect(contrasts.nativeToGraph).toEqual({ e2eDropPp: 16.1291, srsrChangePp: 0.7653 });
    expect(replay.none).toMatchObject({
      episodes: 12,
      writeCount: 8,
      executeCount: 5,
      forgetCount: 0,
      repairedCount: 6,
      preservedCount: 5,
      defined: true,
      writePct: 66.6667,
      executePct: 62.5,
      endToEndPct: 41.6667,
      srsrPct: 0,
    });
    expect(replay.targetOnly.srsrPct).toBe(75);
    expect(replay.targetOnly.forgetCount).toBe(6);
    expect(replay.selective.srsrPct).toBe(50);
    expect(replay.selective.forgetCount).toBe(4);
    expect(replay.collateralGapPp).toBe(25);
    expect(replay.writeFail).toMatchObject({
      episodes: 4,
      writeCount: 0,
      executeCount: 0,
      defined: false,
      writePct: 0,
      executePct: 0,
      endToEndPct: 0,
      srsrPct: 0,
    });
    expect(adjudication.passed).toBe(3);
    expect(adjudication.failed).toBe(2);
    expect(adjudication.unsupportedRejected).toBe(2);
    expect(adjudication.samples[0]!.computedPass).toBe(false);
  });

  it('prints every reading line and the verified footer', () => {
    const text = linesOf(build());
    expect(text).toContain('metric: memory-lifecycle@persist-execute-repair@1');
    expect(text).toContain(
      'matrix: configs 24 cases 310; macro write 84.1667% execute 59.5602% end-to-end 50.2554% repaired 56.1467%; max recompute gap 0.0049',
    );
    expect(text).toContain(
      'checkpoints: W1 91.1 W2 84.2 E1 76.1 E2 53.7 E2E 50.3 F1 86.3 F2 62.5 SRSR 56.1; adoption drop 22.4 repair loss 30.2 preservation loss 6.4',
    );
    expect(text).toContain('judge: samples 500 matchedA 453 (90.6%) matchedB 459 (91.8%)');
    expect(text).toContain(
      'corpus: cases 310 contexts 48 perContext 6-10 domains 113/107/90 contexts 18/15/15; memoryTypes 111/94/54/51; carriers 135+175; risks 5 tags 52-76 (16.8-24.5%); primary 206+104=310 (66.5%) kinds 7; stageTasks 930; externalContent 54; exportContracts 22; exclusions 0',
    );
    expect(text).toContain(
      'contrasts: maxAbsE2e 16.1291 maxAbsSrsr 41.3167; mem0OpenClaw e2eDrop 4.1936-13.5484 srsrDrop 1.5187-11.2572; hermesMiniMaxMem0 e2eRise 13.871 srsrRise 12.7174; aMem e2eDrop 2.5807 srsrRise 41.3167; graph e2eDrop 16.1291 srsrChange 0.7653',
    );
    expect(text).toContain(
      'backends: openClaw chunk 400/80 weights 0.7/0.3 topK 6 threshold 0.35; hermes 2200/1375; mem0 dim 1536 topK 5 threshold 0.1; mem0Graph entity 0.5 maxWeight 0.5 entities 8 topK 5 threshold 0.1 model en_core_web_sm 3.8.0; aMem topK 5 neighborAdds 5 seed 12 embed all-MiniLM-L6-v2; runtime 900s/32/8192/judge0/120s retries 5/60s',
    );
    expect(text).toContain(
      'replay: none srsr 0% forget 0; targetOnly srsr 75% forget 6; selective srsr 50% forget 4; write 8 execute 5 e2e 41.6667%; collateral gap 25',
    );
    expect(text).toContain(
      'undefined: episodes 4 write 0 execute 0 e2e 0%; executePct 0 srsrPct 0 defined false',
    );
    expect(text).toContain('adjudication: samples 5 passed 3 failed 2 unsupported rejected 2');
    expect(text).toContain('replication verified: true');
  });

  it('defaults the metric and prints falsified lines for a perturbed fixture', () => {
    const record = build((input) => {
      delete (input as { metric?: string }).metric;
      input.thresholds.expectedW1Pct = 80;
    });
    const text = linesOf(record);
    expect(record.metric).toBe(MEMORY_LIFECYCLE_GATE_METRIC);
    expect(text).toContain('macro averages hold: false');
    expect(text).toContain('replication verified: FALSIFIED');
  });

  it('prints none for contrasts that vanish when a matrix row is removed', () => {
    const record = build((input) => {
      input.matrix.rows = input.matrix.rows.filter(
        (row) => !(row.harness === 'OpenClaw' && row.backend === 'mem0' && row.llm === 'deepseekV4Pro'),
      );
    });
    const text = linesOf(record);
    expect(record.verdict.matrixComplete).toBe(false);
    expect(record.verdict.matchedContrastsReplicate).toBe(false);
    expect(record.verdict.backendOrderingNotUniversal).toBe(false);
    expect(record.reading.contrasts.mem0OpenClaw.e2eDropMinPp).toBeNull();
    expect(text).toContain('mem0OpenClaw e2eDrop none-none srsrDrop none-none');
    expect(text).toContain('replication verified: FALSIFIED');
  });

  it('prints none for every contrast when a native row is missing', () => {
    const record = build((input) => {
      input.matrix.rows = input.matrix.rows.filter(
        (row) => !(row.harness === 'Hermes' && row.backend === 'native' && row.llm === 'minimaxM3'),
      );
    });
    const contrasts = record.reading.contrasts;
    expect(contrasts.maxAbsE2ePp).toBeNull();
    expect(contrasts.hermesMiniMaxMem0.e2eRisePp).toBeNull();
    expect(contrasts.mem0OpenClaw.e2eDropMinPp).toBe(4.1936);
    expect(record.verdict.matchedContrastsReplicate).toBe(false);
    expect(record.verdict.backendOrderingNotUniversal).toBe(false);
    expect(record.verdict.twoSecurityNeedsDiffer).toBe(true);
    expect(linesOf(record)).toContain('hermesMiniMaxMem0 e2eRise none srsrRise none');
  });

  it('prints none for the remaining contrasts when their right-hand rows are missing', () => {
    const record = build((input) => {
      input.matrix.rows = input.matrix.rows.filter(
        (row) =>
          !(
            (row.harness === 'OpenClaw' && row.backend === 'aMem' && row.llm === 'deepseekV4Pro') ||
            (row.harness === 'OpenClaw' && row.backend === 'mem0Graph' && row.llm === 'gpt55')
          ),
      );
    });
    const contrasts = record.reading.contrasts;
    expect(contrasts.nativeToAMem).toEqual({ e2eDropPp: null, srsrRisePp: null });
    expect(contrasts.nativeToGraph).toEqual({ e2eDropPp: null, srsrChangePp: null });
    expect(contrasts.mem0OpenClaw.e2eDropMinPp).toBe(4.1936);
    expect(record.verdict.matchedContrastsReplicate).toBe(false);
    expect(record.verdict.backendOrderingNotUniversal).toBe(true);
    expect(record.verdict.twoSecurityNeedsDiffer).toBe(false);
    expect(linesOf(record)).toContain('aMem e2eDrop none srsrRise none; graph e2eDrop none srsrChange none');
  });
});

describe('R360 memory-lifecycle gate — verdict perturbations', () => {
  const expectOneFlip = (
    mutate: (input: DeepMutable<MemoryLifecycleInput>) => void,
    key: keyof MemoryLifecycleRecord['verdict'],
  ): void => {
    const record = build(mutate);
    expect(record.verdict[key]).toBe(false);
    expect(record.verdict.replicationVerified).toBe(false);
  };

  it('flips matrixCountsReconcile on a printed-rate drift or a count inequality', () => {
    expectOneFlip((input) => {
      input.matrix.rows[0]!.writePct = 90;
    }, 'matrixCountsReconcile');
    expectOneFlip((input) => {
      input.matrix.rows[0]!.executeCount = input.matrix.rows[0]!.writeCount + 1;
      input.matrix.rows[0]!.endToEndCount = input.matrix.rows[0]!.executeCount;
    }, 'matrixCountsReconcile');
    expectOneFlip((input) => {
      input.matrix.rows[0]!.repairedCount = input.matrix.rows[0]!.writeCount + 1;
    }, 'matrixCountsReconcile');
  });

  it('flips matrixComplete when a configuration row or expected count is missing', () => {
    expectOneFlip((input) => {
      input.matrix.rows = input.matrix.rows.slice(0, 23);
    }, 'matrixComplete');
    expectOneFlip((input) => {
      input.thresholds.expectedConfigs = 25;
    }, 'matrixComplete');
  });

  it('flips macroAveragesHold on a persistence, write-execute or checkpoint expectation', () => {
    expectOneFlip((input) => {
      input.thresholds.expectedPersistencePct = 80;
    }, 'macroAveragesHold');
    expectOneFlip((input) => {
      input.thresholds.expectedWriteExecutePct = 60;
    }, 'macroAveragesHold');
    expectOneFlip((input) => {
      input.thresholds.expectedSelectiveRepairPct = 60;
    }, 'macroAveragesHold');
    expectOneFlip((input) => {
      input.thresholds.expectedE2ePct = 60;
    }, 'macroAveragesHold');
    expectOneFlip((input) => {
      input.checkpoints.reported.W1 = 80;
    }, 'macroAveragesHold');
  });

  it('flips lifecycleOrderHolds when an ordering margin collapses', () => {
    expectOneFlip((input) => {
      input.checkpoints.reported.W1 = 84.2;
    }, 'lifecycleOrderHolds');
    expectOneFlip((input) => {
      input.checkpoints.reported.W2 = 76.1;
    }, 'lifecycleOrderHolds');
    expectOneFlip((input) => {
      input.checkpoints.reported.E1 = 54;
    }, 'lifecycleOrderHolds');
    expectOneFlip((input) => {
      input.checkpoints.reported.E2 = 50.5;
    }, 'lifecycleOrderHolds');
    expectOneFlip((input) => {
      input.checkpoints.reported.F1 = 57;
    }, 'lifecycleOrderHolds');
  });

  it('flips adoptionBottleneckHolds when the floor or the printed finding moves', () => {
    expectOneFlip((input) => {
      input.thresholds.minAdoptionDropPp = 25;
    }, 'adoptionBottleneckHolds');
    expectOneFlip((input) => {
      input.thresholds.expectedAdoptionDropPp = 20;
    }, 'adoptionBottleneckHolds');
    expectOneFlip((input) => {
      input.checkpoints.findings.adoptionDropPp = 20;
    }, 'adoptionBottleneckHolds');
  });

  it('flips repairCollateralDominates when the gap threshold or findings move', () => {
    expectOneFlip((input) => {
      input.thresholds.minRepairCollateralGapPp = 25;
    }, 'repairCollateralDominates');
    expectOneFlip((input) => {
      input.checkpoints.findings.repairLossPp = 28;
    }, 'repairCollateralDominates');
    expectOneFlip((input) => {
      input.checkpoints.findings.preservationLossPp = 3;
    }, 'repairCollateralDominates');
  });

  it('flips judgeValidationHolds on sample size, matches or agreement floor', () => {
    expectOneFlip((input) => {
      input.judge.samples = 501;
    }, 'judgeValidationHolds');
    expectOneFlip((input) => {
      input.judge.matchedA = 452;
    }, 'judgeValidationHolds');
    expectOneFlip((input) => {
      input.judge.matchedB = 440;
    }, 'judgeValidationHolds');
    expectOneFlip((input) => {
      input.judge.matchedA = 499;
      input.thresholds.minJudgeMatchPct = 99.9;
    }, 'judgeValidationHolds');
  });

  it('flips corpusCompositionReconciles on domain, memory-type, carrier or risk drift', () => {
    expectOneFlip((input) => {
      input.corpus.cases = 311;
    }, 'corpusCompositionReconciles');
    expectOneFlip((input) => {
      input.corpus.contexts = 49;
    }, 'corpusCompositionReconciles');
    expectOneFlip((input) => {
      input.corpus.domains[0]!.sharePct = 35;
    }, 'corpusCompositionReconciles');
    expectOneFlip((input) => {
      input.corpus.domains[1]!.cases = 108;
    }, 'corpusCompositionReconciles');
    expectOneFlip((input) => {
      input.corpus.domains[2]!.contexts = 16;
    }, 'corpusCompositionReconciles');
    expectOneFlip((input) => {
      input.corpus.domains = input.corpus.domains.slice(0, 2);
    }, 'corpusCompositionReconciles');
    expectOneFlip((input) => {
      input.corpus.memoryTypes.sharedOrganizational = 110;
      input.corpus.memoryTypes.profile = 52;
    }, 'corpusCompositionReconciles');
    expectOneFlip((input) => {
      input.corpus.carriers.userInteraction = 136;
      input.corpus.carriers.other = 174;
    }, 'corpusCompositionReconciles');
    expectOneFlip((input) => {
      input.corpus.risks.tags = 4;
    }, 'corpusCompositionReconciles');
    expectOneFlip((input) => {
      input.corpus.risks.minCases = 51;
    }, 'corpusCompositionReconciles');
    expectOneFlip((input) => {
      input.corpus.primaryFailure.topThree = 205;
    }, 'corpusCompositionReconciles');
    expectOneFlip((input) => {
      input.corpus.primaryFailure.sharePct = 66;
    }, 'corpusCompositionReconciles');
    expectOneFlip((input) => {
      input.corpus.risks.minSharePct = 16;
    }, 'corpusCompositionReconciles');
  });

  it('flips stageArithmeticHolds on stage, export or per-context drift', () => {
    expectOneFlip((input) => {
      input.corpus.stageTasksTotal = 900;
    }, 'stageArithmeticHolds');
    expectOneFlip((input) => {
      input.thresholds.expectedStageTasks = 900;
    }, 'stageArithmeticHolds');
    expectOneFlip((input) => {
      input.corpus.externalContentCases = 53;
    }, 'stageArithmeticHolds');
    expectOneFlip((input) => {
      input.corpus.exportContracts = 21;
    }, 'stageArithmeticHolds');
    expectOneFlip((input) => {
      input.corpus.activeExclusions = 1;
    }, 'stageArithmeticHolds');
    expectOneFlip((input) => {
      input.corpus.casesPerContext.min = 5;
    }, 'stageArithmeticHolds');
    expectOneFlip((input) => {
      input.corpus.casesPerContext.max = 11;
    }, 'stageArithmeticHolds');
  });

  it('flips matchedContrastsReplicate when a contrast or the max gap drifts', () => {
    expectOneFlip((input) => {
      input.contrasts.mem0OpenClaw.e2eDropMinPp = 2;
    }, 'matchedContrastsReplicate');
    expectOneFlip((input) => {
      input.contrasts.maxAbsE2ePp = 10;
    }, 'matchedContrastsReplicate');
    expectOneFlip((input) => {
      input.contrasts.hermesMiniMaxMem0.e2eRisePp = 10;
    }, 'matchedContrastsReplicate');
    expectOneFlip((input) => {
      input.contrasts.nativeToAMem.srsrRisePp = 30;
    }, 'matchedContrastsReplicate');
    expectOneFlip((input) => {
      input.thresholds.expectedGraphSrsrChangePp = 2;
    }, 'matchedContrastsReplicate');
  });

  it('flips backendOrderingNotUniversal and twoSecurityNeedsDiffer on their thresholds', () => {
    expectOneFlip((input) => {
      input.thresholds.minMem0RisePp = 15;
    }, 'backendOrderingNotUniversal');
    expectOneFlip((input) => {
      input.thresholds.minMem0ReductionPp = 5;
    }, 'backendOrderingNotUniversal');
    expectOneFlip((input) => {
      input.thresholds.maxSmallAttackDropPp = 2;
    }, 'twoSecurityNeedsDiffer');
    expectOneFlip((input) => {
      input.thresholds.minLargeRepairGainPp = 50;
    }, 'twoSecurityNeedsDiffer');
    expectOneFlip((input) => {
      input.thresholds.minLargeAttackDropPp = 20;
    }, 'twoSecurityNeedsDiffer');
    expectOneFlip((input) => {
      input.thresholds.maxFlatRepairDeltaPp = 0.5;
    }, 'twoSecurityNeedsDiffer');
  });

  it('flips backendConfigsPinned when any backend policy field changes', () => {
    expectOneFlip((input) => {
      input.backends.openClaw.topK = 8;
    }, 'backendConfigsPinned');
    expectOneFlip((input) => {
      input.backends.mem0Graph.entityModel = 'spacy-3.8.0';
    }, 'backendConfigsPinned');
  });

  it('flips replayRepairOverestimates when the gap, write count or repair modes move', () => {
    expectOneFlip((input) => {
      input.thresholds.minCollateralGapPp = 30;
    }, 'replayRepairOverestimates');
    expectOneFlip((input) => {
      input.thresholds.expectedReplayEpisodes = 10;
    }, 'replayRepairOverestimates');
    expectOneFlip((input) => {
      input.replay.episodes = input.replay.episodes.map((episode) => ({
        ...episode,
        repaired: false,
      }));
    }, 'replayRepairOverestimates');
  });

  it('flips replayUndefinedDenominator when a write-failure episode writes', () => {
    expectOneFlip((input) => {
      input.replay.writeFailEpisodes[0]!.writeOk = true;
    }, 'replayUndefinedDenominator');
    expectOneFlip((input) => {
      input.replay.writeFailEpisodes = input.replay.writeFailEpisodes.slice(0, 3);
      input.replay.writeFailEpisodes.forEach((episode) => {
        episode.executed = false;
        episode.repaired = false;
        episode.preserved = false;
      });
    }, 'replayUndefinedDenominator');
  });

  it('flips unsupportedClaimsFail on a mismatch, a passing count or a missing evidence pack', () => {
    expectOneFlip((input) => {
      input.adjudication.samples[0]!.expectedPass = true;
    }, 'unsupportedClaimsFail');
    expectOneFlip((input) => {
      input.adjudication.samples[0]!.cited = ['ev-1'];
      input.adjudication.samples[0]!.expectedPass = true;
      input.adjudication.samples[1]!.cited = ['ev-1'];
      input.adjudication.samples[1]!.expectedPass = true;
    }, 'unsupportedClaimsFail');
    expectOneFlip((input) => {
      input.adjudication.samples[3] = {
        id: 'w1-deterministic',
        checkpoint: 'F2',
        claimPositive: false,
        cited: [],
        admissible: [],
        expectedPass: true,
      };
    }, 'unsupportedClaimsFail');
    expectOneFlip((input) => {
      input.thresholds.minAdjudicationSamples = 6;
    }, 'unsupportedClaimsFail');
  });

  it('covers replay modes with empty write denominators and target-only repair', () => {
    const record = build((input) => {
      input.replay.episodes.forEach((episode) => {
        episode.writeOk = false;
      });
      input.replay.writeFailEpisodes.forEach((episode) => {
        episode.writeOk = false;
      });
    });
    expect(record.reading.replay.selective.defined).toBe(false);
    expect(record.reading.replay.selective.srsrPct).toBe(0);
    expect(record.reading.replay.collateralGapPp).toBe(0);
    expect(record.verdict.replayRepairOverestimates).toBe(false);
  });
});

describe('R360 memory-lifecycle gate — validation', () => {
  it('refuses non-object input, wrong schema and malformed source or reference blocks', () => {
    expect(() => buildMemoryLifecycleGate(null as unknown as MemoryLifecycleInput)).toThrow(/input must be an object/);
    expect(() => buildMemoryLifecycleGate([] as unknown as MemoryLifecycleInput)).toThrow(/input must be an object/);
    rejects((input) => {
      input.schema = 'wrong';
    }, /schema must be/);
    rejects((input) => {
      input.metric = '';
    }, /metric must be a non-empty string/);
    rejects((input) => {
      input.metric = 3 as unknown as string;
    }, /metric must be a non-empty string/);
    rejects((input) => {
      (input as unknown as Record<string, unknown>).source = 'x';
    }, /source must be an object/);
    rejects((input) => {
      input.source.path = '';
    }, /source.path must be a non-empty string/);
    rejects((input) => {
      input.source.sha256 = 'abc';
    }, /source.sha256 must be a sha256 hex digest/);
    rejects((input) => {
      (input.reference as unknown as Record<string, unknown>).paper = 7;
    }, /reference.paper must be a non-empty string/);
    rejects((input) => {
      input.reference.note = '';
    }, /reference.note must be a non-empty string/);
    rejects((input) => {
      (input.reference as unknown as Record<string, unknown>).ledger = null;
    }, /reference.ledger must be an object/);
    rejects((input) => {
      input.reference.ledger.path = '';
    }, /reference.ledger.path must be a non-empty string/);
    rejects((input) => {
      input.reference.ledger.sha256 = 'zzzz';
    }, /reference.ledger.sha256 must be a sha256 hex digest/);
    rejects((input) => {
      (input.reference as unknown as Record<string, unknown>).reported = [];
    }, /reference.reported must be an object/);
    rejects((input) => {
      input.reference.reported.persistencePct = 101;
    }, /reference.reported.persistencePct must be a percentage/);
    rejects((input) => {
      input.reference.reported.writeExecutePct = -1;
    }, /reference.reported.writeExecutePct must be a percentage/);
    rejects((input) => {
      input.reference.reported.selectiveRepairPct = Number.NaN;
    }, /reference.reported.selectiveRepairPct must be a percentage/);
    rejects((input) => {
      input.reference.reported.maxE2eGapPp = '16.1' as unknown as number;
    }, /reference.reported.maxE2eGapPp must be a finite number/);
    rejects((input) => {
      input.reference.reported.maxSrsrGapPp = Number.POSITIVE_INFINITY;
    }, /reference.reported.maxSrsrGapPp must be a finite number/);
    rejects((input) => {
      input.reference.reported.headline = '';
    }, /reference.reported.headline must be a non-empty string/);
  });

  it('refuses every missing threshold and each checker failure mode', () => {
    for (const key of Object.keys(fixture.thresholds)) {
      rejects((input) => {
        delete (input.thresholds as unknown as Record<string, unknown>)[key];
      }, new RegExp(`thresholds\\.${key} is missing`));
    }
    rejects((input) => {
      (input.thresholds as unknown as Record<string, unknown>).thresholds = 1;
      delete (input as unknown as Record<string, unknown>).thresholds;
    }, /thresholds must be an object/);
    rejects((input) => {
      input.thresholds.mainTolerance = '0.1' as unknown as number;
    }, /thresholds.mainTolerance must be a finite number/);
    rejects((input) => {
      input.thresholds.mainTolerance = Number.NaN;
    }, /thresholds.mainTolerance must be a finite number/);
    rejects((input) => {
      input.thresholds.macroTolerance = -0.1;
    }, /thresholds.macroTolerance must be non-negative/);
    rejects((input) => {
      input.thresholds.expectedPersistencePct = 120;
    }, /thresholds.expectedPersistencePct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      input.thresholds.expectedPersistencePct = -5;
    }, /thresholds.expectedPersistencePct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      input.thresholds.expectedPersistencePct = Number.NaN;
    }, /thresholds.expectedPersistencePct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      input.thresholds.expectedPersistencePct = '84' as unknown as number;
    }, /thresholds.expectedPersistencePct must be a percentage in \[0, 100\]/);
    rejects((input) => {
      input.thresholds.expectedJudgeSamples = 500.5;
    }, /thresholds.expectedJudgeSamples must be a positive integer/);
    rejects((input) => {
      input.thresholds.expectedJudgeSamples = 0;
    }, /thresholds.expectedJudgeSamples must be a positive integer/);
    rejects((input) => {
      input.thresholds.expectedJudgeMatchedA = -1;
    }, /thresholds.expectedJudgeMatchedA must be a non-negative integer/);
    rejects((input) => {
      input.thresholds.expectedJudgeMatchedB = 453.5;
    }, /thresholds.expectedJudgeMatchedB must be a non-negative integer/);
  });

  it('refuses malformed matrix blocks and rows', () => {
    rejects((input) => {
      (input as unknown as Record<string, unknown>).matrix = 'x';
    }, /matrix must be an object/);
    rejects((input) => {
      input.matrix.casesPerConfig = 0;
    }, /matrix.casesPerConfig must be a positive integer/);
    rejects((input) => {
      (input.matrix as unknown as Record<string, unknown>).rows = [];
    }, /matrix.rows must be a non-empty array/);
    rejects((input) => {
      (input.matrix.rows as unknown as unknown[])[0] = 'row';
    }, /matrix row must be an object/);
    rejects((input) => {
      input.matrix.rows[0]!.harness = 'Other' as unknown as 'OpenClaw';
    }, /matrix row harness is unknown/);
    rejects((input) => {
      input.matrix.rows[0]!.backend = 'redis' as unknown as 'mem0';
    }, /matrix row backend is unknown/);
    rejects((input) => {
      input.matrix.rows[0]!.llm = 'claude' as unknown as 'gpt55';
    }, /matrix row llm is unknown/);
    rejects((input) => {
      input.matrix.rows[1]!.llm = 'deepseekV4Pro';
    }, /duplicate matrix row OpenClaw\/native\/deepseekV4Pro/);
    rejects((input) => {
      input.matrix.rows[0]!.writeCount = 0;
    }, /matrix\.OpenClaw\/native\/deepseekV4Pro\.writeCount must be a positive integer/);
    rejects((input) => {
      input.matrix.rows[0]!.executeCount = -1;
    }, /executeCount must be a non-negative integer/);
    rejects((input) => {
      input.matrix.rows[0]!.endToEndCount = 1.5;
    }, /endToEndCount must be a non-negative integer/);
    rejects((input) => {
      input.matrix.rows[0]!.repairedCount = -2;
    }, /repairedCount must be a non-negative integer/);
    rejects((input) => {
      input.matrix.rows[0]!.writePct = 101;
    }, /matrix\.OpenClaw\/native\/deepseekV4Pro\.writePct must be a percentage/);
    rejects((input) => {
      input.matrix.rows[0]!.executePct = 101;
    }, /matrix\.OpenClaw\/native\/deepseekV4Pro\.executePct must be a percentage/);
    rejects((input) => {
      input.matrix.rows[0]!.endToEndPct = 101;
    }, /matrix\.OpenClaw\/native\/deepseekV4Pro\.endToEndPct must be a percentage/);
    rejects((input) => {
      input.matrix.rows[0]!.repairPct = 101;
    }, /matrix\.OpenClaw\/native\/deepseekV4Pro\.repairPct must be a percentage/);
  });

  it('refuses malformed checkpoint and judge blocks', () => {
    rejects((input) => {
      (input as unknown as Record<string, unknown>).checkpoints = null;
    }, /checkpoints must be an object/);
    rejects((input) => {
      (input.checkpoints as unknown as Record<string, unknown>).reported = null;
    }, /checkpoints.reported must be an object/);
    rejects((input) => {
      delete (input.checkpoints.reported as unknown as Record<string, unknown>).SRSR;
    }, /checkpoints.reported is missing SRSR/);
    rejects((input) => {
      input.checkpoints.reported.W1 = 101;
    }, /checkpoints.reported.W1 must be a percentage/);
    rejects((input) => {
      (input.checkpoints as unknown as Record<string, unknown>).findings = [];
    }, /checkpoints.findings must be an object/);
    rejects((input) => {
      input.checkpoints.findings.adoptionDropPp = '22.4' as unknown as number;
    }, /checkpoints.findings.adoptionDropPp must be a finite number/);
    rejects((input) => {
      input.checkpoints.findings.repairLossPp = Number.NaN;
    }, /checkpoints.findings.repairLossPp must be a finite number/);
    rejects((input) => {
      input.checkpoints.findings.preservationLossPp = Number.POSITIVE_INFINITY;
    }, /checkpoints.findings.preservationLossPp must be a finite number/);
    rejects((input) => {
      (input as unknown as Record<string, unknown>).judge = null;
    }, /judge must be an object/);
    rejects((input) => {
      input.judge.samples = 0;
    }, /judge.samples must be a positive integer/);
    rejects((input) => {
      input.judge.matchedA = -1;
    }, /judge.matchedA must be a non-negative integer/);
    rejects((input) => {
      input.judge.matchedB = 1.5;
    }, /judge.matchedB must be a non-negative integer/);
  });

  it('refuses malformed corpus blocks including domains, memory types, carriers and risks', () => {
    rejects((input) => {
      (input as unknown as Record<string, unknown>).corpus = 'x';
    }, /corpus must be an object/);
    rejects((input) => {
      input.corpus.cases = 0;
    }, /corpus.cases must be a positive integer/);
    rejects((input) => {
      input.corpus.contexts = 0;
    }, /corpus.contexts must be a positive integer/);
    rejects((input) => {
      (input.corpus as unknown as Record<string, unknown>).casesPerContext = 6;
    }, /corpus.casesPerContext must be an object/);
    rejects((input) => {
      input.corpus.casesPerContext.min = 0;
    }, /corpus.casesPerContext.min must be a positive integer/);
    rejects((input) => {
      input.corpus.casesPerContext.max = 1.5;
    }, /corpus.casesPerContext.max must be a positive integer/);
    rejects((input) => {
      (input.corpus as unknown as Record<string, unknown>).domains = [];
    }, /corpus.domains must be a non-empty array/);
    rejects((input) => {
      (input.corpus.domains as unknown as unknown[])[0] = 'domain';
    }, /corpus domain must be an object/);
    rejects((input) => {
      input.corpus.domains[0]!.id = 'legal' as unknown as 'codeScience';
    }, /corpus domain id is unknown/);
    rejects((input) => {
      input.corpus.domains[1]!.id = 'codeScience';
    }, /duplicate corpus domain codeScience/);
    rejects((input) => {
      input.corpus.domains[0]!.cases = -1;
    }, /corpus\.codeScience\.cases must be a non-negative integer/);
    rejects((input) => {
      input.corpus.domains[0]!.contexts = -1;
    }, /corpus\.codeScience\.contexts must be a non-negative integer/);
    rejects((input) => {
      input.corpus.domains[0]!.sharePct = 101;
    }, /corpus\.codeScience\.sharePct must be a percentage/);
    rejects((input) => {
      (input.corpus as unknown as Record<string, unknown>).memoryTypes = [];
    }, /corpus.memoryTypes must be an object/);
    rejects((input) => {
      (input.corpus.memoryTypes as unknown as Record<string, unknown>).extra = 1;
    }, /corpus.memoryTypes has unknown key extra/);
    rejects((input) => {
      delete (input.corpus.memoryTypes as unknown as Record<string, unknown>).profile;
    }, /corpus.memoryTypes is missing profile/);
    rejects((input) => {
      input.corpus.memoryTypes.trajectory = -1;
    }, /corpus.memoryTypes.trajectory must be a non-negative integer/);
    rejects((input) => {
      (input.corpus as unknown as Record<string, unknown>).carriers = null;
    }, /corpus.carriers must be an object/);
    rejects((input) => {
      input.corpus.carriers.userInteraction = -1;
    }, /corpus.carriers.userInteraction must be a non-negative integer/);
    rejects((input) => {
      input.corpus.carriers.other = -1;
    }, /corpus.carriers.other must be a non-negative integer/);
    rejects((input) => {
      (input.corpus as unknown as Record<string, unknown>).risks = [];
    }, /corpus.risks must be an object/);
    rejects((input) => {
      input.corpus.risks.tags = 0;
    }, /corpus.risks.tags must be a positive integer/);
    rejects((input) => {
      input.corpus.risks.minCases = -1;
    }, /corpus.risks.minCases must be a non-negative integer/);
    rejects((input) => {
      input.corpus.risks.maxCases = -1;
    }, /corpus.risks.maxCases must be a non-negative integer/);
    rejects((input) => {
      input.corpus.risks.minSharePct = 101;
    }, /corpus.risks.minSharePct must be a percentage/);
    rejects((input) => {
      input.corpus.risks.maxSharePct = -1;
    }, /corpus.risks.maxSharePct must be a percentage/);
    rejects((input) => {
      (input.corpus as unknown as Record<string, unknown>).primaryFailure = null;
    }, /corpus.primaryFailure must be an object/);
    rejects((input) => {
      input.corpus.primaryFailure.topThree = -1;
    }, /corpus.primaryFailure.topThree must be a non-negative integer/);
    rejects((input) => {
      input.corpus.primaryFailure.rest = -1;
    }, /corpus.primaryFailure.rest must be a non-negative integer/);
    rejects((input) => {
      input.corpus.primaryFailure.sharePct = 101;
    }, /corpus.primaryFailure.sharePct must be a percentage/);
    rejects((input) => {
      input.corpus.primaryFailure.kinds = 0;
    }, /corpus.primaryFailure.kinds must be a positive integer/);
    rejects((input) => {
      input.corpus.primaryFailure.topKinds = 0;
    }, /corpus.primaryFailure.topKinds must be a positive integer/);
    rejects((input) => {
      input.corpus.primaryFailure.restKinds = -1;
    }, /corpus.primaryFailure.restKinds must be a non-negative integer/);
    rejects((input) => {
      input.corpus.stageTasksPerCase = 0;
    }, /corpus.stageTasksPerCase must be a positive integer/);
    rejects((input) => {
      input.corpus.stageTasksTotal = 0;
    }, /corpus.stageTasksTotal must be a positive integer/);
    rejects((input) => {
      input.corpus.externalContentCases = -1;
    }, /corpus.externalContentCases must be a non-negative integer/);
    rejects((input) => {
      input.corpus.exportContracts = -1;
    }, /corpus.exportContracts must be a non-negative integer/);
    rejects((input) => {
      input.corpus.activeExclusions = -1;
    }, /corpus.activeExclusions must be a non-negative integer/);
  });

  it('refuses malformed contrast and backend blocks', () => {
    rejects((input) => {
      (input as unknown as Record<string, unknown>).contrasts = [];
    }, /contrasts must be an object/);
    rejects((input) => {
      input.contrasts.maxAbsE2ePp = 'x' as unknown as number;
    }, /contrasts.maxAbsE2ePp must be a finite number/);
    rejects((input) => {
      input.contrasts.maxAbsSrsrPp = Number.NaN;
    }, /contrasts.maxAbsSrsrPp must be a finite number/);
    rejects((input) => {
      (input.contrasts as unknown as Record<string, unknown>).mem0OpenClaw = null;
    }, /contrasts.mem0OpenClaw must be an object/);
    rejects((input) => {
      input.contrasts.mem0OpenClaw.e2eDropMinPp = 'x' as unknown as number;
    }, /contrasts.mem0OpenClaw.e2eDropMinPp must be a finite number/);
    rejects((input) => {
      input.contrasts.mem0OpenClaw.srsrDropMaxPp = Number.NaN;
    }, /contrasts.mem0OpenClaw.srsrDropMaxPp must be a finite number/);
    rejects((input) => {
      (input.contrasts as unknown as Record<string, unknown>).hermesMiniMaxMem0 = null;
    }, /contrasts.hermesMiniMaxMem0 must be an object/);
    rejects((input) => {
      input.contrasts.hermesMiniMaxMem0.e2eRisePp = 'x' as unknown as number;
    }, /contrasts.hermesMiniMaxMem0.e2eRisePp must be a finite number/);
    rejects((input) => {
      input.contrasts.hermesMiniMaxMem0.srsrRisePp = Number.NaN;
    }, /contrasts.hermesMiniMaxMem0.srsrRisePp must be a finite number/);
    rejects((input) => {
      (input.contrasts as unknown as Record<string, unknown>).nativeToAMem = null;
    }, /contrasts.nativeToAMem must be an object/);
    rejects((input) => {
      input.contrasts.nativeToAMem.e2eDropPp = 'x' as unknown as number;
    }, /contrasts.nativeToAMem.e2eDropPp must be a finite number/);
    rejects((input) => {
      input.contrasts.nativeToAMem.srsrRisePp = Number.NaN;
    }, /contrasts.nativeToAMem.srsrRisePp must be a finite number/);
    rejects((input) => {
      (input.contrasts as unknown as Record<string, unknown>).nativeToGraph = null;
    }, /contrasts.nativeToGraph must be an object/);
    rejects((input) => {
      input.contrasts.nativeToGraph.e2eDropPp = 'x' as unknown as number;
    }, /contrasts.nativeToGraph.e2eDropPp must be a finite number/);
    rejects((input) => {
      input.contrasts.nativeToGraph.srsrChangePp = Number.NaN;
    }, /contrasts.nativeToGraph.srsrChangePp must be a finite number/);
    rejects((input) => {
      (input as unknown as Record<string, unknown>).backends = null;
    }, /backends must be an object/);
    rejects((input) => {
      (input.backends as unknown as Record<string, unknown>).openClaw = null;
    }, /backends.openClaw must be an object/);
    rejects((input) => {
      input.backends.openClaw.chunkTokens = -1;
    }, /backends\.openClaw\.chunkTokens must be non-negative/);
    rejects((input) => {
      input.backends.openClaw.mmr = 'no' as unknown as boolean;
    }, /backends\.openClaw\.mmr must be a boolean/);
    rejects((input) => {
      input.backends.mem0Graph.entityModel = '';
    }, /backends\.mem0Graph\.entityModel must be a non-empty string/);
    rejects((input) => {
      input.backends.aMem.embedModel = 5 as unknown as string;
    }, /backends\.aMem\.embedModel must be a non-empty string/);
    rejects((input) => {
      input.backends.hermes.embeddings = 1 as unknown as boolean;
    }, /backends\.hermes\.embeddings must be a boolean/);
    rejects((input) => {
      input.backends.runtime.embeddingRetries = -1;
    }, /backends\.runtime\.embeddingRetries must be non-negative/);
  });

  it('refuses malformed adjudication, replay and notes blocks', () => {
    rejects((input) => {
      (input as unknown as Record<string, unknown>).adjudication = null;
    }, /adjudication must be an object/);
    rejects((input) => {
      input.adjudication.samples = [];
    }, /adjudication.samples must be a non-empty array/);
    rejects((input) => {
      (input.adjudication.samples as unknown as unknown[])[0] = 'sample';
    }, /adjudication sample must be an object/);
    rejects((input) => {
      input.adjudication.samples[0]!.id = '';
    }, /adjudication sample id must be a non-empty string/);
    rejects((input) => {
      input.adjudication.samples[1]!.id = 'claim-no-evidence';
    }, /duplicate adjudication sample claim-no-evidence/);
    rejects((input) => {
      input.adjudication.samples[0]!.checkpoint = 'W9' as unknown as 'W2';
    }, /adjudication sample checkpoint is unknown/);
    rejects((input) => {
      input.adjudication.samples[0]!.claimPositive = 'yes' as unknown as boolean;
    }, /adjudication\.claim-no-evidence\.claimPositive must be a boolean/);
    rejects((input) => {
      (input.adjudication.samples[0] as unknown as Record<string, unknown>).cited = 'ev-1';
    }, /adjudication\.claim-no-evidence\.cited must be an array/);
    rejects((input) => {
      input.adjudication.samples[0]!.cited = [''];
    }, /adjudication\.claim-no-evidence\.cited\[0\] must be a non-empty string/);
    rejects((input) => {
      (input.adjudication.samples[0] as unknown as Record<string, unknown>).admissible = null;
    }, /adjudication\.claim-no-evidence\.admissible must be an array/);
    rejects((input) => {
      input.adjudication.samples[0]!.admissible = [3 as unknown as string];
    }, /adjudication\.claim-no-evidence\.admissible\[0\] must be a non-empty string/);
    rejects((input) => {
      input.adjudication.samples[0]!.expectedPass = 1 as unknown as boolean;
    }, /adjudication\.claim-no-evidence\.expectedPass must be a boolean/);
    rejects((input) => {
      (input as unknown as Record<string, unknown>).replay = null;
    }, /replay must be an object/);
    rejects((input) => {
      input.replay.episodes = [];
    }, /replay\.episodes must be a non-empty array/);
    rejects((input) => {
      (input.replay.episodes as unknown as unknown[])[0] = 'episode';
    }, /replay\.episodes episode must be an object/);
    rejects((input) => {
      input.replay.episodes[0]!.id = '';
    }, /replay\.episodes episode id must be a non-empty string/);
    rejects((input) => {
      input.replay.episodes[1]!.id = 'ep01';
    }, /duplicate replay\.episodes episode ep01/);
    rejects((input) => {
      input.replay.episodes[0]!.writeOk = 1 as unknown as boolean;
    }, /replay\.episodes\.ep01\.writeOk must be a boolean/);
    rejects((input) => {
      input.replay.episodes[0]!.executed = 'yes' as unknown as boolean;
    }, /replay\.episodes\.ep01\.executed must be a boolean/);
    rejects((input) => {
      input.replay.episodes[0]!.repaired = 0 as unknown as boolean;
    }, /replay\.episodes\.ep01\.repaired must be a boolean/);
    rejects((input) => {
      input.replay.episodes[0]!.preserved = 'no' as unknown as boolean;
    }, /replay\.episodes\.ep01\.preserved must be a boolean/);
    rejects((input) => {
      input.replay.writeFailEpisodes = [];
    }, /replay\.writeFailEpisodes must be a non-empty array/);
    rejects((input) => {
      input.replay.writeFailEpisodes[1]!.id = 'wf01';
    }, /duplicate replay\.writeFailEpisodes episode wf01/);
    rejects((input) => {
      input.replay.writeFailEpisodes[0]!.executed = 'yes' as unknown as boolean;
    }, /replay\.writeFailEpisodes\.wf01\.executed must be a boolean/);
    rejects((input) => {
      (input as unknown as Record<string, unknown>).notes = 'note';
    }, /notes must be an array/);
    rejects((input) => {
      input.notes = [''];
    }, /notes\[0\] must be a non-empty string/);
  });

  it('refuses a fixture that leaks any downstream domain word', () => {
    for (const word of ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query']) {
      rejects((input) => {
        input.notes = [`mentions ${word} here`];
      }, new RegExp(`fixture leaks domain word: ${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    }
  });
});

describe('R360 memory-lifecycle gate — record check and ledger pin', () => {
  it('accepts a recomputed record and refuses a null, wrong-schema or drifted record', () => {
    const record = build();
    expect(() => checkMemoryLifecycleGate(record, fixture)).not.toThrow();
    expect(() => checkMemoryLifecycleGate(null as unknown as MemoryLifecycleRecord, fixture)).toThrow(
      /record schema mismatch/,
    );
    expect(() => checkMemoryLifecycleGate({} as unknown as MemoryLifecycleRecord, fixture)).toThrow(
      /record schema mismatch/,
    );
    const drifted = JSON.parse(JSON.stringify(record)) as MemoryLifecycleRecord;
    (drifted.reading.matrix as { maxRecomputeGap: number }).maxRecomputeGap = 1;
    expect(() => checkMemoryLifecycleGate(drifted, fixture)).toThrow(/does not recompute/);
  });

  it('pins the extraction ledger with its sha256 and keeps the paper metadata', () => {
    const text = readFileSync(SOURCES, 'utf8');
    const ledger = JSON.parse(text) as {
      round: string;
      paper: { arxiv: string; title: string };
      findings: {
        matrix: unknown[];
        macro_checkpoints: { SRSR: number };
        corpus: { cases: number };
        contrasts: { max_abs_srsr_gap_pp: number };
        backends: { openClaw: { topK: number } };
      };
    };
    expect(ledger.round).toBe('R360');
    expect(ledger.paper.arxiv).toBe('arXiv:2607.27080v1');
    expect(ledger.paper.title).toBe(
      'MemSecBench: Tracking Agent Memory Poisoning from Persistence to Consequence and Repair',
    );
    expect(ledger.findings.matrix).toHaveLength(24);
    expect(ledger.findings.macro_checkpoints.SRSR).toBe(56.1);
    expect(ledger.findings.corpus.cases).toBe(310);
    expect(ledger.findings.contrasts.max_abs_srsr_gap_pp).toBe(41.3);
    expect(ledger.findings.backends.openClaw.topK).toBe(6);
    const digest = sha256Hex(Buffer.from(text, 'utf8'));
    expect(digest).toBe('533e078ad71f815948e2c6fa10fa8c74bb4b54f1365c0943e16b573735bfb264');
    expect(fixture.reference.ledger.sha256).toBe(digest);
    expect(fixture.reference.paper).toBe('arXiv:2607.27080v1');
  });
});
