"""Distil a rule bank from successful trajectories, with the competitor's own critique prompt.

`agent.py` drives games; this file turns the ones that were **won** into the numbered list of rules that
`always-in` and `retrieved` carry. The production of that list is a mechanism in its own right, and it is
the part of the competitor most often left out of a reproduction: ExpeL's 19 points are not from *having*
rules, they are from how the rules were written, and a bank distilled by a different prompt is a different
treatment wearing the same arm's name.

**What is ported.** `agent/expel.py@LeapLabTHU/ExpeL` at blob `e41ec9a2` carries the whole chain:

* `create_rules` splits the successful trajectories into chunks of `success_critique_num` (8 in
  `configs/agent/expel.yaml`), calls the critique prompt once per chunk, and feeds the existing list back in
  so that later chunks can `AGREE`/`EDIT`/`REMOVE` earlier rules rather than only adding;
* `prompt_critique` builds two messages — the system line
  `You will be given successful tasks trials in which you were placed in a household environment and tasks
  to complete.` and the human template that ends with the operation format and the "list is full" suffix;
* `parse_rules` reads the four operations out of the reply, and `update_rules` applies them with the vote
  arithmetic that `packages/microglia/src/eval/rule-bank.ts` already ports for the TypeScript side.

This file is the same arithmetic in Python, because the ALFWorld lane runs in Python on a runner that has
`textworld` and no `node` guarantee. Two implementations of one arithmetic is a drift hazard, so the hazard
is handled rather than tolerated: `rule-op-vectors.json` beside this file is a shared contract, and both
`test_distill.py` and `packages/microglia/src/eval/__tests__/rule-bank-vectors.test.ts` read it. A port that starts
agreeing with itself and not with the other side fails two builds, not none.

**The one path the competitor uses that this file cannot.** ExpeL's first critique pass compares a
successful trial against *failed trials of the same task* — it needs several attempts per task, and both
splits give one (the audit record 34.213, AM.24). Only the success path (`all_success_existing_rules`) is
available here, so a bank built by this file is the competitor's extraction minus its contrast, and the
report says so where the number is reported rather than in a footnote.

**What it costs.** The critique calls, which is one call per chunk of eight: a 140-game training pass at the
measured 55% success rate is 77 wins, about ten calls. The trajectories themselves cost what the pass costs
(¥1.96 for `valid_seen` at the measured rate), and this file bills both, because a bank that is quoted at
"ten calls" is a bank whose training pass has been left out of the quote.

Exit codes are the report: 0 the bank was written, 1 the lane cannot report one.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import agent as driver  # noqa: E402  (the lane's own module: chat, bill, rate card)

SCHEMA = "microglia.alfworld-bank/1"
# The six task kinds the split publishes, read from the one table that decides them rather than copied: a bank
# tagged with a name no game can match is a rule that silently never fires, and `--gate-kind` would carry nothing
# without ever saying why.
KINDS = tuple(kind for _, kind in driver.TASK_KIND_PREFIXES)

# --------------------------------------------------------------------------------------------------
# The operation arithmetic
# --------------------------------------------------------------------------------------------------

# ExpeL's parse pattern, transliterated from `parse_rules`. The trailing label-eater
# `(?:[a-zA-Z\s\d]+: |)` strips a prefix such as `Rule 3: ` and cannot eat a sentence boundary because it
# excludes the period.
REPLY_SOURCE = r"((?:REMOVE|EDIT|ADD|AGREE)(?: \d+|)): (?:[a-zA-Z\s\d]+: |)(.*)"

# The words ExpeL refuses to see in rule text, tested as substrings rather than as tokens — which is the
# competitor's behaviour and the reason a rule containing `ADDITIONAL` is silently discarded.
BANNED = ("ADD", "AGREE", "EDIT")

ADD_VOTES = 2
OVERFLOW_MARGIN = 5
OVERFLOW_PENALTY = 3

IDENTITIES = ("substring", "exact", "tokens")


def parse_operations(reply: str) -> "list[dict]":
    """The rules a reply states, in the order it stated them.

    Three filters, all ExpeL's: an empty body, a body containing a banned word, and a body that does not
    end in a period (a truncation guard that also discards a legitimate rule written without a full stop).
    """
    operations: "list[dict]" = []
    for head, body in re.findall(REPLY_SOURCE, reply):
        text = body.strip()
        if text == "":
            continue
        if any(word in text for word in BANNED):
            continue
        if not text.endswith("."):
            continue
        parts = head.split(" ")
        kind = parts[0]
        number = None
        if len(parts) > 1 and parts[1].isdigit():
            number = int(parts[1])
        operations.append({"kind": kind, "number": number, "text": text})
    return operations


def normalize_tokens(text: str) -> str:
    """A rule's text reduced to the set of words it is made of, order discarded on purpose.

    `check the lamp first` and `first check the lamp` are the same instruction in a list that is rendered in
    bank order; what order carries is a constraint *within* a rule, and the extraction prompt asks for one
    imperative per line.
    """
    words = [word for word in re.split(r"[^a-z0-9]+", text.lower()) if word != ""]
    return " ".join(sorted(set(words)))


def same_rule(existing: str, incoming: str, identity: str) -> bool:
    """Whether an incoming rule is the same rule as an existing one, under one identity mode."""
    if identity == "exact":
        return existing == incoming
    if identity == "tokens":
        return normalize_tokens(existing) == normalize_tokens(incoming)
    # ExpeL's direction, kept: the *existing* rule has to be contained in the incoming text, so a rule
    # shortened into an extension of an existing one is a new rule and the reverse is invisible.
    return existing in incoming


def find_rule(bank: "list[dict]", text: str, identity: str) -> int:
    """The index of the first entry the text is judged to repeat, or -1. First match, as ExpeL takes."""
    for index, entry in enumerate(bank):
        if same_rule(entry["text"], text, identity):
            return index
    return -1


def merge_operations(
    bank: "list[dict]",
    operations: "list[dict]",
    identity: str = "substring",
    cap: "int | None" = None,
    overflow_penalty: int = OVERFLOW_PENALTY,
    overflow_margin: int = OVERFLOW_MARGIN,
) -> dict:
    """Apply one reply's operations to a bank, in ExpeL's order and with ExpeL's arithmetic.

    The resolve-then-apply split is the competitor's, and so is the pass that never deduplicates a reply
    against itself: two identical `ADD`s in one reply both land, because neither has arrived when the other
    is checked. A port that fixed that would be a different function from the one being controlled.
    """
    working = [dict(entry) for entry in bank]
    peak = len(working)
    applied = 0
    rejected = 0
    # Counted by kind because R164 registered a prediction about the ratio: a rule ends with a full stop, so a
    # substring identity test almost only fires on a verbatim restatement, and `EDIT` should therefore be nearly
    # unreachable. `applied` alone cannot confirm or refute that -- it is one number over four operations.
    by_kind = {"ADD": 0, "EDIT": 0, "AGREE": 0, "REMOVE": 0}
    resolved: "list[tuple[dict, int]]" = []

    for operation in operations:
        kind = operation["kind"]
        if kind == "ADD":
            if find_rule(working, operation["text"], identity) != -1:
                rejected += 1
                continue
            resolved.append((operation, -1))
            continue
        if kind == "EDIT":
            by_text = find_rule(working, operation["text"], identity)
            if by_text != -1:
                # An `EDIT` whose text already exists is an agreement written with the wrong verb.
                resolved.append(({**operation, "kind": "AGREE"}, by_text))
                continue
            named = -1 if operation["number"] is None else operation["number"] - 1
            # One deliberate divergence from the competitor, and it is a rejection rather than a rewrite:
            # ExpeL checks `rule_num > len(rules)` but not `rule_num < 1`, so `EDIT 0` reaches `rules[-1]`
            # — Python indexes from the end — and edits the last rule. Reproducing an out-of-bounds access
            # that happens to be legal in one language is not fidelity.
            if named < 0 or named >= len(working):
                rejected += 1
                continue
            resolved.append((operation, named))
            continue
        found = find_rule(working, operation["text"], identity)
        if found == -1:
            rejected += 1
            continue
        resolved.append((operation, found))

    for kind in ("REMOVE", "AGREE", "EDIT", "ADD"):
        for operation, index in resolved:
            if operation["kind"] != kind:
                continue
            by_kind[kind] += 1
            if kind == "ADD":
                working.append({"text": operation["text"], "votes": ADD_VOTES})
                applied += 1
                peak = max(peak, len(working))
                continue
            entry = working[index]
            applied += 1
            if kind == "REMOVE":
                full = cap is not None and cap + overflow_margin <= len(working)
                working[index] = {"text": entry["text"], "votes": entry["votes"] - (overflow_penalty if full else 1)}
                continue
            if kind == "AGREE":
                working[index] = {"text": entry["text"], "votes": entry["votes"] + 1}
                continue
            working[index] = {"text": operation["text"], "votes": entry["votes"] + 1}

    surviving = [entry for entry in working if entry["votes"] > 0]
    culled = len(working) - len(surviving)
    # Descending by votes, stable: two rules with equal support keep the order they entered in, which is
    # the order a reader compares two runs by.
    surviving.sort(key=lambda entry: entry["votes"], reverse=True)
    return {
        "bank": surviving,
        "rejected": rejected,
        "culled": culled,
        "peak": peak,
        "applied": applied,
        "by_kind": by_kind,
    }


def renderable(bank: "list[dict]", cap: "int | None") -> "list[dict]":
    """The rules a prompt would carry, which is where a cap that nothing enforces becomes visible."""
    return bank if cap is None else bank[:cap]


# --------------------------------------------------------------------------------------------------
# The bank a dispatch reads
# --------------------------------------------------------------------------------------------------


def validate_bank(payload: dict) -> "list[str]":
    """Every way a bank file can be wrong in a way no run reports as wrong.

    A bank is the one input to a paid dispatch that a person writes by hand, and its defects are all
    silent: `render_pack` numbers whatever it is given, `anchor` scores whatever words it finds, and the
    arm reports a win rate for the pack it actually built. So a bank with the same rule in it twice is
    not an error anywhere — it is a pack that pays the per-sentence price twice for one sentence and
    reports the result under the bank's name.

    Five defects, each of which this lane has been one edit away from shipping:

    * a **repeat** — two entries where one contains the other. `merge_operations` compares in ExpeL's
      direction (`existing in incoming`) because it streams one reply against a list that is still
      growing, and a rule that arrives *before* its longer restatement is invisible to that test; a
      stored bank has no arrival order, so the relation is symmetric here.
    * a **newline** — `render_pack` writes `f"{index}. {text}"`, so a second line is a line the model
      reads as part of the previous rule and numbering that no longer counts what it appears to count.
    * a **number of its own** — an entry starting `3. ` renders as `3. 3. …`, which is what a bank that
      was pasted out of a rendered prompt looks like.
    * **untrimmed** or **empty** text — the first changes the rendered length the price is computed
      from, the second renders an empty numbered line that the pack still pays for.
    * a **cap overflow** — more entries than the cap's own margin, which `always-in` would carry and
      `renderable` would truncate, so the arm's pack and the bank it names are different packs.

    Returns the defects rather than raising, because the caller has two: `main` refuses to write a bank
    that failed, and `test_banks.py` reports every defect in every bank in one run instead of the first.
    """
    defects: "list[str]" = []
    if payload.get("schema") != SCHEMA:
        defects.append(f"schema is {payload.get('schema')!r}, not {SCHEMA!r}")
    entries = payload.get("entries")
    if not isinstance(entries, list) or not entries:
        defects.append("entries is not a non-empty list")
        return defects

    texts: "list[str]" = []
    for position, entry in enumerate(entries, 1):
        if not isinstance(entry, dict) or not isinstance(entry.get("text"), str):
            defects.append(f"entry {position} is not a rule with a text")
            continue
        text = entry["text"]
        if not text.strip():
            defects.append(f"entry {position} is empty")
        elif text != text.strip():
            defects.append(f"entry {position} is untrimmed")
        if "\n" in text and payload.get("render") != "transcript":
            # A bank that holds a verbatim transcript says so (`"render": "transcript"`), and `render_pack` then
            # indents the continuation lines under one number. Without the flag a second line is a line the model
            # reads as part of the previous rule while the numbering no longer counts what it appears to count.
            defects.append(f"entry {position} spans more than one line")
        if re.match(r"\s*\d+\.\s", text):
            defects.append(f"entry {position} carries its own number")
        votes = entry.get("votes")
        if not isinstance(votes, int) or isinstance(votes, bool) or votes < 0:
            defects.append(f"entry {position} has votes {votes!r}")
        tags = entry.get("kinds")
        if tags is not None:
            if not isinstance(tags, list) or not tags or not all(isinstance(tag, str) for tag in tags):
                defects.append(f"entry {position} has kinds {tags!r}, which is not a non-empty list of names")
            else:
                unknown = sorted(set(tags) - set(KINDS))
                if unknown:
                    defects.append(f"entry {position} is tagged {unknown}, which no game can match")
        texts.append(text.strip().lower())

    for first in range(len(texts)):
        for second in range(first + 1, len(texts)):
            one, other = texts[first], texts[second]
            if one and other and (one in other or other in one):
                defects.append(f"entries {first + 1} and {second + 1} are one rule stored twice")

    cap = payload.get("cap")
    if isinstance(cap, int) and len(entries) > cap + OVERFLOW_MARGIN:
        defects.append(f"{len(entries)} entries exceed the cap of {cap} by more than {OVERFLOW_MARGIN}")
    return defects


def seed_bank(path: str) -> "tuple[list[dict], dict]":
    """The rules a contrast critique starts from, with the provenance a refined bank records for them.

    ExpeL's compare pass reads the current list as EXISTING RULES and returns operations that refine it: an
    empty list is the extraction pass (R440), a scored bank is the refinement pass (R441). The seed is held
    to `validate_bank`'s contract before a critique is paid for, because a seed a dispatch would refuse is a
    round that spends money on a bank that cannot be written. `text_chars` counts the rule text alone (the
    header and numbering a pack adds are `pack_chars` in the sweep, a different measure). Votes are required rather than defaulted: the
    refinement arithmetic reads them (`AGREE` adds one, `REMOVE` subtracts), so a seed without them is not
    the list either neighbour would produce.
    """
    source = Path(path)
    if not source.is_file():
        driver.fail(f"--seed-bank names {path}, which is not a file")
    raw = source.read_bytes()
    payload = json.loads(raw.decode("utf-8"))
    defects = validate_bank(payload)
    if defects:
        driver.fail(f"--seed-bank {path} is not a bank a dispatch could read: " + "; ".join(defects))
    entries: "list[dict]" = []
    for entry in payload["entries"]:
        seeded = {"text": entry["text"], "votes": entry["votes"]}
        if entry.get("kinds"):
            seeded["kinds"] = list(entry["kinds"])
        entries.append(seeded)
    info = {
        "bank": source.name,
        "entries": len(entries),
        "text_chars": sum(len(entry["text"]) for entry in renderable(entries, payload.get("cap"))),
        "sha256": hashlib.sha256(raw).hexdigest(),
    }
    return entries, info


def bank_length(payload: dict) -> int:
    """The rendered length of a bank's rules, header excluded, so a price can be quoted before a run.

    Excludes the header because the header is a constant of the template rather than of the bank: a
    figure that included it would make every compression look smaller than it is, which is the one
    comparison the current sweep is about.
    """
    return sum(len(entry.get("text", "")) for entry in payload.get("entries") or [])


# --------------------------------------------------------------------------------------------------
# The critique prompt
# --------------------------------------------------------------------------------------------------

# `prompts/alfworld.py@LeapLabTHU/ExpeL`, blob `2b2093ef`.
SYSTEM_CRITIQUE = (
    "You will be given successful tasks trials in which you were placed in a household environment and tasks "
    "to complete."
)

# `prompts/templates/human.py`, `FORMAT_RULES_OPERATION_TEMPLATE`, verbatim including the trailing space that
# the suffix below is concatenated onto.
OPERATION_FORMAT = (
    "<OPERATION> <RULE NUMBER>: <RULE>\n\n"
    "The available operations are: AGREE (if the existing rule is strongly relevant for the task), REMOVE (if "
    "one existing rule is contradictory or similar/duplicated to other existing rules), EDIT (if any existing "
    "rule is not general enough or can be enhanced, rewrite and improve it), ADD (add new rules that are very "
    "different from existing rules and relevant for other tasks). Each needs to CLOSELY follow their "
    "corresponding formatting below (any existing rule not edited, not agreed, nor removed is considered "
    "copied):\n\n"
    "AGREE <EXISTING RULE NUMBER>: <EXISTING RULE>\n"
    "REMOVE <EXISTING RULE NUMBER>: <EXISTING RULE>\n"
    "EDIT <EXISTING RULE NUMBER>: <NEW MODIFIED RULE>\n"
    "ADD <NEW RULE NUMBER>: <NEW RULE>\n\n"
    "Do not mention the trials in the rules because all the rules should be GENERALLY APPLICABLE. Each rule "
    "should be concise and easy to follow. Any operation can be used MULTIPLE times. Do at most 4 operations "
    "and each existing rule can only get a maximum of 1 operation. "
)

HUMAN_CRITIQUE = """{instruction}
Here are the trials:
{success_history}

