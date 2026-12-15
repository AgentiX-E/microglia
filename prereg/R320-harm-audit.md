---
id: R320-harm-audit
step: R320
opened: 2026-12-15
arms: none
sample: 1534
split: dev
gates: V1,V2,V3,V4,V5,V6,V7,V8,V12,V32,V44,V48,V77
---

# R320 — where the harm is: a mutation audit of the full BIRD dev cell

**Registered** 2026-12-15, before this command existed, as an **analysis registration**. Nothing
new is dispatched and nothing is bought: the sole input is the committed R319 record
(`eval/results/poc-sota-bird-dev-R319-bird-dev-bill.json`, 1,534 paired cases), and every number
below is arithmetic over its rows. The hypotheses were written after the R319 aggregate
(−0.20pp [−1.83, +1.43], 81 gained, 84 lost) was published and before the recount was coded; the
record is a deterministic recount, not a new experiment, and it states that ordering in its own
fields.

The question this round exists to settle is the one the operator keeps raising: *is the negative
effect a property of what is stored, or of how the stored thing is used?* The aggregate cannot
tell them apart, because it averages four outcomes into one number. The R319 record can, because
each row carries both SQL texts (`predictedSql`, `baselineSql`), the served rule ids, the
retrieval coverage and the execution flags.

## Prediction

Outcome classes over the 1,534 paired rows: `stable-correct`, `stable-wrong`, `gained`, `lost`. A
row is **mutated** when its two SQL texts differ after whitespace normalisation (runs of whitespace
collapsed to one space, ends trimmed); an **unchanged** row is therefore expected to have the same
correctness in both arms by construction.

- **P1 — mutation carries the effect.** Every paired flip lies in a mutated row; unchanged rows
  contribute zero gained and zero lost. The record refuses a source where an unchanged row has
  `correct ≠ withoutMemoryCorrect`.
- **P2 — change precision is a coin flip.** Among mutated rows that flipped (gained + lost), the
  share that end correct is inside [0.40, 0.60] and its 95% Wilson interval contains 0.50. The
  predicted point is 81/165 = 0.491.
- **P3 — a second served rule does not measurably raise the harm.** With rules = 1 (n ≈ 1,026)
  and rules = 2 (n ≈ 508), the two strata are compared as paired deltas. The predicted extra harm
  of the second rule is smaller than its own minimum detectable difference (predicted
  `UNRESOLVED` for both strata); a verdict of `HARM` with p < 0.05 in the two-rule stratum
  refutes the prediction.
- **P4 — harm concentrates where retrieval overlap is weakest.** Coverage bands are fixed at
  [0, 0.20), [0.20, 0.33), [0.33, 0.50), [0.50, 1]. The lowest band is predicted to have a
  negative delta and the [0.20, 0.33) band a positive one; the lowest band is predicted to stay
  `UNRESOLVED` (its expected MDE is above 4pp on n ≈ 447). A significant negative in the lowest
  band refutes the prediction's "unresolved" clause and is reported as the finding it is.
- **P5 — losses are semantic, not executional.** Fewer than 1 in 10 lost rows fails parsing or
  execution with memory where the baseline succeeded; the predicted 95% Wilson upper bound stays
  below 0.10 (expected 3/84 = 0.036).
- **P6 — rule-level harm is diffuse.** Of the served rules (predicted ≈ 919), the ten rules with
  the most loss links account for less than 35% of all loss links (predicted ≈ 19%), and more rules
  hurt only than both hurt and help.
- **P7 — descriptive per-database scan, no claim.** The eleven per-database cells are reported
  with intervals as a scan and are explicitly *not* a confirmatory test: 11 simultaneous intervals
  at 95% expect about half a false positive. Any cell outside its interval is labelled a candidate
  for the next registration, not a finding.

## Refutation

- A source where an unchanged row flips correctness, or whose row count disagrees with `n.eval`,
  is refused outright: the arithmetic has no meaning on it.
- P2 is refuted if the Wilson interval excludes 0.50; the record then reports a change precision
  that is not a coin flip without softening the interval.
- P5 is refuted if the breakage share reaches 0.10 or its Wilson upper bound reaches 0.10.
- P6 is refuted if the top-ten share reaches 0.35 or if rules that both hurt and help outnumber
  rules that hurt only.
- Any hypothesis refuted is recorded as refuted; no interval is recomputed at a different
  confidence to avoid the refutation.

## Readback

Filled by `pnpm eval:harm-audit -- --record poc-harm-audit-r320 --write` and committed with the
record. The record `eval/results/poc-harm-audit-r320.json` is rebuilt byte for byte by `--check`,
which is the gate this command adds to the build.
