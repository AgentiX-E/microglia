---
id: R503-longmemeval-rehearsal-pair
step: R503
opened: 2027-01-01
arms: cortex-notes-window-stem-time-budget48k,cortex-notes-window-stem-time-budget48k-rehearsal
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R503 — the read-side rehearsal pair: does Chain-of-Note over the same 48k pack repair the 29 read-side misses?

**Registered** 2027-01-01, before the treatment arm is dispatched, on the committed R500 record
`poc-memory-lane-full-lme-window-budget48k-r500` (440/500 = 88.0%, CNY 2.9952, 999 calls, judge on
with thinking off at 512), the R502 residual ledger (`poc-longmemeval-residual-ledger-r502`) and the
R501 lever shadow (`poc-longmemeval-lever-shadow-r501`).

## The claim under test

R502 rebuilt the 60 misses of the claimed 48k arm from committed packs: comprehension 19 (every gold
token in the pack, answer still wrong), coverage 22 (`truncated` 10, `numeric` 10, `unretGold` 2)
and excluded 19 (tokenless 10, abstention 6, preference 3). R501 had already retired every write-side
rung at this budget (64k rung projected +0.58 pp, read-side polarity/validity 0 pp of token class).
The candidate R502 recommended is `read-rehearsal`: a read-side answer policy that rehearses the
dated evidence before counting or ordering, costs no extra model call, and targets the 19
comprehension plus 10 tokenless misses (ceiling 5.8 pp).

The mechanism is the LongMemEval paper's Chain-of-Note reading strategy (Figure 13 of
arXiv:2410.10813: "first extract all the relevant information, and then reason over the information
to get the answer"), whose reading ablation moved QA by up to +10 pp on GPT-4o and Llama 3.1 while
the indexing and retrieval stayed fixed. This round tests that mechanism alone on the microglia
notes-only pack: the pack bytes, the retrieval, the model and the judge are the claimed 48k arm's,
and the only changed bytes are the answer instruction (a dated evidence list before the answer) and
the answer marker (`Answer (step by step):`, with the final answer on a line beginning with
`Answer:`).

The question this round buys: **does the read-side rehearsal lift the claimed 48k arm on the full
500-task LongMemEval-S split, judged under the same repaired judge, without turning refusals into
wrong answers?**

## Design

- **Baseline (staged, not re-bought).** The committed R500 treatment record
  `poc-memory-lane-full-lme-window-budget48k-r500` for `cortex-notes-window-stem-time-budget48k`:
  440/500, CNY 2.9952, off-peak band, judge thinking off at the 512-token allowance, full fixture
  sha256 `fbad039f...`. It is the same preset, model, fixture and judge the treatment runs under, the
  plain prompt rendering is unchanged by this registration, and the record must replay byte for byte
  (`--check`); a baseline that does not replay makes the round unreadable. Re-buying a fresh
  baseline of an unchanged prompt would spend about CNY 3.00 to remeasure what the committed record
  already measured hours earlier; the saving is recorded as a limitation, not hidden.
- **Treatment (fresh).** `cortex-notes-window-stem-time-budget48k-rehearsal` dispatched through
  `.github/workflows/memory-lanes.yml` (`workflow_dispatch`) with `fixture=full`, `judge=true`,
  `concurrency=1`, `limit=0`, `offset=0`, `stride=1`, `deadline_min=200`, `model=deepseek-flash`,
  `read_policy=none`, `embedding_ceiling_cny=0`, in the off-peak band (the dispatch refuses before
  10:00 UTC), record `poc-memory-lane-full-lme-window-rehearsal-r503`, ceiling **1,100 calls /
  CNY 6.00** (the same per-arm ceiling as the R500 treatment).
- **Answer scoring.** The rehearsal prompt asks for a dated evidence list and a final line that
  begins with `Answer:`. The scorer reads only the text after the last such line (the full reply
  when no such line exists), so the judge compares the gold answer with the final answer and not
  with the scratchpad: a rehearsal that quotes the gold value and then answers wrongly is scored
  wrong. `plain` and `concise` parsing is unchanged, so every committed record replays as before.
