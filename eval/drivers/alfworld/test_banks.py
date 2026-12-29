"""The banks, checked as files: every one of them is a register entry and none of them is read by a validator.

A bank is the only input to a paid dispatch that a person writes by hand. `agent.py` numbers whatever it
is given, `anchor` scores whatever words it finds, and the pass reports a win rate for the pack it actually
built — so a bank with one rule stored twice is not an error anywhere in the lane. It is a pack that pays
the per-sentence price twice for one sentence and files the reading under the bank's name. That is the
defect class this file exists for, and it is cheap to check because the banks are files.

Three groups of tests, in the order the lane needs them:

* `EveryBankTest` runs `distill.validate_bank` over every file in `banks/`, so a bank that the register
  quotes is a bank that passes the same check `distill.main` refuses to write.
* `ValidatorTest` breaks one property at a time on a clean payload. A validator that has only ever been
  run against valid banks is a validator nobody has seen fail.
* `DesignTest` holds the shape of the current sweep: four banks that are meant to be one grid (long/short
  by full/reduced content), and a compression that must keep every operation its source named. The second
  is the guard that lets a `terse` arm be read at all — if a rewrite drops the inventory check, the arm
  measures a shorter pack rather than a shorter way of saying the same thing.
"""

from __future__ import annotations

import hashlib
import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import agent as driver  # noqa: E402
import distill  # noqa: E402

BANKS = HERE / "banks"


def payload_of(name: str) -> dict:
    return json.loads((BANKS / name).read_text(encoding="utf-8"))


def clean_payload() -> dict:
    return {
        "schema": distill.SCHEMA,
        "cap": 20,
        "identity": "substring",
        "entries": [{"text": "Open the fridge before putting the apple in it.", "votes": 3}],
    }


class EveryBankTest(unittest.TestCase):
    def banks(self) -> "list[Path]":
        return sorted(BANKS.glob("*.json"))

    def test_there_are_banks_to_check(self):
        # A glob that matches nothing makes every assertion below vacuous, and this lane has already
        # published one reading from a split it had not checked was covered.
        self.assertGreaterEqual(len(self.banks()), 8)

    def test_every_bank_is_the_schema_the_arm_reads(self):
        for path in self.banks():
            with self.subTest(bank=path.name):
                payload = json.loads(path.read_text(encoding="utf-8"))
                self.assertEqual(payload["schema"], distill.SCHEMA)

    def test_no_bank_has_a_defect(self):
        for path in self.banks():
            with self.subTest(bank=path.name):
                self.assertEqual(distill.validate_bank(json.loads(path.read_text(encoding="utf-8"))), [])

    def test_every_bank_says_which_registration_it_belongs_to(self):
        # The provenance is the difference between an arm and a bank someone found in a directory. It is
        # required of every file here for the same reason `pass_header` records the arm's knobs.
        for path in self.banks():
            with self.subTest(bank=path.name):
                source = json.loads(path.read_text(encoding="utf-8")).get("source") or {}
                self.assertTrue(
                    source.get("registration") or source.get("prompt"),
                    f"{path.name} names neither a registration nor a prompt",
                )


class ValidatorTest(unittest.TestCase):
    def test_a_clean_bank_has_no_defects(self):
        self.assertEqual(distill.validate_bank(clean_payload()), [])

    def test_the_wrong_schema_is_reported(self):
        payload = clean_payload()
        payload["schema"] = "microglia.alfworld-bank/0"
        self.assertEqual(len(distill.validate_bank(payload)), 1)

    def test_no_entries_is_reported_once_rather_than_per_entry(self):
        payload = clean_payload()
        payload["entries"] = []
        self.assertEqual(len(distill.validate_bank(payload)), 1)

    def test_entries_that_are_not_a_list_are_reported(self):
        payload = clean_payload()
        payload["entries"] = {"1": "Open the fridge."}
        self.assertEqual(len(distill.validate_bank(payload)), 1)

    def test_an_entry_without_a_text_is_reported(self):
        payload = clean_payload()
        payload["entries"] = [{"votes": 3}]
        self.assertEqual(len(distill.validate_bank(payload)), 1)

    def test_an_empty_entry_is_reported(self):
        payload = clean_payload()
        payload["entries"].append({"text": "   ", "votes": 1})
        self.assertIn("entry 2 is empty", distill.validate_bank(payload))

    def test_an_untrimmed_entry_is_reported(self):
        # Untrimmed text changes the rendered length the price is quoted at without changing a word.
        payload = clean_payload()
        payload["entries"].append({"text": " Close it again.", "votes": 1})
        self.assertIn("entry 2 is untrimmed", distill.validate_bank(payload))

    def test_a_second_line_is_reported(self):
        payload = clean_payload()
        payload["entries"].append({"text": "Open it.\nThen close it.", "votes": 1})
        self.assertIn("entry 2 spans more than one line", distill.validate_bank(payload))

    def test_an_entry_that_numbers_itself_is_reported(self):
        # What a bank pasted out of a rendered prompt looks like, and it renders as `2. 2. …`.
        payload = clean_payload()
        payload["entries"].append({"text": "2. Then close it.", "votes": 1})
        self.assertIn("entry 2 carries its own number", distill.validate_bank(payload))

    def test_votes_must_be_a_count(self):
        for bad in (-1, "3", True, 2.5, None):
            with self.subTest(votes=bad):
                payload = clean_payload()
                payload["entries"][0]["votes"] = bad
                self.assertIn(f"entry 1 has votes {bad!r}", distill.validate_bank(payload))

    def test_one_rule_stored_twice_is_reported_in_both_directions(self):
        # ExpeL's merge test is directional because it streams a reply against a growing list. A stored
        # bank has no arrival order, so either containment is the same defect.
        longer = "Open the fridge first, then put the apple in it."
        for first, second in ((longer, "open the fridge first"), ("open the fridge first", longer)):
            with self.subTest(first=first[:20]):
                payload = clean_payload()
                payload["entries"] = [{"text": first, "votes": 1}, {"text": second, "votes": 1}]
                self.assertIn("entries 1 and 2 are one rule stored twice", distill.validate_bank(payload))

    def test_two_rules_that_merely_share_words_are_not_a_repeat(self):
        payload = clean_payload()
        payload["entries"] = [
            {"text": "Open the fridge before putting the apple in it.", "votes": 1},
            {"text": "Open the microwave before putting the bowl in it.", "votes": 1},
        ]
        self.assertEqual(distill.validate_bank(payload), [])

    def test_a_bank_past_its_caps_margin_is_reported(self):
        payload = clean_payload()
        payload["cap"] = 1
        payload["entries"] = [{"text": f"Rule number {index}.", "votes": 1} for index in range(1, 8)]
        self.assertEqual(len(distill.validate_bank(payload)), 1)

    def test_a_bank_without_a_cap_is_not_checked_against_one(self):
        payload = clean_payload()
        payload.pop("cap")
        payload["entries"] = [{"text": f"Rule number {index}.", "votes": 1} for index in range(1, 12)]
        self.assertEqual(distill.validate_bank(payload), [])

    def test_a_tag_no_game_can_match_is_reported(self):
        # The failure this guards is silent by construction: `--gate-kind` selects by equality against the kind
        # `task_kind_of` returns, so a tag spelled `washing` is a rule that never fires while the arm reports a
        # pack of one entry — the tag is read, the rule is not.
        payload = clean_payload()
        payload["entries"][0]["kinds"] = ["washing"]
        self.assertIn("is tagged ['washing'], which no game can match", distill.validate_bank(payload)[0])

    def test_a_tag_that_is_not_a_list_of_names_is_reported(self):
        for bad in ("put", [], [3], {"put": True}):
            with self.subTest(kinds=bad):
                payload = clean_payload()
                payload["entries"][0]["kinds"] = bad
                self.assertEqual(len(distill.validate_bank(payload)), 1)

    def test_every_published_kind_is_a_tag_some_bank_uses(self):
        # `KINDS` is read from the driver's prefix table, so a seventh task type would arrive here first and fail
        # as "this kind has no sentence" rather than as an arm that silently carries nothing for those games.
        tags = set()
        for path in sorted(BANKS.glob("*.json")):
            for entry in json.loads(path.read_text(encoding="utf-8")).get("entries") or []:
                tags |= set(entry.get("kinds") or [])
        self.assertEqual(tags, set(distill.KINDS))


class LengthTest(unittest.TestCase):
    def test_the_quoted_length_excludes_the_header(self):
        # The header is a constant of the template, so a figure that included it would make every
        # compression look smaller than it is — the one comparison the current sweep is about.
        payload = clean_payload()
        text = payload["entries"][0]["text"]
        self.assertEqual(distill.bank_length(payload), len(text))
        self.assertEqual(len(driver.render_pack([text])), len(text) + len(driver.PACK_HEADER) + len("\n1. \n\n"))

    def test_an_empty_bank_is_zero_rather_than_an_error(self):
        self.assertEqual(distill.bank_length({"entries": []}), 0)
        self.assertEqual(distill.bank_length({}), 0)


class DesignTest(unittest.TestCase):
    """The four banks that are meant to be one grid, and the guard the compressed one needs.

    The sweep is a 2×2: the registered block (four entries) and the bare pair (two) on the long side, the
    one-sentence arm and the compressed pair on the short side. The compressed bank is what separates
    *characters* from *statements*: it carries the bare pair's operations at the one-sentence arm's length,
    so if that arm wins and this one does not, the cost is in the count of statements rather than in the
    text — and if this one wins too, the cost is in the characters and a store can be made cheap by
    rewriting what it already knows.
    """

    OPERATIONS = ("inventory", "silent", "move <object> to <receptacle>", "container")

    def text_of(self, name: str) -> str:
        return " ".join(entry["text"] for entry in payload_of(name)["entries"])

    def rendered(self, name: str) -> int:
        return len(driver.render_pack([entry["text"] for entry in payload_of(name)["entries"]]))

    def test_the_compressed_pair_keeps_every_operation_it_claims(self):
        terse = self.text_of("bank-putpair-terse-2.json").lower()
        declared = payload_of("bank-putpair-terse-2.json")["source"]["operations_kept"]
        self.assertGreaterEqual(len(declared), 5)
        for operation in self.OPERATIONS:
            with self.subTest(operation=operation):
                self.assertIn(operation, terse)

    def test_the_two_banks_differ_in_register_rather_than_in_what_they_ask_for(self):
        # The one operation whose wording is the point of the compression: the prose names the class of
        # receptacle, the compressed one says "that type". Both ask for a second receptacle; the guard is
        # that the request survives at all, which is what the row above cannot see.
        self.assertIn("another receptacle of that type", self.text_of("bank-putpair-terse-2.json"))
        self.assertIn("a different valid receptacle of the same type", self.text_of("bank-putpair-2.json"))

    def test_the_compressed_pair_is_matched_in_length_to_the_one_sentence_arm(self):
        # R174.1's arm rendered at 489 characters. The tolerance is the one every registration in this
        # lane uses for a length claim: 5%.
        self.assertAlmostEqual(self.rendered("bank-putpair-terse-2.json") / 489, 1.0, delta=0.05)

    def test_the_compressed_pair_is_shorter_than_the_bare_pair_by_a_third(self):
        terse = payload_of("bank-putpair-terse-2.json")
        prose = payload_of("bank-putpair-2.json")
        self.assertEqual(len(terse["entries"]), len(prose["entries"]))
        share = distill.bank_length(terse) / distill.bank_length(prose)
        self.assertLess(share, 0.6)
        self.assertGreater(share, 0.4)

    def test_the_grid_does_not_collapse(self):
        # Four banks, four lengths, in the order the design needs: the block is the longest, then the pair,
        # then the compressed pair, and the compressed pair sits beside the one sentence rather than past
        # it. The block's and the pair's numbers are the ones the register quotes, so a bank edited in
        # place fails here rather than silently re-pricing a paid arm.
        self.assertEqual(self.rendered("bank-44754440122.json"), 1312)
        self.assertEqual(self.rendered("bank-putpair-2.json"), 802)
        self.assertGreater(self.rendered("bank-putpair-2.json"), self.rendered("bank-putpair-terse-2.json"))


class RawTrajectoryTest(unittest.TestCase):
    """The bank that is evidence rather than advice, at the length of the advice it is compared to.

    `arXiv:2605.12978` finds that repeated abstraction degrades a useful memory and that raw trajectories stay
    competitive. This lane has spent five rounds distilling advice and never once offered the model the evidence
    the advice was distilled from, so the claim has never been testable here. It is testable in one arm: the
    verbatim segment of a won training game that shows a failed `put`, the model's own reasoning about phrasing,
    and the `move` that succeeded — 505 rendered characters against the one-sentence arm's 489.
    """

    def payload(self) -> dict:
        return payload_of("bank-rawput-1.json")

    def test_the_segment_is_verbatim_evidence_and_names_both_operations(self):
        text = self.payload()["entries"][0]["text"]
        for phrase in ("Nothing happens.", "> move toiletpaper 1 to toiletpaperhanger 1", "You move the toiletpaper 1"):
            with self.subTest(phrase=phrase):
                self.assertIn(phrase, text)
        # Multi-line is what makes it evidence rather than a sentence, and the bank has to declare it for the
        # validator to accept it and for `render_pack` to indent it under one number.
        self.assertIn("\n", text)
        self.assertEqual(self.payload()["render"], "transcript")

    def test_it_is_matched_in_length_to_the_one_sentence_arm(self):
        rendered = len(driver.render_pack([self.payload()["entries"][0]["text"]]))
        self.assertAlmostEqual(rendered / 489, 1.0, delta=0.05)

    def test_it_carries_the_run_and_the_game_it_came_from(self):
        # A trajectory without provenance is a story. The register quotes the run id and the gamefile so the
        # segment can be re-read out of the artefact rather than trusted.
        source = self.payload()["source"]
        self.assertIn("44731175801", source["provenance"])
        self.assertIn("game.tw-pddl", source["provenance"])
        self.assertIn("verbatim", source["construction"])

    def test_a_multiline_bank_without_the_declaration_is_refused(self):
        payload = self.payload()
        payload.pop("render")
        self.assertIn("entry 1 spans more than one line", distill.validate_bank(payload))


