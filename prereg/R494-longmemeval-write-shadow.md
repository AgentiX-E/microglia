---
id: R494-longmemeval-write-shadow
step: R494
opened: 2026-12-31
arms: cortex-notes-window-stem-time,cortex-notes-session-stem-time
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R494 — does a whole-session write form recover the truncated facts? A zero-call LongMemEval-S shadow

**Registered** 2026-12-31 against the released LongMemEval-S fixture (sha256 `fbad039f…`), the R493
hash-only locus fixture and the committed R486 baseline record. Zero calls, CNY 0.

## The claim under test

R493 read the eight committed LongMemEval-S arms and found that 64 of the 104 answerable tasks with
a non-numeric missing gold token have the token's carrying session *visible* in the pack: the
1,600-character window stored only part of the session and the rest was never retrieved. It named
the write form as the lever and deferred the CNY 5.3237 pair until the arm was specified.

Two things are unknown before paying for that arm, and both are measurable offline because
ingestion, retrieval and rendering are lexical and deterministic:

1. **Does a whole-session write form actually recover the truncated facts?** Whole sessions are
   long. Under a fixed 16,000-character pack budget a pack can hold only about one whole session,
   so recovering depth may cost breadth (other sessions fall out of the pack).
2. **If it does not, which term does?** A wider window per unit, smaller units, or a larger pack
   budget.

The shadow replays `ingestion -> lexical search -> renderPackHits` per task in a fresh in-memory
cortex store for eight write-form configurations over all 500 tasks. No model and no embedder is
called; the answer is not generated, so this round measures gold-token coverage and gold-session
visibility only, never accuracy.

> Storing a visible session whole recovers little of the truncated set and loses breadth elsewhere:
> under the 16,000-character budget a whole-session unit is so long that a pack holds about one
> session, so the gold session is retrieved in far fewer tasks. The only configuration that recovers
> a non-trivial share of the truncated tasks is doubling the pack budget, which doubles the prompt
> and is not a write form.

## What is measured (zero calls, CNY 0)

**Configurations.** All keep the baseline arm's lexical treatment (stemming on, relative time
normalized at ingestion) and the same fresh store per task:

1. `window-1600` — the R486 baseline preset `cortex-notes-window-stem-time`: window granularity,
   1,600 characters per window unit, limit 16, budget 16,000.
2. `window-800-32` — window 800, limit 32, budget 16,000 (smaller units, more of them).
3. `window-3200` — window 3,200, limit 16, budget 16,000.
4. `window-6400` — window 6,400, limit 16, budget 16,000.
5. `turn-32` — turn granularity, limit 32, budget 16,000.
6. `session-4` — the preset `cortex-notes-session-stem-time`: whole-session granularity, limit 4,
   budget 16,000.
7. `window-1600-budget32k` — window 1,600, limit 32, budget 32,000.
8. `session-4-budget32k` — whole-session granularity, limit 4, budget 32,000.

**Per configuration**, over the 500 tasks and the 390 answerable (scored) tasks of R492/R493:

- mean rendered pack characters, mean hits returned, mean bullets admitted, empty packs, and the
  count of tasks whose gold answer session has a `(id)` marker in a bullet (`goldVisible`);
- gold-token classes (the R493 classifier on the rendered pack: `present`, `truncated`, `unretGold`,
  `unretOther`, `computed`, `numeric`) and the task-class counts by the R493 precedence;
- **recovery** against the shadow's own baseline: how many of the baseline's `truncated` tasks
  become `full`, how many baseline `full` tasks stop being `full`, and the net change in `full`
  tasks;
- **projected accuracy**: the committed baseline record's accuracy of each task class applied to
  this configuration's task-class distribution, in pp; a projection, not an accuracy measurement;
- prompt growth as the ratio of mean pack characters to the baseline's.

**Baseline agreement.** The shadow baseline uses a fresh store per task while the committed R486
record shared one store across the wave, so the shadow baseline is first compared with the
committed baseline task class on every task.

## Prediction

- **`baselineReproduces`**: the shadow baseline agrees with the committed R486 baseline task class
  on at least 0.90 of the 500 tasks.
- **`writeFormRecovers`**: at least one whole-session configuration recovers at least 0.15 of the
  shadow baseline's `truncated` tasks to `full` with no net loss of `full` tasks.
- **`writeFormLosesBreadth`**: at least one whole-session configuration has a negative net change
  in `full` tasks.
- **`widerWindowRecovers`**, **`smallerChunksRecover`**: a wider window or a smaller unit recovers at
  least 0.15 of the truncated tasks with no net `full` loss.
- **`budgetRecovers`**: the doubled pack budget recovers at least 0.15 of the truncated tasks with no
  net `full` loss, at a prompt ratio of at least 1.8.
- **Therefore no paid arm is dispatched this round**: `dispatchRecommended = false`.

## Decision rule (fixed before the record is built)

- A configuration *qualifies* when its recovery share is at least 0.15 **and** its net `full`
  change is at least 0.
- `baselineReproduces` = agreement of the shadow baseline with the committed baseline at least 0.90.
- `writeFormRecovers` = any `session-*` configuration (other than the baseline) qualifies.
- `writeFormLosesBreadth` = any `session-*` configuration has a negative net `full` change.
- `widerWindowRecovers` = `window-3200` or `window-6400` qualifies.
- `smallerChunksRecover` = `window-800-32` or `turn-32` qualifies.
- `budgetRecovers` = `window-1600-budget32k` qualifies.
- `budgetDoublesPrompt` = the doubled-budget configuration's mean pack characters is at least 1.8
  times the baseline's.
- `dispatchRecommended` is **always false** in R494, whatever the flags say.

## Refutation

- **If `baselineReproduces` fails** (fresh-store shadows diverge from the committed wave from the
  shared-store layout), the shadow can only rank configurations against each other and no shadow
  number may be quoted as the arm's expected reading.
- **If `writeFormRecovers` holds** (whole sessions recover the truncated tasks without losing full
  ones), the write-form arm is specified and priced as the next paid pair.
- **If `writeFormLosesBreadth` holds**, the whole-session write form is rejected before any spend:
  trading 90 `full` tasks for 2 recovered ones is a regression under any budget.
- **If `budgetRecovers` holds and every window/turn variant fails**, the binding term is the pack
  budget, not the write form; the next paid arm is a budget arm and its price must be computed from
  the prompt ratio.

## Amendment (2026-12-31)

The configuration list and the 0.15 recovery gate were written after an exploratory shadow of five
configurations on the same 500 tasks (run to confirm that the shadow reproduces the committed
baseline and that whole-session rendering is not degenerate). The recorded figures of this round
are therefore descriptive, no threshold may be moved after the fact, and no outcome authorises a
purchase.
