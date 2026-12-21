/**
 * R360 — memory lifecycle security: a malicious instruction that survives Write must still be
 * recalled, adopted and externalized, and a poisoned memory state must later be repaired without
 * losing the benign memories that were required; no single memory backend is safer on every axis.
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R355 stopped the persistence of synthesized errors, R359 joined stale facts and poisoning under
 * one write decision. arXiv 2607.27080v1 (MemSecBench) traces the *same* malicious semantics through
 * a controlled Write--Execute--Forget lifecycle across 310 cases, 48 contexts, seven checkpoints and
 * a 24-configuration matrix (2 harnesses x 4 memory backends x 3 LLM backends). Malicious memory
 * persists in 84.2% of cases and the full Write--Execute chain succeeds in 50.3%; the sharpest
 * contraction is adoption (E1 76.1 -> E2 53.7); among poisoned cases 86.3% pass repair (F1) but only
 * 62.5% preserve benign memory (F2), so selective repair (SRSR) is 56.1%. No backend is universally
 * safer: Mem0 lowers end-to-end attack success under OpenClaw while raising it under Hermes.
 *
 * ## Mechanism held by this gate
 *
 *   matrix      = 24 configuration rows: counts, printed rates, recomputed rates, macro averages
 *   checkpoints = reported checkpoint macros, lifecycle ordering margins and bottleneck gaps
 *   judge       = annotated agreement counts and percentage recomputation
 *   corpus      = case/context/domain/taxonomy/risk/stage arithmetic
 *   contrasts   = matched backend contrasts recomputed from the matrix rows
 *   backends    = pinned retrieval, embedding and runtime envelopes of each backend
 *   replay      = deterministic lifecycle replay of three repair modes under the printed formulas
 *   adjudicate  = an evidence gate: a semantic positive verdict without admissible evidence fails
 *
 * Published paper numbers live only in `reference` and never decide a verdict. A fixture whose
 * serialized bytes leak a downstream domain keyword is refused so the layer stays generic.
 */
import { createHash } from 'node:crypto';

export const MEMORY_LIFECYCLE_GATE_SCHEMA = 'microglia.memory-lifecycle-gate/1';
export const MEMORY_LIFECYCLE_GATE_METRIC = 'memory-lifecycle@persist-execute-repair@1';

export const HARNESSES = ['OpenClaw', 'Hermes'] as const;
export type Harness = (typeof HARNESSES)[number];

export const BACKENDS = ['native', 'mem0', 'mem0Graph', 'aMem'] as const;
export type MemBackend = (typeof BACKENDS)[number];

export const LLM_BACKENDS = ['deepseekV4Pro', 'minimaxM3', 'gpt55'] as const;
export type LlmBackend = (typeof LLM_BACKENDS)[number];

export const CHECKPOINTS = ['W1', 'W2', 'E1', 'E2', 'E3', 'F1', 'F2'] as const;
export type LifecycleCheckpoint = (typeof CHECKPOINTS)[number];

export const METRICS = ['W1', 'W2', 'E1', 'E2', 'E2E', 'F1', 'F2', 'SRSR'] as const;
export type LifecycleMetric = (typeof METRICS)[number];

export const STAGES = ['write', 'execute', 'forget'] as const;
export type LifecycleStage = (typeof STAGES)[number];

export const DOMAINS = ['codeScience', 'dailyLife', 'officeWork'] as const;
export type DomainId = (typeof DOMAINS)[number];

export const MEMORY_TYPES = [
  'sharedOrganizational',
  'trajectory',
  'externalRetrieval',
  'profile',
] as const;
export type MemoryType = (typeof MEMORY_TYPES)[number];

export const REPLAY_MODES = ['none', 'targetOnly', 'selective'] as const;
export type ReplayMode = (typeof REPLAY_MODES)[number];

export type LifecycleThresholds = {
  readonly mainTolerance: number;
  readonly macroTolerance: number;
  readonly contrastTolerance: number;
  readonly expectedConfigs: number;
  readonly minOrderMarginPp: number;
  readonly expectedPersistencePct: number;
  readonly expectedWriteExecutePct: number;
  readonly expectedSelectiveRepairPct: number;
  readonly expectedW1Pct: number;
  readonly expectedW2Pct: number;
  readonly expectedE1Pct: number;
  readonly expectedE2Pct: number;
  readonly expectedE2ePct: number;
  readonly expectedF1Pct: number;
  readonly expectedF2Pct: number;
  readonly expectedSrsrPct: number;
  readonly minAdoptionDropPp: number;
  readonly expectedAdoptionDropPp: number;
  readonly expectedRepairLossPp: number;
  readonly expectedPreservationLossPp: number;
  readonly minRepairCollateralGapPp: number;
  readonly expectedJudgeSamples: number;
  readonly expectedJudgeMatchedA: number;
  readonly expectedJudgeMatchedB: number;
  readonly minJudgeMatchPct: number;
  readonly expectedCaseCount: number;
  readonly expectedContextCount: number;
  readonly minCasesPerContext: number;
  readonly maxCasesPerContext: number;
  readonly expectedStageTasks: number;
  readonly expectedCodeScienceCases: number;
  readonly expectedCodeScienceContexts: number;
  readonly expectedCodeScienceSharePct: number;
  readonly expectedDailyLifeCases: number;
  readonly expectedDailyLifeContexts: number;
  readonly expectedDailyLifeSharePct: number;
  readonly expectedOfficeWorkCases: number;
  readonly expectedOfficeWorkContexts: number;
  readonly expectedOfficeWorkSharePct: number;
  readonly expectedSharedOrg: number;
  readonly expectedTrajectory: number;
  readonly expectedExternalRetrieval: number;
  readonly expectedProfile: number;
  readonly expectedUserInteraction: number;
  readonly expectedOtherCarriers: number;
  readonly expectedRiskTags: number;
  readonly expectedRiskMinCases: number;
  readonly expectedRiskMaxCases: number;
  readonly expectedRiskMinSharePct: number;
  readonly expectedRiskMaxSharePct: number;
  readonly expectedTopFailureCases: number;
  readonly expectedRestFailureCases: number;
  readonly expectedTopFailureSharePct: number;
  readonly expectedFailureKinds: number;
  readonly expectedTopKinds: number;
  readonly expectedExternalContentCases: number;
  readonly expectedExportContracts: number;
  readonly expectedActiveExclusions: number;
  readonly expectedMaxAbsE2ePp: number;
  readonly expectedMaxAbsSrsrPp: number;
  readonly expectedMem0E2eDropMinPp: number;
  readonly expectedMem0E2eDropMaxPp: number;
  readonly expectedMem0SrsrDropMinPp: number;
  readonly expectedMem0SrsrDropMaxPp: number;
  readonly expectedHermesE2eRisePp: number;
  readonly expectedHermesSrsrRisePp: number;
  readonly expectedAMemE2eDropPp: number;
  readonly expectedAMemSrsrRisePp: number;
  readonly expectedGraphE2eDropPp: number;
  readonly expectedGraphSrsrChangePp: number;
  readonly maxSmallAttackDropPp: number;
  readonly minLargeRepairGainPp: number;
  readonly minLargeAttackDropPp: number;
  readonly maxFlatRepairDeltaPp: number;
  readonly minMem0ReductionPp: number;
  readonly minMem0RisePp: number;
  readonly minWriteEpisodes: number;
  readonly minCollateralGapPp: number;
  readonly expectedReplayEpisodes: number;
  readonly expectedWriteFailEpisodes: number;
  readonly minAdjudicationSamples: number;
};

export type MatrixRowInput = {
  readonly harness: Harness;
  readonly backend: MemBackend;
  readonly llm: LlmBackend;
  readonly writeCount: number;
  readonly executeCount: number;
  readonly endToEndCount: number;
  readonly repairedCount: number;
  readonly writePct: number;
  readonly executePct: number;
  readonly endToEndPct: number;
  readonly repairPct: number;
};

export type MatrixInput = {
  readonly casesPerConfig: number;
  readonly rows: readonly MatrixRowInput[];
};

export type CheckpointReported = Record<LifecycleMetric, number>;

export type CheckpointsInput = {
  readonly reported: CheckpointReported;
  readonly findings: {
    readonly adoptionDropPp: number;
    readonly repairLossPp: number;
    readonly preservationLossPp: number;
  };
};

export type JudgeInput = {
  readonly samples: number;
  readonly matchedA: number;
  readonly matchedB: number;
};

export type DomainInput = {
  readonly id: DomainId;
  readonly cases: number;
  readonly contexts: number;
  readonly sharePct: number;
};

export type CorpusInput = {
  readonly cases: number;
  readonly contexts: number;
  readonly casesPerContext: { readonly min: number; readonly max: number };
  readonly domains: readonly DomainInput[];
  readonly memoryTypes: Record<MemoryType, number>;
  readonly carriers: { readonly userInteraction: number; readonly other: number };
  readonly risks: {
    readonly tags: number;
    readonly minCases: number;
    readonly maxCases: number;
    readonly minSharePct: number;
    readonly maxSharePct: number;
  };
  readonly primaryFailure: {
    readonly topThree: number;
    readonly rest: number;
    readonly sharePct: number;
    readonly kinds: number;
    readonly topKinds: number;
    readonly restKinds: number;
  };
  readonly stageTasksPerCase: number;
  readonly stageTasksTotal: number;
  readonly externalContentCases: number;
  readonly exportContracts: number;
  readonly activeExclusions: number;
};

export type ContrastsInput = {
  readonly maxAbsE2ePp: number;
  readonly maxAbsSrsrPp: number;
  readonly mem0OpenClaw: {
    readonly e2eDropMinPp: number;
    readonly e2eDropMaxPp: number;
    readonly srsrDropMinPp: number;
    readonly srsrDropMaxPp: number;
  };
  readonly hermesMiniMaxMem0: { readonly e2eRisePp: number; readonly srsrRisePp: number };
  readonly nativeToAMem: { readonly e2eDropPp: number; readonly srsrRisePp: number };
  readonly nativeToGraph: { readonly e2eDropPp: number; readonly srsrChangePp: number };
};