Here are the EXISTING RULES:
{existing_rules}

By examining the successful trials, and the list of existing rules, you can perform the following operations: add, edit, remove, or agree so that the new list of rules are general and high level insights of the successful trials or proposed way of Thought so they can be used as helpful tips to different tasks in the future. Have an emphasis on tips that help the agent perform better Thought and Action. Follow the below format:

""" + OPERATION_FORMAT

CRITIQUE_SUFFIX_FULL = (
    "Focus on REMOVE rules first, and stop ADD rule unless the new rule is VERY insightful and different "
    "from EXISTING RULES. Below are the operations you do to the above list of EXISTING RULES:\n"
)
CRITIQUE_SUFFIX_NOT_FULL = "Below are the operations you do to the above list of EXISTING RULES:\n"

# `prompts/alfworld.py` (`SYSTEM_CRITIQUE_EXISTING_RULES_INSTRUCTION`) and
# `prompts/templates/human.py` (`human_critique_existing_rules_template`) at LeapLabTHU/ExpeL: the
# competitor's success/failure contrast, verbatim. ExpeL calls it once per (success, failed attempt) pair of
# the same task; our splits drive every game once, so `contrast_pairs` matches a failed game with a won game
# of the same task kind, and the deviation is registered beside the result rather than left implicit.
SYSTEM_CRITIQUE_COMPARE = (
    "You will be given two previous task trials in which you were placed in a household environment and a task "
    "to complete: one successful and one unsuccessful trial. You failed the trial because you reached the "
    "maximum allowed number of steps without completing the task."
)

HUMAN_CRITIQUE_COMPARE = """{instruction}
Here are the two previous trials to compare and critique:
TRIAL TASK:
{task}

