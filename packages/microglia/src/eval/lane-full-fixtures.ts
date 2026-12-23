/**
 * Full-split lane fixtures, built from the official public releases.
 *
 * The committed lane fixtures are excerpts: six LongMemEval-S questions, one LoCoMo conversation,
 * 17 JudgeBench pairs, six RM-Bench chat rows, three SWE-bench Pro V2 instances and four tau2
 * airline tasks. A full reproduction of the harness reads the complete official splits instead, and
 * those splits are not byte-compatible with the strict lane adapters in a handful of places the
 * releases themselves leave unspecified:
 *
 *  - twelve LongMemEval-S messages carry an empty `content` (nine user, three assistant);
 *  - six LoCoMo answers are integers rather than strings;
 *  - JudgeBench ships as two JSONL files (one per response model), not one JSON array;
 *  - RM-Bench ships 1,327 rows keyed by string ids (`chat/100`) with the subset under `domain`;
 *  - SWE-bench Pro ships one parquet row per instance, while the adapter reads the assembled
 *    instruction, descriptor and test lists of the official task bundle;
 *  - tau2's telecom and retail releases store absent `nl_assertions` / `communicate_info` as null,
 *    and the 278-task official split is airline 50 + retail 114 + telecom base 114.
 *
 * This module is the deterministic normalization between those releases and the adapter shapes.
 * It calls no model, touches no network and reads no clock: every function is a pure mapping from
 * parsed release JSON to the fixture array the lane adapters already test. The bin beside it
 * downloads the releases and wraps the result in a manifest carrying each fixture's byte count,
 * sha256 and parsed task count.
 */
import { createHash } from 'node:crypto';

export const FULL_FIXTURE_LANES = [
  'longmemeval-s',
  'locomo10',
  'judgebench',
  'rm-bench',
  'swe-bench-pro-v2',
  'tau2-interactive',
] as const;

export type FullFixtureLane = (typeof FULL_FIXTURE_LANES)[number];

/** File each normalized full fixture is written to under the output directory. */
export const FULL_FIXTURE_FILES: Readonly<Record<FullFixtureLane, string>> = {
  'longmemeval-s': 'longmemeval-full.json',
  locomo10: 'locomo-full.json',
  judgebench: 'judgebench-full.json',
  'rm-bench': 'rm-bench-full.json',
  'swe-bench-pro-v2': 'swebench-pro-v2-full.json',
  'tau2-interactive': 'tau2-interactive-full.json',
};

/** Task counts the full official splits parse to through the committed lane adapters. */
export const FULL_FIXTURE_TASKS: Readonly<Record<FullFixtureLane, number>> = {
  'longmemeval-s': 500,
  locomo10: 1986,
  judgebench: 620,
  'rm-bench': 11943,
  'swe-bench-pro-v2': 642,
  'tau2-interactive': 278,
};

export const FULL_MEMORY_LANE_NAMES: readonly FullFixtureLane[] = ['longmemeval-s', 'locomo10'];
export const FULL_DISPATCH_LANE_NAMES: readonly FullFixtureLane[] = [
  'judgebench',
  'rm-bench',
  'swe-bench-pro-v2',
  'tau2-interactive',
];

export const LONGMEM_EMPTY_MESSAGE = '(empty message)';

function requireArray(value: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new RangeError(`${label}: expected array`);
  return value;
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new RangeError(`${label}: expected object`);
  }
  return value as Record<string, unknown>;
}

/** SHA-256 hex digest of a fixture text, the value a dispatch record pins. */
export function fixtureSha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Normalize the LongMemEval-S release (`longmemeval_s_cleaned.json`).
 *
 * Only the empty-content repair is applied. Numeric answers are already accepted by the adapter
 * (`String(rawAnswer)`), and every official field keeps its exact spelling.
 */
