/**
 * What the store actually said, reduced to what a readback needs to read.
 *
 * R51's census could say "16 of 16 items carry a condition" and nothing else: the artefact
 * recorded a count of conditions and not one of them. The readback then had to guess whether
 * the distiller had written its trigger in the user's register or in the procedure's, and the
 * two predict opposite coverage numbers — the first is the mechanism working, the second is
 * the mechanism writing something that no question can match.
 *
 * So the artefact carries the items. Bounded, because an artefact is a document and a store
 * can be large: the first `limit` items in the order the store lists them, each statement and
 * condition truncated at `maxChars`, with `truncated` reporting how many were left out. A
 * sample that silently drops half a store would make the register of the sample look like the
 * register of the store.
 */

import { countDistinctTasks } from '@agentix-e/microglia';

export type StoreItemRecord = {
  readonly id: string;
  readonly kind: string;
  /**
   * The item's lifecycle status, because the sample is not the population `conditioned` counts.
   *
   * `store.conditioned` is over *servable* items — active, and inside the recall scope — while
   * the sample is the first `limit` items the store lists. A readback that counted conditions
   * in the sample and compared the total to `conditioned` would be comparing two populations,
   * which is precisely the defect the coverage readings were repaired for. The status is what
   * lets a reader intersect the sample with the population the count was taken over, and it is
   * required rather than optional so no sample can be written that omits it.
   */
  readonly status: string;
  /** The condition as written, truncated. Absent when the item states none. */
  readonly when?: string;
  /** The claim as written, truncated. */
  readonly statement: string;
  readonly trust: number;
  /**
   * The item's scope, as the store declared it.
   *
   * R113. This projection used to keep `domain` and drop everything else, so the one artefact
   * field that records *where a rule applies* recorded one dimension of five — and the scope
   * census, whose whole question is how many dimensions a record leaves open, could not be run on
   * any real store. The four dimensions here are the ones a `KnowledgeScope` may declare; `task`
   * is carried because it is the outermost dimension and the only one every record has.
   *
   * Absent fields mean the record declared nothing on that dimension. That is a fact about the
   * record and not about the dump — `scopeDims` on the sample says which dimensions the projection
   * carried, so the two silences cannot be confused.
   */
  readonly scope: {
    readonly task?: string;
    readonly domain?: string;
    readonly schemaDigest?: string;
    readonly intent?: string;
    readonly field?: string;
    readonly reasonCode?: string;
  };
  /**
   * Distinct tasks among the item's evidence — the support the score actually credits.
   *
   * R55.0. The competitive record's `sup3` arm admits a claim only when at least three distinct
   * tasks derived it, and until this count existed nothing in this project asked whether anything
   * recurs: `support` is a sum of weights, and one correction at trust 0.9 clears the 0.8 floor by
   * itself. The count is taken with the score's own grouping (a task once, whatever its attempts;
   * a run stands in when no task is named), so a recurrence reading cannot disagree with the
   * fusion it explains.
   */
  readonly supportTasks: number;
  /** Evidence rows the item holds, which is the other half of the same question. */
  readonly evidence: number;
  /**
   * Why the item is in the state it is in, when the store says.
   *
   * R59. The recurrence pass retires a member and names the survivor that absorbed it
   * (`consolidated:<id>`), and without that pointer a sample holds the retired item and the
   * corroborated survivor with nothing joining them: a readback could report *that* a group merged
   * and never say *which* pair, which is the one thing the registration asks it to judge. Carried
   * as written rather than parsed, because the prefix is the store's vocabulary and a projection
   * that interpreted it would break when the store gains another reason.
   */
  readonly statusReason?: string;
  /**
   * The routine this item states, when the lane can name one.
   *
   * R120. `fold` reported `units 631, folded 0, groups 0, atLeastTwo 0, max 1` on R119's store and
   * nothing in the artefact could tell a reader whether that was a property of the store or of the key:
   * the fold's input was an `A:` line on the item's statement, and the sample carried the statement but
   * not the key derived from it. So the census was unfalsifiable from the artefact that printed it, and
   * three rounds read it as "the fold removed nothing, so the two arms are one treatment".
   *
   * Carried as the resolved shape rather than as the evidence's task ids, because the resolution is the
   * measurement: an item citing two tasks of two routines resolves to none, and a sample of task ids
   * would leave every reader to re-derive that rule and some of them to derive it differently.
   *
   * Absent means the lane could not name a routine — a record that states no `A:` line and whose
   * evidence cites no correction in the learn half. That is a fact about the item, and `shapeCarried`
   * on the sample says whether the projection asked at all, so the two silences stay distinguishable.
   */
  readonly shape?: string;
  /**
   * The side the distiller recorded for this item, when it recorded one.
   *
   * R110. The retrospection lane consolidates corrections and may not use successes, and no dump
   * before this field carried the distinction: `kind` is what the model chose to write, so a reader
   * could only guess, and the guess read every τ² record as a success. Absent on a store written
   * before the field existed, which is why the reader counts silence rather than assuming.
   */
  readonly polarity?: 'repair' | 'pass';
};

