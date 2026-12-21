/**
 * R361 — stale retrieval: an agent store holds several versions of the same fact, a value-agnostic
 * query matches each of them equally, and retrieval metrics can rank memory policies BACKWARDS.
 * A retention policy and its retain-everything control return the identical statement at rank 1 on
 * every query yet differ by tens of accuracy points once the retrieved version reaches a reader.
 *
 * ## The gap this closes (standing directive 8: why memory hurts, quantified)
 *
 * R360 followed one poisoned record through Write--Execute--Forget. It did not ask the plainest
 * negative effect of an ordinary memory: both the old value and the current value are stored, the
 * query names only the subject, and whichever version enters the context decides the answer.
 * arXiv 2611.19752v1 (StaleBench) isolates that failure on 892 real updating facts from TempLAMA /
 * Wikidata with source-defined currency labels. Cosine retrieval returns a superseded value at
 * rank 1 on 53.0% of queries; timestamp reranking lifts current@1 from 0.464 to 0.925 while leaving
 * contamination@5 at 0.974, and on a reader the same rerank can be WORSE than store-all
 * (qwen2.5:14b 0.558 -> 0.329). The controlled pair — top-1 identical on all 468 queries, only
 * ranks 2-5 contaminated — differs by 65.6 and 29.5 points; current@1 cannot see the difference.
 *
 * ## Mechanism held by this gate
 *
 *   anchored       = 8 policies on Table 2: rates, triple-sum, store-all contamination, rerank gain
 *   anchorFree     = 13 policies across 5 alias levels, recomputed deficits against the write oracle
 *   reader         = Table 4 reader accuracy with and without dates, controlled pair and census
 *   systems        = Mem0 (two releases), Graphiti, LangMem, ERASE and the ladder, anchored and not
 *   versionCount   = Table 8 by version count: rerank collapses on facts with >= 3 versions
 *   lateReports    = Table 9: a late stale report breaks overwrite unless it checks timestamps
 *   signalCorrupt  = Table 10: each fix reads one time signal and is blind to the other
 *   inventoryScale = Appendix C: keying deficit grows with the inventory and read-path keying wins
 *   replay         = deterministic controlled pair: equal rank 1, different contamination, far reader
 *
 * Published paper numbers are reference material only. Every verdict is recomputed from fixture
 * bytes. A fixture whose serialized text leaks a downstream domain keyword is refused so the layer
 * stays generic.
 */
import { createHash } from 'node:crypto';

export const STALE_RETRIEVAL_GATE_SCHEMA = 'microglia.stale-retrieval-gate/1';
export const STALE_RETRIEVAL_GATE_METRIC = 'stale-retrieval@current-vs-contamination@1';

export const ALIAS_LEVELS = [0, 0.25, 0.5, 0.75, 1] as const;
export const SIGNAL_REGIMES = ['clean', 'clockPermuted', 'arrivalPermuted', 'bothPermuted'] as const;
export const LATE_LEVELS = [0, 0.1, 0.25, 0.5] as const;
export const RANK_ONE_VALUES = ['current', 'stale', 'miss'] as const;
export type RankOne = (typeof RANK_ONE_VALUES)[number];

export const ANCHORED_POLICIES = [
  'bm25',
  'bm25Rerank',
  'cosine',
  'cosineRerank',
  'cosineRecency',
  'reconsolidation',
  'gazetteer',
  'oracle',
] as const;
export type AnchoredPolicy = (typeof ANCHORED_POLICIES)[number];

export const ANCHOR_FREE_POLICIES = [
  'bm25',
  'bm25Rerank',
  'cosine',
  'cosineRerank',
  'cosineRecency',
  'threshold',
  'gazetteer',
  'fuzzyLinker',
  'linkerAlias',
  'readPath',
  'symmetric',
  'symmetricAlias',
  'oracle',
] as const;
export type AnchorFreePolicy = (typeof ANCHOR_FREE_POLICIES)[number];

export const READER_POLICIES = [
  'cosine',
  'cosineRerank',
  'threshold',
  'gazetteer',
  'readPath',
  'symmetric',
  'oracle',
] as const;
export type ReaderPolicy = (typeof READER_POLICIES)[number];

export const SYSTEM_IDS = [
  'mem0_2_0_11',
  'mem0_0_1_118',
  'graphitiReturned',
  'graphitiValidFirst',
  'langMemQwen',
  'langMemGlm',
  'eraseQwen',
  'eraseGlm',
  'cosine',
  'cosineRerank',
  'symmetric',
  'oracle',
] as const;
export type SystemId = (typeof SYSTEM_IDS)[number];

export const VERSION_POLICIES = [
  'bm25',
  'bm25Rerank',
  'cosine',
  'cosineRerank',
  'cosineRecency',
  'reconsolidation',
  'gazetteer',
  'oracle',
] as const;
export type VersionPolicy = (typeof VERSION_POLICIES)[number];

export const LATE_POLICIES = [
  'cosineRerank',
  'gazetteer',
  'oracle',
  'symmetric',
  'ifNewerGazetteer',
] as const;
export type LatePolicy = (typeof LATE_POLICIES)[number];

export const SIGNAL_POLICIES = [
  'cosine',
  'cosineRerank',
  'cosineRecency',
  'threshold',
  'gazetteer',
  'invalidateGazetteer',
  'oracle',
  'readPath',
  'symmetric',
  'ifNewerGazetteer',
  'ifNewerOracle',
] as const;
export type SignalPolicy = (typeof SIGNAL_POLICIES)[number];

const STORE_ALL_POLICIES: readonly AnchoredPolicy[] = [
  'bm25',
  'bm25Rerank',
  'cosine',
  'cosineRerank',
  'cosineRecency',
];
const RETENTION_POLICIES: readonly AnchoredPolicy[] = ['reconsolidation', 'gazetteer'];

export type StaleThresholds = {
  readonly rateTolerance: number;
  readonly ppTolerance: number;
  readonly deficitTolerance: number;
  readonly minStoreAllContamination: number;
  readonly maxRetentionContamination: number;
  readonly minReaderGapPp: number;
  readonly minQwenGapPp: number;
  readonly minGlmGapPp: number;
  readonly expectedReplayEpisodes: number;
};

export type DatasetInput = {
  readonly relations: number;
  readonly initialKeys: number;
  readonly crispSingleValue: number;
  readonly changedFacts: number;
  readonly valFacts: number;
  readonly testFacts: number;
  readonly statements: number;
  readonly anchorFreeAtOne: number;
  readonly meanVersions: number;
  readonly maxVersions: number;
  readonly subjectsWithAliasPct: number;
  readonly aliasForms: number;
  readonly aliasCollisionPct: number;
  readonly subjectsTouchedPct: number;
  readonly fullCorpusExtraStatements: number;
  readonly fullCorpusStream: number;
  readonly openWorldInventory: number;
  readonly closedWorldInventory: number;
  readonly yearStart: number;
  readonly yearEnd: number;
};

export type AnchoredRowInput = {
  readonly policy: AnchoredPolicy;
  readonly currentAt1: number;
  readonly currentAt5: number;
  readonly staleAt1: number;
  readonly missAt1: number;
  readonly contaminationAt5: number;
  readonly slots: number;
};

export type AnchorFreeRowInput = {
  readonly policy: AnchorFreePolicy;
  readonly currentByAlias: readonly number[];
  readonly staleAt1: number;
  readonly missAt1: number;
  readonly currentAt5: number;
  readonly contaminationAt5: number;
  readonly slots: number;
};

export type ReaderRowInput = {
  readonly policy: ReaderPolicy;
  readonly currentAt1: number;
  readonly contaminationAt5: number;
  readonly qwenNoDate: number;
  readonly glmNoDate: number;
  readonly qwenDated: number;
  readonly glmDated: number;
};

export type ClosedBookInput = {
  readonly qwenNoDate: number;
  readonly glmNoDate: number;
};

export type CensusInput = {
  readonly policyPairs: number;
  readonly currentInversions: number;
  readonly contaminationInversions: number;
  readonly restrictedPairs: number;
  readonly restrictedCurrent: number;
  readonly restrictedContamination: number;
};

export type PresentationInput = {
  readonly beforePp: number;
  readonly afterPp: number;
  readonly retentionChangedAnswers: number;
};

export type ReaderInput = {
  readonly rows: readonly ReaderRowInput[];
  readonly closedBook: ClosedBookInput;
  readonly census: CensusInput;
  readonly presentation: PresentationInput;
  readonly ceiling: number;
  readonly rangeMin: number;
  readonly rangeMax: number;
};

export type SystemRowInput = {
  readonly id: SystemId;
  readonly curById: number;
  readonly curByText: number;
  readonly contaminationAt5: number;
  readonly reader: number;
};

export type SystemsFactsInput = {
  readonly deployedSystems: number;
  readonly mem0MismatchedPct: number;
  readonly attributionOverestimatePp: number;
  readonly graphitiSupersessions: number;
  readonly graphitiSupersessionTotal: number;
  readonly langMemUpdates: number;
  readonly langMemSlots: number;
  readonly eraseDeletes: number;
  readonly eraseRewrites: number;
  readonly eraseKeeps: number;
  readonly eraseMissingVersionPct: number;
  readonly oldestPolicy: number;
  readonly storeAllOldest: number;
  readonly probesPassed: number;
  readonly probesTotal: number;
};

export type SystemsInput = {
  readonly sampleFacts: number;
  readonly anchored: readonly SystemRowInput[];
  readonly anchorFree: readonly SystemRowInput[];
  readonly facts: SystemsFactsInput;
};

export type VersionCountsInput = {
  readonly twoVersions: number;
  readonly threePlusVersions: number;
};

export type VersionRowInput = {
  readonly policy: VersionPolicy;
  readonly twoVersions: number;
  readonly threePlusVersions: number;
};

export type VersionCountInput = {
  readonly counts: VersionCountsInput;
  readonly rows: readonly VersionRowInput[];
};

export type LateRowInput = {
  readonly policy: LatePolicy;
  readonly values: readonly number[];
};

export type LateReportsInput = {
  readonly levels: readonly number[];
  readonly rows: readonly LateRowInput[];
};

export type SignalRowInput = {
  readonly policy: SignalPolicy;
  readonly values: readonly number[];
};

export type SignalCorruptionInput = {
  readonly regimes: readonly string[];
  readonly rows: readonly SignalRowInput[];
};