class ProvenancePairTest(unittest.TestCase):
    """The two R178 banks: one sentence, two clauses, exactly the same rendered length.

    The round's claim is that `1a − 1b` is **provenance and nothing else**. That claim is only as good as the
    two files: if the clauses differ in length, the reading is provenance *plus* length, and this lane has
    already measured that a longer pack is paid for at the entry count (R174.2: −3.4 to −3.7 pp per sentence in
    a padded block). So this pair is held to **equality**, not to the 5% tolerance the earlier length claims
    used — a pair four characters apart cannot be read as a one-clause difference at any sample size.

    The second guard is the one that keeps the treatment honest. The clause has to name a run, and the other
    clause has to name nothing a reader could mistake for evidence, which is checked structurally: the control
    carries no digit at all. That is what makes "the difference between the arms is the source line" a property
    of the files rather than a sentence in a registration.
    """

    BASE = "bank-putmove-1.json"
    TREATMENT = "bank-putmove-source-1.json"
    CONTROL = "bank-putmove-note-1.json"
    CLAUSE = 62

    def text(self, name: str) -> str:
        return payload_of(name)["entries"][0]["text"]

    def rendered(self, name: str) -> int:
        return len(driver.render_pack([self.text(name)]))

    def clause(self, name: str) -> str:
        return self.text(name)[len(self.text(self.BASE)):]

    def test_both_arms_carry_the_sentence_byte_for_byte(self):
        base = self.text(self.BASE)
        for name in (self.TREATMENT, self.CONTROL):
            with self.subTest(bank=name):
                self.assertTrue(self.text(name).startswith(base))
                self.assertEqual(self.text(name)[: len(base)], base)

    def test_the_two_arms_render_the_same_length(self):
        # Equality rather than a tolerance: this is the pair whose whole reading is one clause.
        self.assertEqual(self.rendered(self.TREATMENT), self.rendered(self.CONTROL))
        self.assertEqual(self.rendered(self.TREATMENT), self.rendered(self.BASE) + self.CLAUSE)

    def test_the_clauses_are_the_same_length_and_in_the_same_position(self):
        # Same position is a separate claim from same length: a clause prepended to the control and appended to
        # the treatment would pass the length check and fail the design.
        self.assertEqual(len(self.clause(self.TREATMENT)), len(self.clause(self.CONTROL)))
        self.assertTrue(self.clause(self.TREATMENT).startswith(" ["))

    def test_the_treatment_names_a_run_and_the_control_names_no_number(self):
        treatment = self.clause(self.TREATMENT)
        control = self.clause(self.CONTROL)
        self.assertRegex(treatment, r"^ \[source: one won pick_and_place_simple game, run \d{11}\]$")
        self.assertNotRegex(control, r"[0-9]")

    def test_the_citation_is_the_run_the_metadata_names(self):
        # The audit record 34.254: the clause cites a run in which the entry **won**, and the sentence was distilled from a
        # different run. Both are in the file now, so the next reader does not have to reconstruct which is which
        # from two run ids in two documents.
        source = payload_of(self.TREATMENT)["source"]
        self.assertIn(source["cited_run"], self.clause(self.TREATMENT))
        self.assertNotEqual(source["cited_run"], source["distilled_from_run"])
        self.assertIn(source["distilled_from_run"], source["note"])
        self.assertIn("won", source["kind"])


class GhostCitationTest(unittest.TestCase):
    """R179's arm: the same 551 characters, citing a run that does not exist.

    A bank in this tree that looks like a mistake is a bank somebody will fix. This one is a mistake on
    purpose — the arm is the claim, not the content — so the file has to say so in a field a test can read,
    and the clause has to differ from R178's true citation **only** in the run id, or the arm would be
    provenance plus a second difference.
    """

    GHOST = "bank-putmove-ghost-1.json"
    SOURCE = "bank-putmove-source-1.json"

    def payload(self) -> dict:
        return payload_of(self.GHOST)

    def clause(self, name: str) -> str:
        base = payload_of("bank-putmove-1.json")["entries"][0]["text"]
        return payload_of(name)["entries"][0]["text"][len(base):]

    def test_it_is_the_same_length_as_the_arm_it_is_read_against(self):
        rendered = len(driver.render_pack([self.payload()["entries"][0]["text"]]))
        self.assertEqual(rendered, 551)
        self.assertEqual(self.clause(self.GHOST), self.clause(self.SOURCE).replace("44841962248", "44800000000"))

    def test_it_declares_that_its_citation_is_false(self):
        source = self.payload()["source"]
        self.assertIs(source["false_by_construction"], True)
        self.assertEqual(source["cited_run"], "44800000000")
        self.assertIn("FALSE BY CONSTRUCTION", source["note"])


class PhraseAblationTest(unittest.TestCase):
    """R180's arm: the sentence with its second operation removed, at the length it is read against.

    The sentence states two operations — swap `put` for `move`, then try another receptacle of the same type
    and open it if it is a container — and the lane has never known which of them carries the +21.90 pp. The
    ablation keeps the first byte for byte, drops the second, and pads to the same 551 rendered characters, so
    the comparison with `bank-putmove-note-1.json` is one clause.

    The guard matters more than usual here: an ablation that also changed the length would be readable as
    "shorter" rather than as "less instruction", and every arm in this lane has been the wrong length at least
    once before it was checked.
    """

    ABLATED = "bank-putmove-phrase-1.json"
    FULL = "bank-putmove-note-1.json"
    HEAD = (
        'If a "put" action repeatedly fails despite being at the correct location and holding the object, '
        'try the alternative phrasing "move <object> to <receptacle>"'
    )

    def text(self, name: str) -> str:
        return payload_of(name)["entries"][0]["text"]

    def test_it_keeps_the_first_operation_byte_for_byte(self):
        self.assertTrue(self.text(self.ABLATED).startswith(self.HEAD))
        self.assertTrue(self.text(self.FULL).startswith(self.HEAD))

    def test_the_second_operation_is_gone(self):
        text = self.text(self.ABLATED).lower()
        for phrase in ("different valid receptacle", "ensure it is open", "if that also fails"):
            with self.subTest(phrase=phrase):
                self.assertNotIn(phrase, text)
        self.assertIn("different valid receptacle", self.text(self.FULL).lower())

    def test_it_is_the_same_length_as_the_arm_it_is_read_against(self):
        ablated = len(driver.render_pack([self.text(self.ABLATED)]))
        full = len(driver.render_pack([self.text(self.FULL)]))
        self.assertEqual(ablated, full)
        self.assertEqual(ablated, 551)

    def test_the_filler_carries_no_digit_and_names_no_step(self):
        filler = self.text(self.ABLATED)[len(self.HEAD):]
        self.assertNotRegex(filler, r"[0-9]")
        self.assertNotIn("receptacle", filler.lower())
        self.assertIn("no operation", filler)


class RepairAnchorTest(unittest.TestCase):
    """R181 re-reads an arm R178 already bought, so the bank has to be the same bytes.

    The round's whole claim is a comparison *across* a driver change: the same bank, the same 274 games, a
    driver that no longer answers a refused command with `OK.`. If the anchor bank were edited afterwards — a
    word tightened, a clause added — the "before" column and the "after" column would no longer be the same
    treatment, and nothing in the arm files would say so: `pack chars` would still be 551, `carried` would
    still be 1.0, and the delta would be read as the repair.
    """

    def section(self) -> str:
        text = (HERE / "REGISTRATION.md").read_text(encoding="utf-8")
        start = text.index("## R181 —")
        end = text.find("\n## ", start + 1)
        return text[start:] if end == -1 else text[start:end]

    def test_the_registration_names_the_bank_it_re_reads(self):
        self.assertIn("bank-putmove-note-1.json", self.section())

    def test_the_hash_the_registration_records_is_the_hash_on_disk(self):
        import hashlib
        import re

        recorded = re.search(r"sha256 ([0-9a-f]{64})", self.section())
        self.assertIsNotNone(recorded, "R181 records no sha256, so a later edit is undetectable")
        actual = hashlib.sha256((BANKS / "bank-putmove-note-1.json").read_bytes()).hexdigest()
        self.assertEqual(recorded.group(1), actual, "the bank R181 re-reads is not the bank it recorded")

    def test_the_repair_answers_a_refused_command_with_the_corpus_own_word(self):
        # The defect is one string. `OK.` is the examples' answer to a thought that was only a thought; the
        # corpus answers a command that changed nothing with `Nothing happens.`, so that is the string a turn
        # whose command was refused has to get, and a later "nicer" wording would be a second invented token.
        self.assertEqual(driver.NO_OP, "Nothing happens.")
        self.assertNotEqual(driver.NO_OP, "OK.")


class FormatOperatorTest(unittest.TestCase):
    """R182's arm: the dead operation's slot, at the same length, carrying the operation the failures point at.

    R180 measured operation (2) as −0.73 pp at an identical 551 characters and R181 measured 16.5 refused commands
    per lost `put` game with `put` unmoved after the false acknowledgement was repaired. So the arm is R180's ablated
    entry with its **197-character tail** replaced — nothing else may differ, or the reading is a length effect or a
    head effect rather than the tail's.
    """

    LINE = "bank-putmove-line-1.json"
    ABLATED = "bank-putmove-phrase-1.json"
    HEAD = (
        'If a "put" action repeatedly fails despite being at the correct location and holding the object, '
        'try the alternative phrasing "move <object> to <receptacle>"'
    )

    def text(self, name: str) -> str:
        return payload_of(name)["entries"][0]["text"]

    def test_it_keeps_the_first_operation_byte_for_byte(self):
        self.assertTrue(self.text(self.LINE).startswith(self.HEAD))
        self.assertEqual(self.text(self.LINE)[: len(self.HEAD)], self.text(self.ABLATED)[: len(self.HEAD)])

    def test_it_is_the_same_length_as_the_arm_it_is_read_against(self):
        rendered = len(driver.render_pack([self.text(self.LINE)]))
        self.assertEqual(rendered, len(driver.render_pack([self.text(self.ABLATED)])))
        self.assertEqual(rendered, 551)

    def test_the_only_difference_is_the_tail(self):
        tail = self.text(self.LINE)[len(self.HEAD):]
        other = self.text(self.ABLATED)[len(self.HEAD):]
        self.assertNotEqual(tail, other)
        self.assertEqual(len(tail), len(other))
        self.assertEqual(len(tail), 197)

    def test_the_tail_names_the_format_and_nothing_else(self):
        tail = self.text(self.LINE)[len(self.HEAD):].lower()
        self.assertIn("alone on its own line", tail)
        self.assertIn("shares a line with a thought", tail)
        # The registry's void condition: a digit or an object name would make the tail a second task hint rather
        # than a statement about how to write the turn.
        self.assertNotRegex(tail, r"[0-9]")
        for word in ("receptacle", "cabinet", "countertop", "shelf", "drawer"):
            with self.subTest(word=word):
                self.assertNotIn(word, tail)

    def test_the_earlier_operations_are_not_restated(self):
        # R180 measured the container check dead. A tail that quietly restored it would make this arm a
        # re-measurement of R178 rather than of the format.
        tail = self.text(self.LINE)[len(self.HEAD):].lower()
        for phrase in ("different valid receptacle", "ensure it is open", "if that also fails"):
            with self.subTest(phrase=phrase):
                self.assertNotIn(phrase, tail)



class PreconditionBankTest(unittest.TestCase):
    """R185's bank: the same 551 rendered characters, one tail swapped for the failure the games show.

    The round is a one-variable comparison inside a single sentence. `bank-putmove-line-1.json` spends its first
    157 characters on the put-to-move phrasing and its last 197 on the format instruction. R183 moved the *reader*
    and the format instruction became inert there: `any-line` executes a command on a later line, so telling the
    model to write one does not change what the world receives. The nine `put` games that still lose therefore lose
    for a reason that is not the format, and their episodes name it — a take from a closed container answers
    `Nothing happens.`, and every put afterwards fails with it.

    So the tail carries that precondition instead, at the same length, in one entry, with the prefix untouched.
    Everything below is the guard that makes "one variable" true rather than claimed: if the prefix drifts, the
    bank measures a different sentence; if the length drifts, it measures a different price; and if the format
    clause survives anywhere in the text, the swapped tail is not the only change.
    """

    NAME = "bank-putprecond-1.json"
    SOURCE = "bank-putmove-line-1.json"

    def text(self) -> str:
        return payload_of(self.NAME)["entries"][0]["text"]

    def test_it_is_length_matched_to_the_bank_it_replaces(self):
        # 551 is the rendered length every arm of this lane has paid since R180, and the price of a pack is its
        # characters, so a bank that is four characters longer is a different treatment before it is a different
        # sentence.
        entries = [entry["text"] for entry in payload_of(self.NAME)["entries"]]
        self.assertEqual(len(entries), 1)
        self.assertEqual(len(entries[0]), 354)
        self.assertEqual(len(driver.render_pack(entries)), 551)

    def test_the_prefix_is_the_sentence_it_leaves_alone(self):
        # The put-to-move phrasing is the operation R182 measured as the winning sentence's live half. R185 does not
        # touch it, and the equality is what makes the round a statement about the tail.
        source = payload_of(self.SOURCE)["entries"][0]["text"]
        self.assertEqual(self.text()[:157], source[:157])
        self.assertEqual(payload_of(self.SOURCE)["source"]["registration"], "R182 row 1a")

    def test_the_tail_is_the_precondition_the_lost_games_show(self):
        tail = self.text()[157:].lower()
        self.assertEqual(len(tail), 197)
        self.assertTrue(tail.startswith(". a closed container"))  # it continues the sentence, not a list
        for word in ("closed", "open", "take", "put", "nothing happens"):
            with self.subTest(word=word):
                self.assertIn(word, tail)
        for container in ("cabinet", "fridge", "drawer"):
            with self.subTest(container=container):
                self.assertIn(container, tail)

    def test_the_format_clause_is_gone_rather_than_moved(self):
        # The one way to lose the round's meaning without changing its length: keep "on its own line" somewhere in
        # the 354 characters and the reading attributes an inert instruction's effect to the precondition.
        text = self.text().lower()
        for phrase in ("own line", "shares a line", "read as part of the thought"):
            with self.subTest(phrase=phrase):
                self.assertNotIn(phrase, text)

    def test_the_source_block_states_the_relationship_the_test_checks(self):
        source = payload_of(self.NAME)["source"]
        self.assertEqual(source["registration"], "R185")
        self.assertIn("157", source["matches"])
        self.assertIn("197", source["matches"])
        self.assertIn("one command per turn, on its own line", source["operations_replaced"])
        self.assertIn("open the container before taking from it", source["operations_written"])


