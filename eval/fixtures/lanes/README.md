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
