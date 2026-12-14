/**
 * The reference sequence: one of every command, in the order a flywheel runs them.
 *
 * It exists so that the "thirteen commands produce twenty-six effects" claim is a number a test computes
 * rather than a number a document asserts. Two runs are needed for a comparison and only one
 * `experiment.record` is in the script, so the baseline arm arrives through `seed` — it is state that
 * existed before the window, which is exactly what a baseline is.
 *
 * The story it tells is the one the product tells: a dataset of traces, a rubric evaluator, an online
 * sampling rule, a candidate arm that regressed, a promoted prompt, a label, an ablation, the cycle that
 * noticed, the rollback that answered, and the gate question a host asks afterwards.
 */
import type { CommandInput, Outcome } from '../commands.js';

const outcomes = (passes: number, cases = 10): readonly Outcome[] =>
  Array.from({ length: cases }, (_, index) => ({ caseId: `case-${index}`, passed: index < passes }));

/** The baseline arm, recorded before the window. */
export const seed: readonly CommandInput[] = [
  { kind: 'dataset.create', datasetId: 'ds_refunds', name: 'refunds', revision: 'd1', caseCount: 10 },
  {
    kind: 'experiment.record',
    runId: 'run_base',
    datasetRevision: 'd1',
    harnessHash: 'h1',
    arm: 'baseline',
    outcomes: outcomes(10),
    costUsd: 0.02,
  },
];

export const script: readonly CommandInput[] = [
  { kind: 'dataset.create', datasetId: 'ds_authored', name: 'authored', revision: 'd7', caseCount: 6 },
  {
    kind: 'dataset.fromTraces',
    datasetId: 'ds_traces',
    name: 'traces',
    revision: 'd8',
    traceIds: ['t1', 't1', 't2'],
  },
  {
    kind: 'evaluator.register',
    evaluatorId: 'ev_rubric',
    name: 'rubric',
    method: 'rubric',
    version: '1.0.0',
    kappa: 0.82,
  },
  {
    kind: 'online.rule',
    ruleId: 'rule_1',
    evaluatorId: 'ev_rubric',
    sampleRate: 0.1,
    threshold: 0.8,
    enabled: true,
  },
  {
    kind: 'experiment.record',
    runId: 'run_cand',
    datasetRevision: 'd1',
    harnessHash: 'h1',
    arm: 'candidate',
    outcomes: outcomes(4),
    costUsd: 0.03,
  },
  { kind: 'experiment.compare', baselineRunId: 'run_base', candidateRunId: 'run_cand' },
  { kind: 'prompt.version', promptId: 'p_1', family: 'refunds', body: 'Answer with the ledger row.' },
  { kind: 'prompt.promote', promptId: 'p_1' },
  { kind: 'label.attach', target: 'run:run_cand', value: 'regressed', actor: 'lambertyan' },
  {
    kind: 'ablation.record',
    ablationId: 'abl_1',
    dimension: 'proposer-gate',
    cases: 10,
    onPasses: 7,
    offPasses: 5,
  },
  {
    kind: 'cycle.assess',
    cycleId: 'cyc_1',
    suiteRevision: 's1',
    baselineRunId: 'run_base',
    candidateRunId: 'run_cand',
    contaminationRate: 0.01,
  },
  { kind: 'rollback.prepare', cycleId: 'cyc_1', reason: 'candidate regressed on refunds' },
  { kind: 'gate.evaluate', subject: 'cycle', id: 'cyc_1' },
];
