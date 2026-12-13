/**
 * The aggregate screen: what a claim about cardinality costs to keep.
 *
 * R294 joined every recorded BIRD question to the claims its pack carried and split the corpus by
 * whether any claim in the pack was an aggregate. The split has one sign in both folds and it is
 * negative: −2.77pp on dev (p = 0.005, n = 795) and −1.85pp on train (p = 0.0004, n = 2,001), while
 * the packs holding no aggregate read −0.23 and −0.34 — no effect in either direction. On dev the
 * aggregate group is also the *easier* one (59.3% of it already answers correctly without memory,
 * against 55.3%), so the loss is not difficulty wearing a content label.
 *
 * The mechanism is the one R298 walked into from the other side. A claim about a count is a claim
 * about one schema's cardinalities: "counting rows uses COUNT on the key column" is true of the table
 * it was learned on and false of a join that fans out, and the sentence carries nothing that says
 * which one it is standing in. A declarative claim — "a question naming two entities asks for only the
 * winner's identifier" — travels, because it is about the question rather than about the relation.
 *
 * Refusing these at the door is the write-side half of the fix R299 said was the only one left. R299
 * showed that no read-side gate can separate a harmful claim from a helpful one — the sign of an
 * item's effect does not survive being fitted on half of its own record — so a claim that is harmful
 * in general has to be refused when it is written, not filtered when it is served.
 *
 * ## The marker is R294's, unchanged
 *
 * The reading and the rule have to be one predicate, or the reading does not describe the rule. This
 * is deliberately narrow — `count|sum|avg|min|max` as whole words — so `maximum` and `discount` do
 * not match and a claim that says "the maximum value" passes. That is a known false negative, and it
 * is why this is an admission rule rather than a classifier: it is allowed to miss, and it is not
 * allowed to guess.
 *
 * The screen is off by default (`DistillOptions.rejectAggregates`), because the evidence above is a
 * partition of an observational corpus rather than a randomised comparison, and this project does not
 * flip a product default on an observational reading. R300 dispatches the randomised arm; the default
 * follows that reading, not this comment.
 */
export const AGGREGATE_MARKER = /\b(count|sum|avg|min|max)\b/i;

/**
 * Whether a statement claims something about a count, a total, an average or an extreme.
 *
 * Only the statement is read. A `when` clause that happens to mention a count is a condition, and a
 * condition naming an aggregate is a claim about when the rule applies rather than a rule about
 * aggregates — refusing it would be refusing a claim for its scope.
 */
export function isAggregateClaim(statement: string): boolean {
  return AGGREGATE_MARKER.test(statement);
}
