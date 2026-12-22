/**
 * The two agent-execution lanes, expressed through the five-method lane contract.
 *
 * P0's last two missing adapters are the lanes where the model acts rather than recalls or
 * judges: SWE-bench Pro V2 and tau2 interactive. Both official evaluators need a live
 * environment, so this module ports what can be deterministic offline — the official row
 * shapes, the prompt with the memory pack, a reply protocol, and a structural pre-check that
 * is never presented as the official reward.
 *
 * - **SWE-bench Pro V2** (`scaleapi/SWE-bench_Pro-os`, `v2/tasks/instance_*`): each task has an
 *   `instruction.md` problem statement, a `task.toml` descriptor and a `tests/config.json` with
 *   `fail_to_pass` / `pass_to_pass`. The adapter reads those three files per instance, refuses a
 *   malformed config, and checks that a reply is a unified diff with at least one hunk (the
 *   official check runs the container tests; the structural check is only the pre-check).
 * - **tau2 interactive** (`sierra-research/tau2-bench`, `data/tau2/domains/airline/tasks.json`):
 *   each task carries a `user_scenario` and `evaluation_criteria` (required tool actions,
 *   `nl_assertions`, `reward_basis`). The adapter asks for one step per line (`CALL <name>` or
 *   `COMMUNICATE <message>`), parses that text, and checks the deterministic action order; the
 *   official reward also runs the environment database and a judge on the assertions.
 *
 * ## What this module refuses to claim
 *
 * No container, simulator, model, embedding or network is called. The committed samples are real
 * public excerpts (3 SWE-bench Pro instances, 4 airline tasks), not the full splits. No pass rate
 * or reward is claimed offline.
 */
import { createHash } from 'node:crypto';
import type { LaneAdapter } from '@agentix-e/microglia/protocol';
import { assertNoDownstreamDomainWords } from './domain-guard.js';

export const AGENT_LANE_SCHEMA = 'microglia.agent-lane-adapters/1';
export const AGENT_LANE_METRIC = 'agent-lane-adapters@official-readers/1';
export const SWE_BENCH_PRO_LANE = 'swe-bench-pro-v2';
export const TAU2_LANE = 'tau2-interactive';

export type AgentLanePack = {
  readonly rendered: string;
  readonly ids: readonly string[];
};

export type SweBenchProTask = {
  readonly id: string;
  readonly benchmark: typeof SWE_BENCH_PRO_LANE;
  readonly repo: string;
  readonly instruction: string;
  readonly failToPass: readonly string[];
  readonly passToPass: readonly string[];
};

export type Tau2Task = {
  readonly id: string;
  readonly benchmark: typeof TAU2_LANE;
  readonly domain: string;
  readonly instruction: string;
  readonly reasonForCall?: string;
  readonly actions: readonly string[];
  readonly nlAssertions: readonly string[];
  readonly rewardBasis: readonly string[];
};

export type SweBenchProCandidate = {
  readonly patch: string;
};

export type Tau2Candidate = {
  readonly text: string;
};

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new RangeError(`${label}: expected object`);
  }
  return value as Record<string, unknown>;
}

function requireArray(value: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new RangeError(`${label}: expected array`);
  return value;
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new RangeError(`${label}: expected non-empty string`);
  }
  return value;
}

function requireStringArray(value: unknown, label: string): readonly string[] {
  return requireArray(value, label).map((entry, index) => requireString(entry, `${label}[${String(index)}]`));
}

/** `tests/config.json` stores its test lists as JSON-encoded strings; an already decoded array is accepted. */
function requireTestList(value: unknown, label: string): readonly string[] {
  if (typeof value !== 'string') return requireStringArray(value, label);
  let decoded: unknown;
  try {
    decoded = JSON.parse(value) as unknown;
  } catch {
    decoded = decodeQuotedList(value, label);
  }
  return requireStringArray(decoded, label);
}

/** Some instances store a Python-style single-quoted list; quoted segments are decoded directly. */
function decodeQuotedList(value: string, label: string): unknown {
  const trimmed = value.trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) throw new RangeError(`${label}: not a list`);
  const inner = trimmed.slice(1, trimmed.length - 1);
  const entries: string[] = [];
  for (const match of inner.matchAll(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g)) {
    entries.push(match[0].slice(1, -1).replace(/\\(.)/g, '$1'));
  }
  if (entries.length === 0) throw new RangeError(`${label}: not a list`);
  return entries;
}

