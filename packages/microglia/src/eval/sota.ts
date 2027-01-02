/**
 * The parts of the S2 lane that are pure.
 *
 * The lane itself is a CLI (`bin/sota-bird.ts`): it downloads 764 MiB, opens
 * eleven SQLite databases, and spends a few thousand model calls. None of that is
 * testable in a unit suite, so everything that is *decidable* lives here instead —
 * how a reply is parsed, how a result set is canonicalised, what the prompt says,
 * which arms exist, and what each validity gate requires. The CLI composes these
 * with I/O.
 *
 * This split is not cosmetic. The first version kept all of it in the CLI, which
 * `vitest` excludes, so the prompt, the gate thresholds, and the arm parser had
 * no tests at all — a lane whose *decisions* were the least covered part of the
 * repository.
 */
import type { PriorScope } from './memory-prior.js';
import { buildProtocolGates } from '@agentix-e/microglia/protocol';
import type { ProtocolGateInput, ValidityGate } from '@agentix-e/microglia/protocol';
import { canonicalRows } from '@agentix-e/microglia/sql';
import { hashText } from '@agentix-e/microglia';
import { comparePaired } from './stats.js';

/**
 * Re-exported rather than re-implemented: the canonical form of a result set is the
 * SQL layer's, and a lane that parses a reply must compare rows the same way the
 * executor that produced them did. Two copies of this function would drift on the
 * first rounding rule either of them changed.
 */
export { canonicalRows };

/** Bumped whenever the prompt text changes; a result without it is unreproducible. */
export const PROMPT_VERSION = 'sql-prompt/3';

/**
 * A house convention the workspace can impose.
 *
 * Both members are transformations the *schema cannot reveal*: no column says
 * "divide by a thousand" and none says "round to ten". That is the property every
 * measurement in this repository that moved accuracy has in common, and it is why
 * these, rather than a random style preference, are the convention candidates.
 */
export type ConventionSpec = {
  /** What the workspace says it accepts, in one sentence. */
  readonly sentence: string;
  /** The value the workspace would report for a raw answer. */
  readonly transform: (value: number) => number;
  /** The gold query rewritten to report the way the workspace reports. */
  readonly sql: (body: string) => string;
  /**
   * Whether the convention is defined for this raw value.
   *
   * Deliberately total. An earlier `thousands` restricted itself to values of at
   * least a thousand, which reads sensible and is wrong for the experiment: the
   * protocol defines its subset as "gold is one row with one numeric column", and
   * the extra filter cut the qualifying set below the floor the protocol needs,
   * so the lane refused to run at all. A convention that reports in thousands is
   * defined for 5 (0.005) as much as for 5,000,000.
   */
  readonly applies: (value: number) => boolean;
};

export const HOUSE_CONVENTIONS = {
  thousands: {
    sentence: 'This workspace reports numeric answers in thousands, rounded to three decimals.',
    transform: (value: number): number => Math.round((value / 1000) * 1000) / 1000,
    sql: (body: string): string => `SELECT ROUND((${body}) / 1000.0, 3)`,
    applies: (): boolean => true,
  },
  round10: {
    sentence: 'This workspace reports every numeric answer rounded to the nearest ten.',
    transform: (value: number): number => Math.round(value / 10) * 10,
    sql: (body: string): string => `SELECT ROUND((${body}) / 10.0) * 10`,
    applies: (): boolean => true,
  },
} as const satisfies Record<string, ConventionSpec>;

export type ConventionName = keyof typeof HOUSE_CONVENTIONS;

/** The named convention, or undefined for the ordinary execution-accuracy lane. */
export function conventionOf(name: string): ConventionName | undefined {
  const trimmed = name.trim();
  if (trimmed === '') return undefined;
  if (!Object.hasOwn(HOUSE_CONVENTIONS, trimmed)) return undefined;
  return trimmed as ConventionName;
}

/** The convention's judgement on a numeric answer, at the stated precision. */
export function judgeScalar(value: number | undefined, expected: number | undefined): boolean {
  if (value === undefined || expected === undefined) return false;
  return Math.abs(value - expected) < 1e-6;
}

/** The correction a user would make: the same query, reported the way the workspace reports. */
export function reportedSql(sql: string, spec: ConventionSpec | undefined): string {
  if (spec === undefined) return sql;
  const body = sql.replace(/;\s*$/, '').trim();
  return spec.sql(body);
}

/**
 * Pull one statement out of a model reply.
 *
 * A fence is authoritative when present. Without one, the first line that starts a
 * statement is used, after leading `--` and block comments are stripped: a model
 * that prefixes a comment has still answered, and treating that as a parse failure
 * would understate the arm.
 */
function isSpaceCharacter(char: string | undefined): boolean {
  return char !== undefined && char.trim() === '';
}

function isWordCharacter(char: string | undefined): boolean {
  return (
    char !== undefined &&
    ((char >= 'A' && char <= 'Z') ||
      (char >= 'a' && char <= 'z') ||
      (char >= '0' && char <= '9') ||
      char === '_')
  );
}

function fencedBody(raw: string): string | undefined {
  let start = raw.indexOf('```');
  while (start >= 0) {
    let cursor = start + 3;
    if (raw.slice(cursor, cursor + 3).toLowerCase() === 'sql') cursor += 3;
    while (isSpaceCharacter(raw[cursor])) cursor += 1;
    const close = raw.indexOf('```', cursor);
    if (close >= 0) return raw.slice(cursor, close);
    start = raw.indexOf('```', start + 1);
  }
  return undefined;
}

function stripLeadingComments(text: string): string {
  let cursor = 0;
  for (;;) {
    while (isSpaceCharacter(text[cursor])) cursor += 1;
    if (text.startsWith('--', cursor)) {
      const newline = text.indexOf('\n', cursor + 2);
      if (newline < 0) break;
      cursor = newline + 1;
      continue;
    }
    if (text.startsWith('/*', cursor)) {
      const close = text.indexOf('*/', cursor + 2);
      if (close < 0) break;
      cursor = close + 2;
      continue;
    }
    break;
  }
  return text.slice(cursor);
}

function startsStatement(text: string): boolean {
  if (text.slice(0, 6).toLowerCase() === 'select' && !isWordCharacter(text[6])) return true;
  return text.slice(0, 4).toLowerCase() === 'with' && !isWordCharacter(text[4]);
}

function statementFromLine(text: string): string | undefined {
  let offset = 0;
  for (const line of text.split('\n')) {
    let index = 0;
    while (index < line.length && isSpaceCharacter(line[index])) index += 1;
    if (startsStatement(line.slice(index))) return text.slice(offset + index);
    offset += line.length + 1;
  }
  return undefined;
}

function trimTrailingSemicolon(text: string): string {
  let end = text.length;
  while (end > 0 && isSpaceCharacter(text[end - 1])) end -= 1;
  if (end > 0 && text[end - 1] === ';') end -= 1;
  return text.slice(0, end).trim();
}

export function extractSql(raw: string): string | undefined {
  const body = (fencedBody(raw) ?? raw).trim();
  if (body === '') return undefined;
  const stripped = stripLeadingComments(body);
  const statement = startsStatement(stripped) ? stripped : statementFromLine(stripped);
  return statement === undefined ? undefined : trimTrailingSemicolon(statement);
}

/**
 * How two result sets are compared.
 *
 * The distinction is not academic: on ROSE-VEC's 322 adjudicated predictions the two
 * readings of the same execution disagree on **52 items (16.1%)**, and the multiset
 * reading calls 129 correct predictions wrong where the set reading calls 87. `set`
 * collapses duplicate rows, so a query that returns the right values a different number
 * of times passes; `multiset` keeps them, so it fails. Neither is "the" execution
 * accuracy — BIRD's official scorer is the multiset reading, ROSE's published baseline
 * is the set reading — which is why the name has to travel with the number.
 */
export type ResultComparison = 'multiset' | 'set';

/**
 * BIRD answers are compared as unordered multisets by default, the standard EX metric.
 *
 * `set` is offered because it is the definition under which a criterion agrees with
 * expert adjudication most closely (kappa 0.4717 against 0.2995 on ROSE-VEC), and a lane
 * that can only produce one of the two cannot tell whether a delta came from the arms or
 * from the criterion.
 */
export function matches(
  predicted: readonly string[],
  gold: readonly string[],
  comparison: ResultComparison = 'multiset',
): boolean {
  if (comparison === 'set') {
    const left = new Set(predicted);
    const right = new Set(gold);
    if (left.size !== right.size) return false;
    for (const value of left) if (!right.has(value)) return false;
    return true;
  }
  if (predicted.length !== gold.length) return false;
  for (const [index, value] of gold.entries()) {
    if (predicted[index] !== value) return false;
  }
  return true;
}

