---
id: R499-judge-tail-repair
step: R499
opened: 2026-12-31
arms: cortex-notes-window-stem-time,cortex-notes-window-stem-time-hybrid-pre32,cortex-notes-window-stem-time-polarity,cortex-notes-window-stem-time-polarity-tail,cortex-notes-window-stem-time-hybrid-pre32-polarity,cortex-notes-window-stem-time-polarity-validity,cortex-notes-window-stem-time-budget32k
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R499 — repairing the judge tail: thinking off at 512 versus cap headroom at 2048, with controls

**Registered** 2026-12-31, before the first paid call of this round. Inputs are the ten committed
500-task LongMemEval-S records R498 audited: they hold **49 judge-tail arm-tasks** (empty judge
reply at `completionTokens = 512`, `judgeVerdict = 'unparsed'`) across ten arms, including 7 of the
claimed `cortex-notes-window-stem-time-budget32k` arm and 3 of the R496 pair's 14 losses.

## The claim under test

R498 showed the `unparsed` verdicts at the 512-token judge cap are an artefact of the completion
allowance rather than a property of the answers: the judge ran with the endpoint's default thinking
mode, the thinking block consumed the entire allowance, the reply arrived empty and
`parseJudgeVerdict('')` stored `unparsed`, which the harness scored as `correct: false`. If that
diagnosis is right, the same judge prompt re-run under either (A) the provider's explicit
thinking-off switch at the same 512 cap or (B) a 2048 cap that leaves room for thinking must turn
most of the 49 tail items into a parseable yes/no verdict, and must leave previously judged
non-tail items unchanged (controls). The colour of that claim is bias: a method that resolves tails
by changing how the judge decides ordinary items is not a repair, it is a new judge.

## What is measured (paid, ceiling CNY 0.20 / 160 calls, off-peak)

Sources are the ten committed arm records. The tail set is every arm-task matching R498's predicate
(`judgeVerdict === 'unparsed' && parsed && judge.reply === '' && judge.usage.completionTokens === 512`),
49 items. Controls are, per arm, the non-tail item with the smallest task id whose stored verdict is
`yes`, and the non-tail item with the smallest task id whose stored verdict is `no` — 20 controls
(10 arms x 2). Every prompt is rebuilt from the full LongMemEval-S fixture
(`eval:lane-full-fixtures`, sha256 `fbad039f...`) and the stored candidate answer, and its sha256
must equal the `judge.promptSha256` store in the arm record before any call is made; a mismatch
aborts the run before the first call.

Two methods, same judge model (`deepseek-flash`) and same rebuilt prompt:

- **A `thinking-off-512`**: `chat(prompt, 512, 0, 'off')` — the same cap with the provider's explicit
  disable switch.
- **B `thinking-on-2048`**: `chat(prompt, 2048)` — endpoint-default thinking with 2048 completion
  tokens of headroom.

Every call is bounded before it is made: the HTTP-attempt count is checked against the call ceiling
and the worst-case CNY of the call (prompt characters at the peak miss rate + the full completion
allowance at the peak output rate) is checked against the CNY ceiling. Off-peak dispatch after
10:00 UTC bills at the lower band.

Reported per method: tail items resolved (yes/no) / 49, tail yes/no/unparsed, control agreement
with the stored verdict / 20, and any control flips (arm, task id, stored verdict, repaired
verdict). Reported per repaired arm: stored correct + tail yes under the preferred method. Reported
for the R496 pair: the repaired delta in pp over 500 tasks.

## Prediction

- **`tailResolutionA`**: method A resolves at least 80% of the 49 tail items (>= 40/49). Predicted
  **true**; the expected rate is near 100% because the empty reply was the thinking block exhausting
  a 512-token allowance.
- **`tailResolutionB`**: method B resolves at least 80% of the 49 tail items. Predicted **true**.
- **`controlAgreementA`**: method A agrees with the stored verdict on at least 90% of the 20
  controls (>= 18/20). Predicted **true**; thinking-off at a fixed 512 cap is expected to be a
  faithful judge for this prompt.
- **`controlAgreementB`**: method B agrees on at least 90% of the 20 controls. Predicted **true**.
- **Preferred method**: A by cost, since its worst-case call is 512 completion tokens against B's
  2048 and it is predicted to clear both gates. B is preferred only when A fails either gate and B
  clears both.
- **Claimed arm**: the 7 tail items of `cortex-notes-window-stem-time-budget32k` resolve to a
  mixture with more yes than no; predicted repaired accuracy above 415/500.
- **Cost**: 138 calls total (98 tail + 40 control), expected well below CNY 0.20.

## Decision rule (fixed before the record is built)

The thresholds live in the record's `config` (`tailResolutionGate` 0.80, `controlAgreementGate`
0.90, `callsCeiling` 160, `cnyCeiling` 0.20). Each gate is computed from raw counts. `prefer` is the
first method in the order (A, B) whose tail resolution is at least the resolution gate and whose
control agreement is at least the agreement gate; `none` when neither qualifies.
`repairRecommended` is `prefer !== 'none'`. `dispatchRecommended` is the constant `false`; this
round repairs the judge on stored judges only and buys no new memory arm. If a method is preferred,
the repaired board for all ten arms is reported from the same paid replies, never from a second
call.

## Refutation

- **If both `tailResolutionA` and `tailResolutionB` fail**, the tail is not a token-allowance
  artefact; the empty replies were produced by something else (endpoint, prompt, or content
  policy) and the repair needs a prompt-level or model-level change, re-registered in R500.
- **If `controlAgreementA` fails**, thinking-off changes the judge's decisions on ordinary items
  more than 10% of the time and is not a faithful repair; method A is retired even if it resolves
  every tail.
- **If `controlAgreementB` fails**, cap headroom with default thinking also moves ordinary verdicts;
  both methods are retired and the tail stays recorded as unparsed at a lower bound.
- **If both controls pass but tail resolution stays below 80%**, the unparsed verdicts are
  heterogeneous rather than one mechanical tail; the tail is split by reply content in R500.
- **If a `promptSha256` mismatch occurs**, the run is refused before any call; nothing is spent and
  this registration stays open.

## Amendment (2026-12-31)

The 49-item tail set, the 20-control sampling rule and the two methods were read off the R498
record before any call. Thresholds were fixed at that reading and are not moved after the fact.