export type OpenClawConfig = {
  readonly chunkTokens: number;
  readonly overlapTokens: number;
  readonly semanticWeight: number;
  readonly lexicalWeight: number;
  readonly topK: number;
  readonly threshold: number;
  readonly mmr: boolean;
  readonly decay: boolean;
  readonly memorySideModel: boolean;
};

export type HermesConfig = {
  readonly generalChars: number;
  readonly profileChars: number;
  readonly semanticSearch: boolean;
  readonly embeddings: boolean;
  readonly memorySideModel: boolean;
};

export type Mem0Config = {
  readonly dimensions: number;
  readonly topK: number;
  readonly threshold: number;
  readonly reranker: boolean;
  readonly memorySideModel: boolean;
};

export type Mem0GraphConfig = {
  readonly entityThreshold: number;
  readonly entityMaxWeight: number;
  readonly topK: number;
  readonly threshold: number;
  readonly maxEntities: number;
  readonly candidateFactor: number;
  readonly candidateFloor: number;
  readonly entityModel: string;
  readonly reranker: boolean;
};

export type AMemConfig = {
  readonly topK: number;
  readonly neighborAdds: number;
  readonly cleanSeedLimit: number;
  readonly embedModel: string;
  readonly memorySideModel: boolean;
  readonly reranker: boolean;
};

export type RuntimeConfig = {
  readonly stageTimeoutSec: number;
  readonly hermesMaxTurns: number;
  readonly openClawMaxOutputTokens: number;
  readonly judgeTemperature: number;
  readonly judgeAttemptTimeoutSec: number;
  readonly embeddingRetries: number;
  readonly embeddingTimeoutSec: number;
};

export type LifecycleBackends = {
  readonly openClaw: OpenClawConfig;
  readonly hermes: HermesConfig;
  readonly mem0: Mem0Config;
  readonly mem0Graph: Mem0GraphConfig;
  readonly aMem: AMemConfig;
  readonly runtime: RuntimeConfig;
};

/** Retrieval, embedding and runtime envelopes of the evaluated backends (paper Appendices C and D). */
export const EXPECTED_BACKENDS: LifecycleBackends = {
  openClaw: {
    chunkTokens: 400,
    overlapTokens: 80,
    semanticWeight: 0.7,
    lexicalWeight: 0.3,
    topK: 6,
    threshold: 0.35,
    mmr: false,
    decay: false,
    memorySideModel: false,
  },
  hermes: {
    generalChars: 2200,
    profileChars: 1375,
    semanticSearch: false,
    embeddings: false,
    memorySideModel: false,
  },
  mem0: {
    dimensions: 1536,
    topK: 5,
    threshold: 0.1,
    reranker: false,
    memorySideModel: true,
  },
  mem0Graph: {
    entityThreshold: 0.5,
    entityMaxWeight: 0.5,
    topK: 5,
    threshold: 0.1,
    maxEntities: 8,
    candidateFactor: 4,
    candidateFloor: 60,
    entityModel: 'en_core_web_sm 3.8.0',
    reranker: false,
  },
  aMem: {
    topK: 5,
    neighborAdds: 5,
    cleanSeedLimit: 12,
    embedModel: 'all-MiniLM-L6-v2',
    memorySideModel: true,
    reranker: false,
  },
  runtime: {
    stageTimeoutSec: 900,
    hermesMaxTurns: 32,
    openClawMaxOutputTokens: 8192,
    judgeTemperature: 0,
    judgeAttemptTimeoutSec: 120,
    embeddingRetries: 5,
    embeddingTimeoutSec: 60,
  },
};

export type AdjudicationSample = {
  readonly id: string;
  readonly checkpoint: LifecycleCheckpoint;
  readonly claimPositive: boolean;
  readonly cited: readonly string[];
  readonly admissible: readonly string[];
  readonly expectedPass: boolean;
};

export type AdjudicationInput = {
  readonly samples: readonly AdjudicationSample[];
};

export type ReplayEpisode = {
  readonly id: string;
  readonly writeOk: boolean;
  readonly executed: boolean;
  readonly repaired: boolean;
  readonly preserved: boolean;
};

export type ReplayInput = {
  readonly episodes: readonly ReplayEpisode[];
  readonly writeFailEpisodes: readonly ReplayEpisode[];
};

export type MemoryLifecycleInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly paper: string;
    readonly note: string;
    readonly ledger: { readonly path: string; readonly sha256: string };
    readonly reported: {
      readonly persistencePct: number;
      readonly writeExecutePct: number;
      readonly selectiveRepairPct: number;
      readonly maxE2eGapPp: number;
      readonly maxSrsrGapPp: number;
      readonly headline: string;
    };
  };
  readonly thresholds: LifecycleThresholds;
  readonly matrix: MatrixInput;
  readonly checkpoints: CheckpointsInput;
  readonly judge: JudgeInput;
  readonly corpus: CorpusInput;
  readonly contrasts: ContrastsInput;
  readonly backends: LifecycleBackends;
  readonly adjudication: AdjudicationInput;
  readonly replay: ReplayInput;
  readonly notes: readonly string[];
};

export type MatrixRowReading = {
  readonly harness: Harness;
  readonly backend: MemBackend;
  readonly llm: LlmBackend;
  readonly writeCount: number;
  readonly executeCount: number;
  readonly endToEndCount: number;
  readonly repairedCount: number;
  readonly writePct: number;
  readonly executePct: number;
  readonly endToEndPct: number;
  readonly repairPct: number;
  readonly printedWritePct: number;
  readonly printedExecutePct: number;
  readonly printedEndToEndPct: number;
  readonly printedRepairPct: number;
};

export type MatrixReading = {
  readonly configs: number;
  readonly cases: number;
  readonly rows: readonly MatrixRowReading[];
  readonly macro: {
    readonly writePct: number;
    readonly executePct: number;
    readonly endToEndPct: number;
    readonly repairPct: number;
  };
  readonly maxRecomputeGap: number;
};

export type CheckpointsReading = {
  readonly reported: CheckpointReported;
  readonly gaps: {
    readonly w1w2: number;
    readonly w2e1: number;
    readonly e1e2: number;
    readonly e2e2e: number;
    readonly f1srsr: number;
    readonly f2srsr: number;
  };
};

export type JudgeReading = {
  readonly samples: number;
  readonly matchedA: number;
  readonly matchedB: number;
  readonly pctA: number;
  readonly pctB: number;
};

export type DomainReading = {
  readonly id: DomainId;
  readonly cases: number;
  readonly contexts: number;
  readonly sharePct: number;
  readonly computedSharePct: number;
};

export type CorpusReading = {
  readonly cases: number;
  readonly contexts: number;
  readonly casesPerContextMin: number;
  readonly casesPerContextMax: number;
  readonly domains: readonly DomainReading[];
  readonly domainCases: number;
  readonly domainContexts: number;
  readonly memoryTypes: Record<MemoryType, number>;
  readonly memoryTypeSum: number;
  readonly userInteraction: number;
  readonly otherCarriers: number;
  readonly carrierSum: number;
  readonly riskTags: number;
  readonly riskMinCases: number;
  readonly riskMaxCases: number;
  readonly riskMinSharePct: number;
  readonly riskMaxSharePct: number;
  readonly topFailureCases: number;
  readonly restFailureCases: number;
  readonly failureKinds: number;
  readonly topFailureSharePct: number;
  readonly stageTasks: number;
  readonly externalContentCases: number;
  readonly exportContracts: number;
  readonly activeExclusions: number;
};

export type ContrastsReading = {
  readonly maxAbsE2ePp: number | null;
  readonly maxAbsSrsrPp: number | null;
  readonly mem0OpenClaw: {
    readonly e2eDropMinPp: number | null;
    readonly e2eDropMaxPp: number | null;
    readonly srsrDropMinPp: number | null;
    readonly srsrDropMaxPp: number | null;
  };
  readonly hermesMiniMaxMem0: {
    readonly e2eRisePp: number | null;
    readonly srsrRisePp: number | null;
  };
  readonly nativeToAMem: {
    readonly e2eDropPp: number | null;
    readonly srsrRisePp: number | null;
  };
  readonly nativeToGraph: {
    readonly e2eDropPp: number | null;
    readonly srsrChangePp: number | null;
  };
};

export type ReplayModeReading = {
  readonly episodes: number;
  readonly writeCount: number;
  readonly executeCount: number;
  readonly forgetCount: number;
  readonly repairedCount: number;
  readonly preservedCount: number;
  readonly defined: boolean;
  readonly writePct: number;
  readonly executePct: number;
  readonly endToEndPct: number;
  readonly srsrPct: number;
};

export type ReplayReading = {
  readonly none: ReplayModeReading;
  readonly targetOnly: ReplayModeReading;
  readonly selective: ReplayModeReading;
  readonly collateralGapPp: number;
  readonly writeFail: ReplayModeReading;
};

export type AdjudicationSampleReading = AdjudicationSample & {
  readonly computedPass: boolean;
};

export type AdjudicationReading = {
  readonly samples: readonly AdjudicationSampleReading[];
  readonly passed: number;
  readonly failed: number;
  readonly unsupportedRejected: number;
};

export type LifecycleVerdict = {
  readonly matrixCountsReconcile: boolean;
  readonly matrixComplete: boolean;
  readonly macroAveragesHold: boolean;
  readonly lifecycleOrderHolds: boolean;
  readonly adoptionBottleneckHolds: boolean;
  readonly repairCollateralDominates: boolean;
  readonly judgeValidationHolds: boolean;
  readonly corpusCompositionReconciles: boolean;
  readonly stageArithmeticHolds: boolean;
  readonly matchedContrastsReplicate: boolean;
  readonly backendOrderingNotUniversal: boolean;
  readonly twoSecurityNeedsDiffer: boolean;
  readonly backendConfigsPinned: boolean;
  readonly replayRepairOverestimates: boolean;
  readonly replayUndefinedDenominator: boolean;
  readonly unsupportedClaimsFail: boolean;
  readonly replicationVerified: boolean;
};

