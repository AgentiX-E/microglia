"""The two contracts the lane cannot test from inside a test: the process, and the workflow that starts it.

Every driver here is used as a **command line** before it is used as a module. The workflow starts
`python eval/drivers/alfworld/agent.py --arm none --rules bank.json …`, and that invocation is the only
surface the register actually exercises, so a flag renamed in `argparse` and not in the YAML is a typo
whose first symptom is a paid job failing — or worse, a job that succeeds because an unknown flag was
silently a different arm.

Three contracts, in the order they cost money:

* **the process answers `--help`** for each driver, which is the cheapest proof that the module's
  `__main__` guard, its imports and its parser all survive a fresh interpreter rather than the suite's;
* **every flag the workflow passes is a flag the parser advertises**, read out of `alfworld.yml` rather
  than listed here, so a flag added to the dispatcher and not to the driver fails on the next build;
* **every suite in this directory is a suite the CI runs**, because a new `test_*.py` that nobody added to
  the loop is a test file that has never executed on a runner — which is how the Python drivers spent
  several rounds outside `ci.yml` entirely.

The workflow is read as text and the flags are matched with `--[a-z-]+`, which is enough for a shell block
that only ever spells a long option at the start of a token, and is checked against the parser's own help
rather than against a second hand-written list.
"""

from __future__ import annotations

import re
import subprocess
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent.parent
# The drivers that take options, and the one that does not. `selfcheck.py` is a bare script by design: the
# workflow starts it with no arguments at all, and its job is to rehearse the environment rather than to be
# configured. It is listed apart so that a flag appearing in the YAML for it fails here rather than at run time.
OPTION_DRIVERS = ("agent", "floor", "distill")
BARE_DRIVERS = ("selfcheck",)
DRIVERS = OPTION_DRIVERS + BARE_DRIVERS
WORKFLOW = ROOT / ".github" / "workflows" / "alfworld.yml"
CI = ROOT / ".github" / "workflows" / "ci.yml"


def help_text(name: str) -> str:
    """`--help` of one driver, run the way the workflow runs it: as a file, in a fresh interpreter."""
    result = subprocess.run(
        [sys.executable, str(HERE / f"{name}.py"), "--help"],
        capture_output=True,
        text=True,
        timeout=120,
    )
    if result.returncode != 0:
        raise AssertionError(f"{name}.py --help exited {result.returncode}: {result.stderr[-800:]}")
    return result.stdout


class ProcessTest(unittest.TestCase):
    def test_every_option_taking_driver_answers_help_on_a_fresh_interpreter(self):
        for name in OPTION_DRIVERS:
            with self.subTest(driver=name):
                self.assertIn("usage:", help_text(name))

    def test_the_gate_takes_no_options_and_the_workflow_passes_it_none(self):
        # `selfcheck.py` decides whether a paid dispatch may run at all, and it is the one driver with no
        # model behind it. It has no parser: the workflow starts it bare, and a flag added to that step
        # would be a flag nothing reads.
        source = (HERE / "selfcheck.py").read_text(encoding="utf-8")
        self.assertNotIn("argparse", source)
        self.assertEqual(WorkflowTest.flags_of("selfcheck"), set())


