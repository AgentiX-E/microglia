/**
 * R491 readback command: the eight committed LongMemEval-S records in, one recomputable dose
 * record out.
 *
 *   pnpm eval:longmemeval-interference -- --write
 *   pnpm eval:longmemeval-interference -- --check
 *
 * The derived task metadata is the same fixture R488 derived from the official LongMemEval-S
 * release (`eval/fixtures/longmemeval-read-admission.json`): question id, type, official answer
 * session ids. `--write` and `--check` re-read every committed arm record, re-hash it, re-derive
 * each task's interference dose from its rendered pack, rebuild the record and compare bytes.
 * Zero model calls.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LME_INTERFERENCE_SCHEMA,
  buildLmeInterference,
  checkLmeInterference,
  deriveInterferenceRows,
  lmeInterferenceLines,
  type LmeInterferenceArm,
  type LmeInterferenceConfig,
  type LmeInterferenceInput,
  type LmeInterferenceRecord,
} from '../longmemeval-interference.js';
import {
  LME_READ_ADMISSION_SCHEMA,
  LME_READ_ADMISSION_FIXTURE_SHA256,
  type LmeReadAdmissionTask,
} from '../longmemeval-read-admission.js';
import { MEMORY_LANE_DISPATCH_SCHEMA } from '../memory-lane-dispatch.js';
import { repoRoot } from './lib.js';

const RESULT_DIR = process.env['POC_INTERFERENCE_RESULT_DIR'] ?? process.env['POC_RESULT_DIR'] ?? repoRoot('eval/results');
const FIXTURE = process.env['POC_INTERFERENCE_FIXTURE'] ?? repoRoot('eval/fixtures/longmemeval-read-admission.json');
const FIXTURE_REL = 'eval/fixtures/longmemeval-read-admission.json';
const RECORD_NAME = 'poc-longmemeval-interference-r491';

const CONFIG: LmeInterferenceConfig = {
  k0ShareGate: 0.7,
  doseGapPp: 10,
  doseAlpha: 0.01,
  replicationArms: 5,
  orderCausalGapPp: 10,
  orderCausalAlpha: 0.05,
  nextPairCny: 5.3237,
};

const PRIMARY = 'r486-window';
const TREATMENT = 'r486-polarity';

/** The eight committed 500-task LongMemEval-S arms; r486 is the fresh pair R486 bought. */
const ARMS: readonly { readonly id: string; readonly file: string }[] = [
  { id: 'r391-window', file: 'poc-memory-lane-full-lme-window-r391.json' },
  { id: 'r394-hybrid', file: 'poc-memory-lane-full-lme-window-hybrid-pre32-r394.json' },
  { id: 'r395-polarity', file: 'poc-memory-lane-full-lme-window-polarity-r395.json' },
  { id: 'r397-tail', file: 'poc-memory-lane-full-lme-window-polarity-tail-r397.json' },
  { id: 'r407-hybrid-polarity', file: 'poc-memory-lane-full-lme-window-hybrid-pre32-polarity-r407.json' },
  { id: 'r410-validity', file: 'poc-memory-lane-full-lme-polarity-validity-r410.json' },
  { id: 'r486-window', file: 'poc-memory-lane-full-lme-window-r486.json' },
  { id: 'r486-polarity', file: 'poc-memory-lane-full-lme-window-polarity-r486.json' },
];

type FixtureArm = {
  readonly id: string;
  readonly arm: string;
  readonly record: string;
  readonly sha256: string;
};

type Fixture = {
  readonly schema: string;
  readonly dataset: {
    readonly name: string;
    readonly tasks: number;
    readonly fixtureSha256: string;
  };
  readonly arms: readonly FixtureArm[];
  readonly tasks: readonly LmeReadAdmissionTask[];
};

type LaneItem = {
  readonly id: string;
  readonly pack: { readonly rendered: string };
  readonly correct: boolean;
};

type LaneRecord = {
  readonly schema: string;
  readonly lane: string;
  readonly arm: string;
  readonly items: readonly LaneItem[];
};

function fail(message: string): never {
  process.stderr.write(`[longmemeval-interference] ${message}\n`);
  process.exit(1);
}

function readText(path: string, name: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    fail(`cannot read ${name} ${path}`);
  }
}