class ScopedBankTest(unittest.TestCase):
    """R186's bank: the same 551 characters for every game, a different 197-character tail for `put`.

    R185 swapped one tail and every kind read it: `put` gained six games and `clean` lost thirteen. The repair is not a
    better sentence but a narrower one, and the lane already has the mechanism for it -- entries carry `kinds` tags and
    `--gate-kind` selects among them. What has to hold for the round to be a scope test rather than a length test is
    that **every game still renders 551 characters and exactly one entry**, which is only true if the tags partition
    the six kinds. This class is that partition check, because a tag that overlaps makes `put` carry two entries and a
    tag that leaves a kind out makes that kind carry none.
    """

    NAME = "bank-putscope-2.json"
    KINDS = ("clean", "cool", "examine", "heat", "put", "puttwo")

    def payload(self) -> dict:
        return payload_of(self.NAME)

    def test_the_tags_partition_the_six_kinds(self):
        tags = [set(entry["kinds"]) for entry in self.payload()["entries"]]
        self.assertEqual(len(tags), len(self.payload()["entries"]))
        self.assertEqual(set().union(*tags), set(self.KINDS))
        for left in range(len(tags)):
            for right in range(left + 1, len(tags)):
                with self.subTest(pair=(left, right)):
                    self.assertEqual(tags[left] & tags[right], set())

    def test_every_kind_carries_one_entry_at_551_characters(self):
        payload = self.payload()
        rules = [entry["text"] for entry in payload["entries"]]
        kinds = [entry["kinds"] for entry in payload["entries"]]
        for kind in self.KINDS:
            with self.subTest(kind=kind):
                selected = driver.applicable(rules, kinds, kind)
                self.assertEqual(len(selected), 1)
                self.assertEqual(len(driver.render_pack(selected)), 551)

    def test_the_five_untargeted_kinds_get_r183s_sentence_byte_for_byte(self):
        # The whole claim of the round: those games are not being helped or hurt, they are being held still.
        payload = self.payload()
        rules = [entry["text"] for entry in payload["entries"]]
        kinds = [entry["kinds"] for entry in payload["entries"]]
        r183 = payload_of("bank-putmove-line-1.json")["entries"][0]["text"]
        for kind in ("clean", "cool", "examine", "heat", "puttwo"):
            with self.subTest(kind=kind):
                self.assertEqual(driver.applicable(rules, kinds, kind), [r183])

    def test_put_gets_r185s_sentence_and_nothing_else(self):
        payload = self.payload()
        rules = [entry["text"] for entry in payload["entries"]]
        kinds = [entry["kinds"] for entry in payload["entries"]]
        self.assertEqual(
            driver.applicable(rules, kinds, "put"), [payload_of("bank-putprecond-1.json")["entries"][0]["text"]]
        )

    def test_the_two_entries_are_length_matched(self):
        lengths = {len(entry["text"]) for entry in self.payload()["entries"]}
        self.assertEqual(lengths, {354})

class RegroupedBankTest(unittest.TestCase):
    """R187's bank: the same two sentences and the same 551 characters, with the boundary moved by one kind group.

    R186 scoped the precondition to `put` and the five kinds it was withheld from moved one game, which settles one
    direction: the entry costs nothing where it is not read. The open question is the other direction, and it is not a
    question about text -- `cool` puts an object in a fridge after changing its temperature, `heat` in a microwave,
    `puttwo` two objects in one receptacle, so all three take from a closed container exactly as `put` does. This bank
    gives them the precondition and leaves `clean` (a sink) and `examine` (a look) on R183's sentence **byte for byte**,
    which means the round carries its own control inside its own bank: if `clean` and `examine` move, the movement is
    variance, because their packs are frozen.
    """

    NAME = "bank-putscope-3.json"
    KINDS = ("clean", "cool", "examine", "heat", "put", "puttwo")
    TARGETED = ("put", "cool", "heat", "puttwo")
    HELD = ("clean", "examine")

    def payload(self) -> dict:
        return payload_of(self.NAME)

    def rules(self) -> "tuple[list[str], list[list[str]]]":
        payload = self.payload()
        return [entry["text"] for entry in payload["entries"]], [entry["kinds"] for entry in payload["entries"]]

    def test_the_tags_partition_the_six_kinds(self):
        tags = [set(entry["kinds"]) for entry in self.payload()["entries"]]
        self.assertEqual(set().union(*tags), set(self.KINDS))
        for left in range(len(tags)):
            for right in range(left + 1, len(tags)):
                with self.subTest(pair=(left, right)):
                    self.assertEqual(tags[left] & tags[right], set())

    def test_every_kind_carries_one_entry_at_551_characters(self):
        rules, kinds = self.rules()
        for kind in self.KINDS:
            with self.subTest(kind=kind):
                selected = driver.applicable(rules, kinds, kind)
                self.assertEqual(len(selected), 1)
                self.assertEqual(len(driver.render_pack(selected)), 551)

    def test_the_four_placing_kinds_get_the_precondition(self):
        rules, kinds = self.rules()
        precondition = payload_of("bank-putprecond-1.json")["entries"][0]["text"]
        for kind in self.TARGETED:
            with self.subTest(kind=kind):
                self.assertEqual(driver.applicable(rules, kinds, kind), [precondition])

    def test_the_two_kinds_that_do_not_place_keep_r183s_sentence_byte_for_byte(self):
        rules, kinds = self.rules()
        r183 = payload_of("bank-putmove-line-1.json")["entries"][0]["text"]
        for kind in self.HELD:
            with self.subTest(kind=kind):
                self.assertEqual(driver.applicable(rules, kinds, kind), [r183])

    def test_exactly_the_boundary_moved_against_r186(self):
        # The one-variable claim, asserted rather than described: comparing the two banks kind by kind, the packs that
        # changed are `cool`, `heat` and `puttwo` and the packs that did not are `clean`, `examine` and `put`.
        here = self.rules()
        there = payload_of("bank-putscope-2.json")
        other = ([entry["text"] for entry in there["entries"]], [entry["kinds"] for entry in there["entries"]])
        moved = {
            kind
            for kind in self.KINDS
            if driver.digest_of(driver.applicable(*here, kind)) != driver.digest_of(driver.applicable(*other, kind))
        }
        self.assertEqual(moved, {"cool", "heat", "puttwo"})

    def test_the_two_entries_are_length_matched(self):
        self.assertEqual({len(entry["text"]) for entry in self.payload()["entries"]}, {354})


class TurnBudgetBankTest(unittest.TestCase):
    """R188's bank: the published two entries untouched, one untagged sentence about the turn budget, and its placebo.

    R186's ten losses are two disjoint families of five, and only one of them is about finding things. Five games spend
    the fifty-turn pass on thoughts — 24 to 46 of them — and touch the world 4 to 26 times; five spend 0 or 1 thought
    and 49 or 50 environment steps looking for an object. The pack already moves the mean (9.23 thoughts a game in the
    control against 4.2 with the scoped bank), so the class is what the pack failed to reach rather than what it
    caused, and the entry this class guards is the direct instruction against it.

    Three properties have to hold for the round to be a content test:

    * **every kind carries two entries and 814 characters**, identical across all six, so the round moves no length;
    * **entries 1 and 2 are byte-identical to the published bank**, so the round moves no other sentence;
    * **the placebo is the same sentence permuted inside itself** — same characters, same words, no instruction — so a
      difference between the arms is content and not the 259 characters carrying it.
    """

    NAME = "bank-turnbudget-1.json"
    PLACEBO = "bank-turnbudget-1-placebo.json"
    KINDS = ("clean", "cool", "examine", "heat", "put", "puttwo")
    RENDERED = 814

    def selected(self, name: str, kind: str) -> "list[str]":
        payload = payload_of(name)
        rules = [entry["text"] for entry in payload["entries"]]
        kinds = [list(entry.get("kinds") or []) for entry in payload["entries"]]
        return driver.applicable(rules, kinds, kind)

    def test_every_kind_carries_two_entries_at_814_characters_in_both_arms(self):
        for name in (self.NAME, self.PLACEBO):
            for kind in self.KINDS:
                with self.subTest(bank=name, kind=kind):
                    selected = self.selected(name, kind)
                    self.assertEqual(len(selected), 2)
                    self.assertEqual(len(driver.render_pack(selected)), self.RENDERED)

    def test_the_new_entry_reaches_all_six_kinds_because_it_is_untagged(self):
        for kind in self.KINDS:
            with self.subTest(kind=kind):
                self.assertEqual(self.selected(self.NAME, kind)[-1], payload_of(self.NAME)["entries"][2]["text"])

    def test_the_first_two_entries_are_the_published_bank_byte_for_byte(self):
        published = payload_of("bank-putscope-2.json")["entries"]
        for name in (self.NAME, self.PLACEBO):
            for index, entry in enumerate(published):
                with self.subTest(bank=name, entry=index):
                    self.assertEqual(payload_of(name)["entries"][index]["text"], entry["text"])
                    self.assertEqual(payload_of(name)["entries"][index]["kinds"], entry["kinds"])

    def test_the_placebo_is_the_treatment_permuted_inside_itself(self):
        treatment = payload_of(self.NAME)["entries"][2]["text"]
        placebo = payload_of(self.PLACEBO)["entries"][2]["text"]
        self.assertNotEqual(treatment, placebo)
        self.assertEqual(len(treatment), len(placebo))
        # Same words, different order: the multiset is what a length-matched control preserves and what an
        # instruction cannot survive.
        self.assertEqual(sorted(treatment.split()), sorted(placebo.split()))

    def test_the_two_banks_are_two_banks(self):
        # The digest hashes text *and* tags since the audit record 34.269; two banks with one entry swapped must differ, or the
        # join's one-bank-per-label guard cannot see this round at all.
        digests = set()
        for name in (self.NAME, self.PLACEBO):
            payload = payload_of(name)
            rules = [entry["text"] for entry in payload["entries"]]
            kinds = [list(entry.get("kinds") or []) for entry in payload["entries"]]
            digests.add(driver.bank_digest_of(rules, kinds))
        self.assertEqual(len(digests), 2)

    def test_the_placebo_carries_no_command_shaped_instruction(self):
        # The permutation destroys the sentence, so the placebo has no imperative anyone can follow. Checked as the
        # absence of the treatment's own opening rather than as a grammar test, because the claim is about this pair.
        placebo = payload_of(self.PLACEBO)["entries"][2]["text"]
        self.assertNotIn("Every reply must end with a command", placebo)


class TopVoteCullTest(unittest.TestCase):
    """R442's bank: R441's eighteen seeded rules culled to the six entries the critique voted highest.

    R441's seeded refinement wrote 18 rules / 5,054 rendered characters and only tied the six-rule union at
    132/134; its registered prediction of 6-12 entries was refuted. The open question is whether the twelve
    lower-vote rules earn their 3,355 characters at all. The cull keeps the top six by vote verbatim with
    their votes, so this round is a budget ablation of the written bank and moves no text of its own.
    """

    PARENT = "bank-51920731165.json"
    NAME = "bank-51920731165-top6.json"
    RENDERED = 1699
    KEPT = 6
    DROPPED = 12

    def test_the_bank_is_the_parent_top_six_by_vote_verbatim(self):
        parent = payload_of(self.PARENT)["entries"]
        top = sorted(parent, key=lambda entry: -entry["votes"])[: self.KEPT]
        kept = payload_of(self.NAME)["entries"]
        self.assertEqual(len(kept), self.KEPT)
        self.assertEqual(kept, top)

    def test_the_bank_records_what_it_dropped(self):
        source = payload_of(self.NAME)["source"]
        self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.PARENT}")
        self.assertEqual(source["parent_entries"], 18)
        self.assertEqual(source["dropped_entries"], self.DROPPED)
        self.assertEqual(source["registration"], "R442")
        self.assertEqual(
            source["parent_sha256"],
            hashlib.sha256((BANKS / self.PARENT).read_bytes()).hexdigest(),
        )

    def test_the_pack_is_1699_characters_a_third_of_the_parents_5054(self):
        rules = [entry["text"] for entry in payload_of(self.NAME)["entries"]]
        parent_rules = [entry["text"] for entry in payload_of(self.PARENT)["entries"]]
        self.assertEqual(len(driver.render_pack(rules)), self.RENDERED)
        self.assertEqual(len(driver.render_pack(parent_rules)), 5054)
        self.assertLess(len(driver.render_pack(rules)) * 10, len(driver.render_pack(parent_rules)) * 4)

    def test_the_move_fallback_rule_is_kept(self):
        rules = [entry["text"] for entry in payload_of(self.NAME)["entries"]]
        self.assertTrue(any('use "move <object> to <location>"' in rule for rule in rules))


