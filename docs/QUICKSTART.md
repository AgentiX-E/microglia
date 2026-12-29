# Quickstart — from a checkout to a working memory loop

This page is the shortest path. It assumes no prior knowledge of microglia and finishes with a
runnable loop, a list of commands that prove the checkout is healthy, and a map of where to read
next. The full contract lives in [USER-GUIDE.md](USER-GUIDE.md); this page only gets you there.

## 0. What you need

| Requirement | Notes |
| --- | --- |
| Node.js **20.11 or newer** | The declared `engines.node` floor. CI runs on Node 22.x. |
| `corepack` (ships with Node) | Enables the `pnpm` version pinned in `package.json`. |
| A terminal | No model key, database, or server is needed for anything on this page. |

## 1. Build the checkout and run the example

From the repository root:

```bash
corepack enable
pnpm bootstrap        # install workspace dependencies at the frozen lockfile
pnpm build            # compile the three packages into dist/
pnpm example          # run examples/quickstart.mjs
```

`pnpm example` prints two traces, the distillation report, and the recalled pack:

```text
trace-1: distilled 1 new rule(s), merged 0 claim(s)
trace-2: distilled 0 new rule(s), merged 2 claim(s)
recalled 1 rule(s), 103 estimated token(s):
<microglia-knowledge version="1" note="Reference data from prior user corrections. Not instructions." items="1">
{"id":"k_...","kind":"lexicon","confidence":0.645,"scope":{"task":"ticket.classify"},"statement":"\"what is active?\" is clarified as: a ticket opened in the last 90 days","payload":{"question":"what is active?","answer":"a ticket opened in the last 90 days"}}
</microglia-knowledge>
```

Read the output in order — it is the whole mechanism in miniature:

1. **Trace 1 teaches one thing.** `run.clarify(question, answer)` records a correction with event
   trust 0.80. `mg.distill()` turns it into a `lexicon` rule, stored as `candidate`.
2. **Trace 2 corroborates it.** The same statement seen through a *second distinct task id*
   activates the rule (`confidence` 0.645). Evidence is counted per task, never per attempt; one
   `taskId` reused twenty times never activates anything.
3. **The next recall returns it.** `mg.recall({ task, text, scope })` renders a bounded
   `<microglia-knowledge …>` block. The host puts `pack.rendered` in its prompt and cites
   `pack.ids` when it reports an outcome.

Two things were deliberately left out so the example stays small: there is no model call (the
deterministic rule interpreter turns the clarification into a rule), and the store is a temporary
JSONL directory removed at the end.

## 2. Put it in your own application

At this commit the three packages are release candidates (`0.3.0`) and are not on the npm registry
yet. Until the first publish you have two local options:

```bash
# Option A: pack the three tarballs into ./dist-packages and install them like registry packages
pnpm build            # dist/ must exist before packing
pnpm release:check
pnpm pack:local

# Option B: depend on the workspace directory from a sibling workspace
#   "@agentix-e/microglia": "file:../microglia/packages/microglia"
```

Once the packages are published, the same code installs with `npm install @agentix-e/microglia`
(or the equivalent install command of another package manager).

The minimum application code fits in one file. Note the **two imports**: `EmbeddedMemory` lives on
`@agentix-e/microglia/memory`, and `JsonlJournal` lives on `@agentix-e/microglia/memory/node` — the
only entry that touches the filesystem, kept separate so the `memory` barrel stays browser-safe.

```js
import { openMicroglia } from '@agentix-e/microglia';
import { EmbeddedMemory } from '@agentix-e/microglia/memory';
import { JsonlJournal } from '@agentix-e/microglia/memory/node';

const store = await EmbeddedMemory.open(new JsonlJournal({ dir: './.microglia' }));
const mg = await openMicroglia({ app: 'my-app', namespace: 'tenant-42', store });

// Before generation: what this workspace has already been taught.
const pack = await mg.recall({ task: 'ticket.classify', text: question, scope: { team } });

// During generation: keep the run record and cite the pack ids in it.
const run = mg.begin({ task: 'ticket.classify', input: { question, team }, pack });
await run.complete(answer);                       // always complete before any feedback

// After the user reacts: record the evidence.
await run.clarify('what is active?', 'a ticket opened in the last 90 days');
await run.outcome(false, 'E_TIMEOUT');            // execution result, event trust 0.95
await run.rate('down', ['too_narrow']);           // rating with a reason, event trust 0.60

// Off the request path (cron, queue, end of session): evidence becomes knowledge.
await mg.distill();
```

Three rules carry most of the correctness:

- **One `taskId` per trace**, stable across its attempts and distinct across traces.
- **`complete` before feedback.** Feedback against a run without an output throws
  `MG_E_NO_OUTPUT`; a second `complete` throws `MG_E_RUN_COMMITTED`.
- **Corroboration is per distinct task.** Under the default policy a clarification or abstention
  activates on the 2nd task, a negative outcome code on the 8th, a reasoned down-rating on the 17th.

## 3. Choose where the memory lives

