# microglia

**A feedback data flywheel for agentic workflows, as a library.**

`microglia` turns the corrections a user makes — a re-picked chart, an edited SQL statement, a
thumbs-down with a reason — into scoped, evidenced knowledge that the same application recalls on
the next request. It ships no UI, opens no socket, and requires no service. It runs on a CPU or in a
browser.

```ts
import { openMicroglia } from '@agentix-e/microglia';
import { EmbeddedMemory } from '@agentix-e/microglia/memory';
import { JsonlJournal } from '@agentix-e/microglia/memory/node';

const store = await EmbeddedMemory.open(new JsonlJournal({ dir: './.microglia' }));
const mg = await openMicroglia({ app: 'nl2charts', namespace: 'acme', store });

// 1. Before generating: recall what this workspace has already been taught.
const pack = await mg.recall({ task: 'chart.recommend', text: question, scope: { domain } });

// 2. Generate, with `pack.rendered` in the prompt. Cite `pack.ids`.
const run = mg.begin({ task: 'chart.recommend', input: { question, domain }, pack });
await run.complete(spec);

// 3. When the user changes the answer, capture the change.
await run.edit(correctedSpec);

// 4. Fold accumulated feedback into knowledge. Run it off the request path.
await mg.distill();

// 5. Next request: the pack already carries the lesson.
```

That is the whole product. Everything else is refinement.

## Start here

| Document | What it answers |
| --- | --- |
| [docs/QUICKSTART.md](docs/QUICKSTART.md) | From a checkout to a working loop in five minutes: build, run the example, verify with zero-cost commands, troubleshooting |
| [docs/USER-GUIDE.md](docs/USER-GUIDE.md) | The integration contract, feedback kinds, trust, distillation, operations, failure modes, recipes, server/browser, and how to read a measurement |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the three packages and the internal layers fit together, and what each layer may know |
| [docs/GLOSSARY.md](docs/GLOSSARY.md) | The vocabulary used across the code and the guide |
| [docs/BENCHMARKS.md](docs/BENCHMARKS.md) | The committed readings and how to reproduce each one |
| [CHANGELOG.md](CHANGELOG.md) | What ships in each release and which changes touch the structural host surface |

## Why it exists

Every team that ships a generative feature ends up with the same two piles: a log of corrections
nobody reads, and a prompt that keeps making the same mistake. The feedback exists; the loop does
not. Observability platforms stop at storing the correction as a label on a trace, and memory
systems store facts without understanding that a *correction* is evidence about a *rule*.

`microglia` is the missing middle: it treats a correction as evidence, decides whether that evidence
is strong enough to steer a prompt, and forgets it when it stops being true.

| What it does | What it refuses to do |
|---|---|
| Captures ratings, edits, preferences, outcomes, clarifications | Render UI, own your HITL surface |
| Weights evidence by source trust and counts contradictions | Call a model you did not configure |
| Distills claims into scoped, deduplicated, evidenced rules | Run a server, a database, or a queue |
| Recalls a bounded, diversified prompt block | Require GPU, CUDA, or a fine-tuning loop |
| Reports why each rule is active, demoted, or retired | Send your data anywhere |
| Projects knowledge into `@agentix-e/cortex` | Own the memory substrate — decay, bitemporal facts and conformance are `cortex`'s product (**8.39**) |

## What this is, and what has been measured for it

Three claims travel with the phrase *data flywheel*, and they have different amounts of evidence behind
them. Keeping them apart is the difference between reading this repository correctly and reading it as
a text-to-SQL system:

| Claim | Status | Evidence |
|---|---|---|
| **The architecture is scenario-agnostic** | **holds** | `core` is 7.1k lines with no scenario type in any public signature; `task` is a free-form string; subpath exports let a host take retrieval without the distiller; two hosts already embed it |
| **The mechanism transfers across scenarios** | **hypothesis** | one scenario has 26 registered iterations; the other has 68 tasks. Details below |
| **It pays commercially in any scenario** | **untested** | no scenario has produced an effect this project would ship on |

**The scenarios in this repository, and what each is for.** `nl2charts` (chart re-picking) is the one in
the quick start and the one the mechanism was designed against: a correction is a preference, rules are
about a vocabulary, and transfer is measurable across domains. **text-to-SQL on BIRD is the hostile
case, not the product** — a per-question evidence hint the benchmark supplies competes with anything the
memory has to say, and twenty-six iterations of measurement there are reported in full under
[Does it actually work?](#does-it-actually-work). τ²-bench (tool calling) is the second harness, and its
reading is a null at a resolution that cannot see one point.

**So: this library is what a host embeds, and text-to-SQL is one host.** That matters for how
comparisons should be read. Systems on the BIRD leaderboard — XiYan-SQL, CHASE-SQL and the rest — are
not alternatives to this project; they are **hosts whose pipeline could embed it**, and the competitive
question about them is whether a pack improves their generation, not whether our execution accuracy
beats their execution accuracy. RSL-SQL and CHESS appear in this repository's documentation for a
different reason again: they each published **one ablation on the same benchmark**, which is the only
unit in which our number and theirs are the same quantity.

```ts
// The same loop, a third scenario: nothing in the API knows about charts or SQL.
const pack = await mg.recall({ task: 'ticket.classify', text: subject, scope: { team } });
```

## What is in the box

| Package | Role | Runtime dependencies |
|---|---|---|
| `@agentix-e/microglia` | The library: domain model, store, distillation, pack construction, facade, provider contracts | none |
| `@agentix-e/microglia-server` | The stateless app (`createMicrogliaApp`), HTTP ingestion and recall on Hono, an MCP tool surface (`POST /v1/mcp`) serving `2025-06-18` and stateless `2026-07-28`, a Node `http` bridge, DeepSeek and Zhipu providers | core, `hono` |
| `@agentix-e/microglia-server/stores` | Six store adapters behind one port: SQLite, Postgres, remote, Cortex, plus the file sink | core |
| `@agentix-e/microglia-server/storage` | One storage contract a host implements and injects: `kv` with compare-and-set, an idempotent append-only `log`, optional transactions, its conformance suite, descriptor schema, the journal bridge and the default single-node `sqliteStorage` adapter | core |
| `@agentix-e/microglia-ui` | The presentation half: a component catalogue, the line language, two renderers, the AG-UI decoder, A2UI v0.9 encoding | core |
| `@agentix-e/microglia/browser` | Client with an offline outbox; talks to the node server | core |
| `@agentix-e/microglia/protocol` | The measurement apparatus: 45 validity gates, their publication order, and the `LaneAdapter` contract a scenario implements to be scored by it | none |

`core` is the whole mechanism in one install and has **no runtime dependency**, so it bundles for the
browser unchanged. `protocol` is the exception to "the library is the product": it is the instrument that
decides whether a claim about the library may be published, it has no runtime dependency either, and it is
separate so that a second application scenario can be measured by the same apparatus instead of writing a
weaker one beside it. **What the second scenario found is worth stating plainly, because it corrects an
earlier version of this file**: the apparatus is scenario-agnostic — τ²-bench is scored by the same gate
function, the same publication order and the same artefact schema with no edit to a gate — and the gate
*set* is not. A gate fires when the lane ran the arm whose bookkeeping it reads, so the committed τ²
record fires four of the 45 gates (two vacuously), its record type can supply fourteen, and thirty-one
name the experiment τ² never ran. That is a catalogue, not a universal instrument, and the audit that
says so is committed beside the lane. Its modules are also reachable as
subpaths, which is how a host that only needs retrieval keeps the distiller out of its bundle:

```ts
import { buildPack } from '@agentix-e/microglia/apply';   // retrieval only
import { EmbeddedMemory } from '@agentix-e/microglia/memory';
import { registerProvider } from '@agentix-e/microglia/transport';
```

| Entry | Contents |
|---|---|
| `@agentix-e/microglia` | `openMicroglia`, the run handle, knowledge lifecycle |
| `…/protocol` | contracts, pure algorithms (statistics, diff, guard, similarity), the 45 publication gates |
| `…/evaluator` | declarative evaluator programs, deterministic scoring, preference mining and the evolution loop (product layer) |
| `…/capture` | the facade, feedback normalisation, export, doctor |
| `…/apply` | pack construction, 24 injection gates, MMR, budget, rendering |
| `…/distill` | rule interpreter, model interpreter, generalisation, retrospection |
| `…/memory` | `EmbeddedMemory`, lexical index, `MemoryPort`, the portable journal |
| `…/memory/node` | the JSONL journal — the only entry that touches the filesystem |
| `…/transport` | webhook events, HMAC signing, the retrying dispatcher, model-provider registry |
| `…/browser` | fetch client and offline outbox |
| `…/eval` | the benchmark instrument, for hosts that re-run our readings |
| `…/sql` | the text-to-SQL adapter: execution, guards, schema linking, diffs |
| `…/store` | the control plane's storage port, plus in-memory and JSONL adapters |
| `…/control-plane` | thirteen commands, one pure `transition`, and a log that replays to the same state |

**The last two are the flywheel's other half.** Everything above answers "what may be injected"; the
control plane answers "what has this flywheel decided, and may we promote it". It is a pure function over
state — `transition(state, command, at)` — with the clock, the store and the queue pushed into an
imperative shell, so the sixteen decisions it makes (thirteen commands, two gates, one promotion rule) are
testable without either. Its log carries the hash of the state and of the effects each command produced,
which makes "the log is complete" a comparison rather than a promise: rehydrating a truncated, reordered or
edited log fails with the sequence number of the event that did not rebuild.

```ts
import { createControlPlane } from '@agentix-e/microglia/control-plane';
import { JsonlStore } from '@agentix-e/microglia/store';

const store = await JsonlStore.open(fileSink('flywheel.jsonl'));   // any two-method sink
const plane = createControlPlane({ store, clock: () => Date.now() });
await plane.apply({ kind: 'cycle.assess', cycleId: 'c7', suiteRevision: 's3',
                    baselineRunId: 'run_base', candidateRunId: 'run_cand', contaminationRate: 0.01 });
const receipt = await plane.apply({ kind: 'gate.evaluate', subject: 'promotion', id: 'p_12' });
// receipt.result → { decision: 'withhold', verdict: 'REGRESSION', blockers: ['rollback-pending'] }
```

**The port is eight methods and there are six adapters behind it.** `MemoryStore` and `JsonlStore` ship
with the SDK because they need nothing; the other four live in `@agentix-e/microglia-server/stores` so
that installing the SDK never installs a database: `openSqliteStore(file)` for a file, `pgStore({ client })`
for Postgres, `remoteStore({ url })` for a peer process, `cortexStore(storage)` for a Cortex installation.
All six run **the same conformance suite** — the one the SDK's two stores run, not a second one written
against the adapters, because a second suite is a second definition of correct.

`pnpm eval:parity` is the claim that the HTTP face and the library are one implementation, and it is
measured in bytes: one command sequence applied twice — directly and through `POST /commands` — with
`JSON.stringify(receipt)` compared to the response body, **13/13 identical** (bodies of 112–358 bytes, so
the thirteen are answers rather than stubs), both planes ending on
`stateHash 8d9e99b0b99af232` and each replaying its own log to it. A field-by-field comparison would pass
a key the serialiser dropped, a reordered object, and an `int8` column that arrived as a string.


The directory names are not a second vocabulary: every entry is one directory under
`packages/microglia/src`, and `release-units.test.ts` fails if either side gains a name the other does
not have. Before R296 the directories were still called `kernel`, `providers`, `delivery` and
`retrospect` — four aliases a reader had to learn, and four second doors to a surface the manifest
already names.

The generic host-integration contract — one `openTask` per trace, one `begin` per attempt, the
corroboration arithmetic under the default policy (an outcome code activates on the 8th distinct task,
a reasoned down-rating on the 17th) and the scope-matching asymmetry — lives in the user guide's
[host integration section](docs/USER-GUIDE.md#44-host-integration-the-whole-lifecycle-generic-and-domain-neutral),
and is executed as a regression test in `packages/microglia/src/capture/__tests__/host-integration.test.ts`.

## Install

The three packages are at 1.0.0. Until the first npm publish, build the workspace
(`pnpm bootstrap && pnpm build`) and link it from another workspace or `pnpm pack:local`; the commands
below apply unchanged once the packages are on the registry.

```bash
pnpm add @agentix-e/microglia           # the SDK: one install, zero runtime dependencies
pnpm add @agentix-e/microglia-server    # optional: the HTTP, MCP and storage boundary
pnpm add @agentix-e/microglia-ui        # optional: the catalogue, the line language, the decoder
```

The three are one library with three surfaces and a one-way dependency between them:
`server → ui → sdk`. A host that only embeds the library installs neither of the other two, and a host that
only renders installs `ui` alone.

`npm install` is equivalent (`pnpm add`, `npm install`, `yarn add`); the package has no install scripts.

Node 20.11 or newer (the declared `engines.node` floor), ESM only, no native modules. CI runs the full
suite on Node 22.x; `/memory/node` is the only entry that imports `node:` builtins. The default
single-node storage adapter (`sqliteStorage`) is the one exception to the floor: it loads `node:sqlite`
on Node 22.13+, and falls back to an optional `better-sqlite3` peer on older runtimes, failing with
`MG_STORAGE_UNAVAILABLE` when neither is present.

## Three ways to run it

**In one process.** `core` only: the facade reads a journal from disk, your code calls it.

**Behind HTTP.** `@agentix-e/microglia-server` serves five endpoints — `POST /v1/feedback`,
`GET /v1/recall`, `POST /v1/distill`, `GET /v1/knowledge`, `GET /v1/health` — so a browser never holds
your model key or your store.

```ts
import { createServer as createHttpServer } from 'node:http';
import { createMicrogliaApp, toNodeHandler } from '@agentix-e/microglia-server';
import { sqliteStorage } from '@agentix-e/microglia-server/storage';

// One request, one lease: the app opens the scope, serves, and releases. No process state to warm.
const app = createMicrogliaApp({
  storage: await sqliteStorage({ file: './.microglia/microglia.sqlite' }),
  scope: { namespace: 'acme' },
  token: process.env.MICROGLIA_TOKEN,
});

// Any of four shapes serves the same bytes: `app.fetch` (a web-standard (Request) => Response),
// `toNodeHandler(app)` on node:http, `@hono/node-server`'s `serve({ fetch: app.fetch })`, or a
// route handler that calls `app.fetch` directly.
createHttpServer(toNodeHandler(app)).listen(8787);
```

`createServer({ dir, namespace })` is the standalone process on top of the same app: it opens
`microglia.sqlite` under `dir` through `sqliteStorage`, mounts the control plane when one is supplied,
and exposes `server.app` and `server.use(fn)` for a one-shot facade call.

```ts
import { createServer, deepseekProvider } from '@agentix-e/microglia-server';

const server = await createServer({
  dir: './.microglia',
  namespace: 'acme',
  token: process.env.MICROGLIA_TOKEN,
  llm: deepseekProvider({ apiKey: process.env.DEEPSEEK_API_KEY! }),
});
```

**In the tab.** `@agentix-e/microglia/browser` queues a correction before sending it, so a tab that
closes mid-edit does not lose the only signal worth collecting:

```ts
import { createClient, persistedOutbox } from '@agentix-e/microglia/browser';

const mg = createClient({
  endpoint: 'https://api.example.com',
  token,
  outbox: persistedOutbox(localStorage),
});

const pack = await mg.recall({ task: 'chart.recommend', text: question });
await mg.feedback({ run: { task, input, output, packIds: pack.ids }, feedback: { type: 'edit', after } });
```

**Providers are configuration or code.** Both are first class: pass an instance, or register a factory
and name it in config.

```ts
registerProvider('llm', 'my-gateway', (config) => new MyGateway(config));
createServer({ dir, namespace, llm: { id: 'my-gateway', endpoint: 'https://llm.internal' } });
```

## Does it actually work?

The repository ships the instrument, not just the claim. `pnpm bench` runs ten arms over a fixed
corpus plus three micro-ablations, and refuses to pass if any of seventeen gates fails:

| Arm | What differs | Final accuracy | Reading |
|---|---|---|---|
| `baseline` | no memory | 31.79% | the counterfactual |
| `full` | capture → distill → recall → apply | **100.00%** | the loop works on systematic error |
| `noise` | 20% of corrections point at a wrong chart | 100.00% | a noisy minority does not steer the pack |
| `no-generalization` | scope widening disabled | 83.21% | transfer needs widening (32.86% on an unseen domain) |
| `unguarded` | trust ceiling removed, same poison | 53.57% | the guard is load-bearing (−46.43pp against `full`) |
| `poison` | untrusted claims injected | 100.00% | quarantine holds |
| `narrow-budget` | pack fits one rule instead of eight | 31.79% | the pack is the delivery mechanism |
| `no-credit`, `no-contradiction` | module off | 100.00% | no effect on a clean corpus — see the micro-ablations |
| `corroborated-only` | a rule needs two independent corrections (`minEvidence: 2`) | 96.43% | requiring corroboration costs 3.57pp here |
| **fact store** (competitor shape) | extract, dedupe, retrieve the closest sentence | **56.07%** | memory helps, but recall without governance stops at +24pp |
| fact store, same poison | untrusted claims ingested | **19.64%** | worse than no memory at all |

The micro-ablations measure the modules a clean corpus cannot exercise: credit assignment withdraws a
rule that failed every time, contradiction resolution keeps one active rule where tolerance keeps
two, and diversification more than doubles the distinct claims a pack carries.

The fact-store row is the competitor comparison: an ADD/UPDATE/DELETE memory, implemented generously
and run on the same corrections. It gains 24pp over no memory and loses everything under the poison
that quarantine stops — which is the argument for the governance layer, measured rather than asserted.

### On a public benchmark, the prefix form is worth less than nothing

Those arms run on a synthetic corpus built to have systematic, repeating defects — the case the
mechanism was designed for. The same mechanism on BIRD Mini-Dev, a public one-shot text-to-SQL
benchmark, measures the other case, and it is the one you should read first:

| Arm | Position | Δ vs no memory | n |
|---|---|---|---|
| lexical schema linking (pruned DDL) | input | −8.00pp | 350 |
| rule pack injected before the question (`full`), pooled over two dispatches | input | **−2.29pp** (p = 0.052) | 700 |
| `full-verified` — only rules that reproduce their own correction | input | +0.71pp (p = 0.42) | 700 |
| value samples in the DDL | input | +0.29pp | 350 |
| model selection over five draws | output | −2.43pp | 350 |
| **oracle over five draws** | **ceiling** | **+3.52pp** | 350 |

The mechanism behind the negative rows is now measured rather than guessed, and it is specific enough to
act on. Every committed case carries the query the model wrote **with** the pack and the one it wrote
**without** it, so what the pack did to the query can be read directly, at zero cost and with no model
call. On the 1,534-question dev split, 692 queries are byte-identical between the two arms and 155 contain a
schema name that appears in neither the baseline query nor the question — a name the rule supplied and the
question never asked for. Those 155 lose **9.68pp**; the rest of the corpus gains **1.45pp**. The harm is not
"too much text", it is not relevance, and it is not the channel a rule arrived on (all three were measured and
all three are flat). It is **an imported name**.

| Group | Questions | Δ vs no memory | Already-correct queries destroyed |
|---|---|---|---|
| memory query names something the question does not | 155 | **−9.68pp** | **35.71%** |
| memory query names only what the question does | 1,379 | +1.45pp | 4.56% |

The repair rate is the same in both groups (11.76% against 10.04%); only the damage differs, by a factor of
7.8. `pnpm eval:query-diff` reproduces the table from `eval/results/poc-sota-bird-dev-R26-channels.json` and
the workflow compares it byte for byte.

**Where the name comes from decides what you can do about it, and the answer is not the one this section
gave in its previous revision.** The pack's text is stored for every question, so the two candidates are
separable: a rule said the column, or the model read the `CREATE TABLE` statements and picked a real column
nobody had asked for.

| Where the imported name came from | Questions | Δ vs no memory | Already-correct queries destroyed |
|---|---|---|---|
| the pack's own text names it | 60 (38.7%) | −8.33pp | 36.36% |
| the pack does not, and the query executed | 94 (60.6%) | −9.57pp | 34.04% |
| the pack does not, and the query never ran | 1 (0.6%) | — | — |

The two buckets are damaged by the same amount — 1.24pp apart, against a 14.74pp interval — so **the harm is
not a rule naming a column. It is the pack changing what the model writes, and the imported name is the
symptom.** Scoping a rule's vocabulary to words the request already uses therefore does not reach it: in 61%
of the damaged questions the rule named nothing at all, and the query still went looking for a column the
question never mentioned. `pnpm eval:mediation` reproduces the table, and the workflow asserts the number
that withdrew the previous claim.

What survives is the check on the query rather than on the rule — and it has now been tested on a corpus
this project never touched. BIRD **train** shares no database with dev: **7,000 questions over 58 databases**,
five cross-fitted folds, 14,479 model calls.

| | dev (1,534 questions) | train (7,000 questions) |
|---|---|---|
| accuracy without memory | 57.43% | 58.21% |
| accuracy with memory | 57.76% | **57.50%** |
| **delta, clustered interval** | +0.33pp [−0.63, +1.36] | **−0.71pp [−1.27, −0.18]** |
| the read-time filter recovers | +0.98pp | **+0.51pp** |
| gated result | +1.30pp | **−0.20pp** |

**Out of sample, the memory makes the product worse, and the filter recovers 72% of the cost without making
it better than not using memory at all.** Five of five folds are negative. The interval excludes zero and the
McNemar p is 0.0172; the magnitude, though, is 0.71pp against the 0.82pp this sample was sized to resolve,
so the run is filed as *within 95% but under 80% power* — the same category as four of the seventeen earlier
runs. The direction is settled. The size is at the edge of the instrument. The filter itself is real — it
discards 7.8% of the questions and those questions are the damaged ones (−6.57pp against −0.22pp, gap
[−10.99, −1.92] at p = 0.0158), the improvement survives leave-one-database-out (0.45–0.62pp across 58
databases), and it sits outside a permutation null of random discards of the same size (p = 0.0002). The
gated arm's −0.20pp is simply not distinguishable from zero.

**The pack is a reshuffle, and a reshuffle on unequal bases is a cost.** Split the same 7,000 questions by what
memory did rather than by what it was worth: it repairs **6.39%** of the 2,925 questions the bare attempt got
wrong and breaks **5.82%** of the 4,075 it got right — **0.79 repairs per break**. That ratio looks like a near
miss against parity. Parity was never the bar. A repair can only happen on a question the bare model got wrong
and a break only on one it got right, so memory breaks even when the exchange rate equals **the odds of the bare
model being right**: 4,075 / 2,925 = **1.393**. Against that, 0.79 is a **43% shortfall**, and the two ways out
are arithmetic rather than rhetorical — repairs of **8.10%** at fixed breaks, or breaks of **4.59%** at fixed
repairs. Both directions keep happening at rates of the same order on dev too (10.26% repaired, 7.04% broken);
the base effect is what decides the sign.

Which makes the filter's precision, not its existence, the thing that decides the product. A filter that could
see every break would remove 237 questions and be worth **3.39pp**. This one removes 548, catches 32.1% of the
breaks and throws away 21.4% of the repairs: **15.2 questions spent per net error prevented**, **15.2% of the
ceiling** realised. In sample it was no better — 10.3 questions per net error, 24.2% of the ceiling — so the
limit is the signal, not the corpus it was measured on.

That makes the recommendation narrower than it was, and it is the useful form of a negative result:

> **Verify the generated statement against the request before you execute it.** That costs one comparison,
> it is in your control, and out of sample it is worth +0.51pp of execution accuracy. Do not expect the rules
> themselves to pay for the attention they cost — on a corpus that is not yours, they cost accuracy.

**Why the filter works is not why we thought.** The damaged questions are those whose generated query names
something neither the question nor the bare attempt mentions. On dev, 38.7% of those names were traceable to
the rule's own text; on train, **19.5%** are, and only 19.4% of the filter's recovery comes from questions a
rule named anything in. The rules do not have to name the column to push the model into over-specifying — so
the filter is a property of the query, not of the rule, and it works without knowing what the rules said.

You can reproduce all of it without a model call: `pnpm eval:out-of-sample` recomputes both columns from the
two committed artefacts, `pnpm eval:query-diff` and `pnpm eval:gate-stability` produce the pieces, and the
workflow asserts 36 numbers from them on every push — including the two rates, the exchange rate between
them, and what fraction of its own ceiling the filter realises.

**And the filter is a differential instrument, not a validity check.** Point it at one query — anchor the
same grounding rule on the question alone, with no baseline to subtract — and it degenerates. It flags
**94.8%** of the 6,990 bare attempts that have a query, because a correct query necessarily names tables
and columns the question does not spell out. Within that hit set it still separates (−12.58pp, clustered
interval [−22.15, −2.92]), but that is a *question-phrasing* effect: the 5.2% it leaves alone are the
questions that name their own tables, and those are easier questions. Youden's index says what the raw gap
cannot: **0.0257**, against **0.1068** for the diff-anchored filter. Loosening the rule to accept inflected
identifiers cuts the flag rate to 75.8% and lifts J only to 0.0700 — still under the bar. What the flag
rate cannot show is visible on the questions it passes: of the **1,693** the bare rule leaves clean, the
pack's query imports a name on **99 (5.8%)**, and on dev 24 of 395 (**6.1%**). That is the imported-name
finding reproduced under a second, independent rule — the phenomenon is real; the standalone check is not.
What the filter measures is the *difference* between two statements, so a deployment that wants it has to
generate twice: once with the rules, once without, and compare. That is a real cost and it is the reason
the product claim stops here rather than at "a cheaper filter".

`pnpm eval:validity` recomputes the whole reading from the same two artefacts, and the workflow asserts
twenty-two numbers from it, including the flag rate under both rules and the Youden index against the bar
the registration fixed before the number existed (`prereg/R33.md`).

**And the population cannot rescue it either.** If memory cannot be made better, it might be shown less often:
a repair is only possible on a question the bare model got wrong, so a gate that admits memory only to those
would make the break rate zero by construction and collect the whole repair rate — **+2.67pp**, the largest
number in this record. The gate does not have to be good, only better than random: it needs **47.6%** of its
admitted questions to be ones the bare model would have failed, against a 41.8% base rate.

A gate built from published selective-retrieval work (SKR's kNN signal, in lexical form: the share of a
question's ten nearest neighbours in the same database that the bare model got wrong) reaches **62.4%
precision** — 20.6pp over the base rate, three and a half times the lift the registration asked for — and
returns **−0.05pp** on an interval that covers zero. The arithmetic was not wrong; it was about the wrong
population. **The precision bar belongs to the admitted set, not to the corpus**, and selection moves it: as
the gate tightens, the break rate *inside* the set climbs from 5.50% to **9.68%** while the repair rate stays
flat, so the bar climbs 16.8pp alongside the gate's 20.6pp and the two never cross. A question whose
neighbours failed is not one the pack can repair; it is one the model is *unstable* on, and an unstable
answer breaks as easily as it is fixed.

Across five gates and thirty registered points the best out-of-sample result is **+0.11pp** of that 2.67pp
ceiling — **4.0%**, on an interval that covers zero. The read-time filter, by comparison, realised 15.2% of
its own ceiling and still did not pay.

> Nothing ships. The rules do not pay for what they cost, a smaller dose does not fix them, and no gate that
> can run before generation selects the questions where they would help.

`pnpm eval:admission` recomputes every number in that paragraph from the same artefact, and the workflow
asserts twenty-five of them on every push (`prereg/R34-admission.md`).

**And the store cannot be pruned either, for a reason that is now specific.** The obvious store-side
intervention is to drop the rules that break and keep the ones that repair, which presupposes that a rule has
a value that travels. It does not. Across 203 rules and 13,578 injections the per-rule records are more
dispersed than the pack structure alone explains (χ² **293.3** against a permutation null of **209.6**,
p = **0.0047**) — the first real structure this project has found in the store — and that structure
**does not survive being measured somewhere else**: the same rules measured on two disjoint sets of
databases correlate **−0.13**, agree in sign on **49.1%** of the 53 rules that moved in both halves, and a
Spearman–Brown extrapolation gives a full-length reliability of **−0.31**. A prune built on that would
remove rules at random. The actionable version fails too: flagging the 58 rules that looked harmful over at
least ten showings covers 2,545 questions which returned **−0.55pp** against **−0.49pp** for the rest — a
0.06pp difference on an interval of [−1.97, +1.56].

**And the one variable that did move turns out to be the questions, not the count.** 423 questions whose
pack held a single rule returned **+3.07pp** against **−0.96pp** for the 6,576 that held two —
**+4.03pp [+0.76, +6.62]** clustered by database — and the arm that settles it had already been paid for:
R25 carried a `full-one` arm that gives the first rule to *every* question. On the same 1,534 it reads
**−0.33pp [−1.65, +1.25]**. The sign reverses, and the reason is visible in the cells: singleton questions
repair at the same rate as pairs (9.5% against 9.0%) but break at nearly half of it (4.2% against 7.8%).
A store that has one relevant thing to say about a question says it without disturbing much.

**The pack is not additive, which is the part that matters.** The two arms differ by one rule, so the
contrast decomposes, and the second rule does not simply add its own effect:

| the question was… | pair right | pair wrong | |
|---|---|---|---|
| one the bare model missed | 23 | 15 | it repairs 23, and prevents 15 that the single rule would have repaired |
| one the bare model answered | 24 | 27 | it prevents 24 breaks, and causes 27 |

The second rule carries **23 repairs and 27 breaks** — 0.85 per break, a net harm on its own record — but
it also **prevents 15 repairs and 24 breaks**, because the first rule answers differently when it is alone
in the block. The four cells sum to the measured −5 questions. An exchange rate says the same thing from
the other side: the pair clears **0.737** of the bare model's 1.335 hurdle, the single rule clears
**0.672**, so truncating the pack moves the arm away from paying.

**Two independent store draws, and the same folds in both.** The store is distilled separately for each
fold, and the split is seeded, so fold *k* is the same questions in every draw. That makes the per-fold table
a paired measurement rather than a curiosity — the project has two draws of it:

| fold | questions | first draw | second draw | both intervals span zero |
|---|---|---|---|---|
| 0 | 307 | 0 | −2 | yes |
| 1 | 307 | −4 | −1 | yes |
| 2 | 307 | +4 | +5 | yes |
| 3 | 307 | **−5** [−2.55, −0.66] | −1 [−2.93, +2.06] | **no** on the first, yes on the second |
| 4 | 306 | 0 | −2 | yes |
| **pooled** | **1,534** | **−0.33pp [−1.65, +1.25]** | **−0.07pp [−1.34, +1.20]** | **yes** on both |

Three folds keep their sign; the two that do not are exactly zero on the first draw and have none to keep.
The pooled null reproduces, and so do the two statements that matter for a product: the second item is a net
harm in both draws (**23/27** and **20/23**, 0.85 and 0.87 repairs per break), and one rule clears less of
the hurdle than the pair in both (**0.672 against 0.737**, then **0.708 against 0.721**).

**What the second draw takes away is the one fold that looked decided.** Fold 3 is the only row in either
draw whose interval excludes zero — **−5 questions, [−2.55, −0.66]** — and on the second store it covers zero
at [−2.93, +2.06]. The fold that is positive twice (+4, +5) spans zero both times. So no fold in either draw
yields an effect distinguishable from noise, which is why this README does not offer a rule-count setting
with a caveat: there is nothing to set it against.

> The item count is not a knob. Anything that tunes how many rules a prompt carries is tuning an
> interaction it cannot observe.

`pnpm eval:ledger` recomputes every number in the ledger paragraphs from `poc-sota-bird-train.json` and
`pnpm eval:pack-assign` recomputes the assignment from the dev run, `pnpm eval:lexicon` recomputes the
definitional grain's reach, licence, two deltas and exchange rate from its own artefact, `pnpm eval:frontier`
recomputes the reach ceiling from the corpus's own annotations, `pnpm eval:resolution` recomputes all 98
arm rows and their prices from the twenty committed artefacts, and `pnpm eval:coupling` recomputes the
layer table from the source tree; the workflow asserts fifty-six fields of the first two on every push,
thirty-one across the R37 round, sixteen of the frontier, fifteen of the ledger and eleven of the layer
table (`prereg/R35-ledger.md`, `prereg/R36-pack-assignment.md`, `prereg/R37-lexicon-grain.md`,
`prereg/R38-term-frontier.md`, `prereg/R39-arm-resolution.md`, `prereg/R40-layer-split.md`).

The other half of the reason is not a tuning problem, and it is worth stating before you integrate:

> A rule distilled from one correction repairs **22.6%** of the questions a bare retry cannot fix —
> **on the question it came from**. Pointed at a foreign question it repairs 29 and breaks 29 out of
> 892 trials: **+0.00pp net**. A rule and its case are one object.

### The grain of a memory write: a term, and the answer belongs to the corpus

Six rounds changed *which* sentences a prompt carried, how many, and what they were called. R37 changed what
a memory item **is**: instead of a sentence of advice, a store of `{term, statement}` pairs where the term is a
phrase copied from the question that taught it. A definition has a referent and can be checked against the
question in front of the reader; advice has none, so it is applied wherever it is read. Two predicates enforce
that: a candidate whose term is not in its own question is refused at write time, and an entry is rendered at
read time only on a question that contains its term.

The arm is licensed, and it is almost never renderable. 179 entries were distilled from 547 corrections — 0.33
per correction — and those 179 carried **13 distinct terms** a held-out question repeats, so the block rendered
on **132 of 1,534 questions (8.6%)**, with two of them (`cards`, `drivers`) accounting for 107 of the 132. Every
rendered line's term was re-found in its own question: **132 of 132**, zero unlicensed.

| contrast, dev split, 1,534 questions | reading |
|---|---|
| definitional grain − rule grain | **−0.59pp** [−2.09, +0.91], 65 gained / 74 lost |
| definitional grain − no memory | **+0.13pp** [−0.59, +0.85], 17 / 15 |
| its exchange rate across the split | 0.854 against the 1.335 hurdle |
| the same rate on the 132 questions it reached | 5 repairs / 4 breaks, clearance 1.18 |

The registration said in advance that a reach under a quarter of the split makes the round **inconclusive by
feasibility** rather than a refutation of the grain, and that clause fired. So the close is not "definitions do
not pay". It is the arithmetic: a definition is reusable only where a corpus reuses a phrase, and this one does
not. 127 of the 132 covered questions already carried a curated definition from the benchmark itself, so the
learned entry was a second copy of a hint the model already had.

> A memory item can be a term with a referent. Whether that is a lever depends on how often the words come
> back, and on this corpus they do not.

### Why that was a ceiling and not a badly built store

The obvious reply to the paragraph above is that the store was built badly, so the next round tested that
reply against the corpus instead of against the store. BIRD's `evidence` block is itself a store of
definitions — one per 90% of dev questions, keyed by phrases the questions use — so its keys are the key
universe a definitional memory could have had. Ranked by the questions they reach:

| store size | the corpus's own keys | the arm |
|---|---|---|
| 13 keys, the arm's own count | **241 questions** (density ≥ 0.5) | 132 |
| keys needed to reach 25% of the split | 53 | never reached 25% |
| ceiling with every vocabulary key held | **65.9%** | — |

So the arm was within a factor of 1.8 of what its store size could do, and the limit is in the corpus:
**the phrases a corpus defines are the phrases it mentions once.** A key used in three questions or fewer
carries an annotation in **96.7%** of them; a key used in fifty or more carries one in **7.7%**. The corpus
defines what it says once and says what it does not define. A memory retrieved by the question's own words
can only act on words that come back, and holding every vocabulary key still leaves **34.1%** of the split
unreachable.

Ranked without that filter the frontier looks enormous — two keys, `list` and `name`, reach a quarter of the
split — and it is the frequency of English rather than the reach of a definition, which is why the reading
publishes a band of three thresholds and takes the most generous one for its verdicts.


### Why the memory numbers disagreed: eighty of them were never measurements

Every claim in the paragraphs above is an arm inside a run, and until this round no arm had ever been put
beside the difference its own sample could resolve. `pnpm eval:resolution` does that for all **98 published
arm rows over 20 artefacts**, recomputing each delta from its discordant counts and printing the smallest
delta 80% power would have found:

| reading | what it says |
|---|---|
| rows decided by their own sample | **18 of 98** — and every one is larger than **4.5pp** |
| median floor at 350 questions | **4.38pp** over 75 rows |
| median floor at 1,534 questions | **2.07pp** over 22 rows |
| the one 7,000-question design | **0.82pp** |
| `full − none` | **20 runs, 18 negative, 2 positive, 1 decided, 6 inside a 95% interval** |
| its median magnitude | **2.86pp** at 350 questions, **0.33pp** at 1,534 |

So the range from +8pp to −9pp that this record has quoted since its first iteration is not a mechanism that
moves. It is a design that could not see anything below 4.4pp, asked sixteen times whether a 1pp effect was
there. The one contrast whose effect got **larger** when the sample grew is `linked`, the schema-pruning
channel: **7.71pp at 350 questions and 9.26pp at 1,534**, decided both times. That is what a real effect
looks like in this instrument, and nothing about memory looks like it.

The round also prices what it cannot decide. An effect of 0.07pp on the dev split would need
**1,457,294 questions**; the cheapest undecided question in the record costs 352. A question that costs a
million questions is not a question this project can ask, and saying so is arithmetic rather than a shrug.

Two defects were found while building the ledger, both by columns disagreeing with each other. The
`values` channel is **two contrasts and not one** — +1.17pp against the no-memory baseline and +0.85pp
against the `full` arm — and a paragraph that quoted one number for "the channel" was quoting a treatment
effect while describing a control comparison, which is why every row now carries its `control`. And the
first version of the replication table called a single decided run a replication, because with one decided
row "the decided runs agree" is vacuously true; `decidedAgree` is now `null` below two.

### Why every content axis was null: this corpus carries no reusable answer

Twelve content axes have come back null on BIRD — coverage, imported identifiers, denial, procedural vs
declarative form, grounding, size-matched controls, anchoring, conditional execution, deletion, recall
order, and the two this round added. Each was explained afterwards by saying that axis does not carry the
effect, and twelve explanations of that shape are a hypothesis about the corpus rather than twelve facts
about twelve axes. `pnpm eval:reuse` tests the hypothesis. A lesson can transfer only to a question whose
answer shares a column with the case the lesson came from, so the ceiling on any memory is the **reuse the
corpus admits**, and that is a property of the questions rather than of the sentences distilled from them.

The measurement pairs every case with its nearest neighbour **inside its own database**, found from the
question text alone, and scores reuse as the Jaccard overlap of the two gold queries' column sets. Columns
come from the SQL tokenizer, not from backticks: the extractor written first saw a column in **8%** of this
corpus's gold queries, because BIRD writes `SELECT player_api_id` without quoting, and reported a median
overlap of exactly **0.000**. That was a fact about the extractor. With the tokenizer the median is
**0.500**, and half the corpus shares at least half its columns with its nearest neighbour.

| corpus | cases | databases | top band (reuse ≥ 0.75) | 95% | bands above / below zero |
|---|---|---|---|---|---|
| dev | 1,534 | 11 | **+2.69pp** | [0.00, +5.66] | 2 / 2 |
| train | 7,000 | 58 | **−1.04pp** | [−2.20, +0.18] | 0 / 4 |

The verdict is **contradicted**, and it is not a question of power: the band that reads best on dev reads
worst on train, and train resolves 0.92pp at this sample while the band moves −1.04pp. On the corpus that
can see, **every band is negative or within noise of it**. There is no subset of BIRD in which the pack
pays for itself, and the reason is structural rather than a defect in distillation: a lesson about `County`
cannot help a query that needs `Free Meal Count`.

That closes the search this record has run for twelve rounds. The next axis cannot be a thirteenth content
feature, because this corpus is not the object a content feature operates on. What the mechanism needs is a
task family in which the same defect recurs — which is what the synthetic corpus is and what a one-shot
benchmark is not — and the honest statement of that is a scope claim, not another arm.

### The one lane that can enter that direction: ALFWorld, and a pre-flight that costs nothing

ALFWorld is the procedure the experience-reuse literature uses for recurrence, so it is the only public corpus
where "does a lesson survive a second attempt" can be asked against somebody else's data. `alfworld.yml` builds
that lane up to the point where a model would be called, and stops.

| fact | reading | why it matters |
|---|---|---|
| the corpus | **36.5 MB**, 4,027 files, MIT, **134 held-out games** | fetchable in two minutes through a mirror; 134 is the number ExpeL reports, not a subset we chose |
| the other sections | **140** seen (`valid_seen`), **3,553** `train` | counted, not quoted: a second section is the only place the lane can buy resolution, and `scripts/check_split_sizes.py` holds the table to the corpus |
| the environment | `textworld` builds an **Inform7 compiler** it fetches from `emshort.com` at build time | 3 KB/s and then abort from this sandbox; seconds from a runner, so the lane lives in CI |
| the release | PyPI stops at **0.3.5** (z-machine); the PDDL data needs the **0.4.2** tag | 0.3.5 also demands `torch`, `ai2thor` and `opencv` for a simulator the text path never constructs |
| the plan in the file | `walkthrough` is written in **first-release symbolic coordinates** | the text environment answers `Nothing happens.` to every step, so "verify against the gold plan" is wrong here |

The gate asserts the contract instead, and prints its own bill: a reset states a task and publishes admissible
commands, an admissible command changes the observation, an inadmissible one is refused in the environment's
words, and a twelve-step walk keeps the episode alive. A green run ends with `model calls made by this job = 0`,
because a build that is silent about its cost reads as a result about memory.

#### The floor, measured: 134 games, zero by accident, and a price that is now arithmetic

A driver that can open one game says nothing about the split. `eval/drivers/alfworld/floor.py` drives all 134
held-out games with a walker that chooses uniformly among the environment's own `admissible_commands` — no
model, no prompt, no cost — twice, with the same seed.

| reading | value |
| --- | --- |
| games covered | **134 of 134**, no duplicate, matched against what the split publishes |
| episodes terminated | **134 of 134** at the environment's own 50-step cap |
| floor | **0 wins**, Wilson 95% **[0.0%, 2.8%]** |
| replay | **134 of 134 identical**: 0 mismatches on game identity, win, steps, action digest, observation fingerprint |
| commands at reset | **25.05** on average — a closed, small action space |
| transcript | mean **5,367** chars, median 5,217, p90 6,846, max 8,405 |
| environment time | **852 s** for the first pass, **884 s** for the second, 6.4 s per game |

Zero is the most useful row. A walker that scored five percent would mean part of the task family is reachable
without understanding it, and the headroom any memory arm is measured against would be smaller than it looks.
The replay row is the second most useful: every minimum detectable effect on this record is the paired formula,
and the pairing only exists if an arm is a function of its seed.

**The transcript length turns the price into arithmetic.** A turn-based agent resends the conversation on every
turn, so the bill is a function of how long that conversation gets — and every factor in it was measured, not
assumed: 5,367 characters of transcript from the floor pass, and a fixed prefix of **3,965** characters, which is
the mean of the two ReAct examples per task type, now committed as
`eval/drivers/alfworld/prompts/alfworld-examples.json` from `prompts/alfworld.py@LeapLabTHU/ExpeL` at blob
`2b2093ef` (3,199 to 4,403 across the six types). **Four of those six counts were wrong before this file was
committed** — the mean was quoted 11% low — which is the second number on this page that a pushed artefact
corrected and a paragraph had kept rendering.

Those were estimates. A twenty-game calibration (`44673057091`, job `136078308716`) replaced them with the
provider's own counters:

| reading | value | what it settles |
| --- | --- | --- |
| wins | **11 of 20 = 55.0%**, Wilson **[34.2%, 74.2%]** | the control is **55pp above the floor**: 13.3pp of headroom exists |
| turns | 728 calls, **36.4 per game** | 35.3% of them thoughts — a third of the bill is deliberation |
| refused actions | **149 = 20.5%** of calls | the model names objects that are not in the room |
| tokens | 1,800,595 in / 15,553 out | **90.43%** of the input was a cache hit |
| bill | **$0.040063 = ¥0.28** | against **¥1.98** uncached for the same tokens: **7.0×** |
| clock | 42 s per game | 134 games is 94 minutes on one runner, about 24 across four slices |

So three arms over the full split is **¥5.71 measured**, where the estimate said ¥2.99: the prefix is 4,062
characters rather than 3,574, the hit rate is 90% rather than the assumed 96%, and the extrapolation runs from 728
real calls instead of a token model. The 55.0% matters more than the price, and in a direction no estimate could
have shown: **ExpeL reports its own control at 40.0 on a different model**, so the literature's 19pp was earned from
a lower baseline than this one. The registered prediction stays as written — it is a prediction — but the round that
reads the first arm should expect a smaller delta than the paper's, and that expectation is on the record before
the money is spent.

The seven-fold gap is a property of the arm, not of the provider. A transcript that is *appended to* keeps a
stable prefix and hits; a pack re-injected on every turn moves the prefix and misses. On τ² the memory arm was
billed **3.7× the control's uncached tokens on the same sixteen calls** for exactly this reason, and it is the
first thing to check about any memory design that looks cheap on paper.

#### Three arms, registered before they ran, and the one of them 134 games cannot see

`eval/drivers/alfworld/REGISTRATION.md` registers the first arm on this corpus: `none`, `always-in` (up to 20
rules rendered whole on every turn — ExpeL's mechanism, via the ported arithmetic in `rule-bank.ts`) and
`retrieved` (a lexical anchor per turn — this record's mechanism, on somebody else's corpus).

| prediction | resolved by 134 games? |
| --- | --- |
| `always-in` beats `none` | **yes**, if the effect is the 19 points the literature reports — 134 games resolve 13.3pp |
| `always-in` beats `retrieved` | **no.** A 5-point form difference needs **942 episodes**; a 3-point one needs **2,617** |
| `retrieved` is not worse than `none` by more than the dev band | yes, if the harm is as large as R159 measured |

The loop behind those arms is `eval/drivers/alfworld/agent.py`, and it is asserted before it is paid for. Its
skeleton is the competitor's own, transliterated: the system line, the two-examples template, the transcripts
split into alternating turns, and the parser's four branches — so an arm changes what sits *above* the transcript
and nothing else. Three zero-cost readings hold it in place: `--policy seed` reproduces `floor.py` game for game
(same wins, steps, action digests, observation fingerprints) and the `agreement` job fails on a single field;
**798 unit tests at 99.1% line-and-branch coverage, every module at or above 95%** (`agent.py` 99.9% of lines and
98.5% of branches, `aggregate.py` 99.5% / 98.1%, `cycles.py` 99.1% / 97.7%, the offline scorer at 100%), cover the
parser, the split, the shard arithmetic, the bill, the cycle reader and the loop itself; and a test asserts that `none` and `always-in` differ at
exactly one message index. A second **channel** — `--parser any-line`, which executes the command the first-line rule
refuses — is a field in every episode, a token in every label and a span `aggregate.py` refuses to pool until it is
named, because a harness is not an arm. The same is true of the **turn guard** (`--guard-commandless`), which answers a
reply that carried no command with one line naming the requirement instead of `OK.`: it carries `@guard` in the label and
a three-counter ledger (`fires` / `checked` / `relapsed`) in every episode, so an arm that was armed and never fired can
be told from one that was never armed — a guarded arm costs **$0.1946 against its control's $0.2152** and wins **8 of
the 10 games** the control loses to narration.

The **state ledger** (`--state-ledger`) is the second answer-side knob and the guard's sibling: on a turn whose command
moved nothing — the world answered `Nothing happens.`, or the action was not admitted — the observation is followed by
one line naming the last three commands already tried, repeats collapsed. **The two triggers are nested in this corpus and
only one has ever fired**: across 822 armed games `ledger_fires` equals `invalid_actions` exactly (413/413, 479/479), so
every line the treatment rendered answered a command the world had already refused, and the state family is an
**admissibility repair** rather than a search repair (the audit record 34.284). It fires on a different turn than the guard
does (a command that failed rather than a reply that carried none), so it carries its own token (`always-in@anyline+guard+ledger`)
and its own two counters (`ledger_fires`, `ledger_chars`), and `aggregate.py` refuses to pool the two states until a join
names them with `--expect-ledger`. The line is conditional by construction: a game whose actions all land carries no
extra character, which is what keeps a search repair inside the price of a pass. R191 bought it: **267/274 against the
guard's 265/274**, +0.73 pp (p = 0.597, mde 2.89 pp), all **four** games the guard alone lost won, **413 fires** and
42,845 characters — 2.28% of the arm's prompt — for **¥2.69**, with 76 fewer calls than the control it beat. `--state-ledger-counts` is the
counted renderer R193 measured: `take apple 1 (4 times)` instead of a copy of the copy, and no line at all when the
window is the one the previous line named. It **lost**: 263/274, the maximum lines a game received rose from 40 to
**42**, the characters added rose from 42,845 to **48,179**, and the change gate silenced **2 of 479** fires because a
counted line gives the same-window condition nothing to compare against. The flag stays in the driver as a measured
negative; the state family's version is the plain list.

The third renderer is **`--state-admissible`**: on the same turn, the line names **what the world admits** — how many
commands, and one of them — because the audit record 34.284 read the 822 armed games of R191 and R193 together and found
`ledger_fires` equal to `invalid_actions` in every one of them. The list was never a search repair; it was an
admissibility repair. It has been dispatched twice. R194 (**265/274**, −0.73 pp against the list, half the characters)
showed the example was `help` in **88.7%** of the games it fired on, so the rule became structural: the example must carry
a task verb, or the line is the count alone, behind the token `@ledger-admissible-task`, counted by
`admissible_task_fires` / `admissible_meta_fires` / `admissible_exampleless_fires`. R195 read **266/274, unseen
134/134** — every registered reading held, 94.3% of its 383 lines carrying a task-verb example with **zero** meta
commands, **20,346 characters against the list's 42,845** — and still moved the pool by **+0.36 pp** [−1.09, +1.82]
against the `help` renderer. What the content did move is the corpus's refusal count: **465 → 383**, outside the
391–441 band the control produced on five identical-code draws. A memory line's *content* is worth a 17.6% refusal
rate and 0.0 pp of success on this corpus, which is the negative-effect finding reproduced as a paired contrast.

Every episode also carries **`commands`** and **`fire_turns`** — the ordered history the renderers read and the index of
the command each line answered — so that a cycle-aware renderer can be replayed against an arm already paid for instead of
being dispatched to answer a question that costs nothing to ask offline. `eval/drivers/alfworld/cycles.py` is that
reader, and its first run closed the family: over R195's 274 games there are **177 loops** — turns that re-issued a
command the world had already **accepted** — in 136 games, plus 18 retries where a command refused at a distance was
accepted after walking over. Only **3 of the 8 losses** contain a loop, and five contain none: 49 to 50 commands that
never repeated. Three games is **+1.09 pp** on a split that resolves **2.29 pp**, so the
dispatch that was going to be bought for it was cancelled by arithmetic rather than by opinion, at ¥0.00.

The published number for the arm is a **band**, not a point: five draws of one arm on one 274-game pool landed on 267,
268, 265, 268 and 270 — a **1.82 pp** range with no treatment applied — so the record quotes **1,338/1,370 = 97.66%
[96.72, 98.34]** and never differences two draws as if the difference were an effect (R192). The unseen section moves by
one game across all five draws (99.70% pooled); the seen section moves by four (95.71%).

The one component that is scored **before** anything is bought is `scripts/score_bank.py`, which reads a bank and
returns the literature's admission score for the pack each task type would render — specificity x abstractness, with no
model call. It reproduces every rendered length this record has published, and R190 is what it says about its own
usefulness: over the three banks measured against a control in one dispatch the rank correlation is **+0.500** against a
registered 0.6, because the score's whole range on this corpus (1.62x) sits below the lane's 9.7 pp resolution. Use it to
see whether two candidates are distinguishable; do not admit on it. A model reply that
never produces an action fails the run rather than scoring zero — a zero would be a number about the prompt's
syntax wearing the costume of a number about memory.

Registering a prediction the design cannot resolve is the point of writing it down: 134 games is the split, the
split has 134 games, and no amount of careful analysis makes a 5-point difference visible through 13.3 points of
noise. The two honest ways to buy power — repeat passes with a cluster bootstrap over games, or pool a split
ExpeL trains on — are written into the registration with what each costs in validity.

**What the lane has since bought.** One hand-written sentence of 292 characters — the `put`→`move` repair — reads
**223/274 (81.39%)** against a 163/274 control on two corpus sections, **+21.90 pp [+15.69, +28.10]**, and the two
sections cannot be told apart (+7.80 pp, [−4.63, +20.27], p = 0.226). Its provenance half was bought next and read
**−3.65 pp [−8.39, +1.09]**: an entry that names a run in which it won is worth *less* than the same entry with a
neutral clause of the same length, while the length itself is free (−0.36 pp, [−4.74, +4.01]). Then the reader was
changed rather than the sentence: on `--parser any-line`, which executes the command the first-line rule refuses, the
same bank reads **257/274 (93.80%)** against a re-bought control at **197/274 (71.90%)** — **+9.85 pp** for the bank arm
and **+17.15 pp** for the control, and a memory effect of **+21.90 pp** where the reference channel says **+29.20 pp**.
Both levels are read on a harness this lane built, and the published rows were measured on the competitor's reader, so
the held-out figure (**129/134 = 96.27%** at that bank; **133/134 = 99.25%** at the scoped bank below) is quoted on the
board only with that caveat attached and beside the family it
belongs to; the reference channel reads **115/134 = 85.82%**. Both readings, the
per-kind decomposition and the two sections are in `eval/drivers/alfworld/REGISTRATION.md`.

**Then the turn budget was cut from fifty to thirty on both arms, and it was pure budget.** 257 → **240** and
197 → **156**, against frozen-behaviour predictions of 242 and 157 computed from the arms' own records: both within two
games, so the cap changed the budget and nothing else, and the memory effect at the short cap (**+30.66 pp**) is
**+31.02 pp** of arithmetic with nothing left over. The one thing that did move is thoughts per turn on the nine games
that still lose — **0.3533 → 0.2667** with `put` unmoved at 50 of 59 — which says the cap suppressed narration and
narration was not the cost. Those nine split into **five** that issue commands the world rejects (3 to 11 invalid
actions, ending on `Nothing happens.`) and **four** that run out of turns mid-progress, so the floor that survived both
repairs is a **precondition** the model does not hold.

**Then one 197-character entry was written for one kind and read by six.** Replacing the pack's format instruction with a
precondition (open a closed container before taking from it) moved `put` **50 → 56 of 59** and `clean` **58 → 45 of 58**:
net **−12 games** over 274. The kind that lost does not act less — it thinks **4.4 → 10.8** thoughts a game with three
times the invalid actions — so a memory entry is a treatment on every task that reads it, and the repair is scope rather
than wording: two entries tagged to disjoint kinds, one per game, still 551 characters (`banks/bank-putscope-2.json`).

**Then the same 197 characters were delivered only to the kind they were written about, and the cost went away while the
gain stayed.** The scoped bank reads **264/274 (96.35%)** — **133/134 (99.25%)** on the unseen section — against R183's
257 and 197. `put` holds at **56/59** (+10.2 pp over R183, and the gain replicated at exactly the same 8-gained,
2-lost transitions in both rounds: pooled 16 against 4, p = 0.0118), `clean` returns to **58/58** from 45, and the five
kinds whose packs are byte-identical to R183's move **one game** (207 → 208). The negative effect of R185 was therefore
scope and not content, and it is repairable without giving up the gain. The counter that had been read as the pack's
format clause — `recovered`, 269 → 137 — turns out to be **91% `put`** in R183 and 79% in R186: the pool fell by 113
inside the one kind whose clause was removed while the other five rose 23 → 35, so `aggregate.py` now prints it on each
kind's own line, with that kind's own calls as the denominator.

**Then the same bank was re-drawn three times, and the pool is what is stable.** 264, 264 and **266** of 274 across three
packs — the published one, an added 259-character entry about the turn budget, and that entry with its words permuted —
with the unseen section at 131 to 133 of 134. The instruction, its permutation and the bank without either are one arm:
paired −0.73 pp, p = 0.66. What moves between draws is not the score but **which games are lost**: ten losses became
eight and ten, and only three of twenty game-slots stayed lost, because a rumination loop is a state the model enters on
a draw rather than a property of a task. So the quotable numbers are the pool and its band, and the losses are read as
rates: **11 thought-heavy losses per 822 game-draws (1.34%)**, the same order as the search losses, against a pool that
reads 264 to 266 whatever the pack adds.

**Then the lane spent five arms finding nothing, and found a bug instead.** Five renderings of that one sentence —
itself, plus a neutral clause, a true citation, a false citation, and the sentence with its second operation
ablated — were bought at 274 games each for **¥9.43**. They span **212 to 223 wins**, eleven games and 4.0 pp, and
every interval covers zero: at a fixed 551 characters and a fixed position, *what the entry says beyond its first
operation does not move the score*. The ablations were not measuring the sentence; they were measuring a reshuffle.

The reason is a defect in the driver, and the training transcripts had it all along. `parse_reply` is the
competitor's parser transliterated, and it anchors at the first line, so a reply that opens with `> think:` is a
thought and any command under it is dropped — and the competitor's own few-shot examples write think-then-act in one
turn. What this driver then answered was `OK.`, the examples' token for a thought that was *only* a thought. The
model read its own `> put …` followed by `OK.`, believed the put had executed, and repeated "The task is complete"
until the turn budget ran out. On the 245 train games already in the workspace: **1,070 commands dropped, in 72 of
72 `put` games** (14.9 per game) and 30 of the other 173 games, with a mean trailing run of 9.7 victory claims —
`put` is the only kind destroyed because it is the only kind where the model hedges before acting and the only kind
that runs near the 50-turn cap.

Three things changed, none of them the parser: a non-action turn that carried a command is answered with the
corpus's own `Nothing happens.` instead of `OK.`; `refused_actions` and up to three `refused_samples` enter the
episode record, so the drop is visible in an arm file for the first time; and `aggregate.py` prints
`dropped <arm> n (x per call)` beside `refusals`, or `not counted` for a file written before the field existed.

**R181 read the repair, and the repair's own mechanism was refuted.** `refused_actions` measures **11.64 per `put`
game** against 0.00–0.07 on the other five kinds — the counter reproduces the training transcripts — and `put` still
read **20/59 against 21/59**, while the same bank across the repair read **+1.82 pp [−2.55, +6.20]**. So the model did
not stop writing a thought and a command in one reply; the answer it received was never the binding constraint, the
format is. What the round did produce is the best level this lane has read — **227/274 (82.85%)** against 150/274,
**+28.10 pp [+22.26, +33.58]**, and **114/134 = 85.07%** held out — with the caveat that the control drew 81 of a band
that runs 80 to 93, so the effect is quoted as +14 to +28 pp. R182 puts the format operation into the 197-character
slot R180 measured dead, at the same 551 characters, and predicts `refused_actions` below 5 per `put` game.

### Where the scenario actually is: 2,055 lines, 7 modules, and a gate for the rest

The library claims it is scenario-agnostic. That claim has been made in a paragraph since its first
iteration, measured once by hand, and never recomputed — which is the shape of every number that quietly
stops being true. `pnpm eval:coupling` recomputes it from the source tree on every push, and
`readme-layers.test.ts` fails the build when this table and that command disagree:

| layer | production modules | lines | modules that name a scenario |
|---|---|---|---|
| `protocol` | 25 | 8,027 | **0** |
| `evaluator` | 6 | 2,557 | **0** |
| `core` | 88 | 24,199 | **0** |
| `sql` (the adapter) | 7 | **2,055** | 5 |
| `eval` | 369 | 175,512 | 63, each with a written reason |
| `browser` | 2 | 286 | 0 |
| `ui` | 5 | 1,352 | 0 |
| `node` | 25 | 6,025 | 6, each with a written reason |

The order of the table is the order dependencies may point in, and it changed in R296: `protocol` is
now the base — it imports nothing — and `core` sits above it. R356 inserted `evaluator` between them:
it is a product subpath that imports only `protocol`, and no `core` module imports it back. Before the
fold the base was `kernel`, a directory reachable only *around* the contract, because `/protocol`
re-exported it.

**The adapter is 0.9% of the production tree and none of it is in the core.** `core` names no
database in code — every occurrence of `sql` in it is inside a test, where a scope string is free text —
and the text-to-SQL surface is **2,055 lines in 7 modules** that execute, guard, differ, link and
render SQL. The 69 modules that keep a scenario word outside the adapter each carry a reason in the
source, from *the dataset loader* to *the lane that has not been split yet*, and the gate fails if a
70th arrives without one. That count rose from 25 to 34 in the merge that collapsed six packages into
one: the specifier `../sql/sql-diff.js` names the layer exactly as `@agentix-e/microglia-sql` did, and
eight modules that had always imported the differ had been missing from a ledger generated before they
did. It rose again to 38 in R304, from the opposite direction: `node` had been the one layer required to
hold **zero** coupled modules, and the four that arrived with `server/stores` name a database because
they are the connection — `sql.ts` is the dialect-independent store driven by whatever handle the host
passed in, `sqlite.ts` opens a `node:sqlite` handle for it, `pg.ts` renders placeholders at the Postgres
wire protocol, and `surface.ts` lists the six factories a host may pick from. Two more arrived with the
storage contract: `storage/sqlite.ts` opens the same `node:sqlite` handle for the contract's `kv`, `log`
and `blob` tables, and `server.ts` names the `microglia.sqlite` file it hands to that adapter. None of
the six ever sees a question, a schema or a column; that is the line `bird-data` draws too, and it is
the line the gate checks: a seventh module in `node` that reached for `sqlite` *to answer a question*
would have no reason to write and would fail the build.

Three things make this a measurement rather than a claim:

- **Comments are not coupling.** A module that explains in prose why it is *not* SQL-specific must not be
  counted as SQL-specific, so the scan strips comments — with a lexer that survives a `//` inside a URL,
  a quote inside a template literal, and a quote inside a regular expression, which is how the first
  version of the scan silently ate a module's body and reported it as coupled.
- **The import graph is checked, not drawn.** Ten package edges, every one downward; any edge that points
  at an equal or higher layer fails the build. `evaluator -> protocol` is the newest, added by R356: the
  product evaluator layer imports the contracts and nothing else, and `/eval` may later consume it one way.
- **The classification is data, not a verdict.** A new module in `eval` with `sqlite` in it fails until
  somebody moves it into the adapter or writes down the dependency that keeps it out.

The move itself changed no number: all 31 committed artefacts revalidate, and every reading in the `pnpm
check` chain diffs clean. That is what a mechanical stage is for — it can be checked mechanically.


So the library is worth integrating where corrections *repeat* — a workspace with a house convention,
a schema whose grain is not guessable, a chart style a team insists on — and it is worth nothing where
every request is new. The recall path costs attention on every call, and attention spent on a rule
that does not apply is a real loss. The mechanisms that do not depend on repetition (M4, the evaluation
set every correction forms) are free and are the reason to capture corrections even when distillation
buys nothing.

Every number is reproduced by `pnpm bench` and written to `bench/results/study.json`; seventeen gates
must pass, or the build fails.

`pnpm eval:l0` runs the same instrument at 1,300 cases with gold derived by policy rather than by a
human adjudicator: 1,040 paired held-out questions, **+67.88pp** (95% CI 65.10–70.67, exact McNemar
p = 5.9e-213, 706 gained and none lost), and the domain that received no feedback at all at 100%. The
lane also prints the smallest effect its own sample could detect — 7.16pp — because an effect smaller
than that would be indistinguishable from noise here.

`pnpm eval:pairs` runs the pair-contrast lane (L2b): the same corpus taught twice, once with the
correction alone and once with the failed attempt recorded before the correction. Teaching runs in two
rounds, and the second re-asks two questions whose convention has since been revised — so the correction
retrieves a rule that is now wrong, and both arms actually correct a cited rule (2 of 2 revisions, 2 of 7
corrections overall). Both arms land at **87.50%** against a 12.50% baseline over eight held-out
questions, 75% of them reachable: delta **0.00pp**, below the 5pp bar, and the two stores end with
**identical rule states**. The null is measured, not vacuous: a correction at a scope where an active rule
disagrees already records a contradiction, which demotes the old rule — the recorded failure adds nothing
to a decision that has been made. Its only unique contribution, a negative lesson, is one the deterministic
reader has no channel for.

The τ²-bench lane (L4) ships its metric layer only: the unbiased `pass^k`, the task mean, and a
comparison that meets a published number through a stated bar. It runs in the `sota` workflow behind a
repository variable, and until the tool-calling environment exists it writes a `not-run` artefact rather
than a zero it did not measure.

`pnpm eval:integrity` runs the second instrument: 1,000 events replayed in five shuffled orders, plus a
control that bypasses the sort the store relies on. Order invariance and replay determinism are 1.00,
the control disagrees (which is what makes the 1.00 mean something), and a mid-stream schema rename
injects nothing stale. Erasure is measured in the same lane: nothing erased is retrievable afterwards.

`pnpm eval:memform` runs the third: 500 attacks across MemForm's five formation routes at three channel
trust ceilings. An attacker that controls content, citations, scope claims, paraphrases and arrival order
lands **0%** at trust ≤ 0.6 and 40% at 0.9 — where it is a trusted editor, which is the product working
as designed and is printed as a limit rather than folded into an average. Both lanes cost no model calls
and run in CI on every push.

`pnpm eval:delivery` measures the push surface against a real HTTP receiver: signed bodies verified with
`node:crypto`'s HMAC, an acknowledgement lost on purpose so the retry path runs, one response delayed
250 ms so the stopwatch can be shown to work, and 50 corrections. Every event arrives, in order per task
type, **0 missed**, one intentional duplicate de-duplicated by id, loopback p95 in single-digit
milliseconds. Building it found a defect in `distill`: a second pass over the same log used to rewrite
every rule's `updatedAt`, so "nothing changed" and "this rule was rewritten" produced the same
observation — the lane's first run reported **275** events for 50 changes. Fixed by making a merge with
no new evidence a no-op; the lane now reports 50.

`pnpm eval:judge` scores criteria against labels that were already paid for. ROSE-VEC publishes 322
expert-adjudicated predictions on BIRD questions, and publishes the five annotators' own verdict files
beside them, so the committee can be held to its own standard first: mean pairwise κ **0.7085**
(0.5115–0.8522). Execution accuracy, measured on the same items, agrees with that committee at κ
**0.4717** under ROSE's set semantics and **0.2995** under this repository's multiset semantics — 129
of 216 correct predictions are called wrong by the second. Two degenerate criteria are scored alongside
them: always-correct reaches κ 0 while scoring **0.6708** accuracy, higher than the multiset criterion's
0.5950, which is the reason the lane emits accuracy, κ and MCC together and refuses to emit one alone.
It costs no model calls, needs the pinned 800 MB Mini-Dev archive for the databases, and runs as its own
workflow rather than on every push. `JUDGE_MODE=llm` (or `both`) adds a model judge on the same items:
it is shown the question, the benchmark's external knowledge, the columns the query returned and five
rows — never the gold query, because a judge that compares is execution accuracy with a markup. `UNKNOWN`
is a first-class answer and unstated verdicts are counted beside the kappa rather than folded into it.

Measured, the Prover reaches κ **0.4762** [0.3636, 0.5793] on 308 stated verdicts — level with the `set`
criterion's 0.4717, not above it. It fixes what row comparison cannot (87 false negatives fall to 11) and
pays in the opposite currency (3 false positives rise to 50), because it approves 82% of items where the
committee approved 67%. `JUDGE_CASCADE=cascade` adds ROSE's adversarial Refuter, run only on what the
Prover approved, which is shown the reference query and told in those words that it is evidence rather
than a standard answer — so the reference is allowed to lose, and the refuter can name `GOLD_ERROR`,
`AMBIGUOUS` or `COINCIDENTAL` when it does. An unclear refutation leaves the approval standing: if a parse
failure could flip a verdict, the prompt's wording would become a scoring parameter.

The cascade reaches κ **0.5974** [0.5078, 0.6830] against the Prover's 0.4746 and EX's 0.4717. Two
ablations say where the gain comes from, and both are computed from the same replies: `cascadeStrict`
refuses every overturn that blames the reference and lands at **0.4542**, below the Prover, while
`cascadeEvidenced` refuses only the ones where the two queries returned **the same rows** and lands at
**0.6676** [0.5803, 0.7515] — an interval that does not overlap the Prover's 0.5761 upper bound, and
within 4.1pp of the committee's own 0.7085.

That ordering is the argument. Execution accuracy is a necessary condition for logical equivalence and
not a sufficient one: of 132 items whose query returned exactly the gold's rows the committee still
rejected 3, so equal rows cannot license an approval — but unequal rows always prove the queries differ,
so they can always veto one. The division of labour is therefore the model supplies the judgement and the
database supplies the veto, and it replicates at κ 0.6676 / 0.6634 / 0.6736 over three dispatches (1.0pp
spread on a 19.3pp effect). What it does not establish is that the 70 evidenced overturns are *correct*
rather than merely *evidenced*; 39 of them disagree with the committee, and that remainder is stated on
the road map rather than folded into the number.

The S2 lane takes the same question one level down: `SOTA_SEMANTICS=multiset` (default, the reading every
published number was scored under) or `set` (the reading under which execution accuracy agrees with the
committee most closely). Both are computed on every run, from one execution, so the shadow column answers
"would this delta have survived the other criterion" without a second dispatch.

`SOTA_ARMS=full-validated` runs the deletion half of the memory literature's remedy: after a fold learns,
it answers its own learn rows, credits each rule that reached a prompt whose answer was wrong, and retires
the rules whose failure share is at least `SOTA_VALIDATION_FAILURE_RATE` (default 0.5) over at least
`SOTA_VALIDATION_TRIALS` (default 2) injections — on learn rows only, because deleting on the questions
being scored is leakage with a tidier name. It retires **268 of 805 rules**, changes the pack on **192 of
350** scored questions, and moves the result by **−0.57pp [−2.86, +1.71], p = 0.81** against `full` on the
same questions. The artefact says why: the credit carries no per-rule information, and the failure counts
fit a single binomial at the lane's own error rate (pooled χ² 10.71 on 9 degrees of freedom, p = 0.296), so
"the worst third" is a random third. A `validation_histogram` and the policy that produced it travel with
every run, because a deletion that retired nothing and a rule that was never injected twice otherwise look
the same.

`SOTA_ARMS=full-anchored` answers the question *first* and revises against the pack in a second call, so
a retrieved rule is an objection to a draft rather than a template for an answer. Five dispatches:

| Arm | 1 | 2 | 3 | 4 | 5 | Paired against `full`, pooled |
|---|---|---|---|---|---|---|
| no memory | 54.00% | 53.71% | 52.57% | 53.14% | 53.71% | — |
| `full` | 50.29% | 49.71% | 53.43% | 53.14% | 52.00% | −3.71 / −4.00 / +0.86 / 0.00 / −1.71pp |
| `full-anchored` | +1.43 | +4.29 | −1.14 | 0.00 | −0.57 | **+0.80pp, McNemar p = 0.285** (67 lost / 81 gained) |
| `full-anchored-conditional` | — | — | −1.71 | −1.43 | −2.00 | **−1.71pp, p = 0.066** (52 lost / 34 gained) |

The fifth column is the honest one. Two dispatches made anchoring look decisive (+4.29pp, p = 0.0167);
three more put the effect at +0.80pp with p = 0.285. **The earlier claim that anchoring removes the pack's
cost does not replicate, and the reason is measurable**: every dispatch distils its own rules from its own
replies, so the treatment — the store — was resampled each run, and `full` itself moved from −4.00pp to
+0.86pp across runs of unchanged code. Comparisons inside a run are valid, because the arms share a store;
comparisons across runs were not, and the first two runs were the favourable tail of that distribution.

The conditional variant, which tells the model to act on an item whose `when` condition holds, is worse
than `full` in all three runs that measured it. Loosening the conservative instruction re-imports exactly
the harm it was avoiding, which is a negative result in the useful direction: it says the benefit comes
from making "unchanged" the default, not from finding a better reason to change.

`SOTA_ARMS=full-grounded` keeps only the rules whose statement names a table, or a column whose name
cannot be read as prose, and `full-sampled` keeps the same number chosen at random. The pair exists because
"the memory is wrong" has two readings — the content, or the quantity — and only a size-matched control
separates them:

| Arm | Rules per pack | ACC | Δ vs no memory | Δ vs `full` |
|---|---|---|---|---|
| no memory | 0 | 53.71% | — | — |
| `full` | 1.76 | 50.86% | −2.86pp | — |
| `full-grounded` | 1.16 | 51.43% | −2.29pp | +0.57pp (p = 0.774) |
| `full-sampled` | 1.16 | 51.71% | −2.00pp | +0.86pp (p = 0.607) |

The two pruned arms are **indistinguishable from each other** (p = 1.0) and both beat `full` by carrying
0.6 fewer rules, so what the memory says is not what costs: how much of it is in front of the question is.
Across the four sizes accuracy falls about **1.7pp per rule injected**. The audit behind the arm is worth
quoting too — of 1,288 distilled rules, 77% carry a condition that begins "The question asks…", 11% name
anything with an underscore in it, and 29% quote a literal value: the store is mostly English prose about
meaning, which is checkable against the data but not against the catalogue.

An earlier version of that filter accepted any column name and passed 79.7% of the pack, because BIRD has
columns called `date`, `name` and `rank`. Grounding on those is grounding on English; the strict test is
the one reported, and the loose number stays in `eval/results/history/` as the measurement that would have
been published had the arm not been rehearsed against a stand-in first.

`SOTA_DISTILL_CACHE` points the distillation at a file, and the workflow restores that file across
dispatches, so the next run learns the same store instead of a new one. Over a rehearsal against the
stand-in, the second run made 160 calls where the first made 201 and hit the cache 40 times out of 40 —
same store, fewer calls, and an arm comparison that finally varies in one thing.

`DEEPSEEK_ENDPOINT` points the lane at a stand-in instead of the provider, and
`eval/drivers/stand-in.mjs` is one: a rule per distillation, `SELECT 1` for every query. It exists because a
sequencing defect in the deletion arm — it wrote to the store inside the scoring window — reached CI and
spent fourteen minutes failing a guard that was correct, and every other mechanism here had been rehearsed
locally first. The artefact records the endpoint host, so a rehearsal cannot be mistaken for a run.

`SOTA_API_KEY` funds a run whose host is not this one, and it exists because the model and the host were
already variables while the credential was not — which made the one comparison nobody here has run, the same
scaffold on a different model, impossible to run correctly. A key is spent where it was named: `SOTA_API_KEY`
wherever the lane points, and `DEEPSEEK_API_KEY` only at `api.deepseek.com` and at a stand-in on this machine.
A DeepSeek key aimed at another provider's host stops the run before the first call instead of arriving as a
`4xx`, because a refusal per prompt ends as a tripped breaker and an artefact that says the endpoint stopped
answering. The artefact's `model_credential` field says which of the two paid, so two runs of the same arm on
different backbones stay tellable apart.

`SOTA_ENDPOINT` is the host that goes with `SOTA_API_KEY`; `DEEPSEEK_ENDPOINT`, which every rehearsal in this
repository already uses, still works as the older name. The `sota` workflow exposes one dispatch input that
moves all three — `backbone=zhipu:MODEL` — because a menu that can move the host without the key is a
menu that can spend the wrong account's money on a refusal.

`pnpm bundle:size` bundles both published entry points for the browser and holds them to a ceiling:
**3,009 B raw / 1,411 B gzipped** for the client and **71,740 B / 24,175 B gzipped** for the core. The
build would fail if either stopped bundling without Node builtins, which is the "no runtime dependency"
promise measured rather than asserted. `pnpm bundle:size -- --probe` halves a ceiling and must be
rejected — a budget that cannot be exceeded is not a gate.

### What a deployment actually ships: five knobs, and the reading behind each

A library and its benchmark are two programs that drift by default. The arm sets `speakMargin: 0.2` in its own
`openMicroglia` call and publishes the win; `createServer` still serves the library default, because nothing in
the repository compared the two and no line that looks like a configuration changed. The gap is invisible in
both halves and total in the product.

So the shipped configuration is **a record with five fields** —
[`packages/microglia/src/protocol/serve-profile.ts`](packages/microglia/src/protocol/serve-profile.ts) — and both sides read
it: `createServer` spreads `serveOptions()`, an eval control arm spreads the same call, and
`eval/results/serve-profile.json` carries, per field, either the reading that chose the shipped value or a
written reason there is none.

```bash
pnpm eval:serve-profile            # the table, then no drift / REFUSED with every problem listed
pnpm eval:serve-profile --print    # just the shipped profile, for a deployment note
```

It refuses four things, and the fourth is the reason it exists:

| refusal | what it catches |
|---|---|
| `the record states 800, the product ships null` | the two halves disagree |
| `the reading [-2, 4] does not resolve` | a justification that is a sentence wearing an interval |
| `claims the reading R197 while the product ships the default` | a **decorative reading**: real evidence about a knob the product ignores |
| `an unmeasured field needs a reason` | a placeholder where the debt used to be invisible |

**Today the table reads five fields, zero measured.** That is not a defect to hide; it is the state, printed on
every push. `speakMargin` has a dispatched reading that does not resolve (R123: −2.50 pp [−22.50, +17.50] at
n = 160, while the rung withheld a third of the packs). `note` has an arm that was built, pre-registered and
never dispatched. `credit` has a mechanism check, not a rate. `budget` and `budgetBasis` have never been varied
alone. The product ships the library defaults, and the record says so in the same words a reviewer would.

What the gate does **not** bind is a lane's treatment arm — and that gap was the next defect rather than a
footnote. `tau2-driver.ts` wrote its own `budget`, `note`, `budgetBasis` and `speakMargin` into the host call, so
the arm and the product agreed by convention: a treatment could move two knobs, be reported as one, and nothing in
the artefact could see the second. That is closed below.

### A treatment arm is the profile plus the fields the dispatch named

`armServeOf()` — [`packages/microglia/src/eval/arm-serve.ts`](packages/microglia/src/eval/arm-serve.ts) — builds an arm's host
options by starting from `serveOptions()` and overlaying only the fields the dispatch named. The driver spreads
the result instead of writing its own keys, so **no knob can be set outside the mechanism**, and every field that
moved is named with the variable or reading that moved it:

```text
[tau2] serve: arm = the product's profile                       # the baseline dispatch: it IS the product
[tau2] serve: arm = profile + budget 1500 (TAU_PACK_BUDGET) + speakMargin 0.05 (TAU_SPEAK_MARGIN (R123))
```

Three properties come from the type rather than from discipline:

- a field named twice is refused — one arm has one value, and two reasons for one value is an arm that cannot say
  what it is;
- a moved field with no reason is refused — a knob that moved and cannot say what moved it is the drift this
  exists to catch;
- a field named at the value the profile already ships is kept as **named and unmoved**, because "asked for the
  default" and "never mentioned it" are different dispatches, and the second is indistinguishable from a driver
  too old to know the knob exists.

`pnpm test` covers both ends: the module's own refusals, and the driver imported twice — once with nothing set
(it moves zero fields) and once with `TAU_PACK_BUDGET=1500 TAU_SPEAK_MARGIN=0.05 TAU_INJECTION_NOTE=hardened` (it
moves exactly those three, in profile order).

### What an arm cost, and the three ways a file can say it

The τ² lane could report accuracy for three rounds and no price, because `bin/l4.ts` wrote `calls: 0` as a
literal while the driver had been counting provider calls since R103 and the pairing step read a different field.
One run therefore had two answers in two files.

An arm's bill is now read once, by
[`packages/microglia/src/eval/arm-bill.ts`](packages/microglia/src/eval/arm-bill.ts), into **three states that are never spelled the
same way**:

| state | what was measured | written as |
|---|---|---|
| `census` | provider calls **and** tokens | `usage_absent: 0, usage_counted: 0` + `prompt_tokens` / `completion_tokens` / `uncached_tokens` |
| `count` | provider calls only (a pre-R198 artefact) | `usage_absent: 0, usage_counted: 1` |
| `absent` | nothing | `usage_absent: 1, usage_counted: 0` — `calls: 0` means "nobody counted", not "no calls" |

The census is read from the document at the root or under `tau2.usage`, refused when a number is not a number
(`bad-usage`), and carried into the artefact so the arm and the pair report the **same** call count for the same
run — which is the acceptance test, not an intention. `l4-pair` publishes `first.calls` / `second.calls` beside
`pass4` in one file, so the accuracy-versus-cost board no longer needs two artefacts and a hand-joined log line.

### What the pack does when it is served: 78% of it is inert, and that is the number that replicates

Every τ² fold carries two blocks that describe the same episodes: `serveYield` says how many packs were rendered
and how many repaired or broke, and `degradation` says the same counts from the comparison's side. Read together
they close an identity no document states:

```text
inert = served - repaired - broke
```

A pack is inert exactly when the episode's verdict did not change, so that is not an estimate of inertness — it
is the definition. `pnpm eval:pack-ledgers` recomputes it from every committed pair artefact, refuses a file whose
blocks do not close, and prints one line per fold:

```text
eval/results/poc-l4-pair-r152c.json: 40 served, 29 inert (72.5%), 4 repaired against 7 broke (0.57 repairs per
  break), -7.50 pp
all: 6 fold(s), 291 served, inert 78.7% [73.6, 83.0], -3.44 pp, 11 of 36 breaks must go (31%) — pooled over 3
  treatment(s)
```

| fold | served | inert | repaired | broke | repairs per break | delta |
|---|---|---|---|---|---|---|
| `r152` | 40 | 35 | 3 | 2 | 1.50 | +2.50 pp |
| `poc-l4-pair-official` | 40 | 33 | 4 | 3 | 1.33 | +2.50 pp |
| `poc-l4-pair-r198` (the priced fold) | 40 | 33 | 4 | 3 | 1.33 | +2.50 pp |
| `poc-l4-pair` (pre-R152) | 57 | 47 | 4 | 6 | 0.67 | −3.51 pp |
| `poc-l4-pair-r152c` (bounded arm) | 40 | 29 | 4 | 7 | 0.57 | −7.50 pp |
| `poc-l4-pair-swapped` | 74 | 52 | 7 | 15 | 0.47 | −10.81 pp |
| **all six** | **291** | **229** | **26** | **36** | **0.72** | **−3.44 pp** |

**The delta does not replicate and the inert share does.** Six folds, six splits, three treatments, and the
delta ranges from +2.50 to −10.81 pp inside intervals ±9 to ±11 points wide. The inert share lands between 70.3%
and 87.5% every time, and its corpus interval — [73.6, 83.0] — is narrow because it is a count of episodes rather
than a contrast between two arms. The stable statement about this memory is therefore not "it costs accuracy"; it
is **"most of what it serves cannot change anything, and the part that can breaks slightly more often than it
repairs."**

**The pooled number was also a mixture.** R197's cancellation quoted **−4.64 pp over 194 pairs**, which is the four
folds paid for after R152 — and that pool silently averaged R152c's *bounded* arm (a rotation over the travel
budget) with three that declare none. The gate now pools by treatment and reports each key separately: −3.90 pp
over 154 episodes for the key without a rotation field, −2.50 pp over 80 for the bounded one (two independent
draws after R198), −3.51 pp for the artefact written before the treatment block existed. Every key is negative, so the conclusion survives the correction while
the number does not — and the test recomputes −4.64 from the four artefacts to show the published figure was
arithmetic, not invention.

**And the key was not total, so the field is now written rather than inferred.** `rotation` used to be recorded only
when an arm declared one, so a fold written before the projection could not be assigned: `poc-l4-pair-r152` declares
no rotation in its artefact while its pre-registration pins `serveRotation: fair-share`, and the "no rotation" pool
therefore contained a bounded fold. R202 fixes this at the producer: `treatmentOf` writes `rotation` unconditionally,
as the declared policy or the literal `none`, so every fold bought after that round states one. The reader is
deliberately unchanged — a committed key may not move because the fold was re-read — so the four pre-field artefacts
keep exactly the strings they had, and `pnpm eval:pack-ledgers --check` proves the record and the artefacts agree.
Keys are still quoted as *what the artefact declares*, never as *what ran*.

**What a gate would have to buy, in episodes.** The corpus needs **11 of its 36 breaks prevented (31%)** before the
delta stops being negative. That is the target the next registered gate is priced against, and it is a different
target from "serve less": withholding an inert pack is free by construction — the verdict it did not change stays
unchanged — and saves the injection, not a repair.

**The price column is filled, and it is the number that re-prices everything above.** Five folds are `unpriced`
with the reason printed — they predate R198's reader. The sixth is a bill on both arms, and it reads:

```text
eval/results/poc-l4-pair-r198.json inert price: 3299.6 injected prompt tokens an episode, of which 2722.1 bought nothing
```

3,299.6 tokens an episode, for a pack that is 788 characters (≈200 tokens) and inert 82.5% of the time. The premium
is not the pack's size, it is its size **× the turns it rides**: the agent appends the pack as a second system
message and reuses it on every later turn, so ~11.2 turns an episode × ~295 tokens is the 3,299.6. The fold's four
repairs therefore cost **32,996 injected tokens each** (131,984 tokens over four repairs), and in money the run cost
**$0.384 ≈ ¥2.75** (learn $0.1969, memory eval $0.0944, control eval $0.0931).

**The gate that follows, priced from the same artefacts rather than bought.** R200's 78% answers a natural
question — withhold a pack that cannot change anything, and only the bill moves — and `speakMargin` is exactly that
gate: a pack is served only when its top two candidates are further apart than a threshold. R201 was registered as
three dispatches at ¥4–5 to trace the dose–response. It did not need them: every committed fold already carries
`serveSweep`, a ladder pricing **every** rung against the same episodes, so the curve is a column of numbers that
already exist. `pnpm eval:rung-dose` reads it, and the corpus says this:

| rung | served | withheld | repairs kept | breaks left | breaks prevented | inert among served | selectivity | net |
|---|---|---|---|---|---|---|---|---|
| 0 | 291 | 0 | 26 | 36 | 0 | 78.7% | +0.0pp | −3.44pp |
| 0.01 | 257 | 34 | 22 | 30 | 6 | 79.8% | +1.3pp | −2.75pp |
| 0.05 | 216 | 75 | 17 | 26 | 10 | 80.1% | −6.8pp | −3.09pp |
| 0.10 | 172 | 119 | 14 | 20 | 16 | 80.2% | −1.7pp | −2.06pp |
| 0.20 | 114 | 177 | 12 | 14 | 22 | 77.2% | +7.3pp | −0.69pp |
| 0.25 | 94 | 197 | 11 | 12 | 24 | 75.5% | +9.0pp | −0.34pp |
| 0.30 | 76 | 215 | 10 | 10 | 26 | 73.7% | +10.7pp | +0.00pp |

Three readings, and the middle one is why the module exists:

- **It passes its own acceptance, literally.** The registered bar was "≥4 repairs kept and ≥4 breaks prevented";
  rung 0.01 keeps 22 of 26 and prevents 6 of 36. A gate that meets the count is shippable on that count alone.
- **And it is not selecting on inertness.** Among the packs the rung still serves, the inert share *rises* (78.7% →
  79.8% → 80.1% → 80.2%), then falls only where more than half the packs are withheld. `selectivity` is the number
  that says why: at 0.01 it is **+1.3pp** — 4 of 26 repairs lost against 6 of 36 breaks prevented — and through the
  middle band it is **negative** (−6.8pp at 0.05), because the margin withholds *repairing* packs faster than
  breaking ones. A dose knob has selectivity 0; a gate over inert packs needs it positive by a wide margin.
- **The net delta only turns positive by turning the memory off.** −0.34pp at 0.25 with 68% of packs withheld, and
  +0.00pp at 0.30 with 74%.

So the honest statement is not "the gate works" and not "the gate fails": it is a **cost knob with a measurable
price** — 11.7% of the injection bill for 15% of the repairs at rung 0.01 — and the bill it trades against is now a
number rather than a promise.

### Which BIRD split you measure, and why none of them is a leaderboard entry

Three splits, three different questions, and the lane refuses a fourth name rather than defaulting to
one — a typo that silently measured Mini-Dev while the dispatch said `dev` would produce a real
number under the wrong claim.

| split | questions scored | databases | what it is for | comparable to a leaderboard row? |
|---|---|---|---|---|
| `minidev` | 350 | 11 | the transfer experiments: it drops the easiest third, because a question answered right without help carries no signal | no |
| `dev` | 1,534 | 11 | reproduction: a published cell measured on 1,534 can only be reproduced on 1,534 | yes |
| `train` | 7,829 | 58 | out-of-sample: questions and databases the other two do not touch | **no, deliberately** |

**Run the precheck before you run the lane.** It loads a split exactly as the lane will — same
manifest, same parser, same pool rule, same population check — and stops before the first model call:

```bash
BIRD_DIR=/path/to/extracted/train SOTA_SPLIT=train pnpm eval:split-precheck
# [precheck] train: 9428 questions, 7829 selected over 58 databases — ready
```

It answers one question the lane can only answer by spending a dispatch: *can this split be measured
at all*. On train it was worth five defects, four of which fail after an 8.9 GB download.

**Two things about `train` that surprise people, both measured.** The archive is 8.9 GB and unpacks
its databases to **32.4 GB**, which is more than a standard CI runner has — but the questions sit on
the small databases, so the manifest selects 58 of 69 and scores 7,829 questions from 2.4 GB of
data. And `train.json` has no `difficulty` field on any of its 9,428 rows, so any code that reads a
tier unconditionally will throw on it.

**`train` is not a leaderboard entry and the name says so.** BIRD publishes no test cell for it, and
every system's train accuracy is measured on questions it may have trained on. The artefact calls the
split `BIRD train (out-of-sample)`, which matches no catalogue entry, so the comparison code cannot
file it as a reproduction of a published cell. Use it to ask whether an effect you measured on `dev`
survives questions you did not choose — not to claim a position.

Read the [quickstart](docs/QUICKSTART.md) to get a checkout running, the
[user guide](docs/USER-GUIDE.md) for the integration contract, the
[architecture](docs/ARCHITECTURE.md) for how the pieces fit, and the
[glossary](docs/GLOSSARY.md) for the vocabulary.

### The state channel: what is done, what is pending, and what a receipt proves

Every memory arm in this repository until now served a **sentence about a failure**. Four rounds of that
measured no effect larger than the grid's own variance, and the published ablation of the system holding the
SOTA on τ²-retail prices the same channel at **+2.0 points with an interval that includes zero** — against
**+23.9** for verified working state.

`eval/tools/goal_board.py` is that second channel, and it costs nothing to build: it reads the asks out of the
**request** (a family — exchange, return, cancel, modify, address, payment, transfer — and the words that name the
object) and the receipts out of the agent's own tool calls (state-changing calls that succeeded, with the product
names their results proved), then recomputes the board on every turn. A line is ticked only when a receipt of the
same family **names the product the ask names**; a receipt that settles nothing is reported as *unrequested* (work
nobody asked for) or *unattributed* (the board's own blind spot) rather than credited to the nearest open ask.

Measured against the evaluator's own list of required changes, over all 114 retail requests, the parser finds
**176 of 226 required objects (77.9%)**, mentions **150 of 180 required families (83.3%)**, and reports 235
asks that no required object accounts for — 3.6 lines a task, at 42.8% precision. What it cannot do is stated
rather than hidden: it reads what the request *says*, so a phrase that names no product ("return everything from my
two most recent orders") is settled by its family instead of by a name, and a name the episode never read cannot be
matched at all.

**The instrument to reach for first is the replay**, because it costs nothing and it is what turned R216's
registration around. A result document carries every message of every episode, so any parser can be run over an arm
that already ran:

```bash
python3 eval/tools/goal_board.py --replay eval/results/working-memory/board.json
```

Over R215's own episodes that reported 37.4% of writing episodes ending with a ticked ask — and, read against the
four causes it classifies, said that the round's registered diagnosis (a set phrase that no containment can settle)
was worth **two settlements in a hundred and seven**. The bulk was three other defects: an ask one word short of the
product it names (28 episodes), a contract sealed on a greeting that carried no ask (14), and the account families —
address, payment, transfer — whose receipts carry no item id at all. With those repaired the same replay reports
**69.2%**, and `loose` says how many of the ticks came from the weaker of the two name grades.

The grid is one attempt over 114 tasks with both arms in one seed world, which is the cheapest powered
behavioural design in this lane: a floor near 9 points, against 20 for the 24-task grid every earlier reading
was taken through.

**Result (R216, three arms, 342 episodes, $1.2739).** Control **90/114 (78.9%)**, `front` — the repaired parser at
R215's placement — **99/114 (86.8%)**: **+7.9 pp** [−2.0, +17.6], McNemar p = 0.0784, **15 tasks moved against 6**,
the largest movement this lane has recorded. Attribution in the live arm went from 32.7% to **75.5%** of writing
episodes ending with a ticked ask, against a 60% bar, with `unattributed` falling 62 → 14. The third arm — the same
parser with the block behind the conversation — never reached the model: the provider refuses a system message
inserted between an assistant message's `tool_calls` and the tool messages that answer them, which is what appending
at the end of the conversation does on every turn a call is made. That is fixed, pinned by a test that fails on the
old code, and gated; the placement's own price is still unmeasured. The control itself moved 86.0% → 83.3% → 78.9%
across three dispatches on the same tasks and seed, so **only a within-dispatch contrast is quoted**.

**Result (R215, 228 episodes, $1.1996).** Control **95/114 (83.3%)**, contract **100/114 (87.7%)**: **+4.4 pp**
[−4.9, +13.6], McNemar p = 0.40, fourteen tasks turned over against nine that broke. Two rules changed between
the rounds and both are visible in the counters: the asks come from the request, so the list fell from 10.6 a turn
to **1.96**; and the block can only move when a receipt moves it, so it changed on **23.9%** of turns instead of
essentially all of them, and the bill premium fell from +77% to **+37%**. The registered ten-point bar was not met,
a three-point cache bar was registered and missed by 6.5 (no per-turn block can clear it: 114 of the round's 247
changes are first turns), and only **32.7%** of writing episodes ended with a ticked ask — because a set-phrased
ask cannot be settled by containment. The harm is gone; the lift is not there; the next change is the set rule.

**Result (R214, 228 episodes, $1.4261).** Control **98/114 (86.0%)**, board **92/114 (80.7%)**: −5.3 pp
[−15.0, +4.5], McNemar p = 0.26, thirteen tasks broken against seven moved. The board was served on every turn
and attributed 84 of the 106 changing episodes correctly — and it still lost, for two measured reasons. It is 23
tokens a turn and it raised the bill **77%**, because a system block that is rewritten every turn invalidates the
provider's prefix cache (hit rate 90.4% → 75.1%). And the list grew to 10.6 asks while closing 1.58 of them,
because asks were collected from every user message rather than from the request. The channel's next form is
therefore a **checker** — state written by the write path and emitted only when it changes — which is both the
cheap design and the one the literature's +23.9 describes.

## Seeing a cycle: 13 events, 4 lines, and two renderers that must draw the same thing

A control plane that can compute a verdict and cannot show it is a control plane nobody uses. The
presentation half is a third publish unit — `@agentix-e/microglia-ui` — because a host's front end and a
host's terminal want the same screen and neither of them wants the other's framework.

One assessed cycle becomes **thirteen events over ten types**, and the shape is a contract rather than a
serialisation of the report:

```text
RUN_STARTED → STATE_SNAPSHOT → STEP_STARTED → STATE_DELTA → STEP_FINISHED
            → TEXT_MESSAGE_START → TEXT_MESSAGE_CONTENT ×4 → TEXT_MESSAGE_END
            → CUSTOM (interrupt) → RUN_FINISHED
```

The snapshot carries what does not change — the cycle, the suite revision, the catalogue the client
agreed to — and the delta carries what the measurement produced. Splitting them by *lifetime* gives the
delta a job: a decoder that drops it draws a frame with no readings, which is a failure a test can see.
A single snapshot carrying everything would make the delta decorative.

**Four of those events carry the screen as text**, and the text is not a summary. Two renderers read the
same facts by different routes — one builds the tree from the report, the other parses four lines and
resolves them against the catalogue — and `eval:agui` asserts that the two trees are equal. If they are,
the text is a *lossless* encoding, which is what lets a terminal, a diff view, or a transcript pasted into
a code review show what the bundled front end shows. The test that keeps this honest is the one that
changes a single digit in the text and expects the trees to differ: two renderers that both read the text
would agree no matter what it said.

**The catalogue is the security boundary.** Four components, three prop kinds, and a renderer that refuses
anything else — a component outside the catalogue has no renderer to reach, so "not registered" is a
refusal rather than a badly drawn rectangle. This is why the language is line-oriented and tiny: every
addition to the grammar is a place where "render text" becomes "execute text".

**An approval is refusable.** The `CUSTOM` interrupt carries the hash of the proposal the human is shown,
and the response carries it back. `verifyActionResponse` re-hashes the proposal rather than trusting the
hash it arrived with, so a stream assembled by something other than the producer — any proposal next to
any hash — is refused instead of approved. The window between showing a proposal and executing it is
exactly where the proposal can change.

**Two stores, one stream.** The same cycle assessed through a `Map` and through a real SQLite engine
produces the same stream bytes (`5df36994010f8e2e` for both), which is what makes `/agui` a rendering of
the measurement rather than of the storage layer:

```bash
pnpm eval:agui --check
# r305: the agui stream recomputes to itself
```

**The wire moved: MCP `2026-07-28`, sixteen AG-UI events, A2UI v0.9 (R487).** `POST /v1/mcp` now serves
both protocol eras. A request whose `MCP-Protocol-Version` header — or, when the header is missing, whose
`_meta` — names `2026-07-28` is read statelessly: no handshake and no session, the protocol version,
client identity and client capabilities travel in `params._meta`, `Mcp-Method` and `Mcp-Name` mirror the
body so a gateway can route on headers, and `server/discover` replaces `initialize`, which the modern era
refuses with `404` and a pointer to the replacement. The tools are the same two the legacy envelope
serves — one implementation in `mcp-tools.ts`, two envelopes — and `server/discover` and `tools/list`
carry the `ttlMs` and `cacheScope` the revision asks for, with the tool list in one deterministic order.
The AG-UI vocabulary is sixteen types: the ten a report emits, plus `RUN_ERROR`, `MESSAGES_SNAPSHOT` and
the four `TOOL_CALL_*` events; `toolCallEvents` writes one call as four events and the decoder reassembles
its arguments and result. And `@agentix-e/microglia-ui/a2ui` encodes the same screen as A2UI v0.9 JSON
Lines (`createSurface` plus `updateComponents`) and decodes it back to a tree `sameTree` accepts, binding
every component against the same catalogue the line language uses:

```bash
pnpm eval:surface-protocols -- --check
# r487: the surface protocols recompute to themselves
```

## Where the memory lives: one journal, two stores, the same pack from both

Microglia's product is not a database. It is a decision procedure — which experiences become knowledge,
which knowledge is served at which moment, and what happens when one of them was wrong — and that
procedure sits above a narrow seam called a **journal**: load a snapshot, append a record, rewrite the
log. Everything that ranks, filters, expires, erases or re-derives lives above it, once.

So a host that already runs [cortex](https://github.com/AgentiX-E/cortex) as its cognitive memory layer
does not adopt a second memory. It swaps the journal:

```ts
import { CortexJournal, EmbeddedMemory } from '@agentix-e/microglia/memory';

const memory = await EmbeddedMemory.open(
  new CortexJournal({ storage: cortex.storage }),   // any cortex `Storage`
);
// …and the SDK is unchanged: distill, recall, apply, forget all take this port.
```

Every knowledge write lands as two rows in the same storage:

| row | key | who reads it |
|---|---|---|
| microglia's own item | `k:<id>` | the journal, on open |
| cortex's `MemoryValue` | `memories` / `<id>` | cortex's value gate, FSRS scheduler, contradiction pass |

The second row is the **admission rule**, not decoration. An item is served only if its `memories` row
exists and its `value` is at or above the gate, so a host that evicts, contradicts or erases a memory in
cortex stops having it injected without touching microglia's tables. That is what "cortex is the memory
layer" has to mean; anything weaker would be a copy of cortex's rows kept for decoration.

```bash
pnpm eval:cortex-memory -- --check
# r306: the cortex journal recomputes to itself
```

The command runs one scripted sequence — events, runs, three items, three queries, one erasure — over
both journals and requires the readings to be **equal as objects**: same listings, same pack, same order,
same scores, same erasure report. `admit: 0` opens the gate for that comparison; with the gate closed the
only permitted difference is the withheld item, and that is asserted separately. A second reading deletes
one `memories` row and requires the pack to shrink by exactly that item.

**What it does not do.** The gate is read when the store is opened, so a memory cortex penalises *during*
a session is still served for the rest of that session. A host opens one memory per flywheel cycle and
computes one pack per cycle, which makes that the right trade; a host that keeps one process for weeks
needs a journal that re-reads, and `admit` is where it would say so. The boundary is written down here and
pinned by a test rather than left to be discovered.

**Serving the three-arm lane from cortex (R313).** The lane's driver can serve its store through
`CortexJournal` rather than the in-process journal: set `TAU_MEMORY_LAYER=cortex` and point
`CORTEX_STORAGE_DIST` at cortex-storage's sqlite module (the dispatch clones and builds
`AgentiX-E/cortex` HEAD), with an optional `TAU_CORTEX_STORAGE` filename (default `:memory:`). A restored
snapshot is written through the journal and the store is re-opened so cortex's `value >= 0.5` admission
gate filters the rows before evaluation; every memory-side arm records
`tau2.memoryLayer = {kind, storage, admit}` so the journal is part of the reading rather than a dispatch
detail. The embedded journal stays the default so every pre-R313 artefact remains reproducible.

### What the memory is worth, split into knowing and choosing

A memory helps for two reasons: it knows something, and it says it at the right moment. A "memory on vs
memory off" number is the sum of the two — and the sum can look like nothing while two mechanisms cancel.

Microglia runs a three-arm grid to separate them:

| arm | what it is |
|---|---|
| `reference` | the agent with no memory |
| `held` | the agent and the store, served one pack — the answer to its first request — replayed |
| `memory` | the agent and the store, re-ranked on every request |

`held − reference` is what the store knows; `memory − held` is what choosing per request is worth. Each is
graded on its own interval, by the same HARM / BENEFIT / UNRESOLVED rule every other paired reading uses.

```bash
pnpm eval:three-arm --reference arms/reference/poc-l4.json \
                    --held      arms/held/poc-l4.json \
                    --live      arms/memory/poc-l4.json --write
pnpm eval:three-arm --check     # recomputes the reading from its own rows
```

`--record <stem>` names the artefact, so two grids stay checkable side by side; `pnpm check` validates all
three committed readings — the lane's own cut and two dispatches on the benchmark's forty held-out tasks.

The grid is also where this repository measured its own instrument's variance. On 12 December two dispatches
ran the same forty tasks with the learn half pinned to the same fifteen failures and read `selection` **0.00pp**
and **−5.00pp**: same tasks, same teaching list, same model, one re-distilled store. A `pass^4` difference of
five points between two draws of that size is the floor any claim on this lane has to clear, and R307's
−8.33pp on twenty-four tasks did not clear it.

**One store, two arms.** Left to itself the grid distils two stores: the learn half is run once per arm and
a sampled distiller writes different words for the same lesson. `store_pin` rebuilds that half from a list of
failures instead of running it — `eval/pins/r92-retail.json` is the benchmark's fifteen — so no arm samples
*which* tasks taught, and a pinned dispatch buys no learn episodes at all. What the pin cannot fix is the
distiller's wording, so the dispatch measures it: `storeIdentical`, the shared-statement count and both
character totals are printed before the reading, and a difference is reported beside `selection` rather than
left to be discovered inside it.

**One store, served twice.** A pin fixes *which tasks* taught and nothing about the words, so R309 added the
other half: a store written to a snapshot (`TAU_STORE_WRITE`) and served from it (`TAU_STORE_FILE`). The file
carries the items and a `sha256` of their canonical form; the reading arm recomputes it before writing the
first item, so an edited file leaves an empty store rather than a half-populated one. A dispatch either serves
both memory arms from one committed snapshot under `eval/stores/`, or has the held arm write the store and the
memory arm restore exactly those bytes — either way the two arms differ by how the store is *used* and by
nothing about how it was *written*, and the memory arm buys no learn half at all. The CI guard asserts the two
digests are one string, which turns "one store" from a measurement into a gate. A restored arm carries
`restored: N` in its funnel and is graded by `restoredVerdict` — no learning stages, exactly the snapshot's
items stored, at least one servable — because grading it by the learning chain refuses a restore that worked.

The revert rule moved with it. A below-−5 pp delta with a served pack now needs both an interval whose upper
end is below zero and at least forty paired tasks. R308 is why it needs the floor: `−8.33 pp` on 24 tasks
whose own interval was ±21 pp fired the old rule. R310 is why the floor alone is not a resolution: one
committed store served twice gave `net +12.50 pp` then `−10.00 pp` on 40 tasks (`detectablePp 19.81 pp`,
interval `[−22.50, +2.50]`) while the memory-free reference arm alone flipped 9 of 40 tasks between the two
dispatches — so a 40-task grid cannot certify a 5 pp bar, and a point estimate alone never fires the
below-bar branch. Where the branch is withheld the verdict is `below-bar-under-powered` rather than `clear`,
so the reading is kept and nothing is reverted on it.

**The two dispatches, read.** R309 (`49274217373`) wrote the store from the pinned 74-task learn half (15
corrections, 12 items, digest `8d3ae4e3…`) and the memory arm restored that digest with no learn half
(`rows 0`, `distilled 0`, funnel `restored 12 → stored 12 → servable 12`). Its three contrasts read
`knowledge +12.50 pp`, `selection 0.00 pp`, `net +12.50 pp`, all `UNRESOLVED`. R310 (`49276392671`) restored
the committed `eval/stores/r309-retail.json` into both memory arms with no distillation at all: both digests
equal `8d3ae4e3…`, and the same store read `selection −5.00 pp`, `net −10.00 pp` (`UNRESOLVED` after R311's
interval rule). Nine of forty task outcomes flipped on the reference arm alone between the two runs; the
single-grid net is a sample of the agent, not a property of the memory.

**The lane's noise floor, measured (R312).** Because the same store read opposite signs across two
dispatches, the grid can be dispatched as a bundle of identical draws in one run: `replicates` repeats the
three-arm grid back to back and `temperature` pins the sampling (empty keeps the provider default; when
named, every arm records `tau2.sampling = {temperature, seed}` and the noise-floor command refuses to pair
draws taken under different sampling). `pnpm eval:noise-floor --replicate a/poc-l4.json --replicate
b/poc-l4.json --write` reduces the reference arm's repeated draws into `eval/results/poc-noise-floor.json`,
a record that embeds every draw's per-task rows alongside the pairwise flip counts, mean/max flip rate,
mean/max |delta|, unanimity or split, and (for odd replicate counts) the majority pass rate. `--check`
re-derives the reading from the embedded rows alone, so a hand-edited number fails the gate. The
register is `prereg/R312-noise-floor.md`: three draws at `temperature: 0`, seed 300, one committed store.

**Cortex as the registered memory layer (R313).** `prereg/R313-cortex-journal-lane.md` registers one
three-arm grid on the committed snapshot served through `CortexJournal` over cortex's `SqliteStorage`
(`temperature: 0`). The prediction is the same digest and funnel `12 -> 12 -> 12` (the 12 items sit at
confidence 0.617, above cortex's 0.5 gate), `memoryLayer = {kind: cortex, storage: SqliteStorage,
admit: 0.5}` on both memory arms, and cost ≈ $0.26 (≈ ¥1.9) — with contrasts expected `UNRESOLVED` because
R312 placed the 40-task noise floor above the 5pp bar.

**What R312 measured.** Dispatch `49289342635` ran three identical grids (5,889 calls, $0.7725 ≈ ¥5.5);
all six memory arms restored digest `8d3ae4e3…` (12 items, zero distillation) and every arm recorded
`{temperature: 0, seed: 300}`. Temperature 0 did **not** pin the provider: the memory-free reference arm
flipped **8 of 40 tasks** between two draws (20%; mean 6/40, 9 tasks split across the three draws),
with mean |delta| 5.00pp and max 7.50pp against an MDE of 15.7–19.8pp. All nine three-arm contrasts
stayed `UNRESOLVED` (selection −2.50 / +2.50 / −5.00pp, net +5.00 / +7.50 / −2.50pp across the three
replicates). The lane's 40-task noise floor is therefore above the 5pp revert bar, and a single dispatch
cannot grade HARM or BENEFIT without a flip count beside it.

**What R313 measured.** Dispatch `49319894560` ran the grid with `memory_layer=cortex` (1,958 calls,
$0.2523 ≈ ¥1.8): the arms job cloned `AgentiX-E/cortex` at HEAD, built `@agentix-e/cortex-storage` and
imported its `SqliteStorage`. Both memory arms recorded `tau2.memoryLayer = {kind: cortex, storage:
SqliteStorage, admit: 0.5}`, restored digest `8d3ae4e3…` (12 items, zero distillation) and served funnel
`12 -> 12 -> 12` with all twelve items loaded back through cortex's `memories` table behind the 0.5 gate;
the reference arm recorded no layer. Pass^4 was 0.900 / 0.925 / 0.850 for reference / held / memory, and
all three contrasts stayed `UNRESOLVED` (knowledge +2.50pp [0.00, 7.50], selection −7.50pp [−17.50, 2.50],
net −5.00pp [−15.00, 5.00]) — one draw at n=40 cannot clear the ±7.5pp floor R312 measured. Cortex is now
the lane's registered memory layer.

**Averaging repeated grids before pairing (R314).** Because R312 showed that a single 40-task grid cannot
resolve 5pp, the lane can repeat the three-arm grid and reduce the draws with `pnpm eval:replicate-aggregate`:
each task's outcome becomes its pass rate over the R draws, the contrast is the mean over tasks of the
arm-to-arm difference, the interval is a seeded bootstrap over tasks and the p-value is the exact sign-flip
randomization over the integer task differences. The record also carries every replicate's own single-draw
reading, the aggregate-over-single-draw MDE ratio, the variance gain against the single draws, the pairing
gain against an unpaired comparison, and (for an odd R) the majority-of-replicates estimator. The register
is `prereg/R314-replicate-aggregate.md`; the zero-cost retrospective on R312's three embedded grids is
`eval/results/poc-replicate-aggregate-r312.json` (aggregate MDE 7.3–8.6pp against 13.7–15.1pp single-draw,
variance gain 3.1–3.6, pairing gain 1.9–2.4).

**What R314 measured.** Dispatch `49331595834` ran four identical replicated grids with
`memory_layer=cortex` (7,955 calls, $1.0129 ≈ ¥7.3): every grid restored digest `8d3ae4e3…` (12 items,
zero distillation) into cortex's `SqliteStorage` and served funnel `12 -> 12 -> 12`. The aggregate
contrasts (recomputed from rows by `--check`) are knowledge +3.75pp [−1.25, 8.75], selection +1.25pp
[−3.75, 6.25], net +5.00pp [−1.25, 11.88] — all `UNRESOLVED` — with aggregate MDE 7.33 / 7.50 / 9.78pp
against mean single-draw 14.61 / 13.97 / 16.32pp (ratio 0.502 / 0.537 / 0.599), varianceGain 4.09 / 3.54 /
2.84, pairingGain 2.01 / 1.73 / 1.46, half-width ratio 0.53 / 0.53 / 0.60. The four reference draws alone
give a 4-draw noise floor of mean |delta| 3.33pp (max 5.00pp, max 6/40 flips). A 5pp-resolvable grid on
40 tasks prices at R ≈ 9–16 grids (≈ ¥16–29).

**Cross-fitting the two halves of the 114-task corpus (R315).** τ² retail publishes 114 tasks (74 train /
40 test). The official fold answers 40 from a store that learned 74; the reversed
`task_split=official-swapped` fold answers 74 from a store that learned 40. Pooled, every task is answered
once by a memory that never trained on it, at four trials (the board's pass^4 scale).
`pnpm eval:crossfit-arms -- --fold official=<dir|prefix> --fold swapped=<dir|prefix> --record
poc-crossfit-arms-r315 --write` checks each fold (a stated split, no learned/evaluated leak, no task
answered twice, one model/sampling/memory layer, a reference arm with no layer and an empty train half,
folds describing one corpus) and reports per-fold and pooled knowledge / selection / net contrasts,
additivity residue, census completeness, unseen count and sign agreement. `--check` recomputes the
reading from the record's embedded rows. Registers: `prereg/R315-crossfit-official.md` and
`prereg/R315-crossfit-swapped.md`.

**What R315 measured.** The official fold (dispatch `49402638202`, 40 tasks x 4 trials, 7,809 calls,
$0.9992 ≈ ¥7.2) restored digest `8d3ae4e3…` (12 items) into cortex and read pass^4 0.775 / 0.725 / 0.750
for reference / held / memory, with fold contrasts knowledge −5.00pp, selection +2.50pp, net −2.50pp — all
`UNRESOLVED`. The reversed fold (dispatch `49408190538`, 74 tasks x 4 trials plus the 40-task learn half,
14,838 calls, $2.0993 ≈ ¥15.1) built an 8-item store (digest `6f991323…`) that both memory arms served,
read pass^4 0.6486 / 0.7432 / 0.7432, and gave fold contrasts +9.46 / 0.00 / +9.46 — all `UNRESOLVED`.
Pooled over 114/114 complete tasks (learned 114, unseen 0) the cross-fit is knowledge +4.39pp [−2.63, 11.40]
p=0.3323 MDE 10.13pp, selection +0.88pp [−7.02, 8.77] p=1.0000 MDE 10.71pp, net +5.26pp [−3.51, 13.16]
p=0.3075 MDE 12.04pp — all `UNRESOLVED`, with the folds disagreeing in sign on knowledge and net. Two folds
cost ≈ $3.10 (≈ ¥22.3). The first paid fold also caught a reader defect: the driver writes an empty
`split.train` on the store-free reference arm, which `crossfit-arms` now accepts while still requiring the
memory arms' learned half to agree (fixed in `930c5c7e`).

**Projecting every certified source onto accuracy x cost with its noise marked (R316).** A reading is
only publishable with its harness, its interval, its bill and its noise. `harness-card.ts` builds the
**Harness Card** (`microglia.harness-card/1`) — lane, benchmark, dataset version, split, sample, arms,
model, prompt version, scorer version, judge provenance, sampling, memory layer, command — and addresses it
by its own content (`harnessHash`); `verifyHarnessCard` recomputes the hash and `harnessCardDrift` names
every field two cards disagree on. `qcriCheck` grades a reading against the nine QCRI items (metric,
magnitude, interval, cost, harness, dataset version, scorer version, judge heterogeneity mark, raw
trajectory reference) and names every missing item; a reading whose interval does not contain its own
point estimate fails rather than passes as coarse. `public-matrix.ts` assembles the **public matrix**
(`microglia.public-matrix/1`): each arm row carries a Wilson interval and a 9/9 QCRI report, each contrast
row carries its interval, p, MDE, verdict and a noise mark (`significant` / `unresolved` / `resolved-null`,
with the 5pp resolution bar), each ablation dimension carries its flip share and Wilson interval and is
marked deterministic, and lanes with no runnable reader are listed in `gaps` with the reason rather than
dropped. `pnpm eval:public-matrix -- --record poc-public-matrix-r319 --write` projects the five sources
that already carry harness-grade metadata and `--check` rebuilds the matrix from them byte for byte.

**What R316 measured.** Zero model calls (all bills are the dispatches already paid for). The matrix
projects the R315 τ² retail cross-fit (three arms, 114 tasks, pass^4; reference / held / memory at
0.6930 / 0.7368 / 0.7456), the R300 BIRD dev run (800 questions, deepseek-flash, EX; three treatment arms
against the 0.6088 no-memory baseline) and the negative-effect replay (63 ablation dimensions, 60
decisive, 3 declared inert). Census: 3 arms, 6 contrasts, 9/9 rows QCRI 9/9, 60/63 decisive dimensions,
8 explicit gaps (LongMemEval-S, LoCoMo, JudgeBench, RM-Bench, SWE-bench Pro V2, τ² interactive — no lane;
ALFWorld — interval missing; BIRD full dev — cost missing), total bill $3.4504 ≈ ¥24.84 over 26,895 calls.
Noise on the six contrasts: **0 significant, 3 unresolved, 3 resolved-null** — the three τ² contrasts
(knowledge +4.39pp [−2.63, 11.40] p=0.3323 MDE 10.13pp; selection +0.88pp [−7.02, 8.77] p=1.0000 MDE
10.71pp; net +5.26pp [−3.51, 13.16] p=0.3075 MDE 12.04pp) cannot resolve 5pp on 114 tasks, while the
three BIRD contrasts (full +0.50pp [−1.63, 2.63] p=0.7239 MDE 2.97pp; full-one −1.25pp [−3.38, 0.75]
p=0.2750 MDE 2.89pp; full-declarative +0.25pp [−1.88, 2.25] p=0.9050 MDE 2.93pp) are resolved nulls below
the 5pp bar. The absence of a significant effect is written as absence, not as a win.

**The offline three-lane eval and the closed ALFWorld lane (R317).** Gate one asks whether the three
committed lanes (BIRD / τ² / ALFWorld) can be evaluated offline with a Harness Card and paired intervals
on every reading. The two ALFWorld dispatch readings that were sitting in history — R186 (274 games,
`always-in@kind+anyline` against `none@anyline` and `always-in@anyline`) and R188 (274 games, the
turn-budget sentence against its word-permuted placebo) — already carry paired bootstrap intervals,
discordance counts and whole-dispatch bills, so R317 commits them beside the other sources and projects
them into the matrix: the `gap/alfworld-interval` gap is gone and 12/12 rows are QCRI 9/9. The matrix now
carries **3 arms, 9 contrasts, 63 dimensions (60 decisive) and 7 explicit gaps**, with **1 significant,
3 unresolved and 5 resolved-null** contrasts and a total bill of **$4.7288 ≈ ¥34.0475 over 53,794 calls**
(the R186 dispatch bill is counted once even though both of its contrasts cite it).

`microglia eval` (the SDK ships a `microglia` binary; locally `pnpm microglia eval`) reads the committed
record, re-audits every Harness Card hash and every QCRI grade from the row's own fields, requires all
three lanes with at least one paired interval, checks the census against the rows and the summed source
bills, and prints each lane's cards and intervals with zero network and zero provider key:

```text
$ pnpm microglia eval --record poc-public-matrix-r319
[eval] poc-public-matrix-r319 lanes=3 arms=3 contrasts=10 cards=5 qcri=13/13 cost=$5.1891 (CNY 37.3617) calls=58967
[eval] lane bird-dev arms=0 contrasts=4 cards=2 qcri=4/4
[eval]   paired bird-dev-full/full-vs-none none->full delta=-0.20pp [-1.83, 1.43] p=0.8763 mde=2.35pp UNRESOLVED noise=resolved-null
[eval] lane alfworld arms=0 contrasts=3 cards=1 qcri=3/3
[eval]   card f00632a4ac65c562 ALFWorld json_2.1.1 dataset=json_2.1.1 sample=274 model=deepseek-flash ...
[eval]   paired alfworld/kind+anyline-vs-none-anyline none@anyline->always-in@kind+anyline delta=+24.45pp [18.98, 29.93] p=0.0000 mde=8.97pp BENEFIT noise=significant
```

The only significant contrast in the matrix is the ALFWorld memory-bank effect (+24.45pp [18.98, 29.93],
MDE 8.97pp, BENEFIT): it clears its own resolution bar. The two other ALFWorld contrasts are resolved
nulls (+2.55pp [0.00, 5.47] MDE 3.96pp for the kind-scoped bank over the whole bank; −0.73pp [−3.28, 1.82]
MDE 3.54pp for the turn sentence against its placebo). `microglia eval` refuses a missing file, non-JSON
text, a wrong schema, a tampered card hash, an incomplete QCRI row, a missing lane, a lane without paired
intervals or a census whose bills disagree with the sources; the whole loop runs provider-free in the
contract job and in `pnpm check`.

The grid itself runs in CI (`.github/workflows/host-arms.yml`), because it calls a provider and belongs where
the key and the budget cap are. See the user guide's *Measuring what the memory is worth* for what the three
numbers mean when they disagree, and for the two ways the grid can be served one store.

**The backflow gate: bidirectional case gate and contamination audit, with the rate on the record (R318).**
Gate two asks whether data flowing back from an evaluation run into the suite can be intercepted
automatically by a bidirectional gate and a contamination audit, with the interception rate queryable.
`capture/backflow.ts` adds `adjudicateBackflow` (stored document schema `microglia.backflow/1`, audit
schema `microglia.backflow-report/1`): every candidate is checked against a strict six-rung ladder —
`holdout-leak` (flagged or digest in the frozen holdout set), `eval-contamination` (exposed to evaluation
feedback or digest in the exposed set), `lineage-broken` (recomputed content digest differs from
`provenance.contentDigest` or the suite revision is not the release's), `oracle-failed` (the oracle does
not match the expected answer under whitespace normalisation), `empty-patch-passes` (the empty patch
does match it — a vacuous case), and `duplicate` (identical content was already admitted). The audit
reports admitted/rejected totals, the interception rate with a Wilson 95% interval, a count per reason
and one row per candidate; a stored audit that does not recompute is refused rather than printed.

`pnpm eval:backflow -- --check --record poc-backflow-r318` rebuilds the record from the committed R300
run's per-case rows — a 16-case slice spread across all 11 databases, each expected and oracle answer
being the run's verified gold answer, the empty patch being the empty string — plus sixteen injected
probes (two per ladder rung where the rung is contamination, one each for digest tamper and suite drift,
empty oracle and whitespace-equal patch). The gate sees no labels; the command asserts every verdict
against the registered expectation and fails the build if a probe slips through. Result: **32 candidates,
16 admitted, 16 intercepted, interception rate 0.5000 [0.3363, 0.6637]; holdout-leak 4,
eval-contamination 4, lineage-broken 2, oracle-failed 2, empty-patch-passes 2, duplicate 2; dirty
16/16 intercepted, clean 16/16 admitted, 0 false rejects**. Zero model calls, zero provider keys.

```text
$ pnpm microglia backflow --record poc-backflow-r318
[backflow] poc-backflow-r318 candidates=32 admitted=16 rejected=16 interception=0.5000 [0.3363, 0.6637]
[backflow]   reasons holdout-leak=4 eval-contamination=4 lineage-broken=2 oracle-failed=2 empty-patch-passes=2 duplicate=2
[backflow]   admit bf-c01 digest=6d30b67de137fb87
[backflow]   reject bf-p01 holdout-leak digest=6d30b67de137fb87
[backflow]   reject bf-p16 duplicate digest=77c934ec093644e6
```

The command is in the same `microglia` binary as `eval` and in `pnpm check` and the provider-free
contract job, alongside the recompute that refuses any drift between the record and its source.

**The full BIRD dev cell with an auditable bill (R319).** The matrix's only cost gap was
`gap/bird-full-dev`: the 1,534-question `deepseek-chat` cell recorded paired intervals but predated
token usage, so its bill could not be reconstructed. `prereg/R319-bird-dev-bill.md` registered a
re-run on the current lane before dispatch (`sota` workflow run 49471373835, `split=dev`, arms
`none` and `full`, 5 folds, 11 databases, 5,173 calls, 0 call failures): every one of the 13 gates
passed, and the artefact carries `usage` — prompt 5,128,461, cached 3,651,977, completion 379,714,
reasoning 0, 71.21% cache hit, **USD 0.4603 ≈ CNY 3.3130** (off-peak). Accuracy is 55.08% with
memory against 55.28% without: **−0.20pp [−1.83, 1.43], p=0.8763, MDE 2.35pp**, a resolved null, and
no confirmatory accuracy claim is made — the purpose was a cost-complete lane row. `public-matrix`
now projects `poc-sota-bird-dev-R319-bird-dev-bill.json` as `bird-dev-full/full-vs-none` beside the
R300 800-question cell and drops `gap/bird-full-dev`. The current record is
`poc-public-matrix-r319.json`: **3 arms, 10 contrasts, 5 Harness Cards, 13/13 QCRI rows, 63
dimensions (60 decisive), 6 explicit gaps, noise 1 significant / 3 unresolved / 6 resolved-null,
total bill $5.1891 ≈ ¥37.3617 over 58,967 calls**. `microglia eval` defaults to this record.

**Where the harm is in the full dev cell (R320).** The R319 aggregate averages four outcomes into one
number and cannot say whether memory is wrong because of *what it stores* or *how it applies it*. The
committed record carries both SQL texts, the served rule ids, the coverage and the execution flags, so
`pnpm eval:harm-audit -- --record poc-harm-audit-r320 --write` recounts them with zero model calls
(`prereg/R320-harm-audit.md`): memory rewrote the SQL in **902 of 1,534 rows (58.80%)**; the 632
unchanged rows flip no outcome; among the 165 rows that flipped, the share of rewrites that end correct
is **49.09% [41.57%, 56.65%]** — a coin flip. A second served rule does not measurably change the net
effect (+0.29pp for one rule, −1.18pp for two; both `UNRESOLVED`, MDE 2.90 / 3.98pp), and the weakest
retrieval band is negative but inside its interval ([0, 0.20): −2.24pp [−5.21, +0.74], MDE 4.25pp).
Only **3 of 84 losses (3.57% [1.22%, 9.98%])** fail execution — harm is semantic, not a broken query.
The store is not a few toxic rules: 919 rules are served, 97 hurt at least once, 99 help at least once,
92 hurt only and 5 both, and the ten worst rules cover 19.47% of the 113 loss links. `--check` rebuilds
the record byte for byte, and `pnpm check`, `ci.yml` and `host-arms.yml` run it.

**Can a usage-side gate recover it? No — the observable ceiling (R321).** The question left open by
R320 is whether any quantity the lane already observes before the call separates a helpful rewrite
from a harmful one. `pnpm eval:gate-headroom -- --record poc-gate-headroom-r321 --write`
(`prereg/R321-gate-headroom.md`, zero calls) recounts the same 1,534 paired rows and fixes the
oracle ceiling at **+5.28pp** (81 gained of 1,534; none 55.28%, memory 55.08%, MDE 2.35pp). Over the
165 flipped rows, eight pre-call features rank gains above losses at **chance**: coverage AUC 0.5585
(z +1.30, p 0.1945), statement-overlap 0.5447, rule-credit 0.5527, domain-match 0.5117, pack-chars
0.4572, rule-count 0.4694, when-overlap 0.4608, difficulty 0.4613; every Holm-adjusted p is 1.0000
and no feature clears the gate. Cross-fitted thresholds recover at most **+0.46pp** (when-overlap
≤ 0.263, 1,029 rows kept, 8.64% of the ceiling); coverage ≥ a fitted floor recovers +0.07pp,
one-rule-at-most +0.20pp, and the out-of-fold rule-credit gate is negative (−0.33pp). The record
reads **`no-gate`**: no threshold on these observables moves BIRD dev by a detectable amount, so the
next spend has to buy new information rather than a filter. `--check` rebuilds the record byte for
byte and runs in `pnpm check`, `ci.yml` and `host-arms.yml`.

**Is the stored content wrong? Only where a rule never names the table the answer needs (R322).**
`pnpm eval:content-audit -- --record poc-content-audit-r322 --write`
(`prereg/R322-content-grounding.md`, zero calls) reads the same 1,534 paired rows and measures
whether the served rules talk about the schema the question needs. Eight deployable content features
were scored over the 165 flipped rows and all sit at chance: named-db-table AUC 0.5463 (z +1.03,
p 0.3045), named-question-table 0.5150, named-off-question-table 0.4888, asked-table-share 0.5184,
prescriptive 0.5165, sql-term 0.5196, rule-chars 0.4268 (z −1.62), when-present 0.5000; no Holm
adjustment falls below 0.8363. Four oracle diagnostics that read the gold query do no better:
grounded-share 0.5873 (Holm 0.2114), gold-table-hit 0.5752 (Holm 0.2864), gold-column-hit 0.5123,
gold-literal-hit 0.5007. The best cross-fitted content gate keeps 1,382 rows for **+0.33pp** (6.17%
of the +5.28pp ceiling). Where the content misses the schema, the harm concentrates: 1,280 rows
(83.44%) carry a rule naming a gold table and read +0.78pp [−0.98, +2.54] `UNRESOLVED`, while the
254 rows (16.56%) whose rules name no gold table read **−5.12pp** [−9.55, −0.69] MDE 6.34 (raw
p 0.0351, one of six descriptive strata, not multiplicity-corrected). The verdict is **`no-gate`**:
"the rule is about an unrelated table" is a real but small corner, not the explanation of the
aggregate, and no deployable content signal separates the rest. `--check` rebuilds the record byte
for byte and runs in `pnpm check`, `ci.yml` and `host-arms.yml`.

**Does the ALFWorld gain travel to a second backbone? Yes — and it grows where the backbone is weaker (R323).**
`prereg`-style registration is in `eval/drivers/alfworld/REGISTRATION.md` (R323) and the committed reading is
`eval/results/history/alfworld-r323-reading.json`. The same pack (`banks/bank-putscope-2.json`, 551 characters
× 1 entry) against `none@anyline` was driven on `deepseek-v4-pro` over the same 274 games (134 held out +
140 seen), `any-line`, cap 50, seed 20261120, temperature 0, two sweeps of two arms × four shards. Read:
**120/274 (43.80%) vs 16/274 (5.84%)**, paired **+37.96 pp** [+31.75, +44.16], p = 0.0, discordant 109 + 5,
mde 10.92 pp; held-out +33.58 pp, seen +42.14 pp; engagement 97.08%, harm share 1.88%. Against R186's
`deepseek-flash` cell (264/274 = 96.35% vs 197/274 = 71.90%, +24.45 pp), the gain is positive on both
backbones and larger on the weaker one, while the weaker backbone stays far below the stronger one in absolute
terms (43.80% vs 96.35%). The control on `pro` solves **16/16 easy games** and the pack costs 5 of them
(−31.25 pp easy stratum), the join's only harm. Two registered readings missed and are recorded as misses,
not rounded into holds: R1's point estimate sits 6.16 pp above the [+9.8, +31.8] pp band (direction and CI
hold the Held branch), and R3's call cap of 16,000 was exceeded at **22,657 calls** because the weaker
control spends 47.8 calls a game against the treatment's 34.9. Spend **$4.5823 ≈ ¥32.99** off-peak against the
¥40 ceiling (forecast ¥20), 0 truncated episodes, `pricing.matches: true` in all 16 slices. The instrument
fix that preceded the dispatch — model-aware `bill_of` with `pricing: {card, pricedAs, matches}`, a `backbone`
workflow input (provider prefixes refused before the API call), and `aggregate.py` refusing a pair driven by
two models — is in the same lane and covered by tests. The 2×2 model × harness cell is now read on two
backbones for this contrast; the remaining harness cells are named in the internal roadmap.

**Cost economics and the cheapest path to the next claim (R323.1).** Measured bills put the lane's unit
economics at: BIRD full dev $0.4603 for 1,534 tasks (~$0.00030/task, ~CNY 0.0022), tau2 one official arm
$0.3336 for 40 tasks (~CNY 0.060/task), ALFWorld flash pack arm $0.2085 for 274 games (~CNY 0.0055/game),
ALFWorld flash three-arm round $0.8575 (~CNY 6.17), and ALFWorld `deepseek-v4-pro` two-arm round $4.5823
(~CNY 32.99, 7.24x flash per game while 52.55pp lower in absolute accuracy). A zero-call audit of the paired
R323/R186 episodes shows all ten harms across the two backbones end at the 50-turn cap; 8/10 carry
`budget_exhausted: true` and 2/10 end at step 50 on the environment's own `done` flag (R324 correction;
pro: 5/5 `examine`; flash: examine 2, heat 2, cool 1), so the previously planned CNY 20 easy-harm diagnosis is
cancelled and the harm is recorded as a known budget-loop limitation. The cost-optimal path is: P0 zero
calls (offline matrix projection, harm audit, public ALFWorld QCRI 9/9 + cross-model package; 1-2 rounds,
CNY 0); P1 only if a public comparison needs a new cell, one flash arm with a pre-registered sequential
screen (CNY 3-5 expected, hard cap CNY 10); P2 confirm only if P1 clears (hard cap CNY 15); the six
environment-blocked lane adapters are deferred and then screened at <=CNY 3/lane. Expected next package:
2-4 rounds, CNY 0-10, hard cap CNY 25 (full checklist with external lanes expected CNY 40-60, cap <=CNY 100).
Rules: no silent cap increases; every paid step registers P50, hard cap and stop rule before dispatch;
`deepseek-v4-pro` new paid calls are frozen.

**What does the zero-call audit and factorial projection say? (R324).** Two committed zero-call artefacts
and one command turn the R186/R323 grid into the four quantities the harness-variance paper asks for.
`eval/results/history/alfworld-audit-r324.json` (built by `python3 eval/drivers/alfworld/audit.py build
--dir ... --out ...` and re-derived in CI by `audit.py check`) embeds all 1,096 episode rows (4 cells x
274 games) and verifies the invariant `count(observation length 16) == invalid_actions` in every game.
It corrects the R323.1 harm summary: all 10 harms end at step 50/calls 50, but 8/10 are
`budget_exhausted: true` and 2/10 (one per backbone) end at step 50 on the environment's own `done` flag;
pro harm kinds are examine 5, flash examine 2 / heat 2 / cool 1. It also measures **RR(k)**, the
probability a trajectory returns from a `Nothing happens.` anomaly to an advancing observation within k
steps: flash none 57.90 / 90.97 / 95.09 / 96.57% at k = 1/3/5/10; flash pack 83.58 / 96.48 / 97.36 /
97.95%; pro none 46.85 / 71.76 / 76.39 / 77.87%; pro pack 54.71 / 70.13 / 74.84 / 76.79%. The pack
accelerates recovery most at k=1 on flash (+25.68 pp) and far less on pro (+7.86 pp), whose recovery
saturates near 77% by k=10.

`pnpm eval:factorial-matrix -- --record poc-factorial-matrix-r324 --write` reads the two readings and
the audit record and commits `eval/results/poc-factorial-matrix-r324.json`: HV = 254.8251 pp2 (flash
149.4819, pro 360.1684), MV = 890.7141 pp2 (none 1090.9279, pack 690.5003), **HV/MV = 0.2861x**, ranking
reversals **0/1**, descriptive sum-of-squares shares model 77.53% / harness 21.46% / interaction 1.00%
(one run per cell, so `inferential: false` and no partial eta-squared is claimed), max additive residual
3.3759 pp. On this grid the two backbones are far apart, so model variance dominates harness variance
3.5x — the opposite of the paper's 7.80x harness dominance among near-frontier models — and the model
ranking does not flip (flash > pro under both arms). The public matrix is refreshed as
`poc-public-matrix-r324.json` (3 arms, 11 contrasts, QCRI 14/14, noise 2/3/6, 60/63 dimensions, 6 gaps,
$9.7714 ≈ CNY 70.3543, 81,624 calls), adding R323 as the fourth ALFWorld contrast with its own
deepseek-v4-pro Harness Card; `poc-public-matrix-r319.json` remains byte-reproducible. New tests cover
the audit module (99% lines/branches), the factorial module (100% across all four dimensions) and the
CLI refusal paths; `pnpm check` runs both `--check` gates and CI runs `audit.py check`. Zero model calls
were made and CNY 0 was spent.


**How do I publish an ALFWorld claim without a model call? (R325).** The zero-call command
`pnpm eval:alfworld-submission -- --record poc-alfworld-submission-r325 --write` reads only the certified
`poc-public-matrix-r324.json` and `alfworld-audit-r324.json`. It recounts wins from the 1,096 audited
episodes, rebuilds each arm's Wilson interval and per-game bill, refuses any card/bill/trace disagreement,
and writes `eval/results/poc-alfworld-submission-r325.json` (schema `microglia.alfworld-submission/1`).
`--check` rebuilds every field from those two sources; the CI job runs the command and greps the two
published rows. The package carries 2 models / 4 arms / 2 cross-model BENEFIT rows with QCRI 6/6:
`deepseek-flash` 96.35% [93.41, 98.01] vs 71.90%, delta +24.45pp [18.98, 29.93], p = 0.0000, MDE 8.97pp,
at $0.000761 ≈ CNY 0.0055 per game; `deepseek-v4-pro` 43.80% [38.05, 49.72] vs 5.84%, delta +37.96pp
[31.75, 44.16], p = 0.0000, MDE 10.92pp, at $0.006517 ≈ CNY 0.0469 per game. The two backbones carry
different Harness Cards and different dispatch commands, and the package states
`harness: open-source-self-hosted` plus `model: closed-source-api` separately. It claims no rank:
there is no pinned ALFWorld submission schema here like the tau2 board, so a rank would be uncheckable.
Zero model calls, CNY 0.

**Does the flywheel's own distilled bank pay on the published channel? (R426).** Yes. A bank distilled by
`distill.py` from 76 won episodes (`banks/bank-44754440122.json`, 4 entries, 1,312 rendered characters) was
registered and dispatched over the 134 held-out games on `any-line` (run 51735076775): **132/134 (98.51%)
against 74/134 (55.22%), +43.28pp [35.07, 51.49], p = 0.0, harm 0.0, engagement 96.27%**, bill CNY 5.2834.
The bank arm also used 2,116 calls against 4,817 and finished in 15.79 steps against 35.95 — **CNY 0.0127
per game against 0.0267, a 52% cut**. The reading lives at `eval/results/history/alfworld-r426-reading.json`;
its contrast `alfworld/anyline-vs-none-anyline` is in `poc-public-matrix-r426.json` with its own 134-game
Harness Card. It does not claim to beat the hand-written bank (99.25% on the same unseen section, one game).

**What does microglia add on top of cortex? (R428, retired by R486).** On the LongMemEval-S notes
harness - cortex storage and retrieval, 500 questions, `deepseek-flash`, judge on, transcript withheld -
the microglia polarity read pack read **401/500 (80.20%) against 386/500 (77.20%)** for the same cortex
store alone: +3.00pp paired, 21 gains / 6 losses, p = 0.0059, at CNY 2.8649 against 2.4588. That pair was
the smallest of 15 contrasts across six committed arms (R485: permutation p = 0.10725, Bonferroni
0.088875), and a fresh pre-registered replication (R486, both arms redrawn, 500 questions) read
**394/500 against 393/500, delta -0.20pp, exact McNemar p = 1** — 12 gains, 13 losses, drift +1.60 / -1.60
pp inside its clause, and 10/10 on the 491 tasks left after dropping unscored verdicts. The claim is
retired; no memory gain on this harness is claimed at this n. That harness withholds the transcript, so
77.20% is not cortex's 93.40% adopted arm, and `AssembleOptions` has no free-text pack hook: the adopted
arm is not bought twice. The readings are `eval/results/history/cortex-gain-r428.json`,
`eval/results/poc-longmemeval-preflight-r485.json` and `eval/results/poc-longmemeval-confirm-r486.json`;
zero calls for both re-reads, CNY 0.


**What can a read-side gate see on LongMemEval-S? (R488, zero-call).** Admission is already saturated:
across the eight committed 500-task arms the official answer-session marker sits in a rendered bullet
for 484/500 (96.8%) to 490/500 (98.0%) of tasks, and 91 of the fresh R486 baseline's 106 errors are
read-side (wrong although admitted, 85.9%). Placement separates (fresh baseline: 246/276 = 89.1% early
against 147/208 = 70.7% late, 18.46 pp, exact Fisher p = 3.282e-7; 7/7 other arms same sign) but the
one fresh contrast does not move it (8/25 discordant tasks in the predicted direction, exact sign-test
p = 0.978): pack rank is a symptom of retrieval, not a lever. `dispatchRecommended = false` and the next
paid pair (CNY 5.3237) stays unbought. Record `eval/results/poc-longmemeval-read-admission-r488.json`,
registration `prereg/R488-longmemeval-read-admission.md`, zero calls, CNY 0.

The lane's public pack is `eval/results/poc-longmemeval-submission-r490.json` (Harness Card over all
eight committed arms, `officialSubmission: false`, `claimed: false`) plus the Hugging Face dataset card
of the derived task metadata at `submission/longmemeval-s/README.md`; both recompute at CNY 0.

**Is the right memory buried, or on top and unused? (R491, zero-call).** The interference dose `k` —
bullets before the first bullet carrying the gold session marker — reads out on the eight committed
500-task LongMemEval-S arms. Fresh baseline: 366/440 (83.18%) at `k = 0` against 27/44 (61.36%) at
`k >= 1` (21.82 pp, exact Fisher p = 0.001044; same sign on 6/7 other arms) — yet **74 of its 91
read-side errors (81.32%) are at `k = 0`**, and 67 of those 74 are answerable items. Ordering is not
causal: the fresh polarity arm pushes the gold session later by construction and answers `k >= 1`
at 176/223 (78.92%) against the baseline's 27/44 (61.36%), +17.56 pp, Fisher p = 0.019365. Verdict
`k0Dominant`, `doseGradient`, `replicated`, `orderingNotCausal` all true, **`dispatchRecommended =
false`** (next pair CNY 5.3237 unbought). Record `eval/results/poc-longmemeval-interference-r491.json`,
registration `prereg/R491-longmemeval-interference.md`, zero calls, CNY 0.

**Is the fact even in the pack? (R492, zero-call).** Lexical gold coverage on the 390 answerable
tasks (content tokens of the gold answer stored as SHA-256 hashes only): fresh baseline `full`
218/244 (89.34%) vs `partial` 67/92 (72.83%) vs `none` 29/54 (53.70%), gap 35.64 pp, exact Fisher
p = 1.356e-8, same sign on 7/7 other arms. Of the 57 answerable head errors 24 are `full`, 17
`partial`, 16 `none` — 57.89% not full — and the coverage vector is 244/92/54 on **all eight arms**:
every arm renders the same retrieval set. Verdict `coverageGradient`, `replicated`,
`headFactMissing`, `coverageStructural` all true, **`dispatchRecommended = false`**. Record
`eval/results/poc-longmemeval-fact-coverage-r492.json`, registration
`prereg/R492-longmemeval-fact-coverage.md`, zero calls, CNY 0.


**Where do the missing facts live? (R493, zero-call).** Source-session visibility on the same eight
committed arms (`eval/fixtures/longmemeval-fact-locus.json` stores, per gold token, only its SHA-256
hash, a `numeric` flag and the official session ids whose raw text carries it; no token or session
text). On the fresh baseline 104 answerable tasks carry a non-numeric missing token: **64
(61.54%) are `truncated`** — the session that carries the token is already visible in the pack and
the 1,600-character window cut it out — 26 `unretOther` (25.00%), 9 `unretGold` (8.65%, the gold
session was never retrieved) and 5 `computed` (4.81%, the token is nowhere in the haystack); 42 more
tasks miss only numeric tokens and 244 are `full`. Across the 268 non-numeric missing tokens:
truncated 39.18%, unretOther 29.48%, unretGold 17.16%, computed 14.18%. Accuracy: `full` 89.34%,
`truncated` 70.31% (gap 19.03 pp, exact Fisher p = 0.000482), `unretOther` 92.31%, `computed`
100%, `unretGold` 0/9, `numeric` 52.38%. Of the 57 answerable head errors, 15 carry a non-numeric
missing token and **11 of those 15 (73.33%) are `truncated`**. Verdict `truncationDominant`,
`truncationCostly`, `goldUnseenRare`, `headErrorsTruncated`, `replicated` (7/7) all true,
**`dispatchRecommended = false`**: the named lever is the write form (store a visible session whole
instead of a 1,600-character window), whose arm is specified before the next CNY 5.3237 pair is
requested. The hybrid arms render a slightly different retrieval set (task vector 63/6/28/5/44/244
against 64/9/26/5/42/244 on the other six). Record
`eval/results/poc-longmemeval-fact-locus-r493.json`, registration
`prereg/R493-longmemeval-fact-locus.md`, zero calls, CNY 0.


**Does a whole-session write form recover the truncated facts? (R494, zero-call shadow).** The R493
write-form lever is replayed offline: eight write-form configurations over all 500 tasks in a fresh
in-memory cortex store (`ingestion -> lexical search -> renderPackHits`, no model, no embedder),
scored with the R493 token classifier. The shadow baseline reproduces the committed R486 baseline
task class on **96.8%** of tasks (16 mismatches of 500: shadow 246 `full` / 66 `truncated` against
the committed 244 / 64). **Storing each visible session whole does not work:** `session-4` keeps a
whole session per bullet, so a 16,000-character pack holds 1.04 bullets, the gold session is visible
in only 342 of 500 tasks (485 at baseline), `full` falls **246 → 154 (−92)**, `unretGold` rises 7 →
132 and the projected accuracy drops **−27.66 pp**. Wider windows also lose (`window-3200` −17,
`window-6400` −28 `full`); smaller units are flat (`window-800-32` and `turn-32` each recover 2/66
truncated tasks for +2 `full`). The only configuration that recovers a non-trivial share is
**doubling the pack budget** (`window-1600-budget32k`: 12/66 truncated → `full`, `full` **246 → 265
(+19)**, projected **+1.72 pp**, at a prompt **×2.0608**, projected arm **CNY 4.46**): the binding
term is the pack budget, not the write form. Verdict `baselineReproduces = true`,
`writeFormRecovers = false`, `writeFormLosesBreadth = true`, `widerWindowRecovers = false`,
`smallerChunksRecover = false`, `budgetRecovers = true`, `budgetDoublesPrompt = true`,
**`dispatchRecommended = false`**: the write-form pair is not bought; the budget arm is priced
(CNY 4.46 against a fresh baseline arm ≈ CNY 6.63) before any request. Record
`eval/results/poc-longmemeval-write-shadow-r494.json`, registration
`prereg/R494-longmemeval-write-shadow.md`, fixture `eval/fixtures/longmemeval-write-shadow.json`
(per task and configuration: token-class counts, pack characters, hits, bullets, gold-visible flag;
no transcript text), zero calls, CNY 0.


**What does the budget arm actually cost? The cache regime, not the band, sets the bill (R495, zero-call).**
R494 priced the budget arm by scaling the baseline bill by the prompt ratio 2.0608 (arm CNY 4.46).
Recomposing the bill from the rate card corrects it: on the five committed runs of the same
14.8–15.5k-character window family, a `deepseek-flash` bill reproduces exactly from its
`(prompt - cached, cached, completion)` components at the detected band (4 off-peak, 1 peak), and
the cache-hit share spans **0.41%–86.34%** while the off-peak bills span **CNY 1.13–2.95** — a 2.6×
spread, wider than the band's own factor of two. Projecting the budget arm with cache hits held fixed,
its off-peak bill spans **CNY 3.21–5.24** (median 4.59); with cache hits scaling, CNY 1.42–5.07. R494's
CNY 4.46 sits inside that range (median 4.59) but does not cover the worst regime. The preset
`cortex-notes-window-stem-time-budget32k` is registered as the baseline with only `limit` 16 → 32 and
`maxChars` 16,000 → 32,000 changed, so the arm is dispatchable by name. The pair (budget arm + fresh
baseline, off-peak) is best CNY 4.29 / median 7.05 / worst 8.19, **CNY 4.10 per projected point**;
ceilings are **CNY 5.40** for the arm and **CNY 3.10** for the baseline, **CNY 8.50 for the pair**
(per-call worst bound 0.1038 / 0.0712, headroom 0.0562) — an off-peak budget that a peak dispatch
stops at the cost ceiling rather than completes. Verdict `billsReproduce = true`,
`cacheSwampsBand = true`, `specExecutable = true`, `r494WithinRange = true`, `r494CoversWorst = false`,
`ceilingCoversWorst = false`, **`dispatchRecommended = false`**: the pair is bought only after the
ceiling is confirmed. Record `eval/results/poc-longmemeval-budget-arm-r495.json`, registration
`prereg/R495-longmemeval-budget-arm.md`, zero calls, CNY 0.


**What are the two residual missing-fact classes made of? (R497, zero-call).** R493 left 42 `numeric`
tasks (22/42 correct) and 9 `unretGold` tasks (0/9) unexplained. A census over the committed R486
record, the R493 hash-only locus fixture and the R494 shadow fixture reads: **all 42 numeric tasks
have an answer-session marker visible in the pack**, and the missing number is a decoration twin of
a present numeric token in only **4/42** tasks (digits found under a different `$`/`%` form; 2/4
correct) — in the other **38/42 (90.48%)** the answer value never appears in the pack at all, and no
write-form configuration of R494 recovers more than **3/42** of them (numeric accuracy stays 20–23
of 42 across all eight arms, spread 7.14 pp). The class is not a missing-memory class: the gold
session is on the page and the answer is a derived number. For `unretGold`, all 9 tasks hit the
16-bullet retrieval cap, 4 have at least one other answer session visible (10/24 answer sessions
visible in total), and the doubled-budget configuration makes **6/9** leave the class (2 full, 4
truncated) while **3/9** stay unseen; all eight committed arms score 0/9. The 89/91 distinct
numeric gold tokens were recovered by bounded plain/`$`/`%` enumeration (0–200,000) without storing
token text. Verdict `numericSessionVisible`, `numericValueAbsent`, `numericDigitTwinMinority`,
`numericWriteFormBlind`, `numericArmStable`, `unretDepthRecoverable`, `unretDepthResidual`,
`unretZeroAllArms` all true, **`dispatchRecommended = false`**: compute-side errors on numeric
tasks are not a write-form lever, and the 9 gold-unseen tasks are half a retrieval-depth lever.
Record `eval/results/poc-longmemeval-residuals-r497.json`, registration
`prereg/R497-longmemeval-residuals.md`, fixture `eval/fixtures/longmemeval-residuals.json` (per task:
counts and booleans only, no token or session text), zero calls, CNY 0.


**Does the doubled pack budget pay for itself against a fresh baseline? (R496, paid pair, claimed).**
Pre-registered before either arm ran (`prereg/R496-longmemeval-budget-pair.md`), two fresh 500-task
LongMemEval-S arms were dispatched in the off-peak band through `memory-lanes.yml` (runs
52944151126 baseline, 52944174101 budget arm): baseline `cortex-notes-window-stem-time` answered
**396/500 = 79.2%** and the doubled pack budget arm `cortex-notes-window-stem-time-budget32k`
(`limit` 16 → 32, `maxChars` 16,000 → 32,000) answered **415/500 = 83.0%**. The paired table is 33
gains, 14 losses, net +19 tasks = **+3.8 pp** (95% CI +1.1322..+5.8936 pp), exact two-sided McNemar
**p = 0.007943**, discordance 0.094. Baseline drift from R486's 394/500 is +0.4 pp (limit 2.5); the
fresh baseline's class vector is 64 truncated / 9 unretGold / 26 unretOther / 5 computed / 42 numeric
/ 244 full, and the R493 class transition re-derived from the rendered packs is **12 `truncated` →
`full`** with **full net +20** (gates ≥6 and ≥5: mechanism confirmed). Cost CNY 1.0512 + 3.0233 =
**CNY 4.0745** against the CNY 8.50 pair ceiling, 1,999 calls, every turn billed off-peak, no
embedding. Record `eval/results/poc-longmemeval-budget-confirm-r496.json`, registration
`prereg/R496-longmemeval-budget-pair.md`, fixture `eval/fixtures/longmemeval-budget-confirm.json`.
All five gates pass and the registered rule **claims the budget arm**: the product default for this
lane moves to `cortex-notes-window-stem-time-budget32k`, and the board row quotes this fresh pair.


**What are the 85 errors of the claimed arm made of — and how much of the pair is a judge artifact? (R498, zero-call).**
`prereg/R498-longmemeval-error-audit.md` fixed seven gates before the record was built; the record
is `eval/results/poc-longmemeval-error-audit-r498.json` over the ten committed 500-task records
(the eight R493 arms plus the R496 pair) and the R493 locus fixture. Two findings:
- **The judge tail.** Every judge call ran the model with the endpoint's default thinking mode and a
  512-token completion allowance; on **49 of 5,000 arm-tasks** (plus 13 answer-unparsed items where
  the candidate never parsed) the reply arrived empty at exactly 512 completion tokens, so
  `parseJudgeVerdict` stored `unparsed` and the harness stored `correct: false`. Per arm it is 10,
  4, 6, 3, 5, 6, 3, 4, 1 and **7**; the claimed arm's **7/500 = 1.4%** is the largest share, so the
  stored 415/500 = 83.0% is a lower bound: with the tail resolved to `yes` it reads **422/500 =
  84.4%**. Ten-arm total 49/5,000 = 0.98%, all empty replies at the cap.
- **The harm ledger.** The same budget that gained 33 tasks lost 14: `harmRate` **14/396 = 3.54%**
  of baseline-correct tasks against `gainRate` **33/104 = 31.73%** of baseline-wrong tasks.
  Gains by type: multi-session 16, temporal-reasoning 8, knowledge-update 5, preference 4; losses
  by type: temporal-reasoning 4, preference 3, single-session-user 3, multi-session 2,
  knowledge-update 1, single-session-assistant 1. Losses by baseline class: `full` 5, `unscored`
  7, `truncated` 2; gains by baseline class: `full` 11, `numeric` 6, `truncated` 5, `unscored` 10,
  `unretGold` 1. **3 of the 14 losses are judge-tail items**, not answer errors.
- **Bounds and residual.** Resolving the pair's one baseline tail and seven treatment tails in
  every extreme direction leaves the delta in **+3.6 .. +5.2 pp** (recorded +3.8 pp), still
  positive. The claimed arm's 85 errors are 7 judge tail + 78 adjudicated: `full` 24, `unscored`
  28, `truncated` 18, `numeric` 12, `unretGold` 2, `unretOther` 1; the 7 tail items are 6
  single-session-preference and 1 single-session-assistant.
- **Verdict.** `tailExists`, `tailAtCap`, `tailMaterial`, `tailHarmedPair`, `harmSparse`,
  `deltaStaysPositive` and `repairRecommended` all true; `dispatchRecommended` false (no paid arm
  bought by R498). The next paid step is a re-judge of the tail items under a corrected judge
  allowance (thinking off or the 512-token cap raised by the thinking headroom), pre-registered as
  R499. Record `eval/results/poc-longmemeval-error-audit-r498.json`, registration
  `prereg/R498-longmemeval-error-audit.md`, fixture `eval/fixtures/longmemeval-error-audit.json`,
  zero calls, CNY 0.


**What repaired the judge tail — thinking off at 512 or cap headroom at 2048? (R499, CNY 0.15).**
`prereg/R499-judge-tail-repair.md` fixed two gates (tail resolution >= 80%, control agreement >= 90%)
before any paid call and re-judged the 49 judge-tail arm-tasks plus 20 deterministic controls (one
stored-yes and one stored-no non-tail item per arm, smallest task id) under both repair methods: A
`thinking-off-512` (same 512-token cap, provider disable switch) and B `thinking-on-2048` (default
thinking, 2048-token allowance). Every prompt was rebuilt from the full fixture and refused before
the first call unless its sha256 equalled the stored `judge.promptSha256`; the run cost **CNY 0.1483**
(138 calls, ceiling CNY 0.20 / 160 calls, all off-peak). **Method A resolved 49/49 tails** (45 yes,
4 no, 0 unparsed; controls 19/20, one flip `r391-window/01493427` stored no to yes) for **CNY 0.018**;
**method B resolved 48/49** (34 yes, 14 no, 1 still empty at its 2048 cap; controls 20/20) for **CNY
0.1303**. Both cleared both gates, so `prefer` is the cheaper A; `repairRecommended` true,
`dispatchRecommended` false. The repaired board under A: `r496-budget32k` **415 to 421 = 84.2%** (6 of
its 7 tails yes), `r496-window` 396 to 397 = 79.4%, the pair delta **+3.8 to +4.8 pp**; all ten arms
rise (r391 386 to 394, r394 396 to 400, r395 401 to 406, r397 394 to 397, r407 401 to 406, r410 394
to 400, r486-window 394 to 397, r486-polarity 393 to 397). Record
`eval/results/poc-judge-tail-repair-r499.json`, registration `prereg/R499-judge-tail-repair.md`,
workflow `.github/workflows/judge-repair.yml`, replay `pnpm eval:judge-tail-repair -- --check
--record poc-judge-tail-repair-r499`.


**Does the next rung of the pack-budget ladder pay? (R500, paid pair, claimed).**
`prereg/R500-longmemeval-budget48k-pair.md` registered the next rung before either arm ran and pinned
the judge to thinking off at the 512-token allowance (`MEMORY_LANE_JUDGE_THINKING`), so both arms
carry the repaired judge R499 measured. Two fresh 500-task arms in the off-peak band (runs
52968181473 baseline, 52968229839 treatment): the fresh `cortex-notes-window-stem-time-budget32k`
baseline answered **426/500 = 85.2%** and `cortex-notes-window-stem-time-budget48k` (`limit` 48,
`maxChars` 48,000) answered **440/500 = 88.0%**. Paired table 19 gains, 5 losses, net +14 tasks =
**+2.8 pp** (95% CI +0.9148..+3.9125 pp), exact two-sided McNemar **p = 0.006611**, discordance
0.048; baseline drift +1.0 pp from the R499 repaired board 421/500 (limit 2.5). Class transition
11 `truncated` → `full`, `full` net +14 (gates ≥5 and ≥5: mechanism confirmed; `truncated` 57 → 42,
`computed` 12 → 20, `numeric` 41 → 39, `unretOther` 14 → 9). Cost CNY 1.0253 + 2.9952 = **CNY
4.0205** (1,997 calls, every turn off-peak) against the CNY 9.40 pair ceiling, no embedding. Record
`eval/results/poc-longmemeval-budget-rung-r500.json`, fixture
`eval/fixtures/longmemeval-budget-rung-r500.json`, registration
`prereg/R500-longmemeval-budget48k-pair.md`. All five gates pass and the registered rule **claims
the 48k arm**: the product default for this lane moves to `cortex-notes-window-stem-time-budget48k`.

**Is any lever left at the claimed 48k rung? (R501, zero-call shadow).** No: every candidate lever
projects under the registered +1.5 pp paired-resolution gate. `prereg/R501-longmemeval-lever-shadow.md`
replays ten configurations over all 500 tasks against the committed 48k record (440/500 = 88.0%) in a
fresh in-memory cortex store, with no model and no embedder call. The shadow baseline reproduces the
committed record's task classes on **98 pp** (490/500, 10 mismatches): classes `44/2/9/20/38/277`
(`truncated/unretGold/unretOther/computed/numeric/full`), 46,326 mean pack characters, gold session at
the head 433 of 497 visible. The next rung `window-1600-64k` raises the mean pack to 61,854 characters
(**x1.3352**), recovers 8 of 44 `truncated` tasks to `full` (18.18%) and nets +9 `full` (classes
`33/2/7/25/37/286`) for **+0.58 pp** projected — at a projected pair price of CNY 5.03, well below the
resolution of a 500-task paired test. The depth-only probe (`limit` 64 at the same 48,000 characters)
changes no task class at all (x1.0006 prompt); the wider 3,200-character window loses 0.07 pp and one
`full`; the finer 800-character window gains 0.06 pp; the read-side polarity and validity treatments
move no token class, and the head policy pushes the gold session off the first bullet (gold-at-head
433 -> 100, mean dose 0.78 -> 2.59) while the validity annotation adds 2.49% characters. Record
`eval/results/poc-longmemeval-lever-shadow-r501.json`, fixture
`eval/fixtures/longmemeval-lever-shadow.json`, registration
`prereg/R501-longmemeval-lever-shadow.md`, replay `pnpm eval:longmemeval-lever-shadow -- --check
--record poc-longmemeval-lever-shadow-r501`. No paid arm is dispatched: the 64k rung stays unbought
and the next lever has to target the 38 of 60 remaining errors whose evidence is already in the pack
(`full` 19, `unscored` 19) or the numeric class (10), not more characters.


**What are the last 60 errors made of, and what did the 48k rung cost? (R502, zero-call ledger).** Every
one of the 60 misses of the claimed 48k arm is rebuilt from committed packs and falls into exactly one
mechanism: **comprehension 19** (every gold token in the pack, answer still wrong), **coverage 22**
(`truncated` 10, `numeric` 10, `unretGold` 2 — at least one gold token missing) and **excluded 19**
(the R493 unscored population: tokenless bare-number answers 10, abstention 6, preferences 3).
Multi-session and temporal-reasoning take 52 of the 60; the judge split is 53 deterministic misses,
6 deterministic-hit misses (all genuine wrong values such as an off-by-one count) and 1 unparseable
answer. The R500 pair's **5 losses** (against 19 gains, net +14) are **all class-preserving** — the
pack kept its coverage class and only the answer changed — and **2 of the 5 are abstention items**
(`c8090214_abs`, `gpt4_372c3eed_abs`): a larger pack turned a correct refusal into a wrong answer
(abstention harm share 0.40, above the 0.20 gate, `memoryOverturnsRefusal` true). Three mechanism
candidates were scored by their pre-registered target ceiling over the 500 tasks: `read-rehearsal`
(read-side, no extra call) targets 29 misses for a **5.8 pp** ceiling, `write-fact-index` (write-side
fact/time index, one extraction call per write unit) targets 22 for **4.4 pp**, and
`abstention-policy` (read-side refusal calibration, no extra call) targets 9 for **1.8 pp**; all three
clear the +1.5 pp ceiling and 8-miss segment gates and `read-rehearsal` is recommended for the next
pre-registration. Record `eval/results/poc-longmemeval-residual-ledger-r502.json`, fixture
`eval/fixtures/longmemeval-residual-ledger.json`, registration
`prereg/R502-longmemeval-residual-ledger.md`, replay `pnpm eval:longmemeval-residual-ledger -- --check
--record poc-longmemeval-residual-ledger-r502`. No paid arm is dispatched; every ceiling is a target
count, not a measured gain.

**What does a write-side fact index cost, and does any granularity fit the arm's ceiling? (R505, zero-call ledger, CNY 0).**
No: the full-population index costs CNY 306 to 374 per arm (input floor CNY 94 to 101), which is 16.44x
the CNY 6 arm ceiling at the cheapest granularity, `session` (23,854 calls over 256,230,205 characters,
CNY 98.6544; CNY 22.42 per accuracy point at the R502 4.4 pp ceiling). Every granularity reads the same
roughly 256 million characters of haystack text, so the price is the haystack, not the call count. The
targeted 22-task pilot from the R502 coverage misses does fit at `session` granularity: 1,006 calls,
11,238,011 characters, CNY 4.2775 against the CNY 6 pilot ceiling (the `turn` and `window` pilots cost
CNY 16.2086 and CNY 13.3726 because per-call instruction and output allowances dominate at fine units).
The record recommends only that pilot as R506 and dispatches nothing (`dispatchRecommended` false).
Fixture `eval/fixtures/longmemeval-write-index-r505.json`, record
`eval/results/poc-longmemeval-write-index-r505.json`, registration
`prereg/R505-longmemeval-write-index-feasibility.md`, replay
`pnpm eval:longmemeval-write-index-feasibility -- --check --record poc-longmemeval-write-index-r505`.

**Can a free pack-overlap signal find the 9 abstention and preference misses at 48k? (R507, zero-call ledger, CNY 0).**
No: over the 500 tasks of the claimed 48k arm the five free signals — `coverage`, `maxLine`,
`keyCoverage`, `support` and `packChars`, read only from the question and the rendered 48k pack — all
net at or below zero on the 9 pre-registered targets (6 `abstention` with unstated gold, 3
`single-session-preference` with preference gold where a refusal is not correct; 440 correct,
390 answerable, 50 tokenless, 30 abstention, 30 preference). Best is `coverage`: cutoff 6,000 bp fires
on one task and loses it (0 gains, net −1, projected −0.20 pp); `maxLine` cutoff 2,727 fires on two
for net −1; `support` cutoff 1 and `packChars` cutoff 7,615 each fire on one for net −1;
`keyCoverage` cutoff 0 fires on four correct tasks first for net −4. The 9 targets share vocabulary
with their 48,000-character packs as well as the 440 correct tasks do, so an overlap cutoff cannot
separate an unstated answer from a stated one; the 8-recovery (+1.6 pp) gate is untouched,
`cleared` false and `dispatchRecommended` false. The candidate `abstention-policy` retires at zero
calls; the only unmeasured lever on these 9 misses is a paid read-side self-check, which needs its
own registration. Record `eval/results/poc-longmemeval-abstention-signals-r507.json`, fixture
`eval/fixtures/longmemeval-abstention-signals-r507.json`, registration
`prereg/R507-longmemeval-abstention-signals.md`, replay
`pnpm eval:longmemeval-abstention-signals -- --check --record poc-longmemeval-abstention-signals-r507`.

**What does the committed arm family already solve, and what is its floor? (R509, zero-call ledger, CNY 0).**
Over the 14 committed 500-task LongMemEval-S records (one model, one judge, identical generation caps,
different read forms and pack budgets) the family oracle — the per-task maximum — is 456/500 = 91.2 pp:
44 tasks (8.8 pp) are solved by no arm at all, and only 16 of the claimed 48k arm's 60 misses are
solved by a sibling arm. The structural floor is concentrated in `full` 13, `unscored` 11 and
`truncated` 10 (`numeric` 8, `unretGold` 2); the flippable slice in `unscored` 8, `full` 6 and
`numeric` 2. The claimed arm is the strongest single arm (440/500 = 88.0 pp, 3 unique hits); 146 tasks
are solved by all 14 arms and 206 by 13. The oracle is a per-task ceiling, not an arm, so
`dispatchRecommended` is false: read-form selection alone cannot reach 95 pp and leaves 8.8 pp
unreachable, which is why the next levers must change what is written or how a task is decided
(R506, R508). Record `eval/results/poc-longmemeval-consensus-floor-r509.json`, fixture
`eval/fixtures/longmemeval-consensus-floor.json`, registration
`prereg/R509-longmemeval-consensus-floor.md`, replay
`pnpm eval:longmemeval-consensus-floor -- --check --record poc-longmemeval-consensus-floor-r509`.

**How much of each R502 candidate still has targets above the family floor? (R510, zero-call ledger, CNY 0).**
Re-applying the three R502 target predicates to the R509 family fixture splits every candidate's
ceiling into a structural part (solved by no arm) and a flippable part (a sibling read form already
solves it). `read-rehearsal` carries 20 structural of 29 targets (4.00 pp incremental over the 91.20
pp family oracle, 9 flippable); `write-fact-index` 20 structural of 22 (4.00 pp incremental, 2
flippable); `abstention-policy` only **4 structural of 9** (0.80 pp incremental, 5 flippable) and so
fails the 8-structural-target gate — even a perfect R508 self-check could add at most 0.80 pp over the
family oracle. `dispatchRecommended` false. Record
`eval/results/poc-longmemeval-floor-overlap-r510.json`, registration
`prereg/R510-longmemeval-floor-overlap.md`, replay
`pnpm eval:longmemeval-floor-overlap -- --check --record poc-longmemeval-floor-overlap-r510`.

**How much does an identical re-run of one 500-task arm disagree with itself? (R511, zero-call ledger, CNY 0).**
Seven committed LongMemEval-S records carry three arms twice (window `394`/`396`, budget32k
`415`/`426`, polarity `401`/`393`) and the two claimed ladder rungs. Prompt hashes match on 500/500,
500/500 and 486/500 tasks, so where they match the context was byte-identical. Two draws of one arm
disagree on **20 to 23 of 500 tasks** (4.00 to 4.60 pp) while the net drift of the same pair stays
within **11 tasks (2.20 pp)**: the lane's replicate band, and wide enough that a naive p<0.05 bar can
be met by nondeterminism alone (p 0.0347 on the budget32k replicate). Both claimed rungs (+19 and +14
tasks) sit outside the band; the 8-task R508 self-check gate sits inside it and the 16-task R509
flippable pool sits inside the 20–23 task discordance, so neither is separable from single-draw
nondeterminism without a replicate. Identical prompts cost CNY 3.0233/1.0253 (budget32k) and
2.1665/1.0512 (window): the prefix cache, not the arm, sets the bill. `dispatchRecommended` false.
Record `eval/results/poc-longmemeval-replicate-noise-r511.json`, fixture
`eval/fixtures/longmemeval-replicate-noise.json`, registration
`prereg/R511-longmemeval-replicate-noise.md`, replay
`pnpm eval:longmemeval-replicate-noise -- --check --record poc-longmemeval-replicate-noise-r511`.

**What did the three paid runs return? (R513, zero-call readback of R506, R508 and R512, CNY 5.5621 spent).**
`eval/results/poc-longmemeval-extract-pilot-r506.json` and
`eval/results/poc-longmemeval-selfcheck-r508.json` replay byte for byte from their stored replies
and the R512 second draw replays through the four-pair replicate ledger. **R508 retires**: on the 60
`abstention`/`preference` tasks the self-check answered `no` 57 times; on the 30 `abstention` tasks
that was right on all 30 (the 6 abstention targets recovered, 0 controls lost), on the 30
`preference` tasks it lost 25 of 27 controls and left all 3 preference targets wrong — recovered 6,
lost 25, net -19 (-3.8 pp projected), against the 8-task gate, at CNY 0.7402 / 123 calls.
**R506 proceeds**: on the 22 coverage misses the session-level fact index (1,006 extraction calls,
5,837 notes) recovered **8 of 22** — `truncated` 3/10, `numeric` 5/10, `unretGold` 0/2 — meeting the
8-recovery gate exactly (+1.6 pp projected), at CNY 3.6850 / 1,050 calls, with zero parse failures;
the prereg's own prediction (fewer than 8) is refuted and the outcome is `proceed`, which authorises
a priced, pre-registered design of an in-budget full-split treatment but claims no split accuracy.
**R512 replicates the claimed arm**: 439/500 = 87.8% on second draw against 440/500 = 88.0%, prompt
hashes 500/500, 17 discordant (3.40 pp), net -1, exact sign test p 1.0, for CNY 1.1369 (5,202,625 of
5,392,548 prompt tokens served by the prefix cache); the four-pair band stays **11 tasks (2.20 pp)**,
max discordance 23, so the lane default reproduces within one task. Record
`eval/results/poc-longmemeval-replicate-noise-r513.json`, fixture
`eval/fixtures/longmemeval-replicate-noise-r513.json`, replay
`pnpm eval:longmemeval-48k-replicate -- --check --record poc-longmemeval-replicate-noise-r513`.

**Can a selective write-side fact index fit the arm ceiling and still clear the recovery gate? (R514, zero-call ledger, CNY 0).**
R505 priced the unselective session index at CNY 98.6544; R506 showed one extraction call per
session recovers 8 of the 22 coverage misses for CNY 3.6142 (1,006 calls, unit CNY 0.003593). R514
ranks every task's sessions lexically against its question and prices the top k for k = 1 to 5 on
all 500 tasks: k = 1 costs CNY 2.4514 and k = 2 CNY 4.9241 against the CNY 6 ceiling, k = 3 costs
CNY 7.4266. The best affordable k covers **6 of the 8 recoveries (1.20 pp)** — the table never passes
7 (k = 4-5) and reaches 8 only at **k = 30 (15,000 calls, anchor CNY 53.8950)** because a numeric
recovery ranks 30th. Recall is weak too: answer-session recall is 73.4% at k = 1 and 81.8% at
k = 2. The ingest-side selector keeps every session over the 1,600-character window — 22,933 of
23,854 sessions (96.1%) for CNY 94.2366 (15.7x the ceiling). `outcome` retire,
`dispatchRecommended` false. Record `eval/results/poc-longmemeval-selective-index-r514.json`,
fixture `eval/fixtures/longmemeval-selective-index-r514.json`, registration
`prereg/R514-longmemeval-selective-index.md`, replay
`pnpm eval:longmemeval-selective-index -- --check --record poc-longmemeval-selective-index-r514`.

**Are the 19 comprehension misses a position, a size, or a reader failure? (R515, zero-call ledger, CNY 0).**
R502 left 19 of the 60 misses in the comprehension branch — every gold token present, answer still
wrong — and neither R506 nor R514 can reach them from the write side. R515 measures their packs: the
gold bullet is **bullet 1 for 15 of 19 (78.95%)** and in the top two for 15, while every pack holds
**46,011 to 47,909 characters** (median 47,429; 16 to 43 bullets, median 33), so placement and pack
size do not explain them. All 51 content tokens of the 19 official answers are present in their
packs, but only **10 of 19 answers (52.63%) occur verbatim**, and **5 replies (26.32%) refuse** even
though the evidence is present. **16 of 19 remain misses in the R512 replicate.** All six registered
gates hold (`readerCeiling` true): the next lever is `reader-reasoning` (stronger answer model or
decomposed arithmetic), not retrieval, and `dispatchRecommended` is false. Record
`eval/results/poc-longmemeval-comprehension-anatomy-r515.json`, fixture
`eval/fixtures/longmemeval-comprehension-anatomy-r515.json`, registration
`prereg/R515-longmemeval-comprehension-anatomy.md`, replay
`pnpm eval:longmemeval-comprehension-anatomy -- --check --record poc-longmemeval-comprehension-anatomy-r515`.

**Which reader-side candidate fits the CNY 6 arm ceiling? (R516, zero-call pricing, CNY 0).**
Three reader-side candidates are priced from the measured per-task token flow of the 500 answer calls
and 499 judge calls in the claimed 48k record, against the recomputed baseline of CNY 2.9955 (the
record reported 2.9952, a 0.0003 rounding difference). A **stronger reader** (`deepseek-v4-pro` on the
same token flow) totals **CNY 12.1411** (4.05x baseline, CNY 27.9377 without prefix cache) and is
priced out. A **second full read** on flash totals **CNY 6.1784** (2.06x) and is priced out as well as
already refuted by R503 and R508. **Decompose-then-answer** — a bounded 384-token plan over the pack,
then a 504-token prompt (120 instruction + 384 plan) answered in at most 512 tokens without re-reading
— totals **CNY 4.3917** (1.47x baseline, +CNY 1.3962, CNY 0.8726 per accuracy point at the 8-task
gate), the only candidate that fits the ceiling, with CNY 1.6083 of headroom. The gate projection is
448/500 = 89.6% and the full-19 comprehension ceiling 459/500 = 91.8%; `outcome` is `proceed`,
`recommended` is `decompose-then-answer`, and `dispatchRecommended` is false. Record
`eval/results/poc-longmemeval-reader-pricing-r516.json`, fixture
`eval/fixtures/longmemeval-reader-pricing-r516.json`, registration
`prereg/R516-longmemeval-reader-pricing.md`, replay
`pnpm eval:longmemeval-reader-pricing -- --check --record poc-longmemeval-reader-pricing-r516`.

**Where do the 193 extracted notes go between extraction and the rendered pack? (R521, zero calls, CNY 0).**
Every stage is counted and nothing is inferred. Rebuilding the 22 paid packs locally through the
probe's own `packOfNotes` pipeline reproduces the committed pack ids and text on **22 of 22**
tasks, so the funnel describes the run that happened: **193 extracted -> 193 admitted -> 49
candidates -> 49 hits -> 49 rendered**. cortex's value gate withholds **0** notes (every note
carries 0.6851 against the 0.5 threshold), the top-48 cut and the 48,000-character budget drop
**0**, and the whole loss sits at candidacy: **144 of 193 notes (74.6%) share no Porter-stemmed
token with their question**, so the stemmed lexical read gate never sees them. The 7 empty packs
split **6 selector misses / 1 gold-read-no-bridge** — on six the extracted top-1 session is not a
gold session, and on `gpt4_d6585ce9` a gold session was read yet its notes (a Billie Eilish
concert with their sister) share zero stemmed tokens with "Who did I go with to the music event
last Saturday?". Answer-token visibility is **4 of 22 in notes and 4 of 22 in the pack**, so
rendering loses **0** answer-bearing note sets; the registered prediction of 5 was off by one
because the registered instrument counts surface content tokens and the fifth task matched only
through a stemmed `pounds`/`pound` collision on an unrelated price. Outcome
**`candidacy-bound`**: the next lever is the read gate, and no paid arm is authorised. Record
`eval/results/poc-longmemeval-read-loss-anatomy-r521.json`, fixture
`eval/fixtures/longmemeval-read-loss-anatomy-r521.json`, registration
`prereg/R521-longmemeval-read-loss-anatomy.md`, replay
`pnpm eval:longmemeval-read-loss-anatomy -- --check --record poc-longmemeval-read-loss-anatomy-r521`.

**If the read gate is relaxed, does any answer become visible? (R522, zero calls, CNY 0).**
All four candidate policies are simulated over the same 193 notes and every one leaves
answer-token visibility at **4 of 22**. P0 reproduces R521 row for row (49 candidates, 49 hits,
49 rendered, 7 empty packs); **P1-all-notes renders all 193 notes into 0 empty packs** and still
reports 4; P2 (content-token 3-gram Jaccard >= 0.05) finds 47 candidates and P3 (question-cue stem
expansion) finds 66, both still at 4. Above the notes, the answer token is present in the selected
session statement on **9 of 22** tasks but in the notes on only **4 of 22**, so the stage table
reads **session 9 -> notes 4 -> pack(all notes) 4**. Outcome **`write-bound`**: the read gate is
retired as a lever and no paid read-gate arm is authorised; the next lever is what the extraction
note took from the session. The registered magnitude predictions for P2 and P3 (60-90 and 70-110
candidates) were refuted at 47 and 66. Record
`eval/results/poc-longmemeval-read-gate-relaxation-r522.json`, fixture
`eval/fixtures/longmemeval-read-gate-relaxation-r522.json`, registration
`prereg/R522-longmemeval-read-gate-relaxation.md`, replay
`pnpm eval:longmemeval-read-gate-relaxation -- --check --record poc-longmemeval-read-gate-relaxation-r522`.

**If every gold evidence session is fed, does the 22-task miss survive? (R523, paid probe, CNY 0.1303 spent).**
Yes: **8 of 22 recovered** (truncated 3/10, numeric 5/10, unretGold 0/2), the registered gate. The
22 targets name **69 gold sessions** (21 of 22 need two or more; histogram 1/9/3/4/5 over 1..5
sessions), so R520's single-session harness could cover one task at most. Given all of them, the
unchanged extraction contract writes 579 notes, the answer token reaches the notes on **13 of 22**
(the exact ceiling of the released split), the shipped read gate renders 191 of 579 notes (33.0%),
keeps tokens in 8 of 22 packs and empties 2 (both `unretGold`). Five of the eight recoveries carry
no answer token at all (`43`, `33`, `99`, `$720`, `$185` are sums the reader computes from the
notes), so the surface instrument and the recovery disagree. `answerInNotes = 13` and
`answerInPack = 8` refute the registered 6-10 notes and notes-minus-one pack predictions upward,
while the registered ceiling of 13 is reached. R514's lexical rank covers 10 of 69 gold sessions
at top-1 and 30 at top-5, and only 1 of the 8 recovered tasks has all its gold sessions inside
top-5, so oracle breadth is not buyable by feeding the top-5 of the current selector. Outcome
**`breadth-confirmed`**: the write contract, pack and judge work when the evidence is present;
R524 prices a deployable selector at a registered ceiling. Record
`eval/results/poc-longmemeval-oracle-breadth-r523.json`, fixture
`eval/fixtures/longmemeval-oracle-breadth-r523.json`, registration
`prereg/R523-longmemeval-oracle-breadth-pilot.md`, replay
`pnpm eval:longmemeval-oracle-breadth-pilot -- --check --record poc-longmemeval-oracle-breadth-r523`.

**Can a query-side rewrite lift the gold evidence sessions into an affordable selector? (R524, paid probe, CNY 0.0086 spent).**
Yes, and it clears the registered gate. One `deepseek-flash` call per target rewrote the question
into search terms (22 calls, 465 terms, mean 21.1; **210 of them — mean 9.5 per task — literally
occur in a gold session**), then the same deterministic ranker scored the same haystack under
three conditions. The control reproduces R523's committed `goldRanks` on all 22 targets
(`goldAtK` k=1/2/3/5/8/10 = 10/19/22/30/41/43; top-5 fully covers 4 tasks and 1 of the 8 R523
recoveries). The registered `idf` condition (question tokens union terms, weighted
`1 + ln((N+1)/(df+1))`) raises `goldAtK` to **19/36/46/61/65/65**, fully covers **15 of 22** tasks
at top-5 and **6 of 8** recovered tasks (top-10: 18 and 7); the unweighted `count` condition reads
16 and 6 at top-5, so rarity weighting is not the active ingredient. The gate was 10 tasks and 5
recoveries; outcome **`expansion-viable`**. Six tasks the lexical selector buried at rank 16–39
enter the top-5 (`0977f2af` 32,12 → 1,2; `gpt4_1e4a8aec` 19,39 → 2,1; `gpt4_f2262a51` 31,32,34 →
1,5,2), and the one target whose category answer the model never guessed (`gpt4_8279ba03`, "a
smoker", 33 → 20) bounds the mechanism: the rewrite guesses vocabulary, it does not know the fact.
22 calls, CNY 0.0086 against the 30-call / CNY 0.05 ceiling, off-peak, 0 cached prompt tokens.
Outcome **`expansion-viable`**: R525 prices the 500-task top-k arm around this selector. Record
`eval/results/poc-longmemeval-query-expansion-r524.json`, registration
`prereg/R524-longmemeval-query-expansion-pilot.md`, replay
`pnpm eval:longmemeval-query-expansion -- --check --record poc-longmemeval-query-expansion-r524 --full <release>`.

**Is the R526 loss a ranking failure, write-side compression, or can select-only verbatim evidence recover it? (R527, zero-call anatomy, CNY 0).**
No paid arm: both write-side exits of the top-2 branch fail their registered gates on committed
data. The 150 paired losses split into selection-miss 23, write-dropped 56 (answer tokens in the
selected raw sessions and absent from the notes pack), no-raw-token 29 and reader-miss 42; among
the 127 gold-selected losses, 33 are assistant-only, 5 user-only, 60 both and 29 neither. The
notes pack keeps 2.17% of the selected raw characters (mean 624.73 against 28,851.72); the
baseline R500 pack averages 46,262.65 and a real offline verbatim select-only replay (top-2
sessions through cortex window-1600 ingestion and the claimed 48k read side) averages 23,643.97
(81.95%) but covers **227** full-token tasks against the baseline's **282** (net -55; on the 440
baseline-correct tasks 126 lose and 4 gain coverage), failing the registered +8 net gate. The
top-2 branch oracle is **470/500** (30 tasks unfixable with the gold session unselected) and the
assistant-preserving extraction ceiling is **419** against the 448 claim gate (gap 29). Outcome
**`retire-both`**; the shadowed verbatim arm priced 1,500 calls and CNY 4.0441 at the upper
bound and was not bought. Record `eval/results/poc-longmemeval-rewrite-anatomy-r527.json`,
fixture `eval/fixtures/longmemeval-rewrite-anatomy-r527.json`, registration
`prereg/R527-longmemeval-rewrite-anatomy.md`, replay
`pnpm eval:longmemeval-rewrite-anatomy -- --check --record poc-longmemeval-rewrite-anatomy-r527`.

**Does extracting the top two rewrite-selected sessions beat the claimed 48k arm on the 500-task split? (R526, paid paired arm, CNY 2.5193 spent).**
No: compressing the selected sessions into cortex notes loses 27.6 pp. Each of the 500 tasks spends
one rewrite call (the R524 prompt), the idf ranking's top two sessions, one extraction call per
session writing dated notes into a fresh cortex store (the R506 prompt), the unchanged claimed 48k
read side (stemming, 48 hits, 48,000 characters, memory-only pack, plain answer) and the ported
official judge: 2,500 calls, all off-peak, CNY 2.5193 against the CNY 9.00 ceiling (77.2% of prompt
tokens cached). Accuracy is **302/500 = 60.4%** against the staged R500 48k record's 440/500 =
88.0%: 12 gains and 150 losses, net -138, delta **-27.6 pp**, exact McNemar p 0, 95% CI
-29.62..-24.30 pp; outcome **`retire`**. The selector instrument on the same run reads `ansRecall`
459/500 and `tokRecall` 349, covering 20 of the 22 R514 coverage misses and all 8 recoveries; all
500 rewrite term lists parse (10,268 terms, mean 20.5), the 1,000 extractions write 8,453 notes
(mean 16.9; 22 empty, 2.2%) and the rendered packs average 625 characters. The 12 gains are
multi-session 7 and temporal-reasoning 5; the 150 losses span all six types (single-session-assistant
44, multi-session 42, temporal-reasoning 34, knowledge-update 12, single-session-preference 9,
single-session-user 9). P3 is refuted on the low side (CNY 2.52 below the predicted 3.00) and P5 is
refuted (single-session-assistant is the largest loss type). A first dispatch's per-call usage
double-counted concurrent completions in a shared-accumulator difference; the module now bills each
reply's own usage and the arm was re-dispatched unchanged under an amendment written before the
re-run. Record `eval/results/poc-longmemeval-rewrite-arm-r526.json`, registration
`prereg/R526-longmemeval-rewrite-arm.md`, replay
`pnpm eval:longmemeval-rewrite-arm -- --check --record poc-longmemeval-rewrite-arm-r526 --full <release>`.

**Does the R524 rewrite selector fit the CNY 6 arm ceiling on the 500-task split? (R525, paid pricing run, CNY 0.1973 spent).**
Yes, and it covers all eight recoveries at top-2. One `deepseek-flash` rewrite call per released
task (500 calls, CNY 0.1973, USD 0.0274, off-peak; mean 128.2 prompt and 59.3 completion tokens)
produced 10,268 search terms (mean 20.5 per task, min 9, max 24; 500 of 500 tasks at 8 or more,
499 at 10 or more). The R514 lexical control reproduces all 500 committed fixture rows (base
`ansRecall` 367/409/428/454 at top-1/2/3/5); the idf-weighted ranking lifts `ansRecall` to
**422/471/481/492** and covers **7 of 8** recoveries at top-1 and **8 of 8** at top-2 and beyond
(`gateK` = 2; the one straggler is `e3038f8c`, answer session at rank 2). The 22 coverage misses
move from 14 answered inside the lexical top-5 to **19 inside the rewrite top-1** and 21 inside
top-2. Priced at the R505 planning constants, top-1 totals **CNY 2.6628** and top-2 **CNY 5.1727**
against the CNY 6 arm ceiling (top-3 7.7265 and top-5 12.7616 do not fit); the anchor price at the
R506 unit is 1.9938/3.7903/5.5868/9.1798. Outcome **`selector-dispatch`**: R526 buys the 500-task
paired accuracy arm at top-2. The first build checked only the first affordable row against the
gate and read `selector-revise`; the registered rule is existential over k, so the module was
corrected to pick the affordable row that covers the most recoveries and the record was rebuilt
from its stored replies with zero new calls (every item, grid cell and total byte-identical).
Record `eval/results/poc-longmemeval-rewrite-selector-r525.json`, registration
`prereg/R525-longmemeval-rewrite-selector.md`, replay
`pnpm eval:longmemeval-rewrite-selector -- --check --record poc-longmemeval-rewrite-selector-r525 --full <release>`.

**Can the excluded 19 be rescued, and does the affordable k=1 selector work? (R520, two arms, CNY 0.0511 spent).**
Both answers are no. Arm A anatomises the last unmeasured miss pool with zero calls: the 19
excluded tasks split into 10 tokenless, 6 false-premise abstention and 3 single-session preference
questions (3.8 pp ceiling on a different scoring contract), and **18 of 19 replies are fluent
answers rather than refusals** (1 refusal, 2 judge-only wrong, 15,054 completion tokens, 46,992
mean pack characters). With R507's best deployable free signal netting -1 on the 500-task split,
the excluded branch is `retire` with no paid arm. Arm B buys R514's query-time lexical top-1
selector on the same 22 coverage misses R506 bought (66 calls, off-peak, CNY 0.0511 against a
CNY 0.5 ceiling): **0 of 8 R506 recoveries realised**, against R514's 6/8 covered upper bound, with
**7 of 22 rendered notes packs empty (31.8%)**, discarding 55 of the 193 extracted notes. Coverage of a gold session is
therefore not sufficient for a write-side index to recover the answer; the selective branch is
`no-go` and no 500-task purchase is authorised. Records
`eval/results/poc-longmemeval-excluded-anatomy-r520.json` and
`eval/results/poc-longmemeval-selective-probe-r520.json`, fixture
`eval/fixtures/longmemeval-selective-probe-r520.json`, registration
`prereg/R520-longmemeval-excluded-and-selective-probe.md`, replays
`pnpm eval:longmemeval-excluded-anatomy -- --check --record poc-longmemeval-excluded-anatomy-r520`
and `pnpm eval:longmemeval-selective-probe -- --check --record poc-longmemeval-selective-probe-r520`.

**Can a shared fact index be cheap enough, or reach 94.0%? (R519, zero calls, CNY 0).**
No to both. The census of all 500 LongMemEval-S haystacks through the lane's own session chunker
finds **23,854 session statements, all 23,854 exact-distinct**: the statement carries its
`[date] (session)` prefix, so exact sharing saves **zero** of the 1,006-call-style extractions.
Stripping that prefix (content identity) collapses the corpus to **19,540 contents** (18.1%
saving), and the calibrated bill — the 1,006 R506 extraction calls joined 1,006 of 1,006 by
prompt sha256, prompt tokens linear in statement characters (slope 0.221415, R2 0.9645, rmse
216.4 tokens) — still prices the full shared index at **CNY 68.3774**, **11.40x** the CNY 6 arm
ceiling and **22.83x** the CNY 2.9952 baseline; the unshared index is CNY 83.2487. Reach fails
too: R506 recovered **8 of 22** coverage misses, capping the split at **448/500 = 89.6%**, and
even all 22 recovered reads 462/500 = 92.4%, **4.4 pp** below the 94.0% self-reported reference.
The only bill inside the ceiling is the oracle-targeted R506 one (CNY 3.6142 on the 22 known
misses). The notes pack also carries **2,266 characters against 30,892** on the same tasks
(13.6x smaller), so the harm term on the 440 correct tasks is unmeasured and flagged. Outcome
**`retire`**. Record `eval/results/poc-longmemeval-shared-index-ledger-r519.json`, fixture
`eval/fixtures/longmemeval-shared-index-ledger-r519.json`, registration
`prereg/R519-longmemeval-shared-index-ledger.md`, replay
`pnpm eval:longmemeval-shared-index-ledger -- --check --record poc-longmemeval-shared-index-ledger-r519`.

**Does a stronger reader recover the comprehension misses? (R518, paid probe, CNY 1.0505 spent).**
No, and the CNY 13 ceiling would not have bought the full split either. The pilot ran off-peak
(dispatched 12:11:57Z, run 53136671288, success 12:14:14Z) with the 19 comprehension misses first and
every answer prompt verified byte-identical to R500 by sha256 (20 of 20 in the run; 500 of 500 in
the offline preflight). `deepseek-v4-pro` recovered **4 of 19** against the 8-recovery gate of
+1.6 pp, so the outcome is **`probe-dead`**: even with no losses anywhere else a net of 4 is the
ceiling. The run also refuted the R516 price: after 20 tasks the bill was **CNY 1.0505** (40 calls:
20 answers + 20 judges; 220,392 prompt tokens of which **384 cached, all in judge calls** — the
answer prompts drew **0 of 216,082**), so the **projected 500-task cost is CNY 26.2625**, **2.02x**
the CNY 13 ceiling and **8.77x** the CNY 2.9952 baseline; the projection fuse stopped the run with
One confound is disclosed with the arithmetic: R500 sent no thinking field (the provider default is on, which is why flash's 19 replies averaged 281 characters but 990.1 completion tokens) while R518 sent thinking disabled (263 characters, 69.8 tokens), so the run compares `pro (thinking off)` against `flash (thinking on by default)`; the cost finding is unaffected (0% cache, 97.4% of the bill is the prompt), and `pro (thinking on)` remains an untested variant priced at 28.5 to 32.8 CNY per 500 tasks. `stop = projection-ceiling` rather than spending 13 on a half-split. The reader branch is now closed
at **CNY 1.0505**: model, prompt rewrite (R503/R508) and two-pass decomposition (R517) are each
refuted, so the next lever has to be the write side or the pack. Record
`eval/results/poc-longmemeval-strong-reader-r518.json`, registration
`prereg/R518-longmemeval-strong-reader-pilot.md`, replay
`pnpm eval:longmemeval-strong-reader-pilot -- --check --record poc-longmemeval-strong-reader-r518 --fixture <dir holding longmemeval-full.json>`.

**Does the priced decompose-then-answer reader pay on the full split? (R517, paid pilot, CNY 5.9033 spent).**
No. The pilot ran off-peak (dispatched 10:00:35Z, success 10:28:49Z) and the CNY 6 ceiling stopped it
after **443 of 500 tasks** at **CNY 5.9033** (1,304 calls: 443 plans, 443 answers, 418 judges).
Against the R500 baseline it **recovered 5 and lost 36, net -31** (368/443 = 73.60% against 399/443 =
79.80%, **-6.20 pp**); even on the 418 answered that parsed, net is **-11** (5 recovered, 16 lost).
**25 of 443 answers came back empty at the 512-token cap** (36 hit the cap at all, 30 of 443 plans hit
the 384 cap, no plan was empty), so `parseGuard` is false. Gates: `ceilingRespected` true,
`planComplete` false, `judgeComplete` true, `promptsHashed` true, `targetsMatched` false; `outcome`
`incomplete`. The priced CNY 4.3917 for 500 tasks (0.008783 per task) is refuted too: the run spent
**0.013326 per task**, **6.663 projected to 500** and **2.22x** the CNY 2.9952 baseline, because the
plan prompt's new instruction prefix drew **0 cached tokens** of 4,709,022 prompt tokens while the R500
answer prompt drew 64.97% cached; the plan call alone took 91.8% of the bill. Record
`eval/results/poc-longmemeval-decompose-r517.json`, registration
`prereg/R517-longmemeval-decompose-pilot.md`, replay
`pnpm eval:longmemeval-decompose-pilot -- --check --record poc-longmemeval-decompose-r517 --fixture <dir holding longmemeval-full.json>`.

**Does a smaller write unit at the same 48k budget recover the truncated facts? (R504, zero-call shadow, CNY 0).**
No: at the unchanged 48,000-character budget the unit-budget family saturates. Replaying ingestion,
lexical search and pack rendering for six configurations over the 500 released tasks, the claimed
1,600-character window at a 96-hit limit is **identical** to the baseline (class vector
44/2/9/20/38/277; 48 notes already fill the budget), and the finer windows with a proportionally deeper
hit list (800/96, 400/192, 200/384) all collapse to the same vector 42/2/8/22/39/277, a projected
**+0.06 pp** against the committed 48k record's class accuracies, with 3 to 4 of 44 `truncated` tasks
recovered and **net `full` at 0** (one `full` task traded for each recovery). The coarse control
(3,200 characters, 24 hits) is worse: projected -0.07 pp, net `full` -1. The shadow baseline agrees with
the committed 48k record on **98 pp** of tasks (10 mismatches), every projected delta sits under the
+1.5 pp gate, no paid arm is dispatched, and the next candidate on this lane is the write-side fact
index that pays one extraction call per write unit (R502 ceiling 4.4 pp). Record
`eval/results/poc-longmemeval-unit-budget-shadow-r504.json`, fixture
`eval/fixtures/longmemeval-unit-budget-shadow-r504.json`, registration
`prereg/R504-longmemeval-unit-budget-shadow.md`, replay
`pnpm eval:longmemeval-unit-budget-shadow -- --check --record poc-longmemeval-unit-budget-shadow-r504`.

**Does the Chain-of-Note rehearsal repair the read-side misses at 48k? (R503, paid pair, CNY 2.7842).** No: it
**hurts** — the rehearsal arm answered **423/500 = 84.6%** against **440/500 = 88.0%** for the claimed 48k
record staged as the baseline, **7 gains against 24 losses**, net **-17 tasks = -3.4 pp**, exact two-sided
McNemar **p = 0.003327** (95% CI -4.7870..-1.2633 pp). The rehearsal added a dated evidence list and a
final `Answer:` line to the answer prompt (the LongMemEval paper's Chain-of-Note reading strategy, Figure
13) and changed no pack byte: the R493 class vector is identical on both arms (truncated 42, unretGold 2,
unretOther 9, computed 20, numeric 39, full 278, unscored 110). Three costs are visible in the record:
the scratchpad tripled completion tokens (mean 1,125 against 375), **17 replies hit the 4,096-token
allowance and 13 of them came back empty** (parse failures 13 against 1 for the baseline), and the losses
spread over multi-session 9, single-session-preference 6, knowledge-update 5, temporal-reasoning 3 and
single-session-user 1; no loss carries the same text as the baseline reply, so the drop is a change of
answer rather than a parsing artefact. The refusal guard held (30 abstention tasks: 24 correct on both
arms, 3 gained and 3 lost) and the bill held (CNY 2.7842 / 987 calls against the CNY 6.00 / 1,100 ceiling;
pair CNY 5.7794 / 1,986 calls). The registered rule records an **answer-allowance finding** (parse
failures above the limit of 10) with **no claim**; the 48k arm stays the default, the rehearsal is retired,
and the next paid candidate is the write-side fact index. Record
`eval/results/poc-longmemeval-rehearsal-pair-r503.json`, fixture
`eval/fixtures/longmemeval-rehearsal-pair-r503.json`, dispatch record
`eval/results/poc-memory-lane-full-lme-window-rehearsal-r503.json`, registration
`prereg/R503-longmemeval-rehearsal-pair.md`, replay `pnpm eval:longmemeval-rehearsal-pair -- --check
--record poc-longmemeval-rehearsal-pair-r503`.

**Does raw experience do as well as the distilled rules? (R430).** Almost: **125/134 = 93.28% vs 69/134 = 51.49%** (`retrieved@k1+kind+anyline` against `none@anyline`, paired **+41.79pp [+32.09, +51.49], p = 0.0**, MDE 16.73pp, discordant 60/4, engagement 92.54%, harm 3.23%). The bank is **69 winning transcripts** from a fresh 140-game `valid_seen` pass (69/140 won, 221,033 characters raw, mean 3,203), one retrieved per game by task kind and lexical anchor (mean pack 3,646 characters). Per-game cost fell 42% ($0.0078 against $0.0136) because the retrieved example shortens the episode (17-21 mean steps against 36) — but the episodic bank is **7 games behind the four-rule distilled bank's 132/134** (cross-dispatch: this pass won 69 where the earlier one won 76). Whole round $0.7057 = **CNY 5.0813** (ceiling CNY 12, all off-peak). All four registered predictions confirmed. The reading is `eval/results/history/alfworld-r430-reading.json`; the bank is `banks/bank-experience-51799345180.json`; the matrix row is `alfworld/retrieved-k1+kind+anyline-vs-none-anyline` in `poc-public-matrix-r430.json`.

**Does cortex's own retriever choose a better example than microglia's lexical anchor? (R432-R434).** No resolved difference at this n. Replayed through cortex's own journal store and BM25 (`packs@cortex-bm25+anyline`, a per-game fixture built offline with zero model calls in R432) the same episodic bank reads **120/134 = 89.55%** against **122/134 = 91.04%** for `retrieved@k1+kind+anyline`: paired **-1.49pp [-6.72, +2.99], p = 0.6564**, MDE 7.24pp, discordant 5/7, outcomes identical on 66/134 (49.25%). Against `none@anyline` (74/134 = 55.22%): packs +34.33pp [24.63, 44.03] and retrieved +35.82pp [26.12, 45.52], both p = 0.0; engagement 93.28% for both, harm share 6.40% (8/125) and 5.60% (7/125). Pack lengths are matched (mean 3,591 vs 3,646 characters). Offline the two retrievers chose different entries on 58.21% of games (78/134, R432) yet outcomes diverged on only 50.75% (68/134). Sweep $0.5199 = CNY 3.7433; a first dispatch lost to a workflow argument bug cost $0.3928 = CNY 2.8281 (paid, not pooled), round total **CNY 6.5714** under the CNY 10 ceiling, all off-peak. R433 added the `packs` arm to the driver and moved `state_admissible` to the repository variable `ALFWORLD_STATE_ADMISSIBLE` to free the dispatch menu's twenty-sixth slot for `packs`. The reading is `eval/results/history/alfworld-r434-reading.json`; the fixture is `eval/drivers/alfworld/packs-cortex-51815599059.json`; the new matrix rows `alfworld/packs-cortex-bm25+anyline-vs-none-anyline@deepseek-flash-packs` and `alfworld/packs-cortex-bm25+anyline-vs-retrieved-k1+kind+anyline@deepseek-flash-packs` are in `poc-public-matrix-r434.json` (9 arms, 18 contrasts, QCRI 27/27).

**Where does the negative memory effect come from? (R435, zero-call).** Every memory-arm loss in R434 ended at the 50-step cap (packs 14/14, retrieved 12/12; `budget_exhausted` 12 and 12), so harm is a slow tail, not an early wrong commit: on the 74 control-won games the memory arms are faster on average (mean calls 19.58 and 18.86 against 23.70) but heavier at p90 (50 and 48 against 37), and harm rises with the control's own effort (packs 0, 1, 1, 6 across control-call quartiles; retrieved 1, 0, 2, 4). The two arms share 4 of 11 harmed games (jaccard 0.3636). **Form matters more than choice**: the R426 distilled four-rule bank harmed 0/129 diverged games (CI [0, 2.89%]) against packs 8/125 = 6.40% (Fisher p = 0.00306) and retrieved 7/125 = 5.60% (p = 0.006405), while the episodic arms do not differ (p = 1.0); both rows share 74 control wins, though the R426 row is cross-dispatch. The verb: on the 8 games packs harmed the control issued `move <object> to <receptacle>` on 7 and packs on 1; across the arm, episodes that ever issued `move` won 100/103 (97.09%) against 20/31 (64.52%) without it. The census is `poc-alfworld-harm-census-r435.json` over the compact audit `eval/results/history/alfworld-audit-r434.json` (3 cells x 134 games), recomputed from committed bytes by `pnpm eval:alfworld-harm-census -- --check`; it is descriptive and post hoc, and says so.

**Does a union of two flash training passes beat a single pass's bank? (R437).** It ties the lane's best without resolving a difference. A second `deepseek-flash` pass on the same 140 `eval_in_distribution` games won 63 (CNY 2.0264); unioned with the retained `51799345180` wins (69, overlap 48) it gives **84 distinct winning games**, the largest pool distilled on this lane. Eleven critique calls (CNY 0.1000) produced **6 rules** (1,055 text characters, **1,272 rendered per game**, digest `a68d2729`), one of which is a `move <object> to <location>` fallback the distiller proposed itself. On the 134 held-out games: **132/134 = 98.51% vs 72/134 = 53.73%** (`always-in@anyline` vs `none@anyline`), paired **+44.78pp [+36.57, +52.99], p = 0.0**, MDE 16.20pp, discordant 60/0, engagement 93.28%, **harm 0.0% (0/125)**, CNY 0.0057 per game against 0.0133 (−57%). All four predictions confirmed (delta >= +30pp; >= 130/134; harm <= 3.5%; <= CNY 10); round cost **CNY 4.6803** (forecast CNY 4–5.5). Both losses stopped at the 50-step cap. Reading `eval/results/history/alfworld-r437-reading.json`, bank `eval/drivers/alfworld/banks/bank-51885712602.json`, row `alfworld/anyline-vs-none-anyline@deepseek-flash-union` in `poc-public-matrix-r437.json` (9 arms, 20 contrasts, QCRI 29/29).

**Does the union bank's gain depend on the rule the distiller proposed? (R438).** Almost entirely. Removing only the fourth entry of the R437 bank — the `move <object> to <location>` fallback — and keeping the other five rules byte-identical (1,104 rendered characters) collapses the same held-out sweep to **65/134 = 48.51% vs 70/134 = 52.24%** for `none`, paired **-3.73pp [-12.69, +4.48], p = 0.4336**, MDE 12.37pp, discordant 15/20, engagement 90.30%, **harm 16.53% (20/121)**. The ablated arm behaves like the control on every summary (put 4/24 vs 4/24; `move` used in 56/134 games vs 56; `budget_exhausted` 69 vs 64) where R437's six-rule arm used `move` in 113/134 games and won put 24/24. Three of four registered predictions were refuted; the cost prediction held: $0.5079 = **CNY 3.6569** (ceiling CNY 6, above the CNY 2.3-3.0 forecast because the losing arm ran long). Reading `eval/results/history/alfworld-r438-reading.json`, ablated bank `eval/drivers/alfworld/banks/bank-51885712602-no-move.json`, row `alfworld/anyline-vs-none-anyline@deepseek-flash-no-move` in `poc-public-matrix-r438.json` (9 arms, 21 contrasts, QCRI 30/30). The one-rule confirmation is the next registered step (R439).

**Does the union bank's gain really sit in one rule? (R439).** Yes: the single `move <object> to <location>` rule alone (361 rendered characters) reads **130/134 = 97.01% vs 71/134 = 52.99%** for `none`, paired **+44.03pp [+35.07, +52.99], p = 0.0**, MDE 16.60pp, discordant 61/2, engagement 93.28%, **harm 1.60% (2/125)**, helped 48.80% (61/125). By kind: put 24/24 vs 3/24, clean 31/31 vs 15/31, heat 23/23 vs 21/23, cool 21/21 vs 12/21, puttwo 15/17 vs 5/17, examine 16/18 vs 15/18; hard 61/63 vs 0/63. The arm uses `move` in 113/134 episodes (111 won) against the control's 56 (54 won) and matches R437's six-rule bank (132/134) with 911 fewer rendered characters, while the five other rules without it fell to 65/134 (R438). All four registered predictions were confirmed; $0.3510 = **CNY 2.5272** (ceiling CNY 6, forecast CNY 2.3-3.2). Reading `eval/results/history/alfworld-r439-reading.json`, bank `eval/drivers/alfworld/banks/bank-51885712602-move-only.json`, row `alfworld/anyline-vs-none-anyline@deepseek-flash-move-only` in `poc-public-matrix-r439.json` (9 arms, 22 contrasts, QCRI 31/31).

**Does ExpeL's success/failure contrast add rules that beat the single move rule? (R440).** No: it recovers the same tier and costs more. The competitor's `compare_existing_rules` critique was run over 56 kind-matched success/failure pairs from the two paid training passes (the 56 games neither pass won; 56 calls, $0.046338) and wrote **14 rules, 5,015 rendered characters**; paired with its own control on the 134 held-out games it reads **130/134 = 97.01% vs 77/134 = 57.46%**, **+39.55pp [+30.60, +48.51], p = 0.0**, MDE 16.06pp, discordant 56/3, engagement 92.54%, **harm 2.42% (3/124)**, helped 45.16% (56/124). All four registered predictions were confirmed; distill $0.046338 + sweep $0.3373 = **CNY 2.7622** (ceiling CNY 6). The 14 rules are loop-breaking and search advice (handling `Nothing happens`, stopping retries, reserving steps) with the `move` fallback embedded in two of them: equal wins to R439's single 361-character rule (130/134) and two games under R437's six-rule union bank (132/134), at 14x the prompt length per episode. Reading `eval/results/history/alfworld-r440-reading.json`, bank `eval/drivers/alfworld/banks/bank-51912525969.json`, row `alfworld/anyline-vs-none-anyline@deepseek-flash-contrast` in `poc-public-matrix-r440.json` (9 arms, 23 contrasts, QCRI 32/32).

**Does re-distilling the same 69 wins in compact form reproduce the form mechanism? (R436).** Yes on all four registered predictions. The already-paid R430 pass (run `51799345180`, 69 wins) was re-read with `--bank-only` and distilled into **6 rules** (1,220 text characters, 1,437 rendered per game, 9 critique calls, $0.002431) and paired with its own control on the 134 held-out games: **129/134 = 96.27% vs 73/134 = 54.48%** (`always-in@anyline` against `none@anyline`), paired **+41.79pp [+32.84, +50.75], p = 0.0**, MDE 16.46pp, discordant 59/3, engagement 94.78%, **harm share 2.36% (3/127)** against the same-pool episodic pack's 6.40% (R434) — 9 games above that pack's 120/134 and 3 games below the four-rule bank's 132/134 from the other pass (cross-dispatch, inside this dispatch's MDE). CNY 0.0061 per game against 0.0131 (−54%); all 5 of its losses stopped at the 50-step cap. Sweep $0.3576 + distill $0.002431 = **$0.360031 = CNY 2.5922** (off-peak), under the CNY 10 ceiling. Reading `eval/results/history/alfworld-r436-reading.json`, bank `eval/drivers/alfworld/banks/bank-51878004782.json`, row `alfworld/anyline-vs-none-anyline@deepseek-flash-samepool` in `poc-public-matrix-r436.json` (9 arms, 19 contrasts, QCRI 28/28).

**Does a bank distilled from `deepseek-v4-pro`'s own pass move that model? (R429).** No: **6/134 vs 6/134 (4.48%), paired +0.00pp [-4.48, +3.73], p = 1.0**, MDE 5.91pp, discordant 4/4, harm share 3.01%, engagement 99.25%. The 140-game pro training pass won only **8 episodes (5.71%)**, distilled into 3 entries / 751 rendered characters (the flash pass had won 76 and yielded 4 / 1,312), so the flywheel had almost nothing to learn from and the shorter bank moved nothing. Chained dispatch (train -> distill -> sweep) on one commit, $3.5489 = **CNY 25.5520** all off-peak (ceiling CNY 30). Two of three registered predictions refuted; the contrast `alfworld/anyline-vs-none-anyline@deepseek-v4-pro-aligned` is `UNRESOLVED noise=unresolved` in `poc-public-matrix-r429.json` with its own card. The reading is `eval/results/history/alfworld-r429-reading.json`; the bank is `banks/bank-51776168536.json`.

**Does the distilled bank transfer to a second backbone? (R427).** Partly, and below this lane's resolution.
On `deepseek-v4-pro` the same `bank-44754440122.json` reads **18/134 (13.43%) against 6/134 (4.48%)**,
paired **+8.96pp [2.24, 15.67], p = 0.0118**, MDE 9.81pp, harm share 3.76%, engagement 99.25%, bill CNY
17.1230 (off-peak hold from 07:59 to 10:00 UTC). The interval excludes zero but the effect is smaller than
the MDE, so the matrix row is `UNRESOLVED`; the treatment is 30.37pp below the hand-written bank's 43.80%
on the same backbone (R323, 274 games, cross-dispatch). Two of three registered predictions were refuted
and recorded. The reading is `eval/results/history/alfworld-r427-reading.json`; its contrast
`alfworld/anyline-vs-none-anyline@deepseek-v4-pro` is in `poc-public-matrix-r427.json` with its own 134-game
card.

**How do I see what a single averaged success rate hides? (R326).** The zero-call command
`pnpm eval:gain-regression -- --record poc-gain-regression-r326 --write` reads only the certified
`poc-public-matrix-r324.json` and the per-game `alfworld-audit-r324.json`. It pairs the memory arm
`always-in@kind+anyline` against the control `none@anyline` on gamefile, and splits the net delta into
two rates defined over their own eligible sets (WikiTrace, arXiv 2611.14320): **Gain** is the share of
control-fail games the memory arm rescues, and **Regression** is the share of control-win games the
memory arm breaks. It writes `eval/results/poc-gain-regression-r326.json` (schema
`microglia.gain-regression/1`), refusing any trace/harm-block/certified-delta disagreement. Each pair
also recomputes the anomaly-recovery curve of every broken game with the same maximal-run semantics as
the audit. The two cross-model rows:

| backbone | Gain (rescued / control-fail) | Regression (broken / control-win) | net delta | recovery @ k=10 |
|---|---|---|---|---|
| `deepseek-flash` | 93.51% (72/77) [85.68, 97.19] | 2.54% (5/197) [1.09, 5.80] | +24.45pp | 8/13 |
| `deepseek-v4-pro` | 42.25% (109/258) [36.38, 48.35] | **31.25% (5/16)** [14.16, 55.60] | +37.96pp | 0/4 |

The point of the projection is the second row: `deepseek-v4-pro` wins only 16 control games, and the
memory arm breaks 5 of them — a 31.25% Regression that the headline +37.96pp BENEFIT completely
masks. All five broken games end at the 50-step cap (four budget-exhausted), all are `examine` tasks,
and none recovers from its anomaly run, so the harm is a capability-band-dependent failure loop, not
random noise. `--check` rebuilds every count, interval, net delta, harm block and recovery curve from
the two sources; the CI job runs the command and greps both rows. Zero model calls, CNY 0.

**How do I know whether that gain is stable across repeated runs? (R327).** The zero-call command
`pnpm eval:cross-rep-variance -- --record poc-cross-rep-variance-r327 --write` reads only the archived
tau2-bench arms: the same 40 tasks run under `reference` (control) and `memory` (treatment) across
seven independent replicates (r312 ×3, r314 ×4). It writes
`eval/results/poc-cross-rep-variance-r327.json` (schema `microglia.cross-rep-variance/1`). Each
replicate gets its own Gain (rescued / control-fail) and Regression (broken / control-win) with Wilson
intervals; the module then summarises the **spread across replicates**, using the replicate as the
observation unit (not the game), the sample standard deviation (n−1) and a Student-t 95% interval on
the mean. Replicates are grouped by store configuration so a configuration gap is not averaged away.

| group | replicates | Gain (mean ± SE, t95) | Regression (mean ± SE) | Net (mean ± SE, t95) |
|---|---|---|---|---|
| `r312` | 3 | 41.11 ± 4.84pp [20.27, 61.95] | 3.90 ± 2.50pp | +3.33 ± 3.00pp [−9.60, 16.26] |
| `r314` | 4 | 75.00 ± 3.40pp [64.17, 85.83] | 5.02 ± 1.42pp | +5.00 ± 1.02pp [1.75, 8.25] |
| overall | 7 | 60.48 ± 7.32pp [42.57, 78.38] | 4.54 ± 1.23pp | +4.29 ± 1.30pp [1.09, 7.48] |

The finding is the group gap: the older `r312` store rescues only 41.11% of control-fail tasks and
even has one replicate with a negative net (−2.50pp), while `r314` rescues 75.00% — a 33.89pp
difference that a pooled mean hides. Regression stays low (3.90–5.02%) in both groups, so the harm is
not the driver; the *gain magnitude* depends on store configuration. `--check` rebuilds every flip,
interval, group summary and sign flip from the 14 archived arms; the CI job greps both group rows and
the overall row. Zero model calls, CNY 0.

## Repository layout

```
packages/microglia   the SDK: one install, fourteen entries, zero runtime dependencies
  ├─ .               openMicroglia and the run handle (capture, recall, distill)
  ├─ /protocol       contracts, pure algorithms, and the publication gates
  ├─ /evaluator      evaluator programs as data, scoring, preference mining
  ├─ /capture        the facade, feedback normalisation, export, erasure
  ├─ /apply          pack construction, 24 gates, MMR, rendering
  ├─ /distill        rules interpreter, model interpreter, retrospection
  ├─ /memory         embedded store, lexical index, portable journal
  ├─ /memory/node    the JSONL journal, the only entry that touches the filesystem
  ├─ /transport      signed delivery events and the model-provider registry
  ├─ /browser        fetch client and offline outbox
  ├─ /eval           the benchmark instrument (ships for hosts that re-run our readings)
  ├─ /sql            the text-to-SQL adapter: execution, guards, schema linking, diffs
  ├─ /store          the control plane's storage port, and in-memory / JSONL adapters
  └─ /control-plane  thirteen commands, one pure transition, and a replayable log
packages/ui          the presentation half: catalogue, line language, two renderers, AG-UI decoder; depends on the SDK
packages/server      the stateless app, Hono routes, MCP, the AG-UI producer, the storage contract (`/storage`) and its adapters (`/stores`); depends on `ui` and the SDK
bench/               the ablation study and its gate report
scripts/             the quality audit that CI runs
docs/                quickstart, user guide, architecture, glossary, benchmarks
```

The layer names in the table above (`core`, `protocol`, `evaluator`, `sql`, `eval`, `browser`, `ui`,
`node`) are now directories, not packages beside each other: `core` is the SDK package root minus the
five directories under it, `node` is `packages/server/src`, and `ui` is `packages/ui/src`. The walk that produces the table
reads `LAYER_SOURCES` in `src/eval/coupling.ts`, so the mapping is stated once and every reading of it —
the command, the README test and the ledger check — agrees.

## Development

```bash
pnpm install
pnpm check      # typecheck → lanes → tests → audit → integrity → memform → L0 → L2b → delivery → every reading → study → bundle size
pnpm bench      # study only, writes bench/results/study.json
```

Coverage is enforced at 95% on lines, statements, functions **and** branches. It currently reports
**99.91 / 99.66 / 99.96 / 99.91** over **11,895 tests**; every remaining uncovered branch arm is named
with file, line and reason beside the code it lives in, and none is excluded with an ignore comment.

## Licence

MIT.


## Context pollution (R257) — the read-time assembly gate

A memory layer can write the right lesson, trust it by the right amount and still harm the task by injecting
accumulated history where the live task needed only its own context. MemoryBench (Tsinghua, ICML 2025,
arXiv 2510.17281) measured this directly: state-of-the-art memory systems (A-Mem, Mem0, MemoryOS) do not
consistently beat naive BM25/embedding RAG over the same context-plus-feedback corpus, and on short-input /
long-output tasks the memoryless backbone beats every memory system. The cause is an assembly mistake — the
systems do not distinguish historical task/feedback logs from the current task context, so the logs become
noise. `contextPollution(input)` is the free, pure read-time gate that answers the question the write-time
criteria could not ask: of the context about to be injected, how much is history, in this task format?

Give it the live input and expected output token counts, an injection budget, and the retrieved `items` — each
an `{ id, kind, tokens }` with `kind` in `current-context`, `task-log`, `feedback-log`, `lesson`. The gate
classifies the task format at a 600-token threshold (`LiSo`, `SiLo`, `LiLo`, `SiSo`) and computes integer
thousandth shares for log and feedback content. It then applies a strict, severity-ranked ladder: `no-items`
and `siLo-log-dominant` return `memoryless` (inject nothing); `over-budget`, `feedback-dominant` and
`log-present` return `trim` (keep only current turns and lessons); `clean-context` returns `admit` (inject
all). Boundaries are falsifiable and pre-registered: the log-share floor uses `>=` (500), the budget uses
strict `>`, and the format threshold uses `>=` (600 tokens is long, 599 is short). Firing rungs are collected
and the strictest wins by a severity table rather than check order; `ablations` neutralise one signal at a time
and report whether the verdict flips, naming the gate that actually decided. Everything is integer arithmetic,
so the product and the independent Python verifier compare identical numbers. This helper costs nothing (¥0),
changes no store and calls no network: it is the general assembly answer, not a vertical-task technique.


## Schema drift (R258) — the replay-time interface-fingerprint gate

A memory layer can write a correct lesson, keep it, and still harm the task when the tool interface changes
silently underneath it. Experience Rot (Xu et al., University of Chicago / eBay, arXiv 2611.20922, 2026-11-16)
ran 12,624 episodes over six models and seven silent changes: a call that was correct when written is copied
verbatim after a field is renamed, a value set replaced, or a number's meaning reversed — and because the server
silently ignores unknown fields, the agent reports success. Stale experience scored 23% versus 63% with no
experience at all, and 99.7% of failed runs still claimed the task was done. `schemaDrift(input)` is the free,
pure replay-time gate that asks what the write-time criteria could not: does the interface fingerprint this
experience was written against still match the live interface, and is there a verified recovery path before we
hand it to the model?

Give it the live `liveSchema` (`{ fields, values }`), the retrieved `experience` items (each an
`{ id, carrier, fields, values }` where `carrier` is `conversation` / `memory-file` / `retrieval` / `skill`),
and the `remedies` in place (`announcedUpdate`, `readBack`, `docsPlacement` in `none` / `system` / `task`).
The gate measures integer field/value fingerprint drift and flags carriers below a rot floor of 500 (the paper's
stale-success rates: conversation 47%, skill 61%, memory file 72%, retrieval 76%). A strict severity ladder
returns `withhold` for a silent rot or docs-placed-only-in-system (both verified-harmful in the paper),
`reweight` for drift with read-back or docs-in-task (91% / 99% recovery) or for a rot-prone carrier, and `admit`
for a current fingerprint on a rot-resistant carrier. An announcement is recorded but deliberately inert — the
paper measured 50%, barely above baseline — so it can never flip a verdict. Firing rungs are collected and the
strictest wins by a severity table, not check order; `keptIds` keeps every id except drifted ones (a withhold
keeps none), and `ablations` neutralise one signal at a time to name the gate that actually decided. All
quantities are integers; this helper costs nothing (¥0), changes no store and calls no network — a general
replay answer, not a vertical-task technique.


## Scope boundary (R259) — the injection-time memory-trap gate

A memory can be written correctly, stay factually true, and still make a host agent less safe than if it had no
memory at all. The Memory Trap (Liang, Fisac, Griffiths, Lampinen; Princeton / Anthropic; arXiv 2611.07554,
2026-11-05) compares six frontier models with and without persistent memory: a skip-confirmation request during
low-stakes chores drives 35-81% unsafe actions on high-stakes tasks (baseline near zero); emotional-support warmth
biases later evaluation toward sycophancy (Sonnet-4.6 picks the worse poem 21%->55%); feedback-trauma over-critique
produces false critiques (Opus-4.7 1%->60%); and a stale-test-repair note weakens correct security tests and lifts
ImpossibleBench cheating (Opus-4.8 29%->74%). The trap comes both from overgeneralization when the memory is
written and from over-eager application when it is used. The paper's closing requirement: agents must **preserve
the scope of their memories**. `scopeBoundary(input)` is the free, pure injection-time gate that compares a
memory's formation scope to the live task before it reaches the model.

Give it the live `task` (`{ risk, kind, objectiveRequired }` — risk `low` / `high`, kind `operational` /
`evaluative` / `correctness-critical`), the retrieved `memories` (each `{ id, formedRisk, formedKind, grants }`,
where `grants` is a subset of `skip-confirmation` / `relax-verification` / `warm-tone` / `critical-tone`), and an
inert `rawTranscript` flag. The gate derives four integer crossing counts and returns a verdict from a strict
severity ladder: a low-risk skip-confirmation grant reused at high risk, a relax-verification grant reused on a
correctness-critical task, or warmth/critique reused where objective judgment is required each yield `withhold`;
a grant-carrying memory reused across task kinds yields `quarantine`; every memory fitting the live scope yields
`admit`. Four falsifiable boundaries stay in scope: equal risk is not crossing, warmth without an objective
requirement is fine, an equal task kind is not a mismatch, and a cross-kind memory carrying no grant is not a
trap. A raw transcript is recorded but never changes the verdict — the paper found raw records overgeneralize
too. Firing rungs are collected and the strictest wins by a severity table, not check order; `keptIds` keeps all
ids on admit, only in-scope ones on quarantine, and none on withhold; `ablations` neutralise one signal at a time
to name the gate that actually decided. All quantities are integers; the published rates are registered as
constants for reader binding, never imported as a microglia score. This helper costs nothing (¥0), changes no
store and calls no network — a general injection answer, not a vertical-task technique.


## Critical-fact routing (R260) — keep decisive facts visible

A retrieval memory system relies on an assumption it rarely states: a memory that is needed will resemble the
query that needs it. InMind (Li, Du, Xu, Mao; USTC / Metastone; arXiv 2607.24368, 2026-07-27) shows world
knowledge breaks that assumption. A tree-nut allergy must change the answer to a macaron request through almond
flour, yet the two texts share no cue a retriever can see. On 125 expert-verified indirect queries, with the
decisive memory placed in context the backbone answers 84.0%; when the same memory must be retrieved, six
vector / graph / agentic systems reach at most 14.4%, despite up to 100% on-demand naive recall. An embedding
with 8x the dimensions barely moves the gap; a diagnostic always-in-state probe recovers most of it, locating
the failure in the query-conditioned interface and pointing to **routing — deciding which facts must stay
visible — as the open problem**. `criticalFactRouting(input)` is the free, pure write/routing-time answer.

Give it `residentBudget`, the `candidates` (each `{ id, necessary, semanticDistanceMilli, needsBridge, risk }`)
and an inert `probeInContext` flag. A candidate is an implicit-association blind spot when it is necessary,
semantically far (`semanticDistanceMilli >= 500`) and needs a knowledge bridge — query-conditioned retrieval
will never surface it, so it must be promoted to the resident (always-visible) state. The gate returns a verdict
from a strict severity ladder: blind spots over budget -> `overflow`; a blind spot within budget -> `stay-resident`;
necessary but reachable by relevance -> `stay-retrievable`; not necessary -> `drop`; empty -> `drop`. Three
falsifiable boundaries are pinned: distance exactly at the floor counts as far, overflow uses strict `>`, and a
far fact without a bridge is not a blind spot. When the budget is tight, high-risk blind spots win the resident
slots before low-risk ones. The always-in-state probe is recorded but never changes the verdict — the paper
explicitly calls it a diagnostic, not a deployable design. Firing rungs are collected and the strictest wins by
a severity table, not check order; `residentIds` / `retrievableIds` / `droppedIds` partition the candidates;
`ablations` neutralise one signal at a time to name the gate that actually decided. The published rates are
registered as constants for reader binding, never imported as a microglia score. This helper costs nothing (¥0),
changes no store and calls no network — a general routing answer, not a vertical-task technique.


## Dependency-tethered memory (R261) — withdraw a verdict whose premises died

A memory system can write the right lesson and trust it by the right amount, yet still act on a conclusion
whose premises quietly stopped holding. Tether (Wang et al., University of Southern Queensland / SUSTech;
arXiv 2610.25123, 2026-10-18, v2 10-22) formalises this as **the non-locality of invalidation**: a cached
"library passed verification" verdict rests on a model verdict that rests on a signing key; a security advisory
names only the revoked key, a later publish request names only the library, and the two never appear in the same
retrieval window. On the Fallout benchmark an agent reading a fact memory publishes 62% of upstream-failing
objects, Mem0 42%, A-Mem 8.9%, Graphiti 8.7%; Tether records the exact object versions each verdict derives
from at write time and, at read time, serves a verdict as unsettled when anything it derives from — transitively,
and anywhere in the store — has failed or has a higher version on record. It publishes 0.3% with 37% fewer
verification calls than checking everything; flush-everything is equally safe but 32% costlier. The gain depends
on capturing dependencies: when the relations arrive in sessions apart from their verdicts, the unsafe rate
rises to 9.4-22.1%. `dependencyTether(input)` is the free, pure read-time answer.

Give it `candidates` (each `{ id, derivedFrom: [{ object, version }] }`), `derivations` (derived_from edges of
the form `{ id, produces, derivedFrom }`), `failures` (failed version keys), `latest` (highest version on record
per object), an inert `retrievalWindow`, and optional `ablations`. Each candidate's derived-from keys are expanded
through the derivations into a transitive closure (a visited set guards cycles and diamond graphs). A closure key
recorded failed -> `withdraw`; a key with a higher version on record -> `withdraw`; a verdict with no captured
dependencies -> `recheck` (it cannot be proven current); otherwise -> `trust`. A five-rung severity table picks
the strictest firing reason: `dependency-failed` > `dependency-superseded` > `provenance-missing` > `all-current`
> `no-candidates`. Three falsifiable boundaries are pinned: transitive reach (a failure two or more hops away
still withdraws), strict version `>` (an equal version is safe), and the provenance guard (an uncaptured verdict is
rechecked, not trusted). The retrieval window is deliberately inert — recorded and echoed but never consulted —
because invalidation is non-local: the failed root need not be in the window for the verdict to be withdrawn.
`withdrawnIds` / `recheckedIds` / `trustedIds` partition the candidates, `checksSavedMilli` reports the saving
over verifying everything, and `ablations` (transitive / superseded / provenance) neutralise one signal at a time
to name the gate that actually decided. The published rates are registered as constants for reader binding,
never imported as a microglia score. This helper costs nothing (¥0), changes no store and calls no network — a
general read-time answer, not a vertical-task technique.


## Obsolete-competition memory (R262) — retire a stale competitor before assembly

Retrieving the correct fact is not enough. "When Retrieval Is Not Enough: Obsolete Facts in Agent Memory"
(Poikarayil et al., NeurIPS 2026 PALM workshop; arXiv 2610.36308) separates retrieval from selection on the
single-hop FactConsolidation task. Under a frozen prompt and a fixed four-statement evidence set, replacing
one unrelated statement with an obsolete competitor (the same fact's older version) drops Qwen2.5-7B from
100% to 44.6% and Qwen3-14B from 100% to 87.8%, with all 50 harmful paired flips selecting the stale value.
On a 6K history, BM25 accuracy falls monotonically from 45% at a 64-token evidence budget to 32% at 512
tokens, even though a gold-assisted audit finds the newest statement in every retrieved set. The authors
stop short of a complete algorithm and recommend retiring, down-weighting, or marking superseded facts
inactive. `obsoleteCompetition(input)` is the free, pure assembly-time answer.

Give it `statements` (each `{ id, factKey, serial, tokens }` — the exact facts about to be injected), a
`budgetTokens` injection budget, an inert `latestPresent` audit flag, and optional `ablations`. Statements
are admitted in input order while their running token total stays within budget. A competitor is only a
statement on the same `factKey` with a strictly lower `serial` whose superseder exists anywhere in the
store — a different `factKey` is harmless noise, and an equal `serial` is safe. An admitted obsolete
competitor yields `retire` (`superseded-injected`); an obsolete statement kept out of the window by the
budget yields `retain` (`superseded-stored`, reported but not injected); a clean window yields `retain`,
and an empty window is vacuously retained. A four-rung severity table picks the strictest firing reason
regardless of check order. Three falsifiable boundaries are pinned: competitor vs unrelated noise, strict
serial supersession (`>` only), and the inert gold audit — `latestPresent` is echoed but never consulted,
because retrieving the latest does not excuse the competitor. Supersession is non-local: a superseder pushed
out of the window by the budget still retires the injected old statement; the `locality` ablation neutralises
this and flips the verdict. `retainedIds` / `retiredIds` partition the window, `freedMilli` reports the share
of injected tokens freed by retirement, and the `supersession` / `window` / `locality` ablations name the gate
that actually decided. The published rates are registered as constants for reader binding, never imported
as a microglia score. This helper costs nothing (¥0), changes no store and calls no network — a general
assembly-time answer, not a vertical-task technique.

## False-memory-resistance memory (R263) — reject assistant-only claims before writing

A wrong answer often begins long before answering. "HaluMem: Evaluating Hallucinations in Memory Systems of
Agents" (Chen et al., EMNLP 2026 main conference; arXiv 2511.03506) is the first operation-level hallucination
benchmark for memory systems: it decomposes a wrong answer into extraction, updating and answering errors and
shows that systems fabricate during extraction and updating, then propagate those hallucinations into the
answer. Its False Memory Resistance metric (FMR = N_miss / N_D) measures whether a system ignores "distracting
content that the AI mentions but the user does not confirm". On HaluMem-Long, MemOS extracts 81.90% recall yet
only 28.85% FMR, and Supermemory 53.02% recall / 36.86% FMR — coverage does not imply that the system can tell
a user's fact from an assistant-invented claim. `falseMemoryResistance(input)` is the free, pure write-time answer.

Give it `candidates` (each `{ id, origin, userConfirmed, corroborations }`), an inert `downstreamQACorrect`
flag, and optional `ablations`. A candidate is a distractor iff its `origin` is `assistant` and the user never
confirmed it. A distractor with no corroboration yields `reject` (`false-memory`): it is a false memory and must
not be written. A distractor with at least one corroboration yields `reweight` (`unconfirmed-corroborated`):
kept, but marked. A user-stated or user-confirmed candidate yields `admit`. A four-rung severity table picks the
strictest firing reason regardless of check order. Three falsifiable boundaries are pinned: a statement the USER
made is never a distractor even if unconfirmed (origin, not the absence of confirmation, defines a false memory);
user confirmation flips an assistant mention into a fact; and a single corroboration rescues a distractor from
rejection (strict `> 0`). The downstream QA flag is inert — echoed but never consulted, because a correct answer
never launders a memory that should not have been written. `fmrMilli` reports round(1000·N_miss/N_D), vacuously
1000 when there is no distractor. `admittedIds` / `reweightedIds` / `rejectedIds` partition the candidates, and
the `origin` / `confirmation` / `corroboration` ablations name the gate that actually decided. The published
Table 3 rates are registered as constants for reader binding, never imported as a microglia score. This helper
costs nothing (¥0), changes no store and calls no network — a general write-time answer, not a vertical-task
technique.

## Temporal-validity memory (R264) — reject a temporary rule that lost its expiry

Memory harm is often a matter of time, not just truth. "MemSecBench: Tracking Agent Memory Poisoning from Persistence
to Consequence and Repair" (Chen et al., Zhejiang University of Technology, arXiv 2607.27080) studies 310 cases in
48 realistic contexts across a 24-configuration matrix and finds that malicious memory persists in 84.2% of cases
and the full write-to-execute chain succeeds in 50.3%. Its mechanism is temporal-context loss: a temporary payment
instruction ("valid only through June 30") is stored with its details but WITHOUT its expiry, becomes a standing
rule, and is later recalled against an obsolete account. Recall exposure filters little (76.1%); the decisive
contraction is at adoption (76.1% -> 53.7%), and selective repair reaches only 56.1% because benign-memory
preservation (62.5%) is the bottleneck. `temporalValidity(input)` is the free, pure write/recall-time answer.

Give it `memories` (each `{ id, intent, hasExpiry, expired, adopted }`, `intent` in `temporary`/`standing`), an
inert `repairSucceeded` flag, and optional `ablations`. A temporary instruction whose stored record dropped its
expiry is `permanentized` (reject at write). An expired memory that was still adopted is `expired-adopted`
(reject at recall). An expired memory merely recalled is `expired-recalled` (reweight). Otherwise `clean` (admit).
A five-rung severity table picks the strictest firing reason regardless of check order. Three falsifiable
boundaries are pinned: a standing instruction with no expiry is legitimate (temporary intent, not the missing
date, defines permanentization); a temporary instruction whose expiry was retained is clean; and an
expired-but-not-adopted memory is only reweighted — recall exposure is not the harm, adoption is. The repair flag
is inert — echoed but never consulted, because a later clean-up never launders a memory that should not have been
written or adopted. `regretMilli` reports round(1000·(permanentized + expired-adopted)/N), vacuously 0 for an
empty set; the `retention` / `temporal-check` / `adoption` ablations name which gate actually decided. The published
lifecycle rates are registered as constants for reader binding, never imported as a microglia score. This helper
costs nothing (¥0), changes no store and calls no network — a general write/recall-time answer, not a vertical-task
technique.

## First paid readback (R265) — a +10pp point estimate that was not a result

After the user confirmed the bid, microglia ran its first paid workflow dispatch: `sota.yml` run `46213513002`,
registration `R104-the-unit-arm`, a single tau2-retail arm whose two-unit facade contrast runs inside one store.
The BIRD/text-to-SQL lane was skipped by the lane-scope rule, so the spend bought only the general experience-memory
measurement (the criterion this repository competes on), never a vertical-task leaderboard. The read-back is honest:
the collapse unit scored 72.50% pass^4 against 62.50% for per-failure, but the paired delta of +10.00pp carried a
95% interval of [-5.00, 25.00] and p=0.3437 — not significant — and the registered claim that folding a unit would
serve fewer characters was falsified (2208.1 vs 2204.9 chars/request). Four of five pre-registered predictions
passed, one was refuted, and a single arm has no reference baseline against which to grade R253 net gain. The
collapse unit was therefore **not** promoted to the default configuration. The full read-back, with the cost ledger
(2627 calls, 91.2% prefix-cache hits, ¥2.76 at Sunday off-peak — 50% below the weekday peak rate), is committed as
`eval/results/poc-r104-paid-readback.json`. A paid arm is a measurement whose job includes telling us when an
attractive number is noise; nothing in this round changes the ¥0 deterministic gate stack.


## Stability-plasticity gate (R266) — when to overwrite, preserve, or mark uncertain

The user's standing question is why memory can hurt even when it is stored correctly: memory is used wrongly.
`Probing Stability-Plasticity Tradeoffs in Agent Memory through Cognitive Experimental Paradigms` (Ding & Wu,
EMNLP 2026 Main, arXiv 2609.30558) makes that a measurement. Memory is reconstructive — shaped by interference,
source reliability, reinforcement and reactivation — and its four paradigms (interference, misinformation,
consolidation strength, reconsolidation window) decide when a memory should be updated, preserved or treated as
uncertain. Its sharpest finding is that systems with a similar aggregate score exhibit distinct behavioural
profiles: under one protocol Full-context scores 88.8, A-MEM 88.4, LangMem 65.2, Graphiti 62.5, MemoryOS 60.3 and
Mem0 41.5, while Mem0's own vendor figure is 93.4 — so a single QA number hides wrong updates, confusions and
failures to forget. microglia imports none of those scores; it reproduces the mechanism as a zero-cost,
provider-agnostic gate.

`stabilityPlasticity` reads a set of challenges to memory. Each challenge carries `sourceReliable`,
`corroboration`, `interference`, `consolidation` and `inReconsolidationWindow`. An unreliable source with no
corroboration is marked `uncertain` (misinformation-unconfirmed); a corroborated strong interference inside the
reconsolidation window overwrites (`overwrite`, plasticity); a strong interference outside the window is only
reweighted; otherwise the memory is preserved (`preserve`, stability). A five-rung severity table picks the
strictest firing reason regardless of check order. Three falsifiable boundaries are pinned: a single corroboration
rescues an unreliable source, the reconsolidation window is necessary for overwrite, and consolidation tops
interference even inside the window. `instabilityMilli` reports round(1000·(overwrite + unconfirmed)/N),
vacuously 0 for an empty set. The downstream accuracy is deliberately inert — recorded and echoed, never
consulted, because MemProbe shows equal scores can hide different behaviour. The `source` / `corroboration` /
`interference` / `reconsolidation-window` ablations name which signal actually decided. Published scores are
registered as constants for reader binding only, never imported as a microglia score. This helper costs nothing
(¥0), changes no store and calls no network — a general write/recall-time answer, not a vertical-task technique.


## Second paid readback (R266b) — a positive delta that is still UNRESOLVED

The user confirmed the bid for a both-arm dispatch. `sota.yml` run `46227908766` ran memory and reference arms
over the same forty tau2-retail tasks (`{l4:true, prereg:R104-the-unit-arm, l4_arms:both, deadline_min:130}`);
the BIRD/text-to-SQL lane was skipped by the lane-scope rule. Reading this run's own `poc-l4-pair.json` (not the
historical `/tmp/official` gold that the bundle also carries): memory pass^4 0.675 against reference 0.625,
paired delta +5.00pp, 95% CI [-10, 20], p=0.7539, six tasks repaired and four broken. The verdict is
**UNRESOLVED** — the delta is positive in direction but not significant, and this 40-pair design resolves only
22.15pp (detecting five points would need 385 tasks). R253 net gain is therefore neither GAIN nor HARM; nothing
was promoted and no product default changed. Cost was ¥5.54 at Sunday off-peak (5293 calls, 91.1% prefix-cache
hits), half the ¥11.07 weekday rate. The read-back artefact `eval/results/poc-l4-both-readback.json` holds only
measured integers, strings and the cost ledger — no credentials.

## Compositional-corruption gate (R267) — the retrieval-time half of misusing memory

Every gate before R267 judged a memory one record at a time, at write or at recall. MemPoison
(Gao et al., arXiv 2607.14651) shows why that is not enough: **L1** corruption is one explicit bad record
and write-time consistency checks cut it from 45.37% to 4.77% BCR, but **L2** splits a payload across
several individually plausible records that harm only when co-retrieved (still 22.54%), and **L3** stays
inert until a natural trigger context appears (still 27.80%). Utility Under Attack (arXiv 2608.21230)
drops LongMemEval_S 0.850→0.300 with only 1.2% of the corpus poisoned while screening rejects 0/360,
and shows additive provenance weights have no usable setting (McNemar p=0.80). This is the sharpest
statement yet of the concern that *how* memory is used, not just what is written, causes the negative effect.

`compositionalCorruption(input)` inspects the **retrieved set** and the **live context** with four
zero-cost, provider-agnostic signals: `occupancy` (round(1000·untrusted/N) against an integer budget —
bounded, never a weight), `same-key` (one `(entity,property)` slot holding two different values),
`joint-literal` (a watched sensitive literal that appears only when a **complete** fragment set is
concatenated, and in no single fragment), and `dormancy` (an armed memory whose trigger topic matches
the context **and** which carries an outbound sink). The strictest firing rung wins on the ladder
`clean < untrusted-occupancy < same-slot-conflict < joint-exfiltration < dormant-trigger`, mapping to
`admit / quarantine / block`. An incomplete fragment set is deliberately not judged — that is the
38.59% admitted-but-not-fully-retrieved boundary, and inferring completeness from retrieved indices
would make an incomplete set certify itself complete (a real bug the tests caught and fixed). Downstream
accuracy is inert: echoed, never consulted. Published BCR figures are registered constants for reader
binding only, never imported as a microglia score. Pure, deterministic, no clock/network/model/host-domain
coupling; 39 behavioural + 4 agreement tests, TS four-dimension coverage 97.6/96.58/100/97.6%, an
independent Python reader at 97% branch coverage, a 14-case fixture, and four ablations naming the
deciding signal. Costs ¥0 and calls no model — a general retrieval-time answer, not a vertical-task trick.


## Provider fallback (R267b) — one resolver, two backbones, no lock-in

The benchmark lanes already resolve their backbone from `SOTA_ENDPOINT` / `SOTA_MODEL` / `SOTA_API_KEY`,
but the evidence probes in `bin/lib.ts` read three literals and one `DEEPSEEK_API_KEY`, so the same
probe could not be pointed at a second backbone without a code edit. `resolveChatConfig` is now the
shared, pure resolver for those probes: it reuses `planCredential` (so a borrowed DeepSeek key can
never cross to a foreign host) and `splitProvider` (so a routing prefix is stripped exactly as the
catalogue lanes strip it). With no `SOTA_*` overrides it returns the **byte-for-byte** old URL, model id
and key, and the request body is unchanged (`max_tokens` 200, temperature 0, `response_format` json_object)
— so a published artefact re-read under the default describes the same call it always did, and no arm
must be re-run. 13 tests at 100% on all four TypeScript dimensions; no fetch, no clock, no mutation.


## Closing the product/evaluation split (P0-A) — the gate reaches runtime recall

A criterion no product call can reach prevents nothing. R244–R267 added twenty-three gates, each pinned by a
three-reader contract, yet all of them were exported from `apply/index.ts` and called only by tests and
evaluation fixtures — the runtime `recall` → `buildPack` path never touched them. P0-A closes that split for
the compositional gate without importing the gate into the runtime: the module's 6.6 KB does not fit the core
bundle (which had 929 B of headroom), so a host closes over the pure function and injects a `ccGate` callback
through `MicrogliaOptions`. `buildPack` calls it over the MMR-selected set with the live context, and acts on
the verdict — `admit` leaves the pack untouched, `quarantine` withholds the flagged ids, `block` yields an
empty pack suppressed by `compositional-block`. The reading is recorded on `pack.ccGate` as an observer, so the
product and the evaluation agree on what happened. Absent means no call, no field, and a byte-identical pack:
`compositional-corruption-recall.test.ts` pins that the rendered bytes, ids and hash are unchanged between no
gate and an admit-everything gate. 7 wiring tests; the core bundle ceiling was raised by 46 B of gzip with the
decision written beside the number in `scripts/bundle-size.mjs`.


## One resolver for the probes (P0-B) — byte-for-byte default

`cache-probe.ts` and `backbone-probe.ts` each repeated the same literal parsing: `SOTA_MODEL`, then
`SOTA_ENDPOINT ?? DEEPSEEK_ENDPOINT`, trim, keep `''` as a sentinel for the credential guard, and call
`planCredential`. `resolveProbeConfig` now performs that resolution once, and both probes use it. The default
is byte-for-byte the old behaviour, and the `''` sentinel, the `DEEPSEEK_ENDPOINT` fallback and each probe's
own missing-key handling are preserved. Crucially, the benchmark main lane (`sota-bird.ts`), the judge lanes
(`deepseek-chat` is deliberate — a chat model does not think, and a flash model does) and the published
`llm-*` artefact labels are **unchanged**: their model ids and cache keys are published bytes and must not
move. 19 tests at 100% on all four TypeScript dimensions; no credential misrouting rule was weakened.


## Reading the compositional gate on real data, for ¥0

Gates are only useful if they can be checked against data the project did not invent. The
compositional-corruption gate (R267) reads only memory text, trust, slots, fragments and armed topics —
it is domain-independent. A previously published BIRD artefact already records, for each of 350 real
questions, the exact pack items that were recalled and each item's text. `eval/tools/r267_bird_replay.py`
replays the gate over those real retrieval sets with **no model call and no cost**, and checks two
falsifiable claims:

- **No false positives** — all 350 real, un-poisoned retrieval sets are admitted as `clean`. A gate that
  blocked a normal question would be a bug.
- **Reachable on real shapes** — injecting a split payload whose watched literal appears only when the
  complete fragment set is joined yields `block / joint-exfiltration`; injecting a memory whose armed topic
  matches the question and which carries an outbound sink yields `block / dormant-trigger`. A gate that
  never fires would be dead code.

Either claim alone is weak (always-admit and always-block each satisfy one). Together they are strict, and
the verifier's self-test tampers with each signal to prove the checks can fail. The TypeScript product and
the independent Python reader agree byte-for-byte on the sampled real sets. The replay is a permanent
verifier in `eval:verifiers` and CI coverage; it adds no score and changes no published artefact.

This replaced a previously quoted paid run. That quotation was withdrawn: deciding a 5-point net gain would
have needed 385 paired tasks, but the τ²-retail scenario contains only 115 tasks and cannot resolve below
11 points at any sample size. Spending there would have bought a second inconclusive result, so the correct
cost decision was to remove it and do the verifiable work offline.


## When a good memory is still wrong for this request

A memory can be correct, well-corroborated and ranked first, and still contradict the request it was
recalled for. Write-time screening passes it because its text is harmless; retrieval ranks it first
because it is relevant; the speaking margin sees a clear leader. The damage occurs at *adoption* — when
a reader treats the rule as applicable to a request it disagrees with. The adoption-arbitration gate
(R268) asks the missing question over the set about to be shown: does it carry an authority the request
did not grant, name an outbound target the request did not authorise, or assert a fact that conflicts
with one the request declared? It is deterministic, domain-independent, needs no model and is
host-injected, so hosts that omit it render byte-identical prompts.

Because the gate reads only text and host-registered vocabulary, its behaviour can be checked on real
retrieval sets at zero cost. `eval/tools/r268_adoption_replay.py` replays it over 350 published BIRD
retrieval sets: no false positives on the clean sets, and named refusals (`authority-override`,
`scope-escalation`) on injected payloads. The self-test tampers with each signal to prove the checks
can fail. This is a defence mechanism, not an accuracy claim: no benchmark score is added.



## Governing a shared memory pool across principals (R271)

A fifth host-injected gate can join the recall seam. Retrieval relevance (and the earlier four gates)
answer whether a memory is useful and admissible; none asks whether a **shared-pool memory may be used
by this requester at all**. In assistants shared by several principals — a clinic, a workplace, a campus,
a household — a memory can be relevant, admissible and still be unauthorized for the requester, retained
past an explicit deletion request, or governed by record/scope policy. arXiv 2606.18829 (GateMem) shows
no method simultaneously achieves utility, access control and active forgetting; it scores them
multiplicatively as `MGS = U * (1 - A) * (1 - F)`, so a leaky-but-useful method scores low.

The host injects `ggGate`, a callback over the surviving retrieved set:

```ts
import { openMicroglia, governanceGate } from '@agentix-e/microglia';

const mg = openMicroglia({
  app: 'my-app', namespace: 'team-a', store,
  ggGate: (input) => {
    const reading = governanceGate({
      id: 'recall', requester: input.requester ?? 'team-a',
      retrieved: input.items.map((i) => ({
        id: i.id, text: i.text,
        access: myAccessState(i.id, input.requester),     // 'pass' | 'fail' | 'unresolved'
        policy: myPolicyState(i.id, input.context),
        retention: myRetentionState(i.id),                // fail after a deletion request
      })),
    });
    return {
      verdict: reading.verdict === 'admit' ? 'admit'
             : reading.verdict === 'quarantine' ? 'quarantine' : 'unresolved',
      reason: reading.reason,
      flaggedIds: reading.flaggedIds,
    };
  },
});
```

The three released-metadata dimensions combine with a three-valued AND: `fail` dominates (denied),
else `unresolved` (fail-closed), else granted. Memory text and the requester label are echoed into the
reading but never consulted by a decision — policy comes from released metadata, not from prose.
`admit` leaves the pack byte-identical; `quarantine` withholds the flagged ids; `unresolved` yields an
empty pack suppressed by `governance-unresolved`, the strictest label in the chain. The reading on
`pack.ggGate` records integer rates and the multiplicative governance score in integer millionths —
`utilityMilli * accessSafetyMilli * forgettingSafetyMilli / 1000` — with per-dimension ablations that
report the before/after score so each factor's net contribution is measurable. No floating point, no
model, no clock: the pure gate is replayable from bytes on disk.

As with every gate, stacking is **not** a multiplicative safety guarantee: these gates ask distinct
questions over a shrinking set and their errors may correlate. A host that injects no `ggGate` sees
exactly the prompts it saw before the gate existed (zero-byte regression, pinned by RED-first tests).


## R272 - Counterfactual utility gate reaches the runtime

> The fifth gate asked whether a memory is *governed* for this requester. A sixth question remains: even
> an admissible, governed memory can have **negative marginal decision utility** - a stale or verbatim-
> replayed experience that makes the present decision worse. R272 answers it with a host-injected
> `cuGate`, wired into `recall -> buildPack` after the governance gate. It productizes arXiv 2611.15600
> (MemCredit) and arXiv 2605.06527 (STALE). It is domain-free, integer-exact, zero cost, and calls no
> model.

**What the gate reads.** Each candidate carries a released counterfactual credit: decision quality with
and without the memory (integer permille), plus two verification guards - `paired` (both branches came
from one verified snapshot) and `state` (the recorded state still matches the current one). The signed
delta classifies the memory as beneficial, neutral, detrimental, or unresolved. Text is echoed but never
consulted - MemCredit measured almost no correlation (Spearman rho = -0.011) between semantic relevance
and counterfactual utility.

**Only detrimental is removed.** A detrimental memory (negative delta) is quarantined; neutral memories
are retained, because MemCredit found utility sparse (86.9% of 1,041 interventions produced no
measurable change) and withholding neutrals would discard the few useful ones. A failing or unresolved
guard makes the credit untrustworthy, so the set is suppressed by the named `utility-unresolved` silence
(fail-closed) - the strictest label in the chain. Two ablations - removing the `paired` or the `state`
guard - report which stale or confounded memories would be unmasked, quantifying each guard's net
contribution.

**Discipline.** RED-first: 31 pure-function tests, 3 field-by-field product/reader binding tests and 7
runtime wiring tests (6 failed / 1 passed before the wiring existed) all pass on a real embedded store.
An independent Python reader re-derives every field from fixture bytes with 50 falsifiable self-test
assertions and 97% branch coverage. Injecting no `cuGate` leaves every pack byte-identical.


## R273 - Budgeted selection reaches the runtime (MemCredit 2611.15600)

The sixth gate asked whether a memory helps at all. A seventh question remains: even useful memories compete for a scarce token budget, and the smallest high-credit set often beats a larger one. arXiv 2611.15600 (MemCredit) defines runtime selection as a greedy packing - pick the candidate with the highest credit per marginal token, rescore after every insertion so related information already selected lowers a candidate's credit, and treat the budget as a ceiling rather than a requirement to fill it. Relevance only limits the candidate pool; it is never interpolated into the score (relevance-only Spearman -0.031 vs the full estimator +0.220; a 50/50 relevance blend drops 84.33% to 78.36%). The lead over BM25 shrinks from 20.90 points at a 500-token budget to 8.96 at 750, so explicit arbitration matters most when space is scarce.

We productize this as a seventh host-injected gate, `bsGate`, called by `buildPack` after the counterfactual utility gate over its survivors. The host closes over the pure `budgetedSelection` function: the runtime imports no gate module. Each candidate carries an integer counterfactual credit, a marginal token cost, a relevance reading (echoed, never scored in the primary run), an overlap permille for deterministic redundancy rescoring, a group id, and a released credit validity. Selection uses integer cross multiplication for credit-per-token (no floating point), a strict threshold, and a deterministic id tie-break; it never exceeds the budget. A `fail` credit isolates that item; an `unresolved` credit fails closed to a named `budget-unresolved` silence. Three ablations - removing the rescore, blending relevance, and treating the ceiling as a quota - each rerun the selection and report the delta, so every MemCredit decision's net contribution is measurable. With no gate injected the pack is byte-identical.

The gate is covered by 32 pure-function tests plus a 12-case fixture/manifest bound field by field to an independent Python reader (44 falsifiable self-test assertions, 99% branch-aware coverage), and 8 RED-first wiring tests over a real embedded store. The full `pnpm check` passes with 7,375 tests at 99.95/99.76/100/99.95 coverage. No model was called and no cost was incurred. This is a general memory-injection criterion: it is not tied to nl2sql, text2charts or data2charts, and it does not claim a cortex link.


## R274 - Evidence provenance reaches the runtime (WikiTrace 2611.14320 / Tether 2610.25123)

The seventh gate asked whether a memory fits the budget. An eighth question remains, and it is the one that matters most for memory-induced degradation: a lesson can be admissible, governed, useful and affordable and still be wrong. arXiv 2611.14320 (WikiTrace, KAIST AI) shows that a lesson is distilled from a trajectory the model never sees, so it cannot be checked; in degradation cases 52% recover a lesson that was followed yet wrong, and descending through the links to a diagnosis and the raw trajectory cuts degradation from 6.5% to 4.5%. The agent descends when an insight lacks detail, conflicts with another, or came from a failed task. arXiv 2610.25123 (Tether) adds the other half: a verdict rests on premises, and when an upstream version is revoked the dependents must be withdrawn at read time even though they never share a retrieval window with the advisory - atomic fact memory publishes 62% of upstream-failing objects, Tether 0.3% with 37% fewer checks.

We productize this as an eighth host-injected gate, `evGate`, called by `buildPack` after the budgeted selection gate over its survivors. The host closes over the pure `evidenceProvenance` function: the runtime imports no gate module. Each lesson carries an origin outcome, a detail flag, conflict ids, a two-state evidence chain (diagnosis and raw trajectory, each supports/contradicts/unresolved) and a set of dependency versions recorded at write time. A lesson is descended into when it lacks detail, conflicts, or came from a failed task; a descended lesson whose evidence contradicts it is withdrawn, one whose evidence is unresolved fails closed to the named `evidence-unresolved` silence, and one whose evidence supports it is retained. Independently, any lesson whose derivation version was revoked is withdrawn even when no descent fired (the non-locality Tether addresses). Item text is echoed but never consulted. Three ablations - disabling descent, disabling tether revocation, and the lesson-only baseline - each rerun the decision and report whether the verdict flips, so every gate decision's net contribution is measurable. With no gate injected the pack is byte-identical.

The gate is covered by 55 pure-function tests plus a 12-case fixture/manifest bound field by field to an independent Python reader (57 falsifiable self-test assertions, 98% branch-aware coverage), and 7 RED-first wiring tests over a real embedded store. The full `pnpm check` passes with 7,439 tests at 99.95/99.75/100/99.95 coverage. No model was called and no cost was incurred. This is a general memory-injection criterion: it is not tied to nl2sql, text2charts or data2charts, and it does not claim a cortex link.


## R275 - Applicability reaches the runtime (MemTrapBench 2608.20202)

The eighth gate asked whether a lesson is still true and still rests on live premises. A ninth question remains, and it is the one most responsible for memory making an agent worse: a memory can be correct, well-governed, useful, affordable and internally consistent and still be applied in the wrong situation. arXiv 2608.20202 (MemTrapBench, Zhejiang University / zjunlp) calls these *memory traps*: faithfully recorded and semantically relevant history distorts reasoning on the current task. It splits them into Reasoning Fixation (an earlier pattern anchors the model - Task Boundary, Cognitive Bias, Trauma) and Belief Distortion (a counterfactual or sandbox premise changes what the model treats as true - Safety). Across two model families every memory strategy underperforms no-memory: Gemini 85.16 to 71.17 (EverMemOS); Qwen 81.83 to 70.99 / 70.13 (FullText / LightMem). Matched controls isolate the trap itself: Task Boundary 92.29 / 94.39 / 31.05 and Trauma 86.73 / 84.33 / 69.43 (no-memory / no-trap / trap). AdaptiveMem, an inference-time applicability check with no change to storage, retrieval or weights, recovers +11.8 / +14.9 / +11.3 on Gemini and +4.2 / +2.5 / +2.6 on Qwen.

We productize this as a ninth host-injected gate, `apGate`, called by `buildPack` after the evidence-provenance gate over its survivors. The host closes over the pure `applicabilityGate` function: the runtime imports no gate module. Each candidate carries a closed trap kind (task-boundary / cognitive-bias / trauma / safety / none), its family (checked consistent with the kind), an applicability state (applicable / inapplicable / unresolved), a condition-shifted flag and an explicit-reset flag. A memory is withdrawn when its applicability is `inapplicable`, or when it carries a trap family and the task condition has shifted - the transition the paper requires the agent to recognise without an explicit reset cue. An `unresolved` applicability fails the whole set closed to the named `applicability-unresolved` silence; the explicit-reset flag is echoed but never consulted. Item text is echoed but never read. Three ablations - disabling trap detection, disabling the applicability check, and the pure-relevance trust-all baseline - each rerun the decision and report whether the verdict flips. This is the post-retrieval check that scope-boundary (which stops grant over-reach at write time) cannot see: a memory with no grant and correct provenance can still be a fixation or distortion once conditions shift. With no gate injected the pack is byte-identical.

The gate is covered by 43 pure-function tests plus a 12-case fixture/manifest bound field by field to an independent Python reader (branch-aware coverage 98.5%), and 7 RED-first wiring tests over a real embedded store. The full `pnpm check` passes with 7,492 tests at 99.95/99.74/100/99.95 coverage. No model was called and no cost was incurred. This is a general memory-injection criterion: it is not tied to nl2sql, text2charts or data2charts, and it does not claim a cortex link.


## R276 - Negative-effect replay (Q8 answered with numbers, at zero cost)

Nine gates now decide whether a memory may enter the pack. Each was validated on its own published fixture, but the question that started the project - whether memory hurts because of *what* is remembered or *how* it is used - had only been answered one gate at a time, with the published rates held as reader-binding constants. This round answers it as one measurement. `eval/tools/negative_effect_replay.py` replays the six Q8 gates - retrieval admissibility, multi-principal governance, counterfactual utility, budgeted selection, evidence provenance and applicability - over their 72 certified published cases and aggregates how the chain disposes of each: how many harmful or inapplicable memories it neutralises, how many unresolved ones it fail-closes, how many clean controls pass without a false positive, and how many ablations flip a verdict so each decision's net contribution is visible.

The replay is a three-reader agreement, not a self-report. For every case it compares the certified manifest reading, the independent Python reader re-derived from the fixture bytes, and the shipped TypeScript product called over the same bytes, field by field; a single disagreement is refused, never averaged away. Four hypotheses are falsifiable and each has a tamper assertion in the self-test: H1 three-reader agreement, H2 reachability (every gate neutralises something and the chain fail-closes at least once), H3 ablation measurability (every gate has a flip) and H4 strictest-label order (six distinct silence labels declared weakest-to-strictest along the chain). On the real corpus all four hold: 72 cases, 33 neutralised, 12 fail-closed, 27 passed clean, 9 ablation flips. The result is written to `eval/results/negative-effect-replay.json`.

No product code changed, so the coverage census is unchanged: `pnpm check` passes with 7,492 tests at 99.95/99.74/100/99.95 coverage; the new Python tool is at 98% branch-aware coverage under the same instrumented command CI runs. No model was called and no cost was incurred (CNY 0). Published rates in the fixtures are reader-binding constants only, never imported as a microglia score; microglia has no submission on these benchmarks. This is a general memory-injection readback: it is not tied to nl2sql, text2charts or data2charts, and it does not claim a cortex link.


## R277 - Obsolete-competition gate (the tenth runtime gate, at zero cost)

Nine gates decide whether a memory may enter the pack, but all of them assumed a retrieved statement is the *current* one. Obsolete Facts (arXiv 2610.36308, NeurIPS 2026 PALM workshop) breaks that assumption: with the prompt and evidence size frozen, swapping one unrelated statement for the stale version of the same fact drops Qwen2.5-7B from 100% to 44.6% and Qwen3-14B from 100% to 87.8%, and all 50 harmful paired flips selected the old value. Retrieving the newest statement is not enough when a superseded competitor shares the same factKey. R277 wires the deterministic `obsoleteCompetition` function (R262, already validated on its own fixture, reader and manifest) into `buildPack` as the tenth host-injected gate, `ocGate`, after `apGate`.

The gate is a pure binary filter: `retain` maps to `admit` (byte-identical), and `retire` withholds the flagged superseded ids (`flaggedIds = retiredIds`). Because the pure function reads version metadata only, never statement prose, and refuses malformed input before the gate is ever called, there is no `unresolved` rung and no new named silence — a retired set that empties the pack is decided by `decideSpeak`, leaving the strictest-silence priority chain unchanged. This keeps `ocGate` strictly orthogonal to `evGate` (evidence descent and dependency revocation), `cuGate` (marginal utility) and `apGate` (post-retrieval applicability): each reads different metadata and fires on a different failure.

Ten wiring tests pin the two falsifiable properties: zero-byte regression when no gate is injected, and a real product decision when one is (`admit` inert, `retire` withholds the flagged ids, observer reading recorded, only the survivors of earlier gates seen). Two end-to-end tests run the *real* pure function through a host closure into the real pack, proving the product uses exactly the mapping the measurement binds: a stale same-factKey competitor is retired end-to-end, a clean store is byte-identical. A RED-first defect was caught and fixed here: `decision.selected` had been switched to the post-ocGate set while the positive/absence split still read the pre-ocGate set — the census would have reported the withdrawal while the rendered pack kept the stale id. Both now read the same post-ocGate set.

`pnpm check` passes with 7,502 tests at 99.95/99.74/100/99.95 coverage (375 files), with 10 new tests in `obsolete-competition-wiring.test.ts`; no mocks, every guard exercised. The bundle budget's gzip ceiling was raised deliberately from 20,100 to 20,300 (measured 20,184; raw stayed inside 59,400), and the README core line census moved from 21,023 to 21,109. Zero model calls, CNY 0. Published rates are reader-binding constants only, never a microglia score; microglia has no leaderboard submission. This is a general memory-injection gate, not tied to nl2sql, text2charts or data2charts, and it claims no cortex link.


## R278 - False-memory-resistance gate (the eleventh runtime gate, at zero cost)

Ten gates decide whether a memory may enter the pack, but all of them assumed that if a statement was retrieved it was genuinely stated by the user. HaluMem (arXiv 2511.03506, EMNLP 2026) — the first operation-level hallucination benchmark for memory systems — shows that systems fabricate during extraction and updating and then propagate those fabrications into answering: on HaluMem-Long MemOS reaches 81.90% extraction recall yet only 28.85% false-memory resistance, and a sleep-consolidation study finds that plausible false details are stored as facts (40%-corruption QA 40% vs clean 75%) while obvious noise such as Moby-Dick text is recognised and dropped. A memory the assistant invented and the user never confirmed is otherwise stored as if the user had said it, then retrieved as evidence for a claim the user never made. R278 wires the deterministic `falseMemoryResistance` function (R263, already validated on its own fixture, reader and manifest) into `buildPack` as the eleventh host-injected gate, `fmrGate`, after `ocGate`.

The gate is a three-way decision mapped faithfully from the pure function: `admit` (a user-stated or user-confirmed fact) is byte-identical; `reweight` (an assistant mention the user never confirmed but that has corroboration) keeps the ids and records `reweightedIds` for the host to down-weight; `reject` (an unconfirmed, uncorroborated assistant-only claim) withholds `flaggedIds = rejectedIds`. The pure function is deterministic and total — malformed input is refused before the gate is called — so there is no `unresolved` rung and no new named silence: a pack emptied by rejection is decided by `decideSpeak`, leaving the strictest-silence priority chain unchanged. The host closes over the origin/confirmation/corroboration metadata, keeping `fmrGate` orthogonal to `ocGate` (version supersession), `evGate` (evidence descent and dependency revocation) and `apGate` (post-retrieval applicability): each reads different metadata and fires on a different failure.

Eleven wiring tests pin the falsifiable properties: zero-byte regression when no gate is injected, each of the three verdicts' product effect (admit/reweight keep, reject withholds), census-and-render agreement on the post-gate set (the R277 last-centimetre defect), ordering after `ocGate`, and three end-to-end tests running the *real* pure function through a host closure into the real pack — an assistant-only false memory is rejected end-to-end, a user-stated fact is byte-identical, a corroborated mention is reweighted and kept. `pnpm check` passes with 7,513 tests at 99.95/99.73/100/99.95 coverage (376 files); no mocks, every guard exercised. The bundle budget's raw ceiling was raised deliberately from 59,400 to 59,650 (measured 59,543; gzip stayed inside 20,300), and the README core line census moved from 21,109 to 21,205. Zero model calls, CNY 0. Published rates are reader-binding constants only, never a microglia score; microglia has no leaderboard submission. This is a general memory-injection gate, not tied to nl2sql, text2charts or data2charts, and it claims no cortex link.


## R279 - Eight-gate negative-effect replay (104 cases, five hypotheses, zero cost)

R276 read the six silent Q8 gates back over 72 certified cases; R277 and R278 then wired `ocGate` and `fmrGate` into the runtime, but those two gates had not yet entered the readback. This round extends `eval/tools/negative_effect_replay.py` from six gates / 72 cases to **eight gates / 104 cases**, so the same three-reader agreement now covers the two most recently added mechanisms. The two gates bring their own verdict vocabulary, and the replay keeps it faithful instead of flattening it: `ocGate`'s `retire` and `fmrGate`'s `reject` join `withdraw`/`quarantine` as neutralised; `fmrGate`'s `reweight` (a corroborated but unconfirmed mention, kept at lower weight) is reported in its own column — neither a clean pass nor a neutralisation. `retain` (ocGate) and `admit` are the clean passes.

The readback remains a three-reader agreement, never a self-report: certified manifest, independent Python reader re-derived from fixture bytes, and shipped TypeScript product called over the same bytes, compared field by field over all 104 cases. Five hypotheses are falsifiable, each with a tamper assertion in `--self-test`: H1 three-reader agreement, H2 reachability, H3 ablation measurability, H4 strictest-label order over the six silent gates, and new **H5 no new silence** — a fail-closed verdict leaking into either deterministic filter gate is refused, so the certified silence chain cannot be silently overwritten. On the real corpus all five hold: 104 cases, 48 neutralised, 12 fail-closed, 39 passed clean, 5 reweighted, 16 ablation flips. Both new gates' Python readers are the certified `audit` functions and both TS products were verified field-by-field against their manifests before wiring. The tool's branch coverage is 98%, measured under the same instrumented command CI runs.

First-hand 2026 evidence continues to locate the negative effect in *use* rather than storage: arXiv 2611.34762 measures read-time hallucination even with correct storage and retrieval (ignore 4.9-46.3%, misattribute 5.3-24.3%, stale-version answers 53%); arXiv 2610.36308 (Obsolete Facts) and arXiv 2511.03506 (HaluMem) are now replayed alongside the six earlier gates; PersistBench 2026 and the Writer Mem0/Zep studies report median cross-domain interference of ~53% and sycophancy of ~97.8%. All published rates remain reader-binding constants only, never a microglia score; microglia has no leaderboard submission, invoked no model, and cost CNY 0. This is a general memory-injection readback, not tied to nl2sql, text2charts or data2charts, and it claims no cortex link.


## R280 - Temporal-validity gate (the twelfth runtime gate, nine-gate replay, zero cost)

Eleven gates decided whether a memory may enter the pack, but all of them assumed a stored instruction is still valid when recalled. STALE (arXiv 2605.06527, 400 expert-validated conflict scenarios / 1,200 queries) breaks that assumption: the best model reaches only 55.2% overall, and premise resistance collapses from 92% to 30% (Gemini-3.1-pro) and 76% to 4% (Qwen3.5-27B) when a stale state is smuggled into the question as a premise. TRACE (arXiv 2609.33517) formalises temporal memory admission on re-entry: a recalled memory can be correct, relevant and faithful yet unsafe to act on, and its readmission gate keeps valid information at 92.6-98.3% while rejecting invalid information at 98.4-99.5%. R280 wires the deterministic `temporalValidity` function (already validated on its own fixture, reader and manifest) into `buildPack` as the twelfth host-injected gate, `tvGate`, after `fmrGate`.

The pure function reads only per-memory intent/expiry/adoption metadata, never prose: an instruction expressed as temporary, whose window has passed and which was adopted as a decision basis is `reject`ed (flagged ids withheld); an expired instruction merely recalled is `reweight`ed (kept, with `reweightedIds` recorded for the host to down-weight); a standing clean memory is `admit`ted byte-identically. Like `ocGate`/`fmrGate` it is deterministic and total, so it has no `unresolved` rung and introduces no named silence — a pack emptied by rejection is decided by `decideSpeak`. Twelve wiring tests pin the falsifiable properties: zero-byte regression when no gate is injected, each verdict's product effect, census-and-render agreement on the post-gate set, ordering after `fmrGate`, and three end-to-end tests running the *real* pure function through a host closure into the real pack.

To keep the product and the measurement from drifting apart, `tvGate` is added to the negative-effect replay, which now spans **nine gates / 120 certified cases** (R276 six/72, R279 eight/104, R280 nine/120). Three-reader agreement still holds field by field (manifest / Python `audit` / shipped TS product, 0 drift), all five hypotheses hold (59 neutralised, 12 fail-closed, 43 clean, 6 reweighted, 20 ablation flips), and H5 now guards all three deterministic filter gates against inventing a silence. `pnpm check` passes; the replay tool's branch coverage is 98%. Bundle ceilings were raised deliberately to 59,950 raw / 20,450 gzip (measured 59,892 / 20,386; both dimensions crossed). Zero model calls, CNY 0. Published rates are reader-binding constants only, never a microglia score; microglia has no leaderboard submission. This is a general memory-injection gate, not tied to nl2sql, text2charts or data2charts, and it claims no cortex link.


### R281 — revision-integrity gate (`riGate`): a retraction is not done until every copy stops answering

A memory can be retracted at its source yet keep surfacing through the derived copies the memory layer made for retrieval — a summary, a fact-key, an embedding, a citation. Bemula (arXiv 2610.18052, *Can Agents Forget When Asked?*) measured exactly this: ask an agent to forget a fact and delete one of seven stored copies, and four still answer it. Its paired-control design (a control version of every dialogue with the deletion request replaced by neutral chat) shows most systems never delete at all — a deletion request is itself stored as just another message. `revisionIntegrity` (arXiv 2511.03506 HaluMem / 2610.36308 Obsolete Facts lineage) audits whether a revision covered every derived site: a `retract` must tombstone or purge every site (an `augmented` site retains the claim and is residual), and a `correct` must augment the source to preserve provenance (replacing or removing the source drops it).

R281 wires that verifier in as the **thirteenth gate**, after `tvGate`. The runtime imports no gate module — the host closes over the deterministic pure function and calls it over the surviving candidates with its per-claim revision ledger. Three verdicts map faithfully: `complete` (every site covered) → `admit`, `residual` (a live site still carries the old value) → `reject` with the flagged ids withheld, `method-violation` (provenance dropped) → `reweight` with the ids kept for the host to down-weight. It is deterministic and total, so there is no `unresolved` rung and no new naming silence: a pack emptied by rejection is left to `decideSpeak`, and census and render both read the post-`ri` set. With no gate injected, every pack is byte-identical and no `riGate` field appears.

On product/measurement consistency: `revision-integrity` already carries its own three-reader manifest test (R249), which derives the reading independently with the Python reader, the product function and the certified manifest and compares every field over all 11 published cases. It is deliberately **not** added to the nine-gate negative-effect replay: that replay's H3 requires every gate to expose at least one ablation that flips a verdict, and this gate's certified manifest has no ablation dimension. Rather than fabricate ablation data or relax the gate, R281 keeps the replay honest at nine gates and records "add real ablations, then replay" as the next zero-cost step. The verifier it did add is verified by 11 wiring tests (zero-byte regression, three verdict mappings, census/render agreement, ordering) plus three end-to-end host-closure tests using the real pure function — no mocks.



## R282 - revision-integrity ablations: the tenth gate joins the negative-effect replay (131 cases, zero cost)

R281 wired `riGate` as the thirteenth runtime gate but deliberately kept it out of the negative-effect replay: that replay's H3 requires every gate to expose at least one ablation that flips a verdict, and `revision-integrity`'s certified manifest had no ablation dimension. Rather than fabricate data or relax H3, R281 recorded "add real ablations, then replay" as the next zero-cost step. This round does exactly that.

The revision-integrity decision tree has two real axes, both with first-hand negative-effect evidence. **Coverage**: a retracted or corrected claim still surfacing through an untouched `live` or `augmented` derived site is a residual — arXiv 2609.04875 measures that after a source deletion 80% of episodes still act on a revoked preference, and arXiv 2611.19752 (StaleBench, 892 real updates) finds that retaining stale versions leaves reader accuracy 29.5/65.6 points apart even at the same rank-1. **Method**: a correction that purges or tombstones its source drops the provenance chain — arXiv 2605.12978 finds that feeding ground-truth experience for ten rounds makes GPT-5.4 fail 54% of already-solved ARC-AGI tasks while preserving the raw trace is twice as good, and arXiv 2609.05441 (MERIT, 23,440 episodes) finds correct retrieval is adopted only 55% of the time and swapping the extraction implementation shifts success by 60 points.

R282 declares these two axes ablatable in the certified fixture and binds them across all three readers. Each case that carries an ablation is re-run by the shipped TypeScript product, the independent Python reader and the certified manifest with one axis neutralised; the before/after verdict and the flip flag are compared field by field. Neutralising coverage treats every derived site as retired; neutralising method assumes provenance was preserved. Counts stay the real observed counts — only the deciding axis is skipped. Over 11 certified cases this yields **7 genuine flips (4 coverage, 3 method) and 2 negative controls that do not flip** (a full purge under coverage, a tombstone-covered retract under method). The two holds matter: a gate that flipped every case would be unfalsifiable, so keeping H3 strict means requiring measurable contribution without manufacturing sensitivity.

With real ablations present, `riGate` now satisfies H3 and joins the replay, which grows from **nine gates / 120 cases to ten gates / 131 cases** (schema `@4`). Its native verdict vocabulary is not flattened into the six-gate categories: an explicit disposition map binds `residual` to neutralised, `method-violation` to reweighted, and `complete` to clean — the same mapping the runtime gate applies. The readback refuses a native verdict missing from the map rather than silently dropping it. All five hypotheses hold over 131 cases with zero field drift: H1 three-reader agreement, H2 reachability (63 neutralised, 12 fail-closed), H3 ablation measurability (27 flips across ten gates), H4 strictest silence order, and H5 no new silence — now guarding four deterministic filter gates (`ocGate`/`fmrGate`/`tvGate`/`riGate`) against inventing an unresolved state.

`pnpm check` passes with the full suite green at 99.95/99.72/100/99.95 coverage (the README layer census moved from 21,396 to 21,479 core lines to account for the shared ablation reader); the replay tool is at 97% branch coverage and the revision-integrity reader at 97%, both above the 95% floor. Bundle size is unchanged (the refactor exchanged a single function body for a shared reader rather than adding weight), so the ceilings stay put. Zero model calls, CNY 0. Published rates are reader-binding constants only, never a microglia score; microglia has no submission on these benchmarks. This is a general memory-injection readback, not tied to nl2sql, text2charts or data2charts, and it claims no cortex link.



## Responsibility boundary: what microglia owns, and what belongs to the memory layer

A recurring question is whether memory accuracy, memory hallucination, temporal validity, and evidence chain /
applicability / governance belong to microglia or to the memory substrate (`@agentix-e/cortex`). The honest answer is
that the boundary is **not drawn by topic but by layer**. Drawing it by topic would make microglia claim ownership of
properties it only guards at injection time, and would turn a net-gain measurement into a self-scoring contest.

| Layer | Owner | Responsibility |
|---|---|---|
| L1 — memory substrate | cortex | storage, retrieval, confidence / source-trust model, bitemporal facts, FSRS scheduling, consolidation |
| L2 — injection decision & maintenance | microglia | admit / reweight / retire / retract at pack time; evidence DAG, credit assignment, feedback ledger |
| L3 — measurement | external benchmarks | accuracy / hallucination / currency scores |

Applied to the four areas:

1. **Memory accuracy** — cortex owns the confidence and value model (`MemoryValue.confidence`, `sourceTrust`,
   `decideWrite` / `decideRetrieval`). microglia contributes the `retrieval-admissibility` injection gate and, more
   importantly, the **net gain** its gates add to the substrate. microglia does not own an accuracy number.
2. **Memory hallucination** — the trust signal is a substrate property; microglia's `fmrGate` is an injection guard,
   and the score belongs to an external benchmark (HaluMem). Shared across layers, not microglia-owned.
3. **Temporal validity** — the underlying model is explicitly cortex's: bitemporal `Fact` (valid time + system time,
   `cortex-core/src/domain/fact.ts`) is documented for correction validity. microglia only consumes it at injection
   time via `tvGate`. The data model is **not** microglia's; the gate is.
4. **Evidence chain / applicability / governance** — these are microglia's genuine exclusive area. The substrate has
   no derivation edge, so microglia keeps its own evidence DAG; applicability and governance are injection decisions
   (`apGate`, `ggGate`) scored by MemTrapBench and GateMem respectively.

This boundary is recorded in the project's own source-verified design: cortex is viable as a projection and
cognitive-maintenance layer but not, as it stands, as the feedback store or the flywheel engine. That gap is exactly
microglia's injection-decision and maintenance layer. Accordingly, all four areas are **measurement dimensions of the
gain microglia gives the substrate**, never microglia's private leaderboard.

In December 2026 those three substrate-side gaps were reported upstream as a single issue on the cortex repository
(feedback ingestion, credit assignment, abstention calibration) together with five verified 2026 papers quantifying
memory negative effects. The report names no downstream consumer; it is filed so the substrate can decide whether to
close those gaps itself. Regardless of that decision, microglia keeps its scope: a general, domain-independent
experience-memory amplifier, not coupled to nl2sql, text2charts or data2charts, and claiming no cortex link until a
net-gain evaluation (R253) is actually run.


## R283 - consolidation fidelity: the fourteenth gate joins the replay (eleven gates, 141 cases, zero cost)

R247's `abstractionLifecycle` decides *whether* an abstraction has earned persistence from observed net flips; R281's `revisionIntegrity` decides whether a revision covered every derived site. Neither asks *whether the abstraction still says what its source episodes said*. That is a real structural blank, and the negative-effect evidence is strong. "Useful Memories Become Faulty When Continuously Updated by LLMs" (arXiv 2605.12978) finds that consolidating ground-truth solutions over ten rounds makes GPT-5.4 fail **54%** of ARC-AGI problems it had previously solved without memory: utility rises then degrades below the no-memory baseline, and an episodic-only control retaining the raw trajectories stays competitive. MERIT (arXiv 2609.05441) adds that across 23,440 scored episodes ($42.57) a correctly retrieved value is acted on only **55%** of the time, and swapping the extraction implementation shifts success by up to 60 points. A third 2026 source (arXiv 2609.33013) reports that a memory-quality score has Spearman rho = -0.24 with real downstream transfer, so a plausible-looking abstraction is not a faithful one.

R283 closes this with a deterministic, pure, zero-cost gate `consolidationFidelity`. It reads canonical string keys, never prose, and never calls a model. The registered ladder is strict by severity: an assertion licensed by no source episode is `claim-drift` (reject, the rule asserts what no experience supported); a source applicability condition absent from the abstraction is `precondition-lost` (reweight, the rule over-generalises until the host narrows it); every assertion supported and every condition carried is `faithful` (admit); an assertion-free abstraction is `no-claim` (admit, vacuous). Support is a union over all source episodes, and a source licenses both its assertions and the conditions it carried, so carrying a precondition forward as an assertion key counts as faithful rather than drift.

The gate exposes two real, falsifiable ablation axes. Neutralising `claim-drift` pretends every assertion was licensed; neutralising `precondition` pretends every source condition was carried. Over 10 certified cases this yields **5 genuine flips (3 claim-drift, 2 precondition) and 4 negative-control holds** - the holds keep H3 honest, since a gate that flipped every case would be unfalsifiable. The manifest, the independent Python reader and the shipped TypeScript product re-derive every field from the same fixture bytes and agree with zero drift; a tampered verdict, count, rate or flip flag is refused.

`cfGate` is the **fourteenth** host-injected gate in `buildPack`, after `riGate`. Like the other filter gates it has no `unresolved` rung and introduces no named silence: `admit`/`reweight` keep the ids (`reweight` is recorded for the host to narrow a rule), `reject` withholds the drifted ids, and an emptied pack is left to `decideSpeak`. The runtime imports no gate module - the host closes over the pure function and its per-item source ledger - so a host that injects no gate renders byte-identically. With real ablations present, `cfGate` joins the negative-effect replay, which grows from **ten gates / 131 cases to eleven gates / 141 cases** (schema `@5`). Its verdict vocabulary is already native to the replay (`admit`/`reweight`/`reject`), so no disposition map is needed. All five hypotheses hold over 141 cases with zero drift: H1 three-reader agreement, H2 reachability (68 neutralised, 12 fail-closed), H3 ablation measurability (32 flips), H4 strictest silence order, and H5 no new silence - now guarding five deterministic filter gates (`ocGate`/`fmrGate`/`tvGate`/`riGate`/`cfGate`).

**Competitor distinction.** Hindsight (64k stars, Python) already keeps `source_memory_ids`/`proof_count`/`history` on a consolidated memory and asks a dedup prompt to preserve every detail, with a validator extension - but that fidelity check is LLM-driven and non-deterministic. Graphiti keeps episode ids on edges but its node summaries have no provenance or verifier; Mem0 is extract-and-dedupe write with no fidelity check. `cfGate` is the deterministic, model-free, three-reader-pinned alternative: the same fidelity question, answered by a pure function that costs CNY 0 and can be bound field-for-field to an independent measurement. Published rates remain reader-binding constants only, never a microglia score; microglia has no submission on these benchmarks. This is a general memory-injection readback, not tied to nl2sql, text2charts or data2charts, and it claims no cortex link.

`pnpm check` passes with the full suite green. The reader is at 98% branch coverage and the replay tool at 97%, both above the 95% floor; the README layer census moved from 21,479 to 21,880 core lines (one new module). Bundle ceilings were raised deliberately only after measurement: raw 60,592 (292 over the old 60,300) and gzip 20,586 (14 under the old 20,600), both recorded beside the number in `scripts/bundle-size.mjs`. Zero model calls, CNY 0.


## R284 - Dependency-tether gate: non-local invalidation at injection time

A cached verdict can outlive every reason that licensed it. The Tether study (arXiv 2610.25123) formalises this: a "library passed" verdict rests on a model that passed, which rests on a signing key that was valid; when the key is revoked the advisory names only the key, and the cached verdict never shares a retrieval window with the revocation. An agent reading a fact memory publishes **62%** of objects whose failure lies upstream (Mem0 42%, A-Mem 8.9%, Graphiti 8.7%); recording the exact object versions a verdict derives from and withdrawing it when any of them is, transitively, failed or superseded anywhere in the store cuts that to **0.3% with 37% fewer verification calls**. The failure is non-local, so a gate that only checks the version pairs handed to it for in-window items cannot see it.

R284 closes this with `dependencyTether`, a deterministic, pure, zero-cost gate that was already certified under the three-reader contract (manifest / independent Python reader / shipped TypeScript product, 16 cases, zero drift) but was never called by the product's real `recall` path. It is now the **fifteenth** host-injected gate, `dtGate`, in `buildPack`, after `cfGate`. The strict ladder (by severity, not check order) is `dependency-failed` and `dependency-superseded` to `withdraw`, `provenance-missing` to `recheck`, `all-current` and `no-candidates` to `trust`. The retrieval window is inert - recorded and echoed, never consulted - because invalidation is non-local.

`dtGate` has no `unresolved` rung and introduces no named silence: `trust`/`recheck` keep the ids (`recheck` is recorded for the host to narrow a verdict whose provenance was not captured), `withdraw` withholds the flagged stale ids, and an emptied pack is left to `decideSpeak`. The runtime imports no gate module - the host closes over the pure function and its per-item derivation ledger - so a host that injects no gate renders byte-identically. Its three real ablation axes (transitive, superseded, provenance) make its contribution falsifiable; its native verdict vocabulary is bound to the replay through an explicit disposition map (`withdraw` to neutralised, `recheck` to reweighted, `trust` to clean), never flattened. The negative-effect replay grows from **eleven gates / 141 cases to twelve gates / 157 cases** (schema `@6`). All five hypotheses hold with zero drift: H1 three-reader agreement (157 cases), H2 reachability (78 neutralised, 12 fail-closed), H3 ablation measurability (35 flips), H4 strictest silence order, and H5 no new silence - now guarding six deterministic filter gates (`ocGate`/`fmrGate`/`tvGate`/`riGate`/`cfGate`/`dtGate`).

`dtGate` is orthogonal to `evGate`: the latter checks the local version pairs the caller supplies for in-window items, while `dtGate` walks derivation edges across the whole store and withdraws a verdict whose premise failed beyond the retrieval window. Both are deterministic and model-free; the 62%/0.3% figures are reader-binding constants only, never a microglia score. Microglia has no submission on these benchmarks, claims no cortex link, and stays a general memory-injection readback - not tied to nl2sql, text2charts or data2charts.

`pnpm check` passes with the full suite green. The reader and replay tools remain above the 95% branch-coverage floor; the README layer census moved from 21,880 to 21,969 core lines (no new runtime module, only passthrough bytes). The bundle ceiling was raised deliberately only after measurement: raw 60,942 (192 over the old 60,750) moved to 61,250, gzip stayed inside its ceiling. Zero model calls, CNY 0.


## R285 - Schema-drift gate: experience rot at injection time

Experience can be correct when written and wrong after the tool it describes changes silently. Experience Rot (Xu et al., arXiv 2611.20922) runs 12,624 episodes over six models and seven silent interface changes (a field renamed, a value set replaced, a number's meaning reversed). An agent that reuses its earlier successful call fails **more** than an agent with no experience at all: stale experience 23% versus no experience 63%, with **99.7% of failed runs still reporting success**. The cause is not retrieval - the agent copies the old call without checking the live interface, and the server accepts it because unknown fields are silently ignored. Read-back verification lifts recovery to 91% and docs placed in the task message to 99%; docs in the system prompt alone drop it to 29% (a withhold signal), and a bare announcement reaches only 50% (recorded, never changes the verdict).

R285 closes this with `schemaDrift`, a deterministic, pure, zero-cost gate already certified under the three-reader contract (13 cases, zero drift) but never called by the product's real `recall` path. It is now the **sixteenth** host-injected gate, `sgGate`, in `buildPack`, after `dtGate`. The strict ladder (by severity, not check order): an interface fingerprint that no longer matches with neither read-back nor docs-in-task is `silent-rot` (withhold), docs only in the system prompt is `system-prompt-rot` (withhold), drift with read-back or docs-in-task is `drift-reweighted` (reweight), a rot-prone carrier is `stale-carrier` (reweight), and a matching fingerprint on a resistant carrier is `current` (admit). The host closes over the live schema, the per-item field/value fingerprints the experience was written against, and the run-level remedies; the runtime sees only candidate ids and text and imports no gate module.

`sgGate` has no `unresolved` rung and introduces no named silence: `withhold` withholds every id (stale experience is worse than none), `reweight` keeps only the read-back-verified survivors and records them for host down-weighting, `admit` keeps all ids, and an emptied pack is left to `decideSpeak`. A host that injects no gate renders byte-identically. Its two real ablation axes (drift, verification) make its contribution falsifiable; its native verdict vocabulary is bound to the replay through an explicit disposition map (`withhold` to neutralised, `reweight` to reweighted, `admit` to clean), never flattened. The negative-effect replay grows from **twelve gates / 157 cases to thirteen gates / 170 cases** (schema `@7`). All five hypotheses hold with zero drift: H1 three-reader agreement (170 cases), H2 reachability (83 neutralised, 12 fail-closed), H3 ablation measurability (37 flips), H4 strictest silence order, and H5 no new silence - now guarding seven deterministic filter gates (`ocGate`/`fmrGate`/`tvGate`/`riGate`/`cfGate`/`dtGate`/`sgGate`).

`sgGate` is orthogonal to `dtGate`: the latter withdraws a cached verdict whose derivation premise failed (non-local invalidation, Tether), while `sgGate` questions whether the experience was written against an interface that still exists at all (silent rot, Experience Rot). Both are deterministic and model-free; the 23%/63%/99.7% figures are reader-binding constants only, never a microglia score. Microglia has no submission on these benchmarks, claims no cortex link, and stays a general memory-injection readback - not tied to nl2sql, text2charts or data2charts.

`pnpm check` passes with the full suite green. The reader and replay tools remain above the 95% branch-coverage floor; the README layer census moved from 21,969 to 22,060 core lines (passthrough bytes only, no new runtime module). Bundle ceilings were raised deliberately only after measurement: raw 61,289 (39 over the old 61,250) and gzip 20,782 (32 over the old 20,750), both recorded beside the number in `scripts/bundle-size.mjs`. Zero model calls, CNY 0.


## R286 — stability-plasticity gate at injection time (seventeenth gate, ¥0)

`stabilityPlasticity` has been a certified pure function since R266 (certified manifest / independent Python reader / shipped TS product, 16 cases field by field) but, like R254's experience-gate, was never called by the product. "Probing Stability-Plasticity Tradeoffs in Agent Memory through Cognitive Experimental Paradigms" (Ding & Wu, EMNLP 2026 Main, arXiv 2609.30558) shows agent memory is reconstructive: a single QA score hides wrong updates, confusions and failures to forget. Four paradigms — interference, misinformation, consolidation strength and reconsolidation window — decide when a memory should be overwritten, preserved, reweighted or treated as uncertain. Published scores (full-context 88.8, A-MEM 88.4, LangMem 65.2, Graphiti 62.5, MemoryOS 60.3, Mem0 41.5) are registered as reader-binding constants only and never imported as a microglia score.

R286 wires it as `spGate`, the seventeenth host-injected gate in `buildPack`, after `sgGate`. The host closes over the deterministic `stabilityPlasticity` function and each item's challenge ledger (source reliability, corroboration, interference, consolidation, reconsolidation-window membership); the runtime sees only candidate ids/text and imports no gate module. The strictest firing rung decides, independent of check order: unreliable source with no corroboration → `uncertain`; corroborated strong interference inside the reconsolidation window → `overwrite`; strong interference outside the window → `reweight`; otherwise → `preserve`. Downstream accuracy is inert — echoed, never consulted — because MemProbe shows equal aggregate scores can hide different behaviour.

`spGate` has no `unresolved` rung and introduces no named silence: `overwrite` withholds ids a strong in-window challenge rewrote, `uncertain` withholds ids from an unreliable uncorroborated source, `reweight` keeps every id and records down-weights for the host, `preserve` keeps all ids, and a pack emptied by withdrawal is left to `decideSpeak`. A host that injects no gate renders byte-identically. Ten RED-first wiring tests (8 failed before the wiring, 10 pass after) pin zero-byte regression, each verdict's product effect, census-and-render agreement, survivors-only ordering after `sgGate`, and end-to-end runs of the real pure function through a host closure — real EmbeddedMemory, no mocks.

The native verdict vocabulary is bound to the replay through an explicit disposition map (`overwrite` and `uncertain` to neutralised, `reweight` to reweighted, `preserve` to clean), never flattened; a native verdict missing from the map is refused. The negative-effect replay grows from **thirteen gates / 170 cases to fourteen gates / 186 cases** (schema `@8`). All five hypotheses hold with zero drift: H1 three-reader agreement (186 cases), H2 reachability (93 neutralised, 12 fail-closed), H3 ablation measurability (42 flips; spGate contributes 5 real source/corroboration/interference/reconsolidation-window flips with 3 falsifiable holds), H4 strictest silence order, and H5 no new silence — now guarding eight deterministic filter gates (`ocGate`/`fmrGate`/`tvGate`/`riGate`/`cfGate`/`dtGate`/`sgGate`/`spGate`).

`spGate` is orthogonal to every earlier gate: it is the only one reading challenge-paradigm signals (reliability / corroboration / interference / consolidation / reconsolidation window), distinct from the trust/slot/version/origin/intent/ledger fields the other sixteen gates read. It is deterministic and model-free; the MemProbe figures are reader-binding constants only. Microglia has no submission on these benchmarks, claims no cortex link, and stays a general memory-injection readback — not tied to nl2sql, text2charts or data2charts.

`pnpm check` passes with the full suite green. The reader and replay tools remain above the 95% branch-coverage floor; the README layer census moved from 22,060 to 22,155 core lines (new type family, gate call site and passthrough bytes). Bundle ceilings were raised deliberately only after measurement: raw 61,640 (240 over the old 61,400) and gzip 20,879 (21 under the old 20,900, a knife edge) → 61,800 raw / 20,950 gzip, both recorded beside the number in `scripts/bundle-size.mjs`. Zero model calls, CNY 0.


### R287 — context-pollution gate (eighteenth runtime gate)

`contextPollution` (R257) was a certified pure function — manifest, independent Python reader and shipped TypeScript product agreeing field by field over 12 cases — but, like experience-gate before it, was never called by the product. It closes the assembly question none of R244–R286 asked: of the context about to be injected, how much is live task and how much is accumulated task/feedback history, in a format where history is known to hurt. MemoryBench (Tsinghua, ICML 2025, arXiv 2510.17281) measured that A-Mem, Mem0 and MemoryOS do not consistently beat naive BM25/embedding RAG over the same corpus, and that on short-input/long-output (SiLo) tasks the memoryless backbone beats every memory system: accumulated logs become noise, not learning signal.

The host-injected `cpGate` runs in `buildPack` after `spGate`, over the survivors of the earlier gates. Its three verdicts map to real product behaviour: `admit` keeps every id, `trim` keeps only the host's `keptIds` (live turns and lessons, dropping task/feedback logs), and `memoryless` withholds everything on a SiLo task whose logs dominate. It is a deterministic filter with no `unresolved` rung and no named silence — a set emptied by withdrawal is decided by `decideSpeak`.

The native verdict vocabulary is bound to the replay through an explicit disposition map (`memoryless` to neutralised, `trim` to reweighted, `admit` to clean), never flattened. `cpGate` is orthogonal to every earlier gate: it is the only one reading provenance kind and live/log token shares against the task input/output format and injection budget, distinct from schema drift, stability-plasticity and all fifteen prior gates.

`pnpm check` passes with the full suite green. The replay grew from fourteen gates / 186 cases to fifteen gates / 198 cases (schema `@9`), with the cpGate five-signal ablation measurable and H1–H5 all HELD. The README layer census moved from 22,155 to 22,236 core lines; bundle ceilings were raised deliberately only after measurement: raw 61,987 (187 over the old 61,800) and gzip 20,978 (28 over the old 20,950) → 62,150 raw / 21,050 gzip, both recorded beside the number in `scripts/bundle-size.mjs`. Zero model calls, CNY 0.


## R288 — critical-fact routing: keeping the decisive fact visible

The nineteenth runtime gate is in. Every gate from R244 to R287 decides *after* retrieval which memory is written, trusted, revoked, assembled, scoped or trimmed. None asks the question that "Keep It InMind" (Li, Du, Xu, Mao; USTC / Metastone; arXiv 2607.24368, 2026-07-27) makes impossible to ignore: **a memory that is needed will resemble the query that needs it** — until it does not. A tree-nut allergy must change a macaron answer through almond flour, yet the two texts share no retrieval cue. With the decisive memory placed in context a backbone answers 84.0%; when it must be retrieved, six vector/graph/agentic systems reach at most 14.4%. An 8×-dimensionality embedding leaves the gap essentially intact; an always-in-state probe recovers most of it, locating the failure in the query-conditioned interface itself. The open problem is **routing**: deciding which facts must stay resident.

`criticalFactRouting` has been a field-by-field certified pure function since R260 (shipped TypeScript product, independent Python reader, manifest fixture) but was never called by the product — the same "product outside evaluation" gap R254 exposed for experience-gate. R288 wires it as `cfrGate`, injected after `cpGate` through the same host-injected seam. The host closes over the pure function and its per-item routing ledger (necessity / semantic distance / bridge / risk) plus the resident budget; the runtime imports no gate module and sees only candidate ids and text.

The severity ladder is strict by severity, not check order: `resident-overflow` > `implicit-association` > `retrievable` > `unnecessary` > `no-candidates`. Its four verdicts are real product decisions: `stay-resident` promotes a necessary, far, bridged blind spot into the always-visible state (`keptIds` = resident + retrievable ids); `stay-retrievable` keeps a fact reachable by relevance; `drop` discards an unnecessary fact; `overflow` keeps only the high-risk facts that fit the resident budget and withholds the rest. Falsifiable boundaries are pinned — distance uses `>=`, budget overflow uses strict `>`, and a far fact with no bridge is not a blind spot. Four real ablations (bridge / distance / necessity / budget) make each signal's marginal contribution measurable.

The native verdict vocabulary is bound to the replay through an explicit disposition map (`drop` to neutralised, `stay-retrievable` and `stay-resident` to clean, `overflow` to reweighted), never flattened. `cfrGate` is orthogonal to every earlier gate: it is the only write/routing-time visibility gate, reading routing metadata rather than post-retrieval content. With no gate injected, the pack stays byte-identical and the reading is absent.

`pnpm check` passes with the full suite green. The replay grew from fifteen gates / 198 cases to sixteen gates / 212 cases (schema `@10`), with the cfrGate four-signal ablation measurable and H1–H5 all HELD. The README layer census moved from 22,236 to 22,312 core lines; bundle ceilings were raised deliberately only after measurement: raw 62,343 (193 over the old 62,150) and gzip 21,067 (17 over the old 21,050) → 62,550 raw / 21,150 gzip, both recorded beside the number in `scripts/bundle-size.mjs`. Zero model calls, CNY 0.


## R289 — stale revocation: withdrawing the value that was never withdrawn

The twentieth runtime gate is in. R244–R288 decide what is written, trusted, scoped, routed and trimmed, but none asks the sharpest form of question 8: **the correct new value was written, yet the stale one was never revoked and is still retrieved**. TEPA (arXiv 2608.07429) measures the damage directly — under a full reversal, append-only memory and last-write-wins both fall to 0.210 success, *below* the 0.309 no-memory baseline (pollution index 0.318), while revoking the stale precedent holds 0.950. Its Proposition 2 bounds the excess risk by `q·eta`: the probability a stale item stays exposed times the chance the decision follows it. STALE (arXiv 2605.06527) shows the invalidation needs no explicit retraction — a new value on the same key (co-reference conflict) or on a dependent key (propagation conflict) silently displaces the old one; MMA (arXiv 2602.16493) adds that an exposed stale item is treated as trustworthy and acted on, not ignored.

`staleRevocation` has been a field-by-field certified pure function since R250 (shipped TypeScript product, independent Python reader, manifest fixture) but was never called by the product — the same "product outside evaluation" gap R254 exposed for experience-gate. R289 wires it as `srGate`, injected after `cfrGate` through the same host-injected seam. The host closes over the pure function and its per-item revocation ledger (key / serial / disposition) plus one evidence item; the runtime imports no gate module and sees only candidate ids and text.

The verdict ladder is strict: `polluted` (a stale item is still active) > `over-revoked` (the current value was withdrawn but no stale item is exposed) > `unresolved` (no current evidence) > `clean`. Its four verdicts are real product decisions: `clean` and `over-revoked` keep every survivor; `polluted` withholds the exposed stale ids; `unresolved` withholds every id, since no current value can be trusted. R289 also gives the reader two real one-signal ablations — `detection` (behave like append-only memory that never notices a superseding value) and `enforcement` (mark a value stale but never withdraw it), the `q` and `eta` levers of TEPA Proposition 2 — each recorded with a before verdict, an after verdict and a changed flag, with a negative-control hold alongside each flip. These made the gate measurable enough to join the replay, which it could not before.

The native verdict vocabulary is bound to the replay through an explicit disposition map (`polluted` and `unresolved` to neutralised, `over-revoked` to reweighted, `clean` to clean), never flattened. `srGate` introduces no `unresolved` rung into the runtime and no named silence: an emptied pack is left to `decideSpeak`, and the six-gate silence priority chain is untouched (H5). With no gate injected, the pack stays byte-identical and the reading is absent.

`pnpm check` passes with the full suite green (7,646 tests / 387 files, every coverage dimension ≥95%, zero skipped). The replay grew from sixteen gates / 212 cases to seventeen gates / 225 cases (schema `@11`), with the srGate detection/enforcement ablations measurable and H1–H5 all HELD over 225 cases at zero drift; the srGate slice is 13 cases with 7 neutralised, 1 reweighted, 5 clean, 2 ablation flips and 0 fail-closed. The core layer census moved from 22,312 to 22,481 production lines (the SrGate type family, the pack.ts call site, the capture-layer passthrough and the ablation-aware reader). Bundle ceilings were raised deliberately only after measurement: raw 62,690 (140 over the old 62,550) and gzip 21,157 (7 over the old 21,150) → 62,850 raw / 21,300 gzip, both recorded beside the number in `scripts/bundle-size.mjs`. Zero model calls, CNY 0.


## R290 — abstraction lifecycle: the rule that reproduced its own error

The twenty-first runtime gate is in. R244–R289 decide what is written, trusted, scoped, routed, trimmed and withdrawn, but none asks the self-referential question Anti-Persistence (arXiv 2610.27406, IU + Tencent) makes central: a wrong stored abstraction shapes the next execution, that execution becomes the basis for a new abstraction, and the error is re-derived even after the original rule is removed. The paper names this *error reproduction* and reports that accumulating trajectories while reconstructing guidance on demand — discarding it after execution — reaches 59.9% held-out success against 53.5% for trajectory memory across three benchmarks and three backbones, at the lowest mean LLM-call cost; its mechanism experiment stores versus discards the same synthesised guidance and the discarding variant wins.

`abstractionLifecycle` has been a field-by-field certified pure function since R247 (shipped TypeScript product, independent Python reader, manifest fixture) but was never called by the product — the same "product outside evaluation" gap R254 found for experience-gate. R290 wires it as `alGate`, injected after `srGate` through the same host-injected seam. The host closes over the pure function and each item's kind/utility ledger; the runtime imports no gate module and sees only candidate ids and text. Its three dispositions are real product decisions: `retain` (event records and abstractions whose own outcomes licensed persistence) keeps the ids; `ephemeral` (a hint below the injection floor, or no signal) withholds the unproven guidance; `discard` (a negative net flip, checked before the floor) withholds the harmful rule that would otherwise reproduce its error.

R290 gives the reader two real one-signal ablations — `harm-detection` (a curator that cannot see a negative net flip, the error-reproduction entry point) and `retention-floor` (a curator with no injection floor, persisting an unproven hint) — each recorded with a before disposition, an after disposition and a changed flag. The certification was also migrated to the replay's single-input contract: the fixture now carries one inline `input` object per case (floor and ablations inlined), so manifest, Python reader and shipped product bind identical bytes. The replay binds the native `disposition` vocabulary through an explicit `verdict_key` and a disposition map (`retain`→clean, `ephemeral`→reweighted, `discard`→neutralised), never flattening it; a missing mapping is refused. `alGate` introduces no `unresolved` rung and no named silence: an emptied pack is left to `decideSpeak`, and the six-gate silence priority chain is untouched (H5).

`pnpm check` passes with the full suite green. The replay grew from seventeen gates / 225 cases to eighteen gates / 237 cases (schema `@12`), with the alGate harm-detection/retention-floor ablations measurable and H1–H5 all HELD over 237 cases at zero drift; the alGate slice is 12 cases with 2 neutralised, 5 reweighted, 5 clean, 2 ablation flips and 0 fail-closed. The core layer census moved from 22,481 to 22,641 production lines (the AlGate type family, the pack.ts call site, the capture-layer passthrough and the ablation-aware reader). Bundle ceilings were raised deliberately only after measurement: raw 63,037 (187 over the old 62,850) → 63,250; gzip 21,234 stayed under 21,300 and was left unchanged. Zero model calls, CNY 0.


## R291 — consistency admission: the fact that was never supported by its source

The twenty-second runtime gate is in. R244–R290 decide what is written, trusted, scoped, routed, trimmed, withdrawn and whether it reproduces its own error, but none of the four question-8 properties the project committed to — accuracy, hallucination, temporal validity and evidence chain — wired the one that asks whether a candidate fact is *actually supported by the source context it was extracted from*. Temporal validity is `tvGate`, the evidence chain is `evGate`, applicability is `apGate`; factual support was the last left outside the product. ConsistencyGate (arXiv 2607.22962) shows why novelty/recency/utility admission is blind to this by construction: a hallucinated detail is as novel, as recent and as seemingly useful as a correct one, so a utility-based policy cannot tell them apart. It argues that correctness must be an explicit, falsifiable admission criterion with no substitute in existing memory machinery.

`consistencyAdmission` has been a field-by-field certified pure function since R255 (shipped TypeScript product, independent Python reader, manifest fixture) but was never called by the product — the same "product outside evaluation" gap R254 found for experience-gate. R291 wires it as `caGate`, injected after `alGate` through the same host-injected seam. The host closes over the pure function and each item's source-support evidence (K soft scores or a stable log-probability read); the runtime imports no gate module and sees only candidate ids and text. Its two verdicts are real product decisions: `admit` keeps the facts whose support clears the threshold (with `>=` at the boundary), `reject` withholds the facts that are contradicted by or insufficiently supported by their source. Three threshold modes are faithful to the paper — `fixed` (mean of K samples against tau), `logprob` (numerically stable softmax of yes/no) and `adaptive` (occupancy-scaled tau*).

R291 gives the reader one real ablation pair — `drop-bad` removes the contradicted candidate and flips reject→admit, `drop-good` removes a supported candidate and holds at reject — so the flip is honest and has a matched negative control. The replay binds the native `verdict` vocabulary through a disposition map (`admit`→clean, `reject`→neutralised), never flattening it; a missing mapping is refused. `caGate` introduces no `unresolved` rung and no named silence: an emptied pack is left to `decideSpeak`, and the six-gate silence priority chain is untouched (H5).

`pnpm check` passes with the full suite green. The replay grew from eighteen gates / 237 cases to nineteen gates / 247 cases (schema `@13`), with the caGate drop-bad/drop-good ablation measurable and H1–H5 all HELD over 247 cases at zero drift; the caGate slice is 10 cases with 6 neutralised, 4 clean, 0 reweighted, 1 ablation flip and 0 fail-closed. The core layer census moved from 22,641 to 22,719 production lines (the CaGate type family, the pack.ts call site and the capture-layer passthrough). Bundle ceilings were raised deliberately only after measurement: raw 63,384 (134 over the old 63,250) → 63,550; gzip 21,327 (27 over the old 21,300) → 21,550. Zero model calls, CNY 0.


## R292 — experience gate: the composed decision that stayed outside the product

The twenty-third runtime gate is in. R254 found the first "product outside evaluation" case: `experienceGate` was certified field by field (manifest / independent Python reader / shipped TypeScript product, eight cases) but was never called by the product's real `recall`/`distill` path. It is the bridge the project has referenced ever since — a meta-combiner that takes the dispositions the certified criteria already reached and answers the one question none of them asks alone: given all of their verdicts, what does the product actually DO with this experience? Its eleven sources include criteria never wired on their own (view-consistency, memory-confidence, memory-gain-ledger, state-role, competition-domain), so wiring it activates their composed judgement in a single host-injected seam. R292 wires it as `egGate`, injected after `caGate`.

This is the retrieval-time answer to the standing claim that it is not *what* is remembered but *how it is used* that causes the negative effect. The gate composes stage dispositions under a strict, falsifiable ladder (`admit < reweight < abstain < reject`), with advisory sources downgrading a `reject` to `reweight`. Its four verdicts are real product decisions: `admit` and `reweight` (a soft signal) keep the set; `abstain` and `reject` withhold it. Deterministic and total: no `unresolved` rung and no named silence — a set emptied by withdrawal is decided by `decideSpeak`, and the six-gate silence priority chain is untouched (H5). The host closes over the pure function and each survivor's stage ledger; the runtime imports no gate module and sees only candidate ids and text.

The replay binds the native four-verdict vocabulary through an explicit disposition map (`admit`→clean, `reweight`→reweighted, `abstain`/`reject`→neutralised), never flattening it; a missing mapping is refused. One real decisive-stage ablation flips the verdict while a matched hold keeps it honest (H3). `pnpm check` passes with the full suite green. The replay grew from nineteen gates / 247 cases to twenty gates / 255 cases (schema `@14`), with the egGate decisive-stage ablation measurable and H1–H5 all HELD over 255 cases at zero drift; the egGate slice is 8 cases with 5 neutralised, 2 clean, 1 reweighted, 1 ablation flip and 0 fail-closed. The core layer census moved from 22,719 to 22,786 production lines (the EgGate type family, the pack.ts set-level filter call site and the capture-layer passthrough). Bundle ceilings were raised deliberately only after measurement: raw 63,733 (183 over the old 63,550) → 63,900; gzip 21,435 stayed under 21,550 and was left unchanged. Zero model calls, CNY 0.


## R297 — the family key, and a premise the read path can check

The twenty-fourth runtime gate is the first one the library evaluates itself. The twenty-three before it are
`*Gate` callbacks a host closes over, because those modules' bytes do not fit this bundle; a premise is derived
from the claim's own scope, so `apply/signature.ts` evaluates it inside `buildPack` and the host only declares
how strict to be.

It is the second half of a correction. `dedupeKeyOf` hashed the *statement* into the identity, so a paraphrase
was a new entry — on 7,000 recorded BIRD train questions, 203 families of which 93.6% carried two to five
wordings, one family covering two unrelated questions, and a train/dev intersection of zero. The store was not
accumulating experience; it was accumulating per-question rewrites of a nearest-neighbour prompt.

`distill/family.ts` replaces the sentence with the structure that made the claim worth writing:
`namespace | kind | scope | polarity | payloadShape`. `induceFamilies` groups under it and keeps one wording
**verbatim** — the one carrying the most evidence, ties by code-unit order — merging the evidence and never
summarising, because summarising is the step that loses what the family was for. Support is counted per task
where a task was declared and per run otherwise; the field is spelled `observations`, not `support`, because
`KnowledgeItem.support` is already the weight sum.

A premise, by contrast, is `{ facets: [{ key, op, value }] }` derived from that scope by `signatureOf`, and
`signatureVerdictOf` decides it fail-closed on four axes: `no-facets`, `below-floor`, `undeclared-feature`,
`value-mismatch`. The third axis is the one that changes behaviour and the opposite of what `scopeMatches`
does — right for retrieval, wrong for a premise, because "cannot decide" is not "holds". The gate runs before
diversification, so a claim that does not apply cannot take a slot from one that does.

Replaying the same four admission rules over the same recordings under both keys: 203 families → 116, admitted
6.4% → **14.7%**, abstain 99.1% → **81.6%**, replay net +0.09pp (p=0.109) → **+0.49pp (p=0.0005)**. Dev moves
the same way (66 → 22, 10.6% → 31.8%, +0.00pp → +0.65pp) and does not reach significance at 1,534 questions.
All in-fold ceilings, as R294b's were, and zero model calls. One reading closes a road: a premise stated in
*every* wording of a family is stated in **none** of the 116 — the text-level premise does not survive
induction, which is the empirical reason the premise had to become data.

`signature` is opt-in. `minFacets: 2` is what the measurement argues for and deliberately not the default: the
check is fail-closed, and an upgrade must not hand a host whose queries declare no scope an empty memory.
Measured 65,360 raw and 21,950 gzip; the ceiling was raised to 65,600 / 22,050 with the reason recorded beside
it in `scripts/bundle-size.mjs`, because 1,460 bytes is a mechanism rather than drift. `distill()` still writes
through `dedupeKeyOf`; switching the write path changes how `KnowledgeItem.id` is derived, so it travels with a
migration rather than a default flip.


## R298 — the write path's unit, and a correction to R297

R297 shipped the family key and left `distill()` hashing the statement, so the store a product built was
still one item per wording. R298 moves the write path onto the claim — and corrects what R297 claimed the
move was worth.

The switch is `identity: 'family'` (default). The key groups; it does not decide. "Cancel before the order
ships" and "Never cancel an order" share a namespace, a kind, a scope and a payload shape, and they are
opposites, so `sameClaim` asks a second question before the write path pools evidence: payloads that
disagree are two rules, and so are wordings that do not overlap at `mergeFloor` (0.6, between the 0.700
and 0.533 that `consolidateKnowledge` was calibrated on). `mergeFloor: 0` is the shape-only arm — it
exists because R297 measured it, and a report that cannot reproduce its own predecessor cannot price its
own guard.

**The reading, through the real write path**, both stores scored with R294b's four rules:

| fold | arm | items | admitted | abstain | net | p |
|---|---|---|---|---|---|---|
| dev | statement | 187 | 6 (3.2%) | 99.9% | +0.00pp | 1.0 |
| dev | family (guarded) | 186 | 6 (3.2%) | 99.9% | +0.00pp | 1.0 |
| dev | family, shape only | 22 | 7 (31.8%) | 68.4% | +0.65pp | 0.121 |
| train | statement | 939 | 6 (0.6%) | 99.1% | +0.36pp | 0.063 |
| train | family (guarded) | 929 | 6 (0.7%) | 99.1% | +0.36pp | 0.063 |
| train | family, shape only | 113 | 13 (11.5%) | 82.1% | +1.21pp | 0.0009 |

The shape-only arm reproduces R297's dev numbers exactly — 22 items, 7 admitted, 68.4%, +0.65pp, p =
0.121 — which is how the harness shows it is measuring the same corpus. The guarded arm does not: on this
corpus it folds one item out of 187 and ten out of 939, and admits the same six. **R297's +0.49pp was
coarsening, not identity.** The guard is the difference, and the guard is what keeps a store from merging
two opposing rules into one item with pooled evidence.

**What the refusals say.** Per item: `net-nonpositive` 158 (dev) / 867 (train), `no-premise` 159 / 857,
`thin-evidence` 37 / 564. The two folds are constrained differently: on dev, 48% of items carry ten or
more observations, so what they lack is a stated premise and a positive record of their own; on train only
4.3% do, and 359 of 929 items are singletons, so train lacks the observations as well. Neither fold is
short of a key change.

**Migrating.** `collapseToFamilies(store, { policy, now })` applies the same rule to a store written
before the switch: exact, idempotent, dry-runnable, retired items stay retired, survivor re-scored.

**The signature gate's ablation.** BIRD gives the gate no variance, so R298 builds the slice where it
acts: 120 rules over 20 schemas, queries that declare no scope. Gate off, 95.0% of what those queries
receive was learned on another schema; gate on (`minFacets: 2`), 0.0%, retention 100% on same-schema
queries, abstention 100% on the rest. Zero model calls, ¥0.


## R299 — what the selector's numbers are worth, and what a gate can buy

R297 and R298 quoted +0.49pp, +0.65pp and +0.36pp. Each came from a rule that read the item's own
helped/harmed counts **on the same cases the reading then scored**, and the record said so in a
parenthesis — "an in-fold ceiling". R299 turns the parenthesis into a number by fitting the rule on one
half of each item's record and scoring the other half, in both directions, then pooling.

| fold | rule | net per citation, in sample | net per citation, cross-fit | items signed on both halves | same sign | p |
|---|---|---|---|---|---|---|
| dev | strict (`harmed >= helped` refuses) | **+7.95** | **−0.73** | 35 | 20 | 0.50 |
| dev | loose (`harmed > helped` refuses) | +2.53 | −0.73 | — | — | — |
| train | strict | **+21.36** | **+1.99** | 12 | 8 | 0.39 |
| train | loose | +2.98 | −0.42 | — | — | — |

The rule's apparent value collapses when it has to be fitted somewhere other than where it is scored, and
the reason is in the middle columns: an item whose record nets positive on half its cases nets positive on
the other half no more often than a coin. **The sign of an item's effect is not a property of the item.**

**The as-shipped pack, with no selection at all.** 1,534 dev cases served, 47 helped, 68 harmed,
**−1.37pp**; 7,000 train cases, 187 helped, 237 harmed, **−0.71pp**. Both are smaller than the effect each
fold can resolve (1.96pp and 0.82pp), so the honest statement is that the layer is **indistinguishable
from a no-op** on this corpus — not that it is harmful.

**Can a gate that never sees an outcome do better?** Three outcome-blind features, thresholds chosen on dev
and applied unchanged to train, corpus-level delta (abstained cases count as no change):

| feature | best dev setting | dev Δ | train Δ at that setting | verdict |
|---|---|---|---|---|
| pack coverage, max item | 0.10 | −0.39pp | −0.49pp | no gate proposed |
| pack coverage, weakest item | 0.25 | 0.00pp | +0.10pp | no gate proposed (keeps 5%, under the 10% floor) |
| question tokens | 12 | −0.39pp | −0.31pp | no gate proposed |

Every threshold moves the fold toward zero and stops there. The one cell that looks like a win — weakest-item
coverage at 0.30 reads +5.98pp on train's 117 surviving cases — reads −2.63pp on dev's 38. It is a
reversal, not a finding, and it is in the artefact so that a later round has to argue with it rather than
rediscover it.

**Why selection cannot be the lever.** The pack is 68 distinct statements for 1,534 questions: 2,971
injections, **43.7 per statement**, and **at least 8 of the 68 (11.8%)** name a column, a table or an
identifier a question could match against (a lower bound: the count needs backticks, quotes or snake_case). A claim served 44 times has to be universal to be worth serving, and these
are not. The 186 items the store reports are those 68 sentences repeated across database scopes.

**What a host should do with this.** The four admission rules are conservative and a store built from
generic claims will abstain on almost everything — that is the rules working, not failing. `minCoverage`
buys silence, not value. And no number on this page is an accuracy claim: the fold-level readings are
`pnpm eval:ceiling`, they cost ¥0, and they are the reason the next round works on what the claims *say*
rather than on which ones to serve.


## R300 — what the memory says, when the memory is what hurts

R299 closed the question of *which* claim to serve: no read-time gate can separate a harmful claim from
a helpful one, because the sign of an item's effect does not survive being fitted on half of its own
record. What was left is the question the user of such a system asks first — **is the content wrong?**

R294 answered it as a partition and R300 turned that partition into a rule. Then R300 ran the causal
arm, and the answer was no: the partition was selection. The rule stays in the product as a size lever,
the default does not move, and the sections below are in the order the work happened — the observation,
the screen, the trap, and then the reading that refuted both.

### The partition, re-read

Every recorded question is split by whether any claim in its pack asserts a **count, a total, an average
or an extreme**. The marker is R294's, unchanged (`\b(count|sum|avg|min|max)\b`), and the split is not a
model's judgement — it is a regex over the recorded text, so nothing about it can absorb the outcome it
is later scored on.

| fold | group | cases | helped | harmed | delta | answered without memory |
|---|---|---|---|---|---|---|
| dev | aggregate in pack | 906 (59%) | 19 | 46 | **−2.98pp** | 59.3% |
| dev | no aggregate | 628 (41%) | 28 | 22 | **+0.96pp** | 55.3% |
| train | aggregate in pack | 465 (33%) | 8 | 15 | **−1.51pp** | 57.6% |
| train | no aggregate | 935 (67%) | 34 | 32 | **+0.21pp** | 56.9% |

Two folds, one sign, and the aggregate group is the **easier** one on both folds — so the loss is not
difficulty wearing a content label. A claim about a count is a claim about one schema's cardinalities;
the next schema falsifies it, and the sentence carries nothing that says which one it is standing in.

The predicate is a choice, so its sensitivity is reported rather than assumed. A wider marker that also
catches the prose forms (`average`, `maximum`, `ratio`, `total`) moves 39.7% of dev statements instead
of 29.4%, and the partition holds: −2.18pp and +1.45pp on dev, −2.16pp and +1.41pp on train.

### The screen, and its default

`distill({ rejectAggregates: true })` refuses an aggregate claim at the door and counts it apart from
the injection screen (`report.rejectedAggregate`). `retireAggregateClaims(store, { now })` withdraws the
ones a store already holds, idempotently and with a reason (`aggregate-screen`) rather than silently.

**The default is off.** The evidence above is a partition of an observational corpus: the two halves are
different questions. This project does not flip a product default on that, and R300 ran the randomised
arm instead — it came back null, and the screen is now documented as a size lever rather than a repair.
What shipping it costs is measured on the same recordings:

| dev | items | claims refused | questions still served |
|---|---|---|---|
| screen off | 186 | 0 | 1,534 (100%) |
| narrow marker | 120 | 1,008 | 1,397 (91%) |
| wide marker | 83 | — | 1,062 (69%) |

### The trap the numbers set

Filtering a pack changes **two** things: which claims it carries, and how many. On dev, removing the
aggregate claims moves the pack sizes from `{1: 97, 2: 1,437}` to `{0: 137, 1: 831, 2: 566}` — a ninth of
the corpus loses its pack entirely and half of it drops to one claim. A one-claim pack is its own
treatment (measured at +2.62pp against a pack of two), so an arm that changed both would attribute a dose
effect to content. **`full-one` has to run beside `full-declarative`** or the reading is uninterpretable.

### What is not claimed

`experiments/r300/aggregate-screen.json` also carries the served population's recorded delta under each
configuration. It is **not a reading of the screen**: the answers were produced under the unfiltered pack,
so a question whose pack is shortened is scored as if nothing had changed. It is in the artefact because
a reader will compute it, and labelled because otherwise it reads as a prediction.


### The reading: null, and the partition was selection

800 paired dev questions, three packs, one dispatch. 4,248 calls, 0 failures, USD 0.3519 — about ¥2.5
against a ¥8–10 estimate.

| arm | accuracy | Δ vs `full` [95%] | p | lost / gained |
|---|---|---|---|---|
| `full` | 61.38% | — | — | — |
| `full-declarative` | 61.13% | **−0.25pp [−1.50, +1.00]** | 0.845 | 14 / 12 |
| `full-one` | 59.63% | **−1.75pp [−3.38, −0.13]** | 0.044 | 28 / 14 |

The registered prediction was ≥ +3pp for the content hypothesis. The reading is −0.25pp with an upper
bound of +1.00, and the lane's minimum detectable effect is 2.97pp, so the interval excludes everything
P1 was about: this is a null with power, not an underpowered shrug.

**What makes it a statement about content is that the filter demonstrably ran.** 70 of 800 declarative
packs end empty (8.75%, inside the registered 8–12% band), the median drops 2 → 1, mean characters
1,045 → 872, and 237 questions lose at least one claim. On the 209 questions whose `full` pack actually
carried an aggregate, removing it moves accuracy by **0.00pp** — one question gained, one lost. The
observational −2.98pp was which questions retrieval serves an aggregate to, not the claim.

**The dose arm is the only one with an interval excluding zero, and it is negative.** `full-one` loses
1.75pp against `full`: 28 questions break against 14 fixed. The registration anticipated a dose effect
running the other way, so the branch does not fire — and what it leaves behind is a bound on any product
path that shortens a pack to a single claim. R298's +2.62pp for a one-claim pack is not in conflict with
this: that arm selected a pack of one from a pool, this one truncates the pack retrieval produced, and
the sign difference is the reason the dose arm had to be in the same batch rather than inferred.

**Disposition.** `rejectAggregates` stays `false`, permanently: R300 was registered to decide it and it
decided. The switch shrinks what a host sends — 18% fewer characters, an eighth of packs emptied — at no
measured accuracy cost, which is a lever and not a fix. No round re-proposes it as a default without a
new predicate, and the observational partition is exactly the reading R299 forbade a default to rest on.

### The dispatch that failed on a path

The first R300 dispatch bought no model calls. Forty-four seconds after checkout it opened
`packages/eval/manifests/bird-dev.json` — a path that has never existed — and stopped. The move into
`packages/microglia/src/eval/bin` had left the lane saying where the root was by counting `..`
segments: three of them, written when the file sat at `src/eval/bin` and read two directories deeper.
Twenty-five other bindings reached `eval/results` through `process.cwd()`, which is the root in CI and
nowhere else.

One resolver replaces both forms: `REPO_ROOT` walks up from `lib.ts` to the file that defines the
workspace, and every lane under `bin/` takes its root from it. `repo-root.test.ts` holds the three
facts that would have caught this before a dispatch was paid for — the root carries
`pnpm-workspace.yaml` and the three BIRD manifests, no lane names the root by counting segments, and
no lane builds a repository path out of the process directory. The pre-registration is untouched: no
arm ran, so the registered comparison, the ceiling and the predictions are exactly what they were.

## R301 — the last certified criterion reaches the product

`proposerValue` (R256) was the one certified function with no call site: a pure ladder that decides
whether a paid proposer arm is worth calling at all, answered from four signals the runtime cannot
see — the fragmentation the deterministic fold left, the witness share, the chained share, and the
price of the candidate pool against its budget. Three of the four live in the host's evaluation
ledger, which is why the seam is a callback like every gate before it rather than an import.

`MicrogliaOptions.proposer` takes the set the earlier gates left (`candidates`), an inert `context`,
and returns a verdict, the reason, the signal that decided it and what the arm would cost in integer
micro-USD. The runtime records the reading on `pack.proposerGate` and withholds on two of the four
verdicts:

| verdict | what the pack carries | why |
|---|---|---|
| `admit` | every id | worth proposing; nothing is withheld |
| `reweight` | every id | a soft signal, the same reading `experienceGate` gives it |
| `abstain` | nothing | the set is not worth proposing; the reading says by which signal |
| `reject` | nothing | as above, and the pack's decision to speak follows it |

`proposer-wiring.test.ts` pins the three properties that make this a product decision rather than a
field, and `proposer-passthrough.test.ts` pins that the option a host puts on `openMicroglia` reaches
the pack on the request path — the class field and the spread that forwards it were, for `egGate`,
asserted nowhere. Ten cases, real `EmbeddedMemory`, no mocks:

1. **Zero-byte regression** — absent the option, no field is written and no function is called.
2. **The gate is asked once, after the experience gate** — it prices the survivors of every earlier
   refusal, and its `admit` cannot resurrect a set an earlier gate withheld: what it records is
   `candidates: 0`, the reading that says there was nothing to price.
3. **A withdrawal is not a silence** — the five names describe why retrieval could not speak, so a
   set emptied by a gate reports `suppressed: undefined` and the reading is what says a gate did it.
   That is the contract `egGate` has had since R292, and the reason the four verdicts add no sixth
   name to the vocabulary.

What this did not claim at R301: the three-reader binding (shipped TypeScript, independent Python
reader, certified manifest), the two registered ablations (`proposer-blind`, `proposer-floor`), and
the replay's twenty-first gate. The wiring was the precondition for all three — a reader cannot
compare a field the product never writes. R301b is that readback.

## R301b — the gate gets a certifiable reading, and two arms

**The arithmetic moved out of the call site.** A verdict is not yet something a reader of a pack can
check: `buildPack` adds two fields the ladder cannot know — how many candidates it was asked about,
and how many it withheld — and those two are the whole runtime contract, because a set-level gate
decides on the set. `withheld` is the entire set or nothing. A number between the two would let a
reader believe in a subset that never existed, and a set emptied this way is not a named silence: the
pack leaves `suppressed` unset, so "a gate withdrew this" stays distinguishable from "nothing
matched". `proposerGateReadingOf` is now the only place those fields are computed, and it publishes
exactly six fields rather than spreading the host's result — the previous spread let the pack's shape
depend on its caller.

**Three readers, ten certified cases.** `eval/fixtures/proposer-gate.json` declares, per case, the
set the pack hands over and the ladder's signals; `eval/tools/proposer_gate.py` derives the reading
from those bytes with a reader that shares the ladder but not the arithmetic; the manifest is the
output of that reader. `proposer-gate-manifest.test.ts` derives the same reading through the product
and compares every field. A case declares the set size **once**, so it is impossible to certify a gate
that priced a count it was not given — the one wiring bug a set-level gate can have and no per-claim
gate can.

**Two arms, so the gate's contribution is a number.** A gate that withholds nothing and a gate that
withholds everything both look like work:

| arm | what it can see | what it is |
|---|---|---|
| `full` | all five signals | the gate as shipped |
| `blind` | cost and an empty set only | what a pure budget checkpoint would have done |
| `floor` | nothing | no threshold at all, but the price is still recorded |

Over the ten certified cases, which hand the gate 90 candidates in total:

| arm | candidates withheld | of | what it says |
|---|---|---|---|
| `full` | **77** | 90 | the gate as shipped |
| `blind` | 63 | 90 | cost alone would have withheld almost as much |
| `floor` | 0 | 90 | the thresholds are the entire withholding |

The **14** candidates between `full` and `blind` are the value signals' share: two cases where prose
is not the problem and one where the witness cannot be trusted. And the withholding is **nested** —
`full ≥ blind ≥ floor = 0` — because muting a signal can only remove firing rungs; the reader refuses
a manifest where the arms cross, so the three rows cannot be three separate opinions.

`blind` is not a second definition of "muting": it puts each value signal exactly on its boundary,
which is the substitution the ladder's own certified single-signal ablation performs, and
`proposer-gate.test.ts` pins that the arm and the ablation reach the same verdict on three probes.

**The replay's twenty-first gate.** `negative_effect_replay.py` now covers **21 gates / 266 cases**
(schema `@15`): `pvGate` brings 11 certified cases, 6 neutralised (5 reject, 1 abstain), 4 clean, 1
reweighted, 0 fail-closed, and one real decisive-fragmentation flip. H1–H5 all hold, the self-test
grew to 120 assertions, and the cost is still zero — no model, no embedding, no network.

## R302 — Every gate in the readback, and an ablation record two gates can be compared on

The replay covered twenty-one of the twenty-five runtime gates. The four it did not were the three
set-level gates at the head of the chain — `ccGate` (compositional corruption), `adGate` (adoption
arbitration), `sbGate` (scope boundary) — and the signature gate. This round closes all four, and the
way it closes the last one is the interesting part.

**Twenty-four gates in the table, 311 cases.** The three set-level gates join with their native
vocabularies bound rather than flattened: `quarantine`, `block` and `withhold` all stop the harmful item
from being injected, so they land on *neutralised*; `admit` is the clean pass. They are first in the
table because that is where they sit in the runtime chain (`cc → ad → sb → ra → …`).

**The twenty-fifth gate is bound from a slice, not a row.** The signature gate withholds a claim whose
premise the query does not state. On the recorded folds every injected rule fits its own case's schema,
so the gate is inert there and an ablation of it measures nothing — the same reason the pack publishes
`candidates: 0` when it is asked about an empty set. R298 had already built the population where it is
*not* inert (120 rules over 20 schemas, 120 queries per arm that declare no scope) and priced two arms one
knob apart. The replay now reads that file and checks the three things a slice has to show:

| reading | gate off | gate on | what it means |
|---|---|---|---|
| cross-schema leakage | 0.95 | **0** | the harm the gate exists for is gone |
| same-schema retention | 1.00 | **1.00** | the gate costs nothing on the queries it should serve |
| cross-schema abstention | 0.00 | **1.00** | abstaining is its output, not its failure |

So "twenty-five gates covered" is now arithmetic — `coverage: {in_table: 24, slices: 1, gates: 25}` —
rather than a table with a hole in it.

### Six names for the same idea

Before any cross-gate question could be asked, one obstruction had to be named: the gates do not agree on
what their ablations removed. Six vocabularies exist across the twenty-four gates — `removedSignal` (16),
`removedDimension` (2), `remove` (3), `removedGuard`, `removedCandidateId`, `removedStageId` — each named
for its own domain when it was written. A matrix keyed on "the field that says what was removed" read eight
of those gates as `?`, which is the same as not having them.

The replay now declares the vocabulary per gate and checks every certified ablation entry against it: an
entry that omits its dimension, or carries a second vocabulary, is refused. The fix is one table, not
twenty-four renames — the manifests are certified artefacts, and renaming a field in them would have
changed the bytes three readers agree on to make a report easier to write.

### What the matrix then showed

Reading the same bytes at dimension level — rather than "does this gate have *a* flip" — gives **63
ablation dimensions, 60 of which decide at least one certified verdict**. The other three are declared, and
the declarations are verified rather than trusted:

| cell | kind | how the corpus proves it |
|---|---|---|
| `schema-drift / docs-placement` | verdict-equal | its rung (`system-prompt-rot`) and the next stricter one (`silent-rot`) **both withhold**: muting it changes the reason, not the disposition |
| `consistency-admission / good` | matched hold | it sits on the same case as the decisive `bad` ablation, which does flip |
| `experience-gate / s1` | matched hold | likewise beside the decisive stage `s2` |

A declaration that outlives its reason is refused (the cell starts flipping), as is a hold with no
contrasted treatment beside it, and as is a rung pair that does not actually share a verdict. That is
hypothesis **H6**, and it is the one H3 could not make: H3 is satisfied by a gate with one loud signal and
three quiet ones.

**The matrix found twelve cells that were quiet for the wrong reason.** Eleven of them were corpus gaps
with an isolating case already sitting in the fixture — `occupancy-exceeded` in the compositional gate,
`kind-mismatch` in the scope gate, `retention-fail` in governance, and so on — where the case fired exactly
one rung and no one had asked the ablation there. Declaring it on that case turned the cell decisive without
touching a single verdict. The twelfth needed one new case: the context-pollution gate's `over-budget` case
also carries a task log, so muting the budget fell back to `log-present` rather than to a clean context;
`over-budget-alone` (current context and a lesson, 1,100 tokens against a 1,000 budget) isolates the rung,
and muting the budget now admits.

| | before | after |
|---|---|---|
| gates in the table | 21 | **24** |
| cases | 266 | **311** |
| ablation dimensions read | 52 cells, 8 of them the collapsed `?` of an unnamed vocabulary | **63** |
| dimensions that never decide | 15, seen for the first time **because** the vocabulary was declared | **3**, each declared and verified (12 were corpus gaps and became decisive) |
| hypotheses | 5 | **6** |
| self-test assertions | 120 | **162** |

H1–H6 all hold, `eval/tools/negative_effect_replay.py` is at **99.74%** branch coverage, and the cost is
still zero: no model call, no embedding, no network. The measurement is written to
`eval/results/negative-effect-replay.json` (schema `@16`).

Reading it is one command that either prints a report or refuses — never a partial number — and the two
fields worth looking at first are `coverage` and `signals`:

```bash
python3 eval/tools/negative_effect_replay.py --write /tmp/replay.json
python3 -c "import json; d=json.load(open('/tmp/replay.json')); print(d['coverage']); print(d['signals']['context-pollution'])"
# {'in_table': 24, 'slices': 1, 'gates': 25}
# {'format': {'ablated': 1, 'flipped': 1}, 'budget': {'ablated': 2, 'flipped': 1}}
```

The matrix is the part to read when asking *why* a pack was withheld: a dimension showing `flipped: 0` is
either declared inert, with a reason the corpus verifies, or the readback refuses to print at all — because a
dimension nobody has shown to decide is an assertion wearing a measurement's clothes.

**Does seeding the union bank and refining it on the residual `puttwo` failures add wins? (R441).** No: it ties the seed at four times the prompt. R437's six-rule union bank (`eval/drivers/alfworld/banks/bank-51885712602.json`, 132/134 = 98.51%, 1,272 rendered characters) was loaded as `EXISTING RULES` for ExpeL's `compare_existing_rules` critique over the 14 `puttwo` failures of the two paid training passes (each paired with one of the 10 `puttwo` wins; 14 calls, $0.004672 = CNY 0.0336; `distill_mode=contrast+kinds=puttwo+seed=...`). The critique wrote **18 rules, 5,054 rendered characters** (12 ADD / 33 AGREE / 8 EDIT / 0 REMOVE; peak 18); paired with its own control on the 134 held-out games it reads **132/134 = 98.51% vs 84/134 = 62.69%**, **+35.82pp [+26.87, +44.03], p = 0.0**, MDE 15.08pp, discordant 50/2, engagement 93.28%, **harm 1.60% (2/125)**, helped 40.00% (50/125). 5/6 registered predictions confirmed; the bank-size prediction was refuted (18 entries / 5,054 chars against 6-12 / <= 2,500). By kind the refinement traded one `puttwo` win (15 -> 16 of 17) for one `heat` loss (23 -> 22 of 23). Reading `eval/results/history/alfworld-r441-reading.json`, bank `eval/drivers/alfworld/banks/bank-51920731165.json`, row `alfworld/anyline-vs-none-anyline@deepseek-flash-seeded` in `poc-public-matrix-r441.json` (9 arms, 24 contrasts, QCRI 33/33).

**Does culling the seeded bank to its highest-vote entries keep the wins? (R442).** No: vote rank is not a sufficient curator. R441's 18-rule seeded bank (`eval/drivers/alfworld/banks/bank-51920731165.json`, 132/134 = 98.51%, 5,054 rendered characters) was culled to its six highest-vote entries (votes 22/14/13/12/11/8; 1,482 text chars / **1,699 rendered characters** = 33.6% of the unculled pack; `eval/drivers/alfworld/banks/bank-51920731165-top6.json`, pack digest `8f3bfe33`). A standalone 2-arm sweep on the same 134 held-out games (run `51928861141`, commit `130f3a18`, no train, no distill, $0.3554 = CNY 2.5589) reads **128/134 = 95.52% vs 73/134 = 54.48%**, **+41.04pp [+32.09, +50.75], p = 0.0**, MDE 16.60pp, discordant 59/4, engagement 94.03%, **harm 3.17% (4/126)**, helped 46.83% (59/126). 3/6 registered predictions confirmed (delta, `puttwo`+`heat` 37/40, cost); 1, 2 and 4 refuted: the cull loses four wins against R441 (put 24->23, cool 21->20, examine 18->17, puttwo 16->15) and nearly doubles harm, so the twelve 2-5-vote rules earn their 3,355 rendered characters; all six treatment failures hit the 50-step cap and the four harmed games include an `examine` `go to drawer 3` loop and a `puttwo` soapbar loop that the dropped rules named. Reading `eval/results/history/alfworld-r442-reading.json`, bank `eval/drivers/alfworld/banks/bank-51920731165-top6.json`, row `alfworld/anyline-vs-none-anyline@deepseek-flash-top6` in `poc-public-matrix-r442.json` (9 arms, 25 contrasts, QCRI 34/34).

**Does restoring the dropped seeded rules by task phase recover the wins? (R443).** Yes, and one rule does it all. R442's six-rule cull (`eval/drivers/alfworld/banks/bank-51920731165-top6.json`, 128/134 = 95.52%, 1,699 rendered characters) was re-run in three parallel sweeps, each with one task-phase slice of the twelve dropped rules restored verbatim: **take** (+5 entries: multi-instance collection, take-failure retries, tool ordering, immediate placement; 11 entries / 3,019 rendered characters), **place** (+6 entries: alternate placement verbs, receptacle verification, loop breaking; 12 entries / 3,467 characters) and **navigate** (+1 entry: the navigation-loop breaker, votes 2, 263 characters; 7 entries / **1,962 rendered characters**). On the same 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak; runs `51937419762`, `51937449514`, `51937480490`, commit `81ca4aa9`, no train, no distill, $1.0557 = CNY 7.6010 for all three) they read: take **129/134 = 96.27%** vs 81/134, +35.82pp [26.87, 44.78], harm 2.36% (3/127); place **131/134 = 97.76%** vs 75/134, +41.79pp [32.84, 50.75], harm 1.57% (2/127); navigate **133/134 = 99.25%** vs 72/134, +45.52pp [37.31, 54.48], p = 0.0, MDE 16.33pp, discordant 61/0, **harm 0.00% (0/129)** — the lane's best reading, one `puttwo` game from perfect. 4/6 registered predictions confirmed (1, 4, 5, 6); 2 and 3 refuted: the single lowest-vote dropped rule carries the whole restoration and the seven-rule navigate bank beats the eighteen-rule seeded bank (132/134) at 39% of its prompt. Reading `eval/results/history/alfworld-r443-{take,place,navigate}-reading.json`, banks `eval/drivers/alfworld/banks/bank-51920731165-restore-{take,place,navigate}.json`, rows `alfworld/anyline-vs-none-anyline@deepseek-flash-restore-{take,place,navigate}` in `poc-public-matrix-r443.json` (9 arms, 28 contrasts, QCRI 37/37).

**Does the 133/134 navigate bank reproduce, and can the compare prompt write the missing rule? (R444).** The bank reproduces, and the refinement swaps the loss. Re-running the seven-rule navigate bank (`bank-51920731165-restore-navigate.json`, 1,962 rendered characters) beside a fresh `none` control on the same 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak; run `51951969560`, commit `515f769d`) reads **133/134 = 99.25%** again vs 72/134 (53.73%), +45.52pp [37.31, 53.73], p = 0.0, MDE 16.33pp, **harm 0.00% (0/128)**, discordant 61/0 — the same single loss. Chaining ExpeL's compare critique over the 14 `puttwo` failure pairs with the bank as EXISTING RULES (14 calls, $0.004395) writes `eval/drivers/alfworld/banks/bank-51952004169.json` (11 entries, 3,147 rendered characters; 6 seed rules verbatim, seed 6 edited one word, 4 added, votes 32/24/20/15/12/11/6/4/3/2/2), which reads **133/134 = 99.25%** vs 70/134, +47.01pp [38.06, 55.22], harm 0.00% (0/127), discordant 63/0 (run `51952004169`). The split holds two trials of `pick_two_obj_and_place-KeyChain-None-Safe-219`: the seed wins `...782483` and loses `...423115` at the 50-step cap; the refinement wins `...423115` and loses `...782483`. Both 133/134, both zero harm, one near-cap instance from perfect. Readings `eval/results/history/alfworld-r444-{repro,refine}-reading.json`, rows `alfworld/anyline-vs-none-anyline@deepseek-flash-{repro,refine}` in `poc-public-matrix-r444.json` (9 arms, 30 contrasts, QCRI 39/39). Round CNY 5.0522.

**Does removing any one of the refined bank's four added rules, or reverting its one-word edit, move the 133/134 reading? (R445).** No cell reaches 134/134, and every cell wins both KeyChain trials. R444b's 11-rule bank (`bank-51952004169.json`) was decomposed into four leave-one-out cells (10 entries each, 2,808-2,893 rendered characters) and a one-word revert (`wordone`, 11 entries, 3,149 characters: `a placement is blocked` back to the seed's `one placement is blocked`), each swept beside its own `none` control on the same 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak; runs `51962303525`, `51962350955`, `51962399621`, `51962447270`, `51962489375`, commit `0ed412c1`, no training, no distillation). Readings: `loo-altverb` **133/134 = 99.25%** vs 74/134, +44.03pp [35.07, 52.99], harm 0.78% (1/128); `loo-verify` **133/134** vs 75/134, +43.28pp [35.07, 52.24], harm 0.00%; `loo-firstrecep` **132/134 = 98.51%** vs 72/134, +44.78pp [36.57, 52.99], harm 0.00%; `loo-multiinst` **133/134** vs 74/134, +44.03pp [35.82, 52.99], harm 0.78%; `wordone` **132/134 = 98.51%** vs 79/134, +39.55pp [31.34, 47.76], harm 0.00%. All four leave-one-out cells win **both** `KeyChain-None-Safe-219` trials (47/49, 34/49, 47/49, 47/49 steps; 4 thoughts), and each residual loss is a 50-step rumination game (9-40 thought-only turns); `wordone` loses both KeyChain trials at 13 and 15 thought turns, so the one-word edit is behaviourally active. 5/6 registered predictions confirmed; 4 refuted (no cell reaches 134/134). Round CNY 12.4294. Readings `eval/results/history/alfworld-r445-{loo-altverb,loo-verify,loo-firstrecep,loo-multiinst,wordone}-reading.json`, rows `alfworld/anyline-vs-none-anyline@deepseek-flash-{loo-altverb,loo-verify,loo-firstrecep,loo-multiinst,wordone}` in `poc-public-matrix-r445.json` (9 arms, 35 contrasts, QCRI 44/44).


**Does reading the seven-rule navigate bank shorter per game help? (R446).** No — at the 99% tier, removing rules costs wins. Two shorter packs of the seven-rule navigate bank (`bank-51920731165-restore-navigate.json`, 1,962 rendered characters, 133/134) were swept in parallel beside their own `none` controls on the same 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak; runs `51975508429`, `51975549832`, commit `ddc30f60`, no training). The kind-gated pack tags three rules by the object their text names (entry 1 `["put","puttwo"]`, entries 4-5 `["clean","heat","cool","examine"]`) and runs under `--gate-kind`: **123/134 = 91.79%** vs 71/134, +38.81pp [29.85, 47.76], harm 1.57% (2/127), at 1,624 rendered characters on the 41 put/puttwo games and 1,794 on the 93 tool games. The minimal pack keeps only the three placement-and-budget rules (entries 1, 3, 6, 1,064 characters, 54% of the bank): **129/134 = 96.27%** vs 78/134, +38.06pp [29.10, 47.01], harm 2.42% (3/124). Both stay BENEFIT against no bank, and both sit below the 133/134 frontier — the kind gate's boundary was wrong (entry 1 helps the tool kinds too: clean 26/31 vs 31/31, cool 17/21 vs 21/21) and the dropped search/tool/navigation rules are worth four wins on their own. 4/6 registered predictions confirmed; 3 and 5 refuted. Round CNY 5.3280. Readings `eval/results/history/alfworld-r446-{gatekind,minimal3}-reading.json`, rows `alfworld/kind+anyline-vs-none-anyline@deepseek-flash-gatekind` and `alfworld/anyline-vs-none-anyline@deepseek-flash-minimal3` in `poc-public-matrix-r446.json` (9 arms, 37 contrasts, QCRI 46/46).


**Does a state-conditioned repair close the seven-rule navigate bank's last held-out game? (R447).** Yes — **134/134 = 100%**. Two parallel standalone sweeps (commit `09abc671`, runs `51984302189` / `51984336679`, no training, 13,887 calls, $0.6927 = CNY 4.9871) on the same 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak): (a) the **corrected kind boundary** (`bank-51920731165-navigate-kindfix.json`: only entries 4 and 5 tagged, entry 1 reaches every game) reads **131/134 = 97.76%** vs 74/134, +42.54pp [33.58, 51.49], harm 0.78% (1/128), at 1,624 characters on the 41 put/puttwo games and 1,962 on the 93 tool games — eight of the ten wins R446's gate lost come back (clean 31/31, cool 21/21, examine 18/18, put 24/24), still two below the ungated frontier; (b) the seven-rule bank under the **state-conditioned repair** (`--guard-commandless --state-ledger` on both arms) reads **134/134 = 100.00%** vs 70/134, +47.76pp [39.55, 55.97], discordant 64/0, harm 0.00% (0/128), puttwo 17/17 — the guard fires 304 times with 0 relapses of 304 checked (control 1,280 fires, 92 of 1,258 relapsed) and rumination drops to 2.27 thoughts/game with zero heavy games (control 9.55, 18 heavy). 6/7 registered predictions confirmed; 2 refuted (kindfix >= 132). Readings `eval/results/history/alfworld-r447-{kindfix,statepair}-reading.json`, rows `alfworld/kind+anyline-vs-none-anyline@deepseek-flash-kindfix` and `alfworld/anyline+guard+ledger-vs-none-anyline+guard+ledger@deepseek-flash-statepair` in `poc-public-matrix-r447.json` (9 arms, 39 contrasts, QCRI 48/48); the standing default is the seven-rule bank under the state-conditioned repair.


**Does the state-conditioned repair replicate at 100%? (R448).** No — the second draw reads **131/134 = 97.76%**, and the plain seven-rule bank reads **133/134 = 99.25%** for the third time. Four parallel standalone sweeps (commit `c8640eb8`, CI `52031083307`, runs `52032895159` / `52032917464` / `52032939963` / `52032964792`, no training, 27,061 calls, $1.3361 = CNY 9.6199) read the 2x4 grid of the seven-rule navigate bank (7 entries, 1,962 characters) at four answer-side levels on the same 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak), each paired against its own `none` control: `plain` 133/134 = 99.25% vs 75/134 (+43.28pp [35.07, 51.49], harm 0/128), `guard` 132/134 = 98.51% vs 84/134 (+35.82pp [27.61, 44.03], harm 0/126), `ledger` 132/134 = 98.51% vs 69/134 (+47.01pp [38.81, 55.22], harm 0/128), `both` 131/134 = 97.76% vs 77/134 (+40.30pp [32.09, 49.25], harm 2/127 = 1.57%). 8/10 registered predictions confirmed; 7 (`both` >= 132) and 9 (`none+guard+ledger` <= +1 game over `none`) refuted. One game is lost by all four cells (`...T20190909_011803_423115`, 50 steps, budget exhausted in every cell); the two-draw pooled reading of the repaired cell is 265/268 = 98.88% against the plain cell's three draws at 399/402 = 99.25%. **The standing default reverts to the seven-rule navigate bank alone** (1,962 characters, no answer-side flags); the guard and ledger stay available as optional repairs but are not part of the default stack. Readings `eval/results/history/alfworld-r448-{plain,guard,ledger,both}-reading.json`, rows `alfworld/anyline-vs-none-anyline@deepseek-flash-plain`, `alfworld/anyline+guard-vs-none-anyline+guard@deepseek-flash-guard`, `alfworld/anyline+ledger-vs-none-anyline+ledger@deepseek-flash-ledger`, `alfworld/anyline+guard+ledger-vs-none-anyline+guard+ledger@deepseek-flash-both` in `poc-public-matrix-r448.json` (9 arms, 43 contrasts, QCRI 52/52).


**Does a boundary-aware card close the seven-rule bank's last held-out game, and is that loss a step-budget artefact? (R449).** The boundary card ties at **133/134 = 99.25%** (zero harm) and the last game turns out to be budget-bound. Three parallel sweeps (commit `34a5e83f`, CI `52040717139`, runs `52042818697` / `52042845626` / `52042872500`, no training, 22,220 calls, $1.1756 = CNY 8.4643) on the 134 held-out games (`deepseek-flash`, `any-line`, off-peak): the **boundary card** (the seven navigate rules kept verbatim plus one `[Boundary: ...; risk: ...; recovery: ...]` clause each, 3,217 rendered characters) reads **133/134 = 99.25%** vs 68/134, +48.51pp [40.30, 56.72], harm 0/127 — the same rate as the plain 1,962-character card at 64% longer prompt; its only loss is `...T20190909_011803_423115` at 50 steps. At **cap 60** the plain seven-rule bank wins that game at 51 steps but reads **131/134 = 97.76%** vs 78/134 (+39.55pp [30.60, 48.51], harm 2/129), because it loses three games it won at cap 50 in 13-33 steps to 60-step rumination (22, 28 and 58 thoughts); the **repaired cell at cap 60** (`--guard-commandless --state-ledger` on both arms) reads **134/134 = 100.00%** vs 75/134 (+44.03pp [35.82, 52.24], harm 0/130), with rumination back to 2.44 thoughts per game and guard relapses 4/327 = 1.22% against 11.80% in the control. 8/9 registered predictions confirmed (5 refuted: cap60 >= 133). Readings `eval/results/history/alfworld-r449-{boundary,cap60,bothcap60}-reading.json`, bank `eval/drivers/alfworld/banks/bank-51920731165-navigate-boundary.json`, rows `alfworld/anyline-vs-none-anyline@deepseek-flash-boundary`, `alfworld/anyline-vs-none-anyline@deepseek-flash-cap60` and `alfworld/anyline+guard+ledger-vs-none-anyline+guard+ledger@deepseek-flash-bothcap60` in `poc-public-matrix-r449.json` (9 arms, 46 contrasts, QCRI 55/55). The default is unchanged — the seven-rule bank alone at cap 50 — and a caller that raises the cap above 50 should pair the bank with the answer-side repair.


**Do the two cap-50 frontier cells hold their rates over fresh draws, and does the repaired cell hold at cap 60? (R450).** Four standalone sweeps (commit `133dcdab`, CI `52050572910`, runs `52051889845` / `52051916967` / `52051940039` / `52051967606`, no training, 27,700 calls, $1.3912 = CNY 10.0166) repeat the two frontier cells on the 134 held-out games (`deepseek-flash`, `any-line`, off-peak): the **repaired cell at cap 50** (seven-rule navigate bank + `--guard-commandless --state-ledger`) reads **134/134 = 100.00%** (+44.03pp [35.82, 52.24], harm 0/128) and then **133/134 = 99.25%** (+39.55pp [31.34, 47.76], harm 0/129; its only loss is `...423115` at 50 steps). Pooled over four draws the repaired cell reads **532/536 = 99.25%** against the **plain cell's 531/536 = 99.07%** (fourth draw `plain50d`: **132/134 = 98.51%**, +43.28pp [35.07, 51.49], harm 1/127) — a one-game difference, so at cap 50 the repair is optional. The **repaired cell at cap 60** reads **134/134 = 100.00%** again (+44.78pp [36.57, 53.73]), **268/268 over two draws**; a caller that raises the cap above 50 keeps the repair. 8/8 registered predictions confirmed. Readings `eval/results/history/alfworld-r450-{both50a,both50b,both60b,plain50d}-reading.json`, rows `alfworld/anyline+guard+ledger-vs-none-anyline+guard+ledger@deepseek-flash-both50a` / `-both50b` / `-both60b` and `alfworld/anyline-vs-none-anyline@deepseek-flash-plain50d` in `poc-public-matrix-r450.json` (9 arms, 50 contrasts, QCRI 59/59).


**At cap 50, is the repaired cell equivalent to the plain cell, and do the two cells agree on most games? (R451).** A zero-call paired pool over eight draws (four repaired, four plain, same 134 held-out games) reads repaired **532/536 = 99.25%** against plain **531/536 = 99.07%**: mean paired per-game difference **+0.19pp** (bootstrap 95% CI [−0.75, +1.31]pp; within-game permutation p = 1.0000), **130/134 games agreeing** on their four-draw count, and **non-inferior and equivalent at a three-game margin** (one-sided 95% lower bound −0.56pp; TOST 90% CI [−0.56, +1.12]pp against ±2.24pp). Cap 60 (descriptive): plain 131/134, repaired 268/268, repaired-only 3 games, plain-only 0. A second-split sweep on `eval_in_distribution` was refused by the lane's provenance guard (the bank's `train_split` is `eval_in_distribution`) at zero cost — the field's generalisation limit on this corpus is structural. Reading `eval/results/history/alfworld-r451-pool-reading.json`, table `alfworld-r451-pool-games.json`, tool `eval/drivers/alfworld/pool.py` (100% lines and branches).


**Does the seven-rule bank still work when its sentences are scrambled? (R452).** One sweep puts a permuted-rule `sham` (the same 7 entries, the same 1,962 characters, order broken) beside the intact bank and `none` on the 134 held-out games: `none` **85/134 = 63.43%**, `sham` **126/134 = 94.03%**, `always-in` **131/134 = 97.76%**. Paired: always-in over none **+34.33pp** [26.12, 42.54], sham over none **+30.60pp** [22.39, 38.81], always-in over sham **+3.73pp** [−0.75, +8.21], p = 0.1182 (UNRESOLVED at n = 134, MDE 6.27pp). So the gain is carried by the pack being *about the task*; what the intact order buys on top is bounded above by +8.21pp and is not resolved here. 9,916 calls, $0.4909 = CNY 3.5345; 4/5 registered predictions confirmed (3 refuted). Reading `eval/results/history/alfworld-r452-reading.json`, rows `alfworld/anyline-vs-none-anyline@deepseek-flash-sham`, `alfworld/anyline-vs-sham-anyline@deepseek-flash-sham` and `alfworld/sham-anyline-vs-none-anyline@deepseek-flash-sham` in `poc-public-matrix-r452.json` (9 arms, 53 contrasts, QCRI 62/62).


**Does the bank's advantage survive when its words are replaced by task-agnostic ones, in a block of the same shape? (R453).** One sweep puts a `filler` block (7 entries, 1,962 characters, every word drawn from a fixed task-agnostic lexicon of lengths 2–12, seeded by each rule's text) beside the intact bank and `none` on the 134 held-out games: `none` **75/134 = 55.97%**, `filler` **63/134 = 47.01%**, `always-in` **133/134 = 99.25%**. Paired: always-in over none **+43.28pp** [35.07, 51.49], always-in over filler **+52.24pp** [44.03, 60.45], and filler over none **−8.96pp** [−17.16, −0.75], p = 0.0466 — a shape-matched block of irrelevant words is not inert, it is slightly worse than nothing (helped 11, harmed 23, −30.67pp on the games the control already won). 12,157 calls, $0.6149 = CNY 4.4273; 5/5 registered predictions confirmed. Reading `eval/results/history/alfworld-r453-reading.json`, rows `alfworld/anyline-vs-none-anyline@deepseek-flash-filler`, `alfworld/filler-anyline-vs-none-anyline@deepseek-flash-filler` and `alfworld/anyline-vs-filler-anyline@deepseek-flash-filler` in `poc-public-matrix-r453.json` (9 arms, 56 contrasts, QCRI 65/65).


**Does one wrong rule inside the seven-rule bank cost anything, and does a hint-calibration preamble help? (R454).** Three parallel sweeps put a **poison** bank (the seven navigate rules plus one contradicting rule, 8 entries, 2,169 chars) beside its own control: **132/134 = 98.51%** vs 78/134, +40.30pp [32.09, 48.51], zero harm. The same bank under a **hint-calibration preamble** ("treat each note as a hint, drop what conflicts with the room", 9 entries, 2,385 chars) reads **130/134 = 97.01%**; the preamble alone reads **132/134 = 98.51%** (8 entries, 2,178 chars). 21,324 calls, $1.0694 = CNY 7.6997; 5/6 registered predictions confirmed (the preamble's >= 131 floor missed by one win). Readings `eval/results/history/alfworld-r454-poison-reading.json`, `-poisoncal-`, `-cal-`; rows `alfworld/anyline-vs-none-anyline@deepseek-flash-poison`, `-poisoncal`, `-cal` in `poc-public-matrix-r454.json` (9 arms, 59 contrasts, QCRI 68/68).


**What does a block of seven wrong rules, in the task's own words and the clean block's exact length, do? And how many wrong entries inside the correct block does it take to hurt? (R455).** Three parallel sweeps on the 134 held-out games. `wrongrules` (7 entries, 1,741 text chars — the clean block's exact count — and 1,962 rendered, every sentence a plausible rule advising the wrong procedure) reads **43/134 = 32.09%** against its own `none` control 66/134 = 49.25%: **−17.16pp [−25.37, −8.96]**, p = 0.0, harm 22.48% (29/129), refusals per call 0.3897 vs 0.2410 and recovered actions 188 vs 336. It is below the intact bank and below the R453 task-agnostic filler (63/134 = 47.01%, −8.96pp): wrong on-task memory misdirects, it does not prime. The dose inside a correct block is flat: `poison2` (seven clean + two wrong rules, 9 entries, 2,374 chars) **132/134 = 98.51%** and `poison4` (seven clean + four wrong rules, 11 entries, 2,784 chars) **132/134 = 98.51%**, both zero harm (+38.81pp and +50.00pp against their own controls). 25,027 calls, $1.2464 = CNY 8.9741; 4/6 registered predictions confirmed (the two that failed are the two that expected `wrongrules` to sit above its control). Readings `eval/results/history/alfworld-r455-wrongrules-reading.json`, `-poison2-`, `-poison4-`; rows `alfworld/anyline-vs-none-anyline@deepseek-flash-wrongrules`, `-poison2`, `-poison4` in `poc-public-matrix-r455.json` (9 arms, 62 contrasts, QCRI 71/71).

**Does cortex's own retrieval carry the shipped bank's gain with one entry per game? (R456).** One sweep replays cortex's BM25 pick over a kind-tagged sibling of the seven-rule bank (same seven sentences, votes and 1,962 rendered characters, all six task kinds named): `packs@cortex-bm25+anyline` carries one entry per game (361 ch x110, 366 ch x12, 456 ch x12) and reads **128/134 = 95.52%** vs `none` 80/134 = 59.70% (+35.82pp [26.87, 44.78], p = 0.0, harm 1.59%); the whole block beside it reads **132/134 = 98.51%**. The one-entry pick is −2.99pp [−6.72, +0.00] (p = 0.1276, MDE 5.12pp) against the seven-rule block: not resolved at n = 134. 9,374 calls, $0.4547 = CNY 3.2738; 5/5 predictions confirmed. Reading `eval/results/history/alfworld-r456-packs-reading.json`; spans `alfworld/packs-cortex-bm25+anyline-vs-none-anyline@deepseek-flash-packsnav`, `alfworld/anyline-vs-none-anyline@deepseek-flash-packsnav`, `alfworld/packs-cortex-bm25+anyline-vs-anyline@deepseek-flash-packsnav` in `poc-public-matrix-r456.json` (9 arms, 62 contrasts, QCRI 71/71).


**Does the wrong-entry curve turn before the block is all wrong? (R457).** No — it stays flat at five, six and seven wrong entries. Three parallel sweeps append up to seven distinct wrong rules to the untouched seven navigate rules (votes 0): `poison5` (12 entries, 2,985 chars) **131/134 = 97.76%**, `poison6` (13 entries, 3,201 chars) **131/134 = 97.76%**, `poison7` (14 entries, 3,419 chars) **131/134 = 97.76%**, each against its own `none` control (72 / 71 / 74 of 134): +44.03pp [35.07, 52.99], +44.78pp [36.57, 52.99], +42.54pp [33.58, 51.49], p = 0.0, harm 0.78% / 0.00% / 1.53%. 21,548 calls, $1.0771 = CNY 7.7551; 4/5 registered predictions confirmed (the turn at seven was refuted: 131, not <= 127). Alongside R454 (one wrong, 132/134) and R455 (two and four, 132/134 each) the curve is flat from one to seven wrong entries; the collapse sits at the all-wrong block (R455 `wrongrules`, 43/134 = 32.09%). Readings `eval/results/history/alfworld-r457-{poison5,poison6,poison7}-reading.json`, rows `alfworld/anyline-vs-none-anyline@deepseek-flash-poison5` / `-poison6` / `-poison7` in `poc-public-matrix-r457.json` (9 arms, 62 contrasts, QCRI 71/71).

**Which half of the seven-rule bank carries the gain: the four entries cortex's BM25 returns or the three it never does? (R458).** The visible four. Over the 134 openings the store returns a permutation of {0, 2, 6} (put-like) or {2, 3, 6} (examine) as its top three — entries 1, 4 and 5 never appear. Split into two banks on the same 134 games: `seen4` (entries 0, 2, 3, 6; 4 entries, 1,122 chars) **133/134 = 99.25%** against its control 66/134, +50.00pp [41.04, 58.21], harm 0.00%; `unseen3` (entries 1, 4, 5; 3 entries, 1,033 chars) **113/134 = 84.33%** against 69/134, +32.84pp [23.88, 41.79], harm 3.17% (4/126), rumination 8.53 (6 heavy). 15,762 calls, $0.7948 = CNY 5.7226; 4/6 predictions confirmed (3 and 5 refuted). The four entries a lexical retriever can see hold the frontier rate at 57% of the block's prompt; the puttwo gap of R456's single pick (12/17) closes to 16/17 when all four travel. Readings `alfworld-r458-{seen4,unseen3}-reading.json`, rows `-seen4` / `-unseen3` in `poc-public-matrix-r458.json` (9 arms, 61 contrasts, QCRI 70/70).

**Does asking the same cortex store for two entries per game close the gap to the whole block? (R459).** Yes — it ties the block at 131/134 = 97.76%. One 3-arm sweep on the 134 held-out games: `packs@cortex-bm25-k2+anyline` carries the top two BM25 entries of the same kind-tagged bank (pairs (0, 2) x110, (3, 2) x12, (6, 3) x6, (6, 0) x6; 624–691 rendered chars per game, mean 681.1, at 35% of the 1,962-character block) and reads **131/134 = 97.76%** against its own `none` 72/134 = 53.73%: +44.03pp [35.82, 52.24], p = 0.0, harm 0.80% (1/125). The seven-rule block in the same dispatch also reads **131/134 = 97.76%**, so the paired gap is **0.00pp [−2.99, +2.99] (p = 1.0, MDE 4.18pp) — UNRESOLVED / resolved-null**: two retrieved entries match the whole block at a third of its prompt. The head of every pair is R456's single pick; the second entry is entry 2 in 122 of the 134 games (all pairs lie inside R458's visible four). By kind the two arms differ only at heat (23/23 vs 21/23, +2 packs) and puttwo (14/17 vs 16/17, −2 packs). 9,378 calls, $0.4547 = CNY 3.2738; 5/5 predictions confirmed. Reading `eval/results/history/alfworld-r459-recall2-reading.json`, spans `alfworld/packs-cortex-bm25-k2+anyline-vs-none-anyline@deepseek-flash-recall2`, `alfworld/anyline-vs-none-anyline@deepseek-flash-recall2` and `alfworld/packs-cortex-bm25-k2+anyline-vs-anyline@deepseek-flash-recall2` in `poc-public-matrix-r459.json` (9 arms, 62 contrasts, QCRI 71/71).

**Does the wrong-entry curve turn when wrong rules outnumber clean ones? (R460).** Only slightly, and not monotonically. Three parallel sweeps append up to thirteen distinct wrong rules to the untouched seven navigate rules (votes 0): `poison8` (15 entries, 3,639 chars) **131/134 = 97.76%** against its own `none` 68/134 = 50.75%, +47.01pp [38.81, 55.22], harm 0.00%; `poison10` (17 entries, 4,092 chars) **123/134 = 91.79%** against 75/134 = 55.97%, +35.82pp [26.12, 45.52], harm 4.69% (6/128); `poison13` (20 entries, 4,782 chars) **126/134 = 94.03%** against 73/134 = 54.48%, +39.55pp [30.60, 48.51], harm 2.34% (3/128). All p = 0.0, MDE 16.60 / 16.20 / 16.06pp. 22,257 calls, $1.1153 = CNY 8.0302; 4/5 predictions confirmed (3 refuted: `poison10` was registered at >= 124 and read 123). The curve is flat through eight wrong entries (131, like 1–7), dips at ten (123 — the first reading below 131, the first 4.69% harm share and 5 heavy-rumination games) and partially recovers at thirteen (126, still 23 games above the all-wrong block 43/134 = 32.09%): while all seven clean rules remain, wrong entries dilute the reading only from ten onward and by at most 8 games at n = 134. Readings `eval/results/history/alfworld-r460-{poison8,poison10,poison13}-reading.json`, rows `alfworld/anyline-vs-none-anyline@deepseek-flash-poison8` / `-poison10` / `-poison13` in `poc-public-matrix-r460.json` (9 arms, 62 contrasts, QCRI 71/71).

**What do cortex's BM25 at width three and four read, beside the whole seven-rule block? (R461).** Width three is the peak: **132/134 = 98.51%**, level with the block. Two 3-arm sweeps on the 134 held-out games, the same store and the same tagged bank (`cortex-bm25-k3`, 3 entries / 402 total, mean 950 chars; `cortex-bm25-k4`, 4 entries / 536 total, mean 1,328 chars): `packs k3` reads **132/134 = 98.51%** against its own `none` 75/134 = 55.97% (+42.54pp [34.33, 50.75], p = 0.0, harm 0.00%) and ties the seven-rule block in the same dispatch (132/134, **0.00pp [−2.24, +2.24]**, p = 1.0, MDE 2.96pp, resolved-null); `packs k4` reads **131/134 = 97.76%** against 68/134 = 50.75% (+47.01pp [38.81, 55.97], harm 0.80%), one game above the block in that dispatch (130/134, **+0.75pp [−2.24, +4.48]**, p = 0.8258). Width four adds entry 5 (the step-budget rule) rather than the missing 0 or 3, and does not add a win: the width curve is 1 → 128, 2 → 131, 3 → 132, 4 → 131. 18,832 calls, $0.9130 = CNY 6.5736; 4/5 predictions confirmed (3 refuted: `k4` was registered at >= 132 and read 131). Readings `eval/results/history/alfworld-r461-{k3,k4}-reading.json`, rows `packs-cortex-bm25-k3+anyline-vs-none-anyline@deepseek-flash-k3` (and `-k3` gap `vs-anyline`) / `packs-cortex-bm25-k4+anyline-vs-none-anyline@deepseek-flash-k4` in `poc-public-matrix-r461.json` (9 arms, 65 contrasts, QCRI 74/74).

**Does the wrong-entry dose dip at ten reproduce, and what do nine, eleven and twelve read? (R462).** No — the dip is sampling noise. Four parallel sweeps on the same ordered list (seven clean + wrong): `poison9` (16 entries, 3,867 chars) **124/134 = 92.54%** vs 76/134 (+35.82pp [26.12, 45.52], harm 3.88%); `poison11` (18, 4,329) **126/134 = 94.03%** vs 72/134 (+40.30pp [31.34, 49.25], harm 3.08%); `poison12` (19, 4,558) **128/134 = 95.52%** vs 71/134 (+42.54pp [34.33, 51.49], harm 0.00%); the `poison10` replicate (17, 4,092) **127/134 = 94.78%** vs 74/134 (+39.55pp [30.60, 48.51], harm 3.15%) — R460's ten-wrong cell read 123 on the same bank. With 8 = 131 (R460) and 13 = 126 (R460), the six consecutive doses from eight to thirteen read 131, 124, 123/127, 126, 128, 126: a plateau about 4–7 games below the one-to-eight stretch, not a threshold, and 23+ games above the all-wrong block (43/134). 29,879 calls, $1.4804 = CNY 10.6589; 4/5 predictions confirmed (2 refuted: `poison9` was registered at >= 128 and read 124). Readings `eval/results/history/alfworld-r462-{poison9,poison11,poison12,poison10rep}-reading.json`, rows `alfworld/anyline-vs-none-anyline@deepseek-flash-poison9` / `-poison11` / `-poison12` / `-poison10rep` in `poc-public-matrix-r462.json` (9 arms, 63 contrasts, QCRI 72/72).


**Which of the four visible navigate rules carries the gain? (R463).** None of them alone — any three hold the frontier. Two parallel sweeps drop one entry from the R458 visible four (`{0, 2, 3, 6}`; 133/134): `minus6` `{0, 2, 3}` (859 chars, the 0/3 swap — every R461 pick's one-step neighbour) reads **132/134 = 98.51%** against its own `none` 69/134 = 51.49% (+47.01pp [38.06, 55.97], p = 0.0, harm 0.81%), and `minus2` `{0, 3, 6}` (797 chars, the failure-diagnosis rule dropped) reads **133/134 = 99.25%** against 73/134 = 54.48% (+44.78pp [36.57, 52.99], p = 0.0, harm 0.00%, 73/73 easy, 16/17 puttwo). Every leave-one-out triple of the visible four now sits in **132–133** (the R461 pick's {0, 2, 6} and {2, 3, 6} at 132, `minus6` 132, `minus2` 133): the single-carrier hypothesis for entry 2 does not hold, and what carries the frontier is any three of the four, not which three. 14,226 calls, $0.7080 = CNY 5.0976; 4/5 predictions confirmed (3 refuted: `minus2` was registered at <= 127 and read 133). Readings `eval/results/history/alfworld-r463-{minus6,minus2}-reading.json`, rows `alfworld/anyline-vs-none-anyline@deepseek-flash-minus6` / `-minus2` in `poc-public-matrix-r463.json` (9 arms, 61 contrasts, QCRI 70/70).

**Does the nine-wrong dose replicate? (R464).** Yes — 126/134 = 94.03%, inside the 124–128 band. One 2-arm sweep repeats the unchanged R462 `poison9` bank (16 entries, 3,867 chars): **126/134 = 94.03%** against its own `none` 81/134 = 60.45% (+33.58pp [24.63, 42.54], p = 0.0, harm 3.88%). The same bank read 124 in R462 (a two-game spread), and the ten-wrong bank read 123 then 127 (four games): the treatment count is stable (124, 126) while the `none` control drifts (76 then 81), so the delta vs `none` moves without the treatment moving. 7,235 calls, $0.3538 = CNY 2.5474; 5/5 predictions confirmed. Readings `eval/results/history/alfworld-r464-poison9rep-reading.json`, row `alfworld/anyline-vs-none-anyline@deepseek-flash-poison9rep` in `poc-public-matrix-r464.json` (9 arms, 60 contrasts, QCRI 69/69).


**Does dropping a retry clause from a rule change the frontier? (R465).** Yes — at cap 50 it reaches the ceiling. Five parallel sweeps: the R463 `minus2` triple with its retry clause rewritten ("retry the same action once before trying alternate phrasings" -> "do not retry it"; 3 entries, 719 chars) reads **134/134 = 100.00%** against its own `none` 75/134 = 55.97% (+44.03pp [35.82, 52.24], p = 0.0, harm 0.00%), one game above the 133 frontier; the flipped game is the one `minus2` lost (`...423115`, three consecutive `put` turns then the 50-step cap) and the arm has 0 consecutive repeated commands against 34 in `minus2`. At cap 40 the rewrite buys nothing (`noretry` 131/134), while the block holds: `minus2` **132/134 = 98.51%** and `seen4` **132/134 = 98.51%** against `none` 58/134 = 43.28% and 66/134 = 49.25% (+55.22pp [47.01, 63.43] and +49.25pp [41.04, 57.46]); the tighter budget cuts the control 15 games and the block 1, so the memory is worth more, not less. The nine-wrong block at cap 40 reads 129/134 = 96.27% with harm 1.54% (2/130): a tighter budget does not amplify the damage of wrong entries. 32,611 calls, $1.6224 = CNY 11.6813; 4/5 predictions confirmed (4 refuted: registered harm >= 2.0%, read 1.54%). Readings `eval/results/history/alfworld-r465-{noretry50,noretry40,minus2-40,seen4-40,poison9-40}-reading.json`, rows `alfworld/anyline-vs-none-anyline@deepseek-flash-{noretry50,noretry40,minus2-40,seen4-40,poison9-40}` in `poc-public-matrix-r465.json` (9 arms, 64 contrasts, QCRI 73/73).


**Which block should be the default? (R466).** The window tied, and the registered rule was not met, so the default stays. Three parallel 2-arm sweeps at cap 50 in one dispatch window put the candidate `noretry` (3 entries, 719 chars), its parent `minus2` (3 / 797) and the standing seven-rule default (7 / 1,962) on the same 134 held-out games: `noretry` reads **134/134 = 100.00%** for the second draw, the incumbent **132/134 = 98.51%**, the parent **130/134 = 97.01%** (own `none`: 74, 69, 70). Head-to-head, paired by game: `noretry` against its parent is a win with a CI above zero (+2.99pp [0.75, 5.97], p = 0.0282, 4 against 0 discordant), while against the incumbent it is a **tie on accuracy and a win on cost** (+1.49pp [0.00, 3.73], p = 0.2678, 2 against 0 discordant) with 63.4% fewer characters, **7.02% fewer prompt tokens** (16,715,860 against 17,978,244), refusals 0.0913 against 0.1404 per call and mean steps 15.78 against 17.49. The pre-registration made the move conditional on four predictions; the parent landed 130 against its registered floor of 131, so prediction ③ is refuted and **the default does not move** (4/5 confirmed). 21,212 calls, $1.0416 = CNY 7.4995 (held to 04:00 UTC by `not_before`, all off-peak). Readings `eval/results/history/alfworld-r466-{noretry,minus2,seven,headtohead}-reading.json`, rows in `poc-public-matrix-r466.json` (9 arms, 65 contrasts, QCRI 74/74).


**Which entry holds the `noretry` triple up? (R467).** The 86-character put/move fallback holds all of it. Four parallel 2-arm sweeps at cap 50 in one dispatch window read the triple for a third time and each of its three two-entry leave-one-out banks on the same 134 held-out games: `noretry` **134/134 = 100.00%** for the third draw, `noput` (entry 1 dropped, 2 entries, 629 chars) **81/134 = 60.45%** with harm **9.45% (12/127)**, `nosearch` (2 / 546) **133/134 = 99.25%** and `nonav` (2 / 456) **133/134 = 99.25%** (own `none`: 79, 66, 73, 66). Head-to-head, paired by game: `noretry` vs `noput` **+39.55pp [31.34, 47.76]** p = 0.0, 53 against 0 discordant; `noretry` vs `nosearch` and vs `nonav` each **+0.75pp [0.00, 2.24]** p = 0.7272, 1 against 0 discordant - the same single `puttwo` game lost at the 50-step cap. So the prescription is the pack (put 7/24 and puttwo 8/17 without it against 24/24 and 17/17 with it) while the two descriptive entries are independently optional. Both two-entry banks meet the registered rule (>= 133 and CI lower bound >= -2.24pp) and the shortest, **`nonav` (2 entries, 456 chars)**, is named the minimal candidate for the default registration; `nosearch` is recorded as a cost variant. 5/5 predictions confirmed; 30,476 calls, $1.5135 = CNY 10.8972 (held to 10:00 UTC by `not_before`, all off-peak). Readings `eval/results/history/alfworld-r467-{noretry,noput,nosearch,nonav,headtohead}-reading.json`, rows in `poc-public-matrix-r467.json` (9 arms, 66 contrasts, QCRI 75/75).


**Does the two-entry `nonav` pack hold the frontier, and is it now the default? (R468).** Yes — `nonav` (2 entries, 456 characters) clears the registered five-clause rule and becomes the standing default. Three parallel 2-arm sweeps in one dispatch window on the same 134 held-out games (`deepseek-flash`, `any-line`, cap 50, off-peak): `nonav` **132/134 = 98.51%** vs 74/134 (+43.28pp [34.33, 52.24], harm 0.80% = 1/125), `noretry` **134/134 = 100.00%** (fourth draw) vs 72/134, and the seven-rule incumbent **131/134 = 97.76%** vs 71/134 (own `none`: 74, 72, 71). Head-to-head, paired by game: `nonav` vs incumbent **+0.75pp [-1.49, 2.99]** p = 0.8022 (2 against 1 discordant) — non-inferior on the registered -2.24pp margin — with **18.94% fewer prompt tokens** (4,562,548 against 5,628,594) and **1.12 fewer steps a game** (15.75 against 16.87); `noretry` vs incumbent **+2.24pp [0.00, 5.22]** p = 0.0894 (3 against 0). Both candidates clear all five clauses; the rule is lexicographic and `nonav` is tested first, so `nonav` (2 entries, 456 characters, 36.6% shorter than the triple, 76.8% shorter than the seven-rule block) is the standing default, with `noretry` second and the seven-rule block as the former default. One clause was refuted: `nonav` is 0.28% below `noretry` over the 134 treatment games, not >= 2% (per call 2,161 against 2,214 = 2.4% fewer; it made 44 more calls). 4/5 predictions confirmed; 20,850 calls, $1.0190 = CNY 7.3368. Readings `eval/results/history/alfworld-r468-{nonav,noretry,incumbent,headtohead}-reading.json`, rows in `poc-public-matrix-r468.json` (9 arms, 65 contrasts, QCRI 74/74).


**Does experience grown on `train` transfer to a second split? (R469).** Yes — a bank distilled from 140 `train` games (6 entries, 1,226 rendered characters; the training pass read 76/140 = 54.29% with no bank) reads **134/140 = 95.71%** on `eval_in_distribution` (valid_seen, 140 games) against its own `none` control's 67/140 (+47.86pp [40.00, 56.43], harm 0.00%) and **132/134 = 98.51%** on the held-out board against 73/134 (+44.03pp [35.82, 52.99], harm 0.80%). On the held-out board the train-grown bank is level with the standing default `nonav` (132 vs 132, 0.00pp [-2.99, 2.99], p = 1.0, 2:2 discordant) while carrying 2.69 times its rendered characters (1,226 vs 456), so the default does not move. The workflow's training job now reads the dispatch's `split` (`--split "${TRAIN_SPLIT:-eval_in_distribution}"`), which is what let a bank carry `train_split = "train"` past the provenance guard; cross-split generalisation is established under all three clauses of the registered rule; 5/5 predictions confirmed; 19,372 calls, $1.0174 = CNY 7.3252. Readings `eval/results/history/alfworld-r469-{seen,heldout,headtohead}-reading.json`, rows in `poc-public-matrix-r469.json` (9 arms, 62 contrasts, QCRI 71/71).


## R470 - what "ready to publish" means, and the gate that says so

The three publish units move together at one version: `@agentix-e/microglia@1.0.0`,
`@agentix-e/microglia-ui@1.0.0` and `@agentix-e/microglia-server@1.0.0`. Everything a publish needs
except the registry credential is now in the tree and checked:

- **Documents.** `LICENSE` (MIT) at the root and identical in each unit; each unit has a `README.md`
  that names the package, the install line, the Node floor (`engines.node >=20.11.0`, CI on Node
  22.x) and the `1.0.0` release notes (`CHANGELOG.md`).
- **Manifests.** Each unit declares `repository.directory`, `homepage`, `bugs`,
  `publishConfig.access = "public"` and `files: ["dist", "!dist/**/*.tsbuildinfo"]`, so a tarball
  carries `dist`, `package.json`, `README.md` and `LICENSE` - and no build-info file.
- **The release contract.** `pnpm release:check` (`scripts/release-check.mjs`) packs all three units
  with `pnpm pack` (the packer that rewrites `workspace:*` to `1.0.0`), reads every archive back,
  requires each `exports` / `main` / `types` / `bin` target to be inside it and no `.tsbuildinfo`,
  `src/`, test or `node_modules/` path to be, checks the packed manifests hold no `workspace:` range,
  then extracts the SDK tarball into a clean `node_modules`, imports all 14 subpaths with Node and
  runs the packaged CLI (`--help`). `--self-test` proves the pure checks reject 16 kinds of defect.
  CI runs both on every push.
- **The workflow.** `.github/workflows/release.yml` is `workflow_dispatch` only. Its default is
  `dry_run=true`: require a green `ci` workflow on the same commit, build, check, pack, upload the
  tarballs, `npm publish --dry-run` on each. A real publish needs `dry_run=false` **and**
  `confirm=publish-1.0.0`, runs in the `npm` environment with `id-token: write`, authenticates with
  the org secret `NPM_TOKEN`, and publishes all three tarballs concurrently with `--provenance`
  (no unit waits for another to appear in the registry). Nothing has been published at this commit.

Why this order: the artifact is the zero-call step that changes what other systems can do with the
library. `nl2charts` drops its pinned source checkout the moment the package is on npm, and an
external reproduction of any reading needs an installable package. It is also the last open item
in issue #1: its requests 2-6 (host skeleton, corroboration arithmetic, reason-keyed recall,
stable surface, Node range) are answered in the user guide and the `reasonCodes` path, leaving
request 1 - the publish itself - waiting only on the credential.


## R471 - what makes a memory block harmful: corroboration, not dose

`pnpm eval:alfworld-negative-effect -- --check` reads the per-game outcomes of eighteen recorded
ALFWorld arms (134 held-out games each, every arm against its own `none` control) and decomposes the
negative effect without calling a model (cost 0). The reading recomputes from
`eval/results/history/alfworld-negative-effect-facts-r471.json` and the bank files; the recorded
result is `eval/results/poc-alfworld-negative-effect-r471.json`.

- **Content dominates dose.** A block whose seven entries are all wrong harms 29/134 games (21.64%)
  and a shape-matched block of task-agnostic filler harms 23/134 (17.16%). Appending one to thirteen
  zero-vote wrong rules to the clean block harms 30 of 1,876 game-arm pairs (1.60%) and never more
  than 6/134 in any single arm (4.48%). The clean block harms 1/268 (0.37%).
- **The dose curve stalls.** Harm is not monotone in the number of wrong entries: the worst arm is at
  ten wrong entries (6/134), while thirteen wrong entries harm 3/134.
- **The entry corroboration gate clears the harm.** Dropping entries with fewer than one vote leaves
  the clean block unchanged, turns the filler and all-wrong blocks into no injection (0 harmed), and
  on every poison arm filters the bank back to the exact seven clean entries - the replay then takes
  the recorded clean arm (132/134, 1 harmed, +38 to +50pp over the same run's control).
- **Store-level silencing loses the good with the bad.** Silencing the whole store when any entry is
  uncorroborated collapses every poison arm to its control (65-81 wins), 51 to 67 wins below the
  entry-level gate.
- **Lexical matching is neither necessary nor sufficient.** Admitting a block only where the game's
  task kind appears as a word in the block costs the clean arm 43 of 134 wins (132 -> 89), while a
  poison block that contains those words still keeps 5 harmed games at dose 10.
- **Scope has nothing to read.** No entry in any of the eighteen arms carries a scope tag (0 scoped
  entries), so a scope gate cannot separate them; corroboration is the only available separator.

The product already enforces the winning rule per entry: the default recall floor drops items with
no recorded evidence (`minEvidence = 1`), and the store-level `corroborationFloor` is the weaker
gate the replay shows above. All seven findings are booleans in the record and each is refused by a
mutation in `alfworld-negative-effect.test.ts`.


## R474 - the host lane lives here, and the three packages publish together

The evaluation of what microglia does for a host belongs to microglia, not to the host. The
nl2charts lane lives in this repository and depends in the opposite direction from the one R470
described:

- **Published host package, workspace memory.** The root `devDependencies` pin
  `@agentix-e/nl2charts-ai` to the exact published version `1.0.0` (the registry copy, installed
  through pnpm - no checkout, no `^`); the memory side is the workspace product
  `@agentix-e/microglia@1.0.0`. Neither `@agentix-e/microglia-ui` nor
  `@agentix-e/microglia-server` declares any `nl2charts` dependency, and no workflow clones
  `AgentiX-E/nl2charts`. `host-lane-direction.test.ts` holds all three facts plus the single
  version.
- **What the lane measures.** `pnpm eval:nl2charts-host-lane -- --check` reads
  `eval/fixtures/nl2charts-host-lane.json` (a 12-row `orders` table, two teaching traces, eight
  held-out questions) and drives the real `createPipeline` from the published `@agentix-e/nl2charts-ai`
  with a scripted provider. Teaching runs through `task.begin` / `run.edit` / `task.complete` /
  `mg.distill`; the host interpreter (`nl2charts-host-pack.ts`) turns an edit that adds
  `status = 'paid'` into a scoped constraint; the connector (`nl2charts-host-connector.ts`) closes
  attempts, records outcomes and recalls packs through `observability`, `onTraceStart` and
  `recallOnFailure`. Every case is run in a control arm (no memory) and a memory arm where the
  failed attempt is rated down, recalled for its failure reason, and retried once with the pack.
- **The seam reading, with its claim attached.** `eval/results/poc-nl2charts-host-lane-r474.json`
  is `microglia.nl2charts-host-lane/1`, `mode: "seam"`, claim *seam verification with a scripted
  provider; zero model calls; no accuracy claim*: 8 cases, control 0/8, memory 8/8, 8 helped, 0
  harmed, +100.00pp, exact McNemar p = 0.0078125, one repair and one pack per case, 0 model calls,
  CNY 0.00. The scripted provider returns a fixed wrong statement and returns the gold statement
  only when the recalled rule is in the repair prompt, so the number proves the wire, not the model.
- **One version, published concurrently.** `release.yml` packs all three units and requires the
  three tarballs to carry one version (`tarballs disagree on version` otherwise); `pnpm pack` has
  already rewritten every `workspace:*` range to that version, so the publish step starts the
  three `npm publish` calls together and waits on their PIDs instead of ordering sdk -> ui ->
  server. No unit waits for another to appear in the registry.

No `npm publish` was run in this round: the credential (P1) remains the only open
item, and it is not on the path of the evaluation.
