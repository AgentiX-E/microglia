---
id: R313-cortex-journal-lane
step: R313
opened: 2026-12-14
arms: memory
sample: 120
gates: V1,V2,V3,V5,V6,V7,V8,V32,V44
recallFloor: 0
facadePair: off
trainDomain: retail
testDomain: retail
recallDomain: retail
distillUnit: correction
distillScope: edited
packBudget: 1200
taskSplit: official
trainTasks: 74
testTasks: 40
trials: 1
temperature: 0
storeFile: eval/stores/r309-retail.json
release: v1.0.1
---

# R313 — cortex as the memory layer: the same snapshot served through `CortexJournal`

**Registered** 2026-12-14. R306 built `CortexJournal` and proved, over cortex's own SQLite storage, that two
journals answer one scripted sequence with equal listings, equal packs and equal erasure reports. Every
paid three-arm grid since R307 (R307, R309, R310, R311, R312) ran on microglia's in-process `MemoryJournal`.
R313 connects the two: the τ² driver serves the store through `CortexJournal` over cortex's own
`SqliteStorage` (imported from a shallow clone of `AgentiX-E/cortex` HEAD built in the dispatch), so the
three-arm grid is measured with **cortex as the memory layer** rather than asserted to be equivalent to it.

The snapshot format does not change. `restoreInto` writes items through the `MemoryPort`; `CortexJournal`
writes each item to its own table and to cortex's `memories` table, the driver then re-opens a journal over
the same storage so cortex's `value >= 0.5` admission gate filters the restored rows, and the evaluation is
served from what the gate admitted. The arm artefact carries `tau2.memoryLayer = {kind, storage, admit}` on
every memory-side arm so the layer is a recorded property of the reading, not a dispatch detail.

## Prediction

- **The layer is recorded.** Both memory arms carry `memoryLayer = {kind: cortex, storage: SqliteStorage,
  admit: 0.5}`; the reference arm carries none (it opens no store).
- **One snapshot, same digest.** Every memory arm restores `eval/stores/r309-retail.json`
  (`8d3ae4e35b3e76459bf212c9370ebf6281bb6e227f587e10d5656afb26288e25`, 12 items) with `learning.rows = 0`,
  `learning.distilled = 0` and funnel `restored: 12 -> stored: 12 -> servable: 12`. The 12 committed items
  have confidence 0.617, above cortex's 0.5 threshold, so the gate admits all twelve on re-open.
- **Cortex's storage is the store.** Each memory arm's `SqliteStorage` receives 12 `microglia_knowledge` rows
  and 12 `memories` rows (the projection carries tags, confidence and the `reads` count).
- **Cost.** One grid: three arms × 40 held-out tasks with a restored store ≈ **$0.26 (≈ ¥1.9)**, inside the
  round's ¥10 allocation.
- **No new SOTA claim from this draw.** R312 measured the lane's noise floor at max |delta| 7.50pp
  (MDE 15.7–19.8pp at n=40), so the registered expectation for the three contrasts is `UNRESOLVED`. The
  reading this round buys is the mechanism check, not a verdict on the effect.

## Refutation

- **Void** — any memory arm lacks `memoryLayer = {kind: cortex, storage: SqliteStorage, admit: 0.5}`, restores
  a different digest or count, reports `rows > 0` or `distilled > 0`, shows `servable < 12`, or the cortex
  storage receives fewer than 12 knowledge rows / 12 memory rows. The dispatch did not run this registration.
- **Gate refuses the snapshot** — if the funnel refuses because `stored < restored`, the committed items and
  cortex's threshold do not admit together: the cortex layer is not adopted for future readings and the
  threshold/snapshot pair is investigated before spending on a second dispatch.
- **Pass** — the layer, digest, funnel, two cortex tables and cost all hold. Cortex is then the lane's
  registered memory layer for subsequent three-arm readings (the evaluation object is microglia's gain with
  cortex as the memory layer); the default remains `embedded` only so pre-R313 artefacts stay reproducible,
  and every new registration names `memory_layer=cortex`.

## Outcome — cortex served the snapshot; the lane's verdict stays UNRESOLVED (2026-12-14)

Dispatch `49319894560` (`test_tasks=40, train_tasks=74, store_file=eval/stores/r309-retail.json,
temperature=0, replicates=1, memory_layer=cortex`); contract job green and each arm's artefact read back
before the grid was read. The arms job cloned `AgentiX-E/cortex` at HEAD, built `@agentix-e/cortex-core`
and `@agentix-e/cortex-storage` from source, and imported
`packages/cortex-storage/dist/storage/sqlite.js` as the store backend. The cortex conformance run
`49319902381` (adapter against cortex-core) was green on the same commit (`83ef2a1c`).

