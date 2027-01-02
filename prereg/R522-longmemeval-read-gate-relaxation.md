---
id: R522-longmemeval-read-gate-relaxation
step: R522
opened: 2027-01-02
arms: cortex-notes-extract-session-stem-time-budget48k-pilot
sample: 22
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R522 — if the read gate is relaxed, does any answer become visible? Four zero-call gate policies and the session-to-pack ceiling

**Registered** 2027-01-02, zero calls, before the read-gate fixture is derived and before any record
is built, on the committed R520 paid probe fixture, its committed paid record, and the committed
R521 read-loss fixture (`eval/fixtures/longmemeval-read-loss-anatomy-r521.json`).

## The claim under test

R521 showed the read gate drops 144 of 193 notes (74.6%) at candidacy and that admission, the
top-k cut and the character budget drop none. What it did **not** say is whether the dropped notes
carried anything the reader could have used. Two readings survive R521:

1. **The gate is the lever.** The 144 dropped notes include notes that hold the answer or evidence
   for it; rendering them would raise the reader's chance. A paid arm replacing the gate is then
   justified.
2. **The gate is inert for answers.** R521 also measured `answerInNotes = 4` and
   `answerInPack = 4` on a surface content-token instrument. If the notes as a whole already lack
   the answer token on 18 of 22 tasks, then no gate relaxation can raise that instrument above 4,
   and the lever is the write side (what the extraction note took) or the reader (what it can derive
   from notes that do not quote the answer), not the gate.

This round prices the second reading with zero calls: it simulates four candidate-generation
policies over the same 193 notes, and adds the missing stage above the notes — whether the answer
token is even present in the session the notes were written from.

## What is measured

For each of the 22 tasks, from the committed fixtures and record only (no network, no model call):

**Stage ceiling** (the new instrument):

- `answerInSession`: any content token of the gold answer appears in the `statement` of the R520
  probe fixture's `selected` row for that task, which is the exact session text the probe fed to
  extraction. This is the ceiling the notes inherit.
- `answerInNotes` (from R521, recomputed here for the same rows), `answerInPack` per policy below.

**Four candidate-generation policies.** All are deterministic. A policy decides which of the
notes become candidates; every policy then ranks its candidates by the number of Porter stems
shared with the question (descending) with ties broken by note index, cuts at 48 hits, and renders
with `renderPackHits` at the same 48,000-character budget. The only difference between policies is
the candidate set.

- `P0-gate`: the shipped gate — candidates are the notes sharing at least one Porter stem with the
  question. Measured through the real pipeline (`packOfNotesWithHits` plus the R521 candidacy
  predicate), and it must reproduce the committed R521 row on `notes`, `candidates`, `hits`,
  `rendered` and `empty` for all 22 tasks.
- `P1-all-notes`: every note is a candidate.
- `P2-fuzzy-gate`: candidates are the notes whose content-token character-3-gram Jaccard similarity
  with the question is at least **0.05**. The 3-grams of a text are the character 3-grams of each
  of its content tokens (a token shorter than 3 characters contributes itself); Jaccard is
  `|A ∩ B| / |A ∪ B|` on those sets; a text with no content tokens has no candidates.
- `P3-question-cue`: candidates are the notes sharing a Porter stem with the question **or** with
  one of the cue stems of the question's leading interrogative. The cue table is fixed here, before
  the fixture is derived, and is matched on the lower-cased question prefix:
  - `who...` → `person people friend sister brother mother father wife husband partner colleague manager name`
  - `when...` or `what year...` or `what date...` or `how long...` → `date time year month day week last ago since`
  - `how many...` or `how much...` → `count number total many much price cost dollar pound hour time`
  - `where...` → `place location city country state home office store restaurant hotel school airport`
  - `why...` → `reason because since decided wanted`
  - anything else (`what`, `which`, other) → `thing object item called named kind type bought got made used`
  The first matching row wins; cue words are Porter-stemmed before matching.

Per policy the record carries: `candidates`, `hits`, `rendered`, `emptyPacks`, `packChars`,
`answerInPack` and the per-task rows behind them. The record also carries the stage table
`answerInSession -> answerInNotes -> answerInPack(P1)` so the reader sees which stage loses the
answer.

## Prediction

- `answerInSession` is **>= 8 of 22** and `answerInNotes` is **4 of 22**: the notes lose the answer
  between the session and the note, which is the write side.
- `P0` reproduces R521 exactly: 49 candidates, 49 hits, 49 rendered, 7 empty packs, `answerInPack = 4`.
- `P1-all-notes` reaches 193 candidates, 193 hits, 193 rendered, **0 empty packs**, and
  `answerInPack` **stays 4**: rendering every note cannot surface an answer token the notes never
  wrote down. `P2` and `P3` add candidates (expected 60-90 and 70-110) but also stay at
  `answerInPack = 4`.
- No paid read-gate arm is authorised.

## Decision rule (fixed before the fixture is derived)

The fixture validates iff it carries exactly 22 rows with unique ids, every row satisfies
`0 <= rendered <= hits <= candidates <= notes` and `answerInPack <= answerInNotes` per row, and the
`P0` row equals the committed R521 row on `notes`, `candidates`, `hits`, `rendered` and `empty` for
all 22 tasks.

- `outcome = gate-bound` iff some policy reaches `answerInPack` strictly greater than `P0`'s
  `answerInPack` on at least one task; then the highest-`answerInPack` cheapest policy is the
  candidate for a paid arm.
- `outcome = write-bound` iff every policy leaves `answerInPack` equal to `P0`'s, `P1` reaches
  `rendered = 193` with zero empty packs, and `answerInSession > answerInNotes`.
- `outcome = unresolved` otherwise.
- Under `gate-bound` a paid read-gate arm may be registered next; under `write-bound` the gate is
  retired as a lever and the next round targets the extraction note; under `unresolved` nothing is
  authorised.

## Refutation

- **The write-bound reading is refuted** if `answerInSession <= answerInNotes` (the sessions do not
  carry the answer either, so the loss is upstream of the probe) or if `P1` fails to render all 193
  notes (the budget or the limit is the binding constraint after all).
- **The gate-inert reading is refuted** if any policy raises `answerInPack` above 4 on any task, or
  if `P0` fails to reproduce R521's row values on any task.
- **The gate-fixable reading is refuted** if `P1`'s `answerInPack` equals `P0`'s while `P1` renders
  100% of the notes: a gate change cannot buy what the notes never contained.
- **Replay.** If `--check` refuses a byte of drift, every number in the record is refuted.
