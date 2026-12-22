import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AGENT_LANE_METRIC,
  AGENT_LANE_SCHEMA,
  SWE_BENCH_PRO_LANE,
  TAU2_LANE,
  agentLaneReadbackLines,
  buildAgentLaneReadback,
  createSweBenchProAdapter,
  createTau2Adapter,
  parseSweBenchProCandidate,
  parseTau2Candidate,
  renderSweBenchProPrompt,
  renderTau2InteractivePrompt,
  sweBenchProStrata,
  sweBenchProStructuralCheck,
  sweBenchProTasks,
  tau2InteractiveTasks,
  tau2Strata,
  tau2StructuralCheck,
  type SweBenchProTask,
  type Tau2Task,
} from '../agent-lane-adapters.js';

const read = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`../../../../../eval/fixtures/lanes/${name}`, import.meta.url)), 'utf8');

const sweText = read('swebench-pro-v2-sample.json');
const tauText = read('tau2-interactive-sample.json');
const sweRows = JSON.parse(sweText) as Record<string, unknown>[];
const tauRows = JSON.parse(tauText) as Record<string, unknown>[];
const sweBench = sweBenchProTasks(sweRows);
const tau2 = tau2InteractiveTasks(tauRows);
const emptyPack = { rendered: '', ids: [] } as const;
const notePack = { rendered: 'Rule: confirm the identifier first.', ids: ['p1'] } as const;

const sweRow = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  instance_id: 'instance_org__repo-abc-v1',
  instruction: 'Fix the bug.',
  task_toml: 'schema_version = "1.4"',
  tests_config: { fail_to_pass: '["t1"]', pass_to_pass: '[]' },
  ...overrides,
});

const tauRow = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: '7',
  user_scenario: { instructions: { domain: 'airline', task_instructions: 'Help me.', reason_for_call: 'A flight.' } },
  evaluation_criteria: {
    actions: [{ name: 'get_user_details' }],
    nl_assertions: ['Agent helps.'],
    reward_basis: ['DB'],
  },
  ...overrides,
});

describe('swe-bench-pro-v2 loader', () => {
  it('reads the three committed instances in instance-id order', () => {
    expect(sweBench).toHaveLength(3);
    expect(new Set(sweBench.map((task) => task.repo))).toEqual(new Set(['NodeBB/NodeBB', 'ansible/ansible', 'element-hq/element-web']));
    expect(sweBench.map((task) => task.id)).toEqual([...sweBench.map((task) => task.id)].sort());
    expect(sweBench.every((task) => task.benchmark === SWE_BENCH_PRO_LANE)).toBe(true);
    expect(sweBench.reduce((sum, task) => sum + task.failToPass.length, 0)).toBe(118);
    expect(sweBench.reduce((sum, task) => sum + task.passToPass.length, 0)).toBe(403);
  });

  it('decodes JSON-encoded and Python-quoted test lists', () => {
    const tasks = sweBenchProTasks([
      sweRow({ tests_config: { fail_to_pass: "['a', \"b\"]", pass_to_pass: '[]' } }),
      sweRow({ instance_id: 'instance_o__r-1', tests_config: { fail_to_pass: ['x'], pass_to_pass: [] } }),
      sweRow({ instance_id: 'o__r-2', tests_config: { fail_to_pass: ['x'], pass_to_pass: [] } }),
      sweRow({ instance_id: 'plain-id', tests_config: { fail_to_pass: ['x'], pass_to_pass: [] } }),
    ]);
    const first = tasks.find((task) => task.id === 'instance_org__repo-abc-v1')!;
    expect(first.failToPass).toEqual(['a', 'b']);
    expect(first.repo).toBe('org/repo-abc-v1');
    expect(tasks.find((task) => task.id === 'plain-id')!.repo).toBe('plain-id');
    expect(tasks.find((task) => task.id === 'o__r-2')!.repo).toBe('o/r-2');
  });

  it('reverses input without changing task order', () => {
    expect(sweBenchProTasks([...sweRows].reverse()).map((task) => task.id)).toEqual(sweBench.map((task) => task.id));
  });

  it.each([
    ['document is not an array', {}],
    ['row is not an object', [5]],
    ['instance_id is missing', [sweRow({ instance_id: undefined })]],
    ['instance_id is blank', [sweRow({ instance_id: ' ' })]],
    ['instruction is missing', [sweRow({ instruction: undefined })]],
    ['task_toml is missing', [sweRow({ task_toml: undefined })]],
    ['tests_config is missing', [sweRow({ tests_config: undefined })]],
    ['fail_to_pass is not a list', [sweRow({ tests_config: { fail_to_pass: '{}', pass_to_pass: '[]' } })]],
    ['fail_to_pass is an unquoted string', [sweRow({ tests_config: { fail_to_pass: 'test_one', pass_to_pass: '[]' } })]],
    ['fail_to_pass is a bracketed bare word', [sweRow({ tests_config: { fail_to_pass: '[test_one]', pass_to_pass: '[]' } })]],
    ['fail_to_pass is not JSON nor a list', [sweRow({ tests_config: { fail_to_pass: 'not json', pass_to_pass: '[]' } })]],
    ['fail_to_pass opens a bracket without closing it', [sweRow({ tests_config: { fail_to_pass: '[test_one', pass_to_pass: '[]' } })]],
    ['fail_to_pass is a JSON object', [sweRow({ tests_config: { fail_to_pass: '{}', pass_to_pass: '[]' } })]],
    ['pass_to_pass holds a blank entry', [sweRow({ tests_config: { fail_to_pass: '["a"]', pass_to_pass: [' '] } })]],
    ['pass_to_pass is not an array', [sweRow({ tests_config: { fail_to_pass: '["a"]', pass_to_pass: 7 } })]],
  ])('refuses malformed input: %s', (_label, document) => {
    expect(() => sweBenchProTasks(document)).toThrow(RangeError);
  });

  it('refuses a duplicate instance id', () => {
    const row = sweRow();
    expect(() => sweBenchProTasks([row, { ...row }])).toThrow('duplicate instance_id');
  });
});

