/**
 * Migration: fold a store written one-wording-per-item into one-item-per-claim.
 *
 * ## Why a migration and not a default flip
 *
 * R297 shipped the family key as a pure function and left the write path hashing the statement. The
 * reason recorded then was that the switch changes how `KnowledgeItem.id` is derived. That was wrong,
 * and the correction matters: ids are random (`newId`), so nothing about them moves. What changes is
 * what the store *contains* — every paraphrase already written stays a separate item, and switching the
 * key only stops the next one from being added. An upgraded host would therefore inherit a store that
 * is permanently half-folded, and the family key would look like it did nothing on exactly the stores
 * that need it most.
 *
 * So the switch travels with a pass over what is already there. The pass is exact — two items are one
 * claim when `familyKeyOf` says so — which is the difference between this and `consolidateKnowledge`:
 * that one decides by token containment because it predates a structural identity, and its threshold is
 * the reason its register merged two of sixty-six items.
 *
 * ## The four decisions
 *
 *  - **Retired items stay retired.** They are the record of what was withdrawn. Folding them back in
 *    would turn a retrieval whose output was rejected into a survivor with the rejected output's
 *    support, which is the one thing a store must not do quietly.
 *  - **The survivor is the best-evidenced item**, ties broken by statement then id, so two processes
 *    folding the same store agree and a re-run is byte-identical.
 *  - **A payload disagreement is not a fold.** Two items of one shape with different values are two
 *    rules that disagree, so `sameClaim` keeps them apart and the contradiction pass — which already ran
 *    on the write path — is what handles them. The *condition* is not part of the identity, so it can
 *    disagree, and `whenConflicts` is the only trace of that rather than a silent choice of first
 *    arrival.
 *  - **The survivor is re-scored.** Union evidence is more evidence: an item whose prose tier needed two
 *    tasks of corroboration can reach it by folding three wordings of one claim, which is the whole
 *    reason recurrence and paraphrase had to stop being the same number.
 */
import { isAggregateClaim } from './aggregate.js';
import { familyKeyOf, sameClaim } from './family.js';
import { TIER_RANK, decideStatus, scoreKnowledge } from '../protocol/index.js';
import type {
  EvidenceRef,
  KnowledgeItem,
  Policy,
  ProvenanceTier,
} from '../protocol/index.js';
import type { MemoryPort } from '../memory/index.js';

export type FamilyCollapseOptions = {
  /** Needed because the survivor is re-admitted, and admission is a policy decision. */
  readonly policy: Policy;
  readonly now: number;
  /** Fold one namespace. Absent folds every item the port returns. */
  readonly namespace?: string;
  /** Report what would happen and write nothing. */
  readonly dryRun?: boolean;
  /** See `DistillOptions.mergeFloor`; the fold and the write path have to use one floor. */
  readonly mergeFloor?: number;
};

export type FamilyCollapseReport = {
  readonly scanned: number;
  /** Distinct families the store's live items fall into. */
  readonly families: number;
  /** Families that held more than one live item. */
  readonly collapsed: number;
  /** Items retired by this pass. */
  readonly retired: number;
  /** Distinct wordings that were not kept. */
  readonly dropped: number;
  /** Items already retired, which the pass leaves alone and counts so the arithmetic closes. */
  readonly alreadyRetired: number;
  /** Twins whose condition differed from the survivor's. */
  readonly whenConflicts: number;
  /** False on a dry run, and on a run that had nothing to fold. */
  readonly wrote: boolean;
};

/** Only what a fold reads and writes; a port that can do more is welcome and not required. */
export type CollapsePort = Pick<MemoryPort, 'listKnowledge' | 'putKnowledge'>;

