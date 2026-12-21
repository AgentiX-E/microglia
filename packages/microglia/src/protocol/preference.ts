/**
 * Preference pairs and the annotation protocol, as data and pure functions.
 *
 * A preference is the only product feedback kind that carries a comparison rather than a verdict:
 * "run A was chosen over run B". Today the capture surface validates one (`capture/normalize.ts`)
 * and then drops it, because nothing downstream consumes a pair. This module is the contract that
 * consumer needs — a deterministic pair identity, a position swap that flips the labels, a blinded
 * presentation order that hides which candidate was A, and an annotation resolver that never turns
 * a two-rater disagreement into a majority vote without a third adjudicator.
 *
 * Everything here is a pure function over plain data with seeded choices, so the same seed yields
 * the same presentation and the same sample on every machine. No clock, no randomness source, no
 * storage: a host runs the annotation UI and persists the result however it likes.
 */
import { MicrogliaError } from './errors.js';
import { redact } from './guard.js';
import { hashJson, hashText } from './hash.js';

export const PREFERENCE_PAIR_SCHEMA = 'microglia.preference-pair/1' as const;

export type PreferenceOutcome = 'a' | 'b' | 'tie' | 'abstain';
export type RaterChoice = 'a' | 'b' | 'tie';

export interface RaterAnnotation {
  readonly rater: string;
  readonly choice: RaterChoice;
  readonly at: number;
}

export interface PreferenceAdjudication {
  readonly rater: string;
  readonly choice: 'a' | 'b';
  readonly at: number;
  readonly reason?: string;
}

export interface PreferencePair {
  readonly schema: typeof PREFERENCE_PAIR_SCHEMA;
  readonly pairId: string;
  readonly task: string;
  readonly a: string;
  readonly b: string;
  readonly outcome: PreferenceOutcome;
  readonly criterion?: string;
  readonly group?: string;
  readonly annotators?: readonly RaterAnnotation[];
  readonly adjudicator?: PreferenceAdjudication;
}

export type AnnotationRule = 'unanimous' | 'adjudicated' | 'abstain';

export interface AnnotationResolution {
  readonly outcome: PreferenceOutcome;
  readonly rule: AnnotationRule;
}

export interface BlindPresentation {
  readonly left: string;
  readonly right: string;
  /** `true` when `left` is the pair's original `b`, so a slot choice can be mapped back to `a`/`b`. */
  readonly swapped: boolean;
}

const MAX_ID = 128;
const MAX_CRITERION = 120;
const MAX_REASON = 200;

function invalid(message: string, details: Readonly<Record<string, unknown>> = {}): never {
  throw new MicrogliaError('MG_E_INVALID_SIGNAL', message, details);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, what: string, max = MAX_ID): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    invalid(`${what} must be a non-empty string of at most ${max} characters`);
  }
  return value;
}

function requireFinite(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    invalid(`${what} must be a finite number`);
  }
  return value;
}

function cleanCriterion(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') invalid('criterion must be a string when present');
  const cleaned = redact(value).text.trim();
  if (cleaned.length === 0) return undefined;
  if (cleaned.length > MAX_CRITERION) {
    invalid(`criterion must be at most ${MAX_CRITERION} characters`);
  }
  return cleaned;
}

function readAnnotation(raw: unknown, what: string): RaterAnnotation {
  if (!isRecord(raw)) invalid(`${what} must be an object`);
  const rater = requireString(raw.rater, `${what}.rater`);
  if (raw.choice !== 'a' && raw.choice !== 'b' && raw.choice !== 'tie') {
    invalid(`${what}.choice must be a, b or tie`);
  }
  const at = requireFinite(raw.at, `${what}.at`);
  return { rater, choice: raw.choice, at };
}

function readAdjudication(raw: unknown, what: string): PreferenceAdjudication {
  if (!isRecord(raw)) invalid(`${what} must be an object`);
  const rater = requireString(raw.rater, `${what}.rater`);
  if (raw.choice !== 'a' && raw.choice !== 'b') {
    invalid(`${what}.choice must be a or b`);
  }
  const at = requireFinite(raw.at, `${what}.at`);
  if (raw.reason !== undefined && typeof raw.reason !== 'string') {
    invalid(`${what}.reason must be a string when present`);
  }
  const reason = raw.reason === undefined ? undefined : redact(raw.reason as string).text.trim().slice(0, MAX_REASON);
  return {
    rater,
    choice: raw.choice,
    at,
    ...(reason === undefined || reason.length === 0 ? {} : { reason }),
  };
}

