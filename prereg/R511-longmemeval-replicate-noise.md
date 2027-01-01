---
id: R511-longmemeval-replicate-noise
step: R511
opened: 2027-01-01
arms: cortex-notes-window-stem-time, cortex-notes-window-stem-time-budget32k, cortex-notes-window-stem-time-polarity
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R511 — what does an identical re-run of one 500-task arm disagree with itself about?

**Registered** 2027-01-01, zero calls, before the ledger is built, on the seven committed 500-task
LongMemEval-S records that share one model (`deepseek-flash`) and one judge (`thinking` off at 512
under the R499 repair where it applies): `window-r486`, `window-r496`, `window-budget32k-r496`,
`window-budget32k-r500`, `window-budget48k-r500`, `window-polarity-r395` and `window-polarity-r486`.

## The claim under test

Three of the committed arms were run twice with the same arm id on the same 500 tasks:
`cortex-notes-window-stem-time` (396 then 394 correct), `cortex-notes-window-stem-time-budget32k`
(415 then 426) and `cortex-notes-window-stem-time-polarity` (401 then 393). Every published rung of
the budget ladder is a single draw of its arm, and every candidate gate (R508's self-check gate of
8 tasks, R509's flippable pool of 16 tasks) is expressed in tasks. This round measures how much two
draws of one arm disagree, with the prompt hash as the identity check: where the prompt hash of a
task matches between the two draws, the context handed to the model was byte-identical, so whichever
of the two verdicts differs is provider or judge nondeterminism and not a change of memory.

## What is measured

- **Population.** The 500 tasks of each record. Three replicate pairs (`budget32k`, `polarity`,
  `window`) and the two claimed rungs of the ladder (`r496-budget32k`, `r500-budget48k`), each pair
  aligned by task id.
- **Per pair.** `promptMatched` (task ids whose two prompt hashes are equal), `bothCorrect`,
  `bothWrong`, `aOnly`, `bOnly`, `discordant`, `discordancePp`, `netTasks` = b − a, `netPp`, and an
  exact two-sided sign test on the discordant tasks. Every count is reported twice: over all 500
  tasks and over the prompt-matched subset only. The per-record cost in CNY is carried alongside.
- **Band.** `band.tasks` = the largest |netTasks| over the three replicate pairs, `band.pp` the same
  in points, `maxDiscordant` the largest discordance. The two ladder rungs are then compared with
  that band; the R508 self-check gate (8 tasks) and the R509 flippable pool (16 tasks) are compared
  with both the band and the discordance.
- **Ceiling.** Zero HTTP calls, CNY 0. Offline readback of committed records only.

## Prediction

- **Prompt identity.** At least 486 of 500 prompt hashes match in every replicate pair, and both
  the `budget32k` and `window` pairs match on all 500: the polarity pair was re-run after the pack
  rendering changed on some tasks, and the record will say how many.
- **Discordance.** Two draws of one arm disagree on 20 to 23 tasks (4.0 to 4.6 pp), far above the
  8-task gate, while the net drift of the same pair stays at or below 11 tasks (2.2 pp).
- **Ladder.** Both claimed rungs (19 and 14 tasks) sit outside the replicate net band, so the
  budget ladder's claims survive this audit; the single-draw noise band of the lane is 11 tasks.
- **Gates.** The R508 self-check gate of 8 tasks sits inside the 11-task replicate band, and the
  R509 flippable pool of 16 tasks sits inside the 20–23 task replicate discordance and above the
  net band: neither can be read as a single-draw effect without a replicate.
- **Decision consequence.** `dispatchRecommended` stays false. No accuracy is claimed and no
  configuration changes; the next paid step is a replicate of the claimed arm, not a new mechanism.

## Decision rule (fixed before the record is built)

- The record is **built** iff it rebuilds byte for byte from the committed fixture, and every
  replicate pair's two records carry the same `arm` id.
- `band.tasks` is the maximum |netTasks| over the replicate pairs, `maxDiscordant` the maximum
  discordance; no threshold is moved after seeing the counts.
- `insideBand` is `tasks <= band.tasks`, `insideDiscordance` is `tasks <= maxDiscordant`,
  `ladderOutsideBand` is true iff every rung's |netTasks| > band.tasks.

## Refutation

- **Identity refuted.** If any replicate pair's prompt hashes matched on fewer than 90% of tasks,
  the pair would not be two draws of one prompt set and its discordance would not be noise.
- **Band refuted.** If a replicate pair's |netTasks| reached or exceeded the smaller ladder rung
  (14 tasks), the claim that the claimed ladder rungs sit outside the replicate band would be
  refuted.
- **Gate refuted.** If the replicate discordance fell below the 8-task self-check gate, the claim
  that a single-draw gate of that size cannot separate a mechanism from nondeterminism would be
  refuted.
- **Replay.** If any recorded number is not recomputable from the stored fixture, or the replay
  refuses the record, every number in it is refuted.
