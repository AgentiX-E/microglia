---
id: R321-gate-headroom
step: R321
opened: 2026-12-15
arms: none
sample: 1534
split: dev
gates: V1,V2,V3,V4,V5,V6,V7,V8,V12,V32,V44,V48,V77
---

# R321 — can a usage-side gate recover the negative effect? The ceiling of every observable gate on BIRD dev

**Registered** 2026-12-15, before this command existed, as an **analysis registration**. Nothing is
dispatched and nothing is bought: the sole input is the committed R319 record
(`eval/results/poc-sota-bird-dev-R319-bird-dev-bill.json`, 1,534 paired cases plus its 5,055 item
rows). Every number below is arithmetic over those rows. The features were fixed after an
exploratory pass over the same 165 flipped rows had been looked at (the operator asked whether the
negativity comes from what is stored or from how it is used, and R320 measured the mechanism), so
the gate is Holm-corrected across the whole feature family and the record states that ordering.

R320 left the negative effect in one sentence: memory rewrites 58.80% of answers and the share of
rewrites that end correct is 49.09% [41.57%, 56.65%], a coin flip, with the harm diffuse across
rules (top ten carry 19.47% of loss links) and semantic rather than executional (3 of 84 losses
break). That raises the operational question this round exists to settle: **is there any quantity
the lane already observes, before the call, that separates a rewrite that ends correct from one
that ends wrong?** If one exists, a usage-side gate can be built and a paid arm buys it. If none
exists, no threshold on those observables can recover more than noise and the next spend must buy
new information rather than a filter.

## Features (8, fixed here)

Each feature is computed for a question from data available before the memory-conditioned call.
Items are joined per fold: an id is unique only within its fold's store (the record carries 5,055
item rows for 2,141 distinct ids because the same id string names different rules in different
folds), so the join key is `(fold, id)` and the command refuses a source where a served id has no
row in its own fold.

1. `coverage` — the recorded retrieval coverage of the pack.
2. `pack-chars` — the recorded rendered pack length.
3. `rule-count` — the number of served rules.
4. `when-overlap` — max over served rules carrying a condition of `|question ∩ when| / |when|` over
   lower-cased alphanumeric tokens.
5. `statement-overlap` — the same ratio against each rule's `statement`.
6. `domain-match` — 1 when at least one served rule's `domain` equals the question's `dbId`, else 0.
7. `rule-credit` — leave-one-fold-out utility: max over served rules of
   `(helped − hurt) / (served + 1)` over the other four folds, where helped/hurt count rows in
   which that rule was served and the row was gained/lost. Rule identity across folds is the rule's
   exact `statement` text (ids collide across folds: 5,055 item rows carry 2,141 distinct ids, and
   the same id names different rules in different folds). Strictly out-of-fold for the row scored.
8. `difficulty` — BIRD's own difficulty label mapped simple=0, moderate=1, challenging=2.

## Outcomes and statistics

- **Oracle ceiling.** The best any per-row switch between the memory answer and the no-memory answer
  can do over `none` is the number of gained rows divided by n (on R319: 81/1534 = +5.28pp), because
  the no-memory answer is already right on every lost row. The record reports this ceiling beside
  every policy's realized delta so "what a gate could recover at most" and "what a learned gate
  recovers" are the same units.
- **Separation.** Over the 165 flipped rows (81 gained labelled 1, 84 lost labelled 0), each feature
  gets a Mann–Whitney AUC with ties counted as half, standardised by the distribution-free null
  standard error `sqrt((n1+n0+1)/(12·n1·n0))` = 0.0451, with a two-sided normal p-value and a Holm
  step-down adjustment across all 8 features.
- **Realised policy.** For each feature and each orientation (`≥ t` keeps, or `≤ t` keeps), a
  threshold is selected on the four training folds of the 5-fold cross-fit to maximise
  `(gained_kept − lost_kept)` over those folds, then applied to the held-out fold where
  `(gained_kept − lost_kept)/n` is its delta against `none` in percentage points. Thresholds, kept
  counts, gained/lost counts and the realised delta are recorded. Rows outside the gate fall back
  to the no-memory answer.
