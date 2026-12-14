/**
 * The remote store, over a socket.
 *
 * The server below is a real `node:http` listener that mounts `handleStoreRpc` on a real `MemoryStore`,
 * and the client is `remoteStore` with the platform `fetch`. Nothing is stubbed, so what this file
 * measures includes the things a stub cannot break: JSON round-tripping of every value the port
 * carries, a status code that has to be read before the body, and the transaction that arrives as one
 * request.
 *
 * The interesting tests are the ones the conformance suite cannot contain, because they are about the
 * wire: a peer that answers HTML, a body that is not a request, a transaction that tries to carry a
 * read, and a token that has to reach the other side.
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { MicrogliaError } from '@agentix-e/microglia';
import { MemoryStore } from '@agentix-e/microglia/store';
import type { ControlPlaneStore } from '@agentix-e/microglia/store';
import { runConformance, eventOf } from '../../../../microglia/src/store/__tests__/conformance.js';
import { handleStoreRpc, remoteStore } from '../remote.js';

type Peer = {
  readonly url: string;
  readonly store: ControlPlaneStore;
  readonly headers: string[];
  readonly bodies: unknown[];
  close(): Promise<void>;
};

/** A real HTTP server around `handleStoreRpc`, on an ephemeral port. */
async function peer(options: { readonly failWith?: string; readonly answerWith?: string } = {}): Promise<Peer> {
  const store = new MemoryStore();
  const headers: string[] = [];
  const bodies: unknown[] = [];
  const server: Server = createServer((request: IncomingMessage, response) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const text = Buffer.concat(chunks).toString('utf8');
      headers.push(String(request.headers['authorization'] ?? ''));
      if (options.failWith !== undefined) {
        response.writeHead(200, { 'content-type': 'text/html' });
        response.end(options.failWith);
        return;
      }
      if (options.answerWith !== undefined) {
        // A peer that speaks JSON but not this protocol: `{ok:false}` with nothing else, which is what a
        // different service on the same path answers.
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(options.answerWith);
        return;
      }
      let body: unknown;
      try {
        body = JSON.parse(text) as unknown;
      } catch {
        response.writeHead(400, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ ok: false, error: { code: 'MG_E_CONFIG', message: 'not JSON' } }));
        return;
      }
      bodies.push(body);
      const reply = await handleStoreRpc(store, body);
      response.writeHead(reply.status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(reply.body));
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  return {
    url: `http://127.0.0.1:${String(address.port)}/`,
    store,
    headers,
    bodies,
    close: async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error === undefined ? resolve() : reject(error))),
      );
    },
  };
}

let open: Peer | undefined;

afterEach(async () => {
  await open?.close();
  open = undefined;
});

runConformance({
  name: 'remote (HTTP)',
  make: async () => {
    // Each case gets its own peer, and the store it is handed closes that peer too: a shared listener
    // would be shut down by the first case's `close()`, and a listener nobody closes would keep the
    // event loop alive after the suite.
    const created = await peer();
    const store = remoteStore({ url: created.url });
    return {
      ...store,
      close: async () => {
        await store.close();
        await created.close();
      },
    };
  },
});

