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

## Neighbour-window and concise-answer records (R379)

- `poc-memory-lane-recall-r379.json` (39,443 bytes, sha256 `9c49b281e602`) is the offline evidence
  recall probe over all ten presets of `CORTEX_ARM_PRESETS` (the six R378 arms plus four R379 arms).
  New readings: LongMemEval-S `cortex-notes-stem-window` covers 5/6 tasks, 7/8 refs (0.8750) at
  3,151 mean pack chars; LoCoMo `cortex-notes-stem-window` covers 4/5 tasks, 4/6 refs (0.6667) at
  3,887 mean pack chars, the same coverage as `cortex-notes-session-stem` (14,200 mean pack chars)
  for 27% of the prompt. A pseudo-relevance second pass was measured on the probe and dropped: it
  kept LoCoMo at 4/5 and turned LongMemEval `a2f3aa27` from 2/2 to 1/2 covered evidence sessions.
- LoCoMo `cortex-notes-stem-window` (run 51013493065, plain answer style): 1/5 correct, mean F1
  0.2815, 5,946 prompt tokens (4,992 cached), CNY 0.0086. Mean F1 now exceeds the R376 transcript
  baseline 0.2696 without the transcript in the prompt.
- LoCoMo `cortex-notes-stem-concise` (run 51013494074): 1/5 correct, mean F1 0.2800, CNY 0.0144.
  The concise instruction alone moves q0 from 0.6667 to 1.0000 and q2 from 0 to 0.4000, but the
  model answers q1 with the literal "yesterday" and q3 with "Start this new chapter": an unresolved
  relative date and a hit whose question turn was retrieved without its answer turn.
- LoCoMo `cortex-notes-stem-window-concise` (run 51013498578): 3/5 correct, mean F1 0.6381, 6,081
  prompt tokens, CNY 0.0180. The window restores q3 (0.8571) and the concise style makes the
  adversarial q4 answer "Not mentioned" (1.0000), which the official category-5 scorer accepts.
- LoCoMo `cortex-memory-concise` (run 51013498709, transcript plus pack in the prompt): 3/5
  correct, mean F1 0.6286, 121,647 prompt tokens (120,704 cached), CNY 0.0151. The transcript
  control isolates the style: 0.6286 against the R377 `cortex-memory` 0.2786 at the same setting
  except the answer request.
- LongMemEval-S `cortex-notes-stem-window` (run 51013501968, judge): judge 4/6 (3 deterministic),
  6,008 prompt tokens, CNY 0.0259.
- LongMemEval-S `cortex-notes-stem-window-concise` (run 51013499337, judge): judge 3/6 (1
  deterministic), 5,867 prompt tokens, CNY 0.0202. The concise style helps the token-F1 lane and
  costs a judge point on this fixture (answer "Not mentioned" to a task whose answer the judge
  expects in words), so the style is a per-lane setting, never a global one.

All seven records replay byte for byte from the committed fixtures with no key and no store, and
run in `pnpm check`. Six paid runs cost CNY 0.1022 in total; they are fixture-sized mechanism
readings, not leaderboard cells.

## Extraction-time date resolution, per-lane defaults and records (R380)

- `poc-memory-lane-recall-r380.json` (51,055 bytes, sha256 `2ecd02ca468a`) is the offline evidence
  recall probe over all thirteen presets of `CORTEX_ARM_PRESETS` (the ten R379 arms plus three R380
  arms). The time-normalised arms keep the coverage of their unnormalised controls and add only the
  resolved dates: LongMemEval-S `cortex-notes-stem-window-time` covers 5/6 tasks, 7/8 refs (0.8750)
  at 3,158 mean pack chars, and `cortex-notes-session-stem-time` covers 6/6 tasks, 8/8 refs (1.0000)
  at 6,565 mean pack chars; LoCoMo `cortex-notes-stem-window-concise-time` covers 4/5 tasks, 4/6
  refs (0.6667) at 3,895 mean pack chars.
- LoCoMo `cortex-notes-stem-window-concise-time` (run 51023628461): 4/5 correct, mean official F1
  0.8381, 6,093 prompt tokens (1,024 cached), 611 completion tokens, CNY 0.0166. The extraction-time
  rewrite turns "yesterday" in D1:3 (session 8 May 2023) into "7 May 2023"; q1 answers "7 May 2023"
  for F1 1.0000, moving the arm from 0.6381 (3/5) in R379 to 0.8381 (4/5) and past every transcript
  reading on the fixture (R376 baseline 0.2696; R379 transcript-concise 0.6286).
