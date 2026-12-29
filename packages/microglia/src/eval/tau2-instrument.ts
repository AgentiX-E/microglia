/**
 * What the τ² driver can see, reduced to the arm record the protocol's gates read.
 *
 * ## Why this is a module rather than a literal in the driver
 *
 * The BIRD lane reads everything the gates need out of its own process: it renders the prompt, calls
 * the model, parses the reply and executes the statement, so `meanPackIds`, the call tally, the
 * learning bookkeeping and the domain ledger are side effects of work it already did. The τ² lane
 * does none of that — the agent runs in another process and the evaluator hands back a verdict — so
 * the same readings have to be *reconstructed* from what crosses the boundary, and a reconstruction
 * is the kind of arithmetic that is wrong until it is tested.
 *
 * The second reason is that R29's prediction is about how many gates a second scenario can supply.
 * That prediction is only checkable if the mapping from raw counts to an arm record is one named
 * function with its own tests, rather than a block inside a driver that needs a τ² environment to run.
 * A dispatch is then evidence about the environment, not about the arithmetic.
 *
 * ## The four decisions
 *
 * 1. **An empty pack set is `0`, not absent.** V1 asks whether the memory injected anything; a run
 *    that served no items is V1's failure case, and `undefined` would turn "injected nothing" into
 *    "not applicable".
 * 2. **No calls is not perfect reliability.** `turns` is omitted when the run made none, because
 *    `0/0` reported as `0` is the strongest possible reliability claim made on no evidence.
 * 3. **An unobservable count omits its gate rather than defaulting — and nothing here is
 *    unobservable.** The first version of this file argued that the distillation failure count could
 *    not be seen from outside the store, and omitted the whole learning record to avoid handing
 *    `V32` a zero. `host.distill` returns that count; the driver was discarding it. A record that
 *    omits `V32` is a record that cannot say "nothing was distilled", which is exactly what the
 *    first cross-domain dispatch did.
 * 4. **The split is passed through with its repeats.** `tasks` counts distinct held-out tasks, which
 *    is the denominator a rate means; `split.test` keeps the evaluation order *including* repeats, so
 *    a driver that ran a task twice is visible to `V2` instead of being silently de-duplicated.
 * 5. **A zero says which zero it is.** `meanPackIds` is the mean of what the facade served, and both
 *    "the agent never asked" and "the store had nothing to serve" produce `0.00` from it. R42 served
 *    zero items from a store of fourteen and the record could not say which of the two it was, so the
 *    arm's census (`storeCensus`) and the request tally (`recall`) travel beside the rate.
 */
import type { PhaseCacheCensus } from "./cache-census.js";
import type { FaithfulnessCensus } from "./tau2-faithfulness.js";
import type { RehearsalRecord } from "./tau2-rehearsal.js";
import type { ServeRotationReport } from "./serve-rotation.js";
import type { RawLogCensus } from "./tau2-rawlog.js";
import { defaultPolicy } from "@agentix-e/microglia/protocol";
import type { FunnelInput } from "@agentix-e/microglia/protocol";
import type { AdmissionCensus, Tau2ArmRecord, Tau2EpisodeFailure } from "./tau2-gates.js";
import type { Tau2MemoryLayerRecord } from "./memory-layer.js";
import type { RedundancyCensus } from './store-redundancy.js';
import type { StoreItemSample } from "./store-items.js";
import type { ConsolidationCensus } from "@agentix-e/microglia/distill";
import type { InactionCensus } from "./inaction.js";
import type { YieldCensus } from "./tau2-yield.js";
import type { PlantCensus } from "./plant.js";
import type { PackCensus } from "./tau2-pack.js";
import type { ConsolidationSweep } from "./consolidation-sweep.js";
import type { SupportFloorResult } from "./tau2-support-floor.js";
import type { ProvenanceCensus } from "./tau2-provenance.js";
import type { QueryCensus } from "./tau2-queries.js";
import type { MergeCensus } from "./tau2-merge.js";
import {
  coverageHistogram,
  servedCensus,
  useCensus,
  type UseArm,
  type UseObservation,
} from "./tau2-use-census.js";

export type { AdmissionCensus } from "./tau2-gates.js";

const emptyAdmission = (): AdmissionCensus => ({
  measured: 0,
  trustMin: 0,
  trustMax: 0,
  trustMean: 0,
  supportMin: 0,
  supportMax: 0,
  supportMean: 0,
  confidenceMin: 0,
  confidenceMax: 0,
  confidenceMean: 0,
  supportOnly: 0,
});

const spread = (
  values: readonly number[],
): { min: number; max: number; mean: number } =>
  values.length === 0
    ? { min: 0, max: 0, mean: 0 }
    : {
        min: Math.min(...values),
        max: Math.max(...values),
        mean: values.reduce((sum, value) => sum + value, 0) / values.length,
      };

/** The form a distiller was asked for, and the ban's subject and count. See `Tau2Raw.distillForm`. */
export type DistillFormRecord = {
  readonly form: string;
  /** The action names the ban refused, from the corrections this run learned from. */
  readonly toolInventory: readonly string[];
  /** Candidates the host refused for naming one of them. */
  readonly refused: number;
  /**
   * The completion budget this run's distillation calls were given.
   *
   * Absent on every artefact before the field existed, which is what made R56's re-dispatch
   * unreadable on the one number a truncated reply would need: a store built under a 1,200-token
   * ceiling and one built under 2,000 are two experiments, and neither artefact said which it was.
   */
  readonly maxTokens?: number;
};

/**
 * R58: the unit distilled, the traces it read, and what the recurrence pass did with them.
 *
 * Three facts in one record because a trace arm's reading is uninterpretable without all three: the
 * unit says which object the model was shown, `traces`/`traced` say whether the document it was read
 * from carried that object at all (a run that fell back to corrections has the trace arm's name and
 * the control's store), and the census is the only place `supportAfter` exists — the store's items
 * carry `supportTasks` one at a time, and the distribution over them is what a recurrence threshold
 * asks about.
 */
export type DistillUnitRecord = {
  readonly unit: "correction" | "trace" | "raw";
  /** Traces the learning document carried. */
  readonly traces: number;
  /** Corrections that carried one, and were therefore distilled from a trace. */
  readonly traced: number;
  /** Candidates the interpreter returned before any screening. */
  readonly claims: number;
  /** Absent when the pass did not run, which on a trace arm is a defect rather than a zero. */
  readonly consolidation?: ConsolidationCensus;
};

/** The sentence every pack opened with. See `Tau2Raw.injectionNote`. */
export type InjectionNoteRecord = {
  readonly mode: "none" | "standard" | "hardened";
  readonly declared: boolean;
};

/** What the driver observed, exactly as it observed it. */
/**
 * What the provider says a phase cost, and the shape of what it was asked to hold.
 *
 * `cache_hit_rate` is the field this started for. Two arms send the same system prompt and the same
 * growing conversation, so a hit rate that differs between them by a factor is not a provider
 * fluctuation — it is one arm changing a prefix the other leaves alone, and it is billed at roughly
 * fifty times the rate on every token after the divergence point.
 *
 * `cache` is the field that ends the argument. A hit rate says *that* a prefix was not held; the
 * census says which part of the prompt was re-billed, by comparing the messages the lane sent against
 * the tokens the provider credited (see `cache-census.ts`).
 */
