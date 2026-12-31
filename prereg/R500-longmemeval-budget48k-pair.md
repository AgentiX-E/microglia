---
id: R500-longmemeval-budget48k-pair
step: R500
opened: 2026-12-31
arms: cortex-notes-window-stem-time-budget32k,cortex-notes-window-stem-time-budget48k
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R500 — the next rung of the pack-budget ladder: budget48k against a fresh budget32k baseline

**Registered** 2026-12-31, before either arm is dispatched, on the R494 write-form shadow
(`poc-longmemeval-write-shadow-r494`), the R498 error audit (`poc-longmemeval-error-audit-r498`)
and the R499 judge repair (`poc-judge-tail-repair-r499`).

## The claim under test

R496 bought the doubled pack budget (`cortex-notes-window-stem-time-budget32k`: limit 16 -> 32,
maxChars 16,000 -> 32,000) against a fresh baseline and claimed it: 415/500 against 396/500, exact
McNemar p = 0.007943, +3.8 pp stored and +4.8 pp after R499's judge repair (421/500). R498 then
audited the claimed arm's 85 remaining errors: the pack still truncates 18 of them (`truncated`
class) and leaves 28 unscored, while 14 of the pair's 40 discordant tasks sit on the `full`
boundary. The R494 shadow re-run on the next rung (`limit 48`, `maxChars 48,000`, window 1,600,
stemmed, time-normalised) projects 10 `truncated -> full` conversions (54 -> 44), `full` 265 -> 277
(net +12), `unretOther` 14 -> 9, `computed` 13 -> 20, `numeric` 41 -> 38 at a mean pack of 46,326
characters (1.51x the 32k arm's 30,587), projected accuracy 87.08 -> 88.01 (+0.93 pp).

The question this round buys: **does the next rung of the ladder still pay on the full 500-task
LongMemEval-S split, judged under the repaired judge, against a fresh same-judge baseline?**

## Design

- Two arms, both dispatched **fresh** through `.github/workflows/memory-lanes.yml`
  (`workflow_dispatch`) with `fixture=full`, `judge=true`, `concurrency=1`, `limit=0`, `offset=0`,
  `stride=1`, `deadline_min=200`, `model=deepseek-flash`, `read_policy=none`, `embedding_ceiling_cny=0`,
  in the off-peak band (the dispatch script refuses before 10:00 UTC).
- Baseline: `memory_layer=cortex-notes-window-stem-time-budget32k`, record
  `poc-memory-lane-full-lme-window-budget32k-r500`, ceiling **1,100 calls / CNY 3.40**.
- Treatment: `memory_layer=cortex-notes-window-stem-time-budget48k`, record
  `poc-memory-lane-full-lme-window-budget48k-r500`, ceiling **1,100 calls / CNY 6.00**.
- **Judge pinned to thinking off at 512** (`MEMORY_LANE_JUDGE_THINKING = 'off'`): R499 measured
  thinking-off-512 resolving 49/49 judge tails with 19/20 control agreement for CNY 0.018. Both arms
  carry the same judge, so the pair cannot inherit the R498 tail; R498 recorded 7 tails per 500 on
  the budget32k arm under default thinking.
- Paired test: exact two-sided McNemar over the 500 tasks of the fresh pair, recomputed from the
  per-task correctness the two records carry; no item is dropped and no stratum is tested.
- Mechanism read: the R493 token classifier is applied to both fresh records (same locus fixture,
  same `deriveLocusRows`) and the class transition table is reported beside the pair.
- Price: ceilings **CNY 9.40** total (3.40 + 6.00), 1,100 calls per arm. The projection from R496's
  token counts (budget32k arm 3.02 CNY, 3,515,376 answer prompt tokens at a mean pack of 30,521
  characters, 3,324 cached tokens per call) puts the treatment near **CNY 4.9** and the fresh
  baseline near **CNY 2.9** (less if the provider's prefix cache still holds R496's identical
  baseline prompts), so the expected pair is **CNY 6-8**, inside the approved 6-9 range.

## Prediction

- **Fresh baseline reproduces the repaired board**: `correct` within +/-2.5 pp of R499's repaired
  421/500 (84.2%) for the same preset, and its class vector within contamination tolerance of the
  R496 budget32k split re-derived on the fresh pack.
- **The next rung moves the pair in the shadow's direction by about +0.93 pp**: delta positive,
  point estimate at or below +3.0 pp; a reading above +4.5 pp is a surprise worth a replication
  note.
- **The mechanism is the one the shadow named**: the arm converts at least 5 of the baseline's
  `truncated` tasks to `full` and gains at least 5 `full` tasks net (shadow predicted 10 and +12).
- **The price holds**: each arm stays inside its ceiling, the pair inside CNY 9.40, both records
  detect the off-peak band, and both replay clean from their stored replies.

## Decision rule (fixed before the run)

- **Claim** the budget48k arm for this lane only if exact two-sided McNemar p is below 0.05 **and**
  delta is positive on the fresh pair. On that outcome the product default moves to
  `cortex-notes-window-stem-time-budget48k` for this lane and the board row quotes the fresh pair.
- **Retire** the rung otherwise: a p at or above 0.05 or a non-positive delta ends the 48k branch
  with no third run. A retire leaves the 32k arm as the default and records the ladder's measured
  marginal return at 1.51x the pack characters.
- The class transition table is descriptive; a transition that contradicts the shadow (for
  example full gains below 5 with a significant positive delta) is reported as a mechanism
  mismatch, not suppressed.

## Refutation

- **If the fresh baseline moves by more than 2.5 pp** from R499's repaired 421/500, the dispatch is
  recorded as a drift finding, not a test of the next rung.
- **If the fresh pair's discordance exceeds 0.15** (more than 75 disagreements), the run is
  reported as a variance finding rather than a verdict.
- **If either record fails its replay** (`--check` over stored replies) or stops before `completed`
  at a ceiling, the round bought nothing and is recorded as an incomplete dispatch.
- **If the class transition does not move** (no more than one `truncated` task becomes `full`),
  the shadow's mechanism is refuted even if the aggregate delta happens to be positive.

## Amendment

None. The judge thinking switch is pinned off for both arms from the start; the baseline's drift
reference is the R499 repaired value 421/500, and the stored R496 value 415/500 is carried beside it
in the record as the un-repaired reading.
