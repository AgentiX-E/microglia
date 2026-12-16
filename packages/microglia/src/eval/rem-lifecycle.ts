/**
 * REM (Reusable Experience Memory, arXiv 2610.27377) use-side memory lifecycle as deterministic
 * arithmetic over a committed fixture. REM's claim is that the experience-reuse bottleneck is not
 * retrieval fidelity but how experience is stored, when it is recalled, and when it is retired.
 *
 * Three use-side decisions are replicated at zero model cost:
 *   1. what to store  — a phase-structured document ~100x smaller than the raw trajectory.
 *   2. when to recall — a gate fires on the first genuine verification failure; test-file edits
 *                       do not count; the detail record is injected once and then evicted.
 *   3. what to forget — the detail record is evicted after a single exposure; the doc persists.
 *
 * "Form changes what is actually used" is measured as coverage: the share of a form's identifiers
 * that later appear in the agent's own text or tool inputs. The paper reports phase-doc 69.1%,
 * summary 45.7%, raw trajectory 27.2% — a deterministic ordering this module recomputes from the
 * committed fixture rather than reads from prose.
 *
 * Three falsifiable verdicts are derived from the fixture, never hard-coded:
 *   - formOrdering:       phaseDoc coverage > summary > rawTrajectory.
 *   - compressionVerified: trajectory/document token ratio exceeds 100x.
 *   - lifecycleDominance:  the gated+evict config solves at least as many tasks as every other
 *                          config, strictly beats immediate injection, and costs no more than the
 *                          no-memory baseline.
 *   - misfitObserved:      at least one high-baseline recipient is degraded by memory.
 * replicationVerified is true only when all four hold; any degraded fixture flips it to false.
 *
 * All reported paper numbers live in the fixture as a reference and are never used to decide a
 * verdict — F1-style "F1=1" claims are deliberately avoided; this is an ordering/mechanism audit.
 */
import { createHash } from 'node:crypto';

export const REM_LIFECYCLE_SCHEMA = 'microglia.rem-lifecycle/1';
export const REM_LIFECYCLE_METRIC = 'rem-lifecycle@use-side@fixture@1';

export const FORMS = ['phaseDoc', 'summary', 'rawTrajectory'] as const;
export type FormName = (typeof FORMS)[number];

export const LIFECYCLE_CONFIGS = ['immediateInject', 'gatedRetain', 'docOnly', 'remGatedEvict'] as const;
export type LifecycleConfigName = (typeof LIFECYCLE_CONFIGS)[number];

export type FormInput = {
  readonly identifiers: readonly string[];
};

export type LifecycleEvent = {
  readonly step: number;
  readonly kind: string;
  readonly genuineVerifyFail: boolean;
};

export type LifecycleConfigInput = {
  readonly name: string;
  readonly solved: number;
  readonly costK: number;
  readonly note: string;
};

export type RecipientInput = {
  readonly model: string;
  readonly baseline: number;
  readonly withMemory: number;
};

export type RemSource = {
  readonly path: string;
  readonly sha256: string;
};

export type RemLifecycleInput = {
  readonly schema: string;
  readonly source: RemSource;
  readonly paper: {
    readonly id: string;
    readonly reportedCoverage: Readonly<Record<FormName, number>>;
    readonly reportedCompression: string;
    readonly reportedSolve: { readonly rem: number; readonly noMemory: number };
    readonly reportedCostK: { readonly rem: number; readonly noMemory: number };
  };
  readonly forms: Readonly<Record<FormName, FormInput>>;
  readonly agentUsage: readonly string[];
  readonly scale: { readonly rawTrajectoryTokens: number; readonly phaseDocTokens: number };
  readonly events: readonly LifecycleEvent[];
  readonly configs: readonly LifecycleConfigInput[];
  readonly noMemory: { readonly solved: number; readonly costK: number };
  readonly recipients: readonly RecipientInput[];
  readonly misfitBaselineThreshold: number;
  readonly taskCount: number;
};

export type FormReading = {
  readonly name: FormName;
  readonly identifierCount: number;
  readonly usedCount: number;
  readonly coverage: number;
};

export type ConfigReading = {
  readonly name: string;
  readonly solved: number;
  readonly costK: number;
  readonly solveRate: number;
  readonly note: string;
};

export type RecipientReading = {
  readonly model: string;
  readonly baseline: number;
  readonly withMemory: number;
  readonly delta: number;
  readonly misfit: boolean;
};

