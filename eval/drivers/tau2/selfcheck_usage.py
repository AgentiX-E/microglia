"""Self-check for the lane's bill, runnable without tau2 or litellm installed.

`run_split.py` cannot be imported on a machine that has not cloned tau2, so the two
modules it needs and the one third-party package it needs are stubbed. What is under test
is arithmetic about tokens and a calendar, and neither of those needs a benchmark.

The arithmetic is worth a test because every number in it is a number that decides how a
run is scheduled: the peak/off-peak split is exactly a factor of two on an identical
workload, and the cache-hit term is a factor of fifty on the input that hits. A run that
reports its token count without reporting its band has reported nothing a reader can act
on.

Run: `python3 eval/drivers/tau2/selfcheck_usage.py --self-test`
"""

from __future__ import annotations

import os
import sys
import types
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))


# --------------------------------------------------------------------------- stubs

litellm = types.ModuleType("litellm")
litellm.success_callback = []


class _Registry:
    def get_agents(self):
        return []


def _unreachable(*args, **kwargs):  # pragma: no cover - a phase is not run here
    raise AssertionError("no phase runs in the self-check")


registry_module = types.ModuleType("tau2.registry")
registry_module.registry = _Registry()
run_module = types.ModuleType("tau2.run")
run_module.get_tasks = _unreachable
run_module.run_tasks = _unreachable

for name, attributes in {
    "tau2": {},
    "tau2.registry": {},
    "tau2.run": {},
}.items():
    module = types.ModuleType(name)
    module.__path__ = []
    for key, value in attributes.items():
        setattr(module, key, value)
    sys.modules[name] = module

sys.modules["tau2.registry"] = registry_module
sys.modules["tau2.run"] = run_module
sys.modules["litellm"] = litellm

sys.path.insert(0, HERE)

import run_split as subject  # noqa: E402 - after the stubs, by construction


# -------------------------------------------------------------------------- tests


CASES = []


def case(fn):
    CASES.append(fn)
    return fn


def at(day: int, hour: int, minute: int = 0) -> datetime:
    """A UTC instant on a known weekday. 2026-11-09 is a Monday."""
    return datetime(2026, 11, 9 + day, hour, minute, tzinfo=timezone.utc)


@case
def peak_windows_are_the_two_the_rate_card_names(checks):
    # Monday: 01:00–04:00 and 06:00–10:00 are peak; every other hour is not.
    checks.equal(subject._is_peak(at(0, 0, 59)), False, "00:59 UTC on a Monday")
    checks.equal(subject._is_peak(at(0, 1)), True, "01:00 opens the first window")
    checks.equal(subject._is_peak(at(0, 3, 59)), True, "03:59 is still inside it")
    checks.equal(subject._is_peak(at(0, 4)), False, "04:00 closes it")
    checks.equal(subject._is_peak(at(0, 5, 59)), False, "05:59 is the gap")
    checks.equal(subject._is_peak(at(0, 6)), True, "06:00 opens the second")
    checks.equal(subject._is_peak(at(0, 9, 59)), True, "09:59 is still inside it")
    checks.equal(subject._is_peak(at(0, 10)), False, "10:00 closes it")
    checks.equal(subject._is_peak(at(0, 23)), False, "23:00 is off-peak")


@case
def the_weekend_is_off_peak_all_day(checks):
    # 2026-11-14 is a Saturday, 11-15 a Sunday.
    checks.equal(subject._is_peak(at(5, 2)), False, "Saturday 02:00")
    checks.equal(subject._is_peak(at(5, 8)), False, "Saturday 08:00")
    checks.equal(subject._is_peak(at(6, 2)), False, "Sunday 02:00")


@case
def the_same_tokens_cost_exactly_twice_as_much_in_peak(checks):
    # The moment is passed in. The first version of this case called `_cost` without one, so it
    # read the wall clock and passed only between 01:00 and 10:00 UTC on a weekday -- a self-check
    # that fails on a Tuesday afternoon is not a self-check, and the two-band assertion below is
    # the only thing that can catch a rate card read backwards.
    peak = subject._cost(1_000_000, 0, 1_000_000, at(0, 2))
    off = subject._cost(1_000_000, 0, 1_000_000, at(0, 12))
    checks.equal(peak["usd"], 1.5, "1M missed input plus 1M output at peak")
    checks.equal(peak["band"], "peak", "the band is named, not inferred")
    checks.equal(peak["usd_in_other_band"], 0.75, "and the other band is quoted beside it")
    checks.equal(off["usd"], 0.75, "the same tokens off-peak")
    checks.equal(off["band"], "off_peak", "named as the other band")
    checks.equal(off["usd_in_other_band"], 1.5, "and the peak bill quoted beside it")
    checks.equal(round(peak["usd"] / off["usd"]), 2, "the factor of two is the whole point")


