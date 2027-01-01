---
id: R521-longmemeval-read-loss-anatomy
step: R521
opened: 2027-01-02
arms: cortex-notes-extract-session-stem-time-budget48k-pilot
sample: 22
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R521 — where do the 193 extracted notes go? A zero-call funnel from extraction to rendered pack

**Registered** 2027-01-02, zero calls, before the read-loss fixture is derived and before any
record is built, on the R520 paid probe fixture (`eval/fixtures/longmemeval-selective-probe-r520.json`)
and its committed record (`eval/results/poc-longmemeval-selective-probe-r520.json`), both already
committed and byte-replayable.

## The claim under test

R520's paid `k=1` probe bought 22 tasks and left a fact that no earlier round explained: **7 of 22
rendered notes packs came out empty and only 49 of 193 extracted notes reached the reader**, even
though every task had notes written into the same in-memory cortex store the pack reads from. Three
mechanisms could produce that loss and they imply different next levers:

1. **The admission gate withheld notes.** `CortexJournal.load()` serves an item only if its cortex
   `memories` row carries `value >= 0.5`; a note under the gate would never be searched.
2. **The lexical read gate cannot see the notes.** `cortexLanePack` asks the store for the top-48
   BM25 hits with Porter stems. A note that shares no stemmed token with the question is never a
   candidate, so it cannot be retrieved no matter how often it is written.
3. **The pack drops retrieved notes.** The top-k cut (48) or the character budget (48,000) could
   discard notes the store did return.

This round is a zero-call anatomy of those three stages on the 22-task slice. It is a mechanism
reading on a committed record; it is not a leaderboard cell and it dispatches no model call.

## What is measured

For each of the 22 tasks, from the committed probe record and the trimmed R520 fixture only:

- `notes`: lines `parseExtractedNotes` reads from the stored extraction reply (the paid reply is the
  only input; no model call is made).
- `admitted`: notes whose `extractNoteItems` knowledge item carries
  `toCortexMemory(item).value >= CORTEX_ADMIT_THRESHOLD`.
- `candidates`: notes sharing at least one Porter-stemmed token with the question — exactly the set
  `LexicalIndex.candidates` returns for a stemmed query.
- `hits`: the same notes among the search hits of the real `packOfNotes` pipeline at `limit = 48`.
- `rendered`: notes whose ids appear in the record's `pack.ids`.
- `selectorGold`: whether the R514 top-1 session the probe extracted is one of the task's
  `answer_session_ids`.
- `answerInNotes` / `answerInPack`: whether any content token of the gold answer appears in the note
  text / in the rendered pack text.
- `bridgeTokens`: how many distinct stemmed question tokens appear in at least one note.

Aggregates: the stage funnel with the loss attributed at each stage, the empty-pack diagnosis
(`selectorMiss` for an empty pack whose extracted session is not a gold session, `goldReadNoBridge`
for an empty pack on a gold session), the answer-visibility table, and one registered outcome.

The derivation also re-runs the real `packOfNotes` pipeline locally (no network) and requires the
derived pack ids to equal the committed paid record's `pack.ids` on all 22 tasks; a single mismatch
fails the derivation rather than being reported as a difference. That keeps the stage attribution an
exact statement about the paid run instead of a model of it.

## Prediction

- The funnel is `193 extracted -> 193 admitted -> 49 candidates -> 49 hits -> 49 rendered`:
  admission drops **0** notes (every note clears the gate), candidacy drops **144** (74.6%), the
  top-k cut and the character budget drop **0**.
- The 7 empty packs split **6 selector misses / 1 gold-read-no-bridge**: on six of them the top-1
  session is not a gold session (the selector ranked a session that shares only question words), and
  on one the gold session was read and the notes still share zero stemmed tokens with the question.
- `answerInNotes` = 5, `answerInPack` = 5, and `lostByRendering` = **0**: every note that carried an
  answer token was rendered.
- No paid arm is authorised.

## Decision rule (fixed before the fixture is derived)

The fixture validates iff it carries exactly 22 rows (one per R520 probe task, unique ids), every
row satisfies `0 <= rendered <= hits <= candidates <= admitted <= notes`, and
`checks.packsReproduced` is an integer in `[0, 22]`. The record's `funnelConsistent` then requires
the row sums to equal the header's 193 notes, 49 rendered and 7 empty packs, and
`packsReproduced` requires the count to equal 22. The derivation itself throws on the first pack
that does not match the committed record, so a derived fixture can only carry 22.

- `outcome = candidacy-bound` iff the funnel is consistent, all 22 packs are reproduced from the
  committed record, `admissionLoss = 0`, `rankLoss = 0`, `budgetLoss = 0`, and
  `candidateLoss > rankLoss + budgetLoss`.
- `outcome = rendering-bound` iff the funnel is consistent and packs are reproduced but the largest
  loss sits at rank or budget.
- `outcome = unresolved` otherwise.
- Under `candidacy-bound` no paid arm is authorised by this round: the next step is a zero-call
  simulation (R522) over the same 22 tasks that prices a relaxed read gate (question expansion or a
  semantic candidate set) before any spend.

## Refutation

- **The admission hypothesis is refuted** if `admissionLoss > 0`: a note under cortex's gate would
  mean the write and the read disagree about what is stored.
- **The candidacy claim is refuted** if `candidateLoss <= rankLoss + budgetLoss`, or if fewer than
  100 of the 193 notes fail to share a stemmed token with their question, or if `rendered` exceeds
  `candidates` on any row (a note rendered without being a candidate would mean the pipeline
  retrieves by something other than the token overlap claimed here).
- **The selector-miss claim is refuted** if fewer than 5 of the 7 empty packs are misses of a gold
  session, or if any empty pack had `notes = 0` (that would be an extraction failure, not a read
  failure).
- **Replay.** If the derived pack ids differ from the committed record on any task, or `--check`
  refuses a byte of drift, every number in the record is refuted.
