/**
 * Where the lanes think the repository root is.
 *
 * This test exists because of `sota` run 288. The monorepo move put every lane one directory deeper
 * (`src/eval/bin` became `packages/microglia/src/eval/bin`), and three lanes had encoded the old
 * depth as a count of `..` segments. Nothing failed until a paid dispatch ran: the job installed,
 * built, resolved the backbone, proved its credential, read the pre-registration — and then opened
 * `packages/eval/manifests/bird-dev.json`, a path that has never existed, before its first model
 * call. Every step that could have caught it earlier asked a question about something else.
 *
 * So the two facts a lane needs are asserted here rather than re-derived per lane: the root contains
 * the workspace manifest, and no lane says where the root is by counting segments.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT, repoRoot } from '../bin/lib.js';

const BIN = join(REPO_ROOT, 'packages', 'microglia', 'src', 'eval', 'bin');

describe('REPO_ROOT', () => {
  it('is the directory that defines the workspace', () => {
    expect(existsSync(join(REPO_ROOT, 'pnpm-workspace.yaml'))).toBe(true);
    expect(existsSync(join(REPO_ROOT, 'pnpm-lock.yaml'))).toBe(true);
  });

  it('holds the manifests the lanes open by name', () => {
    for (const name of ['bird-dev.json', 'bird-minidev.json', 'bird-train.json']) {
      expect(existsSync(join(REPO_ROOT, 'eval', 'manifests', name))).toBe(true);
    }
  });

  it('is the package root the build reads, not the directory above it', () => {
    expect(existsSync(join(REPO_ROOT, 'packages', 'microglia', 'package.json'))).toBe(true);
    expect(existsSync(join(REPO_ROOT, 'package.json'))).toBe(true);
  });

  it('anchors repoRoot to itself rather than to the process directory', () => {
    expect(repoRoot('.')).toBe(REPO_ROOT);
    expect(repoRoot('eval/manifests/bird-dev.json')).toBe(
      join(REPO_ROOT, 'eval', 'manifests', 'bird-dev.json'),
    );
  });
});

describe('the lanes under bin/', () => {
  const lanes = readdirSync(BIN).filter((name) => name.endsWith('.ts') && name !== 'lib.ts');

  it('reads a lane file for every lane', () => {
    expect(lanes.length).toBeGreaterThan(5);
  });

  /**
   * A `..` segment in a root binding is a claim about the depth of the file that makes it, and the
   * claim is checked by nothing until a run fails. Run 288 is the receipt: `join(ROOT, '..', '..',
   * '..')` was written for `src/eval/bin` and executed from `packages/microglia/src/eval/bin`, two
   * directories from the truth. The rule is that a lane names a path under the root, never a number
   * of hops to it.
   */
  it('never says where the root is by counting segments', () => {
    const offenders: string[] = [];
    for (const name of lanes) {
      const source = readFileSync(join(BIN, name), 'utf8');
      for (const line of source.split('\n')) {
        if (!/^\s*const (REPO|CACHE)\s*=/.test(line)) continue;
        if (/['"]\.\.['"]/.test(line)) offenders.push(`${name}: ${line.trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  /**
   * The same claim in its other form: `join(process.cwd(), 'eval', 'results')` names a repository
   * path and reads it through whatever directory the shell happened to be in. It works in CI, which
   * starts every step at the root, and it is the reason a lane run from elsewhere writes to a
   * directory that does not exist. Both forms were replaced; this is the half that would survive a
   * reviewer skimming the diff.
   */
  it('never builds a repository path out of the process directory', () => {
    const offenders: string[] = [];
    for (const name of lanes) {
      const source = readFileSync(join(BIN, name), 'utf8');
      for (const line of source.split('\n')) {
        if (/join\(process\.cwd\(\)/.test(line)) offenders.push(`${name}: ${line.trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('takes the root from the resolver in every lane that names one', () => {
    const named = lanes.filter((name) =>
      /^\s*const REPO\s*=/m.test(readFileSync(join(BIN, name), 'utf8')),
    );
    // The lanes that hold a root at all. A new lane joins this list or imports the resolver; the
    // count is the statement that the move touched every one of them.
    expect(named.sort()).toEqual([
      'aggregate-screen.ts',
      'ceiling.ts',
      'identity-replay.ts',
      'signature-slice.ts',
      'sota-bird.ts',
      'split-precheck.ts',
      'tau2-driver.ts',
      'template-probe.ts',
    ]);
    for (const name of named) {
      const source = readFileSync(join(BIN, name), 'utf8');
      expect(source, name).toMatch(/const REPO\s*=\s*(REPO_ROOT|repoRoot\('\.'\));/);
    }
  });
});
