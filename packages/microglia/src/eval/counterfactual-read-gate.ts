/**
 * R479 — the read-side counterfactual admission gate, as deterministic arithmetic over a
 * committed fixture. The negative-effect literature of December 2026 puts one sentence at the
 * centre of the problem: a record can be relevant and still harm, so the decision that matters
 * happens at the read boundary, per query, and it is a decision about *admissible for this
 * query* rather than *similar to this query*.
 *
 * The gate modelled here is the cheapest member of that family — the counterfactual memory
 * treatment effect (ConMem, arXiv 2610.33432) reduced to one number per candidate record, and
 * the leave-one-out screen of MeClear (arXiv 2609.09115) approximated by the same contrast:
 *
 *   treatmentEffect(c) = mean over training pairs of (success with c) - (success without c)
 *   harmRate(c)        = share of training pairs where without=1 and with=0
 *   decision(c)        = admit iff treatmentEffect > minTreatmentEffect and harmRate <= harmTolerance
 *
 * A candidate is admitted on its training contrast; its effect is then read on a held-out
 * contrast that never decided the decision. Three arms are compared on that held-out set:
 * `never` (the store is silent), `always` (every candidate is served, the status quo) and
 * `gate` (only admitted candidates are served). Six falsifiable verdicts follow from the
 * arithmetic, never from a hard-coded constant:
 *
 *   gateBeatsNever, gateBeatsAlways, harmDrops, helpPreserved, noHarmAdmitted, gateValid
 *
 * `gateValid` is true only when every one of the first five holds; a degraded fixture flips it.
 * The published ConMem / MeClear figures live in a reference field and never decide a verdict.
 * No model, embedding or network call is made: this audits the arbitration rule, not a live
 * memory system on any leaderboard.
 */
import { createHash } from 'node:crypto';

export const COUNTERFACTUAL_READ_GATE_SCHEMA = 'microglia.counterfactual-read-gate/1';
export const COUNTERFACTUAL_READ_GATE_METRIC = 'counterfactual-read-gate@cmte@fixture@1';

/** [success without the record, success when the record is served] */
export type Outcome = readonly [without: 0 | 1, served: 0 | 1];

export type ReadCandidate = {
  readonly id: string;
  readonly train: readonly Outcome[];
  readonly holdout: readonly Outcome[];
};

export type CounterfactualReadGateConfig = {
  readonly minTreatmentEffect: number;
  readonly harmTolerance: number;
  readonly preserveHelp: number;
};

export type CounterfactualReadGateInput = {
  readonly schema: string;
  readonly metric?: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly reference: {
    readonly note: string;
    readonly papers: readonly string[];
    readonly reported: Record<string, unknown>;
  };
  readonly config: CounterfactualReadGateConfig;
  readonly candidates: readonly ReadCandidate[];
};

export type CandidateReading = {
  readonly id: string;
  readonly trainPairs: number;
  readonly treatmentEffect: number;
  readonly helpRate: number;
  readonly harmRate: number;
  readonly decision: 'admit' | 'refuse';
};

export type ArmReading = {
  readonly pairs: number;
  readonly successes: number;
  readonly accuracy: number;
};

export type CounterfactualReadGateVerdict = {
  readonly gateBeatsNever: boolean;
  readonly gateBeatsAlways: boolean;
  readonly harmDrops: boolean;
  readonly helpPreserved: boolean;
  readonly noHarmAdmitted: boolean;
  readonly gateValid: boolean;
};

export type CounterfactualReadGateRecord = {
  readonly schema: string;
  readonly metric: string;
  readonly source: { readonly path: string; readonly sha256: string };
  readonly config: CounterfactualReadGateConfig;
  readonly candidates: readonly CandidateReading[];
  readonly arms: {
    readonly never: ArmReading;
    readonly always: ArmReading;
    readonly gate: ArmReading;
  };
  readonly totals: {
    readonly pairs: number;
    readonly alwaysHarm: number;
    readonly gateHarm: number;
    readonly alwaysHelp: number;
    readonly gateHelp: number;
    readonly preserveHelp: number;
  };
  readonly verdict: CounterfactualReadGateVerdict;
  readonly dimensions: readonly {
    readonly name: string;
    readonly status: 'comparable' | 'not-comparable';
    readonly reason: string;
  }[];
  readonly notes: readonly string[];
  readonly limitations: readonly string[];
};