export type Tau2PhaseUsage = {
  readonly calls?: number | null;
  readonly prompt_tokens?: number | null;
  readonly completion_tokens?: number | null;
  readonly cached_tokens?: number | null;
  readonly uncached_tokens?: number | null;
  readonly cache_hit_rate?: number | null;
  /** Absent on every phase before the census, which is not the same as a phase that measured none. */
  readonly cache?: PhaseCacheCensus | null;
  /**
   * The phase's bill, priced by `run_split._cost` in the band it actually ran in.
   *
   * Forwarded rather than recomputed, because there are two copies of the rate card in this repository
   * (`eval/drivers/tau2/run_split.py` and `packages/microglia/src/eval/cost.ts`) and a third would be the one
   * that disagreed. Absent on every arm before the counter existed.
   */
  readonly cost?: {
    readonly usd?: number | null;
    readonly band?: string | null;
  } | null;
};

/**
 * R312: how the agent and simulator were sampled, read back from the phase's own summary.
 *
 * `temperature: null` means the dispatch named none and the provider's default ran — every arm
 * before R312, and the control condition of the noise-floor experiment. `seed` is the seed the
 * phase handed τ²'s runner. Both travel on every arm so two artefacts can be told apart by their
 * sampling configuration without reading a workflow log that no longer exists.
 */
export type Tau2Sampling = {
  readonly temperature: number | null;
  readonly seed: number;
};

/**
 * Parse the phase summary's `sampling` block, refusing a malformed one.
 *
 * Absent is a pre-R312 summary and returns `undefined` (the record omits the field, matching an
 * artefact that never measured it). Present but malformed throws: a dispatch whose temperature is
 * unreadable is not a dispatch whose temperature was anything in particular, and silently dropping
 * it would let the noise-floor gate treat two different configurations as one.
 */
export function samplingOf(
  summary: Record<string, unknown> | undefined,
): Tau2Sampling | undefined {
  const block = summary?.["sampling"];
  if (block === undefined) return undefined;
  if (block === null || typeof block !== "object" || Array.isArray(block)) {
    throw new Error("sampling must be an object");
  }
  const record = block as Record<string, unknown>;
  const temperature = record["temperature"];
  if (
    temperature !== null &&
    (typeof temperature !== "number" ||
      !Number.isFinite(temperature) ||
      temperature < 0 ||
      temperature > 2)
  ) {
    throw new Error(
      `sampling.temperature must be null or a finite number in [0, 2], got ${String(temperature)}`,
    );
  }
  const seed = record["seed"];
  if (typeof seed !== "number" || !Number.isInteger(seed) || seed < 0) {
    throw new Error(`sampling.seed must be a non-negative integer, got ${String(seed)}`);
  }
  return { temperature: temperature as number | null, seed };
}

