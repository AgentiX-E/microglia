---
id: R492-longmemeval-fact-coverage
step: R492
opened: 2026-12-31
arms: cortex-notes-window-stem-time,cortex-notes-window-stem-time-hybrid-pre32,cortex-notes-window-stem-time-polarity,cortex-notes-window-stem-time-polarity-tail,cortex-notes-window-stem-time-hybrid-pre32-polarity,cortex-notes-window-stem-time-polarity-validity
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R492 — is the fact even in the pack? Lexical gold coverage on LongMemEval-S, and what the answerable head errors are made of

**Registered** 2026-12-31 against the same eight committed LongMemEval-S records R488 and R491 read
(6 arms from R391–R410 plus the fresh R486 pair; 500 tasks each). Zero calls, CNY 0.

## The claim under test

R491 showed that 74 of the fresh baseline's 91 read-side errors already have the gold session as the
*first* bullet. That leaves one question the read side has to answer before another arm is priced:
is the *fact* in the pack at all, or is the session marker present while the fact that answers the
question is not? R491's error classes also showed that 67 of those 74 errors are answerable items, so
the coverage question can be asked on a clean population without abstention or rubric items.

> On LongMemEval-S the answerable read-side deficit splits in two: a large part of the answerable
> head errors have the gold fact's content tokens absent or only partly present in the rendered
> pack, and the coverage split is identical across all eight arms because every arm renders the
> same retrieval set.

## What is measured (zero calls, CNY 0)

1. **Content tokens of the gold answer.** The gold answer is lowercased, NFKD-normalised, stripped
   to `[a-z0-9$%]` runs, and reduced to tokens of length at least 2 that are not in a fixed stopword
   list. The derived fixture stores only the SHA-256 of each content token (sorted), never the token
   text, so the fixture redistributes no answer.
2. **Coverage class per arm-task.** Every answerable task (id does not end `_abs`, type is not
   `single-session-preference`, at least one content token) is `full` when every gold token hash
   occurs in the token-hash set of the rendered pack, `partial` when some do, `none` when none do.
   Tasks outside that population are `unscored` and counted.
3. **Bucket accuracy.** Per arm: tasks, correct and accuracy of `full`, `partial` and `none`, the
   `full` minus `none` gap in pp with its exact two-sided Fisher p, and the coverage vector
   `full/partial/none` counts.
4. **Answerable head errors.** Among tasks with dose `k = 0` (gold session is the first bullet, the
   R491 definition), the answerable errors split by coverage class, with `notFullShare` =
   (`partial` + `none` errors) / all answerable head errors.
5. **Structural check.** Whether the coverage vector is the same on all eight arms — if it is, the
   coverage is a property of the shared retrieval set, not of the read form.

## Prediction

- **`coverageGradient`**: on the fresh baseline `full` minus `none` accuracy is at least 30 pp with
  exact two-sided Fisher p below 0.001.
- **`replicated`**: `full` above `none` on all 7 other arms.
- **`headFactMissing`**: `notFullShare` among the fresh baseline's answerable head errors is at least
  0.50 — the majority of those errors do not have the gold tokens in full.
- **`coverageStructural`**: the coverage vector is identical on all eight arms.
- **Therefore no paid arm is dispatched this round**: no read form can add a fact the retrieval set
  did not carry, and the arms already span granularity (window, hybrid, polarity forms) at that same
  coverage. `dispatchRecommended = false`; the next pair (CNY 5.3237) stays unbought.

## Decision rule (fixed before the record is built)

- `coverageGradient` = primary gap at least 30 pp and Fisher p below 0.001.
- `replicated` = same sign on at least 7 of the other 7 arms.
- `headFactMissing` = primary `notFullShare` at least 0.50.
- `coverageStructural` = one distinct coverage vector across the eight arms.
- `dispatchRecommended` is **always false** in R492, whatever the flags say.

## Refutation

- **If `coverageGradient` fails** (full and none answer about equally), the lexical coverage proxy is
  not a usable handle on this lane and the fact-presence story is withdrawn rather than re-tuned.
- **If `headFactMissing` fails** (fewer than half of the answerable head errors are partial or
  none), the head errors are mostly usage failures over facts that *are* present, and the next
  preflight must be an answer-time scaffold rather than a retrieval-set or write-form change.
- **If `coverageStructural` fails** (the eight arms carry different coverage vectors), the arms are
  not a common retrieval set and the cross-arm comparison of R488 and R491 has to be re-read with
  that confound stated.
- **No stratum is tested.** Types and coverage classes are descriptions; the same 500 tasks are
  used for every arm.

## Amendment (2026-12-31)

The coverage classification and the four flags were written after an exploratory tally over the
same eight committed records (bucket counts and accuracy on the fresh baseline, to check the
question was not vacuous before registering it). Every probability is therefore descriptive, no
threshold may be moved after the fact, and no outcome authorises a purchase.