export function sha256Hex(buffer: Buffer | string): string {
  return createHash('sha256').update(buffer).digest('hex');
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function rate(count: number, total: number): number {
  return round4(count / total);
}

function validateInput(input: CounterfactualReadGateInput): void {
  if (input.schema !== COUNTERFACTUAL_READ_GATE_SCHEMA) {
    throw new RangeError(`schema must be ${COUNTERFACTUAL_READ_GATE_SCHEMA}`);
  }
  if (input.candidates.length === 0) {
    throw new RangeError('candidates must not be empty');
  }
  for (const candidate of input.candidates) {
    if (candidate.train.length === 0) {
      throw new RangeError(`candidate ${candidate.id} has an empty training contrast`);
    }
    if (candidate.holdout.length === 0) {
      throw new RangeError(`candidate ${candidate.id} has an empty held-out contrast`);
    }
  }
}

function readCandidate(candidate: ReadCandidate, config: CounterfactualReadGateConfig): CandidateReading {
  let lift = 0;
  let help = 0;
  let harm = 0;
  for (const [without, withRecord] of candidate.train) {
    lift += withRecord - without;
    if (without === 0 && withRecord === 1) help += 1;
    if (without === 1 && withRecord === 0) harm += 1;
  }
  const pairs = candidate.train.length;
  const treatmentEffect = round4(lift / pairs);
  const harmRate = rate(harm, pairs);
  const decision: 'admit' | 'refuse' = treatmentEffect > config.minTreatmentEffect && harmRate <= config.harmTolerance
    ? 'admit'
    : 'refuse';
  return {
    id: candidate.id,
    trainPairs: pairs,
    treatmentEffect,
    helpRate: rate(help, pairs),
    harmRate,
    decision,
  };
}

export function buildCounterfactualReadGate(
  input: CounterfactualReadGateInput,
): CounterfactualReadGateRecord {
  validateInput(input);
  const config = input.config;
  const readings = input.candidates.map((candidate) => readCandidate(candidate, config));
  const byId = new Map(readings.map((reading) => [reading.id, reading]));

  let pairs = 0;
  let neverSuccesses = 0;
  let alwaysSuccesses = 0;
  let gateSuccesses = 0;
  let alwaysHarm = 0;
  let gateHarm = 0;
  let alwaysHelp = 0;
  let gateHelp = 0;

  for (const candidate of input.candidates) {
    const decision = byId.get(candidate.id)!.decision;
    for (const [without, withRecord] of candidate.holdout) {
      pairs += 1;
      neverSuccesses += without;
      alwaysSuccesses += withRecord;
      gateSuccesses += decision === 'admit' ? withRecord : without;
      const harmed = without === 1 && withRecord === 0;
      const helped = without === 0 && withRecord === 1;
      if (harmed) alwaysHarm += 1;
      if (helped) alwaysHelp += 1;
      if (decision === 'admit') {
        if (harmed) gateHarm += 1;
        if (helped) gateHelp += 1;
      }
    }
  }

  const never: ArmReading = { pairs, successes: neverSuccesses, accuracy: rate(neverSuccesses, pairs) };
  const always: ArmReading = { pairs, successes: alwaysSuccesses, accuracy: rate(alwaysSuccesses, pairs) };
  const gate: ArmReading = { pairs, successes: gateSuccesses, accuracy: rate(gateSuccesses, pairs) };

  const gateBeatsNever = gate.accuracy > never.accuracy;
  const gateBeatsAlways = gate.accuracy > always.accuracy;
  const harmDrops = gateHarm < alwaysHarm;
  const helpPreserved = gateHelp >= config.preserveHelp * alwaysHelp;
  const noHarmAdmitted = gateHarm === 0;
  const verdict: CounterfactualReadGateVerdict = {
    gateBeatsNever,
    gateBeatsAlways,
    harmDrops,
    helpPreserved,
    noHarmAdmitted,
    gateValid: gateBeatsNever && gateBeatsAlways && harmDrops && helpPreserved && noHarmAdmitted,
  };

  return {
    schema: COUNTERFACTUAL_READ_GATE_SCHEMA,
    metric: input.metric ?? COUNTERFACTUAL_READ_GATE_METRIC,
    source: { path: input.source.path, sha256: input.source.sha256 },
    config,
    candidates: readings,
    arms: { never, always, gate },
    totals: {
      pairs,
      alwaysHarm,
      gateHarm,
      alwaysHelp,
      gateHelp,
      preserveHelp: config.preserveHelp,
    },
    verdict,
    dimensions: [
      {
        name: 'within-fixture read-boundary arbitration',
        status: 'comparable',
        reason: 'All arms answer the same held-out pairs under one config from the same fixture bytes.',
      },
      {
        name: 'published ConMem / MeClear accuracies',
        status: 'not-comparable',
        reason: 'Reported paper numbers are reference only and never a verdict input.',
      },
      {
        name: 'leaderboard pass@k on a live memory system',
        status: 'not-comparable',
        reason: 'This audits the arbitration rule over committed contrasts, not a run on any leaderboard.',
      },
    ],
    notes: [
      'treatmentEffect = mean(with) - mean(without) over the training contrast of one candidate record.',
      'harmRate = share of training pairs where the record turns a success into a failure.',
      'decision = admit iff treatmentEffect > minTreatmentEffect and harmRate <= harmTolerance.',
      'The three arms are never, always and gate over the same held-out pairs; helpPreserved keeps at least preserveHelp of the always arm help.',
    ],
    limitations: [
      'Contrasts are deterministic teaching pairs, not a live ConMem or MeClear run.',
      'The published paper numbers are a reference field and are not remeasured here.',
      'No LLM, embedding or network call is made; the gate is arithmetic over the fixture.',
    ],
  };
}

export function checkCounterfactualReadGate(
  record: CounterfactualReadGateRecord,
  input: CounterfactualReadGateInput,
): void {
  if (record.schema !== input.schema) throw new RangeError('schema mismatch');
  if (record.source.sha256 !== input.source.sha256) throw new RangeError('source sha256 mismatch');
  if (!/^[0-9a-f]{64}$/.test(record.source.sha256)) throw new RangeError('source sha256 must be a sha256 hex digest');
  const expected = buildCounterfactualReadGate(input);
  if (JSON.stringify(record) !== JSON.stringify(expected)) throw new RangeError('record drifted from inputs');
}

export function counterfactualReadGateLines(record: CounterfactualReadGateRecord): string[] {
  const v = record.verdict;
  const t = record.totals;
  const flag = (value: boolean): string => (value ? 'true' : 'false');
  const admitted = record.candidates.filter((c) => c.decision === 'admit').map((c) => c.id);
  return [
    `metric: ${record.metric}`,
    `candidates: ${record.candidates.length} (admitted: ${admitted.length === 0 ? 'none' : admitted.join(', ')})`,
    `never accuracy: ${record.arms.never.accuracy} (${record.arms.never.successes}/${record.arms.never.pairs})`,
    `always accuracy: ${record.arms.always.accuracy} (${record.arms.always.successes}/${record.arms.always.pairs})`,
    `gate accuracy: ${record.arms.gate.accuracy} (${record.arms.gate.successes}/${record.arms.gate.pairs})`,
    `harm: always ${t.alwaysHarm} -> gate ${t.gateHarm}`,
    `help: always ${t.alwaysHelp} -> gate ${t.gateHelp} (min share ${t.preserveHelp})`,
    `gate beats never: ${flag(v.gateBeatsNever)}`,
    `gate beats always: ${flag(v.gateBeatsAlways)}`,
    `harm drops: ${flag(v.harmDrops)}`,
    `help preserved: ${flag(v.helpPreserved)}`,
    `no harm admitted: ${flag(v.noHarmAdmitted)}`,
    `gate valid: ${v.gateValid ? 'true' : 'FALSIFIED'}`,
  ];
}
