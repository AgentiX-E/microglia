/**
 * The barrel must stay importable where `node:` does not exist.
 *
 * On 2026-12-13 a closure walk over `packages/microglia/src/index.ts` reached `node:fs/promises`: the
 * memory entry re-exported `JsonlJournal` and `MemoryJournal` as values, so a browser bundle, an
 * edge worker, or any bundler configured to refuse builtins pulled the filesystem in behind a
 * port that is supposed to be portable. Nothing failed, because every consumer that existed at the
 * time ran on Node.
 *
 * The fix moved both classes to `./memory/node` and left `./memory` exporting the `Journal`
 * *interface* only. These tests are the regression guard: they walk the real graph, so a
 * re-export added later fails here rather than in a downstream bundler.
 */
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { JsonlJournal } from '../memory/node.js';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Import specifiers, with comments stripped first so prose cannot pass for an import. */
function specifiersOf(file: string): string[] {
  const text = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
  const out: string[] = [];
  const patterns = [
    /(?:^|\n)\s*import\s+(?:[^'";\n]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /(?:^|\n)\s*export\s+(?:\*|\{[^}]*\})\s*(?:as\s+\w+\s*)?from\s+['"]([^'"]+)['"]/g,
    /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) for (const match of text.matchAll(pattern)) out.push(match[1]);
  return out;
}

function closure(entry: string): { files: string[]; nodeSpecifiers: string[] } {
  const seen = new Set<string>();
  const nodeSpecifiers = new Set<string>();
  const stack = [entry];
  while (stack.length) {
    const file = stack.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const spec of specifiersOf(file)) {
      if (spec.startsWith('node:')) {
        nodeSpecifiers.add(`${spec} (${file.replace(SRC, '')})`);
        continue;
      }
      if (!spec.startsWith('.')) continue;
      const base = resolve(dirname(file), spec.replace(/\.js$/, ''));
      for (const candidate of [`${base}.ts`, join(base, 'index.ts')]) {
        try {
          if (statSync(candidate).isFile()) stack.push(candidate);
        } catch {
          /* the candidate does not exist; the other one might */
        }
      }
    }
  }
  return { files: [...seen], nodeSpecifiers: [...nodeSpecifiers].sort() };
}

const walker = closure(join(SRC, 'index.ts'));

describe('the portable closure', () => {
  it('walks a real graph rather than an empty one', () => {
    expect(walker.files.length).toBeGreaterThan(50);
    expect(walker.files.some((f) => f.endsWith(join('protocol', 'index.ts')))).toBe(true);
  });

  it('reaches no node: specifier from the barrel', () => {
    expect(walker.nodeSpecifiers).toEqual([]);
  });

  it('keeps the filesystem journal on its own entry', () => {
    const nodeEntry = join(SRC, 'memory', 'node.ts');
    expect(statSync(nodeEntry).isFile()).toBe(true);
    expect(closure(nodeEntry).nodeSpecifiers.length).toBeGreaterThan(0);
    expect(typeof JsonlJournal).toBe('function');
  });

  it('does not re-export the filesystem classes from the portable memory entry', () => {
    const text = readFileSync(join(SRC, 'memory', 'index.ts'), 'utf8');
    expect(text).not.toMatch(/export\s*\{[^}]*\bJsonlJournal\b/);
    expect(text).not.toMatch(/export\s*\{[^}]*\bjsonlJournalPath\b/);
    expect(text).not.toMatch(/from '\.\/journal\.js'/);
  });

  it('keeps every portable entry free of node: specifiers, not just the barrel', () => {
    // The merge put the gate instrument and the wire contracts on their own entries. Both are
    // documented as bundleable for a browser or an edge worker, so the walk starts at each entry
    // rather than trusting that the barrel's closure happens to cover them.
    for (const entry of [
      'index.ts',
      join('protocol', 'index.ts'),
      join('capture', 'index.ts'),
      join('apply', 'index.ts'),
      join('distill', 'index.ts'),
      join('memory', 'index.ts'),
      join('transport', 'index.ts'),
      join('browser', 'index.ts'),
    ]) {
      expect(closure(join(SRC, entry)).nodeSpecifiers, entry).toEqual([]);
    }
  });

  it('detects a node: import when one is present (the walker can fail)', () => {
    const journal = closure(join(SRC, 'memory', 'journal.ts'));
    expect(journal.nodeSpecifiers.length).toBeGreaterThan(0);
  });
});