- LongMemEval-S `cortex-notes-stem-window-time` (run 51023633989, judge): judge 4/6 (deterministic
  2/6), 6,178 prompt tokens (2,816 cached), CNY 0.0338. The date treatment leaves the window arm's
  judge score unchanged (R379 plain window 4/6) and loses one deterministic pass on `8077ef71`,
  whose answer names the 26-day span in prose the strict containment pre-check does not parse.
- LongMemEval-S `cortex-notes-session-stem-time` (run 51023637360, judge): judge 5/6 (deterministic
  3/6, against 2/6 for the R378 unnormalised session-stem arm at the same judge score), 10,944
  prompt tokens (7,680 cached), CNY 0.0317. It is the strongest notes-only judge reading at 1.3
  prompt tokens per question of the transcript arm it replaces and is the lane's default.
- `eval/manifests/memory-lane-defaults.json` is confirmed with one arm per lane (`longmemeval-s`:
  `cortex-notes-session-stem-time`, `locomo10`: `cortex-notes-stem-window-concise-time`), and the
  workflow's `memory_layer` input defaults to `auto`, which resolves through it.
- All four records replay byte for byte from the committed fixtures with no key and no store, and
  run in `pnpm check`. The three paid runs cost CNY 0.0821 in total (cumulative CNY 0.6199); they
  are fixture-sized mechanism readings (n = 6 / n = 5), not leaderboard cells.

## Judge and agent lane dispatch records (R381)

Four paid records from `lane-dispatch.yml` (deepseek-flash, empty-pack `no-memory-baseline` arm,
ceilings checked before every call, replayed offline before upload). Each record is
`microglia.lane-dispatch/1` with metric `lane-dispatch@ceiling-replay/1`, and each is replayed
byte for byte from its fixture with `pnpm eval:lane-dispatch -- --check --record <name>` in
`pnpm check`:

| lane | record (bytes, sha256) | run | ceiling calls / CNY | answered | correct | calls | prompt tokens (cached) | CNY |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| JudgeBench | `poc-lane-dispatch-judgebench-r381.json` (9,632; `57bcb44aa0f9`) | 51031238708 | 24 / 3 | 17/17 | 16/17 = 0.9412 | 17 | 17,015 (0) | 0.0749 |
| RM-Bench | `poc-lane-dispatch-rm-bench-r381.json` (48,482; `092a2d023a13`) | 51031239863 | 64 / 6 | 53/54 (1 blank) | 41/54 = 0.7593 | 54 | 44,868 (8,832) | 0.2189 |
| SWE-bench Pro V2 | `poc-lane-dispatch-swe-bench-pro-v2-r381.json` (3,482; `5318cd7d22e1`) | 51031250130 | 8 / 2 | 1/3 (2 blank) | 0/3 = 0 | 3 | 2,484 (0) | 0.0382 |
| tau2 interactive | `poc-lane-dispatch-tau2-interactive-r381.json` (3,737; `1ba9f9099092`) | 51031244572 | 8 / 2 | 4/4 | 0/4 = 0 | 4 | 846 (0) | 0.0209 |

- JudgeBench scores the parsed `(a)`/`(b)` choice against the official pair label on 17 pairs;
  RM-Bench scores the chosen-vs-rejected comparison across the 3x3 matrix of 6 chat rows (54
  cells); SWE-bench Pro V2 checks a unified diff structurally; tau2 checks required tool actions
  in order. Each record carries five limitation lines: fixture-sized reading, empty-pack baseline
  arm, peak-rate banded pricing at 7.2 CNY/USD, the character-level ceiling bound, and the lane's
  own scoring note.