export type SqlArm =
  | 'none'
  | 'full'
  /** The same corrections, distilled without scope widening: an arm, not a dispatch. */
  | 'full-narrow'
  /**
   * The same items as `full`, rendered without their applicability condition.
   *
   * The shape ablation. Iteration 62 measured that the retriever cannot tell a
   * harmful rule from a helpful one (median cosine 0.232 against 0.228, p = 0.86),
   * so what a rule says about *when* it applies became the candidate explanation.
   * `full` renders that condition in front of the claim; `full-plain` renders the
   * same ids with the plain note. Both are scored against the same `none` arm on
   * the same questions, so the difference is one field of text rather than the
   * run-to-run noise of two dispatches.
   */
  | 'full-plain'
  /**
   * The same pack, followed by one sentence granting the model standing to disregard it.
   *
   * R16 measured the axis this arm inherits: the harm is complete at the first item, so no budget
   * can be the fix, and the only family in this record that has ever come back non-negative is the
   * one where the model is *asked* differently rather than given different text — `full-onretry` at
   * +1.43pp with five gained and none lost. MemTrapBench's mitigation is that same move at inference
   * time: an instruction, not an architecture change, restoring the reader's standing to disagree
   * with a memory. The pack is untouched; the sentence is the treatment.
   */
  | 'full-advisory'
  /**
   * The advisory sentence with no pack at all.
   *
   * The control that makes a recovery attributable. The sentence is a paragraph of new prompt, and
   * this project has already published one artefact showing extra text is not free — R11's empty
   * pack at 230 characters, +1.14pp — so without this arm a `full-advisory` cell above `full` could
   * be reporting the sentence rather than the permission.
   */
  | 'none-advisory'
  /**
   * The same items, classified as records of failures rather than as facts about the workspace.
   *
   * The trauma mechanism run forward instead of as a mitigation. If a memory that records an error
   * makes a model cautious past the case that produced it, then saying the block *is* a record of
   * errors should cost at least what saying nothing costs. Same statements, same order, same count;
   * one heading changed.
   */
  | 'full-prohibitive'
  /**
   * Only rules corroborated by at least two independent corrections.
   *
   * Every harmful rule in iterations 61-63 was activated by a *single* observation, and
   * the store has always recorded how many observations a claim has - the pack has
   * simply never filtered on it. This arm does, because it is the one quality axis that
   * is measured rather than inferred: no text, no similarity, no model judgement, just
   * the count of independent corrections behind the rule.
   *
   * Deliberately not a pack control for V6: an empty pack at this threshold is a
   * legitimate result ("nothing in this corpus was corroborated twice"), not a broken
   * control, and failing the run on it would prevent publishing the finding.
   */
  /**
   * The same store after the consolidation pass has folded one claim stated several ways into one item.
   *
   * This arm exists because of a number nothing had read: `active_corroborated: 0` of `active_total: 258`.
   * Every claim in this lane's store is supported by exactly one observation, and no pass has ever asked
   * which of those 258 are one claim — `consolidateKnowledge` runs on the tau2 lane and on the sweep, and
   * the BIRD lane has never called it. The published competitive arm admits a guideline after three
   * distinct learning tasks; this store cannot reach two.
   *
   * The arm does not lower a threshold and does not filter: it runs the product's own merger over the
   * store the distiller wrote, writes the survivors back and injects the result. `supportAfter` in the
   * census is what the merge bought, and `crossTaskGroups` is how much of it was corroboration rather
   * than the same failure stated twice.
   */
  | 'full-consolidated'
  | 'full-corroborated'
  /**
   * The same retrieval, one slot instead of the pack's mean of 1.78.
   *
   * R16 measured a dose curve and reported "the harm is complete at the first item", and every
   * arm built on that reading changed *which* items were in the pack. R24's dev artefact says
   * something the dose curve never could, because it was computed per question rather than per
   * arm: the 343 questions whose pack happened to hold one item moved **+2.62pp**, and the 1,191
   * whose pack held two moved **−1.51pp**. That is a 4.13pp gap between two groups of questions
   * and it is not yet causal — the store offered a second item on exactly the questions it had
   * more to say about. Truncating every pack to its first item is the causal version of the same
   * question, and it changes 77.6% of the split.
   *
   * The first item is the most *similar* one, not the best one: retrieval orders by relevance and
   * MMR diversifies, so with one slot there is nothing to diversify against. That is why
   * `full-accepted` exists beside it — truncation is a budget, and admission is a choice.
   */
  | 'full-one'
  /**
   * One slot, filled only where the question's own note is about the question.
   *
   * The per-question admission R25 asks about, in the only form the store can supply. Per-item
   * counterfactual credit — the natural statistic, and the one `full-cleared` and `full-verified`
   * use — is empty for 77% of a store distilled from 280 corrections, and restricting it to a
   * lexical neighbourhood of the held-out question empties the rest; a rule fitted on it would be
   * `full-one` under a second name. What is dense is the note's own coverage of the question, so
   * the floor is fitted on that, on the fold's *learning* rows where the counterfactual was paid
   * for, and applied to questions whose credit is unknown by construction.
   */
  | 'full-accepted'
  /**
   * The same pack, moved after the question.
   *
   * `full` renders schema, evidence, pack, question. Every result this project has published
   * was produced under that order, and the order was never a variable. Recency is the one
   * position effect with a consistent sign in the literature, and it costs one arm to find
   * out whether the 2–5pp is partly an artefact of putting the rule before the question.
   * It also gives `full-anchored` a control with the same order, so the anchoring test is
   * one difference rather than two.
   */
  | 'full-late'
  /**
   * The pack as an objection to the model's own draft, in a second call.
   *
   * The failure being attacked is imitation: a retrieved record shapes the answer before the
   * question has been read. A model cannot be instructed out of that (ICML 2025 measures every
   * natural-language intervention failing), but it can be given its own answer to imitate
   * instead. Costs two calls per question — the draft and the revision — and reports the
   * revision, which is the answer the arm is claiming.
   */
  | 'full-anchored'
  /**
   * A draft, then a revision with nothing added.
   *
   * The control `full-anchored` never had. The anchored cell is the only mechanism in this record
   * with a positive sign against `full` (+2.86pp pooled over 700 questions, McNemar p = 0.0205), and
   * it was measured without an arm that writes twice and injects nothing — so the reading could
   * always have been the second pass rather than the note. `full-onretry` shows why that is not a
   * pedantic worry: the retry alone gains about a point, and once a blank retry was run the note's
   * own contribution at retry was zero.
   */
  | 'anchor-blank'
  /**
   * The pack restricted to rules whose statement names a table or column of this database.
   *
   * Across 1,320 rules distilled from BIRD, 77% name nothing in the schema: they are prose
   * about meaning that a reader cannot check against the catalogue. Of the 21.5% that do name
   * a table, 77% name one the question's own answer uses. This arm asks whether *checkable*
   * rules behave differently from the pack as a whole — which is the content half of "the
   * memory is wrong", as opposed to the selection half every earlier arm attacked.
   */
  | 'full-grounded'
  /**
   * The pack with the aggregate claims removed, which is the write-side screen read on the read side.
   *
   * R294 partitioned 8,534 recorded questions by whether any claim in the pack asserted a count and got
   * one sign in both folds: −2.77pp on dev, −1.85pp on train for the aggregate half, and −0.23 / −0.34 for
   * the rest. On dev the aggregate half was also the *easier* half (59.3% against 55.3% answered without
   * memory), so difficulty cannot carry the difference.
   *
   * This arm exists because that reading is observational: the two halves are different questions. The
   * causal version filters the pack and asks the same questions again. It must run beside `full-one`,
   * because removing a claim from a two-item pack also shortens the pack, and a one-item pack is its own
   * treatment — the arm that changes both would attribute a dose effect to content.
   *
   * R300 ran it on 800 dev questions and it is **null**: −0.25pp [−1.50, +1.00] against `full`, and
   * 0.00pp on the 209 questions whose pack actually held an aggregate (one gained, one lost). The
   * observational partition was selection. The arm stays because the number it produced is the reason
   * the screen's default does not move, and because a later predicate has to be read on the same arm.
   */
  | 'full-declarative'
  /**
   * The complement: the pack holding only the aggregate claims.
   *
   * Without it `full-declarative` is compared against a mixed pack and the reading is "all of it" against
   * "most of it". With it the partition is the experiment: two halves of one store, the same questions,
   * the same size discipline.
   */
  | 'full-aggregate'
  /**
   * The pack is never shown before the first answer, only after a failure.
   *
   * Every arm so far puts guidance in front of the question, and iteration 80 measured what
   * that costs: about 1.7pp per rule injected, independent of what the rules say. This arm
   * follows the shape of a real correction loop instead — answer, notice the answer did not
   * work, retry with the experience in hand — so the pack is spent only on the questions that
   * failed, and only when there is something to explain.
   *
   * The failure signal is the only one available without the answer key: the query does not
   * execute, or it executes and returns nothing. That is what a deployed system can see.
   */
  | 'full-onretry'
  /**
   * The same corrections, distilled into an account of the failure instead of a rule.
   *
   * Every memory this project has measured stores a declarative rule: "questions that name
   * a race join results to races on raceId". The literature that reports gains stores
   * something else. ExpeL (arXiv 2308.10144) extracts insights by *comparing* failed and
   * successful attempts, and ReasoningBank (arXiv 2509.25140) reports that failure-derived
   * memories are where the guardrails come from. A rule says what is true; a repair says
   * what went wrong, why, what fixed it, and when that fix generalises.
   *
   * The pair exists in this lane already and has never been used as content: `output` is
   * the first attempt, `signal.after` is the correction, and the lane now also records how
   * the two results differed. This arm feeds exactly that pair to a distiller asked for a
   * contrastive account. Same timing as `full`, so the difference is the content.
   */
  | 'full-repair'
  /**
   * The repair account, spent only on a failed first answer.
   *
   * The content half and the timing half of the same hypothesis, together: if a repair
   * note is what a retry loop can act on, this is the arm that should beat both of its
   * parents. If it does not, the two effects are not additive and the interaction is the
   * finding.
   */
  | 'full-repair-onretry'
  /**
   * The retry, with no memory at all.
   *
   * The control that makes `full-onretry` readable. That arm's +1.14pp was measured
   * against `none`, and a second attempt — even a blind one — is itself a treatment: the
   * model sees its own failed query and a failure message it did not have before. Without
   * this arm the difference between "retrying helps" and "the memory helps a retry" is
   * unmeasurable, and the first published version of the retry result could not tell them
   * apart.
   */
  | 'retry-blank'
  /**
   * The same number of rules, chosen at random from the same pack.
   *
   * Without it, `full-grounded` differs from `full` in two things at once: which rules and how
   * many. Iteration 66 found no dose response, but a null there does not license a two-variable
   * experiment here — the control is one arm and it makes the comparison single.
   */
  | 'full-sampled'
  /**
   * The anchored arm, with the conservative default replaced by the condition check.
   *
   * Iteration 78's anchored arm recovered the pack's 4pp loss and gained almost nothing
   * (2 and 6 questions against `full`'s 10 and 11), because "change only what it justifies"
   * gives a wrong draft every benefit of the doubt. This arm keeps the order, the block and
   * the second call, and asks the model to apply an item whose `when` condition holds even
   * where the draft disagrees — the one part of a rule that speaks about this question
   * rather than about the question that taught it.
   */
  | 'full-anchored-conditional'
  /**
   * The anchored cell with the permission to leave the draft alone, and nothing else added.
   *
   * R18 put the anchored reading on the two things it always conflated: `full-anchored` writes
   * twice and shows the note, `anchor-blank` writes twice and shows nothing. The blank control
   * came back 4.00pp below no memory (p = 0.0336) and the anchored cell came back at exactly no
   * memory, so the note in that cell is worth +4.00pp against a control that also revises — but
   * the comparison still cannot say which half of the note did it. The block can only be a
   * candidate because of the instruction that tells the model it may ignore it; the instruction
   * is also the only part that survives when there is no block at all. This arm shows the same
   * block as `full-anchored` and swaps the instruction for the permissive one, so the two arms
   * differ in one sentence and in nothing else.
   */
  | 'full-anchored-hold'
  /**
   * The same permissive instruction over a second pass that injects nothing.
   *
   * The fourth cell of the 2×2 R18 left open. R18 has `anchor-blank` (revise, no block, the
   * instruction that refers to a block and is therefore absent) and `full-anchored` (revise, block,
   * the same instruction). It has no cell that varies the instruction on its own, so the +4.00pp
   * between those two is attributed to "the note" without anything separating the block from the
   * permission that the block's instruction happens to carry. This arm and `full-anchored-hold`
   * close the square: with them the four cells are (block, permissive) × (block, conservative),
   * (no block, permissive) × (no block, conservative), and the two main effects can be read off
   * separately for the first time.
   */
  | 'anchor-hold'
  /**
   * The same pack after utility-based deletion.
   *
   * Xiong et al. (arXiv 2505.16067) report that a retrieved record is followed closely
   * enough to propagate its error, and that deleting by observed utility beats deleting
   * by age: selective addition plus history-based deletion recovers about 10 points over
   * naive growth. The arm runs the pack over the fold's learn rows, credits a rule with a
   * failure when the answer it was injected into was wrong, and retires the rules so
   * credited before any held-out question is scored.
   */
  | 'full-validated'
  /**
   * The same pack with the rules that were measured to hurt removed, per question.
   *
   * `full-validated` retires rules whose record is *bad enough* — two decisive comparisons and a
   * two-thirds harm share — and `full-verified` keeps only rules that reproduced their own
   * correction, which in practice leaves 0.44 items per pack and therefore lands on `none` by
   * emptiness. Both are store-level filters, and both have been read against `full` on the same
   * questions, so neither can say whether a *smaller, filtered* pack is better than a smaller
   * pack of the same size. That comparison is the one the dose axis made necessary: R16 measured
   * the loss complete at the first item, so a filter that shrinks the pack has moved the dose as
   * well as the content, and the two have never been separated.
   *
   * This arm is the minority-drop reading of the literature's prescription. The fold's learn rows
   * score every rule by counterfactual (with it, without it), a rule whose record shows more harms
   * than helps is dropped, and **a rule with no record is kept** — the arm clears what was
   * measured to hurt and leaves the rest, which is what makes its dose comparable to `full`'s
   * rather than comparable to `none`'s.
   */
  | 'full-cleared'
  /**
   * The same number of rules removed at random, which is the only control that makes clearance a
   * treatment.
   *
   * Without it, `full-cleared` differs from `full` in two things at once: which rules survived and
   * how many. The dose axis says the size alone moves accuracy by about a point per item, so a
   * cleared cell above `full` could be reporting nothing more than "a smaller pack" — and this lane
   * has published that shape of inference before and had to withdraw it. So for each held-out
   * question this arm drops exactly the count `full-cleared` dropped for that question, chosen
   * uniformly from the same pack, keeping the retrieval order. The pair is then one variable: which
   * rules went.
   */
  | 'full-cleared-sampled'
  /**
   * The same corrections, injected as the raw events they are.
   *
   * Every memory arm in this record injects an *interpretation*: a rule states what is true about the
   * workspace, a repair note states why an attempt was wrong, a procedure states how a class of
   * questions is answered. All three are produced by a distiller that reads one correction and writes
   * prose, and Raw-RAG (arXiv 2610.30755) reports that this step is where the loss is: naive retrieval
   * over raw history beats the strongest agentic memory in six of seven benchmark-model settings, and
   * even complete access to the transformed store leaves a gap against the raw evidence, because the
   * relations and dependency paths an answer has to be derived from are the first thing summarising
   * throws away.
   *
   * This arm injects the event instead: the question that was asked, the query that came back wrong,
   * and the query that fixed it, all three verbatim. Nothing is phrased as a convention, so there is no
   * convention to imitate; nothing is generalised, so nothing can be generalised wrongly. It is the
   * same store, the same recall, the same character budget and the same position — one variable.
   */
  | 'full-raw'
  /**
   * Raw events from other questions on the same database, at the same size.
   *
   * The control that separates "this question's correction" from "raw SQL in the prompt". Without it a
   * `full-raw` cell above `full` could be reporting the form — worked examples rather than prose —
   * rather than the retrieval, and this record has already learned that the form alone can move a cell
   * by three points (the repair substrate, R14). Chosen from the same database at the same event count,
   * so vocabulary and size are held and only the subject changes.
   */
  | 'full-raw-shuffled'
  /**
   * The same prompt as `none`, with the question's own evidence sentence removed.
   *
   * `none` is not a bare prompt: it carries the schema, the question, and BIRD's per-question
   * `evidence` — about 142 characters of curated, human-written domain knowledge that the benchmark
   * itself vouches for. Every number this project has published was measured on top of it, and it has
   * never been removed. Three independent records price that removal on this benchmark: the BIRD paper
   * reports GPT-4 falling from 54.89 to 34.88 without it, Companion Agents (arXiv 2601.08838) tabulates
   * −12.7 to −18.4 points across three systems, and SEED (arXiv 2506.07423) −8.4 to −20.9.
   *
   * So this arm is not primarily a measurement of evidence. It is the **positive control this record
   * has never run**: every negative result here was produced by an instrument that has never been shown
   * to detect an effect anyone else can. If a manipulation with a replicated 8–20 point literature
   * effect comes back at zero on this panel, the panel is the finding and every null above it is
   * unreadable. If it comes back large, the panel is calibrated and the nulls are real.
   */
  | 'none-noevidence'
  /**
   * The same pack with the same abbreviation: `none-noevidence` plus the pack `full` carries.
   *
   * The fourth cell of the 2×2, and the reason the experiment is a factorial rather than two
   * one-variable tests. Every arm in this record is measured *on top of* the evidence sentence, so a
   * retrieved rule competes with a curated hint that already supplies the vocabulary and value mapping
   * the rule is trying to supply. If the pack is a substitute for that hint, removing the hint hurts
   * less where a pack is present; if the two are independent, it hurts the same. That interaction is
   * `(full − full-noevidence) − (none − none-noevidence)`, and no one-variable design can compute it.
   */
  | 'full-noevidence'
  /**
   * The same pack, reduced to the rules that reproduced their own correction.
   *
   * Every memory arm measured here is negative or null, and none of them asked the store to
   * demonstrate anything. A distilled rule is a claim that one correction generalises, and a
   * claim like that can be tested on its own case: hand the model the failure, the failed
   * attempt and the rules derived from it, and see whether the correction comes back. The
   * test runs on learn rows with a paired blank, so the retry's own repair rate is subtracted
   * rather than credited. Only the rules that supplied something survive; the arm asks whether
   * a store of demonstrated experience behaves differently from a store of plausible prose.
   */
  | 'full-verified'
  /**
   * The same number of rules, drawn from a different question in the same database.
   *
   * The missing cell of the mechanism table. `wrong-scope` measures foreign rules and is
   * inert, so a matching vocabulary is what makes the model follow a claim; `duplicate`
   * doubles the same pack and prices the dosage. This arm keeps the vocabulary, keeps the
   * size, and changes the content, which is the only comparison that says whether the harm
   * belongs to the retrieved case or to the mere presence of advice about this workspace.
   */
  | 'full-shuffled'
  /**
   * The same pack, reduced to the rules that repaired a case other than their own.
   *
   * The arm that follows from iteration 96. Reproducing its own correction makes a rule a
   * demonstration; repairing a different question makes it knowledge. Nothing in this project has
   * ever distinguished the two, so a store of 1,256 demonstrations has been injected as if it were
   * 1,256 lessons. The arm carries only the intersection, and its pack size is reported because a
   * store that admits nothing is a finding about the corpus rather than an arm that did nothing.
   */
  /**
   * The store's content, rebuilt for this question and discarded after it.
   *
   * Every previous arm injects what was **stored**: a rule distilled from a failure, rendered as it was
   * learned. Three recent results say that is the wrong object to persist — a stored abstraction that
   * carries an error regenerates it through retrieval and re-abstraction (*More Memory, Worse Agents*,
   * arXiv:2610.27406), replaying a retrieved experience verbatim causes negative transfer
   * (*MemHarness*, arXiv:2607.28272), and a flat pool of concrete memories degrades as the task set
   * grows (*STRATA*, arXiv:2610.19386) — and their common prescription is to keep the experience and
   * reconstruct the guidance on demand.
   *
   * This arm is that prescription at its cheapest: the same retrieval, one call that writes at most
   * `RECONSTRUCT_BUDGET` characters of advice for this question only, and nothing written back. It is
   * the cell this project's mechanism table has never had, because `full-raw` showed that injecting the
   * *case* instead of the abstraction changes nothing (−0.86pp, p = 0.76) — the case and the rule are
   * both persisted objects, and this arm persists neither.
   *
   * Its cost is one call per question, which the artefact records separately from the answer's.
   */
  | 'full-reconstructed'
  /**
   * The same call, from **another question's** notes.
   *
   * The reconstruction arm adds a call, and a call is an extra attempt: an arm that improves could be
   * buying a second chance rather than better guidance. The control holds the call, the prompt shape and
   * the budget fixed and changes only whose notes the writer sees, so `reconstructed − shuffled` is the
   * content and `shuffled − none` is the cost of asking at all.
   */
  | 'full-reconstructed-shuffled'
  | 'full-transferred'
  /**
   * The other substrate, measured by the same instrument.
   *
   * `full-verified` reduced the store to rules that reproduced their own correction, and R13 then
   * showed what those rules do elsewhere: 7.3% of the questions that needed help, 50% of those that
   * did not. The reading that followed — "a sentence about a correction loses the query pair that
   * made the correction mechanical" — is a claim about the *substrate*, and it was measured on one
   * substrate only.
   *
   * This arm runs the same probe, the same admission rule and the same pack budget over a store the
   * `repair` distiller built from the same corrections: three sentences that state what the attempt
   * did, why that returns the wrong answer, and what the correction changes. The two stores are then
   * paired question by question, so the comparison does not depend on two independent rates
   * agreeing to within the fold's noise.
   */
  | 'full-repair-verified'
  /**
   * The repair store, reduced to the accounts that repaired a case other than their own.
   *
   * R13's `full-transferred` for the other substrate, and the only arm that can answer the product
   * question R14 raised: the pair reproduces twice as much of its own corrections, so if it also
   * travels better, the memory line is alive on this benchmark; if it does not, the substrate was
   * never the constraint and no fourth content form will be.
   */
  | 'full-repair-transferred'
  /**
   * The same pack, with the model asked to *decide* applicability before answering.
   *
   * Iterations 63 and 64 showed that a rule can carry its condition and that the model
   * reads it, and that the answer still does not change for the better. What no arm has
   * tested is the difference between reading a condition and being required to return a
   * decision about it: MemHarness's critique step, where the model states whether a
   * memory applies before it is allowed to use it. One extra instruction, no extra call,
   * so the comparison with `full` isolates the requirement rather than the protocol.
   */
  | 'critique'
  | 'gated'
  | 'duplicate'
  | 'wrong-scope'
  | 'stated'
  | 'oracle'
  /**
   * The same pack, cut to a measured number of characters.
   *
   * Every arm so far varied either which claims were injected or how many. The one quantity that
   * has moved with accuracy in every comparison is the *size of the block*: one rule of about
   * 250 characters and one repair note of about 450 both cost accuracy, and 1.86 short rules
   * cost more than 1.00 long ones by about the same margin. These arms make that the independent
   * variable: same store, same retrieval, same question, a character budget the pack layer
   * enforces. `full` is the 1,200-character point.
   */
  | 'chars-150'
  | 'chars-300'
  | 'chars-600'
  | 'chars-900'
  /**
   * The other direction: two and four times the default budget.
   *
   * The store renders at about 590 characters per item, so an item is the unit the budget really
   * controls: 150 and 300 admit nothing, 600 admits one, and the 1,200 default admits 1.84. Every
   * existing dose arm therefore looked *down* the curve, where the points degenerate into `none`,
   * and the only recoverable finding was that harm shrinks when nothing is injected. These two
   * points make the axis 0, 1, 2, 3, 4 items so that harm can be tested as a function of quantity
   * in both directions rather than only recovered at the empty end.
   */
  | 'chars-1800'
  | 'chars-2400'
  /**
   * The no-memory arm, asked twice.
   *
   * The prompt is byte-identical to `none`, so every difference between the two is noise: the
   * provider is not deterministic at temperature 0, and this lane has been reporting effects
   * smaller than that difference. Measured on the dose run that motivated the arm: 4 questions
   * gained and 1 lost, +0.86pp, between two identical prompts — larger than the "memory helps a
   * retry" effect this project reported three times.
   *
   * An arm that measures the instrument rather than the treatment. It costs one call per
   * question and it is the only honest way to say whether a difference of one question means
   * anything.
   */
  | 'none-replica'
  /**
   * The pack restricted to rules that name something the *question* names.
   *
   * The relevance audit found that 210 of 350 packs named nothing the answer uses, and that the
   * 140 which did scored 43.6% against a 53.4% baseline: a rule sharing vocabulary with the
   * answer is followed, not weighed. The obvious repair is to keep only rules that share
   * vocabulary with the *question* — the entities the user actually said — and to inject nothing
   * when none does. It is the same store, the same recall and one filter, and it is the arm the
   * audit says should be tried before any claim about retrieval is made.
   */
  | 'full-asked'
  /**
   * The same corrections, stated as procedures with no case in them.
   *
   * The relevance audit's conclusion is that the nouns are the problem: a pack that names an
   * entity of the answer is followed and costs 2.6-2.8pp, a pack that names nothing is ignored and
   * costs nothing, and the longer the explanation the larger the loss. So the next form removes
   * the nouns: "when a question counts entities across a one-to-many join, aggregate after
   * filtering, because the join multiplies rows" has no table in it, nothing for the model to map
   * onto this question, and nothing to reproduce.
   *
   * This is the shape ExpeL's insights and ReasoningBank's strategies take, and the one form this
   * project has never tried. Enforced, not requested: the lane's `accept` filter refuses any
   * candidate naming a table or column of the database it was learned from.
   */
  | 'full-procedural'
  /**
   * The same corrections, stated as what a term denotes, and shown only where the term occurs.
   *
   * Every form above is advice, and advice has no referent: a sentence about how queries of a kind
   * are built cannot be checked against the question in front of the reader, so it is applied
   * wherever it is read. The corpus prices the alternative on the same questions — its own
   * 142-character definition of one term is worth 19-20pp while a pack of rules costs 0.71pp — and
   * the difference between those two objects is not wording, it is **grain**: a definition has a
   * key, so it can be retrieved by the text it is about, and it can only speak on a question that
   * contains that key.
   *
   * This arm stores that object. `payload.term` is a phrase copied from the question that taught
   * the entry; an entry whose term is not in its source question is refused at the door, and an
   * entry whose term is not in the held-out question is not rendered. Both predicates are over
   * text, both are enforced by `lexicon.ts` rather than requested from the model, and the second is
   * re-checked on the prompt that was actually sent (`V64`).
   *
   * It is the same corrections, the same folds and the same character budget as `full`. What
   * differs is what a memory item *is*.
   */
  | 'full-lexicon'
  /**
   * The procedural pack, cut to one item's worth of characters.
   *
   * The case-bearing pack has a measured dose: nothing under one item, 3.1pp at one item, the same
   * at two. The procedural pack has one point — 1.76 items, 1,064 characters, +0.86pp — and one
   * point cannot separate "procedures are cheap" from "procedures are cheap at this size". At 600
   * characters the pack carries one procedure where it carried two.
   */
  | 'chars-proc-600'
  /**
   * The full pack with exactly one rule withheld, chosen at random per question.
   *
   * Every claim this lane has made about a *rule* is observational. `attribution.ts` reports 267
   * harmful, 236 helpful and 1,206 neutral rules of the 1,709 ever injected, and it reports it from
   * the questions each rule happened to be injected on — which is not a random sample. A rule
   * retrieved by a hard question and withheld from an easy one looks harmful whatever it says.
   *
   * This arm is the cheapest design that makes the attribution causal. One rule is dropped per
   * question, the choice derived from the question's own text so the run is reproducible, and the
   * comparison is **paired within the question**: the same question, the same other rules, one rule
   * fewer. Pooled over the split, each rule contributes as many paired observations as there are
   * questions that drew it, and a group of rules — harmful, helpful, one-item packs, three-item
   * packs — contributes all of theirs.
   *
   * It does not identify a single rule's effect, and it is not meant to: at 1.86 rules per question
   * a rule is drawn about ten times, which is a distribution and not an estimate. What it can say is
   * whether the 267 harmful rules are harmful when the selection is random, which is the question
   * the next pruning decision turns on.
   */
  | 'loo'
  /**
   * The pack with the registration's own dead-weight list removed.
   *
   * R77 priced 74.8 rules of dead weight (95% 72.5–77.1) and `silenceTargets` turned the unsettled part
   * of it into a purchase order. This is the arm that acts on that order instead of buying more draws
   * for it: every rule the plan names is withheld at once, from every question, and the comparison is
   * `full` against `full` minus them, paired within the question.
   *
   * It is the first arm in this project that asks whether **removing** memory helps. Every previous arm
   * varied the pack against the empty context and found the whole component inside its own noise
   * (±1.4pp at 2,000 questions); a pruning has a different question and a much smaller ask, because it
   * changes 1.83 rules to 1.0 rather than 1.83 to 0.
   *
   * The rule set is not a knob. It is `looTargets`, read from the registration, so the arm deletes what
   * the file says and a dispatch cannot quietly prune something else — and a run that asks for this arm
   * without the plan is refused rather than measuring `full` under a second name.
   */
  | 'pruned'
  /**
   * The retry, retrieving the procedure by the *failure* rather than by the question.
   *
   * Every retrievable note in this project is found by comparing it to the question, and the
   * question does not say what failed. A note learned from "it returned nothing" is stored with
   * `scope.reasonCode = no-rows`, and at retry the same classifier runs on the failure the database
   * just produced, so the recall key is the failure instead of the topic.
   *
   * This is the arm the three misgivings about this memory design converge on: the content is a
   * procedure (no case to imitate), the moment is after a failure (no first impression to displace),
   * and the key is the thing that actually varies (what went wrong).
   */
  | 'retry-keyed'
  /**
   * The retry, told which spelling this database uses.
   *
   * R64 repaired 20 of the 98 rejected questions and 19 of those came out of the empty bucket; of
   * the 89 empty results, 32 read exactly the gold tables and filtered on a value the database does
   * not spell that way. `WHERE County = 'Alameda County'` against a column holding `'Alameda'` is
   * not a reasoning failure and re-reading the question cannot fix it, because the model has never
   * been shown the column's contents.
   *
   * So the second attempt is told, in one line per literal: what the query wrote, and what the
   * column actually holds. Built from the attempt's own text and a read of the database, at zero
   * model calls, which is why it costs the same 98 calls `retry-blank` costs.
   */
  | 'retry-values'
  /**
   * Three draws at a non-zero temperature, chosen by the largest agreeing group.
   *
   * The axis this project never varied. Every memory arm and every baseline has been one draw at
   * temperature 0, and the noise floor measured with an identical prompt (`none-replica`, 3-6
   * discordant questions) is the same size as every effect reported so far. Selection among several
   * draws is what the systems above 70% on the leaderboards do — CHASE-SQL with a selection model,
   * XiYan-SQL by voting — and it is measurable on this protocol for the cost of the extra draws.
   *
   * Three rather than five first, because the prefix of a five-draw sample *is* a three-draw sample:
   * one pass of five supplies both arms, so the curve over the number of draws costs nothing extra.
   */
  | 'sample-3'
  /** Five draws, largest agreeing group. The other end of the same pass. */
  | 'sample-5'
  /**
   * The same five draws, and the first one.
   *
   * The control that separates temperature from selection. Without it, any difference between
   * `sample-5` and `none` is attributable to either.
   */
  | 'sample-5-first'
  /**
   * The same five draws, one of them at random.
   *
   * The second control, and the harder one to argue with: a finite sample of a distribution contains
   * a better draw than its first element more often than chance, so "more candidates help" and "the
   * selector helps" produce the same sign. Only this arm says which.
   */
  | 'sample-5-random'
  /**
   * The best a selector could have done on the same five draws.
   *
   * Reads the answer key and is not deployable. It exists because the two failures it separates are
   * confused constantly: "the candidates were there and the choice was wrong" and "the candidates
   * were never there" call for opposite work. CHASE-SQL reports that gap as 14 points on BIRD
   * (self-consistency 68.84, upper bound 82.79), which is the largest quantity in their table and
   * the reason they built a selection model at all.
   *
   * Costs no calls: every draw is scored anyway so the chosen one can be measured.
   */
  | 'sample-5-oracle'
  /** The three-draw versions of the two controls, so a cheaper run still has them. */
  | 'sample-3-first'
  | 'sample-3-random'
  /** The ceiling on the same three draws: a cheaper run still needs to know where it stands. */
  | 'sample-3-oracle'
  /**
   * The same three draws, chosen by a model that reads them.
   *
   * Measured against `sample-3`, which selects by agreement on identical draws. The only difference
   * is the selector, which is what makes the comparison the answer to "is agreement enough?": it was
   * measured at +0.00pp while the ceiling on those draws was +5.43pp [3.14, 8.00], so the question
   * is now whether a reader of the candidates can reach any of what agreement left behind.
   *
   * Costs one call per question whose draws disagreed, and none where they all agreed — asking a
   * model to choose between three byte-identical queries measures nothing but its willingness to
   * answer.
   */
  | 'sample-3-model'
  /** The five-draw version of the model selector, for the run that has the draws anyway. */
  | 'sample-5-model'
  /**
   * The same three draws, and a model that is shown what each of them returns.
   *
   * The arm that follows from iteration 93's negative result. A selector over SQL text scored 18 of
   * 82 questions where a choice existed — the same as taking the first draw, against 35 for the best
   * of the three — because two queries that differ in one join condition read as two plausible
   * queries. The rows are the only signal that distinguishes them, and this lane already executes
   * every draw to compute agreement, so showing them costs nothing it has not already paid.
   */
  | 'sample-3-exec'
  /**
   * The same five draws, chosen by the execution-shape composite.
   *
   * R7.2a priced this composite on the draws a five-draw run had already recorded: on the 122
   * questions where the draws disagreed it scored 40.2% against 32.8% for the first draw, +7.38pp,
   * gained 11 and lost 2, exact McNemar p = 0.0225. That is the first positive selection number this
   * project has produced, and it is a simulation — the composite was applied to a recorded pool, so
   * it has no confidence interval of its own and has never been scored by the same judge as an arm.
   *
   * This arm is that measurement. It costs no calls: every draw is executed anyway to compute
   * agreement, and the five signals that vote here are the five that cleared their own gate
   * (`value-type`, `column-shape`, `empty`, `row-shape`, `duplicate-share`; `null-share` did not,
   * z = 1.23). The set is fixed in `SHAPE_VOTERS` rather than re-derived inside each fold, because a
   * selector that chooses its features on the data it is scored on reports the fit, not the feature.
   *
   * Its honest baseline is `sample-5-first`, not `none`: the composite can only act where a choice
   * exists, and charging it with the cost of the extra draws would be pricing temperature as
   * judgement.
   */
  | 'sample-5-exec'
  /**
   * Five draws, chosen by the same execution-shape composite as `sample-3-exec`.
   *
   * Registered by R67 and *not* present in this union when R67 was dispatched, which is the one
   * thing this arm's comment has to say that the others do not: the parser has accepted
   * `sample-<n>-<selector>` generically since the selectors were factored into one list, so the arm
   * was constructible, plannable and absent from the list the lane checks membership against. The
   * dispatch died in two seconds with `Unknown arm 'sample-5-exec'` — the right refusal, at the
   * right price, and a reminder that "the machinery is generic" is not the same claim as "the arm
   * exists". R66 wrote that sentence about itself; R67 did not.
   */
  | 'sample-5-shape'
  /**
   * The same five draws, chosen by one signal: the unit the answer is in.
   *
   * The composite's own ablation asked whether the set is worth more than its best part, and the
   * in-sample answer was that it is not: `value-type` alone takes 39.3% of the 40.2% the five take,
   * and never breaks a question the first draw had right. That reading cannot settle the question it
   * raises, because the member was picked by looking at the pool. This arm settles it out of sample,
   * on identical draws, and costs no calls — both selectors read the same five executions.
   *
   * It is the smallest arm in this table and the one that decides the most: if it matches
   * `sample-5-shape`, four signals and their maintenance are carrying nothing, and the honest
   * conclusion is that this verifier is one rule about units rather than a composite.
   */
  | 'sample-5-value'
  /**
   * The same five draws, chosen by what memory recalls about the shape of the answer.
   *
   * The fourth position for memory, and the only one this project has never priced. As a prompt
   * prefix it costs -3.14pp and always has. On retry it is worth +0.29pp over a retry with an empty
   * pack, which is nothing. As a selection feature its content never enters, because every selector
   * here reads result shapes. This arm reads a shape too — but a shape *recalled from other folds on
   * the same database*, which is the one thing a memory system has that a selector does not.
   *
   * It is deliberately the strongest version. Extraction and retrieval are assumed perfect: no rule
   * text, no relevance filter, no embedding. Only "on this database, how often did a result of this
   * shape turn out right", answered leave-one-fold-out. If a verifier with perfect recall cannot beat
   * the first draw, no verifier built out of the same signal can, and the next iteration should not
   * be spent building one.
   *
   * Costs the pool's draws and no calls of its own, and its honest baseline is `sample-5-first` for
   * the same reason the shape composite's is.
   */
  | 'sample-5-prior'
  /**
   * The same, keyed on the shape alone — the database deliberately forgotten.
   *
   * The two keys answer different questions and the previous pool says they disagree: with perfect
   * recall, `db-signature` nets **+1.27pp** over the first draw and the shape alone nets **+3.80pp**,
   * because 208 keys over 350 questions leave only 38 questions with any support while 118 keys leave
   * 53. A memory that insists on the database is a memory that has usually never seen this database.
   *
   * Both arms are free — they read the same pool — so the comparison is out of sample rather than an
   * argument about which key was right, and it is the same question the composite asked about its own
   * members: is the context worth the sparsity it buys.
   */
  | 'sample-5-prior-shape'
  /**
   * The same five draws, chosen by assertions a model wrote for *this* question.
   *
   * R71 priced the free half of CHESS's selection step and found it inert: `column-mention` 0.514,
   * `literal-match` 0.509, and the second was constant across the draws on 342 of 350 questions. The
   * diagnosis was not that the signals were weak but that they were not per-question facts — every
   * draw of a question shares the question's words, so a rule over those words cannot order the
   * draws. What the competitor buys with its writer is exactly the missing property: the assertions
   * are authored for this question against these results, so they differ between questions even when
   * the questions do not.
   *
   * This arm is that writer, and it is the one arm in this table whose cost is a call the pool did
   * not already pay: one per question, not one per candidate. The reply is held to a grammar of three
   * executable kinds and scored by arithmetic, so the model never grades its own work — it says what
   * a correct answer must contain, and code decides which draw contains it.
   *
   * If this does not clear the first draw, no per-question reader recovers the pool on this corpus
   * and the selection line closes; if it does, the 8.2 points CHESS reports are the price of reading
   * rather than a mechanism nobody here had tried.
   */
  | 'sample-5-assert'
  /**
   * Ten draws, and the first one.
   *
   * R67 priced five draws: the pool contains the right answer on **+8.85pp** more questions than
   * the first draw, and every selector made of execution shape recovers none of it. Selection can
   * only recover what generation produced, so the branch its own refutation names is *the pool* —
   * and the only quantity that decides whether width is the binding constraint is the ceiling at a
   * second width.
   *
   * `first` is not a formality here. Ten draws cost ten calls and return one answer, so the arm is
   * the price of width paid without a selector, and `sample-10-exec − sample-10-first` is the only
   * honest numerator. It is registered at k = 10 *beside* k = 5 in one dispatch because the draws
   * are already paid for: the first five of the ten are the five-draw pool, so the width effect
   * becomes a within-run paired difference instead of a comparison across two days, two caches and
   * two endpoint states.
   */
  | 'sample-10-first'
  /**
   * The ceiling on the same ten draws: the best a selector could have done.
   *
   * If the ceiling moves from +8.85pp to +12pp, ten draws bought three points and further widening
   * is buying less than linearly; if it does not move, the pool was already saturated at five and
   * the remaining gap is a selector problem after all. Both readings are decisions, which is more
   * than the published rows can say — they vary width, scaffold and judge at once.
   */
  | 'sample-10-oracle'
  /**
   * The same ten draws, chosen by the execution-shape composite.
   *
   * The share `(exec − first) / (oracle − first)` is the one number that is comparable across
   * baselines (Rule 14), and R67 measured it at 12.9% on five draws with every one of seven
   * signals' AUC intervals straddling 0.5. The question this arm answers is whether that share
   * *rises with width*: a selector that has no information cannot, and a measurement showing it
   * does would put R67's mechanism in doubt rather than the selector.
   */
  | 'sample-10-exec'
  /**
   * The same question with the schema annotated with a few values per column.
   *
   * The prompt has only ever carried the DDL, so every literal in every answer is a guess about a
   * column's contents: `'M'` or `'Male'`, `'1970-01-01'` or `'01/01/1970'`, `'Rock'` or `'rock'`.
   * MCS-SQL measures value samples as +4.8pp on BIRD dev — their largest single component, above
   * schema linking and above their selection step — and it is the only published lever left that
   * acts on the generator rather than on the choice among candidates.
   */
  | 'values'
  /**
   * The same question with the schema written as a semi-structured block instead of DDL.
   *
   * XiYan-SQL publishes the exact cell this arm tests: BIRD dev, DeepSeek, DDL schema 53.52, and
   * the same model and split with M-Schema 55.15 — +1.63 from the representation alone, with no
   * training, no retrieval and no memory. Our own baseline is 53.43 on that model, so the arm is a
   * direct test of a competitor's ablation on our harness rather than an analogy.
   *
   * What changes is placement, not information: values sit inside the column's parenthesis, the
   * primary key is marked rather than inferred, and the foreign keys are stated once as join
   * equations. This project has twice moved facts around without changing them and measured the
   * placement — a value annotation above the DDL at +0.29pp, the whole rule pack above it at
   * −2.86pp — which is why the arm is worth a dispatch: the same facts in the slot a reader
   * expects are worth two points elsewhere.
   */
  | 'm-schema'
  /**
   * The same question, written by a procedure that names its columns, grain and filters first.
   *
   * One of the three generators R7.1 needs, and the reason there are three rather than one: CHASE-SQL
   * draws its 21 candidates from different generation *procedures*, and its pool carries +13.95pp of
   * headroom where five draws from a single prompt carry +3.52pp. Sampling one prompt harder buys
   * more of the same mistake.
   *
   * What it targets: the errors that survive a direct attempt because nobody wrote down what the
   * answer had to look like — a join that multiplies rows because the grain was never stated, a
   * `distinct` that was needed and never asked for.
   */
  | 'gen-plan'
  /**
   * The same question, split into its sub-questions and answered in one composition.
   *
   * What it targets: the multi-hop joins a single pass collapses into one wrong join, and the
   * nested aggregates that a direct attempt flattens.
   *
   * The prompt requires the sub-answers outside any fence precisely so the extraction stays
   * unambiguous: `extractSql` takes the first fenced block, so reasoning written inside one would
   * be scored as the query.
   */
  | 'gen-decompose'
  /**
   * The same question with the schema pruned to the tables it names.
   *
   * MCS-SQL measures +2.1 points from schema linking alone with the same model, and CHASE-SQL names
   * schema linking as the primary cause of failure in nearly half its unsuccessful cases. This
   * pipeline has always sent every CREATE statement: on a BIRD database that is up to thirteen
   * tables for a question that needs two.
   *
   * Lexical rather than model-based, for the same reason every memory arm here is deterministic: a
   * model-based linker's contribution cannot be separated from the model's variance on the same
   * questions, and this project has ten iterations of evidence about what that costs an argument.
   */
  | 'linked'
  /**
   * The additive variant: every table kept, the ones the question names moved to the front.
   *
   * `linked` measures -9.58pp at p=6.4e-21 over 1,534 questions, with errors where a gold table is
   * absent going from 107 to 291 and 44 predictions losing their `FROM`. A pruner decides before the
   * SQL exists, so when it is wrong the model cannot ask for what it cannot see -- there is no
   * threshold at which that stops being true. This arm cannot lose a table: it reorders and it
   * labels, and both are recoverable by a reader that ignores them.
   */
  | 'linked-additive'
  /**
   * The same additive form, ordered by what similar *training* questions read.
   *
   * `linked-additive` orders by lexical anchors, and the free measurement says that signal reaches a
   * clean ordering on 42.89% of the dev split against 56.65% for the retrieved one: +13.75pp of
   * clean orderings, p < 1e-4, at zero model calls. The two arms differ in one decision -- which
   * tables come first -- and in nothing else, so the paired comparison between them prices the
   * signal rather than the mechanism.
   *
   * The gold table sets it reads belong to the other folds' questions, never to the question being
   * ordered for: the lane's cross-fitting already holds the rows that are not in the current fold,
   * and a training question's gold query is supervision the benchmark gives away.
   */
  | 'recall-order'
  /**
   * The nearest training questions' gold queries, shown as worked examples.
   *
   * Every other arm in this lane shows the model *text about* a correction — advice, a repair, a
   * definition, a reordering. This one shows it a question that was answered and the query that
   * answered it, which is the content `oracle` injects when it injects the memory item whose
   * evidence is this question (+33.14pp, 115 gained against 1 lost). `oracle` is not deployable; a
   * neighbour from the same database is, because a training question's gold query is supervision
   * the corpus already gives away and the fold that is being scored never sees its own rows.
   *
   * Prompt-identical to `none` except for one appended block capped at the length `full`'s pack
   * carries, so the comparison against `full` is between two prompts of the same size that contain
   * different things — guidance distilled from corrections against examples drawn from the corpus.
   */
  | 'examples';