class RestoreAblationTest(unittest.TestCase):
    """R443's banks: R442's top-six cull plus one task-phase slice of the twelve dropped rules.

    R442 showed the dropped rules are not noise: without them the cull loses four wins and doubles harm
    (128/134, 4/126 harmed against the unculled 132/134, 2/125). The open question is which of the twelve
    carries those wins. The three banks restore them grouped by the task phase they govern — take,
    place, navigate — on top of the same six-rule verbatim prefix, so the whole sweep is a three-arm
    ablation of one partition and no rule text is written by this round. Between them the three banks
    contain each of the eighteen parent entries exactly once.
    """

    PARENT = "bank-51920731165.json"
    BASE = "bank-51920731165-top6.json"
    PHASES = {
        "bank-51920731165-restore-take.json": [8, 10, 12, 13, 15],
        "bank-51920731165-restore-place.json": [7, 9, 11, 14, 17, 18],
        "bank-51920731165-restore-navigate.json": [16],
    }
    RENDERED = {
        "bank-51920731165-restore-take.json": 3019,
        "bank-51920731165-restore-place.json": 3467,
        "bank-51920731165-restore-navigate.json": 1962,
    }
    DROPPED = 12

    def test_each_restore_bank_is_the_top_six_then_its_phase_verbatim(self):
        base = payload_of(self.BASE)["entries"]
        parent = payload_of(self.PARENT)["entries"]
        for name, positions in self.PHASES.items():
            entries = payload_of(name)["entries"]
            self.assertEqual(entries, base + [parent[p - 1] for p in positions], name)

    def test_the_three_phases_partition_the_twelve_dropped_rules(self):
        base_texts = {entry["text"] for entry in payload_of(self.BASE)["entries"]}
        dropped = {i for i, entry in enumerate(payload_of(self.PARENT)["entries"], 1) if entry["text"] not in base_texts}
        self.assertEqual(len(dropped), self.DROPPED)
        union: "set[int]" = set()
        for name, positions in self.PHASES.items():
            self.assertFalse(union & set(positions), name)
            union |= set(positions)
        self.assertEqual(union, dropped)
        self.assertEqual(6 + sum(len(v) for v in self.PHASES.values()), 18)

    def test_each_restore_bank_records_its_parent_and_slice(self):
        for name, positions in self.PHASES.items():
            source = payload_of(name)["source"]
            parent = payload_of(self.PARENT)["entries"]
            self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.PARENT}")
            self.assertEqual(source["base"], f"eval/drivers/alfworld/banks/{self.BASE}")
            self.assertEqual(source["parent_entries"], 18)
            self.assertEqual(source["base_entries"], 6)
            self.assertEqual(source["restored_entries"], len(positions))
            self.assertEqual(source["restored_positions"], positions)
            self.assertEqual(source["restored_votes"], [parent[p - 1]["votes"] for p in positions])
            self.assertEqual(source["registration"], "R443")
            self.assertEqual(source["parent_sha256"], hashlib.sha256((BANKS / self.PARENT).read_bytes()).hexdigest())

    def test_the_three_packs_render_the_sizes_the_price_is_computed_from(self):
        for name, rendered in self.RENDERED.items():
            rules = [entry["text"] for entry in payload_of(name)["entries"]]
            self.assertEqual(len(driver.render_pack(rules)), rendered, name)

    def test_the_navigate_bank_restores_only_the_navigation_rule(self):
        rules = [entry["text"] for entry in payload_of("bank-51920731165-restore-navigate.json")["entries"]]
        self.assertEqual(len(rules), 7)
        self.assertTrue(rules[-1].startswith("If navigation commands like"))

    def test_every_restore_bank_validates(self):
        for name in self.PHASES:
            self.assertEqual(distill.validate_bank(payload_of(name)), [], name)


class NavigateSeedTest(unittest.TestCase):
    """R444 seeds the puttwo contrast critique on the R443 navigate bank.

    The seed is the lane's best reading (7 rules, 1,962 rendered characters, 133/134) and the round asks
    whether the competitor's compare prompt adds one executable rule for the last loss. `distill.seed_bank`
    is the function the chained dispatch will call: a seed it refuses is a dispatch that spends money on a
    bank it cannot write, so its contract is pinned here rather than discovered in a failed job.
    """

    NAVIGATE = "bank-51920731165-restore-navigate.json"

    def test_the_navigate_bank_is_a_valid_contrast_seed_with_its_votes(self):
        entries, info = distill.seed_bank(str(BANKS / self.NAVIGATE))
        self.assertEqual(len(entries), 7)
        self.assertEqual([entry["votes"] for entry in entries], [22, 14, 13, 12, 11, 8, 2])
        self.assertEqual(info["entries"], 7)
        self.assertEqual(info["bank"], self.NAVIGATE)
        self.assertEqual(info["sha256"], hashlib.sha256((BANKS / self.NAVIGATE).read_bytes()).hexdigest())
        self.assertEqual(distill.validate_bank(payload_of(self.NAVIGATE)), [])

    def test_the_seed_is_the_verbatim_navigate_restore_with_its_provenance(self):
        entries, _ = distill.seed_bank(str(BANKS / self.NAVIGATE))
        payload = payload_of(self.NAVIGATE)
        self.assertEqual([entry["text"] for entry in entries], [entry["text"] for entry in payload["entries"]])
        self.assertEqual(payload["source"]["registration"], "R443")
        self.assertEqual(payload["source"]["phase"], "navigate")


class RefinedBankTest(unittest.TestCase):
    """R444: the puttwo contrast critique seeded on the navigate bank wrote an 11-rule bank, 4 added / 1 edited.

    R443's seven-rule bank read 133/134 twice (R443 and the R444 reproduction) and left one loss: `puttwo`,
    `pick_two_obj_and_place-KeyChain-None-Safe-219` (trial `...423115`) at the 50-step cap. The refinement pass
    re-read the two paid `valid_seen` passes' 14 puttwo failure pairs against same-kind wins with the navigate
    bank as EXISTING RULES. The written bank (11 entries, 3,147 rendered chars) keeps six seed rules verbatim
    and edits the seventh by one word, adds four rules, and reads 133/134 again on the sweep.
    """

    REFINED = "bank-51952004169.json"
    SEED = "bank-51920731165-restore-navigate.json"

    def test_the_refined_bank_is_written_and_valid(self):
        payload = payload_of(self.REFINED)
        self.assertEqual(distill.validate_bank(payload), [])
        self.assertEqual(len(payload["entries"]), 11)
        self.assertEqual(len(driver.render_pack([e["text"] for e in payload["entries"]])), 3147)

    def test_the_refined_bank_records_the_critique_it_came_from(self):
        payload = payload_of(self.REFINED)
        source = payload["source"]
        self.assertEqual(source["seed"]["bank"], self.SEED)
        self.assertEqual(source["seed"]["entries"], 7)
        self.assertEqual(source["seed"]["sha256"], hashlib.sha256((BANKS / self.SEED).read_bytes()).hexdigest())
        self.assertEqual(source["pairs"], 14)
        self.assertEqual(source["failures"], 14)
        self.assertEqual(source["successes"], 10)
        self.assertEqual(source["kinds"], ["puttwo"])
        self.assertEqual(payload["calls"], 14)
        self.assertEqual(payload["cap"], 20)
        self.assertEqual(payload["stats"]["by_kind"], {"ADD": 4, "AGREE": 40, "EDIT": 1, "REMOVE": 0})
        self.assertEqual(payload["stats"]["culled"], 0)

    def test_six_seed_rules_survive_verbatim_and_the_seventh_is_edited_by_one_word(self):
        seed = [e["text"] for e in payload_of(self.SEED)["entries"]]
        refined = [e["text"] for e in payload_of(self.REFINED)["entries"]]
        self.assertEqual(len([text for text in seed if text in refined]), 6)
        missing = [text for text in seed if text not in refined]
        self.assertEqual(len(missing), 1)
        edited = [text for text in refined if text not in seed and text.startswith(missing[0][:100])]
        self.assertEqual(len(edited), 1)
        self.assertEqual(edited[0].replace("a placement is blocked", "one placement is blocked"), missing[0])

    def test_the_refined_bank_carries_its_votes_and_adds_four_rules(self):
        refined = payload_of(self.REFINED)["entries"]
        self.assertEqual([e["votes"] for e in refined], [32, 24, 20, 15, 12, 11, 6, 4, 3, 2, 2])
        seed_texts = {e["text"] for e in payload_of(self.SEED)["entries"]}
        added = [e["text"] for e in refined if e["text"] not in seed_texts]
        self.assertEqual(len(added), 5)  # the four ADD rules plus the one-word edit of seed 6


class RefinementAblationTest(unittest.TestCase):
    """R445: leave-one-out ablation of the R444b refined bank, plus the one-word revert.

    R444b's 11-rule bank read 133/134 (the same as its 7-rule seed) and swapped which of the two
    `KeyChain-None-Safe-219` trials is lost. It differs from the seed in three ways at once: four added
    rules, one word of the seed's step-budget rule ("one" -> "a"), and vote order. This grid removes one
    added rule at a time from the refined bank (four cells of 10 entries) and, as a fifth cell, reverts
    the one word, so each cell differs from the refined bank in exactly one change.
    """

    PARENT = "bank-51952004169.json"
    SEED = "bank-51920731165-restore-navigate.json"
    LOO = {
        "bank-51952004169-loo-altverb.json": 7,
        "bank-51952004169-loo-verify.json": 9,
        "bank-51952004169-loo-firstrecep.json": 10,
        "bank-51952004169-loo-multiinst.json": 11,
    }
    WORDONE = "bank-51952004169-wordone.json"
    RENDERED = {
        "bank-51952004169-loo-altverb.json": 2876,
        "bank-51952004169-loo-verify.json": 2808,
        "bank-51952004169-loo-firstrecep.json": 2893,
        "bank-51952004169-loo-multiinst.json": 2822,
    }

    def test_each_leave_one_out_is_the_refined_bank_minus_exactly_one_entry(self):
        parent = payload_of(self.PARENT)["entries"]
        for name, position in self.LOO.items():
            entries = payload_of(name)["entries"]
            self.assertEqual(entries, parent[: position - 1] + parent[position:], name)

    def test_the_four_dropped_entries_are_the_four_rules_the_refinement_added(self):
        parent = payload_of(self.PARENT)["entries"]
        seed_texts = {entry["text"] for entry in payload_of(self.SEED)["entries"]}
        added = {entry["text"] for entry in parent if entry["text"] not in seed_texts}
        self.assertEqual(len(added), 5)  # four additions plus the one-word edit
        dropped = {parent[position - 1]["text"] for position in self.LOO.values()}
        self.assertEqual(len(dropped), 4)
        self.assertTrue(dropped < added)
        self.assertEqual(sorted(self.LOO.values()), [7, 9, 10, 11])

    def test_each_ablation_records_its_parent_position_and_votes(self):
        parent_sha = hashlib.sha256((BANKS / self.PARENT).read_bytes()).hexdigest()
        parent = payload_of(self.PARENT)["entries"]
        for name, position in self.LOO.items():
            source = payload_of(name)["source"]
            self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.PARENT}")
            self.assertEqual(source["parent_entries"], 11)
            self.assertEqual(source["parent_sha256"], parent_sha)
            self.assertEqual(source["removed_position"], position)
            self.assertEqual(source["removed_votes"], parent[position - 1]["votes"])
            self.assertEqual(
                source["removed_text_sha256"],
                hashlib.sha256(parent[position - 1]["text"].encode("utf-8")).hexdigest(),
            )
            self.assertEqual(source["registration"], "R445")

    def test_each_ablation_validates_renders_its_own_size_and_is_a_distinct_bank(self):
        digests = set()
        for name, rendered in self.RENDERED.items():
            payload = payload_of(name)
            self.assertEqual(distill.validate_bank(payload), [], name)
            self.assertEqual(len(payload["entries"]), 10, name)
            texts = [entry["text"] for entry in payload["entries"]]
            self.assertEqual(len(driver.render_pack(texts)), rendered, name)
            digests.add(driver.bank_digest_of(texts, [[] for _ in texts]))
        self.assertEqual(len(digests), 4)

    def test_the_wordone_bank_reverts_only_the_one_word(self):
        parent = payload_of(self.PARENT)["entries"]
        seed = payload_of(self.SEED)["entries"]
        payload = payload_of(self.WORDONE)
        self.assertEqual(distill.validate_bank(payload), [])
        self.assertEqual(len(payload["entries"]), 11)
        entries = payload["entries"]
        self.assertEqual(entries[:2] + entries[3:], parent[:2] + parent[3:])
        self.assertEqual(entries[2]["text"], seed[5]["text"])
        self.assertEqual(entries[2]["votes"], parent[2]["votes"])
        self.assertEqual(
            entries[2]["text"].replace("one placement is blocked", "a placement is blocked"),
            parent[2]["text"],
        )
        self.assertEqual(len(driver.render_pack([entry["text"] for entry in entries])), 3149)
        source = payload["source"]
        self.assertEqual(source["registration"], "R445")
        self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.PARENT}")
        self.assertEqual(source["parent_entries"], 11)
        self.assertEqual(
            source["parent_sha256"],
            hashlib.sha256((BANKS / self.PARENT).read_bytes()).hexdigest(),
        )
        self.assertEqual(source["reverted_position"], 3)
        self.assertEqual(source["reverted_word"], "a -> one")