- **Judge pinned to thinking off at 512** (`MEMORY_LANE_JUDGE_THINKING = 'off'`) on the treatment,
  identical to the baseline; the judge prompt carries the extracted final answer.
- **Paired test.** Exact two-sided McNemar over the 500 tasks, recomputed from the per-task
  correctness the two records carry; no item is dropped and no stratum is tested. The 95% interval
  is the paired Wald interval the R500 pair used.
- **Refusal guard (registered separately).** Abstention tasks (`task.abstention`) are counted on
  both arms. `abstentionLosses` are tasks the baseline refused correctly and the treatment
  answered wrongly; `abstentionGains` the reverse. The reading is refused when
  `abstentionLosses > abstentionGains`.
- **Mechanism read.** The R493 token classifier is applied to both records' rendered packs (same
  locus fixture) and the class transition table is reported beside the pair; the comprehension and
  tokenless segments are read out from the R502 mechanism ledger by task id.
- **Price.** Baseline CNY 2.9952 already spent in R500; treatment ceiling CNY 6.00 / 1,100 calls;
  cumulative pair ceiling **CNY 9.40 / 2,100 calls**, no embedding. The R500 completion mean was
  375 tokens per answer at 4096 allowance; the rehearsal adds a short evidence list, so the
  treatment is projected at CNY 3.2 to 4.0.

## Prediction

- **The rehearsal moves the pair in the paper's direction**: delta positive, at or above +1.5 pp
  (net at least +8 tasks) and exact McNemar p below 0.05; a gain above +5.8 pp is a surprise worth
  a replication note because it exceeds the R502 ceiling.
- **The gain sits on the read-side segment**, not on coverage: the class transition table moves at
  most a handful of tasks, the comprehension bucket (19 baseline misses) shrinks, and the coverage
  bucket (22 baseline misses) does not.
- **The refusal guard holds**: abstention losses do not exceed abstention gains, so
  `memoryOverturnsRefusal` stays false.
- **The price holds**: the treatment stays inside CNY 6.00 and 1,100 calls, detects the off-peak
  band, stops at `completed`, and replays clean from its stored replies.

## Decision rule (fixed before the run)

- **Claim** the rehearsal arm for this lane only if all of: exact two-sided McNemar p is below 0.05;
  delta is positive and at or above +1.5 pp; `abstentionLosses` does not exceed `abstentionGains`;
  treatment parse failures are at most 10; both records replay clean and stop at `completed`. On that
  outcome the product default for `longmemeval-s` moves to
  `cortex-notes-window-stem-time-budget48k-rehearsal` with the pair as its provenance.
- **Retire** the rehearsal otherwise: a p at or above 0.05, a delta below +1.5 pp, a failed refusal
  guard, or a parse-failure finding keeps `cortex-notes-window-stem-time-budget48k` as the default
  and records the measured delta as the read-side mechanism's price. A retire moves the next paid
  candidate to `write-fact-index` (R502 ceiling 4.4 pp, one extraction call per write unit).
- The class transition table is descriptive; a transition that contradicts the prediction (for
  example coverage losses with a positive delta) is reported as a mechanism mismatch, not suppressed.

## Refutation

- **If the baseline record fails its replay** (`--check` over stored replies) or its accuracy is not
  440/500, the round is recorded as an unreadable pair and claims nothing.
- **If the treatment stops at a ceiling** or fails its replay, the round is recorded as an incomplete
  dispatch.
- **If the treatment leaves more than 10 answers unparsed** (more than 2% of 500; baseline 1), the
  round is recorded as an answer-allowance finding — the rehearsal may have spent the 4096-token
  allowance on its scratchpad — and no claim is made even if the aggregate delta is positive.
- **If abstention losses exceed abstention gains**, the rehearsal is recorded as turning refusals
  into wrong answers and the claim is refused even if the aggregate delta is positive.
- **If the delta is positive but its exact two-sided McNemar p is at or above 0.05**, the mechanism
  is retired as unproven at n=500 rather than declared a trend.

## Amendment

None. The baseline is the committed R500 48k record rather than a fresh dispatch; that choice, its
cost saving and the same-prompt condition are part of the registration from the start, and the
treatment arm is dispatched fresh under the same fixture, model, judge and band as that record.
