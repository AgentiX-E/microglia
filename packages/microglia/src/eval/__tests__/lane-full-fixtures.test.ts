import { describe, expect, it } from 'vitest';
import {
  FULL_FIXTURE_FILES,
  FULL_FIXTURE_TASKS,
  LONGMEM_EMPTY_MESSAGE,
  buildFullFixtureManifest,
  buildSweBenchProFixture,
  fixtureSha256,
  mergeJudgeBenchRelease,
  normalizeLocomoRelease,
  normalizeLongMemEvalRelease,
  normalizeRmBenchRelease,
  normalizeTau2Release,
  parseJsonLines,
  type FullFixtureLane,
} from '../lane-full-fixtures.js';

function lmeRow(content: unknown, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    question_id: 'q1',
    question_type: 'single-session-user',
    question: 'What?',
    answer: 'tea',
    question_date: '2023/05/20',
    haystack_dates: ['2023/05/20'],
    haystack_session_ids: ['s1'],
    haystack_sessions: [[{ role: 'user', content }]],
    answer_session_ids: ['s1'],
    ...extra,
  };
}

function sweRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    instance_id: 'instance_org__repo-abc-v1',
    problem_statement: 'Fix it',
    requirements: '- one',
    interface: '- Path: `a.ts`',
    repo_language: 'ts',
    version: '2.0.0',
    hard: true,
    fail_to_pass: '["test a"]',
    pass_to_pass: '[]',
    selected_test_files_to_run: ['a.test.ts'],
    ...overrides,
  };
}

