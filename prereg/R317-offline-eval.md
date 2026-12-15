---
id: R317-offline-eval
step: R317
opened: 2026-12-15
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

# R317 — gate one: the offline three-lane `microglia eval` and the ALFWorld lane closed

**Registered** 2026-12-15. Gate one asks whether offline CI can run the three committed lanes
(BIRD / τ² / ALFWorld) and print each lane's Harness Card and paired intervals. R316 named ALFWorld
as `interval-missing` because `measured-effects.json` recorded point deltas without intervals or
bills, while the R186 and R188 dispatch readings in the history do carry paired bootstrap intervals,
discordance counts and whole-dispatch bills. This registration adds those two committed readings as
a fourth certified source of the public matrix, introduces the `microglia` CLI (`microglia eval`, a
content-audited offline report over the committed record), and wires both into the check chain and
the provider-free contract job. It buys no model call.

## Prediction

- **ALFWorld projects three paired contrasts with real intervals and bills.** From the committed
  R186 reading (`alfworld-r186-reading.json`): `always-in@kind+anyline vs none@anyline` +24.45pp
  [18.98, 29.93] p=0.0000 MDE 8.97pp → `BENEFIT` / `significant`; `always-in@kind+anyline vs
  always-in@anyline` +2.55pp [0.00, 5.47] p=0.0806 MDE 3.96pp → `UNRESOLVED` / `resolved-null`.
  From R188 (`alfworld-r188-reading.json`): `always-in@turn vs always-in@turnplacebo` −0.73pp
  [−3.28, 1.82] p=0.6550 MDE 3.54pp → `UNRESOLVED` / `resolved-null`.
- **Census after the ALFWorld projection.** 3 arms, 9 contrasts, 12/12 rows QCRI 9/9, 63 dimensions
  (60 decisive, 3 declared inert), **7 gaps** (ALFWorld removed; LongMemEval-S, LoCoMo, JudgeBench,
  RM-Bench, SWE-bench Pro V2, τ² interactive not implemented; BIRD full dev cost missing), noise
  **1 significant / 3 unresolved / 5 resolved-null**, total bill **$4.7288 ≈ ¥34.0475 over 53,794
  calls** (the R186 dispatch bill is counted once even though both contrasts cite it).
- **`microglia eval` audits before it prints.** The command reads `poc-public-matrix-r317.json`,
  recomputes every Harness Card hash and every QCRI grade from the row's own fields, requires all
  three lanes to be present with at least one paired interval, checks the census against the rows
  and the summed source bills, and prints each lane's cards and paired intervals. It exits 0 for
  the committed record and exits 1 (with a named reason) for a missing/unknown command, a bad flag,
  a missing file, non-JSON text, a wrong schema, a tampered card, an incomplete QCRI row, a missing
  lane, a lane without intervals, or a census whose cost disagrees with its sources.
- **Module coverage.** `lane-eval.ts` reaches 100% statements, branches, functions and lines under
  its suite; `harness-card.ts` and `public-matrix.ts` stay at 100%.
- **Gate one in CI.** `pnpm eval:public-matrix -- --check --record poc-public-matrix-r317` followed
  by `pnpm microglia eval --record poc-public-matrix-r317` runs in the provider-free contract job
  and in the check chain, printing the three lanes' Harness Cards and paired intervals with zero
  model calls and zero provider keys.

## Refutation

- **Void** if any ALFWorld contrast is not QCRI 9/9, if a reading's wins/rate/delta/seed/discordance
  disagree with what the command reads, or if the census bill double-counts the R186 dispatch.
- **Mechanism fails** if `microglia eval` prints a record whose card hash or QCRI grade no longer
  recomputes, accepts a record missing one of the three lanes, or accepts a lane with no paired
  interval, or if `--check` still accepts the old record after the projection changed.
- **Partial** if the modules build and the report prints but one required coverage dimension falls
  below 95% or a refusal branch is unreachable.
- **Pass** if every prediction holds in `poc-public-matrix-r317.json`, `pnpm microglia eval
  --record poc-public-matrix-r317` exits 0 with three lanes, and the contract suite holds all new
  modules at 100/100/100/100.

## Outcome — ALFWorld closed, three lanes emit Harness Cards and paired intervals offline (2026-12-15)

The projection produced `poc-public-matrix-r317.json` with zero new model calls:
`[matrix] poc-public-matrix-r317 arms=3 contrasts=9 qcri=12/12 noise=1/3/5 dimensions=60/63 gaps=7
cost=$4.7288 (CNY 34.0475) calls=53794`. The ALFWorld contrasts read `+24.45pp [18.98, 29.93]
p=0.0000 mde=8.97pp BENEFIT noise=significant`, `+2.55pp [0.00, 5.47] p=0.0806 mde=3.96pp
UNRESOLVED noise=resolved-null`, and `-0.73pp [-3.28, 1.82] p=0.6550 mde=3.54pp UNRESOLVED
noise=resolved-null`. `microglia eval` printed all three lanes — τ² retail (3 arms, 3 contrasts,
2 cards), BIRD dev (3 contrasts, 1 card), ALFWorld (3 contrasts, 1 card) — with `qcri=12/12` and
exit code 0. All predictions held; every `lane-eval.ts` dimension measured 100%.