/**
 * What a sampling arm asks for, read from its name.
 *
 * The arm names carry the design — `sample-<n>[-<selector>]` — and a table beside them would be a
 * second place to change when one of them changes. It lives here rather than in the lane because
 * two places now read it: the fold that takes the draws, and the aggregation that applies the memory
 * prior after every fold is known. A lane-local parser read from a second site is how
 * `full-validated` came to exist in one file and not the other.
 */
/**
 * The selectors an arm name can carry, in the order the pattern tries them.
 *
 * The list is the single source of truth: the pattern below is built from it, so a new selector
 * cannot be added to the type and forgotten by the parser, and a name the parser accepts cannot be
 * missing from the type. `prior-shape` sits after `prior` because the alternation is ordered and a
 * prefix that matches would otherwise leave the rest of the name unconsumed.
 */
export const SAMPLING_SELECTORS = [
  'first',
  'random',
  'oracle',
  'model',
  'exec',
  'shape',
  'value',
  'prior-shape',
  'prior',
  // R73: the selector reads assertions a model wrote *for this question*, and every other selector
  // in this list reads the candidates themselves. It sits last because the alternation is ordered
  // and `assert` shares no prefix with the others, which is the property the previous comment is
  // about.
  'assert',
] as const;

export type SamplingSelector = 'majority' | (typeof SAMPLING_SELECTORS)[number];