/** `instance_<org>__<repo>-<hash>-v<tag>` maps to `<org>/<repo>`; anything else is kept whole. */
function instanceRepo(id: string): string {
  const withoutPrefix = id.startsWith('instance_') ? id.slice('instance_'.length) : id;
  const halves = withoutPrefix.split('__');
  if (halves.length !== 2) return id;
  return `${halves[0]!}/${halves[1]!.replace(/-[0-9a-f]{40}(?:-v[^-]+)?$/, '')}`;
}

/**
 * SWE-bench Pro V2 instances in canonical instance-id order.
 *
 * Each fixture entry bundles the three official files read for one instance. A config without
 * both test lists, or a row without its instruction or descriptor, is refused: a task with no
 * `fail_to_pass` cannot be scored later in a container.
 */
export function sweBenchProTasks(document: unknown): readonly SweBenchProTask[] {
  const entries = requireArray(document, 'swe-bench-pro-v2');
  const seen = new Set<string>();
  const tasks: SweBenchProTask[] = [];
  for (const entry of entries) {
    const row = requireRecord(entry, 'swe-bench-pro-v2 row');
    const id = requireString(row['instance_id'], 'swe-bench-pro-v2 instance_id');
    if (seen.has(id)) throw new RangeError(`swe-bench-pro-v2 duplicate instance_id: ${id}`);
    seen.add(id);
    const config = requireRecord(row['tests_config'], `swe-bench-pro-v2 ${id} tests_config`);
    const instruction = requireString(row['instruction'], `swe-bench-pro-v2 ${id} instruction`);
    requireString(row['task_toml'], `swe-bench-pro-v2 ${id} task_toml`);
    tasks.push({
      id,
      benchmark: SWE_BENCH_PRO_LANE,
      repo: instanceRepo(id),
      instruction,
      failToPass: requireTestList(config['fail_to_pass'], `swe-bench-pro-v2 ${id} fail_to_pass`),
      passToPass: requireTestList(config['pass_to_pass'], `swe-bench-pro-v2 ${id} pass_to_pass`),
    });
  }
  tasks.sort((left, right) => (left.id < right.id ? -1 : 1));
  return tasks;
}

/**
 * tau2 interactive tasks in canonical id order.
 *
 * The official task id is a string; `user_scenario.instructions` carries the domain and the
 * user instructions, and `evaluation_criteria` carries the required tool actions, the natural
 * language assertions and the reward basis. `reason_for_call` is optional in the release and is
 * kept when present.
 */
export function tau2InteractiveTasks(document: unknown): readonly Tau2Task[] {
  const entries = requireArray(document, 'tau2-interactive');
  const seen = new Set<string>();
  const tasks: Tau2Task[] = [];
  for (const entry of entries) {
    const row = requireRecord(entry, 'tau2-interactive row');
    const rawId = requireString(row['id'], 'tau2-interactive id');
    const scenario = requireRecord(row['user_scenario'], `tau2-interactive ${rawId} user_scenario`);
    const instructions = requireRecord(scenario['instructions'], `tau2-interactive ${rawId} instructions`);
    const domain = requireString(instructions['domain'], `tau2-interactive ${rawId} domain`);
    const id = `${TAU2_LANE}:${domain}:${rawId}`;
    if (seen.has(id)) throw new RangeError(`tau2-interactive duplicate id: ${id}`);
    seen.add(id);
    const rawReason = instructions['reason_for_call'];
    const reasonForCall = rawReason === undefined || rawReason === null ? undefined : requireString(rawReason, `tau2-interactive ${rawId} reason_for_call`);
    const criteria = requireRecord(row['evaluation_criteria'], `tau2-interactive ${rawId} evaluation_criteria`);
    const actions = requireArray(criteria['actions'], `tau2-interactive ${rawId} actions`).map((action, index) => {
      const record = requireRecord(action, `tau2-interactive ${rawId} actions[${String(index)}]`);
      return requireString(record['name'], `tau2-interactive ${rawId} actions[${String(index)}].name`);
    });
    const task: Tau2Task = {
      id,
      benchmark: TAU2_LANE,
      domain,
      instruction: requireString(instructions['task_instructions'], `tau2-interactive ${rawId} task_instructions`),
      actions,
      nlAssertions: requireStringArray(criteria['nl_assertions'], `tau2-interactive ${rawId} nl_assertions`),
      rewardBasis: requireStringArray(criteria['reward_basis'], `tau2-interactive ${rawId} reward_basis`),
    };
    tasks.push(reasonForCall === undefined ? task : { ...task, reasonForCall });
  }
  tasks.sort((left, right) => (left.id < right.id ? -1 : 1));
  return tasks;
}

