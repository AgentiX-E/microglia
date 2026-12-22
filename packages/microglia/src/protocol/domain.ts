/**
 * The domain half of `./protocol`: the field list and the pure algorithms, without the instrument.
 *
 * This module exists because of a number, not a taste. When `kernel` was folded into `protocol`
 * (R296), the barrel began re-exporting the gate catalogue and the SDK's root bundle grew from
 * 63,733 B to 84,830 B against a 63,900 B ceiling — a host that embeds the library would have paid
 * 21 KB for a measurement apparatus it never calls. The published `/protocol` still carries both
 * halves; the root entry imports this module, which is the same set of symbols it imported from
 * `kernel` before the fold.
 */
export type {
  Actor,
  ActorType,
  CorrectionOp,
  DistillCandidate,
  ErasureReport,
  ErasureSelector,
  ErasureTombstone,
  EvidenceRef,
  FeedbackEvent,
  FeedbackKind,
  FeedbackSignal,
  FoldSupport,
  FoldedGroup,
  Json,
  JsonObject,
  JsonPath,
  KnowledgeItem,
  KnowledgeKind,
  KnowledgePack,
  KnowledgePolarity,
  KnowledgeScope,
  KnowledgeStatus,
  Policy,
  ProvenanceTier,
  RatingValue,
  RecallQuery,
  RunProvenance,
  RunRecord,
  ShapeFold,
  ShapeMode,
  SpeakDecision,
  SpeakSilence,
  TaskRecord,
  TaskStatus,
  Utility,
} from './types.js';
export type {
  CcGate, CcGateInput, CcGateItem, CcGateReading, CcGateResult, CcGateVerdict,
  AdGate, AdGateInput, AdGateItem, AdGateReading, AdGateResult, AdGateVerdict,
  SbGate, SbGateInput, SbGateItem, SbGateReading, SbGateResult, SbGateVerdict,
  RaGate, RaGateInput, RaGateItem, RaGateReading, RaGateResult, RaGateVerdict,
  GgGate, GgGateInput, GgGateItem, GgGateReading, GgGateResult, GgGateVerdict,
  CuGate, CuGateInput, CuGateItem, CuGateReading, CuGateResult, CuGateVerdict,
  BsGate, BsGateInput, BsGateItem, BsGateReading, BsGateResult, BsGateVerdict,
  EvGate, EvGateInput, EvGateItem, EvGateReading, EvGateResult, EvGateVerdict,
  ApGate, ApGateInput, ApGateItem, ApGateReading, ApGateResult, ApGateVerdict,
  OcGate, OcGateInput, OcGateItem, OcGateReading, OcGateResult, OcGateVerdict,
  FmrGate, FmrGateInput, FmrGateItem, FmrGateReading, FmrGateResult, FmrGateVerdict,
  TvGate, TvGateInput, TvGateItem, TvGateReading, TvGateResult, TvGateVerdict,
  RiGate, RiGateInput, RiGateItem, RiGateReading, RiGateResult, RiGateVerdict,
  CfGate, CfGateInput, CfItem, CfGateReading, CfGateResult, CfGateVerdict,
  DtGate, DtGateInput, DtItem, DtGateReading, DtGateResult, DtGateVerdict,
  SgGate, SgGateInput, SgItem, SgGateReading, SgGateResult, SgGateVerdict,
  SpGate, SpGateInput, SpItem, SpGateReading, SpGateResult, SpGateVerdict,
  CpGate, CpGateInput, CpItem, CpGateReading, CpGateResult, CpGateVerdict,
  CfrGate, CfrGateInput, CfrItem, CfrGateReading, CfrGateResult, CfrGateVerdict,
  SrGate, SrGateInput, SrItem, SrGateReading, SrGateResult, SrGateVerdict,
  AlGate, AlGateInput, AlItem, AlGateReading, AlGateResult, AlGateVerdict,
  CaGate, CaGateInput, CaItem, CaGateReading, CaGateResult, CaGateVerdict,
  EgGate, EgGateInput, EgItem, EgGateReading, EgGateResult, EgGateVerdict,
  ProposerGate, ProposerGateInput, ProposerGateReading, ProposerGateResult, ProposerGateVerdict,
  SignatureGateReading, SignatureGateReason,
} from './types.js';

