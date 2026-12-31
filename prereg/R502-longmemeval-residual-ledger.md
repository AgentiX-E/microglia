---
id: R502-longmemeval-residual-ledger
step: R502
opened: 2026-12-31
arms: cortex-notes-window-stem-time-budget48k
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R502 — what are the residual errors of the claimed 48k arm and what did the budget pair buy and cost? A zero-call LongMemEval-S residual ledger

**Registered** 2026-12-31 against the released LongMemEval-S fixture (sha256 `fbad039f…`), the R493
hash-only locus fixture and the two committed R500 records: the fresh `budget32k` baseline
(`poc-memory-lane-full-lme-window-budget32k-r500`, 426/500 = 85.2%) and the claimed `budget48k`
treatment (`poc-memory-lane-full-lme-window-budget48k-r500`, 440/500 = 88.0%). Zero calls, CNY 0.

## The claim under test

R500 claimed the 48k rung at 440/500 against a fresh 32k baseline at 426/500 (19 gains, 5 losses,
net +14, exact McNemar p = 0.006611). R501 shadowed ten configurations at the claimed arm and
retired the 64k rung (projected +0.58 pp) and both read-side treatments (0 pp of token class), so
the only levers left are the mechanisms that change **what is written** or **how the pack is read**.
Neither R500 nor R501 says what the 60 remaining misses are made of by mechanism, what the 5 pair
losses cost, or which mechanism a next paid pair should buy.

This round answers three questions from committed bytes only:

1. What are the 60 misses of the claimed 48k arm made of by mechanism — **comprehension** (every
   gold token present in the rendered pack, answer still wrong), **coverage** (at least one gold
   token missing: `truncated`, `unretGold`, `unretOther`, `computed`, `numeric`) and the
   **excluded population** (tokenless bare-number answers, abstention items, rubric preferences)?
2. What did the 48k rung buy and cost in the R500 pair — how the 19 gains and 5 losses split by
   mechanism, and how many losses are abstention items where the larger pack turned a correct
   refusal into a wrong answer?
3. Which mechanism candidates have a target ceiling above the +1.5 pp gate and a segment large
   enough for a 500-task paired test?

## What is measured (zero calls, CNY 0)

**Rows.** For each of the 500 tasks and each of the two R500 arms, the task class is re-derived
from the committed rendered pack with the R493 token classifier (`deriveLocusRows`), so the class
is the measured pack's own class and not a replay. A row carries the task type, the reason it is in
the population, each arm's class, correctness, rendered pack characters, judge verdict and the
deterministic flag. No answer text, no token text and no session text is stored.

**Reasons** (fixed order): `abstention` when the locus fixture marks the item as abstention;
`preference` for `single-session-preference`; `tokenless` when the gold answer carries no content
token (these are mostly bare counting answers such as a single integer); `answerable` otherwise.

**Pair ledger.** Gains are baseline-wrong and treatment-right; losses the reverse. Rates are over
baseline-correct (harm rate) and baseline-wrong (gain rate). Each loss records the class transition,
the task type, the reason and the pack growth in characters.

**Mechanism ledger of the claimed arm.** Every miss is assigned to exactly one mechanism:
comprehension (`full` class), coverage (any missing-token class), excluded (`unscored`). The
excluded population is split by reason; the comprehension misses are split by type; the judge
verdict and deterministic flag split every miss into deterministic-wrong, judge-only-wrong and
answer-parse failure.

**Candidates, fixed before derivation.** Each candidate is a mechanism with a target set of misses
it could at best repair; its **ceiling** is targeted misses over 500 tasks in pp (a ceiling, not a
projection):

1. `read-rehearsal` — read-side answer policy that rehearses dated evidence before counting or
   ordering (answer-side, no extra model call). Targets comprehension misses and tokenless misses.
2. `write-fact-index` — write-side atomic fact and time index (one extraction call per write unit).
   Targets every coverage-class miss.
3. `abstention-policy` — read-side refusal calibration for unanswerable and preference items (no
   extra model call). Targets abstention and preference misses.

## Prediction

- The mechanism split of the 60 misses is near comprehension 19, coverage 22, excluded 19, with
  coverage the largest of the three.
- The excluded 19 splits into 10 tokenless, 6 abstention and 3 preference misses.
- The pair's 5 losses include 2 abstention items, so the abstention harm share is 0.40, at or above
  the 0.20 gate, and `memoryOverturnsRefusal` is true.
- All three candidates clear both gates; `read-rehearsal` has the largest ceiling (29 targeted
  misses, 5.8 pp) and is the recommended next mechanism.
- No paid arm is dispatched this round: `dispatchRecommended = false`.

## Decision rule (fixed before the record is built)

- A candidate **qualifies** for a next-round preregistration iff its target ceiling is at least
  **+1.5 pp** and it targets at least **8** of the 500 tasks (about the smallest discordant-pair
  count a two-sided McNemar test resolves at p = 0.05).
- The **recommended** candidate is the qualifying candidate with the highest ceiling, then the
  lower extra-call cost, then table order. `read-rehearsal` and `abstention-policy` add no model
  call; `write-fact-index` adds one extraction call per write unit.
- `memoryOverturnsRefusal` is true iff the abstention losses over all losses reach **0.20**. When it
  is true, the next preregistration must carry an abstention-loss guard: its treatment keeps the
  claimed arm's abstention accuracy as a recorded stratum and reports abstention tasks separately.
- If no candidate qualifies, **no paid pair** is registered from these mechanisms and the record
  names the best ceiling and the residual it leaves.
- The ledger never authorises a purchase: `dispatchRecommended` is always false.

## Refutation

- **The ledger is not a new accuracy measurement**: if any figure here is quoted as a fresh
  measured accuracy or a leaderboard cell, the round is refuted; every number is re-derived from the
  two committed records and the R493 classifier.
- **Pair arithmetic**: if the re-derived pair is not 19 gains and 5 losses at the committed
  426/500 and 440/500, the records do not recompute to R500 and every transition in this ledger is
  suspect; the round is refuted.
- **Harm reading**: if fewer than 2 of the 5 losses are abstention items, `memoryOverturnsRefusal`
  must be false and the prediction that the larger pack overturns refusals is falsified.
- **Mechanism split**: if the coverage mechanism is not the largest of the three, the prediction that
  coverage dominates the residual is falsified and the candidate ranking stands as computed.