function parseJson(text: string, name: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    fail(`${name} is not JSON`);
  }
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function flagOf(argv: readonly string[], name: string): string {
  const index = argv.indexOf(name);
  return index === -1 ? '' : (argv[index + 1] ?? '');
}

function armRecords(): { fixtureArm: FixtureArm; record: LaneRecord }[] {
  return ARMS.map((entry) => {
    const path = join(repoRoot('.'), 'eval/results', entry.file);
    const text = readText(path, `arm record ${entry.file}`);
    const record = parseJson(text, `arm record ${entry.file}`) as LaneRecord;
    if (record.schema !== MEMORY_LANE_DISPATCH_SCHEMA) {
      fail(`${entry.file} is not a ${MEMORY_LANE_DISPATCH_SCHEMA} record`);
    }
    if (record.lane !== 'longmemeval-s') fail(`${entry.file} is lane ${record.lane}, not longmemeval-s`);
    return {
      fixtureArm: { id: entry.id, arm: record.arm, record: `eval/results/${entry.file}`, sha256: sha256(text) },
      record,
    };
  });
}

function inputFromFixture(): LmeInterferenceInput {
  const text = readText(FIXTURE, 'fixture');
  const fixture = parseJson(text, 'fixture') as Fixture;
  if (fixture.schema !== LME_READ_ADMISSION_SCHEMA) {
    fail(`fixture is not a ${LME_READ_ADMISSION_SCHEMA} fixture`);
  }
  const loaded = armRecords();
  const arms: LmeInterferenceArm[] = fixture.arms.map((fixtureArm) => {
    const entry = loaded.find((candidate) => candidate.fixtureArm.id === fixtureArm.id);
    if (entry === undefined) fail(`fixture names arm ${fixtureArm.id}, which this command does not read`);
    if (entry.fixtureArm.sha256 !== fixtureArm.sha256) {
      fail(`arm record ${fixtureArm.record} changed since the fixture was derived; re-derive it`);
    }
    if (entry.fixtureArm.arm !== fixtureArm.arm) {
      fail(`arm record ${fixtureArm.record} now reads ${entry.fixtureArm.arm}, not ${fixtureArm.arm}`);
    }
    return {
      ...fixtureArm,
      rows: deriveInterferenceRows(
        fixture.tasks,
        entry.record.items.map((item) => ({ id: item.id, rendered: item.pack.rendered, correct: item.correct })),
      ),
    };
  });
  return {
    schema: LME_INTERFERENCE_SCHEMA,
    source: { path: FIXTURE_REL, sha256: sha256(text) },
    dataset: {
      name: fixture.dataset.name,
      tasks: fixture.tasks.length,
      fixtureSha256: LME_READ_ADMISSION_FIXTURE_SHA256,
    },
    config: CONFIG,
    primary: PRIMARY,
    treatment: TREATMENT,
    tasks: fixture.tasks,
    arms,
  };
}

function main(): void {
  const argv = process.argv.slice(2);
  const name = flagOf(argv, '--record') || RECORD_NAME;
  const recordFile = join(RESULT_DIR, `${name}.json`);
  const input = inputFromFixture();

  if (argv.includes('--check')) {
    let stored: unknown;
    try {
      stored = JSON.parse(readFileSync(recordFile, 'utf8'));
    } catch {
      fail(`no record at ${recordFile}. A check with nothing to check is not a pass: write it first.`);
    }
    const record = stored as LmeInterferenceRecord;
    if (record.schema !== LME_INTERFERENCE_SCHEMA) {
      fail(`'${recordFile}' is not a ${LME_INTERFERENCE_SCHEMA} record`);
    }
    try {
      checkLmeInterference(record, input);
    } catch (error) {
      fail((error as Error).message);
    }
    process.stdout.write(`[longmemeval-interference] ${name}: the verdict recomputes to itself\n`);
    return;
  }

  let record: LmeInterferenceRecord;
  try {
    record = buildLmeInterference(input);
  } catch (error) {
    fail((error as Error).message);
  }
  for (const line of lmeInterferenceLines(record)) process.stdout.write(`${line}\n`);
  if (argv.includes('--write')) {
    mkdirSync(dirname(recordFile), { recursive: true });
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`[longmemeval-interference] wrote ${recordFile}\n`);
  }
}

main();