const SAMPLING_PATTERN = new RegExp(`^sample-(\\d+)(?:-(${SAMPLING_SELECTORS.join('|')}))?$`);

export function samplingSpecOf(
  arm: string,
): { readonly n: number; readonly selector: SamplingSelector } | undefined {
  const match = SAMPLING_PATTERN.exec(arm);
  if (match === null) return undefined;
  const n = Number(match[1]);
  if (!Number.isInteger(n) || n < 2) return undefined;
  // The pattern's capture group is built from `SAMPLING_SELECTORS`, so a matched suffix is one of
  // them; the assertion records that rather than re-deciding it with a chain of comparisons whose
  // final fallback no test could ever reach.
  const suffix = match[2] as (typeof SAMPLING_SELECTORS)[number] | undefined;
  return { n, selector: suffix ?? 'majority' };
}

/**
 * Which memory a prior arm reads.
 *
 * `sample-5-prior` looks a result up under what the database taught; `sample-5-prior-shape` under the
 * shape alone. Both are selectors over the same pool, so the mapping from a name to a scope is a
 * one-line function rather than a second table: an arm whose name says nothing about its key would be
 * an arm a reader has to open the lane to understand.
 */
export function priorScopeOf(selector: SamplingSelector): PriorScope | undefined {
  if (selector === 'prior') return 'db-signature';
  if (selector === 'prior-shape') return 'signature';
  return undefined;
}

/**
 * Every optional arm, as a table keyed by the union itself.
 *
 * A plain array would let a new `SqlArm` variant exist without a string to select it —
 * which is exactly what happened: `full-validated` was added to a lane's local copy of
 * the union, the lane's `ARMS.has('full-validated')` compiled, and `parseArms` rejected
 * the name at runtime. A `Record` over the union makes the omission a compile error, and
 * deriving the array from it means the two cannot drift again.
 */
const OPTIONAL_ARM_TABLE: Record<Exclude<SqlArm, 'none' | 'full'>, true> = {
  'full-narrow': true,
  'full-plain': true,
  'full-advisory': true,
  'none-advisory': true,
  'full-prohibitive': true,
  'full-corroborated': true,
  'full-one': true,
  'full-accepted': true,
  'full-grounded': true,
  'full-declarative': true,
  'full-aggregate': true,
  'full-sampled': true,
  'full-onretry': true,
  'full-repair': true,
  'full-repair-onretry': true,
  'retry-blank': true,
  'full-late': true,
  'full-anchored': true,
  'full-anchored-conditional': true,
  'full-anchored-hold': true,
  'anchor-hold': true,
  'anchor-blank': true,
  'full-validated': true,
  'full-cleared': true,
  'full-cleared-sampled': true,
  'full-raw': true,
  'full-raw-shuffled': true,
  'none-noevidence': true,
  'full-noevidence': true,
  critique: true,
  gated: true,
  duplicate: true,
  'wrong-scope': true,
  stated: true,
  oracle: true,
  'chars-150': true,
  'chars-300': true,
  'chars-600': true,
  'chars-900': true,
  'chars-1800': true,
  'chars-2400': true,
  'none-replica': true,
  'full-asked': true,
  'full-procedural': true,
  'full-lexicon': true,
  'chars-proc-600': true,
  loo: true,
  pruned: true,
  'retry-keyed': true,
  'retry-values': true,
  'sample-3': true,
  'sample-5': true,
  'sample-5-first': true,
  'sample-5-random': true,
  'sample-5-oracle': true,
  'sample-3-first': true,
  'sample-3-random': true,
  'sample-3-oracle': true,
  'sample-3-model': true,
  'sample-3-exec': true,
  'sample-5-exec': true,
  'sample-5-shape': true,
  'sample-5-value': true,
  'sample-5-prior': true,
  'sample-5-prior-shape': true,
  'sample-5-assert': true,
  'sample-5-model': true,
  // R69: the width ladder. Ten draws, three selectors, registered beside the five-draw arms in the
  // same dispatch so the ceiling's *delta* is paired within a run rather than across two.
  'sample-10-first': true,
  'sample-10-oracle': true,
  'sample-10-exec': true,
  values: true,
  'm-schema': true,
  'gen-plan': true,
  'gen-decompose': true,
  linked: true,
  'linked-additive': true,
  'recall-order': true,
  examples: true,
  'full-verified': true,
  'full-shuffled': true,
  'full-consolidated': true,
  'full-reconstructed': true,
  'full-reconstructed-shuffled': true,
  'full-transferred': true,
  'full-repair-verified': true,
  'full-repair-transferred': true,
};

