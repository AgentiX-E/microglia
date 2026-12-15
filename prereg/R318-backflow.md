---
id: R318-backflow
step: R318
opened: 2026-12-15
arms: memory
sample: 32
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

# R318 — gate two: the backflow gate (bidirectional case gate + contamination audit) and its rate

**Registered** 2026-12-15. Gate two asks whether data flowing back from an evaluation run into the
suite can be intercepted automatically by a bidirectional gate and a contamination audit, with the
interception rate queryable. This registration adds `capture/backflow.ts` (`adjudicateBackflow`,
`backflowDigestOf`, `backflowLines`, schema `microglia.backflow/1`, audit schema
`microglia.backflow-report/1`), a `microglia backflow` subcommand in the existing CLI, and the
committed record `poc-backflow-r318.json` built from a deterministic 16-case slice of the real R300
per-case rows plus sixteen injected probes. It buys no model call.

## Prediction

- **The clean slice is admitted and every injected probe is intercepted.** Sixteen rows of the
  committed R300 record (spread across all 11 databases), each with the run's gold answer as both
  expected and oracle and an empty patch, are admitted with reason `null`. Sixteen probes derived
  from the same rows are rejected one per rung: `holdout-leak` 4 (two flags, two digests in the
  frozen holdout set), `eval-contamination` 4 (two exposure flags, two digests in the exposed set),
  `lineage-broken` 2 (one content-digest tamper, one foreign suite revision), `oracle-failed` 2 (one
  wrong oracle, one empty oracle), `empty-patch-passes` 2 (one exact, one whitespace-equal),
  `duplicate` 2 (two copies of admitted cases). The gate never reads a label; the command refuses to
  write if any verdict disagrees with the registered expectation.
- **The record's rate is 0.5000 with Wilson [0.3363, 0.6637].** 32 candidates, 16 admitted, 16
  rejected; the probe summary reads dirty 16/16 intercepted, clean 16/16 admitted, 0 false rejects.
- **The audit recomputes.** `pnpm eval:backflow -- --check --record poc-backflow-r318` rebuilds the
  record from the R300 source byte for byte and prints `the backflow audit recomputes to itself`;
  `microglia backflow --record poc-backflow-r318` prints the summary, the reason line and 32 rows.
  A missing file, non-JSON, wrong schema, tampered audit, tampered candidate, missing or malformed
  source, short slice, missing extras or duplicated clean content exits 1 with a named reason.
- **Module coverage.** `capture/backflow.ts` and `eval/command.ts` reach 100% statements, branches,
  functions and lines under their suites; `lane-eval.ts` stays at 100%.
- **Gate two in CI.** `pnpm eval:backflow -- --check --record poc-backflow-r318` followed by
  `pnpm microglia backflow --record poc-backflow-r318` runs in `pnpm check`, the ci mirror and the
  provider-free contract job, with zero model calls and zero provider keys.

## Refutation

- **Void** if a probe's verdict disagrees with the ladder, if a holdout or exposed digest is counted
  in the wrong rung, if the release digest lists intercept clean rows through off-slice collisions,
  or if the interception rate is not rejected over candidates.
- **Mechanism fails** if a stored audit that no longer recomputes is accepted, if a duplicate of a
  rejected row is counted as a duplicate, if a whitespace-only empty patch is rejected, if a
  whitespace-variant oracle is rejected, or if the command writes a record whose expectations are not
  met.
- **Partial** if the modules build, the record writes and checks, but one required coverage dimension
  falls below 95% or a refusal branch is unreachable.
- **Pass** if every prediction holds in `poc-backflow-r318.json`, both commands exit 0 offline, and
  the contract suite holds the new modules at 100/100/100/100.

## Outcome — gate two closed: 32 candidates, 16 clean admitted, 16 probes intercepted (2026-12-15)

`pnpm eval:backflow -- --record poc-backflow-r318 --write` printed
`[backflow] poc-backflow-r318 candidates=32 admitted=16 rejected=16 interception=0.5000 [0.3363, 0.6637]`,
`reasons holdout-leak=4 eval-contamination=4 lineage-broken=2 oracle-failed=2 empty-patch-passes=2
duplicate=2` and `probes dirty=16 intercepted=16 clean=16 falseRejects=0`. `--check` recomputed the
record to itself; `microglia backflow` printed the same summary plus 32 rows; the committed record
embeds the 16-case slice (all 11 databases) and 16 probes. `capture/backflow.ts`, `eval/command.ts`
and `eval/lane-eval.ts` each measured 100/100/100/100. All predictions held; zero model calls.