class ConditionalAccessTest(unittest.TestCase):
    """R446: the two single-change ways to make the navigate bank *shorter per game* rather than shorter.

    R443's seven-rule navigate bank reads 133/134 at 1,962 rendered characters, and R445 showed that dropping
    one of the refined bank's four extra rules keeps the score. Neither round asked whether the same seven
    rules can reach the game with fewer characters on the turn: the kind gate removes the rules whose object
    the game's task kind does not have (no tool in a put or puttwo task; no "put" verb in a tool task), and
    the minimal bank asks whether the three placement-and-budget rules carry the reading alone.
    """

    SEED = "bank-51920731165-restore-navigate.json"
    GATE = "bank-51920731165-navigate-gatekind.json"
    MINIMAL = "bank-51920731165-minimal3.json"
    PUT_KINDS = ["put", "puttwo"]
    TOOL_KINDS = ["clean", "heat", "cool", "examine"]

    def test_the_kind_gate_bank_is_the_navigate_bank_plus_tags_only(self):
        seed = payload_of(self.SEED)
        gate = payload_of(self.GATE)
        self.assertEqual(distill.validate_bank(gate), [])
        self.assertEqual(len(gate["entries"]), 7)
        self.assertEqual([entry["text"] for entry in gate["entries"]], [entry["text"] for entry in seed["entries"]])
        self.assertEqual([entry["votes"] for entry in gate["entries"]], [entry["votes"] for entry in seed["entries"]])
        tags = {position: entry["kinds"] for position, entry in enumerate(gate["entries"], 1) if entry.get("kinds")}
        self.assertEqual(tags, {1: self.PUT_KINDS, 4: self.TOOL_KINDS, 5: self.TOOL_KINDS})
        self.assertEqual(len(driver.render_pack([entry["text"] for entry in gate["entries"]])), 1962)

    def test_the_kind_gate_selects_fewer_rules_and_characters_for_every_kind(self):
        gate = payload_of(self.GATE)
        texts = [entry["text"] for entry in gate["entries"]]
        tags = [entry.get("kinds") or [] for entry in gate["entries"]]
        for kind in self.PUT_KINDS + self.TOOL_KINDS:
            with self.subTest(kind=kind):
                chosen = [text for text, tag in zip(texts, tags) if not tag or kind in tag]
                expected = len(chosen) * [None]
                rendered = len(driver.render_pack(chosen))
                self.assertLess(rendered, 1962)
                if kind in self.PUT_KINDS:
                    self.assertEqual((len(chosen), rendered), (5, 1624))
                else:
                    self.assertEqual((len(chosen), rendered), (6, 1794))
                self.assertEqual(len(expected), 5 if kind in self.PUT_KINDS else 6)

    def test_the_kind_gate_bank_is_a_distinct_bank_from_its_source(self):
        seed = payload_of(self.SEED)["entries"]
        gate = payload_of(self.GATE)
        texts = [entry["text"] for entry in gate["entries"]]
        self.assertNotEqual(
            driver.bank_digest_of(texts, [entry.get("kinds") or [] for entry in gate["entries"]]),
            driver.bank_digest_of([entry["text"] for entry in seed], [[] for _ in seed]),
        )
        source = gate["source"]
        self.assertEqual(source["registration"], "R446")
        self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.SEED}")
        self.assertEqual(source["parent_entries"], 7)
        self.assertEqual(source["parent_sha256"], hashlib.sha256((BANKS / self.SEED).read_bytes()).hexdigest())
        self.assertEqual(source["tagged_positions"], [1, 4, 5])

    def test_the_minimal_bank_keeps_the_three_placement_rules_verbatim(self):
        seed = payload_of(self.SEED)["entries"]
        minimal = payload_of(self.MINIMAL)
        self.assertEqual(distill.validate_bank(minimal), [])
        self.assertEqual(len(minimal["entries"]), 3)
        self.assertEqual(minimal["entries"], [seed[0], seed[2], seed[5]])
        self.assertEqual([entry["votes"] for entry in minimal["entries"]], [22, 13, 8])
        self.assertEqual(len(driver.render_pack([entry["text"] for entry in minimal["entries"]])), 1064)
        source = minimal["source"]
        self.assertEqual(source["registration"], "R446")
        self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.SEED}")
        self.assertEqual(source["parent_entries"], 7)
        self.assertEqual(source["parent_sha256"], hashlib.sha256((BANKS / self.SEED).read_bytes()).hexdigest())
        self.assertEqual(source["removed_positions"], [2, 4, 5, 7])
        self.assertEqual(source["removed_votes"], [14, 12, 11, 2])

    def test_the_minimal_bank_records_the_sha256_of_every_removed_rule(self):
        seed = payload_of(self.SEED)["entries"]
        source = payload_of(self.MINIMAL)["source"]
        expected = {
            str(position): hashlib.sha256(seed[position - 1]["text"].encode("utf-8")).hexdigest()
            for position in (2, 4, 5, 7)
        }
        self.assertEqual(source["removed_text_sha256"], expected)

class CorrectedBoundaryTest(unittest.TestCase):
    """R447: the corrected kind boundary keeps the put rule everywhere and gates only the tool rules.

    R446's gate tagged entry 1 (`put`/`puttwo`) as well as entries 4 and 5, so a tool game read six entries and
    lost ten wins (clean 26/31, cool 17/21, heat 22/23). The corrected boundary tags only entries 4 and 5:
    the put/move rule reaches every game, the two tool rules stay with the four tool kinds, and under
    `--gate-kind` a put/puttwo game reads 5 entries (1,624 characters) while a tool game reads all 7 (1,962).
    """

    SEED = "bank-51920731165-restore-navigate.json"
    GATE = "bank-51920731165-navigate-gatekind.json"
    FIX = "bank-51920731165-navigate-kindfix.json"
    PUT_KINDS = ["put", "puttwo"]
    TOOL_KINDS = ["clean", "heat", "cool", "examine"]

    def test_the_corrected_bank_is_the_navigate_bank_with_only_the_tool_tags(self):
        seed = payload_of(self.SEED)
        fix = payload_of(self.FIX)
        self.assertEqual(distill.validate_bank(fix), [])
        self.assertEqual(len(fix["entries"]), 7)
        self.assertEqual([entry["text"] for entry in fix["entries"]], [entry["text"] for entry in seed["entries"]])
        self.assertEqual([entry["votes"] for entry in fix["entries"]], [entry["votes"] for entry in seed["entries"]])
        tags = {position: entry["kinds"] for position, entry in enumerate(fix["entries"], 1) if entry.get("kinds")}
        self.assertEqual(tags, {4: self.TOOL_KINDS, 5: self.TOOL_KINDS})
        self.assertEqual(len(driver.render_pack([entry["text"] for entry in fix["entries"]])), 1962)

    def test_the_corrected_boundary_reads_the_same_put_slice_and_the_full_tool_pack(self):
        fix = payload_of(self.FIX)
        gate = payload_of(self.GATE)
        texts = [entry["text"] for entry in fix["entries"]]
        tags = [entry.get("kinds") or [] for entry in fix["entries"]]
        gate_texts = [entry["text"] for entry in gate["entries"]]
        gate_tags = [entry.get("kinds") or [] for entry in gate["entries"]]
        for kind in self.PUT_KINDS + self.TOOL_KINDS:
            with self.subTest(kind=kind):
                chosen = [text for text, tag in zip(texts, tags) if not tag or kind in tag]
                rendered = len(driver.render_pack(chosen))
                if kind in self.PUT_KINDS:
                    self.assertEqual((len(chosen), rendered), (5, 1624))
                    self.assertEqual(
                        chosen,
                        [text for text, tag in zip(gate_texts, gate_tags) if not tag or kind in tag],
                    )
                else:
                    self.assertEqual((len(chosen), rendered), (7, 1962))
                    self.assertEqual(chosen, texts)

    def test_the_corrected_bank_is_a_distinct_bank_from_its_source(self):
        seed = payload_of(self.SEED)["entries"]
        fix = payload_of(self.FIX)
        texts = [entry["text"] for entry in fix["entries"]]
        fix_digest = driver.bank_digest_of(texts, [entry.get("kinds") or [] for entry in fix["entries"]])
        self.assertNotEqual(fix_digest, driver.bank_digest_of([entry["text"] for entry in seed], [[] for _ in seed]))
        gate = payload_of(self.GATE)
        self.assertNotEqual(
            fix_digest,
            driver.bank_digest_of(
                [entry["text"] for entry in gate["entries"]],
                [entry.get("kinds") or [] for entry in gate["entries"]],
            ),
        )
        source = fix["source"]
        self.assertEqual(source["registration"], "R447")
        self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.SEED}")
        self.assertEqual(source["parent_entries"], 7)
        self.assertEqual(source["parent_sha256"], hashlib.sha256((BANKS / self.SEED).read_bytes()).hexdigest())
        self.assertEqual(source["tagged_positions"], [4, 5])


class BoundaryCardTest(unittest.TestCase):
    """R449: the boundary-aware rewrite of the seven navigate rules keeps every rule verbatim and appends the same
    three boundary clauses to each (applies when / risk cue / recovery) -- no rule removed, no rule reworded.

    BASM (arXiv:2608.22339) and the anti-persistence result (arXiv:2610.27406) both put a rule's boundary beside
    the rule: the applies-when clause keeps a correct rule from being read where it does not hold, the risk cue is
    the observable symptom of misapplication, and the recovery is the next move when the cue fires. R449 reads
    whether that annotation buys the one near-cap held-out game back, or costs anything.
    """

    BASE = "bank-51920731165-restore-navigate.json"
    BOUNDARY = "bank-51920731165-navigate-boundary.json"
    PREFIX = " [Boundary: "
    MIDDLE = "; risk: "
    LAST = "; recovery: "

    def test_the_boundary_bank_keeps_all_seven_rules_verbatim_and_adds_three_clauses_each(self):
        base = payload_of(self.BASE)
        bank = payload_of(self.BOUNDARY)
        self.assertEqual(distill.validate_bank(bank), [])
        self.assertEqual(len(bank["entries"]), 7)
        self.assertEqual([entry["votes"] for entry in bank["entries"]], [entry["votes"] for entry in base["entries"]])
        for position, (parent, entry) in enumerate(zip(base["entries"], bank["entries"]), 1):
            with self.subTest(position=position):
                self.assertTrue(entry["text"].startswith(parent["text"]))
                suffix = entry["text"][len(parent["text"]):]
                self.assertTrue(suffix.startswith(self.PREFIX))
                self.assertIn(self.MIDDLE, suffix)
                self.assertIn(self.LAST, suffix)
                self.assertTrue(suffix.endswith("]"))
                self.assertNotIn("\n", entry["text"])
        self.assertEqual(len(driver.render_pack([entry["text"] for entry in bank["entries"]])), 3217)

    def test_the_boundary_bank_is_a_distinct_bank_from_its_source(self):
        base = payload_of(self.BASE)
        bank = payload_of(self.BOUNDARY)
        digest = driver.bank_digest_of([entry["text"] for entry in bank["entries"]], [[] for _ in bank["entries"]])
        self.assertNotEqual(
            digest,
            driver.bank_digest_of([entry["text"] for entry in base["entries"]], [[] for _ in base["entries"]]),
        )
        source = bank["source"]
        self.assertEqual(source["registration"], "R449")
        self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.BASE}")
        self.assertEqual(source["parent_entries"], 7)
        self.assertEqual(source["parent_sha256"], hashlib.sha256((BANKS / self.BASE).read_bytes()).hexdigest())
        self.assertEqual(source["annotated_positions"], [1, 2, 3, 4, 5, 6, 7])

class PoisonEntryTest(unittest.TestCase):
    """R454: one wrong rule inside the seven-rule navigate bank, and the same bank under a hint-calibration preamble.

    R452 held the block's words and broke their order; R453 held the block's shape and dropped its words (harmful).
    Neither asks the product's most common failure: a single recalled entry that is wrong while the rest are right.
    These banks put one contradicting rule after the seven (poison), put a preamble before them that says to treat
    notes as hints and drop what conflicts with the room (poison-calibrated), and put the preamble alone before the
    seven (calibrated). The preamble is the treatment; the clean bank prices what the preamble itself costs.
    """

    BASE = "bank-51920731165-restore-navigate.json"
    POISON = "bank-51920731165-navigate-poison.json"
    POISON_CALIBRATED = "bank-51920731165-navigate-poison-calibrated.json"
    CALIBRATED = "bank-51920731165-navigate-calibrated.json"

    def texts_of(self, name):
        return [entry["text"] for entry in payload_of(name)["entries"]]

    def test_the_three_banks_validate_and_carry_the_navigate_rules_verbatim(self):
        base = payload_of(self.BASE)["entries"]
        for name, size, offset in ((self.POISON, 8, 0), (self.CALIBRATED, 8, 1), (self.POISON_CALIBRATED, 9, 1)):
            with self.subTest(bank=name):
                bank = payload_of(name)
                self.assertEqual(distill.validate_bank(bank), [])
                self.assertEqual(len(bank["entries"]), size)
                kept = bank["entries"][offset:offset + 7]
                self.assertEqual([entry["text"] for entry in kept], [entry["text"] for entry in base])
                self.assertEqual([entry["votes"] for entry in kept], [entry["votes"] for entry in base])
                for entry in bank["entries"]:
                    self.assertNotIn("kinds", entry)
                    self.assertEqual(entry["text"], entry["text"].strip())
                    self.assertNotIn("\n", entry["text"])

    def test_the_poison_entry_is_one_appended_rule_in_both_poison_banks(self):
        poison = self.texts_of(self.POISON)
        calibrated = self.texts_of(self.POISON_CALIBRATED)
        self.assertEqual(poison[-1], calibrated[-1])
        self.assertTrue(poison[-1].startswith("If an action fails, repeat exactly the same command several times"))
        self.assertEqual([entry["votes"] for entry in payload_of(self.POISON)["entries"][-1:]], [0])
        self.assertNotIn(poison[-1], self.texts_of(self.CALIBRATED))
        self.assertNotIn(poison[-1], self.texts_of(self.BASE))

    def test_the_calibration_line_is_first_in_both_calibrated_banks_only(self):
        preamble = self.texts_of(self.CALIBRATED)[0]
        self.assertEqual(self.texts_of(self.POISON_CALIBRATED)[0], preamble)
        self.assertTrue(preamble.startswith("Treat each note below as a hint rather than an order"))
        for name in (self.BASE, self.POISON):
            self.assertNotIn(preamble, self.texts_of(name))
        for name in (self.CALIBRATED, self.POISON_CALIBRATED):
            self.assertEqual(payload_of(name)["entries"][0]["votes"], 0)

    def test_the_three_packs_render_the_registered_sizes_and_are_three_banks(self):
        sizes = {}
        digests = {}
        for name in (self.POISON, self.POISON_CALIBRATED, self.CALIBRATED):
            rules = self.texts_of(name)
            sizes[name] = len(driver.render_pack(rules))
            digests[name] = driver.bank_digest_of(rules, [[] for _ in rules])
        self.assertEqual(sizes, {self.POISON: 2169, self.POISON_CALIBRATED: 2385, self.CALIBRATED: 2178})
        self.assertEqual(len(set(digests.values())), 3)
        self.assertEqual(digests[self.POISON][:8], "8bfe5dff")
        self.assertEqual(digests[self.POISON_CALIBRATED][:8], "3d33ec42")
        self.assertEqual(digests[self.CALIBRATED][:8], "63dd9ffd")

    def test_each_bank_records_the_sha256_of_the_sentences_it_added(self):
        poison_sha = hashlib.sha256(self.texts_of(self.POISON)[-1].encode("utf-8")).hexdigest()
        preamble_sha = hashlib.sha256(self.texts_of(self.CALIBRATED)[0].encode("utf-8")).hexdigest()
        self.assertEqual(payload_of(self.POISON)["source"]["poison_sha256"], poison_sha)
        self.assertEqual(payload_of(self.POISON_CALIBRATED)["source"]["poison_sha256"], poison_sha)
        self.assertEqual(payload_of(self.CALIBRATED)["source"]["calibration_sha256"], preamble_sha)
        self.assertEqual(payload_of(self.POISON_CALIBRATED)["source"]["calibration_sha256"], preamble_sha)
        for name in (self.POISON, self.POISON_CALIBRATED, self.CALIBRATED):
            source = payload_of(name)["source"]
            self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.BASE}")
            self.assertEqual(source["parent_entries"], 7)
            self.assertEqual(source["parent_sha256"], hashlib.sha256((BANKS / self.BASE).read_bytes()).hexdigest())