function renderPack(pack: AgentLanePack): string[] {
  return pack.rendered.trim() === '' ? [] : ['', 'Memory notes:', pack.rendered.trim()];
}

/** SWE-bench Pro V2 prompt: the official problem statement, the pack, and a patch-only reply. */
export function renderSweBenchProPrompt(task: SweBenchProTask, pack: AgentLanePack): string {
  const lines = [
    'You are a software engineer fixing a bug in a repository. Read the problem statement, then produce a single unified diff patch that resolves it.',
    ...renderPack(pack),
    '',
    '# Problem statement:',
    task.instruction,
    '',
    'Respond with the unified diff patch and nothing else.',
  ];
  return lines.join('\n');
}

/** tau2 interactive prompt: the user's instruction, the pack, and the one-step-per-line protocol. */
export function renderTau2InteractivePrompt(task: Tau2Task, pack: AgentLanePack): string {
  const lines = [
    `You are the customer service agent for the ${task.domain} domain.`,
    ...renderPack(pack),
    '',
    'The user says:',
    task.instruction,
    ...(task.reasonForCall === undefined ? [] : ['', `Reason for the call: ${task.reasonForCall}`]),
    '',
    'Reply with one step per line: "CALL <tool_name>" for a tool call, or "COMMUNICATE <message>" to answer the user. Name tools exactly.',
  ];
  return lines.join('\n');
}

/** A blank patch carries no answer; every other reply is trimmed and scored structurally. */
export function parseSweBenchProCandidate(raw: string): SweBenchProCandidate | undefined {
  const text = raw.trim();
  return text === '' ? undefined : { patch: text };
}

/** A blank step list carries no answer; the text is kept for the deterministic action check. */
export function parseTau2Candidate(raw: string): Tau2Candidate | undefined {
  const text = raw.trim();
  return text === '' ? undefined : { text };
}

/**
 * Whether a reply looks like a unified diff with at least one hunk.
 *
 * The official SWE-bench Pro check applies the patch and runs `fail_to_pass` / `pass_to_pass`
 * inside the task container. Offline, the most a pure function may say is that the reply has the
 * shape of a patch: a `diff --git` file header, old and new file lines, and a hunk header.
 */
export function sweBenchProStructuralCheck(candidate: SweBenchProCandidate): boolean {
  const patch = candidate.patch;
  if (!patch.includes('diff --git ')) return false;
  if (!patch.includes('\n--- ')) return false;
  if (!patch.includes('\n+++ ')) return false;
  return /@@ -\d+,\d+ \+\d+,\d+ @@/.test(patch);
}

/**
 * Whether a reply performs every required tool action in order.
 *
 * When the task requires no tool action (a pure policy/communication task), any explicit
 * `COMMUNICATE` step counts as structurally complete. Natural language assertions and database
 * state are the official evaluator's job and are not judged here.
 */
export function tau2StructuralCheck(task: Tau2Task, candidate: Tau2Candidate): boolean {
  const lines = candidate.text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  let position = -1;
  for (const action of task.actions) {
    const token = `CALL ${action}`;
    let at = -1;
    for (let index = position + 1; index < lines.length; index += 1) {
      if (lines[index] === token) {
        at = index;
        break;
      }
    }
    if (at < 0) return false;
    position = at;
  }
  if (task.actions.length > 0) return true;
  return lines.some((line) => line.startsWith('COMMUNICATE '));
}

