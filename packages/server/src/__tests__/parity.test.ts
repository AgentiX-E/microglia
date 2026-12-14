/**
 * `serverMatchesSdk`, asserted where a regression would be caught first.
 *
 * The committed artefact (`eval/results/poc-server-parity.json`) is compared against a fresh computation
 * rather than trusted: an artefact pinned only by a document is pinned to its numbers, not to the code
 * that produced them, and the two drift exactly when a route stops forwarding what the plane answered.
 *
 * The anti-vacuity cases are the important ones. A comparison that cannot fail is not a check, so one
 * case takes a passing receipt and shows the comparison rejecting it over a single dropped field, and
 * another makes the two planes disagree about the clock and shows thirteen mismatches being reported
 * rather than one boolean.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COMMAND_KINDS, createControlPlane } from '@agentix-e/microglia/control-plane';
import { JsonlStore, MemoryStore } from '@agentix-e/microglia/store';
import type { LineSink } from '@agentix-e/microglia/store';
import { verifyParity, type ParityScript } from '../parity.js';
import { createControlRouter, forward } from '../surface.js';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const SCRIPT_PATH = join(REPO, 'eval', 'fixtures', 'control-plane-script.json');
const OUT = join(REPO, 'eval', 'results', 'poc-server-parity.json');

const script = JSON.parse(readFileSync(SCRIPT_PATH, 'utf8')) as ParityScript;

describe('the script', () => {
  it('is one of every command, and covers all thirteen', () => {
    expect(script.commands).toHaveLength(COMMAND_KINDS.length);
    expect(script.commands.map((command) => command.kind).sort()).toEqual([...COMMAND_KINDS].sort());
    // Two seeded commands: a dataset and a baseline arm, which is what "state that existed before the
    // window" means. Without them a comparison and a cycle would have nothing to read.
    expect(script.seed.map((command) => command.kind)).toEqual(['dataset.create', 'experiment.record']);
  });
});

describe('serverMatchesSdk', () => {
  it('is true for the shipped router, and says so in the committed artefact', async () => {
    const report = await verifyParity({ script });
    expect(report.receipts.compared).toBe(13);
    expect(report.receipts.identical_bytes).toBe(13);
    expect(report.receipts.mismatches).toEqual([]);
    expect(report.state.equal).toBe(true);
    expect(report.state.replay_equal).toBe(true);
    expect(report.serverMatchesSdk).toBe(true);

    const committed = JSON.parse(readFileSync(OUT, 'utf8')) as unknown;
    expect(committed).toEqual(JSON.parse(JSON.stringify(report)));
  });

  it('counts the effects the design claims, rather than quoting them', async () => {
    const report = await verifyParity({ script });
    // 13 commands → 26 effects. The composition is the claim: ten rows written, one pointer deleted,
    // thirteen events, two gates.
    expect(report.effects).toEqual({ 'store.put': 10, 'store.del': 1, event: 13, gate: 2 });
    expect(Object.values(report.effects).reduce((total, count) => total + count, 0)).toBe(26);
  });

  it('compares bodies that are not empty, so thirteen out of thirteen means thirteen answers', async () => {
    // A router that answered `{}` to every command, and a plane that did the same, would report 13/13.
    // The reading is true and worthless, so the smallest compared body is published beside the count:
    // a receipt carries its result, both hashes and its event, and none of those fit in a stub.
    const report = await verifyParity({ script });
    expect(report.receipts.bytes.min).toBeGreaterThan(64);
    expect(report.receipts.bytes.max).toBeGreaterThanOrEqual(report.receipts.bytes.min);
    expect(report.receipts.bytes.total).toBeGreaterThanOrEqual(13 * report.receipts.bytes.min);
  });

  it('answers false for a script with no commands, because nothing agreed about nothing', async () => {
    // An empty script compares zero receipts and finds zero mismatches. Every other clause of the
    // conjunction is true, so without the `compared > 0` guard this case would report `true` — the exact
    // shape of a check that cannot fail. The byte totals are zero rather than `Infinity` for the same
    // reason: `JSON.stringify(Infinity)` is `null`, and an artefact with `null` in it reads as a bug.
    const report = await verifyParity({ script: { clock: script.clock, seed: [], commands: [] } });
    expect(report.receipts.compared).toBe(0);
    expect(report.receipts.bytes).toEqual({ min: 0, max: 0, total: 0 });
    expect(report.effects).toEqual({ 'store.put': 0, 'store.del': 0, event: 0, gate: 0 });
    expect(report.serverMatchesSdk).toBe(false);
  });

  it('holds for a plane on a real file-backed JSONL store', async () => {
    // A store that has to serialise and re-read is where a value that survives `JSON.stringify` and not
    // `JSON.parse` would show up. Each plane gets its own lines, because two planes sharing one log is
    // two writers on one journal.
    const makePlane = (): Promise<ReturnType<typeof createControlPlane>> => {
      const lines: string[] = [];
      const sink: LineSink = {
        append: async (line) => {
          lines.push(line);
        },
        read: async () => lines.slice(),
      };
      return JsonlStore.open(sink).then((store) => createControlPlane({ store, clock: () => script.clock }));
    };
    const report = await verifyParity({ script, makePlane });
    expect(report.serverMatchesSdk).toBe(true);
    expect(report.state.replay_equal).toBe(true);
  });
});

describe('the comparison can fail', () => {
  it('rejects a receipt whose `gates` field a serialiser dropped', async () => {
    const [command] = script.commands;
    const direct = createControlPlane({ store: new MemoryStore(), clock: () => script.clock });
    const served = createControlPlane({ store: new MemoryStore(), clock: () => script.clock });
    const app = createControlRouter({ plane: served });
    const receipt = await forward(direct, command!);
    const response = await app.fetch(
      new Request('http://control.test/commands', {
        method: 'POST',
        body: JSON.stringify(command),
        headers: { 'content-type': 'application/json' },
      }),
    );
    const text = await response.text();
    expect(text).toBe(JSON.stringify(receipt));

    // One field fewer is what a serialiser that drops `undefined` produces, and it is the drift an
    // object comparison misses when the field is absent on both sides.
    const dropped = JSON.stringify({ ...receipt, gates: undefined });
    expect(dropped).not.toBe(text);
    expect(JSON.parse(dropped)).not.toEqual(JSON.parse(text));
  });

  it('reports thirteen mismatches when the two planes disagree about the clock', async () => {
    // Two planes built a second apart: every receipt carries a state hash over a state that contains
    // the clock reading, so every one of them differs. The check reports them by index and kind rather
    // than answering one boolean, because "twelve of thirteen matched" is the diagnostically useful form.
    let nth = 0;
    const drifted = await verifyParity({
      script,
      makePlane: () => {
        const clock = script.clock + 1_000 * nth;
        nth += 1;
        return createControlPlane({ store: new MemoryStore(), clock: () => clock });
      },
    });
    expect(drifted.receipts.identical_bytes).toBe(0);
    expect(drifted.receipts.mismatches).toHaveLength(13);
    expect(drifted.receipts.mismatches[0]?.kind).toBe(script.commands[0]?.kind);
    expect(drifted.serverMatchesSdk).toBe(false);
  });

  it('throws when the router refuses a command, rather than counting it as a mismatch', async () => {
    // A refusal is not a difference in serialisation: the direct plane works and the served one cannot
    // write, so the check must fail loudly instead of reporting thirteen mismatches that look like a
    // formatting problem.
    class Unwritable extends MemoryStore {
      public override put(): Promise<never> {
        return Promise.reject(new Error('the disk is full'));
      }
    }
    let nth = 0;
    await expect(
      verifyParity({
        script,
        makePlane: () => {
          nth += 1;
          const store = nth === 1 ? new MemoryStore() : new Unwritable();
          return createControlPlane({ store, clock: () => script.clock });
        },
      }),
    ).rejects.toThrow(/the router refused/);
  });
});
