/**
 * `@agentix-e/microglia/protocol` — the contracts, the pure algorithms, and the instrument.
 *
 * One subpath for what used to be two packages, because they are one thing: the field list a host
 * writes (`KnowledgeItem`, `FeedbackEvent`, `KnowledgePack`), the value-free algorithms that operate
 * on it (`hashJson`, `mmrSelect`, `mcnemarExact`), and the publication gates that decide whether a
 * measurement of it may be believed at all.
 *
 *   import { buildProtocolGates, GATE_ORDER, inGateOrder } from '@agentix-e/microglia/protocol';
 *   import type { LaneAdapter } from '@agentix-e/microglia/protocol';
 *
 * The split into `core`, `kernel` and `protocol` cost every host three installs and every reader two
 * hops, and none of the three compiled without the others' types. They are now one directory: the
 * domain half (`./domain.ts` — the field list and the value-free algorithms) and the gate half
 * (below). Both are published here, because a lane that measures needs both; a host that only embeds
 * the library imports the package root, which composes the domain half and never the instrument.
 *
 * ## What it holds
 *
 *  - **45 validity gates**, of which 8 are scenario-bound (`V4`, `V10` take an optional scenario
 *    field; the eight transfer ids arrive as arguments) and 31 are always present;
 *  - the **publication order** of those gates, as data, because a committed artefact's gate sequence
 *    is compared against its pre-registration and re-rendered byte for byte on every push;
 *  - the **`LaneAdapter` contract** — five methods — which is how a second scenario is measured by the
 *    same apparatus instead of writing a weaker one beside itself.
 *
 * ## What the second scenario changed
 *
 * Stage 1 measured portability by asking each gate's signature whether it names a scenario type, and
 * got 37 of 39. Stage 2 ran a second scenario through the apparatus and found that the question was
 * about the wrong noun: **a gate is evaluable when the lane ran the arm whose bookkeeping it reads**,
 * and that is a property of the arm inventory, not of the type. `V45-clearance-dose-matched` names no
 * scenario type and is unreachable for a lane that ran no clearance arm. The apparatus is
 * scenario-agnostic — τ² is measured by it with zero edits — and the gate *set* is a catalogue of
 * conditions, of which each lane instantiates the subset its arms can support.
 *
 * The same run found the input type's other defect: eight fields were mandatory, two of them
 * knowable only to a lane whose model runs in-process, so a lane that could prove four gates could
 * not call this function at all. Every one of those eight is now optional, and a gate whose field is
 * missing is absent rather than green — the rule this package already applied to its scenario half.
 *
 * ## What it deliberately does not hold
 *
 * Execution, parsing, scoring, and every type named after a scenario. Those live in the adapter, so
 * that "this protocol is scenario-agnostic" is a fact about the imports rather than an intention:
 * this package has no runtime dependency and cannot name a scenario even if someone wanted it to.
 */
export * from './domain.js';

export {
  addDays,
  formatCalendarDate,
  normalizeRelativeTime,
  parseLaneTimestamp,
  type CalendarDate,
} from './time.js';

export {
  buildProtocolGates,
  buildProtocolGatesWithScope,
  declaredEmptyVerdict,
  funnelReading,
  funnelVerdict,
  restoredVerdict,
  inGateOrder,
  GATE_ORDER,
  POWER_TARGET_PP,
  SUBSTRATE_FLOOR,
  transferGates,
  type EvidenceDelivery,
  type FramingDelivery,
  type FunnelInput,
  type FunnelVerdict,
  type OmittedGate,
  type ProtocolGateInput,
  type ScenarioGateInput,
  type ScopedGates,
  type TransferGateInput,
  type ValidityGate,
} from './gates.js';

export {
  packGate,
  scopeGates,
  storeReading,
  subjectOf,
  trialReading,
  type Declaration,
  type EmptyForm,
  type GateSubject,
} from './declaration.js';

export {
  blockingFailure,
  mergeGates,
  type LaneAdapter,
  type ScenarioGate,
} from './adapter.js';

export {
  EVALUATOR_PROGRAM_SCHEMA,
  DECISIVE_MULTIPLIER,
  validateEvaluatorProgram,
  evaluatorProgramJson,
  evaluatorDigest,
  diffEvaluatorPrograms,
  type EvaluatorDirection,
  type EvaluatorField,
  type EvaluatorGroup,
  type EvaluatorProgram,
  type EvaluatorProgramDiff,
  type EvaluatorRetirement,
  type EvaluatorRetirementKind,
  type EvaluatorRule,
  type EvaluatorTier,
  type ProgramValidation,
} from './evaluator-program.js';

export {
  EVALUATOR_EVIDENCE_SCHEMA,
  EVALUATOR_SPLITS_SCHEMA,
  EVALUATOR_GATE_IDS,
  EVALUATOR_GATE_ORDER,
  normalQuantile,
  alphaSpendZ,
  signTestOneSidedP,
  signTestZ,
  validateDeclaredEdit,
  type AcceptedEditEvidence,
  type BudgetRecord,
  type DeclaredEdit,
  type EditApplication,
  type EditValidation,
  type EvaluatorEvidence,
  type EvaluatorVerdict,
  type EvaluatorEvidenceRef,
  type EvidenceRefSplit,
  type EvidenceSplitKind,
  type GRecord,
  type MRecord,
  type SliceResult,
  type SplitAssignment,
  type SplitRecord,
  type ValidateRecord,
} from './evaluator-trace.js';

export {
  PREFERENCE_PAIR_SCHEMA,
  pairKey,
  normalisePreferencePair,
  positionSwapped,
  resolveAnnotation,
  blindPair,
  resolveBlindChoice,
  sampleWithAnchors,
  type AnchorOptions,
  type AnchoredSample,
  type AnnotationResolution,
  type AnnotationRule,
  type BlindPresentation,
  type PreferenceAdjudication,
  type PreferenceOutcome,
  type PreferencePair,
  type RaterAnnotation,
  type RaterChoice,
} from './preference.js';
