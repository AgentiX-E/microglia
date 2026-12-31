---
id: R505-longmemeval-write-index-feasibility
step: R505
opened: 2027-01-01
arms: cortex-notes-window-stem-time-budget48k
sample: 500
gates: ceilingRespected,planComplete,judgeComplete,promptsHashed
---

# R505 — what does a write-side fact index cost, and does any extraction granularity fit the arm's ceiling? A zero-call LongMemEval-S pricing ledger

**Registered** 2027-01-01 against the released LongMemEval-S fixture (sha256 `fbad039f…`), the
committed R502 residual ledger fixture
(`eval/fixtures/longmemeval-residual-ledger.json`, sha256 `c693c0a6…`) and the committed
deepseek-flash row of the rate card. Zero calls, CNY 0.

## The claim under test

R502 named three mechanism candidates on the claimed 48k arm: read-side rehearsal (ceiling 5.8 pp),
write-side fact index (22 coverage misses, ceiling 4.4 pp) and abstention policy (ceiling 1.8 pp).
R503 retired the rehearsal (423/500 against 440/500, net −17, p = 0.003327; 13 unparseable replies
and 17 replies against the 4,096-token cap). R504 closed the deterministic write-unit levers at the
same 48k budget (best projected +0.06 pp, net `full` 0). That leaves the write-side fact index as
the largest untested mechanism, and its honest form pays one model call per write unit.

Before building an ingestion pipeline that calls a model, the price can be measured exactly, because
the lane's write units are deterministic: **with the committed intake over the released 500 tasks,
what does one extraction call per write unit cost at each granularity, and does any granularity fit
the CNY 6 arm ceiling — or does a pilot on the 22 targeted coverage misses fit instead?**

## What is measured (zero calls, CNY 0)

**Write population.** For each of the lane's three granularities, `laneChunkItems(task,
granularity, time=true, windowChars=1600)` over all 500 tasks counts the units and the characters
of their statements; the same count is restricted to the 22 tasks the R502 ledger marks as coverage
misses (wrong answer whose treatment class is `truncated`, `unretGold`, `unretOther` or `numeric`):

1. `turn` — one note per turn;
2. `window` — 1,600-character windows, the unit the claimed 48k arm ingests at;
3. `session` — one note per session.

**Bill per granularity.** One extraction call per write unit, priced at the off-peak row of the
committed deepseek-flash rate card (`miss` and `out` bands, fixed 7.2 conversion):

- prompt tokens = ceil(characters / 4) + 120 tokens of instruction per call;
- output tokens = 256 tokens of extracted fact list per call;
- total USD and CNY, and the input-only floor (output tokens excluded) beside it;
- the same bill for the 22-task targeted subset.

All three numbers are planning floors with fixed constants, not a tokenizer's count: the record
reports the input floor separately so the part that no extractor can avoid stays visible.

**Decision figures.** Multiple of the CNY 6 arm ceiling, CNY per accuracy point at the R502 4.4 pp
ceiling, CNY per task, and whether the full 500-task arm and the 22-task pilot each fit the CN¥ 6
ceiling.

## Prediction

- **The full-population index does not fit the arm ceiling at any granularity**: even the cheapest
  granularity's input-only floor exceeds CNY 6, because every granularity reads the same roughly
  256 million characters of haystack text.
- **Session granularity is the cheapest**: coarser units cut the per-call instruction and output
  allowance almost ten-fold against windows (about 24 thousand calls against about 192 thousand).
- **The targeted 22-task pilot fits the CNY 6 ceiling at session granularity**: it reads about
  one twenty-second of the haystack text with about one thousand calls.
- **The lever is the haystack, not the call count**: batching windows or shrinking windows moves the
  call overhead but leaves the input floor roughly unchanged, so the full-population price cannot be
  reduced into the ceiling by unit choice.
- **No paid arm is dispatched by this round** (`dispatchRecommended = false`), and the record
  recommends only a targeted mechanism pilot as R506.

## Decision rule (fixed before the record is built)

- A granularity is **affordable for the full arm** iff its full-population CNY is at most the CNY 6
  arm ceiling; a granularity is **pilotable** iff its 22-task subset CNY is at most the CNY 6 pilot
  ceiling.
- The record names the cheapest granularity (lowest full-population CNY, then fewest units, then
  registration order) and sets `pilotRecommended` true iff the full arm does not fit the ceiling
  **and** the cheapest granularity's targeted pilot fits it.
- If `pilotRecommended` is true, the next round (R506) registers a targeted mechanism pilot on the
  22 coverage-miss tasks at that granularity with its own ceiling, and the full 500-task pair is
  registered only after a pilot projects at least +1.5 pp on those tasks.
- If no pilot fits, no write-side index is bought on this lane at any scale within the approved
  ceilings, and the record says so.
- The ledger never authorises a purchase: `dispatchRecommended` is always false.

## Refutation

- **Not an accuracy record**: if any figure here is quoted as an accuracy, a leaderboard cell or a
  measured delta, the round is refuted; every CNY figure is a rate-card price of a planning bill.
- **Unit counts**: if replaying `laneChunkItems` over the released fixture does not reproduce the
  committed claimed arm's 1,600-character window units, the population is not the lane's write
  population and every price in this record is refuted.
- **Prediction falsified**: if any granularity's full-population CNY fits the CNY 6 ceiling, the
  claim that a full write-side index is out of budget is false and the decision rule buys the pilot
  or pair it names.
- **Cheapest granularity**: if session granularity is not the cheapest full-population bill, the
  prediction about per-call overhead is false and the record says which granularity is cheapest.