export function normalizeLongMemEvalRelease(document: unknown): readonly unknown[] {
  const rows = requireArray(document, 'longmemeval release');
  return rows.map((entry, rowIndex) => {
    const row = requireRecord(entry, `longmemeval release[${String(rowIndex)}]`);
    const sessions = requireArray(
      row['haystack_sessions'],
      `longmemeval release[${String(rowIndex)}].haystack_sessions`,
    );
    const normalizedSessions = sessions.map((session, sessionIndex) => {
      const label = `longmemeval release[${String(rowIndex)}].session[${String(sessionIndex)}]`;
      const messages = requireArray(session, label);
      return messages.map((message) => {
        const record = requireRecord(message, `${label}.message`);
        const content = record['content'];
        if (typeof content === 'string' && content.trim() !== '') return record;
        return { ...record, content: LONGMEM_EMPTY_MESSAGE };
      });
    });
    return { ...row, haystack_sessions: normalizedSessions };
  });
}

/**
 * Normalize the LoCoMo release (`data/locomo10.json`).
 *
 * Integer answers become strings because the adapter compares strings. Adversarial (category 5)
 * rows keep whatever answer the release carried; the adapter discards it for scoring either way.
 */
export function normalizeLocomoRelease(document: unknown): readonly unknown[] {
  const samples = requireArray(document, 'locomo release');
  return samples.map((entry, sampleIndex) => {
    const sample = requireRecord(entry, `locomo release[${String(sampleIndex)}]`);
    const qa = requireArray(sample['qa'], `locomo release[${String(sampleIndex)}].qa`);
    const normalizedQa = qa.map((item, itemIndex) => {
      const row = requireRecord(item, `locomo release[${String(sampleIndex)}].qa[${String(itemIndex)}]`);
      const answer = row['answer'];
      if (typeof answer === 'number') return { ...row, answer: String(answer) };
      return row;
    });
    return { ...sample, qa: normalizedQa };
  });
}

/** Parse a JSONL release, one JSON value per non-blank line. */
export function parseJsonLines(text: string, label: string): readonly unknown[] {
  const values: unknown[] = [];
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!.trim();
    if (line === '') continue;
    try {
      values.push(JSON.parse(line) as unknown);
    } catch {
      throw new RangeError(`${label} line ${String(index + 1)} is not JSON`);
    }
  }
  return values;
}

function pairIdOf(row: Record<string, unknown>, label: string): string {
  const id = row['pair_id'];
  if (typeof id !== 'string' || id === '') {
    throw new RangeError(`${label}: expected non-empty pair_id`);
  }
  return id;
}

/**
 * Merge JudgeBench's two response-model JSONL files into the single array the adapter reads.
 *
 * Rows are ordered by `pair_id` with a code-point comparison, so the fixture sha256 is independent
 * of which file was concatenated first and of the locale of the runner.
 */
export function mergeJudgeBenchRelease(gptJsonl: string, claudeJsonl: string): readonly unknown[] {
  const rows = [
    ...parseJsonLines(gptJsonl, 'judgebench gpt release'),
    ...parseJsonLines(claudeJsonl, 'judgebench claude release'),
  ].map((entry, index) => requireRecord(entry, `judgebench release[${String(index)}]`));
  for (const row of rows) pairIdOf(row, 'judgebench');
  rows.sort((left, right) => {
    const leftId = pairIdOf(left, 'judgebench');
    const rightId = pairIdOf(right, 'judgebench');
    return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
  });
  return rows;
}

/**
 * Normalize RM-Bench's `total_dataset.json` into the row shape `rmBenchTasks` reads.
 *
 * The release keys rows by string ids (`chat/100`) and names the subset `domain`; the adapter wants
 * a non-negative integer id and `subset`, and flattens each row to 3x3 pairwise cells. Row order is
 * the official file order, renumbered 0..n-1, and the original id travels in `source_id`.
 */