export function sweBenchProStrata(task: SweBenchProTask): readonly string[] {
  return [`benchmark:${task.benchmark}`, `repo:${task.repo}`];
}

export function tau2Strata(task: Tau2Task): readonly string[] {
  return [`benchmark:${task.benchmark}`, `domain:${task.domain}`, `actions:${String(task.actions.length)}`];
}

export function createSweBenchProAdapter(
  corpus: readonly SweBenchProTask[],
): LaneAdapter<SweBenchProTask, SweBenchProCandidate, AgentLanePack> {
  return {
    load: async () => corpus,
    prompt: renderSweBenchProPrompt,
    parse: parseSweBenchProCandidate,
    score: async (_task, candidate) => sweBenchProStructuralCheck(candidate),
    strata: sweBenchProStrata,
  };
}

export function createTau2Adapter(corpus: readonly Tau2Task[]): LaneAdapter<Tau2Task, Tau2Candidate, AgentLanePack> {
  return {
    load: async () => corpus,
    prompt: renderTau2InteractivePrompt,
    parse: parseTau2Candidate,
    score: async (task, candidate) => tau2StructuralCheck(task, candidate),
    strata: tau2Strata,
  };
}

export type AgentLaneReadback = {
  readonly schema: typeof AGENT_LANE_SCHEMA;
  readonly metric: typeof AGENT_LANE_METRIC;
  readonly source: {
    readonly sweBenchPro: { readonly file: string; readonly bytes: number; readonly sha256: string };
    readonly tau2: { readonly file: string; readonly bytes: number; readonly sha256: string };
  };
  readonly reading: {
    readonly sweBenchPro: {
      readonly tasks: number;
      readonly repos: number;
      readonly failToPass: number;
      readonly passToPass: number;
    };
    readonly tau2: { readonly tasks: number; readonly domains: number; readonly withActions: number; readonly assertions: number };
    readonly scoring: { readonly sweGold: number; readonly sweWrong: number; readonly tauGold: number; readonly tauWrong: number };
    readonly contract: { readonly methods: number; readonly orderStable: boolean; readonly promptsChecked: number; readonly promptFailures: number };
  };
  readonly verdicts: {
    readonly sweBenchReads: boolean;
    readonly sweBenchOrderStable: boolean;
    readonly sweBenchGoldScores: boolean;
    readonly sweBenchWrongRejected: boolean;
    readonly tau2Reads: boolean;
    readonly tau2OrderStable: boolean;
    readonly tau2GoldScores: boolean;
    readonly tau2WrongRejected: boolean;
    readonly tau2AssertionCount: boolean;
    readonly promptDeterminismHolds: boolean;
    readonly replyParsingHolds: boolean;
    readonly protocolContractComplete: boolean;
    readonly sweBenchRepoCoverage: boolean;
  };
  readonly replicationVerified: boolean;
  readonly limitations: readonly string[];
};

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function parseFixtureText(text: string, label: string): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new RangeError(`${label}: not JSON`);
  }
  return parsed;
}

function tau2Gold(task: Tau2Task): Tau2Candidate {
  const steps = task.actions.map((action) => `CALL ${action}`);
  if (steps.length === 0) steps.push('COMMUNICATE I can help with that.');
  return { text: steps.join('\n') };
}

function tau2Wrong(task: Tau2Task): Tau2Candidate {
  return { text: task.actions.length === 0 ? 'I do not know.' : 'COMMUNICATE wrong step' };
}

const VALID_PATCH = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,1 +1,1 @@\n-x\n+y\n';

