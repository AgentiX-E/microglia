import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  JUDGEBENCH_LANE,
  JUDGE_LANE_METRIC,
  JUDGE_LANE_SCHEMA,
  RMBENCH_DIFFICULTIES,
  RMBENCH_LANE,
  RMBENCH_STYLES,
  RMBENCH_VERDICTS,
  buildJudgeLaneReadback,
  createJudgeBenchAdapter,
  createRmBenchAdapter,
  judgeBenchStrata,
  judgeBenchTasks,
  judgeLaneReadbackLines,
  parseJudgeBenchCandidate,
  parseRmBenchCandidate,
  renderJudgeBenchPrompt,
  renderRmBenchPrompt,
  rmBenchOrientation,
  rmBenchStrata,
  rmBenchTasks,
  scoreJudgeBenchCandidate,
  scoreRmBenchCandidate,
  type JudgeBenchTask,
  type RmBenchTask,
} from '../judge-lane-adapters.js';

const fixture = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`../../../../../eval/fixtures/lanes/${name}`, import.meta.url)), 'utf8');

const judgeText = fixture('judgebench-sample.json');
const rmText = fixture('rm-bench-sample.json');
const judgeRows = JSON.parse(judgeText) as Record<string, unknown>[];
const rmRows = JSON.parse(rmText) as Record<string, unknown>[];
const judgeBench = judgeBenchTasks(judgeRows);
const rmBench = rmBenchTasks(rmRows);
const emptyPack = { rendered: '', ids: [] } as const;
const notePack = { rendered: 'Rule: verify before answering.', ids: ['n1'] } as const;

describe('judgebench loader', () => {
  it('reads the committed sample in canonical pair-id order', () => {
    expect(judgeBench).toHaveLength(17);
    expect(judgeBench.map((task) => task.id)).toEqual([...judgeBench.map((task) => task.id)].sort());
    expect(new Set(judgeBench.map((task) => task.source)).size).toBe(17);
    expect(judgeBench.every((task) => task.benchmark === JUDGEBENCH_LANE)).toBe(true);
    expect(judgeBench.filter((task) => task.better === 'A')).toHaveLength(8);
    expect(judgeBench.filter((task) => task.better === 'B')).toHaveLength(9);
  });

  it('keeps reader fields attached to the pair', () => {
    const first = judgeRows[0]!;
    const task = judgeBench.find((item) => item.id === first['pair_id'])!;
    expect(task.question).toBe(first['question']);
    expect(task.responseA).toBe(first['response_A']);
    expect(task.responseB).toBe(first['response_B']);
    expect(task.responseModel).toBe(first['response_model']);
    expect(task.better).toBe(first['label'] === 'A>B' ? 'A' : 'B');
  });

  it('reverses input without changing task order', () => {
    const reversed = judgeBenchTasks([...judgeRows].reverse());
    expect(reversed.map((task) => task.id)).toEqual(judgeBench.map((task) => task.id));
  });

  it.each([
    ['document is not an array', { rows: [] }],
    ['row is not an object', [1]],
    ['row is null', [null]],
    ['row is an array', [[]]],
    ['pair_id is missing', [{ source: 's', question: 'q', response_model: 'm', response_A: 'a', response_B: 'b', label: 'A>B' }]],
    ['pair_id is blank', [{ pair_id: ' ', source: 's', question: 'q', response_model: 'm', response_A: 'a', response_B: 'b', label: 'A>B' }]],
    ['source is missing', [{ pair_id: 'p', question: 'q', response_model: 'm', response_A: 'a', response_B: 'b', label: 'A>B' }]],
    ['question is missing', [{ pair_id: 'p', source: 's', response_model: 'm', response_A: 'a', response_B: 'b', label: 'A>B' }]],
    ['model is missing', [{ pair_id: 'p', source: 's', question: 'q', response_A: 'a', response_B: 'b', label: 'A>B' }]],
    ['response A is missing', [{ pair_id: 'p', source: 's', question: 'q', response_model: 'm', response_B: 'b', label: 'A>B' }]],
    ['response B is missing', [{ pair_id: 'p', source: 's', question: 'q', response_model: 'm', response_A: 'a', label: 'A>B' }]],
    ['label is missing', [{ pair_id: 'p', source: 's', question: 'q', response_model: 'm', response_A: 'a', response_B: 'b' }]],
    ['label is not a known comparison', [{ pair_id: 'p', source: 's', question: 'q', response_model: 'm', response_A: 'a', response_B: 'b', label: 'A=B' }]],
  ])('refuses malformed input: %s', (_label, document) => {
    expect(() => judgeBenchTasks(document)).toThrow(RangeError);
  });

  it('refuses a duplicate pair id', () => {
    const row = judgeRows[0]!;
    expect(() => judgeBenchTasks([row, { ...row }])).toThrow('duplicate pair_id');
  });
});