function byCodeUnit(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareEvidence(left: EvidenceRef, right: EvidenceRef): number {
  if (left.at !== right.at) return left.at - right.at;
  return byCodeUnit(left.feedbackId, right.feedbackId);
}

function strongestTier(
  left: ProvenanceTier | undefined,
  right: ProvenanceTier | undefined,
): ProvenanceTier | undefined {
  if (left === undefined) return right;
  if (right === undefined) return left;
  return TIER_RANK[left] >= TIER_RANK[right] ? left : right;
}

/** Best evidence first, then the smaller statement, then the smaller id: total and order-free. */
function bySurvivorPreference(left: KnowledgeItem, right: KnowledgeItem): number {
  if (right.support !== left.support) return right.support - left.support;
  const byStatement = byCodeUnit(left.statement, right.statement);
  if (byStatement !== 0) return byStatement;
  return byCodeUnit(left.id, right.id);
}

function fold(survivor: KnowledgeItem, twins: readonly KnowledgeItem[]): KnowledgeItem {
  const seen = new Set<string>();
  const evidence: EvidenceRef[] = [];
  const all = [survivor, ...twins];
  for (const item of all) {
    for (const row of item.evidence) {
      if (seen.has(row.feedbackId)) continue;
      seen.add(row.feedbackId);
      evidence.push(row);
    }
  }
  evidence.sort(compareEvidence);
  const support = evidence.reduce((sum, row) => sum + row.weight, 0);
  const when = all.find((item) => item.when !== undefined)?.when;
  const tier = all.reduce<ProvenanceTier | undefined>(
    (best, item) => strongestTier(best, item.tier),
    undefined,
  );
  return {
    ...survivor,
    evidence,
    support,
    trust: Math.max(...all.map((item) => item.trust)),
    contradictions: Math.max(...all.map((item) => item.contradictions)),
    applied: all.reduce((sum, item) => sum + item.applied, 0),
    succeeded: all.reduce((sum, item) => sum + item.succeeded, 0),
    ...(tier === undefined ? {} : { tier }),
    ...(when === undefined ? {} : { when }),
  };
}

/**
 * Partition one key's live items into claims, best-evidenced member first in each.
 *
 * First fit against every member rather than against the representative: a cluster has to be pairwise
 * overlapping, so A~B and B~C with A!~C cannot chain distant claims together. The order is the survivor
 * preference, so two processes folding one store produce one store.
 */
function clustersOf(
  live: readonly KnowledgeItem[],
  floor: number | undefined,
): readonly (readonly KnowledgeItem[])[] {
  const clusters: KnowledgeItem[][] = [];
  for (const item of [...live].sort(bySurvivorPreference)) {
    const home = clusters.find((members) =>
      members.every((member) => sameClaim(member, item, floor)),
    );
    if (home === undefined) clusters.push([item]);
    else home.push(item);
  }
  return clusters;
}

/**
 * Fold every family with more than one live item into its best-evidenced member.
 *
 * Idempotent by construction: a folded family has one live item, so a second pass finds nothing to do
 * and writes nothing — which is what lets a host run it on every startup instead of once.
 */
export async function collapseToFamilies(
  memory: CollapsePort,
  options: FamilyCollapseOptions,
): Promise<FamilyCollapseReport> {
  const items = await memory.listKnowledge({
    status: 'all',
    ...(options.namespace === undefined ? {} : { namespace: options.namespace }),
  });

  const groups = new Map<string, KnowledgeItem[]>();
  for (const item of items) {
    const key = familyKeyOf(item);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [item]);
    else group.push(item);
  }

  let families = 0;
  let collapsed = 0;
  let retired = 0;
  let dropped = 0;
  let alreadyRetired = 0;
  let whenConflicts = 0;

  for (const group of groups.values()) {
    const live = group.filter((item) => item.status !== 'retired');
    alreadyRetired += group.length - live.length;
    // The key groups; `sameClaim` decides. One key can hold two claims that are opposites ("cancel
    // before shipping" against "never cancel"), and folding them would pool opposing evidence into one
    // item and drop one of the two rules without a count.
    for (const cluster of clustersOf(live, options.mergeFloor)) {
      if (cluster.length === 0) continue;
      families += 1;
      if (cluster.length === 1) continue;

      const [survivor, ...twins] = cluster as [KnowledgeItem, ...KnowledgeItem[]];
      collapsed += 1;
      retired += twins.length;
      dropped += new Set(cluster.map((item) => item.statement)).size - 1;
      for (const twin of twins) {
        // A payload disagreement cannot reach here: `sameClaim` refuses the pair, so it stays two
        // claims and never becomes a fold. The condition is not in the identity, so it can disagree,
        // and it is counted rather than resolved silently.
        if (survivor.when !== undefined && twin.when !== undefined && twin.when !== survivor.when) {
          whenConflicts += 1;
        }
      }

      const merged = fold(survivor, twins);
      const confidence = scoreKnowledge(merged, options.policy, options.now);
      const decision = decideStatus({ ...merged, confidence }, options.policy, options.now);
      const finalItem: KnowledgeItem = {
        ...merged,
        confidence: decision.confidence,
        status: decision.status,
        statusReason: decision.reason,
        updatedAt: options.now,
      };

      if (options.dryRun === true) continue;
      await memory.putKnowledge(finalItem);
      for (const twin of twins) {
        await memory.putKnowledge({
          ...twin,
          status: 'retired',
          statusReason: `family-collapse:${finalItem.id}`,
          systemUntil: options.now,
          updatedAt: options.now,
        });
      }
    }
  }

  return {
    scanned: items.length,
    families,
    collapsed,
    retired,
    dropped,
    alreadyRetired,
    whenConflicts,
    wrote: options.dryRun !== true && retired > 0,
  };
}

