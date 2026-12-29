# Changelog

Releases of the three publish units — `@agentix-e/microglia`, `@agentix-e/microglia-ui` and
`@agentix-e/microglia-server` — move together at one version. Notes call out anything that touches
the structural host surface (the shapes a host relies on without importing types).

## 1.0.0 — first release

The first publishable cut of the three units, all at `1.0.0`. An earlier 0.3.0 release candidate
was prepared but never published; these notes supersede it. Everything below is in the tarballs,
not only in the repository.

- **Packages.** `@agentix-e/microglia@1.0.0` (14 entry points, zero runtime dependencies),
  `@agentix-e/microglia-ui@1.0.0` (4 entry points, depends on the SDK),
  `@agentix-e/microglia-server@1.0.0` (2 entry points, depends on the SDK and UI). Internal
  `workspace:*` ranges are rewritten to `1.0.0` in the published manifests.
- **Stable structural host surface.** `openTask({ taskId, taskType, sessionId? })`,
  `recall(query)` returning `KnowledgePack.rendered`, `run.complete`, `run.outcome`, `run.rate`,
  `task.complete`, `distill` and `close` keep their shapes. A change to any of them is called out
  in these notes before the release that carries it.
- **`recall({ ..., reasonCodes })`.** A host that records a reason outside its failure-class
  vocabulary can reach the stored rule without putting host vocabulary into the library.
- **Corroboration arithmetic, stated in the guide.** The identity is `taskId ?? run:${runId}`;
  under the default policy a negative outcome code activates on the 8th distinct task, a reasoned
  down-rating on the 17th, and a clarification or abstention on the 2nd. Scope matching is
  asymmetric: an absent stored field matches a present filter value; opposing present fields reject.
- **Runtime.** `engines.node >=20.11.0`; ESM only; no native modules. CI runs the full suite on Node
  22.x. `@agentix-e/microglia/memory/node` is the only entry that imports `node:` builtins.
- **Packaging.** Each tarball carries `dist`, `package.json`, `README.md` and `LICENSE` (MIT), and
  excludes `dist/.tsbuildinfo`. The CLI lives at `dist/eval/cli.js` (`microglia` bin).
- **Release workflow.** `.github/workflows/release.yml` is dispatch-only, defaults to a dry run,
  and a real publish requires `dry_run=false` and `confirm=publish-1.0.0`.
- **Not in this release.** No npm package has been published at this commit; the release workflow
  is armed with a dry-run default.
