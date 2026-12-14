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
