/**
 * Verification: the implementation check (M), the effectiveness check (G) and the held-out
 * `validate(k)`.
 *
 * A proposal loop that trusts its own rationale is a loop that can drift; these functions are the
 * deterministic referees between a declared edit and a program on disk. M re-applies the declared
 * edit to the before-program and compares canonical digests, so a no-op or partial edit cannot pass
 * even if it would have helped. G compares before and after on the CHECK split with an exact sign
 * test, requires positive net gain and refuses any declared slice with a significant regression.
 * `validateCandidate` then applies the k-th alpha-spending threshold on the disjoint CONFIRM split,
 * refusing a candidate that only survived because it was looked at k times.
 *
 * Everything here is pure: pairs and observations in, records out; no clock, no model, no storage.
 */
import { MicrogliaError } from '../protocol/errors.js';
import { hashJson, hashText } from '../protocol/hash.js';
import {
  evaluatorDigest,
  validateEvaluatorProgram,
  type EvaluatorProgram,
  type EvaluatorRule,
} from '../protocol/evaluator-program.js';
import type { PreferencePair } from '../protocol/preference.js';
import {
  alphaSpendZ,
  signTestOneSidedP,
  signTestZ,
  EVALUATOR_SPLITS_SCHEMA,
  type DeclaredEdit,
  type EditApplication,
  type EvaluatorEvidenceRef,
  type GRecord,
  type MRecord,
  type SliceResult,
  type SplitAssignment,
  type SplitRecord,
  type ValidateRecord,
} from '../protocol/evaluator-trace.js';
import { compareCandidates, scoreEvaluatorProgram, type CandidateObservation } from './score.js';

export type PairVerdict = 'correct' | 'wrong' | 'abstain';

function configError(message: string): never {
  throw new MicrogliaError('MG_E_CONFIG', message);
}

function uniqueRuleIndex(program: EvaluatorProgram, field: string): number | string {
  const indices = program.rules
    .map((rule, index) => (rule.field === field ? index : -1))
    .filter((index) => index >= 0);
  if (indices.length !== 1) {
    return `field ${field} must have exactly one rule, found ${indices.length}`;
  }
  return indices[0] as number;
}

/**
 * Apply a declared edit to a validated program, deterministically.
 *
 * Each edit kind names its target exactly; an ambiguous target (two rules on one field), an
 * unknown field or group, or a result that fails the program validator is refused with a written
 * reason rather than coerced. The returned program is re-validated so callers never hold a program
 * the scorer would reject.
 */
export function applyDeclaredEdit(program: EvaluatorProgram, edit: DeclaredEdit): EditApplication {
  const base = validateEvaluatorProgram(program);
  if (!base.ok) return { ok: false, detail: `base program is invalid: ${base.issues.join('; ')}` };
  const current = base.program;
  let next: EvaluatorProgram;
  switch (edit.kind) {
    case 'change-utility': {
      const index = uniqueRuleIndex(current, edit.field);
      if (typeof index === 'string') return { ok: false, detail: index };
      const rule = current.rules[index] as EvaluatorRule;
      const utilities = { ...rule.utilities, [edit.value]: edit.utility };
      next = {
        ...current,
        rules: current.rules.map((entry, at) => (at === index ? { ...entry, utilities } : entry)),
      };
      break;
    }
    case 'add-rule': {
      next = { ...current, rules: [...current.rules, edit.rule] };
      break;
    }
    case 'add-field': {
      if (!current.groups.some((group) => group.id === edit.group)) {
        return { ok: false, detail: `group ${edit.group} is not declared` };
      }
      next = {
        ...current,
        groups: current.groups.map((group) =>
          group.id === edit.group ? { ...group, fields: [...group.fields, edit.field] } : group,
        ),
        rules: [...current.rules, edit.rule],
      };
      break;
    }
    case 'retire': {
      const live = current.groups.some((group) => group.fields.some((field) => field.id === edit.id));
      if (!live) return { ok: false, detail: `field ${edit.id} is not live` };
      next = {
        ...current,
        groups: current.groups.map((group) => ({
          ...group,
          fields: group.fields.filter((field) => field.id !== edit.id),
        })),
        rules: current.rules.filter((rule) => rule.field !== edit.id),
        retired: [...current.retired, { id: edit.id, kind: 'field', reason: edit.reason }],
      };
      break;
    }
    case 'fix': {
      const index = uniqueRuleIndex(current, edit.field);
      if (typeof index === 'string') return { ok: false, detail: index };
      next = {
        ...current,
        rules: current.rules.map((entry, at) =>
          at === index
            ? {
                ...entry,
                utilities: edit.utilities,
                ...(edit.tier === undefined ? {} : { tier: edit.tier }),
              }
            : entry,
        ),
      };
      break;
    }
  }
  const validated = validateEvaluatorProgram(next);
  if (!validated.ok) return { ok: false, detail: validated.issues.join('; ') };
  return { ok: true, program: validated.program };
}