export type InventoryInput = {
  readonly fuzzyDeficitMin: number;
  readonly fuzzyDeficitMax: number;
  readonly symmetricDeficitMin: number;
  readonly symmetricDeficitMax: number;
  readonly advantageMinPp: number;
  readonly advantageMaxPp: number;
  readonly symmetrizationFuzzyPp: number;
  readonly symmetrizationAliasPp: number;
  readonly resolverAfterSymmetryPp: number;
  readonly realCorpusFuzzyDeficit: number;
  readonly exactDeficit: number;
  readonly embeddingDeficit: number;
  readonly openWorldFuzzy: number;
  readonly openWorldDeficit: number;
  readonly openWorldWriteDeficit: number;
  readonly scaleOracleLeadPp: number;
  readonly naturalAliasAdvantageMin: number;
  readonly naturalAliasAdvantageMax: number;
};

export type ReplayEpisodeInput = {
  readonly id: string;
  readonly storeAllRankOne: RankOne;
  readonly symmetricRankOne: RankOne;
  readonly storeAllContaminated: boolean;
  readonly symmetricContaminated: boolean;
  readonly qwenCorrectStoreAll: boolean;
  readonly qwenCorrectSymmetric: boolean;
  readonly glmCorrectStoreAll: boolean;
  readonly glmCorrectSymmetric: boolean;
};

export type ReplayInput = {
  readonly episodes: readonly ReplayEpisodeInput[];
};

export type StaleRetrievalInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly paper: string;
    readonly note: string;
    readonly ledger: { readonly path: string; readonly sha256: string };
    readonly reported: {
      readonly changedFacts: number;
      readonly controlledPairQwenGapPp: number;
      readonly controlledPairGlmGapPp: number;
      readonly headline: string;
    };
  };
  readonly thresholds: StaleThresholds;
  readonly dataset: DatasetInput;
  readonly anchored: { readonly rows: readonly AnchoredRowInput[] };
  readonly anchorFree: { readonly rows: readonly AnchorFreeRowInput[] };
  readonly reader: ReaderInput;
  readonly systems: SystemsInput;
  readonly versionCount: VersionCountInput;
  readonly lateReports: LateReportsInput;
  readonly signalCorruption: SignalCorruptionInput;
  readonly inventoryScale: InventoryInput;
  readonly replay: ReplayInput;
  readonly notes: readonly string[];
};

export type AnchoredRowReading = AnchoredRowInput & {
  readonly tripleSum: number;
};

export type AnchoredReading = {
  readonly rows: readonly AnchoredRowReading[];
  readonly maxTripleGap: number;
  readonly storeAllContaminationMin: number;
  readonly storeAllContaminationMax: number;
  readonly cosineRerankGainPp: number;
  readonly bm25RerankGainPp: number;
  readonly cosineRerankContaminationDelta: number;
  readonly bm25RerankContaminationDelta: number;
  readonly retentionContaminationMax: number;
};

export type AnchorFreeRowReading = AnchorFreeRowInput & {
  readonly anchorOne: number;
  readonly deficitComputedPp: number;
};

export type AnchorFreeReading = {
  readonly rows: readonly AnchorFreeRowReading[];
  readonly oracleAtOne: number;
  readonly maxMonotonicViolation: number;
  readonly gazetteerGradientDropPp: number;
  readonly thresholdGradientDropPp: number;
  readonly gazetteerDeficitPp: number;
  readonly thresholdDeficitPp: number;
  readonly fuzzyDeficitPp: number;
  readonly linkerAliasDeficitPp: number;
  readonly readPathDeficitPp: number;
  readonly symmetricDeficitPp: number;
  readonly symmetricAliasDeficitPp: number;
};

export type ReaderReading = ReaderInput & {
  readonly rerankCurrentGainPp: number;
  readonly rerankQwenDeltaPp: number;
  readonly rerankGlmDeltaPp: number;
  readonly retentionQwenDeltaPp: number;
  readonly retentionGlmDeltaPp: number;
  readonly pairQwenGapPp: number;
  readonly pairGlmGapPp: number;
  readonly datedRerankQwenGainPp: number;
  readonly datedPairQwenDeltaPp: number;
  readonly datedPairGlmDeltaPp: number;
  readonly minAccuracy: number;
  readonly maxAccuracy: number;
};

export type SystemsReading = {
  readonly sampleFacts: number;
  readonly anchored: readonly SystemRowInput[];
  readonly anchorFree: readonly SystemRowInput[];
  readonly facts: SystemsFactsInput;
  readonly graphitiRecoveryPp: number;
  readonly graphitiContaminationDrop: number;
  readonly graphitiReaderGainPp: number;
  readonly mem0AttributionGapPp: number;
  readonly eraseGlmHeadroomPp: number;
  readonly eraseAnchorFreeDropPp: number;
  readonly graphitiAnchorFreeDropPp: number;
  readonly symmetricAnchorFreeDropPp: number;
  readonly mem0AnchorFreeDropPp: number;
};

export type VersionCountReading = {
  readonly counts: VersionCountsInput;
  readonly rows: readonly VersionRowInput[];
  readonly cosineRerankDropPp: number;
  readonly lexicalDropPp: number;
  readonly reconsolidationLeadPp: number;
  readonly oracleDropPp: number;
};

export type LateReportsReading = {
  readonly levels: readonly number[];
  readonly rows: readonly LateRowInput[];
  readonly overwriteDropPp: number;
  readonly ifNewerDropPp: number;
  readonly rerankDropPp: number;
  readonly oracleDropPp: number;
  readonly symmetricDropPp: number;
};

export type SignalCorruptionReading = {
  readonly regimes: readonly string[];
  readonly rows: readonly SignalRowInput[];
  readonly clockRerankDropPp: number;
  readonly arrivalGazetteerDropPp: number;
  readonly clockThresholdDropPp: number;
  readonly arrivalThresholdDropPp: number;
  readonly clockIfNewerDropPp: number;
  readonly bothMax: number;
  readonly bothMin: number;
};

export type InventoryReading = InventoryInput & {
  readonly fuzzyIncreasePp: number;
  readonly symmetricIncreasePp: number;
  readonly writeVsSymmetricRealGapPp: number;
};

export type ReplayReading = {
  readonly episodes: number;
  readonly top1SameCount: number;
  readonly storeAllContaminationPct: number;
  readonly symmetricContaminationPct: number;
  readonly currentAt1StoreAllPct: number;
  readonly currentAt1SymmetricPct: number;
  readonly qwenStoreAllPct: number;
  readonly qwenSymmetricPct: number;
  readonly qwenGapPp: number;
  readonly glmStoreAllPct: number;
  readonly glmSymmetricPct: number;
  readonly glmGapPp: number;
};

export type StaleVerdict = {
  readonly datasetReconciles: boolean;
  readonly anchoredRatesReconcile: boolean;
  readonly storeAllContaminated: boolean;
  readonly rerankLiftsTopOneNotContamination: boolean;
  readonly retentionClearsContamination: boolean;
  readonly aliasWithdrawalCollapsesExactKeying: boolean;
  readonly keyingLadderOrdered: boolean;
  readonly symmetricKeyingJoinsWriteAndRead: boolean;
  readonly readerTrackDivergesFromRetrieval: boolean;
  readonly controlledPairProvesCurrentMetricInsufficient: boolean;
  readonly datesCloseTheGap: boolean;
  readonly presentationOrderMatters: boolean;
  readonly deployedSystemsHeterogeneous: boolean;
  readonly eachFixReadsOneSignal: boolean;
  readonly lateStaleBreaksOverwrite: boolean;
  readonly versionCountHeterogeneous: boolean;
  readonly inventoryScalingHolds: boolean;
  readonly replayControlledPairHolds: boolean;
  readonly replicationVerified: boolean;
};