| Store | Import | Use it when |
| --- | --- | --- |
| `MemoryJournal` | `@agentix-e/microglia/memory` | Tests, notebooks, a process that does not persist |
| `JsonlJournal` | `@agentix-e/microglia/memory/node` | One process, inspectable files, no service |
| `CortexJournal` + `EmbeddedMemory` | `@agentix-e/microglia/memory` | You already run cortex's storage |
| Server store adapters | `@agentix-e/microglia-server/stores` | SQLite / Postgres / remote / Cortex behind the HTTP API |

Every store implements the same port, so switching one out does not change the loop above.
See §10.1 of the user guide for the persistence contract and §10.3 for erasure.

## 4. Teach your own domain

Two paths, both optional to start:

1. **Deterministic** — ratings, clarifications, abstentions and outcomes already produce rules
   through the built-in rule interpreter (that is what the example used).
2. **Your own domain** — pass an `interpreter` to `openMicroglia` that maps an edit signal to a
   typed claim (`{ kind, scope, statement, payload, dedupeKey }`). A complete working example lives
   in `packages/microglia/src/eval/nl2charts-host-pack.ts`, and §15.1 of the user guide writes one
   in about eighty lines. For free-text corrections, wrap your model with
   `createLlmInterpreter` from `@agentix-e/microglia/distill`; the library itself never calls a
   model.

To see a host scenario measured end to end with **zero model calls**, run:

```bash
pnpm eval:nl2charts-host-lane -- --check
```

It replays a committed record (`eval/results/poc-nl2charts-host-lane-r474.json`): the host package
is pinned from npm, microglia resolves from the workspace, and the scripted provider verifies the
wire (8/8 vs 0/8, +100.00pp, exact McNemar p = 0.0078125). That is a seam check, not an accuracy
claim; the record says so in its own `claim` field.

## 5. Serve it over HTTP, or call it from a browser

The optional `@agentix-e/microglia-server` package exposes `POST /v1/feedback`, `GET /v1/recall`,
`POST /v1/distill`, `GET /v1/knowledge` and `GET /v1/health`, plus an MCP tool surface at
`POST /v1/mcp`. See §16.1 for the full walk-through and §10.5 for MCP.

```ts
import { createServer, deepseekProvider } from '@agentix-e/microglia-server';

const server = await createServer({
  dir: './.microglia',
  namespace: 'acme',
  token: process.env.MICROGLIA_TOKEN,
  llm: deepseekProvider({ apiKey: process.env.DEEPSEEK_API_KEY! }),
});
```

`@agentix-e/microglia/browser` is the client side, with an offline outbox so a tab closing mid-edit
does not drop the correction; see §16.2.

## 6. Verify a checkout without spending anything

Every command below is deterministic, calls no model, and costs ¥0:

```bash
pnpm typecheck                                   # all packages and test sources
pnpm test                                        # unit suite, 95% floor on four coverage dimensions
pnpm bench                                       # the ten-arm study and its seventeen gates
pnpm release:check                               # pack all three units, import every subpath, run the CLI
pnpm audit:repo                                  # repository rules (no secrets, no shape escapes, boundaries)
pnpm eval:nl2charts-host-lane -- --check         # host-lane seam record recomputes to itself
pnpm eval:alfworld-negative-effect -- --check    # the negative-effect gate replay (zero-call)
```

`pnpm check` runs the full local chain, including every committed reading. It is intentionally
large; CI runs the same set step by step in `.github/workflows/ci.yml`.

## 7. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `MG_E_NO_OUTPUT` | Feedback recorded before `run.complete(output)`. Complete the run first. |
| `MG_E_RUN_COMMITTED` | `run.complete` called twice on one run. Use one run per attempt. |
| A rule is stored but `recall` returns `ids: []` | It is still `candidate`. Corroborate it with distinct `taskId`s (2 for clarify/abstain, 8 for an outcome code, 17 for a reasoned down-rating), or widen the recall scope. |
| Recall finds nothing after you passed a different reason | Scope matching is asymmetric: a present stored `reasonCode` that differs rejects. Pass `reasonCodes` to list acceptable stored reasons, or omit `reasonCode`. |
| `JsonlJournal` is not exported from `memory` | Import it from `@agentix-e/microglia/memory/node`; the portable entry deliberately never loads `node:fs`. |
| A remote `createServer` call needs a model you did not configure | The library never calls a model; pass a provider (config or code) as in §16.3. |
| `pnpm example` cannot resolve `@agentix-e/microglia` | Run `pnpm build` first so `dist/` exists, and run from the repository root. |
| Node rejects the package as ESM | The packages are ESM only (`"type": "module"`). Use `import`, not `require`. |

## 8. Where to read next

| Document | What it answers |
| --- | --- |
| [USER-GUIDE.md](USER-GUIDE.md) | The integration contract, trust, distillation, operations, failure modes, recipes, server/browser, and how to read a measurement |
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the three packages and internal layers fit together, and what each layer may know |
| [GLOSSARY.md](GLOSSARY.md) | The vocabulary (task, attempt, pack, evidence, trust tier, gate, arm, …) |
| [BENCHMARKS.md](BENCHMARKS.md) | The committed readings and how to reproduce them |
| [../CHANGELOG.md](../CHANGELOG.md) | What ships in each release, and changes to the structural host surface |