/**
 * The implementation check: did the produced program implement exactly what the edit declared?
 *
 * Re-applies the declared edit to `before` and compares the canonical digest to the produced
 * program. A no-op edit (same digest before and after) fails: a proposal that changes nothing is
 * not an implementation of an edit, even if its rationale reads well.
 */
export function checkImplementation(
  before: EvaluatorProgram,
  produced: EvaluatorProgram,
  edit: DeclaredEdit,
): MRecord {
  const beforeValid = validateEvaluatorProgram(before);
  const producedValid = validateEvaluatorProgram(produced);
  const beforeDigest = beforeValid.ok ? evaluatorDigest(beforeValid.program) : '';
  const afterDigest = producedValid.ok ? evaluatorDigest(producedValid.program) : '';
  const refs: EvaluatorEvidenceRef[] = [
    { split: 'PROGRAM', id: before.id, digest: beforeDigest },
    { split: 'PROGRAM', id: produced.id, digest: afterDigest },
  ];
  if (!beforeValid.ok) {
    return {
      kind: 'M',
      edit,
      beforeDigest,
      afterDigest,
      implemented: false,
      detail: `before program is invalid: ${beforeValid.issues.join('; ')}`,
      refs,
    };
  }
  if (!producedValid.ok) {
    return {
      kind: 'M',
      edit,
      beforeDigest,
      afterDigest,
      implemented: false,
      detail: `produced program is invalid: ${producedValid.issues.join('; ')}`,
      refs,
    };
  }
  const applied = applyDeclaredEdit(beforeValid.program, edit);
  if (!applied.ok) {
    return {
      kind: 'M',
      edit,
      beforeDigest,
      afterDigest,
      implemented: false,
      detail: `declared edit does not apply: ${applied.detail}`,
      refs,
    };
  }
  const expectedDigest = evaluatorDigest(applied.program);
  if (expectedDigest !== afterDigest) {
    return {
      kind: 'M',
      edit,
      beforeDigest,
      afterDigest,
      implemented: false,
      detail: `declared edit yields ${expectedDigest}, produced program is ${afterDigest}`,
      refs,
    };
  }
  if (expectedDigest === beforeDigest) {
    return {
      kind: 'M',
      edit,
      beforeDigest,
      afterDigest,
      implemented: false,
      detail: 'declared edit leaves the program unchanged',
      refs,
    };
  }
  return {
    kind: 'M',
    edit,
    beforeDigest,
    afterDigest,
    implemented: true,
    detail: `declared ${edit.kind} edit reproduces the produced digest ${afterDigest}`,
    refs,
  };
}

/** The canonical digest of one split assignment, independent of the order the ids were listed in. */
export function splitDigestOf(split: 'FIT' | 'CHECK' | 'CONFIRM', ids: readonly string[], seed: number): string {
  return hashJson(['split', split, seed, [...ids].sort()]);
}

function assignment(
  split: 'FIT' | 'CHECK' | 'CONFIRM',
  ids: readonly string[],
  seed: number,
): SplitAssignment {
  return {
    split,
    ids: [...ids].sort(),
    digest: splitDigestOf(split, ids, seed),
  };
}

function readSplitSize(name: string, value: number): number {
  if (!Number.isInteger(value) || value < 0) configError(`split ${name} must be a non-negative integer`);
  return value;
}

/**
 * Assign pairs to disjoint FIT / CHECK / CONFIRM splits by seeded hash.
 *
 * Sizes are exact counts rather than fractions: the caller decides how many pairs each stage gets
 * and the remainder stays unused, so a small pool cannot silently round a split to zero. Order is
 * `hashText('split:<seed>:<pairId>')` then pairId, never input order, so reversing the input array
 * produces the same split. Duplicate pair ids and over-allocation are refused.
 */