SUCCESSFUL TRIAL:
{success_history}

FAILED TRIAL:
{fail_history}

Here are the EXISTING RULES:
{existing_rules}

By examining and contrasting to the successful trial, and the list of existing rules, you can perform the following operations: add, edit, remove, or agree so that the new list of rules are GENERAL and HIGH LEVEL critiques of the failed trial or proposed way of Thought so they can be used to avoid similar failures when encountered with different questions in the future. Have an emphasis on critiquing how to perform better Thought and Action. Follow the below format:

""" + OPERATION_FORMAT

COMPARE_PROMPT_SOURCE = "compare_existing_rules@LeapLabTHU/ExpeL:e41ec9a2"
TASK_LINE = re.compile(r"Your task is to:\s*(.+?)\.\s*(?:\n|$)")


def numbered(bank: "list[dict]") -> str:
    """The list as the prompt renders it: `1. rule` per line, and an empty string for an empty bank."""
    return "\n".join(f"{index}. {entry['text']}" for index, entry in enumerate(bank, 1))


def critique_messages(bank: "list[dict]", trials: str, cap: "int | None") -> "list[dict]":
    """The two messages of one critique call, in the competitor's order and with its suffix rule.

    The suffix is appended without a separator because the competitor appends it without one
    (`message.content + critique_summary_suffix`) and the format above ends in a space, so the concatenation
    reads as one sentence. A newline inserted here would be a prompt this file invented.
    """
    human = HUMAN_CRITIQUE.format(instruction="", success_history=trials, existing_rules=numbered(bank))
    full = cap is not None and cap <= len(bank)
    return [
        {"role": "system", "content": SYSTEM_CRITIQUE},
        {"role": "user", "content": human + (CRITIQUE_SUFFIX_FULL if full else CRITIQUE_SUFFIX_NOT_FULL)},
    ]


def compare_messages(
    bank: "list[dict]", task: str, success_history: str, fail_history: str, cap: "int | None"
) -> "list[dict]":
    """The two messages of one contrast critique: the competitor's compare template and its suffix rule."""
    human = HUMAN_CRITIQUE_COMPARE.format(
        instruction="",
        task=task,
        success_history=success_history,
        fail_history=fail_history,
        existing_rules=numbered(bank),
    )
    full = cap is not None and cap <= len(bank)
    return [
        {"role": "system", "content": SYSTEM_CRITIQUE_COMPARE},
        {"role": "user", "content": human + (CRITIQUE_SUFFIX_FULL if full else CRITIQUE_SUFFIX_NOT_FULL)},
    ]


