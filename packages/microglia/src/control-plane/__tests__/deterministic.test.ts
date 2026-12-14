/**
 * The two entries are deterministic by construction, and this is the construction check.
 *
 * A pure function is one whose answer depends on its arguments. In TypeScript that is a claim about
 * symbols, not about types: `Date.now()` inside a decision compiles perfectly and makes yesterday's
 * replay disagree with today's. So the symbols are banned from the source and the ban is scanned —
 * including a planted line, so a scanner that stopped matching fails here rather than passing silently.
 *
 * `node:` is banned in `./store` for a second reason: the adapter is bundled for the browser, and a
 * filesystem import in a shared module is a build error in someone's page rather than in this repository.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(process.cwd(), 'packages/microglia/src');

const FORBIDDEN: readonly { readonly pattern: RegExp; readonly why: string }[] = [
  { pattern: /\bDate\.now\b/, why: 'reads the clock' },
  { pattern: /\bMath\.random\b/, why: 'reads a random source' },
  { pattern: /crypto\.randomUUID/, why: 'reads a random source' },
  { pattern: /process\.env/, why: 'reads the environment' },
  { pattern: /from 'node:/, why: 'imports a Node builtin' },
  { pattern: /\bfetch\(/, why: 'performs IO' },
];

function sources(dir: string): readonly { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue;
      out.push(...sources(path));
      continue;
    }
    if (!entry.name.endsWith('.ts') || entry.name === 'index.ts') continue;
    out.push({ path, text: readFileSync(path, 'utf8') });
  }
  return out;
}

/**
 * Comments are stripped before the scan, for the reason the coupling walker strips them: a docstring that
 * names `Date.now()` to explain why it is banned is an explanation, not a call. Without this the ban
 * would forbid describing itself.
 */
const stripComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

const offences = (text: string): readonly string[] =>
  FORBIDDEN.filter((rule) => rule.pattern.test(stripComments(text))).map((rule) => rule.why);

describe('the control plane and its store are deterministic', () => {
  const files = sources(join(SRC, 'control-plane')).concat(sources(join(SRC, 'store')));

  it('scans more than one module, so a pass means something', () => {
    // Seven control-plane modules and three store modules; the floor is a check that the walk found the
    // tree rather than an empty list, not a claim about how many modules should exist.
    expect(files.length).toBeGreaterThanOrEqual(10);
  });

  it('finds none of the seven symbols in any of them', () => {
    const found = files.flatMap((file) =>
      offences(file.text).map((why) => `${file.path.replace(`${SRC}/`, '')}: ${why}`),
    );
    expect(found).toEqual([]);
  });

  it('would find them if they were there', () => {
    // The self-check: every rule fires on a line that writes it, so a rule that stopped matching is a
    // failing test rather than a quiet pass.
    expect(offences('const at = Date.now();')).toEqual(['reads the clock']);
    expect(offences('const r = Math.random();')).toEqual(['reads a random source']);
    expect(offences("import { randomUUID } from 'node:crypto';")).toEqual(['imports a Node builtin']);
    expect(offences('await fetch(url);')).toEqual(['performs IO']);
    expect(offences('const key = process.env.KEY;')).toEqual(['reads the environment']);
    expect(offences('crypto.randomUUID()')).toEqual(['reads a random source']);
  });
});
