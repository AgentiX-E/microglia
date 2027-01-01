---
id: R512-longmemeval-budget48k-replicate
step: R512
opened: 2027-01-01
arms: cortex-notes-window-stem-time-budget48k
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R512 — a second draw of the claimed 48k arm, so its own single-draw band is measured

**Registered** 2027-01-01, before the dispatch, on the R511 replicate ledger
(`poc-longmemeval-replicate-noise-r511`, band 11 tasks / 2.20 pp, discordance 20–23 tasks) and the
R500 record of the claimed arm (`poc-memory-lane-full-lme-window-budget48k-r500`, 440/500, CNY
2.9952).

## The claim under test

The lane default `cortex-notes-window-stem-time-budget48k` has exactly one draw on the 500-task
split. R511 measured three other arms run twice: they disagree on 20 to 23 tasks and their net drift
stays within 11 tasks (2.20 pp). Every gate that has since been written in tasks — R508's 8-task
self-check gate, R509's 16-task flippable pool — is of that order, so the default arm's own replicate
band has to be measured rather than borrowed from other arms. This round buys the second draw of the
same arm, the same recipe and the same judge, at the off-peak band, and nothing else.

## Design

- One arm, one dispatch: `.github/workflows/memory-lanes.yml` (`workflow_dispatch`) with
  `lane=longmemeval-s`, `memory_layer=cortex-notes-window-stem-time-budget48k`, `fixture=full`,
  `judge=true`, `concurrency=1`, `limit=0`, `offset=0`, `stride=1`, `deadline_min=200`,
  `model=deepseek-flash`, `read_policy=none`, `embedding_ceiling_cny=0`,
  `not_before=04:00` (off-peak band), record `poc-memory-lane-full-lme-window-budget48k-r512`,
  ceiling **1,100 calls / CNY 6.00**.
- Identity: per-task `promptSha256` of the new record against the R500 record. A matched hash proves
  the context handed to the model was byte-identical, so any verdict that differs is noise.
- Readout (zero-call, after the run): discordant tasks, net drift in tasks, exact two-sided sign
  test on the discordant tasks, and the lane band updated to the maximum absolute net drift over the
  four replicate pairs (three from R511 plus this one).
- No new gate is defined here and no product setting changes: the round measures a band.

## Prediction

- **Identity.** The prompt hashes match on at least 450/500 tasks; the recipe and fixture are
  unchanged since R500, so 500/500 is expected.
- **Replicate disagreement.** Discordant tasks land in 15–25 and the absolute net drift stays at or
  below 15 tasks; if it clears 19 tasks it would match the smallest claimed ladder rung and the R511
  reading of that rung would have to be revisited.
- **Price.** Between CNY 1.00 and CNY 3.50 depending on how much of the prefix cache still holds the
  R500 prompts, inside the CNY 6.00 ceiling; no embedding.

## Decision rule (fixed before the run)

- The band is updated to `max(11, |net drift|)` tasks only if the dispatch completed, respected its
  ceiling, carried the judge, hashed every prompt, and replayed clean.
- No accuracy is claimed for the product from this round, and `dispatchRecommended` stays false.

## Refutation

- **Identity refuted.** If prompt hashes matched on fewer than 90% of tasks, the pair is not a
  replicate of the same context and its disagreement cannot be read as noise.
- **Band refuted.** If the net drift reached or exceeded 19 tasks, the R511 claim that both ladder
  rungs sit outside the replicate band would be refuted and the rung audit would have to be rerun.
- **Gate refuted.** If the discordance fell below 8 tasks, the R511 reading that an 8-task
  single-draw gate cannot separate a mechanism from nondeterminism would be refuted.
- **Replay.** If the record does not replay from its stored replies, every number in it is refuted.