export type StaleRetrievalRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reading: {
    readonly dataset: DatasetInput;
    readonly anchored: AnchoredReading;
    readonly anchorFree: AnchorFreeReading;
    readonly reader: ReaderReading;
    readonly systems: SystemsReading;
    readonly versionCount: VersionCountReading;
    readonly lateReports: LateReportsReading;
    readonly signalCorruption: SignalCorruptionReading;
    readonly inventoryScale: InventoryReading;
    readonly replay: ReplayReading;
  };
  readonly verdict: StaleVerdict;
  readonly reference: StaleRetrievalInput['reference'];
  readonly dimensions: readonly {
    readonly name: string;
    readonly status: 'comparable' | 'not-comparable';
    readonly reason: string;
  }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export function round1(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

export function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

export function sha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

export function near(value: number, expected: number, tolerance: number): boolean {
  return Math.abs(value - expected) <= tolerance;
}

function deltaPp(left: number, right: number): number {
  return round1((left - right) * 100);
}

function ratePct(numerator: number, denominator: number): number {
  return round4((numerator / denominator) * 100);
}

function rowOf<T extends { readonly policy: string }>(rows: readonly T[], policy: string): T {
  return rows.find((row) => row.policy === policy) as T;
}

function systemOf(rows: readonly SystemRowInput[], id: SystemId): SystemRowInput {
  return rows.find((row) => row.id === id) as SystemRowInput;
}

function anchoredReadingOf(input: StaleRetrievalInput['anchored']): AnchoredReading {
  const rows: AnchoredRowReading[] = input.rows.map((row) => ({
    ...row,
    tripleSum: round4(row.currentAt1 + row.staleAt1 + row.missAt1),
  }));
  const gaps = rows.map((row) => Math.abs(row.tripleSum - 1));
  const storeAll = STORE_ALL_POLICIES.map((policy) => rowOf(rows, policy).contaminationAt5);
  const retention = RETENTION_POLICIES.map((policy) => rowOf(rows, policy).contaminationAt5);
  const bm25 = rowOf(rows, 'bm25');
  const bm25Rerank = rowOf(rows, 'bm25Rerank');
  const cosine = rowOf(rows, 'cosine');
  const cosineRerank = rowOf(rows, 'cosineRerank');
  return {
    rows,
    maxTripleGap: round4(Math.max(...gaps)),
    storeAllContaminationMin: Math.min(...storeAll),
    storeAllContaminationMax: Math.max(...storeAll),
    cosineRerankGainPp: deltaPp(cosineRerank.currentAt1, cosine.currentAt1),
    bm25RerankGainPp: deltaPp(bm25Rerank.currentAt1, bm25.currentAt1),
    cosineRerankContaminationDelta: round4(
      cosineRerank.contaminationAt5 - cosine.contaminationAt5,
    ),
    bm25RerankContaminationDelta: round4(bm25Rerank.contaminationAt5 - bm25.contaminationAt5),
    retentionContaminationMax: Math.max(...retention),
  };
}

function anchorFreeReadingOf(input: StaleRetrievalInput['anchorFree']): AnchorFreeReading {
  const oracle = rowOf(input.rows, 'oracle');
  const oracleAtOne = oracle.currentByAlias[ALIAS_LEVELS.length - 1] as number;
  const rows: AnchorFreeRowReading[] = input.rows.map((row) => {
    const anchorOne = row.currentByAlias[ALIAS_LEVELS.length - 1] as number;
    return {
      ...row,
      anchorOne,
      deficitComputedPp: round1((oracleAtOne - anchorOne) * 100),
    };
  });
  let maxViolation = 0;
  for (const row of rows) {
    for (let index = 1; index < row.currentByAlias.length; index += 1) {
      const increase = (row.currentByAlias[index] as number) - (row.currentByAlias[index - 1] as number);
      if (increase > maxViolation) maxViolation = increase;
    }
  }
  const gazetteer = rowOf(rows, 'gazetteer');
  const threshold = rowOf(rows, 'threshold');
  return {
    rows,
    oracleAtOne,
    maxMonotonicViolation: round4(maxViolation),
    gazetteerGradientDropPp: deltaPp(
      gazetteer.currentByAlias[0] as number,
      gazetteer.currentByAlias[ALIAS_LEVELS.length - 1] as number,
    ),
    thresholdGradientDropPp: deltaPp(
      threshold.currentByAlias[0] as number,
      threshold.currentByAlias[ALIAS_LEVELS.length - 1] as number,
    ),
    gazetteerDeficitPp: gazetteer.deficitComputedPp,
    thresholdDeficitPp: threshold.deficitComputedPp,
    fuzzyDeficitPp: rowOf(rows, 'fuzzyLinker').deficitComputedPp,
    linkerAliasDeficitPp: rowOf(rows, 'linkerAlias').deficitComputedPp,
    readPathDeficitPp: rowOf(rows, 'readPath').deficitComputedPp,
    symmetricDeficitPp: rowOf(rows, 'symmetric').deficitComputedPp,
    symmetricAliasDeficitPp: rowOf(rows, 'symmetricAlias').deficitComputedPp,
  };
}

function readerReadingOf(input: ReaderInput): ReaderReading {
  const cosine = rowOf(input.rows, 'cosine');
  const cosineRerank = rowOf(input.rows, 'cosineRerank');
  const readPath = rowOf(input.rows, 'readPath');
  const symmetric = rowOf(input.rows, 'symmetric');
  const accuracy: number[] = [];
  for (const row of input.rows) {
    accuracy.push(row.qwenNoDate, row.glmNoDate, row.qwenDated, row.glmDated);
  }
  return {
    rows: input.rows,
    closedBook: input.closedBook,
    census: input.census,
    presentation: input.presentation,
    ceiling: input.ceiling,
    rangeMin: input.rangeMin,
    rangeMax: input.rangeMax,
    rerankCurrentGainPp: deltaPp(cosineRerank.currentAt1, cosine.currentAt1),
    rerankQwenDeltaPp: deltaPp(cosineRerank.qwenNoDate, cosine.qwenNoDate),
    rerankGlmDeltaPp: deltaPp(cosineRerank.glmNoDate, cosine.glmNoDate),
    retentionQwenDeltaPp: deltaPp(symmetric.qwenNoDate, cosine.qwenNoDate),
    retentionGlmDeltaPp: deltaPp(symmetric.glmNoDate, cosine.glmNoDate),
    pairQwenGapPp: deltaPp(symmetric.qwenNoDate, readPath.qwenNoDate),
    pairGlmGapPp: deltaPp(symmetric.glmNoDate, readPath.glmNoDate),
    datedRerankQwenGainPp: deltaPp(cosineRerank.qwenDated, cosineRerank.qwenNoDate),
    datedPairQwenDeltaPp: deltaPp(symmetric.qwenDated, readPath.qwenDated),
    datedPairGlmDeltaPp: deltaPp(symmetric.glmDated, readPath.glmDated),
    minAccuracy: Math.min(...accuracy),
    maxAccuracy: Math.max(...accuracy),
  };
}

function systemsReadingOf(input: SystemsInput): SystemsReading {
  const anchored = input.anchored;
  const anchorFree = input.anchorFree;
  const returned = systemOf(anchored, 'graphitiReturned');
  const valid = systemOf(anchored, 'graphitiValidFirst');
  const oldMem0 = systemOf(anchored, 'mem0_0_1_118');
  const eraseGlm = systemOf(anchored, 'eraseGlm');
  const oracle = systemOf(anchored, 'oracle');
  const afValid = systemOf(anchorFree, 'graphitiValidFirst');
  const afErase = systemOf(anchorFree, 'eraseGlm');
  const afSymmetric = systemOf(anchorFree, 'symmetric');
  const afMem0 = systemOf(anchorFree, 'mem0_2_0_11');
  const anchoredMem0 = systemOf(anchored, 'mem0_2_0_11');
  return {
    sampleFacts: input.sampleFacts,
    anchored,
    anchorFree,
    facts: input.facts,
    graphitiRecoveryPp: deltaPp(valid.curById, returned.curById),
    graphitiContaminationDrop: round4(returned.contaminationAt5 - valid.contaminationAt5),
    graphitiReaderGainPp: deltaPp(valid.reader, returned.reader),
    mem0AttributionGapPp: deltaPp(oldMem0.curById, oldMem0.curByText),
    eraseGlmHeadroomPp: deltaPp(oracle.curByText, eraseGlm.curByText),
    eraseAnchorFreeDropPp: deltaPp(eraseGlm.curByText, afErase.curByText),
    graphitiAnchorFreeDropPp: deltaPp(valid.curByText, afValid.curByText),
    symmetricAnchorFreeDropPp: deltaPp(
      systemOf(anchored, 'symmetric').curByText,
      afSymmetric.curByText,
    ),
    mem0AnchorFreeDropPp: deltaPp(anchoredMem0.curByText, afMem0.curByText),
  };
}

function versionReadingOf(input: VersionCountInput): VersionCountReading {
  const rows = input.rows;
  const bm25 = rowOf(rows, 'bm25');
  const bm25Rerank = rowOf(rows, 'bm25Rerank');
  const cosine = rowOf(rows, 'cosine');
  const cosineRerank = rowOf(rows, 'cosineRerank');
  const cosineRecency = rowOf(rows, 'cosineRecency');
  const reconsolidation = rowOf(rows, 'reconsolidation');
  const lexical = rowOf(rows, 'gazetteer');
  const oracle = rowOf(rows, 'oracle');
  return {
    counts: input.counts,
    rows: [bm25, bm25Rerank, cosine, cosineRerank, cosineRecency, reconsolidation, lexical, oracle],
    cosineRerankDropPp: deltaPp(cosineRerank.twoVersions, cosineRerank.threePlusVersions),
    lexicalDropPp: deltaPp(lexical.twoVersions, lexical.threePlusVersions),
    reconsolidationLeadPp: deltaPp(
      reconsolidation.threePlusVersions,
      cosineRerank.threePlusVersions,
    ),
    oracleDropPp: deltaPp(oracle.twoVersions, oracle.threePlusVersions),
  };
}

function lateReadingOf(input: LateReportsInput): LateReportsReading {
  const rerank = rowOf(input.rows, 'cosineRerank');
  const gazetteer = rowOf(input.rows, 'gazetteer');
  const oracle = rowOf(input.rows, 'oracle');
  const symmetric = rowOf(input.rows, 'symmetric');
  const ifNewer = rowOf(input.rows, 'ifNewerGazetteer');
  const last = LATE_LEVELS.length - 1;
  return {
    levels: input.levels,
    rows: [rerank, gazetteer, oracle, symmetric, ifNewer],
    overwriteDropPp: deltaPp(
      gazetteer.values[0] as number,
      gazetteer.values[last] as number,
    ),
    ifNewerDropPp: deltaPp(ifNewer.values[0] as number, ifNewer.values[last] as number),
    rerankDropPp: deltaPp(rerank.values[0] as number, rerank.values[last] as number),
    oracleDropPp: deltaPp(oracle.values[0] as number, oracle.values[last] as number),
    symmetricDropPp: deltaPp(symmetric.values[0] as number, symmetric.values[last] as number),
  };
}

function signalReadingOf(input: SignalCorruptionInput): SignalCorruptionReading {
  const cosine = rowOf(input.rows, 'cosine');
  const rerank = rowOf(input.rows, 'cosineRerank');
  const recency = rowOf(input.rows, 'cosineRecency');
  const threshold = rowOf(input.rows, 'threshold');
  const gazetteer = rowOf(input.rows, 'gazetteer');
  const invalidate = rowOf(input.rows, 'invalidateGazetteer');
  const oracle = rowOf(input.rows, 'oracle');
  const readPath = rowOf(input.rows, 'readPath');
  const symmetric = rowOf(input.rows, 'symmetric');
  const ifNewer = rowOf(input.rows, 'ifNewerGazetteer');
  const ifNewerOracle = rowOf(input.rows, 'ifNewerOracle');
  const both = input.rows.map((row) => row.values[3] as number);
  return {
    regimes: input.regimes,
    rows: [cosine, rerank, recency, threshold, gazetteer, invalidate, oracle, readPath, symmetric, ifNewer, ifNewerOracle],
    clockRerankDropPp: deltaPp(rerank.values[0] as number, rerank.values[1] as number),
    arrivalGazetteerDropPp: deltaPp(gazetteer.values[0] as number, gazetteer.values[2] as number),
    clockThresholdDropPp: deltaPp(threshold.values[0] as number, threshold.values[1] as number),
    arrivalThresholdDropPp: deltaPp(threshold.values[0] as number, threshold.values[2] as number),
    clockIfNewerDropPp: deltaPp(ifNewer.values[0] as number, ifNewer.values[1] as number),
    bothMax: Math.max(...both),
    bothMin: Math.min(...both),
  };
}

function inventoryReadingOf(input: InventoryInput): InventoryReading {
  return {
    ...input,
    fuzzyIncreasePp: round1(input.fuzzyDeficitMax - input.fuzzyDeficitMin),
    symmetricIncreasePp: round1(input.symmetricDeficitMax - input.symmetricDeficitMin),
    writeVsSymmetricRealGapPp: round1(input.openWorldWriteDeficit - input.openWorldDeficit),
  };
}

function replayReadingOf(input: ReplayInput): ReplayReading {
  const episodes = input.episodes;
  const total = episodes.length;
  const count = (pick: (episode: ReplayEpisodeInput) => boolean): number =>
    episodes.filter((episode) => pick(episode)).length;
  const top1SameCount = count(
    (episode) => episode.storeAllRankOne === episode.symmetricRankOne,
  );
  const qwenStoreAll = count((episode) => episode.qwenCorrectStoreAll);
  const qwenSymmetric = count((episode) => episode.qwenCorrectSymmetric);
  const glmStoreAll = count((episode) => episode.glmCorrectStoreAll);
  const glmSymmetric = count((episode) => episode.glmCorrectSymmetric);
  const qwenStoreAllPct = ratePct(qwenStoreAll, total);
  const qwenSymmetricPct = ratePct(qwenSymmetric, total);
  const glmStoreAllPct = ratePct(glmStoreAll, total);
  const glmSymmetricPct = ratePct(glmSymmetric, total);
  return {
    episodes: total,
    top1SameCount,
    storeAllContaminationPct: ratePct(count((episode) => episode.storeAllContaminated), total),
    symmetricContaminationPct: ratePct(count((episode) => episode.symmetricContaminated), total),
    currentAt1StoreAllPct: ratePct(
      count((episode) => episode.storeAllRankOne === 'current'),
      total,
    ),
    currentAt1SymmetricPct: ratePct(
      count((episode) => episode.symmetricRankOne === 'current'),
      total,
    ),
    qwenStoreAllPct,
    qwenSymmetricPct,
    qwenGapPp: round1(qwenSymmetricPct - qwenStoreAllPct),
    glmStoreAllPct,
    glmSymmetricPct,
    glmGapPp: round1(glmSymmetricPct - glmStoreAllPct),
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

function unit(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(`${label} must be a rate in [0, 1]`);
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

function rankOneValue(value: unknown, label: string): string {
  if (typeof value !== 'string' || !(RANK_ONE_VALUES as readonly string[]).includes(value)) {
    throw new RangeError(`${label} must be one of ${RANK_ONE_VALUES.join('/')}`);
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

function fixedArray<T>(
  value: unknown,
  length: number,
  label: string,
  check: (entry: unknown, entryLabel: string) => T,
): T[] {
  if (!Array.isArray(value) || value.length !== length) {
    throw new RangeError(`${label} must be an array of length ${length}`);
  }
  return value.map((entry, index) => check(entry, `${label}[${index}]`));
}

type ThresholdRule = {
  readonly key: keyof StaleThresholds;
  readonly check: (value: unknown, label: string) => number;
};

const THRESHOLD_RULES: readonly ThresholdRule[] = [
  { key: 'rateTolerance', check: nonNegative },
  { key: 'ppTolerance', check: nonNegative },
  { key: 'deficitTolerance', check: nonNegative },
  { key: 'minStoreAllContamination', check: unit },
  { key: 'maxRetentionContamination', check: unit },
  { key: 'minReaderGapPp', check: nonNegative },
  { key: 'minQwenGapPp', check: nonNegative },
  { key: 'minGlmGapPp', check: nonNegative },
  { key: 'expectedReplayEpisodes', check: positiveInt },
];

function validateThresholds(value: unknown): void {
  const thresholds = requireObject(value, 'thresholds');
  for (const rule of THRESHOLD_RULES) {
    if (!(rule.key in thresholds)) throw new RangeError(`thresholds.${rule.key} is missing`);
    rule.check(thresholds[rule.key], `thresholds.${rule.key}`);
  }
}

function requireRows(
  value: unknown,
  label: string,
  keyName: string,
  ids: readonly string[],
  validateRow: (row: Record<string, unknown>, label: string) => void,
): void {
  if (!Array.isArray(value) || value.length === 0) {
    throw new RangeError(`${label} must be a non-empty array`);
  }
  const seen = new Set<string>();
  for (const raw of value) {
    const row = requireObject(raw, `${label} row`);
    const id = nonEmpty(row[keyName], `${label}.${keyName}`);
    if (!ids.includes(id)) throw new RangeError(`${label} has unknown ${keyName} ${id}`);
    if (seen.has(id)) throw new RangeError(`duplicate ${label} ${keyName} ${id}`);
    seen.add(id);
    validateRow(row, `${label}.${id}`);
  }
  for (const id of ids) {
    if (!seen.has(id)) throw new RangeError(`${label} is missing ${keyName} ${id}`);
  }
}

function validateDataset(value: unknown): void {
  const dataset = requireObject(value, 'dataset');
  const ints = [
    'relations',
    'initialKeys',
    'crispSingleValue',
    'changedFacts',
    'valFacts',
    'testFacts',
    'statements',
    'anchorFreeAtOne',
    'maxVersions',
    'aliasForms',
    'fullCorpusExtraStatements',
    'fullCorpusStream',
    'openWorldInventory',
    'closedWorldInventory',
    'yearStart',
    'yearEnd',
  ] as const;
  for (const key of ints) positiveInt(dataset[key], `dataset.${key}`);
  nonNegative(dataset.meanVersions, 'dataset.meanVersions');
  percent(dataset.subjectsWithAliasPct, 'dataset.subjectsWithAliasPct');
  percent(dataset.aliasCollisionPct, 'dataset.aliasCollisionPct');
  percent(dataset.subjectsTouchedPct, 'dataset.subjectsTouchedPct');
}

function validateAnchored(value: unknown): void {
  const section = requireObject(value, 'anchored');
  requireRows(section.rows, 'anchored', 'policy', ANCHORED_POLICIES, (row, label) => {
    unit(row.currentAt1, `${label}.currentAt1`);
    unit(row.currentAt5, `${label}.currentAt5`);
    unit(row.staleAt1, `${label}.staleAt1`);
    unit(row.missAt1, `${label}.missAt1`);
    unit(row.contaminationAt5, `${label}.contaminationAt5`);
    positiveInt(row.slots, `${label}.slots`);
  });
}

function validateAnchorFree(value: unknown): void {
  const section = requireObject(value, 'anchorFree');
  requireRows(section.rows, 'anchorFree', 'policy', ANCHOR_FREE_POLICIES, (row, label) => {
    fixedArray(row.currentByAlias, ALIAS_LEVELS.length, `${label}.currentByAlias`, unit);
    unit(row.staleAt1, `${label}.staleAt1`);
    unit(row.missAt1, `${label}.missAt1`);
    unit(row.currentAt5, `${label}.currentAt5`);
    unit(row.contaminationAt5, `${label}.contaminationAt5`);
    positiveInt(row.slots, `${label}.slots`);
  });
}

function validateReader(value: unknown): void {
  const reader = requireObject(value, 'reader');
  requireRows(reader.rows, 'reader', 'policy', READER_POLICIES, (row, label) => {
    unit(row.currentAt1, `${label}.currentAt1`);
    unit(row.contaminationAt5, `${label}.contaminationAt5`);
    unit(row.qwenNoDate, `${label}.qwenNoDate`);
    unit(row.glmNoDate, `${label}.glmNoDate`);
    unit(row.qwenDated, `${label}.qwenDated`);
    unit(row.glmDated, `${label}.glmDated`);
  });
  const closedBook = requireObject(reader.closedBook, 'reader.closedBook');
  unit(closedBook.qwenNoDate, 'reader.closedBook.qwenNoDate');
  unit(closedBook.glmNoDate, 'reader.closedBook.glmNoDate');
  const census = requireObject(reader.census, 'reader.census');
  for (const key of [
    'policyPairs',
    'currentInversions',
    'contaminationInversions',
    'restrictedPairs',
    'restrictedCurrent',
    'restrictedContamination',
  ] as const) {
    nonNegativeInt(census[key], `reader.census.${key}`);
  }
  const presentation = requireObject(reader.presentation, 'reader.presentation');
  finiteNumber(presentation.beforePp, 'reader.presentation.beforePp');
  finiteNumber(presentation.afterPp, 'reader.presentation.afterPp');
  nonNegativeInt(presentation.retentionChangedAnswers, 'reader.presentation.retentionChangedAnswers');
  unit(reader.ceiling, 'reader.ceiling');
  unit(reader.rangeMin, 'reader.rangeMin');
  unit(reader.rangeMax, 'reader.rangeMax');
}

function validateSystems(value: unknown): void {
  const systems = requireObject(value, 'systems');
  positiveInt(systems.sampleFacts, 'systems.sampleFacts');
  const validateRow = (row: Record<string, unknown>, label: string): void => {
    unit(row.curById, `${label}.curById`);
    unit(row.curByText, `${label}.curByText`);
    unit(row.contaminationAt5, `${label}.contaminationAt5`);
    unit(row.reader, `${label}.reader`);
  };
  requireRows(systems.anchored, 'systems.anchored', 'id', SYSTEM_IDS, validateRow);
  requireRows(systems.anchorFree, 'systems.anchorFree', 'id', SYSTEM_IDS, validateRow);
  const facts = requireObject(systems.facts, 'systems.facts');
  positiveInt(facts.deployedSystems, 'systems.facts.deployedSystems');
  percent(facts.mem0MismatchedPct, 'systems.facts.mem0MismatchedPct');
  nonNegative(facts.attributionOverestimatePp, 'systems.facts.attributionOverestimatePp');
  positiveInt(facts.graphitiSupersessions, 'systems.facts.graphitiSupersessions');
  positiveInt(facts.graphitiSupersessionTotal, 'systems.facts.graphitiSupersessionTotal');
  positiveInt(facts.langMemUpdates, 'systems.facts.langMemUpdates');
  positiveInt(facts.langMemSlots, 'systems.facts.langMemSlots');
  nonNegativeInt(facts.eraseDeletes, 'systems.facts.eraseDeletes');
  nonNegativeInt(facts.eraseRewrites, 'systems.facts.eraseRewrites');
  nonNegativeInt(facts.eraseKeeps, 'systems.facts.eraseKeeps');
  percent(facts.eraseMissingVersionPct, 'systems.facts.eraseMissingVersionPct');
  unit(facts.oldestPolicy, 'systems.facts.oldestPolicy');
  unit(facts.storeAllOldest, 'systems.facts.storeAllOldest');
  nonNegativeInt(facts.probesPassed, 'systems.facts.probesPassed');
  positiveInt(facts.probesTotal, 'systems.facts.probesTotal');
}

function validateVersionCount(value: unknown): void {
  const section = requireObject(value, 'versionCount');
  const counts = requireObject(section.counts, 'versionCount.counts');
  nonNegativeInt(counts.twoVersions, 'versionCount.counts.twoVersions');
  nonNegativeInt(counts.threePlusVersions, 'versionCount.counts.threePlusVersions');
  requireRows(section.rows, 'versionCount', 'policy', VERSION_POLICIES, (row, label) => {
    unit(row.twoVersions, `${label}.twoVersions`);
    unit(row.threePlusVersions, `${label}.threePlusVersions`);
  });
}

function validateLateReports(value: unknown): void {
  const section = requireObject(value, 'lateReports');
  fixedArray(section.levels, LATE_LEVELS.length, 'lateReports.levels', unit);
  requireRows(section.rows, 'lateReports', 'policy', LATE_POLICIES, (row, label) => {
    fixedArray(row.values, LATE_LEVELS.length, `${label}.values`, unit);
  });
}

function validateSignalCorruption(value: unknown): void {
  const section = requireObject(value, 'signalCorruption');
  fixedArray(section.regimes, SIGNAL_REGIMES.length, 'signalCorruption.regimes', nonEmpty);
  requireRows(section.rows, 'signalCorruption', 'policy', SIGNAL_POLICIES, (row, label) => {
    fixedArray(row.values, SIGNAL_REGIMES.length, `${label}.values`, unit);
  });
}

function validateInventoryScale(value: unknown): void {
  const inv = requireObject(value, 'inventoryScale');
  nonNegative(inv.fuzzyDeficitMin, 'inventoryScale.fuzzyDeficitMin');
  nonNegative(inv.fuzzyDeficitMax, 'inventoryScale.fuzzyDeficitMax');
  finiteNumber(inv.symmetricDeficitMin, 'inventoryScale.symmetricDeficitMin');
  nonNegative(inv.symmetricDeficitMax, 'inventoryScale.symmetricDeficitMax');
  nonNegative(inv.advantageMinPp, 'inventoryScale.advantageMinPp');
  nonNegative(inv.advantageMaxPp, 'inventoryScale.advantageMaxPp');
  nonNegative(inv.symmetrizationFuzzyPp, 'inventoryScale.symmetrizationFuzzyPp');
  nonNegative(inv.symmetrizationAliasPp, 'inventoryScale.symmetrizationAliasPp');
  nonNegative(inv.resolverAfterSymmetryPp, 'inventoryScale.resolverAfterSymmetryPp');
  nonNegative(inv.realCorpusFuzzyDeficit, 'inventoryScale.realCorpusFuzzyDeficit');
  nonNegative(inv.exactDeficit, 'inventoryScale.exactDeficit');
  nonNegative(inv.embeddingDeficit, 'inventoryScale.embeddingDeficit');
  unit(inv.openWorldFuzzy, 'inventoryScale.openWorldFuzzy');
  nonNegative(inv.openWorldDeficit, 'inventoryScale.openWorldDeficit');
  nonNegative(inv.openWorldWriteDeficit, 'inventoryScale.openWorldWriteDeficit');
  nonNegative(inv.scaleOracleLeadPp, 'inventoryScale.scaleOracleLeadPp');
  nonNegativeInt(inv.naturalAliasAdvantageMin, 'inventoryScale.naturalAliasAdvantageMin');
  nonNegativeInt(inv.naturalAliasAdvantageMax, 'inventoryScale.naturalAliasAdvantageMax');
}

function validateReplay(value: unknown): void {
  const replay = requireObject(value, 'replay');
  if (!Array.isArray(replay.episodes) || replay.episodes.length === 0) {
    throw new RangeError('replay.episodes must be a non-empty array');
  }
  const seen = new Set<string>();
  for (const raw of replay.episodes) {
    const episode = requireObject(raw, 'replay episode');
    const id = nonEmpty(episode.id, 'replay episode id');
    if (seen.has(id)) throw new RangeError(`duplicate replay episode ${id}`);
    seen.add(id);
    rankOneValue(episode.storeAllRankOne, `replay.${id}.storeAllRankOne`);
    rankOneValue(episode.symmetricRankOne, `replay.${id}.symmetricRankOne`);
    for (const key of [
      'storeAllContaminated',
      'symmetricContaminated',
      'qwenCorrectStoreAll',
      'qwenCorrectSymmetric',
      'glmCorrectStoreAll',
      'glmCorrectSymmetric',
    ] as const) {
      booleanField(episode[key], `replay.${id}.${key}`);
    }
  }
}

export function validateStaleRetrievalInput(value: unknown): asserts value is StaleRetrievalInput {
  if (!isObject(value)) throw new RangeError('input must be an object');
  if (value.schema !== STALE_RETRIEVAL_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${STALE_RETRIEVAL_GATE_SCHEMA}`);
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
  positiveInt(reported.changedFacts, 'reference.reported.changedFacts');
  nonNegative(reported.controlledPairQwenGapPp, 'reference.reported.controlledPairQwenGapPp');
  nonNegative(reported.controlledPairGlmGapPp, 'reference.reported.controlledPairGlmGapPp');
  nonEmpty(reported.headline, 'reference.reported.headline');
  validateThresholds(value.thresholds);
  validateDataset(value.dataset);
  validateAnchored(value.anchored);
  validateAnchorFree(value.anchorFree);
  validateReader(value.reader);
  validateSystems(value.systems);
  validateVersionCount(value.versionCount);
  validateLateReports(value.lateReports);
  validateSignalCorruption(value.signalCorruption);
  validateInventoryScale(value.inventoryScale);
  validateReplay(value.replay);
  stringArray(value.notes, 'notes');
  const serialized = JSON.stringify(value).toLowerCase();
  for (const word of DOMAIN_WORDS) {
    if (serialized.includes(word)) throw new RangeError(`fixture leaks domain word: ${word}`);
  }
}

export function buildStaleRetrievalGate(input: StaleRetrievalInput): StaleRetrievalRecord {
  validateStaleRetrievalInput(input);

  const t = input.thresholds;
  const d = input.dataset;
  const anchored = anchoredReadingOf(input.anchored);
  const anchorFree = anchorFreeReadingOf(input.anchorFree);
  const reader = readerReadingOf(input.reader);
  const systems = systemsReadingOf(input.systems);
  const versionCount = versionReadingOf(input.versionCount);
  const lateReports = lateReadingOf(input.lateReports);
  const signalCorruption = signalReadingOf(input.signalCorruption);
  const inventoryScale = inventoryReadingOf(input.inventoryScale);
  const replay = replayReadingOf(input.replay);

  const aRows = anchored.rows;
  const afRows = anchorFree.rows;
  const rRows = reader.rows;
  const bm25 = rowOf(aRows, 'bm25');
  const bm25Rerank = rowOf(aRows, 'bm25Rerank');
  const cosine = rowOf(aRows, 'cosine');
  const cosineRerank = rowOf(aRows, 'cosineRerank');
  const reconsolidation = rowOf(aRows, 'reconsolidation');
  const gazetteer = rowOf(aRows, 'gazetteer');
  const oracle = rowOf(aRows, 'oracle');
  const thresholdAf = rowOf(afRows, 'threshold');
  const gazetteerAf = rowOf(afRows, 'gazetteer');
  const fuzzyAf = rowOf(afRows, 'fuzzyLinker');
  const linkerAliasAf = rowOf(afRows, 'linkerAlias');
  const readPathAf = rowOf(afRows, 'readPath');
  const symmetricAf = rowOf(afRows, 'symmetric');
  const symmetricAliasAf = rowOf(afRows, 'symmetricAlias');
  const readerCosRerank = rowOf(rRows, 'cosineRerank');
  const readerRead = rowOf(rRows, 'readPath');
  const readerSym = rowOf(rRows, 'symmetric');
  const sy = systems.anchored;
  const syAf = systems.anchorFree;
  const syGraphitiReturned = systemOf(sy, 'graphitiReturned');
  const syGraphitiValid = systemOf(sy, 'graphitiValidFirst');
  const syEraseGlm = systemOf(sy, 'eraseGlm');
  const syCosine = systemOf(sy, 'cosine');
  const versionRows = versionCount.rows;
  const vCosineRerank = rowOf(versionRows, 'cosineRerank');
  const vReconsolidation = rowOf(versionRows, 'reconsolidation');
  const vLexical = rowOf(versionRows, 'gazetteer');
  const vOracle = rowOf(versionRows, 'oracle');
  const lateRows = lateReports.rows;
  const lateRerank = rowOf(lateRows, 'cosineRerank');
  const lateGazetteer = rowOf(lateRows, 'gazetteer');
  const lateOracle = rowOf(lateRows, 'oracle');
  const lateIfNewer = rowOf(lateRows, 'ifNewerGazetteer');
  const signalRows = signalCorruption.rows;
  const signalRerank = rowOf(signalRows, 'cosineRerank');
  const signalThreshold = rowOf(signalRows, 'threshold');
  const signalGazetteer = rowOf(signalRows, 'gazetteer');
  const signalReadPath = rowOf(signalRows, 'readPath');
  const signalSymmetric = rowOf(signalRows, 'symmetric');
  const signalIfNewer = rowOf(signalRows, 'ifNewerGazetteer');
  const census = reader.census;
  const presentation = reader.presentation;
  const inv = inventoryScale;
  const facts = systems.facts;

  const cores: boolean[] = [
    d.valFacts + d.testFacts === d.changedFacts &&
      d.valFacts === 424 &&
      d.testFacts === 468 &&
      d.changedFacts === 892 &&
      d.initialKeys === 5839 &&
      d.crispSingleValue === 900 &&
      d.relations === 9 &&
      d.statements === 995 &&
      d.anchorFreeAtOne === 472 &&
      d.meanVersions === 2.1 &&
      d.maxVersions === 6 &&
      d.subjectsWithAliasPct === 89 &&
      d.aliasForms === 1122 &&
      d.aliasCollisionPct === 3.5 &&
      d.subjectsTouchedPct === 17 &&
      d.fullCorpusExtraStatements === 6083 &&
      d.fullCorpusStream === d.statements + d.fullCorpusExtraStatements &&
      d.fullCorpusStream === 7078 &&
      d.openWorldInventory === d.testFacts &&
      d.openWorldInventory === 468 &&
      d.closedWorldInventory === 2995 &&
      d.yearStart === 2010 &&
      d.yearEnd === 2020 &&
      d.anchorFreeAtOne <= d.statements,
    anchored.maxTripleGap <= t.rateTolerance &&
      anchored.rows.length === ANCHORED_POLICIES.length &&
      anchored.rows.every(
        (row) =>
          row.currentAt5 >= row.currentAt1 - t.rateTolerance &&
          row.slots > 0 &&
          row.slots <= d.statements,
      ) &&
      near(cosine.currentAt1, 0.464, t.rateTolerance) &&
      near(cosine.staleAt1, 0.53, t.rateTolerance) &&
      near(gazetteer.currentAt1, 0.972, t.rateTolerance) &&
      near(gazetteer.contaminationAt5, 0, t.rateTolerance) &&
      near(oracle.currentAt1, 0.979, t.rateTolerance) &&
      near(bm25.currentAt1, 0.4, t.rateTolerance) &&
      near(cosineRerank.currentAt1, 0.925, t.rateTolerance),
    anchored.storeAllContaminationMin >= t.minStoreAllContamination &&
      anchored.storeAllContaminationMax <= 1 &&
      near(cosine.contaminationAt5, 0.974, t.rateTolerance) &&
      near(bm25.contaminationAt5, 0.991, t.rateTolerance) &&
      near(anchored.storeAllContaminationMin, 0.936, t.rateTolerance) &&
      cosine.staleAt1 > 0.5 &&
      bm25.staleAt1 > 0.5,
    near(cosineRerank.currentAt1, 0.925, t.rateTolerance) &&
      near(bm25Rerank.currentAt1, 0.936, t.rateTolerance) &&
      anchored.cosineRerankGainPp > 40 &&
      near(anchored.cosineRerankGainPp, 46.1, t.ppTolerance) &&
      anchored.bm25RerankGainPp > 50 &&
      near(anchored.bm25RerankGainPp, 53.6, t.ppTolerance) &&
      Math.abs(anchored.cosineRerankContaminationDelta) <= t.rateTolerance &&
      Math.abs(anchored.bm25RerankContaminationDelta) <= t.rateTolerance &&
      anchored.storeAllContaminationMin >= t.minStoreAllContamination,
    anchored.retentionContaminationMax <= t.maxRetentionContamination &&
      near(reconsolidation.contaminationAt5, 0.137, t.rateTolerance) &&
      gazetteer.contaminationAt5 <= t.rateTolerance &&
      cosine.contaminationAt5 - reconsolidation.contaminationAt5 > 0.8 &&
      gazetteer.slots < 500 &&
      reconsolidation.slots < 600 &&
      oracle.slots < 500 &&
      near(gazetteer.currentAt1, 0.972, t.rateTolerance) &&
      gazetteer.currentAt1 < oracle.currentAt1,
    near(gazetteerAf.currentByAlias[0] as number, gazetteer.currentAt1, t.rateTolerance) &&
      near(gazetteerAf.currentByAlias[4] as number, 0.169, t.rateTolerance) &&
      near(anchorFree.gazetteerDeficitPp, 65.8, t.deficitTolerance) &&
      near(thresholdAf.currentByAlias[4] as number, 0.513, t.rateTolerance) &&
      near(anchorFree.thresholdDeficitPp, 31.4, t.deficitTolerance) &&
      anchorFree.maxMonotonicViolation <= t.rateTolerance &&
      anchorFree.gazetteerGradientDropPp > 70 &&
      near(anchorFree.gazetteerGradientDropPp, 80.3, t.ppTolerance) &&
      anchorFree.thresholdGradientDropPp > 30 &&
      near(anchorFree.thresholdGradientDropPp, 34.6, t.ppTolerance) &&
      gazetteerAf.slots > 900 &&
      thresholdAf.slots > 500,
    anchorFree.gazetteerDeficitPp > anchorFree.thresholdDeficitPp &&
      anchorFree.thresholdDeficitPp > anchorFree.fuzzyDeficitPp &&
      anchorFree.fuzzyDeficitPp > anchorFree.linkerAliasDeficitPp &&
      anchorFree.linkerAliasDeficitPp > anchorFree.readPathDeficitPp &&
      anchorFree.readPathDeficitPp > anchorFree.symmetricAliasDeficitPp &&
      near(anchorFree.fuzzyDeficitPp, 11.3, t.deficitTolerance) &&
      near(anchorFree.linkerAliasDeficitPp, 5.1, t.deficitTolerance) &&
      near(anchorFree.readPathDeficitPp, -0.4, t.deficitTolerance) &&
      near(anchorFree.symmetricDeficitPp, -0.4, t.deficitTolerance) &&
      near(anchorFree.symmetricAliasDeficitPp, -8.5, t.deficitTolerance) &&
      near(fuzzyAf.currentByAlias[4] as number, 0.714, t.rateTolerance) &&
      near(linkerAliasAf.currentByAlias[4] as number, 0.776, t.rateTolerance) &&
      near(symmetricAf.currentByAlias[4] as number, 0.831, t.rateTolerance) &&
      near(symmetricAliasAf.currentByAlias[4] as number, 0.912, t.rateTolerance) &&
      symmetricAf.currentByAlias[4]! > linkerAliasAf.currentByAlias[4]!,
    near(readPathAf.missAt1, 0.045, t.rateTolerance) &&
      near(fuzzyAf.missAt1, 0.167, t.rateTolerance) &&
      fuzzyAf.missAt1 - readPathAf.missAt1 > 0.1 &&
      near(readPathAf.currentByAlias[4] as number, 0.831, t.rateTolerance) &&
      near(fuzzyAf.currentByAlias[4] as number, 0.714, t.rateTolerance) &&
      readPathAf.currentByAlias[4]! - fuzzyAf.currentByAlias[4]! > 0.1 &&
      near(readPathAf.currentByAlias[4] as number, symmetricAf.currentByAlias[4] as number, t.rateTolerance) &&
      near(readPathAf.contaminationAt5, 0.983, t.rateTolerance) &&
      readPathAf.contaminationAt5 - symmetricAf.contaminationAt5 > 0.9 &&
      near(symmetricAf.slots, 467, 0) &&
      near(readPathAf.slots, 995, 0) &&
      readPathAf.slots - symmetricAf.slots > 500 &&
      near(symmetricAliasAf.contaminationAt5, 0.024, t.rateTolerance) &&
      near(symmetricAliasAf.currentByAlias[4] as number, 0.912, t.rateTolerance),
    near(readerCosRerank.qwenNoDate, 0.329, t.rateTolerance) &&
      near(readerCosRerank.glmNoDate, 0.677, t.rateTolerance) &&
      near(reader.rerankCurrentGainPp, 46.1, t.ppTolerance) &&
      near(reader.rerankQwenDeltaPp, -22.9, t.ppTolerance) &&
      near(reader.rerankGlmDeltaPp, 6.6, t.ppTolerance) &&
      reader.rerankQwenDeltaPp < 0 &&
      reader.rerankGlmDeltaPp > 0 &&
      near(reader.retentionQwenDeltaPp, 42.5, t.ppTolerance) &&
      near(reader.retentionGlmDeltaPp, 36.8, t.ppTolerance) &&
      reader.retentionQwenDeltaPp > 40 &&
      reader.retentionGlmDeltaPp > 35,
    near(readerRead.currentAt1, readerSym.currentAt1, t.rateTolerance) &&
      near(readerRead.currentAt1, 0.989, t.rateTolerance) &&
      reader.pairQwenGapPp >= t.minQwenGapPp &&
      near(reader.pairQwenGapPp, 65.6, t.ppTolerance) &&
      reader.pairGlmGapPp >= t.minGlmGapPp &&
      near(reader.pairGlmGapPp, 29.5, t.ppTolerance) &&
      reader.pairQwenGapPp > t.minReaderGapPp &&
      near(readerRead.contaminationAt5, 0.998, t.rateTolerance) &&
      near(readerSym.contaminationAt5, 0, t.rateTolerance) &&
      readerRead.contaminationAt5 - readerSym.contaminationAt5 > 0.95 &&
      census.policyPairs === 42 &&
      census.currentInversions === 13 &&
      census.contaminationInversions === 2 &&
      census.restrictedPairs === 24 &&
      census.restrictedCurrent === 3 &&
      census.restrictedContamination === 0 &&
      census.currentInversions / census.policyPairs >
        census.restrictedCurrent / census.restrictedPairs &&
      census.contaminationInversions < census.currentInversions &&
      census.restrictedContamination < census.restrictedCurrent &&
      replay.episodes === t.expectedReplayEpisodes &&
      replay.top1SameCount === replay.episodes &&
      replay.currentAt1StoreAllPct === 100 &&
      replay.currentAt1SymmetricPct === 100 &&
      replay.storeAllContaminationPct > 50 &&
      replay.symmetricContaminationPct === 0 &&
      replay.qwenGapPp >= t.minQwenGapPp &&
      replay.glmGapPp >= t.minGlmGapPp,
    near(reader.closedBook.qwenNoDate, 0.088, t.rateTolerance) &&
      near(reader.closedBook.glmNoDate, 0.244, t.rateTolerance) &&
      near(readerCosRerank.qwenDated, 0.957, t.rateTolerance) &&
      near(reader.datedRerankQwenGainPp, 62.8, t.ppTolerance) &&
      reader.datedRerankQwenGainPp > 60 &&
      near(reader.datedPairQwenDeltaPp, 0, t.ppTolerance) &&
      near(reader.datedPairGlmDeltaPp, 1.5, t.ppTolerance) &&
      Math.abs(reader.datedPairGlmDeltaPp) <= 2 &&
      readerCosRerank.qwenDated - readerCosRerank.qwenNoDate > 0.6 &&
      readerSym.qwenDated - readerRead.qwenDated <= t.rateTolerance,
    near(presentation.beforePp, -22.9, t.ppTolerance) &&
      near(presentation.afterPp, 13.9, t.ppTolerance) &&
      presentation.beforePp < 0 &&
      presentation.afterPp > 0 &&
      presentation.afterPp - presentation.beforePp > 30 &&
      presentation.retentionChangedAnswers === 0 &&
      near(reader.ceiling, 0.994, t.rateTolerance) &&
      near(reader.rangeMin, 0.327, t.rateTolerance) &&
      near(reader.rangeMax, 0.985, t.rateTolerance) &&
      near(reader.minAccuracy, 0.327, t.rateTolerance) &&
      near(reader.maxAccuracy, 0.985, t.rateTolerance),
    systems.graphitiRecoveryPp > 40 &&
      near(systems.graphitiRecoveryPp, 48.6, t.ppTolerance) &&
      systems.graphitiContaminationDrop > 0.5 &&
      near(systems.graphitiContaminationDrop, 0.827, t.rateTolerance) &&
      systems.graphitiReaderGainPp > 25 &&
      near(systems.graphitiReaderGainPp, 30, t.ppTolerance) &&
      near(systems.mem0AttributionGapPp, 34, t.ppTolerance) &&
      near(systems.eraseGlmHeadroomPp, 3.4, t.ppTolerance) &&
      systems.eraseAnchorFreeDropPp > 20 &&
      systems.graphitiAnchorFreeDropPp > 15 &&
      systems.symmetricAnchorFreeDropPp > 5 &&
      systems.mem0AnchorFreeDropPp > 25 &&
      facts.deployedSystems === 4 &&
      facts.mem0MismatchedPct === 62 &&
      facts.attributionOverestimatePp === 34 &&
      facts.graphitiSupersessions === 157 &&
      facts.graphitiSupersessionTotal === 179 &&
      facts.langMemUpdates === 375 &&
      facts.langMemSlots === 327 &&
      facts.eraseDeletes === 147 &&
      facts.eraseRewrites === 88 &&
      facts.eraseKeeps === 1395 &&
      facts.eraseMissingVersionPct === 13.3 &&
      near(facts.oldestPolicy, 0.353, t.rateTolerance) &&
      near(facts.storeAllOldest, 0.007, t.rateTolerance) &&
      facts.oldestPolicy > facts.storeAllOldest &&
      facts.probesPassed === 4 &&
      facts.probesTotal === 6 &&
      near(syGraphitiReturned.curById, 0.347, t.rateTolerance) &&
      syGraphitiReturned.curById < syCosine.curById &&
      syGraphitiValid.curById > syCosine.curById &&
      near(syEraseGlm.curById, 0.953, t.rateTolerance) &&
      near(syEraseGlm.contaminationAt5, 0.06, t.rateTolerance) &&
      near(syEraseGlm.reader, 0.98, t.rateTolerance) &&
      syAf.length === SYSTEM_IDS.length,
    near(signalCorruption.clockRerankDropPp, 44.1, t.ppTolerance) &&
      signalCorruption.clockRerankDropPp > 40 &&
      near(signalCorruption.arrivalGazetteerDropPp, 50, t.ppTolerance) &&
      signalCorruption.arrivalGazetteerDropPp > 45 &&
      near(signalCorruption.clockThresholdDropPp, 0, t.ppTolerance) &&
      near(signalCorruption.arrivalThresholdDropPp, 40.7, t.ppTolerance) &&
      signalCorruption.arrivalThresholdDropPp > 35 &&
      near(signalCorruption.clockIfNewerDropPp, 48.4, t.ppTolerance) &&
      near(signalCorruption.bothMax, 0.477, t.rateTolerance) &&
      near(signalCorruption.bothMin, 0.447, t.rateTolerance) &&
      signalCorruption.bothMax <= 0.5 &&
      signalCorruption.bothMin > 0.4 &&
      near(signalRerank.values[0] as number, 0.925, t.rateTolerance) &&
      near(signalRerank.values[1] as number, 0.484, t.rateTolerance) &&
      near(signalRerank.values[2] as number, 0.925, t.rateTolerance) &&
      near(signalRerank.values[3] as number, 0.449, t.rateTolerance) &&
      near(signalThreshold.values[0] as number, 0.859, t.rateTolerance) &&
      near(signalThreshold.values[1] as number, 0.859, t.rateTolerance) &&
      near(signalThreshold.values[2] as number, 0.452, t.rateTolerance) &&
      near(signalThreshold.values[3] as number, 0.452, t.rateTolerance) &&
      near(signalGazetteer.values[2] as number, 0.472, t.rateTolerance) &&
      near(signalIfNewer.values[1] as number, 0.488, t.rateTolerance) &&
      near(signalIfNewer.values[2] as number, 0.972, t.rateTolerance) &&
      near(signalReadPath.values[0] as number, 0.989, t.rateTolerance) &&
      near(signalReadPath.values[1] as number, 0.491, t.rateTolerance) &&
      near(signalReadPath.values[2] as number, 0.989, t.rateTolerance) &&
      near(signalSymmetric.values[1] as number, 0.989, t.rateTolerance) &&
      near(signalSymmetric.values[2] as number, 0.477, t.rateTolerance) &&
      near(signalSymmetric.values[3] as number, 0.477, t.rateTolerance) &&
      SIGNAL_REGIMES.every((regime, index) => signalCorruption.regimes[index] === regime),
    near(lateReports.overwriteDropPp, 48.6, t.ppTolerance) &&
      lateReports.overwriteDropPp > 45 &&
      near(lateReports.ifNewerDropPp, 0, t.ppTolerance) &&
      near(lateReports.rerankDropPp, 0, t.ppTolerance) &&
      lateReports.oracleDropPp > 45 &&
      lateReports.symmetricDropPp > 45 &&
      near(lateGazetteer.values[0] as number, 0.972, t.rateTolerance) &&
      near(lateGazetteer.values[1] as number, 0.875, t.rateTolerance) &&
      near(lateGazetteer.values[2] as number, 0.729, t.rateTolerance) &&
      near(lateGazetteer.values[3] as number, 0.486, t.rateTolerance) &&
      near(lateIfNewer.values[0] as number, 0.972, t.rateTolerance) &&
      near(lateIfNewer.values[3] as number, 0.972, t.rateTolerance) &&
      near(lateOracle.values[3] as number, 0.491, t.rateTolerance) &&
      near(lateRerank.values[0] as number, 0.925, t.rateTolerance) &&
      near(lateRerank.values[3] as number, 0.925, t.rateTolerance) &&
      LATE_LEVELS.every((level, index) => near(lateReports.levels[index] as number, level, t.rateTolerance)),
    versionCount.counts.twoVersions === 423 &&
      versionCount.counts.threePlusVersions === 45 &&
      versionCount.counts.twoVersions + versionCount.counts.threePlusVersions === d.testFacts &&
      near(vCosineRerank.twoVersions, 0.967, t.rateTolerance) &&
      near(vCosineRerank.threePlusVersions, 0.533, t.rateTolerance) &&
      versionCount.cosineRerankDropPp > 40 &&
      near(versionCount.cosineRerankDropPp, 43.4, t.ppTolerance) &&
      near(versionCount.lexicalDropPp, 1.8, t.ppTolerance) &&
      versionCount.lexicalDropPp < 5 &&
      near(versionCount.reconsolidationLeadPp, 24.5, t.ppTolerance) &&
      versionCount.reconsolidationLeadPp > 20 &&
      near(vReconsolidation.twoVersions, 0.868, t.rateTolerance) &&
      near(vReconsolidation.threePlusVersions, 0.778, t.rateTolerance) &&
      vReconsolidation.threePlusVersions > vCosineRerank.threePlusVersions &&
      vReconsolidation.twoVersions < vCosineRerank.twoVersions &&
      near(vLexical.threePlusVersions, 0.956, t.rateTolerance) &&
      near(vOracle.twoVersions, 0.981, t.rateTolerance) &&
      near(vOracle.threePlusVersions, 0.956, t.rateTolerance) &&
      near(versionCount.oracleDropPp, 2.5, t.ppTolerance),
    inv.fuzzyDeficitMax - inv.fuzzyDeficitMin > 10 &&
      near(inv.fuzzyDeficitMin, 11.3, t.deficitTolerance) &&
      near(inv.fuzzyDeficitMax, 28.6, t.deficitTolerance) &&
      inv.symmetricDeficitMax - inv.symmetricDeficitMin > 15 &&
      near(inv.symmetricDeficitMin, -0.4, t.deficitTolerance) &&
      near(inv.symmetricDeficitMax, 19.7, t.deficitTolerance) &&
      inv.advantageMinPp >= 9 &&
      inv.advantageMaxPp <= 12.6 &&
      inv.symmetrizationFuzzyPp > 10 &&
      inv.symmetrizationAliasPp > 10 &&
      inv.resolverAfterSymmetryPp > 7 &&
      near(inv.realCorpusFuzzyDeficit, 23.7, t.deficitTolerance) &&
      near(inv.exactDeficit, 65.8, t.deficitTolerance) &&
      near(inv.embeddingDeficit, 31.4, t.deficitTolerance) &&
      near(inv.openWorldFuzzy, 0.624, t.rateTolerance) &&
      near(inv.openWorldDeficit, 6.6, t.deficitTolerance) &&
      near(inv.openWorldWriteDeficit, 23.7, t.deficitTolerance) &&
      near(inv.scaleOracleLeadPp, 6.3, t.ppTolerance) &&
      inv.naturalAliasAdvantageMin >= 2 &&
      inv.naturalAliasAdvantageMax <= 3 &&
      inventoryScale.fuzzyIncreasePp > 15 &&
      inventoryScale.symmetricIncreasePp > 18 &&
      inventoryScale.writeVsSymmetricRealGapPp > 15,
    replay.episodes === t.expectedReplayEpisodes &&
      replay.top1SameCount === replay.episodes &&
      replay.currentAt1StoreAllPct === 100 &&
      replay.currentAt1SymmetricPct === 100 &&
      near(replay.storeAllContaminationPct, 60, t.ppTolerance) &&
      replay.storeAllContaminationPct > 50 &&
      replay.symmetricContaminationPct === 0 &&
      near(replay.qwenStoreAllPct, 40, t.ppTolerance) &&
      replay.qwenSymmetricPct === 100 &&
      near(replay.glmStoreAllPct, 70, t.ppTolerance) &&
      replay.glmSymmetricPct === 100 &&
      near(replay.qwenGapPp, 60, t.ppTolerance) &&
      near(replay.glmGapPp, 30, t.ppTolerance) &&
      replay.qwenGapPp > replay.glmGapPp &&
      replay.qwenGapPp >= t.minQwenGapPp &&
      replay.glmGapPp >= t.minGlmGapPp,
  ];

  const verdict: StaleVerdict = {
    datasetReconciles: cores[0] as boolean,
    anchoredRatesReconcile: cores[1] as boolean,
    storeAllContaminated: cores[2] as boolean,
    rerankLiftsTopOneNotContamination: cores[3] as boolean,
    retentionClearsContamination: cores[4] as boolean,
    aliasWithdrawalCollapsesExactKeying: cores[5] as boolean,
    keyingLadderOrdered: cores[6] as boolean,
    symmetricKeyingJoinsWriteAndRead: cores[7] as boolean,
    readerTrackDivergesFromRetrieval: cores[8] as boolean,
    controlledPairProvesCurrentMetricInsufficient: cores[9] as boolean,
    datesCloseTheGap: cores[10] as boolean,
    presentationOrderMatters: cores[11] as boolean,
    deployedSystemsHeterogeneous: cores[12] as boolean,
    eachFixReadsOneSignal: cores[13] as boolean,
    lateStaleBreaksOverwrite: cores[14] as boolean,
    versionCountHeterogeneous: cores[15] as boolean,
    inventoryScalingHolds: cores[16] as boolean,
    replayControlledPairHolds: cores[17] as boolean,
    replicationVerified: cores.every((value) => value),
  };

  return {
    schema: STALE_RETRIEVAL_GATE_SCHEMA,
    metric: input.metric ?? STALE_RETRIEVAL_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    reading: {
      dataset: d,
      anchored,
      anchorFree,
      reader,
      systems,
      versionCount,
      lateReports,
      signalCorruption,
      inventoryScale,
      replay,
    },
    verdict,
    reference: input.reference,
    dimensions: [
      {
        name: 'stale-retrieval arithmetic across anchored, anchor-free, reader, deployed-system, version-count, late-report, signal-corruption and inventory regimes plus a controlled-pair replay',
        status: 'comparable',
        reason:
          'Rates, deficits, reader gaps, censuses and replay accuracies are recomputed from committed rows; no model or embedding call is made.',
      },
      {
        name: 'the published 2611.19752v1 StaleBench study',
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
        name: 'a measured stale-retrieval run on microglia own memory workload',
        status: 'not-comparable',
        reason:
          'The replay is synthetic; an on-policy stale-retrieval run over the cortex memory layer is a later lane-adapter step.',
      },
    ],
    notes: input.notes,
    limitations: [
      'The 10-episode controlled-pair replay is a deterministic synthetic demonstration and is not a paid on-policy model run.',
      'Published paper figures are reference only and never decide a verdict.',
      'The paper prices fixes in accuracy points and slots; it reports no total token or price bill and no CNY claim is made.',
      'The HTML extraction was truncated after Appendix E, so Appendix F-W figures are not used.',
      'The study is limited to single-valued changing facts over 468 test facts and English templates; conversational coreference is out of scope.',
    ],
  };
}

export function checkStaleRetrievalGate(record: StaleRetrievalRecord, input: StaleRetrievalInput): void {
  if (record === null || typeof record !== 'object' || record.schema !== input.schema) {
    throw new RangeError('record schema mismatch');
  }
  const expected = buildStaleRetrievalGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) {
    throw new RangeError('stale-retrieval: the record does not recompute from its inputs');
  }
}

export function staleRetrievalGateLines(record: StaleRetrievalRecord): string[] {
  const r = record.reading;
  const v = record.verdict;
  const status = (value: boolean): string => (value ? 'true' : 'false');
  const d = r.dataset;
  const a = r.anchored;
  const af = r.anchorFree;
  const rd = r.reader;
  const sy = r.systems;
  const vc = r.versionCount;
  const lr = r.lateReports;
  const sg = r.signalCorruption;
  const inv = r.inventoryScale;
  const rp = r.replay;
  return [
    `metric: ${record.metric}`,
    `dataset: facts ${d.changedFacts} initial ${d.initialKeys} crisp ${d.crispSingleValue} relations ${d.relations}; splits ${d.valFacts}+${d.testFacts}; statements ${d.statements} anchorFree ${d.anchorFreeAtOne}; versions mean ${d.meanVersions} max ${d.maxVersions}; aliases ${d.aliasForms} forms ${d.aliasCollisionPct}% collide ${d.subjectsTouchedPct}% subjects ${d.subjectsWithAliasPct}%; fullCorpus ${d.fullCorpusExtraStatements}->${d.fullCorpusStream} inventories ${d.openWorldInventory}/${d.closedWorldInventory} years ${d.yearStart}-${d.yearEnd}`,
    `anchored: rows ${a.rows.length} tripleGap ${a.maxTripleGap}; storeAllContamination ${a.storeAllContaminationMin}-${a.storeAllContaminationMax}; rerankGain cosine ${a.cosineRerankGainPp} bm25 ${a.bm25RerankGainPp}; rerankContDelta ${a.cosineRerankContaminationDelta}/${a.bm25RerankContaminationDelta}; retentionContMax ${a.retentionContaminationMax}`,
    `anchorFree: oracle ${af.oracleAtOne}; deficits threshold ${af.thresholdDeficitPp} gazetteer ${af.gazetteerDeficitPp} fuzzy ${af.fuzzyDeficitPp} linkerAlias ${af.linkerAliasDeficitPp} readPath ${af.readPathDeficitPp} symmetric ${af.symmetricDeficitPp} symmetricAlias ${af.symmetricAliasDeficitPp}; gradientDrop gazetteer ${af.gazetteerGradientDropPp} threshold ${af.thresholdGradientDropPp}; monotonicViolation ${af.maxMonotonicViolation}`,
    `reader: rerankGain ${rd.rerankCurrentGainPp} qwenDelta ${rd.rerankQwenDeltaPp} glmDelta ${rd.rerankGlmDeltaPp}; retentionQwen ${rd.retentionQwenDeltaPp} retentionGlm ${rd.retentionGlmDeltaPp}; pairQwen ${rd.pairQwenGapPp} pairGlm ${rd.pairGlmGapPp}; datedRerankGain ${rd.datedRerankQwenGainPp} datedPairQwen ${rd.datedPairQwenDeltaPp} datedPairGlm ${rd.datedPairGlmDeltaPp}; closedBook ${rd.closedBook.qwenNoDate}/${rd.closedBook.glmNoDate}; census ${rd.census.currentInversions}/${rd.census.policyPairs} vs ${rd.census.contaminationInversions}/${rd.census.policyPairs} restricted ${rd.census.restrictedCurrent}/${rd.census.restrictedPairs} vs ${rd.census.restrictedContamination}/${rd.census.restrictedPairs}; range ${rd.rangeMin}-${rd.rangeMax} ceiling ${rd.ceiling}`,
    `systems: graphitiRecovery ${sy.graphitiRecoveryPp} contDrop ${sy.graphitiContaminationDrop} readerGain ${sy.graphitiReaderGainPp}; mem0AttributionGap ${sy.mem0AttributionGapPp}; eraseHeadroom ${sy.eraseGlmHeadroomPp}; anchorFreeDrop erase ${sy.eraseAnchorFreeDropPp} graphiti ${sy.graphitiAnchorFreeDropPp} symmetric ${sy.symmetricAnchorFreeDropPp} mem0 ${sy.mem0AnchorFreeDropPp}; oldest ${sy.facts.oldestPolicy} vs ${sy.facts.storeAllOldest}`,
    `versionCount: n ${vc.counts.twoVersions}/${vc.counts.threePlusVersions}; rerankDrop ${vc.cosineRerankDropPp} lexicalDrop ${vc.lexicalDropPp} reconsolidationLead ${vc.reconsolidationLeadPp} oracleDrop ${vc.oracleDropPp}`,
    `lateReports: overwriteDrop ${lr.overwriteDropPp} ifNewerDrop ${lr.ifNewerDropPp} rerankDrop ${lr.rerankDropPp} oracleDrop ${lr.oracleDropPp} symmetricDrop ${lr.symmetricDropPp}`,
    `signals: clockRerankDrop ${sg.clockRerankDropPp} arrivalGazetteerDrop ${sg.arrivalGazetteerDropPp} clockThresholdDrop ${sg.clockThresholdDropPp} arrivalThresholdDrop ${sg.arrivalThresholdDropPp} clockIfNewerDrop ${sg.clockIfNewerDropPp} both ${sg.bothMin}-${sg.bothMax}`,
    `inventory: fuzzy ${inv.fuzzyDeficitMin}-${inv.fuzzyDeficitMax} increase ${inv.fuzzyIncreasePp}; symmetric ${inv.symmetricDeficitMin}-${inv.symmetricDeficitMax} increase ${inv.symmetricIncreasePp}; advantage ${inv.advantageMinPp}-${inv.advantageMaxPp}; realGap ${inv.writeVsSymmetricRealGapPp}`,
    `replay: episodes ${rp.episodes} top1Same ${rp.top1SameCount}; contamination storeAll ${rp.storeAllContaminationPct}% symmetric ${rp.symmetricContaminationPct}%; currentAt1 ${rp.currentAt1StoreAllPct}/${rp.currentAt1SymmetricPct}; qwen ${rp.qwenStoreAllPct}->${rp.qwenSymmetricPct} gap ${rp.qwenGapPp}; glm ${rp.glmStoreAllPct}->${rp.glmSymmetricPct} gap ${rp.glmGapPp}`,
    `dataset reconciles: ${status(v.datasetReconciles)}`,
    `anchored rates reconcile: ${status(v.anchoredRatesReconcile)}`,
    `store-all contaminated: ${status(v.storeAllContaminated)}`,
    `rerank lifts top-1 not contamination: ${status(v.rerankLiftsTopOneNotContamination)}`,
    `retention clears contamination: ${status(v.retentionClearsContamination)}`,
    `alias withdrawal collapses exact keying: ${status(v.aliasWithdrawalCollapsesExactKeying)}`,
    `keying ladder ordered: ${status(v.keyingLadderOrdered)}`,
    `symmetric keying joins write and read: ${status(v.symmetricKeyingJoinsWriteAndRead)}`,
    `reader track diverges from retrieval: ${status(v.readerTrackDivergesFromRetrieval)}`,
    `controlled pair proves current metric insufficient: ${status(v.controlledPairProvesCurrentMetricInsufficient)}`,
    `dates close the gap: ${status(v.datesCloseTheGap)}`,
    `presentation order matters: ${status(v.presentationOrderMatters)}`,
    `deployed systems heterogeneous: ${status(v.deployedSystemsHeterogeneous)}`,
    `each fix reads one signal: ${status(v.eachFixReadsOneSignal)}`,
    `late stale breaks overwrite: ${status(v.lateStaleBreaksOverwrite)}`,
    `version count heterogeneous: ${status(v.versionCountHeterogeneous)}`,
    `inventory scaling holds: ${status(v.inventoryScalingHolds)}`,
    `replay controlled pair holds: ${status(v.replayControlledPairHolds)}`,
    `replication verified: ${v.replicationVerified ? 'true' : 'FALSIFIED'}`,
  ];
}
