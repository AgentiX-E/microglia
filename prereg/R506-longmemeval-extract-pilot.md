---
id: R506-longmemeval-extract-pilot
step: R506
opened: 2027-01-01
arms: cortex-notes-extract-session-stem-time-budget48k-pilot
sample: 22
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R506 — the write-side fact index pilot: can one extraction call per session recover the 22 coverage misses of the claimed 48k arm?

**Registered** 2027-01-01, before the pilot is dispatched, on the released LongMemEval-S fixture
(sha256 `fbad039f…`), the committed R502 residual ledger
(`eval/fixtures/longmemeval-residual-ledger.json`, sha256 `c693c0a6…`), the R505 pricing ledger
(`poc-longmemeval-write-index-r505`) and the claimed 48k record
(`poc-memory-lane-full-lme-window-budget48k-r500`, 440/500 = 88.0%, CNY 2.9952).

## The claim under test

R502 rebuilt the 60 misses of the claimed 48k arm from committed packs and named 22 of them coverage
misses (`truncated` 10, `numeric` 10, `unretGold` 2): the gold fact never reached the prompt in a
form the reader could use. R503 retired the read-side rehearsal (net −17 tasks, p = 0.003327). R504
closed the deterministic write-unit levers at the same 48k budget (best projected +0.06 pp, net
`full` 0). R505 priced the remaining candidate — a write-side fact index paying one extraction call
per write unit — and found the full 500-task index costs CNY 98.65 at its cheapest granularity
(16.44x the CNY 6 arm ceiling because every granularity reads the same ~256M characters of
haystack), while a targeted pilot on the 22 coverage misses at session granularity fits the same
ceiling at CNY 4.2775.

This round buys that pilot: on the 22 tasks the claimed arm answered wrong, each session is sent to
the model once, its reply becomes dated fact notes stored as cortex memories, and the question is
answered from those notes with the claimed arm's read side unchanged (stemming, 48 hits, 48,000
characters, `time` statements, memory-only pack, plain answer prompt, judge on with thinking off at
512 tokens). The mechanism is the compression form every leading memory system implements — Mem0's
extraction of salient facts, Zep's dated fact edges — tested here alone on the tasks where the
deterministic intake demonstrably failed.

## What is measured

- **Population.** The 22 targets derived from the R502 ledger: rows whose treatment arm (the claimed
  48k arm) is wrong and whose treatment class is one of `truncated`, `unretGold`, `unretOther`,
  `numeric`. The claimed 48k record is wrong on all 22 by construction, so every correct answer in
  the pilot is a recovery with no possible loss inside the subset.
- **Write side.** One call per session (`laneChunks(task, 'session', true)`), prompt
  `buildSessionExtractPrompt`, cap 320 tokens, thinking off, at the committed deepseek-flash row.
  Each reply is parsed into notes (bullets, numbering and fences stripped; `NONE` means no durable
  fact; duplicates dropped) and each note becomes a host-asserted cortex memory.
- **Read side.** Identical to `cortex-notes-window-stem-time-budget48k`: the pack is
  `cortexLanePack` over the extracted notes with stemming, 48 hits and 48,000 characters; the answer
  prompt is `renderLongMemEvalPrompt` with `memory-only` evidence and plain style; the judge is
  `longMemEvalJudgePrompt` at 512 tokens with thinking off.
- **Projection.** On the 500-task split each recovered task is worth 0.2 pp, so 8 recoveries
  project +1.6 pp, the smallest recovery count that clears the +1.5 pp gate.
- **Ceilings.** 1,150 HTTP attempts and CNY 6.00 for the pilot (1,006 extractions at R505's
  CNY 4.2775 planning floor plus 22 answers and 22 judges), checked before every call with the
  peak-rate character bound. Off-peak dispatch only, `not_before` 04:00 UTC.

## Prediction

- **Recovery stays under the gate.** Extraction should repair some `truncated` and `numeric`
  misses (a note is a dated, compact fact rather than a 1,600-character window) but the compression
  is lossy for counting and numeric questions, so fewer than 8 of 22 are recovered and the pilot
  retires the full-split write-side index.
- **`unretGold` is untouchable.** The 2 `unretGold` tasks fail at retrieval, not at rendering; a
  note index over the same lexically searched store cannot retrieve a session the claimed arm could
  not, so both stay wrong.
- **Parse failures stay at zero or one.** Extraction asks for a plain list and thinking is off, so
  at most one of the 22 answers is unparseable.
- **The pack is far below the character budget.** Extracted notes fit in the 48,000-character pack
  with room to spare, so any gain is from content, not from more characters.
- **The bill lands near the R505 planning floor.** Total spend between CNY 4.00 and CNY 5.50 at
  the off-peak band, under the CNY 6.00 ceiling.

## Decision rule (fixed before the record is built)

- The pilot is **complete** iff `stop = completed`, 22 of 22 tasks dispatched, and every parsed
  answer was judged; otherwise the outcome is `incomplete` and nothing is claimed.
- With a complete pilot, `parseFailures ≤ 1` is required; otherwise the outcome is `parse_guard`.
- With a complete pilot and the parse guard, the outcome is **`proceed`** iff at least 8 of 22 tasks
  are recovered (projected +1.6 pp ≥ +1.5 pp), else **`retire`**.
- `proceed` authorises the design of an in-budget full-split treatment (selective or
  query-time extraction) as R507, priced and pre-registered before any spend; it claims no accuracy
  for the full split. `retire` closes the write-side fact index on this lane at the approved ceiling.
- The record never claims the arm as a leaderboard cell: the pilot is a 22-task subset, not a split.

## Refutation

- **Not an accuracy claim.** If the pilot's recovery count is quoted as a split accuracy or as a
  paired delta on 500 tasks without the projection qualifier, the round is refuted.
- **Lossy extraction is still a win here.** If the pilot recovers fewer than 8 tasks, any claim that
  a write-side fact index repairs the 48k coverage misses is refuted at this budget.
- **Read side unchanged.** If the record's answer prompt or pack parameters differ from the claimed
  48k arm (stemming, 48 hits, 48,000 characters, memory-only, plain style), the comparison is not
  the claimed arm's read side and the round is refuted.
- **Projection falsified by the record.** If any recorded field is not recomputable from the stored
  replies, or the replay refuses the record, every number in it is refuted.