@case
def a_phase_that_outlives_its_window_is_bounded_not_known(checks):
    # R58's evaluation opened at 04:48 UTC inside the off-peak window and closed at 06:21 inside the
    # peak one. `usage_stats()` read the clock when it was called -- the close -- and priced all
    # ninety-three minutes at double: $2.1162 for tokens that cost $1.0581 in the band the phase
    # ran in. The bill is now anchored on the phase's first call, and a phase that crosses says so
    # rather than silently picking the more expensive side.
    crossed = subject._cost(1_000_000, 0, 1_000_000, at(0, 4), at(0, 7))
    checks.equal(crossed["band"], "off_peak", "the band the phase opened in, which a dispatch chose")
    checks.equal(crossed["usd"], 0.75, "priced in that band")
    checks.equal(crossed.get("band_boundary_crossed"), True, "and it says the window moved under it")
    checks.equal(
        crossed.get("usd_if_ended_in_its_closing_band"),
        1.5,
        "with the other end of the bound, so the truth is stated as an interval rather than a number",
    )
    inside = subject._cost(1_000_000, 0, 1_000_000, at(0, 11), at(0, 12))
    checks.equal(inside.get("band_boundary_crossed"), None, "a phase inside one window is not bounded")


@case
def a_cached_token_costs_a_fiftieth_of_a_missed_one(checks):
    # 1M input, all cached, no output: 1M x 0.006 rather than 1M x 0.30.
    checks.equal(subject._cost(1_000_000, 1_000_000, 0, at(0, 2))["usd"], 0.006, "all hit at peak")


@case
def a_cache_hit_is_worth_fifty_times_its_own_price(checks):
    missed = subject._cost(1_000_000, 0, 0, at(0, 2))["usd"]
    hit = subject._cost(1_000_000, 1_000_000, 0, at(0, 2))["usd"]
    checks.equal(round(missed / hit), 50, "the ratio the write-path bug is measured in")


@case
def a_peak_dispatch_is_refused_before_it_spends_anything(checks):
    refusal = subject.peak_refusal(at(0, 9, 47))
    checks.substring(refusal, "tau2-peak-window", "the marker a caller branches on")
    checks.substring(refusal, "10:00 UTC", "and the hour the window closes, not just the fact")
    checks.substring(refusal, "twice", "and why it matters")


@case
def an_off_peak_dispatch_is_not_refused(checks):
    checks.equal(subject.peak_refusal(at(0, 12)), "", "midday on a Monday is off-peak")
    checks.equal(subject.peak_refusal(at(0, 4, 30)), "", "and so is the gap between windows")
    checks.equal(subject.peak_refusal(at(5, 2)), "", "and all weekend")


@case
def the_refusal_names_the_end_of_the_window_it_is_in(checks):
    checks.equal(subject._next_off_peak(at(0, 1)).hour, 4, "the first window closes at 04:00")
    checks.equal(subject._next_off_peak(at(0, 9, 59)).hour, 10, "the second at 10:00")
    checks.equal(subject._next_off_peak(at(0, 12)), at(0, 12), "off-peak is already open")
    checks.equal(subject._next_off_peak(at(5, 2)), at(5, 2), "a weekend has nothing to wait for")


@case
def the_usage_record_divides_by_the_prompt_not_by_the_calls(checks):
    subject._usage.clear()
    subject._usage.update(
        {"calls": 10, "prompt_tokens": 1000, "completion_tokens": 200, "cached_tokens": 800}
    )
    stats = subject.usage_stats()
    checks.equal(stats["calls"], 10, "calls are counted")
    checks.equal(stats["uncached_tokens"], 200, "missed input is the difference")
    checks.equal(stats["cache_hit_rate"], 0.8, "the rate is over the prompt, not the calls")


@case
def an_empty_run_reports_no_rate_rather_than_zero(checks):
    subject._usage.clear()
    stats = subject.usage_stats()
    checks.equal(stats["cache_hit_rate"], None, "no tokens is no measurement, not 0%")
    checks.equal(stats["cost"]["usd"], 0.0, "and it costs nothing")


@case
def a_response_is_read_off_the_object_it_arrives_on(checks):
    subject._usage.clear()

    usage = types.SimpleNamespace(
        prompt_tokens=100, completion_tokens=20, prompt_cache_hit_tokens=60
    )
    subject._record_usage({}, types.SimpleNamespace(usage=usage), 0, 0)
    checks.equal(dict(subject._usage)["prompt_tokens"], 100, "object attributes are read")
    checks.equal(dict(subject._usage)["cached_tokens"], 60, "including the provider's own name")

    # The same fields as a mapping, which is how some litellm paths deliver them.
    subject._record_usage({}, types.SimpleNamespace(usage={"prompt_tokens": 5}), 0, 0)
    checks.equal(dict(subject._usage)["prompt_tokens"], 105, "and as a mapping")


