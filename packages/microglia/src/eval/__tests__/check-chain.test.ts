/**
 * The check chain and the workflow name the same commands.
 *
 * `pnpm check` is the local gate; `.github/workflows/ci.yml` mirrors it step by step, because CI has to run
 * the readings in a fixed order with its own fixtures and cannot simply call the chain. The mirror is a copy,
 * and copies drift. R307 found it: `eval:parity`, `eval:agui`, `eval:cortex-memory` and the new
 * `eval:three-arm` were all in the chain and in no workflow — a reading whose only reader was whoever
 * remembered to run the chain on their laptop. Eighteen older ones were in the same state.
 *
 * The rule this test enforces is deliberately one-directional: every command the chain runs must be named by
 * some workflow, and a workflow may name commands the chain does not (the paid lanes live there, not here).
 *
 * Two guards keep the assertion from passing vacuously: the chain must contain the commands it claims to
 * check, and the workflow text is read with comment lines removed, because a name mentioned in a comment is
 * not a name that runs.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const WORKFLOWS = join(ROOT, '.github', 'workflows');

/** Every `pnpm <script>` the chain runs, in the order it runs them. */
function chainCommands(): string[] {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
    scripts?: Record<string, string>;
  };
  const chain = pkg.scripts?.['check'];
  if (chain === undefined) throw new Error('package.json has no `check` script to guard');
  return [...chain.matchAll(/pnpm ([a-z0-9:_-]+)/g)].map((match) => match[1] as string);
}

/** The workflow files, with comment lines dropped so a mention cannot pass for an invocation. */
function workflowText(): string {
  const files = readdirSync(WORKFLOWS).filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'));
  return files
    .map((name) =>
      readFileSync(join(WORKFLOWS, name), 'utf8')
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('#'))
        .join('\n'),
    )
    .join('\n');
}

describe('the commands the check chain runs', () => {
  it('are all named by a workflow, so a reading cannot be green only on a laptop', () => {
    const workflows = workflowText();
    const unrun = [...new Set(chainCommands())].filter((name) => !workflows.includes(`pnpm ${name}`));
    expect(
      unrun,
      'a command in `pnpm check` that no workflow names is a gate with one reader: the merge that breaks that ' +
        'reading is green in CI',
    ).toEqual([]);
  });

  it('finds the chain and the workflows it claims to compare', () => {
    // The failure this guards is a parse that matches nothing: an empty list would satisfy the assertion
    // above, which is the shape a silent walk takes one denominator up (R126's census, R307's `held`).
    const commands = chainCommands();
    expect(new Set(commands).size).toBeGreaterThan(50);
    expect(workflowText().length).toBeGreaterThan(10_000);
  });
});
