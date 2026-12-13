import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The form command's wire, as a wire.
 *
 * `sota.yml` reads `distill.env` with `sed -n 's/^key=//p'`, so a key that the script stops printing is
 * not a formatting change — it is a dispatch that runs the control and reports it under the treatment's
 * name, silently, because an unset variable is a legal value for every one of these switches. R139 adds
 * a switch to that wire, and the round that adds a header without a line here would be the one where
 * the header did nothing.
 *
 * Asserted by running the process rather than by reading the source: the contract is the printed line.
 */
const BIN = 'packages/microglia/src/eval/bin/prereg-form.ts';

const HEADER = [
  '---',
  'id: R139-wire',
  'step: R139',
  'opened: 2026-11-17',
  'arms: memory',
  'sample: 114',
  'gates: V0,V1',
  'distillUnit: correction',
  'distillForm: lesson',
  'consolidate: true',
  'consolidateKey: routine',
];

const BODY = ['', '## Prediction', '', '- one claim, two spellings, one item', '', '## Refutation', '', '- the store does not move', ''];

function registration(extra: readonly string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'prereg-form-'));
  const path = join(dir, 'R139-wire.md');
  writeFileSync(path, [...HEADER, ...extra, '---', ...BODY].join('\n'));
  return path;
}

function run(path: string): { code: number; out: string; err: string } {
  const child = spawnSync('npx', ['tsx', BIN, path], { encoding: 'utf8' });
  return { code: child.status ?? 1, out: child.stdout ?? '', err: child.stderr ?? '' };
}

describe('prereg-form prints the linkage the registration fixed', () => {
  it('prints `all` when the header asks for it, which is the only path the driver reads', () => {
    const reading = run(registration(['consolidateLinkage: all']));
    expect(reading.code).toBe(0);
    expect(reading.out).toContain('consolidateLinkage=all');
    // The key rides the same wire and must not be disturbed by the new line: an arm that moved two
    // switches would be two treatments under one name.
    expect(reading.out).toContain('consolidateKey=routine');
  });

  it('prints an empty line when the header names no linkage, which leaves the run at the control', () => {
    // Empty is not a value the driver accepts from a header — it is the absence of one, and the driver's
    // resolver reads it as `key`. This is the line every artefact before R139 was produced under.
    const reading = run(registration([]));
    expect(reading.code).toBe(0);
    expect(reading.out).toContain('consolidateLinkage=\n');
  });
});

describe('prereg-form prints the support floor the registration fixed', () => {
  // R141. Same wire, new line: a header that named a floor and a form that stopped printing it would
  // dispatch the control and read the zero it measured as the floor's failure.
  it('prints the floor when the header names one', () => {
    const reading = run(registration(['serveSupport: 2']));
    expect(reading.code).toBe(0);
    expect(reading.out).toContain('serveSupport=2');
    // The two switches above ride the same wire and must not be disturbed by the new line.
    expect(reading.out).toContain('consolidate=true');
    expect(reading.out).toContain('consolidateKey=routine');
  });

  it('prints an empty line when the header names none, which leaves the run at 1', () => {
    const reading = run(registration([]));
    expect(reading.code).toBe(0);
    expect(reading.out).toContain('serveSupport=\n');
  });
});

describe('prereg-form prints the body the pack is made of', () => {
  // R204. The third line of the serving family. A header that named `guidance` and a form that stopped
  // printing it would dispatch the block arm and publish it under the transient arm's name — one arm, two
  // labels, and no field in the artefact to tell them apart.
  it('prints the body when the header names one', () => {
    const reading = run(registration(['serveBody: guidance']));
    expect(reading.code).toBe(0);
    expect(reading.out).toContain('body=guidance');
    // The lines around it ride the same wire and must not be disturbed by the new one.
    expect(reading.out).toContain('rotation=\n');
    expect(reading.out).toContain('anchor=\n');
  });

  it('prints an empty line when the header names none, which leaves the run injecting the block', () => {
    const reading = run(registration([]));
    expect(reading.code).toBe(0);
    expect(reading.out).toContain('body=\n');
  });
});
