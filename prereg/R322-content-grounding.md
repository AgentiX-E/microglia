---
id: R322-content-grounding
step: R322
opened: 2026-12-15
arms: none
sample: 1534
split: dev
gates: V1,V2,V3,V4,V5,V6,V7,V8,V12,V32,V44,V48,V77
---

# R322 — does the memory's content name the schema the question needs? A content-grounding audit on BIRD dev

**Registered** 2026-12-15, before this command existed, as an **analysis registration**. Nothing is
dispatched and nothing is bought: the sole input is the committed R319 record
(`eval/results/poc-sota-bird-dev-R319-bird-dev-bill.json`, 1,534 paired cases plus its 5,055 item
rows). R320 showed the harm is semantic rewriting at coin-flip change precision; R321 showed no
usage-side observable separates a helpful rewrite from a harmful one. The operator's remaining
hypothesis is about **what is stored**: the rules themselves are about the wrong schema objects.
This round measures that directly and asks whether the content can be gated on.

## Features (8 deployable, fixed here)

Each rule has a `statement` and a `when`; the rule text is `statement + "\n" + when`. All text is
lower-cased and tokenised into `[a-z0-9_]+` tokens, and schema identifiers are tokenised by the same
rule so a quoted name with spaces becomes its token sequence. A name is **mentioned** when its
token sequence appears contiguously in the rule's token sequence.

The database table vocabulary is the set of tables `FROM`/`JOIN` position names across the gold SQL
of every case on that database — schema knowledge, not an outcome field. A table is **question-named**
when its token sequence appears in `question + "\n" + evidence`. Items are joined per fold by
`(fold, id)`, as in R321.

1. `named-db-table` — 1 when at least one served rule mentions a table in the database vocabulary.
2. `named-question-table` — 1 when at least one served rule mentions a table the question names.
3. `named-off-question-table` — 1 when at least one served rule mentions a database table the
   question does not name (the "wrong table" indicator).
4. `asked-table-share` — the share of served rules that mention a question-named table (`0` with no
   served rules).
5. `prescriptive` — 1 when any served rule carries a prescriptive marker
   (`must|always|never|avoid|should|ensure|make sure|do not|don't|only`).
6. `sql-term` — 1 when any served rule carries a SQL structural term
   (`join|group|order|limit|distinct|having|union|case|subquery|aggregate|count|sum|avg`).
7. `rule-chars` — mean `statement` length in characters over the served rules (`0` with none).
8. `when-present` — share of served rules whose `when` is non-empty (`0` with none).

## Oracle diagnostics (4, not gate-eligible)

These read the gold SQL and are therefore oracle quantities: they measure whether the content is
about the right schema objects but cannot be computed before an answer exists.

1. `gold-table-hit` — any served rule mentions a table in the case's gold query.
2. `gold-column-hit` — any served rule mentions a column in the case's gold query.
3. `gold-literal-hit` — any served rule mentions a string literal in the case's gold query.
4. `grounded-share` — share of served rules mentioning at least one gold table, column or literal.

## Outcomes and statistics

- **Oracle ceiling** and **separation**: identical arithmetic to R321 — all flipped rows
  (gained=1, lost=0), Mann–Whitney AUC with ties at half, distribution-free null SE
  `sqrt((n1+n0+1)/(12·n1·n0))`, two-sided normal p, Holm across the 8 deployable features (4 for
  the oracle family separately).
- **Realised policy**: five-fold cross-fitted thresholds for the 8 deployable features only,
  fitted on four folds to maximise kept `gained − lost` and scored on the held-out fold, exactly
  as in R321. **Actionability** requires a deployable feature to clear Holm < 0.05 and its
  cross-fitted policy's realised delta to reach the record's own MDE.
- **Descriptive strata**: paired cells (delta, 95% interval, MDE, sign-test p, verdict) for
  `gold-table-hit` yes/no, `named-db-table` yes/no and `prescriptive` yes/no, reported without a
  multiplicity claim — the cells describe where harm sits.

## Prediction

- **P1 — oracle content separation is weak.** `grounded-share` AUC lies in [0.56, 0.62] and
  `gold-table-hit` in [0.55, 0.60]; neither separates at Holm < 0.05 over the 4 oracle features.