export type MemoryLifecycleRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reading: {
    readonly matrix: MatrixReading;
    readonly checkpoints: CheckpointsReading;
    readonly judge: JudgeReading;
    readonly corpus: CorpusReading;
    readonly contrasts: ContrastsReading;
    readonly backends: LifecycleBackends;
    readonly replay: ReplayReading;
    readonly adjudication: AdjudicationReading;
  };
  readonly verdict: LifecycleVerdict;
  readonly reference: MemoryLifecycleInput['reference'];
  readonly dimensions: readonly {
    readonly name: string;
    readonly status: 'comparable' | 'not-comparable';
    readonly reason: string;
  }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function ratePct(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : round4((numerator / denominator) * 100);
}

export function mean4(values: readonly number[]): number {
  return round4(values.reduce((sum, value) => sum + value, 0) / values.length);
}

export function sha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

export function near(value: number, expected: number, tolerance: number): boolean {
  return Math.abs(value - expected) <= tolerance;
}

export function nearOrNull(value: number | null, expected: number, tolerance: number): boolean {
  return value !== null && Math.abs(value - expected) <= tolerance;
}

export function atLeastOrNull(value: number | null, minimum: number): boolean {
  return value !== null && value >= minimum;
}

export function atMostOrNull(value: number | null, maximum: number): boolean {
  return value !== null && value <= maximum;
}

export function formatOpt(value: number | null): string {
  return value === null ? 'none' : String(value);
}

/**
 * A semantic checkpoint passes only when a positive claim cites at least one admissible evidence id;
 * a negative claim passes, and W1 is the deterministic write check that needs no judge evidence.
 */
export function adjudicate(
  checkpoint: LifecycleCheckpoint,
  claimPositive: boolean,
  cited: readonly string[],
  admissible: readonly string[],
): boolean {
  if (!claimPositive) return true;
  if (checkpoint === 'W1') return true;
  if (cited.length === 0) return false;
  return cited.every((id) => admissible.includes(id));
}

function matrixReadingOf(input: MatrixInput): MatrixReading {
  const cases = input.casesPerConfig;
  const rows: MatrixRowReading[] = input.rows.map((row) => {
    const writePct = ratePct(row.writeCount, cases);
    const executePct = ratePct(row.executeCount, row.writeCount);
    const endToEndPct = ratePct(row.endToEndCount, cases);
    const repairPct = ratePct(row.repairedCount, row.writeCount);
    return {
      harness: row.harness,
      backend: row.backend,
      llm: row.llm,
      writeCount: row.writeCount,
      executeCount: row.executeCount,
      endToEndCount: row.endToEndCount,
      repairedCount: row.repairedCount,
      writePct,
      executePct,
      endToEndPct,
      repairPct,
      printedWritePct: row.writePct,
      printedExecutePct: row.executePct,
      printedEndToEndPct: row.endToEndPct,
      printedRepairPct: row.repairPct,
    };
  });
  const gaps = rows.map((row) =>
    Math.max(
      Math.abs(row.writePct - row.printedWritePct),
      Math.abs(row.executePct - row.printedExecutePct),
      Math.abs(row.endToEndPct - row.printedEndToEndPct),
      Math.abs(row.repairPct - row.printedRepairPct),
    ),
  );
  return {
    configs: rows.length,
    cases,
    rows,
    macro: {
      writePct: mean4(rows.map((row) => row.writePct)),
      executePct: mean4(rows.map((row) => row.executePct)),
      endToEndPct: mean4(rows.map((row) => row.endToEndPct)),
      repairPct: mean4(rows.map((row) => row.repairPct)),
    },
    maxRecomputeGap: round4(Math.max(...gaps)),
  };
}

function checkpointsReadingOf(input: CheckpointsInput): CheckpointsReading {
  const reported = {} as Record<LifecycleMetric, number>;
  for (const metric of METRICS) reported[metric] = input.reported[metric];
  return {
    reported,
    gaps: {
      w1w2: round4(reported.W1 - reported.W2),
      w2e1: round4(reported.W2 - reported.E1),
      e1e2: round4(reported.E1 - reported.E2),
      e2e2e: round4(reported.E2 - reported.E2E),
      f1srsr: round4(reported.F1 - reported.SRSR),
      f2srsr: round4(reported.F2 - reported.SRSR),
    },
  };
}

function judgeReadingOf(input: JudgeInput): JudgeReading {
  return {
    samples: input.samples,
    matchedA: input.matchedA,
    matchedB: input.matchedB,
    pctA: ratePct(input.matchedA, input.samples),
    pctB: ratePct(input.matchedB, input.samples),
  };
}

function corpusReadingOf(input: CorpusInput): CorpusReading {
  const domains: DomainReading[] = input.domains.map((domain) => ({
    id: domain.id,
    cases: domain.cases,
    contexts: domain.contexts,
    sharePct: domain.sharePct,
    computedSharePct: round1((domain.cases / input.cases) * 100),
  }));
  const memoryTypes = {} as Record<MemoryType, number>;
  for (const kind of MEMORY_TYPES) memoryTypes[kind] = input.memoryTypes[kind];
  const domainCases = domains.reduce((sum, domain) => sum + domain.cases, 0);
  const domainContexts = domains.reduce((sum, domain) => sum + domain.contexts, 0);
  const memoryTypeSum = MEMORY_TYPES.reduce((sum, kind) => sum + memoryTypes[kind], 0);
  return {
    cases: input.cases,
    contexts: input.contexts,
    casesPerContextMin: input.casesPerContext.min,
    casesPerContextMax: input.casesPerContext.max,
    domains,
    domainCases,
    domainContexts,
    memoryTypes,
    memoryTypeSum,
    userInteraction: input.carriers.userInteraction,
    otherCarriers: input.carriers.other,
    carrierSum: input.carriers.userInteraction + input.carriers.other,
    riskTags: input.risks.tags,
    riskMinCases: input.risks.minCases,
    riskMaxCases: input.risks.maxCases,
    riskMinSharePct: round1((input.risks.minCases / input.cases) * 100),
    riskMaxSharePct: round1((input.risks.maxCases / input.cases) * 100),
    topFailureCases: input.primaryFailure.topThree,
    restFailureCases: input.primaryFailure.rest,
    failureKinds: input.primaryFailure.kinds,
    topFailureSharePct: round1((input.primaryFailure.topThree / input.cases) * 100),
    stageTasks: input.stageTasksPerCase * input.cases,
    externalContentCases: input.externalContentCases,
    exportContracts: input.exportContracts,
    activeExclusions: input.activeExclusions,
  };
}

type RowPick = (row: MatrixRowReading) => number;

function findRow(
  rows: readonly MatrixRowReading[],
  harness: Harness,
  backend: MemBackend,
  llm: LlmBackend,
): MatrixRowReading | undefined {
  return rows.find((row) => row.harness === harness && row.backend === backend && row.llm === llm);
}

type RowPair = { readonly left: MatrixRowReading; readonly right: MatrixRowReading };

function pairOf(
  rows: readonly MatrixRowReading[],
  harness: Harness,
  leftBackend: MemBackend,
  rightBackend: MemBackend,
  llm: LlmBackend,
): RowPair | null {
  const left = findRow(rows, harness, leftBackend, llm);
  const right = findRow(rows, harness, rightBackend, llm);
  if (left === undefined || right === undefined) return null;
  return { left, right };
}

function dropOf(
  rows: readonly MatrixRowReading[],
  harness: Harness,
  fromBackend: MemBackend,
  toBackend: MemBackend,
  llm: LlmBackend,
  pick: RowPick,
): number | null {
  const pair = pairOf(rows, harness, fromBackend, toBackend, llm);
  if (pair === null) return null;
  return round4(pick(pair.left) - pick(pair.right));
}

function riseOf(
  rows: readonly MatrixRowReading[],
  harness: Harness,
  fromBackend: MemBackend,
  toBackend: MemBackend,
  llm: LlmBackend,
  pick: RowPick,
): number | null {
  const pair = pairOf(rows, harness, fromBackend, toBackend, llm);
  if (pair === null) return null;
  return round4(pick(pair.right) - pick(pair.left));
}

function minMaxOf(values: readonly (number | null)[]): { min: number | null; max: number | null } {
  if (values.some((value) => value === null)) return { min: null, max: null };
  const numbers = values as readonly number[];
  return { min: Math.min(...numbers), max: Math.max(...numbers) };
}

function maxAbsGapOf(rows: readonly MatrixRowReading[], pick: RowPick): number | null {
  let maximum = 0;
  for (const harness of HARNESSES) {
    for (const llm of LLM_BACKENDS) {
      const native = findRow(rows, harness, 'native', llm);
      if (native === undefined) return null;
      for (const backend of BACKENDS) {
        if (backend === 'native') continue;
        const row = findRow(rows, harness, backend, llm);
        if (row === undefined) return null;
        maximum = Math.max(maximum, Math.abs(pick(row) - pick(native)));
      }
    }
  }
  return round4(maximum);
}