export function splitPairs(
  pairs: readonly PreferencePair[],
  sizes: { readonly fit: number; readonly check: number; readonly confirm: number },
  seed: number,
): SplitRecord {
  if (typeof seed !== 'number' || !Number.isFinite(seed)) configError('split seed must be a finite number');
  const fitSize = readSplitSize('fit', sizes.fit);
  const checkSize = readSplitSize('check', sizes.check);
  const confirmSize = readSplitSize('confirm', sizes.confirm);
  const requested = fitSize + checkSize + confirmSize;
  if (requested > pairs.length) {
    configError(`splits request ${requested} pairs but only ${pairs.length} are available`);
  }
  const seen = new Set<string>();
  for (const pair of pairs) {
    if (seen.has(pair.pairId)) configError(`duplicate pairId ${pair.pairId} cannot be split`);
    seen.add(pair.pairId);
  }
  const orderOf = (pair: PreferencePair): string =>
    `${hashText(`split:${seed}:${pair.pairId}`)}:${pair.pairId}`;
  const ordered = [...pairs].sort((left, right) => orderOf(left).localeCompare(orderOf(right)));
  const fit = ordered.slice(0, fitSize).map((pair) => pair.pairId);
  const check = ordered.slice(fitSize, fitSize + checkSize).map((pair) => pair.pairId);
  const confirm = ordered.slice(fitSize + checkSize, requested).map((pair) => pair.pairId);
  return {
    schema: EVALUATOR_SPLITS_SCHEMA,
    seed,
    fit: assignment('FIT', fit, seed),
    check: assignment('CHECK', check, seed),
    confirm: assignment('CONFIRM', confirm, seed),
    unused: pairs.length - requested,
  };
}

/** Pair ids appearing in more than one split; empty when the split record is disjoint. */
export function splitOverlap(record: SplitRecord): readonly string[] {
  const seen = new Set<string>();
  const overlap = new Set<string>();
  for (const part of [record.fit, record.check, record.confirm]) {
    for (const id of part.ids) {
      if (seen.has(id)) overlap.add(id);
      else seen.add(id);
    }
  }
  return [...overlap].sort();
}

function observationsForPair(
  pair: PreferencePair,
  observations: ReadonlyMap<string, readonly CandidateObservation[]>,
): readonly [CandidateObservation, CandidateObservation] | undefined {
  const pool = observations.get(pair.pairId);
  if (pool === undefined) return undefined;
  const first = pool.find((entry) => entry.candidate === pair.a);
  const second = pool.find((entry) => entry.candidate === pair.b);
  if (first === undefined || second === undefined) return undefined;
  return [first, second];
}

/**
 * Project cached candidate observations onto the fields the program declares.
 *
 * A pool of observations is collected once and then judged by several programs — a candidate
 * program may add a field whose values were pre-collected, or retire one whose values remain in
 * the pool. Projecting here keeps the scorer itself strict (an undeclared field handed directly to
 * `scoreEvaluatorProgram` still fails) while letting a pair be judged across program versions.
 */
function projectObservations(program: EvaluatorProgram, candidate: CandidateObservation): CandidateObservation {
  const declared = new Set<string>();
  const groups = Array.isArray(program.groups) ? program.groups : [];
  for (const group of groups) {
    if (Array.isArray(group.fields)) {
      for (const field of group.fields) declared.add(field.id);
    }
  }
  return {
    ...candidate,
    observations: candidate.observations.filter((entry) => declared.has(entry.field)),
  };
}

/**
 * The program's verdict on one pair: correct, wrong, or abstain when the pair has no decisive
 * label or its observations are incomplete. A malformed value for a declared field or an invalid
 * program is refused with its named code rather than scored as an abstention.
 */
export function judgePair(
  program: EvaluatorProgram,
  pair: PreferencePair,
  observations: ReadonlyMap<string, readonly CandidateObservation[]>,
  tieTolerance = 0,
): PairVerdict {
  if (pair.outcome !== 'a' && pair.outcome !== 'b') return 'abstain';
  const two = observationsForPair(pair, observations);
  if (two === undefined) return 'abstain';
  const scored = scoreEvaluatorProgram(program, [
    projectObservations(program, two[0]),
    projectObservations(program, two[1]),
  ]);
  if (!scored.ok) throw new MicrogliaError(scored.code, scored.detail);
  const comparison = compareCandidates(scored.scores, tieTolerance);
  const expected = pair.outcome === 'a' ? pair.a : pair.b;
  return comparison.winner === expected ? 'correct' : 'wrong';
}

