/**
 * Gates V52–V56: the fail-closed certifiers of an evolved evaluator.
 *
 * Each gate reads the evidence bundle (`EvaluatorEvidence`) and states, in one sentence, what has
 * to be true for the reading to count. An arm with no evolution evidence omits these gates
 * entirely (returns an empty list) rather than reporting them green. The checks are defensive:
 * evidence supplied through a cast missing a record fails the gate with a written reason, never
 * throws and never passes vacuously.
 */
import type { ValidityGate } from '../protocol/gates.js';
import { evaluatorDigest, validateEvaluatorProgram } from '../protocol/evaluator-program.js';
import {
  alphaSpendZ,
  EVALUATOR_GATE_IDS,
  isEvidenceId,
  isEvidenceRecord,
  type EvaluatorEvidence,
  type ValidateRecord,
} from '../protocol/evaluator-trace.js';
import { splitOverlap } from './verify.js';

function result(id: string, criterion: string, actual: string, pass: boolean): ValidityGate {
  return { id, criterion, actual, pass, blocking: true };
}

/**
 * The five evaluator gates for one evidence bundle, or an empty list when the arm ran no
 * evolution stage. Callers pass the result into the protocol gate set (it is sorted into
 * publication order by id).
 */
export function evaluatorGateList(evidence: EvaluatorEvidence | undefined): readonly ValidityGate[] {
  if (evidence === undefined) return [];
  const gates: ValidityGate[] = [];

  const validated = validateEvaluatorProgram(evidence.program);
  const recomputed = validated.ok ? evaluatorDigest(validated.program) : '';
  const recorded = typeof evidence.digest === 'string' ? evidence.digest : 'missing';
  gates.push(
    result(
      EVALUATOR_GATE_IDS.programValid,
      'the evolved evaluator program validates and its recorded digest is the digest of that program',
      validated.ok
        ? `program ${validated.program.id}: digest ${recomputed}, recorded ${recorded}`
        : `invalid program: ${validated.issues.join('; ')}`,
      validated.ok && recomputed === recorded,
    ),
  );

  const accepted = Array.isArray(evidence.accepted) ? evidence.accepted : [];
  const mProblems: string[] = [];
  if (accepted.length === 0) mProblems.push('no accepted edit carries M and G evidence');
  const checkDigest = evidence.splits?.check?.digest;
  for (let index = 0; index < accepted.length; index += 1) {
    const entry = accepted[index] as
      | { readonly m?: unknown; readonly g?: unknown }
      | undefined;
    const m = isEvidenceRecord(entry?.m) ? entry.m : undefined;
    const g = isEvidenceRecord(entry?.g) ? entry.g : undefined;
    if (m === undefined || m.kind !== 'M' || m.implemented !== true) {
      mProblems.push(`accepted[${index}] lacks a passing M record`);
    } else {
      if (!Array.isArray(m.refs) || m.refs.length === 0) {
        mProblems.push(`accepted[${index}] M record has no evidence reference`);
      }
      if (m.beforeDigest === m.afterDigest) {
        mProblems.push(`accepted[${index}] M record shows no program change`);
      }
    }
    if (g === undefined || g.kind !== 'G' || g.passed !== true) {
      mProblems.push(`accepted[${index}] lacks a passing G record`);
    } else {
      if (!Array.isArray(g.refs) || g.refs.length === 0) {
        mProblems.push(`accepted[${index}] G record has no evidence reference`);
      }
      if (g.split !== 'CHECK') {
        mProblems.push(`accepted[${index}] G record was computed on ${String(g.split)}, not CHECK`);
      }
      if (g.splitDigest !== checkDigest) {
        mProblems.push(`accepted[${index}] G record does not match the CHECK split digest`);
      }
      if (m !== undefined && m.afterDigest !== g.afterDigest) {
        mProblems.push(`accepted[${index}] M and G records describe different produced programs`);
      }
    }
  }
  gates.push(
    result(
      EVALUATOR_GATE_IDS.mgSeparated,
      'every accepted evaluator edit has separate M and G records, each with a reference, and G was computed on CHECK',
      mProblems.length === 0
        ? `${String(accepted.length)} accepted edit(s): M and G separated and addressed`
        : mProblems.join('; '),
      mProblems.length === 0,
    ),
  );

  const confirmProblems: string[] = [];
  const splits = evidence.splits;
  const shaped =
    splits !== undefined &&
    Array.isArray(splits.fit?.ids) &&
    Array.isArray(splits.check?.ids) &&
    Array.isArray(splits.confirm?.ids);
  const overlap = shaped ? splitOverlap(splits) : ['malformed'];
  if (overlap.length > 0) confirmProblems.push(`splits overlap on ${overlap.join(', ')}`);
  if (accepted.length === 0) confirmProblems.push('no accepted edit has a held-out validation');
  const confirmDigest = splits?.confirm?.digest;
  for (let index = 0; index < accepted.length; index += 1) {
    const entry = accepted[index] as { readonly validation?: unknown } | undefined;
    const v = isEvidenceRecord(entry?.validation) ? (entry.validation as Partial<ValidateRecord>) : undefined;
    if (v === undefined || v.kind !== 'validate') {
      confirmProblems.push(`accepted[${index}] has no validate(k) record`);
      continue;
    }
    if (v.split !== 'CONFIRM') {
      confirmProblems.push(`accepted[${index}] was validated on ${String(v.split)}, not CONFIRM`);
    }
    if (v.splitDigest !== confirmDigest) {
      confirmProblems.push(`accepted[${index}] validation does not match the CONFIRM split digest`);
    }
    if (!Number.isInteger(v.k) || (v.k as number) < 1) {
      confirmProblems.push(`accepted[${index}] has an invalid k`);
    } else if (
      typeof v.confirmN !== 'number' ||
      typeof v.minPerSelection !== 'number' ||
      v.confirmN < (v.k as number) * v.minPerSelection
    ) {
      confirmProblems.push(`accepted[${index}] CONFIRM holds too few pairs for k selections`);
    }
    if (v.passed !== true) {
      confirmProblems.push(`accepted[${index}] validation did not pass`);
    }
    if (typeof v.z !== 'number' || typeof v.zK !== 'number' || v.z < v.zK) {
      confirmProblems.push(`accepted[${index}] z did not reach z_k`);
    }
    try {
      const spending = alphaSpendZ(v.k as number, v.alpha as number);
      if (typeof v.zK !== 'number' || v.zK < spending) {
        confirmProblems.push(`accepted[${index}] z_k is looser than alpha spending allows`);
      }
    } catch {
      confirmProblems.push(`accepted[${index}] alpha-spending threshold is not computable`);
    }
  }
  gates.push(
    result(
      EVALUATOR_GATE_IDS.confirmHeldout,
      'every accepted evaluator edit passed the k-th alpha-spending threshold on a disjoint CONFIRM split',
      confirmProblems.length === 0
        ? `${String(accepted.length)} accepted edit(s) validated on disjoint CONFIRM pairs`
        : confirmProblems.join('; '),
      confirmProblems.length === 0,
    ),
  );

  const retired = Array.isArray(evidence.retired) ? evidence.retired : [];
  const liveFields = new Set<string>();
  const liveRules = new Set<string>();
  const program = evidence.program;
  if (isEvidenceRecord(program)) {
    if (Array.isArray(program.sheet)) {
      for (const field of program.sheet) {
        if (isEvidenceRecord(field) && typeof field.id === 'string') liveFields.add(field.id);
      }
    }
    if (Array.isArray(program.groups)) {
      for (const group of program.groups) {
        if (!isEvidenceRecord(group) || !Array.isArray(group.fields)) continue;
        for (const field of group.fields) {
          if (isEvidenceRecord(field) && typeof field.id === 'string') liveFields.add(field.id);
        }
      }
    }
    if (Array.isArray(program.rules)) {
      for (const rule of program.rules) {
        if (isEvidenceRecord(rule) && typeof rule.field === 'string') liveRules.add(rule.field);
      }
    }
  }
  const retiredProblems: string[] = [];
  for (const entry of retired) {
    if (!isEvidenceRecord(entry) || !isEvidenceId(entry.id) || !isEvidenceId(entry.reason, 500)) {
      retiredProblems.push('a retirement record lacks an id or a reason');
      continue;
    }
    if (liveFields.has(entry.id) || liveRules.has(entry.id)) {
      retiredProblems.push(`retired id ${entry.id} is still live`);
    }
  }
  const recordedRetired = new Set(
    retired
      .filter(isEvidenceRecord)
      .map((entry) => (typeof entry.id === 'string' ? entry.id : ''))
      .filter((id) => id.length > 0),
  );
  if (isEvidenceRecord(program) && Array.isArray(program.retired)) {
    for (const entry of program.retired) {
      if (isEvidenceRecord(entry) && typeof entry.id === 'string' && !recordedRetired.has(entry.id)) {
        retiredProblems.push(`program retirement ${entry.id} is missing from the evidence ledger`);
      }
    }
  }
  gates.push(
    result(
      EVALUATOR_GATE_IDS.retirementComplete,
      'every retired field carries a reason and none is still live in the program',
      retiredProblems.length === 0
        ? `${String(retired.length)} retirement(s), none live`
        : retiredProblems.join('; '),
      retiredProblems.length === 0,
    ),
  );

  const budget = isEvidenceRecord(evidence.budget) ? evidence.budget : undefined;
  let budgetPass = false;
  let budgetReading = 'budget record is missing';
  if (
    budget !== undefined &&
    Number.isInteger(budget.maxCalls) &&
    Number.isInteger(budget.calls) &&
    Number.isInteger(budget.prefilterHits) &&
    (budget.maxCalls as number) >= 1 &&
    (budget.calls as number) >= 0 &&
    (budget.prefilterHits as number) >= 0
  ) {
    const maxCalls = budget.maxCalls as number;
    const calls = budget.calls as number;
    const stopped = budget.stopped === true;
    budgetPass = calls <= maxCalls && (calls < maxCalls || stopped);
    const stopNote = calls >= maxCalls && !stopped ? ' (exhausted without a recorded stop)' : '';
    budgetReading = `${String(calls)}/${String(maxCalls)} call(s), ${String(budget.prefilterHits)} prefilter hit(s), stopped=${String(stopped)}${stopNote}`;
  }
  gates.push(
    result(
      EVALUATOR_GATE_IDS.costBudget,
      'measured calls and prefilter hits are recorded against a declared budget, and exhaustion is recorded as a stop',
      budgetReading,
      budgetPass,
    ),
  );

  return gates;
}