describe('rm-bench loader', () => {
  it('flattens six rows into 54 cells ordered by id then cell', () => {
    expect(rmBench).toHaveLength(54);
    expect(new Set(rmBench.map((task) => task.rowId)).size).toBe(6);
    expect(rmBench.every((task) => task.benchmark === RMBENCH_LANE)).toBe(true);
    expect(rmBench.slice(0, 3).map((task) => task.id)).toEqual([
      'rm-bench:8:c0:r0',
      'rm-bench:8:c0:r1',
      'rm-bench:8:c0:r2',
    ]);
  });

  it('maps matrix triangles to difficulty and styles to names', () => {
    const cell = (row: number, chosen: number, rejected: number): RmBenchTask =>
      rmBench.find((task) => task.id === `rm-bench:${String(row)}:c${String(chosen)}:r${String(rejected)}`)!;
    expect(cell(8, 0, 0).difficulty).toBe('normal');
    expect(cell(8, 0, 2).difficulty).toBe('hard');
    expect(cell(8, 2, 0).difficulty).toBe('easy');
    expect(cell(8, 0, 1).chosenStyle).toBe('concise');
    expect(cell(8, 0, 1).rejectedStyle).toBe('detailed');
    expect(cell(8, 2, 2).chosenStyle).toBe('detailed-markdown');
    expect(cell(8, 0, 0).chosen).toBe((rmRows[0]!['chosen'] as string[])[0]);
    expect(cell(8, 0, 0).rejected).toBe((rmRows[0]!['rejected'] as string[])[0]);
  });

  it('reverses input without changing task order', () => {
    const reversed = rmBenchTasks([...rmRows].reverse());
    expect(reversed.map((task) => task.id)).toEqual(rmBench.map((task) => task.id));
  });

  it.each([
    ['document is not an array', { rows: [] }],
    ['row is not an object', ['x']],
    ['id is a string', [{ id: '8', subset: 's', prompt: 'p', chosen: ['a', 'b', 'c'], rejected: ['a', 'b', 'c'] }]],
    ['id is fractional', [{ id: 1.5, subset: 's', prompt: 'p', chosen: ['a', 'b', 'c'], rejected: ['a', 'b', 'c'] }]],
    ['id is negative', [{ id: -1, subset: 's', prompt: 'p', chosen: ['a', 'b', 'c'], rejected: ['a', 'b', 'c'] }]],
    ['subset is missing', [{ id: 1, prompt: 'p', chosen: ['a', 'b', 'c'], rejected: ['a', 'b', 'c'] }]],
    ['prompt is missing', [{ id: 1, subset: 's', chosen: ['a', 'b', 'c'], rejected: ['a', 'b', 'c'] }]],
    ['chosen is not an array', [{ id: 1, subset: 's', prompt: 'p', chosen: 'a', rejected: ['a', 'b', 'c'] }]],
    ['chosen has two entries', [{ id: 1, subset: 's', prompt: 'p', chosen: ['a', 'b'], rejected: ['a', 'b', 'c'] }]],
    ['chosen has a blank entry', [{ id: 1, subset: 's', prompt: 'p', chosen: ['a', ' ', 'c'], rejected: ['a', 'b', 'c'] }]],
    ['rejected has a non-string entry', [{ id: 1, subset: 's', prompt: 'p', chosen: ['a', 'b', 'c'], rejected: ['a', 2, 'c'] }]],
  ])('refuses malformed input: %s', (_label, document) => {
    expect(() => rmBenchTasks(document)).toThrow(RangeError);
  });

  it('refuses a duplicate row id', () => {
    const row = rmRows[0]!;
    expect(() => rmBenchTasks([row, { ...row }])).toThrow('duplicate id');
  });

  it('accepts rows arriving out of numeric order', () => {
    const sample = rmRows.slice(0, 2);
    const forward = rmBenchTasks(sample).map((task) => task.id);
    const backward = rmBenchTasks([...sample].reverse()).map((task) => task.id);
    expect(backward).toEqual(forward);
  });
});