@case
def a_response_with_no_usage_is_not_a_call(checks):
    subject._usage.clear()
    subject._record_usage({}, types.SimpleNamespace(usage=None), 0, 0)
    checks.equal(dict(subject._usage), {}, "nothing to count is not a counted call")


@case
def a_missing_field_counts_as_zero_rather_than_as_an_error(checks):
    subject._usage.clear()
    subject._record_usage(
        {}, types.SimpleNamespace(usage=types.SimpleNamespace(prompt_tokens=7)), 0, 0
    )
    checks.equal(dict(subject._usage)["completion_tokens"], 0, "absent is zero here")
    checks.equal(dict(subject._usage)["calls"], 1, "but the call still happened")


@case
def thinking_is_off_by_default_and_can_be_asked_for(checks):
    saved = os.environ.pop("TAU_THINKING", None)
    try:
        default = subject._llm_args(2)
        checks.equal(
            default["extra_body"], {"thinking": {"type": "disabled"}}, "off unless asked"
        )
        checks.equal(default["num_retries"], 2, "the retry count still travels")

        os.environ["TAU_THINKING"] = "enabled"
        checks.equal(
            subject._llm_args(2)["extra_body"],
            {"thinking": {"type": "enabled"}},
            "asked for explicitly",
        )

        # A value that is neither is passed through as no opinion rather than as a guess.
        os.environ["TAU_THINKING"] = "provider-default"
        checks.equal("extra_body" in subject._llm_args(2), False, "an unknown value adds nothing")
    finally:
        os.environ.pop("TAU_THINKING", None)
        if saved is not None:
            os.environ["TAU_THINKING"] = saved


@case
def sampling_temperature_is_opt_in_and_pinned_when_named(checks):
    # R312: unset means the provider's default (the shape every arm before R312 ran at), a named
    # value travels into both agent and simulator args, and an invalid value is refused before a
    # paid call rather than silently passed as an opinion.
    saved = os.environ.pop("TAU_TEMPERATURE", None)
    try:
        checks.equal(subject.sampling_temperature(), None, "unset is provider-default")
        checks.equal("temperature" in subject._llm_args(2), False, "and sends no temperature key")
        checks.equal(subject._llm_args(2, 0.0)["temperature"], 0.0, "a named zero is sent as zero")

        os.environ["TAU_TEMPERATURE"] = "0"
        checks.equal(subject.sampling_temperature(), 0.0, "zero parses to a float")
        checks.equal(subject._llm_args(2, subject.sampling_temperature())["temperature"], 0.0, "in args")

        os.environ["TAU_TEMPERATURE"] = " 0.7 "
        checks.equal(subject.sampling_temperature(), 0.7, "whitespace is trimmed")

        os.environ["TAU_TEMPERATURE"] = ""
        checks.equal(subject.sampling_temperature(), None, "empty is unset")

        for bad in ("hot", "-0.1", "2.01", "nan", "inf"):
            os.environ["TAU_TEMPERATURE"] = bad
            raised = ""
            try:
                subject.sampling_temperature()
            except SystemExit as error:
                raised = str(error)
            checks.substring(raised, "tau2-temperature-invalid", f"{bad!r} is refused by name")
    finally:
        os.environ.pop("TAU_TEMPERATURE", None)
        if saved is not None:
            os.environ["TAU_TEMPERATURE"] = saved


@case
def the_summary_line_carries_the_sampling_that_was_run(checks):
    # The artefact is the only survivor of a dispatch; a temperature that lives only in an
    # environment variable is a configuration nobody can audit afterwards.
    source = open(os.path.join(HERE, "run_split.py"), encoding="utf-8").read()
    checks.substring(source, '"sampling": {"temperature": temperature, "seed": args.seed}', "the summary carries both")
    checks.substring(source, "[tau2] sampling: temperature=", "and the log names it before the first call")


@case
def the_default_model_is_not_the_retired_name(checks):
    # `deepseek-chat` is scheduled for discontinuation; a run that resolves it is measuring
    # whatever the provider routes it to. The default in the source is what a dispatch with
    # no variable set will use, so it is asserted rather than trusted.
    source = open(os.path.join(HERE, "run_split.py"), encoding="utf-8").read()
    checks.substring(source, '"deepseek/deepseek-flash"', "the default is the current name")
    checks.absent(source, '"deepseek/deepseek-chat"', "and the retired name is not a default")


