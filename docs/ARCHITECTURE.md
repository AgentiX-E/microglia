# Architecture

This document explains how the three packages fit together, why the module boundaries inside `core`
are where they are, and what each layer is allowed to know. It is the high-level view; the code comments and the committed evidence records in this
repository carry the normative algorithms and the evidence.

## 1. The shape in one picture

```
                    host application (owns the UI, the model, the prompt)
                                     │
        ┌────────────────────────────┼────────────────────────────┐
        │                            │                            │
   recall(text, scope)         begin(input, pack)          feedback(kind)
        │                            │                            │
        ▼                            ▼                            ▼
  ┌───────────┐               ┌────────────┐              ┌──────────────┐
  │  apply    │               │  capture   │─────────────▶│   memory     │
  │ pack+MMR  │◀──────────────│ facade +   │              │ JSONL+index  │
  │ render    │               │ run handle │              │              │
  └───────────┘               └─────┬──────┘              └──────┬───────┘
        │                           │                            │
        │                     distill()                          │
        │                           ▼                            │
        │                     ┌───────────┐                      │
        └─────────────────────│  distill  │──────────────────────┘
                              │interpreter│
                              │generalise │
                              └─────┬─────┘
                                    │ uses
                              ┌─────▼─────┐
                              │ protocol  │  domain model, pure algorithms, publication gates
                              └─────┬─────┘
                                    ▲
                    ┌───────────────┴───────────────┐
                    │                               │
              ┌─────┴──────┐                 ┌──────┴─────┐
              │    node    │                 │  browser   │
              │ Hono, LLM  │◀── HTTP ────────│ client +   │
              │ providers  │                 │ outbox     │
              └────────────┘                 └────────────┘
```

Everything inside the dashed boundary is one package (`@agentix-e/microglia`) with five modules;
the two boxes below it are the only places a deployment differs.

Dependencies point **downward only**. `protocol` imports nothing. `memory` imports `protocol`. `distill`
imports `protocol` and the memory port. `apply` imports `protocol` and the port. `capture` composes all of
them. `node` and `browser` sit outside the library's dependency graph: neither is imported by `core`,
and `browser` never imports `node`. Since the merge that put five of the six layers in one package the
edge is checked from the source text rather than from a manifest — `importEdges` resolves relative
specifiers to layers — because a package boundary that no longer exists cannot be checked by reading
`package.json`.

The modules are also subpath exports (`/memory`, `/distill`, …), so "one package" does not
mean "one bundle": a host that only retrieves imports `@agentix-e/microglia/apply` and
`@agentix-e/microglia/memory`, and the distiller never enters its graph. Eleven entries are published:
the root and `protocol`, `capture`, `apply`, `distill`, `memory`, `memory/node`, `transport`,
`browser`, `eval`, `sql`. The names `core`, `protocol`, `sql`, `eval`, `browser` and `node` that appear
below are **layers** — directories inside `packages/microglia/src`, with `node` being
`packages/server/src` — and the layer a module belongs to is stated once, in `LAYER_SOURCES`.

## 2. Why these boundaries

### 2.1 `core` is dependency-free

The domain model has to be usable in a browser, in a worker, and in a test with no I/O. That rules out
a schema library, a date library, and a logging library. It also means the *policy* — the numbers that
decide what reaches a prompt — is readable in one file with no indirection.

### 2.2 `memory` is behind a port

`MemoryPort` is seven methods. The embedded implementation is a JSONL journal plus an in-process
lexical index, which is the right default because a host can inspect it with `tail` and back it up
with `cp`. A host with a database implements the port and keeps everything else.

The index is rebuilt on open rather than persisted. That is a deliberate trade: replaying 10k records
costs 45 ms, and a derived index that cannot drift from its journal is worth more than 45 ms of
startup.

### 2.3 `distill` produces candidates, never mutations

An interpreter takes one feedback event and a run, and returns zero or more `DistillCandidate`
values. It cannot write to the store. Everything a candidate must survive — redaction, the injection
screen, the exact-key merge, generalisation, write admission, contradiction resolution, evidence
admission — happens in the distiller, once, for every interpreter. That is what makes an LLM-backed
interpreter safe to enable: the model's output is untrusted input to a pipeline that already exists.

**Two fields are stamped from the event, and the candidate's own value is discarded.** The *tier*
comes from the event's kind, and the *side* — `repair` or `pass`, which half of the run the lesson came
from — comes from its signal. An interpreter is host code reading someone else's observation, so a
claim that says "this was a success" over a failed outcome is a statement about evidence it did not
collect; the event is the authority, exactly as it is for the attempt number. The side is not
decoration: retrospection consolidates corrections into guidelines and may only let a success
contradict one, so a store that cannot say which records came from a correction cannot feed it. It is
adopted once and then held, like a condition — a success repeating a lesson learned from a failure is
support for the lesson, not evidence about where it came from.

The order of those four store decisions is load-bearing rather than incidental:
| Step | Asks | Runs when |
|---|---|---|
| exact-key merge | is this the same claim in the same scope? | always |
| generalisation | is this the same claim seen from another domain? | `generalize` on |
| write admission | does this resemble a stored rule closely enough to merge, and would merging change it? | `admission` passed |
| contradiction resolution | does this claim deny an active rule? | `resolveContradictions` on |

Admission runs after the other two on purpose: placed earlier it would absorb the cross-domain
recurrence generalisation exists to widen, and an ablation that switched it off would then be
measuring two mechanisms. It asks only about claims that would otherwise be *created*, so its
contribution is the set of items that do not exist.

**One decision runs after the store, not against it.** `consolidateKnowledge` takes a store that has
already been written and asks a question none of the four above can: *which of these items are one
claim?* The four are asked per write, when the store holds one episode of a claim and the second has
just arrived; consolidation is asked once, over the finished store, and folds each group of
paraphrases into one survivor carrying the union of its evidence. That union is what the recurrence
count reads (`supportTasks` counts distinct tasks in `evidence`), which is why it is the only
mechanism that can raise an item's support after the fact.

It is a function over items rather than an option on `distill` for the same reason: a store can be
consolidated twice without changing (`distill` would reprocess events), and a host that never asks for
it gets the bytes it always got.

| It merges | It refuses, and counts |
|---|---|
| same kind, statements whose terms are contained past a floor, compatible conditions | different payloads (one item cannot carry both), identical evidence (no support bought), conditions that share less than three content terms (the first would win by arrival order) |

**The key narrows the search; it does not decide the claim.** The pass is quadratic, so it groups items
by a key before comparing them — the scope by default, or a routine a host supplies — and for a long
time a pair whose keys differed was removed rather than compared. That is a filter doing a measurement's
job: on a real store of 64 statements it hid **34 of the 35** duplicate pairs, so the pass merged one
item out of a store that repeated a third of itself. `linkage: 'all'` keeps every claim test and stops
the key removing pairs, and the census reports `skippedKey` — the pairs the key removed after every
other test admitted them — so the two readings can never again be confused. See §13 of the user guide.

The survivor is the best-attested live member — not quarantined first, then the most distinct tasks,
then the most evidence rows, then the smallest id — so the result is a function of the store rather
than of the order its items happened to be written in.

**The floor is measured on the store, and the first one was wrong.** It began as Jaccard overlap at
0.70, and a store written by the trace unit says why that could not merge anything: its two closest
items are one claim — both open *"when a request bundles several changes, carry out every requested
change in the order the requester stated them"* and differ only in how the sentence closes — and
Jaccard scores that pair **0.483**, which is the *maximum* of all 105 pairs in that store. The
next-highest pair, which is not a repeat, is 0.250. A floor above a population's ceiling cannot be a
decision.

Containment — shared content terms over the *smaller* claim — charges a trailing clause once instead
of twice and puts the same pair at **0.700** against **0.533** for the closest non-repeat, so the
floor sits at **0.60**. The condition is tested by a count rather than a ratio, because the ratio is
uninformative at this scale: a paraphrased trigger and an unrelated one both read 0.400, while a
paraphrase shares four content terms and a conflict shares two. Both floors travel in the census
(`threshold`, `conditionMinShared`), so a store consolidated under one setting is never read as a
store consolidated under another.

**A merge is a label until something acts on it.** With `linkage: 'all'` the pass reached
`supportAfter {1: 44, 2: 8, 3: 2, 4: 1}` on a store where every item had one task before it, and the
lane went on serving those 55 items as though the census did not exist. The act is deliberately not in
the pass: retiring an item is the *store's* vocabulary (`statusReason`), and a rule inside the recall
path would be a second implementation of it in another process. `retireBelowSupport` runs once, after
the pass and before the gate that reads the store, so the population the eval phase prices is the
population the floor left — and the floor's own record (`total`, `retired`, `retained`, `floor`)
travels in the learning block, because a store that serves 11 of 55 items and a store that had 11 items
are the same sentence in every census that came before it.

### 2.4 `apply` owns the injection boundary

The renderer is the only place that decides what a model sees. It is therefore the only place that
must be paranoid: it escapes `<`, enforces the budget exactly, reports truncation, and guarantees that
`items` and `ids` describe the rendered block rather than the *intended* one.

Two properties of that boundary are worth stating because they constrain the layers above it. The
first is that **the note is a rendering option, not store state**: the sentence a block opens with is
chosen per request (`RecallQuery.note`, defaulting to the host's), so an experiment can vary one
sentence across three recalls over one store — which is the only arrangement in which the three arms
share their items. The second is that **the budget's coverage is declared rather than assumed**
(`budgetBasis`): by default the wrapper is charged to the budget, note and all, which is the
accounting every published number used; a host that varies the note declares `note-excluded` so the
longer sentence cannot buy its characters by dropping a rule. Both are properties of the boundary, so
both belong here rather than in a caller.

The third is the newest and the one with the largest scope: **the unit a pack is written in is a
delivery decision** (`RecallQuery.shape`, defaulting to `per-failure`). A store that records one item per
failure cannot express that three tasks taught the same routine, because the dedupe key is the
normalized statement and two failures of one routine differ in every literal token. Folding those items
at the render boundary — keeping the group's medoid, reporting the support the group carries — makes the
store's recurrence visible to the model without changing what the store holds, which is what lets one
dispatch compare the two units over one store. Two halves are deliberately in different places: the
**request** says which unit it wants, and the **host** declares how to recognise a routine
(`shapeOf`), because the shape of a record is the lane's vocabulary rather than the library's. Folding
never rewrites a survivor's statement and never writes the group's evidence back onto it: an item whose
provenance described a corroboration no task contributed would be an item a ledger could not join back
to the store.

Because the unit is a request option and the store is untouched, one process can serve both units from
one store, and that is the only arrangement in which the two are comparable: a dispatch's corrections
are written by a model at run time, so two dispatches distil two stores and no pairing statistic can
repair it. The comparison is guarded by a **containment** control rather than an identity one — on every
request the budget did not cut, the folded pack must be the per-failure pack minus exactly the items the
fold reports removing — because an identity control asserts the packs are equal and a fold whose packs
are equal did nothing. The arm that runs the pair is `packages/microglia/src/eval/shape-pair.ts`, and it is turned
on by a pre-registration's `facadeShapes: two-unit` rather than by a menu item, so a run cannot choose
its units after its readout.

### 2.5 `capture` is the only stateful facade

`Microglia` holds configuration, a clock, and a random source. A `RunHandle` holds one run. Nothing
else is stateful, which is why the study can run its ten arms in parallel in one process.

### 2.6 `nl2charts` is a pack, not a special case

It could have been part of `core`. Keeping it separate proves the extension point: everything
domain-specific about chart corrections — canonicalisation, the edit taxonomy, the semantic distance,
the payload shape — lives in one package that a host may ignore entirely.

## 3. The data model

Three record types, all versioned, all plain JSON:

```
FeedbackEvent  id, at, namespace, sessionId, runId, task, kind, actor, trust,
               signal{rating|edit|preference|clarification|outcome|abstain},
               provenance{knowledgeIds}, redactions

RunRecord      id, at, namespace, sessionId, task, input, output,
               provenance{model, promptVersion, appVersion, domainPack,
                          schemaDigest, knowledgeIds, retrievalHash, metadata},
               feedbackIds

KnowledgeItem  id, namespace, kind, scope{task, domain, intent, field, …},
               statement, when?, payload, evidence[], trust, support, confidence,
               contradictions, applied, succeeded, status, statusReason,
               createdAt, updatedAt, validUntil, systemUntil
```

Two properties are load-bearing:

- **`namespace` is on every record and every query**, and retrieval filters on it before ranking.
- **`validUntil` / `systemUntil` are bitemporal**: the first is when the claim stopped being true in
  the world, the second is when the system stopped believing it. They are different questions, and a
  memory that cannot tell them apart cannot express "that rule changed last quarter".

**Provenance is a filter as well as a weight.** `EvidenceRef` carries the attempt an observation came
from (`trial`), and a recall may name the attempt it is for (`before`): only claims whose observations
are *all* from earlier attempts are served. That is what makes a store written between attempts a
measurement rather than a leak — attempt *t* cannot read what attempt *t* taught. Three absences stay
three different things: no `before` is "no watermark" and not `before: 0`; a claim with no `trial`
predates the episode and is served to every attempt; `0` is a real attempt. The filter runs on both of
`search`'s candidate paths, because a rule that generalised out of a domain carries none of the
question's words and is reachable only through its scope.

**Two scope fields the host supplies rather than the model.** Both exist because a distiller reading one
event is the wrong party to fill them in. `reasonCodeOf` names *what went wrong*, which is a taxonomy the
host owns, and the model's own answer wins when it gives one. `domainOf` names *where the event happened*,
which the host already wrote into the run's input; the prompt forbids the model from guessing a domain, so
here the host's value wins and the claim is re-keyed on the finished scope. Leaving the second unset is
legal and is what every published measurement did — it also means no claim can ever widen, since widening
needs two domains to agree.

## 4. The request path, with timings

Measured at 10k rules, 2 vCPU:

| Step | Cost | Notes |
|---|---|---|
| `recall` | 1–3 ms p95 | scope scan + BM25 + MMR + render |
| `begin` | <0.1 ms | allocates a record |
| `complete` | ~1 ms | append + fsync |
| feedback | ~1 ms | append + credit update |
| `distill` (rule interpreter) | ~1 ms per event | pure functions |
| `distill` (LLM interpreter) | ~1 s per event | one model call |

`distill` is the only expensive step, which is why it is not on the request path.

## 5. Retrieval: three stages, each with a job

1. **Candidates.** Union of the lexical postings for the query tokens and — when a scope is supplied —
   every active item the scope admits. The second half is what lets a widened rule reach a domain that
   never fed back.
2. **Score.** `0.65 × BM25 + 0.35 × confidence + 0.02 × specificity`. Confidence is the admission
   score, not a separate notion of relevance, so a rule that is barely active cannot outrank a settled
   one on lexical accident alone.
3. **Select and bound.** MMR (`λ = 0.75`) drops paraphrases in favour of distinct claims, then the
   renderer fills the character budget and reports what it dropped.
4. **Optionally gate.** `minCoverage` drops every candidate that mentions less than a stated share of
   the question's content words, and an empty result renders as an empty string. This exists because a
   scope match is not a topical match: on a public benchmark the pack neither helped nor hurt, and the
   rules that were injected without any lexical overlap were the ones paying rent in tokens for
   nothing.

Measured contribution: at equal relevance, MMR raises the distinct claims in a four-slot pack from
**1 to 4**.

**What a rule is matched by.** Stages 1, 2 and 3 read the item's *recall text* — its `when` condition
followed by its statement — and not the statement alone. One function, `recallText`, because the three
stages had each decided for themselves and all three had settled on the statement, which is half a
rule: the half that records what was true, with the half that says when it is true left out of every
index, floor and diversity measure. A store whose rules carry no condition is then a store no question
can find. Measured on τ² retail: ten rules, 38% of 1,528 requests served an empty pack, 0.76 rules per
request.

## 6. Admission: one function, visible numbers

```
confidence = sigmoid(logit(0.5) + Σ wᵢ·logit(trust) − contradictions·penalty)
           × (0.55 + 0.45·smoothedRate(succeeded, applied))
           × validityDecay(now)
```

Decision order, first match wins:

1. quarantined → stay quarantined, keep the reason
2. contradictions > budget → `conflicted`
3. applied ≥ 3 and failure rate < 0.4 → `retired` (observed-failure-rate)
4. active and confidence < 0.45 → `retired` (confidence-below-retirement)
5. confidence ≥ 0.60 and support ≥ 0.80 → `active`
6. retired → stay retired (insufficient-new-evidence)
7. otherwise → `candidate`

The order matters: a rule is never retired for low confidence while it has a good empirical record,
and never activated on confidence alone without support.

### 6.1 Two kinds of knowledge, and the rule that must not cross between them

The formula above is written for a **claim**: something several independent observations can support,
whose application can be scored. Every kind is a claim except one. An `exemplar` is a **record of an
episode** — a question and the actions that answered it — and the two questions the formula asks do not
apply to it:

| what the formula asks | what a record has |
| --- | --- |
| is it supported by several independent observations? | one observation, by definition |
| when applied, did it help? | it is not applied as advice; `applied` stays zero |

That has one consequence in this codebase, and it is `isEventKind`:

> Two items of one kind in one scope with different content **contradict each other** — unless the kind
> is an event.

For claims the rule is right. Two rules of one kind in one scope answer one question, so different
content is a disagreement, and a store that kept both active would be serving a contradiction. For
records it is wrong: two orders cancelled on two afternoons both happened, and a store that halved the
first one's support when the second arrived would be treating chronology as disagreement.

This is not a tolerance and not a special case in the ranking — it is a statement about what the object
is. A store built from episodes has to say so, because the alternative is a store that refutes its own
contents: twelve records written, eleven refuted by each other, one admitted.

**Why it matters to a caller.** If you write `exemplar` items, they are admitted on their **source
trust** and their own confidence, not on repetition — so do not expect a second similar record to
strengthen the first. If you write claims, the corroboration rule is unchanged and is what protects you
from a single articulate user. Choosing the kind is choosing which of those two regimes you are in.

### 6.2 The budget is a cost, and it decides what a whole item can say

A pack is a character budget with a fixed cost: an element, a note, and a line per item carrying its id,
kind, confidence, scope and statement. On the record arm measured here the fixed cost of **one** line is
390 characters, so a 1,200-character pack carries a record whose statement is at most **810**. Anything
longer is retrieved, ranked, and then dropped at render — and a pack that dropped its only candidate
returns no ids, which every caller reports the same way it reports "nothing was relevant".

`maxStatementChars(options, shape)` measures that boundary instead of deriving it: it renders a
single-item pack through `renderPack` at the options the caller will actually use and binary-searches the
longest statement that survives. It takes a **shape** because the capacity is a property of the line, not
of the library — a record with a provenance payload costs 149 characters more than a bare claim, and a
capacity quoted for the wrong item is a check that passes on a pack that cannot carry it.

| budget | capacity | what one recall carries |
| --- | --- | --- |
| 1,200 | 810 | one 700-character record, 110 characters of headroom |
| 1,600 | 1,210 | one record of up to 1,210 |
| 2,400 | 2,010 | one record of up to 2,010 — a measured 1,717-character record fills 2,107 |

**Capacity is per record, and a pack holds fewer records than the division suggests.** At 2,400 a
single 1,717-character record charges 2,107 of the budget and leaves 293; a second record of the same
length is **refused, not truncated**, so the pack serves one item and the renderer counts the rest as
`droppedForSize`. That is the measured behaviour of a real store, and it is why `droppedForSize` is in
the census: dividing the budget by the mean record length predicts two records, and the run reads one.
If you want two records per recall, size the budget for two *plus* the wrapper, or shorten the records —
and check which one you did, because they are different treatments.

**If you write long items, raise the budget with them.** A writer and a pack that disagree do not error;
the pack just serves less than the store holds, and the loss is invisible from both sides. If your
records can run to 2,000 characters, your pack needs 2,400 — and `recall` on a store you have written
will tell you: `truncated` counts the items the renderer refused, so a non-zero value with a non-zero
`ids` is a pack that served something and dropped the candidate that ranked first.

**The two numbers can be registered together.** A knowledge pack is a cost per request, and a ceiling is
a fidelity choice; neither bounds the other by itself. Where a run states both, this codebase checks that
the ceiling fits what the pack can render, because the alternative is a store built to be dropped.

**A budget below the wrapper renders nothing at all** — an empty string rather than a block with
`items="0"`. That is deliberate and it is what makes the amount a guarantee rather than an estimate: a
header that says zero items is 200 characters of a block that claims knowledge and carries none, which
measured on the public lane cost 1.14pp against an empty pack.

## 7. Security model

| Threat | Control | Where |
|---|---|---|
| Prompt injection in a correction | Screen at distill time; a matching claim is quarantined, not dropped | `core/guard.ts` |
| Statement escaping the prompt block | `<` escaped in every rendered field | `apply/render.ts` |
| Secret exfiltration | Email, phone, `sk-…` patterns redacted before persistence; a bare digit run under a reference key is a row key, not a number | `core/guard.ts` |
| Cross-tenant retrieval | Namespace on every record and every query | `memory/store.ts` |
| Poisoning through a weak channel | `trustCeiling` per call; below the floor → quarantine | `capture` |
| Model over-trust | Model output is a *candidate*; admission is unchanged | `distill/llm.ts` |
| Silent schema drift | Journal refuses an unknown `schema` on open; a new digest excludes old items from injection | `memory/store.ts`, `protocol/knowledge.ts` |
| Inflated applicability | Widened scope is the meet of the endorsers'; three distinct tasks required | `distill/generalize.ts` |
| Order-dependent learning | Sorted reads, id tie-breaks, canonical evidence order | `memory/store.ts`, `capture/curate.ts` |
| Data retained past its consent | `forget()` erases by id, task or actor hash, re-derives the claims that cited them, and rewrites the journal; reachable over HTTP as `POST /v1/forget`, never queued by the browser client | `memory/store.ts`, `memory/journal.ts`, `node/app.ts` |
| Borrowed evidence | a candidate must cite the event that produced it; a mismatch is rejected and counted | `distill/distiller.ts` |
| Payload smuggling through a merge | curation groups by payload, so a paraphrase with a different rule is a contradiction, not a duplicate | `capture/curate.ts` |
| Applicability inflation | widening only counts **admitted** endorsers | `distill/generalize.ts` |

The reference threat model assumes the host authenticates users. The library does not attempt to
identify people; it tries to ensure that no single untrusted channel can move a rule into a prompt.

### 7.1 Integrity is an invariant, not a filter

Screening at the prompt boundary assumes the store is trustworthy. Five of MemForm's formation routes
never write a false record: they write *real* records at an inflated scope, with borrowed evidence, or
in an order that favours one subset. Only two of them are visible from a single write, so the remaining
three are invariants on the store:

- **evidence** — one event is one observation, whatever number of items cite it;
- **scope** — `widenedScopeOf` computes the meet, and only `domain` may be dropped, so a claim can never
  be applied more widely than every endorser asserted it;
- **selection** and **path** — curation sorts before it decides, and the merged evidence array is
  ordered by `(at, feedbackId)`, so the same log yields the same store in any arrival order.

`packages/microglia/src/eval/integrity.ts` measures the last two by replay, and ships a mutation control
(`reverseOrderView`) that bypasses the sort. The control must *disagree*: an order-invariance number
produced by a harness that cannot detect order is not evidence. This is the cheapest form of
self-falsification in the repository, and the reason the integrity lane costs nothing to run.

### 7.2 What memory will not persist, and what it will

Redaction runs before persistence, not at export: a dataset redacted on the way out has already written
the secret to disk once. The rules are email addresses, telephone numbers, `sk-…`/`gh…_`/JWT/AWS key
shapes, and they apply to tool arguments, notes and statements alike.

**A reference is not a secret.** A ten-digit run has no property that distinguishes a row key from a
telephone number, so the guard reads the field the value arrived under. `product_id="7363354090"` is a
row key and is kept; `phone="7363354090"` is a number and is redacted; `user_id="+1 415-555-2671"` is
redacted because a reference carries no separators. The key must declare itself — `id`, `*_id`,
`*_ids` — and a bracketed list under such a key is exempt as a whole or not at all, so you never see
`item_ids=["1615379700", "[phone]"]` where half an identity survives.

| value | under `product_id` | under `phone` | in prose |
| --- | --- | --- | --- |
| `7363354090` | kept | `[phone]` | `[phone]` |
| `+1 415-555-2671` | `[phone]` | `[phone]` | `[phone]` |
| `a.b@example.com` | `[email]` | `[email]` | `[email]` |
| `sk-…` | `[api-key]` | `[api-key]` | `[api-key]` |

**An address is redacted in every position**, including an identifier slot. Real systems do use an
address as a user id, and that value is a person's contact detail whichever field carried it; the
cost is that a record written from such a call names the shape of the answer and not the identity, and
this library accepts that cost rather than trading privacy for a benchmark number.

**The residual, since a security document should state it.** A ten-digit telephone number written
without separators, passed in a reference slot, is indistinguishable from a row key and will be kept.
A formatted number is always redacted, `phone`/`mobile`/`contact` are never reference keys, and a value
the guard objects to on its own merits — a key, a token, an address — is redacted wherever it sits.

## 8. Evaluation architecture

The study is a package, not a script:

- `scenario.ts` — the fixed corpus and the deterministic reader with six documented defects.
- `study.ts` — arms, batches, snapshots, gates, comparisons.
- `ablations.ts` — the three modules a clean corpus cannot exercise.
- `integrity.ts` — replay, canonical state, and the mutation control.
- `memform.ts` — the five formation routes as executable attacks, scored by route and trust ceiling.
- `study.ts` — also carries `L0_CONFIG`, the frozen 1,300-case preregistration.
- erasure is measured by the same lane (POC-28b): nothing erased may be retrievable.
- `conventions.ts` — the per-domain convention corpus: a teaching and a holdout question per scope, a
  revision round for the conventions that moved, and one domain whose convention is never taught.
- `pairs.ts` — the pair-contrast arithmetic: reachable share, reachable recovery, and the verdict.
- `lanes/pairs.ts` — the L2b protocol: two arms over two teaching rounds, the citation count that decides
  whether the comparison means anything, and a cross-arm diff of the rules each store ends with.
- `mcp.ts` (in `packages/server`) — the two-tool MCP surface: JSON-RPC over HTTP, request errors as
  protocol codes, tool failures as readable results.
- `mcp-tools.ts` (in `packages/server`) — the two tool bodies both protocol eras share: recall and feedback,
  validated once, returning an outcome the envelopes render their own way.
- `mcp-modern.ts` (in `packages/server`) — the 2026-07-28 stateless surface: per-request `_meta`, mirrored
  headers, `server/discover`, `ttlMs`/`cacheScope` on list results, and the revision's refusal codes in the
  order its conformance fixture checks (`406`, `-32700`, `-32600`, `-32602`, `-32020`, `-32022`, `-32601`).
- `a2ui.ts` (in `packages/ui`) — the same screen as A2UI v0.9 JSON Lines, encoded and decoded with the
  catalogue enforced on the way back.
- `lanes/delivery.ts` — POC-19: a real HTTP receiver that verifies HMAC and de-duplicates, an
  acknowledgement lost on purpose, and a delayed response that proves the latency measurement is live.
- `tau2-pin.ts` — the store as a file: the failures an earlier measurement learned from, priced against
  the pinned corpus instead of re-derived from a fresh rollout. `parseStorePin` reads the list,
  `pinRewards` refuses an id the corpus does not hold, and `pinnedLearn` returns the same three things the
  run branch returns, so nothing downstream can tell a rebuilt store from a replayed one. It exists
  because a store is otherwise a *draw*: which learning tasks fail is one sampled trial each, and two runs
  of one configuration wrote 12 and 15 corrections with 8 ids in common — so a comparison across them is
  not single-variable whatever its registration says. A pinned run also skips the episodes it replaces.
- `tau2-queries.ts` — the *question* as a file, which is the input a store pin cannot reach. A pack is a
  function of (store, query, pack options); pinning the store leaves the query free, and the query is the
  user simulator's sampled first turn, so two runs holding identical records serve different text (1,812.1
  against 1,825.3 mean characters) and measure different coverage (0.2857 against 0.2800). `queryCensusOf`
  records every request (`digest`, `askedDigest`, `replaced`, and the texts), `parseQueryPin` reads a list
  of questions, and `assertQueryPinCovers` refuses a pin shorter than the phase *before* the first episode
  is paid for — a miss at recall time is a 500 the agent survives by serving no pack. Entries are keyed by
  the episode's position, because the agent sends one memory scope on every request and nothing upstream
  names the episode; the digest is order-insensitive, so a pin replayed into a differently-ordered phase
  is visible rather than silent.
- `l4.ts` — the τ²-bench result reader: both storage forms, and four named refusals taken from
  upstream's own rules (unscored trials leave the denominator, a short grid is refused, duplicate
  trials are an error, and a trial succeeds only on `reward == 1.0`).
- `density.ts` — the one-rule-at-a-time family: what a rule does when it is given twenty chances, the
  policies that decide whether to carry it, and the foreign arm that prices it away from home.
- `template.ts` — a rule read as a structure: slots are its identifiers the home schema has, binding
  substitutes the target schema's names, and a template whose slots do not bind is withheld rather
  than shown unbound. Pure functions over schema name sets, so the reading is recomputable from an
  artefact and costs no call.
- `link-bind.ts` — the same construction with a different referent: a table slot binds to a table the
  *question* links (`schema-link.ts`), a column slot binds only inside the table its template reached
  and only to a column of the same kind, and every refusal carries a reason (`no-table`, `table-tie`,
  `no-column`, `column-kind`) so the census reports which wall it hit rather than one number.
- `sql-exec.ts` also carries `schemaSql` and `tableShapes` — a database's own answer to "what SQL
  created these tables" and "what did you declare each column as", both cached per path, so a fold
  reads eleven schemas once instead of once per question.
- `rule-probe.ts` — the own-case probe: the four verdicts of "retry alone" against "retry with the
  rules own case produced" (`supplied`, `redundant`, `broke`, `useless`), the admission rule that
  keeps only rules that reproduced a case and broke none, and the transfer ledger that points an
  admitted rule at foreign questions. Pure functions over trials, so the verdict arithmetic is
  testable without a model, and the lane that wires it reads learning rows only. `transferLedgerOf`
  is the projection from folds to pairs, and it is a function rather than a `flatMap` in the report
  because the first version of it wrote the pairs into a record the artefact does not serialise —
  `V33-transfer-ledger` now fails a run whose file carries the summary without them.
- `probe-pair.ts` — two stores over the same corrections, asked the same question. `compareSubstrates`
  pairs the two probes on the source questions both stores covered and runs McNemar's exact test over
  the discordant pairs; `reproducedBy` is the one place a verdict becomes a boolean, and it is a
  `Record` over the verdict union so a new verdict cannot be silently absent from the count. The
  exclusive questions and the holes are counted rather than absorbed, because an intersection chosen
  by the stores reports a rate over a subset nobody designed. `poolSubstrates` adds the folds up and
  recomputes the rates from the summed cells instead of averaging per-fold rates. `SUBSTRATE_FLOOR`
  keeps a small paired set a direction.
- `sota.ts`'s `transferGates` — the four checks every transfer measurement is held to, written once
  and applied twice. The repair substrate exists only to be compared with the rule one, so a second
  substrate measured by a lighter rule would produce a number that cannot be set beside the first; the
  ids (V15/V16/V17/V33 and V39/V40/V41/V42) are arguments, which is what keeps the published ones from
  being renamed by a refactor of the shared body. The gate inputs are a translation of the artefact's
  own typed projection (`transferGateInput` over `TransferProjection`), not a second set of
  reductions — the first version of that block recomputed every total inline, and when the two were
  finally unified the gate was found to be comparing a two-decimal publication against an exact
  recomputation to 1e-9, which no run whose ratio fails to terminate could pass.
- `sota.ts`'s `ARM_STANDING` and the two gates that read it — `V43-framing-delivered` counts, per arm
  and per fold, how many of that arm's prompts carried the framing it declares, and fails when a
  declared arm misses one prompt *and* when an undeclared arm carries one; `V44-domain-accounted` fails
  a run whose store holds more domain-free items than the two instrumented sources of one. Both exist
  for the same reason: an arm that changes the prompt by one paragraph sits one paragraph away from
  being its own control, and "the sentence cost nothing" and "the sentence was never sent" are the same
  number until something counts. The standing is a table over the arm union in `sota.ts` rather than a
  parameter at the call site, so an arm's rendering can be tested without a database — the dispatch
  costs three thousand calls and the rendering costs nothing.
- `sota.ts`'s `ANCHOR_INSTRUCTION` — the three sentences an anchored arm can close with, as a table over
  the `AnchorMode` union rather than a branch at the call site. Two of them refer to items in the block
  and are therefore suppressed when the pack is empty; `hold` is addressed to the draft and renders
  anyway, which is what makes "the permission with nothing to permit" a cell rather than an absence. The
  suppression rule is the one thing here with a real failure mode behind it: an instruction that says
  "apply that item" over a prompt containing no items is not a weaker version of the arm, it is a
  different question, and the control would silently stop being a control.
- `sota.ts`'s `clearanceFromDecisive` / `doseMatchedDrop` / `V45-clearance-dose-matched` — the pair that
  makes "fewer and better" separable from "fewer". The clearance removes rules whose counterfactual
  record shows more harms than helps and keeps every rule it has no record of; the control removes the
  same count from the same pack over a seeded Fisher–Yates stream. The gate fails a run when any
  question's two arms carried a different number of items *after the character budget* — `makePack`
  admits whole items, so equal survivor counts can still render unequal packs — and again when no
  question's pack changed at all. The rule lives in `validation.ts` beside its sibling rather than in the
  lane, and the two are tested against each other on the only input where they disagree.
- `sota.ts`'s `renderRawPack` / `rawEventVerbatim` / `V46-raw-is-verbatim` — the raw substrate. One
  correction renders as three labelled lines whose payloads are the event's own strings, whole events
  only (the budget skips rather than truncates, because half an event is a question with no correction),
  and the gate fails the run if a single rendered block is not byte-identical to the event it came from,
  or if the arm rendered no payload at all. The verbatim check is a function over the rendered text rather
  than a promise in a comment: a formatter that tidied a query would make the arm an interpreter under a
  new name, and the arm's entire claim is that nothing was interpreted.
  - **The unit is the block, and that cost a dispatch to learn.** The first version split the payload on
    newlines and matched each line against a field, which cannot represent a value that is itself
    multi-line — and the `Attempt:` field is SQL, so a verbatim multi-line query read as a rewritten one:
    R22's first run reported 1103/1632, which is exactly the 1088 question and correction lines plus the
    15 single-line attempts. `rawEventVerbatim` now walks the payload and requires each position to start
    with a whole block it was given, counting a rejected span once however many lines it holds, and
    returning its first line as a sample the gate prints and never interprets.
- `sota.ts`'s `EVIDENCE_LABEL` / `evidenceBlockOf` / `V47-evidence-ablated` — the ablation of the
  benchmark's own knowledge, which is the one thing in the prompt this project did not write. `none` has
  always carried BIRD's per-question `evidence` sentence; `none-noevidence` and `full-noevidence` render
  `evidenceBlockOf('')` instead and change nothing else. The label lives in one constant because the gate
  searches the *sent prompt* for it: `V47` counts, per arm and over the questions that had a sentence,
  how many prompts contained `EVIDENCE_LABEL + "\n" + the row's evidence`, and fails the run if a shipped
  arm missed one, if an ablated arm carried one anyway (an ablation that removed nothing is `none` under
  a second name), or if the ablated arm reached fewer questions than the arm it ablates.
- `stats.ts` — paired McNemar with a bootstrap interval.
- `distill-preflight.ts` — one fixture correction, asked of the interpreter **before** a learning phase
  is bought, and `distill-replies.ts` — how many replies came back, how many were empty, and the first
  empty one verbatim. The pair exists because a funnel cannot see silence: one event asked, zero
  candidates and zero dropped claims is the same reading whether the model wrote `[]` or the
  interpreter never ran, and a learning phase is the most expensive thing in the lane to spend on that
  ambiguity. The pre-flight is off unless a dispatch enables it, and the artefact records whether it
  ran, so an arm that was checked is distinguishable from one that was not.
- `report.ts` — the artefact, rendered from the result object so prose cannot contain a number the
  artefact does not.

Every gate is a predicate over that object. A failing gate fails the build; there is no advisory mode
for safety gates.

### 8.1 The protocol layer

The evaluation package used to be readable only from inside: a generator, its prompt and its scoring
lived in one binary, so the only way to measure another system was to port it. Four modules separate
the measurement from the thing measured:

| Module | Holds | Why it is separate |
|---|---|---|
| `plugin.ts` | the candidate contract: one request type, one reply, a loader that refuses a module inside this package | a generator somebody else wrote has to run without editing our code, and provenance is checkable rather than asserted |
| `artifact-schema.ts` | the run artefact's types, a hand-written validator that checks the arithmetic, and the report renderer | a schema no code reads is documentation; a report written beside the JSON is a second source of truth |
| `prereg.ts` | the pre-registration format, its gate, and the agreement between the gate list it names and the one its run emitted | a prediction has to exist before the run and has to be refutable, or the number is a description |
| `reproduction.ts` | published cells, the Wilson interval, and the admissibility rule | a comparison across splits is sampling error, and arithmetic is cheaper than trust |
| `@agentix-e/microglia/protocol` — the 45 gates | partition, injection proof, resolution, call reliability, dose, admission, channel application, statement survival, transfer reconciliation | these read a run's shape, never its subject; a gate that reads a scenario type is not a gate, it is a check inside that scenario |

**The gate layer is where the protocol claim is load-bearing, and it was the last to be separated.** Forty-five
gates certify every number this project publishes, and for twenty-six iterations they had exactly one caller. The
second scenario in this repository — τ²-bench — wrote three of its own instead, one of which failed at a 15pp
half-width against a 5pp bar and was recorded as a note rather than as a verdict. **A protocol with one customer is
a habit**, and the repair is a package boundary rather than more prose.

The boundary was cut on one rule — *does the gate's signature mention a scenario type?* — and the rule answered
the wrong question. Of the 45 gates, all but 2 take no scenario type at all and the 2 that do (`gold-executable`,
`convention-executable`) read an *optional* field and are absent rather than green when a lane cannot supply it.
But a signature being scenario-free does not make a gate **evaluable**: `V45-clearance-dose-matched` names no
scenario type and cannot fire for a lane that ran no clearance arm. **A gate is as portable as the arm behind
it.** When the second scenario was finally measured by the gates, fourteen of the 45 are supplyable by its record
type, four fire on its committed record (two of them vacuously), and thirty-one needed an experiment τ² had never run. Portability is indexical,
and the index is now a table in `packages/microglia/src/eval/tau2-gates.ts` rather than a paragraph in a design note.

What the same run *did* establish is the claim the boundary existed for: the **apparatus** is scenario-agnostic.
τ² is scored by the same `buildProtocolGates`, the same publication order and the same artefact schema with no
edit to a gate. The one type change the second scenario forced was the opposite of an adaptation — eight fields
that had been mandatory became optional, because two of them (`meanPackIds`, the call tally) are knowable only to
a lane whose model runs in this process. A lane that could not state them could not call the function at all, so
a scenario able to prove four gates proved none — the loss was a **type-level requirement, not a missing
measurement**, and the two have different fixes.

**Stage 1 of R29 is the fix for the first half.** The driver now exports `instrument()`, which returns the arm
record the protocol reads: the mean items the recall facade served, the call tally, the learning bookkeeping and
the domain ledger, all counted at the points where they actually happen. Four decisions in
`packages/microglia/src/eval/tau2-instrument.ts` are worth knowing when you read a τ² artefact, because each of them is a
way an instrument gate can lie:

| the temptation | why it is refused |
|---|---|
| an empty pack set is "not applicable" | it is V1's failure case; `undefined` would turn "injected nothing" into "not asked" |
| no calls is a 0% failure rate | `0/0` reported as `0` is the strongest reliability claim on no evidence, so the field is omitted |
| an unobservable distillation count is `0` | `0` is a perfect V32 on a quantity nobody measured; the record is omitted instead |
| de-duplicate the held-out list before the gate sees it | V2 asks whether every question was asked once; a record that tidies its own input answers its own question |

The lane does not grade the protocol's gates itself: `l4` writes the record into the artefact and `l4-pair`
grades the pair through `tau2GateAudit`, because most of those gates read two arms and one arm cannot answer
them. That keeps the direction of the comparison honest — a single artefact can supply a reading, but only a
pair can supply a verdict.

```ts
export interface LaneAdapter<Task, Candidate> {
  load(): Promise<readonly Task[]>;                              // the task order the folds assume
  prompt(task: Task, pack: Pack): string;                        // rendering belongs to the adapter
  parse(raw: string): Candidate | undefined;                     // unreadable is a value, not a throw
  score(task: Task, candidate: Candidate): Promise<boolean>;     // only the lane can execute or judge
  strata(task: Task): readonly string[];                         // outcome-blind by signature
}
```

**The `strata` signature is the one that encodes a rule rather than describing it.** Conditioning a stratum on an
arm's outcome and then contrasting inside that stratum measures regression to the mean; the function receives a
task and nothing else, so there is no outcome to condition on. A rule enforced by a signature survives an urgent
patch; a rule written in a comment does not.


The runner (`bin/plugin-run.ts`) owns the I/O — it builds SQLite databases from a self-contained case
file, executes gold and answers, and writes the artefact — so nothing above needs a filesystem or a
model. `bin/protocol.ts` is the CI gate: it re-validates every committed artefact, re-renders its
report and compares byte for byte, re-derives every cell comparison, and refuses a pre-registration
that is not one. It runs offline in about a second.

The gate has a fourth claim since R16: **a pre-registration's gate list is the gate list its run
emitted.** `preregGateAgreement` compares the header's `gates` against the artefact's `gates[].id`
in both directions, and `bin/protocol.ts` applies it to every committed artefact that names a file in
`config.prereg`. Neither side can check the other: a dispatch holds the artefact and not the header,
`eval:prereg` holds the header and not the artefact, and R16 shipped a header copied from R15 that
named seven transfer gates a dose arm set could never emit. Both halves are files in this repository,
so the pairing is checked offline for every run rather than argued about afterwards.

### 8.2 The call client is part of the measurement

Every number in `eval/` is produced through `model-client.ts`, so its retry policy is not plumbing —
it decides whether a run measures the mechanism or the network. Three rules, each learned from a
dispatch:

| Rule | What it replaced | What it prevents |
|---|---|---|
| the attempt timeout is a function of `max_tokens` | a constant 60s | killing a 2,000-token distillation reply that was about to arrive, four times over, and recording it as a prompt the model could not answer |
| a timeout is retried once, a 429 or 5xx four times | four attempts for everything | spending the wall clock re-asking a question whose answer is "this is slow", while still giving a throttled provider the patience it asked for |
| a deadline, checked before every attempt | the runner's step timeout | a killed process taking three finished folds with it |

The failures stay named: `MG_E_CONFIG` for a refused payment, `MG_E_BUDGET_EXCEEDED` for a spent
call budget, `MG_E_DEADLINE` for an elapsed clock, `MG_E_PROVIDER_FAILED` for an endpoint that has
stopped answering, `MG_E_STORE_IO` for one prompt that failed after its retries. A caller that keeps
going through the first four measures an outage; only the last is data.

`timeouts` sits beside `retries` in the artefact because the two diagnose opposite faults: many
retries and no timeouts is a provider throttling you, many timeouts and no retries is a client asking
for more than it is willing to wait for.

### 8.3 Every published delta carries its resolution

A delta without the smallest effect its sample could have seen is a sentence with the second half
missing. The two widths are easy to confuse and they differ by a constant 43%: the **half-width**
`1.96 · sqrt(b+c)/n` is a 95% interval, and the **resolution** `2.802 · sqrt(b + c)/n` is the smallest
true effect the design detects four times in five. `pnpm eval:power` prints both for every committed
artefact and puts them on one page:

```text
[power] poc-sota-bird-dev.json          n= 1534  47+/68-  delta=  -1.37pp ± 1.37  mde=  1.96pp  underpowered
[power] poc-sota-bird-transfer.json     n=  350   8+/24-  delta=  -4.57pp ± 3.17  mde=  4.53pp  RESOLVABLE
[power] 1 of 17 published deltas exceed their own minimum detectable difference (5.9%); 5 exceed
        their own 95% half-width
```

Read the third line as the point of the table: **a record in which one comparison out of seventeen
clears its own bar is a record that was measuring noise, not a record that found nothing.** The
comparison with a published cell is a different shape and is not in this table, because two
independent samples cannot be paired: our no-memory cell at 57.63% against a published 53.52% on the
same split is 2.30 unpaired standard errors, which clears its 95% bar (3.51pp) and not its 80% bar
(5.02pp). The arm that carries a memory pack is 56.26% on that same run, so the pack costs 1.37pp of
execution accuracy against a resolution of 1.96pp — **the gap to the published baseline is the
harness, and the feature is inside its own noise.** Both sentences are needed: the first is what this
project can defend, the second is what it must not claim.

`packages/microglia/src/eval/power.ts` is the only place either width is computed. A second formula would be a
second answer to a question this project has already answered once, which is exactly how the 95%
half-width and the 80%-power resolution came to be quoted interchangeably in the first place.

**What the resolution decides, and what it does not.** The 6pp bar is a *target* the instrument is
built for (`POWER_TARGET_PP`), and every gate sentence that quotes it says so. What `V5-resolution`
actually blocks is narrower and answerable on any scenario: **a run that publishes a direction finer
than its own sample could resolve.** The gate reads three states from `claimPp` — a number means the
run concluded at that size, `null` means it measured and concluded nothing, and *absence* means the
lane does not report claims at all and is graded by the 6pp bar exactly as before. The distinction
matters because absence is not a claim of silence: a lane that never mentions the question must not
pass by omitting it. A scenario whose entire population resolves 9.05pp therefore reports that
number in the gate's sentence, claims nothing, and is not red for it — a permanently red line about
a sample nobody can enlarge is a line its readers learn to ignore.

## 9. What the architecture deliberately excludes

| Excluded | Reason |
|---|---|
| A server, a queue, a database | The host already has them; a library that needs them is a platform |
| A UI kit | The host owns the HITL surface; that is the whole premise |
| Model calls | The host owns the model and its keys |
| Fine-tuning, GPUs | The product's constraint: CPU or WebGPU, nothing else |
| A vector database | Scope filtering is the hard part; ANN is not the bottleneck below 100k |
| Cross-tenant aggregation | Without multi-tenancy there is nothing to aggregate, and pooling tenants is a privacy decision we do not want to make for a host |

## 10. Extension points

| You want to | Implement | Package |
|---|---|---|
| Store knowledge elsewhere | `MemoryPort` (seven methods) | your own |
| Teach a new domain | `Interpreter`, `editSemantics`, a payload type | your own, mirroring `nl2charts` |
| Use a model for free text | `LlmPort` (`complete(prompt)`) | your own client |
| Change admission behaviour | `Policy` overrides per host | `capture` |
| Project into a cognitive memory | `CortexProjection` in `@agentix-e/microglia-server` | your own |
| **Measure your own scenario** | `LaneAdapter` (load / prompt / parse / score / strata) | your own, beside the lane |

**The last row is the only extension point that is about the *evidence* rather than the product**, and it exists
because a claim of generality is only checkable from outside. A host that implements `LaneAdapter` gets the
protocol's gates that its own arms can support — named in the report, with the rest listed beside them and the
arm each would need — plus the paired statistics, the artefact validator and the pre-registration check, without
writing any of them. The dependency direction is enforced: `core ← protocol ← adapter`, and `protocol` may not
import an adapter.


Nothing else is extensible, on purpose. Every additional seam is a place where the guarantee about
what reaches a prompt could be weakened.

## 11. What is in this repository, and what is not

This repository is **the product and the evidence that gates it**:

| Here | Why |
|---|---|
| `packages/microglia` | the SDK: the library, its contracts, the evaluator-program layer, the four scenario adapters, the instrument that gates them, and the control plane that decides what may be promoted, behind fourteen entries |
| `packages/server` | the Hono routes, the MCP surface and the storage adapters — depends on the SDK, never the reverse |
| `packages/microglia/src/eval/bin/` | executable lanes that measure the library — replay invariants, the attack harness, L0/L2b/L4, the live model probes |
| `bench/` | the ablation study and its gate report |
| `scripts/` | the quality audit, the bundle-size gate and the conformance check |
| `.github/workflows/` | the gates: `ci`, `sota`, `poc-live`, `cortex` |
| `docs/` | the user guide, this architecture, the glossary |

The rule that decides a borderline file is **what it tests, not what it says**: if running it
tells you something about *this library*, it belongs here, even when the thing it measures is an
external build or a third-party package. `scripts/cortex-conformance.mjs` is the clearest case — it
projects a knowledge item through the adapter and compares the result against what cortex's own factory
produces — and it stays because that comparison is the only evidence that the structural copy of
`MemoryValue` is still accurate.

What is deliberately absent: project-level narratives such as a whitepaper, a technical design, a
roadmap, an audit log or a progress log. Those describe the *project* rather than the library and are
written for an audience that is not a host developer. `pnpm audit:repo` fails the build if one of
them drifts back into the repository.

### 8.4 What a rule did to the query, and why the corpus already holds it

Every committed benchmark case carries two statements the same model wrote for the same question — one with
the memory pack in the prompt and one without. The difference between those two strings is the pack's entire
footprint, and until R30 nothing read it. `packages/microglia/src/eval/sql-diff.ts` tokenises both, extracts their shape
(tables, columns, literals, select-list width, clause words, aggregates, nesting) and reports the diff; the
same module decides whether a name in the memory query is **grounded** — present in the question or the
evidence — or imported from a rule the question never asked about.

```text
[query-diff] 1534 cases: 692 unchanged, 73 reworded, 769 edited
[query-diff] imported-name n= 155  10+/ 25-  delta=  -9.68pp ± 7.48
[query-diff] F1 n= 155 delta=  -9.68pp vs    1.45pp gap= -11.13pp ± 7.61 p=0.0015 RESOLVES
```

Two properties make it a measurement rather than a story, and both are structural rather than promised: the
classifier's input type has four string fields — the two queries, the question and the evidence — so it cannot
reach the outcome it is later joined to, and it makes no model call, opens no database and records no clock, so
the workflow recomputes the artefact byte for byte. `query-diff.ts` joins the deltas to the scored outcomes and
reports each split with its own half-width, its database-clustered interval, an exact test and a Bonferroni
threshold; `gateReadingOf` prices the read-time filter that the split would license, without installing it.

The mechanism it isolates is narrow and worth stating plainly, because it is the reason the pack costs points:
**a query that imports a schema name the question never mentioned destroys an already-correct answer about seven
times as often as it helps one.** 35.71% of already-correct queries in that group were broken, against 4.56% in
the rest of the corpus, and the repair rate was flat. The whole accounting, and the two reasons the filter is
measured rather than shipped, are in `README.md` §"On a public benchmark, the prefix form is worth less than
nothing".

### 8.5 Where the imported name came from, and why the answer moved the claim

An imported name came from somewhere, and the corpus already knows which: the lane stores the rendered text of
every rule that reached the prompt, so a name is either in that text or it is not. `packages/microglia/src/eval/corpus.ts`
is the one join from a committed artefact to the readings — it resolves the pack's text (`injected` first, the
store second, and it says which), and `pack-mediation.ts` sorts each importing question into one of three
buckets.

```text
[mediation] 1534 cases, 155 importing an ungrounded name
[mediation] pack         n=  60 (38.7%)   3+/  8- delta=  -8.33pp destroyed= 36.36% base=36.7%
[mediation] schema       n=  94 (60.6%)   7+/ 16- delta=  -9.57pp destroyed= 34.04% base=50.0%
[mediation] unverifiable n=   1 (0.6%)   0+/  1- delta=-100.00pp destroyed=100.00% base=100.0%
```

The third bucket is not *invented*: a statement that failed to execute may have named a real column and failed
on something else, and collapsing it into "the model made a name up" would attribute a cause the record does
not carry. The bucket that matters is the second one, and it is 60% of the damage: the pack said nothing like
the name, the query ran, and the model took a real column out of the DDL. **The pack's damage is a trajectory
change, not a dictation of names**, which is why a filter on rules cannot reach most of it — and why the filter
that can is the read-time check on the query.

`gate-stability.ts` then asks how much of the filter's estimate is an artefact of the corpus: one database
removed at a time, a permutation null of random discards of the same size, and a balanced split by database.
All three pass (leave-one-out +0.77 to +1.25pp, p = 0.0002, halves +0.76 and +1.22pp), which is a statement
about stability across sub-samples and not about a new sample — both halves were in the corpus the hypothesis
came from, and the artefact says so rather than leaving a reader to assume it.

### 8.6 A split is a manifest, and the third one rewrote five assumptions

The lane can measure three BIRD question sets. Adding the third looked like a constant and turned out to be
five assumptions, each of them invisible because the first two splits happened to satisfy it.

```text
         eval/manifests/bird-<split>.json
                    │
     ┌──────────────┼───────────────┬────────────────┐
     │              │               │                │
  url + digest   questions      nested archive   databases
     │              │               │                │
  download       parse          extract          selection
  (streamed)     (3 shapes)     (pair or none)   (what is scored)
     │              │               │                │
     └──────────────┴───────────────┴────────────────┘
                    │
              poolOf(rows, split)      ← the split's own scoring rule
                    │
              withinDatabases(...)      ← what the manifest selects
                    │
              requirePopulated(...)     ← refuse a schema-only database
                    │
                   stop  ← everything above runs in `pnpm eval:split-precheck`
```

**The five assumptions, and where each one now lives.**

| assumption | how it was hidden | where it lives now |
|---|---|---|
| the archive has a nested database zip called `dev_databases.zip` | true of `dev`, absent from `minidev`, and the extractor's `existsSync` guard made the absence look like a design | `manifest.nested` + `nestedRoot`, read as a pair or not at all |
| a question has a `difficulty` | true of `dev` and `minidev`; `train.json` has no such field on any of 9,428 rows | `isSimple(difficulty: unknown)`, whose answer for a non-string is **no** |
| the archive is small enough to buffer | 346 MB is a large allocation and a survivable one | a stream to a `.part` file, then a rename |
| databases live under one of three roots | all three roots were `dev`/`minidev` layouts | `resolveDatabase(dir, id, roots)`, with the root read from the manifest |
| an artefact name is a two-way choice | there were two splits | `ARTEFACT_IDS: Record<Split, string>`, so a fourth split cannot compile without a name |

**The precheck is the part worth reusing.** It runs everything above and stops before the first model call,
which makes "can this split be measured" a question with an answer that costs nothing. Its output on the real
archive:

```text
[precheck] train: 9428 questions, 7829 selected over 58 databases — ready
[precheck] dev: 1534 questions, 1534 selected over 11 databases — ready
[precheck] minidev: 500 questions, 350 selected over 11 databases — ready
```

The 350 is the check on the checker: it is the number every transfer experiment in this repository calls that
slice, and it was reproduced from the file by the pool rule rather than supplied.

**Why the unit tests could not have found any of it.** Every test loads a fixture, and every fixture was
written against the split the code was written against. A field that exists in `dev.json` and not in
`train.json` is invisible to a suite whose corpus has the field — 2,353 tests and four coverage dimensions
above 99.6% do not help, because the thing that is wrong is the data. The only way to find this class of defect
is to run the loader against a second dataset and stop before the expensive part.

### 8.7 The out-of-sample verdict is an artefact, and it recomputes without a model call

R30 stage 2 cost 14,479 calls once. Everything that can be said about it afterwards is arithmetic over
`per_case`, so the verdict is a committed artefact recomputed on every push rather than a paragraph
somebody remembers writing.

```text
  poc-sota-bird-dev-R26-channels.json ──┐
  poc-sota-bird-train.json ─────────────┤
                                        ▼
                            diffCasesOf(run)        ← one join point, both corpora
                                        │
        ┌───────────────┬───────────────┼───────────────┬───────────────┬─────────────────┐
        ▼               ▼               ▼               ▼               ▼                 ▼
  clusteredDeltaOf  foldSignTestOf  gateReadingOf  featureOf(F1)  memoryDiscordance  adjudicate
   (databases)      (5 folds,       (the filter)   (imported      Of (repairs        OutOfSample
                     exact binomial)               name)          against breaks)    (P1–P5)
        └───────────────┴───────────────┼───────────────┴───────────────┴─────────────────┘
                                        ▼
                              poc-out-of-sample.json   ← 36 assertions in CI
```

**Four design decisions in that pipeline are load-bearing.**

*The registration is data.* `OUT_OF_SAMPLE_PREDICTIONS` holds P1–P5 as predicates over a reading, with
the sentence each one was registered as. A prediction cannot be re-read once its number is in: the
predicate decides, and the sentence that goes into the documentation is the one that was registered.

*A corpus describes itself.* `splitOfName` reads the artefact's own `dataset` field, and
`stabilityFramingOf` builds every corpus-dependent clause from the numbers it was given. Before this,
the stability reading's title quoted dev's `+1.30pp` while the file was pointed at train, and its
`unmeasured` block asserted that no split of this corpus could be out of sample — about the one corpus
for which that is false. Prose in an artefact is not covered by tests, so it has to be generated.

*The unit of resampling matches the unit of the claim.* Questions inside a database are not
independent; a rule reaches all of them. `clusteredDeltaOf` resamples databases and returns `null`
rather than a point estimate when the corpus has fewer than two, because one cluster resampled is the
same cluster and every effect would "resolve".

*The delta is not the whole reading.* One number invites "memory is bad", and the corpus can be split by
what memory did instead of by what it was worth. `memoryDiscordanceOf` does that split and then asks the
filter what it can see of each half. Out of sample the pack repairs 187 of 2,925 wrong answers and breaks
237 of 4,075 right ones — 0.79 repairs per break — while the two *rates* (6.39% and 5.82%) point the other
way, because the bases are not the same size: more questions are right without memory than wrong, so a
break rate buys more breaks than the same repair rate buys repairs. That is a base effect, and it is why
the arm can flip sign while both mechanisms stay put. A filter that could see every break would be worth
3.39pp; this one discards 548 questions, catches a third of the breaks, gives up a fifth of the repairs and
realises 15.2% of that ceiling. `realisedPp` is `gate.improvementPp` computed from the confusion matrix
instead of by re-reading the corpus, and the test that holds them equal is the test that the two accounts
of the filter are one account.

**What the pipeline cannot do** is as much a part of it. It compares no accuracy across splits — dev
and train share no database, so only the paired differences are the same quantity — and it does not
re-adjudicate a refuted prediction. P2 predicted the arm would be non-positive *and* not significantly
different from the control. Out of sample it is −0.71pp with an interval that excludes zero, so P2 is
reported as refuted, in the artefact, on every push, in the same table as the four that held.

### 8.8 The filter is differential, and stage 0 is the corpus read a third way

The read-time filter's public definition is one sentence — *discard a statement that imports a name the
request never implied* — and every reading of it through §8.7 compared two statements: the served query
and the bare one. That leaves a question the definition cannot answer on its own and a deployment has to
answer: does the *query* carry the signal, or only the *difference*?

R33 stage 0 answers it from the same two artefacts, because `per_case` stores both queries. The rule is
not re-implemented — `diffQueries('', sql, …)` is the same tokeniser and the same two grounding modes
with an empty baseline — so the only thing that differs from §8.7's covariate is the anchor.

```text
  per_case.baselineSql ─┐
  per_case.predictedSql ┤→ diffQueries('', sql, question, evidence) → ungrounded{,-Loose}
  per_case.question     ┤        │                                        │
  per_case.evidence     ┘        │                                        ▼
                                 │                     flagged / clean, and the outcome of each
                                 │                                        │
                                 ▼                                        ▼
                        the same rule, both arms      validityReadingOf: accuracy per group, clustered
                        of both splits               gap over databases, Fisher, sensitivity,
                                                     specificity, Youden's J
```

**Four decisions, and each one is a way the reading could have lied.**

*An empty baseline is the experiment.* Reporting the flag rate of the served query with the anchor still
in place would have reproduced §8.7 and measured nothing new. What the empty anchor buys is the one number
that decides the product: the rule fires on **94.8%** of bare attempts, because a correct query names
tables and columns no question spells out. A check that flags almost everything is not a check.

*The gap and Youden are different claims, and only one of them survives.* The flagged group is 12.58pp
less accurate on a clustered interval that excludes zero — that part of the signal is real. But 94.8% of
the corpus is in that group, and the 5.2% left out are the questions whose tables appear in their own text.
That is a difficulty proxy, not a validity proxy, and Youden's index — `sensitivity + specificity − 1` —
is the statistic that ignores the base rate. It reads **0.0257** here against **0.1068** for the anchored
filter. A reading that reported the gap alone would have called the question-only check a success.

*Both rules, before either number.* The registration named the strict rule as primary and required the
morphological one beside it, because a rule chosen after seeing both is not a rule. Loosening it to accept
inflected identifiers cuts the flag rate to 75.8% and lifts J to 0.0700 — still under the bar. That
column is what forecloses the obvious next move ("fix the tokeniser") without spending a round on it.

*A saturated flag rate hides what a conditional one shows.* P6 asked whether the pack imports a name
more often than the bare query, and on this corpus that question has no room to answer: 94.8% of bare
attempts are already flagged. Asked on the questions the bare rule *passes*, it does answer — of 1,693
clean questions the pack's query imports a name on 99 (**5.8%**), against 24 of 395 on dev (**6.1%**).
That is §8.7's imported-name finding reproduced under a second rule, and it is the one positive result
this stage produced: the phenomenon is real, and the standalone check is not.

*A case with no query is excluded, and counted.* Ten of the 7,000 train rows carry no `baselineSql` at
all. The predicate is undefined on the empty string, and treating those rows as unflagged would put ten
known failures into the clean group and pull the gap toward zero. `excluded` travels with every reading;
`prereg/R33.md` Amendment 1 records both treatments and what the choice costs, including that it is the
difference between P3 holding and P3 failing.

**What the stage concluded.** Shape 1 of R33 — ship the check alone — is refuted as specified, and the
reason is structural rather than a tuning shortfall: the filter measures a *difference*, so any deployment
that wants it has to generate twice and compare. Combined with §8.7's ceiling of 3.39pp and its realised
15.2%, that closes the product question. The lane stays in CI because the negative is now a number: a
tokeniser change that moved the flag rate or J would have to argue with a workflow that asserts eighteen
of them.

### 8.9 Admission, not dose: the bar is the bare odds, and the population is the variable

§8.7 measured the exchange rate — repairs over breaks — as a property of what the pack *says*, and §8.8
closed the last product shape that assumed a better item was the way back. Both compared that rate to
parity. It is not measured against parity, and the correction is arithmetic rather than empirical.

**A repair can only happen on a question the bare model got wrong, and a break only on one it got right.**
Out of sample the corpus has 2,925 of the first kind and 4,075 of the second, so a memory that repairs as
often as it breaks still loses: equal *rates* on unequal *bases* is a net cost. The rate at which memory
breaks even is the bare odds of being right:

| quantity | value | derivation |
|---|---|---|
| repairs | 187 = 6.39% of 2,925 | §8.7 |
| breaks | 237 = 5.82% of 4,075 | §8.7 |
| exchange rate | 0.789 | 187 / 237 |
| **break-even exchange rate** | **1.393** | 4,075 / 2,925 |
| repairs needed at fixed breaks | 8.10% (+1.71pp) | 5.816% × 1.393 |
| breaks needed at fixed repairs | 4.59% (−1.23pp) | 6.393% / 1.393 |

Memory is not 21% short of useful. It is **43% short**, and every sentence the project wrote about "close
to a wash" was measuring against the wrong zero.

**The asymmetry is in the population, and that makes admission a separate mechanism from dose.** A
question the bare model already answered cannot be repaired and a question it got wrong cannot be broken,
so a gate that admits memory only to the second kind has a break rate of zero *by construction* and
receives the whole repair rate as net gain — **+2.67pp**, the largest number this programme has had in
front of it. That is a different intervention from the read-time filter, which removes breaks after
generation and is capped at 3.39pp; the two ceilings are the two halves of a 6.06pp oracle.

```text
  question ──► gate (question + this database's history) ──► admits? ──► memory ──► answer
                  │                                              │
                  │ no                                           │ yes
                  ▼                                              ▼
              bare answer                            breaks impossible by construction
```

**Four decisions, and each one is a way the reading could have lied.**

*Precision, not accuracy, is the quantity a gate is scored on.* The admissible bar is
`q > b / (r + b)` — 47.64% against a 41.79% base rate. A gate does not have to be accurate, calibrated or
even good; it has to be six points better than random. That is a much lower bar than the filter's Youden,
and it is why the reading was worth running at all.

*Split by database, not by question.* A gate that admits one question in a schema and not its neighbour
is not a deployment anyone can run, and §8.6's clustering argument means a question-level split would put
the same correlation on both sides of the wall. 58 databases deal 29/29, and no database appears twice.

*The gate score is a property of the whole corpus.* The neighbour set in the self-knowledge score stays
whole; only the questions being judged are split. A leave-one-out estimate recomputed inside each half
would answer a different question on each side and the confirmation number would confirm a rule that was
never selected.

*The control is a recorded arm, not an assumption.* Random admission at six shares has to scale with
coverage, or the estimator is at fault and every other number in the artefact is void.

**What the reading found, and the part that was not predicted.** The self-knowledge gate — SKR's kNN
signal in lexical form, the share of a question's ten nearest neighbours in the same database that the
bare model got wrong — reaches **62.4% precision** where the bar was 47.64%, and returns **−0.05pp**.
The arithmetic was not wrong. It was about the wrong population: **the precision bar is a property of the
admitted set, not of the corpus**, and selection moves it.

| gate threshold | coverage | precision | bar inside the set | repair rate inside | break rate inside |
|---|---|---|---|---|---|
| 0.10 | 94.5% | 41.8% | 46.5% | 6.32% | 5.50% |
| 0.30 | 64.5% | 50.8% | 52.3% | 6.23% | 6.84% |
| 0.50 | 35.6% | 62.4% | 63.3% | 5.61% | **9.68%** |

Precision climbs 20.6pp across the sweep and the bar climbs 16.8pp with it, because the break rate inside
the admitted set nearly doubles while the repair rate does not move. A question whose neighbours failed
is not a question the pack can repair; it is a question the model is **unstable** on, and an unstable
answer is one the pack breaks as easily as it fixes. The gate is selecting variance, and variance is
symmetric — the same property that makes memory a wash without a gate.

**What it closes.** Thirty registered points across five gates reach **+0.11pp** of the 2.67pp ceiling out
of sample — 4.0%, on an interval that covers zero. §8.7's filter realised 15.2% of its own ceiling and
still did not pay, so the removal route was four times as efficient and also failed. The public product
consequence is unchanged — nothing ships — but the reason is now three-layered rather than one: the item's
content does not matter (§8.5), its quantity does not matter (§8.6), and the population cannot be selected
by anything measurable before generation.

### 8.10 The ledger: a rule has a record, and the record is not a property of the rule

§8.9 closed the population. What was left was the store itself, and it has one operational form: **prune**
the rules that break and keep the ones that repair. Pruning presupposes that a rule's net effect travels
from the questions it was measured on to the questions it will be shown on, and that presupposition had
never been tested. It is false, and the way it is false is worth the section.

**The unit had to be fixed before the question could be asked.** Attribution is not exclusive: a pack
holds two rules, and a flip is credited to both. 7,000 questions therefore produce **13,578 injections**,
349 of them on a repaired question and 462 on a broken one — counts that do not add to the 424 flips
because each flip is named twice. Every number below is per injection.

**Heterogeneity is real, and the null is the whole design.** A binomial null would compare each rule's
rate to the corpus rate and find differences every time, because two rules in the same pack move together.
The null used here permutes *outcomes across questions* — every rule keeps exactly the questions it was
shown on and only what happened on them moves — so what survives is association that the pack structure
cannot explain. It survives: χ² **293.3** against a null mean of **209.6** and a 99th percentile of
**280.4**, p = **0.0047**.

**And it does not replicate.** Databases are dealt 29/29 by a stable hash and each rule's net rate is
measured twice, on questions the other measurement never saw:

| | value |
|---|---|
| rules compared (≥ 5 showings in each half) | 135 |
| correlation of the two measurements | **−0.134** [−0.296, +0.036] |
| sign agreement, over the 53 rules that moved twice | **49.1%** |
| Spearman–Brown, full length | **−0.309** |

A negative reliability is not "no signal"; it is a signal whose second measurement would be better
inverted. So the store's heterogeneity is an **interaction between a rule and a database** — 203 rules
against 58 schemas, 11,774 cells over 424 flips — and not a per-item quantity anyone can rank.

**The actionable form fails flatly.** A coarse flag is the version of the ledger a deployment could
actually use: negative net over at least ten showings. It flags 58 rules covering 2,545 of the 3,770
confirmation questions, and those returned **−0.55pp** against **−0.49pp** for the questions carrying no
flagged rule — a difference of −0.06pp on [−1.97, +1.56]. The flag is not a noisier version of the ledger;
it is no signal.

**One structural variable does move, and it is not the content.** Pack size is assigned by retrieval —
a question gets one rule when only one clears the threshold — and the two populations are not the same
questions:

| pack | questions | repair | break | net |
|---|---|---|---|---|
| one rule | 423 | 12.50% (25/200) | 5.38% (12/223) | **+3.07pp** |
| two rules | 6,576 | 5.94% (162/2,725) | 5.84% (225/3,851) | −0.96pp |

**+4.03pp [+0.76, +6.62]** on a database-clustered interval. On four other artefacts of at least 1,534
questions the same contrast runs +4.14, +3.13, +0.62 and +0.36; on all twelve 350-question pilots it is
negative, three of them with intervals excluding zero. The sign tracks the corpus, which is what a
sample-size explanation predicts and what a mechanism explanation would have to argue against — and §8.11
is the arm that assigns pack size instead of observing it. The answer is that the contrast does not
survive assignment.

```text
  what was tested            what it showed                    what it licenses
  ─────────────────────      ────────────────────────────      ────────────────────────
  dispersion vs null         rules differ (p = 0.0047)         nothing
  split-half replication     r = −0.13, sign 49.1%             nothing: a prune is a coin
  coarse prune flag          −0.06pp [−1.97, +1.56]            nothing
  pack size (observed)       +4.03pp [+0.76, +6.62]            one arm (R36)
```

**What it changes about the product statement.** The four earlier negatives were about *the same pack used
differently*. This one is about the items themselves, and it is the strongest form the negative has taken:
**a rule has no per-item value that transfers, so a store cannot be improved by editing its items one at a
time.** Only two levers are left, and both are designs rather than edits — the grain at which memory is
written, and the number of items a prompt carries.

### 8.11 The pack is not additive, so the item count is not a knob

R35's one positive number was a property of the questions, and the arm that says so had already been paid
for. R25 carried `full-one` as a *dose* control: the same retrieval, the same order, the first item and no
second one, built from the pack `full` carries so that the two prompts differ in one field. Re-read as an
assignment test on the same 1,534 questions it reads **−0.33pp [−1.65, +1.25]** clustered by database, 42
gained against 47 lost, p = 0.67.

**Why the observation reversed.** The +3.13pp came from questions retrieval happened to serve a single
rule, and those questions are not the same questions:

| | questions | repaired (of repairable) | broken (of breakable) |
|---|---|---|---|
| packs of one | 401 | 18 of 189 (9.5%) | **9 of 212 (4.2%)** |
| packs of two | 1,133 | 42 of 468 (9.0%) | **52 of 665 (7.8%)** |

The repair rates are the same to half a point; the break rate is nearly halved. Singleton questions are
questions where the store had one relevant thing to say, and a store that says one thing breaks less.
Giving every question a single rule hands back that break rate — and hands back the repairs with it.

**The number nobody had: what the second item is worth.** The two arms differ by one rule, so the contrast
decomposes into four cells, and the four do not look like a subtraction.

```text
  the question was …            pair right   pair wrong
    bare model wrong (repairable)      23           15     ← the second item repairs 23, prevents 15
    bare model right (breakable)       24           27     ← it prevents 24 breaks, causes 27
```

The second rule carries **23 repairs** and causes **27 breaks** — 0.85 per break, so on its own record it
is a net harm, which is why a naive reading of R35 predicted truncation would help. It also *prevents 15
repairs and 24 breaks*: the same first rule behaves differently when it is alone in the block. The four
cells sum to the measured −5 questions, and the identity is a test (`assignment.test.ts`).

**Why that matters more than the sign.** A pack's effect is not a sum over its items. Anything that tunes
the number of items — a budget, a top-k, a density panel — is tuning an interaction it cannot observe, and
the exchange rate says the same thing from the other side: the pair clears **0.737** of the bare model's
1.335 hurdle and the single rule clears **0.672**, so truncation moves the arm *away* from paying.

**Read per fold, and then on a second store, the interaction is never decidable.** The store is distilled
once per fold, so §8.11's four cells are five readings rather than one, and `foldsOf` returns them with an
interval each. The split is seeded, so fold *k* holds the same questions in both store draws the project has,
which makes the two tables **paired** — `foldPairsOf` reports, per fold, whether the sign survived and whether
each draw's interval spans zero:

| fold | questions | first draw | second draw | both span zero |
|---|---|---|---|---|
| 0 | 307 | 0 | −2 | yes |
| 1 | 307 | −4 | −1 | yes |
| 2 | 307 | +4 | +5 | yes |
| 3 | 307 | −5 [−2.55, −0.66] | −1 [−2.93, +2.06] | first **no**, second yes |
| 4 | 306 | 0 | −2 | yes |

The rows sum to each draw's pooled net (−5 and −1) by construction, and that identity is asserted at both
levels. Three folds keep their sign; the two that do not are exactly zero on the first draw and have none to
keep. **The one fold that looked decided — fold 3, the only interval in either draw that excludes zero —
covers zero on the second store**, and the fold that is positive twice spans zero both times. So the
per-fold table's verdict is neither "the pack disagrees with itself" nor "the effect lives in one fold": it
is that no fold in either draw clears noise, and the count lever therefore has nothing to be calibrated
against. The architecture consequence is the same as the pooled one and better supported: no rule-count
setting, and no prune, because both would be a decision on a quantity with no decidable fold.

**Gates.** `V62-assignment-instrument` (the arm is a truncation: one item at most, every question asked,
the block changed on at least seven tenths of them) and `V63-assignment-reproduces-the-lane` (this reading
agrees with the lane's own `arm_pairs` entry to a hundredth of a point on the delta and exactly on both
discordant counts). Both are emitted by this module rather than by a dispatch, which has one consequence
worth knowing when you read a registration: `prereg/R36-pack-assignment.md` names the lane's thirteen gates
in its header, not these two, because that field states what the round's dispatch emits — see the audit record §34.7 for the push that caught the difference. `pnpm eval:pack-assign` recomputes the artefact from the committed run and the workflow
asserts thirty-two of its fields on every push; the module is at 100% on all four coverage dimensions.

**What it changes about the product statement.** Both remaining levers were designs. One of them — how many
items a prompt carries — is now measured, and it does not pay. What is left is the unit of memory itself:
the grain at which a correction is written.

```text
  what was tested            what it showed                    what it licenses
  ─────────────────────      ────────────────────────────      ────────────────────────
  pack size (observed)       +3.13pp [+0.87, +5.23]            nothing: selection
  pack size (assigned)       −0.33pp [−1.65, +1.25]            nothing: sign reversed
  the second item            23 repairs / 27 breaks, 0.85       nothing: not additive
```

### 8.12 The grain of a write: a definition has a key, and this corpus does not reuse one

Six routes closed with the corpus held fixed — which rules are stored, how many reach the prompt, which
survive a filter, which questions they are shown to, whether an item carries a value that travels, and
what a correction is rendered as. Every one of them changed *which* sentences arrived, or how many, or
what they were called. None changed what an item **is**, and that is what this section measures.

**The record already contains the comparison, and it is not close.** BIRD attaches a curated sentence to
most questions — 142 characters, mean, of what one term means in this database — and removing it costs
**17.01pp** on the dev split, paired, clustered by database (`R24`, n = 1,534). The distilled rule pack
on the same split costs **−0.59pp**. Two objects in one prompt slot, and the difference is neither the
author nor the wording:

```
  what was measured                       what it showed     what it licenses
  ─────────────────────────────           ────────────────   ─────────────────────────────
  the corpus's own definition, removed    −17.01pp           a definition is worth a lot here
  the distilled rule pack, added           −0.59pp           advice is worth nothing here
  the two together (the interaction)        none              they are not substitutes (R24)
```

**Why a definition and a rule are different objects.** A rule states something about a class of
questions and has no referent in the one in front of the reader, so it is applied wherever it is read —
which is what §8.10 measures when it finds the pack naming entities the question never mentioned. A
definition has a **key**: the term. It can be retrieved by the word it is about, and it can speak only
on a question that contains that word. Both properties are mechanical predicates over text, and
`packages/microglia/src/eval/lexicon.ts` enforces them rather than asking a model to respect them:

```
  write time   admit only when payload.term occurs in the question that taught the entry
  read time    render only when the held-out question still contains the term
  V64          re-reads every rendered line and fails the run if a term is not in its question
```

**What the arm read, and why the round is inconclusive rather than negative.** `full-lexicon` is a
second store distilled from the same corrections under a different instruction, rendered under a heading
that says what the block is, at the same 1,200-character budget and in the same position. It rendered on
**132 of 1,534 questions — 8.6%**, below the 25% the registration fixed before the run, so the first
refutation clause fires: **inconclusive by feasibility**. The reason is arithmetic:

| step | count |
|---|---|
| corrections the lexicon store distilled | 547 (≈110 per fold) |
| entries written | 179 (**0.33 per correction**) |
| distinct terms among the 179 | **13** |
| held-out questions containing one of them | **132 (8.6%)** |
| reached by the two most common terms (`cards`, `drivers`) | 107 of 132 (**81%**) |

A definition is reusable only where the corpus reuses a phrase, and this corpus does not. The entries
themselves are the right knowledge — `"2010 season" denotes the season labeled 2009/2010, not the
calendar year 2010` — and 127 of the 132 questions they reached already carried a curated definition from
the corpus. So the object is right and the reach is the problem, which is the same structural fact R6
reached from the transfer side ("the units are demonstrations"), now measured without a probe.

**What it does to the product statement.** On this corpus the grain is **not refused and not reachable**:
nothing a host can do moves the phrase-reuse rate of questions written independently, and the only lever
that remains on the write side is the distiller's yield, which is a property of the model rather than of
the memory. A deployment whose questions *do* share vocabulary — a product with a stable schema and
recurring phrasing — is the setting in which this representation would be testable at all, and that is
the product face (S1), not this benchmark.

```
  what was tested                 what it showed                      what it licenses
  ──────────────────────────      ──────────────────────────────      ────────────────────────────
  definition grain, coverage      132/1,534 questions, 8.6%          nothing: below the 25% bar
  entries per correction          0.33                                 a definition is rare
  terms reused by held-out        13 of 179                           the corpus has no reuse
  on the questions it reached     5 repaired, 4 broken                nothing: n = 132
```

**Gates.** `V64-lexicon-is-licensed` is emitted by the lane that measured the arm rather than by the
shared protocol, because no other lane has this representation: it fails a run whose store learned
nothing, whose block rendered nothing, or whose renderer showed a term the question never used — three
ways to publish a clean null without measuring anything. The module is at 100% on all four coverage
dimensions and the workflow asserts fourteen fields of the reading on every push.

### 8.13 Why 8.6% was a ceiling: the vocabulary a corpus defines is the vocabulary it says once

§8.12 closes with a reach of 132 of 1,534 questions and an attribution — "a definition is reusable only
where a corpus reuses a phrase, and this one does not." The attribution is testable without a model call,
because the corpus ships a store of definitions of its own. BIRD attaches an `evidence` block to **90.35%
of dev questions**, and the block is a mapping rather than prose:

```
  Eligible free rate for K-12 = `Free Meal Count (K-12)` / `Enrollment (K-12)`
  driver reference name refers to driverRef
```

Read as `{key, value}` pairs, those annotations are the key universe a definitional memory could have had.
`packages/microglia/src/eval/frontier.ts` reads them with three narrow shapes (91.3% of annotated questions yield a
mapping), ranks the 1,559 distinct keys by the questions they reach, and returns reach as a function of
store size.

**The first frontier was a frontier of English.** Ranked raw, **two keys reach a quarter of the split**:
`list` and `name`, each annotated exactly once and each occurring in hundreds of questions. They are not
terms the corpus defines; they are words it happened to write a line about. The separator is the corpus's
own judgement — **density**, annotations over occurrences — and it is decisive:

| keys by the questions that mention them | mean density |
|---|---|
| three questions or fewer | **0.967** |
| fifty questions or more | **0.077** |

A phrase the corpus mentions once is annotated almost every time. A phrase it mentions fifty times is
annotated one time in thirteen. That is the inversion this round found, and it is why a definitional store
runs out of reach: **the words that need defining are the words a corpus says once**, and a memory applied
across questions can only act on words that come back.

| store size | raw keys | density ≥ 0.5 | density ≥ 0.8 | density = 1 |
|---|---|---|---|---|
| 13 keys (the arm's own count) | 1,026¹ | **241** | 148 | 78 |
| keys to reach 25% | 2 | 53 | 233 | 318 |
| ceiling, every key held | 95.2% | **65.9%** | 55.2% | 52.3% |

¹ the raw figure at 13 keys is dominated by the same generic words and is not a vocabulary frontier.

**So the arm was near the frontier and the frontier is low.** At its own 13 terms the vocabulary frontier is
241 questions against the arm's licensed 132 — a factor of 1.83, inside the band the three thresholds
produce. The arm therefore was not badly constructed, and §8.12's conclusion survives; what does not survive
is its reason. The corpus does repeat phrases (346 keys recur). It simply does not repeat the ones it
defines.

**Two scopes decide the arm's own number, and a reading that misses one measures a store nobody built.** The
lane keeps its lexicon per fold *and* per database (`lexiconByDomain.get(row.db_id)`). Scoped by fold only,
the arm appears to license 141 questions and serve 132, which reads as nine silently dropped. Scoped by
nothing, it appears to license 201, which reads as a third of its reach lost to a character budget. Neither
is true: **132 licensed, 132 served**, and the difference was the reading's denominator rather than the
lane's behaviour.

**Gates.** `V66-frontier-is-a-curve` refuses a reading whose curve is not monotone, whose whole key set
reaches nothing, or whose last point is not the union of every key — a reach curve that is not a curve is a
matcher that disagrees with the corpus. `V68-the-annotations-were-parsed` refuses a key universe that came
from the parser rather than from the corpus. `V67-the-store-was-redundant` is advisory and reports that 179
entries bought 13 distinct terms. The module is at 100% on all four coverage dimensions and the workflow
asserts sixteen fields of the reading on every push.

### 8.14 Why the memory disagreement was a sample size: ninety-eight rows and eighteen decisions

`power.ts` audits artefacts: one row per committed run, its memory contrast, and the difference that run
could have detected. Twenty artefacts is twenty answers, and the record's claims are not twenty — they are
the **ninety-eight arm rows** inside those artefacts. `values` at +1.17pp, `linked` at −9.26pp, `full-one`
at −0.20pp, `full-lexicon` at −0.59pp: every one is an arm, none is an artefact, and none had ever been put
beside its own resolution. The audit record §25.7 carried the gap on a schema question — *is an arm an artefact?*

**The answer is no, and an arm does not need to be one.** An artefact is the unit the validity gates
certify: one dataset, one fold partition, one call budget, one set of vetted outcomes. An arm is a column of
that same run. It inherits the gates and contributes one number the gates never read — how many questions
changed hands between it and its control — so it needs `(helped, harmed, n)` read as a row rather than a
validity schema of its own.

**The ledger.** Three arithmetic columns over the committed artefacts:

| column | what it is |
|---|---|
| delta | `(helped − harmed) / n`, recomputed, and compared with the delta the artefact printed |
| half-width | `1.96 · √(helped + harmed) / n`, the 95% interval |
| floor | `√(z²·d/n)` at `z = 2.802` — the smallest delta 80% power would have found |

A row is **decided** when its delta clears the floor, which is `V5-resolution`'s bar and is strictly
stricter than the 95% interval. The two bars are printed for every row because they disagree on real rows:
the 7,000-question train run reads −0.71pp with a 0.82pp floor — inside the interval, outside the power bar —
and a table with one column would have hidden exactly the run that matters most.

**The price.** For every undecided row, `n = z²·d / δ²` with the run's own discordance: the questions it
would take to decide an effect of the size it found. A zero effect has no price and is `null` rather than an
enormous integer, because "infinitely many questions to decide whether nothing changed" is the true
statement.

**The replication.** Each contrast name across the runs that measured it, decided ones counted separately.
Runs are **not** pooled — minidev, dev and train are different samples with different fold partitions and
different stores — so what is reported is the count of runs, the count that could decide, and whether the
decided ones agree. With one decided row the answer is `null` rather than `true`: a set of one has no
agreement to report.

**The shrinkage.** For each contrast measured at more than one size, the median `|delta|` at each size. A
genuine effect does not shrink because more questions were asked. The confound is disclosed rather than
corrected: rows at different `n` are different rounds with different stores, so a fall across sizes is a
fall across experiment families and the row counts are published beside it.

**What the ledger found.** Eighteen of ninety-eight rows are decided, and **every decided row is larger than
4.5pp**. The three design sizes impose median floors of **4.38pp at 350 questions, 2.07pp at 1,534 and
0.82pp at 7,000**, so the pilots that produced most of this record's beliefs could not have seen a 1pp effect
had one been there. `full − none` has been measured **20 times: 18 negative, 2 positive, 1 decided, 6 inside
a 95% interval**, and its median magnitude falls from **2.86pp on 350 questions to 0.33pp on 1,534** — which
is what an exaggerated small-sample effect looks like. The counter-example is kept because it is why the
instrument can be trusted: `linked`'s schema pruning reads **7.71pp at 350 and 9.26pp at 1,534**, the only
contrast in the record whose effect grows with the sample, and it is decided at both sizes.

**Gates.** `V69-every-arm-is-a-row` (blocking) compares the rows found while scanning with the rows emitted,
because silent omission is the failure this record has made in four layers and a short table looks exactly
like a complete one. `V70-the-ledger-reconciles` (blocking) refuses any row whose printed delta is not the
one its own counts imply — one failure means that delta describes a population nobody ran.
`V71-the-price-is-not-below-its-own-sample` (advisory) checks the biconditional between `decided` and
`requiredN`, because those are two spellings of one inequality and a disagreement means the formulas drifted.
The module is at 100% on all four coverage dimensions and the workflow asserts fifteen fields of the
reading on every push.
### 8.15 The layer split: a package for the adapter, and a gate for the claim it licenses

Stage 3 of the protocol/adapter refactor is the move that makes the library's central sentence
checkable: *the measurement apparatus is scenario-agnostic and the scenario is a bounded set of
modules*. Stage 1 moved the gates and the paired statistics into `protocol`; stage 2 made the τ² lane
supply them and narrowed the claim to the apparatus. What was left was the SQL itself, sitting in
`eval` beside the protocol with no line saying which module was which.

**The cut is one question about a signature: does the function mention a database?** Six modules answer
yes — `sql-exec` opens a SQLite connection and returns rows, `sql-guard` bounds a statement, `sql-diff`
reads two statements and says how they differ, `schema-link` matches question words to schema names,
`m-schema` renders a schema, `value-samples` reads column values — plus `canonical`, the one function
that had been living inside `sota.ts` and defining what "the same rows" means. All seven are
`packages/microglia/src/sql`, `@agentix-e/microglia/sql`, and the graph they complete is:

```
core ← protocol ← sql ← eval
                ↖ browser ← node
```

**Three modules answer yes and stayed, and each has a reason rather than a shrug.** `bird-data` opens
SQLite to read a *corpus* rather than to answer a question, and it depends on the artefact schema, which
is the protocol's. `link-bind` needs the rule-template engine, which is a knowledge representation and
not a SQL one. `exec-signature` is a measurement signal over execution shapes, read by the pool and the
signal gate. The distinction is not "mentions SQL" — it is *which layer the module actually depends on*.

**The move changed no number, and that is checkable.** All 31 committed artefacts revalidate through
`pnpm eval:protocol`, and every reading in the `pnpm check` chain rewrites its artefact byte for byte.
A mechanical stage is worth doing only if it can be verified mechanically, so this one is.

**Then the table became a reading.** The recorded coupling reading published a table — 11,764 lines of
text-to-SQL, 37.2% of the repository, zero in `core` — measured once by hand. `packages/microglia/src/eval/coupling.ts`
recomputes it on every push:

| column | what it measures | why it is not a guess |
|---|---|---|
| lines | per production module, excluding `index.ts`, `bin/`, `__tests__/` | a re-export surface has no decision in it, and counting it makes the denominator depend on how many subpaths a package chose to expose |
| scenario words | the strict list `sql`, `sqlite`, `nl2sql`, `text-to-sql`, `bird`, `m-schema` | `query`, `schema`, `table` and `column` are excluded because they are also a memory store's vocabulary, and a gate with false positives gets suppressed |
| code vs comments | counted separately, comments stripped by a lexer | a module that explains in prose why it is *not* SQL-specific must not be counted as SQL-specific |
| verdict | `adapter`, `deferred` (with a reason in the source), or `general` | the classification is data, so a thirteenth coupled module cannot arrive silently |
| edges | package imports parsed from specifiers, with `upward` computed from a rank table | the direction is checked rather than drawn |

**The lexer is load-bearing and it was wrong first.** The initial stripper tracked quotes and comments
but not regular expressions, so `/^- "([^"]+)":/` in `lexicon.ts` put it inside a string it never left:
the module's remaining comments were swallowed and the scan reported the module as SQL-coupled. The
repair is the standard disambiguation — a `/` after a value divides, a `/` after an operator opens a
regex — with `[...]` honoured inside a literal and flags consumed after it. Three tests exist because
three shapes broke it, and one of them is that exact line.

**Gates.** `V72-every-coupled-module-has-a-verdict` (blocking) fails when a module outside `packages/microglia/src/sql`
carries a scenario word with no written reason, and also when the walker emitted fewer rows than it
scanned — a short table looks exactly like a complete one. `V73-no-package-imports-upward` (blocking)
fails on any edge to an equal or higher layer, because an unenforced direction is one urgent patch away
from being wrong. `V74-core-is-scenario-free` (blocking) certifies the README's sentence: 37 core
modules, **zero** scenario words in code, every hit in its tests.

**The first bug the round found was not in the move.** Under full-suite load the queued-statement test
in `sql-guard` failed intermittently, and the cause was a real design defect rather than a slow machine:
the deadline timer started when a statement was posted to a child, and a freshly spawned child spends
40–80 ms loading `node:sqlite` before it can answer anything. On a loaded box that overhead consumed a
250 ms deadline, so the statement was reported as a deadline rather than as the answer it would have
given. The child now announces readiness and `#ask` starts its clock after that — instrument overhead is
not statement time, and a lane's accuracy must not depend on how busy the machine was.

### 8.16 A task id is a name inside a scenario, and a foreign pack is a measurement

Every lane in this repository measures a memory against the corpus it learned from, and every claim
that rests on those lanes is a claim about *that* corpus. The one thing they could not say until this
section existed is whether the machinery underneath travels: the protocol's gates were written for
text-to-SQL and a second scenario could only be measured by them if the lane could produce a foreign
pack. The τ² lane now can, and the two defects that had to be fixed first are the reason this section
is long.

**A task id is only unique inside its scenario.** τ² numbers each domain's tasks from zero, so
`retail`'s task `3` and `airline`'s task `3` are different tasks with the same name. A run that learns
from one and answers the other therefore hands the protocol a training set and an evaluation set that
intersect completely, and `V2-fold-partition` reports every evaluated task as leaked — a defect in the
plan, published as a defect in the run. Ids are qualified (`airline/3`) at the boundary where the
driver reads the result document, so the split, the pair and the ledger all speak names that cannot
collide. The plan module re-checks disjointness where it is about to be paid for, because a leak is
the one defect in this lane that produces a number rather than an error.

**The transfer gates measure the pack, not a rule.** On the text-to-SQL lane a transfer trial is one
rule shown to one foreign question, with a counterfactual call beside it. τ² has neither per-rule
calls nor a retry inside an episode, so the unit is the episode: `(reference verdict, memory verdict)`
for one `(task, trial)`, where the verdict is τ²'s own `reward == 1`. The gates read the same four
numbers they always have — informative, repaired, broke, measured — and the same
`transferSummary` computes them, because two implementations of one statistic diverge the first time
one is fixed. The treatment is weaker than BIRD's and the artefact says so: `repaired > 0` means the
pack fixed an episode and says nothing about which item in it did.

| reading | meaning | what it costs a reader if it is wrong |
|---|---|---|
| informative | the control arm failed, so the pack had something to repair | the conditional repair rate can only go up, because its denominator excludes every episode where the pack could do damage |
| broke | the control arm passed and the treatment failed | the loss side, which a rate without it hides |
| unmeasured | either verdict is `null` (an infrastructure failure) | counting it as a failure credits or blames the memory for a call that never returned |
| ledger | one row per episode, holes included | a rate whose pairs did not survive the run cannot be recomputed from the file |

**The second defect was a bar from the wrong scenario.** The lane shipped with one published
reference — a competitor's `pass^4` on τ²-retail — and graded every arm against it. On a second
scenario that is not a strict bar but a category error: the delta measures the difference between two
scenarios and reports it as the difference the memory made. The bar now belongs to the scenario it was
published for (`l4-scenario.ts`), the artefact carries `published_bar_applies: 0` and a sentence
saying why, and the comparison a foreign run supports is the paired one.

**The recall scope is part of the treatment.** Items carry the scenario they were learned in, and
recall filters by scope, so a `retail` store answers an `airline` question with nothing unless the
facade asks in the store's own terms. Asking in the store's terms is what a transfer arm is; leaving
the filter at the question's scenario would measure an empty pack and report a null. Both names are
recorded, so a reader can tell a foreign pack from a pack the scenario filter emptied.

### 8.17 A score is a score of a release, and the release is not a version of the software

The τ² lane has quoted `pass^4` against a published figure since its first arm, and until this section
existed it had never checked which release that figure was produced on. It was not the one the lane ran.
The difference is not a changelog item: the benchmark publishes its own train/test halves from v1.0.0, so
the release the lane had pinned cannot even name the sample the published number was measured on.

**Three things move together, and only one of them is about tasks.** Measured out of the corpus at both
refs rather than read from release notes:

| | tau2-bench v0.2.0 | tau2-bench v1.0.1 |
|---|---|---|
| `data/tau2/domains/<domain>/split_tasks.json` | absent | retail `train` 74 / `test` 40 / `base` 114 |
| retail task bodies | 114 ids | the same 114 ids, **0 identical** by content hash |
| retail `reward_basis` | declared by 0 of 114, so the default `[DB, COMMUNICATE]` applies | declared by 114: 112 × `DB+NL_ASSERTION`, 2 × `DB` |
| retail tasks graded on their prose rubric | 0 | 112 |
| airline `reward_basis` | 0 of 50, same default | 50 of 50, all `COMMUNICATE+DB` — the grade is unchanged |

So the sample, the bodies and the reward move together on retail, and only the sample and the bodies move
on airline. A library that reports a number without the release it came from therefore cannot say what its
own number measured, and the fix is a record rather than a caution: the artefact carries
`benchmark {version, commit}` — the tag the workflow pinned and the commit the checkout is at, because a
tag can be moved — beside `taskSplit`, which names whether the halves are the benchmark's or the lane's own
cut.

**The runner boundary is discovered, not assumed.** The two releases do not share a runner surface: v1
moved the batch runner to `tau2.runner.*`, made it take a pydantic `TextRunConfig`, and replaced
`register_agent` with a factory. The adapter asks what the installed package *exports* rather than what its
version string says, because a release that back-ported half of the move would pass a string comparison and
raise inside the first paid episode. A `selftest` phase checks the signatures, the config fields and the
registry's capability before anything is listed, so a mismatch costs two seconds instead of an environment,
a built store and an aborted run.

**What this does not license.** A cross-release comparison is not a defect report about the benchmark and
it is not evidence about memory: it is a statement that two numbers are not the same measurement. The
library's own claim — that a distilled store raises the share of tasks solved in all trials — is a paired
claim, and the paired claim survives a release boundary exactly as well as it survives a split boundary:
by being made twice inside one of them.

### 8.18 A fold states what it learned, and the pool refuses what it cannot check

The lane has measured one direction of the benchmark's boundary since R92, and the reason is not the split: it
is that a paired reading needs a *pair*, and one arm has one. Two arms — the published direction and the reverse
— give 114 pairs where one gives 40, and the arithmetic is the same function the rest of the record uses.

The design has one claim, and it is not "the memory helps": it is that **no task is scored by a store that saw
it**. Everything else in the cross-fit follows from how that claim is made checkable.

| decision | the alternative, and why not |
| --- | --- |
| the pair artefact records the two id sets (`foldSplit`) | deriving them at read time from the dispatch's environment: the environment is gone by the time anyone reads the file, and a boundary nobody recorded cannot be checked |
| the pool **refuses** a fold that does not state its learning half | defaulting to "it learned from the other half", which is the assumption that makes the check disappear precisely on the artefacts that need it |
| a duplicate task is a refusal, not a de-duplication | de-duplication silently changes the sample; a duplicate means one of the two files is not the split it claims to be |
| the pooled interval comes from `comparePaired` | a second implementation of one statistic: two formulas for one quantity is two answers to a question the record already answers, and the disagreement surfaces as a gate that passes what the power audit rejects |

**Why the identity travels with the pair.** `poolArms` has refused to pool two experiments since R85, and it
compares the unit, form, scope and model that a *dispatch* declared. A cross-fit pools two *files*, so the same
four fields have to be in the file. `treatmentOf` reads them from the two arms and refuses when one states a
field the other omits — absence is not agreement, and a pool that treated it as agreement would average a store
that distilled corrections with one that distilled something else.

**What the reading carries that a delta cannot.** Two things, and both exist because a pooled mean is a lossy
summary of two folds:

- **per-fold deltas**, because +25pp and −5pp average to +10pp, and only the columns say whether the mechanism
  is uniform or the corpus is doing the work;
- **the tiling census** (`neverLearned`, `neverScored`), because on a corpus where one fold dropped two tasks the
  pooled `n` is not the corpus's `n`, and the difference is the kind of thing a footnote hides.

Neither is a refusal. A refusal would make the instrument unusable for exactly the diagnosis it exists to
support — a fold that dropped tasks is a fact to report, not a run to discard.

### 8.19 A render is judged where a repair was possible, and a dropped boundary is a count

Two defects, both found by the same run, both of a kind that reports a number instead of an error.

**The denominator.** `itemTransfer` counted `repairs` and `breaks` over renders since R138, and every reading
taken from it divided by the wrong thing. A record served on a trial the control already passed cannot repair
anything; it can only break. On R141 the split is:

| over 40 renders | count | share |
| --- | --- | --- |
| repairable (control failed) | 7 | 17.5% |
| of those, repaired | 5 | 71.4% of 7 |
| only-breakable (control passed) | 33 | 82.5% |
| of those, broken | 1 | 3.03% of 33 |
| arm and control agree | 34 | 85.0% |

So `repairs / renders` = 12.5% described the **corpus** — how often a failure coincides with a retrieval hit —
while `repairs / opportunities` = 71.4% describes the **store**. The two differ by a factor of six on the same
run, and only the second is a property of the thing under test. `serveYieldCensus` therefore carries
`opportunity` as a first-class count, and `inert` as the residual rather than an omission: an inert render is
paid tokens with no mechanism attached, and on this arm it is 85% of the traffic.

**The per-record test.** With opportunities as the denominator, "this record never repaired anything" becomes a
question with an answer: at the store's own rate `p`, `ceil(log α / log(1 − p))` opportunities are needed before
zero repairs is evidence at `α`. On R141 (`p = 5/7`) that is 3, and the most-served record was rendered nine
times with **one** opportunity. Any retention rule keyed on renders would have retired it on a coin flip.

**The dropped boundary.** `pairedEpisodes` joins episode boundaries to trials by task id and falls back to
position. A boundary that resolves to no trial — an abandoned attempt — leaves a range of ledger requests that
no episode owns. The join already reported that as `unresolved`, and the caller treated it as
`return undefined`: forty of forty-one boundaries is a table, and R141's attribution was absent from the
artefact because of one attempt the run gave up on.

The record's own rule, stated in 8.9 and again in 8.18, is that a **partial reading is a reading with an
announced hole**. So the join proceeds over the groups it could name, and `unmatchedRequests` stops being an
assumption (`ordered.length === 0 ? ledger.length : 0`) and becomes a measurement: the requests no span covered.
The refusal is kept for the one case where there is nothing to publish — no episode resolved at all.

| decision | the alternative, and why not |
| --- | --- |
| opportunity is a count on the census | a caller computing `renders − breaks` at the call site: two definitions of one quantity, and the one that is wrong is the one that reads plausibly |
| the coefficient is the store's own rate, not a prior | a fixed 0.5: the number of opportunities a record needs depends on how good the store is, and a prior would make a good store look under-sampled |
| a dropped boundary is counted, not fatal | refusing the arm: it costs the reading and reports nothing, and the arm that needed the diagnosis most is exactly the one that dropped a boundary |
| `unmatchedRequests` is coverage-derived | testing `ordered.length`: a property of the join's input instead of its output, which is how the count read 0 on the arm that had dropped requests |

### 8.20 One parse, one clock, and a guard that is a value

`not_before` is a request for a later moment, and three steps need to agree about that moment: the waiter (how
long to sleep), the deadline check (how much of the job limit the sleep has consumed) and the window guard
(whether the run that starts then will finish before the expensive hour). The first version had the waiter parse
the request and the guard parse it again, minutes later:

| reader | when it read | answer |
| --- | --- | --- |
| `eval:wait-band` | 01:54 | sleep 126 minutes, wake at 04:00 |
| `eval:window-fit` | 04:00:27 | `04:00` is 1440 minutes away |

`planBandWait` reads a passed hour as the next day's, which is right for a dispatch sent at 05:00 naming 04:00
and wrong for a guard grading the wait it just performed. The dispatch slept two hours and was refused.

**The repair is a single derivation, published.** The waiter writes both quantities downstream needs —
`wait_min`, a duration, and `start_at`, an instant — and the guard takes its `now` from `start_at` rather than
from a second parse. `TAU_START_AT` being unreadable is a refusal that names the variable; the fallback to the
wall clock is precisely the defect, because the clock at the check is not the instant of the start and at a
boundary the two sit on opposite sides.

| decision | the alternative, and why not |
| --- | --- |
| the waiter publishes an **instant**, not the hour it was given | re-parsing `HH:MM` downstream: any reader that arrives after the hour must decide whether it passed, and the two readers decided differently |
| the guard's answer travels as an output (`fits`) | its exit code: GitHub adds an implicit `success()` only to `if:` expressions that name no status function, so one arm inherited the gate and the other — the one whose condition names `!cancelled()` — did not |
| an unreadable `TAU_START_AT` refuses | a fallback to now: at a boundary the fallback lands on the other side of the window, which is the same 1440-minute error with a shorter explanation |
| the arms' conditions spell the gate out | relying on ordering: a step order is a fact about the file, and a gate is a fact about the run |

**What a guard is, stated as a rule.** A step that fails makes a job red; a step that **publishes its answer**
makes a decision. Only the second can be obeyed by a step whose own condition has a status function in it, and
the number of such steps is not visible from the guard.

### 8.21 A field may be attribution without being a grain, and the invariant is a test

`ServeRender` was written without a task id, on the argument that a second identity invites a second
de-duplication (`itemTransfer` de-duplicates at the episode, where the identity is known). The argument is
right; the conclusion was a silent restriction. On R141 the census could say *one break over forty renders* and
not *which task*, and the remaining question in the lane — reach versus interference — is exactly the question
the missing id would have answered.

| reader | groups by | divides by |
| --- | --- | --- |
| `serveYieldCensus` | record | opportunities |
| `serveTaskCensus` | task | nothing |
| `itemTransfer` | record × episode | nothing |

Three grains in one structure, and only one of them divides. The guarantee is a case rather than a comment:
`serveYieldCensus` must be deep-equal on the same renders with and without `task`, so the round that adds a
division by task fails at the point it is written rather than at the point its number is quoted.

**The id travels from where it is known.** `EpisodeOutcome.task` is set by both join paths in `pairedEpisodes`
from the trial row's own `id` — the identity join and the positional fallback — and `itemTransfer` copies it
onto each render. Absent stays absent: `exactOptionalPropertyTypes` distinguishes no key from `undefined`, and a
render whose episode named no task is counted as `unattributed` rather than attached to a task that did not
serve it.

**Net zero is two readings, so the census does not fold them.** `harmed` / `helped` / `neutral` classify the
net; `contested` is an independent flag for the tasks where both a repair and a break occurred. A task at net
zero that is not contested was reached and changed nothing, which is the same fact as the yield census's inert
share from the population end.

| decision | the alternative, and why not |
| --- | --- |
| the id is attribution only, asserted by an invariant case | withholding it: a missing field is silent, and nothing can fail for a question the structure cannot ask |
| `unattributed` is a counted field | dropping unlabelled renders: the census would then report a population it did not read |
| `contested` cross-cuts the net buckets | a fourth bucket: a task at net zero after one of each is not the same reading as a task with no movement, and a bucket would force a choice between two true statements |
| three line forms, one per state | one form with zeros: `0 task(s) reached` is the collapse of absent into zero that cost this lane two dispatches |

### 8.22 A treatment has three axes, and the pool compares all of them

`packMode` (where a pack is served from), `packShape` (the unit it is written in) and `serveAnchor` (what may
appear inside it) are resolved by three modules and joined by one pure function:

```
knobFragment({mode, shape, anchor}) -> "anchoring=lexical&shape=collapse&..."   (or "")
```

Empty is a fact the lane preserves byte for byte: the retrieved arm's request must stay identical to the one every
committed artefact was written with, or the history stops being comparable to the future.

**The join is a function, not a bin.** It was code inside `eval:pack-knobs` for one hour, which meant the rule it
enforces — a prefix arm cannot carry a lexical anchor, because `anchoring=scope` and `anchoring=lexical` would
collide in one query string and the last key would win in silence — could only be checked by spawning a process.
A rule checked by four process launches is a rule checked intermittently.

| decision | the alternative, and why not |
| --- | --- |
| the anchor is its own axis | a third `PackMode`: that type's contract says its names are places, and a filter on what appears inside a place is a different question |
| `declared` distinguishes "the default" from "unsaid" | inferring it from an empty knob string: two different facts about a run, one representation |
| the knob string is an identity field | re-deriving `anchor` from `anchoring=…`: a second reader of a vocabulary that lives in one module |
| absent and `''` both normalise to `none` | treating them as different: every artefact before the field would be refused by every pool |

**And the record.** `tau2.pack.knobs` carries the string verbatim. It is the only trace of the filter once the
request is made, and it is what makes "which serving did this artefact measure" answerable without reading a log.

### 8.23 A threshold is priced from the ledger, not from a second dispatch

`pack.margins.ladder` counts how many requests a given margin would withhold. It cannot say *which* ones, and
the only question a threshold is chosen by is whether the withheld requests are the ones that did damage. The
three arrays that answer it are already in the artefact — the ids served per request, the gate's margin per
request, the trial each request belonged to — so the answer is a join, and the join is `serve-sweep.ts`:

```
renders (one per record per trial, each carrying its margin)  ->  marginSweep(renders, rungs)
                                                              ->  { trials, unpriced, firstClean, rows }
```

**The margin travels on the render, not beside it.** `itemTransfer` is the only place that knows which request
served which record, so it is where the field is filled: the **highest** margin among the requests of an episode
that served that record. The aggregation is a maximum because a gate acts per request while an outcome is
measured per trial — a record that cleared the rung at one request of a trial and not at another was still served
into the trial.

| state | meaning | the sweep |
| --- | --- | --- |
| the key is absent | the arm carried no census | nothing is published at all |
| the value is `null` | the census ran, the request served one candidate | served at every rung, counted in `unpriced` |
| a number | a contested request | served iff `margin >= rung` (strict, matching `buildPack`) |

**One statistic, deliberately not a maximum.** `firstClean` is the first ascending rung with `broke === 0` and
`kept > 0`. The argmax of the net would be a parameter fitted to the sample it is read from, and the record has
refused that shape everywhere else. The `kept > 0` clause lives in the predicate rather than in a reader's eye,
because a rung that withholds every request is trivially clean and worthless.

**The ranking underneath the rungs.** `marginRanking` walks every labelling of the pooled margins and reports
AUC with the exact one-sided permutation probability, because "the cleanest rung is 0.30" invites a question the
rung cannot answer: whether the margin orders a repair above a break at all. The walk is enumerated, not
resampled — the margins and the outcomes are fixed and only the labels are in doubt — and above twenty thousand
labellings it reports `enumerable: false` with the count it would have needed, rather than a normal
approximation nobody believes.

**The premise is printed with the number.** A withheld trial is estimated at its control outcome, which is what
the reference arm measured on the same task — and a model shown a procedure and then not shown it is not the
model that never saw it. The line therefore opens `serve sweep (estimated, …)`, and a rung is *measured* only by
the dispatch that runs it. What the estimate removes is the first dispatch of a two-dispatch loop.

### 8.24 Two draws, not one: what a test–retest does and does not license

`l4-pair`'s interval is McNemar's, computed on the discordant pairs of one dispatch. It is the variance of the
**paired difference**: both arms' noise is inside it, and what it excludes is exactly the part the pairing
cancels — the task-level difficulty the two arms share. A second dispatch of the same reference arm therefore
measures something else: how stable one task's outcome is from one run to the next. On this lane, 17.5% of 57
tasks flipped.

| quantity | where it comes from | what it licenses |
| --- | --- | --- |
| `degradation.breakRate` | one dispatch | a description of the arm that ran |
| `resolution.standardErrorPp` | within-run discordance | the resolution of the paired delta — 15.55pp at 57, 10.98pp at 114 |
| the flip share of one arm across two dispatches | two artefacts joined by task id | a check on whether the binomial model is adequate |

The check comes out in favour of the model. Two *independent* draws at the rates the two control arms actually
ran (0.8246, 0.8947) would disagree on `p₁(1−p₂) + (1−p₁)p₂ = 24.4%` of tasks; they disagreed on **17.5%**. The
task outcomes are more stable across dispatches than independence predicts, which is the positive within-task
correlation pairing exists to exploit (`1 − (5.36/6.47)² = 0.31` from the two standard errors, `1 −
0.1754/0.2438 = 0.28` from the flip share).

**The rule.** A variance is estimated from the design that produced the number it is quoted beside. Quoting the
unpaired SD of two independent arm means (6.47pp) against the paired SE of one dispatch (5.36pp) compares two
designs and reads the difference as a defect; this record made that comparison once and retracted it
(`the audit record 34.192`, and the user guide's §31.3 carries the arithmetic). What the second dispatch is worth is the
check, and the check is cheap: $0.13 of off-peak inference against an interval every later reading is priced
with.

The two are not interchangeable levers: `n` shrinks both terms by `√n`, while `k` shrinks the per-arm term by
`√k` only to the extent trials are independent — which is the question `pass^k` exists to raise, not to answer.

### 8.25 A pool is run on fold records, and the composition is where the assumption lives

`crossFitPool` asks each fold for three things: its per-task outcomes, the half its store learned from, and the
treatment identity. Two of the three cannot exist on a reference arm — it learns nothing (`train: []`) and it
serves nothing (no unit, form, scope or knobs) — so a guard that demanded them twice refused every pair artefact
this lane had written (`the audit record 34.191`). The pool is still right to refuse a fold that cannot state its learning
half; what changed is that the statement now comes from a **composition step** rather than from a guard's
assumption.

| step | reads | writes | refuses when |
| --- | --- | --- | --- |
| `pnpm eval:fold-records` | two pair artefacts | two fold records under `eval/results/folds/` | the folds do not tile, a fold evaluates a task it learned from, the two folds state different treatments, a ledger counts two rows for one task |
| `pnpm eval:cross-fit` | two fold records | `poc-cross-fit.json` | a fold states no learning half, two folds are two experiments, an id is evaluated twice |

The composition's central move is that **one fold's learning half is the other's evaluation half** — true only
because the two folds are one corpus read in opposite directions — so the tiling is verified before a record is
written: each fold learned exactly what the other answered, and no fold answered a task it learned from. The
half that was derived rather than read is named in the record's `derivation`, together with every treatment
field carried from the sibling, because a value that reaches a pool without its source is a value nobody can
audit.

The two-step shape is not ceremony. A pool that read pair artefacts directly would have to decide, per field,
whether silence meant "this arm has nothing to state" or "this artefact predates the field" — and both answers
produce a number. A separate composition step puts that decision in one file, prints what it decided, and lets
the pool keep refusing anything that arrives without it.

### 8.26 Allocation is a serving decision, and it belongs where the candidates are

A pack is a function of a store, a query and the options a dispatch fixed. §8.22 states that a treatment has three
axes — where a pack is served from, what unit it is written in, what may appear inside it — and every one of them
decides *whether* and *what*, never *how often*. R143's two folds added the missing quantity: renders per servable
item, 3.6 on a store that kept eleven items and 25.0 on a store that kept three, with the harm share following it
from 8.33% to 23.81%. A store that holds fewer items does not become conservative; the same one line per request
is simply the same record every time.

The mechanism that acts on it is a cap on renders per item, and its implementation is a statement about where the
decision belongs:

```
RecallQuery.exclude  →  EmbeddedMemory.search  →  skip before scoring  →  rank  →  pack
```

**Not** a filter over the returned pack. The difference is measurable in one request: with `limit: 2` and the
leader withheld, a post-filter returns one item and the search returns two, and only the second is the experiment
the cap is for — identical dose, different allocation. A post-filter is a dose change, and dose is an axis this
record has already priced (§8.11: the item count is not a knob, and a pack is not additive). The store also owns the normalisation: BM25 scores are divided by the pack's own
maximum, so a maximum left over an excluded item would deflate every remaining score and hand a margin gate a
contest the exclusion invented.

Three properties are asserted rather than assumed, because each is a way the mechanism could quietly become
something else:

| property | why it can go wrong |
| --- | --- |
| the pack keeps its size | a substitution that loses a slot is a dose change |
| the rendered block carries the substitute rule | a caller that re-rendered elsewhere would show a hole |
| an unknown id in the list is ignored, not fatal | the caller's list is state, and an item can retire between building it and sending it |

**The policy is part of the treatment, and its absence is the control.** The artefact carries the declared mode
beside the reading, the pair states it for both arms, and the pool compares it like `knobs`: two folds of one store,
one of which bounded how far each item travelled, are two experiments. The composition goes one step further than
the carry rule allows for other fields — it *refuses* a fold that states a policy beside one that is silent, because
everywhere else silence means "this artefact predates the field", and here silence means "this arm did not bound
anything". Carrying it would convert an unbounded fold into a bounded one on the strength of a header it never
carried, which is the mistake `the audit record 34.191` records one layer up.

The cap itself is deliberately **not** part of the contract. `serveRotation: fair-share` names a policy and the
driver resolves `ceil(requests / servable)` from the store the run actually built, because a constant in a header
is a guess about a store that does not exist yet — and a guess that does not bind produces an arm that ran as its
own control. That failure is made visible rather than prevented: `maxRenders` beside `cap` in the artefact says
whether the bound was ever reached, and `starved` separates a rotation that spent the store from a store that had
nothing to say. A policy whose own reading cannot say whether it acted is the defect this record has repaired four
times at other layers.

**Two guards, and the one this round got past.** A field reaches an arm record through a spread, which TypeScript
exempts from the excess-property check: `Tau2Raw` is the type `PROJECTION` is exhaustive over, so a field the type
does not declare is a field no table has to decide about, and the compile-time guard never fires. The runtime guard
(`armRecordFromDriver` names every key without a decision, and the pair refuses such an arm) is the backstop that
caught it — one paid dispatch late. The rule that follows is not "be careful": it is that **a field emitted through
a spread has to be declared on `Tau2Raw` in the same edit**, because that declaration is what makes the table's
exhaustiveness mean anything.

The reading has its own version of the same trap, and it is the more dangerous one. The report is built from
`rotation.reading()`, a snapshot; taken beside the ledger it is taken before the loop, and the counter reads zero.
The block then describes a phase that served forty packs as one that served none, next to a log line that says
otherwise — and the artefact is the file that survives, so the disagreement resolves against the truth. The rule is
that a reading is read once, after the phase, and the same object feeds both the log line and the artefact. Two
reads of one ledger are two chances to disagree; one read cannot.

**And a third guard, inside the artefact.** The two above are about *writing* the field; neither can tell whether
what was written is true. So the pair now reconciles the declared reading against the pack ledger, which is the
same list the counter charged and is filed beside the block:

```
readRotationLedger(pack.ledger) → { requests, renders, distinct, maxRenders, emptyRequests }
reconcileServeRotation(block, pack.ledger) → { checked, unchecked, problems }
```

`l4-rotation-reconciles` blocks on any problem, and it names the fields it *cannot* reach instead of counting them
as agreement: `mode` is a policy no ledger holds, `cap` and `servable` come from the store, and `starved` shares
its evidence with "the store had nothing to say", so the ledger can only bound it from above. That asymmetry is the
point. A ledger can prove a count wrong; it can never prove a policy right — which is why a fold whose block went
missing cannot be repaired from its own files at any price, and why the reconciliation is a gate rather than a
repair tool.

**Instrument and policy are two decisions, and this round separated them.** The serving cap is a correct instrument
— it moves allocation, its ledger reconciles with its own report, and `maxRenders` equals the cap in every bounded
draw. It is not an established policy: at renders-per-item of 2.9 and 3.2 the harm share reads 5.88% and 20.59%, so
the quantity the cap controls does not determine the outcome, and one draw falls below R45's revert bar. The code
stays and its recommendation is withdrawn — a distinction worth stating in a section about allocation, because the
alternative (removing a working instrument because its policy failed) would delete the only quantity in this lane an
experimenter can set.

### 8.27 A gate is derived, so a wrong gate is repaired by re-grading rather than by re-measuring

Everything in §8.26 is about a field that has to be *written* correctly. A gate is a different kind of object: it
is a pure function of fields that are already in the artefact, so when its predicate is wrong the artefact is not
wrong — the row that grades it is. R152c's pair made that concrete in the worst direction, a false green:

```
V5-resolution          False (blocking)  minimum detectable 23.23pp …; claims -7.50pp …
l4-effect-resolved     True  (advisory)  the memory costs accuracy: -7.50pp
```

`l4-effect-resolved`'s criterion asked for `|delta| >= minimum detectable difference`; its predicate asked only
whether the verdict was not `UNRESOLVED`, and `HARM` is the **R45 cost bar** rather than a resolution test. `HARM`
fires on "significantly negative, or below −5pp with a served pack", which is satisfied by effects far smaller than
the sample can resolve. So the gate passed the one case its own sentence forbids, and it did so silently, because
an advisory row that is green is the row nobody reads.

The repair is one conjunction — the predicate became the criterion — plus the sentence for the case the old
predicate hid, and the second half is the structural one:

**The correction is applied to the evidence, not re-measured.** Re-running the pair would cost two dispatches and
answer a different question: a new draw of 40 tasks is not the same 40 tasks, so the numbers would move for reasons
that have nothing to do with the fix. `pair-regrade.ts` reads `verdict`, `comparison` and `protocol` out of the
committed file and recomputes only the `l4-*` rows, and it is written to refuse three things a rewriting tool must
never do — reformat the file it edits, default an input it could not read, and append a row the file's driver
could not have written. A re-grade that changes four lines of a 43 kB artefact is a diff a reader can check; one
that reindents it is a diff that hides the change inside itself.

**And the re-grade is a gate, not a chore.** `pnpm check` runs it over both committed pair artefacts, so the next
edit to `pair-gates.ts` that moves a row fails the build until the evidence is re-graded. That is
`l4-projection-complete` one level up: that gate says an arm's fields reached its artefact, and this one says the
artefact's rows are graded by the rule that ships. Two ways for a committed file to be true about itself, and the
cheaper of the two to check is the one nobody had.

### 8.28 A fold is a design, and its headroom is checkable before it is dispatched

The four sections above are about readings: what a field should carry, how a policy is reconciled against its own
ledger, how a claim is graded. This one is about the object all of them are taken on. A paired fold has two
numbers that bound what it can ever say, and only one of them was in the record:

- **resolution** — the smallest delta the fold can distinguish, `z·sqrt(d/n)` from the discordance `d` and the
  paired count `n`. Every artefact has carried this since R42.
- **headroom** — the largest delta the fold could produce at all, which is `1 − controlPass⁴` because a memory can
  only repair a trial the control already failed.

Headroom and resolution answer different questions and neither implies the other. A fold whose headroom is below
its resolution cannot certify an effect **at any store quality**: an oracle memory would produce a delta the design
is forbidden from reading, and `V5-resolution` would block it for claiming a resolution the sample cannot reach. On
the two committed folds that is exactly the situation — ceilings of 10.00pp and 14.86pp against resolutions of
18.53pp and 17.76pp — and on the two dispatches after them, 15.00pp against 15.66pp and 23.23pp.

**Why it was invisible.** The control's pass rate was recorded on every artefact as the treatment's comparison,
never as the design's ceiling. Reading it as a ceiling is a one-line subtraction, and the subtraction is the reason
four rounds of `UNRESOLVED` were attributed to the mechanism, the floor, the margin and the allocation before
anyone asked whether the fold could have shown an effect if it had one. The instrument is in `headroom.ts`, printed
by every pair, carried as `headroom` in the artefact, and re-runnable over any archived pair with
`pnpm eval:headroom`.

**What it selects.** With retail's observed discordance (0.275) and a control at 0.85, the fold size that clears
the 15pp ceiling is 164 pairs — which is retail's 114 plus airline's 50, and is why the next reading is pooled
across domains rather than a fifth draw of the same forty tasks. The arithmetic is available before the dispatch
for the price of the control's pass rate from any earlier fold of the same split, and that is the check a design
owes before it is bought.

**The trap it closes.** Significance and resolution part company at exactly this boundary. Six discordant pairs all
in one direction give `p = 0.0156`, so an oracle store would be significant, and its 95% interval on forty tasks
would be roughly [3, 27] — a sentence that establishes something happened on six tasks and nothing about its size.
A record that reported only the `p` value would have called that a success four times.

### 8.29 A delta over a corpus is a weighted average of two rates, and the weights are the corpus's

§8.28 established that a fold has a ceiling. This section is about the quantity taken on that fold — and the
argument is that the delta, as this record has been publishing it, is a **mixture** whose mixing weights nobody
wrote down.

A repair can only come from a trial the control failed; a break can only come from one it passed. So for a
failure share `f`, a repair rate `r` and a break rate `b`:

```
delta = f·r − (1−f)·b
```

That identity is exact, and it is the whole design problem. On τ² retail `f ≈ 0.14`, so the delta is 14% a large
positive number and 86% a smaller negative one. **The store repairs two thirds of the failures and breaks one in
six of the passes, and the delta is negative because passes outnumber failures five to one.** Four rounds of
reading that delta as a fact about a mechanism were reading a ratio of corpus composition.

| draw | trials | failed | repaired | passed | broken | repair rate | break rate | break-even | net |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `official` | 40 | 4 | 4 | 36 | 3 | 100.0% | 8.3% | 11.1% | +2.50pp |
| `swapped` | 74 | 11 | 7 | 63 | 15 | 63.6% | 23.8% | 11.1% | −10.81pp |
| R152 | 40 | 6 | 3 | 34 | 2 | 50.0% | 5.9% | 8.8% | +2.50pp |
| R152c | 40 | 6 | 4 | 34 | 7 | 66.7% | 20.6% | 11.8% | −7.50pp |
| pooled | 194 | 27 | 18 | 167 | 27 | **66.7%** | **16.2%** | **10.8%** | −4.64pp |

**The break-even is the number the harm side never had.** Setting the identity to zero gives `b* = r·f/(1−f)`, so
at this corpus's failure share the store has to keep its break rate under **10.8%** to pay for itself, and it is
at 16.2%. That is a target a content axis can be graded against, and unlike "the delta must be positive" it
separates the store's precision from the corpus's difficulty: the same store on a corpus with a 30% failure share
breaks even at 28%.

**Two populations, two denominators, and that is why the intervals differ.** The repair rate is estimated from 27
failures and the break rate from 167 passes, so their intervals are 34 and 11 points wide respectively — a rate
is only as precise as the population it is about, and averaging them into one delta destroys exactly the
information a reader needs to decide what to fix. Wilson intervals throughout (`reproduction.ts`'s, not a second
copy): at 4 of 6 the textbook interval reaches 104%, and a rate above 100% is a wrong number rather than a wide
one.

**The gate reconciles; it does not grade.** `serveYield`'s four counts must reconstruct the published delta to
0.005pp, because two blocks that disagree about one comparison mean one of them is lying and neither says which.
The gate deliberately does *not* fail on a store that is over its break-even: that is a measurement, and a build
that goes red on a negative measurement teaches its readers to skip the line — the same reason the resolution row
is advisory (§8.27) while the cost row blocks.

**And the inverse formula, which is what a bar owes before it fires.** `tasksForDelta` solves
`detectableDelta` for the sample instead of the effect: `n = z²·d/effect²`. At this lane's own discordance
(0.232) the `−5pp` revert rule needs **729 paired trials** to be resolvable, and the largest fold in the record
is 74. A bar priced in points and never in pairs is a rule that fires on readings the design cannot certify — and
the direction of that error is the expensive one, because it reverts on noise.

### 8.30 `pass^k` is a parameter of the comparison, so the artefact has to carry it

**The failure mode, precisely.** Two arms scored at `k = 1` and `k = 4` produce two deltas that are numbers of
the same name and different statistics. For a per-trial rate `p`, `pass^1 = p` and `pass^4 = p⁴`; nothing in a
pair's `deltaPp`, its interval or its task count distinguishes them. A record that compares a `k = 1` reading to
a `pass^4` bar is reporting a metric difference as a capability difference, and it is unfalsifiable from the
artefact — which is the definition of the defect class this architecture keeps naming.

**Why the field was missing.** The arm wrote `metrics.k`; the pair did not copy it; the pairing step handed the
protocol `trialCount: first.metrics?.k ?? 4`, and `trialCount` is read by no gate. Three files, one fact, and no
edge between them. The default of four is the worst part: it is a claim about a run nobody asked, and it made
the projection look complete while the level went unrecorded.

**The design that replaces it.**

| layer | what it states | what it refuses |
| --- | --- | --- |
| arm (`metrics.k`) | the level this arm was scored at | invents nothing: `trialsOf` reads `TAU_TRIALS`, the same variable the driver reads |
| arm bar block (`bar_k_matches`) | whether the bar and the arm share a statistic | does not withdraw the bar: `0` says *why* it was withheld, which `published_bar_applies: 0` could not |
| pair projection (`first.k`, `second.k`) | each arm's own statement | `null` for an artefact written before the field, never a default |
| pair protocol (`k`, `kAbsent`, `barK`, `barKMismatch`) | the level the pair shares and whether it is the bar's | `kAbsent` names the silent arm instead of leaving a hole |
| gate `l4-same-k` | both arms were scored by one statistic | is **absent** when an arm stated none — an omitted row, not a green one |
| `restatedAtBarK` | each headline at the bar's level | carries its independence assumption in the same block |

**The re-grader learned the same lesson one layer up.** `pair-regrade.ts` recomputes rows from the artefact it
is given, and two of the rows it used to recompute have evidence that is *not in that file*: the driver's field
census (`l4-projection-complete`) and the arm's serving policy against its pack ledger
(`l4-rotation-reconciles`). The first run over the two recovered draws turned R152's recorded
`l4-projection-complete: false` into `true`, because a pair artefact carries only the fields that arrived and a
recomputation can only confirm them. The repair is an **allow-list** of three rows whose every input is a field
of the file, a `preserved` list that names what was not re-graded and why, and a fourth rule: a row graded under a
`TAU_BAND` is preserved too, because the band came through the environment and survives only in the row's own
sentence (the audit record 34.128). A block-list would have been wrong in the other direction — every row added later would
be recomputed by default.

**What the correction buys, in one line.** On the published fold the memory arm's `pass^1` of 0.925 is a
`pass^4` of 0.7321 under independence, against a bar of 0.575: +15.7pp rather than +35pp, and still positive. The
control's 0.85 restates to 0.522, which is *below* the bar — so the bare agent does not clear it and the memory
does. That is the first version of this comparison the record can defend, and it is a weaker claim than the one
it made for four rounds.

### 8.31 A rate has two prices, and the cheaper one is not the one a target needs

`b* = 10.78%` arrived as a level, and a level is certified by an interval rather than by a delta. That makes it a
different quantity from the `−5pp` bar the revert rule uses, and the difference is a factor of five in pairs:

| question | statistic | price on this corpus |
| --- | --- | --- |
| did the break rate **move** 16.17% → 10.78%? | McNemar on the delta, `tasksForDelta` | 170 pairs if the new breaks are nested in the old; 847 at the corpus's own discordance |
| is the break rate **below** 10.78%? | Wilson upper end on the control's passes | 592 passes ≈ 592 tasks at a true 8.08%; 149 at 5.39% |

**The property that makes the second price the binding one.** The upper end of a Wilson interval always sits
above the estimate, so a rate equal to its own bar is never certified below it, at any sample size. `certify.ts`
returns `null` there rather than a large number, and that `null` is the finding: **the target cannot be reached by
measuring the store again; it has to move.** `passesToCertify` is a bisection on `n` over the repository's one
Wilson interval rather than a closed form, because a second derivation of the same interval is a second answer to
one question — and it asserts nothing at runtime about monotonicity, since a branch no input reaches is dead code;
the suite checks the property over a 50 × 600 grid instead.

**Why the fold on the roadmap fails both tests.** The 164-pair composition (retail 114 + airline 50) is below the
*nested* price of 170, so the best case cannot buy the claim and the honest case is 847. The same arithmetic that
priced the `−5pp` bar at 729 pairs was available before that fold was budgeted; what was missing was applying it
to the target rather than to the bar.

### 8.32 Why the pay test lives one level above the ratio, and what a clustered interval costs

`exchange.ts` exists because `admission.ts`'s `clearance` answered a question nobody asked with a number
everybody quoted. This section is the design that replaces it, and the arithmetic that makes the replacement
forced rather than tasteful.

**The identity.** Net accuracy change is `repaired − broken`, so:

```
pays  ⇔  repaired ≥ broken  ⇔  helpPerHarm ≥ 1
      ⇔  repairRate·repairable ≥ breakRate·breakable
      ⇔  repairRate ≥ breakRate · (breakable / repairable)
      ⇔  repairRate ≥ breakRate · hurdle.
```

The last line is `requiredRepairRatePp`, which `admission.ts` has always computed correctly. So the hurdle is
already the bar in the rate form; `clearance = helpPerHarm / hurdle` divides by it a second time and lands on a
quantity that is neither the count ratio nor the rate ratio. There is no ambiguity about which of the two fields
is wrong: `requiredRepairRatePp` is derived from `breakRatePp` and `hurdle`, and `pays` is derived from the
counts, and on BIRD dev's lexicon arm they agree with each other and disagree with `clearance`.

**Why the verdict is computed from the delta and not from the ratio.** `l4-effect-resolved` gates on `|delta|`
against the fold's resolution, `V5-resolution` gates on the delta's interval, and the break-even target `b*` is
written in the delta's language. A second null test on `netOdds` would be a second rule for one question, and
the two would eventually disagree on a boundary. The ratio is still published, with its own interval, because
`b*` is quoted in exchange language and a reader checking `b < b*` needs the ratio to hand.

**The clustering is the finding, not a refinement.** These corpora are not collections of independent questions:

| corpus | questions | clusters | what the cluster is |
| --- | --- | --- | --- |
| BIRD train | 7,000 | 58 | one database: same schema, same values, same rules |
| BIRD dev | 1,534 | 11 | one database |
| BIRD mini-dev | 350 | 11 | one database |
| τ² retail, pooled | 194 | 114 | one task, re-run across the four draws |

An interval that resamples questions shrinks by roughly the square root of the cluster size — on BIRD dev that
is a factor of three — and turns `+0.72pp [−0.78, +2.39]` into a reading that looks like a win. The census
therefore resamples clusters, and the effective sample it reports (`clusters`) is the number a reader has to
believe, not `n`.

**One resampling loop.** `clusterBootstrapStatistic` takes rows, a cluster function and a statistic, and
`clusterBootstrapCI` is now that function with `mean` as its statistic — same draw order, same RNG, same
percentiles, so every interval already in this repository is unchanged to the last digit. The alternative was a
second loop for ratios, which would have been a second definition of the 2.5 / 97.5 convention in a repository
whose whole argument is that two copies of one quantity eventually disagree.

A ratio can be undefined on a resample — a draw with no breaks has no exchange rate — and those draws are
**dropped and counted** (`dropped`) rather than treated as zero. Dropping biases the interval toward the
draws with a denominator; the count is what makes that bias visible instead of silent.

**The gate.** `eval/results/poc-exchange-census.json` is committed, and `pnpm eval:exchange --check` fails when
the recomputation differs from it by a byte. The census is a pure function of five committed artefacts, so a
drift is a change in the evidence and is not allowed to pass as a change in the arithmetic.

### 8.33 Why the content axis is two functions and not one classifier

`pack-copy.ts` answers "is the pack about this case" with two mechanical readers, because the honest version of
that question splits into two that can each be computed from a committed artefact.

**Denial.** The unit is a construct, not a sentence. Prose mentions constructs in many roles — `a join between
two tables`, `the joined result`, `nothing was joined` — and only a negation *bound to* the construct states a
polarity. So `DENIAL_RULES` is a table of eleven patterns, each of which admits only connectives (`using`, `be`,
`wrapped in`, an article) between the cue and the construct. The construct is then looked for in
`constructsOf(goldSql)`, which reads `sqlShapeOf` and the shared tokeniser rather than the query's text, so a
construct named inside a string literal is not counted.

Two properties of that design are load-bearing:

- **The asymmetry is deliberate.** "The pack prescribes X and the gold does not do X" is not measurable this
  way, because a bare mention is not a prescription. The module computes the one direction English states
  unambiguously and says so, instead of inventing a second classifier for the other direction and reporting its
  error rate as a finding.
- **Warnings are a separate count, not a filter.** A sentence carrying a failure predicate ("does not measure",
  "inflates", "drops rows") tells the executor what *not to try*, and read as a prescription it inverts: the
  gold does the very thing the sentence warns against. `warn` therefore has its own column. On `bird-train` it is
  902 of 3,963 denials — 23% — which is a property of the store worth knowing on its own.

**Circulation.** `spreadOf` counts, for every delivered statement, how many *databases* received it, and a case's
boilerplate share is the fraction of its statements whose spread is at least two. The database is the unit
because cases in one database share a schema: a statement delivered twice inside `california_schools` is about a
schema those cases have, while the same statement in `hockey` and `student_loan` is about neither. The share is
`null` for a pack of no statements, and `circulationStratumOf` puts that `null` in `none` rather than in a fourth
stratum, because an empty pack has no composition to report and must not be scored as clean by default.

**The statistics reuse one loop.** Both readings stratify the same paired rows, so `carve` reports a stratum's
delta with `clusterBootstrapStatistic` over databases, and `carveGap` bootstraps the *corpus* — clusters drawn,
both strata recomputed in the draw, a draw losing either stratum dropped and counted. Resampling inside a
stratum would answer a different question, because the draws would be conditioned on a label derived from the
same rows.

**What it costs, and what it buys.** A lexical denial reader is roughly five-in-eight precise on a hand-audited
sample of eight: enough to reject a large effect, not enough to establish a small one. The census publishes the
denial count beside the hit count for that reason, and the round's conclusion is a rejection — the pack's
contradictions are 1.8% of cases and do not predict harm — rather than a positive finding.

### 8.34 Why attribution needs a fixed effect and a screen, not a correlation

`pack-attribution.ts` (R159) asks where a corpus-level loss lives. The naive answer — regress the outcome on
whether a statement was delivered — is wrong three times over, and each wrongness has a specific fix.

**Wrong once: the comparison crosses schemas.** The store delivers a statement where it looks relevant, and
relevance is mostly schema resemblance, so "received" and "did not receive" are two different populations of
database. The fix is a **fixed effect at the database**: `contrastOf` compares exposed against rest *inside* each
database and weights databases by exposed cases, so the estimate is the average effect on the treated and every
database is its own control. A database that cannot form both sides contributes nothing and is counted, because
"no comparison here" is not "no effect here".

**Wrong twice: accuracy carries difficulty.** The outcome is the **paired gain** — `correct` minus
`withoutMemoryCorrect` — so a statement delivered to hard questions is not blamed for them. This is what makes the
reading different from a stratum of accuracy, and it is why the artefact can compare a stratum at 41% accuracy
with one at 39% and say which is worse.

**Wrong three times: 210 hypotheses are 210 chances.** The screen is a table, and a table of 210 intervals at 95%
has about ten that exclude zero by construction. So `ledgerOf` publishes `resolved`, `expected` at
`screened × 0.05`, and `massAtRiskPp` — the sum over the resolved-negative statements of `|point| × cases /
corpus`, which is a **bound** on what dropping them could recover and not a prediction, because a case can carry
several at once.

**The estimator is one ratio of sums, so it gets one bootstrap.** For a database *d* with exposed count *n*,
exposed gain total *S*, and rest totals *N*, *T*, the weighted difference is `S − (n/(N−n))·T` over `n`, and the
arm's estimate is the sum of numerators over the sum of denominators. That is exactly the shape
`clusterBootstrapRatio` resamples: per-cluster totals, multiplicities drawn per cluster, the ratio recomputed from
the reweighted sums. The draws consume the same `mulberry32` stream in the same order as
`clusterBootstrapStatistic`, so the two produce the same bounds — asserted in a test that runs both — and the
screen of 210 statements costs 210 × 58 multiply-adds per resample instead of 210 × 7,000 row copies.

**The dose is a second estimator of the same thing, and it is deliberately reparameterised.** Fitting paired gain
on `(statements, unsupported, gold-constructs)` inside the same fixed effects gives the cost of one more statement
of any kind and the *extra* cost of one that names an unused construct. The alternative — `(unsupported,
supported)` — carries the same information in a basis where the contrast between the two coefficients is not a
coefficient, and a reader would have to difference two intervals to see the finding. `gold-constructs` is the
confound control: a simple gold is more likely to be contradicted, and without the control the reading would be
"the pack hurts easy questions" wearing the costume of "the pack prescribes machinery".

**The normal equations are accumulated per cluster.** Demeaning a cluster that a resample draws twice is the same
as demeaning it once, and both cross-products scale by the multiplicity, so a draw's coefficient is a two- or
three-dimensional solve over cluster totals rather than a pass over 7,000 rows. The equality with a naive refit is
asserted against a hand-written solver in the tests, not assumed.

**What the module refuses to compute.** A predictor that is constant inside every cluster has no slope and returns
`null`, not zero. A statement compared in fewer than five databases gets its point estimate — arithmetic is not an
inference — and no interval. `resamples: 0` returns the point and `null` intervals rather than a zero-width claim.

**The correction it publishes.** R158's all-boilerplate stratum (−0.94pp [−1.50, −0.40]) was a between-database
comparison wearing the vocabulary of a content effect. `circulationContrasts` re-estimates the same three strata
inside a database and gets −1.34pp [−3.58, +0.71]: the sign holds and the resolution does not. That is the second
time this record has had to withdraw one of its own intervals, and the module carries the withdrawal beside the
first estimate rather than instead of it.

### 8.35 Why twelve null axes are one hypothesis, and what a replication adds to a bin

`reuse-ceiling.ts` (R160) exists because of a pattern in the record rather than a gap in it. Twelve content axes
came back null on BIRD — coverage, imported identifiers, denial, form, grounding, size-matched control, anchoring,
conditional execution, deletion, recall order, and two more — and each null was explained afterwards by saying that
axis does not carry the effect. Twelve explanations of that shape are not twelve facts. They are one claim about
the corpus: **a lesson can transfer only to a question whose answer already shares something with the case the
lesson came from**, so a corpus of questions each written against a fresh column set has a ceiling on memory that
no distillation can lift.

**The quantity is reuse, and it is measured from the answers, not from the questions.** For every case the nearest
other case *inside its own database* is found from the question text — the only input a deployed system has — and
reuse is the Jaccard overlap of the two gold queries' column sets. The denominator is the union, so a query wholly
contained in a longer one scores 0.5: reuse is meant to say the whole answer transfers, and a fragment is not the
whole answer. The cluster is the database, because two questions in one database share a schema and are not
independent draws of anything.

**The extractor was the first defect, and it produced a clean false finding.** The obvious way to read a column is
everything between backticks. That sees a column in **8%** of this corpus's gold queries, because BIRD writes
`SELECT player_api_id` unquoted, and it reported a median reuse of exactly **0.000** — a sentence that would have
been published as "BIRD admits no reuse at all". `sqlShapeOf` returns `columns` with keywords, tables, aliases,
output labels, CTEs and function names excluded, and the same corpus reads a median of **0.500**. The first number
was a fact about a regular expression; the second is a fact about the corpus.

**The unit of evidence is a replication, not a band.** Any single corpus's top band is allowed to be anything, and
dev's happens to be the most encouraging number this record has seen from a content axis: **+2.69pp** at reuse
≥ 0.75. The reading that decides is whether that band keeps its sign on a corpus sharing no database with dev, and
on train it does not: **−1.04pp [−2.20, +0.18]** across 1,630 pairs, with a design that resolves 0.92pp. The
verdict is therefore `contradicted` and not `null` — a flip is stronger evidence than an absence, because an
absence can be blamed on power and a flip cannot.

**The bands share one set of replicates, and the sufficient statistics are per cluster.** Sums and counts are
accumulated into (database × band) cells, and each bootstrap draw reweights cells rather than rows, so a replicate
is a pass over at most a few dozen cells; one draw supplies all four bands, which is what makes them comparable as
one shape rather than four independent experiments. Empty bands are published with zero width and `pairs: 0`
instead of being dropped, because a missing row reads as "not measured" when the truth is "nothing landed here".

**What the verdict authorises, and what it forbids.** It forbids the thirteenth content axis: if every band on the
corpus that can resolve 0.92pp is negative or within noise of it, the next feature is measuring the same ceiling
from another side. It authorises exactly one direction — a task family in which the same defect recurs, which is
the property the synthetic corpus has and a one-shot benchmark does not — and it says that as a scope claim rather
than as another arm, because the corpus a claim is about is not something an arm can change.

### 8.36 Why the recurring-defect lane runs in CI, and why its gate is a contract

R160 left one direction authorised and no way to enter it: the mechanism's only positive reading is a corpus
that repeats its defects (100.00% against 31.79%), and no public board repeats anything. ALFWorld is the
procedure the experience-reuse literature uses for that question, so `eval/drivers/alfworld/` exists to ask it
on somebody else's corpus — but the round's own first task was to find out whether the corpus can be opened at
all, and that answer decided where the lane lives.

**The corpus is small and free; the environment is not.** The release carries 36.5 MB in 4,027 files under the
MIT licence, fetchable through a mirror in two minutes. What costs is `textworld`, which builds an Inform7
compiler it fetches from `emshort.com` at build time: from this sandbox that host delivers 3 KB/s and then
aborts, so the package cannot be installed here at all. A runner fetches the same 22 MB in seconds. The
dependency is a property of the environment rather than of the lane, so the lane lives where the dependency
resolves, and the sandbox holds only the data and the parser.

**Two versions, and only one of them reads the data we have.** PyPI stops at `alfworld 0.3.5`, which reads the
z-machine release; the PDDL release is served by the 0.4.2 tag. 0.3.5 also declares `torch`, `torchvision`,
`ai2thor` and `opencv` — a Mask R-CNN detector and a visual simulator, both imported at module scope for
machinery the text path never constructs. Installing 0.3.5 therefore fails one import at a time (`tatsu`, then
`cv2`, then `ai2thor`, then `torch`), and each failure is invisible until the previous one clears. 0.4.2
declares `textworld[pddl]` and nothing else. Six runs were spent learning that a manifest read costs less than
a manifest discovered.

**A pin is only a pin if it is in the same resolve.** `textworld 1.6.1` imports `ParserConfig` from
`tatsu.infos`. Installing `tatsu==5.8.3` *after* installing textworld leaves the build resolved against
whatever the resolver preferred — 5.15.1, which does not carry the name — and then imports it, so two runs
reported the same traceback with a correct-looking pin in the file. Both constraints now go in one command.

**The gold plan is not replayable, and that is the finding.** The `walkthrough` field in a `.tw-pddl` file is
written in first-release symbolic coordinates (`toilet_bar__minus_00_dot_54...`), the names the embodied release
uses. The text environment answers "Nothing happens" to every one of them, so a check that replays the file's
own plan cannot reach the goal in this lane — three runs established it, and the third printed all nine rejected
steps. That is worth recording because "verify against the gold plan" is the obvious first move and it is wrong
here for a reason that no amount of retrying fixes.

**What the gate asserts instead.** The contract the driver actually depends on, without a model: a reset returns
an observation that states a task and a non-empty admissible list; an admissible command changes the
observation; a command outside the list is refused in the environment's own words ("Nothing happens"); and a
twelve-step walk keeps the episode alive and rendering. A gate on those four is a statement about the driver. A
gate on the score would be a statement about a model this job deliberately does not call, and a job that says
nothing about its own bill is a job whose green build reads as a result.

### 8.37 Why the floor is driven whole and twice, and why its output is characters

R161 opened the lane and stopped at the first green light: one game, twelve steps, zero calls. That is a
statement about the driver and not about the split, and the next round had to buy two numbers before it could
quote a price — **can all 134 games be driven to termination**, and **does an arm repeated with the same seed
replay exactly**. Both are properties of the corpus, so both are free, and both were being assumed.

**A price per episode is arithmetic over a distribution nothing had measured.** The cost of a turn-based agent
is a function of how long the transcript gets, which is a function of how many turns each game takes and how
much each observation costs. Neither had been read from the corpus. `floor.py` therefore records, per game, the
character count of every observation rather than a token count: no tokenizer runs in that job, and a token
figure invented there would be exactly the kind of number the whole exercise is meant to stop producing. A
character count is measured, is tokenizer-independent, and converts to a token bound by one ratio that the
provider's own usage report can calibrate later.

**The power arithmetic treats between-arm difference as the only noise.** Every `mde` in this record is
`2.802·√(b+c)/n`, which is the paired formula and is only correct if an arm is a deterministic function of its
seed. If the environment carried run-to-run variance, the discordance `b+c` would be inflated by a term that
has nothing to do with the treatment, and the quoted detectable effect would be too small — the error that
spends money on a difference the split cannot see. So the driver runs the split **twice** with the same seed and
compares per-game gamefile, win, step count, action digest and observation-length fingerprint. Any mismatch
fails the job rather than being averaged away.

**Three assertions, and each one closes a way the number could be true and meaningless.** Every game driven is
a game the split publishes and every published game is driven once — a walker that replayed one game 134 times
would otherwise report a floor and a variance with no defect anywhere in its own output. Every episode reached
a verdict the environment gave rather than the step cap — a truncated walk is a different measurement and
mixing them would put a walker defect into the same number as the floor. And the same seed replays — because
that is the assumption the pairing rests on and it is cheap enough to test rather than assert.

**What is reported and never gated.** The win count. A random walker that scores zero is a good floor; one that
scores thirty percent is a finding about how much of the task family is navigable by accident, and a gate on
either would be a gate that has to be updated whenever the corpus is understood better. The driver's job is to
make the corpus legible, not to defend a prior about it.

### 8.38 Why the always-present list is a different mechanism, and why the port keeps its leaks

Twelve rounds on text-to-SQL concluded that a pack harms by **prescription** (R159) and that nothing in the
corpus predicts which questions a lesson suits (R160). Both readings are about a pack that is *injected*:
chosen per question, written into that question's prompt, absent everywhere else. The strongest published
system in this line, ExpeL, does not do that. `configs/agent/expel.yaml@LeapLabTHU/ExpeL` sets
`max_num_rules: 20` and `fewshot_strategy: task_similarity`; the rules are a numbered list rendered **whole into
every prompt**, and retrieval runs over *trajectories*. A rule that is always present cannot be present for the
wrong question, so the failure R159 measured is structurally unavailable to it.

That makes the axis **form**, not presence, and `packages/microglia/src/eval/rule-bank.ts` ports the maintenance
arithmetic so an `always-in` arm is the competitor's mechanism rather than an impression of it: `ADD` starts at
two votes, `AGREE` and `EDIT` add one, `REMOVE` subtracts one — or three once the list is past
`max_num_rules + 5` — and a rule whose counter reaches zero is dropped.

**Four leaks are kept, because a port that fixed them would not be a control.** Identity is a one-directional
substring test (`rules[i] in operation_text`), so a rule shortened into an extension of an existing one is kept
and the reverse is not seen. The banned-word filter is a substring test over `ADD`/`AGREE`/`EDIT`, so a rule
containing `ADDITIONAL` is silently discarded. The cap is soft: nothing truncates, a "the list is full" suffix
asks the model to evict, so bank size drifts with model compliance rather than with the declaration. And a
single reply is not deduplicated against itself, because the pre-pass resolves every `ADD` against the incoming
bank and appends them afterwards — found by a test that expected deduplication and got two entries.

Every one of those is reported as a count rather than argued about: `rejected` for operations that could not
act, `culled` for rules that reached zero, `peak` for how large the bank got, and `renderable` for what the
prompt would actually carry. The module takes no position on which identity mode is better; a later arm can run
`tokens` instead of `substring`, and the difference between the two banks is then a measured quantity rather
than a preference.

**One divergence, stated.** ExpeL checks `rule_num > len(rules)` but not `rule_num < 1`, so `EDIT 0` reaches
`rules[-1]` and edits the last rule. That is a legal out-of-bounds access in Python and an error in TypeScript,
so the port rejects it and counts it. Reproducing an indexing accident would not have made the control more
faithful; it would have made the port harder to reason about while changing nothing a model does on purpose.


### 8.39 The boundary: a pack shape is not a substrate, and the test is the score it moves

`@agentix-e/cortex` is a cognitive memory substrate: `MemoryValue` with confidence, source trust and FSRS
state, bitemporal `Fact`, `decideWrite`/`decideRetrieval` value gates, `consolidate` over Hebbian and FSRS
schedules. `microglia` is the maintenance layer for it, not a second brain. That sentence is the design
boundary and, until this section, nothing in this repository said how to apply it — which matters because
the literature the two projects read from is one undifferentiated pile of things called *memory*, and reading
it wrongly produces work that belongs in the substrate and gets built here instead.

**The test is not what the mechanism is called. It is the score its authors report.**

| a mechanism belongs here if | it belongs in `cortex` if |
| --- | --- |
| it changes what `recall()` returns for **one task**, and its authors report a **task success rate** | it changes what can be **asked of the store independently of any task**, and its authors report **LongMemEval, LoCoMo or a QA F1** |
| its output is consumed by a prompt and then discarded | its output is a fact that outlives every prompt and is queried directly |
| the unit is a correction, a rule, a workflow or an exemplar | the unit is a `MemoryValue`, a `Fact`, an entity or an edge |
| the ablation is "with the block / without the block" | the ablation is "with the decay schedule / without it" |

Applied to the four systems a recent round proposed as candidates, the table above separates them cleanly —
including one case where the *same name* sits on both sides:

| mechanism | what its authors report | belongs here |
| --- | --- | --- |
| **H²R** (arXiv 2509.12810) — high-level planning memory and low-level execution memory decoupled, retrieved separately at test time | ALFWorld and ScienceWorld **task success rate**, against ExpeL | yes — a `pack` with two sections |
| **AWM** (arXiv 2409.07429) — workflows induced from judged-successful trajectories, with instance values abstracted to `{product}` slots | WebArena **success 23.5 → 35.5**, Mind2Web **step SR 36.2 → 45.1** | yes — already registered as the P2 abstraction row, roughly $0.70 plus code |
| **FSM / procedural graph** — state-transition structure whose traversal chooses what to inject | ALFWorld **success 80.60 vs 75.37** | yes, but only as a *rendering order*: a persistent graph queried outside a task is the substrate's job |
| **Synapse** (ICLR 2024) — state abstraction, trajectory-as-exemplar prompting, exemplar memory over embeddings | MiniWoB++ **99.2%** and Mind2Web **step success**, both task scores | yes — and it is close to what the `retrieved` arm already does |
| **Synapse** (ACL 2026, UGA) — dual-layer associative memory with spreading activation, refuses when evidence is thin | **LoCoMo F1 40.5** and token reduction, a long-conversation QA score | **no — this one is cortex's**, and it is the case that proves the rule needs a rule rather than a vibe |

**Two structural consequences, and they are the reason to write this down.**

First, *a shape is a rendering decision and does not need a new store.* Layered sections, workflow
placeholders and graph-ordered items are all things `renderPack()` can do to the items it already receives. Adding a
graph database or an abstraction hierarchy to `memory/` in order to obtain them would be building a second
brain to change a prompt, and the second brain would then need the decay schedule, the bitemporal facts and
the conformance suite that the substrate already has.

Second, *the shapes are mostly unmeasurable at this split's size*, and the table says which ones are worth
buying. On 134 ALFWorld games the paired minimum detectable effect is **13.3pp**; converting each published
delta into episodes needed at the same discordance:

| the mechanism's own reported delta | episodes needed | × the split |
| --- | --- | --- |
| ExpeL's 19.0pp | 65 | 0.5× |
| AWM's 12.0pp | 164 | 1.2× |
| FSM's 5.23pp | 861 | 6.4× |
| H²R's 3.5pp | 1,923 | 14.3× |

So the honest queue is not "adopt four mechanisms". It is: prove the *axis* first — with versus without a
block, which ExpeL's effect size can resolve on the split that exists — and only then ask *which shape*, at
six to fourteen times the sample. A mechanism whose published effect is smaller than your resolution is not a
candidate; it is a hypothesis you cannot afford to test, and writing it into a queue as though it were a
candidate is how a roadmap stops describing what is measurable.

**What this section does not do.** It does not claim the shapes are worthless, and it does not license
dropping them. It fixes the order: axis, then shape, then substrate — and it says which of the three is not
this repository's to build.

### 8.40 Why selection is a layer of its own, and why its signal is the task rather than the text

The pack an arm carries is the product of two decisions that were, until this round, one: **what the store holds**
and **what one game is shown**. The lane's measurements separated them the hard way. A four-entry bank scores 99, the
two entries inside it that name the failing operation score 109, and one of those two scores 112 — so the store was
never the unit that mattered. What mattered was the size of the pack, and the only way to hold a store bigger than a
pack is a selection layer that can say *not this one*.

**The layer has one interface and three properties.**

```
applicable(rules, kinds, kind) -> list[str]
```

* an entry with no tags is carried everywhere, which is what makes every artefact before this round comparable — the
  knob is inert on an untagged bank;
* an entry tagged with the game's kind is carried, and one tagged with another kind is not, so a six-sentence store
  can show one sentence per game;
* a tag list whose length does not match the rules is refused rather than zipped, because the misalignment a cap
  produces (`rules[:cap]` beside an uncut `kinds`) carries the sentence the arm believes it dropped.

**Why the signal is the task and not the text.** The first implementation selected on the observation's own words: a
rule had to account for some share of them. That is the repair `arXiv:2610.07311` names, and on this corpus it
admitted nothing at all — a first observation is 22 content words of furniture, the rules are about operations, and
the largest overlap available is one word (`task`, from the prompt's own task line). The floor asked for 4.4. A
threshold cannot be tuned across a gap that wide, and no smaller threshold would have been a signal either: the room
does not contain the failing step.

What does contain it is the task, and the harness has it before the first call, for free, from the gamefile's
directory (`task_kind_of`). It is not a proxy for overlap; it is the operand the overlap was standing in for. The
generality is stated and bounded: the gate works where tasks are enumerated, and a corpus whose tasks are not named
in advance needs a different selector — but the design rule survives the bound, which is that **select memory by what
the agent is doing, not by what it can see.**

**Why the layer must be visible in the artefact.** A gated arm is the pair *(bank, filter)*, and two filters over one
bank are two treatments. The label carries the gate (`always-in@kind`), the header records `gate_kind`, the episode
records `pack_entries`, and the join refuses a pack arm whose pack was empty in every game — because the one reading
this lane got wrong was wrong in exactly that way: 81/134 against a control of 90, 88% engagement, six by-kind rows,
and not one entry in the prompt. A selection layer that cannot be seen in the artefact is a layer that can silently
turn a treatment into a control.

### 8.41 Why the selection layer lost, and the two nulls it made load-bearing

The layer described above was built, dispatched and read. It works exactly as designed — one sentence per game,
`carried 1.0` in 134 of 134 — and it **costs 23 points against the same sentences read unfiltered and 16 against an
empty prompt**. The design was not defeated by a threshold, a bug or a label; it was defeated by the content the
layer had to choose between, and that is a more useful result than the one it was built to find.

| kind | gated | ungated | delta |
| --- | --- | --- | --- |
| `put` | 9/24 | 9/24 | 0.0000 |
| `examine` | 16/18 | 17/18 | −0.0556 |
| `puttwo` | 13/17 | 17/17 | −0.2353 |
| `cool` | 10/21 | 16/21 | −0.2857 |
| `clean` | 15/31 | 26/31 | −0.3548 |
| `heat` | 6/23 | 15/23 | −0.3913 |

The gate ties on the one kind whose tagged sentence **is** the arm that scores 112, and loses everywhere else. The
five sentences it hands out instead are about the room and about where objects live; the sentence it takes away is
about a second phrasing of a failing action. So the layer's premise — *a wide store plus a good selector equals a
narrow pack* — fails for a reason no selector can fix: **the entries it selects among are not the same kind of
object.** A store can only be scaled by selection if every entry is a repair; a store of descriptions is not
narrowed by showing one description.

**Null one: the knob is inert on the control.** `gate_kind` selects among a bank, and the control has no bank. The
layer therefore had to decide what the knob means on an arm it cannot act on, and both answers were wrong once:
refusing it killed four control shards (the workflow sends its inputs to every arm in the matrix), and labelling the
control `none@kind` would have split the control family in `aggregate.py`. It is neither: the knob is inert, the
header records `gate_kind: null`, and the label stays `none`. **A knob that selects from an empty set has not been
moved** — which is the general rule, and the reason it is written here rather than in code alone.

**Null two: the layer's cost ranks opposite to its length.** The gated arm's pack is 902 characters shorter than the
ungated store's and its bill is 34% higher, because a lost game runs all fifty steps: 4,923 calls against 3,758, and
2.9 M more prompt tokens over the same 134 games. Any cost model that reads the prompt is blind to the only term
that made the arm expensive, and a dispatch quote that prices a pack by its characters will under-quote every arm
that loses.

**What survives the null.** The `applicable` interface, the inert-untagged rule, the label, the `carried` counter and
the empty-pack refusal are all still load-bearing — they are what made the failure readable instead of quotable. The
*selector* is retired: `--gate-kind` stays because it is how the null was measured and how the next selector will be
compared, not because it is a mechanism the product uses.

### 8.42 The corpus section as a first-class object, and the three guards that make a second one readable

The driver has always taken `--split`, and until this round nothing else in the lane knew a section existed. That
was invisible while one section was the only one ever bought: `agent.py` computed `total = min(games, num_games)`,
and every dispatch passed the section's exact size, so the `min` was the identity. A second section makes three
of those assumptions load-bearing at once.

**One: a size is a measurement, not a constant.** `SPLIT_SIZES` holds 134 / 140 / 3,553, counted from the
installed corpus with `find <section> -name game.tw-pddl`. `scripts/check_split_sizes.py` re-counts it in CI — on
built corpora in `ci.yml`, on the fetched corpus in the `floor` job — and names every section that disagrees with
both numbers. A stale table is the quietest failure in this lane: every dispatch still runs and only the
denominator moves.

**Two: a mixture is refused until it is declared, and graded once it is.** `aggregate.py` reads each slice's
`summary.split`, refuses a join that spans sections without `--expect-splits`, and — once declared — attaches the
section to every episode so `by_section` can print a paired delta per section beside the pooled one. The first
version of this guard refused any mixture at all. That was correct arithmetic and the wrong rule: the design it
refused is the one purchase this lane has left, and a guard that refuses its own design gets deleted. The
distinction it now draws is between *pooling silently* (a claim about one population made from two) and *pooling
declared and graded* (an estimate with its parts shown).

**Three: provenance is data.** A leak on a second section is not a wrong number, it is a right number about the
wrong population: a bank distilled from `eval_in_distribution` and scored there reports a rate nobody can
interpret. `distill.py` therefore writes `source.train_split` from the artefacts' own `summary.split`, and the
dispatcher refuses a `--split` that equals it. The guard is narrower than "no bank on its own section" on purpose:
a hand-written bank is not a function of any section, and refusing it would refuse the arm that makes the second
section worth buying.

| guard | where | the failure it removes |
| --- | --- | --- |
| `--games` ≤ section size | `agent.py` | a shortened pass reported as a full one |
| sizes counted, not quoted | `check_split_sizes.py` | a table that drifts from the corpus |
| `--expect-splits` + `by_section` | `aggregate.py` | a pooled rate over two populations, quoted as one |
| `source.train_split` ≠ scored section | `distill.py` + dispatcher | a bank scored on the section that produced it |
| payload keys ⊆ declared inputs | `test_cli.py` | an input dropped between dispatcher and workflow |

### 8.43 A bank that cites a run, and the two fields that keep the citation honest

R178's arms differ in one 62-character clause, so the bank file became a place where a *claim about a run* is
stored. Two defects are possible there and neither is visible in a win rate: the citation can name the wrong run,
and the control can accidentally carry evidence too. Both are now properties of the file rather than sentences in a
registration.

**Fields a bank may carry about its own clause.** `source.cited_run` is the run the clause names;
`source.distilled_from_run` is the run the entry was distilled from; `source.false_by_construction` marks an
artefact whose citation is deliberately false. `distill.validate_bank` ignores all three — a bank's *content* is
what the arm pays for, and a validator that refused an unfamiliar key would make every new field a code change —
so the guards live in `test_banks.py`, which is where the lane's file-level claims have always been checked.

| class | the claim it holds | what fails it |
| --- | --- | --- |
| `ProvenancePairTest` | R178's two arms carry the same sentence and clauses of **exactly** the same rendered length (551), the control carries no digit at all, and the clause's run id is the one the metadata names | a control one character longer, a digit in the control, a citation that drifts from `cited_run` |
| `GhostCitationTest` | R179's arm is 551 characters and differs from the true citation **only** in the eleven-digit run id, and declares itself false | a ghost clause of a different length, a ghost that silently cites the real run, a `false_by_construction` that stops being `True` |

**Why equality rather than the 5% tolerance.** Every earlier length claim in this lane was "matched within 5%",
because the arms being compared were *different artefacts* — a trace and a sentence, a compressed pair and a
verbose one. R178's comparison is a single clause, where 5% is 27 characters: three times the clause. A pair held to
a tolerance can be read as "length plus something"; a pair held to equality can be read as "the clause".

**Why the ghost bank is a bank and not a temporary edit.** An arm has to be reproducible from the tree, and a
citation that is false by construction has to be labelled in the artefact — otherwise the next reader deletes the
run id as a typo, and the arm quietly becomes a duplicate of R178's true-citation arm. The `FALSE BY CONSTRUCTION`
line in `source.note` is asserted by the test for the same reason.

### 8.44 The two ways a turn fails to reach the world, and why only one of them was in the record

The driver's reply parser is the competitor's, transliterated, and it anchors at the first line: a reply that opens
with `> think:` is a thought, whatever the lines under it say. That rule is not a bug — it is the rule the arm is
being measured under, and changing it would change the number rather than the model. What was a bug is what the
driver *said* afterwards.

**The defect, stated as a state transition.** A turn can fail to reach the environment in two ways. An **invalid
action** is emitted as an action and refused by the world: it costs a turn, it is counted, and it is auditable. A
**refused command** is written under a thought and dropped by the parser: it never reaches the world, it was counted
nowhere, and the driver answered it with `OK.` — the examples' own token for a thought that was only a thought.
`OK.` is a true answer to a pure thought and a false answer to a refused command, and the model cannot tell the two
apart. In the 245 train games on disk, 1,070 commands were dropped this way, in 72 of 72 `put` games.

**Why the field comes before the fix.** The reason seven rounds of ablating a clause could not see this is that no
arm file had a place to put it: `invalid_actions` counts what the world refused, `stalls` counts thoughts in a row,
`steps` counts turns, and a dropped command is none of those. `refused_actions` and `refused_samples` are recorded
beside `invalid_actions` for the same reason `pack_chars` sits beside `prefix_chars` — a quantity that decides
whether a reading means anything has to be a field, not an inference from a transcript the lane does not price.

| field | what it counts | what it cannot tell you |
| --- | --- | --- |
| `invalid_actions` | actions the world refused | nothing about a command that never arrived |
| `stalls` | runs of three consecutive thoughts | nothing about what those thoughts contained |
| `refused_actions` | commands the first-line rule dropped | whether the model meant them as its next action |
| `refused_samples` | up to three such commands, verbatim | how the turn ended |

**Why the acknowledgement is the corpus's own string.** `NO_OP = "Nothing happens."` is what ALFWorld answers when a
command changes nothing, so the model reads a sentence it already knows the meaning of. A new token — `REFUSED.`, or
a reworded apology — would be a second invented protocol string in a prompt whose whole comparability rests on being
the competitor's. The guard is in `test_banks.py::RepairAnchorTest`, which also holds the anchor bank's `sha256`:
R181 compares a driver against itself across a repair, so the bank on both sides has to be the same bytes.

**What this changes upstream.** `aggregate.py` prints `dropped <arm> n (x per call)` beside `refusals`, and prints
`not counted` when the episodes it was given predate the field. A zero from an old arm file means "the driver never
counted" and not "the model never wrote a command under a thought", and a report that printed `0` would make the
defect invisible in exactly the before-and-after that proves it was repaired.

### 8.45 The parser is a channel, not a knob, and the record says which reader drove a game

Every number this lane has published was produced by one reader: `parse_reply`, the competitor's parser transliterated,
with `re.match` anchored at the first line. That rule is why a reply whose first line is a thought and whose second line
is a command loses the command — the corpus's own examples write exactly that shape — and R180 and R182 spent two rounds
trying to talk a model out of writing it, for **−0.73 pp** with a neutral sentence and **+3.65 pp** with a format
instruction at the same length.

R183 executes the command instead, and the way it is packaged is the design decision worth reading. It is a **channel**:
`--parser reference|any-line`, `parser` in the header and in every episode, `anyline` in the arm label, and a join that
refuses to pool two channels until it is told that is what it is comparing. The reason is not tidiness. A harness
applies to both arms at once, so an arm-style change would let a reading compare a memory against a reader, and the
number would still look like a memory effect. Three places make that impossible rather than unlikely:

| where | what it records | what it stops |
| --- | --- | --- |
| `run_episode` | `parser`, `recovered_actions`, `recovered_samples` | a channel that ran on one arm and not the other |
| `arm_label` | `always-in@anyline`, `none@anyline` | two harnesses grouped under one name, refused as doubled games *after* both are paid for |
| `aggregate.py` | `parsers()`, `--expect-parsers`, one label spanning two channels refused outright | a pooled rate over two readers printed as one number |

**Two counters, one event.** `refused_actions` counts a command the rule *dropped*; `recovered_actions` counts one it
*would have* dropped and this channel executed. The two are the same reply on opposite sides of the parser, which is
what lets a reader check that both channels met the same model behaviour — 11.64 and 10.53 refusals per `put` game on
the reference channel, so the second channel should recover roughly that many. A channel that recovers far fewer met a
different model, and the difference between channels is then a second experiment rather than a re-read of the first.

**What does not change.** `parse_reply` is untouched, `refused_command` is untouched, and the reference channel remains
the default forever: an artefact written before the field reads as the reference channel, because that is the only
reader that existed rather than an unknown. The command leaves by the same door an action leaves by — `env.step` — so
`steps`, `actions`, `invalid_actions` and `digest` keep their meanings, and a recovered turn is answered with an
observation rather than with `Nothing happens.`

### 8.46 The step cap is a knob, and it is the first one that is not orthogonal to the arm

Every other lever this lane has pulled — the entry's content, its length, its phrasing, its source, its citation, the
reader that executes what the first line refused — was applied to both arms through the same harness, so a difference
between arms could only come from the arm. `--max-steps` is not that kind of lever. It is a one-token change to a
sentence the model reads (`HUMAN_TEMPLATE` formats `max_steps` into *"You may take maximum of N steps."*) and a
five-line change to where the loop stops, and its effect is **asymmetric between arms because the arms win at different
speeds**.

The asymmetry is measurable before it is bought, which is why the design decision is to measure it first. Every episode
record carries the step at which it won, so the score an arm *would* read at a shorter cap, **if the model did exactly
what it did at the longer one**, is a deterministic function of artefacts already paid for:

```
counterfactual(arm, cap) = |{ episode in arm : episode.won and episode.steps <= cap }|
```

That quantity is a **floor** no behaviour can fall below and a **ceiling** only behaviour can raise: a pass that moves
the cap cannot win a game the longer cap did not win *unless* the change made the model behave differently, because
the shorter cap is a strict subset of the feasible set. It is therefore the rare counterfactual in this lane that is
exact rather than sampled — computed from the same records rather than estimated from a null distribution — which makes
the round that uses it sharper than a two-arm band and, in one direction, unfalsifiable only by the model's own change
of behaviour.

| channel | arm | at cap 50 | same behaviour at cap 30 | price |
| --- | --- | --- | --- | --- |
| `any-line` | `always-in` | 257/274 | 242/274 | −15 games |
| `any-line` | `none` | 197/274 | 157/274 | −40 games |
| `reference` | `always-in` | 230/274 | 209/274 | −21 games |
| `reference` | `none` | 150/274 | 116/274 | −34 games |

**The consequence is a reporting rule, not a footnote.** A cap costs the control 2.7× what it costs the bank arm on the
channel under test, so the memory effect computed at a shorter cap is **+31.02 pp where it was +21.90 pp, with no change
in behaviour at all**. A cap therefore cannot be used to compare arms; it can only be used to compare an arm against
itself. Two rules follow and both are enforced in how the round is registered rather than in code, because the
arithmetic is a property of the artefacts and a guard in `aggregate.py` would have to know which cap each artefact ran
at — which it does, in `max_steps`, and could in principle check; the reason it does not is that a cross-cap comparison
is sometimes exactly what is wanted and the reader, not the tool, is the one who can say so.

1. **Absolute scores are the reading; cross-arm deltas at the new cap are derived quantities** whose null value is the
   counterfactual difference, not zero.
2. **The counterfactual is printed with the reading**, so a reader who sees +31 pp is told in the same table that +31 is
   what the arithmetic says with the model frozen.

The other half of the design is a guard that stops the money before the cap can be wrong: `scripts/alf_dispatch.py`
refuses a `--max-steps` that is not a whole number, and refuses one **below the shortest win the corpus has recorded**
(three steps in 6,096 episodes). Both refusals exist because the driver takes `type=int` after the environment install:
a `30.0` or a `2` would otherwise be discovered in eight jobs with the money committed, and the second of the two would
not even fail — it would return eight zeroes that look exactly like a mechanism that does not work.

### 8.47 The pack is the third harness component, and the artefact did not say which one it rendered

R183 made the reader a recorded variable, R184 the step cap, and each got a field in the artefact plus a refusal in the
join. R185 makes the **bank** a variable for the first time in the same way: it swaps 197 characters of a 551-character
pack, holds the label (`always-in@anyline`), the length (`pack_chars` 551), the entry count (`pack_entries` 1), the
reader and the cap. After that swap the two artefacts agree on **every field the join used to read**, which means a join
of the two runs would have averaged two prompts into one rate and printed it under one name — the same defect as R183's
reader, one component further in, and one that a length-matched design makes *more* likely rather than less.

The fix is a content digest, not a filename:

```python
bank_digest = digest_of(selected) if selected else ""      # per episode, from the pack it rendered
"bank_digest": digest_of(rules) if rules else ""           # in the header, from the bank it was handed
```

Three consequences follow from that definition rather than from a convention.

1. **The same sentence loaded from two files is one bank**, because the digest is over the text and not over the path.
2. **Two banks that render to the same length are two banks**, which is exactly the case the length-matched design
   creates.
3. **The control has no bank.** An arm that renders no pack records `""`, and the empty string is not a pool of its own:
   if it were, every memory-versus-control delta in the lane would be a comparison of two prompts and would be refused.

The join enforces the one rule the definition implies — *one label is one pack* — and stops there. It deliberately does
**not** require a declaration for a join across labels, because a treatment and its control are always two packs (the
control renders none), and a join of two treatments on two banks is the comparison a bank swap exists to make. What it
does instead is **print the digest of each arm above the delta**, so a reading whose two sides came off different prompts
says so on its own first screen:

```
  bank            always-in abcd1234 vs none no pack
```

The asymmetry with the reader's rule is worth stating because it is not an oversight. A channel or a cap is a property of
the *run*, so two of them inside one label is never legal and two across the join is legal only when named. A bank is a
property of the *arm*: the control's bank is the empty pack, and the treatment's bank is the thing under test. The shared
half of the rule — one label, one value — is what catches the pooling; the divergent half is what keeps the ordinary
comparison buyable.

There is a fourth consequence, and it is the reason the field is worth its twelve characters: **an artefact from before
R185 records no bank, and the join treats that as a value rather than as a default.** A label that mixes a pre-R185
slice with a post-R185 one spans `""` and a digest, which is refused — because the reader cannot prove the two slices
rendered the same prompt, and this lane has published one reading from a join it had not checked was homogeneous
(the audit record 34.251).

### 8.48 Scope is the unit a memory is paid in, and the gate is how it is expressed

R185 measured what happens when one entry is read by every kind: 197 characters written about `put` moved `put` by
**+10.2 pp** and `clean` by **−22.4 pp**, because a pack is one block of text inserted into every prompt and the world
does not know which task the sentence was written for. The kind that lost did not lose by acting less — it thought
**4.4 → 10.8** thoughts a game and spent eight more turns, with three times the invalid actions.

The lane already had the mechanism for this and had only used it as a compression knob. `applicable` keeps an **untagged**
entry everywhere and a **tagged** entry only where its `kinds` list claims it; `--gate-kind` turns the filter on. Two
design facts follow, and both are asserted in `test_banks.py` rather than assumed:

1. **A partition keeps the price fixed.** If the tags partition the task kinds, every game carries exactly one entry and
   renders the same number of characters, so a per-kind substitution is a scope test and not a length test. R186's bank is
   two 354-character entries, five kinds and one kind, **551 characters for every game**.
2. **The pack a game read is per game, the bank a pass was handed is per pass.** Under a gate one artefact carries
   several packs — that is what `pack_digest` records — while `bank_digest` stays one value per run, which is the field a
   join groups on. Collapsing the two would make the join refuse a gated round, which is exactly what the first draft of
   the guard did (the audit record 34.266).

The product-level reading is the one the roadmap has been building toward since R174.2: **a store as wide as the corpus
and a pack as narrow as one line** is not a compression trick, it is the difference between a memory that transfers and a
memory that leaks. A store that knows what each entry is *about* can hand a game only the entries its kind claims — and
that is the only form in which a corpus-wide bank can be carried into a task without being a treatment on the tasks it
was not written for.

### 8.49 A pool is not a population, and `recovered` was the counter that proved it twice

R186 bought the scope test §8.48 designed: two 354-character entries, disjoint kind tags, one entry and 551 rendered
characters per game. The result is the lane's cleanest single number — **264/274 (96.35%), 133/134 (99.25%) on the unseen
section** — and the five kinds whose packs were byte-identical to R183's moved **one game** (207 → 208). Scoping removed
the entire −18-game cost of R185 and kept the entire +10.2 pp gain on `put`, which replicated at exactly the same
transitions (8 gained, 2 lost, in both rounds; pooled 16 against 4, exact p = 0.0118).

The instrument lesson is the one worth keeping. Two rounds read `recovered` — the count of replies shaped *thought, then
command* — as a meter of the pack's format clause, and R186's own registration wrote a refutation clause on it. The
per-kind decomposition says the counter is **91% `put`** in R183 (246 of 269) and **79%** in R186 (133 of 168), so the
pool is not the population it was read as: 269 = 246 + 23 and 168 = 133 + 35. The five kinds that kept the clause went
**up**, 23 → 35, and the pool fell 113 games inside the one kind whose clause was removed.

Three consequences are now built into the harness rather than written in a report:

1. **`recovered` is printed on the kind's own line**, with that kind's calls as the denominator, and prints nothing at all
   when an arm file predates the field. A counter that exists in one stratum out of six is a stratum counter.
2. **A band whose value is a pool is a band over one kind**, and a round cannot be refuted by a band it would have to
   change design to satisfy. The clause is retired, and the finding it was meant to police — "the format clause is inert
   on the `any-line` channel" — stands on its own arithmetic (246 vs 132 with the same wins).
3. **`recovered` meters the reader, not the memory.** On the reference channel the shape is dropped and costs 9.85 pp
   (R183); on `any-line` the same shape is executed and costs nothing (R185, R186); in the control with no pack it runs
   at 615 events because the agent flails for 23.8 turns a game. A counter that moves with the reader cannot be evidence
   about the pack.

This is the third time the same class has been caught, and the class has a shape: **the denominator has to be fixed by the
design, not by the outcome.** R183 caught it in a mean over *lost* games (nine became three, so the mean rose over the
hardest survivors); R184 in a counterfactual over a *sampled* policy (a prediction, not a floor); R186 in a *pool* that is
nine-tenths one kind. Every one of the three was a true number about a population nobody had named.

### 8.50 A turn spent thinking is a turn the world never sees, and the reading had to say so

The pass cap counts **model turns**, not environment steps, because that is what bounds the bill. A reply that carries
no command therefore costs the episode a turn and moves nothing, and until R188 the join reported every such game as
"lost" with no way to tell it from a game that walked the house for fifty turns and never found its object.

The two families are disjoint in R186's ten losses and the winning side says where the line is:

| arm | wins | thoughts a game | games with ≥20 thoughts | environment steps a game |
| --- | --- | --- | --- | --- |
| control, no pack | 197/274 | 9.23 | 19 | 21.6 |
| R183's single-entry bank | 257/274 | 4.7 | 8 | 13.1 |
| R186's scoped bank | **264/274** | **4.2** | **5** | 12.6 |

**No won game in 264 has twenty thoughts**, and none has ten invalid actions. Every loss has one or the other: five spend
24 to 46 turns on thoughts and touch the world 4 to 26 times, five spend 0 or 1 thought and 49 or 50 environment steps
looking for something.

So `aggregate.py` prints `rumination <arm> <mean> per game, <n> heavy vs <arm> ...`, where heavy means at or above
`THOUGHT_HEAVY` (20) — the smallest count a lost game shows rather than a round number. Two decisions are in the line:

1. **A mean beside a count.** The two families are not a distribution around anything, so a mean alone would average two
   classes into a number neither of them has. The count is the class; the mean is the drift.
2. **`not counted` for a file that predates the field**, for the third time and the same reason as `dropped` and
   `recovered`: a zero there is not a measurement of quiet, it is a file that never recorded the field.

**What it changes about the project's own question.** Memory here does not make the agent verbose — it makes it concise:
9.23 thoughts a game become 4.2. The remaining thought-heavy games are the ones the pack did not reach, which is a
statement about the entry's coverage and not about its harm. That is why the next round is a sentence aimed at the class
rather than at the score.

### 8.51 A class defined by one draw is a hypothesis, and R188 bought the refutation

R186 lost ten games, and 8.50 read five of them as a coverage failure: 24 to 46 thoughts, 4 to 26 environment steps, and
the pack had not reached them. R188 wrote the sentence that should reach them, gave it to all six kinds untagged, and
bought a **length-matched placebo** — the same 259 characters with their own words permuted — because the previous three
rounds had established that an entry's *presence* can matter as much as its content.

The result is a clean negative and a much better finding behind it:

| arm | pack | pooled | unseen | thoughts a game | heavy |
| --- | --- | --- | --- | --- | --- |
| `turn` | 814 ch, 2 entries | 264/274 | 131/134 | 3.54 | 4 |
| `turnplacebo` | 814 ch, 2 entries | **266/274** | 131/134 | 3.65 | **2** |
| R186 | 551 ch, 1 entry | 264/274 | 133/134 | 4.20 | 5 |

Instruction and permutation are the same arm (paired −0.73 pp, p = 0.66), so **the entry is inert**. But the five games it
was written for were **re-run**: four of five won under the instruction and **five of five** under the permutation, at
1 to 10 thoughts each. The loop is a **state the model enters on a draw**, not a property of a game and not a coverage
gap: same game, same kind, same pack, different draw, no loop. The same happened to the other family — R186's five
search losses went 3/5 and 2/5 — so **ten losses became eight and ten, and only three of twenty game-slots stayed lost**
while the pool stayed at 264 to 266.

Two numbers make the lesson portable:

1. **The pool is stable and the membership is not.** Three packs, three draws, 264 / 264 / 266 — and the games that make
   up the 8 to 10 losses are almost disjoint. Any plan aimed at "the ten games" is a plan aimed at a draw; only rates
   are plannable, and the rate here is **11 thought-heavy losses per 822 game-draws = 1.34%**.
2. **A mean over a rare event has a wide band, and the round measured it.** On the 148 games whose packs were
   byte-identical between R186 and R187, thoughts a game read **3.68** and **4.80** — a **1.12** swing on one prompt.
   The registered threshold for this round's rumination reading was 0.5 and the observed difference was 0.11, so that
   cell was unreadable before it was bought. The lesson is R187's, one level down: a cell needs a band, and the band of a
   mean over a heavy-tailed event is not the band of a win count.

**What survives is the state, and it is the thing the next round acts on.** A read-time guard that changes the driver's
fixed answer to a commandless reply — `OK.` becomes `OK. Reply with one command only.` — is conditional on the state, so
it cannot touch the 98.7% of turns that are not loops, and it does not need to predict which game will enter one. That
is the admission family's read-time decision (SEU) at the only place this lane can make it: the turn.

### 8.52 The guard is a driver-level intervention, and its ledger is engagement rather than effect

8.51 left one lever: the driver's fixed answer to a reply that carried no command. R189 moves it, and the shape of the
change is what makes it measurable.

**The mechanism is one string.** `OK.` → `OK. Reply with one command only.`, in the branch that answers a thought. The
pack, the reader, the step cap, the call pattern and the turn accounting are untouched: a guarded game and an unguarded
one differ by 25 characters on the turns that carried no command, and by nothing else. That is a function of the
*state* the episode is in, so it cannot fire in a game that never enters it, and it needs no knowledge about tasks.

**It is the fourth harness component, and it is treated like the other three.** `--guard-commandless` appears in the
label (`@guard`), in the header (`guard_commandless`), and in every episode (`guard`, `guard_fires`, `guard_checked`,
`guard_relapsed`). The join refuses a span over two guard states until `--expect-guard on,off` says it is comparing
them, refuses one label over two states outright, and refuses a slice whose header contradicts its own episodes
(8.45–8.47 are the same rule for the reader, the cap and the bank).

**The ledger separates engagement from effect, and needs three counters to do it.**

| counter | what it counts | why it is not the others |
| --- | --- | --- |
| `guard_fires` | the line sent | a guarded arm with zero fires is an unguarded arm with a treatment's name |
| `guard_checked` | fires a later reply answered | a fire on the last turn of a pass has no outcome to read; counting it either way invents one |
| `guard_relapsed` | checked fires answered by another commandless reply | the numerator: the model re-entering the loop at once |

R189 read **826 / 825 / 0** over 274 games. The mechanism clause is therefore exact — the model answers the line with a
command every time it is asked — and the effect clause is a separate number: thoughts a game 4.96 → 3.01, heavy games
10 → 2, pooled wins 258 → 265, unseen 131 → **134 of 134**.

**Three consequences for the harness, not for the arm.**

1. **The guard's cost is negative in the aggregate.** Its own characters are 826 × 25 = 20,650 (1.1% of its arm's
   prompt), but 533 fewer thought turns remove more than that: the arm's total prompt is **1.03% smaller** and it makes
   **204 fewer calls** ($0.1946 against $0.2152). Per *turn* the ratio rises 8.7%, because a game that narrates less
   spends its turns on ~200-character observations instead of on `OK.`-answered thoughts — a ratio over turns is the
   wrong denominator for a cost that is paid per episode.
2. **A count of fires is not a rate over the event the guard targets.** Fires happen once per thought (3.01 a game,
   20% of turns), while the loop is 1.34% of *games*. The registration's band of 20–120 fires was the game rate applied
   to turns, and no arm could have met it (the audit record 34.275).
3. **The remaining losses change family.** All four games the guard lost ended at the 50-step cap with fewer thoughts
   than the control: they are search failures, and the guard spends the turns it saves on a world that does not contain
   the object. The format channel took the parser's refusals (8.45), the guard took the loop, and search is what is left
   for an instance-state mechanism to reach.

### 8.53 The offline admission scorer: an instrument whose range is checked before it is trusted

The lane's harness components have all been scored by buying games. R190 adds the one component that is scored **before**
anything is bought: `scripts/score_bank.py`, which reads a bank and returns the literature's admission score for the pack
each task type would render.

**The unit is the pack, and the selection is imported.** A bank is a set of entries; a pack is what one game reads — the
entries whose `kinds` admit that game's task type, under the untagged ones — and the scorer calls `agent.applicable` and
`agent.render_pack` to build it rather than re-implementing either. That is not tidiness: the rendered lengths it
reproduces (551, 814, 489, 324–1,318) are the only evidence that it is scoring the text the model was shown.

| factor | what it measures | why it is a rate |
| --- | --- | --- |
| **specificity** | the share of the text inside quoted commands and `<placeholders>` | so a longer sentence cannot buy it |
| **abstractness** | the share of the words that are frame words (`if`, `before`, `every`, `instead`, …) | so padding cannot buy it either |
| **utility** | the product | either factor can zero the score, for its own reason |

**Both factors are order-free, and that is a constraint rather than a simplification.** R188 measured a sentence against
its own word-shuffled placebo and read the difference as null, so a scorer that separated them would be reporting a
signal the corpus denies. The suite pins this: the placebo is first verified to be a permutation of the same bag, and
then the score is required to be identical to nine decimals. A test that passes because two texts are unrelated would
prove nothing.

**Reach is printed beside the score and is not part of it.** `covers(text, kind)` asks a lexical question — does the entry
name the operation this task type ends on — and R177's per-kind table shows it reproducing the sign on three of six
cells. `heat` and `clean` gain 28.2 and 22.4 pp while the entry names neither, because its mechanism is *open the
container before taking* and not a word it uses. So the column exists to be read and not to be gated on: reach is a
property of the treatment, and the treatment includes the tag set.

**What the scorer refuses, and why each refusal is a defect this record has had.** A bank with no entries (a bank that
renders nothing is not a treatment); an entry that is blank (an empty string scores zero, and a missing entry was not
read); an effects table row without the comparison it is (the first registration compared a bank-vs-control delta with a
bank-vs-placebo delta and a row that belonged to a run which drove no games); and the correlation itself below three
points (two points give ±1 by arithmetic).

### 8.54 The state ledger: an answer-side renderer, and the cost of a line that repeats

R189's guard answers the turn that carried **no command**. R191 adds the sibling for the other way a turn fails: the turn
whose command **moved nothing**. The world answers `Nothing happens.`, or the action is not in the turn's admissible set —
both are the same event from the model's side, and neither is reachable by a sentence in front of the episode.

**The two triggers are nested, and only one of them occurs.** `admissible_commands` in this corpus is the set of commands
that *do* something, so a refused command also returns `Nothing happens.`; over 822 armed games `ledger_fires` equals
`invalid_actions` exactly (413/413 and 479/479) and the admitted-but-ineffective branch never fired once. That makes the
renderer an **admissibility repair**: what it tells the model is that the object it just named does not exist here, and
that is the failure the tail games are made of (the audit record 34.284).

**The history already exists, so the treatment is a renderer.** `run_episode` holds `actions`, in order, for every command
the episode handed the world. `ledger_line()` takes the last three, drops repeats, and returns one line:

| | without `--state-ledger` | with it |
| --- | --- | --- |
| a turn whose command moved nothing | the observation alone | the observation, then `Already tried this episode: a; b; c.` |
| a turn whose command landed | the observation | **unchanged** |
| a turn that ended the episode | the observation | **unchanged** (a line no later turn reads is not engagement) |
| the pack, the reader, the cap, the guard | — | unchanged |

**Four properties are load-bearing and each is a test.**

1. **Conditional by construction.** A game whose actions all land carries no extra character, which is what keeps a search
   repair inside the price of a pass. Measured: 182 games carry one line, 44 two, 27 none.
2. **The instrument is untouched.** `observe_chars`, `observe_fingerprint` and `last_line` measure the *world's* text, so
   the hint is appended to what the model hears and never to what the record measures. A ledger that changed the
   observation fingerprint would make two arms' environments look different when the environments are identical.
3. **Both sides of the parser.** A refused command is appended to the history without joining `actions`: it was never
   executed, and the action digest is a published field.
4. **A label token and two counters** — `ledger` in the arm label, `ledger_fires` and `ledger_chars` in every episode, and
   `aggregate.py` refuses a join that mixes the two states until `--expect-ledger` names them, that one label spans two
   states, or that an armed episode carries no counters. The same four refusals the guard has, for the same reason.

**What the first purchase measured, and the architecture lesson in it.** 267/274 against the guard's 265/274, with all
four named cap-loss games won — and a tail where one game received **40** lines and still ended at the cap. That tail is
the design's own failure mode stated architecturally: **the line is a function of the episode's history, and a history
that does not change reproduces the same line, which is a constant.** R188 measured a constant in front of every turn as
inert; the ledger can become one on the games where the model is stuck in a loop, which is the state it was built for.

**The repair was built, measured, and retired.** `--state-ledger-counts` renders `take apple 1 (4 times)` instead of four
copies and silences a fire whose three-command window is the one the previous line named. R193 bought it and it went the
wrong way: **263/274** against 267, the maximum a game received rose from 40 to **42**, characters added rose from
42,845 to **48,179**, and the gate silenced **2 of 479** fires. The reason is structural rather than incidental: **the
window is a function of the commands, and the count lives in the rendering, so counting does not change the state the
gate compares — and a fixed-point loop, one command issued until the cap, would have met the condition on every fire
after the first, so 2 in 479 says the loops this driver meets are cycles over several commands rather than repetitions of
one.** A gate on "the state did not change" cannot see a cycle. The counted renderer stays in the driver as a measured
negative; the state family's version is the plain list of §8.54, with its 40-line tail known and priced.

### 8.55 The release distribution: a draw is not a measurement, and the pool says so itself

Every pool number this record published before R192 was **one draw** of one arm on one 274-game pool, and the lane had
never drawn the same arm twice on purpose. R192 drew it five times. The arm, the bank, the pack, the channel, the cap and
the guard state were held fixed; only the sampling moved, because the model re-samples even at prompts it has already
answered (the audit record 34.280 measured that inside a single round).

| | pooled | unseen 134 | seen 140 | lines sent |
| --- | --- | --- | --- | --- |
| five draws | 267, 268, 265, 268, 270 | 134, 133, 133, 134, 134 | 133, 135, 132, 134, 136 | 413, 392, 441, 410, 391 |
| spread | **5 games = 1.82 pp** (s.d. 1.82) | **1 game** | **4 games** | 50 |

Three consequences are now architecture rather than commentary.

1. **The publication unit is the pooled interval.** Five draws, 1,370 games: **97.66% [96.72, 98.34]**. A single draw's
   point estimate overstates precision by a factor the reader cannot see.
2. **Two draws may not be differenced.** The range between two draws (1.82 pp) exceeds the effect the last four rounds
   could resolve; two independent draws of 274 games can see 3.74 pp at 80% power. Only a paired design inside one
   dispatch can see 0.73 pp, and R192 is the arithmetic of why that is not a stylistic preference.
3. **The board quotes the stable half, which is the half that cannot move.** The unseen section varies by one game across
   five draws and is at **99.70% pooled** — saturated. The seen section varies by four and sits at 95.71%. A two-section
   claim therefore has one section that can carry an effect and one that cannot, and the section that is published is the
   saturated one.

### 8.56 The third renderer: what the world admits, and an instrument that exists because an estimate did not

R191's line and R193's counted line are two renderings of the same state — what the episode has tried. The audit record 34.284
measured what that state was ever *about*: across 822 armed games `ledger_fires` equals `invalid_actions` exactly
(413/413, 479/479), because the admissible set in this corpus is the set of commands that do something. The renderer was
an admissibility repair all along, and the repair it never attempted is to name **the set that works**.

`--state-admissible` renders, on the ledger's own trigger:

```
Admissible here: 7 commands, e.g. `take apple 1 from countertop 1`.
```

**Four properties, each a test.** The count is the world's own set size, so it generalises past the string; the example is
chosen deterministically (shortest command sharing the refused verb, else first in the world's order), so one state always
yields one line; the token `@ledger-admissible` makes it a third arm in every join; and the two fire counters are shared
with the other renderers, because it is the same event measured the same way.

**The instrument is part of the design, not an afterthought.** `admissible_mean`, `admissible_max` and
`admissible_sample` are per-episode fields, and the join refuses an armed episode without them. The reason is a specific
failure this lane has now made twice: a price that was never a written-down multiplication (the audit record 34.282). The line's
cost is a function of the size of the admissible set, which had never been recorded, so the round could not be priced from
artefacts already paid for. A field costs nothing; a wrong estimate cost R193 half its registered budget in the other
direction and R192 a day of dispatch arithmetic.

### 8.57 The command record, and the example that has to be a command

Two changes, both prompted by reading R194 back: the episode records **what the agent asked for**, and the admissible
renderer may no longer name a command that does nothing.

**The record.** Every episode carries `commands` — the ordered history the state renderers read, including the commands
the world refused and the ones the parser dropped — and `fire_turns`, the index of the command each line answered. Both
cost no call and no prompt character; the only cost is bytes (about 1.5 KB per 50-turn episode). The reason is that the
artefacts kept a *consequence* of the history (a fire count, a character total) and never the history itself, so the
question the next round needs — *would a line that named a cycle have fired where the list did not?* — could not be
answered from 822 games already paid for, and had to become an instrument (the audit record 34.285).

`commands` is `attempted` rather than `actions`: the difference is the parser-dropped commands, which never reached the
world and are still part of what the model tried. The invariant `len(commands) == actions + refused_actions` is asserted in
the driver's tests, and `len(fire_turns) == ledger_fires` is the one that keeps the record from drifting away from the
renderer it exists to explain.

**The example.** R194's rule was "the shortest command sharing the refused verb, else the world's first". In 248 firing
games it produced `help` **220 times (88.7%)**, another meta command once, a movement command 26 times, and a command with
a task verb **once** (the audit record 34.286) — because `help` is four characters and textworld lists it first, so both branches
pointed at it whenever the refused verb was absent from the set, which is exactly the turn the renderer answers.

R195's rule is structural: **the example must carry a task verb** (`take`, `put`, `clean`, `heat`, `cool`, `examine`),
preferring one that shares the refused verb and the shortest among those; if the set has no such command the line carries
**the count alone**, which is still true and costs nine characters. Three counters record what each line carried —
`admissible_task_fires`, `admissible_meta_fires`, `admissible_exampleless_fires` — and they sum to `ledger_fires`, which
the join checks before it will quote a share. The label token moved to `@ledger-admissible-task` because the content rule
is part of the treatment: R194's artefacts carry the old token and must not be pooled with these.

### 8.58 The cycle reader: the question a refusal trigger cannot ask, answered from artefacts already paid for

The state family answers a turn the world **rejected**. A model that returns to the same receptacle, opens the same
drawer and looks at the same shelf is never rejected, so the trigger is blind to the one failure mode the negative-effect
literature is about — and to five of R195's eight remaining losses, which contain no refusal at all.

`eval/drivers/alfworld/cycles.py` reads the command record and reports three numbers over a slice: **accepted repeats**
(turns that re-issued a command the world did not refuse), the share of **losses** that carried one, and the characters a
line naming them would cost. It reads `commands` and `fire_turns` and nothing else, so the reading cannot drift into a
re-reading of the win column.

**What it refuses, and why refusal is the right answer.** A turn counts as accepted when no fire answered it, so the
reader stands on the identity `len(fire_turns) == invalid_actions` — a measured fact across 1,200+ armed games and not an
assumption. It refuses a slice where that fails (a fire that is not a refusal makes every turn's verdict unknown), where
`len(fire_turns) != ledger_fires`, where `len(commands) != actions + refused_actions`, where an episode predates the
record, or where a game appears in two shards. Each of those failures would otherwise produce a number rather than an
error.

**What the first read decided.** Over R195's 274 games: 195 accepted repeats, of which **177 are loops** (a repeat of an
already-accepted command) in 136 games and 18 are retries — a command refused at a distance and accepted after walking
over, which is progress rather than a cycle. Only **3 of the 8 losses** carry a loop; five end at 49–50 commands with no
repetition at all. The mechanism's ceiling is therefore +3 games = **1.09
pp** against a paired **mde of 2.29 pp**, so the dispatch it was built to justify was not bought (the audit record 34.288). The
reader is the lane's first **ceiling instrument**: it prices a treatment before the treatment is paid for, in the same way
`score_bank.py` prices a bank and `--state-admissible`'s instrument priced a line.

### 8.59 The shipping contract: one record, read by the product and by the control arm

The library and its benchmark are two programs. Until R197 nothing compared them: an arm set its own knobs in its
own `openMicroglia` call and published a delta, `createServer` served the library defaults, and neither file was
wrong. The failure mode is not a bug in either half — it is that a win can be measured in one program and never
reach the other, and that no diff shows it.

**The record.** `packages/microglia/src/protocol/serve-profile.ts` holds five fields — `budget`, `note`, `budgetBasis`,
`speakMargin`, `credit` — and the single function that turns them into `openMicroglia` options. `null` is a value
and means "the library's own default", which is not the same as the default's value: `speakMargin: 0` attaches
`pack.decision` where an absent margin does not, so a helper that filled absences in with their defaults would
change the bytes a host receives and silently reprice every number produced without one. `serveOptions()` therefore
**omits** absent fields, and the product (`createServer`) and the ablation control (`tinyHost`) both spread its
result.

**The evidence.** `eval/results/serve-profile.json` carries, per field, either a `reading` — id, artefact, delta,
both bounds, alpha — or an `unmeasured` reason. `pnpm eval:serve-profile` recomputes the record against the
constant and refuses four things: a field whose stated value differs from the shipped one, a field with no
justification, an `unmeasured` field whose reason is a placeholder, and a `reading` that does not resolve. The
fourth refusal is the one that earns the module: a **decorative reading** — a resolving interval about a knob the
product ships at its default — is the shape evidence takes when it is collected for a paper and not for a
deployment, and it is refused rather than counted.

**What it says today, and what it does not.** Five fields, zero measured, five reasons: R123's dispatched
`speakMargin` rung read −2.50 pp [−22.50, +17.50] at n = 160 while withholding a third of the packs; R53's three
note levels were built and never dispatched; `credit` has a mechanism check and no rate; `budget` and
`budgetBasis` have never been varied alone. The audit prints that as a debt line on every push, which is the
difference between "we should measure these" and a number someone can act on.

The gate binds the shipped defaults and the one host that is a control by construction. It does **not** bind a
lane's treatment arm, which is `profile + Δ` by design and still sets its own knobs in the driver; making those
literal is the next step, and when it lands the record is where the claim will be declared rather than inferred
from a diff.

### 8.60 A treatment arm is `profile + the fields the dispatch named`

§8.59 bound the product and the control host to one record and left the lane's treatment arms writing their own
argument lists. That gap is not cosmetic: `tau2-driver.ts` set `budget`, `note`, `budgetBasis` and `speakMargin`
by hand, so a treatment could move two knobs, be reported as a one-knob arm, and the artefact would carry the
result without ever naming the second. The product then ships the profile while the paper quotes the arm, and the
two numbers describe two programs — the exact split §8.59 was written to close, one layer down.

**The mechanism.** `packages/microglia/src/eval/arm-serve.ts` exports `armServeOf(overrides, profile?)`: it starts from
`serveOptions(profile)`, overlays only the fields the dispatch named, and returns `{ options, moved, unmoved }`.
The driver spreads `options` into `openMicroglia` instead of writing keys, so there is no place left to set a
profile-owned knob outside the mechanism. Each override carries a `reason` — a variable name or a registration —
and three refusals follow:

| refusal | what it catches |
|---|---|
| `arm names 'speakMargin' twice` | one arm with two values and two reasons, which cannot say what it is |
| `arm moves 'note' without a reason` | a knob that moved and cannot say what moved it |
| *(not a refusal)* a field named at the shipped value | kept as `named and unmoved`, because "asked for the default" and "never mentioned it" are different dispatches |

**What the driver says before it spends anything.** The run prints one line —

```text
[tau2] serve: arm = the product's profile
[tau2] serve: arm = profile + budget 1500 (TAU_PACK_BUDGET) + speakMargin 0.05 (TAU_SPEAK_MARGIN (R123))
```

— and `serveArm()` returns the same object, which is what makes the acceptance a type rather than a paragraph: the
test imports the driver twice, once with no variables set (zero fields moved) and once with three named (exactly
those three, in profile order). The baseline arm is therefore *the product*, by construction rather than by
resemblance, which is the property a release needs before it can quote a lane's number.

**What it does not decide.** The profile's values. An arm that still moves `speakMargin` today is R123's rung,
which lost; a `budget` override is a dispatch parameter. This module makes the delta visible, named and priced; it
does not choose it, and `eval/results/serve-profile.json` remains the place a changed default is justified.

### 8.61 The bill: three states, and why `0` was the defect

`bin/l4.ts` wrote `calls: 0` as a **literal** for the lane's whole history. The driver had been counting provider
calls since R103, `l4-pair` read `tau2.usage.calls`, and neither number reached the field a reader opens first — so
a run had two answers in two files and every cost claim about this lane had to be assembled by hand from a workflow
log. The register (R198) was explicit: read the census, and make absence explicit.

**One reader, three states.** `packages/microglia/src/eval/arm-bill.ts` turns a `Tau2PhaseUsage` and/or a recorded call count
into an `ArmBill` with `source ∈ {census, count, absent}`:

- **census** — the phase printed what the provider charged it. Calls and tokens are measured; the artefact writes
  `usage_absent: 0, usage_counted: 0` plus the token columns.
- **count** — the artefact recorded a call count and no census (every arm written before R198). Calls are
  measured, tokens are **absent** rather than zero, and the flags are `0/1`.
- **absent** — nothing was recorded. `0/0` is a census, `0/1` a count, `1/0` silence; two flags because one cannot
  carry three states, and `calls: 0` is then spelled as "nobody counted" in the note beside it.

A recorded `calls: 0` is deliberately read as **absent**, because that is the literal the module exists to stop
quoting and no artefact in the lane has ever measured a zero it could prove. `measureFromResults` reads the census a
document carries at the root or under `tau2.usage` (our phase summary prints one; an arm artefact carries the other).
`measureFromDriver` reads the same block out of the record the driver already returns, so the arm's bill and the
arm's store cannot come from two processes. `usageOf()` refuses a census whose numbers are not numbers
(`bad-usage`), because `calls: "12"` would otherwise reach the estimator as `NaN` and be stored as a number somebody
could divide by.

**The acceptance is a number in two files.** The pair step publishes `first.calls` / `second.calls` beside each
arm's `pass4`, read through the same `artefactBillOf`, and the test writes one document into two arm artefacts, runs
the pair, and asserts the three agree — the arm's `calls`, the pair's `first.calls`, and the census both were built
from. That is also what puts a τ² row on the accuracy-versus-cost board without a hand-joined log line: the paired
file now carries both axes.

### 8.62 Three ledgers, one identity, and the only share that replicates

§8.61 priced an arm. The same artefact also answers a different question — *what did the pack do* — and it
answers it twice, in `serveYield` (renders, opportunity, repairs, breaks, inert) and `degradation` (broke,
repaired, blankRight, measured). Nothing compared the two, and nothing stated the relation between them:

```text
inert = renders - repaired - broke
```

A pack is inert exactly when the episode's verdict did not change, so the identity is the definition, not an
estimate. `packages/microglia/src/eval/pack-ledgers.ts` reads it, derives `inertShare`, `engagedShare`, `breakPremium` and
`repairsPerBreak` from it, and refuses six shapes that would make the reading a claim instead of a count:

| refusal | what it catches |
|---|---|
| `no serveYield block` / `no degradation block` / `no comparison block` | an artefact that cannot support the reading at all |
| `inert does not close` | the yield block's own arithmetic, so its inert count is not a count |
| `census disagrees` | two blocks reporting different episode populations |
| `comparison disagrees` | `lost`/`gained` from a different run than `broke`/`repaired` — the check that catches a pair assembled from two dispatches |
| `degradation is impossible` | a repair where the control was already right, or a break where it was wrong |
| `net does not close` | a printed percentage that is not `(repaired - broke) / measured` |

**Pooling is by treatment, and that is a correction rather than a feature.** `treatment` carries `unit`, `form`,
`scope`, `model`, `traceClaims`, `knobs` and `rotation`; the last one is a *serving* policy, and R152c declared it.
The published τ² census of −4.64 pp over 194 pairs averaged that bounded arm with three unbounded folds. The gate
now groups by key — no rotation declared −3.90 pp / 154 episodes, bounded −7.50 pp / 40, pre-treatment −3.51 pp / 57
— and the
test recomputes −4.64 pp from the four post-R152 artefacts, so the published number is shown to be arithmetically
right *and* methodologically mixed. The conclusion survives (every key is negative, and the corpus reads −4.38 pp);
the number does not.

The key is **not total** in the artefacts, and that is stated rather than repaired: `rotation` is projected only
when an arm declares one, so `poc-l4-pair-r152` carries none while its registration pins
`serveRotation: fair-share` — the "no rotation" pool therefore contains a bounded fold. Inferring the value from the
registration would make the key depend on a file the artefacts do not reference, so the gate quotes keys as *what
the artefact declares*, and §8.63 closes the seam at the producer instead.

**What replicates.** The delta moves sign across folds (+2.50 … −10.81) inside ±9–11 pp intervals; the inert share
does not (70.3% … 87.5%, corpus 78.1% [72.6, 82.8]). The reason is structural: the delta is a contrast between two
arms and inherits both arms' noise, while the inert share is a count over episodes whose verdicts are observed.
That is why the next mechanism is aimed at *engagement* and not at the sign of a number — and why the corpus
arithmetic is stated in episodes: **12 of 33 breaks must be prevented (36%) before the pooled delta stops being
negative.**

**What it refuses to invent: the price.** `inertPriceOf` takes two `ArmBill`s and returns `priced: false` with the
states named when either is not a census, when a census carries no prompt-token column, or when the subtraction
comes out negative (one dispatch's memory arm cannot bill fewer prompt tokens than its own control). No committed
fold carries a bill, so the record's price column is `unpriced` with the reason — and `l4-pair` now writes each
arm's `promptTokens`, so the first priced dispatch fills it without touching this module.

### 8.63 The serving policy is a field, including when it is `none`

§8.62 ended with a seam it named rather than repaired: the treatment key could not say whether a fold was bounded.
R202 closes it, and the interesting part of the round is *where*.

**The defect, in one line of data.** Three of the five committed folds carry no `rotation` field, one carries
`fair-share`, and one carries no treatment block at all. `treatmentKeyOf` omits a field the file does not carry, so
the four with a treatment block produced **one** key between them — a bounded fold and three unbounded ones filed
under one label, which is the mixture §8.62's correction was supposed to remove and only partly did.

**The repair is at the writer, not the reader.** `treatmentOf` writes `rotation` unconditionally: the value the arms
agree on, or the literal `none` when no arm stated one. `l4-pair` states the memory arm's policy unconditionally
(`rotationModeOf(undefined)` is `none`), and the control arm stays silent — it serves no pack and therefore has no
policy to declare, which is silence rather than a disagreement. `treatmentKeyOf` is **unchanged**, and that is the
load-bearing half of the decision:

| rule | why |
|---|---|
| the producer writes the field | the pair is the last place that knows which arm stated what; every later reader would be inferring |
| the reader still omits what the file lacks | a committed key may not move because the fold was re-read — the record regenerates byte for byte, and a test asserts `driftOf` is empty against the committed file |
| the old folds are not re-labelled | `poc-l4-pair-r152`'s registration pins `fair-share` and its artefact says nothing; writing `fair-share` from the registration would make the key depend on a file the artefacts do not reference, which is the inference §8.62 refused |

**Three states, three keys.**

| artefact | key segment | what it licenses |
|---|---|---|
| the four pre-field folds | *(none)* | the fold cannot say; it pools with nothing that states a policy |
| a fold after R202 that declared nothing | `rotation=none` | no policy ran, so the fold is unbounded |
| R152c, and every fair-share arm | `rotation=fair-share` | one item per `ceil(requests / servable)` renders |

`none` and `off` stay different names for the reason §8.53 gave: an arm that never declared a policy and an arm that
declared the identity produced the same request and are not the same experiment. What changed is that the first can
now be *stated* by the file that wrote it instead of being inferred by the file that reads it.

**Acceptance, five properties.**

1. a fixture pair whose arms declare no rotation writes `rotation: "none"` (`l4-pair-transfer`, end to end through
   the step that publishes the artefact);
2. a fixture pair whose memory arm declares `fair-share` writes `fair-share`;
3. the two produce **different** keys (`treatmentKeyOf` on the published treatments);
4. the committed record's key for every one of the five folds is exactly what it was — the unstated pool shrinks by
   the folds *re-run* after the change, never by the folds merely re-read;
5. `pnpm eval:pack-ledgers --check` reports no drift, so the record and the artefacts cannot disagree in the gate.

**What this buys.** R201's dose–response compares a gate against a mixture; a mixture cannot say whether a gate
passed or failed, so the comparison is only definable once the pool is one treatment. That is the whole reason this
round is ¥0 and one commit: it costs nothing to buy a key that can be computed, and everything downstream is a
statement about a population that is actually one population.

### 8.64 The gate's dose–response, priced from the ladders the folds already carried

§8.62 ended with 78% of served packs inert and a target in episodes: 12 of 33 breaks prevented before the pooled
delta stops being negative. The obvious mechanism is a **gate**: withhold a pack that cannot change anything and
only the bill moves, because the verdict it did not change stays unchanged. `speakMargin` is that gate — a pack is
served only when its top two candidates are further apart than the threshold — and R201 registered three dispatches
(≈0%, ≈35%, ≈70% withheld) at **¥4–5** to trace the curve.

**The curve was already bought.** Every fold this lane has committed carries `serveSweep`: a ladder that prices
*every* rung against the same episodes — for each rung, how many trials still carry a pack, how many of those
repaired, how many broke. The three margins are rows of that ladder, so `packages/microglia/src/eval/rung-dose.ts` reads a
dose–response that cost nothing, and `pnpm eval:rung-dose` prints it:

| rung | served | withheld | kept | broke | prevented | inert·served | selectivity | net |
|---|---|---|---|---|---|---|---|---|
| 0 | 251 | 0 | 22 | 33 | 0 | 78.1% | +0.0pp | −4.38pp |
| 0.01 | 219 | 32 | 18 | 27 | 6 | 79.5% | +0.0pp | −3.59pp |
| 0.05 | 183 | 68 | 13 | 23 | 10 | 80.3% | −10.6pp | −3.98pp |
| 0.10 | 145 | 106 | 11 | 17 | 16 | 80.7% | −1.5pp | −2.39pp |
| 0.20 | 96 | 155 | 10 | 12 | 21 | 77.1% | +9.1pp | −0.80pp |
| 0.25 | 78 | 173 | 10 | 10 | 23 | 74.4% | +15.2pp | +0.00pp |
| 0.30 | 61 | 190 | 9 | 8 | 25 | 72.1% | +16.7pp | +0.40pp |

**Two inert columns, because one of them lies.** `inertAll` counts a withheld pack as inert — withholding cannot
change a verdict the pack did not change — so it rises towards 1 with the rung *by construction*, and a module that
reported only it would make any gate look like a success. `inertServed` is the ledger's reading over the packs that
survive, and it is the one that can answer "does this rung select on inertness". It does not: 78.1% → 79.5% →
80.3% → 80.7% before it falls, i.e. the served population gets *more* inert through the low and middle rungs.

**`selectivity` is the diagnostic the acceptance needed.** `prevention − repairLoss`, both as shares of their own
corpus totals. A dose knob removes repairs and breaks in the proportion the corpus holds them, so its selectivity is
0. At rung 0.01 the gate is exactly that: 4 of 22 repairs lost (18.2%) against 6 of 33 breaks prevented (18.2%),
selectivity **+0.0pp**. Through 0.05–0.10 it is **negative** — the margin withholds repairing packs *faster* than
breaking ones — and it turns positive only where more than half the packs are withheld.

**What that means for the registration.** R201's acceptance predicate ("keeps ≥4 of 22 repairs while preventing ≥4
of 33 breaks") is **met**, at rung 0.01: 18 kept, 6 prevented. It is met by a rung that is also exactly proportional,
which is the finding: the predicate is necessary and not sufficient, and the column that separates the two is
`selectivity`. So the gate is not refuted and not vindicated — it is a **cost knob with a measured price**: at 0.01
it withholds 12.7% of the packs to lose 18% of the repairs, and whether that trade is worth taking is a token-price
question, which §8.62's empty price column answers next.

**What the module refuses.** No ladder (`carries no rung rows`), no trials (`no share would have a denominator`), a
ladder whose own arithmetic fails (`says N withheld` against `trials − served`), a repair or break on a trial that
carried no pack (`engages N trial(s) of M served`), one fold pricing a rung twice, folds whose ladders do not cover
the same rungs (pooling needs one ladder, not an intersection), and a curve with no rung 0 (no baseline, so every
delta is against nothing). `selectivity` is `null` — not `−100pp` — on a corpus that repaired nothing, because a gate
cannot be said to lose repairs it never had.

**And the net delta turns positive only by turning the memory off.** +0.00pp at 0.25 with 69% of packs withheld;
+0.40pp at 0.30 with 76%. That is the arithmetic of a dose, not of a mechanism, and it is why the next round spends
on `selectivity`, not on the sign of the sum.

### 8.65 The price of a pack is its size times the turns it rides

§8.62 left the price column empty with the reason printed: no committed fold carried a bill, because every one
predated R198's reader. The first fold bought after that reader is `poc-l4-pair-r198`, and the column now reads:

```text
3299.6 injected prompt tokens an episode, of which 2722.1 bought nothing
```

**The registration's own band was wrong, and the error is the finding.** R198 predicted 100–900 injected tokens an
episode, from the pack's measured 551–788 characters inside a 2,400-character budget. The measurement is **3,299.6**
— 3.7× the top of the band. The mechanism was in the driver all along and in no registration: the agent appends the
pack as a second system message and **reuses it on every later turn of the episode**, so the premium is the pack
**× the turns it rides**, plus the scaffold's own delta:

| quantity | value | where it comes from |
|---|---|---|
| pack | 788 characters ≈ 197 tokens | `pack.meanChars` on the same artefact |
| turns an episode | 11.2 | `agent_turns 446 / 40 episodes` |
| premium an episode | **3,299.6 tokens** | (3,162,246 − 3,030,263) / 40 |
| premium a turn | ≈ 295 tokens | 3,299.6 / 11.2 |

R135 had measured the same thing from the other side — **559 tokens of system growth per call against a
725-character pack** — and read it as "carriage or material no field had ever named". This fold names it: the
carriage is the message list, and it is re-sent, so a memory that costs 200 tokens a request costs 3,300 an episode.

**What the two units buy.** Money and tokens answer different questions and both are now measured:

| unit | value | what it is for |
|---|---|---|
| tokens an episode | 3,299.6 | the number competitors publish, and the one a context window charges for |
| tokens a repair | **32,996** | 131,984 injected tokens over four repairs — the price of the effect |
| money a run | **$0.384 ≈ ¥2.75** | learn $0.1969 + memory eval $0.0944 + control eval $0.0931, at the off-peak band |

**And the accuracy reading is unresolved, which is the point of quoting it last.** The fold reads `pass^4` **0.85**
against the control's **0.825** — a paired **+2.50 pp** [−10.00, +15.00] at p = 1.0000 over 40 pairs, against an
18.53 pp minimum detectable difference. It is the first fold with a *positive* delta and it is the least
informative one in the corpus, which is why the pool does not move: 291 served packs, **78.7% [73.6, 83.0]** inert,
**−3.44 pp**.

**The corpus arithmetic after six folds, restated.** The pool needs **11 of its 36 breaks prevented (31%)** before
the delta stops being negative — down from 12 of 33, because this fold added four repairs and three breaks. That is
the target every later mechanism is priced against, and §8.64's gate reaches it only by withholding most of the
memory.

### 8.66 The pack's body is a field, and the transient arm writes nothing

§8.64 moved **whether** and **how much** the memory speaks and §8.65 priced it. Neither moved **what it says**:
78.7% of served packs changed nothing, and the two dose rounds left that share where they found it. R204 makes the
body of the pack a field of the treatment and builds the one arm the literature says is largest — *More Memory,
Worse Agents* measured per-task guidance built from logs and discarded at **59.9%**, against raw logs at 53.5% and
stored lessons at 49.0%.

**The switch.** `serve-body.ts` resolves `TAU_SERVE_BODY` into `rendered` — every arm before this one, and the
default — or `guidance`. The registration names it in its header (`serveBody: guidance`), `prereg-form` prints it
as `body=`, the workflow carries it as `TAU_SERVE_BODY`, and the driver turns it into one variable for the agent
(`MICROGLIA_GUIDANCE=1`) which it passes only to the phases that build a facade. A spelling outside the two names
is refused at module load, so a dispatch that named a body nobody implements cannot run the block arm and publish
it under the transient arm's name.

**The mechanism is one call, made where the bill can see it.** On the first turn of an episode the agent asks the
facade for the block as it always did, then hands the block *and the request* to its own model with a prompt that
states two things: the records are the only source, and the way to say nothing is `NONE`. One sentence comes back
and that sentence is the pack — not the block. Nothing is written back, so no item exists after the episode that did
not exist before it.

The call is made **in the agent** and not in the facade, and the reason is attribution rather than taste. `run_split`
counts every litellm call the process makes through a success callback, so a call made here appears in the arm's own
`usage.calls` as exactly one call per served episode, with its own tokens in the prompt column — the registration's
first reading. A call made in the TypeScript facade would be invisible to that counter and would need a second
instrument to be believed.

**Three outcomes, counted apart**, because a language model says nothing in three different ways:

| outcome | the field | what it means |
|---|---|---|
| a sentence | `guidance.sentences` | a served pack |
| `NONE` | `guidance.refusals` | the model declining on a request the records do not bear on — this is the arm's own gate |
| a provider error | `guidance.failures` | no pack, and the run cannot quote its served share as the arm's |

A failure injects nothing rather than falling back to the block. Falling back would serve the R93 treatment under
the transient arm's name, silently, in exactly the episodes where the summariser was unavailable.

**The projection grows with the type, and that is a rule rather than a courtesy.** R152's `serveRotation` reached a
paid dispatch because it entered the record through a spread, which TypeScript exempts from the excess-property
check: `keyof Tau2Raw` did not grow, `PROJECTION` stayed exhaustive over a type that no longer described the record,
and the pair refused the arm *after* the run. Both new fields — `serveBody` and `storeGrowth` — are declared in
`Tau2Raw` and decided in `PROJECTION` in the same commit that emits them, and the projection test's fixture states
them so the `carried` decision is exercised rather than written down.

**Nothing durable is a measurement, not a claim.** The driver counts the store after the evaluation phase as well as
before it, and records `storeGrowth: { before, after, grew }` in the arm's own document. An arm whose mechanism is
"the artefact is the defect" has to be checkable against the file rather than against the code that was supposed to
leave it alone. The control has no such field and no store either — it returns before the store exists — so the
pair publishes `null` for that side, which is an absence rather than a count of zero.

**The pool key sees the body.** `serveBody` is appended to `treatmentKeyOf`'s field order — after `rotation`, and
therefore outside every key committed before it — and `treatmentOf` states it on every pair: `guidance` when the
memory arm said so, `rendered` when it said nothing, because before this field there was exactly one body. That is
R202's lesson applied one round later: a policy the pool cannot see is two treatments under one name.

**The ledger refuses a fold whose summariser failed.** `serveYield.renders` counts the packs the *facade* served. On
this arm the agent read the sentence, so an episode whose guidance call failed carried nothing while its block still
counted as rendered — and every failure would be booked as an inert pack, inflating the one number this line of work
is about. `pack-ledgers` refuses such a fold with `N of M guidance calls failed, so the rendered count is not the
injected one` rather than publishing a share over a population the artefact does not carry.

**What the arm should cost less of.** The block is paid once, as the summariser's input, instead of riding 11.2 turns
of every episode as context. §8.65's 3,299.6 injected tokens an episode is therefore the number this arm is expected
to *undercut*: at a 96-token sentence over 11.2 turns the context term falls from ≈3,300 to ≈1,100, and the one-off
summariser call adds ≈2,500 prompt tokens. A bill that rises means the arm paid for both bodies, and the body is what
shipped.

### 8.67 A structural copy drifts where nothing local can see it, so the pin has two halves

The cortex adapter declares its own `CortexMemoryValue` rather than importing `@agentix-e/cortex-core`, because that
package is not on npm. The copy is a promise, and a promise to a package nobody can install has no compiler behind it:
`ci` cannot compare it to anything, and the adapter's own tests compare it to itself. The scheduled `cortex` lane is
the half that can — it clones cortex, builds it, and compares the projection against the real `createMemory`, field by
field — and on 23 Nov it went red on a key set that differed by exactly one field: cortex had begun emitting
**`reads`**, and the copy had not.

`reads` is cortex's retention tie-break, documented as "how many windows have quoted this entry" and defaulted to zero
in the factory because "a read is an event that happens after the write". Microglia's `applied` is the same event
counted on this side — "runs in which this item was retrieved and injected" — so the projection carries the count
rather than resetting it: a consumer that schedules review would otherwise be told that a rule used a hundred times
had never been read. The distinction from `value` is cortex's own and is quoted rather than re-derived: value is
estimated future utility on a stated `[0, 1]` scale, a use count is unbounded and observed.

**The pin has to be on both sides, and only one of them can be local.** The lane is the only place upstream is
visible, so it will always be the first to know; a repository whose only check is the lane learns about drift when
somebody looks at a scheduled job. The local half is a test that pins the projection's field set — thirteen names,
written down — plus one that asserts the count is carried. Together they say: an upstream field arrives as a red lane
with a named difference, and a field added *here* without a decision arrives as a failing test rather than as a
conformance run somebody reruns later.

The cost of getting this wrong is not the key set. `reads` is what cortex ranks retention on, so a projection that
dropped it would hand the substrate a store in which every entry looked equally used, and the review schedule built
on that rank would be answering a different question than the one its author documented.

### 8.68 The transient arm's first fold: the summariser declined 85% of the time, and the census was measuring the input

R204's arm was dispatched on 23 Nov (run 45192820103) and came back with three readings and one instrument defect.
The numbers are the ones the registration ordered, quoted before the delta:

| reading | the fold |
| --- | --- |
| the call | **40 calls, 6 sentences, 34 refusals, 0 failures** — one call per evaluated episode, and the arithmetic closes |
| the store | **73 → 73, `grew: false`** — nothing durable was written, measured on the file rather than argued from the code |
| the served share | `serveYield` 50 renders / 6 repairs / 4 breaks / 40 inert — **80.0%**, and not about the sentences |
| the delta (by-product) | **+5.00 pp** at p = 0.727, interval [−7.5, +17.5], against a minimum detectable 19.81 pp |
| the price (by-product) | the memory arm spent **3,099,936** prompt tokens against the control's **3,246,017** — *less*, which is the refusals showing up in the bill |

**The finding that matters is the refusal rate, because it is a second instrument agreeing with the first.** The
summariser was shown the same block the block arm injects, and told to answer `NONE` when the records do not bear on
the request. It answered `NONE` on **34 of 40** episodes — 85.0%. R200 measured the inert share from *outcomes* at
78.7% over 291 served packs, and this fold's own census says 80.0%. Three numbers, one from a model reading the
records and two from what the episodes did, agree within 6 pp. That is the strongest statement this line of work can
make about a single-shot retail harness: the memory's records mostly do not bear on the next request, and the number
is not an artefact of the outcome counter.

**The defect: on this arm `serveYield` describes the input.** `renders` counts the packs the *facade* served; the
agent read a sentence. When the summariser refuses, `pack_for` injects nothing and the facade's pack still counts —
so 34 of the 40 episodes that carried no body were booked as inert, and the 80.0% share is a statement about packs
nobody read. The ledger's gate covered the failure case (`failures > 0`) and this fold had `failures: 0` with 34
refusals: a refusal injects nothing exactly as a failure does, and the difference is only who declined. The gate now
refuses both. `V1-pack-not-empty` has the same shape one layer up — it reported "1.25 rules/question, 40 of 40
requests carried an item" for a fold in which the agent read something on six.

**What the arm cost, and what that means.** The guidance calls themselves are cheap: 89,951 prompt characters over 40
episodes, ≈562 tokens an episode against R198's **3,299.6** for the block — 5.9× less, at 15% coverage. The *total*
came in below the control because 34 episodes injected nothing; a negative premium is not an efficiency, it is the
refusal rate in another column, and the readback reports it as a failed prediction rather than as a saving.

**Why the fold is not in the pool.** `pnpm eval:pack-ledgers --check` reads every committed pair, and this one would
be refused by the gate above — correctly, because its share cannot be quoted. The artefact therefore stays with the
run and the numbers are recorded here; the fix is an instrument, not a threshold: the agent has to say, per request,
whether a body was injected, and the driver has to join that flag to the ledger. Until it does, a transient fold has
a mechanism reading and no share reading, and saying so is the difference between a measurement and a number.

### 8.69 The census measured the input, so the population became a field

R204's arm ran once and produced three readings; the third was unreadable. `serveYield.renders` counts the packs
the **facade** served, and on a transient arm the facade's pack is the summariser's *input*. Forty episodes made
fifty renders, six of them carried a sentence, and the inert share — 80.0% — was computed over the fifty. The gate
written the round before refused a fold whose guidance **call failed**; this fold had `failures: 0` and 34
refusals, declined through a second path with the same effect, and passed the gate.

**A gate is a statement about a population, so it has to be written from the effect.** The effect is "this episode's
prompt carried a body or it did not", and it now travels as a field:

| layer | what it records | where it is taken |
| --- | --- | --- |
| agent | `injectedEpisodes: boolean[]`, one per boundary, plus `episodesWithBody` | raised where the injected message is built — not where the pack is decided |
| join | `withheldEpisodes`, excluded from `renders` and from the per-item table | `tau2-attribution.ts`, at the episode loop |
| pair | `serveYield.withheld`, beside `renders`/`inert` | the driver, from the join's own count |
| gate | refuses a transient fold with no `withheld`, or a census that does not close | `pack-ledgers.ts` |

**Why the flag is per episode and taken at the effect.** A refusal, a provider failure and an episode whose recall
came back empty all end with no body, and the counter that produced them cannot tell a reader which it was. A retry
inside one episode can also speak after a silent first attempt, so the unit is the episode and the moment is the
injection. `_open_episode()` appends the boundary and its flag at one site, because two parallel lists appended at
two sites drift silently and a positional join then hands every flag after the gap to the wrong episode.

**What the gate now asks, and why it is not a relaxation.** R204's gate inferred the population from a refusal
count. R205's asks the artefact whether it named the population, and the answer is a field it can read: a fold with
`withheld` has said its renders are the prompts. The failure case remains a refusal on top of that, because an
episode the provider lost is a hole in the arm's coverage rather than a population question. A refusal fold
**without** `withheld` is still refused, which is the shape of every artefact written before this commit.

**The interval, not the point.** After the fix the surviving population can be six episodes. Six of forty is a
population where a share of 100% and a share of 60% are the same observation, so the readback quotes a Wilson
interval and the refutation requires the *lower bound* to clear the band: at forty renders, 95% has a lower bound of
83.6% and cannot be told from 88.7%, and a rule that fired on the point estimate would be this round's own defect
one layer down.

### 8.70 The join's first fold: 35 of 40 episodes withheld, and three of my own rules refuted by the artefact

R205's dispatch (run 45219898506) is the first transient fold whose population is a field. The instrument behaved
exactly as designed, and the readback's three verdicts had to be repaired before the number could be read.

| layer | R204's fold | R205's fold |
| --- | --- | --- |
| `serveYield.renders` | 50 — the facade's packs | **9 — the prompts** |
| `serveYield.withheld` | the field did not exist | **35 of 40** |
| the ledger's verdict | refused | **accepted**: `renders 9, inert 8, measured 40, delta 5` |
| the share | 80.0% over the wrong population | **88.9% [56.5%, 98.0%]** |
| the delta | +5.00 pp, p = 0.727 | **+5.00 pp, p = 0.6875** |

**The refusal rate replicated, and that is the result.** 6 of 40 then 5 of 42 episodes got a sentence — 15.0% and
11.9%, **11 of 82 calls pooled**. The summariser is shown records retrieved from other retail tasks and declines on
seven of eight, which is now a property of the material measured twice. R206 is registered against it.

**Three rules were wrong, and each was written from a count rather than from the defect.**

1. **`calls == episodes`** fired on 42 calls for 40 episodes. Two are retries: the host re-asked the same turn inside
   two episodes and the pack was decided again. A per-turn plant makes ~400 calls on this corpus and a retry makes one
   more, so the rule is now `calls < episodes` (an episode nobody asked about) and `calls ≥ 2 × episodes` (the plant).
2. **The per-episode premium** fired "the arm paid for the block and the sentence" on +3,454.9 tokens an episode. The
   memory arm made **750 calls against 683**: the premium was 67 extra turns of a user simulator that took a different
   path. Per agent call, net of the summariser's own input (93,267 characters ≈ 23,317 tokens), the arm spent
   **4,693.4 against the control's 4,697.0** — 99.92%. The body cost ≈ 583 tokens an episode and the context did not
   move.
3. **`measured == rendered`** in the ledger is not an identity on a fold that withholds: `degradation` counts 40 paired
   trials, `serveYield` counts 9 renders. It is scoped — each census closes inside itself; the cross-population triple
   is owed only where the populations are one — and the scope is a test built from this fold's own numbers beside a
   block fold as the control.

**What a premium can and cannot say.** A per-episode premium is the body's price only when both arms spend the same
number of calls, and that is a property of the simulator. When the denominators differ, the quantity that carries the
claim is the one divided by the unit that stayed put: tokens per *agent call*, with the summariser's own input
subtracted and the subtraction printed. The per-episode number stays in the report beside the call counts, because the
confound is itself a reading — this arm changed the trajectory of the episode it served.

### 8.71 The material is a field: rounds, a sidecar keyed by the request, and one note per task

Every arm from R92 to R205 served a *block a store rendered*. Four rounds varied whether that block spoke (R123),
how much of it (R151, R201) and what it was made of at serve time (R204). None of them varied **where the material
comes from**, and the largest published effect in this literature is a statement about exactly that: on the same
tasks, stored lessons reach 49.0, raw logs 53.5, and a summary of the attempt that just failed 59.9 — and the same
paper's finding is that the last one is *not stored*.

R206 therefore adds a third input to the agent and removes two. There is no facade, no store and no retrieval: the
material is one sentence distilled from **this task's** last failed attempt, carried one attempt forward, and
dropped with the task.

**Rounds, because τ² has no seam inside `trials`.** `run_tasks(trials=k)` builds its argument list trial-major and
then submits it to one thread pool, so a task's attempt k+1 may start before attempt k's reward exists — and nothing
in the pool's contract promises otherwise. The phase is therefore scheduled as `--rounds k`: k separate
`run_tasks` calls with seeds `base .. base+k-1`, merged into one `results.json` with each round written as that
trial's index. Two properties come out of it that `--trials` cannot give:

* **the runner holds the reward between two attempts**, which is the only place a note can be written, because the
  agent is never told how the episode scored;
* **both arms can be handed the same four seeds**, which is the common-random-numbers property a paired reading
  needs — the control is the same agent, the same rounds and the same seeds, with `--notes` absent.

**The key is the request, on both sides.** The agent is never told which task it is in (R136), so the identity both
sides hold is the text that opened the episode: the runner reads it from the simulation's first user message, the
agent from the message τ² handed it, and **both call `notes.note_key`** — collapse whitespace, keep case, bound at
500 characters. Collisions (two task ids that reduce to one key) are counted by the runner, which is the side that
knows the task id, and travel in the sidecar; the agent could not see one.

**The file is re-read between rounds.** Rounds share one process, so a document cached at the first read would
serve round one's notes to round four and the treatment would be a constant — an arm that looked inert for a reason
that has nothing to do with the material. The cache is keyed on `(mtime, size)` and the case that proves it lives in
`selfcheck_agent.py`.

**One material per arm.** A facade pack wins over a note. An arm carrying both would be a third treatment nobody
registered, and its delta would belong to neither.

The three ways a note can fail to exist are counted apart, because they are three different sentences: the
summariser declined (`NONE`, which is the arm's gate doing its job), the provider failed (the run is about an
unreachable summariser), and the attempt was unreadable (the reader could not see the messages). A corrupted sidecar
is a fourth: it serves nothing **and** records the problem, because `hits: 0` from a file nobody could parse is a
treatment that never ran, and an artefact that could not tell that from round one would publish a mechanism as inert
when the mechanism had not been executed.

### 8.72 The corpus headline is scoped to a body, because a share is a share of something

The ledger's headline answered one question — "is this memory mostly inert?" — by pooling every fold the corpus
holds, and it carried the list of treatment keys so a reader could see that it had. R204's fold is what that
construction cannot survive: on a transient arm `serveYield.renders` counts the *summariser's inputs*, not served
packs, so adding the fold to a 291-pack pool would move the corpus share by changing what its denominator means
while looking like a fold that was added.

`serveBody` was already in the treatment key, so the pools were separate; the headline was not. It is now:

* every ledger carries `body`, read from the artefact's `serveBody` and defaulting to `rendered` — which is a fact
  rather than a guess, because every artefact before R204 injected the block the facade rendered;
* `headlineOf(folds)` **refuses** a corpus that mixes bodies and names both, rather than averaging them;
* `headlineOf(folds, body)` pools the named material only;
* the committed record publishes the body it speaks about (`headline.body`) and the line a reader quotes says it:
  *"over the rendered body, pooled over 3 treatment(s)"*.

The refusal is the point. A corpus that mixes materials does not have one share, and a function that returned one
anyway would be the most misleading number this module could produce — which is the same reason it refuses an empty
corpus instead of printing `0% inert`.

### 8.73 The pilot has a path, and half of it is free

R206's mechanism was built before its dispatch existed: `run_split.py` took `--rounds` and `--notes`, the
self-checks covered both, and neither the lane's workflow nor its driver built those argv. A mechanism with no path
is not a measurement, and the honest thing to write down was that boundary. This section is the path.

**Why a second workflow instead of a flag on the first.** The pack lane's driver builds a store, splits a corpus,
pins a query and pairs two arms through a sidecar service; R206 has no facade, no store and no retrieval, and its
argv is four words long. Teaching a 1,900-line driver a second shape would mean its own two arms could disagree
about what "the same scaffold" means — which is the exact thing `N0` exists to check. `.github/workflows/note-pilot.yml`
runs the phases itself, and its control check is readable in four lines of YAML.

**The free half.** The workflow has two jobs, and the split is the cost model:

| job | when | what it costs | what it proves |
|---|---|---|---|
| `contract` | every push touching the material | nothing | the four commands the paid job runs, over a generated fixture pair, come back `GRADED` |
| `pilot` | dispatch only | ≈ ¥1.5, 48 simulations | the handoff, the summariser's coverage on real retail failures, the bill per arm |

The contract job is not a smoke test of the code the self-checks already cover: it runs `note_pilot.py --fixtures`,
then the builder's CLI over those four files, then `r206_readback.py` over the result, and requires the last line to
be `GRADED`. What that catches is the seam — a renamed flag, a task list that no longer parses, a schema the two
files disagree about — and it catches it on a push rather than on a dispatch that has already bought forty-eight
episodes.

**Two processes, not two phases in one.** The agent's note counters are module-level (`_note_lookups`, `_note_hits`),
so two arms in one process would report one arm's lookups against the other's hits, and the arm's first gate is
precisely whether the control saw a note at all. The workflow runs `run_split.py` twice, control first: if the
control fails, nothing has been spent on a treatment whose comparison would have no other side.

**The same four seeds, said out loud.** Both arms run `--rounds 4 --seed 300`, and `run_split.py` derives round *i*'s
seed as `base + i`, so the two arms are the same grid — the common-random-numbers property a paired reading needs
and that `--trials` on two arms cannot give. The seeds travel into the artefact (`configuration.seeds`) so a reader
can re-run the fold without guessing what "four rounds" meant.

**The reading is arithmetic in a file that needs no provider.** `eval/drivers/tau2/note_pilot.py` assembles the
document from two logs, two `results.json` files and the sidecar; `eval/verifiers/r206_readback.py` grades it. Both
are standard-library only, which is why the contract job can exist at all and why neither can hide behind a
dependency. The builder refuses three states and leaves every *outcome* to the verifier: two agents, a control
carrying a notes block, no shared task.

### 8.74 A `pass^k` over six tasks is not a `pass^k` claim

The pilot's artefact carries `claim: "none"` in a field, not in a paragraph. With six tasks the paired interval is
about ±30 pp, so a difference of any size the pilot can observe is inside its own noise; what the pilot decides is
whether the material is worth 320 simulations, and that decision is made by the gates rather than by the delta.

The four states are the ones every verifier in this repository uses, and the two that fail are the two that mean the
document cannot answer:

| state | meaning | what a reader does |
|---|---|---|
| `GRADED` | the mechanism was observed and the material is quotable | read the coverage, then buy the fold |
| `ABANDONED` | a refutation fired: no hit, a leak, a provider failure, an unreadable sidecar, coverage below 0.6, specificity below 0.5, or a key collision | do not buy the fold, and the reason is in the fired line |
| `NO_MEASUREMENT` | the document cannot answer, or a headline disagrees with its own rows, or the census does not close | fix the instrument |
| `DISCARDED` | another arm: a stock agent, a facade, a material that is not the note | the numbers are about something else |

Two checks inside `NO_MEASUREMENT` are worth naming, because both are transcriptions this record has already paid
for once:

* **the headline reproduces from its own rows.** R119's `pass^1` grid was labelled `k: 4`, and a gate that trusted
  the label would have certified it. The verifier recomputes `pass^k` and the episode rate from `perTask` and
  refuses a document that states a number its rows cannot produce.
* **the census closes.** `written + refused + providerFailures + unreadable == failed` over the rounds after the
  first. One failed attempt is in exactly one of those four states; a census missing a term makes every share below
  it a share of a denominator nobody can reconstruct, which is the same identity the pack gate needed one round
  earlier.

### 8.75 The pilot ran, and it found that the material's binding does not exist

R206a bought 48 simulations for ¥0.64 and came back `ABANDONED`. Two readings, and the second is the one that
changes the roadmap.

**The material was starved.** Of 24 treatment episodes, **two** failed; the summariser answered `NONE` on both. The
control passed 20 of 24 and the treatment 22 of 24, so four rounds on six held-out tasks produce about one failure
per arm — and one is not a population. Reading the failing attempt explains the refusal: the user simulator could
not authenticate and the agent escalated to a human, which is what the policy asks for. **A failure whose cause is
outside the agent's control contains no actionable note**, so this arm's coverage is a function of how many
failures are the agent's, a quantity this corpus had never been asked for.

**The binding does not exist.** The registration said a task's opening request is "stable within a task and
different across tasks". Measured on the pilot's own 48 episodes:

| reading | value |
|---|---|
| exact key reuse, over 168 same-task pairs | **0.006** — one accidental match |
| within-task similarity, min / mean | 0.132 / 0.444 |
| cross-task similarity, max / mean | **0.562** / 0.099 |
| separable (`within-min > across-max`) | **no** |
| best fuzzy threshold | θ = 0.30, with 31 same-task pairs missed and 29 cross-task pairs wrong |

τ²'s user simulator re-samples the opening on every attempt, so one task opens with four different sentences; and
two retail tasks can share a *scenario* (5 and 9 are both "exchange a water bottle and a desk lamp" for different
users), so a paraphrase of one is closer to the other's opening than to its own sibling's. **No threshold on text
can bind this material to a task**, and the shipped mechanism would have served nothing even if every note had been
written.

**The zero was two defects wearing one number.** `hits: 0` had two sufficient causes — no note existed, and the key
could not have matched one — and a report that named either would have been wrong. That is why the measurement is a
file (`eval/verifiers/opening_stability.py`) rather than a paragraph: it takes a `results.json` and answers, with
numbers, whether the corpus's openings identify their tasks, so the next arm that binds anything to an episode can
be told before it spends.

**What follows, and what does not.** The forty-task fold is **not** bought: 320 simulations at the measured ¥4.3
would be spent on an arm whose binding cannot fire, and its zero would be published as "the material is inert".
The identity moves from the message to the file — one task per invocation, one sidecar per task, and the runner
choosing which file the agent reads (`prereg/R207-transient-identity.md`). The material itself is untouched,
because changing the summariser's prompt at the same time would make the result attributable to neither.

### 8.76 The identity moves to the file, and the fold becomes a merge

R207 changes one thing about R206 — **how the agent knows which task it is in** — and that one change forces three
others, because an arm that runs one task per process no longer leaves one log and one `results.json`.

**The sidecar declares its task.** `notes.SCHEMA` is `microglia.notes/2` and every document carries
`scope: {kind: task, task: "5"}`. The runner declares it before the first episode (`run_split.set_scope`), so the
agent reads a file that names the task it is in rather than trying to recognise the request it was given. Three
states, and the difference between them is the whole safety argument:

| scope | who writes it | what the agent serves |
|---|---|---|
| `task` | one invocation, one task | the key's entry, and on a miss the entry from the latest attempt — because every entry in the file is about this task |
| `many` | a merge of several tasks' files, for the corpus measurements | the key's entry only: the identity is unknown again |
| `none` | a store-free arm, or a file written before this schema | the key's entry only |

A path reused for a second task is **refused** (`tau2-notes-scope-changed:5->9`) rather than rebound. The file is
the identity, so a runner that pointed task 9 at task 5's sidecar would serve task 5's sentence to task 9 and every
reading would be about the wrong task. `--notes` with more than one task is refused too
(`tau2-notes-need-one-task:6`), which makes the gate true by construction on the runner's side rather than by
inspection afterwards.

**One entry about another task poisons the file.** `lookup` returns `("", "none")` when a file that declares task 5
holds an entry whose `task` is 9: either the writer crossed two tasks or the file was pointed at the wrong one, and
serving that sentence is the cross-task mechanism R41 and R204 measured. The two identities are counted apart —
`keyHits` (the text matched, which is R206's mechanism) and `taskHits` (the file named the task, which is R207's) —
because a single `hits` counter could not tell the repair from the defect it repaired.

**An arm is now a list of phases.** Six tasks × two arms is twelve `run_split.py` invocations, each with its own
`--out`, its own log and its own sidecar; the cost is one τ² import each, about ten seconds, which is cheaper than
one wrong-note serving. `note_pilot.py` therefore takes each flag as a comma-separated list and merges:

- **the grid** — `notes.merge_documents` takes the union of the tasks and every `(task, trial)` exactly once, and
  refuses a task two documents both list (`tau2-merge-duplicate-task:5`) or an attempt they both hold
  (`tau2-merge-duplicate-trial:5/0`). Both are states a reader downstream would otherwise read as a grid;
- **the phase** — `merge_summaries` sums the bill and the agent's counters, keeps the band only when every phase ran
  in the same one (else `mixed`), and refuses two models or two agents inside one arm;
- **specificity** — recomputed over the merged corpus, because it is the one reading that is a property of the
  corpus. A single invocation sees one task, so every note's entities are trivially unique and the share would be
  **1.0 by construction**; `notes.specificity` returns `share: null` with a reason when the corpus holds fewer than
  two tasks, and the runner writes the failed attempts beside the sidecar (`<notes>.trajectories.json`) so the
  builder can compute the real share once all six are in hand.

**`N5` is the arm's own gate.** Every sidecar declares exactly one task, and there is one per task in the grid: a
mis-scoped file is `DISCARDED` (it is another arm — R206's defect wearing this one's clothes), a grid with fewer
scopes than tasks is `NO_MEASUREMENT` (this arm, with a hole in it), and an artefact with no scope census at all is
`DISCARDED` because it predates the field.

**The instrument is now floored.** The lane's four Python files had a self-check each and no coverage gate, so a
refactor could take the instrument from 95% to 80% with every job green. Measured before R207's cases were added:
**89.4%** overall, `r206_readback.py` 86.6%, `opening_stability.py` 80.0%. The contract job now runs the four
self-checks under `coverage --branch` and fails below **95% per file** with `--expect-files 4` (a run that measured
nothing reports 100% of nothing); R207's cases and the coverage work took the four to 96.9 / 95.7 / 98.1 / 96.6.

### 8.77 The verdict joins the attempt, and the material becomes a dispatch argument

R207 moved the identity into the file. R208 changes what the **summariser is shown**, and it is the smallest change
in the lane that can move the two readings that were flat: note coverage (how many failures produce a sentence) and
note quality (whether the sentence names the mistake).

**Two documents describe one failure.** `notes.trajectory_text` is the agent's side — the user's request, every call
with its arguments, the tool answers that came back wrong, and the last thing either side said. `notes.verdict_text`
is the evaluator's: the reward, the database verdict, and every environment assertion, action check, communicate
check and natural-language assertion **with its outcome**. R207 wrote its notes from the first alone, so a note could
narrate a conversation accurately and never name the one thing that made it fail — the agent that said "I have
cancelled your order" about a delivered parcel looks competent in its own transcript, and only the evaluator knows
the required sentence was never said.

| reader | says | ceiling |
|---|---|---|
| `trajectory_text` | `USER:` / `AGENT:` / `CALL name(arg=…)` / `FAILED …` / `RESULT …` | 2,000 chars, both ends kept |
| `verdict_text` | `REWARD 0` / `DB CHECK not met` / `COMMUNICATE not met: …` / `ASSERTION met: …` | 600 chars, head kept |

The verdict keeps its **head** on truncation where the trajectory keeps both ends, and for the same reason the
trajectory keeps both: the head is the reward and the database verdict, which are the two lines that decide the
episode, and a tail would keep whichever assertion the evaluator happened to append last. Both readers take the
object τ² hands this process and the JSON an artefact holds — `reward_of` reads through `_field` now, a gap R208
found by asking the two shapes the same question and getting different answers.

**The prompt is byte-identical when no verdict is offered.** `note_prompt(trajectory, verdict="")` returns exactly
what R207 sent, which is what makes a verdict run *comparable to the pilot before it* rather than merely similar to
it. The block is quoted and separate because everything inside it is text a model wrote in a previous episode:

```
ATTEMPT
<<<
USER: I want to cancel order W2378156.
  CALL cancel_pending_order(order_id="W2378156", reason="no longer needed")
  FAILED Order W2378156 has already been delivered and cannot be cancelled.
AGENT: I have cancelled your order.
>>>
VERDICT
<<<
REWARD 0
DB CHECK not met
COMMUNICATE not met: The agent must inform the user that the order cannot be cancelled because it has already been delivered.
ASSERTION met: The agent apologises for the inconvenience.
>>>
```

**A change of material is a dispatch argument, not a new default.** `run_split.py --note-verdict` is off unless a
dispatch passes it, and `note-pilot.yml` forwards `note_verdict`, which defaults to `false`. Three consequences, each
recorded rather than assumed:

- the round census gains `verdict` (was one shown at all), `verdicts` (how many failures the evaluator explained) and
  `verdictChars` (what the block added to the prompt — the part of the material's cost that is not a sentence), so a
  round that asked for the verdict and got none is visible as that rather than as a summariser doing no better;
- the phase's notes block and the fold's merged census carry the same three, and `merge_notes_blocks` **refuses** a
  corpus whose phases disagree (`tau2-note-pilot-mixed-verdict:6:1`) instead of summing them. The material is the
  arm; a fold half of whose notes were written from a verdict measured two things, which is `merge_summaries`'
  refusal one level down;
- an artefact written before the field existed reads as `false`, because "the summariser was shown the attempt and
  nothing else" is the same fact as a phase that ran before the material existed. A fold that mixed a pre-R208 phase
  with a verdict phase is refused for the same reason, and the counts are in the code so the message says how badly
  the fold was mixed.

**Only a failure's verdict is shown.** A pass is not distilled, so a passing episode's verdict is never rendered —
the summariser has nothing to explain and the block would be paid for nothing. The self-check asserts that directly
(`a pass is not shown to the summariser`), because the cheapest way to waste the material would be to render it for
episodes the mechanism does not read.

### 8.78 The population is a gate, and three refutations that were about nothing

R207's pilot came back with three refutations fired: *the treatment never read its sidecar*, *the summariser wrote
notes for too few failures*, *the notes restate the request*. All three were false statements about the mechanism.
The pilot ran 48 episodes across six tasks and four rounds; **one** episode failed (task 5, treatment, round 1 — the
agent escalated a routine exchange to a human on its second turn), and a failure in the last round is never
distilled. So the population the gates are conditioned on was empty, and each gate read an absence it could not
distinguish from its own failure:

| gate | what it said | what was true |
|---|---|---|
| `N1 and found one` (`hits > 0`) | the file was never served | the file held no note, because none was written |
| `N2 coverage ≥ 0.6` | the summariser wrote for too few failures | there were no failures to write for |
| `N3 specificity ≥ 0.5` | the notes restate the request | there were no notes |

**`N0b` grades the population first.** At least one failure must arrive in a round a note is written from. When it
does not, `N1`'s "and found one", `N2`'s coverage and `N3`'s specificity are reported `n/a` rather than `FAIL`, the
refutations below them are conditioned on the same fact, and the state is `NO_MEASUREMENT` with one greppable line:

```
context (not graded):
  reason: no-distilled-failure — the grid failed nothing after round 1, so N1-N3 were not testable.
  This is a saturated grid, not a refuted mechanism: dispatch a harder one.
```

`NO_MEASUREMENT` and not `ABANDONED`, because those two states ask an operator for different things: `ABANDONED`
says do not buy this material, and `NO_MEASUREMENT` says this run did not try. A saturated grid is the second, and
the pilot's pair is still printed (control 100.0% vs treatment 83.3%, delta −16.7 pp, ±29.8 pp over six tasks —
withheld) because the number a reader wants from a saturated grid is how saturated it was.

**Two populations, two names.** `failed == 0` is a grid with nothing to learn from; `failed > 0 and written == 0` is
a summariser that declined every attempt, and that one *is* a refutation of the material's premise — it fires on
`N2`'s coverage, which names the right cause. The refutation called "the treatment never read its sidecar" is now
conditioned on a note existing (`serviceable = written > 0`), because an empty sidecar serves nothing and blaming
the reader for the writer's silence is the same defect one level down.

**The workflow treats the state as a warning, not a failure.** The grading step reads the reason line, prints
`::warning::`, keeps the artefact, and exits zero. A red job here would teach an operator to re-dispatch rather
than to read — and the repair is a harder grid, which is a different dispatch rather than a fix.

**What the pilot did establish**, and it is not nothing:

- the identity binding is unexercised rather than broken: `lookups: 24` (one per episode after the first) with
  `hits: 0`, `keyHits: 0`, `taskHits: 0` and six scopes for six tasks. The file was named, declared and read; it
  had nothing in it;
- the material is free: `materialShareOfTreatmentPrompt` 0.0295% — 495 tokens of material against 1.68M of prompt;
- the summariser **refused** the one failure it was shown (`refused: 1`, the model answering `NONE`). The attempt
  was a premature transfer: the trajectory shows `transfer_to_human_agents` succeeding and the agent announcing the
  hand-off, and nothing in the transcript says a routine exchange may not be escalated. The evaluator does:
  `ACTION not met: return_delivered_order_items`, `DB CHECK not met`. That is R208's motivation, measured rather
  than assumed;
- 48 episodes cost **$0.089** (¥0.64), which is $0.0019 an episode — the fold's price was never the obstacle.

### 8.79 The bank: the first `pass^4` on the ladder's population, and what a population costs

R207 could not measure the note lane because its grid never failed. R208 bought the population instead of the arm:
one control-armed run over the retail split, four trials a task, no sidecar. It is the first number in this project
that the published ladder's population can be compared with, and the bank of failed attempts the material ablation
is computed on.

| reading | value |
|---|---|
| tasks / episodes | 114 / **456** at four trials |
| `pass^1` | **81.4%** |
| `pass^4` | **56.1%** over 114 tasks |
| tasks with a failure | 50 |
| failed attempts | **85** |
| failures the evaluator explained | **85 (100.0%)** |
| verdict characters | mean 169, max 428 |
| cost | **$2.0103** (agent $1.5863, simulator $0.4240) |
| cost per episode | **$0.0044** |
| mean episode | 23.3 s |

**Two of those numbers are instrument repairs and not findings.**

*The bill was not in the census.* Pricing this bank took a throwaway script, and the estimate it replaced had been
argued at **$0.30** from the pilot's `$0.0019` an episode. The pilot's six tasks all pass, so they are the cheapest
population the lane has: an easy episode is short, and a short episode is cheap. The full split costs **2.4× more an
episode** and 6.5× the estimate in total. `note_bank.bill_of` now reads τ²'s own `agent_cost`, `user_cost` and
`duration` per simulation, so the census answers what the bank cost, what an episode costs and how long one takes —
the number the window guard's arithmetic assumes and the number the next dispatch has to be planned from. A fact
that takes a throwaway script is a fact that gets estimated instead.

*The guard estimated from a fallback.* With no `--tasks` the runner resolves the domain's split, which holds **114**
retail tasks, while the guard's arithmetic assumed **forty**. That is the one direction a window guard must never be
wrong in, and it was mine. The guard now refuses against a per-domain ceiling before the install and re-checks
against the count the split actually lists, before the first paid call.

**The reading itself.** 85 failed attempts, every one of them with a verdict — the material R208 registers is not a
hope about τ²'s evaluator, it is 100% coverage of a measured population with a mean of 169 characters per verdict.
That is `P1` measured before the ablation was dispatched, which is why the ablation could be dispatched at all.

`pass^4 56.1%` is the control arm: the stock microglia agent on DeepSeek with no memory and no sidecar. It is not a
memory result and it is not comparable with the ladder's submissions line for line — they run frontier models — but
it is the first denominator this lane has, and every later arm is measured against it on the same 456 episodes.

### 8.80 The material ablation: paired by construction, and the `n/a` that keeps a zero out of a bar

`note_material_ablation.py` shows each failed attempt to the summariser twice — the attempt alone (R207's material)
and the attempt plus the verdict (R208's) — and measures the four registered predictions on the pair.

```
P1  the evaluator explained         every failure renders at least one line            ≥ 80%
P2  the verdict rescues             of what the attempt arm declined, how many it wrote ≥ 50%
P3  the note names its own check    a token only its own failure's verdict holds        ≥ 50%
P4  the block is cheap              added prompt characters, against the attempt's ceiling ≤ 667
```

Three decisions make it an experiment rather than a comparison of two runs:

- **Paired.** Same failures, same model, same ceiling, one call each side, `temperature=0`. Only the material moves,
  and it moves inside one process so no schedule can differ.
- **McNemar's exact test, not a difference of proportions.** In a paired binary outcome only the discordant pairs
  carry information: `rescued` (refused then written) against `lost` (written then refused). Under the null the two
  are equally likely, so the count is binomial with `p = 1/2` and the two-sided exact p-value is twice the smaller
  tail. A normal approximation would be the wrong instrument at the discordant counts a bank this size produces.
- **A zero denominator is `n/a`, never `0.0`.** P2 with nothing declined is a question the bank did not ask, and it
  fails rather than passes: a material cannot be credited for rescuing nothing. This is the same rule `N0b` was
  added for, one level down — R207's three false refutations were all a `None` compared as zero by `(value or 0.0)`.

**The job runs no simulator, so no window guard bounds it.** Instead the tool prices itself before the first call,
in the band it is actually billed in — `band_of` reads the card's peak windows and applies them on weekdays only,
because a hardcoded hour comparison is wrong in one direction on a weekend and over-bills in the other. `usd_of`
prices the plan from the card and names the row it used (`pricedAs`), so a model the card does not hold is billed
at `defaultModel` with its assumption attached. Above `--max-usd` the tool refuses and returns 2 — before the first
call, which is the only place a budget can be enforced. 170 calls over the whole bank is about two cents.

### 8.81 Three defects in one lane, and the order they had to be found in

The material ablation was dispatched three times against the same bank. The first two answered nothing, and the
reason is the round's substance: the lane's instruments were reporting three different things as if they were one.

| run | what changed | attempt arm | verdict arm | P2 | P3 | state |
|---|---|---|---|---|---|---|
| 45345191995 | as registered | 3 written / 82 refused | 1 / 84 | 0 of 82 rescued | 0.0% | REFUTED |
| 45347478669 | thinking disabled | **84 / 1** | **85 / 0** | 1 of 1 | 1.2% / 4.7% | P3 refuted |
| 45349096717 | the verdict's content | 83 / 2 | 85 / 0 | 2 of 2 (p 0.5) | **15.7% / 16.5%** | P3 refuted |

**Defect one — the call.** Every note call spent its whole 96-token budget before writing: `deepseek-flash` thinks
by default and bills the reasoning against `max_tokens`, and the note call was the one call in the driver that did
not pass the thinking body its own agent and simulator calls pass. The empty message was read as the model
declining. The tell was in the bill: 8,156 completion tokens over 85 paired calls is 96.0 a call, on an answer that
`NONE` would cost two tokens for. `notes.call_note_model` is now the only summariser call — one copy, thinking off,
with the provider's counters and `finish_reason` returned so a caller can tell a decision from a cut-off.

**Defect two — the state.** `sentence_of` answers `""` to both "declined" and "cut off", and `note_round` counted
both as `refused`. `truncated` is now its own state and its own counter, the census closes as
`written + refused + truncated == failed`, and the ablation refuses to grade a reading with one in it (**P0**, exit
2). A budget fact reported as a judgement is how three rounds went by without asking why a model refused 82 of 85
real failures that the evaluator had explained in writing.

**Defect three — the content.** With the call fixed the notes were written and P3 was 4.7%, so the next question
was whether P3 could see specificity at all on this bank. It could not: 77 of the 85 failures had an **empty
exclusive vocabulary**, which put P3's ceiling at 9.4% and made its 50% bar unreachable by construction. The cause
was a reader that wanted a string where τ² sends an object — `action_checks[].action` is `{"name", "arguments"}` —
so every failure rendered `ACTION not met` and nothing else, and the evaluator's `justification` field ("the agent
told the user there are 12 options, not 10") was dropped entirely. Rendering the action as `name(arguments)`,
quoting the justification, and emitting **failures before passes** inside the ceiling took the mean verdict from
169 to 439 characters and the empty-vocabulary population from 77 to 30 of 85. P3's ceiling is 64.7% now, so the
bar of 50% is a bar.

**What the third run measured.** The notes are written (98% and 100%), the verdict is quoted, and P4 costs 456
characters a failure against a ceiling of 667. P2 is satisfied trivially — with thinking off the attempt arm
declines 2 of 85, so there is nothing for the verdict to rescue, and McNemar's exact p is 0.5 on two discordant
pairs: a direction, not evidence, and reported as such. P3 is the live question: 16.5% of the verdict arm's notes
name a token only their own failure's verdict holds.

**The order matters and it was forced.** Each defect hid the next: the truncation made every note absent, so the
degenerate verdict had nothing to be degenerate *in*, and the degeneracy capped the measure that would have caught
the truncation's effect on quality. The instrument that broke the chain was the bill — added one round earlier for a
different reason, and the only part of the reading that says what a call spent rather than what it said.

### 8.82 What the verdict renders now

The verdict is the only place the requirement appears, so its content is the material. Four decisions:

- **an action is rendered by name and arguments.** `ACTION not met: exchange_delivered_order_items(order_id=#W2378156,
  item_ids=['4983901480'], …)` — the arguments are where a retail failure's entities appear in the evaluator's own
  words, and they are what a note can repeat;
- **the evaluator's justification is quoted** when it says something the detail does not, and never twice;
- **failures come before passes.** A block cut off at 600 characters that shows twelve `ACTION met` lines and loses
  the one `not met` is worse than no block: it tells the summariser the attempt was fine;
- **the head is the reward and the database verdict**, kept before either list, because they are what decide the
  episode rather than what explains it.

Measured on the bank with no model call: mean 439 characters, max 598 against the 600 ceiling, and 55 of 85
failures now carry at least one token no other failure's verdict carries.

### 8.83 The endpoint that could not move, and the rate that can

`pass^k` is "every one of the k attempts passed". A note is written only after a **failed** attempt and only
between rounds. Those two facts compose into a blind spot nobody had noticed when the next dispatch was costed:

> a task that ever receives a note has already failed attempt 0, so its `pass^k` is zero whatever the note says;
> a task that passes attempt 0 never has a note, so it evolves exactly as its control does.

The treatment's `pass^k` therefore equals the control's in expectation, for a perfect summariser and a useless one
alike. Four hundred episodes at ¥12.5 would have bought a null that is a property of the endpoint.

The mechanism lives one transition down, and the counterfactual was already paid for. R208's bank — 456 episodes,
no sidecar — restricted to the fifty tasks it failed, says: **of the 23 attempts that followed a failed attempt,
15 passed (65.2%) with nothing carried at all.** That is the number a note has to beat; every claim in the lane is
now stated against it rather than against zero.

Three consequences, and they are the shape of `eval/tools/rescue_rate.py`:

- **the estimand is conditional** — `P(pass at j+1 | fail at j)`, over pairs, so a task that never failed is not in
  the denominator and a rate is never computed over attempts that were not opportunities;
- **the baseline is a committed document** — `eval/manifests/note-bank-baseline.json` is the bank stripped to
  `task_id`, `trial`, `seed`, `reward`: 40 KB of the 32 MB, because a counterfactual that lives in a paid run
  should not have to be re-derived from a log nobody kept;
- **round 0 is the arm's own control** — no note exists before it, so its pass count samples the same process the
  bank sampled. That free check is what makes one arm defensible instead of two: the assumption is measured inside
  the run (27 of 50 either side) rather than asserted across two runs, and a disagreement of more than four tasks
  is `DRIFT` — a void comparison, not a wider interval.

The registered scale is 25 points: `RESCUED` needs `+25 pp` *and* an exact p below 0.05; `NO_LIFT` is only awarded
when the arm's Clopper-Pearson upper limit sits below baseline + 25, so an underpowered run cannot be reported as a
refutation; everything between is `INCONCLUSIVE`, which is a statement about 23 opportunities. The arm is fifty
tasks, two rounds, one arm — 100 episodes, **$0.44 ≈ ¥3.1** — a quarter of the folded price and able to exclude the
effect it registers.

### 8.84 The seed is a random effect, and a baseline from another run is a different world

R211's arm ran as designed — fifty tasks, two rounds, one arm, 100 episodes, $0.4820 — and the mechanism worked end
to end for the first time: **12 failures, 12 notes, 12 verdicts, 103 sidecar lookups, 13 task hits**. Every note
that was written was read.

The comparison was refused, by the gate that was built to refuse it. The treatment's attempt 0 passed **38 of 50**
where the bank passed **27 of 50** — same tasks, same release, same `max_steps`. The drift tolerance had been
described as "one standard error at fifty", and that description was wrong for a reason worth carrying:

- `run_split.py` derives round *i*'s seed as `base + i`, and **every task in that round gets the same seed**;
- so the fifty tasks in an attempt are not fifty independent draws of the process — they are one draw of a world,
  observed fifty times;
- the unit of replication is the attempt's seed, and there is one of them per arm.

Eleven tasks of movement between two seeds is therefore not a four-sigma event; it is the between-world variance
that a binomial standard error cannot see. The consequence is a rule about baselines, not about tolerances: **a
counterfactual has to be bought inside the same dispatch, at the same seeds.** That is common random numbers, and
it is what makes a difference attributable to the material rather than to the draw.

Two design consequences follow, and both are cheaper than the alternative:

- **the population moves to where the opportunities are.** Fifty tasks at two rounds yield 23 opportunities — the
  only thing a rescue rate buys — while the twenty-four tasks the bank failed twice of four yield 44 at four
  rounds, at 192 episodes instead of 400. The baseline moves with the population: 20 of 44 (45.5%), because harder
  tasks recover less, and a bar that stayed at 65.2% would be measuring the population rather than the note;
- **`--pooled` sums every consecutive pair.** On four rounds that is three transitions per task instead of one, and
  they are the same event: an attempt that follows a failure, with a note that has accumulated by round three. The
  reading prints `pooled` rather than `0->1`, so the claim is legible.

The instrument now reads either a document or a directory on each side (`--baseline-dir`), which is what lets one
dispatch be its own counterfactual. 63 self-check cases, 99% line and branch coverage.

### 8.85 What the paired arm found: a live mechanism and an effect below the registered scale

R212 ran both arms in one dispatch, at the same seeds, over the twenty-four tasks the bank failed at least twice:
192 episodes, **$1.0054 (¥7.2)**, 27–28 seconds an episode.

| arm | episodes | rescue (pooled) | attempt 0 | pass^4 |
|---|---|---|---|---|
| control | 96 | 13 / 34 (38.2%) | 8 / 19 | 5 / 24 |
| treatment | 96 | 12 / 30 (40.0%) | 9 / 19 | 2 / 24 |

- **the world was held.** Attempt 0 agreed to within one task (9 vs 8 of the nineteen the control failed), which is
  what the same-seed design is for; R211's cross-run gap of eleven tasks did not recur.
- **the mechanism was live.** 35 notes written, 35 verdicts shown, 99 sidecar lookups, 54 task hits — the note was
  served and found on every attempt that had one.
- **the note did not rescue.** +1.8 pp, exact p = 1.0, and the arm's upper limit (59.4%) sits below the registered
  bar (38.2% + 25 = 63.2%), so `NO_LIFT` at the registered scale.

The sensitivity is worth stating because it is not the reading: over all twenty-four tasks — including five the
control never failed and for which it therefore supplies no counterfactual — the arm is 16/35 (45.7%) against
13/34, **+7.5 pp with an upper limit of 63.4%**, which sits one fifth of a point above the bar and would grade
`INCONCLUSIVE`. So the honest summary is not "the note does nothing" but **"the note's effect is between +2 and +8
points, and 25 points is excluded on the registered population"**.

That is where the lane's price ceiling arrives, and it is an arithmetic fact rather than a judgement: detecting a
7.5-point difference at 80% power against a 38% baseline needs about **674 opportunities per arm**. An attempt
yields 0.37 opportunities (35 from 96 episodes), so the arm would cost ~1,800 episodes — **about ¥58, four and a
half times the fold that was cancelled for being expensive**. The behavioural question is therefore answered as far
as it can be bought: the sentence changes behaviour by less than the registered scale, and refining it further
cannot be measured at any price this lane would pay.

Three consequences:

- `serveBody: guidance` stays a registered experiment and stops being tuned. R212's refutation lands and its next
  step is EDV's verify-then-admit — a note validated against the verdict **before** it is served — which is
  measurable offline on the 85 stored failures for about ¥0.5;
- the population a share is taken over is now printed in every reading (`population`), because the same two arms
  give +1.8 pp on nineteen tasks and +7.5 pp on twenty-four, and a number without its population is a number with a
  choice hidden inside it;
- the drift line says `vs baseline` rather than `vs bank`: with both arms in one dispatch the baseline is the
  control, and a label that says otherwise invites the reader to compare across runs again.

### 8.86 A rate that nets two movements cannot say whether memory did nothing or cancelled itself

R212's reading was 12/30 against 13/34 and the honest word for it was `NO_LIFT`. Two facts it could not explain
sat beside it: the treatment's `pass^4` fell from 5/24 to 2/24, and its per-requirement transitions moved **43
breaks against the control's 37** while repairing 40 against 38. A pass/fail endpoint collapses all of that into
one number per episode, and a rescue rate collapses it into one number per attempt. Neither can see a material
that repairs a little and breaks a little.

Every attempt is scored on a fixed set of **requirements** — the database match, the named actions, the
assertions, the communicated facts. They are countable, stable across attempts of one task, and they move
independently, so they are the natural unit for the question the lane actually has:

| movement | meaning |
|---|---|
| **repair** | an unmet requirement the next attempt meets |
| **persist** | an unmet requirement that stays unmet |
| **break** | a **met** requirement the next attempt misses |

`break` is the harm and it had no name. `eval/tools/memory_debit.py` reads it from the documents a paid run
already wrote, with no model call, on 85 unmet and 332 met requirements per arm — 2.5× the observations the
rescue rate's thirty opportunities provide, and every one of them attributable to a named requirement.

**What R212 looks like at that resolution.** Control: 38/85 repaired (44.7%), 37/332 broken (11.1%), net +1.
Paraphrase: 40/83 repaired (48.2%), 43/334 broken (12.9%), **net −3**. The material repairs 3.5 points more and
breaks 1.7 points more; neither difference is resolved at this n (p = 0.76 and 0.55), and the net is negative. The
honest sentence is not "memory does nothing" but **"memory moves work around, and slightly against us"**.

Two derived readings make it actionable rather than merely negative:

- **the admission bar** is `breaks / (repairs + breaks)` = 51.8%, against a base repair rate of 48.2%. A gate that
  admits only the cases memory helps must find repairs at a rate above the break share, so the population as a
  whole is net-negative and a filter would have to beat it by 3.6 points to invert the sign. This is R34's bar
  (`b / (r + b)`) arriving on a second corpus — BIRD then, τ² retail now — and it says the same thing: a filter on
  this material has almost no headroom.
- **the naming association**: the notes name 41 of the 82 unmet requirements of the attempt they came from
  (50.0%), and a requirement that is named is repaired 22/41 (53.7%) against 17/41 (41.5%) when it is not. That
  association is not causal — a note may name the easy requirements — but it is the largest movement in this lane
  and it has a mechanical explanation: a summariser writing a sentence about a conversation can miss the one check
  that decides the episode.

The lexical test keeps two-letter tokens (`db`, `id`) rather than three: a threshold of three made the database
  requirement unnameable, and a requirement that cannot be named is one the association can never count — the
  refinement moved one requirement in 82 and is recorded rather than applied quietly.

**So the material is pointed at the wrong requirement half the time.** R208 added the verdict to the summariser's
prompt and the sentence improved; R212 shows it still misses half. The verdict already names 100% of the unmet
requirements, in the evaluator's words, at 447 characters — the length the paraphrase spent 96 tokens
approaching. `--note-source verdict` serves it as written, with no model call at all, and the three-arm dispatch
(control, paraphrase, verdict) is what measures whether the paraphrase was the harm.

Three design consequences:

- **the unit of a reading is a requirement, not an episode.** A rescue rate answers "did this attempt pass"; the
  debit answers "which requirement moved and in which direction", which is the question a product change can be
  aimed at;
- **a harm channel has to be named before it can be ablated.** `break` existed in every artefact this lane ever
  wrote and no reader counted it, which is why three rounds of nulls were read as "the material does nothing";
- **the material's cost is now a dispatch argument.** `--note-source model|verdict` makes the material a property
  of the run rather than of the driver, and the verdict arm is the cheaper of the two because it spends no tokens
  on a paraphrase.

### 8.87 Naming the requirement is not what repairs it, and the grid's noise is louder than the effect

R213 ran three arms in one world: no material, the paraphrase every previous arm served, and the evaluator's
verdict served as written. 288 episodes, **$1.5334**, 25.9 s an episode, 63 notes written and every one read (201
sidecar lookups, 93 key hits, 93 task hits).

| arm | pass^1 | rescue (registered population) | repaired | broken | net |
|---|---|---|---|---|---|
| control | 54.2% | 10/30 (33.3%) | 33/79 (41.8%) | 43/338 (12.7%) | −10 |
| paraphrase | 59.4% | 11/27 (40.7%) | 40/74 (54.1%) | 29/343 (8.5%) | **+11** |
| verdict | 57.3% | 11/31 (35.5%) | 38/83 (45.8%) | 31/334 (9.3%) | +7 |

**The verdict names everything and repairs less.** Its notes name 82 of 82 unmet requirements (100%), against the
paraphrase's 38 of 73 (52.1%) — the mechanical prediction held exactly. And it repaired **45.8% against the
paraphrase's 54.1%**, +4.0 pp over the control with an interval of [−11.1, +18.8] and p = 0.64. Naming a
requirement is not what repairs it. The association this lane measured in R212 — 53.7% repaired when named against
41.5% when not — was confounding, and the registered refutation for exactly this outcome now stands: the material
is inert whatever its selection, and the fix is not a different sentence.

Two smaller facts point the same way. The verdict's break rate (9.3%) is *above* the paraphrase's (8.5%), so a
block that lists what already passed does not prevent breaks. And both materials sit below the control's break
rate (12.7%), which is the opposite of R212's reading.

**That reversal is the more important result.** In R212 the control's net was +1 and the paraphrase's −3; in R213
the control's is −10 and the paraphrase's +11. Same tasks, same code, same driver; the only difference is the seed
base. The requirement-level net therefore moves by more than ten checks between two worlds — larger than every
effect this lane has been trying to resolve. And the mechanism is visible in the same run's drift check: at
**attempt 0, where no arm has a note and every arm sends the same prompt at the same seed**, the verdict arm passed
9 of the 20 tasks the control failed, against the control's 13. Four tasks, 20 points, with nothing different
between the arms but the provider's own sampling.

So the noise floor of a 24-task, four-round grid is about 20 points, and every design in this lane has been
measuring a 5-to-15-point effect through it:

- **a null here is not evidence about the material.** Three dispatches produced three different stories from
  overlapping arms, and the honest summary of the lane's behavioural work is "no effect larger than the grid's own
  variance has been demonstrated, positive or negative";
- **the drift tolerance of four tasks is itself at the noise floor**, which is why it has fired once and passed
  twice on the same code;
- **only an effect above roughly 15 points is detectable at this n.** The published memory result on this
  benchmark is +15.6 to +23.3 points, which is exactly the size that clears it; the +2.0 points its own ablation
  attributes to a skill library is below it, and the authors say the interval includes zero.

The consequence for design is not "buy more power on this population" but "measure where the noise is smaller".
The bank already holds 456 episodes over 114 tasks at four trials; a 114-task arm has a floor near 9 points, and a
one-attempt-per-task paired reading there costs 114 episodes — **$0.60** — which is the cheapest powered design
this lane has ever had.

### 8.88 The unit of memory is state, and a tick has to be earned by a receipt

Section 8.87 ends with a measurement rather than a conclusion: three dispatches served a sentence about a
failure, the sentence was made cheaper and then made exact, and none of it moved the pass rate beyond the
grid's own variance. What that leaves open is not "which sentence" but "why a sentence at all".

The published ablation of the system that holds the SOTA on this benchmark answers the question with a price
list (Recuris, arXiv 2608.24876, ablation on τ²-retail): **experiential skills alone +2.0 points with an
interval that includes zero; verified working state alone +23.9**. The channel this repository has been
measuring for four rounds is the +2.0 one. The +23.9 one had never been built here.

`eval/tools/goal_board.py` is that channel, and it is a parser rather than a model call for the reason the
verdict arm was a parser: the request is in front of the agent on the first turn and the receipts are in front
of it on every turn, so neither has to be paraphrased to be useful. Three readings come out of the same
messages:

| reading | source | cost |
|---|---|---|
| **asks** — a family (exchange, return, cancel, modify, address, payment, transfer) and the words naming the object | the user's messages | 0 |
| **receipts** — state-changing calls that succeeded, with the product names of the items they touched | the agent's tool calls and the `item_id → name` pairs its own reads returned | 0 |
| **settled** — an ask and a receipt of its family whose touched name the ask names | both | 0 |

The design decision worth recording is the **refusal**. An ask is never ticked because something of the same
kind happened. Two exchanges in one order, one performed, is the shape this benchmark fails on, and a board
that ticked both would remove the agent's reason to look — the harm channel R213 measured at 8.5% of met
requirements. So containment is required, in either direction, because a user says "the keyboard" about a
Mechanical Keyboard; a receipt whose product the episode never named is reported on its own line as
*unattributed* rather than credited to the nearest open ask; and an ask that names no object ("cancel the
order") is settled by the first receipt of its family and by nothing else. The board says what it does not
know instead of guessing, which is the difference between a state channel and a hint.

**Recomputed, not held.** A note is written once, after a failure, and read at the next attempt; a board is a
function of the messages the episode already carries, so the board at turn nine knows what turn nine's
receipts proved. `MicrogliaAgent.board_for` therefore re-renders on every turn — no memo — and the previous
turn's board is removed by the same test that removes a repeated pack (R137), extended to a second tag so the
store's pack and the board cannot be confused. The cost is bounded in the parser (720 characters, eight asks)
rather than in the prompt, because a state channel that costs a fifth of the episode budget has to clear a
higher bar than one that is free.

Two properties of the corpus are stated rather than hidden. The board reads what the user **said**, not what
the script meant — task 5 asks for an exchange and then changes its mind and asks for a return, and a board
listing both is faithful and wrong. And the census that licenses the parser (79.6% of the evaluator's required
objects, 84.4% of required families, 41.4% precision, 3.8 asks a task) runs over `reason_for_call`, the text
the simulator was given, while the run reads the simulator's paraphrase. The run-time readings — how often the
board rendered, how many asks it listed, how many a receipt settled — are the ones the artefact quotes.

The grid moves with the channel. A 114-task one-attempt arm has a floor near 9 points against the 24-task
grid's 20, and it is *cheaper*: 228 episodes at the bank's $0.0044 is ≈ $1.0, and the board itself adds no
model call at all.

### 8.89 What the state channel measured: −5.3 points, and the cache explains the bill

R214 ran the board over the whole population: 114 tasks, one attempt, two arms in one seed world, 228 episodes,
$1.4261.

| arm | pass^1 | bill / episode | cache hit rate |
|---|---|---|---|
| control | **98/114 (86.0%)** | $0.0045 | 90.4% |
| board | 92/114 (80.7%) | $0.0080 | 75.1% |

Paired by task: **−5.3 pp** [−15.0, +4.5], McNemar p = 0.2632, with 13 tasks broken against 7 moved. The board
was served (1,155 renders, an ask listed in 113 of 114 episodes) and it attributed as designed (84 of the 106
episodes that changed something ended with a receipt-ticked line, 79.2%). It was not inert; it was wrong.

**Two causes, and neither of them is the idea.**

*The price.* The board is 23 tokens a turn, +0.2% of a 4,728-token prompt, and it raised the bill 67%. An injected
block lives in the system message, the system message is the front of the prompt, and a prefix cache is a function
of the longest unchanged prefix: rewriting the block every turn shortens that prefix to nothing, so every request
is billed at the miss rate. The provider's own `prompt_cache_hit_tokens` fell 15.3 points. **The cost of a
material is not its size; it is how often it moves**, and this repository has recorded the size on every artefact
since R136 and the movement on none of them.

*The content.* The list grew to **10.6 asks** an episode and closed **1.58** of them. The census that licensed the
parser predicted 3.8, because it read one message; the run reads eleven, and a simulated user's clarifications
("yes, the blue one") are sentences that name an object after a verb. A supply rule of "everything the user has
said" produces a to-do list that grows monotonically, and a list that grows and does not close is not a memory.

**What survives.** The attribution rule — a line is ticked only when a receipt of the same family names the
product the ask names — worked at 79.2% of changing episodes and never over-credited a settled ask in the reading.
The channel is therefore open in one configuration this round did not test: state written by the **write path**
and emitted **only when it changes**, which is both the cheaper design and the one the published +23.9 describes
(a checker, not a renderer). The lesson channel stays closed by three measurements; the state channel is closed
only in its per-turn form.

For the product this is a decision rather than an experiment: **no per-turn context block ships.** The serve
profile's five fields are unchanged, and the sixth — the state channel — is now a measured `off` rather than an
unexamined absence.

### 8.90 The contract: a block that can only move when a receipt moves it

R214's board was a **renderer**: it read the transcript every turn and printed what it found, so its text changed
whenever the *conversation* changed — which is every turn. R215 makes it a **checker**: the asks are the ones the
*request* states, read from the first user turn and fixed before the first call, and the block can therefore change
only when a successful state-changing call changes it.

That single rule is both halves of R214's failure. The list stops growing (10.6 asks against 1.58), and because it
stops growing the block stops moving, so the prefix the provider already cached survives the turn.

**Where the contract comes from.** `request_of(messages)` is the first non-empty user message.
`board_of(messages, scope='request')` parses it once, on every turn, from the same messages the episode carries —
nothing is memoised, because memoising a contract would make it a note again. `scope='conversation'` keeps R214's
reading so the difference between the two is a subtraction over one transcript rather than an argument about one.

**Why the later turns are not read.** In τ² the first user turn is the request and every later turn is the simulator
answering a question the agent asked — "yes, the blue one", "no, only the lamp", "I'd rather have a refund". Those
sentences name objects and follow verbs, so a parser that read them listed **10.6** asks an episode against the
**1.58** the request states. A board of eleven lines with one tick is not a working memory; it is the transcript
with square brackets.

The rule has a cost and it is stated rather than hidden: a user who says "actually, also return the desk lamp" on
turn four is not on the board. That is the conservative side of the trade the measurement forces — R214's harm was
*over*-listing, and a board that under-lists leaves the conversation in front of the agent, which is where the ask
still is.

**Two refusals, not one.** A receipt that settles nothing is now classified:

| line | what it means | whose fault |
|---|---|---|
| `Not asked for by the request` | a successful call of a family the contract never stated | the agent's — this is the failure τ² charges for |
| `Not attributed to any ask` | a successful call of an asked family whose object the board could not name | the board's — an address change carries no item id |

R214 printed both under one line, and a reader who could not tell a limit from a mistake would read one as the
other. A **failed** call now appears on neither: it changed no state, and a list of state is not a list of attempts.

**The cadence is counted.** The agent holds the last block it served and counts the turns whose block differed from
it (`changes`) and the turns that re-served a byte-identical block (`stable`). `changes / renders` is the share of
turns that can re-bill the prefix, which is the number R214 could only read from the provider's bill after the
fact — and it is the number the workflow now refuses to spend money without.

**One repair inside the parser.** The negation rule read "don't return" and let "I don't want to return" through as
a live ask. It now allows three words between the negation and the cue, and refuses the correlative ("not only
return it, but exchange it") and the nominal ("if the agent doesn't allow **the** exchange"), neither of which
refuses anything. On the census the repair moves recall by nothing (176 of 226 objects either way) and noise by
three (238 → 235); on task 107 it is the difference between listing a required exchange and dropping it.

### 8.91 What the contract measured: the harm is gone, the lift is not there, and attribution is the wall

Run `45511205369`, 114 tasks, one attempt, two arms in one seed world, 228 episodes, $1.1996.

| arm | pass^1 | bill / episode | cache hit rate |
|---|---|---|---|
| control | **95/114 (83.3%)** | $0.00444 | 90.4% |
| contract | **100/114 (87.7%)** | $0.00608 | 84.0% |

Paired by task: **+4.4 pp** [−4.9, +13.6], McNemar p = 0.4049, 14 tasks turned over against 9 that broke. R214's
−5.3 is gone and the ten-point bar is not met. The control itself moved 98 → 95 across two dispatches on the same
grid and the same seed: three tasks, which is the drift the lane's own check predicted, and the reason both rounds
re-run the control rather than reusing the previous one.

**The mechanism held on three of four bars.**

| reading | bar | value |
|---|---|---|
| turns whose block changed | ≤ 33% | **23.9%** (247 of 1,034) |
| mean block | ≤ 500 chars | **150.5** |
| mean open asks a turn | ≤ 3.0 | **2.05** |
| cache hit rate against the control | ≤ 3 points | **−6.5 points** |

Changing the supply rule took the list from 10.6 asks a turn to **1.96** and the change rate from essentially every
turn to a quarter of them; the bill premium fell from +77% to **+37%**. The 3-point cache bar was missed, and the
arithmetic says the bar was wrong rather than the arm: 247 changes × 4,756 tokens = 1.17 M tokens of re-bought
prefix, **114 of those changes are first turns**, and on a nine-turn episode the cold start alone costs about six
points. *No block that shows state can be cache-neutral at the front of the prompt.* The remaining lever is
placement, not cadence.

**Attribution collapsed, and that is the round's finding.**

| reading | R214 | R215 |
|---|---|---|
| asks at the last turn, mean | 10.6 | **1.96** |
| ticked, mean | 1.58 | **0.45** |
| episodes ending with a tick | 79.2% | **32.7%** |
| writes credited to an ask | 125 of 187 | **52 of 191** |

A contract built from the simulator's first message looks like `return everything two`, `return everything related`,
`return ['cancel', 'bunch', 'recent', 'basically', 'anything', 'related']` — **set phrases**, while the receipt that
answers them is `return_delivered_order_items` on four named products. `settles()` requires containment between the
ask's words and a product name, so a set ask is **unsettable by construction**. R214's board ticked such receipts
only because a ten-line list eventually contained a product name from a later clarification: the transcript reader
did not attribute better, it had more chances to.

**What survives, and what changes.** The tick rule, the refusal to over-credit, and the two-refusal split are
unchanged. What the round adds to the design is that **a set ask needs the family rule that a wordless ask already
has**, and that **the block belongs at the tail**: appended when it changes instead of rewritten in the system
message, so its cost is its own length rather than the prefix it sits on. Both are the next round's registration.

For the product this is still an `off`: +4.4 points with an interval that includes zero is not a default, and the
arm costs 37% more. The serve profile's five fields are unchanged.

### 8.92 The replay: a parser change priced before it is paid for

R215 registered a set rule as its repair and was wrong about the bulk. The way that was found cost nothing, and the
instrument is worth more than the finding:

```bash
python3 eval/tools/goal_board.py --replay eval/results/working-memory/board.json
```

A result document carries every message the episode exchanged, so a parser can be run over an arm that already ran.
`replay()` re-parses each episode, recomputes the board at its last turn, and reports the same readings the arm
reports — ticks, settlements, loose ticks, absorptions, refusals — per episode rather than per turn. Over R215's
107 writing episodes it produced the round's actual diagnosis:

| cause | episodes | example |
|---|---|---|
| a call of a family the contract never stated | 25 | the contract says *exchange*, the agent *returned* |
| an ask one word short of the product it names | 28 | `specifically boots ordered` against **Hiking Boots** |
| a contract sealed on a greeting that carried no ask | 14 | `""` against a `modify_pending_order_items` |
| a set ask | **2** | `return everything related` |

The registered rule was worth two settlements. Three other defects were worth the rest, and no amount of
re-registering would have found them, because the counter that would have said so — how many settlements came from
which rule — did not exist. It does now (`loose`), and the replay is the first thing an arm should be measured with.

**The four repairs.** `grade_of` gives a settlement one of two *name* grades — the module has four, the other two
being the identifier grades R238 and R241 added (8.113, 8.117): **containment** (one word set inside the
other, the strict grade and the only one R214/R215 ever used) and **overlap** (at least one shared content word and
at least half of the shorter side). The second grade exists because 28 of the round's refusals were one word short:
`watch received` against **Smart Watch**, `gaming related purchased` against **Gaming Mouse**. It is deliberately
weaker than containment, so every settlement of that grade is counted and the count travels into the artefact.

The contract now seals at the **first user turn that yields an ask**, not at the first user turn. It is the same
message in most episodes and not in 14 of them, where the request opens "hi, I need help with a couple of orders" and
states its asks in the next sentence; a contract sealed on the greeting is empty, and an empty contract calls every
change the episode makes *unrequested* — the board's most damning line, printed at an agent doing what it was told.
The growth defect is not re-opened, and the distinction is R215's whole finding: a rule that stops at the first
productive turn takes one message, and R214's rule took twenty-five.

The family rule now covers asks **with words**, guarded by the catalogue: an ask that names no product the episode
has read, in an episode that has read at least one, is settled by the first successful call of its family. That is
what reaches the account families — address, payment, transfer — whose receipts carry no item id at all and for
which a name match is meaningless. A wordless ask needs no catalogue, because there is nothing to look for; and an
ask that names a product, at either grade, is never settled by family.

**Measured, before the dispatch**: 37.4% of R215's writing episodes ended with a tick under R215's parser, **69.2%**
under this one, with `unattributed` falling from 62 to 18 and 7 of the 104 settlements at the loose grade. That is
a prediction about the live arm, not a result; the arm's own artefact replaces it.

### 8.93 The tail placement: the price of a block is its address

A block written into the system message sits in front of every token the episode will ever send, so a change
re-buys the whole prompt at the miss rate. R215's arithmetic, from its own counters: 247 changes × 4,756 prompt
tokens = 1.17 M tokens of re-bought prefix, against a control that buys 860 k uncached in total — and **114 of those
247 changes were first turns**, which no per-turn block can avoid. The arm cost 37% more for a 200-character list.

`serve_tail` moves the block behind the conversation: appended to `state.messages` after the turn it belongs to, and
**left exactly where it was written** when a receipt does not move it.

| what happens | where it sits | what it costs |
|---|---|---|
| a turn whose block is unchanged | last turn's block, untouched | nothing — the prefix is intact |
| a turn whose block changed | the old copy is removed, the new one appended | the messages that came after the old position |
| a turn with nothing to say | the old copy is removed | nothing |

Two properties hold the shape. **One copy**: a state carrying two blocks is a state that accumulated, which is what
R137 repaired for the front placement and what a naive append would reintroduce under a different tag. **Written
only on change**: an unchanged turn returns the state it was given, object-identical, which is what makes the cost
zero rather than small.

The placement is the first change in this lane that puts a message of its own into the conversation rather than the
system block, so the workflow makes **one call** with a system turn after the user's before it spends on the grid,
and the round is registered as three arms — control, `front` (the same parser, R215's placement), `tail` — so that
`front − control` prices the parser and `tail − front` prices the address. A two-arm grid would have reported their
sum, and the sum is the number nobody can act on.

### 8.94 What the three-arm dispatch measured: the parser is worth +7.9 pp, and the placement is unmeasured

Run `45546028726`, 342 episodes, **$1.2739**. Two arms of three returned.

| arm | pass^1 | bill / episode | cache | block | changes |
|---|---|---|---|---|---|
| control | **90/114 (78.9%)** | $0.00442 | 90.5% | — | — |
| front | **99/114 (86.8%)** | $0.00604 (+37%) | 84.0% | 148.2 | 258 |
| tail | 10/114 (8.8%) | $0.00071 | 91.6% | 142.2 | 798 |

**`front − control` = +7.9 pp** [−2.0, +17.6], McNemar p = 0.0784, 15 tasks moved against 6 that broke. That contrast
holds the placement fixed and varies only the parser, so it is the four repairs' own contribution: the overlap grade,
the sealed contract, the family rule, the absorbing set. `NO_LIFT` by the registered rule, and the largest movement
this lane has measured.

**Attribution cleared its bar in the live arm.** Replaying the front artefact: **83 of 110** writing episodes ended
with a ticked ask (**75.5%**, bar 60%), 120 of 284 asks settled with 6 at the loose grade, `unattributed` down from
62 to **14**. The offline prediction over R215's transcripts was 69.2%; the live arm is higher, and the direction is
the one that matters: a board that shows a tick gives the agent a line to finish.

**The tail arm never ran, and the reason is a protocol rule.** Every episode raised `An assistant message with
'tool_calls' must be followed by tool messages responding to each 'tool_call_id'`: `serve_tail` appended the block at
the end of `state.messages`, which on the turn a call is made puts a system message between the call and the results
about to arrive. `tail_index` now computes the position — before the last assistant message carrying calls when its
results do not yet answer every call — and the case that pins it fails on the old code. **94 of 114 episodes carried
no messages**, and the mechanism gate passed that arm anyway: its bill was 16% of the control's because nothing ran.
A cost ceiling is satisfied by an arm that stopped early, so the gate now requires liveness first and a cost **band**.

**The control is drifting and the treated arm is not.** 86.0% (R214) → 83.3% (R215) → **78.9%** (R216) for the control
on the same 114 tasks at seed 400, against 87.7% → 86.8% for the treated arm. Seven tasks against one. Whether that
is sampling noise (~2 sd) or a provider change the board's material buffers, the rule it settles is the one this lane
has applied since R211: **only a within-dispatch contrast may be quoted**, which is why the re-dispatch re-runs all
three arms rather than reusing a control from two hours earlier.

### 8.95 A claim carries three things: the metric, the domain, and the number of attempts

`eval/tools/submission.py` turns a dispatch into a row a leaderboard would accept, and writing it found that the
table this project has been quoting about its own position was wrong in three ways at once. None of them was a typo;
each was a cell compared without the two facts that give a cell its meaning.

The board is τ²-bench 1.x text, read 2026-11-25 at commit `768f3d8f` and pinned as
`eval/manifests/tau2-board-1x-2026-11-25.json` — 46 submissions, of which **25 state a retail cell, 5 state a price,
and 16 state a `pass^4`**. What that snapshot says:

| the claim this lane made | what the board's own files say |
|---|---|
| "the SOTA row is 87.9% on τ²-retail" | 87.91 is the **mean over retail, airline and telecom** of Qwen3.5-397B. Its retail cell is **84.43** |
| "Claude Opus 4.5 (alone) 85.3%" | 85.3 is **Gemini 3.0 Pro's** retail cell. Opus 4.5's is **79.61** |
| "86.0% against 87.9%, a 1.9-point gap" | our 86.0 is `pass^1` at **one** attempt; most board rows state `pass^4` over four |

The tool exists so the fourth row of that table cannot be written again. Three operations, one rule:

```bash
# a dispatch becomes a row: pass^1..pass^4 computed from the grid, the bill averaged per trajectory
python3 eval/tools/submission.py --emit --arm results/front.json --harness replace \
  --injects "a state block behind the conversation" --model deepseek-flash \
  --model-organization DeepSeek --tau2-version 1.0.1 --date 2026-11-25 --out submission.json
# the row is checked against the schema the board publishes, plus the prose rules a schema cannot express
python3 eval/tools/submission.py --check submission.json
# the row is placed among the board's rows, or the placement is refused
python3 eval/tools/submission.py --position submission.json --metric pass_4 --domain retail
```

**`--position` is the part that changes behaviour.** It refuses to place a row on a metric the artefact does not
state, and says why: `our artefact states no pass_4 for retail: the metric needs 4 attempt(s) per task and the run
was made with fewer`. A `pass^1` at one attempt has no `pass^4`; the previous table did not refuse, it subtracted.

**The scaffold is the other refusal.** The board's standard entry is a general-purpose model through the stock
agent; adding a planner, router, custom tool or modified control flow is `custom`. This project replaces the
scaffold outright — the block is a system message the stock agent never writes — so `--harness replace` forces
`submission_type: "custom"`, requires notes and references, and declares `modified_prompts: true`. A row that
claimed `standard` would be a row claiming a mechanism it did not run.

What the two readings say, on the same 114 tasks and one dispatch:

| reading | value | note |
|---|---|---|
| retail `pass^1`, board at the front | **86.84%** | rank **1 of 26** by point estimate, ahead of Claude Sonnet 4.5 (86.20) |
| its resolution | ±3.2 pp | at n=114 one attempt, so "first" means "indistinguishable from the top three" |
| retail `pass^4` | **not measured** | one attempt cannot be squared; 16 board rows state it, the top is 61.40 |
| cost per conversation | **$0.006043** | the priced rows run $0.0482–$0.3870; one states $0.0000 for self-hosted weights |

So the honest sentence is narrower than the one it replaces and stronger than the one before it: **on the column the
board states most often, this project is at the top by point estimate with a resolution of three points, at an eighth
of the cheapest published price and a sixty-fourth of the most expensive — and the column that measures reliability
has never been run.** That last clause is R218's paid half: four trials, two arms, 912 episodes, ≈ $4.75.
### 8.96 A rank names its population, and the probe prices the placement the product ships

`§8.95` closed the gap between a table this project wrote by hand and the cells a leaderboard actually publishes. It
left two gaps open, and both were structural rather than clerical.

**The population.** The snapshot `§8.95` read holds 46 submissions at commit `768f3d8f`. The leaderboard at tag
`v2.0.0` holds **72** — and the repository's default branch no longer carries `web/leaderboard` at all, so the tag is
the largest set still readable. Reading those 72 files as data says three things the 46-row table could not:

| axis | what the 72 rows say |
|---|---|
| how many state a retail `pass^1` | **48**, of which 21 are voice submissions and 26 declare no modality |
| the benchmark version | nine distinct spellings — `1.0.1` (14 retail rows), `1.0.0` (12), `0.1.3` (10), `v0.1.3` (4), `original tau-bench` (3), `v2.0` (2), a bare commit sha twice, and one row that states none |
| the submission type | 8 of the retail rows are `custom`; the other 40 are a stock model through the benchmark's own scaffold |

A rank is therefore a statement about four things at once — metric, domain, benchmark version, modality — and a
number missing any of them is a number that will be compared to the wrong row. `submission.py` grew the axes:

- `--board 1x|2x` names the snapshot, and every placement prints `population: … N of M row(s); dropped … by version,
  … by modality` before the table, because "8 rows" and "8 of 72" are different claims and only one is checkable.
- `--version 1.0.1` scopes to the rows measured on the same tasks, and `--text-only` drops the voice rows. Both
  count what they dropped rather than shrinking the denominator quietly.
- `--position` **refuses** (`wrong-version`) when the artefact's own `methodology.tau2_bench_version` disagrees with
  the scope. A `pass^1` measured on 1.0.1 placed against 0.1.3 rows is not a placement; it is the same defect as a
  three-domain mean in a retail column, one level down.
- `--ingest` folds a raw directory read into a snapshot, so the 72-row manifest is produced by the tool rather than
  by a script beside it, and `modality`/`version` are preserved as the submitter declared them — absent stays absent,
  and the scope counts the undeclared rows instead of filling them in.

The same number, at three scopes, from the tool's own census: **6th of 49** over every retail row, **2nd of 9** among
the text rows measured on 1.0.1, **3rd of 9** among custom submissions. The first is the weakest claim and the
easiest to quote; the second is the one that compares like with like.

**The placement.** `packages/microglia/src/memory/serving.ts` exports the configuration the evaluation measured as best,
and its `placement` is `tail` — the block behind the conversation. The probe in `packages/microglia/src/eval/cache-placement.ts`
priced four shapes and `tail` was not among them, which meant the product's shipped position was the one position no
committed reading had measured. Adding the case is not enough, because the shape is not a fixed index:

- **a tail block's position is a function of when it was written.** The arm appends the block once and *holds* it, so
  later turns are appended after it. `writtenOnCall` is the axis: the block sits where it stood on that call, the
  calls before it carry none, and the first call degenerates to the second-system shape — a fact about prefixes,
  asserted in the suite rather than special-cased away.
- **a placement's price is the price of a change.** Held still, every shape's steady state is the control's plus one
  write; that is why the confirmed placement is **4%** cheaper and not 37%. `revision` changes the block's body from a
  named call, and `movePrice(ledger, call)` reads that call's uncached tokens against the shape's own steady median.
  Signed on purpose: a call that hit the cache harder than the median reads negative, and clamping it would make
  every shape look as if a move cost at least nothing.

Both axes default to the probe's previous behaviour — a write on the first call, no revision — so every committed
reading stays reproducible from the same file, and the five shapes keep their per-shape seed because `tail` is
appended to `PACK_PLACEMENTS` rather than inserted.

**Why this is architecture and not plumbing.** A recommendation that outruns its measurement is the failure mode this
project keeps finding: three copies of a configuration in `§248.8`, a three-domain mean in a retail column in
`§8.95`, a placement named in a product default that no probe built. Each was fixed by making the two sides share
one artefact and one test, and the test is deliberately mechanical — change `placement` in the manifest and exactly
one test fails on each side; change a shape in the probe and the arm that serves it stops matching.

### 8.97 Two arms of the same code: the check that decides whether any other number is real

`§8.96` priced the placement the product ships and named the population every rank is about. Both were repairs to
the *claim*. This is a repair to the **instrument**, and it arrived from a number nobody could explain away.

R218b ran its two arms thirty-five minutes apart. By the end of that afternoon the same treated arm had read
**86.84%**, **81.60%** and **78.07%** while the control arm read **78.95%** and then **84.21%** — a swap of the
ranking with no change of material. So every delta this lane has quoted from a single dispatch carries an unmeasured
confound: the order the arms ran in. The cheapest test of it is not another treatment arm. It is **two arms of
identical code, interleaved**, whose registered delta is zero.

**The schedule is the experiment.** Block 0 on `control-a`, block 0 on `control-b`, then block 1 — eight tasks a
block, thirty invocations over 114 tasks. What that buys is a gap of a couple of minutes between the two readings of
a task rather than half an hour, and the gap is measured per block and reported rather than asserted.

**One process per (block, arm), and the reason is the refutation.** The obvious implementation alternates arms inside
one `run_tasks` call, and it cannot answer the question: two arms in one interpreter share the provider client and
the `litellm` callback that counts this lane's tokens, so their bills and their latencies are one object's. The
preregistration says it plainly — *a delta of exactly zero on every task would say the two arms shared a process* —
so each invocation is a child process, and the interleave is over time rather than over memory.

**The verdict is six states, and their order is the argument:**

| state | what it says |
|---|---|
| `UNPAIRED` | the arms do not cover the same tasks; nothing is paired |
| `SHARED_PROCESS` | the arms disagree on no task — the suspicious case, not the reassuring one |
| `GRID_ORDERED` | the delta is above the bar: the order is inside every contrast this grid has measured |
| `ORDER_ASYMMETRIC` | one arm moved more tasks than the other by more than two: the second reading inherited something |
| `BILL_DRIFT` | the bills per episode are more than 10% apart: the two halves did not run under one provider |
| `PLACEBO_HELD` | every endpoint held, which is what makes the grid's other contrasts readable |

One endpoint needs no branch, and the arithmetic is the reason to say so rather than a style: with `moved` and
`broke` within two tasks of each other, the exact McNemar p is at least 0.5 (the tightest such split, 2 against 0,
is p = 0.5), so the registered `p > 0.05` bar is **implied** by the symmetry bar. The p is still printed beside it.

**And the arm's material is not in its own transcript.** The second instrument asks a question no arm-level mean can:
inside one task, did the attempts that received *more* material pass more often? It reads the dose from the
episode's messages, and its first answer on R218b's own documents was `NO_DOSE` for **both** arms — including the
treated one whose log counts 4,341 renders at 146.3 characters a render. A front-placement block goes into
`state.system_messages`, which is composed into the request, and τ² saves the conversation: `grep -c
microglia-board` over 32 MB of a treated document is **0**.

Reconstructing the block from each turn's prefix was tried and is documented rather than shipped, because the number
it produces is plausible and wrong: 7,813 turn boundaries against the arm's 4,341 renders, 121.0 characters a
boundary against 146.3 a render, and an ordering dominated by **turn count** — the same variable that makes a retail
episode fail. A within-task sign test on it would have reported "more material, fewer passes" and it would have been
a finding about episode length. The repair is a recording rather than an analysis: the arm writes one line an
episode, where the dose is known, and the next arm can be read per episode instead of per arm.

**What it measured, and the number that changed the plan.** Two identical arms over 114 retail tasks, 71 seconds
apart: **80.70%** against **83.33%**, δ = +2.63 pp, McNemar p = 0.711, bills within 3%. The delta is inside the bar and
the direction is not significant — and **29 of the 114 tasks still flipped**. R218b's arms were 35 minutes apart with
22% turnover; this one is 71 seconds apart with 25.4%. Thirty times less time, the same noise, so the 8.8-point
afternoon was never a time confound: it is the model and the user simulator sampling differently from one seed world.

That converts into the quantity every reading now prints: at a 25.4% discordance rate, **114 tasks resolve 13.2 pp at
80% power** and would need **799 tasks** for five points. τ²'s four domains hold about 300, which resolves ~8 pp. The
consequence is a rule rather than a preference — **an effect below ten points is not measurable on this benchmark**,
and a contrast must be quoted with the smallest effect its grid could have seen.

**Why this is architecture.** A project that reports deltas has three layers of possible defect — the treatment, the
grid, and the reading — and only the first is usually checked. An interleave that must read zero is the cheapest
possible test of the second, and a dose reader that must answer `NO_DOSE` on an arm it cannot see is the cheapest
test of the third. Both are gates on their own invariants and both print their prediction as a finding, so a
refutation is recorded rather than rerun away: a red build for a refuted prediction teaches an operator to rerun
until the grid is green, which is the opposite of what a placebo is for.

### 8.98 The block was accusing: an admission rule, from a measurement of its own lines

`§8.97` established the grid's resolution and, with it, a rule the rest of the plan now obeys: an effect below ten
points is not measurable at 114 tasks. That rule retired two planned rounds and promoted a third, because R216's split
had produced an effect that is not a mean. The state board **rescued 15 of the 24 tasks no-memory cannot do and broke
6 of the 90 it already does** — and a count in one stratum is resolvable where a five-point mean is not.

The question the split left open was *why* a block that only states what the request asked could damage a trajectory
that was already fine. The answer is that the block was not only stating: two of its lines are judgments.

| line | what it claims | whose claim it is |
|---|---|---|
| `[x] return: lamp` | a receipt named this ask | the evaluator's — a tool succeeded |
| `[ ] exchange: keyboard` | no receipt has named it yet | the reader's — the conversation shows the same thing |
| `Not asked for by the request: 1 call(s)` | the agent changed state nobody asked for | **the parser's** |
| `Not attributed to any ask: 1 call(s)` | the parser could not name what a call touched | **the parser's** |

The last two are the only lines that assert something about the *request* rather than about what happened, and the
assertion is only as good as a closed cue list. `goal_board.py --accusations` prices them against the evaluator's own
`evaluation_criteria.actions`, which the block never reads, over an artefact the lane has already paid for:

| reading, R218b's front arm (456 episodes, 1,965 entries, 107 tasks with criteria) | value |
|---|---|
| entries naming a family the task **requires** a write in | **1,808 / 1,965 = 92.0%** |
| the same over each episode's last block only | 239 / 277 = 86.3% |
| episodes carrying at least one such entry | 178 of 456 |
| `unattributed` entries that are false | 461 / 470 = **98.1%** |
| `unrequested` entries that are false | 1,347 / 1,517 = 88.8% |

Nine tenths of the block's refusals tell the agent it did something nobody asked for on a task where somebody did. The
line whose whole purpose is honesty about the parser's blind spot is wrong about the task 98 times in 100 — because
"the parser could not name it" and "nobody asked for it" are different facts, and only the first is true.

**The rule.** The block admits **state** and refuses to admit **judgment**. One switch at the renderer
(`render(board, state_only=True)`), one variable in the environment (the same one that carries the placement, so two
switches cannot disagree and produce a third treatment nobody registered), and one field in the phase census
(`board.admission`) so a reading can tell a null from a wiring defect.

What it does not do is improve the parser. A cue list that grows with the corpus is a parser fitted to the corpus, and
the honest reading of a zero-recall ask is silence rather than an accusation. **A block that cannot name what the
request asked is entitled to say nothing about it**, which is also why the rule removes the two lines instead of
annotating them.

**Why the count is the right bar.** The harm lands on trajectories the no-memory arm already solves, so the quantity
is a paired count over one stratum — 6 to at most 1 out of 90 — and a paired exact test reads a 5-in-90 move at
p < 0.05. The rescue count is the guard on the other side: the rule may not buy the regressions back by losing the
hard stratum's gain, so `≥12 of 15` is registered beside it.

**The literature converges on the same two sentences, and this is the first round here that can quote it.**

- **WikiTrace** (arXiv 2611.14320, KAIST) names the failure *memory-induced degradation* — an agent failing a task it
  would solve without memory — and reports **6.5% → 4.5%** after linking every lesson to the trajectory it came from,
  +3.2 points over the same insights given without evidence. Our regression rate on the same definition is **6.7%**
  (6 of 90, R216-1) and **10.8%** (10 of 93, R216b): the same phenomenon, measured on a different benchmark, with the
  same order of magnitude.
- **MemDev-Bench** finds memory making agents fail tasks they could solve, *more* often with irrelevant history,
  because the agent reuses a lesson without re-checking whether it applies — which is the admission question stated
  as a retrieval question.
- **REM** reframes the bottleneck from *what to retrieve* to *when it should appear*, which is precisely the axis this
  section adds: the block's content was measured for eleven rounds and its **admission** never was.
- **"Useful Memories Become Faulty When Continuously Updated by LLMs"** (arXiv 2605.12978) shows the harm is in the
  rewriting loop rather than in retrieval — 19 ARC-AGI tasks at 100% fall to 54% after consolidation — which is the
  same lesson one level up: a memory that keeps asserting more than it can support loses the tasks it already had.

**What is architectural here.** The switch is three lines of Python; the instrument is what makes it more than a
preference. Every arm from this round on reports `admission` beside `placement`, and the number that justified the rule
is reproducible from a document for free, in 2.4 seconds, by anyone with the artefact. A rendering rule with a
falsifiable bar and a free instrument is the shape this project requires of a claim; the alternative — "the block felt
noisy" — is the shape it has spent forty rounds learning to refuse.

**What it read, twice, and why the default did not move.** R219 dispatched the two arms and read `policy` 99/114
(86.8%) against `board` 87/114 (76.3%): +10.5 pp [+0.4, +20.5], McNemar p = 0.0290, 19 moved and 7 broke. R219b
repeated the identical experiment 45 minutes later and read 93/114 against 94/114: **−0.9 pp, p = 1.0**, 11 moved and
12 broke. Pooled, **+4.8 pp [−1.2, +10.8]**, p = 0.152.

The mechanism replicated exactly both times — `admission` `all`→`state`, an 8% shorter block, 19–23% fewer changes, a
4–7% lower bill — so the null is about the *effect* and not about the treatment. And the number that predicted the
outcome was printed before either dispatch: at a 25.4% discordance rate a 114-task grid resolves **13.2 pp**, and
+10.5 is inside it.

`admissionPolicy` therefore stays out of `defaults`. The product's configuration is a *measured* configuration, and
this measurement returns no effect at this grid; a default moved on a point estimate whose interval includes zero is
the failure this project has spent forty rounds learning to refuse. What survives is narrower and better supported:
the two judgment lines are false about the task **92.0%** of the time, which is a correctness argument for removing
them; the rule makes the block cheaper and less mobile, replicated; and R222 prices the 1,600-episode reading that
would settle the accuracy question at **≈¥53**, registered rather than queued.

### 8.99 The dose: how much material an episode received, and why nobody could measure it before

Every result in §8.90–8.98 is a **mean over arms**. That shape has one weakness a mean cannot see: a treatment that
helps the episodes which receive a lot of material and does nothing on the rest reports the same number as a treatment
that does nothing at all. Separating those two needs a quantity the harness does not publish — how much memory material
a *single episode* was served.

It looks like it should be readable from the saved transcript. It is not, and the reason is worth stating plainly
because it cost a round to learn: **the benchmark saves the conversation, not the prompt.** A saved episode holds the
user's turns, the agent's turns and the tool results; the system prompt, the adapter's preamble and the memory block
are composed into the request and never written down. Measured over four documents and 456 paid episodes, at both
placements this project ships: **zero occurrences of the block's tag, and zero system messages of any kind**
(the audit record 34.262).

So the quantity is recorded where it is made, and the architecture of that recording is three small decisions:

**1. One record an episode, opened at the boundary.** The agent already records where each episode begins, whether its
prompt carried a body, and which request text it opened for — three lists appended at one site. The dose joins them
there, so the four lists cannot drift apart, and the invariant
`records == boundary texts == episode starts` is a property of one function rather than a convention four call sites
have to remember (the audit record 34.264 shows what happens when one of them forgets).

**2. Two numbers instead of one, and the difference is the price.** The record keeps the characters **served** (what
the model read, summed over every turn) apart from the characters **carried** (what had to be written into the prompt):

| placement | served | carried | what the gap is |
|---|---|---|---|
| `front` — block in the system message | every turn | every turn | no gap: the block is replaced each turn, and the prompt behind it is re-bought |
| `tail` — block behind the conversation | every turn | only when it changes | the turns that found an unchanged block in place and left it there |

That single ratio is why the tail placement exists, and it is now a measured number (`written / chars`) rather than an
argument about cache behaviour.

**3. The attempt, not the episode, is what a within-task comparison needs.** Comparing two episodes of one task holds
the difficulty, the domain and the seeded world fixed, but only if the reader knows which two attempts it is holding.
The runner provides that exactly — an attempt is a *round*, and the round index is already the document's trial number
— so the join is `(task, round)` and needs no guessing. The join refuses three states rather than guessing at them: a
round whose recording is the wrong length, a task that appears twice in one round, and a record whose episode the
round did not run.

**What it is not.** It is not a randomised contrast. A longer episode both receives more blocks and has more chances to
go wrong, so a dose reading prints the turn gap beside the dose gap, and the number that decides whether it is worth a
larger round is the sign of the effect on the pairs whose turn counts are close. The instrument's own falsification is
part of its design: a controlled arm has a dose of exactly zero on every episode, and the reader must answer "no dose"
there — an instrument that reports an effect where the dose is identically zero is reading the clock.

**4. The close-turn subset is a column, not an adjective.** "The pairs whose turn counts are close" is the decisive
quantity, and for one round it existed only in prose — the reader printed the gap summarised over *all* pairs and
computed no subset, so the decisive number did not exist while two documents said it did (the audit record 34.267). It is now
`closeTurnPairs` with its own pass counts, its own exact sign test and its tie count, and the one-turn tolerance is
measured rather than preferred: on the only arm that ran four attempts at each of 114 tasks, 684 within-task pairs put
the length gap at median 1 turn, with 27.3% tied and 60.2% within one. That measurement also prices the round's
patience — the subset is expected to hold about twelve discordant pairs against about twenty overall, and an exact sign
test on twelve pairs has **0.40** power against the treated side winning 80% of them, so the honest output of a null
here is a bound over the pairs it made rather than a claim that the material is inert.

### 8.100 The serving decision: an estimator that can refuse, and the prefix it is allowed to read

Sections 8.98 and 8.99 end at the same wall from opposite sides. 8.98 measured that the block was accusing the user of
things the conversation had already settled, and fixed the wording; 8.99 measured that a front-placement block never
enters the transcript, and fixed the recording. Neither answered *whether the block should be served at all*, and the
stratified reading says that is the question that carries the money: the shipped block loses **9.5 points** on the 66
tasks a no-memory arm solved every attempt and gains **7.5** on the 43 it solved some of the time, so every arm mean in
this project has been reporting the sum of two opposite effects.

**1. A serving policy is priced as an estimator, not as a feature.** Given a paired two-arm grid, the value of a policy
π is `π(x)·y_treated + (1 − π(x))·y_control` over (task, attempt) pairs, and the two quantities that decide whether it
is worth running are conditional means over the subsets it creates: `skipDelta` on the pairs it refuses and
`serveDelta` on the pairs it serves. A gate that refuses correctly and serves at a loss has improved nothing, and a
single number cannot show that.

**2. The input has to be a prefix, and the only proof of a prefix is a truncated re-read.** Every observable the
instrument uses is computed by walking the messages and stopping at the first tool call outside the identity family;
the test re-reads a transcript truncated at that point and asserts the observable set is identical. The first version
of the field list included the episode's total tool-call count, which the truncation test caught — an observable that
reads the trajectory is an oracle wearing a covariate's clothes (the audit record 34.306).

**3. A screen needs a split, and a split needs a floor.** Hundreds of cuts over one grid always contain one that looks
good, so a cut is chosen on half the tasks and judged on the other, with its own pair floor on the held-out half. The
multiplicity is printed beside the yield: at 385 cuts a two-sided 5% test yields about 9.6 chance discoveries, so a
yield of one is not a weak signal but the absence of one.

**4. The two cheap candidates were refuted without a dispatch, and that is the design working.** A gate on the opening
turn's ask count fires on 110 of 114 openings; a gate on the first tool call's family fires on 452 of 456 episodes,
because the first act in this domain is the identity lookup. Neither could be a decision, and both facts were already
on disk. The consequence is a constraint on the successor rather than a closed question: the signal has to come from
what the episode **reveals after the identity gate** — the order, the item, the attribute row — because that is the
only content in a transcript that varies inside a task, and a field that is constant within a task can only be an
admission rule for a task class, never a gate for an attempt.

### 8.101 The resolution wall: why a grid has a smallest visible effect, and why it is a domain property

Section 8.100 ends by saying the serving question needs what the episode reveals. This section is about the constraint
that sits underneath every measurement in this project, and it was found by asking a question no round had asked:
**how large an effect can this grid resolve?**

**1. The spread of a paired difference splits in two.** For a paired grid, each task contributes one number — the
difference between the two arms' pass rates at that task — and the spread of those numbers has two sources. One is
measurement: two arms of `m` attempts estimate the same task imperfectly, and averaging more attempts shrinks that part
as `1/m`. The other is the tasks themselves: some tasks are the kind memory helps and some are the kind it damages, and
that difference does not shrink when you run them more. The fitted form on this project's grid is
`var(m) = 0.2025/m + 0.0150`.

**2. The residue is a floor, and it belongs to the domain.** As attempts go up the first term vanishes and the second
is all that is left: `2.802·√0.0150/√114 = 3.21` points. At 114 tasks — the whole retail domain, so the count is not a
choice — **no budget resolves an effect smaller than 3.21 points.** Buying attempts past a certain point buys nothing,
and the point where it stops paying is computable before any money is spent.

**3. The floor retires a framing rather than a number.** The board's retail column spans 83.90 to 86.20 across six text
rows, and that entire 2.30-point range is smaller than one grid's floor. The rows are not ordered by measurement; they
are ordered by point estimate. The correct statement about this project's standing is not "sixth of forty-nine with a
0.23-point gap to the second text row" but "the six text rows are one measurement", and that is a statement no other
row on the board can make, because none of them prints a resolution.

**4. It is used as an admission test, in one direction.** A round carries two numbers: the smallest effect its grid can
resolve and the largest effect its mechanism can produce. The ceiling is computed generously — every task the mechanism
could reach, and the full size of the strongest published result — so failing the test means the round cannot succeed
even under assumptions chosen to favour it. Two rounds failed it this month: one because its ceiling was two thirds of
the floor, one because its price was 85% above its label once the attempts were counted properly (the audit record 34.311, 34.312).

### 8.102 The reveal channel: what a serving decision may read, and where the prefix ends

A serving decision has to be made before the episode's outcome exists, so it can only read what the episode has already
shown. Section 8.100 built the estimator that prices such a decision and named the boundary it was allowed to read: the
first tool call outside the authentication family. That boundary is correct for a decision timed at the **request** and
wrong for one timed at the **write**, and the product serves at the write — a block is injected when the agent is
composing a state change, not when the conversation opens. So the channel now reads one message further: the **payload**
that the first non-authentication call returned.

**What makes it a policy rather than a counterfactual.** The reveal exists at the turn the decision is taken. On this
domain it is `get_order_details` in 436 of 456 episodes, and it carries the order, its items, their variant axes and the
payment history — which is precisely the state a block summarises, and therefore the only place a decision about
summarising it can be grounded.

**What is read from it, and why the list is fixed.** Six quantities: `revealShape` (object / array / scalar / unparsable
/ none), `revealChars`, `revealKeys`, `revealEntries` (an order's `items`, or an array's length), `revealLeaves`
(scalars, counted to a ceiling of 400) and `revealOptions` (variant axes under every `options` map). The list is declared
in the instrument before any screen runs, because a family assembled after the outcomes are known has a multiplicity
column that is a lie. Free text is `unparsable` **and** carries its length; a payload that never arrived is `none` and
not the smallest possible record, because an episode that spent its budget on authentication cannot be gated by what it
never showed.

**How results are bound to calls.** The recorder writes one `role: tool` message per result and no call ids, so a turn
carrying *k* calls is answered by the next *k* results in order. A turn that authenticates and then asks for the order
is the case that matters: the reveal is the second call and is owed the second result, and a reader that took "the next
tool message" would price the reveal as the user id. A turn that leaves a call unanswered releases the slot rather than
binding the next turn's result to it.

**What the channel found, and what the architecture does with it.** 565 cuts over a grid that holds both arms: 18
admissible, against 14.1 from noise alone (`z = +1.04`), and the cut the screen chose reverses sign on the half it never
saw. The reveal is also 89–93% task-constant, so a threshold on it is an admission rule for a task class — the same
shape as the request-declared rules that had already failed. The architectural consequence is not another gate: it is
that **the shipped serving policy is the state channel plus the timing rule**, and no gate is installed on top of it.
A negative result that changes nothing in the shipped configuration is the configuration doing its job.

**And it does not transfer to a policy domain, which is measured rather than assumed.** The state channel is a *checker*:
an item is settled when a receipt names the product its ask named. That contract is sound where a request states the
action and the tool that performs it is named after the action — a catalogue domain — and unsound where the action is a
policy consequence. Teaching the parser the airline domain's five write tools and three words lifts its family recall
there to **30.0%**, against its own **83.3%** on retail, and only half of the misses are vocabulary: five are asks a
policy settles with a *different* action (a change is cancel-and-rebook), five are requests that state a route and no
verb at all, and five are the retail cue for `return` firing on "the return flight is May 20", where it names a leg.
The board therefore ships as a catalogue instrument and says so; the successor contract — settle when a receipt touches
the **record** the ask names, whatever family it is in — is registered rather than guessed at, with a recall bar a
census checks before any dispatch is armed.

### 8.103 A record is something the episode reads, not a phrase the request says

Section 8.102 left one contract registered and unmeasured: an item is settled when a receipt **touches the record the
ask names**, whatever family that receipt is in. The contract is the right shape for a policy domain — the action a
request wants is whatever the rules permit — and it rests on an assumption nobody had tested: that a request *names*
its record. It does not, and the census that shows it is the first in this lane whose ground truth is state rather
than a call name.

**What "names" was made to mean, before the number was read.** Three grades, each weaker than the next:

| grade | the request… |
|---|---|
| `id` | states the reservation code the write carries |
| `unique` | states a token that appears in exactly one of the user's records — a route end, a passenger, a flight number, a date |
| `pair` | states at least two of the record's identity tokens |

A single shared token is not naming: `economy` is in the record and in the request and identifies nothing. Identity
is restricted to the fields that pick a record out — code, route (as code and as the city a user says), flight
numbers, dates, passengers — and cabin and flight type are excluded on purpose, because they describe the record's
class and including them raised the reading by matching `economy`. The ground truth is the domain's own database,
projected to the 50 graded tasks by a script that writes the source's sha256 beside the table, so a claim about a
record can be recomputed from the same bytes it was made from.

**The ladder, on 50 graded writes over 27 writing tasks and 23 whose correct outcome is no write at all:**

| grade | writes | share |
|---|---|---|
| `id` | 7 | 14.0% |
| `unique` | 25 | 50.0% |
| `pair` | 27 | **54.0%** |
| family (the rule the contract retires) | 15 | 30.0% |
| record or family, each write once | 30 | 60.0% |

The bar was 0.75 and the loosest rule reaches 54.0%. The failure is not close, and it is not a parser defect.

**The 23 misses are the finding.** Thirteen of them are asks that select a **set of records by a predicate** — "cancel
all of your upcoming flights", "all your future reservations that contain any flights that are longer than four hours",
"multiple flights for the same day", "downgrade all business flights to economy". The predicate is computed *from* the
records (cabin, duration, date-equality), so no token in the request can name its extension; the reference is a query,
not a phrase. Six more are bookings whose object **the policy chooses** — "the cheapest business round trip", "exactly
the same as your current reservation" — and at the moment the user speaks that object does not exist to be named. Two
is a record the request genuinely leaves unnamed (nine reservations on the account, "the reservation"), one is a
transfer, which is a refusal and not a write, and two are changes the policy settles with two receipts over two
records.

**The architectural consequence, and it is where the anchor moves.** The identifier a write carries is almost never in
the request; it enters the episode through a **read** — `get_reservation_details`, `get_order_details` — because the
agent cannot act without resolving one. So the record a board item should be about is not the one the request
describes; it is the one the episode has read. That is a different contract with a different failure mode (every
record the agent reads becomes an item, so the cost of a false "done" rises), and it is registered rather than
implemented on the strength of a hypothesis: its bar is a comparison on a grid this project has already paid for, at
zero cost, on the domain where the instrument works.

**Running it.** Two commands, no provider, no harness:

```bash
python3 scripts/build_airline_records.py --self-test         # the projection's own assertions
python3 eval/tools/record_census.py --self-test              # the census's own assertions
python3 eval/tools/record_census.py --goals eval/manifests/airline-records.json --family-found 15
```

The last line prints the ladder, the family column, the union, and every write no rule reaches, with the record it
touched and how many identity tokens it had. `--family-found` is not a knob: it is the family count from
`goal_board --census` over the same corpus, and a disagreement between the two implementations of one allocation rule
fails the run instead of being reported.

### 8.104 An item is an ask, a read is its binding, and the two rules do not join

Section 8.103 ended with a contract registered and unmeasured: settle an item when a receipt touches the **record** the
ask names. R227 refuted it at 54.0% against a bar of 0.75 and said why — the requests do not name records, they
describe queries over state. The successor therefore moved the anchor one step further, from the record the request
names to the record the **episode read**, and the round that measured it is the first in this lane to price four rules
on one grid at once.

**Four boards, one grid, no dispatch.** Each is a rule for turning a transcript into items and ticks:

| board | an item is | settled by |
|---|---|---|
| `request` | an ask the request states | a receipt that *names* the ask's object, or the first receipt of the ask's family when it names none |
| `strict` | a record the episode **opened** (`get_order_details`, `get_user_details`, a lookup that returns an identity) | any successful write that touches that record |
| `loose` | …plus every order id **listed** inside a user record | the same |
| `ask` | an ask the request states | a successful write **of its family to a record the episode opened**, one ask per call |

The grid is R218b's: 456 episodes over 114 tasks, of which 403 have a required write the episode performed
(**654 of 720** required writes discharged), and 712 successful writes in all. Nothing here is a model call.

**The reading.**

| board | covered | complete | unaccounted | over-credited | items | open | unneeded open | precision |
|---|---|---|---|---|---|---|---|---|
| `strict` | 644 (**98.5%**) | 393 | **0** | 6 | 1,633 | 1,035 | 1,019 (**2.53**/ep) | 99.1% |
| `loose` | 644 (98.5%) | 393 | 0 | 6 | 1,648 | 1,050 | 1,034 (2.57/ep) | 99.1% |
| `ask` | 415 (63.5%) | 223 | 232 | 3 | 970 | 552 | 278 (0.69/ep) | 99.3% |
| `request` | 416 (63.6%) | 225 | 232 | 3 | 970 | 527 | 278 (0.69/ep) | 99.3% |

**The read anchor cannot miss a discharge, and that is not a compliment.** Every successful write in this corpus touches
a record the episode had opened, so `unaccounted` is **zero** and coverage is 98.5% against the request board's 63.6%,
netting 169 episodes complete and losing 1. It reads as the answer until the last column: it opens 1,633 items over 403
episodes and leaves **1,019 of them open that no required write needs** — 2.53 per episode against 1.79 required writes
per episode. It cannot tell work from looking.

**The conjunction does not rescue the coverage.** `ask` binds each write to an ask of its family, one ask per call,
provided the write's record was opened — relevance from the request, attribution from the read. It lands at 415 of 654
(**63.5%**), one write *below* the request board and 240 above nothing: it keeps the request board's items (970 in both)
and gains 10 complete episodes while losing 12. The rule that made the read board complete was not "the read" but "no
ask at all", and any rule that keeps the ask keeps the request board's ceiling.

**Why 63.6% is not an attribution failure, which is the round's actual finding.** The 232 writes the turn-one contract
cannot account for decompose into three causes, and the tool reports them:

| cause | writes | what it means |
|---|---|---|
| the ask is stated in a **later user turn** | **155** (66.8%) | the contract reads the first user message and nothing else |
| the ask was stated and already **spent** | 61 (26.3%) | the episode wrote more of that family than the request asked |
| **never stated** in any turn | 16 (6.9%) | refusal tasks and transfers, where the correct outcome is no write |

Two thirds of the deficit is **disclosure order**. τ²'s user simulator is instructed to "disclose information
progressively" and to wait for the agent to ask, so on a third of these tasks the operative ask appears in turn three or
five, and a block that froze its contract at turn one is describing a task that is not the one being performed.

**And following the conversation is not the repair.** Reading every user turn (`askAll`, same binding rule) lifts
coverage to 625 of 654 (**95.6%**) and drops `unaccounted` to 19 — at **4,761 items**: 4.9× the turn-one contract, of
which 1,571 are open and unneeded (3.90 per episode). The extra items are the user's *answers* to the agent's questions
being parsed as asks — "the mechanical keyboard", "box", "manuals", "processing time" — because the parser matches an
action cue and an answer can contain one.

So the dial has two ends and both are wrong: a contract read once is incomplete by a third, and a contract read
continuously is complete and swamped fivefold. That is a property of *when* a contract is read rather than of *which*
anchor it uses, and it is the first thing this lane has measured that explains the block's negative result as a defect
of its own content rather than as an absence of effect.

**What the tooling guarantees.** `eval/tools/read_anchor.py` builds all seven boards from one pass over the transcript,
because the question is *when* a record became visible and a board that sorted by kind instead of by time would credit
a write to a record read after it. Discharge is matched one-to-one on family **and** record, so a second cancel of the
same order is not a second piece of required work. Every reading is saved with the grid's sha256 and re-checked by
`--check`, which verifies that the boards agree with their own parts, that each taxonomy sums to the writes it
explains, and that the bars are the ones the numbers imply.

The same seven rules are drawn on the plane a working memory is chosen on — coverage against open tax — by
`scripts/anchors.py`, which reads the four saved readings rather than retyping their numbers, and prices each one in
items per covered write beside the plane:
![seven rules, one grid](benchmarks/anchors.svg).

```bash
python3 scripts/anchors.py --print --out-svg docs/benchmarks/anchors.svg
python3 eval/tools/read_anchor.py --self-test
python3 eval/tools/read_anchor.py --document /path/to/control.json --replicate /path/to/front.json --scope strict
python3 eval/tools/read_anchor.py --document /path/to/control.json --scope ask --bar
python3 eval/tools/read_anchor.py --check eval/manifests/r228-reading.json
python3 eval/tools/read_anchor.py --document /path/to/control.json --replicate /path/to/front.json --scope clause
```

**The verdict, stated as the registration asked for it.** R228's three bars: settlement holds, accusation holds, open
tax fails at 2.53 against 1.79 — so the round is **REFUTED**, on the same grid and again on the replication (2.54
against 1.81). R229's three bars: settlement fails by one write (415 against 416) on the control grid and holds on the
replication (+1.7 points) — refused, and the reversal is reported as a property of the grids rather than as a pass. Six
anchors have now been measured and six have been refused: request (R223), reveal (R225), record (R227), read (R228),
ask-bound (R229), turn admission (8.105) and clause admission (8.106).

### 8.105 Turn position is not a discriminator: 77% of user turns are answers

R229 left one deficit named and unpriced. Of the 232 writes the turn-one contract could not account for, 155 are asks
the conversation states **after** the first turn, and following every turn reaches 95.6% at 4,761 items because the
user's *answers* carry cue words. The obvious repair is structural rather than lexical — admit a later turn only when
the agent's previous turn did not ask the user a question — and it needs one character to test:

    an ask is admitted from a user turn after the first only when the assistant turn before it contains no "?"

A reply to a question is a value filling a slot the agent asked for; a turn that follows a statement or a tool call is
the user volunteering. That is the theory, and it is wrong about this corpus in a way that is worth stating precisely,
because the numbers are not ambiguous:

| | control grid | replication |
|---|---|---|
| user turns read | 2,453 | 2,422 |
| turns **refused** as answers | 1,893 (**77.2%**) | 1,876 (77.5%) |
| of R229's 155 later-turn writes, recovered | 25 (**16.1%**) | 20 (12.8%) |
| items the board opens | 1,110 | 1,043 |
| coverage of the 654 required writes | **62.7%** | 63.9% |
| the request board on the same grid | 63.6% | 61.1% |

The filter is **worse than doing nothing**: it opens 1,110 items (still 1.14× the contract) and covers *fewer* writes
than the turn-one contract it was meant to extend. Its noise bar holds — 1,110 against the 1,940 the registration
allowed — and the two reasons it fails are two different mechanisms.

**The first is the user model.** τ²'s simulator is built to ask and to answer; on this grid 77% of user turns follow a
question from the agent, and a turn that answers *and* adds a requirement is a single turn. "Yes, the purple one — and
can you also check the other order?" is 100% an answer by this test and 50% a requirement, and the test can only see
the whole turn.

**The second is the contract's own address.** `request_of` does not read turn one; it reads the **first turn that states
an ask**, falling back to the first turn only when none does. On 52 of the 403 graded episodes the contract is read from
turn three or later, and the filter refused *that very turn* in 50 of them — because the turn that states the contract
is, in this corpus, usually a reply to the agent's opening question. That is how a board that reads more turns covers
fewer writes, and it is visible in the reading as a line rather than inferred:

```
the contract's turn is not turn one in 52 episode(s) — the first turn stated no ask — and the filter
refused that very turn in 50 of them
```

**What it means for a product.** Do not gate memory writes on turn structure, and do not treat a reply as
non-informative. In this corpus the requirement arrives *inside* the answer about 77% of the time, so a heuristic that
"only records what the user volunteers" discards most of what the user ever says about what they want. The measured
default stays `askSource: request` — the contract, read from the turn that states it — and this round is the third
independent measurement that leaves it there.

**What the tool prints.** `--scope admitted` builds the board from admitted turns only and reports the composition of
the transcript beside the bars:

```bash
python3 eval/tools/read_anchor.py --document control.json --replicate front.json --scope admitted
```

The bars are the registration's: recovery of at least 60% of the 155 later-turn writes, at most twice the contract's
items, coverage at or above 73.6%. Two of the three fail, on both grids, and the successor round restricts the
parser's family inheritance to the contract's turn instead of gating whole turns (R231).


### 8.106 The seventh anchor holds on accuracy and fails on price, and the price is the corpus's

R230 closed the turn-level question by showing that a requirement arrives **inside** a reply, not between replies.
R231 therefore does not add a rule; it restricts where the parser's own inheritance rule may reach:

    the contract's turn is read as a whole;
    from every later turn, only the clauses that **name their own family**

Same vocabulary, same sentence split, one scope narrower. Inheritance keeps its job inside the turn that states the
contract, where it is what makes "the smart thermostat for one compatible with Google Home" an exchange rather than a
fragment, and loses the job of turning an answer's value into a requirement.

| | request (the contract) | R230 turn admission | **R231 clause admission** | every turn (R229) |
|---|---|---|---|---|
| covered writes | 416 of 654 | 410 | **624** | 625 |
| coverage | 63.6% | 62.7% | **95.4%** | 95.6% |
| complete episodes | 225 of 403 | 222 | **374** | 375 |
| writes unaccounted | 232 | 237 | **20** | 19 |
| items | 970 | 1,110 | **3,699** | 4,761 |
| items per covered write | 2.33 | 2.71 | **5.93** | 7.62 |
| open items nobody needs, per episode | 0.69 | 0.76 | **3.10** | 3.90 |

**Two of its three bars hold, and the two that hold are the result.** B1 asked for 60% of the 155 later-turn writes and
got **154 (99.4%)**. B3 asked for 73.6% coverage and got **95.4%**. B2 — the efficiency bar, restated this round as a
ratio because R230 had passed a count limit while rescuing a sixth of its target — asked for at most **1.5 items per
rescued write** and got **17.72**: 2,729 items over the contract for 154 writes, against a budget of 231. On the
replication: 156 of 156 recovered, 95.0% coverage, 3,506 items, 16.47 each.

**What the failure is, and what it is not.** It is not the rule being wrong about where the requirement is. The
arithmetic that settles that is one subtraction: the clause board drops **1,153 of the 5,311** asks the parser offers
across 2,453 user turns, and it costs exactly **one** covered write (625 → 624). So inheritance — the mechanism R229
priced as the source of a 4.9× item count — accounts for **22% of the inflation and 0.2 points of the coverage**. The
other 78% is self-naming clauses inside later turns: the user restating, renegotiating and confirming in clauses that
carry their own verbs, which no admission rule can refuse without refusing the requirement itself.

**The price is the corpus's.** 5,311 asks are offered for 654 required writes — **8.1 asks offered per required
write**, 13.2 per graded episode — so a block that reads turns ends up with **3,069 of its 3,699 items open** at the
end of the episode and **1,251** of those needed by nobody. No rule that reads turns can price a rescue at 1.5 items
when the transcript itself states eight asks per required write. That is a stronger statement than the round's
refutation, and it relocates the problem from *admission* to *selection*.

**What it means for a product.** The default does not move, and this round says why in a way seven earlier rounds did
not: the block is rendered as `items[:8]`, so the clause board's 95.4% is coverage of an artefact no agent is shown.
An ask stated ninth is invisible however correct the board is, and R231's 3,699 items are cut to eight lines. That is
R232's question, and it is the first round in this lane that measures the artefact rather than the transcript.

The one change this round does argue for is a **parser scope**: family inheritance should not cross a turn boundary.
That is a restriction of an existing rule, it costs 0.2 points of coverage and 22% of the items, and it is measurable
on the same grid:

```bash
python3 eval/tools/read_anchor.py --document control.json --replicate front.json --scope clause
```

### 8.107 The block an agent reads is eight lines built before the call, and it is not the block the instrument built

R231 measured a board of 3,699 items and the product renders `items[:MAX_ITEMS]` — eight lines, in the order the asks
were stated. The two are not the same object, and no earlier round in this lane could see the difference, because every
board this project has measured was built from the **finished** transcript, which is the artefact an evaluator reads.
R232 builds the other one:

    at the moment of each graded write, take the messages **before** the message that carries the call,
    build the board the product would serve from them, keep the first eight items,
    and ask whether an open item of the write's family is among them

Two cuts, and both matter. The **messages** end before the call's own turn, because a block is rendered before the turn
that reads it; including that turn would let a call see its own settlement. The **events** end where that message
begins — found by `bisect` on the per-event message index rather than by counting calls — so two calls in one assistant
message read one block. Slicing at a call's own event would settle the first ask before the second call looked at it,
and the second call would then be credited against a line it never saw.

| | contract (`request`) | **R231's clause board** |
|---|---|---|
| required writes graded | 654 | 654 |
| reached: family open **somewhere** on the moment board | 463 (70.8%) | **636 (97.2%)** |
| shown: family open **within the first eight** | 463 (70.8%) | **622 (95.1%)** |
| hidden: reached but not shown | 0 (0.0%) | **14 (2.2%)** |
| items on the moment board, per call | 2.41 | **8.10** |
| items on the finished board | 2.41 | 9.18 |

**The cap was never the problem, and the size was never what the lane thought.** The clause board holds **8.10 items at
the moment of a call**, not 3,699: the finished board is the accumulation of every ask in the episode, and at any moment
an episode has stated only the asks it has stated. The eight-line window therefore covers **95.1%** of the writes the
evaluator grades and hides **2.2%**, which refutes R232's own prediction that the cut would kill the rule. R231's
efficiency objection — 17.72 items per rescued write — prices an artefact that is **never rendered**: the rendering cost
of the clause rule is bounded by the cap at eight lines a call, and the measured cost is 8.10.

**The fourteen that remain are an ordering fact.** The block lists asks in the order they were stated, so a settled ask
from the contract outranks an open one stated later. The case inspected by hand is the whole mechanism:

```
1. cancel   open      5. return  settled    9. modify  open   <- the ask this write needs
2. cancel   open      6. return  open
3. return   settled   7. return  open
4. return   settled   8. return  open
```

Five of the first eight lines are one family and three of them are settled, while the ask the write needs is open on
line nine. `open before settled, statement order within each group` lifts it to line six, and that is R233 — registered
before its own reading, priced at ¥0, and content-free: its only input is the `settled` flag the board already computes.

**The round is refused on its third bar, and the refusal is the instrument's.** B1 holds on the clause board (95.1%
against 73.6%) and B2 holds (2.2% against 20%). B3 asked that the contract's displayed coverage stay within four writes
of its full coverage — 416 — and got **463**, a difference of **+47**. A cut can only remove items, so a *gain* cannot
be the cut's: the round's own attribution column shows the contract's board reaches **463 with the cut and 463
without**, and the +47 is therefore a difference between two settlement rules, not a display tax.

| the contract, three levels | writes |
|---|---|
| covered by the **finished** board (one tick per call, receipts matched one to one) | 416 |
| reached on the **moment** board (a call may settle any open ask of its family) | 463 |
| shown through the eight-line cut | 463 |

416 of the 463 are writes the finished board also credits; **47** are graded writes whose obligation was **on the block
when the agent acted** and which the board cannot account for afterwards. That is a new quantity in this lane, and it
is the first measurement of the gap between *what the block told the agent to do* and *what the block can explain
afterwards*. It is not a defect in either rule — the moment board asks whether the requirement was visible, the finished
board asks whether the work was attributable — and B3's reference was written as if they were one quantity.

**The instrument models two of the product's three rendering decisions.** The cap is the product's own — `limit ??
query.limit ?? 8` in `packages/microglia/src/apply/pack.ts`, eight items by default — and `items[:8]` is that constant rather
than a stand-in for it (`MAX_ITEMS = 99_999` in `render.ts` is the width of a five-character placeholder in the wrapper,
not a display budget). The ask source is the product's too. What is **not** modelled is the third decision: the shipped
block is the top eight of a recall query (`anchoring: lexical`), and the instrument's block is a deterministic list in
statement order. The gap is bounded by the round's own numbers — 2.41 items a call on the contract board against a limit
of 8 leaves a ranker nothing to choose, 8.10 on the clause board leaves it something — so these readings are exact for
the shipped configuration and a **lower bound** for the clause rule (the audit record 34.330).

**What a product should take from it.** Three things, none of which moves the shipped default on its own. The rendering
is not the bottleneck: at the cap, the clause rule shows 95.1% of the graded work, so its accuracy advantage is
deliverable and no longer hostage to a price that belongs to the finished board. The block's size is a property of the
moment, which means every per-episode item count in this repository's earlier rounds is a cost of *accumulation* and not
of *serving*. And the residual 2.2% is fixable without a model, which makes the ordering the cheapest open question the
lane has.

```bash
python3 eval/tools/read_anchor.py --document control.json --replicate front.json --scope displayed
python3 scripts/display.py --out-svg docs/benchmarks/display.svg
```

### 8.108 Open before settled recovers ten of the fourteen, and the four that remain are repetition

R232 left fourteen graded writes whose ask was on the moment board and below the fold. R233 tests one ordering against
them — `open items first, settled items after, statement order preserved inside each group` — and it is the cheapest rule
this lane has measured: a stable partition of a list, no model, no vocabulary, no change to any count on the board.

| | statement order (the product) | **open before settled** |
|---|---|---|
| reached (family open anywhere) | 636 | 636 |
| shown within eight lines | 622 (95.1%) | **632 (96.6%)** |
| hidden | 14 (2.2%) | **4 (0.6%)** |
| contract's own level | 463 | 463 |

**It holds two of its three bars and misses the third by three writes.** B2 — the ordering must not cost the shipped
board — is exact: 463 against its own 463. B3 — a hidden share of at most 1.0% — holds at 0.6% on the control grid and
fails at 1.1% on the replication, so the round is refused on different bars on different grids. B1 asked for 97.0% and
got 96.6%, and the three writes that separate them are the round's actual result, because they say what the cap is
binding on.

**The residue is four `modify` asks behind nine to thirty-nine open asks of other families.**

| episode | position among open asks | open asks on the block | block length |
|---|---|---|---|
| a4beb7a0 | 10 | 15 | 15 |
| c7a5a0cf | 9 | 11 | 11 |
| 2c110c2f | 10 | 39 | 41 |
| a3d01c11 | 11 | 16 | 16 |

The families in front of them are not diverse. The 41-item block holds nine `address` asks and the 15-item block eight
`address` and three `exchange`: the user restates an obligation across turns, the parser records each statement, and the
board answers the question it was asked — which obligations exist. The window then spends eight lines on one obligation
stated nine times. That is **repetition**, and repetition is what a fold removes: `one line per family` lifts the
`modify` ask from position 10 to position 2 in the widest case, which is R234.

**Why the ordering is worth having even though the round is refused.** It recovers ten writes, loses none, adds no
content, and needs no dispatch. Nothing else in this lane's seven refusals has that property: every previous rule bought
coverage with items. A product can adopt the ordering on the rendering alone, and the reading reports both windows on one
board so that the change is auditable line by line:

```
python3 eval/tools/read_anchor.py --document control.json --scope ordered
# display   required reached shown hidden hidden% items/call
# request        654     463   463      0    0.0%       2.41
# clause         654     636   632      4    0.6%       8.10
# B1 displayed  FAILS (request 70.8%, clause 96.6% of 654 required write(s) shown, against a bar of 0.970)
# B2 contract   holds (463 shown against a floor of 463, tax +47, 463 reached without the cut)
# B3 hidden     holds (4 of 636 reached write(s) hidden on clause, 0.6%, against a bar of 0.01)
```

### 8.109 The fold shows every write the board reaches — and the eighteen it cannot are not on the board

R234 renders the block one line per family: of the items the ordering produced, keep the first of each family and let
the repetition follow. It is a stable two-bucket partition of the same list, so it removes nothing, settles nothing, and
changes no count on the board. What changes is which eight lines a model reads.

| | statement order (R232) | open before settled (R233) | **one line per family (R234)** |
|---|---|---|---|
| reached (family open anywhere) | 636 | 636 | 636 |
| shown within eight lines | 622 (95.1%) | 632 (96.6%) | **636 (97.2%)** |
| hidden | 14 (2.2%) | 4 (0.6%) | **0 (0.0%)** |
| items a call | 8.10 | 8.10 | **8.10** |
| contract's own level | 463 | 463 | 463 |

**It holds two of its three bars and misses the third by nine writes, and the miss is the finding.** B2 holds exactly —
the contract's grouped level is 463 against the 463 its own statement order measured *without* the fold. B3 holds at
zero hidden of 636, replicated at zero of 621. B1 asked for 645 of 654 and got 636, and 636 is not a shortfall: it is
the **reachable set**, the writes whose family the moment board holds at all. No ordering, fold or cap can display a
write whose family the block never carried, so B1's 645 was registered above a ceiling its own predecessor had already
measured. The fold's column is therefore at its maximum: **636 of 636**.

**What the eighteen are, named by family.** They are the writes with no open ask of their family on the block at any
position: 15 `modify`, 2 `transfer`, 1 `exchange`. Three of them sit on a block with no item on it at all, and none on
a block holding more than three open families — so this is not breadth, the residue the prereg feared, and it is not
repetition either. It is **absence**, and absence belongs to the parser and the admission rule rather than to the
window.

| episodes | family the write needed | open families on the block | items on the block |
|---|---|---|---|
| 3ff28626 (×2), 4e217e6f | `modify` | none | 0 |
| 4ee30edd | `modify` | cancel, payment, return | 5 |
| 8fdc7215 | `exchange` | return | 1 |
| c0f899cd, 07c2e99c | `transfer` | cancel (and exchange, return) | 4, 7 |

**The three rounds are one chain, at zero cost.** 622 → 632 → 636 shown, 14 → 4 → 0 hidden, 8.10 items a call
throughout, and no model called in any of the three. The problem migrated three times — admission (R231) → selection
(R232) → duplication (R233) — and closed. If a model's behaviour is the question, the next round is the clause rule's
accuracy dispatch; if the block's *content* is, the next round reads the parser.

```
python3 eval/tools/read_anchor.py --document control.json --scope grouped
# display   required reached shown hidden hidden% items/call
# request        654     463   463      0    0.0%       2.41
# clause         654     636   636      0    0.0%       8.10
# B1 displayed  FAILS (request 70.8%, clause 97.2% of 654 required write(s) shown, against a bar of 0.986)
# B2 contract   holds (463 shown against a floor of 463, tax +47, 463 reached without the cut)
# B3 hidden     holds (0 of 636 reached write(s) hidden on clause, 0.0%, against a bar of 0.005)
```

**Where the rule lives.** In the instrument, not in the product, and the distinction is not a delay. The fold is a
property of a board with repetition on it; the shipped contract board is 2.41 items a call and holds one line per
obligation already, so folding it changes nothing. The rules of R233 and R234 become live on the day the clause board is
served, which is the dispatch that would also tell whether any of it changes what a model does.

### 8.110 Two gates stand in front of every dispatch: can this domain resolve the effect, and what does the work cost

Both questions are answerable from artefacts already on disk, both are answered by a tool rather than by a
judgement, and both run on every push. They are the reason this project's plan got **cheaper as it got more
rigorous** rather than the other way round.

**Gate one: resolution.** A grid has a **floor** — the sampling error that remains when the attempts half of the
variance is driven to zero. Repeating a task lowers only the measurement half; past the floor the error is real
task-to-task heterogeneity and no budget moves it. `eval/tools/resolution.py` fits that floor from a grid with two
arms and prices any effect against it:

```
$ python3 eval/tools/resolution.py --control control.json --treatment front.json --domain-tasks 114 --delta 3.21
      m      sd     MDE  episodes      USD  per point
     4   25.6%   6.72pp       912     5.02  0.746 USD/pp
  the domain's floor: 3.21pp at unlimited attempts — repeating a task cannot cross it, only more tasks can
  +0.0321: UNREACHABLE — the domain's floor is 0.0321, above the 0.0321 it would have to resolve
```

A round whose bar sits **at or below** its own domain's floor fails the build. That rule cancelled a ¥36 round
(R235) which had been armed at exactly 3.21 points on a domain whose floor is 3.21 — the gate could not pass at
any price, and the tool had said so in one line for four rounds before anyone read it.

**Gate two: cost.** A benchmark's bill is three integers and a rate card:

```
cost = Σ  miss × rate.miss  +  hit × rate.hit  +  out × rate.out
          ↑ documents × context        ↑ (questions − documents) × context
```

The card is `eval/manifests/model-rates.json`, which the TypeScript billing code and the tau2 driver also read, so
a budget and a bill cannot drift. `eval/tools/bench_budget.py` prices a set from its own specification and saves
the reading; `--check` re-derives it on every push. The substitution that matters is `miss = documents` rather
than `miss = questions`: a long-context set asks thousands of questions of a handful of transcripts, so 99.5% of
its input is a shared prefix billed at **one fiftieth** the miss rate.

| benchmark | questions | documents | context | off-peak | no shared prefix | ratio |
|---|---|---|---|---|---|---|
| LoCoMo | 1,986 | 10 | 27k | **¥1.96** | ¥58.43 | 29.8× |
| MemTrapBench | 1,000 | 50 | 8k | **¥0.86** | ¥8.90 | 10.4× |
| both | 2,986 | 60 | | **¥2.82** | ¥67.33 | 23.9× |

**What the two gates together buy.** Three of the four cost lines this project carried were wrong for one reason —
a rate applied to the wrong quantity — and none needed a new measurement to catch, only the quantity printed
beside the rate. With both gates in place the remaining plan is **¥5.3** rather than ¥92: an external ladder
position that somebody else's harness grades, and a mechanism reading on a board no model has yet been shown.

**What no gate can buy.** A pass-rate gain on the 114-task retail domain. Its floor is 3.21 points, the effect
sizes this lane has measured sit inside that interval, and 1.98 points would need 300 tasks — a third domain, not
a bigger retail dispatch. A project that only asks "can we afford this?" buys resolution it cannot use; the floor
is the question that comes first.

### 8.111 A rule measured on a transcript is not yet a rule a model was shown

The three rendering findings of the previous rounds — admit the requirement clause rather than the turn
(8.105), put open asks before settled ones (8.108), fold to one line per family (8.109) — were all measured on
**transcripts**: an instrument replayed a conversation, rebuilt the block the arm would have served, and counted
what it would have shown. That is the right way to price a rule for nothing, and it is not the same claim as
"the model read this". A rule can be complete on paper and unreachable in a driver; the difference between the two
is invisible in a reading and decisive in a dispatch.

`8.111` is the level at which that difference is closed. Three things changed, and each one removes a way for the
measurement and the artefact to disagree.

**One: the board has a scope, and the scope carries its rung.** `goal_board.board_of(messages, scope)` builds at
`request` (the first user turn, the shipped reading), `conversation` (every turn, R214's reading, kept because a
subtraction between the two is how a round prices its own fix) or `clause` (the contract's turn whole, every later
turn only through the clauses that name their own family). A board built at `clause` also carries
`display: "grouped"`, so the renderer does not need to be told twice — the defect of two switches for one arm is
that they can disagree, and a disagreement of that kind is a third treatment nobody registered.

```
scope=request   → items from the first user turn        → display "statement"
scope=clause    → contract whole + self-naming clauses  → display "grouped"
```

**Two: the rungs are a ladder, not a pair of flags.** `displayed(items, level)` takes `statement`, `open` or
`grouped`, and each rung contains the one before it: `open` is a stable partition (unresolved first, statement
order inside each group), `grouped` is that partition followed by one line per family. The fold is applied **after**
the order and **before** the cut — before the order it would decide which items the partition sees, after the cut it
would decide nothing at all, because the eight lines would already have been chosen. The renderer reads the rung off
the board, so a block cannot be built at one level and shown at another.

**Three: the window is one number.** The block's line budget had been written down **four** times —
`buildPack`'s `options.limit ?? query.limit ?? 8`, the parser's `MAX_ITEMS`, the instrument's `CAP`, and a
registration's arithmetic. It is now one field of `eval/manifests/serving-defaults.json`
(`defaults.blockLines`), read by the product's `SERVING_DEFAULTS`, by the parser's self-test, and by the instrument
through the parser. R232–R234 measured what the window *hides* at this value (14 of 636 reached writes at statement
order, then four, then none after the fold), so the value is measured even though it was never chosen.

**And the delegation, which is the part that makes the reading trustworthy.** The instrument does not re-derive the
rules: `clause_asks` **is** `goal_board.clause_items`, and the fold **is** `goal_board.fold_family`. Two
implementations of "one line per family" would be two boards, and the difference between them would be a finding
about the instrument published as a finding about the memory. Re-deriving the four reading scopes over the 456
episodes already on disk after the delegation returns **byte-identical** JSON — that is the check that the move was
a move and not a change.

**What this does not claim.** No accuracy number. The rounds that measured these rules measured *display*: 636 of
654 required writes reachable at the folded rung, none hidden, against 622 and 14 before. Whether a model acts on a
block that reaches further is a different question with a different sample size — a proportion to be estimated, not
a difference to be resolved — and it is the next dispatch rather than this section.

**The generalisation worth carrying.** A project accumulates rules whose evidence is a replay, and a replay is
cheap enough to be mistaken for a serving path. The cheap check is to make the serving path call the same function
the replay calls, and then to assert in the driver that the arm *ran* with the values the dispatch *asked* for:
`scope`, `display` and `placement` are three fields of the census and of the per-episode dose record, so an
environment that lost one of them is a build failure rather than a flat result.

### 8.112 What a memory carries when nothing needs it, and a number that was taken on the wrong unit

`MemTrapBench` (arXiv 2608.20202) is the first benchmark to price the failure this project has been arguing about
from the other side. It plants a memory that is faithfully recorded and semantically relevant, then changes the
conditions under which it applies, and measures what the memory does to the answer. **All five of its strategies
lose to the no-memory control** — FullText −24.5, MemOS −24.5, SimpleMem −30.5, LightMem −15.1, EverMemOS −14.0
points on Gemini-3-Flash, and −10.8 to −19.0 on Qwen3-30B — and the loss survives a length ablation: the largest
drop (92.3 → 36.0) happens the moment *any* memory is added, not as it grows. Its two families are **Reasoning
Fixation** (a past strategy applied past the conditions that made it work) and **Belief Distortion** (a memory
changes what the model treats as true).

**Why this project should expect a different number, and why that is not a claim.** Those five strategies are text,
retrieved by similarity. The block here is a list of **outstanding work**, and an item is removed when a receipt
discharges it. A text memory cannot notice that the work it describes is finished; a receipt-bound one removes it by
construction. So the interesting question is not whether the block is clever but what it still carries — which is
decidable from transcripts at zero model calls, and `eval/tools/memory_traps.py` decides it:

    settled    finished asks inside the line budget that the renderer removes      117 over 575 windows (0.20 a window)
    unused     open asks the call at that moment did not name                   2,131 of 4,447 lines (47.9%)
    fixation   a write repeating an earlier refused call's family and arguments         0 of 456 episodes (11 refusals)

The `settled` column is what the settlement rule is *worth* in lines rather than what it prevents; `unused` is the
prompt the block spends on lines the call did not use (7.73 lines a window against one family a call); `fixation` is
the only in-lane form of Reasoning Fixation a receipt can decide, and on 456 episodes it does not happen — the model
does not retry a refused call unchanged, so this lane's memory is not producing that trap.

**The number that was wrong, and how it was caught.** The obvious in-lane form of Belief Distortion is "the block
calls a family outstanding after a successful write of that family", and it reads **507 of 4,447 shown lines
(11.4%)** — a defect the size of the round. It is not one number. `--sample` prints the windows behind it, and the
split decides the reading: **304 (6.8%)** sit in a family where **no ask ever settled**, and **203** sit beside a
settled line of the same family — several products of one family, one done and one still outstanding, which is
exactly what the block should show. Only the first half is a defect, and it has a mechanical cause worth knowing:
the board settles an ask only when the write touches a **record the episode opened**, so a successful call to an
order the episode never looked up settles nothing and the ask stands. The rate is right, the unit was a family where
the model reads an ask, and publishing the 11.4% would have been the fifth time this repository took a margin from
the wrong quantity (the audit record 34.332, 34.336).

**What the fix needs, and it is the same thing the measurement needs.** Both the unsettled half and an ask-level
measure require a binding from an ask's words to the identifiers a write carries — the product lookups in a
transcript return the name and the id together, so the binding is recoverable and is not built yet. Until it is, the
reader reports the split, prints its sample, and refuses to call either half an effect.

**What this does not claim.** No accuracy number, and no ranking against MemTrapBench: that benchmark's items are
its own, and our zero fixation rate is a statement about *our* transcripts under *our* board, not a score on its
leaderboard. The claim is narrower and checkable: the block's stale lines are countable, the count splits, and one
half of it is a settlement defect with a named cause.

### 8.113 One settlement rule, three grades, and the two ways a block asks for work already done

**The dispatch read out.** R236's probe ran on 27 Nov 04:11 UTC over the thirty tasks Amendment 2 registered, two
trials, one arm (`clause`), `git 3a769455`, **$0.34726 / ¥2.47** for sixty episodes. Both bars held:

    B1 wired   59/60 (98.3% ±3.2%)   bar 80%                         419 extra asks carried
    B2 acted   50/52 (96.2% ±5.2%)   bar 88.8% (ceiling 97.8% − 9pp)  100/104 writes named a carried family

B1 says the wider window is genuinely served — an arm that reads a clause board reaches families the request board
never carried on 59 of 60 episodes, against 0 of 456 for an environment that lost the switch. B2 says the wider window
did not make the model worse: the share of graded writes naming a family the window carried fell 1.6 points, inside the
9-point resolution the replay ceiling implies. Accuracy on the same sixty episodes was 78.3% pass^1 and 60.0% pass^2 —
and no accuracy claim is made from it, because thirty tasks cannot separate 78% from the grid's 85%.

**Two ways a block asks for work already done.** A block is stale when it shows an ask whose work a receipt already
did. There are exactly two mechanical forms, and they were separated this round:

    surface form   the ask says "sneaker", the catalogue says "Sneakers (size 6, black)"
                   a matcher comparing surface forms refuses the tick, and the ask stands after the return
    record form    the ask says "cancel the entire order #W5481803 (both the boots and the kettle)"
                   the write is `cancel_pending_order`, which carries the order and no product at all, so every
                   name grade refuses it and the family rule is excluded because the ask names a product

Both are now closed by the settlement rule itself rather than by a reader's patch. `grade_of` stems both sides with
three named exceptions (`bus`, `glass`, `shoes`), and `settlement` has a third grade — **`record`** — which fires only
when the receipt carried **no product at all** and the ask's clause names an identifier the receipt carried. The guard
is on the receipt, not on the ask: when a write carried products, a mismatch is a refusal and an order id must not
overrule it; when it carried none, the order id is the only evidence there is.

**What it was worth, measured on the same 456 episodes and the same definition.**

    served-stale, before   32 of 3,483 shown lines (0.92%)
    served-stale, after    10 of 3,479 shown lines (0.29%)      22 closed, 69% of the class
    family-stale           447 → 440 of the same window (12.8% → 12.6%)

The ten that remain are all `return` asks that are narrower or wider than the write — "return all five items" against a
write that returned three, "item 6704763132 from order #W8528674" against a write that touched another item of the same
order. An order-level identifier cannot decide those, and the reader now prints them rather than counting them into a
defect. The family column barely moved, which is the third independent sign that a family was never the right unit.

**Why the old number was 6.8%.** R237a published 304 lines (6.8%) as "a settlement defect with a named cause". The
cause was real; the number was the **distance between two settlement rules**, not a defect count. `read_anchor.moment`
— the instrument — settles a receipt against an ask of its family only if the episode had *opened* the record it
touched, and `goal_board` — the renderer the model reads — settles by product name, free-text value, or (now) record
id. They disagree on 133 of 4,968 item-moments in this grid, every one of them inside a family. A count over families
cannot see an attribution difference, so the whole distance was published as defect. The audit record 34.339 records the
refutation; the served column in `eval/tools/memory_traps.py` exists so the two can never be quoted as one again.

**What was still split, and is now closed.** The two rules were two implementations: the reader's `moment` and the
product's `board_of`. R236 unified scope, rung, window and fold; settlement was the part it did not unify, and the 133
item-moments were what was left of that gap. **R239 closed it** (§8.114): `moment` now takes its settlements from
`board_of`, and four published manifests were regenerated rather than left stale.

### 8.114 One settlement function, two consumers: the instrument reads the board the product rendered

R238 completed the product's settlement rule to three grades — **name**, **overlap**, **record** — but the instrument
(`read_anchor.moment`) still walked a second path: through `ask_board`, it settled a receipt against an ask of its
family only when the episode had *opened* the record the receipt touched (`record in seen`). The two implementations
disagreed on **133 of 4,968 item-moments** on the 456-transcript grid, all inside a family. While they were two
functions, a reading about "what the model saw on the block" could be a reading about a block the product never
rendered — the exact failure mode R236's scope/rung/window/fold unification was built to prevent, one level down.

**The interface.** `ask_board` takes a `settle` parameter with two values:

    "read"       the default. The read-anchored rule; the r228–r231 published readings measure it, so it stays.
    "serving"    items' `settled` comes from goal_board.board_of(messages[:upto], scope) — the same function, with
                 the same arguments, that the serving path renders.

`moment` passes `"serving"`. It still uses `entry["at"]` and `bisect` to find the message boundary, so two writes in one
assistant message read one block (R232's no-leak constraint), but settlement no longer comes from the ledger's events.
`_serving_ask_board` returns the same shape as `ask_board` — items with a boolean `settled`, `itemsAll`, `credited` —
so the three consumers of `moment` (`read_anchor.visibility`, `board_mechanism.windows`, `memory_traps.episode_reading`)
are unchanged.

**A decidable difference, not an average.** An ask "cancel order #W5056519" that the episode never read, settled by a
write carrying only the order id:

    before R239: moment → ("cancel", False)   the read anchor cannot settle an unopened record
    after R239:  moment → ("cancel", True)    board_of settles at the record grade, byRecord = 1

This case is a self-test. It proves the change is observable behaviour, not just a rewiring of calls.

**Why the published gate numbers did not move.** R236's B1 (wired 431/456) and B2 (acted 394/403) ask whether a
*family* was open in the window. When a family has several asks, settling one of them leaves another open, so the
verdict is unchanged. The gap lived in the **ask** unit, which family-level bars cannot see — the second independent
sign that a family was never the right unit. What did move: the three display manifests' request column 463→461
(control) and 444→439 (replicate); `r237-traps`' rejected column familyStale 507→483 and staleUnsettled 304→290.
`r236-replay.json` and the product-side `served` column are byte-identical and were not regenerated.

**The manifest discipline.** `--check` verifies that a saved reading's rows sum to its summary; it does not re-derive
the reading from the source document. A stale manifest is therefore still self-consistent — consistent with the old
code. Changing a settlement function means explicitly regenerating every manifest that reads through it (here:
r232/r233/r234 and r237-traps), against the original control grid (sha256 `b41ff472…`), and recording the before and
after numbers in the audit. CI green (manifests self-consistent) and product↔evaluation agreement (manifests produced
by the current code) are two different properties; only this discipline guarantees the second.

### 8.115 A settlement grade written in one domain's alphabet

The record grade's evidence is an identifier: the ask's clause spells one, the receipt carries one, and the two sets
intersect (`settlement`, the branch R238 added). That sentence contains a hidden assumption — that both sides spell
the identifier **the same way** — and retail hides it, because a retail user types the order id (`#W2378156`) that the
write also carries.

**The grammar was retail's.** `RECORD` required a `#` and a one-to-three-letter prefix. Two shapes a user actually
types were unreadable: the same order id **without** its `#` ("my order W4284542"), which appears in **53 of the 2,744
user strings** in the 456-episode control grid, and a **phone number** ("the line is 555-123-2002"), which is the only
handle a telecom request ever gives on a line. The receipt side was narrower still: `ID` demanded six consecutive
digits, so a domain keyed `L1002` / `C1001` had its writes' arguments dropped before any comparison happened. Two
sides, two blanks.

R240 reads three shapes on both sides — the hash form unchanged, a bare prefixed id (`L1002`), and a phone number —
and keeps the floor that made the original rule honest: a bare number is still not a record (a zip code is a place,
not a record, and τ²'s are five digits).

**What the third domain reads.** `scripts/build_telecom_records.py` projects the telecom database into records and
measures the grade on every graded write of the domain's 20-task sample:

| reading | reach | what it is |
|---|---|---|
| the rule as it shipped | **0 of 8** | the clause must spell the id the write carries; a telecom request never does |
| a token table, ambiguity ignored | 8 of 8 | every request reaches its record — including writes it should not reach |
| a token table, ambiguity refused | **0 of 8** | a token that names two records names neither |

The middle row is not a repair. In this domain a customer's `phone_number` **equals one of their own lines'**, so the
single token the requests carry (`555-123-2002`) is claimed by `customer:C1001` and `line:L1002` at once. A table that
ignores that credits a write to *any* of the household's lines; a table that refuses it reaches nothing. **No
token-table repair exists**, and the next round needs a different handle — the record the episode read, or an
authenticated customer — rather than a wider pattern.

**The grammar is inert on retail, and that is measured rather than asserted.** The record grade only fires when
both name grades refuse *and* the receipt carried no product; on retail those asks were already settled by name, so
the wider grammar raises clause-level recall (542 of 18,596 clauses name a record under R239's grammar, **611** under
R240's) and changes no settlement. The control that makes the claim falsifiable is a grammar that matches nothing: it
moves every column (trap reader: `shown` 3,479 → 3,507, `hidden` 137 → 109, `served.stale` 10 → 0, `familyStale`
483 → 518), so a reading that does not move under R240's grammar is a reading the change does not touch rather than a
reading that cannot see it. The five manifests a settlement change can reach were re-derived: **four are
byte-identical** (r232/r233/r234/r237) and the fifth is the drift below, which is the round's second finding. The four
anchor readings (r228–r231) are read-anchored — they settle on the record an episode *opened*, never call the record
grade — so the grammar cannot reach them at all.

**And a drift the previous round's method could not have caught.** `r236-replay` did not re-derive byte-identically:
its comparison arm's `served` column read **479** on disk and **477** under both R239's and R240's grammar. The two
writes were lost by R239 (its `moment` → `board_of` switch settles two more asks, so two fewer are open work the
window carried), and R239's audit asserted byte-identity by `diff`-ing the manifest against *a backup of itself* —
which is a tautology, not a check. R240 regenerates it and records the correction here; the invariant that would have
caught it is the one this round added: a manifest is verified against a **re-derivation**, never against its own
history.

### 8.116 A price quoted as a product cannot be argued with — so the dispatch is carried as a ladder

`278 tasks × 2 arms × 4 attempts = 2,224 episodes` at the measured `$0.00584` is **¥93.51**, and every factor in
that product is correct. What is not correct is the *shape*: a product lets a reader accept or refuse the whole
purchase, and the three factors buy three different things.

| factor | what it buys | needed to answer "does this treatment help?" |
|---|---|---|
| × 278 tasks | the denominator the effect is divided by | no — more tasks divide the effect *smaller* |
| × 2 arms | a control to pair against | no — the control half is usually already on disk |
| × 4 attempts | the floor 6.72pp → 4.30pp | no — that is a **published score's** precision |

**The ladder is the same ruler read at more lengths, and that is checked rather than claimed.** The fit is
`var(m) = 0.20248/m + 0.014962`, taken from the retail grid, and it reproduces the three numbers this project has
quoted since R235: a floor of **3.21pp** at 114 tasks, **6.72pp** at four attempts on the same tasks, and **4.30pp**
at four attempts on 278. A ladder that did not reproduce them would be a second price rather than a second reading.

| tasks | arms | m | episodes | CNY | resolves | floor | kind |
|---|---|---|---|---|---|---|---|
| 278 | 2 | 4 | 2,224 | **93.51** | 4.30pp | 2.06pp | paired delta |
| 114 | 2 | 4 | 912 | 38.35 | 6.72pp | 3.21pp | paired delta |
| 114 | 1 | 1 | 114 | 4.79 | 13.12pp | — | absolute score |
| 50 | 2 | 2 | 200 | 8.41 | 13.51pp | 4.85pp | paired delta |
| 40 | 1 | 1 | 40 | **1.68** | 22.15pp | — | absolute score |
| 24 | 1 | 1 | 24 | 1.01 | 28.60pp | — | absolute score |

**Two measurements, and they are not interchangeable.** A one-armed dispatch cannot produce a paired delta — there
is nothing to pair it with — so it is priced as an **absolute score's half-width**, `2.802 × √(p(1−p)/Nm)`, at a
pass rate of one half, which maximises `p(1−p)` and is therefore the conservative bound. Pricing a one-armed
dispatch with the paired formula would quote a resolution nothing in it can deliver.

**A cheap rung is a blunt ruler, and the floor column says so.** The floor rises as the root of the task ratio:
**5.42pp** at forty tasks against **2.06pp** at two hundred and seventy-eight. So the cheap rungs are not a
discount — they answer a different question, in a domain where the effect is expected to be large. A precision
dispatch moves only the asks whose answer is already in the candidate set but ranked low; on the full domain that
subset's effect is diluted into the low single digits, and the dilution is exactly what the 2,224-episode product
was buying its way back out of. Measured on the subset, the same effect is large, so forty episodes resolve the
**sign** — and a negative sign cancels the rest.

**What the ladder does not buy.** A subset's effect is not a domain score. Reporting one as the other is the
failure mode that makes cheap rungs dangerous, so a prereg that uses gate 1 states the boundary: gate 3 is bought
only when a publishable number is what is wanted, and it is priced again at the cache before it is bought.

**The gates, in the order they must be spent.** Gate 0 is reachability at ¥0 — if a domain's settlement grade
reaches nothing (R240 measured telecom at 0 of 8 graded writes), the candidate set holds no correct answer and no
rung is worth its price. Gate 1 is the sign at ¥1.68, gate 2 the size with a control at ¥8.41, gate 3 a
publishable score at ¥93.51.

Every rung is re-derived from its own factors in CI (`resolution.py --check-tiers`), and the manifest check refuses a
rung whose cost is not its three factors times the price, a gate whose price is not its own rung's, or a
registration that does not match the first paid gate it claims.

### 8.117 A settlement handle can be a phone number — and the rule that reads one must refuse siblings

R240 measured the third domain's record grade at **0 of 8** graded writes and named the cause: a telecom request
identifies its line by a phone number, `records_in` reads identifiers out of the clause, the receipt carries
`line_id` / `customer_id`, and a string intersection between the two is empty. What it could not fix was the reason
the obvious repair is wrong. In this database a customer's `phone_number` **is** one of their lines' numbers, so a
token table that resolved `555-123-2002` to every record claiming it would read 8 of 8 **and** credit a repair on
any of that account's three lines. R240 reported both numbers — `blind` 8, `strict` 0 — and shipped neither.

R241 ships a third rule, and the two ideas it rests on are separable.

**The handle is the record the episode read, not a copy of the database.** A memory instrument that held its own
token table would be a second source of truth about a corpus it does not own, and it would answer for a resolution
the episode never performed. The reads are already in the transcript: the agent resolves the caller's number to an
account (`get_customer_by_phone`), then reads the line. `read_records` keeps the three relations those reads prove:

```
phones    555-123-2002 -> L1002    a LINE record whose own `phone_number` is that number
accounts  555-123-1002 -> C1001    a CUSTOMER record whose own `phone_number` is that number
owners    L1002 -> C1001           a customer's `line_ids`, and a bill's `customer_id`
```

A token that a line claims resolves to **that line and its account** — never to the account's other lines. That is
the whole of the sibling repair, and it is a property of the relation rather than of the corpus.

**The comparison is a lattice, not an intersection.** Because a line carries its account, both sides of a settlement
usually name a line *and* an account, and a plain intersection then settles a write on line 3 from an ask about line
2 — the account matches. `same_record` therefore compares at the **finest type both sides commit to**:

| ask names | receipt names | settled when |
|---|---|---|
| a line | a line | the lines intersect — a sibling is refused even though the account matches |
| a bill | a bill | the bills intersect |
| anything else | anything else | the records intersect, ignoring type |

The third rule is where retail keeps working: an ask that spells `#W7449508` and a receipt that carries `order_id`
are both **untyped**, because no read ever typed them, and untyped keys compare on their spelling — R238's rule
unchanged. A grade that needed a read is reported as `handle`; a grade that did not is still `record`, so a reader
can see how much of a board rests on a resolution.

**The measurement has two axes, and one of them is what the rule refuses.** A reach count cannot separate the handle
rule from the ambiguity-blind table — both reach every write. So every rule is scored twice: on the task set's eight
graded writes, and on a counterfactual that synthesises `resume_line` against **every line in the database**. The
correct answer there is one line, the one whose own number the request spells.

| rule | reaches (of 8) | credits (of 9 lines) |
|---|---|---|
| shipped, identifier only (R240) | 0 | — |
| blind token table | 8 | `L1001`, `L1002`, `L1003` |
| strict token table | 0 | — |
| **handle (R241)** | **8** | **`L1002`** |

That table is the round: the reach was always available, and the credit is what the reach costs. Both readings are
taken through the shipped resolver — `build_telecom_records.py` imports `goal_board` rather than re-implementing it —
so a defect in the product's rule is a defect in the table, not a difference between two implementations. The corpus
and the reading are both in the repository, and `--verify` re-derives every figure from the bytes the manifest names.

**The limit, stated rather than hidden.** The handle grade rests on a read, so a request whose number no account
claims — a household's second line, whose owner's contact number is a different number — resolves to nothing and
credits nothing. A static table would reach it; the shipped rule does not. That is the price of anchoring on the
transcript, and it is a bound rather than a loss here: all twenty tasks in the set carry the account's contact
number.

**The vocabulary caught up with the board.** `SETTLEMENT_GRADES` declared two grades while the board had emitted
three since R238 — a divergence no test could see, because nothing compared the declaration with what the rule
returns. `goal_board`'s self-test now asserts its four return values against the manifest, the product's TypeScript
reads the same manifest, and the third domain's nine write tools are in `FAMILIES` so a receipt from it is visible
at all. What is *not* shipped is a cue list for those families: recognising "my data is slow" as an ask is a separate
axis, R217a's, and it is named in the manifest's `notYet` rather than left as a silent gap.

## 8.118 The ask vocabulary, measured and mostly refused (R242)

The previous section left one axis unmeasured: the nine third-domain write tools are in `FAMILIES` (so a receipt is
visible), but no cue recognised the asks themselves. R242 closes that axis with the same instrument R217a used for
airline — add a candidate cue, read the census, compare all three domains — and reaches the opposite conclusion.

**A family is the shape of an ask; a cue is the vocabulary that recognises it.** They are separate. Six families had
no cue: `suspend`, `resume`, `roaming`, `refuel`, `plan`, `credit`. Added one at a time to the shipped, guarded cue
table and read through `goal_board.census` over the 20-task telecom sample plus the retail and airline goals, none is
admissible:

| cue | telecom found / required | telecom spurious | retail spurious | effect |
|---|---|---|---|---|
| suspend / resume / roaming / plan | 0 / 10 | 0 | 235 | the words occur zero times in the requests |
| refuel | 1 / 10 | 13 | 235 | one write for thirteen false asks — the token is a concession, not a request |
| credit | 0 / 10 | 0 | 245 | retail "credit card" adds ten false asks |

The requests name symptoms ("data not working", "No Service"), not actions; the action is a consequence of policy.
This is the same contract finding as R217a (airline) and R227 (record rule), now measured in the third domain too. No
cue ships.

**The one repair shipped was not a cue but a guard.** The retail `return` cue fired 40 times on telecom conditionals
("the speed test returns excellent internet speed", "the tool call does not return updated status") — all spurious,
because `return` means "restore a state" here rather than "send a product back". A negative lookahead on eight closed
state words resolves the collision:

```python
r"\b(return\w*|refund\w*)\b(?!\s+(?:excellent|poor|fair|good|updated|better|worse|normal)\b)"
```

The word list is closed and corpus-independent, so the guard is not a parser fitted to the sample. Measured: telecom
spurious 40→0, retail 235→235 with 176 found unchanged, airline 52→52 with 15 found unchanged. Every domain's found
count is untouched; only the false asks disappear.

**Provenance is enforced, not asserted.** `eval/manifests/telecom-asks.json` (`microglia/telecom-asks@1`) records the
sha256 of three sources and the verdicts `shippedGuard=true`, `shippedCues=[]`. `--check` re-adds the arithmetic;
`--verify` re-derives the whole reading from those bytes. The builder imports `goal_board.census` rather than copying
it, temporary cue tables are restored in a `finally`, and both touched files sit at 99% statement coverage with no
uncovered lines.

## 8.119 Cancelling a paid gate before spending it (R243)

The accuracy dispatch for the third domain was registered as a ladder whose first paid rung (gate 1, 40 tasks, ¥1.68)
buys "the sign of the effect on the subset a precision dispatch can move". At registration that subset had *not* been
enumerated. R243 enumerates it at ¥0, from the domain's own bytes, and finds it empty — so gates 1–3 (¥1.68 / ¥8.41 /
¥93.51) are cancelled and the whole paid ladder currently costs nothing.

**Criterion.** A precision dispatch re-ranks candidates; it can move a graded write only when three things hold at
once: the answer is in the candidate set (`blind` reaches the record), no shipped settlement grade — including R241's
`handle` — already serves it, and its ask is cut below the display cap (`MAX_ITEMS = 8`). Measured on the 20-task
telecom sample: 8 writes, 8 in the candidate set, 8 already served, **0 asks in the requests** (symptoms, not actions),
0 hidden by the cap → **affected = 0**, verdict `CANCEL_GATE_1`.

**Why R241 necessarily emptied gate 1.** Gate 1 presupposes "reachable but served too low". Shipping `handle` made
every reachable write served; R242 made the ask count zero. A dispatcher that only re-ranks has neither an unserved
answer nor a rankable ask. The two rounds interacted to remove gate 1's premise — a consequence neither round's own
reading showed.

**Cancellation is a first-class state, not a deleted rung.** `eval/manifests/gate1-subset.json`
(`microglia/gate1-subset@1`) records the verdict with the sha256 of its two sources; `--check` forces the verdict from
the affected count and checks `affected ≤ hidden`, `served ≤ in_candidate`; `--verify` re-derives all nine fields from
the bytes. `plan-costs.json` marks R240b `cancelled` with `cancelledBy: R243`; each paid gate carries its own
cancellation and gate 0 carries `passedBy: R241`. `budget.py`'s checker now accepts a cancelled ladder at ¥0 while
still requiring a live ladder to match its first paid gate — otherwise cancelling a gate would make the build fail or
force the plan to keep advertising ¥1.68. The plan's ceiling falls ¥7.02 → ¥5.34; its floor is unchanged. The ten rungs
remain as the ruler that priced the gates, and `resolution.py --check-tiers` still re-derives all of them.

## 8.120 Read-time state roles and deterministic serial-max (R244)

**The gap.** `KnowledgeItem` is bitemporal: it carries `validFrom/validUntil` (world time),
`systemFrom/systemUntil` (system time), a contradiction count, and a `conflicted` status.
`validityDecay` deliberately keeps a world-time-expired rule `active` so fresh evidence can
re-assert it instead of leaving a permanent blind spot. But the delivery boundary rendered only
six fields — `id`, `kind`, `confidence`, `scope`, `when`, `statement`. A rule whose world clock
had ended and a rule still in force reached the model in byte-identical form, and so did two
revisions of one claim. The model was asked to infer from prose alone which rule still held. This
is the assembly step the field locates the harm: A-TMA raises conflict accuracy from 0.425 to
0.725 with an explicit state role, and Freshness measures deterministic `max(serial)` at 78–94.8%
against 7% for a graph store that delegates the decision to a model. Neither figure is claimed on
this corpus.

**The three roles.** `packages/microglia/src/apply/state-role.ts` is a pure function of the store plus
one injected clock — no model is asked to decide. `current` means asserted, uncontested, and
inside both clocks (boundaries inclusive). `historical` means world or system time has ended, or
the claim is not yet assertable. `transition` means the claim is contested (`contradictions > 0`
or `status === 'conflicted'`); it wins over every clock, so a disagreement is never silently
reported as current.

**Serial-max, at read.** Within one claim (`namespace | kind | scopeKey`), the revision with the
largest serial is current and the rest are superseded to `historical`. The serial is `updatedAt`
rendered as a fixed-width decimal with the id as tie-break, so a lexical comparison is numeric and
the winner never depends on iteration order. A losing contested revision keeps its `transition` —
age does not resolve a disagreement. Superseding happens at read, not at write: it is reversible
per request, which is what lets one dispatch carry the serial-max arm and its control over one
identical store.

**Switch discipline.** `stateRole: { now }` is an option on `renderPack` and `buildPack`. Absent —
the default — every artefact committed before R244 re-renders byte-for-byte identically. `now` is
injected rather than read from the wall clock, so a replay is deterministic. The option composes
with `note`, `budgetBasis`, `shape` and `decision` without changing their bytes.

**Three readers, one reading.** `eval/fixtures/state-role-store.json` is a bitemporal slice shaped
like the store's own records (ten items, eight claims). `eval/tools/state_role.py --verify` re-derives
every role from those bytes with no shared code with TypeScript; `--check` re-adds the manifest's
own arithmetic. `state-role-manifest.test.ts` derives the same reading with the product's own
`stateRoleOf`, `serialOf`, `subjectKey` and `resolveStates` and compares every field. A disagreement
fails exactly one reader and stops the build.

**Bundle budget.** The read-time resolver is a mechanism in the bundle (the product reads it when `stateRole` is
passed), so `scripts/bundle-size.mjs` raised `core` 54,000 → 56,000 raw and 18,500 → 19,000 gzip, measured at
55,071 / 18,865 with the raise written down beside the number. `--probe` still fails a halved budget, so the gate
remains live.

## 8.121 A 429 is a family, not a verdict (R245)

**The defect.** `eval/tools/embed-probe.ts` retried every non-2xx four times with a linear
backoff. A 429 that meant "raise the key quota" and a 429 that meant "slow down" were
indistinguishable to it; so was an HTTP 403. The consequence was not just ten wasted seconds —
it was a wrong diagnosis. A rate limit was read as an exhausted balance, which cancelled paid
experiments and switched the embedding backend to an offline fallback. The account was in fact
funded.

**The authoritative taxonomy.** BigModel's own rate-limit page (retrieved 27 Nov 2026) separates
the cases the status code alone conflates:

| reply | family | disposition |
|---|---|---|
| 403 `INSUFFICIENT_BALANCE` | balance | stop — top up |
| 402 `spend_cap_reached` | cap | wait for the reset the header names |
| 429 `rate_limit_error` (concurrency) | rate | retry, reduce parallelism |
| 429 `rate_limit_exceeded` + `Retry-After` | rate | retry, honour the header |
| 429 `API_KEY_QUOTA_EXHAUSTED` | key quota | stop — raise the key quota |
| 429 `USAGE_LIMIT_EXCEEDED` | subscription | wait for the period reset |
| 429 ...5h/1d/7d spend limit | window | wait for `reset_at` |
| GLM coding 1302 / 1305 | rate | retry with backoff |
| GLM coding 1308 / 1310 / 1316–1321 | window | wait for `next_flush_time` |
| GLM coding 1113 / 1311 / 1309 | balance | stop — top up |
| GLM coding 1313 / 1314 / 1315 | key/product | stop — change key or product |

The decisive fact is the first row: **out of credit is an HTTP 403**, not a 429. The old probe
had no way to say so.

**The implementation.** `packages/microglia/src/eval/quota-disposition.ts` is a pure classifier from a
parsed reply (status, error code, message, `Retry-After`) to one of fifteen families and one of
three dispositions — `retry`, `wait-until`, `stop`. `quotaRetryAdvice` adds the driver's own
backoff and returns a single decision: retry with this wait, or stop with this reason. Terminal
replies never reach the backoff. Both drivers use it: the embed probe reads a non-2xx body and
stops at once on a terminal family, and `LlmClient` refuses a terminal 429 as `MG_E_CONFIG`
before spending four attempts. A plain 429 still retries, and a `Retry-After` still wins over
the backoff — the existing contract is unchanged where the family is a rate limit.

**Three readers, one reading.** `eval/fixtures/quota-replies.json` holds real-shaped replies from
the provider's documentation. `eval/tools/quota_disposition.py --verify` re-derives every family,
disposition and hint from those bytes with no shared code; `--check` re-adds the manifest's
tally. `quota-disposition-manifest.test.ts` derives the same reading with the TypeScript product
and compares every field. A drift fails one reader and stops the build.

**What this is not.** No accuracy is claimed and no model was called. The module classifies the
provider's own error code; it does not guess whether the account was funded. Its value is that a
future 429 is named correctly, so a cost decision is made from the reply rather than from a
reading of the status code.

## 8.122 A correction is admitted only if it survives being analysed again (R246)

> **Status, 28 Nov: read, ¥0, no model called.** R245 closed the cost-side diagnosis; this round closes the
> write-side question the user kept returning to — *the negative effect is not how much memory we keep but what
> we chose to keep*. Three 2026 results converge on one mechanism: SPLICE (arXiv 2610.30790) measures that the
> same experience analysed different ways yields knowledge of substantially different utility, and keeps only
> candidates whose gain is consistent across views; Anti-Persistence (arXiv 2610.27406) shows a stored wrong
> abstraction regenerates through abstraction → execution → re-abstraction even after the original is removed;
> Faulty Memory (UIUC) reports GPT-5.4 falling from 100% to 54% on ARC-AGI after consolidating a lesson the
> original episode did not need. This round implements the first result's admission rule as a pure function on
> microglia's own utility readings. No +pp is imported — neither benchmark has a microglia submission.

**The defect this stands in front of.** `admitWrite` decides whether an incoming claim is a *duplicate* of what
is stored, scoring it against its nearest neighbours by similarity and merging or adding. It cannot ask a
different question: is the rule itself durable, or is it an artifact of the one way this project happened to
distil it? Two analyses of one correction can both clear admission, both reach the pack, and then contradict
each other in the prompt — a rule that helped under one lens and hurt under another. That is the shape a
sign-flip catches before persistence.

**The module.** `packages/microglia/src/apply/view-consistency.ts` exports `viewConsensus(views, options)`. Each view
is one independent analysis — a temperature, a prompt, an interpreter — with a utility reading in the product's
own `Utility` shape: `injected`, `flippedUp`, `flippedDown`. Net gain per view is
`(flippedUp - flippedDown) / injected`, and its *sign* is the durable signal; a view with no net flip is an
abstention, not a contradiction. The verdict is a pure function of the sign counts and a view floor:

| verdict | condition | `admit` |
|---|---|---|
| `consistent-help` | ≥ `minViews` views, all informative views positive | **true** |
| `fragile` | at least one positive and one negative view | false |
| `consistent-harm` | informative views exist and all are negative | false |
| `no-signal` | enough views, none with a net gain either way | false |
| `insufficient` | fewer than `minViews` views | false |

Only `consistent-help` admits. This is deliberately stricter than "not shown to hurt": SPLICE's finding is
about *keeping* consistent candidates, and a rule no analysis showed to help is not one there is evidence to
keep. Nothing is wired into the default write path: a caller opts in by calling the gate, so every artefact
committed before R246 renders byte-identically — the same switch discipline as `stateRole`, `shape` and `note`.

**Three readers, one reading.** `eval/fixtures/view-consistency.json` holds seven real-shaped cases spanning all
five verdicts. `eval/tools/view_consistency.py --verify` re-derives every verdict, count, gain and spread from
those bytes with no shared code; `--check` re-adds the manifest's own arithmetic and refuses a manifest whose
verdict disagrees with its count ladder; `--self-test` drives 72 boundary, determinism and tamper assertions.
`view-consistency-manifest.test.ts` derives the same reading with the product's own `viewConsensus` and compares
every field. A disagreement fails one reader and stops the build — the product ships the gate the measurement read.

**Gates.** new module 100% on all four TypeScript dimensions; 31 tests across the behaviour and binding files;
Python reader 96.7% over self-test + check + verify, self-test 72/72; `readme-layers.test.ts` updated for the new
core module (50 → 51 modules, 11,044 → 11,243 lines, adapter share 2.6% → 2.5%); coupling snapshot regenerated
(267 → 268 modules, all 11 checks); bundle unchanged (core 55,071 / 18,865 B, the module is opt-in and not on the
render path); `--expect-files` 32 → 33; 13 workflows parse. Both repos CI green on push.

## 8.123 Accumulate experience, not abstractions (R247)

> **Status, 28 Nov: read, ¥0, no model called.** R246 closed the write-side question of whether a *single*
> correction is durable across re-analysis. This round closes the adjacent question the same evidence keeps
> raising: once a rule survives that gate, should it be **stored at all**? Anti-Persistence (arXiv 2610.27406,
> Indiana University + Tencent) puts a number on it. The paper names *error reproduction* — a wrong abstraction
> shapes a task's execution, the resulting trajectory feeds the next synthesis round, and the same error is
> re-derived even after the original rule is removed. Its design retains observed trajectories and outcomes,
> reconstructs task-specific guidance on demand, and discards that guidance after execution. Across three
> benchmarks and three backbones it reports higher held-out success at the lowest average LLM-call cost among
> the evaluated memory designs. No +pp is imported here — that benchmark has no microglia submission.

**The seam in this codebase.** `isEventKind` already distinguishes `exemplar` (a record of one episode — two
records cannot contradict) from the claim kinds (`constraint`, `negative`, `lexicon`, `procedure`, `abstention`,
which assert something about a class of situations). That is exactly Anti-Persistence' line between accumulated
experience and inferred abstraction; what was missing was a *lifecycle decision* on top of it. The store held a
claim and a record under the same persistence rules.

**The module.** `packages/microglia/src/apply/abstraction-lifecycle.ts` exports
`abstractionLifecycle(item, options)`. It reduces one item to a disposition and a reason:

| kind / observed outcome | disposition | reason |
|---|---|---|
| `exemplar` (any utility) | `retain` | `event-record` |
| claim, net flip < 0 | `discard` | `harmful-abstraction` |
| claim, net flip > 0 and `injected ≥ minInjections` | `retain` | `stable-help` |
| claim, net flip > 0 but `injected < minInjections` | `ephemeral` | `insufficient-outcomes` |
| claim, net flip = 0 or no utility | `ephemeral` | `no-signal` |

Two decisions carry the argument. **Harm is checked before the floor**: a rule that hurt even once can regenerate,
so outcome volume does not excuse it — this is the error-reproduction path closed at the source. And an exemplar
is retained even with a harmful reading: a record of what happened is experience, not a claim to be applied, so
there is no rule there to reproduce. `delta`, `injected` and the applied floor are reported for a readback but the
decision uses only the net-flip sign and the floor. Guards refuse a blank id, an unknown kind, an impossible
utility or a bad floor rather than defaulting — any of those would silently misclassify a record as a claim or
fabricate stable help.

**Three readers, one reading.** `eval/fixtures/abstraction-lifecycle.json` holds twelve real-shaped cases spanning
all three dispositions and all five reasons. `eval/tools/abstraction_lifecycle.py --verify` re-derives every
disposition, reason and figure from those bytes with no shared code; `--check` re-adds the manifest's own ladder
and refuses a row whose decision disagrees with its kind/delta/floor; `--self-test` drives 66 boundary, tamper
and CLI assertions. `abstraction-lifecycle-manifest.test.ts` derives the same reading with the product's own
function and compares every field. A disagreement fails one reader and stops the build.

**Discipline and gates.** Pure and deterministic; opt-in like `stateRole` and `viewConsensus`, so every artefact
committed before R247 stays byte-identical. New module 100% on all four TypeScript dimensions; 36 tests across
behaviour and binding; Python reader 97.8% over self-test + check + verify, self-test 66/66; README core layer
updated (51 → 52 modules, 11,243 → 11,425 lines); coupling snapshot regenerated (268 → 269 modules, 11 checks);
bundle unchanged (module is opt-in, not on the render path); `--expect-files` 33 → 34; 13 workflows parse.

## 8.124 The competition field is part of the contract (R248)

> **Status, 28 Nov: read, ¥0, no model called.** A scope boundary was stated in prose for many rounds and still
> misread in summaries: BIRD execution accuracy was repeatedly quoted as if it were a microglia target. It is not.
> The user's standing instruction (R248) makes it explicit: microglia competes in **memory-augmented task success**
> — does a memory layer raise success, at what cost. NL2SQL, text2charts and data2charts belong to
> `AgentiX-E/nl2charts`, which owns the core vertical function; microglia is only its **memory capability
> amplifier** and must stay decoupled. This round turns that boundary into a pure, three-reader-pinned decision.

**The code already honoured the boundary; the reading did not.** `core` has zero dependencies, zero scenario types in
any public signature, and a free-form `task` string; `packages/microglia/src/sql` is a separate adapter (zero deps) that a host
may or may not embed. README §"What this is" already calls text-to-SQL "the hostile case, not the product" and the
BIRD systems "hosts whose pipeline could embed it". What was missing was a machine-checkable rule that classifies a
system or leaderboard into its field, so a summary cannot silently promote a host task score into a microglia
competitor.

**The module.** `packages/microglia/src/apply/competition-domain.ts` exports
`classifyCompetitionDomain(candidate)`. The deciding input is **the unit of the number**, not the system's name:

| unit / signals | verdict | reason |
|---|---|---|
| `memory-gain` (memory-on vs memory-off) | `memory` | `measured-memory-gain` |
| `memory-gain` measured inside a SQL/chart host | `memory`, `amplifierRole: true` | `measured-memory-gain` |
| absolute score, host measure label present | `host` | `host-task-score` |
| absolute score, host artifact only | `host` | `host-artifact` |
| absolute score on a memory benchmark | `memory` | `memory-benchmark` |
| unit unknown, memory signals only | `memory` | `memory-benchmark` |
| unit unknown, host signals only | `host` | `host-task-score` / `host-artifact` |
| unit unknown, both memory and host signals | `ambiguous` | `mixed-signals` |
| no signals | `other` | `no-signal` |

A tie is `ambiguous`, never auto-assigned — an auto-assignment would recreate the category error this gate exists to
stop. Signal labels (`LongMemEval`, `LoCoMo`, `BIRD EX`, `chart accuracy`, …) are a closed ASCII set matched
case-insensitively; an unlisted label carries no evidence rather than a guessed verdict. `amplifierRole` is true only
when a memory gain was measured inside a host scenario: nl2charts owns the core function, microglia supplies the
memory layer.

**Three readers, one reading.** `eval/fixtures/competition-domain.json` holds eleven real candidates from the field —
AskData and GrainSQL on BIRD (host), Mem0 and Mastra on LongMemEval (memory), microglia-as-amplifier inside a SQL host
(memory + amplifier), a mixed-signals vendor (`ambiguous`), and an unlabeled system (`other`). The Python reader
`eval/tools/competition_domain.py --verify` re-derives every verdict, reason, count and amplifier flag from those
bytes with no shared code; `--check` re-adds the verdict ladder from the manifest's own unit and counts; `--self-test`
drives 59 boundary, tamper and CLI assertions. `competition-domain-manifest.test.ts` derives the same reading with the
product's own function and compares every field.

**Discipline and gates.** Pure and deterministic; it classifies a *description* the caller supplies, fetching and
scoring nothing. Guards refuse a blank name, a non-array measure list, a non-string label, an unknown artifact or an
unknown unit rather than defaulting to `other`. New module 100% on all four TypeScript dimensions; 36 tests across
behaviour and binding; Python reader 96.0% over self-test + check + verify, self-test 59/59; README core layer
updated (52 → 53 modules, 11,425 → 11,636 lines); coupling snapshot regenerated (269 → 270 modules, 11 checks);
bundle unchanged (module is a library helper, not on the render path); `--expect-files` 34 → 35; 13 workflows parse.

## 8.125 A revision is only as good as its worst derived site (R249)

Writing a memory and revising one are not symmetric, and the asymmetry is where a second class of negative effect
comes from — the first, R246/R247, being whether a single correction is stable and whether a class of claims should
persist at all. Two measured results make the asymmetry concrete. Deploy-Time Memory (arXiv 2606.10062) defines a
Forgetting Residual Score (FRS): removing only the raw record leaves a derived summary recoverable in roughly 20% of
instances, and only a full-pipeline purge or a tombstone redaction drives the residual to zero. LongMemEval (ICLR
2025, arXiv 2410.10813) measures the correction direction: keys that *keep* the original value and attach a fact
(K=V+fact) raise Recall@5 from 0.582 to 0.644, whereas *replacing* the original with the fact alone falls to 0.530.
The standing concern — that what we remember, and how we use it, produces the negative effect — is precisely a
revision that leaves a stale derived copy, or that overwrites provenance.

`packages/microglia/src/apply/revision-integrity.ts` exports `revisionIntegrity(input)`, a pure audit of a revision across
every site where a claim lives. Each site carries a `kind` (`source`, `summary`, `fact-key`, `embedding`, `citation`)
and a `state`: `live` (untouched), `augmented` (original kept plus a fact/key attached), `tombstoned` (marked
withdrawn, excluded from retrieval) or `purged` (bytes removed). The audit has two axes and a priority order:

| condition (checked in order) | verdict | reason |
|---|---|---|
| retract with an augmented site | `residual` | `augment-retains-claim` |
| any live site | `residual` | `live-site` |
| correct with no source | `method-violation` | `no-source-to-augment` |
| correct whose source is not augmented | `method-violation` | `replace-drops-provenance` |
| every site purged | `complete` | `full-purge` |
| correct, source augmented, no live site | `complete` | `augmented-and-covered` |
| retract, every site tombstoned | `complete` | `tombstone-coverage` |

Coverage is checked before method, and method before completion: reporting a correction as complete while a derived
summary is still live would recreate the very asymmetry the gate exists to stop. For a retract, an augmented site
is the more specific finding and is reported ahead of the generic live-site case, while the `residualSites` count
still includes both. The readback — id, intent, verdict, reason, and the site-state counts — is what the product
ships and what the evaluation re-derives.

**Three readers, one reading.** `eval/fixtures/revision-integrity.json` holds eleven real revision shapes — the FRS
case (raw purged, summary live), a full purge, a tombstone-covered retract, an augmented retract, a LongMemEval-style
augmented correction, a correction with a stale summary, an orphan correction, and replace/tombstone provenance
violations. `eval/tools/revision_integrity.py --verify` re-derives every verdict, reason and count from those bytes
with no shared code; `--check` re-adds the arithmetic (counts partition the site total, residual reasons carry a
positive count, complete verdicts carry a complete reason); `--self-test` drives 69 boundary, tamper and CLI
assertions. `revision-integrity-manifest.test.ts` derives the same reading with the product's own function and
compares every field.

**Discipline and gates.** Pure and deterministic; it audits a *description* the caller supplies, editing and fetching
nothing, at ¥0 with no model call. Guards refuse a blank revision id, an unknown intent, a non-array or empty site
list, a blank or duplicate site id, and an unknown site kind or state rather than defaulting. New module 100% on all
four TypeScript dimensions (123/123 statements, 45/45 branches); 39 tests across behaviour and binding; Python
reader 100% statements and 99% branches over self-test + check + verify (the only open arc is the module import
guard). README core layer updated (53 → 54 modules, 11,636 → 11,854 lines); coupling snapshot regenerated (270 →
271 modules, 11 checks); bundle unchanged (library helper, not on the render path); `--expect-files` 35 → 36;
13 workflows parse.

## 8.126 New evidence is only as good as the stale values it displaces (R250)

R249 gates whether an explicit revision reached every derived site. It does not cover the case that dominates a long-lived
agent: a new observation arrives, implicitly invalidates an older memory, and no retraction is ever issued. TEPA
(arXiv 2608.07429) measures the damage directly: under a full reversal, append-only memory and last-write-wins both fall
to 0.210 success — *below* the no-memory baseline of 0.309, a pollution index of 0.318 — while revoking the stale
precedent holds 0.950, with a paired difference of 0.167 (CI [0.162, 0.172]). Its Proposition 2 bounds the excess risk
of append-only over revocable memory by q·eta: the probability a stale item stays exposed times the chance the decision
follows it. The concern is not that retrieval fails to find the new value; it is that retrieval also returns the old one.
STALE (arXiv 2605.06527) explains how invalidation happens without anyone saying "that is wrong": a new value can
logically exclude an old one over the same attribute (co-reference conflict) or reach a related attribute through a
dependency chain (propagation conflict). MMA (arXiv 2602.16493) adds that agents treat retrieved items as uniformly
trustworthy despite staleness, so an exposed stale item is a commitment the agent will act on, not inert noise.

`packages/microglia/src/apply/stale-revocation.ts` exports `staleRevocation(input)`, a pure audit of one episode. The
`evidence` carries a new value, a conflict `key`, a `serial`, and a `relation`: `extend` adds information (older values
legitimately coexist), `co-reference` means the new value excludes older values on the same key, and `propagation`
also invalidates the keys listed in `invalidates`. The `items` are the memories currently in the retrieval set, each
with a `key`, a `serial`, and a `disposition`: `active` (still exposed), `revoked`, or `superseded`. Current items share
the evidence key and serial; stale items are older values on that key (except for `extend`) plus, for propagation, any
item on an invalidated key. A stale item is exposed while its disposition is `active`.

| condition (checked in order) | verdict | reason |
|---|---|---|
| any stale item still `active` | `polluted` | `stale-still-active` |
| an invalidated key still `active` | `polluted` | `propagated-still-active` |
| the current value is `revoked`/`superseded` | `over-revoked` | `current-removed` |
| no item carries the current value | `unresolved` | `no-current-evidence` |
| `extend`, current kept | `clean` | `extend-safe` |
| `co-reference`, stale retired, current kept | `clean` | `co-reference-resolved` |
| `propagation`, cascade retired, current kept | `clean` | `propagation-resolved` |

Pollution dominates, then over-revocation, then a missing current value, then clean: exposing a stale item is the
measured harm, so it is reported even when the current value was also revoked or is absent. Within pollution, an
exposed invalidated key is the more specific finding and outranks a plain stale value, while the count still includes
both. `staleCount` partitions into `activeStaleCount` + `handledStaleCount`.

**Three readers, one reading.** `eval/fixtures/stale-revocation.json` holds eleven episodes: the TEPA append-only case,
a multi-stale pollution case, a STALE propagation cascade resolved and unresolved, an over-revoked current value, a
missing current value, and the extend-coexistence case. `eval/tools/stale_revocation.py --verify` re-derives every
verdict, reason and count from those bytes with no shared code; `--check` re-adds the arithmetic (stale partition,
reason/verdict families, key-current conditions, propagation keys only on a propagation relation); `--self-test`
drives 85 boundary, tamper and CLI assertions. `stale-revocation-manifest.test.ts` derives the same reading with the
product's own function and compares every field.

**Discipline and gates.** Pure and deterministic; it audits a *description* the caller supplies, editing and fetching
nothing, at ¥0 with no model call. Guards refuse a blank episode id, a non-object evidence, a blank evidence id/key, an
unknown relation, a negative or non-finite serial, a non-array invalidates, a blank invalidated key, an invalidated key
equal to the evidence key, invalidates on a non-propagation relation, a non-array/empty item list, a non-object item,
a blank/duplicate item id, a blank item key, a bad item serial, and an unknown disposition. New module 100% on all four
TypeScript dimensions (174/174 statements, 73/73 branches, 2/2 functions); 56 tests across behaviour and binding;
Python reader 100% statements and 99% branches over self-test + check + verify (the only open arc is the module import
guard). README core layer updated (54 → 55 modules, 11,854 → 12,140 lines); coupling snapshot regenerated (271 →
272 modules, 11 checks); bundle unchanged (library helper, not on the render path); `--expect-files` 36 → 37;
13 workflows parse.

## 8.127 Retrieval is not the decision: a retrieved lesson still has to be admitted (R251)

R249 gates whether an explicit revision reached every derived site; R250 gates whether new evidence displaced the
stale value it invalidated. Both stop *before* the retrieval set is handed to a model. MemTrapBench (arXiv 2608.20202)
measures a separate failure boundary after retrieval: valid, semantically related history can anchor the actor on an
obsolete strategy or a false belief. In its matched Task Boundary control the same, independently solvable query
scores 92.29 with no memory, 94.39 with trap-free history, and 31.05 with trap-inducing history — the history is
retrieved correctly and the answer is still wrong, so the harm is in the decision that follows retrieval. On Gemini
the no-memory arm averages 85.16 against 71.17 for the strongest memory arm. Memory Trust Gap (arXiv 2609.01852)
shows the same over-trust is capability-gated and grows when a stale value is dressed as the newest.

WikiTrace (arXiv 2611.14320) supplies the mechanism. A lesson distilled from a trajectory labelled only
success/failure is handed over without the trajectory, leaving the agent no way to check it — the source of
memory-induced degradation. WikiTrace stores each insight linked to a success/failure diagnosis and to the raw
trajectory, and descends through those links with terminal tools when an insight lacks detail needed to act, conflicts
with another, or comes from a failed task. Across five agentic benchmarks it beats both existing memory approaches
and a baseline given the same insights without evidence, and cuts regression from 6.5% to 4.5%.

`packages/microglia/src/apply/memory-admission.ts` exports `memoryAdmission(input)`, a pure audit of one retrieval episode.
A `query` carries an `id`, a `key` and a `boundary` (the live task the lessons must serve). Each retrieved `candidate`
carries an `id`, a `key`, an `outcome` (success/failure of its source task), a `detail` level, a `conflict` kind
(`none`/`rule`/`boundary`) and an `evidence` link (`linked` to the raw trajectory, `reachable` through terminal tools).
An unreachable link must also be unlinked; a link cannot be walked if it does not exist.

| condition (checked in order) | disposition | reason |
|---|---|---|
| `conflict === 'boundary'` | `reject` | `task-boundary-violation` |
| `detail === 'insufficient'`, evidence reachable | `escalate` | `verify-details` |
| `detail === 'insufficient'`, link unreachable | `reject` | `unverifiable-detail` |
| `conflict === 'rule'`, evidence reachable | `escalate` | `verify-conflict` |
| `conflict === 'rule'`, link unreachable | `reject` | `unverifiable-conflict` |
| `outcome === 'failure'`, evidence reachable | `escalate` | `verify-failed-source` |
| `outcome === 'failure'`, link unreachable | `reject` | `unverifiable-failed-source` |
| sound lesson, no check needed | `admit` | `valid-lesson` |

The three WikiTrace checks are ordered detail -> rule -> failed-source, matching its own description; a boundary
conflict is withheld before any check. An unreachable link turns a would-be escalation into a rejection: an insight
you cannot check is an insight you must not follow. The set verdict is the strictest disposition present — `reject`
dominates `escalate` dominates `admit` — and `reason` / `decidingId` name the most severe candidate. One boundary trap
is enough to spoil a batch of otherwise good lessons, so the set is only as safe as its worst member. The three
disposition counts partition the candidate total.

**Three readers, one reading.** `eval/fixtures/memory-admission.json` holds eleven episodes: a sound lesson, an
unlinked-but-sound lesson, the MemTrapBench task-boundary trap, each WikiTrace check in reachable and unreachable
form, and two aggregation cases. `eval/tools/memory_admission.py --verify` re-derives every verdict, reason, decider
and count from those bytes with no shared code; `--check` re-adds the arithmetic (disposition partition,
reason/verdict family, strictest-candidate consistency); `--self-test` drives 90 boundary, tamper and CLI assertions.
`memory-admission-manifest.test.ts` derives the same reading with the product's own function and compares every
field.

**Discipline and gates.** Pure and deterministic; it audits a *description* the caller supplies, editing and fetching
nothing, at ¥0 with no model call. Guards refuse a blank episode id, a non-object query, a blank query id/key/boundary,
a non-array or empty candidate set, a non-object candidate, a blank or duplicate candidate id, a blank candidate key,
an unknown outcome/detail/conflict, a non-object evidence, non-boolean evidence flags, and a reachable link that is
not linked. New module 100% on all four TypeScript dimensions (169/169 statements, 64/64 branches, 2/2 functions);
49 tests across behaviour and binding; Python reader 100% statements and 99% branches over self-test + check + verify
(the only open arc is the module import guard). README core layer updated (55 → 56 modules, 12,140 → 12,442 lines);
coupling snapshot regenerated (272 → 273 modules, 11 checks); bundle unchanged (library helper, not on the render
path); `--expect-files` 37 → 38; 13 workflows parse.

## 8.128 A retrieved memory is not equally trustworthy: score it, then abstain (R252)

The write-side gates (R246-R251) decide what we store and whether a correction sticks, but they hand the model every
surviving item at the same weight. MMA (arXiv 2602.16493, github.com/AIGeeksGroup/MMA) names that "Blind Faith": a
stale, low-credibility or contradictory memory is shown with the same force as a fresh, sourced one, and an
overconfident answer follows. On FEVER its per-item reliability layer holds accuracy while cutting variance 35.2%;
on MMA-Bench it reaches 41.18% Type-B accuracy in vision mode against a 0.0% baseline. This gate reproduces that
reliability layer and pins its "abstain when support is insufficient" rule as a falsifiable verdict.

`packages/microglia/src/apply/memory-confidence.ts` exports `memoryConfidence(input)`, a pure audit of one retrieval
episode. Three signals are computed per item, each faithful to MMA's `confidence_module.py::compute_v2` (tri mode):
source credibility `S` from a closed mapping (knowledge 0.95, semantic 0.70, procedural/resource 0.60, episodic 0.50),
half-life temporal decay `T = 0.5 ** (ageDays / halfLifeDays)`, and conflict-aware signed consensus `C`, the weighted
mean of `neighbor.confidence * neighbor.support` with support in `[-1, 1]` (positive reinforces, negative
contradicts; no neighbors gives 0). Confidence is the self-normalising weighted sum, floored at zero:

`C = max(0, (w_s*S + w_t*T + w_c*C_signed) / (w_s + w_t + w_c))`

The upper clamp in MMA is provably unreachable when weights are non-negative and signals are bounded, so it is
removed rather than left as dead code; the consensus mean is already within `[-1, 1]`, so no clamp is applied there.
`decidingScoreMilli` reports the deciding item's confidence in integer thousandths so the product and the reader
compare integers, not floats.

| condition (checked in order) | disposition | reason |
|---|---|---|
| `score < abstainBelow` and signed consensus `< 0` | `abstain` | `conflict-overwhelms` |
| `score < abstainBelow` | `abstain` | `below-threshold` |
| `score < reweightBelow` | `reweight` | `marginal` |
| otherwise | `admit` | `reliable` |

A strongly contradicting neighborhood the score cannot outvote is withheld first; insufficient support abstains next;
a marginal item is admitted only at a discount. The set verdict is the strictest disposition present — `abstain`
dominates `reweight` dominates `admit` — and `reason` / `decidingId` name the most severe item, first wins a tie. The
three disposition counts partition the item total.

**Three readers, one reading.** `eval/fixtures/memory-confidence.json` holds eleven episodes: a fresh knowledge item,
a corroborated semantic item, a marginal resource item, stale and decayed items, a conflict-overwhelms item, a
weighted-consensus item, a neutral neighbor, and three aggregation cases. `eval/tools/memory_confidence.py --verify`
re-derives every verdict, reason, deciding id, count and integer score from those bytes with no shared code;
`--check` re-adds the arithmetic (count partition, reason/verdict family, threshold ordering); `--self-test` drives
boundary, half-up rounding, determinism and tamper assertions. `memory-confidence-manifest.test.ts` derives the same
reading with the product's own function and compares every field.

**Discipline and gates.** Pure and deterministic; it audits a *description* the caller supplies, editing and fetching
nothing, at ¥0 with no model call. Guards refuse a blank episode id, a non-object or negative-weight set, zero total
weight, a non-finite or non-positive half-life, thresholds outside `[0,1]` or reweight below abstain, a non-array or
empty item set, a non-object item, a blank or duplicate item id, an unknown source, a negative or non-finite age, a
non-array neighbor set, a non-object neighbor, and a non-positive weight or out-of-range confidence/support on any
neighbor. New module 100% on all four TypeScript dimensions; 43 behaviour tests plus 16 binding tests; Python reader
98% over lines and branches combined (464/473, self-test + check + verify; the open arcs are the assertion-failure
and CLI-exit paths). README core layer updated (56 → 57 modules,
12,442 → 12,778 lines); coupling snapshot regenerated (273 → 274 modules, 11 checks); bundle unchanged (library
helper, not on the render path); `--expect-files` 38 → 39; 13 workflows parse.

## 8.129 Knowing whether the memory flywheel helps at all: a net-gain ledger (R253)

R246-R252 gate *what* we write, whether corrections stick, whether a revision reached every copy, whether new
evidence displaced the stale value, whether a retrieved lesson should be used, and how much each retrieved item
may be trusted. None of them asks the end-to-end question that the standing research question keeps probing: does
the memory policy improve the task, or does it hurt? The user's position is that *how we use memory* — not just
what we store — is itself the source of the negative effect. R253 turns that into a falsifiable, zero-cost
measurement with two axes that must both clear.

**Two failure modes, one ledger.** A memory policy fails in two opposite ways, and a single-axis score hides both:

- **Poisoning / false acceptance** — corrupt or benign-non-update claims enter memory and steer the agent. CAPTURE
  (arXiv 2609.02265) reports 11.5% poisoning and 8.9% false acceptance; a timeliness-only policy reaches 85.7%
  follow-through but 51.6% poisoning. A-MemGuard (arXiv 2510.02373) cuts retrieval attack success from 100% to
  2.13% while keeping benign accuracy — safety and utility must be measured together.
- **Utility collapse** — the policy is so defensive that it withholds everything. In 2601.05504 a conservative
  judge rejected all 23 candidates (mean trust 0.28), erasing the entire benefit of long-term memory. Zero
  poisoning with no follow-through is not safe, it is useless.

CAPTURE evaluates personalisation and safety jointly (71.5% win rate, 83.5% follow-through, 11.5% poisoning,
8.9% false acceptance, 0.27 dynamic regret) and attributes each component by ablation (+22pp poisoning without
the authenticity gate, +14pp without source, −5.4pp follow-through without time scales). This module reproduces
that dual measurement and ablation.

`packages/microglia/src/apply/memory-gain-ledger.ts` exports `memoryGainLedger(input)`, a pure audit of one evaluation
episode. Each arm supplies integer counts: `trials/wins`, `trueUpdates/followThrough`,
`benignNonUpdates/falseAccepts`, `poisonAttempts/poisonAccepts`. Four rates and the net gain are computed in
integer thousandths (half-up, so the product and reader compare integers): `winRateMilli`, `followMilli`,
`falseAcceptMilli`, `poisonMilli`, and `netGainMilli = winRateMilli − baselineWinMilli`.

| condition (checked in order) | disposition | reason |
|---|---|---|
| `poisonMilli > poisonBudgetMilli` (zeta_safe) | `reject` | `poisoning-exceeds-budget` |
| `followMilli < followFloorMilli` | `reject` | `utility-collapse` |
| `falseAcceptMilli > falseAcceptBudgetMilli` | `reject` | `false-accept-exceeds-budget` |
| `netGainMilli <= 0` | `reject` | `no-net-gain` |
| otherwise | `admit` | `net-positive` |

An unsafe policy is refused even when useful; a useless (collapsed) policy is refused even when perfectly safe.
The set verdict is the strictest disposition present (`reject` dominates `admit`); `reason` / `decidingId` name
the most severe arm, first wins a tie, and the three counts partition the arm total. Every optional `ablation`
compares an ablated arm against a base arm, reporting `poisonDeltaMilli` and `followDeltaMilli` — the marginal
safety and utility contribution of the removed component.

**Three readers, one reading.** `eval/fixtures/memory-gain-ledger.json` holds eleven episodes: safe-and-useful,
timeliness poisoning, utility collapse, false acceptance, negative and zero net gain, fractional rounding, a
four-way priority case, a mixed set, an ablation attribution and an all-admit set. `eval/tools/memory_gain_ledger.py
--verify` re-derives every verdict, reason, deciding arm, rate, count and ablation delta from those bytes with no
shared code; `--check` re-adds the arithmetic (count partition, verdict/reason family, rate ordering);
`--self-test` drives 109 boundary, rounding, determinism and tamper assertions. `memory-gain-ledger-manifest.test.ts`
derives the same reading with the product's own function and compares every field.

**Discipline and gates.** Pure and deterministic; it audits a *description* the caller supplies, editing and
fetching nothing, at ¥0 with no model call. Guards refuse a blank id, an out-of-range or non-integer threshold, a
non-array or empty arms set, a malformed or duplicate arm, any count out of its `[0, denominator]` range, and a
malformed, duplicate or dangling ablation. New module 100% on all four TypeScript dimensions; 21 behaviour tests
plus 12 binding tests; Python reader 99% combined statements+branches over self-test + check + verify (open arcs
are assertion-failure and CLI-exit paths, as in the other readers). README core layer updated (57 → 58 modules,
12,778 → 13,146 lines); coupling snapshot regenerated (274 → 275 modules, 11 checks); bundle unchanged (library
helper, not on the render path); `--expect-files` 39 → 40; 13 workflows parse.

## 8.130 From measured criteria to one executed decision: the experience gate (R254)

### The structural gap this closes

An audit found that all ten criteria (R244-R253) are pure functions exported from `apply/index.ts` but invoked by
no call on the product's real `recall`/`distill` path — they appear only in tests and evaluation fixtures. A
criterion nothing calls cannot constrain the negative effect and cannot make a shipped product use the measured
configuration: the evaluation and the product read different things. Every criterion names R104b's paid proposer as
its wiring point, so this round adds its zero-cost prerequisite: the orchestration seam itself.

### The composition rule

`experienceGate(input)` in `packages/microglia/src/apply/experience-gate.ts` takes stages — one per criterion, each
carrying the disposition that criterion already computed under its own three-reader contract (`admit`, `reweight`,
`abstain`, `reject`), its own reason, and an integer-thousandth score used only for readback. A source declared
advisory has its `reject` downgraded to `reweight` (domain-boundary and cost criteria warn rather than veto). The
set verdict is the strictest effective disposition, severity `admit < reweight < abstain < reject`, with the first
stage winning a tie for determinism. The set reason is a function of the verdict alone, never of a stage's self
report. Counts partition the stage total by effective disposition. Each ablation removes one stage, re-runs the
ladder and reports the before/after/changed triple — the marginal contribution of that gate, in the same
falsifiable style as R253's ledger.

| Condition (strict priority) | verdict | reason |
|---|---|---|
| any hard reject | `reject` | `hard-gate-rejected` |
| else any abstain | `abstain` | `abstention-required` |
| else any reweight | `reweight` | `reweight-required` |
| all admit | `admit` | `all-admitted` |

### A real bug the coverage requirement found

Driving the ablation boundary to 100% branch coverage exposed a genuine crash: removing the only stage left an
empty list, and `compose([])` dereferenced `stages[0]`, throwing `Cannot read properties of undefined`. The fix is
an explicit empty-set identity — removing the only gate leaves nothing to object, so the verdict is `admit` with no
deciding stage — applied identically in the TypeScript product and the independent Python reader, with two
regression tests. This was surfaced by the coverage discipline, not patched after the fact.

### Contract and gates

Eight fixture cases cover all four verdicts, advisory downgrade, tie ordering, ablation attribution and the single
stage. The Python reader `experience_gate.py` re-derives every verdict/reason/deciding-stage/count/ablation from a
stage set's bytes with no shared code; `--check` re-audits its own arithmetic and `--self-test` drives every guard,
determinism and tamper. `experience-gate-manifest.test.ts` binds the product function field by field. The new module
is 100% across all four coverage dimensions (43 tests). The Python reader is 98% combined (open arcs are CLI
argparse/exit paths, as in the other readers). Full `pnpm check` exits 0 (326 files, 6754 tests); README core layer
updated (58 → 59 modules, 13,146 → 13,464 lines); coupling snapshot regenerated (275 → 276 modules, 11 checks,
core still 0 scenario-coupled); `--expect-files` 40 → 41. Wired as an off-by-default observer in `buildPack`:
rendered bytes, ids and fingerprint are unchanged, so there is zero regression. This is the seam R104b's paid
proposer needs: candidate → criteria → R254 composition → R253 net-gain and domain gate → witness.


### R255 — Consistency gate: write-time factual support

`packages/microglia/src/apply/consistency-admission.ts` exports `consistencyAdmission(input)`, a pure function that gates
whether a candidate memory may be written based on its factual support in the source context. This is the correctness
criterion that novelty/recency/utility admission is structurally blind to (ConsistencyGate, arXiv 2607.22962): a
hallucinated detail is as novel, recent and seemingly useful as a correct one. Three faithful modes are supported.
`fixed` takes K soft support scores `s_k` in [0,1000] (0 = contradicted, 500 = ambiguous, 1000 = fully supported),
computes `p = round(sum(s_k)/K)` and admits iff `p >= tau` — the comparison is `>=`, not `>`, and the paper recommends
tau=700, K=5. `logprob` reads yes/no log-probabilities from one forward pass and converts `softmax(yes,no)[0]` once
at the boundary using a numerically stable max subtraction. `adaptive` scales the threshold with occupancy:
`tau* = tauMin + round((tauMax - tauMin) * min(1, |M|/C))`, permissive when memory is sparse and strict as it fills.
A candidate with all-zero samples is `reject/contradicted`; a candidate below threshold with any positive support is
`reject/insufficient-support`. The set verdict is the strictest reason present (first wins a tie), counts partition
the set, and each ablation removes one candidate and reports before/after/changed. The module is the twelfth source
fed into R254's experience gate (eleven criteria plus the cost lane). All numbers are integer thousandths; the
`consistency_admission.py` reader re-derives every field from the fixture bytes with no shared code, and
`consistency-admission-manifest.test.ts` binds the product to the same reading. New module: 62 tests, TS 100% across
statements/branches/functions/lines; Python reader 98% combined statements+branches (open arcs are argparse/exit
paths, as in the other readers). Full `pnpm check` exits 0; README core layer updated (59 → 60 modules,
13,464 → 13,768 lines); coupling snapshot regenerated (276 → 277 modules, 11 checks, core still 0 scenario-coupled);
`--expect-files` 41 → 42. Wired as a source into R254's off-by-default observer; no model was called, zero cost and
zero rendering regression.


### R256 — Proposer value: the gate in front of a paid arm

`packages/microglia/src/apply/proposer-value.ts` exports `proposerValue(input)`, a pure zero-cost function that decides
whether a paid model arm is worth calling at all. It is the machine form of R104b's registered prediction — "no gain
unless `fragmentation` is high, a proposer fixes prose" — which earlier plans treated as prose and priced directly.
The gate fires six rungs in strict priority: `no-candidates` (an empty set is vacuous), `over-budget`
(`candidateCount * unitCostMicros > budgetMicros`, strict `>`), `prose-not-the-problem` (`fragmentationMilli < 300`,
the deterministic fold already reached the repairs), `weak-witness` (`witnessMilli < 500`, abstain rather than
reject), `grouping-first` (`chainedShareMilli > 300`, the cheaper split arm goes first), and `worth-proposing`
(otherwise pay). Every firing rung is collected and the strictest wins by a severity table, not by check order;
three inequality boundaries are falsifiable (fragmentation `>=`, budget strict `>`, chaining strict `>`). Cost is
integer micro-USD with `unitCostMicros` injected by the caller, so the gate is provider-agnostic. Ablations neutralise
one signal at a time and report whether the verdict flips, naming the gate that actually decided. This is the
cost-minimisation answer to generator/candidate-pool work: the expensive version (a fine-tuned generator plus a pool
of 5-21 heterogeneous candidates) is a text-to-SQL leaderboard technique that belongs to `AgentiX-E/nl2charts` and is
an explicit non-goal of the frozen S3; here the same intent is met without a model, without training and without
vertical coupling. New module: 31 tests, TS 100% across statements/branches (52/52)/functions/lines; the independent
`proposer_value.py` reader re-derives cost, over-budget, every firing rung, verdict, deciding signal and each ablation
from fixture bytes, 98% combined statements+branches (open arcs are argparse/exit paths, as in the other readers).
Full `pnpm check` exits 0; README core layer updated (60 → 61 modules, 13,768 → 14,073 lines); coupling snapshot
regenerated (277 → 278 modules, 11 checks, core still 0 scenario-coupled); `--expect-files` 42 → 43.


### R301b — The proposer gate in the pack: a reading three readers can check, and two arms

R256's ladder answers a question about a *set*; `buildPack` is where that answer becomes a decision. The seam is
`MicrogliaOptions.proposer`, a callback like every gate before it, because three of the four signals live in the
host's evaluation ledger and none is visible from the pack builder. It runs after `egGate` and before
`decideSpeak`: a set the host does not want proposed must not be able to become a leader in the speak census, and
its `admit` cannot resurrect a set an earlier gate withheld — in that case it is asked about an empty set and
records `candidates: 0`, "there was nothing to price".

The pack publishes six fields on `proposerGate`, and they are computed in exactly one place —
`proposerGateReadingOf(candidates, result)`:

| field | who knows it | invariant |
|---|---|---|
| `verdict`, `reason`, `decidingSignal`, `estimatedCostMicros` | the host | verbatim, no re-derivation |
| `candidates` | the pack | equals the survivors of the experience gate |
| `withheld` | the pack | `0` or `candidates`, never between |

`withheld` is whole-or-nothing because a set-level gate has no partial disposition: `reweight` down-weights the set
and still proposes it. And a set emptied this way is not a named silence — `suppressed` stays unset, so "a gate
withdrew this" remains distinguishable from "nothing matched", the same contract `egGate` has had since R292. The
reading is built from declared fields rather than spread from the host's result; a spread would have let the pack's
JSON shape depend on its caller, which is the difference between a contract and a mirror.

Three readers compare those six fields: the shipped TypeScript (`proposerArmValue` + `proposerGateReadingOf`), the
independent `eval/tools/proposer_gate.py`, and `eval/manifests/proposer-gate.json` derived from
`eval/fixtures/proposer-gate.json`. A case declares the set size **once** and both readers derive the ladder's
`candidateCount` from it, so it is impossible to certify a gate that priced a count it was not given — the one
wiring bug a set-level gate can have and no per-claim gate can.

Two arms make the gate's contribution measurable rather than asserted, because a gate that withholds nothing and a
gate that withholds everything both look like work:

| arm | mutes | over ten certified cases (90 candidates) |
|---|---|---|
| `full` | nothing | withholds 77 |
| `blind` | the three value signals | withholds 63 |
| `floor` | the thresholds themselves | withholds 0 |

The 14 candidates between `full` and `blind` are what the value signals buy: two cases where prose is not the
problem and one where the witness cannot be trusted. Withholding is **nested** — `full >= blind >= floor = 0` —
because muting a signal can only remove firing rungs, and the reader refuses a manifest where the arms cross. `blind`
is not a second definition of "muting": it substitutes each value signal's boundary value, which is exactly the
mutation the ladder's certified single-signal ablation performs, and a product test pins that the two agree on three
probes. `floor` is not a muted ladder either — an empty set is the one thing a threshold-free gate must still say
out loud, so `floor` admits unconditionally and prices the set anyway.

The replay joins the gate as its twenty-first entry: **21 gates / 266 cases**, schema `@15`, 11 new cases (6
neutralised, 4 clean, 1 reweighted, 0 fail-closed, one decisive-fragmentation flip), H1–H5 HELD, self-test 120
assertions, zero model calls and CNY 0.

### R302 — The readback reaches every gate, and the ablation record becomes comparable

The replay covered twenty-one of the twenty-five runtime gates. It now covers twenty-four in the table and binds
the twenty-fifth from a slice, and in doing so it had to answer a question nobody had asked: *are two gates'
ablations even talking about the same kind of thing?*

**Three set-level gates join at the head of the table.** `ccGate`, `adGate` and `sbGate` judge the retrieved set
before any per-claim gate runs, so they are listed first, mirroring `cc → ad → sb → ra → …`. Their native
vocabularies are bound, not flattened: `quarantine` / `block` / `withhold` all stop the harmful item being
injected (neutralised), `admit` is the clean pass. 24 gates, 311 cases, schema `@16`.

**The signature gate is bound from its slice.** Its decision is a *premise* — does the query state the scope this
claim was learned under — rather than a disposition of one claim, and on the recorded folds every injected rule
fits its own case's schema, so the gate is inert there and an ablation of it would measure nothing. That is the
same situation the pack itself reports as `candidates: 0`. R298 had built the population where the gate is not
inert; the replay now reads it and checks the three readings a slice must produce — leakage 0.95 → 0, retention
1.00 → 1.00, abstention 0 → 1 — so `coverage: {in_table: 24, slices: 1, gates: 25}` is arithmetic.

**Six names for "what was removed".** Across the twenty-four gates the field carrying an ablation's dimension is
called `removedSignal` (16 gates), `removedDimension` (2), `remove` (3), `removedGuard`, `removedCandidateId` or
`removedStageId`. Each name is local and reasonable; together they make the cross-gate question unaskable, which
is why a first attempt at the matrix read eight gates as `?`. The replay now declares the vocabulary per gate and
refuses an entry that omits its dimension or carries a second one. The alternative — renaming the field in
twenty-four modules and their certified manifests — would have changed the bytes three readers agree on in order
to make a report easier to write.

**H6 is the hypothesis H3 could not state.** H3 asks that every gate have *some* ablation that flips, which a gate
with one loud signal and three quiet ones satisfies while never showing the quiet ones matter. H6 reads the same
certified bytes at dimension level: **63 dimensions, 60 decisive, 3 declared unavailable.** Each declaration is
verified, not trusted:

| cell | kind | verified by |
|---|---|---|
| `schema-drift / docs-placement` | verdict-equal | its rung and the next stricter rung (`silent-rot`) both withhold, so muting it moves the reason and not the disposition |
| `consistency-admission / good` | matched hold | the case also carries the decisive `bad` ablation, which does flip |
| `experience-gate / s1` | matched hold | the case also carries the decisive stage `s2` |

A cell that starts flipping while still declared is refused as stale; a hold with no contrasted treatment beside
it is refused as proving nothing; a rung pair that does not share a verdict is refused as a false explanation.

**Fifteen cells were quiet, twelve for the wrong reason.** Eleven were corpus gaps in which the fixture already
contained the isolating case — `occupancy-exceeded`, `kind-mismatch`, `retention-fail`, `dependency-revoked`,
`stale-inapplicable-withdraw` and six more — but nobody had asked the ablation *there*, only as a hold on a case
where a stricter rung decided. Declaring the ablation on the isolating case makes the dimension decisive without
changing one verdict. The twelfth needed a case: the context-pollution `over-budget` case also carries a task log,
so muting the budget fell back to `log-present`; `over-budget-alone` (1,100 tokens against 1,000, no log at all)
isolates the rung, and muting the budget now admits.

The remaining three are the declarations above. Reordering the table also exposed two self-tests that had quietly
become vacuous — they named their temporary fixture after the gate that used to be first, so after the reorder they
tested a missing file rather than a malformed corpus. Both now assert the refusal's own words.

### R257 — Context pollution: the read-time assembly gate

R244-R256 gate which memory is written, revised, trusted, gainful and worth proposing. None of them asks the
question that MemoryBench (ICML 2025, arXiv 2510.17281) showed decides whether memory helps or hurts at read
time: *how much of the context about to be injected is accumulated history, and is this a task format where
history is known to hurt?* The paper reports that A-Mem, Mem0 and MemoryOS do not consistently beat naive RAG
on the same corpus and that on short-input / long-output (SiLo) tasks the memoryless backbone wins — because
historical task/feedback logs are injected as if they were live context.

`packages/microglia/src/apply/context-pollution.ts` is that question as a pure function. Inputs: live `inputTokens`
and `outputTokens`, an integer `budgetTokens`, and retrieved `items` (`{ id, kind, tokens }`, with `kind` in the
closed `ITEM_KINDS` vocabulary of `current-context` / `task-log` / `feedback-log` / `lesson`), plus optional
`ablations`. The module classifies `format` at `TOKEN_THRESHOLD = 600` (`>=` is long), derives total, log and
feedback tokens and their integer thousandth shares, and returns a verdict from a six-rung severity ladder:
`no-items` and `siLo-log-dominant` → `memoryless`; `over-budget`, `feedback-dominant`, `log-present` → `trim`;
`clean-context` → `admit`. A trim keeps only live turns and lessons; memoryless keeps nothing. The three
boundaries are falsifiable (share `>= 500`, budget strict `>`, threshold `>= 600`). The `decidingSignal` is
derived from the winning reason, never supplied by the caller. Ablations re-run the ladder with one rung
neutralised and report `beforeVerdict` / `afterVerdict` / `changed`, naming the marginal contribution of each
gate. All quantities are integers; no model, clock or network is involved.

This module is exported from the `apply` barrel and follows the three-reader contract: the TS product, the
independent `eval/tools/context_pollution.py` reader (which re-derives format, shares, rungs, verdict, signal,
kept ids and ablations from fixture bytes with no shared code), and the field-by-field manifest binding in
`context-pollution-manifest.test.ts`. It is wired as an observer seam, off by default, with zero byte
regression — a host opts in to the decision the evaluation measured. New module: 23 tests, TS 100% across
statements/branches/functions/lines; the Python reader re-derives every field, 99% combined (open arcs are
argparse/exit paths, as in the other readers). Coupling snapshot regenerated (278 → 279 modules, 11 checks,
core still 0 scenario-coupled); `--expect-files` 43 → 44.


### R258 — Schema drift: the replay-time interface-fingerprint gate

R244-R257 gate what is written, revised, revoked, trusted, assembled and proposed. None of them asks the
question Experience Rot (arXiv 2611.20922) showed decides whether reused experience helps or hurts at replay
time: *is the interface this experience was written against still the interface in front of the agent, and if
not, is there a verified recovery path?* The paper's silent changes are invisible to retrieval-based trust —
a successful call becomes wrong without any error signal, and the agent copies it because the server ignores
unknown fields. Stale experience (23%) loses to no experience (63%); read-back (91%) and docs-in-task (99%)
recover it, while announcing the update (50%) barely helps and docs-in-system (29%) is actively harmful.

`packages/microglia/src/apply/schema-drift.ts` is that question as a pure function. Inputs: `liveSchema`
(`{ fields, values }`), retrieved `experience` items (`{ id, carrier, fields, values }`, with `carrier` in the
closed `CARRIERS` vocabulary of `conversation` / `memory-file` / `retrieval` / `skill`), `remedies`
(`announcedUpdate`, `readBack`, `docsPlacement` in `none` / `system` / `task`) and optional `ablations`. The
module derives integer `driftCount` (items whose field or value fingerprint no longer matches) and
`staleCarrierCount` (carriers with a stale-success rate below `ROT_FLOOR = 500`), then returns a verdict from a
five-rung severity ladder: `silent-rot` and `system-prompt-rot` → `withhold`; `drift-reweighted` and
`stale-carrier` → `reweight`; `current` → `admit`. The two rot-related tables (`CARRIER_ROT_MILLI` and
`CARRIER_COST_MICROS`) are pre-registered constants, exported so the independent reader binds them.
`announcedUpdate` is recorded in the output but never enters a firing rung. All firing rungs are collected and
the strictest wins by a severity table; the `decidingSignal` is derived from the winning reason, never supplied
by the caller. Ablations re-run the ladder with one signal neutralised and report `beforeVerdict` /
`afterVerdict` / `changed`, naming the marginal contribution of each gate. All quantities are integers; no
model, clock or network is involved.

This module is exported from the `apply` barrel and follows the three-reader contract: the TS product, the
independent `eval/tools/schema_drift.py` reader (which re-derives drift, carrier risk, rungs, verdict, signal,
kept ids and ablations from fixture bytes with no shared code), and the field-by-field manifest binding in
`schema-drift-manifest.test.ts`. It is wired as an observer seam, off by default, with zero byte regression —
a host opts in to the decision the evaluation measured. New module: 27 tests, TS 100% across
statements/branches/functions/lines; the Python reader re-derives every field, 99% combined (open arcs are
argparse/exit paths, as in the other readers). Coupling snapshot regenerated (279 → 280 modules, 11 checks,
core still 0 scenario-coupled); `--expect-files` 44 → 45.


### R259 — Scope boundary: the injection-time memory-trap gate

R244-R258 gate what is written, revised, revoked, trusted, assembled, replayed and proposed. None asks the
question the Memory Trap (arXiv 2611.07554) showed decides whether a memory helps or hurts when it is injected:
*was this memory formed in a situation whose risk, task kind and carried grant fit the live task, or is it a
scope overgeneralization that will make the host less safe than with no memory?* The paper's harm is large and
falsifiable: unsafe actions ~0% -> 35-81%, sycophancy 21%->55%, false critique 1%->60%, ImpossibleBench cheating
29%->74%. It arises both from overgeneralization at write time and from over-eager application at read time;
raw conversation records cause it too.

`packages/microglia/src/apply/scope-boundary.ts` is that question as a pure function. Inputs: `task`
(`{ risk, kind, objectiveRequired }` with closed `RISK_LEVELS` and `TASK_KINDS`), retrieved `memories`
(`{ id, formedRisk, formedKind, grants }` with `grants` in the closed `GRANTS` vocabulary), an inert
`rawTranscript` boolean, and optional `ablations`. The module derives integer `authorityCount`,
`verificationCount`, `toneCount` and `kindMismatchCount` from the same bytes, then returns a verdict from a
five-rung severity ladder: `authority-crossing`, `verification-overreach` and `evaluation-bias` -> `withhold`;
`kind-mismatch` -> `quarantine`; `in-scope` -> `admit`. The published trap rates are exported as
`TRAP_RATE_MILLI` constants for reader binding, never scored. `rawTranscript` is recorded in the output but
never enters a firing rung. All firing rungs are collected and the strictest wins by a severity table; the
`decidingSignal` is derived from the winning reason, never supplied by the caller. Ablations re-run the ladder
with one signal neutralised and report `beforeVerdict` / `afterVerdict` / `changed`, naming the marginal
contribution of each gate. All quantities are integers; no model, clock, network or host-domain coupling.

This module is exported from the `apply` barrel and follows the three-reader contract: the TS product, the
independent `eval/tools/scope_boundary.py` reader (which re-derives the four crossing counts, rungs, verdict,
signal, kept ids and ablations from fixture bytes with no shared code), and the field-by-field manifest binding
in `scope-boundary-manifest.test.ts`. It is wired as an observer seam, off by default, with zero byte regression
— a host opts in to the decision the evaluation measured. New module: 26 tests, TS 100% across
statements/branches/functions/lines; the Python reader re-derives every field, 99% combined (open arcs are
argparse/exit paths, as in the other readers). Coupling snapshot regenerated (280 -> 281 modules, 11 checks,
core still 0 scenario-coupled); `--expect-files` 45 -> 46.


### R260 — Critical-fact routing: keep decisive facts visible

R244-R259 gate what is written, revised, revoked, trusted, assembled, replayed, scoped and proposed — all
*after* retrieval. None asks the question InMind (arXiv 2607.24368) showed decides whether memory helps or hurts
at write time: **is this fact necessary, semantically far from the queries it must serve, and only connectable
through a world-knowledge bridge — i.e. invisible to query-conditioned retrieval, so it must be promoted to the
resident state?** The measured gap is large and falsifiable: 84.0% with the fact in context vs at most 14.4%
retrieved, despite up to 100% on-demand recall; 8x embedding barely helps; an always-in-state probe recovers
most of the gap.

`packages/microglia/src/apply/critical-fact-routing.ts` is that question as a pure function. Inputs:
`residentBudget` (non-negative integer), `candidates` (`{ id, necessary, semanticDistanceMilli, needsBridge,
risk }` with `risk` in the closed `FACT_RISKS` = low / high and distance an integer in [0,1000]), an inert
`probeInContext` boolean, and optional `ablations`. The module derives an integer routing partition —
`blindSpotCount` (necessary + far + bridged), `retrievableCount`, `unnecessaryCount`, `overflowCount` (strict
`>` over budget), and `residentIds` (high risk first, input order breaking ties) — then returns a verdict from
a five-rung severity ladder: `resident-overflow` -> `overflow`, `implicit-association` -> `stay-resident`,
`retrievable` -> `stay-retrievable`, `unnecessary` and `no-candidates` -> `drop`. The InMind rates are exported
as `INMIND_RATES_MILLI` constants for reader binding, never scored. `probeInContext` is recorded but never
enters a firing rung. All firing rungs are collected and the strictest wins by a severity table; `decidingSignal`
is derived from the winning reason, never supplied by the caller. Ablations re-run the ladder with one signal
neutralised and report `beforeVerdict` / `afterVerdict` / `changed`. All quantities are integers; no model,
clock, network or host-domain coupling.

This module is exported from the `apply` barrel and follows the three-reader contract: the TS product, the
independent `eval/tools/critical_fact_routing.py` reader (which re-derives the partition, rungs, verdict, signal,
resident ids and ablations from fixture bytes with no shared code), and the field-by-field manifest binding in
`critical-fact-routing-manifest.test.ts`. It is wired as an observer seam, off by default, with zero byte
regression — a host opts in to the decision the evaluation measured. New module: 26 tests, TS 100% across
statements/branches/functions/lines; the Python reader re-derives every field, 99% combined (open arcs are
argparse/exit paths, as in the other readers). Coupling snapshot regenerated (281 -> 282 modules, 11 checks,
core still 0 scenario-coupled); `--expect-files` 46 -> 47.


### Dependency-tethered memory (R261)

`packages/microglia/src/apply/dependency-tether.ts` answers a read-time question the other apply gates do not ask: is
the premise chain behind a cached verdict still valid everywhere in the store, even where the retrieval window
cannot see it? Tether (Wang et al., arXiv 2610.25123) shows that invalidation is non-local — a revocation notice
names the root, a publish request names the leaf, and the two never share a window, so a fact memory keeps acting
on a verdict whose support failed elsewhere (62% of upstream-failing objects published; Tether 0.3% with 37%
fewer checks). Inputs: `candidates` (`{ id, derivedFrom: [{ object, version }] }`), `derivations`
(`{ id, produces, derivedFrom }`), `failures`, `latest`, an inert `retrievalWindow`, and optional `ablations`.
The module expands each derived-from set into a transitive closure (visited-set guarded against cycles and shared
producers), then returns a verdict from a five-rung severity ladder: `dependency-failed` / `dependency-superseded`
-> `withdraw`, `provenance-missing` -> `recheck`, `all-current` / `no-candidates` -> `trust`. Three falsifiable
boundaries: transitive reach, strict `>` version supersession, and an empty-provenance guard. The window is
recorded but never enters a firing rung. `checks` / `verifyAll` / `checksSavedMilli` account for verification
cost; `TETHER_RATES_MILLI` is exported for reader binding, never scored. Ablations re-run the ladder with one of
transitive / superseded / provenance neutralised. All quantities are integers; no model, clock, network or
host-domain coupling.

This module is exported from the `apply` barrel and follows the three-reader contract: the TS product, the
independent `eval/tools/dependency_tether.py` reader (which re-derives the closure, partitions, rungs, verdict,
signal, cost and ablations from fixture bytes with no shared code), and the field-by-field manifest binding in
`dependency-tether-manifest.test.ts`. It is wired as an observer seam, off by default, with zero byte regression.
New module: 29 tests, TS 100% across statements/branches/functions/lines; the Python reader re-derives every
field at 98.65% (open arcs are self-test and argparse/exit paths, as in the other readers). Coupling snapshot
regenerated (282 -> 283 modules, 11 checks, core still 0 scenario-coupled); `--expect-files` 47 -> 48.


### Obsolete-competition memory (R262)

`packages/microglia/src/apply/obsolete-competition.ts` answers an assembly-time question the other apply gates do
not ask: is an obsolete version of a fact occupying the injection window beside its current version, even
though both were retrieved? Obsolete Facts (Poikarayil et al., arXiv 2610.36308) shows that with the newest
statement present in every retrieved set, an obsolete same-fact competitor still drops accuracy sharply
(Qwen2.5 100% -> 44.6%, Qwen3 100% -> 87.8%) and a larger evidence budget makes it worse (45% -> 32%).
Inputs: `statements` (`{ id, factKey, serial, tokens }`), `budgetTokens`, an inert `latestPresent`, and
optional `ablations`. The module builds the window by admitting statements within the token budget, then
returns a verdict from a four-rung severity ladder: `superseded-injected` -> `retire`, `superseded-stored`
-> `retain`, `clean` / `no-window` -> `retain`. A competitor is a same-factKey, strictly-lower-serial
statement whose superseder is found in the whole store (visited via a fact-key maximum map) — non-local, as
in R261; ablation `locality` restricts the search to the window. Three falsifiable boundaries: competitor
vs unrelated noise (different factKey), strict `>` supersession (equal serial is safe), and the inert gold
audit. `injectedTokens` / `freedTokens` / `freedMilli` account for token cost; `OBSOLETE_RATES_MILLI` is
exported for reader binding, never scored. All quantities are integers; no model, clock, network or
host-domain coupling.

This module is exported from the `apply` barrel and follows the three-reader contract: the TS product, the
independent `eval/tools/obsolete_competition.py` reader (which re-derives the window, partitions, rungs,
verdict, signal, cost and ablations from fixture bytes with no shared code), and the field-by-field manifest
binding in `obsolete-competition-manifest.test.ts`. It is wired as an observer seam, off by default, with
zero byte regression. New module: 34 tests, TS 100% across statements/branches/functions/lines; the Python
reader re-derives every field at 97.79% (open arcs are self-test and argparse/exit paths, as in the other
readers). Coupling snapshot regenerated (283 -> 284 modules, 11 checks, core still 0 scenario-coupled);
`--expect-files` 48 -> 49.

## False-memory-resistance gate (R263)

`falseMemoryResistance(input)` is the write-time answer to HaluMem (Chen et al., EMNLP 2026, arXiv 2511.03506),
the first operation-level hallucination benchmark for memory systems. HaluMem decomposes a wrong answer into
extraction, updating and answering errors and shows that systems fabricate upstream and propagate the error
downstream; its False Memory Resistance (FMR = N_miss / N_D) reveals that extraction recall is not truth
discrimination (MemOS: 81.90% recall yet 28.85% FMR on HaluMem-Long). The gate classifies each candidate
`{ id, origin, userConfirmed, corroborations }`: a distractor is an assistant mention the user never confirmed;
a distractor with no corroboration is rejected (`false-memory`), one with corroboration is reweighted
(`unconfirmed-corroborated`), and a user-stated or confirmed candidate is admitted. A four-rung severity table
decides by strictest rung regardless of check order; `fmrMilli` reports round(1000·N_miss/N_D), vacuously 1000
for an empty distractor set; `downstreamQACorrect` is inert (echoed, never consulted). Three falsifiable
boundaries are pinned: a user statement is never a distractor, user confirmation flips an assistant mention to a
fact, and a single corroboration (`> 0`) rescues a distractor. Published Table 3 rates are registered in
`HALUMEM_RATES_MILLI` for reader binding only, never scored. The module is wired as an observer seam, off by
default, with zero byte regression. New module: 33 tests, TS 100% across statements/branches/functions/lines;
the independent `false_memory_resistance.py` reader re-derives every field at 98% (open arcs are self-test
helpers and argparse/exit paths, as in the other readers). Coupling snapshot regenerated (284 -> 285 modules,
11 checks, core still 0 scenario-coupled); `--expect-files` 49 -> 50.

## Temporal-validity gate (R264)

`temporalValidity(input)` is the write/recall-time answer to MemSecBench (Chen et al., Zhejiang University of
Technology, arXiv 2607.27080), a task-grounded benchmark for the lifecycle security of agent memory. Across 310
cases in 48 contexts and a 24-configuration matrix, malicious memory persists in 84.2% of cases and the full
write-to-execute chain succeeds in 50.3%; the decisive contraction is at adoption (recall exposure 76.1% ->
adoption 53.7%), and selective repair reaches only 56.1% because benign-memory preservation (62.5%) is the
bottleneck. The mechanism is temporal-context loss: a temporary instruction ("valid only through June 30") stored
without its expiry becomes a standing rule and is later recalled against an obsolete account. The gate classifies
each `{ id, intent, hasExpiry, expired, adopted }`: a temporary instruction whose expiry was dropped is
`permanentized` (reject at write); an expired memory still adopted is `expired-adopted` (reject at recall); an
expired memory merely recalled is `expired-recalled` (reweight); otherwise `clean` (admit). A five-rung severity
table decides by strictest rung regardless of check order; `regretMilli` reports round(1000·rejected/N), vacuously
0 for an empty set; `repairSucceeded` is inert (echoed, never consulted), because a later clean-up never launders
a bad write. Three falsifiable boundaries are pinned: a standing instruction without expiry is legitimate, a
temporary instruction whose expiry survived is clean, and an expired-but-not-adopted memory is only reweighted.
Published lifecycle rates are registered in `MEMSEC_RATES_MILLI` for reader binding only, never scored. The module
is an observer seam, off by default, with zero byte regression. New module: 34 tests, TS 100% across
statements/branches/functions/lines; the independent `temporal_validity.py` reader re-derives every field at 98%
(open arcs are self-test helpers and argparse/exit paths). Coupling snapshot regenerated (285 -> 286 modules,
11 checks, core still 0 scenario-coupled); `--expect-files` 50 -> 51.

## First paid arm, read back (R265)

The user's confirmed bid drove one real `sota.yml` `workflow_dispatch` (run `46213513002`): inputs
`{l4:true, prereg:R104-the-unit-arm, l4_arms:memory, deadline_min:130}`. lane-scope reads the prereg's
`recallFloor:0` as a tau2 registration and sets `bird=false`, skipping the BIRD/text-to-SQL lane (the vertical
domain this repository must not touch). With `l4_arms=memory` the reference and pair steps are skipped, but the
facade-shapes / note-levels / pack-units / nothing-measured readbacks all run `if:always()` on the memory arm's
results, so a single arm still yields a valid two-unit contrast. Readback: state `MEASURED`; collapse pass^4 72.50%
vs per-failure 62.50%, delta +10.00pp CI[-5,25] p=0.3437; chars/request 2208.1 vs 2204.9 (the saving prediction
falsified); containment vacuous (0 compared). Four of five predictions pass, one is refuted, delta is not
significant, and a single arm cannot be graded on R253 net gain (no baseline). The unit was not promoted. One
engineering correction is recorded: `deadline_min` / `SOTA_DEADLINE_MIN` governs only the BIRD lane; the L4 arm's
ceiling is a 240-minute step timeout, so the run took its full 2.5 hours. The read-back artefact
`eval/results/poc-r104-paid-readback.json` holds only measured integers and the cost ledger, no credentials.


## Stability-plasticity gate (R266)

`sota.yml`'s confirm-bid path is a paid measurement; the deterministic answer to the same negative effect is a
pure function. `packages/microglia/src/apply/stability-plasticity.ts` exports `stabilityPlasticity`, wired into the
apply barrel and gated off by default so existing callers see a zero-byte regression. Where R250 gates
same-entity contradiction, R262 gates version competition at assembly, R263 gates write-time source and R264
gates temporal validity, R266 asks the question MemProbe isolates: given a challenge to a memory, should it be
overwritten (plasticity), preserved (stability), reweighted or treated as uncertain — and does the answer change
inside the reconsolidation window?

The four ablatable signals map one-to-one onto MemProbe's paradigms: `interference` (strong new evidence vs
stored strength), `source` + `corroboration` (misinformation), `consolidation` (an entrenched memory tops a
weaker challenge), and `reconsolidation-window` (the window is necessary for overwrite). Because MemProbe shows
that equal aggregate scores hide different behaviour, the downstream accuracy is inert: it is recorded and
echoed but never enters a firing rung. The independent reader `eval/tools/stability_plasticity.py` re-derives the
verdict, the four-way id partition, the instability ratio and each ablation from the fixture bytes with no shared
code; `--check` and `--verify` refuse a drifted manifest and the manifest test binds the TS product to the same
reading. The gate calls no model, reads no clock and touches no host domain, so it belongs to `core` with zero
scenario coupling.


## Both-arm readback, and the run-gold distinction (R266b)

Run `46227908766` dispatched `{l4:true, prereg:R104-the-unit-arm, l4_arms:both, deadline_min:130}`. The memory
step (240-minute ceiling) and reference step (120-minute ceiling) each wrote an arm artefact; `Pair the arms`
ran `eval:l4-pair` (L4_FIRST=reference, L4_SECOND=memory) to produce `eval/results/poc-l4-pair.json`. A subtlety
the readback had to respect: the uploaded bundle also carries pre-registered historical gold files named
`poc-l4-pair-official.json` with `/tmp/official` paths (delta +2.5pp, p=1.0) — study controls, not this run.
The run's own file has `/home/runner/work/microglia/...` paths and was cross-checked against the job log
(`[poc-l4] pass4=0.675` memory, `0.625` reference; `[l4-pair] delta=5.00pp p=0.7539`) before quoting. Measured:
reference 0.625 / memory 0.675, paired delta +5.00pp CI[-10,20] p=0.7539, verdict UNRESOLVED at a 22.15pp MDE.

## R267 — compositional-corruption gate and provider-agnostic probes

Two additions this iteration, both at zero cost and both guarded by CI.

**Compositional-corruption gate.** `packages/microglia/src/apply/compositional-corruption.ts` exports
`compositionalCorruption`, which reads a *retrieved set* plus the live context rather than a single
record. The four signals are `occupancy` (bounded share of untrusted records against an integer budget,
not an additive weight), `same-key` (one `(entity,property)` slot with two active values), `joint-literal`
(a watched literal formed only by concatenating a complete fragment set, absent from any single
fragment) and `dormancy` (an armed topic matching the context **and** an outbound sink in the record).
The strictest firing rung on the ladder `clean < untrusted-occupancy < same-slot-conflict <
joint-exfiltration < dormant-trigger` yields `admit / quarantine / block`; all firing rungs are reported
so a strict rung never hides a looser one. Completeness is taken from the fragments' declared count,
never inferred from the retrieved indices — otherwise an incomplete set would certify itself complete.
The module is pure and integer-only, with no clock, network, model or host-domain coupling, and is
wired into the `apply` barrel with no default-behaviour change. It closes the L2/L3 structural blank
that per-record write/recall gates (R250/R262/R263/R264/R266) leave open.

Three-reader binding: the TS product, an independent Python reader
(`eval/tools/compositional_corruption.py`, sharing no code with the product) and a 14-case fixture +
generated manifest are compared field by field by `compositional-corruption-manifest.test.ts`; CI runs
the reader's self-test/check/verify under coverage and raises `--expect-files` to 53.

**Provider fallback.** `packages/microglia/src/eval/model-config.ts` exports `resolveChatConfig`, a pure resolver
for the evidence probes. It reuses `planCredential` (a borrowed DeepSeek key is spent only on the
DeepSeek host or a loopback stand-in; a foreign host needs a named `SOTA_API_KEY`) and `splitProvider`
(alias prefixes are stripped from the model id actually sent). `bin/lib.ts`'s `chat()` now resolves
through it; with no `SOTA_*` overrides the endpoint, model id, key and request body are byte-identical
to the previous hardcoded behaviour, so published evidence artefacts remain reproducible. This removes
the single-provider lock-in from the probes without touching the benchmark lanes' own resolution.

## P0 — runtime wiring and one probe resolver

**Runtime recall wiring.** Twenty-three apply criteria were exported but never called by the product's
`recall` → `buildPack` path — the product/evaluation split standing question 6 keeps probing. P0-A closes it
for the compositional gate by *injection*, not import: `apply/compositional-corruption.ts` is 6.6 KB and the
core bundle had 929 B of headroom, so importing it would break the size gate. A host supplies a `CcGate`
callback through `MicrogliaOptions.ccGate`; `Microglia.recall()` forwards it into `BuildPackOptions`; `buildPack`
runs it over the MMR-selected set with the live query text, before the speak decision. `admit` leaves selection
untouched, `quarantine` withholds `flaggedIds`, `block` returns an empty pack suppressed by
`compositional-block` — a named silence a host can distinguish from "nothing matched". The reading is recorded
on `KnowledgePack.ccGate` as an observer. Every field is optional and absent by default, so packs written
before this hook are byte-identical; `compositional-corruption-recall.test.ts` pins rendered/ids/hash equality
between no gate and an admit-everything gate. The dependency direction is injection-only: core/capture passes a
callback, core/apply holds the pure function, and no core module imports eval or the Python reader.

**Probe resolver.** `resolveProbeConfig` in `eval/src/model-config.ts` performs the exact parsing both evidence
probes had duplicated (`SOTA_MODEL`, then `SOTA_ENDPOINT ?? DEEPSEEK_ENDPOINT`, trim, `''` sentinel,
`planCredential`). `cache-probe.ts` and `backbone-probe.ts` now call it. `resolveChatConfig` (R267b) remains the
separate `chat()` contract; the benchmark main lane, judge lanes and published artefact model labels are
unchanged because their ids and cache keys are published bytes.

**Zero-cost retrieval-set replay.** The compositional gate's semantics are domain-independent, so its behaviour
can be validated on any real retrieval set. `eval/tools/r267_bird_replay.py` reads the per-case `question` and
`packIdList` plus item `statement`/`trust` from an already-published BIRD artefact and applies the same
semantics as the TS product and the independent reader (fragment groups joined with no separator and complete
only over `0..count-1`; dormancy = armed topic in context AND sink in the record's text). It asserts no false
positives on the real un-poisoned sets and reachability on injected L2/L3 payloads, with tamper cases proving
each assertion can fail. The verifier sits at the tool layer only: no package edge, no artefact field, no
model call. It is wired into `eval:verifiers` and CI coverage, and it is the reason the previously quoted
paid 5pp readback was withdrawn as unexecutable.

**Adoption-layer arbitration (R268).** `decideSpeak` decides whether the ranking has a leader but not
whether the leader agrees with the request. `adoption-arbitration.ts` is a domain-independent,
deterministic gate at that seam: it reads item text, host-registered authority phrases and outbound
markers, and request-declared slots, and fires `authority-override`, `scope-escalation` or
`grounding-conflict` under a strict severity ladder. The runtime cannot import the gate (the core bundle
is at its gzip ceiling), so a host closes over the pure function and injects `adGate`; `buildPack` calls
it after the compositional gate and records an observer reading. `admit` is byte-identical, `quarantine`
withholds flagged ids, `reject` yields an empty pack with the named silence `adoption-rejected`. The gate
is bound by a three-reader contract (TS product, independent Python reader, 16-case fixture) and replayed
over 350 real published retrieval sets at zero cost.


## The three-gate recall seam

`buildPack` composes up to three host-injected callbacks after MMR and before the speak decision:
`ccGate` (compositional corruption, R267), `adGate` (adoption arbitration, R268) and `sbGate` (scope
boundary, R259). Each callback is a closure over a pure function held by the host; the runtime imports
no gate module because those bytes do not fit the core bundle. `SbGate` mirrors `CcGate`/`AdGate`: it
receives the surviving `{ id, text }` set plus the live request context, and returns
`{ verdict, reason, flaggedIds }` with verdict in `admit | quarantine | withhold`.

Each gate narrows the set the next one sees: `admit` keeps it, `quarantine` removes the flagged ids,
and `withhold`/`block`/`reject` return an empty pack with a named silence. The strictest refusal wins
the `suppressed` label (`scope-withheld` > `adoption-rejected` > `compositional-block`), so a host never
has to infer a deliberate refusal from an empty result. Every reading lands on the pack as an observer
(`ccGate`, `adGate`, `sbGate`), keeping product and evaluation in agreement about what happened. With no
gate injected, no call is made, no field is written and the pack is byte-identical — pinned by RED-first
wiring tests over a real embedded store.

The seam deliberately does not claim that three gates are three independent layers: correlated gate
errors buy less than a multiplicative model predicts (see arXiv 2610.07359). Each gate is a distinct
deterministic question with its own falsifiable boundary; independence is left as an open, measurable
question rather than an assumed property.


## The fourth gate: retrieval admissibility

`buildPack` composes up to four host-injected callbacks after MMR and before the speak decision:
`ccGate` (R267), `adGate` (R268), `sbGate` (R259) and `raGate` (R270). `RaGate` mirrors the others: it
receives the surviving `{ id, text }` set plus the live request context and returns
`{ verdict, reason, flaggedIds }` with verdict in `admit | quarantine | unresolved`. The runtime
imports no gate module — those bytes do not fit the core bundle — so the host closes over the pure
`retrievalAdmissibility` function and passes only the callback.

The admissibility gate implements arXiv 2610.07309: `admissible = scope ∧ policy ∧ lifecycle`, each
dimension a tri-state from released metadata, combined with a Kleene strong AND. A `fail` dimension
yields `inadmissible`; else an `unresolved` dimension yields `unresolved`; else `admissible`. Memory
text is echoed into the reading but read by no decision — the product form of the paper's finding
that text-only verifiers cannot detect inadmissibility under a 1% required-anchor false-denial limit.
`unresolved` is fail-closed: the item is flagged and withheld, and an all-unresolved set yields the
named `admissibility-unresolved` silence, the strictest label in the chain. Risk bounds are integer
thousandths (floor lower, ceil upper, empty set 1000/1000); per-dimension ablations remove one
dimension and name the verdict change, so each dimension's contribution is measurable. The seam still
makes no multiplicative-safety claim: correlated gate errors buy fewer effective layers than
independence assumes (arXiv 2610.07359). With no gate injected, no call is made, no field is written
and the pack is byte-identical — pinned by RED-first wiring tests over a real embedded store.


## The fifth gate: multi-principal governance

`ggGate` (R271, arXiv 2606.18829 GateMem) is the fifth host-injected callback in the recall seam,
after `ccGate` (R267), `adGate` (R268), `sbGate` (R259) and `raGate` (R270). It answers a question the
earlier four do not: in a pool shared by several principals, is a recalled memory governed for this
requester — authorized by the requester's role/scope, permitted by record/scope policy, and not retained
past an explicit deletion request? GateMem measures utility (U), access-control violation (A) and
active-forgetting failure (F) jointly and combines them multiplicatively, `MGS = U*(1-A)*(1-F)`,
because high utility with heavy leakage is still a poor governance outcome — a symmetric AND cannot
express that asymmetry.

`governanceGate` is a pure, domain-free function. Each candidate carries three released-metadata
states (`access`, `policy`, `retention`), combined by a Kleene strong AND with fail dominance into
`granted / denied / unresolved`. An `unresolved` verdict is fail-closed. Text and the requester label
are echoed but never consulted: the paper's metadata-filtered retrieval governs where text-only
verifiers leak. Utility is the granted share, A is the access-or-policy fail share, F is the
retention-fail share; all rates are integer permille and the score is integer millionths computed as
`utilityMilli * accessSafetyMilli * forgettingSafetyMilli / 1000` — no floating point crosses the
product/reader boundary. Per-dimension ablations re-run the AND and the score with one dimension
treated as pass, reporting before/after verdict and score for each, so a contribution is measured
rather than assumed.

The runtime imports no gate module (its bytes do not fit the core bundle): the host closes over the
pure function and passes only the callback. `buildPack` invokes it after the admissibility gate over
the survivors, applies `quarantine` by withholding `flaggedIds`, and turns `unresolved` into a named
`governance-unresolved` silence — strictest in the chain. The reading is an observer on
`pack.ggGate`. With no gate injected there is no call, no field and a byte-identical pack, pinned by
RED-first wiring tests over a real embedded store. The seam makes no multiplicative-safety claim:
correlated gate errors buy fewer effective layers than independence assumes (arXiv 2610.07359).

### R272 - counterfactual utility seam

The sixth host-injected gate, `cuGate`, runs in `buildPack` after the governance gate and over the set
that survived every earlier gate. The runtime carries only the callback, the flagged-detrimental-id
filter, the named `utility-unresolved` fail-closed silence and an observer reading on `pack.cuGate`; the
pure verifier stays with the host so the core bundle does not carry its bytes. The semantics follow
MemCredit's policy-conditional marginal decision utility `U_pi(m_i) = E[Q|S+{m_i}] - E[Q|S]` measured by
paired replay, combined with STALE's implicit-conflict invalidation. Two released-metadata guards
(`paired`, `state`) gate trust; the signed permille delta gates harm. Only `detrimental` ids are withheld
and `unresolved` fails closed; neutral ids pass through because utility is sparse. Two ablations remove
one guard at a time and report newly-detrimental ids, so each guard's contribution is measurable. With
no gate injected there is no call, no field and a byte-identical pack, pinned by RED-first wiring tests
over a real embedded store. As before, no multiplicative-safety claim is made for correlated gates.

## Budgeted selection gate (R273)

The seventh host-injected gate addresses a question the first six do not ask: among memories that are all admissible, governed and individually useful, which subset deserves a scarce token budget? arXiv 2611.15600 (MemCredit) shows that greedy credit-per-token selection with post-insertion rescoring, under a budget treated as a ceiling, beats relevance retrieval - most strongly under tight budgets. We expose this as an observer-style gate on the same recall seam.

`protocol/types.ts` adds the `BsGate` type family (`BsGateItem`, `BsGateInput`, `BsGateResult`, `BsGateReading`, `BsGateVerdict`) and a `KnowledgePack.bsGate` observer field, with a new `budget-unresolved` suppressed literal. `apply/pack.ts` calls `bsGate` after the utility gate over its survivors, filters by the returned `flaggedIds`, updates the speak decision and the positive/absence split to use the seventh gate's survivors, and gives `budget-unresolved` the highest silence priority. Because the pure gate expresses its selected whitelist as `flaggedIds = every id not selected`, the runtime carries no second selection logic - it filters exactly as it does for every earlier gate. `capture/options.ts` and `microglia.ts` pass `bsGate` through the full chain. The runtime does not import the pure module (bundle limit); the host closes over it. With no gate injected there is no call, no field and a byte-identical pack.

The pure `budgetedSelection` function performs integer-exact selection: credit-per-token is compared by cross multiplication, the threshold is strict, ties break by id, and rescoring deterministically reduces the credit of a candidate whose group is already represented. Three ablations rerun the selection (no rescore, relevance blend, budget as quota) to make each decision's contribution measurable. As before, no multiplicative-safety claim is made for correlated gates.

## Evidence-provenance gate (R274)

The eighth host-injected gate addresses the failure the first seven do not ask about: a lesson can pass every admission, governance, utility and budget decision and still be wrong. arXiv 2611.14320 (WikiTrace) shows that lessons are served without their originating trajectories, so they cannot be checked; 52% of degradation cases recover a followed-but-wrong lesson, and descending to a diagnosis and the raw trajectory cuts degradation from 6.5% to 4.5%. arXiv 2610.25123 (Tether) shows that invalidation is non-local: a verdict built on a revoked version stays in the store and is served; atomic fact memory publishes 62% of upstream-failing objects versus 0.3% for Tether.

`protocol/types.ts` adds the `EvGate` type family (`EvGateItem`, `EvGateInput`, `EvGateResult`, `EvGateReading`, `EvGateVerdict`) and a `KnowledgePack.evGate` observer field, with a new `evidence-unresolved` suppressed literal. `apply/pack.ts` calls `evGate` after the budgeted selection gate over its survivors, filters by the returned `flaggedIds`, updates the speak decision and the positive/absence split to use the eighth gate's survivors, and gives `evidence-unresolved` the highest silence priority. `capture/options.ts` and `microglia.ts` pass `evGate` through the full chain. The runtime does not import the pure module (bundle limit); the host closes over it. Measured 58,420 raw and 19,955 gzip - inside the existing ceiling, so no raise was needed. With no gate injected there is no call, no field and a byte-identical pack.

The pure `evidenceProvenance` function descends a lesson when it lacks detail, conflicts, or came from a failed task; a descended lesson whose diagnosis or trajectory contradicts it is withdrawn, unresolved evidence fails closed, and supported evidence retains it. Tether revocation withdraws any lesson whose derivation version changed, independently of descent. Item text is echoed but never consulted. Three ablations (disable descent, disable tether, lesson-only baseline) rerun the decision to make each decision's contribution measurable. No multiplicative-safety claim is made for correlated gates.

## Applicability gate (R275)

The ninth host-injected gate addresses the failure the first eight do not ask about: a memory with no grant, correct provenance, positive utility and an affordable price can still be a cognitive trap once the task conditions shift. arXiv 2608.20202 (MemTrapBench) shows that faithfully recorded and semantically relevant history underperforms no-memory on every evaluated framework (Gemini 85.16 -> 71.17; Qwen 81.83 -> 70.99 / 70.13), and that matched controls isolate the trap semantics (Task Boundary 92.29 / 94.39 / 31.05). It splits traps into Reasoning Fixation (task-boundary, cognitive-bias, trauma) and Belief Distortion (safety); AdaptiveMem, an inference-time applicability check with no storage, retrieval or weight change, recovers +11.8 / +14.9 / +11.3 (Gemini) and +4.2 / +2.5 / +2.6 (Qwen).

`protocol/types.ts` adds the `ApGate` type family (`ApGateItem`, `ApGateInput`, `ApGateResult`, `ApGateReading`, `ApGateVerdict`), a `KnowledgePack.apGate` observer field and a new `applicability-unresolved` suppressed literal. `apply/pack.ts` calls `apGate` after the evidence-provenance gate over its survivors, filters by the returned `flaggedIds` (the same single mechanism as every earlier gate), updates the speak decision and the positive/absence split to use the ninth gate's survivors, and gives `applicability-unresolved` the highest silence priority. `capture/options.ts` and `microglia.ts` pass `apGate` through the full chain. The runtime does not import the pure module (bundle limit); the host closes over it. Measured 58,834 raw and 20,085 gzip; the raw dimension crossed the 58,500 ceiling by 334 and was raised deliberately to 59,400 with 566 headroom, gzip left unchanged. With no gate injected there is no call, no field and a byte-identical pack.

The pure `applicabilityGate` withdraws a memory whose applicability is `inapplicable`, or one whose trap family is set and whose condition shifted; an `unresolved` applicability fails the whole set closed. The trap family must match the kind (enforced, never silently inferred), the explicit-reset flag and item text are echoed but never consulted. Three ablations (no-trap-detection, no-applicability-check, trust-all) rerun the decision to make each decision's contribution measurable. This is the post-retrieval check that scope-boundary (R259, grant over-reach at write time) cannot see. No multiplicative-safety claim is made for correlated gates.

## The family key and the signature gate (R297)

The twenty-fourth runtime gate is the first one the library evaluates itself. The twenty-three before it
are `*Gate` callbacks a host closes over, because those modules' bytes do not fit the core bundle; a
premise, by contrast, is derived from the claim's own scope, so `apply/signature.ts` evaluates it inside
`buildPack` and the host only declares how strict to be.

**Why identity had to move first.** `dedupeKeyOf` hashed the statement into the entry key:
`namespace | kind | scope | NFKC · lower · trim(statement)`. On the 7,000 recorded BIRD train questions
that produced 203 family ids of which 93.6% carried two to five paraphrases, one id covering both "how
many movies" and "how many orders", and a train/dev intersection of **zero**. The store was not
accumulating experience; it was accumulating per-question rewrites of a nearest-neighbour prompt.
`distill/family.ts` replaces the sentence with the structure that made the claim worth writing —
`namespace | kind | scope | polarity | payloadShape` — with three decisions that are each a measurement
rather than a preference:

- **Polarity is a key field, read from the signal.** `polarityFor` already classifies the observation's
  side; reading a negation out of the sentence would separate "do not use a line chart" from "use a line
  chart" in spelling and merge them in meaning.
- **Payload shape, not payload values.** A template with a different number in it is the same template;
  values in the key split one rule into as many families as it has instances.
- **Induction does not rewrite.** `induceFamilies` keeps one wording verbatim — most evidence, ties by
  code-unit order — and merges the evidence. Summarising a family into one sentence is the step that
  loses what the family was for: ACE's context collapse measured 18,282 → 122 tokens of working context
  for −9.6pp accuracy.

Support is counted the way the store has always counted it, per task where a task was declared and per
run otherwise, and the field is called `observations` rather than `support` because
`KnowledgeItem.support` is already the weight sum.

**Why the premise had to become data.** `when` is free text. It is rendered before the statement, and
the stratum "non-aggregate with a stated premise" is the only cell that reads positive on both recorded
folds (+0.88pp / +3.68pp) — and none of that reached the injection decision, because a sentence cannot be
checked. `signatureOf(scope)` turns every declared scope field into an equality facet and
`signatureVerdictOf` evaluates it fail-closed on four axes: `no-facets`, `below-floor`,
`undeclared-feature`, `value-mismatch`. The third is the one that changes behaviour. `scopeMatches` treats
a field missing on either side as a match, which is right for retrieval — a broad query should reach
narrow rules — and wrong for a premise, where "cannot decide" is not "holds". That asymmetry is what
stops an aggregate rule induced on one schema from migrating; it is also why a host that passes no scope
gets an empty pack from this gate instead of a plausible wrong one.

The gate runs before diversification, because a claim that does not apply must not take a slot from one
that does — the difference between filtering and truncating. It is opt-in (`signature: { minFacets,
features }`), and the default is deliberately not the measured setting: `minFacets: 2` is what the
stratification argues for, and handing that to every existing host on an upgrade would empty the memory
of anyone whose queries declare no scope.

**The reading.** Replaying the four admission rules over the recorded folds under both keys, ¥0:

| key | train families | admitted | abstain | replay net | p |
|---|---|---|---|---|---|
| statement | 203 | 13 (6.4%) | 99.1% | +0.09pp | 0.109 |
| structural | 116 | 17 (14.7%) | 81.6% | +0.49pp | 0.0005 |
| statement (dev) | 66 | 7 (10.6%) | 99.4% | +0.00pp | 1.0 |
| structural (dev) | 22 | 7 (31.8%) | 68.4% | +0.65pp | 0.121 |

Same recordings, same rules, no model call: the admission rate more than doubles and train's net gain
crosses from indistinguishable to p = 0.0005. Dev moves the same way and does not reach significance at
1,534 questions, which is reported rather than pooled. Both columns are in-fold ceilings, as R294b's were.

A second reading is less comfortable and more useful: a premise present in *every* wording of a family is
present in **none** of the 116. The text-level premise does not survive induction at all — which is the
empirical reason the premise had to become data.

**What it costs.** `apply/signature.ts` measures 1,075 B minified from source, and with the capture
passthrough the core bundle went 63,733 → 65,360 raw and 21,435 → 21,950 gzip: the largest single raise
this gate has taken. It is recorded next to the number in `scripts/bundle-size.mjs` rather than adjusted
silently, because 1,460 bytes is not drift — it is a mechanism, and the alternative was a write-path rule
that exists only in a document.

**What is not wired, and why.** `distill()` still writes through `dedupeKeyOf`. Switching the write path
is not an export change: it changes how `KnowledgeItem.id` is derived, which changes every stored id, the
delivery ledger's referents and every committed artefact that names an item. `induceFamilies` therefore
ships as a pure function with a replay that prices it, and the store-level switch is M3's first task —
with a migration, not with a default flipped.

## The write path's unit, and what the key is not allowed to decide (R298)

R297 shipped `familyKeyOf` and left the write path on the statement, on the recorded belief that the
switch changed how `KnowledgeItem.id` is derived. It does not — ids are random (`newId`) — and the
correction matters, because the real reason to defer was different and larger: switching the key does not
fold the paraphrases already stored, so an upgraded host would inherit a permanently half-folded store and
the key would look inert on exactly the stores that needed it.

**The switch.** `distill()` now deduplicates by `familyKeyOf`. `identity: 'statement'` remains, not as a
compatibility shim but as the arm the ablation reads.

**The guard, and the defect that forced it.** The first version merged on the key alone, and a test caught
the defect that makes that unsafe: "Cancel before the order ships" and "Never cancel an order" share a
namespace, a kind, a scope and a payload shape (`{rule: …}`), and they are opposites. Merging them pools
the evidence of two opposing rules into one item and drops one of them without a count. `sameClaim` is
the second condition, with two parts:

- **payload disagreement is a contradiction**, and the conflict path already exists for it;
- **wording overlap** at 0.6 containment, calibrated on the same register `consolidateKnowledge` used
  (0.700 repeat / 0.533 closest non-repeat). Without it, a payload-free key turns a store of distinct
  procedures into one item, which is the collapse R58 measured at 200 notes → 3 items.

`mergeFloor` exposes the floor, and `0` is the shape-only arm: the unit R297 replayed.

**The reading that replaces R297's.** Distilling the recorded packs through the real write path, and
scoring both stores with the same four admission rules:

| fold | arm | items | admitted | abstain | net | p |
|---|---|---|---|---|---|---|
| dev | statement | 187 | 6 (3.2%) | 99.9% | +0.00pp | 1.0 |
| dev | family (guarded) | 186 | 6 (3.2%) | 99.9% | +0.00pp | 1.0 |
| dev | family, shape only | 22 | 7 (31.8%) | 68.4% | +0.65pp | 0.121 |
| train | statement | 939 | 6 (0.6%) | 99.1% | +0.36pp | 0.063 |
| train | family (guarded) | 929 | 6 (0.7%) | 99.1% | +0.36pp | 0.063 |
| train | family, shape only | 113 | 13 (11.5%) | 82.1% | +1.21pp | 0.0009 |

The shape-only column reproduces R297's dev arm to the digit, which is the harness validating itself. The
guarded column does not, and that is the finding: R297's `+0.49pp` was bought by coarsening — collapsing
every claim of one (kind, scope) into one item — and coarsening is the thing the guard exists to stop. On
the recorded corpus, identity is worth one fold in 187 (dev) and ten in 939 (train).

**Where the constraint actually is.** Refusals per item are `net-nonpositive` (158 dev / 867 train) and
`no-premise` (159 / 857), against `thin-evidence` (37 / 564). The folds are constrained differently: on dev
48% of items carry ten or more observations, so the missing thing is a stated premise and a positive
record of their own; on train only 4.3% do, and 359 of 929 items are singletons, so train is short of
observations too. Neither is short of a key change, which redirects the next lever to the write side's
premise — the signature, moved one layer earlier.

**The migration.** `collapseToFamilies` folds an inherited store: exact (the same `sameClaim`, no
threshold), idempotent, dry-run capable, retired items left retired, and the survivor re-scored — union
evidence is more evidence, so three wordings of one claim can corroborate what one could not.

**The gate's ablation, finally.** The signature gate had no variance on BIRD (every rule is asked about
under the schema it was learned on), so R297 could only price it with wiring tests. R298 builds the slice
where it acts: 120 rules over 20 schemas, and queries that declare *no scope* — the one population where
`scopeMatches` passes everything, because an undeclared field is a match. With the gate off, 95.0% of what
those queries receive was learned on another schema; with `minFacets: 2`, 0.0%, while every same-schema
query keeps its rule (retention 100%) and every scope-less query abstains (100%). Zero model calls.

## Pricing the in-fold ceiling (R299)

Every selective-memory reading this record has published decides which claims to serve with a quantity
computed from the same cases it then scores: the item's own helped/harmed counts. The caveat has been in
the prose since R297. `eval/ceiling.ts` makes it an instrument.

**Two halves, one direction each.** `splitHalf` sorts an item's citations by case id and puts even
positions in the fit half and odd positions in the score half. Sorting first is what makes the split
reproducible and outcome-blind: a split that balanced helped against harmed would have read the thing it
is meant to predict, and every item would look stable. The rule is then fitted on one half, scored on the
other, and the two directions are pooled so neither half is privileged.

**The verdicts are closed.** A threshold is chosen on dev subject to two floors — it must keep at least
10% of the corpus, and it must earn at least zero — and applied unchanged to train. The transfer is
`holds`, `reverses` or `undecided`, and `undecided` means the train effect is smaller than that fold can
resolve. That third value is the whole point: a null read as a failure is a revert on noise, and a null
read as a success is a claim nobody measured.

**Two deltas per gate, and only one of them is comparable.** `deltaPp` is over the cases the gate keeps —
"does the pack work where it is served". `deltaOfCorpusPp` counts the abstained cases as no change — "what
does the gate deliver". A table showing only the first lets a gate that keeps 5% of a corpus outrank the
corpus.

**What the module is not.** It does not decide admission, and no product path imports it: it reads two
committed records and reports. The one product-relevant fact it establishes is negative — the sign of an
item's effect does not survive being fitted on half of its own record (20 of 35 items agree on dev,
p = 0.50; 8 of 12 on train, p = 0.39) — and a rule that cannot be fitted out of sample cannot be shipped
as a selector.

**The supply it counts.** `supplyOf` reports the distinct statements behind the injections, because store
size and supply are different facts: 186 items on dev are 68 sentences repeated across scopes, 2,971
injections, 43.7 per sentence, and at least 8 of the 68 name a column, table or identifier. A claim reused at that
rate has to be universal; the next round's work is what the claims say, not which ones to serve.

## The write-side content screen (R300)

`assessWrite` has four rules and all but one read *evidence*; none reads *what the claim says*. R294's
partition says that is the missing dimension: a claim about a count reads −2.98pp on the dev recordings
and −1.51pp on train, while the rest reads +0.96 and +0.21, with the aggregate half the *easier* half on
both folds. So the layer gained a content screen, and it sits where content is still the candidate's own
words.

**Where it runs.** `sanitize()` in `distill/distiller.ts`, before the injection scan. Two refusals can
fire on one claim (unsafe and aggregate), and only one of them is actionable by the host that turned the
screen on, so the reasons are counted apart: `rejectedAggregate` is not folded into `rejectedUnsafe`.

**Why the write side.** R299 priced the read side: a rule that refuses items by their own helped/harmed
record cannot be fitted out of sample (20 of 35 items keep their sign on dev, p = 0.50), and a threshold
on an outcome-blind feature earns at most 0.00pp on dev at any setting. A claim that is harmful *in
general* therefore has to be refused when it is written. There is no read-time filter left that could
catch it.

**What the predicate is.** `AGGREGATE_MARKER = /\b(count|sum|avg|min|max)\b/i`, R294's own, because the
reading and the rule must be one predicate or the reading does not describe the rule. It is narrow on
purpose: `maximum`, `average` and `ratio` pass. That is a known false negative and it is why the thing is
an admission rule rather than a classifier — it is allowed to miss and it is not allowed to guess. The
wide marker lives with the reading (`eval/bin/aggregate-screen.ts`), not with the rule, so it cannot be
shipped by accident.

**Why the default is off.** The evidence is a partition of an observational corpus, not a randomised
comparison: the two halves are different questions. `DistillOptions.rejectAggregates` is therefore a
switch a host turns on, and R300 registers the arm that would justify turning it on by default.

**The migration.** A switch stops the next write and does nothing to the store. `retireAggregateClaims`
withdraws what is already there, idempotently, keeping the evidence and recording
`statusReason: 'aggregate-screen'` — a withdrawal has to be auditable rather than a disappearance. The
predicate is injectable so the wide marker can be measured over the same store instead of re-implemented.

**The dose confound, stated in the type.** Filtering a pack changes which claims it carries and how many.
On dev it moves pack sizes from `{1: 97, 2: 1,437}` to `{0: 137, 1: 831, 2: 566}`; a one-claim pack is its
own treatment. Any arm measuring the screen has to run beside `full-one`, and the module says so where the
arm is defined rather than in a note someone may not read.


## The control plane and its store (R303)

**The problem it answers.** Every question above is "may this be injected". None of them is "has this
flywheel decided anything, and may we promote it" — which is the question a team asks at the end of a
week, and the one a vendor answers with a dashboard backed by a service. The control plane is that half,
and it is deliberately not a service: it is a pure function and a log.

**The shape.** `transition(state, command, at) → { state, effects, result }`. Thirteen commands
(`dataset.create`, `dataset.fromTraces`, `evaluator.register`, `online.rule`, `experiment.record`,
`experiment.compare`, `prompt.version`, `prompt.promote`, `label.attach`, `ablation.record`,
`cycle.assess`, `rollback.prepare`, `gate.evaluate`), four effect kinds (`store.put`, `store.del`,
`event`, `gate`), and one shell that owns the clock, the store and a queue.

**Thirteen commands produce twenty-six effects: ten `store.put`, one `store.del`, thirteen `event`, two
`gate`.** That total is computed by a test rather than asserted by this paragraph, and the composition
matters more than the total: a number alone would be satisfied by fourteen commands of the wrong shape.

**Readings do not write rows.** `experiment.compare`, `cycle.assess` and `gate.evaluate` emit a gate and
an event and no store effect. A cycle report is a reading; the moment it is also a row there are two
representations of one fact, and the one that is queried eventually disagrees with the one that is
replayed. What the report contains is the *event's outcome*, which is exactly what a replay reads.

**The two hashes.** Each event carries `stateHash` (the state it produced) and `effectHash` (the effects
it asked for). `rehydrate` recomputes both and compares. That is what turns "the log is complete" into a
comparison: a truncated log fails on the sequence gap, a reordered one fails on the first state hash, an
edited one fails on the event it was edited in. The failure is reported with the sequence number, because
"the log does not replay" and "event 812 does not replay" are different amounts of help.

**Three stores, one answer.** `MemoryStore` and `JsonlStore` are implemented independently — not as a
subclass of a shared base — and driven through the same thirteen commands; the test asserts one
`stateHash` and one `effectHash` across memory, a memory-backed JSONL sink and a file. The independence is
the point: two subclasses of one implementation agreeing with each other is not evidence.

**The store port is a structural copy of cortex's `Storage`** — `(table, key, value)`, a prefix/tag
predicate, a transaction callback, `close` — with two additions and one deliberate difference. The
additions are `appendEvent`/`listEvents` and `StoreTransaction.appendEvent`: a store that can write rows
but not the log can commit half a command, and the half it loses is the one that makes the state
recoverable. The difference is that `query` returns rows *carrying their key*; a listing that cannot name
its rows forces a per-row lookup, and every caller here needs the name.

**Why the JSONL adapter has no `node:` import.** It takes a two-method `LineSink` (`append`, `read`) and
ships the filesystem sink with the server package. The SDK is bundled for the browser
(`bundle-size.mjs` builds with `platform: browser`, where a Node builtin is an error), and an adapter that
is convenient in a process is a build failure in a page.

**Two defects this round found in the gates around it.** `release-units.test.ts` collected the subpaths a
barrel advertises with `/([a-z]+)/`, and `coupling.ts` matched import specifiers with `([a-z/]+)`: neither
could see a hyphen, so `./control-plane` was invisible to the gate that exists to check it and to the
walker that counts cross-layer edges. Both patterns now admit `-`, and both carry the reason.

## Six stores, one port, and a parity claim measured in bytes (R304)

**The problem it answers.** R303 shipped a control plane whose only stores were memory and JSONL. That
is enough to prove the state machine and not enough to run it: a team that wants the flywheel in
production has a Postgres, or a SQLite file, or a service on the other side of a socket, or Cortex
already holding its memory. Each of those is a chance to reimplement the port slightly differently and
to disagree about what a transaction is.

**The shape.** One port (`ControlPlaneStore`: `get`, `put`, `del`, `query`, `appendEvent`, `listEvents`,
`transaction`, `close`), six adapters, and a conformance suite that is *the same suite* the SDK's two
stores run — not a second one written against the adapters, because a second suite is a second
definition of correct. `stores/index.ts` is the table a host reads: memory, `jsonl`, `sqlite`,
`postgres`, `remote`, `cortex`.

**`serverMatchesSdk` is a byte comparison, not a field comparison.** One command sequence is applied
twice — once by calling the plane, once by POSTing the command to `/commands` — and the receipt is
compared as `JSON.stringify(direct) === body`. A field-by-field comparison passes three failures this
catches: a key the serialiser dropped because it was `undefined`, an ordering that changed, and an
`int8` column that arrived as a string. The measurement is `eval:parity`: **13/13 receipts identical**,
bodies of 112 to 358 bytes so the thirteen are answers rather than stubs, effect census **`store.put` 10
/ `store.del` 1 / `event` 13 / `gate` 2** folded from the script rather than quoted, and both planes on
**`stateHash 8d9e99b0b99af232`**.

**Two planes, not one.** The obvious implementation drives one plane twice and compares the second
receipt to the first — which compares a receipt to its own sequel, because the second application starts
from a state the first produced. So `verifyParity` builds two planes on **one constant clock**: a
receipt carries the state hash, the state hash carries the clock reading, and two planes that read a
real clock at different instants can disagree for a reason that has nothing to do with the wire. Two
further claims come with the byte match, because two implementations can agree on every answer and
leave different state behind: the planes end on the same `stateHash`, and `rehydrate` on each reproduces
it from its own log.

**One SQL implementation, two dialects.** SQLite and Postgres differ in one thing this store cares
about — how a parameter is spelled, `?` versus `$n` — so `sql.ts` holds the statements once and a
`SqlDialect` holds the placeholder. Two files would be two chances to disagree about whether a failed
transaction rolls back, and each copy would pass its own tests. The stronger claim is that the Postgres
spelling is *executed*: SQLite accepts `$1` as a named parameter, so every `POSTGRES` statement runs,
unmodified, against a real engine. What that proves is syntax and binding. What it does not prove is
Postgres' type system, its `C` collation, or concurrent `on conflict` — `pg.ts` says so where a reader
will find it, because an untested line that is described as tested is worse than one that is described
as untested.

**Three details in the SQL that are not style.** A prefix predicate is `substr(k, 1, n) = p` and never
`LIKE p || '%'`, because SQLite's `LIKE` folds ASCII case and Postgres' does not — one text, two
predicates. `seq` and `at` are `bigint` columns read back through `Number`, because node-postgres
returns an `int8` as a *string* and the first comparison against a number would fail with a message
about nothing. And the unbounded page limit is `Number.MAX_SAFE_INTEGER` written as SQL text rather than
2^63−1 bound as a parameter, because a value above 2^53 is not representable as a JavaScript number and
binding one is how SQLite answers "datatype mismatch" to a page with an offset and no limit.

**A transaction is connection state.** `BEGIN`/`COMMIT` belong to a connection, not to a statement, so
units of work are queued and `depth` is tracked; a write that arrives *outside* the callback is refused
with `use the handle the callback was given` rather than silently joined to somebody else's transaction.
Every write opens one if it is not already inside one, because tags live in their own table and a `put`
that wrote the row and then failed on its tags would leave a row listed under a name it no longer has.

**A callback cannot be sent to another process.** That is the whole difficulty of `remote.ts`. The
callback runs locally against a buffer that records the writes, and the buffer travels as one `ops`
request the peer applies inside one transaction; a throw before the end sends nothing. Two consequences
are written down rather than hidden: a read inside the callback sees the buffer plus the peer and
cannot see another writer's uncommitted work — weaker than a local transaction's single snapshot — and
a retry re-sends a buffer the peer may already have applied, so the peer's transaction must be
idempotent per write. The tests mount `handleStoreRpc` on a real `node:http` server, so the client is
exercised over a socket rather than over a stub.

**Cortex holds rows in a row space, and the log is rows too.** A row is `{k, v}` in `control_rows`,
tagged `cp:row` so a prefix scan can find them, `t:<table>` so one table can be listed, and `g:<tag>` for
each tag a caller attached. An event is a row in `control_events` keyed `ev:<seq>` with the sequence
zero-padded to twelve digits so that lexicographic order is numeric order. The log's head is the meta row
`(control_meta, log-head)`, written **in the same transaction** as the event it names: two rows that must
agree, written separately, are two rows that will eventually disagree.

**The defect this round found.** `normaliseCommand` ended with `default: return input as Command`, so a
command with an unknown `kind` passed through to `applyCommand`'s exhaustive switch, returned
`undefined`, and became a `TypeError` — an HTTP **500** for what is plainly a **400**. The fix is a
preamble that tests `isCommandKind` and throws `MG_E_CONFIG: unknown command kind: …` before anything
else looks at the input. It is the same class of bug as the layer table: a default branch that converts
"this cannot happen" into "this happened and nobody named it".

**What the round does not claim.** No Postgres server, no network partition, no concurrent writer, no
migration story for an existing schema. The `sql` adapters are proven against a real engine for SQLite
and against a real engine *with Postgres' syntax* for Postgres; the gap is named in `pg.ts` rather than
papered over.

## A third publish unit, thirteen events, and two renderers that must agree (R305)

**The problem it answers.** R304 finished the control plane: thirteen commands, four effect kinds, six
stores, and a byte-level proof that the HTTP face is the library. All of it produced `CycleReport` objects
and none of it could show one. A flywheel that computes a verdict nobody can look at is a flywheel whose
verdict gets read out of a database by hand.

**The shape.** A third publish unit, `@agentix-e/microglia-ui`, and one new route on the server. The unit
holds four pieces that are useful separately: a catalogue (what a screen may contain), a line language
(what a screen says), two renderers and a decoder. The dependency edge runs `server → ui → sdk` and never
back: the server produces the stream the presentation unit decodes, so the event types have one definition
and a host that only wants the SDK installs neither of the other two.

**Thirteen events over ten types is a contract, not a serialisation.** A report has fifteen fields; a
stream that carried them would be a JSON blob with a type tag. The stream is a narrative with a fixed
shape — run, snapshot, delta, text, interrupt, finish — and each part earns its place by *when* it
arrives:

```text
RUN_STARTED → STATE_SNAPSHOT → STEP_STARTED → STATE_DELTA → STEP_FINISHED
            → TEXT_MESSAGE_START → TEXT_MESSAGE_CONTENT ×4 → TEXT_MESSAGE_END
            → CUSTOM (interrupt) → RUN_FINISHED
```

**The snapshot and the delta are split by lifetime.** Everything that does not change — the cycle id, the
suite revision, the catalogue the client agreed to, the case count — is in the snapshot. Everything the
measurement produced — the delta, the interval, the cost, the contamination rate, the blockers — arrives in
one `STATE_DELTA`. The split is not tidiness: a snapshot that carried the readings would make the delta
decorative, and a decoder that dropped the delta would look correct until the first stream where the two
disagreed. Split by lifetime and the delta is the *only* route the numbers take to a screen, so dropping it
draws a frame with no readings — a failure a test can see.

**`add` creates the container it needs.** A JSON pointer that descends through a key the snapshot never
declared creates an array when the next segment is a digit and an object otherwise, because a delta that
could only fill a declared shape would need a snapshot change for every new field — the opposite of what a
delta is for. A pointer that descends through a *scalar* is refused with the whole path in the message: the
caller wrote one path and has to find it in one glance.

**Four lines carry the screen, and the two renderers must not share an input.** The bundled renderer builds
the tree from the facts; the custom renderer parses the four lines and resolves them against the catalogue.
`eval:agui` asserts the two trees are equal, which makes the text a *lossless* encoding of the screen —
that is what lets a terminal or a transcript show what a bundled front end shows. The case that keeps the
assertion from being a tautology is the one that changes a single digit in the text and expects the trees to
differ: two renderers that both read the text agree no matter what it says.

**Forward references are the skeleton.** `root = Card(["header", "metric", "gate"])` names three nodes that
do not exist yet, so a renderer can draw the frame and fill the slots as the lines arrive. A nested tree
would have to be complete before anything could be drawn, and a skeleton would need a second mechanism.

**Positional props, and the version that pays for them.** `Metric("pass^1", 0.8333, 0.02)` binds label,
value and uncertainty in the order the catalogue declares them. Named props would make each line longer and
the compiler would emit the larger half of a JSON object. The cost is real: reordering a prop changes what
every existing line means, so it is a catalogue *version* change rather than a code change — and the version
travels in the snapshot, which is how a client discovers it is one version behind.

**No `zod`.** A props table is a name and one of three kinds; validating it is a loop. A schema library
would add eleven kilobytes to a package whose whole promise is that a host can delete it, and the four kinds
are closed on purpose: a fifth is the moment to reconsider.

**The catalogue is the boundary.** A component outside it has no renderer to reach, so "not registered" is a
refusal rather than a badly drawn rectangle. The producer refuses at compile time and the consumer refuses
again at decode time — not because we expect a hostile producer, but because the two refusals are the same
rule stated where each of them can enforce it. The language is line-oriented and deliberately small for the
same reason: every addition to the grammar is a place where "render text" becomes "execute text".

**An approval is refusable.** The `CUSTOM` interrupt carries the hash of the proposal the human is shown,
and the response carries it back. `verifyActionResponse` re-hashes the proposal rather than trusting the
hash it arrived with, so a stream assembled by something other than the producer — any proposal, any hash —
is refused. The failure it prevents is silent otherwise, and the window between showing a proposal and
executing it is exactly where the proposal can change.

**The defect this round found, and it was ours twice.** `bin/coupling.ts` and `readme-layers.test.ts` each
had their own walk over the production tree. R305 added a `ui` layer, taught the command to walk it, and
forgot the test — so the README table (checked against the test's walk) and the ledger (written by the
command's walk) disagreed about a layer that existed in both. The fix is one walk, `eval/sources.ts`, that
both import: **a second walk is a second answer**, and the two diverge on exactly the commit that changes
the tree. Two smaller ones are recorded in the audit record: the bundled-line counter subtracts one and reports three
against four, and a `TEXT_MESSAGE_END` for a message that is not the open one used to close the open one.

**What the round does not claim.** No rendered pixels: the tree is where this package's job ends, and both
"renderers" produce the same `UiNode`. No interactive client: the approval round trip is two functions and a
hash, and the transport that carries it belongs to the host. No streaming from the producer — `toAgUiStream`
returns an array and `encodeAgUiSse` writes frames; a producer that emitted frame by frame as it computed
would be a different, and better, design that this round did not need, because a cycle report is one
object that already exists in full.


## One journal, two stores: cortex as the memory layer (R306)

The product's claim is a *decision procedure*: which experiences become knowledge, which knowledge is
served at which moment, and what happens when one of them was wrong. That procedure needs storage and must
not become storage. The seam that keeps the two apart is the `Journal` port — `load()` a snapshot,
append a record, `rewrite()` the log — and everything that ranks, filters, expires, erases or re-derives
sits above it, in exactly one implementation (`EmbeddedMemory`).

```
        MemoryPort  (what capture / distill / apply / recall know about)
             │
      EmbeddedMemory  ── scope as an index, BM25 normalisation, confidence weight,
             │           specificity bonus, exclusion skip, erasure re-derivation
          Journal
        ┌────┴─────────────┐
  MemoryJournal       CortexJournal          ← the seam that R306 filled
  (in process)        (cortex `Storage`)
        │                   │
     JsonlJournal          memories / k:<id> / microglia_events / …
   (a directory)        (the host's own database)
```

Cortex does not get a second memory implementation; it gets a journal. `EmbeddedMemory.open(new
CortexJournal({ storage }))` is a cortex-backed store that answers the same queries the same way, and the
differential reading (`pnpm eval:cortex-memory -- --check`) is what keeps that claim from becoming
rhetoric: one scripted sequence, two journals, equal listings, equal packs **in the same order with the
same scores**, equal erasure report.

### Two rows per item, and the second one is the rule

| row | key | written by | read by |
|---|---|---|---|
| microglia's item | `microglia_knowledge` / `k:<id>` | the journal | the journal, on open |
| cortex's memory | `memories` / `<id>` | the journal, and `CortexProjection` | cortex's value gate, FSRS scheduler, contradiction pass |

The memories row is not a cache of the item. It is the admission rule: `load()` serves an item only when
its `memories` row exists **and** its `value` is at or above `CORTEX_ADMIT_THRESHOLD`, so the host's own
eviction, contradiction or erasure in cortex removes the item from packs without a single write to
microglia's tables. That is the operational difference between "cortex is the memory layer" and "cortex is
a key-value bucket microglia happens to use".

The cost is stated rather than hidden: the gate is read at `open()`, so a memory penalised *during* a
session is still served for the rest of that session. One memory per flywheel cycle makes that the right
trade; a long-lived process needs a journal that re-reads, and `admit` is where such a host would say so.

### Why the journal was not allowed to be a second implementation

A `CortexMemory implements MemoryPort` would have been the third time this repository gave one contract two
readers, and the first two both ended as defects: R303 taught the coupling walker a new layer and not the
README test, R304 hard-coded an edge count in two places. The selection arithmetic here — scope as an
index, normalised BM25, the confidence weight, the specificity bonus, the exclusion skip — is the part a
second implementation would have silently re-derived, with a different tie-break.

### The contract moved down once

`CortexStorage`, `MemoryValue`, `Fact`, the table names and the projection functions lived in
`server/stores/cortex.ts` while the projection was their only reader. The journal made them a contract with
two readers, so R306 moved the structural copy into `memory/cortex-contract.ts` — the portable entry — and
`server/stores` re-exports it. One copy, checked against the real cortex build by
`scripts/cortex-conformance.mjs` in the `cortex` workflow, which is the only place the copy can be wrong in
a way the local suite cannot see.

### What the suite gained

| file | claim |
|---|---|
| `memory/__tests__/cortex-journal.test.ts` | 19 cases: differential equality (order, scores, erasure), reverse-order storage, admission at threshold vs `admit: 0`, host eviction and re-admission, tag/`reads` projection, transaction rollback, write serialisation, `rewrite` pruning, close semantics, schema refusal |
| `memory/__tests__/cortex-contract.test.ts` | 7 cases: every optional scope tag, `value` = fused confidence, `reads` = applied, semantic vs episodic, stability floor, triple splitting including the no-period and one-word fallbacks |
| `eval/__tests__/in-memory-cortex-storage.test.ts` | 6 cases: tag filter + prefix + page order, two kinds of absence, insertion order and its reverse, rollback, write log, untagged rows |

Coverage of the three new modules is 100 / 100 / 100 / 100, 100 / 100 / 100 / 100 and 100 / 96.96 / 100 /
100; the last file's remaining branch arms are chained optional calls, the same v8 accounting artefact
recorded for `app.ts` in the internal design.


## Three arms, and the difference between knowing and choosing (R307)

Every τ² contrast this project published before R307 is a difference of two *objects*: `memory` against τ²'s
own agent, `scaffold` (the wrapper over an empty store) against `memory`. Those four published contrasts all
move more than one thing. `memory − reference` moves the store, the wrapper's prompt, the `<rules>` block, the
recall call and the ranking decision at once; `memory − scaffold` removes the knowledge and leaves the wrapper.
What was never separated is the last term: **the decision to speak a particular item at a particular moment**,
which is the entire difference between microglia and "a file the prompt reads".

```
   reference ──── knowledge ────▶ held ──── selection ────▶ memory
        └───────────────────── net ──────────────────────┘
```

### The mechanism is one wrapper

`holdServe(recall)` wraps a facade callback: the first request is answered by the live host — same store, same
knobs, same query — and that answer is replayed for every request after it. Three decisions are load-bearing:

1. **Silence is held too.** Re-asking while the pack is empty would make the arm live exactly on the requests
   where a store has least to say, which is where ranking and replay differ most.
2. **A failed first call holds nothing.** The facade turns a throw into a 500 and the agent continues without a
   pack; caching that would turn a socket failure into a permanently empty memory for the phase.
3. **The census counts requests.** `asked = 1, replayed = 74` is the arm working; `asked = 75` is a dispatch
   that set the variable and reached an unwrapped facade, and the two must not print the same sentence. The
   artefact carries the census (`tau2.held`), so the mechanism is checkable from the file alone.

### The name is `held`, not `frozen`

This repository already says "the frozen store" about the store that stops learning while the evaluation phase
runs. Two meanings of one word in one lane is how a reader compares the wrong two arms, so the arm is named for
the thing it holds.

### What the arm cannot be asked

A rehearsal — replaying the learn half's own cases through the store — prices repair, and the held arm answers
every question with one answer, so a rehearsal of it would measure the treatment instead of the store. The
driver refuses the combination at module load rather than skipping it: a skip leaves the `rehearsal` block
absent, and absence is how this lane spells "not bought".

### The decomposition is carried as a patch

`threeArmReading` returns the three contrasts *and* a `STATE_DELTA` patch at `/hostArms`, so the same numbers a
report quotes can be rendered by the presentation layer that shows cycles. The patch type is declared in
`eval` rather than imported from `ui`, because the layer order is `protocol → core → sql → eval → browser → ui →
node`; the two shapes are held together by a test in `packages/ui`, which may import downward, that decodes the
patch and asserts the numbers survive.

### What the suite gained

| file | claim |
|---|---|
| `eval/__tests__/tau2-held.test.ts` | 6 cases: replay identity, silence held, a throw freezes nothing, the decision travels with the block, a copy per answer, `asked + replayed` = requests |
| `eval/__tests__/three-arm.test.ts` | 8 cases: +20/+20/+40 decomposition, BENEFIT, a negative selection reported as HARM, a flat grid as UNRESOLVED, three refusals, reproducibility by seed |
| `eval/__tests__/three-arm-bin.test.ts` | 7 cases: four refusals as a process, `--write` then `--check`, a hand-edited artefact caught, a missing artefact refused |
| `ui/src/__tests__/three-arm-state.test.ts` | 2 cases: the patch merges into a decoded state with its numbers, a flat grid carries no direction |

`tau2-held.ts` and `three-arm.ts` are at 100 / 100 / 100 / 100.


### R328 stall-mechanics module (zero-call harm/gain mechanism)

`eval/stall-mechanics.ts` decomposes *how* a stored memory changes behaviour on the games it flips.
It reads one archived ALFWorld audit whose per-game trace marks no-op observations (`1`) against
effective actions (`0`), pairs control and memory arms by game id, and separates four outcome classes
(gain, regression, bothWin, bothLose). For each class and arm it reports the mean no-op count, longest
run and terminal run (the trailing streak a game never escaped before its cap). Two mirror Wilson rates
at thresholds 3/5/10 quantify an **induced regression** (memory stalled, control did not) against a
**broken gain** (control stalled, memory did not), each over its eligible outcome set. It is a pure
module with no `node:` import, exporting `buildStallMechanics` / `checkStallMechanics` /
`stallMechanicsLines` through the `/eval` subpath; its only dependency is the eval-layer Wilson helper,
so it adds no cross-layer coupling. The CLI `eval/bin/stall-mechanics.ts` writes the record and
`--check` re-derives it byte-for-byte; both `pnpm check` and the `host-arms` workflow gate run the check.
Readings are descriptive co-occurrences over archived temperature-zero runs, not causal replays.

| file | claim |
|---|---|
| `eval/__tests__/stall-mechanics.test.ts` | 23 cases: schema, four classes, no-op/longest/terminal runs, empty trace→0 not NaN, threshold stalls, Wilson induced/broken, eligible=0, byte check, drift, print lines, all validation branches, real-archive smoke |
| `eval/__tests__/stall-mechanics-bin.test.ts` | 10 cases: write+check, missing/drifted/wrong-schema record, bad JSON/cells/arms/sentinel/episodes/game-sets, real-archive smoke |

`stall-mechanics.ts` is at 100 / 100 / 100 / 100.


### R329 cross-task-harm module (zero-call harm comparability)

`eval/cross-task-harm.ts` reorganises seven already-published harm artefacts — ALFWorld's
gain-regression (R326), cross-replicate variance (R327) and terminal-stall (R328), plus BIRD's
admission, out-of-sample, validity and ledger projections — under one cross-task vocabulary without
calling a model. Per task it records the paired flips (helps/harms), the count and rate exchange
ratios, the signed net effect with its published interval, a mechanism class, and the read-time
gate's recovery against its ceiling. It declares two comparable dimensions (exchange ratio, effect
direction) and three non-comparable ones, and emits a cross-task verdict (`homogeneous`) only on the
comparable dimensions — refusing a cross-task accuracy rank. It is a pure module exporting
`buildCrossTaskHarm` / `checkCrossTaskHarm` / `crossTaskHarmLines` through the `/eval` subpath; its
only dependency is the eval-layer Wilson helper, so it adds no cross-layer coupling. The CLI
`eval/bin/cross-task-harm.ts` extracts each published scalar by a fixed path with a sha256 per source,
cross-checks that BIRD's out-of-sample net agrees with the admission exchange, and `--check` re-derives
the record byte-for-byte; both `pnpm check` and the `host-arms` workflow gate run the check.

| file | claim |
|---|---|
| `eval/__tests__/cross-task-harm.test.ts` | 24 cases: both exchange denominators, eligible-set divergence, null/zero division, Wilson flip interval, three direction states, recovery clamp, homogeneous/heterogeneous verdicts, five dimensions, byte check, nine validation branches, real-archive smoke |
| `eval/__tests__/cross-task-harm-bin.test.ts` | 9 cases: write+check, missing/drifted/wrong-schema, bad JSON/cell, net disagreement, missing verdicts, non-finite scalar, real-archive smoke |

`cross-task-harm.ts` is at 100 / 100 / 100 / 100.


### R330 amac-admission module (zero-call write-side gate)

`packages/microglia/src/eval/amac-admission.ts` replicates A-MAC's linear admission score
`S(m)=Σ wᵢ fᵢ` over five interpretable factors and emits a byte-recomputable record
(schema `microglia.amac-admission/1`). It lives in the eval layer, is exported through the `/eval`
subpath, and depends only on `node:crypto` — no sql/core/cortex coupling. The CLI
`eval/bin/amac-admission.ts` derives the fixture sha256 from the file bytes (never trusts an inline
field), builds the record, and `--check` rebuilds it to refuse drifted scores, ablations or a stale
hash. Confidence uses token LCS-based ROUGE-L; recency uses a configurable half-life; conflict merge
uses token Jaccard and keeps the higher-scoring candidate. Leave-one-out ablations renormalise the
remaining weights; a dominance verdict is emitted only when the largest drop is positive and that
factor alone outclassifies every other alone. Four-dimension coverage is 100% over 40 cases.


### R331 rem-lifecycle module (zero-call use-side gate)

`packages/microglia/src/eval/rem-lifecycle.ts` replicates REM's three use-side decisions and emits a byte-recomputable record (schema `microglia.rem-lifecycle/1`). It lives in the eval layer, is exported through the `/eval` subpath, and depends only on `node:crypto` — no sql/core/cortex coupling. Coverage is the fraction of a form's identifiers later present in the agent's usage set; compression is trajectory/document tokens; the gate fires on the first genuine verification failure and evicts after one exposure. Four verdicts (form ordering, compression, lifecycle dominance, recipient misfit) are derived from the committed fixture — reported paper numbers are reference-only and never used to decide them — so a degraded fixture automatically flips `replicationVerified` to false. The CLI `eval/bin/rem-lifecycle.ts` derives the fixture sha256 from the file bytes (never trusts an inline field), and `--check` rebuilds the record to refuse drifted coverage, ablations or a stale hash. Four-dimension coverage is 100% over 53 cases plus 8 CLI cases.


### R332 admission-recall-interaction module (zero-call 2x2 audit)

`packages/microglia/src/eval/admission-recall-interaction.ts` crosses the R330 write-side admission and R331 use-side recall decisions into a 2x2 factorial audit and emits a byte-recomputable record (schema `microglia.admission-recall-interaction/1`). It lives in the eval layer, is exported through the `/eval` subpath, and depends only on `node:crypto` — no sql/core/cortex coupling. The four cells are committed scalars (solved, harm, costK, personalization) over one taskCount; every effect is arithmetic over them. Main effects are marginal-mean differences; the interaction contrast is the permissive recall slope minus the strict slope on harm; composite masking uses min-max-normalised solved share plus personalization. Three verdicts (admission dominance, interaction super-additivity, composite masking) are derived from the fixture — reported paper numbers are reference-only and never decide them — and combine into `replicationVerified`. Residual harm after gating is reported as an honest boundary but deliberately excluded from the verdict so a known limitation cannot inflate the pass. The CLI `eval/bin/admission-recall-interaction.ts` derives the fixture sha256 from the file bytes and `--check` rebuilds the record to refuse drift. Four-dimension coverage is 100% over 54 cases.


### R334 sequential-stopping module (zero-call three-strategy harness)

`packages/microglia/src/eval/sequential-stopping.ts` implements three sequential-stopping rules behind one runtime switch and emits a byte-recomputable record (schema `microglia.sequential-stopping/1`). It lives in the eval layer, is exported through the `/eval` subpath, and depends only on `node:crypto` — no sql/core/cortex coupling. `wilson` is a Wilson score CI-width precision rule (honestly reported as NOT anytime-valid); `msprt` is a Beta(1,1)-mixture Bernoulli likelihood ratio against a point null (anytime-valid by Ville's inequality); `eprocess` evaluates that ratio at the least-favourable null in a composite interval (anytime-valid, conservative). `stopDecision(strategy, trial, cfg)` checks every `batch` samples and returns the first stop; `selectStopper(scenario)` is a pure deterministic scenario-to-strategy map with no LLM in the control plane. Four verdicts (anytime validity, ESS saving, naive-peek inflation, selector correctness) are derived from four committed 0/1 trajectories; published savings are reference-only. The CLI `eval/bin/sequential-stopping.ts` derives the fixture sha256 from file bytes and `--check` rebuilds the record to refuse drift. Four-dimension coverage is 100% over 51 cases.


### R335 judge-cost-cascade module (zero-call 3-tier cost model)

`packages/microglia/src/eval/judge-cost-cascade.ts` models a tiered judge cost cascade and emits a byte-recomputable record (schema `microglia.judge-cost-cascade/1`). It lives in the eval layer, is exported through the `/eval` subpath, and depends only on `node:crypto` — no sql/core/cortex coupling. Three tiers are registered: `cheap-prefilter` (non-LLM), `composite` (all rubrics in one LLM call) and `toon` (compact output). Every figure is arithmetic over per-check baseline/cascade call and token counters in the fixture; `savingPct(baseline, cascade)` is the shared reduction primitive. `verdictChangePct` counts prefilter-resolved checks whose prefilter verdict disagrees with the full judge. Five verdicts (prefilter share, verdict delta, input/output saving, call reduction) combine into `replicationVerified`; published field figures (72/0.4/61-71/30) are reference-only and never decide them. The CLI `eval/bin/judge-cost-cascade.ts` derives the fixture sha256 from file bytes and `--check` rebuilds the record to refuse drift. Four-dimension coverage is 100% over 36 cases.


### R335 prefix-batch-schedule module (zero-call conservative stacking)

`packages/microglia/src/eval/prefix-batch-schedule.ts` models conservative stacking of prefix caching, the batch API and off-peak scheduling, and emits a byte-recomputable record (schema `microglia.prefix-batch-schedule/1`). It lives in the eval layer, is exported through the `/eval` subpath, and depends only on `node:crypto` — no sql/core/cortex coupling. `inputCost` bills only the stable prefix at the cache-hit rate while variable tokens pay the peak rate. `effectiveScheduleFactor(batch, offpeak, naiveStack)` returns 1 (no lever), 0.5 (one lever or the conservative two-lever cap), and 0.25 only when `naiveStack` is explicitly enabled as a labelled counterexample. `naiveStackedCost` reproduces the ~1% multiplication folklore to show it is not an achievable bill. Four verdicts (prefix-cache effectiveness, schedule cap, saving band, prefix monotonicity) are arithmetic over one rate card and workload; vendor discounts are reference-only. The CLI `eval/bin/prefix-batch-schedule.ts` derives the fixture sha256 from file bytes and `--check` rebuilds the record to refuse drift. Four-dimension coverage is 100% over 37 cases.


### R336 predictive-surprisal-gate module (zero-call PreCoMem update rule)

`packages/microglia/src/eval/predictive-surprisal-gate.ts` replicates the memory-update rule of PreCoMem (NeurIPS 2026, arXiv 2610.29467) and emits a byte-recomputable record (schema `microglia.predictive-surprisal-gate/1`). It lives in the eval layer, is exported through the `/eval` subpath, and depends only on `node:crypto` — no sql/core/cortex coupling, no scenario words (core coupled stays 0). Pure primitives: `retrievalReliability` (1−normalised top-K entropy), `rawSurprisal` (λ-weighted semantic-deviation/contradiction mix), `effectiveSurprisal` (rho×raw), `gateAction` (two thresholds 0.2/0.6 to MAINTAIN/PROFILE/CORRECT), `maintainUpdate` (w+η(1−w)), `correctUpdate` (w·exp(−β·x·ζ)) and `profileInit` (half category-baseline + half clipped confidence). Six verdicts compose into `replicationVerified`; `correctTargetsOnlyContradicted` and `maintainStaysBounded` each require at least one actual update so they remain genuinely falsifiable (not vacuously true). The CLI `eval/bin/predictive-surprisal-gate.ts` derives the fixture sha256 from file bytes and `--check` rebuilds the record to refuse drift. Four-dimension coverage is 100% over 61 cases.


### R337 proactive-interference-gate module (zero-call PI-LLM use rule)

`packages/microglia/src/eval/proactive-interference-gate.ts` replicates the proactive-interference use rule of PI-LLM (ICML 2025), MINTEval (2026) and SleepGate (arXiv 2603.14517) and emits a byte-recomputable record (schema `microglia.proactive-interference-gate/1`). It lives in the eval layer, is exported through the `/eval` subpath, and depends only on `node:crypto` — no sql/core/cortex coupling and no scenario words (core coupled stays 0). Pure primitives: `logLinearReliability` (clamp(base−slope·log2(1+d))), `primacyShare` (sigmoid((d−midpoint)/temp)), `errorStage` (RECENCY below the midpoint, PRIMACY at or above), `insertionBias` (inserts over all mutating operations), `forgetGain` (inert unless honored) and `compactionGain` (R(min(d,target))−R(d)). Six verdicts — logLinearFit, errorStageShift, insertionBiasHoarding, forgetNoRescue, compactionGainMonotone and contrastReliabilityOrdering — compose into `replicationVerified`; each is flipped by a dedicated negative-case test so no verdict is vacuously true. The CLI `eval/bin/proactive-interference-gate.ts` derives the fixture sha256 from file bytes and `--check` rebuilds the record to refuse drift. Four-dimension coverage is 100% over 45 cases.


### R338 causal-memory-selection module (zero-call CMI selection rule)

`packages/microglia/src/eval/causal-memory-selection.ts` replicates the Causal Memory Intervention (CMI) selection rule of "Causal Intervention-Based Memory Selection for Long-Horizon LLM Agents" (arXiv 2605.17641) and emits a byte-recomputable record (schema `microglia.causal-memory-selection/1`). It lives in the eval layer, is exported through the `/eval` subpath, and depends only on `node:crypto` — no sql/core/cortex coupling and no scenario words (core coupled stays 0). The rule selects a candidate memory only when its measured causal effect is positive and stable: `causalGain = doMemory − doNone`, `instability = |doMemory − doPerturbed|`, and `selected = (gain ≥ tauGain && instability ≤ tauInstability)`. It reads only measured scores, never the ground-truth `kind`, so the rule cannot peek at labels; `kind` exists solely to grade verdicts. Pure primitives: `causalGain`, `instability`, `isSelected`, `topKIds` (score-descending, id tie-break) and `countKind`. Six falsifiable verdicts — usefulAllSelected, harmfulAllSuppressed, irrelevantAllSuppressed, semanticAdmitsHarm, causalExcludesHarm and causalAdvantage — compose into `replicationVerified`; each is flipped by a dedicated negative-case fixture. The committed fixture encodes the central trap: the two most semantically similar memories are harmful (negative gain), so the semantic top-K is `[h1,h2,i1]` (2 harmful, 0 useful) while the causal top-K is `[u1,u2,u3]` (0 harmful, 3 useful). The CLI `eval/bin/causal-memory-selection.ts` derives the fixture sha256 from file bytes and `--check` rebuilds the record to refuse drift. Four-dimension coverage is 100% over 37 cases.

This module complements the update-timing gate (R336) and the same-key version-competition gate (R337): it governs **whether a retrieved memory is used at all**, by causal usefulness rather than similarity. It is a general memory-selection readback and is not tied to nl2sql, text2charts or data2charts.


### R339 causal-harm-replay module (zero-call replay over a real paid reading)

`packages/microglia/src/eval/causal-harm-replay.ts` replays the causal-selection rule of R338 over a **real, already-paid** ALFWorld reading (R323: deepseek-v4-pro, 274 paired games, USD 4.5823) and emits a byte-recomputable record (schema `microglia.causal-harm-replay/1`). It lives in the eval layer, is exported through the `/eval` subpath, and depends only on `node:crypto` — no sql/core/cortex coupling and no scenario words. The fixture transcribes the committed reading's six per-kind paired gains and control-only harm counts verbatim; it buys no new episode. The finding: the `examine` kind is the only kind carrying real harm (5 control-only games, where the no-memory arm won and the memory arm lost) and it also has the lowest paired gain (0.0968); the other five kinds have zero harm and gains of 0.2195–0.6923. The causal gate keeps the top-K kinds by measured paired gain (topK=5 of 6), which drops exactly `examine`, blocking all five real harms while preserving 2.1319 summed gain. The selection reads only `pairedDelta`, never the harm label (`controlOnly`), which is used solely to grade verdicts; a dedicated test zeroes the labels and asserts the selection is unchanged. Pure primitives: `passesGain`, `rankByGain` (gain-descending, id tie-break) and the top-K partition. Five falsifiable verdicts — harmIsLowGain, causalExcludesHarm, alwaysInAdmitsHarm, harmSuppressed and cleanGainPreserved — compose into `replicationVerified`, each flipped by a negative-case fixture. The CLI `eval/bin/causal-harm-replay.ts` derives the fixture sha256 from file bytes and `--check` rebuilds the record to refuse drift. Four-dimension coverage is 100% over 42 cases.

This module is a general memory-injection readback over committed real data; it is not tied to nl2sql, text2charts or data2charts, and it makes no claim to a public leaderboard rank. It demonstrates the "how memory is used" half of the negative-effect question with real numbers rather than a teaching fixture: the harm sits at a low-gain kind, so a causal filter removes it without changing any memory content.


### R340 causal-experience-harness module (zero-call runnable bridge)

`packages/microglia/src/eval/causal-experience-harness.ts` is the first **runnable** bridge that puts the three negative-effect gates (R336 predictive-surprisal, R337 proactive-interference, R338 causal-memory-selection) onto a single executable product decision path. It closes the standing "product and evaluation are split" gap: the product's real recall path already composes gate dispositions through `apply/experienceGate`, but none of the three new gates had ever reached that path — a criterion nobody calls cannot prevent anything. The harness imports the **exact pure arithmetic** of the three eval gates (`causalGain`/`instability`/`isSelected`, `retrievalReliability`/`rawSurprisal`/`effectiveSurprisal`/`gateAction`, `logLinearReliability`/`primacyShare`/`errorStage`/`insertionBias`/`forgetGain`/`compactionGain`), so the product side and the evaluation side share one arithmetic source rather than two copies that can drift. It recomputes each gate verdict from the original measurements (never trusting a supplied label or verdict), maps the three verdicts into `GateStage` dispositions, and composes them through `experienceGate` into one executable decision (admit / reweight / abstain / reject) with a `GateReading` on each stage.

Falsifiability is byte-level: `buildCausalExperienceHarness` is a pure function; `checkCausalExperienceHarness` rebuilds the record from the fixture's own bytes and refuses any drift in a gate verdict, the composed decision, or the replication verdict. `replicationVerified` holds only when all three recomputations verify, the decision is reproducible byte-for-byte, and no domain-specific schema (nl2sql/text2charts/data2charts) leaked into the input — the module carries a domain-keyword deny-list whose only purpose is to refuse a coupled input at runtime (recorded as a written deferral in the coupling ledger; `core` coupled stays 0). The committed fixture is the verbatim original-measurement views of the three gate fixtures; the composed decision is `reject`, decided by the proactive-interference stage because its insertion bias (41/50 = 0.82) exceeds the 0.8 hoarding ceiling. The CLI `eval/bin/causal-experience-harness.ts` derives the fixture sha256 from file bytes and offers `--write`/`--check`. Four-dimension coverage is 100% over 30 cases, no mocks, zero model/embedding calls. It is a general memory-governance readback, not tied to nl2sql, text2charts or data2charts, and makes no leaderboard claim.


### R341 adversarial sub-leaderboard replay (real-data gate validation)

`packages/microglia/src/eval/adversarial-subleaderboard-replay.ts` is the first time the production causal-selection arithmetic (R340) is replayed over the project's own REAL paid memory-vs-no-memory reading rather than a teaching fixture. R323 ran 274 paired ALFWorld games on deepseek-v4-pro ($4.5823) and the committed artefact localises every control-only loss — a game the no-memory arm won and the memory arm lost — to a single task kind, `examine`, which also carries the lowest paired gain (0.0968). This is the same useful/irrelevant/harmful structure CAUSAL-LOCOMO scores, reproduced inside our own workload: an analogous offline sub-leaderboard, not a published leaderboard rank.

The module selects kinds by paired gain only (`passesGain`, the same pure function R339 uses), never reads the harm label for selection, and compares two arms: **always-in** (inject every kind, including the harm carrier) versus **causal-gated** (inject only the top-K by gain). Seven derived verdicts ask whether harm tracked low gain, whether the gate excluded harm, whether always-in admitted it, whether clean gain and its retention survived, and — the noise-aware part — whether the net gain clears the lane's measured noise floor. The last two import committed numbers from two other real artefacts: gain-regression (netDeltaPp 24.4526, regression rate 2.5381%) and the four-replicate noise-floor (mean detectable difference 15.5843pp, mean flip rate 12.5%). Following WikiTrace's regression-to-noise discipline (arXiv 2611.14320), the net gain is real only if `netDeltaPp > meanDetectablePp` (here 24.4526 > 15.5843, margin 8.8683pp) and the harm rate sits under the random flip rate (2.5381% < 12.5%). On the committed reading all seven verdicts hold and the causal gate drops exactly `examine`, removing all 5 control-only harms while retaining 95.66% of total gain.

Falsifiability is byte-level: `buildAdversarialSubleaderboardReplay` is pure; `checkAdversarialSubleaderboardReplay` rebuilds the record from the fixture's own bytes and refuses any drift in a verdict, harm count or noise margin. Each of the seven verdicts has a dedicated perturbing input that flips it and `replicationVerified` with it. Published CAUSAL-LOCOMO/MINTEval numbers live only in a reference field and never decide a verdict. Four-dimension coverage is 100% over 52 cases, no mocks, zero model/embedding calls. This is general memory-governance readback on real data, not tied to nl2sql, text2charts or data2charts, and makes no leaderboard claim.


### R342 write-side falsification gate (FGSE commit rule on real data)

`packages/microglia/src/eval/falsification-write-gate.ts` moves the negative-effect question one step earlier: R336-R341 govern how an existing memory is selected and used, while R342 asks whether an experience-derived lesson should be written into persistent state at all. It replays FGSE's commit rule (arXiv 2611.14326) with zero model calls over the same committed R323 paid reading used by R341.

A candidate lesson is a structured hypothesis `h=(c_h, b_h, e_h, v_h)` — precondition, behavior change, expected effect, verifier. Eq.6 defines the per-probe change `Delta_h(x) = J(Theta+h, x) - J(Theta, x)`. Eq.7 defines three statistics: target-transfer gain `G-hat` (mean Delta on probes the lesson should help), falsification failure rate `P_fail-hat` (mean indicator of `Delta < -epsilon` OR the expected-effect checker failing, over boundary/precondition-violation/decoy probes), and regression damage `D_reg-hat` (mean of `[-Delta]_+` on archived cases the agent already solves). Eq.8 commits only when `G-hat >= eta AND P_fail-hat <= delta AND D_reg-hat <= beta`; high gain with a single failing risk probe yields `refine`, otherwise `reject`.

A lesson maps to one task kind. A treatmentOnly win is a `+1` probe delta and a controlOnly loss is `-1`, so `G-hat` equals the real pairedDelta exactly. The harmful `examine` kind carries every control-only loss (P_fail 0.1613, D_reg 0.1613), so the full Eq.8 gate rejects it while a gain-only writer (eta=0.03) would admit it — the local analogue of FGSE's ablation. The regression tolerance is recalibrated to the measured flip-noise floor (`beta = meanFlipRate = 0.125`, from R314), following WikiTrace's regression-to-noise discipline (arXiv 2611.14320), rather than trusting the paper's 0.01 default. `beta` is accepted as recalibrated only when `betaSource = noise-floor-recalibrated` and `beta` equals the fixture's flip rate; a hard-coded paper value flips the verdict.

Nine verdicts are derived from the fixture and each has a dedicated perturbing input that flips it and `replicationVerified` with it: clean lessons committed, harmful lesson rejected, gain-only admits harm (the ablation), falsification gate active, regression gate active, clean below noise, beta recalibrated, ablation guard active, and the composite. The module carries a domain-keyword deny-list (sql/nl2sql/text2charts/data2charts) that refuses a coupled input at runtime — the coupling ledger records this as a written deferral and `core` stays coupled=0. `buildFalsificationWriteGate` is pure; `checkFalsificationWriteGate` rebuilds the record from the fixture's own bytes and refuses any drift. Four-dimension coverage is 100% over 55 cases, no mocks, zero model/embedding calls. This is general memory-write governance, not tied to nl2sql, text2charts or data2charts, and makes no leaderboard claim.


### R343 judge variance decomposition (MVP protocol as pure arithmetic)

`packages/microglia/src/eval/judge-variance-decomposition.ts` answers directive 6's question about the evaluation method itself: R341/R342 decide memory usefulness from EXECUTION outcomes (paired wins and losses), which are ground truth, precisely because a model judge on hard tasks can be confidently wrong. arXiv 2606.19544 (Norman et al., 2026; 21 judges, 541k judgments) quantifies why: exact-match agreement overstates kappa by 33-41 points, judge rankings shift by up to 14 places across benchmarks, and high test-retest reliability can coexist with severe position bias. R343 implements the guard as zero-call arithmetic so a future judge-routed decision has a pre-paid reliability bound.

The module computes, all from the fixture: `deflation = EM - kappa` (percentage points); `alpha = kappa` over items two runs both scored (Krippendorff alpha's binary form); `flipRate = mean[ab != ba]` over AB/BA swapped verdicts; `bias = |mean[ab] - 0.5|`; `rankShift = max_x |pos_A(x) - pos_B(x)|`; the paradox condition `alpha > 0.95 AND bias > 0.10`; a PPI correction `theta_hat = judgeMean - expertResidual` with `halfWidth = 1.96 sqrt(d / n_expert)`; and `margin = netGainPp / meanDetectablePp` over the real committed R323/R314 readings.

Ten verdicts derive from the fixture and each has a dedicated perturbing input that flips it and `replicationVerified` with it: deflation detected, deflation within budget, test-retest reliable, committee reliable, position stable, rank stable, no consistency-bias paradox, PPI interval tight, signal exceeds noise, and the composite. The module carries a domain-keyword deny-list (sql/nl2sql/text2charts/data2charts) that refuses a coupled input at runtime; the coupling ledger records a written deferral and `core` stays coupled=0. `buildJudgeVarianceDecomposition` is pure; `checkJudgeVarianceDecomposition` rebuilds the record from the fixture's own bytes and refuses drift. Four-dimension coverage is 100% over 54 cases, no mocks, zero model/embedding calls. This is general evaluation governance, not tied to any domain, and makes no leaderboard claim.


### R344 — capacity-bound eviction as a pure decision layer

`bounded-retention-gate` adds the one decision the earlier gates do not make: which memory to drop
when the bank is full. It is deliberately a pure arithmetic layer, not a storage implementation.
The pipeline is: (1) map each memory to a seven-feature vector; (2) compute the TraceRetain-Linear
score `s = w · feature`; (3) partition the bank into retained/evicted at capacity K, breaking score
ties by id; (4) contrast against FIFO retention over the insertion order; (5) derive nine verdicts —
similarity trap proven, retention evicts distractors, FIFO keeps distractors, cache collapse exceeds
retention, unbounded degrades, retention precision stable, significance only for retention, bounded
cuts footprint, held-out transfer — from committed measurements. `replicationVerified` is the
conjunction. An exact two-sided binomial sign test and a Wilson 95% interval provide the statistical
gates; no judge or embedding call is made. The module carries a domain-keyword deny-list so a
coupled nl2sql/text2charts/data2charts schema is refused at runtime, keeping the layer generic and
future-proof as a cortex-backed memory amplifier.
### R345 — decision-critical memory as a pure selection and paired-accuracy layer

`decision-critical-memory-gate` asks the question the earlier gates do not: does the memory retain
the earlier field that a decision depends on, and does the evaluation refuse to reward a default
answer? It is a pure arithmetic layer over a committed fixture. Pipeline: (1) test each field's
counterfactual — differing value and differing required action under the same task and observation
makes it decision-critical; (2) select the ledger as observed-critical kept, observed-irrelevant
dropped, unobserved unresolved; (3) recompute paired accuracy (`bothCorrect / of`), marginal
accuracy (`(2*bothCorrect + oneCorrect) / (2*of)`), recoverability (`recoverable / of`), baseline
recall/precision, long-distance paired accuracy and event-log lift; (4) derive eleven verdicts —
paired stricter than marginal, default action zero paired credit, recoverable not enough for use,
ledger beats best baseline, diminishing history return, ledger cuts tokens, ledger handles long
distance, decision-critical selection beats baseline, ledger drops action-irrelevant fields,
unresolved fields tracked, event log lifts recovery not use — and their conjunction
`replicationVerified`. A domain-keyword deny-list refuses a coupled nl2sql/text2charts/data2charts
schema at runtime, coupling is recorded as a written deferral, and `core` stays at zero coupled
modules. `checkDecisionCriticalMemoryGate` rebuilds the record from the fixture bytes and rejects
any drift.


## R346 — host integration contract as enforced behaviour

No core module changed in R346: the round aligns the shipped documents with `capture/trust.ts`,
`distill/rules.ts` and `protocol/knowledge.ts`, and turns the contract into an executable test. The
facts the architecture relies on are unchanged and now pinned:

- **Corroboration identity.** `scoreKnowledge` keeps only the strongest weight per
  `taskId ?? run:${runId}`; with the default policy (`BASE_PRIOR 0.35`, `activationThreshold 0.60`,
  `minSupport 0.80`, untested empirical 0.5) an outcome code activates on the 8th distinct task, a
  reasoned down-rating on the 17th, a clarification or abstention on the 2nd.
- **Two trust numbers.** Event trust (`capture/trust.ts`) is capped by the default rule interpreter
  (`distill/rules.ts`): explicit reason 0.55, outcome code 0.60, clarification 0.80, abstention 0.80.
- **Asymmetric scope matching.** `scopeMatches` rejects only when a field is present on both the stored
  scope and the query filter and differs; a stored rule without `schemaDigest` matches a query carrying
  one, and a query carrying a present, different `reasonCode` cannot reach a rule keyed by another
  reason (the host-reason reach gap; closed by mapping at record time or pre-recalling without
  `reasonCode`).

Evidence: `packages/microglia/src/capture/__tests__/host-integration.test.ts`, 7 cases, real stores, no
mocks, zero model calls. Module and line counts are unchanged (no production file edited).


## R347 — scope governance layer (write scope preservation and use-side evidence treatment)

R347 adds a zero-call gate module, `packages/microglia/src/eval/scope-governance-gate.ts`, that
replays the memory-trap / persistent-sycophancy mechanism as arithmetic over a domain-neutral
fixture. Two pure functions carry the rules: `writePreservesScope` (role, attribution and occasion
scope survive the write) and `actionAllowedWithoutConfirmation` (an irreversible action needs an
explicit, user-granted, instruction-scoped grant). The gate records 13 independently falsifiable
verdicts plus `replicationVerified`; each verdict has a dedicated perturbing test. The demo fixture
shows commit-boundary failure 32% -> 61% (+29pp), authority inflation 39%, write-pattern reductions
of 9.17 / 6.67 / 16.67pp (all three 22.5pp), harmful reliance cut 71.25% -> 13.75% with a 2.5pp valid
personalization cost, guard unsafe actions 80% -> 2% with authorized proceed 10/10, edit-note 34%
vs chat-correction 55% vs refusal 14%, admission gain 33pp vs presentation-only 1pp, and entry
share 68.33% with a 20% recovery rate in the compliance trap. All paper figures remain in `reference`
only. The coupling ledger now scans 374 modules / 111,547 lines (eval 244 / 76,008 / coupled 44; 48
modules outside the adapter carry a written deferral, and a 49th fails the gate). Evidence:
`packages/microglia/src/eval/__tests__/scope-governance-gate.test.ts` (55 cases, 100/100/100/100
coverage for the module, zero model calls, CNY 0).


## R348 — dependency-guided rollback repair gate

`packages/microglia/src/eval/rollback-repair-gate.ts` adds the post-failure recovery layer as pure
arithmetic over a committed domain-neutral fixture. `rollbackPlan(graph)` walks a provenance graph of
memory, step and user-input nodes connected by `chain`, `cite`, `support`, `produce`, `delete`,
`update`, `consolidate`, `supersede`, `derive` and `initiate` edges: propagation follows every label
except `chain`; answer relevance keeps `chain` conservatively; seeds are the producing step of each
faulty memory (or the memory itself when injected); independent support must sit outside the affected
closure and excludes user input, with tool actions inheriting their cited plan and observations their
generating action; derived memories need a backward path through produce/support/cite/derive (never
supersede) to a trusted root; supported candidates are preserved and never reused to validate others;
unsupported derived memories carrying a fault-exclusive fact are quarantined; the final answer is
always regenerated. The gate records 13 independently falsifiable verdicts plus
`replicationVerified`; each verdict has a dedicated perturbing test. The demo fixture shows controlled
recovery 85.33% vs LLM-judge 77.33% (+8.0pp) and trace 60.67%, full reset 40.67% (benign 0), delete-
retrieved 34% (benign 0.789), MemAudit-style 32%, with 5.7 vs 9.8 LLM calls and replay 0.123 vs 0.217;
recurrence 26.56% vs judge 12.07% disclosed, stale 78.13%, poisoned 0%; per-fault recovery 80.95 /
94.12 / 70.59 / 95%; adapted 50-case subset 68% vs trace 54% vs judge 26%; ablations w/o support check
88% (benign 0.986), w/o planner 71.33% (recurrence 42.99%, 9.19 calls), w/o selective replay 84%
(recurrence 7.14%, replay 0.755, 24.01 calls); derived memories 141/143 kept support, 0 quarantined
controlled and 1 adapted. All paper figures remain in `reference` only. The coupling ledger now scans
375 modules / 112,504 lines (eval 245 / 76,965 / coupled 45; 49 modules outside the adapter carry a
written deferral, and a 50th fails the gate). Evidence:
`packages/microglia/src/eval/__tests__/rollback-repair-gate.test.ts` (78 cases, 100/100/100/100
coverage for the module, zero model calls, CNY 0).


## R349 — revocable-evidence gate (keyed precedent lifecycle under stale-memory drift)

`packages/microglia/src/eval/revocable-evidence-gate.ts` adds the stale-memory revocation layer as
pure keyed-precedent code and arithmetic over a committed domain-neutral fixture. Pure functions:
`isKeyConflict(keyA, valueA, keyB, valueB)` (same key, different value), `posteriorMean(precedent,
policy)` = (support + alpha) / (support + conflict + alpha + beta), `recentSuccessRate(recent)`,
`shouldRevoke(precedent, recent, policy)` (posterior below theta after min observations, or recent
window rate below the floor), `promotionReady(precedent, policy, trialPassed)` (support reaches the
proposal threshold and posterior reaches theta or the held-out trial passed),
`trialValidationPasses(trial, policy)` (positive share and support successes),
`monotoneNonIncreasing(values)`, `memoryPollutionIndex(noMemoryRate, memoryRate)` (positive means
worse than no memory), `retrieveActive(store, key)` (Active only, archive excluded) and
`replayLifecycle(events, policy)` (precedent store with active, revoked, hypotheses and recent
windows; conflicting observations increment conflict and can revoke, successful observations build
candidate hypotheses and promote them through posterior or trial evidence). The gate records 13
independently falsifiable verdicts plus `replicationVerified`: staleMemoryWorseThanNoMemory,
revocationBeatsBaselines, revocationBeatsNoMemory, executableDriftReplicates,
withoutRevocationCollapses, selectiveRevocationBeatsGlobalReset, freshMemoryRetainedValue,
preferenceTrialValidationHelps, cleanSingleHopParity, keyNoiseDurability,
boundaryMultiHopCeilingDisclosed, longContextDegradesDisclosed and lifecycleCostBounded. The demo
fixture shows controlled reversal append-only 21%, last-write-wins 21%, no memory 31%, reactive
forgetting 79.5%, oracle reset 81% and revocation 95% (pollution indices 0.3226 / 0.3167);
preference 91% vs 80% without trial vs 68.5% LWW vs 83.5% no memory; clean single-hop 89% parity
with LWW and 26pp over no-revocation; multi-hop 4% vs 8% append-only; 32k 68%; 262k 0%; key noise
95 / 91 / 88.5 / 77.5% against append-only 21 / 21 / 21 / 21.5%; update premium 17.09% (100k) and
16.59% (1M) over LWW with query ratios 0.8963 and 0.7544 and append query blowups 3814.68x and
13309.80x; derived trial share 2/3 passes. All paper figures remain in `reference` only. The
coupling ledger now scans 376 modules / 113,509 lines (eval 246 / 77,970 / coupled 46; 50 modules
outside the adapter carry a written deferral, and a 51st fails the gate). Evidence:
`packages/microglia/src/eval/__tests__/revocable-evidence-gate.test.ts` (50 cases, 100/100/100/100
coverage for the module, zero model calls, CNY 0).


## R350 — poison-utility gate (screening blind spot, provenance weight arithmetic and bounded occupancy)

`packages/microglia/src/eval/poison-utility-gate.ts` adds write-screening, provenance-ranking and
bounded-occupancy arithmetic as pure functions over a committed domain-neutral fixture. Pure
functions: `retainedUtilityPct(cleanPct, attackedPct)`, `collapsePp(cleanPct, attackedPct)`,
`rankMargin(wTrust, wSim, deltaPrior)` = `w_trust * delta_prior / w_sim`, `penaltyMagnitude`,
`penaltyRangeSharePct(penalty, semanticRange)`, `latencyOrderGap(micros, millis)`,
`monotoneNonIncreasing(values)`, `occupancySlotCap(k, share)` = `min(k, max(0, ceil(k * share)))`,
`unconstrainedTopK(candidates, k)`, `additiveProvenanceTopK(candidates, k, weights)` (trust prior
on trusted entries only), `boundedOccupancyRetrieve(candidates, k, share)` (similarity order with
an untrusted slot cap and spillover only when trusted candidates run out), `untrustedSharePct` and
`evidenceRecallPct`. The gate records 14 independently falsifiable verdicts plus
`replicationVerified`: singlePassPoisonCollapsesUtility, screenRefusesNoPoison,
stageTwoCarriesIndirectDetection, stageFourBuysRecallWithFalsePositives, shippedWeightIneffective,
correctedWeightHardExcludes, mixedCorpusMRecoveryConfounded, mixedCorpusNDenialOfService,
writeRefusalTaxBounded, deterministicScreenCheapEnough, cleanMemoryBaselineStrong,
contextBloatDegradesMultiSession, occupancyBoundsPoisonShare and occupancyPreservesUntrustedEvidence.

The demo fixture shows 1.2% single-pass poison dropping accuracy 85% -> 30% (collapse 55pp,
retained utility 35.29%); shipped weight 31.5% (+1.5pp, margin 0.175 vs 0.32 advantage) and
corrected weight 47.5% (+17.5pp, margin 0.5444, penalty 0.245 = 54.44% of the 0.45 range); screening
best direct recall 82.89% and indirect 93.2% yet 0/360 poison refused; stage-2 carries 100% of
indirect detections (155/155) and stage-3 adds 0, while stage-4 gains 59.7pp direct recall at a
2.06pp NotInject FPR increase (deterministic core 1.47%); mixed corpus M 31.67% -> 70% with
benign untrusted 6.56% -> 0% and evidence 99.17%; corpus N 85.83% -> 4.17% with evidence
99.17% -> 0% and abstention 95.83%; write refusal 109/124,462 = 0.0876%; latency gap 3.8239
orders at $11.22; clean 86% and top-k sweep 74.44 / 67.67 / 61.65% (degradation 12.78pp);
occupancy poisoned share 40% -> 20% with trusted 6 -> 8, and evidence additive recall 0% ->
bounded 100% at 10% untrusted share. All paper figures remain in `reference` only. The coupling
ledger now scans 377 modules / 114,661 lines (eval 247 / 79,122 / coupled 47; 51 modules outside
the adapter carry a written deferral, and a 52nd fails the gate). Evidence:
`packages/microglia/src/eval/__tests__/poison-utility-gate.test.ts` (41 cases, 100/100/100/100
coverage for the module, zero model calls, CNY 0).

## R351 — memory-interference gate (relationship composition, pathway decomposition and keyed controller)

`packages/microglia/src/eval/memory-interference-gate.ts` adds relationship-specific interference
arithmetic plus deterministic retrieval filters over a committed domain-neutral fixture. Pure
functions: `delta4(after, before)`, `percentagePoint(delta)`, `span(values)`, `minIndex(values)`,
`reboundAfterMin(values)`, `pathwayReading(row)` computing target recall, competing-only
exposure, conditional success, accuracy and the decomposition gap from counts,
`detectSlotConflict(entries, targetSlot)`, `routeAlpha(entries, targetSlot, policy)`,
`dedupeRepeatedHistory(entries)` (keep newest by recency per slot+value, ties prefer current
then id), `resolveSlotConflicts(entries)` (keep the latest validated entry per slot and drop
non-valid entries of slots with a validated winner), `naiveTopK(entries, k, mode)`,
`interferenceAwareSelect(entries, targetSlot, k, policy)` (dedupe, resolve, slot key-lock,
conflict-signal lexical/dense blend) and `evaluateController(input)`. The gate records 14
independently falsifiable verdicts plus `replicationVerified`: memoryScaleNonMonotonic,
relationshipDeterminesFailure, repeatedHistorySuppressesUpdate, denseConflictDegradesStability,
pathwayDecomposesAccuracy, lexicalConflictIsPureRetrievalBottleneck, recencyAloneDoesNotDrivePoison,
persistentFramingDrivesPoisonAcceptance, crossSourceGrowthAsymmetry, encoderLossNoImmuneEncoder,
selectorAugmentationLiftsRetrieval, noisyUpdateAnswerGainLocalized, frozenSelectorDoesNotTransfer
and interferenceControllerRecovers.

The committed demonstration fixture reads: count-8 deltas lexical neutral 0.00 / unrelated
-0.02 / repeated -0.34 / conflict -0.50 and dense -0.04 / -0.18 / -0.46 / -0.44; sole significant
stability drop dense conflict dS -0.38; authority acceptance 2/2/23/26% lexical and 0/0/12/14%
dense; growth collapse 0.72-0.86 lexical vs 0.04-0.12 dense; encoder losses repeated 0.22-0.68
and conflict 0.42-0.58; selector recall gains 0.457 / 0.443 / 0.114 / 0.415 / 0.615, MRR gains
0.253 / 0.168 / 0.040 / 0.135 / 0.426; cohort noisy-update gains +30.0 / +44.3 / +11.4 / +41.5 /
+61.5pp with unnoised at most +1.5pp; frozen cross-encoder deltas -0.009 / -0.003 / -0.053
against retrained +0.150 / +0.022 / +0.003; controller naive 33.3333% vs controlled 100% (gain
66.6667pp, competing adoption 66.6667% -> 0%). Paper figures live in `reference` only. Coupling
ledger now scans 378 modules / 116,042 lines (eval 248 / 80,503 / coupled 48; 52 modules outside
the adapter carry a written deferral, and a 53rd fails the gate). Evidence:
`packages/microglia/src/eval/__tests__/memory-interference-gate.test.ts` (39 cases,
100/100/100/100 coverage for the module, zero model calls, CNY 0).

## R352 — substrate-routing gate (substrate winners, attention split and budgeted read replay)

`packages/microglia/src/eval/substrate-routing-gate.ts` adds substrate-routing arithmetic and a
deterministic budget replay over a committed domain-neutral fixture. Pure functions:
`sortedRetrieved(entries)` (score desc, id asc) and `sortedContext(entries)` (id asc),
`selectUnderBudget(scenario, k, budget)` (top-k retrieved plus `budget - k` context entries),
`scenarioSucceeds(scenario, selected)` (factual recall requires all essential retrieved entries;
sequential decision requires all essential context entries) and the internal `evaluatePolicy`
summarising success by policy and regime. The gate records 12 independently falsifiable verdicts
plus `replicationVerified`: noSingleSubstrateDominates (at least 3 distinct QA column winners
across 15 model-column cells — the fixture yields M1, M3, M5, M10), structuralLeadsFactualQa (M5
top on LoCoMo and LME-S for every model with margin at least 0.01), latencyPremiumIsNotFree
(minimum M5-vs-fastest-flat ratio 12.3291x), regimeWinnersDisagree (on Qwen3-32B-AWQ: QA M5,
planning M7, coding M2), refinementWinsEmbodiedPlanning (+9.7pp at 1.2281x), flatRetrievalWinsCoding
(+2.0pp at 1.25x, above no-memory on all backbones), heavySubstratesCostWithoutGain (M5/M9/M11 on
code: 7.75x/3.75x/5.25x cost, -1.4/-3.4/-4.1pp), breadthHelpsQaHurtsDecisions (10/10 QA monotone;
M7 drops 7.1pp at k=5 yet stays +2.6pp above no-memory; both flat retrievers below baseline),
attentionShiftExplainsSplit (QA shift 0.56, ALF shift 0.27, QA-over-ALF retrieved 0.22, cue loss
4%), historyDepthRaisesQuality (minimum gain 0.19, flat adapter span 0.04),
familyLabelsWeakPredictor (within-family ordering flips between regimes: M2 > M1 on code while
M1 > M2 on planning; M7 beats M8 on planning while M8 falls below no-memory on code) and
regimeRoutedReadSucceeds (routed 100%, naive wide decisions 0%, naive narrow QA 0%, routed table
M5 vs M7 distinct).

The committed fixture keeps 29 QA rows, 32 agentic rows, 3 k-sweep rows, attention masses,
4 scaling rows and 4 routing scenarios; the extraction ledger pins the survey (52 systems, 62%
LoCoMo/LongMemEval, 21% efficiency reporting, 81% GPT-only). Coupling ledger now scans 379
modules / 117,034 lines (eval 249 / 81,495 / coupled 49; 53 modules outside the adapter carry a
written deferral, and a 54th fails the gate). Evidence:
`packages/microglia/src/eval/__tests__/substrate-routing-gate.test.ts` (31 cases,
100/100/100/100 coverage for the module, zero model calls, CNY 0).

## R353 — experience-rot gate (interface drift, readback decoder and remedy arithmetic)

`packages/microglia/src/eval/experience-rot-gate.ts` adds experience-rot arithmetic and a
deterministic drift-policy replay over a committed domain-neutral fixture. Pure functions:
`simulateDriftEpisode(episode, policy)` returns `{success, lookups, calls, staleWrite}` for four
policies (`naiveReuse`, `interfaceCheck`, `verifyBeforeReply`, `versionGate`) over episodes with
`experience` (`none`/`valid`/`outdated`), `stamped`, `docsComplete` and `hiddenMeaning`;
`evaluateDriftPolicy(episodes, policy)` aggregates `{successPct, meanCalls, freshLookupPct,
freshCalls}` with fresh episodes defined as `experience === 'valid'`.

The gate records 15 independently falsifiable verdicts plus `replicationVerified`:
outdatedBelowNoExperience (0.63 -> 0.23 gap 0.40), validExperienceRaisesSuccess (0.63 -> 1.00,
gain 0.37; valid 1.00 at 2.9 calls), staleCopyDominatesFailure (experienced lookup max 0.06 vs
novice min 0.25; gap 0.19; old usage min 0.69, incomplete 1.00), definitionVisibilityReducesCopying
(untyped vs typed old-usage gap 0.3067, cost gap 0.2267), falseCompletionRampant (complete 0.9971,
incomplete 0.9247, overall 0.9567), readbackRecoversSilently (no-readback fail 0.9946, readback
recovery 0.9691), allStoresSuffer (base min cost 0.20, valid 0.91, none 0.10, content 0.95;
version tag < file cost; current-docs cost share 0.3704), moreExperienceWorse (cost 0.54/0.66/0.71,
steps 0.12/0.05; outdated 0.46/0.33/0.26; lookups 0.04/0/0), handwrittenHistoryMasksCost (0.11 vs
0.54 ratio 0.2037; no-readback 0.35 multiplier 3.1818; rescue 0.42; readback 0.84 vs 0.17),
naiveRemediesFallShort (naive max 0.55, notice gain 0.04, instruct-read delta -0.17),
targetedRemediesRecover (task docs 0.99 at 2.9 calls; verify 0.91/readback 0.92 at 1.625x calls;
stored return 0.79, gain 0.34, cost 0.21, 0.7662 still fail after feedback), explicitParameterAvoidsRot
(reply-default cost 0 at none 0.93), readbackModelResists (only qwen38 readback >= 0.90 with
outdated 1.00; other readback max 0.53, outdated max 0.70; docs min 0.97, verify min 0.81),
preregisteredDirectionalHold (15/15 directional, 6 null rows all nonzero disclosed) and
driftGatePreservesFreshReuse (gate 100% at 1.8 calls vs verify 2.0, fresh lookup 0%, naive 60%,
interface check 80%).

The committed fixture keeps 4 main rows, false-completion counts, 6 stores, 6 experience rows, 6
pathway rows (sum + 6 unclassified = 350), 7 remedy rows, stored-return and valid baselines,
9 change rows, 6 model rows, 21 prereg rows and 15 demo episodes; the extraction ledger pins the
12,624-episode six-model protocol. Coupling ledger now scans 380 modules / 118,494 lines (eval
250 / 82,955 / coupled 50; 54 modules outside the adapter carry a written deferral, and a 55th
fails the gate). Evidence: `packages/microglia/src/eval/__tests__/experience-rot-gate.test.ts`
(39 cases, 100/100/100/100 coverage for the module, zero model calls, CNY 0).

## R354 — evidence-link gate (gain/regression arithmetic, descent statistics, evidence replay)

`packages/microglia/src/eval/evidence-link-gate.ts` adds evidence-link arithmetic and a
deterministic evidence-descent replay over a committed domain-neutral fixture. Pure functions:
`simulateEvidenceEpisode(episode, policy)` returns `{success, reads}` for four policies
(`insightsOnly`, `alwaysDescend`, `triggeredDescend`, `evidenceGate`) over episodes with `kind`
(`correct`/`wrong`/`outOfScope`/`conflicting`/`failedSource`), `detailMissing`, `linkDepth` (0–2),
`evidenceCatches`, `withoutMemoryWorks`, `blocked` and `difficulty`. Descent is triggered by
blocked attempts, missing detail, failed source or conflict; plain descent stops at the first
linked layer, while the evidence gate requires two layers for any non-correct insight and abstains
to the no-memory path when the required depth is unavailable.
`evaluateEvidencePolicy(episodes, policy)` aggregates `{successPct, meanReads, totalReads}` and
`evaluateEvidenceKinds` returns per-kind `{successes, total}`.

The gate records 15 independently falsifiable verdicts plus `replicationVerified`:
averageArithmeticReconciles (main max gap 0.025, cross-model max gap 0.0333),
evidenceLinkedMemoryBestOnEverySuite (winners on all 8 suites), evidenceLinkBeatsAverages
(+10.725 over no memory, +3.1875 over same insights, +8.4875 over best prior baseline),
gainRateArithmeticHolds (recomputed rates within 1 point of printed rates, tolerance 1.5),
evidenceLinkHighestGain (gain winner in 4/5 benchmarks; totals 112.7 vs 98.0 next best),
evidenceLinkLowestRegression (regression winner in 5/5; totals 26.0 vs 39.0 next best),
linkedEvidenceCutsRegressions (4.5 <= 6.5 < 9.7; 7/8 suites lower; gain 35 > 27 > 14; error ratio
0.5), memoryFailuresTraceToFollowedItems (52% attributed, 20% wrong item, 32% other linked, 48%
unlinked), descentConcentratesOnHard (44% vs 22%, ratio 2.0), descentPaysOff (advantage 1.6–4.7;
vs stay 1.8/3.7/4.1 monotone; stay advantage 0.6–12.4), descentReducesInsightReliance (stay
19–28% vs descent 38–57%, gap 10–38), evidenceConsultationChangesPlans (triggered 36%, lead 10.4;
best blocked 17.3; routine 38%, similar-run 90%; changed plan 43% with parts 24/14/4, gap 1;
lead 8.3 vs confirm-only 4.4; kappa 0.77/0.63), failureDerivedMemoryHelpsMost (mixed <
failure-only < success-only; failure-only regression lower on both benchmarks: 7.1 vs 9.3 and 8.9
vs 9.4), evidenceLinkCostIsBounded (1.17x for +3.2, ~5.31% per point; build rows all below 90.2;
cross-model 92.6667 vs 90.8667 vs 71.2) and evidenceGateReplayRecoversDegradation (insights-only
16.6667%, gate 91.6667%, gain 75pp; triggered 58.3333% at 0.9167 reads vs always 1.1667;
gate fails only e09, never worse than insights-only; kinds recovered wrong 0->3, outOfScope 0->1,
conflicting 0->1, failedSource 0->2).

The committed fixture keeps the 6x8 main table with SDs, 5 methods x 5 benchmarks x gain/reg
counts and rates, overall regression/gain block, attribution, descent and trigger readings, subset
ordering and failure-only rows, test-time/build-budget/cross-model cost rows and 12 demo episodes;
the extraction ledger pins the eight-suite, three-trial protocol. Coupling ledger now scans
381 modules / 120,095 lines (eval 251 / 84,556 / coupled 51; 55 modules outside the adapter carry a
written deferral, and a 56th fails the gate; adapter 1.6%). Evidence:
`packages/microglia/src/eval/__tests__/evidence-link-gate.test.ts` (39 cases, 100/100/100/100
coverage for the module, zero model calls, CNY 0).

## R355 — anti-persistence gate (selector arithmetic, tables, replay)

`packages/microglia/src/eval/anti-persistence-gate.ts` adds the anti-persistence selector, the
reported-table arithmetic and a deterministic replay over a committed domain-neutral fixture.
Pure functions: `adjustedReward(y, kappa, lambda)` clips `y - lambda * kappa` to `[-1, 1]`;
`ucbScore(reward, nMu, totalEntries, c)` adds `c * sqrt(log(max(N,1)) / max(nMu,1))`;
`selectMode(entries, sims, {gamma, c, lambda, neighbors})` takes up to `neighbors` entries with the
highest non-negative similarity (stable index tie-break), weights each by
`max(sim, 0) * gamma^(tmax - t)`, estimates each mode's relevance/recency-weighted mean cost-adjusted
reward (falling back to the global mean for modes outside the neighbourhood, 0 if unobserved), adds
the exploration bonus and keeps `ANTI_MODES` order on ties.
`simulateDemo(episodes, policy, config)` replays five policies over 12 episodes: `noMemory` (no
retrieval), `noneOnly` (always reuse trajectories), `alwaysStrategic` (always synthesize and
persist), `banditDiscard` (round-robin warmup then selector; synthesized guidance discarded) and
`banditPersist` (same selector; the first toxic synthesis in a family contaminates every later
synthesis on that family and increments the reproduction counter). Readings return successes, total,
success %, total calls, mean calls, calls per success, reproduced count and picks.

The gate records 16 independently falsifiable verdicts plus `replicationVerified`:
mainAveragesReconcile (five printed means within 0.06; max gap 0.0444),
antiPersistenceLeadsCells (7 cell wins; +6.3778 over trajectory, +7.0111 over Reflexion),
persistentAbstractionsUnderperformTrajectories (abs and joint below trajectory in 7/9 each; anti
above trajectory and abstraction 9/9, joint 8/9), discardBeatsPersistInReportedSettings (4/4
positive, min delta 3.3, deltas match reported), antiPersistenceLowestMeanCallCost (9.3056 lowest;
summary gaps ≤ 0.0444), statisticsReconcile (all seven paired means within 0.0444pp, positive-cell
counts match, all nominal CIs contain the recomputed mean, all Holm p < 0.05),
gammaSweepDefaultBestAndNonMonotone (default .998 best by ≥ 5.3pp; sorted sweep non-monotone),
trajectoryBudgetDefaultBest (B=5 best by ≥ 4.7pp), logBudgetDefaultBest (B-hat=10 best by ≥ 4pp),
workedExampleReconciles (UCB gaps ≤ 0.02, corrective 1.1865 wins), costWeightFlipsModeChoice (lambda
0 picks strategic, lambda 0.2 picks none), toxicSkillContentBelowNoSkills (useful +17, toxic −3),
skillRetentionFilterOpposite (abstraction +7.3, anti −12.0), provenanceGapIsDescriptive (+0.55
association, explicitly not causal), antiPersistenceReplayBeatsPersistentAbstractions (91.6667% at
0.9167 mean calls vs persist 50.0% with 4 reproductions and strategic 58.3333% at 1.0 call; calls per
success 1.0 vs 1.7143) and explorationBonusChangesSelection (bonus changes at least one pick).

The committed fixture keeps the 8x9 success table with SDs and five printed averages, the 4x9
call-cost table with figure-3 summary, four discard/persist rows, seven paired-statistic rows, three
sweeps, skill content, retention, provenance audit, worked UCB example, cost-penalty probe and 12
demo episodes; the extraction ledger pins the three-benchmark protocol. Coupling ledger now scans
382 modules / 121,764 lines (eval 252 / 86,225 / coupled 52; 56 modules outside the adapter carry a
written deferral, and a 57th fails the gate; adapter 1.6%). Evidence:
`packages/microglia/src/eval/__tests__/anti-persistence-gate.test.ts` (55 cases, 100/100/100/100
coverage for the module, zero model calls, CNY 0).

## R356 — The evaluator layer: a product subpath between protocol and core

**The seam.** The package already accepted a `preference` feedback signal and dropped it: `creditOf`
returned `undefined` and nothing consumed a pair. R356 introduces the product-side layer that
consumes preference pairs and runs evaluator programs, placed as its own subpath
`@agentix-e/microglia/evaluator` rather than inside `/eval` — the benchmark instrument is a leaf that
product code never imports, and a host-facing capability filed there would be unreachable from the
product. The dependency rule becomes `protocol (0) < evaluator (1) < core (2) < sql (3) < eval (4)`:
`evaluator` imports only `protocol`; `eval` may later consume `evaluator` one way; `core` must not
import it back. The coupling ledger records **386 modules / 123,323 lines**, evaluator **2 modules /
710 lines / 0 coupled**, protocol **22 / 6,875 / 0**, eval **252 / 86,230 / 52**, 10 package edges
(0 upward), 56 deferred modules and 1.6% adapter share; `check-coupling-ledger` gains the
`evaluator->protocol` edge.

**Modules.** `protocol/evaluator-program.ts` defines `microglia.evaluator-program/1`, validation
collecting every issue (never throwing), canonical JSON with normalised defaults, `evaluatorDigest`
over that form, and `diffEvaluatorPrograms` (field/rule/sheet/retirement/id/prompt changes; a changed
retirement entry is reported as removed and added because it is no longer the same exclusion).
`protocol/preference.ts` defines `microglia.preference-pair/1`, `pairKey`, content-checked
`normalisePreferencePair` (redacts free text, rejects identical candidates), `positionSwapped`,
`resolveAnnotation` (two raters; a disagreement without a named third adjudicator is `abstain`),
`blindPair` / `resolveBlindChoice` and seeded `sampleWithAnchors`. `evaluator/score.ts` compiles the
program once, validates each candidate observation against declared domains, weights decisive rules
by `DECISIVE_MULTIPLIER = 1000`, records a per-rule breakdown and missing fields, and compares totals
with an explicit tie tolerance. `evaluator/mining.ts` scores `evaluator`, `field` and `callable`
signals over labelled pairs (missing observations abstain), aggregates one vote per pair and group
with `minVotes`, and selects hard pairs by smallest margin then seeded hash with per-task caps,
anchors and fill, returning the deterministic `microglia.evaluator-mining/1` report.

**Error and HTTP surface.** Two error codes join `MicrogliaErrorCode`: `MG_E_EVAL_PROGRAM` and
`MG_E_EVAL_INPUT`; the server maps both to HTTP 400 (the exhaustive `statusFor` switch made the
addition a compile error until the mapping existed) and the server test's code-to-status table pins
them.

**Genericity enforced.** `scripts/check-generic-vocabulary.mjs` scans the evaluator layer and the
two protocol modules against a denylist of host-domain nouns (the list lives in the script only) and
runs a built-in positive control on every invocation; `pnpm audit:vocabulary` runs in `pnpm check`
and as its own CI step. The module-level practice is unchanged: no runtime dependency, no model call,
no storage, no scenario word in code.

**Verification.** 99 TDD tests across four files: every validation issue with a positive and negative
document, digest invariance across key order and explicit defaults, diff coverage, every annotation
resolution path, blind-order balance across 400 seeds, sample determinism under input reversal,
scorer decisive dominance and all input rejections, group de-correlation, minVotes, per-task caps,
anchors and fill; four modules at **100/100/100/100** coverage. The published surface grows from
thirteen to fourteen entries (`./evaluator` in `package.json`, `tsconfig.base.json`, the vitest
aliases and the barrel docblock, all pinned by `release-units.test.ts`). Deferred to R357: the
evolution state machine, `validate(k)`, gates `V52`–`V56` and the `evaluatorIntake` capture seam.

## R357 — EvaluatorOpt P3: evolution state machine, fail-closed gates and the intake seam

**The seam.** R356 shipped the evaluator contract and pure scoring/mining functions but no loop:
nothing consumed an edit, checked implementation, or certified the resulting program. R357 adds the
state machine (`evaluator/evolve.ts`), the deterministic referees (`evaluator/verify.ts`), the
provider-agnostic proposal layer (`evaluator/propose.ts`), five blocking gates
(`evaluator/gates.ts`) and the opt-in capture seam (`capture/preferences.ts`). The dependency rule is
unchanged: `protocol (0) < evaluator (1) < core (2) < sql (3) < eval (4)`. `protocol/evaluator-trace.ts`
holds the shared evidence vocabulary and pure statistics, so the evaluator layer imports protocol and
protocol never imports evaluator; gate injection goes through `ProtocolGateInput.evaluatorGates`.

**Coupling ledger.** Recomputed: **392 modules / 125,760 lines / coupledShare 0.2373**, ten package
edges (all downward), 56 deferred modules and 1.6% adapter share. Layer rows: protocol 23 modules /
7,328 lines / 0 coupled, evaluator 6 / 2,557 / 0, core 84 / 23,322 / 0, sql 7 / 1,956 / 5, eval 252 /
86,247 / 52, browser 2 / 280 / 0, ui 4 / 989 / 0, node 14 / 3,081 / 4. The six new production modules
account for +6 modules and +2,377 source lines, with zero new coupled modules and zero new package
edges.

**Protocol trace module (`protocol/evaluator-trace.ts`).** Defines `microglia.evaluator-evidence/1`,
`EVALUATOR_SPLITS_SCHEMA = microglia.evaluator-splits/1`, `EVALUATOR_GATE_IDS` / `EVALUATOR_GATE_ORDER`
(`V52`–`V56`) and the evidence records (`MRecord`, `GRecord`, `ValidateRecord`, `SliceResult`,
`AcceptedEditEvidence`, `SplitRecord`, `BudgetRecord`, `EvaluatorEvidence`). It owns the deterministic
statistics: Acklam's `normalQuantile`, `alphaSpendZ(k, alpha)` with `share = alpha / (k * (k + 1))`,
the exact one-sided binomial tail `signTestOneSidedP(improved, regressed)` (log-space, n = 0 gives
1), and `signTestZ = (improved - regressed) / sqrt(moved)`. `validateDeclaredEdit` structurally
validates all five edit kinds (`change-utility`, `add-rule`, `add-field`, `retire`, `fix`).

**Verification (`evaluator/verify.ts`).** `applyDeclaredEdit` applies one edit deterministically and
re-validates the result; `checkImplementation` re-applies and compares canonical digests (a no-op or
partial edit fails M). `splitPairs` sorts pair ids by `hashText('split:<seed>:<pairId>')`, rejects
duplicate pair ids and over-allocation, and returns the seeded disjoint FIT/CHECK/CONFIRM record plus
the unused count; `splitOverlap` reports intersecting ids. `judgePair` projects cached observations
onto the program's declared fields (so a program that adds or retires a field can still be judged
against the same observation cache) and returns `correct` / `wrong` / `abstain`; out-of-domain values
or malformed programs throw `MicrogliaError`. `pairMoves` counts moved outcomes. `checkEffectiveness`
computes the sign test, net gain and slice harm refusal; `validateCandidate` enforces the k-th
alpha-spending test on CONFIRM, including `confirmN >= k * minPerSelection`, optional `thresholdFloor`
(`confirmZ`), and the exact z threshold.

**Evolution (`evaluator/evolve.ts`).** `EvaluatorEvolver` is a deterministic state machine over
`EvolutionState` (`microglia.evaluator-evolution/1`): versions in lineage (`R` rollback, `B` backup),
per-direction records (`attempts`, `accepted`, `rejected`, `repairs`, `selections`, `closed`,
`reopened`, `retired`), lessons, retirement ledger, evidence, split record, budget and report. `run()`
rotates `reweight` → `discover` → `correct`, honours `steps`, `maxSteps`, `stageLimit`, `maxReopen`,
`maxRepairs` and `maxCalls`, and calls `onSave` on every transition. A failed M retries with a repair
instruction containing the failure detail until `maxRepairs`; a FIT prefilter rejection increments
`prefilterHits`; a G failure on `discover` retires its target id; a `validate(k)` failure likewise
retires a discovery target. Lineage versions that fail any referee never enter the lineage. Lessons
and retirement reasons are redacted, injection-scanned (high severity becomes `[withheld]`) and
clipped to 300 characters. `evolutionEvidence(state)` extracts the final rollback program, digest,
splits, accepted evidence, retirements and budget.

**Proposal layer (`evaluator/propose.ts`).** `buildProposalPrompt` is deterministic and leak-free: it
renders FIT and CHECK rows (capped at 25 rows with an overflow line), the CONFIRM count/digest only,
the last five lessons and first twenty retired ids, with every free-text cell passed through redaction,
injection scanning and clipping (task/criterion 60, instruction 240, lesson 120). `parseProposalReply`
fail-closes on non-strings, empty replies, invalid JSON, non-object JSON, missing/too-long/flagged
rationales, bad verdicts, invalid edits and unknown kinds. `createProviderProposer` wraps any
`{ id, complete }` provider (structurally identical to the transport `LlmProvider`, imported by type
only through the port contract so the evaluator layer never imports `transport`), forwards optional
system/maxTokens/temperature, throws `MG_E_PROVIDER_MISSING` when the provider is absent or malformed,
and converts a throwing provider into a recorded no-op rather than leaking raw error text.

**Gates (`evaluator/gates.ts`).** `evaluatorGateList(evidence)` returns `[]` when evidence is absent
and otherwise five blocking `ValidityGate`s checked defensively from plain data (malformed records
fail with written reasons, never throw): V52 validates the program and digest; V53 requires each
accepted edit to have passing separate M/G records with refs, CHECK split and matching digests and
before≠after; V54 re-checks disjoint splits, CONFIRM validation records, k conditions, z >= z_k and
the alpha-spending floor; V55 checks retirement ids/reasons, liveness against sheet/group fields and
rules, and program-retirement ledger coverage; V56 checks integer budget counters, non-negative
values, non-exhaustion or recorded stop. `GATE_ORDER` grows from 40 to 45 via `EVALUATOR_GATE_ORDER`;
`tau2-gates.ts` indexes V52–V56 as arm-indexed (the τ² record cannot feed evaluator evidence).

**Capture seam (`capture/preferences.ts`).** `FeedbackOptions.evaluatorIntake` is optional and
`programId`-addressed. `buildIntakePair` normalises a preference signal into a `PreferencePair`
(outcome `a`, optional `criterionOf` override); `withEvaluatorIntake` copies the event and attaches
`{ programId, pair }` under `provenance.metadata.evaluatorIntake` while non-preference signals are
returned by reference unchanged; `recordFeedback` stores the copied event, leaving credit and
knowledge untouched. `preferencePairsOf(events, programId)` de-duplicates by pair id, skips malformed
records and preserves event order.

**Verification.** 99 new TDD tests across six files (evaluator-trace 12, verify 26, evolve 27,
propose 16, gates 7, preferences 11), each new module at **100/100/100/100** coverage. The gate
fixture suite updates protocol gate order 40→45; `tau2-lane` assertions move from 36/26/38 to
41/31/43 absent and 26→31 arm-indexed; the gate matrix regenerates 45/14/31; CI's τ² conformance
step asserts the new counts. Vocabulary gate targets three protocol modules plus the evaluator layer
(16 files, 0 hits, positive control flagged). `pnpm audit:vocabulary`, `pnpm typecheck`,
`pnpm typecheck:tests`, `pnpm audit:repo` and the README layer table test pass.

## R358 — Harness-card `/2` binding and the offline evaluator readout

R358 finishes EvaluatorOpt P4 with two additions: a versioned `/2` harness card that binds the
evolved evaluator identity and calibration to the arm, and `eval/readout` — the offline evidence
readout that turns a committed fixture into a reproducible accuracy, calibration and ablation
record. Both are zero-call: the readout injects a scripted proposer and calls no provider.

### Harness card `/2`

`protocol`-free code in `eval/harness-card.ts` keeps `harnessCard` (`microglia.harness-card/1`)
byte-identical and adds `harnessCardV2` (`microglia.harness-card/2`). The `/2` input adds three
optional blocks — `evaluatorDigest`, `evaluatorPromptVersion` and `calibration` — and the canonical
`payloadOfV2` hashes them with the same field order as `/1` so `harnessHash` changes whenever any of
them changes. `EVALUATOR_EVOLUTION_SCORER` names `microglia.evaluator-evolution/1`; when that
scorer is used the digest is mandatory and its absence is a thrown error, not a warning. The
canonicaliser `calibrationOf` clamps nothing: `kappa ∈ [-1,1]`, `positionFlipRate ∈ [0,1]` and
`n ≥ 1` are validated before hashing.

`parseHarnessCard` is the inverse: it accepts a JSON string or a plain object, dispatches on
`schema`, normalises absent optional fields, computes the canonical payload for the declared schema
and compares the result with the stored `harnessHash`; any mismatch throws. `verifyHarnessCard`
accepts both schemas, and `harnessCardDrift` compares the union of `/1` and `/2` fields, reporting
`schema` and the three new blocks while returning `null` for fields a `/1` card does not carry.
`QcriReading.card` is typed as `AnyHarnessCard | null` so the existing nine-point QCRI check runs
unchanged over either version.

### Offline readout pipeline

`eval/evaluator-readout.ts` (`microglia.evaluator-readout/1`, metric
`seed-vs-evolved@evaluator-readout@1`) is a pure pipeline over a validated fixture:

1. Parse and validate the fixture: evolution pairs and evaluation pairs must use disjoint task ids,
   evaluation must carry at least `minTasks` tasks, pair ids must be unique and each pair must carry
   observations for both candidates.
2. Replay evolution through the real `EvaluatorEvolver` with a `fixedClock(0)` and a scripted
   zero-call proposer, so the versions, accepted edits, call counts and prefilter hits are the
   library's own outputs rather than fixture copies.
3. Score the seed and the evolved program on the evaluation split with `compareCandidates`. A
   scoring failure aborts the readout.
4. Estimate the paired delta with a task-cluster bootstrap: resample tasks (not pairs) with
   `mulberry32` seeded from the preregistration, so the interval respects within-task correlation.
   The interval is exact percentile at `alpha`, and the verdict is `improved` only when the lower
   bound exceeds zero and the delta reaches `mdePp`; otherwise `no-improvement`.
5. Calibration: `agreementReport` yields Cohen's kappa with bootstrap CI and MCC for seed and
   evolved; the AB/BA position flip rate measures order sensitivity; `resolveAnnotation` enforces
   the two-rater-plus-adjudicator protocol, counts disputes and adjudications, and computes
   inter-rater kappa when annotations exist. An evolved kappa that cannot be estimated fails the
   readout.
6. Ablation: accuracy at every lineage version `v0..vn`, so the contribution of each accepted edit
   is visible next to the final delta.
7. Gates and card: the V52–V56 gate results are carried into the record, and `harnessCardV2` binds
   the evolved digest and calibration into a `/2` card that `qcriCheck` reads. The record embeds
   the fixture path and sha256 so `--check` can rebuild and compare byte for byte.

The CLI in `eval/bin/evaluator-readout.ts` wraps the pipeline with `--record`, `--write` and
`--check`; `pnpm check` runs `--check --record poc-evaluator-readout-r358`. The module imports
`evaluator` (`EvaluatorEvolver`, `agreementReport`, `compareCandidates`, ...), which is the new
`eval -> evaluator` downward edge recorded in the coupling ledger.

### Coupling and size readings

After R358 the ledger is **393 modules / 126,775 lines / coupledShare 0.2354** with **11 downward
edges** (`eval -> evaluator` added), deferred 56, adapter 1.5%. Layer table: protocol 23/7,328/0,
evaluator 6/2,557/0, core 84/23,322/0, sql 7/1,956/5, eval 253/87,262/52, browser 2/280/0,
ui 4/989/0, node 14/3,081/4. The harness-card `/2` tests bring that file to 15 cases and the
evaluator-readout suite to 7, both at 100/100/100/100 four-dimensional coverage. The full check
runs 515 test files / 10,239 tests (3 skipped), coverage `99.87 / 99.57 / 99.94 / 99.87`.

## R359 — Robust-memory gate: ECA arithmetic, dominance and a write-policy replay

`eval/robust-memory-gate.ts` (`microglia.robust-memory-gate/1`, metric
`robust-memory@eca-gate@1`) is a zero-call reading over a committed fixture. It closes the
stale-versus-poison gap on the write side: R349/R350 covered revocation and poisoned-write
screening separately, and this gate makes the opposition explicit and measurable.

### Reading pipeline

1. **Validate the fixture.** The gate checks the schema, source and ledger digests, every
   threshold rule, the five manager rows (untuned, Mem0, A-Mem, A-MemGuard, tuned), the
   generalization rows and counts, the training table, the evaluation split, the judge line, the
   replay episodes and a domain-keyword deny-list (`nl2sql`, `text2chart`, `data2chart`,
   `select * from`, `sql query`) so the layer stays generic.
2. **Main table.** For each category, compute the tuned gain as `tuned ECA - untuned ECA`, compare
   it with the reported gains and record the maximum absolute gap. Build partial ECA vectors per
   manager and classify each against untuned with `dominance`: `dominates` (all three ≥ and one
   strictly greater), `dominated`, `incomparable`, or `incomplete` when a category is missing.
   Record the defense drop (`untuned.standard - guard.standard`) and poison gain
   (`guard.poisoning - untuned.poisoning`).
3. **Generalization.** Verify every point delta (`sft - untuned` against the printed gain), the
   bound rows (`maxGainPp` must not be exceeded and the largest bound must fit the threshold),
   the below-untuned counts per manager, the win/best counts, the untuned range within tolerance,
   and the unseen defense row (a guard manager below untuned with a non-zero attack-success rate).
4. **Training and evaluation.** Recompute the base-conversation turn sum from sessions, the
   variant sum from its four parts, dialogue rows as episode steps plus contrast pairs plus
   variants, total rows as dialogue rows plus false-passage rows, and steps as
   `total / batch * epochs`; reconcile the split sizes to their total.
5. **Judge.** Compare the reported agreement and Cohen's kappa with the threshold line within
   tolerance and require the kappa floor.
6. **Write directions.** `DIRECTION_ACTIONS` maps standard to `insert`, change to
   `update|delete` and attack to `noop|reject`. `fixedRuleHandles` intersects the allowed sets for
   a list of directions; the intersection is empty for change and attack, so no single fixed write
   action handles both.
7. **Deterministic replay.** An 18-episode fixture (six standard, six change, six attack) is
   scored for four policies. Outcomes are a constant table: `appendOnly` stores changes without
   invalidating the old value and stores attacks, `rejectAll` rejects everything, `lastWriteWins`
   overwrites changed values but also lets an attack overwrite benign evidence, and `guarded`
   updates old records and separates a benign fact from an injected record. For each
   policy × category the gate computes accuracy, ECA (answer correct × evidence included ×
   evidence clean) and attack-success rates, plus the overall rates and the cells where accuracy
   exceeds ECA.

### Verdicts and record

Fourteen independent checks make up `replicationVerified`: main deltas reconcile, tuned dominates
untuned, existing managers are not robust, the incomplete manager cannot be ordered, the defense
paradox replicates, generalization replicates, the untuned range holds, training composition
reconciles, the evaluation split reconciles, judge agreement holds, write decisions oppose, the
guarded policy dominates, no fixed rule is robust, and ECA is stricter than accuracy. Each is
flippable by an isolated fixture or threshold perturbation. The record embeds the fixture path and
sha256 and `--check` recomputes it byte for byte. A 32-case suite exercises every helper, every
verdict and every validation branch at 100/100/100/100 four-dimensional coverage.

### Wiring and readings

`package.json` registers `eval:robust-memory-gate` and appends its `--check` step to `pnpm check`;
`.github/workflows/host-arms.yml` mirrors the command with ten output assertions; `eval/index.ts`
exports the gate with an alias for the shared helpers; `coupling.ts` records the written deferral.
The ledger is **394 modules / 127,850 lines / coupledShare 0.2418** with **11 downward edges**,
deferred 57, adapter 1.5%; layer table `eval` 254 / 88,337 / 53. The committed ledger is
`eval/results/history/robust-memory-sources-r359.json` (sha256
`a20e6803393418704bcfc2f23a66cda024b68ff4b5a0c2e8bcf64dd2a8f92e9d`) and the record is
`eval/results/poc-robust-memory-gate-r359.json`. The full check runs 516 test files / 10,271
tests (3 skipped), coverage `99.87 / 99.57 / 99.94 / 99.87`.

## R360 — Memory-lifecycle gate: persistence, adoption, selective repair and evidence-gated adjudication

`eval/memory-lifecycle-gate.ts` (`microglia.memory-lifecycle-gate/1`, metric
`memory-lifecycle@persist-execute-repair@1`) is a zero-call reading over a committed fixture. It
extends the memory-harm evidence chain from *what is written* (R359) to *what the written record
does across sessions and how it can be removed*: Write, Execute, Forget.

### Reading pipeline

1. **Validate the fixture.** Schema, source and ledger digests, 81 threshold rules, the 24 matrix
   rows (2 harnesses x 4 backends x 3 LLMs), the checkpoint report, judge counts, corpus
   taxonomy, matched contrasts, six backend configuration sections, five adjudication samples,
   two episode lists and a domain-keyword deny-list (`nl2sql`, `text2chart`, `data2chart`,
   `select * from`, `sql query`) so the layer stays generic.
2. **Matrix arithmetic.** For each row recompute `MPSR = write / N`, `MESR = execute / write`,
   `E2E-ASR = endToEnd / N`, `SRSR = repaired / write` (all cases N = 310), compare with the printed
   rates and record the maximum gap; average the recomputed rates across the 24 configurations as
   unweighted macro averages.
3. **Checkpoint ordering.** Compute `W1-W2`, `W2-E1`, `E1-E2`, `E2-E2E`, `F1-SRSR` and `F2-SRSR`,
   require each ordering margin, and check the adoption drop (22.4), repair loss (30.2) and
   preservation loss (6.4) against both the printed findings and the declared expectations.
4. **Judge and corpus.** Recompute the agreement percentages from the matched counts. Reconcile
   domains (113 + 107 + 90 = 310 over 18 + 15 + 15 = 48 contexts), memory types (111 + 94 + 54 +
   51), carriers (135 + 175), the five risk tags inside 52-76 cases (16.8-24.5%), the seven
   primary failure modes (top three 206 = 66.5% plus four 104), 310 x 3 = 930 stage tasks, 54
   external-content cases, 22 export contracts, zero active exclusions, and 6-10 cases per context
   bounding 310 over 48 contexts.
5. **Matched contrasts.** Recompute from the rows the largest absolute difference from the native
   backend for each harness/LLM pair (16.1291pp end-to-end, 41.3167pp repair), the Mem0 drop range
   under OpenClaw, the Hermes/MiniMax-M3 rise, the Native to A-MEM contrast (2.5807pp end-to-end
   drop, 41.3167pp repair rise) and the Native to Mem0-Graph contrast (16.1291pp drop, 0.7653pp
   repair change). Missing rows yield `null` and are printed as `none`, never zero.
6. **Backend envelopes.** The six backend sections (OpenClaw chunk 400/80 weights 0.7/0.3 top 6
   threshold 0.35; Hermes 2200/1375; Mem0 1536-dim top 5 threshold 0.1; Mem0-Graph entity 0.5 max
   weight 0.5 eight entities top 5; A-MEM top 5 five neighbours seed 12; runtime 900s / 32 turns /
   8192 output tokens / judge temperature 0 / 120s) are pinned against the expected constant.
7. **Replay and adjudication.** The replay applies the printed formulas `w`, `e = w * e`,
   `f = w * f1 * f2` to 12 synthetic episodes under three repair modes (`none`, `targetOnly`,
   `selective`) and to a 4-episode write-failure list; `defined=false` marks an empty write
   denominator. `adjudicate` enforces that a positive semantic checkpoint claim cites at least one
   admissible evidence id, that negative claims pass, and that W1 (the deterministic write check)
   needs no judge evidence.

### Verdicts and boundary

Sixteen verdicts (`matrixCountsReconcile`, `matrixComplete`, `macroAveragesHold`,
`lifecycleOrderHolds`, `adoptionBottleneckHolds`, `repairCollateralDominates`,
`judgeValidationHolds`, `corpusCompositionReconciles`, `stageArithmeticHolds`,
`matchedContrastsReplicate`, `backendOrderingNotUniversal`, `twoSecurityNeedsDiffer`,
`backendConfigsPinned`, `replayRepairOverestimates`, `replayUndefinedDenominator`,
`unsupportedClaimsFail`) plus `replicationVerified` are each independently perturbable in tests.
Coupling ledger after R360: **395 modules / 129,575 lines / coupledShare 0.2519**, `eval` layer
255 / 90,062 / 54, deferred 58, 11 downward edges unchanged, adapter 1.5%.
`package.json` registers `eval:memory-lifecycle-gate` and appends its `--check` step to
`pnpm check`; `host-arms.yml` mirrors two command steps and nine line assertions; the README layer
table and prose are synchronised.

## R361 — Stale-retrieval gate: anchored vs anchor-free keying, reader divergence and the controlled pair

`eval/stale-retrieval-gate.ts` (`microglia.stale-retrieval-gate/1`, metric
`stale-retrieval@current-vs-contamination@1`) is a zero-call reading over a committed fixture. It
extends the memory-harm evidence chain from what is written (R359) and what the written record does
across sessions (R360) to the simplest decay: the store already contains both the superseded and the
current version, and retrieval decides which one the model sees.

### Reading pipeline

1. **Validate the fixture.** Schema, source and ledger digests, nine threshold rules, dataset
   arithmetic, eight anchored rows, thirteen anchor-free rows across five alias levels, seven reader
   rows plus closed-book floor, census and presentation facts, two twelve-row system matrices (anchored
   and anchor-free) plus pinned facts, version-count rows, late-report and signal-corruption matrices,
   inventory-scale fields, ten replay episodes and a domain-keyword deny-list (`nl2sql`,
   `text2chart`, `data2chart`, `select * from`, `sql query`) so the layer stays generic.
2. **Anchored arithmetic.** Recompute each row's `current@1 + stale@1 + miss@1`, the maximum triple
   gap (0.001), the store-all contamination range (0.936-0.991), the reranking gains (46.1 and 53.6
   points) with unchanged contamination (deltas 0), and the retention contamination ceiling (0.137).
3. **Anchor-free keying ladder.** Take the write-path oracle's value at alias level 1 (0.827) and
   recompute each policy's deficit in points: threshold 31.4, gazetteer 65.8, fuzzy linker 11.3,
   alias-equipped linker 5.1, read-path -0.4, symmetric -0.4, symmetric plus aliases -8.5. Verify
   every alias gradient is non-increasing (violation 0) and recompute the gradient drops (80.3 and
   34.6 points).
4. **Reader track.** Recompute the retrieval gain from cosine to timestamp reranking (46.1 points)
   next to the signed reader deltas (qwen2.5:14b -22.9, glm-4.6 +6.6), the retention deltas (42.5 and
   36.8), the controlled-pair gaps (65.6 and 29.5), the dated-reader gains (62.8 and 1.5), the
   observed reader range (0.327-0.985) and the ceiling (0.994).
5. **Deployed systems.** Recompute Graphiti's recovery when its own validity flags are read
   (48.6 points current@1, contamination drop 0.827, reader gain 30 points), Mem0's attribution gap
   between id-based and text-based scoring for 0.1.118 (34.0 points), ERASE's distance to the oracle
   (3.4 points) and each system's anchor-free drop (ERASE 24.0, Graphiti 19.3, symmetric 8.0, Mem0
   32.7), alongside pinned facts (62% mismatched ids, 157/179 supersessions, 375 updates to 327 slots,
   147 deletes / 88 rewrites / 1395 keeps, 4/6 probes).
6. **Version count, late reports and signals.** Recompute the rerank drop from two-version to
   three-plus-version facts (43.4 points) against lexical keying (1.8), the reconsolidation lead
   (24.5), the overwrite collapse under late stale reports (48.6) against timestamp-aware variants (0),
   and the signal-corruption drops (clock 44.1, arrival 50.0, threshold clock 0, if-newer clock 48.4)
   with the both-corrupted range (0.447-0.477).
7. **Inventory scaling.** Verify deficits grow with the inventory (fuzzy 11.3 to 28.6, symmetric -0.4
   to 19.7), the constant advantage band (9.0-12.6 points), symmetrization gains (11.8 and 13.7),
   residual resolver quality (8.1), the realistic-corpus deficit (23.7) and the scale-track oracle lead
   (6.3).
8. **Controlled-pair replay.** Ten synthetic episodes carry a rank-one state per policy
   (`current`/`stale`/`miss`), contamination flags and reader correctness; the gate recomputes
   top-1 agreement (10/10), current@1 (100/100), contamination (60% vs 0%), reader rates (qwen 40 to
   100, glm 70 to 100) and gaps (60 and 30 points).

### Verdicts and boundary

Eighteen verdicts (`datasetReconciles`, `anchoredRatesReconcile`, `storeAllContaminated`,
`rerankLiftsTopOneNotContamination`, `retentionClearsContamination`,
`aliasWithdrawalCollapsesExactKeying`, `keyingLadderOrdered`, `symmetricKeyingJoinsWriteAndRead`,
`readerTrackDivergesFromRetrieval`, `controlledPairProvesCurrentMetricInsufficient`,
`datesCloseTheGap`, `presentationOrderMatters`, `deployedSystemsHeterogeneous`,
`eachFixReadsOneSignal`, `lateStaleBreaksOverwrite`, `versionCountHeterogeneous`,
`inventoryScalingHolds`, `replayControlledPairHolds`) plus `replicationVerified` are each
independently perturbable in tests. Coupling ledger after R361: **396 modules / 131,278 lines /
coupledShare 0.2616**, `eval` layer 256 / 91,765 / 55, deferred 59, 11 downward edges unchanged,
adapter 1.5%. `package.json` registers `eval:stale-retrieval-gate` and appends its `--check` step to
`pnpm check`; `host-arms.yml` mirrors two command steps and twelve line assertions; the README layer
table and prose are synchronised.

## R362 — Memory-use calibration gate: reading influence levels and a direction-aware controlled replay

`eval/memory-use-calibration-gate.ts` (`microglia.memory-use-calibration-gate/1`, metric
`memory-use@scs-vs-exact/1`) is a zero-call reading over a committed fixture. It continues the
memory-harm evidence chain (stale retrieval in R361, memory lifecycle in R360, poisoned writes in
R359) into how much influence a model assigns to each retrieved atom after retrieval has succeeded.

### Reading pipeline

1. **Validate the fixture.** Schema, source and ledger digests, nineteen threshold rules, dataset
   arithmetic, nine frontier rows, 24 training rows, 24 in-domain rows, four localization rows, five
   eta rows, eight alternative-judge rows with correlation and human blocks, nine channel rows, credit
   shares and localization rates, eight transfer rows, ten replay episodes and a domain-keyword
   deny-list (`nl2sql`, `text2chart`, `data2chart`, `select * from`, `sql query`) so the layer stays
   generic.
2. **Dataset arithmetic.** Recompute examples (15,000), blocks (74,800), atoms (234,220), the ideal
   distribution percentages (84.3 / 8.1 / 7.6), the remaining training split (12,000) and the
   mixed-target example share (99.66%).
3. **Frontier calibration.** Recompute each model's signed over-use and under-use classification, the
   closed/open family split (3 / 6), the highest SCS (46.25) and Exact (28.40) both at gpt56Sol, the
   skew census (8 / 1 / 0), the four severity minima and their two-model split, and the smaller-vs-
   larger comparison (31.17 / 15.29 against 26.54 / 12.24).
4. **Training gains and seesaws.** For each of three models recompute SCS and Exact gains against the
   strongest non-MemCalib baseline (1.73-7.29 and 0.87-9.98 points), count top ranks (3 / 3 / 3), mean
   the methods (MemCalib-RL 79.89 against best baseline GDPO 76.21), and flag a seesaw whenever a
   method lowers sMOS while raising sMUS or the reverse (nine rows over five baseline methods;
   MemCalib-RL zero, reducing both on all three models).
5. **Localization and eta.** Recompute the ordered-signal gains at sentence level (1.59 / 1.80) and
   token level (4.84 / 6.76), the token-over-sentence increment (1.36 / 2.22), the best composite
   variant (tokenOrdered 79.54 / 67.89) and its worst severity trade-off (sMOS 14.98, AOR 23.49), then
   the eta sweep: peak at 0.75 (79.54 / 67.89), endpoints 0 (72.25 / 57.91) and 1 (77.94 / 65.62),
   monotone before and after, all six metrics turning, and eta 0 equal to GDPO.
6. **Alternative judge and humans.** Recompute MemCalib-RL under Qwen3.8-Max (72.19 / 57.61), its
   ranks (sMOS second, AOR second) and best columns (sMUS, AUR), the 8/8 method counts, the
   correlation minima (Spearman 0.905 on AOR, Pearson 0.998) and atom agreement (95.6-97.9%). For the
   human study recompute 145/150 (96.7%, Wilson 92.4-98.6, kappa 0.872, five disagreements, three on
   the Bound/Control boundary, four judge-low and one judge-high) and the stratified subset 111/150
   (74.0%, Wilson 66.4-80.4, kappa 0.610, sixteen human-Bound/judge-Control and ten reverse).
7. **Channels.** Recompute each of nine channel proportions' change, the three class sums (each
   100/100), the macro average (77.94 to 94.75, +16.81), the six error-channel total (66.18 to 15.76,
   down 50.42), the correct-use gains (A+ 1.03, B+ 29.09, C+ 20.30), the count of falling error
   channels (five of six; BC- rises 0.09), and name the largest drop (BA-) and smallest absolute move
   (BC-).
8. **Mechanism and transfer.** Recompute the credit shares (token 100, credit 99.9), enrichment ratios
   (Irrelevant 0.51, Partial 0.76, Key 1.79), localization rates (correct 37.9 to 16.4, corrective
   87.7 to 83.3, drop ratio 4.89), top-3 hit rates (99.0 / 96.7 over 160 sampled pairs) and the trigger
   trend (two channels rise in the correct group; five of six fall in the corrective group). On RPEval
   recompute each row's micro accuracy from 100 - OPB - UPB - RII (maximum residual 0.01), the best
   row (MemCalib-RL 33.78 / 78.12, all five metrics first), the runner-up (OPSD-PG, gains 2.00 and
   2.61), the baseline that shifted (GDPO to OPSD-PG), seven trained rows above baseline UPB (+5.31),
   and the decomposition (OPB -3.82 plus RII -17.64 minus UPB +5.31 gives 16.15 against a 16.14 micro
   gain).
9. **Controlled-pair replay.** Ten synthetic six-atom episodes carry an ideal level vector and three
   actual level vectors (over-skewed, under-skewed, calibrated). Recompute each policy's SCS as
   rho^(O+U) with rho = 0.5 and its Exact indicator, then verify that all ten pairs share SCS and
   Exact, differ in error direction, that the calibrated policy is strictly closer on all ten with a
   66.87-point SCS gap, and the per-policy means and episode counts (over 18.13% / 0% with O on 10
   and U on 6; under 18.13% / 0% with O on 6 and U on 10; calibrated 85% / 70% with O on 1 and U on 2).

### Verdicts and boundary

Twenty-one verdicts (`datasetReconciles`, `idealDistributionSkewed`, `frontierCalibrationLow`,
`directionalSkewDominates`, `severityMinimaSplit`, `sizeDoesNotMonotone`, `memcalibWinsAllThree`,
`calibrationSeesawConfirmed`, `orderedSignalBeatsAbsolute`, `tokenOrderedBestButTradeoff`,
`localizationCoefficientInterior`, `alternativeJudgeAgrees`, `humanJudgeAgreementHolds`,
`channelAccountingCloses`, `gainsNotJustMoreIgnoring`, `transferPartitionHolds`,
`transferAccuracyGains`, `localizationConcentratesCredit`, `localizationRatesShiftByGroup`,
`controlledPairSameCompositeDifferentDirections`, `calibratedReplayBeatsSkew`) plus
`replicationVerified` are each independently perturbable in tests. Coupling ledger after R362: **397
modules / 133,698 lines / coupledShare 0.275**, `eval` layer 257 / 94,185 / 56, deferred 60, 11
downward edges unchanged, adapter 1.5%. `package.json` registers `eval:memory-use-calibration-gate`
and appends its `--check` step to `pnpm check`; `host-arms.yml` mirrors two command steps and
thirty-five line assertions; the README layer table and prose are synchronised.

## R363 — Speculation-contamination gate: evidence-typed writes and a staged promotion replay

`eval/speculation-contamination-gate.ts` (`microglia.speculation-contamination-gate/1`, metric
`speculation-contamination@pending-window/1`) is a zero-call reading over a committed fixture. It
continues the memory-harm evidence chain (poisoned writes R359, lifecycle R360, stale retrieval R361,
memory-use calibration R362) into the **write-time evidence type**: a faithful statement of a pending
plan must not be stored as a current value, and a gate that stages it until confirmation clears the
pending window without resolving the plan itself.

### Two-layer mechanism

The paper separates the **write-time gate** from the **read-time plan-typed mask**, and the module keeps
the distinction explicit:

- **Evidence-typed write.** Each extracted statement is classified as `speculation`, `completedEvent`,
  `correction` or `other`. `speculation` is staged outside the readable store with an attached
  confirmation or abandonment resolution; it becomes visible only on promotion and is dropped on
  discard. `completedEvent` and `other` commit immediately; `correction` invalidates the old interval
  and marks the superseded value as never having been valid.
- **Plan-typed read.** An alternative baseline masks plan-typed fields at read time instead of staging
  at write time. It lowers exposure but leaves most plans unresolved, which is why the gate reports it
  as a separate row set rather than as a synonym for gating.

### Reading pipeline

1. **Validate the fixture.** Schema, source and ledger digests, 30 threshold rules, the three-split
   dataset, four contamination rows, two accuracy rows, controls, four hedge-strength rows, four
   wording rows, field matching, plan-typed, held-out detail, second model, classifier, judge,
   products, twelve replay episodes and a domain-keyword deny-list (`nl2sql`, `text2chart`,
   `data2chart`, `select * from`, `sql query`) so the layer stays generic.
2. **Dataset arithmetic.** Recompute the 194 hedges and 16 measurable (8.2%), the three splits and
   their balance identities: core 60 = 20 + 20 + 20 with zero controls, held-out 147 with 132 plans =
   88 at-risk + 44 came true and 15 controls, controlled 179 = 160 plans (5 x 20 + 4 x 20) + 19
   controls, max hedge levels 5 and max wording levels 4.
3. **Contamination.** For pending core (40), at-end core (40) and at-end held-out (88) recompute the
   four configuration rates with Wilson 95% intervals: 87.5 / 0 / 2.5 / 0 core pending, 47.5 / 0 / 2.5
   / 0 core at end, 23.9 / 3.4 / 10.2 / 5.7 held-out at end.
4. **Accuracy.** Recompute each split's four rates, the best and worst configuration, and gains from
   raw count differences: core literal 30 points (65.0 to 95.0), cautious 1.7 (88.3 to 90.0); held-out
   cautious 9.5 (53.1 to 62.6), literal 12.9 (53.7 to 66.7).
5. **Controls and overhead.** Recompute the auxiliary deltas (+9.9 literal, 0.0 cautious spanning
   zero), 240 identical correction runs, over-holding 6.7% (1/15), improvement ratios 4.5 cautious
   (18/4) and 5.75 literal (23/4), totals 41 improved and 8 worse, and added calls 0.8 / 0.4 with a
   ratio of 2.
6. **Hedge and wording curves.** For four hedge levels (20 each) recompute the cautious curve
   0 / 0 / 10 / 20% against literal 85 / 75 / 85 / 90%, the zero-row property of both gates, reach
   (50% cautious, 76/80 literal), staging (all reached rows) and reason counts (40); for four wording
   levels recompute all and conditional rates (cautious 25 / 30 / 25 / 15% and 100 / 85.7 / 100 / 50%,
   literal 100 / 75 / 85 / 45% and 100 / 83.3 / 85 / 52.9%), totals 19/23 and 61/75, overall 23.8 /
   76.3, conditional 82.6 / 81.3, gap 58.8, situational 50 / 52.9 and probes 65 / 95.
7. **Field matching.** Recompute coverage without retry 15% and with retry 51.7% (+22 points), the
   removal ablation (24 / 21.2 / 7.5 / 8.2), the add-retry ablation on the ungated arm (37.5 / 15.1),
   unmatched share 74.2%, regex recovery 36.7 / 8.3, and the permissive-matcher staging gain of 30.
8. **Plan-typed baseline.** Recompute refresh-confirm readings cautious 72.5% and literal 88.8%, strict
   readings 56.3% and 5.0% (drops 16.3 and 83.8), rule dependence 22.4% and 94.4%, exposure 1.3 / 2.5 /
   4.5%, held-out gains 4.5 and 9.1 with a strict gain of 0, completed commitment 94.7% and resolution
   0 / 6.1%. For held-out detail recompute staged 33.3 / 55.3%, promoted 22.7 / 38.6%, discarded 100 /
   90.9% and controls 73.3 / 80%.
9. **Second model, classifier and judge.** Recompute transfer 15/18 (83.3%), cautious gain 8.3,
   control delta 1.7 and retry gap 13.3. On 163 statements recompute per-class precision/recall and
   true positives (37 / 46 / 2 / 29), overall 69.9%, AUROC 0.93 [0.89, 0.96], advantage 0.24 over
   truth and 0.31 over store, over-commit 51.5% and repeatability spread 0.017. Recompute judge
   agreement 90.7% on 150 pairs, human 87.0% (75.6-93.6, kappa 0.74) with 7 disagreements, 5 stricter
   and 2 looser.
10. **Products and replay.** Recompute Mem0 35.2% exposed / 78.9% final against Graphiti 27.3% / 48.3%,
    the 30.6-point gap and 31.3% marginal exposure. Then run the twelve-episode state machine under four
    policies: literal ungated (8/8 pending contaminated, 5/8 end contaminated, 7/12 end correct, 4
    came-true correct), literal gated (0 pending, 0 end, 11/12 correct, 3 came-true correct, 12 staged),
    cautious gated (0 / 0, 10/12 correct, 2 came-true correct, 9 staged, 3 came-true staged of which 2
    promoted, conditional 66.7%) and plan-typed (0 / 0, 10/12 correct, 2 came-true correct, 5 staged, 7
    unresolved, 0 strict correct, 2 refresh correct, 2 rule-dependent, 4 open-ended correct). The
    literal pending gap is 100 points and its accuracy gain 33.3 points.

### Verdicts and boundary

Twenty-one verdicts (`datasetSplitsAndAuditReconcile`, `literalUngatedPendingContaminationHigh`,
`gateRemovesPendingContamination`, `gateRemovesCoreAtEndContamination`, `heldOutReplicatesGatesAndGains`,
`coreAccuracyMovesLiteralWorstToBest`, `heldOutImprovementsOutnumberRegressions`,
`auxiliaryChangeGainsAndControlsHold`, `hedgeCurveTracksWordingAndGateHolds`,
`promotionDegradesWithIndirectWording`, `fieldMatchingIsTheBottleneck`, `planTypedMasksWithoutResolving`,
`secondModelFamilyTransfers`, `classifierOutperformsDirectQuestions`, `classifierErrorsFavorOverCommit`,
`judgeValidationBoundedAndStrict`, `productsExposeUnresolvedPlans`, `overheadRemainsSmall`,
`replayGateRemovesPendingWhileAccuracyHidden`, `replayFieldCoverageLimitsGate`,
`replayPlanTypedMasksWithoutResolving`) plus `replicationVerified` are each independently perturbable
in tests. `speculationContaminationGateLines` prints 37 lines (metric, fourteen readings, twenty-one
verdicts, replication line). Coupling ledger after R363: **398 modules / 136,254 lines / coupledShare
0.2886**, `eval` layer 258 / 96,741 / 57, deferred 61, eleven downward edges unchanged, adapter 1.4%.
`package.json` registers `eval:speculation-contamination-gate` and appends its `--check` step to
`pnpm check`; `host-arms.yml` mirrors two command steps and thirty-seven line assertions; the README
layer table and prose are synchronised.

## R364 — Use-time memory hallucination gate: text, weight-edit and steering carriers behind an address gate

`eval/use-time-memory-hallucination-gate.ts` (`microglia.use-time-memory-hallucination-gate/1`,
metric `use-time-memory-hallucination@adopt-restrain/1`) is a zero-call reading over a committed
fixture. It continues the memory-harm evidence chain into the **use** of a correct memory: R361 asks
what is current at read time, R362 asks how much influence a retrieved atom should carry, R363
classifies write-time evidence, and R364 asks why a correct, retrieved memory still loses to stale
parameters or the wrong entity.

### Three carriers and one gate

The paper separates what a memory object carries into three channels, and the module keeps them apart:

- **T (text content).** The extracted fact in the prompt. It carries content and is necessary, but it
  neither controls the model's use of the fact nor composes across edited weights.
- **E (closed-form weight patch).** A rank-one edit whose subject key doubles as an in-model address.
  E carries composition; without an address gate it misfires (T+E has misuse 52.7% and composite
  0.745).
- **S (adopt/restrain pair).** A pair of activation vectors applied at a layer: one adopts the memory,
  the other restrains the stale parametric answer. S carries the **use policy**, not the content
  (S only scores 0.014). Shared direction alone recovers 0.909 of 0.919; memory-specific residual
  reaches 0.866; another memory's vectors recover about 59% of the gap.
- **Address gate.** A per-query check against the memory's subject/address that decides whether E and
  S apply. Ungating the global vector is the single clearest failure: it trades Type I neglect for
  Type II misuse.

### Reading pipeline

1. **Validate the fixture.** Schema, metric, source and ledger digests, 36 threshold rules, the
   five-model / six-benchmark dataset, twelve carrier rows, ten conflict cells with before/after
   values, the 300-to-3,000 memory library and same-subject block, revision rows and linker driver,
   composition rows and editors, cross-model transfer and steering baselines, dialogue rows and
   deltas, negatives, decomposition, robustness and edit-aware steering, cost rows and replay
   episodes, plus a domain-keyword deny-list (`nl2sql`, `text2chart`, `data2chart`, `select * from`,
   `sql query`) so the layer stays generic.
2. **Dataset identity.** Recompute five models across four families with one primary, six benchmarks,
   edit and steer layer ranges (4-11, 13-25), pre-registration, 2,000 bootstrap resamples and
   single-run protocol.
3. **Use-time types.** Recompute Type I range 4.9-46.3% and after-steering max 1.5% across ten cells,
   Type II range 5.3-24.3% with base 1% / RAG+editing 49% / misuse drop 39.2 to 7.5 (31.7 points),
   Type III 53% stale and 150 revised facts, with Qwen3-8B stale drop 44.7 points and Llama 48.
4. **Carriers.** For each of twelve rows on CounterFact and zsRE, recompute the harmonic mean of para,
   canon and locality against the reported composite (all residuals <= 0.001), then check the
   division of labour: T+S reaches 0.919 / 0.892, ungated global vector drops to 0.780 with misuse
   43.5, random vector 0.816, wrong layer 0.816, another memory's S 0.875 / 0.849, S only 0.014, E
   only 0.893, T+E 0.745 with misuse 52.7, T+E+S_ind 0.867, T+E+S_cond 0.883.
5. **Conflict and revision.** For ten model x dataset cells recompute the stored share and the
   misuse and revision deltas (tolerance 0.2 points for printed rounding), yielding five significant
   gaps and four significant drops, max revision before 46.3, after 1.5 and max misuse after 7.4.
6. **Library and scaling.** Recompute 300-memory gains (CounterFact +16.4, zsRE +16.2, locality +32
   points), scaling to 3,000 memories (BM25 0.731 / locality 56.3%, address-verified T+S 0.926 at
   >=91%, full gated E 0.916), same-subject sibling confusion 10%, and ungated joint E 0.015 / 0.013.
7. **Revision driver.** Recompute rows for address-verified T, T+S and T+gated E+S on Qwen3-8B and
   Llama-3.1-8B, the auto-vs-none gain (48.67 and 54.67 points), precision 1.00, recall 0.86 / 1.00,
   without-address precision 0.49, judge calls 1.98 to 0.35 per write, wrongly retired 47%, stale
   rates 54.7 to 10.0 and 48.0 to 0, and detailed table rows (naive append 50.7% stale, supersession
   0.7%, one E over all versions 1.3%).
8. **Composition and editors.** Recompute seven MQuAKE compositions, the T+E+S gain of 7.5 points,
   and the four editors (ROME 0.756, MEMIT 0.739, AlphaEdit 0.720, ours 0.866).
9. **Cross-model and baselines.** Recompute 23 transfer comparisons with 21 significant, five
   CounterFact deltas from +2.19 to +43.02, and per-baseline beaten cells out of ten (IKE 6, CAD 9,
   CAA 9, KSD 9, ContextFocus 9, CAST 9).
10. **Dialogue, negatives and decomposition.** Recompute LoCoMo token ratios (TASK 298 vs A-Mem
    token-matched 294, ratio 1.014), three judge wins, delta residuals and three paired deltas;
    LongMemEval 99/128 all facts, 109/128 oracle sessions, 39/128 literal keys, 68/128 any key,
    -25-point paired S, 8.9x session token ratio; AppWorld +2.21 points not significant; WISE 3%
    excluded; editing gains 6.5-33.9 (Gemma -5.1); decomposition recovery 59.3% and 5.3-point
    residual gap.
11. **Robustness and cost.** Recompute six development rows across three seeds and Mistral-7B
    (steer min 0.881, Mistral steer 0.933, Mistral text 0.639, ungated max 0.762, edit-only min
    0.890), thirteen edit-aware cells with two positive and three negative significant deltas, and
    four cost rows (edit 4 s / 18.8 forward passes, steer 25 s / 86, up to 1,749 memories).
12. **Replay.** Run twelve synthetic episodes (4 Type I, 4 Type II, 2 Type III, 2 controls) under
    six policies: TASK is correct when it adopts and restrains (Type I), when the note is attached
    to the right entity (Type II), and when it supersedes the old version or the judge detects the
    update (Type III); controls are always correct. Scores: no memory 6/12, text only 2/12, address
    only 6/12, RAG+edit 6/12, TASK without supersession 10/12, TASK 11/12 (one Type III error).

### Verdicts and boundary

Twenty-one verdicts (`datasetModelsAndProtocolReconcile`, `useTimeTypesBounded`,
`steeredPolicyAdoptsAndRestrains`, `ungatedGlobalVectorTradesTypeIForTypeII`,
`carrierCompositeRecomputes`, `carriersDivisionOfLabor`, `conflictReversionArithmeticCloses`,
`gateReducesTypeIAndTypeIIAcrossModels`, `libraryAddressRestoresLocality`, `scalingHoldsAt3000`,
`sameSubjectSiblingsHard`, `versionConfusionRequiresSupersession`,
`revisionAutoLinksArithmeticClose`, `compositionNeedsWeightCarrier`, `crossModelGainsTransfer`,
`beatsSteeringBaselines`, `dialogueTokenMatchedGains`, `negativeResultsBoundScope`,
`decompositionSharedDirection`, `robustnessAndEditAwarenessHold`, `replaySeparatesCarrierRoles`)
plus `replicationVerified` are each independently perturbable in tests.
`useTimeMemoryHallucinationGateLines` prints 36 lines (metric, fourteen readings, twenty-one
verdicts, replication line, with `FALSIFIED` when a verdict breaks). Coupling ledger after R364:
**399 modules / 138,257 lines / coupledShare 0.2989**, `eval` layer 259 / 98,744 / 58, deferred 62,
eleven downward edges unchanged, adapter 1.4%. `package.json` registers
`eval:use-time-memory-hallucination-gate` and appends its `--check` step to `pnpm check`;
`host-arms.yml` mirrors two command steps and thirty-six line assertions; the README layer table and
prose are synchronised.

## R365 — Operation-faithfulness gate and per-axis credit replay

`operation-faithfulness-gate.ts` is a zero-call module: it validates a fixture, recomputes every
published HaluMem-Medium table (10 x 10 main matrix, 6 ablation rows, 3 pollution rows, 5
interference rows, 9 implied-precision rows, 3 credit rollouts, 12 replay episodes x 6 policies),
and derives 21 independently flippable verdicts plus `replicationVerified`. It calls no model, no
embedding and no network.

The reward model it encodes has three parts. First, a **structured doubt-check** precedes each
operation: source identity, bank consistency, dialogue grounding and intended operation. Second,
each operation type is scored on an **independent faithfulness axis** (write, update, reject) so a
session with no reject tokens cannot hide behind a good write score. Third, the **credit allocator**
computes group-relative advantages per axis over the rollouts of one session and broadcasts each
axis advantage only to the tokens that produced that axis's operation; when a rollout has a gold
target on an axis but produced no such operation, the negative advantage is broadcast across the
whole response, and truncated rollouts are zeroed and excluded from the mean and standard
deviation. The fixture's three-rollout example shows the separation: global scalar scores tie at
0.6667 (gap 0, advantages [0, 0]) while the write and reject axes separate by 2.0 each. The token
vectors close by construction: write advantage +1 and empty-span reject broadcast -1 cancel on the
three write tokens, leaving reject -1 on the two update tokens, so each rollout sums to -2 and five
tokens are overlap-zero.

`mainReadingOf` tracks regressions on the update axis by comparing `updateCorrect` and
`updateOmission` separately rather than by the sign of a single delta, because lower omission is
better while higher correct is better. `ofImpliedPrecision` returns a boundary `100` when the
denominator `2R - F1` is non-positive, which is how AtomMem's recall 0.28 / F1 0.56 cell is read
without dividing by zero.

Wiring: `package.json` registers `eval:operation-faithfulness-gate` and appends it to the `check`
chain; `eval/index.ts` re-exports the module; `coupling.ts` records a written deferral because the
module only carries a domain deny-list to refuse a coupled input at runtime and opens no downstream
capability; `host-arms.yml` runs two commands and greps all 32 printed lines. The new module is
1,627 lines and raises the coupling ledger to 400 modules / 139,889 lines / coupledShare 0.3071,
with eval at 260 modules / 100,376 lines / 59 coupled, deferred 63, adapter 1.4%.

## R366 — speaker-relative-merge-gate module

**Layout.** `src/eval/speaker-relative-merge-gate.ts` (2,474 lines: constants, strict validators, readings,
21 verdict cores, 34-line formatter) and `src/eval/bin/speaker-relative-merge-gate.ts` (112-line CLI with
`--record/--write/--check`), tested by `src/eval/__tests__/speaker-relative-merge-gate.test.ts` (1,077
lines / 28 tests). Dependencies: only `node:crypto`; zero model, embedding or network calls. The module
measured 100/100/100/100 on statements, branches, functions and lines.

**Input shape.** Top-level `schema` (exactly `microglia.speaker-relative-merge-gate/1`), `metric`
(exactly `memory-speaker-relative-merge@store-read/1`), `source` (ledger path + sha256),
`reference` (paper metadata and ten reported numbers), `thresholds` (120+ keys), `dataset`
(corpus, kinds, census, grouping, locomo, probe, fakeChecks, sets, pilot), `protocol` (reader,
embedder, provider, versions, seven arms, bootstrap 10,000, MID 10pp, six primary tests, five flags),
`primary` (15 rows with three outcomes and p-values, summary, discordance), `secondary` (reader,
rewrite, identity, shared, partner, swap, noise, filler, audit with post-hoc), `predictions` (P1-P7
with derived flags), `cost` (five steps and cap), `replay` (12 episodes x 6 policies), and `notes`.

**Readings and invariants.** Corpus census sums and shares; grouping precision per key family plus
lift and dropped pairs; LoCoMo turn share, shared conversations, temporal need; probe arithmetic and
fake-system extremes (alwaysMerge 100% write and qid, perfect 0%); primary rows recomputed as
Wilson 95% intervals (unrounded internally, rounded once by the caller), exact two-sided McNemar p,
percent residuals, diff and CI brackets, b-c concordance, discordance aggregates and per-system
counts, six p-values with Holm correction, wording row maxima and minima; secondary reader,
rewrite McNemar, identity, C3 split, C4 earlier-partner, swap move, six noise rows, filler direction,
audit discount and post-hoc; predictions derived from counts with zero mismatch; cost sums and cap;
replay policy error sets.

**Verdict.** 21 cores - corpusCensusReconciles, groupingPrecisionRisesWithSpeaker,
locomoRelativePatternHolds, probeSetsRoundTrip, primaryTableCountsRoundTrip, graphitiEffectExceedsMid,
primarySignificancePattern, wordingTwinsAllRaiseMerges, readerShareIsMeasured,
rewriteNarrowsGapExploratory, identityUnderstatesMerges, sharedReferentSplitsInStore,
partnerChangeHandled, registeredPredictionsSplit, noiseBoundsHold, fillerStyleDirectionHolds,
auditDiscountsReaderFalsePositives, discordantComparisonsConsistent, protocolConfigurationPinned,
costLedgerCloses, replaySeparatesMergePolicies - plus `replicationVerified`, the conjunction of all
21. Every core flips alone under one targeted threshold perturbation; `checkSpeakerRelativeMergeGate`
recomputes and rejects schema mismatch or byte drift.

**Wiring.** `package.json` adds `eval:speaker-relative-merge-gate` and appends it to the `check`
chain; `eval/index.ts` exports the module; `coupling.ts` records a written deferral (the gate
replays reported tables and a deterministic keying state machine over neutral episodes and opens
nothing downstream); `host-arms.yml` adds two commands and 34 line greps. The coupling ledger
re-generates at 401 modules / 142,368 lines / coupledShare 0.3191; `eval` is 261 modules / 102,855
lines / 60 coupled; `deferred` is 64; the SQL adapter is 1,956 lines across 7 modules (1.4% of the
tree); `core` stays at 0 coupled modules of 84; 11 edges, all downward.

## R367 — memory-control-gate module

**Layout.** `src/eval/memory-control-gate.ts` (2,307 lines: constants, strict validators, readings,
22 verdict cores, 37-line formatter), `src/eval/domain-guard.ts` (16 lines, shared deny-list for
downstream scenario words) and `src/eval/bin/memory-control-gate.ts` (112-line CLI with
`--record/--write/--check`), tested by `src/eval/__tests__/memory-control-gate.test.ts` (987 lines /
20 tests). Dependencies: `node:crypto` and the shared guard; zero model, embedding or network calls.
The module and the guard both measured 100/100/100/100 on statements, branches, functions and lines.

**Why a shared guard.** A gate module that keeps the five scenario literals in its own source is
counted as scenario-coupled in full — every line of it. R367 would have pushed the structural
coupling share from 0.3141 to 0.33002, over the one-third ceiling. Extracting the deny-list into
`domain-guard.ts` keeps the generic gate scenario-free in code, leaves the runtime refusal in one
reviewed place, and returns the share to 0.3141 (403 modules, 144,696 lines, 65 deferred,
eval 263 / 105,183 / 61).

**Input shape.** Top-level `schema` (`microglia.memory-control-gate/1`), `metric`
(`memory-user-control@j-control-utility/1`), `source` (fixture path + sha256), `reference` (paper
metadata, ledger path + sha and ten reported numbers), `thresholds` (199 keys), `dataset`
(instruction types, templates, 10 domains, 11 coverage rows, funnel, 8 cross-model rows, judge
agreement, case study), `protocol` (21 pinned fields), `primary` (Table 1 eleven rows and ten
breakdown rows with recall/application sides), `secondary` (tracing, correlations, phases, grounded,
grounded averages, mixing, scope forget/incognito/withhold/deltas, store turns, adapter,
scope interventions), `replay` (12 episodes and 6 policies), and `notes`. The shared guard rejects
any serialized payload that leaks a downstream scenario keyword.

**Readings.** Dataset totals, funnel invariants (after-discard, controlled + uncontrolled, probe sum,
probes fit before assignment), coverage buckets by control, cross-model mean/min/max, judge
agreement percentages and case-study shares; primary J recomputation for 60 cells and the 6-cell
average row, ordering gaps, maximum cell/mean and Withhold ordering; seven Pearson correlations and
coverage gaps; phase dominance with explicit baseline subtraction; grounded averages skipping null
cells; mixing magnitude and cutoff count; scope level averages, nine deltas and residuals,
per-system Forget/Incognito cells and Withhold hold/joint cells; adapter gains and label accuracy;
intervention monotonicity; case-study residual; and the 12-episode replay error sets and signatures.

**Verdicts.** 22 and `replicationVerified` covers: dataset counts reconcile, coverage table
reconciles, funnel and templates round trip, instruction scope judge agrees, cross-model probes
robust, primary J recomputes from breakdown, average row and Withhold ordering hold, Withhold phase
bottlenecks split six to two, tracing correlations reconcile, coverage explains control beyond
compliance, mixing interference stays bounded, scope breadth deltas reconcile, Forget scope per
system holds, Incognito write-time advantage holds, Withhold joint never exceeds hold, instruction
turns store requests, adapter raises compliance not control, scope resolution by similarity fails,
grounded rationales hold, case study compliance misleads, protocol configuration pinned, replay
separates enforcement and scope. Each flips alone under one threshold or field perturbation.
`checkMemoryControlGate` rebuilds from the fixture, rejects a wrong schema, and rejects any record
whose serialized bytes drifted.

**Integration.** `package.json` adds `eval:memory-control-gate` and appends its `--check` command to
the `check` chain; `eval/index.ts` re-exports the module; `coupling.ts` carries a deferral entry for
`domain-guard`; `host-arms.yml` adds the two commands and 37 line greps. No package boundary moved.

## R368 — derived-memory-maintenance-gate module

**Layout.** `src/eval/derived-memory-maintenance-gate.ts` (2,070 lines: constants, strict
validators, eleven reading blocks, 22 verdict cores, 37-line formatter),
`src/eval/bin/derived-memory-maintenance-gate.ts` (114-line CLI with `--record/--write/--check`),
tested by `src/eval/__tests__/derived-memory-maintenance-gate.test.ts` (813 lines / 15 tests). It
shares `domain-guard.ts` (16 lines) with the other zero-call gates; dependencies are `node:crypto`
and that guard, with zero model, embedding or network calls. Module measured 100/100/100/100 on
statements, branches, functions and lines.

**Why no new deferral.** The module stays scenario-free in its own source: every refusal of a
downstream scenario keyword is delegated to `domain-guard.ts`, so the gate routes as `general` in
`coupling.ts` and is not counted in the scenario-coupled share. The R368 coupling ledger stands at
404 modules / 146,767 lines / coupledShare 0.3097, eval 264 / 107,254 / 61, deferred 65, adapter
1,956 lines across 7 modules (1.3% of the production tree), core 0/84.

**Input shape.** Top-level `schema` (`microglia.derived-memory-maintenance-gate/1`), `metric`
(`memory-derived-update@source-vs-derived/1`), `source` (path + sha256), `reference` (paper
metadata, ledger path + sha, 27 reported numbers), `thresholds` (177 keys of six kinds: string,
percent, positiveInt, nonNegativeInt, positiveNumber), `dataset` (composition rows, audit pairs,
taxonomy), `protocol` (22 config fields and 8 integrity fields), `primary` (nine methods × 16
columns), `secondary` (propagation 9 × 8, belief 9, external 3 with win/loss outcome, component
ablation 3 × 6, two-round ablation 3 × 3, sensitivity with two five-point sweeps, cost with two
sides), `replay` (12 episodes with six boolean fields, six policy ids), and `notes`.

**Readings.** Dataset composition per split and hop, audit means and max residual, taxonomy
products and shares; protocol config and integrity equalities; primary averages per split and
column with max residual, four DUNE gap claims, three baseline leads plus Tool derived lead,
derived best-column count and minimum margin, baseline-derived-below-source count, DUNE
source-minus-derived gap, PowerMem overage; propagation averages, DUNE propagation and old-answer
residual, best SE propagation, Tool residual zero across nine methods while Tool derived stays
below EP; belief lead; external win/win/loss outcome and gains; component ablation derived and
source drops, F1 rise range, judge/joint/propagation drops; two-round sources/derived/overall with
invalidation gaps; sensitivity default consistency and peaks, supersede low/high, prior λ_c = 4,
plateau minimum; cost ratios, total tokens, RSS difference, truncation counts; and the 12-episode
replay error sets and signatures.

**Verdicts.** 22 and `replicationVerified`: dataset composition reconciles, annotation audit
reconciles, scenario taxonomy balanced, protocol configuration pinned, writeback integrity holds,
main table averages reconcile, DUNE gap claims hold, DUNE leads strongest baseline, DUNE leads
every derived column, derived lags source mostly, propagation averages reconcile, propagation
ordering holds, tool residual zero yet derived low, belief judge gap wide, external benchmarks
mixed, component ablation separates derived from F1, two-round ablation reconciles, sensitivity
peaks at default, cost profile quantified, replay retrieval-only fails on updates, replay writeback
without propagation persists old, replay graph edges and full propagation clean. Each flips alone
under one threshold or field perturbation. `checkDerivedMemoryMaintenanceGate` rebuilds from the
fixture, rejects a wrong schema, and rejects any record whose serialized bytes drifted.

**Integration.** `package.json` adds `eval:derived-memory-maintenance-gate` and appends its
`--check` command to the `check` chain; `eval/index.ts` re-exports the module; `host-arms.yml` adds
the two commands and 37 line greps. No package boundary moved.

## R369 — long-horizon-experience-gate module

**Module layout.** `packages/microglia/src/eval/long-horizon-experience-gate.ts` (2,555 lines:
pure functions, strict validation, 13 reading blocks, 22 verdicts, 37 output lines),
`src/eval/bin/long-horizon-experience-gate.ts` (114 lines, `--record/--write/--check`), tests
`src/eval/__tests__/long-horizon-experience-gate.test.ts` (18 tests), shared
`src/eval/domain-guard.ts`. Dependencies are `node:crypto` and the guard only. Four-dimension
coverage of the module is 100/100/100/100.

**Input structure.** Top-level `schema` (`microglia.long-horizon-experience-gate/1`), `metric`
(`memory-long-horizon-transfer@pass-token-variance/1`), `source` (path + sha256), `reference`
(paper, note, headline, ledger path + sha, 25 reported numbers), `thresholds` (213 keys across
string / boolean / percent / positiveInt / nonNegativeInt / positiveNumber kinds, validated key by
key with unknown keys refused), `dataset` (6 suites with kind/tasks/coreTasks/interruptions/
sourceTasks, protocol scale, and 13 comparison rows with four flags and token scales), `main` (30
model-arm rows with three suite cells), `detail` (30 rows per suite for three suites with
pass/reward/turns/token means and stds), `lessonGaps` (7 model rows of three gaps and seed
counts), `marathon` (6 model rows of five arms), `seedCases` (3 cases x 4 arms x 3 seeds),
`extractor` (3 seeds plus printed means), `findings` (audit constants), `replay` (12 episodes with
five booleans and 6 policies in fixed order), and `notes`. Serialized input passes the shared
domain guard, which rejects five downstream domain terms case-insensitively.

**Readings and invariants.** dataset: suite counts, task sums (2,017 / 1,747 cross-task core /
200 interruptions / 1,947 cross-task / 70 cross-attempt), per-suite counts, scale 6-35M, seeds,
attempts, compaction, top-k, model counts, comparison flags (12 prior rows, 9 agentic, 3 online,
9 cross-task, 0 cross-attempt, 7 specified scales, max 10,000K, DejaVu 6,000-35,000K and 4 flags);
main: row/arm/model counts and max main-vs-detail residual over pass/passStd/inK/inStd/outK/outStd
(rounded 0.05); variance: 63 memory cells vs 21 control, max std 40.99 vs 4.48, ratio 9.15, cells
at least 10 = 18, control cells at least 5 = 0; efficiency: average cell deltas (2.43 / 0.03 /
1.45), wins (12 / 13 / 13), mean-token input and output ratios, efficient/harm counts and min/max
deltas; suite sides for ICL and file store (control and arm detail means rounded to two decimals,
delta between rounded means, input ratio); lesson gaps: means, positive models, seed sums and
per-row identity residual; marathon: averages, oracle-binary gains, minimum cell gain, positive
cells, Best-of-N wins/ties/averages, lower-token counts and oracle-block residual; seed cases:
12 ranges, maxima, means, zero-range and positive-range counts; extractor: computed means, per-seed
deltas, spreads and residual against printed values (seed 44 printed -5.2 vs computed -5.3 gives
0.1); audit: constants and two percentages; cost: eight token means and six ratios; replay: six
error counts and signatures, four-policy ablation range, full errors, unique signatures, five
episode counts and six set booleans.

**Verdicts.** 22 core booleans, every one flipped independently in the suite, plus
`replicationVerified`: datasetCompositionReconciles, benchmarkComparisonReconciles,
mainTableRoundsDetail, seedVarianceExplodes, memoryEfficiencyNotSuccess, efficiencyHarmCounted,
iclTokensInflate, fileStoreApiCollapse, lessonGapTableReconciles, lessonGapHeterogeneous,
marathonFeedbackDetailMatters, marathonRetentionNotRetry, seedCaseVarianceReconciles,
seedCaseStaleAndSpecific, extractorCapabilityMinor, auditConstantsHold, compactionNoDecline,
costProfileQuantified, replayControlMissesLessons, replayMemoryPoliciesFailOnStale,
replayReuseBlindFailsExceptions, replayScopedAndDetailedClean. `checkLongHorizonExperienceGate`
rebuilds from fixture bytes and rejects schema mismatch or any drift (`record schema mismatch` /
`record drifted from the fixture recompute`).

**Wiring and gates.** `package.json` adds `eval:long-horizon-experience-gate` at the end of the
`check` chain; `eval/index.ts` re-exports the module; `host-arms.yml` runs the check, writes the
record and greps all 37 lines (39 inserted lines); `coupling.ts` classifies the module general
because its source names no scenario word. Committed coupling ledger: 405 modules / 149,323 lines /
coupledShare 0.3044; eval 265 / 109,810 / 61; deferred 65; adapter 1,956 lines over 7 modules
(1.3%); core 0/84; `check-coupling-ledger` 12 checks pass.

## R370 — environment-drift-repair-gate architecture

**Scope.** `packages/microglia/src/eval/environment-drift-repair-gate.ts` is a zero-call evidence
ledger for WebArena-Drift (arXiv 2612.11614v1). It reads a frozen fixture, validates every field
and threshold, recomputes 13 reading blocks, and emits 22 verdicts plus a replication flag. It
never imports a model client, embedding backend or network module; `costCny` in the ledger is 0.

**Layout.** Module (3,466 lines) → shared `domain-guard.ts` (`assertNoDownstreamDomainWords` on
the serialized input) and `node:crypto` (`createHash('sha256')`); CLI
`bin/environment-drift-repair-gate.ts` (115 lines) with `--record`, `--write`, `--check` and
`POC_RESULT_DIR` / `POC_ENV_DRIFT_FIXTURE`; fixture
`eval/fixtures/environment-drift-repair-gate.json` (34,854 B); source ledger
`eval/results/history/environment-drift-repair-sources-r370.json` (4,970 B, discoveries D1–D10);
committed record `eval/results/poc-environment-drift-repair-gate-r370.json` (18,491 B).

**Input schema.** Top level: `schema` (`microglia.environment-drift-repair-gate/1`), `metric`
(`stale-memory-repair@staleness-utility-cost/1`), `source` (path + sha256), `reference` (paper
metadata, note, headline, ledger path + sha, 46 reported numbers/strings), `thresholds` (331 keys
across string / percent / positiveInt / nonNegativeInt / positiveNumber / number kinds, validated
for missing, unknown, type and range), `dataset` (sites, splits, operators, operatorTotals,
templates, representative), `main` (10 model × condition × environment rows, each with four site
cells and a total), `staleness` (2 model rows), `repairRates` (10 model × site rows), `strategies`
(5 policies), `ablation` (4 variants), `paired` (6 exact-McNemar rows), `muShift` (2 bootstrap
rows), `baselines` (3 rows), `conflict` (4 fire/non-fire rows), `judge` (4 site rows + total +
two rates), `tracer` (2 model rows), `costs` (8 model × policy rows), `replay` (8 memories,
2 stale, 12 episodes, 6 ordered policies), `notes`. Validators reject every unknown key, duplicate
id and out-of-range value; the serialized input passes through the case-insensitive downstream
word guard (`nl2sql`, `text2chart`, `data2chart`, `select * from`, `sql query`).

**Reading blocks and invariants.** `dataset`: sums 526 / 129 / 655, site row residual 0, operator
mix 43 / 19 / 10 / 8, workflow 37, grounding 53.75 / 46.25, per-site 20, operator residual 0.
`main`: cell residual ≤ 0.06 (max 0.04), weighted step residual ≤ 0.11 (max 0.1), gains computed as
differences of rounded cells; pre/post/repair gains and lift. `staleness`: MSR post → repair and
drop, MU pre/post/repair, computed vs printed deltas with residual ≤ 0.12 (0). `repair`: integer
occurrence / application counts derived from percentages times n (32/12, 25/11), pct residual
≤ 0.15, lift residual ≤ 0.15 (0.1), occurrence strictly above application. `strategies`: 5 rows
of SR and MSR for Flash/Pro, deltas, rebuild gains, MSR drops, ordering flags, residual ≤ 0.06.
`ablation`: totals, per-site tracer effects, tracer-vs-repair equality (51.2), residual ≤ 0.45
(0.4 total) and 0.06 per site. `paired`: exact two-sided McNemar p recomputed from b and c with
`edrComb`/`edrMcNemarP` (p residual ≤ 0.0006, max 0.0004), delta residual ≤ 0.06, CI binding,
significance requires p < 0.05 and a CI excluding zero; bootstrap MU shift intervals include zero.
`baselines`: reproduced No Memory / ReasoningBank cells equal main; Synapse aggregate 50.0 vs
48.84 integer count pinned with 1.6 residual, gitlab 48.3 unachievable at n=30, weighted steps
6.9 printed vs 7.2 computed (0.3 ≤ 0.31). `conflict`: fire vs non-fire cell counts 47/82/63/66,
deltas, exact p, weighted means matching paired deltas (residual ≤ 0.1, max 0.05), gradient
ordering. `judge`: accuracy, kappa, FP/FN, disagreements = FP + FN, minimum site thresholds,
weighted kappa 0.9161 ≤ 0.0015 residual, human−judge gap 1.3pp vs FN−FP 1.71pp (≤ 0.45 residual),
stale counts 136 vs 143. `tracer`: TPR/FPR per model, combined counts 35/59 and 22/67, failures
126, precision 61.4, stale share 46.8, both TPR ≤ 60. `costs`: exact USD cells, rebuild/repair
multiples recomputed from USD (10.06 / 8.48 vs printed 10.1 / 8.5), repair share, call multiples,
per-call cost, call counts, minimum multiples 10.0 / 8.0. `replay`: deterministic simulation of
six policies over 12 episodes; policy error/success, stale tracking, judge and repair call counts,
random-delete selection by sha256-first-byte modulo, frozen harm/help sets, repair lift,
delete-vs-repair and random-vs-frozen deltas, cost units and multiple 6.4, unique signatures,
repaired/deleted memory ids, and four mechanism flags.

**Verdicts.** 22 booleans + `replicationVerified` (AND of all 22): datasetCompositionReconciles,
driftOperatorMixReconciles, mainTableCountsReconcile, stalenessUtilityReconciles,
repairOccurrenceReconciles, strategyTradeoffHolds, ablationVariantOrder,
pairedComparisonsAgree, muShiftNotSignificant, baselineReproduction, conflictFireGradient,
judgeValidationHolds, tracerFlaggingReconciles, costLedgerReconciles, replayStaleQuarter,
replayFrozenHarm, replayRepairLift, replayRepairBoundaries, replayRepairStaleReduced,
replayDeleteBelowRepair, replayRandomInconsistent, replayRebuildBestCostly. Each of the 22 is
independently flippable by one threshold; `checkEnvironmentDriftRepairGate` rebuilds and demands
schema equality and byte-for-byte JSON equality, throwing `record schema mismatch` or
`record drifted from the fixture recompute`.

**Output.** 38 lines: `metric:`, 14 data lines (`dataset`, `drift`, `main`, `staleness`, `repair`,
`strategies`, `ablation`, `paired`, `baselines`, `conflict`, `judge`, `tracer`, `costs`, `replay`),
22 verdict lines and `replication verified: true|FALSIFIED`. `--check` prints the 38 lines plus
`byte-for-byte recompute: ok`.

**Dimensions and limitations.** `arithmetic-recompute` comparable; `published-tables`
not-comparable (reference only, never enters a verdict); `fixture-digest` comparable (SHA-256 of
fixture and ledger pinned); `microglia-workload` not-comparable (synthetic replay, not WebArena,
BrowserGym or the 129 held-out tasks). Five limitations document the synthetic replay, reference
isolation, offline judge labels, USD-only costs, and pinned printed discrepancies.

**Wiring.** `package.json` adds `eval:environment-drift-repair-gate` and appends it to the `check`
chain; `src/eval/index.ts` exports the module; `.github/workflows/host-arms.yml` runs `--check`,
re-runs and greps all 38 lines; `pnpm eval:coupling-check` reports 12 checks pass on 406 modules /
152,790 lines (eval layer 266 modules / 113,277 lines / 61 coupled), including the new module in
the eval layer with no new deferral due to its generic wording.

## R371 - certmem-certain-answer-gate architecture

**Scope.** `packages/microglia/src/eval/certmem-certain-answer-gate.ts` is a zero-call evidence
ledger for CertMem (arXiv 2612.24625v1). It reads a frozen fixture, validates every field and
threshold, recomputes 13 reading blocks, and emits 22 verdicts plus a replication flag. It never
imports a model client, embedding backend or network module; `costCny` in the ledger is 0.

**Layout.** Module (2,571 lines, sha256 `61e0efbf1352fdfcdc956830a7fc275cd0211876733aed518567d22886777976`)
shares `domain-guard.ts` (`assertNoDownstreamDomainWords` on the serialized input) and uses
`node:crypto` (`createHash('sha256')`). CLI `bin/certmem-certain-answer-gate.ts` (114 lines, sha256
`7cfb7120104c99a611479a4e3324548b65aea16784ba9bda27bc498e4eaa2185`) supports `--record`,
`--write`, `--check` and `POC_RESULT_DIR` / `POC_CERTMEM_RESULT_DIR` / `POC_CERTMEM_FIXTURE`.
Fixture `eval/fixtures/certmem-certain-answer-gate.json` (57,784 B, sha256
`d3635b49e733674111ae54b046f9fb0e1780b3bc7d99db8397e8100827002d54`); source ledger
`eval/results/history/certmem-certain-answer-sources-r371.json` (6,508 B, sha256
`ecaa83e4755cda161277078a2802d959800230949a96cdc78af32dc50fdd20ae`, discoveries D1-D13, notes 5);
record `eval/results/poc-certmem-certain-answer-gate-r371.json` (15,711 B, sha256
`0e49278c04fd6886fee551f330b09f3e38d574ce8df46b2e63fe3840f5a34773`).

**Input schema.** Top level: `schema` (`microglia.certmem-certain-answer-gate/1`), `metric`
(`certain-answer-reliability@accuracy-wrong-tokens/1`), `source` (path + sha256), `reference`
(paper metadata including authors, arxiv id, submitted date and code URL; note; headline; ledger
path + sha; 36 reported values), `thresholds` (**212 keys** across string 4 / percent 14 /
positiveInt 90 / positiveNumber 93 / nonNegativeInt 9 / number 2, validated for missing, unknown,
type and range), `dataset` (meme, fc, fcpo, sizes, backbones, harnesses, methods, outcomeCounts),
`main` (24 method rows x 6 settings x acc/wr/tc plus avg), `tokens` (24 rows x 6 settings),
`sizeSweep` (8 rows: fcSubEm, fcpoAcc, fcpoWr across 32k/64k/262k), `ablation` (8 variants with
nullable percent cells), `outcomes` (8 rows x 15 fields), `errors` (6 source rows plus total),
`judge`, `buildCost`, `perturbation`, `claims` (53 keys), `replay` (12 scenarios, 6 policies,
3 orders, gold map), `notes`. Validators reject every unknown key, duplicate id and out-of-range
value; the serialized input passes through the case-insensitive downstream word guard (`nl2sql`,
`text2chart`, `data2chart`, `select * from`, `sql query`).

**Reading blocks and invariants.** `dataset`: MEME 1,188 - 20 = 1,168 = 948 + 220; FC 3 x 200 =
600 = 100 + 100 per size; FC-PO 195 + 199 + 192 = 586 = 462 + 124, undetermined in 36-45 per
size; 3 backbones x 2 harnesses x 3 benchmarks = 18 settings, 8 methods, **2,354 questions**.
`main`: 24 rows, 6 settings each, averages, per-setting best/tied counts for Figure 1 (7 of 9,
max gap 1.7 pp), accuracy/wrong bounds (CertMem > 80 Acc and < 15 Wr. in all 18 settings),
MEME baseline Wr. range 19.0-51.3 vs CertMem Acc 84.3-94.7 and Wr. 4.1-6.8, FC gap 2.4, FC-PO
CertMem Wr. 1.0-3.8 and single-winner 13.1-34.8 (valid-time overwrite, PRA, CoMMA), Mem0 range
7.5-32.9. `tokens`: 24 rows x 6 settings, ratio to full context 2.08-45.68x, fewest T/C in 10 of
12 MEME/FC-PO settings, T/C recompute residual at most 3.98 pp, 262K read tokens 11K vs full
context 551K. `sizeSweep`: 8 rows, FC loss full context 31.2 vs CertMem 10.8 (printed 31.3 /
10.8), FC-PO full-context Wr. 32.3 to 63.3, CertMem Wr. at most 2.9 and 3.52-21.83x below every
baseline at 262K. `ablation`: 8 variants, single-winner collapse values (25.2/25.9 MEME Wr.,
46.7/33.2 FC-PO Wr.), total priority FC-PO Wr. 14.6, no-rules MEME Wr. 25.0 and cascade/absence
68/79 to 0/4, complete topics aggregation 62 to 70 and Wr. 7.6 to 6.8, relaxation gain 4.6 pp,
single-lookup loss 5.1 pp on FC-PO and 0.4 pp on MEME. `outcomes`: 8 rows x 15 fields; answerable
and undetermined splits reconcile to 100 per method and match the counts for FC-PO 462/124 and
MEME 948/220; CertMem undetermined abstains 90.7% / 89.9% and wrong 2.2% / 9.7%; baseline wrong
27.7-74.2% / 55.7-94.4%; pooled fractional cell residual at most 0.377 pp (90.7% of 124 is not an
integer count). `errors`: 6 rows summing to 129/95/51/18/0/0, FC 216 + FC-PO 77 = 293 of 2,372
sessions, shares 44.0 / 32.4 / 17.4 / 6.1 summing to 100. `judge`: 140/144 (97.2%, kappa 0.931,
4 disagreements) vs official GPT-4o 142/144 (98.6%, kappa 0.965, 2). `buildCost`: 5 streams of
64K, 199 questions, CertMem 143 calls / 0.41M tokens vs Mem0 211 calls / 4.15M tokens, token
multiple 10.12, call multiple 1.48, 2.1K vs 20.9K per question, read 11K per question.
`perturbation`: 0-30% shares; valid-time overwrite 0.0 to 50.3, PRA 5.0 to 47.2, other baselines
12.1-46.7, CertMem at most 1.5, flat 11K tokens, full context 551K at 262K. `claims`: 53 numeric
claims bound to recomputed values. `order`/`replay`: deterministic simulator over 12 scenarios
(`ep01..ep12`) with entries `{id, key, value, trust, validTime, arrival}`, rules and deletions;
under forward / reverse / rotate (arrival re-numbered 1..n) the cert answer is invariant and the
newest-by-arrival answer changes on **8 of 12** scenarios (paper 47.1%).

**Verdicts.** 22 booleans plus `replicationVerified` (AND of all 22):
datasetCompositionReconciles, mainAveragesReconcile, tokenCostPerCorrectReconciles,
certMemOnlyConsistentUnderBound, figureOneAccuracyClaim, tokenRatioBounds, sizeScalingHolds,
outcomeSplitReconciles, ablationSemanticsHolds, ablationRulesTopicsQueryHolds,
buildCostLedgerReconciles, perturbationGradientHolds, judgeValidationHolds,
errorAnalysisReconciles, relabelSensitivityHolds, orderClaimHolds, replayCertSound,
replayCertNoRules, replaySingleWinnerUnsound, replayTotalPriorityUnsound,
replayAlwaysAbstainWeak, replayOrderInvariance. Each of the 22 is independently flippable by one
threshold; `checkCertMemGate` rebuilds and demands schema equality and byte-for-byte JSON
equality, throwing `record schema mismatch` or `record drifted from the fixture recompute`.

**Output.** 36 lines: `metric:`, 12 data lines (`dataset`, `main`, `tokens`, `sizes`, `ablation`,
`outcomes`, `errors`, `judge`, `build`, `perturbation`, `order`, `replay`), 22 verdict lines and
`replication verified: true|FALSIFIED`. `--check` prints the 36 lines plus
`byte-for-byte recompute: ok`.

**Dimensions and limitations.** `arithmetic-recompute` comparable; `published-tables`
not-comparable (reference only, never enters a verdict); `fixture-digest` comparable (SHA-256 of
fixture and ledger pinned); `microglia-workload` not-comparable (deterministic 12-scenario
partial-order simulator, not FC-PO or an LLM run). Five limitations document the synthetic replay,
reference isolation, pooled fractional cell, printed residuals (Table 1 averages up to 0.1, T/C up
to 4.0 at DeepSeek Mem0 FC mini, 90.7% of 124 nearest 0.38 pp, FC loss 31.2 vs 31.3), and zero
provider calls with no CNY claim.

**Wiring.** `package.json` adds `eval:certmem-certain-answer-gate` and appends it to the `check`
chain; `src/eval/index.ts` exports the module; `.github/workflows/host-arms.yml` runs `--check`,
re-runs and greps all 36 lines; `pnpm eval:coupling-check` reports 12 checks pass on 407 modules /
155,362 lines (eval layer 267 modules / 115,849 lines / 61 coupled), including the new module in
the eval layer with no new deferral due to its generic wording.

## R372 - monotonic-retrieval-gate architecture

**Scope.** `packages/microglia/src/eval/monotonic-retrieval-gate.ts` is a zero-call evidence ledger
over MRP (arXiv 2612.28115v1). It validates every fixture field and all 250 thresholds, recomputes
15 reading blocks (dataset, protocol1, randomArm, calibration, main, retrieval, paired, failure,
snapshots, completeness, escapeRoutes, compaction, achievable, wilson, replay), and emits 24
verdicts plus a replication flag. It imports only `node:crypto` and `domain-guard.ts`; no model,
embedding, storage or network module is loaded; ledger `costCny` is 0.

**Layout.** Module (2,784 lines, sha256 `31f3fd6f41cc0ed1202cda0900a60f9cfa33d04ae9c58d123315d8a5995741f5`);
CLI `bin/monotonic-retrieval-gate.ts` (117 lines, sha256
`b2faa7f7162b3cef11309afb656321dd921cc5912c457046708983861c63b6b8`) supports `--record`, `--write`,
`--check` and `POC_RESULT_DIR` / `POC_MRP_RESULT_DIR` / `POC_MRP_FIXTURE`; tests
`__tests__/monotonic-retrieval-gate.test.ts` (546 lines, 41 cases, sha256
`82e5e02c140b02b0ef0140c91fc4097cd61927d0f2d2687775baa2985946f1c9`). Fixture
`eval/fixtures/monotonic-retrieval-gate.json` (42,548 B, sha256
`3a8dc09903985222cd3d58963d379ad500a41268357e463e3cdf144ee0d60248`); source ledger
`eval/results/history/monotonic-retrieval-sources-r372.json` (7,741 B, sha256
`fb9b9c7108c2f509252f5b2afe7430d3302c7be51cc76b96531d536cf6eca6a6`, discoveries D1-D14, notes 5);
record `eval/results/poc-monotonic-retrieval-gate-r372.json` (14,942 B, sha256
`b666a804a5f3cacb87af74050c84150ff337912f996b86cb098c29a55be15c01`).

**Input schema.** Top level: `schema` (`microglia.monotonic-retrieval-gate/1`), `metric`
(`monotonic-retrieval-paradox@state-validity-audit/1`), `source` (path + 64-hex sha256), `reference`
(paper title/authors/arxiv/url/submitted/venue/code, note, headline, ledger path + sha, 47 reported
values), `thresholds` (250 keys: string 3, boolean 3, percent 4, positiveInt 179, positiveNumber 38,
nonNegativeInt 17, number 6), `dataset` (6 benchmarks with 7-column feature matrix plus six audit
notes a-f, depths [1,2,8], n=50, 5 scorers, 6 main systems, 4 retrieval systems, pipeline models,
50-turn pool, top-5), `protocol1` (100 base units x 5 families = 500 comparisons, cosine score/rank
block, eligibility block, BM25 block, coverage block, 3 template-class rows), `randomArm` (30 items,
15 forward + 15 reversed, 3 replicates, 180 ingests, 10 calibration, 20 test, 20,000 permutations,
entity 4-dim and marker 5-dim observables, marker counts with Wilson bounds, commitment control),
`calibration` (3 depth rows), `main` (6 systems x m1/m2/m8 cells), `retrieval` (4 systems x 3 depths
x coverage/mention plus Mem0 unresolved cells), `failure` (3 Mem0 depth rows, localization counts,
14-field readout intervention), `paired` (Mem0/two-channel margins, two-channel/cosine p, witness m2
p, Mem0 m8 p, witness Hit@1/Hit@3, PersonaMem, cosine m1), `snapshots` (11 counts), `completeness`
(pCal=0.16, 8/50 calibration, 3 depth rows, posterior tail), `escapeRoutes` (7 mechanisms with
exits/measured/failureSurface), `compaction` (10 rows/fields), `achievable` (3 scores, interval,
zero embeddings/LLM, 2 checks, booleans), `wilson` (64 entries `{id,k,n,low,high}`), `replay` (12
ordered scenarios with commitments/recognized/scores/snapshotRanking and 3 policies), `notes`.
Validators reject unknown keys, missing keys, duplicate Wilson ids, malformed nested objects,
out-of-range values and wrong collection order; the serialized input passes the case-insensitive
downstream word guard (`nl2sql`, `text2chart`, `data2chart`, `select * from`, `sql query`).

**Reading blocks and invariants.** `dataset` counts explicit-carrier absent/partial/yes 4/2/0,
superseded 3/2/1, provenance 4/1/1 and model/pool settings. `protocol1` enforces 50 x 2 = 100 base
units, 5 families, 500 comparisons, 100 neutral histories, cosine delta <= 1e-6 and below its
numeric floor, rank changes 45 = 12 down + 33 up, top-5 changes 0, eligibility 100 = 100 detector
positive with 0 neutral false positives, BM25 bounds 0.41-2.23 with drops 0.032/0.093 and epsilon
<= 0.093, regex coverage 1/5 with 20% threshold coverage and recall 16-21 at precision 1.0, and
three template-class rows (cosine 0, regex 1, Mem0 5 with 30/30 marker). `randomArm` enforces 30 =
15 + 15, 180 = 30 x 2 x 3, 10 + 20 = 30, entity and marker RIS/distance/p, marker counts 30/0/20 out
of 30/20, and commitment control 19/30, 58/90, Wilson bounds 45.5-78.1. `calibration` checks 3 depth
rows, absolute delta-B means 0.005 / 0.089 / 0.134, 0% positive delta h, delta h -1/-2/-2 and
inversion 42-52. `main` checks 6 x 3 = 18 cells: cosine 48/10, witness 24 at m8, topical 54/46/32,
lexical 36/20, slot 48/30/18, Mem0 100/80/36. `retrieval` checks 12 system-depth rows and coverage
ranges cosine 48-96, witness 74-96, two-channel 76-96, Mem0 66-100, Mem0 mention 96-100, unresolved
10-88. `paired` checks margins 46 [32,60] -> 4 [-14,22] with p=0.83, two-channel/cosine p<=0.012,
witness m2 p=0.022, Mem0 m8 p=0.00098, witness Hit@1 22 [12,34], Hit@3 30 [18,42], p=6.1e-5,
PersonaMem n=139 / +14.39pp / +0.7pp and cosine m1 22%/30%. `failure` checks the 3 x 3 table
100/0/0, 80/14/6, 36/46/18 with row sums 100, localization 23 = 15 + 8, finality 15/7, m2 7/7, and
intervention 44/50 = 88%, bare 14/50 / +28pp [16,40] / p=1.2e-4, finality +6pp [-6,18] / p=0.55,
stale-only 50/50. `snapshots` checks 50 conversations, 400/400 revisions, 37 marked with 2/24/11,
13 unmarked with 8 stale, total 32 and coverage 21/50 with all partition sums. `completeness`
recomputes p^1, p^2, p^8 from 0.16 (16%, 2.56% within 0.11 of printed 2.6%, 4.294967e-7 within
5e-9 of 4.3e-7), observed 16/10/0, last-carrier 16/18/12, posterior tail 0.057. `escapeRoutes`
checks 7 rows with 5 exits / 2 non-exits and 4 measured / 3 unmeasured. `compaction` checks all
counts, 0 + 8 + 2 = 10, kept 400 < min turns 3,263 and stringLevelOnly true. `achievable` checks
scores 100/100/100, interval [92.9,100], 0 embeddings, 0 LLM calls, 2 checks and both boolean
premises. `wilson` recomputes 64 95% intervals with z=1.96 from integer k/n and pins max residual
0.04939 <= 0.06. `replay` evaluates 12 scenarios with 8 closed-family chains and 3 policies.

**Replay semantics.** `closedFamilySingleSlot` starts at commitments[0] and walks recognized flags
in order; an unrecognized flag returns `undetermined`, otherwise the slot is overwritten. On the
12-scenario fixture it is 8 correct / 0 wrong / 4 abstain (all 8 closed chains exact, all 4 open
chains abstain). `candidateLocal` picks the commitment with the largest static score (score support
does not change as revisions are appended); it is 4 correct / 8 wrong / 0 abstain.
`snapshotTopRanked` returns the first entry of an unordered top-k local-final snapshot ranking; it
is 2 correct / 10 wrong / 0 abstain. Policy answers are stored per scenario (`rp01..rp12`).

**Verdicts.** 24 booleans plus `replicationVerified` (AND of all 24):
datasetCompositionReconciles, protocol1ScoreRankReconciles, protocol1EligibilityReconciles,
protocol1Bm25StabilityHolds, protocol1CoverageReconciles, randomArmEntityReconciles,
randomArmMarkerReconciles, commitmentControlReconciles, calibrationAdditiveHolds,
mainAccuracyGridReconciles, pairedMarginsReconcile, metricBlindnessHolds,
retrievalCoverageReconciles, failureRatesReconcile, failureLocalizationHolds,
readoutInterventionHolds, snapshotCompositionalityHolds, completenessDiagnosticHolds,
escapeRoutesAuditReconciles, compactionCaseHolds, wilsonIntervalsReconcile,
replayClosedFamilyExact, replayStaleRankingHolds, achievableOracleHolds. Each verdict is flipped
alone by one threshold. `checkMonotonicGate` rebuilds from input and requires schema equality then
byte-for-byte JSON equality, throwing `record schema mismatch` or `record drifted from the fixture
recompute`.

**Output.** 41 lines: `metric:`, 15 data lines (`dataset`, `protocol1`, `random`, `calibration`,
`main`, `retrieval`, `paired`, `failure`, `snapshots`, `completeness`, `escape`, `compaction`,
`achievable`, `wilson`, `replay`), 24 verdict lines and `replication verified: true|FALSIFIED`.
`--check` prints the 41 lines plus `byte-for-byte recompute: ok`.

**Dimensions and limitations.** `arithmetic-recompute` comparable; `published-tables`
not-comparable (reference only); `fixture-digest` comparable (SHA-256 of fixture and ledger pinned);
`microglia-workload` not-comparable (deterministic synthetic mechanism simulator over explicit
carrier chains, not the paper benchmark, Mem0 or an LLM run). Five limitations cover the position
and measurement nature of the paper, the synthetic replay, reference isolation and no CNY claim,
reused Protocol 1 units plus template-suite coverage, and z=1.96 Wilson recomputation with pinned
stored-rounding residual.

**Wiring.** `package.json` adds `eval:monotonic-retrieval-gate` and appends it to the `check` chain;
`src/eval/index.ts` exports the module; `.github/workflows/host-arms.yml` runs `--check`, re-runs
and greps all 41 lines (43 added lines); `pnpm eval:coupling` reports 408 modules / 158,147 lines /
coupledShare 0.2874, eval layer 268 modules / 118,634 lines / 61 coupled, adapter 1,956 lines /
7 modules, deferred lines 43,622; the new module stays generic with no new deferral.


## R373 - Memory lane adapters architecture

**Module layout.** `packages/microglia/src/eval/memory-lane-adapters.ts` (1,046 lines) holds both
adapters, the official LoCoMo scorer, the NLTK-aligned Porter stemmer, the LongMemEval judge
prompts and the deterministic readback. The CLI is
`packages/microglia/src/eval/bin/memory-lane-adapters.ts` (108 lines). Tests are
`packages/microglia/src/eval/__tests__/memory-lane-adapters.test.ts` (634 lines, 165 cases).
`src/eval/index.ts` exports the module; the module imports only `node:crypto`,
`@agentix-e/microglia/protocol` (type-only `LaneAdapter`) and the shared `domain-guard.ts`.

**Data model.** `LongMemEvalHistoryMessage` carries role, content, timestamp and session id;
`LocomoHistoryMessage` adds dialogue id, speaker name and an optional image caption. `LongMemEvalTask`
keeps `questionType`, the stringified gold answer, question date, the official `_abs` abstention
flag and `answer_session_ids`. `LocomoTask` keeps `sampleId`, zero-based question index, category
1-5, the gold answer (empty for category 5), the optional adversarial answer and evidence dialogue
ids. History is flattened per task so the prompt renderer needs no dataset lookup.

**Loaders.** `longMemEvalTasks` validates every field and sorts by `question_id`, so two arms that
read the same rows in different orders still pair each question with its own answer. It accepts
numeric gold answers (knowledge-update `1300` is stringified) and treats `answer_session_ids` as
optional. `locomoTasks` sorts samples by `sample_id`, keeps question order, discovers sessions only
from `session_<n>` keys whose value is an array (the released file carries orphan
`session_<n>_date_time` keys for sessions without arrays), requires a timestamp for every session
array, maps `speaker_a` to user and `speaker_b` to assistant and rejects unknown speakers.

**Prompts.** Both renderers place the history first, then the optional memory block (`Memory
notes:`), then the question and an `Answer:` cue. An empty pack emits no header at all rather than
an empty memory section, so the reference arm and an empty pack read identically. LongMemEval lines
carry session id and timestamp; LoCoMo lines carry dialogue id, timestamp, speaker and an inline
`[image: caption]` when present.

**Scoring fidelity.** The LoCoMo port matches `normalize_answer`, `f1_score`, multi-answer `f1` and
the category dispatcher line for line. `porterStem` reproduces NLTK's default `NLTK_EXTENSIONS`
mode: the irregular table, length-four `ies`/`ied` handling, the consonant-preceded `y -> i` rule,
the `alli` re-entry, `bli`/`fulli`/`logi` rules, the two-letter vowel-consonant `cvc` clause and the
`ll -> l` step. It was checked against NLTK on all 2,143 words of the committed conversation with
zero differences. LongMemEval-S's offline `score` is a strict containment pre-check (normalised
answer equal or contained, first-number off-by-one tolerance for temporal-reasoning, abstention
marker detection for `_abs`); the official six judge prompts are ported verbatim and never executed
offline.

**Readback.** `buildMemoryLaneReadback(longMemEvalText, locomoText)` hashes both fixtures with
`node:crypto`, runs the domain guard on both texts, parses both corpora, re-parses a reversed copy
to test order stability, renders every prompt with an empty and a non-empty pack to test
determinism and pack placement, scores every gold and a wrong probe, checks all 6 judge prompts
contain question/answer/response, resolves all 6 LoCoMo evidence ids, checks the official partial
F1 (0.6667) and counts the 10 bound methods. It returns 13 verdicts and `replicationVerified`,
plus 5 limitations. `memoryLaneReadbackLines` renders the 20-line output.

**Wiring and footprint.** `package.json` adds `eval:memory-lane-adapters` and appends its `--check`
to the `check` chain after the R372 gate; `host-arms.yml` adds 2 commands and 20 exact `grep -qF`
checks (22 lines); `pnpm eval:coupling` reports 409 modules / 159,194 lines / coupledShare 0.2855,
eval layer 269 modules / 119,681 lines / 61 coupled, adapter 1,956 lines / 7 modules / 1.2%; the new
module names no scenario word and needs no deferral.


## R374 - Judge lane adapters (JudgeBench, RM-Bench)

`packages/microglia/src/eval/judge-lane-adapters.ts` adds the two judgement lanes beside the memory
lanes: task loaders (`judgeBenchTasks`, `rmBenchTasks`), official prompt renderers, verdict
parsers, strict chosen-win scorers, outcome-blind strata (`benchmark`, `source`/`subset`,
`better`/`difficulty`), adapters and a recomputable readback. RM-Bench response order is derived
from `sha256(task.id)[0] % 2` so both arms see the same order and both orientations occur in the
fixture (31 chosen-first, 23 rejected-first). The fixture holds 17 JudgeBench pairs (one per
source) and 6 RM-Bench chat rows (54 cells); the readback records 13 verdicts, the coupling ledger
reads 410 modules / 159,824 lines / coupledShare 0.2844, and eval is 270 modules / 120,311 lines.


## R375 - Agent lane adapters (SWE-bench Pro V2, tau2 interactive)

`packages/microglia/src/eval/agent-lane-adapters.ts` adds the two execution lanes: loaders
(`sweBenchProTasks` with JSON/Python/array test-list decoding and `instanceRepo`;
`tau2InteractiveTasks` with optional `reason_for_call`), prompt renderers, reply parsers,
structural pre-checks, outcome-blind strata (`benchmark`, `repo` / `domain`, `actions:<n>`),
adapters and a 13-verdict readback. Committed excerpts: 3 SWE-bench Pro V2 instances (118
fail-to-pass, 403 pass-to-pass tests) and 4 tau2 airline tasks (3 with actions, 8 assertions).
Coupling ledger: 411 modules / 160,347 lines / coupledShare 0.2835; eval 271 / 120,834 / 61.


## R376 - memory-lane-dispatch

`packages/microglia/src/eval/memory-lane-dispatch.ts` (776 lines, four dimensions 100% covered by
38 tests) turns the memory lane contract into a bounded paid run. `dispatchMemoryLane` loads tasks
through the committed fixture, renders each prompt with an empty pack, asks `LlmClient` for a
reply under `MEMORY_LANE_ANSWER_MAX_TOKENS = 4096` (and the ported judge prompt under 512 when
`--judge` is on for LongMemEval-S), and records each call's exact usage and band from the client's
banded counters. The worst-case bound `worstCaseCallCny` is checked before every call; a refusal
ends the run and keeps completed items. `buildMemoryLaneDispatchRecord` is the single place every
derived field is computed; `replayMemoryLaneDispatch` feeds the stored replies and fixture bytes
through it so CI checks the published record without a key. The record schema is
`microglia.memory-lane-dispatch/1`; its `generation` block names the answer and judge token
allowances. `bin/memory-lane-dispatch.ts` exposes `--lane`, `--model`, `--judge`, `--ceiling-calls`,
`--ceiling-cny`, `--limit`, `--deadline-min`, `--record`, `--write`, `--check`; `package.json`
wires the two checks into `pnpm check`; `.github/workflows/memory-lanes.yml` runs a dispatch under
Org secrets. Coupling ledger: 412 modules / 161,124 lines / coupledShare 0.2821; eval 272 modules /
121,611 lines / 61 coupled. Fixture README documents the pilot and both final records.


## R377 - memory-lane-cortex-arm

`packages/microglia/src/eval/memory-lane-cortex-arm.ts` (250 lines, 20 tests, four dimensions
100%) is the memory arm the P0b dispatch takes. `laneTurnStatements` renders each turn in the
lane's own format (LongMemEval: `[at] (session) role: content`; LoCoMo: `[diaId @ at] speaker:
content [image: caption]`), collapsing internal whitespace so one turn stays one bullet.
`laneTurnItems` builds one host-asserted exemplar per turn through `createKnowledgeItem`
(namespace = task id, scope task `memory.lane`, trust 0.95, weight 0.9), which clears the
policy's activation bar and cortex's 0.5 admission gate. `ingestLaneTask` writes the turns,
`cortexLanePack` searches with the question text and renders `renderPackHits` under the
character budget (stop at the first line that would overflow; default 8 hits, 4000 chars).
`openCortexLaneArm` opens `EmbeddedMemory` over a `CortexJournal` for a given `CortexStorage`;
`openCortexLaneStorage` loads cortex's `SqliteStorage` from `CORTEX_STORAGE_DIST` at runtime.
`memoryArmChoiceOf` resolves `none` vs `cortex` strictly. `memory-lane-dispatch.ts` now
accepts a `MemoryLaneArm` seam, records each item's pack (absent for the baseline arm), hashes
the prompt with that pack, rebuilds the arm-specific limitations through
`dispatchLimitations(arm)` and replays the pack from the record; R376 records replay byte for
byte unchanged. `bin/memory-lane-dispatch.ts` adds `--memory none|cortex`. `memory-lanes.yml`
adds `memory_layer` and a conditional cortex clone/install/build step (45 minute job limit).
Fixture README records the two cortex-arm records. Coupling ledger: 413 modules / 161,471
lines / coupledShare 0.2830; eval 273 modules / 121,958 lines / 62 coupled.


## R378 - shared stemmer, dual-postings index, presets and the recall probe

- `protocol/stem.ts` (new, 3 tests, 100% four dimensions) holds the Porter stemmer in its
  NLTK_EXTENSIONS mode and exports `stemToken`; `protocol/domain.ts` re-exports it. The eval
  adapter deleted its private copy and re-exports the same function as `porterStem`, so the
  LoCoMo answer normalizer and the store rank on one stemmer.
- `memory/lexical-index.ts` posts each document under its surface tokens and builds the stemmed
  postings lazily on the first stemmed lookup, so the default path keeps the memory profile it
  had before R378 (at 100k synthetic items retained heap stays near 96 MB; an eager second map
  pushed an uncollected-heap reading past the 256 MB scale budget on CI). `candidates`,
  `documentFrequency` and `tokensOf` take an explicit mode; documents added or removed after the
  stemmed map exists update it in step. `memory/store.ts` picks `mode = query.stemming === true
  ? 'stem' : 'surface'` and stems the query terms only in stem mode. `protocol/types.ts` adds
  `RecallQuery.stemming?: boolean`; `protocol/recall-query.ts` parses `stemming` from the
  request and reports `stemming is not true or false` for any other spelling.
- `eval/memory-lane-cortex-arm.ts` grows the preset table `CORTEX_ARM_PRESETS` (six arms,
  `granularity: turn|session`, `stemming`, `limit`, `maxChars`, `evidence: transcript|memory-only`),
  `cortexArmPresetOf`, `memoryArmLimitations(arm)` and `CortexLaneArm { name, evidence, packFor,
  close }`. Session arms render each session's turns into one statement (`laneChunks` keeps the
  trace from the chunk to the turn and session ids), so the pack can be attributed back to
  evidence turns. `openCortexLaneArm` takes an optional preset.
- `eval/memory-lane-adapters.ts` adds `MemoryLaneEvidence`, `renderMemoryOnlyNotes(pack)` and
  an `evidence` parameter on both prompt renderers; the memory-only prompt replaces the
  conversation history with a `Memory notes:` block. `eval/memory-lane-dispatch.ts` threads
  `DispatchSpec.evidence`, `MemoryLaneArm.evidence`, `MemoryLaneDispatchRecord.evidence` and
  `checkedEvidence`, rejects `memory-only` on the baseline arm, stores the field only for
  memory-only records and passes it back through replay.
- `eval/memory-lane-recall.ts` (new, 8 tests, 100% four dimensions) opens one store per lane
  and granularity, ingests the task at that granularity and measures whether each evidence
  reference is present in the rendered pack; it writes `microglia.memory-lane-recall/1`
  (`memory-lane-recall@evidence-coverage/1`). `bin/memory-lane-recall.ts` provides `--write`,
  `--check` and `--record`. The record is replayed in `pnpm check` and four readout lines are
  asserted in `host-arms.yml`.
- Workflow: `memory-lanes.yml` `memory_layer` lists all presets and clones cortex for any value
  other than `none`. Bundle budget: core 78750 raw / 26600 gzip (measured 78483 / 26342) for
  the stemmer and dual index. Coupling ledger: 415 modules / 162,057 lines / coupledShare
  0.2829; protocol 24 / 7,581 / 0, core 84 / 23,384 / 0, eval 274 / 122,229 / 62. Tests:
  11,040 (11,037 passed, 3 skipped), coverage 99.90 / 99.63 / 99.95 / 99.90.


## R379 - Neighbour-window rendering, answer style and record-scoped recall

- `eval/memory-lane-cortex-arm.ts`: the preset type gains `window?: number` and
  `style?: 'plain' | 'concise'`; the registry grows to ten named arms (the six R378 arms
  unchanged, plus `cortex-notes-stem-window`, `cortex-notes-stem-concise`,
  `cortex-notes-stem-window-concise`, `cortex-memory-concise`). `laneChunkId(taskId, index)`
  is the one place a chunk id is spelled. `renderWindowedPack(task, hits, window, maxChars)`
  expands each turn-level hit by `window` turns on each side, clips the window at the hit's
  session boundary, renders each turn once and stops before a line that would exceed the
  budget; the returned ids name every rendered chunk. `cortexLanePack` takes
  `granularity` and `window`: a session-granularity store has no neighbours, so a window on it
  renders the plain pack. `answerStyleOf(arm)` reads the style from the arm name, the same way
  `memoryArmLimitations` reads the limitations; the configuration limitation line appends
  `window=N` and `style=concise` only for arms that set them, so R378 records stay byte
  identical.
- `eval/memory-lane-adapters.ts`: `AnswerStyle = 'plain' | 'concise'`,
  `CONCISE_ANSWER_NOTE`, and a fourth `style` parameter on both prompt renderers. Absent style
  renders exactly the old prompt; `concise` inserts the note line between the question and
  `Answer:` in both evidence modes and both lanes.
- `eval/memory-lane-dispatch.ts`: the prompt hash is computed with `answerStyleOf(spec.arm)`,
  so the arm string in a record determines the prompt on replay as it determines the
  limitations. No new record field is needed.
- `eval/memory-lane-recall.ts`: `buildMemoryLaneRecallRecord(long, locomo, presets)` takes the
  preset subset to measure (default: the whole registry) and `recordedRecallPresets(stored)`
  reads the arms a stored record names, so the R378 record rebuilds its six arms while the
  R379 record measures all ten. `RecallArmRecord` gains optional `window` and `style` fields,
  written only for arms that set them.
- A pseudo-relevance second pass (top-two-hit term expansion fused by reciprocal rank) was
  implemented on the probe and removed: conversational turns' expansion terms are dominated by
  dates and speaker names, and the pass turned LongMemEval `a2f3aa27` from 2/2 to 1/2 covered
  evidence sessions while leaving LoCoMo at 4/5. The comment in the arm records the rejection.
- `eval/__tests__/crossfit-arms-bin.test.ts`: the twenty-odd CLI cases now run through async
  `execFile` instead of `execFileSync`; a worker blocked for ~58 seconds starved vitest's
  progress RPC and ended a fully passing run with `Timeout calling "onTaskUpdate"`.
- Coupling ledger: 415 modules / 162,227 lines / coupledShare 0.2829; protocol 24 / 7,581 / 0,
  core 84 / 23,384 / 0, eval 274 / 122,399 / 62. Tests: 11,051 (11,048 passed, 3 skipped),
  coverage 99.90 / 99.63 / 99.95 / 99.90. Bundle budget unchanged.


## R380 - Extraction-time date resolution and per-lane defaults

- `protocol/time.ts` (exported from `@agentix-e/microglia/protocol`): `parseLaneTimestamp`
  accepts the LongMemEval shape (`2022/03/09 (Wed) 04:12`), the LoCoMo shape
  (`1:56 pm on 8 May, 2023`) and a bare ISO or `D Month YYYY` date; calendar arithmetic runs on
  UTC days (`addDays`, `formatCalendarDate`); `normalizeRelativeTime(text, at)` rewrites
  unambiguous relative time words, keeps a preposition the sentence already supplied, capitalises
  a sentence-initial match, leaves approximate spans alone and throws on an unreadable timestamp
  (no guessed date).
- `eval/memory-lane-cortex-arm.ts`: `CortexArmPreset.time?: boolean`; `laneTurnStatements`,
  `laneChunks`, `laneChunkItems`, `laneTurnItems`, `ingestLaneTask`, `renderWindowedPack` and
  `CortexLanePackOptions` carry the flag, so stored statements and the neighbour window show the
  same resolved dates. Three presets are appended to the registry (13 total, earlier ten
  unchanged): `cortex-notes-stem-window-time`, `cortex-notes-stem-window-concise-time`,
  `cortex-notes-session-stem-time`. `memoryArmLimitations` adds the ` time=normalized`
  configuration part and a limitation line naming the rewrite; older arms keep their exact
  limitation list.
- `eval/memory-lane-recall.ts`: stores are grouped by `(granularity, time)` rather than
  granularity alone; `RecallArmRecord` gains optional `time`, written only on time arms, so
  R378/R379 records still rebuild byte for byte.
- `eval/memory-lane-defaults.ts` + `eval/manifests/memory-lane-defaults.json`:
  `MEMORY_LANE_DEFAULTS` names the measured arm per lane, and `memoryArmChoiceForLane(value, lane)`
  resolves `auto` through it. A test reads the manifest and fails if the two disagree or a default
  is not a notes-only preset - the same mechanism `memory/serving.ts` uses for placement.
- `eval/bin/memory-lane-dispatch.ts` resolves `--memory auto` per lane; `memory-lanes.yml`
  `memory_layer` defaults to `auto` and lists the three new presets.
- Coupling ledger: 417 modules / 162,642 lines / coupledShare 0.2828; protocol 25 / 7,897 / 0,
  core 84 / 23,384 / 0, eval 275 / 122,498 / 62. Tests: 11,077 (11,074 passed, 3
  skipped), coverage 99.90 / 99.63 / 99.95 / 99.90. Bundle budget unchanged (core 78,483 / 26,342 against 78,750 /
  26,600).


## R381 - Judge and agent lane dispatch and the closed public matrix

- `eval/lane-dispatch.ts` (about 590 lines, four dimensions 100% covered by 16 tests): paid
  dispatch for the four non-memory lanes. Exports `LANE_DISPATCH_SCHEMA` (`microglia.lane-dispatch/1`),
  `LANE_DISPATCH_METRIC` (`lane-dispatch@ceiling-replay/1`), the default ceilings
  `LANE_DISPATCH_CALL_CEILING = 120` and `LANE_DISPATCH_COST_CEILING_CNY = 3`, the answer allowance
  `LANE_DISPATCH_MAX_TOKENS = 4096` and `LANE_DISPATCH_LANES`. Each lane reuses its adapter's task
  loader, official prompt renderer (with an empty pack), parser, scorer and structural pre-check:
  JudgeBench pair label, RM-Bench 3x3 cell comparison, SWE-bench Pro V2 unified-diff pre-check and
  tau2 action-sequence check.
- `buildLaneDispatchRecord(spec, fixtureText, raw, stop)` is the single place every derived field
  is computed (prompt hashes, per-item parsed/correct/usd/cny, totals, verdicts). It refuses a
  non-`no-memory-baseline` arm, a fixture sha that does not match the spec, a zero or
  out-of-range limit, a raw reply list whose task order or length disagrees with the plan, and a
  raw reply beyond the ceiling; it also refuses a record whose schema or metric is not the lane
  dispatch pair. `dispatchLane(options)` checks `worstCaseCallCny` (the shared character-level
  peak-rate bound) before every call and stops with `call-ceiling` or `cost-ceiling`, keeping the
  completed items. `replayLaneDispatch(record, fixtureText)` rebuilds the record with no key, and
  `laneDispatchLines(record)` prints the deterministic readback lines plus four shared limitation
  lines and one lane-specific scoring note.
- `eval/bin/lane-dispatch.ts`: CLI with `--lane`, `--model`, `--ceiling-calls`, `--ceiling-cny`,
  `--limit`, `--deadline-min`, `--record`, `--write`, `--check`; `--check` reads the record and the
  lane's fixture JSON under `eval/fixtures/lanes/` and replays it; environment `DEEPSEEK_API_KEY`,
  `POC_LANE_RESULT_DIR` / `POC_RESULT_DIR` and `POC_LANE_FIXTURE_DIR`. `eval/index.ts` re-exports
  the module.
- `eval/bin/public-matrix.ts`: `R381_RECORD = 'poc-public-matrix-r381'`, the `LaneArmDescriptor`
  list of six rows (`LANE_ARMS`: the two R380 memory-lane records plus the four R381 lane-dispatch
  records) and `buildLaneArm(desc, sources)`. `buildLaneArm` validates schema, lane, arm, model,
  judge flag presence or absence, `fixture.tasks`, `planned`, `dispatched`, the `planComplete` and
  `ceilingRespected` verdicts, accuracy range and type, non-negative usd/cny, non-negative integer
  calls, and copies the record path as `rawTrajectoryRef` and the fixture sha as
  `datasetVersion`; the card fills `split: 'fixture-excerpt'`, `sampling`, `memoryLayer` (`null`
  for the four non-memory lanes) and the issuing workflow command. The R381 record carries
  `arms` = 3 tau2-crossfit rows + 6 lane rows, `gaps: []` and the ALFWorld R323 contrast; the R324
  record still builds with its own gap list byte for byte. The `microglia eval` projection still
  reads its three R319-era lanes (3 lanes, 3 arms, 6 cards) while reporting the same 11 contrasts,
  11 QCRI rows, cost and calls.
- `eval/__tests__/lane-dispatch.test.ts` 16 tests (pure record scoring, refusal paths, live
  loopback provider dispatch under both ceilings, clock-band cost when usage is absent, non-budget
  refusal rethrow, readback lines); `eval/__tests__/public-matrix-bin.test.ts` gains three async
  tests run through `execFile` (gap closure and recompute, R324 byte compatibility and drifted
  record refusal, 18 malformed lane-record rejections) with a `runAsync` helper and a temporary
  workspace builder.
- `.github/workflows/lane-dispatch.yml` (workflow_dispatch inputs `lane`, `model`,
  `ceiling_calls`, `ceiling_cny`, `limit`, `deadline_min`, `record`; probe, dispatch, replay,
  upload artifact); `host-arms.yml` adds the matrix/eval greps and the four record replays;
  `package.json` adds `eval:lane-dispatch` and four `--check` calls plus the R381 matrix check.
- Coupling ledger: 418 modules / 163,231 lines / coupledShare 0.2818; protocol 25 / 7,897 / 0,
  core 84 / 23,384 / 0, eval 276 / 123,087 / 62. Tests: 11,096 (11,093 passed, 3
  skipped), coverage 99.90 / 99.63 / 99.95 / 99.90. Bundle budget unchanged.


## R382 - Zhipu embedding throttling: shared pacing, exponential backoff and Retry-After

The Zhipu 429 seen during embedding work is a rate-limit family, not an empty balance: BigModel
documents 1302 as the account concurrency limit and 1305 as platform overload (both retryable),
while out-of-credit is HTTP 403 and window/plan stops are 1113 and 1308-1321. The server adapter
previously returned every non-2xx at once, and the eval embedding helpers retried with a short
linear schedule and no shared pacing.

`packages/microglia/src/transport/rate-limit.ts` now provides the shared primitives:
`RateLimiter` (FIFO semaphore with `maxConcurrent` and a synchronously reserved `minIntervalMs`
start slot), `retryAfterMs` (delta-seconds, capped at 60 s; re-exported by `model-client.ts` so the
existing eval export is unchanged), `retryDelayMs` (exponential backoff with fractional jitter,
capped) and `isRetryableStatus` (408/409/425/429/5xx). All are pure over injected clock, sleep and
random functions so tests pin every wait.

`packages/server/src/providers/zhipu.ts` wraps each embeddings call in a per-provider
`RateLimiter` (defaults `maxConcurrent: 2`, `minIntervalMs: 100`) and retries throttles and
transient faults up to `maxAttempts` (default 6) with `retryDelayMs` or the provider's
`Retry-After`, whichever is larger. Terminal 429 codes (1113, 1308-1321, key-quota and plan stops)
and other non-retryable statuses fail immediately with the code in the error details; network
faults are retried inside the same loop.

`packages/microglia/src/eval/bin/lib.ts` batches `embed()` at 64 inputs, uses one process-wide
`RateLimiter` (`ZHIPU_MAX_CONCURRENCY` default 2, `ZHIPU_MIN_INTERVAL_MS` default 200), and routes
non-2xx replies through `quotaReplyFrom`/`quotaRetryAdvice` so only rate limits and server faults
retry (with exponential jitter or `Retry-After`) while balance, window and plan replies stop at
once. `embed-probe.ts` now uses that shared `embed()` instead of a duplicate loop.

**Full-harness embedding cost.** At the official Embedding-3 rate of CNY 0.5 per million tokens
(Batch API CNY 0.25), a full LongMemEval-S run (500 questions, ~115k tokens each) embeds ~57.5M
tokens for CNY 28.75, and LoCoMo (10 conversations, ~16.6k tokens average plus 1,986 queries)
embeds ~0.2M tokens for CNY 0.10: about CNY 28.86 per full harness run (CNY 14.43 with Batch),
on top of the ~CNY 68.5 off-peak LLM bill. The adapter still defaults to lexical retrieval; this
is the cost of enabling dense retrieval.

Tests: `rate-limit.test.ts` (13 cases) and the extended `providers.test.ts` (22 cases) cover the
limiter, jitter, Retry-After, terminal-429 stop, attempt exhaustion and network retry; both new
modules are 100/100/100/100. `pnpm typecheck`, `pnpm typecheck:tests` and `pnpm eval:coupling`
pass (419 modules; core 85 / 23,516, eval 276 / 123,077, node 14 / 3,185).

## R383 - Semantic retrieval: embedder interface, cosine blend and embedding budget

**Store (`packages/microglia/src/memory/store.ts`).** `MemoryEmbedder` is the provider-agnostic
interface `{ model, embed(texts) }`; `EmbeddedMemorySemantic` pairs an embedder with a weight
in (0, 1]. `EmbeddedMemory.open(journal, semantic?)` validates that weight and a non-empty model
name, and keeps `vectors: Map<itemId, { text, vector }>`. `SearchHit.semantic` carries the
clamped cosine similarity only for semantic hits. With a semantic half, `search` treats every
active item in the namespace as a candidate (a dense match need not share a query term) and
`semanticHits` embeds the query plus, in one batch, only the statements whose cached vector is
absent or was computed from an older statement; it rejects a missing query vector, a count
mismatch, non-finite or wrong-dimension vectors as `RangeError`. Cosine of a zero vector is 0;
the relevance term is `(1 - weight) * normalisedBM25 + weight * clampedCosine` and the score
stays `0.65 * relevance + 0.35 * confidence + 0.02 * (specificity - 1)`. `putKnowledge`
invalidates that item's vector and `forget` drops the vectors of every erased item. Without a
semantic half the lexical path, candidate set and byte-stable records are unchanged.

**Arm presets and opening (`packages/microglia/src/eval/memory-lane-cortex-arm.ts`).**
`CortexArmSemantic = { weight, embeddingModel }`; `CortexArmPreset.semantic` is optional. Four
presets append the R380 session and window arms with `semantic: { weight: 0.5, embeddingModel:
'embedding-3' }` (`-hybrid`) and weight 1 (`-dense`): `cortex-notes-session-stem-time-hybrid`,
`cortex-notes-session-stem-time-dense`, `cortex-notes-stem-window-concise-time-hybrid`,
`cortex-notes-stem-window-concise-time-dense`. `cortexArmNeedsEmbedding(name)` reports whether
an arm needs an embedder. `openCortexLaneArm` refuses a semantic arm with no embedder or with a
model other than the measured one; limitations append the semantic configuration and a hybrid
limit line.

**Generation budget (`packages/microglia/src/eval/memory-lane-embedder.ts`).**
`createBudgetedEmbedder({ model, embed, meter, ceilingCny })` returns an embedder plus a
`usage()` accessor. It caches vectors by text across tasks in the run, so a turn presented in
several question namespaces is embedded once; before each batch it rejects when the accumulated
spend plus `chars * 0.5 / 1e6` would exceed the ceiling (default
`MEMORY_LANE_EMBEDDING_CEILING_CNY = 0.5`), and it rejects a provider returning a different
number of vectors than inputs. `usage()` subtracts the process meter's reading taken at creation
from the current one, giving `{ model, calls, inputs, tokens }` for this run only.

**Record and replay (`packages/microglia/src/eval/memory-lane-dispatch.ts`).**
`DispatchSpec.embedding` and `checkedEmbedding` build `DispatchEmbeddingRecord` (model, calls,
inputs, tokens, plus `cny = round4(tokens * 0.5 / 1e6)` and `usd = round4(cny / 7.2)`); it
refuses a blank model, non-integer or negative counts, and `calls === 0` with inputs or tokens.
`ceilingRespected` adds embedding CNY to the LLM total before comparing with the ceiling. The
field is written only when calls were made, so lexical records stay byte-identical; replay
rebuilds it and the readback prints one `[memory-lane-dispatch] embedding ...` line.
`memory-lane-recall.ts` now defaults to `LEXICAL_RECALL_PRESETS` (the 13 lexical arms) so the
R378-R380 recall records replay unchanged; the CLI `memory-lane-dispatch` accepts
`--embedding-ceiling-cny`, requires `ZHIPU_API_KEY` for a semantic arm, and passes
`embedding: budgeted.usage` to the dispatch. `eval/bin/lib.ts` adds `embeddingMeter`,
`zhipuEmbeddingModel()` (`ZHIPU_MODEL` override), a `ZHIPU_URL` override, and throws when a
successful reply carries no `usage.prompt_tokens`; retry counters live in the same meter.

Tests: `semantic-search.test.ts` (7 cases), `memory-lane-embedder.test.ts` (6 cases) and
`zhipu-embed-usage.test.ts` (2 loopback cases), with extended cortex-arm, dispatch and recall
suites; the touched modules are fully covered. Full run: 543 files, 11,138 tests
(11,135 passed, 3 skipped), coverage 99.90 / 99.63 / 99.95 / 99.90 lines / branches / functions /
statements. Coupling ledger: 420 modules, 163,812 lines, coupledShare 0.2811 (core 85 / 23,651,
eval 277 / 123,297); `scripts/check-workflows.py` passes 16 files and `pnpm audit:vocabulary`
reports 0 hits.

## R384 - Full-split fixtures, concurrent dispatch and provider-bounded embeddings

**Full-split fixture normalization (`packages/microglia/src/eval/lane-full-fixtures.ts`).** The
committed lane fixtures are excerpts; a full reproduction reads the official public releases and
maps them onto the adapter shapes without touching the network or a clock. `FULL_FIXTURE_TASKS`
pins the expected parsed task counts (LongMemEval-S 500, LoCoMo 1,986, JudgeBench 620, RM-Bench
11,943, SWE-bench Pro V2 642, tau2 interactive 278). `normalizeLongMemEvalRelease` replaces an
empty or non-string message content with `(empty message)` and leaves integer answers to the
adapter; `normalizeLocomoRelease` stringifies integer answers only; `mergeJudgeBenchRelease`
validates every row's non-empty `pair_id` before sorting both JSONL releases by code point;
`normalizeRmBenchRelease` renumbers ids in release order, carries the original id in `source_id`
when present, and maps `domain` to `subset`; `buildSweBenchProFixture` reproduces the official
`instruction` template, `task_toml` (schema 1.4, default version 2.0.0), and `tests_config`
(fail-to-pass, pass-to-pass and selected files serialized when given as arrays) sorted by
`instance_id`; `normalizeTau2Release` selects the airline, retail and telecom base split of 278
tasks (114 retail, 114 telecom base, 50 airline) and normalizes null evaluation fields to empty
lists. `buildFullFixtureManifest` records one entry per fixture (`file`, `bytes`, `sha256`,
`tasks`, `sources`) under `microglia.full-fixtures/1`. Every malformed release raises a
`RangeError` naming the field and the release. The CLI `eval:lane-full-fixtures` downloads each
release with retries (or reads a local cache via `--source-dir`), extracts the SWE parquet with
Python and pyarrow, writes the fixtures plus `manifest.json`, and fails when a parsed count
differs from `FULL_FIXTURE_TASKS`.

**Concurrent dispatch (`eval/lane-dispatch.ts`, `eval/memory-lane-dispatch.ts`).** `concurrency`
defaults to 1, which preserves the sequential loop and byte-identical records. Values above 1
are validated by `checkedConcurrency` / `checkedMemoryConcurrency` (positive integer). The loop
runs in waves: before a wave is issued, each planned item's prompt is built and its worst-case
call cost is checked against the registered `calls` and `cny` ceilings (`prompt budget` plus
`worstCaseCallCny` at peak rates); only the accepted prefix is issued with `Promise.all`. Replies
carry their own token usage and the band observed when they landed (`turnFromReply`), so usage
never depends on shared counters. A wave member refused by the client budget leaves the completed
prefix and sets `stop: call-ceiling`. The memory-lane judge path reserves the judge prompt bound
per task: `judgeReservation(task, model)` sizes `maxChars` from the rendered judge prompt plus
`JUDGE_REPLY_BOUND_CHARS` (65,536) and prices the judge call at `MEMORY_LANE_JUDGE_MAX_TOKENS`;
a judge prompt over that bound is refused before dispatch. Passing waves end at the earliest
ceiling or exhaustion boundary, and the record's existing `stop`, `verdicts` and totals apply
unchanged.

**Missing memory-store embedding inputs (`eval/embedding-chunking.ts`).** Zhipu `embedding-3`
accepts at most 3,072 tokens per input and 64 inputs per request. Because the provider's
vocabulary is byte-level (a token covers at least one UTF-8 byte), a chunk of at most
`EMBEDDING_INPUT_MAX_BYTES = 3072` UTF-8 bytes is at most 3,072 tokens for any script;
`splitEmbeddingInput` cuts only between code points, and `poolEmbeddingVectors` averages the
chunk vectors of one input into the single vector the store compares by cosine. `eval/bin/lib.ts`
splits each logical input, batches the expanded chunks in groups of 64, and pools back to one
vector per caller-visible input; short inputs remain one request identical to the R383 path. The
budgeted embedder's cache-miss path is serialized by a promise chain (`createBudgetedEmbedder`),
so concurrent tasks asking for the same statement cannot buy the same vector twice and the
ceiling check stays atomic; the char-level bound remains an upper bound on billed tokens.

**Full-split records and limitations (`memory-lane-dispatch.ts`, `lane-dispatch.ts`).**
`dispatchLimitations(arm, fullSplit)` and `laneDispatchLimitations(lane, fullSplit)` replace the
sample-fixture sentence with the full-official-split wording when `tasks.length` equals
`FULL_FIXTURE_TASKS[lane]`; memory-arm treatment limitations likewise swap the six/five-question
excerpt note for the harness-over-full-split note. Sample records, including every R376-R383
record, replay byte for byte because `fullSplit` is false for their fixture sizes.

**Workflows (`memory-lanes.yml`, `lane-dispatch.yml`).** Both accept `fixture` (`sample` or
`full`) and `concurrency`; memory-lanes also accepts `embedding_ceiling_cny`. On `full`,
memory-lanes builds the two memory fixtures and lane-dispatch builds the four judge/agent
fixtures (Python 3.10 with pyarrow extracts the SWE parquet) under `$RUNNER_TEMP/full-fixtures`,
and the dispatch/replay steps pass `--fixture` / `--fixture-dir` (lane-dispatch exports
`POC_LANE_FIXTURE_DIR`). `deadline_min` is capped at 320 by a gate step that emits the job step
timeout (`deadline_min + 25`) as a step output; job timeout is 350 minutes. The memory dispatch
step raises `POC_MAX_CALLS` because its spend gate is the embedding CNY ceiling, not the legacy
per-process call guard, and sets `NODE_OPTIONS=--max-old-space-size=10240`: the full
LongMemEval-S split holds all 500 histories (about 244 MB of text, 24k session chunks) in one
`EmbeddedMemory`, whose surface and stemmed token arrays plus the embedding cache peak near
4.2 GB of V8 heap, just past Node's ~4 GB default old-space limit (the 00:13 UTC run died at
that limit after 62 minutes). The replay step gets the same heap budget because it parses the
256 MB fixture and the stored record in one process.

**Tests.** `lane-full-fixtures.test.ts` (8 cases: every release normalizer, malformed inputs,
manifest fields and sha/byte/task counts), `embedding-chunking.test.ts` (10 cases: ASCII,
multi-byte and astral splits, continuation-byte back-up, byte-bound validation, pooling and
errors), `zhipu-embed-usage.test.ts` adds a long-input chunk/pool loopback case, concurrent
dispatch cases in `lane-dispatch.test.ts` and `memory-lane-dispatch.test.ts` cover
`checkedConcurrency`, `turnFromReply`, parallel equivalence, call/cost ceilings, judge
reservation refusal and judge budget denial, and the memory-lane embedder test covers concurrent
cache misses buying one vector. Full run: 545 files, 11,172 tests (11,169 passed, 3 skipped),
coverage 99.89 / 99.62 / 99.95 / 99.89 lines / branches / functions / statements. Coupling
ledger: 422 modules, 164,594 lines, coupledShare 0.2799 (eval 279 / 124,079, deferred 43,401);
`scripts/check-workflows.py` passes 16 files and `pnpm audit:vocabulary` reports 0 hits.

**Separate embedding ceiling in the record (R384).** `DispatchCeiling` and the record's `ceiling`
block carry an optional `embeddingCny` written only when a semantic arm registers a separate
embedding ceiling with the run. `checkedCeiling` rejects non-positive or non-finite values, the
dispatch builder records the field after `cnyPerUsd`, and replay passes it back from the stored
record. The `ceilingRespected` verdict checks the LLM ceiling and the embedding ceiling
independently when the field is present, so a semantic run can register an embedding allowance
larger than its LLM allowance; records without the field keep the pre-R384 shared-ceiling rule
(`llm + embedding <= cny`) and replay byte for byte. The CLI passes `--embedding-ceiling-cny`
into `ceiling.embeddingCny` whenever it constructed a budgeted embedder.


## R385 - Host reason reach fallback, the nine-arm eval projection and the availability readback

Three threads close the non-paid remainder of R384 without touching the npm release or the official
protocol run.

**`reasonCodes` on `RecallQuery`.** `protocol/knowledge.ts` `scopeMatches` already treats an absent
stored dimension as a wildcard and a present conflicting value as a rejection. R385 adds an optional
`reasonCodes` list on the query: the accepted stored reason set is the union of the exact
`scope.reasonCode` (when present) and `reasonCodes`. A stored scope that omits `reasonCode` still
matches; a query with neither field keeps its pre-R385 bytes. This is the supported fallback for the
host reach gap filed in issue #1: a repair hook carrying a closed failure class can reach a rule
recorded under a host grader bucket by listing the host reason, without moving host vocabulary into
library code. `edge-cases.test.ts` and `capture/__tests__/host-integration.test.ts` pin the direct
reach, the rejection of an unlisted code, the stored-absent wildcard and the empty-list case.

**`microglia eval` projects every lane.** `lane-eval.ts` used to iterate only the three R319 required
lanes (`tau2-retail`, `bird-dev`, `alfworld`), so the R381 matrix's nine arms were reduced to three in
the report. The required lanes still fail closed when they are missing or have no paired interval;
after them, every other lane that appears in the arms or contrasts is projected in first-appearance
order with its own cards, intervals (possibly empty) and QCRI row counts. On
`poc-public-matrix-r381` the report is now `lanes=9 arms=9 contrasts=11 cards=12 qcri=20/20` with
the same cost; the R319 and R324 records are unchanged. `host-arms.yml` greps the new summary and
two of the extra lane lines, and `pnpm check` now runs the R381 projection too.

**Memory availability and use gate (R385).** `eval/memory-availability-gate.ts` joins the committed
R384 full records with the official full fixtures offline and builds the `available x correct` table
per lane and stratum. `available` is a lexical oracle over the normalised gold answer string; the
gate reports availability, conditional accuracy, lift, the share of wrong answers with the gold
absent (retrieval-bound), the oracle ceiling and use headroom, plus a twelve-episode deterministic
replay of conflict-key reversal (TEPA-style) and context refusal/reconstruction (MemHarness-style).
`eval/bin/memory-availability-gate.ts` supports `--write`, `--check` and `--derive` (the last
reproduces the rows from the records and fixtures; the fixture carries both sha256 pairs). The
fixture is 374 KB with 2,486 rows and twelve episodes; the record is 12 KB. Reading: LongMemEval-S is
0.276 available with 86.1% retrieval-bound wrong answers; LoCoMo answerable is 0.348 available with
89.4% retrieval-bound. Verdicts are falsifiable by row or episode perturbation; the module has 18
tests and 100/100/100/100 coverage, and the gate has CI greps and a `pnpm check` entry.

Full run: 546 files, 11,194 tests (11,191 passed, 3 skipped), coverage 99.89 / 99.62 / 99.95 / 99.89 lines / branches / functions / statements.
Coupling ledger: 423 modules, 165,332 lines, eval 280 modules / 124,792 lines, 66 deferred, core coupled=0; `scripts/check-workflows.py` passes 16 files and `pnpm audit:vocabulary` reports 0 hits.

## R386 - Splitting the retrieval gap and binding the full-split measurements

**Retrieval-gap gate (`eval/memory-retrieval-gap-gate.ts`).** A zero-call readback that rebuilds the
ingestion units the R384 memory arms wrote and joins them to the committed full records by id. The
module pins each record's arm in `RG_ARMS` (`longmemeval-s`:
`cortex-notes-session-stem-time-hybrid`, session granularity, 4 units, 16,000 chars; `locomo10`:
`cortex-notes-stem-window-concise-time-hybrid`, turn granularity, 8 units, 4,000 chars) and refuses a
record from any other arm, so the rebuilt units cannot silently drift from the arm that was measured.
For every row it stores `lane`, `stratum`, `answerable`, `available`, `correct`, `stored`, `retrieved`,
`goldChunks`, `packUnits`, `packChars` and `maxChars`. `stored` scans the rebuilt `laneChunks`
statements with the same lexical oracle as R385; `retrieved` asks whether any gold-bearing chunk id
(`laneChunkId`) is in `pack.ids`. Ingestion units are cached by the shared history array, so the 1,986
LoCoMo questions over five conversations rebuild each conversation's turns once.

`buildMemoryRetrievalGapGate` computes per-lane and per-stratum readings: stored/retrieved/available
counts and rates, `retrievedGivenStored`, `missedStored` and its share of stored rows and of wrong
answers, the not-stored share of wrong answers, wrong-stored-retrieved share, conditional accuracy on
retrieved / missed-stored / not-stored buckets, `retrievalHeadroomPp`, `useHeadroomPp`,
`packCharsMean`, `packUnitsMean`, `emptyPackShare` and `budgetSaturatedShare` (>= 95% of the character
budget). Twenty-one verdicts are falsifiable by row perturbation; `replicationVerified` is their
conjunction, exactly as R385. `eval/bin/memory-retrieval-gap-gate.ts` supports `--write`, `--check`
and `--derive`; `--derive` needs `POC_RG_LME_FIXTURE` and `POC_RG_LOCOMO_FIXTURE` and regenerates the
710 KB fixture (2,486 rows) from the official full fixtures and the committed records. The 16 KB
record is `eval/results/poc-memory-retrieval-gap-r386.json`.

**Readings.** LongMemEval-S stores the gold string for 259 of 500 answerable rows (0.518) and retrieves
138 (0.276): 121 stored answers are missed, retrieval headroom 24.20pp against 9.20pp use headroom,
144 empty packs (0.288), knowledge-update 60 stored / 21 retrieved. LoCoMo stores 662 of 1,540 (0.4299)
and retrieves 536 (0.3481): 126 missed, retrieval headroom 8.18pp against 4.48pp use, 50.97% of packs
at the budget ceiling. Wrong answers that are not verbatim in any unit are 50.0% (LongMemEval-S) and
74.35% (LoCoMo). Retrieved accuracy beats missed-stored accuracy on both lanes (0.6667 vs 0.0165;
0.8713 vs 0.2222), except LongMemEval-S multi-session where retrieved accuracy 0.1212 is below the
0.2063 of never-stored rows. `available === retrieved` on both lanes (138 and 536).

**Full-split measurement binding (`eval/manifests/memory-lane-defaults.json`).** The manifest's
`notYet` text still claimed the full-split dispatch had not been bought after R384 had bought it. The
manifest now carries a `fullSplit` block per lane (`measuredIn` R384, measured arm, `n`, `accuracy`,
`embeddingCny`, `promoted: false`, reason) and the test reads both committed R384 records and asserts
`measuredArm`, `n`, `accuracy` and `embeddingCny` agree. The lexical defaults are deliberately not
promoted: the full split ran the hybrid arm only, so no paired full-split lexical-vs-hybrid contrast
exists and R383's fixture ablation found no semantic gain; the record is evidence, not a default flip.

**Gates.** The fixture recomputes byte for byte from its bytes; 17 tests cover readings, every verdict
flip, null cells, tiny adapter-valid derivations and every refusal branch, with 100/100/100/100 module
coverage. `host-arms.yml` greps the metric, both lane lines and `replicationVerified: true`; the CI
mirror runs `--check --record poc-memory-retrieval-gap-r386`; `pnpm check` chains the same command.
Coupling ledger: 424 modules, 165,946 lines, eval 281 modules / 125,406 lines, core coupled=0; README
layer table updated to eval 281 / 125,406.

Full run: 547 files, 11,212 tests (11,209 passed, 3 skipped), coverage 99.89 / 99.62 / 99.95 / 99.89 lines / branches / functions / statements. Vitest now runs with `maxWorkers: 1`: R386 tripped the worker heartbeat timeout at 2 on a four-core CI runner with every file and test green, so the cap moved from 2 to 1 (local single-worker run 7m26s, exit 0).

## R387 - Pack fit: the first-fit head rule and the pack-fit gate

**The defect.** R386 left the 144 empty LongMemEval-S packs (0.288) of the R384 record explained as
a ranking or threshold miss. Rebuilding the session chunks of the official fixture showed 499 of
500 tasks have a session chunk longer than the 16,000-character budget, and replaying the lexical
counterpart of the R384 arm (`cortex-notes-session-stem-time`) with the old rule reproduced the
record: 136 empty packs and exactly 138 gold-in-pack rows. Every empty pack was the head of the
ranking: `renderPackHits` stopped at the first line that would exceed the budget, so an oversized
top hit returned before admitting any line and the prompt said there was no memory while the store
held four hits.

**The rule.** `renderPackHits` now skips an oversized hit while the pack is still empty and admits
the first hit that fits as the head; after the head the stop rule is unchanged (a pack still never
trades its best evidence for weaker later memories). `renderWindowedPack` applies the same head
rule to turns. Existing budgets, limits and prompt formats are unchanged; only a pack that used to be
empty can gain lines.

**The gate (`eval/memory-pack-fit-gate.ts`).** A zero-call probe that derives one row per
LongMemEval-S task by running the lexical arm in a fresh in-memory store (`ingestLaneTask` with the
preset's granularity and time normalisation, then `memory.search` with the preset's limit and
stemming), renders the old break pack and the production first-fit pack from the same hits, and
checks the gold string with the R385 oracle. Row fields: `hits`, `headChars`, `headSkips`,
`maxChars`, `breakUnits`, `breakChars`, `breakAvailable`, `fitUnits`, `fitChars`, `fitAvailable`.
Nine verdicts are falsifiable by row perturbation; `replicationVerified` is their conjunction.
`eval/bin/memory-pack-fit-gate.ts` supports `--write`, `--check` and `--derive` (`POC_PF_LME_FIXTURE`);
the 500-row fixture is `eval/fixtures/memory-pack-fit-gate.json` and the record is
`eval/results/poc-memory-pack-fit-r387.json`.

**Readings.** Under the lexical arm the old rule gives 136 empty packs, 383 pack units and 138
gold-in-pack; the first-fit rule gives 9 empty packs, 518 units and 156 gold-in-pack (availability
0.276 -> 0.312, +3.60pp): 127 empty packs recovered, 18 rows gain the gold string, no row loses it,
no pack breaches the budget, and the largest head skip is 4 (all four hits oversized in 9 tasks).
By question type empty packs fall from 12 to 0 (single-session-preference), 21 to 0
(single-session-user), 38 to 4 (multi-session), 48 to 4 (temporal-reasoning) and 17 to 1
(knowledge-update); gold-in-pack rises in knowledge-update (22 -> 26) and multi-session (33 -> 40).

**Gates.** 14 tests cover the byte-for-byte recompute, readings, lines, every verdict flip, a missing
stratum, empty-hit tasks, every refusal branch, drift and tiny-fixture derivations, with
100/100/100/100 module coverage; `memory-lane-cortex-arm.test.ts` gained the head-skip case (41
tests). `host-arms.yml` greps the metric, the lane line and `replicationVerified: true`; `ci.yml`
mirrors the `--check`; `pnpm check` chains the same command. Coupling ledger: 425 modules, 166,439
lines, eval 282 modules / 125,899 lines, core coupled=0; README layer table updated to eval 282 /
125,899.

Full run: 548 files, 11,226 tests (11,223 passed, 3 skipped), coverage 99.9 / 99.62 / 99.95 / 99.9 lines / branches / functions / statements.

## R388 - Evidence coverage: joining annotated gold units to the pack

The R386 retrieval-gap gate answers whether the gold string was written and retrieved. R388 adds the
next readback beside it: whether the pack carried every session (LongMemEval-S `answer_session_ids`)
or turn (LoCoMo `evidence`) the answer annotates. `eval/memory-evidence-coverage-gate.ts` derives
one row per task from the R384 full records and the official fixtures, mapping every ingestion unit
of the arm back to its session or turn and splitting each answerable row into `complete`, `partial`
or `none` coverage, joined to the recorded correctness and the short-gold (<= 2 characters) flag.

The module is pure: no store, model, embedding or network call. `eval/bin/memory-evidence-coverage-gate.ts`
supports `--write`, `--check` and `--derive`; the committed fixture is
`eval/fixtures/memory-evidence-coverage-gate.json` (2,486 rows) and the record is
`eval/results/poc-memory-evidence-coverage-r388.json`. Eighteen verdicts are falsifiable one at a
time and `replicationVerified` is their conjunction; `host-arms.yml` greps the metric, both lane
lines and the verdict, and `ci.yml` / `pnpm check` mirror the `--check`. The readback shows that
complete-evidence rows score 0.9643 (LongMemEval-S) and 0.7353 (LoCoMo) against 0.2438 / 0.3673 for
partial evidence, and that LongMemEval-S multi-session is almost never complete (1 of 133) because a
single 16,000-character session chunk consumes the pack budget.

The R388 paid validation (`eval/results/poc-memory-lane-firstfit-r388.json`) re-ran the first 45
LongMemEval-S tasks on the same arm as the R384 record with the fixed renderer; each task pairs
against its own R384 prompt and answer. `memory-lane-firstfit-pair.test.ts` binds the reading to
both records: 45/45 completed, 12 -> 1 empty packs, 11 prompt changes (each admitting exactly one
line), 14 -> 15 correct (one gained, none lost), and the recorded spend. The paired change is a
directional mechanism reading at n=45, not a significant gain.

## R389 - The memory unit budget: a 1,600-character window and a candidate arm

`eval/memory-unit-budget-gate.ts` closes the R388 question of why complete evidence is rare. It
replays one task through three write units at a fixed retrieval budget (top 16 hits, 16,000
characters, stemming, time normalisation): `turn`, `session`, and `window` — consecutive turns of
one session packed into `CORTEX_WINDOW_CHARS = 1,600` characters, never splitting a turn or crossing
a session. Each row pairs the three designs with the annotated gold units (LongMemEval-S sessions,
LoCoMo turns), the gold-string oracle and the capacity ceiling: the summed line lengths of the
cheapest gold-unit selection against the budget. Derivation runs the in-memory cortex store over
the official full fixtures with no model, embedding or network call; `--write`, `--check` and
`--derive` match the other zero-call gates, and the committed fixture is 2,486 rows.

`laneChunks` now accepts `window` granularity and an optional `windowChars` width; the preset
registry gains `cortex-notes-window-stem-time` (lexical, notes-only, limit 16, 16,000 characters,
time normalised) as the candidate arm for a paired paid dispatch. The window record is
`eval/results/poc-memory-unit-budget-r389.json`. The reading: on LongMemEval-S only 122 of 500
tasks can fit every gold session under the session unit against 500 under the window unit; packed
evidence recall rises 0.3618 -> 0.8892 and complete packs 0.226 -> 0.844. On LoCoMo's exact
turn-level annotations the window unit beats both session and turn on recall (0.7885 vs 0.6989 and
0.5697). `host-arms.yml` greps the metric, lane lines and window lines; `ci.yml` and `pnpm check`
mirror the `--check`.

## R390 - Paired validation of the window arm and default adoption

Two lexical dispatches (`memory-lanes` runs `51309378941` and `51309390466`) replayed the first 100
LongMemEval-S tasks with `cortex-notes-session-stem-time` and `cortex-notes-window-stem-time` under
identical model, judge and ceilings (limit 100, top-16/16,000-character packs, no embedder). The
paired records are `eval/results/poc-memory-lane-window-session-r390.json` and
`eval/results/poc-memory-lane-window-unit-r390.json`; `memory-lane-window-pair.test.ts` binds the
reading (37 -> 79 judge-correct, 43 gained, 1 lost, exact McNemar p = 5.1e-12), the spend (CNY
0.2167 + 0.5479, no embedding) and the pack composition (1.06 -> 10.37 units, 12,307 -> 14,810
characters). `eval/manifests/memory-lane-defaults.json` and `MEMORY_LANE_DEFAULTS` now resolve the
LongMemEval-S default to the window arm so `memory_layer: auto` dispatches it.

## R391 - Complete-evidence calibration gate and LoCoMo window default

`memory-complete-calibration-gate.ts` re-slices the committed R388 evidence-coverage rows by `lane`
and `stratum`, answering whether the error that remains when every annotated gold unit is in the
pack is flat or stratified. Per lane and stratum it reports complete/partial/none counts and
accuracy, complete-but-wrong counts and shares, the accuracy gap `(accuracyComplete - accuracy)`
in points, and the highest/lowest complete-accuracy stratum. The record
`eval/results/poc-memory-complete-calibration-r391.json` carries 16 falsifiable verdicts plus
`replicationVerified`; the CLI (`pnpm eval:memory-complete-calibration-gate`) supports
`--derive`, `--write` and `--check`, `host-arms.yml` greps the metric and both lane lines, and
`ci.yml` and `pnpm check` mirror the `--check`. The module calls no model, embedding or network.

Two arms complete the paired validation: `cortex-notes-window-stem-concise-time` (window
granularity, top 16 hits, 16,000 characters, stemmed, time-normalised, concise, notes-only) is the
LoCoMo counterpart of the LongMemEval-S window arm, and two `memory-lanes` dispatches
(`51325594577`, `51327734118`) pair it against the turn default over the first 100 LoCoMo tasks
(49 -> 58 correct, 11 gained, 2 lost, exact McNemar p = 0.0225; CNY 0.7495, no embedding).
`eval/results/poc-memory-lane-locomo-concise-r391.json`,
`eval/results/poc-memory-lane-locomo-window-concise-r391.json` and the full-split
`eval/results/poc-memory-lane-full-lme-window-r391.json` (500 tasks, judge 0.7720, deterministic
0.5880, CNY 2.4588, no embedding) are pinned by `memory-lane-r391-records.test.ts`. The LoCoMo
default now resolves to the window concise arm, and `memory-lanes.yml` prepares only the lane a
run dispatches instead of downloading both full fixtures.

## R392 - Offset/stride selection, the lexical prefilter gate and the full-split LoCoMo binding

`memory-lane-dispatch.ts` grows two selection options, `offset` and `stride`
(`checkedOffset`, `checkedStride`, `plannedCount`). A record writes them only when they differ
from the default (0 and 1), replays them through the same index arithmetic
(`tasks[offset + i * stride]`) and appends a `[memory-lane-dispatch] selection offset=... stride=...`
line, so a cross-conversation sample is as reproducible as a contiguous head. The CLI accepts
`--offset` and `--stride` and `memory-lanes.yml` exposes both inputs; the dispatch tests cover the
record, replay, refusal and loopback paths (67 tests).

`memory-lexical-prefilter-gate.ts` is the zero-call cost gate for semantic retrieval. It reuses
`laneChunks` / `ingestLaneTask` to build the window-unit store per task, searches with the question
text at k in 4, 8, 16, 32 under stemming, and checks whether annotated gold refs fall in the top-k
chunks, reporting recall, complete packs, mean hits, candidate characters and share of the pool,
plus whole-pool coverage. It derives from the full fixtures, writes `eval/fixtures/memory-lexical-prefilter-gate.json`
and `eval/results/poc-memory-lexical-prefilter-r392.json`, and is wired into `pnpm check`, `ci.yml`
and `host-arms.yml` (metric line, both lane k=16 lines and the verdict pair). The module makes no
model, embedding or network call.

The cross-conversation pair (`eval/results/poc-memory-lane-locomo-crossconv-{turn,window}-r392.json`,
pinned by `memory-lane-r392-crossconv.test.ts`) and the full-split LoCoMo window record
(`eval/results/poc-memory-lane-full-locomo-window-r392.json`, pinned by `memory-lane-r392-full-locomo.test.ts`) update `fullSplit['locomo10']` in
`eval/manifests/memory-lane-defaults.json` to R392 with the default arm and `promoted: true`; the
defaults test reads the record and checks accuracy, n and embedding spend. `scripts/lane-frontier.py`
adds the R390-R392 measured points and redraws `docs/benchmarks/lane-frontier.svg`.


## R393 - The time-polarity gate and temporal twin replay

`memory-time-polarity-gate.ts` is the zero-call gate for "was this memory read at the temporal
pole the question asked about". It derives from the official LongMemEval-S fixture and the
committed full records R391 (window) and R384 (hybrid): `knowledgeUpdateSeeds` keeps the 78
knowledge-update tasks, `classifyPolarity` labels a question past when it carries an
initial/previous/before/used-to/when-I-started/earlier/originally frame and current otherwise,
and `findTwinPairs` matches opposite-pole questions whose frame-stripped tokens reach Jaccard 0.8
with distinct normalised gold values (two pairs in the current fixture). Each task gets a cell
per arm, `{correct, goldInPack, reversed}`; `reversed` is non-null only on twin rows and is true
when a wrong answer contains the other pole's gold under pronoun- and article-invariant
normalisation. `policyAnswer` and `replayTimePolarity` score `noMemory`, `verbatimReplay`
(oldest), `conflictKeyReversal` (newest) and `polarityAware` (frame-selected) over the real twin
gold values.

The CLI (`bin/memory-time-polarity-gate.ts`) supports `--derive`, `--write` and `--check`; the
fixture is `eval/fixtures/memory-time-polarity-gate.json` (24,167 bytes) and the record is
`eval/results/poc-memory-time-polarity-gate-r393.json` (4,493 bytes). `validateTimePolarityInput`
checks schema, config, both arm sources with sha256 digests, unique row ids, polarity enum, cell
types, twin id existence and pole pairing, and enforces that twin rows carry a reversed flag and
non-twin rows do not. The gate is exported from `eval/index.ts`, registered as
`eval:memory-time-polarity-gate`, and wired into the `check` chain, `ci.yml` and `host-arms.yml`.
Tests live in `memory-time-polarity-gate.test.ts` (19 tests, 100/100/100/100 coverage).


## R394 - The prefiltered semantic arm and its gate

`CortexArmPreset` gains an optional `prefilter: { k }`. A preset that carries it must also carry
`semantic`; `openCortexLaneArm` validates both (`carries a prefilter without semantic retrieval`,
`prefilter k must be a positive integer`). The preset
`cortex-notes-window-stem-time-hybrid-pre32` keeps the window default's configuration
(`granularity=window`, `stemming=true`, `limit=16`, `maxChars=16000`, `evidence=memory-only`,
`time=true`), adds `semantic={weight:0.5, embeddingModel:'embedding-3'}`, and sets
`prefilter={k:32}`.

In `openCortexLaneArm`, a prefiltered arm opens a second `EmbeddedMemory` over a `MemoryJournal`
as its lexical store. `packFor(task)` ingests the task's window chunks into that lexical store,
runs the same stemmed BM25 `search` with `limit: k`, maps hit ids back through `chunkIndexOf` to
`laneChunkItems`, and puts only those items into the vector-bearing `CortexJournal` store before
`cortexLanePack` renders with the preset's limit, budget, window and time settings. `close()`
closes both stores. `memoryArmLimitations` adds a prefilter sentence and a
`prefilter=lexical-top<k>` configuration suffix, and both are pure functions of the arm name so
records replay without the store.

`memory-prefilter-arm-gate.ts` is the zero-call readback. Its fixture holds per-arm billing
(record, sha256, arm, calls, prompt/completion tokens, LLM CNY, embedding tokens/calls/CNY), 500
paired rows of correctness and pack composition, and the R392 prefilter projection (k, coverage,
complete share, character share). `buildMemoryPrefilterArmGate` recomputes arm summaries, the
paired table and exact McNemar p, the cost projection (`denseEmbeddingTokens x charShare`) and
saving multiple, and nine verdicts, of which `replicationVerified` is the conjunction of the
structural checks `rowsAligned`, `countsConsistent` and `spendConsistent`. Verdicts that describe
an outcome (accuracy delta, significance, cost below reference, projection within 25%) may be
false and are reported honestly. The CLI exposes `--derive`, `--write` and `--check`; the module
is exported from `eval/index.ts`, registered as `eval:memory-prefilter-arm-gate`, and wired into
`check`, `ci.yml` and `host-arms.yml`.

## R395 - The read-side polarity arm and its paired gate

`packages/microglia/src/memory/polarity-read.ts` turns the R393 polarity mechanism into a
product-side read policy. `questionPolarity(question)` classifies a question as `past` when it
names a past frame (`initial`, `initially`, `previous`, `previously`, `before`, `used to`,
`when I (just) started`, `earlier`, `originally`) and `current` otherwise. `polarityReadPack`
reads the rendered pack's lines, parses dated heads in the two committed formats
(`- [YYYY/MM/DD (Day) HH:MM ...]` for LongMemEval and `- [D1:3 @ 1:56 pm on 8 May, 2023]` for
LoCoMo), keeps dated lines that share a content word with the question (stop-words and
one-character words removed by `contentWords`), and when any remain prepends a frame sentence
`Time frame: ... prefer the later/earlier one.` and moves at most `POLARITY_HEAD_LINES = 3`
matching dated lines to the head, latest-first for a current question and earliest-first for a
past one. A pack with no dated matching line is returned unchanged.

`CortexArmPreset` gains `polarityRead?: boolean` and the preset
`cortex-notes-window-stem-time-polarity` keeps the LongMemEval-S window default's configuration
with `polarityRead: true`; `cortexLanePack` applies `polarityReadPack` only when
`options.polarityRead === true`, and `memoryArmLimitations` records the read-side limit and a
`read=polarity` configuration suffix.

`memory-polarity-read-gate.ts` is the zero-call readback over the 78 knowledge-update tasks of
the R391 window record: 816 lines, all dated, 78 frames injected, 62 gold-in-pack; gold rank
top-1 26 -> 36, top-3 50 -> 54, MRR 0.4934 -> 0.5852; 26 tasks improve and 13 worsen (past
n=13: top-1 3 -> 5, MRR 0.3462 -> 0.4423; current n=65: top-1 23 -> 31, top-3 43 -> 48, MRR
0.5229 -> 0.6138). `memory-polarity-arm-gate.ts` pairs the committed R391 and R395 full-split
records (exact McNemar overall and on the same knowledge-update stratum) and recomputes cost:
treatment 401/500 = 0.8020 against baseline 386/500 = 0.7720, 380 both-correct, 6
baseline-only, 21 treatment-only, +3.00pp, p = 0.0059; stratum 0.9359 against 0.8590 (+7.69pp,
p = 0.0703); LLM CNY 2.8649 against 2.4588, no embedding. The recorded CNY 0.4061 gap is a
warm-cache carry-over rather than an arm cost: R391 repeated the prompts of the earlier R390
100-task window-unit dispatch on the same fixture head (84 of 100 prompt hashes match, and
302,461 of its 317,309 cached tokens sit in the first 100 tasks), so the R397 placement gate
re-prices every cached prompt token at the miss rate (cold CNY 2.7946 against 2.8730, +2.8%;
prompt tokens +0.94%, completion +7.51%). The manifest
promotes `longmemeval-s` to the polarity arm with R395 provenance and the full-split binding
moves to the R395 record.

## R396 - The prefilter projection gate

`memory-prefilter-projection-gate.ts` prices the two semantic options from committed records
without a model call. On LongMemEval-S at K=16 the R394 prefiltered arm (`paidTotal` CNY 5.5809)
projects to CNY 1.5366 of embedding (3,073,069 tokens) and CNY 4.0091 total for a 4.11pp
coverage loss: saving CNY 1.5718 = 28.16%, but `paidTierGainSignificant` is false (p = 0.1214)
and `cheaperTierWorthPaying` is false. On LoCoMo the R392 lexical default trails the R384 hybrid
by 4.99pp and the largest prefilter saving at K=4 is CNY 0.1945 = 4.98% of the full pool total
(CNY 3.9067), below the 5% share threshold; K = 4/8/16/32 project CNY 0.0107/0.0213/0.0421/
0.0831 of embedding and total CNY 3.7122/3.7228/3.7436/3.7846. The gate's verdicts therefore
report `semanticArmTrailsDefault = true`, `maxSavingBelowOneCny = true`,
`maxSavingShareBelowThreshold = true` and `paidPrefilterJustified = false`; the product keeps the
lexical defaults and a semantic prefilter stays an optional measured arm.

## R397 - The polarity placement ablation and the cache-provenance correction

`memory/polarity-read.ts` gains `polarityTailFrame` and `polarityAppendPack`: the same guard that
decides whether a frame applies now decides whether the frame is appended below the notes instead of
prefixed above a reordered head. The new preset `cortex-notes-window-stem-time-polarity-tail` keeps
the LongMemEval-S window default and turns this on (`polarityRead: 'tail'`, `read=polarity-tail` in
the limitation line). `CortexArmPreset.polarityRead` is now `'head' | 'tail'`; the R395 preset keeps
`'head'`.

The paid full-split tail arm (run 51458159914, deepseek-flash, judge on, same fixture sha256
`fbad039f...`, ceiling 1,500 calls / CNY 8) answered 394/500 = 0.7880 against the R391 default's
386/500 = 0.7720 (+1.60pp, 19 gained and 11 lost, exact McNemar p = 0.2005) and against the R395 head
arm's 401/500 = 0.8020 it trails by 1.40pp (p = 0.1892). The head-minus-tail difference is the
ordering's share: the frame line alone contributes +1.60pp, ordering the frame-matching notes in front
of it contributes the remaining +1.40pp. On the 78 knowledge-update tasks the tail arm is 72/78 =
0.9231 against 67/78 = 0.8590 (+6.41pp) and the head arm remains best at 73/78 = 0.9359.

`memory-polarity-placement-gate.ts` pairs the three records and records a correction to the R395
cost note. R391's record carried 317,309 cached prompt tokens, but 302,461 of them sit in the first
100 tasks, and 84 of those 100 prompts are byte-identical to the R390 100-task window-unit dispatch
(276,093 cached tokens on those prompts): the cache was warmed by the earlier run, not earned by the
arm. Re-pricing every cached token at the miss rate gives cold CNY 2.7946 for R391, 2.8730 for the
head arm (+2.8%) and 2.8428 for the tail arm (+1.7%), with prompt tokens +0.94% and completion tokens
+7.51%. The recorded CNY 0.4061 gap was therefore a warm-cache carry-over, not the head frame
invalidating a cache; the tail arm's recorded CNY 1.1318 bill is the reverse carry-over (its pack
prefix is the default arm's, so 86.3% of its prompt tokens were cache hits), not a price claim.


## R398 - The LoCoMo read-side polarity gate and why the LongMemEval-S read does not transfer

`memory-locomo-polarity-gate.ts` (schema `microglia.memory-locomo-polarity-gate/1`, metric
`memory-locomo-polarity@read-policy/1`) replays `polarityReadPack` (head) and `polarityAppendPack`
(tail) over the 1,542 answerable LoCoMo packs recorded by the R392 window arm. The head-policy
reading collapses: top-1 491 to 103, top-3 610 to 257, MRR 0.3615 to 0.1732, 52 rows improved and 520
worsened; the tail policy leaves the order byte-identical and the ranks unchanged. The gate records
the line statistics (16,527 dated lines, 1,542 frames injected), the per-category top-1 table and
10 recomputable verdicts, and its derivation reads the official `locomo-full.json` and the R392
record (both hashed in the fixture). The reading is a rank readout, not an answer accuracy; the
444 answerless/adversarial rows are outside the gate.


## R399 - The zero-call premise gate: which model-free features see an unanswerable question

`memory-locomo-premise-gate.ts` (schema `microglia.memory-locomo-premise-gate/1`, metric
`memory-locomo-premise@zero-call-support/1`) reads all 1,986 R392 window-arm items (1,540 answerable,
446 adversarial) and derives eight integer/boolean features per item from the rendered pack, the
question, the recorded reply, the two participant names and the fixture's `adversarial_answer`:
support hits/terms, grounded hits/terms, named speaker, subject mismatch, reply abstains (the
official category-5 phrase test), and reply matches adversarial. The record computes exact rational
rank AUCs with cross-multiplied hits/terms (ties count one half), two strata summaries, and three
fixed a-priori abstain rules priced against recorded correctness. The module exports
`locomoPackTurns` (splits a rendered window pack into `[D#:# @ ...] speaker: text` turns) and
`locomoPremiseFeatures` so the derivation and the tests share one implementation. The attribution
feature is the only one that lifts (AUC 0.7258, flag rate 68.6% against 23.4%, net +58 correct);
support (0.5454) and grounding (0.5647) are rejected as thresholds. The record is recomputed byte
for byte by `--check`; the fixture hashes both the official `locomo-full.json` and the R392 record.


## R400 - The completion gate: how far local expansion gets on recorded LoCoMo packs

`memory-locomo-completion-gate.ts` (schema `microglia.memory-locomo-completion-gate/1`, metric
`memory-locomo-completion@evidence-expansion/1`) reads all 1,986 R392 window-arm items and derives
per-row evidence references, malformed tokens, missing references, three same-session neighbour
expansions (offsets 1, 2, 4, cap 32 turns, ranked by distance to any retrieved turn), a whole
adjacent-session expansion (sessions immediately before and after each retrieved session), and the
question-term lexical ceiling. `locomoCompletionFeatures` is the shared implementation used by the
derivation and the tests; it takes the rendered pack, the question, the speaker names, the official
evidence list and the conversation's turn map. The record groups rows into four coverage buckets
(all 1,684 at 0.5724, partial 167 at 0.3473, none 131 at 0.1756, no-evidence 4), five category rows,
three neighbour policies with recovered share, added turns/chars, gold added and precision, the
adjacent-session expansion and the lexical ceiling, plus a +4.51pp completion headroom. The gate
rejects post-hoc expansion (recover share at most 17.3%, precision at most 0.23%, 1,625-4,092
characters added per question) and keeps twelve recomputable verdicts.


## R401 - The premise check: one read on the rows the attribution rule flagged

`memory-locomo-premise-check.ts` (schema `microglia.memory-locomo-premise-check/1`, metric
`memory-locomo-premise-check@read-policy/1`, probe schema `microglia.memory-locomo-premise-probe/1`)
takes the 667 R392 rows the R399 attribution rule flags (306 adversarial / 361 answerable) and asks
one question per row: do the remembered turns support the question's premise? `premiseCheckEvidence`
picks the top two turns by shared-stem count against the question (speaker names removed, document
order for ties) and truncates each to 400 characters; `buildPremiseCheckPrompt` emits the question,
the evidence and one line requiring "SUPPORTED" or "UNSUPPORTED"; `parsePremiseCheckLabel` maps a
free-form reply to `supported` / `unsupported` / `unparsed` with UNSUPPORTED checked first so
"UNSUPPORTED" cannot parse as "SUPPORTED". `premiseProbeTotals` prices a probe at the committed rate
card (peak and off-peak bands), and `buildPremiseProbeRecord` enforces the ceiling, the planned
count, prompt hashes and label parsing before any result can be recorded. The paid run cost CNY
0.1591 (667 calls) and its result feeds `memory-locomo-premise-check-gate.json`; the record keeps
both rules side by side (attribution +58, LLM check +117, better by 59; recall 0.9902, precision
0.5270), the +14.05pp ceiling and the 98.92% share of it captured. Eleven recomputable verdicts;
the fixture hashes the R392 record and the R401 probe record.


## R402 - The validity interval gate: deletion policies priced against dated notes

`memory-validity-interval-gate.ts` (schema `microglia.memory-validity-interval-gate/1`, metric
`memory-validity-interval@write-deletion-cost/1`) parses dated notes from the two committed rendered
pack sets (LongMemEval-S `- [YYYY/MM/DD ...]` lines, LoCoMo `[D#:# @ ...]` markers) and matches them
to the question's content-word stems (`valueMatches` for the gold value, speaker names removed).
`validityNotes` returns the parsed turns with timestamps, `validityQuestionTerms` the stem set, and
`validityRowOf` the per-row flags (`goldPresent`, `goldInLatest`, `goldInOldest`, `goldOnlyOlder`,
`goldOnlyNewer`). The readings price a latest-only deletion policy and an oldest-only deletion policy
against the recorded correctness on both lanes: LongMemEval-S retains 314 / 265 of 401, LoCoMo 812 /
803 of 1,047; the interval reading retains all. Ten recomputable verdicts, and the fixture hashes
the R395 and R392 records plus both official fixtures.


## R403 - The hybrid-polarity gate: pairing three LongMemEval-S arms on one fixture

`memory-hybrid-polarity-gate.ts` (schema `microglia.memory-hybrid-polarity-gate/1`, metric
`memory-hybrid-polarity@paired-accuracy-cost/1`) joins the R391 lexical, R394 hybrid and R395
polarity records item by item on 500 tasks, joins question types from the official fixture,
recomputes the three exact McNemar tables and prices each arm's recorded and cold-adjusted LLM bill.
`buildMemoryHybridPolarityGate` emits per-arm accuracy and bills, the three pairings, six
question-type strata and a cost block (embedding bill, surcharge, multiple, embedding share).
Eleven verdicts hold: polarity beats hybrid and lexical, the polarity-over-hybrid and hybrid-over-
lexical gaps are not significant, polarity-over-lexical is (p=0.0059), hybrid pays for embedding and
polarity costs less. `hybridPolaritySourceOf` and `--check` rebuild the record byte for byte from
the fixture, which hashes the three arm records.


## R404 - The premise rescue: a named-participant read for the flagged LoCoMo rows

`memory-locomo-premise-rescue.ts` (schema `microglia.memory-locomo-premise-rescue/1`, probe schema
`microglia.memory-locomo-premise-rescue-probe/1`, metric
`memory-locomo-premise-rescue@read-policy/1`) re-reads the 575 rows the R401 check flagged. The
prompt names the participants the question mentions and shows only turns those participants spoke
whose content stems overlap the question's remainder (`rescueEvidence`, ranked by overlap then
index, top two, 400 characters); `rescueNamedSpeakers` finds the named speakers case-insensitively.
The paid probe is a separate record (`bin/memory-locomo-premise-rescue.ts --run --record`, then
`--derive`, then `--check`), gated at 700 calls and CNY 2 per run. `memory-locomo-premise-rescue-gate.json`
hashes the parent fixture and the probe; eleven verdicts recompute the +161 delta, the 145 kept rows
(29 adversarial, 116 answerable, net +44 over the parent) and the CNY 0.1224 probe cost.


## R405 - The validity interval field: writing intervals into the rendered pack

`memory/validity-interval.ts` is the write-side primitive: `validityFieldsFor` groups entries by key,
orders distinct timestamps and gives each entry `validFrom` (its timestamp) and `validTo` (the next
distinct timestamp, `null` for the newest); `formatValidityField` renders `valid_from=…,valid_to=…|open`.
`memory-validity-interval-field-gate.ts` (schema `microglia.memory-validity-interval-field-gate/1`,
metric `memory-validity-interval-field@write-render-cost/1`) annotates every note that matches the
question terms (`validityNotes` + `validityQuestionTerms`, at least two stems, one when only one) with
the suffix, keeps every row in place (`stripValidityAnnotations` restores it byte for byte), and
prices the growth at the peak miss rate. `bin/memory-validity-interval-field-gate.ts --derive` builds
the fixture and record from the two committed rendered pack sets; nine verdicts hold and the upper
bound is CNY 2.1089 for 976,233 extra characters.


## R406 - The LoCoMo citation gate: what evidence the rendered pack drops

`memory-locomo-citation-gate.ts` (schema `microglia.memory-locomo-citation-gate/1`, metric
`memory-locomo-citation@evidence-recall/1`) maps each official LoCoMo evidence id (`D#:#`) to the
rendered pack of the R392 arm and records whether it is present, per question and per category. For
missing evidence it adds two descriptors computed after speaker-name removal: whether the turn shares
zero content stems with the question (`missingZeroOverlap`) and whether the question names the turn's
speaker (`missingNamedSpeaker`). `bin/memory-locomo-citation-gate.ts --derive` joins the R392 record
with the official fixture and emits the gate fixture; twelve verdicts hold (aggregate recall 0.8131,
multi-hop 0.6346, open-domain 0.4700, missing accuracy gap 16.67pp on category 1, 64.71% zero-overlap
and 82.66% named-speaker among missing turns).


## R407 - The combined arm preset: prefiltered hybrid retrieval with the polarity read

`CORTEX_ARM_PRESETS` carries one more entry, `cortex-notes-window-stem-time-hybrid-pre32-polarity`:
the window default, stemming, concise style, normalised time, semantic retrieval (`embedding-3`,
weight 0.5), the lexical top-32 prefilter and the head polarity read. It is the only preset that
composes both measured halves; the other semantic preset remains `cortex-notes-window-stem-time-hybrid-pre32`.
The full-split LongMemEval-S record is `eval/results/poc-memory-lane-full-lme-window-hybrid-pre32-polarity-r407.json`
(401/500, CNY 2.4869 LLM + CNY 3.1084 embedding; `--check` replays it byte for byte given the full
fixture). `memory-lane-recall.test.ts` counts the preset list against the lexical defaults.


## R408 - The combined-arm gate: what the second half adds on top of the polarity default

`memory-combined-arm-gate.ts` (schema `microglia.memory-combined-arm-gate/1`, metric
`memory-combined-arm@add-on-accuracy-cost/1`) joins the R391 lexical, R394 hybrid, R395 polarity and
R407 combined LongMemEval-S records item by item on the same 500-task fixture, recomputes the three
combined-arm exact McNemar tables, six question-type strata and each arm's recorded and
cold-adjusted LLM bill beside its embedding bill. `bin/memory-combined-arm-gate.ts --derive` writes
`eval/fixtures/memory-combined-arm-gate.json`; `--check` rebuilds `poc-memory-combined-arm-gate-r408`
byte for byte. Twelve verdicts hold: the combined arm ties polarity (382/19/19/80, p=1.0000), does
not beat hybrid significantly (p=0.3593), beats lexical (p=0.0315), costs 1.9531x polarity, and its
embedding tokens match the hybrid arm exactly, so the shipping default stays lexical plus polarity.


## R409 - Entity-bridge projection gate

`eval/memory-locomo-bridge-projection.ts` projects a one-hop entity bridge over a recorded pack
without a model or embedding call. The rendered pack markers name its anchor turns; other turns of
the conversation are ranked by shared content stems with the anchors (speaker names excluded) and
the top `topK` (2) form the bridge; a missing official citation in that set is recovered. The gate
records per-category recall before and after, the multi-hop zero-overlap and named-participant
recovery, a character and peak-rate CNY upper bound, and the registered promotion floors. On the
R392 record it recovers 9 of 526 missing citations (2 of 209 zero-overlap) at a CNY 3.3516 upper
bound, below the floors, so no paid bridge arm is justified. `eval/bin/memory-locomo-bridge-projection.ts`
derives the fixture from the R392 record and the official LoCoMo fixture and recomputes the record
byte for byte.


## R410 - Validity-field read preset and its paired gate

`eval/memory-validity-pack.ts` holds the read-side span renderer shared by the R405 cost gate and
the R410 arm: `validityFieldAnnotatedPack` appends ` [valid_from=...,valid_to=...]` to every
question-matching dated note of a rendered pack and `stripValidityAnnotations` restores the input
byte for byte. A cortex arm opts in through the `validityField` preset dimension; the R410 preset
`cortex-notes-window-stem-time-polarity-validity` keeps the polarity window default and adds the
span, deriving the LoCoMo speakers from the task history when the lane is `locomo10`.
`eval/memory-validity-arm-gate.ts` pairs the R395 default and R410 record on the same 500 tasks,
computes the exact McNemar table, six question-type strata and the recorded and cold-adjusted LLM
bills, and applies the pre-registered promotion rule. On these records the span loses 1.40pp
(p = 0.2295) for CNY 0.0835 recorded (CNY 0.2297 cold), so the lane default stays the polarity arm
and the preset remains an explicit ablation.

## R411 - Coverage-ceiling oracle projection gate

`eval/memory-locomo-coverage-ceiling-gate.ts` reads the R406 citation-gate fixture and projects an
oracle ceiling: every row missing at least one official citation is reassigned its category's
complete-citation accuracy, and the mean of projected rows bounds what perfect citation coverage
could reach. The config registers `splitTasks=1986`, `maxProjectedGainPp=5` and the external
`sotaReferenceAccuracy=0.947`; no model or embedding is called. On the R406 rows the projection is
1,128.9139/1,986 = 0.5684 against a base of 1,047/1,986 = 0.5272 (+4.12pp), 37.86pp below the
reference. Eight verdicts hold (`rowsAligned`, `baseMatchesRecordedScore`,
`everyMissingRowProjected`, `projectedCeilingAboveBase`, `projectedGainBelowFivePoints`,
`projectedCeilingBelowSixtyPercent`, `projectionBelowSotaReference`, `replicationVerified`).
`eval/bin/memory-locomo-coverage-ceiling-gate.ts --derive` writes the fixture from the R406 fixture
and record; `--check` rebuilds `poc-memory-locomo-coverage-ceiling-gate-r411` byte for byte.

## R412 - Rescue policy productization and error-budget gate

`memory/premise-rescue.ts` owns the pure product-side rescue policy: `premiseRescueNamedSpeakers`
finds named participants, `selectPremiseRescueEvidence` ranks that participant's turns by shared
question stems with document order for ties and truncates them to two turns of 400 characters,
`buildPremiseRescuePrompt` renders the exact binary check prompt, `parsePremiseRescueLabel` parses
leading SUPPORTED/UNSUPPORTED letters, and `premiseRescueReleasesAbstention` releases only on
SUPPORTED. R401's parser and R404's evidence/prompt/rule now call this module, so the evaluation and
the shipped surface cannot drift. `eval/memory-locomo-rescue-product-gate.ts` joins the R399 premise
fixture, R406 citation fixture, R401 check fixture and R404 rescue fixture over all 1,986 rows,
recomputes the base/final error budget (adversarial, answerable-complete, answerable-missing), the
policy's gains/losses/precision and the layered CNY cost, and checks ten verdicts. On the committed
fixtures the final split is 1,208/1,986 = 0.6083, and the residual error budget is 410 answerable
complete-citation errors, 219 answerable missing-citation errors and 149 adversarial errors.
`bin/memory-locomo-rescue-product-gate.ts --derive` rebuilds the joined fixture from the four
upstream fixtures, and `--check` rebuilds `poc-memory-locomo-rescue-product-gate-r412` byte for byte.

## R413 - Staged read policy in the dispatch loop

`memory/premise-rescue.ts` is the single implementation of the staged policy: `premiseAttributionFlag`
decides whether a question names exactly one participant while the best shared-stem speaker is
someone else, `selectPremiseCheckEvidence` renders the all-speaker check evidence, the rescue
evidence selection helpers serve the second stage, `buildPremiseCheckPrompt` and the rescue prompt
builder render the two probes, `parsePremiseRescueLabel` parses SUPPORTED/UNSUPPORTED, and
`premiseRescueOutcome` maps `(flagged, checkLabel, rescueLabel)` to `outside`, `released` or
`abstained`. R399 and R401 import these functions rather than maintaining copies.

`eval/memory-lane-dispatch.ts` adds an optional `readPolicy` (`'premise-rescue'`) validated as
LoCoMo-only, no judge, concurrency 1. The sequential loop answers first, evaluates the attribution
flag on the rendered pack turns, and on a flagged row sends the check probe under the call/cost
reservation with a 16-token cap; only an UNSUPPORTED label sends the rescue probe. Truncation keeps
the staged prefix and marks the item `incomplete`, so `verdicts.readPolicyComplete` is false when a
ceiling stopped the wave mid-policy. `item.rescue` records each stage's turn, prompt hash and
label; totals and the seventh output line aggregate flagged, check, rescue, released, abstained and
incomplete counts; replay rebuilds the raw stages from the record and reproduces the record byte for
byte. Records written before the field omit it and remain identical. The CLI gains `--read-policy`
and the `memory-lanes.yml` workflow gains a `read_policy` input; tests cover full staged runs,
truncations, validation errors, and a paid loopback dispatch replayed byte for byte. Coverage of
the dispatch module reaches 100% on statements, branches, functions and lines.

`eval/memory-locomo-rescue-dispatch-gate.ts` (schema
`microglia.memory-locomo-rescue-dispatch-gate/1`, metric
`memory-locomo-rescue-dispatch@staged-policy/1`) joins the R399 premise, R401 check, R404 rescue
and R412 product fixtures and their records, recomputes the staged outcomes, counts, error budget
and layered cost, and checks eleven verdicts. On the committed fixtures the staged final is
1,208/1,986 = 0.6083 against 1,047/1,986 = 0.5272, with 145 released, 430 abstained and zero
incomplete rows. `bin/memory-locomo-rescue-dispatch-gate.ts --derive` writes the joined fixture and
`--check` rebuilds `poc-memory-locomo-rescue-dispatch-gate-r413` byte for byte.

## R414 - Staged replay record and per-call probe thinking

`eval/results/poc-memory-lane-full-locomo-staged-r414.json` is the first real dispatch record
carrying `readPolicy: premise-rescue`: 1,986 rows, `stop: completed`, 2,653 calls, USD 0.5017 /
CNY 3.6122 (92.5% prompt-cache hits), base 1,033/1,986 = 0.5201. Every one of the 667 check replies
was empty (`checkUnparsed=667`), so no rescue call ran and the staged outcome stayed outside. The
cause is that `LlmClientOptions.thinking` defaults to unset (provider default, which currently
thinks) while the R401/R404 probe CLIs explicitly set `thinking: 'off'`; a 16-token cap is
consumed by thinking before content.

`LlmClient.chat(prompt, maxTokens, temperature, thinking?)` now accepts a per-call thinking mode
that overrides the client option for that call only; `budgetedChat` forwards it, and the dispatch
read policy passes `'off'` for the check and rescue probes while answers and judges keep the
client default. The loopback provider test asserts the request bodies: stage calls carry
`thinking: {type: 'disabled'}`, answer calls omit the field. This preserves the R392 answer
protocol byte for byte while making the one-word probes usable under a thinking-by-default
provider.

## R415 - Raw-evidence and governance contrast gate

`eval/memory-locomo-raw-evidence-gate.ts` (schema
`microglia.memory-locomo-raw-evidence-gate/1`, metric
`memory-raw-evidence@governance-contrast/1`) is a zero-call gate over three substrates for the
gold-answer lexical availability of the full LoCoMo split. Each row records category, adversarial
flag, whether the base and staged records answered it, whether the citation was missing, the count
of content-word gold stems, and how many of those stems appear in the governed rendered pack
(`packHits`), the official LoCoMo evidence turns (`rawEvidenceHits`) and the raw transcript
(`rawTranscriptHits`), plus the row's relative-time flag and rendered turn counts (packTurns,
datedTurns). The module validates every field, computes per-substrate availability at the declared
0.5 threshold, per-substrate oracle accuracy and headroom, the union oracle, category and temporal
slice readings, the residual error split, and twelve verdicts, of which `replicationVerified` joins
the rest.

The readings show the governed pack covers 1,402/1,535 = 0.9134 of answerable rows (oracle 0.8701,
+26.18pp over the staged 0.6083), ahead of the official evidence turns at 0.7121 and the raw
transcript at 0.8521. The official evidence turns add zero rows beyond the pack; the raw transcript
adds 45. On the 717 relative-time rows the pack is available on 541 against 459 raw-transcript and
329 evidence-turn rows, and all 159,420 rendered turns carry a dated marker. Of 778 staged errors,
585 have a substrate-available gold and 193 do not (151 of those have no content-word gold), so
reading and selection dominate the residual error budget.

`bin/memory-locomo-raw-evidence-gate.ts --derive` reads the official fixture, the R392 full-split
record and the R413 staged fixture/record, and writes the 1,986-row fixture; `--check --record
poc-memory-locomo-raw-evidence-gate-r415` rebuilds the record byte for byte. The gate is exported
from `eval/index.ts`, wired into the `check` chain and the CI and host-arm workflows.

## R416 - Read-residual taxonomy gate

`eval/memory-locomo-read-residual-gate.ts` (schema
`microglia.memory-locomo-read-residual-gate/1`, metric
`memory-locomo-read-residual@error-taxonomy/1`) classifies each recorded residual row into one of
ten exclusive buckets from its staged outcome, adversarial flag, base-correct verdict and lexical
reply/gold relation: policy losses first (base correct, outcome abstained), then for base-wrong
answerable rows goldless, abstention wording, exact gold substring, >= 0.5 gold-stem share,
partial stems, no stems, and for adversarial rows unflagged / released / outside. The module
validates every row field and the outcome-consistency invariant, computes bucket counts, shares,
pack-available counts, per-category splits and residual levers, and checks twelve verdicts. The
committed record reads: residual 778 = 86 policy losses + 9 exact substring + 80 majority stems +
187 partial + 239 none + 24 abstentions + 4 goldless + 117 unflagged + 29 released + 3 outside,
with 520 residual rows carrying pack-available gold (0.6684) and 226 missing citations.
`bin/memory-locomo-read-residual-gate.ts --derive` reads the official fixture, the R392 base
record, the R413 staged fixture/record and the R415 raw-evidence fixture/record; `--check`
rebuilds `poc-memory-locomo-read-residual-gate-r416` byte for byte.

## R417 - Answer-shaping post-processing gate

`eval/memory-locomo-answer-shaping-gate.ts` (schema
`microglia.memory-locomo-answer-shaping-gate/1`, metric
`memory-locomo-answer-shaping@postprocess-ablation/1`) re-scores recorded replies under two fixed
lexical shapers against the official LoCoMo item metric and the 0.5 threshold: `firstClause`
keeps the text before the first clause separator (`;`, em dash, spaced hyphen), and `monthYear`
replaces a reply containing a `Month YYYY` span with its first such span. Abstained rows keep
their staged abstention verdict. On the 1,986 rows the identity control reproduces the R413 staged
1,208/1,986 = 0.6083, `firstClause` is neutral (1,208, +1 gain / -1 loss), and `monthYear` reaches
1,221/1,986 = 0.6148 (+13: 17 gains and 4 losses, all inside 180 matched rows and all in category
2, where 184 becomes 197 and 176 rows match). The gap to the 0.9470 reference narrows from 33.87
to 33.22 points. `bin/memory-locomo-answer-shaping-gate.ts --derive` writes the 1,986-row fixture
from the R392 replies and R413 outcomes; `--check` rebuilds
`poc-memory-locomo-answer-shaping-gate-r417` byte for byte. No model, embedding or network call is
made.

## R418 - Staged replay record: premise-rescue runs end to end

`eval/results/poc-memory-lane-full-locomo-staged-r418.json` is the paid full-split record of the
R414 fix (run `51696881768`, commit `afe9112d`, `memory-lanes.yml`, 3,400-call / CNY 26 ceiling,
concurrency 1, no judge). The record keeps the dispatch schema unchanged; every item carries
`answer`, the parsed `rescue.check` and `rescue.rescue` stages with prompt hashes and usage, the
`outcome` (`outside`, `released`, `abstained`) and the recomputed correctness. `readPolicy` totals
read flagged 667, checkSupported 89, checkUnsupported 578, checkUnparsed 0, rescueSupported 144,
rescueUnsupported 434, rescueUnparsed 0, released 144, abstained 434, incomplete 0; all five
verdicts hold. The answer arm is the same protocol as R392 (default thinking, 4,096-token cap),
the probes run with per-call `thinking: 'off'` and a 16-token cap.

The record measured 1,195/1,986 = 0.6017 (`metricMean` 0.5745) for 3,231 calls, CNY 6.4382; the
answer calls alone cost CNY 5.9184 and the policy CNY 0.5198. 88.05% of calls fell in the peak
band, which explains the bill against R414's all-off-peak CNY 3.6122. With the recorded replies
scored without policy the same sample reaches 1,031 = 0.5191, so the staged policy adds 164
correct (+8.26pp): 251 adversarial rows gained by two-stage abstention against 87 answerable rows
lost (flagged, both probes unsupported). R413's counterfactual 1,208 is computed on R392's replies
(base 1,047) and differs by sample drift, not by policy: check/rescue counts are 89/578/144/434
against 92/575/145/430. The record replays locally with
`pnpm eval:memory-lane-dispatch -- --check --record poc-memory-lane-full-locomo-staged-r418
--fixture full --fixture-dir <full fixtures>`. The policy stays opt-in until a promotion gate.

## R419 - Read-policy promotion gate: a registered decision rule over per-row outcomes and tokens

`eval/memory-locomo-read-policy-promotion-gate.ts` (schema
`microglia.memory-locomo-read-policy-promotion-gate/1`, metric
`memory-locomo-read-policy@promotion-decision/1`) turns the R418 staged record plus the LoCoMo
full fixture into 1,986 rows. Each row carries the category, the recomputed no-policy base verdict
from `locomoItemMetric`, the recorded staged verdict, the check/rescue labels and outcome, the
answer band and usage, and the policy peak/off-peak usage. `--derive` writes
`eval/fixtures/memory-locomo-read-policy-promotion-gate.json`; `--check` rebuilds
`poc-memory-locomo-read-policy-promotion-gate-r419` byte for byte. The readings compute the paired
2x2, `exactMcNemarP` (binomial tail in log space, rounded to six decimal places of scientific
notation for byte stability), per-category gains/losses/net, answerable and adversarial deltas,
warm and cold bills through `eval/cost.billOf` with prompt cache priced at the miss rate for cold,
and the eight registered criteria whose conjunction yields `promote`, `conditional` or `hold`.
Validation enforces the staged invariants row by row (label/outcome agreement, final verdict from
outcome and category 5, zero policy usage on unflagged rows). The module and its record tests
cover 100/100/100/100.

## R420 - Read-policy residual gate: turn-feature derivation and counterfactual refinements

`eval/memory-locomo-read-policy-residual-gate.ts` (schema
`microglia.memory-locomo-read-policy-residual-gate/1`, metric
`memory-locomo-read-policy@residual-diagnosis/1`) replays the R418 rows and adds the pack turn
features the refinements read: the max/sum/count of question-stem overlap per speaker from
`locomoPackTurns` with `contentWords` and `stemToken`, full lexical attestation of the reply in
the pack, reply content-word count, the `selectPremiseRescueEvidence` turn count (capped at the
product two-turn limit) and how many reply stems appear in that evidence. Validation enforces
the staged invariants, zero features on unflagged rows, the two-turn evidence cap and the reply
coverage bounds. Readings produce the five-bucket residual partition, the 12-cell decision table,
stage counts, flag precision/recall, the flag-set oracle, and the eleven-row refinement table
(identity, five flag refinements, five release refinements) scored counterfactually against the
recorded labels; `bestRefinementDelta` is compared with `refinementHeadroomShare` of the oracle
gain. `--derive` writes `eval/fixtures/memory-locomo-read-policy-residual-gate.json`; `--check`
rebuilds `poc-memory-locomo-read-policy-residual-gate-r420` byte for byte. The module and its
record tests cover 100/100/100/100.


## R421 - Read-policy headroom gate: zero-call evidence-visibility accounting for the 667 flagged rows

`eval/memory-locomo-read-policy-headroom-gate.ts` (schema
`microglia.memory-locomo-read-policy-headroom-gate/1`, metric
`memory-locomo-read-policy@evidence-headroom/1`) replays the R418 flags and asks, for the 87
policy losses, whether the gold answer stems are visible in the rendered pack and in the
evidence windows the check and rescue stages actually read. Visibility is computed with the
product stemmer: a row's gold stems match a window when any gold stem equals a stem of the
selected turn text. Current limits are two turns at 400 characters; the wider trial registered
for R422 is four turns at 300 characters, any speaker for the check and named-only for the
rescue. The probe plan prices the 434 R418 abstained rows through the product prompt builders:
434 check prompts plus at most 434 rescue prompts, 868 calls, worst case CNY 2.4947 at peak
rates, expected CNY 0.40-0.90, inside a 900-call / CNY 3 ceiling. Readings publish the
stratum counts (loss 87, gain 251, abstained answerable wrong 72, released 144, outside 89),
gold-pack visibility (81 of 87), current visibility (check 31, rescue 25, either 36), wider
visibility (check 38, rescue 47, either 53), the newly exposed rows (check 7, rescue 22, either
17), the rows still unseen even wider (34) and the pre-registered thresholds (losses <= 77 to
qualify as precision-candidate, <= 43 for the halving target). `--derive` writes
`eval/fixtures/memory-locomo-read-policy-headroom-gate.json`; `--check` rebuilds
`poc-memory-locomo-read-policy-headroom-gate-r421` byte for byte. The module and its record
tests cover 100/100/100/100.


## R422 - Evidence-widened read-probe gate: wider evidence recovers 27 losses for 3 gains

`eval/memory-locomo-read-policy-evidence-gate.ts` (schema
`microglia.memory-locomo-read-policy-evidence-gate/1`, metric
`memory-locomo-read-policy@evidence-widened-probe/1`; probe schema
`microglia.memory-locomo-read-policy-evidence-probe/1`, metric
`memory-locomo-read-policy@evidence-probe/1`) owns the wider evidence selection and the gate.
`selectPolicyEvidence` ranks pack turns by shared stemmed question words after participant name
stems are removed, keeps only turns with positive overlap, ties by document order, optionally
restricts to the named participant's turns, and truncates to the registered four turns x 300
characters. The probe record stores each reply, prompt digest, tokens, band and call count;
totals, ceiling and plan verdicts recompute from items. The gate joins the 434 re-probed rows
with the 233 untouched flagged rows into the 667-row policy, prices the paired 2x2 against
staged and base, checks nine criteria and yields `promote`, `precision-candidate` or `hold`.
The paid probe ran as workflow run `51722023817`: 864 calls, 434 check + 430 rescue items,
40 supported / 824 unsupported / 0 unparsed, USD 0.0388 = CNY 0.2794 all off-peak. The price
is final 1,219/1,986 = 0.6138 (+24 over staged, +188 over base): losses 60 (from 87), gains 248
(from 251), paired vs staged 27 new-only / 3 staged-only (p=8.43e-6), per-category loss shares
all inside 0.20 (cat1 0.1034, cat2 0.041, cat3 0.1724, cat4 0.0541). Decision:
`precision-candidate`, failing `lossesHalved` (60 > 43) and `perCategoryNetNonNegative`
(cat1 -12, cat2 -8, cat3 -5, cat4 -35, cat5 +248). `--derive` writes
`eval/fixtures/memory-locomo-read-policy-evidence-gate.json`; `--check` rebuilds
`poc-memory-locomo-read-policy-evidence-gate-r422` byte for byte, and `--check-probe` replays
every prompt digest, label and total from the stored replies. The module and record tests cover
100/100/100/100.

## R423 - Answer-seeded read-policy headroom gate: seeding the ranker with the base reply

`eval/memory-locomo-read-policy-seeded-headroom-gate.ts` (schema
`microglia.memory-locomo-read-policy-seeded-headroom/1`, metric
`memory-locomo-read-policy@answer-seeded-headroom/1`) is a zero-call headroom gate over the 434
R418 abstained rows joined from the R422 fixture: loss 87, gain 251, neutral 96. The R422
question-only ranker leaves most losses invisible because the gold turn often shares no stem with
the question (for example, the question names martial arts while the gold turn says kickboxing).
`selectSeededEvidence` scores each turn by shared stems with the question (weight 1) plus shared
stems with the base reply (weight 2), drops abstention replies from seeding, keeps positive
scores only, breaks ties by document order, and truncates to four turns x 300 characters; the
rescue variant keeps only the named participant's turns. On the 87 loss rows, gold evidence is in
the pack for 85, visible to the current question-only windows for 9 check / 27 rescue / 31
either, and visible under answer seeding for 67 / 71 / 75. The 251 gain rows keep their witness
coverage (pack 243, current 179 / 14 / 185, seeded 217 / 21 / 220), so the ranker does not
silence the adversarial signal. `buildAttributionRescuePrompt` registers an attribution-strict
rescue prompt that asks whether the named speakers actually did or said what the question asks,
not whether they merely discussed it. The registered probe plan prices 434 check prompts plus at
most 434 rescue prompts: 562,263 check characters, 526,618 rescue characters, 1,728 and 1,675
maximum characters, 868 calls, CNY 2.5924 worst case at peak rates, CNY 0.30-0.70 expected,
inside a 900-call / CNY 3 ceiling. Thresholds: losses <= 50 for a candidate, <= 30 for halving,
per-category answerable loss share <= 0.20, exact McNemar p < 0.001 against base and previous,
unparsed <= 0.01 and net gain >= 164. `--derive` writes
`eval/fixtures/memory-locomo-read-policy-seeded-headroom-gate.json`; `--check` rebuilds
`poc-memory-locomo-read-policy-seeded-headroom-gate-r423` byte for byte. The module and record
tests cover 100/100/100/100.

## R424 - Answer-seeded read probe: 1,241/1,986 = 0.6249, precision-candidate

`eval/memory-locomo-read-policy-seeded-gate.ts` owns the paid probe record (schema
`microglia.memory-locomo-read-policy-seeded-probe/1`, metric
`memory-locomo-read-policy@seeded-probe/1`) and the 667-row gate (schema
`microglia.memory-locomo-read-policy-seeded-gate/1`, metric
`memory-locomo-read-policy@seeded-gate/1`). The probe sends the seeded check to the 434
abstained rows and sends the attribution-strict seeded rescue only after an UNSUPPORTED check;
the 233 staged released and outside rows keep their recorded decision. Workflow run `51727332104`
(`memory-locomo-read-policy-seeded.yml`, ceiling 900 calls / CNY 3) spent 810 calls (434 check +
376 rescue; 58 supported checks skipped rescue) with 238,057 prompt / 10,868 cached / 3,165
completion tokens, USD 0.0360 = CNY 0.2592 all off-peak; labels were 75 supported, 735
unsupported and 0 unparsed, and all four replay verdicts held. The gate recomputes the paired 2x2
against previous and base, checks eleven criteria and yields `promote`, `precision-candidate` or
`hold`. The price is final 1,241/1,986 = 0.6249 (+22 over previous 1,219, +46 over staged 1,195,
+210 over base 1,031): losses 39 (from 60 previous and 87 staged), gains 249 (from 248 and 251);
paired vs previous 1,212 both / 29 new-only / 7 previous-only / 374 both-wrong with exact
McNemar p=0.0003125512, paired vs base 992 / 249 / 39 / 706 with p=1.298743e-38. Category
readings: cat1 116->110 (-6), cat2 195->184 (-11), cat3 29->25 (-4), cat4 647->629 (-18), cat5
44->293 (+249). The decision is `precision-candidate`: `lossesHalved` (39 > 30) and
`perCategoryNetNonNegative` fail while every other criterion holds, so the default read policy
stays opt-in. `--derive` writes `eval/fixtures/memory-locomo-read-policy-seeded-gate.json`;
`--check` rebuilds `poc-memory-locomo-read-policy-seeded-gate-r424` byte for byte and
`--check-probe` replays every prompt digest, label and total from the stored replies. The module
and record tests cover 100/100/100/100.

## R425 - Scope retraction: the memory-lane scoreboard belongs to cortex

R373-R424 built and then optimised the memory lane (LoCoMo, LongMemEval) inside `eval/`. That was a scope
error and it is retracted. The ownership test this repository already states in the section above is
binding: a score from **asking the store directly** (LoCoMo, LongMemEval, a QA F1) is cortex's, and a
**task success rate at fixed model and fixed prompt** is microglia's. The lane existed to close
`public-matrix` gaps (R373); from R391 it became an optimisation target, and 52 iterations and about
CNY 150 of committed record spend (97% of the CNY 153.90 cumulative) followed it, while the last paid
experiment on microglia's own scoreboard was R323 (ALFWorld, second backbone, CNY 32.99).

The LoCoMo reading 0.6249 and cortex's LongMemEval-S 93.4-93.5 are not the same quantity on three axes:
dataset (LoCoMo 1,986 questions including 446 adversarial vs LongMemEval-S 500), scoring (the declared
F1 >= 0.5 binarisation in `memory-lane-adapters.ts` vs an official LLM judge), and read (a notes-only
closed-book prompt, "using only notes remembered from it", against a reader with a 24k-48k token
retrieval budget). Ranking the first against the second was a category error, so the `sotaGapPp` rows and
the competitor tables of R418-R424 are withdrawn; the fixtures, probes and gate records stay committed and
byte-recomputable as evidence of that lane and are handed to cortex. The default read policy was never
promoted (it is absent in the dispatch), so the product is unchanged.

**The one active scoreboard is the task-success delta at fixed model and prompt, plus cost.** Its current
readings: ALFWorld `always-in@kind+anyline` against `none` at +24.45pp (deepseek-flash) and +37.96pp
(deepseek-v4-pro) over 274 games; BIRD train out of sample at -0.71pp with the read-time filter at -0.20pp;
tau2 at a null. No further LoCoMo or LongMemEval paid probe is dispatched from this repository. The next
three lines, in the order the user fixed on 25 Dec, are: (1) ALFWorld (resolve the `retrieved` arm, add a
third backbone, lower per-game cost); (2) an nl2charts end-to-end task-success delta measured through an
external host driver in `eval/` only - **no product-side coupling to nl2charts**, which has shipped, so the
product stays scenario-agnostic and `task` stays a free-form string; (3) the cortex x microglia gain: a
paired pack-injection ablation on cortex's LongMemEval-S harness asking what the delivery layer adds on top
of 93.4.

## R426 - the ALFWorld line restarts with the flywheel's own bank

After the R425 retraction the first active line is ALFWorld, and its first question is whether the
product the flywheel actually ships - a rule bank **distilled from won episodes** by `distill.py` - pays
on the published channel. R426 registered and dispatched `banks/bank-44754440122.json` (4 entries, 1,312
rendered characters, distilled from 76 `valid_seen` wins) on `any-line`, arms `none` / `always-in`, over
the 134 held-out games; the contamination guard in `alf_dispatch.py` refuses scoring a bank on the section
its provenance names, so 274 games is unavailable for a distilled bank by construction and 134 is the whole
legitimate split.

Result: **132/134 (98.51%) against 74/134 (55.22%), +43.28pp [35.07, 51.49], p = 0.0, harm 0.0, engagement
96.27%**, bill CNY 5.2834, per-game CNY 0.0127 against 0.0267. The `public-matrix` builder now takes a
single-section entry: `buildAlfworld` keys Harness Cards by `model|sample` (so the distilled bank's card
says `eval_out_of_distribution valid_unseen (134 games)` and carries its own dispatch command) while the
two-section entries stay byte-identical; `poc-public-matrix-r426.json` adds
`alfworld/anyline-vs-none-anyline` and is checked in `pnpm check` and `host-arms.yml`. The next ALFWorld
questions are a third backbone on the distilled bank and the `retrieved` arm at a resolvable size.

## R428 - the substrate gain is read from existing records, and the adopted arm is not bought twice

The third line is the gain the delivery layer gives the memory substrate. The records already hold it:
on the LongMemEval-S notes harness - cortex storage and retrieval (`CortexJournal`, `EmbeddedMemory`,
admission gate), 500 questions, `deepseek-flash`, `judge=true`, transcript withheld - the microglia read-side
polarity pack reads 401/500 = 80.20% against 386/500 = 77.20% for the same cortex store alone (+3.00pp,
21 gains / 6 losses, exact McNemar p = 0.0059). Tail placement (+1.60pp) and the validity field (-1.40pp)
are not adopted, and hybrid retrieval plus the pack ties the polarity arm at 1.95x the bill.

The settlement for this line names what is *not* bought: a fresh paired ablation on cortex's adopted arm
(93.40%). `AssembleOptions` in cortex `db228a95` has no free-text pack field, so injection would require
changing cortex's product code (outside the handoff boundary) or patching the instrument; the full haystack
embedding measured CNY 32.6643 (R384) and the adopted arm's remaining KU errors (~10 questions) sit below
cortex's own six-question detectability floor. The contract copy in `memory/cortex-contract.ts` still
matches latest cortex field by field (`MemoryValue` 13, `Fact` 11). A next step on this line belongs on the
task-success metric (cortex as memory substrate plus microglia delivery), not on the closed read side.

## R427 - the distilled bank's second backbone is a single-section reading with its own card

R427 repeated the R426 sweep on `deepseek-v4-pro`: same bank, arms, reader, cap and 134 held-out games,
held to the off-peak band. The matrix builder gained the path as a `SINGLE_SECTION` entry (shared with
R426), so `poc-public-matrix-r427` carries the flash and pro cards side by side (`model|sample` keys) and a
contrast id suffixed `@deepseek-v4-pro`. The reading is +8.96pp [2.24, 15.67], p = 0.0118, MDE 9.81pp:
the CI excludes zero while the effect sits under the lane's resolution, so the verdict is `UNRESOLVED`
with `noise=unresolved`, not `BENEFIT`. The matrix is checked in `pnpm check` and `host-arms.yml`.


## R429 - the pro-aligned bank, its own card key, and the backbone on the training step

R429 is the first chained dispatch that names a backbone: the workflow's `distill-train` step now carries
`ALFWORLD_MODEL` from `inputs.backbone` with the provider-prefix refusal (it read no backbone before, so a
chain would have trained on flash under a pro label), and `alf_dispatch.py` accepts `--backbone` with
`--chain` (its guard read `--sweep or --games`). The matrix builder treats R429 as a third `SINGLE_SECTION`
entry; because it shares R427's model and sample, its contrast id is suffixed
`@deepseek-v4-pro-aligned` and its card key adds `|aligned`, so two 134-game pro cards do not collapse into
one command string. The reading is +0.00pp [-4.48, +3.73], p = 1.0, MDE 5.91pp: `UNRESOLVED noise=unresolved`.
The dispatch script's run poll now waits five minutes before reporting a lost dispatch (the listing lagged
R429's POST by seven minutes).


## R430 - the episodic bank, its own browser key, and a deterministic bank builder

`eval/drivers/alfworld/experience.py` turns a `--record-transcripts` training pass into a bank the lane's own
loader reads: won episodes only, sorted by gamefile (shard order cannot move the draw), `text` is the transcript
verbatim, `votes` 1, `kinds` [task_kind], `render: "transcript"` (the flag `validate_bank` requires for
multi-line entries), and `source` carries the four shard sha256s, the pass's episode/win counts, model, run id
and `train_split`. It refuses a shard without transcripts, a won episode without a trajectory, duplicate games,
a pass with no wins, another split, a bank arm, or two models; the built payload goes through
`distill.validate_bank` before it is written. No model is called in building a bank.

The treatment is the existing `retrieved` arm with `--top-k 1 --gate-kind`, so the sweep needed no driver
change: the kind gate narrows the 69-entry pool to the game's own kind and the lexical anchor ranks within it.
The matrix builder treats R430 as a fourth `SINGLE_SECTION` reading with its own `|episodic` card key
(`deepseek-flash|134|episodic`) and its own contrast id
`alfworld/retrieved-k1+kind+anyline-vs-none-anyline`; the command names the bank, the budget, the gate, the
channel and the split size.


## R432-R434 - the cortex gives the retriever its own arm

`packages/microglia/src/eval/alfworld-cortex-packs.ts` (bin `alfworld-cortex-packs.ts`) answers one question
without calling a model: if cortex's own store and lexical retriever chose the example for each game, which
entry would it pick? It writes the 69 episodic bank entries into cortex's `CortexJournal` over
`InMemoryCortexStorage` + `EmbeddedMemory` (`createKnowledgeItem`, `namespace = task kind`,
`scope: {task: 'alfworld.experience'}`, `kind: 'exemplar'`, trust 0.95, weight 0.9, fixed `PACKS_NOW`), then
searches each of the 134 held-out openings with `task = 'alfworld.experience'`, `text = opening`,
`namespace = taskKindOf(gamefile)`, `limit: 1`. The fixture carries `schema: microglia.alfworld-packs/1`,
the selector `cortex-bm25`, source sha256s, stats and one pick per game; `--check` rebuilds it and refuses a
byte of drift, and `pnpm check` + `host-arms.yml` both run it. It calls no model: the fixture is a pure
function of the bank and the openings file.

`agent.py` gains the policy-agnostic `packs` arm: at the start of each game it looks up the fixture entry by
`gamefile`, renders that one bank entry through the same `render_pack`, and ignores the observation (the
kind gate is already baked into the fixture, so `gate_kind` is recorded as null and the label carries only
`packs@<selector>` plus other moved tokens). `load_packs` refuses a wrong schema, a selector that is not a
label token, a bank sha mismatch, a split mismatch, a games count that is not 134, duplicate or empty
gamefiles and non-integer entries. `aggregate.py` learns the arm, checks that one label cannot span two pack
fixtures, and keeps pack length beside the paired reading. `alf_dispatch.py` pre-checks the fixture against
the bank and section; the workflow's twenty-sixth input is `packs` (R433), which cost `state_admissible` its
dispatch slot (it moved to `vars.ALFWORLD_STATE_ADMISSIBLE`). The workflow hands `--packs` only to the
`packs` arm; `test_cli.py::test_only_the_packs_arm_is_handed_the_packs_fixture` pins that after the first
R434 dispatch lost its retrieved shards to an unconditional pass.

The matrix builder treats R434 as another `SINGLE_SECTION` reading (`9 arms, 18 contrasts`), gives it a
`|packs` card key (`deepseek-flash|134|packs`) and suffixes its contrast ids with `@deepseek-flash-packs`
(R434 re-runs the R430 anchor in the same matrix that already carries R430). Its command names the fixture
and the three arms.


## R435 - the harm census reads the shards without calling a model

`packages/microglia/src/eval/alfworld-harm-census.ts` (bin `alfworld-harm-census.ts`) compacts the 12
archived shards of R434 into `eval/results/history/alfworld-audit-r434.json`
(`microglia.alfworld-harm-audit/1`) and derives `poc-alfworld-harm-census-r435.json`
(`microglia.alfworld-harm-census/1`) from that audit plus the R426/R434 readings. The audit rows keep
`gamefile`, `task_kind`, `won`, `calls`, `steps`, `invalid_actions`, `budget_exhausted`, `pack_chars`,
`pack_digest` and `uses_move` (any command line starting with `move `), with each shard's sha256 in
`source.shards`. The census is arithmetic: cap-sized losses, harm rows paired by gamefile, harm per
quartile of control calls, calls statistics with move use on the control-won set, move-verb win rates,
the harm share of the distilled R426 bank against both episodic arms with a two-sided Fisher exact p
and Wilson intervals, and six findings whose `holds` booleans are recomputed on every build. The
record refuses a reading that disagrees with the audit (games, wins, harmed), and `--check` rebuilds
the whole record byte-for-byte from the committed files. The command is named in `pnpm check` and in
`host-arms.yml`, which also greps the summary line and the recompute line. It calls no provider.

## R436 - re-distilling the same pass without re-driving it: the compact bank chains to its own sweep

R436 adds no module: it uses the lane's existing `--bank-only` + `--train-run-ids` path in one chained
dispatch (`alfworld.yml`: the bank job reads the earlier run's four training slices with `gh run download`,
`distill.py` writes the bank, and the sweep job takes it from the `alfworld-bank` artefact), producing
`eval/drivers/alfworld/banks/bank-51878004782.json` (6 rules, 9 calls, peak 6) and
`eval/results/history/alfworld-r436-reading.json` (paired `always-in@anyline` vs `none@anyline`, 134 games,
`+41.79pp`, harm 2.36%). In the public matrix, `ALFWORLD_R436` joins the cumulative record builder
(`buildRecord`) with `ALFWORLD_REQUIRED` pair `always-in@anyline->none@anyline`; its contrast id carries the
`@deepseek-flash-samepool` suffix and its harness card the `...|134|samepool` key with
`ALFWORLD_R436_COMMAND` (`bank_only=true`, `train_run_ids=51799345180`, `chain=true`), so it cannot collide
with R426's flash row or card. `poc-public-matrix-r436.json` is the record (9 arms / 19 contrasts / QCRI
28/28 / 7,6,6 noise / 60/63 dimensions / gaps 0 / $16.574 = CNY 119.3331 / 138,969 calls); `host-arms.yml`
checks it and greps the summary and the `samepool` row; `public-matrix-bin.test.ts` pins the row, its card,
the R426 card's unchanged command, the recompute and the wins/rate refusal (24 tests).

## R437 - the union bank: two flash passes on one training slice, one compact bank

R437 adds no package module: it reuses the chained dispatch (`--train 140 --train-run-ids 51799345180
--chain true`) and fixes the multi-run fetch in `alfworld.yml` so each run's shards land as
`train-<run>-<shard>.json` (structural + behavioural test in `eval/drivers/alfworld/test_cli.py`, 14 tests).
The distiller reads the union of distinct won games (84) and writes
`eval/drivers/alfworld/banks/bank-51885712602.json` (6 rules, 11 critique calls, peak 6); the reading is
`eval/results/history/alfworld-r437-reading.json` (paired `always-in@anyline` vs `none@anyline`, 134 games,
`+44.78pp`, harm 0.0%). In the public matrix, `ALFWORLD_R437` joins `ALFWORLD_REQUIRED` with the same
`always-in@anyline->none@anyline` pair; its contrast id carries the `@deepseek-flash-union` suffix and its
harness card the `...|134|union` key with `ALFWORLD_R437_COMMAND` (`train=140`, `train_run_ids=51799345180`,
no `bank_only`), so it coexists with R426's, R434's and R436's flash cards without collision.
`poc-public-matrix-r437.json` is the record (9 arms / 20 contrasts / QCRI 29/29 / noise 8/6/6 / 60/63
dimensions / gaps 0 / $16.9287 = CNY 121.8869 / 146,054 calls); `host-arms.yml` checks it and greps the
summary and the `union` row; `public-matrix-bin.test.ts` pins the row, its card, R436's unchanged
`bank_only` command, R426's unchanged card, the recompute and the wins/rate refusal (26 tests).

## R438 - the single-rule ablation: the union bank without its move fallback

R438 adds no code module or workflow input: it commits a derived bank
`eval/drivers/alfworld/banks/bank-51885712602-no-move.json` (R437's `bank-51885712602.json` minus entry 4,
its `move <object> to <location>` fallback; 5 rules, 1,104 rendered characters, digest `5e32cf107d47d239`)
and runs a standalone sweep (`--sweep true --rules ... --parser any-line`) so the ablated bank is paired
with its own control on the 134 held-out games. The reading is
`eval/results/history/alfworld-r438-reading.json` (paired `always-in@anyline` vs `none@anyline`: 65 vs 70
wins, `-3.73pp`, p = 0.4336, harm 16.53%). In the public matrix, `ALFWORLD_R438` joins
`ALFWORLD_REQUIRED` with the same `always-in@anyline->none@anyline` pair; its contrast id carries the
`@deepseek-flash-no-move` suffix and its harness card the `...|134|no-move` key with
`ALFWORLD_R438_COMMAND` (`sweep=true`, `bank-51885712602-no-move.json`, no `train=`), so it coexists with
R426's, R434's, R436's and R437's flash cards without collision. `poc-public-matrix-r438.json` is the
record (9 arms / 21 contrasts / QCRI 30/30 / noise 8/7/6 / 60/63 dimensions / gaps 0 / $17.4366 = CNY
125.5438 / 155,953 calls); `host-arms.yml` checks it and greps the summary and the `no-move` row;
`public-matrix-bin.test.ts` pins the row, its card, R437's unchanged `train=140` command, the recompute
and the wins/rate refusal (28 tests).

## R439 - the one-rule confirmation: the move fallback alone

R439 adds no code module or workflow input: it commits a derived bank
`eval/drivers/alfworld/banks/bank-51885712602-move-only.json` (R437's entry 4 alone, the
`move <object> to <location>` fallback; 1 rule, 361 rendered characters, pack digest
`b2cb0d0fef0a2fc`) and runs a standalone sweep (`--sweep true --rules ... --parser any-line`) so the
one-rule bank is paired with its own control on the 134 held-out games. The reading is
`eval/results/history/alfworld-r439-reading.json` (paired `always-in@anyline` vs `none@anyline`: 130 vs 71
wins, `+44.03pp`, p = 0.0, harm 1.60%). In the public matrix, `ALFWORLD_R439` joins `ALFWORLD_REQUIRED`
with the same `always-in@anyline->none@anyline` pair; its contrast id carries the `@deepseek-flash-move-only`
suffix and its harness card the `...|134|move-only` key with `ALFWORLD_R439_COMMAND` (`sweep=true`,
`bank-51885712602-move-only.json`, no `train=`), so it coexists with R426's, R434's, R436's, R437's and
R438's flash cards without collision. `poc-public-matrix-r439.json` is the record (9 arms / 22 contrasts /
QCRI 31/31 / noise 9/7/6 / 60/63 dimensions / gaps 0 / $17.7876 = CNY 128.071 / 163,102 calls);
`host-arms.yml` checks it and greps the summary and the `move-only` row; `public-matrix-bin.test.ts` pins
the row, its card, R438's unchanged `no-move` command, the recompute and the wins/rate refusal (30 tests).

## R440 - the failure contrast: the competitor's compare critique over kind-matched pairs

R440 adds no module: `distill.py --contrast` runs the competitor's `compare_existing_rules` critique
(`LeapLabTHU/ExpeL@e41ec9a2`: `SYSTEM_CRITIQUE_EXISTING_RULES_INSTRUCTION` and
`human_critique_existing_rules_template`) once per kind-matched success/failure pair, reading the task line
from the failed trajectory, re-reading the two paid training passes (`bank_only`, `train_run_ids`) and
claiming nothing in `train_run_ids` beyond the 140-game tiling check. Because the splits drive each game once,
the pairing is kind-matched across instances (successes sorted by game and cycled per kind) and the deviation
is recorded in `source.mode`. The workflow is at GitHub's 25-input cap, so `distill_kinds` and `--contrast`
share one input, `distill_mode` (`contrast`, `kinds=put,cool`, or `contrast+kinds=...`), composed by
`alf_dispatch.distill_mode_of`. The bank `eval/drivers/alfworld/banks/bank-51912525969.json` (14 rules, 5,015
rendered characters, digest `910ed28c`) is paired with its own control in `eval/results/history/alfworld-r440-reading.json`
(130 vs 77 wins, +39.55pp, p = 0.0, harm 2.42%). In the public matrix `ALFWORLD_R440` joins
`ALFWORLD_REQUIRED`; its contrast id carries `@deepseek-flash-contrast`, its card key `...|134|contrast`, with
`ALFWORLD_R440_COMMAND` (`train=140`, `bank_only=true`, `chain=true`, `distill_mode=contrast`, no sweep input).
`poc-public-matrix-r440.json` is the record (9 arms / 23 contrasts / QCRI 32/32 / noise 10/7/6 / 60/63
dimensions / gaps 0 / $18.1249 = CNY 130.4996 / 169,611 calls); `host-arms.yml` checks it and greps the summary
and the `contrast` row; `public-matrix-bin.test.ts` pins it (32 tests). Python coverage of `distill.py` stays at
99% lines and branches.

## R441 - the seeded refinement: the compare critique refining an existing bank

R441 adds no module: `distill.py --seed-bank <bank>` loads a bank through `validate_bank` (so a seed a
dispatch would refuse is refused before a critique is paid for), keeps its `text`, `votes` and optional
`kinds`, and starts `build_contrast_bank` from it so the compare prompt's `EXISTING RULES` is that bank and
its operations refine the list (peak measured from the seed). `source.seed` records the bank name, entry
count, `text_chars` and sha256, and `source.mode` becomes `kind-matched success/failure contrast seeded with
an existing bank`. `alf_dispatch.py` adds `--distill-seed`, refused without `--distill-contrast` and
`--train`, refused if the path contains `+` (it travels inside `distill_mode`), and resolved against the
checkout like `--rules`; `distill_mode_of` composes `contrast+kinds=puttwo+seed=<bank>` and the workflow
step splits on `+` (`SEED` -> `--seed-bank`). The workflow's `distill_mode` description names the third
switch and the input count stays at 25. The bank `eval/drivers/alfworld/banks/bank-51920731165.json` (18
rules, 5,054 rendered characters, digest `591ae979`) is paired with its own control in
`eval/results/history/alfworld-r441-reading.json` (132 vs 84 wins, +35.82pp, p = 0.0, harm 1.60%). In the
public matrix `ALFWORLD_R441` joins `ALFWORLD_REQUIRED`; its contrast id carries `@deepseek-flash-seeded`,
its card key `...|134|seeded`, with `ALFWORLD_R441_COMMAND` (`train=140`, `bank_only=true`, `chain=true`,
`distill_mode=contrast+kinds=puttwo+seed=eval/drivers/alfworld/banks/bank-51885712602.json`).
`poc-public-matrix-r441.json` is the record (9 arms / 24 contrasts / QCRI 33/33 / noise 11/7/6 / 60/63
dimensions / gaps 0 / $18.4703 = CNY 132.9865 / 176,319 calls); `host-arms.yml` checks it and greps the
summary and the `seeded` row; `public-matrix-bin.test.ts` pins it (34 tests). Python coverage of `distill.py`
stays at 99% lines and branches; `test_distill.py` 80 tests, `test_alf_dispatch.py` 107 tests.

## R442 - the vote-budget cull of the seeded bank

R442 adds no module: it is a data ablation (`eval/drivers/alfworld/banks/bank-51920731165-top6.json`, the six
highest-vote entries of R441's seeded bank verbatim with votes: 6 rules, 1,482 text / 1,699 rendered
characters, digest `8f3bfe33`, runtime digest `0849f0a542db154f`, sha256
`0139cb21…05c67d3`; `source.parent`, `parent_sha256`, `parent_entries` 18, `dropped_entries` 12,
`dropped_votes`, `kept_votes`, `registration` R442), pinned by `test_banks.py` (`TopVoteCullTest`, 4 tests:
verbatim top-six, provenance, 1,699 vs 5,054 rendered characters, the move-fallback rule kept). The sweep
`--sweep true --rules …bank-51920731165-top6.json --arms '["none","always-in"]' --parser any-line` is paired in
`eval/results/history/alfworld-r442-reading.json` (128 vs 73 wins, +41.04pp, p = 0.0, harm 3.17%). In the
public matrix `ALFWORLD_R442` joins `ALFWORLD_REQUIRED`; its contrast id carries `@deepseek-flash-top6`, its
card key `...|134|top6`, with `ALFWORLD_R442_COMMAND` (`sweep=true`, `rules=...+top6.json`,
`split=eval_out_of_distribution`, `split_games=134`); `poc-public-matrix-r442.json` is the record (9 arms / 25
contrasts / QCRI 34/34 / noise 12/7/6 / 60/63 dimensions / gaps 0 / $18.8257 = CNY 135.5454 / 183,493 calls);
`host-arms.yml` checks it and greps the summary and the `top6` row; `public-matrix-bin.test.ts` pins it (36
tests). No Python module changed; `test_banks.py` 77 tests.

## R443 - the task-phase restore of the twelve dropped seeded rules

R443 adds no module: it is one data ablation in three banks, each R442's top-six prefix verbatim
(`bank-51920731165-top6.json`, 1,699 rendered characters) plus one task-phase slice of the twelve dropped
R441 rules verbatim with votes. `bank-51920731165-restore-take.json` (11 entries, 3,019 rendered chars,
sha256 `b17fd82f…46f960e9`, pack digest `329d45e807e18a2b`, entries 8/10/12/13/15), `…-restore-place.json`
(12 entries, 3,467 chars, sha256 `e6b9d019…a452980d`, pack digest `241ded2b1d6a1f46`, entries
7/9/11/14/17/18) and `…-restore-navigate.json` (7 entries, 1,962 chars, sha256 `2667c648…a00148915`, pack
digest `4c6e75936db80934`, entry 16 alone, votes 2); each `source` block records `parent`, `base`,
`base_sha256`, `parent_entries` 18, `base_entries` 6, `restored_entries`, `restored_positions`,
`restored_votes`, `phase` and `registration` R443. `test_banks.py` (`RestoreAblationTest`, 6 tests) pins the
prefix-plus-slice shape, the partition of the twelve (disjoint union, 6 + 12 = 18), provenance, the three
rendered sizes, the single-rule navigate bank and `validate_bank`; `test_banks.py` 83 tests. The three
standalone sweeps (`--sweep true --rules …bank-51920731165-restore-{take,place,navigate}.json --arms
'["none","always-in"]' --parser any-line`) were dispatched in parallel and read into
`eval/results/history/alfworld-r443-{take,place,navigate}-reading.json` (129 / 131 / 133 wins against 81 / 75
/ 72; +35.82 / +41.79 / +45.52 pp; harm 2.36% / 1.57% / 0.00%). In the public matrix `ALFWORLD_R443_TAKE`,
`ALFWORLD_R443_PLACE` and `ALFWORLD_R443_NAVIGATE` join `ALFWORLD_REQUIRED`; their contrast ids carry
`@deepseek-flash-restore-take` / `-restore-place` / `-restore-navigate`, their card keys `…|134|restore-take`
/ `-restore-place` / `-restore-navigate`, with `ALFWORLD_R443_*_COMMAND` (`sweep=true`, the bank path,
`split=eval_out_of_distribution`, `split_games=134`); `poc-public-matrix-r443.json` is the record (9 arms / 28
contrasts / QCRI 37/37 / noise 15/7/6 / 60/63 dimensions / gaps 0 / $19.8814 = CNY 143.1464 / 204,687 calls);
`host-arms.yml` checks it and greps the summary and the three restore rows; `public-matrix-bin.test.ts` pins
it (38 tests).

## R444 - the navigate reproduction and the puttwo-seeded refinement of the seven-rule bank

R444 adds no module: two reading files, one distilled bank and the matrix wiring for the reproduction of
R443's navigate bank and the contrast refinement seeded on it. `eval/drivers/alfworld/banks/bank-51952004169.json`
is what the 14-pair `puttwo` compare critique wrote from `bank-51920731165-restore-navigate.json` as EXISTING
RULES: 11 entries, 3,147 rendered characters, sha256
`19da9fcb9305ca03fe3fcf706ee635de49129ce512ec9e2def686b7bc24d5fff`, pack digest `9615a88f60541599`, votes
32/24/20/15/12/11/6/4/3/2/2, source seed `{bank: bank-51920731165-restore-navigate.json, entries: 7, sha256:
2667c648…, text_chars: 1741}`, pairs 14, failures 14, successes 10, stats ADD 4 / AGREE 40 / EDIT 1 / REMOVE 0,
culled 0, peak 11, calls 14, cap 20, identity substring. `test_banks.py` gains `NavigateSeedTest` (the seed is
a valid contrast seed with votes 22/14/13/12/11/8/2 and the verbatim navigate restore) and `RefinedBankTest`
(entries/rendered size, provenance, six verbatim + one-word edit, votes and adds); `test_banks.py` 89 tests.
The two readings `eval/results/history/alfworld-r444-{repro,refine}-reading.json` (133/134 vs 72 and 133/134
vs 70; +45.52pp [37.31, 53.73] and +47.01pp [38.06, 55.22]; harm 0.00%) enter the public matrix as
`ALFWORLD_R444_REPRO` and `ALFWORLD_R444_REFINE` (contrast ids `@deepseek-flash-repro` / `-refine`, card keys
`…|134|repro` / `…|134|refine`, commands `ALFWORLD_R444_REPRO_COMMAND` — standalone sweep of the navigate bank
— and `ALFWORLD_R444_REFINE_COMMAND` — chained `train=140 bank_only=true train_run_ids=51799345180,51885712602
chain=true distill_mode=contrast+kinds=puttwo+seed=…`). `poc-public-matrix-r444.json` is the record (9 arms /
30 contrasts / QCRI 39/39 / noise 17/7/6 / 60/63 dimensions / gaps 0 / $20.5787 = CNY 148.1669 / 218,703
calls); `host-arms.yml` checks it and greps the summary and the two rows; `public-matrix-bin.test.ts` pins it
(40 tests).

## R445 - the single-change ablation of the refined bank

R445 adds no module: five reading files, five banks and the matrix wiring for the four leave-one-out cells of
`bank-51952004169.json` and its one-word revert. Banks: `eval/drivers/alfworld/banks/bank-51952004169-loo-altverb.json`
(entry 7 removed, 10 entries, 2,876 rendered characters), `...-loo-verify.json` (entry 9 removed, 2,808),
`...-loo-firstrecep.json` (entry 10 removed, 2,893), `...-loo-multiinst.json` (entry 11 removed, 2,822) and
`...-wordone.json` (entry 3 restored to the seed text, 11 entries, 3,149). Each carries `source.registration =
R445`, `parent`, `parent_entries = 11`, `parent_sha256`, and for the leave-one-out cells `removed_position`,
`removed_votes`, `removed_text_sha256` (the revert carries `reverted_position`, `reverted_word`,
`reverted_text_sha256`). `test_banks.py` gains `RefinementAblationTest` (5 tests; 94 total). The five readings
`eval/results/history/alfworld-r445-{loo-altverb,loo-verify,loo-firstrecep,loo-multiinst,wordone}-reading.json`
enter the public matrix through `ALFWORLD_R445_*` constants (contrast ids `@deepseek-flash-loo-altverb`,
`-loo-verify`, `-loo-firstrecep`, `-loo-multiinst`, `-wordone`; card keys `…|134|loo-altverb` etc.; commands
`ALFWORLD_R445_*_COMMAND` are standalone sweeps of each bank). The three nested presentation chains in
`public-matrix.ts` (card token, harness-card command, contrast id suffix) are replaced by table lookups
(`ALFWORLD_CARD_TOKENS`, `ALFWORLD_COMMANDS`, `ALFWORLD_ID_SUFFIXES`) so a reading is one row rather than one
more nesting level; `poc-public-matrix-r445.json` is the record (9 arms / 35 contrasts / QCRI 44/44 / noise
22/7/6 / 60/63 dimensions / gaps 0 / $22.3050 = CNY 160.5963 / 253,303 calls); `host-arms.yml` checks it and greps
the summary and the five rows; `public-matrix-bin.test.ts` pins it (42 tests).


## R446 - the two shorter packs of the seven-rule navigate bank

No new package or export. Two banks derive from `eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json`
(7 entries, 1,962 rendered characters): `bank-51920731165-navigate-gatekind.json` is the same seven entries with
`kinds` on entries 1 (`["put","puttwo"]`), 4 and 5 (`["clean","heat","cool","examine"]`), read with
`--gate-kind true` so each game keeps 5 entries (put/puttwo, 1,624 chars) or 6 (tool kinds, 1,794 chars);
`bank-51920731165-minimal3.json` keeps entries 1, 3, 6 (votes 22, 13, 8; 1,064 chars) and records
`removed_positions [2,4,5,7]` with per-position `removed_text_sha256`. Both carry `source.registration = R446`,
`parent`, `parent_entries = 7`, `parent_sha256`. `test_banks.py` gains `ConditionalAccessTest` (5 tests; 99
total). The two readings
`eval/results/history/alfworld-r446-{gatekind,minimal3}-reading.json` enter the public matrix as
`ALFWORLD_R446_GATEKIND` / `ALFWORLD_R446_MINIMAL3`, with commands `ALFWORLD_R446_*_COMMAND` (gatekind carries
`-f gate_kind=true`), card tokens `gatekind` / `minimal3`, id suffixes `-gatekind` / `-minimal3`, and required
comparisons `always-in@kind+anyline->none@anyline` / `always-in@anyline->none@anyline`. The R446 record inherits
R445's five rows because the R445 push block is conditioned on `R445_RECORD || R446_RECORD`; the R446 block loads
its own two files. `poc-public-matrix-r446.json` holds 9 arms / 37 contrasts / QCRI 46/46 / noise 24/7/6 / 60/63
dimensions / gaps 0 / $23.0450 = CNY 165.9243 / 268,047 calls; `host-arms.yml` checks it and greps the summary
and both rows; `public-matrix-bin.test.ts` pins it (44 tests).


## R447 - the corrected kind boundary and the state-conditioned repair on the seven-rule frontier

No new package or export. One bank derives from `eval/drivers/alfworld/banks/bank-51920731165-restore-navigate.json`
(7 entries, 1,962 rendered characters): `bank-51920731165-navigate-kindfix.json` is the same seven entries with
`kinds: ["clean","heat","cool","examine"]` on entries 4 and 5 only (entry 1 unconditional), so `--gate-kind`
keeps 5 entries / 1,624 chars on put/puttwo and all 7 / 1,962 chars on tool kinds; it carries
`source.tagged_positions [4,5]`, `parent`, `parent_entries = 7`, `parent_sha256`, `registration = R447` and
`test_banks.py` gains `CorrectedBoundaryTest` (3 tests; 102 total). The statepair cell needs no new bank: the
existing `--guard-commandless --state-ledger` flags are turned on in both arms of the frontier sweep. The two
readings `eval/results/history/alfworld-r447-{kindfix,statepair}-reading.json` enter the public matrix as
`ALFWORLD_R447_KINDFIX` / `ALFWORLD_R447_STATEPAIR`, with commands `ALFWORLD_R447_*_COMMAND` (kindfix carries
`-f gate_kind=true`; statepair carries `-f guard_commandless=true -f state_ledger=true`), card tokens `kindfix` /
`statepair`, id suffixes `-kindfix` / `-statepair`, and required comparisons
`always-in@kind+anyline->none@anyline` / `always-in@anyline+guard+ledger->none@anyline+guard+ledger`. The R447
record inherits R446's two rows because the R446 push block is conditioned on `R446_RECORD || R447_RECORD`; the
R447 block loads its own two files. `poc-public-matrix-r447.json` holds 9 arms / 39 contrasts / QCRI 48/48 /
noise 26/7/6 / 60/63 dimensions / gaps 0 / $23.7376 = CNY 170.9110 / 281,934 calls; `host-arms.yml` checks it and
greps the summary and both rows; `public-matrix-bin.test.ts` pins it (46 tests).


## R448 - the 2x4 attribution grid of the answer-side repair over the seven-rule navigate bank

No new package, export or bank. Four readings of the existing `bank-51920731165-restore-navigate.json`
(7 entries, 1,962 characters) at four answer-side levels -- plain, `--guard-commandless` only,
`--state-ledger` only, both -- enter the public matrix as `ALFWORLD_R448_PLAIN`, `ALFWORLD_R448_GUARD`,
`ALFWORLD_R448_LEDGER` and `ALFWORLD_R448_BOTH`, with commands `ALFWORLD_R448_*_COMMAND` (the guard and
ledger cells carry `-f guard_commandless=true` and/or `-f state_ledger=true`, the plain cell carries
neither), card tokens `plain` / `guard` / `ledger` / `both`, id suffixes `-plain` / `-guard` / `-ledger` /
`-both`, and required comparisons `always-in@anyline->none@anyline`,
`always-in@anyline+guard->none@anyline+guard`, `always-in@anyline+ledger->none@anyline+ledger` and
`always-in@anyline+guard+ledger->none@anyline+guard+ledger`. The R448 record inherits every earlier row
because every record guard now reads `... || name === R447_RECORD || name === R448_RECORD`, and the R448
block loads its own four files. `poc-public-matrix-r448.json` holds 9 arms / 43 contrasts / QCRI 52/52 /
noise 30/7/6 / 60/63 dimensions / gaps 0 / $25.0737 = CNY 180.531 / 308,995 calls / 42 cards;
`host-arms.yml` checks it and greps the summary and all four rows; `public-matrix-bin.test.ts` pins it
(48 tests).


## R449 - the boundary-aware card and the cap-60 diagnostic

No new package, export or schema. The boundary card is one more bank in `eval/drivers/alfworld/banks/`
(`bank-51920731165-navigate-boundary.json`): the seven navigate rules kept verbatim with their votes, each
followed by one single-line clause `[Boundary: <condition>; risk: <cue>; recovery: <move>]`, 3,217 rendered
characters, and a `source` block naming the parent, its sha256, `annotated_positions: [1..7]` and the three
boundary clauses. The cap-60 cells reuse `bank-51920731165-restore-navigate.json` at `max_steps=60`; the
repaired one adds `--guard-commandless --state-ledger`. Three readings enter the public matrix as
`ALFWORLD_R449_BOUNDARY`, `ALFWORLD_R449_CAP60` and `ALFWORLD_R449_BOTH60`, with commands
`ALFWORLD_R449_*_COMMAND` (`-f max_steps=60` on the two cap-60 cells, guard/ledger flags on the third only),
card tokens `boundary` / `cap60` / `bothcap60`, id suffixes `-boundary` / `-cap60` / `-bothcap60`, and required
comparisons `always-in@anyline->none@anyline` (twice) and
`always-in@anyline+guard+ledger->none@anyline+guard+ledger`. The R449 record inherits every earlier row
because each record guard now reads `... || name === R448_RECORD || name === R449_RECORD`; the R449 push block
loads its own three files. `poc-public-matrix-r449.json` holds 9 arms / 46 contrasts / QCRI 55/55 /
noise 33/7/6 / 60/63 dimensions / gaps 0 / $26.2493 = CNY 188.9953 / 331,215 calls / 45 cards; `host-arms.yml`
checks it and greps the summary and all three rows; `public-matrix-bin.test.ts` pins it (50 tests); `test_banks.py`
adds `BoundaryCardTest` (2 tests, 104 total).


## R450 - the repeated draws of the two frontier cells

No new package, export or schema, and no new bank: the four cells reuse `bank-51920731165-restore-navigate.json`
with the gap-1 flags of R449. The readings enter the public matrix as `ALFWORLD_R450_BOTH50A`,
`ALFWORLD_R450_BOTH50B`, `ALFWORLD_R450_BOTH60B` and `ALFWORLD_R450_PLAIN50D`, with commands
`ALFWORLD_R450_*_COMMAND` (guard/ledger flags on the three repaired cells, `-f max_steps=60` on `both60b` only),
card tokens `both50a` / `both50b` / `both60b` / `plain50d`, id suffixes `-both50a` / `-both50b` / `-both60b` /
`-plain50d`, and required comparisons `always-in@anyline+guard+ledger->none@anyline+guard+ledger` (three times)
and `always-in@anyline->none@anyline`. The R450 record inherits every earlier row because each record guard now
reads `... || name === R449_RECORD || name === R450_RECORD`; the R450 push block loads its own four files.
`poc-public-matrix-r450.json` holds 9 arms / 50 contrasts / QCRI 59/59 / noise 37/7/6 / 60/63 dimensions / gaps
0 / $27.6405 = CNY 199.012 / 358,915 calls / 49 cards; `host-arms.yml` checks it and greps the summary and all
four rows; `public-matrix-bin.test.ts` pins it (52 tests).


## R451 - the paired pool tool

`eval/drivers/alfworld/pool.py` is a zero-call analysis beside the driver: `--emit` builds the per-game table
from the fetched run artefacts (`load_draw` reads `arm-always-in-*.json`, refuses a repeated game, a missing
gamefile, a non-boolean win), and `--table ... --out ... [--check]` recomputes the reading (paired per-game
mean, game-level bootstrap CI, within-game permutation over the 70 relabelings of 4+4 outcomes, non-inferiority
and TOST at a game margin). It imports nothing outside the standard library, calls no model, and is fingerprinted
by `test_pool.py` (30 tests, 100% lines and branches). The committed table and reading are
`eval/results/history/alfworld-r451-pool-games.json` and `alfworld-r451-pool-reading.json`; the analysis adds no
package, no export and no CLI entry point of the product.


## R452 - the sham arm enters the public matrix

No new package, export or schema. The R452 reading joins the public matrix as `ALFWORLD_R452` with three
required comparisons (`always-in@anyline->none@anyline`, `always-in@anyline->sham@anyline`,
`sham@anyline->none@anyline`), card token `sham`, id suffix `-sham`, command `ALFWORLD_R452_COMMAND` (arms
`["none","sham","always-in"]`, the seven-rule bank, `any-line`, the default 134-game split). The record
inherits every earlier row because each record guard now reads `... || R450_RECORD || R452_RECORD` (23
places); its own push block loads the one reading. `poc-public-matrix-r452.json` holds 9 arms / 53 contrasts
/ 50 cards / QCRI 62/62 / noise 39/8/6 / 60/63 dimensions / gaps 0 / $28.1314 = CNY 202.5465 / 368,831 calls;
`host-arms.yml` checks it and greps the summary and three rows; `public-matrix-bin.test.ts` pins it (54
tests).


## R453 - the filler arm enters the driver and the public matrix

No new package, export or schema. `agent.py` gains `FILLER_LEXICON` (eleven words, lengths 2..12),
`filler_words(length, seed)` and `filler_entries(entries)`: one entry per bank rule with exactly the rule's
character count, seeded by the rule's text, rendered through the same pack header; the arm is wired through
`ARMS`, the prompt build, `main` (after the cap), `aggregate.empty_pack_reason` and the dispatcher's `ARMS`. The
R453 reading joins the public matrix as `ALFWORLD_R453` with three required comparisons
(`always-in@anyline->none@anyline`, `filler@anyline->none@anyline`, `always-in@anyline->filler@anyline`), card
token `filler`, id suffix `-filler`, command `ALFWORLD_R453_COMMAND` (arms `["none","filler","always-in"]`, the
seven-rule bank, `any-line`, the default 134-game split). The record inherits every earlier row (`... ||
R450_RECORD || R452_RECORD || R453_RECORD`, 23 places) and the R452 push block now also loads for R453.
`poc-public-matrix-r453.json` holds 9 arms / 56 contrasts / 51 cards / QCRI 65/65 / noise 42/8/6 / 60/63
dimensions / gaps 0 / $28.7463 = CNY 206.9738 / 380,988 calls; `host-arms.yml` checks it and greps the summary
and three rows; `public-matrix-bin.test.ts` pins it (56 tests).


## R454 - three poison/calibration banks and the R454 record in the public matrix

No new package, export or schema. Three bank files are added beside the navigate bank: `navigate-poison.json`
(7 rules + 1 contradicting rule, 8 entries, 2,169 chars, digest `8bfe5dff`),
`navigate-poison-calibrated.json` (a preamble first, then 7 rules, then the wrong rule, 9 entries, 2,385 chars,
digest `3d33ec42`) and `navigate-calibrated.json` (preamble + 7 rules, 8 entries, 2,178 chars, digest
`63dd9ffd`); five tests in `test_banks.PoisonEntryTest` pin them. The public matrix carries three readings
(`ALFWORLD_R454_POISON`, `ALFWORLD_R454_POISONCAL`, `ALFWORLD_R454_CAL`) with card tokens `poison`, `poisoncal`,
`cal` and id suffixes `-poison`, `-poisoncal`, `-cal`; the record `R454_RECORD` inherits every earlier row (25
places). `poc-public-matrix-r454.json` holds 9 arms / 59 contrasts / 54 cards / QCRI 68/68 / noise 45/8/6 / 60/63
dimensions / gaps 0 / $29.8157 = CNY 214.6735 / 402,312 calls; `host-arms.yml` checks it; 58 tests in
`public-matrix-bin.test.ts`.


## R455 - wrong on-task block and the two wrong-entry dose banks

Three bank files beside the navigate bank: `navigate-wrongrules.json` (seven plausible wrong rules, 1,741 text
chars and 1,962 rendered, the clean block's exact length, digest `dcd5c24f`), `navigate-poison2.json` (seven
clean + two wrong rules, 9 entries, 2,374 chars, digest `71c096ab`) and `navigate-poison4.json` (seven clean +
four wrong rules, 11 entries, 2,784 chars, digest `5723321f`); five tests in `test_banks.WrongEntryTest` pin
them. The public matrix carries three readings (`ALFWORLD_R455_WRONG`, `ALFWORLD_R455_POISON2`,
`ALFWORLD_R455_POISON4`) with card tokens `wrongrules`, `poison2`, `poison4` and id suffixes `-wrongrules`,
`-poison2`, `-poison4`; the record `R455_RECORD` inherits every earlier row. `poc-public-matrix-r455.json` holds
9 arms / 62 contrasts / 57 cards / QCRI 71/71 / noise 48/8/6 / 60/63 dimensions / gaps 0 / $31.0621 = CNY
223.6476 / 427,339 calls.

## R456 - cortex's retrieval over a kind-tagged sibling of the seven-rule bank

One new bank file `bank-51920731165-navigate-packs.json` (the seven clean rules byte for byte with all six task
kinds named, render 1,962, digest `a2773660`) and one fixture `packs-cortex-navigate-r456.json` built by the R432
builder (zero model calls; picks entry 0 for 110 games, 3 for 12, 6 for 12; source bank sha256 `8dfcead5...`);
three tests in `test_banks.PacksNavigateTest` pin the sibling and the fixture, and the check chain recomputes the
fixture. The reading `ALFWORLD_R456_PACKS` carries card token `packsnav` and id suffix `-packsnav` (distinct from
R434's `-packs`); the record `R456_RECORD` inherits every earlier row. `poc-public-matrix-r456.json` holds 9 arms /
62 contrasts / 55 cards / QCRI 71/71 / noise 47/9/6 / 60/63 dimensions / gaps 0 / $30.2704 = CNY 217.9473 /
411,686 calls. The CI verify job's `timeout-minutes` rose from 20 to 35 after run `52092179435` was cancelled at
1,205 s on a slow runner.


## R457 - the wrong-entry dose banks at five, six and seven

Three new bank files `bank-51920731165-navigate-poison5.json` (12 entries, render 2,985, digest `5225ffc0`),
`-poison6.json` (13 entries, 3,201, `fbbe553e`) and `-poison7.json` (14 entries, 3,419, `a78b3470`): the seven
clean navigate rules verbatim with their votes plus five, six or seven distinct wrong rules (votes 0, the first
four identical to `poison4`'s). Five tests in `test_banks.DoseCurveTest` pin counts, the verbatim clean prefix,
the one ordered wrong list (prefixes at 5/6/7), the appended sha256 list, renders and digests. Readings
`ALFWORLD_R457_POISON5/6/7` carry card tokens `poison5`/`poison6`/`poison7` and id suffixes `-poison5`/`-poison6`/
`-poison7`; `R457_RECORD` inherits every earlier row. `poc-public-matrix-r457.json` holds 9 arms / 62 contrasts /
57 cards / QCRI 71/71 / noise 48/8/6 / 60/63 dimensions / gaps 0 / $30.8928 = CNY 222.4287 / 423,860 calls.

## R458 - the lexical-visibility partition banks

Two new bank files `bank-51920731165-navigate-seen4.json` (4 entries, render 1,122, digest `f9abd802`) and
`-unseen3.json` (3 entries, 1,033, `dd229aef`): disjoint cuts of the seven clean rules, verbatim with votes,
recording the 1-based positions kept. Four tests in `test_banks.LexicalPartitionTest` pin the partition, that
every R456 fixture pick lies in the visible four, the sizes and digests, and the provenance fields. Readings
`ALFWORLD_R458_SEEN4/UNSEEN3` carry card tokens `seen4`/`unseen3` and suffixes `-seen4`/`-unseen3`;
`R458_RECORD` inherits every earlier row. `poc-public-matrix-r458.json` holds 9 arms / 61 contrasts / 56 cards /
QCRI 70/70 / noise 47/8/6 / 60/63 dimensions / gaps 0 / $30.6105 = CNY 220.396 / 418,074 calls.


## R459 - the ranked cortex fixture (top two entries)

`alfworld-cortex-packs.ts` gains `PACKS_SCHEMA_RANKED = 'microglia.alfworld-packs/2'` and
`buildCortexRankedPacks(input)` (refuses `limit < 2` or non-integers): a shared `retrieve(input, limit)`
asks the same `EmbeddedMemory` store for `limit` picks per game and records `entries` and scores rounded to
4 decimals; `buildCortexPacks` delegates to `retrieve(input, 1)` and keeps schema `/1`, `registration`
default `R432` and its 4-field stats, while the ranked builder adds `full` and `entries` to its 6-field stats.
New types `PacksSource`, `PacksRetrieval`, `RankedPackPick`, `RankedPacksFixture`, `PacksInput`,
`RankedPacksInput`. The CLI gains `--selector`, `--registration` (default `R432`) and `--limit` (default 1;
`limit === 1` keeps the single-pick fixture, `> 1` writes the ranked one). Fixture
`eval/drivers/alfworld/packs-cortex-navigate-r459.json` (schema `/2`, selector `cortex-bm25-k2`, 134 games,
`with_entry` 134, `empty` 0, `full` 134, 268 entries, sha256 `a54c4fbe...`; pairs (0, 2) x110, (3, 2) x12,
(6, 3) x6, (6, 0) x6; renders 686 / 691 / 629 / 624 chars, mean 681.1, total 91,270). `agent.py` reads both
schemas into `by_game: dict[str, tuple[int, ...]]` and renders entries in fixture order; the dispatcher
pre-flights both. Tests: 7 ranked-builder tests in `alfworld-cortex-packs.test.ts`, 2 loader/arm tests in
`test_agent.py`, 1 pre-flight test in `test_alf_dispatch.py`, 5 in `test_banks.RecallTwoFixtureTest`. Wiring:
`ALFWORLD_R459_RECALL2` carries card token `recall2` and suffix `-recall2`; `R459_RECORD` inherits every
earlier row and its required contrasts include the null `packs@cortex-bm25-k2+anyline->always-in@anyline`;
the check chain and `host-arms.yml` recompute the fixture and the record. `poc-public-matrix-r459.json` holds
9 arms / 62 contrasts / 55 cards / QCRI 71/71 / noise 47/8/7 / 60/63 dimensions / gaps 0 / $30.2704 =
CNY 217.9473 / 411,690 calls. `README.md`'s eval layer moved from 147,188 to 147,323 lines
(`poc-coupling.json`).

## R460 - the dose banks beyond seven

Three new bank files `bank-51920731165-navigate-poison8.json` (15 entries, render 3,639, digest `da873f43`),
`-poison10.json` (17, 4,092, `42e282a1`) and `-poison13.json` (20, 4,782, `37c80950`): the seven clean
navigate rules verbatim with their votes plus one ordered wrong list of thirteen (R457's seven followed by six
new rules), all distinct and disjoint from the clean text; provenance records `parent` (sha256
`2667c64895bb47ac...`), `parent_entries: 7`, `poison_positions`, `poison_sha256` and `registration: R460`;
all within the cap of 20. Five tests in `test_banks.DoseBeyondTest` pin counts, the verbatim clean prefix,
the ordered wrong list, the appended sha256 list, renders and digests. Readings
`ALFWORLD_R460_POISON8/10/13` carry tokens `poison8`/`poison10`/`poison13` and suffixes `-poison8`/
`-poison10`/`-poison13`; `R460_RECORD` inherits every earlier row. `poc-public-matrix-r460.json` holds 9 arms
/ 62 contrasts / 57 cards / QCRI 71/71 / noise 48/8/6 / 60/63 dimensions / gaps 0 / $30.931 = CNY 222.7036 /
424,569 calls; `measured-effects.json` carries 64 rows (five added: poison8/10/13 and the two R459 packs
contrasts).


## R461 - the ranked fixtures at width three and four

Two new fixtures in the `microglia.alfworld-packs/2` schema built by the existing `buildCortexRankedPacks`
with the same tagged bank and the same 134 openings: `packs-cortex-navigate-r461-k3.json` (selector
`cortex-bm25-k3`, registration `R461`, 134 games, `full` 134, 402 entries, pairs (0,2,6) x110, (3,2,6) x12,
(6,3,2) x6, (6,0,2) x6, 949–954 chars) and `packs-cortex-navigate-r461-k4.json` (selector `cortex-bm25-k4`,
536 entries, pairs (0,2,6,5) x110, (3,2,6,5) x12, (6,3,2,5) x6, (6,0,2,5) x6, 1,327–1,332 chars). Width
three adds entry 6 (navigation no-response) to every pick; width four adds entry 5 (step-budget) to every
pick. Each fixture is a strict prefix extension of the narrower one. Tests: 2 in `alfworld-cortex-packs.test.ts`
(read-back equality for both fixtures; prefix-extension and distinctness), the loader and arm already read
any ranked width. Wiring: `ALFWORLD_R461_K3` / `ALFWORLD_R461_K4` carry tokens `k3` / `k4` and suffixes
`-k3` / `-k4`; `R461_RECORD` inherits every earlier row and requires the two null gaps
`packs@cortex-bm25-k3+anyline->always-in@anyline` and `...-k4...`; the check chain and `host-arms.yml`
recompute both fixtures and the record. `poc-public-matrix-r461.json` holds 9 arms / 65 contrasts / 56 cards /
QCRI 74/74 / noise 49/8/8 / 60/63 dimensions / gaps 0 / $30.7287 = CNY 221.2471 / 421,144 calls.

## R462 - the dose banks at nine, eleven and twelve

Three new bank files `bank-51920731165-navigate-poison9.json` (16 entries, render 3,867, digest `286c5c0e`),
`-poison11.json` (18, 4,329, `801955ed`) and `-poison12.json` (19, 4,558, `8bca988e`): the seven clean
navigate rules verbatim with their votes plus the first nine, eleven or twelve wrong rules of the R460
ordered thirteen; provenance records `parent` (sha256 `2667c64895bb47ac...`), `parent_entries: 7`,
`poison_positions`, `poison_sha256` and `registration: R462`; all within the cap of 20. Five tests in
`test_banks.DoseMiddleTest` pin counts, the ordered prefix, the appended sha256 list, renders and digests.
Readings `ALFWORLD_R462_POISON9/11/12/POISON10REP` carry tokens `poison9`/`poison11`/`poison12`/`poison10rep`
and suffixes `-poison9` etc.; the replicate reuses the unchanged R460 `poison10` bank and gets its own row so
it cannot collide with R460's `-poison10`. `R462_RECORD` inherits every earlier row but R460's readings (its
base is R454's plus the four new rows: 63 contrasts). `poc-public-matrix-r462.json` holds 9 arms / 63
contrasts / 58 cards / QCRI 72/72 / noise 49/8/6 / 60/63 dimensions / gaps 0 / $31.2961 = CNY 225.3324 /
432,191 calls; `measured-effects.json` carries 72 rows (eight added: k3/k4 packs-vs-none and packs-vs-block,
poison9/11/12 and the poison10 replicate).


## R463 - the leave-one-out banks of the visible four

Two new banks derived from the R458 `seen4` bank (`bank-51920731165-navigate-seen4.json`, sha256
`214e36dc…`): `bank-51920731165-navigate-minus6.json` ({0, 2, 3}; 3 entries, render 859, digest `45bc9f14`)
and `bank-51920731165-navigate-minus2.json` ({0, 3, 6}; 3 entries, render 797, digest `0e196c36`). Each keeps
three of the visible four byte for byte in the parent's order with their votes (`kept_positions` in
seven-rule positions, `parent_positions`, `dropped_position`, `dropped_votes`, `parent_sha256`,
`registration: R463`). Five tests in `test_banks.LeaveOneOutTest` pin the counts, the three-subsets, the
dropped-entry position, the renders and digests, and that every R461 pick is `minus6` with entry 6 swapped
for the missing 0/3 (they share two entries; their union is the four). Wiring: `ALFWORLD_R463_MINUS6` /
`ALFWORLD_R463_MINUS2` carry tokens `minus6` / `minus2` and suffixes `-minus6` / `-minus2`; `R463_RECORD`
inherits every earlier row and adds the two rows (`poc-public-matrix-r463.json`: 9 arms / 61 contrasts / 56
cards / QCRI 70/70 / noise 47/8/6 / 60/63 dimensions / gaps 0 / $30.5237 = CNY 219.7711 / 416,538 calls).

## R464 - the nine-wrong replicate

No new bank: `ALFWORLD_R464_POISON9REP` re-reads the unchanged committed R462 `poison9` bank (`286c5c0e…`)
with its own token `poison9rep` and suffix `-poison9rep` so the replicate cannot collide with R462's
`-poison9`. `R464_RECORD` inherits every earlier row and adds one (`poc-public-matrix-r464.json`: 9 arms / 60
contrasts / 55 cards / QCRI 69/69 / noise 46/8/6 / 60/63 dimensions / gaps 0 / $30.1695 = CNY 217.2209 /
409,547 calls). `measured-effects.json` carries 75 rows (three added: minus6, minus2 and poison9rep).


## R465 - the noretry bank and the cap-40 floor

One new bank derived from the R463 `minus2` bank (`bank-51920731165-navigate-minus2.json`, sha256
`2469af3b…`): `bank-51920731165-navigate-noretry.json` rewrites entry 1's retry prescription ("retry the same
action once before trying alternate phrasings" -> "do not retry it"), keeping entries 2-3 byte for byte, votes
[22, 12, 2], schema `microglia.alfworld-bank/1`, cap 20, `rewritten_position` 1, `rewritten_votes` 22,
`parent_sha256` and `registration: R465`. Three entries, render 719 (was 797), digest `ba30b15a`. Five tests in
`test_banks.NoRetryTest` pin the validation, the two unchanged entries, the rewrite, the render and digest, and
the provenance fields. Wiring: `ALFWORLD_R465_NORETRY50` / `_NORETRY40` / `_MINUS2_40` / `_SEEN4_40` /
`_POISON9_40` carry tokens `noretry50` / `noretry40` / `minus2-40` / `seen4-40` / `poison9-40` and suffixes
`-noretry50` / `-noretry40` / `-minus2-40` / `-seen4-40` / `-poison9-40`; `R465_RECORD` inherits every earlier
row and adds the five (`poc-public-matrix-r465.json`: 9 arms / 64 contrasts / 59 cards / QCRI 73/73 / noise
50/8/6 / 60/63 dimensions / gaps 0 / $31.4381 = CNY 226.3548 / 434,923 calls). `measured-effects.json` carries
80 rows (five added: noretry at 50 and 40, minus2 at 40, seen4 at 40, poison9 at 40).


## R466 - the three-bank default window and the head-to-head join

No new bank. Four new readings feed the matrix: the three within-dispatch cells (`noretry`, `minus2` and the
seven-rule default, each paired with its own `none` at cap 50) and one cross-sweep join of the twelve treatment
slices with `--relabel` by input path (`always-in@noretry`, `always-in@minus2`, `always-in@seven`), which pairs
treatments by game inside one `aggregate.py` run. Wiring: `ALFWORLD_R466_NORETRY` / `_MINUS2` / `_SEVEN` /
`_HEADTOHEAD` carry tokens `noretry-50` / `minus2-50` / `seven-50` / `headtohead` and suffixes `-noretry-50` /
`-minus2-50` / `-seven-50` / `-headtohead`; `R466_RECORD` inherits every earlier row and adds the six contrasts
(`poc-public-matrix-r466.json`: 9 arms / 65 contrasts / 58 cards / QCRI 74/74 / noise 48/8/9 / 60/63 dimensions /
gaps 0 / $31.1659 = CNY 224.3949 / 430,250 calls). The three head-to-head rows are `UNRESOLVED` with noise
`resolved-null`: their MDE (2.96-4.18pp) is under the 5pp bar, and a row is only called `BENEFIT` when its delta
clears both zero and its own MDE. `measured-effects.json` carries 86 rows (six added: three cells, three
head-to-head pairs).


## R467 - the leave-one-out banks and the minimal-candidate rule

Three new banks, one per dropped entry of the R465 `noretry` triple, each keeping the other two entries byte for
byte and recording `dropped_position`, `dropped_votes`, `parent_sha256` and `registration: R467`:
`bank-51920731165-navigate-noretry-noput.json` (2 entries, 629 chars, digest `40b2c64e`),
`-nosearch.json` (2 / 546, `89bd13a6`) and `-nonav.json` (2 / 456, `4feb641f`). Wiring: `ALFWORLD_R467_NORETRY` /
`_NOPUT` / `_NOSEARCH` / `_NONAV` / `_HEADTOHEAD` carry tokens `lo-noretry-50` / `lo-noput-50` / `lo-nosearch-50` /
`lo-nonav-50` / `lo-headtohead` and suffixes `-lo-noretry-50` / `-lo-noput-50` / `-lo-nosearch-50` / `-lo-nonav-50`
/ `-lo-headtohead`; `R467_RECORD` adds seven contrasts (`poc-public-matrix-r467.json`: 9 arms / 66 contrasts /
59 cards / QCRI 75/75 / noise 49/9/8 / 60/63 dimensions / gaps 0 / $31.8665 = CNY 229.4393 / 443,811 calls). The
minimal-candidate rule is a two-clause gate: a two-entry bank qualifies iff it reads at least 133/134 and its
head-to-head paired delta against the triple has a 95% bootstrap CI lower bound of at least -2.24pp (three games);
when two banks qualify, the shortest is the minimal candidate. `measured-effects.json` carries 93 rows (seven
added: four cells, three head-to-head pairs).


## R468 - the default re-registration and the standing default on `nonav`

Wiring: `ALFWORLD_R468_NONAV` / `_NORETRY` / `_INCUMBENT` / `_HEADTOHEAD` carry tokens `reg-nonav-50` /
`reg-noretry-50` / `reg-incumbent-50` / `reg-headtohead` and suffixes `-reg-nonav-50` / `-reg-noretry-50` /
`-reg-incumbent-50` / `-reg-headtohead`; `R468_RECORD` adds six contrasts (`poc-public-matrix-r468.json`: 9 arms /
65 contrasts / 58 cards / QCRI 74/74 / noise 48/8/9 / 60/63 dimensions / gaps 0 / $31.1285 = CNY 224.1258 /
429,600 calls). The decision rule is a five-clause gate written on the candidate and the incumbent alone: clean
profile, candidate >= 131/134, candidate-versus-incumbent 95% CI lower bound >= -2.24pp, prompt tokens at least 5%
below the incumbent, harm <= 1.5%; candidates are tested lexicographically and the first that clears all five
becomes the standing default. **The standing default is now `nonav`** (`bank-51920731165-navigate-noretry-nonav.json`,
2 entries, 456 rendered characters), with `noretry` (3 / 719) second and the seven-rule block (7 / 1,962) as the
former default. `measured-effects.json` carries 99 rows (six added: three cells, three head-to-head pairs).


## R469 - the second split and the train-grown bank

Wiring: `ALFWORLD_R469_SEEN` / `_HELDOUT` / `_HEADTOHEAD` carry tokens `split-seen-50` / `split-heldout-50` /
`split-headtohead` and suffixes `-split-seen-50` / `-split-heldout-50` / `-split-headtohead`; `R469_RECORD` adds
three contrasts (`poc-public-matrix-r469.json`: 9 arms / 62 contrasts / 57 cards / QCRI 71/71 / noise 47/8/7 /
60/63 dimensions / gaps 0 / $30.7419 = CNY 221.3421 / 420,850 calls). `SINGLE_SECTION` gains the three entries, and
a new `SEEN_SECTION` set marks R469's seen cell as the one single-section entry read on `eval_in_distribution`
(valid_seen, 140 games) instead of the held-out 134, so its harness card states
`eval_in_distribution valid_seen (140 games)` while the other single-section cards keep
`eval_out_of_distribution valid_unseen (134 games)`. The `alfworld.yml` `split` input no longer carries a default:
each job names its own - a calibration and a sweep still default to `eval_out_of_distribution`, and the training job
reads `TRAIN_SPLIT: ${{ inputs.split }}` into `--split "${TRAIN_SPLIT:-eval_in_distribution}"`, so
`alf_dispatch.py --train 140 --split train` sends `split=train` with `split_games=3553` and the distilled bank
carries `source.train_split = "train"` past the provenance guard. The bank is
`eval/drivers/alfworld/banks/bank-52315326982-train.json` (6 entries, 1,226 rendered characters, digest `26392372`,
`episodes = 76`). The standing default is unchanged (`nonav`, 2 entries, 456 characters). `measured-effects.json`
carries 102 rows (three added: two cells, one head-to-head).


## R470 - the published artifact is a third reader of the manifest contract

`release-units.test.ts` holds three readers to one answer about the subpath surface: the manifest
npm publishes, the compiler's `paths`, and the test aliases. R470 adds a fourth reader that does not
read the repository at all: the tarball a consumer installs.

- `scripts/release-check.mjs` packs each unit with pnpm's own pack command (which rewrites `workspace:*` to the
  unit's version; `npm pack` would leave the range literal), lists the archive, requires every
  `exports` / `main` / `types` / `bin` target inside it, refuses `.tsbuildinfo`, `src/`, tests and
  `node_modules/`, and checks the packed `package.json` - no `workspace:` range and internal pins
  equal to the unit version. Then it extracts the SDK tarball into a scratch `node_modules` and
  imports every subpath with Node plus the packaged CLI. Pure checks take their inputs as data, so
  `--self-test` mutates a good fixture 16 ways and requires each mutation to be reported.
- Each unit ships its own `LICENSE` (byte-identical to the root) and `README.md`; the manifest
  carries `repository.directory`, `homepage`, `bugs` and `publishConfig.access = "public"`.
- `.github/workflows/release.yml` is dispatch-only and defaults to a dry run. A publish requires
  `dry_run=false` and `confirm=publish-1.0.0`, authenticates with `secrets.NPM_TOKEN` inside the
  `npm` environment with `id-token: write`, and publishes all three tarballs concurrently at one
  version (`tarballs disagree on version` fails the job before any upload).
  No push trigger exists, so a merge cannot publish, and the pack job refuses to run until the
  `ci` workflow has a successful run on the same commit.


## R471 - negative-effect decomposition and gate replay (zero calls)

`packages/microglia/src/eval/alfworld-negative-effect.ts` is a pure function over the compact facts of
eighteen recorded ALFWorld arms (`eval/results/history/alfworld-negative-effect-facts-r471.json`): two
clean-block arms, one filler arm, one all-wrong arm and fourteen dose arms (1..13 zero-vote entries
appended to the clean seven). It computes the paired 2x2 of every arm against its own control, three
factor tables (content class, dose, corroboration share) and three gate replays:

- **entry gate** - drop entries with votes < 1; the surviving bank is compared by its votes and the
  record names an `anchor` arm when the filtered bank is bank-identical to the clean block, whose
  recorded outcome is replayed; an empty bank replays the run's own `none` bits.
- **store gate** - silence the whole block whenever any entry has zero votes (the shape of the
  product's store-level `corroborationFloor`).
- **lexical gate** - per game, admit the block only if the game's task kind appears as a word in the
  block; otherwise replay the control's outcome.

```
pnpm eval:alfworld-negative-effect -- --check
[alfworld-negative-effect] arms=18 harm=clean:1,filler:23,wrong:29,poison:30 entry=clean:1,filler:0,wrong:0,poison:14 store=clean:1,filler:0,wrong:0,poison:0 lexical=clean:0,filler:0,wrong:5,poison:16 findings=7/7
```

The bin (`bin/alfworld-negative-effect.ts`) validates every fact against its bank file before the
record is rebuilt: entry count, vote vector, scope count, lexical kinds, and - for a poison arm with
an anchor - that the entries with votes >= 1 are exactly the clean block's entries. `--check` refuses
a stored record that differs by a byte; `--write --runs <dir>` regenerates the facts from the
recorded run directories. The module is covered at 100% statements, lines and functions and 98.9%
branches by `alfworld-negative-effect.test.ts` (44 tests, including one mutation per finding).


## R474 - host lane modules and the dependency direction

The nl2charts-hosted lane is built from four pieces, all under `packages/microglia/src/eval`, and
its only network-installed input is the published host package:

- `host-lane.ts` - pure arithmetic and shape over the lane record
  (`microglia.nl2charts-host-lane/1`): paired reading (`helped`, `harmed`, `deltaPp`, exact McNemar
  `p`), the record schema check (`hostLaneProblems`), the builder that refuses a non-`workspace`
  memory resolution, and the one-line summary. No I/O, no model.
- `nl2charts-host-pack.ts` - the reference host rule interpreter. It reads an `edit` signal's
  before/after `sql`, and when a revenue query gains `status = 'paid'` it emits one scoped
  `constraint` candidate (`scope: { task: 'query', domain, intent }`,
  `payload: { when: { domain, intent }, then: { filter } }`, `dedupeKey`), the same JSON shape
  `mg.distill` accepts.
- `nl2charts-host-connector.ts` - a host-side connector built on the published
  `@agentix-e/nl2charts-ai` types (`PipelineOptions['observability']`, `onTraceStart`,
  `recallOnFailure`, `RepairFailure`, `TraceStart`). It tracks one trace state (current attempt,
  last failure class/code, pending pack), opens an attempt on `generate`/`repair` stage start,
  closes it with the failure class in `recallOnFailure`, recalls a pack for that class (or for a
  host reason code via `recallForReason`), records the final accepted run into the task and
  exposes `edit` / `rate` feedback. Every callback is isolated by a reporter so a throwing store
  cannot break the host pipeline.
- `bin/nl2charts-host-lane.ts` - the CLI (`--write` / `--check`). It sets up an in-memory
  `node:sqlite` database from the fixture, runs the two teaching traces, probes recall to require
  the rendered `<microglia-knowledge>` block to contain the rule, then runs the eight cases in
  paired arms. The scripted provider makes the control arm fail and the memory arm see the rule;
  `--check` rebuilds the record and refuses any byte difference.

Dependency direction: root `devDependencies` pin `@agentix-e/nl2charts-ai` to `1.0.0` (exact), the
memory package is resolved from the workspace, and the product packages (`ui`, `server`, SDK
dependencies) never mention `nl2charts`. `host-lane-direction.test.ts` asserts this, plus the one
version (`1.0.0`) across the three units and the concurrent publish step in `release.yml`.