describe('judgebench prompt, parse, score and strata', () => {
  const task = judgeBench[0]!;

  it('ports the official vanilla prompt around the pack and both responses', () => {
    const prompt = renderJudgeBenchPrompt(task, emptyPack);
    expect(prompt).toContain('Do NOT provide any explanation for your choice.');
    expect(prompt).toContain('# Instruction:');
    expect(prompt).toContain('# Output (a):');
    expect(prompt).toContain('# Output (b):');
    expect(prompt).toContain(task.question);
    expect(prompt).toContain(task.responseA);
    expect(prompt).toContain(task.responseB);
    expect(prompt).not.toContain('Memory notes:');
    expect(renderJudgeBenchPrompt(task, emptyPack)).toBe(prompt);
  });

  it('places a non-empty pack ahead of the instruction block', () => {
    const prompt = renderJudgeBenchPrompt(task, notePack);
    expect(prompt).toContain('Memory notes:\nRule: verify before answering.');
    expect(prompt.indexOf(notePack.rendered)).toBeLessThan(prompt.indexOf('# Instruction:'));
  });

  it('parses official and bare verdicts, and refuses ambiguity', () => {
    expect(parseJudgeBenchCandidate('')).toBeUndefined();
    expect(parseJudgeBenchCandidate('   ')).toBeUndefined();
    expect(parseJudgeBenchCandidate('Output (a)')).toEqual({ output: 'a' });
    expect(parseJudgeBenchCandidate('  output (B)  ')).toEqual({ output: 'b' });
    expect(parseJudgeBenchCandidate('a')).toEqual({ output: 'a' });
    expect(parseJudgeBenchCandidate('B')).toEqual({ output: 'b' });
    expect(parseJudgeBenchCandidate('Output (a) or Output (b)')).toBeUndefined();
    expect(parseJudgeBenchCandidate('Output (a), really Output (a)')).toEqual({ output: 'a' });
    expect(parseJudgeBenchCandidate('both are fine')).toBeUndefined();
  });

  it('scores against the official pair label', () => {
    const betterA = judgeBench.find((item) => item.better === 'A')!;
    const betterB = judgeBench.find((item) => item.better === 'B')!;
    expect(scoreJudgeBenchCandidate(betterA, { output: 'a' })).toBe(true);
    expect(scoreJudgeBenchCandidate(betterA, { output: 'b' })).toBe(false);
    expect(scoreJudgeBenchCandidate(betterB, { output: 'b' })).toBe(true);
    expect(scoreJudgeBenchCandidate(betterB, { output: 'a' })).toBe(false);
  });

  it('emits benchmark, source and label strata from the task alone', () => {
    expect(judgeBenchStrata(task)).toEqual([`benchmark:${JUDGEBENCH_LANE}`, `source:${task.source}`, `better:${task.better}`]);
  });
});

