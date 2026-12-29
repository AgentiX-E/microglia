#!/usr/bin/env python3
"""R228 — bind the item to the read, not to the words.

Three anchors have been measured and closed. R223 asked whether the *request* declares enough to settle an item, and
found 385 cut points at -2.81σ. R225 asked whether what the episode *reveals* does, and found 565 cut points at
+1.04σ with the chosen one reversing sign on the confirmation half. R227 asked whether the request *names the record*
a receipt touches, and found 54.0% against a bar of 0.75 — the misses being 13 predicate asks over sets and 6 bookings
whose object the policy chooses.

This round tests the anchor those three failures point at: **the record the episode read**. In τ² a write is always
preceded by a read of the record it touches, because the identifiers are not in the request. So the board becomes

    an item is a record the episode opened, carrying what the read returned
    it is settled by a successful write that touches it, whatever family that write is in
    a write no read reached is `unrequested`, which is the failure τ² itself charges for

and the claim is that a board built this way cannot miss a discharge. That claim is *definitionally* true when the
record was read, which is why the round's bar is not coverage alone: a rule that can only pass by construction is not a
bar. The cost side of the trade is measured on the same artefact and on the same episodes:

    coverage        of the writes the evaluator required **and** the episode performed, how many did the board
                    credit — per write, then rolled up to episodes
    unaccounted     writes that happened and that the board credited to nothing: the read rule is wider, so this is
                    the number that can kill it
    overCredit      credited calls the evaluator did not require. This is the harm channel R213 measured at 8.5%: a
                    board that says "done" about work nobody graded is the block lying in the direction that costs
                    task success. It is a proxy — the graded set is not the user's set — and is reported as
                    "outside the graded set" rather than "unasked"
    openUnneeded    items the board still shows as open that no required write needs

## Two scopes, both declared before the reading

    strict   a record is open when a read returned **its contents** (`get_order_details`, `get_user_details`) or a
             lookup returned **its identity** (`find_user_id_*`)
    loose    …plus every order id merely *listed* inside a user record

`strict` is the product-meaningful rule — a working memory shows what the agent looked at — and it is the one the bar
is written over. `loose` is reported as the upper bound of generosity, because `get_user_details` returns the user's
whole order list and a rule that counted those as items would open five items for a task that needs one.

## Where the ground truth comes from, and what it is not

Both boards are replayed from R218b's artefact: 456 episodes of a paid grid, with the transcripts, the calls, and the
evaluator's own action list. Nothing here is a model call. `required` is `evaluation_criteria.actions` restricted to
the write families, and a performed write is **discharged** when it matches a required write one-to-one on family and
record — one-to-one because a second cancel of the same order is not a second piece of required work.

The control grid is the primary reading because the block was absent from its prompts, so a replay of a board over it
cannot be scoring its own content. `front.json` is the replication, and a reading that only holds on one of them is a
reading about a grid.

Run: `python3 eval/tools/read_anchor.py --self-test`
     `python3 eval/tools/read_anchor.py --document /path/control.json --json`
     `python3 eval/tools/read_anchor.py --document /path/control.json --replicate /path/front.json`
"""
from __future__ import annotations

import argparse
import bisect
import collections
import json
import os
import re
import sys

#: Records a read **opens**: the tool, the kind of record, and the argument that names it.
#:
#: Two kinds and no more, because two kinds is what the retail domain has: an order is the unit every graded write
#: touches, and a user is the unit `modify_user_address` touches. Products are read constantly and written never, so
#: making them items would open four items for a task that needs one — the open tax that would make the board noise.
OPENS = {
    "get_order_details": ("order", "order_id"),
    "get_user_details": ("user", "user_id"),
}

#: Reads whose **result** is a record's identity rather than its contents. The agent authenticates through one of
#: these, so the record it names is one the episode holds even though nothing was returned but an id.
LOOKUPS = {
    "find_user_id_by_name_zip": "user",
    "find_user_id_by_email": "user",
}

#: Reads that open nothing. Enumerated rather than left implicit: a tool this module has never heard of is a tool the
#: rule forgot, and `ledger` reports it instead of quietly treating it as a non-read.
OPENS_NOTHING = frozenset({"get_product_details", "get_item_details", "list_all_product_types", "calculate"})

#: An order's identity in a result. τ² codes orders `#W` and seven digits, and the field is the only place a result
#: spells one, so the pattern is read off the corpus rather than guessed at.
ORDER = re.compile(r"#[A-Z]\d{6,}")

#: R229's soundness bar: the share of an ask board's ticks that a graded write back. Registered at 0.90 before the
#: reading, and it is a constant so the number a reading was judged against is not a local in a function.
SOUNDNESS = 0.90

#: A user's identity, as a lookup returns it: `first_last_1234`. Anchored, because `credit_card_9513926` is a payment
#: method and is also a lower-case word with digits after it.
USER = re.compile(r"^[a-z][a-z_]*_\d{4}$")

#: R230's admission test, and it is one character. A turn that answers a question is a value filling a slot the agent
#: asked for; a turn that follows a statement or a tool call is the user volunteering. Nothing about the domain, no cue
#: list, no model call — which is the point: the round asks whether **turn structure** carries the distinction, so the
#: test must not be able to smuggle in a second discriminator.
QUESTION = "?"

#: R230's three bars, registered in `prereg/R230-not-an-answer.md` before the reading and constants here for the reason
#: `SOUNDNESS` is one: the number a reading was judged against is not a local in a function.
#: **Recovery** — of the writes R229 attributed to later-turn asks, how many the admitted turns still account for.
ADMIT_RECOVERY = 0.60
#: **Noise** — the admitted asks may not exceed twice the turn-one contract's items.
ADMIT_NOISE = 2.0
#: **Coverage** — ten points over the request board's 63.6%, registered as the absolute number so a later round that
#: moves the request board does not move this bar with it.
ADMIT_COVERAGE = 0.736

#: R231's three bars, registered in `prereg/R231-the-clause.md` before the reading. B1 and B3 are R230's, unchanged
#: and on purpose: the round has to be judged on the bar its predecessor failed, or a rescored bar becomes the result.
CLAUSE_RECOVERY = 0.60
#: **Efficiency**, and it is a **restatement rather than an inheritance**: R230 passed a count limit (1,110 items
#: against 1,940) while rescuing a sixth of what it targeted, because a ceiling on items is passed by any rule that
#: admits almost nothing (the audit record 34.323). A ratio binds in the direction the round cares about — every item the rule
#: buys has to come with a write it rescued.
CLAUSE_EFFICIENCY = 1.5
CLAUSE_COVERAGE = 0.736

#: R232's cap, registered in `prereg/R232-the-first-eight.md` before the reading. The product renders the block as
#: `items[:MAX_ITEMS]` — eight lines, in the order the asks were stated — so a board of 3,699 items reaches the agent as
#: its first eight. The number is the product's, not a parameter of this instrument, which is why it is a constant here.
CAP = 8

#: R232's three bars. **Coverage** is R231's B3 unchanged, because the round asks whether the coverage that round
#: measured survives being displayed; **hidden share** is new and priced at a fifth, so a rule four fifths invisible
#: cannot pass by coverage alone; **the display tax** on the contract is four writes, registered rather than fitted.
DISPLAY_COVERAGE = 0.736
DISPLAY_HIDDEN = 0.20
DISPLAY_TAX = 4

#: The two boards R232 renders side by side. The contract's, because it is the shipped default; R231's, because it is
#: the rule whose 95.4% is the claim under test. Both under one cap, so the difference between the two columns is the
#: admission rule and not the rendering.
DISPLAY_SCOPES = ("request", "clause")

#: R233's bars, registered in `prereg/R233-the-order.md` before the reading. The coverage bar rises from 73.6% to 97.0%
#: because an ordering that still hides twenty writes has failed the purpose it was registered for, and the hidden bar
#: falls to a tenth of R232's. The third bar changes **kind**: from a tolerance around a difference to a floor, because
#: an ordering can only be judged against the board it reorders. The registration writes the floor as 463 — R232's
#: measured level on the control grid — and the code expresses it per grid as "at least its own statement-order level",
#: which is 463 there and is the same sentence on a grid where 463 means nothing.
ORDER_COVERAGE = 0.97
ORDER_HIDDEN = 0.01

#: The two orders a block can be rendered in. `statement` is the product's: asks appear in the order they were stated.
#: `open` is R233's candidate: open items first, settled after, statement order preserved inside each group. Both are
#: pure functions of the item list, so the difference between two readings is the order and nothing else.
ORDERS = ("statement", "open")

#: R234's three bars, registered in `prereg/R234-one-line.md` before the reading. The coverage bar is written there as
#: **645 of 654** — the 97.0% bar plus the four residual writes plus three more — and 645/654 = 0.98624, so the rate
#: below is the same sentence with the corpus's denominator baked in. The hidden bar is a twentieth of R233's, because a
#: fold that still hides four writes has not folded the thing the round was registered about. The third bar is the one
#: that is not a number of this round at all: **463**, R233's measured statement-order level for the contract on the
#: control grid, pinned here as an absolute because the round after a floor-at-its-own-level can only be judged against
#: the level the previous round measured, not against a second measurement of the same board under the new rule.
GROUP_COVERAGE = 0.986
GROUP_HIDDEN = 0.005
GROUP_FLOOR = 463


def _siblings() -> str:
    """Put this file's own directory on `sys.path`, and answer it.

    `goal_board` lives beside this file and is imported for the reading it already implementss — the request-anchored
    board, its receipts and its settlement grades. The import is lazy for the reason `goal_board` gives its own: script
    mode puts the directory on the path and `python3 -m coverage run` does not, and CI measures this module through
    `-m`.
    """
    here = os.path.dirname(os.path.abspath(__file__))
    if here not in sys.path:
        sys.path.insert(0, here)
    return here


def _board():
    """The sibling module, imported at the call rather than at the module."""
    _siblings()
    import goal_board  # noqa: PLC0415 - see `_siblings`

    return goal_board


def record_of(arguments) -> "tuple | None":
    """The record a call names, as `(kind, id)`, or `None` when it names none.

    `order_id` is an order and `user_id` is an account; every other argument is content. Stated as a function because
    the same rule has to hold for the evaluator's required actions and for the agent's own calls, and a rule written
    twice is a rule that can disagree with itself.
    """
    if not isinstance(arguments, dict):
        return None
    for key, kind in (("order_id", "order"), ("user_id", "user")):
        value = arguments.get(key)
        if isinstance(value, str) and value:
            return (kind, value)
    return None


def ledger(messages) -> dict:
    """Reads and writes in the order the episode made them.

    One pass, because the question is **when** a record became visible: a write to an order the episode opened two
    turns later is `unrequested` at the moment it happens, and a board that sorted by kind instead of by time would
    credit it and hide the one failure this rule can produce.

    Results are paired positionally with calls — τ² answers the k-th call with the k-th result — so a queue of pending
    calls is kept and one entry is consumed per result. A document whose queue runs dry is truncated, and the reads it
    lost are counted in `dropped` rather than assumed.
    """
    board = _board()
    receipts = board.receipts_of(messages)
    events: list = []
    #: The message each event was read from, so that "the board at the moment of the call" is a slice rather than a
    #: reconstruction. R232 asks what the agent **saw** when it decided to write, and a board built from the finished
    #: conversation answers a different question: it is the board after the write, which is the one an evaluator reads.
    at: list = []
    pending: collections.deque = collections.deque()
    writes = 0
    dropped = 0
    unknown: set = set()

    def emit(kind, payload) -> None:
        """One event, stamped with the index of the message it came from."""
        at.append(index)
        events.append((kind, payload))

    for index, message in enumerate(messages):
        role = board.role_of(message)
        if role in ("assistant", "agent"):
            for call in board._field(message, "tool_calls") or []:  # noqa: SLF001 - the board's own accessor
                name = board._field(call, "name")  # noqa: SLF001
                if not isinstance(name, str) or not name:
                    continue
                if name in board.FAMILIES:
                    emit("write", writes)
                    pending.append(("write", writes))
                    writes += 1
                elif name in OPENS:
                    kind, key = OPENS[name]
                    arguments = board._field(call, "arguments")  # noqa: SLF001
                    value = arguments.get(key) if isinstance(arguments, dict) else None
                    record = (kind, value) if isinstance(value, str) and value else None
                    emit("open", record)
                    pending.append(("open", record))
                elif name in LOOKUPS:
                    kind = LOOKUPS[name]
                    emit("lookup", kind)
                    pending.append(("lookup", kind))
                elif name in OPENS_NOTHING:
                    emit("nothing", name)
                    pending.append(("nothing", name))
                else:
                    unknown.add(name)
                    emit("unknown", name)
                    pending.append(("unknown", name))
        elif role == "tool":
            text = board._field(message, "content")  # noqa: SLF001
            text = text if isinstance(text, str) else ""
            if not pending:
                dropped += 1
                continue
            kind, payload = pending.popleft()
            listed = [("order", found) for found in ORDER.findall(text)]
            if kind == "open" and payload:
                # A read that opened a record also *names* it in its own result. Listing it again would be the same
                # record twice, and the second copy is the one a reader would have to explain.
                listed = [record for record in listed if record != payload]
            for record in listed:
                emit("listed", record)
            if kind == "lookup":
                candidate = text.strip().strip("\"'")
                if USER.match(candidate):
                    emit("open", (payload, candidate))
            elif kind == "open":
                # A read that was asked for one record can also *name* another: `get_order_details` returns the user
                # the order belongs to. That is a listing rather than an opening — the episode holds the order's
                # state, not the account's — and the distinction is the same one that keeps a user record's order
                # list from opening five orders.
                user = _user_in(text)
                if user:
                    emit("listed", ("user", user))
    if len(receipts) != writes:  # pragma: no cover - a defensive check, never reached by this corpus
        raise SystemExit(f"receipt positions drifted: {len(receipts)} from goal_board, {writes} counted here")
    return {
        "events": events,
        "at": at,
        "writes": receipts,
        "unknown": sorted(unknown),
        "dropped": dropped,
        "calls": len(events),
    }


def _user_in(text: str) -> str:
    """The user id an order record carries, if it carries one.

    Not a general search of the text: the field has to be a JSON `"user_id": "…"` pair, because a product name or an
    address containing a similar shape would otherwise open a record that does not exist.
    """
    match = re.search(r'"user_id"\s*:\s*"([a-z][a-z_]*_\d{4})"', text)
    return match.group(1) if match else ""


def admitted_asks(messages) -> dict:
    """R230's reading of the conversation: every user turn, less the ones a question asked for.

    R229 measured the cost of following every user turn at 4,761 items for 625 credited writes — 3.90 unneeded open
    items per episode — and named the mechanism: the simulator's *answers* carry cue words ("the mechanical keyboard",
    "box", "manuals") and the parser reads them as asks. The refinement it could not make is lexical. This one is not:
    a turn is read when the assistant turn before it did not ask the user a question.

    Three edges, and each is a decision rather than an accident:

    * **The first user turn is always read.** Not because the contract is always there — `request_of` reads the first
      turn that states an ask, which is turn three or later on 52 of 403 episodes (the audit record 34.324) — but because a rule
      that can drop the opening turn can return an empty board, and an empty board is a rule with nothing to measure.
      The contract's own turn is reported separately, as `contract`, precisely so this bullet cannot be read as a claim
      that the two coincide.
    * **A user turn with no assistant turn between it and the previous user turn is read.** There was no question to
      answer, and `last` is reset on every user turn so a question asked three turns ago cannot gate the fourth.
    * **An assistant turn carrying only tool calls carries no content**, so it asks nothing and the turn after it is
      read. τ² writes the closing text as its own message, so this is the common shape and not a corner.

    What it can get wrong is stated here because the round is decided by it: a **courtesy** question ("is there
    anything else I can help you with?") is a question by this test, and if τ²'s simulator closes most turns that way
    the filter removes volunteered turns along with answers. `skipped` is returned so that cost is visible as a count
    rather than as a shortfall somebody has to infer.
    """
    module = _board()
    asks: list = []
    admitted: list = []
    skipped: list = []
    contract = None
    seen = 0
    last = ""
    for message in messages:
        role = module.role_of(message)
        if role in ("assistant", "agent"):
            content = module._field(message, "content")  # noqa: SLF001 - the board's own accessor
            last = content if isinstance(content, str) else ""
            continue
        if role not in ("user", "human"):
            continue
        content = module._field(message, "content")  # noqa: SLF001
        text = content if isinstance(content, str) else ""
        position = seen
        seen += 1
        question = QUESTION in last
        # Reset before the branch, not after it: the *next* turn's previous turn is this one, whatever this one was.
        last = ""
        if not text.strip():
            # Nothing to read. Not a skip either — a turn that stated nothing is not a turn the filter refused, and
            # counting it as one would inflate the cost of the rule with turns that had no content to lose.
            continue
        found = module.items_of(text)
        if contract is None and found:
            # R230's second mechanism, recorded because it is the one that explains a *loss*: `request_of` does not
            # read turn one, it reads the first turn that **states anything** and falls back to the first turn only
            # when none does. So the contract's turn can be turn three, and a filter that refuses turn three is a
            # filter that refuses the contract itself — which is how admitting more turns can cover fewer writes.
            contract = position
        if position == 0 or not question:
            admitted.append(position)
            asks.extend(found)
        else:
            skipped.append(position)
    return {
        "asks": module._folded(asks),
        "turns": seen,
        "admitted": admitted,
        "skipped": skipped,
        "contract": contract,
        "contractAdmitted": contract is None or contract in admitted,
    }


def clause_asks(messages) -> dict:
    """R231's reading: the contract's turn as a whole, every other turn one clause at a time.

    R230 priced the positional test and it failed for a reason that is not about position: of 2,453 user turns,
    **1,893 (77.2%)** follow a question from the agent, so the requirement and the answer share a turn and a whole-turn
    filter cannot keep one without the other. The material is *inside* the turn, so the next discriminator has to be,
    and it already exists — it is the parser's inheritance rule, which R229 priced as the source of its 4,761 items:

        a clause with no cue of its own takes the family of the clause before it, within the same sentence

    Inside a request that rule is what makes "the smart thermostat for one compatible with Google Home" an exchange
    rather than a fragment. Inside an **answer** it is what manufactures an ask out of a value: "yes, the purple one"
    inherits the exchange the agent proposed and becomes a second ask carrying the answer's words. So the round does
    not add a rule; it restricts where one may reach:

    * **The contract's turn is read whole.** Not turn one — the first turn that states an ask, which is turn three or
      later on 52 of 403 episodes (the audit record 34.324). This is the invariant that round's audit asked every later rule to
      state: the board's item set **contains the contract's asks**, so a rule that reads more turns can no longer
      cover fewer writes, and coverage moving down is a finding about the binding rather than about the gate.
    * **Every other turn contributes only its self-naming clauses.** No cue of its own, no ask — whatever precedes it.

    What it gives up is stated because the reading is decided by it: an object list continued across clauses ("return
    the lamp and the chair") loses everything after the first object, because only inheritance reaches the second. That
    is the cost the round exists to price, and `offered - kept` is that cost as a count rather than as a shortfall.

    **R236 moved the implementation, not the rule.** The admission is `goal_board.clause_items`'s, because R236
    serves this board to a model and B2 asks whether the model acted on what the block *carried*. An instrument that
    re-derived the boundary its own way would be re-deriving a block the model never saw; one function, read by the
    renderer and by the reading, is the only version of "the same board" a build can check. The diagnostics below are
    the ones that function returns, unchanged — R231's numbers are re-derived from it on every push and match.
    """
    return _board().clause_items(messages)




