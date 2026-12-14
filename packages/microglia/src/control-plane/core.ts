/**
 * The pure core: one command in, one state and one effect list out.
 *
 * There is no clock, no random source, no filesystem and no environment in this file, and that is a
 * property the build checks rather than a habit: `deterministic.test.ts` scans the source for the seven
 * symbols that would make a command mean something different on the next run. Everything a command needs
 * to know about the world arrives in `ControlContext`, and everything it changes leaves as an effect.
 *
 * The one derived number that looks like it needs randomness — the bootstrap interval — is seeded from
 * the two run ids, so a comparison computed today and a comparison replayed from the log agree to the
 * last bit.
 */
import { MicrogliaError, canonicalize, contentKey, hashJson } from '../protocol/index.js';
import type { Json } from '../protocol/index.js';
import {
  normaliseCommand,
  type Command,
  type CommandInput,
  type CommandKind,
} from './commands.js';import type { ControlEvent } from './events.js';
import {
  LIVE_KEY,
  TABLES,
  latestCycle,
  type AblationRecord,
  type ControlState,
  type CycleReport,
  type DatasetRecord,
  type Decision,
  type EvaluatorRecord,
  type LabelRecord,
  type LivePointer,
  type PromptRecord,
  type RollbackRecord,
  type RuleRecord,
  type RunRecord,
  type TableName,
  type Verdict,
} from './state.js';
import { compareRuns, decisionOf, rateOf } from './verdict.js';

export type ControlContext = {
  /** The wall clock the caller read. The only source of time in the core. */
  readonly at: number;
};

/** A gate's answer, travelling to whoever must act on it. */
export type GateEmission = {
  readonly gate: 'experiment.compare' | 'cycle.assess';
  readonly subject: string;
  readonly verdict: Verdict;
  readonly blockers: readonly string[];
};

/**
 * The four kinds of effect a command may ask for, as data.
 *
 * The union below is the type; this tuple is the same four names in a form a host can read without a
 * compiler — a description served over HTTP, a report that counts effects by kind, a dashboard that
 * colours them. Kept beside the union so that adding a fifth kind to one and not the other is a change
 * a reviewer sees in one hunk.
 */
export const EFFECT_KINDS = ['store.put', 'store.del', 'event', 'gate'] as const;

export type EffectKind = (typeof EFFECT_KINDS)[number];

export type Effect =
  | {
      readonly type: 'store.put';
      readonly table: TableName;
      readonly key: string;
      readonly value: Json;
      readonly tags: readonly string[];
    }
  | { readonly type: 'store.del'; readonly table: TableName; readonly key: string }
  | { readonly type: 'gate'; readonly gate: GateEmission }
  | { readonly type: 'event'; readonly event: ControlEvent };

export type Transition = {
  readonly state: ControlState;
  readonly effects: readonly Effect[];
  readonly result: Json;
};

/** The state is JSON by construction; the compiler cannot prove it of `Record<string, T>`. */
const jsonOf = (value: unknown): Json => value as Json;

const put = (
  table: TableName,
  key: string,
  value: unknown,
  tags: readonly string[],
): Effect => ({ type: 'store.put', table, key, value: jsonOf(value), tags });

/**
 * Apply one command.
 *
 * The result is returned as well as logged: a caller that has to read the state back to learn its own
 * command's identity would be racing every other writer, and the log would be the only place the
 * answer was ever true.
 */
export function transition(state: ControlState, input: CommandInput, context: ControlContext): Transition {
  const command = normaliseCommand(input);
  const applied = applyCommand(state, command, context.at);
  const next: ControlState = { ...applied.state, seq: state.seq + 1 };
  const event: ControlEvent = {
    seq: next.seq,
    at: context.at,
    topic: command.kind,
    payload: jsonOf(command),
    outcome: applied.result,
    stateHash: hashJson(jsonOf(next)),
    effectHash: hashJson(jsonOf(applied.effects)),
  };
  return {
    state: next,
    effects: [...applied.effects, { type: 'event', event }],
    result: applied.result,
  };
}

type Applied = {
  readonly state: ControlState;
  readonly effects: readonly Effect[];
  readonly result: Json;
};

const refuse = (kind: CommandKind, message: string, details: Readonly<Record<string, unknown>> = {}): never => {
  throw new MicrogliaError('MG_E_CONFIG', `${kind}: ${message}`, details);
};

/**
 * Upsert one keyed record.
 *
 * Re-issuing a command with identical content is a no-op rather than an overwrite: a retry must not
 * change what the first attempt wrote, and `at` is excluded from the comparison because it is when the
 * message arrived, not part of the message. Re-issuing it with *different* content under the same id is
 * refused, because an id that means two things is a name, not an identity.
 */
