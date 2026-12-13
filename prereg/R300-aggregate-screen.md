---
id: R300-aggregate-screen
step: R300
opened: 2026-12-14
arms: full-one,full-declarative
sample: 800
gates: V1,V2,V3,V4,V5,V6,V7,V8,V12,V32,V44,V48,V49,V77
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

## Readback — 2026-12-14, run 289, `null`

800 paired dev questions, 3 folds, 4,248 calls, 0 call failures, USD 0.3519. Every blocking gate
passed: 800/800 questions evaluated once by a memory that never learned from them, 100.00% parse,
99.62% execute, 100% of gold executable, 1.69 rules per question injected.

| arm | accuracy | Δ vs `none` | Δ vs `full` [95%] | p | lost / gained |
|---|---|---|---|---|---|
| `none` | 60.88% | — | — | — | — |
| `full` | 61.38% | +0.50pp | — | 0.724 | 34 / 38 |
| `full-declarative` | 61.13% | +0.25pp | **−0.25pp [−1.50, +1.00]** | 0.845 | 14 / 12 |
| `full-one` | 59.63% | −1.25pp | **−1.75pp [−3.38, −0.13]** | 0.044 | 28 / 14 |

**P1 is refuted, and not narrowly.** The registered prediction was ≥ +3pp with an interval excluding
zero; the reading is −0.25pp with an upper bound of +1.00pp. The lane's own minimum detectable effect
is 2.97pp, so this is a null with power rather than an underpowered shrug: the interval excludes the
whole range P1 was about.

**P4 held, which is what makes the null a statement about content.** 70 of 800 declarative packs end
empty (8.75%, inside the registered 8–12% band), the median drops 2 → 1, mean characters 1,045 → 872,
and 237 questions lose at least one claim. The filter did what it was said to do; the answers did not
move.

**The partition was selection.** On the 209 questions whose `full` pack actually carried an aggregate,
removing that claim moves accuracy by **0.00pp** — one question gained, one lost. The observational
−2.77pp came from the questions on which an aggregate *survives retrieval*, not from the claim.

**The dose arm ran the other way, and that is its own finding.** `full-one` is the only arm whose
interval excludes zero, and it is negative: truncating to one claim costs 1.75pp (28 lost against 14
gained). R294's dosage worry was that a shorter pack would look good for the wrong reason; here the
shorter pack is the one that loses. Registered as "≥ Δ(declarative) → dose"; it is neither, so the
dose branch does not fire, and the reading instead bounds a product path that shortens to one.

**Disposition.** `rejectAggregates` stays `false`, permanently and not as a pending state: the switch
is a size lever (18% fewer characters, 8.75% of packs empty) and not an accuracy one. The write-side
argument for it is spent — what R294 found is a fact about which questions retrieval serves an
aggregate to. No round re-proposes this default without a new predicate, and R300 is the file that
says so.

**Cost.** USD 0.3519 against a ¥8–10 estimate; 4,248 calls, 72.97% prompt-cache hit, one retry.

### The header's gate list, and why it changed after the run

The registration named **three** gates (V1 pack-not-empty, V2 fold-partition, V3 parse-rate) because those
are the three the prediction could fail on. The lane emits **fourteen**, and `pnpm eval:protocol` refuses an
artefact whose header does not name every gate the run emitted — so the header now names all fourteen.

That is a bookkeeping fix and it is recorded rather than quietly applied: declaring only the gates a
hypothesis depends on is not the same as declaring the gates the run will emit, and the file was wrong
about the second thing. The three registered gates are still the ones the verdict rests on; V4, V5, V6,
V7, V8, V12, V32, V44, V48, V49 and V77 were all emitted, all passed, and none of them could have changed
the decision (`null` follows from V1–V3 alone: the filter ran, the folds were clean, and every reply
parsed).