export type Tau2Raw = {
  /** Task ids the store learned from. */
  readonly train: readonly string[];
  /** Task ids answered by the frozen store, in evaluation order and with repeats kept. */
  readonly test: readonly string[];
  /** Trials per task the grid was scored at. */
  readonly trials: number;
  /**
   * R312: the sampling configuration this arm's phase reported.
   *
   * Absent on every artefact before R312, and on a phase whose summary carried no block. It is
   * what lets the noise-floor command refuse to compare draws taken under different temperatures
   * instead of attributing their difference to memory.
   */
  readonly sampling?: Tau2Sampling;
  /**
   * R313: the journal this arm served its store from.
   *
   * Absent on the reference arm (it opens no store) and on every artefact before R313. A memory-side arm
   * states `{kind, storage, admit}` so a reader can tell a cortex-backed arm from the embedded journal
   * without a dispatch log; `admit` is `null` for the journal that has no gate.
   */
  readonly memoryLayer?: Tau2MemoryLayerRecord;
  /**
   * How many tasks each scenario holds, from the listing.
   *
   * The listing is the one place a run learns the size of the task set it was given a *cap* of, and
   * the cap is what hides it: an artefact that records fifty evaluated tasks says nothing about
   * whether the scenario had fifty or a thousand. The pair needs the difference, because the smallest
   * difference any split of a scenario can decide is a function of how many tasks there are to split —
   * see `ceilingOf`. Absent on artefacts written before this field existed, and the pair then says
   * nothing about the ceiling rather than inventing one.
   */
  readonly scenarioTasks?: { readonly learn: number; readonly test: number };
  /** Tasks dropped from the denominator because a trial carried no verdict. */
  readonly unscored: number;
  /**
   * The episodes behind `unscored`, with the reason τ² recorded for each.
   *
   * Optional because the field did not exist before R93 and because a driver reading a results file
   * — rather than running one — has no in-process `info` block to quote. An absent record is "not
   * collected", which the arm record reports as absent rather than as a clean run.
   */
  readonly failures?: readonly Tau2EpisodeFailure[];
  /** Items in each pack the recall facade served, one entry per request. */
  readonly servedPackSizes: readonly number[];
  /**
   * The learning half's bookkeeping.
   *
   * Every count here is observed by the driver, so every count here is required. The first version
   * made `distillFailed` optional on the argument that a correction producing no rule and a
   * distiller failing on one are the same shape from outside the store — which was true of the
   * driver that wrote it and false of `host.distill`, whose report says which of the two happened.
   * Omitting the record then made `V32` absent on the one dispatch where it would have fired, and
   * the empty store that `V1` reported had no explanation anywhere in the artefact.
   */
  readonly learning: {
    readonly rows: number;
    /**
     * Training tasks the driver could not read: unscored, or failed with no criteria.
     *
     * Not `rows - corrections`, which is the arithmetic this field had first and which counts every
     * task the model *passed* as a question the record lost. A pass needs no correction, so on a
     * training half where the model solves a third of the tasks a store built from every failure
     * read as 33% unanswered and failed a blocking gate. `unansweredTasks` holds the decision, and
     * it is the same one `learnableCorrections` makes, read the other way round.
     */
    readonly unanswered: number;
    readonly edited: number;
    readonly distilled: number;
    readonly distillFailed: number;
    /** Claims the distiller produced, before the store kept or merged them. */
    readonly candidates?: number;
    /** Feedback events the distiller was asked about. */
    readonly events?: number;
    /**
     * Claims the parser parsed and did not keep, by reason.
     *
     * `candidates` is counted after this filter and `distillFailed` only counts throws, so a claim the
     * schema refused is in neither — and a store built from the survivors of a filter nobody counted
     * is a store whose size has no explanation. R56's re-dispatch read `0 candidate(s)` and the
     * artefact had no field that could say whether the model or the parser was responsible.
     */
    readonly dropped?: Readonly<Record<string, number>>;
    /** Events the model interpreter threw on, answered by the rule interpreter instead. */
    readonly llmFailed?: number;
    /**
     * Why those events threw, by `MG_E_*` code, in the order they happened to be counted.
     *
     * The count alone was not enough: R58's learning half recorded `llmFailed: 11` of 15 asked and
     * the artefact had no field that could say whether the provider refused, the reply failed to
     * parse, or a timeout fired — three causes with three different fixes, all reported as one
     * number. The reasons were already collected in `faults()` and reached nothing that survives
     * the process, which is the defect the audit record 34.100 names one layer up.
     */
    readonly llmFailedReasons?: Readonly<Record<string, number>>;
    /**
     * One example per fault code, because the code is a category and the round needs the specimen.
     *
     * `MG_E_INVALID_SIGNAL` is a truncated reply, a reply in prose and a reply of the right shape the
     * schema refused, and the three have three fixes. The preview `parseCandidates` already puts in
     * the error is the only string that separates them, and it used to die with the process.
     */
    readonly llmFailedSamples?: Readonly<Record<string, string>>;
    /**
     * Whether this store was rebuilt or replayed, and from what.
     *
     * R91. The store is normally a *draw* — it is built from whichever learn tasks failed, one trial
     * each — so two arms differ by their store as well as their treatment. A pin replaces the draw with
     * a list, and this field is what lets a reader tell a replayed store from a redrawn one: R91 pinned
     * fifteen failures over 57 tasks and its store was byte-identical to R90's, which is the whole claim
     * the arm exists to make.
     */
    readonly pin?: {
      readonly source: string;
      readonly failures: number;
      readonly tasks: number;
      readonly corpus: string;
    };
    /**
     * R309: the snapshot this arm was served from, when its store was restored rather than learned.
     *
     * The learning block is where a store's provenance lives, and a restored store's provenance is a
     * file: the writing arm's `storeDigest` and this `digest` are the two halves of "one store, served
     * twice". Both fields enter the driver's record through spreads, so the compiler does not check
     * them against this type — `LEARNING_FIELDS` and the projection below are what keep them from being
     * dropped the way `pin` and `dropped` were.
     */
    readonly restored?: {
      readonly file: string;
      readonly count: number;
      readonly digest: string;
      readonly source: {
        readonly domain: string;
        readonly pin?: string;
        readonly arm?: string;
      };
    };
    /** R309: the digest of the store this arm wrote, for the arm restoring it to match. */
    readonly storeDigest?: string;
    /** R309: the item count beside that digest. */
    readonly storeCount?: number;
  };
  /**
   * The agent's **turns** on this run, and how many episodes failed.
   *
   * This key used to be called `calls`, and its own comment already said what it held: "the episodes'
   * calls belong to the agent process, which reports a turn count rather than a call count". The name
   * won, and the recorded reading divided a bill by `2,667` beside an artefact that said `1,803` — two
   * populations, one name, and a reader with no way to tell which was which. The provider's own call
   * count is in `usage.calls`, measured by the provider rather than by the agent, and the two are now
   * different keys.
   *
   * `scope` says whose tally this is: `distillation` counts this process's own model calls, which is
   * the only population the driver can see when the episodes ran somewhere else.
   */
  readonly turns: {
    readonly total: number;
    readonly failed: number;
    readonly scope?: "run" | "distillation";
  };
  /**
   * What the phase's provider said it was sent and charged for, and the composition of what was sent.
   *
   * Absent on every arm before the census. It is carried because the alternative is what the recorded reading
   * had to do: read a workflow log, by hand, to divide a bill — and then divide it by the wrong
   * population because the artefact had a field called `calls` that held turns.
   */
  readonly usage?: Tau2PhaseUsage;
  /**
   * Which scenario each half ran in, and the scope the facade recalled under.
   *
   * Three names rather than one because a cross-domain arm has three: it learns in one scenario,
   * answers in another, and asks the store for items under the scope the items were stored with. The
   * third is what makes a foreign pack possible at all — recall is scoped, and a store scoped to
   * `retail` serves nothing to an `airline` question unless the caller asks in the store's own terms.
   */
  readonly scenario: {
    readonly learn: string;
    readonly test: string;
    readonly recall: string;
  };
  /** The domain ledger: what the store holds, and the two paths by which an item loses its domain. */
  readonly domains: {
    readonly stored: number;
    readonly withoutDomain: number;
    readonly unscopedIn: number;
    readonly widenedIn: number;
  };
  /** What the store holds by status, and how much of it the recall scope can reach. */
  readonly store?: StoreCensus;
  /** What the facade was asked for, and how often it had an answer. */
  readonly recall?: RecallTally;
  /**
   * What the travel budget did, beside the recall it acted on.
   *
   * Declared here rather than left to the record's spread, and that is the whole point of the entry.
   * R152 emitted this field from a `...(primary.rotation === undefined ? {} : …)` spread, which
   * TypeScript exempts from the excess-property check, so `keyof Tau2Raw` did not grow, `PROJECTION`
   * stayed exhaustive over a type that no longer described the record, and the omission went out to a
   * dispatch. The runtime guard caught it — the pair refused the arm with
   * `FAIL l4-projection-complete: memory: serveRotation` — but a guard that fires after the run is a
   * guard that costs the run. Naming the field here moves the same refusal to `tsc`, which is where
   * the table's own comment always claimed it happened.
   *
   * Absent on every arm that declared no policy, which is every arm before R152: the identity is
   * absence, not `mode: 'off'`, so a comparison against an older artefact stays byte-identical.
   */
  readonly serveRotation?: ServeRotationReport;
  /**
   * R204: what the pack was made of at serve time.
   *
   * Declared here for the reason `serveRotation` above is: the driver emits it from a spread, which TypeScript
   * exempts from the excess-property check, so without this line `keyof Tau2Raw` would not grow, `PROJECTION`
   * would stay exhaustive over a type that no longer described the record, and the pair would refuse the arm
   * after the run with `l4-projection-complete` — at the cost of the run.
   *
   * Absent on the reference arm, which serves no pack and therefore has no body to declare.
   */
  readonly serveBody?: string;
  /**
   * R204: the store's size before and after the evaluation phase, which is the transient arm's own claim.
   *
   * The arm's mechanism is that nothing durable is written: the sentence is used and discarded. That is a claim
   * about a file, so it is settled by counting the file on both sides of the phase rather than by reading the code
   * that was supposed to leave it alone. Absent on the reference arm, which opens no store at all — that arm's
   * "wrote nothing" is not a count of zero but the absence of a file.
   */
  readonly storeGrowth?: { readonly before: number; readonly after: number; readonly grew: boolean };
  /**
   * R307: what the held treatment fixed, and how much of the phase it fixed it for.
   *
   * The arm's claim is a mechanism — one retrieval, then replays — and a score cannot show whether the
   * mechanism ran. `asked = 1, replayed = 74` is the arm working; `asked = 75` is a dispatch that set the
   * variable and reached a facade that ignored it, which would publish a `frozen` row that is really a
   * second live arm. Absent on every other arm, because absence is the identity here.
   */
  readonly held?: { readonly asked: number; readonly replayed: number; readonly renderedChars: number };
  /**
   * What the pack served and what it refused, which `recall.empty` cannot separate.
   *
   * `recall.empty` counts one state. Two states produce it: a store with nothing relevant, and a
   * relevant record the renderer dropped because it did not fit the character budget. R88 wrote
   * records under a 2,000-character ceiling into a 1,200-character pack, where capacity is 810
   * characters of statement — 41.2% of the retail corpus is above that — so the second state was
   * available on that run and nothing in the artefact could have said so.
   *
   * Absent on every artefact written before the census existed, and absent rather than zero: a run that
   * did not count its refusals did not refuse nothing.
   */
  readonly pack?: PackCensus;
  /**
   * R123's sidecar census, carried verbatim: the episode boundary, the margin ladder and the count of
   * requests a rung would withhold.
   *
   * Verbatim and untyped on purpose. A typed copy here would be a second place to forget a field — the
   * defect this block has already paid for twice — so the payload travels as the sidecar wrote it and the
   * readers that consume it (`episodeStartsOf`, `turnCensusOfBlock`) validate at the boundary.
   *
   * Absent on an arm with no sidecar, and absent on every artefact written before the projection carried
   * it: R123's phase computed all of it, printed one line and dropped the block, so its serve split and
   * R128's attribution join both had a reader and no writer.
   */
  readonly memory?: {
    readonly recall_url: string;
    readonly recalls: number;
    readonly recall_failures: number;
    readonly recall_empty: number;
    readonly silent_because: Readonly<Record<string, number>>;
    readonly rivaled?: number | null;
    readonly census?: number;
    readonly episodeStarts?: readonly number[];
    readonly recallRepeats?: number;
    readonly margin_p10?: number | null;
    readonly margin_p50?: number | null;
    readonly margin_p90?: number | null;
    readonly margin_ladder?: Readonly<Record<string, number>>;
  };
  /**
   * R125's per-turn census, carried verbatim for the same reason and with the same absence rule.
   */
  readonly turnCensus?: unknown;
  /**
   * R132's replay of the learn half against the store it wrote, when the registration bought one.
   *
   * Absent on every arm that did not, which is every arm before this field and every arm whose header does not
   * say `rehearsal: true`. Inside the block, `reading` is the field that may itself be absent — the phase ran and
   * nothing paired — so the artefact can separate "not bought" from "bought and empty", which are the two
   * readings a reader must not confuse.
   */
  readonly rehearsal?: RehearsalRecord;
  /**
   * What the delivered packs actually contained, one row per recall request.
   *
   * Absent on drivers that did not instrument the use side (every artefact
   * before R46). `armRecordFromDriver` turns these into the `use` census; a raw
   * record without them reports no census rather than a census full of zeros.
   * The driver collects statements at the facade boundary, so this is what the
   * agent was shown, not what the store happens to hold.
   */
  readonly useObservations?: readonly UseObservation[];
  /** The use policy the observations were collected under. Defaults to `as-is`. */
  readonly useArm?: UseArm;
  /** Widened (`domain === undefined`) items in the store, from its domain ledger. */
  readonly widenedItems?: number;
  /**
   * The observations the coverage curve is computed from, when they are not the
   * ones the `use` census describes.
   *
   * A paired dispatch grades the *gated* facade, so `useObservations` is the
   * population after the floor — and a histogram built from a filtered population
   * prices every floor at or below the applied one as free. R49's artefact shows
   * it: floors 0 and 0.01 both retain 1164 pairs, because 0.01 was already
   * applied when the pairs were recorded, while the as-is facade in the same run
   * served 1435 packs against 949. The curve has to come from the ungated facade,
   * or the next floor is chosen from a table that says it costs nothing.
   */
  readonly coverageObservations?: readonly UseObservation[];
  /**
   * Whether the agent acted at all, per task, over the graded facade.
   *
   * R53's fourth prediction is that a licence to disregard a rule must not become a licence to stop
   * acting, and this census is its subject. `evaluateFacade` built one for every facade and the
   * single-facade path -- which is every dispatch since R49 unless the paired facade is switched on
   * -- discarded it, so the prediction had nothing to read while R49's paired path quietly kept its
   * own copy. One caller using a field is what makes the other caller's loss invisible.
   */
  readonly inaction?: InactionCensus;
  /**
   * R53: the sentence every pack in this arm opened with.
   *
   * `declared` separates "this run is the standard arm" from "nobody set the switch", and
   * `mode` is the level. Absent on every artefact written before R53, which reads as "not
   * measured" rather than as `standard`: a readback cannot attribute a sentence the artefact
   * never recorded, and a level nobody declared is not evidence that the default ran.
   */
  /** R54: the store's own words, bounded. See `storeItemSample`. */
  readonly storeItems?: StoreItemSample;
  /**
   * R120: how many distinct claims the store contains, by the consolidator's own key.
   *
   * The store is one item per correction and `supportTasks: 1` on every one of them, so "how much of this
   * is a restatement" had no number on any artefact. It is arithmetic over the sample beside it, so it
   * costs nothing and cannot disagree with the text it was read from.
   */
  readonly redundancy?: RedundancyCensus;
  /**
   * R92: what retrieval was asked, which is the input the pack pin could not reach.
   *
   * R91 replayed a store character for character and produced a different pack — `meanChars` 1,812.1
   * against 1,825.3 — because `buildPack` ranks on BM25 over the query and the query is the user
   * simulator's sampled first turn. An arm that does not carry this field leaves its pack difference
   * unattributable: two arms can differ in the store, in the pack options, or in the questions they were
   * asked, and the artefact cannot say which. Absent on every artefact before R92, which reads as "the
   * queries were not recorded" rather than as "the queries were identical".
   */
  readonly queries?: QueryCensus;
  /**
   * R92: which τ² release this arm ran, as a tag and a commit.
   *
   * A `pass^4` is comparable only to one produced on the same release. `split_tasks.json` — the 74/40
   * partition the published held-out figures use — does not exist before v1.0.0, and v1.0.0 rewrote
   * every retail task body, so an artefact that carries a number and not this cannot say which
   * benchmark the number is about. Absent on every arm before R92, which reads as "the release was not
   * recorded" rather than as "the release was v0.2.0".
   */
  readonly benchmark?: {
    readonly version: string;
    readonly commit: string;
    /**
     * The model that graded `nl_assertions`, when the release did not use its own default.
     *
     * τ² grades a prose assertion with `DEFAULT_LLM_NL_ASSERTIONS` (`gpt-4.1-2025-04-14` at v1.0.1),
     * and this lane holds no OpenAI key: every task whose `reward_basis` includes `NL_ASSERTION`
     * raised, was retried three times, and was returned as `INFRASTRUCTURE_ERROR`. R92 lost eleven
     * of forty tasks that way — all eleven carried an assertion, none of the twenty-nine scored ones
     * did. `run_split.py` redirects the judge, and a redirected judge is a different instrument, so
     * the name travels with the number rather than with the dispatch log.
     */
    readonly judge?: string;
  };
  /**
   * R92: what the evaluation phase's conversations cost, and what one of them cost.
   *
   * The competitor publishes this beside its score (retail 0.084 → 0.139 USD per conversation with the
   * full guideline set) and this lane has always printed a usage line instead — a token census a reader
   * has to price themselves. `usd` is the evaluation phase's own bill, priced by the Python half in the
   * band it ran in; the learning phase is a separate process and is deliberately not folded in, because
   * a number that mixed the two would not be comparable to a published one.
   *
   * `perConversation` is the quotient, not an estimate: the driver refuses a plan with no held-out task
   * before it pays for one, so the divisor counts conversations that were actually bought.
   */
  readonly cost?: {
    readonly usd: number;
    readonly band: string;
    readonly conversations: number;
    readonly perConversation: number;
  };
  /**
   * R56: the form the distiller was asked for, and the inventory its ban refused names from.
   *
   * Absent on artefacts written before this field, which reads as "the form was not recorded" rather
   * than as `lesson`: a readback that assumed the old default would attribute a difference between
   * two runs to a treatment one of them never declared. R56 says so itself — *if the artefact cannot
   * say which form ran, the run is `NO_MEASUREMENT`* — and the inventory is recorded beside it
   * because a ban whose subject is unknown cannot be distinguished from a ban that had nothing to do.
   */
  readonly distillForm?: DistillFormRecord;
  /** R58: the unit, the traces, and the consolidation census. See `DistillUnitRecord`. */
  readonly distillUnit?: DistillUnitRecord;
  /**
   * R85: what the raw unit's store holds, and whether the ceiling clipped any of it.
   *
   * Present only on this unit, because the record it describes exists only there — absence is "this
   * arm has no records", which a reader must not confuse with "the count was zero".
   */
  readonly rawlog?: RawLogCensus;
  /**
   * R85: what the write kept of each correction's own entities, and therefore the half of the memory
   * tax this lane had no instrument for. Model-free; see `tau2-faithfulness.ts`.
   */
  readonly faithfulness?: FaithfulnessCensus;
  /**
   * R60: the ceiling one trace ran under, and whether the dispatch chose it.
   *
   * Two runs at two ceilings are two experiments, and a store cannot say which one built it: the
   * ceiling decides the yield and the yield is the thing R60 measures, so a readback that cannot
   * recover it would compare a store of 31 claims against a store of 60 without knowing why.
   */
  readonly traceClaims?: {
    readonly ceiling: number;
    readonly declared: boolean;
  };
  /**
   * R62: which trajectories taught, and the store split by that.
   *
   * Recorded as a plain variant string plus a census rather than folded into `distillUnit`, because
   * the two switches are independent: a run can hold the same unit and distil from a different
   * population, and a reader that inferred the population from the unit would compare two stores that
   * differ in the only way this round moves.
   */
  readonly distillScope?: "edited" | "all";
  /**
   * R111: what the distiller's model put in its replies.
   *
   * `drops` counts claims the parser threw away and `candidates` counts what it kept, so a reply
   * with nothing in it is invisible to both: fifteen empty arrays and an interpreter that was never
   * called produce the same five numbers. R104's stop is exactly that ambiguity, and the reply text
   * — the one artefact that would have settled it — was discarded before anything could record it.
   * `firstEmpty` is the verbatim reply, so "the model wrote `[]`" is a fact and not an inference.
   */
  readonly distillReplies?: {
    readonly calls: number;
    readonly answered?: number;
    readonly empty: number;
    /**
     * R114: replies with no visible character at all.
     *
     * Absent on every artefact written before this field, and its absence is the reason the arms
     * before it could print `0 empty` beside 63 fallbacks: a whitespace-only reply is not `[]`, so
     * the two-state census counted it as healthy.
     */
    readonly blank?: number;
    readonly unparsed?: number;
    readonly chars: number;
    readonly firstEmpty?: string;
    readonly firstBlank?: string;
    readonly firstUnparsed?: string;
    /** The model client's own call count, which must agree with `calls` on a working run. */
    readonly clientCalls?: number;
  };
  /**
   * R114: which writer produced the store this arm evaluated.
   *
   * The distiller is a resilient pair — a model-backed interpreter and a rule interpreter that
   * answers any faulting event — so `store.stored` cannot say whose claims those are. R104's store
   * was 63/73 the fallback's, and the arm's score was read for three iterations as a measurement of
   * memory. Absent on every artefact before this field; `state: 'none'` is the `raw` unit, which asks
   * no writer at all.
   */
  /**
   * R114: the resilient pair's own counts: events the model threw on, events the fallback answered,
   * and the claims each side produced.
   *
   * Absent on every artefact before this field, which is why R104's sixty-three fallbacks were
   * readable only from a log line. `events` and `answered` disagree whenever the run was stopped by
   * a fatal error or the fallback threw too.
   */
  /**
   * R114: the distillation client's own census, which no artefact carried before.
   *
   * `reasoningTokens` is the point: the lane's driver left the thinking regime to the provider's
   * default and asserted in a comment that the distiller "never thinks". A document that does not
   * record the tokens cannot tell a model that answered nothing from a model that spent 1,200 tokens
   * thinking and had no budget left to answer.
   */
  readonly distillClient?: {
    readonly calls: number;
    readonly prompts: number;
    readonly failures: number;
    readonly retries: number;
    readonly tokens: number;
    readonly promptTokens: number;
    readonly cachedTokens: number;
    readonly completionTokens: number;
    readonly reasoningTokens: number;
    readonly timeouts: number;
  };
  readonly distillFaults?: {
    readonly events: number;
    readonly answered: number;
    readonly primaryClaims: number;
    readonly fallbackClaims: number;
    readonly reasons: readonly string[];
    readonly samples: Readonly<Record<string, string>>;
  };
  readonly distillWriter?: {
    readonly state: "model" | "fallback" | "mixed" | "none";
    readonly asked: number;
    readonly faults: number;
    /** R114: claims each side produced. Authorship is decided here, not by the fault count. */
    readonly primaryClaims?: number;
    readonly fallbackClaims?: number;
    /** Events the model answered at all, as a share of `asked`. */
    readonly modelCoverage?: number;
    readonly sentence: string;
  };
  /**
   * R111: which model wrote the memory, named in the artefact because it is not the arm's own.
   *
   * `TAU_DISTILL_MODEL` is empty unless a dispatch sets it, and the driver then inherits `TAU_MODEL` —
   * the model that *acts*. The two roles are different components (ACE's Reflector against its
   * Generator) and the same weight is not obviously right for both, but until this field existed a
   * reader could not tell which model wrote a store without opening the captured rows. Recorded on
   * every arm, so "the reflector changed" is a visible event rather than an inference.
   */
  readonly distillModel?: string;
  /**
   * R111: one fixture correction asked before the learn half was bought.
   *
   * Absent on every arm before this field and on every arm that did not run a pre-flight, which is
   * the distinction that matters: a passing pre-flight is a claim that the instrument was working
   * when the arm ran, and a reader must not read its absence as one.
   */
  readonly distillPreflight?: {
    readonly state: "answered" | "empty" | "error";
    readonly reason: string;
    readonly candidates?: number;
    readonly chars?: number;
    readonly preview?: string;
    readonly code?: string;
    readonly sample?: string;
  };
  readonly provenance?: ProvenanceCensus;
  /**
   * R60: how many claims each correction yielded. See `YieldCensus`.
   *
   * Beside `funnel` rather than inside `distillUnit`, because it is a property of the distiller and
   * not of the unit: the correction arm yields one claim per correction by construction, and a record
   * that could only express the trace arm's yield would make the two arms' stores incomparable on the
   * axis that decides whether either can recur.
   */
  readonly yieldCensus?: YieldCensus;
  /**
   * R99: what merging by action shape would produce, priced before it was bought.
   *
   * The store's recurrence axis cannot be populated today (§34.122): one correction, one statement, one
   * item, support 1. ALTK's `sup3` keeps what three tasks agreed on and this lane has no arm that can
   * produce such an item. This census answers the question a merge arm would be registered to answer —
   * how many routines the learn half actually contains, and how many tasks taught each — from a learn
   * half the lane has already paid for. Absent on every arm that did not compute it.
   */
  readonly merge?: MergeCensus;
  /**
   * R57: the controlled distractor this arm planted, and the level it landed at.
   *
   * Absent on every artefact before this field and on every control arm — absence is "nothing was
   * planted", which is a different reading from a census of zero plants, and only the presence of
   * `declared` inside it tells an arm from a dispatch that never heard of the switch.
   */
  readonly plant?: PlantCensus;
  /**
   * R61: every consolidation floor in the grid, and the point the pass actually ran at.
   *
   * Absent on a lane that does not consolidate. Present, it answers the question R60 could not: the
   * ceiling was binding and corroboration still did not move, so the population or the floor is the
   * constraint — and this says which, because a floor that produces three-task groups at 0.55 and
   * none at 0.60 is a floor chosen too high, while a grid that never produces one at any floor is a
   * population that does not corroborate.
   */
  readonly consolidationSweep?: ConsolidationSweep;
  /**
   * R141: the floor the recall path served at, and how much of the store it removed.
   *
   * Absent is a store served with no floor, which is every artefact before this field. Present, it is the
   * only place a readback can learn that an arm served 44 items out of 70 because 26 had one task behind
   * them — a transfer that fell with this field present and a transfer that fell without it are the floor
   * working and the floor missing, and nothing in the pack census tells them apart.
   */
  readonly supportFloor?: SupportFloorResult;
  readonly injectionNote?: InjectionNoteRecord;
  /**
   * How far the pipeline from a correction to a servable rule got.
   *
   * Counted by the driver at the boundaries it can see: the learning half's corrections, the
   * interpreter's candidates, the store's admissions, and the census's servable items. Absent on
   * every artefact before R55, which leaves `V0` absent rather than passing.
   */
  readonly funnel?: FunnelInput;
  /**
   * Whether the store was empty because the arm declared it before it ran.
   *
   * R101's arm, and the reason it is a field rather than an inference: `funnel.stored === 0` is true
   * of a broken memory arm and of a scaffold arm, and the two need opposite readings. Present and
   * `true`, the two gates that an empty store inverts *require* emptiness; absent, they read a zero
   * as the pipeline defect they were written for. Absence is every arm before this field, which is
   * why the default is not `false` written out: a boolean written into every artefact would claim a
   * measurement where the lane only ever had a default.
   */
  readonly declaredEmptyStore?: boolean;
  /** The write path's own census, when the driver ran with admission switched on. */
  readonly writeAdmission?: {
    readonly mode: "off" | "neighbours";
    readonly rephrased: number;
    readonly suppressed: number;
  };
};