export const OPTIONAL_ARMS: readonly Exclude<SqlArm, 'none' | 'full'>[] = Object.keys(
  OPTIONAL_ARM_TABLE,
) as readonly Exclude<SqlArm, 'none' | 'full'>[];

/**
 * Parse `SOTA_ARMS`.
 *
 * `none` and `full` are not optional: they are the comparison the whole lane
 * exists to make, so a caller cannot switch them off by omission.
 */
export function parseArms(raw: string | undefined): Set<SqlArm> {
  const wanted = new Set<SqlArm>(['none', 'full']);
  for (const name of (raw ?? OPTIONAL_ARMS.join(',')).split(',')) {
    const trimmed = name.trim();
    if (trimmed === '') continue;
    // `none` and `full` are always measured, and saying so explicitly is the natural way to write
    // an arm list: a dispatch that named them was rejected as "Unknown arm 'full'" after the job
    // had already installed, built and restored its cache. Redundant is not wrong, and a parser
    // that refuses the obvious invocation is a parser that will be worked around.
    if (trimmed === 'none' || trimmed === 'full') continue;
    if (!(OPTIONAL_ARMS as readonly string[]).includes(trimmed)) {
      throw new RangeError(`Unknown arm '${trimmed}'; known arms are ${OPTIONAL_ARMS.join(', ')}`);
    }
    wanted.add(trimmed as Exclude<SqlArm, 'none' | 'full'>);
  }
  return wanted;
}

/**
 * The arm-versus-arm comparisons this project has pre-registered.
 *
 * Every arm in this lane is reported against `none`, and an arm that selects among draws has an
 * honest baseline of `sample-5-first` rather than `none` — the draw it would have taken had it
 * decided nothing. Until now those pairs were computed after the run, in a script outside the
 * repository, which means the numbers in the progress log had no committed derivation and the pairs
 * themselves were chosen with the artefact in hand.
 *
 * This table is the fix: the comparisons are declared here, before a run, and the artefact carries
 * them. A row whose arms did not both run is simply absent, so a run that omits one of a pair cannot
 * produce half a comparison.
 *
 * Each pair names the control it actually needs. A selector among draws is paired with the first
 * draw; a generator is paired with the replicate of the direct prompt, because both make one call and
 * the difference between them is the prompt rather than the draw count.
 */
export type ContrastSpec = {
  readonly label: string;
  readonly treatment: Exclude<SqlArm, 'none' | 'full'>;
  readonly control: Exclude<SqlArm, 'none' | 'full'>;
};

export const CONTRASTS: readonly ContrastSpec[] = [
  { label: 'shape vs first draw', treatment: 'sample-5-shape', control: 'sample-5-first' },
  { label: 'value vs first draw', treatment: 'sample-5-value', control: 'sample-5-first' },
  { label: 'shape vs value', treatment: 'sample-5-shape', control: 'sample-5-value' },
  { label: 'prior vs first draw', treatment: 'sample-5-prior', control: 'sample-5-first' },
  { label: 'prior vs shape', treatment: 'sample-5-prior', control: 'sample-5-shape' },
  { label: 'prior-shape vs first draw', treatment: 'sample-5-prior-shape', control: 'sample-5-first' },
  { label: 'prior-shape vs prior', treatment: 'sample-5-prior-shape', control: 'sample-5-prior' },
  { label: 'm-schema vs direct', treatment: 'm-schema', control: 'none-replica' },
  { label: 'gen-plan vs direct', treatment: 'gen-plan', control: 'none-replica' },
  { label: 'gen-decompose vs direct', treatment: 'gen-decompose', control: 'none-replica' },
  { label: 'model selector vs agreement', treatment: 'sample-5-model', control: 'sample-5' },
  { label: 'exec selector vs agreement', treatment: 'sample-3-exec', control: 'sample-3' },
];

/** One pre-registered pair, measured on the questions both arms answered. */
export type ContrastRow = {
  readonly label: string;
  /** `treatment - control`, in percentage points. */
  readonly deltaPp: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
  readonly p: number;
  readonly n: number;
  readonly treatmentAccuracy: number;
  readonly controlAccuracy: number;
  readonly gained: number;
  readonly lost: number;
};

/**
 * The pre-registered pairs that both arms of actually ran.
 *
 * Paired on the questions both answered, never on a union: an arm that skipped a question has no
 * outcome there, and imputing one would make the difference a measurement of the imputation.
 */
export function contrastTable(
  rows: readonly ArmRow[],
  specs: readonly ContrastSpec[] = CONTRASTS,
  seed = 7,
  resamples = 10_000,
): readonly ContrastRow[] {
  const out: ContrastRow[] = [];
  for (const spec of specs) {
    const scored = rows.filter(
      (row) => row.arms[spec.treatment] !== undefined && row.arms[spec.control] !== undefined,
    );
    if (scored.length === 0) continue;
    const comparison = comparePaired(
      scored.map((row) => row.arms[spec.control] === true),
      scored.map((row) => row.arms[spec.treatment] === true),
      seed,
      resamples,
    );
    out.push({
      label: spec.label,
      deltaPp: comparison.delta * 100,
      ciLowPp: comparison.deltaCI.low * 100,
      ciHighPp: comparison.deltaCI.high * 100,
      p: comparison.p,
      n: comparison.n,
      treatmentAccuracy: comparison.treatmentAccuracy,
      controlAccuracy: comparison.baselineAccuracy,
      gained: comparison.gained,
      lost: comparison.lost,
    });
  }
  return out;
}

/**
 * One control arm, compared to `full` on the questions both answered.
 *
 * Every arm in this lane was previously described by its delta against `none`, and
 * the difference between two arms was read as the difference of two deltas. That
 * point estimate is exact - both are measured on the same questions against the same
 * baseline - but its interval was not: two intervals against a shared baseline say
 * nothing about the difference between the arms, and this project has already
 * published one comparison that was wrong by a factor of two for exactly that
 * reason. Pairing the arms directly gives the difference an interval and a p-value.
 */
export type ArmPair = {
  readonly arm: string;
  /** `arm - full`, in percentage points; negative means the arm did worse. */
  readonly deltaPp: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
  readonly p: number;
  readonly n: number;
  /** Questions `full` got right and this arm got wrong. */
  readonly lost: number;
  /** Questions this arm got right and `full` got wrong. */
  readonly gained: number;
};

export type ArmRow = {
  readonly full: boolean;
  readonly arms: Readonly<Record<string, boolean | undefined>>;
};

/**
 * Every optional arm present in the rows, paired against `full`.
 *
 * Only questions where the arm actually answered are paired: an arm that was not
 * configured for a case has no outcome, and treating its absence as a failure would
 * invent one.
 */
export function armPairsAgainstFull(
  rows: readonly ArmRow[],
  seed = 7,
  resamples = 10_000,
): readonly ArmPair[] {
  const names = new Set<string>();
  for (const row of rows) {
    for (const [name, value] of Object.entries(row.arms)) {
      if (value !== undefined) names.add(name);
    }
  }
  const pairs: ArmPair[] = [];
  for (const name of [...names].sort()) {
    // No guard for the empty case: `names` was built from the rows themselves and only from
    // entries whose value is defined, so every name here has at least one row. The guard
    // that used to sit on this line could not be reached, and an unreachable branch in a
    // comparison function is a branch nobody has ever exercised.
    const scored = rows.filter((row) => row.arms[name] !== undefined);
    const comparison = comparePaired(
      scored.map((row) => row.full),
      scored.map((row) => row.arms[name] === true),
      seed,
      resamples,
    );
    pairs.push({
      arm: name,
      deltaPp: comparison.delta * 100,
      ciLowPp: comparison.deltaCI.low * 100,
      ciHighPp: comparison.deltaCI.high * 100,
      p: comparison.p,
      n: comparison.n,
      lost: comparison.lost,
      gained: comparison.gained,
    });
  }
  return pairs;
}

/**
 * One question's outcome under every arm it was asked, keyed by arm name.
 *
 * `ArmRow` above holds the same information in the shape the lane has: a fixed `full` column and a map
 * of controls. That shape cannot express a contrast between two *controls*, and R25 registers one:
 * `full-accepted` against `full-one`, because the question is whether the admission decision beats
 * truncation, and `full` differs from both by an item. Widening `ArmRow` would change a type five call
 * sites depend on; a second, narrower input does the job and says so.
 */
export type ArmOutcomes = Readonly<Record<string, boolean | undefined>>;

/**
 * Two named arms, paired on the questions both answered.
 *
 * The same estimator as `armPairsAgainstFull` and for the same reason: a difference of two deltas is a
 * point estimate with no interval, and this record has already had to withdraw one comparison computed
 * that way. `undefined` when no question carries both arms, which is the honest answer for a pair
 * nothing measured — not a zero.
 */
export function armPairBetween(
  rows: readonly ArmOutcomes[],
  left: string,
  right: string,
  seed = 7,
  resamples = 10_000,
): ArmPair | undefined {
  const scored = rows.filter((row) => row[left] !== undefined && row[right] !== undefined);
  if (scored.length === 0) return undefined;
  const comparison = comparePaired(
    scored.map((row) => row[right] === true),
    scored.map((row) => row[left] === true),
    seed,
    resamples,
  );
  return {
    arm: left,
    deltaPp: comparison.delta * 100,
    ciLowPp: comparison.deltaCI.low * 100,
    ciHighPp: comparison.deltaCI.high * 100,
    p: comparison.p,
    n: comparison.n,
    lost: comparison.lost,
    gained: comparison.gained,
  };
}

/**
 * How many of one arm's prompts carried the framing that arm declares.
 *
 * The failure this counts against is the one this project keeps finding: an arm named in a
 * dispatch, a table entry that never matched, and a cell that measured the control and reported the
 * difference as zero. `full-advisory` and `full` are one paragraph apart, so "the sentence cost
 * nothing" and "the sentence was never sent" are the same reading unless something counts.
 */
export type { EvidenceDelivery, FramingDelivery } from '@agentix-e/microglia/protocol';


/**
 * The two things a pack can contain.
 *
 * `rule` is a declarative claim about the workspace; `repair` is an account of one
 * failure — what the attempt did, why it was wrong, what fixed it. The distinction is the
 * content half of the experiment, so it is a type rather than a convention: a lane that
 * grows a third form has to name it here and say which label it renders under.
 */
export type PackKind = 'rule' | 'repair' | 'raw' | 'lexicon' | 'example' | 'value';

/**
 * What the dataset's own per-question knowledge is called in the prompt.
 *
 * A constant rather than a literal in three places, because `V47` has to look for the block it
 * renders. The check reads the *sent prompt* for exactly this string followed by exactly the row's
 * evidence, so a label and a check that drifted apart would report the ablation as broken when it was
 * only renamed — and this record has spent two dispatches on instruments that could not recognise
 * their own payload.
 */
export const EVIDENCE_LABEL = 'Evidence (may be wrong; it is external knowledge):';

/**
 * The evidence block for one question, or the empty string when it has none.
 *
 * BIRD attaches a curated sentence to every question in this panel (25 to 468 characters, mean 142),
 * and the shipped prompt renders it above everything the arm adds. `none-noevidence` and
 * `full-noevidence` render the empty string here and nothing else changes, which is what makes the
 * ablation one variable rather than a new prompt.
 */
export function evidenceBlockOf(evidence: string): string {
  return evidence === '' ? '' : `${EVIDENCE_LABEL}\n${evidence}`;
}

const PACK_LABEL: Record<PackKind, string> = {
  rule: 'Workspace conventions learned from earlier corrections:',
  repair: 'Repairs of earlier failures, each with the reason it was wrong and the change that fixed it:',
  raw: 'Earlier questions on this database, each with the query that returned a wrong result and the query that corrected it:',
  // A definition is the only block in this lane whose scope is the words in front of the reader:
  // every line names a phrase the question itself contains. The heading says so, because a reader
  // who takes the block for advice applies it to the whole question.
  lexicon: 'What the terms in this question are known to denote in this database:',
  // The one block whose content is a query known to be right rather than a claim about one. The
  // heading names the source, because a reader who takes these for corrections tries to apply a
  // "fix" to a query that was never broken.
  example:
    'Worked examples from this database: each is a question it was asked, followed by the query that answered it:',
  // The only block in this lane whose content is the database itself rather than something learned
  // from a run: a spelling the column holds. The heading names the source, because a reader who
  // takes these for corrections will try to repair a query that was only mistyped.
  value: 'How this database spells the values this question names:',
};

/**
 * How a pack is addressed, when an arm changes the register rather than the content.
 *
 * `advisory` appends one sentence after the block — the *same* sentence whether or not there is a
 * block, so `none-advisory` and `full-advisory` differ by the pack and nothing else. `prohibitive`
 * replaces the heading, classifying the same statements as records of failures. They are mutually
 * exclusive by type: an arm that both doubted and damned its block would measure neither.
 */
export type PackStanding = 'advisory' | 'prohibitive';

/**
 * The advisory sentence, byte-identical in every arm that carries it.
 *
 * Three clauses, because the diagnosis has three parts: the block is not instruction but a record
 * of earlier corrections, it is fallible, and applicability is conditional per item. It is phrased
 * to hold when the block is absent ("any notes above"), which is what lets the control arm carry the
 * identical string instead of a variant of it — a control with different text is not a control.
 */
export const ADVISORY_SENTENCE =
  'Any notes above are a record of earlier corrections, not instructions: they may be incomplete, ' +
  'stale or wrong, each holds only under the condition it states, and a note whose condition does ' +
  'not hold for this question should be ignored.';

/**
 * The heading that classifies the block as error records instead of as workspace facts.
 *
 * It keeps every statement usable — a correction is what an error record contains — and moves only
 * what the block is claimed to be. A variant that asked the reader to treat each statement as the
 * mistake rather than the fix would invert the meaning of every item and measure misreading instead
 * of register.
 */
export const PROHIBITIVE_HEADING =
  'Records of mistakes made in earlier attempts here. Each line is a correction to one of them, ' +
  'not a description of this workspace:';

/**
 * The standing each arm delivers its block under, keyed by the arm itself.
 *
 * A table over the union rather than a parameter at the call site, for the reason the pack kind is
 * one: the standing is a property of the arm, and an arm told twice would eventually be told two
 * different things. It lives here rather than in the lane so that an arm's rendering can be tested
 * without a database — the run costs three thousand calls and the rendering costs nothing, so the
 * rendering is the part that gets checked before the dispatch rather than after it.
 */