export type RemDimensionReading = {
  readonly name: string;
  readonly status: 'comparable' | 'not-comparable';
  readonly reason: string;
};

export type RemLifecycleRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: RemSource;
  readonly taskCount: number;
  readonly forms: Readonly<Record<FormName, FormReading>>;
  readonly scale: { readonly rawTrajectoryTokens: number; readonly phaseDocTokens: number; readonly compressionRatio: number };
  readonly lifecycle: {
    readonly gateTriggerStep: number | null;
    readonly exposures: number;
    readonly evictedAfterStep: number | null;
    readonly detailNeverInjected: boolean;
  };
  readonly configs: readonly ConfigReading[];
  readonly noMemory: { readonly solved: number; readonly costK: number; readonly solveRate: number };
  readonly misfit: { readonly threshold: number; readonly recipients: readonly RecipientReading[] };
  readonly dimensions: readonly RemDimensionReading[];
  readonly verdict: {
    readonly formOrdering: boolean;
    readonly compressionVerified: boolean;
    readonly lifecycleDominance: boolean;
    readonly misfitObserved: boolean;
    readonly replicationVerified: boolean;
  };
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new RangeError(`${label} must be a finite number`);
  return value;
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new RangeError(`${label} must be a non-empty string`);
  return value;
}

function integer(value: unknown, label: string): number {
  const v = finite(value, label);
  if (!Number.isInteger(v)) throw new RangeError(`${label} must be an integer`);
  return v;
}

/** Share of a form's identifiers that later appear in the agent's own text or tool inputs. */
export function formCoverage(form: FormInput, usage: ReadonlySet<string>): number {
  if (form.identifiers.length === 0) return 0;
  let used = 0;
  for (const id of form.identifiers) if (usage.has(id)) used += 1;
  return round4(used / form.identifiers.length);
}

/** Trajectory-to-document token ratio (compression factor). */
export function compressionRatio(rawTokens: number, docTokens: number): number {
  const raw = finite(rawTokens, 'rawTrajectoryTokens');
  const doc = finite(docTokens, 'phaseDocTokens');
  if (raw < 0) throw new RangeError('rawTrajectoryTokens must be non-negative');
  if (doc <= 0) throw new RangeError('phaseDocTokens must be positive');
  return round2(raw / doc);
}

/** First genuine verification failure; test-file edits and reformatting do not fire the gate. */
export function gateTrigger(events: readonly LifecycleEvent[]): number | null {
  for (const e of events) if (e.genuineVerifyFail) return e.step;
  return null;
}

/** A recipient shows misfit only when high-baseline and degraded by injecting memory. */
export function isMisfitRecipient(recipient: RecipientInput, threshold: number): boolean {
  return recipient.baseline > threshold && recipient.withMemory < recipient.baseline;
}