/**
 * One store, counted by the question `V1` cannot answer alone.
 *
 * `active` and `servable` are different questions and the difference is the whole point: an item is
 * *active* if the policy has cleared it for injection, and *servable* if it additionally matches the
 * scope `/v1/recall` asks in. A store of fourteen active items of which none is servable is a
 * retrieval-key defect; a store of fourteen items of which none is active is a confidence defect; a
 * store of fourteen servable items that served nothing is a defect in the facade. `0.00
 * rules/question` is the same number for all three.
 */
export type StoreCensus = {
  readonly stored: number;
  readonly active: number;
  readonly servable: number;
  readonly statuses: {
    readonly active: number;
    readonly candidate: number;
    readonly quarantined: number;
    readonly retired: number;
    readonly other: number;
  };
  /**
   * Servable items that state a condition, and those that do not.
   *
   * R51. `when` is the half of a rule that says where it applies, and until this
   * census existed nothing counted whether the write path had produced it. On the
   * R49 store every rule was a statement with no condition: ten items, ten
   * servable, and none of them recallable by a question because the only text they
   * carried named tool calls. A pack that arrives often and says nothing about when
   * it applies is the other half of the same defect, and it needs its own number.
   */
  readonly conditioned: number;
  readonly unconditioned: number;
  /** How many items carry each admission reason, keyed by the reason the store wrote. */
  readonly reasons: Readonly<Record<string, number>>;
  /** The three numbers behind the reason, so a dispatch can verify a repair instead of repeating it. */
  readonly admission: AdmissionCensus;
};

