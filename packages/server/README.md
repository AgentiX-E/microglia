# @agentix-e/microglia-server

**The HTTP, MCP and storage-adaptor half of Microglia.** It depends on the SDK; the SDK never
depends on it.

```bash
npm install @agentix-e/microglia-server
```

```ts
import { createServer, deepseekProvider } from '@agentix-e/microglia-server';

const server = await createServer({
  dir: './.microglia',
  namespace: 'acme',
  token: process.env.MICROGLIA_TOKEN,
  llm: deepseekProvider({ apiKey: process.env.DEEPSEEK_API_KEY! }),
});
```

Five endpoints — `POST /v1/feedback`, `GET /v1/recall`, `POST /v1/distill`, `GET /v1/knowledge`,
`GET /v1/health` — plus an MCP tool surface on `POST /v1/mcp`.

## Entry points

| Subpath | Contents |
|---|---|
| `@agentix-e/microglia-server` | `createServer`, `createApp`, `deepseekProvider`, `zhipuEmbeddings` |
| `@agentix-e/microglia-server/storage` | the storage contract a host implements and injects: `kv` + `log` + optional `tx`, its conformance suite, descriptor schema and `memoryStorage` |
| `@agentix-e/microglia-server/stores` | six store adapters behind one port: SQLite, Postgres, remote, Cortex, plus the file sink |

## Storage contract

```ts
import { checkStorageContract, memoryStorage } from '@agentix-e/microglia-server/storage';

const report = await checkStorageContract(memoryStorage());
if (!report.ok) throw new Error(JSON.stringify(report.results.filter((r) => !r.ok)));
```

A host that wants its own backend implements `StorageAdapter` — `open(scope)` returns a session with
`kv` (`get` / `put` with `ifVersion` / `del` / `scan` with a cursor) and `log` (`append` with an
idempotency key, `read`), plus `tx` when the adapter advertises transactions — and passes
`checkStorageContract(adapter)` in its own CI. `STORAGE_CONTRACT_SCHEMA` is the descriptor's JSON
Schema for validators outside this process.

## Runtime

- Node 20.11 or newer (`engines.node >=20.11.0`), ESM only. CI runs on Node 22.x.
- Runtime dependencies: `hono`, `@hono/node-server`, `@agentix-e/microglia`, `@agentix-e/microglia-ui`.
  Installing the SDK never installs a router or a database.

## Links

- [Repository](https://github.com/AgentiX-E/microglia)
- [User guide](https://github.com/AgentiX-E/microglia/blob/master/docs/USER-GUIDE.md)
- [Architecture](https://github.com/AgentiX-E/microglia/blob/master/docs/ARCHITECTURE.md)

## Licence

MIT.
