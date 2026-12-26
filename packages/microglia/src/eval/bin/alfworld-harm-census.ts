/**
 * R435: build or check the harm census of the R434 three-arm retriever run.
 *
 *   pnpm eval:alfworld-harm-census -- --write --slices <dir of arm-*.json shards>
 *   pnpm eval:alfworld-harm-census -- --check
 *
 * `--write` compacts the archived shards into `eval/results/history/alfworld-audit-r434.json`, then
 * derives the census record from that audit and the two committed readings. `--check` re-derives the
 * record from the committed files and refuses a byte of drift. No model is called on either path.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import {
  buildHarmAudit,
  buildHarmCensus,
  harmCensusLine,
  type HarmCensusRecord,
  type ShardInput,
} from '../alfworld-harm-census.js';
import { repoRoot } from './lib.js';

const RECORD_NAME = 'poc-alfworld-harm-census-r435';
const AUDIT_PATH = 'eval/results/history/alfworld-audit-r434.json';
const R426_PATH = 'eval/results/history/alfworld-r426-reading.json';
const R434_PATH = 'eval/results/history/alfworld-r434-reading.json';
const AUDIT_ID = 'alfworld-audit-r434';
const RUN = 51838892681;
const COMMAND = 'pnpm eval:alfworld-harm-census -- --write --slices <dir of arm-*.json shards>';

const RESULT_DIR = process.env['POC_HARM_CENSUS_RESULT_DIR'] ?? repoRoot('eval/results');
const SOURCE_ROOT = process.env['POC_HARM_CENSUS_SOURCE_ROOT'] ?? '';

function fail(message: string): never {
  process.stderr.write(`[alfworld-harm-census] ${message}\n`);
  process.exit(1);
}

function flag(argv: readonly string[], name: string, fallback: string): string {
  const index = argv.indexOf(name);
  return index === -1 ? fallback : (argv[index + 1] ?? fallback);
}

function sourcePath(path: string): string {
  if (isAbsolute(path)) return path;
  return SOURCE_ROOT === '' ? repoRoot(path) : join(SOURCE_ROOT, path);
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function readText(path: string, what: string): string {
  const full = sourcePath(path);
  try {
    return readFileSync(full, 'utf8');
  } catch (error) {
    fail(`cannot read ${what} at ${path}: ${String(error).slice(0, 160)}`);
  }
}

function readJson(path: string, what: string): unknown {
  const text = readText(path, what);
  try {
    return JSON.parse(text);
  } catch (error) {
    fail(`${what} at ${path} is not JSON: ${String(error).slice(0, 160)}`);
  }
}

function shardsIn(directory: string): ShardInput[] {
  const full = sourcePath(directory);
  if (!existsSync(full)) fail(`no shard directory at ${directory}`);
  const names = readdirSync(full)
    .filter((name) => name.startsWith('arm-') && name.endsWith('.json'))
    .sort();
  if (names.length === 0) fail(`no arm-*.json shards in ${directory}`);
  return names.map((name) => {
    const text = readText(join(directory, name), `shard ${name}`);
    return { name, sha256: sha256(text), text };
  });
}

function buildRecord(argv: readonly string[], auditText: string, auditPath: string): HarmCensusRecord {
  const r426Text = readText(flag(argv, '--r426', R426_PATH), 'the R426 reading');
  const r434Text = readText(flag(argv, '--r434', R434_PATH), 'the R434 reading');
  let r426: unknown;
  let r434: unknown;
  try {
    r426 = JSON.parse(r426Text);
    r434 = JSON.parse(r434Text);
  } catch (error) {
    fail(`a reading is not JSON: ${String(error).slice(0, 160)}`);
  }
  try {
    return buildHarmCensus({
      id: RECORD_NAME,
      command: COMMAND,
      sources: [
        { path: auditPath, sha256: sha256(auditText) },
        { path: flag(argv, '--r426', R426_PATH), sha256: sha256(r426Text) },
        { path: flag(argv, '--r434', R434_PATH), sha256: sha256(r434Text) },
      ],
      audit: JSON.parse(auditText),
      r426,
      r434,
    });
  } catch (error) {
    fail((error as Error).message);
  }
}

function outPath(argv: readonly string[]): string {
  const named = flag(argv, '--out', '');
  if (named !== '') return named;
  return RESULT_DIR === repoRoot('eval/results')
    ? join(repoRoot('eval/results'), `${RECORD_NAME}.json`)
    : join(RESULT_DIR, `${RECORD_NAME}.json`);
}

function main(): void {
  const argv = process.argv.slice(2);
  const auditPath = flag(argv, '--audit', AUDIT_PATH);
  const check = argv.includes('--check');
  const write = argv.includes('--write');
  if (check && write) fail('--write and --check are exclusive');
  if (!check && !write) fail('name --write or --check');
  if (write) {
    const slices = flag(argv, '--slices', '');
    if (slices === '') fail('--write needs --slices <dir of arm-*.json shards> to compact the audit from');
    let auditText: string;
    try {
      const audit = buildHarmAudit({
        id: AUDIT_ID,
        run: Number(flag(argv, '--run', String(RUN))),
        shards: shardsIn(slices),
      });
      auditText = `${JSON.stringify(audit, null, 2)}\n`;
    } catch (error) {
      fail((error as Error).message);
    }
    mkdirSync(dirname(sourcePath(auditPath)), { recursive: true });
    writeFileSync(sourcePath(auditPath), auditText, 'utf8');
    const record = buildRecord(argv, auditText, auditPath);
    const target = outPath(argv);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    process.stdout.write(`${harmCensusLine(record)}\n[alfworld-harm-census] wrote ${auditPath} and ${target}\n`);
    return;
  }
  const auditText = readText(auditPath, 'the harm audit');
  const rebuilt = buildRecord(argv, auditText, auditPath);
  const text = `${JSON.stringify(rebuilt, null, 2)}\n`;
  const target = outPath(argv);
  let stored: string;
  try {
    stored = readFileSync(sourcePath(target), 'utf8');
  } catch {
    fail(`no record at ${target}: a check with nothing to check is not a pass; write it first`);
  }
  if (stored !== text) {
    fail(`${target} does not recompute to itself: rebuild it with --write and read the diff as the change`);
  }
  process.stdout.write(`${harmCensusLine(rebuilt)}\n[alfworld-harm-census] ${target}: the census recomputes to itself\n`);
}

main();
