---
id: R497-longmemeval-residuals
step: R497
opened: 2026-12-31
arms: cortex-notes-window-stem-time,cortex-notes-window-stem-time-hybrid-pre32,cortex-notes-window-stem-time-polarity,cortex-notes-window-stem-time-polarity-tail,cortex-notes-window-stem-time-hybrid-pre32-polarity,cortex-notes-window-stem-time-polarity-validity
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R497 — the residual census: what the `numeric` and `unretGold` classes are made of

**Registered** 2026-12-31 against the same eight committed LongMemEval-S records and derived
fixtures R493 and R494 read, with zero model calls and zero embedder calls (CNY 0).

## The claim under test

R493 left two residual missing-fact classes: 42 answerable tasks whose only missing gold tokens
are `numeric` (22/42 correct, 52.38%) and 9 whose gold token sits in an answer session never
retrieved (`unretGold`, 0/9). Both were named as open questions rather than mechanisms: numeric
tokens have no lexical session map, and the gold-unseen class is small enough to be a tail.

This round asks what those two classes are, from committed bytes only:

1. **`numeric`**: is the answer's session visible in the pack, is the missing number a decoration
   twin of a numeric token that is present, or does the answer value never appear in the pack at
   all; and does any write-form configuration replays of R494 recover the class?
2. **`unretGold`**: is the gold session below the 16-bullet retrieval cap (the doubled-budget
   configuration recovers it), or does it stay unseen; and does any of the eight committed arms
   ever answer one of the 9?

## What is measured (zero calls, CNY 0)

Inputs: the R486 baseline record, the R493 hash-only locus fixture, the R494 write-form shadow
fixture (eight configurations), the R493 record and the eight committed arm records. Per residual
task the derived fixture stores counts and booleans only — no token text and no session text.

- **Visibility**: an answer session counts as visible when its `(id)` marker appears in the
  baseline rendered pack (the R488 marker test).
- **Digit twin**: numeric gold-token values are recovered by enumerating plain, `$`-prefixed and
  `%`-suffixed integers from 0 to 200,000 and SHA-256 matching against the locus fixture; a
  missing numeric token is a digit twin when its digits equal the digits of some numeric token in
  the baseline pack with bullet-header timestamps stripped.
- **Write-form recovery**: for each R494 shadow configuration, the number of the cohort's tasks
  whose R493-style task class leaves the class (`numeric` / `unretGold`) or becomes `full`.
- **Arm stability**: correctness of the cohort on each of the eight committed arm records.

## Prediction

- **`numericSessionVisible`**: at least 95% of the 42 numeric tasks have at least one answer
  session visible in the baseline pack. Predicted **true** (all 42).
- **`numericValueAbsent`**: at least 50% of numeric tasks have a missing value with no digit twin
  (the answer number does not appear in the pack). Predicted **true** (38 of 42, 90.48%).
- **`numericDigitTwinMinority`**: at most 25% of numeric tasks are digit twins (formatting
  artifacts). Predicted **true** (4 of 42, 9.52%).
- **`numericWriteFormBlind`**: no shadow configuration recovers more than 5 of the 42 numeric
  tasks. Predicted **true** (maximum 3, `session-4`).
- **`numericArmStable`**: the numeric accuracy spread across the eight arms is at most 10 pp.
  Predicted **true** (observed 7.14 pp).
- **`unretDepthRecoverable`**: the doubled-budget configuration (`window-1600-budget32k`) makes at
  least 50% of the 9 unretGold tasks leave `unretGold` (their gold session becomes visible).
  Predicted **true** (6 of 9: 2 full, 4 truncated).
- **`unretDepthResidual`**: at least 1 of the 9 stays `unretGold` under that configuration.
  Predicted **true** (3 remain).
- **`unretZeroAllArms`**: all eight committed arms score 0 correct on the 9. Predicted **true**.
- **`dispatchRecommended` is always false**: the census buys nothing and names no next pair.

## Decision rule (fixed before the record is built)

Each flag is computed from raw counts against its threshold in the record's `config`; the
thresholds above are the ones the record carries. `dispatchRecommended` is the constant `false`.

## Refutation

- **If `numericSessionVisible` fails**, numeric errors include retrieval misses and the class is
  not a read/computation class; R493's exclusion of numeric tokens from "missing fact" is wrong.
- **If `numericValueAbsent` fails** (digit twins are the majority), the numeric gap is a
  tokenizer artifact and no product change is warranted; the R492 coverage measurement is
  retracted for numeric tokens.
- **If `numericWriteFormBlind` fails**, a write-form configuration already recovers a large share
  of numeric tasks and R494's budget arm is not the only candidate lever.
- **If `unretDepthRecoverable` fails**, the 16-bullet cap is not what hides the gold sessions and
  the R494 budget configuration cannot be the answer for this class either.
- **If `unretZeroAllArms` fails**, some arm in the committed set already answers these tasks and
  the class is not a uniform zero.

## Amendment (2026-12-31)

An exploratory tally over the committed fixtures was read before the thresholds above were written,
so every number is descriptive and no probability is claimed. The thresholds were fixed before the
record was built and are not moved after the fact.