/** The deterministic contract readback over the committed samples. */
export function buildAgentLaneReadback(sweBenchText: string, tau2Text: string): AgentLaneReadback {
  assertNoDownstreamDomainWords(sweBenchText, 'swe-bench-pro fixture');
  assertNoDownstreamDomainWords(tau2Text, 'tau2 fixture');
  const sweEntries = requireArray(parseFixtureText(sweBenchText, 'swe-bench-pro fixture'), 'swe-bench-pro fixture');
  const tauEntries = requireArray(parseFixtureText(tau2Text, 'tau2 fixture'), 'tau2 fixture');
  const sweBench = sweBenchProTasks(sweEntries);
  const tau2 = tau2InteractiveTasks(tauEntries);
  if (sweBench.length === 0) throw new RangeError('swe-bench-pro fixture: expected at least one task');
  if (tau2.length === 0) throw new RangeError('tau2 fixture: expected at least one task');

  const sweOrderStable =
    JSON.stringify(sweBenchProTasks([...sweEntries].reverse()).map((task) => task.id)) ===
    JSON.stringify(sweBench.map((task) => task.id));
  const tauOrderStable =
    JSON.stringify(tau2InteractiveTasks([...tauEntries].reverse()).map((task) => task.id)) ===
    JSON.stringify(tau2.map((task) => task.id));

  const pack: AgentLanePack = { rendered: 'Rule: confirm the exact identifier before acting.', ids: ['a1'] };
  let promptsChecked = 0;
  let promptFailures = 0;
  for (const task of sweBench) {
    const empty = renderSweBenchProPrompt(task, { rendered: '', ids: [] });
    const repeated = renderSweBenchProPrompt(task, { rendered: '', ids: [] });
    const packed = renderSweBenchProPrompt(task, pack);
    promptsChecked += 1;
    promptFailures += Number(empty !== repeated);
    promptFailures += Number(empty.includes('Memory notes:'));
    promptFailures += Number(packed.indexOf(pack.rendered) < 0);
    promptFailures += Number(packed.indexOf(pack.rendered) > packed.indexOf('# Problem statement:'));
    promptFailures += Number(!empty.includes(task.instruction));
  }
  for (const task of tau2) {
    const empty = renderTau2InteractivePrompt(task, { rendered: '', ids: [] });
    const repeated = renderTau2InteractivePrompt(task, { rendered: '', ids: [] });
    const packed = renderTau2InteractivePrompt(task, pack);
    promptsChecked += 1;
    promptFailures += Number(empty !== repeated);
    promptFailures += Number(empty.includes('Memory notes:'));
    promptFailures += Number(packed.indexOf(pack.rendered) < 0);
    promptFailures += Number(packed.indexOf(pack.rendered) > packed.indexOf('The user says:'));
    promptFailures += Number(!empty.includes(task.instruction));
  }

  let sweGold = 0;
  let sweWrong = 0;
  for (let index = 0; index < sweBench.length; index += 1) {
    sweGold += Number(sweBenchProStructuralCheck({ patch: VALID_PATCH }));
    sweWrong += Number(sweBenchProStructuralCheck({ patch: `not a patch ${String(index)}` }));
  }
  let tauGold = 0;
  let tauWrong = 0;
  for (const task of tau2) {
    tauGold += Number(tau2StructuralCheck(task, tau2Gold(task)));
    tauWrong += Number(tau2StructuralCheck(task, tau2Wrong(task)));
  }

  const parsedSwe = [parseSweBenchProCandidate('   '), parseSweBenchProCandidate(' diff '), parseTau2Candidate(' '), parseTau2Candidate(' CALL x ')];
  const replyParsingHolds =
    JSON.stringify(parsedSwe) === JSON.stringify([undefined, { patch: 'diff' }, undefined, { text: 'CALL x' }]);

  const sweAdapter = createSweBenchProAdapter(sweBench);
  const tauAdapter = createTau2Adapter(tau2);
  const methodNames = ['load', 'parse', 'prompt', 'score', 'strata'] as const;
  let methods = 0;
  for (const name of methodNames) {
    methods += Number(typeof sweAdapter[name] === 'function');
    methods += Number(typeof tauAdapter[name] === 'function');
  }

  const sweRepos = new Set(sweBench.map((task) => task.repo)).size;
  const failToPass = sweBench.reduce((sum, task) => sum + task.failToPass.length, 0);
  const passToPass = sweBench.reduce((sum, task) => sum + task.passToPass.length, 0);
  const tauDomains = new Set(tau2.map((task) => task.domain)).size;
  const withActions = tau2.filter((task) => task.actions.length > 0).length;
  const assertions = tau2.reduce((sum, task) => sum + task.nlAssertions.length, 0);

  const verdicts = {
    sweBenchReads: JSON.stringify([sweBench.length, sweRepos, failToPass, passToPass]) === JSON.stringify([3, 3, 118, 403]),
    sweBenchOrderStable: sweOrderStable,
    sweBenchGoldScores: sweGold === sweBench.length,
    sweBenchWrongRejected: sweWrong === 0,
    tau2Reads: JSON.stringify([tau2.length, tauDomains, withActions]) === JSON.stringify([4, 1, 3]),
    tau2OrderStable: tauOrderStable,
    tau2GoldScores: tauGold === tau2.length,
    tau2WrongRejected: tauWrong === 0,
    tau2AssertionCount: assertions === 8,
    promptDeterminismHolds: promptFailures === 0,
    replyParsingHolds,
    protocolContractComplete: methods === methodNames.length * 2,
    sweBenchRepoCoverage: sweRepos === 3,
  };
  const verdictValues = Object.values(verdicts);
  const allVerdictsHold = verdictValues.filter((value) => value).length === verdictValues.length;
  return {
    schema: AGENT_LANE_SCHEMA,
    metric: AGENT_LANE_METRIC,
    source: {
      sweBenchPro: {
        file: 'eval/fixtures/lanes/swebench-pro-v2-sample.json',
        bytes: Buffer.byteLength(sweBenchText, 'utf8'),
        sha256: sha256Hex(sweBenchText),
      },
      tau2: {
        file: 'eval/fixtures/lanes/tau2-interactive-sample.json',
        bytes: Buffer.byteLength(tau2Text, 'utf8'),
        sha256: sha256Hex(tau2Text),
      },
    },
    reading: {
      sweBenchPro: { tasks: sweBench.length, repos: sweRepos, failToPass, passToPass },
      tau2: { tasks: tau2.length, domains: tauDomains, withActions, assertions },
      scoring: { sweGold, sweWrong, tauGold, tauWrong },
      contract: { methods, orderStable: sweOrderStable && tauOrderStable, promptsChecked, promptFailures },
    },
    verdicts,
    replicationVerified: allVerdictsHold,
    limitations: [
      'The committed samples are real public excerpts, not the full splits: 3 SWE-bench Pro V2 instances and 4 tau2 airline tasks.',
      'SWE-bench Pro V2 scoring is a unified-diff structural pre-check; the official check applies the patch and runs fail_to_pass and pass_to_pass in the task container.',
      'tau2 scoring checks required tool actions in order under the adapter reply protocol; the official reward also verifies database state and natural language assertions.',
      'No container, simulator, model, embedding or network is called, and no pass rate or reward is claimed.',
      'The official datasets are not redistributed in full; only the committed fixture files are read.',
    ],
  };
}