@case
def the_rates_are_read_from_the_shared_card_rather_than_copied_here(checks):
    # The card has two readers: this driver and the TypeScript lanes. They were two hardcoded
    # copies of the same table, which is the arrangement in which one of them is eventually
    # wrong -- and nothing caught it, because the other lane billed nothing at all.
    import json

    card_path = os.path.join(HERE, "..", "..", "manifests", "model-rates.json")
    with open(card_path, encoding="utf-8") as handle:
        card = json.load(handle)
    checks.equal(
        subject._RATES,
        card["prices"][card["defaultModel"]],
        "the driver bills at the card's rates for the card's default model",
    )
    checks.equal(
        subject._PEAK_WINDOWS,
        tuple((w["fromHourUtc"], w["toHourUtc"]) for w in card["peakWindows"]),
        "and guards the card's windows",
    )
    source = open(os.path.join(HERE, "run_split.py"), encoding="utf-8").read()
    # A literal rate in the source is how the second copy comes back.
    checks.absent(source, "0.30", "no rate is written into the driver")
    checks.absent(source, "1.20", "neither is the output rate")


@case
def a_card_without_a_band_is_refused_rather_than_defaulted(checks):
    # A bill computed from a fallback rate is a bill nobody can check. Raising is the only
    # behaviour that keeps the card authoritative when someone edits it badly.
    import json
    import tempfile

    broken = {
        "defaultModel": "deepseek-flash",
        "prices": {"deepseek-flash": {"peak": {"miss": 0.3, "hit": 0.006, "out": 1.2}}},
        "peakWindows": [],
    }
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as handle:
        json.dump(broken, handle)
        path = handle.name
    try:
        raised = ""
        try:
            subject._load_rate_card(path)
        except ValueError as error:
            raised = str(error)
        checks.substring(raised, "no usable 'off_peak' band", "a missing band is a refusal")

        with open(path, "w", encoding="utf-8") as handle:
            json.dump(
                {
                    "defaultModel": "deepseek-flash",
                    "prices": {
                        "deepseek-flash": {
                            "peak": {"miss": 0.3, "hit": 0.006, "out": 1.2},
                            "off_peak": {"miss": 0.15, "hit": 0.003, "out": 0.6},
                        }
                    },
                    "peakWindows": [],
                },
                handle,
            )
        raised = ""
        try:
            subject._load_rate_card(path)
        except ValueError as error:
            raised = str(error)
        checks.substring(raised, "no 'peakWindows'", "and so are no windows")
    finally:
        os.unlink(path)


# ------------------------------------------------------------------ the cache census


def _usage(prompt_tokens: int, cached: int, completion: int = 10):
    return types.SimpleNamespace(
        prompt_tokens=prompt_tokens,
        completion_tokens=completion,
        prompt_cache_hit_tokens=cached,
    )


def _call(messages, prompt_tokens: int, cached: int, tools=None) -> None:
    response = types.SimpleNamespace(usage=_usage(prompt_tokens, cached))
    payload = {"messages": messages}
    if tools is not None:
        payload["tools"] = tools
    subject._record_usage(payload, response, 0, 0)


SYSTEM = "s" * 400
TASK = "t" * 100
REPLY = "a" * 60
OBSERVATION = "o" * 400


@case
def a_prefix_the_provider_held_reads_as_full_coverage(checks):
    # The three messages a tool loop produces: system, task, and the pair appended per turn. The
    # provider is given exactly the material it saw in an earlier request -- 500 characters at four
    # characters a token -- and the census must credit it as such. This is the reading that says the
    # prefix is held and the miss is the turn.
    subject.reset_usage()
    first = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": TASK}]
    _call(first, 125, 0)
    for _ in range(2):
        _call(first + [{"role": "assistant", "content": REPLY}, {"role": "tool", "content": OBSERVATION}], 240, 125)
    census = subject.cache_census()
    checks.equal(census["measured"], True, "three calls with messages are a measurement")
    checks.equal(census["chars_per_token"], 4.0, "500 characters over 125 tokens minus the hit")
    checks.equal(census["prefix_tokens"], 125.0, "the prefix the provider provably saw")
    # The mean over every call, the first included -- whose last message is the task rather than an
    # observation, because a phase's first call has no turn behind it.
    checks.equal(census["last_tokens"], 75.0, "900 characters of new material over three calls")
    # Two of three calls were credited for 125 tokens; the first never could be, because nothing
    # preceded it. A census that reported 1.0 here would be reporting a cache that cannot exist.
    checks.equal(census["prefix_coverage"], 0.6667, "two credited calls of three")


