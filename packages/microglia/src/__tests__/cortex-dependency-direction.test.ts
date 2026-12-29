/**
 * R474d — the product side takes cortex as a runtime port, never as a package dependency.
 *
 * `@agentix-e/cortex-*` is not on npm. That is a fact about the registry, not a release blocker for
 * microglia: the publishable packages carry no cortex dependency, import no cortex module, and ship
 * built JavaScript that imports none. What couples the two is a structural storage contract plus a
 * host-provided object (`CortexStorage`), so a host hands cortex in at runtime and microglia can be
 * built, tested and published on its own schedule. The conformance lane in `cortex.yml` clones and
 * builds cortex only to check that contract drift is noticed — it is development CI, not a shipping
 * dependency. Each sentence is asserted here so it stays true.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const UNITS = ['microglia', 'ui', 'server'] as const;

function manifest(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(ROOT, path), 'utf8')) as Record<string, unknown>;
}

function walk(dir: string, keep: (file: string) => boolean): string[] {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      if (entry === '__tests__' || entry === 'eval' || entry === 'node_modules') continue;
      files.push(...walk(path, keep));
    } else if (keep(entry)) {
      files.push(path);
    }
  }
  return files;
}

/** Production source under `packages/<unit>/src`: no tests, no eval lane, no build output. */
function productionSources(): string[] {
  return UNITS.flatMap((unit) =>
    walk(join(ROOT, 'packages', unit, 'src'), (name) => name.endsWith('.ts') || name.endsWith('.tsx')),
  );
}

/** Runtime JavaScript in the three build outputs. */
function builtJavascript(): string[] {
  return UNITS.flatMap((unit) =>
    walk(join(ROOT, 'packages', unit, 'dist'), (name) => name.endsWith('.js')),
  );
}

const CORTEX_IMPORT = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"]@agentix-e\/cortex/;

describe('cortex is a runtime port on the product side, not a package dependency', () => {
  it('declares no cortex package in any publishable manifest', () => {
    for (const unit of UNITS) {
      const pkg = manifest(`packages/${unit}/package.json`);
      for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies', 'devDependencies']) {
        const deps = (pkg[field] ?? {}) as Record<string, string>;
        const offending = Object.keys(deps).filter((name) => name.startsWith('@agentix-e/cortex'));
        expect(offending, `${unit} ${field}`).toEqual([]);
      }
    }
  });

  it('never imports the cortex package from production source', () => {
    const files = productionSources();
    // The scan has to look at real files; an empty set would make every later assertion vacuous.
    expect(files.some((file) => file.endsWith('cortex-contract.ts'))).toBe(true);
    const offenders = files
      .filter((file) => CORTEX_IMPORT.test(readFileSync(file, 'utf8')))
      .map((file) => relative(ROOT, file).replaceAll('\\', '/'));
    expect(offenders).toEqual([]);
  });

  it('ships built JavaScript with no runtime import of the cortex package', () => {
    const files = builtJavascript();
    expect(files.length).toBeGreaterThan(0);
    const offenders = files
      .filter((file) => CORTEX_IMPORT.test(readFileSync(file, 'utf8')))
      .map((file) => relative(ROOT, file).replaceAll('\\', '/'));
    expect(offenders).toEqual([]);
  });

  it('keeps the structural storage contract as the injection seam', () => {
    const contract = readFileSync(
      join(ROOT, 'packages/microglia/src/memory/cortex-contract.ts'),
      'utf8',
    );
    expect(contract).toContain('export interface CortexStorage');
    expect(contract).toContain('export type CortexMemoryValue');
    expect(contract).toContain('export function toCortexMemory');
    // The port is satisfied by whatever object the host passes in, including a plain test double.
    const journal = readFileSync(
      join(ROOT, 'packages/microglia/src/memory/cortex-journal.ts'),
      'utf8',
    );
    expect(journal).toContain('CortexJournalOptions');
    expect(journal).toContain('storage: CortexStorage');
    expect(journal).toContain("from './cortex-contract.js'");
  });
});