function upsert<T extends { readonly at: number }>(
  records: Readonly<Record<string, T>>,
  id: string,
  next: T,
  kind: CommandKind,
): Readonly<Record<string, T>> {
  const existing = records[id];
  if (existing === undefined) return { ...records, [id]: next };
  if (sameIgnoringAt(existing, next)) return records;
  return refuse(kind, `${id} already exists with different content`, { id });
}

function sameIgnoringAt(a: { readonly at: number }, b: { readonly at: number }): boolean {
  const { at: _left, ...restA } = a;
  const { at: _right, ...restB } = b;
  return canonicalize(jsonOf(restA)) === canonicalize(jsonOf(restB));
}

function applyCommand(state: ControlState, command: Command, at: number): Applied {
  switch (command.kind) {
    case 'dataset.create': {
      if (!Number.isInteger(command.caseCount) || command.caseCount < 1) {
        return refuse(command.kind, `caseCount must be a positive integer, got ${command.caseCount}`);
      }
      const record: DatasetRecord = {
        id: command.datasetId,
        name: command.name,
        revision: command.revision,
        caseCount: command.caseCount,
        source: 'authored',
        at,
      };
      return {
        state: { ...state, datasets: upsert(state.datasets, record.id, record, command.kind) },
        effects: [put(TABLES.dataset, record.id, record, ['dataset', record.revision])],
        result: { datasetId: record.id, caseCount: record.caseCount },
      };
    }

    case 'dataset.fromTraces': {
      if (command.traceIds.length === 0) {
        return refuse(command.kind, 'a dataset cannot be built from zero traces');
      }
      const caseCount = command.dedupe ? new Set(command.traceIds).size : command.traceIds.length;
      const record: DatasetRecord = {
        id: command.datasetId,
        name: command.name,
        revision: command.revision,
        caseCount,
        source: 'traces',
        at,
      };
      return {
        state: { ...state, datasets: upsert(state.datasets, record.id, record, command.kind) },
        effects: [put(TABLES.dataset, record.id, record, ['dataset', record.revision, 'traces'])],
        result: { datasetId: record.id, caseCount, deduped: command.dedupe },
      };
    }

    case 'evaluator.register': {
      if (!(command.kappa >= 0 && command.kappa <= 1)) {
        return refuse(command.kind, `kappa must be within [0, 1], got ${command.kappa}`);
      }
      const record: EvaluatorRecord = {
        id: command.evaluatorId,
        name: command.name,
        method: command.method,
        version: command.version,
        kappa: command.kappa,
        at,
      };
      return {
        state: { ...state, evaluators: upsert(state.evaluators, record.id, record, command.kind) },
        effects: [put(TABLES.evaluator, record.id, record, ['evaluator', command.method])],
        result: { evaluatorId: record.id, method: record.method },
      };
    }

    case 'online.rule': {
      if (state.evaluators[command.evaluatorId] === undefined) {
        return refuse(command.kind, `no evaluator registered as ${command.evaluatorId}`, {
          evaluatorId: command.evaluatorId,
        });
      }
      if (!(command.sampleRate > 0 && command.sampleRate <= 1)) {
        return refuse(command.kind, `sampleRate must be within (0, 1], got ${command.sampleRate}`);
      }
      const record: RuleRecord = {
        id: command.ruleId,
        evaluatorId: command.evaluatorId,
        sampleRate: command.sampleRate,
        threshold: command.threshold,
        enabled: command.enabled,
        at,
      };
      return {
        state: { ...state, rules: upsert(state.rules, record.id, record, command.kind) },
        effects: [put(TABLES.rule, record.id, record, ['rule', command.evaluatorId])],
        result: { ruleId: record.id, enabled: record.enabled },
      };
    }

    case 'experiment.record': {
      if (command.outcomes.length === 0) {
        return refuse(command.kind, 'a run with no outcomes cannot be compared with anything');
      }
      if (!knownRevision(state, command.datasetRevision)) {
        return refuse(command.kind, `no dataset registered at revision ${command.datasetRevision}`, {
          revision: command.datasetRevision,
        });
      }
      const seen = new Set<string>();
      for (const outcome of command.outcomes) {
        if (seen.has(outcome.caseId)) {
          return refuse(command.kind, `case ${outcome.caseId} appears twice in one arm`);
        }
        seen.add(outcome.caseId);
      }
      const record: RunRecord = {
        id: command.runId,
        datasetRevision: command.datasetRevision,
        harnessHash: command.harnessHash,
        arm: command.arm,
        outcomes: command.outcomes,
        costUsd: command.costUsd,
        score: rateOf(command.outcomes),
        at,
      };
      return {
        state: { ...state, runs: upsert(state.runs, record.id, record, command.kind) },
        effects: [
          put(TABLES.run, record.id, record, ['run', command.arm, command.datasetRevision]),
        ],
        result: { runId: record.id, score: record.score, cases: record.outcomes.length },
      };
    }

    case 'experiment.compare': {
      const comparison = compareRuns(state, command.baselineRunId, command.candidateRunId, command.contaminationRate, {
        draws: command.draws,
        maxContamination: command.maxContamination,
      });
      return {
        state,
        effects: [
          {
            type: 'gate',
            gate: {
              gate: 'experiment.compare',
              subject: command.candidateRunId,
              verdict: comparison.verdict,
              blockers: comparison.blockers,
            },
          },
        ],
        result: jsonOf(comparison),
      };
    }

    case 'prompt.version': {
      const record: PromptRecord = {
        id: command.promptId,
        family: command.family,
        body: command.body,
        at,
      };
      return {
        state: { ...state, prompts: upsert(state.prompts, record.id, record, command.kind) },
        effects: [put(TABLES.prompt, record.id, record, ['prompt', command.family])],
        result: { promptId: record.id, family: record.family },
      };
    }

    case 'prompt.promote': {
      const prompt = state.prompts[command.promptId];
      if (prompt === undefined) {
        return refuse(command.kind, `no prompt version recorded as ${command.promptId}`, {
          promptId: command.promptId,
        });
      }
      if (state.rollbackReady) {
        return refuse(command.kind, 'a rollback is pending; prepare it before promoting anything');
      }
      const pointer: LivePointer = { promptId: prompt.id, seq: state.seq + 1, at };
      return {
        state: { ...state, live: pointer },
        effects: [put(TABLES.pointer, LIVE_KEY, pointer, ['pointer'])],
        result: { promptId: prompt.id, live: true },
      };
    }

    case 'label.attach': {
      const record: LabelRecord = {
        id: command.labelId,
        target: command.target,
        value: command.value,
        actor: command.actor,
        at,
      };
      return {
        state: { ...state, labels: upsert(state.labels, record.id, record, command.kind) },
        effects: [put(TABLES.label, record.id, record, ['label', command.target])],
        result: { labelId: record.id },
      };
    }

    case 'ablation.record': {
      const valid =
        Number.isInteger(command.cases) &&
        command.cases > 0 &&
        Number.isInteger(command.onPasses) &&
        Number.isInteger(command.offPasses) &&
        command.onPasses >= 0 &&
        command.offPasses >= 0 &&
        command.onPasses <= command.cases &&
        command.offPasses <= command.cases;
      if (!valid) {
        return refuse(command.kind, 'an ablation needs a positive case count and passes within it');
      }
      const record: AblationRecord = {
        id: command.ablationId,
        dimension: command.dimension,
        cases: command.cases,
        onPasses: command.onPasses,
        offPasses: command.offPasses,
        delta: (command.onPasses - command.offPasses) / command.cases,
        at,
      };
      return {
        state: { ...state, ablations: upsert(state.ablations, record.id, record, command.kind) },
        effects: [put(TABLES.ablation, record.id, record, ['ablation', command.dimension])],
        result: { ablationId: record.id, delta: record.delta },
      };
    }

    case 'cycle.assess': {
      const comparison = compareRuns(
        state,
        command.baselineRunId,
        command.candidateRunId,
        command.contaminationRate,
        { draws: command.draws, maxContamination: command.maxContamination },
      );
      const report: CycleReport = {
        cycleId: command.cycleId,
        suiteRevision: command.suiteRevision,
        baselineRunId: comparison.baselineRunId,
        candidateRunId: comparison.candidateRunId,
        delta: comparison.delta,
        ci95: comparison.ci95,
        costUsd: comparison.costUsd,
        contaminationRate: command.contaminationRate,
        verdict: comparison.verdict,
        rollbackReady: comparison.verdict === 'REGRESSION',
        blockers: comparison.blockers,
        cases: comparison.cases,
        policy: { draws: command.draws, maxContamination: command.maxContamination },
        seq: state.seq + 1,
        at,
      };
      return {
        state: {
          ...state,
          cycles: upsert(state.cycles, report.cycleId, report, command.kind),
          rollbackReady: report.rollbackReady,
        },
        // No row: an assessment is a reading, and a reading that is also a row is two representations of
        // the same fact. It lives in the event's outcome, which is what a replay reads.
        effects: [
          {
            type: 'gate',
            gate: {
              gate: 'cycle.assess',
              subject: report.cycleId,
              verdict: report.verdict,
              blockers: report.blockers,
            },
          },
        ],
        result: {
          cycleId: report.cycleId,
          verdict: report.verdict,
          delta: report.delta,
          rollbackReady: report.rollbackReady,
        },
      };
    }

    case 'rollback.prepare': {
      const cycle = state.cycles[command.cycleId];
      if (cycle === undefined) {
        return refuse(command.kind, `no cycle assessed as ${command.cycleId}`, { cycleId: command.cycleId });
      }
      if (cycle.verdict !== 'REGRESSION' && !command.force) {
        return refuse(
          command.kind,
          `cycle ${command.cycleId} is ${cycle.verdict}; a rollback needs a regression or force`,
          { cycleId: command.cycleId, verdict: cycle.verdict },
        );
      }
      const record: RollbackRecord = {
        id: `rb_${contentKey(`${command.cycleId}|${command.reason}`).slice(0, 10)}`,
        cycleId: command.cycleId,
        reason: command.reason,
        verdict: cycle.verdict,
        at,
      };
      return {
        state: {
          ...state,
          rollbacks: upsert(state.rollbacks, record.id, record, command.kind),
          live: null,
          rollbackReady: false,
        },
        effects: [
          put(TABLES.rollback, record.id, record, ['rollback', command.cycleId]),
          // Withdrawing the live pointer is a delete, not a tombstone: the apply path reads absence as
          // "nothing is live", and a row saying so would be a second representation of the same fact.
          { type: 'store.del', table: TABLES.pointer, key: LIVE_KEY },
        ],
        result: { rollbackId: record.id, cycleId: record.cycleId },
      };
    }

    case 'gate.evaluate': {
      return evaluateGate(state, command.subject, command.id);
    }
  }
}

