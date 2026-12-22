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
