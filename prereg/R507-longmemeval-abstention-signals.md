---
id: R507-longmemeval-abstention-signals
step: R507
opened: 2027-01-01
arms: cortex-notes-window-stem-time-budget48k
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R507 — can a free pack-overlap signal find the 9 abstention and preference misses of the claimed 48k arm?

**Registered** 2027-01-01, zero calls, before the ledger is built, on the released LongMemEval-S
fixture (sha256 `fbad039f…`), the committed R502 residual ledger
(`eval/fixtures/longmemeval-residual-ledger.json`, sha256 `c693c0a6…`) and the claimed 48k record
(`poc-memory-lane-full-lme-window-budget48k-r500`, 440/500 = 88.0%, CNY 2.9952).

## The claim under test

R502 scored three mechanism candidates by target ceiling over the 500 tasks. `read-rehearsal`
(R503) was retired at p = 0.003327, `write-fact-index` is priced in R505 and its 22-task pilot is
dispatched as R506, and the third candidate — `abstention-policy`, read-side refusal calibration with
no extra call — targets 9 misses for a **1.8 pp** ceiling. Those 9 are the abstention and preference
items the claimed 48k arm answered wrong even though their gold answer is that the information was
not stated: 6 `abstention` (`031748ae_abs`, `09ba9854_abs`, `a96c20ee_abs`, `c8090214_abs`,
`gpt4_372c3eed_abs`, `gpt4_93159ced_abs`) and 3 `preference` (`06f04340`, `57f827a0`, `75832dbd`).
A refusal policy that fires only when the rendered pack has little lexical overlap with the question
costs nothing: the pack is already rendered and the question is already in hand. This round asks
whether any such free overlap feature separates those 9 misses from the 440 tasks the arm answers
correctly, before any model money is spent on a self-check.

## What is measured

- **Population.** All 500 released tasks of the claimed 48k arm; labels are the committed R502
  ledger (`answerable`, `tokenless`, `abstention`, `preference`) and the claimed 48k record's
  `correct` flag. The 9 targets are the rows that are wrong with reason in
  `{abstention, preference}`; the 30 `abstention` plus 30 `preference` rows split 9 wrong and 51 right.
- **Features.** Five free signals read only the question and the rendered 48k pack text: `coverage`
  (share of question content tokens present anywhere in the pack, bp), `maxLine` (best single-line
  coverage, bp), `keyCoverage` (coverage of capitalised or digit-bearing tokens, bp; 10,000 when the
  question has none), `support` (token count of the best single line), and `packChars` (length of
  the rendered pack). The tokenizer is NFKD-decomposed, lowercased, non-alphanumeric split, length
  two or more, stopword-filtered and suffix-stripped (`ing`, `ers`, `ies`, `ed`, `es`, `s`).
- **Rule.** A signal fires when its value is at or below a cutoff; firing replaces the arm's answer
  with a refusal. On the 500 rows a fired target (a wrong abstention or preference row) counts as a
  gain and a fired baseline-correct row counts as a loss; net = gains minus losses. The cutoff is
  scanned over the values the 500 rows induce, the best net per signal wins, ties keep the
  smallest cutoff and the first signal in fixed order.
- **Gate.** A signal clears iff its best net is at least 8 recoveries (8 x 0.2 pp = +1.6 pp, the
  smallest count that meets the +1.5 pp gate). `dispatchRecommended` is always false: this ledger
  never authorises a purchase. An in-sample cutoff is optimistic by construction, so a cleared
  signal would need a fresh paired registration before any task is spent on it.
- **Ceiling.** Zero HTTP calls, CNY 0. Offline replay only; the record is never a leaderboard cell.

## Prediction

- **No free signal clears the 8-recovery gate.** The 9 targets share vocabulary with their packs
  as well as the 440 correct tasks do: the pack is 48,000 characters of the same conversation
  history, and the question's content words appear in it whether or not the answer was stated. Every
  feature's best net should sit at or below zero.
- **Firing costs more than it gains.** Any cutoff low enough to fire on a target also fires on
  correct tasks with the same overlap, so gains should be 0 or 1 and losses at least as large.
- **`keyCoverage` is the worst-behaved signal** because capitalised and numeric tokens are the most
  common in correct questions as well, so it should fire on several correct tasks first.
- **The ledger retires the cheap abstention-policy candidate** and leaves a paid read-side
  self-check (question whether the pack supports an answer, one extra call per task) as the only
  unmeasured lever on these 9 misses.

## Decision rule (fixed before the record is built)

- The record is **built** iff the 500-row fixture is derived from the committed record and ledger
  and replays byte for byte; otherwise nothing is recorded.
- With the ledger built, `cleared` is true iff the best signal's net is at least 8; otherwise the
  candidate is **retired at zero calls** on this lane.
- `dispatchRecommended` stays false in either case: a cleared signal would only authorise a fresh
  pre-registration of a paired paid test on the 500 released tasks.
- No accuracy is claimed for any policy; the record is a feature scan on one arm and one split.

## Refutation

- **Not an accuracy claim.** If the ledger's projected delta is quoted as a measured accuracy gain or
  as a board cell without the in-sample caveat, the round is refuted.
- **No free lunch.** If any signal clears the gate, then the claim that a free pack-overlap signal
  cannot find these 9 misses is refuted and the candidate moves to a fresh paired registration.
- **Token leakage gate.** If a feature reads anything beyond the question text and the rendered pack
  (transcript ids, gold answers, ledger labels or model replies), the feature is not free and the
  ledger is refuted.
- **Replay.** If any recorded number is not recomputable from the stored fixture, or the replay
  refuses the record, every number in it is refuted.