def board(entry: dict, scope: str = "strict") -> dict:
    """The read-anchored board: items are records opened, ticks are writes that touch them.

    `scope` decides what counts as open. `strict` is a read that returned the record's contents or its identity;
    `loose` adds every order id merely listed inside a user record. Both are computed from the same event list, so the
    difference between them is exactly the listing rule and nothing else.
    """
    if scope not in ("strict", "loose"):
        raise ValueError(f"unknown scope {scope!r}")
    seen: dict = {}
    credited: list = []
    unaccounted: list = []
    unbound: list = []
    opened_at: dict = {}
    position = 0
    for kind, payload in entry["events"]:
        position += 1
        if kind == "open" and payload:
            seen.setdefault(payload, position)
            opened_at.setdefault(payload, position)
        elif kind == "listed" and payload and scope == "loose":
            seen.setdefault(payload, position)
        elif kind == "write":
            receipt = entry["writes"][payload]
            # A call the environment refused changed nothing, so it is neither credited nor accused. Tested before the
            # record because a refused transfer is a refused transfer, not an unbound call.
            if not receipt.get("ok"):
                continue
            record = record_of(receipt.get("args"))
            if record is None:
                # A transfer names no record. It is neither credited (there is nothing to bind) nor unrequested (the
                # request asked for exactly this), so it is a third bucket and is reported as one.
                unbound.append(payload)
                continue
            if record in seen:
                credited.append(payload)
            else:
                unaccounted.append(payload)
    items = [
        {"record": record, "settled": any(record_of(entry["writes"][p].get("args")) == record for p in credited)}
        for record in seen
    ]
    return {
        "scope": scope,
        "items": items,
        "credited": credited,
        "unaccounted": unaccounted,
        "unbound": unbound,
        "open": [item["record"] for item in items if not item["settled"]],
    }


def _fold(items: list) -> list:
    """R234's rendering rule, delegated: one line per family, in the order the families were first stated.

    The rule is `goal_board.fold_family`'s and not this file's, and that is R236's point rather than a tidy-up. R236
    serves the clause board to a model, and B2 compares what the model then writes against what a board *carried* —
    which is only a comparison if the block the reading re-renders is the block the model read. Two implementations
    of "one line per family" would be two boards, and the difference between them would be a finding about the
    instrument published as a finding about the memory.

    A stable two-bucket partition and nothing else. The first bucket is the first item of each family, the second is
    every other item, both in the order they arrived — so the rule's only input is a field every ask board already
    carries, and its only effect on the board is which of two positions an item occupies. Nothing is removed, nothing
    is settled, and `itemsAll` is untouched: the block the agent reads has the same lines in it, it spends its first
    eight on distinct obligations instead of on nine restatements of one.

    The rule is applied **after** the order and **before** the cut, which is the only place it can be applied without
    becoming a different rule. Before the order it would decide which items the partition sees; after the cut it would
    decide nothing at all, because the eight lines would already have been chosen.
    """
    return _board().fold_family(items)


def _serving_ask_board(entry: dict, messages, scope: str, cap, later: bool, order: str, fold: bool) -> dict:
    """`ask_board`'s shape, with settlement taken from the serving path's `board_of`.

    R239 closes the gap R238 measured: the instrument's block and the product's block are produced by one settlement
    rule, so a line the product has ticked cannot still be shown open to a reader. The asks and the ticks come from
    `goal_board.board_of(messages[:upto], scope)` — the exact call the renderer makes — and the fields this module's
    consumers read (`items` with a boolean `settled`, `itemsAll`, `credited`) are derived from it. The other fields
    (`unaccounted*`, `unbound`, `admission`) keep their names so the shape stays one contract; on this path they are
    empty, because the serving rule reports its misses as `unattributed`/`unrequested` on the board itself, not as
    read-anchor diagnoses.
    """
    module = _board()
    # `admitted` has no serving counterpart: it was R230's parser experiment, not a rendered scope, and no consumer of
    # `moment` uses it. Refuse it rather than quietly rendering the request board under an admitted label.
    if scope not in ("request", "conversation", "clause"):
        raise ValueError(f"unknown serving scope {scope!r}")
    board = module.board_of(messages, scope)
    items = [
        {
            "family": item["family"],
            "words": list(item.get("words") or []),
            "record": (item.get("settled_by") or None),
            "settled": bool(item.get("settled_by")),
        }
        for item in board["items"]
    ]
    if order == "open":
        items = module.order_open(items, is_settled=lambda item: item["settled"])
    if fold:
        items = _fold(items)
    offered = len(items)
    if cap is not None:
        items = items[:cap]
    # `credited` is the positions of the receipts the serving board ticked. `board_of` records these as `settledIndex`
    # on the items; a set ask absorbs several calls, which it also records. Read the same list the renderer does rather
    # than re-deriving it: one source for the ticks the board claims.
    credited = sorted(
        [item["settledIndex"] for item in board["items"] if item.get("settledIndex") is not None]
    )
    return {
        "scope": f"ask-{scope}",
        "items": items,
        "itemsAll": offered,
        "credited": credited,
        "unaccounted": [],
        "unbound": [],
        "open": [{"family": item["family"], "words": item["words"]} for item in items if not item["settled"]],
        "unaccountedBy": {},
        "unaccountedByPosition": {},
        "admission": None,
    }


def ask_board(entry: dict, messages, scope: str = "request", cap=None, later: bool = True,
              order: str = "statement", fold: bool = False, settle: str = "read") -> dict:
    """R229's rule: an item is an **ask**, and the read supplies only the binding.

    R228 measured the two anchors' failures as a trade rather than as a deficit: the request board attributes 63.6% of
    the writes the evaluator requires because it will only tick a *named* ask on a receipt that names the product, and
    the read board attributes 98.5% because it ticks any write to any record it opened — at the price of 2.5 items per
    episode that no required write needs. The two columns point at one rule:

        an item is an ask the request states
        it is settled by a successful write **of its family to a record the episode opened**, one ask per call

    So relevance comes from the request, which is the only thing that knows what is required, and attribution comes
    from the read, which is the only thing that knows which record a call touched. Neither board above can express
    this: the request board's settlement rule asks a receipt to *name* the ask's object, and the read board has no
    notion of an ask at all.

    What it gives up. An ask whose family has no open member left is a write nobody asked for, and the board says so —
    it does not fall back to the request board's containment rule, because a fallback would make the measurement a
    union of the two rules rather than a test of one. What it can get wrong. Two asks of one family and two records
    opened bind in the order the writes arrive, so a tick can name the wrong record; that is the over-credit column
    and it is the bar's third test.
    """
    module = _board()
    if scope not in ("request", "conversation", "admitted", "clause"):
        # Named rather than defaulted: an unknown scope used to fall through to the request board, which would make a
        # typo on the command line a quiet re-run of the previous round.
        raise ValueError(f"unknown ask scope {scope!r}")
    if order not in ORDERS:
        # Same reason as the scope: an order nobody implements must not be the statement order by accident.
        raise ValueError(f"unknown order {order!r}")
    if settle not in ("read", "serving"):
        raise ValueError(f"unknown settlement rule {settle!r}")
    if settle == "serving":
        # R239. The instrument reads the board the product served: one settlement rule, `goal_board.board_of`, for the
        # renderer and for the reading. The read-anchored branch below stays the default because r228–r231's published
        # readings measure it and must not move; only `moment` asks for the serving rule. Both branches return the same
        # shape, so the three consumers of `moment` (`visibility`, `board_mechanism`, `memory_traps`) read one contract.
        return _serving_ask_board(entry, messages, scope, cap, later, order, fold)
    if scope == "admitted":
        admission = admitted_asks(messages)
    elif scope == "clause":
        admission = clause_asks(messages)
    else:
        admission = None
    if admission is not None:
        # R230 and R231. The asks come from the turns the rule admits; the binding is unchanged, so the difference
        # between this board and `askAll` is exactly the admission rule and nothing else. The diagnostics travel with
        # the board because the rounds' findings are the composition of the transcript, not the point they land on.
        asks = admission["asks"]
    else:
        asks = module.board_of(messages, module.CONVERSATION if scope == "conversation" else module.REQUEST)["items"]
    asks = [{"family": item["family"], "words": item["words"]} for item in asks]
    # R230's seed, taken here because it costs one more parse and decides what the next round is about: an ask the
    # board never read is not the same deficit as an ask it read and spent. `CONVERSATION` scope is the board's own
    # parser run over **every** user turn, so the difference between the two is disclosure order and nothing else.
    # R232's displayed board declines the seed: it is built from the messages *before* the call, and a parse of "later
    # turns" would be a parse of a future the agent had not seen — the one thing the moment board must not contain.
    later = (module.board_of(messages, module.CONVERSATION).get("items") or []) if later else []
    later_families = {item["family"] for item in later}
    unaccounted_by = collections.Counter()
    open_asks: dict = collections.defaultdict(list)
    for index, ask in enumerate(asks):
        open_asks[ask["family"]].append(index)
    settled: dict = {}
    credited: list = []
    unaccounted: list = []
    unbound: list = []
    by_position: dict = {}
    seen: set = set()
    for kind, payload in entry["events"]:
        if kind == "open" and payload:
            seen.add(payload)
        elif kind == "write":
            receipt = entry["writes"][payload]
            if not receipt.get("ok"):
                continue
            record = record_of(receipt.get("args"))
            if record is None:
                unbound.append(payload)
                continue
            family = receipt.get("family")
            waiting = [index for index in open_asks.get(family, []) if index not in settled]
            if waiting and record in seen:
                index = waiting[0]
                settled[index] = payload
                credited.append(payload)
            else:
                unaccounted.append(payload)
                # Three causes, and they are three different rounds. The ask was never stated anywhere; it was stated
                # in a later turn, which the board does not read; or it was stated and the episode wrote more than it
                # asked for.
                if family not in open_asks and family in later_families:
                    cause = "disclosedLater"
                elif family in open_asks:
                    cause = "consumed"
                else:
                    cause = "neverStated"
                unaccounted_by[cause] += 1
                # …and which write it was, because R230's bar is recovery **of the writes** a later turn names: a
                # counter can say how many there were and only a position can say whether this board now credits them.
                by_position[payload] = cause
    items = [
        {
            "family": ask["family"],
            "words": ask["words"],
            "record": record_of(entry["writes"][position].get("args")) if position is not None else None,
            "settled": position is not None,
        }
        for ask, position in zip(asks, [settled.get(index) for index in range(len(asks))])
    ]
    # R233: the rendering order, applied to the items and before the cut. A stable partition rather than a sort, so
    # that "statement order inside each group" is the identity on each group and the only thing that changed is which
    # group comes first. Nothing about the board's *content* moves: the same asks, the same settlements, one different
    # arrangement — which is what makes the round's difference attributable to the order alone.
    if order == "open":
        items = module.order_open(items, is_settled=lambda item: bool(item["settled"]))
    # R234: the fold, between the order and the cut, and last for the reason it is documented in `_fold` — the rule
    # chooses among positions, so it must see the arrangement the product would ship and must not see the window.
    if fold:
        items = _fold(items)
    # R232: the block is rendered as `items[:CAP]`. The cut is applied last and to the **items only** — a settled ask
    # below the fold is still settled, so the credited, unaccounted and unbound columns are properties of the rule and
    # not of the window. `itemsAll` keeps the uncut count so that a reading can say how much of the board the cut hid.
    offered = len(items)
    if cap is not None:
        items = items[:cap]
    return {
        "scope": f"ask-{scope}",
        "items": items,
        "itemsAll": offered,
        "credited": credited,
        "unaccounted": unaccounted,
        "unbound": unbound,
        "open": [{"family": item["family"], "words": item["words"]} for item in items if not item["settled"]],
        "unaccountedBy": dict(unaccounted_by),
        "unaccountedByPosition": by_position,
        "admission": admission,
    }


def required_writes(task) -> list:
    """The writes the evaluator requires, each with the record it names.

    Read from `evaluation_criteria.actions`, the same list `goal_board.census` reads, restricted to the write families.
    A task with no criteria is a task this instrument cannot judge and returns nothing for, which is the absence the
    caller has to report rather than a zero.
    """
    if not isinstance(task, dict):
        return []
    criteria = task.get("evaluation_criteria") or task.get("criteria") or {}
    actions = criteria.get("actions") if isinstance(criteria, dict) else None
    found = []
    for action in actions or []:
        name = action.get("name") if isinstance(action, dict) else None
        if not isinstance(name, str) or name not in _board().FAMILIES:
            continue
        arguments = action.get("arguments") if isinstance(action, dict) else None
        found.append({"name": name, "family": _board().FAMILIES[name], "record": record_of(arguments)})
    return found


def discharge(writes: list, required: list) -> dict:
    """Which performed calls discharge a required write, one required write per call.

    One-to-one, in the order the episode made them: a task that requires `cancel_pending_order` on `#W1` and the
    episode cancels `#W1` twice has discharged one requirement and made one extra call. Matching by family alone would
    credit the second cancel to the first requirement and call the episode more complete than it is.
    """
    matched: dict = {}
    taken: set = set()
    for position, receipt in enumerate(writes):
        if not receipt.get("ok"):
            continue
        family = receipt.get("family")
        record = record_of(receipt.get("args"))
        for index, want in enumerate(required):
            if index in taken or want["family"] != family:
                continue
            # A requirement that names no record (a transfer) is matched by family alone; one that names a record is
            # matched on it, because a cancel of the wrong order is not the cancel the task grades.
            if want["record"] is not None and want["record"] != record:
                continue
            taken.add(index)
            matched[position] = index
            break
    return {"byPosition": matched, "discharged": len(matched), "unmatched": len(required) - len(matched)}


def moment(entry: dict, messages, upto: int, scope: str, order: str = "statement",
           fold: bool = False) -> dict:
    """The block as the product served it **before the assistant message at `upto`**, uncut.

    Two cuts, and both are the point. The **messages** end before the message that carries the call, because a block is
    rendered before the turn that reads it; including that turn would let a call see its own settlement, the one leak
    that makes every displayed write covered by construction. The **events** end where that message begins, and the
    boundary is found by `bisect` rather than by counting calls: two calls in one message read one block, so the second
    call must not see the first one's write. Slicing at the call's own event would settle an ask the agent was still
    looking at, and the block would be a different object for two calls that saw the same eight lines.

    `later=False` for the first reason in its sharpest form: the `disclosedLater` taxonomy parses turns the agent had
    not read yet, and a moment board that consults them is not a measurement of the moment.

    **R239 settles by the serving rule.** The block is built by `goal_board.board_of`, the same function the driver
    renders, so a line the product has ticked cannot still be open on the reading. The read-anchored settlement that
    `ask_board` still provides by default is the 133-item-moment gap R238 measured; `moment` is the instrument's eye
    on the served block, so it reads the served rule. `entry` is still sliced to the message boundary — two calls in
    one assistant message saw one block — but the settlement no longer comes from its events.
    """
    stop = bisect.bisect_left(entry["at"], upto)
    return ask_board({**entry, "events": entry["events"][:stop]}, messages[:upto], scope, later=False, order=order,
                     fold=fold, settle="serving")


def visibility(entry: dict, messages, done: dict, scope: str, cap: int = CAP, order: str = "statement",
               fold: bool = False) -> dict:
    """Of the writes the evaluator requires, how many had an open ask of their family **on the rendered block**.

    Every board this lane has measured so far is a property of the finished transcript. This one is a property of the
    eight lines an agent saw, and the two differ in exactly the way R232 was registered to price: `reached` counts the
    graded writes whose family was open somewhere on the moment board, and `displayed` counts the ones that were inside
    the first `cap` items. `hidden` is the difference — coverage that exists in the instrument and not in the product.

    A graded write the ledger never saw is counted in neither, which is why `required` is returned beside them: the
    denominator is the evaluator's, not the instrumentation's.
    """
    stop_of = {payload: index for index, (kind, payload) in enumerate(entry["events"]) if kind == "write"}
    cache: dict = {}
    reached = 0
    shown = 0
    stated = 0
    for position in done["byPosition"]:
        stop = stop_of.get(position)
        if stop is None:
            continue
        upto = entry["at"][stop]
        board = cache.get(upto)
        if board is None:
            # Cached by message rather than by call, because the cache is a consequence of the measurement and not an
            # economy: two calls in one message are answered by one block, and a recomputation could only disagree.
            # Built once and read in both orders, because the order is a partition of the same list: R233's comparison
            # is two windows on one board, and a second board would be a second measurement of something else.
            board = cache[upto] = moment(entry, messages, upto, scope, fold=fold)
        family = entry["writes"][position].get("family")
        open_items = [item for item in board["items"] if not item["settled"]]
        if not any(item["family"] == family for item in open_items):
            continue
        reached += 1
        # The two windows, on one board. `board["items"][:cap]` is the product's rendering — statement order. Under
        # open-before-settled the first `cap` elements are exactly `open_items[:cap]` when there are that many open
        # items, and every open item otherwise, so the second test needs no second board and no second partition.
        # The statement window must contain an **open** instance: a settled line of the same family is visible and
        # says the work is done, which is the opposite of what the test asks.
        if any(item["family"] == family and not item["settled"] for item in board["items"][:cap]):
            stated += 1
        if any(item["family"] == family for item in open_items[:cap]):
            shown += 1
    # `order` decides which of the two windows the scope reports and which one the bars read. `stated` is always
    # available, so a reading can say what the product ships beside what the round is testing.
    displayed, other = (shown, stated) if order == "open" else (stated, shown)
    hidden = reached - displayed
    return {
        "required": len(done["byPosition"]),
        "reached": reached,
        "displayed": displayed,
        "hidden": hidden,
        "other": other,
        "shownShare": (displayed / len(done["byPosition"])) if done["byPosition"] else None,
        "hiddenShare": (hidden / reached) if reached else None,
        "itemsPerCall": (sum(one["itemsAll"] for one in cache.values()) / len(cache)) if cache else None,
    }