/** What the recall endpoint saw: how many requests, and how many of them carried at least one item. */
export type RecallTally = {
  readonly requests: number;
  readonly served: number;
  readonly empty: number;
};

/** The fields `storeCensus` reads, so a caller can pass items from any store implementation. */
type CensusItem = {
  readonly status: string;
  readonly scope: { readonly domain?: string };
  /** The condition the item states, when it states one. Absent on stores written before R51. */
  readonly when?: string;
  /** Why the admission gate left the item where it is. `undefined` on items that record none. */
  readonly statusReason?: string;
  /** Optional on stores written before R45; `admission.measured` says how many reported them. */
  readonly trust?: number;
  readonly support?: number;
  readonly confidence?: number;
};

/**
 * Count a store so that an empty pack has a cause.
 *
 * The scope question is asked the way `MemoryStore.search` asks it — `active`, and the domain the
 * caller recalls under — rather than by inspecting how the item was written. A census that used its
 * own definition of "reachable" would be able to agree with a broken retrieval path and disagree with
 * a working one, which is the failure mode the census exists to rule out.
 */
export function storeCensus(
  items: readonly CensusItem[],
  recallDomain: string,
): StoreCensus {
  const statuses = {
    active: 0,
    candidate: 0,
    quarantined: 0,
    retired: 0,
    other: 0,
  };
  for (const item of items) {
    const key = item.status;
    if (
      key === "active" ||
      key === "candidate" ||
      key === "quarantined" ||
      key === "retired"
    ) {
      statuses[key] += 1;
    } else {
      statuses.other += 1;
    }
  }
  const servable = items.filter(
    (item) => item.status === "active" && item.scope.domain === recallDomain,
  ).length;
  // The reason travels with the status because one status covers several decisions: `candidate` is what
  // an item that missed `minSupport`, an item whose confidence fell short, and a prose claim awaiting a
  // second task all read as, and the three have nothing in common but the word.
  const reasons: Record<string, number> = {};
  for (const item of items) {
    if (item.statusReason !== undefined && item.statusReason !== "") {
      reasons[item.statusReason] = (reasons[item.statusReason] ?? 0) + 1;
    }
  }
  // Only items that reported all three numbers are measured. A legacy store with
  // none of them yields an all-zero admission block, which says "not recorded"
  // rather than inventing a mean over a population that does not exist.
  const measured = items.filter(
    (item) =>
      item.trust !== undefined &&
      item.support !== undefined &&
      item.confidence !== undefined,
  );
  const trust = spread(measured.map((item) => item.trust as number));
  const support = spread(measured.map((item) => item.support as number));
  const confidence = spread(measured.map((item) => item.confidence as number));
  const admission: AdmissionCensus =
    measured.length === 0
      ? emptyAdmission()
      : {
          measured: measured.length,
          trustMin: trust.min,
          trustMax: trust.max,
          trustMean: trust.mean,
          supportMin: support.min,
          supportMax: support.max,
          supportMean: support.mean,
          confidenceMin: confidence.min,
          confidenceMax: confidence.max,
          confidenceMean: confidence.mean,
          supportOnly: measured.filter(
            (item) =>
              (item.support as number) >= defaultPolicy.minSupport &&
              (item.confidence as number) < defaultPolicy.activationThreshold,
          ).length,
        };
  // Counted over the servable population rather than the whole store: an item the
  // recall scope cannot reach is unconditioned for a different reason, and adding
  // the two populations together would let one defect hide behind the other.
  const servableItems = items.filter(
    (item) => item.status === "active" && item.scope.domain === recallDomain,
  );
  const conditioned = servableItems.filter(
    (item) => item.when !== undefined && item.when.trim().length > 0,
  ).length;
  return {
    stored: items.length,
    active: statuses.active,
    servable,
    statuses,
    reasons,
    admission,
    conditioned,
    unconditioned: servable - conditioned,
  };
}