@case
def a_prefix_the_provider_did_not_hold_reads_as_no_coverage(checks):
    # The R103 question, as an assertion: same prompt shapes, no credit. The two mechanisms this
    # separates -- a prefix that is held and a turn that is large, against a prefix that is re-billed
    # on every call -- differ by a factor of the conversation, and nothing else in the ledger does.
    subject.reset_usage()
    first = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": TASK}]
    _call(first, 125, 0)
    for _ in range(2):
        _call(first + [{"role": "assistant", "content": REPLY}, {"role": "tool", "content": OBSERVATION}], 240, 0)
    census = subject.cache_census()
    checks.equal(census["prefix_coverage"], 0.0, "nothing was credited, so nothing was held")
    checks.equal(census["uncached_tokens_per_call"], 201.7, "and every call pays for the whole prompt")


@case
def a_phase_without_messages_is_unmeasured_rather_than_zero(checks):
    # `0.0` coverage would read as "the provider credited nothing", which is a much stronger claim
    # than "this callback was never given the messages" -- and it is the claim a reader would act on.
    subject.reset_usage()
    subject._record_usage({}, types.SimpleNamespace(usage=_usage(1000, 900)), 0, 0)
    census = subject.cache_census()
    checks.equal(census["measured"], False, "a call with no messages is not a census")
    checks.equal(census["calls_with_messages"], 0, "and it says how much it did not see")
    checks.equal(census["prefix_coverage"] if "prefix_coverage" in census else None, None, "no coverage")


@case
def the_ratio_is_measured_on_the_one_call_that_was_never_cached(checks):
    # A ratio taken from the phase totals is the average of a hit and a miss, and a hit is priced
    # per token, not per character: two calls whose text differs in density would produce a ratio
    # that is a property of the cache rather than of the corpus. The first call is the only
    # uncached one by construction, so it is the only one the ratio may come from.
    subject.reset_usage()
    _call([{"role": "system", "content": "x" * 800}], 200, 0)
    _call([{"role": "system", "content": "y" * 100}], 900, 890)
    checks.equal(subject.cache_census()["chars_per_token"], 4.0, "800 characters over 200 tokens")


@case
def a_multimodal_part_counts_its_text_and_a_boundary_for_the_rest(checks):
    # Content arrives as a list of parts on some providers. A part that is not text contributes
    # nothing, so the census understates the prompt rather than inventing a length for it.
    parts = [{"type": "text", "text": "abc"}, {"type": "image_url", "image_url": {"url": "data:,"}}, "de"]
    checks.equal(subject._content_chars({"role": "user", "content": parts}), 5, "3 + 2 characters")
    checks.equal(subject._content_chars({"role": "user", "content": None}), 0, "an empty message")
    checks.equal(subject._content_chars({"role": "user", "content": 7}), 0, "a non-text scalar")


@case
def the_census_counts_a_system_message_wherever_it_sits(checks):
    # The memory arm's block is a *second* system message, which is the arrangement this whole
    # module is about. A census that assumed one system message at index zero would attribute the
    # pack to the conversation and the repair would be aimed at the wrong half of the prompt.
    census = subject._census_of(
        [
            {"role": "system", "content": "native"},
            {"role": "system", "content": "pack"},
            {"role": "user", "content": "task"},
            {"role": "tool", "content": "obs"},
        ]
    )
    checks.equal(census["system_chars"], 10, "both system messages are system")
    checks.equal(census["conversation_chars"], 7, "and the rest is the conversation")
    checks.equal(census["seen_chars"], 10, "everything before the final two messages")
    checks.equal(census["last_chars"], 3, "the newest observation")
    checks.equal(census["tail2_chars"], 4, "and the tool result the turn appended before it")


@case
def the_bill_is_split_into_system_conversation_and_a_named_residual(checks):
    # R135. The census has computed `system_chars` and `conversation_chars` since it was written and
    # summed them into a counter nothing read, so every artefact reported one `prefix_tokens` that was
    # system plus history under a single name. R134's two arms then differed by 642 tokens of prefix and
    # there was no way to say whether that was the pack or the conversation.
    subject.reset_usage()
    first = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": TASK}]
    _call(first, 125, 0)
    for _ in range(2):
        _call(first + [{"role": "assistant", "content": REPLY}, {"role": "tool", "content": OBSERVATION}], 240, 125)
    census = subject.cache_census()
    checks.equal(census["system_tokens_per_call"], 100.0, "400 characters of system on every call, over 4")
    checks.equal(census["conversation_tokens_per_call"], 101.7, "and the rest is the conversation: 1220 characters over three calls")
    # The newest message is the 400-character observation on two calls of three and the 100-character
    # task on the first: (400 + 400 + 100) / 3 / 4.
    checks.equal(census["last_tokens"], 75.0, "the turn's newest message, averaged")
    checks.equal(census["tail2_tokens"], 10.0, "and the assistant call it followed: 120 characters over three calls")
    # 201.7 prompt tokens a call, which the messages account for in full: this fixture sends no tools and
    # the provider's count is exactly the text. A framing residual of zero here is a measurement, and it is
    # why the field is defined against the prompt column rather than against the uncached one -- against
    # `uncached` it would have read 201.7 - 75 - 10 = 116.7 of "material no message carries" on a fixture
    # whose every token is a message.
    checks.equal(census["prompt_tokens_per_call"], 201.7, "the provider's prompt, averaged")
    checks.equal(census["residual_tokens_per_call"], 0.0, "prompt less messages and tools is nothing here")