export type StoreItemSample = {
  readonly items: readonly StoreItemRecord[];
  readonly limit: number;
  readonly maxChars: number;
  /** Items the store held beyond the sample. */
  readonly omitted: number;
  /** Items in the sample whose statement or condition was cut to fit `maxChars`. */
  readonly truncated: number;
  /**
   * Which scope dimensions this projection carried, declared by the writer.
   *
   * R113. A reader asked "how many records leave `field` open" cannot tell an empty `field` from a
   * projection that never carried it, and this project has already paid once for filling that
   * silence in (the audit record 34.135). The writer knows the answer, so it states it, and a sample without
   * this list is one the scope census refuses rather than interprets.
   */
  readonly scopeDims: readonly StoreScopeDim[];
  /**
   * Whether this sample asked for the item's routine at all.
   *
   * The same discipline `scopeDims` follows and for the same reason (the audit record 34.135): an absent `shape` on
   * every row of a sample that never asked is not a store of unnamed routines, and a reader cannot tell
   * the two apart from the rows alone.
   */
  readonly shapeCarried: boolean;
};

/** The dimensions `StoreItemRecord.scope` can carry. Kept beside the record it describes. */
export const STORE_SCOPE_DIMS = ['task', 'domain', 'schemaDigest', 'intent', 'field', 'reasonCode'] as const;

export type StoreScopeDim = (typeof STORE_SCOPE_DIMS)[number];

const ELLIPSIS = '…';

/**
 * Copy the scope dimensions the record actually declared.
 *
 * Omitted keys stay omitted: a projection that wrote `domain: null` would give a reader two
 * spellings of "not declared" and one of them would eventually be read as a value.
 */
function projectScope(scope: {
  readonly task?: string;
  readonly domain?: string;
  readonly schemaDigest?: string;
  readonly intent?: string;
  readonly field?: string;
  readonly reasonCode?: string;
}): StoreItemRecord['scope'] {
  const out: Record<string, string> = {};
  for (const dim of STORE_SCOPE_DIMS) {
    const value = scope[dim];
    if (typeof value === 'string') out[dim] = value;
  }
  return out as StoreItemRecord['scope'];
}

function clip(text: string, maxChars: number): { readonly text: string; readonly cut: boolean } {
  if (text.length <= maxChars) return { text, cut: false };
  return { text: `${text.slice(0, Math.max(0, maxChars - 1))}${ELLIPSIS}`, cut: true };
}

export function storeItemSample(
  items: readonly {
    readonly id: string;
    readonly kind: string;
    readonly status: string;
    readonly when?: string;
    readonly statement: string;
    readonly trust: number;
    readonly scope: {
      readonly task?: string;
      readonly domain?: string;
      readonly schemaDigest?: string;
      readonly intent?: string;
      readonly field?: string;
      readonly reasonCode?: string;
    };
    readonly evidence: readonly { readonly taskId?: string; readonly runId: string }[];
    /** The store's own reason for the item's status, which the recurrence pass uses to name a survivor. */
    readonly statusReason?: string;
    /** The side the distiller recorded, absent on a store that predates the field. */
    readonly polarity?: 'repair' | 'pass';
  }[],
  options: {
    readonly limit?: number;
    readonly maxChars?: number;
    /** The lane's own extractor, when the lane has one. Absent means the sample did not ask. */
    readonly shapeOf?: (item: { readonly statement: string }) => string | undefined;
  } = {},
): StoreItemSample {
  const limit = Math.max(1, Math.trunc(options.limit ?? 64));
  const maxChars = Math.max(8, Math.trunc(options.maxChars ?? 240));
  let truncated = 0;
  const sampled = items.slice(0, limit).map((item) => {
    const statement = clip(item.statement, maxChars);
    const when = item.when === undefined ? undefined : clip(item.when, maxChars);
    if (statement.cut || when?.cut === true) truncated += 1;
    // Asked with the item the store holds, not with the clipped copy: a routine named past the clip
    // point is still the routine, and deriving the shape from the truncated text would make a
    // projection of the store into a fact about the store.
    const shape = options.shapeOf?.(item);
    return {
      id: item.id,
      kind: item.kind,
      status: item.status,
      ...(when === undefined ? {} : { when: when.text }),
      statement: statement.text,
      trust: item.trust,
      scope: projectScope(item.scope),
      supportTasks: countDistinctTasks(item.evidence),
      evidence: item.evidence.length,
      ...(shape === undefined ? {} : { shape }),
      ...(item.statusReason === undefined ? {} : { statusReason: item.statusReason }),
      ...(item.polarity === undefined ? {} : { polarity: item.polarity }),
    };
  });
  return {
    items: sampled,
    limit,
    maxChars,
    omitted: Math.max(0, items.length - sampled.length),
    truncated,
    scopeDims: STORE_SCOPE_DIMS,
    shapeCarried: options.shapeOf !== undefined,
  };
}