class WorkflowTest(unittest.TestCase):
    @staticmethod
    def flags_of(driver: str) -> "set[str]":
        """Every `--flag` the workflow spells inside a block that starts that driver.

        A block is the span from the line naming the driver to the next blank line, which is how the YAML
        wraps a single shell command; the driver's own name appears inside the span, so the tokens are
        taken from the whole span rather than from the line.
        """
        lines = WORKFLOW.read_text(encoding="utf-8").splitlines()
        flags: "set[str]" = set()
        inside = False
        for line in lines:
            if f"drivers/alfworld/{driver}.py" in line:
                inside = True
                flags |= set(re.findall(r"--[a-z][a-z-]+", line))
                continue
            if inside and line.strip() == "":
                inside = False
                continue
            if inside:
                flags |= set(re.findall(r"--[a-z][a-z-]+", line))
        return flags

    @staticmethod
    def declared_inputs() -> "set[str]":
        """The keys under `workflow_dispatch.inputs`, read as text so the check needs no YAML library."""
        lines = WORKFLOW.read_text(encoding="utf-8").splitlines()
        start = next(index for index, line in enumerate(lines) if line.strip() == "workflow_dispatch:")
        declared: "set[str]" = set()
        for line in lines[start + 1:]:
            if line.startswith("  ") and not line.startswith("    "):
                break
            match = re.match(r"^      ([a-z_]+):\s*$", line)
            if match:
                declared.add(match.group(1))
        return declared

    @staticmethod
    def input_defaults() -> "dict[str, str]":
        """Each input's `default:` line, which is the value a dispatch that names nothing receives."""
        lines = WORKFLOW.read_text(encoding="utf-8").splitlines()
        start = next(index for index, line in enumerate(lines) if line.strip() == "workflow_dispatch:")
        defaults: "dict[str, str]" = {}
        current = ""
        for line in lines[start + 1:]:
            if line.startswith("  ") and not line.startswith("    "):
                break
            match = re.match(r"^      ([a-z_]+):\s*$", line)
            if match:
                current = match.group(1)
                continue
            match = re.match(r"^\s+default:\s*'(.*)'\s*$", line)
            if match and current:
                defaults[current] = match.group(1)
        return defaults

    def test_the_workflow_names_every_driver_it_runs(self):
        # A guard against the parser above silently matching nothing: the file has to keep mentioning the
        # drivers for the flags below to mean anything.
        text = WORKFLOW.read_text(encoding="utf-8")
        for name in DRIVERS:
            with self.subTest(driver=name):
                self.assertIn(f"drivers/alfworld/{name}.py", text)

    def test_every_flag_the_workflow_passes_is_one_the_driver_parses(self):
        for name in OPTION_DRIVERS:
            advertised = help_text(name)
            for flag in sorted(self.flags_of(name)):
                with self.subTest(driver=name, flag=flag):
                    self.assertIn(flag, advertised, f"{name}.py does not accept {flag}")

    def test_the_workflow_passes_at_least_one_flag_to_the_arm(self):
        # The reverse guard: a rename in the YAML that this file reads as "no flags" would make the test
        # above vacuous, and the arm's flags are the ones the register varies.
        self.assertIn("--arm", self.flags_of("agent"))

    def test_every_flag_the_arm_step_adds_goes_to_the_control_as_well(self):
        """A flag that is only meaningful for a treatment cannot be added inside the treatment branch.

        The arm step writes one command line for all twelve jobs and appends `--rules` only when the arm is not
        the control. The gate flags belong beside it and were nearly put inside the same conditional, which reads
        as tidier and means the control never receives the flag its own dispatch was sent under — and, when the
        driver refused that flag on the control instead, four control shards died on their first line and the
        treatment was left with nothing in its own dispatch to pair against (the audit record 34.246). Ordering is the whole
        rule: every `args+=(...)` the step makes, other than `--rules`, has to come before the `ARM != none`
        branch, and the driver has to tolerate the flag on the arm that carries no bank.
        """
        lines = WORKFLOW.read_text(encoding="utf-8").splitlines()
        guard = next(index for index, line in enumerate(lines) if 'if [ "${ARM}" != "none" ]' in line)
        gates = [index for index, line in enumerate(lines) if "args+=(--gate" in line]
        # Both gate flags: a rule that matched none of them would pass for the wrong reason.
        self.assertEqual(len(gates), 2, "this rule is about the two gate flags")
        for index in gates:
            with self.subTest(flag=lines[index].strip()):
                self.assertLess(index, guard, "a gate flag added inside the treatment branch never reaches control")
        driver = (HERE / "agent.py").read_text(encoding="utf-8")
        self.assertIn(
            'arguments.arm != "none" and not any(rule_kinds)',
            driver,
            "the kind gate must be inert on the control rather than refused there",
        )


    def test_every_input_the_dispatcher_sends_is_one_the_workflow_declares(self):
        """The 34.232 shape, caught structurally: a key the workflow does not declare is silently dropped.

        `--control-run` was accepted by the dispatcher, put in the payload, and never declared as an input, so
        the dispatch bought a treatment with no control while the command line said it had one. The payload key
        set is finite and the YAML is text, so the check is a set difference rather than a remembered promise.
        """
        declared = self.declared_inputs()
        # Two calls, not one: `payload()` omits an unnamed input by design, so a single command line proves only
        # its own keys — and the key nobody happens to send is exactly the one that goes missing from the YAML.
        # Read from the builder rather than from a hand-written list, which is what makes this a contract.
        sys.path.insert(0, str(ROOT / "scripts"))
        import alf_dispatch as lane  # noqa: E402  (the payload builder, imported here: the comparison is the test)

        named: "set[str]" = set()
        for argv in (
            ["--sweep", "true", "--arms", '["none"]', "--rules", "b.json", "--split", "train",
             "--train", "140", "--chain", "true", "--train-shards", '["0"]', "--train-run-ids", "1",
             "--bank-only", "true", "--distill-kinds", "put", "--top-k", "1", "--gate-share", "0.2",
             "--gate-kind", "true", "--not-before", "01:00"],
            ["--arm", "none", "--games", "134", "--shard", "0/4", "--max-steps", "50",
             "--backbone", "deepseek-v4-pro"],
        ):
            named |= set(lane.payload(lane.parser().parse_args(argv)))
        self.assertGreaterEqual(len(named), 20, "the payload builder stopped emitting the inputs it used to")
        self.assertEqual(sorted(named - declared), [], "the dispatcher sends inputs the workflow cannot receive")

    def test_the_section_and_its_size_are_declared_together(self):
        # A section without its size is a sweep whose twelve jobs drive one number and whose join checks another,
        # and `aggregate.py --expect-split` can only refuse it after the money is spent.
        declared = self.declared_inputs()
        self.assertIn("split", declared)
        self.assertIn("split_games", declared)
        defaults = self.input_defaults()
        # R469: the menu's `split` input names no default any more. Each job supplies its own, so a dispatch that
        # names no section still drives what that job always drove: the held-out section for a sweep or a
        # calibration, and `valid_seen` for the training pass, which is the section the rule bank is grown on.
        self.assertEqual(defaults["split"], "")
        self.assertEqual(defaults["split_games"], "134", "the default size has to be the held-out section's own")
        text = WORKFLOW.read_text(encoding="utf-8")
        self.assertEqual(text.count(":-eval_out_of_distribution}"), 2, "the calibration and the sweep keep held-out")
        self.assertEqual(text.count(":-eval_in_distribution}"), 1, "the training pass keeps valid_seen")


    @staticmethod
    def model_step_blocks() -> "list[list[str]]":
        """Every step block whose shell drives a model pass, which is every block that names `--policy model`."""
        lines = WORKFLOW.read_text(encoding="utf-8").splitlines()
        starts = [index for index, line in enumerate(lines) if line.startswith("      - name:")]
        blocks: "list[list[str]]" = []
        for position, start in enumerate(starts):
            end = starts[position + 1] if position + 1 < len(starts) else len(lines)
            block = lines[start:end]
            if any("drivers/alfworld/agent.py" in line for line in block) and any(
                "--policy model" in line for line in block
            ):
                blocks.append(block)
        return blocks

    def test_every_step_that_drives_a_model_carries_the_dispatched_backbone(self):
        """A backbone dispatch has to reach every pass it pays for, not only the sweep's twelve jobs.

        The training step drives `agent.py` with the default model unless `ALFWORLD_MODEL` is set, so a chained
        dispatch that named `backbone=deepseek-v4-pro` would train the bank on flash and score it on pro while
        every label said the same model. The three steps that drive a model pass are read out of the workflow
        rather than listed here: a fourth pass added without the variable fails on the next build.
        """
        blocks = self.model_step_blocks()
        self.assertGreaterEqual(len(blocks), 3, "this rule is about the calibration, training and sweep steps")
        for block in blocks:
            text = "\n".join(block)
            with self.subTest(step=block[0].strip()):
                self.assertIn(
                    "ALFWORLD_MODEL: ${{ inputs.backbone }}",
                    text,
                    "a pass that does not read inputs.backbone buys the default model under a backbone label",
                )
                self.assertIn("names a provider prefix", text, "the pass has to refuse a prefixed backbone too")

    def test_only_the_packs_arm_is_handed_the_packs_fixture(self):
        """Run 51834119653 lost four retrieved shards before the first call.

        The sweep handed `--packs` to every treatment arm and `agent.py` refused a fixture an arm that selects
        its own entries would ignore. The rule is structural, so the next dispatch cannot reintroduce the
        unconditional pass: every line that appends `--packs` does so only when `ARM` is the packs arm.
        """
        lines = WORKFLOW.read_text(encoding="utf-8").splitlines()
        appends = [line for line in lines if "--packs" in line and "args+=(--packs" in line]
        self.assertGreaterEqual(len(appends), 2, "this rule is about the calibration and sweep steps")
        for line in appends:
            with self.subTest(line=line.strip()):
                self.assertIn('"${ARM}" = "packs"', line, "the fixture reached an arm that does not replay it")


    def test_slices_downloaded_from_several_prior_runs_keep_their_run_id(self):
        """A union of passes is only a union if each run's shard keeps a distinct file name.

        `train_run_ids` accepts a comma-separated list, but every run names its slices `train-0.json`
        through `train-3.json`, so copying them into one directory flattened two passes of the same 140
        games onto four files and the second run silently replaced the first. This runs the step's own
        shell script against a stand-in `gh` and counts what lands in `slices/`.
        """
        import json
        import os
        import tempfile
        import yaml

        workflow = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))
        step = next(
            item
            for item in workflow["jobs"]["distill-bank"]["steps"]
            if item.get("name") == "Fetch the slices an earlier dispatch already paid for"
        )
        with tempfile.TemporaryDirectory() as tmp:
            fake = Path(tmp) / "bin" / "gh"
            fake.parent.mkdir()
            fake.write_text(
                "#!/bin/sh\n"
                "run=\"$2\"; name=\"\"; dir=\"\"\n"
                "shift 2\n"
                "while [ $# -gt 0 ]; do\n"
                "  case \"$1\" in\n"
                "    --name) name=\"$2\"; shift 2 ;;\n"
                "    --dir) dir=\"$2\"; shift 2 ;;\n"
                "    *) shift ;;\n"
                "  esac\n"
                "done\n"
                "mkdir -p \"$dir\"\n"
                "shard=${name#alfworld-train-}\n"
                "printf '{\"episodes\":[{\"gamefile\":\"run%s-shard%s-a\",\"won\":true},"
                "{\"gamefile\":\"run%s-shard%s-b\",\"won\":true}]}' "
                "\"$run\" \"$shard\" \"$run\" \"$shard\" > \"$dir/train-${shard}.json\"\n",
                encoding="utf-8",
            )
            fake.chmod(0o755)
            runner = Path(tmp) / "step.sh"
            runner.write_text(step["run"], encoding="utf-8")
            environment = {
                "PATH": f"{fake.parent}:{os.environ.get('PATH', '')}",
                "RUNNER_TEMP": str(Path(tmp) / "rt"),
                "PRIOR_RUNS": "111,222",
                "GITHUB_REPOSITORY": "AgentiX-E/microglia",
                "GH_TOKEN": "stand-in",
            }
            completed = subprocess.run(
                ["bash", str(runner)], env=environment, capture_output=True, text=True, timeout=30
            )
            self.assertEqual(completed.returncode, 0, completed.stderr or completed.stdout)
            slices = sorted((Path(tmp) / "rt" / "slices").glob("train-*.json"))
            games = {
                episode["gamefile"]
                for path in slices
                for episode in json.loads(path.read_text(encoding="utf-8"))["episodes"]
            }
            self.assertEqual(len(slices), 8, "two runs times four shards is eight slices, not four overwritten")
            self.assertEqual(len(games), 8, "a union that kept one run's shard has lost the other pass")
            self.assertIn("train-111-0.json", {path.name for path in slices})
            self.assertIn("train-222-3.json", {path.name for path in slices})


