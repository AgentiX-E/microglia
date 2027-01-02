---
id: R523-longmemeval-oracle-breadth-pilot
step: R523
opened: 2027-01-02
arms: cortex-notes-extract-session-stem-time-budget48k-pilot
sample: 22
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R523 — if every gold evidence session is fed to the extractor, does the 22-task miss survive? An oracle-breadth paid pilot

**Registered** 2027-01-02, before the oracle-breadth fixture is derived and before the paid
dispatch is sent, on the committed R520 probe fixture and record and the released LongMemEval-S
split (`eval/fixtures/longmemeval-selective-probe-r520.json`,
`eval/results/poc-longmemeval-selective-probe-r520.json`, sha256 of the release `fbad039f...`).

## The claim under test

R520 paid 66 calls on the 22 coverage misses of the claimed 48k arm and recovered 0. R522 showed
the pipeline never wrote the answer into the notes. Two explanations remain, and they prescribe
opposite next rounds:

1. **The write contract is the bottleneck.** Extraction paraphrases too lossily; even with the
   right session in front of it, the note that reaches the pack does not carry the fact. The next
   round would be a citation-lock prompt contract (verbatim sentence + numbers preserved).
2. **The evidence breadth is the bottleneck.** The probe fed **one** session per task — the top-1
   rank of R514's lexical selector — while these 22 tasks are the coverage misses precisely because
   their evidence is spread over several sessions. If the gold evidence sessions are fed instead,
   with the extraction prompt, pack builder, reader and judge **unchanged**, the tasks recover and
   the loss is a selection loss, not a writing loss.

This round buys the discriminating measurement: the oracle-breadth condition. It is deliberately
not a deployable arm — `answer_session_ids` is gold information — it exists to attribute the miss
before the next lever is chosen.

## What is measured

**Fixture (deterministic, derived from the released split and the committed probe fixture).**
For each of the 22 target ids, in the probe fixture's order, the released row's
`haystack_sessions` / `haystack_dates` / `haystack_session_ids` are restricted to the sessions named
by that row's `answer_session_ids`, in original haystack order. Nothing else changes: the question,
the answer, the haystack dates and the session text are the released ones. The fixture records for
each target its gold session ids, `goldSessions` (their count), `chars` (the summed session
statement length), and `goldRanks` (the 1-based position of each gold session under R514's
`rankSessions` over the **full** haystack, so the selection lever is priced on the same artefact).
The fixture also carries `breadth.goldAtK`: the number of the 69 gold sessions that R514's ranking
places within top-k for k in 1..5, which is the exact ceiling of a deployable "feed the top-k
sessions" arm.

**Paid run (same harness as R520, one factor changed).** `runExtractPilot` with the committed
fixture: one extraction call per gold session (69 calls), one answer per task (22), one judge per
task (22) = **113 calls**; same extraction prompt (`buildSessionExtractPrompt`), same 48-hit /
48,000-character memory-only pack, same plain answer, same ported LongMemEval judge. Ceilings:
**140 calls, CNY 0.6**, off-peak band, peak-rate worst case checked before every call. The record
is replayed byte for byte from its stored replies before it is committed.

**Instruments.** `recovered` (judge `yes` count of 22), `recoveredByClass`, per-task `notes`,
`pack` ids/rendered, answer-token coverage of the notes and the pack (content tokens of the gold
answer present in the note text / in the rendered pack), prompts hashed, calls and CNY.

## Prediction

- **Breadth of the target set.** All 22 targets carry at least one gold session, the total is
  **69** (mean 3.14 per task), and **21 of 22** targets need two or more sessions (`goldSessions`
  histogram: 1×1, 2×9, 3×3, 4×4, 5×5). R520's k=1 harness therefore could structurally cover at
  most one of the 22 tasks.
- **Recovery.** `recovered` is **between 8 and 15 of 22** with the gate at **8**: with every gold
  session in the notes, the reader can count, sum and order what the single-session condition could
  not show it. Predicted `recoveredByClass`: numeric and truncated each recover at least 3; the two
  `unretGold` targets are the ones expected to stay wrong (their gold sessions were never retrieved
  by the claimed arm, and the question asks about a fact outside them).
- **Tokens.** Answer-token coverage of the notes is **6 to 10 of 22** and of the pack **within one
  of the notes count** (the render stage is lossless for tokens that reach the notes). The token
  ceiling is **13**: only 13 of the 22 released rows have an answer content token anywhere in their
  haystack (`tokRank` not null in R514's table), so a recovery above 13 would have to come from the
  reader computing an answer the text never spells out — which is what a counting task needs.
- **Packs.** Empty packs fall from R520's 7 to **at most 3**: with 1–5 sessions per task the pack's
  48 hits are no longer a binding cut.
- **Cost.** 113 calls, CNY **0.10 to 0.30**, inside the 140-call / CNY 0.6 ceiling.

## Decision rule (fixed before the fixture is derived)

The fixture validates iff it carries exactly 22 target rows with unique ids, every row has
`goldSessions === sessionIds.length >= 1`, every trimmed task yields exactly `goldSessions` session
statements, the total of `goldSessions` is 69, and `breadth.goldAtK` is non-decreasing in k with
`goldAtK[5] <= 69`.

- `outcome = breadth-confirmed` iff the run completes under both ceilings, all 22 tasks are judged,
  and `recovered >= 8`. Then the extraction contract, the pack and the judge are sound when the
  evidence is present, the write-side prompt is **not** the next lever, and R524 is the priced
  selection lever (`breadth.goldAtK` says what top-k buys) at a cost ceiling registered in R524.
- `outcome = partial` iff `4 <= recovered <= 7`: breadth and the write contract both contribute;
  R524 tests the citation-lock contract **at oracle breadth** so the two factors are separated.
- `outcome = contract-bound` iff `recovered <= 3`: even with all gold evidence sessions the pipeline
  cannot answer these tasks, so R524 is the citation-lock write contract at oracle breadth.
- `outcome = incomplete` otherwise (stop before the plan, a missing judge, a broken ceiling).
- No full-split purchase is authorised by this round under any outcome: the oracle condition is a
  diagnostic, not a deployable arm.

## Refutation

- **The breadth reading is refuted** if `recovered <= 3` — the gold evidence was in front of the
  extractor and the pipeline still failed, so breadth was not the missing factor.
- **The contract reading is refuted** if `recovered >= 8` and the answer-token ceiling of 13 holds:
  a free-form extraction prompt that recovers most of the 22 once given the right sessions does not
  need a citation-lock rewrite first.
- **The measurement is refuted** if the fixture fails to reproduce all 69 gold sessions from the
  released split, if `--check` refuses a byte of drift, or if the run stops before all 22 tasks are
  judged.
- **The projection is bounded**: each recovered task is 0.2 pp on the 500-task split, so this pilot
  is an attribution instrument, not an accuracy claim; a deployable arm still needs its own paired
  full-split record.