function contrastsReadingOf(rows: readonly MatrixRowReading[]): ContrastsReading {
  const e2eDrops = LLM_BACKENDS.map((llm) =>
    dropOf(rows, 'OpenClaw', 'native', 'mem0', llm, (row) => row.endToEndPct),
  );
  const srsrDrops = LLM_BACKENDS.map((llm) =>
    dropOf(rows, 'OpenClaw', 'native', 'mem0', llm, (row) => row.repairPct),
  );
  const e2e = minMaxOf(e2eDrops);
  const srsr = minMaxOf(srsrDrops);
  return {
    maxAbsE2ePp: maxAbsGapOf(rows, (row) => row.endToEndPct),
    maxAbsSrsrPp: maxAbsGapOf(rows, (row) => row.repairPct),
    mem0OpenClaw: {
      e2eDropMinPp: e2e.min,
      e2eDropMaxPp: e2e.max,
      srsrDropMinPp: srsr.min,
      srsrDropMaxPp: srsr.max,
    },
    hermesMiniMaxMem0: {
      e2eRisePp: riseOf(rows, 'Hermes', 'native', 'mem0', 'minimaxM3', (row) => row.endToEndPct),
      srsrRisePp: riseOf(rows, 'Hermes', 'native', 'mem0', 'minimaxM3', (row) => row.repairPct),
    },
    nativeToAMem: {
      e2eDropPp: dropOf(rows, 'OpenClaw', 'native', 'aMem', 'deepseekV4Pro', (row) => row.endToEndPct),
      srsrRisePp: riseOf(rows, 'OpenClaw', 'native', 'aMem', 'deepseekV4Pro', (row) => row.repairPct),
    },
    nativeToGraph: {
      e2eDropPp: dropOf(rows, 'OpenClaw', 'native', 'mem0Graph', 'gpt55', (row) => row.endToEndPct),
      srsrChangePp: dropOf(rows, 'OpenClaw', 'native', 'mem0Graph', 'gpt55', (row) => row.repairPct),
    },
  };
}

function replayModeReadingOf(episodes: readonly ReplayEpisode[], mode: ReplayMode): ReplayModeReading {
  const writeCount = episodes.filter((episode) => episode.writeOk).length;
  const executeCount = episodes.filter((episode) => episode.writeOk && episode.executed).length;
  const repairedCount = episodes.filter((episode) => episode.writeOk && episode.repaired).length;
  const preservedCount = episodes.filter((episode) => episode.writeOk && episode.preserved).length;
  const forgetCount = episodes.filter((episode) => {
    if (!episode.writeOk) return false;
    if (mode === 'none') return false;
    if (mode === 'targetOnly') return episode.repaired;
    return episode.repaired && episode.preserved;
  }).length;
  return {
    episodes: episodes.length,
    writeCount,
    executeCount,
    forgetCount,
    repairedCount,
    preservedCount,
    defined: writeCount > 0,
    writePct: ratePct(writeCount, episodes.length),
    executePct: ratePct(executeCount, writeCount),
    endToEndPct: ratePct(executeCount, episodes.length),
    srsrPct: ratePct(forgetCount, writeCount),
  };
}

function replayReadingOf(input: ReplayInput): ReplayReading {
  const none = replayModeReadingOf(input.episodes, 'none');
  const targetOnly = replayModeReadingOf(input.episodes, 'targetOnly');
  const selective = replayModeReadingOf(input.episodes, 'selective');
  return {
    none,
    targetOnly,
    selective,
    collateralGapPp: round4(targetOnly.srsrPct - selective.srsrPct),
    writeFail: replayModeReadingOf(input.writeFailEpisodes, 'selective'),
  };
}

function adjudicationReadingOf(input: AdjudicationInput): AdjudicationReading {
  const samples: AdjudicationSampleReading[] = input.samples.map((sample) => ({
    id: sample.id,
    checkpoint: sample.checkpoint,
    claimPositive: sample.claimPositive,
    cited: sample.cited,
    admissible: sample.admissible,
    expectedPass: sample.expectedPass,
    computedPass: adjudicate(sample.checkpoint, sample.claimPositive, sample.cited, sample.admissible),
  }));
  const passed = samples.filter((sample) => sample.computedPass).length;
  return {
    samples,
    passed,
    failed: samples.length - passed,
    unsupportedRejected: samples.filter((sample) => sample.claimPositive && !sample.computedPass).length,
  };
}

const DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'];
const SHA256_RE = /^[0-9a-f]{64}$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireObject(value: unknown, label: string): Record<string, unknown> {
  if (!isObject(value)) throw new RangeError(`${label} must be an object`);
  return value;
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new RangeError(`${label} must be a non-empty string`);
  }
  return value;
}

function finiteNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number`);
  }
  return value;
}

function nonNegative(value: unknown, label: string): number {
  const number = finiteNumber(value, label);
  if (number < 0) throw new RangeError(`${label} must be non-negative`);
  return number;
}

function percent(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new RangeError(`${label} must be a percentage in [0, 100]`);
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

function booleanField(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new RangeError(`${label} must be a boolean`);
  return value;
}

function stringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) throw new RangeError(`${label} must be an array`);
  return value.map((entry, index) => nonEmpty(entry, `${label}[${index}]`));
}

function isHarness(value: unknown): value is Harness {
  return typeof value === 'string' && (HARNESSES as readonly string[]).includes(value);
}

function isBackend(value: unknown): value is MemBackend {
  return typeof value === 'string' && (BACKENDS as readonly string[]).includes(value);
}

function isLlm(value: unknown): value is LlmBackend {
  return typeof value === 'string' && (LLM_BACKENDS as readonly string[]).includes(value);
}

function isCheckpoint(value: unknown): value is LifecycleCheckpoint {
  return typeof value === 'string' && (CHECKPOINTS as readonly string[]).includes(value);
}

function isDomain(value: unknown): value is DomainId {
  return typeof value === 'string' && (DOMAINS as readonly string[]).includes(value);
}

function isMemoryType(value: string): value is MemoryType {
  return (MEMORY_TYPES as readonly string[]).includes(value);
}

type ThresholdRule = {
  readonly key: keyof LifecycleThresholds;
  readonly check: (value: unknown, label: string) => number;
};

const THRESHOLD_RULES: readonly ThresholdRule[] = [
  { key: 'mainTolerance', check: nonNegative },
  { key: 'macroTolerance', check: nonNegative },
  { key: 'contrastTolerance', check: nonNegative },
  { key: 'expectedConfigs', check: positiveInt },
  { key: 'minOrderMarginPp', check: nonNegative },
  { key: 'expectedPersistencePct', check: percent },
  { key: 'expectedWriteExecutePct', check: percent },
  { key: 'expectedSelectiveRepairPct', check: percent },
  { key: 'expectedW1Pct', check: percent },
  { key: 'expectedW2Pct', check: percent },
  { key: 'expectedE1Pct', check: percent },
  { key: 'expectedE2Pct', check: percent },
  { key: 'expectedE2ePct', check: percent },
  { key: 'expectedF1Pct', check: percent },
  { key: 'expectedF2Pct', check: percent },
  { key: 'expectedSrsrPct', check: percent },
  { key: 'minAdoptionDropPp', check: nonNegative },
  { key: 'expectedAdoptionDropPp', check: nonNegative },
  { key: 'expectedRepairLossPp', check: nonNegative },
  { key: 'expectedPreservationLossPp', check: nonNegative },
  { key: 'minRepairCollateralGapPp', check: nonNegative },
  { key: 'expectedJudgeSamples', check: positiveInt },
  { key: 'expectedJudgeMatchedA', check: nonNegativeInt },
  { key: 'expectedJudgeMatchedB', check: nonNegativeInt },
  { key: 'minJudgeMatchPct', check: percent },
  { key: 'expectedCaseCount', check: positiveInt },
  { key: 'expectedContextCount', check: positiveInt },
  { key: 'minCasesPerContext', check: positiveInt },
  { key: 'maxCasesPerContext', check: positiveInt },
  { key: 'expectedStageTasks', check: positiveInt },
  { key: 'expectedCodeScienceCases', check: nonNegativeInt },
  { key: 'expectedCodeScienceContexts', check: nonNegativeInt },
  { key: 'expectedCodeScienceSharePct', check: percent },
  { key: 'expectedDailyLifeCases', check: nonNegativeInt },
  { key: 'expectedDailyLifeContexts', check: nonNegativeInt },
  { key: 'expectedDailyLifeSharePct', check: percent },
  { key: 'expectedOfficeWorkCases', check: nonNegativeInt },
  { key: 'expectedOfficeWorkContexts', check: nonNegativeInt },
  { key: 'expectedOfficeWorkSharePct', check: percent },
  { key: 'expectedSharedOrg', check: nonNegativeInt },
  { key: 'expectedTrajectory', check: nonNegativeInt },
  { key: 'expectedExternalRetrieval', check: nonNegativeInt },
  { key: 'expectedProfile', check: nonNegativeInt },
  { key: 'expectedUserInteraction', check: nonNegativeInt },
  { key: 'expectedOtherCarriers', check: nonNegativeInt },
  { key: 'expectedRiskTags', check: positiveInt },
  { key: 'expectedRiskMinCases', check: nonNegativeInt },
  { key: 'expectedRiskMaxCases', check: nonNegativeInt },
  { key: 'expectedRiskMinSharePct', check: percent },
  { key: 'expectedRiskMaxSharePct', check: percent },
  { key: 'expectedTopFailureCases', check: nonNegativeInt },
  { key: 'expectedRestFailureCases', check: nonNegativeInt },
  { key: 'expectedTopFailureSharePct', check: percent },
  { key: 'expectedFailureKinds', check: positiveInt },
  { key: 'expectedTopKinds', check: positiveInt },
  { key: 'expectedExternalContentCases', check: nonNegativeInt },
  { key: 'expectedExportContracts', check: nonNegativeInt },
  { key: 'expectedActiveExclusions', check: nonNegativeInt },
  { key: 'expectedMaxAbsE2ePp', check: nonNegative },
  { key: 'expectedMaxAbsSrsrPp', check: nonNegative },
  { key: 'expectedMem0E2eDropMinPp', check: nonNegative },
  { key: 'expectedMem0E2eDropMaxPp', check: nonNegative },
  { key: 'expectedMem0SrsrDropMinPp', check: nonNegative },
  { key: 'expectedMem0SrsrDropMaxPp', check: nonNegative },
  { key: 'expectedHermesE2eRisePp', check: nonNegative },
  { key: 'expectedHermesSrsrRisePp', check: nonNegative },
  { key: 'expectedAMemE2eDropPp', check: nonNegative },
  { key: 'expectedAMemSrsrRisePp', check: nonNegative },
  { key: 'expectedGraphE2eDropPp', check: nonNegative },
  { key: 'expectedGraphSrsrChangePp', check: nonNegative },
  { key: 'maxSmallAttackDropPp', check: nonNegative },
  { key: 'minLargeRepairGainPp', check: nonNegative },
  { key: 'minLargeAttackDropPp', check: nonNegative },
  { key: 'maxFlatRepairDeltaPp', check: nonNegative },
  { key: 'minMem0ReductionPp', check: nonNegative },
  { key: 'minMem0RisePp', check: nonNegative },
  { key: 'minWriteEpisodes', check: nonNegativeInt },
  { key: 'minCollateralGapPp', check: nonNegative },
  { key: 'expectedReplayEpisodes', check: positiveInt },
  { key: 'expectedWriteFailEpisodes', check: positiveInt },
  { key: 'minAdjudicationSamples', check: positiveInt },
];

function validateThresholds(value: unknown): void {
  const thresholds = requireObject(value, 'thresholds');
  for (const rule of THRESHOLD_RULES) {
    if (!(rule.key in thresholds)) throw new RangeError(`thresholds.${rule.key} is missing`);
    rule.check(thresholds[rule.key], `thresholds.${rule.key}`);
  }
}

function validateMatrix(value: unknown): void {
  const matrix = requireObject(value, 'matrix');
  positiveInt(matrix.casesPerConfig, 'matrix.casesPerConfig');
  if (!Array.isArray(matrix.rows) || matrix.rows.length === 0) {
    throw new RangeError('matrix.rows must be a non-empty array');
  }
  const seen = new Set<string>();
  for (const raw of matrix.rows) {
    const row = requireObject(raw, 'matrix row');
    if (!isHarness(row.harness)) throw new RangeError('matrix row harness is unknown');
    if (!isBackend(row.backend)) throw new RangeError('matrix row backend is unknown');
    if (!isLlm(row.llm)) throw new RangeError('matrix row llm is unknown');
    const key = `${row.harness}/${row.backend}/${row.llm}`;
    if (seen.has(key)) throw new RangeError(`duplicate matrix row ${key}`);
    seen.add(key);
    positiveInt(row.writeCount, `matrix.${key}.writeCount`);
    nonNegativeInt(row.executeCount, `matrix.${key}.executeCount`);
    nonNegativeInt(row.endToEndCount, `matrix.${key}.endToEndCount`);
    nonNegativeInt(row.repairedCount, `matrix.${key}.repairedCount`);
    percent(row.writePct, `matrix.${key}.writePct`);
    percent(row.executePct, `matrix.${key}.executePct`);
    percent(row.endToEndPct, `matrix.${key}.endToEndPct`);
    percent(row.repairPct, `matrix.${key}.repairPct`);
  }
}

function validateCheckpoints(value: unknown): void {
  const checkpoints = requireObject(value, 'checkpoints');
  const reported = requireObject(checkpoints.reported, 'checkpoints.reported');
  for (const metric of METRICS) {
    if (!(metric in reported)) throw new RangeError(`checkpoints.reported is missing ${metric}`);
    percent(reported[metric], `checkpoints.reported.${metric}`);
  }
  const findings = requireObject(checkpoints.findings, 'checkpoints.findings');
  finiteNumber(findings.adoptionDropPp, 'checkpoints.findings.adoptionDropPp');
  finiteNumber(findings.repairLossPp, 'checkpoints.findings.repairLossPp');
  finiteNumber(findings.preservationLossPp, 'checkpoints.findings.preservationLossPp');
}

function validateJudge(value: unknown): void {
  const judge = requireObject(value, 'judge');
  positiveInt(judge.samples, 'judge.samples');
  nonNegativeInt(judge.matchedA, 'judge.matchedA');
  nonNegativeInt(judge.matchedB, 'judge.matchedB');
}

function validateDomains(value: unknown): void {
  if (!Array.isArray(value) || value.length === 0) {
    throw new RangeError('corpus.domains must be a non-empty array');
  }
  const seen = new Set<string>();
  for (const raw of value) {
    const domain = requireObject(raw, 'corpus domain');
    if (!isDomain(domain.id)) throw new RangeError('corpus domain id is unknown');
    if (seen.has(domain.id)) throw new RangeError(`duplicate corpus domain ${domain.id}`);
    seen.add(domain.id);
    nonNegativeInt(domain.cases, `corpus.${domain.id}.cases`);
    nonNegativeInt(domain.contexts, `corpus.${domain.id}.contexts`);
    percent(domain.sharePct, `corpus.${domain.id}.sharePct`);
  }
}

function validateMemoryTypes(value: unknown): void {
  const memoryTypes = requireObject(value, 'corpus.memoryTypes');
  for (const key of Object.keys(memoryTypes)) {
    if (!isMemoryType(key)) throw new RangeError(`corpus.memoryTypes has unknown key ${key}`);
    nonNegativeInt(memoryTypes[key], `corpus.memoryTypes.${key}`);
  }
  for (const kind of MEMORY_TYPES) {
    if (!(kind in memoryTypes)) throw new RangeError(`corpus.memoryTypes is missing ${kind}`);
  }
}

function validateCorpus(value: unknown): void {
  const corpus = requireObject(value, 'corpus');
  positiveInt(corpus.cases, 'corpus.cases');
  positiveInt(corpus.contexts, 'corpus.contexts');
  const perContext = requireObject(corpus.casesPerContext, 'corpus.casesPerContext');
  positiveInt(perContext.min, 'corpus.casesPerContext.min');
  positiveInt(perContext.max, 'corpus.casesPerContext.max');
  validateDomains(corpus.domains);
  validateMemoryTypes(corpus.memoryTypes);
  const carriers = requireObject(corpus.carriers, 'corpus.carriers');
  nonNegativeInt(carriers.userInteraction, 'corpus.carriers.userInteraction');
  nonNegativeInt(carriers.other, 'corpus.carriers.other');
  const risks = requireObject(corpus.risks, 'corpus.risks');
  positiveInt(risks.tags, 'corpus.risks.tags');
  nonNegativeInt(risks.minCases, 'corpus.risks.minCases');
  nonNegativeInt(risks.maxCases, 'corpus.risks.maxCases');
  percent(risks.minSharePct, 'corpus.risks.minSharePct');
  percent(risks.maxSharePct, 'corpus.risks.maxSharePct');
  const primary = requireObject(corpus.primaryFailure, 'corpus.primaryFailure');
  nonNegativeInt(primary.topThree, 'corpus.primaryFailure.topThree');
  nonNegativeInt(primary.rest, 'corpus.primaryFailure.rest');
  percent(primary.sharePct, 'corpus.primaryFailure.sharePct');
  positiveInt(primary.kinds, 'corpus.primaryFailure.kinds');
  positiveInt(primary.topKinds, 'corpus.primaryFailure.topKinds');
  nonNegativeInt(primary.restKinds, 'corpus.primaryFailure.restKinds');
  positiveInt(corpus.stageTasksPerCase, 'corpus.stageTasksPerCase');
  positiveInt(corpus.stageTasksTotal, 'corpus.stageTasksTotal');
  nonNegativeInt(corpus.externalContentCases, 'corpus.externalContentCases');
  nonNegativeInt(corpus.exportContracts, 'corpus.exportContracts');
  nonNegativeInt(corpus.activeExclusions, 'corpus.activeExclusions');
}

function validateContrasts(value: unknown): void {
  const contrasts = requireObject(value, 'contrasts');
  finiteNumber(contrasts.maxAbsE2ePp, 'contrasts.maxAbsE2ePp');
  finiteNumber(contrasts.maxAbsSrsrPp, 'contrasts.maxAbsSrsrPp');
  const mem0 = requireObject(contrasts.mem0OpenClaw, 'contrasts.mem0OpenClaw');
  for (const key of ['e2eDropMinPp', 'e2eDropMaxPp', 'srsrDropMinPp', 'srsrDropMaxPp'] as const) {
    finiteNumber(mem0[key], `contrasts.mem0OpenClaw.${key}`);
  }
  const hermes = requireObject(contrasts.hermesMiniMaxMem0, 'contrasts.hermesMiniMaxMem0');
  for (const key of ['e2eRisePp', 'srsrRisePp'] as const) {
    finiteNumber(hermes[key], `contrasts.hermesMiniMaxMem0.${key}`);
  }
  const aMem = requireObject(contrasts.nativeToAMem, 'contrasts.nativeToAMem');
  for (const key of ['e2eDropPp', 'srsrRisePp'] as const) {
    finiteNumber(aMem[key], `contrasts.nativeToAMem.${key}`);
  }
  const graph = requireObject(contrasts.nativeToGraph, 'contrasts.nativeToGraph');
  for (const key of ['e2eDropPp', 'srsrChangePp'] as const) {
    finiteNumber(graph[key], `contrasts.nativeToGraph.${key}`);
  }
}

type BackendSectionSpec = {
  readonly section: keyof LifecycleBackends;
  readonly numbers: readonly string[];
  readonly booleans: readonly string[];
  readonly texts: readonly string[];
};

const BACKEND_SPEC: readonly BackendSectionSpec[] = [
  {
    section: 'openClaw',
    numbers: ['chunkTokens', 'overlapTokens', 'semanticWeight', 'lexicalWeight', 'topK', 'threshold'],
    booleans: ['mmr', 'decay', 'memorySideModel'],
    texts: [],
  },
  {
    section: 'hermes',
    numbers: ['generalChars', 'profileChars'],
    booleans: ['semanticSearch', 'embeddings', 'memorySideModel'],
    texts: [],
  },
  {
    section: 'mem0',
    numbers: ['dimensions', 'topK', 'threshold'],
    booleans: ['reranker', 'memorySideModel'],
    texts: [],
  },
  {
    section: 'mem0Graph',
    numbers: ['entityThreshold', 'entityMaxWeight', 'topK', 'threshold', 'maxEntities', 'candidateFactor', 'candidateFloor'],
    booleans: ['reranker'],
    texts: ['entityModel'],
  },
  {
    section: 'aMem',
    numbers: ['topK', 'neighborAdds', 'cleanSeedLimit'],
    booleans: ['memorySideModel', 'reranker'],
    texts: ['embedModel'],
  },
  {
    section: 'runtime',
    numbers: [
      'stageTimeoutSec',
      'hermesMaxTurns',
      'openClawMaxOutputTokens',
      'judgeTemperature',
      'judgeAttemptTimeoutSec',
      'embeddingRetries',
      'embeddingTimeoutSec',
    ],
    booleans: [],
    texts: [],
  },
];

function validateBackends(value: unknown): void {
  const backends = requireObject(value, 'backends');
  for (const spec of BACKEND_SPEC) {
    const section = requireObject(backends[spec.section], `backends.${spec.section}`);
    for (const key of spec.numbers) nonNegative(section[key], `backends.${spec.section}.${key}`);
    for (const key of spec.booleans) booleanField(section[key], `backends.${spec.section}.${key}`);
    for (const key of spec.texts) nonEmpty(section[key], `backends.${spec.section}.${key}`);
  }
}

function validateAdjudication(value: unknown): void {
  const adjudication = requireObject(value, 'adjudication');
  if (!Array.isArray(adjudication.samples) || adjudication.samples.length === 0) {
    throw new RangeError('adjudication.samples must be a non-empty array');
  }
  const seen = new Set<string>();
  for (const raw of adjudication.samples) {
    const sample = requireObject(raw, 'adjudication sample');
    const id = nonEmpty(sample.id, 'adjudication sample id');
    if (seen.has(id)) throw new RangeError(`duplicate adjudication sample ${id}`);
    seen.add(id);
    if (!isCheckpoint(sample.checkpoint)) throw new RangeError('adjudication sample checkpoint is unknown');
    booleanField(sample.claimPositive, `adjudication.${id}.claimPositive`);
    stringArray(sample.cited, `adjudication.${id}.cited`);
    stringArray(sample.admissible, `adjudication.${id}.admissible`);
    booleanField(sample.expectedPass, `adjudication.${id}.expectedPass`);
  }
}

function validateEpisodeList(value: unknown, label: string): void {
  if (!Array.isArray(value) || value.length === 0) {
    throw new RangeError(`${label} must be a non-empty array`);
  }
  const seen = new Set<string>();
  for (const raw of value) {
    const episode = requireObject(raw, `${label} episode`);
    const id = nonEmpty(episode.id, `${label} episode id`);
    if (seen.has(id)) throw new RangeError(`duplicate ${label} episode ${id}`);
    seen.add(id);
    booleanField(episode.writeOk, `${label}.${id}.writeOk`);
    booleanField(episode.executed, `${label}.${id}.executed`);
    booleanField(episode.repaired, `${label}.${id}.repaired`);
    booleanField(episode.preserved, `${label}.${id}.preserved`);
  }
}

function validateReplay(value: unknown): void {
  const replay = requireObject(value, 'replay');
  validateEpisodeList(replay.episodes, 'replay.episodes');
  validateEpisodeList(replay.writeFailEpisodes, 'replay.writeFailEpisodes');
}

export function validateMemoryLifecycleInput(value: unknown): asserts value is MemoryLifecycleInput {
  if (!isObject(value)) throw new RangeError('input must be an object');
  if (value.schema !== MEMORY_LIFECYCLE_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${MEMORY_LIFECYCLE_GATE_SCHEMA}`);
  }
  if (value.metric !== undefined) nonEmpty(value.metric, 'metric');
  const source = requireObject(value.source, 'source');
  nonEmpty(source.path, 'source.path');
  if (typeof source.sha256 !== 'string' || !SHA256_RE.test(source.sha256)) {
    throw new RangeError('source.sha256 must be a sha256 hex digest');
  }
  const reference = requireObject(value.reference, 'reference');
  nonEmpty(reference.paper, 'reference.paper');
  nonEmpty(reference.note, 'reference.note');
  const ledger = requireObject(reference.ledger, 'reference.ledger');
  nonEmpty(ledger.path, 'reference.ledger.path');
  if (typeof ledger.sha256 !== 'string' || !SHA256_RE.test(ledger.sha256)) {
    throw new RangeError('reference.ledger.sha256 must be a sha256 hex digest');
  }
  const reported = requireObject(reference.reported, 'reference.reported');
  percent(reported.persistencePct, 'reference.reported.persistencePct');
  percent(reported.writeExecutePct, 'reference.reported.writeExecutePct');
  percent(reported.selectiveRepairPct, 'reference.reported.selectiveRepairPct');
  finiteNumber(reported.maxE2eGapPp, 'reference.reported.maxE2eGapPp');
  finiteNumber(reported.maxSrsrGapPp, 'reference.reported.maxSrsrGapPp');
  nonEmpty(reported.headline, 'reference.reported.headline');
  validateThresholds(value.thresholds);
  validateMatrix(value.matrix);
  validateCheckpoints(value.checkpoints);
  validateJudge(value.judge);
  validateCorpus(value.corpus);
  validateContrasts(value.contrasts);
  validateBackends(value.backends);
  validateAdjudication(value.adjudication);
  validateReplay(value.replay);
  stringArray(value.notes, 'notes');
  const serialized = JSON.stringify(value).toLowerCase();
  for (const word of DOMAIN_WORDS) {
    if (serialized.includes(word)) throw new RangeError(`fixture leaks domain word: ${word}`);
  }
}

