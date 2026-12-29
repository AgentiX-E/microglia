# @agentix-e/microglia

**A feedback data flywheel for agentic workflows, as a library.**

Microglia turns the corrections a user makes — a re-picked chart, an edited SQL statement, a
thumbs-down with a reason — into scoped, evidenced knowledge that the same application recalls on
the next request. It ships no UI, opens no socket, and requires no service. It runs on a CPU or in a
browser.

```ts
import { openMicroglia } from '@agentix-e/microglia';
import { EmbeddedMemory } from '@agentix-e/microglia/memory';
import { JsonlJournal } from '@agentix-e/microglia/memory/node';

const store = await EmbeddedMemory.open(new JsonlJournal({ dir: './.microglia' }));
const mg = await openMicroglia({ app: 'my-app', namespace: 'acme', store });

// 1. Before generating: recall what this workspace has already been taught.
const pack = await mg.recall({ task: 'ticket.classify', text: question, scope: { team } });

// 2. Generate, with `pack.rendered` in the prompt. Cite `pack.ids`.
const run = mg.begin({ task: 'ticket.classify', input: { question, team }, pack });
await run.complete(answer);

// 3. When the user corrects the answer, capture the correction.
await run.edit(corrected);

// 4. Fold accumulated feedback into knowledge. Run it off the request path.
await mg.distill();

// 5. Next request: the pack already carries the lesson.
```

That is the whole product. Everything else is refinement.

## Install

```bash
npm install @agentix-e/microglia
```

- **Zero runtime dependencies.** One install is the whole library.
- **Node 20.11 or newer**, ESM only, no native modules. The full suite runs on Node 22.x; the
  declared `engines.node` floor is `>=20.11.0`. The only entry that imports `node:` builtins is
  `@agentix-e/microglia/memory/node`.
- **Ships `dist` only.** Every subpath in `exports` resolves inside the tarball; the package is
  covered by a pack-and-import test in CI before any release.

## Entry points

| Subpath | What it is for |
|---|---|
| `@agentix-e/microglia` | `openMicroglia` and the run handle: capture, recall, distill |
| `…/capture` | the facade, feedback normalisation, export, erasure |
| `…/protocol` | contracts, pure algorithms, and the 45 publication gates |
| `…/evaluator` | evaluator programs as data, scoring, preference mining |
| `…/apply` | pack construction, gates, MMR, rendering |
| `…/distill` | rule and model interpreters, retrospection |
| `…/memory` | embedded store, lexical index, portable journal |
| `…/memory/node` | the JSONL journal — the only filesystem entry |
| `…/transport` | signed delivery events and the model-provider registry |
| `…/browser` | fetch client and offline outbox |
| `…/sql` | the text-to-SQL adapter |
| `…/store` | the control plane's storage port and in-memory / JSONL adapters |
| `…/control-plane` | thirteen commands, one pure `transition`, a replayable log |
| `…/eval` | the benchmark instrument, for hosts that re-run our readings |

The optional siblings are separate packages: `@agentix-e/microglia-server` (HTTP, MCP, storage
adapters) and `@agentix-e/microglia-ui` (catalogue, line language, AG-UI decoder).

## Host contract in one paragraph

Open **one task per trace** (`mg.openTask({ taskId, taskType })`), **one run per attempt**
(`task.begin({ attempt, input, pack })`), call `run.complete(output)` before any feedback, and fold
with `mg.distill()` off the request path. The corroboration identity is `taskId ?? run:${runId}`:
under the default policy a negative `outcome(false, code)` rule activates on the **8th distinct
task**, a reasoned down-rating on the **17th**, and a clarification or abstention on the **2nd** —
several questions sharing one `taskId` never corroborate. Scope matching is asymmetric: an absent
field on the *stored* scope matches a present filter value, while two present fields that disagree
reject. If a host records a reason outside its failure-class vocabulary, `recall({ ..., reasonCodes })`
joins the stored `reasonCode` set without putting host vocabulary into the library.

The full recipe, the arithmetic, and the regression test live in the
[user guide §4.4](https://github.com/AgentiX-E/microglia/blob/master/docs/USER-GUIDE.md#44-host-integration-the-whole-lifecycle-generic-and-domain-neutral).

## Release notes — 1.0.0

- Packages: `@agentix-e/microglia`, `@agentix-e/microglia-server`, `@agentix-e/microglia-ui`
  (all at `1.0.0`; `server → ui → sdk`, one-way).
- **Stable structural host surface from 1.0.0.** A host that talks to the library through shapes
  rather than imports needs only `openTask`, `recall`, `KnowledgePack.rendered`, `run.complete`,
  `run.outcome`, `run.rate`, `task.complete`, `distill` and `close`.
- `recall` accepts `reasonCodes` for a host reason that is not the failure class carried by a later
  hook (issue #1 request 4).
- Node range: `engines.node >=20.11.0`, ESM only, CI on Node 22.x; no native modules.
- The tarball carries the MIT `LICENSE` and this README; `dist/.tsbuildinfo` is excluded.

## Links

- [Quickstart](https://github.com/AgentiX-E/microglia/blob/master/docs/QUICKSTART.md)
- [Repository](https://github.com/AgentiX-E/microglia)
- [User guide](https://github.com/AgentiX-E/microglia/blob/master/docs/USER-GUIDE.md)
- [Architecture](https://github.com/AgentiX-E/microglia/blob/master/docs/ARCHITECTURE.md)
- [Glossary](https://github.com/AgentiX-E/microglia/blob/master/docs/GLOSSARY.md)

## Licence

MIT.