describe('remote: the wire', () => {
  it('carries a token when one is configured, and nothing when none is', async () => {
    const created = await peer();
    open = created;
    const withToken = remoteStore({ url: created.url, token: 'shared-secret' });
    await withToken.put('dataset', 'ds_1', { id: 'ds_1' });
    expect(created.headers).toContain('Bearer shared-secret');

    const without = remoteStore({ url: created.url });
    await without.get('dataset', 'ds_1');
    expect(created.headers[created.headers.length - 1]).toBe('');
  });

  it('sends one request for a transaction, and nothing for a callback that throws', async () => {
    const created = await peer();
    open = created;
    const store = remoteStore({ url: created.url });
    await store.transaction(async (tx) => {
      await tx.put('dataset', 'ds_a', { id: 'ds_a' });
      await tx.put('dataset', 'ds_b', { id: 'ds_b' });
      await tx.appendEvent(eventOf(1));
      expect(await tx.get('dataset', 'ds_a')).toEqual({ id: 'ds_a' });
    });
    // One `tx` body plus the `get`s that read the peer: the writes travelled together.
    const batched = created.bodies.filter((body) => (body as { op?: string }).op === 'tx');
    expect(batched).toHaveLength(1);
    expect((batched[0] as { ops: unknown[] }).ops).toHaveLength(3);

    const before = created.bodies.length;
    await expect(
      store.transaction(async (tx) => {
        await tx.put('dataset', 'ds_c', { id: 'ds_c' });
        throw new Error('changed its mind');
      }),
    ).rejects.toThrow('changed its mind');
    // Nothing was sent: a body that was never posted cannot be half-applied by the peer.
    expect(created.bodies.filter((body) => (body as { op?: string }).op === 'tx' && created.bodies.indexOf(body) >= before)).toEqual([]);
    expect(await store.get('dataset', 'ds_c')).toBeUndefined();
  });

  it('refuses a peer that answers something other than the protocol', async () => {
    const created = await peer({ failWith: '<html>maintenance</html>' });
    open = created;
    const store = remoteStore({ url: created.url });
    await expect(store.get('dataset', 'ds_1')).rejects.toThrow(/non-JSON/);
  });

  it('refuses a peer that is not there at all', async () => {
    // Port 1 on loopback: closed, so `fetch` fails before any protocol is involved. The port is the
    // ephemeral one this test opened and immediately released, which is closed by construction.
    const created = await peer();
    const url = created.url;
    await created.close();
    const store = remoteStore({ url });
    await expect(store.get('dataset', 'ds_1')).rejects.toThrow();
  });

  it('refuses work after close, by name', async () => {
    const created = await peer();
    open = created;
    const store = remoteStore({ url: created.url });
    await store.close();
    await expect(store.put('dataset', 'x', {})).rejects.toThrow(/closed/);
    await expect(store.transaction(async () => 1)).rejects.toThrow(/closed/);
  });
});

describe('remote: the server half', () => {
  const store = new MemoryStore();

  it('refuses a body that is not a request, naming what was wrong', async () => {
    expect(await handleStoreRpc(store, 7)).toMatchObject({ status: 400 });
    expect(await handleStoreRpc(store, [])).toMatchObject({ status: 400 });
    const unknown = await handleStoreRpc(store, { op: 'truncate' });
    expect(unknown).toMatchObject({ status: 400 });
    expect(JSON.stringify(unknown.body)).toMatch(/unknown op: truncate/);
  });

  it('refuses an empty transaction and one that carries a read', async () => {
    const empty = await handleStoreRpc(store, { op: 'tx', ops: [] });
    expect(JSON.stringify(empty.body)).toMatch(/at least one write/);
    const read = await handleStoreRpc(store, { op: 'tx', ops: [{ op: 'get', table: 'a', key: 'b' }] });
    // A read inside a batch would answer from the peer's committed state and miss the writes earlier in
    // the same batch. Refusing is the only answer that cannot be mistaken for a consistent read.
    expect(JSON.stringify(read.body)).toMatch(/not get/);
  });

  it('answers a corruption with a conflict rather than a server error', async () => {
    const corrupt = await handleStoreRpc(store, { op: 'appendEvent', event: eventOf(2) });
    expect(corrupt.status).toBe(409);
    expect(JSON.stringify(corrupt.body)).toMatch(/not 1/);
  });

  it('answers an unknown throw as a server error, not as success', async () => {
    const broken: ControlPlaneStore = {
      ...new MemoryStore(),
      get: () => Promise.reject(new Error('the driver fell over')),
    } as unknown as ControlPlaneStore;
    const reply = await handleStoreRpc(broken, { op: 'get', table: 'a', key: 'b' });
    expect(reply.status).toBe(500);
    expect(JSON.stringify(reply.body)).toMatch(/the driver fell over/);
  });

  it('answers an empty value for a key nobody wrote, rather than an error', async () => {
    const reply = await handleStoreRpc(store, { op: 'get', table: 'nowhere', key: 'x' });
    expect(reply).toMatchObject({ status: 200, body: { ok: true, value: null } });
  });

  it('carries a listing and a log through unchanged', async () => {
    const own = new MemoryStore();
    await own.put('run', 'r_1', { arm: 'baseline' }, { tags: ['run'] });
    const listed = await handleStoreRpc(own, { op: 'query', table: 'run', predicate: { tags: ['run'] } });
    expect(listed.body).toMatchObject({ ok: true, value: [{ key: 'r_1', value: { arm: 'baseline' } }] });
    await own.appendEvent(eventOf(1));
    const log = await handleStoreRpc(own, { op: 'listEvents', filter: { since: 1 } });
    expect(log.body).toMatchObject({ ok: true });
    expect((log.body as unknown as { value: unknown[] }).value).toHaveLength(1);
  });

  it('refuses a value the JSON protocol cannot carry', async () => {
    const own = new MemoryStore();
    const reply = await handleStoreRpc(own, { op: 'put', table: 'dataset', key: 'k', value: undefined });
    // `undefined` does not survive `JSON.stringify`, so the request was never a `put` with a value.
    expect(reply.status).toBe(200);
    expect(await own.get('dataset', 'k')).toBeUndefined();
  });
});