describe('tau2-interactive loader', () => {
  it('reads four airline tasks with their criteria', () => {
    expect(tau2).toHaveLength(4);
    expect(tau2.every((task) => task.benchmark === TAU2_LANE && task.domain === 'airline')).toBe(true);
    expect(tau2.some((task) => task.actions.length === 0)).toBe(true);
    expect(tau2.some((task) => task.actions.length > 0)).toBe(true);
    expect(tau2.reduce((sum, task) => sum + task.nlAssertions.length, 0)).toBe(8);
    expect(tau2[0]!.id).toBe('tau2-interactive:airline:0');
  });

  it('keeps reason_for_call only when present and non-null', () => {
    const noReason = tauRow({
      user_scenario: { instructions: { domain: 'airline', task_instructions: 'Help.', reason_for_call: undefined } },
    });
    const nullReason = tauRow({
      id: '8',
      user_scenario: { instructions: { domain: 'airline', task_instructions: 'Help.', reason_for_call: null } },
    });
    const tasks = tau2InteractiveTasks([noReason, nullReason]);
    expect(tasks.every((task) => task.reasonForCall === undefined)).toBe(true);
    expect(tau2.every((task) => task.reasonForCall !== undefined)).toBe(true);
  });

  it('reverses input without changing task order', () => {
    expect(tau2InteractiveTasks([...tauRows].reverse()).map((task) => task.id)).toEqual(tau2.map((task) => task.id));
  });

  it.each([
    ['document is not an array', 'nope'],
    ['row is not an object', [1]],
    ['id is missing', [tauRow({ id: undefined })]],
    ['user_scenario is missing', [tauRow({ user_scenario: undefined })]],
    ['instructions is missing', [tauRow({ user_scenario: {} })]],
    ['domain is missing', [tauRow({ user_scenario: { instructions: { task_instructions: 'x' } } })]],
    ['task_instructions is missing', [tauRow({ user_scenario: { instructions: { domain: 'airline' } } })]],
    ['reason_for_call is a number', [tauRow({ user_scenario: { instructions: { domain: 'airline', task_instructions: 'x', reason_for_call: 4 } } })]],
    ['evaluation_criteria is missing', [tauRow({ evaluation_criteria: undefined })]],
    ['actions is not an array', [tauRow({ evaluation_criteria: { actions: {}, nl_assertions: [], reward_basis: [] } })]],
    ['an action is not an object', [tauRow({ evaluation_criteria: { actions: ['x'], nl_assertions: [], reward_basis: [] } })]],
    ['an action name is missing', [tauRow({ evaluation_criteria: { actions: [{}], nl_assertions: [], reward_basis: [] } })]],
    ['nl_assertions is not an array', [tauRow({ evaluation_criteria: { actions: [], nl_assertions: 'x', reward_basis: [] } })]],
    ['reward_basis holds a blank entry', [tauRow({ evaluation_criteria: { actions: [], nl_assertions: [], reward_basis: [' '] } })]],
  ])('refuses malformed input: %s', (_label, document) => {
    expect(() => tau2InteractiveTasks(document)).toThrow(RangeError);
  });

  it('refuses a duplicate task id', () => {
    expect(() => tau2InteractiveTasks([tauRow(), tauRow()])).toThrow('duplicate id');
  });
});

