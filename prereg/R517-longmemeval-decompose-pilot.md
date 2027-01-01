---
id: R517-longmemeval-decompose-pilot
step: R517
opened: 2027-01-01
arms: cortex-notes-window-stem-time-budget48k-decompose
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R517 — the decompose-then-answer reader on the full 500-task split

**Registered** 2027-01-01, before the targets fixture is derived and before the paid run, on the
released LongMemEval-S fixture (sha256 `fbad039f…`), the claimed 48k record
(`eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json`, sha256 `e967aacd…`, 440/500 =
88.0%, CNY 2.9952) and its R512 replicate (439/500, prompt sha256 500/500 matched), the R515
comprehension anatomy ledger (19 misses, reader ceiling) and the R516 reader-pricing ledger
(`decompose-then-answer` CNY 4.3917, the only affordable unrefuted candidate).

## The claim under test

R515 showed that the 19 comprehension misses of the claimed 48k arm are a reader failure: the gold
bullet is bullet 1 for 15 of 19, all 51 answer content tokens are present, only 10 of 19 answers
occur verbatim, 5 of 19 replies refuse, 16 of 19 miss again in the R512 replicate. R516 priced three
reader-side candidates from the R500 token flow: a stronger reader costs CNY 12.1411 (4.05x) and a
second full read CNY 6.1784 (2.06x, already refuted by R503 and R508), while a bounded evidence plan
followed by an answer from the plan alone costs CNY 4.3917 (1.47x), inside the CNY 6 arm ceiling with
CNY 1.6083 of headroom.

This round buys that candidate on **all 500 tasks**, not the 19 misses, because a treatment that
replaces the answer call for every task can lose tasks the claimed arm answered right; only a
full-split paired record measures the net.

## Treatment

For each of the 500 tasks the pilot renders the claimed arm's pack (window intake, 48 hits, 48,000
characters, stemming, time statements) and issues three calls on `deepseek-flash` at off-peak:

1. **Plan.** The pack and the question, capped at 384 completion tokens, thinking off. The reply
   must be a short evidence list: dated facts quoted from the notes plus the arithmetic, ordering
   or comparison the question needs, and must not answer the question.
2. **Answer.** The question and the plan only — 504 prompt tokens, no pack re-read — capped at 512
   completion tokens. The answer is parsed with the plain parser (trimmed reply).
3. **Judge.** The official judge prompt on the parsed candidate, 512 tokens, thinking off.

A reply that trims to nothing is a parse failure: it is scored wrong and counts against the parse
guard.

## What is measured

- **Accuracy.** Correct tasks against the R500 baseline per task: `recovered` (wrong in R500, right
  here), `lost` (right in R500, wrong here), `net = recovered - lost`, and `deltaPp = (correct - 440)
  / 500 x 100`.
- **Ceilings.** `ceiling_calls` 1,600 (500 tasks x 3 calls = 1,500, plus headroom) and `ceiling_cny`
  6.0 (the R505/R514/R516 arm ceiling), both checked before every call; the billed CNY is computed
  from stored usage at the band each reply was answered in on the committed rate card, CNY 7.2.
- **Gates.** `ceilingRespected` (calls and CNY inside both ceilings), `planComplete` (500 tasks
  dispatched and stop `completed`), `judgeComplete` (every parsed answer has a judge call),
  `promptsHashed` (every call carries a 64-hex prompt sha256), `targetsMatched` (all 500 tasks), and
  `parseGuard` (at most 1 parse failure, as in the R500 record).
- **Outcome.** `proceed` iff complete, judge complete, parse guard holds and net of 8 recoveries
  (1.6 pp) or more; `retire` iff complete with net below 8; `parse_guard` iff more than 1 parse
  failure; `incomplete` iff a ceiling cut the run.
- **Replay.** The record must rebuild byte for byte from its own stored replies, the targets fixture
  and the released fixture; no prompt text is stored, only its sha256.

## Prediction

- **Cost lands near the pricing ledger.** Billed CNY between 4.0 and 5.2, inside the CNY 6 ceiling;
  judge calls 499 to 500 (1 parse failure tolerated is not expected; 500 predicted).
- **Net gain clears the gate but stays below the 19-miss ceiling.** Net between 8 and 19 recoveries
  (`deltaPp` +1.6 to +3.8), with 5 to 15 losses among the 440 baseline-correct tasks because the
  plan call can omit a fact the pack carried. Outcome `proceed`.
- **Plans are rarely empty.** `planEmpty` at most 5 of 500.
- **Parse failures at most 1.**

## Decision rule (fixed before the record is built)

- The targets fixture is built from the R500 record's items: 500 rows of `{id, baselineCorrect}`,
  440 correct and 60 wrong. No text.
- The run is dispatched only after this registration is on `master` and its CI is green, inside an
  off-peak band (`not_before` 10:00 UTC; 06:00–10:00 UTC is peak and pays double).
- The record is accepted iff its replay matches byte for byte; otherwise every number is refused
  even if the outcome field says `proceed`.

## Refutation

- **Affordability refuted.** A billed CNY above 6.0 or a run stopped by a ceiling refutes the
  pricing ledger's claim that this candidate fits the arm ceiling.
- **Mechanism refuted.** Net of 7 or fewer recoveries refutes the claim that the decompose reader
  repairs more than sampling noise on the comprehension misses; outcome must be `retire`.
- **Plan-value refuted.** If `planEmpty` exceeds 5 of 500, the plan call is not doing the work the
  treatment attributes to it.
- **Parse refuted.** If more than 1 answer fails to parse, the treatment's output cap (512 tokens)
  is truncating answers and the measurement is refused as `parse_guard`.
- **Replay.** If any recorded number is not recomputable from the stored replies, every number in it
  is refuted.