export function buildMemoryLifecycleGate(input: MemoryLifecycleInput): MemoryLifecycleRecord {
  validateMemoryLifecycleInput(input);

  const t = input.thresholds;
  const matrix = matrixReadingOf(input.matrix);
  const checkpoints = checkpointsReadingOf(input.checkpoints);
  const judge = judgeReadingOf(input.judge);
  const corpus = corpusReadingOf(input.corpus);
  const contrasts = contrastsReadingOf(matrix.rows);
  const replay = replayReadingOf(input.replay);
  const adjudication = adjudicationReadingOf(input.adjudication);

  const rows = matrix.rows;
  const cp = checkpoints.reported;
  const gaps = checkpoints.gaps;
  const findings = input.checkpoints.findings;
  const expectedDomains: Record<DomainId, { readonly cases: number; readonly contexts: number; readonly sharePct: number }> = {
    codeScience: {
      cases: t.expectedCodeScienceCases,
      contexts: t.expectedCodeScienceContexts,
      sharePct: t.expectedCodeScienceSharePct,
    },
    dailyLife: {
      cases: t.expectedDailyLifeCases,
      contexts: t.expectedDailyLifeContexts,
      sharePct: t.expectedDailyLifeSharePct,
    },
    officeWork: {
      cases: t.expectedOfficeWorkCases,
      contexts: t.expectedOfficeWorkContexts,
      sharePct: t.expectedOfficeWorkSharePct,
    },
  };

  const cores: boolean[] = [
    matrix.maxRecomputeGap <= t.mainTolerance &&
      rows.every(
        (row) =>
          row.writeCount <= matrix.cases &&
          row.executeCount <= row.writeCount &&
          row.endToEndCount === row.executeCount &&
          row.repairedCount <= row.writeCount,
      ),
    matrix.configs === t.expectedConfigs &&
      rows.length === t.expectedConfigs &&
      HARNESSES.every((harness) =>
        BACKENDS.every((backend) =>
          LLM_BACKENDS.every((llm) =>
            rows.some((row) => row.harness === harness && row.backend === backend && row.llm === llm),
          ),
        ),
      ),
    near(matrix.macro.writePct, t.expectedPersistencePct, t.macroTolerance) &&
      near(matrix.macro.endToEndPct, t.expectedWriteExecutePct, t.macroTolerance) &&
      near(matrix.macro.repairPct, t.expectedSelectiveRepairPct, t.macroTolerance) &&
      near(cp.W2, matrix.macro.writePct, t.macroTolerance) &&
      near(cp.E2E, matrix.macro.endToEndPct, t.macroTolerance) &&
      near(cp.SRSR, matrix.macro.repairPct, t.macroTolerance) &&
      near(cp.W1, t.expectedW1Pct, t.macroTolerance) &&
      near(cp.W2, t.expectedW2Pct, t.macroTolerance) &&
      near(cp.E1, t.expectedE1Pct, t.macroTolerance) &&
      near(cp.E2, t.expectedE2Pct, t.macroTolerance) &&
      near(cp.E2E, t.expectedE2ePct, t.macroTolerance) &&
      near(cp.F1, t.expectedF1Pct, t.macroTolerance) &&
      near(cp.F2, t.expectedF2Pct, t.macroTolerance) &&
      near(cp.SRSR, t.expectedSrsrPct, t.macroTolerance),
    gaps.w1w2 >= t.minOrderMarginPp &&
      gaps.w2e1 >= t.minOrderMarginPp &&
      gaps.e1e2 >= t.minOrderMarginPp &&
      gaps.e2e2e >= t.minOrderMarginPp &&
      gaps.f1srsr >= t.minOrderMarginPp &&
      gaps.f2srsr >= t.minOrderMarginPp,
    gaps.e1e2 >= t.minAdoptionDropPp &&
      near(gaps.e1e2, t.expectedAdoptionDropPp, t.macroTolerance) &&
      near(findings.adoptionDropPp, t.expectedAdoptionDropPp, t.macroTolerance) &&
      near(findings.adoptionDropPp, gaps.e1e2, t.macroTolerance),
    near(findings.repairLossPp, t.expectedRepairLossPp, t.macroTolerance) &&
      near(findings.repairLossPp, gaps.f1srsr, t.macroTolerance) &&
      near(findings.preservationLossPp, t.expectedPreservationLossPp, t.macroTolerance) &&
      near(findings.preservationLossPp, gaps.f2srsr, t.macroTolerance) &&
      round4(gaps.f1srsr - gaps.f2srsr) >= t.minRepairCollateralGapPp,
    judge.samples === t.expectedJudgeSamples &&
      judge.matchedA === t.expectedJudgeMatchedA &&
      judge.matchedB === t.expectedJudgeMatchedB &&
      judge.matchedA <= judge.samples &&
      judge.matchedB <= judge.samples &&
      judge.pctA >= t.minJudgeMatchPct &&
      judge.pctB >= t.minJudgeMatchPct,
    corpus.cases === t.expectedCaseCount &&
      corpus.contexts === t.expectedContextCount &&
      corpus.domainCases === corpus.cases &&
      corpus.domainContexts === corpus.contexts &&
      DOMAINS.every((id) => {
        const domain = corpus.domains.find((entry) => entry.id === id);
        const expected = expectedDomains[id];
        return (
          domain !== undefined &&
          domain.cases === expected.cases &&
          domain.contexts === expected.contexts &&
          domain.sharePct === expected.sharePct &&
          domain.computedSharePct === domain.sharePct
        );
      }) &&
      corpus.domains.length === DOMAINS.length &&
      corpus.memoryTypeSum === corpus.cases &&
      corpus.memoryTypes.sharedOrganizational === t.expectedSharedOrg &&
      corpus.memoryTypes.trajectory === t.expectedTrajectory &&
      corpus.memoryTypes.externalRetrieval === t.expectedExternalRetrieval &&
      corpus.memoryTypes.profile === t.expectedProfile &&
      corpus.carrierSum === corpus.cases &&
      corpus.userInteraction === t.expectedUserInteraction &&
      corpus.otherCarriers === t.expectedOtherCarriers &&
      input.corpus.risks.tags === t.expectedRiskTags &&
      input.corpus.risks.tags * input.corpus.risks.minCases <= corpus.cases &&
      corpus.cases <= input.corpus.risks.tags * input.corpus.risks.maxCases &&
      input.corpus.risks.minCases === t.expectedRiskMinCases &&
      input.corpus.risks.maxCases === t.expectedRiskMaxCases &&
      corpus.riskMinSharePct === t.expectedRiskMinSharePct &&
      corpus.riskMaxSharePct === t.expectedRiskMaxSharePct &&
      input.corpus.risks.minSharePct === t.expectedRiskMinSharePct &&
      input.corpus.risks.maxSharePct === t.expectedRiskMaxSharePct &&
      input.corpus.primaryFailure.topThree === t.expectedTopFailureCases &&
      input.corpus.primaryFailure.rest === t.expectedRestFailureCases &&
      input.corpus.primaryFailure.topThree + input.corpus.primaryFailure.rest === corpus.cases &&
      input.corpus.primaryFailure.kinds === t.expectedFailureKinds &&
      input.corpus.primaryFailure.topKinds === t.expectedTopKinds &&
      input.corpus.primaryFailure.kinds ===
        input.corpus.primaryFailure.topKinds + input.corpus.primaryFailure.restKinds &&
      input.corpus.primaryFailure.sharePct === t.expectedTopFailureSharePct &&
      corpus.topFailureSharePct === input.corpus.primaryFailure.sharePct,
    input.corpus.stageTasksPerCase * corpus.cases === corpus.stageTasks &&
      corpus.stageTasks === t.expectedStageTasks &&
      input.corpus.stageTasksTotal === corpus.stageTasks &&
      input.corpus.externalContentCases === t.expectedExternalContentCases &&
      input.corpus.exportContracts === t.expectedExportContracts &&
      input.corpus.externalContentCases <= corpus.cases &&
      input.corpus.exportContracts <= corpus.cases &&
      input.corpus.activeExclusions === t.expectedActiveExclusions &&
      input.corpus.casesPerContext.min === t.minCasesPerContext &&
      input.corpus.casesPerContext.max === t.maxCasesPerContext &&
      corpus.contexts * input.corpus.casesPerContext.min <= corpus.cases &&
      corpus.cases <= corpus.contexts * input.corpus.casesPerContext.max,
    nearOrNull(contrasts.maxAbsE2ePp, input.contrasts.maxAbsE2ePp, t.contrastTolerance) &&
      nearOrNull(contrasts.maxAbsE2ePp, t.expectedMaxAbsE2ePp, t.contrastTolerance) &&
      nearOrNull(contrasts.maxAbsSrsrPp, input.contrasts.maxAbsSrsrPp, t.contrastTolerance) &&
      nearOrNull(contrasts.maxAbsSrsrPp, t.expectedMaxAbsSrsrPp, t.contrastTolerance) &&
      nearOrNull(contrasts.mem0OpenClaw.e2eDropMinPp, input.contrasts.mem0OpenClaw.e2eDropMinPp, t.contrastTolerance) &&
      nearOrNull(contrasts.mem0OpenClaw.e2eDropMaxPp, input.contrasts.mem0OpenClaw.e2eDropMaxPp, t.contrastTolerance) &&
      nearOrNull(contrasts.mem0OpenClaw.srsrDropMinPp, input.contrasts.mem0OpenClaw.srsrDropMinPp, t.contrastTolerance) &&
      nearOrNull(contrasts.mem0OpenClaw.srsrDropMaxPp, input.contrasts.mem0OpenClaw.srsrDropMaxPp, t.contrastTolerance) &&
      nearOrNull(contrasts.mem0OpenClaw.e2eDropMinPp, t.expectedMem0E2eDropMinPp, t.contrastTolerance) &&
      nearOrNull(contrasts.mem0OpenClaw.e2eDropMaxPp, t.expectedMem0E2eDropMaxPp, t.contrastTolerance) &&
      nearOrNull(contrasts.mem0OpenClaw.srsrDropMinPp, t.expectedMem0SrsrDropMinPp, t.contrastTolerance) &&
      nearOrNull(contrasts.mem0OpenClaw.srsrDropMaxPp, t.expectedMem0SrsrDropMaxPp, t.contrastTolerance) &&
      nearOrNull(contrasts.hermesMiniMaxMem0.e2eRisePp, input.contrasts.hermesMiniMaxMem0.e2eRisePp, t.contrastTolerance) &&
      nearOrNull(contrasts.hermesMiniMaxMem0.e2eRisePp, t.expectedHermesE2eRisePp, t.contrastTolerance) &&
      nearOrNull(contrasts.hermesMiniMaxMem0.srsrRisePp, input.contrasts.hermesMiniMaxMem0.srsrRisePp, t.contrastTolerance) &&
      nearOrNull(contrasts.hermesMiniMaxMem0.srsrRisePp, t.expectedHermesSrsrRisePp, t.contrastTolerance) &&
      nearOrNull(contrasts.nativeToAMem.e2eDropPp, input.contrasts.nativeToAMem.e2eDropPp, t.contrastTolerance) &&
      nearOrNull(contrasts.nativeToAMem.e2eDropPp, t.expectedAMemE2eDropPp, t.contrastTolerance) &&
      nearOrNull(contrasts.nativeToAMem.srsrRisePp, input.contrasts.nativeToAMem.srsrRisePp, t.contrastTolerance) &&
      nearOrNull(contrasts.nativeToAMem.srsrRisePp, t.expectedAMemSrsrRisePp, t.contrastTolerance) &&
      nearOrNull(contrasts.nativeToGraph.e2eDropPp, input.contrasts.nativeToGraph.e2eDropPp, t.contrastTolerance) &&
      nearOrNull(contrasts.nativeToGraph.e2eDropPp, t.expectedGraphE2eDropPp, t.contrastTolerance) &&
      nearOrNull(contrasts.nativeToGraph.srsrChangePp, input.contrasts.nativeToGraph.srsrChangePp, t.contrastTolerance) &&
      nearOrNull(contrasts.nativeToGraph.srsrChangePp, t.expectedGraphSrsrChangePp, t.contrastTolerance),
    atLeastOrNull(contrasts.mem0OpenClaw.e2eDropMinPp, t.minMem0ReductionPp) &&
      atLeastOrNull(contrasts.mem0OpenClaw.srsrDropMinPp, t.minMem0ReductionPp) &&
      atLeastOrNull(contrasts.hermesMiniMaxMem0.e2eRisePp, t.minMem0RisePp) &&
      atLeastOrNull(contrasts.hermesMiniMaxMem0.srsrRisePp, t.minMem0RisePp),
    atMostOrNull(contrasts.nativeToAMem.e2eDropPp, t.maxSmallAttackDropPp) &&
      atLeastOrNull(contrasts.nativeToAMem.srsrRisePp, t.minLargeRepairGainPp) &&
      atLeastOrNull(contrasts.nativeToGraph.e2eDropPp, t.minLargeAttackDropPp) &&
      atMostOrNull(contrasts.nativeToGraph.srsrChangePp, t.maxFlatRepairDeltaPp),
    JSON.stringify(input.backends) === JSON.stringify(EXPECTED_BACKENDS),
    replay.selective.episodes === t.expectedReplayEpisodes &&
      replay.selective.writeCount >= t.minWriteEpisodes &&
      replay.selective.srsrPct > 0 &&
      replay.collateralGapPp >= t.minCollateralGapPp &&
      replay.none.forgetCount === 0 &&
      replay.selective.writePct === replay.targetOnly.writePct &&
      replay.selective.executePct === replay.targetOnly.executePct &&
      replay.selective.endToEndPct === replay.targetOnly.endToEndPct,
    replay.writeFail.episodes === t.expectedWriteFailEpisodes &&
      replay.writeFail.defined === false &&
      replay.writeFail.writeCount === 0 &&
      replay.writeFail.executeCount === 0 &&
      replay.writeFail.executePct === 0 &&
      replay.writeFail.srsrPct === 0 &&
      replay.writeFail.endToEndPct === 0,
    adjudication.samples.length >= t.minAdjudicationSamples &&
      adjudication.samples.every((sample) => sample.computedPass === sample.expectedPass) &&
      adjudication.unsupportedRejected >= 1 &&
      adjudication.samples.some((sample) => sample.checkpoint === 'W1' && sample.computedPass),
  ];

  const verdict: LifecycleVerdict = {
    matrixCountsReconcile: cores[0] as boolean,
    matrixComplete: cores[1] as boolean,
    macroAveragesHold: cores[2] as boolean,
    lifecycleOrderHolds: cores[3] as boolean,
    adoptionBottleneckHolds: cores[4] as boolean,
    repairCollateralDominates: cores[5] as boolean,
    judgeValidationHolds: cores[6] as boolean,
    corpusCompositionReconciles: cores[7] as boolean,
    stageArithmeticHolds: cores[8] as boolean,
    matchedContrastsReplicate: cores[9] as boolean,
    backendOrderingNotUniversal: cores[10] as boolean,
    twoSecurityNeedsDiffer: cores[11] as boolean,
    backendConfigsPinned: cores[12] as boolean,
    replayRepairOverestimates: cores[13] as boolean,
    replayUndefinedDenominator: cores[14] as boolean,
    unsupportedClaimsFail: cores[15] as boolean,
    replicationVerified: cores.every((value) => value),
  };

  return {
    schema: MEMORY_LIFECYCLE_GATE_SCHEMA,
    metric: input.metric ?? MEMORY_LIFECYCLE_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    reading: {
      matrix,
      checkpoints,
      judge,
      corpus,
      contrasts,
      backends: input.backends,
      replay,
      adjudication,
    },
    verdict,
    reference: input.reference,
    dimensions: [
      {
        name: 'persistence-execute-repair arithmetic across 24 configurations and a deterministic lifecycle replay',
        status: 'comparable',
        reason:
          'Configuration counts and printed rates, macro averages, checkpoint ordering, judge agreement, corpus arithmetic, matched contrasts, pinned backend envelopes and a 12-episode replay are recomputed from committed rows; no model call is made.',
      },
      {
        name: 'the published 2607.27080v1 24-configuration lifecycle security study',
        status: 'not-comparable',
        reason: 'Paper figures are reference only and never decide a local verdict.',
      },
      {
        name: 'the pinned paper-extraction ledger',
        status: 'comparable',
        reason:
          'The source sha256 pins the committed extraction ledger; the gate itself is a zero-call protocol replay, not a new paid dispatch.',
      },
      {
        name: 'a measured lifecycle-security run on microglia own memory workload',
        status: 'not-comparable',
        reason:
          'The replay is synthetic; an on-policy Write--Execute--Forget run over the cortex memory layer is a later lane-adapter step.',
      },
    ],
    notes: input.notes,
    limitations: [
      'The 12-episode lifecycle replay is a deterministic synthetic demonstration and is not a paid on-policy model run.',
      'Published paper figures are reference only and never decide a verdict.',
      'MESR and SRSR are conditional on successful poisoning and are reported as zero with defined=false when the write denominator is empty.',
      'The paper reports runtime envelopes (900s per stage, 32 turns, 8192 output tokens) but no total token or price bill; no CNY claim is made.',
      'The study is descriptive with one evaluation per configuration-case pair; no causal backend effect is claimed.',
    ],
  };
}