describe('prompts, parsing and structural checks', () => {
  it('renders the SWE-bench prompt with the pack ahead of the statement', () => {
    const task = sweBench[0]!;
    const prompt = renderSweBenchProPrompt(task, notePack);
    expect(prompt).toContain(task.instruction);
    expect(prompt.indexOf(notePack.rendered)).toBeLessThan(prompt.indexOf('# Problem statement:'));
    expect(renderSweBenchProPrompt(task, emptyPack)).not.toContain('Memory notes:');
  });

  it('renders the tau2 prompt with or without a reason for call', () => {
    const withReason = tau2.find((task) => task.reasonForCall !== undefined)!;
    const withoutReason: Tau2Task = { ...withReason, reasonForCall: undefined };
    expect(renderTau2InteractivePrompt(withReason, notePack)).toContain(`Reason for the call: ${withReason.reasonForCall}`);
    expect(renderTau2InteractivePrompt(withoutReason, notePack)).not.toContain('Reason for the call');
    expect(renderTau2InteractivePrompt(withReason, emptyPack)).not.toContain('Memory notes:');
    expect(renderTau2InteractivePrompt(withReason, emptyPack).indexOf('The user says:')).toBeGreaterThan(0);
  });

  it('parses blank replies as undefined and keeps trimmed text', () => {
    expect(parseSweBenchProCandidate('  ')).toBeUndefined();
    expect(parseSweBenchProCandidate(' patch ')).toEqual({ patch: 'patch' });
    expect(parseTau2Candidate('\n')).toBeUndefined();
    expect(parseTau2Candidate(' CALL x ')).toEqual({ text: 'CALL x' });
  });

  it('checks the unified-diff shape step by step', () => {
    expect(sweBenchProStructuralCheck({ patch: 'no diff here' })).toBe(false);
    expect(sweBenchProStructuralCheck({ patch: 'diff --git a/a b/a\n+++ b/a\n@@ -1,1 +1,1 @@\n' })).toBe(false);
    expect(sweBenchProStructuralCheck({ patch: 'diff --git a/a b/a\n--- a/a\n@@ -1,1 +1,1 @@\n' })).toBe(false);
    expect(sweBenchProStructuralCheck({ patch: 'diff --git a/a b/a\n--- a/a\n+++ b/a\nno hunk\n' })).toBe(false);
    expect(
      sweBenchProStructuralCheck({ patch: 'diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1,1 +1,1 @@\n-x\n+y\n' }),
    ).toBe(true);
  });

  it('checks required actions in order and communication for action-free tasks', () => {
    const withActions = tau2.find((task) => task.actions.length === 2)!;
    const noActions = tau2.find((task) => task.actions.length === 0)!;
    const [first, second] = withActions.actions;
    expect(tau2StructuralCheck(withActions, { text: `CALL ${first}\nCALL ${second}` })).toBe(true);
    expect(tau2StructuralCheck(withActions, { text: `CALL ${first}\n\nCALL ${second}\nCOMMUNICATE done` })).toBe(true);
    expect(tau2StructuralCheck(withActions, { text: `CALL ${second}\nCALL ${first}` })).toBe(false);
    expect(tau2StructuralCheck(withActions, { text: `COMMUNICATE only` })).toBe(false);
    expect(tau2StructuralCheck(withActions, { text: `CALL ${first}\nCALL other` })).toBe(false);
    expect(tau2StructuralCheck(noActions, { text: 'COMMUNICATE sure' })).toBe(true);
    expect(tau2StructuralCheck(noActions, { text: 'I will not.' })).toBe(false);
  });

  it('emits outcome-blind strata', () => {
    expect(sweBenchProStrata(sweBench[0]!)).toEqual([`benchmark:${SWE_BENCH_PRO_LANE}`, `repo:${sweBench[0]!.repo}`]);
    expect(tau2Strata(tau2[0]!)).toEqual([`benchmark:${TAU2_LANE}`, 'domain:airline', 'actions:0']);
  });
});

