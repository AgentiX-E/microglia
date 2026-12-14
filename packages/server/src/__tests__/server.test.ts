import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createKnowledgeItem, defaultPolicy, openMicroglia, serveOptions } from '@agentix-e/microglia';
import { createControlPlane } from '@agentix-e/microglia/control-plane';
import { MemoryStore } from '@agentix-e/microglia/store';
import type { LlmProvider } from '@agentix-e/microglia/transport';
import { createServer } from '../server.js';

const directories: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'microglia-server-'));
  directories.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function provider(text: string): LlmProvider {
  return { id: 'stub', complete: async () => ({ text, model: 'stub' }) };
}

describe('server composition', () => {
  it('runs without a model provider, using the rule interpreter', async () => {
    const server = await createServer({ dir: tempDir(), namespace: 'acme' });
    const run = server.microglia.begin({ task: 'chart.recommend', input: { q: 'x' } });
    await run.complete({ mark: 'line' });
    await run.edit({ mark: 'bar' });
    const report = await server.microglia.distill();
    expect(report.events).toBe(1);
    await server.close();
  });

  it('wires a model provider into distillation when one is supplied', async () => {
    const server = await createServer({
      dir: tempDir(),
      namespace: 'acme',
      llm: provider(
        JSON.stringify({
          candidates: [
            {
              kind: 'constraint',
              statement: 'This workspace reports monthly revenue in thousands',
              scope: { task: 'chart.recommend', domain: 'sales' },
            },
          ],
        }),
      ),
    });
    const run = server.microglia.begin({ task: 'chart.recommend', input: { q: 'x' } });
    await run.complete({ mark: 'line' });
    await run.edit({ mark: 'bar' });
    const report = await server.microglia.distill();
    expect(report.candidates).toBe(1);
    await server.close();
  });

  it('persists across a restart of the same directory', async () => {
    const dir = tempDir();
    const first = await createServer({ dir, namespace: 'acme' });
    const run = first.microglia.begin({ task: 'chart.recommend', input: { q: 'x' } });
    await run.complete({ mark: 'line' });
    await run.edit({ mark: 'bar' });
    await first.close();

    const second = await createServer({ dir, namespace: 'acme' });
    expect((await second.microglia.stats()).events).toBe(1);
    await second.close();
  });
});

describe('the shipping contract', () => {
  it('serves the configuration the eval measured, by construction rather than by coincidence', async () => {
    // The server spreads `serveOptions()`, so a host built from the same profile over the same store must
    // produce the same pack. The assertion is on the hash rather than on the options object because a host's
    // options are private: what a deployment actually serves is the bytes, and those are what is compared.
    const server = await createServer({ dir: tempDir(), namespace: 'acme' });
    // A store with one confident rule, put directly: this case is about what the server does with the pack,
    // not about how a rule is learned, and a rule the interpreter failed to distill would make the comparison
    // two empty packs agreeing with each other.
    await server.store.putKnowledge(
      createKnowledgeItem(
        {
          namespace: 'acme',
          kind: 'constraint',
          scope: { task: 'chart.recommend', domain: 'sales', intent: 'trend' },
          statement: 'For a trend question over revenue, use a line chart rather than a bar chart.',
          payload: { when: { intent: 'trend' }, then: { mark: 'line' } },
          evidence: { feedbackId: 'fb_1', runId: 'run_0', at: 1_700_000_000_000, weight: 0.9 },
          trust: 0.9,
          dedupeKey: 'contract',
        },
        defaultPolicy,
        1_700_000_000_000,
        'k_contract',
      ),
    );

    const product = await server.microglia.recall({
      task: 'chart.recommend',
      text: 'monthly revenue trend',
      scope: { domain: 'sales', intent: 'trend' },
    });
    expect(product.ids.length).toBeGreaterThan(0);

    const twin = await openMicroglia({
      app: 'microglia',
      namespace: 'acme',
      store: server.store,
      ...serveOptions(),
    });
    const reference = await twin.recall({
      task: 'chart.recommend',
      text: 'monthly revenue trend',
      scope: { domain: 'sales', intent: 'trend' },
    });
    expect(reference.hash).toBe(product.hash);
    expect(product.budget).toBe(serveOptions().budget ?? defaultPolicy.defaultBudget);
    await twin.close();
    await server.close();
  });
});

describe('the control-plane face', () => {
  /**
   * A plane on a constant clock, so a receipt is a value rather than a timestamp.
   *
   * `MemoryStore` rather than a file: this case is about the wiring a host gets back, and a store on
   * disk would add a directory to clean up and nothing to the claim.
   */
  function makePlane() {
    return createControlPlane({ store: new MemoryStore(), clock: () => 1_760_000_000_000 });
  }

  it('has no control face when no plane was supplied', async () => {
    const server = await createServer({ dir: tempDir(), namespace: 'acme' });
    expect(server.control).toBeUndefined();
    await server.close();
  });

  it('advertises the surface and forwards a command when a plane is supplied', async () => {
    const plane = makePlane();
    const server = await createServer({ dir: tempDir(), namespace: 'acme', plane });
    const control = server.control;
    expect(control).toBeDefined();
    if (control === undefined) throw new Error('unreachable: asserted above');

    // The description is read from the library's constants, so this is the same list `/surface` serves.
    const described = control.describe();
    expect(described.commands.length).toBe(13);
    expect(described.routes.map((route) => route.path)).toEqual([
      '/surface',
      '/commands',
      '/state',
      '/rehydrate',
      '/cycles/:cycleId/agui',
    ]);
    expect(described.adapters.length).toBe(6);

    // `forward` is the call the route makes. What it returns must be the receipt, not a promise of one.
    const receipt = await control.forward({
      kind: 'dataset.create',
      datasetId: 'ds_authored',
      name: 'authored',
      revision: 'd1',
      caseCount: 4,
    });
    expect(receipt.result).toEqual({ datasetId: 'ds_authored', caseCount: 4 });
    expect(receipt.stateHash).toMatch(/^[0-9a-f]{16}$/);
    await server.close();
  });

  it('mounts the control routes on their own app, behind their own token', async () => {
    const plane = makePlane();
    const server = await createServer({
      dir: tempDir(),
      namespace: 'acme',
      plane,
      controlToken: 'control-secret',
    });
    const control = server.control;
    if (control === undefined) throw new Error('the control face is missing');

    const refused = await control.app.fetch(new Request('http://control.test/state'));
    expect(refused.status).toBe(401);

    const allowed = await control.app.fetch(
      new Request('http://control.test/state', {
        headers: { authorization: 'Bearer control-secret' },
      }),
    );
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toEqual(plane.state());
    await server.close();
  });

  it('leaves the plane store open on close, because it did not open it', async () => {
    const plane = makePlane();
    const server = await createServer({ dir: tempDir(), namespace: 'acme', plane });
    await server.close();
    // A store closed by a process that merely borrowed it is the mistake `stores/` warns about: the
    // assertion is that the plane still answers after the server is gone.
    const receipt = await plane.apply({
      kind: 'dataset.create',
      datasetId: 'ds_after',
      name: 'after',
      revision: 'd2',
      caseCount: 1,
    });
    expect(receipt.result).toEqual({ datasetId: 'ds_after', caseCount: 1 });
    await plane.close();
  });
});