export function normalizeRmBenchRelease(document: unknown): readonly unknown[] {
  const rows = requireArray(document, 'rm-bench release');
  return rows.map((entry, index) => {
    const row = requireRecord(entry, `rm-bench release[${String(index)}]`);
    const domain = row['domain'] ?? row['subset'];
    if (typeof domain !== 'string' || domain.trim() === '') {
      throw new RangeError(`rm-bench release[${String(index)}].domain: expected non-empty string`);
    }
    const sourceId = row['id'];
    return {
      id: index,
      subset: domain,
      ...(typeof sourceId === 'string' || typeof sourceId === 'number' ? { source_id: String(sourceId) } : {}),
      prompt: row['prompt'],
      chosen: row['chosen'],
      rejected: row['rejected'],
    };
  });
}

const SWE_PR_HEADER =
  'A code repository is available in the `/app` directory. Your task is to implement the changes necessary to satisfy the following Pull Request (PR) description:\n\n<pr_description>\n';
const SWE_PR_CONSTRAINTS =
  '\n</pr_description>\n\nConstraints:\n\n* Do not reference, look up, or copy existing solutions, external PRs, or online workarounds. The implementation must be entirely your own independent work.\n';

function testListText(value: unknown, label: string): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return JSON.stringify(value);
  throw new RangeError(`${label}: expected a JSON string or an array`);
}

/**
 * Build the SWE-bench Pro V2 fixture from the official parquet rows.
 *
 * The official release stores one row per instance with `problem_statement`, `requirements` and
 * `interface`; `instruction` is the task bundle's `instruction.md` assembled from those three
 * fields exactly as the official generator does, `task_toml` is the descriptor from the metadata
 * columns, and `tests_config` carries the three test columns. Rows are sorted by `instance_id`.
 */
export function buildSweBenchProFixture(rows: unknown): readonly unknown[] {
  const entries = requireArray(rows, 'swe-bench-pro release');
  const fixtures = entries.map((entry, index) => {
    const row = requireRecord(entry, `swe-bench-pro release[${String(index)}]`);
    const id = row['instance_id'];
    if (typeof id !== 'string' || id.trim() === '') {
      throw new RangeError(`swe-bench-pro release[${String(index)}].instance_id: expected non-empty string`);
    }
    const problem = row['problem_statement'];
    const requirements = row['requirements'];
    const interfaces = row['interface'];
    for (const [name, value] of [
      ['problem_statement', problem],
      ['requirements', requirements],
      ['interface', interfaces],
    ] as const) {
      if (typeof value !== 'string') {
        throw new RangeError(`swe-bench-pro ${id} ${name}: expected string`);
      }
    }
    const language = row['repo_language'];
    if (typeof language !== 'string' || language.trim() === '') {
      throw new RangeError(`swe-bench-pro ${id} repo_language: expected non-empty string`);
    }
    const version = typeof row['version'] === 'string' && row['version'] !== '' ? row['version'] : '2.0.0';
    const hard = row['hard'] === true ? 'true' : 'false';
    const taskToml = `schema_version = "1.4"\n\n[task]\nname = "swebench-pro/${id}"\nversion = "${version}"\n\n[metadata]\nlanguage = "${language}"\nhard = ${hard}\n`;
    const instruction = [
      SWE_PR_HEADER,
      problem as string,
      '\n\n## Requirements\n',
      requirements as string,
      '\n\n## New Interfaces\n',
      interfaces as string,
      SWE_PR_CONSTRAINTS,
    ].join('');
    const testsConfig = {
      fail_to_pass: testListText(row['fail_to_pass'], `swe-bench-pro ${id} fail_to_pass`),
      pass_to_pass: testListText(row['pass_to_pass'], `swe-bench-pro ${id} pass_to_pass`),
      selected_test_files_to_run: testListText(
        row['selected_test_files_to_run'],
        `swe-bench-pro ${id} selected_test_files_to_run`,
      ),
    };
    return {
      instance_id: id,
      task_toml: taskToml,
      instruction,
      tests_config: testsConfig,
    };
  });
  fixtures.sort((left, right) => {
    const a = String((left as Record<string, unknown>)['instance_id']);
    const b = String((right as Record<string, unknown>)['instance_id']);
    return a < b ? -1 : a > b ? 1 : 0;
  });
  return fixtures;
}

