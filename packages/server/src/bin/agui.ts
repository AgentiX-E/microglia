/**
 * R305: the presentation stream, computed and written as an artefact.
 *
 * Four claims, each of which a different kind of mistake would fake:
 *
 *  1. **Shape.** Thirteen events over ten types, four of them text. A producer that emitted the lines as one
 *     delta would still "render", and the count is what notices.
 *  2. **Semantics.** The four lines and the report draw the same tree. Two encodings that agree today and are
 *     never compared are two encodings that will disagree.
 *  3. **Portability.** The same cycle, assessed through two different stores — a `Map` and a real SQLite
 *     engine — produces the same stream bytes. If the stream depended on the store, `/agui` would be a
 *     rendering of the storage layer rather than of the measurement.
 *  4. **Refusability.** The interrupt's hash is the hash of its proposal, checked by the same function that
 *     checks the client's answer.
 *
 *   tsx packages/server/src/bin/agui.ts            # write eval/results/poc-agui.json
 *   tsx packages/server/src/bin/agui.ts --check    # recompute and compare, exit 1 on drift
 *
 * Cost: zero. No model is called; the sequence is arithmetic over records that already existed.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CATALOG,
  actionResponseFor,
  bundledNodes,
  decodeAgUi,
  renderLines,
  sameTree,
  streamDigest,
  verifyActionResponse,
  type AgUiEvent,
  type ReportFacts,
} from '@agentix-e/microglia-ui';
import { createControlPlane, type CommandInput } from '@agentix-e/microglia/control-plane';
import { MemoryStore, type ControlPlaneStore } from '@agentix-e/microglia/store';
import { decodeAgUiSse, encodeAgUiSse, factsOf, toAgUiStream } from '../agui.js';
import { openSqliteStore } from '../stores/index.js';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const OUT = join(REPO, 'eval', 'results', 'poc-agui.json');
const SCRIPT = join(REPO, 'eval', 'fixtures', 'control-plane-script.json');

type Script = {
  readonly clock: number;
  readonly seed: readonly CommandInput[];
  readonly commands: readonly CommandInput[];
};

type Assessed = {
  readonly cycleId: string;
  readonly stream: readonly AgUiEvent[];
  readonly facts: ReportFacts;
};

type Reading = {
  readonly schema: string;
  readonly note: string;
  readonly cycle: string;
  readonly stream: {
    readonly events: number;
    readonly types: number;
    readonly text_message_content: number;
    readonly bytes: number;
    readonly sha: string;
  };
  readonly decoded: {
    readonly lines: number;
    readonly problems: number;
    readonly catalogue_complete: boolean;
  };
  readonly screen: {
    readonly bundledLines: number;
    readonly customLines: number;
    readonly sameSemantics: boolean;
  };
  readonly stores: { readonly memory: string; readonly sqlite: string; readonly equal: boolean };
  readonly interrupt: {
    readonly question: string;
    readonly command: string;
    readonly contentHash: string;
    readonly accepted: boolean;
  };
  readonly cost: { readonly model_calls: number; readonly cny: number };
};

/**
 * Run the fixture against one store and draw its one cycle.
 *
 * The cycle id is read from the plane rather than written here: a fixture that renamed its cycle would
 * otherwise leave this script reading a key that no longer exists, and failing with "no cycle cyc_1" instead
 * of "the fixture changed".
 */
async function assess(store: ControlPlaneStore, script: Script): Promise<Assessed> {
  const plane = createControlPlane({ store, clock: () => script.clock });
  for (const command of [...script.seed, ...script.commands]) await plane.apply(command);
  const ids = Object.keys(plane.state().cycles);
  if (ids.length !== 1) throw new Error(`the fixture assesses ${String(ids.length)} cycles, not one`);
  const cycleId = ids[0] as string;
  const report = plane.state().cycles[cycleId];
  if (report === undefined) throw new Error(`no cycle ${cycleId}`);
  return { cycleId, stream: toAgUiStream(report), facts: factsOf(report) };
}