/** Deterministic identity of a comparison: hash(task, a, b, criterion?). */
export function pairKey(task: string, a: string, b: string, criterion?: string): string {
  return hashJson(criterion === undefined ? [task, a, b] : [task, a, b, criterion]);
}

/**
 * Validate an unknown pair and return its canonical form.
 *
 * The pair id is always recomputed from the content rather than trusted: an id supplied by a host
 * that disagrees with the content is refused, because two different comparisons sharing an id is
 * how a mining report silently double-counts one pair. Free text is redacted before it is stored.
 */
export function normalisePreferencePair(input: unknown): PreferencePair {
  if (!isRecord(input)) invalid('A preference pair must be an object');
  if (input.schema !== undefined && input.schema !== PREFERENCE_PAIR_SCHEMA) {
    invalid(`schema must be ${PREFERENCE_PAIR_SCHEMA}`);
  }
  const task = requireString(input.task, 'task', 200);
  const a = requireString(input.a, 'a');
  const b = requireString(input.b, 'b');
  if (a === b) invalid('A preference pair needs two distinct candidates', { a });
  if (
    input.outcome !== 'a' &&
    input.outcome !== 'b' &&
    input.outcome !== 'tie' &&
    input.outcome !== 'abstain'
  ) {
    invalid('outcome must be a, b, tie or abstain');
  }
  const criterion = cleanCriterion(input.criterion);
  if (input.group !== undefined) requireString(input.group, 'group', 64);

  let annotators: readonly RaterAnnotation[] | undefined;
  if (input.annotators !== undefined) {
    if (!Array.isArray(input.annotators)) invalid('annotators must be an array when present');
    const raters = new Set<string>();
    annotators = input.annotators.map((raw, index) => {
      const annotation = readAnnotation(raw, `annotators[${index}]`);
      if (raters.has(annotation.rater)) invalid(`rater ${annotation.rater} appears twice`);
      raters.add(annotation.rater);
      return annotation;
    });
  }
  const adjudicator =
    input.adjudicator === undefined ? undefined : readAdjudication(input.adjudicator, 'adjudicator');

  const pairId = pairKey(task, a, b, criterion);
  if (input.pairId !== undefined && input.pairId !== pairId) {
    invalid('pairId does not match the pair content', { pairId: input.pairId, expected: pairId });
  }
  return {
    schema: PREFERENCE_PAIR_SCHEMA,
    pairId,
    task,
    a,
    b,
    outcome: input.outcome,
    ...(criterion === undefined ? {} : { criterion }),
    ...(input.group === undefined ? {} : { group: input.group as string }),
    ...(annotators === undefined ? {} : { annotators }),
    ...(adjudicator === undefined ? {} : { adjudicator }),
  };
}

function flipChoice(choice: RaterChoice): RaterChoice {
  if (choice === 'a') return 'b';
  if (choice === 'b') return 'a';
  return 'tie';
}

function flipOutcome(outcome: PreferenceOutcome): PreferenceOutcome {
  if (outcome === 'a') return 'b';
  if (outcome === 'b') return 'a';
  return outcome;
}

/** The same comparison with the two candidates in the opposite positions. */
export function positionSwapped(pair: PreferencePair): PreferencePair {
  const pairId = pairKey(pair.task, pair.b, pair.a, pair.criterion);
  const annotators = pair.annotators?.map((entry) => ({ ...entry, choice: flipChoice(entry.choice) }));
  const adjudicator =
    pair.adjudicator === undefined
      ? undefined
      : { ...pair.adjudicator, choice: flipChoice(pair.adjudicator.choice) as 'a' | 'b' };
  return {
    schema: PREFERENCE_PAIR_SCHEMA,
    pairId,
    task: pair.task,
    a: pair.b,
    b: pair.a,
    outcome: flipOutcome(pair.outcome),
    ...(pair.criterion === undefined ? {} : { criterion: pair.criterion }),
    ...(pair.group === undefined ? {} : { group: pair.group }),
    ...(annotators === undefined ? {} : { annotators }),
    ...(adjudicator === undefined ? {} : { adjudicator }),
  };
}

/**
 * Resolve two independent ratings into a training label.
 *
 * Agreement is a label. Disagreement requires a named third adjudicator who is neither rater; with
 * no adjudicator the pair is `abstain` and never enters training. A majority-of-two is impossible by
 * construction — there are only two votes — and this function refuses to invent a tie-breaker from
 * a duplicated rater id.
 */