def episode(document_task, simulation: dict, display: bool = False, order: str = "statement",
            fold: bool = False) -> dict:
    """One episode, read three ways: the read board at both scopes and the request board.

    Returned as raw counts rather than rates so that the aggregation can pair episodes and report an interval over the
    same units the bar is written over; a rate computed here and averaged later would weight a one-write episode the
    same as a four-write one.

    `display` is off by default because R232's measurement costs one board per graded write and every earlier reading is
    saved: a round that is not being re-read must not pay for a column it does not quote.
    """
    messages = simulation.get("messages") or []
    module = _board()
    entry = ledger(messages)
    required = required_writes(document_task)
    done = discharge(entry["writes"], required)
    requested = module.board_of(messages)
    required_records = {want["record"] for want in required if want["record"] is not None}
    out = {
        "id": simulation.get("id"),
        "task": str(simulation.get("task_id")),
        "writes": sum(1 for receipt in entry["writes"] if receipt.get("ok")),
        "required": len(required),
        "discharged": done["discharged"],
        "dropped": entry["dropped"],
        "unknown": entry["unknown"],
        "boards": {},
    }
    required_families = {want["family"] for want in required}
    # Hoisted rather than read inside the loop: both admission rounds need the ask board's per-write causes, and reading
    # them out of whichever loop entry happened to run first would make the measurement depend on the order of a tuple.
    ask_found = ask_board(entry, messages)
    late = ask_found.get("unaccountedByPosition") or {}
    disclosed = {position for position, cause in late.items() if cause == "disclosedLater"}
    admissions: dict = {}
    for scope in ("strict", "loose", "ask", "askAll", "admitted", "clause"):
        if scope == "askAll":
            found = ask_board(entry, messages, "conversation")
        elif scope in ("admitted", "clause"):
            found = ask_board(entry, messages, scope)
            admissions[scope] = found["admission"] or {}
        elif scope == "ask":
            found = ask_found
        else:
            found = board(entry, scope)
        covered = [position for position in found["credited"] if position in done["byPosition"]]
        opening = [item for item in found["items"] if not item["settled"]]
        if scope in ("ask", "askAll", "admitted", "clause"):
            # An open ask is unneeded when no required write is of its family. Its *record* is whatever the episode
            # happened to bind, so the record test the two read boards use would say nothing here.
            unneeded = sum(1 for item in opening if item["family"] not in required_families)
        else:
            unneeded = sum(1 for item in opening if item["record"] not in required_records)
        out["boards"][scope] = {
            "credited": len(found["credited"]),
            "covered": len(covered),
            "unaccounted": len(found["unaccounted"]),
            "unbound": len(found["unbound"]),
            "items": len(found["items"]),
            "open": len(opening),
            "openUnneeded": unneeded,
            # A credited call the evaluator does not require. Named for what it is: outside the graded set.
            "overCredit": sum(1 for position in found["credited"] if position not in done["byPosition"]),
            "unaccountedBy": found.get("unaccountedBy") or {},
            # R230's recovery column, on **every** board rather than only the two admission rules: the question it
            # answers — of the writes a later turn states, how many does this rule account for — is a property any
            # rule has, and the request board's zero is the arithmetic that makes the round a round.
            "recoveredFromLate": sum(1 for position in found["credited"] if position in disclosed),
        }
    credited = set(requested.get("credited") or [])
    covered = [position for position in credited if position in done["byPosition"]]
    record_carrying = [p for p, r in enumerate(entry["writes"]) if r.get("ok") and record_of(r.get("args"))]
    dropping = [p for p in record_carrying if p not in credited]
    out["boards"]["request"] = {
        "credited": len(credited),
        "covered": len(covered),
        # For the request board the unaccounted column is the calls it credited to nothing: the same sentence as the
        # read board's, over the same write set, which is what makes the comparison a comparison.
        "unaccounted": len(dropping),
        "unbound": 0,
        "items": len(requested.get("items") or []),
        "open": sum(1 for item in requested.get("items") or [] if not item.get("settled_by")),
        "openUnneeded": sum(
            1
            for item in requested.get("items") or []
            if not item.get("settled_by") and item.get("family") not in {want["family"] for want in required}
        ),
        "overCredit": sum(1 for position in credited if position not in done["byPosition"]),
        "asked": len(requested.get("items") or []),
        "unrequestedNamed": len(requested.get("unrequested") or []),
        "unattributedNamed": len(requested.get("unattributed") or []),
        # Zero by construction, and that is the point rather than a column without content: a write the contract
        # cannot account for *because a later turn states its family* is a write whose family the contract never
        # names, so no ask of the contract can settle it. The three admission rounds are measured against this zero.
        "recoveredFromLate": sum(1 for position in credited if position in disclosed),
    }
    out["recordCarrying"] = len(record_carrying)
    # Recovery is measured per episode and on positions, so it is the same write on both sides of the comparison: the
    # writes the contract could not account for *because a later turn states their family*, and how many of them a
    # given board now credits. A rate aggregated here would pair a two-write episode with a nine-write one; the counts
    # are summed in `compare` for the reason every other column is. `recovered` keeps R230's meaning — the admitted
    # board's column — because that reading is saved and pinned, and a saved reading has to stay reproducible by the
    # code that quotes it.
    out["lateWrites"] = len(disclosed)
    out["recovered"] = out["boards"]["admitted"]["recoveredFromLate"]
    admission = admissions.get("admitted") or {}
    out["turns"] = admission.get("turns", 0)
    out["admittedTurns"] = len(admission.get("admitted") or [])
    out["skippedTurns"] = len(admission.get("skipped") or [])
    out["contractLater"] = 1 if admission.get("contract") not in (None, 0) else 0
    out["contractLost"] = 1 if admission and not admission.get("contractAdmitted") else 0
    # R231's diagnostics: what the boundary kept, and what only inheritance would have reached. The second is the
    # round's cost, counted rather than inferred — a rule that is priced only by its coverage cannot say whether it
    # lost object lists or answers.
    clause = admissions.get("clause") or {}
    out["clauseWholeTurns"] = len(clause.get("wholeTurns") or [])
    out["clausePartialTurns"] = len(clause.get("partialTurns") or [])
    out["clauseOffered"] = clause.get("offered", 0)
    out["clauseKept"] = clause.get("kept", 0)
    if display:
        # R232: the two boards the round compares, each measured at the moment of every graded write. Keyed by the
        # admission rule rather than by the cap, because the cap is a property of the rendering and the round compares
        # two rules under one rendering. The order travels the same way, so R233's reading is R232's with one argument.
        out["display"] = {scope: visibility(entry, messages, done, scope, order=order, fold=fold)
                          for scope in DISPLAY_SCOPES}
        if fold:
            # R234's third number: the contract board **as R232 measured it**, before this round's rule. A fold can
            # only be asked whether it cost the shipped board if the shipped board's level was taken by something
            # other than the fold, so it is measured here, uncut by the round, and it is the only extra board a
            # grouped reading builds. Without it the floor would be the folded board's own other window, which is the
            # treatment judging itself — the audit record 34.329's defect with a different constant.
            out["unfolded"] = visibility(entry, messages, done, "request")["displayed"]
    return out


def compare(document: dict, scope: str = "strict") -> dict:
    """The reading: both boards over the same episodes, paired, with the bar evaluated where it was written.

    The denominator is episodes the episode **wrote in and the evaluator grades**, because that is the population both
    boards are claims about. An episode whose required writes were all performed and all credited is `complete`; the
    share of complete episodes is the column the registered bar names, and mean coverage over discharged writes is
    reported beside it so that a board which is complete less often but misses less is visible as what it is.
    """
    tasks = {str(task.get("id")): task for task in document.get("tasks") or []}
    rows = []
    skipped = 0
    for simulation in document.get("simulations") or []:
        if not (simulation.get("messages") or []):
            skipped += 1
            continue
        row = episode(tasks.get(str(simulation.get("task_id"))), simulation,
                      display=scope in ("displayed", "ordered", "grouped"),
                      order="open" if scope in ("ordered", "grouped") else "statement",
                      fold=scope == "grouped")
        rows.append(row)
    graded = [row for row in rows if row["discharged"]]
    summary: dict = {
        "episodes": len(rows),
        "skipped": skipped,
        "graded": len(graded),
        "writes": sum(row["writes"] for row in rows),
        "required": sum(row["required"] for row in rows),
        "discharged": sum(row["discharged"] for row in rows),
        "dropped": sum(row["dropped"] for row in rows),
        "unknownTools": sorted({name for row in rows for name in row["unknown"]}),
        "turns": sum(row["turns"] for row in graded),
        "admittedTurns": sum(row["admittedTurns"] for row in graded),
        "skippedTurns": sum(row["skippedTurns"] for row in graded),
        "contractLater": sum(row["contractLater"] for row in graded),
        "contractLost": sum(row["contractLost"] for row in graded),
        "lateWrites": sum(row["lateWrites"] for row in graded),
        "recovered": sum(row["recovered"] for row in graded),
        "clauseWholeTurns": sum(row["clauseWholeTurns"] for row in graded),
        "clausePartialTurns": sum(row["clausePartialTurns"] for row in graded),
        "clauseOffered": sum(row["clauseOffered"] for row in graded),
        "clauseKept": sum(row["clauseKept"] for row in graded),
        "boards": {},
    }
    for name in ("strict", "loose", "ask", "askAll", "admitted", "clause", "request"):
        block = [row["boards"][name] for row in graded]
        covered = sum(one["covered"] for one in block)
        summary["boards"][name] = {
            "covered": covered,
            "credited": sum(one["credited"] for one in block),
            "coverage": (covered / summary["discharged"]) if summary["discharged"] else None,
            "complete": sum(1 for row in graded if row["boards"][name]["covered"] == row["discharged"]),
            "completeShare": (
                sum(1 for row in graded if row["boards"][name]["covered"] == row["discharged"]) / len(graded)
            )
            if graded
            else None,
            "unaccounted": sum(one["unaccounted"] for one in block),
            "unbound": sum(one["unbound"] for one in block),
            "overCredit": sum(one["overCredit"] for one in block),
            "overCreditPerEpisode": (sum(one["overCredit"] for one in block) / len(graded)) if graded else None,
            "open": sum(one["open"] for one in block),
            "openPerEpisode": (sum(one["open"] for one in block) / len(graded)) if graded else None,
            "openUnneeded": sum(one["openUnneeded"] for one in block),
            "openUnneededPerEpisode": (sum(one["openUnneeded"] for one in block) / len(graded)) if graded else None,
            "items": sum(one["items"] for one in block),
            # Only the ask boards classify their misses; the read boards and the request board have no taxonomy, and a
            # column of zeros for them would be a claim that their misses were counted and came to nothing.
            "unaccountedBy": dict(sorted(collections.Counter(
                {key: sum((one.get("unaccountedBy") or {}).get(key, 0) for one in block)
                 for key in ("disclosedLater", "consumed", "neverStated")}
            ).items())) if name in ("ask", "askAll", "admitted", "clause") else None,
            # Of the writes a later turn states, the ones this board accounts for. Every board has the column,
            # because the difference between them is the round: the contract's zero against a rule's rescue.
            "recoveredFromLate": sum(one["recoveredFromLate"] for one in block),
            # Of the calls this board ticked, the share the evaluator also requires. A tick that is not backed by a
            # graded write is the harm channel: the block saying done about work nobody asked for.
            "precision": (covered / sum(one["credited"] for one in block)) if sum(one["credited"] for one in block) else None,
        }
    # R232 reads a rendering, not a rule: the round's comparison is `request` against `clause` under one cap, so the
    # paired columns are taken against the rule whose coverage the round is asking about — R231's — and the displayed
    # columns carry the rendering. Taking `request` against itself would report a delta of zero and call it a reading.
    measured = "clause" if scope in ("displayed", "ordered", "grouped") else scope
    chosen = summary["boards"][measured]
    requested = summary["boards"]["request"]
    summary["paired"] = {
        "coverageDelta": _delta(chosen["coverage"], requested["coverage"]),
        "completeDelta": chosen["complete"] - requested["complete"],
        "unaccountedDelta": chosen["unaccounted"] - requested["unaccounted"],
        "overCreditDelta": chosen["overCredit"] - requested["overCredit"],
        "episodesCompleteGained": sum(
            1
            for row in graded
            if row["boards"][measured]["covered"] == row["discharged"]
            and row["boards"]["request"]["covered"] != row["discharged"]
        ),
        "episodesCompleteLost": sum(
            1
            for row in graded
            if row["boards"][measured]["covered"] != row["discharged"]
            and row["boards"]["request"]["covered"] == row["discharged"]
        ),
    }
    if scope in ("displayed", "ordered", "grouped"):
        graded_display = [row for row in graded if row.get("display")]
        summary["display"] = {
            name: {
                key: sum(row["display"][name][key] for row in graded_display)
                for key in ("required", "reached", "displayed", "hidden", "other")
            }
            for name in DISPLAY_SCOPES
        }
        for name, one in summary["display"].items():
            one["shownShare"] = (one["displayed"] / one["required"]) if one["required"] else None
            one["hiddenShare"] = (one["hidden"] / one["reached"]) if one["reached"] else None
            one["itemsPerCall"] = (
                sum(row["display"][name]["itemsPerCall"] or 0.0 for row in graded_display) / len(graded_display)
            ) if graded_display else None
        if scope == "grouped":
            # The floor is the contract's statement-order level **without** the round's rule, summed over the same
            # episodes. It is a per-grid number rather than the constant 463 because the replication grid's contract
            # board is 443 — the registered 463 is what that sentence means on the control grid, and pinning it as a
            # constant would fail a correct fold on the second grid for being a different grid.
            summary["unfolded"] = sum(row["unfolded"] for row in graded_display)
        summary["bar"] = (
            display_bar(summary, GROUP_COVERAGE, GROUP_HIDDEN, floor=summary["unfolded"]) if scope == "grouped"
            else display_bar(summary, ORDER_COVERAGE, ORDER_HIDDEN, floor=True) if scope == "ordered"
            else display_bar(summary)
        )
    elif scope == "admitted":
        summary["bar"] = admit_bar(summary)
    elif scope == "clause":
        summary["bar"] = clause_bar(graded, summary)
    else:
        summary["bar"] = _bar(graded, summary, scope)
    summary["tasksJudged"] = sum(1 for task in tasks.values() if required_writes(task))
    return summary


def _delta(one, other):
    """`one - other`, or `None` when either side is unread: a difference against a missing reading is missing."""
    if one is None or other is None:
        return None
    return one - other


def _bar(graded: list, summary: dict, scope: str) -> dict:
    """The three bars, evaluated where they were registered.

    B1 and B2 are R228's own registration. **B3 was added to it before this file was first run**, because B1 as
    written can only be satisfied by a rule that credits every write to a record it opened — the read anchor cannot
    miss a discharge by construction — and a bar a rule passes by being itself is not a bar. B3 is the cost side made
    binding: the items the board shows open that no required write needs must not outnumber the writes the task
    requires, so the block is at least half signal.
    """
    if not graded:
        # A bar over nothing is not a pass. This lane has read absence-as-zero five times, and the sixth would be a
        # rule that "holds" because the document carried no graded episode at all.
        return {"holds": False, "reason": "no episode discharged a required write, so no bar can be evaluated"}
    chosen = summary["boards"][scope]
    requested = summary["boards"]["request"]
    meanRequired = summary["required"] / len(graded)
    b1 = (chosen["covered"] >= requested["covered"]) and (chosen["complete"] >= requested["complete"])
    b2 = chosen["unaccounted"] <= requested["unaccounted"]
    if scope == "ask":
        # R229's B3. The ask board's items are the request's asks, so it cannot nag — an open item is an ask somebody
        # stated — and the cost it can pay instead is a tick against the wrong ask. The bar is the share of ticks that
        # a graded write backs: 0.90, registered before the reading, because below nine in ten a tick is not evidence
        # and the block's entire claim is that a tick is evidence.
        b3 = (chosen["precision"] or 0.0) >= SOUNDNESS
        third = {
            "B3_soundness": {
                "holds": b3,
                "precision": chosen["precision"],
                "bar": SOUNDNESS,
                "overCredit": chosen["overCredit"],
            }
        }
    else:
        b3 = (chosen["openUnneededPerEpisode"] or 0.0) <= meanRequired
        third = {
            "B3_openTax": {
                "holds": b3,
                "openUnneededPerEpisode": chosen["openUnneededPerEpisode"],
                "requiredPerEpisode": meanRequired,
            }
        }
    return {
        "B1_settlement": {
            "holds": b1,
            "covered": chosen["covered"],
            "against": requested["covered"],
            "complete": chosen["complete"],
            "againstComplete": requested["complete"],
        },
        "B2_accusation": {
            "holds": b2,
            "unaccounted": chosen["unaccounted"],
            "against": requested["unaccounted"],
        },
        **third,
        "holds": b1 and b2 and b3,
    }


def admit_bar(summary: dict) -> dict:
    """R230's three bars, evaluated where the registration wrote them.

    They are not R228's bars and cannot be: **B1 cannot be "at least the request board"**, because admitting a later
    turn can only add asks, and adding asks can only add ticks — a bar the rule passes by being itself is the exact
    defect the audit record 34.321 refused last round. So B1 is written over the *writes the filter is supposed to rescue*: of the
    calls R229 attributed to a later-turn ask, the share this board now accounts for. B2 prices the rescue in items.
    B3 says the rescue has to be worth having, which is the one bar a filter that keeps only what it already had cannot
    satisfy.

    A summary with no later-turn write is refused rather than passed: a grid where the question never arises is a grid
    the bar was not tested on, and this lane has read absence-as-zero six times.
    """
    chosen = summary["boards"]["admitted"]
    requested = summary["boards"]["request"]
    if not summary["lateWrites"]:
        return {"holds": False, "reason": "no write was attributed to a later turn, so recovery cannot be evaluated"}
    recovery = summary["recovered"] / summary["lateWrites"]
    noise = ADMIT_NOISE * requested["items"]
    b1 = recovery >= ADMIT_RECOVERY
    b2 = chosen["items"] <= noise
    b3 = (chosen["coverage"] or 0.0) >= ADMIT_COVERAGE
    return {
        "B1_recovery": {
            "holds": b1,
            "recovered": summary["recovered"],
            "against": summary["lateWrites"],
            "recovery": recovery,
            "bar": ADMIT_RECOVERY,
        },
        "B2_noise": {
            "holds": b2,
            "items": chosen["items"],
            "against": noise,
            "requestItems": requested["items"],
        },
        "B3_coverage": {
            "holds": b3,
            "coverage": chosen["coverage"],
            "bar": ADMIT_COVERAGE,
            "againstRequest": requested["coverage"],
        },
        "holds": b1 and b2 and b3,
    }


def clause_bar(graded: list, summary: dict) -> dict:
    """R231's three bars, evaluated where the registration wrote them.

    B1 and B3 are R230's, unchanged and on purpose: a round judged on a rescored bar is not judged. B2 is the one that
    had to be rewritten, and the rewrite is the finding — R230 passed "items within twice the contract" while rescuing
    a sixth of what it targeted, because a ceiling on cost is satisfied by any rule that admits almost nothing
    (the audit record 34.323). The ratio removes that route; what it adds is a second one, closed here:

    **A ratio with a zero denominator is not satisfied by a zero numerator.** A rule that adds no item and rescues no
    write would pass `added <= 1.5 * recovered` at `0 <= 0` — the degenerate rule passing the bar written to stop it,
    which is the same defect in the other direction. Recovery of zero is therefore a failure, not a pass, and the
    ratio is reported as `None` rather than as a number the arithmetic would have to invent.
    """
    if not graded:
        return {"holds": False, "reason": "no episode discharged a required write, so no bar can be evaluated"}
    if not summary["lateWrites"]:
        return {"holds": False, "reason": "no write was attributed to a later turn, so recovery cannot be evaluated"}
    chosen = summary["boards"]["clause"]
    requested = summary["boards"]["request"]
    recovered = chosen["recoveredFromLate"]
    recovery = recovered / summary["lateWrites"]
    # Can be negative only if the clause board holds fewer asks than the contract, which the contract's own turn makes
    # impossible — so the budget below is read as a ceiling rather than clamped, and a negative reading would show up
    # as an efficiency improvement that no rule could have earned.
    added = chosen["items"] - requested["items"]
    b1 = recovery >= CLAUSE_RECOVERY
    b2 = recovered > 0 and added <= CLAUSE_EFFICIENCY * recovered
    b3 = (chosen["coverage"] or 0.0) >= CLAUSE_COVERAGE
    return {
        "B1_recovery": {
            "holds": b1,
            "recovered": recovered,
            "against": summary["lateWrites"],
            "recovery": recovery,
            "bar": CLAUSE_RECOVERY,
        },
        "B2_efficiency": {
            "holds": b2,
            "added": added,
            "recovered": recovered,
            "perWrite": (added / recovered) if recovered else None,
            "budget": CLAUSE_EFFICIENCY * recovered,
            "bar": CLAUSE_EFFICIENCY,
        },
        "B3_coverage": {
            "holds": b3,
            "coverage": chosen["coverage"],
            "bar": CLAUSE_COVERAGE,
            "againstRequest": requested["coverage"],
        },
        "holds": b1 and b2 and b3,
    }


