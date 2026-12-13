# R293 evidence

Every number the product whitepaper and the implementation plan quote about this round is produced
here. Nothing in this directory calls a model, opens a socket, or reads a key: each experiment is a
replay over inputs that are already committed, so the readings are reproducible on a laptop and in CI.

| Directory | Claim it supports | Run |
|---|---|---|
| `harm/` | Memory costs more than it gives on dev (−1.369pp), the oracle ceiling is +3.064pp, and the harm is invisible to injection-level features (AUC ≈ 0.5) — so a budget gate cannot work | `python3 experiments/r293/harm/harm_gate.py` (CI: `assert-reading.py`) |
| `packaging/` | Importing one layer costs 65.8%–92.2% less than the barrel, and no layer's closure reaches a native module, a server framework or a UI runtime | `node experiments/r293/packaging/lab.mjs` |
| `conformance/` | The 77 Cortex symbols the documents name all exist, and microglia imports none of them at runtime | `node experiments/r293/conformance/conformance.mjs --cortex <checkout>/packages` |
| `validation/` | Contract validation costs 4.4M ops/s under `ajv`, 9.3× `zod` and 7.9× `valibot`, with identical verdicts across all three | `cd experiments/r293/validation && npm install && node bench.mjs` |
| `consistency/` | Every quantitative claim in the two canonical documents equals its artifact | `node experiments/r293/consistency/check.mjs --docs ../microglia-docs` |

`plot.py` draws the two figures the documents embed; it reads `harm/harm-gate.json` and writes into
`$MICROGLIA_DOCS/figures`.

## Why these are in the repository

A document that quotes a number nothing recomputes is a claim, and three rounds of this project have
shipped a defect of exactly that shape: a table describing a tree that had moved, a candidate naming a
mechanism that was never registered, a section number reused after an edit. The numbers are only
evidence if the code that produced them travels with the prose.

`ci.yml` therefore re-runs both deterministic readings on every push. The harm report is not byte-diffed:
`harm/assert-reading.py` recomputes it and compares field by field to the fourth decimal, because a diff
that fails when the runner's `numpy` build reorders a float is a false alarm that teaches a reader to
ignore the gate. The packaging report is asserted on its five invariants and its closure walk rather
than on its bytes, since it records the interpreter's version.

## Two inputs that are not in this repository

`conformance/` needs a Cortex checkout (Cortex is not published: the registry answers 404), passed as
`--cortex <checkout>/packages` or `CORTEX_PACKAGES`. `consistency/` needs the sibling `microglia-docs`
checkout, passed as `--docs <path>` or `MICROGLIA_DOCS`. Both refuse to run without their input rather
than reporting a vacuous pass.