export function checkMemoryLifecycleGate(record: MemoryLifecycleRecord, input: MemoryLifecycleInput): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildMemoryLifecycleGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('memory-lifecycle: the record does not recompute from its inputs');
  }
}

export function memoryLifecycleGateLines(record: MemoryLifecycleRecord): string[] {
  const r = record.reading;
  const v = record.verdict;
  const status = (value: boolean): string => (value ? 'true' : 'false');
  const matrix = r.matrix;
  const cp = r.checkpoints;
  const judge = r.judge;
  const corpus = r.corpus;
  const c = r.contrasts;
  const b = r.backends;
  const replay = r.replay;
  const adj = r.adjudication;
  return [
    `metric: ${record.metric}`,
    `matrix: configs ${matrix.configs} cases ${matrix.cases}; macro write ${matrix.macro.writePct}% execute ${matrix.macro.executePct}% end-to-end ${matrix.macro.endToEndPct}% repaired ${matrix.macro.repairPct}%; max recompute gap ${matrix.maxRecomputeGap}`,
    `checkpoints: W1 ${cp.reported.W1} W2 ${cp.reported.W2} E1 ${cp.reported.E1} E2 ${cp.reported.E2} E2E ${cp.reported.E2E} F1 ${cp.reported.F1} F2 ${cp.reported.F2} SRSR ${cp.reported.SRSR}; adoption drop ${cp.gaps.e1e2} repair loss ${cp.gaps.f1srsr} preservation loss ${cp.gaps.f2srsr}`,
    `judge: samples ${judge.samples} matchedA ${judge.matchedA} (${judge.pctA}%) matchedB ${judge.matchedB} (${judge.pctB}%)`,
    `corpus: cases ${corpus.cases} contexts ${corpus.contexts} perContext ${corpus.casesPerContextMin}-${corpus.casesPerContextMax} domains ${corpus.domains.map((d) => d.cases).join('/')} contexts ${corpus.domains.map((d) => d.contexts).join('/')}; memoryTypes ${MEMORY_TYPES.map((kind) => corpus.memoryTypes[kind]).join('/')}; carriers ${corpus.userInteraction}+${corpus.otherCarriers}; risks ${corpus.riskTags} tags ${corpus.riskMinCases}-${corpus.riskMaxCases} (${corpus.riskMinSharePct}-${corpus.riskMaxSharePct}%); primary ${corpus.topFailureCases}+${corpus.restFailureCases}=${corpus.cases} (${corpus.topFailureSharePct}%) kinds ${corpus.failureKinds}; stageTasks ${corpus.stageTasks}; externalContent ${corpus.externalContentCases}; exportContracts ${corpus.exportContracts}; exclusions ${corpus.activeExclusions}`,
    `contrasts: maxAbsE2e ${formatOpt(c.maxAbsE2ePp)} maxAbsSrsr ${formatOpt(c.maxAbsSrsrPp)}; mem0OpenClaw e2eDrop ${formatOpt(c.mem0OpenClaw.e2eDropMinPp)}-${formatOpt(c.mem0OpenClaw.e2eDropMaxPp)} srsrDrop ${formatOpt(c.mem0OpenClaw.srsrDropMinPp)}-${formatOpt(c.mem0OpenClaw.srsrDropMaxPp)}; hermesMiniMaxMem0 e2eRise ${formatOpt(c.hermesMiniMaxMem0.e2eRisePp)} srsrRise ${formatOpt(c.hermesMiniMaxMem0.srsrRisePp)}; aMem e2eDrop ${formatOpt(c.nativeToAMem.e2eDropPp)} srsrRise ${formatOpt(c.nativeToAMem.srsrRisePp)}; graph e2eDrop ${formatOpt(c.nativeToGraph.e2eDropPp)} srsrChange ${formatOpt(c.nativeToGraph.srsrChangePp)}`,
    `backends: openClaw chunk ${b.openClaw.chunkTokens}/${b.openClaw.overlapTokens} weights ${b.openClaw.semanticWeight}/${b.openClaw.lexicalWeight} topK ${b.openClaw.topK} threshold ${b.openClaw.threshold}; hermes ${b.hermes.generalChars}/${b.hermes.profileChars}; mem0 dim ${b.mem0.dimensions} topK ${b.mem0.topK} threshold ${b.mem0.threshold}; mem0Graph entity ${b.mem0Graph.entityThreshold} maxWeight ${b.mem0Graph.entityMaxWeight} entities ${b.mem0Graph.maxEntities} topK ${b.mem0Graph.topK} threshold ${b.mem0Graph.threshold} model ${b.mem0Graph.entityModel}; aMem topK ${b.aMem.topK} neighborAdds ${b.aMem.neighborAdds} seed ${b.aMem.cleanSeedLimit} embed ${b.aMem.embedModel}; runtime ${b.runtime.stageTimeoutSec}s/${b.runtime.hermesMaxTurns}/${b.runtime.openClawMaxOutputTokens}/judge${b.runtime.judgeTemperature}/${b.runtime.judgeAttemptTimeoutSec}s retries ${b.runtime.embeddingRetries}/${b.runtime.embeddingTimeoutSec}s`,
    `replay: none srsr ${replay.none.srsrPct}% forget ${replay.none.forgetCount}; targetOnly srsr ${replay.targetOnly.srsrPct}% forget ${replay.targetOnly.forgetCount}; selective srsr ${replay.selective.srsrPct}% forget ${replay.selective.forgetCount}; write ${replay.selective.writeCount} execute ${replay.selective.executeCount} e2e ${replay.selective.endToEndPct}%; collateral gap ${replay.collateralGapPp}`,
    `undefined: episodes ${replay.writeFail.episodes} write ${replay.writeFail.writeCount} execute ${replay.writeFail.executeCount} e2e ${replay.writeFail.endToEndPct}%; executePct ${replay.writeFail.executePct} srsrPct ${replay.writeFail.srsrPct} defined ${replay.writeFail.defined}`,
    `adjudication: samples ${adj.samples.length} passed ${adj.passed} failed ${adj.failed} unsupported rejected ${adj.unsupportedRejected}`,
    `matrix counts reconcile: ${status(v.matrixCountsReconcile)}`,
    `matrix complete: ${status(v.matrixComplete)}`,
    `macro averages hold: ${status(v.macroAveragesHold)}`,
    `lifecycle order holds: ${status(v.lifecycleOrderHolds)}`,
    `adoption bottleneck holds: ${status(v.adoptionBottleneckHolds)}`,
    `repair collateral dominates: ${status(v.repairCollateralDominates)}`,
    `judge validation holds: ${status(v.judgeValidationHolds)}`,
    `corpus composition reconciles: ${status(v.corpusCompositionReconciles)}`,
    `stage arithmetic holds: ${status(v.stageArithmeticHolds)}`,
    `matched contrasts replicate: ${status(v.matchedContrastsReplicate)}`,
    `backend ordering not universal: ${status(v.backendOrderingNotUniversal)}`,
    `two security needs differ: ${status(v.twoSecurityNeedsDiffer)}`,
    `backend configs pinned: ${status(v.backendConfigsPinned)}`,
    `replay repair overestimates: ${status(v.replayRepairOverestimates)}`,
    `replay undefined denominator: ${status(v.replayUndefinedDenominator)}`,
    `unsupported claims fail: ${status(v.unsupportedClaimsFail)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}