def display_bar(summary: dict, coverage: float = DISPLAY_COVERAGE, hidden: float = DISPLAY_HIDDEN,
                floor=None, tax: int = DISPLAY_TAX) -> dict:
    """R232's three bars, evaluated where the registration wrote them.

    The round has no new rule, so none of these can be satisfied by a rule being itself. They are written over one
    quantity the lane has never measured — a graded write whose family was **on the eight lines the agent read** — and
    the three of them price its three failure modes:

    * **B1** is coverage against the evaluator's denominator, so a board that shows nothing cannot pass by reaching
      nothing. It is R231's B3 number, unchanged, because the round asks whether *that* coverage survives the cut.
    * **B2** is the share of a board's reach that the cut hides. It exists because coverage and visibility can diverge
      without bound in one direction: a rule can reach every write on a board 3,699 items long and display none of them.
      One fifth is registered rather than fitted.
    * **B3** is the cut's cost to the **contract**, which is the board the product ships. It is an absolute number of
      writes and not a share, and it is the only bar in this lane that can be failed by a `MAX_ITEMS` change rather
      than by a rule — which is why it is registered on a round that changes neither.

    B2 is evaluated on the scope B1 selected, and the selection is by **displayed writes** rather than by the hidden
    share: the rule the round would ship is the one that survives the cut with more of the evaluator's writes, and a
    scope cannot qualify for the visibility test by showing fewer of them.

    `floor` selects the third bar's shape. `None` is R232's tolerance around the contract's difference; `True` is
    R233's floor at the contract board's own other window on the same measurement; a number is R234's floor at a level
    measured by a previous round, which is the only way a rendering rule can be asked whether it cost the board it
    renders.
    """
    display = summary.get("display") or {}
    if not display:
        return {"holds": False, "reason": "no episode carried a displayed measurement"}
    required = summary["discharged"]
    if not required or not summary["graded"]:
        return {"holds": False, "reason": "no episode discharged a required write, so no bar can be evaluated"}
    rates = {name: display[name]["displayed"] / required for name in DISPLAY_SCOPES}
    passers = [name for name in DISPLAY_SCOPES if rates[name] >= coverage]
    b1 = bool(passers)
    # The visibility test needs a subject even when the coverage bar refused both scopes, or a round that fails B1
    # reports its cost column as `None` and a reader cannot tell "hidden nothing" from "not evaluated". So the subject
    # is the best scope that passed, and failing that the best scope there is — and `passers` says which case it is.
    best = max(DISPLAY_SCOPES, key=lambda name: (display[name]["displayed"], -display[name]["hidden"]))
    chosen = max(passers, key=lambda name: (display[name]["displayed"], -display[name]["hidden"])) if passers else best
    b2 = (display[chosen]["hiddenShare"] or 0.0) <= hidden
    full = summary["boards"]["request"]["covered"]
    difference = display["request"]["displayed"] - full
    # Two forms, because two registrations ask different questions of the same column. R232 asked whether the *window*
    # moved the contract, and a tolerance around a difference is the right shape for that — it was the reference, not
    # the shape, that was wrong. R233 asks whether an *ordering* cost the contract anything, and the right shape for
    # that is a floor at the level the previous reading measured: an ordering can only be judged against the board it
    # reorders, and a tolerance around zero would let it lose three writes without a finding. R234 asks the same
    # question of a *fold*, but the floor is a number rather than `True`: the level a fold must not fall below was
    # measured **before the fold existed** (R233's 463), so re-deriving it from the folded board would be measuring the
    # treatment's own baseline — the defect the audit record 34.329 caught when a floor was taken from another grid's constant.
    base = display["request"]["other"] if floor is True else floor
    b3 = (display["request"]["displayed"] >= base) if floor is not None else (abs(difference) <= tax)
    hiddenTest = {
        "holds": b2,
        "scope": chosen,
        "passed": bool(passers),
        "hidden": display[chosen]["hidden"],
        "reached": display[chosen]["reached"],
        "hiddenShare": display[chosen]["hiddenShare"],
        "bar": hidden,
    }
    reading_ = {
        "B1_displayed": {
            "holds": b1,
            "rates": rates,
            "bar": coverage,
            "required": required,
            "passers": passers,
        },
    }
    if floor is None:
        reading_["B2_hidden"] = hiddenTest
        reading_["B3_displayTax"] = {
            "holds": b3,
            "displayed": display["request"]["displayed"],
            "against": full,
            "tax": difference,
            "bar": tax,
            # The attribution column, and the reason B3 can be read at all: `reached` is the same board **without** the
            # cut, so a tax that is entirely `reached - displayed` is the cap, and a gap between `reached` and `full`
            # is the moment the board was built rather than the window it was rendered in.
            "moment": display["request"]["reached"],
        }
    else:
        reading_["B2_contract"] = {
            "holds": b3,
            "displayed": display["request"]["displayed"],
            "against": full,
            "tax": difference,
            "floor": base,
            "moment": display["request"]["reached"],
        }
        reading_["B3_hidden"] = hiddenTest
    reading_["holds"] = b1 and b2 and b3
    return reading_


def render(reading: dict, scope: str = "strict") -> str:
    """The reading as sentences, in the order the bars are written.

    Every board is printed on every run, including the three the bar was not evaluated over: the round's finding is a
    *trade* between boards, and a reader who saw only the chosen one would see a score rather than a trade.
    """
    def share(value) -> str:
        return "n/a" if value is None else f"{value:.1%}"

    def signed(value) -> str:
        return "n/a" if value is None else f"{value:+.1%}"

    boards = reading["boards"]
    # R232 reads a rendering: its chosen board is R231's, because the round's claim is about *that* rule's coverage and
    # the displayed columns carry the cut. `boards["displayed"]` does not exist and never will — a rendering is not a
    # board, and pretending otherwise would put a column in the table that no transcript can produce.
    chosen = boards["clause" if scope in ("displayed", "ordered", "grouped") else scope]
    requested = boards["request"]
    paired = reading["paired"]
    bar = reading["bar"]
    lines = [
        f"{reading['episodes']} episode(s), {reading['graded']} of them graded with a discharged write, "
        f"{reading['discharged']}/{reading['required']} required write(s) discharged, "
        f"{reading['writes']} successful write(s) in all",
        f"{'board':9s} {'covered':>7s} {'coverage':>8s} {'complete':>8s} {'unacc':>6s} {'over':>5s} "
        f"{'items':>6s} {'open':>5s} {'unneeded':>8s} {'precision':>9s}",
    ]
    for name in ("strict", "loose", "ask", "askAll", "admitted", "clause", "request"):
        one = boards[name]
        lines.append(
            f"{name:9s} {one['covered']:7d} {share(one['coverage']):>8s} {one['complete']:8d} "
            f"{one['unaccounted']:6d} {one['overCredit']:5d} {one['items']:6d} {one['open']:5d} "
            f"{one['openUnneeded']:8d} {share(one['precision']):>9s}"
        )
    lines.append(
        f"coverage delta {signed(paired['coverageDelta'])} against the request board; "
        f"episodes complete gained {paired['episodesCompleteGained']}, lost {paired['episodesCompleteLost']}"
    )
    if reading.get("display"):
        # R232's two tables: what each board reached at the moment of the write, and what survived the cut. Printed
        # before the bars because the bars are sentences about these four numbers, and a reader who saw the verdict
        # first would take it for a level rather than for the difference between two windows on one board.
        lines.append(
            f"{'display':9s} {'required':>8s} {'reached':>7s} {'shown':>5s} {'hidden':>6s} {'hidden%':>7s} "
            f"{'items/call':>10s}"
        )
        for name in DISPLAY_SCOPES:
            one = reading["display"][name]
            per_call = "n/a" if one["itemsPerCall"] is None else f"{one['itemsPerCall']:.2f}"
            lines.append(
                f"{name:9s} {one['required']:8d} {one['reached']:7d} {one['displayed']:5d} {one['hidden']:6d} "
                f"{share(one['hiddenShare']):>7s} {per_call:>10s}"
            )
    if scope == "admitted" and reading.get("contractLost"):
        # R230's diagnosis, printed by the scope rather than by the bar: a reading whose bar has no tests is still a
        # reading, and the sentence explains a *loss* the bars cannot see. Kept off a clause reading on purpose —
        # that number is about the turn filter's refusals, and this round has no filter.
        lines.append(
            f"the contract's turn is not turn one in {reading['contractLater']} episode(s) — the first turn stated no "
            f"ask — and the filter refused that very turn in {reading['contractLost']} of them"
        )
    if "B1_displayed" in bar:
        # R232's bars. B1 prints both scopes because the round was registered as a comparison; B3 prints the uncut
        # moment beside the cut so that a tax can be attributed to the window rather than to the clock.
        lines.append(
            f"B1 displayed  {'holds' if bar['B1_displayed']['holds'] else 'FAILS'} "
            f"({', '.join(f'{name} {share(rate)}' for name, rate in bar['B1_displayed']['rates'].items())} of "
            f"{bar['B1_displayed']['required']} required write(s) shown, against a bar of "
            f"{bar['B1_displayed']['bar']:.3f})"
        )
        def visibility_line(one: dict, letter: str) -> str:
            scope_name = one["scope"] or "no scope"
            return (
                f"{letter} hidden     {'holds' if one['holds'] else 'FAILS'} "
                f"({one['hidden']} of {one['reached']} reached write(s) hidden on {scope_name}, "
                f"{share(one['hiddenShare'])}, against a bar of {one['bar']:g}"
                f"{'' if one['passed'] else '; no scope cleared the coverage bar, so this is the best one'})"
            )

        if "B2_contract" in bar:
            second = bar["B2_contract"]
            lines.append(
                f"B2 contract   {'holds' if second['holds'] else 'FAILS'} "
                f"({second['displayed']} shown against a floor of {second['floor']}, tax {second['tax']:+d}, "
                f"{second['moment']} reached without the cut)"
            )
        else:
            lines.append(visibility_line(bar["B2_hidden"], "B2"))
        third = bar.get("B3_displayTax")
        if third is not None:
            lines.append(
                f"B3 display tax {'holds' if third['holds'] else 'FAILS'} "
                f"({third['tax']:+d} write(s) on the contract: {third['displayed']} shown against "
                f"{third['against']} covered uncut, {third['moment']} reached without the cut, within {third['bar']})"
            )
        else:
            lines.append(visibility_line(bar["B3_hidden"], "B3"))
    elif "B2_efficiency" in bar:
        # R231's bars, printed with their own denominators. The efficiency line is the one the round was built around,
        # so it is printed as a ratio and a budget together: a reader who saw only the ratio could not tell whether a
        # rule bought one item for one write or twenty.
        lines.append(
            f"B1 recovery   {'holds' if bar['B1_recovery']['holds'] else 'FAILS'} "
            f"({bar['B1_recovery']['recovered']} of {bar['B1_recovery']['against']} later-turn writes recovered, "
            f"{share(bar['B1_recovery']['recovery'])}, against a bar of {bar['B1_recovery']['bar']:.2f})"
        )
        per_write = bar["B2_efficiency"]["perWrite"]
        lines.append(
            f"B2 efficiency {'holds' if bar['B2_efficiency']['holds'] else 'FAILS'} "
            f"({bar['B2_efficiency']['added']} item(s) over the contract for {bar['B2_efficiency']['recovered']} "
            f"rescued write(s), {'n/a' if per_write is None else f'{per_write:.2f}'} each against a budget of "
            f"{bar['B2_efficiency']['budget']:.0f})"
        )
        lines.append(
            f"B3 coverage   {'holds' if bar['B3_coverage']['holds'] else 'FAILS'} "
            f"({share(bar['B3_coverage']['coverage'])} against a bar of {bar['B3_coverage']['bar']:.3f}, request "
            f"board {share(bar['B3_coverage']['againstRequest'])})"
        )
        # The invariant the audit record 34.324 asked every later rule to state, printed as a count rather than left to prose:
        # the contract's turn is read whole, so this board's asks contain the contract's.
        lines.append(
            f"the contract's turn is read whole in {reading['clauseWholeTurns']} episode(s); the boundary dropped "
            f"{reading['clauseOffered'] - reading['clauseKept']} of the {reading['clauseOffered']} ask(s) the parser "
            f"offers across {reading['turns']} user turn(s) — the ones only inheritance reached"
        )
    elif "B1_recovery" in bar:
        # R230's bars read over different units — writes rescued, items spent, writes covered — so they are printed
        # with their own denominators rather than through R228's more-covered-than-what shape. `skippedTurns` is on
        # the noise line because the filter's cost is the turns it refused, and a reader who saw only the item count
        # would be pricing the rule by its output rather than by its decisions.
        lines.append(
            f"B1 recovery   {'holds' if bar['B1_recovery']['holds'] else 'FAILS'} "
            f"({bar['B1_recovery']['recovered']} of {bar['B1_recovery']['against']} later-turn writes recovered, "
            f"{share(bar['B1_recovery']['recovery'])}, against a bar of {bar['B1_recovery']['bar']:.2f})"
        )
        lines.append(
            f"B2 noise      {'holds' if bar['B2_noise']['holds'] else 'FAILS'} "
            f"({bar['B2_noise']['items']} items against {bar['B2_noise']['against']:.0f}, twice the request board's "
            f"{bar['B2_noise']['requestItems']}; {reading['skippedTurns']} of {reading['turns']} turn(s) were answers)"
        )
        lines.append(
            f"B3 coverage   {'holds' if bar['B3_coverage']['holds'] else 'FAILS'} "
            f"({share(bar['B3_coverage']['coverage'])} against a bar of {bar['B3_coverage']['bar']:.3f}, request "
            f"board {share(bar['B3_coverage']['againstRequest'])})"
        )
    elif "B1_settlement" in bar:
        lines.append(
            f"B1 settlement  {'holds' if bar['B1_settlement']['holds'] else 'FAILS'} "
            f"({chosen['covered']} vs {requested['covered']} covered, {chosen['complete']} vs "
            f"{requested['complete']} episodes complete)"
        )
        lines.append(
            f"B2 accusation  {'holds' if bar['B2_accusation']['holds'] else 'FAILS'} "
            f"({chosen['unaccounted']} unaccounted vs {requested['unaccounted']})"
        )
        if "B3_openTax" in bar:
            lines.append(
                f"B3 open tax    {'holds' if bar['B3_openTax']['holds'] else 'FAILS'} "
                f"({chosen['openUnneededPerEpisode']:.2f} unneeded open item(s) per episode vs "
                f"{bar['B3_openTax']['requiredPerEpisode']:.2f} required write(s) per episode)"
            )
        else:
            lines.append(
                f"B3 soundness   {'holds' if bar['B3_soundness']['holds'] else 'FAILS'} "
                f"({share(chosen['precision'])} of ticks backed by a graded write against a bar of "
                f"{bar['B3_soundness']['bar']:.2f})"
            )
    else:
        # A bar that was never evaluated has no tests to print, and printing nothing would read as a pass.
        lines.append(f"bars          not evaluated — {bar.get('reason', 'no bar is reported')}")
    if reading["unknownTools"]:
        lines.append(f"tools no rule classifies: {', '.join(reading['unknownTools'])}")
    if reading["dropped"]:
        lines.append(f"{reading['dropped']} result(s) had no pending call — the document is truncated")
    return "\n".join(lines)


def _digest(path: str) -> str:
    """The sha256 of a file, so a reading says which bytes it was taken from."""
    import hashlib

    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def note(failed: list, name: str, condition) -> None:
    """Record an assertion that did not hold. A function rather than a closure, so that the branch which records a
    failure is exercised by the suite: a self-test whose failure path is never run is a suite that cannot fail."""
    if not condition:
        failed.append(name)