**1,958 calls, $0.2523 (≈ ¥1.8)** across the three arms (659 / 656 / 643).

| arm | pass^4 | calls | cost | `tau2.memoryLayer` | `sampling` |
|---|---|---|---|---|---|
| reference | 0.900 (36/40) | 659 | $0.0860 | absent | `{temperature: 0, seed: 300}` |
| held | 0.925 (37/40) | 656 | $0.0833 | `{kind: cortex, storage: SqliteStorage, admit: 0.5}` | `{temperature: 0, seed: 300}` |
| memory | 0.850 (34/40) | 643 | $0.0830 | `{kind: cortex, storage: SqliteStorage, admit: 0.5}` | `{temperature: 0, seed: 300}` |

**Both memory arms served the store from cortex.** Each logged `store restored from retail (pinned):
12 item(s), digest 8d3ae4e35b3e7645`; each artefact's `learning.restored` is
`{count: 12, digest: 8d3ae4e35b3e76459bf212c9370ebf6281bb6e227f587e10d5656afb26288e25}` with `rows 0`
and `distilled 0`; each funnel is `restored: 12 -> stored: 12 -> servable: 12` (`refused 0`, `failed 0`);
each `store.servable` is 12 with `reasons: {confidence-cleared: 12}`, `confidence 0.6165`, `trust 0.9`.
The re-open after restore loads through `CortexJournal.load()`, which reads only cortex's `memories` table
behind the `value >= 0.5` gate and returned all twelve rows, so every served item crossed cortex's
admission threshold; the per-table write census (12 `microglia_knowledge` + 12 `memories` rows) is pinned
by the driver test `serves a restored snapshot through the cortex journal and records the layer it used`
over the same `CortexJournal` path.

**The three-arm contrasts** (recomputed by `pnpm eval:three-arm -- --check --record poc-three-arm-r313`
from `eval/results/history/r313-arm-{reference,held,memory}.json`; additive residue `0.00e+0pp`):

| contrast | delta | 95% interval | p | lost / gained | MDE | verdict |
|---|---|---|---|---|---|---|
| knowledge (reference -> held) | +2.50pp | [0.00, 7.50] | 1.0000 | 0 / 1 | 7.00pp | UNRESOLVED |
| selection (held -> memory) | −7.50pp | [−17.50, 2.50] | 0.3750 | 4 / 1 | 15.66pp | UNRESOLVED |
| net (reference -> memory) | −5.00pp | [−15.00, 5.00] | 0.6250 | 3 / 1 | 14.01pp | UNRESOLVED |

### The predictions, scored

| prediction | registered | measured | |
|---|---|---|---|
| layer recorded on both memory arms, absent on reference | `{kind: cortex, storage: SqliteStorage, admit: 0.5}` | 2/2 memory arms carry it; reference carries none | holds |
| one digest, 12 items, no distillation, `12 -> 12 -> 12` | both memory arms | both: digest `8d3ae4e3…`, 12 items, `rows 0`, `distilled 0`, funnel `12 -> 12 -> 12` | holds |
| cortex's storage is the store | 12 `microglia_knowledge` + 12 `memories` rows | 12 servable rows loaded back through the `memories` table behind the 0.5 gate; table census pinned by the driver test | holds |
| cost ≈ $0.26 (≈ ¥1.9) | inside ¥10 | **$0.2523 (≈ ¥1.8)** | holds |
| contrasts expected `UNRESOLVED` | noise floor from R312 | all three `UNRESOLVED`, full-width intervals | holds |

### The branch

- **Void** — no: both memory arms carry the cortex layer record, the same digest and count, zero
  distillation, funnel `12 -> 12 -> 12`, and the served rows came back through cortex's `memories` table.
  Not void.
- **Gate refuses the snapshot** — no: `refused 0`, `stored 12 = restored 12`, `servable 12`.
- **Pass** — applies. **Cortex is the lane's registered memory layer**: the evaluation object is now
  microglia's gain with cortex serving the store, and every subsequent three-arm registration names
  `memory_layer=cortex` (the workflow input default stays `embedded` only so pre-R313 artefacts
  reproduce bit for bit). This grid's own contrasts add no SOTA claim: at n=40 one draw cannot separate a
  treatment from the ±7.5pp floor R312 measured. The next paid step is the floor-reducing reading (paired
  within-draw analysis / replicate aggregation) named in R312, not another single dispatch at n=40.