- **Actionability.** A gate family is `actionable` only if (a) at least one feature clears the Holm
  gate (adjusted p < 0.05, two-sided) **and** (b) that feature's cross-fitted policy's realised
  delta clears the record's own minimum detectable effect (2.35pp at n=1,534). Otherwise the record
  says `no-gate`.

## Prediction

- **P1 — the ceiling is real and small.** Oracle ceiling = gained/n = **+5.28pp** (81 of 1,534),
  with `none` at 55.28% and `full` at 55.08%.
- **P2 — no observable separates a helpful rewrite from a harmful one.** All eight AUCs lie inside
  [0.40, 0.60] and none clears the Holm gate; the largest |z| is under 2.0 (predicted between 1.0
  and 1.4, with `coverage` the highest). A feature whose Holm-adjusted p < 0.05 refutes P2 and is
  reported as the finding it is.
- **P3 — no learned threshold recovers the ceiling.** Every cross-fitted policy's realised delta is
  below 0.5pp in absolute value (predicted best among the eight between +0.3pp and +0.5pp) and far
  below its own MDE of 2.35pp; the best policy captures under 10% of the +5.28pp ceiling. A policy
  clearing +2.35pp refutes P3.
- **P4 — direction sanity, not a claim.** `coverage` is predicted to point the assumed way (higher
  coverage ranks gains above losses; AUC > 0.5) and `rule-credit` is predicted to sit at chance
  (AUC within 0.46–0.54): the out-of-fold credit signal is near-empty because almost every rule is
  served once.

## Refutation

- **P2 fails** (a feature clears the Holm gate): the failing feature is reported with its AUC, its
  standardised z and its adjusted p, and becomes the candidate for a paid confirmatory arm in the
  next registration; this record dispatches nothing by itself.
- **P3 fails** (a cross-fitted policy clears +2.35pp): the policy's thresholds, kept rows and
  realised delta are reported as the finding, and the arithmetic that sized the oracle ceiling is
  rechecked before any further step.
- **Both hold**: the record closes the "inject less / inject selectively on what the lane already
  observes" family on BIRD dev: no static or cross-fitted gate over these eight observables moves
  the split by a detectable amount, so the next spend must buy new information (different memory
  content or a verification step) rather than a threshold.

## Readback

- **Readback** (`eval/results/poc-gate-headroom-r321.json`, no dispatch — command run locally):
  n=1,534; none 0.5528, memory 0.5508, delta −0.20pp; oracle ceiling +5.28pp (81 gained, oracle
  accuracy 0.6056); MDE 2.35pp; null SE 0.04509. AUCs: coverage 0.5585 (z +1.30, p 0.1945),
  pack-chars 0.4572, rule-count 0.4694, when-overlap 0.4608, statement-overlap 0.5447,
  domain-match 0.5117, rule-credit 0.5527, difficulty 0.4613; all Holm-adjusted p = 1.0000, none
  clears. Cross-fitted policies: best when-overlap +0.46pp (kept 1,029, gained 58, lost 51, 8.64%
  of ceiling), rule-count +0.20pp, statement-overlap +0.13pp, coverage +0.07pp, pack-chars 0.00pp,
  difficulty 0.00pp, rule-credit −0.33pp, domain-match −0.65pp. Verdict `no-gate`, actionable 0.
  **P1 held** (ceiling +5.28pp), **P2 held** (all AUCs inside [0.40, 0.60], largest |z| 1.30 < 2,
  none clears Holm), **P3 held** (best policy +0.46pp < 0.5pp and far below MDE 2.35pp; captures
  8.64% of ceiling). **P4 split**: the coverage clause held (AUC 0.5585 > 0.5); the rule-credit
  clause missed its 0.46–0.54 band by 0.013 (measured 0.5527, adjusted p 1.0000), so it remains at
  chance under the registered gate and the clause is recorded as a miss rather than a finding.