def check_manifest(reading: dict) -> list:
    """Whatever about a saved reading does not add up, as a list of sentences.

    A reading is an arithmetic claim and the documents quote its parts. Every audit entry this repository has written
    in the last three rounds was a quantity that a document asserted and an artefact did not carry, so the parts are
    checked against each other rather than against the prose: the boards must agree on the denominator, the taxonomy
    must sum to the writes it explains, and a bar must be the one its own numbers imply.
    """
    problems: list = []
    boards = reading.get("boards") or {}
    graded = reading.get("graded")
    if not boards or not graded:
        return ["the reading carries no board or no graded episode"]
    for name, one in boards.items():
        if one["covered"] > (one["credited"] or 0):
            problems.append(f"{name}: more covered writes than credited calls")
        if one["open"] > one["items"]:
            problems.append(f"{name}: more open items than items")
        if one["openUnneeded"] > one["open"]:
            problems.append(f"{name}: more unneeded open items than open items")
        if one["overCredit"] > (one["credited"] or 0):
            problems.append(f"{name}: more over-credited calls than credited calls")
        if one["covered"] + one["overCredit"] != (one["credited"] or 0):
            problems.append(f"{name}: covered plus over-credited does not equal credited")
        if one["complete"] > graded:
            problems.append(f"{name}: more complete episodes than graded episodes")
        if one["coverage"] is not None and reading.get("discharged"):
            expected = one["covered"] / reading["discharged"]
            if abs(one["coverage"] - expected) > 1e-9:
                problems.append(f"{name}: coverage is not covered over discharged")
    ask = boards.get("ask") or {}
    taxonomy = ask.get("unaccountedBy") or {}
    if taxonomy:
        if sum(taxonomy.values()) != ask.get("unaccounted"):
            problems.append("the taxonomy does not sum to the writes it explains")
    for name, one in boards.items():
        if one.get("unaccountedBy") and sum(one["unaccountedBy"].values()) != one["unaccounted"]:
            problems.append(f"{name}: the taxonomy does not sum to its unaccounted writes")
    late = reading.get("lateWrites")
    if late is not None:
        # Recovery is a subset count and is written over the same denominator on every board. A board that recovered
        # more writes than the conversation discloses is a board credited twice, which is the defect the position
        # pairing was rebuilt to remove (the audit record 34.320).
        for name, one in boards.items():
            if one.get("recoveredFromLate") is not None and one["recoveredFromLate"] > late:
                problems.append(f"{name}: more writes recovered from later turns than the conversation discloses")
        admitted = boards.get("admitted") or {}
        if reading.get("recovered") is not None and admitted.get("recoveredFromLate") is not None:
            if reading["recovered"] != admitted["recoveredFromLate"]:
                problems.append("the recovery column is not the admitted board's")
    if reading.get("clauseOffered") is not None:
        if reading.get("clauseKept", 0) > reading["clauseOffered"]:
            problems.append("the boundary kept more asks than the parser offered")
        clause = boards.get("clause") or {}
        if clause.get("items") is not None and reading.get("clauseKept", 0) < clause["items"]:
            # Folding across turns can only remove items, so a board holding more items than the rule kept is a board
            # that read something the rule did not admit.
            problems.append("the clause board holds more items than the boundary kept")
    display = reading.get("display")
    if display is not None:
        # R232's block is three counts and two ratios over one denominator, and every one of them is a number a
        # document will quote. Checked as arithmetic rather than trusted, for the reason this function exists.
        for name, one in display.items():
            if one["displayed"] > one["reached"]:
                problems.append(f"display/{name}: more writes shown than reached")
            if one["reached"] > one["required"]:
                problems.append(f"display/{name}: more writes reached than required")
            if one["hidden"] != one["reached"] - one["displayed"]:
                problems.append(f"display/{name}: hidden is not reached less shown")
            if one["reached"] and abs((one["hiddenShare"] or 0.0) - one["hidden"] / one["reached"]) > 1e-9:
                problems.append(f"display/{name}: hidden share is not hidden over reached")
            if one["required"] and abs((one["shownShare"] or 0.0) - one["displayed"] / one["required"]) > 1e-9:
                problems.append(f"display/{name}: shown share is not shown over required")
        if reading.get("discharged") and any(one["required"] != reading["discharged"] for one in display.values()):
            # Both scopes are measured over the same graded writes, so a scope that reports a different denominator is
            # a scope that lost a write — the pairing defect this lane rebuilt R230's columns to remove.
            problems.append("display: the two scopes disagree on the number of graded writes")
    bar = reading.get("bar") or {}
    if bar.get("holds") and any(value.get("holds") is False for value in bar.values() if isinstance(value, dict)):
        problems.append("the bar holds while one of its tests does not")
    if "B1_displayed" in bar and display:
        required = reading.get("discharged")
        for name, rate in bar["B1_displayed"]["rates"].items():
            if required and abs(rate - display[name]["displayed"] / required) > 1e-9:
                problems.append(f"B1 displayed: the rate for {name} is not its shown writes over discharged")
        passers = [name for name in bar["B1_displayed"]["rates"] if bar["B1_displayed"]["rates"][name] >= bar["B1_displayed"]["bar"]]
        if sorted(passers) != sorted(bar["B1_displayed"]["passers"]):
            problems.append("B1 displayed: the passing scopes are not the ones over the bar")
        if bar["B1_displayed"]["holds"] != bool(bar["B1_displayed"]["passers"]):
            problems.append("B1 displayed: holds disagrees with whether any scope passed")
        difference = display["request"]["displayed"] - (
            reading.get("boards", {}).get("request", {}).get("covered") or 0)
        tax_bar = bar.get("B3_displayTax")
        if tax_bar is not None:
            if tax_bar["tax"] != difference:
                problems.append("B3 display tax: the tax is not the contract's shown writes less its full coverage")
            if tax_bar["holds"] != (abs(difference) <= tax_bar["bar"]):
                problems.append("B3 display tax: holds disagrees with the absolute difference")
        contract = bar.get("B2_contract")
        if contract is not None:
            if contract["tax"] != difference:
                problems.append("B2 contract: the tax is not the contract's shown writes less its full coverage")
            if contract["holds"] != (display["request"]["displayed"] >= contract["floor"]):
                problems.append("B2 contract: holds disagrees with the floor")
            if reading.get("unfolded") is not None and contract["floor"] != reading["unfolded"]:
                # A floor pinned as a number is the one bar in this lane a reader cannot re-derive from the board it
                # is printed beside, so it is checked against the column it was measured from. R234's floor is the
                # contract's level **before** the fold; a reading whose floor is not that measurement is a hand edit.
                problems.append("B2 contract: the floor is not the contract's unfolded level")
        # Indexed rather than guarded: both registrations carry one, under one name or the other, so a bar without a
        # hidden test would be a bar this checker has never been given — and the KeyError says so where a silent
        # `if` would have reported a reading that adds up.
        hidden_bar = bar["B2_hidden"] if "B2_hidden" in bar else bar["B3_hidden"]
        one = display[hidden_bar["scope"]]
        if one["hiddenShare"] is not None and abs(hidden_bar["hiddenShare"] - one["hiddenShare"]) > 1e-9:
            problems.append("the hidden share under test is not the chosen scope's")
        if hidden_bar["hidden"] != one["hidden"]:
            problems.append("the hidden count under test is not the chosen scope's")
    return problems


def _report(failed: list) -> int:
    """The names of the assertions that failed, or a line saying they all held."""
    if failed:
        print("FAILED:")
        for name in failed:
            print(f"  {name}")
        return 1
    print("read anchor: all assertions hold")
    return 0


def _call(name: str, **arguments) -> dict:
    """One assistant message carrying one call, in the shape τ² writes."""
    return {"role": "assistant", "content": "", "tool_calls": [{"name": name, "arguments": arguments}]}


def _result(content, error=False) -> dict:
    """One tool message, in the shape τ² writes."""
    return {"role": "tool", "content": content, "error": error}