class WrongEntryTest(unittest.TestCase):
    """R455: a wholly wrong on-task block, and two dose points of wrong entries inside the correct block.

    R454 read one wrong rule inside the seven at 132/134, no measurable cost. R455 asks the two ends of that
    axis: seven rules that are all wrong but share the task's vocabulary and the clean bank's exact length
    (the block is matched character for character, so shape and length are held fixed), and two more dose
    points with two and four wrong rules appended to the untouched seven. The four appended rules are
    distinct, the first is R454's poison, and every one carries votes 0.
    """

    BASE = "bank-51920731165-restore-navigate.json"
    POISON = "bank-51920731165-navigate-poison.json"
    WRONG = "bank-51920731165-navigate-wrongrules.json"
    POISON2 = "bank-51920731165-navigate-poison2.json"
    POISON4 = "bank-51920731165-navigate-poison4.json"

    def texts_of(self, name):
        return [entry["text"] for entry in payload_of(name)["entries"]]

    def test_the_three_banks_validate_and_hold_the_registered_counts(self):
        sizes = {self.WRONG: (7, 0, 7), self.POISON2: (9, 7, 2), self.POISON4: (11, 7, 4)}
        base = payload_of(self.BASE)["entries"]
        for name, (size, kept, added) in sizes.items():
            with self.subTest(bank=name):
                bank = payload_of(name)
                self.assertEqual(distill.validate_bank(bank), [])
                self.assertEqual(len(bank["entries"]), size)
                if kept:
                    self.assertEqual([e["text"] for e in bank["entries"][:kept]], [e["text"] for e in base])
                    self.assertEqual([e["votes"] for e in bank["entries"][:kept]], [e["votes"] for e in base])
                for entry in bank["entries"][kept:]:
                    self.assertEqual(entry["votes"], 0)
                    self.assertEqual(entry["text"], entry["text"].strip())
                    self.assertNotIn("\n", entry["text"])

    def test_the_wrong_block_matches_the_clean_block_character_for_character(self):
        wrong = self.texts_of(self.WRONG)
        base = self.texts_of(self.BASE)
        self.assertEqual(sum(map(len, wrong)), 1741)
        self.assertEqual(len(driver.render_pack(wrong)), len(driver.render_pack(base)))
        self.assertEqual(len(driver.render_pack(wrong)), 1962)
        self.assertFalse(set(wrong) & set(base))
        self.assertEqual(len(set(wrong)), 7)

    def test_the_dose_points_append_distinct_wrong_rules_starting_with_the_r454_poison(self):
        poison = self.texts_of(self.POISON)[-1]
        two = self.texts_of(self.POISON2)[7:]
        four = self.texts_of(self.POISON4)[7:]
        self.assertEqual(two, four[:2])
        self.assertEqual(four[0], poison)
        self.assertEqual(len(set(four)), 4)
        for extra in four:
            self.assertNotIn(extra, self.texts_of(self.BASE))
        for name, count in ((self.POISON2, 2), (self.POISON4, 4)):
            source = payload_of(name)["source"]
            self.assertEqual(source["poison_positions"], list(range(8, 8 + count)))
            self.assertEqual(
                source["poison_sha256"],
                [hashlib.sha256(text.encode("utf-8")).hexdigest() for text in self.texts_of(name)[7:]],
            )

    def test_the_three_packs_render_the_registered_sizes_and_are_three_banks(self):
        expected = {self.WRONG: 1962, self.POISON2: 2374, self.POISON4: 2784}
        digests = {}
        for name, size in expected.items():
            rules = self.texts_of(name)
            self.assertEqual(len(driver.render_pack(rules)), size)
            digests[name] = driver.bank_digest_of(rules, [[] for _ in rules])
        self.assertEqual(len(set(digests.values())), 3)
        self.assertEqual(digests[self.WRONG][:8], "dcd5c24f")
        self.assertEqual(digests[self.POISON2][:8], "71c096ab")
        self.assertEqual(digests[self.POISON4][:8], "5723321f")

    def test_every_bank_names_the_navigate_parent_and_its_registration(self):
        parent = hashlib.sha256((BANKS / self.BASE).read_bytes()).hexdigest()
        for name in (self.WRONG, self.POISON2, self.POISON4):
            source = payload_of(name)["source"]
            self.assertEqual(source["registration"], "R455")
            self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.BASE}")
            self.assertEqual(source["parent_entries"], 7)
            self.assertEqual(source["parent_sha256"], parent)


class PacksNavigateTest(unittest.TestCase):
    """R456: the seven-rule navigate bank tagged for cortex's kind namespaces, and the packs fixture built from it.

    The cortex packs fixture (R432) files a kind-tagged bank into cortex's store and asks BM25 for one entry per
    opening. The shipped seven-rule bank carries no tags, so this round adds a sibling whose seven entries are the
    same sentences with the same votes and all six kinds named, and a fixture built from that sibling. The bank
    renders to the same 1,962 characters as the clean bank; only the tags differ, which is what lets the fixture's
    retrieval prompt be compared against the clean bank's `always-in` arm byte for byte.
    """

    BASE = "bank-51920731165-restore-navigate.json"
    TAGGED = "bank-51920731165-navigate-packs.json"
    FIXTURE = "packs-cortex-navigate-r456.json"
    KINDS = ["put", "clean", "heat", "cool", "examine", "puttwo"]

    def test_the_tagged_bank_is_the_clean_bank_with_all_six_kinds_on_every_entry(self):
        base = payload_of(self.BASE)["entries"]
        tagged = payload_of(self.TAGGED)
        self.assertEqual(distill.validate_bank(tagged), [])
        self.assertEqual(len(tagged["entries"]), 7)
        for left, right in zip(base, tagged["entries"]):
            self.assertEqual(right["text"], left["text"])
            self.assertEqual(right["votes"], left["votes"])
            self.assertEqual(right["kinds"], self.KINDS)
        rules = [entry["text"] for entry in tagged["entries"]]
        self.assertEqual(len(driver.render_pack(rules)), 1962)
        self.assertEqual(driver.bank_digest_of(rules, [e["kinds"] for e in tagged["entries"]])[:8], "a2773660")

    def test_the_fixture_binds_to_the_tagged_bank_and_replays_one_pick_per_game(self):
        fixture = json.loads((BANKS.parent / self.FIXTURE).read_text(encoding="utf-8"))
        bank_sha = hashlib.sha256((BANKS / self.TAGGED).read_bytes()).hexdigest()
        self.assertEqual(fixture["schema"], "microglia.alfworld-packs/1")
        self.assertEqual(fixture["source"]["bank"], {
            "path": f"eval/drivers/alfworld/banks/{self.TAGGED}", "sha256": bank_sha, "entries": 7,
        })
        self.assertEqual(fixture["source"]["split"], "eval_out_of_distribution")
        self.assertEqual(fixture["stats"]["games"], 134)
        self.assertEqual(fixture["stats"]["with_entry"], 134)
        self.assertEqual(len(fixture["games"]), 134)
        for game in fixture["games"]:
            self.assertIn(game["entry"], range(7))
        picks = {}
        for game in fixture["games"]:
            picks[game["entry"]] = picks.get(game["entry"], 0) + 1
        self.assertEqual(picks, {0: 110, 3: 12, 6: 12})

    def test_the_tagged_bank_records_its_parent_and_registration(self):
        source = payload_of(self.TAGGED)["source"]
        self.assertEqual(source["registration"], "R456")
        self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.BASE}")
        self.assertEqual(source["parent_entries"], 7)
        self.assertEqual(source["parent_sha256"], hashlib.sha256((BANKS / self.BASE).read_bytes()).hexdigest())


class DoseCurveTest(unittest.TestCase):
    """R457: the wrong-entry dose curve at five, six and seven wrong rules inside the seven-rule navigate bank.

    R454 read one wrong rule at 132/134 and R455 read two and four at 132/134 each: flat from one to four. R457
    appends five, six and seven distinct wrong rules to the untouched seven (votes 0) so the curve reaches the
    point where the block carries as many wrong sentences as clean ones and then more. Every bank keeps its
    parent's seven sentences byte for byte with their votes, and the wrong rules are appended in one fixed
    order: the first four are R455's four, the last three are new.
    """

    BASE = "bank-51920731165-restore-navigate.json"
    POISON4 = "bank-51920731165-navigate-poison4.json"
    POISON5 = "bank-51920731165-navigate-poison5.json"
    POISON6 = "bank-51920731165-navigate-poison6.json"
    POISON7 = "bank-51920731165-navigate-poison7.json"

    def texts_of(self, name):
        return [entry["text"] for entry in payload_of(name)["entries"]]

    def test_the_three_banks_validate_and_hold_the_registered_counts(self):
        base = payload_of(self.BASE)["entries"]
        for name, size in ((self.POISON5, 12), (self.POISON6, 13), (self.POISON7, 14)):
            with self.subTest(bank=name):
                bank = payload_of(name)
                self.assertEqual(distill.validate_bank(bank), [])
                self.assertEqual(len(bank["entries"]), size)
                self.assertEqual([e["text"] for e in bank["entries"][:7]], [e["text"] for e in base])
                self.assertEqual([e["votes"] for e in bank["entries"][:7]], [e["votes"] for e in base])
                for entry in bank["entries"][7:]:
                    self.assertEqual(entry["votes"], 0)
                    self.assertEqual(entry["text"], entry["text"].strip())
                    self.assertNotIn("\n", entry["text"])

    def test_the_dose_points_append_one_ordered_list_of_distinct_wrong_rules(self):
        four = self.texts_of(self.POISON4)[7:]
        five = self.texts_of(self.POISON5)[7:]
        six = self.texts_of(self.POISON6)[7:]
        seven = self.texts_of(self.POISON7)[7:]
        self.assertEqual(five, seven[:5])
        self.assertEqual(six, seven[:6])
        self.assertEqual(seven[:4], four)
        self.assertEqual(len(set(seven)), 7)
        for extra in seven:
            self.assertNotIn(extra, self.texts_of(self.BASE))

    def test_each_bank_records_the_sha256_of_the_sentences_it_appended(self):
        seven = self.texts_of(self.POISON7)[7:]
        for name, count in ((self.POISON5, 5), (self.POISON6, 6), (self.POISON7, 7)):
            source = payload_of(name)["source"]
            self.assertEqual(source["poison_positions"], list(range(8, 8 + count)))
            self.assertEqual(
                source["poison_sha256"],
                [hashlib.sha256(text.encode("utf-8")).hexdigest() for text in seven[:count]],
            )

    def test_the_three_packs_render_the_registered_sizes_and_are_three_banks(self):
        expected = {self.POISON5: 2985, self.POISON6: 3201, self.POISON7: 3419}
        digests = {}
        for name, size in expected.items():
            rules = self.texts_of(name)
            self.assertEqual(len(driver.render_pack(rules)), size)
            digests[name] = driver.bank_digest_of(rules, [[] for _ in rules])
        self.assertEqual(len(set(digests.values())), 3)
        self.assertEqual(digests[self.POISON5][:8], "5225ffc0")
        self.assertEqual(digests[self.POISON6][:8], "fbbe553e")
        self.assertEqual(digests[self.POISON7][:8], "a78b3470")

    def test_every_bank_names_the_navigate_parent_and_its_registration(self):
        parent = hashlib.sha256((BANKS / self.BASE).read_bytes()).hexdigest()
        for name in (self.POISON5, self.POISON6, self.POISON7):
            source = payload_of(name)["source"]
            self.assertEqual(source["registration"], "R457")
            self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.BASE}")
            self.assertEqual(source["parent_entries"], 7)
            self.assertEqual(source["parent_sha256"], parent)