# --------------------------------------------------------------------------------------------------
# The pass
# --------------------------------------------------------------------------------------------------


def successes(episode_files: "list[Path]") -> "list[dict]":
    """Every won episode in the given artefacts, deduplicated by game and sorted by it.

    Sorted rather than shuffled: the competitor divides its successes at random under a seed, which makes
    *which rules* a function of the seed. Here the order is the split's order, so a bank is reproducible from
    the artefacts alone — and the divergence is stated because grouping decides what each critique sees.
    """
    seen: "dict[str, dict]" = {}
    for path in episode_files:
        payload = json.loads(Path(path).read_text(encoding="utf-8"))
        for episode in payload.get("episodes", []):
            game = episode.get("gamefile")
            if not episode.get("won") or not isinstance(game, str):
                continue
            trajectory = episode.get("trajectory")
            if not isinstance(trajectory, str) or trajectory.strip() == "":
                driver.fail(
                    f"{game} was won but carries no trajectory: the pass was driven without "
                    "--record-transcripts, so there is nothing to distil from"
                )
            seen[game] = episode
    return [seen[game] for game in sorted(seen)]


def failures(episode_files: "list[Path]") -> "list[dict]":
    """Every game no artifact won, one deterministic failure per game, sorted by game.

    Union semantics: a game won in any artifact is not a failure, because the bank must contrast a failure
    with what actually solved the kind rather than with a trial that also failed. Files are read in sorted
    path order, so which attempt of a game that failed twice becomes the failure is reproducible.
    """
    games: "dict[str, dict]" = {}
    for path in sorted(episode_files, key=lambda item: str(item)):
        payload = json.loads(Path(path).read_text(encoding="utf-8"))
        for episode in payload.get("episodes", []):
            game = episode.get("gamefile")
            if not isinstance(game, str):
                continue
            record = games.setdefault(game, {"won": False, "failed": None})
            if episode.get("won"):
                record["won"] = True
            elif record["failed"] is None:
                record["failed"] = episode
    lost: "list[dict]" = []
    for game in sorted(games):
        record = games[game]
        if record["won"] or record["failed"] is None:
            continue
        episode = record["failed"]
        trajectory = episode.get("trajectory")
        if not isinstance(trajectory, str) or trajectory.strip() == "":
            driver.fail(
                f"{game} was not won and carries no trajectory: the pass was driven without "
                "--record-transcripts, so there is no failure to contrast against"
            )
        lost.append(episode)
    return lost