def self_test() -> int:
    """Assertions over episodes small enough to check by eye."""
    failed: list = []

    def check(name: str, condition) -> None:
        note(failed, name, condition)

    # Every retail tool this module has ever seen is classified. The corpus's own list is the check, because a tool
    # nobody classified is a tool the rule silently treated as a non-read.
    board_module = _board()
    # The sibling import repairs `sys.path` for the reason its docstring gives, and under `-m coverage run` the path is
    # already repaired by the interpreter — so the repair is tested by taking it away rather than by trusting it.
    here = os.path.dirname(os.path.abspath(__file__))
    saved = list(sys.path)
    sys.path[:] = [entry for entry in sys.path if entry != here]
    try:
        check("the sibling import repairs the path it needs", _board().__name__ == "goal_board")
    finally:
        sys.path[:] = saved
    toolset = set(board_module.FAMILIES) | set(OPENS) | set(LOOKUPS) | set(OPENS_NOTHING)
    check("every retail tool is classified", {
        "get_order_details", "get_product_details", "get_user_details", "find_user_id_by_name_zip",
        "return_delivered_order_items", "modify_pending_order_items", "exchange_delivered_order_items",
        "find_user_id_by_email", "cancel_pending_order", "modify_pending_order_address", "transfer_to_human_agents",
        "calculate", "modify_user_address", "get_item_details", "list_all_product_types",
        "modify_pending_order_payment",
    } <= toolset)

    check("an order id is a record", record_of({"order_id": "#W1234567"}) == ("order", "#W1234567"))
    check("a user id is a record", record_of({"user_id": "mia_garcia_4516"}) == ("user", "mia_garcia_4516"))
    check("an item id is not a record", record_of({"item_ids": ["1"], "new_item_ids": ["2"]}) is None)
    check("a summary is not a record", record_of({"summary": "the customer asked for a human"}) is None)
    check("arguments that are not a dict name no record", record_of("not a dict") is None)
    check("an empty id names no record", record_of({"order_id": ""}) is None)

    # An episode that opens an order and cancels it: the read board credits the call, and so does the request board
    # once the request has been read for an ask.
    order = '{"order_id": "#W1234567", "user_id": "mia_garcia_4516", "items": []}'
    opened_then_written = [
        {"role": "user", "content": "Please cancel my order #W1234567."},
        _call("get_order_details", order_id="#W1234567"),
        _result(order),
        _call("cancel_pending_order", order_id="#W1234567", reason="no longer needed"),
        _result(order),
    ]
    entry = ledger(opened_then_written)
    strict = board(entry, "strict")
    # The order is opened; the account the order names is only listed, because the episode holds the order's state and
    # not the account's. That distinction is what keeps a user record's five orders from becoming five items.
    check("the read opens the order it names, and only it", len(strict["items"]) == 1)
    check("the account the order names is known but not open", board(entry, "loose")["items"][0]["record"][0] == "order")
    check("the cancel is credited", len(strict["credited"]) == 1)
    check("nothing is unaccounted", not strict["unaccounted"])
    check("nothing is left open", not strict["open"])

    # A write to an order the episode never opened is the one failure this rule can produce, and it is not hidden.
    written_unread = [
        {"role": "user", "content": "Cancel both of my orders."},
        _call("cancel_pending_order", order_id="#W1234567", reason="duplicate"),
        _result("{}"),
    ]
    blind = board(ledger(written_unread), "strict")
    check("a write to a record nobody read is unaccounted", len(blind["unaccounted"]) == 1)
    check("and it credits nothing", not blind["credited"])

    # The listing rule: an order id inside the user record is *known* but not *opened*, which is the only difference
    # between the two scopes.
    user = '{"user_id": "mia_garcia_4516", "orders": ["#W1234567", "#W7654321"]}'
    listed = [
        {"role": "user", "content": "Cancel the lamp order."},
        _call("get_user_details", user_id="mia_garcia_4516"),
        _result(user),
        _call("cancel_pending_order", order_id="#W7654321", reason="customer changed their mind"),
        _result("{}"),
    ]
    listed_entry = ledger(listed)
    check("strict does not open an order that was only listed", len(board(listed_entry, "strict")["items"]) == 1)
    check("and therefore does not credit a write to it", not board(listed_entry, "strict")["credited"])
    check("loose opens it", len(board(listed_entry, "loose")["items"]) == 3)
    check("and credits the write", len(board(listed_entry, "loose")["credited"]) == 1)

    # A lookup opens the record its result names, and a payment method is not a record.
    lookup = [
        {"role": "user", "content": "Change the address on my account."},
        _call("find_user_id_by_name_zip", first_name="Mia", last_name="Garcia", zip="60614"),
        _result("mia_garcia_4516"),
        _call("modify_user_address", user_id="mia_garcia_4516", address1="1 Main St", zip="60614"),
        _result("{}"),
    ]
    found = board(ledger(lookup), "strict")
    check("a lookup opens the user it returns", len(found["items"]) == 1)
    check("and the address change is credited to it", len(found["credited"]) == 1)
    check("a payment method id is not a user", not USER.match("credit_card_9513926"))

    # A transfer names no record, so it is neither credited nor accused. The bucket exists because calling it
    # unrequested would charge the board for the one call a refusal task exists to produce.
    transfer = [
        {"role": "user", "content": "I want to speak to a human."},
        _call("transfer_to_human_agents", summary="customer asked for a representative"),
        _result("{}"),
    ]
    handed = board(ledger(transfer), "strict")
    check("a transfer is unbound rather than unaccounted", len(handed["unbound"]) == 1 and not handed["unaccounted"])

    # A failed call changed nothing. Crediting it would be the board saying done about a change the environment
    # refused, which is the failure `receipts_of` already refuses for the request board.
    refused = [
        {"role": "user", "content": "Cancel my order."},
        _call("get_order_details", order_id="#W1234567"),
        _result(order),
        _call("cancel_pending_order", order_id="#W1234567", reason="x"),
        _result('{"error": "order is delivered"}', error=True),
    ]
    check("a refused cancel credits nothing", not board(ledger(refused), "strict")["credited"])

    # An unclassified tool is reported rather than dropped.
    strange = [{"role": "assistant", "content": "", "tool_calls": [{"name": "teleport", "arguments": {}}]},
               _result("{}")]
    check("an unknown tool is reported", ledger(strange)["unknown"] == ["teleport"])
    check("a result with no pending call is counted as dropped", ledger([_result("{}")])["dropped"] == 1)

    # Discharge is one-to-one on family **and** record.
    writes = ledger(opened_then_written)["writes"]
    required = [{"name": "cancel_pending_order", "family": "cancel", "record": ("order", "#W1234567")}]
    done = discharge(writes, required)
    check("a required write on the record is discharged", done["discharged"] == 1)
    other = [{"name": "cancel_pending_order", "family": "cancel", "record": ("order", "#W9999999")}]
    check("a required write on another record is not", discharge(writes, other)["discharged"] == 0)
    twice = [
        {"role": "user", "content": "cancel"},
        _call("cancel_pending_order", order_id="#W1", reason="a"),
        _result("{}"),
        _call("cancel_pending_order", order_id="#W1", reason="b"),
        _result("{}"),
    ]
    check("a second cancel of the same order is one discharge",
          discharge(ledger(twice)["writes"], [{"name": "cancel_pending_order", "family": "cancel",
                                               "record": ("order", "#W1")}])["discharged"] == 1)
    check("a requirement that names no record is matched by family",
          discharge(ledger(transfer)["writes"], [{"name": "transfer_to_human_agents", "family": "transfer",
                                                  "record": None}])["discharged"] == 1)

    # The evaluator's list is read from the evaluator's own document, and a task without one contributes nothing.
    task = {"id": "1", "evaluation_criteria": {"actions": [
        {"name": "cancel_pending_order", "arguments": {"order_id": "#W1234567"}},
        {"name": "get_order_details", "arguments": {"order_id": "#W1234567"}},
    ]}}
    check("only the write families are required", [one["family"] for one in required_writes(task)] == ["cancel"])
    check("a task without criteria requires nothing", required_writes({"id": "2"}) == [])
    check("a task that is not a dict requires nothing", required_writes(None) == [])

    # The comparison, end to end, over two episodes that differ in the way the bar is about: one where the request's
    # words and the receipt's product meet, and one where only the record does.
    document = {
        "tasks": [
            task,
            {"id": "2", "evaluation_criteria": {"actions": [
                {"name": "return_delivered_order_items", "arguments": {"order_id": "#W7654321"}},
            ]}},
        ],
        "simulations": [
            {"id": "s1", "task_id": "1", "messages": opened_then_written},
            {"id": "s2", "task_id": "2", "messages": [
                {"role": "user", "content": "I want to send back the thing I bought last week."},
                _call("get_order_details", order_id="#W7654321"),
                _result('{"order_id": "#W7654321", "user_id": "mia_garcia_4516", "items": [{"name": "Desk Lamp"}]}'),
                _call("return_delivered_order_items", order_id="#W7654321", item_ids=["1"], payment_method_id="c"),
                _result("{}"),
            ]},
            {"id": "s3", "task_id": "1", "messages": []},
        ],
    }
    reading = compare(document)
    check("an empty episode is skipped, not counted as unticked", reading["episodes"] == 2 and reading["skipped"] == 1)
    check("both boards credit the first episode", reading["boards"]["strict"]["covered"] == 2)
    check("the read board also credits the second", reading["boards"]["strict"]["coverage"] == 1.0)
    check("the request board misses the one the words never named",
          reading["boards"]["request"]["coverage"] < reading["boards"]["strict"]["coverage"])
    check("the paired delta is positive", reading["paired"]["coverageDelta"] > 0)
    check("the bar evaluates", reading["bar"]["holds"] is True)
    check("and the settlement bar is the one that carried it", reading["bar"]["B1_settlement"]["holds"] is True)

    # The reading is rendered, not summarised by hand.
    text = render(reading)
    check("the reading states its denominator", "graded with a discharged write" in text)
    check("the reading names all three boards", "strict" in text and "loose" in text and "request" in text)
    check("the reading states the three bars", "B1" in text and "B2" in text and "B3" in text)
    check("the reading names every board it prints",
          all(name in text for name in ("strict", "loose", "ask", "askAll", "request")))
    check("a clean reading names no unknown tool", "tools no rule classifies" not in text)
    check("an unknown tool is named when there is one",
          "tools no rule classifies" in render({**reading, "unknownTools": ["teleport"]}))
    check("a dropped result is named when there is one", "truncated" in render({**reading, "dropped": 1}))
    check("the ask scope evaluates its own third bar", "B3 soundness" in render(compare(document, "ask"), "ask"))
    check("a clean reading names no unknown tool", "tools no rule classifies" not in text)
    check("an unknown tool is named when there is one",
          "tools no rule classifies" in render({**reading, "unknownTools": ["teleport"]}))
    check("a dropped result is named when there is one", "truncated" in render({**reading, "dropped": 1}))

    # A bar that cannot fail is not a bar: B3 has to be able to say no, so a board whose open tax runs away is refused.
    listed_grid = {
        "tasks": [task],
        "simulations": [
            {"id": "s1", "task_id": "1", "messages": [
                {"role": "user", "content": "cancel"},
                _call("get_user_details", user_id="mia_garcia_4516"),
                _result('{"user_id": "mia_garcia_4516", "orders": ["#W1111111", "#W2222222", "#W3333333", '
                        '"#W4444444", "#W5555555"]}'),
                _call("cancel_pending_order", order_id="#W1234567", reason="x"),
                _result("{}"),
            ]},
        ],
    }
    greedy = compare(listed_grid, scope="loose")
    check("a loose board that opens five items for one write fails the open tax",
          greedy["bar"]["B3_openTax"]["holds"] is False)
    check("and it is the open tax that refuses it, not the settlement bar alone",
          greedy["bar"]["B3_openTax"]["openUnneededPerEpisode"] == 6)
    tight = compare(listed_grid, scope="strict")
    check("the strict board on the same episode keeps the tax inside the bar",
          tight["bar"]["B3_openTax"]["holds"] is True)
    check("and the two scopes differ only through the listing rule",
          tight["boards"]["loose"]["items"] - tight["boards"]["strict"]["items"] == 5)

    # The command line, over documents this test writes.
    import tempfile

    def quiet(argv: list) -> int:
        # `argparse` reports a bad choice by raising `SystemExit`, and a suite that let it through would end the run
        # rather than record the assertion. The exit code is what the shell would see, so it is what is returned.
        import contextlib
        import io

        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            try:
                return main(argv)
            except SystemExit as exit_code:
                return int(exit_code.code or 0)

    def capture(argv: list) -> str:
        import contextlib
        import io

        buffer = io.StringIO()
        with contextlib.redirect_stdout(buffer), contextlib.redirect_stderr(io.StringIO()):
            try:
                main(argv)
            except SystemExit:
                pass
        return buffer.getvalue()

    with tempfile.TemporaryDirectory() as temporary:
        path = os.path.join(temporary, "grid.json")
        with open(path, "w", encoding="utf-8") as handle:
            json.dump(document, handle)
        check("the comparison runs from the command line", quiet(["--document", path]) == 0)
        check("a missing argument prints the usage", quiet([]) == 2)
        parsed = json.loads(capture(["--document", path, "--json"]))
        check("the json form parses", parsed["graded"] == 2)
        check("and carries both bars", parsed["bar"]["B1_settlement"]["holds"] is True)
        check("a scope of loose is honoured", quiet(["--document", path, "--scope", "loose"]) == 0)
        check("an unknown scope is refused", quiet(["--document", path, "--scope", "wide"]) == 2)
        check("a bar that holds exits zero", quiet(["--document", path, "--bar"]) == 0)
        check("a bad choice is refused by the parser", capture(["--document", path, "--scope", "wide"]) == "")
        failing = os.path.join(temporary, "greedy.json")
        with open(failing, "w", encoding="utf-8") as handle:
            json.dump(listed_grid, handle)
        check("a bar that fails exits one", quiet(["--document", failing, "--scope", "loose", "--bar"]) == 1)
        check("the ask scope runs end to end", quiet(["--document", path, "--scope", "ask"]) == 0)
        check("the admitted scope runs end to end", quiet(["--document", path, "--scope", "admitted"]) == 0)
        # A grid whose episodes never state anything after the first turn cannot evidence the recovery bar, and the
        # absence is a refusal rather than a pass — the fifth time this lane has had to say so, so it is a test.
        check("a grid with no later turn refuses the recovery bar",
              quiet(["--document", path, "--scope", "admitted", "--bar"]) == 1)
        check("and a replication that fails exits one too",
              quiet(["--document", path, "--replicate", failing, "--scope", "loose", "--bar"]) == 1)
        saved = os.path.join(temporary, "reading.json")
        check("the reading saves", quiet(["--document", path, "--save", saved]) == 0)
        check("and what it saved adds up", quiet(["--check", saved]) == 0)
        payload = json.loads(open(saved, encoding="utf-8").read())
        check("a saved reading names the bytes it came from", len(payload["document"]["sha256"]) == 64)
        check("and the size of them", payload["document"]["bytes"] > 0)
        with open(saved, "w", encoding="utf-8") as handle:
            json.dump({"boards": {}, "graded": 0}, handle)
        check("a manifest that does not add up fails", quiet(["--check", saved]) == 1)
        check("and says what is wrong", "no board" in capture(["--check", saved]))
        # The replication: the same document twice is the same reading, and a reading that fails its bar on either
        # grid is a reading that failed.
        check("a replication is reported", "replication" in capture(["--document", path, "--replicate", path]))

    def quiet_report(names: list) -> int:
        import contextlib
        import io

        with contextlib.redirect_stdout(io.StringIO()):
            return _report(names)

    check("the failing branch records the name", (lambda box: (note(box, "x", False), box == ["x"])[1])([]))
    check("a call with no name is not a record of anything",
          ledger([{"role": "assistant", "tool_calls": [{"arguments": {}}]},
                  {"role": "assistant", "tool_calls": [{"name": "", "arguments": {}}]}])["calls"] == 0)
    check("a read that opens nothing is classified as one",
          ledger([_call("calculate", expression="1+1"), _result("2")])["unknown"] == [])
    check("a lookup whose result is not an id opens nothing",
          ledger([_call("find_user_id_by_email", email="nobody@example.com"), _result("No user found.")])["events"]
          == [("lookup", "user")])
    check("an order result without an account lists nothing",
          [event for event, _ in ledger([_call("get_order_details", order_id="#W1234567"),
                                         _result('{"order_id": "#W1234567"}')])["events"]] == ["open"])
    check("an order result names its account as a listing",
          ("listed", ("user", "mia_garcia_4516")) in ledger([
              _call("get_order_details", order_id="#W1234567"), _result(order)])["events"])
    refused_scope = False
    try:
        board(entry, "wide")
    except ValueError:
        refused_scope = True
    check("an unknown scope is refused", refused_scope)
    check("a difference against a missing reading is missing", _delta(None, 1) is None and _delta(1, 2) == -1)
    failed_write = [
        {"role": "user", "content": "cancel"},
        _call("cancel_pending_order", order_id="#W1234567", reason="x"),
        _result('{"error": "delivered"}', error=True),
    ]
    check("a refused write discharges nothing",
          discharge(ledger(failed_write)["writes"], [{"name": "cancel_pending_order", "family": "cancel",
                                                      "record": ("order", "#W1234567")}])["discharged"] == 0)
    nothing_graded = compare({"tasks": [], "simulations": [
        {"id": "s", "task_id": "9", "messages": [
            {"role": "user", "content": "hello"},
            _call("get_order_details", order_id="#W1234567"), _result(order)]}]})
    check("a grid with nothing graded fails the bar rather than passing it",
          nothing_graded["bar"]["holds"] is False and "no episode" in nothing_graded["bar"]["reason"])

    # The ask board's three refusals, and the taxonomy of a miss that was disclosed after the first turn.
    disclosed = [
        {"role": "user", "content": "Please cancel my order #W1234567."},
        _call("get_order_details", order_id="#W1234567"),
        _result(order),
        {"role": "user", "content": "Actually, also return the lamp I bought."},
        _call("return_delivered_order_items", order_id="#W1234567", item_ids=["1"], payment_method_id="c"),
        _result("{}"),
    ]
    check("a write with no open ask of its family is unaccounted", ask_board(ledger(disclosed), disclosed)[
        "unaccounted"] == [0])
    check("and a family only a later turn states is classified as disclosed late",
          ask_board(ledger(disclosed), disclosed)["unaccountedBy"] == {"disclosedLater": 1})
    check("a refused call is not an unaccounted one", ask_board(ledger(failed_write), failed_write)["unaccounted"] == [])
    check("a transfer is unbound on the ask board too",
          ask_board(ledger(transfer), transfer)["unbound"] == [0])
    consumed = [
        {"role": "user", "content": "Cancel my order #W1234567."},
        _call("get_order_details", order_id="#W1234567"),
        _result(order),
        _call("cancel_pending_order", order_id="#W1234567", reason="a"),
        _result("{}"),
        _call("cancel_pending_order", order_id="#W1234567", reason="b"),
        _result("{}"),
    ]
    check("a second cancel of the same record finds the ask spent",
          ask_board(ledger(consumed), consumed)["unaccountedBy"] == {"consumed": 1})

    # R230. The admission rule is one character, so the tests are about the shapes it has to tell apart: a turn that
    # **answers** a question, a turn that follows a statement, and a turn that follows nothing.
    answered = [
        {"role": "user", "content": "Please cancel my order #W1234567."},
        _call("get_order_details", order_id="#W1234567"),
        _result(order),
        {"role": "assistant", "content": "I found #W1234567. Would you like me to cancel it?"},
        {"role": "user", "content": "Yes please, cancel the desk lamp order."},
        _call("cancel_pending_order", order_id="#W1234567", reason="customer asked"),
        _result("{}"),
    ]
    read = admitted_asks(answered)
    check("a turn that answers a question is not read", read["admitted"] == [0] and read["skipped"] == [1])
    check("and every user turn is counted, read or not", read["turns"] == 2)
    check("only the first turn's asks survive the filter", [item["family"] for item in read["asks"]] == ["cancel"])

    volunteered = [
        {"role": "user", "content": "Please cancel my order #W1234567."},
        _call("get_order_details", order_id="#W1234567"),
        _result(order),
        {"role": "assistant", "content": "The order is pending; I have not changed anything yet."},
        {"role": "user", "content": "Actually, also return the lamp I bought."},
        _call("return_delivered_order_items", order_id="#W1234567", item_ids=["1"], payment_method_id="c"),
        _result("{}"),
    ]
    check("a turn that follows a statement is read", admitted_asks(volunteered)["admitted"] == [0, 1])
    check("the admitted board credits the write that turn states",
          len(ask_board(ledger(volunteered), volunteered, "admitted")["credited"]) == 1)
    # …and the board this round is compared against cannot, which is the deficit the round exists to close.
    check("the request board leaves the same write unaccounted",
          ask_board(ledger(volunteered), volunteered)["unaccounted"] == [0])
    check("and R229's taxonomy names the cause",
          ask_board(ledger(volunteered), volunteered)["unaccountedBy"] == {"disclosedLater": 1})
    check("the taxonomy names the write, not only the count",
          ask_board(ledger(volunteered), volunteered)["unaccountedByPosition"] == {0: "disclosedLater"})

    # The three edges, each of which a plausible implementation gets wrong.
    check("a user turn with no assistant turn before it is read",
          admitted_asks([{"role": "user", "content": "cancel the lamp"},
                         {"role": "user", "content": "and the desk"}])["admitted"] == [0, 1])
    check("a question two turns back does not gate this turn, because the turn before it was a user turn",
          admitted_asks([{"role": "assistant", "content": "Which one?"},
                         {"role": "user", "content": "the lamp"},
                         {"role": "user", "content": "and the desk"}])["admitted"] == [0, 1])
    check("an assistant turn carrying only a tool call asks nothing",
          admitted_asks([{"role": "user", "content": "cancel it"},
                         {"role": "assistant", "tool_calls": [{"name": "get_order_details",
                                                               "arguments": {"order_id": "#W1234567"}}]},
                         {"role": "user", "content": "and return the desk"}])["admitted"] == [0, 1])
    empty = [{"role": "user", "content": "cancel"},
             {"role": "assistant", "content": "Which order?"},
             {"role": "user", "content": "   "}]
    check("an empty user turn is neither read nor counted as refused",
          admitted_asks(empty)["skipped"] == [] and admitted_asks(empty)["turns"] == 2)
    check("a first turn is read even when an assistant spoke before it",
          admitted_asks([{"role": "assistant", "content": "Hello! How can I help?"},
                         {"role": "user", "content": "cancel my order"}])["admitted"] == [0])
    # The second mechanism the reading found: the contract is not "turn one", it is "the first turn that states an
    # ask", and the two differ whenever an episode opens with a greeting. A filter that refuses that turn refuses the
    # contract — which is how a board that reads *more* turns can cover *fewer* writes.
    greeting = [
        {"role": "user", "content": "Hi!"},
        {"role": "assistant", "content": "Hello! Which order would you like to cancel?"},
        {"role": "user", "content": "Please cancel my order #W1234567."},
        _call("cancel_pending_order", order_id="#W1234567", reason="x"),
        _result("{}"),
    ]
    greeter = admitted_asks(greeting)
    check("a greeting states no ask", greeter["contract"] == 1)
    check("the contract's turn can be a turn the filter refuses", greeter["contractAdmitted"] is False)
    check("and the contract's own turn is still counted as a turn", greeter["turns"] == 2)
    contract_grid = compare({"tasks": [task],
                             "simulations": [{"id": "s", "task_id": "1", "messages": greeting}]}, "admitted")
    check("a grid whose contract turn was refused says so in the reading",
          "refused that very turn in 1 of them" in render(contract_grid, "admitted"))
    # …and the reason it has nothing to recover is that `request_of` had already fallen back to that turn: the write is
    # in the request board's contract, so it is not a later turn's deficit. It is a **loss**, and it is the whole of
    # the difference between the admitted board's 410 covered writes and the request board's 416.
    check("that grid is refused for having no later-turn write to recover",
          "no write was attributed" in contract_grid["bar"]["reason"])

    # The bar, end to end and in both directions. The negative control is the registration's own worry: a later turn
    # that is an answer states a requirement, and the filter that is supposed to rescue later turns must not rescue
    # this one — otherwise the "recovery" is the `askAll` board wearing a filter's name.
    late_answer = [
        {"role": "user", "content": "Please cancel my order #W1234567."},
        _call("get_order_details", order_id="#W1234567"),
        _result(order),
        {"role": "assistant", "content": "Anything else you would like me to look at?"},
        {"role": "user", "content": "I also want to return the lamp, on #W7654321."},
        _call("return_delivered_order_items", order_id="#W7654321", item_ids=["1"], payment_method_id="c"),
        _result("{}"),
    ]
    returns = {"id": "2", "evaluation_criteria": {"actions": [
        {"name": "return_delivered_order_items", "arguments": {"order_id": "#W7654321"}},
    ]}}
    refused_grid = compare({"tasks": [returns],
                            "simulations": [{"id": "s", "task_id": "2", "messages": late_answer}]}, "admitted")
    check("a later-turn write the filter refuses is counted as a loss",
          (refused_grid["lateWrites"], refused_grid["recovered"]) == (1, 0))
    check("and the recovery bar fails on it", refused_grid["bar"]["B1_recovery"]["holds"] is False)
    check("the grid is refused", refused_grid["bar"]["holds"] is False)
    lamp_return = {"id": "3", "evaluation_criteria": {"actions": [
        {"name": "return_delivered_order_items", "arguments": {"order_id": "#W1234567"}},
    ]}}
    won_grid = compare({"tasks": [lamp_return],
                        "simulations": [{"id": "s", "task_id": "3", "messages": volunteered}]}, "admitted")
    check("a later-turn write the filter admits is recovered",
          (won_grid["lateWrites"], won_grid["recovered"]) == (1, 1))
    check("and all three bars hold on it", won_grid["bar"]["holds"] is True)
    check("the admitted reading adds up", check_manifest(won_grid) == [])
    check("the admitted reading prints its own three bars", "B3 coverage" in render(won_grid, "admitted"))
    check("and names the cost of the filter", "turn(s) were answers" in render(won_grid, "admitted"))

    # The bars at their exact thresholds. A bar tested only far from its boundary is a bar whose boundary is unknown,
    # and this round's numbers are the boundary: 93 of 155, 1,940 items, 73.6%.
    def bar_of(recovered: int, late: int, items: int, coverage: float, requestItems: int = 970) -> dict:
        return admit_bar({
            "lateWrites": late,
            "recovered": recovered,
            "boards": {"admitted": {"items": items, "coverage": coverage},
                       "request": {"items": requestItems, "coverage": 0.636}},
        })

    check("recovery at exactly the bar holds", bar_of(93, 155, 1940, 0.736)["holds"] is True)
    check("one write below the recovery bar fails", bar_of(92, 155, 1940, 0.736)["B1_recovery"]["holds"] is False)
    check("one item above the noise bar fails", bar_of(93, 155, 1941, 0.736)["B2_noise"]["holds"] is False)
    check("coverage a hair under the bar fails", bar_of(93, 155, 1940, 0.7359)["B3_coverage"]["holds"] is False)
    blank = bar_of(0, 0, 10, 1.0)
    check("a grid with no later-turn write is refused rather than passed", blank["holds"] is False)
    check("and the refusal says why", "no write was attributed" in blank["reason"])
    ask_scope_refused = False
    try:
        ask_board(ledger(answered), answered, "wide")
    except ValueError:
        ask_scope_refused = True
    check("an unknown ask scope is refused rather than defaulted to the request", ask_scope_refused)
    # A printer that raises on the refusal is a printer that cannot report it, and the refusal is a result.
    check("a reading with nothing graded prints its refusal rather than raising",
          "not evaluated" in render(nothing_graded) and "n/a" in render(nothing_graded))
    with tempfile.TemporaryDirectory() as temporary:
        # The refusal has to survive the command line, not only the function: a bar that fails in Python and exits
        # zero from the shell is a gate nobody's CI can use.
        answered_path = os.path.join(temporary, "answered.json")
        with open(answered_path, "w", encoding="utf-8") as handle:
            json.dump({"tasks": [returns],
                       "simulations": [{"id": "s", "task_id": "2", "messages": late_answer}]}, handle)
        check("a grid whose later turn is an answer fails the bar and exits one",
              quiet(["--document", answered_path, "--scope", "admitted", "--bar"]) == 1)
        won_path = os.path.join(temporary, "won.json")
        with open(won_path, "w", encoding="utf-8") as handle:
            json.dump({"tasks": [lamp_return],
                       "simulations": [{"id": "s", "task_id": "3", "messages": volunteered}]}, handle)
        check("and a grid whose later turn is volunteered passes and exits zero",
              quiet(["--document", won_path, "--scope", "admitted", "--bar"]) == 0)

    # R231. The same fixture is the positive control, and it is the sharpest one available: the later turn states its
    # requirement in a clause that carries its own verb, so a boundary that admits self-naming clauses has to credit
    # exactly the write the turn filter's 16% could not reach.
    boundary = clause_asks(volunteered)
    check("the contract's turn is read whole and reported as such", boundary["wholeTurns"] == [0])
    check("a volunteered requirement names its own family and is admitted",
          [item["family"] for item in boundary["asks"]] == ["cancel", "return"])
    check("and the clause board credits the write the turn filter lost",
          (len(ask_board(ledger(volunteered), volunteered, "clause")["credited"]),
           ask_board(ledger(volunteered), volunteered)["unaccounted"]) == (1, [0]))
    # The negative control the round is built on: an object list continued across a comma is what the boundary drops,
    # because only inheritance reaches the second object. It is the cost the prereg predicted, measured on a fixture
    # small enough to check by eye.
    listed = clause_asks([{"role": "user", "content": "Please cancel my order #W1234567."},
                          {"role": "user", "content": "I want to return the lamp, the purple one."}])
    check("an object list continued across a clause is what the boundary drops",
          (listed["offered"], listed["kept"], listed["refusedInherited"]) == (3, 2, 1))
    check("and the turn it happened in is named", listed["partialTurns"] == [1])
    check("the boundary's own arithmetic adds up", boundary["offered"] - boundary["kept"]
          == boundary["refusedInherited"])
    check("a conversation that states no ask has no contract turn",
          clause_asks([{"role": "user", "content": "Hi there!"}])["containsContract"] is False)
    check("an empty turn is skipped by both admission rules alike",
          clause_asks(empty)["turns"] == admitted_asks(empty)["turns"] == 2)
    # The invariant the audit record 34.324 asked every later rule to state, asserted rather than described: the clause board reads
    # the contract's turn whole, so it cannot contain fewer asks than the contract and cannot cover fewer writes.
    kept_grid = compare({"tasks": [lamp_return],
                         "simulations": [{"id": "s", "task_id": "3", "messages": volunteered}]}, "clause")
    check("the clause board holds at least the contract's asks",
          kept_grid["boards"]["clause"]["items"] >= kept_grid["boards"]["request"]["items"])
    check("and covers at least the contract's writes",
          kept_grid["boards"]["clause"]["covered"] >= kept_grid["boards"]["request"]["covered"])
    check("the request board recovers nothing from later turns, by construction",
          kept_grid["boards"]["request"]["recoveredFromLate"] == 0)
    check("the clause reading adds up", check_manifest(kept_grid) == [])
    shown = render(kept_grid, "clause")
    check("the clause reading prints its efficiency bar", "B2 efficiency" in shown)
    check("and states the invariant as a count rather than as prose", "read whole in" in shown)
    check("and does not print the turn filter's diagnosis under its own heading",
          "refused that very turn" not in render(contract_grid, "clause"))

    # R231's bars at their exact thresholds, and one below. The efficiency budget is `1.5 x recovered`, so the boundary
    # is a fraction of an item and the two sides are one item apart — which is the only way to test a ratio honestly.
    def clause_bar_of(recovered: int, late: int, items: int, coverage: float, requestItems: int = 970) -> dict:
        return clause_bar([1], {
            "lateWrites": late,
            "boards": {"clause": {"items": items, "coverage": coverage, "recoveredFromLate": recovered},
                       "request": {"items": requestItems, "coverage": 0.636}},
        })

    check("recovery at the bar holds, with an item exactly at the efficiency budget",
          clause_bar_of(93, 155, 1109, 0.736)["holds"] is True)
    check("one item over the budget fails", clause_bar_of(93, 155, 1110, 0.736)["B2_efficiency"]["holds"] is False)
    check("one write under the recovery bar fails", clause_bar_of(92, 155, 1109, 0.736)["B1_recovery"]["holds"] is False)
    check("coverage a hair under the bar fails", clause_bar_of(93, 155, 1109, 0.7359)["B3_coverage"]["holds"] is False)
    # The defect a ratio invites, closed before the reading: adding nothing for nothing satisfies `0 <= 1.5 * 0`, which
    # is the degenerate rule passing the bar written to stop it (the audit record 34.323, mirrored).
    empty_rule = clause_bar_of(0, 155, 970, 0.736)
    check("a rule that rescues nothing cannot pass the efficiency bar by adding nothing",
          empty_rule["B2_efficiency"]["holds"] is False)
    check("and the ratio is reported as absent rather than as zero",
          empty_rule["B2_efficiency"]["perWrite"] is None)
    check("a grid with no later-turn write is refused rather than passed",
          "no write was attributed" in clause_bar([1], {
              "lateWrites": 0,
              "boards": {"clause": {"items": 10, "coverage": 1.0, "recoveredFromLate": 0},
                         "request": {"items": 10, "coverage": 1.0}}})["reason"])
    check("and a grid with nothing graded is refused too",
          "no bar can be evaluated" in clause_bar([], {"lateWrites": 0, "boards": {}})["reason"])
    # The manifest checker, on the two claims this round adds: recovery is a subset count, and the boundary cannot keep
    # more asks than the parser offered.
    gap = json.loads(json.dumps(kept_grid))
    gap["boards"]["clause"]["recoveredFromLate"] = gap["lateWrites"] + 1
    check("a board that recovered more writes than were disclosed is caught", check_manifest(gap) != [])
    unreachable = json.loads(json.dumps(kept_grid))
    unreachable["clauseKept"] = unreachable["boards"]["clause"]["items"] + 1
    check("a boundary that kept fewer asks than its board holds is caught", check_manifest(unreachable) != [])
    over_offered = json.loads(json.dumps(kept_grid))
    over_offered["clauseKept"] = over_offered["clauseOffered"] + 1
    check("a boundary that kept more than the parser offered is caught", check_manifest(over_offered) != [])
    wrong_board = json.loads(json.dumps(kept_grid))
    wrong_board["boards"]["clause"]["items"] = wrong_board["clauseKept"] + 1
    check("a clause board holding more items than the boundary kept is caught", check_manifest(wrong_board) != [])
    column = json.loads(json.dumps(kept_grid))
    column["recovered"] = column["boards"]["admitted"]["recoveredFromLate"] + 1
    check("a recovery column that is not the admitted board's is caught", check_manifest(column) != [])
    # And the absence a checker must walk past: a reading taken before the column existed is not a reading with a
    # wrong one, which is why the check is guarded rather than unconditional.
    older = json.loads(json.dumps(kept_grid))
    for key in ("lateWrites", "recovered", "clauseOffered", "clauseKept"):
        older.pop(key, None)
    check("a reading with no recovery column is not an arithmetic problem", check_manifest(older) == [])
    half = json.loads(json.dumps(kept_grid))
    half.pop("recovered")
    check("and neither is a reading that kept the subset count and lost the summary column",
          check_manifest(half) == [])

    # The saved reading has to add up against itself, because the documents quote its parts (the audit record 34.311/34.315).
    check("a reading that adds up has no problem", check_manifest(reading) == [])
    check("an empty reading is a problem", len(check_manifest({})) == 1)
    broken = json.loads(json.dumps(reading))
    broken["boards"]["strict"]["openUnneeded"] = broken["boards"]["strict"]["open"] + 1
    check("more unneeded open items than open items is caught", check_manifest(broken) != [])
    doctored = json.loads(json.dumps(reading))
    doctored["boards"]["ask"]["unaccountedBy"] = {"disclosedLater": 99}
    check("a taxonomy that does not sum is caught", check_manifest(doctored) != [])
    lying = json.loads(json.dumps(reading))
    lying["bar"]["B1_settlement"]["holds"] = False
    check("a bar that holds while a test fails is caught", check_manifest(lying) != [])
    covered_over = json.loads(json.dumps(reading))
    covered_over["boards"]["request"]["covered"] = 99
    check("more covered writes than credited calls is caught", check_manifest(covered_over) != [])
    miscounted = json.loads(json.dumps(reading))
    # Computed from the reading rather than written as a literal. `0.5` was wrong for this document until R238 changed
    # the settlement rule, at which point the document's own coverage became 0.5 and the tamper stopped tampering —
    # a test that expires when the thing it tests improves. The offset is what makes the assertion about the check.
    miscounted["boards"]["request"]["coverage"] = (reading["boards"]["request"]["coverage"] or 0.0) + 0.25
    check("a coverage that is not covered over discharged is caught", check_manifest(miscounted) != [])
    open_heavy = json.loads(json.dumps(reading))
    open_heavy["boards"]["request"]["open"] = open_heavy["boards"]["request"]["items"] + 1
    check("more open items than items is caught", check_manifest(open_heavy) != [])
    over_credited = json.loads(json.dumps(reading))
    over_credited["boards"]["request"]["overCredit"] = 99
    check("more over-credited calls than credited ones is caught", check_manifest(over_credited) != [])
    for name in ("strict", "request"):
        missing = json.loads(json.dumps(reading))
        missing["boards"][name]["covered"] = missing["boards"][name]["credited"] + 1
        check(f"a board whose covered exceeds its credited is caught ({name})", check_manifest(missing) != [])
    taxonomy_only = json.loads(json.dumps(reading))
    taxonomy_only["boards"]["askAll"]["unaccountedBy"] = {"consumed": 5}
    check("an askAll taxonomy that does not sum is caught", check_manifest(taxonomy_only) != [])
    over_complete = json.loads(json.dumps(reading))
    over_complete["boards"]["request"]["complete"] = over_complete["graded"] + 1
    check("more complete episodes than graded ones is caught", check_manifest(over_complete) != [])
    # …and the two absences the checker has to walk past rather than accuse: a board with no coverage to compare and a
    # board whose misses were never classified. Both are legal readings, and a checker that failed them would make the
    # absence of a number look like a wrong one.
    unread = json.loads(json.dumps(reading))
    unread["discharged"] = 0
    for name in ("strict", "loose", "ask", "askAll", "admitted", "request"):
        unread["boards"][name]["coverage"] = None
    check("a board with no coverage is not a coverage problem", check_manifest(unread) == [])
    no_taxonomy = json.loads(json.dumps(reading))
    for name in ("ask", "askAll", "admitted"):
        no_taxonomy["boards"][name]["unaccountedBy"] = {}
    check("a board with no taxonomy has nothing to sum", check_manifest(no_taxonomy) == [])

    # R232. The block is `items[:CAP]`, so the fixture has to be one where the instrument and the product disagree by
    # construction: an ask on the board, and a cap small enough to hide it. `volunteered` is that fixture — the contract
    # states `cancel`, a later volunteered clause states `return`, and the return is the second item.
    lamp_return = {"id": "3", "evaluation_criteria": {"actions": [
        {"name": "return_delivered_order_items", "arguments": {"order_id": "#W1234567", "item_ids": ["1"]}},
    ]}}
    moment_entry = ledger(volunteered)
    moment_done = discharge(moment_entry["writes"], required_writes(lamp_return))
    check("the block before the first message is empty",
          moment(moment_entry, volunteered, 0, "clause")["items"] == [])
    wide = visibility(moment_entry, volunteered, moment_done, "clause")
    check("a write whose ask is on the moment board is shown", (wide["reached"], wide["displayed"]) == (1, 1))
    tight = visibility(moment_entry, volunteered, moment_done, "clause", cap=1)
    check("and one whose ask sits past the cap is reached but not shown",
          (tight["reached"], tight["displayed"], tight["hidden"]) == (1, 0, 1))
    check("the hidden share is the reach it is not shown over", tight["hiddenShare"] == 1.0)
    contract_view = visibility(moment_entry, volunteered, moment_done, "request")
    check("the contract's board at the same moment does not reach the later clause",
          (contract_view["reached"], contract_view["displayed"]) == (0, 0))
    check("and a scope that reaches nothing reports no hidden share rather than zero",
          contract_view["hiddenShare"] is None)
    # A graded write the ledger never saw. It cannot happen through `discharge`, which reads the same receipt list, and
    # the column is defined for it anyway: the denominator is the evaluator's, so an unwitnessed write is a denominator
    # with no numerator rather than a write quietly dropped from both.
    unseen = visibility(moment_entry, volunteered, {"byPosition": {9: 0}}, "clause")
    check("a graded write the ledger never saw is counted in neither reach nor shown",
          (unseen["required"], unseen["reached"], unseen["displayed"], unseen["hiddenShare"]) == (1, 0, 0, None))
    # The cap cuts the window and nothing else: a settled ask below the fold is still settled, so the credited column is
    # a property of the rule. Read on the finished board, where both asks are on it.
    whole = ask_board(moment_entry, volunteered, "clause")
    cut = ask_board(moment_entry, volunteered, "clause", cap=1)
    check("the cap cuts the items and reports how many there were",
          (len(cut["items"]), cut["itemsAll"]) == (1, 2))
    check("and leaves the settled column alone", cut["credited"] == whole["credited"] == [0])
    # The moment board must not consult the future, and there are two ways to see that it does not. The board before
    # the call does not hold the ask stated after it at all; and the same entry read with the future parse switched off
    # files the resulting miss as `neverStated` rather than as `disclosedLater`, which is the only observable
    # difference between the two modes — so a leak would be caught by the taxonomy even where the items agree.
    check("an ask stated after the call is not on the block that preceded it",
          [item["family"] for item in moment(moment_entry, volunteered, 5, "request")["items"]] == ["cancel"])
    check("a board that declines the future calls the missing ask never stated",
          ask_board(moment_entry, volunteered, "request", later=False)["unaccountedBy"] == {"neverStated": 1})
    check("while the finished board, which may parse it, calls the same miss disclosed later",
          ask_board(moment_entry, volunteered, "request")["unaccountedBy"] == {"disclosedLater": 1})
    # Two calls in one assistant message read one block. Slicing at a call's own event instead would settle the first
    # ask before the second call looked at it, and the second call would be credited against a line it never saw.
    paired_calls = [
        {"role": "user", "content": "Please cancel my orders #W1234567 and #W7654321."},
        {"role": "assistant", "content": "", "tool_calls": [
            {"name": "get_order_details", "arguments": {"order_id": "#W1234567"}},
            {"name": "get_order_details", "arguments": {"order_id": "#W7654321"}}]},
        _result(order), _result('{"order_id": "#W7654321", "user_id": "mia_garcia_4516", "items": []}'),
        {"role": "assistant", "content": "", "tool_calls": [
            {"name": "cancel_pending_order", "arguments": {"order_id": "#W1234567", "reason": "x"}},
            {"name": "cancel_pending_order", "arguments": {"order_id": "#W7654321", "reason": "x"}}]},
        _result("{}"), _result("{}"),
    ]
    twin_entry = ledger(paired_calls)
    twins = moment(twin_entry, paired_calls, 4, "request")
    check("two calls in one message are answered by one block", twins["credited"] == [])
    check("and both asks are still open on it", [item["settled"] for item in twins["items"]] == [False, False])
    twin_task = {"id": "1", "evaluation_criteria": {"actions": [
        {"name": "cancel_pending_order", "arguments": {"order_id": "#W1234567"}},
        {"name": "cancel_pending_order", "arguments": {"order_id": "#W7654321"}}]}}
    twin_done = discharge(twin_entry["writes"], required_writes(twin_task))
    check("so both graded writes are shown, each against the block it was served",
          visibility(twin_entry, paired_calls, twin_done, "request")["displayed"] == 2)

    # R239. The moment board now settles by `goal_board.board_of`, the same rule the product renders, rather than by
    # the read-anchor's `record in seen` test. The decidable case is a cancel that names an order id but which the
    # episode never read: `board_of` settles it at the `record` grade (R238), while the read anchor cannot, because
    # the order was never opened. A moment that reports the ask still open is the 133-item-moment gap R238 measured.
    cancel_by_id = [
        {"role": "user", "content": "Please cancel order #W5056519."},
        _call("cancel_pending_order", order_id="#W5056519", reason="customer asked"),
        _result("{}"),
        {"role": "assistant", "content": "Done."},
    ]
    cancel_entry = ledger(cancel_by_id)
    serving = _board().board_of(cancel_by_id[:3], "request")
    moment_settled = moment(cancel_entry, cancel_by_id, 3, "request")["items"]
    check("the serving board settles a cancel-by-id at the record grade",
          serving["byRecord"] == 1 and serving["items"][0]["settled_by"] is not None)
    check("R239: the moment reports the same settlement as the serving path",
          [(item["family"], item["settled"]) for item in moment_settled] == [("cancel", True)])
    # The gap closes for the display reader too: a returned ask names its product, settles at the name grade, and the
    # moment must not leave it open where the product has ticked it.
    moment_closed = moment(moment_entry, volunteered, 5, "request")["items"]
    check("R239: a moment built before any write still carries the contract's asks",
          [item["family"] for item in moment_closed] == ["cancel"])
    # The serving branch is the same shape under every rendering switch: open-first reorders, fold collapses families,
    # and the cap cuts only the window. All three are exercised on the restated fixture, where statement order puts a
    # repeated family ahead of the family the graded write needs.
    served_statement = _serving_ask_board(moment_entry, volunteered, "clause", None, False, "statement", False)
    served_open = _serving_ask_board(moment_entry, volunteered, "clause", None, False, "open", False)
    served_fold = _serving_ask_board(moment_entry, volunteered, "clause", None, False, "statement", True)
    served_cut = _serving_ask_board(moment_entry, volunteered, "clause", 1, False, "statement", False)
    check("R239: the serving branch reorders open-first without moving settlements",
          {item["family"]: item["settled"] for item in served_open["items"]}
          == {item["family"]: item["settled"] for item in served_statement["items"]})
    check("R239: the serving branch folds one line per family and keeps the count",
          len({item["family"] for item in served_fold["items"]}) == len(served_fold["items"])
          and served_fold["itemsAll"] == served_statement["itemsAll"])
    check("R239: the serving branch's cap cuts the window but not the count",
          len(served_cut["items"]) == 1 and served_cut["itemsAll"] == served_statement["itemsAll"])
    # The two refusal paths: an unknown scope has no serving counterpart, and an unknown settlement rule is not the
    # read anchor by accident. Both are named errors rather than silent defaults.
    refused_scope = refused_rule = None
    try:
        _serving_ask_board(moment_entry, volunteered, "admitted", None, False, "statement", False)
    except ValueError as error:
        refused_scope = str(error)
    try:
        ask_board(moment_entry, volunteered, "clause", settle="neither")
    except ValueError as error:
        refused_rule = str(error)
    check("R239: an admitted scope has no serving counterpart", "unknown serving scope" in (refused_scope or ""))
    check("R239: an unknown settlement rule is refused", "unknown settlement rule" in (refused_rule or ""))
    # The read-anchor path keeps its order and fold switches: the published r232–r234 readings were taken with them,
    # and a reader of those manifest rows must be able to re-derive them. `moment` no longer calls this branch, so the
    # self-test is its only caller — cover both switches here rather than leave them as dead lines.
    read_ordered = ask_board(moment_entry, volunteered, "clause", order="open")
    read_folded = ask_board(moment_entry, volunteered, "clause", fold=True)
    check("the read-anchor path still reorders open-first",
          [item["settled"] for item in read_ordered["items"]]
          == sorted(item["settled"] for item in ask_board(moment_entry, volunteered, "clause")["items"]))
    check("and still folds one line per family", read_folded["itemsAll"] >= len(read_folded["items"]))

    # R232's bars at their exact thresholds. The summary is built the way `compare` builds it, from four counts per
    # scope, so that the bar is tested as arithmetic rather than through a corpus.
    def display_summary(required: int, request: tuple, clause: tuple, full: int) -> dict:
        def one(pair) -> dict:
            reached, shown = pair
            return {"required": required, "reached": reached, "displayed": shown, "hidden": reached - shown,
                    "shownShare": (shown / required) if required else None,
                    "hiddenShare": ((reached - shown) / reached) if reached else None, "itemsPerCall": CAP,
                    # The two orders coincide unless a test says otherwise, which is the honest default: an ordering
                    # is a permutation of a list, and a permutation that changes nothing is the identity.
                    "other": shown}
        return {"graded": 1 if required else 0, "discharged": required,
                "display": {"request": one(request), "clause": one(clause)},
                "boards": {"request": {"covered": full}}}

    check("a scope exactly at the display bar holds",
          display_bar(display_summary(100, (74, 74), (74, 74), 70))["B1_displayed"]["holds"] is True)
    check("a scope one write under it fails",
          display_bar(display_summary(100, (73, 73), (73, 73), 70))["B1_displayed"]["holds"] is False)
    check("and a grid where no scope passes is refused rather than half-passed",
          display_bar(display_summary(100, (0, 0), (0, 0), 0))["holds"] is False)
    # Both scopes can pass B1, and the one the visibility test is applied to is the one that survived the cut with
    # more writes — not the one with the better ratio. Here the clause board reaches all 100 and shows 80, the contract
    # reaches 74 and shows 74; the clause board is chosen by writes shown and then judged on what it hid.
    both_pass = display_bar(display_summary(100, (74, 74), (100, 80), 70))
    check("the passing scope is the one that survived the cut with more writes", both_pass["B2_hidden"]["scope"] == "clause")
    check("and it is judged on its own hidden share", both_pass["B2_hidden"]["hiddenShare"] == 0.2)
    check("a fifth hidden holds exactly at the bar",
          display_bar(display_summary(100, (74, 74), (100, 80), 70))["B2_hidden"]["holds"] is True)
    check("one write more than a fifth fails",
          display_bar(display_summary(100, (74, 74), (100, 79), 70))["B2_hidden"]["holds"] is False)
    check("a display tax of four writes holds",
          display_bar(display_summary(100, (74, 74), (74, 74), 70))["B3_displayTax"]["holds"] is True)
    check("five writes over the contract's full coverage fails",
          display_bar(display_summary(100, (74, 79), (74, 74), 70))["B3_displayTax"]["holds"] is False)
    check("and the tax is signed, so an undershoot is caught too",
          display_bar(display_summary(100, (74, 61), (74, 74), 70))["B3_displayTax"]["holds"] is False)
    check("a summary with no displayed measurement is refused",
          "displayed measurement" in display_bar({})["reason"])
    check("and a grid with nothing graded is refused rather than passed",
          "no bar can be evaluated" in display_bar(display_summary(0, (0, 0), (0, 0), 0))["reason"])

    # End to end, in both directions. The grid is one episode and the arithmetic is by hand: the return's ask is the
    # second item on the clause board, so a cap of eight shows it and the contract's board never had it.
    shown_grid = compare({"tasks": [lamp_return],
                          "simulations": [{"id": "s", "task_id": "3", "messages": volunteered}]}, "displayed")
    check("the displayed reading reports both scopes over one denominator",
          (shown_grid["display"]["request"]["required"], shown_grid["display"]["clause"]["required"]) == (1, 1))
    check("the contract reaches nothing at the moment and the clause rule reaches one",
          (shown_grid["display"]["request"]["reached"], shown_grid["display"]["clause"]["displayed"]) == (0, 1))
    check("the displayed reading adds up", check_manifest(shown_grid) == [])
    shown_text = render(shown_grid, "displayed")
    check("the displayed reading prints the block table", "display" in shown_text and "items/call" in shown_text)
    for name in ("B1 displayed", "B2 hidden", "B3 display tax"):
        check(f"and its bar line ({name})", name in shown_text)
    check("the displayed reading is judged against the clause board rather than against the request",
          "coverage delta" in shown_text and shown_grid["paired"]["coverageDelta"] is not None)
    # The checker's own tests, one per claim the block makes.
    for label, mutate in (
        ("more shown than reached", lambda one: one.__setitem__("displayed", one["reached"] + 1)),
        ("hidden that is not the difference", lambda one: one.__setitem__("hidden", one["hidden"] + 1)),
        ("a hidden share that is not hidden over reached", lambda one: one.__setitem__("hiddenShare", 0.5)),
        ("a shown share that is not shown over required", lambda one: one.__setitem__("shownShare", 0.5)),
    ):
        doctored = json.loads(json.dumps(shown_grid))
        mutate(doctored["display"]["clause"])
        check(f"a display block with {label} is caught", check_manifest(doctored) != [])
    over_reached = json.loads(json.dumps(shown_grid))
    over_reached["display"]["clause"]["reached"] = over_reached["display"]["clause"]["required"] + 1
    check("a scope that reached more writes than it was graded on is caught", check_manifest(over_reached) != [])
    disagreeing = json.loads(json.dumps(shown_grid))
    disagreeing["display"]["clause"]["required"] = 2
    check("two scopes that disagree on the denominator are caught", check_manifest(disagreeing) != [])
    rate_off = json.loads(json.dumps(shown_grid))
    rate_off["bar"]["B1_displayed"]["rates"]["clause"] = 0.5
    check("a B1 rate that is not shown over discharged is caught", check_manifest(rate_off) != [])
    passers_off = json.loads(json.dumps(shown_grid))
    passers_off["bar"]["B1_displayed"]["passers"] = []
    check("a passing list that is not the one the rates imply is caught", check_manifest(passers_off) != [])
    tax_off = json.loads(json.dumps(shown_grid))
    tax_off["bar"]["B3_displayTax"]["tax"] = 9
    check("a tax that is not the difference it names is caught", check_manifest(tax_off) != [])
    holds_off = json.loads(json.dumps(shown_grid))
    holds_off["bar"]["B3_displayTax"]["holds"] = False
    check("and a hold that the difference contradicts is caught", check_manifest(holds_off) != [])
    with tempfile.TemporaryDirectory() as temporary:
        # The scope has to survive the command line: a measurement that only exists in Python is a measurement the
        # gate cannot quote, and every reading this lane has saved went through `--save` and `--check`.
        shown_path = os.path.join(temporary, "shown.json")
        with open(shown_path, "w", encoding="utf-8") as handle:
            json.dump({"tasks": [lamp_return],
                       "simulations": [{"id": "s", "task_id": "3", "messages": volunteered}]}, handle)
        saved_path = os.path.join(temporary, "saved.json")
        check("the displayed scope runs from the command line",
              quiet(["--document", shown_path, "--scope", "displayed", "--save", saved_path]) == 0)
        check("and the reading it saves adds up", quiet(["--check", saved_path]) == 0)
        # The refusal has to survive the command line too. A grid where nothing is graded has no dispatch to render a
        # block for, so the displayed bar has no subject — which is a failure and not a pass.
        empty_path = os.path.join(temporary, "empty.json")
        with open(empty_path, "w", encoding="utf-8") as handle:
            json.dump({"tasks": [lamp_return],
                       "simulations": [{"id": "s", "task_id": "3", "messages": [
                           {"role": "user", "content": "hello"}]}]}, handle)
        check("a grid with nothing graded fails the displayed bar and exits one",
              quiet(["--document", empty_path, "--scope", "displayed", "--bar"]) == 1)

    # R233. The ordering, on a fixture where the two orders disagree by construction: a settled ask stated first, an
    # open one stated second, and a cap of one line.
    address_after_cancel = [
        {"role": "user", "content": "Please cancel my order #W1234567."},
        _call("get_order_details", order_id="#W1234567"),
        _result(order),
        _call("cancel_pending_order", order_id="#W1234567", reason="customer asked"),
        _result("{}"),
        {"role": "assistant", "content": "Cancelled. Anything else?"},
        {"role": "user", "content": "Yes, please change my address to 1 Main St, Chicago 60614."},
        _call("get_user_details", user_id="mia_garcia_4516"),
        _result('{"user_id": "mia_garcia_4516", "orders": ["#W1234567"]}'),
        _call("modify_user_address", user_id="mia_garcia_4516", address1="1 Main St", city="Chicago", zip="60614"),
        _result("{}"),
    ]
    ordered_entry = ledger(address_after_cancel)
    # The **moment** board, not the finished one: on the finished board both asks are settled and the two orders agree,
    # which is the whole reason the round had to be measured at the call.
    by_statement = moment(ordered_entry, address_after_cancel, 9, "clause")
    by_open = moment(ordered_entry, address_after_cancel, 9, "clause", order="open")
    check("the statement order puts the settled ask first",
          [(item["family"], item["settled"]) for item in by_statement["items"]] == [("cancel", True),
                                                                                   ("address", False)])
    check("and the open-first order reverses the two without moving the settlements",
          [(item["family"], item["settled"]) for item in by_open["items"]] == [("address", False), ("cancel", True)])
    check("the ordering changes no count on the board but the arrangement",
          (by_open["credited"], by_open["unaccounted"], by_open["itemsAll"])
          == (by_statement["credited"], by_statement["unaccounted"], by_statement["itemsAll"]))
    refused_order = False
    try:
        ask_board(ordered_entry, address_after_cancel, "clause", order="recency")
    except ValueError:
        refused_order = True
    check("an order nobody implements is refused rather than defaulted to the statement's", refused_order)
    address_task = {"id": "4", "evaluation_criteria": {"actions": [
        {"name": "modify_user_address", "arguments": {"user_id": "mia_garcia_4516"}}]}}
    address_done = discharge(ordered_entry["writes"], required_writes(address_task))
    tight_statement = visibility(ordered_entry, address_after_cancel, address_done, "clause", cap=1)
    tight_open = visibility(ordered_entry, address_after_cancel, address_done, "clause", cap=1, order="open")
    check("under the shipped order one line is spent on work already done, and the write is hidden",
          (tight_statement["reached"], tight_statement["displayed"], tight_statement["hidden"]) == (1, 0, 1))
    check("under open-first the same one line is the open ask, and the write is shown",
          (tight_open["reached"], tight_open["displayed"], tight_open["hidden"]) == (1, 1, 0))
    check("and the reading keeps the other order beside the one it reports",
          (tight_open["other"], tight_statement["other"]) == (0, 1))

    # R233's bars. The third bar changes shape with the registration: a floor at the contract's measured level rather
    # than a tolerance around its difference, and the hidden test keeps a subject even when coverage is refused.
    ordered_grid = compare({"tasks": [address_task],
                            "simulations": [{"id": "s", "task_id": "4", "messages": address_after_cancel}]}, "ordered")
    check("the ordered reading reports the contract's level as a floor rather than as a tolerance",
          ordered_grid["bar"]["B2_contract"]["floor"] == ordered_grid["display"]["request"]["other"]
          and ordered_grid["bar"]["B2_contract"]["displayed"] == ordered_grid["display"]["request"]["displayed"])
    check("and adds up", check_manifest(ordered_grid) == [])
    # The floor form's three claims, each doctored once. The checker has to walk both shapes or a reading taken under
    # one registration would be checked by the other's arithmetic — which is 34.328's defect in miniature.
    for label, mutate in (
        ("a tax that is not the difference", lambda one: one.__setitem__("tax", 99)),
        # A floor raised above the level it is supposed to admit: the reading then says it holds about a comparison
        # that fails, which is the direction a hand-edited document errs in.
        ("a hold the floor contradicts", lambda one: one.__setitem__("floor", one["displayed"] + 5)),
    ):
        doctored = json.loads(json.dumps(ordered_grid))
        mutate(doctored["bar"]["B2_contract"])
        check(f"an ordered reading with {label} is caught", check_manifest(doctored) != [])
    wrong_hidden = json.loads(json.dumps(ordered_grid))
    wrong_hidden["bar"]["B3_hidden"]["hidden"] = 9
    check("an ordered reading whose hidden count is not its scope's is caught", check_manifest(wrong_hidden) != [])
    ordered_text = render(ordered_grid, "ordered")
    for name in ("B1 displayed", "B2 contract", "B3 hidden"):
        check(f"the ordered reading prints its bar line ({name})", name in ordered_text)
    check("a scope that clears the coverage bar is named rather than assumed",
          display_bar(display_summary(100, (74, 74), (100, 80), 70), 0.5, 0.2, floor=True)["B1_displayed"]["passers"]
          == ["request", "clause"])
    floor_summary = display_summary(100, (74, 74), (100, 74), 70)
    floor_form = display_bar(floor_summary, 0.97, 0.01, floor=True)
    check("the contract's floor is its own statement-order level, per grid",
          floor_form["B2_contract"]["floor"] == floor_summary["display"]["request"]["other"])
    check("and holds when the ordering costs it nothing", floor_form["B2_contract"]["holds"] is True)
    # One write lost to the ordering is a loss, and the floor form says so where a tolerance around zero would not.
    lossy = display_summary(100, (74, 73), (100, 74), 70)
    lossy["display"]["request"]["other"] = 74
    check("and one write under it fails", display_bar(lossy, 0.97, 0.01, floor=True)["B2_contract"]["holds"] is False)
    # A round that fails its coverage bar still has a cost column, and the column names the scope it priced: the one
    # that displayed the most writes, flagged as not having cleared coverage rather than quietly reported as a pass.
    unpased = display_bar(display_summary(100, (74, 70), (100, 74), 70), 0.97, 0.01, floor=True)
    check("the hidden test reports a scope even when no scope cleared coverage",
          unpased["B3_hidden"]["scope"] == "clause" and unpased["B3_hidden"]["passed"] is False)
    check("and the same scope is the one B1 lists as having fallen short", unpased["B1_displayed"]["passers"] == [])
    check("a hidden share exactly at the bar holds",
          display_bar(display_summary(100, (74, 74), (100, 99), 70), 0.97, 0.01, floor=True)["B3_hidden"]["holds"]
          is True)
    check("and one write more fails",
          display_bar(display_summary(100, (74, 74), (100, 98), 70), 0.97, 0.01, floor=True)["B3_hidden"]["holds"]
          is False)
    with tempfile.TemporaryDirectory() as temporary:
        path = os.path.join(temporary, "ordered-doc.json")
        with open(path, "w", encoding="utf-8") as handle:
            json.dump({"tasks": [address_task],
                       "simulations": [{"id": "s", "task_id": "4", "messages": address_after_cancel}]}, handle)
        saved_path = os.path.join(temporary, "ordered.json")
        check("the ordered scope runs from the command line",
              quiet(["--document", path, "--scope", "ordered", "--save", saved_path]) == 0)
        check("and its reading adds up", quiet(["--check", saved_path]) == 0)

    # R234. The fold, on a fixture where repetition starves a window by construction: three asks of one family and a
    # fourth of another, inside a two-line block. The clause board holds them in the order they were stated, so the
    # second line is another `cancel` and the `address` ask — the one the graded write needs — is third.
    restated_address = [
        {"role": "user", "content": "Please cancel my order #W1234567."},
        _call("get_order_details", order_id="#W1234567"),
        _result(order),
        _call("cancel_pending_order", order_id="#W1234567", reason="customer asked"),
        _result("{}"),
        {"role": "assistant", "content": "Cancelled. Anything else?"},
        {"role": "user", "content": "Please cancel order #W2222222 as well, and change my address to 1 Main St, "
                                    "Chicago 60614."},
        _call("get_user_details", user_id="mia_garcia_4516"),
        _result(f'{{"user_id": "mia_garcia_4516", "orders": ["#W7654321", "#W2222222", "#W3333333"]}}'),
        _call("modify_user_address", user_id="mia_garcia_4516", address1="1 Main St", city="Chicago", zip="60614"),
        _result("{}"),
    ]
    restated_entry = ledger(restated_address)
    restated_board = moment(restated_entry, restated_address, 9, "clause")
    folded_board = moment(restated_entry, restated_address, 9, "clause", fold=True)
    check("the restated block holds the same families in statement order",
          [item["family"] for item in restated_board["items"]] == ["cancel", "cancel", "address"])
    check("and the fold moves the second family's first line ahead of the repetition",
          [item["family"] for item in folded_board["items"]] == ["cancel", "address", "cancel"])
    check("the fold removes nothing and settles nothing",
          (folded_board["itemsAll"], folded_board["credited"], folded_board["unaccounted"])
          == (restated_board["itemsAll"], restated_board["credited"], restated_board["unaccounted"]))
    check("a family the block never held is not invented by the fold",
          _fold([]) == [] and _fold([{"family": "cancel"}]) == [{"family": "cancel"}])
    restated_task = {"id": "9", "evaluation_criteria": {"actions": [
        {"name": "modify_user_address", "arguments": {"user_id": "mia_garcia_4516"}}]}}
    restated_done = discharge(restated_entry["writes"], required_writes(restated_task))
    tight_statement = visibility(restated_entry, restated_address, restated_done, "clause", cap=2)
    tight_folded = visibility(restated_entry, restated_address, restated_done, "clause", cap=2, fold=True)
    check("under the shipped order two lines go to one obligation and the other is hidden",
          (tight_statement["reached"], tight_statement["displayed"], tight_statement["hidden"]) == (1, 0, 1))
    check("under the fold one line is enough for the family stated twice, and the write is shown",
          (tight_folded["reached"], tight_folded["displayed"], tight_folded["hidden"]) == (1, 1, 0))
    check("and the reach is unchanged, because the fold moves lines rather than adding them",
          tight_folded["reached"] == tight_statement["reached"])
    # The grouped reading, end to end, and the one number that makes its third bar a bar: the floor is the contract's
    # statement-order level measured **without** the fold. On this fixture the contract board never held the address
    # family, so its own level is zero and the floor is zero — a pass that says the fold cost a board it never touched.
    grouped_grid = compare({"tasks": [restated_task],
                            "simulations": [{"id": "s", "task_id": "9", "messages": restated_address}]}, "grouped")
    check("the grouped reading adds up", check_manifest(grouped_grid) == [])
    check("the floor is the unfolded contract level, not the folded one",
          grouped_grid["unfolded"] == grouped_grid["display"]["request"]["displayed"] == 0)
    check("and the contract bar is evaluated against it",
          grouped_grid["bar"]["B2_contract"]["floor"] == 0
          and grouped_grid["bar"]["B2_contract"]["holds"] is True)
    grouped_text = render(grouped_grid, "grouped")
    for name in ("B1 displayed", "B2 contract", "B3 hidden"):
        check(f"the grouped reading prints its bar line ({name})", name in grouped_text)
    # The bars at their registered thresholds, on summaries built the way `compare` builds them. The coverage bar is
    # 645 of 654 and the hidden bar 3 of 636: both are written as counts in the registration, so both are tested at the
    # write either side of the line rather than at a rate that happens to divide evenly.
    check("a folded scope at 645 of 654 holds the coverage bar",
          display_bar(display_summary(654, (463, 463), (636, 645), 416), GROUP_COVERAGE, GROUP_HIDDEN,
                      floor=463)["B1_displayed"]["holds"] is True)
    check("and one write under it fails",
          display_bar(display_summary(654, (463, 463), (636, 644), 416), GROUP_COVERAGE, GROUP_HIDDEN,
                      floor=463)["B1_displayed"]["holds"] is False)
    check("three hidden writes of 636 hold the hidden bar",
          display_bar(display_summary(654, (463, 463), (636, 633), 416), GROUP_COVERAGE, GROUP_HIDDEN,
                      floor=463)["B3_hidden"]["holds"] is True)
    check("and four fail it",
          display_bar(display_summary(654, (463, 463), (636, 632), 416), GROUP_COVERAGE, GROUP_HIDDEN,
                      floor=463)["B3_hidden"]["holds"] is False)
    check("a contract exactly at the pinned floor holds",
          display_bar(display_summary(654, (463, 463), (636, 636), 416), GROUP_COVERAGE, GROUP_HIDDEN,
                      floor=463)["B2_contract"]["holds"] is True)
    check("and one write under it fails, which is the only way this bar can fail",
          display_bar(display_summary(654, (463, 462), (636, 636), 416), GROUP_COVERAGE, GROUP_HIDDEN,
                      floor=463)["B2_contract"]["holds"] is False)
    # A floor pinned as a number is checked as a number: the checker has to read `floor` rather than re-derive it from
    # a window on the same board, or a saved reading could claim a floor its own displayed column contradicts.
    doctored = json.loads(json.dumps(grouped_grid))
    doctored["bar"]["B2_contract"]["floor"] = 5
    check("a grouped reading whose floor its own column contradicts is caught", check_manifest(doctored) != [])
    # …and the subtler edit: a floor under the column, where `holds` is still truthful about the comparison it reports
    # but the number is no longer the measurement. Only the equality against `unfolded` can see that one.
    lowered = json.loads(json.dumps(grouped_grid))
    lowered["bar"]["B2_contract"]["floor"] = -1
    check("a grouped reading whose floor is not the unfolded level is caught even when it holds",
          check_manifest(lowered) != [])
    with tempfile.TemporaryDirectory() as temporary:
        path = os.path.join(temporary, "grouped-doc.json")
        with open(path, "w", encoding="utf-8") as handle:
            json.dump({"tasks": [restated_task],
                       "simulations": [{"id": "s", "task_id": "9", "messages": restated_address}]}, handle)
        saved_path = os.path.join(temporary, "grouped.json")
        check("the grouped scope runs from the command line",
              quiet(["--document", path, "--scope", "grouped", "--save", saved_path]) == 0)
        check("and its reading adds up", quiet(["--check", saved_path]) == 0)

    check("the reporter on an empty list exits zero", quiet_report([]) == 0)
    check("the reporter on a failure exits one", quiet_report(["negative control (must fail)"]) == 1)
    return _report(failed)