function readingOf(memory: Assessed, sqlite: Assessed): Reading {
  // Round-trip through SSE before decoding: the wire is what a browser sees, and a decoder tested only on the
  // array it was built from has never had a byte of it.
  const text = encodeAgUiSse(memory.stream);
  const decoded = decodeAgUi(decodeAgUiSse(text), CATALOG);
  const custom = renderLines(decoded.lines);
  const interrupt = decoded.interrupt;
  if (interrupt === null) throw new Error('the stream carries no interrupt');
  const verified = verifyActionResponse(interrupt, actionResponseFor(interrupt, true));
  return {
    schema: 'microglia/r305/agui-stream/1',
    note:
      'one assessed cycle, drawn four ways: the event stream a browser receives, the four lines a custom ' +
      'renderer receives, the frame a bundled renderer draws, and the same stream produced from two ' +
      'different stores. Every count is read back from the produced stream rather than quoted.',
    cycle: memory.cycleId,
    stream: {
      events: memory.stream.length,
      types: new Set(memory.stream.map((event) => event.type)).size,
      text_message_content: memory.stream.filter((event) => event.type === 'TEXT_MESSAGE_CONTENT')
        .length,
      bytes: new TextEncoder().encode(text).length,
      sha: streamDigest(memory.stream),
    },
    decoded: {
      lines: decoded.lines.length,
      problems: decoded.problems.length,
      catalogue_complete: decoded.negotiation?.complete === true,
    },
    screen: {
      // Four nodes, four lines: the bundled renderer draws the root and its three children, which is exactly
      // what the four statements describe. A `- 1` here would compare three against four and look like a
      // mismatch in the document rather than a mistake in the counter.
      bundledLines: bundledNodes(memory.facts).length,
      customLines: decoded.lines.length,
      sameSemantics: sameTree(bundledNodes(memory.facts)[0]?.node ?? null, custom.root),
    },
    stores: {
      memory: streamDigest(memory.stream),
      sqlite: streamDigest(sqlite.stream),
      equal: JSON.stringify(memory.stream) === JSON.stringify(sqlite.stream),
    },
    interrupt: {
      question: interrupt.question,
      command: String((interrupt.proposal as { command?: unknown }).command ?? ''),
      contentHash: interrupt.contentHash,
      accepted: verified.ok,
    },
    cost: { model_calls: 0, cny: 0 },
  };
}

async function main(): Promise<void> {
  const script = JSON.parse(readFileSync(SCRIPT, 'utf8')) as Script;

  const sqlite = await openSqliteStore(':memory:');
  let reading: Reading;
  try {
    const fromMemory = await assess(new MemoryStore(), script);
    const fromSqlite = await assess(sqlite, script);
    reading = readingOf(fromMemory, fromSqlite);
  } finally {
    await sqlite.close();
  }

  if (process.argv.includes('--check')) {
    // Recompute and compare rather than re-read: an artefact pinned only by a test is pinned to its numbers,
    // not to the code that produced them.
    const committed = JSON.parse(readFileSync(OUT, 'utf8')) as Reading;
    if (JSON.stringify(committed) !== JSON.stringify(reading)) {
      process.stderr.write('the agui artefact drifted from what the code produces\n');
      process.exitCode = 1;
      return;
    }
    process.stdout.write('r305: the agui stream recomputes to itself\n');
    return;
  }

  mkdirSync(join(REPO, 'eval', 'results'), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(reading, null, 2)}\n`);
  process.stdout.write(
    `events:   ${String(reading.stream.events)} over ${String(reading.stream.types)} types, ` +
      `${String(reading.stream.text_message_content)} text (${String(reading.stream.bytes)} B)\n` +
      `screen:   custom ${String(reading.screen.customLines)} lines, same semantics ` +
      `${String(reading.screen.sameSemantics)}\n` +
      `stores:   memory ${reading.stores.memory} / sqlite ${reading.stores.sqlite} ` +
      `${reading.stores.equal ? 'equal' : 'DIFFERENT'}\n`,
  );
}

await main();
