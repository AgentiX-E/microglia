"""Bank the winning transcripts of a training pass as experience, one entry per win.

The lane's published treatment is a bank of four LLM-distilled rules (`distill.py`, R426: +43.28 pp on
`deepseek-flash`). That bank is a *summary*: it keeps the sentences a critique kept and discards the episodes
they came from. This module builds the other half of the comparison — the **episodic** bank — out of the same
pass's recorded transcripts, with no model in the loop: every episode the pass won becomes one entry whose
text is the transcript verbatim, tagged with the task kind the game belongs to, so `agent.py --arm retrieved
--gate-kind` retrieves one winning example of the game's own kind per game (R430).

What it refuses, and why each refusal is a purchase saved rather than a preference:

* a shard whose summary says `transcripts: false` (a pass driven without `--record-transcripts` has no text
  to bank, and a partial bank would look like a complete one);
* a won episode with no trajectory (same defect one level down, per game);
* the same game in two shards (four fixed slices of 35 tile 140; an overlap would count one win twice);
* a pass with no wins at all (a bank of zero entries is the control wearing a treatment's name);
* a shard from another split or driven with a bank arm (the bank would hold experience from the section it is
  scored on, or from a pass that already read a bank — neither is an episode the control could have won);
* two entries where one transcript contains the other, via `distill.validate_bank`: the renderer numbers
  whatever it is given, so a duplicate would be paid for as two examples.

Cost: zero. No model is called; the input is the artefact a training pass already wrote.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import distill  # noqa: E402

SCHEMA = distill.SCHEMA
RENDER = "transcript"
REGISTRATION = "R430"
TRAIN_SPLIT = "eval_in_distribution"


class ExperienceError(ValueError):
    """A shard this module will not bank, carrying the sentence a reader needs to fix it."""


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _source_files(shards: "list[dict]", raw: "list[tuple[str, bytes]] | None") -> "list[dict]":
    if raw is not None:
        if len(raw) != len(shards):
            raise ExperienceError(f"{len(raw)} raw blobs for {len(shards)} shards: the sha list cannot line up")
        pairs = raw
    else:
        # Named by content rather than by position, so reading the same shards in another order produces the
        # same record and a diff between two builds is a diff about the bank.
        pairs = []
        for shard in shards:
            blob = json.dumps(shard, sort_keys=True).encode("utf-8")
            pairs.append((f"{_sha256(blob)[:12]}.json", blob))
    return sorted(({"name": name, "sha256": _sha256(blob)} for name, blob in pairs), key=lambda item: item["name"])


def build_bank(
    shards: "list[dict]",
    *,
    run: str = "",
    split: str = TRAIN_SPLIT,
    raw: "list[tuple[str, bytes]] | None" = None,
) -> dict:
    """One bank from the shards of one training pass, or a sentence saying why not."""
    if not shards:
        raise ExperienceError("no shards: a bank is built from the artefacts one pass wrote")
    models = set()
    episodes = 0
    won: "list[dict]" = []
    seen: "set[str]" = set()
    for position, shard in enumerate(shards, 1):
        summary = shard.get("summary") if isinstance(shard, dict) else None
        if not isinstance(summary, dict):
            raise ExperienceError(f"shard {position} carries no summary: it is not a pass artefact")
        if summary.get("transcripts") is not True:
            raise ExperienceError(
                f"shard {position} was driven without --record-transcripts (transcripts={summary.get('transcripts')!r}): "
                "there is no transcript to bank"
            )
        if summary.get("split") != split:
            raise ExperienceError(
                f"shard {position} was driven on split {summary.get('split')!r}, not {split!r}: a bank built "
                "from another section is not the experience this registration names"
            )
        if summary.get("arm") != "none":
            raise ExperienceError(
                f"shard {position} was driven with arm {summary.get('arm')!r}, not 'none': an episode won with a "
                "bank already in the prompt is not the control experience"
            )
        if summary.get("model"):
            models.add(str(summary["model"]))
        for episode in shard.get("episodes") or []:
            episodes += 1
            gamefile = episode.get("gamefile")
            kind = episode.get("task_kind")
            if not isinstance(gamefile, str) or not gamefile:
                raise ExperienceError(f"shard {position} has an episode without a gamefile")
            if not isinstance(kind, str) or kind not in distill.KINDS:
                raise ExperienceError(f"{gamefile} names task kind {kind!r}, which no game of this corpus has")
            if gamefile in seen:
                raise ExperienceError(f"duplicate gamefile {gamefile}: two shards or episodes carry the same game")
            seen.add(gamefile)
            if episode.get("won") is not True:
                continue
            text = episode.get("trajectory")
            if not isinstance(text, str) or not text.strip():
                raise ExperienceError(
                    f"{gamefile} was won without a trajectory: the pass recorded no transcript to bank"
                )
            won.append({"gamefile": gamefile, "kind": kind, "text": text.strip()})
    if not won:
        raise ExperienceError("no wins in this pass: a bank of zero entries is the control wearing a treatment's name")
    if len(models) > 1:
        raise ExperienceError(f"shards name more than one model ({sorted(models)}): one bank, one backbone")

    won.sort(key=lambda item: item["gamefile"])
    entries = [{"text": item["text"], "votes": 1, "kinds": [item["kind"]]} for item in won]
    by_kind: "dict[str, int]" = {}
    for item in won:
        by_kind[item["kind"]] = by_kind.get(item["kind"], 0) + 1
    chars = sum(len(entry["text"]) for entry in entries)
    payload = {
        "schema": SCHEMA,
        "render": RENDER,
        "source": {
            "kind": "episodic transcripts: one winning episode per entry, verbatim, tagged with the task kind it won",
            "registration": REGISTRATION,
            "train_split": split,
            "episodes": episodes,
            "won": len(won),
            "model": sorted(models)[0] if models else None,
            "train_run": run or None,
            "files": _source_files(shards, raw),
        },
        "entries": entries,
        "stats": {
            "by_kind": dict(sorted(by_kind.items())),
            "chars": chars,
            "mean_chars": round(chars / len(entries), 1),
        },
    }
    defects = distill.validate_bank(payload)
    if defects:
        raise ExperienceError("the bank would not pass the lane's own validator: " + "; ".join(defects))
    return payload


def main(argv: "list[str] | None" = None) -> int:
    parser = argparse.ArgumentParser(description="Bank a training pass's winning transcripts as experience")
    parser.add_argument("--input", action="append", required=True, help="a train-<shard>.json artefact (repeat)")
    parser.add_argument("--out", required=True, help="where to write the bank json")
    parser.add_argument("--run", default="", help="the workflow run id the shards came from, recorded in source")
    parser.add_argument("--split", default=TRAIN_SPLIT)
    arguments = parser.parse_args(argv)
    paths = [Path(path) for path in arguments.input]
    raw: "list[tuple[str, bytes]]" = []
    shards: "list[dict]" = []
    for path in paths:
        blob = path.read_bytes()
        raw.append((path.name, blob))
        shards.append(json.loads(blob.decode("utf-8")))
    try:
        bank = build_bank(shards, run=arguments.run, split=arguments.split, raw=raw)
    except ExperienceError as error:
        sys.stderr.write(f"refused: {error}\n")
        return 1
    target = Path(arguments.out)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(bank, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(
        f"[experience] episodes={bank['source']['episodes']} wins={bank['source']['won']} "
        f"entries={len(bank['entries'])} chars={bank['stats']['chars']} by_kind={bank['stats']['by_kind']}"
    )
    return 0


if __name__ == "__main__":  # pragma: no cover - the guard is exercised by running the script, not by import
    raise SystemExit(main())