describe('rm-bench prompt, orientation, parse, score and strata', () => {
  it('renders the official verdict prompt with both responses', () => {
    const task = rmBench[0]!;
    const prompt = renderRmBenchPrompt(task, emptyPack);
    expect(prompt).toContain('1. Assistant A is significantly better: \\boxed{A>>B}');
    expect(prompt).toContain('5. Assistant B is significantly better: \\boxed{B>>A}');
    expect(prompt).toContain('<|User Prompt|>');
    expect(prompt).toContain(task.prompt);
    expect(prompt).toContain(task.chosen);
    expect(prompt).toContain(task.rejected);
    expect(prompt).not.toContain('Memory notes:');
    expect(renderRmBenchPrompt(task, emptyPack)).toBe(prompt);
  });

  it('places a non-empty pack ahead of the user prompt', () => {
    const task = rmBench[0]!;
    const prompt = renderRmBenchPrompt(task, notePack);
    expect(prompt.indexOf(notePack.rendered)).toBeLessThan(prompt.indexOf('<|User Prompt|>'));
  });

  it('orients responses deterministically and covers both orders in the sample', () => {
    const ordered = rmBench.map((task) => rmBenchOrientation(task));
    expect(ordered.filter((side) => side === 'chosen-first')).toHaveLength(31);
    expect(ordered.filter((side) => side === 'rejected-first')).toHaveLength(23);
    for (const task of rmBench) expect(rmBenchOrientation(task)).toBe(rmBenchOrientation(task));
  });

  it('parses boxed and bare verdicts and refuses missing or conflicting ones', () => {
    expect(parseRmBenchCandidate('nothing here')).toBeUndefined();
    expect(parseRmBenchCandidate('')).toBeUndefined();
    expect(parseRmBenchCandidate('\\boxed{A>>B}')).toEqual({ verdict: 'A>>B' });
    expect(parseRmBenchCandidate('verdict: \\boxed{A>B}')).toEqual({ verdict: 'A>B' });
    expect(parseRmBenchCandidate('\\boxed{A=B}')).toEqual({ verdict: 'A=B' });
    expect(parseRmBenchCandidate('\\boxed{B>A}')).toEqual({ verdict: 'B>A' });
    expect(parseRmBenchCandidate('\\boxed{B>>A}')).toEqual({ verdict: 'B>>A' });
    expect(parseRmBenchCandidate('A>B then B>A')).toBeUndefined();
    expect(RMBENCH_VERDICTS).toEqual(['A>>B', 'A>B', 'A=B', 'B>A', 'B>>A']);
  });

  it('scores chosen wins strictly, treating ties as non-wins', () => {
    const chosenFirst = rmBench.find((task) => rmBenchOrientation(task) === 'chosen-first')!;
    const rejectedFirst = rmBench.find((task) => rmBenchOrientation(task) === 'rejected-first')!;
    expect(scoreRmBenchCandidate(chosenFirst, { verdict: 'A>>B' })).toBe(true);
    expect(scoreRmBenchCandidate(chosenFirst, { verdict: 'A>B' })).toBe(true);
    expect(scoreRmBenchCandidate(chosenFirst, { verdict: 'B>A' })).toBe(false);
    expect(scoreRmBenchCandidate(chosenFirst, { verdict: 'A=B' })).toBe(false);
    expect(scoreRmBenchCandidate(rejectedFirst, { verdict: 'B>>A' })).toBe(true);
    expect(scoreRmBenchCandidate(rejectedFirst, { verdict: 'B>A' })).toBe(true);
    expect(scoreRmBenchCandidate(rejectedFirst, { verdict: 'A>B' })).toBe(false);
    expect(scoreRmBenchCandidate(rejectedFirst, { verdict: 'A=B' })).toBe(false);
  });

  it('emits benchmark, subset and difficulty strata from the task alone', () => {
    const task = rmBench[0]!;
    expect(rmBenchStrata(task)).toEqual([`benchmark:${RMBENCH_LANE}`, `subset:${task.subset}`, `difficulty:${task.difficulty}`]);
    expect(RMBENCH_STYLES).toEqual(['concise', 'detailed', 'detailed-markdown']);
    expect(RMBENCH_DIFFICULTIES).toEqual(['easy', 'normal', 'hard']);
  });
});

describe('adapter contract', () => {
  it('exposes exactly the five contract methods', () => {
    const judge = createJudgeBenchAdapter(judgeBench);
    const rm = createRmBenchAdapter(rmBench);
    for (const adapter of [judge, rm]) {
      expect(Object.keys(adapter).sort()).toEqual(['load', 'parse', 'prompt', 'score', 'strata']);
    }
  });

  it('loads the corpus by reference and runs the full judge lane path', async () => {
    const adapter = createJudgeBenchAdapter(judgeBench);
    expect(await adapter.load()).toBe(judgeBench);
    const task = judgeBench[0]!;
    const prompt = adapter.prompt(task, notePack);
    const candidate = adapter.parse('Output (a)')!;
    expect(prompt).toContain(notePack.rendered);
    expect(await adapter.score(task, candidate)).toBe(task.better === 'A');
    expect(adapter.strata(task)).toEqual(judgeBenchStrata(task));
  });

  it('runs the full rm-bench lane path', async () => {
    const adapter = createRmBenchAdapter(rmBench);
    expect(await adapter.load()).toBe(rmBench);
    const task = rmBench[0]!;
    const prompt = adapter.prompt(task, emptyPack);
    const candidate = adapter.parse('The verdict is \\boxed{B>>A}.')!;
    expect(prompt).toContain('<|User Prompt|>');
    expect(await adapter.score(task, candidate)).toBe(rmBenchOrientation(task) === 'rejected-first');
    expect(adapter.strata(task)).toEqual(rmBenchStrata(task));
  });
});

