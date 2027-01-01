---
id: R518-longmemeval-strong-reader-pilot
step: R518
opened: 2027-01-01
arms: cortex-notes-window-stem-time-budget48k-strong-reader
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R518 — the stronger reader on the same prompt bytes

**Registered** 2027-01-01, before the targets fixture is derived and before the paid run, on the
released LongMemEval-S fixture (sha256 `fbad039f…`), the claimed 48k record
(`eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json`, sha256 `e967aacd…`, 440/500 =
88.0%, CNY 2.9952), its R512 replicate (`c4232140…`, 439/500, 98.19% of answer prompt tokens
cached), the R515 comprehension anatomy (`a0c2ced0…`, 19 comprehension misses found to be a reader
ceiling) and the R516 reader pricing ledger (`stronger-reader` CNY 12.1411 with the R500 cache
share, CNY 27.9377 with none).

## The claim under test

R515 showed the 19 comprehension misses of the claimed 48k arm are a reader failure: the gold
bullet is bullet 1 for 15 of 19, all 51 answer content tokens are present, only 10 of 19 answers
occur verbatim, 5 of 19 replies refuse and 16 of 19 miss again in the R512 replicate. R503 (single
call Chain-of-Note), R508 (self-check) and R517 (two-pass decompose-then-answer) all refuted
reader-side rewrites of the prompt. The one reader lever the lane has never priced by measurement
is the reader model itself: `stronger-reader` swaps `deepseek-flash` for `deepseek-v4-pro` on the
identical prompt.

## Why the price is measured rather than quoted

R516 priced `stronger-reader` at CNY 12.1411 for 500 tasks by carrying the R500 answer call's cache
share (64.97%) onto the new model, and at CNY 27.9377 with no cache at all. Two committed records
now fix what the cache actually is: R512 re-ran the identical R500 prompt and drew 98.19% cached,
so the cache is a strict-prefix per-model store that persists across runs; R517 opened the plan
call with a new instruction and drew 0 cached tokens across 4,709,022 prompt tokens, so any prefix
the store has not seen is a miss. A model the store has never served is the third case, and which
of the two prices is real decides whether 500 tasks fit the CNY 13 ceiling by a factor of 2.3.

## Treatment

For each of the 500 tasks the answer call is issued on `deepseek-v4-pro` with the **byte-identical
prompt R500 sent to `deepseek-flash`**: the record recomputes the prompt from the R500 item's own
pack and the released task row and refuses the task unless its sha256 equals the R500 record's
`promptSha256` for that id. Completion is capped at 4,096 tokens with thinking off — the R500
generation row — so the only difference between the two arms is the model that reads the prompt.
The judge is the R500 judge: `deepseek-flash`, the official judge prompt, 512 completion tokens,
thinking off.

## Order and cost fuse

The 500 tasks run in a registered order: the 19 comprehension misses first (in R500 record order),
then the other 41 misses, then the 440 tasks the claimed arm answered correctly. After every 20
dispatched tasks the bill spent so far is projected to 500 (`spent / dispatched x 500`); if the
projection exceeds the CNY ceiling the run stops with `stop = projection-ceiling` rather than
spending the ceiling on a run that cannot finish. Ceilings: `ceiling_calls` 1,100 and `ceiling_cny`
13 (the R516 price with a margin, and 2.17x the CNY 6 arm ceiling).

## What is measured

- **Probe.** Recoveries among the 19 comprehension misses: `probeRecovered` of `probeTasks` 19,
  gate 8 of 19 (the +1.6 pp recovery gate).
- **Full split.** Correct tasks against the R500 baseline per task: `recovered`, `lost`,
  `net = recovered - lost`, `deltaPp = (correct - 440) / 500 x 100`, in `items` order.
- **Projection.** `projectedFullCny` is the measured bill per dispatched task x 500, the price a
  complete 500-task buy costs at the cache rate this model actually drew.
- **Gates.** `ceilingRespected` (calls and CNY inside both ceilings), `planComplete` (all 500
  dispatched and stop `completed`), `judgeComplete` (every parsed answer has a judge call),
  `promptsHashed` (every call carries a 64-hex prompt sha256), `promptsMatchBaseline` (every answer
  call's prompt sha256 equals the R500 record's for that task), `targetsMatched`, `probeComplete`
  (all 19 comprehension tasks dispatched) and `parseGuard` (at most 1 parse failure).
- **Outcome.** `proceed` iff complete, judge complete, parse guard holds and net is at least 8;
  `retire` iff complete and net is at most 7; `probe-alive` iff stopped by a ceiling with the probe
  complete and `probeRecovered` at least 8; `probe-dead` iff stopped by a ceiling with the probe
  complete and at most 7 recovered; `incomplete` otherwise.

## Prediction

- **The new model draws no cache.** The projection at task 20 lands near CNY 27.9 per 500 tasks and
  the fuse trips at 20 tasks for about CNY 1.3, so the full split is not bought this round.
- **The probe decides the branch.** If `deepseek-v4-pro` recovers at least 8 of the 19
  comprehension misses, the reader branch is alive and R519 registers a complete buy at the measured
  rate (about CNY 28); if it recovers 7 or fewer, the reader branch closes for CNY 1.3 instead of
  CNY 13.
- **Ceiling even if alive.** Recovering all 19 reaches 459/500 = 91.8%, below the 94.0% bar, so
  after the reader branch the path to SOTA still requires the 22 coverage misses and the 19
  excluded tasks.

## What this round refuses to claim

- A `probe-alive` record is not an accuracy cell of its own: 19 tasks selected for being baseline
  misses cannot state a full-split accuracy, and no number from it enters the leaderboard row.
- The R511 replicate band (+/-2.2 pp) applies to any single draw; a complete run's net of 8 sits
  inside that band, so a `proceed` outcome must be replicated before it is claimed as a gain.
- `deepseek-v4-pro` with thinking off is the priced shape; a thinking-on reader is a different
  registration and a different bill.

## Decision rule (fixed before the record is built)

- The targets fixture is built from the R500 record's items and the R515 anatomy rows: 500 rows of
  `{id, baselineCorrect, comprehension}`, 19 comprehension misses first (in R500 record order), then
  the other 41 misses, then the 440 correct. No question, reply or pack text.
- The run is dispatched only after this registration is on `master` and its CI is green, inside an
  off-peak band (01:00–04:00 and 06:00–10:00 UTC are peak and pay double).
- The record is accepted iff its replay matches byte for byte; otherwise every number is refused
  even if the outcome field says `proceed`.

## Refutation

- **Affordability refuted.** A projection above the CNY 13 ceiling after 20 tasks refutes the R516
  price that carried the R500 cache share onto the new model; the run must stop there and report
  the measured per-task rate.
- **Mechanism refuted.** A probe that recovers 7 or fewer of the 19 comprehension misses refutes
  the reader-ceiling hypothesis on the stronger model; outcome must be `probe-dead`, or `retire`
  when the full split ran.
- **Cache refuted.** The measured `cachedTokens` of the pro answer calls refute the R516 pricing
  assumption directly: zero cached tokens across the probe means the model inherits no cache.
- **Baseline refuted.** Any task whose prompt sha256 differs from the R500 record's `promptSha256`
  refutes the claim that the two arms read one prompt; the record refuses the task.
- **Parse refuted.** If more than 1 answer fails to parse, the measurement is refused as
  `incomplete`.
- **Replay.** If any recorded number is not recomputable from the stored replies, the targets, the
  R500 record and the released fixture, every number in it is refuted.
