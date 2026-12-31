---
id: R488-longmemeval-read-admission
step: R488
opened: 2026-12-31
arms: cortex-notes-window-stem-time,cortex-notes-window-stem-time-hybrid-pre32,cortex-notes-window-stem-time-polarity,cortex-notes-window-stem-time-polarity-tail,cortex-notes-window-stem-time-hybrid-pre32-polarity,cortex-notes-window-stem-time-polarity-validity
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R488 — read-side admission on LongMemEval-S: is the evidence admitted, and does its place in the pack read out?

**Registered** 2026-12-31, before the zero-call readback this registration describes is computed,
against the eight committed LongMemEval-S records that already exist in `eval/results` (6 arms from
R391–R410 and the fresh R486 pair: 8 arms × 500 tasks = 4,000 arm-tasks, all with `pack.rendered`).

## The claim under test

The read-side picture R486 left behind is that the last paid read-side contrast came back null
(p −0.20 pp, exact McNemar p = 1) and the polarity read was retired without a third run. Before any
further money moves, this round fixes what "read-side admission" can even mean on LongMemEval-S and
whether the committed records carry a signal worth buying.

The claim is stated so it can be false:

> On LongMemEval-S the evidence session is already admitted into the rendered pack for nearly every
> task — coverage is not the bottleneck — so the residual error is a read-side *use* failure, and
> the position the gold evidence occupies in the pack predicts whether the answerer uses it.

## What is measured (zero calls, CNY 0)

1. **Evidence admission.** For every arm-task: whether any of the task's official `answer_session_ids`
   appears as a session marker in the rendered pack text. `admitted` is that boolean.
2. **Error budget.** Errors split into `read-side` (wrong although admitted) and `coverage` (wrong
   and not admitted); the two shares per arm, plus `P(correct | admitted)` and `P(correct | absent)`.
3. **Placement rank.** Among admitted tasks: the 1-based index of the first bullet of the rendered
   pack that carries an answer-session marker, over the bullet count of that pack; the relative
   position is `rank / bullets`. Early half versus late half is split at the arm's median rank.
4. **Arm-level proxy.** Across the eight arms, whether the mean relative rank tracks accuracy
   (Spearman rank correlation).

## Prediction

- **Admission is near-saturated**: `admitted` ≥ 90% of the 500 tasks on every arm, so the coverage
  share of the residual error is small and the read-side share dominates it.
- **Placement does not read out**: the early-half minus late-half accuracy gap on the fresh R486
  baseline arm is under 5 pp and its exact two-sided Fisher p is above 0.05 — the pack is a time
  ordered note list, not a ranked evidence list, and the answerer is not reading rank.
- **Therefore no paid arm is dispatched this round**: the next LongMemEval pair (R485 price,
  CNY 5.3237 for two fresh 500-task arms) stays unbought, and the record says why.

## Decision rule (fixed before the readback)

- `placementSignalStrong` on the primary arm (the fresh R486 baseline,
  `cortex-notes-window-stem-time`) is true only if the early-half minus late-half accuracy gap is
  at least 5 pp **and** exact two-sided Fisher p < 0.05.
- `replicated` is true only if at least 5 of the other 7 arms show the same sign of that gap.
- `mechanismConsistent` is true only if, on the 25 discordant tasks of the fresh R486 pair
  (12 gains, 13 losses), at least 70% move in the predicted direction (a gain moves the evidence
  earlier, a loss moves it later) and an exact one-sided sign test on that direction gives p < 0.05.
- **Dispatch a read-side admission arm only if all three are true.** Otherwise
  `dispatchRecommended = false`, no money is spent, and the record carries the price the unbought
  pair would have cost.

## Refutation

- **If `admitted` is below 90% on any arm**, the premise that coverage is not the bottleneck is
  false on this lane; the error budget is reported as computed and the read-side claim is
  withdrawn rather than patched with a different threshold.
- **If more than 10% of tasks have no parseable bullet structure** in the rendered pack (no line
  starting with `- [`), the rank measure is not readable on those arms and the placement verdict
  is reported as unreadable for that arm, not as a null.
- **No stratum is tested.** Question types are printed as a description of where the admitted
  errors sit; they cannot carry a second test because the same 500 tasks are used for all arms.

## Amendment

None at registration time.