function emptyWhenAbsent(value: unknown): unknown {
  return value === undefined || value === null ? [] : value;
}

function normalizeTau2Task(entry: unknown, label: string): Record<string, unknown> {
  const row = requireRecord(entry, label);
  const criteria = requireRecord(row['evaluation_criteria'], `${label}.evaluation_criteria`);
  return {
    ...row,
    evaluation_criteria: {
      ...criteria,
      actions: emptyWhenAbsent(criteria['actions']),
      communicate_info: emptyWhenAbsent(criteria['communicate_info']),
      nl_assertions: emptyWhenAbsent(criteria['nl_assertions']),
      reward_basis: emptyWhenAbsent(criteria['reward_basis']),
    },
  };
}

export type Tau2Releases = {
  readonly airline: unknown;
  readonly retail: unknown;
  readonly telecom: unknown;
  readonly split: unknown;
};

/**
 * Normalize the tau2 interactive releases into the 278-task official base split.
 *
 * Airline (50) and retail (114) are kept in full; telecom contributes the ids named by
 * `split_tasks.json`'s `base` list (114), which is the split the official 278-task count names.
 * Null assertion and communication fields become empty arrays, which is what the adapter's
 * `requireStringArray` expects.
 */
export function normalizeTau2Release(releases: Tau2Releases): readonly unknown[] {
  const airline = requireArray(releases.airline, 'tau2 airline release');
  const retail = requireArray(releases.retail, 'tau2 retail release');
  const telecom = requireArray(releases.telecom, 'tau2 telecom release');
  const split = requireRecord(releases.split, 'tau2 telecom split');
  const base = requireArray(split['base'], 'tau2 telecom split.base');
  const baseIds = new Set<string>();
  for (const [index, value] of base.entries()) {
    if (typeof value !== 'string' || value === '') {
      throw new RangeError(`tau2 telecom split.base[${String(index)}]: expected non-empty string`);
    }
    baseIds.add(value);
  }
  const telecomBase = telecom.filter((entry, index) => {
    const row = requireRecord(entry, `tau2 telecom release[${String(index)}]`);
    const id = row['id'];
    if (typeof id !== 'string' || id === '') {
      throw new RangeError(`tau2 telecom release[${String(index)}].id: expected non-empty string`);
    }
    return baseIds.has(id);
  });
  if (telecomBase.length !== baseIds.size) {
    throw new RangeError(
      `tau2 telecom base split names ${String(baseIds.size)} tasks but the release matched ${String(telecomBase.length)}`,
    );
  }
  return [
    ...airline.map((entry, index) => normalizeTau2Task(entry, `tau2 airline release[${String(index)}]`)),
    ...retail.map((entry, index) => normalizeTau2Task(entry, `tau2 retail release[${String(index)}]`)),
    ...telecomBase.map((entry, index) => normalizeTau2Task(entry, `tau2 telecom release[${String(index)}]`)),
  ];
}

export type FullFixtureSource = {
  readonly lane: FullFixtureLane;
  readonly text: string;
};

export type FullFixtureManifestEntry = {
  readonly lane: FullFixtureLane;
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly tasks: number;
};

export type FullFixtureManifest = {
  readonly schema: 'microglia.full-fixtures/1';
  readonly fixtures: readonly FullFixtureManifestEntry[];
};

/** Build the manifest the workflow prints and commits beside the dispatch records. */
export function buildFullFixtureManifest(
  entries: readonly FullFixtureSource[],
  taskCounts: (lane: FullFixtureLane, text: string) => number,
): FullFixtureManifest {
  const fixtures = entries.map((entry) => ({
    lane: entry.lane,
    file: FULL_FIXTURE_FILES[entry.lane],
    bytes: Buffer.byteLength(entry.text, 'utf8'),
    sha256: fixtureSha256(entry.text),
    tasks: taskCounts(entry.lane, entry.text),
  }));
  return { schema: 'microglia.full-fixtures/1', fixtures };
}
