---
id: R508-longmemeval-selfcheck-pilot
step: R508
opened: 2027-01-01
arms: cortex-notes-window-stem-time-budget48k-selfcheck-pilot
sample: 60
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R508 — can a paid read-side support self-check recover the 9 abstention and preference misses of the claimed 48k arm?

**Registered** 2027-01-01, before the pilot is dispatched, on the released LongMemEval-S fixture
(sha256 `fbad039f…`), the committed R502 residual ledger
(`eval/fixtures/longmemeval-residual-ledger.json`, sha256 `c693c0a6…`), the R507 abstention-signal
ledger (`poc-longmemeval-abstention-signals-r507`) and the claimed 48k record
(`poc-memory-lane-full-lme-window-budget48k-r500`, 440/500 = 88.0%, CNY 2.9952).

## The claim under test

R502 scored the read-side refusal candidate `abstention-policy` at a 1.8 pp ceiling over 9 misses:
6 `abstention` (`031748ae_abs`, `09ba9854_abs`, `a96c20ee_abs`, `c8090214_abs`, `gpt4_372c3eed_abs`,
`gpt4_93159ced_abs`) whose gold answer is that the information was not stated, and 3
`single-session-preference` (`06f04340`, `57f827a0`, `75832dbd`) whose gold is a preference answer.
R507 showed that five free pack-overlap signals all net at or below zero on these 9 targets
(`cleared` false), so the only unmeasured lever is a paid read-side self-check: one extra call per
task asking whether the rendered 48k pack states the fact the question needs.

This round buys that pilot on the 60 tasks the R502 ledger labels `abstention` (30) or `preference`
(30): 9 wrong targets and 51 correct controls. On a `no` the answer is replaced by a fixed refusal
(judged by the same judge as any answer); on a `yes` or an unparsed self-check the claimed arm's
answer prompt and style run unchanged. A recovered target is a wrong task judged right; a lost
control is a right task judged wrong; net = recovered − lost.

## What is measured

- **Population.** The 60 `abstention` and `preference` rows of the R502 ledger in ledger order
  (30 + 30; 9 wrong on the claimed arm, 51 right). Selection uses the dataset's question-type
  labels, which is the subset the candidate addresses; a deployed policy would need a classifier
  whose errors this pilot does not measure.
- **Read side.** The pack is the claimed 48k arm's rendered pack (window 1,600 characters, stemming,
  time statements, 48 hits, 48,000 characters, memory-only plain notes). The answer prompt and
  `plain` parsing are the claimed arm's unchanged.
- **Self-check.** One call per task with prompt `buildSelfCheckPrompt(question, pack)`, cap 8
  tokens, thinking off at the committed deepseek-flash off-peak row. `parseSelfCheckDecision` reads
  the first word: `yes`, `no`, else unparsed (falls back to the answer path).
- **Refusal.** A `no` substitutes the fixed text "The information is not mentioned in the memory,
  so I cannot answer this question." and the same judge scores it.
- **Projection.** On the 500-task split each net recovery is worth 0.2 pp, so a net of 8 projects
  +1.6 pp, the smallest count that clears the +1.5 pp gate.
- **Ceilings.** 240 HTTP attempts and CNY 3.00 (60 self-checks + up to 60 answers + 60 judges at
  the committed off-peak rate card), checked before every call with the peak-rate character bound.
  Off-peak dispatch only, `not_before` 04:00 UTC.

## Prediction

- **The self-check declines most of the 6 abstention targets.** The pack lacks the asked fact for
  those tasks, so a reader answering only whether the fact is stated should say `no`; several of
  them are recovered when the judge accepts the refusal.
- **The 3 preference targets mostly stay wrong.** Their packs hold related preferences and the
  self-check should say `yes`, leaving the claimed arm's wrong answer in place.
- **Some preference controls are lost.** A `no` on a control whose gold is a preference answer
  makes the refusal wrong; the preference controls are 27 of the 51, so a few losses are expected.
- **Net stays under the gate.** Fewer than 8 net recoveries, so the candidate retires; parse
  failures stay at zero or one.

## Decision rule (fixed before the record is built)

- The pilot is **complete** iff `stop = completed`, 60 of 60 tasks dispatched, and every parsed
  candidate has a judge; otherwise the outcome is `incomplete` and nothing is claimed.
- With a complete pilot, `parseFailures ≤ 1` is required; otherwise the outcome is `parse_guard`.
- With a complete pilot and the parse guard, the outcome is **`proceed`** iff net ≥ 8 (projected
  +1.6 pp ≥ +1.5 pp), else **`retire`**.
- `proceed` authorises the design of an in-budget full-split read-side self-check (with its
  question-type classifier and its errors priced) as R509; it claims no accuracy for the split.
- The record never claims the arm as a leaderboard cell: the pilot is a 60-task subset, not a split.

## Refutation

- **Not an accuracy claim.** If the pilot's net is quoted as a split accuracy or as a paired delta
  on 500 tasks without the projection qualifier, the round is refuted.
- **Free signals already failed.** If any free pack-overlap signal had cleared the R507 gate, this
  paid pilot would not have been the next candidate; it did not.
- **Read side unchanged.** If the record's answer prompt or pack parameters differ from the claimed
  48k arm (stemming, 48 hits, 48,000 characters, memory-only, plain style), the comparison is not
  the claimed arm's read side and the round is refuted.
- **Projection falsified by the record.** If any recorded field is not recomputable from the stored
  replies, or the replay refuses the record, every number in it is refuted.
