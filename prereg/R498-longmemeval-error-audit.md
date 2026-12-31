---
id: R498-longmemeval-error-audit
step: R498
opened: 2026-12-31
arms: cortex-notes-window-stem-time,cortex-notes-window-stem-time-hybrid-pre32,cortex-notes-window-stem-time-polarity,cortex-notes-window-stem-time-polarity-tail,cortex-notes-window-stem-time-hybrid-pre32-polarity,cortex-notes-window-stem-time-polarity-validity,cortex-notes-window-stem-time-budget32k
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R498 — what the claimed arm's 85 errors are made of: the judge tail and the harm ledger

**Registered** 2026-12-31 against the ten committed 500-task LongMemEval-S records R493 read
(eight arms) plus the R496 fresh pair, and the R493 hash-only locus fixture. Zero model calls,
zero embedder calls (CNY 0).

## The claim under test

R496 claimed `cortex-notes-window-stem-time-budget32k` at 415/500 = 83.0% against a fresh baseline
at 396/500 (exact McNemar p = 0.007943). Two parts of that result were not in the claim:

1. **The judge tail.** Every judge call ran the model with the endpoint's default thinking mode and
   a 512-token completion allowance. Where the thinking block consumed the whole allowance, the
   reply arrived empty, `parseJudgeVerdict` read it as `unparsed`, and the harness stored
   `correct: false`. Is that tail present across the committed arms, is every tail item an empty
   reply at the cap, and how much can it move the claimed pair?
2. **The harm side of the pair.** The same budget that gained 33 tasks lost 14. How large is that
   harm rate, which question types and classes does it fall on, how many losses are judge-tail
   items themselves, and does the pair's delta stay positive under every extreme resolution of
   the tail?

## What is measured (zero calls, CNY 0)

Inputs: the ten committed 500-task records (the eight R493 arms plus the R496 fresh baseline and
budget arm) and the R493 locus fixture (task type and token classes). The derived fixture stores,
per arm, verdict counts only and, for the R496 pair, one row per task with its type, task class on
both sides, verdict, correctness and rendered pack character length — no token text, no session
text and no reply text.

- **Judge tail**: a stored verdict of `unparsed` on an item whose candidate reply parsed (a judge
  call was made). `answerUnparsed` is the other kind: candidate reply unparseable, judge not
  called. `tailAtCap` holds when every judge-tail item of the arm has an empty reply and
  completion tokens equal to the cap (512).
- **Pair**: gains `baseline wrong -> treatment right`, losses `baseline right -> treatment wrong`.
  `harmRate = losses / baseline-correct`; `gainRate = gains / baseline-wrong`.
- **Bounds**: with the baseline's `b` judge-tail items free to resolve to `yes` and the
  treatment's `t` likewise, the delta (treatment minus baseline, in tasks) lies in
  `[>= treatmentCorrect - (baselineCorrect + b), <= (treatmentCorrect + t) - baselineCorrect]`,
  reported in pp over 500 tasks.
- **Residual**: the treatment arm's stored errors split into judge tail and adjudicated wrong, and
  counted by task class and by question type.

## Prediction

- **`tailExists`**: at least one judge-tail item across the ten arms. Predicted **true** (49 of
  5,000 arm-tasks).
- **`tailAtCap`**: every judge-tail item across every arm is an empty reply at the 512-token cap.
  Predicted **true**.
- **`tailMaterial`**: the claimed arm's judge-tail share is at least 1% (5 items of 500).
  Predicted **true** (7 of 500, 1.4%).
- **`tailHarmedPair`**: at least one pair loss is a judge-tail item. Predicted **true** (3 of 14
  losses).
- **`harmSparse`**: `harmRate` is at most 5%. Predicted **true** (14 of 396 = 3.54%).
- **`deltaStaysPositive`**: the lower bound of the pair delta is strictly above 0 pp. Predicted
  **true** (+3.6 pp; upper bound +5.2 pp).
- **`repairRecommended`** is `tailExists && tailAtCap && tailMaterial`. Predicted **true**.
- **`dispatchRecommended`** is always false: this round buys nothing.

## Decision rule (fixed before the record is built)

Each flag is computed from raw counts against the threshold carried in the record's `config`
(`tailShareGate` 0.01, `harmRateLimit` 0.05, `tailHarmedMinimum` 1, `deltaFloorPp` 0);
`dispatchRecommended` is the constant `false`. A `repairRecommended` verdict names the next paid
step as re-judging the tail items under a corrected judge allowance, not a new memory arm.

## Refutation

- **If `tailExists` fails**, the recorded pair has no verdict-side hole and the 415/500 is exact.
- **If `tailAtCap` fails**, the unparsed verdicts are not only empty-reply truncations; some are
  ambiguous replies and the fix is in the parser, not in the token allowance.
- **If `tailMaterial` fails** (under 1% of the claimed arm), the tail is too small to matter and no
  repair is warranted.
- **If `tailHarmedPair` fails**, the tail never decides a pair loss and the harm ledger is purely
  an answer-side effect.
- **If `harmSparse` fails**, the bigger pack loses more than 5% of the baseline-correct tasks and
  the net gain hides a large harm side; the default claim needs a harm-adjusted reading.
- **If `deltaStaysPositive` fails**, the claimed pair's sign is not robust to the verdict tail,
  which would put the R496 claim in question.

## Amendment (2026-12-31)

An exploratory tally over the committed records was read before the thresholds above were written,
so every number is descriptive and no probability is claimed. The thresholds were fixed before
the record was built and are not moved after the fact.
