---
id: R493-longmemeval-fact-locus
step: R493
opened: 2026-12-31
arms: cortex-notes-window-stem-time,cortex-notes-window-stem-time-hybrid-pre32,cortex-notes-window-stem-time-polarity,cortex-notes-window-stem-time-polarity-tail,cortex-notes-window-stem-time-hybrid-pre32-polarity,cortex-notes-window-stem-time-polarity-validity
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R493 — where do the missing facts live? Source-session visibility on LongMemEval-S, zero calls

**Registered** 2026-12-31 against the same eight committed LongMemEval-S records R488, R491 and R492
read (6 arms from R391–R410 plus the fresh R486 pair; 500 tasks each). Zero calls, CNY 0.

## The claim under test

R492 split the fresh baseline's 57 answerable head errors into 24 `full` (the fact is in the pack and
the answer is still wrong) and 33 not full (the fact is missing), and showed the coverage vector is
identical on all eight arms, so the missing fact is a property of the retrieval set and the write
form, not of the read form. One question decides what the next paid pair can buy: for a gold answer
token that is absent from the pack, **where is the source text that carries it?**

- `truncated`: a session whose raw transcript contains the token is visible in the pack (its marker
  appears in a rendered bullet), yet the token is absent from the rendered pack — the write form
  stored a window of the session and the window cut the fact out.
- `unretGold`: the token occurs only in sessions that are absent from the pack, at least one of them
  the official gold answer session — the retrieval set never showed the gold session.
- `unretOther`: the token occurs only in sessions that are absent from the pack, none of them a gold
  session — a lexical coincidence in another session, or a fact the gold-session label misses.
- `computed`: no session in the official haystack contains the token — the answer is computed (count,
  sum, date arithmetic) or paraphrased, so no write form can store it as a token.

> On LongMemEval-S most tasks whose gold tokens are missing from the rendered pack are `truncated`:
> a session that carries the token is already visible in the pack and the window cut the token out.
> The `unretGold` class — the gold session never retrieved — is rare and catastrophic, `computed` is
> rare and harmless, and the actionable lever is the write form (store more of a visible session),
> not deeper retrieval and not the read form.

## What is measured (zero calls, CNY 0)

1. **Per gold token, the sessions that carry it.** The derived fixture re-reads the official
   LongMemEval-S release (sha256 `fbad039f…`) and, for every gold answer content token (the R492
   tokenizer, applied identically to `answer` and to raw session transcripts), stores only its
   SHA-256 hash, a `numeric` flag for digit/`$`/`%`-only tokens, and the sorted ids of the official
   haystack sessions whose raw text contains the token. No token text and no session text is stored.
2. **Per arm-task, the token class.** Answerable tasks are the R492 population (`id` not ending
   `_abs`, type not `single-session-preference`, at least one content token); the rest are
   `unscored`. A gold token is `present` when its hash occurs in the rendered pack, else `numeric`
   when its `$`/digit-only form makes lexical location unreadable, else `truncated` when any session
   carrying it has its `(id)` marker in the rendered pack, else `unretGold` when a session carrying
   it is an official answer session, else `unretOther` when any session carries it, else `computed`.
3. **Per arm-task, the task class.** A task with every gold token `present` is `full`; otherwise its
   class is the first present entry of `truncated`, `unretGold`, `unretOther`, `computed`, `numeric`
   (fixed precedence, registered before the record is built).
4. **Per arm.** Token-class counts and shares over non-numeric missing tokens (the four actionable
   classes), task-class counts, task shares over tasks with at least one non-numeric missing token,
   accuracy of each task class, the `full` minus `truncated` accuracy gap with its exact two-sided
   Fisher p, and among answerable head errors (dose 0, wrong) the split by task class with the share
   of non-numeric-missing head errors that are `truncated`.
5. **Structural check.** Whether the task-class vector is identical on all eight arms.

## Prediction

- **`truncationDominant`**: on the fresh baseline at least 0.50 of the tasks with a non-numeric
  missing token are `truncated`.
- **`truncationCostly`**: the primary `full` minus `truncated` accuracy gap is at least 10 pp with
  exact two-sided Fisher p below 0.05.
- **`goldUnseenRare`**: at most 0.15 of the primary missing non-numeric tasks are `unretGold`.
- **`headErrorsTruncated`**: at least 0.50 of the primary answerable head errors that carry a
  non-numeric missing token are `truncated`.
- **`replicated`**: `truncated` is the largest non-numeric-missing task class on each of the other 7
  arms.
- **Therefore no paid arm is dispatched this round**: `dispatchRecommended = false`; the next pair
  (CNY 5.3237) stays unbought until a write-form arm specification is written and confirmed.

## Decision rule (fixed before the record is built)

- `truncationDominant` = primary task share of `truncated` at least 0.50.
- `truncationCostly` = primary full-minus-truncated gap at least 10 pp and Fisher p below 0.05.
- `goldUnseenRare` = primary task share of `unretGold` at most 0.15.
- `headErrorsTruncated` = primary truncated share among non-numeric-missing head errors at least 0.50.
- `replicated` = same largest class on 7 of 7 other arms.
- `dispatchRecommended` is **always false** in R493, whatever the flags say.

## Refutation

- **If `truncationDominant` fails** (truncated is not the majority of missing-fact tasks), the write
  form is not the main leak: the share of `unretGold` and `unretOther` decides whether the next paid
  pair should test a larger retrieval set instead, and no write-form arm may be priced as primary.
- **If `truncationCostly` fails** (truncated tasks answer about as well as full tasks), losing tokens
  to the window costs little accuracy and the write-form fix is not worth a paid arm.
- **If `goldUnseenRare` fails** (many missing-fact tasks never retrieved the gold session), recall is
  the dominant leak and the next arm must change the retrieval set, not the write form.
- **If `headErrorsTruncated` fails**, the answerable head errors with missing facts are driven by
  something other than the window (paraphrase, arithmetic, other sessions) and a write-form arm
  cannot be expected to move the head.
- **No stratum is tested.** Types and task classes are descriptions; the same 500 tasks are used for
  every arm.

## Amendment (2026-12-31)

The classification thresholds were written after an exploratory tally of the primary arm's token
placement (checking that the question was not vacuous). Every probability is therefore descriptive,
no threshold may be moved after the fact, and no outcome authorises a purchase.
