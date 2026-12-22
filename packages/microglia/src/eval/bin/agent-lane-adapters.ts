/**
 * Agent lane adapter command: two real public samples in, one recomputable contract readback out.
 *
 *   pnpm eval:agent-lane-adapters -- --record poc-agent-lane-adapters-r375 --write
 *   pnpm eval:agent-lane-adapters -- --check --record poc-agent-lane-adapters-r375
 *
 * Counts, ordering, prompt placement, reply parsing and structural checks are recomputed from
 * the committed fixture bytes; no container, simulator, model, embedding or network.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENT_LANE_SCHEMA, buildAgentLaneReadback, agentLaneReadbackLines, type AgentLaneReadback } from '../agent-lane-adapters.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULT_DIR =
  process.env['POC_LANE_RESULT_DIR'] ??
  process.env['POC_RESULT_DIR'] ??
  join(HERE, '../../../../../eval/results');
const SWEBENCH_FIXTURE =
  process.env['POC_SWEBENCH_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/lanes/swebench-pro-v2-sample.json');
const TAU2_FIXTURE =
  process.env['POC_TAU2_FIXTURE'] ??
  join(HERE, '../../../../../eval/fixtures/lanes/tau2-interactive-sample.json');
const RECORD_NAME = 'poc-agent-lane-adapters-r375';

function fail(message: string): never {
  process.stderr.write(`[agent-lane-adapters] ${message}\n`);
  process.exit(1);
}

function readText(path: string, label: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    fail(`cannot read ${label} ${path}`);
  }
}

function main(): void {
  const argv = process.argv.slice(2);
  const flag = (name: string): string => {
    const index = argv.indexOf(name);
    return index >= 0 && index + 1 < argv.length ? argv[index + 1]! : '';
  };
  const has = (name: string): boolean => argv.includes(name);
  const recordName = flag('--record') || RECORD_NAME;
  const sweBenchText = readText(SWEBENCH_FIXTURE, 'swebench fixture');
  const tau2Text = readText(TAU2_FIXTURE, 'tau2 fixture');
  const record = buildAgentLaneReadback(sweBenchText, tau2Text);

  if (has('--check')) {
    const text = readText(join(RESULT_DIR, `${recordName}.json`), 'record');
    let stored: AgentLaneReadback;
    try {
      stored = JSON.parse(text) as AgentLaneReadback;
    } catch {
      fail(`record ${recordName} is not JSON`);
    }
    if (stored.schema !== AGENT_LANE_SCHEMA) {
      fail(`record schema mismatch: expected ${AGENT_LANE_SCHEMA}, got ${String(stored.schema)}`);
    }
    if (JSON.stringify(stored) !== JSON.stringify(record)) {
      fail(`record ${recordName} drifted from its fixture recompute`);
    }
    for (const line of agentLaneReadbackLines(stored)) process.stdout.write(`${line}\n`);
    process.stdout.write('byte-for-byte recompute: ok\n');
    return;
  }

  if (has('--write')) {
    mkdirSync(RESULT_DIR, { recursive: true });
    writeFileSync(join(RESULT_DIR, `${recordName}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  }
  for (const line of agentLaneReadbackLines(record)) process.stdout.write(`${line}\n`);
  if (has('--write')) process.stdout.write(`wrote ${recordName}.json\n`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