- **P2 — no deployable content feature separates either.** All 8 deployable AUCs lie in [0.40,
  0.60], the largest |z| is under 2.0 (`rule-chars` predicted lowest, around 0.43, not clearing
  Holm), and no feature clears.
- **P3 — no learned content gate recovers the ceiling.** The best cross-fitted content policy's
  realised delta stays below +1.0pp and below the MDE 2.35pp, capturing under 20% of the +5.28pp
  ceiling; verdict `no-gate`.
- **P4 — where the content misses the schema, the loss concentrates.** The `gold-table-hit=no`
  stratum has a negative delta of at most −2pp (predicted around −4 to −6pp, wide interval and
  MDE near 6pp), while the yes stratum sits near zero or slightly positive; prescriptive yes/no
  differ by under 1pp in absolute delta.
- **P5 — the answer to "is the stored thing wrong?" is bounded.** At least 75% of rows carry a
  served rule that names a table from the gold query, so "the rule talks about an unrelated table"
  is not the bulk explanation of the −0.20pp aggregate.

## Refutation

- **P1 fails** (an oracle feature reaches Holm < 0.05): it is reported as a content diagnostic and
  its AUC/z/p are read beside the deployable proxies that would be needed to act on it.
- **P2 fails** (a deployable feature clears Holm): its AUC, z, p and cross-fitted policy are
  reported and it becomes the candidate for a paid confirmatory arm; this record dispatches
  nothing by itself.
- **P3 fails** (a policy clears the MDE): thresholds, kept rows and realised delta are reported as
  the finding and the ceiling arithmetic is rechecked before any further step.
- **P4 or P5 misses**: the measured stratum and share are recorded as the deviation and no
  narrative is fitted around them; the record reports the numbers that were registered.

## Readback

- **Readback** (`eval/results/poc-content-audit-r322.json`, no dispatch — command run locally):
  n=1,534; none 0.5528, memory 0.5508, delta −0.20pp; oracle ceiling +5.28pp; MDE 2.35pp;
  null SE 0.04509. Deployable features: named-db-table 0.5463 (z +1.03, p 0.3045, Holm 1.0000),
  named-question-table 0.5150, named-off-question-table 0.4888, asked-table-share 0.5184,
  prescriptive 0.5165, sql-term 0.5196, rule-chars 0.4268 (z −1.62, p 0.1045, Holm 0.8363),
  when-present 0.5000; none clears. Oracle: gold-table-hit 0.5752 (z +1.67, p 0.0955,
  Holm 0.2864), gold-column-hit 0.5123, gold-literal-hit 0.5007, grounded-share 0.5873
  (z +1.94, p 0.0528, Holm 0.2114). Cross-fitted policies: named-db-table +0.33pp (kept 1,382,
  gained 75, lost 70, 6.17% of ceiling), rule-chars +0.26pp, sql-term +0.13pp,
  asked-table-share −0.07pp, prescriptive −0.20pp, when-present −0.20pp, named-question-table
  −0.52pp, named-off-question-table −0.52pp. Strata: gold-table-hit=yes n=1,280 delta +0.78pp
  [−0.98, +2.54] MDE 2.52 p=0.4335 UNRESOLVED; gold-table-hit=no n=254 delta −5.12pp
  [−9.55, −0.69] MDE 6.34 p=0.0351 (raw, one of six cells, not multiplicity-corrected);
  named-db-table=no n=152 delta −5.26pp [−11.03, +0.50] UNRESOLVED; prescriptive yes +0.46pp /
  no −0.46pp. Verdict `no-gate`, actionable 0. **P1 held** (grounded-share 0.5873 and
  gold-table-hit 0.5752 inside their bands, neither clears Holm); **P2 held** (all eight
  deployable AUCs in [0.4268, 0.5463], largest |z| 1.62, rule-chars lowest at 0.4268, none
  clears); **P3 held** (best policy +0.33pp < +1.0pp, far below MDE 2.35pp, 6.17% of ceiling,
  `no-gate`); **P4 held** (gold-table-hit=no −5.12pp against a predicted −4 to −6pp, yes +0.78pp,
  prescriptive difference 0.91pp < 1pp); **P5 held** (1,280/1,534 = 83.44% of rows carry a rule
  naming a gold table, above the 75% floor).
