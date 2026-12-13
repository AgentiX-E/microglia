/**
 * Signature: the premise of a claim, as data the read path can evaluate.
 *
 * `when` is free text. It is rendered before the statement, so a reader meets the condition first, and
 * the stratum "non-aggregate with a stated premise" is the only one that reads positive on both folds
 * (+0.88pp train, +3.68pp dev in R294). None of that reaches the injection decision, because a sentence
 * cannot be checked: the pack can render a premise, and it cannot tell whether the premise holds. So
 * the read side never acted on it, and an aggregate rule induced on one schema walked into the next
 * one carrying a warning nobody could read.
 *
 * A signature is that warning in the form the pack can use: one facet per declared scope field.
 *
 * The two decisions worth stating:
 *
 *  - **Derived, not authored.** `signatureOf(scope)` means every claim written today already has a
 *    premise and no store migration is needed. A claim's scope *is* its condition: this task, this
 *    domain, this schema digest, this intent, this field, this reason code. When the write path learns
 *    to state more than the scope knows, it adds facets; it does not replace this.
 *  - **Fail-closed.** `scopeMatches` treats an undeclared field on either side as a match, which is
 *    right for retrieval - a broad query should reach narrow rules - and wrong for a premise. A facet
 *    whose feature the query does not declare is withheld, because "cannot decide" is not "holds".
 *    This is the one asymmetry that stops a schema-specific aggregate from migrating, and it is the
 *    reason a host that passes no scope gets an empty pack from this gate rather than a wrong one.
 *
 * Nothing here reads the statement, the when-text or the payload. Those are prose, and prose is what
 * this module exists to stop pretending is a premise.
 */
import type { KnowledgeScope, SignatureGateReading, SignatureGateReason } from '../protocol/index.js';

export const SIGNATURE_SCHEMA = 'microglia.signature/1';
export type SignatureSchema = typeof SIGNATURE_SCHEMA;

/**
 * The scope fields a signature is derived from, in derivation order.
 *
 * The order is fixed rather than sorted at the call site: two processes deriving a signature for the
 * same scope must produce the same array, and `toEqual` on an array is order-sensitive because a
 * reader comparing two signatures by eye is too.
 */
export const FACET_KEYS = [
  'task',
  'domain',
  'schemaDigest',
  'intent',
  'field',
  'reasonCode',
] as const;
export type FacetKey = (typeof FACET_KEYS)[number];

/** Equality on the declared value, or membership in a declared set. */
export type Facet =
  | { readonly key: string; readonly op: 'eq'; readonly value: string }
  | { readonly key: string; readonly op: 'in'; readonly value: readonly string[] };

export type Signature = {
  readonly schema: SignatureSchema;
  readonly facets: readonly Facet[];
};

/**
 * What a query declares about itself, which is what a premise is checked against.
 *
 * `features` is the host's escape hatch: a warehouse name, a locale, a model id - anything the host
 * knows and the scope schema does not. It is consulted before `scope`, so a host that names a feature
 * explicitly is not overruled by a field that happens to share its name.
 */
export type SignatureContext = {
  readonly task: string;
  readonly scope?: Omit<KnowledgeScope, 'task'>;
  readonly features?: Readonly<Record<string, string>>;
};

export type SignatureReason =
  | 'fits'
  /** The signature states no premise at all, so there is nothing to hold. */
  | 'no-facets'
  /** The caller requires more premise than the signature carries. */
  | 'below-floor'
  /** The query does not say what the premise needs to know. Not "matches" - undecided. */
  | 'undeclared-feature'
  /** The query says something incompatible. */
  | 'value-mismatch';

export type SignatureVerdict = {
  readonly fits: boolean;
  readonly reason: SignatureReason;
  /** The first facet that decided; absent when the signature itself was the reason. */
  readonly facet?: Facet;
};

export type SignatureOptions = {
  /**
   * How many facets a claim must state to count as a premise at all.
   *
   * Default 0 keeps `signatureOf`'s own behaviour: a scope with one field states one premise. A caller
   * that wants "a condition, not just the task name" sets 2 and gets `below-floor` for the rest.
   */
  readonly minFacets?: number;
};

function isBlank(value: string | undefined): boolean {
  return value === undefined || value.trim() === '';
}

/**
 * The premise of a claim, derived from the scope it was learned under.
 *
 * Blank fields are skipped rather than turned into an empty facet: `domain: '  '` is a caller that had
 * nothing to say, and a facet stating nothing would either match everything or nothing, both silently.
 */