export function resolveAnnotation(
  annotations: unknown,
  adjudicator?: unknown,
): AnnotationResolution {
  if (!Array.isArray(annotations) || annotations.length !== 2) {
    invalid('Two independent annotations are required');
  }
  const first = readAnnotation(annotations[0], 'annotators[0]');
  const second = readAnnotation(annotations[1], 'annotators[1]');
  if (first.rater === second.rater) {
    invalid('Two independent annotations must come from two raters', { rater: first.rater });
  }
  if (first.choice === second.choice) {
    return { outcome: first.choice, rule: 'unanimous' };
  }
  if (adjudicator === undefined) return { outcome: 'abstain', rule: 'abstain' };
  const third = readAdjudication(adjudicator, 'adjudicator');
  if (third.rater === first.rater || third.rater === second.rater) {
    invalid('The adjudicator must be a third rater', { rater: third.rater });
  }
  return { outcome: third.choice, rule: 'adjudicated' };
}

function parityOf(seed: number, pairId: string): boolean {
  return hashText(`${String(seed)}:${pairId}`).charCodeAt(0) % 2 === 1;
}

/**
 * A blinded presentation of a pair: which candidate goes left, chosen by a seeded hash of the pair.
 *
 * The returned strings are the opaque candidate ids; the A/B roles are removed so a rater cannot
 * learn from the label which side was the incumbent. `swapped` and `resolveBlindChoice` are the
 * only way back to the underlying roles.
 */
export function blindPair(
  pair: Pick<PreferencePair, 'pairId' | 'a' | 'b'>,
  seed: number,
): BlindPresentation {
  if (typeof seed !== 'number' || !Number.isFinite(seed)) invalid('seed must be a finite number');
  const swapped = parityOf(seed, pair.pairId);
  return swapped
    ? { left: pair.b, right: pair.a, swapped: true }
    : { left: pair.a, right: pair.b, swapped: false };
}

/** Map a rater's slot choice back to the pair's original `a`/`b` roles. */
export function resolveBlindChoice(presentation: BlindPresentation, slot: 'left' | 'right'): 'a' | 'b' {
  const pickedLeft = slot === 'left';
  return pickedLeft !== presentation.swapped ? 'a' : 'b';
}

export interface AnchorOptions {
  readonly anchorShare?: number;
  readonly seed: number;
}

export interface AnchoredSample {
  readonly selected: readonly PreferencePair[];
  readonly anchors: number;
}

function hashOrder(kind: string, seed: number, pairId: string): string {
  return hashText(`${kind}:${String(seed)}:${pairId}`);
}

function sortByHash(
  pairs: readonly PreferencePair[],
  kind: string,
  seed: number,
): readonly PreferencePair[] {
  return [...pairs].sort((left, right) =>
    `${hashOrder(kind, seed, left.pairId)}:${left.pairId}`.localeCompare(
      `${hashOrder(kind, seed, right.pairId)}:${right.pairId}`,
    ),
  );
}

/**
 * Draw `n` pairs from a pool with a seeded, deterministic calibration share.
 *
 * `anchorShare * n` pairs are drawn from the whole pool as anchors (pairs with an unknown label used
 * to check an annotator is not rubber-stamping), and the rest fill the budget. Selection is a pure
 * function of `(pool, n, anchorShare, seed)`: no clock, no Math.random, no dependence on input order.
 */
export function sampleWithAnchors(
  pairs: readonly PreferencePair[],
  n: number,
  options: AnchorOptions,
): AnchoredSample {
  if (!Number.isInteger(n) || n < 0) invalid('n must be a non-negative integer');
  if (n > pairs.length) invalid('n must not exceed the pool size', { n, pool: pairs.length });
  const seed = requireFinite(options.seed, 'seed');
  const share = options.anchorShare ?? 0;
  if (typeof share !== 'number' || !Number.isFinite(share) || share < 0 || share > 1) {
    invalid('anchorShare must be between 0 and 1');
  }
  const seen = new Set<string>();
  for (const pair of pairs) {
    if (seen.has(pair.pairId)) invalid('The pool contains duplicate pair ids', { pairId: pair.pairId });
    seen.add(pair.pairId);
  }
  const anchorCount = Math.min(n, Math.floor(n * share));
  const anchors = sortByHash(pairs, 'anchor', seed).slice(0, anchorCount);
  const anchorIds = new Set(anchors.map((pair) => pair.pairId));
  const rest = sortByHash(
    pairs.filter((pair) => !anchorIds.has(pair.pairId)),
    'fill',
    seed,
  ).slice(0, n - anchorCount);
  return { selected: [...anchors, ...rest], anchors: anchors.length };
}
