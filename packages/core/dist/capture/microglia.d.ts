import type { WriteAdmissionOptions, ErasureReport, ErasureSelector, FeedbackEvent, FeedbackSignal, KnowledgePack, Policy, RandomSource, RecallQuery, RunRecord } from '../kernel/index.js';
import type { MemoryPort, MemoryStats } from '../memory/index.js';
import type { DistillCandidate } from '../kernel/index.js';
import { type DistillReport } from '../distill/index.js';
import { buildDataset } from './export.js';
import { type CurationOptions, type CurationReport } from './curate.js';
import type { Diagnosis, ExportFormat, FeedbackInput, FeedbackOptions, MicrogliaOptions, RunStart, TaskOpen } from './options.js';
import { RunHandle, type RunHost } from './run.js';
import { TaskHandle } from './task.js';
export declare class Microglia implements RunHost {
    readonly app: string;
    readonly namespace: string;
    readonly policy: Policy;
    readonly store: MemoryPort;
    private readonly clock;
    private readonly random;
    private readonly interpreter;
    private readonly budget;
    private readonly tag;
    private readonly note;
    /** See `RenderOptions.budgetBasis`; `undefined` is the historical accounting. */
    private readonly budgetBasis;
    /** See `MicrogliaOptions.shapeOf`; `undefined` means this host cannot name a shape at all. */
    private readonly shapeOf;
    /**
     * See `MicrogliaOptions.speakMargin`. `undefined` is the historical behaviour — speak on every pack
     * the store could answer — and is kept distinct from 0 so no host changes on an upgrade.
     */
    private readonly speakMargin;
    /**
     * See `MicrogliaOptions.speakCensus`. Recorded independently of `speakMargin`, because the arm that
     * measures the margin distribution must be able to do so while gating nothing.
     */
    private readonly speakCensus;
    /**
     * See `MicrogliaOptions.ccGate`; `undefined` means this host injects no compositional gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly ccGate;
    /**
     * See `MicrogliaOptions.adGate`; `undefined` means this host injects no adoption gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly adGate;
    /**
     * See `MicrogliaOptions.sbGate`; `undefined` means this host injects no scope gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly sbGate;
    /**
     * See `MicrogliaOptions.raGate`; `undefined` means this host injects no admissibility gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly raGate;
    /**
     * See `MicrogliaOptions.ggGate`; `undefined` means this host injects no governance gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly ggGate;
    /**
     * See `MicrogliaOptions.cuGate`; `undefined` means this host injects no counterfactual utility gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly cuGate;
    private readonly bsGate;
    /**
     * See `MicrogliaOptions.evGate`; `undefined` means this host injects no evidence-provenance gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly evGate;
    /**
     * See `MicrogliaOptions.apGate`; `undefined` means this host injects no applicability gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly apGate;
    /**
     * See `MicrogliaOptions.ocGate`; `undefined` means this host injects no obsolete-competition gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly ocGate;
    /**
     * See `MicrogliaOptions.fmrGate`; `undefined` means this host injects no false-memory-resistance gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly fmrGate;
    /**
     * See `MicrogliaOptions.tvGate`; `undefined` means this host injects no temporal-validity gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly tvGate;
    /**
     * See `MicrogliaOptions.riGate`; `undefined` means this host injects no revision-integrity gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly riGate;
    /**
     * See `MicrogliaOptions.cfGate`; `undefined` means this host injects no consolidation-fidelity gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly cfGate;
    /**
     * See `MicrogliaOptions.dtGate`; `undefined` means this host injects no dependency-tether gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly dtGate;
    /**
     * See `MicrogliaOptions.sgGate`; `undefined` means this host injects no schema-drift gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly sgGate;
    /**
     * See `MicrogliaOptions.spGate`; `undefined` means this host injects no stability-plasticity gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly spGate;
    /**
     * See `MicrogliaOptions.cpGate`; `undefined` means this host injects no context-pollution gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly cpGate;
    /**
     * See `MicrogliaOptions.cfrGate`; `undefined` means this host injects no critical-fact routing gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly cfrGate;
    /**
     * See `MicrogliaOptions.srGate`; `undefined` means this host injects no stale-revocation gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly srGate;
    /**
     * See `MicrogliaOptions.alGate`; `undefined` means this host injects no abstraction-lifecycle gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly alGate;
    /**
     * See `MicrogliaOptions.caGate`; `undefined` means this host injects no consistency-admission gate.
     * Kept as a callback rather than imported so the core bundle does not carry the gate's bytes.
     */
    private readonly caGate;
    private readonly egGate;
    private readonly creditEnabled;
    private readonly corroborationFloor;
    /**
     * Cached corroboration share, invalidated by anything that changes the knowledge.
     *
     * `recall` is on the request path, and re-reading the whole store on every request to
     * answer a question that only changes when the store does would be a per-request tax
     * for a per-distillation fact.
     */
    private corroborationCache;
    private knowledgeVersion;
    private readonly editSemantics;
    private readonly credited;
    private closed;
    constructor(options: MicrogliaOptions);
    /** Convenience factory; identical to `new Microglia(options)`. */
    static open(options: MicrogliaOptions): Promise<Microglia>;
    /**
     * Open a task instance.
     *
     * The task groups attempts, and its terminal decision becomes evidence for the
     * last attempt. A host that does not need the grouping keeps calling `begin`
     * directly, and its runs behave exactly as before.
     */
    openTask(open: TaskOpen): TaskHandle;
    begin(start: RunStart): RunHandle;
    /**
     * Recall the knowledge relevant to one query.
     *
     * The pack is what the host injects; its `ids` are what the run cites, and
     * therefore what can later be credited or blamed.
     */
    recall(query: Omit<RecallQuery, 'namespace'>): Promise<KnowledgePack>;
    /** Whether the configured floor silences this store, cached per knowledge version. */
    private cannotCorroborate;
    nextId(prefix: string): string;
    now(): number;
    persistRun(run: RunRecord): Promise<void>;
    recordFeedback(run: RunRecord, input: FeedbackInput, options?: FeedbackOptions): Promise<FeedbackEvent>;
    /**
     * Curate the store: merge what is the same, optionally retire what is useless.
     *
     * Deterministic and dry-runnable, because a curated store has to be comparable
     * with an uncurated one. Pruning is off unless asked: a rule with no observed
     * outcome is unmeasured, not useless.
     */
    curate(options?: CurationOptions): Promise<CurationReport>;
    /**
     * Erase the records a selector covers, then re-derive what cited them.
     *
     * The namespace is not a parameter: it is the facade's, always. An `actorHash`
     * alone would otherwise erase that person in every tenant the store holds, and
     * a deletion request that reaches further than the request did is a worse bug
     * than the data it was meant to remove.
     */
    forget(selector?: ErasureSelector): Promise<ErasureReport>;
    distill(options?: {
        since?: number;
        limit?: number;
        generalize?: boolean;
        resolveContradictions?: boolean;
        /**
         * Veto a claim before it is stored.
         *
         * A host-level filter, not a policy: the rule that a procedure may not name a table is a
         * property of what this store is for, and a prompt that asks for it is a request rather than
         * a guarantee.
         */
        accept?: (candidate: DistillCandidate) => boolean;
        /**
         * Which interpreter failures are about the run rather than the event.
         *
         * Forwarded rather than decided here: the interpreter is the host's own code, so the host
         * is the only layer that can recognise a spent budget or an expired deadline coming back
         * out of it.
         */
        fatal?: (error: unknown) => boolean;
        /**
         * Write-side admission, forwarded verbatim. Absent means off, so a host that
         * does not ask for it keeps the store-growing behaviour it had.
         */
        admission?: WriteAdmissionOptions;
    }): Promise<DistillReport>;
    exportDataset(format: ExportFormat, options?: {
        task?: string;
        since?: number;
    }): Promise<ReturnType<typeof buildDataset>>;
    exportJsonl(format: ExportFormat): Promise<string>;
    doctor(): Promise<Diagnosis>;
    stats(): Promise<MemoryStats>;
    /**
     * How much of this workspace has been told the same thing twice.
     *
     * The measurement that decides whether the mechanism can help at all, made available
     * before anyone turns the pack on: on the workloads measured here the share and the
     * effect move together, and a share near zero means the corrections do not recur, so a
     * pack built from them is noise. Cheap — one pass over the knowledge, no model call.
     */
    corroboration(): Promise<{
        readonly active: number;
        readonly corroborated: number;
        readonly share: number;
    }>;
    close(): Promise<void>;
    /**
     * Credit assignment.
     *
     * One signal per (run, knowledge item), taken from the first feedback the run
     * receives. A second correction on the same run teaches new knowledge; it does
     * not re-score the same evidence, because a host that fires both a thumbs-down
     * and an edit would otherwise count one failure twice.
     */
    private credit;
    private assertOpen;
}
/**
 * What a signal says about the knowledge that was in the prompt.
 *
 * `undefined` means "no opinion": a clarification teaches vocabulary, and an
 * abstention says the model had too little evidence — neither is evidence that
 * the injected rules were wrong.
 */
export declare function creditOf(signal: FeedbackSignal): boolean | undefined;
/** A helper for hosts that need a deterministic stream in tests and replays. */
export declare function seededRandom(seed: number): RandomSource;
//# sourceMappingURL=microglia.d.ts.map