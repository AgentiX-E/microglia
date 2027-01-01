---
id: R519-longmemeval-shared-index-ledger
step: R519
opened: 2027-01-01
arms: cortex-notes-extract-session-stem-time-budget48k-pilot
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R519 — could a shared fact index be cheap enough, and could it reach 94.0%?

**Registered** 2027-01-01, zero calls, before the fixture is derived and the record built, on the
released LongMemEval-S fixture (sha256 `fbad039f…`, 500 tasks), the R506 write-side extract pilot
record (`eval/results/poc-longmemeval-extract-pilot-r506.json`, sha256 `f7feca14…`, 1,006
extraction calls over 22 coverage misses, 8 recovered, CNY 3.685) and the R502 residual ledger
fixture (`eval/fixtures/longmemeval-residual-ledger.json`, sha256 `c693c0a6…`, 60 misses: 19
comprehension, 22 coverage, 19 excluded).

## The claim under test

R518 closed the reader branch at CNY 1.0505: a stronger reader on the byte-identical prompt
recovered 4 of 19 comprehension misses, and its same-prompt bill projected to CNY 26.26 per 500
tasks. R506 recovered 8 of the 22 coverage misses with one extraction call per session, and R514
showed that every selective selector that fits the CNY 6 arm ceiling covers at most 6 of those 8.
The one structural objection that stayed open: both R505 and R514 priced an index as if every task
extracted its own haystack, while LongMemEval-S haystacks are built from a shared pool of
conversations, so a session that two tasks both carry could be extracted once and read twice.

Two questions follow, and this ledger answers both from committed bytes at zero calls:

- **Cost.** After sharing, what does a full 500-task index cost, against the CNY 6 arm ceiling and
  the CNY 2.9952 recorded baseline of the claimed 48k arm?
- **Reach.** Even if the index were free, what is the highest split accuracy this mechanism can
  reach, against the 94.0% self-reported reference held on the lane?

## What is measured

From the released fixture and the two committed R506/R502 records only, at zero model calls:

- **Census, two identities.** Every session statement of all 500 haystacks is enumerated through
  the lane's own chunker (`laneChunks(task, 'session', true)`, the unit R506 extracted). Each
  statement is identified by its sha256 (`statementDistinct`) and by the sha256 of its content with
  the `[date] (session) ` prefix stripped from every turn (`contentDistinct`). `contentChars` sums
  the first occurrence's characters per distinct content. The grep-level saving a shared index can
  harvest is `instances - contentDistinct`; the exact-statement saving is `instances - statementDistinct`.
- **Calibration.** Each of the 1,006 R506 extraction calls is joined to its statement by sha256 of
  `buildSessionExtractPrompt(statement)`. Prompt tokens are fitted linearly on statement characters
  over the joined calls (`slope`, `intercept`, `R2`, `rmse`, `maxAbsResidual`), completion tokens
  enter as the measured mean per call, and cached tokens are carried as measured.
- **Three bills.** Every bill is priced at the committed off-peak `deepseek-flash` row (miss 0.15,
  hit 0.003, out 0.6 USD/M) at the fixed CNY 7.2 conversion:
  - `naive`: one call per statement instance (`instances` calls, `charsTotal` characters).
  - `shared`: one call per distinct content (`contentDistinct` calls, `contentChars` characters).
  - `oracle`: the R506 bill as paid (1,006 calls on the 22 known miss tasks, CNY 3.6142), carried as
    the only form that fits the ceiling, and flagged in the limitations as oracle-targeted.
  Each bill reports `multipleOfCeiling` (against CNY 6) and `multipleOfBaseline` (against CNY
  2.9952) and `fitsCeiling`.
- **Coverage and pack shape.** The R506 recoveries by class (truncated / numeric / unretGold /
  unretOther) are counted; the measured ceiling is `440 + recovered` of 500, the class ceiling is
  `440 + 22` of 500, and both are compared to the 94.0% reference. Per coverage row the notes pack
  characters R506 rendered (`pack.rendered` length) are set beside the claimed arm's pack characters
  from R502 (`baseline.chars`) so the compression the mechanism applies to the prompt is reported
  as a ratio.