describe('adapter contract', () => {
  it('exposes exactly the five contract methods and runs both lanes', async () => {
    const swe = createSweBenchProAdapter(sweBench);
    const tau = createTau2Adapter(tau2);
    for (const adapter of [swe, tau]) {
      expect(Object.keys(adapter).sort()).toEqual(['load', 'parse', 'prompt', 'score', 'strata']);
    }
    expect(await swe.load()).toBe(sweBench);
    expect(await tau.load()).toBe(tau2);
    const sweTask = sweBench[0]!;
    expect(swe.prompt(sweTask, notePack)).toContain(notePack.rendered);
    expect(await swe.score(sweTask, swe.parse('not a patch')!)).toBe(false);
    expect(swe.strata(sweTask)).toEqual(sweBenchProStrata(sweTask));
    const tauTask = tau2.find((task) => task.actions.length > 0)!;
    const gold = tauTask.actions.map((action) => `CALL ${action}`).join('\n');
    expect(await tau.score(tauTask, tau.parse(gold)!)).toBe(true);
    expect(tau.strata(tauTask)).toEqual(tau2Strata(tauTask));
  });
});

describe('readback', () => {
  const record = buildAgentLaneReadback(sweText, tauText);

  it('recomputes every reading from the bytes', () => {
    expect(record.schema).toBe(AGENT_LANE_SCHEMA);
    expect(record.metric).toBe(AGENT_LANE_METRIC);
    expect(record.source.sweBenchPro.bytes).toBe(88446);
    expect(record.source.tau2.bytes).toBe(7840);
    expect(record.source.sweBenchPro.sha256).toBe('d93d7d5a5eb6d85384ec76ee2add288e2f0df2b3d417006dabe6d592972b4544');
    expect(record.source.tau2.sha256).toBe('c988f12ac32558ef35fc9f92900da956fa6394003d237da1df2454da17fb9737');
    expect(record.reading.sweBenchPro).toEqual({ tasks: 3, repos: 3, failToPass: 118, passToPass: 403 });
    expect(record.reading.tau2).toEqual({ tasks: 4, domains: 1, withActions: 3, assertions: 8 });
    expect(record.reading.scoring).toEqual({ sweGold: 3, sweWrong: 0, tauGold: 4, tauWrong: 0 });
    expect(record.reading.contract).toEqual({ methods: 10, orderStable: true, promptsChecked: 7, promptFailures: 0 });
  });

  it('holds all thirteen verdicts and prints twenty lines', () => {
    expect(Object.values(record.verdicts)).toEqual(Array.from({ length: 13 }, () => true));
    expect(record.limitations).toHaveLength(5);
    expect(record.replicationVerified).toBe(true);
    const lines = agentLaneReadbackLines(record);
    expect(lines).toHaveLength(20);
    expect(lines[0]).toBe('metric: agent-lane-adapters@official-readers/1');
    expect(lines[1]).toContain('swebench=d93d7d5a');
    expect(lines[2]).toBe('swe-bench-pro-v2: tasks=3 repos=3 failToPass=118 passToPass=403');
    expect(lines[3]).toBe('tau2: tasks=4 domains=1 withActions=3 assertions=8');
    expect(lines[4]).toBe('scoring: sweGold=3 sweWrong=0 tauGold=4 tauWrong=0');
    expect(lines[5]).toBe('contract: methods=10 orderStable=true promptsChecked=7 promptFailures=0');
    expect(lines[19]).toBe('replication verified: true');
  });

  it('matches the committed record', () => {
    const stored = readFileSync(
      fileURLToPath(new URL('../../../../../eval/results/poc-agent-lane-adapters-r375.json', import.meta.url)),
      'utf8',
    );
    expect(JSON.parse(stored)).toEqual(record);
  });

  it('refuses malformed fixtures and downstream domain words', () => {
    expect(() => buildAgentLaneReadback('not json', tauText)).toThrow('not JSON');
    expect(() => buildAgentLaneReadback(sweText, 'not json')).toThrow('not JSON');
    expect(() => buildAgentLaneReadback('{}', tauText)).toThrow('expected array');
    expect(() => buildAgentLaneReadback(sweText, '{}')).toThrow('expected array');
    expect(() => buildAgentLaneReadback('[]', tauText)).toThrow('at least one task');
    expect(() => buildAgentLaneReadback(sweText, '[]')).toThrow('at least one task');
    expect(() => buildAgentLaneReadback(`${sweText}\nnl2sql`, tauText)).toThrow();
    expect(() => buildAgentLaneReadback(sweText, `${tauText}\ndata2chart`)).toThrow();
  });
});

describe('task typing', () => {
  it('keeps the benchmark tags on every task', () => {
    expect(sweBench.every((task: SweBenchProTask) => task.benchmark === 'swe-bench-pro-v2')).toBe(true);
    expect(tau2.every((task: Tau2Task) => task.benchmark === 'tau2-interactive')).toBe(true);
  });
});
