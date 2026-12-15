---
id: R316-public-matrix
step: R316
opened: 2026-12-14
arms: memory
sample: 114
gates: V1,V2,V3,V5,V6,V7,V8,V32,V44
recallFloor: 0
facadePair: off
trainDomain: retail
testDomain: retail
recallDomain: retail
distillUnit: correction
distillScope: edited
packBudget: 1200
taskSplit: official
trainTasks: 74
testTasks: 40
trials: 4
temperature: 0
storeFile: eval/stores/r309-retail.json
release: v1.0.1
---

# R316 — the public matrix: every certified reading on accuracy x cost with its noise marked

**Registered** 2026-12-14. M8 asks for the 60 decisive dimensions projected onto accuracy and cost with
the resolution of each reading stated rather than implied. Three certified sources already carry enough
metadata to be projected without inventing a number: the R315 τ² retail cross-fit (3 arms, 114 tasks,
pass^4, two folds), the R300 BIRD dev run (800 questions, deepseek-flash, three treatment arms against
the no-memory baseline) and the negative-effect replay (63 ablation dimensions, 60 decisive, 3 declared
inert). This registration buys no model call: it ships the Harness Card, the QCRI nine-item gate, the
public-matrix assembler and its command, then projects those three sources and names every missing lane
as a gap.

## Prediction

- **Harness Card hashes recompute.** `harnessCard` is content-addressed (`harnessHash` 16 hex digits via
  `hashJson`); `verifyHarnessCard` accepts the built card and rejects a card whose any field is edited;
  `harnessCardDrift` names every differing field between two cards; judge marks are `same-source` when
  judge and target providers match, `heterogeneous` when they differ, and `none` when no judge is given;
  `assertHeterogeneous` refuses both `none` and `same-source`.
- **QCRI is a real gate.** `qcriCheck` returns 9/9 for a complete reading and names each missing item
  (metric, magnitude, interval, cost, harness, dataset version, scorer version, judge heterogeneity,
  raw trajectory reference); an interval that excludes its own magnitude fails the interval item; the
  public matrix refuses to assemble any row that is not 9/9.
- **Matrix census.** The R316 record `poc-public-matrix-r316.json` states 3 arms, 6 contrasts, 9/9 rows
  QCRI-complete, 63 dimensions (60 decisive, 3 declared inert), 8 explicit gaps, and a bill equal to the
  sum of the three sources' paid dispatches: **$3.4504 ± $0.0005 (≈ ¥24.84) over 26,895 calls**.
- **Noise marks.** All three τ² contrasts remain `UNRESOLVED` with MDE above 5pp and are marked
  `unresolved`; all three BIRD contrasts have MDE below 5pp and are marked `resolved-null`; zero
  contrasts are `significant`. The matrix summary line reads `noise=0/3/3`.
- **Gaps are explicit, not zero.** Eight gaps: LongMemEval-S, LoCoMo, JudgeBench, RM-Bench, SWE-bench
  Pro V2 and τ² interactive as `not-implemented`; ALFWorld as `interval-missing`; BIRD full dev as
  `cost-missing`.
- **Module coverage.** `harness-card.ts` and `public-matrix.ts` reach 100% statements, branches,
  functions and lines under their suites, and the CLI refuses malformed sources, incomplete arm
  metadata, mislabelled BIRD/replay documents and any record that does not recompute.

## Refutation

- **Void** if any projected row is not QCRI 9/9, if a source's stated accuracy/interval/p/MDE disagrees
  with what the command reads, or if the total bill differs from the sum of the three sources' recorded
  bills.
- **Mechanism fails** if `harnessCard`'s hash does not change when a field changes, if a QCRI-incomplete
  reading passes, if a BENEFIT verdict is accepted without clearing its own MDE, if a `BIRD` contrast is
  marked `significant` without a verdict that supports it, or if `--check` accepts a hand-edited record.
- **Partial** if the modules build and the matrix assembles but one required coverage dimension falls
  below 95% or a refusal branch is unreachable.
- **Pass** if every prediction above holds in the committed record, `pnpm eval:public-matrix -- --check
  --record poc-public-matrix-r316` recomputes to itself, and the contract suite holds both modules at
  100/100/100/100.

## Outcome — the matrix recomputes to itself; zero significant contrasts, three unresolved, three resolved-null (2026-12-14)

The command projected the three certified sources with zero model calls and a total bill equal to the
paid dispatches already recorded: **$3.4504 (≈ ¥24.843) over 26,895 calls**. Census: 3 arms, 6 contrasts,
9/9 rows QCRI 9/9, 63 dimensions (60 decisive, 3 declared inert), 8 gaps, noise **0 significant / 3
unresolved / 3 resolved-null**.

| contrast | delta | 95% interval | p | MDE | noise |
|---|---|---|---|---|---|
| tau2-crossfit/knowledge | +4.39pp | −2.63, 11.40 | 0.3323 | 10.13pp | unresolved |
| tau2-crossfit/selection | +0.88pp | −7.02, 8.77 | 1.0000 | 10.71pp | unresolved |
| tau2-crossfit/net | +5.26pp | −3.51, 13.16 | 0.3075 | 12.04pp | unresolved |
| bird-dev/full-vs-none | +0.50pp | −1.63, 2.63 | 0.7239 | 2.97pp | resolved-null |
| bird-dev/full-one-vs-none | −1.25pp | −3.38, 0.75 | 0.2750 | 2.89pp | resolved-null |
| bird-dev/full-declarative-vs-none | +0.25pp | −1.88, 2.25 | 0.9050 | 2.93pp | resolved-null |

### The predictions, scored

| prediction | registered | measured | |
|---|---|---|---|
| Harness Card hashes recompute; drift names fields; judge marks derived | 16-hex content hash, same/heterogeneous/none | all hold; hash `f5fa47c0835b6e1e` for the default card, verify rejects edits | holds |
| QCRI 9-item gate refuses incomplete rows | 9/9 required | all 9 arms/contrasts complete; interval-without-delta refused | holds |
| census 3 arms, 6 contrasts, 9/9 QCRI, 60/63 decisive, 8 gaps, $3.4504 | $3.4504 ± $0.0005, 26,895 calls | machine output matches to the last digit | holds |
| noise 0 significant / 3 unresolved / 3 resolved-null | τ² unresolved, BIRD resolved-null | summary `noise=0/3/3`; no contrast significant | holds |
| gaps explicit (6 not-implemented, 1 interval-missing, 1 cost-missing) | 8 gaps | 8 gaps, statuses as registered | holds |
| both modules 100/100/100/100 | every dimension 100 | 100 / 100 / 100 / 100 under the three suites | holds |