/**
 * Every field of the driver's record, and what the arm record does with it.
 *
 * R56 lost `storeItems`, `distillForm` and `injectionNote` here: the driver wrote all three, the
 * artefact carried none, and nothing failed. The mapping below is a hand-written field list, so a
 * field added to `Tau2Raw` is carried only if somebody remembers to carry it — and a forgotten field
 * is invisible, because the artefact still looks complete.
 *
 * This table is the decision, written down once, typed with `-?` so that `keyof Tau2Raw` is
 * exhaustive: **a field added to the driver's record fails to compile until it is given a
 * decision.** Two values, because there are two ways to carry a field.
 *
 *  - `carried` — the arm record has a key of the same name, and the test asserts it is present
 *    whenever the raw record defines it.
 *  - `reduced` — the field is folded into a different key (`train`/`test` into `split`, `domains`
 *    into `domainOrigin`, `useObservations` into `use` and `coverage`). A `reduced` field must NOT
 *    appear verbatim, which is what stops a decision from being flipped without the mapping moving.
 *
 * It costs nothing at run time and it is not read by the function; `tsc` is the reader. That is
 * deliberate. A check that has to be invoked can be skipped in the one dispatch that matters.
 */
export const PROJECTION: {
  readonly [K in keyof Tau2Raw]-?: "carried" | "reduced";
} = {
  train: "reduced",
  test: "reduced",
  trials: "carried",
  sampling: "carried",
  memoryLayer: "carried",
  scenarioTasks: "carried",
  unscored: "carried",
  // Carried verbatim: the count says a quarter of the sample left, and only these rows say why.
  failures: "carried",
  servedPackSizes: "reduced",
  learning: "carried",
  turns: "carried",
  // Carried because the provider's own call count, its hit rate and the composition of what it was
  // sent are the only fields that can attribute a bill. Absent on every run before the census.
  usage: "carried",
  scenario: "carried",
  domains: "reduced",
  store: "carried",
  // Carried verbatim: the first reading in this lane of what the pack *refused*, and the field a
  // registration is graded on when a ceiling and a budget disagree.
  pack: "carried",
  // Carried verbatim: three readings depend on this block and all three were unreadable while it was
  // dropped — the rung's population, the serve split's episode boundary and R128's item attribution.
  memory: "carried",
  turnCensus: "carried",
  // Carried verbatim: R132's replay is the only reading in this lane whose denominator is the store's own
  // cases, and a block the record dropped would leave a phase that cost an hour with nowhere to land.
  rehearsal: "carried",
  recall: "carried",
  // Carried verbatim: the policy is the fold's identity and the reading is the only record of what the bound
  // did. Reduced or dropped, a rotation arm would be indistinguishable from the arm it is compared against.
  serveRotation: "carried",
  // Carried verbatim: the body is the fold's treatment. Reduced or dropped, a sentence arm would be
  // indistinguishable from the block arm it is measured against — and its whole claim is that difference.
  serveBody: "carried",
  // Carried verbatim: it is the only measurement of the transient arm's central claim, and a pair that dropped it
  // would publish the by-product (a delta) and neither of the readings the registration ordered first.
  storeGrowth: "carried",
  useObservations: "reduced",
  coverageObservations: "reduced",
  inaction: "carried",
  useArm: "reduced",
  widenedItems: "reduced",
  storeItems: "carried",
  // Carried verbatim: a store's size does not say how many claims it holds, and an arm that reported only
  // the size could not tell a store of 80 facts from a store of 49 facts written 80 times.
  redundancy: "carried",
  // Carried verbatim: without it a pack difference between two arms has three candidate causes and the
  // artefact names none of them. See the field's own comment.
  queries: "carried",
  // Carried for the same reason as the query census: it is an input to what the number means.
  benchmark: "carried",
  // Carried for the same reason: it is what the score was bought for.
  cost: "carried",
  distillForm: "carried",
  distillUnit: "carried",
  rawlog: "carried",
  faithfulness: "carried",
  distillScope: "carried",
  distillReplies: "carried",
  distillWriter: "carried",
  distillFaults: "carried",
  distillClient: "carried",
  distillPreflight: "carried",
  distillModel: "carried",
  provenance: "carried",
  traceClaims: "carried",
  yieldCensus: "carried",
  merge: "carried",
  consolidationSweep: "carried",
  supportFloor: "carried",
  plant: "carried",
  injectionNote: "carried",
  funnel: "carried",
  declaredEmptyStore: "carried",
  writeAdmission: "carried",
  // Carried verbatim, for the reason the field states: it is the only record of whether the treatment ran.
  held: "carried",
};