export function signatureOf(scope: KnowledgeScope): Signature {
  const facets: Facet[] = [];
  for (const key of FACET_KEYS) {
    const value = scope[key];
    if (isBlank(value)) continue;
    facets.push({ key, op: 'eq', value: (value as string).trim() });
  }
  return { schema: SIGNATURE_SCHEMA, facets };
}

/**
 * What the query declares about one feature, or `undefined` when it says nothing.
 *
 * `task` is read from the top of the context rather than from `scope`, because `RecallQuery` carries it
 * there: every query has a task and the scope is the optional half. Everything else is looked up in
 * `features` first and `scope` second, so a host that names a feature explicitly is not overruled by a
 * scope field that happens to share its name.
 */
function declaredIn(context: SignatureContext, key: string): string | undefined {
  const explicit = context.features?.[key];
  if (!isBlank(explicit)) return explicit;
  const declared =
    key === 'task'
      ? context.task
      : (context.scope as Readonly<Record<string, string | undefined>> | undefined)?.[key];
  return isBlank(declared) ? undefined : declared;
}

/**
 * Evaluate a premise against a query. Fail-closed on every axis.
 *
 * The function answers three questions in order and stops at the first no: does the signature state a
 * premise, does it state enough of one, and does every facet hold. A caller reading only `fits` gets
 * the same answer as one reading `reason`, which is the property that lets a pack report a count
 * without recomputing.
 */
export function signatureVerdictOf(
  signature: Signature,
  context: SignatureContext,
  options: SignatureOptions = {},
): SignatureVerdict {
  const floor = options.minFacets ?? 0;
  if (signature.facets.length === 0) return { fits: false, reason: 'no-facets' };
  if (floor > 0 && signature.facets.length < floor) return { fits: false, reason: 'below-floor' };

  for (const facet of signature.facets) {
    const declared = declaredIn(context, facet.key);
    if (declared === undefined) return { fits: false, reason: 'undeclared-feature', facet };
    const holds = facet.op === 'eq' ? declared === facet.value : facet.value.includes(declared);
    if (!holds) return { fits: false, reason: 'value-mismatch', facet };
  }
  return { fits: true, reason: 'fits' };
}

/** The boolean face of `signatureVerdictOf`, for call sites that do not report a reason. */
export function matchesSignature(
  signature: Signature,
  context: SignatureContext,
  options: SignatureOptions = {},
): boolean {
  return signatureVerdictOf(signature, context, options).fits;
}

/** The half of a retrieved record the gate needs: its id, and the scope its premise is derived from. */
export type SignatureGateItem = {
  readonly id: string;
  readonly scope: KnowledgeScope;
};

export type SignatureGateOptions = {
  /** Facets a claim must state; default 1, which is "the task, and nothing else" being enough. */
  readonly minFacets?: number;
  /** Features the host knows about the query that the scope schema does not carry. */
  readonly features?: Readonly<Record<string, string>>;
};

export type SignatureGateResult = {
  readonly keptIds: readonly string[];
  readonly withheldIds: readonly string[];
  readonly reading: SignatureGateReading;
};

/**
 * The set-level decision: which of these claims state a premise that holds here.
 *
 * This is the twenty-fourth gate in the chain, and it differs from the twenty-three before it in one
 * way that matters for the bundle: it is not a host callback. A premise is derived from the claim's own
 * scope, so the runtime evaluates it with the two functions above and imports no gate module. The
 * reading is returned rather than only the surviving ids, because a pack that reports "two withheld"
 * without a reason cannot be told apart from a host that forgot to declare its schema.
 *
 * The reasons are counted after the fact rather than accumulated during, so a withheld item contributes
 * exactly one reason - the first facet that decided - and the counts sum to `withheld`.
 */
export function signatureGate(
  items: readonly SignatureGateItem[],
  context: SignatureContext,
  options: SignatureGateOptions = {},
): SignatureGateResult {
  const minFacets = options.minFacets ?? 1;
  const keptIds: string[] = [];
  const withheldIds: string[] = [];
  const byReason: Partial<Record<SignatureGateReason, number>> = {};

  for (const item of items) {
    const verdict = signatureVerdictOf(signatureOf(item.scope), context, { minFacets });
    if (verdict.fits) {
      keptIds.push(item.id);
      continue;
    }
    withheldIds.push(item.id);
    const reason = verdict.reason as SignatureGateReason;
    byReason[reason] = (byReason[reason] ?? 0) + 1;
  }

  return {
    keptIds,
    withheldIds,
    reading: {
      floor: minFacets,
      candidates: items.length,
      withheld: withheldIds.length,
      byReason,
    },
  };
}