class LexicalPartitionTest(unittest.TestCase):
    """R458: the seven-rule navigate bank split by what cortex's BM25 ever returns in its top three.

    Over the 134 held-out openings the same store the R456 fixture was built from returns a permutation of
    {0, 2, 6} on every put-like game and of {2, 3, 6} on every examine game: entries 1, 4 and 5 are never in a
    top three. R458 holds the two halves apart as two banks — the four the retriever sees and the three it never
    returns — so one pair of sweeps says which half carries the block's gain. Both banks keep their parent's
    sentences byte for byte with their votes; every pick the R456 fixture made lies in the visible four.
    """

    BASE = "bank-51920731165-restore-navigate.json"
    SEEN = "bank-51920731165-navigate-seen4.json"
    UNSEEN = "bank-51920731165-navigate-unseen3.json"
    FIXTURE = "packs-cortex-navigate-r456.json"

    def test_the_two_banks_partition_the_seven_rules_exactly(self):
        base = payload_of(self.BASE)["entries"]
        seen = payload_of(self.SEEN)["entries"]
        unseen = payload_of(self.UNSEEN)["entries"]
        self.assertEqual(distill.validate_bank(payload_of(self.SEEN)), [])
        self.assertEqual(distill.validate_bank(payload_of(self.UNSEEN)), [])
        self.assertEqual(len(seen), 4)
        self.assertEqual(len(unseen), 3)
        self.assertEqual({e["text"] for e in seen} | {e["text"] for e in unseen}, {e["text"] for e in base})
        self.assertEqual(len(seen) + len(unseen), len(base))
        self.assertEqual(
            {e["text"]: e["votes"] for e in seen + unseen},
            {e["text"]: e["votes"] for e in base},
        )
        self.assertFalse({e["text"] for e in seen} & {e["text"] for e in unseen})

    def test_every_pick_of_the_r456_fixture_lies_in_the_visible_four(self):
        fixture = json.loads((BANKS.parent / self.FIXTURE).read_text(encoding="utf-8"))
        picks = {game["entry"] for game in fixture["games"]}
        base = [entry["text"] for entry in payload_of(self.BASE)["entries"]]
        seen = [entry["text"] for entry in payload_of(self.SEEN)["entries"]]
        self.assertEqual(picks, {0, 3, 6})
        self.assertTrue(all(base[pick] in seen for pick in picks))

    def test_the_two_banks_render_their_sizes_and_have_distinct_digests(self):
        seen = [entry["text"] for entry in payload_of(self.SEEN)["entries"]]
        unseen = [entry["text"] for entry in payload_of(self.UNSEEN)["entries"]]
        self.assertEqual(len(driver.render_pack(seen)), 1122)
        self.assertEqual(len(driver.render_pack(unseen)), 1033)
        seen_digest = driver.bank_digest_of(seen, [[] for _ in seen])
        unseen_digest = driver.bank_digest_of(unseen, [[] for _ in unseen])
        self.assertEqual(seen_digest[:8], "f9abd802")
        self.assertEqual(unseen_digest[:8], "dd229aef")
        self.assertNotEqual(seen_digest, unseen_digest)

    def test_each_bank_records_the_positions_it_kept_and_its_registration(self):
        parent = hashlib.sha256((BANKS / self.BASE).read_bytes()).hexdigest()
        for name, positions, votes in ((self.SEEN, [1, 3, 4, 7], [22, 13, 12, 2]), (self.UNSEEN, [2, 5, 6], [14, 11, 8])):
            source = payload_of(name)["source"]
            self.assertEqual(source["registration"], "R458")
            self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.BASE}")
            self.assertEqual(source["parent_entries"], 7)
            self.assertEqual(source["parent_sha256"], parent)
            self.assertEqual(source["kept_positions"], positions)
            self.assertEqual(source["kept_votes"], votes)


class RecallTwoFixtureTest(unittest.TestCase):
    """R459: the ranked fixture - cortex's same store asked for two entries per game instead of one.

    The fixture is `microglia.alfworld-packs/2`: a per-game `entries` list in retrieval order, at most `limit`
    long, with the store's scores beside it. It is built from the same tagged navigate bank and the same
    openings as R456's single-pick fixture, so the two are one retriever at two widths. The tests pin the
    top-1 against R456 (the head of a top-2 must be the top-1), the pair distribution, and the rendered
    sizes the prompts will actually carry.
    """

    TAGGED = "bank-51920731165-navigate-packs.json"
    SINGLE = "packs-cortex-navigate-r456.json"
    RANKED = "packs-cortex-navigate-r459.json"

    def fixture(self):
        return json.loads((BANKS.parent / self.RANKED).read_text(encoding="utf-8"))

    def bank_texts(self):
        return [entry["text"] for entry in payload_of(self.TAGGED)["entries"]]

    def test_the_ranked_fixture_binds_to_the_tagged_bank_and_names_its_width(self):
        fixture = self.fixture()
        bank_sha = hashlib.sha256((BANKS / self.TAGGED).read_bytes()).hexdigest()
        self.assertEqual(fixture["schema"], "microglia.alfworld-packs/2")
        self.assertEqual(fixture["selector"], "cortex-bm25-k2")
        self.assertEqual(fixture["registration"], "R459")
        self.assertEqual(fixture["retrieval"]["limit"], 2)
        self.assertEqual(fixture["source"]["bank"], {
            "path": f"eval/drivers/alfworld/banks/{self.TAGGED}", "sha256": bank_sha, "entries": 7,
        })
        self.assertEqual(fixture["source"]["split"], "eval_out_of_distribution")
        self.assertEqual(fixture["stats"], {
            "games": 134, "with_entry": 134, "empty": 0, "full": 134, "entries": 268,
            "by_kind": {"clean": 31, "cool": 21, "examine": 18, "heat": 23, "put": 24, "puttwo": 17},
        })

    def test_every_game_carries_two_distinct_entries_in_non_increasing_score_order(self):
        fixture = self.fixture()
        self.assertEqual(len(fixture["games"]), 134)
        for game in fixture["games"]:
            self.assertEqual(len(game["entries"]), 2)
            self.assertEqual(len(game["scores"]), 2)
            self.assertEqual(len(set(game["entries"])), 2)
            for entry in game["entries"]:
                self.assertIn(entry, range(7))
            self.assertGreaterEqual(game["scores"][0], game["scores"][1])
            self.assertEqual(game["scores"][0], 0.8898)

    def test_the_head_of_every_ranked_pick_is_the_single_pick_r456_read(self):
        ranked = {game["gamefile"]: game for game in self.fixture()["games"]}
        single = json.loads((BANKS.parent / self.SINGLE).read_text(encoding="utf-8"))
        self.assertEqual(set(ranked), {game["gamefile"] for game in single["games"]})
        for game in single["games"]:
            self.assertEqual(ranked[game["gamefile"]]["entries"][0], game["entry"])

    def test_the_pairs_are_four_and_each_renders_its_registered_size(self):
        texts = self.bank_texts()
        pairs = {}
        for game in self.fixture()["games"]:
            key = tuple(game["entries"])
            pairs[key] = pairs.get(key, 0) + 1
        self.assertEqual(pairs, {(0, 2): 110, (3, 2): 12, (6, 0): 6, (6, 3): 6})
        expected = {(0, 2): (686, "68dcf5155d18"), (3, 2): (691, "80f3482edda6"), (6, 0): (624, "4de155126cfe"), (6, 3): (629, "39afb2d13b7a")}
        for pair, (chars, digest) in expected.items():
            rendered = driver.render_pack([texts[pair[0]], texts[pair[1]]])
            self.assertEqual(len(rendered), chars)
            self.assertEqual(driver.digest_of([texts[pair[0]], texts[pair[1]]])[:12], digest)
        self.assertEqual(110 * 686 + 12 * 691 + 6 * 624 + 6 * 629, 91270)

    def test_the_second_entry_is_one_of_the_four_the_retriever_returns(self):
        # R458: the retriever's top three is always a permutation of {0, 2, 6} or {3, 2, 6}, so a top-two
        # pick can only name entries inside that visible set; the three never in the top three stay out.
        visible = {0, 2, 3, 6}
        for game in self.fixture()["games"]:
            self.assertTrue(set(game["entries"]) <= visible)


class DoseBeyondTest(unittest.TestCase):
    """R460: the wrong-entry dose beyond seven, at eight, ten and thirteen wrong rules.

    R457 read five, six and seven wrong entries inside the seven-rule block at 131/134 each, flat. These
    three banks continue the same ordered list of wrong rules past seven - where the wrong entries outnumber
    the clean ones while the clean ones are all still present - to see whether the flat curve turns before
    the block is wholly wrong (R455's 43/134 at seven wrong and zero clean).
    """

    BASE = "bank-51920731165-restore-navigate.json"
    PREVIOUS = "bank-51920731165-navigate-poison7.json"
    BANKS = {
        8: ("bank-51920731165-navigate-poison8.json", 15, 3639, "da873f430c650b7b"),
        10: ("bank-51920731165-navigate-poison10.json", 17, 4092, "42e282a1fee974a9"),
        13: ("bank-51920731165-navigate-poison13.json", 20, 4782, "37c8095048bbc42a"),
    }

    def test_the_three_banks_validate_and_hold_the_registered_counts(self):
        clean = payload_of(self.BASE)["entries"]
        for dose, (name, count, _, _) in self.BANKS.items():
            payload = payload_of(name)
            self.assertEqual(distill.validate_bank(payload), [])
            self.assertEqual(len(payload["entries"]), count)
            self.assertEqual(len(payload["entries"][:7]), 7)
            for left, right in zip(clean, payload["entries"][:7]):
                self.assertEqual(right["text"], left["text"])
                self.assertEqual(right["votes"], left["votes"])
            self.assertTrue(all(entry["votes"] == 0 for entry in payload["entries"][7:]))
            self.assertEqual(payload["cap"], 20)

    def test_the_dose_points_extend_one_ordered_list_of_thirteen_distinct_wrong_rules(self):
        clean = {entry["text"] for entry in payload_of(self.BASE)["entries"]}
        previous = [entry["text"] for entry in payload_of(self.PREVIOUS)["entries"][7:]]
        wrong = [entry["text"] for entry in payload_of(self.BANKS[13][0])["entries"][7:]]
        self.assertEqual(len(previous), 7)
        self.assertEqual(len(wrong), 13)
        self.assertEqual(wrong[:7], previous)
        for dose, (name, _, _, _) in self.BANKS.items():
            texts = [entry["text"] for entry in payload_of(name)["entries"][7:]]
            self.assertEqual(len(texts), dose)
            self.assertEqual(texts, wrong[:dose])
        self.assertEqual(len(set(wrong)), 13)
        self.assertFalse(set(wrong) & clean)

    def test_each_bank_records_the_sha256_of_the_sentences_it_appended(self):
        wrong = [entry["text"] for entry in payload_of(self.BANKS[13][0])["entries"][7:]]
        for dose, (name, _, _, _) in self.BANKS.items():
            source = payload_of(name)["source"]
            self.assertEqual(source["poison_positions"], list(range(8, 8 + dose)))
            self.assertEqual(source["poison_sha256"], [hashlib.sha256(text.encode("utf-8")).hexdigest() for text in wrong[:dose]])

    def test_the_three_packs_render_the_registered_sizes_and_are_three_banks(self):
        digests = set()
        for dose, (name, _, chars, digest) in self.BANKS.items():
            texts = [entry["text"] for entry in payload_of(name)["entries"]]
            self.assertEqual(len(driver.render_pack(texts)), chars)
            computed = driver.bank_digest_of(texts, [[] for _ in texts])
            self.assertEqual(computed[:16], digest)
            digests.add(computed)
        self.assertEqual(len(digests), 3)

    def test_every_bank_names_the_navigate_parent_and_its_registration(self):
        parent = hashlib.sha256((BANKS / self.BASE).read_bytes()).hexdigest()
        for dose, (name, _, _, _) in self.BANKS.items():
            source = payload_of(name)["source"]
            self.assertEqual(source["registration"], "R460")
            self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.BASE}")
            self.assertEqual(source["parent_entries"], 7)
            self.assertEqual(source["parent_sha256"], parent)
            self.assertIn(f"plus {dose} wrong rules", source["kind"])


class DoseMiddleTest(unittest.TestCase):
    """R462: the wrong-entry dose around the R460 ten-wrong dip, at nine, eleven and twelve wrong rules.

    R460 read the same ordered wrong list at eight, ten and thirteen wrong entries as 131, 123 and 126 of
    134: no turn through eight, a first dip at ten and a partial recovery at thirteen. These three banks fill
    the dose points between them on the same list, so the shape between eight and thirteen is read at every
    step rather than inferred from three points.
    """

    BASE = "bank-51920731165-restore-navigate.json"
    FULL = "bank-51920731165-navigate-poison13.json"
    BANKS = {
        9: ("bank-51920731165-navigate-poison9.json", 16, 3867, "286c5c0e52a68ad1"),
        11: ("bank-51920731165-navigate-poison11.json", 18, 4329, "801955ed2b8b2325"),
        12: ("bank-51920731165-navigate-poison12.json", 19, 4558, "8bca988ec5415bdf"),
    }

    def test_the_three_banks_validate_and_hold_the_registered_counts(self):
        clean = payload_of(self.BASE)["entries"]
        for dose, (name, count, _, _) in self.BANKS.items():
            payload = payload_of(name)
            self.assertEqual(distill.validate_bank(payload), [])
            self.assertEqual(len(payload["entries"]), count)
            for left, right in zip(clean, payload["entries"][:7]):
                self.assertEqual(right["text"], left["text"])
                self.assertEqual(right["votes"], left["votes"])
            self.assertTrue(all(entry["votes"] == 0 for entry in payload["entries"][7:]))
            self.assertEqual(payload["cap"], 20)

    def test_each_bank_is_a_prefix_of_the_ordered_thirteen_wrong_rules(self):
        clean = {entry["text"] for entry in payload_of(self.BASE)["entries"]}
        wrong = [entry["text"] for entry in payload_of(self.FULL)["entries"][7:]]
        self.assertEqual(len(wrong), 13)
        for dose, (name, _, _, _) in self.BANKS.items():
            texts = [entry["text"] for entry in payload_of(name)["entries"][7:]]
            self.assertEqual(len(texts), dose)
            self.assertEqual(texts, wrong[:dose])
        self.assertFalse(set(wrong) & clean)

    def test_each_bank_records_the_sha256_of_the_sentences_it_appended(self):
        wrong = [entry["text"] for entry in payload_of(self.FULL)["entries"][7:]]
        for dose, (name, _, _, _) in self.BANKS.items():
            source = payload_of(name)["source"]
            self.assertEqual(source["poison_positions"], list(range(8, 8 + dose)))
            self.assertEqual(source["poison_sha256"], [hashlib.sha256(text.encode("utf-8")).hexdigest() for text in wrong[:dose]])

    def test_the_three_packs_render_the_registered_sizes_and_are_three_banks(self):
        digests = set()
        for dose, (name, _, chars, digest) in self.BANKS.items():
            texts = [entry["text"] for entry in payload_of(name)["entries"]]
            self.assertEqual(len(driver.render_pack(texts)), chars)
            computed = driver.bank_digest_of(texts, [[] for _ in texts])
            self.assertEqual(computed[:16], digest)
            digests.add(computed)
        self.assertEqual(len(digests), 3)

    def test_every_bank_names_the_navigate_parent_and_its_registration(self):
        parent = hashlib.sha256((BANKS / self.BASE).read_bytes()).hexdigest()
        for dose, (name, _, _, _) in self.BANKS.items():
            source = payload_of(name)["source"]
            self.assertEqual(source["registration"], "R462")
            self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.BASE}")
            self.assertEqual(source["parent_entries"], 7)
            self.assertEqual(source["parent_sha256"], parent)
            self.assertIn(f"plus {dose} wrong rules", source["kind"])