def task_of(episode: dict) -> str:
    """The task line the trajectory opens with, or the episode's kind when no line was recorded.

    ExpeL's compare prompt names the TRIAL TASK beside both trials; the task is the text after
    `Your task is to:`, which every ALFWorld trajectory carries in its first observation.
    """
    trajectory = episode.get("trajectory") or ""
    match = TASK_LINE.search(trajectory)
    if match:
        return match.group(1).strip()
    return str(episode.get("task_kind") or "task")


def contrast_pairs(won: "list[dict]", lost: "list[dict]") -> "list[dict]":
    """One (success, failure) pair per failed game, matched on task kind and cycled deterministically.

    The competitor contrasts two attempts at one task; a split with one attempt per game has no such pair,
    so the nearest available contrast is a failure and a win of the same task kind. Successes are sorted by
    game and cycled per kind, so the pairing is a function of the artifacts and not of a seed.
    """
    by_kind: "dict[str, list[dict]]" = {}
    for episode in sorted(won, key=lambda item: item["gamefile"]):
        kind = str(episode.get("task_kind") or driver.task_kind_of(episode["gamefile"]))
        by_kind.setdefault(kind, []).append(episode)
    pairs: "list[dict]" = []
    cursor: "dict[str, int]" = {}
    for episode in sorted(lost, key=lambda item: item["gamefile"]):
        kind = str(episode.get("task_kind") or driver.task_kind_of(episode["gamefile"]))
        candidates = by_kind.get(kind, [])
        if not candidates:
            driver.fail(
                f"the failed {kind} game {episode['gamefile']} has no won episode of its kind to contrast "
                "with: a contrast against another kind is a different prompt"
            )
        index = cursor.get(kind, 0)
        pairs.append(
            {
                "task": task_of(episode),
                "success": candidates[index % len(candidates)],
                "failure": episode,
                "kind": kind,
            }
        )
        cursor[kind] = index + 1
    return pairs