@case
def the_tool_schemas_are_billed_and_counted(checks):
    # The provider's `prompt_tokens` covers the `tools` array, and a census that divides only message
    # characters cannot reach it. On the real arms that gap is a dozen JSON schemas, which is larger
    # than the pack a request is served: an instrument that did not count them would attribute their
    # cost to the agent's turn, which is what R134's premium sentence did.
    subject.reset_usage()
    tools = [{"type": "function", "function": {"name": "exchange", "description": "x" * 400}}]
    _call([{"role": "system", "content": "s" * 100}], 25, 0, tools=tools)
    census = subject.cache_census()
    checks.equal(census["tools_tokens_per_call"] > 100, True, "the schemas are the bulk of the prompt")
    checks.equal(
        subject._tools_chars({"tools": tools}) > 400, True, "counted from the request, not from a guess"
    )
    checks.equal(subject._tools_chars({"messages": []}), 0, "a request without tools carries none")
    checks.equal(subject._tools_chars({"tools": []}), 0, "and an empty list is not a schema")


@case
def every_counter_the_census_keeps_is_a_field_the_verdict_reports(checks):
    # The audit record 34.169. `_census_of` returned `system_chars` and `conversation_chars` for the whole life of the
    # census, `_record_usage` summed them, and `cache_census()` read neither -- so every artefact's
    # `prefix_tokens` was system plus history under one name, and the mechanism published from it (the audit record
    # 34.166) was refuted by its own successor. The check is mechanical: the keys the census counts are a
    # declared set, and each one has a field in the verdict.
    subject.reset_usage()
    _call([{"role": "system", "content": "s" * 40}, {"role": "user", "content": "t" * 40}], 20, 0)
    keys = sorted(subject._census_of([{"role": "system", "content": "a"}]).keys())
    checks.equal(
        keys,
        [
            "chars",
            "conversation_chars",
            "last_chars",
            "messages",
            "pack_copies",
            "packed_calls",
            "packed_with_copies",
            "prefix_chars",
            "seen_calls",
            "seen_chars",
            "system_chars",
            "system_chars_packed",
            "system_chars_unpacked",
            "system_messages",
            "tail2_chars",
        ],
        "the counters the census keeps, as a declared set",
    )
    census = subject.cache_census()
    for field in (
        "system_tokens_per_call",
        "conversation_tokens_per_call",
        "tail2_tokens",
        "residual_tokens_per_call",
        "prompt_tokens_per_call",
        "tools_tokens_per_call",
        "last_tokens",
        "prefix_tokens",
        # R136: the character columns the carriage is subtracted in, and the split they are subtracted on.
        "system_chars_per_call",
        "conversation_chars_per_call",
    ):
        checks.equal(field in census, True, f"{field} is reported rather than counted and dropped")


@case
def a_boundary_is_named_by_the_text_the_recall_was_built_from(checks):
    """R136. The identity that replaces a positional join, tested where text and id are both known.

    The agent cannot know which task it is in — τ² never tells it — so it records the query, and the runner
    matches that against the first user message of each simulation it just ran. The match is a prefix,
    because the agent records `text[:MAX_QUERY_CHARS]` of the same content.
    """
    ids, unmatched = subject.boundary_task_ids(
        ["Where is my order 1234"],
        [("5", "Where is my order 1234"), ("9", "Cancel the order 77")],
    )
    checks.equal(ids, ["5"], "the boundary names the task whose message it opened")
    checks.equal(unmatched, 0, "and nothing is unresolved")

    long_text = "w" * 500
    truncated, _ = subject.boundary_task_ids([long_text], [("5", long_text + " and more")])
    checks.equal(truncated, ["5"], "a truncated boundary is still the same task")


