---
pretty_name: microglia LongMemEval-S derived task metadata
license: mit
language:
- en
tags:
- agent-memory
- long-horizon-memory
- evaluation
size_categories:
- n<1K
---

# microglia LongMemEval-S derived task metadata

Derived task metadata for the 500-task LongMemEval-S split: for each official question, its
`question_id`, its `question_type` and its official `answer_session_ids`. No conversation text,
no answer string and no model output is redistributed here; the upstream release is named below and
stays the source of truth.

## Upstream

- Dataset: xiaowu0162/LongMemEval (cleaned release, LongMemEval-S)
- Release: huggingface.co/datasets/xiaowu0162/longmemeval-cleaned, LongMemEval-S slice
- Full fixture sha256 read by `--derive`: `fbad039f9f0d0a80e5661d4cf813ba75df67e4e910aee270d3fe50b955967211`
- Tasks: 500

## Columns

| column | type | meaning |
| --- | --- | --- |
| `id` | string | official `question_id` |
| `type` | string | official `question_type` |
| `answerSessions` | list<string> | official `answer_session_ids` (formatted as `(<id>)` markers in a rendered pack) |

## Question types

| type | tasks |
| --- | ---: |
| `knowledge-update` | 78 |
| `multi-session` | 133 |
| `single-session-assistant` | 56 |
| `single-session-preference` | 30 |
| `single-session-user` | 70 |
| `temporal-reasoning` | 133 |

## Recompute

The fixture `eval/fixtures/longmemeval-read-admission.json` is derived from the upstream release,
never hand-edited. Rebuild it with:

```bash
pnpm eval:lane-full-fixtures -- --lanes longmemeval-s --out-dir /tmp/lme-full
pnpm eval:longmemeval-read-admission -- --derive --full-fixture /tmp/lme-full/longmemeval-full.json
```

## Committed arms that read these tasks

The arms below were scored on this split by the microglia memory-lane harness. They are listed as a
harness record, not as a leaderboard entry: `officialSubmission` is false and no memory gain is
claimed (the pre-registered R486 contrast was null).

| arm id | memory layer | correct/tasks | accuracy pp | CNY |
| --- | --- | ---: | ---: | ---: |
| `r391-window` | `cortex-notes-window-stem-time` | 386/500 | 77.2 | 2.4588 |
| `r394-hybrid` | `cortex-notes-window-stem-time-hybrid-pre32` | 396/500 | 79.2 | 2.4725 |
| `r395-polarity` | `cortex-notes-window-stem-time-polarity` | 401/500 | 80.2 | 2.8649 |
| `r397-tail` | `cortex-notes-window-stem-time-polarity-tail` | 394/500 | 78.8 | 1.1318 |
| `r407-hybrid-polarity` | `cortex-notes-window-stem-time-hybrid-pre32-polarity` | 401/500 | 80.2 | 2.4869 |
| `r410-validity` | `cortex-notes-window-stem-time-polarity-validity` | 394/500 | 78.8 | 2.9484 |
| `r486-window` | `cortex-notes-window-stem-time` | 394/500 | 78.8 | 2.1665 |
| `r486-polarity` | `cortex-notes-window-stem-time-polarity` | 393/500 | 78.6 | 2.515 |