/**
 * Every field of the learning block, and whether the artefact carries it.
 *
 * The table above is exhaustive over the *top* level of the driver's record and the block it named
 * `learning` was still hand-written field by field inside the projection — so two fields were dropped
 * in silence: `dropped` (written since R56, never carried, which is why a refused claim had no
 * explanation anywhere in a file) and `pin` (R91's, whose absence made the first replayed store read
 * as a drawn one). `keyof Tau2Raw['learning']` with `-?` is the same device as `PROJECTION`: a field
 * added to the block fails to compile until it is given a decision here, and the projection's own test
 * asserts that every key marked `carried` reaches the artefact.
 */
export const LEARNING_FIELDS: {
  readonly [K in keyof Tau2Raw["learning"]]-?: "carried";
} = {
  rows: "carried",
  unanswered: "carried",
  edited: "carried",
  distilled: "carried",
  distillFailed: "carried",
  candidates: "carried",
  events: "carried",
  dropped: "carried",
  llmFailed: "carried",
  llmFailedReasons: "carried",
  llmFailedSamples: "carried",
  pin: "carried",
  restored: "carried",
  storeDigest: "carried",
  storeCount: "carried",
};

/**
 * The model a dispatch used to grade `nl_assertions`, read from the two variables the runner reads.
 *
 * τ²'s default judge is `gpt-4.1-2025-04-14` (a module constant in `tau2.config` at v1.0.1) and this
 * lane holds no key for it, so `run_split.py` redirects the judge to `TAU_JUDGE_MODEL`, falling back
 * to the arm's own model. A redirected judge is a different instrument on exactly the tasks whose
 * `reward_basis` names `NL_ASSERTION` — R92 lost all eleven of its asserted tasks to the
 * unreachable default — so the substitution is recorded beside the release rather than in a
 * dispatch log.
 *
 * The order is the runner's order, and it is the only source of this value: a second derivation
 * would make the artefact a claim about the run rather than a record of it.
 */
export function judgeOf(
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const explicit = (env["TAU_JUDGE_MODEL"] ?? "").trim();
  if (explicit !== "") return explicit;
  const model = (env["TAU_MODEL"] ?? "").trim();
  return model === "" ? undefined : model;
}

