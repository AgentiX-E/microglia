---
id: R491-longmemeval-interference
step: R491
opened: 2026-12-31
arms: cortex-notes-window-stem-time,cortex-notes-window-stem-time-hybrid-pre32,cortex-notes-window-stem-time-polarity,cortex-notes-window-stem-time-polarity-tail,cortex-notes-window-stem-time-hybrid-pre32-polarity,cortex-notes-window-stem-time-polarity-validity
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R491 — interference dose: how many bullets stand in front of the evidence, and is the read side failing to rank it or failing to use it?

**Registered** 2026-12-31 against the same eight committed LongMemEval-S records R488 read (6 arms
from R391–R410 and the fresh R486 pair: 4,000 arm-tasks with `pack.rendered`). Zero calls, CNY 0.

## The claim under test

R488 closed the idea that *where* the gold evidence sits is a lever a read-side gate can pull, and
left the errors unexplained: 96.8–98.0% of tasks admit the evidence and 85.9% of the fresh baseline's
errors are read-side. This round asks the question that decides what to build next: when the answer
is wrong, how much memory stood **in front of** the right memory, and does the answerer fail because
the right memory was buried or because it could not use the right memory once it was on top?

> On LongMemEval-S the dominant read-side failure is not ordering: the gold session is already the
> first bullet in most admitted errors, and pushing the gold session later (the polarity form does,
> by construction) does not cost accuracy once the evidence is admitted.

## What is measured (zero calls, CNY 0)

1. **Interference dose `k`.** For every arm-task: the bullets of the rendered pack, and `k` = the
   number of bullets before the first bullet that carries an official `answer_session_ids` marker
   (so `k = 0` means the gold session is the first bullet). No marker: task is `absent` and carries
   no dose.
2. **Dose table.** Per arm, accuracy by dose bucket `0`, `1`, `2`, `3-5`, `6+`; the admitted tasks
   split into `k = 0` and `k >= 1`, with the gap in pp and its exact two-sided Fisher p.
3. **Error location.** Per arm: read-side errors (wrong although admitted) split at `k = 0` versus
   `k >= 1`; the share of read-side errors sitting at `k = 0`.
4. **Error class at `k = 0`.** Each `k = 0` error is `abstention` (official id ends `_abs`),
   `preference` (`single-session-preference`, rubric-scored), or `answerable` (everything else).
   The classification uses only the derived fixture metadata, no text judgement.
5. **Ordering is not causal (fresh pair).** On the fresh R486 pair — same 500 tasks, same model,
   same judge, different read form — compare accuracy among admitted tasks with `k >= 1`. The
   polarity form places the gold session later by construction; if ordering were the cause, its
   `k >= 1` accuracy would fall well below the baseline's.

## Prediction

- **`k0Dominant`**: at least 70% of the fresh baseline's read-side errors sit at `k = 0`.
- **`doseGradient`**: on the fresh baseline the `k = 0` minus `k >= 1` accuracy gap is at least
  10 pp with exact two-sided Fisher p below 0.01.
- **`replicated`**: the `k = 0` > `k >= 1` sign holds on at least 5 of the other 7 arms.
- **`orderingNotCausal`**: on the fresh pair, polarity minus baseline `k >= 1` accuracy is at least
  +10 pp with exact Fisher p below 0.05 — the later-placed form is not worse, so the baseline's `k >= 1`
  deficit is task selection, not interference.
- **Therefore no paid arm is dispatched this round** (`dispatchRecommended = false`); the next
  LongMemEval pair (R485 price, CNY 5.3237) stays unbought until a preflight names a lever that is
  not admission and not order.

## Decision rule (fixed before the record is built)

- `k0Dominant` = (k0 errors / read-side errors on the primary arm) ≥ 0.70.
- `doseGradient` = primary gap ≥ 10 pp and Fisher p below 0.01.
- `replicated` = same sign on ≥ 5 of the 7 other arms.
- `orderingNotCausal` = fresh-pair `k >= 1` gap ≥ 10 pp and Fisher p below 0.05.
- `dispatchRecommended` is **always false** in R491: the study is a diagnostic on committed folds
  and authorises no purchase regardless of which flags hold.

## Refutation

- **If `k0Dominant` fails** (fewer than 70% of read-side errors at `k = 0`), then the read side is
  mostly a ranking failure after all and the ordering conclusion of R488 is weakened; the record
  reports the split as computed and names ordering as an open lever again.
- **If `orderingNotCausal` fails** (polarity's `k >= 1` accuracy is not above the baseline's), then
  being pushed behind other memories does cost accuracy, and a reranking lever is back on the table
  for a paid preflight.
- **No stratum is tested.** Types and error classes are printed as descriptions of where the `k = 0`
  errors sit; they carry no second test on the same 500 tasks.

## Amendment (2026-12-31)

The dose metric and the four flags were written after an exploratory aggregate count over the same
eight committed records (dose totals per bucket, and the `k = 0` / `k >= 1` split of read-side
errors, to check the study was not vacuous before registering it). Every probability in the record
is therefore labelled descriptive, no threshold may be moved after the fact, and the registration
authorises no purchase in any outcome. The registration's own prediction and refutation clauses are
kept as written; where the record disagrees with the prediction it says so.
