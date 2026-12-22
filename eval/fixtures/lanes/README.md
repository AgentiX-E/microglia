# Committed lane fixtures

These two files are real public samples committed so the LongMemEval-S and LoCoMo lane adapters
are tested against the official row shapes instead of synthetic rows. Neither is the full split:
a paid dispatch fetches the released dataset and passes it to the same parsers.

- `longmemeval-oracle-sample.json` (44,980 bytes, sha256 `dd921a64aaf59e71c66ffdefe6e3dc7cba0c7005dd5957963249d6cf4a80556f`)
  is a six-question excerpt of the LongMemEval oracle/cleaned release (`xiaowu0162/LongMemEval`,
  `huggingface.co/datasets/xiaowu0162/longmemeval-cleaned`), with one question of each official
  type. The copy read here comes from the public test fixture in `MystenLabs/walrus-memory`.
- `locomo-sample.json` (184,587 bytes, sha256 `309dcd141547620436aee37e469e3f73784b89e8a91ce1556bcfb42f34f5bf03`)
  is conversation `conv-26` (19 sessions, 419 turns, 5 questions across categories 1-5) from the
  ACL 2024 LoCoMo release (`snap-research/locomo`, `data/locomo10.json`). The copy read here comes
  from the public mirror in `wangyu-1999/PolyMemDB`.

Both files are read-only evidence. The readback command recomputes their sha256, counts, scorer
values and prompt checks from these bytes on every check.

## Judge lane fixtures (R374)

- `judgebench-sample.json` (54,736 bytes, sha256 `60d56da38ecaf4264b6fcfe930ec02e3c2753eb756a7015dd41e3aa6638e0e9f`)
  is 17 JudgeBench pairs — the first row of each of the 17 sources (LiveBench, LiveCodeBench and
  MMLU-Pro subjects) in `ScalerLab/JudgeBench`
  `data/dataset=judgebench,response_model=claude-3-5-sonnet-20240620.jsonl`, sorted by `pair_id`.
- `rm-bench-sample.json` (51,051 bytes, sha256 `29d64c9c60a92a6212e267355867ce609658123bcf44de6720763b67b46148de`)
  is the six lowest-id chat rows of `THU-KEG/RM-Bench` `data/chat_filtered.json`, each carrying
  three chosen and three rejected styles; the adapter flattens them to 54 pairwise cells.

Both are real public excerpts, not full splits. The lane command recomputes their sha256, counts,
prompt placement, verdict parsing and the chosen-win scoring from these bytes on every check.

## Agent lane fixtures (R375)

- `swebench-pro-v2-sample.json` (88,446 bytes, sha256 `d93d7d5a5eb6d85384ec76ee2add288e2f0df2b3d417006dabe6d592972b4544`)
  bundles the three official files of three SWE-bench Pro V2 instances from
  `scaleapi/SWE-bench_Pro-os` `v2/tasks/<instance>` (`instruction.md`, `task.toml`,
  `tests/config.json`), one each for NodeBB, ansible and element-web.
- `tau2-interactive-sample.json` (7,840 bytes, sha256 `c988f12ac32558ef35fc9f92900da956fa6394003d237da1df2454da17fb9737`)
  is the first four airline tasks of `sierra-research/tau2-bench`
  `data/tau2/domains/airline/tasks.json`, kept in the official task object shape.

Both are real public excerpts, not full splits. The lane command recomputes their sha256, counts,
prompt placement, reply parsing and structural checks from these bytes on every check.

## Dispatch records (R376)

- `poc-memory-lane-dispatch-r376-pilot.json` (5,444 bytes, sha256 `00be9ff3...`) is the first paid
  run of the lane harness (run 50976170688, answer allowance 200 tokens): 2 of 6 answers came back
  empty and 4 of 6 reached the allowance, so the record is kept as the pilot that set the fix.
- `poc-memory-lane-dispatch-r376.json` (9,888 bytes, sha256 `d41f6e4f...`) is the LongMemEval-S
  dispatch with the ported judge prompt at a 4096-token answer allowance (run 50977027368).
- `poc-memory-lane-dispatch-locomo-r376.json` (5,361 bytes, sha256 `126174e0...`) is the LoCoMo
  dispatch at the same allowance (run 50977032127).

Both final records replay byte for byte from the committed fixtures with no key present
(`pnpm eval:memory-lane-dispatch -- --check --record <name>`). The pilot predates the `generation`
field in the record schema, so it is kept as evidence of the allowance finding and not replayed by
the current check chain.

## Cortex memory arm records (R377)

- `poc-memory-lane-cortex-r377.json` (26,138 bytes, sha256 `ef922ed7c970`) is the LongMemEval-S
  dispatch of the `cortex-memory` arm with the ported judge prompt (run 50982491566): 6/6
  answered, judge 5/6, deterministic 3/6, 12 calls, CNY 0.0216; packs of 2 to 3 memories.
- `poc-memory-lane-cortex-locomo-r377.json` (15,766 bytes, sha256 `4f4851a292e7`) is the LoCoMo
  dispatch of the same arm (run 50982495842): 5/5 answered, mean official F1 0.2786, 5 calls,
  CNY 0.0108; packs of 8 memories each.

Both records store each item's rendered pack and ids, replay byte for byte from the committed
fixtures with no key and no store, and run in `pnpm check`. They are fixture-sized mechanism
readings against the R376 baseline records, not leaderboard cells.

## Retrieval probe and negative-effect records (R378)

- `poc-memory-lane-recall-r378.json` (23,920 bytes, sha256 `133888fada3e`) is the offline
  evidence-recall probe built from the two committed fixtures: for each lane it ingests the
  conversation at turn and session granularity into a cortex-backed store and measures whether
  the rendered pack contains each task's evidence turns. No model and no key are used.
  LongMemEval-S: turn/surface 4/6 tasks 6/8 refs (0.7500), turn/stem 5/6 7/8 (0.8750),
  session 6/6 8/8 (1.0000). LoCoMo: turn/surface 2/5 2/6 (0.3333), turn/stem 3/5 3/6 (0.5000),
  session/surface 3/5 3/6 (0.5000), session/stem 4/5 4/6 (0.6667).
- Four notes-only LoCoMo dispatches (`cortex-notes`, `cortex-notes-stem`, `cortex-notes-session`,
  `cortex-notes-session-stem`; runs 50992170918, 50992179126, 50992183436, 50992187872):
  the prompt carries the rendered notes and no conversation history. Official mean F1 is
  0.1195, 0.2370, 0.1873 and 0.2310, all below the R376 transcript baseline 0.2696; correct
  answers stay at 0 to 1 of 5. Costs are CNY 0.0310, 0.0137, 0.0518 and 0.0324.
- Three LongMemEval-S dispatches: notes-only `cortex-notes` and `cortex-notes-session-stem`
  (runs 50992155164, 50992162276) and transcript `cortex-memory-session` (run 50992166939).
  Judge is 4/6, 5/6 and 5/6 with 2, 2 and 3 deterministic passes, against the R377 transcript
  arm 5/6. Notes-only session+stem reaches the transcript judge score with 10,783 prompt tokens
  instead of 20,121 and CNY 0.0439 instead of 0.0605.
- The LoCoMo transcript `cortex-memory-session` record (run 50992192094) answers 5/5 with
  mean F1 0.2915 at CNY 0.0590 and 139,293 prompt tokens, the cost of keeping the full
  conversation history in the prompt.

All nine records replay byte for byte from the committed fixtures with no key and no store, and
run in `pnpm check`. They are fixture-sized mechanism readings of the negative effect of notes-only
evidence, not leaderboard cells.