export interface PairMoves {
  readonly total: number;
  readonly improved: number;
  readonly regressed: number;
  readonly moved: number;
}

function readTieTolerance(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    configError('tieTolerance must be a finite number >= 0');
  }
  return value;
}

function readAlpha(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value >= 1) {
    configError('alpha must be strictly between 0 and 1');
  }
  return value;
}

/** Count pairs where the candidate fixed a wrong verdict (`improved`) or broke a correct one (`regressed`). */
export function pairMoves(
  before: EvaluatorProgram,
  after: EvaluatorProgram,
  pairs: readonly PreferencePair[],
  observations: ReadonlyMap<string, readonly CandidateObservation[]>,
  tieTolerance = 0,
): PairMoves {
  readTieTolerance(tieTolerance);
  let total = 0;
  let improved = 0;
  let regressed = 0;
  for (const pair of pairs) {
    const beforeVerdict = judgePair(before, pair, observations, tieTolerance);
    if (beforeVerdict === 'abstain') continue;
    const afterVerdict = judgePair(after, pair, observations, tieTolerance);
    total += 1;
    if (beforeVerdict === 'wrong' && afterVerdict === 'correct') improved += 1;
    if (beforeVerdict === 'correct' && afterVerdict === 'wrong') regressed += 1;
  }
  return { total, improved, regressed, moved: improved + regressed };
}

export interface SliceSpec {
  readonly id: string;
  readonly task?: string;
  readonly criterion?: string;
}

export interface EffectivenessInput {
  readonly before: EvaluatorProgram;
  readonly after: EvaluatorProgram;
  readonly pairs: readonly PreferencePair[];
  readonly observations: ReadonlyMap<string, readonly CandidateObservation[]>;
  readonly splitDigest: string;
  readonly slices?: readonly SliceSpec[];
  readonly alpha?: number;
  readonly minMoved?: number;
  readonly tieTolerance?: number;
}

function readMinMoved(value: number): number {
  if (!Number.isInteger(value) || value < 0) configError('minMoved must be a non-negative integer');
  return value;
}

function sliceMatches(spec: SliceSpec, pair: PreferencePair): boolean {
  if (spec.task !== undefined && pair.task !== spec.task) return false;
  if (spec.criterion !== undefined && pair.criterion !== spec.criterion) return false;
  return true;
}

/**
 * The effectiveness check on the CHECK split: exact sign test, positive net gain, and no declared
 * slice with a statistically significant regression. A slice is declared as a task and/or
 * criterion filter; a slice with a negative delta whose regression is not significant is reported
 * but does not fail the gate, because a small dip inside noise is not collateral harm the test can
 * establish.
 */
export function checkEffectiveness(input: EffectivenessInput): GRecord {
  const alpha = readAlpha(input.alpha ?? 0.05);
  const minMoved = readMinMoved(input.minMoved ?? 1);
  const tieTolerance = readTieTolerance(input.tieTolerance ?? 0);
  const beforeDigest = evaluatorDigest(input.before);
  const afterDigest = evaluatorDigest(input.after);
  const moves = pairMoves(input.before, input.after, input.pairs, input.observations, tieTolerance);
  const gain = moves.total === 0 ? 0 : (moves.improved - moves.regressed) / moves.total;
  const signP = signTestOneSidedP(moves.improved, moves.regressed);
  const slices: SliceResult[] = [];
  const sliceSpecs = input.slices ?? [];
  const seenSlices = new Set<string>();
  for (const spec of sliceSpecs) {
    if (seenSlices.has(spec.id)) configError(`slice ${spec.id} is declared twice`);
    seenSlices.add(spec.id);
    const matching = input.pairs.filter((pair) => sliceMatches(spec, pair));
    const sliceMoves = pairMoves(input.before, input.after, matching, input.observations, tieTolerance);
    const delta =
      sliceMoves.total === 0 ? 0 : (sliceMoves.improved - sliceMoves.regressed) / sliceMoves.total;
    const harmed =
      delta < 0 && signTestOneSidedP(sliceMoves.regressed, sliceMoves.improved) <= alpha;
    const refs: EvaluatorEvidenceRef[] = matching.map((pair) => ({ split: 'CHECK', id: pair.pairId }));
    slices.push({
      slice: spec.id,
      total: sliceMoves.total,
      improved: sliceMoves.improved,
      regressed: sliceMoves.regressed,
      delta,
      harmed,
      refs,
    });
  }
  const harmedSlices = slices.filter((slice) => slice.harmed).map((slice) => slice.slice);
  const passed =
    moves.total > 0 &&
    moves.moved >= minMoved &&
    moves.improved > moves.regressed &&
    signP <= alpha &&
    harmedSlices.length === 0;
  const detail =
    `CHECK ${moves.improved} improved / ${moves.regressed} regressed of ${moves.total} ` +
    `(gain ${gain.toFixed(4)}, sign p ${signP.toFixed(4)}, alpha ${alpha}, minMoved ${minMoved}, ` +
    `harmed slices ${harmedSlices.length === 0 ? 'none' : harmedSlices.join(', ')})`;
  return {
    kind: 'G',
    split: 'CHECK',
    splitDigest: input.splitDigest,
    beforeDigest,
    afterDigest,
    total: moves.total,
    moved: moves.moved,
    improved: moves.improved,
    regressed: moves.regressed,
    gain,
    signP,
    slices,
    passed,
    detail,
    refs: [{ split: 'CHECK', id: 'CHECK', digest: input.splitDigest }],
  };
}

