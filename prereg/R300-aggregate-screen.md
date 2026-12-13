---
id: R300-aggregate-screen
step: R300
opened: 2026-12-14
arms: full-one,full-declarative
sample: 800
gates: V1,V2,V3
split: dev
---

# R300 — does removing the aggregate claims change the answer, or only the pack's length?

**Registered** 2026-12-14, after R300's write-side screen landed with the default off. The partition it
rests on is observational: 906 dev questions whose pack holds an aggregate read −2.98pp, 628 whose pack
does not read +0.96pp, and the aggregate half is the *easier* half (59.3% against 55.3% answered without
memory). Two halves, two different sets of questions. This dispatch is the causal version: same questions,
same store, one thing changed — the pack the model is shown.

The confound is named in the registration rather than discovered in the readback. Filtering a pack changes
which claims it carries **and how many**: on dev it moves the sizes from `{1: 97, 2: 1,437}` to
`{0: 137, 1: 831, 2: 566}`, and a one-claim pack is its own treatment (measured at +2.62pp against a pack
of two). So `full-one` runs beside `full-declarative` in the same dispatch, and the reading is the
difference between two differences.

## Prediction

- **P1 — content.** `full-declarative` beats `full` by **at least +3pp** on 800 paired dev questions, with
  a McNemar interval that excludes zero. The expected value is **+2.5pp**: the aggregate half is 59% of
  the corpus, so removing a −3pp effect from 59% of it moves the whole fold by about +1.8pp, and the
  partition says the surviving claims were not the harmful ones.
- **P2 — dose.** `full-one` beats `full` by **less than +3pp**, so it cannot account for P1 on its own.
  The two arms are not additive and are not expected to be: `full-declarative` is, on most questions,
  `full-one` with the *declarative* claim kept instead of the most similar one.
- **P3 — instrument.** Parse rate ≥ 99%, execution rate ≥ 98%, gold execution 100%. A run that misses
  these is not a reading of the arm.
- **P4 — what the filter did.** Between 8% and 12% of questions end with an empty pack (dev reads 8.9% at
  full size), and the median pack is one claim. If the empty share is far above that, the predicate is
  catching more than the partition it came from and the comparison is about a different filter.

## Refutation

- **Δ(`full-declarative` − `full`) < +1pp** → the content hypothesis does not survive the causal reading.
  `rejectAggregates` stays an off-by-default switch, the write-side screen is documented as an
  observational finding only, and no round re-proposes it as a default without a new predicate.
- **Δ(`full-one` − `full`) ≥ Δ(`full-declarative` − `full`)** → the effect is **dose**, not content. The
  finding becomes "shorter packs are better on this corpus", which is R294's dosage line and not a claim
  about aggregates. The aggregate partition is then reported as confounded by pack length, and the next
  registration has to control length by construction.
- **Between +1pp and +3pp** → `undecided`. Neither promoted nor closed: the arm is re-registered at the
  same size with the interval it actually produced, and no default moves.

The refutation is written before the run because after it every outcome has a story. In particular
"the model was having a bad day" is not available: the two arms are paired on the same questions in the
same dispatch, and the dose arm is in the same batch.