- The two zero lanes are honest harness readings: the SWE replies are two blank answers (the
  endpoint's thinking consumed the 4,096-token allowance) and one DSML-style tool call instead of
  a diff; the tau2 replies each carry only a first `CALL` or a single `COMMUNICATE` turn, not the
  ordered sequence of actions.
- The four runs cost CNY 0.3529 in total; cumulative paid spend since R373 is CNY 0.9728
  (0.6199 + 0.3529). `poc-public-matrix-r381.json` projects the four records and the two R380
  memory-lane records as six lane arms, closing the six R324 gaps.

## Semantic retrieval records (R383)

Four paid records from `memory-lanes.yml` (deepseek-flash with the Zhipu `embedding-3`
embedder, ceilings checked before every chat call and before every embedding batch, replayed
offline before upload). Each record is `microglia.memory-lane-dispatch/1` and replays byte for
byte from its fixture with `pnpm eval:memory-lane-dispatch -- --check --record <name>` in
`pnpm check`. The committed records are the second batch, which caches statement vectors across
tasks inside one run:

| lane | arm | record (bytes, sha256) | run | score | deterministic | LLM prompt tokens (cached) | LLM CNY | embedding calls / inputs / tokens | embedding CNY |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LongMemEval-S | `cortex-notes-session-stem-time-hybrid` | `poc-memory-lane-hybrid-lme-r383.json` (49,636; `7178e24158ab`) | 51103985427 | 0.8333 (5/6 judge) | 4/6 | 10,726 (8,448) | 0.0158 | 12 / 14 / 10,073 | 0.0050 |
| LongMemEval-S | `cortex-notes-session-stem-time-dense` | `poc-memory-lane-dense-lme-r383.json` (51,118; `7cdfe8c69a7d`) | 51104002735 | 0.8333 (5/6 judge) | 3/6 | 10,995 (8,320) | 0.0137 | 12 / 14 / 10,073 | 0.0050 |
| LoCoMo | `cortex-notes-stem-window-concise-time-hybrid` | `poc-memory-lane-hybrid-locomo-r383.json` (28,643; `74171eb7b0ce`) | 51104008763 | F1 0.8381 (4/5) | 4/5 | 6,060 (4,992) | 0.0036 | 12 / 424 / 29,015 | 0.0145 |
| LoCoMo | `cortex-notes-stem-window-concise-time-dense` | `poc-memory-lane-dense-locomo-r383.json` (28,479; `bea93026c6f9`) | 51104022393 | F1 0.4286 (2/5) | 2/5 | 6,086 (4,608) | 0.0079 | 12 / 424 / 29,015 | 0.0145 |

- The two R380 lexical baselines score 0.8333 (5/6, 3/6 deterministic, CNY 0.0317) on
  LongMemEval-S and F1 0.8381 (4/5, CNY 0.0166) on LoCoMo. No semantic arm beat them; dense
  cosine alone fell to F1 0.4286 on LoCoMo, so the default manifest stays on the lexical arms
  and the four semantic arms are optional ablation arms.
- Embedding usage is priced at CNY 0.5 per million tokens in `cny` (7.2 CNY/USD for `usd`) and
  counted against the same cost ceiling; records without embedding calls omit the field.
- First batch (runs 51102500862, 51102508717, 51102520976, 51102533269) had no text cache: each
  LoCoMo run embedded 40 calls / 2,100 inputs / 144,823 tokens / CNY 0.0724. The cache cut that
  to 12 / 424 / 29,015 / CNY 0.0145 per run (about 80% fewer tokens); LongMemEval-S was
  unchanged because every question's history differs. Second batch cost CNY 0.0800, first batch
  CNY 0.1988, both CNY 0.2788; cumulative paid spend since R373 is CNY 1.2516 of the CNY 45 cap.

## Full-split fixtures (R384)

The six files above remain the committed fixture-sized excerpts used by offline gates. The
full official splits are built on demand by `pnpm eval:lane-full-fixtures` from the public
releases (`xiaowu0162/longmemeval-cleaned`, `snap-research/locomo`, `ScalerLab/JudgeBench`,
`THU-KEG/RM-Bench`, `ScaleAI/SWE-bench_Pro`, `sierra-research/tau2-bench`). The command writes
`longmemeval-full.json` (500 tasks), `locomo-full.json` (1,986), `judgebench-full.json` (620),
`rm-bench-full.json` (11,943), `swebench-pro-v2-full.json` (642) and `tau2-interactive-full.json`
(278), plus `manifest.json` (`microglia.full-fixtures/1`) with each file's byte count, sha256 and
parsed task count. Normalization rules, release sources and expected counts are pinned in
`packages/microglia/src/eval/lane-full-fixtures.ts`; a count mismatch fails the build. Full
fixtures are generated inside the paid workflow jobs and are not committed, so a full record
replays locally against the output directory of the command (`--fixture full --fixture-dir`).