class SuiteTest(unittest.TestCase):
    def test_every_suite_here_is_a_suite_the_ci_runs(self):
        declared = set(re.findall(r"for suite in ([^;]+);", CI.read_text(encoding="utf-8"))[0].split())
        present = {path.stem for path in HERE.glob("test_*.py")}
        self.assertEqual(present - declared, set(), "these suites exist and the CI never runs them")
        self.assertEqual(declared - present, set(), "the CI runs suites that are no longer here")

    def test_the_ci_pins_the_interpreter_the_lane_runs(self):
        # The step exists because a suite that passes on 3.12 and fails on 3.10 is the drift it catches; a step
        # that stopped pinning would keep passing while testing a different interpreter than the lane's floor.
        self.assertIn("python-version: '3.10'", CI.read_text(encoding="utf-8"))

    def test_every_suite_that_imports_a_sibling_module_puts_its_own_directory_on_the_path(self):
        """The local-pass/CI-fail shape that no API check can see.

        `python3 scripts/x.py` puts the script's own directory on `sys.path`. Python 3.11's `runpy.run_path` does
        the same for `coverage run scripts/x.py`, and 3.10's does not — so `scripts/test_alf_dispatch.py` ran on
        the development interpreter and raised `ModuleNotFoundError: No module named 'alf_dispatch'` on the runner,
        in the step that exists to catch exactly this. The rule is structural and version-independent: a suite
        that imports a module sitting beside it must say where that module is.
        """
        directories = (HERE, HERE.parent.parent.parent / "scripts")
        checked = 0
        for directory in directories:
            siblings = {path.stem for path in directory.glob("*.py")}
            for suite in sorted(directory.glob("test_*.py")):
                source = suite.read_text(encoding="utf-8")
                imported = set(re.findall(r"^(?:import|from)\s+([a-z_][a-z0-9_]*)", source, re.MULTILINE))
                if not (imported & siblings - {suite.stem}):
                    continue
                checked += 1
                with self.subTest(suite=str(suite.relative_to(directory.parent.parent))):
                    self.assertIn("sys.path.insert", source, f"{suite.name} imports a sibling module by bare name")
        # A rule that matched no file would pass for the wrong reason, which is how a structural test rots.
        self.assertGreaterEqual(checked, 7)


if __name__ == "__main__":
    unittest.main(verbosity=2)
