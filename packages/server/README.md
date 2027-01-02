# @agentix-e/microglia-server

**The HTTP, MCP and storage-adaptor half of Microglia.** It depends on the SDK; the SDK never
depends on it.

```bash
npm install @agentix-e/microglia-server
```

```ts
import { createMicrogliaApp } from '@agentix-e/microglia-server';
import { sqliteStorage } from '@agentix-e/microglia-server/storage';

const app = createMicrogliaApp({
  storage: await sqliteStorage({ file: './.microglia/microglia.sqlite' }),
  scope: { namespace: 'acme' },
  token: process.env.MICROGLIA_TOKEN,
});
const response = await app.fetch(new Request('http://localhost/v1/health'));
```

The app is stateless: every request opens its scope on the storage adapter, serves one lease, and
releases it. There is no process state to warm, so a restart, a second process and a second replica
see the same store and the same idempotency receipts.

Five endpoints — `POST /v1/feedback`, `GET /v1/recall`, `POST /v1/distill`, `GET /v1/knowledge`,
`GET /v1/health` — plus an MCP tool surface on `POST /v1/mcp`.

## Four ways to serve the same bytes

| Shape | Call |
|---|---|
| Web standard | `app.fetch(request)` — `(Request) => Promise<Response>` |
| Node `http` | `http.createServer(toNodeHandler(app))` — `toNodeHandler` is exported from the root |
| `@hono/node-server` | `serve({ fetch: app.fetch, port, hostname })` |
| Hono route handler | `hono.all('/v1/*', (c) => app.fetch(c.req.raw))` |

`createServer({ dir, namespace })` is the standalone process on top of that app: it opens
`microglia.sqlite` under `dir` through `sqliteStorage`, mounts the control plane when one is given,
and returns `server.app`, `server.use(fn)` (a one-shot facade call against the same storage) and
`server.close()` (which closes only the file it opened).

```ts
import { createServer, listen, deepseekProvider } from '@agentix-e/microglia-server';

const server = await createServer({
  dir: './.microglia',
  namespace: 'acme',
  token: process.env.MICROGLIA_TOKEN,
  llm: deepseekProvider({ apiKey: process.env.DEEPSEEK_API_KEY! }),
});
listen(server, 8787);
```

## Entry points

| Subpath | Contents |
|---|---|
| `@agentix-e/microglia-server` | `createMicrogliaApp`, `createServer`, `listen`, `toNodeHandler`, `createLeasedApp`, `createApp`, `deepseekProvider`, `zhipuEmbeddings` |
| `@agentix-e/microglia-server/storage` | the storage contract a host implements and injects (`kv` + `log` + optional `tx`), its conformance suite, the descriptor schema, `memoryStorage`, `sqliteStorage` and `storageJournal` |
| `@agentix-e/microglia-server/stores` | six store adapters behind one port: SQLite, Postgres, remote, Cortex, plus the file sink |

## Storage contract and the default backend

```ts
import { checkStorageContract, sqliteStorage } from '@agentix-e/microglia-server/storage';

const storage = await sqliteStorage({ file: './microglia.sqlite' });
const report = await checkStorageContract(storage);
if (!report.ok) throw new Error(JSON.stringify(report.results.filter((r) => !r.ok)));
```

`sqliteStorage({ file?, driver? })` is the single-node default. One kernel, two drivers: `node:sqlite`
(first choice, no install, Node 22.13+), then `better-sqlite3` (an optional peer). Pass `driver: 'node'`
or `driver: 'better'` to pin one, or `handle` to reuse a connection you opened. When neither driver can
be loaded it throws `StorageUnavailable` (`MG_STORAGE_UNAVAILABLE`, `tried: ['node:sqlite',
'better-sqlite3']`) rather than falling through to another backend.

It stores four tables — `mg_meta` (schema version), `mg_kv`, `mg_log`, `mg_blob` — with WAL,
`synchronous=NORMAL`, `foreign_keys=ON` and a 5 s `busy_timeout`, and it advertises both
`transactions` and `rangeScan`. A host that wants its own backend implements `StorageAdapter` —
`open(scope)` returns a session with `kv` (`get` / `put` with `ifVersion` / `del` / `scan` with a
cursor) and `log` (`append` with an idempotency key, `read`), plus `tx` when the adapter advertises
transactions — and runs `checkStorageContract(adapter)` in its own CI. `STORAGE_CONTRACT_SCHEMA` is the
descriptor's JSON Schema for validators outside this process.

## Runtime

- Node 20.11 or newer (`engines.node >=20.11.0`), ESM only. CI runs on Node 22.x.
- `sqliteStorage` needs Node 22.13+ for `node:sqlite`, or the optional `better-sqlite3` peer; the rest
  of the package runs on the 20.11 floor with no native modules.
- Runtime dependencies: `hono`, `@hono/node-server`, `@agentix-e/microglia`, `@agentix-e/microglia-ui`.
  Installing the SDK never installs a router or a database.

## Links

- [Repository](https://github.com/AgentiX-E/microglia)
- [User guide](https://github.com/AgentiX-E/microglia/blob/master/docs/USER-GUIDE.md)
- [Architecture](https://github.com/AgentiX-E/microglia/blob/master/docs/ARCHITECTURE.md)

## Licence

MIT.