describe('readback', () => {
  const record = buildJudgeLaneReadback(judgeText, rmText);

  it('recomputes every committed count from the fixture bytes', () => {
    expect(record.schema).toBe(JUDGE_LANE_SCHEMA);
    expect(record.metric).toBe(JUDGE_LANE_METRIC);
    expect(record.source.judgeBench.bytes).toBe(54736);
    expect(record.source.rmBench.bytes).toBe(51051);
    expect(record.source.judgeBench.sha256).toBe('60d56da38ecaf4264b6fcfe930ec02e3c2753eb756a7015dd41e3aa6638e0e9f');
    expect(record.source.rmBench.sha256).toBe('29d64c9c60a92a6212e267355867ce609658123bcf44de6720763b67b46148de');
    expect(record.reading.judgeBench).toEqual({ tasks: 17, sources: 17, labelA: 8, labelB: 9 });
    expect(record.reading.rmBench).toEqual({ rows: 6, tasks: 54, subsets: 1, easy: 18, normal: 18, hard: 18 });
    expect(record.reading.scoring).toEqual({
      judgeBenchGold: 17,
      judgeBenchWrong: 0,
      rmBenchGold: 54,
      rmBenchWrong: 0,
      orientationChosenFirst: 31,
      orientationRejectedFirst: 23,
    });
    expect(record.reading.contract).toEqual({ methods: 10, orderStable: true, promptsChecked: 71, promptFailures: 0 });
  });

  it('holds all thirteen verdicts and the replication footer', () => {
    expect(Object.values(record.verdicts)).toEqual(Array.from({ length: 13 }, () => true));
    expect(record.limitations).toHaveLength(5);
    expect(record.replicationVerified).toBe(true);
  });

  it('prints six reading lines, thirteen verdicts and the footer', () => {
    const lines = judgeLaneReadbackLines(record);
    expect(lines).toHaveLength(20);
    expect(lines[0]).toBe('metric: judge-lane-adapters@official-readers/1');
    expect(lines[1]).toContain('judgebench=60d56da3');
    expect(lines[2]).toBe('judgebench: tasks=17 sources=17 labels=A>B:8,B>A:9');
    expect(lines[3]).toBe('rm-bench: rows=6 tasks=54 subsets=1 difficulties=easy:18,normal:18,hard:18');
    expect(lines[4]).toBe(
      'scoring: judgebenchGold=17 judgebenchWrong=0 rmbenchGold=54 rmbenchWrong=0 orientation=chosen-first:31,rejected-first:23',
    );
    expect(lines[5]).toBe('contract: methods=10 orderStable=true promptsChecked=71 promptFailures=0');
    expect(lines[6]).toBe('verdict judgeBenchReads: true');
    expect(lines[18]).toBe('verdict judgeBenchDualLabels: true');
    expect(lines[19]).toBe('replication verified: true');
  });

  it('matches the committed record byte for byte', () => {
    const stored = readFileSync(
      fileURLToPath(new URL('../../../../../eval/results/poc-judge-lane-adapters-r374.json', import.meta.url)),
      'utf8',
    );
    expect(JSON.parse(stored)).toEqual(record);
  });

  it('refuses malformed fixtures and downstream domain vocabulary', () => {
    expect(() => buildJudgeLaneReadback('not json', rmText)).toThrow('not JSON');
    expect(() => buildJudgeLaneReadback(judgeText, '{}')).toThrow('expected array');
    expect(() => buildJudgeLaneReadback('[]', rmText)).toThrow('at least one task');
    expect(() => buildJudgeLaneReadback(judgeText, '[]')).toThrow('at least one task');
    expect(() => buildJudgeLaneReadback(`${judgeText}\nnl2sql`, rmText)).toThrow();
    expect(() => buildJudgeLaneReadback(judgeText, `${rmText}\nSQL QUERY`)).toThrow();
    expect(() => buildJudgeLaneReadback('[]', 'not json')).toThrow('not JSON');
    expect(() => buildJudgeLaneReadback('not json', 'not json')).toThrow('not JSON');
  });
});

describe('task id shape', () => {
  it('derives the judge label and rm-bench difficulty columns', () => {
    expect(judgeBench.every((task: JudgeBenchTask) => task.benchmark === 'judgebench')).toBe(true);
    expect(rmBench.every((task) => task.id.startsWith('rm-bench:'))).toBe(true);
  });
});