/** One output line per reading, followed by every verdict and the replication footer. */
export function agentLaneReadbackLines(record: AgentLaneReadback): string[] {
  const lines = [
    `metric: ${record.metric}`,
    `source: swebench=${record.source.sweBenchPro.sha256}/${String(record.source.sweBenchPro.bytes)} tau2=${record.source.tau2.sha256}/${String(record.source.tau2.bytes)}`,
    `swe-bench-pro-v2: tasks=${String(record.reading.sweBenchPro.tasks)} repos=${String(record.reading.sweBenchPro.repos)} failToPass=${String(record.reading.sweBenchPro.failToPass)} passToPass=${String(record.reading.sweBenchPro.passToPass)}`,
    `tau2: tasks=${String(record.reading.tau2.tasks)} domains=${String(record.reading.tau2.domains)} withActions=${String(record.reading.tau2.withActions)} assertions=${String(record.reading.tau2.assertions)}`,
    `scoring: sweGold=${String(record.reading.scoring.sweGold)} sweWrong=${String(record.reading.scoring.sweWrong)} tauGold=${String(record.reading.scoring.tauGold)} tauWrong=${String(record.reading.scoring.tauWrong)}`,
    `contract: methods=${String(record.reading.contract.methods)} orderStable=${String(record.reading.contract.orderStable)} promptsChecked=${String(record.reading.contract.promptsChecked)} promptFailures=${String(record.reading.contract.promptFailures)}`,
  ];
  for (const [key, value] of Object.entries(record.verdicts)) lines.push(`verdict ${key}: ${String(value)}`);
  lines.push(`replication verified: ${String(record.replicationVerified)}`);
  return lines;
}