The fixture stores 500 census rows of integers, 1,006 calibration rows of four integers and 22
coverage rows of a class and three numbers; no question, answer, reply or pack text is stored. It
is derived once from the 256 MB released fixture and committed, so `--check` in CI rebuilds the
record byte for byte from the fixture without reading the released file.

## Gates (fixed before the record is built)

- **Join.** All 1,006 R506 extraction prompts match a censused statement of the same task, and the
  record's `totals.sessions` equals the sessions censused over the 22 target tasks (`promptJoin`).
- **Census consistency.** Summed rows equal the census globals; distinct counts never exceed their
  parents; content characters never exceed total characters (`censusConsistent`).
- **Calibration.** The linear fit reaches `R2 >= 0.95`; the bill is quoted only when it does
  (`calibrationGate`).
- **Sharing.** Content identity saves at least 15% of extraction calls, i.e. sharing is a lever
  rather than a rounding effect (`sharingGate`).
- **Affordability.** The shared bill is at most CNY 6 (`costGate`).
- **Reach.** The measured coverage ceiling is at least 94.0% of 500 tasks, i.e. 470
  (`coverageGate`).
- **Proceed.** `outcome` is `proceed` only when every gate above holds; otherwise `retire`.
  `dispatchRecommended` is always false: a ledger never authorises a purchase.

## Prediction

- **Sharing at statement identity is zero.** The extraction statement carries the `[date] (session)`
  prefix, so the same conversation read under two dates or two session ids is two statements; the
  census is expected to show `statementDistinct` equal to `instances` (no exact duplicates) and a
  large content-level saving of 15–25%.
- **Sharing cannot rescue the price.** Even at the content-level saving, the shared bill is
  expected between CNY 55 and CNY 75 (9x to 13x the CNY 6 ceiling), because the corpus character
  total is roughly 256M and the fitted prompt slope is near 0.22 tokens per character.
- **The mechanism cannot reach 94.0%.** R506 recovered 8 of 22 coverage misses, so the measured
  ceiling is 448/500 = 89.6%, and even recovering all 22 lands at 462/500 = 92.4%; both are below
  470/500 and the gap is expected to be at least 1.5 pp.
- **The notes pack is a fraction of the claimed pack.** Mean R506 pack characters on the 22 tasks
  are expected below 3,000 against roughly 31,000 characters in the claimed arm, a compression of
  about 10x or more, which is why the harm term on the 440 correct tasks stays flagged as
  unmeasured.
- **Outcome `retire`**, with `costGate` false and `coverageGate` false, whatever the sharing gate
  reads.

## Decision rule (fixed before the record is built)

- The fixture is **built** iff every extraction call joins exactly one censused statement of its
  own task, every target task exists in the census, and the record's session count agrees with the
  census of the target tasks.
- The record's aggregates are arithmetic over the fixture rows at the committed rate card; every
  verdict flag is a threshold comparison of the registered gates.
- A gate that is false for cost or reach makes the whole outcome `retire`, because a write-side
  index that cannot be bought at the ceiling and cannot reach the reference is closed on both
  counts, not on either alone.

## Refutation

- **Sharing refuted.** If `statementDistinct` is below `instances`, exact statement identity does
  share calls and the prediction of zero statement-level sharing is refuted.
- **Cost refuted.** If the shared bill is at most CNY 6, the claim that sharing cannot bring the
  index inside the ceiling is refuted.
- **Reach refuted.** If the measured coverage ceiling is at least 94.0%, the claim that the
  coverage branch cannot reach the reference is refuted.
- **Calibration refuted.** If the fit's R2 is below 0.95, the calibrated bill is refused rather
  than quoted and every price in the record is withdrawn.
- **Join refuted.** If any extraction call fails to match a censused statement, the census and the
  record describe different populations and the fixture is not built.
- **Replay.** If any recorded number is not recomputable from the stored fixture, or the replay
  refuses the record, every number in it is refuted.