export function armRecordFromDriver(
  raw: Tau2Raw,
  arm = "memory",
): Tau2ArmRecord {
  // A field the driver emits and this table has never heard of is dropped without a trace, because the
  // exhaustiveness of `Tau2Raw` only covers plain properties: every conditional field enters the driver's
  // record through a spread, and TypeScript exempts spread members from the excess-property check. R123 lost
  // `memory` and `turnCensus` exactly that way — the phase computed both, printed two lines and the artefact
  // carried neither. So the record now names the keys nobody decided about, and the pair refuses an arm
  // that has one.
  const unprojected = Object.keys(raw)
    .filter((key) => !(key in PROJECTION))
    .sort();
  const served = raw.servedPackSizes;
  const meanPackIds =
    served.length === 0
      ? 0
      : served.reduce((sum, size) => sum + size, 0) / served.length;
  const distinct = new Set(raw.test);
  // One observation list for every use-side reading: the census, the retention
  // curve and the two medians. They are three reductions of one population, and
  // building one of them from a different facade than the others would make the
  // artefact disagree with itself rather than report two views of one delivery.
  //
  // A function rather than a local, so the list arrives non-optional and no
  // defensive `?? []` has to stand in for a branch that cannot be taken.
  const useSide = (observations: readonly UseObservation[]) => ({
    use: useCensus(observations, raw.useArm ?? "as-is", raw.widenedItems ?? 0),
    // R93: which record, not only how many. The facade has carried `pack.ids` since R45 and the
    // driver kept them in a process-local array, so a store of fifteen records served over 162
    // requests was described by a mean and never by a distribution.
    served: servedCensus(observations),
    // The seven-field census commits one scalar about coverage. U3's floor must be
    // computed from a committed histogram BEFORE its own dispatch (the audit record 34.22), so
    // reduce the SAME facade observations to the retention curve here, while they
    // still exist in this process. The medians ride inside that block for the same
    // reason.
    coverage: coverageHistogram(raw.coverageObservations ?? observations),
  });

  return {
    arm,
    tasks: distinct.size,
    ...(unprojected.length === 0 ? {} : { unprojected }),
    trials: raw.trials,
    ...(raw.sampling === undefined ? {} : { sampling: raw.sampling }),
    ...(raw.memoryLayer === undefined ? {} : { memoryLayer: raw.memoryLayer }),
    unscored: raw.unscored,
    // Absent rather than empty when the driver collected none: an empty list is a run that looked and
    // found nothing, and a driver that never asked must not be able to say that.
    ...(raw.failures === undefined ? {} : { failures: raw.failures }),
    meanPackIds,
    ...(raw.turns.total === 0
      ? {}
      : {
          turns: {
            total: raw.turns.total,
            failures: raw.turns.failed,
            ...(raw.turns.scope === undefined
              ? {}
              : { scope: raw.turns.scope }),
          },
        }),
    // The provider's own account of the phase, carried rather than summarised. A reader who has the
    // artefacts of a pair can subtract the two bills; a reader who has one artefact and one log line
    // can subtract nothing, which is how §179 came to divide by a turn count.
    ...(raw.usage === undefined ? {} : { usage: raw.usage }),
    // Always present: see the field's own comment. A run that distilled nothing is the reading this
    // record exists to carry, and `undefined` would turn it into a run that did not report.
    learning: {
      rows: raw.learning.rows,
      unanswered: raw.learning.unanswered,
      edited: raw.learning.edited,
      distilled: raw.learning.distilled,
      distillFailed: raw.learning.distillFailed,
      ...(raw.learning.candidates === undefined
        ? {}
        : { candidates: raw.learning.candidates }),
      ...(raw.learning.events === undefined
        ? {}
        : { events: raw.learning.events }),
      ...(raw.learning.llmFailed === undefined
        ? {}
        : { llmFailed: raw.learning.llmFailed }),
      ...(raw.learning.llmFailedReasons === undefined
        ? {}
        : { llmFailedReasons: raw.learning.llmFailedReasons }),
      ...(raw.learning.llmFailedSamples === undefined
        ? {}
        : { llmFailedSamples: raw.learning.llmFailedSamples }),
      // Two fields this block was silently dropping. `dropped` has been written by the driver since
      // R56 and never reached an artefact -- the reason a claim was refused was in the run's record and
      // in no file that survives it. `pin` is R91's, and its absence is how the first pinned arm read as
      // an unpinned one: the run printed `learn half pinned: 15 of 57` and the artefact had no field to
      // say so. Both are carried, and `LEARNING_FIELDS` makes the next one a compile error.
      ...(raw.learning.dropped === undefined ? {} : { dropped: raw.learning.dropped }),
      ...(raw.learning.pin === undefined ? {} : { pin: raw.learning.pin }),
      ...(raw.learning.restored === undefined ? {} : { restored: raw.learning.restored }),
      ...(raw.learning.storeDigest === undefined ? {} : { storeDigest: raw.learning.storeDigest }),
      ...(raw.learning.storeCount === undefined ? {} : { storeCount: raw.learning.storeCount }),
    },
    domainOrigin: {
      storedWithDomain: Math.max(
        0,
        raw.domains.stored - raw.domains.withoutDomain,
      ),
      storedWithoutDomain: raw.domains.withoutDomain,
      unscopedIn: raw.domains.unscopedIn,
      widenedIn: raw.domains.widenedIn,
    },
    // Repeats kept: see decision 4.
    split: { train: raw.train, test: raw.test },
    scenario: raw.scenario,
    // Absent when the driver did not list the scenario it was capped against; the pair then reports
    // no ceiling rather than a ceiling built on a guess.
    ...(raw.scenarioTasks === undefined
      ? {}
      : { scenarioTasks: raw.scenarioTasks }),
    // See decision 5: the rate is one field and the population is the other, and a record that
    // carried only the first turned R42's empty pack into a number with no cause.
    ...(raw.writeAdmission === undefined
      ? {}
      : { writeAdmission: raw.writeAdmission }),
    ...(raw.store === undefined ? {} : { store: raw.store }),
    // R56 lost three fields here: the driver wrote the store's text, the form and the note, and this
    // projection dropped all three, so two of the four predictions could not be graded and the third
    // could not be explained. A projection that silently drops a field is worse than one that
    // refuses, because the artefact still looks complete.
    ...(raw.storeItems === undefined ? {} : { storeItems: raw.storeItems }),
    // R120: the census read off that sample. Beside it rather than inside it, because it is a statement
    // about the store rather than a projection of it — and a sample that carried its own interpretation
    // would make a store's text and a reading of it one field.
    ...(raw.redundancy === undefined ? {} : { redundancy: raw.redundancy }),
    // R92: the questions retrieval was asked. Beside the store's text and for the same reason — a pack
    // is a function of both, and R91's artefact carried one of them and reported the other's movement
    // as a mystery.
    ...(raw.queries === undefined ? {} : { queries: raw.queries }),
    ...(raw.benchmark === undefined ? {} : { benchmark: raw.benchmark }),
    ...(raw.cost === undefined ? {} : { cost: raw.cost }),
    ...(raw.distillForm === undefined ? {} : { distillForm: raw.distillForm }),
    ...(raw.distillUnit === undefined ? {} : { distillUnit: raw.distillUnit }),
    ...(raw.rawlog === undefined ? {} : { rawlog: raw.rawlog }),
    ...(raw.faithfulness === undefined ? {} : { faithfulness: raw.faithfulness }),
    ...(raw.distillScope === undefined ? {} : { distillScope: raw.distillScope }),
    ...(raw.distillReplies === undefined ? {} : { distillReplies: raw.distillReplies }),
    ...(raw.distillWriter === undefined ? {} : { distillWriter: raw.distillWriter }),
    ...(raw.distillFaults === undefined ? {} : { distillFaults: raw.distillFaults }),
    ...(raw.distillClient === undefined ? {} : { distillClient: raw.distillClient }),
    ...(raw.distillModel === undefined ? {} : { distillModel: raw.distillModel }),
    ...(raw.distillPreflight === undefined ? {} : { distillPreflight: raw.distillPreflight }),
    ...(raw.provenance === undefined ? {} : { provenance: raw.provenance }),
    ...(raw.traceClaims === undefined ? {} : { traceClaims: raw.traceClaims }),
    ...(raw.yieldCensus === undefined ? {} : { yieldCensus: raw.yieldCensus }),
    ...(raw.merge === undefined ? {} : { merge: raw.merge }),
    ...(raw.consolidationSweep === undefined
      ? {}
      : { consolidationSweep: raw.consolidationSweep }),
    ...(raw.supportFloor === undefined ? {} : { supportFloor: raw.supportFloor }),
    ...(raw.plant === undefined ? {} : { plant: raw.plant }),
    ...(raw.injectionNote === undefined
      ? {}
      : { injectionNote: raw.injectionNote }),
    ...(raw.funnel === undefined ? {} : { funnel: raw.funnel }),
    ...(raw.declaredEmptyStore === undefined
      ? {}
      : { declaredEmptyStore: raw.declaredEmptyStore }),
    // R307. Absent on every arm that holds nothing — including every artefact written before this round —
    // so a reader can tell "this arm kept one answer" from "nobody counted".
    ...(raw.held === undefined ? {} : { held: raw.held }),
    ...(raw.recall === undefined ? {} : { recall: raw.recall }),
    // R152: carried beside the recall for the same reason. Absent rather than `{ mode: 'off' }` on an arm that
    // declared nothing, so every artefact written before the switch keeps the shape it had.
    ...(raw.serveRotation === undefined ? {} : { serveRotation: raw.serveRotation }),
    // R204: the body and the two store counts, carried beside the recall they act on. Absent rather than
    // `rendered` on an arm that declared nothing, so every artefact written before the field keeps its shape.
    ...(raw.serveBody === undefined ? {} : { serveBody: raw.serveBody }),
    ...(raw.storeGrowth === undefined ? {} : { storeGrowth: raw.storeGrowth }),
    ...(raw.pack === undefined ? {} : { pack: raw.pack }),
    ...(raw.memory === undefined ? {} : { memory: raw.memory }),
    ...(raw.turnCensus === undefined ? {} : { turnCensus: raw.turnCensus }),
    ...(raw.rehearsal === undefined ? {} : { rehearsal: raw.rehearsal }),
    ...(raw.inaction === undefined ? {} : { inaction: raw.inaction }),
    // The use census rides beside V1's rate. It is computed here, from the raw
    // observations the driver collected at the facade, so the driver carries
    // only what it saw and the arithmetic stays in one tested function. A raw
    // record with no observations reports no census at all — an older run is
    // "not measured", never a run that served a perfectly relevant empty pack.
    ...(raw.useObservations === undefined ? {} : useSide(raw.useObservations)),
  };
}