export const ARM_STANDING: Partial<Record<SqlArm, PackStanding>> = {
  'full-advisory': 'advisory',
  'none-advisory': 'advisory',
  'full-prohibitive': 'prohibitive',
};

export type PromptInput = {
  readonly question: string;
  readonly evidence: string;
  readonly ddl: string;
  /** The rendered pack, or '' when the arm injects nothing. */
  readonly pack: string;
  /** Whether the arm states the workspace convention explicitly. */
  readonly stated: boolean;
  readonly convention: ConventionSpec | undefined;
  /**
   * Whether the prompt requires an applicability decision per item before the query.
   *
   * A requirement, not a suggestion: the instruction names the output shape and says
   * the query may only use the items marked `apply`. Asking the model to *remember* a
   * condition is what the `when` field already does; asking it to *return* one is a
   * different task, and the difference is what this arm measures.
   */
  readonly critique?: boolean;
  /**
   * What the block is, in the prompt's own words.
   *
   * A repair note and a rule are different objects, and calling a repair note a
   * "convention" would ask the reader to apply a story about a failure as if it were a
   * fact about the workspace. The default is the rule wording, unchanged, because every
   * published number was produced with it and a silent re-wording would move the baseline
   * under the comparison.
   */
  readonly packKind?: PackKind;
  /**
   * How the block is addressed, when an arm changes the register rather than the content.
   *
   * Absent is the shipped wording, and every published number was produced with it: a silent
   * re-wording would move the baseline under every comparison in the record. Present, it either
   * appends the advisory sentence or replaces the heading with the error one — never both, because
   * the arms that set it are testing one of the two.
   */
  readonly standing?: PackStanding;
  /**
   * Where the pack sits relative to the question.
   *
   * `before` is what every published number was produced under: schema, evidence, pack,
   * then the question. `after` puts the question first and the pack last, which is the
   * only change in the `full-late` arm and exists so that the anchoring arm has a control
   * with the same order. Position is a confound that costs one line to hold fixed and a
   * whole iteration to discover afterwards.
   */
  readonly packPosition?: 'before' | 'after';
  /**
   * Which procedure writes the query.
   *
   * `direct` is the incumbent and the default, and it adds nothing: every number this project has
   * published was produced by that string, so a generator that changed it by default would move the
   * baseline under every comparison in the record.
   *
   * The other two exist because of one measurement in someone else's ablation. CHASE-SQL's candidate
   * pool carries +13.95pp of headroom over a single query, and it draws those candidates from three
   * different *procedures*, not from one procedure at three temperatures. Five samples from one
   * prompt are five versions of the same misreading — our own oracle over five homogeneous draws is
   * worth +3.52pp, a quarter of theirs — so the pool is the thing to widen before any selector is
   * built for it.
   */
  readonly generator?: GeneratorKind;
};

/** How a query is produced, as distinct from what it is shown. */
export type GeneratorKind = 'direct' | 'plan' | 'decompose';

/**
 * What each procedure asks for before the query.
 *
 * Each ends with the same contract: the reasoning is plain text outside any fence, and the query is
 * the only fenced block. `extractSql` takes the first fence it finds, so a plan written inside one
 * would be extracted as the answer and the arm would score a paragraph as SQL.
 */
const GENERATOR_PREAMBLE: Record<GeneratorKind, string> = {
  direct: '',
  plan:
    'Before writing the query, write at most three lines naming: the columns the answer needs, the ' +
    'grain of one row of the answer, and every filter the question imposes. Write those lines as ' +
    'plain text, outside any fence. Then write the query that follows from them.',
  decompose:
    'Before writing the query, split the question into the sub-questions it actually contains and ' +
    'answer each in one short line. Write those lines as plain text, outside any fence. Then write ' +
    'the single query that answers all of them at once.',
};

export function promptFor(input: PromptInput): string {
  const preamble = GENERATOR_PREAMBLE[input.generator ?? 'direct'];
  const heading =
    input.standing === 'prohibitive' ? PROHIBITIVE_HEADING : PACK_LABEL[input.packKind ?? 'rule'];
  const packBlock = input.pack === '' ? '' : `${heading}\n${input.pack}`;
  // Appended whether or not there is a block, and by that alone it is the control: the arm that
  // carries the sentence and no pack, and the arm that carries it and a pack, are one paragraph of
  // difference apart. A sentence that spoke about "the conventions above" would render as a dangling
  // reference in the control and the two cells would stop being comparable.
  const standingBlock = input.standing === 'advisory' ? ADVISORY_SENTENCE : '';
  const critiqueBlock =
    input.pack === '' || input.critique !== true
      ? ''
      : 'Before writing the query, decide for each item in that block whether it applies to this question. ' +
        'Write one line per item, in the form `<id>: apply` or `<id>: skip`, followed by one clause of reasoning. ' +
        'Then write the query, and use only the items you marked apply.';
  const question = `Question: ${input.question}`;
  const before = input.packPosition !== 'after';
  return [
    'You write one SQLite query that answers the question exactly.',
    'Return the SQL only, in a ```sql fence, with no explanation.',
    'Use only the tables and columns in the schema. Prefer explicit JOINs. Do not invent columns.',
    preamble,
    `Schema:\n${input.ddl}`,
    evidenceBlockOf(input.evidence),
    input.stated && input.convention !== undefined ? `Workspace convention:\n- ${input.convention.sentence}` : '',
    ...(before ? [packBlock] : [question, packBlock]),
    // After the critique instruction, not before it: that instruction says "each item in that
    // block", and a paragraph inserted between the block and the instruction would leave it
    // pointing at prose. Where it lands for every other arm — immediately after the pack, and
    // immediately before the question — is what the advisory cell is meant to test: the last thing
    // read is permission to disagree.
    critiqueBlock,
    standingBlock,
    ...(before ? [question] : []),
  ]
    .filter((line) => line !== '')
    .join('\n\n');
}

/**
 * The generated SQL for a question, remembered across folds.
 *
 * Cross-fitting evaluates every question exactly once, but *learns* from the other
 * k−1 folds — so the same question's learning-pass generation is requested once
 * per fold it appears in, four times at k=5. Those requests are identical: the
 * prompt is built from the question, its evidence, and the schema, none of which a
 * memory can change, and the call is made at temperature 0. Asking four times pays
 * four times for one answer and, if the endpoint is flaky, turns one failure into
 * four identical failures.
 *
 * The cache is therefore a *deduplication of identical work*, not a shortcut: it
 * is keyed by the question id, it stores the reply text before parsing, and a
 * failure is stored as a failure so the retry policy is not silently re-run in a
 * later fold.
 */
export class GenerationCache {
  private readonly entries = new Map<string, string>();
  private hits = 0;
  private misses = 0;

  public has(key: string): boolean {
    return this.entries.has(key);
  }

  public get(key: string): string | undefined {
    return this.entries.get(key);
  }

  public set(key: string, reply: string): void {
    this.entries.set(key, reply);
  }

  /** A hit is a call not made; the counts travel with the artefact. */
  public count(hit: boolean): void {
    if (hit) this.hits += 1;
    else this.misses += 1;
  }

  public get stats(): { readonly hits: number; readonly misses: number; readonly size: number } {
    return { hits: this.hits, misses: this.misses, size: this.entries.size };
  }
}


/**
 * The four checks every transfer measurement is held to.
 *
 * Shared between the two substrates rather than written twice, because the second one exists only to
 * be compared with the first: a repair measured by a lighter rule would produce a number that cannot
 * be set beside the rule's. The ids differ and the logic does not, and the ids are arguments so that
 * the published ones (V15, V16, V17, V33) could not be renamed by a refactor.
 */


export type {
  ProtocolGateInput,
  ScenarioGateInput,
  TransferGateInput,
  ValidityGate,
} from '@agentix-e/microglia/protocol';

/**
 * The SQL lane's gate input: the protocol's fields plus the two a lane that executes can supply.
 *
 * `goldExecRate` stays required here even though the protocol treats it as optional, because this
 * lane can always compute it and a required field that goes missing is a compile error rather than a
 * silently absent gate. The protocol's optionality exists for the lane that *cannot* execute a gold
 * answer, and this is not that lane.
 */
export type GateInput = ProtocolGateInput & { readonly goldExecRate: number };

/**
 * The instrument-validity gates.
 *
 * These do not ask whether the mechanism worked. They ask whether the run can
 * support *any* claim: the pack was non-empty, the split was a partition, the
 * model answered, the dataset executed, the controls injected something, the
 * channel works, and the endpoint answered reliably enough for the outcome to be
 * about knowledge rather than about an outage.
 *
 * V5 is advisory on purpose: a sample that cannot resolve a 6pp effect still
 * reports what it saw, and refusing to publish it would encourage exactly the
 * sample-size shopping the gate exists to prevent.
 */
/**
 * The lane's gate list: the protocol's 31 gates, unchanged.
 *
 * This function exists rather than being an alias so that the lane keeps one named entry point for
 * "what must be true before this run may publish", which is the thing reviewers and the protocol
 * gate both call. The gates themselves live in `@agentix-e/microglia/protocol`; a lane that added a
 * scenario-specific gate would compose it here with `mergeGates`, and none has needed one — measured,
 * not assumed: 29 of the 31 depend on no scenario-specific field, and the 2 that do take an optional
 * one and are absent when the lane cannot supply it.
 */
export function buildValidityGates(input: GateInput): ValidityGate[] {
  return buildProtocolGates(input);
}

/**
 * One correction, exactly as it happened.
 *
 * The unit R22 injects. Everything a distilled item adds to this — the generalisation, the condition,
 * the verb — is an interpretation, and the record's own attribution instrument prices the whole
 * content of those interpretations at about +0.9pp against a −2 to −4pp cost of being shown them.
 * Raw-RAG (arXiv 2610.30755) reports that even *complete* access to a transformed memory store leaves
 * an accuracy gap against raw evidence, because summarising drops the relations and dependency paths an
 * answer has to be derived from. This type is the raw form of the same event the distiller reads.
 */
export type RawEvent = {
  /** The question the correction was learned from, which is also the item's evidence task. */
  readonly taskId: string;
  readonly question: string;
  /** The query that was wrong, as it was written. Empty when the reply contained no query at all. */
  readonly attempt: string;
  /** The query that was right: what a user would type, not what the benchmark holds. */
  readonly fixed: string;
};

/**
 * One correction as three lines.
 *
 * The labels are the renderer's; every payload is the event's own string, byte for byte. That split
 * is the arm's entire claim, so it is enforced by `rawEventVerbatim` and by a gate rather than by
 * intent: a renderer that reformatted a query would be a third distiller under a new name.
 *
 * An empty attempt is omitted rather than shown as a blank line: "the reply contained no query" is a
 * real and common failure in this corpus, and printing `Attempt: ` after it would read as a parse
 * artefact rather than as the observation it is.
 */
export function rawEventBlock(event: RawEvent): string {
  return [
    `Question: ${event.question}`,
    ...(event.attempt === '' ? [] : [`Attempt: ${event.attempt}`]),
    `Correction: ${event.fixed}`,
  ].join('\n');
}

/**
 * The raw pack, and the count of what did not fit.
 *
 * Whole events only, greedy in the order the retrieval produced them, skipping any that does not fit
 * whole. Truncation is not an option: half an event is a question with no correction, which is the one
 * thing this arm must never show, and a cut query is exactly the misreading the arm exists to avoid.
 * Skipping rather than stopping keeps the pack full instead of letting one long event empty it, and the
 * count of skipped events is returned so a run in which most events were skipped can say so.
 */
export function renderRawPack(
  events: readonly RawEvent[],
  budget: number,
): { readonly rendered: string; readonly ids: readonly string[]; readonly skipped: number } {
  const blocks: string[] = [];
  const ids: string[] = [];
  let used = 0;
  let skipped = 0;
  for (const event of events) {
    const block = rawEventBlock(event);
    const cost = blocks.length === 0 ? block.length : block.length + 1;
    if (used + cost > budget) {
      skipped += 1;
      continue;
    }
    blocks.push(block);
    ids.push(event.taskId);
    used += cost;
  }
  return { rendered: blocks.join('\n'), ids, skipped };
}

/**
 * How many of a rendered pack's blocks are byte-identical to the event they came from.
 *
 * The arm's validity condition, as a function rather than a promise. The payload is walked left to
 * right and at each position it must *start* with a whole event block the renderer was given; a step
 * that does not is counted as a cell and not credited, and the rest of that line is skipped so a
 * paraphrase, a reflow, a truncation or a query rewritten by a formatter all fail the check even
 * though the pack would still look plausible to a reader — and "it looks plausible" is precisely the
 * failure mode this record has caught in its own instruments three times.
 *
 * The unit is the block and not the line, which is the correction R22's first dispatch paid for: a
 * line-level split cannot represent a value that is itself multi-line, and the `Attempt:` field is
 * SQL, so in that dispatch every multi-line attempt read as a rewritten one. A block is also the
 * stronger claim — it compares the whole event, so it cannot credit a payload whose three lines each
 * appear somewhere in the pack in the wrong order or under the wrong question.
 *
 * `sample` is the first span that failed, cut to a readable length. It is a diagnosis and not an
 * input: nothing below branches on it, and the gate only prints it.
 */
export function rawEventVerbatim(
  rendered: string,
  events: readonly RawEvent[],
): { readonly cells: number; readonly verbatim: number; readonly sample?: string } {
  const blocks = events.map((event) => rawEventBlock(event));
  // A span that does not match runs until the next block the renderer was given, so a rejected block
  // counts once however many lines it holds: `cells` has to mean blocks on both sides of the verdict
  // or the ratio it reports is not a ratio of the same thing.
  const startsAt = (index: number): boolean =>
    blocks.some((candidate) => rendered.startsWith(candidate, index));
  let at = 0;
  let cells = 0;
  let verbatim = 0;
  let sample: string | undefined;
  while (at < rendered.length) {
    const block = blocks.find((candidate) => rendered.startsWith(candidate, at));
    if (block !== undefined) {
      cells += 1;
      verbatim += 1;
      at += block.length;
      // One newline separates two blocks, and it belongs to the join rather than to either event.
      if (rendered[at] === '\n') at += 1;
      continue;
    }
    let next = at + 1;
    while (next < rendered.length && !(rendered[next - 1] === '\n' && startsAt(next))) next += 1;
    cells += 1;
    if (sample === undefined) {
      const span = rendered.slice(at, next);
      sample = span.slice(0, span.indexOf('\n') === -1 ? undefined : span.indexOf('\n')).slice(0, 120);
    }
    at = next;
  }
  return sample === undefined ? { cells, verbatim } : { cells, verbatim, sample };
}

/**
 * Which items a dose-matched control drops.
 *
 * The control half of every clearance arm: given the pack a question would have received and the
 * number of items the clearance removed from it, drop that many *at random* from the same pack. A
 * uniform sample without replacement over a Fisher–Yates permutation driven by the injected stream,
 * so two runs of the same fold drop the same items — the arm has to be reproducible for its delta to
 * mean anything, and "random" in this repository always means "a stream with a seed in the artefact".
 *
 * Clamped in both directions rather than trusting the caller: a count above the pack size drops the
 * whole pack (the control then carries nothing, which is a legitimate dose), and a count below zero
 * drops nothing. Both clampings are counted by the caller's `identical` tally, so a clamp that makes
 * the pair one condition is visible instead of silent.
 */
