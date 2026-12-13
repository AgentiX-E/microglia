# r294 — the composition of the memory, read from the recorded outcomes

R293 answered "is the tax explained by the dose" with no. This directory answers the question
that follows: if the dose is not the cause, what is.

Everything here is a replay over `eval/results/poc-sota-bird-{train,dev}.json`, the paired
outcomes already committed. No model is called, no key is read, no network is touched.

| question | file | what it measures | headline |
|---|---|---|---|
| Q1 dose | `memory_composition.py` | the injection-count distribution | 99.9% of train questions receive exactly two items |
| Q2 identity | `memory_composition.py` | texts per family id | 93.6% of families carry 2–5 different texts |
| Q3 reach | `memory_composition.py` | family overlap across folds | 203 train families, 66 dev, **0 shared** |
| Q4 kind | `memory_composition.py` | net gain by text-declared stratum | aggregate −1.88pp train / −2.98pp dev; non-aggregate-with-premise +0.88 / +3.68 |
| Q5 stability | `memory_composition.py` | whether a family's sign transfers | not testable: the two folds share no family |

```bash
python3 experiments/r294/memory_composition.py            # write memory-composition.json
python3 experiments/r294/memory_composition.py --check    # recompute, compare, fail on drift
python3 experiments/r294/plot.py                          # figures/r294-memory-composition.png
```

`--check` is wired into `pnpm check` as `eval:composition` and into `ci.yml`, so a number that
moves without the document moving fails the build. The comparison was tested against a tampered
copy (a 0.01pp edit on one cell) and it failed, which is why a green run is evidence.

The strata are declared with regular expressions before the outcomes are joined. The generator
that produced the memory texts is not in this repository — that is recorded as a reproducibility
defect in `AUDIT.md`, not hidden, and the fixed regex set is what makes the classification
reproducible in its absence.