def sections(episode_files: "list[Path]") -> "str | None":
    """The corpus section the artefacts were driven from, refused when they disagree.

    A bank's provenance is not decoration: a bank distilled from `eval_in_distribution` and scored on it is a leak,
    and until this function existed nothing in the bank said which section it came from. The artefacts have
    carried `summary.split` since the sweep learned to name one (the audit record 34.251); this is the reader that turns it
    into a field a dispatch can refuse on, and it refuses a mixed union for the same reason `aggregate.py` does —
    a bank built from two sections is a function of neither.
    """
    found: "set[str]" = set()
    for path in episode_files:
        payload = json.loads(Path(path).read_text(encoding="utf-8"))
        section = (payload.get("summary") or {}).get("split")
        if section:
            found.add(section)
    if len(found) > 1:
        driver.fail(
            f"the artefacts mix corpus sections ({sorted(found)}): a bank distilled from two sections describes "
            "neither, and one of them may be the section it would be scored on"
        )
    return found.pop() if found else None


def tiled(episode_files: "list[Path]", expected: int) -> int:
    """How many distinct games the artefacts cover, refused when that is not the whole slice.

    A bank is a function of the games it was distilled from, and a bank built from three of four shards is a
    different treatment wearing the same name. Run `44685314225` is exactly that case: one shard died on a
    dropped connection and the other three completed, so the union of a later run with the surviving artefacts
    is legitimate *only* if the union is complete. This is the check that makes "complete" a fact rather than
    an assumption, and it costs nothing because the files are already read.
    """
    games = set()
    for path in episode_files:
        payload = json.loads(Path(path).read_text(encoding="utf-8"))
        for episode in payload.get("episodes", []):
            game = episode.get("gamefile")
            if isinstance(game, str):
                games.add(game)
    if expected and len(games) != expected:
        driver.fail(
            f"the artefacts cover {len(games)} games but the slice is {expected}: a bank distilled from a partial "
            "slice is a different treatment, so it is refused rather than reported beside a rate that assumes it"
        )
    return len(games)


def kept(episodes: "list[dict]", kinds: str) -> "list[dict]":
    """The episodes whose task kind is named by `kinds`, or all of them when it names none.

    The filter exists for one experiment: a bank distilled from `cool`+`heat` and scored on all six kinds has the
    same shape, header and length as the registered bank and a different vocabulary. Without it, the only control
    this lane can build for the *content* of a bank is a permutation of the bank itself, and a permutation keeps the
    words — which is the confound `44763220821` ran into when its placebo earned the treatment's delta.
    """
    if not kinds:
        return episodes
    named = [item.strip() for item in kinds.split(",") if item.strip()]
    published = sorted(kind for _, kind in driver.TASK_KIND_PREFIXES)
    unknown = sorted(set(named) - set(published))
    if unknown:
        driver.fail(f"--kinds names {unknown}; the split publishes {published}")
    chosen = [episode for episode in episodes if driver.task_kind_of(episode["gamefile"]) in named]
    if not chosen:
        driver.fail(f"no won episode belongs to {named}, so the bank would be distilled from nothing")
    return chosen


def chunks_of(items: "list[dict]", size: int) -> "list[list[dict]]":
    """Consecutive slices of `size`, which is the competitor's `success_critique_num`."""
    if size < 1:
        driver.fail(f"--critique-num wants a positive chunk size, got {size}")
    return [items[start : start + size] for start in range(0, len(items), size)]


def trials_text(chunk: "list[dict]") -> str:
    """The trials block: the competitor joins each task and its trajectory with a newline, then joins the
    trials with a blank line. Our trajectory already carries the task line, because that is where ALFWorld
    renders it in the first observation."""
    return "\n\n".join(episode["trajectory"].strip() for episode in chunk)


def build_bank(
    chunk_list: "list[list[dict]]",
    cap: "int",
    model: str,
    api_key: str,
    timeout: float,
    identity: str = "substring",
    trace: int = 0,
    chat_fn=None,
) -> dict:
    """Run one critique per chunk, feeding the list back in, and report what each reply did to it."""
    caller = chat_fn or driver.chat
    bank: "list[dict]" = []
    stats = {
        "applied": 0,
        "rejected": 0,
        "culled": 0,
        "peak": 0,
        "empty_replies": 0,
        "operations": 0,
        "retries": 0,
        "by_kind": {"ADD": 0, "EDIT": 0, "AGREE": 0, "REMOVE": 0},
    }
    usage = {"prompt_tokens": 0, "completion_tokens": 0, "cache_hit_tokens": 0, "cache_miss_tokens": 0}
    calls = 0
    for index, chunk in enumerate(chunk_list, 1):
        messages = critique_messages(bank, trials_text(chunk), cap)
        # Three values, because `driver.chat` returns the retry count beside the reply. The count is summed here for
        # the same reason it is summed in a pass: a bank distilled across a provider incident is a bank whose cost
        # has a caveat, and this is the only place that knows it happened.
        reply, reported, retried = caller(messages, model, api_key, timeout)
        calls += 1
        stats["retries"] += retried
        for key, value in driver.usage_numbers(reported).items():
            usage[key] += value
        operations = parse_operations(reply)
        if not operations:
            # A reply that states no operation is not an error -- the model may judge the list complete --
            # but a bank built from ten of them is a bank nobody wrote.
            stats["empty_replies"] += 1
        if trace and index <= trace:
            print(f"  [critique {index}/{len(chunk_list)}] {len(operations)} operation(s); reply {reply[:200]!r}")
        report = merge_operations(bank, operations, identity=identity, cap=cap)
        bank = report["bank"]
        stats["operations"] += len(operations)
        for key in ("applied", "rejected", "culled"):
            stats[key] += report[key]
        for kind, count in report["by_kind"].items():
            stats["by_kind"][kind] += count
        stats["peak"] = max(stats["peak"], report["peak"])
    return {"bank": bank, "stats": stats, "usage": usage, "calls": calls}