export function doseMatchedDrop<T extends { readonly id: string }>(
  items: readonly T[],
  count: number,
  random: () => number,
): ReadonlySet<string> {
  const ids = items.map((item) => item.id);
  for (let index = ids.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    const held = ids[index] as string;
    ids[index] = ids[swap] as string;
    ids[swap] = held;
  }
  const take = Math.max(0, Math.min(Math.trunc(count), ids.length));
  return new Set(ids.slice(0, take));
}

/**
 * The second-call prompt: the model audits its own draft against the pack.
 *
 * Why this arm exists at all. Injecting a retrieved rule into a cold prompt costs 2–5pp on
 * BIRD (iterations 71–76), and the loss survives every explanation tried: the criterion, the
 * ranking, the shape, the dose, the scope, a required decision, corroboration, and retiring
 * a third of the store. Two papers say why the survival is expected. Xiong et al.
 * (arXiv 2505.16067) describe *experience-following*: a similar input produces a similar
 * output because the model imitates the retrieved record rather than reasoning from the
 * question. "Unable to Forget" (ICML 2025) measures interference as a causal variable
 * independent of context length, and finds that every natural-language intervention —
 * including "ignore the irrelevant history" and chain-of-thought — fails to remove it.
 *
 * A model that imitates the rule cannot be talked out of imitating it, but it can be given
 * something else to imitate: its own answer. Asking for the query first and the rule second
 * makes the rule an objection to a draft rather than a template for one. That is a
 * structural difference, which is the only kind the interference result leaves room for.
 *
 * The framing is deliberately permissive. "Change only what a rule justifies, and return the
 * draft unchanged if none applies" makes doing nothing the default, because the measured
 * failure is not a model that ignores good rules — it is a model that follows bad ones.
 */
export type AnchorInput = {
  readonly question: string;
  readonly evidence: string;
  readonly ddl: string;
  /** The model's own answer without any pack. Empty when that call failed. */
  readonly draft: string;
  readonly pack: string;
};

/**
 * How firmly the revision should act on a convention it is shown.
 *
 * `conservative` makes "unchanged" the default and gives the model no reason to touch a
 * draft it already produced, which is what recovered the 4pp loss in iteration 78 — and
 * what forfeited the 10 questions where a rule would have fixed a wrong draft.
 *
 * `conditional` keeps the same order and the same block, and changes one sentence: an item
 * whose `when` condition holds for the question is to be applied even where the draft
 * disagrees. The condition is the only part of a rule that speaks about *this* question
 * rather than about the question that taught it, so it is the only basis on which a
 * revision can be asked to act against its own draft without asking it to imitate.
 */
export type AnchorMode = 'conservative' | 'conditional' | 'hold';

const ANCHOR_INSTRUCTION: Record<AnchorMode, string> = {
  conservative:
    'Those conventions were learned from other questions and may not apply to this one. ' +
    'If none applies, return the first attempt unchanged. ' +
    'If one applies, change only what it justifies and keep everything else.',
  conditional:
    'Each item may carry a "when" condition. Check that condition against the question above. ' +
    'If it holds, apply that item even where the first attempt disagrees with it, and change nothing else. ' +
    'If no item carries a condition that holds, return the first attempt unchanged.',
  /**
   * The licence to change nothing, with no block to justify it.
   *
   * The two modes above refer to items, so neither can render when there is no block; this one refers
   * to the draft. R18 measured the blind revision — "revise this draft", nothing else — at −4.00pp
   * against no memory, and the anchored arm at exactly no memory, so the two things that cell added
   * were the note and the permission to leave the draft alone. This mode is the permission alone.
   */
  hold:
    'Change the first attempt only if it is wrong, and only in the way that makes it right. ' +
    'If it already answers the question, return it unchanged.',
};

export function anchorPromptFor(input: AnchorInput, mode: AnchorMode = 'conservative'): string {
  return [
    'You revise one SQLite query that answers the question below.',
    'Return the SQL only, in a ```sql fence, with no explanation.',
    `Schema:\n${input.ddl}`,
    evidenceBlockOf(input.evidence),
    `Question: ${input.question}`,
    `A first attempt at this question:\n${input.draft}`,
    input.pack === '' ? '' : `Conventions learned from earlier corrections:\n${input.pack}`,
    // The instruction refers to a block that may not be there. With no pack the arm would
    // be asking the model to weigh nothing, which is a different question.
    // `hold` is the one mode whose instruction does not refer to a block: it is addressed to the
    // draft, so it renders with an empty pack, which is the arm.
    input.pack === '' && mode !== 'hold' ? '' : ANCHOR_INSTRUCTION[mode],
  ]
    .filter((line) => line !== '')
    .join('\n\n');
}

/**
 * The retry prompt: the model has already answered, the answer failed, and now it sees the pack.
 *
 * The difference from `anchorPromptFor` is what the second call is *for*. Anchoring asks the
 * model to audit a draft it may have got right; this asks it to explain a failure, which is the
 * only moment at which a rule about a past mistake is evidence rather than a suggestion. The
 * failure is stated in the terms the system observed — no rows, or an execution error — because
 * inventing a diagnosis for the model would make the arm measure the diagnosis.
 */
export type RetryInput = {
  readonly question: string;
  readonly evidence: string;
  readonly ddl: string;
  readonly attempt: string;
  /** What the database said: `no rows` or the driver's message. */
  readonly failure: string;
  readonly pack: string;
  /** What the pack holds; the empty pack renders identically either way. */
  readonly packKind?: PackKind;
};

const RETRY_LABEL: Record<PackKind, string> = {
  rule: 'Conventions learned from earlier corrections:',
  repair: 'Repairs of earlier failures, each with the reason it was wrong and the change that fixed it:',
  // The raw form reaches a retry only if an arm asks for it, and the label is what a reader of the
  // prompt would need in order to know the block is evidence rather than advice.
  raw: 'Earlier questions on this database, each with the query that returned a wrong result and the query that corrected it:',
  lexicon: 'What the terms in this question are known to denote in this database:',
  example: 'Worked examples from this database, each with the query that answered it:',
  value: 'What this database holds for the values the query above wrote:',
};

/**
 * What to do with the block, which depends on what the block is.
 *
 * A rule is a claim to check against the failure; a repair is a story whose ending is a
 * change to try. The second asks for more than "does this apply" — it asks whether this
 * failure is the one that was repaired, which is the question the whole retry arm exists
 * to put to the model.
 */
const RETRY_INSTRUCTION: Record<PackKind, string> = {
  rule:
    'Check whether one of those conventions explains the failure. If one does, apply it. ' +
    'If none does, write a different query that answers the question.',
  repair:
    'Each item states a failure, why it was wrong, and the change that fixed it. ' +
    'Check whether one of those failures is this failure. If one is, apply the same change. ' +
    'If none is, write a different query that answers the question.',
  raw:
    'Each item is a question that was asked here, the query that came back wrong, and the query that ' +
    'fixed it. Check whether this failure is the one an item shows. If it is, the same change is the ' +
    'repair. If none is, write a different query that answers the question.',
  lexicon:
    'Each item states what a term in this question denotes here. Read the definitions before ' +
    'writing: a term with a stated reading must be used with that reading, and a term with none ' +
    'carries no instruction.',
  // No arm retries with examples, and this entry exists so that the record is total: a `PackKind`
  // added without a label would render an undefined heading in a retry prompt, which is the class of
  // defect that has cost this record two dispatches. The instruction is the truthful one for a block
  // of worked examples, so an arm that later asks for this combination says what it means.
  example:
    'Each item is a question that was asked on this database and the query that answered it. ' +
    'Write a query for this question, using them as a guide to how the schema is used here.',
  // A spelling is not advice to weigh: either the literal is the one the column holds or it is not.
  // The second sentence exists because a miss is not always the cause, and a retry that rewrites a
  // correct literal to satisfy this block would trade one wrong answer for another.
  value:
    'Each line names a literal the query above wrote and what the column actually holds. Where a ' +
    'line applies, use the spelling the database holds. Where none explains the failure, write a ' +
    'different query that answers the question.',
};

export function retryPromptFor(input: RetryInput): string {
  const kind = input.packKind ?? 'rule';
  return [
    'You fix one SQLite query that answers the question below.',
    'Return the SQL only, in a ```sql fence, with no explanation.',
    `Schema:\n${input.ddl}`,
    evidenceBlockOf(input.evidence),
    `Question: ${input.question}`,
    `An earlier attempt at this question:\n${input.attempt}`,
    `That attempt did not work: ${input.failure}`,
    input.pack === '' ? '' : `${RETRY_LABEL[kind]}\n${input.pack}`,
    input.pack === '' ? '' : RETRY_INSTRUCTION[kind],
  ]
    .filter((line) => line !== '')
    .join('\n\n');
}

/**
 * How the attempt's result differed from the correction's, in words the distiller can use.
 *
 * A rule distiller is told the correction and left to guess why the attempt was wrong; a
 * repair distiller cannot be, because "why it was wrong" is the content being learned. The
 * only grounded source for that is the two results side by side, so the lane measures them
 * and states the difference: a failure message, a row count, a column list, or — when both
 * agree on shape — the fact that only the values differ.
 *
 * Deliberately shape-only. The values themselves are the answer to the question being
 * learned from, and a note that quotes them would be a restatement of one case dressed as
 * a lesson. Row counts and column names are schema vocabulary; the numbers inside are not.
 */
export type ResultShape = {
  readonly ok: boolean;
  readonly error?: string;
  readonly rows: number;
  readonly columns: readonly string[];
};

export function mismatchNote(attempt: ResultShape, correction: ResultShape): string {
  if (!attempt.ok) {
    // The driver's own message, because a paraphrase would be a diagnosis and this note
    // is evidence: "no such column: t2.raceId" tells the distiller which relation was
    // invented, while "the join was wrong" tells it what we already suspected.
    return `it failed: ${attempt.error ?? 'the driver gave no message'}`;
  }
  if (!correction.ok) {
    return 'it ran but returned the wrong rows';
  }
  if (attempt.rows !== correction.rows) {
    // "No rows" is said in the words the retry uses. The learning pass and the retry loop classify
    // the same failure, and a vocabulary that says "0 rows" on one side and "no rows" on the other
    // is two vocabularies: measured, the failure key found nothing on 22 of 22 retries because no
    // note had ever been filed under `no-rows`.
    if (attempt.rows === 0) {
      return `it returned no rows, where the corrected query returns ${correction.rows}`;
    }
    return `it returned ${attempt.rows} rows where the corrected query returns ${correction.rows}`;
  }
  if (attempt.columns.join('\u0000') !== correction.columns.join('\u0000')) {
    return (
      `it returned columns [${attempt.columns.join(', ')}] ` +
      `where the corrected query returns [${correction.columns.join(', ')}]`
    );
  }
  return 'it returned the corrected query\'s columns and row count, but different values';
}

/**
 * The retry arms, measured on the questions that were retried.
 *
 * A population delta is the wrong statistic for a conditional treatment: only the
 * questions whose first answer failed can move, which on this benchmark is 41 of 350, so
 * an effect that fixes a third of them reads as +2pp and its interval spans zero. The
 * subset comparison answers the question the arm was built to ask — of the questions that
 * failed, how many did the repair loop recover — and it costs one filter.
 *
 * Reported alongside the population delta rather than instead of it: the subset number is
 * conditional on a post-treatment variable (the first answer's failure), which is exactly
 * what makes it informative and exactly what makes it uninterpretable as a headline.
 */
export type RetrySubsetRow = {
  readonly arm: string;
  readonly n: number;
  readonly withoutMemoryAccuracy: number;
  readonly accuracy: number;
  readonly deltaPp: number;
  readonly ciLowPp: number;
  readonly ciHighPp: number;
  readonly p: number;
  readonly gained: number;
  readonly lost: number;
};

export function retrySubset(
  cases: readonly {
    readonly retried: boolean;
    readonly withoutMemoryCorrect: boolean;
    readonly arms: Readonly<Record<string, boolean | undefined>>;
  }[],
  seed = 7,
  resamples = 10_000,
): readonly RetrySubsetRow[] {
  const retried = cases.filter((item) => item.retried);
  if (retried.length === 0) return [];
  const names = new Set<string>();
  for (const item of retried) {
    for (const [name, value] of Object.entries(item.arms)) {
      if (value !== undefined) names.add(name);
    }
  }
  const rows: RetrySubsetRow[] = [];
  for (const name of [...names].sort()) {
    const scored = retried.filter((item) => item.arms[name] !== undefined);
    const comparison = comparePaired(
      scored.map((item) => item.withoutMemoryCorrect),
      scored.map((item) => item.arms[name] === true),
      seed,
      resamples,
    );
    rows.push({
      arm: name,
      n: comparison.n,
      withoutMemoryAccuracy: comparison.baselineAccuracy,
      accuracy: comparison.treatmentAccuracy,
      deltaPp: comparison.delta * 100,
      ciLowPp: comparison.deltaCI.low * 100,
      ciHighPp: comparison.deltaCI.high * 100,
      p: comparison.p,
      gained: comparison.gained,
      lost: comparison.lost,
    });
  }
  return rows;
}

/**
 * The identifiers a SQL statement actually uses.
 *
 * Not a parser: the tokens minus the reserved words, lowercased. It exists to answer one
 * question the lane could not answer before — is the rule that was put in front of this
 * question *about* anything the answer involves — and a token set is enough for that.
 */
export function sqlIdentifiers(sql: string): ReadonlySet<string> {
  const reserved = new Set([
    'select', 'from', 'where', 'group', 'by', 'order', 'having', 'join', 'inner', 'left',
    'right', 'outer', 'full', 'on', 'as', 'and', 'or', 'not', 'in', 'is', 'null', 'count',
    'sum', 'avg', 'min', 'max', 'distinct', 'case', 'when', 'then', 'else', 'end', 'limit',
    'offset', 'union', 'all', 'desc', 'asc', 'like', 'between', 'with', 'cast', 'round',
    'abs', 'int', 'real', 'text', 'nulls', 'first', 'last', 'exists', 'cast', 'strftime',
  ]);
  const out = new Set<string>();
  for (const token of sql.match(/[A-Za-z_][A-Za-z_0-9]*/g) ?? []) {
    const lower = token.toLowerCase();
    if (!reserved.has(lower)) out.add(lower);
  }
  return out;
}

/** Whether a claim's text names one of the identifiers. */
export function mentionsAny(text: string, identifiers: ReadonlySet<string>): boolean {
  const haystack = text.toLowerCase();
  for (const identifier of identifiers) {
    if (identifier.length < 3) continue;
    const at = haystack.indexOf(identifier);
    if (at === -1) continue;
    // Whole-token match: `race` inside `races` is a different word about a different table.
    // `charAt` rather than indexing because it returns the empty string past either end, which is
    // what the boundary test needs; `haystack[at - 1]` at position zero is `undefined`, and
    // `/[a-z0-9_]/.test(undefined)` is true — the first word of a claim would never count.
    const before = at === 0 ? '' : haystack.charAt(at - 1);
    const after = haystack.charAt(at + identifier.length);
    if (!/[a-z0-9_]/.test(before) && !/[a-z0-9_]/.test(after)) return true;
  }
  return false;
}