def main(argv: list) -> int:
    parser = argparse.ArgumentParser(description="Bind the item to the read, not to the words.")
    parser.add_argument("--document", default="", help="a results document with transcripts and tasks")
    parser.add_argument("--replicate", default="", help="a second document, read the same way")
    parser.add_argument(
        "--scope",
        default="strict",
        choices=("strict", "loose", "ask", "admitted", "clause", "displayed", "ordered", "grouped"),
        help="which board the bars are evaluated over; `displayed` measures the rendered block, `ordered` reorders it, "
             "`grouped` folds it to one line per family",
    )
    parser.add_argument("--bar", action="store_true", help="exit non-zero when a registered bar fails")
    parser.add_argument("--save", default="", help="write the reading to this path, for the documents to quote")
    parser.add_argument("--check", default="", help="check that a saved reading adds up, and exit non-zero if not")
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    arguments = parser.parse_args(argv)
    if arguments.self_test:
        return self_test()
    if arguments.check:
        with open(arguments.check, "r", encoding="utf-8") as handle:
            saved = json.load(handle)
        # A saved reading is the reading plus the bytes it came from; a bare reading is accepted too, because the
        # self-test has one in memory and a tool that only reads its own wrapper is a tool with a private format.
        problems = check_manifest(saved.get("reading", saved))
        if not isinstance(saved.get("reading"), dict):
            problems = problems or ["the saved form carries no reading"]
        for problem in problems:
            print(problem)
        if problems:
            return 1
        print("reading: the parts add up")
        return 0
    if not arguments.document:
        parser.print_help()
        return 2
    with open(arguments.document, "r", encoding="utf-8") as handle:
        document = json.load(handle)
    reading = compare(document, arguments.scope)
    if arguments.replicate:
        with open(arguments.replicate, "r", encoding="utf-8") as handle:
            second = compare(json.load(handle), arguments.scope)
        reading["replication"] = second
    if arguments.json:
        print(json.dumps(reading, indent=1, sort_keys=True, default=str))
    else:
        print(render(reading, arguments.scope))
        if arguments.replicate:
            print("")
            print("replication")
            print(render(reading["replication"], arguments.scope))
    if arguments.save:
        payload = {"document": {"sha256": _digest(arguments.document), "bytes": os.path.getsize(arguments.document)},
                   "replicateDocument": ({"sha256": _digest(arguments.replicate),
                                          "bytes": os.path.getsize(arguments.replicate)}
                                         if arguments.replicate else None),
                   "scope": arguments.scope, "reading": reading}
        with open(arguments.save, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, indent=1, sort_keys=True, default=str)
            handle.write("\n")
    if arguments.bar and (not reading["bar"]["holds"]
                          or (arguments.replicate and not reading["replication"]["bar"]["holds"])):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