@case
def a_retry_names_its_task_twice_rather_than_becoming_an_unattributable_row(checks):
    """The shape of R135: 41 boundaries, 40 tasks, one task simulated twice."""
    ids, unmatched = subject.boundary_task_ids(
        ["open the ticket", "cancel the ticket", "open the ticket"],
        [("5", "open the ticket"), ("9", "cancel the ticket")],
    )
    checks.equal(ids, ["5", "9", "5"], "the third boundary is the first task again")
    checks.equal(len(ids), 3, "one id per boundary, whatever the count")
    checks.equal(unmatched, 0, "and a repeat is not an unresolved row")


@case
def a_boundary_that_could_be_two_tasks_is_left_unresolved(checks):
    """A collision in the instrument, not a tie to break: picking either would be a positional join
    wearing an identity's name."""
    ids, unmatched = subject.boundary_task_ids(
        ["the same opening words", "", "an unrelated request"],
        [("5", "the same opening words"), ("9", "the same opening words and more")],
    )
    checks.equal(ids, [None, None, None], "two candidates, and no message at all")
    checks.equal(unmatched, 3, "every one of them is counted")


@case
def a_phase_that_recorded_no_messages_resolves_nothing(checks):
    ids, unmatched = subject.boundary_task_ids(["anything"], [])
    checks.equal(ids, [None], "no simulation to match against")
    checks.equal(unmatched, 1, "and it says so rather than guessing")


@case
def the_first_user_message_is_the_one_the_agent_saw(checks):
    """The reader, on the two message shapes τ² produces: objects and the JSON that crossed a socket."""
    class Sim:
        task_id = "5"

        def __init__(self, messages):
            self._messages = messages

        def get_messages(self):
            return self._messages

    object_shaped = [types.SimpleNamespace(role="user", content="  open the ticket  ")]
    mapping_shaped = [{"role": "assistant", "content": "hi"}, {"role": "user", "content": "open the ticket"}]
    texts = subject._first_user_texts([Sim(object_shaped), Sim(mapping_shaped), Sim([])])
    checks.equal(texts, [("5", "  open the ticket  "), ("5", "open the ticket")], "the first user turn, twice")
    # No readable reader at all: skipped rather than guessed at.
    checks.equal(subject._first_user_texts([types.SimpleNamespace(task_id="5")]), [], "no reader, no pair")


# ------------------------------------------------------------------------- runner

class Checks:
    def __init__(self) -> None:
        self.total = 0
        self.failed: list[str] = []

    def equal(self, actual, expected, why: str) -> None:
        self.total += 1
        if actual != expected:
            self.failed.append(f"{why}: expected {expected!r}, got {actual!r}")

    def substring(self, actual: str, expected: str, why: str) -> None:
        self.total += 1
        if expected not in actual:
            self.failed.append(f"{why}: {expected!r} is not in the source")

    def absent(self, actual: str, forbidden: str, why: str) -> None:
        self.total += 1
        if forbidden in actual:
            self.failed.append(f"{why}: {forbidden!r} should not appear")


@case
def the_system_column_splits_into_the_message_and_its_carriage(checks):
    """R136. The column R135 measured as one number, split on the calls that carried a pack.

    The callback sees the user simulator's calls as well as the agent's, and the pack rides only the agent's
    — as a *second* system message. A mean over both is a mixture whose composition moves with how many turns
    each side took, which is why a 559-token growth could not be attributed. This case is that arithmetic on
    a population where the right answer is known: two packed calls carrying 400 + 200 characters of system
    plus a 150-character injected message each, and one unpacked call carrying 400.
    """
    subject.reset_usage()
    injected = 100
    packed = [
        {"role": "system", "content": "p" * 400},
        {"role": "system", "content": "i" * injected},
        {"role": "user", "content": TASK},
    ]
    unpacked = [{"role": "system", "content": "q" * 400}, {"role": "user", "content": TASK}]
    # 600 characters over 150 tokens on the first call, which is the only one the ratio may come from.
    _call(list(packed), 150, 0)
    _call(list(packed), 125, 0)
    _call(list(unpacked), 125, 0)
    # The agent's own count, which the phase passes in as its `memory` block.
    memory = {"injectedCharsTotal": injected * 2}
    census = subject.cache_census(memory)
    checks.equal(census["packed_calls"], 2, "two calls carried a second system message")
    checks.equal(census["system_chars_per_packed_call"], 500.0, "400 of policy and 100 of message")
    checks.equal(census["system_chars_per_unpacked_call"], 400.0, "and the simulator's call carries the policy alone")
    checks.equal(census["injected_chars_per_packed_call"], 100.0, "the agent injected 100 characters a call")
    # 500 minus 100: what the system column carries that the pack's own message does not.
    checks.equal(census["carriage_chars_per_packed_call"], 400.0, "and 400 characters are carriage")
    checks.equal(census["carriage_tokens_per_call"], 100.0, "at four characters a token")