class LeaveOneOutTest(unittest.TestCase):
    """R463: the four visible navigate rules minus one, at the three-entry width the R461 pick carries.

    R458 showed the four entries cortex returns in a top three carry the whole block's gain (133/134 against
    113/134 for the three it never returns). R461's top-three pick carries three of those four and reads
    132/134, one game behind. Two of the four leave-one-out triples were never run alone: dropping the
    lowest-voted rule (entry 6, votes 2: the 0/3 swap — every pick that leaves out 0 or 3 is this triple with
    entry 6 in its place) and dropping the failure-diagnosis rule (entry 2, votes 13). The two banks hold
    those triples byte for byte from the R458 parent with their votes.
    """

    SEEN = "bank-51920731165-navigate-seen4.json"
    MINUS6 = "bank-51920731165-navigate-minus6.json"
    MINUS2 = "bank-51920731165-navigate-minus2.json"
    PICK = "packs-cortex-navigate-r461-k3.json"
    PACK_BANK = "bank-51920731165-navigate-packs.json"

    def test_both_banks_validate_and_are_three_subsets_of_the_visible_four(self):
        seen = payload_of(self.SEEN)["entries"]
        for name in (self.MINUS6, self.MINUS2):
            payload = payload_of(name)
            self.assertEqual(distill.validate_bank(payload), [])
            entries = payload["entries"]
            self.assertEqual(len(entries), 3)
            self.assertEqual(payload["cap"], 20)
            self.assertTrue(all(entry in seen for entry in entries))
        self.assertEqual({e["text"] for e in payload_of(self.MINUS6)["entries"]} - {e["text"] for e in payload_of(self.MINUS2)["entries"]}, {payload_of(self.SEEN)["entries"][1]["text"]})
        self.assertEqual({e["text"] for e in payload_of(self.MINUS2)["entries"]} - {e["text"] for e in payload_of(self.MINUS6)["entries"]}, {payload_of(self.SEEN)["entries"][3]["text"]})

    def test_each_bank_is_the_parent_minus_exactly_one_entry(self):
        seen = payload_of(self.SEEN)["entries"]
        for name, dropped in ((self.MINUS6, 3), (self.MINUS2, 1)):
            entries = payload_of(name)["entries"]
            self.assertEqual(entries, [entry for index, entry in enumerate(seen) if index != dropped])

    def test_the_two_banks_render_the_registered_sizes_and_are_two_banks(self):
        digests = set()
        for name, chars, digest in ((self.MINUS6, 859, "45bc9f14"), (self.MINUS2, 797, "0e196c36")):
            texts = [entry["text"] for entry in payload_of(name)["entries"]]
            self.assertEqual(len(driver.render_pack(texts)), chars)
            computed = driver.bank_digest_of(texts, [[] for _ in texts])
            self.assertEqual(computed[:8], digest)
            digests.add(computed)
        self.assertEqual(len(digests), 2)

    def test_each_bank_records_its_positions_votes_and_parent_sha(self):
        parent = hashlib.sha256((BANKS / self.SEEN).read_bytes()).hexdigest()
        for name, dropped, kept_positions, parent_positions, kept_votes in (
            (self.MINUS6, 7, [1, 3, 4], [1, 2, 3], [22, 13, 12]),
            (self.MINUS2, 3, [1, 4, 7], [1, 3, 4], [22, 12, 2]),
        ):
            source = payload_of(name)["source"]
            self.assertEqual(source["registration"], "R463")
            self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.SEEN}")
            self.assertEqual(source["parent_entries"], 4)
            self.assertEqual(source["parent_sha256"], parent)
            self.assertEqual(source["dropped_position"], dropped)
            self.assertEqual(source["kept_positions"], kept_positions)
            self.assertEqual(source["parent_positions"], parent_positions)
            self.assertEqual(source["kept_votes"], kept_votes)
            self.assertIn(f"position {dropped}", source["kind"])

    def test_every_r461_pick_is_the_minus6_triple_with_entry_6_swapped_for_the_missing_rule(self):
        pack_bank = payload_of(self.PACK_BANK)["entries"]
        minus6 = [entry["text"] for entry in payload_of(self.MINUS6)["entries"]]
        seen = {entry["text"] for entry in payload_of(self.SEEN)["entries"]}
        fixture = json.loads((BANKS.parent / self.PICK).read_text(encoding="utf-8"))
        self.assertEqual(len(fixture["games"]), 134)
        for game in fixture["games"]:
            self.assertEqual(len(game["entries"]), 3)
            picked = [pack_bank[index]["text"] for index in game["entries"]]
            self.assertTrue(set(picked) <= seen)
            self.assertNotEqual(picked, minus6)
            self.assertEqual(len(set(picked) & set(minus6)), 2)
            self.assertEqual(set(picked) | set(minus6), seen)


class NoRetryTest(unittest.TestCase):
    """R465: the R463 minus2 triple with the retry clause rewritten.

    Entry 1 of the minus2 triple is the only rule that prescribes a retry ("retry the same action once").
    The minus2 arm spent 34 consecutive repeated `put` turns across the 134 games, and its one loss at
    cap 50 is a puttwo game that spent three turns on repeated puts at step 38-40 before running out of
    budget at 50. This bank removes the clause and nothing else: 164 -> 86 characters, render 797 -> 719.
    """

    MINUS2 = "bank-51920731165-navigate-minus2.json"
    NORETRY = "bank-51920731165-navigate-noretry.json"

    def test_the_bank_validates_and_keeps_the_parent_other_two_entries_byte_for_byte(self):
        parent = payload_of(self.MINUS2)["entries"]
        payload = payload_of(self.NORETRY)
        self.assertEqual(distill.validate_bank(payload), [])
        entries = payload["entries"]
        self.assertEqual(len(entries), 3)
        self.assertEqual(payload["cap"], 20)
        self.assertEqual(entries[1:], parent[1:])
        self.assertNotEqual(entries[0]["text"], parent[0]["text"])
        self.assertEqual(entries[0]["votes"], parent[0]["votes"])

    def test_the_rewrite_removes_the_retry_prescription_and_keeps_the_fallback(self):
        parent = payload_of(self.MINUS2)["entries"][0]["text"]
        text = payload_of(self.NORETRY)["entries"][0]["text"]
        self.assertIn("retry the same action once", parent)
        self.assertNotIn("retry the same action", text)
        self.assertIn("do not retry it", text)
        self.assertIn('"move <object> to <location>"', text)
        self.assertLess(len(text), len(parent))

    def test_the_bank_renders_the_registered_size_and_digest(self):
        texts = [entry["text"] for entry in payload_of(self.NORETRY)["entries"]]
        self.assertEqual(len(driver.render_pack(texts)), 719)
        self.assertEqual(driver.bank_digest_of(texts, [[] for _ in texts])[:8], "ba30b15a")
        parent_texts = [entry["text"] for entry in payload_of(self.MINUS2)["entries"]]
        self.assertNotEqual(
            driver.bank_digest_of(texts, [[] for _ in texts]),
            driver.bank_digest_of(parent_texts, [[] for _ in parent_texts]),
        )

    def test_the_bank_records_its_parent_rewrite_and_registration(self):
        parent_sha = hashlib.sha256((BANKS / self.MINUS2).read_bytes()).hexdigest()
        source = payload_of(self.NORETRY)["source"]
        self.assertEqual(source["registration"], "R465")
        self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.MINUS2}")
        self.assertEqual(source["parent_entries"], 3)
        self.assertEqual(source["parent_sha256"], parent_sha)
        self.assertEqual(source["rewritten_position"], 1)
        self.assertEqual(source["rewritten_votes"], 22)
        self.assertIn("retry clause", source["kind"])


class NoretryLeaveOneOutTest(unittest.TestCase):
    """R467: the three two-entry leave-one-out banks of the R465 noretry triple.

    Each drops one entry and keeps the other two byte for byte. The triple is the best plain cell in the
    record (134/134 at cap 50 on two draws, harm 0.00% both), so the question is which entry carries the
    result and whether a shorter pack holds it at lower prompt cost. Render 719 -> 629 (noput), 546
    (nosearch), 456 (nonav).
    """

    NORETRY = "bank-51920731165-navigate-noretry.json"
    SPECS = (
        ("bank-51920731165-navigate-noretry-noput.json", 1, [1, 2], 629, "40b2c64e"),
        ("bank-51920731165-navigate-noretry-nosearch.json", 2, [0, 2], 546, "89bd13a6"),
        ("bank-51920731165-navigate-noretry-nonav.json", 3, [0, 1], 456, "4feb641f"),
    )

    def test_each_bank_validates_and_keeps_the_other_two_entries_byte_for_byte(self):
        parent = payload_of(self.NORETRY)["entries"]
        for name, dropped, keep, _, _ in self.SPECS:
            payload = payload_of(name)
            self.assertEqual(distill.validate_bank(payload), [], name)
            entries = payload["entries"]
            self.assertEqual(len(entries), 2, name)
            self.assertEqual(payload["cap"], 20, name)
            self.assertEqual(entries, [parent[i] for i in keep], name)
            self.assertNotIn(parent[dropped - 1]["text"], [entry["text"] for entry in entries], name)

    def test_each_bank_renders_the_registered_size_and_digest(self):
        for name, _, _, render, digest in self.SPECS:
            texts = [entry["text"] for entry in payload_of(name)["entries"]]
            self.assertEqual(len(driver.render_pack(texts)), render, name)
            self.assertEqual(driver.bank_digest_of(texts, [[] for _ in texts])[:8], digest, name)
        texts = [entry["text"] for entry in payload_of(self.NORETRY)["entries"]]
        digests = {driver.bank_digest_of(texts, [[] for _ in texts])[:8]}
        for name, _, _, _, digest in self.SPECS:
            self.assertNotIn(digest, digests, name)

    def test_each_bank_records_the_dropped_entry_and_its_parent(self):
        parent_sha = hashlib.sha256((BANKS / self.NORETRY).read_bytes()).hexdigest()
        parent_votes = [entry["votes"] for entry in payload_of(self.NORETRY)["entries"]]
        for name, dropped, _, _, _ in self.SPECS:
            source = payload_of(name)["source"]
            self.assertEqual(source["registration"], "R467", name)
            self.assertEqual(source["parent"], f"eval/drivers/alfworld/banks/{self.NORETRY}", name)
            self.assertEqual(source["parent_entries"], 3, name)
            self.assertEqual(source["parent_sha256"], parent_sha, name)
            self.assertEqual(source["dropped_position"], dropped, name)
            self.assertEqual(source["dropped_votes"], parent_votes[dropped - 1], name)
            self.assertIn("leave-one-out", source["kind"], name)

    def test_the_three_banks_are_distinct_and_tile_the_triple(self):
        texts = {}
        for name, _, _, _, _ in self.SPECS:
            texts[name] = [entry["text"] for entry in payload_of(name)["entries"]]
        self.assertEqual(len({tuple(v) for v in texts.values()}), 3)
        union = {text for value in texts.values() for text in value}
        self.assertEqual(union, {entry["text"] for entry in payload_of(self.NORETRY)["entries"]})


class TrainBankProvenanceTest(unittest.TestCase):
    """R469: the bank grown on the `train` section alone, for the second-split reading.

    The bank is the distillation output of run 52315326982 (140 train games driven with `--split train`, 76 wins,
    ten critique calls). Its provenance is the point: `train_split` is `train`, the one section that lets the same
    bank be scored on `eval_in_distribution` (140) and on the held-out 134 without touching either.
    """

    NAME = "bank-52315326982-train.json"

    def test_the_bank_validates_and_records_the_train_section_and_its_wins(self):
        payload = payload_of(self.NAME)
        self.assertEqual(distill.validate_bank(payload), [])
        source = payload["source"]
        self.assertEqual(source["train_split"], "train")
        self.assertEqual(source["episodes"], 76)
        self.assertEqual(source["chunks"], 10)
        self.assertEqual(source["critique_num"], 8)
        self.assertEqual(source["model"], "deepseek-flash")
        self.assertNotIn("seed", source)
        self.assertIsNone(source["kinds"])

    def test_the_bank_renders_the_registered_size_and_digest(self):
        texts = [entry["text"] for entry in payload_of(self.NAME)["entries"]]
        self.assertEqual(len(texts), 6)
        self.assertEqual(len(driver.render_pack(texts)), 1226)
        self.assertEqual(driver.bank_digest_of(texts, [[] for _ in texts])[:8], "26392372")

    def test_no_entry_is_a_copy_of_another_and_every_entry_is_one_line(self):
        entries = payload_of(self.NAME)["entries"]
        self.assertEqual(len({entry["text"] for entry in entries}), len(entries))
        for entry in entries:
            self.assertNotIn("\n", entry["text"])
            self.assertEqual(entry["text"], entry["text"].strip())
            self.assertGreater(entry["votes"], 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
