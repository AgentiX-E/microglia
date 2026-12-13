#!/usr/bin/env python3
"""The arithmetic of the seven anchor readings, checked where a contributor can run it.

These assertions lived inline in `ci.yml`, which made them a gate only the CI door ran: a round whose
registry state moved — R236 dispatched, R237 withdrawn — turned the build red at push time while
`pnpm check` was green on the same tree, and the failure arrived as a surprise instead of as the edit
that caused it. They are a script for the same reason every other gate here is: a check that exists in
one door is a check half the house cannot see.

Nothing here recomputes a reading: the grids the anchor rounds were taken over are paid artefacts and
most are not in this repository. What it checks is that each board agrees with its own parts, that the
taxonomy sums to the writes it explains, and that a bar is the one its numbers support.

    python3 scripts/check-anchor-readings.py
"""

from __future__ import annotations

import json
import os
from pathlib import Path

# The manifests are addressed relative to the repository root in the assertions below, which is also how
# `ci.yml` ran them. Resolve the root from this file so the command works from any directory.
ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)


def main() -> None:
    import json

    r228 = json.load(open("eval/manifests/r228-reading.json"))
    r229 = json.load(open("eval/manifests/r229-reading.json"))
    r230 = json.load(open("eval/manifests/r230-reading.json"))
    r231 = json.load(open("eval/manifests/r231-reading.json"))
    r232 = json.load(open("eval/manifests/r232-reading.json"))
    r233 = json.load(open("eval/manifests/r233-reading.json"))
    r234 = json.load(open("eval/manifests/r234-reading.json"))
    assert (r228["scope"], r229["scope"], r230["scope"], r231["scope"], r232["scope"], r233["scope"],
            r234["scope"]) == ("strict", "ask", "admitted", "clause", "displayed", "ordered", "grouped"), (
                r228["scope"], r229["scope"], r230["scope"], r231["scope"], r232["scope"], r233["scope"],
                r234["scope"])
    reading = r228["reading"]
    boards = reading["boards"]
    # The reading R228 was refused on: the read board settles 98.5% of the discharged writes and opens 2.53
    # items per episode that no required write needs, against 1.79 required per episode. A later round that
    # moves either number has to move this line on purpose.
    assert boards["strict"]["covered"] == 644, boards["strict"]["covered"]
    assert boards["strict"]["unaccounted"] == 0, boards["strict"]["unaccounted"]
    assert boards["request"]["covered"] == 416, boards["request"]["covered"]
    assert boards["request"]["unaccounted"] == 232, boards["request"]["unaccounted"]
    assert reading["bar"]["B1_settlement"]["holds"] is True
    assert reading["bar"]["B2_accusation"]["holds"] is True
    assert reading["bar"]["B3_openTax"]["holds"] is False, "R228 was refused on its open-tax bar"
    assert reading["replication"]["bar"]["B3_openTax"]["holds"] is False, "and so it was on the second grid"
    # R229: the conjunction keeps relevance and pays for it with attribution, so it fails B1 by one write on the
    # control grid and holds on the replication. Both are pinned, because a bar that passes on one grid and not
    # the other is a finding about the grids and not a pass.
    second = r229["reading"]
    assert second["boards"]["ask"]["covered"] == 415, second["boards"]["ask"]["covered"]
    assert second["boards"]["ask"]["unaccounted"] == 232, second["boards"]["ask"]["unaccounted"]
    assert second["bar"]["B1_settlement"]["holds"] is False, "R229 was refused on its settlement bar"
    assert second["replication"]["bar"]["B1_settlement"]["holds"] is True
    # The diagnostic the next round is registered on: of the 232 writes the turn-one contract cannot account for,
    # two thirds are asks the conversation states after the first turn.
    assert second["boards"]["ask"]["unaccountedBy"]["disclosedLater"] == 155
    assert second["boards"]["ask"]["unaccountedBy"]["consumed"] == 61
    assert second["boards"]["ask"]["unaccountedBy"]["neverStated"] == 16
    # R230: the turn-level filter. It passes the noise bar and fails the other two, and the failure is the
    # finding — 77.2% of user turns follow a question, so the answer and the requirement share a turn.
    third = r230["reading"]
    admitted = third["boards"]["admitted"]
    assert admitted["covered"] == 410, admitted["covered"]
    assert admitted["items"] == 1110, admitted["items"]
    assert admitted["unaccounted"] == 237, admitted["unaccounted"]
    assert third["bar"]["B1_recovery"]["holds"] is False
    assert (third["bar"]["B1_recovery"]["recovered"], third["bar"]["B1_recovery"]["against"]) == (25, 155)
    assert third["bar"]["B2_noise"]["holds"] is True
    assert third["bar"]["B3_coverage"]["holds"] is False, "R230 was refused on coverage as well as recovery"
    assert (third["turns"], third["skippedTurns"]) == (2453, 1893)
    assert (third["contractLater"], third["contractLost"]) == (52, 50)
    # The replication has to repeat the refusal, because a bar that fails on one grid and holds on the other is
    # a finding about the grids. R230 fails all three ways on both.
    assert third["replication"]["boards"]["admitted"]["covered"] == 411
    assert third["replication"]["bar"]["B1_recovery"]["holds"] is False
    assert (third["replication"]["lateWrites"], third["replication"]["recovered"]) == (156, 20)
    # R231: the round that reached the accuracy target and was refused on its price. Both halves are pinned,
    # because the halves are the result — a later round that quotes 95.4% without 17.72 would be quoting the
    # favourable one, and a round that moves either has to move this line on purpose.
    fourth = r231["reading"]
    clause = fourth["boards"]["clause"]
    assert clause["covered"] == 624, clause["covered"]
    assert clause["items"] == 3699, clause["items"]
    assert clause["unaccounted"] == 20, clause["unaccounted"]
    assert abs(clause["coverage"] - 0.9541) < 1e-3, clause["coverage"]
    assert fourth["bar"]["B1_recovery"]["holds"] is True
    assert (fourth["bar"]["B1_recovery"]["recovered"], fourth["bar"]["B1_recovery"]["against"]) == (154, 155)
    assert fourth["bar"]["B3_coverage"]["holds"] is True
    assert fourth["bar"]["B2_efficiency"]["holds"] is False, "R231 was refused on its efficiency bar"
    assert fourth["bar"]["B2_efficiency"]["added"] == 2729
    assert round(fourth["bar"]["B2_efficiency"]["perWrite"], 2) == 17.72
    # The boundary's own price: what it dropped, and what it cost. One covered write, against askAll's 625.
    assert (fourth["clauseOffered"], fourth["clauseKept"]) == (5311, 4158)
    assert fourth["boards"]["askAll"]["covered"] - clause["covered"] == 1
    assert fourth["replication"]["boards"]["clause"]["covered"] == 611
    assert fourth["replication"]["bar"]["B2_efficiency"]["holds"] is False
    # R232: the rendered block. Two bars hold and the third fails on its reference quantity, and all three
    # numbers are pinned because the round's finding is the *difference* between them: 622 shown, 636 reached,
    # 461 shown against 416 covered uncut. A later round that quotes 95.1% without the 14 hidden, or the +45
    # without the 461 reached beside it, would be quoting the favourable half of a trade. R239 moved the
    # contract's request board from 463 to 461 by settling on the serving rule; the clause column and both
    # registered verdicts are unchanged.
    fifth = r232["reading"]
    shown_clause = fifth["display"]["clause"]
    assert shown_clause["required"] == 654, shown_clause["required"]
    assert (shown_clause["reached"], shown_clause["displayed"], shown_clause["hidden"]) == (636, 622, 14)
    assert abs(shown_clause["hiddenShare"] - 14 / 636) < 1e-9
    shown_request = fifth["display"]["request"]
    assert (shown_request["reached"], shown_request["displayed"]) == (461, 461), shown_request
    assert fifth["bar"]["B1_displayed"]["holds"] is True
    assert fifth["bar"]["B1_displayed"]["passers"] == ["clause"]
    assert fifth["bar"]["B2_hidden"]["holds"] is True
    assert fifth["bar"]["B2_hidden"]["scope"] == "clause"
    assert fifth["bar"]["B3_displayTax"]["holds"] is False, "R232 was refused on its display tax"
    assert fifth["bar"]["B3_displayTax"]["tax"] == 45
    assert fifth["bar"]["B3_displayTax"]["against"] == 416
    # The attribution that makes the refusal readable: the cap costs the contract nothing, so the +47 is a
    # settlement-rule difference and not a display tax.
    assert fifth["bar"]["B3_displayTax"]["moment"] == shown_request["displayed"]
    assert fifth["replication"]["display"]["clause"]["displayed"] == 602
    assert fifth["replication"]["display"]["clause"]["hidden"] == 19
    assert fifth["replication"]["bar"]["B3_displayTax"]["holds"] is False
    # R233: the ordering. It removes ten of the fourteen hidden writes and costs the contract nothing, and it
    # still fails its own bar by three writes — which is the round, so all four numbers are pinned: the ordered
    # clause level (632), the shipped level beside it (622), the residue (4) and the floor (461 = 461).
    # R239 moved both sides of that floor from 463 to 461; the comparison it makes is unchanged.
    sixth = r233["reading"]
    ordered_clause = sixth["display"]["clause"]
    assert (ordered_clause["reached"], ordered_clause["displayed"], ordered_clause["hidden"]) == (636, 632, 4)
    assert abs(ordered_clause["hiddenShare"] - 4 / 636) < 1e-9
    assert fifth["display"]["clause"]["other"] == ordered_clause["displayed"]
    assert ordered_clause["other"] == fifth["display"]["clause"]["displayed"]
    assert sixth["bar"]["B1_displayed"]["holds"] is False, "R233 was refused on its coverage bar"
    assert sixth["bar"]["B1_displayed"]["rates"]["clause"] == 632 / 654
    assert sixth["bar"]["B2_contract"]["holds"] is True
    assert sixth["bar"]["B2_contract"]["floor"] == 461
    assert sixth["bar"]["B3_hidden"]["holds"] is True
    # The replication's second bar. R239 moved one hidden write out of the window: 6 of 621 is 0.97%, inside
    # the registered hundredth, so B3 now holds — but the scope still fails B1's coverage bar, so the reading
    # remains a refusal. Pin the number that moved rather than the verdict that happened to precede it.
    assert sixth["replication"]["display"]["clause"]["displayed"] == 615
    assert sixth["replication"]["display"]["clause"]["hidden"] == 6
    assert sixth["replication"]["bar"]["B3_hidden"]["holds"] is True
    assert sixth["replication"]["bar"]["B1_displayed"]["holds"] is False
    # R234: the fold. All four numbers are pinned for the same reason R233's were — the round is a trade, and
    # the trade is these counts: the fold shows every write the board reached (636 of 636, 0 hidden, from 632
    # and 4), adds no item (8.10 a call, unchanged), and costs the shipped board nothing (461 against its own
    # 461, measured without the fold). It still fails its coverage bar, and that failure is the finding rather
    # than a shortfall: 645 was registered above 636, which is the ceiling any rendering rule can reach.
    # R239 moved the contract's request level (and the floor built on it) from 463 to 461.
    seventh = r234["reading"]
    folded_clause = seventh["display"]["clause"]
    assert (folded_clause["reached"], folded_clause["displayed"], folded_clause["hidden"]) == (636, 636, 0)
    assert folded_clause["hiddenShare"] == 0.0
    assert abs(folded_clause["itemsPerCall"] - sixth["display"]["clause"]["itemsPerCall"]) < 1e-9
    assert seventh["display"]["request"]["displayed"] == 461
    assert seventh["unfolded"] == 461
    assert seventh["bar"]["B1_displayed"]["holds"] is False, "R234's B1 was registered above the reachable set"
    assert seventh["bar"]["B1_displayed"]["rates"]["clause"] == 636 / 654
    assert seventh["bar"]["B2_contract"]["holds"] is True
    assert seventh["bar"]["B2_contract"]["floor"] == seventh["unfolded"] == 461
    assert seventh["bar"]["B3_hidden"]["holds"] is True
    assert seventh["bar"]["B3_hidden"]["hidden"] == 0
    # The invariant that makes the three rendering rounds one chain rather than three readings: the fold's
    # displayed column is exactly the reach its predecessor measured, and its hidden column is what remains.
    assert seventh["display"]["clause"]["displayed"] == sixth["display"]["clause"]["reached"]
    assert seventh["replication"]["display"]["clause"]["displayed"] == 621
    assert seventh["replication"]["display"]["clause"]["hidden"] == 0
    assert seventh["replication"]["bar"]["B2_contract"]["floor"] == 438
    # R236/R237. The plan's two external replications, priced from the card the dispatchers bill against.
    # These three lines are the whole argument that the twenty-dollar line was wrong, so they are pinned:
    # LoCoMo's 1,986 questions over ten conversations move 0.27M tokens at the miss rate and 53.35M at the
    # cached rate, and the pair costs under three yuan off-peak against sixty-seven uncached.
    budget = json.load(open("eval/manifests/bench-budget.json"))
    assert budget["band"] == "off_peak", budget["band"]
    assert budget["benchmarks"]["locomo"]["tokens"]["documents"] == 10
    assert budget["benchmarks"]["locomo"]["bill"]["cny"] == 1.96, budget["benchmarks"]["locomo"]["bill"]
    assert budget["benchmarks"]["memtrapbench"]["bill"]["cny"] == 0.86
    assert budget["totalCny"] == 2.82, budget["totalCny"]
    assert budget["benchmarks"]["locomo"]["bill"]["multiplier"] > 25
    # The cancelled round, whose cancellation is a result and not a gap: a 3.21-point non-inferiority gate on
    # a domain whose floor is 3.21 points cannot pass at any price, and the registry is the record of that.
    rounds = json.load(open("eval/manifests/rounds.json"))
    states = {row["id"]: row["status"] for row in rounds["rounds"]}
    # R236 and R237 were both `registered` past their dates when this round found them. R236 went out on
    # its registered instrument and R237 was withdrawn, so the two states are pinned here with the
    # evidence rather than flipped to a new string: a later edit that moves either one has to move this
    # line, which is the only reason a state is worth asserting at all.
    assert states["R235"] == "cancelled" and states["R236"] == "dispatched", states
    assert states["R237"] == "cancelled", states
    dispatched = [row for row in rounds["rounds"] if row["id"] == "R236"][0]
    assert dispatched["run"] == 49092216197, dispatched["run"]
    assert dispatched["dispatchedAt"].startswith("2026-12-13"), dispatched["dispatchedAt"]
    withdrawn = [row for row in rounds["rounds"] if row["id"] == "R237"][0]
    assert "no lane" in withdrawn["cancelReason"].lower(), withdrawn["cancelReason"]
    cited = [row for row in rounds["rounds"] if row["id"] == "R235"][0]
    assert cited["actualUsd"] == 0.0, cited["actualUsd"]
    print(f"ok  read {boards['strict']['coverage']:.1%} vs request {boards['request']['coverage']:.1%}; "
          f"ask {second['boards']['ask']['coverage']:.1%} with 155/232 misses disclosed after turn one; "
          f"admitted {admitted['coverage']:.1%} recovering {third['bar']['B1_recovery']['recovered']}/155 with "
          f"{third['skippedTurns']}/{third['turns']} turns answered; "
          f"clause {clause['coverage']:.1%} recovering 154/155 at "
          f"{fourth['bar']['B2_efficiency']['perWrite']:.2f} items a write; "
          f"displayed {shown_clause['displayed']}/{shown_clause['required']} "
          f"({shown_clause['displayed'] / shown_clause['required']:.1%}) with "
          f"{shown_clause['hidden']} hidden of {shown_clause['reached']} reached, "
          f"contract tax {fifth['bar']['B3_displayTax']['tax']:+d}; "
          f"open-first {ordered_clause['displayed']}/{ordered_clause['required']} with "
          f"{ordered_clause['hidden']} hidden against a bar of 97.0%; "
          f"folded {folded_clause['displayed']}/{folded_clause['required']} with "
          f"{folded_clause['hidden']} hidden, contract {seventh['bar']['B2_contract']['displayed']} against "
          f"{seventh['unfolded']}; "
          f"external pair CNY {budget['totalCny']:.2f} against CNY {budget['benchmarks']['locomo']['bill']['uncachedCny'] + budget['benchmarks']['memtrapbench']['bill']['uncachedCny']:.2f} uncached")

if __name__ == "__main__":
    main()