/**
 * Answer a gate question without writing anything.
 *
 * For a cycle the answer is recomputed from the two runs and *compared* with the stored report: a
 * re-evaluation that disagrees with the assessment is corruption, not a difference of opinion, and it is
 * the only check that notices a stored report that was edited rather than measured.
 */
function evaluateGate(state: ControlState, subject: 'cycle' | 'promotion', id: string): Applied {
  if (subject === 'cycle') {
    const report = state.cycles[id];
    if (report === undefined) {
      return refuse('gate.evaluate', `no cycle assessed as ${id}`, { cycleId: id });
    }
    const recomputed = compareRuns(state, report.baselineRunId, report.candidateRunId, report.contaminationRate, {
      draws: report.policy.draws,
      maxContamination: report.policy.maxContamination,
    });
    if (recomputed.verdict !== report.verdict) {
      throw new MicrogliaError(
        'MG_E_STORE_CORRUPT',
        `cycle ${id} reads ${report.verdict} but recomputes to ${recomputed.verdict}`,
        { cycleId: id },
      );
    }
    return {
      state,
      effects: [],
      result: {
        subject,
        id,
        verdict: report.verdict,
        decision: decisionOf(report.verdict),
        blockers: jsonOf(report.blockers),
      },
    };
  }

  if (state.prompts[id] === undefined) {
    return refuse('gate.evaluate', `no prompt version recorded as ${id}`, { promptId: id });
  }
  const decision = promotionDecision(state);
  return {
    state,
    effects: [],
    result: { subject, id, verdict: jsonOf(decision.verdict), decision: decision.decision, blockers: jsonOf(decision.blockers) },
  };
}

/**
 * May anything be promoted right now?
 *
 * Three answers, in the order a host would ask them: a pending rollback blocks everything; no assessment
 * at all means nobody can say; otherwise the latest assessment decides. "Latest" is by `seq` because a
 * cycle's timestamp is the caller's clock and two cycles can share one.
 */
function promotionDecision(state: ControlState): {
  readonly decision: Decision;
  readonly verdict: Verdict | null;
  readonly blockers: readonly string[];
} {
  if (state.rollbackReady) {
    return { decision: 'withhold', verdict: 'REGRESSION', blockers: ['rollback-pending'] };
  }
  const cycle = latestCycle(state);
  if (cycle === undefined) return { decision: 'unresolved', verdict: null, blockers: ['no-cycle'] };
  return { decision: decisionOf(cycle.verdict), verdict: cycle.verdict, blockers: cycle.blockers };
}

/** A revision is an identity for a set of cases: an experiment measured against an unknown one is a rumour. */
function knownRevision(state: ControlState, revision: string): boolean {
  for (const dataset of Object.values(state.datasets)) {
    if (dataset.revision === revision) return true;
  }
  return false;
}
