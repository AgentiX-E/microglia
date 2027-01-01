---
id: R515-longmemeval-comprehension-anatomy
step: R515
opened: 2027-01-01
arms: cortex-notes-window-stem-time-budget48k
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R515 — are the 19 comprehension misses a position, a size, or a reader failure?

**Registered** 2027-01-01, zero calls, before the fixture is derived and the record built, on the
released LongMemEval-S fixture (sha256 `fbad039f…`), the R493 fact-locus fixture
(`eval/fixtures/longmemeval-fact-locus.json`, sha256 `e9127572…`), the claimed 48k record
(`eval/results/poc-memory-lane-full-lme-window-budget48k-r500.json`, sha256 `e967aacd…`, 440/500 =
88.0%) and its byte-identical R512 replicate
(`eval/results/poc-memory-lane-full-lme-window-budget48k-r512.json`, sha256 `c4232140…`, 439/500 =
87.8%, prompt sha256 500/500 matched).

## The claim under test

R502 split the 60 misses of the claimed 48k arm into 19 comprehension (every gold token present in
the pack, answer still wrong), 22 coverage (at least one gold token missing) and 19 excluded
(abstention, preference, tokenless). The coverage branch is now closed at the arm ceiling: the
write-side fact index recovers 6 to 8 of the 22 misses (R506, R514) and every selective selector that
fits CNY 6 covers at most 6 of the 8 recoveries (R514 `retire`). The read-side abstention branch is
closed too: R508 self-check lost 25 against 6 gains (net -19) and R511 measured a ±2.2 pp replicate
band. The 19 comprehension misses — worth **3.8 pp** if all were repaired — are the one residual
whose mechanism has never been measured.

Three explanations are possible, and they prescribe different next levers:

- **Position.** The gold bullet lands in the middle or tail of a 33-bullet, 47k-character pack and
  the reader loses it. The lever would be placement, not retrieval.
- **Size.** The pack is longer than the reader can hold. The lever would be a shorter pack or a
  hierarchical read.
- **Reader.** The evidence sits at the head, every answer token is in the pack, and the model still
  refuses or reasons to a wrong answer. The lever must change the reader (stronger model,
  decomposed arithmetic, or a second reasoning call), not the memory.

## What is measured

Over the 19 R500 comprehension misses, at zero calls, from committed bytes only:

- **Pack shape.** Rendered characters and bullet count of each pack, per task and aggregated as
  min / median / mean / max.
- **Placement.** 1-based rank of the first bullet carrying an answer-session marker (`goldRank`,
  zero when none), `goldHead` when equal to 1, count of gold bullets in the top two, and count in the
  back half (`goldRank above bullets / 2`).
- **Answer writability.** The number of answer content tokens (`contentTokens` of the official
  answer), how many of them appear in the rendered pack, whether any token is missing, and whether the
  normalized official answer string occurs verbatim in the normalized pack (`answerLiteral`).
- **Reply form.** Whether the reply matches a fixed refusal pattern (`refusal`: it states that the
  notes do not state / specify / mention / record an answer, or calls the answer unknown) or is an
  answer attempt.
- **Replicate stability.** Whether the same task is still a miss in the R512 replicate.

The fixture stores these per-task facts only: no question, no answer, no reply and no pack text.
`--check` rebuilds the record byte for byte from the fixture.

## Gates (fixed before the record is built)

- **Head dominance.** `goldHead ≥ 70%` of the 19; refutes the position explanation when true.
- **Pack length.** Minimum pack characters `≥ 32,000`; the whole population sits in the long-pack
  regime.
- **Answer tokens complete.** Every answer token of every miss is present in its pack (`19/19`).
- **Literal rarity.** `answerLiteral ≤ 60%` of the 19: most gold answers are not a substring of the
  pack, so they require composition rather than copying.
- **Refusal materiality.** `refusal ≥ 20%` of the 19: a non-trivial minority of misses refuses
  despite complete evidence.
- **Replicate stability.** At least 12 of 19 remain misses in the R512 replicate.

`readerCeiling` is true iff all six gates hold. It does not authorise a purchase:
`dispatchRecommended` is always false and no paid arm is registered by this round.

## Prediction

- **Position refuted.** At least 12 of 19 carry the gold bullet at rank 1 (`goldHead ≥ 63%`), so
  the head gate fails: placement cannot target the misses because they are already at the head.
- **Packs are long and narrow in spread.** Every pack is between 45,000 and 49,000 characters, so a
  pack-size explanation would have to explain a 2,000-character spread.
- **Every answer token is present**, while at most 12 of 19 answers occur verbatim.
- **Refusals are material.** Between 4 and 7 of the 19 replies match the refusal pattern.
- **Stable across the replicate.** At least 15 of the 19 are still misses in R512; the 3 to 4 flips
  are the ±2.2 pp replicate band already measured in R511.
- **Outcome `reader-ceiling`**: `readerCeiling` true, next lever `reader-reasoning`.

## Decision rule (fixed before the record is built)

- The fixture is **built** iff it validates: dataset tasks 500, misses 60, comprehension 19, coverage
  22, excluded 19 with `comprehension + coverage + excluded = misses`; 19 rows; every row has
  `packChars ≥ 1`, `bullets ≥ 1`, `0 ≤ goldRank ≤ bullets`, `answerTokens ≥ 1`,
  `0 ≤ answerTokensPresent ≤ answerTokens`, a reply class in `refusal|answer`, and booleans where
  booleans are declared.
- The record's aggregates are arithmetic over the fixture rows; every verdict flag is a threshold
  comparison of the registered gates.
- `nextLever` is the constant `reader-reasoning`. A false gate flips the matching verdict flag and
  `readerCeiling` false; the record still publishes the measured counts.

## Refutation

- **Position refuted.** If `goldHead under 70%` of the 19, the claim that the misses are not a placement
  failure is refuted.
- **Size refuted.** If any pack is below 32,000 characters, the claim that every miss sits in the
  long-pack regime is refuted.
- **Writability refuted.** If any answer token is missing from its pack, the claim that every answer
  is writable from the pack is refuted.
- **Literal-copy refuted.** If `answerLiteral above 60%`, the claim that most answers require
  composition is refuted.
- **Refusal refuted.** If `refusal under 20%`, the claim that refusals are material is refuted.
- **Replay.** If any recorded number is not recomputable from the stored fixture, or the replay
  refuses the record, every number in it is refuted.