export interface ValidationInput {
  readonly before: EvaluatorProgram;
  readonly after: EvaluatorProgram;
  readonly pairs: readonly PreferencePair[];
  readonly observations: ReadonlyMap<string, readonly CandidateObservation[]>;
  readonly splitDigest: string;
  readonly k: number;
  readonly alpha?: number;
  readonly thresholdFloor?: number;
  readonly minPerSelection?: number;
  readonly tieTolerance?: number;
}

function readMinPerSelection(value: number): number {
  if (!Number.isInteger(value) || value < 1) configError('minPerSelection must be an integer >= 1');
  return value;
}

/**
 * Held-out validation with the k-th selection threshold.
 *
 * The z statistic of the sign test on CONFIRM must reach `max(z_k, thresholdFloor)`, where `z_k`
 * is the alpha-spending threshold for the k-th selection. The check fails closed when the CONFIRM
 * split holds fewer than `k * minPerSelection` pairs, when the candidate does not improve more
 * pairs than it breaks, or when the threshold is not reached.
 */
export function validateCandidate(input: ValidationInput): ValidateRecord {
  if (!Number.isInteger(input.k) || input.k < 1) configError('k must be an integer >= 1');
  const alpha = readAlpha(input.alpha ?? 0.05);
  const minPerSelection = readMinPerSelection(input.minPerSelection ?? 1);
  const tieTolerance = readTieTolerance(input.tieTolerance ?? 0);
  if (
    input.thresholdFloor !== undefined &&
    (typeof input.thresholdFloor !== 'number' || !Number.isFinite(input.thresholdFloor))
  ) {
    configError('thresholdFloor must be a finite number when present');
  }
  const beforeDigest = evaluatorDigest(input.before);
  const afterDigest = evaluatorDigest(input.after);
  const confirmN = input.pairs.length;
  const required = input.k * minPerSelection;
  const moves = pairMoves(input.before, input.after, input.pairs, input.observations, tieTolerance);
  const z = signTestZ(moves.improved, moves.regressed);
  const spending = alphaSpendZ(input.k, alpha);
  const zK = input.thresholdFloor === undefined ? spending : Math.max(spending, input.thresholdFloor);
  const enoughPairs = confirmN >= required;
  const direction = moves.improved > moves.regressed;
  const significant = z >= zK;
  const passed = enoughPairs && direction && significant;
  const detail =
    `CONFIRM k=${input.k}: ${moves.improved} improved / ${moves.regressed} regressed of ${confirmN} ` +
    `(required >= ${required}), z ${z.toFixed(4)} vs z_k ${zK.toFixed(4)}, ` +
    `${passed ? 'passed' : !enoughPairs ? 'refused: insufficient CONFIRM pairs' : !direction ? 'refused: no positive gain' : 'refused: threshold not reached'}`;
  return {
    kind: 'validate',
    split: 'CONFIRM',
    splitDigest: input.splitDigest,
    beforeDigest,
    afterDigest,
    k: input.k,
    alpha,
    zK,
    z,
    confirmN,
    minPerSelection,
    moved: moves.moved,
    improved: moves.improved,
    regressed: moves.regressed,
    passed,
    detail,
    refs: [{ split: 'CONFIRM', id: 'CONFIRM', digest: input.splitDigest }],
  };
}