def build_contrast_bank(
    pairs: "list[dict]",
    cap: "int",
    model: str,
    api_key: str,
    timeout: float,
    identity: str = "substring",
    trace: int = 0,
    chat_fn=None,
    seed: "list[dict] | None" = None,
) -> dict:
    """One compare critique per pair, feeding the list back in, and report what each reply did to it.

    `seed` starts the list at an existing bank (the refinement pass); empty starts it at nothing (the
    extraction pass R440 ran). The peak is measured from the seed, because a list that begins at six rules
    has already spent six of the cap.
    """
    caller = chat_fn or driver.chat
    bank: "list[dict]" = [dict(entry) for entry in (seed or [])]
    stats = {
        "applied": 0,
        "rejected": 0,
        "culled": 0,
        "peak": len(bank),
        "empty_replies": 0,
        "operations": 0,
        "retries": 0,
        "by_kind": {"ADD": 0, "EDIT": 0, "AGREE": 0, "REMOVE": 0},
    }
    usage = {"prompt_tokens": 0, "completion_tokens": 0, "cache_hit_tokens": 0, "cache_miss_tokens": 0}
    calls = 0
    for index, pair in enumerate(pairs, 1):
        messages = compare_messages(
            bank,
            pair["task"],
            pair["success"]["trajectory"].strip(),
            pair["failure"]["trajectory"].strip(),
            cap,
        )
        reply, reported, retried = caller(messages, model, api_key, timeout)
        calls += 1
        stats["retries"] += retried
        for key, value in driver.usage_numbers(reported).items():
            usage[key] += value
        operations = parse_operations(reply)
        if not operations:
            stats["empty_replies"] += 1
        if trace and index <= trace:
            print(f"  [contrast {index}/{len(pairs)}] {len(operations)} operation(s); reply {reply[:200]!r}")
        report = merge_operations(bank, operations, identity=identity, cap=cap)
        bank = report["bank"]
        stats["operations"] += len(operations)
        for key in ("applied", "rejected", "culled"):
            stats[key] += report[key]
        for kind, count in report["by_kind"].items():
            stats["by_kind"][kind] += count
        stats["peak"] = max(stats["peak"], report["peak"])
    return {"bank": bank, "stats": stats, "usage": usage, "calls": calls}