/**
 * Withdraw the aggregate claims a store already holds.
 *
 * `rejectAggregates` stops the next one from being written and does nothing to the ones already there.
 * R297 found the same asymmetry for the family key and answered it with a pass over the existing store;
 * this is the same answer for the same reason. The pass withdraws rather than folds — an aggregate claim
 * has nothing to fold into — so the item keeps its evidence and gains a reason that names the screen,
 * which is what makes a withdrawal auditable instead of a disappearance.
 *
 * R300 priced the pass and the price is zero: withdrawing every aggregate claim from 800 paired dev
 * packs moves accuracy by −0.25pp [−1.50, +1.00]. So this is offered to an owner who wants the smaller
 * pack, not as a repair — a caller who runs it expecting recovered accuracy will read the same number
 * either way, and the docblock says so before the call rather than after.
 *
 * The predicate is injected because the screen has two markers: R294's narrow one, which the published
 * partition used, and a wide one that catches the aggregates phrased as prose ("an average", "the
 * maximum"). Measuring the second over the same store is a sensitivity analysis, and it must not be a
 * second implementation that can drift from the first.
 */
export type AggregateRetireOptions = {
  readonly now: number;
  /** Withdraw one namespace. Absent withdraws every item the port returns. */
  readonly namespace?: string;
  /** Report what would happen and write nothing. */
  readonly dryRun?: boolean;
  /** Defaults to `isAggregateClaim`, which is R294's marker. */
  readonly matches?: (statement: string) => boolean;
};

export type AggregateRetireReport = {
  readonly scanned: number;
  /** Items that were not already retired when the pass started. */
  readonly live: number;
  /** Items this pass withdrew. */
  readonly retired: number;
  /** Items an earlier pass had withdrawn, counted so the arithmetic closes. */
  readonly alreadyRetired: number;
  readonly kept: number;
  /** False on a dry run, and on a run that had nothing to withdraw. */
  readonly wrote: boolean;
};

export async function retireAggregateClaims(
  memory: CollapsePort,
  options: AggregateRetireOptions,
): Promise<AggregateRetireReport> {
  const items = await memory.listKnowledge({
    status: 'all',
    ...(options.namespace === undefined ? {} : { namespace: options.namespace }),
  });
  const matches = options.matches ?? isAggregateClaim;
  let live = 0;
  let retired = 0;
  let alreadyRetired = 0;
  let kept = 0;
  for (const item of items) {
    if (item.status === 'retired') {
      alreadyRetired += 1;
      continue;
    }
    live += 1;
    if (!matches(item.statement)) {
      kept += 1;
      continue;
    }
    retired += 1;
    if (options.dryRun === true) continue;
    await memory.putKnowledge({
      ...item,
      status: 'retired',
      statusReason: 'aggregate-screen',
      systemUntil: options.now,
      updatedAt: options.now,
    });
  }
  return {
    scanned: items.length,
    live,
    retired,
    alreadyRetired,
    kept,
    wrote: options.dryRun !== true && retired > 0,
  };
}