describe('full fixture normalization', () => {
  it('replaces LongMemEval empty and non-string message content only', () => {
    const rows = normalizeLongMemEvalRelease([
      lmeRow('hello'),
      lmeRow(''),
      lmeRow(null),
      lmeRow('   '),
    ]) as Record<string, unknown>[];
    const contents = rows.map((row) => {
      const sessions = row['haystack_sessions'] as { content: unknown }[][];
      return sessions[0]![0]!.content;
    });
    expect(contents).toEqual(['hello', LONGMEM_EMPTY_MESSAGE, LONGMEM_EMPTY_MESSAGE, LONGMEM_EMPTY_MESSAGE]);
    expect(() => normalizeLongMemEvalRelease({})).toThrow('longmemeval release: expected array');
    expect(() => normalizeLongMemEvalRelease([null])).toThrow('expected object');
    expect(() => normalizeLongMemEvalRelease([lmeRow('x', { haystack_sessions: 'no' })])).toThrow(
      'haystack_sessions: expected array',
    );
    expect(() => normalizeLongMemEvalRelease([{ ...lmeRow('x'), haystack_sessions: ['no'] }])).toThrow(
      'session[0]: expected array',
    );
    expect(() =>
      normalizeLongMemEvalRelease([{ ...lmeRow('x'), haystack_sessions: [[null]] }]),
    ).toThrow('message: expected object');
  });

  it('stringifies numeric LoCoMo answers and keeps strings and adversarial rows', () => {
    const samples = normalizeLocomoRelease([
      {
        sample_id: 'c1',
        qa: [
          { question: 'q', answer: 2022, category: 2 },
          { question: 'q', answer: 'ok', category: 1 },
          { question: 'q', answer: 7, category: 5 },
        ],
      },
    ]) as { qa: { answer: unknown }[] }[];
    expect(samples[0]!.qa.map((row) => row.answer)).toEqual(['2022', 'ok', '7']);
    expect(() => normalizeLocomoRelease('x')).toThrow('locomo release: expected array');
    expect(() => normalizeLocomoRelease([null])).toThrow('expected object');
    expect(() => normalizeLocomoRelease([{ qa: 'no' }])).toThrow('qa: expected array');
    expect(() => normalizeLocomoRelease([{ qa: [null] }])).toThrow('qa[0]: expected object');
  });

  it('parses JSONL lines and refuses malformed lines', () => {
    expect(parseJsonLines('{"a":1}\n\n{"b":2}\n', 'label')).toEqual([{ a: 1 }, { b: 2 }]);
    expect(() => parseJsonLines('{"a":1}\nnope\n', 'label')).toThrow('label line 2 is not JSON');
  });

  it('merges JudgeBench files in pair_id order and refuses a row without pair_id', () => {
    const merged = mergeJudgeBenchRelease(
      '{"pair_id":"b","v":1}\n',
      '{"pair_id":"a","v":2}\n{"pair_id":"c","v":3}\n',
    ) as { pair_id: string }[];
    expect(merged.map((row) => row.pair_id)).toEqual(['a', 'b', 'c']);
    expect(() => mergeJudgeBenchRelease('{"v":1}\n', '')).toThrow('expected non-empty pair_id');
    expect(() => mergeJudgeBenchRelease('{"pair_id":"a"}\n{"pair_id":"a"}\n', '')).not.toThrow();
  });

  it('renumbers RM-Bench rows and maps domain to subset', () => {
    const rows = normalizeRmBenchRelease([
      { id: 'chat/1', domain: 'chat', prompt: 'p', chosen: ['a', 'b', 'c'], rejected: ['d', 'e', 'f'] },
      { id: 9, subset: 'math', prompt: 'p2', chosen: [], rejected: [] },
      { prompt: 'p3', domain: 'code' },
    ]) as Record<string, unknown>[];
    expect(rows[0]).toEqual({
      id: 0,
      subset: 'chat',
      source_id: 'chat/1',
      prompt: 'p',
      chosen: ['a', 'b', 'c'],
      rejected: ['d', 'e', 'f'],
    });
    expect(rows[1]).toMatchObject({ id: 1, subset: 'math', source_id: '9' });
    expect(rows[2]).toMatchObject({ id: 2, subset: 'code' });
    expect('source_id' in rows[2]!).toBe(false);
    expect(() => normalizeRmBenchRelease({})).toThrow('rm-bench release: expected array');
    expect(() => normalizeRmBenchRelease([null])).toThrow('expected object');
    expect(() => normalizeRmBenchRelease([{ domain: '' }])).toThrow('domain: expected non-empty string');
  });

  it('builds SWE-bench Pro rows with the official instruction, descriptor and test lists', () => {
    const rows = buildSweBenchProFixture([
      sweRow({ instance_id: 'instance_z' }),
      sweRow({ instance_id: 'instance_a', hard: false, version: undefined }),
    ]) as Record<string, unknown>[];
    expect(rows.map((row) => row.instance_id)).toEqual(['instance_a', 'instance_z']);
    const first = rows[0]!;
    expect(first['instruction']).toBe(
      'A code repository is available in the `/app` directory. Your task is to implement the changes necessary to satisfy the following Pull Request (PR) description:\n\n<pr_description>\nFix it\n\n## Requirements\n- one\n\n## New Interfaces\n- Path: `a.ts`\n</pr_description>\n\nConstraints:\n\n* Do not reference, look up, or copy existing solutions, external PRs, or online workarounds. The implementation must be entirely your own independent work.\n',
    );
    expect(first['task_toml']).toBe(
      'schema_version = "1.4"\n\n[task]\nname = "swebench-pro/instance_a"\nversion = "2.0.0"\n\n[metadata]\nlanguage = "ts"\nhard = false\n',
    );
    expect(first['tests_config']).toEqual({
      fail_to_pass: '["test a"]',
      pass_to_pass: '[]',
      selected_test_files_to_run: '["a.test.ts"]',
    });
    expect(rows[1]!['task_toml']).toContain('version = "2.0.0"');
    expect(rows[1]!['task_toml']).toContain('hard = true');
    expect(() => buildSweBenchProFixture({})).toThrow('expected array');
    expect(() => buildSweBenchProFixture([null])).toThrow('expected object');
    expect(() => buildSweBenchProFixture([sweRow({ instance_id: '' })])).toThrow('instance_id: expected non-empty string');
    expect(() => buildSweBenchProFixture([sweRow({ problem_statement: null })])).toThrow(
      'problem_statement: expected string',
    );
    expect(() => buildSweBenchProFixture([sweRow({ repo_language: '' })])).toThrow('repo_language');
    expect(() => buildSweBenchProFixture([sweRow({ fail_to_pass: 3 })])).toThrow('expected a JSON string or an array');
  });

  it('normalizes tau2 releases to the 278-task base split with empty null fields', () => {
    const task = (id: string, criteria: Record<string, unknown>): Record<string, unknown> => ({
      id,
      user_scenario: { instructions: { domain: 'telecom', task_instructions: 'do' } },
      evaluation_criteria: { actions: [{ name: 'a' }], reward_basis: ['DB'], ...criteria },
    });
    const merged = normalizeTau2Release({
      airline: [{ ...task('a1', { nl_assertions: [] }), user_scenario: { instructions: { domain: 'airline', task_instructions: 'x' } } }],
      retail: [{ ...task('r1', { nl_assertions: null }), user_scenario: { instructions: { domain: 'retail', task_instructions: 'y' } } }],
      telecom: [task('t1', { communicate_info: null, nl_assertions: null }), task('t2', {})],
      split: { base: ['t2'] },
    }) as { id: string; evaluation_criteria: Record<string, unknown> }[];
    expect(merged.map((row) => row.id)).toEqual(['a1', 'r1', 't2']);
    expect(merged[1]!.evaluation_criteria['nl_assertions']).toEqual([]);
    expect(merged[2]!.evaluation_criteria['communicate_info']).toEqual([]);
    expect(merged[2]!.evaluation_criteria['nl_assertions']).toEqual([]);
    expect(merged[2]!.evaluation_criteria['actions']).toEqual([{ name: 'a' }]);
    expect(() => normalizeTau2Release({ airline: {}, retail: [], telecom: [], split: {} })).toThrow(
      'tau2 airline release: expected array',
    );
    expect(() =>
      normalizeTau2Release({ airline: [], retail: [], telecom: [], split: { base: [3] } }),
    ).toThrow('split.base[0]: expected non-empty string');
    expect(() =>
      normalizeTau2Release({ airline: [], retail: [], telecom: [null], split: { base: ['x'] } }),
    ).toThrow('expected object');
    expect(() =>
      normalizeTau2Release({ airline: [], retail: [], telecom: [{ id: 'x' }], split: { base: ['x'] } }),
    ).toThrow('evaluation_criteria: expected object');
    expect(() =>
      normalizeTau2Release({ airline: [], retail: [], telecom: [{ id: 'x', evaluation_criteria: {} }], split: { base: ['x'] } }),
    ).not.toThrow();
  });

  it('builds a manifest with bytes, sha256 and parsed task counts', () => {
    const lanes: FullFixtureLane[] = ['judgebench'];
    const manifest = buildFullFixtureManifest(
      [{ lane: 'judgebench', text: '[]\n' }],
      () => 0,
    );
    expect(manifest).toEqual({
      schema: 'microglia.full-fixtures/1',
      fixtures: [
        {
          lane: 'judgebench',
          file: FULL_FIXTURE_FILES.judgebench,
          bytes: 3,
          sha256: fixtureSha256('[]\n'),
          tasks: 0,
        },
      ],
    });
    expect(lanes).toHaveLength(1);
    expect(FULL_FIXTURE_TASKS['longmemeval-s']).toBe(500);
  });
});
