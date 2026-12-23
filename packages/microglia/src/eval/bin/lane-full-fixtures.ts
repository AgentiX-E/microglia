/**
 * Build the six full-split lane fixtures from the official public releases.
 *
 *   pnpm eval:lane-full-fixtures -- --out-dir "$RUNNER_TEMP/full-fixtures"
 *   pnpm eval:lane-full-fixtures -- --lanes longmemeval-s,locomo10 --out-dir /tmp/full --source-dir /tmp/releases
 *
 * The workflow runs this before a full dispatch; `--source-dir` lets a local check reuse already
 * downloaded release files instead of hitting the network. Every fixture is parsed through the same
 * adapter the dispatch uses, and its task count is checked against the official split size, so a
 * fixture that moved or normalized wrong fails here rather than after money is spent.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { longMemEvalTasks, locomoTasks } from '../memory-lane-adapters.js';
import { judgeBenchTasks, rmBenchTasks } from '../judge-lane-adapters.js';
import { sweBenchProTasks, tau2InteractiveTasks } from '../agent-lane-adapters.js';
import {
  FULL_FIXTURE_FILES,
  FULL_FIXTURE_LANES,
  FULL_FIXTURE_TASKS,
  buildFullFixtureManifest,
  buildSweBenchProFixture,
  mergeJudgeBenchRelease,
  normalizeLocomoRelease,
  normalizeLongMemEvalRelease,
  normalizeRmBenchRelease,
  normalizeTau2Release,
  type FullFixtureLane,
  type FullFixtureSource,
} from '../lane-full-fixtures.js';

type SourceKey =
  | 'lme'
  | 'locomo'
  | 'judgeGpt'
  | 'judgeClaude'
  | 'rm'
  | 'swe'
  | 'tauAirline'
  | 'tauRetail'
  | 'tauTelecom'
  | 'tauSplit';

type SourceSpec = {
  readonly cache: string;
  readonly urls: readonly string[];
};

const SOURCES: Readonly<Record<SourceKey, SourceSpec>> = {
  lme: {
    cache: 'longmemeval_s_cleaned.json',
    urls: [
      'https://hf-mirror.com/datasets/xiaowu0162/longmemeval-cleaned/resolve/main/longmemeval_s_cleaned.json',
      'https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned/resolve/main/longmemeval_s_cleaned.json',
    ],
  },
  locomo: {
    cache: 'locomo10.json',
    urls: [
      'https://raw.githubusercontent.com/snap-research/locomo/main/data/locomo10.json',
      'https://github.com/snap-research/locomo/raw/main/data/locomo10.json',
    ],
  },
  judgeGpt: {
    cache: 'gpt-00000-of-00001.jsonl',
    urls: [
      'https://hf-mirror.com/datasets/ScalerLab/JudgeBench/resolve/main/data/gpt-00000-of-00001.jsonl',
      'https://huggingface.co/datasets/ScalerLab/JudgeBench/resolve/main/data/gpt-00000-of-00001.jsonl',
    ],
  },
  judgeClaude: {
    cache: 'claude-00000-of-00001.jsonl',
    urls: [
      'https://hf-mirror.com/datasets/ScalerLab/JudgeBench/resolve/main/data/claude-00000-of-00001.jsonl',
      'https://huggingface.co/datasets/ScalerLab/JudgeBench/resolve/main/data/claude-00000-of-00001.jsonl',
    ],
  },
  rm: {
    cache: 'total_dataset.json',
    urls: [
      'https://hf-mirror.com/datasets/THU-KEG/RM-Bench/resolve/main/total_dataset.json',
      'https://huggingface.co/datasets/THU-KEG/RM-Bench/resolve/main/total_dataset.json',
    ],
  },
  swe: {
    cache: 'swe-bench-pro-v2.parquet',
    urls: [
      'https://hf-mirror.com/datasets/ScaleAI/SWE-bench_Pro/resolve/main/data/default/test-00000-of-00001.parquet',
      'https://huggingface.co/datasets/ScaleAI/SWE-bench_Pro/resolve/main/data/default/test-00000-of-00001.parquet',
    ],
  },
  tauAirline: {
    cache: 'tau2-airline.json',
    urls: [
      'https://raw.githubusercontent.com/sierra-research/tau2-bench/main/data/tau2/domains/airline/tasks.json',
      'https://github.com/sierra-research/tau2-bench/raw/main/data/tau2/domains/airline/tasks.json',
    ],
  },
  tauRetail: {
    cache: 'tau2-retail.json',
    urls: [
      'https://raw.githubusercontent.com/sierra-research/tau2-bench/main/data/tau2/domains/retail/tasks.json',
      'https://github.com/sierra-research/tau2-bench/raw/main/data/tau2/domains/retail/tasks.json',
    ],
  },
  tauTelecom: {
    cache: 'tau2-telecom.json',
    urls: [
      'https://raw.githubusercontent.com/sierra-research/tau2-bench/main/data/tau2/domains/telecom/tasks.json',
      'https://github.com/sierra-research/tau2-bench/raw/main/data/tau2/domains/telecom/tasks.json',
    ],
  },
  tauSplit: {
    cache: 'telecom_split_tasks.json',
    urls: [
      'https://raw.githubusercontent.com/sierra-research/tau2-bench/main/data/tau2/domains/telecom/split_tasks.json',
      'https://github.com/sierra-research/tau2-bench/raw/main/data/tau2/domains/telecom/split_tasks.json',
    ],
  },
};

const LANE_SOURCES: Readonly<Record<FullFixtureLane, readonly SourceKey[]>> = {
  'longmemeval-s': ['lme'],
  locomo10: ['locomo'],
  judgebench: ['judgeGpt', 'judgeClaude'],
  'rm-bench': ['rm'],
  'swe-bench-pro-v2': ['swe'],
  'tau2-interactive': ['tauAirline', 'tauRetail', 'tauTelecom', 'tauSplit'],
};

function fail(message: string): never {
  process.stderr.write(`[lane-full-fixtures] ${message}\n`);
  process.exit(1);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function download(url: string): Promise<Buffer> {
  let last = '';
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { 'user-agent': 'microglia-full-fixtures/1' },
        signal: AbortSignal.timeout(300_000),
        redirect: 'follow',
      });
      if (!response.ok) {
        last = `status ${String(response.status)}`;
      } else {
        const body = Buffer.from(await response.arrayBuffer());
        if (body.length === 0) last = 'empty body';
        else return body;
      }
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    if (attempt < 3) await sleep(2_000 * attempt);
  }
  throw new RangeError(`cannot download ${url}: ${last}`);
}

async function loadSource(source: SourceKey, sourceDir: string | undefined): Promise<Buffer> {
  const spec = SOURCES[source];
  if (sourceDir !== undefined) {
    const path = join(sourceDir, spec.cache);
    if (existsSync(path)) return readFileSync(path);
  }
  let last = '';
  for (const url of spec.urls) {
    try {
      return await download(url);
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
  }
  throw new RangeError(`cannot load release ${spec.cache}: ${last}`);
}

const SWE_PARQUET_SCRIPT = `
import json, sys
try:
    import pyarrow.parquet as pq
except ModuleNotFoundError:
    sys.stderr.write("pyarrow is required to read the SWE-bench Pro parquet release\\n")
    sys.exit(2)
rows = pq.read_table(sys.argv[1]).to_pylist()
columns = [
    "instance_id",
    "problem_statement",
    "requirements",
    "interface",
    "repo_language",
    "version",
    "hard",
    "fail_to_pass",
    "pass_to_pass",
    "selected_test_files_to_run",
]
sys.stdout.write(json.dumps([{key: row.get(key) for key in columns} for row in rows], ensure_ascii=False))
`;

function parquetRows(path: string): unknown {
  const result = spawnSync('python3', ['-c', SWE_PARQUET_SCRIPT, path], {
    encoding: 'utf8',
    maxBuffer: 200 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new RangeError(`cannot read parquet release: ${(result.stderr || '').trim() || String(result.error)}`);
  }
  try {
    return JSON.parse(result.stdout) as unknown;
  } catch {
    throw new RangeError('parquet release extraction did not produce JSON');
  }
}

function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new RangeError(`${label} is not JSON`);
  }
}

async function buildLane(
  lane: FullFixtureLane,
  sourceDir: string | undefined,
): Promise<FullFixtureSource> {
  const sources = LANE_SOURCES[lane];
  const loaded = new Map<SourceKey, Buffer>();
  for (const source of sources) loaded.set(source, await loadSource(source, sourceDir));
  let fixture: unknown;
  switch (lane) {
    case 'longmemeval-s':
      fixture = normalizeLongMemEvalRelease(
        parseJson(loaded.get('lme')!.toString('utf8'), 'longmemeval release'),
      );
      break;
    case 'locomo10':
      fixture = normalizeLocomoRelease(parseJson(loaded.get('locomo')!.toString('utf8'), 'locomo release'));
      break;
    case 'judgebench':
      fixture = mergeJudgeBenchRelease(
        loaded.get('judgeGpt')!.toString('utf8'),
        loaded.get('judgeClaude')!.toString('utf8'),
      );
      break;
    case 'rm-bench':
      fixture = normalizeRmBenchRelease(parseJson(loaded.get('rm')!.toString('utf8'), 'rm-bench release'));
      break;
    case 'swe-bench-pro-v2': {
      const parquetPath = join(process.env['TMPDIR'] ?? '/tmp', 'microglia-swe-bench-pro-v2.parquet');
      writeFileSync(parquetPath, loaded.get('swe')!);
      fixture = buildSweBenchProFixture(parquetRows(parquetPath));
      break;
    }
    case 'tau2-interactive':
      fixture = normalizeTau2Release({
        airline: parseJson(loaded.get('tauAirline')!.toString('utf8'), 'tau2 airline release'),
        retail: parseJson(loaded.get('tauRetail')!.toString('utf8'), 'tau2 retail release'),
        telecom: parseJson(loaded.get('tauTelecom')!.toString('utf8'), 'tau2 telecom release'),
        split: parseJson(loaded.get('tauSplit')!.toString('utf8'), 'tau2 telecom split'),
      });
      break;
  }
  return { lane, text: `${JSON.stringify(fixture)}\n` };
}

function countTasks(lane: FullFixtureLane, text: string): number {
  const document = parseJson(text, `${lane} fixture`);
  switch (lane) {
    case 'longmemeval-s':
      return longMemEvalTasks(document).length;
    case 'locomo10':
      return locomoTasks(document).length;
    case 'judgebench':
      return judgeBenchTasks(document).length;
    case 'rm-bench':
      return rmBenchTasks(document).length;
    case 'swe-bench-pro-v2':
      return sweBenchProTasks(document).length;
    case 'tau2-interactive':
      return tau2InteractiveTasks(document).length;
  }
}

function lanesOf(raw: string): FullFixtureLane[] {
  if (raw === '') return [...FULL_FIXTURE_LANES];
  const lanes: FullFixtureLane[] = [];
  for (const item of raw.split(',')) {
    const lane = item.trim();
    const known = FULL_FIXTURE_LANES.find((candidate) => candidate === lane);
    if (known === undefined) fail(`unknown full fixture lane: ${lane}`);
    if (!lanes.includes(known)) lanes.push(known);
  }
  return lanes;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1]! : '';
  };
  const outDir = flag('--out-dir');
  if (outDir === '') fail('--out-dir <dir> is required');
  const sourceDir = flag('--source-dir') || undefined;
  const lanes = lanesOf(flag('--lanes'));
  mkdirSync(outDir, { recursive: true });
  const entries: FullFixtureSource[] = [];
  for (const lane of lanes) {
    const entry = await buildLane(lane, sourceDir);
    writeFileSync(join(outDir, FULL_FIXTURE_FILES[lane]), entry.text, 'utf8');
    entries.push(entry);
  }
  const manifest = buildFullFixtureManifest(entries, countTasks);
  for (const fixture of manifest.fixtures) {
    const expected = FULL_FIXTURE_TASKS[fixture.lane];
    if (fixture.tasks !== expected) {
      fail(`${fixture.lane}: expected ${String(expected)} tasks, parsed ${String(fixture.tasks)}`);
    }
    process.stdout.write(
      `[lane-full-fixtures] lane=${fixture.lane} file=${fixture.file} bytes=${String(fixture.bytes)} sha256=${fixture.sha256} tasks=${String(fixture.tasks)}\n`,
    );
  }
  writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  process.stdout.write(`[lane-full-fixtures] manifest=${join(outDir, 'manifest.json')}\n`);
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});