/** Convenience: sha256 of a fixture's bytes, matching the CLI bridge. */
export function remFixtureSha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function validateInput(input: RemLifecycleInput): void {
  if (input.schema !== REM_LIFECYCLE_SCHEMA) throw new RangeError('schema mismatch');
  nonEmpty(input.source.path, 'source.path');
  if (!/^[0-9a-f]{64}$/.test(input.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');

  const taskCount = integer(input.taskCount, 'taskCount');
  if (taskCount <= 0) throw new RangeError('taskCount must be positive');
  nonEmpty(input.paper.id, 'paper.id');
  for (const f of FORMS) {
    const form = input.forms[f];
    if (!form) throw new RangeError(`forms.${f} is missing`);
    if (!Array.isArray(form.identifiers)) throw new RangeError(`forms.${f}.identifiers must be an array`);
    for (const id of form.identifiers) nonEmpty(id, `forms.${f}.identifier`);
    finite(input.paper.reportedCoverage[f], `paper.reportedCoverage.${f}`);
  }
  nonEmpty(input.paper.reportedCompression, 'paper.reportedCompression');
  finite(input.paper.reportedSolve.rem, 'paper.reportedSolve.rem');
  finite(input.paper.reportedSolve.noMemory, 'paper.reportedSolve.noMemory');
  finite(input.paper.reportedCostK.rem, 'paper.reportedCostK.rem');
  finite(input.paper.reportedCostK.noMemory, 'paper.reportedCostK.noMemory');
  for (const id of input.agentUsage) nonEmpty(id, 'agentUsage identifier');

  const raw = finite(input.scale.rawTrajectoryTokens, 'rawTrajectoryTokens');
  if (raw <= 0) throw new RangeError('rawTrajectoryTokens must be positive');
  compressionRatio(raw, input.scale.phaseDocTokens);

  for (const e of input.events) {
    const step = integer(e.step, 'event.step');
    if (step <= 0) throw new RangeError('event.step must be positive');
    if (typeof e.kind !== 'string' || e.kind.length === 0) throw new RangeError('event.kind must be a non-empty string');
    if (typeof e.genuineVerifyFail !== 'boolean') throw new RangeError('event.genuineVerifyFail must be boolean');
  }

  const seenConfigs = new Set<string>();
  for (const c of input.configs) {
    nonEmpty(c.name, 'config.name');
    if (seenConfigs.has(c.name)) throw new RangeError(`duplicate config name: ${c.name}`);
    seenConfigs.add(c.name);
    if (!(LIFECYCLE_CONFIGS as readonly string[]).includes(c.name)) throw new RangeError(`config name not in known set: ${c.name}`);
    const solved = integer(c.solved, 'config.solved');
    if (solved < 0) throw new RangeError('config.solved must be non-negative');
    if (solved > taskCount) throw new RangeError('config.solved cannot exceed task count');
    const cost = finite(c.costK, 'config.costK');
    if (cost <= 0) throw new RangeError('config.costK must be positive');
    nonEmpty(c.note, 'config.note');
  }
  const ns = integer(input.noMemory.solved, 'noMemory.solved');
  if (ns < 0 || ns > taskCount) throw new RangeError('noMemory.solved out of range');
  if (finite(input.noMemory.costK, 'noMemory.costK') <= 0) throw new RangeError('noMemory.costK must be positive');

  for (const r of input.recipients) {
    nonEmpty(r.model, 'recipient.model');
    const baseline = finite(r.baseline, 'recipient.baseline');
    const wm = finite(r.withMemory, 'recipient.withMemory');
    if (baseline < 0 || baseline > 100) throw new RangeError('recipient.baseline must be in [0,100]');
    if (wm < 0 || wm > 100) throw new RangeError('recipient.withMemory must be in [0,100]');
  }
  const threshold = finite(input.misfitBaselineThreshold, 'misfitBaselineThreshold');
  if (threshold <= 0 || threshold >= 100) throw new RangeError('misfitBaselineThreshold must be in (0,100)');
}

export function buildRemLifecycle(input: RemLifecycleInput): RemLifecycleRecord {
  validateInput(input);
  const usage = new Set(input.agentUsage);
  const forms = {} as Record<FormName, FormReading>;
  for (const f of FORMS) {
    const form = input.forms[f];
    forms[f] = {
      name: f,
      identifierCount: form.identifiers.length,
      usedCount: form.identifiers.filter((id) => usage.has(id)).length,
      coverage: formCoverage(form, usage),
    };
  }

  const compressionRatioValue = compressionRatio(input.scale.rawTrajectoryTokens, input.scale.phaseDocTokens);
  const trigger = gateTrigger(input.events);
  const exposures = trigger === null ? 0 : 1;
  const evictedAfterStep = trigger === null ? null : trigger;
  const detailNeverInjected = trigger === null;

  const configs: ConfigReading[] = input.configs.map((c) => ({
    name: c.name,
    solved: c.solved,
    costK: c.costK,
    solveRate: round2((c.solved / input.taskCount) * 100),
    note: c.note,
  }));
  const noMemoryReading = {
    solved: input.noMemory.solved,
    costK: input.noMemory.costK,
    solveRate: round2((input.noMemory.solved / input.taskCount) * 100),
  };

  const rem = configs.find((c) => c.name === 'remGatedEvict');
  const immediate = configs.find((c) => c.name === 'immediateInject');
  const lifecycleDominance = !!rem && !!immediate
    && configs.every((c) => rem.solved >= c.solved)
    && rem.solved > immediate.solved
    && rem.costK <= input.noMemory.costK;

  const recipients: RecipientReading[] = input.recipients.map((r) => ({
    model: r.model,
    baseline: r.baseline,
    withMemory: r.withMemory,
    delta: round4(r.withMemory - r.baseline),
    misfit: isMisfitRecipient(r, input.misfitBaselineThreshold),
  }));
  const misfitRecipients = recipients.filter((r) => r.misfit);

  const formOrdering = forms.phaseDoc.coverage > forms.summary.coverage && forms.summary.coverage > forms.rawTrajectory.coverage;
  const compressionVerified = compressionRatioValue > 100;
  const misfitObserved = misfitRecipients.length > 0;
  const replicationVerified = formOrdering && compressionVerified && lifecycleDominance && misfitObserved;

  const dimensions: RemDimensionReading[] = [
    { name: 'form coverage ordering', status: 'comparable', reason: 'All three forms share the same committed identifier universe and the same agent-usage set; only the injected form varies.' },
    { name: 'lifecycle ablation solve count', status: 'comparable', reason: 'All four configs solve the same fixed task set under the same fixture; only the detail-record policy varies.' },
    { name: 'oracle-vs-retrieved', status: 'not-comparable', reason: 'The paper oracle conditions use gold labels while this fixture projects forms over one universe; no shared rank is claimed.' },
    { name: 'cross-model resolution', status: 'not-comparable', reason: 'Recipient baseline/with-memory pairs come from different models and single replicates; deltas are descriptive, not a leaderboard.' },
  ];

  return {
    schema: REM_LIFECYCLE_SCHEMA,
    metric: REM_LIFECYCLE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    taskCount: input.taskCount,
    forms,
    scale: {
      rawTrajectoryTokens: input.scale.rawTrajectoryTokens,
      phaseDocTokens: input.scale.phaseDocTokens,
      compressionRatio: compressionRatioValue,
    },
    lifecycle: { gateTriggerStep: trigger, exposures, evictedAfterStep, detailNeverInjected },
    configs,
    noMemory: noMemoryReading,
    misfit: { threshold: input.misfitBaselineThreshold, recipients },
    dimensions,
    verdict: { formOrdering, compressionVerified, lifecycleDominance, misfitObserved, replicationVerified },
    notes: [
      'Coverage is the share of a form identifiers later seen in the agent own text or tool inputs; it is recomputed from the fixture, not read from the paper prose.',
      'The gate fires on the first genuine verification failure; test-file edits and reformatting do not count as struggle signals.',
      'The detail record is injected once at the gate and evicted after that single exposure; the phase document persists for the whole run.',
      'Lifecycle dominance requires the gated+evict config to solve at least as many tasks as every other config, strictly beat immediate injection, and cost no more than no-memory.',
      'A recipient shows misfit only when its baseline exceeds the threshold and injecting memory degrades its resolution.',
    ],
    limitations: [
      'The fixture is a deterministic teaching projection of the paper mechanism, not SWE-ContextBench Lite; solve counts and costs are committed scalars, not fresh model measurements.',
      'No model, embedding or network call is made; paper numbers serve only as a reference field and never decide a verdict.',
      'Coverage proves the agent mentioned an identifier, not that the memory caused the subsequent action; the paper makes the same caveat.',
    ],
  };
}

export function checkRemLifecycle(record: RemLifecycleRecord, input: RemLifecycleInput): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  // Check the digest before rebuilding so a non-hex hash cannot pass via a matching pair.
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  const expected = buildRemLifecycle(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function remLifecycleLines(record: RemLifecycleRecord): string[] {
  const v = record.verdict;
  return [
    `metric: ${record.metric}`,
    `task count: ${record.taskCount}`,
    `form coverage: phaseDoc ${record.forms.phaseDoc.coverage}, summary ${record.forms.summary.coverage}, rawTrajectory ${record.forms.rawTrajectory.coverage}`,
    `form ordering: ${v.formOrdering}`,
    `compression ratio: ${record.scale.compressionRatio}x, verified: ${v.compressionVerified}`,
    `gate trigger step: ${record.lifecycle.gateTriggerStep}, exposures: ${record.lifecycle.exposures}, evicted after step: ${record.lifecycle.evictedAfterStep}`,
    `lifecycle dominance: ${v.lifecycleDominance}`,
    ...record.configs.map((c) => `  config ${c.name}: solved ${c.solved}/${record.taskCount}, cost ${c.costK}K`),
    `no-memory: solved ${record.noMemory.solved}/${record.taskCount}, cost ${record.noMemory.costK}K`,
    `misfit observed: ${v.misfitObserved}`,
    ...record.misfit.recipients.filter((r) => r.misfit).map((r) => `  misfit ${r.model}: baseline ${r.baseline} -> ${r.withMemory} (delta ${r.delta})`),
    `replication verified: ${v.replicationVerified}`,
    ...record.dimensions.filter((d) => d.status === 'comparable').map((d) => `comparable: ${d.name} - ${d.reason}`),
    ...record.dimensions.filter((d) => d.status === 'not-comparable').map((d) => `not-comparable: ${d.name} - ${d.reason}`),
  ];
}