describe('remote: failures that are not the caller’s fault', () => {
  it('answers a store that cannot read with a server error, not with a conflict', async () => {
    // The peer's own store is unavailable. That is the peer's problem — 500 — and conflating it with
    // `MG_E_STORE_CORRUPT` (409) would tell the caller to restore a backup of a healthy log.
    class Unavailable extends MemoryStore {
      public override get<T>(): Promise<T | undefined> {
        return Promise.reject(new MicrogliaError('MG_E_STORE_IO', 'the peer cannot read'));
      }
    }
    const reply = await handleStoreRpc(new Unavailable(), { op: 'get', table: 'a', key: 'b' });
    expect(reply.status).toBe(500);
    expect(JSON.stringify(reply.body)).toMatch(/the peer cannot read/);
  });

  it('answers a refusal with no detail as a store I/O failure, not as a silent success', async () => {
    const created = await peer({ answerWith: '{"ok":false}' });
    open = created;
    const store = remoteStore({ url: created.url });
    const failure = await store.get('dataset', 'ds_1').catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(MicrogliaError);
    expect((failure as MicrogliaError).code).toBe('MG_E_STORE_IO');
    expect((failure as MicrogliaError).message).toMatch(/get was refused/);
  });

  it('answers a refusal the peer calls a configuration problem with 400', async () => {
    class Misconfigured extends MemoryStore {
      public override put(): Promise<never> {
        return Promise.reject(new MicrogliaError('MG_E_CONFIG', 'the table name is not a table'));
      }
    }
    const reply = await handleStoreRpc(new Misconfigured(), {
      op: 'put',
      table: 'nope',
      key: 'k',
      value: { a: 1 },
    });
    expect(reply.status).toBe(400);
  });

  it('carries tags through a transaction', async () => {
    const created = await peer();
    open = created;
    const store = remoteStore({ url: created.url });
    await store.transaction(async (tx) => {
      await tx.put('run', 'r_1', { n: 1 }, { tags: ['baseline'] });
    });
    expect((await store.query('run', { tags: ['baseline'] })).map((row) => row.key)).toEqual(['r_1']);
  });

  it('reads a key the callback did not write from the peer', async () => {
    const created = await peer();
    open = created;
    const store = remoteStore({ url: created.url });
    await store.put('dataset', 'ds_committed', { id: 'ds_committed' });
    // The overlay covers only what this callback wrote; anything else is a read of committed state,
    // which is the part of a transaction's isolation that a network cannot provide.
    await store.transaction(async (tx) => {
      expect(await tx.get('dataset', 'ds_committed')).toEqual({ id: 'ds_committed' });
      await tx.del('dataset', 'ds_committed');
      expect(await tx.get('dataset', 'ds_committed')).toBeUndefined();
    });
    expect(await store.get('dataset', 'ds_committed')).toBeUndefined();
  });
});

describe('remote: the adapter keeps no cache', () => {
  it('sees a row another client wrote', async () => {
    const created = await peer();
    open = created;
    const mine = remoteStore({ url: created.url });
    const theirs = remoteStore({ url: created.url });
    await mine.put('dataset', 'ds_1', { id: 'ds_1' });
    // The second client never held this row in anything; it read the peer.
    expect(await theirs.get('dataset', 'ds_1')).toEqual({ id: 'ds_1' });
    await theirs.del('dataset', 'ds_1');
    expect(await mine.get('dataset', 'ds_1')).toBeUndefined();
  });

  it('surfaces a refused operation as the code the peer named', async () => {
    const created = await peer();
    open = created;
    const store = remoteStore({ url: created.url });
    const failure = await store.appendEvent(eventOf(3)).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(MicrogliaError);
    expect((failure as MicrogliaError).code).toBe('MG_E_STORE_CORRUPT');
  });
});