/**
 * Retrieval relevance, and what accuracy does inside each half.
 *
 * The question this answers is the one the whole line of work depends on and had never asked:
 * when a pack arrives, is it about the question? Measured on run 40506721172, 210 of 350 packs
 * named nothing the gold query uses — a question about oxygen atoms in molecules received a note
 * about parsing lap times — and the 140 that did named something scored **43.6%** against a
 * 53.4% baseline, while the off-topic half scored 54.8%.
 *
 * Which is the opposite of the reading one wants from a relevance metric, and the reason it has
 * to be measured rather than assumed: a rule that shares vocabulary with the answer is not a
 * rule the model can use, it is a rule the model follows.
 *
 * `identifiers` comes from the gold query because the measurement may look at the answer; the
 * pack never can.
 */
export type RelevanceSplit = {
  readonly packs: number;
  readonly onTopic: number;
  readonly offTopic: number;
  readonly onTopicAccuracy: number;
  readonly offTopicAccuracy: number;
  readonly onTopicBaseline: number;
  readonly offTopicBaseline: number;
};

export function relevanceSplit(
  cases: readonly {
    readonly correct: boolean;
    readonly withoutMemoryCorrect: boolean;
    readonly goldSql: string;
    readonly injected: readonly string[];
  }[],
): RelevanceSplit {
  let packs = 0;
  let onTopic = 0;
  let onRight = 0;
  let onBase = 0;
  let offTopic = 0;
  let offRight = 0;
  let offBase = 0;
  for (const item of cases) {
    if (item.injected.length === 0) continue;
    packs += 1;
    const identifiers = sqlIdentifiers(item.goldSql);
    const on = item.injected.some((text) => mentionsAny(text, identifiers));
    if (on) {
      onTopic += 1;
      onRight += item.correct ? 1 : 0;
      onBase += item.withoutMemoryCorrect ? 1 : 0;
    } else {
      offTopic += 1;
      offRight += item.correct ? 1 : 0;
      offBase += item.withoutMemoryCorrect ? 1 : 0;
    }
  }
  return {
    packs,
    onTopic,
    offTopic,
    onTopicAccuracy: onTopic === 0 ? 0 : onRight / onTopic,
    offTopicAccuracy: offTopic === 0 ? 0 : offRight / offTopic,
    onTopicBaseline: onTopic === 0 ? 0 : onBase / onTopic,
    offTopicBaseline: offTopic === 0 ? 0 : offBase / offTopic,
  };
}

export type SchemaLinkGroup = {
  readonly questions: number;
  readonly withoutMemoryAccuracy: number;
  readonly accuracy: number;
  readonly deltaPp: number;
  readonly gained: number;
  readonly lost: number;
};

export type SchemaLinkSplit = {
  /** Questions whose prompt the linker actually shortened. */
  readonly pruned: SchemaLinkGroup;
  /**
   * Questions whose prompt came through byte-identical to the baseline.
   *
   * Not a control group in the experimental sense — it was not assigned, it is what the linker
   * declined to touch — but it is the only group that can tell a pruner's effect from a run's
   * drift: its two prompts are the same string, so its delta is the noise floor measured on the
   * same questions in the same fold. A `linked` arm whose pruned and unchanged groups both move by
   * the same amount did not measure pruning.
   */
  readonly unchanged: SchemaLinkGroup;
};

const emptyGroup = (): SchemaLinkGroup => ({
  questions: 0,
  withoutMemoryAccuracy: 0,
  accuracy: 0,
  deltaPp: 0,
  gained: 0,
  lost: 0,
});

/**
 * The `linked` arm's delta, split by whether the linker did anything.
 *
 * The population delta cannot answer the question the arm was built to ask, and iteration 92 is the
 * proof: 292 of 350 prompts were byte-identical to the baseline, so −7.4pp had to be carried by the
 * 122 questions that were actually pruned, i.e. −21pp on that subset — a number no prompt edit of
 * this size produces, and a sign the delta was describing the run rather than the pruner. Splitting
 * it is what makes the claim falsifiable in one direction and the abstentions visible in the other.
 */
export function schemaLinkSplit(
  cases: readonly {
    readonly schemaTables: { readonly kept: number; readonly total: number; readonly pruned: boolean } | null;
    readonly withoutMemoryCorrect: boolean;
    readonly arms: Readonly<Record<string, boolean | undefined>>;
  }[],
): SchemaLinkSplit | null {
  const groups = { pruned: emptyGroup(), unchanged: emptyGroup() };
  let seen = 0;
  for (const item of cases) {
    const tables = item.schemaTables;
    const linked = item.arms['linked'];
    if (tables === null || linked === undefined) continue;
    seen += 1;
    const key = tables.pruned ? 'pruned' : 'unchanged';
    const group = groups[key];
    const before = item.withoutMemoryCorrect;
    groups[key] = {
      questions: group.questions + 1,
      accuracy: group.accuracy + (linked ? 1 : 0),
      withoutMemoryAccuracy: group.withoutMemoryAccuracy + (before ? 1 : 0),
      gained: group.gained + (!before && linked ? 1 : 0),
      lost: group.lost + (before && !linked ? 1 : 0),
      deltaPp: 0,
    };
  }
  if (seen === 0) return null;
  const finish = (group: SchemaLinkGroup): SchemaLinkGroup => {
    const scale = group.questions === 0 ? 0 : 1 / group.questions;
    return {
      ...group,
      accuracy: group.accuracy * scale,
      withoutMemoryAccuracy: group.withoutMemoryAccuracy * scale,
      deltaPp: (group.accuracy - group.withoutMemoryAccuracy) * scale * 100,
    };
  };
  return { pruned: finish(groups.pruned), unchanged: finish(groups.unchanged) };
}

/**
 * The kind of failure, from the words a deployment actually has. *
 * A retry is triggered by one of two things — the query did not run, or it ran and returned
 * nothing — and a note learned from a failure is only usable if it is retrieved by *that*, not by
 * the question. The question does not say what failed; the failure does.
 *
 * The vocabulary is deliberately small and closed. Every kind here is a distinction the database or
 * the driver makes, so the classifier can be a pure function of the text and cannot drift with a
 * model's mood:
 *
 *   missing-column / missing-table / syntax / no-rows / no-query / other
 *
 * `no-rows` is the one that matters most: it is both a retry trigger and the most common shape of a
 * wrong answer, so a note learned from "it returned nothing" is exactly the note a retry needs.
 */
export type FailureKind =
  | 'missing-column'
  | 'missing-table'
  | 'syntax'
  | 'no-rows'
  | 'no-query'
  | 'row-count'
  | 'columns'
  | 'values'
  | 'other';

export function failureKind(failure: string): FailureKind {
  const text = failure.toLowerCase();
  if (text.includes('no such column') || text.includes('no column named')) return 'missing-column';
  if (text.includes('no such table')) return 'missing-table';
  if (text.includes('syntax error') || text.includes('near "')) return 'syntax';
  if (text.includes('returned no rows') || text.includes('returned nothing')) return 'no-rows';
  if (text.includes('no query') || text.includes('did not contain a query')) return 'no-query';
  // The mismatch notes the learning pass records for an answer that ran and was still wrong.
  // The column note also contains "where the corrected query returns", so it is read first: a
  // classifier whose answer depends on the order of its own branches has to say so.
  if (text.includes('returned columns')) return 'columns';
  if (text.includes('where the corrected query returns')) return 'row-count';
  if (text.includes('different values')) return 'values';
  return 'other';
}

/**
 * The best of the first `width` draws, which is what a ceiling arm claims to be.
 *
 * R69 registered `sample-5-oracle` beside `sample-10-oracle` and published one row: the search kept
 * the first oracle arm in union order, and the row it kept read the pool whole — so a run that took
 * ten draws reported the ten-draw best under a name that says five, and the ten-draw arm did not
 * exist at all. The registration's primary estimand was the difference between those two rows.
 *
 * The width is a property of the arm, so slicing belongs here rather than in the lane: a ceiling is
 * "the best of the n draws this arm names", and two ceilings are only comparable when each is read
 * at its own n. A question whose draws were all wrong still yields a candidate — the fallback — so
 * the arm is scored on the same population as every other one instead of dropping out of the pair.
 */
export function ceilingAmong<T extends { readonly correct: boolean }>(
  verdicts: readonly T[],
  width: number,
): T | undefined {
  const pool = verdicts.slice(0, Math.max(1, width));
  return pool.find((verdict) => verdict.correct) ?? pool[0];
}

/** The arm that is not a row: it is the baseline every row is a delta against. */
export const BASELINE_ARM = 'none';

/**
 * The gate that refuses a run whose table is missing a row the dispatch paid for.
 *
 * R69 registered six arms and published five: `sample-10-oracle` was dropped by a search that kept
 * the first oracle arm in union order, every other gate passed, and the registration's primary
 * estimand was simply absent from the table. The row count is the one thing a reader cannot check
 * without the dispatch's own input, so the input is compared to the output here rather than trusted.
 *
 * It is a function and not a literal in `main()` because the first version was a literal, and it was
 * wrong in the way untested code is wrong: it built the *request* out of the arm list, which contains
 * `none`, and `none` is never a row. A complete run was refused with a message that read "missing
 * none of 6 bought arm(s)" — the sentence stated its own bug, and only a dispatch discovered it.
 * Comparing the table against the arms *minus the baseline* is one test away from being obviously
 * right, which is what the tests below are for.
 *
 * `reported` may contain rows nobody requested. The lane always scores its own control arm (`full`),
 * which no registration buys, so an unrequested row is normal and is not a defect; a missing
 * requested row is.
 */
export function armCoverageGate(
  requested: readonly string[],
  reported: readonly string[],
  id = 'V77-every-requested-arm-is-a-row',
): ValidityGate {
  const bought = requested.filter((arm) => arm !== BASELINE_ARM);
  const rows = new Set(reported);
  const missing = bought.filter((arm) => !rows.has(arm));
  const actual =
    bought.length === 0
      ? `this artefact buys no arm beyond \`${BASELINE_ARM}\`, so no row can be missing`
      : missing.length === 0
        ? `${String(bought.length)}/${String(bought.length)} bought arm(s) reported, ` +
          `\`${BASELINE_ARM}\` scored as the baseline`
        : `${missing.join(', ')} missing of ${String(bought.length)} bought arm(s), ` +
          `\`${BASELINE_ARM}\` scored as the baseline`;
  return {
    id,
    criterion: 'every arm this dispatch bought produced a row, so no planned reading is silently absent',
    actual,
    pass: missing.length === 0,
    blocking: true,
  };
}

/**
 * The same gate applied to an artefact's own two fields.
 *
 * The gate runs inside the dispatch, where it can only refuse a run that has just been paid for. The
 * artefact it refused is still on disk, and whether the refusal was the run's fault or the gate's is
 * a question about the file — so the comparison has to be replayable from the file alone. This is the
 * replay: `config.arms` is what the dispatch bought, `arms` is what it published.
 *
 * An artefact written before either field existed reads as buying nothing and publishing nothing,
 * which passes and says so. That is the honest reading of a file that records no arm at all, and it
 * keeps the replay applicable to the whole history rather than only to runs from today.
 */
export function armCoverageOf(artefact: {
  readonly config?: { readonly arms?: readonly string[] } | undefined;
  readonly arms?: readonly { readonly arm: string }[] | undefined;
}): ValidityGate {
  return armCoverageGate(
    artefact.config?.arms ?? [],
    (artefact.arms ?? []).map((row) => row.arm),
  );
}

/**
 * Which rule the `loo` arm withholds, derived from the question's own text.
 *
 * The index is a hash rather than a random draw because the reading has to be reproducible from the
 * artefact: a `--seed` on a dispatch puts the seed outside the registration, and a rule chosen by a
 * number nobody recorded makes "the effect of dropping rule r" a statement about one run of one
 * script. Hashing the question and the fold gives every question a fixed choice that the lane cannot
 * make differently on a re-run, and the choice is uniform over positions because the hash is.
 *
 * `-1` for an empty pack, which is not position zero: a question the retriever offered nothing for
 * has no rule to withhold, and reading that as "withheld the first rule" would put every empty pack
 * into the same bucket as the one-item packs and quietly compare them.
 */
export function looIndex(count: number, key: string): number {
  if (count <= 0) return -1;
  // `hashText` is sixteen lowercase hex characters by contract, so the first eight parse as a
  // 32-bit integer and there is no `NaN` path to guard: a fallback here would be a branch no input
  // can reach, and an unreachable branch reads as a defence that is not there.
  const value = Number.parseInt(hashText(key).slice(0, 8), 16);
  return value % count;
}

/**
 * Which rule a *top-up* dispatch withholds, when the plan names the rules it wants drawn.
 *
 * `looIndex` spreads the withheld rule uniformly over the pack, which is the right choice when the
 * question is "what does this pack do" and the wrong one when the question is "does **this** rule ever
 * fire". R77 left 105 rules holding fewer than five draws, and the draws they are short of are 346 — a
 * number a randomised top-up cannot hit, because a uniform choice spends most of its calls on the rules
 * that are already measured.
 *
 * So the plan is a set of rule ids and this function spends the budget as a load balancer: among the
 * plan's rules that are in this pack, take the one with the fewest draws already assigned, and break a
 * tie by hashing the question with the rule so the choice is uniform over the tied set and identical on
 * a re-run. `assigned` is the caller's running count, which is what makes the balance real; without it
 * a hash alone would cluster.
 *
 * `-1` when the pack holds none of the plan's rules, which is not an error: a pack is built per
 * question, and a question whose retrieval never offered a target has nothing to withhold from the plan.
 */
export function targetedLooIndex(
  ids: readonly string[],
  plan: ReadonlySet<string>,
  assigned: ReadonlyMap<string, number>,
  key: string,
): number {
  const candidates = ids
    .map((id, index) => ({ id, index }))
    .filter((entry) => plan.has(entry.id));
  if (candidates.length === 0) return -1;
  const fewest = Math.min(...candidates.map((entry) => assigned.get(entry.id) ?? 0));
  const tied = candidates.filter((entry) => (assigned.get(entry.id) ?? 0) === fewest);
  if (tied.length === 1) return (tied[0] as { index: number }).index;
  // The hash orders the whole tied set rather than picking one slot, so a pack that gains a rule cannot
  // move every other question's choice: the order is by hash of (key, id) and the first is taken.
  // Array#sort is stable, so two ids whose hashes collide keep their pack order, which is deterministic
  // because the pack is. A second comparison key would be a branch no input can reach, and an
  // unreachable branch reads as a defence that is not there.
  const ordered = [...tied].sort((left, right) =>
    hashText(`${key}\u0000${left.id}`).localeCompare(hashText(`${key}\u0000${right.id}`)),
  );
  return (ordered[0] as { index: number }).index;
}