export { MicrogliaError, isMicrogliaError, type MicrogliaErrorCode } from './errors.js';

/**
 * The wire's field list, beside the type it reflects.
 *
 * Moved here from the HTTP package in R109: the driver that grades the shape arm builds its own facade
 * and has to parse the same knobs, and a second copy of the list is the defect this file exists to
 * prevent. A seventh knob added to `RecallQuery` arrives as a compile error one directory from the type
 * rather than one package away.
 */
export { recallQueryOf, type RecallFixed, type RecallParsed } from './recall-query.js';

/** Value, not a type: the ordering the promotion gate compares tiers with. */
export { TIER_RANK } from './types.js';
/** Value, not a type: the two names a `shape` knob may carry, in the order a table lists them. */
export { SHAPE_MODES } from './types.js';
/** Value, not a type: the five states a pack's silence can be in, so a zero is never read as a cause. */
export { SPEAK_SILENCES } from './types.js';
export { tierFor } from './provenance.js';
/** Value, not a type: the side an event's signal sits on, derived from the signal rather than the kind. */
export { polarityFor } from './provenance.js';

export { contentKey, mulberry32, newId, type RandomSource } from './ids.js';
export { fixedClock, steppingClock, systemClock, type Clock } from './clock.js';
export { canonicalize, hashJson, hashText, jsonEqual } from './hash.js';
export { withoutEvidence } from './knowledge.js';
export { applyOps, countLeaves, diffJson, editDistance, opCount } from './diff.js';
export {
  bm25Score,
  diceSimilarity,
  jaccardSimilarity,
  mmrSelect,
  queryCoverage,
  recallText,
  tokenize,
} from './similarity.js';
export { stemToken } from './stem.js';
export {
  bootstrapCI,
  clamp01,
  logBinomialPmf,
  logGamma,
  logit,
  mcnemarExact,
  mean,
  sigmoid,
  smoothedRate,
  stddev,
  variance,
  wilsonLower,
  type Interval,
} from './stats.js';
export {
  hasHighSeverity,
  redact,
  redactJson,
  scanForInjection,
  type GuardFinding,
  type RedactionResult,
} from './guard.js';
export { defaultPolicy, resolvePolicy } from './policy.js';
export { present } from './present.js';
export {
  WRITE_ADMISSION_THRESHOLD,
  WRITE_ADMISSION_TOP_S,
  admitWrite,
  neighbourhood,
  type WriteAdmissionOptions,
  type WriteDecision,
  type WriteNeighbour,
} from './write-admission.js';
export {
  applyOutcome,
  corroborationShare,
  createKnowledgeItem,
  observationsOf,
  decideStatus,
  dedupeKeyOf,
  countDistinctTasks,
  distinctTasks,
  expireKnowledge,
  isInlinePayload,
  mergeEvidence,
  isEventKind,
  recordContradiction,
  reinstate,
  scopeKey,
  scopeMatches,
  scoreKnowledge,
  specificity,
  statementIdentity,
  wouldChange,
  validityDecay,
  visibleBefore,
  type AdmissionDecision,
} from './knowledge.js';
export {
  SERVE_PROFILE,
  SERVE_PROFILE_FIELDS,
  describeServeProfile,
  diffServeProfile,
  sameServeProfile,
  serveOptions,
  type ServeBudgetBasis,
  type ServeField,
  type ServeNote,
  type ServeOptionValues,
  type ServeProfile,
  type ServeProfileDiff,
  type ServeProfileDivergence,
} from './serve-profile.js';

