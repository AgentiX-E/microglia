#!/usr/bin/env node
/**
 * The word-level boundary of the evaluator layer.
 *
 * The coupling ledger proves that `evaluator` imports only `protocol`; it does not prove that the
 * layer stays silent about what a host measures. A product module that names a benchmark, a
 * database or a downstream project in code, types, errors, tests or comments has quietly stopped
 * being generic, and no import graph would notice. This script scans the evaluator layer and its
 * three protocol modules against a denylist of downstream domain nouns.
 *
 * The denylist lives here, never in package code. A built-in positive control runs on every
 * invocation: a scanner that matches nothing at all would look exactly like a clean tree, so the
 * probe string must be flagged and the clean probe string must not.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(new URL('..', import.meta.url).pathname);
const TARGETS = [
  'packages/microglia/src/evaluator',
  'packages/microglia/src/protocol/evaluator-program.ts',
  'packages/microglia/src/protocol/preference.ts',
  'packages/microglia/src/protocol/evaluator-trace.ts',
];
const DENYLIST = [
  'nl2sql',
  'text2sql',
  'text-to-sql',
  'text2charts',
  'data2charts',
  'sql',
  'sqlite',
  'postgres',
  'mysql',
  'cortex',
  'spider',
  'bird',
  'alfworld',
  'webshop',
  'scienceworld',
  'appworld',
  'chart',
];
const PATTERN = new RegExp(`\\b(?:${DENYLIST.join('|')})\\b`, 'gi');

function collect(rel) {
  const full = join(ROOT, rel);
  const stats = statSync(full);
  if (stats.isFile()) return [rel];
  const out = [];
  for (const entry of readdirSync(full, { withFileTypes: true })) {
    const child = `${rel}/${entry.name}`;
    if (entry.isDirectory()) out.push(...collect(child));
    else if (entry.name.endsWith('.ts')) out.push(child);
  }
  return out;
}

const probeHit = new RegExp(PATTERN.source, 'i').test("const name = 'nl2sql';");
const probeClean = !new RegExp(PATTERN.source, 'i').test("const task = 'summarize the paragraph';");
if (!probeHit || !probeClean) {
  process.stderr.write('generic vocabulary: positive control failed (scanner is inert)\n');
  process.exit(1);
}

const files = TARGETS.flatMap((target) => collect(target));
let hits = 0;
for (const file of files) {
  const text = readFileSync(join(ROOT, file), 'utf8');
  for (const match of text.matchAll(PATTERN)) {
    hits += 1;
    const line = text.slice(0, match.index ?? 0).split('\n').length;
    process.stderr.write(`generic vocabulary: ${relative(ROOT, join(ROOT, file))}:${String(line)} names ${String(match[0])}\n`);
  }
}
if (hits > 0) process.exit(1);
process.stdout.write(`generic vocabulary: ${String(files.length)} files, 0 hits (positive control flagged)\n`);