def main() -> int:
    parser = argparse.ArgumentParser(description="Distil a rule bank from won ALFWorld episodes")
    parser.add_argument("--episodes", nargs="+", required=True, help="arm json files to read trajectories from")
    parser.add_argument("--out", default=str(HERE / "bank.json"))
    parser.add_argument("--cap", type=int, default=20, help="the competitor's max_num_rules")
    parser.add_argument("--critique-num", type=int, default=8, help="the competitor's success_critique_num")
    parser.add_argument("--identity", choices=IDENTITIES, default="substring", help="the competitor's rule identity")
    parser.add_argument("--model", default=driver.DEFAULT_MODEL)
    parser.add_argument("--timeout", type=float, default=180.0)
    parser.add_argument("--trace", type=int, default=0)
    parser.add_argument(
        "--kinds",
        default="",
        help="comma separated task kinds to distil from (put, clean, heat, cool, examine, puttwo); empty uses all",
    )
    parser.add_argument(
        "--expect-games",
        type=int,
        default=0,
        help="the training slice's size; a union of artefacts that does not tile it is refused (0 skips the check)",
    )
    parser.add_argument(
        "--contrast",
        action="store_true",
        help="distil from success/failure contrasts with the competitor's compare prompt instead of successes alone",
    )
    parser.add_argument(
        "--seed-bank",
        default="",
        help="a bank the contrast pass refines as EXISTING RULES instead of writing the list from scratch (needs --contrast)",
    )
    arguments = parser.parse_args()

    api_key = os.environ.get("DEEPSEEK_API_KEY", "").strip()
    if api_key == "":
        driver.fail("distillation needs DEEPSEEK_API_KEY; there is no offline bank")
    if arguments.seed_bank and not arguments.contrast:
        driver.fail("--seed-bank seeds the contrast critique, so it needs --contrast")

    files = [Path(path) for path in arguments.episodes]
    covered = tiled(files, arguments.expect_games)
    won = kept(successes(files), arguments.kinds)
    if not won:
        driver.fail("no won episode carried a trajectory, so there is nothing to distil from")

    contrast: "dict | None" = None
    seed_info: "dict | None" = None
    if arguments.contrast:
        seed_entries: "list[dict]" = []
        if arguments.seed_bank:
            seed_entries, seed_info = seed_bank(arguments.seed_bank)
        lost = failures(files)
        if arguments.kinds:
            named = [item.strip() for item in arguments.kinds.split(",") if item.strip()]
            lost = [episode for episode in lost if driver.task_kind_of(episode["gamefile"]) in named]
        if not lost:
            driver.fail("no failed episode carried a trajectory, so there is no contrast to critique")
        pairs = contrast_pairs(won, lost)
        contrast = {"failures": len(lost), "successes": len(won), "pairs": len(pairs)}
        print(
            f"distilling from {len(pairs)} success/failure contrast(s) over {len(won)} won and {len(lost)} failed "
            f"episodes of {covered}, cap {arguments.cap}, identity {arguments.identity}"
        )
        if seed_info:
            print(
                f"seeding the critique with {seed_info['entries']} rule(s) / {seed_info['text_chars']} text "
                f"char(s) from {seed_info['bank']}"
            )
        began = time.monotonic()
        result = build_contrast_bank(
            pairs,
            arguments.cap,
            arguments.model,
            api_key,
            arguments.timeout,
            arguments.identity,
            arguments.trace,
            seed=seed_entries,
        )
        elapsed = time.monotonic() - began
    else:
        chunk_list = chunks_of(won, arguments.critique_num)
        print(
            f"distilling from {len(won)} won episodes of {covered} driven in {len(chunk_list)} critique(s) of up to "
            f"{arguments.critique_num}, cap {arguments.cap}, identity {arguments.identity}"
        )
        began = time.monotonic()
        result = build_bank(
            chunk_list,
            arguments.cap,
            arguments.model,
            api_key,
            arguments.timeout,
            arguments.identity,
            arguments.trace,
        )
        elapsed = time.monotonic() - began

    if not result["bank"]:
        driver.fail("every critique replied without an operation the parser accepts, so the bank is empty")
    if result["stats"]["peak"] > arguments.cap + OVERFLOW_MARGIN:
        # The cap is soft in the competitor and it is checked here for the same reason the arm reports
        # `pack_entries`: a bank that drifted past the margin is a fourth arm nobody registered.
        driver.fail(f"the bank peaked at {result['stats']['peak']} entries, past the cap's own margin")

    card = driver.load_rate_card()
    bill = driver.bill_of(
        card,
        result["usage"]["prompt_tokens"],
        result["usage"]["cache_hit_tokens"],
        result["usage"]["completion_tokens"],
        model=arguments.model,
    )
    payload = {
        "schema": SCHEMA,
        "entries": result["bank"],
        "cap": arguments.cap,
        "identity": arguments.identity,
        "source": {
            "episodes": contrast["successes"] if contrast else len(won),
            "chunks": contrast["pairs"] if contrast else len(chunk_list),
            "critique_num": arguments.critique_num,
            "kinds": sorted(item.strip() for item in arguments.kinds.split(",") if item.strip()) or None,
            # Which section the trajectories came from. `None` for an artefact written before the field, and
            # `check-split-sizes.py`'s siblings refuse to score such a bank on a named section rather than guess.
            "train_split": sections(files),
            "model": arguments.model,
            "prompt": COMPARE_PROMPT_SOURCE if contrast else "all_success_existing_rules@LeapLabTHU/ExpeL:e41ec9a2",
        },
        "stats": result["stats"],
        "usage": result["usage"],
        "calls": result["calls"],
        "bill": bill,
        "elapsed_s": round(elapsed, 1),
    }
    # Refused here rather than discovered by the next dispatch: a bank is quoted at its own length and
    # its own entry count, and a bank that fails this check would spend a run's money reporting a win
    # rate for a pack nobody registered.
    if contrast:
        payload["source"].update(
            {
                "mode": (
                    "kind-matched success/failure contrast seeded with an existing bank"
                    if seed_info
                    else "kind-matched success/failure contrast"
                ),
                "failures": contrast["failures"],
                "successes": contrast["successes"],
                "pairs": contrast["pairs"],
            }
        )
        if seed_info:
            payload["source"]["seed"] = seed_info
    defects = validate_bank(payload)
    if defects:
        driver.fail("the bank this run wrote is not one a dispatch could read: " + "; ".join(defects))
    Path(arguments.out).write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")

    print("")
    print(f"bank: {len(result['bank'])} rule(s) from {result['calls']} critique call(s)")
    print(f"  rendered       {len(renderable(result['bank'], arguments.cap))} within the cap")
    print(f"  operations     {result['stats']['operations']} parsed, {result['stats']['applied']} applied, "
          f"{result['stats']['rejected']} rejected, {result['stats']['culled']} culled")
    print(f"  retried        {result['stats']['retries']} call(s)")
    print(f"  bill           ${bill['usd']} ({bill['band']}); other band ${bill['usd_in_other_band']}")
    print(f"  written        {arguments.out}")
    print("PASS the bank was built from the trajectories it was given")
    return 0


if __name__ == "__main__":
    sys.exit(main())