@case
def a_phase_that_recorded_no_injection_reports_no_carriage(checks):
    """The absence, not a zero: an arm without the agent has no injected length to subtract."""
    subject.reset_usage()
    _call([{"role": "system", "content": "p" * 400}, {"role": "system", "content": "i" * 150}], 150, 0)
    census = subject.cache_census()
    checks.equal("carriage_chars_per_packed_call" in census, False, "no memory block, no carriage")
    # And the same arm with a memory block that carries no injection count is still silent rather than zero.
    silent = subject.cache_census({"recalls": 3})
    checks.equal("injected_chars_per_packed_call" in silent, False, "a block without the count is not a zero")


@case
def a_carriage_below_zero_is_clamped_rather_than_reported_negative(checks):
    """An injected length larger than the column it rides in is an instrument fault, and a negative
    carriage would be read as a pack that shrank the prompt."""
    subject.reset_usage()
    _call([{"role": "system", "content": "p" * 100}, {"role": "system", "content": "i" * 50}], 40, 0)
    census = subject.cache_census({"injectedCharsTotal": 900})
    checks.equal(census["carriage_chars_per_packed_call"], 0.0, "clamped at zero")
    checks.equal(census["carriage_tokens_per_call"], 0.0, "and its token figure with it")


@case
def a_phase_with_no_packed_call_reports_no_per_packed_column(checks):
    subject.reset_usage()
    _call([{"role": "system", "content": SYSTEM}, {"role": "user", "content": TASK}], 125, 0)
    census = subject.cache_census({"injectedCharsTotal": 100})
    checks.equal("packed_calls" in census, False, "no call carried a pack, so nothing is divided by zero")
    checks.equal("carriage_chars_per_packed_call" in census, False, "and no carriage is invented")


@case
def a_block_carried_twice_is_counted_as_two_copies(checks):
    """R137. The reading that turns a carriage into a defect, measured on a population known by construction.

    R136 could say a packed call carried 10,400 characters the injected message did not account for and
    could not say what they were: a longer preamble and five copies of the same block produce the same
    mean. The count separates them — the policy is one system message and everything after it is this
    lane's own block, so three system messages is two copies.
    """
    subject.reset_usage()
    twice = [
        {"role": "system", "content": "p" * 400},
        {"role": "system", "content": "i" * 100},
        {"role": "system", "content": "i" * 100},
        {"role": "user", "content": TASK},
    ]
    once = [
        {"role": "system", "content": "p" * 400},
        {"role": "system", "content": "i" * 100},
        {"role": "user", "content": TASK},
    ]
    _call(list(twice), 200, 0)
    _call(list(once), 200, 0)
    census = subject.cache_census({"injectedCharsTotal": 300})
    checks.equal(census["packed_calls"], 2, "both calls carried a block")
    checks.equal(census["pack_copies_per_packed_call"], 1.5, "three copies over two calls")
    checks.equal(
        census["packed_calls_with_copies"],
        1,
        "and exactly one of them carried the block more than once — a count a mean cannot fake",
    )
    checks.equal(census["system_chars_per_packed_call"], 550.0, "600 and 500 characters, over two calls")


@case
def a_phase_that_carried_one_block_a_call_reports_one_copy(checks):
    """The sound reading, so the defect has something to be measured against."""
    subject.reset_usage()
    for _ in range(3):
        _call(
            [
                {"role": "system", "content": "p" * 400},
                {"role": "system", "content": "i" * 100},
                {"role": "user", "content": TASK},
            ],
            200,
            0,
        )
    census = subject.cache_census({"injectedCharsTotal": 300})
    checks.equal(census["pack_copies_per_packed_call"], 1.0, "one block a call")
    checks.equal(census["packed_calls_with_copies"], 0, "and no call carried it twice")


def main(argv: list[str]) -> int:
    if "--self-test" not in argv:
        print(__doc__)
        return 2
    checks = Checks()
    for fn in CASES:
        try:
            fn(checks)
            print(f"PASS  {fn.__name__}")
        except Exception as error:  # noqa: BLE001 - a raising case is a failing case
            checks.failed.append(f"{fn.__name__} raised {type(error).__name__}: {error}")
            print(f"FAIL  {fn.__name__} raised {type(error).__name__}: {error}")
    if checks.failed:
        print()
        for line in checks.failed:
            print(f"FAIL  {line}")
        return 1
    print(f"\n{len(CASES)} cases, {checks.total} assertions, all passed")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
